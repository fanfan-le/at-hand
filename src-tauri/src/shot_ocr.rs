use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::Duration;
use tauri::{
    ipc::{InvokeBody, Request, Response},
    AppHandle, Emitter, Manager, WebviewWindow,
};

const OCR_ASSETS: [&str; 3] = [
    "ch_PP-OCRv4_det_infer.onnx",
    "ch_PP-OCRv4_rec_infer.onnx",
    "ppocr_keys_v1.txt",
];

#[derive(Clone, serde::Serialize, serde::Deserialize)]
pub struct Line {
    pub text: String,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrStatus {
    pub neural_ready: bool,
    pub missing: Vec<String>,
}

#[derive(Clone, serde::Serialize)]
struct OcrJobEvent {
    id: u64,
    width: u32,
    height: u32,
}

// Relay raw RGBA crops from ephemeral screenshot windows to the always-alive main WebView
// where the PP-OCRv4 WebAssembly worker stays warm across captures.
#[derive(Default)]
pub struct OcrRelay(Mutex<OcrRelayInner>);

#[derive(Default)]
struct OcrRelayInner {
    next_id: u64,
    crops: HashMap<u64, Vec<u8>>,
    waiters: HashMap<u64, std::sync::mpsc::Sender<Result<Vec<Line>, String>>>,
}

fn locate_asset(app: &AppHandle, name: &str) -> Option<PathBuf> {
    if !OCR_ASSETS.contains(&name) {
        return None;
    }
    let mut candidates = Vec::with_capacity(4);
    if let Ok(data_dir) = app.path().app_data_dir() {
        candidates.push(data_dir.join("ocr").join(name));
    }
    if let Ok(res_dir) = app.path().resource_dir() {
        candidates.push(res_dir.join("ocr").join(name));
        candidates.push(res_dir.join("resources").join("ocr").join(name));
    }
    #[cfg(debug_assertions)]
    {
        candidates.push(
            PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                .join("resources")
                .join("ocr")
                .join(name),
        );
    }
    candidates.into_iter().find(|path| path.is_file())
}

fn ocr_assets_ready(app: &AppHandle) -> bool {
    OCR_ASSETS
        .iter()
        .all(|name| locate_asset(app, name).is_some())
}

#[tauri::command]
pub fn ocr_engine_status(app: AppHandle) -> OcrStatus {
    let missing = OCR_ASSETS
        .iter()
        .filter(|name| locate_asset(&app, name).is_none())
        .map(|name| (*name).to_owned())
        .collect::<Vec<_>>();
    OcrStatus {
        neural_ready: missing.is_empty(),
        missing,
    }
}

#[tauri::command]
pub fn ocr_read_asset(window: WebviewWindow, name: String) -> Result<Response, String> {
    if window.label() != "main" && !window.label().starts_with("shot-") {
        return Err("无权读取离线识字资源".into());
    }
    let path = locate_asset(window.app_handle(), &name)
        .ok_or_else(|| format!("缺少离线识字资源: {name}"))?;
    let bytes = std::fs::read(&path).map_err(|e| format!("读取离线识字资源失败: {e}"))?;
    Ok(Response::new(bytes))
}

#[tauri::command]
pub fn ocr_take_crop(window: WebviewWindow, id: u64) -> Result<Response, String> {
    if window.label() != "main" {
        return Err("请从主窗口读取识字任务".into());
    }
    let state = window.state::<OcrRelay>();
    let mut inner = state.0.lock().unwrap_or_else(|e| e.into_inner());
    let bytes = inner
        .crops
        .remove(&id)
        .ok_or_else(|| "识字任务已取消或过期".to_owned())?;
    Ok(Response::new(bytes))
}

#[tauri::command]
pub fn ocr_complete_job(
    window: WebviewWindow,
    id: u64,
    lines: Option<Vec<Line>>,
    error: Option<String>,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("请从主窗口提交识字结果".into());
    }
    let state = window.state::<OcrRelay>();
    let waiter = {
        let mut inner = state.0.lock().unwrap_or_else(|e| e.into_inner());
        inner.crops.remove(&id);
        inner.waiters.remove(&id)
    };
    if let Some(tx) = waiter {
        let outcome = match error {
            Some(msg) if !msg.trim().is_empty() => Err(msg),
            _ => Ok(lines.unwrap_or_default()),
        };
        let _ = tx.send(outcome);
    }
    Ok(())
}

// Pre-warm both the native fallback and the persistent PP-OCRv4 worker while the user drags a crop.
pub fn warm_up(app: &AppHandle) {
    #[cfg(windows)]
    let _ = win::engine();
    if ocr_assets_ready(app) {
        let _ = app.emit_to("main", "ocr-warm", ());
    }
}

// Read the flattened crop only. No original pixels under a redaction, temporary files or network.
#[tauri::command]
pub async fn read_selection(
    window: WebviewWindow,
    request: Request<'_>,
) -> Result<serde_json::Value, String> {
    let label = window.label().to_owned();
    if !label.starts_with("shot-") && label != "main" {
        return Err("请从截图或面板窗口识字".into());
    }
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("缺少选区像素".into());
    };
    let dimension = |name: &str| {
        request
            .headers()
            .get(name)
            .and_then(|h| h.to_str().ok()?.parse::<u32>().ok())
            .unwrap_or(0)
    };
    let engine = request
        .headers()
        .get("x-engine")
        .and_then(|h| h.to_str().ok())
        .unwrap_or("neural")
        .to_owned();
    let (w, h) = (dimension("x-width"), dimension("x-height"));
    check_size(w, h, bytes.len())?;
    let crop = bytes.clone();
    let layout = dimension("x-layout") == 1;
    let app = window.app_handle().clone();

    // Use the persistent PP-OCRv4 worker in `main` when requested by a screenshot window and assets exist.
    let use_neural_relay = engine != "native"
        && label != "main"
        && ocr_assets_ready(&app)
        && app.get_webview_window("main").is_some();

    if use_neural_relay {
        let neural_result = run_neural_via_main(&app, crop.clone(), w, h).await;
        if let Ok(lines) = neural_result {
            if !lines.is_empty() {
                return format_output(lines, layout);
            }
        }
        // Automatically fall back to enhanced native OCR if neural OCR returned empty or timed out.
    }

    tauri::async_runtime::spawn_blocking(move || {
        let lines = read_lines(crop, w, h)?;
        format_output(lines, layout)
    })
    .await
    .map_err(|e| e.to_string())?
}

async fn run_neural_via_main(
    app: &AppHandle,
    crop: Vec<u8>,
    w: u32,
    h: u32,
) -> Result<Vec<Line>, String> {
    let (tx, rx) = std::sync::mpsc::channel();
    let id = {
        let state = app.state::<OcrRelay>();
        let mut inner = state.0.lock().unwrap_or_else(|e| e.into_inner());
        inner.next_id = inner.next_id.wrapping_add(1).max(1);
        let id = inner.next_id;
        // Guard against stale entries if a previous main listener disappeared unexpectedly.
        if inner.crops.len() > 8 {
            inner.crops.clear();
            inner.waiters.clear();
        }
        inner.crops.insert(id, crop);
        inner.waiters.insert(id, tx);
        id
    };

    if app
        .emit_to(
            "main",
            "ocr-job",
            OcrJobEvent {
                id,
                width: w,
                height: h,
            },
        )
        .is_err()
    {
        cleanup_relay_job(app, id);
        return Err("无法派发离线识字任务".into());
    }

    let app_cleanup = app.clone();
    let waited = tauri::async_runtime::spawn_blocking(move || {
        let res = rx.recv_timeout(Duration::from_secs(15));
        cleanup_relay_job(&app_cleanup, id);
        match res {
            Ok(outcome) => outcome,
            Err(_) => Err("离线高精度识字超时".into()),
        }
    })
    .await
    .map_err(|e| e.to_string())?;
    waited
}

fn cleanup_relay_job(app: &AppHandle, id: u64) {
    let state = app.state::<OcrRelay>();
    let mut inner = state.0.lock().unwrap_or_else(|e| e.into_inner());
    inner.crops.remove(&id);
    inner.waiters.remove(&id);
}

fn format_output(lines: Vec<Line>, layout: bool) -> Result<serde_json::Value, String> {
    if layout {
        Ok(serde_json::json!(lines))
    } else {
        clean(
            &lines
                .into_iter()
                .map(|l| l.text)
                .collect::<Vec<_>>()
                .join("\n"),
        )
        .map(serde_json::Value::String)
    }
}

// Preserve the original fast-copy output for ordinary recognition (used by tests).
#[cfg_attr(not(test), allow(dead_code))]
fn recognize(pixels: Vec<u8>, w: u32, h: u32) -> Result<String, String> {
    let lines = read_lines(pixels, w, h)?;
    clean(
        &lines
            .into_iter()
            .map(|l| l.text)
            .collect::<Vec<_>>()
            .join("\n"),
    )
}

// Bound both the allocation and the native framework's row stride.
fn check_size(w: u32, h: u32, len: usize) -> Result<(), String> {
    if !(3..=4000).contains(&w) || !(3..=4000).contains(&h) || len != w as usize * h as usize * 4 {
        return Err("识字选区无效，请重新框选".into());
    }
    Ok(())
}

// Only remove OCR spacing around URL punctuation on a single URL line.
// Never infer missing characters, join prose to the URL or open the result.
fn clean(raw: &str) -> Result<String, String> {
    let text = raw.trim();
    if text.is_empty() {
        return Err("没有识别到文字，请放大后重新框选".into());
    }
    if !text.contains(['\n', '\r']) {
        let compact = text.replace([' ', '\t'], "");
        if compact.to_ascii_lowercase().starts_with("https://")
            || compact.to_ascii_lowercase().starts_with("http://")
        {
            let punctuation = ":/?&=.%#-_+";
            if text
                .split_whitespace()
                .collect::<Vec<_>>()
                .windows(2)
                .all(|pair| {
                    pair[0].ends_with(|c| punctuation.contains(c))
                        || pair[1].starts_with(|c| punctuation.contains(c))
                })
            {
                return Ok(compact);
            }
        }
    }
    Ok(text.to_owned())
}

#[cfg_attr(not(windows), allow(dead_code))]
fn is_cjk_or_fullwidth(c: char) -> bool {
    matches!(
        c as u32,
        0x3000..=0x303F // CJK symbols & punctuation
            | 0x3400..=0x4DBF // CJK Extension A
            | 0x4E00..=0x9FFF // CJK Unified Ideographs
            | 0xF900..=0xFAFF // CJK Compatibility Ideographs
            | 0xFF00..=0xFFEF // Fullwidth ASCII & punctuation
    ) || matches!(c, '·' | '—' | '…' | '“' | '”' | '‘' | '’')
}

// Windows.Media.Ocr splits every Chinese character into a separate OcrWord and joins all words
// with ASCII spaces. Re-join words cleanly without inserting spurious spaces next to CJK glyphs.
#[cfg_attr(not(windows), allow(dead_code))]
fn join_cjk_words(words: &[String]) -> String {
    let mut out = String::new();
    for word in words {
        let piece = word.trim();
        if piece.is_empty() {
            continue;
        }
        if let (Some(prev), Some(next)) = (out.chars().last(), piece.chars().next()) {
            let need_space = !is_cjk_or_fullwidth(prev)
                && !is_cjk_or_fullwidth(next)
                && !matches!(prev, '(' | '[' | '{' | '/' | '\\' | '-' | '_' | ':')
                && !matches!(next, ')' | ']' | '}' | ',' | '.' | ';' | ':' | '!' | '?' | '%');
            if need_space {
                out.push(' ');
            }
        }
        out.push_str(piece);
    }
    out
}

#[cfg(windows)]
mod win {
    use std::sync::{mpsc, OnceLock};
    use windows::{
        Graphics::Imaging::{BitmapPixelFormat, SoftwareBitmap},
        Media::Ocr::OcrEngine,
        Security::Cryptography::CryptographicBuffer,
        Win32::System::WinRT::{RoInitialize, RoUninitialize, RO_INIT_MULTITHREADED},
    };

    type Reply = mpsc::Sender<Result<Vec<super::Line>, String>>;
    type Job = (Vec<u8>, u32, u32, Reply);

    // Prefer a Chinese OCR pack when installed because zh-Hans handles mixed Chinese+English,
    // whereas an en-US primary profile destroys Chinese characters.
    fn create_engine() -> windows::core::Result<OcrEngine> {
        if let Ok(default_engine) = OcrEngine::TryCreateFromUserProfileLanguages() {
            let is_zh = default_engine
                .RecognizerLanguage()
                .ok()
                .and_then(|l| l.LanguageTag().ok())
                .is_some_and(|tag| tag.to_string().to_ascii_lowercase().starts_with("zh"));
            if is_zh {
                return Ok(default_engine);
            }
            if let Ok(langs) = OcrEngine::AvailableRecognizerLanguages() {
                for lang in langs {
                    if let Ok(tag) = lang.LanguageTag() {
                        let lower = tag.to_string().to_ascii_lowercase();
                        if lower.starts_with("zh-hans")
                            || lower == "zh-cn"
                            || lower.starts_with("zh")
                        {
                            if let Ok(zh_engine) = OcrEngine::TryCreateFromLanguage(&lang) {
                                return Ok(zh_engine);
                            }
                        }
                    }
                }
            }
            return Ok(default_engine);
        }
        if let Ok(langs) = OcrEngine::AvailableRecognizerLanguages() {
            for lang in langs {
                if let Ok(engine) = OcrEngine::TryCreateFromLanguage(&lang) {
                    return Ok(engine);
                }
            }
        }
        OcrEngine::TryCreateFromUserProfileLanguages()
    }

    // Retain one engine on its own MTA thread. Warming it in parallel with capture
    // keeps language loading off the pointer-up path and avoids process startup per crop.
    pub(super) fn engine() -> &'static mpsc::SyncSender<Job> {
        static QUEUE: OnceLock<mpsc::SyncSender<Job>> = OnceLock::new();
        QUEUE.get_or_init(|| {
            let (tx, rx) = mpsc::sync_channel::<Job>(1);
            std::thread::spawn(move || {
                // SAFETY: this worker owns its apartment and drops WinRT objects before uninitializing.
                if unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.is_err() {
                    return;
                }
                let mut engine = create_engine();
                for (pixels, w, h, reply) in rx {
                    if engine.is_err() {
                        engine = create_engine();
                    }
                    let result = match &engine {
                        Ok(reader) => {
                            read(reader, &pixels, w, h).map_err(|e| format!("系统识字失败 · {e}"))
                        }
                        Err(_) => Err("请在 Windows 语言设置中安装文字识别语言包".to_owned()),
                    };
                    let _ = reply.send(result);
                }
                drop(engine);
                unsafe {
                    RoUninitialize();
                }
            });
            tx
        })
    }

    // Canvas pixels are RGBA; WinRT expects BGRA. Pad tight crops and upscale tiny text 2x
    // so Windows.Media.Ocr does not drop edge characters when used as a fallback engine.
    fn read(
        engine: &OcrEngine,
        pixels: &[u8],
        w: u32,
        h: u32,
    ) -> windows::core::Result<Vec<super::Line>> {
        let scale = if (h < 80 || w < 180) && w * 2 + 32 <= 4000 && h * 2 + 32 <= 4000 {
            2u32
        } else {
            1u32
        };
        let pad = if w * scale + 32 <= 4000 && h * scale + 32 <= 4000 {
            16u32
        } else {
            0u32
        };
        let out_w = w * scale + pad * 2;
        let out_h = h * scale + pad * 2;
        let mut bgra = vec![0u8; out_w as usize * out_h as usize * 4];
        for oy in 0..out_h {
            let sy = ((oy as i32 - pad as i32).div_euclid(scale as i32)).clamp(0, h as i32 - 1)
                as usize;
            for ox in 0..out_w {
                let sx = ((ox as i32 - pad as i32).div_euclid(scale as i32))
                    .clamp(0, w as i32 - 1) as usize;
                let si = (sy * w as usize + sx) * 4;
                let di = (oy as usize * out_w as usize + ox as usize) * 4;
                bgra[di] = pixels[si + 2];
                bgra[di + 1] = pixels[si + 1];
                bgra[di + 2] = pixels[si];
                bgra[di + 3] = 255;
            }
        }
        let buffer = CryptographicBuffer::CreateFromByteArray(&bgra)?;
        let bitmap = SoftwareBitmap::CreateCopyFromBuffer(
            &buffer,
            BitmapPixelFormat::Bgra8,
            out_w as i32,
            out_h as i32,
        )?;
        let result = engine.RecognizeAsync(&bitmap)?.join()?;
        let denom_w = (w * scale) as f64;
        let denom_h = (h * scale) as f64;
        let mut lines = Vec::new();
        for line in result.Lines()? {
            let (mut x, mut y, mut right, mut bottom) = (1f64, 1f64, 0f64, 0f64);
            let mut words = Vec::new();
            for word in line.Words()? {
                let r = word.BoundingRect()?;
                let wx0 = ((r.X as f64 - pad as f64) / denom_w).clamp(0.0, 1.0);
                let wy0 = ((r.Y as f64 - pad as f64) / denom_h).clamp(0.0, 1.0);
                let wx1 = (((r.X + r.Width) as f64 - pad as f64) / denom_w).clamp(0.0, 1.0);
                let wy1 = (((r.Y + r.Height) as f64 - pad as f64) / denom_h).clamp(0.0, 1.0);
                x = x.min(wx0);
                y = y.min(wy0);
                right = right.max(wx1);
                bottom = bottom.max(wy1);
                words.push(word.Text()?.to_string());
            }
            let text = if words.is_empty() {
                line.Text()?.to_string()
            } else {
                super::join_cjk_words(&words)
            };
            if !text.trim().is_empty() {
                lines.push(super::Line {
                    text,
                    x,
                    y,
                    w: (right - x).max(0.0),
                    h: (bottom - y).max(0.0),
                });
            }
        }
        Ok(lines)
    }
}

#[cfg(windows)]
fn read_lines(pixels: Vec<u8>, w: u32, h: u32) -> Result<Vec<Line>, String> {
    let (tx, rx) = std::sync::mpsc::channel();
    win::engine()
        .try_send((pixels, w, h, tx))
        .map_err(|_| "系统识字暂不可用，请稍后重试")?;
    let text = rx
        .recv_timeout(Duration::from_secs(10))
        .map_err(|_| "系统识字未响应，请重试")??;
    Ok(text)
}

#[cfg(target_os = "macos")]
fn read_lines(pixels: Vec<u8>, w: u32, h: u32) -> Result<Vec<Line>, String> {
    use std::ffi::{c_char, c_void, CStr};
    extern "C" {
        fn shot_vision_read(pixels: *const u8, width: u32, height: u32) -> *mut c_char;
        fn free(ptr: *mut c_void);
    }
    // SAFETY: check_size validates RGBA length. Vision reads synchronously and returns strdup or null.
    unsafe {
        let text = shot_vision_read(pixels.as_ptr(), w, h);
        if text.is_null() {
            return Err("系统识字失败，请重新框选".into());
        }
        let value = CStr::from_ptr(text).to_string_lossy().into_owned();
        free(text.cast());
        serde_json::from_str(&value).map_err(|e| e.to_string())
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
fn read_lines(_: Vec<u8>, _: u32, _: u32) -> Result<Vec<Line>, String> {
    Err("当前系统不支持截图识字".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn validate_crop() {
        assert!(check_size(20, 10, 800).is_ok());
        assert!(check_size(20, 10, 799).is_err());
        assert!(check_size(u32::MAX, u32::MAX, 0).is_err());
        assert!(clean("  \n").is_err());
    }
    #[test]
    fn preserve_content() {
        assert_eq!(
            clean(" https : //example.com /A?q = 5 & b=3 ").unwrap(),
            "https://example.com/A?q=5&b=3"
        );
        for original in [
            "https://example.org 更多",
            "hello world\n第二行",
            "https://a.io/x\nhttps://b.io",
        ] {
            assert_eq!(clean(original).unwrap(), original);
        }
    }
    #[test]
    fn win_cjk_word_joining_removes_spurious_hanzi_spaces() {
        let to_vec = |items: &[&str]| items.iter().map(|s| (*s).to_owned()).collect::<Vec<_>>();
        assert_eq!(
            join_cjk_words(&to_vec(&["现", "在", "的", "截", "图"])),
            "现在的截图"
        );
        assert_eq!(
            join_cjk_words(&to_vec(&["VDI", "导", "入", "目", "录"])),
            "VDI导入目录"
        );
        assert_eq!(
            join_cjk_words(&to_vec(&["hello", "world", "2026"])),
            "hello world 2026"
        );
        assert_eq!(
            join_cjk_words(&to_vec(&["目", "录", "（", "10", "）"])),
            "目录（10）"
        );
        assert_eq!(
            join_cjk_words(&to_vec(&["2", "天", "前", "·", "10.42", "MB"])),
            "2天前·10.42 MB"
        );
    }
    // Exercise the real Vision path on macOS with a synthetic pin, without screen or clipboard access.
    #[cfg(target_os = "macos")]
    #[test]
    fn macos_recognizes_link_from_flattened_pin() {
        let image = image::load_from_memory(include_bytes!("../../tests/pin-link.png"))
            .unwrap()
            .into_rgba8();
        let (width, height) = image.dimensions();
        check_size(width, height, image.len()).unwrap();
        let text = recognize(image.into_raw(), width, height).unwrap();
        assert_eq!(text, "https://example.com/notes/2026");
    }

    // Explicit local performance fixture. No screen or clipboard access.
    #[cfg(windows)]
    #[test]
    #[ignore = "requires a 700 x 64 RGBA text sample and Windows OCR"]
    fn link_timing() {
        let bytes = std::fs::read(std::env::var("AT_HAND_OCR_SAMPLE").unwrap()).unwrap();
        check_size(700, 64, bytes.len()).unwrap();
        let mut timings = Vec::new();
        for i in 0..11 {
            let start = std::time::Instant::now();
            let result = recognize(bytes.clone(), 700, 64).unwrap();
            let elapsed = start.elapsed();
            if i == 0 {
                println!(
                    "cold {elapsed:?}, sample matches: {}",
                    result == "https://example.com/notes/2026"
                );
            } else {
                timings.push(elapsed);
            }
        }
        timings.sort();
        println!("warm median {:?}, max {:?}", timings[5], timings[9]);
    }
}

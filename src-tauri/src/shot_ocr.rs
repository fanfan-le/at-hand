use tauri::{
    ipc::{InvokeBody, Request},
    WebviewWindow,
};

#[derive(serde::Serialize, serde::Deserialize)]
struct Line {
    text: String,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

// Read the flattened crop only. No original pixels under a redaction, temporary files or network.
#[tauri::command]
pub async fn read_selection(
    window: WebviewWindow,
    request: Request<'_>,
) -> Result<serde_json::Value, String> {
    if !window.label().starts_with("shot-") {
        return Err("请从截图窗口识字".into());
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
    let (w, h) = (dimension("x-width"), dimension("x-height"));
    check_size(w, h, bytes.len())?;
    let crop = bytes.clone();
    let layout = dimension("x-layout") == 1;
    tauri::async_runtime::spawn_blocking(move || {
        if layout {
            read_lines(crop, w, h).map(|lines| serde_json::json!(lines))
        } else {
            recognize(crop, w, h).map(serde_json::Value::String)
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

// Preserve the original fast-copy output for ordinary recognition.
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
                let mut engine = OcrEngine::TryCreateFromUserProfileLanguages();
                for (mut pixels, w, h, reply) in rx {
                    if engine.is_err() {
                        engine = OcrEngine::TryCreateFromUserProfileLanguages();
                    }
                    let result = match &engine {
                        Ok(reader) => read(reader, &mut pixels, w, h)
                            .map_err(|e| format!("系统识字失败 · {e}")),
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

    // Canvas pixels are RGBA. WinRT interprets the same stride as BGRA.
    fn read(
        engine: &OcrEngine,
        pixels: &mut [u8],
        w: u32,
        h: u32,
    ) -> windows::core::Result<Vec<super::Line>> {
        for px in pixels.chunks_exact_mut(4) {
            px.swap(0, 2);
        }
        let buffer = CryptographicBuffer::CreateFromByteArray(pixels)?;
        let bitmap = SoftwareBitmap::CreateCopyFromBuffer(
            &buffer,
            BitmapPixelFormat::Bgra8,
            w as i32,
            h as i32,
        )?;
        let result = engine.RecognizeAsync(&bitmap)?.join()?;
        let mut lines = Vec::new();
        for line in result.Lines()? {
            // Normalize word bounds so masks follow any downsampling applied by the editor.
            let (mut x, mut y, mut right, mut bottom) = (1f64, 1f64, 0f64, 0f64);
            for word in line.Words()? {
                let r = word.BoundingRect()?;
                x = x.min(r.X as f64 / w as f64);
                y = y.min(r.Y as f64 / h as f64);
                right = right.max((r.X + r.Width) as f64 / w as f64);
                bottom = bottom.max((r.Y + r.Height) as f64 / h as f64);
            }
            lines.push(super::Line {
                text: line.Text()?.to_string(),
                x,
                y,
                w: right - x,
                h: bottom - y,
            });
        }
        Ok(lines)
    }
}

#[cfg(windows)]
pub fn warm_up() {
    let _ = win::engine();
}

#[cfg(windows)]
fn read_lines(pixels: Vec<u8>, w: u32, h: u32) -> Result<Vec<Line>, String> {
    let (tx, rx) = std::sync::mpsc::channel();
    win::engine()
        .try_send((pixels, w, h, tx))
        .map_err(|_| "系统识字暂不可用，请稍后重试")?;
    let text = rx
        .recv_timeout(std::time::Duration::from_secs(10))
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

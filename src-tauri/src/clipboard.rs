use crate::db::Database;
use regex::Regex;
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager, WebviewWindow};

static LAST_INTERNAL_COPY_MS: AtomicI64 = AtomicI64::new(0);

/// Mark an app-initiated clipboard write so the floating companion doesn't double-animate it.
pub fn note_internal_copy() {
    LAST_INTERNAL_COPY_MS.store(chrono::Utc::now().timestamp_millis(), Ordering::Release);
}

fn is_recent_internal_copy() -> bool {
    let last = LAST_INTERNAL_COPY_MS.load(Ordering::Acquire);
    last > 0 && chrono::Utc::now().timestamp_millis().saturating_sub(last) < 1500
}

#[derive(Default)]
struct History {
    until: i64,
    images: bool,
    last: Option<i64>,
    frames: Vec<(String, arboard::ImageData<'static>)>,
}
static HISTORY: Mutex<History> = Mutex::new(History {
    until: 0,
    images: false,
    last: None,
    frames: Vec::new(),
});

// During a pause only inspect the OS change number. Never replay the last private copy.
fn sequence() -> i64 {
    #[cfg(windows)]
    unsafe {
        windows_sys::Win32::System::DataExchange::GetClipboardSequenceNumber() as i64
    }
    #[cfg(target_os = "macos")]
    unsafe {
        extern "C" {
            fn desk_change_count() -> i64;
        }
        desk_change_count()
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        chrono::Utc::now().timestamp_millis()
    }
}

#[tauri::command]
pub fn history_options(
    window: WebviewWindow,
    minutes: Option<u32>,
    images: Option<bool>,
    clear: bool,
) -> Result<(i64, bool, Vec<String>), String> {
    if window.label() != "main" {
        return Err("请从主面板操作".into());
    }
    let mut log = HISTORY.lock().map_err(|e| e.to_string())?;
    if let Some(m) = minutes {
        if !matches!(m, 0 | 5 | 15 | 30) {
            return Err("暂停时间无效".into());
        }
        log.until = if m == 0 {
            0
        } else {
            chrono::Utc::now().timestamp() + 60 * i64::from(m)
        };
        log.last = Some(sequence());
    }
    if let Some(value) = images {
        log.images = value;
        log.last = Some(sequence());
    }
    if !log.images || clear {
        log.frames.clear();
    }
    Ok((
        log.until,
        log.images,
        log.frames.iter().map(|f| f.0.clone()).collect(),
    ))
}

// Only the selected image crosses IPC. Delete and copy never create disk files.
#[tauri::command]
pub async fn history_image(
    window: WebviewWindow,
    id: String,
    action: String,
) -> Result<tauri::ipc::Response, String> {
    if window.label() != "main" {
        return Err("请从主面板操作".into());
    }
    let image = {
        let mut log = HISTORY.lock().map_err(|e| e.to_string())?;
        let i = log
            .frames
            .iter()
            .position(|f| f.0 == id)
            .ok_or("图片已过期")?;
        if action == "delete" {
            log.frames.remove(i);
            return Ok(tauri::ipc::Response::new(Vec::<u8>::new()));
        }
        log.frames[i].1.clone()
    };
    let mut bytes = Vec::new();
    if action == "copy" {
        crate::clipboard_write::image(window.app_handle(), image, None)?;
    } else {
        use image::ImageEncoder;
        image::codecs::png::PngEncoder::new(&mut bytes)
            .write_image(
                &image.bytes,
                image.width as u32,
                image.height as u32,
                image::ExtendedColorType::Rgba8,
            )
            .map_err(|e| e.to_string())?;
    }
    Ok(tauri::ipc::Response::new(bytes))
}

// Drop oldest frames before exceeding either memory or entry limit.
fn remember(log: &mut History, image: arboard::ImageData<'static>) -> bool {
    const LIMIT: usize = 48 * 1024 * 1024;
    if image.bytes.len() > LIMIT
        || log
            .frames
            .first()
            .is_some_and(|f| f.1.width == image.width && f.1.bytes == image.bytes)
    {
        return false;
    }
    log.frames
        .insert(0, (uuid::Uuid::new_v4().to_string(), image));
    while log.frames.len() > 10 || log.frames.iter().map(|f| f.1.bytes.len()).sum::<usize>() > LIMIT
    {
        log.frames.pop();
    }
    true
}

pub fn spawn_clipboard_watcher(app: AppHandle, db: Arc<Mutex<Database>>, enabled: Arc<AtomicBool>) {
    std::thread::spawn(move || {
        let secret_re = Regex::new(
            r"(?i)(BEGIN\s+[A-Z ]*PRIVATE KEY|sk-[a-zA-Z0-9]{20,}|ghp_[a-zA-Z0-9]{20,}|AKIA[0-9A-Z]{16}|Bearer\s+[a-zA-Z0-9\._\-]{30,})",
        )
        .ok();
        let ip_re = Regex::new(r"^\d{1,3}(\.\d{1,3}){3}(:\d{1,5})?$").ok();

        let mut last_seen = String::new();
        loop {
            std::thread::sleep(Duration::from_millis(350));
            let seq = sequence();
            let Ok(mut log) = HISTORY.lock() else {
                continue;
            };
            if !enabled.load(Ordering::Relaxed) || log.until > 0 {
                if log.until <= chrono::Utc::now().timestamp() {
                    log.until = 0;
                }
                log.last = Some(seq);
                continue;
            }
            if log.last == Some(seq) {
                continue;
            }
            // A copy takes priority. Recheck the sequence on the next poll if writing.
            let Ok(access) = crate::clipboard_write::ACCESS.try_lock() else { continue };
            if let Ok(mut cb) = arboard::Clipboard::new() {
                if sequence() != seq {
                    continue;
                }
                let internal = is_recent_internal_copy();
                if let Ok(text) = cb.get_text() {
                    log.last = Some(seq);
                    drop(access);
                    drop(log);
                    let trimmed = text.trim();
                    if trimmed.is_empty() || trimmed == last_seen || trimmed.len() > 16_000 {
                        continue;
                    }
                    last_seen = trimmed.to_string();

                    // Privacy guard: never persist private keys / API tokens
                    if let Some(re) = &secret_re {
                        if re.is_match(trimmed) {
                            continue;
                        }
                    }

                    let kind = classify_text(trimmed, &ip_re);
                    if let Ok(guard) = db.lock() {
                        let _ = guard.insert_clipboard(trimmed, kind);
                    }
                    if !internal {
                        let _ = app.emit_to("island", "clipboard-sensed", trimmed);
                        let _ = app.emit_to("main", "clipboard-sensed", trimmed);
                    }
                } else {
                    log.last = Some(seq);
                    if log.images {
                        if let Ok(image) = cb.get_image() {
                            if remember(&mut log, image) {
                                drop(access);
                                drop(log);
                                let _ = app.emit_to("main", "clipboard-image-added", ());
                                if !internal {
                                    let _ = app.emit_to("island", "clipboard-image-added", ());
                                }
                            }
                        }
                    }
                }
            }
        }
    });
}

fn classify_text(s: &str, ip_re: &Option<Regex>) -> &'static str {
    if s.starts_with("http://") || s.starts_with("https://") {
        "url"
    } else if ip_re.as_ref().map(|r| r.is_match(s)).unwrap_or(false) {
        "ip"
    } else if s.contains('\n')
        || s.contains("SELECT ")
        || s.contains("curl ")
        || s.contains("docker ")
        || s.contains("git ")
        || s.contains("ssh ")
    {
        "code"
    } else {
        "text"
    }
}

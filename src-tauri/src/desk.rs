use std::{collections::VecDeque, path::Path, sync::Mutex};
use tauri::{
    ipc::{InvokeBody, Request, Response},
    Emitter, Manager, WebviewWindow,
};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Shortcut, ShortcutState};

#[derive(Default)]
pub struct Paste(Mutex<VecDeque<String>>);

fn key() -> Shortcut {
    Shortcut::new(None, Code::F8)
}

// Queue contents never travel through the island. Publish only the remaining count.
fn announce(app: &tauri::AppHandle, count: usize) {
    let _ = app.emit("queue-size", count);
}

#[cfg(target_os = "macos")]
extern "C" {
    fn desk_paste(check_only: bool) -> bool;
}

// Reserve F8 only for an explicit, nonempty paste session. Existing bindings take priority.
#[tauri::command]
pub fn paste_queue(
    window: WebviewWindow,
    values: Option<Vec<String>>,
    skip: bool,
) -> Result<usize, String> {
    if window.label() != "main" {
        return Err("请从主面板操作".into());
    }
    let app = window.app_handle();
    let state = app.state::<Paste>();
    let mut queue = state.0.lock().map_err(|e| e.to_string())?;
    let was_empty = queue.is_empty();
    if let Some(items) = values {
        if !items.is_empty() {
            if items.len() > 40 || items.iter().any(|s| s.trim().is_empty()) {
                return Err("请选择 1–40 条有效文本".into());
            }
            #[cfg(target_os = "macos")]
            // SAFETY: a permission check only. No keyboard event is generated.
            if !unsafe { desk_paste(true) } {
                return Err("顺序粘贴需要 macOS 辅助功能权限，也可以使用合并复制".into());
            }
            if !was_empty {
                return Err("请先结束当前顺序粘贴".into());
            }
            if app.global_shortcut().is_registered(key())
                || app.global_shortcut().register(key()).is_err()
            {
                return Err("F8 已被占用，请更换冲突的快捷键或使用合并复制".into());
            }
        }
        *queue = items.into();
    } else if skip {
        queue.pop_front();
    }
    let n = queue.len();
    drop(queue);
    if n == 0 && !was_empty {
        let _ = app.global_shortcut().unregister(key());
    }
    announce(app, n);
    Ok(n)
}

// Use one release per item to avoid keyboard auto-repeat. Never submit forms or press Enter.
pub fn handle_paste(app: &tauri::AppHandle, shortcut: &Shortcut, state: ShortcutState) -> bool {
    if *shortcut != key() {
        return false;
    }
    let pending = app.state::<Paste>();
    let Ok(mut queue) = pending.0.lock() else {
        return false;
    };
    let Some(value) = queue.front() else {
        return false;
    };
    if state != ShortcutState::Released {
        return true;
    }
    if app.state::<crate::screenshot::Capture>().active()
        || app
            .get_webview_window("main")
            .is_some_and(|w| w.is_focused().unwrap_or(false))
    {
        return true;
    }
    if crate::commands::copy_text(value.clone()).is_ok() && paste() {
        queue.pop_front();
    } else {
        let _ = app.emit("queue-error", ());
    }
    let n = queue.len();
    drop(queue);
    if n == 0 {
        // The plugin dispatches this callback under its own lock.
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            let _ = app.global_shortcut().unregister(key());
        });
    }
    announce(app, n);
    true
}

// Send only the fixed system paste chord, never user-provided keystrokes.
#[cfg(windows)]
fn paste() -> bool {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::*;
    let keys = [
        (VK_CONTROL, 0),
        (VK_V, 0),
        (VK_V, KEYEVENTF_KEYUP),
        (VK_CONTROL, KEYEVENTF_KEYUP),
    ];
    let inputs = keys.map(|(wVk, dwFlags)| INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk,
                dwFlags,
                ..Default::default()
            },
        },
    });
    // SAFETY: inputs is a live, contiguous INPUT array for this call.
    unsafe {
        SendInput(
            inputs.len() as u32,
            inputs.as_ptr(),
            std::mem::size_of::<INPUT>() as i32,
        ) == 4
    }
}

#[cfg(target_os = "macos")]
fn paste() -> bool {
    unsafe { desk_paste(false) }
}
#[cfg(not(any(windows, target_os = "macos")))]
fn paste() -> bool {
    false
}

// Keep the companion menu in the existing main window.
#[tauri::command]
pub fn open_tools(window: WebviewWindow) {
    if window.label() == "island" {
        crate::open_launcher(window.app_handle().clone());
        let _ = window.emit_to("main", "desk-tools", ());
    }
}

// Keep backups local and require a system file picker. Never overwrite an existing file.
#[tauri::command]
pub async fn desk_backup(
    window: WebviewWindow,
    data: Option<String>,
) -> Result<Option<String>, String> {
    if window.label() != "main" {
        return Err("请从主面板操作".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        use std::io::{Read, Write};
        let dialog = window
            .dialog()
            .file()
            .set_parent(&window)
            .add_filter("JSON", &["json"]);
        const MAX: usize = 8 * 1024 * 1024;
        if let Some(json) = data {
            if json.len() > MAX {
                return Err("备份超过 8 MB".to_string());
            }
            let Some(file) = dialog.set_file_name("手边备份.json").blocking_save_file() else {
                return Ok(None);
            };
            let path = file.into_path().map_err(|e| e.to_string())?;
            if !path
                .extension()
                .is_some_and(|e| e.eq_ignore_ascii_case("json"))
            {
                return Err("请以 .json 结尾".into());
            }
            let mut out =
                std::fs::File::create_new(&path).map_err(|e| format!("请选择新文件 · {e}"))?;
            out.write_all(json.as_bytes()).map_err(|e| e.to_string())?;
            return Ok(Some("已保存备份".to_string()));
        }
        let Some(file) = dialog.blocking_pick_file() else {
            return Ok(None);
        };
        let path = file.into_path().map_err(|e| e.to_string())?;
        if !path.is_file()
            || !path
                .extension()
                .is_some_and(|e| e.eq_ignore_ascii_case("json"))
        {
            return Err("请选择 JSON 文件".into());
        }
        let mut data = String::new();
        std::fs::File::open(path)
            .and_then(|f| f.take(MAX as u64 + 1).read_to_string(&mut data))
            .map_err(|e| e.to_string())?;
        if data.len() > MAX {
            return Err("备份超过 8 MB".to_string());
        }
        Ok(Some(data))
    })
    .await
    .map_err(|e| e.to_string())?
}

// The basket creates file references on the clipboard or a user-selected, new local ZIP.
#[tauri::command]
pub async fn desk_files(
    window: WebviewWindow,
    paths: Vec<String>,
    zip: bool,
) -> Result<Option<String>, String> {
    if window.label() != "main" || paths.is_empty() || paths.len() > 2000 {
        return Err("请从主面板选择文件".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        if !paths.iter().all(|p| {
            // The clipboard accepts a directory reference. ZIP packing remains file-only.
            let path = Path::new(p);
            path.is_absolute()
                && path.symlink_metadata().is_ok_and(|m| m.is_file() || (!zip && m.is_dir()))
        }) {
            return Err("存在已移动的文件或链接，请重新选择".into());
        }
        if !zip {
            arboard::Clipboard::new()
                .and_then(|mut cb| cb.set().file_list(&paths))
                .map_err(|e| e.to_string())?;
            return Ok(Some(format!("已复制 {} 项", paths.len())));
        }
        let default_zip = chrono::Local::now()
            .format("手边口袋-%Y%m%d-%H%M.zip")
            .to_string();
        let Some(dest) = window
            .dialog()
            .file()
            .set_parent(&window)
            .set_file_name(default_zip)
            .blocking_save_file()
        else {
            return Ok(None);
        };
        let path = dest.into_path().map_err(|e| e.to_string())?;
        if !path
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case("zip"))
        {
            return Err("请以 .zip 结尾".into());
        }
        let tmp = path.with_file_name(format!(".{}.zip", uuid::Uuid::new_v4()));
        let result = crate::archive::pack(&paths, &tmp).and_then(|_| {
            std::fs::hard_link(&tmp, &path)
                .map_err(|_| "请选择支持硬链接的本地磁盘和未使用的文件名".to_string())
        });
        let _ = std::fs::remove_file(tmp);
        result.map(|_| Some("已保存 ZIP".into()))
    })
    .await
    .map_err(|e| e.to_string())?
}

// Send only recent paths to the local companion, never file data or other windows.
#[tauri::command]
pub fn desk_pocket_snapshot(
    window: WebviewWindow,
    count: usize,
    recent: Vec<String>,
    folders: Vec<String>,
) {
    if window.label() == "main" {
        let _ = window
            .app_handle()
            .emit_to("island", "pocket-snapshot", (count, recent, folders));
    }
}

// Relay the configurable hover-to-open preference to the floating companion window.
#[tauri::command]
pub fn desk_hover_open(window: WebviewWindow, mode: String) {
    if window.label() == "main" && matches!(mode.as_str(), "preview" | "direct" | "click") {
        let _ = window.app_handle().emit_to("island", "hover-open", mode);
    }
}

// Relay lightweight local companion micro-reactions (happy, care, catch) to the floating island.
#[tauri::command]
pub fn companion_mood(window: WebviewWindow, mood: String, text: Option<String>) {
    if window.label() == "main" && matches!(mood.as_str(), "happy" | "care" | "catch") {
        let safe_text = text.map(|s| s.chars().take(16).collect::<String>());
        let _ = window.app_handle().emit_to(
            "island",
            "companion-mood",
            serde_json::json!({ "mood": mood, "text": safe_text }),
        );
    }
}

// Read a single staged regular image file (<= 20 MiB) for local pocket stitching or conversion.
#[tauri::command]
pub async fn desk_read_image(window: WebviewWindow, path: String) -> Result<Response, String> {
    if window.label() != "main" {
        return Err("请从主面板处理口袋图片".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let file = Path::new(&path);
        let meta = file
            .symlink_metadata()
            .map_err(|_| "图片已移动或不可读取".to_string())?;
        if !file.is_absolute() || !meta.is_file() {
            return Err("仅支持本地普通图片文件".into());
        }
        if meta.len() > 20 * 1024 * 1024 {
            return Err("单张图片超过 20 MB，请换小一点的图片".into());
        }
        let ext = file
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_ascii_lowercase())
            .unwrap_or_default();
        if !matches!(
            ext.as_str(),
            "png" | "jpg" | "jpeg" | "webp" | "bmp" | "gif" | "heic"
        ) {
            return Err("不支持的图片格式".into());
        }
        let bytes = std::fs::read(file).map_err(|e| e.to_string())?;
        Ok(Response::new(bytes))
    })
    .await
    .map_err(|e| e.to_string())?
}

// Save a stitched or converted image from the pocket via a native Save File dialog.
#[tauri::command]
pub async fn desk_save_image(
    window: WebviewWindow,
    request: Request<'_>,
) -> Result<Option<String>, String> {
    if window.label() != "main" {
        return Err("请从主面板保存图片".into());
    }
    let ext = request
        .headers()
        .get("x-ext")
        .and_then(|v| v.to_str().ok())
        .unwrap_or("png")
        .to_ascii_lowercase();
    if ext != "png" && ext != "jpg" {
        return Err("仅支持保存为 PNG 或 JPG".into());
    }
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("缺少图片数据".into());
    };
    if bytes.is_empty() || bytes.len() > 36 * 1024 * 1024 {
        return Err("图片数据无效或超过 36 MB".into());
    }
    if ext == "png" && !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Err("PNG 数据无效".into());
    }
    if ext == "jpg" && !bytes.starts_with(&[0xff, 0xd8]) {
        return Err("JPG 数据无效".into());
    }
    let payload = bytes.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let default_name = chrono::Local::now()
            .format(&format!("手边口袋-%Y%m%d-%H%M%S.{ext}"))
            .to_string();
        let label = if ext == "jpg" { "JPEG" } else { "PNG" };
        let Some(dest) = window
            .dialog()
            .file()
            .set_parent(&window)
            .add_filter(label, &[ext.as_str()])
            .set_file_name(default_name)
            .blocking_save_file()
        else {
            return Ok(None);
        };
        let path = dest.into_path().map_err(|e| e.to_string())?;
        if !path
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case(&ext))
        {
            return Err(format!("请以 .{ext} 结尾保存"));
        }
        std::fs::write(&path, payload).map_err(|e| e.to_string())?;
        Ok(Some(format!("已保存 {}", path.file_name().unwrap_or_default().to_string_lossy())))
    })
    .await
    .map_err(|e| e.to_string())?
}

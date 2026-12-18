use serde::Serialize;
use std::{collections::HashSet, path::PathBuf, sync::Mutex};
use tauri::{Emitter, Manager, State, Window};

// Queue drops until the main webview has mounted its listener, including cold starts.
#[derive(Default)]
pub struct Pending(Mutex<Vec<PathBuf>>);

// Separate queue for files dropped directly onto the floating companion ("随手口袋").
#[derive(Default)]
pub struct PendingPocket(Mutex<Vec<PathBuf>>);

// Keep the companion collapsed and acknowledge only the files the pocket actually accepts.
pub fn receive_pocket(app: &tauri::AppHandle, paths: &[PathBuf]) {
    app.state::<PendingPocket>()
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .extend_from_slice(paths);
    let _ = app.emit_to("main", "flashfind:pocket-ready", ());
}

pub fn receive(window: &Window, paths: &[PathBuf]) {
    if window.label() == "island" {
        receive_pocket(window.app_handle(), paths);
        return;
    }
    window
        .state::<Pending>()
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .extend_from_slice(paths);
    // Explorer retains focus after an OS drop. Re-focus the queue before the blur timeout.
    crate::open_launcher(window.app_handle().clone());
    let _ = window.emit_to("main", "flashfind:drop-ready", ());
}

// Only query the primary pointer button after VDI loses focus, before a drag reaches the webview.
#[tauri::command]
pub fn vdi_pointer_held(window: Window) -> bool {
    if window.label() != "main" || !window.is_visible().unwrap_or(false) {
        return false;
    }
    primary_held()
}

// A drag crossing the companion must not trigger hover-to-open.
pub fn primary_held() -> bool {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::{
            Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON, VK_RBUTTON},
            WindowsAndMessaging::{GetSystemMetrics, SM_SWAPBUTTON},
        };
        // SAFETY: no hooks or buffers. Only test the current primary button's down bit.
        unsafe {
            let button = if GetSystemMetrics(SM_SWAPBUTTON) != 0 {
                VK_RBUTTON
            } else {
                VK_LBUTTON
            };
            GetAsyncKeyState(i32::from(button)) < 0
        }
    }
    #[cfg(target_os = "macos")]
    {
        extern "C" {
            fn desk_primary_pressed() -> bool;
        }
        // SAFETY: this function only reads the NSEvent mouse button bitmask.
        unsafe { desk_primary_pressed() }
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    {
        false
    }
}

#[derive(Serialize)]
pub struct DropBatch {
    paths: Vec<String>,
    skipped: usize,
}

fn collect(paths: Vec<PathBuf>) -> DropBatch {
    let mut batch = DropBatch {
        paths: Vec::new(),
        skipped: 0,
    };
    let mut seen = HashSet::new();
    for path in paths {
        if !seen.insert(path.clone()) {
            continue;
        }
        if let Some(file) = path.to_str().filter(|_| path.is_file()) {
            batch.paths.push(file.to_owned());
        } else {
            batch.skipped += 1;
        }
    }
    batch
}

#[tauri::command]
pub async fn take_dropped_files(
    window: Window,
    state: State<'_, Pending>,
) -> Result<DropBatch, String> {
    if window.label() != "main" {
        return Err("仅主窗口可接收文件".into());
    }
    let paths = std::mem::take(&mut *state.0.lock().map_err(|e| e.to_string())?);
    tauri::async_runtime::spawn_blocking(move || collect(paths))
        .await
        .map_err(|e| e.to_string())
}

// Some senders finish writing after mouse-up. Share one retry budget across the whole drop.
fn collect_pocket(paths: Vec<PathBuf>) -> DropBatch {
    for _ in 0..6 {
        if paths
            .iter()
            .all(|p| p.is_dir() || (p.is_file() && std::fs::File::open(p).is_ok()))
        {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(80));
    }
    let mut batch = collect(paths);
    let before = batch.paths.len();
    batch.paths.retain(|p| std::fs::File::open(p).is_ok());
    batch.skipped += before - batch.paths.len();
    batch
}

#[tauri::command]
pub async fn take_pocket_drops(
    window: Window,
    state: State<'_, PendingPocket>,
) -> Result<DropBatch, String> {
    if window.label() != "main" {
        return Err("仅主窗口可读取口袋暂存".into());
    }
    let paths = std::mem::take(&mut *state.0.lock().map_err(|e| e.to_string())?);
    tauri::async_runtime::spawn_blocking(move || collect_pocket(paths))
        .await
        .map_err(|e| e.to_string())
}

#[test]
fn delayed_chat_card_is_readable_once_and_original_is_not_removed() {
    let path = std::env::temp_dir().join(format!("聊天附件-{}.yaml", uuid::Uuid::new_v4()));
    let dest = path.clone();
    let writer = std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(45));
        std::fs::write(dest, b"sample").unwrap();
    });
    let batch = collect_pocket(vec![path.clone(), path.clone()]);
    writer.join().unwrap();
    assert_eq!(batch.paths, [path.to_str().unwrap()]);
    assert_eq!(batch.skipped, 0);
    assert_eq!(std::fs::read(&path).unwrap(), b"sample");
    std::fs::remove_file(path).unwrap();
}

#[test]
fn drop_preserves_order_and_distinct_paths_without_recursing() {
    let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
    let sub = root.join("另一目录");
    std::fs::create_dir_all(&sub).unwrap();
    let a = root.join("报告.txt");
    let b = sub.join("报告.txt");
    for file in [&a, &b] {
        std::fs::write(file, "sample").unwrap();
    }
    let batch = collect(vec![
        b.clone(),
        sub,
        a.clone(),
        b.clone(),
        root.join("missing"),
    ]);
    assert_eq!(batch.skipped, 2);
    assert_eq!(batch.paths, [b.to_str().unwrap(), a.to_str().unwrap()]);
    std::fs::remove_dir_all(root).unwrap();
}

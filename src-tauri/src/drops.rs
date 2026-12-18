use serde::Serialize;
use std::{collections::HashSet, path::PathBuf, sync::Mutex};
use tauri::{Emitter, Manager, State, Window};

// Queue drops until the main webview has mounted its listener, including cold starts.
#[derive(Default)]
pub struct Pending(Mutex<Vec<PanelDrop>>);

// Preserve each mouse-up location so two quick drops cannot share the wrong destination.
struct PanelDrop {
    paths: Vec<PathBuf>,
    position: [f64; 2],
}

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

pub fn receive(window: &Window, paths: &[PathBuf], position: [f64; 2]) {
    if window.label() == "island" {
        receive_pocket(window.app_handle(), paths);
        return;
    }
    window
        .state::<Pending>()
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .push(PanelDrop {
            paths: paths.to_vec(),
            position,
        });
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
    folders: Vec<String>,
    skipped: usize,
    pocket: bool,
}

// A folder takes one pocket slot. Never enumerate its contents or pass it to VDI as a file.
fn collect(paths: Vec<PathBuf>, pocket: bool) -> DropBatch {
    let mut batch = DropBatch {
        paths: Vec::new(),
        folders: Vec::new(),
        pocket,
        skipped: 0,
    };
    let mut seen = HashSet::new();
    for path in paths {
        if !seen.insert(path.clone()) {
            continue;
        }
        let Some(name) = path.to_str() else {
            batch.skipped += 1;
            continue;
        };
        if pocket && path.is_dir() {
            batch.folders.push(name.to_owned());
        } else if !path.is_file() || (pocket && std::fs::File::open(&path).is_err()) {
            batch.skipped += 1;
            continue;
        }
        batch.paths.push(name.to_owned());
    }
    batch
}

// The header and pocket accept both types. On the VDI courier keep file-only drops
// in the delivery queue, and stage a folder or mixed batch locally without splitting it.
fn route_drop(drop: PanelDrop, zones: &[[f64; 4]], courier: Option<[f64; 4]>) -> DropBatch {
    let [x, y] = drop.position;
    let inside = |&[l, t, r, b]: &[f64; 4]| x >= l && x < r && y >= t && y < b;
    if zones.iter().any(inside)
        || (courier.as_ref().is_some_and(inside) && drop.paths.iter().any(|p| p.is_dir()))
    {
        collect_pocket(drop.paths)
    } else {
        collect(drop.paths, false)
    }
}

#[tauri::command]
pub async fn take_dropped_files(
    window: Window,
    state: State<'_, Pending>,
    zones: Vec<[f64; 4]>,
    courier: Option<[f64; 4]>,
) -> Result<Vec<DropBatch>, String> {
    if window.label() != "main" {
        return Err("仅主窗口可接收文件".into());
    }
    let paths = std::mem::take(&mut *state.0.lock().map_err(|e| e.to_string())?);
    tauri::async_runtime::spawn_blocking(move || {
        paths
            .into_iter()
            .map(|drop| route_drop(drop, &zones, courier))
            .collect()
    })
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
    collect(paths, true)
}

// Read only the file-list format on explicit paste. Never interpret text as a path.
#[tauri::command]
pub async fn paste_pocket_files(window: Window) -> Result<DropBatch, String> {
    if window.label() != "main" {
        return Err("仅主窗口可粘贴文件".into());
    }
    tauri::async_runtime::spawn_blocking(|| {
        let mut clipboard = arboard::Clipboard::new().map_err(|_| "剪贴板暂不可用")?;
        let paths = clipboard
            .get()
            .file_list()
            .map_err(|_| "请先复制已下载的文件")?;
        drop(clipboard);
        Ok(collect_pocket(paths))
    })
    .await
    .map_err(|e| e.to_string())?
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
    let batch = collect(
        vec![b.clone(), sub, a.clone(), b.clone(), root.join("missing")],
        false,
    );
    assert_eq!(batch.skipped, 2);
    assert_eq!(batch.paths, [b.to_str().unwrap(), a.to_str().unwrap()]);
    std::fs::remove_dir_all(root).unwrap();
}

#[test]
fn pocket_keeps_mixed_folders_as_single_references_and_vdi_stays_file_only() {
    let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
    let empty = root.join("空目录.png");
    std::fs::create_dir_all(&empty).unwrap();
    let file = root.join("报告.txt");
    std::fs::write(&file, b"sample").unwrap();
    let paths = vec![empty.clone(), file.clone(), root.clone(), empty.clone()];
    let zones = [[12., 16., 84., 88.]];
    let batch = route_drop(
        PanelDrop {
            paths: paths.clone(),
            position: [12., 16.],
        },
        &zones,
        None,
    );
    assert!(batch.pocket);
    assert_eq!(
        batch.paths,
        [
            empty.to_str().unwrap(),
            file.to_str().unwrap(),
            root.to_str().unwrap()
        ]
    );
    assert_eq!(
        batch.folders,
        [empty.to_str().unwrap(), root.to_str().unwrap()]
    );
    assert_eq!(batch.skipped, 0);
    let outside = route_drop(
        PanelDrop {
            paths,
            position: [84., 40.],
        },
        &zones,
        None,
    );
    assert!(!outside.pocket);
    assert_eq!(outside.paths, [file.to_str().unwrap()]);
    assert_eq!(outside.skipped, 2);
    let courier = |paths| {
        route_drop(
            PanelDrop {
                paths,
                position: [50., 40.],
            },
            &[],
            Some(zones[0]),
        )
    };
    assert!(!courier(vec![file.clone()]).pocket);
    let mixed = courier(vec![empty.clone(), file.clone()]);
    assert!(mixed.pocket);
    assert_eq!(mixed.paths.len(), 2);
    assert_eq!(std::fs::read(file).unwrap(), b"sample");
    std::fs::remove_dir_all(root).unwrap();
}

// Manual Windows regression: open an isolated WebView2 island with no clipboard watcher or indexer.
// Drag a test file onto the square. A successful OS drop must reach the real pocket queue.
#[cfg(all(test, windows))]
#[test]
#[ignore = "interactive desktop required: drop a sample file onto the test island"]
fn native_pocket_drop() {
    use tauri::{WebviewUrl, WebviewWindowBuilder};
    let mut context = tauri::generate_context!();
    context.config_mut().app.windows.clear();
    let app = tauri::Builder::default()
        .any_thread()
        .manage(PendingPocket::default())
        .manage(crate::chat_drop::Attachments::default())
        .setup(|app| {
            let win = WebviewWindowBuilder::new(
                app,
                "island",
                WebviewUrl::External("about:blank".parse().unwrap()),
            )
            .title("At Hand Pocket Test")
            .shadow(false)
            .skip_taskbar(true)
            .decorations(false)
            .transparent(true)
            .position(475., 250.)
            .inner_size(88., 86.)
            .resizable(false)
            .focused(false)
            .focusable(false)
            .always_on_top(true)
            .visible(false)
            .build()?;
            crate::chat_drop::install(app.handle());
            // Match place_island, which corrects the initial Windows minimum tracking width.
            win.set_size(tauri::LogicalSize::new(88., 86.))?;
            win.show()?;
            crate::chat_drop::align(win.hwnd()?);
            // Allow WebView2 to attach its renderer before painting a hit-testable surface.
            std::thread::spawn(move || {
                std::thread::sleep(std::time::Duration::from_millis(450));
                win.eval("document.body.style.background='teal';document.body.textContent='Drop a file here'").unwrap();
                println!("HWND={}", win.hwnd().unwrap().0 as usize);
            });
            let timer = app.handle().clone();
            std::thread::spawn(move || {
                for _ in 0..100 {
                    std::thread::sleep(std::time::Duration::from_millis(100));
                    if !timer.state::<PendingPocket>().0.lock().unwrap().is_empty() {
                        break;
                    }
                }
                timer.exit(0);
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if matches!(event, tauri::WindowEvent::Resized(_)) {
                crate::chat_drop::align(window.hwnd().unwrap());
            }
            if let tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) = event {
                receive(window, paths, [0., 0.]);
            }
        })
        .build(context)
        .unwrap();
    let handle = app.handle().clone();
    app.run_return(|_, _| {});
    let paths = std::mem::take(&mut *handle.state::<PendingPocket>().0.lock().unwrap());
    let batch = collect_pocket(paths);
    crate::chat_drop::cleanup(&handle);
    assert!(
        !batch.paths.is_empty() && batch.skipped == 0,
        "the native drop did not reach the pocket"
    );
}

mod archive;
mod autostart;
mod clipboard;
mod clipboard_write;
mod commands;
mod db;
mod desk;
mod desktop_tray;
#[cfg(windows)]
mod chat_drop;
#[cfg(target_os = "macos")]
mod companion_drop;
mod drops;
mod extractor;
mod favicon;
mod indexer;
mod layout;
mod models;
mod pocket;
mod pocket_drag;
mod recorder;
mod replay;
mod screenshot;
mod shot_ocr;
mod selection;
mod vdi;

use commands::AppState;
use db::Database;
use indexer::IndexerState;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
#[cfg(not(windows))]
use tauri::menu::{Menu, MenuItem};
#[cfg(not(windows))]
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, Manager};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

struct IslandEnabled(AtomicBool);

// Track the active global summon shortcut so users can customize it without restarting.
#[derive(Default)]
struct SummonKey(Mutex<Option<Shortcut>>);

impl SummonKey {
    fn matches(&self, shortcut: &Shortcut) -> bool {
        self.0.lock().is_ok_and(|slot| *slot == Some(*shortcut))
    }
}

#[derive(Default)]
struct SummonStatus(Mutex<Option<String>>);

#[derive(Default)]
struct SummonRecording(AtomicBool);

fn valid_summon_key(key: &Shortcut) -> bool {
    if key
        .mods
        .intersects(Modifiers::CONTROL | Modifiers::ALT | Modifiers::SUPER)
    {
        return !(key.mods == Modifiers::ALT && key.key == Code::F4);
    }
    matches!(
        key.key,
        Code::F1
            | Code::F2
            | Code::F3
            | Code::F4
            | Code::F5
            | Code::F6
            | Code::F7
            | Code::F8
            | Code::F9
            | Code::F10
            | Code::F11
            | Code::F12
            | Code::F13
            | Code::F14
            | Code::F15
            | Code::F16
            | Code::F17
            | Code::F18
            | Code::F19
            | Code::F20
            | Code::F21
            | Code::F22
            | Code::F23
            | Code::F24
    )
}

fn is_disabled_summon_key(raw: &str) -> bool {
    let trimmed = raw.trim();
    trimmed.eq_ignore_ascii_case("none") || trimmed.eq_ignore_ascii_case("off")
}

fn is_default_summon_key(raw: &str) -> bool {
    let trimmed = raw.trim();
    trimmed.is_empty() || trimmed.eq_ignore_ascii_case("Alt+Space")
}

fn register_summon_shortcut(app: &tauri::AppHandle, raw: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    let state = app.state::<SummonKey>();
    let mut slot = state.0.lock().map_err(|e| e.to_string())?;
    let manager = app.global_shortcut();
    if is_disabled_summon_key(trimmed) {
        if let Some(old) = slot.take() {
            let _ = manager.unregister(old);
        }
        if let Ok(mut status) = app.state::<SummonStatus>().0.lock() {
            *status = None;
        }
        let _ = app.emit_to("island", "summon-shortcut-changed", "none");
        return Ok("none".to_string());
    }
    let effective = if trimmed.is_empty() {
        "Alt+Space"
    } else {
        trimmed
    };
    let next = effective
        .parse::<Shortcut>()
        .map_err(|_| format!("不支持的呼出快捷键格式：{effective}"))?;
    if !valid_summon_key(&next) {
        return Err("呼出快捷键需使用组合键（如 Alt+Space）或 F1–F24，且不可为 Alt+F4".into());
    }
    if *slot == Some(next) && manager.is_registered(next) {
        if let Ok(mut status) = app.state::<SummonStatus>().0.lock() {
            *status = None;
        }
        return Ok(effective.to_string());
    }
    if manager.is_registered(next) || manager.register(next).is_err() {
        return Err(format!(
            "全局呼出快捷键 {effective} 已被其他应用占用或系统不支持，请更换"
        ));
    }
    if let Some(old) = slot.replace(next) {
        if old != next {
            let _ = manager.unregister(old);
        }
    }
    if let Ok(mut status) = app.state::<SummonStatus>().0.lock() {
        *status = None;
    }
    let _ = app.emit_to("island", "summon-shortcut-changed", effective);
    Ok(effective.to_string())
}

#[tauri::command]
fn get_summon_status(state: tauri::State<'_, SummonStatus>) -> Option<String> {
    state.0.lock().ok().and_then(|g| g.clone())
}

#[tauri::command]
fn set_summon_recording(window: tauri::WebviewWindow, active: bool) {
    if window.label() == "main" {
        window
            .state::<SummonRecording>()
            .0
            .store(active, Ordering::Release);
    }
}

#[tauri::command]
fn bind_summon_key(window: tauri::WebviewWindow, shortcut: String) -> Result<String, String> {
    if window.label() != "main" {
        return Err("请从偏好设置修改呼出快捷键".into());
    }
    register_summon_shortcut(window.app_handle(), &shortcut)
}

#[tauri::command]
fn set_sense_pref(window: tauri::WebviewWindow, enabled: bool) {
    if window.label() == "main" {
        let _ = window.emit_to("island", "sense-pref", enabled);
    }
}

pub(crate) fn toggle_island(app: &tauri::AppHandle) {
    if app
        .state::<IslandEnabled>()
        .0
        .fetch_xor(true, Ordering::Relaxed)
    {
        if let Some(pill) = app.get_webview_window("island") {
            let _ = pill.hide();
        }
    } else {
        show_island(app);
    }
}

pub(crate) fn open_replay_from_tray(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        tauri::async_runtime::spawn(async move {
            if let Err(error) = replay::open_replay(window.clone()).await {
                if error != screenshot::ALREADY_ACTIVE {
                    open_launcher(window.app_handle().clone());
                    let _ = window.emit("capture-error", error);
                }
            }
        });
    }
}

pub(crate) fn trigger_reindex_from_tray(app: &tauri::AppHandle) {
    let state = app.state::<AppState>();
    state.indexer.spawn_reindex(state.db.clone());
}

pub(crate) fn open_check_update_from_tray(app: &tauri::AppHandle) {
    open_launcher(app.clone());
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.emit("flashfind:check-update", ());
    }
}

// A summon shortcut promotes an existing preview instead of dismissing it.
#[derive(Default)]
struct Previewing(AtomicBool);

#[derive(Default)]
struct ActiveApp(Mutex<Option<(String, String)>>);

#[cfg(target_os = "macos")]
fn detect_frontmost_app() -> Option<(String, String)> {
    use std::ffi::{c_char, c_void, CStr};
    extern "C" {
        fn desk_frontmost_app() -> *mut c_char;
        fn free(ptr: *mut c_void);
    }
    // SAFETY: desk_frontmost_app returns a newly strdup'd UTF-8 string or NULL.
    unsafe {
        let ptr = desk_frontmost_app();
        if ptr.is_null() {
            return None;
        }
        let raw = CStr::from_ptr(ptr).to_string_lossy().into_owned();
        free(ptr.cast());
        let (name, id) = raw.split_once('|').unwrap_or((raw.as_str(), ""));
        if name.is_empty() && id.is_empty() {
            None
        } else {
            Some((name.to_string(), id.to_string()))
        }
    }
}

#[cfg(windows)]
fn detect_frontmost_app() -> Option<(String, String)> {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetClassNameW, GetForegroundWindow, GetWindowTextW,
    };
    // SAFETY: fixed-size UTF-16 stack buffers passed with their exact capacities.
    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.is_null() {
            return None;
        }
        let mut class_buf = [0u16; 128];
        let class_len = GetClassNameW(hwnd, class_buf.as_mut_ptr(), class_buf.len() as i32);
        let class_name = if class_len > 0 {
            String::from_utf16_lossy(&class_buf[..class_len as usize])
        } else {
            String::new()
        };
        let mut title_buf = [0u16; 256];
        let title_len = GetWindowTextW(hwnd, title_buf.as_mut_ptr(), title_buf.len() as i32);
        let app_suffix = if title_len > 0 {
            let full = String::from_utf16_lossy(&title_buf[..title_len as usize]);
            full.rsplit(" - ").next().unwrap_or("").trim().to_string()
        } else {
            String::new()
        };
        if app_suffix.contains("手边") || app_suffix.eq_ignore_ascii_case("flashfind") {
            return None;
        }
        if app_suffix.is_empty() && class_name.is_empty() {
            None
        } else {
            Some((app_suffix, class_name))
        }
    }
}

#[cfg(not(any(target_os = "macos", windows)))]
fn detect_frontmost_app() -> Option<(String, String)> {
    None
}

#[tauri::command]
fn get_active_context(state: tauri::State<'_, ActiveApp>) -> Option<(String, String)> {
    state.0.lock().ok().and_then(|g| g.clone())
}

#[cfg(target_os = "macos")]
fn raise_topmost(win: &tauri::WebviewWindow, focus_app: bool, all_spaces: bool) {
    use std::ffi::c_void;
    extern "C" {
        fn desk_raise_window(ns_window: *mut c_void, focus_app: bool, all_spaces: bool);
    }
    if let Ok(ptr) = win.ns_window() {
        // SAFETY: ptr is a live NSWindow* owned by Tauri; desk_raise_window dispatches onto main queue.
        unsafe { desk_raise_window(ptr, focus_app, all_spaces) };
    }
}

#[cfg(not(target_os = "macos"))]
fn raise_topmost(_win: &tauri::WebviewWindow, _focus_app: bool, _all_spaces: bool) {}

// Only the explicit tray toggle on non-Windows platforms may disable the companion.
fn reveal_island(app: &tauri::AppHandle) {
    if !app.state::<IslandEnabled>().0.load(Ordering::Relaxed) {
        return;
    }
    if let Some(pill) = app.get_webview_window("island") {
        let _ = layout::place_island(&pill);
        let _ = pill.set_always_on_top(true);
        if pill.show().is_ok() {
            raise_topmost(&pill, false, true);
            let _ = pill.emit("greet", ());
            return;
        }
    }
    // Keep the app reachable even when the OS cannot restore a floating window.
    open_launcher(app.clone());
}

fn show_island(app: &tauri::AppHandle) {
    if !app
        .get_webview_window("main")
        .is_some_and(|w| w.is_visible().unwrap_or(false))
    {
        reveal_island(app);
    }
}

fn collapse(app: &tauri::AppHandle) {
    // A native exit dialog temporarily owns focus. Cancel must keep the current tab.
    if desktop_tray::confirming(app) {
        return;
    }
    // Ignore the blur and idle timers while screenshot or recording overlays own focus.
    if app.state::<screenshot::Capture>().active()
        || app.state::<recorder::RecorderState>().active()
    {
        return;
    }
    if let Some(win) = app.get_webview_window("main") {
        if !win.is_visible().unwrap_or(false) {
            reveal_island(app);
            return;
        }
        layout::remember(&win);
        if win.hide().is_ok() {
            if app.state::<Previewing>().0.swap(false, Ordering::Relaxed) {
                let _ = win.set_focusable(true);
            }
            let _ = win.emit("flashfind:rest", ());
            // Windows may still report visible immediately after hide. Do not recheck here.
            reveal_island(app);
        }
    }
}

#[tauri::command]
fn open_launcher(app: tauri::AppHandle) {
    show_launcher(&app, false);
}

// The companion can request the current status or confirm the version it displayed.
// Only the main window holds an updater resource and can download a signed package.
#[tauri::command]
fn companion_update(window: tauri::WebviewWindow, version: Option<String>) -> Result<(), String> {
    if window.label() != "island" || version.as_ref().is_some_and(|v| v.is_empty() || v.len() > 48) {
        return Err("无效的更新请求".into());
    }
    window.emit_to("main", "companion-update", version).map_err(|e| e.to_string())
}

// A delayed hover must not hide the drop target or reopen the panel during capture.
#[tauri::command]
fn hover_launcher(window: tauri::WebviewWindow, preview: bool) {
    let app = window.app_handle();
    if window.label() == "island"
        && window.is_visible().unwrap_or(false)
        && !drops::primary_held()
        && !app.state::<screenshot::Capture>().active()
        && !app.state::<recorder::RecorderState>().active()
    {
        show_launcher(app, preview);
    }
}

// The cursor can remain in the 12-pixel gap at the edge without entering the webview.
// Return only a hit test, accounting for mixed DPI and negative monitor coordinates.
#[tauri::command]
fn preview_contains_cursor(window: tauri::WebviewWindow) -> bool {
    if window.label() != "main" || !window.state::<Previewing>().0.load(Ordering::Relaxed) {
        return false;
    }
    let (Ok(cursor), Ok(origin), Ok(size)) = (
        window.cursor_position(), window.outer_position(), window.outer_size(),
    ) else { return false };
    let margin = 12. * window.scale_factor().unwrap_or(1.);
    let x = cursor.x - f64::from(origin.x);
    let y = cursor.y - f64::from(origin.y);
    x >= -margin && y >= -margin
        && x < f64::from(size.width) + margin && y < f64::from(size.height) + margin
}

// Only the preview suppresses activation. Explicit clicks and shortcuts still focus search.
fn show_launcher(app: &tauri::AppHandle, preview: bool) {
    if desktop_tray::confirming(app) {
        return;
    }
    if let Some(win) = app.get_webview_window("main") {
        let was_visible = win.is_visible().unwrap_or(false);
        if preview && was_visible {
            return;
        }
        if !was_visible {
            if let Some(active) = detect_frontmost_app() {
                if let Ok(mut slot) = app.state::<ActiveApp>().0.lock() {
                    *slot = Some(active.clone());
                }
                let _ = win.emit("flashfind:context", active);
            }
            if !preview {
                let state = app.state::<AppState>();
                state.indexer.maybe_refresh(state.db.clone(), 45);
            }
            let _ = layout::place(&win, None);
        }
        let _ = win.set_always_on_top(true);
        let _ = win.set_focusable(!preview);
        if win.show().is_err() {
            let _ = win.set_focusable(true);
            return;
        }
        #[cfg(windows)]
        if !was_visible {
            chat_drop::refresh_main(app);
        }
        app.state::<Previewing>().0.store(preview, Ordering::Relaxed);
        if let Some(pill) = app.get_webview_window("island") {
            let _ = pill.emit("pocket-close", ());
            let _ = pill.hide();
        }
        if preview {
            raise_topmost(&win, false, false);
            let _ = win.emit("flashfind:preview", ());
            return;
        }
        let _ = win.unminimize();
        let _ = win.set_focus();
        raise_topmost(&win, true, false);
        let _ = win.emit("flashfind:focus", ());
    }
}

fn toggle_window(app: &tauri::AppHandle) {
    if app.state::<Previewing>().0.load(Ordering::Relaxed) {
        open_launcher(app.clone());
    } else if app
        .get_webview_window("main")
        .is_some_and(|w| w.is_visible().unwrap_or(false))
    {
        collapse(app);
    } else {
        open_launcher(app.clone());
    }
}

// Only the updater in the main window can issue this fixed, version-specific notice.
#[tauri::command]
fn notify_update(window: tauri::WebviewWindow, version: String) -> Result<(), String> {
    use tauri_plugin_notification::NotificationExt;
    if window.label() != "main"
        || version.is_empty()
        || version.len() > 48
        || !version
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b".+-".contains(&b))
    {
        return Err("无效的更新通知".into());
    }
    window
        .notification()
        .builder()
        .title(format!("手边 v{version} 可更新"))
        .body("打开手边查看更新内容，确认后即可升级。")
        .show()
        .map_err(|e| e.to_string())
}

// Start in Rust even when a dialog owns the WebView or a page listener is being replaced.
fn start_capture(app: &tauri::AppHandle, quick: bool) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    if app.state::<screenshot::Capture>().active() || app.state::<recorder::RecorderState>().active()
    {
        return;
    }
    tauri::async_runtime::spawn(async move {
        if let Err(error) = screenshot::capture_region(window.clone(), quick, false).await {
            // Never steal focus from the active editor on key repeat.
            if error != screenshot::ALREADY_ACTIVE {
                open_launcher(window.app_handle().clone());
                let _ = window.emit("capture-error", error);
            }
        }
    });
}

// Launch the screen recording region picker from tray menus or shortcuts.
pub(crate) fn start_recording(app: &tauri::AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    if app.state::<screenshot::Capture>().active() || app.state::<recorder::RecorderState>().active()
    {
        return;
    }
    tauri::async_runtime::spawn(async move {
        if let Err(error) = recorder::start_record_picker(window.clone(), true).await {
            open_launcher(window.app_handle().clone());
            let _ = window.emit("capture-error", error);
        }
    });
}

// A packaged Windows app has no console. Report failures even before WebView2 is ready.
fn startup_error(message: &str) {
    eprintln!("{message}");
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::{MessageBoxW, MB_ICONERROR};
        let title: Vec<u16> = "手边 启动失败\0".encode_utf16().collect();
        let body: Vec<u16> = message.encode_utf16().chain([0]).collect();
        // Both nul-terminated strings remain alive until the synchronous dialog closes.
        unsafe {
            MessageBoxW(
                std::ptr::null_mut(),
                body.as_ptr(),
                title.as_ptr(),
                MB_ICONERROR,
            );
        }
    }
}

// Initialize the desktop services and report failures before the main panel can render.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Tauri setup failures can panic before run returns. Report only the component and line,
    // never the panic payload (which may contain user data). Restore the hook after setup.
    #[cfg(windows)]
    let original_hook = {
        let previous = std::panic::take_hook();
        let startup_thread = std::thread::current().id();
        std::panic::set_hook(Box::new(move |info| {
            // Hooks run before catch_unwind, including for recoverable background indexing errors.
            if std::thread::current().id() != startup_thread {
                return;
            }
            let location = info
                .location()
                .map(|loc| {
                    let file = std::path::Path::new(loc.file())
                        .file_name()
                        .unwrap_or_default();
                    format!("{}:{}", file.to_string_lossy(), loc.line())
                })
                .unwrap_or_default();
            startup_error(&format!(
                "初始化异常。请记录以下版本和错误位置。\n手边 {} · {location}",
                env!("CARGO_PKG_VERSION")
            ));
        }));
        previous
    };
    let database = match Database::open() {
        Ok(db) => db,
        Err(error) => {
            startup_error(&format!(
                "无法打开本地数据库。请检查用户目录写入权限、磁盘空间以及是否已运行手边。\n{error}"
            ));
            std::process::exit(1);
        }
    };
    let settings = database.get_settings();
    let db = Arc::new(Mutex::new(database));
    let clipboard_enabled = Arc::new(AtomicBool::new(settings.enable_clipboard));
    let indexer = IndexerState::new();

    // Start initial scan & periodic incremental indexing; clipboard watcher starts in setup with AppHandle
    indexer.spawn_reindex(db.clone());
    indexer.spawn_periodic(db.clone(), 120);
    let watcher_db = db.clone();
    let watcher_enabled = clipboard_enabled.clone();
    let initial_shortcut = settings.shortcut.clone();

    let app_state = AppState {
        db,
        indexer,
        clipboard_enabled,
    };

    // Tauri creates the configured WebViews before setup. The main window can
    // report exit activity while the island's WebView is still starting.
    let builder = tauri::Builder::default();
    #[cfg(windows)]
    let builder = builder.manage(chat_drop::Attachments::default());

    let result = builder
        .manage(desktop_tray::ExitState::default())
        .manage(app_state)
        .manage(desk::Paste::default())
        .manage(selection::Binding::default())
        .manage(screenshot::ReportFrame::default())
        .manage(screenshot::PinnedStore::default())
        .manage(screenshot::PocketShots::default())
        .manage(recorder::RecorderState::default())
        .manage(replay::ReplayRing::default())
        .manage(screenshot::Capture::default())
        .manage(screenshot::CaptureKey::default())
        .manage(screenshot::KeyRecorder::default())
        .manage(shot_ocr::OcrRelay::default())
        .manage(drops::Pending::default())
        .manage(pocket::Pocket::default())
        .manage(vdi::Picks::default())
        .manage(ActiveApp::default())
        .manage(Previewing::default())
        .manage(IslandEnabled(AtomicBool::new(true)))
        .manage(SummonKey::default())
        .manage(SummonStatus::default())
        .manage(SummonRecording::default())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if desk::handle_paste(app, shortcut, event.state) {
                        return;
                    }
                    if event.state != ShortcutState::Pressed {
                        return;
                    }
                    if recorder::handle_shortcut(app, shortcut) {
                        return;
                    }
                    if selection::handle(app, shortcut) {
                        return;
                    }
                    if app.state::<SummonKey>().matches(shortcut) {
                        if app.state::<SummonRecording>().0.load(Ordering::Acquire) {
                            let _ = app.emit_to("main", "summon-key-pressed", ());
                        } else {
                            toggle_window(app);
                        }
                    } else {
                        let quick = app.state::<screenshot::CaptureKey>().quick(shortcut);
                        if !app.state::<screenshot::KeyRecorder>().consume(app, quick) {
                            start_capture(app, quick);
                        }
                    }
                })
                .build(),
        )
        .setup(move |app| {
            clipboard::spawn_clipboard_watcher(
                app.handle().clone(),
                watcher_db.clone(),
                watcher_enabled.clone(),
            );
            // Windows draws a white non-client rim when shadow is enabled on a frameless window.
            #[cfg(target_os = "macos")]
            if let Some(main) = app.get_webview_window("main") {
                let _ = main.set_shadow(true);
            }
            // Explicitly opening the Windows app must produce a visible, focused window.
            #[cfg(windows)]
            {
                chat_drop::install(app.handle());
                // Explorer may be unavailable. The launcher and companion must still work.
                if let Err(error) = desktop_tray::install(app.handle()) {
                    eprintln!("Windows tray unavailable: {error}");
                }
                open_launcher(app.handle().clone());
            }
            #[cfg(target_os = "macos")]
            companion_drop::install(app.handle());
            #[cfg(not(windows))]
            show_island(app.handle());
            // Register persisted global summon shortcut (defaults to Alt+Space / Option+Space).
            // When the default Alt+Space is already held by another app (e.g. ChatGPT / PowerToys),
            // automatically fall back to the first available standard combo and persist it cleanly.
            if let Err(conflict) = register_summon_shortcut(app.handle(), &initial_shortcut) {
                let mut resolved = false;
                if is_default_summon_key(&initial_shortcut) {
                    for candidate in ["Alt+Shift+Space", "Ctrl+Shift+Space", "Alt+Q"] {
                        if let Ok(bound) = register_summon_shortcut(app.handle(), candidate) {
                            let state = app.state::<AppState>();
                            let db = state.lock_db();
                            let mut updated = db.get_settings();
                            updated.shortcut = bound;
                            let _ = db.save_settings(&updated);
                            resolved = true;
                            break;
                        }
                    }
                }
                if !resolved {
                    if let Ok(mut status) = app.state::<SummonStatus>().0.lock() {
                        *status = Some(conflict);
                    }
                }
            }

            // Other desktops keep their existing menu and optional companion toggle.
            #[cfg(not(windows))]
            {
                let show_i = MenuItem::with_id(app, "show", "显示 / 隐藏 手边", true, None::<&str>)?;
                let pocket_i = MenuItem::with_id(app, "pocket", "随手口袋", true, None::<&str>)?;
                let island_i =
                    MenuItem::with_id(app, "island", "显示 / 隐藏悬浮入口", true, None::<&str>)?;
                let capture_i = MenuItem::with_id(app, "capture", "区域截图", true, None::<&str>)?;
                let ocr_i = MenuItem::with_id(app, "quick-ocr", "框选识字", true, None::<&str>)?;
                let record_i = MenuItem::with_id(app, "record", "屏幕录制", true, None::<&str>)?;
                let replay_i = MenuItem::with_id(app, "replay", "回看刚才 30 秒", true, None::<&str>)?;
                let reindex_i =
                    MenuItem::with_id(app, "reindex", "立即刷新本地索引", true, None::<&str>)?;
                let update_i =
                    MenuItem::with_id(app, "check_update", "检查软件更新", true, None::<&str>)?;
                let quit_i = MenuItem::with_id(app, "quit", "退出手边", true, None::<&str>)?;
                let menu = Menu::with_items(
                    app,
                    &[
                        &show_i, &pocket_i, &capture_i, &ocr_i, &record_i, &replay_i, &island_i,
                        &reindex_i, &update_i, &quit_i,
                    ],
                )?;

                let mut tray_builder = TrayIconBuilder::new()
                    .menu(&menu)
                    .show_menu_on_left_click(false)
                    .tooltip("手边 — 点击或使用快捷键呼出")
                    .on_menu_event(|app, event| match event.id.as_ref() {
                        "show" => toggle_window(app),
                        "pocket" => {
                            open_launcher(app.clone());
                            let _ = app.emit_to("main", "desk-tools", ());
                        }
                        "capture" => start_capture(app, false),
                        "quick-ocr" => start_capture(app, true),
                        "record" => start_recording(app),
                        "replay" => open_replay_from_tray(app),
                        "island" => toggle_island(app),
                        "reindex" => trigger_reindex_from_tray(app),
                        "check_update" => open_check_update_from_tray(app),
                        "quit" => desktop_tray::confirm_exit(app),
                        _ => {}
                    })
                    .on_tray_icon_event(|tray, event| {
                        if let TrayIconEvent::Click {
                            button: MouseButton::Left,
                            button_state: MouseButtonState::Up,
                            ..
                        } = event
                        {
                            toggle_window(tray.app_handle());
                        }
                    });

                #[cfg(target_os = "macos")]
                {
                    tray_builder = tray_builder.icon_templated(tauri::include_image!("icons/tray.png"));
                }
                #[cfg(not(target_os = "macos"))]
                if let Some(icon) = app.default_window_icon().cloned() {
                    tray_builder = tray_builder.icon(icon);
                }
                // A missing system tray should not prevent startup.
                if let Err(error) = tray_builder.build(app) {
                    eprintln!("Tray unavailable: {error}");
                    open_launcher(app.handle().clone());
                }
            }
            #[cfg(windows)]
            std::panic::set_hook(original_hook);
            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, position }) = event {
                if window.label() == "island" && paths.is_empty() {
                    let _ = window.emit("companion-mood", serde_json::json!({
                        "mood":"catch", "text":"请先另存再拖入"
                    }));
                } else if window.label() == "main" && paths.is_empty() {
                    let _ = window.emit_to("main", "pocket-error", "请先下载或另存再拖入");
                } else if matches!(window.label(), "main" | "island") && !paths.is_empty() {
                    drops::receive(window, paths, [position.x, position.y]);
                }
            }
            // Screenshot and recording overlays are disposable; clean up state on destroy.
            if window.label().starts_with("shot-") {
                if matches!(event, tauri::WindowEvent::Destroyed) {
                    screenshot::finish(window.app_handle(), window.label());
                }
                return;
            }
            if window.label().starts_with("record-") {
                if matches!(event, tauri::WindowEvent::Destroyed) {
                    recorder::handle_window_destroyed(window.app_handle(), window.label());
                }
                return;
            }
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                if window.label() == "main" {
                    collapse(window.app_handle());
                } else {
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            drops::take_dropped_files,
            pocket::pocket_read,
            pocket::pocket_change,
            pocket_drag::drag_pocket_files,
            drops::paste_pocket_files,
            drops::vdi_pointer_held,
            selection::bind_selection,
            screenshot::take_report_frame,
            desk::paste_queue,
            desk::desk_files,
            desk::desk_hover_open,
            desk::companion_mood,
            desk::desk_read_image,
            desk::desk_save_image,
            desk::desk_backup,
            desk::open_tools,
            clipboard::history_options,
            clipboard::history_image,
            screenshot::next_frame,
            open_launcher,
            hover_launcher,
            preview_contains_cursor,
            get_active_context,
            layout::resize_launcher,
            layout::move_island,
            layout::flight_frame,
            layout::pocket_frame,
            #[cfg(windows)]
            chat_drop::pocket_drop_mode,
            desktop_tray::request_exit,
            desktop_tray::set_exit_activity,
            layout::get_dock,
            layout::set_dock,
            commands::search_all,
            commands::upsert_quick_item,
            favicon::saved_sites,
            favicon::fill_site_title,
            favicon::preview_website,
            commands::delete_quick_item,
            commands::delete_records,
            commands::record_quick_use,
            commands::export_quick_items,
            commands::import_quick_items,
            commands::get_settings,
            commands::save_settings,
            commands::trigger_reindex,
            commands::get_stats,
            commands::get_default_watch_dirs,
            commands::discover_chat_dirs,
            commands::copy_text,
            notify_update,
            companion_update,
            screenshot::bind_capture,
            screenshot::record_capture_key,
            screenshot::present_editor,
            screenshot::capture_region,
            screenshot::take_frame,
            shot_ocr::read_selection,
            shot_ocr::ocr_engine_status,
            shot_ocr::ocr_read_asset,
            shot_ocr::ocr_take_crop,
            shot_ocr::ocr_complete_job,
            screenshot::pin_frame,
            screenshot::register_pin,
            screenshot::take_compare_pin,
            screenshot::export_frame,
            recorder::start_record_picker,
            recorder::record_from_shot,
            recorder::record_picker_meta,
            recorder::record_take_picker_frame,
            recorder::record_present_picker,
            recorder::record_begin,
            recorder::record_meta,
            recorder::record_status,
            recorder::record_pull_frame,
            recorder::record_set_paused,
            recorder::record_stop_capture,
            recorder::record_finish,
            recorder::record_finish_native,
            recorder::record_store_variant,
            recorder::record_read_file,
            recorder::record_save_as,
            recorder::record_cancel,
            replay::replay_status,
            replay::open_replay,
            replay::replay_frames,
            replay::take_replay_frame,
            commands::open_path,
            commands::reveal_in_folder,
            vdi::pick_vdi_folder,
            vdi::list_vdi_folder,
            vdi::delete_vdi_entry,
            commands::deliver_to_vdi_dir,
            commands::deliver_vdi_archive,
            commands::delete_clipboard_entry,
            commands::toggle_pin_clipboard,
            commands::clear_clipboard_history,
            commands::hide_main_window,
            autostart::get_autostart,
            autostart::set_autostart,
            get_summon_status,
            set_summon_recording,
            bind_summon_key,
            set_sense_pref,
        ])
        .build(tauri::generate_context!())
        .map(|app| app.run(|_handle, _event| {
            // Tauri exits the process after Exit, so do not rely on static state destructors.
            if matches!(_event, tauri::RunEvent::Exit) {
                screenshot::cleanup_pocket_shots(_handle);
                recorder::cleanup(_handle);
                #[cfg(windows)]
                chat_drop::cleanup(_handle);
            }
        }));
    if let Err(error) = result {
        startup_error(&format!(
            "无法启动桌面窗口。{}\n{error}",
            if cfg!(windows) {
                "请检查 Microsoft Edge WebView2 运行时是否可用。"
            } else {
                ""
            }
        ));
        std::process::exit(1);
    }
}

#[cfg(test)]
mod summon_tests {
    use super::*;

    #[test]
    fn summon_shortcut_validation_allows_chords_and_fn_keys_only() {
        assert!(valid_summon_key(&"Alt+Space".parse::<Shortcut>().unwrap()));
        assert!(valid_summon_key(
            &"Ctrl+Shift+Space".parse::<Shortcut>().unwrap()
        ));
        assert!(valid_summon_key(&"F2".parse::<Shortcut>().unwrap()));
        assert!(!valid_summon_key(&"Alt+F4".parse::<Shortcut>().unwrap()));
        assert!(!valid_summon_key(&"KeyA".parse::<Shortcut>().unwrap()));
        assert!(is_disabled_summon_key("none"));
        assert!(is_disabled_summon_key(" OFF "));
        assert!(!is_disabled_summon_key("Alt+Space"));
        assert!(is_default_summon_key(""));
        assert!(is_default_summon_key("Alt+Space"));
        assert!(!is_default_summon_key("Alt+Q"));
    }
}

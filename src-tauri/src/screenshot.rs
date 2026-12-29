use std::sync::Mutex;
use tauri::{
    ipc::{Channel, InvokeBody, Request, Response},
    Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};
use tauri_plugin_dialog::DialogExt;

use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut};

// Register a replacement before releasing the working shortcut.
#[derive(Default)]
pub struct CaptureKey(Mutex<[Option<Shortcut>; 2]>);

impl CaptureKey {
    // Order is fixed: regular screenshot, then direct OCR.
    pub fn quick(&self, shortcut: &Shortcut) -> bool {
        self.0.lock().is_ok_and(|keys| keys[1] == Some(*shortcut))
    }
}

// The recorder exists only while the user is actively assigning a shortcut in Settings.
#[derive(Default)]
pub struct KeyRecorder(Mutex<Option<Channel<bool>>>);

impl KeyRecorder {
    // A stale or hidden recorder must never swallow global shortcuts.
    pub fn consume(&self, app: &tauri::AppHandle, quick: bool) -> bool {
        self.forward(quick, || {
            app.get_webview_window("main").is_some_and(|window| {
                window.is_visible().unwrap_or(false) && window.is_focused().unwrap_or(false)
            })
        })
    }

    // Ordinary capture never needs to query or wake the launcher.
    fn forward(&self, quick: bool, focused: impl FnOnce() -> bool) -> bool {
        let channel = self.0.lock().ok().and_then(|guard| guard.clone());
        channel.is_some_and(|channel| focused() && channel.send(quick).is_ok())
    }
}

#[tauri::command]
pub fn record_capture_key(
    window: tauri::Webview,
    channel: Option<tauri::ipc::JavaScriptChannelId>,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("请从偏好设置录入快捷键".into());
    }
    let next = channel.map(|id| id.channel_on(window.clone()));
    *window.state::<KeyRecorder>().0.lock().map_err(err)? = next;
    Ok(())
}

// Keep unmodified letters and digits available for typing, including in other applications.
fn valid_capture_key(key: &Shortcut) -> bool {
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

// Keep fixed action slots even if only OCR can be registered. Startup may fall back
// per action, but an occupied replacement must never discard the user's working keys.
fn replace_capture_keys(
    previous: &mut [Option<Shortcut>; 2],
    keys: &[String],
    allow_local: [bool; 2],
    mut register: impl FnMut(Shortcut) -> bool,
    mut unregister: impl FnMut(Shortcut) -> Result<(), String>,
) -> Result<Vec<String>, String> {
    let mut next = [None; 2];
    for (i, value) in keys.iter().enumerate() {
        let key = value.parse::<Shortcut>().map_err(err)?;
        if !valid_capture_key(&key) || next.contains(&Some(key)) {
            return Err("请使用两个不同的功能键或组合键".into());
        }
        next[i] = Some(key);
    }
    let mut added = Vec::new();
    let mut removed = Vec::new();
    let mut local = Vec::new();
    for (i, slot) in next.iter_mut().enumerate() {
        let Some(key) = *slot else { continue };
        if previous.contains(slot) {
            continue;
        }
        if register(key) {
            added.push(key);
        } else if allow_local[i] {
            *slot = None;
            local.push(keys[i].clone());
        } else {
            for k in added {
                let _ = unregister(k);
            }
            let action = ["开始截图", "框选识字"][i];
            return Err(format!(
                "「{action}」{} 已被占用或系统不支持，已保留原快捷键",
                keys[i]
            ));
        }
    }
    for &old in previous
        .iter()
        .flatten()
        .filter(|&&key| !next.contains(&Some(key)))
    {
        if let Err(error) = unregister(old) {
            for k in added {
                let _ = unregister(k);
            }
            for k in removed {
                register(k);
            }
            return Err(error);
        }
        removed.push(old);
    }
    *previous = next;
    Ok(local)
}

// Only the launcher may change the two global bindings, or release both on opt-out.
#[tauri::command]
pub fn bind_capture(
    window: WebviewWindow,
    keys: Vec<String>,
    allow_local: Option<[bool; 2]>,
) -> Result<Vec<String>, String> {
    if window.label() != "main" || !matches!(keys.len(), 0 | 2) {
        return Err("请从主面板设置截图快捷键".into());
    }
    let state = window.state::<CaptureKey>();
    let mut previous = state.0.lock().map_err(err)?;
    let manager = window.global_shortcut();
    replace_capture_keys(
        &mut previous,
        &keys,
        allow_local.unwrap_or_default(),
        |key| !manager.is_registered(key) && manager.register(key).is_ok(),
        |key| manager.unregister(key).map_err(err),
    )
}

// Only one selection may cover the screen. Pinned windows are independent.
#[derive(Default)]
pub struct Capture(Mutex<Option<Session>>);
struct Session {
    label: String,
    origin: PhysicalPosition<i32>,
    size: PhysicalSize<u32>,
    panel: Panel,
    restore_focus: bool,
    frame: Option<Frame>,
}

// A shortcut freezes the current desktop immediately. The scissors button waits
// until the editor is ready before briefly clearing the panel from the desktop.
enum Frame {
    Running(tauri::async_runtime::JoinHandle<Result<Vec<u8>, String>>),
    AfterHide(f64),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Panel {
    Keep,
    Clear,
    Hidden,
}

impl Panel {
    fn for_capture(visible: bool, clear_panel: bool) -> Self {
        match (visible, clear_panel) {
            (false, _) => Self::Hidden,
            (true, true) => Self::Clear,
            (true, false) => Self::Keep,
        }
    }
}

impl Capture {
    // The editor taking focus is not a request to dismiss the launcher.
    pub fn active(&self) -> bool {
        self.0.lock().is_ok_and(|session| session.is_some())
    }
}

fn err(error: impl std::fmt::Display) -> String {
    error.to_string()
}

// Keep the screen stationary when Windows shows the full-screen editor or hides
// the scissors panel. This flag is local to our own HWND, never a system setting.
#[cfg(windows)]
pub(crate) fn suppress_transition(window: &WebviewWindow, suppress: bool) {
    use windows_sys::Win32::Graphics::Dwm::{
        DwmSetWindowAttribute, DWMWA_TRANSITIONS_FORCEDISABLED,
    };
    if let Ok(handle) = window.hwnd() {
        let value = i32::from(suppress);
        // SAFETY: DWM copies this BOOL during the call. Unsupported effects are optional.
        unsafe {
            DwmSetWindowAttribute(
                handle.0,
                DWMWA_TRANSITIONS_FORCEDISABLED as u32,
                std::ptr::from_ref(&value).cast(),
                std::mem::size_of_val(&value) as u32,
            );
        }
    }
}

// Hand off only the flattened selection to the main window, never the full desktop frame.
#[derive(Default)]
pub struct ReportFrame(Mutex<Option<Vec<u8>>>);

// Keep temporary PNGs stashed from pinned screenshots alive for the current session so pocket
// drag-out, copy, ZIP and VDI delivery can read them; cleaned up automatically on app exit.
#[derive(Default)]
pub struct PocketShots(Mutex<Vec<std::path::PathBuf>>);

impl PocketShots {
    const MAX_DIRS: usize = 50;

    fn stage(&self, bytes: &[u8]) -> Result<(std::path::PathBuf, std::path::PathBuf), String> {
        if bytes.len() > 24 * 1024 * 1024 {
            return Err("钉图超过 24 MB，请另存为本地文件".into());
        }
        let dir = std::env::temp_dir().join(format!("AtHand-pin-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).map_err(err)?;
        let name = chrono::Local::now()
            .format("手边钉图-%Y%m%d-%H%M%S.png")
            .to_string();
        let file = dir.join(name);
        if let Err(error) = std::fs::write(&file, bytes) {
            let _ = std::fs::remove_dir_all(&dir);
            return Err(error.to_string());
        }
        let mut dirs = self.0.lock().map_err(err)?;
        dirs.push(dir.clone());
        while dirs.len() > Self::MAX_DIRS {
            let old = dirs.remove(0);
            let _ = std::fs::remove_dir_all(old);
        }
        Ok((dir, file))
    }

    fn rollback(&self, dir: &std::path::Path) {
        if let Ok(mut dirs) = self.0.lock() {
            dirs.retain(|existing| existing != dir);
        }
        let _ = std::fs::remove_dir_all(dir);
    }

    fn clear(&self) {
        if let Ok(mut dirs) = self.0.lock() {
            for dir in dirs.drain(..) {
                let _ = std::fs::remove_dir_all(dir);
            }
        }
    }
}

pub fn cleanup_pocket_shots(app: &tauri::AppHandle) {
    app.state::<PocketShots>().clear();
}

// Keep live pinned PNGs in RAM only while their pin windows exist, enabling 2-pin diff compare.
#[derive(Default)]
pub struct PinnedStore(Mutex<Vec<(String, Vec<u8>)>>);

impl PinnedStore {
    const MAX_PINS: usize = 12;
    const MAX_TOTAL_BYTES: usize = 48 * 1024 * 1024;

    fn upsert(&self, label: String, bytes: Vec<u8>) -> Result<usize, String> {
        let mut pins = self.0.lock().map_err(err)?;
        pins.retain(|(existing, _)| existing != &label);
        pins.push((label, bytes));
        let mut total: usize = pins.iter().map(|(_, b)| b.len()).sum();
        while pins.len() > Self::MAX_PINS || (total > Self::MAX_TOTAL_BYTES && pins.len() > 1) {
            total -= pins.remove(0).1.len();
        }
        Ok(pins.len())
    }

    fn remove(&self, label: &str) -> usize {
        let Ok(mut pins) = self.0.lock() else {
            return 0;
        };
        pins.retain(|(existing, _)| existing != label);
        pins.len()
    }

    fn peer(&self, label: &str, offset: usize) -> Result<Vec<u8>, String> {
        let pins = self.0.lock().map_err(err)?;
        let peers: Vec<&Vec<u8>> = pins
            .iter()
            .rev()
            .filter(|(existing, _)| existing != label)
            .map(|(_, bytes)| bytes)
            .collect();
        if peers.is_empty() {
            return Err("再钉一张图即可叠加对比".into());
        }
        Ok(peers[offset % peers.len()].clone())
    }
}

#[tauri::command]
pub fn register_pin(window: WebviewWindow, request: Request<'_>) -> Result<usize, String> {
    if !window.label().starts_with("shot-") {
        return Err("无效的钉图窗口".into());
    }
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("缺少 PNG 数据".into());
    };
    if !bytes.starts_with(b"\x89PNG\r\n\x1a\n") || bytes.len() > 16 * 1024 * 1024 {
        return Err("钉图数据无效或超过 16 MB".into());
    }
    let count = window
        .state::<PinnedStore>()
        .upsert(window.label().to_string(), bytes.clone())?;
    let _ = window.app_handle().emit("pin-count", count);
    Ok(count)
}

#[tauri::command]
pub fn take_compare_pin(window: WebviewWindow, offset: usize) -> Result<Response, String> {
    if !window.label().starts_with("shot-") {
        return Err("无效的钉图窗口".into());
    }
    let bytes = window
        .state::<PinnedStore>()
        .peer(window.label(), offset)?;
    Ok(Response::new(bytes))
}

#[tauri::command]
pub fn take_report_frame(window: WebviewWindow) -> Result<Response, String> {
    if window.label() != "main" {
        return Err("请从主面板读取报告截图".into());
    }
    let state = window.state::<ReportFrame>();
    let bytes = state.0.lock().map_err(err)?.take().ok_or("截图已取出")?;
    Ok(Response::new(bytes))
}

// Hand off an active screenshot session directly to the screen recorder without flashing the launcher.
pub(crate) fn handoff_to_record(
    app: &tauri::AppHandle,
    label: &str,
) -> Option<(PhysicalPosition<i32>, PhysicalSize<u32>, bool)> {
    let state = app.state::<Capture>();
    let mut active = state.0.lock().ok()?;
    let session = active.take_if(|s| s.label == label)?;
    Some((session.origin, session.size, session.panel != Panel::Hidden))
}

// A closed editor releases the frozen frame, including on Alt+F4 or failed startup.
pub fn finish(app: &tauri::AppHandle, label: &str) {
    end_session(app, label, false);
}

// A newly pinned image keeps keyboard focus for copy and OCR.
fn end_session(app: &tauri::AppHandle, label: &str, pinned: bool) {
    app.state::<crate::replay::ReplayRing>().clear_snapshot(label);
    let remaining_pins = app.state::<PinnedStore>().remove(label);
    let _ = app.emit("pin-count", remaining_pins);
    let state = app.state::<Capture>();
    let Ok(mut active) = state.0.lock() else {
        return;
    };
    // Closing an old pin must never release another editor's session.
    let Some(session) = active.take_if(|s| s.label == label) else {
        return;
    };
    drop(active);
    let report = app.state::<ReportFrame>().0.lock().is_ok_and(|frame| frame.is_some());
    match session.panel {
        Panel::Clear => {
            if let Some(main) = app.get_webview_window("main") {
                // Restore the same window, position and draft without running launcher layout.
                let _ = main.show();
                let _ = main.set_focus();
                #[cfg(windows)]
                suppress_transition(&main, false);
            }
        }
        Panel::Hidden if !report => crate::show_island(app),
        Panel::Hidden => {}
        // Restore keyboard input and the next outside-click notification without reopening the panel.
        Panel::Keep if session.restore_focus && !pinned && !report => {
            if let Some(main) = app.get_webview_window("main") {
                if main.is_visible().unwrap_or(false) {
                    let _ = main.set_focus();
                }
            }
        }
        Panel::Keep => {}
    }
    if report {
        crate::open_launcher(app.clone());
    }
    let _ = app.emit_to("main", "capture-ended", report);
}

// Only wait for a compositor update if we actually removed a window.
fn start_frame(
    origin: PhysicalPosition<i32>,
    size: PhysicalSize<u32>,
    scale: f64,
    removed: bool,
) -> tauri::async_runtime::JoinHandle<Result<Vec<u8>, String>> {
    tauri::async_runtime::spawn_blocking(move || {
        if removed {
            #[cfg(windows)]
            // SAFETY: DwmFlush takes no handles and runs off the UI thread.
            if unsafe { windows_sys::Win32::Graphics::Dwm::DwmFlush() } < 0 {
                std::thread::sleep(std::time::Duration::from_millis(50));
            }
            #[cfg(not(windows))]
            std::thread::sleep(std::time::Duration::from_millis(80));
        }
        freeze(origin, size, scale)
    })
}

pub const ALREADY_ACTIVE: &str = "请先完成当前截图";

// Reserve one session before starting any screen access or changing window visibility.
#[tauri::command]
pub async fn capture_region(
    window: WebviewWindow,
    quick: bool,
    clear_panel: bool,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("请从手边面板发起截图".into());
    }
    #[cfg(target_os = "macos")]
    ensure_screen_access()?;
    // A hidden launcher may be on another display after a global shortcut.
    let visible = window.is_visible().map_err(err)?;
    let panel = Panel::for_capture(visible, clear_panel);
    let restore_focus = panel == Panel::Keep && window.is_focused().unwrap_or(false);
    let monitor = if visible {
        window.current_monitor().map_err(err)?
    } else {
        window
            .cursor_position()
            .ok()
            .and_then(|p| window.monitor_from_point(p.x, p.y).ok().flatten())
    }
    .or_else(|| window.primary_monitor().ok().flatten())
    .ok_or("未找到当前屏幕")?;
    let origin = *monitor.position();
    let size = *monitor.size();
    let scale = monitor.scale_factor();
    if size.width as u64 * size.height as u64 > 40_000_000 {
        return Err("屏幕尺寸过大，请降低分辨率后再试".into());
    }
    let app = window.app_handle().clone();
    let mode = if quick { "text" } else { "edit" };
    let label = format!("shot-{mode}-{}", uuid::Uuid::new_v4());
    {
        let state = app.state::<Capture>();
        let mut active = state.0.lock().map_err(err)?;
        if active.is_some() {
            return Err(ALREADY_ACTIVE.into());
        }
        *active = Some(Session {
            label: label.clone(),
            origin,
            size,
            panel,
            restore_focus,
            frame: None,
        });
    }
    // Suspend blur and idle handlers before the editor acquires focus.
    let _ = app.emit_to("main", "capture-started", ());
    let result = (|| {
        let mut removed = false;
        if let Some(entry) = app.get_webview_window("island") {
            if entry.is_visible().map_err(err)? {
                entry.hide().map_err(err)?;
                removed = true;
            }
        }
        let frame = match panel {
            Panel::Clear => Frame::AfterHide(scale),
            _ => Frame::Running(start_frame(origin, size, scale, removed)),
        };
        #[cfg(windows)]
        if quick {
            crate::shot_ocr::warm_up();
        }
        app.state::<Capture>()
            .0
            .lock()
            .map_err(err)?
            .as_mut()
            .ok_or("截图已取消")?
            .frame = Some(frame);
        WebviewWindowBuilder::new(&app, label.clone(), WebviewUrl::default())
            .title("手边 · 截图标注")
            .decorations(false)
            .shadow(false)
            .always_on_top(true)
            .focused(false)
            .visible(false)
            .skip_taskbar(true)
            .resizable(false)
            .build()
            .map_err(err)?;
        Ok(())
    })();
    if result.is_err() {
        finish(&app, &label);
    }
    result
}

// Open the full-screen editor in replay mode without taking a new live desktop frame.
pub fn open_replay_window(window: &WebviewWindow, label: &str) -> Result<(), String> {
    let visible = window.is_visible().map_err(err)?;
    let monitor = if visible {
        window.current_monitor().map_err(err)?
    } else {
        window.primary_monitor().ok().flatten()
    }
    .or_else(|| window.primary_monitor().ok().flatten())
    .ok_or("未找到当前屏幕")?;
    let origin = *monitor.position();
    let size = *monitor.size();
    let app = window.app_handle().clone();
    {
        let state = app.state::<Capture>();
        let mut active = state.0.lock().map_err(err)?;
        if active.is_some() {
            return Err(ALREADY_ACTIVE.into());
        }
        *active = Some(Session {
            label: label.to_string(),
            origin,
            size,
            panel: Panel::for_capture(visible, visible),
            restore_focus: false,
            frame: None,
        });
    }
    let _ = app.emit_to("main", "capture-started", ());
    let build = (|| {
        if visible {
            let _ = window.hide();
        }
        if let Some(entry) = app.get_webview_window("island") {
            let _ = entry.hide();
        }
        let editor = WebviewWindowBuilder::new(&app, label.to_string(), WebviewUrl::default())
            .title("手边 · 30 秒回看")
            .decorations(false)
            .shadow(false)
            .always_on_top(true)
            .focused(false)
            .visible(false)
            .skip_taskbar(true)
            .resizable(false)
            .build()
            .map_err(err)?;
        editor.set_position(origin).map_err(err)?;
        editor.set_size(size).map_err(err)?;
        Ok(())
    })();
    if let Err(e) = build {
        finish(&app, label);
        return Err(e);
    }
    Ok(())
}

// Transfer each frame once. Drop the session lock before calling window APIs or awaiting IPC.
#[tauri::command]
pub async fn take_frame(window: WebviewWindow) -> Result<Response, String> {
    let state = window.state::<Capture>();
    let (origin, size, frame) = {
        let mut active = state.0.lock().map_err(err)?;
        let session = active
            .as_mut()
            .filter(|s| s.label == window.label())
            .ok_or("截图会话无效")?;
        (
            session.origin,
            session.size,
            session.frame.take().ok_or("截图已读取")?,
        )
    };
    #[cfg(windows)]
    suppress_transition(&window, true);
    window.set_position(origin).map_err(err)?;
    window.set_size(size).map_err(err)?;
    let task = match frame {
        Frame::Running(task) => task,
        Frame::AfterHide(scale) => {
            let main = window.get_webview_window("main").ok_or("找不到手边面板")?;
            #[cfg(windows)]
            suppress_transition(&main, true);
            main.hide().map_err(err)?;
            start_frame(origin, size, scale, true)
        }
    };
    Ok(Response::new(task.await.map_err(err)??))
}

// Show the frozen frame above the launcher, which uses NSStatusWindowLevel on macOS.
#[tauri::command]
pub fn present_editor(window: WebviewWindow) -> Result<(), String> {
    let state = window.state::<Capture>();
    if !state.0.lock().map_err(err)?.as_ref().is_some_and(|s| s.label == window.label()) {
        return Err("截图会话已结束".into());
    }
    window.show().map_err(err)?;
    let _ = window.set_always_on_top(true);
    let _ = window.set_focus();
    crate::raise_topmost(&window, true, false);
    Ok(())
}

// Each click requests exactly one more frame after the user manually scrolls.
#[tauri::command]
pub async fn next_frame(window: WebviewWindow) -> Result<Response, String> {
    let (origin, size) = {
        let state = window.state::<Capture>();
        let active = state.0.lock().map_err(err)?;
        let s = active
            .as_ref()
            .filter(|s| s.label == window.label() && s.frame.is_none())
            .ok_or("截图会话无效")?;
        (s.origin, s.size)
    };
    let scale = window.scale_factor().map_err(err)?;
    window.hide().map_err(err)?;
    let result = tauri::async_runtime::spawn_blocking(move || {
        std::thread::sleep(std::time::Duration::from_secs(3));
        freeze(origin, size, scale)
    })
    .await;
    present_editor(window)?;
    Ok(Response::new(result.map_err(err)??))
}

// Keep the original screen coordinates when turning a selection into a floating reference.
#[tauri::command]
pub fn pin_frame(
    window: WebviewWindow,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
) -> Result<(), String> {
    let state = window.state::<Capture>();
    let (origin, size) = {
        let active = state.0.lock().map_err(err)?;
        let session = active
            .as_ref()
            .filter(|s| s.label == window.label())
            .ok_or("截图会话无效")?;
        (session.origin, session.size)
    };
    if ![x, y, width, height]
        .iter()
        .all(|v| v.is_finite() && (0.0..=1.0).contains(v))
        || width == 0.
        || height == 0.
    {
        return Err("选区无效".into());
    }
    let scale = window.scale_factor().map_err(err)?;
    let (left, w) = pin_axis(origin.x, size.width, x, width, 136. * scale);
    let (top, h) = pin_axis(origin.y, size.height, y, height, 58. * scale);
    window.set_size(PhysicalSize::new(w, h)).map_err(err)?;
    window
        .set_position(PhysicalPosition::new(left, top))
        .map_err(err)?;
    let _ = window.set_title("手边 · 钉图");
    end_session(window.app_handle(), window.label(), true);
    Ok(())
}

// Leave space for the close/copy buttons even for tiny crops at screen edges.
fn pin_axis(origin: i32, size: u32, start: f64, fraction: f64, min: f64) -> (i32, u32) {
    let len = (fraction * size as f64).max(min).round() as u32;
    let len = len.min(size);
    (
        origin + ((start * size as f64).round() as u32).min(size - len) as i32,
        len,
    )
}

// Only the cropped, flattened PNG crosses this boundary. The user chooses any save path.
#[tauri::command]
pub async fn export_frame(window: WebviewWindow, request: Request<'_>) -> Result<bool, String> {
    let action = request.headers().get("x-output").and_then(|v| v.to_str().ok());
    if !window.label().starts_with("shot-") && window.label() != "main" {
        return Err("无效的截图窗口".into());
    }
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("缺少 PNG 数据".into());
    };
    if !bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Err("图像格式无效".into());
    }
    if action == Some("report") {
        let capture = window.state::<Capture>();
        let active = capture.0.lock().map_err(err)?;
        if !active.as_ref().is_some_and(|s| s.label == window.label()) {
            return Err("请在当前截图中添加".into());
        }
        if bytes.len() > 12 * 1024 * 1024 {
            return Err("单张截图超过 12 MB，请缩小选区".into());
        }
        let state = window.state::<ReportFrame>();
        let mut pending = state.0.lock().map_err(err)?;
        if pending.is_some() {
            return Err("请等待上一张截图加入报告".into());
        }
        *pending = Some(bytes.clone());
        return Ok(true);
    }
    if action == Some("pocket") {
        let store = window.state::<PocketShots>();
        let (dir, file) = store.stage(bytes)?;
        let path_str = file.to_string_lossy().into_owned();
        if let Err(message) = crate::pocket::add_path(window.app_handle(), path_str) {
            store.rollback(&dir);
            return Err(message.into());
        }
        return Ok(true);
    }
    if action == Some("save") {
        let name = chrono::Local::now()
            .format("手边-%Y%m%d-%H%M%S.png")
            .to_string();
        let Some(path) = window
            .dialog()
            .file()
            .set_parent(&window)
            .add_filter("PNG", &["png"])
            .set_file_name(name)
            .blocking_save_file()
        else {
            return Ok(false);
        };
        let path = path.into_path().map_err(err)?;
        if !path
            .extension()
            .is_some_and(|s| s.eq_ignore_ascii_case("png"))
        {
            return Err("请以 .png 为扩展名保存".into());
        }
        std::fs::write(path, bytes).map_err(err)?;
    } else {
        let image = tauri::image::Image::from_bytes(bytes).map_err(err)?;
        // Retain the editor and its selection on failure so the user can retry or save.
        crate::clipboard_write::image(
            window.app_handle(),
            arboard::ImageData {
                width: image.width() as usize,
                height: image.height() as usize,
                bytes: std::borrow::Cow::Borrowed(image.rgba()),
            },
            Some(bytes),
        )?;
    }
    Ok(true)
}

// Transfer a top-down 32-bit DIB with a little-endian width/height prefix.
#[cfg(windows)]
fn freeze(
    origin: PhysicalPosition<i32>,
    size: PhysicalSize<u32>,
    _scale: f64,
) -> Result<Vec<u8>, String> {
    use std::ptr::null_mut;
    use windows_sys::Win32::Graphics::Gdi::*;
    let (w, h) = (size.width as i32, size.height as i32);
    let mut pixels = vec![0; 8 + size.width as usize * size.height as usize * 4];
    pixels[..4].copy_from_slice(&size.width.to_le_bytes());
    pixels[4..8].copy_from_slice(&size.height.to_le_bytes());
    // SAFETY: each GDI handle lives only on this worker. Restore the previous bitmap
    // before reading, then release all resources on both success and failure.
    let ok = unsafe {
        let screen = GetDC(null_mut());
        if screen.is_null() {
            return Err("无法访问当前屏幕".into());
        }
        let dc = CreateCompatibleDC(screen);
        let bitmap = CreateCompatibleBitmap(screen, w, h);
        let mut ok = false;
        if !dc.is_null() && !bitmap.is_null() {
            let old = SelectObject(dc, bitmap);
            if !old.is_null() {
                let copied = BitBlt(
                    dc,
                    0,
                    0,
                    w,
                    h,
                    screen,
                    origin.x,
                    origin.y,
                    SRCCOPY | CAPTUREBLT,
                );
                SelectObject(dc, old);
                let mut info = BITMAPINFO::default();
                info.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
                info.bmiHeader.biWidth = w;
                info.bmiHeader.biHeight = -h;
                info.bmiHeader.biPlanes = 1;
                info.bmiHeader.biBitCount = 32;
                info.bmiHeader.biCompression = BI_RGB;
                ok = copied != 0
                    && GetDIBits(
                        screen,
                        bitmap,
                        0,
                        size.height,
                        pixels[8..].as_mut_ptr().cast(),
                        &mut info,
                        DIB_RGB_COLORS,
                    ) == h;
            }
        }
        if !bitmap.is_null() {
            DeleteObject(bitmap);
        }
        if !dc.is_null() {
            DeleteDC(dc);
        }
        ReleaseDC(null_mut(), screen);
        ok
    };
    if !ok {
        return Err("无法读取当前屏幕".into());
    }
    for px in pixels[8..].chunks_exact_mut(4) {
        px.swap(0, 2);
        px[3] = 255;
    }
    Ok(pixels)
}

#[cfg(any(target_os = "macos", test))]
const SCREEN_PERMISSION_HINT: &str = "请在「系统设置 → 隐私与安全性 → 录屏与系统录音」允许手边，退出并重新打开。若升级后开关已开仍无权限，请移除旧条目并重新添加当前应用。";

#[cfg(target_os = "macos")]
extern "C" {
    fn shot_screen_access(request: bool) -> bool;
}

// Preflight before opening the fullscreen overlay. Request the macOS prompt at most once per run.
#[cfg(target_os = "macos")]
fn ensure_screen_access() -> Result<(), String> {
    use std::sync::atomic::AtomicBool;
    static REQUESTED: AtomicBool = AtomicBool::new(false);
    // SAFETY: CoreGraphics preflight/request functions take no pointers and return a plain bool.
    check_screen_access(&REQUESTED, |request| unsafe { shot_screen_access(request) })
}

#[cfg(any(target_os = "macos", test))]
fn check_screen_access(
    requested: &std::sync::atomic::AtomicBool,
    mut access: impl FnMut(bool) -> bool,
) -> Result<(), String> {
    // Always recheck after a trip to System Settings. A grant returned by
    // CGRequestScreenCaptureAccess also applies to the current F1 press.
    if access(false)
        || (!requested.swap(true, std::sync::atomic::Ordering::AcqRel) && access(true))
    {
        return Ok(());
    }
    Err(SCREEN_PERMISSION_HINT.into())
}

#[cfg(any(target_os = "macos", test))]
fn screencapture_error_message(has_access: bool, stderr: &str) -> String {
    let detail = stderr.trim();
    if !has_access || detail.contains("TCC") {
        return SCREEN_PERMISSION_HINT.into();
    }
    if detail.is_empty() || detail.contains("could not create image") {
        return "未能读取当前屏幕，请将鼠标移到要截图的显示器后重试。".into();
    }
    format!("无法读取当前屏幕（{detail}）")
}

pub(crate) fn freeze_monitor(
    origin: PhysicalPosition<i32>,
    size: PhysicalSize<u32>,
    scale: f64,
) -> Result<Vec<u8>, String> {
    freeze(origin, size, scale)
}

#[cfg(target_os = "macos")]
pub(crate) fn ensure_screen_access_for_replay() -> Result<(), String> {
    ensure_screen_access()
}

// Compact JPEG on macOS or downscaled PNG on Windows to keep 10 replay frames lightweight.
#[cfg(target_os = "macos")]
pub(crate) fn capture_replay_frame(
    origin: PhysicalPosition<i32>,
    size: PhysicalSize<u32>,
    scale: f64,
) -> Result<Vec<u8>, String> {
    use std::{fs, os::unix::fs::DirBuilderExt, process::Command};
    if unsafe { !shot_screen_access(false) } {
        return Err(SCREEN_PERMISSION_HINT.into());
    }
    let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
    fs::DirBuilder::new()
        .mode(0o700)
        .create(&dir)
        .map_err(err)?;
    let path = dir.join("replay.jpg");
    let rect = format!(
        "-R{:.0},{:.0},{:.0},{:.0}",
        origin.x as f64 / scale,
        origin.y as f64 / scale,
        size.width as f64 / scale,
        size.height as f64 / scale
    );
    let result = Command::new("/usr/sbin/screencapture")
        .args(["-x", "-t", "jpg", &rect])
        .arg(&path)
        .output()
        .map_err(err)
        .and_then(|output| {
            if !output.status.success() {
                return Err("回看采帧失败".into());
            }
            fs::read(&path).map_err(err)
        });
    let _ = fs::remove_file(path);
    let _ = fs::remove_dir(dir);
    result
}

#[cfg(windows)]
pub(crate) fn capture_replay_frame(
    origin: PhysicalPosition<i32>,
    size: PhysicalSize<u32>,
    scale: f64,
) -> Result<Vec<u8>, String> {
    use image::{imageops::FilterType, ImageEncoder, RgbaImage};
    let raw = freeze(origin, size, scale)?;
    let img = RgbaImage::from_raw(size.width, size.height, raw[8..].to_vec())
        .ok_or("无法编码回看帧")?;
    let img = if size.width > 1600 {
        let target_w = 1600;
        let target_h = ((size.height as u64 * target_w as u64) / size.width as u64).max(1) as u32;
        image::imageops::resize(&img, target_w, target_h, FilterType::Triangle)
    } else {
        img
    };
    let mut out = Vec::new();
    image::codecs::png::PngEncoder::new(&mut out)
        .write_image(img.as_raw(), img.width(), img.height(), image::ExtendedColorType::Rgba8)
        .map_err(err)?;
    Ok(out)
}

#[cfg(not(any(windows, target_os = "macos")))]
pub(crate) fn capture_replay_frame(
    _: PhysicalPosition<i32>,
    _: PhysicalSize<u32>,
    _: f64,
) -> Result<Vec<u8>, String> {
    Err("当前系统不支持 30 秒回看".into())
}

// macOS supplies a PNG. Use a private temporary directory and remove it before editing.
#[cfg(target_os = "macos")]
fn freeze(
    origin: PhysicalPosition<i32>,
    size: PhysicalSize<u32>,
    scale: f64,
) -> Result<Vec<u8>, String> {
    use std::{fs, os::unix::fs::DirBuilderExt, process::Command};
    let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
    fs::DirBuilder::new()
        .mode(0o700)
        .create(&dir)
        .map_err(err)?;
    let path = dir.join("capture.png");
    let rect = format!(
        "-R{:.0},{:.0},{:.0},{:.0}",
        origin.x as f64 / scale,
        origin.y as f64 / scale,
        size.width as f64 / scale,
        size.height as f64 / scale
    );
    let result = Command::new("/usr/sbin/screencapture")
        .args(["-x", "-t", "png", &rect])
        .arg(&path)
        .output()
        .map_err(err)
        .and_then(|output| {
            if !output.status.success() {
                // SAFETY: CoreGraphics preflight takes no pointers and returns a plain bool.
                let has_access = unsafe { shot_screen_access(false) };
                let stderr = String::from_utf8_lossy(&output.stderr);
                return Err(screencapture_error_message(has_access, &stderr));
            }
            fs::read(&path).map_err(err)
        });
    let _ = fs::remove_file(path);
    let _ = fs::remove_dir(dir);
    result
}

#[cfg(not(any(windows, target_os = "macos")))]
fn freeze(_: PhysicalPosition<i32>, _: PhysicalSize<u32>, _: f64) -> Result<Vec<u8>, String> {
    Err("当前系统不支持区域截图".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn capture_function_keys_do_not_require_a_modifier() {
        for n in 1..=24 {
            assert!(valid_capture_key(&format!("F{n}").parse().unwrap()));
        }
        for value in [
            "Shift+F1",
            "Ctrl+Shift+1",
            "Super+Shift+1",
            "Super+Shift+2",
            "Super+Alt+A",
            "Alt+A",
            "Super+F8",
        ] {
            assert!(valid_capture_key(&value.parse().unwrap()));
        }
        for value in ["P", "Shift+A", "1", "Alt+F4"] {
            assert!(!valid_capture_key(&value.parse().unwrap()));
        }
    }

    // Simulate both orders of an OS conflict without registering shortcuts on the test desktop.
    #[test]
    fn startup_preserves_the_available_action_and_retries_only_missing_keys() {
        let keys = ["Ctrl+Shift+1".to_owned(), "Ctrl+Shift+2".to_owned()];
        for missing in 0..2 {
            let busy = keys[missing].parse::<Shortcut>().unwrap();
            let active = keys[1 - missing].parse::<Shortcut>().unwrap();
            let state = CaptureKey::default();
            let local = replace_capture_keys(
                &mut state.0.lock().unwrap(),
                &keys,
                [true; 2],
                |key| key != busy,
                |_| panic!("working key must survive"),
            )
            .unwrap();
            assert_eq!(local, [keys[missing].clone()]);
            assert_eq!(state.quick(&active), missing == 0);
            let mut previous = state.0.lock().unwrap();
            assert_eq!(previous[1 - missing], Some(active));
            assert!(replace_capture_keys(
                &mut previous,
                &keys,
                [true; 2],
                |key| {
                    assert_eq!(key, busy);
                    true
                },
                |_| panic!("no replacement"),
            )
            .unwrap()
            .is_empty());
            assert!(previous.iter().all(Option::is_some));
        }
    }

    // A rejected remap releases only the provisional key. Opt-out then releases the original pair.
    #[test]
    fn rejected_remap_keeps_old_pair_and_reports_the_display_chord() {
        let old = [Some("F1".parse().unwrap()), Some("F2".parse().unwrap())];
        let mut previous = old;
        let mut released = Vec::new();
        let error = replace_capture_keys(
            &mut previous,
            &["F3".into(), "Ctrl+Shift+2".into()],
            [false; 2],
            |key| key.key == Code::F3,
            |key| {
                released.push(key.key);
                Ok(())
            },
        )
        .unwrap_err();
        assert!(error.contains("框选识字") && error.contains("Ctrl+Shift+2"));
        assert_eq!(previous, old);
        assert_eq!(released, [Code::F3]);
        replace_capture_keys(
            &mut previous,
            &[],
            [false; 2],
            |_| panic!("no registration"),
            |key| {
                released.push(key.key);
                Ok(())
            },
        )
        .unwrap();
        assert_eq!(released, [Code::F3, Code::F1, Code::F2]);
        assert_eq!(previous, [None; 2]);
    }

    // Check both shortcuts before, during and after the settings recorder owns the keyboard.
    #[test]
    fn only_a_focused_recorder_can_intercept_native_capture() {
        let recorder = KeyRecorder::default();
        let (tx, rx) = std::sync::mpsc::channel();
        assert!(!recorder.forward(false, || panic!("must not depend on the active UI")));
        *recorder.0.lock().unwrap() = Some(Channel::new(move |message| {
            if let tauri::ipc::InvokeResponseBody::Json(value) = message {
                tx.send(value).unwrap();
            }
            Ok(())
        }));
        assert!(!recorder.forward(false, || false));
        assert!(recorder.forward(true, || true));
        assert_eq!(rx.try_recv().unwrap(), "true");
        assert!(recorder.forward(false, || true));
        assert_eq!(rx.try_recv().unwrap(), "false");
        recorder.0.lock().unwrap().take();
        assert!(!recorder.forward(true, || true));
    }

    #[test]
    fn shortcut_keeps_settings_and_only_scissors_clear_a_visible_panel() {
        assert_eq!(Panel::for_capture(true, false), Panel::Keep);
        assert_eq!(Panel::for_capture(true, true), Panel::Clear);
        assert_eq!(Panel::for_capture(false, false), Panel::Hidden);
        assert_eq!(Panel::for_capture(false, true), Panel::Hidden);
    }

    #[test]
    fn pin_stays_within_monitor() {
        assert_eq!(pin_axis(-1920, 1920, 0.25, 0.5, 136.), (-1440, 960));
        assert_eq!(pin_axis(0, 1000, 0.99, 0.01, 136.), (864, 136));
        assert_eq!(pin_axis(20, 80, 0., 1., 136.), (20, 80));
    }

    #[test]
    fn permission_granted_on_first_shortcut_continues_capture() {
        let requested = std::sync::atomic::AtomicBool::new(false);
        assert!(check_screen_access(&requested, |request| request).is_ok());
    }

    #[test]
    fn denied_shortcuts_prompt_once_and_recheck_after_system_settings() {
        let requested = std::sync::atomic::AtomicBool::new(false);
        let mut calls = Vec::new();
        for _ in 0..3 {
            assert!(check_screen_access(&requested, |request| {
                calls.push(request);
                false
            }).is_err());
        }
        assert_eq!(calls, [false, true, false, false]);
        assert!(check_screen_access(&requested, |request| !request).is_ok());
    }

    #[test]
    fn macos_screencapture_errors_distinguish_tcc_from_other_failures() {
        let denied = screencapture_error_message(false, "");
        assert!(denied.contains("移除旧条目"));
        let tcc = screencapture_error_message(true, "TCC denied access");
        assert!(tcc.contains("移除旧条目"));
        for detail in ["", "screencapture: capture error could not create image from rect"] {
            assert!(!screencapture_error_message(true, detail).contains("移除旧条目"));
        }
        let other = screencapture_error_message(true, "invalid rectangle");
        assert_eq!(other, "无法读取当前屏幕（invalid rectangle）");
    }

    #[test]
    fn pinned_store_pairs_peers_and_cleans_up_on_close() {
        let store = PinnedStore::default();
        assert_eq!(store.upsert("shot-a".into(), vec![1, 2, 3]).unwrap(), 1);
        assert!(store.peer("shot-a", 0).is_err());
        assert_eq!(store.upsert("shot-b".into(), vec![4, 5, 6]).unwrap(), 2);
        assert_eq!(store.peer("shot-a", 0).unwrap(), vec![4, 5, 6]);
        assert_eq!(store.peer("shot-b", 0).unwrap(), vec![1, 2, 3]);
        assert_eq!(store.remove("shot-b"), 1);
        assert!(store.peer("shot-a", 0).is_err());
    }

    #[test]
    fn pocket_shots_stage_rollback_and_cleanup() {
        let store = PocketShots::default();
        let (dir_a, file_a) = store.stage(b"\x89PNG\r\n\x1a\npayload").unwrap();
        assert!(file_a.is_file());
        store.rollback(&dir_a);
        assert!(!dir_a.exists());

        let (dir_b, file_b) = store.stage(b"\x89PNG\r\n\x1a\nkept").unwrap();
        assert!(file_b.is_file());
        store.clear();
        assert!(!dir_b.exists());
    }
}

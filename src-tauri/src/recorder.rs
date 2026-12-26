//! Native cross-platform screen recorder (region + fullscreen) with crisp cursor & click ripple overlay.
//! - macOS: ScreenCaptureKit (12.3+, legacy dlsym fallback below) captures frames with overlay exclusion;
//!   MP4 uses native AVAssetWriter (Hardware H.264), GIF streams compact RGBA frames to the webview.
//! - Windows: GDI BitBlt (properly deselecting HBITMAP before GetDIBits) streams RGBA frames to WebView2
//!   for real-time WebCodecs / MediaRecorder / GIF encoding without deadlocking the UI thread.
use serde::{Deserialize, Serialize};
use std::{
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering},
        Arc, Mutex,
    },
    time::{Duration, Instant},
};
use tauri::{
    ipc::{InvokeBody, Request, Response},
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder,
};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut};

const MAX_RECORD_SECONDS: u32 = 180;
const MAX_VIDEO_DIM: u32 = 1920;
const MAX_RECORDING_BYTES: usize = 256 * 1024 * 1024;
const RIPPLE_DURATION_MS: u64 = 380;

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InitialBox {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PickerMeta {
    pub origin_x: i32,
    pub origin_y: i32,
    pub width: u32,
    pub height: u32,
    pub scale: f64,
    pub initial_box: Option<InitialBox>,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordRequest {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub fullscreen: bool,
    pub format: String,
    pub show_cursor: bool,
    pub fps: Option<u32>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveRecordingMeta {
    pub width: u32,
    pub height: u32,
    pub fps: u32,
    pub format: String,
    pub show_cursor: bool,
    pub max_seconds: u32,
    pub native_encoder: bool,
    pub pause_shortcut: Option<String>,
    pub stop_shortcut: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordStatus {
    pub elapsed_ms: u64,
    pub frames: u32,
    pub paused: bool,
    pub finished: bool,
    pub error: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordedAsset {
    pub mp4_path: Option<String>,
    pub gif_path: Option<String>,
    pub primary_format: String,
    pub width: u32,
    pub height: u32,
    pub duration_ms: u64,
    pub bytes: usize,
    pub frames: u32,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordedVariant {
    pub path: String,
    pub bytes: usize,
}

struct PickerSession {
    meta: PickerMeta,
    panel_was_visible: bool,
    frame: Option<Vec<u8>>,
}

struct LatestFrame {
    seq: u64,
    timestamp_ms: u64,
    width: u32,
    height: u32,
    rgba: Vec<u8>,
}

struct NativeFinished {
    dir: PathBuf,
    path: PathBuf,
    duration_ms: u64,
    frames: u32,
}

struct ActiveCapture {
    meta: ActiveRecordingMeta,
    panel_was_visible: bool,
    stop: Arc<AtomicBool>,
    discard: Arc<AtomicBool>,
    paused: Arc<AtomicBool>,
    finished: Arc<AtomicBool>,
    elapsed_ms: Arc<AtomicU64>,
    frames: Arc<AtomicU32>,
    error: Arc<Mutex<Option<String>>>,
    latest: Arc<Mutex<Option<LatestFrame>>>,
    native_result: Arc<Mutex<Option<Result<NativeFinished, String>>>>,
    worker: Mutex<Option<std::thread::JoinHandle<()>>>,
}

#[derive(Default)]
struct Inner {
    picker: Option<PickerSession>,
    capture: Option<ActiveCapture>,
    dirs: Vec<PathBuf>,
    hotkeys: Vec<Shortcut>,
}

fn pause_hotkey() -> Shortcut {
    Shortcut::new(Some(Modifiers::ALT | Modifiers::SHIFT), Code::KeyP)
}

fn stop_hotkey() -> Shortcut {
    Shortcut::new(Some(Modifiers::ALT | Modifiers::SHIFT), Code::KeyS)
}

fn hotkey_label(letter: char) -> String {
    if cfg!(target_os = "macos") {
        format!("⌥⇧{letter}")
    } else {
        format!("Alt+Shift+{letter}")
    }
}

fn register_hotkeys(app: &AppHandle) -> (Option<String>, Option<String>) {
    let manager = app.global_shortcut();
    let mut registered = Vec::new();
    let mut pause_label = None;
    let mut stop_label = None;

    let pk = pause_hotkey();
    if !manager.is_registered(pk) && manager.register(pk).is_ok() {
        registered.push(pk);
        pause_label = Some(hotkey_label('P'));
    }
    let sk = stop_hotkey();
    if !manager.is_registered(sk) && manager.register(sk).is_ok() {
        registered.push(sk);
        stop_label = Some(hotkey_label('S'));
    }
    if let Ok(mut inner) = app.state::<RecorderState>().0.lock() {
        inner.hotkeys = registered;
    }
    (pause_label, stop_label)
}

fn unregister_hotkeys(app: &AppHandle) {
    let keys: Vec<Shortcut> = app
        .state::<RecorderState>()
        .0
        .lock()
        .map(|mut inner| inner.hotkeys.drain(..).collect())
        .unwrap_or_default();
    let manager = app.global_shortcut();
    for key in keys {
        let _ = manager.unregister(key);
    }
}

/// Dispatch temporary recording hotkeys (Alt+Shift+P pause/resume, Alt+Shift+S finish).
pub fn handle_shortcut(app: &AppHandle, shortcut: &Shortcut) -> bool {
    let active_match = app
        .state::<RecorderState>()
        .0
        .lock()
        .is_ok_and(|inner| inner.capture.is_some() && inner.hotkeys.contains(shortcut));
    if !active_match {
        return false;
    }
    if *shortcut == pause_hotkey() {
        let _ = app.emit_to("record-bar", "record:toggle-pause", ());
        return true;
    }
    if *shortcut == stop_hotkey() {
        let _ = app.emit_to("record-bar", "record:stop", ());
        return true;
    }
    false
}

#[derive(Default)]
pub struct RecorderState(Mutex<Inner>);

impl RecorderState {
    pub fn active(&self) -> bool {
        self.0
            .lock()
            .is_ok_and(|g| g.picker.is_some() || g.capture.is_some())
    }
}

#[derive(Clone, Copy)]
struct ClickRipple {
    x: f32,
    y: f32,
    started_ms: u64,
    right: bool,
}

fn err(error: impl std::fmt::Display) -> String {
    error.to_string()
}

fn set_capture_error(slot: &Arc<Mutex<Option<String>>>, message: String) {
    if let Ok(mut guard) = slot.lock() {
        if guard.is_none() {
            *guard = Some(message);
        }
    }
}

fn read_capture_error(slot: &Arc<Mutex<Option<String>>>) -> Option<String> {
    slot.lock().ok().and_then(|g| g.clone())
}

// H.264 YUV420 encoders require even dimensions; cap max side to keep real-time encoding smooth.
fn normalize_dimensions(w: u32, h: u32, max_dim: u32) -> (u32, u32) {
    let w = w.max(32);
    let h = h.max(32);
    let largest = w.max(h);
    let (sw, sh) = if largest > max_dim {
        let ratio = f64::from(max_dim) / f64::from(largest);
        (
            (f64::from(w) * ratio).round() as u32,
            (f64::from(h) * ratio).round() as u32,
        )
    } else {
        (w, h)
    };
    ((sw & !1).max(32), (sh & !1).max(32))
}

// Fast bilinear downscale into a reusable RGBA output buffer.
#[cfg(any(windows, test))]
fn downscale_rgba(src: &[u8], src_w: u32, src_h: u32, dst_w: u32, dst_h: u32, dst: &mut [u8]) {
    if src_w == dst_w && src_h == dst_h {
        dst.copy_from_slice(src);
        return;
    }
    let sx_step = f64::from(src_w) / f64::from(dst_w);
    let sy_step = f64::from(src_h) / f64::from(dst_h);
    let sw = src_w as usize;
    let sh = src_h as usize;
    let dw = dst_w as usize;
    let dh = dst_h as usize;
    for dy in 0..dh {
        let fy = ((dy as f64 + 0.5) * sy_step - 0.5).clamp(0.0, (sh - 1) as f64);
        let y0 = fy as usize;
        let y1 = (y0 + 1).min(sh - 1);
        let wy = (fy - y0 as f64) as f32;
        let wy0 = 1.0 - wy;
        for dx in 0..dw {
            let fx = ((dx as f64 + 0.5) * sx_step - 0.5).clamp(0.0, (sw - 1) as f64);
            let x0 = fx as usize;
            let x1 = (x0 + 1).min(sw - 1);
            let wx = (fx - x0 as f64) as f32;
            let wx0 = 1.0 - wx;
            let i00 = (y0 * sw + x0) * 4;
            let i10 = (y0 * sw + x1) * 4;
            let i01 = (y1 * sw + x0) * 4;
            let i11 = (y1 * sw + x1) * 4;
            let out = (dy * dw + dx) * 4;
            let w00 = wx0 * wy0;
            let w10 = wx * wy0;
            let w01 = wx0 * wy;
            let w11 = wx * wy;
            for c in 0..3 {
                let v = src[i00 + c] as f32 * w00
                    + src[i10 + c] as f32 * w10
                    + src[i01 + c] as f32 * w01
                    + src[i11 + c] as f32 * w11;
                dst[out + c] = v.round().clamp(0.0, 255.0) as u8;
            }
            dst[out + 3] = 255;
        }
    }
}

fn blend_pixel(rgba: &mut [u8], w: i32, h: i32, x: i32, y: i32, rgb: [u8; 3], alpha: f32) {
    if x < 0 || y < 0 || x >= w || y >= h || alpha <= 0.001 {
        return;
    }
    let a = alpha.clamp(0.0, 1.0);
    let inv = 1.0 - a;
    let idx = ((y * w + x) as usize) * 4;
    rgba[idx] = (rgb[0] as f32 * a + rgba[idx] as f32 * inv).round() as u8;
    rgba[idx + 1] = (rgb[1] as f32 * a + rgba[idx + 1] as f32 * inv).round() as u8;
    rgba[idx + 2] = (rgb[2] as f32 * a + rgba[idx + 2] as f32 * inv).round() as u8;
    rgba[idx + 3] = 255;
}

// Draw expanding anti-aliased click ripples and a crisp vector arrow cursor onto an RGBA frame.
fn draw_cursor_and_ripples(
    rgba: &mut [u8],
    w: u32,
    h: u32,
    cursor: Option<(f32, f32)>,
    ripples: &[ClickRipple],
    now_ms: u64,
    scale: f32,
) {
    let wi = w as i32;
    let hi = h as i32;
    let s = scale.clamp(0.8, 2.5);
    for ripple in ripples {
        let age = now_ms.saturating_sub(ripple.started_ms);
        if age >= RIPPLE_DURATION_MS {
            continue;
        }
        let t = age as f32 / RIPPLE_DURATION_MS as f32;
        let ease = 1.0 - (1.0 - t) * (1.0 - t);
        let radius = (6.0 + 22.0 * ease) * s;
        let thickness = (2.6 * s).max(1.8);
        let alpha = (1.0 - t) * 0.82;
        let rgb = if ripple.right {
            [37, 99, 235]
        } else {
            [238, 66, 83]
        };
        let min_x = (ripple.x - radius - thickness - 2.0).floor() as i32;
        let max_x = (ripple.x + radius + thickness + 2.0).ceil() as i32;
        let min_y = (ripple.y - radius - thickness - 2.0).floor() as i32;
        let max_y = (ripple.y + radius + thickness + 2.0).ceil() as i32;
        for py in min_y.max(0)..=max_y.min(hi - 1) {
            for px in min_x.max(0)..=max_x.min(wi - 1) {
                let d = ((px as f32 - ripple.x).hypot(py as f32 - ripple.y) - radius).abs();
                if d < thickness {
                    let edge = (1.0 - d / thickness).clamp(0.0, 1.0);
                    blend_pixel(rgba, wi, hi, px, py, rgb, alpha * edge);
                }
            }
        }
    }

    let Some((cx, cy)) = cursor else {
        return;
    };
    const MASK: [&str; 18] = [
        "1...........",
        "11..........",
        "121.........",
        "1221........",
        "12221.......",
        "122221......",
        "1222221.....",
        "12222221....",
        "122222221...",
        "1222222221..",
        "12222222221.",
        "122222111111",
        "1221221.....",
        "121.1221....",
        "11..1221....",
        "1....1221...",
        ".....1221...",
        "......11....",
    ];
    let step = s.round().clamp(1.0, 2.0) as i32;
    let base_x = cx.round() as i32;
    let base_y = cy.round() as i32;
    for (row, line) in MASK.iter().enumerate() {
        for (col, ch) in line.bytes().enumerate() {
            if ch == b'.' {
                continue;
            }
            let rgb = if ch == b'1' {
                [18, 22, 32]
            } else {
                [255, 255, 255]
            };
            for sy in 0..step {
                for sx in 0..step {
                    let px = base_x + col as i32 * step + sx;
                    let py = base_y + row as i32 * step + sy;
                    if ch == b'1' {
                        blend_pixel(rgba, wi, hi, px + 1, py + 1, [0, 0, 0], 0.22);
                    }
                    blend_pixel(rgba, wi, hi, px, py, rgb, 1.0);
                }
            }
        }
    }
}

fn is_managed_recording_path(dirs: &[PathBuf], candidate: &Path) -> bool {
    let Ok(canon) = std::fs::canonicalize(candidate) else {
        return false;
    };
    dirs.iter()
        .filter_map(|d| std::fs::canonicalize(d).ok())
        .any(|dir| canon.starts_with(dir))
}

fn register_managed_dir(app: &AppHandle, dir: PathBuf) -> Result<(), String> {
    let state = app.state::<RecorderState>();
    let mut inner = state.0.lock().map_err(err)?;
    inner.dirs.push(dir);
    // Keep at most the latest 12 temporary recording directories per session.
    while inner.dirs.len() > 12 {
        let old = inner.dirs.remove(0);
        let _ = std::fs::remove_dir_all(old);
    }
    Ok(())
}

fn alloc_recording_path(ext: &str) -> Result<(PathBuf, PathBuf), String> {
    if !matches!(ext, "mp4" | "gif" | "webm") {
        return Err("不支持的录屏格式".into());
    }
    let dir = std::env::temp_dir().join(format!("AtHand-rec-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).map_err(err)?;
    let name = format!(
        "手边录屏-{}.{ext}",
        chrono::Local::now().format("%Y%m%d-%H%M%S")
    );
    let path = dir.join(name);
    Ok((dir, path))
}

#[cfg(windows)]
struct WinCapturer {
    screen: windows_sys::Win32::Graphics::Gdi::HDC,
    dc: windows_sys::Win32::Graphics::Gdi::HDC,
    bitmap: windows_sys::Win32::Graphics::Gdi::HBITMAP,
    w: i32,
    h: i32,
}

#[cfg(windows)]
impl WinCapturer {
    fn new(w: u32, h: u32) -> Result<Self, String> {
        use std::ptr::null_mut;
        use windows_sys::Win32::Graphics::Gdi::*;
        let (wi, hi) = (w as i32, h as i32);
        // SAFETY: GDI resources are owned by this struct and released in Drop.
        unsafe {
            let screen = GetDC(null_mut());
            if screen.is_null() {
                return Err("无法访问屏幕设备".into());
            }
            let dc = CreateCompatibleDC(screen);
            let bitmap = CreateCompatibleBitmap(screen, wi, hi);
            if dc.is_null() || bitmap.is_null() {
                if !bitmap.is_null() {
                    DeleteObject(bitmap);
                }
                if !dc.is_null() {
                    DeleteDC(dc);
                }
                ReleaseDC(null_mut(), screen);
                return Err("无法初始化录屏画布".into());
            }
            Ok(Self {
                screen,
                dc,
                bitmap,
                w: wi,
                h: hi,
            })
        }
    }

    fn capture(&self, origin_x: i32, origin_y: i32, out_rgba: &mut [u8]) -> bool {
        use windows_sys::Win32::Graphics::Gdi::*;
        // SAFETY: self holds valid DC and bitmap matching self.w x self.h and out_rgba length.
        // Per Win32 GDI rules, self.bitmap MUST be deselected from self.dc before calling GetDIBits.
        unsafe {
            let old = SelectObject(self.dc, self.bitmap);
            if old.is_null() {
                return false;
            }
            let mut copied = BitBlt(
                self.dc,
                0,
                0,
                self.w,
                self.h,
                self.screen,
                origin_x,
                origin_y,
                SRCCOPY | CAPTUREBLT,
            );
            if copied == 0 {
                copied = BitBlt(
                    self.dc,
                    0,
                    0,
                    self.w,
                    self.h,
                    self.screen,
                    origin_x,
                    origin_y,
                    SRCCOPY,
                );
            }
            SelectObject(self.dc, old);
            if copied == 0 {
                return false;
            }
            let mut info = BITMAPINFO::default();
            info.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
            info.bmiHeader.biWidth = self.w;
            info.bmiHeader.biHeight = -self.h;
            info.bmiHeader.biPlanes = 1;
            info.bmiHeader.biBitCount = 32;
            info.bmiHeader.biCompression = BI_RGB;
            let rows = GetDIBits(
                self.screen,
                self.bitmap,
                0,
                self.h as u32,
                out_rgba.as_mut_ptr().cast(),
                &mut info,
                DIB_RGB_COLORS,
            );
            if rows != self.h {
                return false;
            }
        }
        for px in out_rgba.chunks_exact_mut(4) {
            px.swap(0, 2);
            px[3] = 255;
        }
        true
    }
}

#[cfg(windows)]
impl Drop for WinCapturer {
    fn drop(&mut self) {
        use std::ptr::null_mut;
        use windows_sys::Win32::Graphics::Gdi::*;
        // SAFETY: self.bitmap is not selected into self.dc between capture calls.
        unsafe {
            DeleteObject(self.bitmap);
            DeleteDC(self.dc);
            ReleaseDC(null_mut(), self.screen);
        }
    }
}

#[cfg(windows)]
fn query_cursor_and_buttons() -> (Option<(f64, f64)>, bool, bool) {
    use windows_sys::Win32::{
        Foundation::POINT,
        UI::{
            Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON, VK_RBUTTON},
            WindowsAndMessaging::GetCursorPos,
        },
    };
    let mut pt = POINT { x: 0, y: 0 };
    // SAFETY: stack-allocated POINT and pure key-state queries.
    unsafe {
        let pos = (GetCursorPos(&mut pt) != 0).then_some((f64::from(pt.x), f64::from(pt.y)));
        let left = GetAsyncKeyState(i32::from(VK_LBUTTON)) < 0;
        let right = GetAsyncKeyState(i32::from(VK_RBUTTON)) < 0;
        (pos, left, right)
    }
}

#[cfg(target_os = "macos")]
mod mac {
    use std::ffi::{c_char, c_int, c_void, CStr, CString};
    use std::path::Path;
    use tauri::WebviewWindow;

    extern "C" {
        fn desk_window_number(ns_window: *mut c_void) -> u32;
        fn record_stream_start(
            mon_x: f64,
            mon_y: f64,
            mon_w: f64,
            mon_h: f64,
            rel_x: f64,
            rel_y: f64,
            rel_w: f64,
            rel_h: f64,
            out_w: u32,
            out_h: u32,
            fps: u32,
            excluded_window_ids: *const u32,
            excluded_count: usize,
            out_error: *mut *mut c_char,
        ) -> *mut c_void;
        fn record_stream_copy_latest(
            handle: *mut c_void,
            in_out_seq: *mut u64,
            out_rgba: *mut u8,
            out_error: *mut *mut c_char,
        ) -> c_int;
        fn record_stream_stop(handle: *mut c_void);
        fn record_mp4_start(
            path: *const c_char,
            width: u32,
            height: u32,
            fps: u32,
            out_error: *mut *mut c_char,
        ) -> *mut c_void;
        fn record_mp4_append(
            handle: *mut c_void,
            rgba: *const u8,
            timestamp_ms: u64,
            out_error: *mut *mut c_char,
        ) -> bool;
        fn record_mp4_finish(handle: *mut c_void, out_error: *mut *mut c_char) -> bool;
        fn record_mp4_abort(handle: *mut c_void);
        fn record_cursor_state(out_x: *mut f64, out_y: *mut f64, out_buttons: *mut u32);
        fn free(ptr: *mut c_void);
    }

    fn take_error(ptr: *mut c_char, fallback: &str) -> String {
        if ptr.is_null() {
            return fallback.into();
        }
        // SAFETY: ptr is strdup'd by vision.m and freed once here.
        let raw = unsafe {
            let s = CStr::from_ptr(ptr).to_string_lossy().into_owned();
            free(ptr.cast());
            s
        };
        let lower = raw.to_ascii_lowercase();
        if lower.contains("tcc") || lower.contains("declined") || lower.contains("permission") {
            return "请在「系统设置 → 隐私与安全性 → 录屏与系统录音」允许手边，退出并重新打开。若升级后开关已开仍无权限，请移除旧条目并重新添加当前应用。".into();
        }
        if raw.trim().is_empty() {
            fallback.into()
        } else {
            raw
        }
    }

    pub fn window_number(win: &WebviewWindow) -> u32 {
        win.ns_window()
            .ok()
            // SAFETY: ns_window() returns a live NSWindow* owned by Tauri.
            .map(|ptr| unsafe { desk_window_number(ptr) })
            .unwrap_or(0)
    }

    pub fn query_cursor_and_buttons() -> (Option<(f64, f64)>, bool, bool) {
        let (mut x, mut y, mut buttons) = (0.0, 0.0, 0u32);
        // SAFETY: pointers are stack-allocated primitives.
        unsafe {
            record_cursor_state(&mut x, &mut y, &mut buttons);
        }
        (Some((x, y)), (buttons & 1) != 0, (buttons & 2) != 0)
    }

    pub struct Stream(*mut c_void);

    impl Stream {
        #[allow(clippy::too_many_arguments)]
        pub fn start(
            mon_x: f64,
            mon_y: f64,
            mon_w: f64,
            mon_h: f64,
            rel_x: f64,
            rel_y: f64,
            rel_w: f64,
            rel_h: f64,
            out_w: u32,
            out_h: u32,
            fps: u32,
            excluded_ids: &[u32],
        ) -> Result<Self, String> {
            let mut err_ptr: *mut c_char = std::ptr::null_mut();
            // SAFETY: excluded_ids pointer/len match the slice and out_error is stack-allocated.
            let handle = unsafe {
                record_stream_start(
                    mon_x,
                    mon_y,
                    mon_w,
                    mon_h,
                    rel_x,
                    rel_y,
                    rel_w,
                    rel_h,
                    out_w,
                    out_h,
                    fps,
                    if excluded_ids.is_empty() {
                        std::ptr::null()
                    } else {
                        excluded_ids.as_ptr()
                    },
                    excluded_ids.len(),
                    &mut err_ptr,
                )
            };
            if handle.is_null() {
                return Err(take_error(err_ptr, "无法启动 macOS 屏幕录制流"));
            }
            Ok(Self(handle))
        }

        pub fn copy_latest(&self, seq: &mut u64, out_rgba: &mut [u8]) -> Result<bool, String> {
            let mut err_ptr: *mut c_char = std::ptr::null_mut();
            // SAFETY: self.0 is live and out_rgba matches out_w * out_h * 4 bytes.
            let rc = unsafe {
                record_stream_copy_latest(self.0, seq, out_rgba.as_mut_ptr(), &mut err_ptr)
            };
            if rc < 0 {
                return Err(take_error(err_ptr, "屏幕采集流中断"));
            }
            Ok(rc > 0)
        }
    }

    impl Drop for Stream {
        fn drop(&mut self) {
            if !self.0.is_null() {
                // SAFETY: self.0 was returned by record_stream_start and is stopped once here.
                unsafe { record_stream_stop(self.0) };
                self.0 = std::ptr::null_mut();
            }
        }
    }

    pub struct Mp4Writer(*mut c_void);

    impl Mp4Writer {
        pub fn start(path: &Path, width: u32, height: u32, fps: u32) -> Result<Self, String> {
            let cpath = CString::new(path.to_string_lossy().as_bytes())
                .map_err(|_| "无效的 MP4 文件路径".to_string())?;
            let mut err_ptr: *mut c_char = std::ptr::null_mut();
            // SAFETY: cpath is nul-terminated UTF-8 and err_ptr is stack-allocated.
            let handle = unsafe { record_mp4_start(cpath.as_ptr(), width, height, fps, &mut err_ptr) };
            if handle.is_null() {
                return Err(take_error(err_ptr, "无法初始化 macOS MP4 编码器"));
            }
            Ok(Self(handle))
        }

        pub fn append(&self, rgba: &[u8], timestamp_ms: u64) -> Result<(), String> {
            let mut err_ptr: *mut c_char = std::ptr::null_mut();
            // SAFETY: self.0 is live and rgba has width * height * 4 bytes.
            let ok = unsafe { record_mp4_append(self.0, rgba.as_ptr(), timestamp_ms, &mut err_ptr) };
            if !ok {
                return Err(take_error(err_ptr, "写入 MP4 视频帧失败"));
            }
            Ok(())
        }

        pub fn finish(mut self) -> Result<(), String> {
            let handle = self.0;
            self.0 = std::ptr::null_mut();
            if handle.is_null() {
                return Err("MP4 编码器未就绪".into());
            }
            let mut err_ptr: *mut c_char = std::ptr::null_mut();
            // SAFETY: transfers handle ownership to record_mp4_finish.
            let ok = unsafe { record_mp4_finish(handle, &mut err_ptr) };
            if !ok {
                return Err(take_error(err_ptr, "封装 MP4 失败"));
            }
            Ok(())
        }
    }

    impl Drop for Mp4Writer {
        fn drop(&mut self) {
            if !self.0.is_null() {
                // SAFETY: transfers ownership to record_mp4_abort when not finished.
                unsafe { record_mp4_abort(self.0) };
                self.0 = std::ptr::null_mut();
            }
        }
    }
}

#[cfg(target_os = "macos")]
fn query_cursor_and_buttons() -> (Option<(f64, f64)>, bool, bool) {
    mac::query_cursor_and_buttons()
}

#[cfg(not(any(windows, target_os = "macos")))]
fn query_cursor_and_buttons() -> (Option<(f64, f64)>, bool, bool) {
    (None, false, false)
}

fn hide_recorder_windows(app: &AppHandle) {
    for label in ["record-pick", "record-bar", "record-frame"] {
        if let Some(win) = app.get_webview_window(label) {
            let _ = win.hide();
        }
    }
}

fn close_recorder_windows(app: &AppHandle) {
    for label in ["record-pick", "record-bar", "record-frame"] {
        if let Some(win) = app.get_webview_window(label) {
            let _ = win.close();
        }
    }
}

async fn sleep_ms(ms: u64) {
    if ms == 0 {
        return;
    }
    let _ = tauri::async_runtime::spawn_blocking(move || {
        std::thread::sleep(Duration::from_millis(ms));
    })
    .await;
}

// Defer closing windows so WebView2/WKWebView finishes delivering the current IPC response cleanly.
fn close_windows_deferred(app: AppHandle, labels: &'static [&'static str], delay_ms: u64) {
    tauri::async_runtime::spawn(async move {
        sleep_ms(delay_ms).await;
        for label in labels {
            if let Some(win) = app.get_webview_window(label) {
                let _ = win.close();
            }
        }
    });
}

fn close_single_deferred(window: WebviewWindow, delay_ms: u64) {
    tauri::async_runtime::spawn(async move {
        sleep_ms(delay_ms).await;
        let _ = window.close();
    });
}

fn restore_panel_or_island(app: &AppHandle, show_main: bool) {
    #[cfg(windows)]
    if let Some(main) = app.get_webview_window("main") {
        crate::screenshot::suppress_transition(&main, false);
    }
    if show_main {
        crate::open_launcher(app.clone());
    } else {
        crate::show_island(app);
    }
}

fn wait_for_compositor() {
    #[cfg(windows)]
    {
        // SAFETY: DwmFlush takes no handles and runs off the UI thread.
        if unsafe { windows_sys::Win32::Graphics::Dwm::DwmFlush() } < 0 {
            std::thread::sleep(Duration::from_millis(70));
        } else {
            std::thread::sleep(Duration::from_millis(25));
        }
    }
    #[cfg(not(windows))]
    {
        std::thread::sleep(Duration::from_millis(80));
    }
}

async fn ensure_no_stale_recorder_windows(app: &AppHandle) {
    let mut closed_any = false;
    for label in ["record-pick", "record-bar", "record-frame"] {
        if let Some(win) = app.get_webview_window(label) {
            let _ = win.close();
            closed_any = true;
        }
    }
    if closed_any {
        sleep_ms(60).await;
    }
}

// Start the fullscreen region picker for screen recording.
#[tauri::command]
pub async fn start_record_picker(window: WebviewWindow, clear_panel: bool) -> Result<(), String> {
    if window.label() != "main" {
        return Err("请从手边面板发起录屏".into());
    }
    #[cfg(target_os = "macos")]
    crate::screenshot::ensure_screen_access_for_replay()?;
    let app = window.app_handle().clone();
    if app.state::<crate::screenshot::Capture>().active() {
        return Err("请先完成当前截图".into());
    }
    if app.state::<RecorderState>().active() {
        return Err("录屏已在进行中".into());
    }
    ensure_no_stale_recorder_windows(&app).await;

    let visible = window.is_visible().unwrap_or(false);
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
    let scale = monitor.scale_factor().max(1.0);
    if size.width as u64 * size.height as u64 > 40_000_000 {
        return Err("屏幕尺寸过大，请降低分辨率后再试".into());
    }
    let _ = app.emit_to("main", "capture-started", ());
    if let Some(entry) = app.get_webview_window("island") {
        let _ = entry.hide();
    }
    if visible && clear_panel {
        #[cfg(windows)]
        crate::screenshot::suppress_transition(&window, true);
        let _ = window.hide();
    }
    let freeze_job = tauri::async_runtime::spawn_blocking(move || {
        wait_for_compositor();
        crate::screenshot::freeze_monitor(origin, size, scale)
    });
    let frame = match freeze_job.await.map_err(err)? {
        Ok(bytes) => bytes,
        Err(e) => {
            let _ = app.emit_to("main", "capture-ended", false);
            restore_panel_or_island(&app, visible && clear_panel);
            return Err(e);
        }
    };
    let meta = PickerMeta {
        origin_x: origin.x,
        origin_y: origin.y,
        width: size.width,
        height: size.height,
        scale,
        initial_box: None,
    };
    {
        let state = app.state::<RecorderState>();
        let mut inner = state.0.lock().map_err(err)?;
        inner.picker = Some(PickerSession {
            meta,
            panel_was_visible: visible,
            frame: Some(frame),
        });
    }
    let build = WebviewWindowBuilder::new(&app, "record-pick", WebviewUrl::default())
        .title("选择录屏区域")
        .decorations(false)
        .shadow(false)
        .skip_taskbar(true)
        .always_on_top(true)
        .focused(false)
        .resizable(false)
        .visible(false)
        .inner_size(f64::from(size.width) / scale, f64::from(size.height) / scale)
        .position(f64::from(origin.x) / scale, f64::from(origin.y) / scale)
        .build();
    match build {
        Ok(picker_win) => {
            #[cfg(windows)]
            crate::screenshot::suppress_transition(&picker_win, true);
            let _ = picker_win.set_position(origin);
            let _ = picker_win.set_size(size);
            Ok(())
        }
        Err(e) => {
            if let Ok(mut inner) = app.state::<RecorderState>().0.lock() {
                inner.picker = None;
            }
            let _ = app.emit_to("main", "capture-ended", false);
            restore_panel_or_island(&app, visible && clear_panel);
            Err(e.to_string())
        }
    }
}

// Switch directly from the active screenshot overlay into the screen recorder picker,
// preserving any region the user already drew without flashing the main panel.
#[tauri::command]
pub async fn record_from_shot(
    window: WebviewWindow,
    initial_box: Option<InitialBox>,
) -> Result<(), String> {
    if !window.label().starts_with("shot-") {
        return Err("请从截图选区切换到录屏".into());
    }
    #[cfg(target_os = "macos")]
    crate::screenshot::ensure_screen_access_for_replay()?;
    let app = window.app_handle().clone();
    if app.state::<RecorderState>().active() {
        return Err("录屏已在进行中".into());
    }
    ensure_no_stale_recorder_windows(&app).await;

    let scale = window.scale_factor().unwrap_or(1.0).max(1.0);
    let (origin, size, panel_was_visible) =
        crate::screenshot::handoff_to_record(&app, window.label()).ok_or("截图会话已结束")?;
    let _ = window.hide();

    let freeze_job = tauri::async_runtime::spawn_blocking(move || {
        wait_for_compositor();
        crate::screenshot::freeze_monitor(origin, size, scale)
    });
    let frame = match freeze_job.await.map_err(err)? {
        Ok(bytes) => bytes,
        Err(e) => {
            close_single_deferred(window, 40);
            let _ = app.emit_to("main", "capture-ended", false);
            restore_panel_or_island(&app, panel_was_visible);
            return Err(e);
        }
    };
    let meta = PickerMeta {
        origin_x: origin.x,
        origin_y: origin.y,
        width: size.width,
        height: size.height,
        scale,
        initial_box,
    };
    {
        let state = app.state::<RecorderState>();
        let mut inner = state.0.lock().map_err(err)?;
        inner.picker = Some(PickerSession {
            meta,
            panel_was_visible,
            frame: Some(frame),
        });
    }
    let build = WebviewWindowBuilder::new(&app, "record-pick", WebviewUrl::default())
        .title("选择录屏区域")
        .decorations(false)
        .shadow(false)
        .skip_taskbar(true)
        .always_on_top(true)
        .focused(false)
        .resizable(false)
        .visible(false)
        .inner_size(f64::from(size.width) / scale, f64::from(size.height) / scale)
        .position(f64::from(origin.x) / scale, f64::from(origin.y) / scale)
        .build();
    close_single_deferred(window, 40);
    match build {
        Ok(picker_win) => {
            #[cfg(windows)]
            crate::screenshot::suppress_transition(&picker_win, true);
            let _ = picker_win.set_position(origin);
            let _ = picker_win.set_size(size);
            Ok(())
        }
        Err(e) => {
            if let Ok(mut inner) = app.state::<RecorderState>().0.lock() {
                inner.picker = None;
            }
            let _ = app.emit_to("main", "capture-ended", false);
            restore_panel_or_island(&app, panel_was_visible);
            Err(e.to_string())
        }
    }
}

#[tauri::command]
pub fn record_picker_meta(window: WebviewWindow) -> Result<PickerMeta, String> {
    if window.label() != "record-pick" {
        return Err("无效的录屏选区窗口".into());
    }
    let state = window.state::<RecorderState>();
    let inner = state.0.lock().map_err(err)?;
    inner
        .picker
        .as_ref()
        .map(|p| p.meta.clone())
        .ok_or_else(|| "录屏选区会话已关闭".into())
}

#[tauri::command]
pub fn record_take_picker_frame(window: WebviewWindow) -> Result<Response, String> {
    if window.label() != "record-pick" {
        return Err("无效的录屏选区窗口".into());
    }
    let state = window.state::<RecorderState>();
    let mut inner = state.0.lock().map_err(err)?;
    let frame = inner
        .picker
        .as_mut()
        .and_then(|p| p.frame.take())
        .ok_or("录屏预览帧不可用")?;
    Ok(Response::new(frame))
}

#[tauri::command]
pub fn record_present_picker(window: WebviewWindow) -> Result<(), String> {
    if window.label() != "record-pick" {
        return Err("无效的录屏选区窗口".into());
    }
    let (origin, size) = {
        let state = window.state::<RecorderState>();
        let inner = state.0.lock().map_err(err)?;
        let meta = &inner
            .picker
            .as_ref()
            .ok_or("录屏选区会话已关闭")?
            .meta;
        (
            PhysicalPosition::new(meta.origin_x, meta.origin_y),
            PhysicalSize::new(meta.width, meta.height),
        )
    };
    #[cfg(windows)]
    crate::screenshot::suppress_transition(&window, true);
    let _ = window.set_position(origin);
    let _ = window.set_size(size);
    window.show().map_err(err)?;
    let _ = window.set_always_on_top(true);
    let _ = window.set_focus();
    crate::raise_topmost(&window, true, false);
    Ok(())
}

// Begin capturing the selected monitor region and open the capture-excluded floating bar.
// MUST be async so WebviewWindowBuilder::build() never deadlocks Windows WebView2's UI thread.
#[tauri::command]
pub async fn record_begin(
    window: WebviewWindow,
    request: RecordRequest,
) -> Result<ActiveRecordingMeta, String> {
    if window.label() != "record-pick" {
        return Err("请从录屏选区开始录制".into());
    }
    let app = window.app_handle().clone();
    let (picker_meta, panel_was_visible) = {
        let state = app.state::<RecorderState>();
        let mut inner = state.0.lock().map_err(err)?;
        let Some(picker) = inner.picker.take() else {
            return Err("录屏选区会话已失效".into());
        };
        (picker.meta, picker.panel_was_visible)
    };
    let format = if request.format.eq_ignore_ascii_case("gif") {
        "gif".to_string()
    } else {
        "mp4".to_string()
    };
    let default_fps = if format == "gif" { 12 } else { 15 };
    let fps = request.fps.unwrap_or(default_fps).clamp(6, 24);
    let rx = if request.fullscreen {
        0
    } else {
        request.x.clamp(0, (picker_meta.width as i32 - 32).max(0))
    };
    let ry = if request.fullscreen {
        0
    } else {
        request.y.clamp(0, (picker_meta.height as i32 - 32).max(0))
    };
    let rw = if request.fullscreen {
        picker_meta.width
    } else {
        request
            .width
            .clamp(32, picker_meta.width.saturating_sub(rx as u32).max(32))
    };
    let rh = if request.fullscreen {
        picker_meta.height
    } else {
        request
            .height
            .clamp(32, picker_meta.height.saturating_sub(ry as u32).max(32))
    };
    let max_dim = if format == "gif" { 1080 } else { MAX_VIDEO_DIM };
    let (out_w, out_h) = normalize_dimensions(rw, rh, max_dim);
    let native_encoder = cfg!(target_os = "macos") && format == "mp4";
    let native_target = if native_encoder {
        Some(alloc_recording_path("mp4")?)
    } else {
        None
    };

    let (pause_shortcut, stop_shortcut) = register_hotkeys(&app);
    let meta = ActiveRecordingMeta {
        width: out_w,
        height: out_h,
        fps,
        format: format.clone(),
        show_cursor: request.show_cursor,
        max_seconds: MAX_RECORD_SECONDS,
        native_encoder,
        pause_shortcut,
        stop_shortcut,
    };
    let stop = Arc::new(AtomicBool::new(false));
    let discard = Arc::new(AtomicBool::new(false));
    let paused = Arc::new(AtomicBool::new(false));
    let finished = Arc::new(AtomicBool::new(false));
    let elapsed_ms = Arc::new(AtomicU64::new(0));
    let frames = Arc::new(AtomicU32::new(0));
    let capture_error = Arc::new(Mutex::new(None));
    let latest = Arc::new(Mutex::new(None));
    let native_result = Arc::new(Mutex::new(None));

    // Hide picker immediately so it never appears in the first recorded frame; close after returning.
    #[cfg(windows)]
    crate::screenshot::suppress_transition(&window, true);
    let _ = window.hide();

    #[cfg(target_os = "macos")]
    let mut excluded_ids: Vec<u32> = Vec::new();
    #[cfg(target_os = "macos")]
    {
        let pick_id = mac::window_number(&window);
        if pick_id != 0 {
            excluded_ids.push(pick_id);
        }
    }

    // Open a click-through border indicator for region recording (hidden from capture).
    let scale = picker_meta.scale.max(1.0);
    let abs_x = picker_meta.origin_x + rx;
    let abs_y = picker_meta.origin_y + ry;
    if !request.fullscreen {
        let pad = (3.0 * scale).round() as i32;
        let frame_phys_x = abs_x - pad;
        let frame_phys_y = abs_y - pad;
        let frame_phys_w = rw + (pad * 2) as u32;
        let frame_phys_h = rh + (pad * 2) as u32;
        if let Ok(frame_win) =
            WebviewWindowBuilder::new(&app, "record-frame", WebviewUrl::default())
                .title("录屏区域框")
                .decorations(false)
                .transparent(true)
                .shadow(false)
                .skip_taskbar(true)
                .always_on_top(true)
                .resizable(false)
                .focusable(false)
                .content_protected(true)
                .position(f64::from(frame_phys_x) / scale, f64::from(frame_phys_y) / scale)
                .inner_size(f64::from(frame_phys_w) / scale, f64::from(frame_phys_h) / scale)
                .build()
        {
            let _ = frame_win.set_position(PhysicalPosition::new(frame_phys_x, frame_phys_y));
            let _ = frame_win.set_size(PhysicalSize::new(frame_phys_w, frame_phys_h));
            let _ = frame_win.set_ignore_cursor_events(true);
            crate::raise_topmost(&frame_win, false, true);
            #[cfg(target_os = "macos")]
            {
                let fid = mac::window_number(&frame_win);
                if fid != 0 {
                    excluded_ids.push(fid);
                }
            }
        }
    }

    // Open the floating always-on-top control bar (excluded from capture on Windows & macOS).
    let bar_w = 376.0;
    let bar_h = 52.0;
    let bar_phys_w = (bar_w * scale).round() as i32;
    let bar_phys_h = (bar_h * scale).round() as i32;
    let margin = (12.0 * scale).round() as i32;
    let mon_left = picker_meta.origin_x;
    let mon_top = picker_meta.origin_y;
    let mon_right = picker_meta.origin_x + picker_meta.width as i32;
    let mon_bottom = picker_meta.origin_y + picker_meta.height as i32;
    let bar_phys_x = (abs_x + (rw as i32 - bar_phys_w) / 2)
        .clamp(mon_left + margin, (mon_right - bar_phys_w - margin).max(mon_left));
    let bar_phys_y = if !request.fullscreen && abs_y + rh as i32 + bar_phys_h + margin <= mon_bottom
    {
        abs_y + rh as i32 + margin
    } else if !request.fullscreen && abs_y - bar_phys_h - margin >= mon_top {
        abs_y - bar_phys_h - margin
    } else {
        mon_top + (18.0 * scale).round() as i32
    };

    {
        let state = app.state::<RecorderState>();
        let mut inner = state.0.lock().map_err(err)?;
        inner.capture = Some(ActiveCapture {
            meta: meta.clone(),
            panel_was_visible,
            stop: stop.clone(),
            discard: discard.clone(),
            paused: paused.clone(),
            finished: finished.clone(),
            elapsed_ms: elapsed_ms.clone(),
            frames: frames.clone(),
            error: capture_error.clone(),
            latest: latest.clone(),
            native_result: native_result.clone(),
            worker: Mutex::new(None),
        });
    }

    let bar_build = WebviewWindowBuilder::new(&app, "record-bar", WebviewUrl::default())
        .title("手边录屏控制条")
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .skip_taskbar(true)
        .always_on_top(true)
        .resizable(false)
        .content_protected(true)
        .position(f64::from(bar_phys_x) / scale, f64::from(bar_phys_y) / scale)
        .inner_size(bar_w, bar_h)
        .build();
    let bar_win = match bar_build {
        Ok(win) => win,
        Err(e) => {
            unregister_hotkeys(&app);
            if let Ok(mut inner) = app.state::<RecorderState>().0.lock() {
                inner.capture = None;
            }
            if let Some((dir, _)) = native_target {
                let _ = std::fs::remove_dir_all(dir);
            }
            close_recorder_windows(&app);
            let _ = app.emit_to("main", "capture-ended", false);
            restore_panel_or_island(&app, panel_was_visible);
            return Err(e.to_string());
        }
    };
    let _ = bar_win.set_position(PhysicalPosition::new(bar_phys_x, bar_phys_y));
    crate::raise_topmost(&bar_win, false, true);
    #[cfg(target_os = "macos")]
    {
        let bid = mac::window_number(&bar_win);
        if bid != 0 {
            excluded_ids.push(bid);
        }
    }

    // Spawn the off-thread native frame capturer.
    let show_cursor = request.show_cursor;
    let mon_origin_x = picker_meta.origin_x;
    let mon_origin_y = picker_meta.origin_y;
    let mon_width = picker_meta.width;
    let mon_height = picker_meta.height;
    let worker = std::thread::spawn(move || {
        // Brief grace delay so the hidden picker disappears cleanly from compositor.
        wait_for_compositor();
        capture_loop(
            mon_origin_x,
            mon_origin_y,
            mon_width,
            mon_height,
            rx,
            ry,
            rw,
            rh,
            out_w,
            out_h,
            scale,
            fps,
            show_cursor,
            #[cfg(target_os = "macos")]
            excluded_ids,
            native_target,
            stop,
            discard,
            paused,
            finished,
            elapsed_ms,
            frames,
            capture_error,
            latest,
            native_result,
        );
    });

    if let Ok(inner) = app.state::<RecorderState>().0.lock() {
        if let Some(cap) = inner.capture.as_ref() {
            if let Ok(mut slot) = cap.worker.lock() {
                *slot = Some(worker);
            }
        }
    }

    close_single_deferred(window, 60);
    Ok(meta)
}

#[allow(clippy::too_many_arguments)]
fn capture_loop(
    mon_origin_x: i32,
    mon_origin_y: i32,
    mon_width: u32,
    mon_height: u32,
    rel_x: i32,
    rel_y: i32,
    src_w: u32,
    src_h: u32,
    out_w: u32,
    out_h: u32,
    scale: f64,
    fps: u32,
    show_cursor: bool,
    #[cfg(target_os = "macos")] excluded_ids: Vec<u32>,
    native_target: Option<(PathBuf, PathBuf)>,
    stop: Arc<AtomicBool>,
    discard: Arc<AtomicBool>,
    paused: Arc<AtomicBool>,
    finished: Arc<AtomicBool>,
    elapsed_ms_out: Arc<AtomicU64>,
    frames_out: Arc<AtomicU32>,
    capture_error: Arc<Mutex<Option<String>>>,
    latest: Arc<Mutex<Option<LatestFrame>>>,
    native_result: Arc<Mutex<Option<Result<NativeFinished, String>>>>,
) {
    struct FinishGuard(Arc<AtomicBool>);
    impl Drop for FinishGuard {
        fn drop(&mut self) {
            self.0.store(true, Ordering::Release);
        }
    }
    let _finish_guard = FinishGuard(finished);

    let abs_x = mon_origin_x + rel_x;
    let abs_y = mon_origin_y + rel_y;
    let interval = Duration::from_millis((1000 / fps.max(1)) as u64);
    let mut out_buf = vec![0u8; (out_w as usize) * (out_h as usize) * 4];

    #[cfg(windows)]
    let (mut raw_buf, win_cap) = {
        let cap = match WinCapturer::new(src_w, src_h) {
            Ok(c) => c,
            Err(e) => {
                set_capture_error(&capture_error, e);
                return;
            }
        };
        (vec![0u8; (src_w as usize) * (src_h as usize) * 4], cap)
    };

    #[cfg(target_os = "macos")]
    let (mac_stream, mut screen_buf, mut stream_seq, mut has_screen_frame) = {
        let stream = match mac::Stream::start(
            f64::from(mon_origin_x) / scale,
            f64::from(mon_origin_y) / scale,
            f64::from(mon_width) / scale,
            f64::from(mon_height) / scale,
            f64::from(rel_x) / scale,
            f64::from(rel_y) / scale,
            f64::from(src_w) / scale,
            f64::from(src_h) / scale,
            out_w,
            out_h,
            fps,
            &excluded_ids,
        ) {
            Ok(s) => s,
            Err(e) => {
                if let Some((dir, _)) = native_target {
                    let _ = std::fs::remove_dir_all(dir);
                }
                set_capture_error(&capture_error, e);
                return;
            }
        };
        (
            stream,
            vec![0u8; (out_w as usize) * (out_h as usize) * 4],
            0u64,
            false,
        )
    };
    #[cfg(not(target_os = "macos"))]
    let _ = (mon_width, mon_height);

    #[cfg(target_os = "macos")]
    let mut native_writer = match native_target {
        Some((dir, path)) => match mac::Mp4Writer::start(&path, out_w, out_h, fps) {
            Ok(writer) => Some((dir, path, writer)),
            Err(e) => {
                let _ = std::fs::remove_dir_all(dir);
                set_capture_error(&capture_error, e);
                return;
            }
        },
        None => None,
    };
    #[cfg(not(target_os = "macos"))]
    let _ = (native_target, &native_result, &discard);

    let start = Instant::now();
    let mut paused_total = Duration::ZERO;
    let mut pause_started: Option<Instant> = None;
    let mut prev_left = false;
    let mut prev_right = false;
    let mut ripples: Vec<ClickRipple> = Vec::new();
    let scale_x = out_w as f64 / src_w as f64;
    let scale_y = out_h as f64 / src_h as f64;
    let cursor_scale = (scale * scale_x.min(scale_y)) as f32;
    let mut seq = 0u64;
    let mut recorded_frames = 0u32;
    let mut last_elapsed_ms = 0u64;
    let mut consecutive_misses = 0u32;

    while !stop.load(Ordering::Acquire) {
        let tick = Instant::now();
        if paused.load(Ordering::Acquire) {
            if pause_started.is_none() {
                pause_started = Some(tick);
            }
            std::thread::sleep(Duration::from_millis(40));
            continue;
        }
        if let Some(since) = pause_started.take() {
            paused_total += tick.saturating_duration_since(since);
        }
        let elapsed_ms = tick
            .saturating_duration_since(start)
            .saturating_sub(paused_total)
            .as_millis() as u64;
        if elapsed_ms >= u64::from(MAX_RECORD_SECONDS) * 1000 {
            break;
        }

        let captured = {
            #[cfg(windows)]
            {
                if win_cap.capture(abs_x, abs_y, &mut raw_buf) {
                    downscale_rgba(&raw_buf, src_w, src_h, out_w, out_h, &mut out_buf);
                    consecutive_misses = 0;
                    true
                } else {
                    consecutive_misses += 1;
                    if recorded_frames == 0 && consecutive_misses >= 30 {
                        set_capture_error(
                            &capture_error,
                            "无法读取屏幕画面，请检查显示设置或重试".into(),
                        );
                        break;
                    }
                    false
                }
            }
            #[cfg(target_os = "macos")]
            {
                match mac_stream.copy_latest(&mut stream_seq, &mut screen_buf) {
                    Ok(true) => {
                        has_screen_frame = true;
                        consecutive_misses = 0;
                        out_buf.copy_from_slice(&screen_buf);
                        true
                    }
                    Ok(false) => {
                        if has_screen_frame {
                            // Keep emitting frames on static desktops so cursor/ripples stay smooth.
                            out_buf.copy_from_slice(&screen_buf);
                            true
                        } else {
                            consecutive_misses += 1;
                            if consecutive_misses >= fps.saturating_mul(5).max(45) {
                                set_capture_error(
                                    &capture_error,
                                    "未能获取到 macOS 屏幕画面，请检查「录屏与系统录音」权限后重启手边".into(),
                                );
                                break;
                            }
                            false
                        }
                    }
                    Err(e) => {
                        set_capture_error(&capture_error, e);
                        break;
                    }
                }
            }
            #[cfg(not(any(windows, target_os = "macos")))]
            {
                let _ = (&mut out_buf, &mut consecutive_misses);
                set_capture_error(&capture_error, "当前系统不支持屏幕录制".into());
                break;
            }
        };

        if captured {
            if show_cursor {
                let (pos, left, right) = query_cursor_and_buttons();
                let local = pos.and_then(|(gx, gy)| {
                    #[cfg(target_os = "macos")]
                    let (rel_cx, rel_cy) = (
                        (gx - f64::from(abs_x) / scale) * scale * scale_x,
                        (gy - f64::from(abs_y) / scale) * scale * scale_y,
                    );
                    #[cfg(not(target_os = "macos"))]
                    let (rel_cx, rel_cy) = (
                        (gx - f64::from(abs_x)) * scale_x,
                        (gy - f64::from(abs_y)) * scale_y,
                    );
                    if rel_cx >= -8.0
                        && rel_cy >= -8.0
                        && rel_cx < f64::from(out_w) + 8.0
                        && rel_cy < f64::from(out_h) + 8.0
                    {
                        Some((rel_cx as f32, rel_cy as f32))
                    } else {
                        None
                    }
                });
                if let Some((lx, ly)) = local {
                    if left && !prev_left {
                        ripples.push(ClickRipple {
                            x: lx,
                            y: ly,
                            started_ms: elapsed_ms,
                            right: false,
                        });
                    }
                    if right && !prev_right {
                        ripples.push(ClickRipple {
                            x: lx,
                            y: ly,
                            started_ms: elapsed_ms,
                            right: true,
                        });
                    }
                }
                prev_left = left;
                prev_right = right;
                ripples.retain(|r| elapsed_ms.saturating_sub(r.started_ms) < RIPPLE_DURATION_MS);
                draw_cursor_and_ripples(
                    &mut out_buf,
                    out_w,
                    out_h,
                    local,
                    &ripples,
                    elapsed_ms,
                    cursor_scale,
                );
            }

            #[cfg(target_os = "macos")]
            if let Some((_, _, ref writer)) = native_writer {
                if let Err(e) = writer.append(&out_buf, elapsed_ms) {
                    set_capture_error(&capture_error, e);
                    break;
                }
                recorded_frames = recorded_frames.saturating_add(1);
                last_elapsed_ms = elapsed_ms;
                frames_out.store(recorded_frames, Ordering::Release);
                elapsed_ms_out.store(elapsed_ms, Ordering::Release);
            } else {
                seq += 1;
                recorded_frames = recorded_frames.saturating_add(1);
                last_elapsed_ms = elapsed_ms;
                frames_out.store(recorded_frames, Ordering::Release);
                elapsed_ms_out.store(elapsed_ms, Ordering::Release);
                if let Ok(mut slot) = latest.lock() {
                    *slot = Some(LatestFrame {
                        seq,
                        timestamp_ms: elapsed_ms,
                        width: out_w,
                        height: out_h,
                        rgba: out_buf.clone(),
                    });
                }
            }

            #[cfg(not(target_os = "macos"))]
            {
                seq += 1;
                recorded_frames = recorded_frames.saturating_add(1);
                last_elapsed_ms = elapsed_ms;
                frames_out.store(recorded_frames, Ordering::Release);
                elapsed_ms_out.store(elapsed_ms, Ordering::Release);
                if let Ok(mut slot) = latest.lock() {
                    *slot = Some(LatestFrame {
                        seq,
                        timestamp_ms: elapsed_ms,
                        width: out_w,
                        height: out_h,
                        rgba: out_buf.clone(),
                    });
                }
            }
        }

        let spent = tick.elapsed();
        if spent < interval {
            std::thread::sleep(interval - spent);
        }
    }

    #[cfg(target_os = "macos")]
    {
        // Stop ScreenCaptureKit stream before finalizing AVAssetWriter.
        drop(mac_stream);
        if let Some((dir, path, writer)) = native_writer.take() {
            if discard.load(Ordering::Acquire) {
                drop(writer);
                let _ = std::fs::remove_dir_all(dir);
            } else {
                let res = match writer.finish() {
                    Ok(()) => {
                        let duration_ms = last_elapsed_ms
                            .max(u64::from(recorded_frames) * 1000 / u64::from(fps.max(1)));
                        Ok(NativeFinished {
                            dir,
                            path,
                            duration_ms,
                            frames: recorded_frames,
                        })
                    }
                    Err(e) => {
                        let _ = std::fs::remove_dir_all(dir);
                        Err(read_capture_error(&capture_error).unwrap_or(e))
                    }
                };
                if let Ok(mut slot) = native_result.lock() {
                    *slot = Some(res);
                }
            }
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = last_elapsed_ms;
}

#[tauri::command]
pub fn record_meta(window: WebviewWindow) -> Result<ActiveRecordingMeta, String> {
    if window.label() != "record-bar" {
        return Err("无效的录屏控制条窗口".into());
    }
    let state = window.state::<RecorderState>();
    let inner = state.0.lock().map_err(err)?;
    inner
        .capture
        .as_ref()
        .map(|c| c.meta.clone())
        .ok_or_else(|| "当前没有进行中的录屏".into())
}

#[tauri::command]
pub fn record_status(window: WebviewWindow) -> Result<RecordStatus, String> {
    if window.label() != "record-bar" {
        return Err("无效的录屏控制条窗口".into());
    }
    let state = window.state::<RecorderState>();
    let inner = state.0.lock().map_err(err)?;
    let Some(cap) = inner.capture.as_ref() else {
        return Err("当前没有进行中的录屏".into());
    };
    Ok(RecordStatus {
        elapsed_ms: cap.elapsed_ms.load(Ordering::Acquire),
        frames: cap.frames.load(Ordering::Acquire),
        paused: cap.paused.load(Ordering::Acquire),
        finished: cap.finished.load(Ordering::Acquire),
        error: read_capture_error(&cap.error),
    })
}

// Transfer the newest captured RGBA frame with a 24-byte little-endian header:
// [seq: u64][timestamp_ms: u64][width: u32][height: u32][rgba...].
#[tauri::command]
pub fn record_pull_frame(window: WebviewWindow, after_seq: u64) -> Result<Response, String> {
    if window.label() != "record-bar" {
        return Err("无效的录屏控制条窗口".into());
    }
    let (latest, cap_err) = {
        let state = window.state::<RecorderState>();
        let inner = state.0.lock().map_err(err)?;
        let Some(cap) = inner.capture.as_ref() else {
            return Ok(Response::new(Vec::new()));
        };
        (cap.latest.clone(), cap.error.clone())
    };
    if let Some(msg) = read_capture_error(&cap_err) {
        return Err(msg);
    }
    let guard = latest.lock().map_err(err)?;
    let Some(frame) = guard.as_ref() else {
        return Ok(Response::new(Vec::new()));
    };
    if frame.seq <= after_seq {
        return Ok(Response::new(Vec::new()));
    }
    let mut payload = Vec::with_capacity(24 + frame.rgba.len());
    payload.extend_from_slice(&frame.seq.to_le_bytes());
    payload.extend_from_slice(&frame.timestamp_ms.to_le_bytes());
    payload.extend_from_slice(&frame.width.to_le_bytes());
    payload.extend_from_slice(&frame.height.to_le_bytes());
    payload.extend_from_slice(&frame.rgba);
    Ok(Response::new(payload))
}

#[tauri::command]
pub fn record_set_paused(window: WebviewWindow, paused: bool) -> Result<(), String> {
    if window.label() != "record-bar" {
        return Err("无效的录屏控制条窗口".into());
    }
    let state = window.state::<RecorderState>();
    let inner = state.0.lock().map_err(err)?;
    if let Some(cap) = inner.capture.as_ref() {
        cap.paused.store(paused, Ordering::Release);
    }
    Ok(())
}

#[tauri::command]
pub fn record_stop_capture(window: WebviewWindow) -> Result<(), String> {
    if window.label() != "record-bar" {
        return Err("无效的录屏控制条窗口".into());
    }
    let state = window.state::<RecorderState>();
    let inner = state.0.lock().map_err(err)?;
    if let Some(cap) = inner.capture.as_ref() {
        cap.stop.store(true, Ordering::Release);
    }
    if let Some(frame) = window.app_handle().get_webview_window("record-frame") {
        let _ = frame.hide();
        close_single_deferred(frame, 30);
    }
    Ok(())
}

fn header_str<'a>(request: &'a Request<'_>, name: &str) -> Option<&'a str> {
    request.headers().get(name).and_then(|v| v.to_str().ok())
}

fn header_u64(request: &Request<'_>, name: &str) -> u64 {
    header_str(request, name)
        .and_then(|s| s.parse().ok())
        .unwrap_or(0)
}

fn write_managed_recording(
    app: &AppHandle,
    ext: &str,
    bytes: &[u8],
) -> Result<PathBuf, String> {
    if bytes.is_empty() || bytes.len() > MAX_RECORDING_BYTES {
        return Err("录屏文件为空或超过 256 MB 限制".into());
    }
    let (dir, path) = alloc_recording_path(ext)?;
    if let Err(e) = std::fs::write(&path, bytes) {
        let _ = std::fs::remove_dir_all(dir);
        return Err(err(e));
    }
    register_managed_dir(app, dir)?;
    Ok(path)
}

// Finalize native macOS AVAssetWriter MP4 recording, hide controls, and wake main preview dialog.
#[tauri::command]
pub async fn record_finish_native(window: WebviewWindow) -> Result<RecordedAsset, String> {
    if window.label() != "record-bar" {
        return Err("无效的录屏控制条窗口".into());
    }
    let app = window.app_handle().clone();
    unregister_hotkeys(&app);
    let cap = {
        let state = app.state::<RecorderState>();
        let mut inner = state.0.lock().map_err(err)?;
        inner.capture.take().ok_or("当前没有进行中的录屏")?
    };
    cap.stop.store(true, Ordering::Release);
    let worker = cap.worker.lock().ok().and_then(|mut g| g.take());
    if let Some(handle) = worker {
        let _ = tauri::async_runtime::spawn_blocking(move || {
            let _ = handle.join();
        })
        .await;
    }

    let finished = cap
        .native_result
        .lock()
        .map_err(err)?
        .take()
        .unwrap_or_else(|| {
            Err(read_capture_error(&cap.error).unwrap_or_else(|| "未采集到有效画面，请重试".into()))
        });
    let finished = match finished {
        Ok(item) => item,
        Err(e) => {
            hide_recorder_windows(&app);
            let _ = app.emit_to("main", "capture-ended", false);
            restore_panel_or_island(&app, cap.panel_was_visible);
            close_windows_deferred(app, &["record-pick", "record-bar", "record-frame"], 60);
            return Err(e);
        }
    };
    let bytes = std::fs::metadata(&finished.path)
        .map(|m| m.len() as usize)
        .unwrap_or(0);
    if bytes == 0 || bytes > MAX_RECORDING_BYTES {
        let _ = std::fs::remove_dir_all(&finished.dir);
        hide_recorder_windows(&app);
        let _ = app.emit_to("main", "capture-ended", false);
        restore_panel_or_island(&app, cap.panel_was_visible);
        close_windows_deferred(app, &["record-pick", "record-bar", "record-frame"], 60);
        return Err("生成的录屏文件为空，请重试".into());
    }
    register_managed_dir(&app, finished.dir)?;

    let asset = RecordedAsset {
        mp4_path: Some(finished.path.to_string_lossy().into_owned()),
        gif_path: None,
        primary_format: "mp4".into(),
        width: cap.meta.width,
        height: cap.meta.height,
        duration_ms: finished.duration_ms,
        bytes,
        frames: finished.frames,
    };
    hide_recorder_windows(&app);
    restore_panel_or_island(&app, true);
    let _ = app.emit_to("main", "capture-ended", false);
    let _ = app.emit_to("main", "record:ready", asset.clone());
    close_windows_deferred(app, &["record-pick", "record-bar", "record-frame"], 60);
    Ok(asset)
}

// Persist the webview-encoded recording, hide floating controls, and wake the main preview dialog.
#[tauri::command]
pub async fn record_finish(
    window: WebviewWindow,
    request: Request<'_>,
) -> Result<RecordedAsset, String> {
    if window.label() != "record-bar" {
        return Err("无效的录屏控制条窗口".into());
    }
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("缺少录屏数据".into());
    };
    let ext = header_str(&request, "x-ext").unwrap_or("mp4").to_owned();
    let width = header_u64(&request, "x-width") as u32;
    let height = header_u64(&request, "x-height") as u32;
    let duration_ms = header_u64(&request, "x-duration-ms");
    let frames = header_u64(&request, "x-frames") as u32;
    let app = window.app_handle().clone();
    unregister_hotkeys(&app);
    let cap = {
        let state = app.state::<RecorderState>();
        let mut inner = state.0.lock().map_err(err)?;
        inner.capture.take()
    };
    if let Some(cap) = cap {
        cap.stop.store(true, Ordering::Release);
        let worker = cap.worker.lock().ok().and_then(|mut g| g.take());
        if let Some(handle) = worker {
            let _ = tauri::async_runtime::spawn_blocking(move || {
                let _ = handle.join();
            })
            .await;
        }
    }
    let path = write_managed_recording(&app, &ext, bytes)?;
    let path_str = path.to_string_lossy().into_owned();
    let asset = RecordedAsset {
        mp4_path: if ext == "mp4" || ext == "webm" {
            Some(path_str.clone())
        } else {
            None
        },
        gif_path: if ext == "gif" { Some(path_str) } else { None },
        primary_format: if ext == "gif" {
            "gif".into()
        } else {
            "mp4".into()
        },
        width,
        height,
        duration_ms,
        bytes: bytes.len(),
        frames,
    };
    hide_recorder_windows(&app);
    restore_panel_or_island(&app, true);
    let _ = app.emit_to("main", "capture-ended", false);
    let _ = app.emit_to("main", "record:ready", asset.clone());
    close_windows_deferred(app, &["record-pick", "record-bar", "record-frame"], 60);
    Ok(asset)
}

// Store a converted format (e.g. GIF converted from the recorded MP4) inside the managed temp store.
#[tauri::command]
pub fn record_store_variant(
    window: WebviewWindow,
    request: Request<'_>,
) -> Result<RecordedVariant, String> {
    if window.label() != "main" {
        return Err("请从主面板转换录屏格式".into());
    }
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("缺少转换后的录屏数据".into());
    };
    let ext = header_str(&request, "x-ext").unwrap_or("gif");
    let path = write_managed_recording(window.app_handle(), ext, bytes)?;
    Ok(RecordedVariant {
        path: path.to_string_lossy().into_owned(),
        bytes: bytes.len(),
    })
}

// Read back a managed session recording for inline preview in the main panel.
#[tauri::command]
pub fn record_read_file(window: WebviewWindow, path: String) -> Result<Response, String> {
    if window.label() != "main" {
        return Err("请从主面板预览录屏".into());
    }
    let target = PathBuf::from(&path);
    let allowed = {
        let state = window.state::<RecorderState>();
        let inner = state.0.lock().map_err(err)?;
        is_managed_recording_path(&inner.dirs, &target)
    };
    if !allowed {
        return Err("无法读取该录屏文件".into());
    }
    let bytes = std::fs::read(&target).map_err(err)?;
    Ok(Response::new(bytes))
}

// Save a managed recording file to a user-selected path via the native save dialog.
#[tauri::command]
pub async fn record_save_as(window: WebviewWindow, path: String) -> Result<Option<String>, String> {
    if window.label() != "main" {
        return Err("请从主面板保存录屏".into());
    }
    let src = PathBuf::from(&path);
    let allowed = {
        let state = window.state::<RecorderState>();
        let inner = state.0.lock().map_err(err)?;
        is_managed_recording_path(&inner.dirs, &src)
    };
    if !allowed || !src.is_file() {
        return Err("录屏临时文件不存在，请重新录制".into());
    }
    let ext = src
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .filter(|s| matches!(s.as_str(), "mp4" | "gif" | "webm"))
        .unwrap_or_else(|| "mp4".into());
    let default_name = src
        .file_name()
        .and_then(|n| n.to_str())
        .map(str::to_owned)
        .unwrap_or_else(|| {
            format!(
                "手边录屏-{}.{ext}",
                chrono::Local::now().format("%Y%m%d-%H%M%S")
            )
        });
    let filter_label = match ext.as_str() {
        "gif" => "GIF 动图",
        "webm" => "WebM 视频",
        _ => "MP4 视频",
    };
    let win = window.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let Some(dest) = win
            .dialog()
            .file()
            .set_parent(&win)
            .add_filter(filter_label, &[ext.as_str()])
            .set_file_name(default_name)
            .blocking_save_file()
        else {
            return Ok(None);
        };
        let mut dest_path = dest.into_path().map_err(err)?;
        if !dest_path
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case(&ext))
        {
            dest_path.set_extension(&ext);
        }
        std::fs::copy(&src, &dest_path).map_err(err)?;
        Ok(Some(dest_path.to_string_lossy().into_owned()))
    })
    .await
    .map_err(err)?
}

#[tauri::command]
pub async fn record_cancel(window: WebviewWindow) -> Result<(), String> {
    if !matches!(window.label(), "record-pick" | "record-bar" | "main") {
        return Err("无效的取消请求".into());
    }
    cancel_session(window.app_handle(), true);
    Ok(())
}

pub fn handle_window_destroyed(app: &AppHandle, label: &str) {
    let should_cancel = {
        let state = app.state::<RecorderState>();
        let Ok(inner) = state.0.lock() else {
            return;
        };
        (label == "record-pick" && inner.picker.is_some())
            || (label == "record-bar" && inner.capture.is_some())
    };
    if should_cancel {
        cancel_session(app, false);
    }
}

fn cancel_session(app: &AppHandle, defer_close: bool) {
    unregister_hotkeys(app);
    let restore_main = {
        let state = app.state::<RecorderState>();
        let Ok(mut inner) = state.0.lock() else {
            return;
        };
        let mut show = false;
        if let Some(picker) = inner.picker.take() {
            show = picker.panel_was_visible;
        }
        if let Some(cap) = inner.capture.take() {
            cap.discard.store(true, Ordering::Release);
            cap.stop.store(true, Ordering::Release);
            show = cap.panel_was_visible;
        }
        show
    };
    hide_recorder_windows(app);
    let _ = app.emit_to("main", "capture-ended", false);
    restore_panel_or_island(app, restore_main);
    if defer_close {
        close_windows_deferred(app.clone(), &["record-pick", "record-bar", "record-frame"], 60);
    } else {
        close_recorder_windows(app);
    }
}

pub fn cleanup(app: &AppHandle) {
    unregister_hotkeys(app);
    let state = app.state::<RecorderState>();
    let Ok(mut inner) = state.0.lock() else {
        return;
    };
    if let Some(cap) = inner.capture.take() {
        cap.discard.store(true, Ordering::Release);
        cap.stop.store(true, Ordering::Release);
        if let Some(handle) = cap.worker.lock().ok().and_then(|mut g| g.take()) {
            let _ = handle.join();
        }
    }
    inner.picker = None;
    for dir in inner.dirs.drain(..) {
        let _ = std::fs::remove_dir_all(dir);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_dimensions_enforces_even_bounds_and_aspect_ratio() {
        assert_eq!(normalize_dimensions(1920, 1080, 1920), (1920, 1080));
        assert_eq!(normalize_dimensions(1921, 1081, 1920), (1920, 1080));
        assert_eq!(normalize_dimensions(2560, 1440, 1920), (1920, 1080));
        assert_eq!(normalize_dimensions(3360, 2100, 1920), (1920, 1200));
        assert_eq!(normalize_dimensions(19, 15, 1920), (32, 32));
        let (w, h) = normalize_dimensions(1357, 773, 1920);
        assert_eq!(w % 2, 0);
        assert_eq!(h % 2, 0);
    }

    #[test]
    fn downscale_and_cursor_overlay_modify_target_pixels_safely() {
        let src = vec![40u8; 64 * 64 * 4];
        let mut dst = vec![0u8; 32 * 32 * 4];
        downscale_rgba(&src, 64, 64, 32, 32, &mut dst);
        assert_eq!(&dst[..4], &[40, 40, 40, 255]);

        let ripples = [ClickRipple {
            x: 16.0,
            y: 16.0,
            started_ms: 0,
            right: false,
        }];
        draw_cursor_and_ripples(&mut dst, 32, 32, Some((16.0, 16.0)), &ripples, 100, 1.0);
        let center = (16 * 32 + 16) * 4;
        assert!(dst[center] < 40);
        assert!(dst.chunks_exact(4).any(|px| px[0] > 80 && px[0] > px[2]));
    }

    #[test]
    fn managed_path_guard_rejects_external_files() {
        let dir = std::env::temp_dir().join(format!("AtHand-rec-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let inside = dir.join("clip.mp4");
        std::fs::write(&inside, b"mp4").unwrap();
        let outside = std::env::temp_dir().join(format!("other-{}.mp4", uuid::Uuid::new_v4()));
        std::fs::write(&outside, b"other").unwrap();

        assert!(is_managed_recording_path(&[dir.clone()], &inside));
        assert!(!is_managed_recording_path(&[dir.clone()], &outside));

        let _ = std::fs::remove_file(outside);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn mac_avassetwriter_produces_valid_h264_mp4() {
        let dir = std::env::temp_dir().join(format!("AtHand-mp4-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let mp4 = dir.join("sample.mp4");
        let (w, h, fps) = (320u32, 180u32, 15u32);
        let writer = mac::Mp4Writer::start(&mp4, w, h, fps).expect("start AVAssetWriter");
        let mut frame = vec![0u8; (w * h * 4) as usize];
        for i in 0..15u32 {
            let shade = (40 + i * 12) as u8;
            for px in frame.chunks_exact_mut(4) {
                px[0] = shade;
                px[1] = 120;
                px[2] = 200u8.saturating_sub(i as u8 * 8);
                px[3] = 255;
            }
            let ripples = [ClickRipple {
                x: 80.0 + i as f32 * 8.0,
                y: 90.0,
                started_ms: 0,
                right: false,
            }];
            draw_cursor_and_ripples(
                &mut frame,
                w,
                h,
                Some((80.0 + i as f32 * 8.0, 90.0)),
                &ripples,
                u64::from(i) * 66,
                1.0,
            );
            writer
                .append(&frame, u64::from(i) * 66)
                .expect("append frame");
        }
        writer.finish().expect("finish AVAssetWriter");
        let bytes = std::fs::read(&mp4).expect("read generated mp4");
        assert!(bytes.len() > 1000, "mp4 too small: {} bytes", bytes.len());
        assert_eq!(&bytes[4..8], b"ftyp");
        assert!(bytes.windows(4).any(|w| w == b"moov"));
        assert!(bytes.windows(4).any(|w| w == b"avc1"));
        let _ = std::fs::remove_dir_all(dir);
    }
}

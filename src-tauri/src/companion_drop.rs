//! AppKit drag and tracking callbacks for the non-key companion window.
use std::{
    ffi::{c_char, c_void, CStr},
    path::PathBuf,
    sync::OnceLock,
};
use tauri::{AppHandle, Emitter, Manager};

static APP: OnceLock<AppHandle> = OnceLock::new();

extern "C" fn drag(active: bool) {
    if let Some(app) = APP.get() {
        let _ = app.emit_to("island", "pocket-drag", active);
    }
}

extern "C" fn pointer(x: f64, y: f64) {
    if let Some(app) = APP.get() {
        if !app.state::<crate::pocket::Pocket>().is_empty() {
            let _ = app.emit_to("island", "pocket-pointer", [x, y]);
        }
    }
}

extern "C" fn receive(values: *const *const c_char, count: usize) {
    let Some(app) = APP.get() else { return };
    // SAFETY: HandDropSurface keeps this array and its UTF-8 strings alive until return.
    let paths: Vec<PathBuf> = unsafe { std::slice::from_raw_parts(values, count) }
        .iter()
        .filter(|ptr| !ptr.is_null())
        .filter_map(|ptr| unsafe { CStr::from_ptr(*ptr) }.to_str().ok())
        .map(PathBuf::from)
        .filter(|path| path.is_absolute())
        .collect();
    if !paths.is_empty() {
        crate::pocket::receive(app, "island", paths);
    }
}

pub fn install(app: &AppHandle) {
    extern "C" {
        fn hand_install_drop(
            window: *mut c_void,
            drag: extern "C" fn(bool),
            receive: extern "C" fn(*const *const c_char, usize),
            pointer: extern "C" fn(f64, f64),
        ) -> bool;
    }
    let Some(window) = app.get_webview_window("island") else {
        return;
    };
    let Ok(ns) = window.ns_window() else { return };
    if APP.set(app.clone()).is_err() {
        return;
    }
    // SAFETY: setup runs on the main thread. The NSWindow owns the surface.
    if !unsafe { hand_install_drop(ns, drag, receive, pointer) } {
        eprintln!("Companion is using WebView drag events only");
    }
}

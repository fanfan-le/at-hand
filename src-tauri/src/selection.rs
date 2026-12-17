use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{Emitter, Manager, WebviewWindow};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut};

#[derive(Default)]
pub struct Binding {
    enabled: AtomicBool,
    reading: AtomicBool,
}

fn key() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SHIFT), Code::Digit6)
}

// A pre-existing screenshot binding owns the combination until the user changes it.
#[tauri::command]
pub fn bind_selection(window: WebviewWindow, enabled: bool) -> Result<(), String> {
    if window.label() != "main" {
        return Err("请从主面板设置划词".into());
    }
    let binding = window.state::<Binding>();
    if binding.enabled.load(Ordering::Acquire) == enabled {
        return Ok(());
    }
    let shortcuts = window.global_shortcut();
    if enabled {
        if shortcuts.is_registered(key()) || shortcuts.register(key()).is_err() {
            return Err("Ctrl+Shift+6 已被占用，可直接粘贴文字".into());
        }
    } else {
        shortcuts.unregister(key()).map_err(|e| e.to_string())?;
    }
    binding.enabled.store(enabled, Ordering::Release);
    Ok(())
}

// Read only on an explicit shortcut, before changing focus. Never synthesize Copy or fall back
// to stale clipboard contents when an application has no accessible text selection.
pub fn handle(app: &tauri::AppHandle, shortcut: &Shortcut) -> bool {
    let binding = app.state::<Binding>();
    if *shortcut != key() || !binding.enabled.load(Ordering::Acquire) {
        return false;
    }
    if app.state::<crate::screenshot::Capture>().active()
        || binding.reading.swap(true, Ordering::AcqRel)
    {
        return true;
    }
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let result = selected().and_then(validate);
        let state = app.state::<Binding>();
        state.reading.store(false, Ordering::Release);
        if !state.enabled.load(Ordering::Acquire)
            || app.state::<crate::screenshot::Capture>().active()
        {
            return;
        }
        let (text, error) = match result {
            Ok(value) => (value, ""),
            Err(message) => (String::new(), message),
        };
        crate::open_launcher(app.clone());
        let _ = app.emit_to("main", "desk-selection", (text, error));
    });
    true
}

const UNAVAILABLE: &str = "未读到选中文字，当前应用可能不支持划词。可在下方粘贴。";

// Reject truncated selections instead of silently changing a URL or JSON document.
fn validate(text: String) -> Result<String, &'static str> {
    if text.trim().is_empty() {
        return Err(UNAVAILABLE);
    }
    if text.encode_utf16().count() > 16000 {
        return Err("选区过长，请缩小范围后重试");
    }
    Ok(text)
}

// UI Automation runs on a worker apartment. Release all provider objects before uninitializing.
#[cfg(windows)]
fn selected() -> Result<String, &'static str> {
    use windows::Win32::{
        System::Com::{
            CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER,
            COINIT_MULTITHREADED,
        },
        UI::Accessibility::{
            CUIAutomation, IUIAutomation, IUIAutomationTextPattern, UIA_TextPatternId,
        },
    };
    // SAFETY: COM is initialized and balanced on this thread. No borrowed object escapes.
    unsafe {
        CoInitializeEx(None, COINIT_MULTITHREADED)
            .ok()
            .map_err(|_| UNAVAILABLE)?;
        let read = || -> windows::core::Result<String> {
            let ui: IUIAutomation = CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER)?;
            let element = ui.GetFocusedElement()?;
            if element.CurrentIsPassword()?.as_bool() {
                return Ok(String::new());
            }
            let pattern: IUIAutomationTextPattern =
                element.GetCurrentPatternAs(UIA_TextPatternId)?;
            let ranges = pattern.GetSelection()?;
            if ranges.Length()? != 1 {
                return Ok(String::new());
            }
            Ok(ranges.GetElement(0)?.GetText(16001)?.to_string())
        };
        let result = read();
        CoUninitialize();
        result.map_err(|_| UNAVAILABLE)
    }
}

// AXSelectedText is optional. Permission denial and unsupported selections leave the clipboard intact.
#[cfg(target_os = "macos")]
fn selected() -> Result<String, &'static str> {
    use std::ffi::{c_char, c_void, CStr};
    extern "C" {
        fn desk_selected_text() -> *mut c_char;
        fn free(p: *mut c_void);
    }
    // SAFETY: the bridge returns null or an owned, NUL-terminated strdup allocation.
    unsafe {
        let value = desk_selected_text();
        if value.is_null() {
            return Err("未读到选区，请检查 macOS 辅助功能权限或直接粘贴");
        }
        let text = CStr::from_ptr(value).to_string_lossy().into_owned();
        free(value.cast());
        Ok(text)
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
fn selected() -> Result<String, &'static str> {
    Err(UNAVAILABLE)
}

#[test]
fn selection_requires_real_text_and_keeps_it_exact() {
    assert!(validate(" \n".into()).is_err());
    assert_eq!(validate(" 网址\n".into()).unwrap(), " 网址\n");
    assert!(validate("🌙".repeat(8000)).is_ok());
    assert!(validate("🌙".repeat(8001)).is_err());
}

//! Native Windows OLE drop target supporting Desktop/Explorer paths and promised app attachments.
//! Used by the floating companion (`island`) and the main panel (`pocket` and `vdi` tabs), where
//! WebView2's out-of-process render HWND may lack an OLE drop target registration.
use std::{cell::Cell, ffi::OsString, os::windows::ffi::OsStringExt, path::PathBuf, sync::Mutex};
use tauri::{Emitter, Manager};
use windows::{
    core::{implement, w, Ref, PCWSTR},
    Win32::{
        Foundation::{COLORREF, HWND, LPARAM, LRESULT, POINTL, RECT, WPARAM},
        System::{
            Com::*, DataExchange::RegisterClipboardFormatW, Memory::*, Ole::*,
            SystemServices::MODIFIERKEYS_FLAGS,
        },
        UI::{Shell::*, WindowsAndMessaging::*},
    },
};

const LIMIT: usize = 64 * 1024 * 1024;
type Receive<T> = Result<T, &'static str>;
const UNAVAILABLE: &str = "请下载后再拖入";

// Only directories created by us are owned here. Source paths never enter this cleanup list.
#[derive(Default)]
pub struct Attachments(Mutex<Vec<(tempfile::TempDir, usize)>>);

struct Medium(STGMEDIUM);
impl Drop for Medium {
    fn drop(&mut self) {
        // SAFETY: each successful IDataObject::GetData transfers exactly one medium.
        unsafe { ReleaseStgMedium(&mut self.0) };
    }
}

fn format(id: u16, index: i32, kind: TYMED) -> FORMATETC {
    FORMATETC {
        cfFormat: id,
        dwAspect: DVASPECT_CONTENT.0,
        lindex: index,
        tymed: kind.0 as u32,
        ..Default::default()
    }
}

fn custom(name: PCWSTR) -> u16 {
    // SAFETY: only static, nul-terminated Shell format constants are passed.
    unsafe { RegisterClipboardFormatW(name) as u16 }
}

fn get(data: &IDataObject, id: u16, index: i32, kind: TYMED) -> Receive<Medium> {
    // SAFETY: the source is borrowed only for this OLE callback.
    let medium =
        Medium(unsafe { data.GetData(&format(id, index, kind)) }.map_err(|_| UNAVAILABLE)?);
    (medium.0.tymed == kind.0 as u32)
        .then_some(medium)
        .ok_or(UNAVAILABLE)
}

// Copy while locked. Bound lengths before constructing slices, including malformed shell descriptors.
fn memory(medium: &Medium, limit: usize) -> Receive<Vec<u8>> {
    if medium.0.tymed != TYMED_HGLOBAL.0 as u32 {
        return Err(UNAVAILABLE);
    }
    unsafe {
        let h = medium.0.u.hGlobal;
        let size = GlobalSize(h);
        if size > limit {
            return Err("附件过大，请先另存");
        }
        let ptr = GlobalLock(h);
        if ptr.is_null() {
            return Err(UNAVAILABLE);
        }
        let bytes = std::slice::from_raw_parts(ptr.cast::<u8>(), size).to_vec();
        let _ = GlobalUnlock(h);
        Ok(bytes)
    }
}

// Prefer exact source paths, including long paths exposed only by the shell item array.
fn originals(data: &IDataObject) -> Vec<PathBuf> {
    let mut paths = Vec::new();
    // SAFETY: keep the medium alive during DragQueryFileW and free each shell display name once.
    unsafe {
        if let Ok(m) = get(data, CF_HDROP.0, -1, TYMED_HGLOBAL) {
            let h = HDROP(m.0.u.hGlobal.0);
            for i in 0..DragQueryFileW(h, u32::MAX, None).min(1000) {
                let n = DragQueryFileW(h, i, None) as usize;
                if n == 0 || n > 32768 {
                    continue;
                }
                let mut buf = vec![0u16; n + 1];
                if DragQueryFileW(h, i, Some(&mut buf)) as usize == n {
                    paths.push(OsString::from_wide(&buf[..n]).into());
                }
            }
        }
        if paths.is_empty() {
            if let Ok(items) = SHCreateShellItemArrayFromDataObject::<_, IShellItemArray>(data) {
                for i in 0..items.GetCount().unwrap_or(0).min(1000) {
                    if let Ok(name) = items
                        .GetItemAt(i)
                        .and_then(|v| v.GetDisplayName(SIGDN_FILESYSPATH))
                    {
                        paths.push(OsString::from_wide(name.as_wide()).into());
                        CoTaskMemFree(Some(name.0.cast()));
                    }
                }
            }
        }
    }
    if paths.is_empty() {
        if let Ok(buf) =
            get(data, custom(CFSTR_FILENAMEW), -1, TYMED_HGLOBAL).and_then(|m| memory(&m, 65536))
        {
            let units: Vec<_> = buf
                .chunks_exact(2)
                .map(|s| u16::from_le_bytes([s[0], s[1]]))
                .take_while(|n| *n != 0)
                .collect();
            let path = PathBuf::from(OsString::from_wide(&units));
            if path.is_absolute() {
                paths.push(path)
            }
        }
    }
    paths
}

// FileContents may be an IStream or memory block padded by GlobalAlloc. Respect the logical length.
fn contents(
    data: &IDataObject,
    index: i32,
    expected: Option<usize>,
    remaining: usize,
) -> Receive<Vec<u8>> {
    const LARGE: &str = "附件过大，请先另存";
    if expected.is_some_and(|n| n > remaining) {
        return Err(LARGE);
    }
    let id = custom(CFSTR_FILECONTENTS);
    let mut bytes = Vec::new();
    if let Ok(m) = get(data, id, index, TYMED_ISTREAM) {
        // SAFETY: the stream is borrowed until ReleaseStgMedium. Reads stay on the drag apartment.
        unsafe {
            let stream = m.0.u.pstm.as_ref().ok_or(UNAVAILABLE)?;
            let mut buf = [0u8; 32768];
            loop {
                let mut count = 0;
                let result =
                    stream.Read(buf.as_mut_ptr().cast(), buf.len() as u32, Some(&mut count));
                result.ok().map_err(|_| UNAVAILABLE)?;
                if count == 0 {
                    break;
                }
                if bytes.len() + count as usize > remaining {
                    return Err(LARGE);
                }
                bytes.extend_from_slice(buf.get(..count as usize).ok_or(UNAVAILABLE)?);
                if result == windows::Win32::Foundation::S_FALSE {
                    break;
                }
            }
        }
    } else {
        bytes = memory(&get(data, id, index, TYMED_HGLOBAL)?, remaining + 32)?;
        if let Some(len) = expected {
            bytes.truncate(len)
        }
    }
    if bytes.len() > remaining
        || expected.is_some_and(|n| n != bytes.len())
        || (bytes.is_empty() && expected != Some(0))
    {
        return Err(UNAVAILABLE);
    }
    Ok(bytes)
}

// Never interpret an attachment name as a path, device, or alternate data stream.
fn valid_name(name: &str) -> bool {
    let stem = name
        .split('.')
        .next()
        .unwrap_or("")
        .trim_end()
        .to_ascii_uppercase();
    !stem.is_empty()
        && !name.ends_with([' ', '.'])
        && !name
            .chars()
            .any(|c| c.is_control() || "\\/:*?\"<>|".contains(c))
        && !matches!(
            stem.as_str(),
            "NUL" | "PRN" | "AUX" | "CON" | "CONIN$" | "CONOUT$"
        )
        && !(stem.len() == 4
            && (stem.starts_with("COM") || stem.starts_with("LPT"))
            && stem.as_bytes()[3].is_ascii_digit())
}

// Windows FILEGROUPDESCRIPTORW starts with a count followed by packed FILEDESCRIPTORW records.
// Commit the private staging directory only after all bytes have been read successfully.
fn materialize(data: &IDataObject, store: &Attachments) -> Receive<Vec<PathBuf>> {
    let descriptor = get(data, custom(CFSTR_FILEDESCRIPTORW), -1, TYMED_HGLOBAL)?;
    let size = std::mem::size_of::<FILEDESCRIPTORW>();
    let bytes = memory(&descriptor, 4 + 50 * size + 32)?;
    let count = u32::from_le_bytes(bytes.get(..4).ok_or(UNAVAILABLE)?.try_into().unwrap()) as usize;
    if !(1..=50).contains(&count) || bytes.len() < 4 + size * count {
        return Err(UNAVAILABLE);
    }
    let dir = tempfile::Builder::new()
        .prefix("AtHand-")
        .tempdir()
        .map_err(|_| "暂存失败")?;
    let mut paths = Vec::new();
    let mut total = 0;
    for index in 0..count {
        // SAFETY: the full packed descriptor lies within the bounds checked above.
        let d = unsafe {
            bytes
                .as_ptr()
                .add(4 + size * index)
                .cast::<FILEDESCRIPTORW>()
                .read_unaligned()
        };
        let filename = d.cFileName;
        let end = filename.iter().position(|c| *c == 0).ok_or(UNAVAILABLE)?;
        let name = String::from_utf16(&filename[..end]).map_err(|_| UNAVAILABLE)?;
        if !valid_name(&name)
            || (d.dwFlags & FD_ATTRIBUTES.0 as u32 != 0 && d.dwFileAttributes & 0x10 != 0)
        {
            return Err("仅支持普通文件");
        }
        let len = (d.dwFlags & FD_FILESIZE.0 as u32 != 0)
            .then_some(((u64::from(d.nFileSizeHigh) << 32) | u64::from(d.nFileSizeLow)) as usize);
        let payload = contents(data, index as i32, len, LIMIT - total)?;
        total += payload.len();
        let folder = dir.path().join(index.to_string());
        let path = folder.join(name);
        std::fs::create_dir(&folder)
            .and_then(|_| std::fs::write(&path, payload))
            .map_err(|_| "附件暂存失败")?;
        paths.push(path);
    }
    let mut dirs = store.0.lock().map_err(|_| UNAVAILABLE)?;
    if dirs.len() >= 100 || dirs.iter().map(|d| d.1).sum::<usize>() + total > 4 * LIMIT {
        return Err("暂存已满，请先另存");
    }
    dirs.push((dir, total));
    Ok(paths)
}

// Ask for the actual data only on release. Some chat clients supply a path late or only a stream.
fn read_drop(data: &IDataObject, store: &Attachments) -> Receive<Vec<PathBuf>> {
    let paths = originals(data);
    if paths.is_empty() {
        return materialize(data, store);
    }
    // Some clients also advertise a placeholder filename. Prefer real bytes over a missing path.
    if paths.iter().all(|path| !path.exists()) {
        if let Ok(files) = materialize(data, store) {
            return Ok(files);
        }
    }
    Ok(paths)
}

#[implement(IDropTarget)]
struct PocketTarget {
    app: tauri::AppHandle,
    label: &'static str,
    accepted: Cell<bool>,
    vdi_drag: Cell<bool>,
}

impl PocketTarget_Impl {
    fn feedback(&self, text: &str) {
        if self.label == "main" {
            let _ = self.app.emit_to("main", "pocket-error", text);
            return;
        }
        let _ = self.app.emit_to(
            "island",
            "companion-mood",
            serde_json::json!({"mood":"catch","text":text}),
        );
    }

    // OLE supplies the allowed effects on entry. Never request that the chat client remove a file.
    fn effect(&self, out: *mut DROPEFFECT) {
        // SAFETY: the caller owns the output pointer for the duration of this callback.
        if let Some(out) = unsafe { out.as_mut() } {
            *out = if self.accepted.get() {
                DROPEFFECT_COPY
            } else {
                DROPEFFECT_NONE
            };
        }
    }
}

#[allow(non_snake_case)]
impl IDropTarget_Impl for PocketTarget_Impl {
    // Do not fetch or materialize the source on hover. QueryGetData can fail for delayed data.
    fn DragEnter(
        &self,
        data: Ref<'_, IDataObject>,
        _: MODIFIERKEYS_FLAGS,
        _: &POINTL,
        out: *mut DROPEFFECT,
    ) -> windows::core::Result<()> {
        // Do not feed a drag begun on a ring item back to the same companion.
        if self.label == "island" && crate::pocket_drag::in_progress() {
            self.accepted.set(false);
            self.effect(out);
            return Ok(());
        }
        let is_vdi = self.label == "main" && MAIN_VDI.get();
        if self.label == "main" {
            IN_DRAG.set(true);
        }
        self.vdi_drag.set(is_vdi);
        let copy = unsafe { out.as_ref() }.is_some_and(|v| v.0 & DROPEFFECT_COPY.0 != 0);
        self.accepted.set(copy && data.as_ref().is_some());
        self.effect(out);
        let event = if is_vdi { "vdi-drag" } else { "pocket-drag" };
        let _ = self.app.emit_to(self.label, event, true);
        if !copy {
            self.feedback("请先另存再拖入");
        }
        Ok(())
    }

    fn DragOver(
        &self,
        _: MODIFIERKEYS_FLAGS,
        _: &POINTL,
        out: *mut DROPEFFECT,
    ) -> windows::core::Result<()> {
        self.effect(out);
        Ok(())
    }

    fn DragLeave(&self) -> windows::core::Result<()> {
        if self.label == "main" {
            IN_DRAG.set(false);
        }
        self.accepted.set(false);
        let event = if self.vdi_drag.replace(false) {
            "vdi-drag"
        } else {
            "pocket-drag"
        };
        let _ = self.app.emit_to(self.label, event, false);
        Ok(())
    }

    // Only explicit drops can create a temporary file. Text and private payloads are not parsed.
    fn Drop(
        &self,
        data: Ref<'_, IDataObject>,
        _: MODIFIERKEYS_FLAGS,
        pt: &POINTL,
        out: *mut DROPEFFECT,
    ) -> windows::core::Result<()> {
        let is_vdi = self.label == "main" && MAIN_VDI.get();
        if self.accepted.get() {
            match data
                .as_ref()
                .ok_or(UNAVAILABLE)
                .and_then(|d| read_drop(d, &self.app.state::<Attachments>()))
            {
                Ok(paths) if is_vdi => {
                    let pos = client_position(&self.app, pt);
                    crate::drops::receive_panel(&self.app, &paths, pos);
                }
                Ok(paths) => {
                    if self.label == "main" {
                        crate::open_launcher(self.app.clone());
                    }
                    crate::pocket::receive(&self.app, self.label, paths);
                }
                Err(message) => {
                    self.accepted.set(false);
                    self.feedback(message);
                }
            }
        }
        self.effect(out);
        if self.label == "main" {
            EXTERNAL_DRAG.set(false);
            hide_overlay(&self.app);
        }
        self.DragLeave()
    }
}

// The main window attaches this app-owned overlay for both pocket and VDI tabs so drops work
// reliably even when WebView2's out-of-process render HWND lacks an OLE drop target.
const DROP_ID: i32 = 0x4174;
thread_local! {
    static IN_DRAG: Cell<bool> = const { Cell::new(false) };
    static MAIN_VDI: Cell<bool> = const { Cell::new(false) };
    static WAS_HELD: Cell<bool> = const { Cell::new(false) };
    static LAST_OUTSIDE: Cell<bool> = const { Cell::new(false) };
    static EXTERNAL_DRAG: Cell<bool> = const { Cell::new(false) };
}

// Convert OLE screen physical coordinates to main window client physical coordinates.
fn client_position(app: &tauri::AppHandle, pt: &POINTL) -> [f64; 2] {
    let Some(Ok(hwnd)) = app.get_webview_window("main").map(|w| w.hwnd()) else {
        return [0.0, 0.0];
    };
    let mut point = windows_sys::Win32::Foundation::POINT { x: pt.x, y: pt.y };
    // SAFETY: hwnd is the live main window HWND on the UI thread; point is stack-allocated.
    unsafe {
        if windows_sys::Win32::Graphics::Gdi::ScreenToClient(hwnd.0, &mut point) != 0 {
            return [f64::from(point.x), f64::from(point.y)];
        }
    }
    [0.0, 0.0]
}

// Hide the drop overlay immediately after Drop so clicks in the panel never wait for the timer.
fn hide_overlay(app: &tauri::AppHandle) {
    if let Some(Ok(parent)) = app.get_webview_window("main").map(|w| w.hwnd()) {
        // SAFETY: runs on the owning UI thread inside IDropTarget::Drop.
        unsafe {
            if let Ok(child) = GetDlgItem(Some(parent), DROP_ID) {
                let _ = SetWindowPos(
                    child,
                    Some(HWND_TOP),
                    0,
                    0,
                    0,
                    0,
                    SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_HIDEWINDOW,
                );
            }
        }
    }
}

// Decide on a primary button press whether the drag began outside the main window, so internal
// VdiBrowser drags, scrollbar drags and clicks inside WebView2 are never intercepted.
fn should_arm_external_drag(
    cursor_outside: bool,
    last_outside: bool,
    foreground_is_root: bool,
) -> bool {
    cursor_outside || (last_outside && !foreground_is_root)
}

// Check whether the cursor currently sits over a window other than the main panel root.
unsafe fn cursor_outside_root(root: HWND) -> bool {
    use windows_sys::Win32::{
        Foundation::POINT,
        UI::WindowsAndMessaging::{
            GetAncestor as SysGetAncestor, GetCursorPos, WindowFromPoint, GA_ROOT as SYS_GA_ROOT,
        },
    };
    let mut pt = POINT { x: 0, y: 0 };
    if GetCursorPos(&mut pt) == 0 {
        return false;
    }
    let hit = WindowFromPoint(pt);
    hit.is_null() || SysGetAncestor(hit, SYS_GA_ROOT) != root.0
}

// HTTRANSPARENT alone cannot pass clicks to WebView2's out-of-process renderer.
// Show the child only when a drag started outside the main window. No global mouse hooks.
unsafe extern "system" fn drop_proc(
    hwnd: HWND,
    msg: u32,
    wp: WPARAM,
    lp: LPARAM,
    _: usize,
    _: usize,
) -> LRESULT {
    unsafe {
        match msg {
            WM_TIMER if wp.0 == DROP_ID as usize => {
                let root = GetAncestor(hwnd, GA_ROOT);
                let visible = IsWindowVisible(root).as_bool();
                let held = crate::drops::primary_held();
                let outside_now = visible && cursor_outside_root(root);
                if !held {
                    WAS_HELD.set(false);
                    EXTERNAL_DRAG.set(false);
                    LAST_OUTSIDE.set(outside_now);
                } else if !WAS_HELD.get() {
                    WAS_HELD.set(true);
                    let fg_is_root =
                        windows_sys::Win32::UI::WindowsAndMessaging::GetForegroundWindow()
                            == root.0;
                    EXTERNAL_DRAG.set(
                        visible
                            && should_arm_external_drag(
                                outside_now,
                                LAST_OUTSIDE.get(),
                                fg_is_root,
                            ),
                    );
                }
                let mut show = IN_DRAG.get();
                if !show && visible && held && EXTERNAL_DRAG.get() {
                    let mut info = GUITHREADINFO {
                        cbSize: std::mem::size_of::<GUITHREADINFO>() as u32,
                        ..Default::default()
                    };
                    // An external OLE source need not be the foreground window.
                    let thread = GetWindowThreadProcessId(hwnd, None);
                    show = GetGUIThreadInfo(thread, &mut info).is_ok()
                        && info.hwndCapture.is_invalid();
                }
                if show != IsWindowVisible(hwnd).as_bool() {
                    if show {
                        let mut rect = RECT::default();
                        if GetClientRect(root, &mut rect).is_ok() {
                            let _ = SetWindowPos(
                                hwnd,
                                Some(HWND_TOP),
                                0,
                                0,
                                rect.right,
                                rect.bottom,
                                SWP_NOACTIVATE | SWP_SHOWWINDOW,
                            );
                        } else {
                            let _ = SetWindowPos(
                                hwnd,
                                Some(HWND_TOP),
                                0,
                                0,
                                0,
                                0,
                                SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW,
                            );
                        }
                    } else {
                        let _ = SetWindowPos(
                            hwnd,
                            Some(HWND_TOP),
                            0,
                            0,
                            0,
                            0,
                            SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_HIDEWINDOW,
                        );
                    }
                }
                return LRESULT(0);
            }
            WM_DESTROY => {
                IN_DRAG.set(false);
                WAS_HELD.set(false);
                LAST_OUTSIDE.set(false);
                EXTERNAL_DRAG.set(false);
                let _ = KillTimer(Some(hwnd), DROP_ID as usize);
                let _ = RevokeDragDrop(hwnd);
            }
            _ => {}
        }
        DefSubclassProc(hwnd, msg, wp, lp)
    }
}

// Keep the panel overlay in physical pixels across resizes and DPI changes.
pub fn align(parent: HWND) {
    unsafe {
        let Ok(child) = GetDlgItem(Some(parent), DROP_ID) else {
            return;
        };
        let mut rect = RECT::default();
        if GetClientRect(parent, &mut rect).is_ok() {
            let _ = SetWindowPos(
                child,
                Some(HWND_TOP),
                0,
                0,
                rect.right,
                rect.bottom,
                SWP_NOACTIVATE,
            );
        }
    }
}

// Tao and Wry register their default handlers on the root and the WebView children.
// Replace only the companion's registrations. Both frameworks revoke them at teardown.
unsafe fn register_island(hwnd: HWND, target: &IDropTarget) {
    unsafe {
        if RevokeDragDrop(hwnd) == Err(windows::Win32::Foundation::DRAGDROP_E_INVALIDHWND.into()) {
            return;
        }
        if let Err(error) = RegisterDragDrop(hwnd, target) {
            eprintln!("Cannot attach companion drop target: {error}");
        }
    }
}

unsafe extern "system" fn register_child(hwnd: HWND, param: LPARAM) -> windows::core::BOOL {
    // EnumChildWindows runs synchronously; the reference is valid for this call only.
    unsafe {
        register_island(hwnd, &*(param.0 as *const IDropTarget));
    }
    windows::core::BOOL(1)
}

pub fn install(app: &tauri::AppHandle) {
    let Some(Ok(hwnd)) = app.get_webview_window("island").map(|w| w.hwnd()) else {
        return;
    };
    let target: IDropTarget = PocketTarget {
        app: app.clone(),
        label: "island",
        accepted: Cell::new(false),
        vdi_drag: Cell::new(false),
    }
    .into();
    // SAFETY: setup runs on the UI thread. OLE keeps a reference per registration.
    // Like Wry, include the WebView2 renderer children even when owned by another thread.
    // The root alone misses drops on the visible artwork.
    unsafe {
        register_island(hwnd, &target);
        let _ = EnumChildWindows(
            Some(hwnd),
            Some(register_child),
            LPARAM(&target as *const _ as isize),
        );
    }
}

// The main panel attaches the overlay for pocket and VDI tabs and releases it on search tabs.
#[tauri::command]
pub fn pocket_drop_mode(
    window: tauri::WebviewWindow,
    enabled: bool,
    mode: Option<String>,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("不是主窗口".into());
    }
    let is_vdi = enabled && mode.as_deref() == Some("vdi");
    let app = window.app_handle().clone();
    window
        .run_on_main_thread(move || {
            MAIN_VDI.set(is_vdi);
            let Some(Ok(hwnd)) = app.get_webview_window("main").map(|w| w.hwnd()) else {
                return;
            };
            // SAFETY: both registration and destruction run on the owning UI thread.
            unsafe {
                match (enabled, GetDlgItem(Some(hwnd), DROP_ID)) {
                    (true, Err(_)) => attach(&app, hwnd, "main"),
                    (false, Ok(child)) => {
                        let _ = DestroyWindow(child);
                    }
                    _ => {}
                }
            }
        })
        .map_err(|err| err.to_string())
}

// Use a dedicated child so disabling the overlay restores the window cleanly.
fn attach(app: &tauri::AppHandle, hwnd: HWND, label: &'static str) {
    let target: IDropTarget = PocketTarget {
        app: app.clone(),
        label,
        accepted: Cell::new(false),
        vdi_drag: Cell::new(false),
    }
    .into();
    // SAFETY: setup runs on the parent UI thread. Windows destroys the child with its parent.
    // A nonzero alpha is necessary for the system to hit-test a layered window.
    unsafe {
        IN_DRAG.set(false);
        WAS_HELD.set(false);
        EXTERNAL_DRAG.set(false);
        LAST_OUTSIDE.set(cursor_outside_root(hwnd));
        let Ok(child) = CreateWindowExW(
            WS_EX_LAYERED | WS_EX_NOACTIVATE,
            w!("STATIC"),
            w!(""),
            WS_CHILD | WINDOW_STYLE(0x0100),
            0,
            0,
            1,
            1,
            Some(hwnd),
            Some(HMENU(DROP_ID as usize as _)),
            None,
            None,
        ) else {
            return;
        };
        if !SetWindowSubclass(child, Some(drop_proc), 1, 0).as_bool()
            || SetLayeredWindowAttributes(child, COLORREF(0), 1, LWA_ALPHA).is_err()
            || SetTimer(Some(child), DROP_ID as usize, 35, None) == 0
            || RegisterDragDrop(child, &target).is_err()
        {
            let _ = DestroyWindow(child);
            eprintln!("Pocket drop target unavailable");
            return;
        }
    }
    align(hwnd);
}

pub fn cleanup(app: &tauri::AppHandle) {
    if let Ok(mut dirs) = app.state::<Attachments>().0.lock() {
        dirs.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    // Simulate the two media of a pathless chat file, without accessing any chat history.
    unsafe fn supply(obj: &IDataObject, id: u16, index: i32, bytes: &[u8]) {
        let h = GlobalAlloc(GMEM_MOVEABLE | GMEM_ZEROINIT, bytes.len()).unwrap();
        let p = GlobalLock(h);
        std::ptr::copy_nonoverlapping(bytes.as_ptr(), p.cast(), bytes.len());
        let _ = GlobalUnlock(h);
        let fmt = FORMATETC {
            cfFormat: id,
            dwAspect: DVASPECT_CONTENT.0,
            lindex: index,
            tymed: TYMED_HGLOBAL.0 as u32,
            ..Default::default()
        };
        let medium = STGMEDIUM {
            tymed: fmt.tymed,
            u: STGMEDIUM_0 { hGlobal: h },
            ..Default::default()
        };
        obj.SetData(&fmt, &medium, true).unwrap();
    }
    // Cover both delayed streams and the padded HGLOBAL media returned by Windows.
    unsafe fn virtual_data(stream: bool) -> IDataObject {
        let obj: IDataObject = SHCreateDataObject(None, None, None).unwrap();
        let mut descriptor = vec![0u8; 4 + std::mem::size_of::<FILEDESCRIPTORW>()];
        descriptor[0] = 1;
        descriptor[4] = FD_FILESIZE.0 as u8;
        descriptor[4 + 68] = 6;
        for (i, c) in "聊天附件.yaml".encode_utf16().enumerate() {
            descriptor[76 + i * 2..78 + i * 2].copy_from_slice(&c.to_le_bytes());
        }
        supply(
            &obj,
            RegisterClipboardFormatW(CFSTR_FILEDESCRIPTORW) as u16,
            -1,
            &descriptor,
        );
        let id = custom(CFSTR_FILECONTENTS);
        if stream {
            let fmt = format(id, 0, TYMED_ISTREAM);
            let medium = STGMEDIUM {
                tymed: fmt.tymed,
                u: STGMEDIUM_0 {
                    pstm: std::mem::ManuallyDrop::new(SHCreateMemStream(Some(b"sample"))),
                },
                ..Default::default()
            };
            obj.SetData(&fmt, &medium, true).unwrap();
        } else {
            supply(&obj, id, 0, b"sample");
        }
        obj
    }
    // Explorer delivers UTF-16 paths through CF_HDROP. Exercise the native reader
    // with a real empty directory, without changing the user's clipboard or cursor.
    #[test]
    fn explorer_folder_is_an_original_not_a_temporary_attachment() {
        let root = tempfile::tempdir().unwrap();
        let folder = root.path().join("示例目录.png");
        std::fs::create_dir(&folder).unwrap();
        let mut drop_files = vec![0u8; 20];
        drop_files[0] = 20; // DROPFILES.pFiles
        drop_files[16] = 1; // DROPFILES.fWide
        for unit in folder.to_str().unwrap().encode_utf16().chain([0, 0]) {
            drop_files.extend(unit.to_le_bytes());
        }
        unsafe {
            OleInitialize(None).unwrap();
            {
                let data: IDataObject = SHCreateDataObject(None, None, None).unwrap();
                supply(&data, CF_HDROP.0, -1, &drop_files);
                let store = Attachments::default();
                let paths = read_drop(&data, &store).unwrap();
                assert_eq!(paths, [folder.clone()]);
                assert!(store.0.lock().unwrap().is_empty());
            }
            OleUninitialize();
        }
        assert!(folder.is_dir());
    }

    #[test]
    fn chat_attachment_without_disk_path() {
        unsafe {
            OleInitialize(None).unwrap();
            for stream in [false, true] {
                let data = virtual_data(stream);
                let store = Attachments::default();
                assert!(originals(&data).is_empty());
                let paths = read_drop(&data, &store).unwrap();
                assert_eq!(paths[0].file_name().unwrap(), "聊天附件.yaml");
                assert_eq!(std::fs::read(&paths[0]).unwrap(), b"sample");
                drop(store);
                assert!(!paths[0].exists());
            }
            OleUninitialize();
        }
    }

    #[test]
    fn reject_paths_and_devices() {
        for name in [
            "../bad", "..\\bad", "CON.yaml", "a:b", "a.", "Lpt1.log", "x/y",
        ] {
            assert!(!valid_name(name));
        }
    }

    #[test]
    fn external_drag_guard_ignores_internal_panel_drags() {
        // Drag starting outside main arms the overlay regardless of foreground window.
        assert!(should_arm_external_drag(true, true, false));
        assert!(should_arm_external_drag(true, true, true));
        // Ultra-fast drag from outside into main before the timer tick keeps another foreground window.
        assert!(should_arm_external_drag(false, true, false));
        // Internal VdiBrowser drags, clicks and flick-clicks inside main never arm the overlay.
        assert!(!should_arm_external_drag(false, false, true));
        assert!(!should_arm_external_drag(false, false, false));
        assert!(!should_arm_external_drag(false, true, true));
    }
}

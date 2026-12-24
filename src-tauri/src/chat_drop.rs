//! Native Windows OLE drop target supporting Desktop/Explorer paths and promised app attachments.
//! Registers directly on both `island` and `main` and all of their WebView2 child HWNDs (including
//! out-of-process `Chrome_WidgetWin_1` / `Chrome_RenderWidgetHostHWND`), avoiding `WS_CHILD`
//! `WS_EX_LAYERED` overlays which fail without a Windows 8+ compatibility manifest.
use std::{cell::Cell, ffi::OsString, os::windows::ffi::OsStringExt, path::PathBuf, sync::Mutex};
use tauri::{Emitter, Manager};
use windows::{
    core::{implement, Ref, PCWSTR},
    Win32::{
        Foundation::{HWND, LPARAM, POINTL},
        System::{
            Com::*, DataExchange::RegisterClipboardFormatW, Memory::*, Ole::*,
            SystemServices::MODIFIERKEYS_FLAGS,
        },
        UI::{Shell::*, WindowsAndMessaging::EnumChildWindows},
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
        // Do not feed a drag begun on a ring item back into our own windows.
        if crate::pocket_drag::in_progress() {
            self.accepted.set(false);
            self.effect(out);
            return Ok(());
        }
        let copy = unsafe { out.as_ref() }.is_some_and(|v| v.0 & DROPEFFECT_COPY.0 != 0);
        self.accepted.set(copy && data.as_ref().is_some());
        self.effect(out);
        if self.label == "main" {
            let depth = MAIN_DRAG_DEPTH.get();
            MAIN_DRAG_DEPTH.set(depth.saturating_add(1));
            if depth == 0 {
                let is_vdi = MAIN_MODE.get() != MainMode::Pocket;
                MAIN_DRAG_VDI.set(is_vdi);
                let event = if is_vdi { "vdi-drag" } else { "pocket-drag" };
                let _ = self.app.emit_to("main", event, true);
            }
        } else {
            let _ = self.app.emit_to(self.label, "pocket-drag", true);
        }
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
        self.accepted.set(false);
        if self.label == "main" {
            let depth = MAIN_DRAG_DEPTH.get().saturating_sub(1);
            MAIN_DRAG_DEPTH.set(depth);
            if depth == 0 {
                let event = if MAIN_DRAG_VDI.get() {
                    "vdi-drag"
                } else {
                    "pocket-drag"
                };
                let _ = self.app.emit_to("main", event, false);
            }
        } else {
            let _ = self.app.emit_to(self.label, "pocket-drag", false);
        }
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
        let is_pocket = self.label == "main" && MAIN_MODE.get() == MainMode::Pocket;
        if self.accepted.get() {
            match data
                .as_ref()
                .ok_or(UNAVAILABLE)
                .and_then(|d| read_drop(d, &self.app.state::<Attachments>()))
            {
                Ok(paths) if self.label == "main" && !is_pocket => {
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
            self.accepted.set(false);
            MAIN_DRAG_DEPTH.set(0);
            let event = if MAIN_DRAG_VDI.get() {
                "vdi-drag"
            } else {
                "pocket-drag"
            };
            let _ = self.app.emit_to("main", event, false);
            return Ok(());
        }
        self.DragLeave()
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum MainMode {
    Default,
    Pocket,
    Vdi,
}

impl MainMode {
    fn from_args(enabled: bool, mode: Option<&str>) -> Self {
        if !enabled {
            return Self::Default;
        }
        match mode {
            Some("vdi") => Self::Vdi,
            _ => Self::Pocket,
        }
    }
}

thread_local! {
    static MAIN_MODE: Cell<MainMode> = const { Cell::new(MainMode::Default) };
    static MAIN_DRAG_DEPTH: Cell<u32> = const { Cell::new(0) };
    static MAIN_DRAG_VDI: Cell<bool> = const { Cell::new(false) };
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

struct RegisterCtx<'a> {
    app: &'a tauri::AppHandle,
    label: &'static str,
}

// Tao and Wry register their default handlers on only a subset of WebView2 child windows,
// often leaving Chrome_WidgetWin_1 and Chrome_RenderWidgetHostHWND without an OLE drop target.
// Replace or attach our target across the whole HWND tree. Both frameworks revoke on teardown.
unsafe fn register_hwnd(hwnd: HWND, app: &tauri::AppHandle, label: &'static str) {
    let target: IDropTarget = PocketTarget {
        app: app.clone(),
        label,
        accepted: Cell::new(false),
    }
    .into();
    unsafe {
        if RevokeDragDrop(hwnd) == Err(windows::Win32::Foundation::DRAGDROP_E_INVALIDHWND.into()) {
            return;
        }
        if let Err(error) = RegisterDragDrop(hwnd, &target) {
            eprintln!("Cannot attach {label} drop target: {error}");
        }
    }
}

unsafe extern "system" fn register_child(hwnd: HWND, param: LPARAM) -> windows::core::BOOL {
    // EnumChildWindows runs synchronously; the context reference is valid for this call only.
    unsafe {
        let ctx = &*(param.0 as *const RegisterCtx<'_>);
        register_hwnd(hwnd, ctx.app, ctx.label);
    }
    windows::core::BOOL(1)
}

fn register_tree(app: &tauri::AppHandle, label: &'static str) {
    let Some(Ok(hwnd)) = app.get_webview_window(label).map(|w| w.hwnd()) else {
        return;
    };
    if label == "main" {
        MAIN_DRAG_DEPTH.set(0);
    }
    let ctx = RegisterCtx { app, label };
    // SAFETY: runs on the UI thread. OLE keeps a COM reference per registered HWND.
    // Include WebView2 renderer children even when owned by another thread/process;
    // the root alone misses drops on the visible webview area.
    unsafe {
        register_hwnd(hwnd, app, label);
        let _ = EnumChildWindows(
            Some(hwnd),
            Some(register_child),
            LPARAM(&ctx as *const _ as isize),
        );
    }
}

pub fn install(app: &tauri::AppHandle) {
    register_tree(app, "island");
    register_tree(app, "main");
}

// Re-attach the main panel's OLE drop target whenever the window is shown so any lazily
// created or recreated WebView2 render HWND (Chrome_RenderWidgetHostHWND) is covered.
pub fn refresh_main(app: &tauri::AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let handle = app.clone();
    let _ = window.run_on_main_thread(move || {
        register_tree(&handle, "main");
    });
}

// Switch the main panel drop routing between pocket, VDI and default modes and ensure
// every current WebView2 child HWND has our OLE drop target registered.
#[tauri::command]
pub fn pocket_drop_mode(
    window: tauri::WebviewWindow,
    enabled: bool,
    mode: Option<String>,
) -> Result<(), String> {
    if window.label() != "main" {
        return Err("不是主窗口".into());
    }
    let next = MainMode::from_args(enabled, mode.as_deref());
    let app = window.app_handle().clone();
    window
        .run_on_main_thread(move || {
            MAIN_MODE.set(next);
            if enabled {
                register_tree(&app, "main");
            }
        })
        .map_err(|err| err.to_string())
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
    fn main_mode_parses_pocket_vdi_and_default() {
        assert_eq!(MainMode::from_args(false, Some("vdi")), MainMode::Default);
        assert_eq!(MainMode::from_args(false, None), MainMode::Default);
        assert_eq!(MainMode::from_args(true, None), MainMode::Pocket);
        assert_eq!(MainMode::from_args(true, Some("pocket")), MainMode::Pocket);
        assert_eq!(MainMode::from_args(true, Some("vdi")), MainMode::Vdi);
    }
}

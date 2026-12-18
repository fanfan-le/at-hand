//! Native drag-out never stages a clipboard copy or requests deletion from the source.
use std::path::Path;
use tauri::{Manager, WebviewWindow};

#[tauri::command]
pub async fn drag_pocket_file(window: WebviewWindow, path: String) -> Result<(), String> {
    if window.label() != "island" || !window.state::<crate::pocket::Pocket>().in_ring(&path) {
        return Err("文件已移出口袋".into());
    }
    if !Path::new(&path).is_absolute() || !Path::new(&path).exists() {
        return Err("找不到原文件".into());
    }
    // OLE and AppKit must start the drag on the window thread, outside the IPC callback.
    let (tx, mut rx) = tauri::async_runtime::channel(1);
    let island = window.clone();
    window
        .run_on_main_thread(move || {
            let result = if crate::drops::primary_held()
                && island.is_visible().unwrap_or(false)
                && island.state::<crate::pocket::Pocket>().in_ring(&path)
            {
                start(&island, &path)
            } else {
                Err("请按住文件拖出".into())
            };
            let _ = tx.try_send(result);
        })
        .map_err(|e| e.to_string())?;
    rx.recv().await.ok_or("拖放已结束")?
}

#[cfg(windows)]
pub use win::in_progress;

#[cfg(windows)]
fn start(_: &WebviewWindow, path: &str) -> Result<(), String> {
    win::drag(path).map_err(|_| "无法拖出，请检查原文件".into())
}

#[cfg(windows)]
mod win {
    use std::cell::Cell;
    use windows::{
        core::{implement, BOOL, HRESULT, HSTRING},
        Win32::{
            Foundation::{DRAGDROP_S_CANCEL, DRAGDROP_S_DROP, DRAGDROP_S_USEDEFAULTCURSORS, S_OK},
            System::{
                Com::IDataObject,
                Ole::*,
                SystemServices::{MK_LBUTTON, MODIFIERKEYS_FLAGS},
            },
            UI::Shell::{BHID_DataObject, IShellItem, SHCreateItemFromParsingName},
        },
    };

    // While the source is over the pet itself, don't immediately catch its own file.
    thread_local! { static EXPORTING:Cell<bool> = const {Cell::new(false)}; }
    pub fn in_progress() -> bool {
        EXPORTING.get()
    }

    #[implement(IDropSource)]
    struct FileSource {}
    #[allow(non_snake_case)]
    impl IDropSource_Impl for FileSource_Impl {
        // Escape cancels even if the primary button was released in the same message.
        fn QueryContinueDrag(&self, escape: BOOL, keys: MODIFIERKEYS_FLAGS) -> HRESULT {
            if escape.as_bool() {
                DRAGDROP_S_CANCEL
            } else if keys.0 & MK_LBUTTON.0 == 0 {
                DRAGDROP_S_DROP
            } else {
                S_OK
            }
        }

        fn GiveFeedback(&self, _: DROPEFFECT) -> HRESULT {
            DRAGDROP_S_USEDEFAULTCURSORS
        }
    }

    // A Shell data object advertises the same native file formats as Explorer, including HDROP.
    fn shell_data(path: &str) -> windows::core::Result<IDataObject> {
        unsafe {
            let item: IShellItem = SHCreateItemFromParsingName(&HSTRING::from(path), None)?;
            item.BindToHandler(None, &BHID_DataObject)
        }
    }

    // The shell and the destination negotiate copy only. No fallback to text or simulated paste.
    pub fn drag(path: &str) -> windows::core::Result<()> {
        let data = shell_data(path)?;
        if EXPORTING.replace(true) {
            return Ok(());
        }
        let source: IDropSource = FileSource {}.into();
        let mut effect = DROPEFFECT_NONE;
        // SAFETY: both COM objects live until this synchronous OLE loop returns on the UI thread.
        let status = unsafe { DoDragDrop(&data, &source, DROPEFFECT_COPY, &mut effect) };
        EXPORTING.set(false);
        status.ok()
    }

    #[test]
    fn shell_drag_exposes_original_file_and_directory_not_clipboard_text() {
        use windows::Win32::System::Com::CoTaskMemFree;
        use windows::Win32::UI::Shell::{
            IShellItemArray, SHCreateShellItemArrayFromDataObject, SIGDN_FILESYSPATH,
        };
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("聊天附件.ini");
        std::fs::write(&file, b"fixture").unwrap();
        unsafe {
            OleInitialize(None).unwrap();
            for path in [file.as_path(), dir.path()] {
                let data = shell_data(path.to_str().unwrap()).unwrap();
                let items: IShellItemArray = SHCreateShellItemArrayFromDataObject(&data).unwrap();
                assert_eq!(items.GetCount().unwrap(), 1);
                let name = items
                    .GetItemAt(0)
                    .unwrap()
                    .GetDisplayName(SIGDN_FILESYSPATH)
                    .unwrap();
                let exported = name.to_string();
                CoTaskMemFree(Some(name.0.cast()));
                // Explorer expands 8.3 names in TEMP. Compare resolved paths to verify the original.
                assert_eq!(
                    std::fs::canonicalize(exported.unwrap()).unwrap(),
                    path.canonicalize().unwrap()
                );
            }
            OleUninitialize();
        }
        assert_eq!(std::fs::read(file).unwrap(), b"fixture");
    }
}

#[cfg(target_os = "macos")]
fn start(window: &WebviewWindow, path: &str) -> Result<(), String> {
    use std::ffi::{c_char, c_void, CString};
    extern "C" {
        fn desk_drag_file(window: *mut c_void, path: *const c_char) -> bool;
    }
    let name = CString::new(path).map_err(|_| "路径无效")?;
    let ns = window.ns_window().map_err(|e| e.to_string())?;
    // SAFETY: the view is live on the main thread and AppKit copies the URL synchronously.
    if unsafe { desk_drag_file(ns, name.as_ptr()) } {
        Ok(())
    } else {
        Err("请按住文件拖出".into())
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
fn start(_: &WebviewWindow, _: &str) -> Result<(), String> {
    Err("当前系统暂不支持拖出".into())
}

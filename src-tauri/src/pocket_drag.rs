//! Native drag-out never stages a clipboard copy or requests deletion from the source.
use std::path::Path;
use tauri::{Manager, WebviewWindow};

#[tauri::command]
pub async fn drag_pocket_files(window: WebviewWindow, paths: Vec<String>) -> Result<(), String> {
    if window.label() != "island" || !window.state::<crate::pocket::Pocket>().in_ring(&paths) {
        return Err("文件已移出口袋".into());
    }
    if !paths
        .iter()
        .map(Path::new)
        .all(|p| p.is_absolute() && p.exists())
    {
        return Err("找不到原文件".into());
    }
    // OLE and AppKit must start the drag on the window thread, outside the IPC callback.
    let (tx, mut rx) = tauri::async_runtime::channel(1);
    let island = window.clone();
    window
        .run_on_main_thread(move || {
            let result = if crate::drops::primary_held()
                && island.is_visible().unwrap_or(false)
                && island.state::<crate::pocket::Pocket>().in_ring(&paths)
            {
                start(&island, &paths)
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
fn start(_: &WebviewWindow, paths: &[String]) -> Result<(), String> {
    win::drag(paths).map_err(|_| "无法拖出，请检查原文件".into())
}

#[cfg(windows)]
mod win {
    use std::cell::Cell;
    use windows::{
        core::{implement, BOOL, HRESULT, HSTRING},
        Win32::{
            Foundation::{DRAGDROP_S_CANCEL, DRAGDROP_S_DROP, DRAGDROP_S_USEDEFAULTCURSORS, S_OK},
            System::{
                Com::{CoTaskMemFree, IDataObject},
                Ole::*,
                SystemServices::{MK_LBUTTON, MODIFIERKEYS_FLAGS},
            },
            UI::Shell::{
                BHID_DataObject, Common::ITEMIDLIST, SHCreateShellItemArrayFromIDLists,
                SHParseDisplayName,
            },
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
    fn shell_data(paths: &[String]) -> windows::core::Result<IDataObject> {
        // Absolute PIDLs allow mixed parents. Release earlier allocations even if parsing fails.
        struct Pidl(*mut ITEMIDLIST);
        impl Drop for Pidl {
            fn drop(&mut self) {
                unsafe { CoTaskMemFree(Some(self.0.cast())) }
            }
        }
        unsafe {
            let mut ids = Vec::with_capacity(paths.len());
            for path in paths {
                let mut id = std::ptr::null_mut();
                SHParseDisplayName(&HSTRING::from(path.as_str()), None, &mut id, 0, None)?;
                ids.push(Pidl(id));
            }
            let pointers: Vec<_> = ids.iter().map(|id| id.0.cast_const()).collect();
            SHCreateShellItemArrayFromIDLists(&pointers)?.BindToHandler(None, &BHID_DataObject)
        }
    }

    // The shell and the destination negotiate copy only. No fallback to text or simulated paste.
    pub fn drag(paths: &[String]) -> windows::core::Result<()> {
        let data = shell_data(paths)?;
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
        use windows::Win32::UI::Shell::{
            IShellItemArray, SHCreateShellItemArrayFromDataObject, SIGDN_FILESYSPATH,
        };
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("聊天附件.ini");
        std::fs::write(&file, b"fixture").unwrap();
        let other = tempfile::tempdir().unwrap();
        // Exercise the real Windows shell payload with off-screen files and a folder.
        let batch: Vec<_> = (0..9)
            .map(|i| dir.path().join(format!("item-{i}.txt")))
            .collect();
        for path in &batch {
            std::fs::write(path, b"fixture").unwrap();
        }
        let mut mixed: Vec<_> = batch.iter().map(|path| path.as_path()).collect();
        mixed.push(other.path());
        unsafe {
            OleInitialize(None).unwrap();
            for paths in [
                vec![file.as_path()],
                vec![dir.path()],
                vec![file.as_path(), other.path()],
                mixed,
            ] {
                let names: Vec<_> = paths
                    .iter()
                    .map(|p| p.to_str().unwrap().to_owned())
                    .collect();
                let data = shell_data(&names).unwrap();
                let items: IShellItemArray = SHCreateShellItemArrayFromDataObject(&data).unwrap();
                assert_eq!(items.GetCount().unwrap() as usize, paths.len());
                let mut actual = Vec::new();
                for i in 0..items.GetCount().unwrap() {
                    let name = items
                        .GetItemAt(i)
                        .unwrap()
                        .GetDisplayName(SIGDN_FILESYSPATH)
                        .unwrap();
                    let exported = name.to_string();
                    CoTaskMemFree(Some(name.0.cast()));
                    actual.push(std::fs::canonicalize(exported.unwrap()).unwrap());
                }
                for path in paths {
                    assert!(actual.contains(&path.canonicalize().unwrap()));
                }
            }
            OleUninitialize();
        }
        assert_eq!(std::fs::read(file).unwrap(), b"fixture");
    }
}

#[cfg(target_os = "macos")]
fn start(window: &WebviewWindow, paths: &[String]) -> Result<(), String> {
    use std::ffi::{c_char, c_void, CString};
    extern "C" {
        fn desk_drag_files(window: *mut c_void, paths: *const *const c_char, count: usize) -> bool;
    }
    let names = paths
        .iter()
        .map(|path| CString::new(path.as_str()))
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| "路径无效")?;
    let pointers: Vec<_> = names.iter().map(|name| name.as_ptr()).collect();
    let ns = window.ns_window().map_err(|e| e.to_string())?;
    // SAFETY: names and pointers stay live while AppKit builds its own URLs on the UI thread.
    if unsafe { desk_drag_files(ns, pointers.as_ptr(), pointers.len()) } {
        Ok(())
    } else {
        Err("请按住文件拖出".into())
    }
}

#[cfg(not(any(windows, target_os = "macos")))]
fn start(_: &WebviewWindow, _: &[String]) -> Result<(), String> {
    Err("当前系统暂不支持拖出".into())
}

use crate::commands::AppState;
use serde::Serialize;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use tauri::{Manager, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

// Only the main window can browse folders chosen through the native picker.
#[derive(Default)]
pub struct Picks {
    source: Mutex<Option<PathBuf>>,
    target: Mutex<Option<PathBuf>>,
}

impl Picks {
    fn slot(&self, target: bool) -> &Mutex<Option<PathBuf>> {
        if target {
            &self.target
        } else {
            &self.source
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    path: String,
    folder: bool,
    size: u64,
    modified_at: i64,
}

/// Remember the picker result independently of the draft sent by the frontend.
#[tauri::command]
pub async fn pick_vdi_folder(
    window: WebviewWindow,
    target: bool,
) -> Result<Option<PathBuf>, String> {
    if window.label() != "main" {
        return Err("仅主窗口可选择目录".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let title = if target {
            "选择 IT 授权的 VDI 导入目录"
        } else {
            "选择本机文件夹"
        };
        let Some(folder) = window
            .dialog()
            .file()
            // The topmost launcher must own the modal chooser so it cannot obscure it.
            .set_parent(&window)
            .set_title(title)
            .blocking_pick_folder()
        else {
            return Ok(None);
        };
        let path = folder.into_path().map_err(|e| e.to_string())?;
        *window
            .state::<Picks>()
            .slot(target)
            .lock()
            .map_err(|e| e.to_string())? = Some(path.clone());
        Ok(Some(path))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// List names on demand, never read file contents or recurse into an entire share.
#[tauri::command]
pub async fn list_vdi_folder(
    window: WebviewWindow,
    target: bool,
    root: PathBuf,
    path: PathBuf,
) -> Result<Vec<Entry>, String> {
    if window.label() != "main" || !root.is_absolute() || (target && path != root) {
        return Err("不支持浏览此目录".into());
    }
    let picked = window
        .state::<Picks>()
        .slot(target)
        .lock()
        .map_err(|e| e.to_string())?
        .as_ref()
        == Some(&root);
    if !picked {
        if !target {
            return Err("请重新选择本机目录".into());
        }
        let settings = window
            .state::<AppState>()
            .db
            .lock()
            .map_err(|e| e.to_string())?
            .get_settings();
        if Path::new(&settings.vdi_drop_dir) != root
            && !settings
                .vdi_recent_dirs
                .iter()
                .any(|dir| Path::new(dir) == root)
        {
            return Err("请重新选择导入目录".into());
        }
    }
    tauri::async_runtime::spawn_blocking(move || entries(&root, &path, target))
        .await
        .map_err(|e| e.to_string())?
}

// Reject parent traversal and links, including junctions resolving outside the chosen root.
fn entries(root: &Path, path: &Path, newest_first: bool) -> Result<Vec<Entry>, String> {
    let outside = "请在所选文件夹内浏览";
    let unavailable = |e| format!("无法读取目录，请检查权限或连接：{e}");
    let suffix = path.strip_prefix(root).map_err(|_| outside)?;
    if suffix
        .components()
        .any(|c| !matches!(c, Component::Normal(_)))
    {
        return Err(outside.into());
    }
    // Skip canonicalize when reading the chosen root itself so VDI/network virtual drives work reliably.
    if path != root
        && !path
            .canonicalize()
            .map_err(unavailable)?
            .starts_with(root.canonicalize().map_err(unavailable)?)
    {
        return Err(outside.into());
    }
    let mut rows = Vec::new();
    for item in std::fs::read_dir(path).map_err(unavailable)? {
        let item = item.map_err(unavailable)?;
        if item.file_name().to_string_lossy().starts_with('.') {
            continue;
        }
        let Ok(kind) = item.file_type() else { continue };
        let (is_dir, meta) = if kind.is_dir() {
            (true, item.metadata().ok())
        } else if kind.is_file() {
            (false, item.metadata().ok())
        } else if let Ok(meta) = std::fs::metadata(item.path()) {
            // Cloud-synced / VDI reparse-point files may report symlink file_type on Windows.
            if meta.is_dir() {
                (true, Some(meta))
            } else if meta.is_file() {
                (false, Some(meta))
            } else {
                continue;
            }
        } else {
            continue;
        };
        let size = if is_dir {
            0
        } else {
            meta.as_ref().map(|m| m.len()).unwrap_or(0)
        };
        let modified_at = meta
            .as_ref()
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_secs() as i64)
            .unwrap_or(0);
        if let Ok(path) = item.path().into_os_string().into_string() {
            rows.push(Entry {
                path,
                folder: is_dir,
                size,
                modified_at,
            });
        }
    }
    if newest_first {
        rows.sort_by_cached_key(|e| (std::cmp::Reverse(e.modified_at), !e.folder, e.path.to_lowercase()));
    } else {
        rows.sort_by_cached_key(|e| (!e.folder, e.path.to_lowercase()));
    }
    Ok(rows)
}

#[test]
fn lists_one_level_of_the_selected_folder_only() {
    let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
    let child = root.join("文件夹");
    std::fs::create_dir_all(&child).unwrap();
    for file in [
        root.join("a.txt"),
        child.join("b.txt"),
        root.join(".hidden"),
    ] {
        std::fs::write(file, "ok").unwrap();
    }
    let rows = entries(&root, &root, false).unwrap();
    assert_eq!(rows.len(), 2);
    assert!(rows[0].folder && rows[1].path.ends_with("a.txt"));
    assert_eq!(rows[1].size, 2);
    assert!(rows[1].modified_at > 0);
    let target_rows = entries(&root, &root, true).unwrap();
    assert_eq!(target_rows.len(), 2);
    assert_eq!(entries(&root, &child, false).unwrap().len(), 1);
    assert!(entries(&root, &root.join(".."), false).is_err());
    assert!(entries(&child, &root, false).is_err());
    std::fs::remove_dir_all(root).unwrap();
}

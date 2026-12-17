use crate::db::{default_watch_dirs, Database, RecordScope};
use crate::indexer::IndexerState;
use crate::models::{AppSettings, IndexStats, QuickItem, SearchResponse};
use chrono::Local;
use std::path::Path;
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;
use tauri::{AppHandle, State};

pub struct AppState {
    pub db: Arc<Mutex<Database>>,
    pub indexer: IndexerState,
    pub clipboard_enabled: Arc<AtomicBool>,
}

#[tauri::command]
pub async fn search_all(
    state: State<'_, AppState>,
    query: String,
    scope: String,
    kind: Option<String>,
    extensions: Option<Vec<String>>,
) -> Result<SearchResponse, String> {
    let start = Instant::now();
    let database = state.db.clone();
    let clipboard_enabled = state.clipboard_enabled.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let db = database.lock().map_err(|e| e.to_string())?;
        let quick_items = if scope == "all" || scope == "quick" {
            db.search_quick_items(&query, kind.as_deref())
                .map_err(|e| e.to_string())?
        } else {
            Vec::new()
        };

        let files = if scope == "all" || scope == "files" {
            db.search_files(&query, extensions.as_deref().unwrap_or_default(), 30)
                .map_err(|e| e.to_string())?
        } else {
            Vec::new()
        };

        let clipboard = if clipboard_enabled.load(Ordering::Relaxed)
            && (scope == "all" || scope == "clipboard")
        {
            db.search_clipboard(&query, 30, scope == "all")
                .map_err(|e| e.to_string())?
        } else {
            Vec::new()
        };

        Ok(SearchResponse {
            quick_items,
            files,
            clipboard,
            elapsed_ms: start.elapsed().as_millis() as u64,
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn upsert_quick_item(state: State<'_, AppState>, item: QuickItem) -> Result<QuickItem, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.upsert_quick_item(&item).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_quick_item(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.delete_quick_item(&id).map_err(|e| e.to_string())
}

// Restrict bulk deletion to the launcher's confirmed list, not the island or a pin.
#[tauri::command]
pub fn delete_records(
    window: tauri::WebviewWindow,
    state: State<'_, AppState>,
    scope: RecordScope,
    ids: Vec<String>,
) -> Result<usize, String> {
    if window.label() != "main" {
        return Err("请从手边面板删除记录".into());
    }
    let mut db = state.db.lock().map_err(|e| e.to_string())?;
    db.delete_records(scope, &ids).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn record_quick_use(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.record_quick_use(&id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn export_quick_items(state: State<'_, AppState>) -> Result<String, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let items = db.list_all_quick_items().map_err(|e| e.to_string())?;
    serde_json::to_string_pretty(&items).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn import_quick_items(state: State<'_, AppState>, json_str: String) -> Result<usize, String> {
    let items: Vec<QuickItem> =
        serde_json::from_str(&json_str).map_err(|e| format!("JSON 格式无效: {}", e))?;
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let mut count = 0usize;
    for item in items {
        db.upsert_quick_item(&item).map_err(|e| e.to_string())?;
        count += 1;
    }
    Ok(count)
}

#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> Result<AppSettings, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    Ok(db.get_settings())
}

#[tauri::command]
pub async fn save_settings(
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<(), String> {
    // Check only a changed destination. A disconnected share must not block unrelated preferences.
    let current = state
        .db
        .lock()
        .map_err(|e| e.to_string())?
        .get_settings()
        .vdi_drop_dir;
    if !settings.vdi_drop_dir.is_empty() && settings.vdi_drop_dir != current {
        let path = settings.vdi_drop_dir.clone();
        let available = tauri::async_runtime::spawn_blocking(move || {
            let dir = Path::new(&path);
            dir.is_absolute() && dir.is_dir()
        })
        .await
        .map_err(|e| e.to_string())?;
        if !available {
            return Err("导入目录不可用，请检查挂载或重新选择。原目录已保留。".into());
        }
    }
    let needs_reindex = {
        let db = state.db.lock().map_err(|e| e.to_string())?;
        let old = db.get_settings();
        db.save_settings(&settings).map_err(|e| e.to_string())?;
        state
            .clipboard_enabled
            .store(settings.enable_clipboard, Ordering::Relaxed);
        old.watched_dirs != settings.watched_dirs || old.enable_ocr != settings.enable_ocr
    };
    if needs_reindex {
        state.indexer.spawn_reindex(state.db.clone());
    }
    Ok(())
}

#[tauri::command]
pub fn trigger_reindex(state: State<'_, AppState>) -> Result<(), String> {
    state.indexer.spawn_reindex(state.db.clone());
    Ok(())
}

#[tauri::command]
pub fn get_stats(state: State<'_, AppState>) -> Result<IndexStats, String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    let (total_files, total_quick_items, total_clipboard) = db.counts();
    let ts = state.indexer.last_indexed_at.load(Ordering::Relaxed);
    Ok(IndexStats {
        file_extensions: db.file_extensions().map_err(|e| e.to_string())?,
        total_files,
        total_quick_items,
        total_clipboard,
        indexing: state.indexer.indexing.load(Ordering::Relaxed),
        last_indexed_at: if ts > 0 { Some(ts) } else { None },
        db_path: db.path.to_string_lossy().to_string(),
    })
}

#[tauri::command]
pub fn get_default_watch_dirs() -> Vec<String> {
    default_watch_dirs()
}

#[tauri::command]
pub fn copy_text(text: String) -> Result<(), String> {
    let mut cb = arboard::Clipboard::new().map_err(|e| e.to_string())?;
    cb.set_text(text).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn open_path(target: String) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(&target)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "windows")]
    {
        Command::new("cmd")
            .args(["/C", "start", "", &target])
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "linux")]
    {
        Command::new("xdg-open")
            .arg(&target)
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
pub fn reveal_in_folder(path: String) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .args(["-R", &path])
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "windows")]
    {
        Command::new("explorer")
            .arg(format!("/select,{}", path))
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "linux")]
    {
        if let Some(parent) = Path::new(&path).parent() {
            Command::new("xdg-open")
                .arg(parent)
                .spawn()
                .map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

// Recheck the persisted destination for each send, including individual ZIP retries.
fn confirmed_inbox(state: &AppState, expected_dir: &str) -> Result<String, String> {
    let target = state
        .db
        .lock()
        .map_err(|e| e.to_string())?
        .get_settings()
        .vdi_drop_dir;
    if target.trim().is_empty() || target != expected_dir {
        return Err("导入目录已变更，请重新核对目录".into());
    }
    Ok(target)
}

// Run compression and network I/O off the UI thread so the other tabs remain usable.
#[tauri::command]
pub async fn deliver_vdi_archive(
    window: tauri::WebviewWindow,
    state: State<'_, AppState>,
    paths: Vec<String>,
    expected_dir: String,
    extract: bool,
) -> Result<String, String> {
    if window.label() != "main" {
        return Err("请从主面板确认投递".into());
    }
    let target = confirmed_inbox(&state, &expected_dir)?;
    tauri::async_runtime::spawn_blocking(move || {
        crate::archive::deliver(&paths, Path::new(&target), extract)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Compliant one-way file delivery to an IT-approved VDI import folder (no policy bypass).
#[tauri::command]
pub async fn deliver_to_vdi_dir(
    state: State<'_, AppState>,
    source_path: String,
    expected_dir: String,
) -> Result<String, String> {
    let target = confirmed_inbox(&state, &expected_dir)?;
    tauri::async_runtime::spawn_blocking(move || {
        copy_to_inbox(Path::new(&source_path), Path::new(&target))
    })
    .await
    .map_err(|e| e.to_string())?
}

fn copy_to_inbox(src: &Path, root: &Path) -> Result<String, String> {
    if !src.is_file() {
        return Err("请选择可读取的本地文件".into());
    }
    if !root.is_dir() {
        return Err("导入目录不可用，请检查连接或重新选择".into());
    }
    let mut input = std::fs::File::open(src).map_err(|e| format!("无法打开文件：{e}"))?;
    let name = src.file_name().ok_or("文件名无效")?;
    let stem = src.file_stem().unwrap_or(name).to_string_lossy();
    let ext = src
        .extension()
        .map(|s| format!(".{}", s.to_string_lossy()))
        .unwrap_or_default();
    let stamp = Local::now().format("%H%M%S");
    for n in 0..1000 {
        let dst = if n == 0 {
            root.join(name)
        } else {
            root.join(format!("{stem}_{stamp}_{n}{ext}"))
        };
        // Reserve a new file atomically, including when two sends land in the same second.
        let mut out = match std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&dst)
        {
            Ok(file) => file,
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(format!("无法写入导入目录：{e}")),
        };
        if let Err(e) = std::io::copy(&mut input, &mut out) {
            drop(out);
            let _ = std::fs::remove_file(&dst);
            return Err(format!("投递失败：{e}"));
        }
        return Ok(dst.to_string_lossy().into_owned());
    }
    Err("同名文件过多，请更改源文件名".into())
}

#[test]
fn vdi_never_overwrites_or_creates_missing_inbox() {
    let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
    std::fs::create_dir(&dir).unwrap();
    let src = dir.join("报告.txt");
    std::fs::write(&src, "原文").unwrap();
    assert!(copy_to_inbox(&src, &dir.join("offline")).is_err());
    assert!(copy_to_inbox(&dir, &dir).is_err());
    let a = copy_to_inbox(&src, &dir).unwrap();
    let b = copy_to_inbox(&src, &dir).unwrap();
    assert_ne!(a, b);
    assert_eq!(std::fs::read_to_string(a).unwrap(), "原文");
    assert_eq!(std::fs::read_to_string(src).unwrap(), "原文");
    std::fs::remove_dir_all(dir).unwrap();
}

#[tauri::command]
pub fn delete_clipboard_entry(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.delete_clipboard(&id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn toggle_pin_clipboard(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.toggle_pin_clipboard(&id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn clear_clipboard_history(state: State<'_, AppState>) -> Result<(), String> {
    let db = state.db.lock().map_err(|e| e.to_string())?;
    db.clear_unpinned_clipboard().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn hide_main_window(app: AppHandle) {
    crate::collapse(&app);
}

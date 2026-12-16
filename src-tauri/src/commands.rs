use crate::db::{default_watch_dirs, Database};
use crate::indexer::IndexerState;
use crate::models::{AppSettings, IndexStats, QuickItem, SearchResponse};
use chrono::Local;
use std::path::Path;
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;
use tauri::{AppHandle, Manager, State};

pub struct AppState {
    pub db: Arc<Mutex<Database>>,
    pub indexer: IndexerState,
    pub clipboard_enabled: Arc<AtomicBool>,
}

#[tauri::command]
pub fn search_all(
    state: State<'_, AppState>,
    query: String,
    scope: String,
    role: Option<String>,
) -> Result<SearchResponse, String> {
    let start = Instant::now();
    let db = state.db.lock().map_err(|e| e.to_string())?;

    let quick_items = if scope == "all" || scope == "quick" {
        db.search_quick_items(&query, role.as_deref())
            .map_err(|e| e.to_string())?
    } else {
        Vec::new()
    };

    let files = if scope == "all" || scope == "files" {
        db.search_files(&query, 30).map_err(|e| e.to_string())?
    } else {
        Vec::new()
    };

    let clipboard = if scope == "all" || scope == "clipboard" {
        db.search_clipboard(&query, 30).map_err(|e| e.to_string())?
    } else {
        Vec::new()
    };

    Ok(SearchResponse {
        quick_items,
        files,
        clipboard,
        elapsed_ms: start.elapsed().as_millis() as u64,
    })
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
pub fn save_settings(state: State<'_, AppState>, settings: AppSettings) -> Result<(), String> {
    state
        .clipboard_enabled
        .store(settings.enable_clipboard, Ordering::Relaxed);
    {
        let db = state.db.lock().map_err(|e| e.to_string())?;
        db.save_settings(&settings).map_err(|e| e.to_string())?;
    }
    state.indexer.spawn_reindex(state.db.clone());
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

/// Compliant one-way file delivery to an IT-approved VDI import folder (no policy bypass).
#[tauri::command]
pub fn deliver_to_vdi_dir(
    state: State<'_, AppState>,
    source_path: String,
) -> Result<String, String> {
    let target_dir = {
        let db = state.db.lock().map_err(|e| e.to_string())?;
        db.get_settings().vdi_drop_dir
    };
    if target_dir.trim().is_empty() {
        return Err("请先在「设置」中配置合规的 VDI 单向导入目录".into());
    }
    let src = Path::new(&source_path);
    if !src.exists() {
        return Err("源文件不存在".into());
    }
    let dst_root = Path::new(&target_dir);
    std::fs::create_dir_all(dst_root).map_err(|e| format!("无法访问目标目录: {}", e))?;

    let file_name = src
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or_else(|| "文件名无效".to_string())?;

    let mut dst = dst_root.join(file_name);
    if dst.exists() {
        let stem = src
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("file");
        let ext = src.extension().and_then(|s| s.to_str()).unwrap_or("");
        let stamp = Local::now().format("%H%M%S");
        let renamed = if ext.is_empty() {
            format!("{}_{}", stem, stamp)
        } else {
            format!("{}_{}.{}", stem, stamp, ext)
        };
        dst = dst_root.join(renamed);
    }

    std::fs::copy(src, &dst).map_err(|e| format!("投递复制失败: {}", e))?;
    Ok(dst.to_string_lossy().to_string())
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
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.hide();
    }
}

use crate::db::{default_watch_dirs, Database, RecordScope};
use crate::indexer::IndexerState;
use crate::models::{AppSettings, DiscoveredDir, IndexStats, QuickItem, SearchResponse};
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

fn expand_dir_pattern(base: &Path, segments: &[&str]) -> Vec<std::path::PathBuf> {
    let mut current = vec![base.to_path_buf()];
    for &seg in segments {
        let mut next = Vec::new();
        for dir in current {
            if !dir.is_dir() {
                continue;
            }
            if seg == "*" {
                if let Ok(entries) = std::fs::read_dir(&dir) {
                    for entry in entries.flatten().take(32) {
                        let p = entry.path();
                        let hidden = p
                            .file_name()
                            .and_then(|n| n.to_str())
                            .is_some_and(|n| n.starts_with('.'));
                        if !hidden && p.is_dir() {
                            next.push(p);
                        }
                    }
                }
            } else {
                let candidate = dir.join(seg);
                if candidate.is_dir() {
                    next.push(candidate);
                }
            }
        }
        current = next;
        if current.is_empty() {
            break;
        }
    }
    current
}

fn normalize_dir_key(p: &str) -> String {
    let replaced = p.replace('\\', "/");
    let trimmed = replaced.trim_end_matches('/');
    if trimmed.is_empty() {
        "/".into()
    } else {
        trimmed.to_lowercase()
    }
}

/// Auto-discover common local chat / office file directories (WeChat, WeCom, DingTalk, Feishu, etc.).
#[tauri::command]
pub fn discover_chat_dirs(state: State<'_, AppState>) -> Vec<DiscoveredDir> {
    let watched: std::collections::HashSet<String> = state
        .db
        .lock()
        .map(|db| {
            db.get_settings()
                .watched_dirs
                .into_iter()
                .map(|d| normalize_dir_key(&d))
                .collect()
        })
        .unwrap_or_default();

    let mut out = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let mut push = |app: &str, label: &str, path: std::path::PathBuf| {
        if !path.is_dir() {
            return;
        }
        let s = path.to_string_lossy().to_string();
        let key = normalize_dir_key(&s);
        if seen.insert(key.clone()) {
            out.push(DiscoveredDir {
                app: app.to_string(),
                label: label.to_string(),
                path: s,
                watched: watched.contains(&key),
            });
        }
    };

    let home = dirs::home_dir();
    let docs = dirs::document_dir();

    #[cfg(target_os = "macos")]
    if let Some(ref h) = home {
        for p in expand_dir_pattern(
            h,
            &[
                "Library",
                "Containers",
                "com.tencent.xinWeChat",
                "Data",
                "Documents",
                "xwechat_files",
                "*",
                "msg",
                "file",
            ],
        ) {
            push("微信", "微信接收文件（新版）", p);
        }
        for p in expand_dir_pattern(
            h,
            &[
                "Library",
                "Containers",
                "com.tencent.xinWeChat",
                "Data",
                "Library",
                "Application Support",
                "com.tencent.xinWeChat",
                "*",
                "*",
                "Message",
                "MessageTemp",
            ],
        ) {
            push("微信", "微信聊天文件", p);
        }
        for p in expand_dir_pattern(
            h,
            &[
                "Library",
                "Containers",
                "com.tencent.WeWorkMac",
                "Data",
                "Documents",
                "Profiles",
                "*",
                "Caches",
                "Files",
            ],
        ) {
            push("企业微信", "企业微信接收文件", p);
        }
        for p in expand_dir_pattern(h, &["Documents", "WXWork"]) {
            push("企业微信", "企业微信文档目录", p);
        }
        for p in expand_dir_pattern(
            h,
            &["Library", "Containers", "com.alibaba.DingTalkMac", "Data", "Documents"],
        ) {
            push("钉钉", "钉钉文档与文件", p);
        }
        for p in expand_dir_pattern(h, &["Documents", "DingTalk"]) {
            push("钉钉", "钉钉文件目录", p);
        }
        for p in expand_dir_pattern(h, &["Library", "Application Support", "LarkShell", "files"]) {
            push("飞书", "飞书接收文件", p);
        }
        for p in expand_dir_pattern(h, &["Downloads", "Feishu"]) {
            push("飞书", "飞书下载目录", p);
        }
        for p in expand_dir_pattern(h, &["Documents", "Lark"]) {
            push("飞书", "飞书文档目录", p);
        }
    }

    #[cfg(windows)]
    if let Some(ref d) = docs {
        for p in expand_dir_pattern(d, &["WeChat Files", "*", "FileStorage", "File"]) {
            push("微信", "微信接收文件", p);
        }
        for p in expand_dir_pattern(d, &["xwechat_files", "*", "msg", "file"]) {
            push("微信", "微信接收文件（新版）", p);
        }
        for p in expand_dir_pattern(d, &["WXWork", "*", "Cache", "File"]) {
            push("企业微信", "企业微信接收文件", p);
        }
        for p in expand_dir_pattern(d, &["DingTalk"]) {
            push("钉钉", "钉钉接收文件", p);
        }
        for p in expand_dir_pattern(d, &["Feishu"]) {
            push("飞书", "飞书接收文件", p);
        }
        for p in expand_dir_pattern(d, &["Lark"]) {
            push("飞书", "飞书接收文件", p);
        }
        for p in expand_dir_pattern(d, &["Tencent Files", "*", "FileRecv"]) {
            push("QQ", "QQ 接收文件", p);
        }
    }

    if let Some(desktop) = dirs::desktop_dir() {
        push("常用", "桌面", desktop);
    }
    if let Some(download) = dirs::download_dir() {
        push("常用", "下载目录", download);
    }
    if let Some(d) = docs {
        push("常用", "文档目录", d);
    } else if let Some(h) = home {
        let fallback_docs = h.join("Documents");
        if fallback_docs.is_dir() {
            push("常用", "文档目录", fallback_docs);
        }
    }

    out
}

#[tauri::command]
pub fn copy_text(app: AppHandle, text: String) -> Result<(), String> {
    crate::clipboard_write::text(&app, &text)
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

// Pocket entries are references. Recheck the current type instead of trusting a stale drop snapshot.
fn location_command(path: &Path, enter_directory: bool) -> Result<Command, String> {
    if !path.is_absolute() {
        return Err("需要完整的本地路径".into());
    }
    let enter = enter_directory
        && path
            .metadata()
            .map_err(|_| "路径已失效或无权访问".to_string())?
            .is_dir();

    #[cfg(target_os = "macos")]
    let mut command = Command::new("open");
    #[cfg(target_os = "windows")]
    let mut command = Command::new("explorer.exe");
    #[cfg(any(target_os = "windows", target_os = "macos"))]
    {
        if !enter {
            #[cfg(target_os = "macos")]
            command.arg("-R");
            #[cfg(target_os = "windows")]
            command.arg("/select,");
        }
        // Pass the path as its own argument so spaces and shell punctuation stay literal.
        command.arg(path);
    }
    #[cfg(target_os = "linux")]
    let mut command = Command::new("xdg-open");
    #[cfg(target_os = "linux")]
    command.arg(if enter {
        path
    } else {
        path.parent().unwrap_or(path)
    });
    Ok(command)
}

// Resolving a network share can block. Keep the companion responsive while the OS locates it.
#[tauri::command]
pub async fn reveal_in_folder(path: String, enter_directory: Option<bool>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        location_command(Path::new(&path), enter_directory.unwrap_or(false))?
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("打开文件夹失败：{e}"))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[test]
fn pocket_enters_directories_and_only_reveals_files() {
    let temp = tempfile::tempdir().unwrap();
    let dir = temp.path().join("项目 A & B, 备份");
    std::fs::create_dir(&dir).unwrap();
    let file = dir.join("说明 & 清单.txt");
    assert!(location_command(&file, true).is_err());
    assert!(location_command(Path::new("relative.txt"), true).is_err());
    std::fs::write(&file, "test").unwrap();
    let args = |path: &Path, enter| {
        location_command(path, enter)
            .unwrap()
            .get_args()
            .map(|arg| arg.to_os_string())
            .collect::<Vec<_>>()
    };
    assert_eq!(args(&dir, true), [dir.as_os_str()]);
    assert_eq!(args(&file, true), args(&file, false));
    #[cfg(target_os = "windows")]
    assert_eq!(
        args(&file, true),
        [std::ffi::OsStr::new("/select,"), file.as_os_str()]
    );
    #[cfg(target_os = "macos")]
    assert_eq!(
        args(&file, true),
        [std::ffi::OsStr::new("-R"), file.as_os_str()]
    );
    #[cfg(target_os = "linux")]
    assert_eq!(args(&file, true), [dir.as_os_str()]);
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

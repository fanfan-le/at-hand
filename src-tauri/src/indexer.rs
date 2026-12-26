use crate::db::Database;
use crate::extractor::{extract_file_content, is_supported_ext};
use chrono::Utc;
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::UNIX_EPOCH;
use walkdir::WalkDir;

const MAX_INDEXED_FILES: usize = 3000;
const MAX_FILE_BYTES: u64 = 25 * 1024 * 1024; // 25 MB safety limit

#[derive(Clone)]
pub struct IndexerState {
    pub indexing: Arc<AtomicBool>,
    pub last_indexed_at: Arc<AtomicI64>,
}

impl IndexerState {
    pub fn new() -> Self {
        Self {
            indexing: Arc::new(AtomicBool::new(false)),
            last_indexed_at: Arc::new(AtomicI64::new(0)),
        }
    }

    /// Trigger a lightweight incremental reindex if enough time has passed since the last run.
    pub fn maybe_refresh(&self, db: Arc<Mutex<Database>>, min_age_secs: i64) {
        if self.indexing.load(Ordering::Acquire) {
            return;
        }
        let last = self.last_indexed_at.load(Ordering::Acquire);
        if last > 0 && Utc::now().timestamp() - last < min_age_secs {
            return;
        }
        self.spawn_reindex(db);
    }

    /// Periodically check watched directories in the background so newly saved files appear automatically.
    pub fn spawn_periodic(&self, db: Arc<Mutex<Database>>, interval_secs: u64) {
        let indexer = self.clone();
        std::thread::spawn(move || {
            let interval = interval_secs.max(30);
            loop {
                std::thread::sleep(std::time::Duration::from_secs(interval));
                indexer.maybe_refresh(db.clone(), interval as i64 - 5);
            }
        });
    }

    pub fn spawn_reindex(&self, db: Arc<Mutex<Database>>) {
        if self
            .indexing
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_err()
        {
            return;
        }
        let indexing_flag = self.indexing.clone();
        let last_ts = self.last_indexed_at.clone();

        std::thread::spawn(move || {
            let settings = match db.lock() {
                Ok(guard) => guard.get_settings(),
                Err(_) => {
                    indexing_flag.store(false, Ordering::SeqCst);
                    return;
                }
            };

            let mut visited = 0usize;
            for dir_str in &settings.watched_dirs {
                let root = Path::new(dir_str);
                if !root.exists() {
                    continue;
                }
                let walker = WalkDir::new(root)
                    .max_depth(6)
                    .follow_links(false)
                    .into_iter()
                    .filter_entry(|e| !should_skip_entry(e.path()));

                for entry in walker.flatten() {
                    if visited >= MAX_INDEXED_FILES {
                        break;
                    }
                    if !entry.file_type().is_file() {
                        continue;
                    }
                    let path = entry.path();
                    let ext = path
                        .extension()
                        .and_then(|s| s.to_str())
                        .map(|s| s.to_lowercase())
                        .unwrap_or_default();
                    if !is_supported_ext(&ext) {
                        continue;
                    }
                    let Ok(meta) = entry.metadata() else {
                        continue;
                    };
                    let size = meta.len();
                    if size == 0 || size > MAX_FILE_BYTES {
                        continue;
                    }
                    let modified_at = meta
                        .modified()
                        .ok()
                        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                        .map(|d| d.as_secs() as i64)
                        .unwrap_or(0);
                    let path_str = path.to_string_lossy().to_string();
                    let file_name = path
                        .file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or("unknown")
                        .to_string();

                    visited += 1;

                    // Incremental skip if mtime unchanged
                    let already_fresh = db
                        .lock()
                        .ok()
                        .and_then(|g| g.get_file_mtime(&path_str))
                        .map(|prev| prev == modified_at)
                        .unwrap_or(false);
                    if already_fresh {
                        continue;
                    }

                    let (content, ocr_used) =
                        extract_file_content(path, &ext, settings.enable_ocr);

                    if let Ok(guard) = db.lock() {
                        let _ = guard.upsert_indexed_file(
                            &path_str,
                            &file_name,
                            &ext,
                            size,
                            modified_at,
                            &content,
                            ocr_used,
                        );
                    }
                }
            }

            if let Ok(guard) = db.lock() {
                let _ = guard.prune_missing_files();
            }

            last_ts.store(Utc::now().timestamp(), Ordering::SeqCst);
            indexing_flag.store(false, Ordering::SeqCst);
        });
    }
}

fn should_skip_entry(path: &Path) -> bool {
    let Some(name) = path.file_name().and_then(|s| s.to_str()) else {
        return false;
    };
    if name.starts_with('.') || name.starts_with("~$") {
        return true;
    }
    matches!(
        name,
        "node_modules"
            | "target"
            | "dist"
            | "build"
            | "__pycache__"
            | ".git"
            | "Library"
            | "AppData"
            | "$RECYCLE.BIN"
            | "System Volume Information"
    )
}

use serde::Serialize;
use std::{collections::HashSet, path::PathBuf, sync::Mutex};
use tauri::{Emitter, Manager, State, Window};

// Queue drops until the main webview has mounted its listener, including cold starts.
#[derive(Default)]
pub struct Pending(Mutex<Vec<PathBuf>>);

pub fn receive(window: &Window, paths: &[PathBuf]) {
    window
        .state::<Pending>()
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .extend_from_slice(paths);
    if window.label() == "island" {
        crate::open_launcher(window.app_handle().clone());
    }
    let _ = window.emit("flashfind:drop-ready", ());
}

#[derive(Serialize)]
pub struct DropBatch {
    paths: Vec<String>,
    skipped: usize,
}

fn collect(paths: Vec<PathBuf>) -> DropBatch {
    let mut batch = DropBatch {
        paths: Vec::new(),
        skipped: 0,
    };
    let mut seen = HashSet::new();
    for path in paths {
        if !seen.insert(path.clone()) {
            continue;
        }
        if let Some(file) = path.to_str().filter(|_| path.is_file()) {
            batch.paths.push(file.to_owned());
        } else {
            batch.skipped += 1;
        }
    }
    batch
}

#[tauri::command]
pub async fn take_dropped_files(
    window: Window,
    state: State<'_, Pending>,
) -> Result<DropBatch, String> {
    if window.label() != "main" {
        return Err("仅主窗口可接收文件".into());
    }
    let paths = std::mem::take(&mut *state.0.lock().map_err(|e| e.to_string())?);
    tauri::async_runtime::spawn_blocking(move || collect(paths))
        .await
        .map_err(|e| e.to_string())
}

#[test]
fn drop_preserves_order_and_distinct_paths_without_recursing() {
    let root = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
    let sub = root.join("另一目录");
    std::fs::create_dir_all(&sub).unwrap();
    let a = root.join("报告.txt");
    let b = sub.join("报告.txt");
    for file in [&a, &b] {
        std::fs::write(file, "sample").unwrap();
    }
    let batch = collect(vec![
        b.clone(),
        sub,
        a.clone(),
        b.clone(),
        root.join("missing"),
    ]);
    assert_eq!(batch.skipped, 2);
    assert_eq!(batch.paths, [b.to_str().unwrap(), a.to_str().unwrap()]);
    std::fs::remove_dir_all(root).unwrap();
}

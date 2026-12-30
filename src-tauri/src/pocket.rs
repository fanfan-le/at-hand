//! Session-only path references. Neither webview needs to be awake to accept a native drop.
use crate::drops::{collect_pocket, DropBatch};
use serde::{Deserialize, Serialize};
use std::{path::PathBuf, sync::Mutex};
use tauri::{AppHandle, Emitter, Manager, Window};

const MAX_POCKET_ITEMS: usize = 50;

#[derive(Default)]
pub struct Pocket(Mutex<Snapshot>);

impl Pocket {
    #[cfg(target_os = "macos")]
    pub fn is_empty(&self) -> bool {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).paths.is_empty()
    }

    // Validate the entire request against a single snapshot, including after the UI handoff.
    pub fn in_ring(&self, paths: &[String]) -> bool {
        if paths.is_empty() || paths.len() > MAX_POCKET_ITEMS {
            return false;
        }
        let bag = self.0.lock().unwrap_or_else(|e| e.into_inner());
        paths
            .iter()
            .enumerate()
            .all(|(i, path)| !paths[..i].contains(path) && bag.paths.contains(path))
    }

    // The tray may remove current references in one batch, never add paths or change capacity.
    fn check_window_change(&self, label: &str, change: &Change) -> Result<(), String> {
        match (label, change) {
            ("main", _) => Ok(()),
            ("island", Change::Remove { paths }) if self.in_ring(paths) => Ok(()),
            _ => Err("无法修改口袋".into()),
        }
    }
}

#[derive(Clone, Serialize)]
pub struct Snapshot {
    revision: u64,
    paths: Vec<String>,
    folders: Vec<String>,
    limit: usize,
    count: usize,
}

impl Default for Snapshot {
    fn default() -> Self {
        Self {
            revision: 0,
            paths: Vec::new(),
            folders: Vec::new(),
            limit: 10,
            count: 0,
        }
    }
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Change {
    Add {
        paths: Vec<String>,
        folders: Vec<String>,
    },
    Remove {
        paths: Vec<String>,
    },
    Limit {
        limit: usize,
    },
}

#[derive(Serialize)]
pub struct Receipt {
    snapshot: Snapshot,
    added: usize,
    overflow: usize,
}

impl Snapshot {
    // The tray lists newest first. Keep off-screen items and folders available for select-all.
    fn for_window(&self, label: &str) -> Self {
        let mut view = self.clone();
        if label == "island" {
            view.paths.reverse();
        }
        view
    }

    // Apply path deltas, never overwrite the entire list with a stale webview copy.
    fn apply(&mut self, change: Change, label: &str) -> Receipt {
        let (mut added, mut overflow) = (0, 0);
        match change {
            Change::Add { paths, folders } => {
                for path in paths {
                    if path.is_empty() || self.paths.contains(&path) {
                        continue;
                    }
                    if self.paths.len() >= self.limit {
                        overflow += 1;
                        continue;
                    }
                    if folders.contains(&path) {
                        self.folders.push(path.clone());
                    }
                    self.paths.push(path);
                    added += 1;
                }
            }
            Change::Remove { paths } => self.paths.retain(|path| !paths.contains(path)),
            Change::Limit { limit } => {
                // A concurrent drop may arrive while the user is editing the limit.
                // Reject the change without evicting anything already in the pocket.
                let next = limit.clamp(1, MAX_POCKET_ITEMS);
                if next >= self.paths.len() {
                    self.limit = next;
                }
            }
        }
        self.folders.retain(|path| self.paths.contains(path));
        self.count = self.paths.len();
        self.revision += 1;
        Receipt {
            snapshot: self.for_window(label),
            added,
            overflow,
        }
    }
}

// Release the lock before IPC. The revision lets a waking window reject older deliveries.
fn commit(app: &AppHandle, change: Change, label: &str) -> Receipt {
    let state = app.state::<Pocket>();
    let (receipt, main, island) = {
        let mut bag = state.0.lock().unwrap_or_else(|err| err.into_inner());
        let receipt = bag.apply(change, label);
        (receipt, bag.clone(), bag.for_window("island"))
    };
    let _ = app.emit_to("island", "pocket-snapshot", island);
    let _ = app.emit_to("main", "pocket-snapshot", main);
    if receipt.added > 0 {
        let _ = app.emit_to("main", "pocket-added", receipt.added);
    }
    receipt
}

#[tauri::command]
pub fn pocket_read(window: Window) -> Result<Snapshot, String> {
    if !matches!(window.label(), "main" | "island") {
        return Err("仅口袋窗口可读取暂存".into());
    }
    let state = window.state::<Pocket>();
    let snapshot = state
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .for_window(window.label());
    Ok(snapshot)
}

#[tauri::command]
pub fn pocket_change(window: Window, change: Change) -> Result<Receipt, String> {
    window
        .state::<Pocket>()
        .check_window_change(window.label(), &change)?;
    Ok(commit(window.app_handle(), change, window.label()))
}

// Add a single validated file path into the shared pocket immediately and report overflow.
pub fn add_path(app: &AppHandle, path: String) -> Result<usize, &'static str> {
    let receipt = commit(
        app,
        Change::Add {
            paths: vec![path],
            folders: Vec::new(),
        },
        "main",
    );
    if receipt.overflow > 0 {
        return Err("随手口袋已满，请先移出部分文件");
    }
    if receipt.added > 0 {
        let _ = app.emit_to("main", "pocket-feedback", "已将截图暂存到随手口袋");
        let _ = app.emit_to(
            "island",
            "companion-mood",
            serde_json::json!({ "mood": "catch", "text": "已收进随手口袋" }),
        );
    }
    Ok(receipt.added)
}

// Explorer, Finder and the Windows chat attachment target all enter here after mouse-up.
// Validate on a worker before publishing; do not require a response from the hidden launcher.
pub fn receive(app: &AppHandle, label: &'static str, paths: Vec<PathBuf>) {
    let app = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let DropBatch {
            paths,
            folders,
            skipped,
            ..
        } = collect_pocket(paths);
        let result = commit(&app, Change::Add { paths, folders }, label);
        let text = if result.overflow > 0 {
            "口袋已满"
        } else if skipped > 0 && result.added == 0 {
            "请先下载再拖入"
        } else if skipped > 0 {
            "部分未收取"
        } else if result.added == 0 {
            "已在口袋"
        } else {
            return;
        };
        let _ = app.emit_to(label, "pocket-feedback", text);
    });
}

#[cfg(all(test, windows))]
pub fn test_paths(app: &AppHandle) -> Vec<PathBuf> {
    app.state::<Pocket>()
        .0
        .lock()
        .unwrap()
        .paths
        .iter()
        .map(PathBuf::from)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    // Exercise the same command guard as the tray before applying the selected references.
    #[test]
    fn island_can_remove_all_or_only_the_filtered_selection() {
        for total in [2, 3, MAX_POCKET_ITEMS] {
            let pocket = Pocket::default();
            let paths: Vec<_> = (0..total).map(|i| format!("item-{i}")).collect();
            let mut bag = pocket.0.lock().unwrap();
            bag.apply(Change::Limit { limit: MAX_POCKET_ITEMS }, "main");
            let mut selected = bag.apply(
                Change::Add { paths: paths.clone(), folders: paths[..2].to_vec() },
                "island",
            ).snapshot.paths;
            drop(bag);
            // A filtered batch must leave the unmatched folder in both views.
            if total == 3 {
                selected.pop();
            }
            let change = Change::Remove { paths: selected };
            pocket.check_window_change("island", &change).unwrap();
            let mut bag = pocket.0.lock().unwrap();
            let after = bag.apply(change, "island").snapshot;
            let remaining = if total == 3 { &paths[..1] } else { &paths[..0] };
            assert_eq!(after.count, remaining.len());
            assert_eq!(after.paths, remaining);
            assert_eq!(after.folders, remaining);
            assert_eq!(bag.for_window("main").paths, remaining);
        }
    }

    // Batch support must not grant other windows permission to manage the pocket.
    #[test]
    fn island_only_accepts_distinct_current_references_for_removal() {
        let pocket = Pocket::default();
        let paths = vec!["present".to_string()];
        pocket.0.lock().unwrap().apply(
            Change::Add { paths: paths.clone(), folders: vec![] },
            "main",
        );
        let single = Change::Remove { paths: paths.clone() };
        assert!(pocket.check_window_change("island", &single).is_ok());
        assert!(pocket.check_window_change("other", &single).is_err());
        let limit = Change::Limit { limit: 20 };
        assert!(pocket.check_window_change("main", &limit).is_ok());
        assert!(pocket.check_window_change("island", &limit).is_err());
        let add = Change::Add { paths, folders: vec![] };
        assert!(pocket.check_window_change("island", &add).is_err());
        for paths in [
            vec![],
            vec!["missing".into()],
            vec!["present".into(), "missing".into()],
            vec!["present".into(), "present".into()],
        ] {
            assert!(pocket.check_window_change("island", &Change::Remove { paths }).is_err());
        }
    }

    #[test]
    fn drag_only_accepts_distinct_references_still_in_the_tray() {
        let paths: Vec<_> = (0..8).map(|i| format!("file-{i}")).collect();
        let pocket = Pocket::default();
        let tray = pocket.0.lock().unwrap().apply(
            Change::Add { paths: paths.clone(), folders: vec![paths[6].clone()] }, "island",
        ).snapshot.paths;
        assert!(pocket.in_ring(&tray));
        assert!(pocket.in_ring(&tray[..1]));
        assert!(!pocket.in_ring(&[]));
        assert!(pocket.in_ring(&paths));
        assert!(pocket.in_ring(&[paths[1].clone(), paths[7].clone()]));
        assert!(!pocket.in_ring(&[paths[0].clone(), "unknown".into()]));
        assert!(!pocket.in_ring(&[paths[6].clone(), paths[6].clone()]));
        pocket.0.lock().unwrap().apply(Change::Remove { paths: vec![paths[6].clone()] }, "main");
        assert!(!pocket.in_ring(&tray));
        assert!(pocket.in_ring(&tray[..1]));
    }

    // Select-all must include off-screen items without allowing an overflowing drop.
    #[test]
    fn full_tray_can_drag_every_accepted_reference() {
        let pocket = Pocket::default();
        let paths: Vec<_> = (0..51).map(|i| format!("item-{i}")).collect();
        let mut bag = pocket.0.lock().unwrap();
        bag.apply(Change::Limit { limit: 51 }, "main");
        let receipt = bag.apply(
            Change::Add {
                paths: paths.clone(),
                folders: vec![paths[0].clone()],
            },
            "island",
        );
        drop(bag);
        assert_eq!(receipt.overflow, 1);
        assert_eq!(receipt.snapshot.paths.len(), 50);
        assert!(pocket.in_ring(&receipt.snapshot.paths));
        assert!(!pocket.in_ring(&paths));
    }

    #[test]
    fn dormant_panel_cannot_overwrite_new_drops_or_resurrect_removed_paths() {
        let mut bag = Snapshot::default();
        let paths: Vec<_> = (0..8).map(|n| format!("item-{n}")).collect();
        let add = Change::Add {
            paths: paths.clone(),
            folders: vec![paths[1].clone(), paths[7].clone()],
        };
        let receipt = bag.apply(add, "island");
        let before = receipt.snapshot;
        assert_eq!(before.count, 8);
        let rejected = bag.apply(Change::Limit { limit: 2 }, "main").snapshot;
        assert_eq!(rejected.limit, 10);
        assert_eq!(rejected.paths, paths);
        assert_eq!(rejected.folders, [paths[1].clone(), paths[7].clone()]);
        assert_eq!(before.paths, paths.iter().rev().cloned().collect::<Vec<_>>());
        assert_eq!(before.folders, rejected.folders);
        bag.apply(
            Change::Add {
                paths: vec!["new".into(), paths[7].clone()],
                folders: vec![],
            },
            "main",
        );
        let after = bag
            .apply(
                Change::Remove {
                    paths: vec![paths[7].clone()],
                },
                "island",
            )
            .snapshot;
        assert_eq!(after.count, 8);
        assert!(after.revision > before.revision);
        assert_eq!(after.paths[0], "new");
        assert!(!after.paths.contains(&paths[7]));
        assert_eq!(after.folders, [paths[1].clone()]);
        bag.apply(Change::Remove { paths }, "main");
        assert_eq!(bag.paths, ["new"]);
        bag.apply(Change::Limit { limit: 1 }, "main");
        assert_eq!(
            bag.apply(
                Change::Add {
                    paths: vec!["other".into()],
                    folders: vec![]
                },
                "main"
            )
            .overflow,
            1
        );
        bag.apply(
            Change::Remove {
                paths: vec!["new".into()],
            },
            "island",
        );
        assert_eq!(bag.count, 0);
    }
}

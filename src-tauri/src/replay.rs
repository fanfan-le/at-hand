use serde::Serialize;
use std::{
    collections::VecDeque,
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc, Mutex,
    },
    time::Duration,
};
use tauri::{ipc::Response, Manager, PhysicalPosition, PhysicalSize, WebviewWindow};

const MAX_FRAMES: usize = 10;
const MAX_TOTAL_BYTES: usize = 18 * 1024 * 1024;
const INTERVAL_SECS: u64 = 3;

#[derive(Clone)]
pub struct ReplayFrame {
    pub id: u64,
    pub captured_at: i64,
    pub bytes: Vec<u8>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplayMeta {
    pub id: u64,
    pub captured_at: i64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReplayInfo {
    pub enabled: bool,
    pub frames: Vec<ReplayMeta>,
    pub bytes: usize,
}

#[derive(Default)]
struct Buffer {
    frames: VecDeque<ReplayFrame>,
    total_bytes: usize,
    next_id: u64,
}

impl Buffer {
    fn push(&mut self, captured_at: i64, bytes: Vec<u8>) {
        if bytes.is_empty() || bytes.len() > MAX_TOTAL_BYTES {
            return;
        }
        self.next_id += 1;
        let len = bytes.len();
        self.frames.push_back(ReplayFrame {
            id: self.next_id,
            captured_at,
            bytes,
        });
        self.total_bytes += len;
        while self.frames.len() > MAX_FRAMES
            || (self.total_bytes > MAX_TOTAL_BYTES && self.frames.len() > 1)
        {
            if let Some(dropped) = self.frames.pop_front() {
                self.total_bytes = self.total_bytes.saturating_sub(dropped.bytes.len());
            }
        }
    }

    fn clear(&mut self) {
        self.frames.clear();
        self.total_bytes = 0;
    }

    fn snapshot(&self) -> Vec<ReplayFrame> {
        self.frames.iter().cloned().collect()
    }

    fn meta(&self) -> (Vec<ReplayMeta>, usize) {
        let frames = self
            .frames
            .iter()
            .map(|f| ReplayMeta {
                id: f.id,
                captured_at: f.captured_at,
            })
            .collect();
        (frames, self.total_bytes)
    }
}

// Pure in-memory 30s screen replay buffer. Off by default; cleared on disable or exit.
#[derive(Clone, Default)]
pub struct ReplayRing {
    enabled: Arc<AtomicBool>,
    generation: Arc<AtomicU64>,
    buffer: Arc<Mutex<Buffer>>,
    active_snapshot: Arc<Mutex<Option<(String, Vec<ReplayFrame>)>>>,
}

impl ReplayRing {
    pub fn info(&self) -> Result<ReplayInfo, String> {
        let buf = self.buffer.lock().map_err(|e| e.to_string())?;
        let (frames, bytes) = buf.meta();
        Ok(ReplayInfo {
            enabled: self.enabled.load(Ordering::Acquire),
            frames,
            bytes,
        })
    }

    pub fn clear_snapshot(&self, label: &str) {
        if let Ok(mut snap) = self.active_snapshot.lock() {
            if snap.as_ref().is_some_and(|(existing, _)| existing == label) {
                *snap = None;
            }
        }
    }

    fn start_worker(&self, app: tauri::AppHandle) {
        let gen = self.generation.fetch_add(1, Ordering::AcqRel) + 1;
        let ring = self.clone();
        std::thread::spawn(move || loop {
            if !ring.enabled.load(Ordering::Acquire)
                || ring.generation.load(Ordering::Acquire) != gen
            {
                break;
            }
            let skip = app.state::<crate::screenshot::Capture>().active()
                || app
                    .get_webview_window("main")
                    .is_some_and(|w| w.is_visible().unwrap_or(false));
            if !skip {
                if let Some((origin, size, scale)) = primary_geometry(&app) {
                    if let Ok(bytes) =
                        crate::screenshot::capture_replay_frame(origin, size, scale)
                    {
                        if ring.enabled.load(Ordering::Acquire)
                            && ring.generation.load(Ordering::Acquire) == gen
                        {
                            if let Ok(mut buf) = ring.buffer.lock() {
                                buf.push(chrono::Utc::now().timestamp(), bytes);
                            }
                        }
                    }
                }
            }
            for _ in 0..(INTERVAL_SECS * 2) {
                if !ring.enabled.load(Ordering::Acquire)
                    || ring.generation.load(Ordering::Acquire) != gen
                {
                    return;
                }
                std::thread::sleep(Duration::from_millis(500));
            }
        });
    }
}

fn primary_geometry(app: &tauri::AppHandle) -> Option<(PhysicalPosition<i32>, PhysicalSize<u32>, f64)> {
    let win = app.get_webview_window("main")?;
    let monitor = win.primary_monitor().ok().flatten()?;
    let size = *monitor.size();
    if size.width as u64 * size.height as u64 > 40_000_000 {
        return None;
    }
    Some((*monitor.position(), size, monitor.scale_factor()))
}

#[tauri::command]
pub fn replay_status(
    window: WebviewWindow,
    enabled: Option<bool>,
    clear: bool,
) -> Result<ReplayInfo, String> {
    if window.label() != "main" {
        return Err("请从主面板调整回看设置".into());
    }
    let ring = window.state::<ReplayRing>();
    if let Some(next) = enabled {
        if next {
            #[cfg(target_os = "macos")]
            crate::screenshot::ensure_screen_access_for_replay()?;
            let was = ring.enabled.swap(true, Ordering::AcqRel);
            if !was {
                ring.start_worker(window.app_handle().clone());
            }
        } else {
            ring.enabled.store(false, Ordering::Release);
            ring.generation.fetch_add(1, Ordering::AcqRel);
            ring.buffer.lock().map_err(|e| e.to_string())?.clear();
        }
    }
    if clear {
        ring.buffer.lock().map_err(|e| e.to_string())?.clear();
    }
    ring.info()
}

#[tauri::command]
pub async fn open_replay(window: WebviewWindow) -> Result<(), String> {
    if window.label() != "main" {
        return Err("请从主面板打开回看".into());
    }
    let ring = window.state::<ReplayRing>();
    let frames = ring.buffer.lock().map_err(|e| e.to_string())?.snapshot();
    if frames.is_empty() {
        return Err(if ring.enabled.load(Ordering::Acquire) {
            "回看缓存刚启动，请 3 秒后再试".into()
        } else {
            "请先在「工具箱 → 隐私」开启 30 秒闪过报错回看".into()
        });
    }
    let label = format!("shot-replay-{}", uuid::Uuid::new_v4());
    *ring.active_snapshot.lock().map_err(|e| e.to_string())? = Some((label.clone(), frames));
    if let Err(e) = crate::screenshot::open_replay_window(&window, &label) {
        ring.clear_snapshot(&label);
        return Err(e);
    }
    Ok(())
}

#[tauri::command]
pub fn replay_frames(window: WebviewWindow) -> Result<Vec<ReplayMeta>, String> {
    let ring = window.state::<ReplayRing>();
    let snap = ring.active_snapshot.lock().map_err(|e| e.to_string())?;
    let (_, frames) = snap
        .as_ref()
        .filter(|(label, _)| label == window.label())
        .ok_or("回看会话无效")?;
    Ok(frames
        .iter()
        .map(|f| ReplayMeta {
            id: f.id,
            captured_at: f.captured_at,
        })
        .collect())
}

#[tauri::command]
pub fn take_replay_frame(window: WebviewWindow, index: usize) -> Result<Response, String> {
    let ring = window.state::<ReplayRing>();
    let snap = ring.active_snapshot.lock().map_err(|e| e.to_string())?;
    let (_, frames) = snap
        .as_ref()
        .filter(|(label, _)| label == window.label())
        .ok_or("回看会话无效")?;
    let frame = frames.get(index).ok_or("回看帧不存在")?;
    Ok(Response::new(frame.bytes.clone()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ring_caps_frame_count_and_memory_budget() {
        let mut buf = Buffer::default();
        for i in 0..14 {
            buf.push(1000 + i * 3, vec![1u8; 1024]);
        }
        assert_eq!(buf.frames.len(), MAX_FRAMES);
        assert_eq!(buf.frames.front().unwrap().captured_at, 1012);
        assert_eq!(buf.total_bytes, MAX_FRAMES * 1024);

        // Oversized frames evict older ones to stay under MAX_TOTAL_BYTES.
        let big = vec![2u8; 7 * 1024 * 1024];
        buf.push(2000, big.clone());
        buf.push(2003, big.clone());
        buf.push(2006, big);
        assert!(buf.total_bytes <= MAX_TOTAL_BYTES);
        assert_eq!(buf.frames.len(), 2);

        buf.clear();
        assert!(buf.frames.is_empty());
        assert_eq!(buf.total_bytes, 0);
    }
}

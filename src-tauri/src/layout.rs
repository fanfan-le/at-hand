// Window sizes are logical pixels. The dock stores the center as a fraction
// of the work area so its position survives changes in scale and resolution.
use crate::commands::AppState;
use serde::{Deserialize, Serialize};
use tauri::{Manager, PhysicalPosition, PhysicalSize, WebviewWindow};

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(default)]
pub struct Layout {
    width: f64,
    height: f64,
    // Old layouts only had x/y for the top capsule. Start those users at mid-height.
    dock_y: f64,
}

impl Default for Layout {
    fn default() -> Self {
        Self {
            width: 552.,
            height: 336.,
            dock_y: 0.5,
        }
    }
}

// Keep the panel inside the work area even if the ball is near a corner.
fn fit(
    start: i32,
    available: u32,
    scale: f64,
    requested: f64,
    anchor: f64,
    min: f64,
) -> (i32, u32) {
    let margin = (12. * scale).round() as u32;
    let size = (requested.max(min) * scale).round() as u32;
    let limit = available
        .saturating_sub(2 * margin)
        .max((min * scale).ceil() as u32);
    let size = size.min(limit).min(available);
    let slack = available - size;
    let inset = margin.min(slack / 2);
    let offset = (anchor * available as f64 - size as f64 / 2.).round() as u32;
    (start + offset.clamp(inset, slack - inset) as i32, size)
}

// The ball touches the right edge but never crosses into a neighboring monitor.
fn dock(start: i32, available: u32, size: u32, center: f64) -> i32 {
    let offset = (center * available as f64 - size as f64 / 2.).round() as u32;
    start + offset.min(available.saturating_sub(size)) as i32
}

// Missing or unreadable preferences should never prevent opening the window.
fn saved(win: &WebviewWindow) -> Layout {
    win.state::<AppState>()
        .db
        .lock()
        .ok()
        .and_then(|db| db.layout())
        .unwrap_or_default()
}

// Moving the open panel is temporary. Only dragging the ball changes the dock.
pub fn remember(win: &WebviewWindow) {
    if win.is_minimized().unwrap_or(false) || win.is_maximized().unwrap_or(false) {
        return;
    }
    if let (Ok(size), Ok(scale)) = (win.outer_size(), win.scale_factor()) {
        let logical = size.to_logical::<f64>(scale);
        if let Ok(db) = win.state::<AppState>().db.lock() {
            let _ = db.save_layout(Layout {
                width: logical.width,
                height: logical.height,
                ..db.layout().unwrap_or_default()
            });
        }
    }
}

// Match the transparent webview to the target monitor before it becomes visible.
pub fn place_island(win: &WebviewWindow) -> tauri::Result<()> {
    let target = win
        .cursor_position()
        .ok()
        .and_then(|p| win.monitor_from_point(p.x, p.y).ok().flatten())
        .or_else(|| win.primary_monitor().ok().flatten());
    if let Some(monitor) = target {
        let area = monitor.work_area();
        let side = (52. * monitor.scale_factor()).round() as u32;
        let x = dock(area.position.x, area.size.width, side, 1.);
        let y = dock(area.position.y, area.size.height, side, saved(win).dock_y);
        win.set_position(PhysicalPosition::new(x, y))?;
        win.set_size(PhysicalSize::new(side, side))?;
    }
    Ok(())
}

// Only the island can reposition itself. Use physical cursor coordinates to avoid
// accumulating CSS rounding errors and persist just once when the user lets go.
#[tauri::command]
pub fn move_island(window: WebviewWindow, grab_y: f64, finished: bool) -> Result<(), String> {
    if window.label() != "island" || !grab_y.is_finite() {
        return Err("无效的悬浮球位置".into());
    }
    let Some(monitor) = window.current_monitor().map_err(|e| e.to_string())? else {
        return Ok(());
    };
    let area = monitor.work_area();
    let size = window.outer_size().map_err(|e| e.to_string())?;
    let cursor = window.cursor_position().map_err(|e| e.to_string())?;
    let height = area.size.height.max(1) as f64;
    let center = cursor.y - area.position.y as f64 - grab_y * monitor.scale_factor()
        + size.height as f64 / 2.;
    let y = dock(area.position.y, area.size.height, size.height, center / height);
    let x = dock(area.position.x, area.size.width, size.width, 1.);
    window
        .set_position(PhysicalPosition::new(x, y))
        .map_err(|e| e.to_string())?;
    if finished {
        let state = window.state::<AppState>();
        let db = state.db.lock().map_err(|e| e.to_string())?;
        let dock_y = ((y - area.position.y) as f64 + size.height as f64 / 2.) / height;
        db.save_layout(Layout {
            dock_y,
            ..db.layout().unwrap_or_default()
        })
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}

// Reopen at the right edge, centered on the same point for both panel sizes.
pub fn place(win: &WebviewWindow, compact: Option<bool>) -> tauri::Result<()> {
    let target = win
        .cursor_position()
        .ok()
        .and_then(|p| win.monitor_from_point(p.x, p.y).ok().flatten());
    let Some(monitor) = target
        .or_else(|| win.current_monitor().ok().flatten())
        .or_else(|| win.primary_monitor().ok().flatten())
    else {
        return win.center();
    };
    let scale = monitor.scale_factor();
    let area = monitor.work_area();
    let mut layout = saved(win);
    if let Some(compact) = compact {
        (layout.width, layout.height) = if compact { (552., 336.) } else { (864., 540.) };
    }
    let (x, w) = fit(
        area.position.x,
        area.size.width,
        scale,
        layout.width,
        1.,
        420.,
    );
    let (y, h) = fit(
        area.position.y,
        area.size.height,
        scale,
        layout.height,
        layout.dock_y,
        320.,
    );
    win.set_position(PhysicalPosition::new(x, y))?;
    win.set_size(PhysicalSize::new(w, h))
}

#[tauri::command]
pub fn resize_launcher(window: WebviewWindow, compact: bool) -> Result<(), String> {
    place(&window, Some(compact)).map_err(|err| err.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn negative_origin_and_scaled_monitor() {
        assert_eq!(fit(-2560, 2560, 2., 112., 0.5, 0.), (-1392, 224));
        assert_eq!(fit(-2560, 2560, 2., 552., 0.5, 420.), (-1832, 1104));
        assert_eq!(fit(40, 1000, 1.25, 368., 1., 320.), (565, 460));
    }

    #[test]
    fn smaller_work_area_and_offscreen_drag() {
        assert_eq!(fit(24, 600, 1., 880., 1., 420.), (36, 576));
        assert_eq!(fit(0, 325, 1., 540., 0., 320.), (2, 320));
        assert_eq!(fit(-900, 900, 1., 336., 0., 320.), (-888, 336));
        assert_eq!(fit(0, 900, 1., 336., 1., 320.), (552, 336));
    }

    #[test]
    fn right_edge_and_vertical_limits() {
        assert_eq!(dock(-2560, 2560, 104, 1.), -104);
        assert_eq!(dock(40, 1000, 52, 0.5), 514);
        assert_eq!(dock(40, 1000, 52, -0.5), 40);
        assert_eq!(dock(40, 1000, 52, 1.5), 988);
        assert_eq!(dock(12, 28, 52, 1.), 12);
        assert_eq!(fit(40, 1000, 1., 336., 0.3, 320.), (172, 336));
        assert_eq!(fit(40, 1000, 1., 540., 0.3, 320.), (70, 540));
    }

    #[test]
    fn upgrade_preserves_size_without_restoring_the_top_capsule() {
        let old = r#"{"width":864,"height":540,"x":0.5,"y":0}"#;
        let layout: Layout = serde_json::from_str(old).unwrap();
        assert_eq!((layout.width, layout.height, layout.dock_y), (864., 540., 0.5));
    }
}

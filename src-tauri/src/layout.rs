// Sizes are logical pixels. Anchors describe the fraction of free space
// before the window, so edge positions survive monitor and DPI changes.
use crate::commands::AppState;
use serde::{Deserialize, Serialize};
use tauri::{Manager, PhysicalPosition, PhysicalSize, WebviewWindow};

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
pub struct Layout {
    width: f64,
    height: f64,
    x: f64,
    y: f64,
}

impl Default for Layout {
    fn default() -> Self {
        Self {
            width: 552.,
            height: 336.,
            x: 0.5,
            y: 0.,
        }
    }
}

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
    let offset = (anchor.clamp(0., 1.) * slack as f64).round() as u32;
    (start + offset.clamp(inset, slack - inset) as i32, size)
}

fn anchor(offset: i32, available: u32, size: u32) -> f64 {
    if available <= size {
        0.5
    } else {
        (offset as f64 / (available - size) as f64).clamp(0., 1.)
    }
}

fn capture(win: &WebviewWindow) -> Option<Layout> {
    let monitor = win.current_monitor().ok()??;
    let area = monitor.work_area();
    let pos = win.outer_position().ok()?;
    let size = win.outer_size().ok()?;
    let logical = size.to_logical(monitor.scale_factor());
    Some(Layout {
        width: logical.width,
        height: logical.height,
        x: anchor(pos.x - area.position.x, area.size.width, size.width),
        y: anchor(pos.y - area.position.y, area.size.height, size.height),
    })
}

pub fn remember(win: &WebviewWindow) {
    if win.is_minimized().unwrap_or(false) || win.is_maximized().unwrap_or(false) {
        return;
    }
    if let Some(layout) = capture(win) {
        if let Ok(db) = win.state::<AppState>().db.lock() {
            let _ = db.save_layout(layout);
        }
    }
}

pub fn place_island(win: &WebviewWindow) -> tauri::Result<()> {
    let target = win
        .cursor_position()
        .ok()
        .and_then(|p| win.monitor_from_point(p.x, p.y).ok().flatten())
        .or_else(|| win.primary_monitor().ok().flatten());
    if let Some(monitor) = target {
        let area = monitor.work_area();
        let scale = monitor.scale_factor();
        let (x, _) = fit(area.position.x, area.size.width, scale, 112., 0.5, 0.);
        win.set_position(PhysicalPosition::new(
            x,
            area.position.y + (3. * scale).round() as i32,
        ))?;
    }
    Ok(())
}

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
    let layout = if let Some(compact) = compact {
        let mut current = capture(win).unwrap_or_default();
        (current.width, current.height) = if compact { (552., 336.) } else { (864., 540.) };
        current
    } else {
        win.state::<AppState>()
            .db
            .lock()
            .ok()
            .and_then(|db| db.layout())
            .unwrap_or_default()
    };
    let (x, w) = fit(
        area.position.x,
        area.size.width,
        scale,
        layout.width,
        layout.x,
        420.,
    );
    let (y, h) = fit(
        area.position.y,
        area.size.height,
        scale,
        layout.height,
        layout.y,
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
        assert_eq!(anchor(-45, 1920, 700), 0.);
        assert_eq!(anchor(400, 800, 400), 1.);
        assert_eq!(anchor(0, 600, 600), 0.5);
    }
}

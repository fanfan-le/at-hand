// Window sizes are logical pixels. The dock stores the center as a fraction
// of the work area so its position survives changes in scale and resolution.
use crate::commands::AppState;
use serde::{Deserialize, Serialize};
use tauri::{Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewWindow};

#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Shape {
    #[default]
    Peek,
    Nap,
    Dash,
    Wish,
    Ball,
    Pill,
    Tab,
    Panda,
    Fox,
    Dino,
    Bot,
    Duck,
    Astro,
    Whale,
    Jelly,
    Ghost,
    Frog,
    Mushroom,
    Shiba,
}

impl Shape {
    // Match the visible control rather than leaving a large invisible hit area.
    fn size(self, scale: f64) -> PhysicalSize<u32> {
        let (w, h): (f64, f64) = match self {
            Self::Peek
            | Self::Nap
            | Self::Dash
            | Self::Wish
            | Self::Ball
            | Self::Panda
            | Self::Fox
            | Self::Dino
            | Self::Bot
            | Self::Duck
            | Self::Whale
            | Self::Jelly
            | Self::Ghost
            | Self::Frog
            | Self::Mushroom
            | Self::Shiba
            | Self::Astro => (74., 72.),
            Self::Pill => (70., 68.),
            Self::Tab => (68., 66.),
        };
        PhysicalSize::new((w * scale).round() as u32, (h * scale).round() as u32)
    }
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(default)]
pub struct Layout {
    width: f64,
    height: f64,
    // Old layouts only had x/y for the top capsule. Start those users at mid-height.
    dock_y: f64,
    dock_x: f64,
    free: bool,
    shape: Shape,
    pet_percent: u16,
}

impl Default for Layout {
    fn default() -> Self {
        Self {
            width: 552.,
            height: 336.,
            dock_y: 0.5,
            dock_x: 1.,
            free: false,
            shape: Shape::default(),
            pet_percent: 110,
        }
    }
}

impl Layout {
    // Apply DPI once, after the saved percentage, to keep the drop target aligned with the artwork.
    fn pet_size(&self, scale: f64) -> PhysicalSize<u32> {
        self.shape
            .size(scale * f64::from(self.pet_percent.clamp(90, 150)) / 100.)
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

#[tauri::command]
pub fn get_dock(window: WebviewWindow) -> Layout {
    saved(&window)
}

// Both webviews use the same saved position. Never overwrite the panel dimensions from JS.
#[tauri::command]
pub fn set_dock(
    window: WebviewWindow,
    dock_x: f64,
    dock_y: f64,
    free: bool,
    shape: Shape,
    pet_percent: u16,
) -> Result<(), String> {
    if window.label() != "main" || !dock_x.is_finite() || !dock_y.is_finite() {
        return Err("无效的悬浮位置".into());
    }
    persist(&window, |layout| {
        layout.shape = shape;
        layout.pet_percent = pet_percent.clamp(90, 150);
        layout.free = free;
        (layout.dock_x, layout.dock_y) = snap(dock_x, dock_y, 1., 1., free);
    })
}

// Compare distances in physical pixels, keeping just one edge coordinate exact at corners.
fn snap(x: f64, y: f64, width: f64, height: f64, free: bool) -> (f64, f64) {
    let (x, y) = (x.clamp(0., 1.), y.clamp(0., 1.));
    if free {
        return (x, y);
    }
    if x.min(1. - x) * width <= y.min(1. - y) * height {
        (x.round(), y.clamp(0.001, 0.999))
    } else {
        (x.clamp(0.001, 0.999), y.round())
    }
}

// Release the database lock before notifying the panel and the floating control.
fn persist(window: &WebviewWindow, change: impl FnOnce(&mut Layout)) -> Result<(), String> {
    let state = window.state::<AppState>();
    let layout = {
        let db = state.db.lock().map_err(|e| e.to_string())?;
        let mut layout = db.layout().unwrap_or_default();
        change(&mut layout);
        db.save_layout(layout).map_err(|e| e.to_string())?;
        layout
    };
    window
        .app_handle()
        .emit("dock-changed", layout)
        .map_err(|e| e.to_string())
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
        let layout = saved(win);
        let size = layout.pet_size(monitor.scale_factor());
        let x = dock(area.position.x, area.size.width, size.width, layout.dock_x);
        let y = dock(
            area.position.y,
            area.size.height,
            size.height,
            layout.dock_y,
        );
        win.set_position(PhysicalPosition::new(x, y))?;
        win.set_size(size)?;
    }
    Ok(())
}

// Leave the original companion exactly in place while making room for a transient file ring.
// Work in monitor coordinates so the window never grows into the neighbouring display.
fn ring_axis(origin: i32, extent: u32, pet: u32, frame: u32, position: i32, inward: bool) -> i32 {
    let extra = frame.saturating_sub(pet) as i32;
    let offset = if !inward {
        extra / 2
    } else if position - origin + pet as i32 / 2 >= extent as i32 / 2 {
        extra
    } else {
        0
    };
    (position - offset).clamp(origin, origin + extent.saturating_sub(frame) as i32)
}

// Resizing is temporary. Never overwrite the saved anchor or relocate to the cursor on close.
#[tauri::command]
pub fn pocket_frame(
    window: WebviewWindow,
    expanded: bool,
    pocket_arc: bool,
) -> Result<(f64, f64), String> {
    if window.label() != "island" {
        return Err("不是悬浮窗口".into());
    }
    let monitor = window
        .current_monitor()
        .map_err(|e| e.to_string())?
        .ok_or("未找到屏幕")?;
    let area = monitor.work_area();
    let scale = monitor.scale_factor();
    let layout = saved(&window);
    let pet = layout.pet_size(scale);
    let x = dock(area.position.x, area.size.width, pet.width, layout.dock_x);
    let y = dock(area.position.y, area.size.height, pet.height, layout.dock_y);
    // The file arc and update actions keep their original hit sizes even on the smallest pet.
    let horizontal = pocket_arc && !layout.free && layout.dock_x > 0. && layout.dock_x < 1.;
    let (width, height) = if !pocket_arc {
        (316_f64.max(f64::from(pet.width) / scale + 230.), 240.)
    } else if horizontal {
        (264., 228.)
    } else {
        (248., 264.)
    };
    let size = if expanded {
        PhysicalSize::new(
            ((width * scale).round() as u32).min(area.size.width),
            ((height * scale).round() as u32).min(area.size.height),
        )
    } else {
        pet
    };
    let left = ring_axis(
        area.position.x,
        area.size.width,
        pet.width,
        size.width,
        x,
        !horizontal,
    );
    let top = ring_axis(
        area.position.y,
        area.size.height,
        pet.height,
        size.height,
        y,
        horizontal,
    );
    window
        .set_position(PhysicalPosition::new(left, top))
        .map_err(|e| e.to_string())?;
    window.set_size(size).map_err(|e| e.to_string())?;
    Ok(((x - left) as f64 / scale, (y - top) as f64 / scale))
}

// Only the island can reposition itself. Use physical cursor coordinates to avoid
// accumulating CSS rounding errors and persist just once when the user lets go.
#[tauri::command]
pub fn move_island(
    window: WebviewWindow,
    grab_x: f64,
    grab_y: f64,
    free: bool,
    finished: bool,
) -> Result<(), String> {
    if window.label() != "island" || !grab_x.is_finite() || !grab_y.is_finite() {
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
    let width = area.size.width.max(1) as f64;
    let center_x = cursor.x - area.position.x as f64 - grab_x * monitor.scale_factor()
        + size.width as f64 / 2.;
    let (dock_x, dock_y) = snap(
        center_x / width,
        center / height,
        width,
        height,
        !finished || free,
    );
    let y = dock(area.position.y, area.size.height, size.height, dock_y);
    let x = dock(area.position.x, area.size.width, size.width, dock_x);
    window
        .set_position(PhysicalPosition::new(x, y))
        .map_err(|e| e.to_string())?;
    if finished {
        persist(&window, |layout| {
            layout.dock_y = dock_y;
            layout.dock_x = dock_x;
        })?;
    }
    Ok(())
}

// Reopen at the saved anchor, centered on the same point for both panel sizes.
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
        layout.dock_x,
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
    fn ring_stays_inside_scaled_work_area_and_retracts() {
        for start in [-1920, 0, 1920] {
            for pos in [start, start + 742, start + 1766] {
                for inward in [true, false] {
                    let edge = ring_axis(start, 1920, 154, 553, pos, inward);
                    assert!(edge >= start && edge + 553 <= start + 1920);
                    assert!(edge <= pos && pos + 154 <= edge + 553);
                    assert_eq!(ring_axis(start, 1920, 154, 154, pos, inward), pos);
                }
            }
        }
    }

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
    fn snap_and_free_positions_follow_shape_size() {
        assert_eq!(snap(0.1, 0.5, 1600., 900., false), (0., 0.5));
        assert_eq!(snap(0.9, 0.5, 1600., 900., false), (1., 0.5));
        assert_eq!(snap(0.35, 0.8, 1600., 900., true), (0.35, 0.8));
        assert_eq!(snap(-0.1, 0.5, 1600., 900., true), (0., 0.5));
        assert_eq!(snap(0.2, 0.25, 1600., 900., false), (0.2, 0.));
        assert_eq!(snap(0.5, 0.95, 1600., 900., false), (0.5, 1.));
        assert_eq!(Shape::Tab.size(1.5), PhysicalSize::new(102, 99));
        assert_eq!(dock(-1000, 1000, Shape::Pill.size(1.).width, 1.), -70);
    }

    #[test]
    fn legacy_pet_size_and_custom_retina_sizes() {
        let legacy: Layout = serde_json::from_str(r#"{"shape":"peek","dock_x":0.0}"#).unwrap();
        assert_eq!(legacy.pet_size(1.), PhysicalSize::new(81, 79));
        let custom = Layout {
            pet_percent: 150,
            ..legacy
        };
        let restored: Layout =
            serde_json::from_str(&serde_json::to_string(&custom).unwrap()).unwrap();
        assert_eq!(restored.pet_size(2.), PhysicalSize::new(222, 216));
        assert_eq!(restored.dock_x, 0.);
        assert_eq!(
            Layout {
                pet_percent: 0,
                ..legacy
            }
            .pet_size(1.25),
            PhysicalSize::new(83, 81)
        );
    }

    #[test]
    fn every_companion_round_trips() {
        for name in [
            "peek", "nap", "dash", "wish", "ball", "pill", "tab", "panda", "fox", "dino", "bot",
            "duck", "astro", "whale", "jelly", "ghost", "frog", "mushroom", "shiba",
        ] {
            let shape: Shape = serde_json::from_value(serde_json::json!(name)).unwrap();
            assert_eq!(serde_json::to_value(shape).unwrap(), name);
        }
    }

    #[test]
    fn upgrade_preserves_size_without_restoring_the_top_capsule() {
        let old = r#"{"width":864,"height":540,"x":0.5,"y":0}"#;
        let layout: Layout = serde_json::from_str(old).unwrap();
        assert!(matches!(layout.shape, Shape::Peek));
        let saved: Layout = serde_json::from_str(r#"{"shape":"ball"}"#).unwrap();
        assert!(matches!(saved.shape, Shape::Ball));
        assert_eq!(
            (layout.width, layout.height, layout.dock_y),
            (864., 540., 0.5)
        );
    }
}

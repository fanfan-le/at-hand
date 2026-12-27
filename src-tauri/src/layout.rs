// Window sizes are logical pixels. The dock stores the center as a fraction
// of the work area so its position survives changes in scale and resolution.
use crate::commands::AppState;
use serde::{Deserialize, Serialize};
use tauri::{Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewWindow};

#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Shape {
    #[default]
    Pocket,
    Bobo,
    Post,
    #[serde(alias = "peek", alias = "nap")]
    Cloud,
    #[serde(alias = "dash")]
    Tide,
    #[serde(alias = "wish")]
    Axi,
    #[serde(alias = "tab", alias = "ghost", alias = "shiba")]
    Pixel,
    #[serde(alias = "pill", alias = "duck", alias = "frog")]
    Rabbit,
    #[serde(alias = "ball", alias = "panda", alias = "fox", alias = "mushroom")]
    Maple,
    #[serde(alias = "whale", alias = "jelly", alias = "astro")]
    Luna,
    #[serde(alias = "bot", alias = "dino")]
    Camera,
    Cybercat,
    Bitbot,
    Slime,
    Crt,
    Capy,
    Maneki,
    Koi,
    Dragon,
    Owl,
}

impl Shape {
    // All companions share the same logical hit target, regardless of pose.
    fn size(self, scale: f64) -> PhysicalSize<u32> {
        PhysicalSize::new((74. * scale).round() as u32, (72. * scale).round() as u32)
    }
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(default)]
pub struct PixelOptions {
    speech: bool,
    visor: bool,
}

impl Default for PixelOptions {
    fn default() -> Self {
        Self {
            speech: true,
            visor: false,
        }
    }
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(default)]
pub struct Layout {
    pixel: PixelOptions,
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
            pixel: PixelOptions::default(),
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
    pixel: Option<PixelOptions>,
) -> Result<(), String> {
    if window.label() != "main" || !dock_x.is_finite() || !dock_y.is_finite() {
        return Err("无效的悬浮位置".into());
    }
    persist(&window, |layout| {
        layout.shape = shape;
        if let Some(pixel) = pixel {
            layout.pixel = pixel;
        }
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

// Leave the original companion exactly in place while making room for a transient file tray.
// Work in monitor coordinates so the window never grows into the neighbouring display.
fn tray_axis(origin: i32, extent: u32, pet: u32, frame: u32, position: i32, inward: bool) -> i32 {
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
    file_tray: bool,
    large: bool,
    searchable: bool,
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
    // Reserve six rows plus search and batch actions only for larger file lists.
    // Allow a click to focus search without activating the app on hover.
    // Even a platform that cannot change focusability must still resize and retract.
    let _ = window.set_focusable(expanded && file_tray && searchable);
    let (width, height) = if file_tray && large {
        (f64::from(pet.width) / scale + 332., 384.)
    } else if file_tray {
        (f64::from(pet.width) / scale + 284., 248.)
    } else {
        (316_f64.max(f64::from(pet.width) / scale + 230.), 240.)
    };
    let size = if expanded {
        PhysicalSize::new(
            ((width * scale).round() as u32).min(area.size.width),
            ((height * scale).round() as u32).min(area.size.height),
        )
    } else {
        pet
    };
    let left = tray_axis(
        area.position.x,
        area.size.width,
        pet.width,
        size.width,
        x,
        true,
    );
    let top = tray_axis(
        area.position.y,
        area.size.height,
        pet.height,
        size.height,
        y,
        false,
    );
    window
        .set_position(PhysicalPosition::new(left, top))
        .map_err(|e| e.to_string())?;
    window.set_size(size).map_err(|e| e.to_string())?;
    Ok(((x - left) as f64 / scale, (y - top) as f64 / scale))
}

// Distances are measured from the visible pet, independent of the pointer grab point.
fn release_edge(x: f64, y: f64, width: f64, height: f64, force: bool) -> (f64, f64, bool) {
    let dx = x.min(width - x);
    let dy = y.min(height - y);
    if !force && dx.min(dy) > 22. {
        (x, y, true)
    } else if dx <= dy {
        (if x < width / 2. { 0. } else { width }, y, false)
    } else {
        (x, if y < height / 2. { 0. } else { height }, false)
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Flight {
    toss: bool,
    width: f64,
    height: f64,
    start: [f64; 2],
    home: [f64; 2],
    pet: [f64; 2],
}

// The flight uses logical coordinates relative to this monitor. Save only normal releases.
#[tauri::command]
pub fn move_island(
    window: WebviewWindow,
    grab_x: f64,
    grab_y: f64,
    force: bool,
    pet_percent: u16,
    parachute: bool,
    finished: bool,
    release_at: Option<[f64; 2]>,
    toss: bool,
) -> Result<Option<Flight>, String> {
    if window.label() != "island" || !grab_x.is_finite() || !grab_y.is_finite() {
        return Err("无效的悬浮位置".into());
    }
    let monitor = window
        .current_monitor()
        .map_err(|e| e.to_string())?
        .ok_or("未找到屏幕")?;
    let area = monitor.work_area();
    let scale = monitor.scale_factor();
    let [px, py] = match release_at {
        Some([x, y]) if finished && x.is_finite() && y.is_finite() => [x, y],
        _ => {
            let cursor = window.cursor_position().map_err(|e| e.to_string())?;
            [
                (cursor.x - f64::from(area.position.x)) / scale,
                (cursor.y - f64::from(area.position.y)) / scale,
            ]
        }
    };
    // Read saved coordinates only when launching, never on every drag event.
    let pet = Shape::default().size(scale * f64::from(pet_percent.clamp(90, 150)) / 100.);
    let width = f64::from(area.size.width.saturating_sub(pet.width)) / scale;
    let height = f64::from(area.size.height.saturating_sub(pet.height)) / scale;
    let x = (px - grab_x).clamp(0., width);
    let y = (py - grab_y).clamp(0., height);
    if finished && !force && parachute && y <= 28. && height >= 180. && width >= 100. {
        let layout = saved(&window);
        let home_x = dock(0, area.size.width, pet.width, layout.dock_x);
        let home_y = dock(0, area.size.height, pet.height, layout.dock_y);
        return Ok(Some(Flight {
            toss: false,
            width,
            height,
            start: [x, y],
            home: [f64::from(home_x) / scale, f64::from(home_y) / scale],
            pet: [f64::from(pet.width) / scale, f64::from(pet.height) / scale],
        }));
    }
    let (x, y, free) = if finished {
        release_edge(x, y, width, height, force)
    } else {
        (x, y, true)
    };
    let left = (x * scale).round() as i32;
    let top = (y * scale).round() as i32;
    if window.outer_size().map_err(|e| e.to_string())? != pet {
        window.set_size(pet).map_err(|e| e.to_string())?;
    }
    window
        .set_position(PhysicalPosition::new(
            area.position.x + left,
            area.position.y + top,
        ))
        .map_err(|e| e.to_string())?;
    if finished {
        let fraction = |pos: i32, extent: u32, size: u32| {
            if pos == 0 {
                0.
            } else if pos as u32 + size >= extent {
                1.
            } else {
                (f64::from(pos) + f64::from(size) / 2.) / f64::from(extent)
            }
        };
        persist(&window, |layout| {
            layout.free = free;
            layout.dock_x = fraction(left, area.size.width, pet.width);
            layout.dock_y = fraction(top, area.size.height, pet.height);
        })?;
        if toss && !force {
            return Ok(Some(Flight {
                toss: true,
                width,
                height,
                start: [x, y],
                home: [x, y],
                pet: [f64::from(pet.width) / scale, f64::from(pet.height) / scale],
            }));
        }
    }
    Ok(None)
}

fn flight_axis(
    pos: f64,
    extent: u32,
    size: f64,
    scale: f64,
    canopy: bool,
    vertical: bool,
) -> (i32, u32, f64) {
    let length = ((size * scale).round() as u32).min(extent);
    let margin = if vertical { 1.10 } else { 0.92 };
    let extra = if canopy {
        (size * scale * margin).ceil() as u32
    } else {
        0
    };
    let frame = length.saturating_add(extra).min(extent);
    let anchor = ((pos * scale).round() as u32).min(extent - length);
    let space = frame - length;
    let offset = if vertical { space } else { space.div_ceil(2) };
    let start = anchor.saturating_sub(offset).min(extent - frame);
    (start as i32, frame, f64::from(anchor - start) / scale)
}

// Only reserve canopy space while it is open. Clamp the window, not the pet inside it.
#[tauri::command]
pub fn flight_frame(
    window: WebviewWindow,
    x: f64,
    y: f64,
    pet: [f64; 2],
    bounds: [f64; 2],
    canopy: bool,
) -> Result<[f64; 2], String> {
    if window.label() != "island"
        || !x.is_finite()
        || !y.is_finite()
        || !pet.iter().all(|n| (60.0..=114.0).contains(n))
    {
        return Err("无效的飞行位置".into());
    }
    let monitor = window
        .current_monitor()
        .map_err(|e| e.to_string())?
        .ok_or("未找到屏幕")?;
    let area = monitor.work_area();
    let scale = monitor.scale_factor();
    // A changed work area invalidates the trajectory. Restore from the saved anchor.
    if !bounds
        .iter()
        .zip([area.size.width, area.size.height])
        .all(|(logical, physical)| (logical * scale - f64::from(physical)).abs() <= 1.)
    {
        return Err("屏幕可用区域已变化".into());
    }
    let (left, w, dx) = flight_axis(x, area.size.width, pet[0], scale, canopy, false);
    let (top, h, dy) = flight_axis(y, area.size.height, pet[1], scale, canopy, true);
    let size = PhysicalSize::new(w, h);
    if window.outer_size().map_err(|e| e.to_string())? != size {
        window.set_size(size).map_err(|e| e.to_string())?;
    }
    window
        .set_position(PhysicalPosition::new(
            area.position.x + left,
            area.position.y + top,
        ))
        .map_err(|e| e.to_string())?;
    Ok([dx, dy])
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
                    let edge = tray_axis(start, 1920, 154, 553, pos, inward);
                    assert!(edge >= start && edge + 553 <= start + 1920);
                    assert!(edge <= pos && pos + 154 <= edge + 553);
                    assert_eq!(tray_axis(start, 1920, 154, 154, pos, inward), pos);
                }
            }
        }
    }

    #[test]
    fn expanded_file_tray_stays_on_monitor_without_moving_pet() {
        for (origin, extent, frame, pet, inward) in [
            (-1920, 1920, 723, 142, true),
            (0, 1080, 672, 138, false),
        ] {
            for position in [origin, origin + extent as i32 / 2, origin + (extent - pet) as i32] {
                let start = tray_axis(origin, extent, pet, frame, position, inward);
                assert!(start >= origin && start + frame as i32 <= origin + extent as i32);
                assert!(start <= position && position + pet as i32 <= start + frame as i32);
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
    fn canopy_never_shifts_the_pet_at_fractional_dpi_or_screen_edges() {
        for scale in [1., 1.25, 1.5, 2.] {
            for size in [64.8, 81.4, 111.] {
                for extent in [100, 1920] {
                    for pos in [0., 23.5, 401.25, 1920.] {
                        for vertical in [true, false] {
                            let (home, _, _) =
                                flight_axis(pos, extent, size, scale, false, vertical);
                            let (start, frame, offset) =
                                flight_axis(pos, extent, size, scale, true, vertical);
                            assert!(start >= 0 && start as u32 + frame <= extent);
                            assert_eq!(start + (offset * scale).round() as i32, home);
                        }
                    }
                }
            }
        }
    }

    #[test]
    fn edge_snap_uses_visible_bounds_and_respects_forced_docking() {
        assert_eq!(
            release_edge(401., 320., 1200., 800., false),
            (401., 320., true)
        );
        assert_eq!(
            release_edge(1181., 279., 1200., 800., false),
            (1200., 279., false)
        );
        assert_eq!(
            release_edge(340., 763., 1200., 800., true),
            (340., 800., false)
        );
        assert_eq!(release_edge(26., 2., 1200., 800., true), (26., 0., false));
    }

    #[test]
    fn snap_and_free_positions_follow_shape_size() {
        assert_eq!(snap(0.1, 0.5, 1600., 900., false), (0., 0.5));
        assert_eq!(snap(0.9, 0.5, 1600., 900., false), (1., 0.5));
        assert_eq!(snap(0.35, 0.8, 1600., 900., true), (0.35, 0.8));
        assert_eq!(snap(-0.1, 0.5, 1600., 900., true), (0., 0.5));
        assert_eq!(snap(0.2, 0.25, 1600., 900., false), (0.2, 0.));
        assert_eq!(snap(0.5, 0.95, 1600., 900., false), (0.5, 1.));
        assert_eq!(Shape::Pixel.size(1.5), PhysicalSize::new(111, 108));
        assert_eq!(dock(-1000, 1000, Shape::Rabbit.size(1.).width, 1.), -74);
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
    fn legacy_companions_keep_position_and_scale() {
        for (old, new) in [
            ("peek", "cloud"),
            ("nap", "cloud"),
            ("dash", "tide"),
            ("wish", "axi"),
            ("tab", "pixel"),
            ("ghost", "pixel"),
            ("shiba", "pixel"),
            ("pill", "rabbit"),
            ("duck", "rabbit"),
            ("frog", "rabbit"),
            ("ball", "maple"),
            ("panda", "maple"),
            ("fox", "maple"),
            ("mushroom", "maple"),
            ("whale", "luna"),
            ("jelly", "luna"),
            ("astro", "luna"),
            ("bot", "camera"),
            ("dino", "camera"),
        ] {
            let layout: Layout = serde_json::from_value(serde_json::json!({
                "shape": old, "free": true, "dock_x": 0.25, "dock_y": 0.75, "pet_percent": 130
            }))
            .unwrap();
            assert_eq!(serde_json::to_value(layout.shape).unwrap(), new);
            assert!(layout.free);
            assert_eq!(
                (layout.dock_x, layout.dock_y, layout.pet_percent),
                (0.25, 0.75, 130)
            );
        }
    }

    #[test]
    fn pixel_options_survive_layout_round_trip() {
        let mut layout: Layout = serde_json::from_str(r#"{"shape":"bitbot"}"#).unwrap();
        assert!(layout.pixel.speech && !layout.pixel.visor);
        layout.pixel = PixelOptions {
            speech: false,
            visor: true,
        };
        let restored: Layout =
            serde_json::from_value(serde_json::to_value(layout).unwrap()).unwrap();
        assert!(!restored.pixel.speech && restored.pixel.visor);
        assert!(matches!(restored.shape, Shape::Bitbot));
    }

    #[test]
    fn every_companion_round_trips() {
        for name in [
            "pocket", "bobo", "post", "cloud", "tide", "axi", "pixel", "rabbit", "maple", "luna",
            "camera", "cybercat", "bitbot", "slime", "crt", "capy", "maneki", "koi", "dragon",
            "owl",
        ] {
            let shape: Shape = serde_json::from_value(serde_json::json!(name)).unwrap();
            assert_eq!(serde_json::to_value(shape).unwrap(), name);
        }
    }

    #[test]
    fn upgrade_preserves_size_without_restoring_the_top_capsule() {
        let old = r#"{"width":864,"height":540,"x":0.5,"y":0}"#;
        let layout: Layout = serde_json::from_str(old).unwrap();
        assert!(matches!(layout.shape, Shape::Pocket));
        let saved: Layout = serde_json::from_str(r#"{"shape":"ball"}"#).unwrap();
        assert!(matches!(saved.shape, Shape::Maple));
        assert_eq!(
            (layout.width, layout.height, layout.dock_y),
            (864., 540., 0.5)
        );
    }
}

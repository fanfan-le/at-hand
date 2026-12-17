mod clipboard;
mod commands;
mod db;
mod drops;
mod extractor;
mod indexer;
mod layout;
mod models;
mod screenshot;
mod shot_ocr;
mod vdi;

use commands::AppState;
use db::Database;
use indexer::IndexerState;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, Manager};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

struct IslandEnabled(AtomicBool);

fn show_island(app: &tauri::AppHandle) {
    if app.state::<IslandEnabled>().0.load(Ordering::Relaxed)
        && !app
            .get_webview_window("main")
            .is_some_and(|w| w.is_visible().unwrap_or(false))
    {
        if let Some(pill) = app.get_webview_window("island") {
            let _ = layout::place_island(&pill);
            let _ = pill.show();
            let _ = pill.emit("greet", ());
        }
    }
}

fn collapse(app: &tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        if !win.is_visible().unwrap_or(false) {
            return;
        }
        layout::remember(&win);
        if win.hide().is_ok() {
            let _ = win.emit("flashfind:rest", ());
            show_island(app);
        }
    }
}

#[tauri::command]
fn open_launcher(app: tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        if !win.is_visible().unwrap_or(false) {
            let _ = layout::place(&win, None);
        }
        if win.show().is_err() {
            return;
        }
        if let Some(pill) = app.get_webview_window("island") {
            let _ = pill.hide();
        }
        let _ = win.unminimize();
        let _ = win.set_focus();
        let _ = win.emit("flashfind:focus", ());
    }
}

fn toggle_window(app: &tauri::AppHandle) {
    if app
        .get_webview_window("main")
        .is_some_and(|w| w.is_visible().unwrap_or(false))
    {
        collapse(app);
    } else {
        open_launcher(app.clone());
    }
}

// Only the updater in the main window can issue this fixed, version-specific notice.
#[tauri::command]
fn notify_update(window: tauri::WebviewWindow, version: String) -> Result<(), String> {
    use tauri_plugin_notification::NotificationExt;
    if window.label() != "main"
        || version.is_empty()
        || version.len() > 48
        || !version
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b".+-".contains(&b))
    {
        return Err("无效的更新通知".into());
    }
    window
        .notification()
        .builder()
        .title(format!("手边 v{version} 可更新"))
        .body("打开手边查看更新内容，确认后即可升级。")
        .show()
        .map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let database = Database::open().expect("failed to initialize FlashFind local database");
    let settings = database.get_settings();
    let db = Arc::new(Mutex::new(database));
    let clipboard_enabled = Arc::new(AtomicBool::new(settings.enable_clipboard));
    let indexer = IndexerState::new();

    // Start low-overhead background clipboard monitor & initial file indexing
    clipboard::spawn_clipboard_watcher(db.clone(), clipboard_enabled.clone());
    indexer.spawn_reindex(db.clone());

    let app_state = AppState {
        db,
        indexer,
        clipboard_enabled,
    };

    tauri::Builder::default()
        .manage(app_state)
        .manage(screenshot::Capture::default())
        .manage(screenshot::CaptureKey::default())
        .manage(drops::Pending::default())
        .manage(vdi::Picks::default())
        .manage(IslandEnabled(AtomicBool::new(true)))
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state != ShortcutState::Pressed {
                        return;
                    }
                    if *shortcut == Shortcut::new(Some(Modifiers::ALT), Code::Space) {
                        toggle_window(app);
                    } else {
                        // The main webview guards open forms and forwards capture to the editor.
                        let quick = app.state::<screenshot::CaptureKey>().quick(shortcut);
                        let _ = app.emit_to("main", "capture-shortcut", quick);
                    }
                })
                .build(),
        )
        .setup(|app| {
            show_island(app.handle());
            // Register Alt+Space (Option+Space on macOS) global summon shortcut
            let summon = Shortcut::new(Some(Modifiers::ALT), Code::Space);
            let _ = app.global_shortcut().register(summon);

            // Native system tray
            let key = if cfg!(target_os = "macos") {
                "Option"
            } else {
                "Alt"
            };
            let show_i = MenuItem::with_id(
                app,
                "show",
                format!("显示 / 隐藏 手边 ({key}+Space)"),
                true,
                None::<&str>,
            )?;
            let island_i =
                MenuItem::with_id(app, "island", "显示 / 隐藏悬浮入口", true, None::<&str>)?;
            let reindex_i =
                MenuItem::with_id(app, "reindex", "立即刷新本地索引", true, None::<&str>)?;
            let update_i =
                MenuItem::with_id(app, "check_update", "检查软件更新", true, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", "退出 手边", true, None::<&str>)?;
            let menu =
                Menu::with_items(app, &[&show_i, &island_i, &reindex_i, &update_i, &quit_i])?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .show_menu_on_left_click(false)
                .tooltip(format!("手边 · At Hand — {key}+Space 呼出"))
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => toggle_window(app),
                    "island" => {
                        if app
                            .state::<IslandEnabled>()
                            .0
                            .fetch_xor(true, Ordering::Relaxed)
                        {
                            if let Some(pill) = app.get_webview_window("island") {
                                let _ = pill.hide();
                            }
                        } else {
                            show_island(app);
                        }
                    }
                    "reindex" => {
                        let state = app.state::<AppState>();
                        state.indexer.spawn_reindex(state.db.clone());
                    }
                    "check_update" => {
                        open_launcher(app.clone());
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.emit("flashfind:check-update", ());
                        }
                    }
                    "quit" => {
                        if let Some(win) = app.get_webview_window("main") {
                            if win.is_visible().unwrap_or(false) {
                                layout::remember(&win);
                            }
                        }
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        toggle_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon().cloned() {
                tray_builder = tray_builder.icon(icon);
            }
            let _ = tray_builder.build(app)?;

            Ok(())
        })
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) = event {
                if matches!(window.label(), "main" | "island") && !paths.is_empty() {
                    drops::receive(window, paths);
                }
            }
            // Screenshot windows are disposable. Closing a pin must release its image.
            if window.label().starts_with("shot-") {
                if matches!(event, tauri::WindowEvent::Destroyed) {
                    screenshot::finish(window.app_handle(), window.label());
                }
                return;
            }
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                if window.label() == "main" {
                    collapse(window.app_handle());
                } else {
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            drops::take_dropped_files,
            open_launcher,
            layout::resize_launcher,
            layout::move_island,
            layout::get_dock,
            layout::set_dock,
            commands::search_all,
            commands::upsert_quick_item,
            commands::delete_quick_item,
            commands::record_quick_use,
            commands::export_quick_items,
            commands::import_quick_items,
            commands::get_settings,
            commands::save_settings,
            commands::trigger_reindex,
            commands::get_stats,
            commands::get_default_watch_dirs,
            commands::copy_text,
            notify_update,
            screenshot::bind_capture,
            screenshot::capture_region,
            screenshot::take_frame,
            shot_ocr::read_selection,
            screenshot::pin_frame,
            screenshot::export_frame,
            commands::open_path,
            commands::reveal_in_folder,
            vdi::pick_vdi_folder,
            vdi::list_vdi_folder,
            commands::deliver_to_vdi_dir,
            commands::delete_clipboard_entry,
            commands::toggle_pin_clipboard,
            commands::clear_clipboard_history,
            commands::hide_main_window,
        ])
        .run(tauri::generate_context!())
        .expect("error while running FlashFind");
}

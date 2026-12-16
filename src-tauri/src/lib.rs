mod clipboard;
mod commands;
mod db;
mod extractor;
mod indexer;
mod models;

use commands::AppState;
use db::Database;
use indexer::IndexerState;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, Manager};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

fn toggle_window(app: &tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let visible = win.is_visible().unwrap_or(false);
        if visible {
            let _ = win.hide();
        } else {
            let _ = win.show();
            let _ = win.unminimize();
            let _ = win.set_focus();
            let _ = win.emit("flashfind:focus", ());
        }
    }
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
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        toggle_window(app);
                    }
                })
                .build(),
        )
        .setup(|app| {
            // Register Alt+Space (Option+Space on macOS) global summon shortcut
            let summon = Shortcut::new(Some(Modifiers::ALT), Code::Space);
            let _ = app.global_shortcut().register(summon);

            // Native system tray
            let show_i = MenuItem::with_id(app, "show", "显示 / 隐藏 闪找 (Alt+Space)", true, None::<&str>)?;
            let reindex_i = MenuItem::with_id(app, "reindex", "立即刷新本地索引", true, None::<&str>)?;
            let update_i = MenuItem::with_id(app, "check_update", "检查软件更新", true, None::<&str>)?;
            let quit_i = MenuItem::with_id(app, "quit", "退出 闪找", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_i, &reindex_i, &update_i, &quit_i])?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("闪找 FlashFind — Alt+Space 呼出")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => toggle_window(app),
                    "reindex" => {
                        let state = app.state::<AppState>();
                        state.indexer.spawn_reindex(state.db.clone());
                    }
                    "check_update" => {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.set_focus();
                            let _ = win.emit("flashfind:check-update", ());
                        }
                    }
                    "quit" => app.exit(0),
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
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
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
            commands::open_path,
            commands::reveal_in_folder,
            commands::deliver_to_vdi_dir,
            commands::delete_clipboard_entry,
            commands::toggle_pin_clipboard,
            commands::clear_clipboard_history,
            commands::hide_main_window,
        ])
        .run(tauri::generate_context!())
        .expect("error while running FlashFind");
}

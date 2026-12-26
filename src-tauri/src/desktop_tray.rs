//! Shared exit confirmation for the desktop panel and native menus.
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use tauri::{AppHandle, Manager, WebviewWindow};
#[cfg(windows)]
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter,
};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};

#[derive(Default)]
pub(crate) struct ExitState {
    confirming: AtomicBool,
    activity: AtomicU8,
}

pub fn confirming(app: &AppHandle) -> bool {
    app.try_state::<ExitState>()
        .is_some_and(|state| state.confirming.load(Ordering::Acquire))
}

// The native menu remains interactive even after the user collapses a busy launcher.
#[tauri::command]
pub fn set_exit_activity(
    window: WebviewWindow,
    state: tauri::State<'_, ExitState>,
    updating: bool,
    delivering: bool,
) {
    if window.label() == "main" {
        let activity = if updating {
            2
        } else if delivering {
            1
        } else {
            0
        };
        state.activity.store(activity, Ordering::Release);
    }
}

fn blocked(activity: u8, capturing: bool, recording: bool) -> Option<&'static str> {
    match activity {
        2 => Some("手边正在更新，请等待更新完成。"),
        1 => Some("VDI 正在投递文件，请等待投递完成。"),
        _ if recording => Some("请先停止或取消当前录屏。"),
        _ if capturing => Some("请先完成或取消当前截图。"),
        _ => None,
    }
}

// Ask natively so a tray action never has to expose search results or clipboard history.
pub(crate) fn confirm_exit(app: &AppHandle) {
    let state = app.state::<ExitState>();
    if state.confirming.swap(true, Ordering::AcqRel) {
        return;
    }
    let busy = blocked(
        state.activity.load(Ordering::Acquire),
        app.state::<crate::screenshot::Capture>().active(),
        app.state::<crate::recorder::RecorderState>().active(),
    );
    let mut prompt =
        app.dialog()
            .message(busy.unwrap_or(
                "退出后，灵宠和全局快捷键将停止，随手口袋的暂存清单会清空。原文件保留。",
            ))
            .title(if busy.is_some() {
                "手边 · 暂时无法退出"
            } else {
                "退出手边？"
            });
    if busy.is_none() {
        prompt = prompt.buttons(MessageDialogButtons::OkCancelCustom(
            "退出手边".into(),
            "取消".into(),
        ));
    }
    if let Some(main) = app
        .get_webview_window("main")
        .filter(|win| win.is_visible().unwrap_or(false))
    {
        prompt = prompt.parent(&main);
    }
    let app = app.clone();
    prompt.show(move |confirmed| {
        let state = app.state::<ExitState>();
        state.confirming.store(false, Ordering::Release);
        if !confirmed || busy.is_some() {
            return;
        }
        // A global shortcut or an update may have started while the prompt was visible.
        if blocked(
            state.activity.load(Ordering::Acquire),
            app.state::<crate::screenshot::Capture>().active(),
            app.state::<crate::recorder::RecorderState>().active(),
        )
        .is_some()
        {
            return;
        }
        if let Some(main) = app
            .get_webview_window("main")
            .filter(|win| win.is_visible().unwrap_or(false))
        {
            crate::layout::remember(&main);
        }
        app.exit(0);
    });
}

#[tauri::command]
pub fn request_exit(window: WebviewWindow) {
    if window.label() == "main" {
        confirm_exit(window.app_handle());
    }
}

// Keep left-click deterministic even if clicking the notification area just blurred the panel.
#[cfg(windows)]
pub fn install(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "tray-open", "打开手边", true, None::<&str>)?;
    let pocket = MenuItem::with_id(app, "tray-pocket", "随手口袋", true, None::<&str>)?;
    let capture = MenuItem::with_id(app, "tray-capture", "区域截图", true, None::<&str>)?;
    let ocr = MenuItem::with_id(app, "tray-ocr", "框选识字", true, None::<&str>)?;
    let record = MenuItem::with_id(app, "tray-record", "屏幕录制", true, None::<&str>)?;
    let replay = MenuItem::with_id(app, "tray-replay", "回看刚才 30 秒", true, None::<&str>)?;
    let div1 = PredefinedMenuItem::separator(app)?;
    let island = MenuItem::with_id(app, "tray-island", "显示 / 隐藏悬浮入口", true, None::<&str>)?;
    let reindex = MenuItem::with_id(app, "tray-reindex", "立即刷新本地索引", true, None::<&str>)?;
    let update = MenuItem::with_id(app, "tray-update", "检查软件更新", true, None::<&str>)?;
    let div2 = PredefinedMenuItem::separator(app)?;
    let quit = MenuItem::with_id(app, "tray-quit", "退出手边", true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[
            &open, &pocket, &capture, &ocr, &record, &replay, &div1, &island, &reindex, &update,
            &div2, &quit,
        ],
    )?;
    let mut tray = TrayIconBuilder::with_id("at-hand")
        .tooltip("手边  |  左键打开，右键菜单")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            if matches!(
                event,
                TrayIconEvent::Click {
                    button: MouseButton::Left,
                    button_state: MouseButtonState::Up,
                    ..
                }
            ) {
                crate::open_launcher(tray.app_handle().clone());
            }
        })
        .on_menu_event(|app, event| match event.id.as_ref() {
            "tray-open" => crate::open_launcher(app.clone()),
            "tray-pocket" => {
                crate::open_launcher(app.clone());
                let _ = app.emit_to("main", "desk-tools", ());
            }
            "tray-capture" => crate::start_capture(app, false),
            "tray-ocr" => crate::start_capture(app, true),
            "tray-record" => crate::start_recording(app),
            "tray-replay" => crate::open_replay_from_tray(app),
            "tray-island" => crate::toggle_island(app),
            "tray-reindex" => crate::trigger_reindex_from_tray(app),
            "tray-update" => crate::open_check_update_from_tray(app),
            "tray-quit" => confirm_exit(app),
            _ => {}
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

#[test]
fn exit_waits_for_background_work_even_after_the_panel_collapses() {
    assert!(blocked(0, false, false).is_none());
    assert!(blocked(0, true, false).is_some());
    assert!(blocked(0, false, true).unwrap().contains("录屏"));
    assert!(blocked(1, false, false).unwrap().contains("VDI"));
    assert!(blocked(2, false, false).unwrap().contains("更新"));
}

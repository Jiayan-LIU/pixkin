use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, WindowEvent,
};
mod ledges;

use tauri_plugin_autostart::{MacosLauncher, ManagerExt};

fn toggle_pet(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        if window.is_visible().unwrap_or(true) {
            let _ = window.hide();
        } else {
            let _ = window.show();
        }
    }
}

fn open_settings(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("settings") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

#[tauri::command]
fn get_autostart(app: AppHandle) -> bool {
    app.autolaunch().is_enabled().unwrap_or(false)
}

#[tauri::command]
fn set_autostart(app: AppHandle, enabled: bool) -> Result<bool, String> {
    let launcher = app.autolaunch();
    let result = if enabled { launcher.enable() } else { launcher.disable() };
    result.map_err(|e| e.to_string())?;
    Ok(launcher.is_enabled().unwrap_or(enabled))
}

#[tauri::command]
fn pet_visible(app: AppHandle) -> bool {
    app.get_webview_window("main")
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(true)
}

#[tauri::command]
fn set_pet_visible(app: AppHandle, visible: bool) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = if visible { window.show() } else { window.hide() };
    }
}

#[tauri::command]
fn open_repo() {
    const URL: &str = "https://github.com/jiayan-liu/pixkin";
    #[cfg(target_os = "windows")]
    let _ = std::process::Command::new("explorer").arg(URL).spawn();
    #[cfg(target_os = "macos")]
    let _ = std::process::Command::new("open").arg(URL).spawn();
    #[cfg(target_os = "linux")]
    let _ = std::process::Command::new("xdg-open").arg(URL).spawn();
}

#[tauri::command]
fn quit(app: AppHandle) {
    app.exit(0);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .invoke_handler(tauri::generate_handler![
            get_autostart,
            set_autostart,
            pet_visible,
            set_pet_visible,
            open_repo,
            quit,
            ledges::window_tops
        ])
        .setup(|app| {
            let settings = MenuItem::with_id(app, "settings", "设置…  Settings", true, None::<&str>)?;
            let toggle = MenuItem::with_id(app, "toggle", "显示 / 隐藏  Show / Hide", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "退出  Quit", true, None::<&str>)?;
            let menu = Menu::with_items(
                app,
                &[&settings, &toggle, &PredefinedMenuItem::separator(app)?, &quit],
            )?;

            TrayIconBuilder::with_id("pixkin-tray")
                .icon(app.default_window_icon().cloned().expect("missing app icon"))
                .tooltip("Pixkin")
                .menu(&menu)
                // left click opens settings, right click shows the menu
                .show_menu_on_left_click(false)
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        open_settings(tray.app_handle());
                    }
                })
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "settings" => open_settings(app),
                    "toggle" => toggle_pet(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .build(app)?;

            Ok(())
        })
        .on_window_event(|window, event| {
            // closing the settings window only hides it, so the pet keeps running
            if window.label() == "settings" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running Pixkin");
}

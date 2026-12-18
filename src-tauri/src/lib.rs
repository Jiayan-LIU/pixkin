mod bridge;
mod input;

use std::sync::{mpsc, Arc, Mutex};
use std::time::Duration;
use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    webview::{Color, PageLoadEvent},
    AppHandle, Emitter, Manager, RunEvent, State, Theme, WebviewWindow, WebviewWindowBuilder,
};
mod ledges;

use tauri_plugin_autostart::{MacosLauncher, ManagerExt};

fn show_pet(window: &WebviewWindow) {
    let _ = window.unminimize();
    let _ = window.show();
}

fn is_pet_visible(window: &WebviewWindow) -> bool {
    window.is_visible().unwrap_or(true) && !window.is_minimized().unwrap_or(false)
}

fn toggle_pet(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        if is_pet_visible(&window) {
            let _ = window.hide();
        } else {
            show_pet(&window);
        }
    }
}

fn build_settings(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|w| w.label == "settings")
        .ok_or(tauri::Error::WindowNotFound)?;
    let background = match app.get_webview_window("main").and_then(|w| w.theme().ok()) {
        Some(Theme::Dark) => Color(0x23, 0x21, 0x1f, 255),
        _ => Color(0xf6, 0xf1, 0xe8, 255),
    };
    let (loaded, ready) = mpsc::channel();
    let window = WebviewWindowBuilder::from_config(app, config)?
        .background_color(background)
        .on_page_load(move |_, payload| {
            if matches!(payload.event(), PageLoadEvent::Finished) {
                let _ = loaded.send(());
            }
        })
        .build()?;
    // Show the themed background if navigation stalls.
    let _ = ready.recv_timeout(Duration::from_secs(3));
    Ok(window)
}

fn open_settings(app: &AppHandle) {
    static OPENING: Mutex<()> = Mutex::new(());
    let app = app.clone();
    // WebView2 creation and the load wait must stay off the UI thread.
    tauri::async_runtime::spawn_blocking(move || {
        let Ok(_guard) = OPENING.try_lock() else {
            return;
        };
        let window = if let Some(window) = app.get_webview_window("settings") {
            let _ = window.unminimize();
            window
        } else {
            match build_settings(&app) {
                Ok(window) => window,
                Err(e) => {
                    eprintln!("pixkin: could not open settings: {e}");
                    return;
                }
            }
        };
        let _ = window.show();
        let _ = window.set_focus();
    });
}

#[tauri::command]
fn show_settings(app: AppHandle) {
    open_settings(&app);
}

#[tauri::command]
fn set_pet_bounds(
    window: tauri::WebviewWindow,
    x: i32,
    y: i32,
    width: i32,
    height: i32,
) -> Result<(), String> {
    if window.label() != "main" || width <= 0 || height <= 0 {
        return Err("Invalid pet window bounds".into());
    }
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            SetWindowPos, SWP_NOACTIVATE, SWP_NOZORDER,
        };

        let hwnd = window.hwnd().map_err(|e| e.to_string())?;
        // Move and resize the same undecorated window in one physical-pixel update.
        let ok = unsafe {
            SetWindowPos(
                hwnd.0,
                std::ptr::null_mut(),
                x,
                y,
                width,
                height,
                SWP_NOACTIVATE | SWP_NOZORDER,
            )
        };
        if ok == 0 {
            return Err(std::io::Error::last_os_error().to_string());
        }
    }
    #[cfg(not(windows))]
    {
        window
            .set_size(tauri::PhysicalSize::new(width as u32, height as u32))
            .map_err(|e| e.to_string())?;
        window
            .set_position(tauri::PhysicalPosition::new(x, y))
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn primary_button_down() -> Option<bool> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::{
            Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON, VK_RBUTTON},
            WindowsAndMessaging::{GetSystemMetrics, SM_SWAPBUTTON},
        };

        // GetAsyncKeyState reports physical buttons. Only the high bit means held.
        let swapped = unsafe { GetSystemMetrics(SM_SWAPBUTTON) != 0 };
        let button = if swapped { VK_RBUTTON } else { VK_LBUTTON };
        Some(unsafe { GetAsyncKeyState(i32::from(button)) < 0 })
    }
    #[cfg(not(windows))]
    {
        None
    }
}

#[tauri::command]
fn idle_seconds() -> u64 {
    #[cfg(windows)]
    {
        use windows_sys::Win32::{
            System::SystemInformation::GetTickCount,
            UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO},
        };

        let mut input = LASTINPUTINFO {
            cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
            dwTime: 0,
        };
        // Both timestamps are 32-bit milliseconds and wrap together.
        unsafe {
            if GetLastInputInfo(&mut input) != 0 {
                return u64::from(GetTickCount().wrapping_sub(input.dwTime)) / 1000;
            }
        }
    }
    0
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
        .is_some_and(|w| is_pet_visible(&w))
}

#[tauri::command]
fn set_pet_visible(app: AppHandle, visible: bool) {
    if let Some(window) = app.get_webview_window("main") {
        if visible {
            show_pet(&window);
        } else {
            let _ = window.hide();
        }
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

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct PetReport {
    pet: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    style: String,
    action: String,
}

// The frontend reports what the pet looks like and what it is doing; GET /v1/pet serves it.
#[tauri::command]
fn report_pet_state(bridge: State<'_, Arc<bridge::Bridge>>, state: PetReport) {
    bridge.report(&state.pet, &state.name, &state.style, &state.action);
}

fn bridge_file(app: &AppHandle) -> Option<std::path::PathBuf> {
    app.path().app_data_dir().ok().map(|d| d.join("bridge.json"))
}

// Start the local HTTP bridge for analogg. Failure only disables the bridge, never the pet.
fn start_bridge(app: &AppHandle) {
    let handle = app.clone();
    let b = Arc::new(bridge::Bridge::new(env!("CARGO_PKG_VERSION"), move |event| {
        let _ = match event {
            bridge::Event::Agents(a) => handle.emit_to(
                "main",
                "pixkin://agents",
                serde_json::json!({
                    "waiting": a.waiting, "error": a.error, "done": a.done, "idle": a.idle, "source": a.source
                }),
            ),
            bridge::Event::Summon => handle.emit_to("main", "pixkin://summon", ()),
        };
    }));
    app.manage(b.clone());
    let (listener, port) = match bridge::bind() {
        Ok(v) => v,
        Err(e) => {
            eprintln!("pixkin: bridge disabled, could not bind a port: {e}");
            return;
        }
    };
    if let Some(file) = bridge_file(app) {
        if let Some(dir) = file.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        if let Err(e) = std::fs::write(&file, bridge::discovery_json(port, std::process::id())) {
            eprintln!("pixkin: could not write {}: {e}", file.display());
        }
    }
    let _ = std::thread::Builder::new()
        .name("pixkin-bridge".into())
        .spawn(move || bridge::serve(listener, b));
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _, _| {
        if let Some(window) = app.get_webview_window("main") {
            show_pet(&window);
            let _ = app.emit_to("main", "pixkin://recall", ());
        }
        open_settings(app);
    }));
    builder
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            show_settings,
            set_pet_bounds,
            primary_button_down,
            idle_seconds,
            get_autostart,
            set_autostart,
            pet_visible,
            set_pet_visible,
            open_repo,
            quit,
            ledges::window_tops,
            report_pet_state,
            input::set_input_reactions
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

            start_bridge(app.handle());

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Pixkin")
        .run(|app, event| match event {
            // Explicit Quit supplies an exit code.
            RunEvent::ExitRequested { code: None, api, .. } => api.prevent_exit(),
            RunEvent::Exit => {
                if let Some(file) = bridge_file(app) {
                    let pid = std::fs::read(&file)
                        .ok()
                        .and_then(|data| serde_json::from_slice::<serde_json::Value>(&data).ok())
                        .and_then(|info| info["pid"].as_u64());
                    if pid == Some(u64::from(std::process::id())) {
                        let _ = std::fs::remove_file(file);
                    }
                }
            }
            _ => {}
        });
}

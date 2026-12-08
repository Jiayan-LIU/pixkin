use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem, Submenu},
    tray::TrayIconBuilder,
    AppHandle, Emitter, Manager,
};

/// Pets shown in the tray menu: (id, name). Vector (desktop style) first, then
/// the HD pixel samples, then the analogg mono candidates.
const PETS: &[(&str, &str)] = &[
    ("v-bat", "蝙蝠"),
    ("v-penguin", "企鹅"),
    ("v-pirate", "海盗"),
    ("v-fish", "鱼"),
    ("hd-bat", "蝙蝠 · 高清像素"),
    ("hd-penguin", "企鹅 · 高清像素"),
    ("hd-pirate", "海盗 · 高清像素"),
    ("hd-fish", "鱼 · 高清像素"),
    ("robot", "机器人"),
    ("astro", "宇航员"),
    ("ghost", "幽灵"),
    ("frog", "青蛙"),
    ("octo", "章鱼"),
    ("pirate", "海盗"),
    ("cat", "猫"),
    ("dog", "狗"),
    ("fish", "简笔画鱼"),
    ("duck", "鸭子"),
    ("penguin", "企鹅"),
    ("dino", "恐龙"),
    ("bird", "鸟"),
    ("rabbit", "兔子"),
    ("turtle", "乌龟"),
    ("snail", "蜗牛"),
    ("bat", "蝙蝠"),
    ("crab", "螃蟹"),
    ("mush", "蘑菇"),
    ("cactus", "仙人掌"),
    ("whale", "小鲸鱼"),
];
const SHORTLIST: usize = 4;

const SIZES: &[(&str, &str)] = &[
    ("small", "小（和 analogg 真机一样大）"),
    ("medium", "中"),
    ("large", "大"),
];

fn toggle_pet(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        if window.is_visible().unwrap_or(true) {
            let _ = window.hide();
        } else {
            let _ = window.show();
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let pet_menu = Submenu::with_id(app, "pets", "换形象  Pet", true)?;
            for (i, (id, name)) in PETS.iter().enumerate() {
                if i == SHORTLIST || i == SHORTLIST * 2 {
                    pet_menu.append(&PredefinedMenuItem::separator(app)?)?;
                }
                pet_menu.append(&MenuItem::with_id(app, format!("pet:{id}"), *name, true, None::<&str>)?)?;
            }

            let size_menu = Submenu::with_id(app, "sizes", "大小  Size", true)?;
            for (id, name) in SIZES {
                size_menu.append(&MenuItem::with_id(app, format!("size:{id}"), *name, true, None::<&str>)?)?;
            }

            let toggle = MenuItem::with_id(app, "toggle", "显示 / 隐藏  Show / Hide", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "退出  Quit", true, None::<&str>)?;
            let menu = Menu::with_items(
                app,
                &[
                    &pet_menu,
                    &size_menu,
                    &PredefinedMenuItem::separator(app)?,
                    &toggle,
                    &PredefinedMenuItem::separator(app)?,
                    &quit,
                ],
            )?;

            TrayIconBuilder::with_id("pixkin-tray")
                .icon(app.default_window_icon().cloned().expect("missing app icon"))
                .tooltip("Pixkin")
                .menu(&menu)
                .show_menu_on_left_click(true)
                .on_menu_event(|app, event| {
                    let id = event.id.as_ref();
                    if let Some(pet) = id.strip_prefix("pet:") {
                        let _ = app.emit("pixkin://pet", pet);
                    } else if let Some(size) = id.strip_prefix("size:") {
                        let _ = app.emit("pixkin://size", size);
                    } else {
                        match id {
                            "toggle" => toggle_pet(app),
                            "quit" => app.exit(0),
                            _ => {}
                        }
                    }
                })
                .build(app)?;

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Pixkin");
}

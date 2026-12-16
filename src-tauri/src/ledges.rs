//! Other apps' windows, so the pet can sit on top of them.
//!
//! `window_tops` returns every normal, visible top-level window of other apps,
//! front-most first, with its visible frame in physical screen pixels.
//! On other systems it returns an empty list (the pet just stays on the taskbar).

use serde::Serialize;

#[derive(Serialize, Clone, Debug)]
pub struct WinRect {
    /// stable id for as long as the window exists (the HWND)
    pub id: i64,
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

#[tauri::command]
pub fn window_tops() -> Vec<WinRect> {
    imp::list()
}

#[cfg(windows)]
mod imp {
    use super::WinRect;
    use windows_sys::core::BOOL;
    use windows_sys::Win32::Foundation::{HWND, LPARAM, RECT};
    use windows_sys::Win32::Graphics::Dwm::{
        DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetClassNameW, GetWindowLongW, GetWindowRect, GetWindowTextLengthW,
        GetWindowTextW, GetWindowThreadProcessId, IsIconic, IsWindowVisible, GWL_EXSTYLE, WS_EX_NOACTIVATE,
        WS_EX_TOOLWINDOW, WS_EX_TRANSPARENT,
    };

    struct Ctx {
        own_pid: u32,
        out: Vec<WinRect>,
    }

    // Shell windows that look like normal windows but are really the desktop / taskbar.
    const SKIP_CLASSES: &[&str] = &[
        "Progman",
        "WorkerW",
        "Shell_TrayWnd",
        "Shell_SecondaryTrayWnd",
        "Windows.UI.Core.CoreWindow",
    ];

    unsafe fn class_name(hwnd: HWND) -> String {
        let mut buf = [0u16; 128];
        let n = GetClassNameW(hwnd, buf.as_mut_ptr(), buf.len() as i32);
        String::from_utf16_lossy(&buf[..n.max(0) as usize])
    }

    unsafe fn frame(hwnd: HWND) -> Option<RECT> {
        let mut r: RECT = std::mem::zeroed();
        // the visible frame, without Windows 10/11's invisible resize border
        let hr = DwmGetWindowAttribute(
            hwnd,
            DWMWA_EXTENDED_FRAME_BOUNDS as u32,
            &mut r as *mut RECT as *mut _,
            std::mem::size_of::<RECT>() as u32,
        );
        if hr < 0 && GetWindowRect(hwnd, &mut r) == 0 {
            return None;
        }
        Some(r)
    }

    unsafe extern "system" fn visit(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let ctx = &mut *(lparam as *mut Ctx);
        if IsWindowVisible(hwnd) == 0 || IsIconic(hwnd) != 0 {
            return 1;
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, &mut pid);
        if pid == ctx.own_pid {
            return 1;
        }
        let ex = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
        if ex & (WS_EX_TOOLWINDOW | WS_EX_TRANSPARENT | WS_EX_NOACTIVATE) != 0 {
            return 1;
        }
        if GetWindowTextLengthW(hwnd) == 0 {
            return 1; // untitled helper windows (overlays, popups…)
        }
        let class = class_name(hwnd);
        if SKIP_CLASSES.contains(&class.as_str()) {
            return 1;
        }
        // Another Pixkin pet need not have WS_EX_TRANSPARENT.
        if class == "Tauri Window" {
            let mut title = [0u16; 8];
            let n = GetWindowTextW(hwnd, title.as_mut_ptr(), title.len() as i32);
            if n == 6 && title[..6].iter().copied().eq("Pixkin".encode_utf16()) {
                return 1;
            }
        }
        // windows on other virtual desktops and suspended store apps are "cloaked"
        let mut cloaked = 0u32;
        let hr = DwmGetWindowAttribute(
            hwnd,
            DWMWA_CLOAKED as u32,
            &mut cloaked as *mut u32 as *mut _,
            std::mem::size_of::<u32>() as u32,
        );
        if hr >= 0 && cloaked != 0 {
            return 1;
        }
        if let Some(r) = frame(hwnd) {
            if r.right - r.left >= 80 && r.bottom - r.top >= 40 {
                ctx.out.push(WinRect {
                    id: hwnd as isize as i64,
                    left: r.left,
                    top: r.top,
                    right: r.right,
                    bottom: r.bottom,
                });
            }
        }
        1
    }

    pub fn list() -> Vec<WinRect> {
        let mut ctx = Ctx {
            own_pid: std::process::id(),
            out: Vec::new(),
        };
        // EnumWindows walks top-level windows in Z order, front-most first.
        unsafe {
            EnumWindows(Some(visit), &mut ctx as *mut Ctx as LPARAM);
        }
        ctx.out
    }
}

#[cfg(not(windows))]
mod imp {
    pub fn list() -> Vec<super::WinRect> {
        Vec::new()
    }
}

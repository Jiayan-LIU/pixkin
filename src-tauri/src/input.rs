//! "You just typed / clicked", so the pet can tap along (like Bongo Cat).
//!
//! On Windows this installs low-level keyboard and mouse hooks on their own thread.
//! The hooks only count *that* a key or mouse button went down. They never keep or
//! send which key it was or where the mouse was. Held keys (auto-repeat) count once.
//! Counts are batched and sent to the pet window as `pixkin://input` `{ keys, clicks }`,
//! at most about 25 times a second, and nothing at all while you are not typing.
//!
//! The hooks exist only while the setting is on: turning it off removes them.

use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::mpsc::{sync_channel, Receiver, SyncSender};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;
use tauri::{AppHandle, Emitter};

static KEYS: AtomicU32 = AtomicU32::new(0);
static CLICKS: AtomicU32 = AtomicU32::new(0);
static WAKE: OnceLock<SyncSender<()>> = OnceLock::new();
/// The hook thread's id while the hooks are installed.
static HOOKS: Mutex<Option<u32>> = Mutex::new(None);

const BATCH: Duration = Duration::from_millis(40);

fn notify() {
    if let Some(tx) = WAKE.get() {
        let _ = tx.try_send(()); // a wake-up is already pending: the batch picks this up too
    }
}

fn forward(app: AppHandle, rx: Receiver<()>) {
    while rx.recv().is_ok() {
        std::thread::sleep(BATCH);
        let keys = KEYS.swap(0, Ordering::Relaxed);
        let clicks = CLICKS.swap(0, Ordering::Relaxed);
        if keys > 0 || clicks > 0 {
            let _ = app.emit_to(
                "main",
                "pixkin://input",
                serde_json::json!({ "keys": keys, "clicks": clicks }),
            );
        }
    }
}

/// Turn the global key/click signal on or off. Returns whether it is on now
/// (always false where it is not supported).
#[tauri::command]
pub fn set_input_reactions(app: AppHandle, enabled: bool) -> bool {
    WAKE.get_or_init(|| {
        let (tx, rx) = sync_channel(1);
        let _ = std::thread::Builder::new()
            .name("pixkin-input-events".into())
            .spawn(move || forward(app, rx));
        tx
    });
    let mut hooks = HOOKS.lock().unwrap_or_else(|e| e.into_inner());
    if enabled {
        if hooks.is_none() {
            *hooks = imp::start();
        }
    } else if let Some(thread) = hooks.take() {
        imp::stop(thread);
    }
    hooks.is_some()
}

#[cfg(windows)]
mod imp {
    use super::{notify, CLICKS, KEYS};
    use std::sync::atomic::{AtomicU64, Ordering};
    use windows_sys::Win32::Foundation::{LPARAM, LRESULT, WPARAM};
    use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows_sys::Win32::System::Threading::GetCurrentThreadId;
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CallNextHookEx, DispatchMessageW, GetMessageW, PeekMessageW, PostThreadMessageW,
        SetWindowsHookExW, TranslateMessage, UnhookWindowsHookEx, HC_ACTION, KBDLLHOOKSTRUCT, MSG,
        PM_NOREMOVE, WH_KEYBOARD_LL, WH_MOUSE_LL, WM_KEYDOWN, WM_KEYUP, WM_LBUTTONDOWN,
        WM_MBUTTONDOWN, WM_QUIT, WM_RBUTTONDOWN, WM_SYSKEYDOWN, WM_SYSKEYUP, WM_XBUTTONDOWN,
    };

    /// Keys currently held, by virtual-key code, so auto-repeat counts once.
    /// Only the hook thread touches this.
    static HELD: [AtomicU64; 4] = [const { AtomicU64::new(0) }; 4];

    fn held(vk: u32, down: bool) -> bool {
        let (word, bit) = ((vk as usize / 64) & 3, 1u64 << (vk % 64));
        let was = if down {
            HELD[word].fetch_or(bit, Ordering::Relaxed)
        } else {
            HELD[word].fetch_and(!bit, Ordering::Relaxed)
        };
        was & bit != 0
    }

    unsafe extern "system" fn keyboard(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
        if code == HC_ACTION as i32 {
            let vk = (*(lparam as *const KBDLLHOOKSTRUCT)).vkCode;
            match wparam as u32 {
                WM_KEYDOWN | WM_SYSKEYDOWN => {
                    if !held(vk, true) {
                        KEYS.fetch_add(1, Ordering::Relaxed);
                        notify();
                    }
                }
                WM_KEYUP | WM_SYSKEYUP => {
                    held(vk, false);
                }
                _ => {}
            }
        }
        CallNextHookEx(std::ptr::null_mut(), code, wparam, lparam)
    }

    unsafe extern "system" fn mouse(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
        if code == HC_ACTION as i32
            && matches!(
                wparam as u32,
                WM_LBUTTONDOWN | WM_RBUTTONDOWN | WM_MBUTTONDOWN | WM_XBUTTONDOWN
            )
        {
            CLICKS.fetch_add(1, Ordering::Relaxed);
            notify();
        }
        CallNextHookEx(std::ptr::null_mut(), code, wparam, lparam)
    }

    /// Install both hooks on a new thread that pumps their messages.
    /// Returns that thread's id, or None if the hooks could not be installed.
    pub fn start() -> Option<u32> {
        let (tx, rx) = std::sync::mpsc::channel();
        std::thread::Builder::new()
            .name("pixkin-input".into())
            .spawn(move || unsafe {
                let mut msg: MSG = std::mem::zeroed();
                // Create this thread's message queue before anyone can post WM_QUIT to it.
                PeekMessageW(&mut msg, std::ptr::null_mut(), 0, 0, PM_NOREMOVE);
                let module = GetModuleHandleW(std::ptr::null());
                let kb = SetWindowsHookExW(WH_KEYBOARD_LL, Some(keyboard), module, 0);
                let ms = SetWindowsHookExW(WH_MOUSE_LL, Some(mouse), module, 0);
                if kb.is_null() && ms.is_null() {
                    let _ = tx.send(None);
                    return;
                }
                let _ = tx.send(Some(GetCurrentThreadId()));
                // Low-level hooks run inside this loop, so keep it doing nothing else.
                while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
                    TranslateMessage(&msg);
                    DispatchMessageW(&msg);
                }
                if !kb.is_null() {
                    UnhookWindowsHookEx(kb);
                }
                if !ms.is_null() {
                    UnhookWindowsHookEx(ms);
                }
                for word in &HELD {
                    word.store(0, Ordering::Relaxed);
                }
            })
            .ok()?;
        rx.recv().ok().flatten()
    }

    pub fn stop(thread: u32) {
        unsafe {
            PostThreadMessageW(thread, WM_QUIT, 0, 0);
        }
    }
}

#[cfg(not(windows))]
mod imp {
    pub fn start() -> Option<u32> {
        None
    }
    pub fn stop(_thread: u32) {}
}

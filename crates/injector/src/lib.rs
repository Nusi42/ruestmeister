//! Runtime DLL injection into the game process.
//!
//! This is the first layer of the "no game-folder files" deployment route: get
//! a DLL of our choosing loaded into a running `Raid.exe` on demand, instead of
//! a BepInEx doorstop sitting next to the executable. It performs the classic
//! `LoadLibraryW` remote-thread injection.
//!
//! **This layer only gets a native DLL loaded.** Making that DLL host a .NET
//! runtime and initialize Il2CppInterop (so our managed bridge can run) is the
//! job of `crates/clrhost-payload`.

use std::os::windows::ffi::OsStrExt;
use std::path::Path;
use std::time::{Duration, Instant};

use windows::core::{s, w, BOOL};
use windows::Win32::Foundation::{CloseHandle, HANDLE, HWND, LPARAM, TRUE};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Module32FirstW, Module32NextW, Process32FirstW, Process32NextW,
    MODULEENTRY32W, PROCESSENTRY32W, TH32CS_SNAPMODULE, TH32CS_SNAPPROCESS,
};
use windows::Win32::System::LibraryLoader::{GetModuleHandleW, GetProcAddress};
use windows::Win32::System::Memory::{VirtualAllocEx, MEM_COMMIT, MEM_RESERVE, PAGE_READWRITE};
use windows::Win32::System::Threading::{
    CreateRemoteThread, OpenProcess, WaitForSingleObject, LPTHREAD_START_ROUTINE,
    PROCESS_ALL_ACCESS,
};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetWindowThreadProcessId, IsWindowVisible,
};

#[derive(Debug, thiserror::Error)]
pub enum InjectError {
    #[error("process '{0}' is not running")]
    ProcessNotFound(String),
    #[error("dll not found: {0}")]
    DllNotFound(String),
    #[error("win32 {op} failed: {source}")]
    Win32 {
        op: &'static str,
        #[source]
        source: windows::core::Error,
    },
    #[error("{0}")]
    Other(&'static str),
}

fn win32(op: &'static str, source: windows::core::Error) -> InjectError {
    InjectError::Win32 { op, source }
}

/// PID of the first running process whose executable name matches `exe_name`,
/// if any — see [`find_processes`].
pub fn find_process(exe_name: &str) -> Option<u32> {
    find_processes(exe_name).into_iter().next()
}

/// PIDs of every running process whose executable name matches `exe_name`
/// (case-insensitive, e.g. `"Raid.exe"`).
///
/// A process with no threads is skipped: it has already exited and only
/// lingers because another process still holds a handle to it (Cloudflare
/// WARP's `warp-svc.exe` was caught holding a dead `Raid.exe` that way). The
/// snapshot still lists such a zombie under its old name, and it can never
/// be opened, killed, injected or put a window up — taking it for the game
/// made attaching fail on access denied and a cold start wait out the whole
/// window timeout while the real game sat next to it.
pub fn find_processes(exe_name: &str) -> Vec<u32> {
    let mut pids = Vec::new();
    unsafe {
        let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
            return pids;
        };
        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };

        if Process32FirstW(snapshot, &mut entry).is_ok() {
            loop {
                let len =
                    entry.szExeFile.iter().position(|&c| c == 0).unwrap_or(entry.szExeFile.len());
                let name = String::from_utf16_lossy(&entry.szExeFile[..len]);
                if entry.cntThreads > 0 && name.eq_ignore_ascii_case(exe_name) {
                    pids.push(entry.th32ProcessID);
                }
                if Process32NextW(snapshot, &mut entry).is_err() {
                    break;
                }
            }
        }
        let _ = CloseHandle(snapshot);
    }
    pids
}

/// Whether `pid` has already loaded a module whose file name is `module_name`
/// (case-insensitive, e.g. `"ruestmeister_Payload.dll"`).
///
/// This is what makes a *second* injection attempt answerable instead of
/// merely slow. `LoadLibraryW` on an already-loaded DLL only bumps its
/// refcount — `DllMain` does not run a second time — so re-injecting a
/// payload that is already in the process does exactly nothing, and the
/// caller would go on to wait out its whole bridge timeout for a bridge that
/// was never going to appear. Asking first turns that into an immediate,
/// explainable answer.
///
/// A process we cannot snapshot (access denied, or it exited between calls)
/// reads as `false`: "not known to be loaded" is the safe answer, since it
/// only costs an injection attempt that would itself fail loudly.
pub fn has_module(pid: u32, module_name: &str) -> bool {
    unsafe {
        // TH32CS_SNAPMODULE is documented to fail transiently while the target
        // is still mapping its modules; the caller treats false as "unknown",
        // so a miss here degrades to trying the injection rather than lying.
        let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPMODULE, pid) else {
            return false;
        };
        let mut entry = MODULEENTRY32W {
            dwSize: std::mem::size_of::<MODULEENTRY32W>() as u32,
            ..Default::default()
        };

        let mut found = false;
        if Module32FirstW(snapshot, &mut entry).is_ok() {
            loop {
                let len =
                    entry.szModule.iter().position(|&c| c == 0).unwrap_or(entry.szModule.len());
                let name = String::from_utf16_lossy(&entry.szModule[..len]);
                if name.eq_ignore_ascii_case(module_name) {
                    found = true;
                    break;
                }
                if Module32NextW(snapshot, &mut entry).is_err() {
                    break;
                }
            }
        }
        let _ = CloseHandle(snapshot);
        found
    }
}

/// Whether the process has a visible top-level window right now — the same
/// readiness proxy [`wait_for_new_window`] polls for, asked once.
///
/// Lets a caller skip a settle it does not need: a game that has been up for
/// minutes is already past il2cpp initialization, and paying a fixed delay
/// designed for a cold start is pure latency.
pub fn has_visible_window(pid: u32) -> bool {
    let mut ctx = FindWindow { pid, found: false, hwnd: 0 };
    unsafe {
        let _ = EnumWindows(Some(enum_window_cb), LPARAM(&mut ctx as *mut _ as isize));
    }
    ctx.found
}

/// Whether Windows lets us into the process at all. A game started by a program
/// that runs as administrator runs as one too, and refuses an app that does
/// not: it can be neither injected nor closed from here.
pub fn can_open(pid: u32) -> bool {
    unsafe { OpenProcess(PROCESS_ALL_ACCESS, false, pid).map(|h| drop(CloseHandle(h))).is_ok() }
}

/// Injects `dll_path` into the process with the given `pid` via a remote
/// `LoadLibraryW` call, and waits for the load to complete.
pub fn inject_dll(pid: u32, dll_path: &Path) -> Result<(), InjectError> {
    if !dll_path.exists() {
        return Err(InjectError::DllNotFound(dll_path.display().to_string()));
    }

    // NUL-terminated wide path to write into the target's address space.
    let wide: Vec<u16> = dll_path.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
    let byte_len = wide.len() * std::mem::size_of::<u16>();

    unsafe {
        let process =
            OpenProcess(PROCESS_ALL_ACCESS, false, pid).map_err(|e| win32("OpenProcess", e))?;

        let result = inject_into(process, &wide, byte_len);
        let _ = CloseHandle(process);
        result
    }
}

/// Injects into a process the caller already found by name.
pub fn inject_into_process(exe_name: &str, dll_path: &Path) -> Result<(), InjectError> {
    let pid =
        find_process(exe_name).ok_or_else(|| InjectError::ProcessNotFound(exe_name.to_owned()))?;
    inject_dll(pid, dll_path)
}

struct FindWindow {
    pid: u32,
    found: bool,
    /// The handle of the window found, as a plain integer so a caller on a
    /// different `windows` crate version can still take it.
    hwnd: isize,
}

unsafe extern "system" fn enum_window_cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
    let ctx = &mut *(lparam.0 as *mut FindWindow);
    let mut win_pid = 0u32;
    GetWindowThreadProcessId(hwnd, Some(&mut win_pid));
    if win_pid == ctx.pid && IsWindowVisible(hwnd).as_bool() {
        ctx.found = true;
        ctx.hwnd = hwnd.0 as isize;
        return BOOL(0); // stop enumeration
    }
    TRUE
}

/// The process's visible top-level window, as a raw handle — what a
/// screenshot draws from. `None` while it has none.
pub fn visible_window(pid: u32) -> Option<isize> {
    let mut ctx = FindWindow { pid, found: false, hwnd: 0 };
    unsafe {
        let _ = EnumWindows(Some(enum_window_cb), LPARAM(&mut ctx as *mut _ as isize));
    }
    ctx.found.then_some(ctx.hwnd)
}

/// Waits until a process named `exe_name` that is not one of `known` has a
/// visible top-level window — a reliable proxy for "Unity/il2cpp is initialized and rendering", which is
/// when it is safe to inject a CLR host. Returns the pid once ready, or `None`
/// on timeout.
pub fn wait_for_new_window(exe_name: &str, known: &[u32], timeout: Duration) -> Option<u32> {
    let start = Instant::now();
    loop {
        let new = find_processes(exe_name).into_iter().filter(|pid| !known.contains(pid));
        if let Some(pid) = new.into_iter().find(|&pid| has_visible_window(pid)) {
            return Some(pid);
        }
        if start.elapsed() >= timeout {
            return None;
        }
        std::thread::sleep(Duration::from_millis(500));
    }
}

/// Waits until the process `pid` has a visible top-level window. `false` on
/// timeout.
pub fn wait_for_window(pid: u32, timeout: Duration) -> bool {
    let start = Instant::now();
    while !has_visible_window(pid) {
        if start.elapsed() >= timeout {
            return false;
        }
        std::thread::sleep(Duration::from_millis(500));
    }
    true
}

unsafe fn inject_into(
    process: HANDLE,
    wide_path: &[u16],
    byte_len: usize,
) -> Result<(), InjectError> {
    // Allocate space in the target and write the DLL path there.
    let remote = VirtualAllocEx(process, None, byte_len, MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE);
    if remote.is_null() {
        return Err(InjectError::Other("VirtualAllocEx returned null"));
    }

    let mut written = 0usize;
    windows::Win32::System::Diagnostics::Debug::WriteProcessMemory(
        process,
        remote,
        wide_path.as_ptr() as *const _,
        byte_len,
        Some(&mut written),
    )
    .map_err(|e| win32("WriteProcessMemory", e))?;

    // kernel32 is mapped at the same base in every process on a session, so
    // LoadLibraryW's address here is valid in the target too.
    let kernel32 =
        GetModuleHandleW(w!("kernel32.dll")).map_err(|e| win32("GetModuleHandleW", e))?;
    let load_library = GetProcAddress(kernel32, s!("LoadLibraryW"))
        .ok_or(InjectError::Other("LoadLibraryW not found in kernel32"))?;
    // A FARPROC to a thread-start signature: the cast Win32 requires to
    // hand LoadLibraryW to CreateRemoteThread. Annotated both ways so the
    // reinterpretation is spelled out rather than inferred.
    let start: LPTHREAD_START_ROUTINE = Some(std::mem::transmute::<
        unsafe extern "system" fn() -> isize,
        unsafe extern "system" fn(*mut std::ffi::c_void) -> u32,
    >(load_library));

    let thread = CreateRemoteThread(process, None, 0, start, Some(remote), 0, None)
        .map_err(|e| win32("CreateRemoteThread", e))?;

    // Wait (bounded) for LoadLibraryW to run in the target.
    WaitForSingleObject(thread, Duration::from_secs(15).as_millis() as u32);
    let _ = CloseHandle(thread);
    Ok(())
}

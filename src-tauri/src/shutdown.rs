//! Shutting the PC down at a run's end, through Windows' `InitiateShutdownW`.
//! It needs no admin rights: every user at the PC holds the shutdown
//! privilege, but a process has to switch it on for itself first.

use appconfig::{app_messages, err_msg, internal};
use windows::core::{Error, Owned, Result, PCWSTR};
use windows::Win32::Foundation::{
    GetLastError, ERROR_MACHINE_LOCKED, ERROR_SUCCESS, HANDLE, WIN32_ERROR,
};
use windows::Win32::Security::{
    AdjustTokenPrivileges, LookupPrivilegeValueW, LUID_AND_ATTRIBUTES, SE_PRIVILEGE_ENABLED,
    SE_SHUTDOWN_NAME, TOKEN_ADJUST_PRIVILEGES, TOKEN_PRIVILEGES, TOKEN_QUERY,
};
use windows::Win32::System::Shutdown::{
    InitiateShutdownW, SHTDN_REASON_FLAG_PLANNED, SHTDN_REASON_MAJOR_OTHER,
    SHTDN_REASON_MINOR_OTHER, SHUTDOWN_FLAGS, SHUTDOWN_FORCE_OTHERS, SHUTDOWN_FORCE_SELF,
    SHUTDOWN_POWEROFF,
};
use windows::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

/// Shuts the PC down now; every open program is asked to close. `Ok` says
/// Windows took the request: a program that will not close can still stop it,
/// and nothing reports that.
/// `force_if_locked`: refused because Windows is locked, it is asked once
/// more by force, which closes every program unasked.
pub fn shut_down(force_if_locked: bool) -> Result<()> {
    enable_privilege()?;
    ask(force_if_locked, |flags| {
        // SAFETY: a null machine name is this PC, a null message is none.
        WIN32_ERROR(unsafe {
            InitiateShutdownW(
                PCWSTR::null(),
                PCWSTR::null(),
                0,
                flags,
                SHTDN_REASON_MAJOR_OTHER | SHTDN_REASON_MINOR_OTHER | SHTDN_REASON_FLAG_PLANNED,
            )
        })
    })
}

/// Why Windows refused, as the page says it: a locked Windows is the user's to
/// fix, anything else is not.
pub fn refusal(error: Error) -> String {
    if error == Error::from(ERROR_MACHINE_LOCKED) {
        err_msg(app_messages::SHUTDOWN_LOCKED)
    } else {
        internal(error)
    }
}

/// The plain call, then the forced one only where Windows says it is locked.
fn ask(
    force_if_locked: bool,
    mut initiate: impl FnMut(SHUTDOWN_FLAGS) -> WIN32_ERROR,
) -> Result<()> {
    let mut answer = initiate(SHUTDOWN_POWEROFF);
    if force_if_locked && answer == ERROR_MACHINE_LOCKED {
        log::info!("shutdown refused: Windows is locked; asking again by force");
        answer = initiate(SHUTDOWN_POWEROFF | SHUTDOWN_FORCE_SELF | SHUTDOWN_FORCE_OTHERS);
    }
    answer.ok()
}

/// Switches this process's shutdown privilege on.
fn enable_privilege() -> Result<()> {
    // SAFETY: every pointer is to a local that outlives its call, and the
    // token is owned, so it is closed on every way out.
    unsafe {
        let mut token = Owned::new(HANDLE::default());
        OpenProcessToken(GetCurrentProcess(), TOKEN_ADJUST_PRIVILEGES | TOKEN_QUERY, &mut *token)?;
        let mut wanted = TOKEN_PRIVILEGES {
            PrivilegeCount: 1,
            Privileges: [LUID_AND_ATTRIBUTES {
                Attributes: SE_PRIVILEGE_ENABLED,
                ..Default::default()
            }],
        };
        LookupPrivilegeValueW(PCWSTR::null(), SE_SHUTDOWN_NAME, &mut wanted.Privileges[0].Luid)?;
        AdjustTokenPrivileges(*token, false, Some(&wanted), 0, None, None)?;
        // It succeeds even where the user does not hold the privilege; only
        // the last error tells.
        match GetLastError() {
            ERROR_SUCCESS => Ok(()),
            missing => Err(Error::from(missing)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::Win32::Foundation::ERROR_ACCESS_DENIED;

    /// `ask` against made-up answers: what it asked for, and what came of it.
    /// Nothing here reaches Windows.
    fn asked(force_if_locked: bool, answers: &[WIN32_ERROR]) -> (Vec<SHUTDOWN_FLAGS>, bool) {
        let mut flags = Vec::new();
        let done = ask(force_if_locked, |f| {
            flags.push(f);
            answers[flags.len() - 1]
        });
        (flags, done.is_ok())
    }

    #[test]
    fn only_a_locked_refusal_is_asked_again_by_force() {
        let plain = SHUTDOWN_POWEROFF;
        let forced = SHUTDOWN_POWEROFF | SHUTDOWN_FORCE_SELF | SHUTDOWN_FORCE_OTHERS;
        let locked = ERROR_MACHINE_LOCKED;
        assert_eq!(asked(true, &[ERROR_SUCCESS]), (vec![plain], true));
        assert_eq!(asked(true, &[locked, ERROR_SUCCESS]), (vec![plain, forced], true));
        assert_eq!(asked(true, &[locked, locked]), (vec![plain, forced], false));
        assert_eq!(asked(false, &[locked]), (vec![plain], false));
        assert_eq!(asked(true, &[ERROR_ACCESS_DENIED]), (vec![plain], false));
    }

    #[test]
    fn only_a_locked_windows_is_named_as_the_reason() {
        let said = |e: WIN32_ERROR| refusal(e.ok().unwrap_err());
        assert_eq!(said(ERROR_MACHINE_LOCKED), err_msg(app_messages::SHUTDOWN_LOCKED));
        assert!(said(ERROR_ACCESS_DENIED).contains(app_messages::APP_INTERNAL));
    }

    /// The real privilege, on this test's own process: it shuts nothing down.
    #[test]
    fn the_shutdown_privilege_can_be_switched_on() {
        enable_privilege().expect("a user at the PC holds the shutdown privilege");
    }
}

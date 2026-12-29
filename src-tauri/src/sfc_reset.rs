//! Resetting the embedded Sellfile Creator — clearing the creator's OWN
//! localStorage so it starts as if freshly installed.
//!
//! # Why this is not a two-line command
//!
//! The creator is not a process we spawn. It is one self-contained HTML file
//! framed in an `<iframe>` inside our own webview (`SellfileCreatorPage`,
//! `sfc_html_path`), loaded through Tauri's asset protocol. So there is
//! nothing to kill and restart, and three more obvious routes are all wrong:
//!
//! - **From our own JavaScript.** The frame is a DIFFERENT ORIGIN
//!   (`http://asset.localhost` on Windows, ours is `http://tauri.localhost`), so our
//!   page cannot touch its storage, and SFC exposes no `postMessage` handler
//!   to ask. Verified empirically: both origins really do appear side by side
//!   in the profile's Local Storage leveldb.
//! - **WebView2's own clear API.** `ICoreWebView2Profile2::ClearBrowsingData`
//!   has no per-origin form — in ANY channel, prerelease and experimental
//!   included. Its only granularity is data kind and time range, and it is
//!   documented as clearing "for the user profile on which the method is
//!   called". Even narrowed to the LOCAL_STORAGE kind it would take OUR two
//!   keys with it (the recent colour swatches, the last viewed account).
//! - **Deleting the leveldb off disk.** Blunt (it is one store for every
//!   origin) and unreliable: the files are held open by the running webview.
//!
//! # What this does instead
//!
//! Runs `localStorage.removeItem` inside the creator's OWN frame, over the
//! DevTools protocol, which WebView2 exposes via `CallDevToolsProtocolMethod`.
//! Microsoft documents a cross-origin iframe as a separate attachable target:
//! auto-attach with `flatten`, take the session whose target is the creator,
//! and evaluate in it. The script runs in the creator's origin, so it reaches
//! exactly the creator's data and nothing of ours.
//!
//! Deliberately NOT the protocol's own `Storage.clearDataForOrigin`, which
//! looks tidier and would avoid the attach dance: it silently regressed in
//! WebView2 (WebView2Feedback #5185 — returns success, deletes nothing, no
//! response since March 2025). Evaluating in the frame does not depend on that
//! domain at all. The same report is why this command COUNTS what it removed
//! and reports the count rather than trusting a non-error return: a silent
//! no-op must read as a failure here, not as success.
//!
//! # The creator writes back on the way out
//!
//! Clearing is only half of it. The creator keeps its state in MEMORY and
//! flushes it to storage on `beforeunload` (SFC's `useAutosave`, and the note
//! editor's own handler), so any teardown after the clear hands the dying page
//! one last chance to write everything back — and the reset appears to do
//! nothing.
//!
//! So the script seals the creator's keys against writes BEFORE deleting them.
//! The seal lives as long as the document does, so the flush that fires when
//! the caller drops the frame lands nowhere too.
//!
//! The frame is then REMOUNTED by the caller, on a freshly built launch URL —
//! not reloaded from in here. The creator reads its launch parameters (the
//! account, our port, the name it calls us, simple mode) once at boot, keeps
//! them under its own prefix and strips them from the address bar; a reset
//! deletes those copies, so reloading the stripped URL would bring the creator
//! back having forgotten all of it. `clear_script` carries the detail.
//!
//! The keys are matched by SFC's own prefix, which lives in
//! `shared/app-consts.json` (`SFC_STORAGE_PREFIX`) rather than here, so an SFC
//! rename lands in one file.

use serde::Serialize;

/// What a reset did — the UI needs to tell three outcomes apart, and a bare
/// `Result<(), String>` would flatten two of them into "it worked".
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SfcResetReport {
    /// How many of the creator's keys were removed. Zero on a creator that
    /// never stored anything is honest success; zero on one that did is the
    /// silent-no-op failure mode this whole command is shaped around, which
    /// is why the caller gets the number rather than a bare boolean.
    pub removed: usize,
    /// False when the creator's frame was not open, so there was no target to
    /// attach to and nothing was cleared. The UI opens the page and retries
    /// rather than showing this as an error.
    pub framed: bool,
}

/// The script evaluated INSIDE the creator's frame: seal storage against
/// further writes, then remove every key SFC owns.
///
/// The ORDER of those two is the whole trick, and there is a deliberate third
/// step that does NOT happen here.
///
/// **1. Seal first.** The creator holds its state in memory and writes it back
/// on `beforeunload` — SFC's `useAutosave` flush, and the note editor's own.
/// Any teardown is an unload, so clearing first would hand the dying page one
/// last chance to write everything back from memory, and the reset appears to
/// do nothing. `setItem` is replaced with a no-op for
/// the creator's OWN keys before anything is deleted, so those flushes run and
/// land nowhere.
///
/// Sealing only the creator's prefix, not the whole API: the page shares this
/// origin with nothing of ours, but a blanket seal would be a surprising thing
/// to leave behind if the remount were ever to fail.
///
/// **2. Clear.** Collect first and delete second — `localStorage.key(i)` walks
/// a live collection, so removing during the walk skips entries.
///
/// **3. Nothing else.** The frame is NOT reloaded from here — the caller
/// remounts it with a freshly built launch URL, and that is deliberate.
///
/// The creator reads its launch parameters (the account, our feed's port, the
/// name it calls us, simple mode) from the URL exactly once at boot, PERSISTS
/// them under its own prefix, and strips them from the address bar. A reset
/// deletes those persisted copies along with everything else, so a plain
/// `location.reload()` here would reload a stripped URL against empty storage:
/// the creator would come back having forgotten the account, the port, our
/// name and its view. Only the caller can hand it those
/// again, by mounting a new frame on a new launch URL.
///
/// The seal is what makes that safe. It stays in force for the life of this
/// document, so the unload flush that fires when the caller drops the frame
/// still lands nowhere — the race is closed by the seal, not by who does the
/// tearing down.
fn clear_script(prefix: &str) -> String {
    // The prefix travels as a JSON string LITERAL, never spliced in raw: it
    // comes from a manifest, and a quote in it would otherwise be a syntax
    // error inside someone else's page.
    let prefix = serde_json::to_string(prefix).unwrap_or_else(|_| String::from("\"\""));
    format!(
        "(() => {{\n\
         \x20 try {{\n\
         \x20   const mine = (k) => typeof k === 'string' && k.startsWith({prefix});\n\
         \x20   const store = window.localStorage;\n\
         \x20   const setItem = store.setItem.bind(store);\n\
         \x20   const removeItem = store.removeItem.bind(store);\n\
         \x20   // Seal BEFORE deleting: the unload flush must land nowhere.\n\
         \x20   Storage.prototype.setItem = function (k, v) {{\n\
         \x20     if (this === store && mine(k)) return;\n\
         \x20     return setItem.call(this, k, v);\n\
         \x20   }};\n\
         \x20   const doomed = [];\n\
         \x20   for (let i = 0; i < store.length; i += 1) {{\n\
         \x20     const k = store.key(i);\n\
         \x20     if (mine(k)) doomed.push(k);\n\
         \x20   }}\n\
         \x20   for (const k of doomed) removeItem.call(store, k);\n\
         \x20   // No reload here: the caller remounts on a fresh launch URL,\n\
         \x20   // and the seal above outlives this document either way.\n\
         \x20   return doomed.length;\n\
         \x20 }} catch {{\n\
         \x20   return -1;\n\
         \x20 }}\n\
         }})()"
    )
}

#[cfg(windows)]
mod imp {
    use super::{clear_script, SfcResetReport};
    use std::sync::mpsc;
    use std::sync::{Arc, Mutex};

    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2, ICoreWebView2CallDevToolsProtocolMethodCompletedHandler, ICoreWebView2_11,
    };
    use webview2_com::{
        CallDevToolsProtocolMethodCompletedHandler, CoTaskMemPWSTR,
        DevToolsProtocolEventReceivedEventHandler,
    };
    use windows::core::{Interface, HSTRING, PCWSTR, PWSTR};

    /// Delivers every window message waiting on this thread, then yields it.
    fn pump_messages() {
        use windows::Win32::UI::WindowsAndMessaging::{
            DispatchMessageW, PeekMessageW, TranslateMessage, MSG, PM_REMOVE,
        };
        unsafe {
            let mut msg = MSG::default();
            while PeekMessageW(&mut msg, None, 0, 0, PM_REMOVE).as_bool() {
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        }
        std::thread::yield_now();
    }

    /// A protocol call's completion handler and the end its reply arrives at.
    fn reply_handler() -> (
        ICoreWebView2CallDevToolsProtocolMethodCompletedHandler,
        mpsc::Receiver<Result<String, String>>,
    ) {
        let (tx, rx) = mpsc::channel();
        let handler =
            CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |err, json| {
                let _ = tx.send(match err {
                    Ok(()) => Ok(json),
                    Err(e) => Err(e.to_string()),
                });
                Ok(())
            }));
        (handler, rx)
    }

    /// Waits for a protocol reply WHILE PUMPING the message loop.
    ///
    /// This runs on the UI thread (`with_webview`), and WebView2 delivers its
    /// completion handlers through window messages — so a plain blocking
    /// `recv()` here would deadlock: the reply can only arrive on the very
    /// thread that is asleep waiting for it.
    fn pump<T>(rx: &mpsc::Receiver<T>) -> Option<T> {
        use std::time::{Duration, Instant};
        // A ceiling rather than a forever-wait: a protocol call that never
        // completes must leave the user with a failed reset, not a hung app.
        let deadline = Instant::now() + Duration::from_secs(5);
        loop {
            match rx.try_recv() {
                Ok(v) => return Some(v),
                Err(mpsc::TryRecvError::Disconnected) => return None,
                Err(mpsc::TryRecvError::Empty) => {}
            }
            if Instant::now() > deadline {
                return None;
            }
            pump_messages();
        }
    }

    /// Calls one protocol method on the page itself and waits for its reply.
    fn call(webview: &ICoreWebView2, method: &str, params: &str) -> Result<String, String> {
        let (handler, rx) = reply_handler();
        unsafe {
            webview
                .CallDevToolsProtocolMethod(
                    PCWSTR(HSTRING::from(method).as_ptr()),
                    PCWSTR(HSTRING::from(params).as_ptr()),
                    &handler,
                )
                .map_err(|e| format!("{method}: {e}"))?;
        }
        pump(&rx).ok_or_else(|| format!("{method}: no reply"))?
    }

    /// The same, addressed to one attached SESSION — which is how a
    /// cross-origin frame is reached (`ICoreWebView2_11`).
    fn call_session(
        webview: &ICoreWebView2_11,
        session: &str,
        method: &str,
        params: &str,
    ) -> Result<String, String> {
        let (handler, rx) = reply_handler();
        unsafe {
            webview
                .CallDevToolsProtocolMethodForSession(
                    PCWSTR(HSTRING::from(session).as_ptr()),
                    PCWSTR(HSTRING::from(method).as_ptr()),
                    PCWSTR(HSTRING::from(params).as_ptr()),
                    &handler,
                )
                .map_err(|e| format!("{method}: {e}"))?;
        }
        pump(&rx).ok_or_else(|| format!("{method}: no reply"))?
    }

    /// Every target the protocol attached to, as `(sessionId, url)`.
    type Attached = Arc<Mutex<Vec<(String, String)>>>;

    /// Subscribes to attach events. Returns the collected list and the
    /// subscription token, which the caller must hand back to `unsubscribe`.
    fn subscribe(webview: &ICoreWebView2) -> Result<(Attached, i64), String> {
        let attached: Attached = Arc::new(Mutex::new(Vec::new()));
        let sink = attached.clone();
        let receiver = unsafe {
            webview.GetDevToolsProtocolEventReceiver(PCWSTR(
                HSTRING::from("Target.attachedToTarget").as_ptr(),
            ))
        }
        .map_err(|e| format!("protocol event receiver: {e}"))?;

        let handler =
            DevToolsProtocolEventReceivedEventHandler::create(Box::new(move |_, args| {
                // A malformed event is skipped, never fatal: this handler runs on
                // the UI thread and one odd target must not take the reset down.
                if let Some(args) = args {
                    // CoTaskMemPWSTR frees the string COM allocated for us
                    // when it drops, so the JSON is owned before that happens.
                    let mut raw = PWSTR::null();
                    if unsafe { args.ParameterObjectAsJson(&mut raw) }.is_ok() {
                        // Wrapped the moment it is ours, so the COM allocation
                        // is freed however this block leaves.
                        let json = CoTaskMemPWSTR::from(raw);
                        let s = json.to_string();
                        if let Ok(v) = serde_json::from_str::<serde_json::Value>(&s) {
                            let session = v["sessionId"].as_str().unwrap_or_default();
                            let url = v["targetInfo"]["url"].as_str().unwrap_or_default();
                            if !session.is_empty() {
                                if let Ok(mut g) = sink.lock() {
                                    g.push((session.to_owned(), url.to_owned()));
                                }
                            }
                        }
                    }
                }
                Ok(())
            }));
        let mut token = Default::default();
        unsafe { receiver.add_DevToolsProtocolEventReceived(&handler, &mut token) }
            .map_err(|e| format!("protocol event subscribe: {e}"))?;
        Ok((attached, token))
    }

    fn unsubscribe(webview: &ICoreWebView2, token: i64) {
        if let Ok(receiver) = unsafe {
            webview.GetDevToolsProtocolEventReceiver(PCWSTR(
                HSTRING::from("Target.attachedToTarget").as_ptr(),
            ))
        } {
            let _ = unsafe { receiver.remove_DevToolsProtocolEventReceived(token) };
        }
    }

    /// Waits, briefly, for the wanted target's attach event to arrive.
    ///
    /// Returns as soon as it does, so the common case costs one poll rather
    /// than the whole window. A creator that is genuinely not framed has no
    /// event to wait for, and that is the case this budget is spent on — hence
    /// a SHORT one: it is the delay before the honest "nothing to clear".
    ///
    /// Pumps for the same reason `pump` does — the events are delivered
    /// through window messages, on this very thread.
    fn await_target(
        attached: &Attached,
        is_target: &impl Fn(&str) -> bool,
    ) -> Vec<(String, String)> {
        use std::time::{Duration, Instant};
        let deadline = Instant::now() + Duration::from_secs(2);
        loop {
            let seen = attached.lock().map(|g| g.clone()).unwrap_or_default();
            if seen.iter().any(|(_, url)| is_target(url)) || Instant::now() > deadline {
                return seen;
            }
            pump_messages();
        }
    }

    /// Clears the creator's storage. `is_target` decides which attached
    /// target is the creator, by its URL.
    pub fn reset(
        webview: &ICoreWebView2,
        prefix: &str,
        is_target: impl Fn(&str) -> bool,
    ) -> Result<SfcResetReport, String> {
        // Sessions arrive as EVENTS, not as a return value, so the receiver is
        // registered before auto-attach is switched on.
        let (attached, token) = subscribe(webview)?;

        let out = (|| {
            // `flatten` is REQUIRED for the per-session call to be usable at
            // all (Microsoft's own remark on
            // CallDevToolsProtocolMethodForSession). `waitForDebuggerOnStart`
            // false: the creator is already running and must not be paused by
            // being attached to.
            call(
                webview,
                "Target.setAutoAttach",
                "{\"autoAttach\":true,\"waitForDebuggerOnStart\":false,\"flatten\":true}",
            )?;
            // The attach events are DELIVERED, not returned: `setAutoAttach`
            // answers as soon as the command is accepted, and each target's
            // event arrives after it. So the list is polled — reading it once,
            // straight away, is a race that finds nothing on a slower machine
            // and reports a creator that is plainly on screen as "not framed".
            let sessions = await_target(&attached, &is_target);
            let Some((session, _)) = sessions.iter().find(|(_, url)| is_target(url)) else {
                // Not an error: the creator's page was simply never opened, so
                // no frame exists to attach to. The UI opens it and retries.
                return Ok(SfcResetReport { removed: 0, framed: false });
            };
            let params = serde_json::json!({
                "expression": clear_script(prefix),
                "returnByValue": true,
            })
            .to_string();
            let webview11 = webview.cast::<ICoreWebView2_11>().map_err(|_| {
                String::from("this WebView2 runtime is too old for per-session calls")
            })?;
            let reply = call_session(&webview11, session, "Runtime.evaluate", &params)?;
            let v: serde_json::Value =
                serde_json::from_str(&reply).map_err(|e| format!("evaluate reply: {e}"))?;
            // An exception inside the frame reads as SUCCESS at the protocol
            // level, so it is checked explicitly rather than assumed away.
            if v.get("exceptionDetails").is_some() {
                return Err(String::from("the creator's page refused the reset"));
            }
            match v["result"]["value"].as_i64() {
                Some(n) if n >= 0 => Ok(SfcResetReport { removed: n as usize, framed: true }),
                // The script's own catch answers -1, and a missing value means
                // the evaluate did not run as asked. Neither is a success.
                _ => Err(String::from("the creator's storage could not be read")),
            }
        })();

        // Off whatever happened above, so a failure cannot leave a handler
        // wired to a sink nobody reads.
        unsubscribe(webview, token);
        out
    }
}

#[cfg(windows)]
pub use imp::reset;

#[cfg(test)]
mod tests {
    use super::*;

    /// The prefix reaches the script as a JSON string literal, never as raw
    /// text spliced into source — the one place an SFC rename could become a
    /// syntax error inside someone else's page.
    #[test]
    fn prefix_is_embedded_as_a_literal() {
        let s = clear_script("sellfileCreator.");
        assert!(s.contains("startsWith(\"sellfileCreator.\")"), "{s}");
    }

    #[test]
    fn a_quote_in_the_prefix_cannot_break_the_script() {
        let s = clear_script("we\"ird");
        assert!(s.contains("startsWith(\"we\\\"ird\")"), "{s}");
    }

    /// Collect-then-delete, not delete-while-walking: `key(i)` indexes a live
    /// collection and removing mid-walk skips entries.
    #[test]
    fn collects_before_deleting() {
        let s = clear_script("x.");
        let push = s.find("doomed.push").expect("collects");
        let remove = s.find("removeItem.call").expect("deletes");
        assert!(push < remove, "must collect every key before removing any");
    }

    /// The whole point of the rewrite: the creator
    /// flushes its in-memory state on unload, so `setItem` must already be
    /// sealed by the time anything is deleted — otherwise the dying page
    /// writes it all straight back.
    #[test]
    fn seals_storage_before_deleting() {
        let s = clear_script("x.");
        let seal = s.find("Storage.prototype.setItem =").expect("seals");
        let remove = s.find("removeItem.call").expect("deletes");
        assert!(seal < remove, "the seal must precede the deletion");
    }

    /// The script must NOT reload the frame: the
    /// creator's launch params are persisted under the prefix this very
    /// script deletes, and stripped from the address bar at boot — so a
    /// reload here would bring it back with no account, no port and no name.
    /// The caller remounts on a fresh launch URL instead.
    #[test]
    fn never_reloads_the_frame_itself() {
        let s = clear_script("x.");
        assert!(!s.contains("location.reload"), "the caller owns the remount: {s}");
    }

    /// The seal is scoped to the creator's OWN keys: this origin holds nothing
    /// of ours, but a blanket one would be a surprising thing to leave behind
    /// if the reload ever failed to happen.
    #[test]
    fn the_seal_only_covers_the_creators_keys() {
        let s = clear_script("sellfileCreator.");
        assert!(s.contains("if (this === store && mine(k)) return;"), "{s}");
    }
}

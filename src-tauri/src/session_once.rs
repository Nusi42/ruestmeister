//! Work done once per game session, asked for by the battle poller on every
//! out-of-fight poll: it runs when none is running and this session has not
//! had it, and a failed try waits before the next one.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// A failed attempt waits this long before the next out-of-fight poll retries.
const RETRY_AFTER: Duration = Duration::from_secs(120);

pub(crate) struct SessionOnce {
    running: AtomicBool,
    done: AtomicBool,
    last_try: Mutex<Option<Instant>>,
}

impl SessionOnce {
    pub(crate) const fn new() -> Self {
        SessionOnce {
            running: AtomicBool::new(false),
            done: AtomicBool::new(false),
            last_try: Mutex::new(None),
        }
    }

    /// Whether the caller is to do the work now; it then calls [`Self::end`].
    pub(crate) fn begin(&self) -> bool {
        if self.done.load(Ordering::Acquire) {
            return false;
        }
        let mut last = self.last_try.lock().unwrap_or_else(|p| p.into_inner());
        if last.is_some_and(|t| t.elapsed() < RETRY_AFTER) || !self.claim() {
            return false;
        }
        *last = Some(Instant::now());
        true
    }

    /// Takes the one running place, whatever this session has had already.
    /// False while another holds it; [`Self::release`] gives it back.
    pub(crate) fn claim(&self) -> bool {
        !self.running.swap(true, Ordering::AcqRel)
    }

    pub(crate) fn release(&self) {
        self.running.store(false, Ordering::Release);
    }

    /// The work is over; `done`: this session needs no other.
    pub(crate) fn end(&self, done: bool) {
        if done {
            self.done.store(true, Ordering::Release);
        }
        self.release();
    }

    /// The client went away: the next session has the work again.
    pub(crate) fn session_over(&self) {
        if !self.running.load(Ordering::Acquire) {
            self.done.store(false, Ordering::Release);
            *self.last_try.lock().unwrap_or_else(|p| p.into_inner()) = None;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn runs_once_a_session_and_waits_after_a_failure() {
        let once = SessionOnce::new();
        assert!(once.begin());
        assert!(!once.claim(), "one at a time");
        once.end(false);
        assert!(!once.begin(), "a failed try waits");
        once.session_over();
        assert!(once.begin());
        once.end(true);
        assert!(!once.begin(), "done for this session");
        assert!(once.claim(), "asked for by hand it still runs");
        once.release();
        once.session_over();
        assert!(once.begin());
    }
}

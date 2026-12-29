//! Bridge-port resolution.
//!
//! The bridge speaks HTTP on a loopback port, which means it can collide with
//! whatever else a user happens to run. A fixed port would fail in a way that
//! is almost impossible to diagnose from the UI ("offline", no reason), so the
//! port is *resolved* instead of assumed:
//!
//! - [`discover`] finds a bridge that is **already listening** (the game
//!   outlived an app restart, possibly on a port this run did not choose).
//! - [`pick_free`] chooses a port to start a **new** bridge on, preferring the
//!   configured one and stepping aside when something else owns it.
//! - [`occupant`] answers *why* a port is unusable, so the UI can say
//!   "something else is using the bridge port" instead of "offline".
//!
//! The app tells the plugin which port to listen on (`RUESTMEISTER_BRIDGE_PORT` /
//! the payload's port file), so both sides always agree on the outcome.

use std::net::{Ipv4Addr, SocketAddrV4, TcpListener};
use std::time::Duration;

use crate::GameLink;

/// How many consecutive ports to consider, starting at the preferred one.
/// Small on purpose: a handful of neighbours is enough for a collision, and a
/// wide scan would make "no bridge found" slow to conclude.
pub const RANGE: u16 = 10;

/// The `bridge` field our `/status` returns — how a responding port is
/// identified as OUR bridge and not some other service that happens to answer.
const BRIDGE_ID: &str = "ruestmeister";

/// Per-port timeout while scanning. Generous enough for a busy game thread to
/// answer, short enough that scanning the whole range stays snappy.
const PROBE_TIMEOUT: Duration = Duration::from_secs(2);

/// What is sitting on a port.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Occupant {
    /// Nothing — the port can be bound.
    Free,
    /// Our own bridge is listening here.
    Bridge,
    /// Some other program owns it. This is the case a fixed port fails on.
    Foreign,
}

/// Whether a loopback port can be bound right now.
///
/// The plugin listens through HTTP.sys (`http://localhost:<port>/`) rather
/// than a raw socket, so this is a very good indicator but not a guarantee —
/// treat a `true` here as "worth trying", not "cannot fail".
pub fn is_free(port: u16) -> bool {
    TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, port)).is_ok()
}

/// Whether OUR bridge answers on `port`.
pub async fn is_bridge(port: u16) -> bool {
    let link = GameLink::with_timeout(format!("http://localhost:{port}"), PROBE_TIMEOUT);
    match link.status().await {
        Ok(status) => {
            status.extra.get("bridge").and_then(|v| v.as_str()).is_some_and(|id| id == BRIDGE_ID)
        }
        Err(_) => false,
    }
}

/// What currently owns `port` — the answer the UI needs to explain a failure.
pub async fn occupant(port: u16) -> Occupant {
    if is_free(port) {
        return Occupant::Free;
    }
    if is_bridge(port).await {
        Occupant::Bridge
    } else {
        Occupant::Foreign
    }
}

/// Finds a bridge that is already listening, starting at `preferred`.
///
/// Used at startup and before launching: a game that outlived the app is still
/// reachable, even if it was started on a port this run would not have picked.
/// Every candidate is probed over HTTP rather than pre-filtered with
/// [`is_free`]: the plugin listens through HTTP.sys, and whether that makes a
/// raw socket bind fail is not a guarantee worth betting discovery on — a
/// wrong "free" answer would make a running bridge undiscoverable. Probing
/// costs nothing on loopback, where an unused port refuses instantly instead
/// of timing out.
pub async fn discover(preferred: u16) -> Option<u16> {
    // Lowest answering port wins, so the outcome does not depend on which
    // probe happened to finish first — `preferred` is still preferred.
    discover_all(preferred).await.into_iter().next()
}

/// Every port one of our bridges answers on, lowest first: one per game.
pub async fn discover_all(preferred: u16) -> Vec<u16> {
    // Probed CONCURRENTLY, not one after another. Sequentially this is fast
    // only when the bridge is on the preferred port; the miss case — which is
    // every launch of a game that is not running yet — paid the timeout for
    // each candidate in turn before concluding "no bridge", and that wait sat
    // directly in front of the launch the user just asked for.
    let probes = candidates(preferred).map(|port| async move { (port, is_bridge(port).await) });

    futures_util::future::join_all(probes)
        .await
        .into_iter()
        .filter(|(_, ok)| *ok)
        .map(|(port, _)| port)
        .collect()
}

/// Picks a port to start a new bridge on: `preferred` when it is free, else
/// the next free neighbour. `None` when the whole range is occupied.
///
/// Ports already serving OUR bridge are skipped like any other occupied port —
/// callers that want to reuse a running bridge should [`discover`] first.
/// `kept` are ports free to bind that still belong to another game: a closed
/// one comes back on its own.
pub fn pick_free(preferred: u16, kept: &[u16]) -> Option<u16> {
    candidates(preferred).find(|port| !kept.contains(port) && is_free(*port))
}

/// The ports considered, in order, for a preferred starting point. Saturating
/// so a preferred port near the top of the range cannot wrap around.
fn candidates(preferred: u16) -> impl Iterator<Item = u16> {
    let last = preferred.saturating_add(RANGE - 1);
    preferred..=last
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_bound_port_is_not_free() {
        let listener = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        assert!(!is_free(port));
        // Deliberately NOT asserting that dropping the listener frees the
        // port again: Windows keeps a closed port unbindable for a moment
        // (TIME_WAIT), so `is_free` can report a usable port as taken. That
        // only ever costs us a step to the next candidate, which is why
        // `pick_free` scans a range instead of trusting one answer.
    }

    #[test]
    fn pick_free_steps_over_an_occupied_preferred_port() {
        let listener = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0)).unwrap();
        let taken = listener.local_addr().unwrap().port();
        let picked = pick_free(taken, &[]).expect("a free neighbour exists");
        assert_ne!(picked, taken);
        assert!(picked > taken && picked < taken + RANGE);
        assert_ne!(pick_free(taken, &[picked]), Some(picked), "another game's port is left alone");
    }

    #[test]
    fn candidates_cover_the_range_without_wrapping() {
        assert_eq!(candidates(42790).count(), RANGE as usize);
        assert_eq!(candidates(42790).next(), Some(42790));
        // Near u16::MAX the range clamps instead of wrapping to 0.
        assert!(candidates(u16::MAX - 2).all(|p| p >= u16::MAX - 2));
    }
}

//! Post-update REHEARSAL for the gear flows — the half `truth_check` cannot
//! reach. Runs against an injected, logged-in client and CHANGES NOTHING:
//! it navigates to the champion screen, opens the gear panel's screens, and
//! drives each flow's READ-ONLY entry points, so a renamed private field
//! shows up here as a failed read instead of as a run that silently does
//! nothing on a live account.
//!
//! ```text
//! cargo run -p autopilot --example gear_rehearsal
//! ```
//!
//! Why this exists beside `truth_check`: the truth check proves the game
//! still has the TYPES we call (commands, DTOs, enums). It cannot prove our
//! flows still DRIVE them, because the sell and checkroom surfaces are
//! private fields on view contexts — reflection reads a renamed one back as
//! null rather than erroring. Those checks are screen-gated, and after an
//! update the client sits on Village, so they report SKIPPED. This walks the
//! screens so they actually run.
//!
//! Upgrading needs no screen at all — `upgrade::to_level` dispatches one
//! command from anywhere — so the upgrade surface is entirely type-checked
//! by `truth_check` and there is nothing here to rehearse.
//!
//! What it deliberately does NOT do (see the SSOT's `sellScreen._forbidden`):
//! press Sell, call `OnSellClick`/`SelectAll`, or equip anything. Every call
//! below reads, and the sell panel is cancelled via `Hide` so the game is
//! left as found.
//!
//! Kept as an example rather than a test: it needs the real game.

use autopilot::{checkroom, heroes_selection, sell_stage, truth};
use gamelink::GameLink;
use std::time::Duration;

fn main() {
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .expect("building a tokio runtime");
    runtime.block_on(run());
}

/// One rehearsed step: what it proves, and whether it held.
struct Step {
    what: &'static str,
    ok: bool,
    detail: String,
}

async fn run() {
    let link = GameLink::localhost(appconfig::DEFAULT_BRIDGE_PORT);
    match link.status().await {
        Ok(s) => println!("bridge up: {s:?}"),
        Err(e) => {
            eprintln!("bridge not reachable: {e} — run npm run bridge:inject first");
            return;
        }
    }
    let mut steps: Vec<Step> = Vec::new();

    // --- the champion screen: every gear flow hangs off it ---------------
    let target = &gamelink::surface::surface().checkroom.navigation_target;
    let navigated = link.navigate(target).await;
    // The champion screen is its own Unity scene and takes a moment.
    tokio::time::sleep(Duration::from_secs(3)).await;
    steps.push(Step {
        what: "navigate to the champion screen",
        ok: navigated.is_ok(),
        detail: match &navigated {
            Ok(()) => "navigate() accepted".to_owned(),
            Err(e) => e.to_string(),
        },
    });

    let hero = checkroom::selected_hero(&link).await;
    steps.push(Step {
        what: "checkroom: read the selected champion",
        ok: hero.is_some(),
        detail: match hero {
            Some(id) => format!("hero {id}"),
            None => "no champion selected — open one and re-run".to_owned(),
        },
    });

    // The fitting-room rack. Empty is a fine answer; the point is that the
    // staged-list path still resolves.
    let staged = checkroom::staged_ids(&link).await;
    steps.push(Step {
        what: "checkroom: read the staged rack",
        ok: true,
        detail: format!("{} staged piece(s)", staged.len()),
    });

    // --- the sell screen -------------------------------------------------
    // The gear panel is the precondition for the whole sell surface (the
    // checkroom button only exists once it is up), so open it the way the
    // driver does rather than asking the operator to.
    let opened = checkroom::ensure_gear_panel(&link).await;
    steps.push(Step {
        what: "open the gear panel",
        ok: opened.is_ok(),
        detail: match &opened {
            Ok(()) => "panel up".to_owned(),
            Err(e) => e.to_string(),
        },
    });

    // status() reads the panel/visible/count/price paths — the deep ones.
    let status = sell_stage::status(&link).await;
    steps.push(Step {
        what: "sell: read panel status",
        ok: status.panel_open,
        detail: if status.panel_open {
            format!(
                "sell_mode={} count={} price={}",
                status.sell_mode, status.count, status.price_silver
            )
        } else {
            "gear panel not open — open a champion's gear and re-run".to_owned()
        },
    });

    if status.panel_open {
        // listing() walks the tab and reads both filter flags — the widest
        // read of the sell surface there is, and it ticks nothing.
        match sell_stage::listing(&link, sell_stage::Family::Artifacts).await {
            Ok(l) => steps.push(Step {
                what: "sell: list the artifacts tab",
                ok: !l.groups.is_empty(),
                detail: format!(
                    "{} group(s), equipped filter {:?}, storage filter {:?}",
                    l.groups.len(),
                    l.equipped_filter,
                    l.storage_filter
                ),
            }),
            Err(e) => steps.push(Step {
                what: "sell: list the artifacts tab",
                ok: false,
                detail: e.to_string(),
            }),
        }
        // Leave the game as found: Hide is the panel's own Cancel.
        let mut cache = None;
        let _ = sell_stage::cancel(&link, &mut cache).await;
    }

    // --- the champion picker --------------------------------------------
    match heroes_selection::open_dialog(&link).await {
        Some(dialog) => {
            let ids = heroes_selection::selected_ids(&link, &dialog).await;
            steps.push(Step {
                what: "picker: read the selected squad",
                ok: ids.is_ok(),
                detail: match ids {
                    Ok(v) => format!("{dialog}: {} pick(s)", v.len()),
                    Err(e) => e.to_string(),
                },
            });
        }
        None => steps.push(Step {
            what: "picker: read the selected squad",
            ok: true,
            detail: "SKIPPED — no champion picker open".to_owned(),
        }),
    }

    println!("\n--- rehearsal");
    for s in &steps {
        println!("{} {:<40} {}", if s.ok { "ok  " } else { "FAIL" }, s.what, s.detail);
    }
    let failed = steps.iter().filter(|s| !s.ok).count();
    println!("{} step(s), {failed} failing", steps.len());

    // With the screens now up, the screen-gated truth checks can actually
    // run — that is the whole reason to rehearse before re-verifying.
    println!("\n--- truth checks for the gear sections (screens are up now)");
    match truth::verify(&link).await {
        Ok(checks) => {
            for c in checks.iter().filter(|c| {
                ["sellScreen", "checkroom", "heroesSelection", "upgrade"]
                    .iter()
                    .any(|s| c.used_for.starts_with(s))
            }) {
                println!(
                    "{} {:<40} {}",
                    if c.holds { "ok  " } else { "DRIFT" },
                    c.used_for,
                    c.detail
                );
            }
        }
        Err(e) => println!("truth check could not run: {e}"),
    }
}

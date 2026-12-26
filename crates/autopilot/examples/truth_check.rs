//! Runs the game-truth verifier against the live client and prints the result,
//! failures first. The same check the app exposes under Settings →
//! Diagnostics; as an example it needs no UI, so it is the quick way to
//! re-verify the SSOT after a game update.
//!
//! ```text
//! cargo run -p autopilot --example truth_check            # only drift
//! cargo run -p autopilot --example truth_check -- all     # every check
//! cargo run -p autopilot --example truth_check -- navigation
//! ```

use autopilot::truth;
use gamelink::GameLink;

fn main() {
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .expect("building a tokio runtime");
    runtime.block_on(run());
}

async fn run() {
    let filter = std::env::args().nth(1);
    let link = GameLink::localhost(appconfig::DEFAULT_BRIDGE_PORT);
    let checks = match truth::verify(&link).await {
        Ok(c) => c,
        Err(e) => {
            eprintln!("verification could not run: {e}");
            return;
        }
    };

    let show_all = filter.as_deref() == Some("all");
    let section = filter.as_deref().filter(|f| *f != "all");
    let mut shown = 0;
    for c in &checks {
        if let Some(s) = section {
            if !c.used_for.starts_with(s) {
                continue;
            }
        } else if !show_all && c.holds {
            continue;
        }
        shown += 1;
        println!(
            "{} {:<44} {:<52} {}",
            if c.holds { "ok  " } else { "DRIFT" },
            c.used_for,
            c.target,
            c.detail
        );
    }
    let failed = checks.iter().filter(|c| !c.holds).count();
    println!("\n{} checks, {failed} drifting ({shown} shown)", checks.len());
}

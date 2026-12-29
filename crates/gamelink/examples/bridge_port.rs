//! What the app would do about the bridge port right now — the diagnostic for
//! "the bridge says offline and I don't know why":
//!
//!   cargo run -p gamelink --release --example bridge_port -- [preferredPort]
//!
//! Reports, for each candidate port, whether it is free / serving our bridge /
//! owned by something else, then which port a launch would discover or pick.
//! Read-only: binds nothing that it does not immediately release.

use gamelink::ports::{self, Occupant};

fn main() {
    let preferred: u16 = std::env::args()
        .nth(1)
        .and_then(|a| a.parse().ok())
        .unwrap_or(appconfig::DEFAULT_BRIDGE_PORT);

    tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .expect("runtime builds")
        .block_on(async {
            println!("bridge port scan from {preferred} ({} ports)\n", ports::RANGE);
            for port in preferred..preferred.saturating_add(ports::RANGE) {
                let what = match ports::occupant(port).await {
                    Occupant::Free => "free",
                    Occupant::Bridge => "OUR BRIDGE",
                    Occupant::Foreign => "in use by another program",
                };
                println!("  {port}  {what}");
            }

            println!();
            match ports::discover(preferred).await {
                Some(port) => println!("a running bridge would be adopted on {port}"),
                None => match ports::pick_free(preferred, &[]) {
                    Some(port) if port == preferred => {
                        println!("no bridge running; a launch would use the preferred port {port}")
                    }
                    Some(port) => println!(
                        "no bridge running; preferred {preferred} is taken, a launch would use {port}"
                    ),
                    None => println!("no bridge running and NO free port in range — a launch would fail"),
                },
            }
        });
}

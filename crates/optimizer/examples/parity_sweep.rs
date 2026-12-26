//! Gear-math parity sweep: for every champion that wears gear, compare OUR
//! `optimizer::gear_bonus` model against the game's own `CalcArtifactsBonus`
//! (the A10 oracle) on the live bridge. The 0.0-error validation from the
//! spec, account-wide. Read-only.
//!
//! ```text
//! cargo run -p optimizer --example parity_sweep              # mismatches only
//! cargo run -p optimizer --example parity_sweep -- all      # every champion
//! ```
//!
//! On a mismatch the sweep retries with the Lore-of-Steel set-bonus
//! amplifier (+15%) and reports when that explains the delta — that is the
//! capture this model still lacks (BACKLOG F1 data flips).

use gamelink::surface::surface;
use gamelink::GameLink;
use optimizer::{gear_bonus, pool, Piece, STATS};
use serde_json::Value;

#[path = "shared/parity.rs"]
mod parity;

/// Lore of Steel: artifact SET bonuses +15% (game constant; confirmed here
/// empirically when the amplified model closes a champion's delta).
const LORE_OF_STEEL_AMPLIFIER: f64 = 1.15;

/// |Δ| below this is "exact": flat points vs percent fractions.
const EPS_FLAT: f64 = 0.51;
const EPS_FRACTION: f64 = 0.0006;

fn main() {
    parity::block_on(run());
}

async fn run() {
    let show_all = std::env::args().nth(1).as_deref() == Some("all");
    let link = GameLink::localhost(appconfig::DEFAULT_BRIDGE_PORT);
    let so = &surface().stat_oracle;
    let scale = surface().battle.fixed_scale;
    let axes = parity::stat_axes();
    let defs = pool::set_defs(parity::SET_CORPUS, &axes);
    let labels = optimizer::AXIS_DEBUG_LABELS;

    let pieces = parity::pieces(&link, scale).await;

    let champions = link.champions_raw().await.expect("bridge /champions");
    let rows: Vec<&Value> = champions["champions"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|r| {
            r["id"].as_i64().unwrap_or(0) > 0
                && r["artifacts"].as_object().is_some_and(|m| !m.is_empty())
        })
        .collect();
    println!(
        "parity sweep: {} geared champions of {} total · {} pieces decoded · {} set defs",
        rows.len(),
        champions["champions"].as_array().map_or(0, Vec::len),
        pieces.len(),
        defs.len()
    );

    let form_first = so.metamorph_forms.get("First").copied().unwrap_or_default();
    let form_arg = format!("i:{form_first}");
    let mut exact = 0usize;
    let mut lore = 0usize;
    let mut mismatched = 0usize;
    let mut call_failed = 0usize;
    let mut worst: (f64, i64) = (0.0, 0);

    for (n, row) in rows.iter().enumerate() {
        let hero_id = row["id"].as_i64().unwrap_or(0);
        let hero = format!("p:{}.#{}", surface().paths.hero_by_id, hero_id);
        let hero_artifacts = format!(
            "c:{}.{}(p:{};i:{}).Values",
            so.artifact_extensions_type, so.hero_artifacts_method, so.paths.artifact_data, hero_id
        );
        let setups = format!(
            "map:{}.{}({})",
            so.artifact_setup_type, so.artifact_setup_factory, hero_artifacts
        );

        let base_resp = link
            .call_static_args(&so.extensions_type, &so.base_stats_method, &[&hero, &form_arg])
            .await;
        let oracle_resp = link
            .call_static_args(
                &so.extensions_type,
                so.per_source.get("artifacts").map(String::as_str).unwrap_or_default(),
                &[&hero, &setups, &form_arg],
            )
            .await;
        let (Ok(base_v), Ok(oracle_v)) = (base_resp, oracle_resp) else {
            call_failed += 1;
            continue;
        };
        let ok = |v: &Value| v["ok"].as_bool() == Some(true);
        if !ok(&base_v) || !ok(&oracle_v) {
            call_failed += 1;
            if call_failed <= 3 {
                println!(
                    "  hero {hero_id}: call rejected — {}",
                    oracle_v["error"].as_str().or(base_v["error"].as_str()).unwrap_or("?")
                );
            }
            continue;
        }
        let base = parity::sheet_axes(&base_v["returned"], &axes, scale);
        let oracle = parity::sheet_axes(&oracle_v["returned"], &axes, scale);

        let equipped: Vec<&Piece> = row["artifacts"]
            .as_object()
            .into_iter()
            .flatten()
            .filter_map(|(_, id)| pieces.get(&id.as_i64()?))
            .collect();

        let verdict = |amplifier: f64| -> [f64; STATS] {
            let ours = gear_bonus(&equipped, &defs, &base, amplifier);
            let mut delta = [0.0; STATS];
            for axis in 0..STATS {
                delta[axis] = ours[axis] - oracle[axis];
            }
            delta
        };

        let plain = verdict(1.0);
        if parity::within_eps(&plain, EPS_FLAT, EPS_FRACTION) {
            exact += 1;
            if show_all {
                println!("  hero {hero_id}: exact ({} pieces)", equipped.len());
            }
        } else if parity::within_eps(&verdict(LORE_OF_STEEL_AMPLIFIER), EPS_FLAT, EPS_FRACTION) {
            lore += 1;
            if show_all || lore <= 5 {
                println!("  hero {hero_id}: exact WITH Lore-of-Steel amplifier");
            }
        } else {
            mismatched += 1;
            let max = plain.iter().fold(0.0f64, |m, d| m.max(d.abs()));
            if max > worst.0 {
                worst = (max, hero_id);
            }
            if mismatched <= 10 {
                let detail: Vec<String> = plain
                    .iter()
                    .enumerate()
                    .filter(|(_, d)| d.abs() >= 0.01)
                    .map(|(axis, d)| format!("{} {:+.1}", labels[axis], d))
                    .collect();
                println!(
                    "  hero {hero_id}: MISMATCH ({} pieces) {}",
                    equipped.len(),
                    detail.join(" · ")
                );
            }
        }
        if (n + 1) % 100 == 0 {
            println!("… {}/{} swept", n + 1, rows.len());
        }
    }

    println!();
    println!(
        "RESULT: {} exact · {} exact-with-Lore-of-Steel · {} mismatched · {} call-failed",
        exact, lore, mismatched, call_failed
    );
    if mismatched > 0 {
        println!("worst |Δ| {:.2} on hero {}", worst.0, worst.1);
    }
}

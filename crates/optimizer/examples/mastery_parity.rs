//! Mastery-math parity sweep: for every champion with learned masteries,
//! compare OUR model — `mastery_stat_bonus` (stat nodes) +
//! `lore_of_steel_bonus` (the exact set-amplifier term) — against the game's
//! own `CalcMasteriesBonus` on the live bridge. Companion of `parity_sweep`
//! (which covers `CalcArtifactsBonus`). Read-only.
//!
//! ```text
//! cargo run -p optimizer --example mastery_parity           # mismatches only
//! cargo run -p optimizer --example mastery_parity -- all    # every champion
//! ```

use gamelink::surface::surface;
use gamelink::GameLink;
use optimizer::{
    lore_of_steel_bonus, mastery_set_amplifier, mastery_stat_bonus, pool, Piece, STATS,
};
use serde_json::Value;

#[path = "shared/parity.rs"]
mod parity;

const MASTERY_CORPUS: &str = include_str!("../../../docs/reference/data/mastery-tree.json");

/// Our LoS model rounds percent-kind axes to whole points exactly like the
/// game; anything beyond float noise is a real model error.
const EPS_FLAT: f64 = 1e-3;
const EPS_FRACTION: f64 = 1e-6;

fn main() {
    parity::block_on(run());
}

async fn run() {
    let show_all = std::env::args().nth(1).as_deref() == Some("all");
    let link = GameLink::localhost(appconfig::DEFAULT_BRIDGE_PORT);
    let so = &surface().stat_oracle;
    let paths = &surface().paths;
    let scale = surface().battle.fixed_scale;
    let axes = parity::stat_axes();
    let sets = pool::set_defs(parity::SET_CORPUS, &axes);
    let masteries = pool::mastery_defs(MASTERY_CORPUS, &axes);
    let labels = optimizer::AXIS_DEBUG_LABELS;
    println!(
        "mastery defs: {} ({} stat nodes, amplifier {:?})",
        masteries.len(),
        masteries.iter().filter(|d| d.line.is_some()).count(),
        masteries.iter().find_map(|d| d.set_amplifier),
    );

    let pieces = parity::pieces(&link, scale).await;

    let champions = link.champions_raw().await.expect("bridge /champions");
    let rows: Vec<&Value> = champions["champions"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|r| r["id"].as_i64().unwrap_or(0) > 0)
        .collect();

    // Which heroes have masteries at all — one chunked presence sweep (the
    // record is null until learned), so the per-hero /inspect below never
    // fires for the majority that has none (a blind call per hero floods the
    // log with expected "null or missing" rejections;
    // store_sync gates the same way).
    let mastery_path =
        |id: i64| format!("{}.#{}.{}", paths.hero_by_id, id, paths.hero_mastery_field);
    let mut owners: std::collections::HashSet<i64> = std::collections::HashSet::new();
    let ids: Vec<i64> = rows.iter().filter_map(|r| r["id"].as_i64()).collect();
    for chunk in ids.chunks(60) {
        let joined = chunk.iter().map(|id| mastery_path(*id)).collect::<Vec<_>>().join(",");
        if let Ok(probes) = link.probe_many(&joined).await {
            for id in chunk {
                // MasteryData RESOLVES with a null value until learned — the
                // signal is a non-null value, not the resolved flag.
                if probes
                    .get(&mastery_path(*id))
                    .is_some_and(|p| p.resolved && p.value.as_ref().is_some_and(|v| !v.is_null()))
                {
                    owners.insert(*id);
                }
            }
        }
    }

    let form_first = so.metamorph_forms.get("First").copied().unwrap_or_default();
    let mut exact = 0usize;
    let mut mismatched = 0usize;
    let mut call_failed = 0usize;
    let mut no_masteries = 0usize;
    let mut swept = 0usize;
    let mut worst: (f64, i64) = (0.0, 0);

    for row in rows.iter() {
        let hero_id = row["id"].as_i64().unwrap_or(0);
        if !owners.contains(&hero_id) {
            no_masteries += 1;
            continue;
        }

        // Learned mastery ids (the presence sweep above vouches for the record).
        let list_path = format!("{}.{}", mastery_path(hero_id), paths.hero_masteries_list_field);
        let Ok(list) = link.fetch_raw("/inspect", &[("path", list_path.as_str())]).await else {
            call_failed += 1;
            continue;
        };
        let picks: Vec<i64> =
            list["items"].as_array().into_iter().flatten().filter_map(Value::as_i64).collect();
        if picks.is_empty() {
            no_masteries += 1;
            continue;
        }

        let equipped: Vec<&Piece> = row["artifacts"]
            .as_object()
            .into_iter()
            .flatten()
            .filter_map(|(_, id)| pieces.get(&id.as_i64()?))
            .collect();

        let hero = format!("p:{}.#{}", paths.hero_by_id, hero_id);
        let form_arg = format!("i:{form_first}");
        let base_sheet =
            format!("c:{}.{}({};{})", so.extensions_type, so.base_stats_method, hero, form_arg);
        let set_bonuses = if equipped.is_empty() {
            "n:".to_string()
        } else {
            let hero_artifacts = format!(
                "c:{}.{}(p:{};i:{}).Values",
                so.artifact_extensions_type,
                so.hero_artifacts_method,
                so.paths.artifact_data,
                hero_id
            );
            let setups = format!(
                "map:{}.{}({})",
                so.artifact_setup_type, so.artifact_setup_factory, hero_artifacts
            );
            format!("c:{}.{}({})", so.artifact_extensions_type, so.set_bonuses_method, setups)
        };

        let base_resp = link
            .call_static_args(&so.extensions_type, &so.base_stats_method, &[&hero, &form_arg])
            .await;
        let oracle_resp = link
            .call_static_args(
                &so.extensions_type,
                so.per_source.get("masteries").map(String::as_str).unwrap_or_default(),
                &[&hero, &base_sheet, &set_bonuses],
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

        let amp = mastery_set_amplifier(&picks, &masteries);
        let nodes = mastery_stat_bonus(&picks, &masteries, &base);
        let los = lore_of_steel_bonus(&equipped, &sets, &base, amp);
        let mut delta = [0.0; STATS];
        for axis in 0..STATS {
            delta[axis] = nodes[axis] + los[axis] - oracle[axis];
        }

        swept += 1;
        if parity::within_eps(&delta, EPS_FLAT, EPS_FRACTION) {
            exact += 1;
            if show_all {
                println!(
                    "  hero {hero_id}: exact ({} masteries, {} pieces, amp {amp})",
                    picks.len(),
                    equipped.len()
                );
            }
        } else {
            mismatched += 1;
            let max = delta.iter().fold(0.0f64, |m, d| m.max(d.abs()));
            if max > worst.0 {
                worst = (max, hero_id);
            }
            if mismatched <= 10 {
                let detail: Vec<String> = delta
                    .iter()
                    .enumerate()
                    .filter(|(_, d)| d.abs() >= 1e-4)
                    .map(|(axis, d)| format!("{} {:+.4}", labels[axis], d))
                    .collect();
                println!(
                    "  hero {hero_id}: MISMATCH ({} masteries, {} pieces, amp {amp}) {}",
                    picks.len(),
                    equipped.len(),
                    detail.join(" · ")
                );
            }
        }
        if swept.is_multiple_of(100) {
            println!("… {swept} swept");
        }
    }

    println!();
    println!(
        "RESULT: {exact} exact · {mismatched} mismatched · {call_failed} call-failed · {no_masteries} without masteries"
    );
    if mismatched > 0 {
        println!("worst |Δ| {:.4} on hero {}", worst.0, worst.1);
    }
}

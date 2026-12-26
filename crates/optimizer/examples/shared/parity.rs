//! What the two parity sweeps share (`parity_sweep` for gear,
//! `mastery_parity` for masteries): the solver's stat axes off the SSOT, the
//! bridge's rows and sheets decoded, and the runtime they run in.

use gamelink::surface::surface;
use gamelink::GameLink;
use optimizer::{Piece, StatLine, STATS};
use serde_json::Value;
use std::collections::HashMap;

/// Distilled set corpus (same file the app embeds).
pub const SET_CORPUS: &str = include_str!("../../../../docs/reference/data/artifact-sets.json");

/// Runs a sweep on a single-threaded tokio runtime.
pub fn block_on(sweep: impl std::future::Future<Output = ()>) {
    tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .expect("building a tokio runtime")
        .block_on(sweep);
}

/// Each classic axis's engine stat name (SSOT `artifacts.statKinds`).
pub fn stat_axes() -> [String; STATS] {
    optimizer::pool::stat_axes_from(|id| {
        surface().artifacts.stat_kinds.get(&id.to_string()).cloned()
    })
}

/// Bridge /artifacts row → decoded solver piece (same math as the frontend:
/// (statValue + glyphValue + mValue) / fixedScale per block).
fn decode_piece(row: &Value, scale: f64) -> Option<Piece> {
    let id = row["id"].as_i64()?;
    let slot = row["kindId"].as_i64()? as u8;
    let set = row["setKindId"].as_i64().unwrap_or(0);
    let mut lines = Vec::new();
    let mut push_block = |block: &Value| {
        let Some(stat_id) = block["id"].as_i64() else {
            return;
        };
        let axis = (stat_id - 1) as usize;
        if axis >= STATS {
            return;
        }
        let value = (block["statValue"].as_f64().unwrap_or(0.0)
            + block["glyphValue"].as_f64().unwrap_or(0.0)
            + block["mValue"].as_f64().unwrap_or(0.0)
            + block["rValue"].as_f64().unwrap_or(0.0))
            / scale;
        if value != 0.0 {
            lines.push(StatLine {
                stat: axis,
                flat: block["isAbsolute"].as_i64().unwrap_or(0) == 1,
                value,
            });
        }
    };
    if row["primary"].is_object() {
        push_block(&row["primary"]);
    }
    for b in row["secondary"].as_array().into_iter().flatten() {
        push_block(b);
    }
    if row["ascend"].is_object() {
        push_block(&row["ascend"]);
    }
    Some(Piece { id, slot, set, lines, ascend_variant: None, shape: None })
}

/// Every piece the account owns, by id.
pub async fn pieces(link: &GameLink, scale: f64) -> HashMap<i64, Piece> {
    let artifacts = link.artifacts_raw().await.expect("bridge /artifacts");
    artifacts["artifacts"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|row| decode_piece(row, scale))
        .map(|p| (p.id, p))
        .collect()
}

/// Rendered BattleStats sheet → per-axis array (raw Fixed ÷ scale).
pub fn sheet_axes(rendered: &Value, axes: &[String; STATS], scale: f64) -> [f64; STATS] {
    std::array::from_fn(|axis| {
        rendered.get(&axes[axis]).and_then(Value::as_f64).map_or(0.0, |v| v / scale)
    })
}

/// Whether every axis is within its tolerance: `fraction` on the crit axes,
/// `flat` on the others.
pub fn within_eps(delta: &[f64; STATS], flat: f64, fraction: f64) -> bool {
    let percent_axes = [optimizer::CR, optimizer::CD];
    delta
        .iter()
        .enumerate()
        .all(|(axis, d)| d.abs() < if percent_axes.contains(&axis) { fraction } else { flat })
}

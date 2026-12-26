//! The Rüstmeister half of `scripts/sfc-verdict-check.mjs`: judges one `.sfc`
//! document against one account's stored gear through the decision library,
//! the way the app does, and writes what SFC's feed would send for that gear.
//!
//!   cargo run -q -p sfclink --example verdict_check -- <input.json> <out-dir> [<library>]
//!
//! `input.json` is `{ "document": "<.sfc text>", "artifacts": <store family>,
//! "champions": <store family> }` — the families exactly as `index.db` holds
//! them. Without `<library>` it judges with the one the app loads, found the
//! app's way (`decide::lib_path`). Writes into `<out-dir>`:
//!
//! - `app.json`: the verdicts the Gear page and the Tick dialog read
//!   (`sfc_verdicts`): `decide_gear` over every stored row;
//! - `feed.json`: the same library over the gear SFC is fed (inbox left out);
//! - `artifacts.json`, `champions.json`: the feed's two notifications, as
//!   frames SFC's own pipeline reads;
//! - `meta.json`: the library's path and version, and the row counts.

use serde_json::{json, Value};
use sfclink::{decide, server};
use std::path::{Path, PathBuf};

fn main() -> Result<(), String> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let (input, out, lib_arg) = match args.as_slice() {
        [input, out] => (input, out, None),
        [input, out, lib] => (input, out, Some(lib)),
        _ => return Err("usage: verdict_check <input.json> <out-dir> [<library>]".into()),
    };
    let lib_path = match lib_arg {
        Some(p) => PathBuf::from(p),
        None => app_lib_path()
            .ok_or("no decision library — build it (npm run dev:bridge) or pass one")?,
    };
    let lib = decide::DecisionLib::load(&lib_path).map_err(|e| e.to_string())?;
    let text = std::fs::read_to_string(input).map_err(|e| format!("{input}: {e}"))?;
    let input: Value = serde_json::from_str(&text).map_err(|e| format!("{input}: {e}"))?;
    let document = input["document"].clone();
    let raw_artifacts = &input["artifacts"];
    let raw_champions = &input["champions"];

    // `sfc_verdicts`' own reading of the two families (`sfc_gear`): every row
    // of the vault, the roster's champions.
    let rows = server::gear_rows(raw_artifacts);
    let roster = server::roster_rows(raw_champions);
    let feed = server::feed_snapshot(raw_artifacts, raw_champions)
        .ok_or("the stored gear holds no pieces")?;

    let judge = |rows: &[Value]| -> Result<Value, String> {
        let preview = server::decide_gear(&lib, &document, rows, &roster)?;
        Ok(Value::Array(
            preview
                .items
                .iter()
                .map(|i| {
                    json!({
                        "id": i.id,
                        "keep": i.verdict == sfclink::apply::Verdict::Keep,
                        "matched": i.matched,
                        "rule": i.rule,
                        "safeguarded": i.safeguarded,
                    })
                })
                .collect(),
        ))
    };

    let out = Path::new(out);
    let write = |name: &str, value: &Value| -> Result<(), String> {
        let path = out.join(name);
        std::fs::write(&path, value.to_string()).map_err(|e| format!("{}: {e}", path.display()))
    };
    write("app.json", &judge(&rows)?)?;
    write("feed.json", &judge(&feed.owned)?)?;
    write("artifacts.json", &json!({ "method": "artifacts", "params": feed.artifacts }))?;
    write("champions.json", &json!({ "method": "champions", "params": feed.champions }))?;
    write(
        "meta.json",
        &json!({
            "path": lib_path.display().to_string(),
            "library": lib.version,
            "stored": rows.len(),
            "fed": feed.owned.len(),
        }),
    )?;
    Ok(())
}

/// The library a dev tree's app loads: the bundled resource unless it is the
/// empty stand-in, else the submodule's build — `decide::lib_path`, the
/// order `sfc_decision_lib` uses, from this checkout's root.
fn app_lib_path() -> Option<PathBuf> {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).ancestors().nth(2)?;
    let bundled = root.join("src-tauri").join("resources").join(decide::LIB_FILE);
    decide::lib_path(Some(bundled), Some(root))
}

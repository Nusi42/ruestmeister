//! Drives the REAL decision library SFC builds, end to end.
//!
//! What it pins is the thing unit tests cannot: that our loader, our request
//! envelope and the shipped ABI agree. A mismatch here is a wrong sell.
//!
//! `sfc_engine.dll` is an artifact of THIS app — the installer bundles it
//! (`tauri.conf.json`), a release fails outright if its build produced
//! nothing (`release-win.ps1`), and `dev-bridge.ps1` builds it for dev. So
//! these tests treat it like any other build output: missing means the tree
//! is not built, and they say so with the command that fixes it. They neither
//! skip nor pass quietly, because a wrong-sell guard that goes absent when
//! the thing it guards goes absent is not a guard.
//!
//! `npm run sfc-engine:build` inside `SellfileCreator`, once per checkout.

use sfclink::decide::{lib_path, DecisionLib};
use std::path::{Path, PathBuf};

fn repo_root() -> PathBuf {
    // CARGO_MANIFEST_DIR is crates/sfclink → two levels up is the repo.
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).parent().unwrap().parent().unwrap().to_path_buf()
}

fn load() -> Option<DecisionLib> {
    let path = lib_path(None, Some(&repo_root()))?;
    match DecisionLib::load(&path) {
        Ok(lib) => Some(lib),
        Err(e) => panic!("the library is present at {} but did not load: {e}", path.display()),
    }
}

/// The library loads, reports a version, and its schema is the one we read.
/// A schema bump is meant to fail LOUDLY, so this is the canary for it.
#[test]
fn the_shipped_library_loads_and_speaks_our_schema() {
    let Some(lib) = load() else {
        panic!("no sfc_engine.dll — run `npm run sfc-engine:build` in SellfileCreator");
    };
    assert!(!lib.version.is_empty(), "the library must report its version");
    println!("decision library version {}", lib.version);
}

/// A safeguard RESCUE survives the whole path: real preset, real captured
/// gear, through the ABI, into our shapes.
///
/// This is the claim the `.sfc` route exists for — on a `.hsf` these pieces
/// read as SELL, because the marker that explains them is stripped on export.
#[test]
fn a_real_preset_rescues_gear_a_hsf_would_have_sold() {
    let Some(lib) = load() else {
        panic!("no sfc_engine.dll — run `npm run sfc-engine:build` in SellfileCreator");
    };
    let root = repo_root();
    let sfc = std::fs::read_to_string(root.join("SellfileCreator/presets/lategame.sfc"))
        .expect("the lategame preset ships with the submodule");
    // The captured JSON-RPC packets SFC keeps as parity fixtures — the exact
    // wire shape the bridge and our store hold, so no transcoding happens.
    let fixture = |name: &str| -> serde_json::Value {
        let raw = std::fs::read_to_string(
            root.join("SellfileCreator/wasm/sfc_engine/tests/fixtures").join(name),
        )
        .expect("parity fixture");
        serde_json::from_str(&raw).expect("fixture is JSON")
    };
    let artifacts = fixture("artifacts_packet.json")["params"]["artifacts"].clone();
    let champions = fixture("champions_packet.json")["params"]["champions"].clone();

    let input = serde_json::json!({
        "sfc": sfc,
        "artifacts": artifacts,
        "champions": champions,
        // Verdicts only: the merged ruleset is tens of MB we never read, and
        // improvement chance costs several times the decision itself.
        "rules": false,
        "improvementChances": false,
    });
    let out = lib.decide(&input.to_string()).expect("the preset must decide");

    assert!(!out.verdicts.is_empty(), "the fixture vault is not empty");
    let rescued: Vec<i64> =
        out.verdicts.iter().filter(|v| v.safeguarded).map(|v| v.artifact_id).collect();
    assert!(
        !rescued.is_empty(),
        "lategame.sfc rescues gear on this vault; none reported means the \
         safeguard channel is not reaching us"
    );
    // A rescue is a KEEP by definition — the flag says "a rule would have
    // sold it and a safeguard won". Selling one would spend the gear.
    for v in out.verdicts.iter().filter(|v| v.safeguarded) {
        assert!(v.keep, "piece {} is safeguarded but not kept", v.artifact_id);
        assert!(v.matched, "a rescue means a rule matched");
    }
    println!("{} of {} pieces rescued by safeguards", rescued.len(), out.verdicts.len());
}

/// A malformed `.sfc` comes back as a readable failure, not a panic and not a
/// silent empty verdict list — an empty list would read as "nothing to sell".
#[test]
fn a_broken_document_fails_loudly() {
    let Some(lib) = load() else {
        panic!("no sfc_engine.dll — run `npm run sfc-engine:build` in SellfileCreator");
    };
    let input = serde_json::json!({ "sfc": "not a document", "artifacts": [] });
    let err = lib.decide(&input.to_string()).expect_err("a broken document must not succeed");
    let msg = err.to_string();
    assert!(msg.contains("parse"), "the reason should name the problem, got: {msg}");
}

/// The dev fallback finds a library built in the submodule, so a developer
/// who ran the build gets the real thing without staging a bundle.
#[test]
fn the_dev_tree_is_searched_when_nothing_is_bundled() {
    let found = lib_path(None, Some(&repo_root()));
    let expected = repo_root()
        .join("SellfileCreator/wasm/target/x86_64-pc-windows-msvc/release")
        .join(sfclink::decide::LIB_FILE);
    match found {
        Some(p) => assert_eq!(p, expected, "the dev build is the only fallback"),
        // A tree that never built it is the normal case, not a failure.
        None => assert!(!expected.exists(), "a built library must have been found"),
    }
    let _ = Path::new("");
}

/// The document route produces the SAME preview shape as the `.hsf` route,
/// and carries the rescue through to it.
///
/// This is the seam a wrong sell would come through: the library answers per
/// artifact id and the rest of each row stays ours, so a mismatched join
/// would attach one piece's verdict to another's slot and lock state.
#[test]
fn the_document_route_fills_the_preview_the_ui_reads() {
    let Some(lib) = load() else {
        panic!("no sfc_engine.dll — run `npm run sfc-engine:build` in SellfileCreator");
    };
    let root = repo_root();
    let sfc: serde_json::Value = serde_json::from_str(
        &std::fs::read_to_string(root.join("SellfileCreator/presets/lategame.sfc"))
            .expect("preset"),
    )
    .expect("a .sfc is a JSON document");
    let packet: serde_json::Value = serde_json::from_str(
        &std::fs::read_to_string(
            root.join("SellfileCreator/wasm/sfc_engine/tests/fixtures/artifacts_packet.json"),
        )
        .expect("fixture"),
    )
    .expect("JSON");
    let artifacts = packet["params"]["artifacts"].as_array().cloned().expect("rows");

    let preview =
        sfclink::server::decide_gear(&lib, &sfc, &artifacts, &serde_json::Value::Array(Vec::new()))
            .expect("the preset decides");

    assert_eq!(preview.total, artifacts.len(), "every row gets a verdict");
    assert_eq!(preview.keep + preview.sell, preview.total, "the counts partition the vault");
    assert_eq!(preview.items.len(), preview.total);

    // The join is by id, so each item must carry ITS OWN row's facts.
    for (item, raw) in preview.items.iter().zip(&artifacts) {
        assert_eq!(item.id, raw["id"].as_i64().expect("id"), "rows kept their order");
        assert_eq!(item.slot, raw["kindId"].as_i64().expect("kindId"), "slot came from this row");
        assert_eq!(item.locked, raw["readOnly"].as_bool().unwrap_or(false));
    }
    // A rescue is a keep that a rule had condemned — the state the whole
    // route exists for.
    assert!(preview.items.iter().any(|i| i.safeguarded), "the preset rescues gear on this vault");
    for item in preview.items.iter().filter(|i| i.safeguarded) {
        assert_eq!(item.verdict, sfclink::apply::Verdict::Keep);
    }
}

/// The live failure shape: SFC sends the document as an inline OBJECT under
/// `params.data`, and an EMPTY vault (nothing synced, game closed) is a real
/// state. Neither may fail the upload.
#[test]
fn the_document_arrives_as_an_object_and_an_empty_vault_still_answers() {
    let Some(lib) = load() else {
        panic!("no sfc_engine.dll — run `npm run sfc-engine:build` in SellfileCreator");
    };
    let root = repo_root();
    // Parsed to a Value: exactly what `params.data` holds on the wire.
    let document: serde_json::Value = serde_json::from_str(
        &std::fs::read_to_string(root.join("SellfileCreator/presets/lategame.sfc"))
            .expect("preset"),
    )
    .expect("a .sfc is a JSON document");

    let empty = serde_json::Value::Array(Vec::new());
    let preview = sfclink::server::decide_gear(&lib, &document, &[], &empty)
        .expect("an empty vault is not a failure — the user simply has nothing synced");
    assert_eq!(preview.total, 0);
}

/// The mythical bonus decides the same whichever key the producer spelled it
/// with — the parity the whole arrangement rests on.
///
/// The bridge sends the live bonus as `rValue` (`mValue` is dead in live
/// data), SFC's TS importer reads `mValue` alone, and the library SUMS both.
/// That sum is only right because a block fills one key or the other, so a
/// row carrying the bonus twice is judged with twice the stat — a threshold
/// the creator's own preview of the same sellfile never saw crossed.
///
/// The stock fixture cannot catch this: all 34 pieces have a zero bonus on
/// every block, so the vault is rewritten here into the three spellings and
/// the verdicts must agree piece for piece.
#[test]
fn a_mythical_bonus_decides_the_same_under_either_spelling() {
    let Some(lib) = load() else {
        panic!("no sfc_engine.dll — run `npm run sfc-engine:build` in SellfileCreator");
    };
    let root = repo_root();
    let sfc: serde_json::Value = serde_json::from_str(
        &std::fs::read_to_string(root.join("SellfileCreator/presets/lategame.sfc"))
            .expect("preset"),
    )
    .expect("a .sfc is a JSON document");
    let packet: serde_json::Value = serde_json::from_str(
        &std::fs::read_to_string(
            root.join("SellfileCreator/wasm/sfc_engine/tests/fixtures/artifacts_packet.json"),
        )
        .expect("fixture"),
    )
    .expect("JSON");

    // A live-shaped bonus on every substat: the wire's fixed point, 2^32 == 1.
    const BONUS: u64 = 4_294_967_296 * 5;
    // `which` places that bonus under the given key, leaving the other zero.
    let spell = |key: &str| -> Vec<serde_json::Value> {
        let mut rows = packet["params"]["artifacts"].as_array().cloned().expect("rows");
        for row in &mut rows {
            row["rarityId"] = serde_json::json!(6);
            let Some(subs) = row.get_mut("secondary").and_then(|s| s.as_array_mut()) else {
                continue;
            };
            for block in subs {
                block["mValue"] = serde_json::json!(0);
                block["rValue"] = serde_json::json!(0);
                block[key] = serde_json::json!(BONUS);
            }
        }
        rows
    };

    let none = serde_json::Value::Array(Vec::new());
    let decide = |rows: &[serde_json::Value]| {
        sfclink::server::decide_gear(&lib, &sfc, rows, &none).expect("the preset decides")
    };

    let as_m = decide(&spell("mValue"));
    let as_r = decide(&spell("rValue"));

    // The bonus is big enough to be worth testing: if neither spelling moved
    // a single verdict off the zero-bonus baseline, this proves nothing.
    let plain = decide(packet["params"]["artifacts"].as_array().expect("rows"));
    assert_ne!(
        (as_m.keep, as_m.sell),
        (plain.keep, plain.sell),
        "a +5 bonus on every substat must change some verdict, or this test is vacuous"
    );

    assert_eq!(
        (as_m.keep, as_m.sell),
        (as_r.keep, as_r.sell),
        "the bonus must decide the same under either spelling"
    );
    for (m, r) in as_m.items.iter().zip(&as_r.items) {
        assert_eq!(m.id, r.id, "same vault, same order");
        assert_eq!(
            m.verdict, r.verdict,
            "piece {} decided differently by which key carried its bonus",
            m.id
        );
        assert_eq!(m.safeguarded, r.safeguarded, "piece {} rescued differently", m.id);
    }
}

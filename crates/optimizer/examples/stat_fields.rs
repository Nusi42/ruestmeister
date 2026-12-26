//! Which bridge stat-block field carries what, measured on the real store —
//! a read-only RE aid for display questions ("is this bonus the mythical
//! pre-roll or the glyph?"). Prints, per artifact rarity, how many pieces
//! have a non-zero `glyphValue` / `mValue` / `rValue`, so a field can be
//! matched against the rarity that is supposed to grant it.
//!
//!   cargo run -p optimizer --release --example stat_fields -- [accountId]
//!
//! Db path defaults to `%APPDATA%\ruestmeister\index.db` (env `RUESTMEISTER_DB`).
//! Strictly read-only — safe while the app is open.

use serde_json::Value;
use std::collections::BTreeMap;

#[derive(Default)]
struct Tally {
    pieces: usize,
    with_glyph: usize,
    with_m: usize,
    with_r: usize,
    /// Non-zero blocks (not pieces) per field — a mythical pre-roll is one
    /// substat, a glyph one too, so counts near `pieces` mean "one per piece".
    blocks_glyph: usize,
    blocks_m: usize,
    blocks_r: usize,
}

fn main() {
    let account = std::env::args().nth(1);
    let db_path = std::env::var("RUESTMEISTER_DB").unwrap_or_else(|_| {
        format!("{}\\ruestmeister\\index.db", std::env::var("APPDATA").expect("APPDATA set"))
    });
    let conn =
        rusqlite::Connection::open_with_flags(&db_path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
            .expect("store opens read-only");

    let json: String = match &account {
        Some(id) => conn
            .query_row(
                "SELECT json FROM snapshots WHERE account_id = ?1 AND family = 'artifacts'",
                [id],
                |r| r.get(0),
            )
            .expect("account has an artifacts snapshot"),
        None => conn
            .query_row(
                "SELECT json FROM snapshots WHERE family = 'artifacts' ORDER BY updated_ms DESC LIMIT 1",
                [],
                |r| r.get(0),
            )
            .expect("store holds an artifacts snapshot"),
    };
    let root: Value = serde_json::from_str(&json).expect("artifacts snapshot parses");
    let rows = root.get("artifacts").and_then(Value::as_array).expect("artifacts array");

    let nz = |b: &Value, field: &str| b.get(field).and_then(Value::as_i64).unwrap_or(0) != 0;
    let mut by_rarity: BTreeMap<i64, Tally> = BTreeMap::new();
    for row in rows {
        let rarity = row.get("rarityId").and_then(Value::as_i64).unwrap_or(-1);
        let t = by_rarity.entry(rarity).or_default();
        t.pieces += 1;
        let blocks = ["primary", "ascend"]
            .iter()
            .filter_map(|k| row.get(*k))
            .filter(|v| v.is_object())
            .chain(
                row.get("secondary")
                    .and_then(Value::as_array)
                    .map(|a| a.iter())
                    .into_iter()
                    .flatten(),
            );
        let (mut g, mut m, mut r) = (0usize, 0usize, 0usize);
        for b in blocks {
            if nz(b, "glyphValue") {
                g += 1;
            }
            if nz(b, "mValue") {
                m += 1;
            }
            if nz(b, "rValue") {
                r += 1;
            }
        }
        t.blocks_glyph += g;
        t.blocks_m += m;
        t.blocks_r += r;
        t.with_glyph += usize::from(g > 0);
        t.with_m += usize::from(m > 0);
        t.with_r += usize::from(r > 0);
    }

    println!(
        "{:<8} {:>7} | {:>14} {:>14} {:>14}",
        "rarity", "pieces", "glyphValue", "mValue", "rValue"
    );
    println!("{:-<8} {:->7} + {:->14} {:->14} {:->14}", "", "", "", "", "");
    for (rarity, t) in &by_rarity {
        println!(
            "{:<8} {:>7} | {:>6} pc/{:<5} {:>6} pc/{:<5} {:>6} pc/{:<5}",
            rarity,
            t.pieces,
            t.with_glyph,
            t.blocks_glyph,
            t.with_m,
            t.blocks_m,
            t.with_r,
            t.blocks_r
        );
    }
    println!("\n(\"N pc/M\" = N pieces carry the field, across M stat blocks.)");
}

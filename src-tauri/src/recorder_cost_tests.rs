//! What the recorder's reads COST as a fight grows — a Hydra runs to about
//! 2000 turns, and the Battle page asks for the new rows, the board and the
//! fight list about once a second while it plays.

use super::{board_at, fight_meta, history_rows, row_sites, timeline_of, Fight};
use std::time::Instant;

/// A hooked fight of `n` windows: a turn's opening boundary (no command), then
/// the window its cast landed in, nine units with three effects each.
pub(crate) fn long_fight(n: usize) -> Fight {
    let unit = |id: i64, player: bool, hp: f64| {
        serde_json::json!({
            "slot": id, "id": id, "name": format!("U{id}"), "short_name": null,
            "type_id": 5000 + id, "level": 60, "grade": 6, "ascension": 0,
            "owner_id": if player { 0 } else { 1 }, "hp": hp, "damage_taken": 100_000.0 - hp,
            "turn_meter": 0.0, "stats": {}, "base_stats": {}, "skills": [], "status": [],
            "effects": (0..3).map(|k| serde_json::json!({
                "name": null, "kind": "DecreaseDefence", "category": null,
                "type_id": 150 + k, "turn_left": 2, "lifetime": 2,
                "producer_id": 1, "skill_type_id": 10 + k
            })).collect::<Vec<_>>()
        })
    };
    let turns: Vec<_> = (0..n)
        .map(|i| {
            let hp = 100_000.0 - (i / 2) as f64;
            let events = if i % 2 == 1 {
                vec![serde_json::json!({
                    "seq": i, "unix_ms": i, "turn": i / 2 + 1, "round": 1, "kind": 0,
                    "producer_id": 1, "producer_owner_id": 0, "target_id": 6,
                    "target_owner_id": 1, "skill_type_id": 11,
                    "casts": [], "heals": [], "effects": [], "stamina": [],
                    "deaths": [], "revives": [],
                    "hits": [{ "producer_id": 1, "producer_owner_id": 0, "skill_type_id": 11,
                        "target_id": 6, "target_owner_id": 1, "damage": 1.0, "hit_type": 0,
                        "lethal": false, "tick": false }]
                })]
            } else {
                vec![]
            };
            serde_json::json!({
                "turn": i / 2 + 1, "tick": i, "round": 1, "unix_ms": i as u64,
                "events": events,
                "snapshot": { "in_battle": true, "current_round": 1, "current_turn": i / 2 + 1,
                    "active_hero_id": 1, "active_hero_owner_id": 0,
                    "teams": [
                        { "index": 0, "is_player": true,
                          "units": (1..=4).map(|id| unit(id, true, 100_000.0)).collect::<Vec<_>>() },
                        { "index": 1, "is_player": false,
                          "units": (5..=9).map(|id| unit(id, false, hp)).collect::<Vec<_>>() }
                    ] }
            })
        })
        .collect();
    serde_json::from_value(serde_json::json!({
        "started_ms": 1_700_000_000_000u64, "hooked": true, "turns": turns
    }))
    .expect("long fight")
}

/// Microseconds `f` takes, the best of a few runs.
fn micros(mut f: impl FnMut()) -> u128 {
    (0..5)
        .map(|_| {
            let t = Instant::now();
            f();
            t.elapsed().as_micros()
        })
        .min()
        .unwrap_or(0)
}

/// Prints what one poll's reads cost at 500 and 2000 windows:
/// `cargo test -p ruestmeister recorder_read_costs -- --ignored --nocapture`.
#[test]
#[ignore = "a measurement, not a check"]
fn recorder_read_costs() {
    for n in [500, 2000, 4000] {
        let f = long_fight(n);
        let rows = row_sites(&f).len();
        let sites = micros(|| {
            std::hint::black_box(row_sites(&f));
        });
        let tail = micros(|| {
            std::hint::black_box(history_rows(&f, rows - 1));
        });
        let whole = micros(|| {
            std::hint::black_box(
                serde_json::to_vec(
                    &history_rows(&f, 0).into_iter().map(|(r, _)| r).collect::<Vec<_>>(),
                )
                .unwrap(),
            );
        });
        let whole_bytes = serde_json::to_vec(
            &history_rows(&f, 0).into_iter().map(|(r, _)| r).collect::<Vec<_>>(),
        )
        .unwrap()
        .len();
        println!("  whole history {whole} us ({whole_bytes} B)");
        let board = micros(|| {
            std::hint::black_box(board_at(&f, rows));
        });
        let mut fd = f.clone();
        for t in 1..=(n as i64 / 2) {
            fd.decisions.insert(
                t,
                serde_json::from_value(serde_json::json!({
                    "kind": "cast", "skill": "A2", "target": "Hydra", "fired": true,
                    "best": { "tried": 12, "next": { "skill": "A1", "target": "Hydra" } }
                }))
                .expect("decision"),
            );
        }
        let timeline = micros(|| {
            std::hint::black_box(serde_json::to_vec(&timeline_of(&f, 0)).unwrap());
        });
        let tl_tail = micros(|| {
            std::hint::black_box(serde_json::to_vec(&timeline_of(&f, n - 1)).unwrap());
        });
        println!("  timeline from the last step {tl_tail} us");
        let meta = micros(|| {
            std::hint::black_box(serde_json::to_vec(&fight_meta(0, &fd)).unwrap());
        });
        let meta_bytes = serde_json::to_vec(&fight_meta(0, &fd)).unwrap().len();
        let tl_bytes = serde_json::to_vec(&timeline_of(&f, 0)).unwrap().len();
        println!("  timeline {timeline} us ({tl_bytes} B), fight row {meta} us ({meta_bytes} B)");
        println!(
            "{n} windows, {rows} rows: row_sites {sites} us, new rows {tail} us, board {board} us"
        );
    }
}

/// A poll's reads cost the NEW steps: the fight list's row does not grow with
/// the fight (what was decided is read apart, `recorder_decisions`), and the
/// timeline read on from the last step held is that step, numbered and read
/// exactly as in the whole timeline.
#[test]
fn poll_reads_do_not_grow_with_the_fight() {
    let meta_bytes = |n: usize| {
        let mut f = long_fight(n);
        for t in 1..=(n as i64 / 2) {
            f.decisions.insert(
                t,
                serde_json::from_value(serde_json::json!({
                    "kind": "cast", "skill": "A2", "target": "Hydra", "fired": true
                }))
                .expect("decision"),
            );
        }
        serde_json::to_vec(&fight_meta(0, &f)).unwrap().len()
    };
    let (short, long) = (meta_bytes(40), meta_bytes(2000));
    assert!(long <= short + 8, "the fight list's row grew with the fight: {short} B -> {long} B");

    let f = long_fight(2000);
    let whole = serde_json::to_value(timeline_of(&f, 0)).unwrap();
    let tail = serde_json::to_value(timeline_of(&f, 1998)).unwrap();
    assert_eq!(tail.as_array().map(Vec::len), Some(2));
    assert_eq!(tail[0], whole[1998]);
    assert_eq!(tail[1], whole[1999]);
}

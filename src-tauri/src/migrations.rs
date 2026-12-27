//! The account store's migrations — the ONE place an older shape of a stored
//! document is turned into the live one (docs/stored-data.md, "Legacy is resolved where
//! data is READ"). Runs on `Store::open` and again after a bundle is restored
//! (a restore is a read of somebody else's disk), rewrites every row it
//! touches in the live shape, and records the version reached, so past the
//! loader the app knows exactly one shape: no retired field is tolerated in a
//! decoder, no "legacy" branch sits in the solver or a component.
//!
//! A step is a frozen record of two spellings: it names stored keys as the
//! literals they were and are, and must NOT follow a later rename — which is
//! the one reason string literals of stored keys are allowed here. Every step
//! is kept for good and tested against a fixture of the old row.
//!
//! A step is NAMED for what it changed, and nothing else. The date belongs in
//! the section comment above it (where a reader judging whether a user's store
//! can still hold that shape will look) and in git; `run`'s `if at < N` ladder
//! is what orders them. Dating the identifier too — `m_2026_09_14_…` — said it
//! a third time, made the one thing a name owes the reader fight for space, and
//! did not even order the steps uniquely, two of them sharing a date.

use gamelink::place::{complete_place, place_of_pick, place_of_stage_id, FightPlace};
use gamelink::surface::surface;
use rusqlite::Connection;
use serde_json::{json, Map, Value};
use std::collections::HashMap;

/// The version the newest step brings a store to. Bump with every step.
pub const CURRENT: i64 = 36;

/// Marks a store that holds rows of version `at` ([`CURRENT`] where they were
/// written), so [`run`] takes the steps after it and no other.
pub fn starts_at(conn: &Connection, at: i64) -> Result<(), String> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);",
    )
    .map_err(appconfig::internal)?;
    conn.execute(
        "INSERT OR REPLACE INTO meta (key, value) VALUES ('schema_version', ?1)",
        [at.to_string()],
    )
    .map(|_| ())
    .map_err(appconfig::internal)
}

/// Runs every step the store has not reached yet. Idempotent: a store at
/// [`CURRENT`] is left alone.
pub fn run(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);",
    )
    .map_err(appconfig::internal)?;
    let at: i64 = conn
        .query_row("SELECT value FROM meta WHERE key = 'schema_version'", [], |r| {
            r.get::<_, String>(0)
        })
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(0);
    if at < 1 {
        one_place(conn)?;
    }
    if at < 2 {
        enemy_carries_place(conn)?;
    }
    if at < 3 {
        stamps_are_tags(conn)?;
    }
    if at < 4 {
        areas_with_a_door(conn)?;
    }
    if at < 5 {
        fight_switches(conn)?;
    }
    if at < 6 {
        fight_way(conn)?;
    }
    if at < 7 {
        play_ahead_settings(conn)?;
    }
    if at < 8 {
        one_target_per_side(conn)?;
    }
    if at < 9 {
        otherwise_is_a_pick(conn)?;
    }
    if at < 10 {
        rankings_read_a_number(conn)?;
    }
    if at < 11 {
        a_team_plays_where_it_fights(conn)?;
    }
    if at < 12 {
        a_team_plays_where_it_is_built_for(conn)?;
    }
    if at < 13 {
        a_team_drafts_for_live_arena(conn)?;
    }
    if at < 14 {
        the_way_moves_to_the_legs(conn)?;
    }
    if at < 15 {
        each_routines_row(conn, rows_take_the_legs_way)?;
    }
    if at < 16 {
        each_teams_row(conn, tag_team_plays_at_the_arena)?;
    }
    if at < 17 {
        each_teams_row(conn, named_targets_become_a_list)?;
    }
    if at < 18 {
        // Step 18: step 17 again. A build from before it shares
        // this store (another clone, a downgrade) and wrote its one-name
        // targets back after the store had reached 17. Idempotent.
        each_teams_row(conn, named_targets_become_a_list)?;
    }
    if at < 19 {
        each_teams_row(conn, rules_become_battle_goal)?;
    }
    if at < 20 {
        answers_become_draft_calls_by_roster(conn)?;
    }
    if at < 21 {
        each_teams_row(conn, any_is_at_least_one)?;
    }
    if at < 22 {
        each_teams_row(conn, weakest_is_ranked)?;
    }
    if at < 23 {
        each_teams_row(conn, the_goal_searches)?;
    }
    if at < 24 {
        each_teams_row(conn, the_way_searches)?;
    }
    if at < 25 {
        leaders_name_members_by_roster(conn)?;
    }
    if at < 26 {
        each_teams_row(conn, best_ahead_becomes_a_turn)?;
    }
    if at < 27 {
        each_routines_row(conn, searches_count_turns)?;
    }
    if at < 28 {
        each_routines_row(conn, pre_play_goes_to_each_team)?;
    }
    if at < 29 {
        each_routines_row(conn, boss_rows_take_their_pre_play)?;
    }
    if at < 30 {
        each_place_row(conn, forest_places_spell_the_ladder_key)?;
    }
    if at < 31 {
        each_place_row(conn, clan_boss_places_spell_the_tier)?;
        each_routines_row(conn, clan_boss_legs_spell_the_tier)?;
    }
    if at < 32 {
        each_routines_row(conn, tag_team_way_goes_to_each_team)?;
    }
    if at < 33 {
        each_routines_row(conn, city_and_forest_name_a_gear_team)?;
    }
    if at < 34 {
        each_aura_row(conn)?;
    }
    if at < 35 {
        each_routines_row(conn, pre_play_is_a_setting_of_its_own)?;
    }
    if at < 36 {
        each_teams_row(conn, the_search_goes_back_from_the_goal)?;
    }
    if at < CURRENT {
        conn.execute(
            "INSERT INTO meta (key, value) VALUES ('schema_version', ?1)
             ON CONFLICT(key) DO UPDATE SET value = ?1",
            [CURRENT.to_string()],
        )
        .map_err(appconfig::internal)?;
    }
    Ok(())
}

/// A restore brought rows in from another machine's disk, in whatever shape
/// that machine wrote them: run the document steps over them again. The
/// version row stays — it says what THIS store's own rows reached.
pub fn after_restore(conn: &Connection) -> Result<(), String> {
    one_place(conn)?;
    enemy_carries_place(conn)?;
    stamps_are_tags(conn)?;
    areas_with_a_door(conn)?;
    each_place_row(conn, forest_places_spell_the_ladder_key)?;
    each_place_row(conn, clan_boss_places_spell_the_tier)?;
    each_routines_row(conn, clan_boss_legs_spell_the_tier)?;
    // The legs take their teams' ways before the battle steps drop them,
    // then hand them on to their rows.
    ways_reach_the_legs(conn)?;
    each_routines_row(conn, rows_take_the_legs_way)?;
    each_routines_row(conn, searches_count_turns)?;
    each_routines_row(conn, pre_play_goes_to_each_team)?;
    each_routines_row(conn, boss_rows_take_their_pre_play)?;
    each_routines_row(conn, pre_play_is_a_setting_of_its_own)?;
    // The draft calls read their members' types off the account's roster
    // first; the battle-half list's own pass then finds nothing left to do.
    answers_become_draft_calls_by_roster(conn)?;
    // The battle-half steps, from the one list a team file takes them from.
    BATTLE_STEPS.iter().try_for_each(|step| each_teams_row(conn, *step))?;
    // After `lead_joins_the_draft` (a battle step) wrote any `leaders` there.
    leaders_name_members_by_roster(conn)?;
    each_aura_row(conn)
}

/// A step over ONE team's battle half: true when it changed the half.
type BattleStep = fn(&mut Map<String, Value>) -> bool;

/// The battle-half steps, oldest first — the order a document that never
/// passed the store (a team file) takes them in.
const BATTLE_STEPS: [BattleStep; 22] = [
    run_mode_becomes_switches,
    switches_become_the_way,
    the_way_loses_its_settings,
    targets_become_one_per_side,
    otherwise_becomes_stop,
    yes_no_rankings_become_counts,
    plays_where_it_fights,
    plays_go,
    lead_joins_the_draft,
    team_stores_no_way,
    tag_team_plays_at_the_arena,
    named_targets_become_a_list,
    rules_become_battle_goal,
    answers_become_draft_calls,
    any_is_at_least_one,
    weakest_is_ranked,
    the_goal_searches,
    the_way_searches,
    best_ahead_becomes_a_turn,
    battle_forest_places_spell_the_ladder_key,
    battle_clan_boss_places_spell_the_tier,
    the_search_goes_back_from_the_goal,
];

/// A team file's body is a team as SOME build once wrote it, and it never
/// passes the store: `teamfile::team_import` is its one loader and runs the
/// battle-half steps over it here, so the frontend's shape guard sees the
/// live shape from a file exactly as it does from the store.
///
/// `roster` is the IMPORTING account's (hero id → type id). Step 20 reads an
/// old answer's member through it, and takes the type only when it is one of
/// the file's own members: hero ids are small numbers every account reuses,
/// so another account's id must not name a champion of this one. It runs
/// first — no earlier step touches `live.answers`, and the list's own pass
/// then finds nothing left to do.
pub fn team_file(team: &mut Value, roster: &dyn Fn(i64) -> Option<i64>) {
    let base = |ty: i64| surface().battle.skill_kit.base_type(ty);
    let members: std::collections::HashSet<i64> = team
        .get("members")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|m| m.get("type_id")?.as_i64())
        .map(base)
        .collect();
    let type_of = |h: i64| roster(h).filter(|ty| members.contains(&base(*ty)));
    if let Some(battle) = team.get_mut("battle").and_then(Value::as_object_mut) {
        answers_become_draft_calls_with(battle, &type_of);
        for step in BATTLE_STEPS {
            step(battle);
        }
    }
    leaders_name_file_members(team);
    // The optimizer setup that rides along (`optimizer`, format 2) holds
    // contexts too: the plan's own and each member's.
    aura_lines_say_amount(team);
}

// ---------------------------------------------------------------------------
// Step 34: an aura line says `amount`, and on ACC and RES it
// counts POINTS.
//
// The Optimizer's aura line was `{ axis, percent }`, every axis a fraction of
// the champion's base. In the game an ACC or RES aura adds flat points, so the
// line is now `{ axis, amount }` and the axis decides what `amount` counts:
// points on ACC (axis 5) and RES (axis 4), a fraction
// everywhere else. What the user typed keeps the number they saw: "30%" on ACC
// (stored 0.3) becomes 30 points, the way the field reads it now; every other
// axis keeps its fraction as it was.
//
// Found by SHAPE — an `aura` list of `{ axis, percent }` — wherever a context
// sits: a champion's settings row, a team plan and each member's copy, the
// scratch plan, saved configs, the run queue, the last and the past runs, and
// a team file's optimizer setup. A leader's own aura (`{ stat, absolute,
// amount }`) has no `percent` and is never touched.
// ---------------------------------------------------------------------------

/// Every table and snapshot family whose JSON can hold an optimizer context,
/// through [`aura_lines_say_amount`], written back where it changed.
fn each_aura_row(conn: &Connection) -> Result<(), String> {
    for (table, filter) in [
        ("snapshots", "WHERE family IN ('teams', 'optimizerUi', 'optimizerQueue')"),
        ("settings", ""),
        ("presets", ""),
        ("runs", ""),
        ("optimizer_history", ""),
    ] {
        each_json_row(conn, table, filter, aura_lines_say_amount)?;
    }
    Ok(())
}

/// Rewrites every `{ axis, percent }` line of every `aura` list in `v`.
/// True when one changed.
fn aura_lines_say_amount(v: &mut Value) -> bool {
    each_object(v, &|map| {
        let Some(Value::Array(lines)) = map.get_mut("aura") else { return false };
        let mut changed = false;
        for line in lines {
            let Some(l) = line.as_object_mut() else { continue };
            if l.contains_key("amount") {
                continue;
            }
            let (Some(axis), Some(percent)) =
                (l.get("axis").and_then(Value::as_i64), l.get("percent").and_then(Value::as_f64))
            else {
                continue;
            };
            l.remove("percent");
            // RES and ACC: the fraction becomes the points it was typed as.
            // Rounded, so 0.3 reads back as 30 and not 30.000000000000004.
            let amount = if axis == 4 || axis == 5 {
                (percent * 100.0 * 1e9).round() / 1e9
            } else {
                percent
            };
            l.insert("amount".into(), json!(amount));
            changed = true;
        }
        changed
    })
}

// ---------------------------------------------------------------------------
// Step 29: a Grim Forest boss row has its own "Use pre-play".
//
// A boss row (`bosses.<difficulty>[]`) whose `planTeamId` named a team
// played that team's plan with its difficulty's pre-play
// (`prePlay.<difficulty>`, missing = off). The row now carries its own
// `prePlay` beside its own way, so a row with a team
// takes its difficulty's value (null where off); a row on the difficulty's
// way still plays the difficulty's and gets null. A row that has `prePlay`
// already is left alone.
// ---------------------------------------------------------------------------

/// Every step of every routine in a routines document, to be changed in place.
fn routine_steps(
    routines: &mut Value,
) -> impl Iterator<Item = &mut serde_json::Map<String, Value>> {
    routines
        .get_mut("list")
        .and_then(Value::as_array_mut)
        .into_iter()
        .flatten()
        .filter_map(|r| r.get_mut("steps").and_then(Value::as_array_mut))
        .flatten()
        .filter_map(Value::as_object_mut)
}

fn boss_rows_take_their_pre_play(routines: &mut Value) -> bool {
    let mut changed = false;
    for step in
        routine_steps(routines).filter(|s| s.get("k").and_then(Value::as_str) == Some("grimForest"))
    {
        let per = step.get("prePlay").cloned().unwrap_or(Value::Null);
        let Some(bosses) = step.get_mut("bosses").and_then(Value::as_object_mut) else { continue };
        for (difficulty, rows) in bosses.iter_mut() {
            let Some(rows) = rows.as_array_mut() else { continue };
            for row in rows.iter_mut().filter_map(Value::as_object_mut) {
                if row.contains_key("prePlay") {
                    continue;
                }
                let own = row.get("planTeamId").is_some_and(|v| !v.is_null());
                let value = if own { per.get(difficulty).cloned() } else { None };
                row.insert("prePlay".into(), value.unwrap_or(Value::Null));
                changed = true;
            }
        }
    }
    changed
}

// ---------------------------------------------------------------------------
// Step 36: the search for better skill casts goes back from the goal alone.
//
// A Hydra team's "Better skill casts" could also search before each devour
// counter (`search.places`: `goal` | `devour` | `both`). The choice is gone:
// every search goes back from where the battle goal asks for a retry, so
// `places` is dropped. Routine legs keep no search settings since step 35.
// ---------------------------------------------------------------------------

fn the_search_goes_back_from_the_goal(battle: &mut Map<String, Value>) -> bool {
    battle
        .get_mut("search")
        .and_then(Value::as_object_mut)
        .is_some_and(|search| search.remove("places").is_some())
}

// ---------------------------------------------------------------------------
// Step 35: pre-play is a setting of its own.
//
// Pre-play was a way (`ahead` = Battle plan with it, `bestAhead` = Best move
// with it) on a team leg and a Clan Boss row, and a search setting
// (`{turns, from, places, notBefore}`, null = off) on the other legs. It is
// now `"off" | "on" | "search"` beside the way, and the search's numbers
// live on the team's battle plan alone. The stored
// numbers are RESET, not moved onto teams; what survives is their sense:
//
// - a team leg: `ahead` becomes `plan` + "on", `bestAhead` `best` + "on";
//   `how.search` is dropped; no pre-play stored reads "off".
// - Clan Boss: `ahead` (it searched for the most damage) becomes `plan` +
//   "search", `bestAhead` `best` + "off" (the Demon Lord offers no On);
//   the leg's one `search` is dropped. `prePlay` is a map by row id.
// - every other stored setting: an object with turns > 0 is "search", one
//   without is "on", null is "off". Where the way it sat beside never
//   drove (a Faction Wars or Iron Twins row, a Doom Tower leg not on
//   `plan`/`best`; a Grim Forest difficulty with no plan team nor BEST; a
//   Classic team on `auto`) it was ignored, and stays off — pre-play now
//   plays with the game's Auto too, so keeping it would change the leg.
//
// A value already a word is left alone.
// ---------------------------------------------------------------------------

fn pre_play_is_a_setting_of_its_own(routines: &mut Value) -> bool {
    /// One stored setting as its word; None when it is one already.
    fn word(v: Option<&Value>, drove: bool) -> Option<Value> {
        let w = match v {
            None | Some(Value::Null) => "off",
            Some(Value::Object(_)) if !drove => "off",
            Some(Value::Object(o)) => {
                if o.get("turns").and_then(Value::as_f64).is_some_and(|t| t > 0.0) {
                    "search"
                } else {
                    "on"
                }
            }
            Some(_) => return None,
        };
        Some(json!(w))
    }
    /// `prePlay` on `o` as its word; true when it changed.
    fn own(o: &mut Map<String, Value>, drove: bool) -> bool {
        match word(o.get("prePlay"), drove) {
            Some(w) => {
                o.insert("prePlay".into(), w);
                true
            }
            None => false,
        }
    }
    let drives = |how: Option<&Value>| matches!(how.and_then(Value::as_str), Some("plan" | "best"));
    let mut changed = false;
    for step in routine_steps(routines) {
        let k = step.get("k").and_then(Value::as_str).unwrap_or("").to_owned();
        match k.as_str() {
            "team" => {
                let Some(how) = step.get_mut("how").and_then(Value::as_object_mut) else {
                    continue;
                };
                let old = match how.get("way").and_then(Value::as_str) {
                    Some("ahead") => Some("plan"),
                    Some("bestAhead") => Some("best"),
                    _ => None,
                };
                if let Some(way) = old {
                    how.insert("way".into(), json!(way));
                    how.insert("prePlay".into(), json!("on"));
                    changed = true;
                } else if !how.contains_key("prePlay") {
                    how.insert("prePlay".into(), json!("off"));
                    changed = true;
                }
                changed |= how.remove("search").is_some();
            }
            "clanBoss" => {
                changed |= step.remove("search").is_some();
                let mut per = match step.get("prePlay") {
                    Some(Value::Object(m)) => m.clone(),
                    _ => Map::new(),
                };
                if let Some(ways) = step.get_mut("ways").and_then(Value::as_object_mut) {
                    for (id, w) in ways.iter_mut() {
                        let (way, pre) = match w.as_str() {
                            Some("ahead") => ("plan", "search"),
                            Some("bestAhead") => ("best", "off"),
                            _ => continue,
                        };
                        *w = json!(way);
                        per.insert(id.clone(), json!(pre));
                        changed = true;
                    }
                }
                if !matches!(step.get("prePlay"), Some(Value::Object(_))) {
                    changed = true;
                }
                step.insert("prePlay".into(), Value::Object(per));
            }
            "factionWars" | "ironTwins" => {
                let Some(rows) = step.get_mut("rows").and_then(Value::as_array_mut) else {
                    continue;
                };
                for row in rows.iter_mut().filter_map(Value::as_object_mut) {
                    let drove = drives(row.get("how"));
                    changed |= own(row, drove);
                }
            }
            "doomTower" => {
                let drove = drives(step.get("how"));
                changed |= own(step, drove);
            }
            "cursedCity" => changed |= own(step, true),
            "grimForest" => {
                let plans = step.get("plans").cloned().unwrap_or(Value::Null);
                let best: Vec<String> = step
                    .get("best")
                    .and_then(Value::as_array)
                    .into_iter()
                    .flatten()
                    .filter_map(|v| v.as_str().map(str::to_owned))
                    .collect();
                if let Some(per) = step.get_mut("prePlay").and_then(Value::as_object_mut) {
                    for (d, v) in per.iter_mut() {
                        let drove = plans.get(d).is_some_and(Value::is_string) || best.contains(d);
                        if let Some(w) = word(Some(v), drove) {
                            *v = w;
                            changed = true;
                        }
                    }
                }
                if let Some(bosses) = step.get_mut("bosses").and_then(Value::as_object_mut) {
                    for row in bosses
                        .values_mut()
                        .filter_map(Value::as_array_mut)
                        .flatten()
                        .filter_map(Value::as_object_mut)
                    {
                        changed |= own(row, true);
                    }
                }
            }
            "arena" if step.get("kind").and_then(Value::as_str) == Some("classic") => {
                let ways = step.get("ways").cloned().unwrap_or(Value::Null);
                if let Some(per) = step.get_mut("prePlay").and_then(Value::as_object_mut) {
                    for (id, v) in per.iter_mut() {
                        let drove = ways.get(id).and_then(Value::as_str) != Some("auto");
                        if let Some(w) = word(Some(v), drove) {
                            *v = w;
                            changed = true;
                        }
                    }
                }
            }
            _ => {}
        }
    }
    changed
}

// ---------------------------------------------------------------------------
// Step 33: a Cursed City or Grim Forest leg names a gear team.
//
// Both had the switch every leg has, `gear`, and put on the saved gear of
// the battle plan's team (none on auto or BEST). The gear now comes from
// ONE team the leg names, apart from its battle mode,
// and the switch is gone from both:
//
// - Cursed City: `gear` on becomes `gearTeamId` = its `planTeamId`, off or
//   without a plan team = null (no change). A team placed at a stage still
//   wears its own saved gear while the leg equips;
//   a leg that had the switch on and no plan team cannot say "equip" any
//   more, so its placed teams equip nothing until a gear team is picked.
// - Grim Forest: `gear` on becomes `gearTeams` per difficulty = that
//   difficulty's plan team (`plans`), else its deck team; off = none. Every
//   difficulty the game has gets one, ticked or not: a missing entry reads
//   as the deck team, so a difficulty ticked later would start equipping.
//
// A leg that already names its gear team has nothing to do.
// ---------------------------------------------------------------------------

fn city_and_forest_name_a_gear_team(routines: &mut Value) -> bool {
    let mut changed = false;
    for step in routine_steps(routines) {
        let k = step.get("k").and_then(Value::as_str).unwrap_or("").to_owned();
        if k != "cursedCity" && k != "grimForest" {
            continue;
        }
        let Some(gear) = step.remove("gear") else { continue };
        changed = true;
        let on = gear.as_bool() == Some(true);
        if k == "cursedCity" {
            let team = step.get("planTeamId").filter(|v| on && v.is_string()).cloned();
            step.entry("gearTeamId").or_insert(team.unwrap_or(Value::Null));
            continue;
        }
        if step.contains_key("gearTeams") {
            continue;
        }
        let plans = step.get("plans").cloned().unwrap_or(Value::Null);
        // The game's difficulties are the keys its per-difficulty resources
        // are named by; a ticked one the SSOT does not know is kept too.
        let every = surface().key_legs.grim_forest.account.redraws.keys().map(String::as_str);
        let per: Map<String, Value> = step
            .get("difficulties")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(Value::as_str)
            .chain(every)
            .map(|d| {
                let gear = match plans.get(d).and_then(Value::as_str) {
                    _ if !on => json!({ "k": "none" }),
                    Some(id) => json!({ "k": "team", "teamId": id }),
                    None => json!({ "k": "deck" }),
                };
                (d.to_owned(), gear)
            })
            .collect();
        step.insert("gearTeams".into(), Value::Object(per));
    }
    changed
}

// ---------------------------------------------------------------------------
// Step 32: a Tag Team leg's way belongs to each of its teams.
//
// A Tag Team leg had ONE way for the whole series, `how` ("quick", "auto"
// or "plan"). It is now each team's own, in `ways`
// by team id as Classic's is: every id in `teamIds` takes the leg's way, so
// the leg plays as it did (all quick is a quick battle; all "auto" or all
// "plan" plays one battle at a time, each as before). A team not named
// plays quick. Classic's `how` was always "auto" and unused since step 15:
// it is dropped. Either way no arena leg keeps a `how`.
// ---------------------------------------------------------------------------

fn tag_team_way_goes_to_each_team(routines: &mut Value) -> bool {
    let mut changed = false;
    for step in routine_steps(routines) {
        if step.get("k").and_then(Value::as_str) != Some("arena") {
            continue;
        }
        let Some(how) = step.remove("how") else { continue };
        changed = true;
        if step.get("kind").and_then(Value::as_str) != Some("tagTeam") {
            continue;
        }
        let way = how.as_str().filter(|w| matches!(*w, "auto" | "plan")).unwrap_or("quick");
        let ids = step.get("teamIds").and_then(Value::as_array).cloned().unwrap_or_default();
        let ways: Map<String, Value> = ids
            .iter()
            .filter_map(Value::as_i64)
            .map(|id| (id.to_string(), Value::from(way)))
            .collect();
        step.insert("ways".into(), Value::Object(ways));
    }
    changed
}

// ---------------------------------------------------------------------------
// Step 28: "Use pre-play" belongs to each team of a leg.
//
// A Faction Wars, Iron Twins or Classic Arena leg had ONE pre-play switch,
// `prePlay` ({turns, from?, places} or null), for every team it fields that
// played by plan. It is now each team's own (per
// crypt, per keep, per team), so BEST and a plan can sit side by side with
// and without it. The leg's one value goes onto every row (Faction Wars,
// Iron Twins: `rows[].prePlay`) or every team it lists (Classic: `prePlay`
// becomes a map by team id over `teamIds`; off = an empty map). A row
// whose way the game plays keeps the value too and ignores it, exactly as
// it ignored the leg's: nothing plays differently. Runs after step 27, so
// the value is already in turns.
// ---------------------------------------------------------------------------

fn pre_play_goes_to_each_team(routines: &mut Value) -> bool {
    let mut changed = false;
    for step in routine_steps(routines) {
        let k = step.get("k").and_then(Value::as_str).unwrap_or("").to_owned();
        let classic = k == "arena" && step.get("kind").and_then(Value::as_str) == Some("classic");
        if k == "factionWars" || k == "ironTwins" {
            let Some(one) = step.remove("prePlay") else { continue };
            if let Some(rows) = step.get_mut("rows").and_then(Value::as_array_mut) {
                for row in rows.iter_mut().filter_map(Value::as_object_mut) {
                    row.entry("prePlay").or_insert_with(|| one.clone());
                }
            }
            changed = true;
        } else if classic {
            // The old shape is one setting (it holds `turns`) or off (null);
            // a map by team id never holds `turns`.
            let old = match step.get("prePlay") {
                Some(Value::Null) => Some(Value::Null),
                Some(v) if v.get("turns").is_some() => Some(v.clone()),
                _ => None,
            };
            let Some(one) = old else { continue };
            let ids = step.get("teamIds").and_then(Value::as_array).cloned().unwrap_or_default();
            let per: Map<String, Value> = if one.is_null() {
                Map::new()
            } else {
                ids.iter()
                    .filter_map(Value::as_i64)
                    .map(|id| (id.to_string(), one.clone()))
                    .collect()
            };
            step.insert("prePlay".into(), Value::Object(per));
            changed = true;
        }
    }
    changed
}

// ---------------------------------------------------------------------------
// Step 27: a leg's search for better moves counts TURNS.
//
// "Checked ahead" searched for a time, `{ minutes, reach }` (reach: moves of
// ours, null = until the time was up). It now has no clock:
// `{ turns, places }`. 0 minutes was off; a reach of N moves is
// the nearest reach offered then, an open one the default then (12); it went
// back from the devour counters AND the end, so it keeps both: `both`. The
// values are frozen as they were that day. A setting sits on a team leg's
// `how.search`, the Clan Boss leg's `search`, and the other legs' `prePlay`
// (Grim Forest's per difficulty).
// ---------------------------------------------------------------------------

fn searches_count_turns(routines: &mut Value) -> bool {
    /// One stored setting: true when it was the old shape.
    fn one(v: &mut Value) -> bool {
        let Some(o) = v.as_object() else { return false };
        if !o.contains_key("minutes") || o.contains_key("turns") {
            return false;
        }
        const OFFERED: [i64; 9] = [3, 6, 12, 24, 48, 60, 72, 84, 96];
        let turns = if o.get("minutes").and_then(Value::as_f64) == Some(0.0) {
            0
        } else {
            match o.get("reach").and_then(Value::as_f64).filter(|r| *r >= 1.0) {
                // The first of two equally near, as the app's own pick took it.
                Some(r) => OFFERED.iter().copied().fold(OFFERED[0], |a, b| {
                    if (b as f64 - r).abs() < (a as f64 - r).abs() {
                        b
                    } else {
                        a
                    }
                }),
                None => 12,
            }
        };
        *v = json!({ "turns": turns, "places": "both" });
        true
    }
    let mut changed = false;
    for step in routine_steps(routines) {
        if let Some(v) = step.get_mut("how").and_then(|h| h.get_mut("search")) {
            changed |= one(v);
        }
        if let Some(v) = step.get_mut("search") {
            changed |= one(v);
        }
        if let Some(v) = step.get_mut("prePlay") {
            if !one(v) {
                // Grim Forest: one per difficulty.
                if let Some(per) = v.as_object_mut() {
                    for x in per.values_mut() {
                        changed |= one(x);
                    }
                }
            } else {
                changed = true;
            }
        }
    }
    changed
}

// ---------------------------------------------------------------------------
// Step 26: BEST "Plan before the battle" is gone.
//
// A BEST step aiming `ahead` marked where pre-play's search for better moves
// tried every move; everywhere else, live and in the copies, the game's Auto
// played it. The search now picks its own points, a reach in turns before
// each devour counter and the end, so the aim goes.
// Such a step becomes what it played live: a TURN step for this turn
// (`{kind:"auto"}`), keeping its id, its IF lines and its on/off.
// ---------------------------------------------------------------------------

fn best_ahead_becomes_a_turn(battle: &mut Map<String, Value>) -> bool {
    fn walk(v: &mut Value) -> bool {
        match v {
            Value::Array(items) => items.iter_mut().fold(false, |c, x| walk(x) | c),
            Value::Object(o) => {
                let ahead = o.get("kind").and_then(Value::as_str) == Some("best")
                    && o.get("aim").and_then(Value::as_str) == Some("ahead");
                if ahead {
                    o.remove("aim");
                    o.insert("kind".into(), json!("auto"));
                }
                o.values_mut().fold(ahead, |c, x| walk(x) | c)
            }
            _ => false,
        }
    }
    battle.values_mut().fold(false, |changed, v| walk(v) | changed)
}

// ---------------------------------------------------------------------------
// Step 25: the leader order names MEMBERS, not kinds.
//
// `battle.live.leaders` held type ids, the first member of that kind leading.
// Two copies of one champion can differ in blessing, relic and masteries,
// which can change the battle's pace, so the order
// names the copy: `battle.live.leaderIds`, hero ids of the team's members.
// Each stored kind becomes the first member of that kind in the team's order
// not already named, read off the account's roster or the team's `absent`
// members; a kind no member has is lost. A team file names nobody's copy, so
// there each kind becomes the INDEX of the first such member of the file,
// `leaderMembers` beside the team, which the importer turns into its own ids.
// Where `leaderIds` already stands, it wins.
// ---------------------------------------------------------------------------

fn leaders_name_members_by_roster(conn: &Connection) -> Result<(), String> {
    each_team_by_roster(conn, |team, type_of| {
        let members: Vec<(i64, Option<i64>)> = team
            .get("order")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(Value::as_i64)
            .map(|h| (h, type_of(h)))
            .collect();
        let Some(live) =
            team.get_mut("battle").and_then(|b| b.get_mut("live")).and_then(Value::as_object_mut)
        else {
            return false;
        };
        let Some(kinds) = live.remove("leaders") else { return false };
        if !live.contains_key("leaderIds") {
            live.insert("leaderIds".into(), json!(first_of_each_kind(&kinds, &members)));
        }
        true
    })
}

/// The team file's half of step 25: kinds become member indexes.
fn leaders_name_file_members(team: &mut Value) {
    let members: Vec<(i64, Option<i64>)> = team
        .get("members")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .enumerate()
        .map(|(i, m)| (i as i64, m.get("type_id").and_then(Value::as_i64)))
        .collect();
    let Some(live) =
        team.get_mut("battle").and_then(|b| b.get_mut("live")).and_then(Value::as_object_mut)
    else {
        return;
    };
    let Some(kinds) = live.remove("leaders") else { return };
    live.remove("leaderIds");
    let picked = first_of_each_kind(&kinds, &members);
    if let Some(t) = team.as_object_mut() {
        t.entry("leaderMembers").or_insert(json!(picked));
    }
}

/// For each kind in `kinds` (type ids), the first of `members` (id, type)
/// of that kind not already picked, any grade; a kind nobody has is lost.
fn first_of_each_kind(kinds: &Value, members: &[(i64, Option<i64>)]) -> Vec<i64> {
    let base = |ty: i64| surface().battle.skill_kit.base_type(ty);
    let mut picked: Vec<i64> = Vec::new();
    for kind in kinds.as_array().into_iter().flatten().filter_map(Value::as_i64) {
        let hit = members
            .iter()
            .find(|(id, ty)| !picked.contains(id) && ty.is_some_and(|ty| base(ty) == base(kind)));
        if let Some((id, _)) = hit {
            picked.push(*id);
        }
    }
    picked
}

/// Runs one battle-half step over every team of every stored teams document
/// and writes back the documents it changed.
fn each_teams_row(conn: &Connection, step: BattleStep) -> Result<(), String> {
    each_family_row(conn, "teams", |_, doc| each_team_battle(doc, step))
}

/// Runs `step` over every account's `family` document (it gets the account
/// id too) and writes back the documents it changed.
fn each_family_row(
    conn: &Connection,
    family: &str,
    mut step: impl FnMut(&str, &mut Value) -> bool,
) -> Result<(), String> {
    for (account, raw) in snapshot_rows(conn, family)? {
        let Ok(mut doc) = serde_json::from_str::<Value>(&raw) else { continue };
        if !step(&account, &mut doc) {
            continue;
        }
        conn.execute(
            "UPDATE snapshots SET json = ?3 WHERE account_id = ?1 AND family = ?2",
            rusqlite::params![account, family, doc.to_string()],
        )
        .map_err(appconfig::internal)?;
    }
    Ok(())
}

/// The teams document: every team's battle half.
fn each_team_battle(doc: &mut Value, step: BattleStep) -> bool {
    let Some(teams) = doc.get_mut("teams").and_then(Value::as_object_mut) else { return false };
    let mut changed = false;
    for team in teams.values_mut() {
        if let Some(battle) = team.get_mut("battle").and_then(Value::as_object_mut) {
            changed |= step(battle);
        }
    }
    changed
}

// ---------------------------------------------------------------------------
// Step 21: "any ally / enemy" is "at least 1".
//
// A condition's subject `{ s: "ally" | "enemy", pick: { p: "any" } }` held
// when one unit of the side met the line. `{ p: "atLeast", n }` says the same
// for n = 1, so the two merged: every such pick, at
// any depth of the battle half (plan, named conditions, goal), becomes
// `{ p: "atLeast", n: 1 }`.
// ---------------------------------------------------------------------------

fn any_is_at_least_one(battle: &mut Map<String, Value>) -> bool {
    subject_picks_become(battle, "any", &json!({ "p": "atLeast", "n": 1 }))
}

/// Every condition subject `{ s: "ally" | "enemy", pick: { p: <from> } }` in
/// a battle half, at any depth, takes `live` as its pick. The walk the
/// subject-pick steps (21, 22) share.
fn subject_picks_become(battle: &mut Map<String, Value>, from: &str, live: &Value) -> bool {
    fn walk(v: &mut Value, from: &str, live: &Value) -> bool {
        match v {
            Value::Array(items) => items.iter_mut().fold(false, |c, x| walk(x, from, live) | c),
            Value::Object(o) => {
                let subject = matches!(o.get("s").and_then(Value::as_str), Some("ally" | "enemy"));
                let old =
                    o.get("pick").and_then(|p| p.get("p")).and_then(Value::as_str) == Some(from);
                if subject && old {
                    o.insert("pick".into(), live.clone());
                }
                o.values_mut().fold(subject && old, |c, x| walk(x, from, live) | c)
            }
            _ => false,
        }
    }
    battle.values_mut().fold(false, |changed, v| walk(v, from, live) | changed)
}

// ---------------------------------------------------------------------------
// Step 24: how long to look for better moves is the WAY's.
//
// The search time step 23 put on the battle goal moved to the way "Play by
// plan, checked ahead", picked where a battle is started — the Play menu, a
// routine leg. The goal says only what is good
// enough, so its `searchMinutes` goes; nothing carries it on (a Play press
// starts at the shipped default, a leg says its own).
// ---------------------------------------------------------------------------

fn the_way_searches(battle: &mut Map<String, Value>) -> bool {
    battle
        .get_mut("battleGoal")
        .and_then(Value::as_object_mut)
        .is_some_and(|goal| goal.remove("searchMinutes").is_some())
}

// ---------------------------------------------------------------------------
// Step 23: a play-ahead battle SEARCHES for a better line.
//
// Where the plan alone misses the battle goal, a play-ahead battle now
// searches copies of the fight for moves that meet it, before a move is
// played. How long is the battle goal's
// `searchMinutes`: a goal saved before it gets the shipped default.
// ---------------------------------------------------------------------------

fn the_goal_searches(battle: &mut Map<String, Value>) -> bool {
    let Some(goal) = battle.get_mut("battleGoal").and_then(Value::as_object_mut) else {
        return false;
    };
    if goal.contains_key("searchMinutes") {
        return false;
    }
    goal.insert("searchMinutes".into(), json!(appconfig::DEFAULT_SEARCH_MINUTES));
    true
}

// ---------------------------------------------------------------------------
// Step 22: "weakest ally / enemy" is a RANKING.
//
// `{ p: "weakest" }` picked the living unit with the lowest HP % — the same
// thing a target's ranking `{ dir: "lowest", metric: { m: "hpPct" } }` says.
// The two merged: such a pick, at any depth of the
// battle half, becomes `{ p: "ranked", by: <that ranking> }`, which can also
// rank by any other reading.
// ---------------------------------------------------------------------------

fn weakest_is_ranked(battle: &mut Map<String, Value>) -> bool {
    let lowest_hp = json!({ "p": "ranked", "by": { "dir": "lowest", "metric": { "m": "hpPct" } } });
    subject_picks_become(battle, "weakest", &lowest_hp)
}

// ---------------------------------------------------------------------------
// Step 20: a Live Arena team's answers are DRAFT CALLS.
//
// `battle.live.answers` held `{ id, op, lines, pick }`: IF the lines THEN
// pick `pick`, a member's hero id. They are `battle.live.calls` now,
// each `{ id, op, lines, then, champs }`: THEN picks, bans
// or leads the first of a LIST of champions, named by grade-free type id as
// every other champion of the draft is. A line's one champion (`type_id`,
// `name`) becomes a list too, `champs`; one never named (`type_id` 0) an
// empty list. An answer only ever picked, so its `then` is "pick" and its
// member, by her type, the list's one entry: the store reads that type off
// the account's roster (`champions`) or the team's `absent` members. A team
// file carries no hero ids of its own, so it reads them off the IMPORTING
// account's roster, kept only for the file's members (`team_file`); a member
// found nowhere is lost and the list starts empty. Where both keys stand,
// `calls` wins.
// ---------------------------------------------------------------------------

fn answers_become_draft_calls(battle: &mut Map<String, Value>) -> bool {
    answers_become_draft_calls_with(battle, &|_| None)
}

/// Step 20 over the store: each account's teams, their members' types read
/// off that account's roster.
/// A roster document's hero id → type id, the map step 20 reads an old
/// answer's member through. Rows without both fall away.
pub(crate) fn hero_types(roster: &Value) -> HashMap<i64, i64> {
    sfclink::server::roster_rows(roster)
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|r| Some((r.get("id")?.as_i64()?, r.get("typeId")?.as_i64()?)))
        .collect()
}

fn answers_become_draft_calls_by_roster(conn: &Connection) -> Result<(), String> {
    each_team_by_roster(conn, |team, type_of| {
        team.get_mut("battle")
            .and_then(Value::as_object_mut)
            .is_some_and(|battle| answers_become_draft_calls_with(battle, type_of))
    })
}

/// Runs `step` over every team of every account's teams document, with the
/// type of any of its members: read off that account's roster, else off the
/// team's `absent` members. `step` returns true when it changed the team.
fn each_team_by_roster(
    conn: &Connection,
    step: impl Fn(&mut Value, &dyn Fn(i64) -> Option<i64>) -> bool,
) -> Result<(), String> {
    let rosters: HashMap<String, HashMap<i64, i64>> =
        snapshot_rows(conn, crate::store::ROSTER_FAMILY)?
            .into_iter()
            .map(|(account, raw)| {
                (account, hero_types(&serde_json::from_str(&raw).unwrap_or_default()))
            })
            .collect();
    each_family_row(conn, "teams", |account, doc| {
        let roster = rosters.get(account);
        let Some(teams) = doc.get_mut("teams").and_then(Value::as_object_mut) else {
            return false;
        };
        let mut changed = false;
        for team in teams.values_mut() {
            let absent: HashMap<i64, i64> = team
                .get("absent")
                .and_then(Value::as_object)
                .into_iter()
                .flatten()
                .filter_map(|(id, m)| Some((id.parse().ok()?, m.get("typeId")?.as_i64()?)))
                .collect();
            let type_of = |h: i64| roster.and_then(|r| r.get(&h)).or(absent.get(&h)).copied();
            changed |= step(team, &type_of);
        }
        changed
    })
}

fn answers_become_draft_calls_with(
    battle: &mut Map<String, Value>,
    type_of: &dyn Fn(i64) -> Option<i64>,
) -> bool {
    let Some(live) = battle.get_mut("live").and_then(Value::as_object_mut) else { return false };
    let Some(answers) = live.remove("answers") else { return false };
    if live.contains_key("calls") {
        return true;
    }
    let calls = answers
        .as_array()
        .into_iter()
        .flatten()
        .map(|a| {
            let mut call = a.as_object().cloned().unwrap_or_default();
            let pick = call.remove("pick").and_then(|p| p.as_i64());
            for line in call.get_mut("lines").and_then(Value::as_array_mut).into_iter().flatten() {
                line_names_a_list(line);
            }
            // Grade-free, as every type id of the draft is stored.
            let champs: Vec<Value> = pick
                .and_then(type_of)
                .map(|ty| surface().battle.skill_kit.base_type(ty))
                .map(|ty| json!({ "type_id": ty, "name": "" }))
                .into_iter()
                .collect();
            call.insert("then".into(), json!("pick"));
            call.insert("champs".into(), Value::Array(champs));
            Value::Object(call)
        })
        .collect();
    live.insert("calls".into(), Value::Array(calls));
    true
}

fn line_names_a_list(line: &mut Value) {
    let Some(l) = line.as_object_mut() else { return };
    if !matches!(l.get("k").and_then(Value::as_str), Some("theyPicked" | "wePicked"))
        || l.contains_key("champs")
    {
        return;
    }
    let type_id = l.remove("type_id").and_then(|v| v.as_i64()).unwrap_or(0);
    let name = l.remove("name").unwrap_or_else(|| json!(""));
    let champs =
        if type_id > 0 { vec![json!({ "type_id": type_id, "name": name })] } else { vec![] };
    l.insert("champs".into(), Value::Array(champs));
}

// ---------------------------------------------------------------------------
// Step 19: the team's goal is stored as `battleGoal`.
//
// The goal (UI: "Battle goal") sat beside `plan` and `named` under `rules`.
// It is `battleGoal` now, the spelling the app uses everywhere. Earlier steps
// keep reading `rules`: they ran before this one. A build old enough to write
// `rules` drops `battleGoal` on its own save, so both keys together only come
// from hand-editing; then the `battleGoal` is the one kept.
// ---------------------------------------------------------------------------

fn rules_become_battle_goal(battle: &mut Map<String, Value>) -> bool {
    let Some(goal) = battle.remove("rules") else { return false };
    battle.entry("battleGoal").or_insert(goal);
    true
}

// ---------------------------------------------------------------------------
// Step 17: a named target is a LIST.
//
// A cast's or an A1's `champ` (an enemy), `allyChamp` (a living ally) and
// `deadChamp` (a fallen one) named ONE champion: `{ t, type_id, name, nth? }`.
// Each is now
// `{ t, order: [{ type_id, name, nth? }] }` — the first of the list the cast
// can land on takes it. The one champion becomes a
// list of one; a target never given a champion (`type_id` 0) an empty list.
// ---------------------------------------------------------------------------

fn named_targets_become_a_list(battle: &mut Map<String, Value>) -> bool {
    each_plan_target(battle, |target, _| named_target_becomes_a_list(target))
}

fn named_target_becomes_a_list(target: &mut Value) -> bool {
    let Some(t) = target.as_object_mut() else { return false };
    if !matches!(t.get("t").and_then(Value::as_str), Some("champ" | "allyChamp" | "deadChamp"))
        || t.contains_key("order")
    {
        return false;
    }
    let mut champ = Map::new();
    for key in ["type_id", "name", "nth"] {
        if let Some(v) = t.remove(key).filter(|v| !v.is_null()) {
            champ.insert(key.into(), v);
        }
    }
    let named = champ.get("type_id").and_then(Value::as_i64).unwrap_or(0) > 0;
    t.insert("order".into(), if named { json!([champ]) } else { json!([]) });
    true
}

// ---------------------------------------------------------------------------
// Step 14: the WAY moves from the team to whoever plays it.
//
// `battle.how` (`{ way, superRaid }`) said how a team fights wherever it was
// played. A team stores no way any more: the Play
// press, each routine leg and each key leg says its own. Two stored copies
// of one fact merge, and THE TEAM'S WINS for the legs that had none:
//
// - a routine's team leg (`{k:"team"}`) without `how` takes its team's;
// - a Live Arena leg without `how` takes "plan" when the team it drafts from
//   (its `teamId`, else the first team placed at Live Arena in the teams'
//   order) fought by a plan-driven way (`plan`, `ahead`), else "auto".
//
// Then `how` leaves every team. The other key legs and the arena legs had
// their own way already and keep it. A team file carries no routine, so it
// only loses the key (`team_stores_no_way`, one of the battle steps).
// ---------------------------------------------------------------------------

fn the_way_moves_to_the_legs(conn: &Connection) -> Result<(), String> {
    ways_reach_the_legs(conn)?;
    each_teams_row(conn, team_stores_no_way)
}

/// Every account's routines take their teams' ways, before the teams lose
/// them (a restore runs this too: its teams may still carry one).
fn ways_reach_the_legs(conn: &Connection) -> Result<(), String> {
    let teams: HashMap<String, Value> = snapshot_rows(conn, "teams")?
        .into_iter()
        .filter_map(|(account, raw)| Some((account, serde_json::from_str(&raw).ok()?)))
        .collect();
    each_family_row(conn, "routines", |account, doc| {
        teams.get(account).is_some_and(|teams| legs_take_the_way(teams, doc))
    })
}

/// The routines document: each team leg and Live Arena leg without a way
/// takes its team's. True when a leg changed.
fn legs_take_the_way(teams: &Value, routines: &mut Value) -> bool {
    let how_of = |id: &str| teams["teams"].get(id).map(|t| &t["battle"]["how"]);
    // A Live Arena leg with no team named drafts from the first team placed
    // there, in the teams' own order.
    let first_live = teams["order"].as_array().and_then(|order| {
        order
            .iter()
            .filter_map(Value::as_str)
            .find(|id| teams["teams"][*id]["battle"]["place"]["t"].as_str() == Some("liveArena"))
    });
    let mut changed = false;
    for step in routine_steps(routines) {
        if step.contains_key("how") {
            continue;
        }
        match step.get("k").and_then(Value::as_str) {
            Some("team") => {
                let id = step.get("teamId").and_then(Value::as_str).unwrap_or("");
                if let Some(how) = how_of(id).filter(|h| h.is_object()) {
                    step.insert("how".into(), how.clone());
                    changed = true;
                }
            }
            Some("liveArena") => {
                let id = step.get("teamId").and_then(Value::as_str).or(first_live);
                let way = id.and_then(how_of).and_then(|h| h["way"].as_str());
                let plan = matches!(way, Some("plan" | "ahead"));
                step.insert("how".into(), json!(if plan { "plan" } else { "auto" }));
                changed = true;
            }
            _ => {}
        }
    }
    changed
}

fn team_stores_no_way(battle: &mut Map<String, Value>) -> bool {
    battle.remove("how").is_some()
}

// ---------------------------------------------------------------------------
// Step 16: Tag Team is no team's place.
//
// A team could play at `{t:"arena3x3"}`, a lineup of three rows of four.
// Tag Team legs field the teams placed at the arena now, one per battle
// so such a team plays at `{t:"arena",
// max_team_power:null}`: its first four champions field, the rest stay
// members.
// ---------------------------------------------------------------------------

fn tag_team_plays_at_the_arena(battle: &mut Map<String, Value>) -> bool {
    let tag =
        battle.get("place").and_then(|p| p.get("t")).and_then(Value::as_str) == Some("arena3x3");
    if tag {
        battle.insert("place".into(), json!({ "t": "arena", "max_team_power": null }));
    }
    tag
}

// ---------------------------------------------------------------------------
// Step 15: a leg's way moves onto each of its team rows.
//
// A Clan Boss, Faction Wars or Classic Arena leg said how ALL its teams
// fight (`how`). The way is per row now, with no leg
// default, so every row takes the leg's:
//
// - Clan Boss: `how` becomes `ways`, one entry per id in `teamIds`;
// - Faction Wars: each crypt row gets `how` ("background" included);
// - Classic Arena: `how` becomes `ways` per id in `teamIds`, and `how` is
//   "auto" (unused there). Tag Team keeps `how`: its Quick is the whole
//   series', a leg switch.
//
// Doom Tower has one team, so its `how` already is that team's. A row on a
// plan whose team has none plays on auto; the leg's dialog says so.
// ---------------------------------------------------------------------------

/// Runs one step over every account's routines document and writes back
/// the documents it changed.
fn each_routines_row(conn: &Connection, step: fn(&mut Value) -> bool) -> Result<(), String> {
    each_family_row(conn, "routines", |_, doc| step(doc))
}

/// The routines document: each leg's one way, onto its rows. True when a
/// leg changed.
fn rows_take_the_legs_way(routines: &mut Value) -> bool {
    let mut changed = false;
    for step in routine_steps(routines) {
        let k = step.get("k").and_then(Value::as_str).unwrap_or("").to_owned();
        let classic = k == "arena" && step.get("kind").and_then(Value::as_str) == Some("classic");
        match k.as_str() {
            _ if k == "clanBoss" || classic => {
                // Already per row: Classic keeps its unused "auto".
                if step.contains_key("ways") {
                    continue;
                }
                let Some(how) = step.remove("how") else { continue };
                let ids =
                    step.get("teamIds").and_then(Value::as_array).cloned().unwrap_or_default();
                let ways: Map<String, Value> = ids
                    .iter()
                    .filter_map(Value::as_i64)
                    .map(|id| (id.to_string(), how.clone()))
                    .collect();
                step.insert("ways".into(), Value::Object(ways));
                if classic {
                    step.insert("how".into(), json!("auto"));
                }
                changed = true;
            }
            "factionWars" => {
                let Some(how) = step.remove("how") else { continue };
                if let Some(rows) = step.get_mut("rows").and_then(Value::as_array_mut) {
                    for row in rows.iter_mut().filter_map(Value::as_object_mut) {
                        row.entry("how").or_insert_with(|| how.clone());
                    }
                }
                changed = true;
            }
            _ => {}
        }
    }
    changed
}

// ---------------------------------------------------------------------------
// Step 13: a team's Live Arena DRAFT.
//
// `battle.lead` (one champion type id, or null) said who a Live Arena team
// names as leader. The team now carries its whole draft:
// `battle.live = { answers, bans, leaders }`, the leader an
// ORDER of type ids. The one lead becomes that order's first entry; answers
// and bans start empty (a leg's own ban list, which lived on the routine leg
// until today, stays with the leg's loader: `src/keyLegs.ts`).
// ---------------------------------------------------------------------------

fn a_team_drafts_for_live_arena(conn: &Connection) -> Result<(), String> {
    each_teams_row(conn, lead_joins_the_draft)
}

fn lead_joins_the_draft(battle: &mut Map<String, Value>) -> bool {
    if battle.contains_key("live") {
        return battle.remove("lead").is_some();
    }
    let leaders = match battle.remove("lead") {
        Some(Value::Number(n)) => vec![Value::Number(n)],
        _ => Vec::new(),
    };
    battle.insert(
        "live".into(),
        serde_json::json!({ "answers": [], "bans": [], "leaders": leaders }),
    );
    true
}

// ---------------------------------------------------------------------------
// Step 12: a team plays where it is BUILT FOR, again.
//
// Step 11's list `battle.plays` is gone (it existed so a
// team placed nowhere could have a battle plan, and every team has one now).
// `battle.place` alone says where a routine fields the team and what it is
// built against, so the two copies merge into one and THE PLACE WINS: step 11
// made each list from its place, so only entries added by hand since — a
// scope, everywhere, a second stage — are lost. A Grim Forest deck team's
// place already names its whole difficulty.
// ---------------------------------------------------------------------------

fn a_team_plays_where_it_is_built_for(conn: &Connection) -> Result<(), String> {
    each_teams_row(conn, plays_go)
}

fn plays_go(battle: &mut Map<String, Value>) -> bool {
    battle.remove("plays").is_some()
}

// ---------------------------------------------------------------------------
// Step 11: a team PLAYS somewhere, apart from what it is built
// against.
//
// `battle.place` was both where a routine fielded the team and what the
// optimizer built it against. It stays the second; where the team plays is a
// new list, `battle.plays` (the narrowest entry wins).
// A team that fought somewhere plays exactly there: `[{ at: "place", place }]`.
// The one place that names no stage — a Grim Forest deck team's difficulty —
// is every fight of that difficulty, so it becomes a scope:
// `{ at: "scope", area: <the forest's AreaTypeId>, region: null, difficulty }`.
// A team that fought nowhere plays nowhere, and a half that already has
// `plays` is left alone.
// ---------------------------------------------------------------------------

fn a_team_plays_where_it_fights(conn: &Connection) -> Result<(), String> {
    each_teams_row(conn, plays_where_it_fights)
}

fn plays_where_it_fights(battle: &mut Map<String, Value>) -> bool {
    if battle.contains_key("plays") {
        return false;
    }
    let Some(place) = battle.get("place").filter(|p| p.is_object()).cloned() else { return false };
    let whole_forest = place.get("t").and_then(Value::as_str) == Some("grimForest")
        && place.get("stageId").is_none_or(Value::is_null);
    let entry = if whole_forest {
        json!({
            "at": "scope",
            "area": surface().key_legs.grim_forest.area,
            "region": null,
            "difficulty": place.get("difficulty").cloned().unwrap_or(Value::Null),
        })
    } else {
        json!({ "at": "place", "place": place })
    };
    battle.insert("plays".into(), json!([entry]));
    true
}

// ---------------------------------------------------------------------------
// Step 10: a target ranks only by a NUMBER.
//
// A `where` target's `by: { dir, metric }` could name a yes/no reading — 1
// or 0 on one unit — which never ruled anybody out ("highest · has effect
// Digestion" with no head digesting still picked one) yet read like a
// requirement. Such a ranking becomes the count nearest to it:
//
// - `effect` (has an effect, now or ever) → `effectCount` of the same kind
//   and tier, the same direction: whoever has it still comes first.
// - `skillReady` → `skillCooldown` of the same skill, the direction turned:
//   "ready first" is "lowest cooldown first".
// - `skillLocked`, `acting`, `dead` have no count: the ranking is dropped,
//   and the target takes the default (lowest HP %).
// ---------------------------------------------------------------------------

fn rankings_read_a_number(conn: &Connection) -> Result<(), String> {
    each_teams_row(conn, yes_no_rankings_become_counts)
}

fn yes_no_rankings_become_counts(battle: &mut Map<String, Value>) -> bool {
    each_plan_target(battle, |target, _| ranking_reads_a_number(target))
}

/// One step's target: a ranking by a yes/no reading becomes its count.
fn ranking_reads_a_number(target: &mut Value) -> bool {
    let Some(target) = target.as_object_mut() else { return false };
    let Some(by) = target.get("by") else { return false };
    let dir = by.get("dir").and_then(Value::as_str).unwrap_or("lowest").to_string();
    let Some(metric) = by.get("metric") else { return false };
    let live = match metric.get("m").and_then(Value::as_str).unwrap_or("") {
        "effect" => {
            let mut count = json!({ "m": "effectCount", "kind": metric.get("kind").cloned().unwrap_or(json!("")) });
            if let Some(tier) = metric.get("tier") {
                count["tier"] = tier.clone();
            }
            Some(json!({ "dir": dir, "metric": count }))
        }
        "skillReady" => {
            let turned = if dir == "highest" { "lowest" } else { "highest" };
            let skill = metric.get("skill").cloned().unwrap_or(json!(0));
            Some(json!({ "dir": turned, "metric": { "m": "skillCooldown", "skill": skill } }))
        }
        "skillLocked" | "acting" | "dead" => None,
        _ => return false,
    };
    match live {
        Some(by) => target.insert("by".into(), by),
        None => target.remove("by"),
    };
    true
}

// ---------------------------------------------------------------------------
// Step 9: the goal's Otherwise is a pick.
//
// A result no at-end rule matched was always ACCEPTED, so `rules` had no
// `otherwise`. It is now the user's pick (`"accept" | "retry" | "stopQueue"`),
// and a goal saved before it gets `"stopQueue"` — stop, don't accept — not
// the accept it used to mean. The app never spends a
// key on an old goal's word alone: a result its rules did not speak for is
// left on screen, and the user picks what Otherwise should be. A team with
// no `rules` at all is left alone; it reads as a fresh goal.
// ---------------------------------------------------------------------------

fn otherwise_is_a_pick(conn: &Connection) -> Result<(), String> {
    each_teams_row(conn, otherwise_becomes_stop)
}

fn otherwise_becomes_stop(battle: &mut Map<String, Value>) -> bool {
    let Some(rules) = battle.get_mut("rules").and_then(Value::as_object_mut) else { return false };
    if rules.contains_key("otherwise") {
        return false;
    }
    rules.insert("otherwise".into(), json!("stopQueue"));
    true
}

// ---------------------------------------------------------------------------
// Step 8: a target is ONE per side, ranked by any reading.
//
// A cast's or an A1's `target` named each way of choosing a unit as a kind of
// its own: `lowestEhp`, `lowestHpPct`, `highestAtk`, `highestMaxHp` and
// `lowestDef` among the enemies, `weakestAlly`, and `hasEffect` /
// `lacksEffect` with a `kind`, an optional `tier` and a `side` (enemy when
// absent). For a day `where` (a unit that fits an IF) ranked by one of those
// first five names as a string `by`. All of them are now
// `{ t: "where", side, cond?, by? }`: `cond` an IF about the unit weighed
// (subject `{ s: "it" }`), `by` `{ dir, metric }` over any one-unit reading
// (absent = lowest HP %) or `{ order }`.
//
// - the five rankings → an enemy, `by` the same reading. Max HP is the
//   ceiling the game shows (`{ m: "maxHp" }`, Destroy Max HP taken off), as
//   `highestMaxHp` ranked it — not the Health stat before that.
// - `weakestAlly` → an ally, lowest HP % (no `by`).
// - has / lacks an effect → its side with one line: the effect present
//   (`gte 1`) or absent (`eq 0`) now, the tier kept. The line's ids grow
//   from the step's own, which is unique in its plan.
// - a string `by` → the same reading; `lowestHpPct` drops the key.
// ---------------------------------------------------------------------------

fn one_target_per_side(conn: &Connection) -> Result<(), String> {
    each_teams_row(conn, targets_become_one_per_side)
}

fn targets_become_one_per_side(battle: &mut Map<String, Value>) -> bool {
    each_plan_target(battle, |target, id| match one_per_side(target, id) {
        Some(live) => {
            *target = live;
            true
        }
        None => false,
    })
}

/// Every step's `target` in a battle half's plan, at any depth (an IF's
/// lanes too), with the step's id: the one walk the target steps share.
/// True when `step` changed any of them.
fn each_plan_target(
    battle: &mut Map<String, Value>,
    mut step: impl FnMut(&mut Value, &str) -> bool,
) -> bool {
    fn node(n: &mut Value, step: &mut dyn FnMut(&mut Value, &str) -> bool) -> bool {
        let mut changed = false;
        for lane in ["then", "else"] {
            if let Some(nodes) = n.get_mut(lane).and_then(Value::as_array_mut) {
                for n in nodes {
                    changed |= node(n, step);
                }
            }
        }
        let id = n.get("id").and_then(Value::as_str).unwrap_or("step").to_string();
        if let Some(target) = n.get_mut("target") {
            changed |= step(target, &id);
        }
        changed
    }
    battle.get_mut("plan").and_then(Value::as_array_mut).is_some_and(|nodes| {
        nodes.iter_mut().fold(false, |changed, n| node(n, &mut step) | changed)
    })
}

/// A ranking's old name as the live `by`: `Some(None)` = the default (lowest
/// HP %), `None` = not a ranking name.
fn ranking(name: &str) -> Option<Option<Value>> {
    let roles = &surface().battle.stat_roles;
    let stat =
        |dir: &str, field: &str| json!({ "dir": dir, "metric": { "m": "stat", "stat": field } });
    match name {
        "lowestHpPct" => Some(None),
        "lowestEhp" => Some(Some(json!({ "dir": "lowest", "metric": { "m": "ehp" } }))),
        "highestAtk" => Some(Some(stat("highest", &roles.attack))),
        "highestMaxHp" => Some(Some(json!({ "dir": "highest", "metric": { "m": "maxHp" } }))),
        "lowestDef" => Some(Some(stat("lowest", &roles.defence))),
        _ => None,
    }
}

/// The live target an old one stands for; `None` = already live.
fn one_per_side(t: &Value, id: &str) -> Option<Value> {
    let kind = t.get("t")?.as_str()?;
    if let Some(by) = ranking(kind) {
        let mut live = json!({ "t": "where", "side": "enemy" });
        if let Some(by) = by {
            live["by"] = by;
        }
        return Some(live);
    }
    match kind {
        "weakestAlly" => Some(json!({ "t": "where", "side": "ally" })),
        "hasEffect" | "lacksEffect" => {
            let has = kind == "hasEffect";
            let mut metric = json!({
                "m": "effect",
                "kind": t.get("kind").cloned().unwrap_or(json!("")),
                "when": "now",
            });
            if let Some(tier) = t.get("tier").filter(|v| !v.is_null()) {
                metric["tier"] = tier.clone();
            }
            Some(json!({
                "t": "where",
                "side": t.get("side").and_then(Value::as_str).unwrap_or("enemy"),
                "cond": { "t": "group", "id": format!("{id}-aim"), "op": "and", "terms": [{
                    "t": "cond",
                    "id": format!("{id}-aim-1"),
                    "subject": { "s": "it" },
                    "metric": metric,
                    "cmp": if has { "gte" } else { "eq" },
                    "value": { "v": "lit", "n": if has { 1 } else { 0 } },
                }] },
            }))
        }
        "where" => {
            let by = ranking(t.get("by")?.as_str()?)?;
            let mut live = t.clone();
            let obj = live.as_object_mut()?;
            match by {
                Some(by) => obj.insert("by".into(), by),
                None => obj.remove("by"),
            };
            Some(live)
        }
        _ => None,
    }
}

// ---------------------------------------------------------------------------
// Step 7: the play-ahead way loses its settings.
//
// For a day `how` carried `ahead: { reach, giveUpWhen }` — how far a
// play-ahead battle was played ahead, and whether a falling champion gave it
// up as well as a missed goal. The way now ALWAYS plays to the end and gives
// up on the goal alone, so the key is removed. Nothing takes its place: a
// team that had picked a shorter reach or "a champion would fall" fights the
// one way there is.
// ---------------------------------------------------------------------------

fn play_ahead_settings(conn: &Connection) -> Result<(), String> {
    each_teams_row(conn, the_way_loses_its_settings)
}

fn the_way_loses_its_settings(battle: &mut Map<String, Value>) -> bool {
    battle
        .get_mut("how")
        .and_then(Value::as_object_mut)
        .is_some_and(|how| how.remove("ahead").is_some())
}

// ---------------------------------------------------------------------------
// Step 6: the picker switches become the way a team fights.
//
// A battle half carried `switches` — the game's boxes as booleans, with
// "neither ticked" meaning the plan drives if there is one and the game
// plays if there is none. The ways exclude each other, so they become ONE
// word under `how`: quick → quick, auto → auto, neither → plan with a plan
// and auto without one; super raid carries over (absent on a row step 5
// wrote, which reads as off). The play-ahead settings are new with this
// shape and are not this step's to invent — the decoder's own default
// stands. The old key is removed.
// ---------------------------------------------------------------------------

fn fight_way(conn: &Connection) -> Result<(), String> {
    each_teams_row(conn, switches_become_the_way)
}

fn switches_become_the_way(battle: &mut Map<String, Value>) -> bool {
    // A half this build wrote — `how` already — comes out exactly as it
    // went in (a restore runs this step over the WHOLE store).
    if battle.contains_key("how") {
        return false;
    }
    let Some(sw) = battle.get("switches").and_then(Value::as_object) else { return false };
    let on = |k: &str| sw.get(k).and_then(Value::as_bool) == Some(true);
    let has_plan = battle.get("plan").and_then(Value::as_array).is_some_and(|p| !p.is_empty());
    let way = if on("quick") {
        "quick"
    } else if on("auto") || !has_plan {
        "auto"
    } else {
        "plan"
    };
    let how = json!({ "way": way, "superRaid": on("superRaid") });
    battle.remove("switches");
    battle.insert("how".into(), how);
    true
}

// ---------------------------------------------------------------------------
// Step 5: the run mode becomes the fight switches.
//
// A team's battle half carried `run_mode: "full" | "half"` — two of the
// game's picker boxes folded into one word, and a word that had drifted:
// "full" no longer played the fight (the in-fight flag was forced off) and
// only meant "the boxes were ticked". It becomes `switches`, the game's own
// boxes each named — quick, auto, climb, background — so a team says exactly
// how it fights. `full` was both boxes on, so it becomes quick + auto; `half`
// and a missing mode become all off. The old key is removed.
// ---------------------------------------------------------------------------

fn fight_switches(conn: &Connection) -> Result<(), String> {
    each_teams_row(conn, run_mode_becomes_switches)
}

fn run_mode_becomes_switches(battle: &mut Map<String, Value>) -> bool {
    // No old word, nothing to convert. A restore runs this step over the
    // WHOLE store, so a battle half this build wrote — `switches` already,
    // or neither key yet — must come out exactly as it went in; deciding
    // it from an absent `run_mode` turned every switch off instead.
    let Some(mode) = battle.remove("run_mode") else { return false };
    let full = mode.as_str() == Some("full");
    battle.insert(
        "switches".into(),
        json!({ "quick": full, "auto": full, "climb": false, "background": false }),
    );
    true
}

// ---------------------------------------------------------------------------
// Step 4: a stage-listing area with a DOOR is its own place.
//
// `stage` meant "the app can name this fight but cannot open it". Story,
// Faction Wars and Cursed City can be opened now (SSOT `areas.areaDoors`), so
// their places become `stageArea`, which carries the AREA the door is keyed
// by. Siege and the coop World Boss have no door yet and stay `stage`.
//
// WHY THIS STEP READS THE SSOT rather than freezing a list, against the usual
// rule that a step is a frozen record of two spellings: the two spellings here
// are `stage` and `stageArea`, and WHICH places move is a property of the door
// map, not of this date. An area probed later gains its door in the SSOT and
// its stored places upgrade on the next open — that is the intent, and a
// frozen list would silently strand them as un-openable instead. What the step
// never does is invent a door: an area absent from the map is left alone.
// ---------------------------------------------------------------------------

fn areas_with_a_door(conn: &Connection) -> Result<(), String> {
    each_place_row(conn, walk_places)
}

/// Every stored document that holds places — the `teams` and `optimizerUi`
/// families and the per-champion settings — through `walk`, written back
/// where it changed something.
fn each_place_row(conn: &Connection, walk: fn(&mut Value) -> bool) -> Result<(), String> {
    each_json_row(conn, "snapshots", "WHERE family IN ('teams', 'optimizerUi')", walk)?;
    each_settings_row(conn, walk)
}

/// Every champion's own settings row through `step`, written back where it
/// changed.
fn each_settings_row(conn: &Connection, step: fn(&mut Value) -> bool) -> Result<(), String> {
    each_json_row(conn, "settings", "", step)
}

/// THE ONE ROW WALK of a step that rewrites a document in place: every row of
/// `table` (narrowed by `filter`, a `WHERE` clause or "") through `step`,
/// written back by its rowid where it changed. A row whose JSON does not
/// parse is left as it is.
fn each_json_row(
    conn: &Connection,
    table: &str,
    filter: &str,
    step: fn(&mut Value) -> bool,
) -> Result<(), String> {
    let rows: Vec<(i64, String)> = {
        let mut stmt = conn
            .prepare(&format!("SELECT rowid, json FROM {table} {filter}"))
            .map_err(appconfig::internal)?;
        let out = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .map_err(appconfig::internal)?
            .filter_map(Result::ok)
            .collect();
        out
    };
    for (rowid, raw) in rows {
        let Ok(mut doc) = serde_json::from_str::<Value>(&raw) else { continue };
        if !step(&mut doc) {
            continue;
        }
        conn.execute(
            &format!("UPDATE {table} SET json = ?2 WHERE rowid = ?1"),
            rusqlite::params![rowid, doc.to_string()],
        )
        .map_err(appconfig::internal)?;
    }
    Ok(())
}

fn snapshot_rows(conn: &Connection, family: &str) -> Result<Vec<(String, String)>, String> {
    let mut stmt = conn
        .prepare("SELECT account_id, json FROM snapshots WHERE family = ?1")
        .map_err(appconfig::internal)?;
    let out = stmt
        .query_map([family], |r| Ok((r.get(0)?, r.get(1)?)))
        .map_err(appconfig::internal)?
        .filter_map(Result::ok)
        .collect();
    Ok(out)
}

/// Rewrites every `{"t":"stage"}` object anywhere in the document whose area
/// now has a door. A place is stored in several nests (a team's `battle.place`,
/// a champion's `damage.enemy.place`, a named enemy's `place`), so the walk
/// finds them by SHAPE rather than by path — a place is a place wherever it
/// sits, and a path list would miss the next nest somebody adds.
fn walk_places(v: &mut Value) -> bool {
    each_object(v, &|map| {
        if map.get("t").and_then(Value::as_str) != Some("stage") {
            return false;
        }
        let Some(area) = map
            .get("region")
            .and_then(Value::as_str)
            .and_then(gamelink::place::area_with_door_of_region)
        else {
            return false;
        };
        map.insert("t".into(), json!("stageArea"));
        map.insert("area".into(), json!(area));
        true
    })
}

/// Runs `one` on every object anywhere in `v`, the object itself before what
/// it holds — the walk that finds a place by its SHAPE, wherever it sits.
/// True when any call changed something.
fn each_object(v: &mut Value, one: &dyn Fn(&mut Map<String, Value>) -> bool) -> bool {
    match v {
        Value::Object(map) => {
            let mut changed = one(map);
            for child in map.values_mut() {
                changed |= each_object(child, one);
            }
            changed
        }
        Value::Array(items) => {
            items.iter_mut().fold(false, |changed, item| each_object(item, one) | changed)
        }
        _ => false,
    }
}

// ---------------------------------------------------------------------------
// Step 30: a Grim Forest place spells its difficulty as the
// LADDER KEY ("Normal", "Hard") — what `placeOfPick` has written since the
// ladder keys replaced the hand-written lowercase vocabulary. A place stored
// before still read "normal", and `poolSize` folded the case where it USED
// the value; past this step it compares the key exactly. Found by shape, as
// `walk_places` finds a place, in every nest a place sits in. The literals
// are the stored spellings of that day.
// ---------------------------------------------------------------------------

fn forest_places_spell_the_ladder_key(v: &mut Value) -> bool {
    each_object(v, &|map| difficulty_spells_the_key(map, "grimForest"))
}

/// The one rewrite of steps 30 and 31: an object that is a `kind` place gets
/// its difficulty's first letter in upper case. True when it changed.
fn difficulty_spells_the_key(map: &mut Map<String, Value>, kind: &str) -> bool {
    if map.get("t").and_then(Value::as_str) != Some(kind) {
        return false;
    }
    let Some(key) = map.get("difficulty").and_then(Value::as_str).and_then(appconfig::respelled)
    else {
        return false;
    };
    map.insert("difficulty".into(), json!(key));
    true
}

/// Step 30 over one team's battle half — the way a team file takes it.
fn battle_forest_places_spell_the_ladder_key(battle: &mut Map<String, Value>) -> bool {
    battle.values_mut().fold(false, |changed, v| forest_places_spell_the_ladder_key(v) | changed)
}

// ---------------------------------------------------------------------------
// Step 31: a clan boss tier is the game's own DifficultyId name.
//
// The SSOT keyed a tier lowerCamel (`ultraNightmare`) while the corpus and
// every picked place carry the game's `UltraNightmare`; four lookups folded
// case to join them. The SSOT now keys it the game's way (`clanBoss.
// _keyComment`), so every stored spelling of the old key moves over: a clan
// boss place, found by shape as in step 30, and the Clan Boss leg's
// `finish` / `spare` lists in the routines. The config file's named enemies
// take the same step on their own load (appconfig `migrate.rs`). The
// literals are the stored spellings of that day.
// ---------------------------------------------------------------------------

fn clan_boss_places_spell_the_tier(v: &mut Value) -> bool {
    each_object(v, &|map| difficulty_spells_the_key(map, "clanBoss"))
}

/// Step 31 over one team's battle half — the way a team file takes it.
fn battle_clan_boss_places_spell_the_tier(battle: &mut Map<String, Value>) -> bool {
    battle.values_mut().fold(false, |changed, v| clan_boss_places_spell_the_tier(v) | changed)
}

/// Step 31 over the routines: each Clan Boss leg's tier lists.
fn clan_boss_legs_spell_the_tier(routines: &mut Value) -> bool {
    let mut changed = false;
    for step in
        routine_steps(routines).filter(|s| s.get("k").and_then(Value::as_str) == Some("clanBoss"))
    {
        for list in ["finish", "spare"] {
            for d in step.get_mut(list).and_then(Value::as_array_mut).into_iter().flatten() {
                let Some(key) = d.as_str().and_then(appconfig::respelled) else { continue };
                *d = json!(key);
                changed = true;
            }
        }
    }
    changed
}

// ---------------------------------------------------------------------------
// Our "stamps" are TAGS.
//
// The word was ours all along; the GAME's own champion markers are what the
// app now calls in-game tags, so the two no longer share a spelling. The
// family KEY moves `stamps` → `tags`, and the one renamed member inside the
// document is `autoStamp` → `autoTag` (with its `stamp` pointer → `tag`).
//
// The literals below are the OLD spellings on purpose: this is the only code
// that may still see them, and it is what makes the rename invisible past the
// loader. The live row wins if both keys exist (this build wrote it),
// otherwise the old row moves over — the `gearPresets` → `teams` pattern.
// ---------------------------------------------------------------------------

fn stamps_are_tags(conn: &Connection) -> Result<(), String> {
    let rows: Vec<(String, String)> = {
        let mut stmt = conn
            .prepare("SELECT account_id, json FROM snapshots WHERE family = 'stamps'")
            .map_err(appconfig::internal)?;
        let out = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .map_err(appconfig::internal)?
            .filter_map(Result::ok)
            .collect();
        out
    };
    for (account, raw) in rows {
        let mut doc = serde_json::from_str::<Value>(&raw).unwrap_or_else(|_| json!({}));
        if let Some(obj) = doc.as_object_mut() {
            if let Some(auto) = obj.remove("autoStamp") {
                let auto = match auto {
                    Value::Object(mut a) => {
                        if let Some(v) = a.remove("stamp") {
                            a.insert("tag".into(), v);
                        }
                        Value::Object(a)
                    }
                    other => other,
                };
                obj.insert("autoTag".into(), auto);
            }
        }
        let exists: bool = conn
            .query_row(
                "SELECT 1 FROM snapshots WHERE account_id = ?1 AND family = 'tags'",
                [&account],
                |_| Ok(true),
            )
            .unwrap_or(false);
        if !exists {
            conn.execute(
                "UPDATE snapshots SET family = 'tags', json = ?2
                 WHERE account_id = ?1 AND family = 'stamps'",
                rusqlite::params![account, doc.to_string()],
            )
            .map_err(appconfig::internal)?;
        }
        conn.execute(
            "DELETE FROM snapshots WHERE account_id = ?1 AND family = 'stamps'",
            [&account],
        )
        .map_err(appconfig::internal)?;
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// One place for a team, and the enemy that follows it.
//
//   · the teams family moves from `gearPresets` (its pre-rename key) to
//     `teams`, and its inner `presets` map to `teams`;
//   · a team's `battle.fight` becomes `battle.place`, lossless: the game's
//     stage id and the ladder beside the handles. The OPTIMIZER SIDE WINS:
// a plan whose shared context named a stage
//     puts that stage in the team's place, whatever `fight` said;
//   · the stage slice of a context (`region`, `stage`, `stageId`, `round`,
//     `enemy`, `wholeStage`) becomes a `place` on the context and an
//     `enemySource` beside the enemy's numbers — on the team plan, on every
//     member's own copy, on every champion's settings row and on the
//     optimizer UI's scratch plan alike;
//   · retired shapes the decoders used to tolerate are rewritten here for
//     good: `damage.enemy.isBoss` → `kind`, a slot's `enabled` → `mode`, a
//     slot's single-string `ascend` → a list, the retired `search` block and
//     the retired `["ehp"]` tie-breaker default, and a plan node's
//     `useLineup`/`lineup_id` → `useTeam`/`team_id`.
// ---------------------------------------------------------------------------

fn one_place(conn: &Connection) -> Result<(), String> {
    // The teams family, under either key.
    let rows: Vec<(String, String, String)> = {
        let mut stmt = conn
            .prepare(
                "SELECT account_id, family, json FROM snapshots
                 WHERE family IN ('gearPresets', 'teams', 'optimizerUi')",
            )
            .map_err(appconfig::internal)?;
        let out = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .map_err(appconfig::internal)?
            .filter_map(Result::ok)
            .collect();
        out
    };
    for (account, family, raw) in rows {
        let Ok(mut doc) = serde_json::from_str::<Value>(&raw) else { continue };
        let changed = match family.as_str() {
            "gearPresets" | "teams" => migrate_teams_doc(&mut doc),
            _ => migrate_ui_doc(&mut doc),
        };
        if family == "gearPresets" {
            // The rename: the live row wins if both exist (it was written by
            // this build), else the old row moves over.
            let exists: bool = conn
                .query_row(
                    "SELECT 1 FROM snapshots WHERE account_id = ?1 AND family = 'teams'",
                    [&account],
                    |_| Ok(true),
                )
                .unwrap_or(false);
            if !exists {
                conn.execute(
                    "UPDATE snapshots SET family = 'teams', json = ?2
                     WHERE account_id = ?1 AND family = 'gearPresets'",
                    rusqlite::params![account, doc.to_string()],
                )
                .map_err(appconfig::internal)?;
            }
            conn.execute(
                "DELETE FROM snapshots WHERE account_id = ?1 AND family = 'gearPresets'",
                [&account],
            )
            .map_err(appconfig::internal)?;
        } else if changed {
            conn.execute(
                "UPDATE snapshots SET json = ?3 WHERE account_id = ?1 AND family = ?2",
                rusqlite::params![account, family, doc.to_string()],
            )
            .map_err(appconfig::internal)?;
        }
    }

    // Every champion's own settings row.
    each_settings_row(conn, migrate_settings)
}

/// The teams document: the inner map, then every team's battle half and plan.
fn migrate_teams_doc(doc: &mut Value) -> bool {
    let Some(root) = doc.as_object_mut() else { return false };
    let mut changed = false;
    if let Some(presets) = root.remove("presets") {
        root.entry("teams").or_insert(presets);
        changed = true;
    }
    let Some(teams) = root.get_mut("teams").and_then(Value::as_object_mut) else { return changed };
    for team in teams.values_mut() {
        changed |= migrate_team(team);
    }
    changed
}

/// One team: the plan's shared stage slice decides the place (the optimizer
/// side wins), else the battle half's own `fight`, completed.
fn migrate_team(team: &mut Value) -> bool {
    let Some(t) = team.as_object_mut() else { return false };
    let mut changed = false;
    // The plan first, so its stage slice is in hand when the place is decided.
    let mut plan_place: Option<FightPlace> = None;
    if let Some(plan) = t.get_mut("plan").and_then(Value::as_object_mut) {
        let mut source = None;
        if let Some(context) = plan.get_mut("context") {
            let (place, src) = split_stage_slice(context);
            if place.is_some() {
                plan_place = place;
                changed = true;
            }
            source = src;
            // The place is the team's, never the plan's: it goes on the
            // battle half below and never back onto the context.
            if let Some(c) = context.as_object_mut() {
                c.remove("place");
            }
        }
        if let Some(src) = source {
            plan.insert("enemySource".into(), src);
            changed = true;
        }
        if !plan.contains_key("enemySource") {
            plan.insert("enemySource".into(), Value::Null);
        }
        if !plan.contains_key("enemyId") {
            plan.insert("enemyId".into(), Value::Null);
        }
        if let Some(members) = plan.get_mut("members").and_then(Value::as_array_mut) {
            for member in members {
                if let Some(settings) = member.get_mut("settings") {
                    if !settings.is_null() {
                        changed |= migrate_settings(settings);
                    }
                }
            }
        }
    }
    if let Some(battle) = t.get_mut("battle").and_then(Value::as_object_mut) {
        let fight = battle.remove("fight");
        let had_fight = fight.is_some();
        let old = fight.and_then(|f| migrate_fight_value(&f));
        let place = match (plan_place, old) {
            (Some(p), _) => Some(p),
            (None, Some(p)) => Some(complete_place(p)),
            (None, None) => None,
        };
        if had_fight || place.is_some() {
            battle.insert(
                "place".into(),
                place.and_then(|p| serde_json::to_value(p).ok()).unwrap_or(Value::Null),
            );
            changed = true;
        }
        if let Some(plan) = battle.get_mut("plan") {
            changed |= migrate_plan_nodes(plan);
        }
    }
    changed
}

/// An older `battle.fight` in its live shape, still without a stage
/// id — `complete_place` fills that in from the corpus. The runner opened a
/// dungeon on the region's DEFAULT ladder, which is the strongest one; that is
/// the ladder `complete_place` falls to for a place written without one.
///
/// The forest's and the clan boss's difficulties were written in the SSOT's
/// lowerCamel spelling (`hard`, `ultraNightmare`); the CORPUS keys them
/// PascalCase (`Hard`, `UltraNightmare`) and `complete_place` matches them
/// case-sensitively, so both become the corpus key here. Without it a Misc
/// team — every one of them, since `newFightTarget("misc")` wrote
/// `ultraNightmare` — would migrate to a place whose stage id never resolves.
fn migrate_fight_value(f: &Value) -> Option<FightPlace> {
    let t = f.get("t")?.as_str()?;
    let str_of = |k: &str| f.get(k).and_then(Value::as_str).unwrap_or("").to_string();
    let int_of = |k: &str| f.get(k).and_then(Value::as_i64);
    Some(match t {
        "arena" => {
            FightPlace::Arena { max_team_power: f.get("max_team_power").and_then(Value::as_i64) }
        }
        "arena3x3" => FightPlace::Arena3x3,
        "liveArena" => FightPlace::LiveArena,
        "dungeon" => FightPlace::Dungeon {
            region: str_of("region"),
            difficulty: str_of("difficulty"),
            stage: int_of("stage").unwrap_or(1),
            stage_id: int_of("stageId"),
        },
        "clanBoss" => FightPlace::ClanBoss {
            boss: str_of("boss"),
            difficulty: appconfig::capitalized(&str_of("difficulty")),
            stage_id: int_of("stageId"),
        },
        "doomTower" => FightPlace::DoomTower {
            difficulty: str_of("difficulty"),
            floor: int_of("floor").unwrap_or(1),
            stage_id: int_of("stageId"),
        },
        "grimForest" => FightPlace::GrimForest {
            difficulty: appconfig::capitalized(&str_of("difficulty")),
            stage: int_of("stage"),
            stage_id: int_of("stageId"),
        },
        "stage" => FightPlace::Stage {
            region: str_of("region"),
            difficulty: str_of("difficulty"),
            stage: int_of("stage"),
            stage_id: int_of("stageId"),
        },
        _ => return None,
    })
}

/// The optimizer UI family: its scratch plan is a team plan without a team,
/// and the place it named goes beside it (`scratchPlace`).
fn migrate_ui_doc(doc: &mut Value) -> bool {
    let Some(root) = doc.as_object_mut() else { return false };
    let mut changed = false;
    let mut place: Option<FightPlace> = None;
    if let Some(plan) = root.get_mut("scratchPlan").and_then(Value::as_object_mut) {
        let mut source = None;
        if let Some(context) = plan.get_mut("context") {
            let (p, src) = split_stage_slice(context);
            if p.is_some() {
                place = p;
                changed = true;
            }
            source = src;
            if let Some(c) = context.as_object_mut() {
                c.remove("place");
            }
        }
        if let Some(src) = source {
            plan.insert("enemySource".into(), src);
            changed = true;
        }
        if let Some(members) = plan.get_mut("members").and_then(Value::as_array_mut) {
            for member in members {
                if let Some(settings) = member.get_mut("settings") {
                    if !settings.is_null() {
                        changed |= migrate_settings(settings);
                    }
                }
            }
        }
    }
    if let Some(p) = place {
        root.insert("scratchPlace".into(), serde_json::to_value(p).unwrap_or(Value::Null));
    }
    changed
}

/// One champion's settings document (her own row, or a team's copy of it).
fn migrate_settings(doc: &mut Value) -> bool {
    let Some(s) = doc.as_object_mut() else { return false };
    let mut changed = false;
    if s.remove("search").is_some() {
        changed = true;
    }
    if let Some(context) = s.get_mut("context") {
        // The slice counts by its keys: a setup aimed at nothing held them all
        // as null, and is as old as one aimed at a stage.
        changed |= ["region", "stage", "stageId", "round", "enemy", "wholeStage"]
            .iter()
            .any(|k| context.get(k).is_some());
        let (place, source) = split_stage_slice(context);
        if let Some(c) = context.as_object_mut() {
            if !c.contains_key("place") {
                c.insert(
                    "place".into(),
                    place.and_then(|p| serde_json::to_value(p).ok()).unwrap_or(Value::Null),
                );
            }
        }
        if let Some(damage) = s.get_mut("damage").and_then(Value::as_object_mut) {
            if let Some(src) = source {
                damage.insert("enemySource".into(), src);
                changed = true;
            }
        }
    }
    if let Some(damage) = s.get_mut("damage").and_then(Value::as_object_mut) {
        if let Some(enemy) = damage.get_mut("enemy").and_then(Value::as_object_mut) {
            if let Some(is_boss) = enemy.remove("isBoss") {
                if !enemy.contains_key("kind") {
                    let kind = match is_boss.as_bool() {
                        Some(true) => "boss",
                        Some(false) => "pvp",
                        None => "",
                    };
                    if !kind.is_empty() {
                        enemy.insert("kind".into(), Value::String(kind.into()));
                    }
                }
                changed = true;
            }
        }
    }
    if let Some(slots) = s.get_mut("slots").and_then(Value::as_object_mut) {
        for slot in slots.values_mut() {
            let Some(c) = slot.as_object_mut() else { continue };
            if let Some(enabled) = c.remove("enabled") {
                if !c.contains_key("mode") && enabled.as_bool() == Some(false) {
                    c.insert("mode".into(), Value::String("empty".into()));
                }
                changed = true;
            }
            if let Some(Value::String(one)) = c.get("ascend").cloned() {
                c.insert("ascend".into(), json!([one]));
                changed = true;
            }
        }
    }
    // `["ehp"]` was the factory tie breaker once, and is a pick since. Only a
    // setup that held another retired shape is from that time: a restore runs
    // this over live setups too, where it is what somebody picked.
    if changed && s.get("tieBreakers") == Some(&json!(["ehp"])) {
        s.insert("tieBreakers".into(), json!([]));
    }
    changed
}

/// Lifts the stage slice off a context: the PLACE it named (by stage id when
/// it carried one, else by region and stage) and the ENEMY SOURCE the Enemy
/// card was filled from (one champion, or the whole stage with its folded
/// sheet). Removes the six retired keys. Returns (place, source); the caller
/// decides where each lands.
fn split_stage_slice(context: &mut Value) -> (Option<FightPlace>, Option<Value>) {
    let Some(c) = context.as_object_mut() else { return (None, None) };
    let region = c.remove("region").and_then(|v| v.as_str().map(String::from));
    let stage = c.remove("stage").and_then(|v| v.as_i64());
    let stage_id = c.remove("stageId").and_then(|v| v.as_i64());
    let round = c.remove("round").and_then(|v| v.as_i64());
    let enemy = c.remove("enemy").filter(|v| v.is_object());
    let whole = c.remove("wholeStage").filter(|v| v.is_array());
    let place = match (stage_id, region) {
        (Some(id), _) if id > 0 => place_of_stage_id(id),
        (_, Some(region)) if !region.is_empty() => {
            // No id: the strongest ladder, which is what the picker defaulted
            // to and what `complete_place` fills in.
            place_of_pick(&region, "", stage, None).map(complete_place)
        }
        _ => None,
    };
    let source = if enemy.is_some() || whole.is_some() {
        let mut src = Map::new();
        src.insert("t".into(), json!("stage"));
        src.insert("who".into(), enemy.unwrap_or(Value::Null));
        src.insert("round".into(), round.map(Value::from).unwrap_or(Value::Null));
        src.insert("sheet".into(), whole.unwrap_or(Value::Null));
        Some(Value::Object(src))
    } else {
        None
    };
    (place, source)
}

/// A battle plan tree: the retired `useLineup` action becomes `useTeam`.
fn migrate_plan_nodes(node: &mut Value) -> bool {
    let mut changed = false;
    match node {
        Value::Array(items) => {
            for item in items {
                changed |= migrate_plan_nodes(item);
            }
        }
        Value::Object(o) => {
            if o.get("a") == Some(&json!("useLineup")) {
                o.insert("a".into(), json!("useTeam"));
                if let Some(id) = o.remove("lineup_id") {
                    o.insert("team_id".into(), id);
                }
                changed = true;
            }
            for v in o.values_mut() {
                changed |= migrate_plan_nodes(v);
            }
        }
        _ => {}
    }
    changed
}

// ---------------------------------------------------------------------------
// The enemy carries its place.
//
//   The Enemy card became ONE document (where a fight
//   is and who is fought there are the same thing):
//     · a scenario's place moves from `context.place` onto
//       `damage.enemy.place`;
//     · what filled the card moves from `damage.enemySource` to
//       `damage.enemy.source`, and the pressed named enemy (`damage.enemyId`)
//       becomes a `named` source — one union, so a card cannot claim a stage
//       AND a named enemy at once. Where a row carried both (a starred fight
//       applied through its chip), the stage wins: the id only said which
//       star it came through;
//     · a team plan's shared `enemySource`/`enemyId` fold into its `enemy`
//       the same way. A plan's enemy carries NO place — that stays the
//       team's (`battle.place`) — and neither does its context any more.
//   On every champion's settings row, every team member's copy, the team
//   plan and the optimizer UI's scratch plan alike.
// ---------------------------------------------------------------------------

fn enemy_carries_place(conn: &Connection) -> Result<(), String> {
    let rows: Vec<(String, String, String)> = {
        let mut stmt = conn
            .prepare(
                "SELECT account_id, family, json FROM snapshots
                 WHERE family IN ('teams', 'optimizerUi')",
            )
            .map_err(appconfig::internal)?;
        let out = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
            .map_err(appconfig::internal)?
            .filter_map(Result::ok)
            .collect();
        out
    };
    for (account, family, raw) in rows {
        let Ok(mut doc) = serde_json::from_str::<Value>(&raw) else { continue };
        let changed = match family.as_str() {
            "teams" => fold_teams_doc(&mut doc),
            _ => fold_ui_doc(&mut doc),
        };
        if changed {
            conn.execute(
                "UPDATE snapshots SET json = ?3 WHERE account_id = ?1 AND family = ?2",
                rusqlite::params![account, family, doc.to_string()],
            )
            .map_err(appconfig::internal)?;
        }
    }
    each_settings_row(conn, fold_settings)
}

/// The teams document: every team's plan.
fn fold_teams_doc(doc: &mut Value) -> bool {
    let Some(teams) = doc.get_mut("teams").and_then(Value::as_object_mut) else { return false };
    let mut changed = false;
    for team in teams.values_mut() {
        if let Some(plan) = team.get_mut("plan") {
            if !plan.is_null() {
                changed |= fold_plan(plan);
            }
        }
    }
    changed
}

/// The optimizer UI family: its scratch plan is a team plan without a team.
fn fold_ui_doc(doc: &mut Value) -> bool {
    match doc.get_mut("scratchPlan") {
        Some(plan) if !plan.is_null() => fold_plan(plan),
        _ => false,
    }
}

/// One team plan: the shared source folds into the shared enemy, the place
/// leaves both the enemy and the context, and every member's copy folds like
/// a settings row.
fn fold_plan(plan: &mut Value) -> bool {
    let Some(p) = plan.as_object_mut() else { return false };
    let mut changed = false;
    let source = p.remove("enemySource");
    let id = p.remove("enemyId");
    if source.is_some() || id.is_some() {
        changed = true;
    }
    if let Some(enemy) = p.get_mut("enemy").and_then(Value::as_object_mut) {
        if !enemy.contains_key("source") {
            enemy.insert("source".into(), fold_source(source, id));
            changed = true;
        }
        if enemy.remove("place").is_some() {
            changed = true;
        }
    }
    if let Some(context) = p.get_mut("context").and_then(Value::as_object_mut) {
        if context.remove("place").is_some() {
            changed = true;
        }
    }
    if let Some(members) = p.get_mut("members").and_then(Value::as_array_mut) {
        for member in members {
            if let Some(settings) = member.get_mut("settings") {
                if !settings.is_null() {
                    changed |= fold_settings(settings);
                }
            }
        }
    }
    changed
}

/// The ONE source a card states: a stage or battle source as it was, else
/// the named enemy's id, else nothing (hand-typed numbers).
fn fold_source(source: Option<Value>, id: Option<Value>) -> Value {
    match source {
        Some(s) if s.is_object() => s,
        _ => match id.as_ref().and_then(Value::as_str) {
            Some(id) if !id.is_empty() => json!({ "t": "named", "id": id }),
            _ => Value::Null,
        },
    }
}

/// One champion's settings document (her own row, or a team's copy of it):
/// the context's place and the damage group's source and id move onto the
/// enemy. A row that carries none of the three is left alone.
fn fold_settings(doc: &mut Value) -> bool {
    let Some(s) = doc.as_object_mut() else { return false };
    let place = s.get_mut("context").and_then(Value::as_object_mut).and_then(|c| c.remove("place"));
    let (source, id) = match s.get_mut("damage").and_then(Value::as_object_mut) {
        Some(d) => (d.remove("enemySource"), d.remove("enemyId")),
        None => (None, None),
    };
    if place.is_none() && source.is_none() && id.is_none() {
        return false;
    }
    let damage = s.entry("damage").or_insert_with(|| json!({}));
    if !damage.is_object() {
        *damage = json!({});
    }
    let enemy = damage
        .as_object_mut()
        .expect("just made an object")
        .entry("enemy")
        .or_insert_with(|| json!({}));
    if !enemy.is_object() {
        *enemy = json!({});
    }
    let e = enemy.as_object_mut().expect("just made an object");
    if !e.contains_key("place") {
        e.insert("place".into(), place.unwrap_or(Value::Null));
    }
    if !e.contains_key("source") {
        e.insert("source".into(), fold_source(source, id));
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    /// An in-memory store with the tables the steps read. Given a
    /// version, it also has the `meta` row saying the store stands there, so
    /// `run` takes only the steps after it.
    fn test_store(at: Option<i64>) -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE snapshots (account_id TEXT, family TEXT, json TEXT, updated_ms INTEGER, PRIMARY KEY (account_id, family));
             CREATE TABLE settings (account_id TEXT, champion_id INTEGER, json TEXT, updated_ms INTEGER, PRIMARY KEY (account_id, champion_id));
             CREATE TABLE presets (account_id TEXT, id TEXT, json TEXT, PRIMARY KEY (account_id, id));
             CREATE TABLE runs (account_id TEXT, champion_id INTEGER, json TEXT, PRIMARY KEY (account_id, champion_id));
             CREATE TABLE optimizer_history (account_id TEXT, id TEXT, json TEXT, PRIMARY KEY (account_id, id));",
        )
        .unwrap();
        if let Some(at) = at {
            conn.execute_batch("CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);")
                .unwrap();
            conn.execute("INSERT INTO meta VALUES ('schema_version', ?1)", [at.to_string()])
                .unwrap();
        }
        conn
    }

    /// Aura lines as the app wrote them until step 34: `{ axis, percent }`,
    /// every axis a fraction. ACC and RES become the points they were typed
    /// as, the rest keep their fraction under `amount`, and a leader's own
    /// aura (no `percent`) is left alone — in every table that holds one.
    #[test]
    fn aura_lines_say_amount_and_acc_res_count_points() {
        let conn = test_store(Some(33));
        let old = json!({ "context": { "aura": [
            { "axis": 1, "percent": 0.33 },
            { "axis": 4, "percent": 0.2 },
            { "axis": 5, "percent": 0.3 },
            { "axis": 6, "percent": 0.3 }
        ], "area": null, "areaBonuses": {} } });
        let plan = json!({ "teams": { "t1": { "plan": {
            "context": old["context"].clone(),
            "members": [{ "heroId": 1, "settings": old.clone() }]
        } } } });
        conn.execute("INSERT INTO settings VALUES ('a', 7, ?1, 0)", [old.to_string()]).unwrap();
        conn.execute("INSERT INTO snapshots VALUES ('a', 'teams', ?1, 0)", [plan.to_string()])
            .unwrap();
        conn.execute(
            "INSERT INTO presets VALUES ('a', 'p', ?1)",
            [json!({ "settings": old }).to_string()],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO optimizer_history VALUES ('a', 'h', ?1)",
            [json!({ "run": { "settings": old } }).to_string()],
        )
        .unwrap();
        run(&conn).unwrap();

        let live = json!([
            { "axis": 1, "amount": 0.33 },
            { "axis": 4, "amount": 20.0 },
            { "axis": 5, "amount": 30.0 },
            { "axis": 6, "amount": 0.3 }
        ]);
        let read = |sql: &str| -> Value {
            serde_json::from_str(&conn.query_row(sql, [], |r| r.get::<_, String>(0)).unwrap())
                .unwrap()
        };
        assert_eq!(read("SELECT json FROM settings")["context"]["aura"], live);
        let teams = read("SELECT json FROM snapshots WHERE family = 'teams'");
        assert_eq!(teams["teams"]["t1"]["plan"]["context"]["aura"], live, "the plan's own");
        assert_eq!(
            teams["teams"]["t1"]["plan"]["members"][0]["settings"]["context"]["aura"], live,
            "a member's copy"
        );
        assert_eq!(read("SELECT json FROM presets")["settings"]["context"]["aura"], live);
        assert_eq!(
            read("SELECT json FROM optimizer_history")["run"]["settings"]["context"]["aura"],
            live
        );

        // A second read has nothing to do: 30 points stay 30, never 3000.
        let mut again = read("SELECT json FROM settings");
        assert!(!aura_lines_say_amount(&mut again));
        // A leader's own aura is a different shape and is never touched.
        let mut leader =
            json!({ "aura": [{ "stat": "Accuracy", "absolute": true, "amount": 40.0 }] });
        assert!(!aura_lines_say_amount(&mut leader));
    }

    /// A teams row and a routines row as the app wrote them until step 14:
    /// the team carries its way, the team leg and the Live Arena
    /// leg do not. The legs take the team's (a Live Arena leg naming no team
    /// reads the first placed there), a leg that has one keeps it, and the
    /// team loses the key.
    #[test]
    fn the_way_moves_from_the_team_to_its_legs() {
        let mut teams = json!({
            "order": ["farm", "la1", "la2"],
            "teams": {
                "farm": { "battle": { "place": null, "plan": [], "how": { "way": "ahead", "superRaid": true } } },
                "la1": { "battle": { "place": { "t": "liveArena" }, "plan": [], "how": { "way": "plan", "superRaid": false } } },
                "la2": { "battle": { "place": { "t": "liveArena" }, "plan": [], "how": { "way": "auto", "superRaid": false } } }
            }
        });
        let mut routines = json!({ "list": [{ "id": "r1", "steps": [
            { "id": "a", "k": "team", "teamId": "farm", "times": 1 },
            { "id": "b", "k": "team", "teamId": "farm", "how": { "way": "off", "superRaid": false } },
            { "id": "c", "k": "liveArena", "teamId": null },
            { "id": "d", "k": "liveArena", "teamId": "la2" },
            { "id": "e", "k": "clanBoss", "how": "quick" }
        ] }] });
        assert!(legs_take_the_way(&teams, &mut routines));
        let step = |i: usize| routines["list"][0]["steps"][i]["how"].clone();
        assert_eq!(step(0), json!({ "way": "ahead", "superRaid": true }), "the team's way wins");
        assert_eq!(step(1), json!({ "way": "off", "superRaid": false }), "a leg's own way stays");
        assert_eq!(step(2), json!("plan"), "no team named: the first placed at Live Arena");
        assert_eq!(step(3), json!("auto"));
        assert_eq!(step(4), json!("quick"), "a key leg's way is its own");
        assert!(!legs_take_the_way(&teams, &mut routines), "a second read has nothing to do");

        assert!(each_team_battle(&mut teams, team_stores_no_way));
        assert!(teams["teams"]["farm"]["battle"].get("how").is_none());
        assert_eq!(teams["teams"]["farm"]["battle"]["place"], Value::Null, "the rest stays");
    }

    /// Step 16: a team placed at Tag Team plays at the arena; any other
    /// place stays.
    #[test]
    fn a_tag_team_team_plays_at_the_arena() {
        let mut teams = json!({ "teams": {
            "tag": { "battle": { "place": { "t": "arena3x3" } } },
            "live": { "battle": { "place": { "t": "liveArena" } } }
        } });
        assert!(each_team_battle(&mut teams, tag_team_plays_at_the_arena));
        assert_eq!(
            teams["teams"]["tag"]["battle"]["place"],
            json!({ "t": "arena", "max_team_power": null })
        );
        assert_eq!(teams["teams"]["live"]["battle"]["place"], json!({ "t": "liveArena" }));
        assert!(!each_team_battle(&mut teams, tag_team_plays_at_the_arena), "nothing left to do");
    }

    /// Step 27: every search setting a leg stores, in the shape builds since
    /// step 24 wrote it, counts turns; a live one is left alone.
    #[test]
    fn a_legs_search_counts_turns() {
        let mut routines = json!({ "list": [{ "id": "r1", "steps": [
            { "id": "t", "k": "team", "how": { "way": "ahead", "search": { "minutes": 0, "reach": 12 } } },
            { "id": "cb", "k": "clanBoss", "search": { "minutes": 30, "reach": 12 } },
            { "id": "dt", "k": "doomTower", "prePlay": { "minutes": 15, "reach": 64 } },
            { "id": "gf", "k": "grimForest", "prePlay": {
                "normal": { "minutes": 5, "reach": null },
                "hard": { "turns": 6, "places": "goal" }
            } },
            { "id": "cc", "k": "cursedCity", "prePlay": null }
        ] }] });
        assert!(searches_count_turns(&mut routines));
        let step = |i: usize| routines["list"][0]["steps"][i].clone();
        assert_eq!(
            step(0)["how"]["search"],
            json!({ "turns": 0, "places": "both" }),
            "0 minutes was off"
        );
        assert_eq!(
            step(1)["search"],
            json!({ "turns": 12, "places": "both" }),
            "a reach is that many turns"
        );
        assert_eq!(step(2)["prePlay"]["turns"], json!(60), "the nearest reach offered");
        assert_eq!(step(3)["prePlay"]["normal"]["turns"], json!(12), "an open reach: the default");
        assert_eq!(
            step(3)["prePlay"]["hard"],
            json!({ "turns": 6, "places": "goal" }),
            "live: kept"
        );
        assert_eq!(step(4)["prePlay"], Value::Null);
        assert!(!searches_count_turns(&mut routines), "a second read has nothing to do");
    }

    /// Step 28: a Faction Wars, Iron Twins or Classic Arena leg's one
    /// pre-play switch goes onto each of its teams; other legs keep theirs;
    /// a second read has nothing to do.
    #[test]
    fn a_legs_pre_play_goes_to_each_team() {
        let search = json!({ "turns": 12, "from": 1, "places": "goal" });
        let mut routines = json!({ "list": [{ "id": "r1", "steps": [
            { "id": "fw", "k": "factionWars", "prePlay": search.clone(), "rows": [
                { "region": "A", "how": "plan" }, { "region": "B", "how": "auto" }
            ] },
            { "id": "it", "k": "ironTwins", "prePlay": null, "rows": [{ "region": "C" }] },
            { "id": "ca", "k": "arena", "kind": "classic", "teamIds": [3, -2], "prePlay": search.clone() },
            { "id": "co", "k": "arena", "kind": "classic", "teamIds": [3], "prePlay": null },
            { "id": "tt", "k": "arena", "kind": "tagTeam", "teamIds": [1], "prePlay": null },
            { "id": "dt", "k": "doomTower", "prePlay": search.clone() }
        ] }] });
        assert!(pre_play_goes_to_each_team(&mut routines));
        let step = |i: usize| routines["list"][0]["steps"][i].clone();
        assert_eq!(step(0)["rows"][0]["prePlay"], search, "a crypt by plan keeps it");
        assert_eq!(step(0)["rows"][1]["prePlay"], search, "one on Auto too, ignored as before");
        assert!(step(0).get("prePlay").is_none(), "no leg switch is left");
        assert_eq!(step(1)["rows"][0]["prePlay"], Value::Null, "off stays off");
        assert_eq!(step(2)["prePlay"], json!({ "3": search, "-2": search }));
        assert_eq!(step(3)["prePlay"], json!({}), "Classic off: no team has it");
        assert_eq!(step(4)["prePlay"], Value::Null, "Tag Team is left alone");
        assert_eq!(step(5)["prePlay"], search, "Doom Tower's one team keeps the leg's");
        assert!(!pre_play_goes_to_each_team(&mut routines), "a second read has nothing to do");
    }

    /// Step 35: pre-play becomes its own word beside the way; the stored
    /// search numbers are reset, their sense kept; a setting beside a way
    /// that never drove stays off; a second read has nothing to do.
    #[test]
    fn pre_play_becomes_a_setting_of_its_own() {
        let far = json!({ "turns": 12, "from": 1, "places": "goal", "notBefore": 0 });
        let none = json!({ "turns": 0, "places": "goal" });
        let mut routines = json!({ "list": [{ "id": "r1", "steps": [
            { "id": "t1", "k": "team", "teamId": "a",
              "how": { "way": "ahead", "superRaid": true, "search": far.clone() } },
            { "id": "t2", "k": "team", "teamId": "b", "how": { "way": "bestAhead", "superRaid": false } },
            { "id": "t3", "k": "team", "teamId": "c", "how": { "way": "auto", "superRaid": false } },
            { "id": "cb", "k": "clanBoss", "search": far.clone(),
              "ways": { "1": "ahead", "2": "bestAhead", "3": "quick" } },
            { "id": "fw", "k": "factionWars", "rows": [
                { "region": "A", "how": "plan", "prePlay": far.clone() },
                { "region": "B", "how": "best", "prePlay": none.clone() },
                { "region": "C", "how": "auto", "prePlay": far.clone() },
                { "region": "D", "how": "plan", "prePlay": null }
            ] },
            { "id": "dt", "k": "doomTower", "how": "background", "prePlay": far.clone() },
            { "id": "cc", "k": "cursedCity", "prePlay": far.clone() },
            { "id": "gf", "k": "grimForest", "plans": { "Hard": "t1" }, "best": ["Brutal"],
              "prePlay": { "Hard": far.clone(), "Brutal": none.clone(), "Normal": far.clone() },
              "bosses": { "Hard": [{ "typeIds": [1], "prePlay": far.clone() }, { "typeIds": [2], "prePlay": null }] } },
            { "id": "ca", "k": "arena", "kind": "classic", "teamIds": [5, 6],
              "ways": { "5": "plan", "6": "auto" }, "prePlay": { "5": far.clone(), "6": far.clone() } }
        ] }] });
        assert!(pre_play_is_a_setting_of_its_own(&mut routines));
        let step = |i: usize| routines["list"][0]["steps"][i].clone();
        assert_eq!(step(0)["how"], json!({ "way": "plan", "superRaid": true, "prePlay": "on" }));
        assert_eq!(step(1)["how"]["way"], json!("best"), "bestAhead is Best move");
        assert_eq!(step(1)["how"]["prePlay"], json!("on"), "…with pre-play On");
        assert_eq!(step(2)["how"]["prePlay"], json!("off"), "no pre-play: off");
        assert!(step(3).get("search").is_none(), "the leg's search is gone");
        assert_eq!(step(3)["ways"], json!({ "1": "plan", "2": "best", "3": "quick" }));
        assert_eq!(step(3)["prePlay"], json!({ "1": "search", "2": "off" }));
        let fw = |i: usize| step(4)["rows"][i]["prePlay"].clone();
        assert_eq!(fw(0), json!("search"), "turns back: Find better skill casts");
        assert_eq!(fw(1), json!("on"), "none: On");
        assert_eq!(fw(2), json!("off"), "on Auto it was ignored: off");
        assert_eq!(fw(3), json!("off"), "null: off");
        assert_eq!(step(5)["prePlay"], json!("off"), "Doom Tower in the background: off");
        assert_eq!(step(6)["prePlay"], json!("search"));
        assert_eq!(
            step(7)["prePlay"],
            json!({ "Hard": "search", "Brutal": "on", "Normal": "off" }),
            "a forest difficulty by plan or BEST keeps its sense, else off"
        );
        assert_eq!(step(7)["bosses"]["Hard"][0]["prePlay"], json!("search"));
        assert_eq!(step(7)["bosses"]["Hard"][1]["prePlay"], json!("off"));
        assert_eq!(
            step(8)["prePlay"],
            json!({ "5": "search", "6": "off" }),
            "Classic on Auto: off"
        );
        let once = routines.clone();
        assert!(
            !pre_play_is_a_setting_of_its_own(&mut routines),
            "a second read has nothing to do"
        );
        assert_eq!(routines, once);
    }

    /// Step 33: a city or forest leg's gear switch becomes its gear team;
    /// other legs keep their switch; a second read has nothing to do.
    #[test]
    fn city_and_forest_name_a_gear_team_test() {
        let mut routines = json!({ "list": [{ "id": "r1", "steps": [
            { "id": "c1", "k": "cursedCity", "gear": true, "planTeamId": "t1" },
            { "id": "c2", "k": "cursedCity", "gear": true, "planTeamId": null },
            { "id": "c3", "k": "cursedCity", "gear": false, "planTeamId": "t1" },
            { "id": "g1", "k": "grimForest", "gear": true, "difficulties": ["Hard", "Normal"],
              "plans": { "Hard": "t2" } },
            { "id": "g2", "k": "grimForest", "gear": false, "difficulties": ["Hard"] },
            { "id": "dt", "k": "doomTower", "gear": true }
        ] }] });
        assert!(city_and_forest_name_a_gear_team(&mut routines));
        let step = |i: usize| routines["list"][0]["steps"][i].clone();
        assert_eq!(step(0)["gearTeamId"], json!("t1"), "the plan team it equipped");
        assert_eq!(step(1)["gearTeamId"], Value::Null, "no plan team: no gear team");
        assert_eq!(step(2)["gearTeamId"], Value::Null, "switch off: no change");
        assert_eq!(
            step(3)["gearTeams"],
            json!({ "Hard": { "k": "team", "teamId": "t2" }, "Normal": { "k": "deck" } }),
            "a plan team, else the deck team"
        );
        assert_eq!(
            step(4)["gearTeams"],
            json!({ "Hard": { "k": "none" }, "Normal": { "k": "none" } }),
            "off: none, also on a difficulty not ticked yet"
        );
        for i in 0..5 {
            assert!(step(i).get("gear").is_none(), "no city or forest switch is left");
        }
        assert_eq!(step(5)["gear"], json!(true), "other legs keep their switch");
        assert!(
            !city_and_forest_name_a_gear_team(&mut routines),
            "a second read has nothing to do"
        );
    }

    /// Step 32: a Tag Team leg's one way goes onto each of its teams;
    /// Classic's unused `how` is dropped; other legs keep theirs; a second
    /// read has nothing to do.
    #[test]
    fn a_tag_team_way_goes_to_each_team() {
        let mut routines = json!({ "list": [{ "id": "r1", "steps": [
            { "id": "t1", "k": "arena", "kind": "tagTeam", "how": "plan", "teamIds": [1, -2], "ways": {} },
            { "id": "t2", "k": "arena", "kind": "tagTeam", "how": "quick", "teamIds": [3] },
            { "id": "t3", "k": "arena", "kind": "tagTeam", "how": "junk", "teamIds": [4] },
            { "id": "ca", "k": "arena", "kind": "classic", "how": "auto", "ways": { "5": "plan" } },
            { "id": "dt", "k": "doomTower", "how": "background" }
        ] }] });
        assert!(tag_team_way_goes_to_each_team(&mut routines));
        let step = |i: usize| routines["list"][0]["steps"][i].clone();
        assert_eq!(step(0)["ways"], json!({ "1": "plan", "-2": "plan" }), "by plan stays by plan");
        assert_eq!(step(1)["ways"], json!({ "3": "quick" }), "quick stays quick");
        assert_eq!(step(2)["ways"], json!({ "4": "quick" }), "junk reads as the old default");
        assert_eq!(step(3)["ways"], json!({ "5": "plan" }), "Classic keeps its own ways");
        for i in 0..4 {
            assert!(step(i).get("how").is_none(), "no arena leg keeps a how");
        }
        assert_eq!(step(4)["how"], json!("background"), "other legs are left alone");
        assert!(!tag_team_way_goes_to_each_team(&mut routines), "a second read has nothing to do");
    }

    /// Step 29: a Grim Forest boss row with a team takes its difficulty's
    /// pre-play; a row on the difficulty's way gets none; a second read has
    /// nothing to do.
    #[test]
    fn a_boss_row_takes_its_pre_play() {
        let search = json!({ "turns": 12, "places": "goal" });
        let mut routines = json!({ "list": [{ "id": "r1", "steps": [
            { "id": "gf", "k": "grimForest", "prePlay": { "Hard": search.clone() }, "bosses": {
                "Hard": [{ "typeIds": [1], "planTeamId": "t1" }, { "typeIds": [2], "planTeamId": null }],
                "Normal": [{ "typeIds": [3], "planTeamId": "t1" }]
            } },
            { "id": "cc", "k": "cursedCity", "prePlay": null }
        ] }] });
        assert!(boss_rows_take_their_pre_play(&mut routines));
        let rows = |d: &str| routines["list"][0]["steps"][0]["bosses"][d].clone();
        assert_eq!(rows("Hard")[0]["prePlay"], search, "a row with a team keeps playing it");
        assert_eq!(
            rows("Hard")[1]["prePlay"],
            Value::Null,
            "the difficulty's way: none of its own"
        );
        assert_eq!(rows("Normal")[0]["prePlay"], Value::Null, "the difficulty had it off");
        assert!(
            routines["list"][0]["steps"][1].get("bosses").is_none(),
            "other legs are left alone"
        );
        assert!(!boss_rows_take_their_pre_play(&mut routines), "a second read has nothing to do");
    }

    /// Step 15: a Clan Boss, Faction Wars or Classic Arena leg's one way goes
    /// onto each of its rows; Tag Team keeps its series-wide switch; a second
    /// read has nothing to do.
    #[test]
    fn a_legs_way_moves_onto_its_rows() {
        let mut routines = json!({ "list": [{ "id": "r1", "steps": [
            { "id": "cb", "k": "clanBoss", "how": "plan", "teamIds": [3, -7] },
            { "id": "fw", "k": "factionWars", "how": "background", "rows": [
                { "region": "A", "teamId": 1 }, { "region": "B", "teamId": null }
            ] },
            { "id": "ca", "k": "arena", "kind": "classic", "how": "plan", "teamIds": [-2] },
            { "id": "tt", "k": "arena", "kind": "tagTeam", "how": "quick", "teamIds": [1, 2, 3] },
            { "id": "dt", "k": "doomTower", "how": "background", "teamId": 4 }
        ] }] });
        assert!(rows_take_the_legs_way(&mut routines));
        let step = |i: usize| routines["list"][0]["steps"][i].clone();
        assert_eq!(step(0)["ways"], json!({ "3": "plan", "-7": "plan" }));
        assert!(step(0).get("how").is_none(), "no leg default is left");
        assert_eq!(step(1)["rows"][0]["how"], json!("background"));
        assert_eq!(step(1)["rows"][1]["how"], json!("background"), "a row with no team too");
        assert!(step(1).get("how").is_none());
        assert_eq!(step(2)["ways"], json!({ "-2": "plan" }));
        assert_eq!(step(2)["how"], json!("auto"), "Classic's leg way is unused");
        assert_eq!(step(3)["how"], json!("quick"), "Tag Team's Quick is the series'");
        assert!(step(3).get("ways").is_none());
        assert_eq!(step(4)["how"], json!("background"), "Doom Tower's one team keeps it");
        assert!(!rows_take_the_legs_way(&mut routines), "a second read has nothing to do");
    }

    /// A settings row as the app wrote it before the enemy carried its place: the place on
    /// the context, the source and the pressed chip beside the enemy. A row
    /// carrying a stage source AND an id was a starred fight — the stage wins.
    #[test]
    fn a_settings_row_folds_its_place_and_source_into_the_enemy() {
        let mut doc = json!({
            "context": { "aura": [], "area": "DragonsLair", "place": { "t": "dungeon", "region": "dragon", "difficulty": "Hard", "stage": 25, "stageId": 2069025 }, "areaBonuses": {} },
            "damage": { "enemy": { "hp": 5 }, "enemySource": { "t": "stage", "who": null, "round": null, "sheet": null }, "enemyId": "sturdy" }
        });
        assert!(fold_settings(&mut doc));
        assert!(doc["context"].get("place").is_none());
        assert_eq!(doc["context"]["area"], json!("DragonsLair"), "the rest of the context stays");
        let enemy = &doc["damage"]["enemy"];
        assert_eq!(enemy["place"]["stageId"], json!(2069025));
        assert_eq!(enemy["source"]["t"], json!("stage"), "the stage wins over the star's id");
        assert_eq!(enemy["hp"], json!(5));
        assert!(doc["damage"].get("enemySource").is_none());
        assert!(doc["damage"].get("enemyId").is_none());
        assert!(!fold_settings(&mut doc), "a folded row is left alone");
    }

    #[test]
    fn a_pressed_chip_alone_becomes_a_named_source() {
        let mut doc = json!({
            "context": { "place": null },
            "damage": { "enemy": { "hp": 5 }, "enemySource": null, "enemyId": "sturdy" }
        });
        assert!(fold_settings(&mut doc));
        assert_eq!(doc["damage"]["enemy"]["place"], Value::Null);
        assert_eq!(doc["damage"]["enemy"]["source"], json!({ "t": "named", "id": "sturdy" }));
    }

    /// A plan folds the same way, keeps no place of its own anywhere, and
    /// its members' copies fold like rows.
    #[test]
    fn a_plan_folds_its_shared_enemy_and_keeps_no_place() {
        let mut doc = json!({ "teams": { "t1": { "plan": {
            "enemy": { "hp": 1, "place": { "t": "arena", "max_team_power": null } },
            "enemySource": { "t": "battle", "key": "k", "sheet": [1, null, null, null, null, null, null, null] },
            "enemyId": null,
            "context": { "aura": [], "place": { "t": "arena", "max_team_power": null } },
            "members": [{ "heroId": 1, "settings": { "context": { "place": null }, "damage": { "enemy": {}, "enemySource": null, "enemyId": null } } }]
        } } } });
        assert!(fold_teams_doc(&mut doc));
        let plan = &doc["teams"]["t1"]["plan"];
        assert_eq!(plan["enemy"]["source"]["t"], json!("battle"));
        assert!(plan["enemy"].get("place").is_none(), "the place is the team's");
        assert!(plan["context"].get("place").is_none());
        assert!(plan.get("enemySource").is_none());
        assert!(plan.get("enemyId").is_none());
        let member = &plan["members"][0]["settings"];
        assert_eq!(member["damage"]["enemy"]["place"], Value::Null);
        assert_eq!(member["damage"]["enemy"]["source"], Value::Null);
        assert!(member["context"].get("place").is_none());
    }

    /// A teams row as the app first wrote it: the family under its
    /// pre-rename key, a team fighting Dragon's Lair 7 by ladder position
    /// only, and a plan whose shared context names Dragon's Lair 25 by stage
    /// id with a whole-stage fold. The optimizer side wins.
    #[test]
    fn a_team_takes_its_place_from_the_optimizer_side_and_keeps_its_enemy() {
        let region = gamelink::place::stage_place_of(2069025).expect("Dragon's Lair 25 resolves");
        assert_eq!(region.stage, 25);
        let mut doc = json!({
            "order": ["t1"],
            "teams": {
                "t1": {
                    "name": "Dragons",
                    "battle": { "fight": { "t": "dungeon", "region": "dragon", "stage": 7 }, "rules": {} },
                    "plan": {
                        "members": [{ "heroId": 1, "settings": { "damage": { "enemy": { "isBoss": true } }, "context": { "region": "DragonsLair", "stage": 25, "stageId": 2069025, "round": 3, "enemy": null, "wholeStage": null } } }],
                        "enemy": { "hp": 1 },
                        "context": { "aura": [], "area": "DragonsLair", "region": "DragonsLair", "stage": 25, "stageId": 2069025, "round": null, "enemy": null, "wholeStage": [1, null, null, null, null, null, null, null] }
                    }
                }
            }
        });
        assert!(migrate_teams_doc(&mut doc));
        let team = &doc["teams"]["t1"];
        assert!(team["battle"].get("fight").is_none());
        assert_eq!(team["battle"]["place"]["t"], json!("dungeon"));
        assert_eq!(team["battle"]["place"]["stage"], json!(25), "the optimizer side won");
        assert_eq!(team["battle"]["place"]["stageId"], json!(2069025));
        let plan = &team["plan"];
        assert!(plan["context"].get("region").is_none());
        assert!(plan["context"].get("place").is_none(), "the place is the team's, not the plan's");
        assert_eq!(plan["enemySource"]["t"], json!("stage"));
        assert!(plan["enemySource"]["who"].is_null());
        assert_eq!(plan["enemySource"]["sheet"][0], json!(1));
        assert_eq!(plan["enemyId"], Value::Null);
        let member = &plan["members"][0]["settings"];
        assert_eq!(member["context"]["place"]["stageId"], json!(2069025));
        assert_eq!(member["damage"]["enemy"]["kind"], json!("boss"), "isBoss became a kind");
        assert!(member["damage"]["enemy"].get("isBoss").is_none());
    }

    #[test]
    fn a_fight_without_a_plan_is_completed_on_its_own_ladder() {
        let mut doc = json!({ "presets": { "t1": { "name": "Arena", "battle": { "fight": { "t": "arena", "max_team_power": 50000 } } },
            "t2": { "name": "Tower", "battle": { "fight": { "t": "doomTower", "floor": 10 } } } } });
        assert!(migrate_teams_doc(&mut doc));
        assert!(doc.get("presets").is_none(), "the inner map is `teams`");
        assert_eq!(
            doc["teams"]["t1"]["battle"]["place"],
            json!({ "t": "arena", "max_team_power": 50000 })
        );
        let tower = &doc["teams"]["t2"]["battle"]["place"];
        assert_eq!(tower["t"], json!("doomTower"));
        assert_eq!(tower["floor"], json!(10));
        assert!(tower["stageId"].is_number(), "completed from the corpus: {tower}");
    }

    #[test]
    fn a_settings_row_drops_every_retired_shape() {
        let mut doc = json!({
            "search": { "old": true },
            "slots": { "1": { "enabled": false, "mains": [], "ascend": "3:pct" } },
            "tieBreakers": ["ehp"],
            "damage": { "enemy": { "hp": 5, "isBoss": false } },
            "context": { "aura": [], "area": null, "region": null, "stage": null, "stageId": null, "round": null, "enemy": null, "wholeStage": null, "areaBonuses": {} }
        });
        assert!(migrate_settings(&mut doc));
        assert!(doc.get("search").is_none());
        assert_eq!(doc["slots"]["1"]["mode"], json!("empty"));
        assert_eq!(doc["slots"]["1"]["ascend"], json!(["3:pct"]));
        assert_eq!(doc["tieBreakers"], json!([]));
        assert_eq!(doc["damage"]["enemy"]["kind"], json!("pvp"));
        assert_eq!(doc["context"]["place"], Value::Null);
        assert!(doc["context"].get("stageId").is_none());
        assert!(doc["damage"].get("enemySource").is_none(), "nothing was picked, so no source");
    }

    /// A restore runs the step over setups of today: a tie breaker picked
    /// there stays picked, in a champion's own setup and in a team's.
    #[test]
    fn a_restore_keeps_a_picked_tie_breaker() {
        let setup = json!({
            "slots": { "1": { "mode": "search", "mains": [], "ascend": ["3:pct"] } },
            "tieBreakers": ["ehp"],
            "damage": { "enemy": { "hp": 5, "kind": "pvp" } },
            "context": { "aura": [], "area": null, "areaBonuses": {} }
        });
        let team = json!({ "teams": { "t": { "name": "T", "battle": { "place": null },
            "plan": { "members": [{ "heroId": 1, "settings": setup }] } } } });
        let conn = test_store(None);
        conn.execute("INSERT INTO settings VALUES ('acc', 7, ?1, 0)", [setup.to_string()]).unwrap();
        conn.execute("INSERT INTO snapshots VALUES ('acc', 'teams', ?1, 0)", [team.to_string()])
            .unwrap();
        after_restore(&conn).unwrap();
        let read = |sql: &str| -> Value {
            let text: String = conn.query_row(sql, [], |r| r.get(0)).unwrap();
            serde_json::from_str(&text).unwrap()
        };
        assert_eq!(read("SELECT json FROM settings")["tieBreakers"], json!(["ehp"]));
        let teams = read("SELECT json FROM snapshots");
        let member = &teams["teams"]["t"]["plan"]["members"][0]["settings"];
        assert_eq!(member["tieBreakers"], json!(["ehp"]));
    }

    /// An old setup aimed at nothing is told by its empty stage fields.
    #[test]
    fn an_old_setup_without_a_stage_loses_the_factory_tie_breaker() {
        let mut doc = json!({
            "tieBreakers": ["ehp"],
            "context": { "aura": [], "region": null, "stage": null, "stageId": null }
        });
        assert!(migrate_settings(&mut doc));
        assert_eq!(doc["tieBreakers"], json!([]));
        doc["tieBreakers"] = json!(["ehp"]);
        assert!(!migrate_settings(&mut doc), "live now, and picked");
        assert_eq!(doc["tieBreakers"], json!(["ehp"]));
    }

    /// Every Misc team ever made carried `difficulty: "ultraNightmare"` —
    /// the SSOT's spelling, not the corpus's. It has to land on the tier the
    /// corpus keys `UltraNightmare`, or the place resolves to no stage at all.
    #[test]
    fn a_clan_boss_difficulty_becomes_the_corpus_key() {
        let mut doc = json!({ "presets": { "t1": { "name": "Misc", "battle": {
            "fight": { "t": "clanBoss", "boss": "demonLord", "difficulty": "ultraNightmare" }
        } } } });
        assert!(migrate_teams_doc(&mut doc));
        let place = &doc["teams"]["t1"]["battle"]["place"];
        assert_eq!(place["difficulty"], json!("UltraNightmare"));
        assert!(place["stageId"].is_number(), "the tier resolves to a stage: {place}");
    }

    #[test]
    fn a_plan_node_forgets_the_old_noun() {
        let mut plan = json!([{ "kind": "act", "action": { "a": "useLineup", "lineup_id": "x" } }]);
        assert!(migrate_plan_nodes(&mut plan));
        assert_eq!(plan[0]["action"], json!({ "a": "useTeam", "team_id": "x" }));
    }

    /// The whole thing, against a store: the family moves, the version is
    /// recorded, and a second open does nothing.
    #[test]
    fn the_store_migrates_once_and_records_it() {
        let conn = test_store(None);
        conn.execute(
            "INSERT INTO snapshots VALUES ('acc', 'gearPresets', ?1, 0)",
            [json!({ "teams": { "t": { "name": "T", "battle": { "fight": null } } } }).to_string()],
        )
        .unwrap();
        // A row from BEFORE both steps: its stage slice has to travel the whole
        // chain — onto the context by the first step, onto the enemy by the
        // second — and land where the app reads it today.
        conn.execute(
            "INSERT INTO settings VALUES ('acc', 7, ?1, 0)",
            [json!({
                "tieBreakers": ["ehp"],
                "damage": { "enemy": { "hp": 5 } },
                "context": { "region": "DragonsLair", "stage": 25, "stageId": 2069025, "round": null, "enemy": null, "wholeStage": [1, null, null, null, null, null, null, null] }
            })
            .to_string()],
        )
        .unwrap();
        run(&conn).unwrap();
        let fam: String = conn
            .query_row("SELECT family FROM snapshots WHERE account_id = 'acc'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(fam, "teams");
        let team: String = conn.query_row("SELECT json FROM snapshots", [], |r| r.get(0)).unwrap();
        let team: Value = serde_json::from_str(&team).unwrap();
        assert_eq!(team["teams"]["t"]["battle"]["place"], Value::Null);
        assert!(team["teams"]["t"]["battle"].get("fight").is_none());
        let settings: String =
            conn.query_row("SELECT json FROM settings", [], |r| r.get(0)).unwrap();
        let settings: Value = serde_json::from_str(&settings).unwrap();
        assert_eq!(settings["tieBreakers"], json!([]));
        assert!(settings["context"].get("place").is_none(), "the place moved on");
        assert!(settings["context"].get("stageId").is_none());
        assert!(settings["damage"].get("enemySource").is_none());
        let enemy = &settings["damage"]["enemy"];
        assert_eq!(enemy["place"]["stageId"], json!(2069025), "the whole chain: {enemy}");
        assert_eq!(enemy["source"]["t"], json!("stage"));
        assert_eq!(enemy["source"]["sheet"][0], json!(1));
        assert_eq!(enemy["hp"], json!(5));
        let version: String = conn
            .query_row("SELECT value FROM meta WHERE key = 'schema_version'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(version, CURRENT.to_string());
        run(&conn).unwrap();
    }

    /// The stamps→tags rename, against a store: the family key moves, the
    /// `autoStamp` pointer inside comes with it, memberships are untouched,
    /// and nothing is left under the old spelling.
    #[test]
    fn the_stamps_family_becomes_tags() {
        let conn = test_store(None);
        conn.execute(
            "INSERT INTO snapshots VALUES ('acc', 'stamps', ?1, 0)",
            [json!({
                "list": [{ "id": 1, "label": "Keep", "hidden": false }],
                "champions": { "42": [1] },
                "artifacts": { "7": [1] },
                "autoStamp": { "topN": 3, "stamp": 1 }
            })
            .to_string()],
        )
        .unwrap();
        run(&conn).unwrap();
        let fam: String = conn
            .query_row("SELECT family FROM snapshots WHERE account_id = 'acc'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(fam, "tags", "the family key moved");
        let doc: String = conn.query_row("SELECT json FROM snapshots", [], |r| r.get(0)).unwrap();
        let doc: Value = serde_json::from_str(&doc).unwrap();
        assert!(doc.get("autoStamp").is_none(), "the old member is gone");
        assert_eq!(doc["autoTag"], json!({ "topN": 3, "tag": 1 }));
        assert_eq!(doc["champions"]["42"], json!([1]), "memberships survive");
        assert_eq!(doc["artifacts"]["7"], json!([1]));
        assert_eq!(doc["list"][0]["label"], json!("Keep"));
        // Idempotent: a second open finds nothing under the old key.
        run(&conn).unwrap();
        let rows: i64 = conn
            .query_row("SELECT COUNT(*) FROM snapshots WHERE family = 'stamps'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(rows, 0);
    }

    /// A teams row as the app wrote it before step 5: the battle half
    /// carries `run_mode`. `full` was both picker boxes on; `half` was both
    /// off. Either way the word is gone afterwards. A battle half that never
    /// had the word is left alone — see
    /// [`a_restore_does_not_clear_the_switches_of_a_team_this_build_wrote`].
    #[test]
    fn the_run_mode_becomes_the_fight_switches() {
        let mut doc = json!({ "teams": {
            "t1": { "name": "Farm", "battle": { "place": null, "run_mode": "full", "plan": [] } },
            "t2": { "name": "Push", "battle": { "place": null, "run_mode": "half", "plan": [] } },
            "t3": { "name": "Old", "battle": { "place": null, "plan": [] } }
        } });
        assert!(each_team_battle(&mut doc, run_mode_becomes_switches));
        let b1 = &doc["teams"]["t1"]["battle"];
        assert_eq!(
            b1["switches"],
            json!({ "quick": true, "auto": true, "climb": false, "background": false }),
            "full was quick battle + auto"
        );
        assert!(b1.get("run_mode").is_none(), "the old key is gone");
        let b2 = &doc["teams"]["t2"]["battle"];
        assert_eq!(
            b2["switches"],
            json!({ "quick": false, "auto": false, "climb": false, "background": false })
        );
        let b3 = &doc["teams"]["t3"]["battle"];
        assert!(
            b3.get("switches").is_none(),
            "no word to convert: the step invents nothing and the decoder's own default stands"
        );
        assert!(
            !each_team_battle(&mut doc, run_mode_becomes_switches),
            "a second pass changes nothing"
        );
    }

    /// A restore runs every document step over the WHOLE store, local rows
    /// included (`after_restore`), so a step must leave a row this build
    /// already wrote exactly as it found it. A team whose battle half has no
    /// `run_mode` has nothing for this step to convert — whether or not it
    /// has reached a `switches` key yet — and its settings are not this
    /// step's to invent.
    #[test]
    fn a_restore_does_not_clear_the_switches_of_a_team_this_build_wrote() {
        let mut doc = json!({ "teams": {
            // As the app writes a team today: switches, no run_mode.
            "t1": { "name": "Farm", "battle": {
                "place": null, "plan": [],
                "switches": { "quick": true, "auto": true, "climb": false, "background": false }
            } },
            // A battle half with neither key — nothing to convert either.
            "t2": { "name": "Bare", "battle": { "place": null, "plan": [] } }
        } });
        assert!(
            !each_team_battle(&mut doc, run_mode_becomes_switches),
            "nothing to convert, nothing changed"
        );
        assert_eq!(
            doc["teams"]["t1"]["battle"]["switches"],
            json!({ "quick": true, "auto": true, "climb": false, "background": false }),
            "a restore must not turn a team's own switches off"
        );
    }

    /// A teams row as the app wrote it between steps 5 and 6:
    /// the battle half carries `switches`. Quick and auto stay what they
    /// were; neither box was the plan driving where there is a plan and the
    /// game playing where there is none; super raid carries over, and a row
    /// step 5 wrote — no `superRaid` key yet — reads as off. The old key is
    /// gone, and the play-ahead settings are left to the decoder's default.
    #[test]
    fn the_fight_switches_become_the_way() {
        let boxes = |quick: bool, auto: bool| json!({ "quick": quick, "auto": auto, "climb": false, "background": false });
        let plan = json!([{ "kind": "auto", "id": "p1" }]);
        let mut doc = json!({ "teams": {
            "quick": { "battle": { "place": null, "plan": [], "switches": boxes(true, false) } },
            "auto": { "battle": { "place": null, "plan": plan.clone(), "switches": boxes(false, true) } },
            "planned": { "battle": { "place": null, "plan": plan, "switches": boxes(false, false) } },
            "bare": { "battle": { "place": null, "plan": [], "switches": boxes(false, false) } },
            "raid": { "battle": { "place": null, "plan": [], "switches": {
                "quick": false, "auto": true, "climb": false, "background": false, "superRaid": true
            } } }
        } });
        assert!(each_team_battle(&mut doc, switches_become_the_way));
        let how = |id: &str| doc["teams"][id]["battle"]["how"].clone();
        assert_eq!(how("quick"), json!({ "way": "quick", "superRaid": false }));
        assert_eq!(how("auto"), json!({ "way": "auto", "superRaid": false }));
        assert_eq!(how("planned")["way"], json!("plan"), "neither box with a plan: the plan drove");
        assert_eq!(
            how("bare")["way"],
            json!("auto"),
            "neither box without a plan: the game played"
        );
        assert_eq!(how("raid"), json!({ "way": "auto", "superRaid": true }));
        assert!(doc["teams"]["quick"]["battle"].get("switches").is_none(), "the old key is gone");
        assert!(
            !each_team_battle(&mut doc, switches_become_the_way),
            "a second pass changes nothing"
        );
    }

    /// A restore runs the step over rows that already carry `how`: such a
    /// battle half comes out of THIS step exactly as it went in (the
    /// play-ahead settings of the day are step 7's to remove).
    #[test]
    fn a_restore_does_not_reset_the_way_of_a_team_this_build_wrote() {
        let live = json!({
            "way": "ahead", "superRaid": true, "ahead": { "reach": 20, "giveUpWhen": "either" }
        });
        let mut doc = json!({ "teams": {
            "t1": { "battle": { "place": null, "plan": [], "how": live.clone() } },
            "t2": { "battle": { "place": null, "plan": [] } }
        } });
        assert!(!each_team_battle(&mut doc, switches_become_the_way));
        assert_eq!(doc["teams"]["t1"]["battle"]["how"], live);
    }

    /// A teams row as the app wrote it between steps 6 and 7: `how`
    /// carries the play-ahead settings. They are gone, the way and super
    /// raid stay, and a row without them is left alone.
    #[test]
    fn the_way_loses_its_play_ahead_settings() {
        let mut doc = json!({ "teams": {
            "t1": { "battle": { "place": null, "plan": [], "how": {
                "way": "ahead", "superRaid": true, "ahead": { "reach": 20, "giveUpWhen": "either" }
            } } },
            "t2": { "battle": { "place": null, "plan": [], "how": { "way": "plan", "superRaid": false } } },
            "t3": { "battle": { "place": null, "plan": [] } }
        } });
        assert!(each_team_battle(&mut doc, the_way_loses_its_settings));
        assert_eq!(
            doc["teams"]["t1"]["battle"]["how"],
            json!({ "way": "ahead", "superRaid": true })
        );
        assert_eq!(
            doc["teams"]["t2"]["battle"]["how"],
            json!({ "way": "plan", "superRaid": false })
        );
        assert!(
            !each_team_battle(&mut doc, the_way_loses_its_settings),
            "a second pass changes nothing"
        );
    }

    /// Every old target, at any depth of the plan, becomes one per side; a
    /// second pass changes nothing. Fixture: a battle half as builds before
    /// step 8 wrote it.
    #[test]
    fn targets_become_one_per_side_at_any_depth() {
        let roles = &surface().battle.stat_roles;
        let cast = |id: &str, target: Value| json!({ "kind": "cast", "id": id, "champ": { "type_id": 1, "name": "A" }, "skill": 11, "target": target });
        let mut doc = json!({ "teams": { "t1": { "battle": { "place": null, "plan": [
            cast("c1", json!({ "t": "lowestDef" })),
            { "kind": "if", "id": "i1", "cond": { "t": "group", "id": "g", "op": "and", "terms": [] },
              "then": [cast("c2", json!({ "t": "hasEffect", "kind": "Poison", "side": "ally", "tier": 80 }))],
              "else": [{ "kind": "a1", "id": "a1", "target": { "t": "weakestAlly" } }] },
            cast("c3", json!({ "t": "lacksEffect", "kind": "Mark" })),
            cast("c4", json!({ "t": "lowestHpPct" })),
            cast("c5", json!({ "t": "where", "side": "enemy", "by": "highestAtk",
                               "cond": { "t": "group", "id": "w", "op": "and", "terms": [] } })),
            cast("c6", json!({ "t": "killable" })),
            cast("c7", json!({ "t": "highestMaxHp" })),
        ] } } } });
        assert!(each_team_battle(&mut doc, targets_become_one_per_side));
        let plan = &doc["teams"]["t1"]["battle"]["plan"];
        assert_eq!(
            plan[0]["target"],
            json!({ "t": "where", "side": "enemy",
                    "by": { "dir": "lowest", "metric": { "m": "stat", "stat": roles.defence } } })
        );
        assert_eq!(
            plan[1]["then"][0]["target"],
            json!({ "t": "where", "side": "ally", "cond": { "t": "group", "id": "c2-aim", "op": "and", "terms": [{
                "t": "cond", "id": "c2-aim-1", "subject": { "s": "it" },
                "metric": { "m": "effect", "kind": "Poison", "when": "now", "tier": 80 },
                "cmp": "gte", "value": { "v": "lit", "n": 1 } }] } }),
            "an effect target becomes its side with one line, inside an IF's lane"
        );
        assert_eq!(plan[1]["else"][0]["target"], json!({ "t": "where", "side": "ally" }));
        let lacks = &plan[2]["target"];
        assert_eq!(lacks["side"], json!("enemy"), "no side was the enemy");
        assert_eq!(lacks["cond"]["terms"][0]["cmp"], json!("eq"));
        assert_eq!(lacks["cond"]["terms"][0]["value"]["n"], json!(0));
        assert!(lacks["cond"]["terms"][0]["metric"].get("tier").is_none());
        assert_eq!(plan[3]["target"], json!({ "t": "where", "side": "enemy" }));
        assert_eq!(
            plan[4]["target"]["by"],
            json!({ "dir": "highest", "metric": { "m": "stat", "stat": roles.attack } })
        );
        assert_eq!(plan[4]["target"]["cond"]["id"], json!("w"), "the rest of a where is kept");
        assert_eq!(plan[5]["target"], json!({ "t": "killable" }), "a live target is left alone");
        assert_eq!(
            plan[6]["target"]["by"],
            json!({ "dir": "highest", "metric": { "m": "maxHp" } }),
            "max HP as the game shows it, not the Health stat"
        );
        assert!(
            !each_team_battle(&mut doc, targets_become_one_per_side),
            "a second pass changes nothing"
        );
    }

    /// "Any ally / enemy" becomes "at least 1", at any depth — a line, a
    /// value's reference, a target's IF; every other pick is left alone.
    /// Fixture: a battle goal as builds before step 23 wrote it.
    #[test]
    fn a_goal_gains_its_search_time() {
        let goal = json!({ "during": [], "atEnd": [], "otherwise": "accept",
            "retry": { "max": null, "then": "accept" } });
        let mut doc = json!({ "teams": {
            "t1": { "battle": { "battleGoal": goal } },
            "t2": { "battle": { "battleGoal": { "searchMinutes": 0 } } },
        } });
        assert!(each_team_battle(&mut doc, the_goal_searches));
        assert_eq!(
            doc["teams"]["t1"]["battle"]["battleGoal"]["searchMinutes"],
            json!(appconfig::DEFAULT_SEARCH_MINUTES)
        );
        assert_eq!(
            doc["teams"]["t2"]["battle"]["battleGoal"]["searchMinutes"],
            json!(0),
            "a time set stays"
        );
        assert!(!each_team_battle(&mut doc, the_goal_searches), "a second pass changes nothing");
    }

    /// A BEST aiming `ahead` becomes a TURN step, wherever it sits.
    /// Fixture: a plan as builds at step 23 wrote it.
    #[test]
    fn best_ahead_becomes_a_turn_at_any_depth() {
        let mut doc = json!({ "teams": { "t1": { "battle": { "plan": [
            { "kind": "best", "id": "b1", "aim": "ahead", "off": true,
              "lines": [{ "id": "l1", "cond": { "t": "group", "id": "g", "op": "and", "terms": [] } }] },
            { "kind": "if", "id": "i1", "cond": { "t": "group", "id": "g2", "op": "and", "terms": [] },
              "then": [{ "kind": "best", "id": "b2", "aim": "ahead" }],
              "else": [{ "kind": "best", "id": "b3", "aim": "damage" }] },
        ] } } } });
        assert!(each_team_battle(&mut doc, best_ahead_becomes_a_turn));
        let plan = &doc["teams"]["t1"]["battle"]["plan"];
        assert_eq!(plan[0]["kind"], json!("auto"));
        assert!(plan[0].get("aim").is_none());
        assert_eq!(plan[0]["off"], json!(true), "on/off stays");
        assert_eq!(plan[0]["lines"][0]["id"], json!("l1"), "its IF lines stay");
        assert_eq!(plan[1]["then"][0], json!({ "kind": "auto", "id": "b2" }), "nested too");
        assert_eq!(plan[1]["else"][0]["aim"], json!("damage"), "another aim stays");
        assert!(
            !each_team_battle(&mut doc, best_ahead_becomes_a_turn),
            "a second pass changes nothing"
        );
    }

    /// A search's `places` goes; its numbers stay.
    /// Fixture: a battle plan's search as step 35 left it.
    #[test]
    fn the_search_loses_its_places() {
        let mut doc = json!({ "teams": {
            "t1": { "battle": { "search": { "turns": 12, "from": 1, "places": "devour", "notBefore": 0 } } },
            "t2": { "battle": { "plan": [] } },
        } });
        assert!(each_team_battle(&mut doc, the_search_goes_back_from_the_goal));
        assert_eq!(
            doc["teams"]["t1"]["battle"]["search"],
            json!({ "turns": 12, "from": 1, "notBefore": 0 })
        );
        assert!(
            !each_team_battle(&mut doc, the_search_goes_back_from_the_goal),
            "a second pass changes nothing"
        );
    }

    /// The goal's search time goes; the rest of the goal stays.
    /// Fixture: a battle goal as step 23 wrote it.
    #[test]
    fn the_goal_loses_its_search_time() {
        let mut doc = json!({ "teams": {
            "t1": { "battle": { "battleGoal": { "during": [], "atEnd": [], "otherwise": "accept",
                "retry": { "max": null, "then": "accept" }, "searchMinutes": 15 } } },
            "t2": { "battle": { "plan": [] } },
        } });
        assert!(each_team_battle(&mut doc, the_way_searches));
        let goal = &doc["teams"]["t1"]["battle"]["battleGoal"];
        assert!(goal.get("searchMinutes").is_none());
        assert_eq!(goal["otherwise"], json!("accept"), "the rest of the goal stays");
        assert!(!each_team_battle(&mut doc, the_way_searches), "a second pass changes nothing");
    }

    /// Fixture: a plan as builds before step 21 wrote it.
    #[test]
    fn any_is_at_least_one_at_any_depth() {
        let any = |s: &str| json!({ "s": s, "pick": { "p": "any" } });
        let line = |id: &str, subject: Value| json!({ "t": "cond", "id": id, "subject": subject, "metric": { "m": "hpPct" }, "cmp": "lt", "value": { "v": "ref", "subject": any("ally"), "metric": { "m": "hpPct" } } });
        let mut doc = json!({ "teams": { "t1": { "battle": {
            "plan": [{ "kind": "if", "id": "i1",
                "cond": { "t": "group", "id": "g", "op": "and", "terms": [
                    line("k1", any("enemy")),
                    line("k2", json!({ "s": "enemy", "pick": { "p": "weakest" } })),
                ] },
                "then": [{ "kind": "cast", "id": "c1", "target": { "t": "where", "side": "enemy",
                    "cond": { "t": "group", "id": "w", "op": "and", "terms": [line("k3", any("enemy"))] } } }],
                "else": [] }],
            "live": { "calls": [{ "id": "a1", "then": "pick", "champs": [] }] },
        } } } });
        assert!(each_team_battle(&mut doc, any_is_at_least_one));
        let one = json!({ "p": "atLeast", "n": 1 });
        let terms = &doc["teams"]["t1"]["battle"]["plan"][0]["cond"]["terms"];
        assert_eq!(terms[0]["subject"]["pick"], one);
        assert_eq!(terms[0]["value"]["subject"]["pick"], one, "a reference value's subject too");
        assert_eq!(terms[1]["subject"]["pick"], json!({ "p": "weakest" }));
        assert!(each_team_battle(&mut doc, weakest_is_ranked), "step 22: weakest is ranked");
        assert_eq!(
            doc["teams"]["t1"]["battle"]["plan"][0]["cond"]["terms"][1]["subject"]["pick"],
            json!({ "p": "ranked", "by": { "dir": "lowest", "metric": { "m": "hpPct" } } })
        );
        assert!(!each_team_battle(&mut doc, weakest_is_ranked), "a second pass changes nothing");
        assert!(!each_team_battle(&mut doc, the_goal_searches), "no goal, nothing to search by");
        let target = &doc["teams"]["t1"]["battle"]["plan"][0]["then"][0]["target"];
        assert_eq!(target["cond"]["terms"][0]["subject"]["pick"], one);
        assert_eq!(doc["teams"]["t1"]["battle"]["live"]["calls"][0]["then"], json!("pick"));
        assert!(!each_team_battle(&mut doc, any_is_at_least_one), "a second pass changes nothing");
    }

    /// A named enemy, living or fallen ally becomes a list of one, at any
    /// depth; one never given a champion an empty list; every other target
    /// is left alone. Fixture: a plan as builds before step 17 wrote it.
    #[test]
    fn named_targets_become_a_list_at_any_depth() {
        let cast = |id: &str, target: Value| json!({ "kind": "cast", "id": id, "champ": { "type_id": 1, "name": "A" }, "skill": 11, "target": target });
        let mut doc = json!({ "teams": { "t1": { "battle": { "plan": [
            cast("c1", json!({ "t": "allyChamp", "type_id": 1510, "name": "Kael", "nth": 2 })),
            { "kind": "if", "id": "i1", "cond": { "t": "group", "id": "g", "op": "and", "terms": [] },
              "then": [cast("c2", json!({ "t": "deadChamp", "type_id": 1510, "name": "Kael" }))],
              "else": [{ "kind": "a1", "id": "a1", "target": { "t": "allyChamp", "type_id": 0, "name": "" } }] },
            cast("c3", json!({ "t": "champ", "type_id": 26110, "name": "Head" })),
            cast("c4", json!({ "t": "where", "side": "enemy" })),
        ] } } } });
        assert!(each_team_battle(&mut doc, named_targets_become_a_list));
        let plan = &doc["teams"]["t1"]["battle"]["plan"];
        assert_eq!(
            plan[0]["target"],
            json!({ "t": "allyChamp", "order": [{ "type_id": 1510, "name": "Kael", "nth": 2 }] })
        );
        assert_eq!(
            plan[1]["then"][0]["target"],
            json!({ "t": "deadChamp", "order": [{ "type_id": 1510, "name": "Kael" }] })
        );
        assert_eq!(plan[1]["else"][0]["target"], json!({ "t": "allyChamp", "order": [] }));
        assert_eq!(
            plan[2]["target"],
            json!({ "t": "champ", "order": [{ "type_id": 26110, "name": "Head" }] })
        );
        assert_eq!(plan[3]["target"], json!({ "t": "where", "side": "enemy" }));
        assert!(
            !each_team_battle(&mut doc, named_targets_become_a_list),
            "a second pass changes nothing"
        );
    }

    /// A ranking by a yes/no reading becomes its count, at any depth; one
    /// with no count is dropped, and a ranking by a number is left alone.
    /// Fixture: a plan as builds before step 10 wrote it.
    #[test]
    fn yes_no_rankings_become_counts_at_any_depth() {
        let aim = |by: Value| json!({ "t": "where", "side": "enemy", "by": by });
        let cast = |id: &str, target: Value| json!({ "kind": "cast", "id": id, "champ": { "type_id": 1, "name": "A" }, "skill": 11, "target": target });
        let mut doc = json!({ "teams": { "t1": { "battle": { "plan": [
            cast("c1", aim(json!({ "dir": "highest", "metric": { "m": "effect", "kind": "Digestion", "when": "now" } }))),
            { "kind": "if", "id": "i1", "cond": { "t": "group", "id": "g", "op": "and", "terms": [] },
              "then": [cast("c2", aim(json!({ "dir": "highest", "metric": { "m": "skillReady", "skill": 2 } })))],
              "else": [cast("c3", aim(json!({ "dir": "lowest", "metric": { "m": "skillLocked", "skill": 1 } })))] },
            cast("c4", aim(json!({ "dir": "lowest", "metric": { "m": "effect", "kind": "Poison", "when": "ever", "tier": 5 } }))),
            cast("c5", aim(json!({ "dir": "highest", "metric": { "m": "effectCount", "kind": "Poison" } }))),
        ] } } } });
        assert!(each_team_battle(&mut doc, yes_no_rankings_become_counts));
        let plan = &doc["teams"]["t1"]["battle"]["plan"];
        assert_eq!(
            plan[0]["target"]["by"],
            json!({ "dir": "highest", "metric": { "m": "effectCount", "kind": "Digestion" } })
        );
        assert_eq!(
            plan[1]["then"][0]["target"]["by"],
            json!({ "dir": "lowest", "metric": { "m": "skillCooldown", "skill": 2 } }),
            "ready first is lowest cooldown first"
        );
        assert!(plan[1]["else"][0]["target"].get("by").is_none(), "no count: the default");
        assert_eq!(
            plan[2]["target"]["by"],
            json!({ "dir": "lowest", "metric": { "m": "effectCount", "kind": "Poison", "tier": 5 } })
        );
        assert_eq!(
            plan[3]["target"]["by"]["metric"]["m"],
            json!("effectCount"),
            "a number is left alone"
        );
        assert!(
            !each_team_battle(&mut doc, yes_no_rankings_become_counts),
            "a second pass changes nothing"
        );
    }

    /// A goal saved before Otherwise was a pick stops rather than accepts; one
    /// that has its pick, and a team with no goal, are left alone. Fixture: a
    /// battle half as builds before step 9 wrote it.
    #[test]
    fn a_saved_goal_without_otherwise_stops() {
        let mut doc = json!({ "teams": {
            "old": { "battle": { "rules": { "during": [], "atEnd": [],
                                             "retry": { "max": null, "then": "accept" } } } },
            "new": { "battle": { "rules": { "during": [], "atEnd": [], "otherwise": "retry",
                                             "retry": { "max": 2, "then": "accept" } } } },
            "bare": { "battle": { "place": null } },
        } });
        assert!(each_team_battle(&mut doc, otherwise_becomes_stop));
        let teams = &doc["teams"];
        assert_eq!(teams["old"]["battle"]["rules"]["otherwise"], json!("stopQueue"));
        assert_eq!(teams["old"]["battle"]["rules"]["retry"]["then"], json!("accept"));
        assert_eq!(teams["new"]["battle"]["rules"]["otherwise"], json!("retry"));
        assert!(teams["bare"]["battle"].get("rules").is_none());
        assert!(
            !each_team_battle(&mut doc, otherwise_becomes_stop),
            "a second pass changes nothing"
        );
    }

    /// Fixture: battle halves as builds before step 11 wrote them — one
    /// place, no `plays`. A stage team plays at its stage, a deck team at its
    /// whole difficulty, a team of nowhere nowhere; a second pass changes
    /// nothing, and a half that has `plays` is left alone.
    #[test]
    fn a_team_plays_where_it_fought() {
        let stage = json!({ "t": "stageArea", "area": "CursedCity", "region": "CursedCityDistrict4",
                            "difficulty": "Hard", "stage": 22, "stageId": 10042022 });
        let mut doc = json!({ "teams": {
            "stage": { "battle": { "place": stage.clone(), "plan": [] } },
            "deck": { "battle": { "place": { "t": "grimForest", "difficulty": "Hard", "stage": null, "stageId": null } } },
            "nowhere": { "battle": { "place": null, "plan": [] } },
            "live": { "battle": { "place": stage.clone(), "plays": [] } }
        } });
        assert!(each_team_battle(&mut doc, plays_where_it_fights));
        let teams = &doc["teams"];
        assert_eq!(teams["stage"]["battle"]["plays"], json!([{ "at": "place", "place": stage }]));
        assert_eq!(
            teams["deck"]["battle"]["plays"],
            json!([{ "at": "scope", "area": surface().key_legs.grim_forest.area,
                     "region": null, "difficulty": "Hard" }])
        );
        assert!(teams["nowhere"]["battle"].get("plays").is_none());
        assert_eq!(teams["live"]["battle"]["plays"], json!([]));
        assert!(
            !each_team_battle(&mut doc, plays_where_it_fights),
            "a second pass changes nothing"
        );
    }

    /// Step 12: the list goes, the place stays; a second pass changes nothing.
    #[test]
    fn a_team_plays_where_it_is_built_for() {
        let stage = json!({ "t": "stageArea", "area": "CursedCity", "region": "CursedCityDistrict4",
                            "difficulty": "Hard", "stage": 22, "stageId": 10042022 });
        let mut doc = json!({ "teams": {
            "stage": { "battle": { "place": stage.clone(),
                                   "plays": [{ "at": "scope", "area": null, "region": null, "difficulty": null }] } },
            "nowhere": { "battle": { "place": null } }
        } });
        assert!(each_team_battle(&mut doc, plays_go));
        assert!(doc["teams"]["stage"]["battle"].get("plays").is_none());
        assert_eq!(doc["teams"]["stage"]["battle"]["place"], stage);
        assert!(!each_team_battle(&mut doc, plays_go), "a second pass changes nothing");
    }

    /// Step 13: the one lead becomes the leader order's first entry, a team
    /// without one gets an empty draft; a second pass changes nothing.
    #[test]
    fn a_team_drafts_for_live_arena() {
        let mut doc = json!({ "teams": {
            "led": { "battle": { "place": { "t": "liveArena" }, "lead": 3560 } },
            "none": { "battle": { "place": null, "lead": null } }
        } });
        assert!(each_team_battle(&mut doc, lead_joins_the_draft));
        let teams = &doc["teams"];
        assert_eq!(
            teams["led"]["battle"]["live"],
            json!({ "answers": [], "bans": [], "leaders": [3560] })
        );
        assert!(teams["led"]["battle"].get("lead").is_none());
        assert_eq!(teams["none"]["battle"]["live"]["leaders"], json!([]));
        assert!(!each_team_battle(&mut doc, lead_joins_the_draft), "a second pass changes nothing");
    }

    /// A team file never passes the store, so its loader runs the battle-half
    /// steps in order: a file from before step 5 (`run_mode`) reaches the
    /// live shape the same as one from the week after (`switches`) — and
    /// since step 14 that shape stores no way at all.
    #[test]
    fn a_team_file_takes_the_battle_steps_in_order() {
        let mut oldest =
            json!({ "name": "Farm", "battle": { "place": null, "run_mode": "full", "plan": [] } });
        team_file(&mut oldest, &|_| None);
        assert!(oldest["battle"].get("how").is_none(), "a team stores no way");
        assert!(oldest["battle"].get("run_mode").is_none());
        assert!(oldest["battle"].get("switches").is_none());
        assert!(oldest["battle"].get("plays").is_none());
        let mut bodiless = json!({ "name": "Junk" });
        team_file(&mut bodiless, &|_| None);
        assert_eq!(bodiless, json!({ "name": "Junk" }));
    }

    /// Step 19: the goal moves from `rules` to `battleGoal` in the store (a
    /// store that reached 18) and in a team file; the written-back shape has
    /// the new key only, and a second pass changes nothing.
    #[test]
    fn a_team_goal_stored_as_rules_is_read_as_battle_goal() {
        let old: Value =
            serde_json::from_str(include_str!("../../tests/fixtures/team-battle-rules.json"))
                .unwrap();
        let goal = old["teams"]["t1"]["battle"]["rules"].clone();
        let conn = test_store(Some(18));
        conn.execute("INSERT INTO snapshots VALUES ('acc', 'teams', ?1, 0)", [old.to_string()])
            .unwrap();
        run(&conn).unwrap();
        let doc: String = conn.query_row("SELECT json FROM snapshots", [], |r| r.get(0)).unwrap();
        let doc: Value = serde_json::from_str(&doc).unwrap();
        let battle = &doc["teams"]["t1"]["battle"];
        assert_eq!(battle["battleGoal"], goal);
        assert!(battle.get("rules").is_none(), "the written-back shape has the new key only");

        let mut file = old["teams"]["t1"].clone();
        team_file(&mut file, &|_| None);
        assert_eq!(file["battle"]["battleGoal"], goal);
        assert!(file["battle"].get("rules").is_none());
        assert!(!rules_become_battle_goal(file["battle"].as_object_mut().unwrap()));
    }

    /// Step 20: answers become draft calls in the store (a store that reached
    /// 19) — the member read off the roster, or the team's absent members —
    /// and in a team file, where the member is lost. A second pass changes
    /// nothing.
    #[test]
    fn a_live_answer_is_read_as_a_draft_call() {
        let old: Value =
            serde_json::from_str(include_str!("../../tests/fixtures/team-live-answers.json"))
                .unwrap();
        let conn = test_store(Some(19));
        conn.execute("INSERT INTO snapshots VALUES ('acc', 'teams', ?1, 0)", [old.to_string()])
            .unwrap();
        let roster = json!({ "champions": [{ "id": 11, "typeId": 1003 }] });
        conn.execute(
            "INSERT INTO snapshots VALUES ('acc', 'champions', ?1, 0)",
            [roster.to_string()],
        )
        .unwrap();
        run(&conn).unwrap();
        let doc: String = conn
            .query_row("SELECT json FROM snapshots WHERE family = 'teams'", [], |r| r.get(0))
            .unwrap();
        let doc: Value = serde_json::from_str(&doc).unwrap();
        let live = &doc["teams"]["t1"]["battle"]["live"];
        assert!(live.get("answers").is_none(), "the written-back shape has the new key only");
        assert_eq!(
            live["calls"][0],
            json!({ "id": "a1", "op": "and", "then": "pick",
                    "champs": [{ "type_id": 1000, "name": "" }],
                    "lines": [
                        { "k": "theyPicked", "champs": [{ "type_id": 7770, "name": "Siphi" }], "not": false },
                        { "k": "wePicked", "champs": [], "not": true },
                        { "k": "pickNo", "cmp": "eq", "value": 2 }
                    ] })
        );
        assert_eq!(live["calls"][1]["champs"], json!([{ "type_id": 4560, "name": "" }]));
        assert_eq!(live["calls"][2]["champs"], json!([]));
        assert_eq!(live["bans"], old["teams"]["t1"]["battle"]["live"]["bans"]);

        // A team file: its members are types; the importing account's roster
        // reads the hero ids, kept only for a member of the file.
        let mut file = old["teams"]["t1"].clone();
        file["members"] = json!([{ "type_id": 1003, "name": "M" }]);
        let roster = |h: i64| match h {
            11 => Some(1004),
            -2 => Some(4560),
            _ => None,
        };
        team_file(&mut file, &roster);
        let calls = &file["battle"]["live"]["calls"];
        assert_eq!(
            calls[0]["champs"],
            json!([{ "type_id": 1000, "name": "" }]),
            "a member, any grade"
        );
        assert_eq!(calls[1]["champs"], json!([]), "not a member of the file: another account's id");
        assert_eq!(calls[0]["lines"][0]["champs"][0]["type_id"], json!(7770));
        assert!(!answers_become_draft_calls(file["battle"].as_object_mut().unwrap()));
        let mut unread = old["teams"]["t1"].clone();
        team_file(&mut unread, &|_| None);
        assert_eq!(
            unread["battle"]["live"]["calls"][0]["champs"],
            json!([]),
            "no roster reads no member"
        );
    }

    /// Step 4: a stored `stage` place in an area that has a door
    /// now becomes `stageArea` and carries the area the door is keyed by. A
    /// place in an area with NO door (Siege) is left exactly as it was — the
    /// step never invents a door.
    #[test]
    fn a_stage_place_in_an_area_with_a_door_becomes_a_stage_area() {
        let conn = test_store(None);
        // Two teams: a Faction Wars crypt (door) and a Siege layer (none).
        conn.execute(
            "INSERT INTO snapshots VALUES ('acc', 'teams', ?1, 0)",
            [json!({ "teams": {
                "t1": { "battle": { "place": { "t": "stage", "region": "Fraction_BannerLords", "difficulty": "Hard", "stage": 3, "stageId": null } } },
                "t2": { "battle": { "place": { "t": "stage", "region": "SiegeLayer1", "difficulty": "None", "stage": 1, "stageId": null } } }
            } })
            .to_string()],
        )
        .unwrap();
        run(&conn).unwrap();
        let doc: String = conn
            .query_row("SELECT json FROM snapshots WHERE family = 'teams'", [], |r| r.get(0))
            .unwrap();
        let doc: Value = serde_json::from_str(&doc).unwrap();
        let fw = &doc["teams"]["t1"]["battle"]["place"];
        assert_eq!(fw["t"], json!("stageArea"), "an area with a door is openable now");
        assert_eq!(fw["area"], json!("Fractions"), "and carries the area the door is keyed by");
        assert_eq!(fw["stage"], json!(3), "everything the place already knew is kept");
        assert_eq!(fw["difficulty"], json!("Hard"));
        let siege = &doc["teams"]["t2"]["battle"]["place"];
        assert_eq!(siege["t"], json!("stage"), "an unprobed area keeps the bare stage");
        assert!(siege.get("area").is_none(), "and gains no area it cannot use");
    }

    /// A store that already has BOTH keys (this build wrote `tags`, an older
    /// one left `stamps` behind): the live row wins and the stale one goes.
    #[test]
    fn a_live_tags_row_outranks_a_leftover_stamps_row() {
        let conn = test_store(None);
        conn.execute(
            "INSERT INTO snapshots VALUES ('acc', 'stamps', ?1, 0)",
            [json!({ "list": [{ "id": 9, "label": "Stale" }] }).to_string()],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO snapshots VALUES ('acc', 'tags', ?1, 0)",
            [json!({ "list": [{ "id": 1, "label": "Live" }] }).to_string()],
        )
        .unwrap();
        run(&conn).unwrap();
        let doc: String = conn
            .query_row("SELECT json FROM snapshots WHERE family = 'tags'", [], |r| r.get(0))
            .unwrap();
        let doc: Value = serde_json::from_str(&doc).unwrap();
        assert_eq!(doc["list"][0]["label"], json!("Live"), "the live row is kept");
        let rows: i64 = conn
            .query_row("SELECT COUNT(*) FROM snapshots WHERE family = 'stamps'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(rows, 0, "the stale row is dropped");
    }

    /// Step 25: the leader order's kinds become the team's members — in the
    /// store, read off the roster or the absent members, the first of each
    /// kind once; in a team file, member indexes beside the team. A kind
    /// nobody has is lost; a second pass changes nothing.
    #[test]
    fn a_leader_kind_becomes_a_member() {
        let old: Value =
            serde_json::from_str(include_str!("../../tests/fixtures/team-live-leaders.json"))
                .unwrap();
        let conn = test_store(Some(24));
        conn.execute("INSERT INTO snapshots VALUES ('acc', 'teams', ?1, 0)", [old.to_string()])
            .unwrap();
        let roster =
            json!({ "champions": [{ "id": 11, "typeId": 1003 }, { "id": 12, "typeId": 1004 }] });
        conn.execute(
            "INSERT INTO snapshots VALUES ('acc', 'champions', ?1, 0)",
            [roster.to_string()],
        )
        .unwrap();
        run(&conn).unwrap();
        let doc: String = conn
            .query_row("SELECT json FROM snapshots WHERE family = 'teams'", [], |r| r.get(0))
            .unwrap();
        let doc: Value = serde_json::from_str(&doc).unwrap();
        let live = &doc["teams"]["t1"]["battle"]["live"];
        assert!(live.get("leaders").is_none(), "the written-back shape has the new key only");
        assert_eq!(live["leaderIds"], json!([11, -2]), "first of each kind, any grade");
        leaders_name_members_by_roster(&conn).unwrap();
        let again: String = conn
            .query_row("SELECT json FROM snapshots WHERE family = 'teams'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(serde_json::from_str::<Value>(&again).unwrap(), doc, "a second pass is a no-op");

        let mut file = old["teams"]["t1"].clone();
        file["members"] = json!([{ "type_id": 4561 }, { "type_id": 1001 }]);
        team_file(&mut file, &|_| None);
        assert_eq!(file["leaderMembers"], json!([1, 0]));
        assert!(file["battle"]["live"].get("leaders").is_none());
    }

    /// Step 30: a Grim Forest place stored with a lowercase difficulty reads
    /// as the ladder key — in a team, in a champion's enemy and in a team
    /// file — and a second pass changes nothing.
    #[test]
    fn a_forest_place_stored_lowercase_reads_the_ladder_key() {
        let old: Value = serde_json::from_str(include_str!(
            "../../tests/fixtures/team-forest-place-lowercase.json"
        ))
        .unwrap();
        let enemy = json!({ "damage": { "enemy": { "place":
            { "t": "grimForest", "difficulty": "hard", "stage": null, "stageId": null } } } });
        let conn = test_store(Some(29));
        conn.execute("INSERT INTO snapshots VALUES ('acc', 'teams', ?1, 0)", [old.to_string()])
            .unwrap();
        conn.execute("INSERT INTO settings VALUES ('acc', 7, ?1, 0)", [enemy.to_string()]).unwrap();
        run(&conn).unwrap();
        let doc: String = conn.query_row("SELECT json FROM snapshots", [], |r| r.get(0)).unwrap();
        let doc: Value = serde_json::from_str(&doc).unwrap();
        assert_eq!(doc["teams"]["t1"]["battle"]["place"]["difficulty"], json!("Normal"));
        let set: String = conn.query_row("SELECT json FROM settings", [], |r| r.get(0)).unwrap();
        let mut set: Value = serde_json::from_str(&set).unwrap();
        assert_eq!(set["damage"]["enemy"]["place"]["difficulty"], json!("Hard"));
        assert!(!forest_places_spell_the_ladder_key(&mut set), "a second pass changes nothing");

        let mut file = old["teams"]["t1"].clone();
        team_file(&mut file, &|_| None);
        assert_eq!(file["battle"]["place"]["difficulty"], json!("Normal"));
    }

    /// Step 31: a clan boss tier stored lowerCamel reads the game's
    /// DifficultyId name — in a team's place, in a champion's enemy, in a
    /// team file and in the Clan Boss leg's tier lists — and a second pass
    /// changes nothing.
    #[test]
    fn a_clan_boss_tier_stored_lower_camel_reads_the_tier_id() {
        let old: Value =
            serde_json::from_str(include_str!("../../tests/fixtures/clan-boss-lower-camel.json"))
                .unwrap();
        let enemy = json!({ "damage": { "enemy": { "place":
            { "t": "clanBoss", "boss": "hydra", "difficulty": "nightmare", "stageId": null } } } });
        let conn = test_store(Some(30));
        conn.execute(
            "INSERT INTO snapshots VALUES ('acc', 'teams', ?1, 0)",
            [old["teams"].to_string()],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO snapshots VALUES ('acc', 'routines', ?1, 0)",
            [old["routines"].to_string()],
        )
        .unwrap();
        conn.execute("INSERT INTO settings VALUES ('acc', 7, ?1, 0)", [enemy.to_string()]).unwrap();
        run(&conn).unwrap();
        let read = |family: &str| -> Value {
            let raw: String = conn
                .query_row("SELECT json FROM snapshots WHERE family = ?1", [family], |r| r.get(0))
                .unwrap();
            serde_json::from_str(&raw).unwrap()
        };
        let teams = read("teams");
        assert_eq!(teams["teams"]["t1"]["battle"]["place"]["difficulty"], json!("UltraNightmare"));
        let mut routines = read("routines");
        let leg = &routines["list"][0]["steps"][0];
        assert_eq!(leg["finish"], json!(["UltraNightmare", "Nightmare"]));
        assert_eq!(leg["spare"], json!(["Brutal", "Hard"]));
        assert_eq!(routines["list"][0]["steps"][1]["difficulties"], json!(["Hard", "Normal"]));
        assert!(!clan_boss_legs_spell_the_tier(&mut routines), "a second pass changes nothing");
        let set: String = conn.query_row("SELECT json FROM settings", [], |r| r.get(0)).unwrap();
        let set: Value = serde_json::from_str(&set).unwrap();
        assert_eq!(set["damage"]["enemy"]["place"]["difficulty"], json!("Nightmare"));

        let mut file = old["teams"]["teams"]["t1"].clone();
        team_file(&mut file, &|_| None);
        assert_eq!(file["battle"]["place"]["difficulty"], json!("UltraNightmare"));
    }
}

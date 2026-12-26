//! The config file's migrations — the ONE place an older shape of the TOML
//! is turned into the live one (docs/stored-data.md, "Legacy is resolved where data is
//! READ"). `Config::load` runs every step in order on the raw value before
//! it is deserialized, and writes the live shape back, so past the loader
//! the crate knows exactly one shape and no struct carries an alias.
//!
//! A step is a frozen record of two spellings: it names its keys as the
//! literals they were and are, and must NOT follow a later rename — which is
//! the one reason string literals of stored keys are allowed here.

use gamelink::place::place_of_pick;
use toml::Value;

/// Every step, oldest first. Each returns whether it changed anything, so
/// the loader knows to write the file back.
pub fn run(v: &mut Value) -> bool {
    let mut changed = false;
    changed |= named_enemies(v);
    changed |= ai_chat_starts_off(v);
    changed |= misses_not_losses(v);
    changed |= run_numbers_not_kept(v);
    changed |= enemy_kind_never_none(v);
    changed |= fight_menus_uncapped(v);
    changed |= best_budget_three_seconds_up(v);
    changed |= damage_settings_gone(v);
    changed |= best_weights_per_kind(v);
    changed |= forest_places_spell_the_ladder_key(v);
    changed |= clan_boss_places_spell_the_tier(v);
    changed |= best_budget_fifteen_seconds_up(v);
    changed |= account_sellfile_gone(v);
    changed |= results_shown_renamed(v);
    changed
}

/// MIGRATION: `[optimizer] top_n` (default ten) became `results_shown`
/// (default five). The old number is dropped, not carried over, so every
/// file takes the new default — the rename exists for exactly that.
fn results_shown_renamed(v: &mut Value) -> bool {
    let Some(o) = v.get_mut("optimizer").and_then(Value::as_table_mut) else { return false };
    o.remove("top_n").is_some()
}

/// `[account] sellfile`, a default sellfile path nothing ever
/// read, goes. The retained SFC sellfile lives in each account's store.
fn account_sellfile_gone(v: &mut Value) -> bool {
    v.as_table_mut().and_then(|t| t.remove("account")).is_some()
}

/// The saved filters leave the config: they belong to one
/// account (a filter can name its tags), so they live in each account's
/// store now. Taken out of the file and handed to the loader's caller,
/// which copies them into every account the store knows that has none yet
/// (`Config::load_moving`). An empty list is simply dropped.
pub fn take_filter_presets(v: &mut Value) -> Option<Value> {
    let list = v.as_table_mut()?.remove("filter_presets")?;
    list.as_array().is_some_and(|a| !a.is_empty()).then_some(list)
}

/// BEST's time per turn is at least 15 s for everyone who had
/// set less (the default rose from 10 s to 15 s, and a
/// shorter stored time is raised to it, not kept). A longer time carries
/// over. The 15 000 is this step's frozen value, not the live default.
fn best_budget_fifteen_seconds_up(v: &mut Value) -> bool {
    const FLOOR_MS: i64 = 15_000;
    let Some(bm) = v.get_mut("battle_model").and_then(Value::as_table_mut) else { return false };
    match bm.get("best_budget_ms").and_then(Value::as_integer) {
        Some(ms) if ms < FLOOR_MS => {
            bm.insert("best_budget_ms".into(), Value::Integer(FLOOR_MS));
            true
        }
        _ => false,
    }
}

/// Presets and favorites become ONE list of named enemies
/// (`enemies`), and the defaults point at one by ID (`default_enemy`).
///
/// A preset becomes a NUMBERS enemy: its fight fields move under `numbers`,
/// a built-in keeps its id, a user's own is given one (they had none — the
/// label was the name, and it was editable). A favorite becomes a PLACED
/// enemy: its handles resolve to the place it named (`place_of_pick`), the
/// champion becomes `who`, and it states no numbers. `default_target` named
/// a built-in by id or a user preset by LABEL; the label is mapped to the id
/// the preset just received.
fn named_enemies(v: &mut Value) -> bool {
    let Some(root) = v.as_table_mut() else { return false };
    let had_presets = root.contains_key("enemy_presets");
    let had_favorites = root.contains_key("favorites");
    let had_target = root
        .get("enemy")
        .and_then(Value::as_table)
        .is_some_and(|e| e.contains_key("default_target"));
    if !had_presets && !had_favorites && !had_target {
        return false;
    }
    let mut enemies: Vec<Value> =
        root.get("enemies").and_then(Value::as_array).cloned().unwrap_or_default();
    let mut label_to_id: Vec<(String, String)> = Vec::new();
    let mut minted = 0usize;
    let mut mint = || {
        minted += 1;
        format!("enemy-migrated-{minted}")
    };

    for preset in
        root.remove("enemy_presets").and_then(|p| p.as_array().cloned()).unwrap_or_default()
    {
        let Some(p) = preset.as_table() else { continue };
        let str_of = |k: &str| p.get(k).and_then(Value::as_str).unwrap_or("").to_string();
        let id = match str_of("id") {
            s if s.is_empty() => mint(),
            s => s,
        };
        let label = str_of("label");
        let mut numbers = toml::map::Map::new();
        for key in [
            "hp",
            "def",
            "atk",
            "level",
            "kind",
            "ignore_def",
            "spd",
            "res",
            "acc",
            "max_hp_cap",
            "max_hp_cap_flat",
        ] {
            if let Some(x) = p.get(key) {
                numbers.insert(key.to_string(), x.clone());
            }
        }
        label_to_id.push((label.clone(), id.clone()));
        let mut e = toml::map::Map::new();
        e.insert("id".into(), Value::String(id));
        e.insert("label".into(), Value::String(label));
        e.insert("hidden".into(), p.get("hidden").cloned().unwrap_or(Value::Boolean(false)));
        e.insert("numbers".into(), Value::Table(numbers));
        enemies.push(Value::Table(e));
    }

    for fav in root.remove("favorites").and_then(|p| p.as_array().cloned()).unwrap_or_default() {
        let Some(f) = fav.as_table() else { continue };
        let str_of = |k: &str| f.get(k).and_then(Value::as_str).unwrap_or("").to_string();
        let int_of = |k: &str| f.get(k).and_then(Value::as_integer);
        let Some(place) = place_of_pick(
            &str_of("region"),
            &str_of("difficulty"),
            int_of("stage"),
            int_of("stageId"),
        ) else {
            // A region this build's corpus places nowhere: the entry cannot
            // become a place, and a placed enemy without a place is nothing.
            continue;
        };
        let Ok(place_value) = Value::try_from(&place) else { continue };
        let mut e = toml::map::Map::new();
        e.insert("id".into(), Value::String(mint()));
        e.insert("label".into(), Value::String(str_of("label")));
        e.insert("hidden".into(), Value::Boolean(false));
        e.insert("place".into(), place_value);
        if let Some(round) = int_of("round") {
            e.insert("round".into(), Value::Integer(round));
        }
        if let (Some(hero), Some(slot)) = (int_of("heroTypeId"), int_of("slot")) {
            let mut who = toml::map::Map::new();
            who.insert("heroTypeId".into(), Value::Integer(hero));
            who.insert("slot".into(), Value::Integer(slot));
            e.insert("who".into(), Value::Table(who));
        }
        enemies.push(Value::Table(e));
    }
    root.insert("enemies".into(), Value::Array(enemies));

    if let Some(enemy) = root.get_mut("enemy").and_then(Value::as_table_mut) {
        if let Some(target) = enemy.remove("default_target") {
            let want = target.as_str().unwrap_or("").to_string();
            let id = if want.is_empty() {
                String::new()
            } else {
                // An ID first, across the WHOLE list, and only then a label:
                // `default_target` named a built-in by id or a user preset by
                // label, so a user preset LABELLED "sturdy" must not shadow
                // the built-in whose id is "sturdy" merely by sitting earlier.
                label_to_id
                    .iter()
                    .find(|(_, id)| *id == want)
                    .or_else(|| label_to_id.iter().find(|(label, _)| *label == want))
                    .map(|(_, id)| id.clone())
                    .unwrap_or(want)
            };
            enemy.insert("default_enemy".into(), Value::String(id));
        }
    }
    true
}

/// `agent.chat` becomes `agent.ai_chat`, and the old value is
/// DROPPED rather than carried.
///
/// This is the one step that deliberately forgets what it read, so it must
/// say why. The chat window shipped ON and now ships OFF; a
/// rename that carried the value would leave every existing install exactly
/// as it was, which is the opposite of the point — the new default was asked
/// for BECAUSE the window should not greet people who never chose it. Since
/// `true` was also the shipped default, a stored `true` almost never records
/// a decision; it records a fresh install. The few who did turn it on find
/// one switch in Settings ▸ Agent access, where a carried-over `true` would
/// have left everyone else with a window they never asked for and no notion
/// that a setting existed.
///
/// A stored `false` is dropped too: it agrees with the new default, so
/// keeping it would only write a line that says what absence already says.
fn ai_chat_starts_off(v: &mut Value) -> bool {
    let Some(agent) = v.get_mut("agent").and_then(Value::as_table_mut) else { return false };
    agent.remove("chat").is_some()
}

/// The Run card's "stop after N losses in a row" counts MISSES:
/// battles whose goal was not met, which for a team with no goal is still a
/// loss. At the Chimera the team always falls in the end, so every battle
/// read as a loss. The number the user set carries over as it was.
fn misses_not_losses(v: &mut Value) -> bool {
    let Some(run) = v.get_mut("battle_run").and_then(Value::as_table_mut) else { return false };
    let Some(n) = run.remove("stop_after_losses") else { return false };
    run.entry("stop_after_misses").or_insert(n);
    true
}

/// The Run card's numbers ("Times", "Stop after missed goals
/// in a row") are no longer kept between app starts: every start is one
/// battle, stop after one miss. A remembered 0 meant
/// "until you stop it", and a Play pressed days later at a key place kept
/// going on a number nobody remembered typing.
///
/// This step forgets what it read on purpose: carrying the numbers over is
/// exactly what was asked to end. They now live only while the app is open.
fn run_numbers_not_kept(v: &mut Value) -> bool {
    let Some(root) = v.as_table_mut() else { return false };
    root.remove("battle_run").is_some()
}

/// An enemy's kind is never "none": a
/// fight always meets SOME kind of enemy, and Wave enemy is the default. The
/// default enemy (`[enemy]`) and every named enemy's numbers
/// (`enemies[].numbers`) that hold the old empty "not chosen" — or, for a
/// named enemy, omit `kind` — read as "wave"; a kind that was picked carries
/// over as it was. A default enemy that omits it keeps the shipped default,
/// and a placed enemy states no numbers and is left alone.
fn enemy_kind_never_none(v: &mut Value) -> bool {
    let mut changed = false;
    // `omitted`: whether a missing key is "none" too. The default enemy's is
    // not — absent, it falls to the shipped default (the Squishy target's
    // own kind), which was never "none"; only the explicit "" was.
    let mut fix = |t: &mut toml::map::Map<String, Value>, omitted: bool| {
        let none = match t.get("kind").and_then(Value::as_str) {
            Some(k) => k.is_empty(),
            None => omitted,
        };
        if none {
            t.insert("kind".into(), Value::String("wave".into()));
            changed = true;
        }
    };
    if let Some(e) = v.get_mut("enemy").and_then(Value::as_table_mut) {
        fix(e, false);
    }
    if let Some(list) = v.get_mut("enemies").and_then(Value::as_array_mut) {
        for e in list {
            if let Some(n) = e.get_mut("numbers").and_then(Value::as_table_mut) {
                fix(n, true);
            }
        }
    }
    changed
}

/// The fight menus show the whole archive:
/// they read it a page at a time and draw only the rows on
/// screen, so the "Battle menus show" depth (`recorder.fight_menu_rows`)
/// limited nothing worth limiting. The number is dropped, whatever it was.
fn fight_menus_uncapped(v: &mut Value) -> bool {
    let Some(rec) = v.get_mut("recorder").and_then(Value::as_table_mut) else { return false };
    rec.remove("fight_menu_rows").is_some()
}

/// BEST's time per turn runs from 3 s to 120 s;
/// it was a pick of 1, 2, 3, 5 or 10 s. A stored 1 s or 2 s is
/// raised to the shortest time there now is, a time past the longest comes
/// down to it; the rest carry over as they were.
fn best_budget_three_seconds_up(v: &mut Value) -> bool {
    let Some(bm) = v.get_mut("battle_model").and_then(Value::as_table_mut) else { return false };
    let min = i64::from(crate::app_consts::MIN_BEST_BUDGET_MS);
    let max = i64::from(crate::app_consts::MAX_BEST_BUDGET_MS);
    match bm.get("best_budget_ms").and_then(Value::as_integer) {
        Some(ms) if ms < min || ms > max => {
            bm.insert("best_budget_ms".into(), Value::Integer(ms.clamp(min, max)));
            true
        }
        _ => false,
    }
}

/// BEST's damage look-ahead keeps no settings:
/// the copy plays the fight's own dice, so tries with other
/// luck show a fight that never comes (`damage_samples`), and how long a
/// move is played on and what is guessed after it are the app's to fix,
/// never a setting (`damage_window`, `damage_follows`). The numbers are
/// dropped, whatever they were.
fn damage_settings_gone(v: &mut Value) -> bool {
    let Some(bm) = v.get_mut("battle_model").and_then(Value::as_table_mut) else { return false };
    ["damage_window", "damage_samples", "damage_follows"]
        .iter()
        .fold(false, |changed, k| bm.remove(*k).is_some() | changed)
}

/// BEST's hand-set weights name their kind of battle
/// (`battle_model.weights`): a key is `pve.ours.hp`, where it was `ours.hp`.
/// A kind that already holds its own value keeps it.
fn best_weights_per_kind(v: &mut Value) -> bool {
    let Some(w) = v
        .get_mut("battle_model")
        .and_then(|bm| bm.get_mut("weights"))
        .and_then(Value::as_table_mut)
    else {
        return false;
    };
    let bare =
        |k: &str| ["ours.", "theirs."].iter().any(|side| k.starts_with(side)) || k == "waves";
    let old: Vec<String> = w.keys().filter(|k| bare(k)).cloned().collect();
    for k in &old {
        let Some(x) = w.remove(k) else { continue };
        w.entry(format!("pve.{k}")).or_insert(x);
    }
    !old.is_empty()
}

/// A Grim Forest place spells its difficulty as the LADDER
/// KEY ("Normal", "Hard"), what `place_of_pick` writes; a named enemy placed
/// before the ladder keys still read "normal". The store's step 30 does the
/// same for the places it holds (src-tauri `migrations.rs`).
fn forest_places_spell_the_ladder_key(v: &mut Value) -> bool {
    enemy_places_spell_the_key(v, "grimForest")
}

/// A clan boss tier is the game's own DifficultyId name
/// (`UltraNightmare`), the SSOT's key since that day (`clanBoss._keyComment`);
/// a named enemy placed at a clan boss before still read `ultraNightmare`.
/// The store's step 31 does the same for the places it holds.
fn clan_boss_places_spell_the_tier(v: &mut Value) -> bool {
    enemy_places_spell_the_key(v, "clanBoss")
}

/// The one rewrite of the two steps above: every named enemy placed at a
/// `kind` place gets its difficulty's first letter in upper case.
fn enemy_places_spell_the_key(v: &mut Value, kind: &str) -> bool {
    let Some(enemies) = v.get_mut("enemies").and_then(Value::as_array_mut) else { return false };
    let mut changed = false;
    for place in enemies.iter_mut().filter_map(|e| e.get_mut("place")) {
        let Some(p) = place.as_table_mut() else { continue };
        if p.get("t").and_then(Value::as_str) != Some(kind) {
            continue;
        }
        let Some(key) = p.get("difficulty").and_then(Value::as_str).and_then(respelled) else {
            continue;
        };
        p.insert("difficulty".into(), Value::String(key));
        changed = true;
    }
    changed
}

/// A stored difficulty in the old lowerCamel spelling as the corpus's
/// PascalCase ladder key ("hard" → "Hard", "ultraNightmare" →
/// "UltraNightmare"). Shared with the store's migrations (src-tauri
/// `migrations.rs`), so both loaders turn one old spelling into one key.
pub fn capitalized(s: &str) -> String {
    let mut c = s.chars();
    match c.next() {
        Some(first) => first.to_uppercase().collect::<String>() + c.as_str(),
        None => String::new(),
    }
}

/// [`capitalized`] when that differs from `s`, else None — the one test every
/// respelling step makes before it writes, so a second pass changes nothing.
pub fn respelled(s: &str) -> Option<String> {
    let key = capitalized(s);
    (key != s).then_some(key)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_old_result_count_is_dropped_for_the_new_default() {
        let mut v: Value =
            toml::from_str("[optimizer]\ntop_n = 10\nauto_finish = false\n").unwrap();
        assert!(results_shown_renamed(&mut v));
        assert!(v["optimizer"].get("top_n").is_none());
        let cfg: crate::Config = v.clone().try_into().unwrap();
        assert_eq!(cfg.optimizer.results_shown, 5, "everyone gets the new default");
        assert!(!cfg.optimizer.auto_finish, "the rest of the section stays");
        assert!(!results_shown_renamed(&mut v), "a migrated file has nothing left to do");
    }

    #[test]
    fn an_enemy_kind_left_unpicked_becomes_wave() {
        let mut v: Value = toml::from_str(
            r#"[enemy]
hp = 1.0
kind = ""

[[enemies]]
id = "mine"
[enemies.numbers]
hp = 2.0

[[enemies]]
id = "picked"
[enemies.numbers]
kind = "boss"

[[enemies]]
id = "placed"
"#,
        )
        .unwrap();
        assert!(enemy_kind_never_none(&mut v));
        assert_eq!(v["enemy"]["kind"].as_str(), Some("wave"));
        let list = v["enemies"].as_array().unwrap();
        assert_eq!(list[0]["numbers"]["kind"].as_str(), Some("wave"));
        assert_eq!(list[1]["numbers"]["kind"].as_str(), Some("boss"), "a pick carries over");
        assert!(list[2].get("numbers").is_none(), "a placed enemy states no numbers");
        assert!(!enemy_kind_never_none(&mut v), "a migrated file has nothing left to do");
    }

    #[test]
    fn losses_in_a_row_become_misses_in_a_row() {
        let mut v: Value = toml::from_str(
            "[battle_run]
times = 3
stop_after_losses = 2
",
        )
        .unwrap();
        // The step alone: the next one forgets the whole section.
        assert!(misses_not_losses(&mut v));
        let run_t = v["battle_run"].as_table().unwrap();
        assert_eq!(run_t.get("stop_after_misses").and_then(Value::as_integer), Some(2));
        assert!(!run_t.contains_key("stop_after_losses"));
        assert_eq!(run_t.get("times").and_then(Value::as_integer), Some(3));
        assert!(!misses_not_losses(&mut v), "a migrated file has nothing left to do");
        assert!(run(&mut v));
        assert!(v.get("battle_run").is_none(), "and the numbers are not kept at all");
    }

    #[test]
    fn the_damage_settings_are_dropped() {
        let mut v: Value = toml::from_str(
            "[battle_model]
best_budget_ms = 5000
damage_window = 0
damage_samples = 2
damage_follows = 0.5
",
        )
        .unwrap();
        assert!(run(&mut v));
        let bm = v["battle_model"].as_table().unwrap();
        assert_eq!(bm.keys().collect::<Vec<_>>(), ["best_budget_ms"]);
        assert!(!run(&mut v), "a migrated file has nothing left to do");
    }

    #[test]
    fn best_weights_without_a_kind_get_one() {
        let mut v: Value = toml::from_str(
            r#"[battle_model.weights]
"ours.hp" = 1.5
"theirs.hp" = -2.0
"pve.theirs.hp" = -3.0
"#,
        )
        .unwrap();
        assert!(run(&mut v));
        let w = v["battle_model"]["weights"].as_table().unwrap();
        assert_eq!(w.len(), 2);
        assert_eq!(w["pve.ours.hp"].as_float(), Some(1.5));
        assert_eq!(w["pve.theirs.hp"].as_float(), Some(-3.0), "a kind's own value wins");
        assert!(!run(&mut v), "a migrated file has nothing left to do");
    }

    #[test]
    fn a_best_time_under_three_seconds_is_raised() {
        let mut v: Value = toml::from_str(
            "[battle_model]
best_budget_ms = 1000
",
        )
        .unwrap();
        // The step alone: a later one raises it further.
        assert!(best_budget_three_seconds_up(&mut v));
        let ms = v["battle_model"]["best_budget_ms"].as_integer();
        assert_eq!(ms, Some(i64::from(crate::app_consts::MIN_BEST_BUDGET_MS)));
        assert!(!best_budget_three_seconds_up(&mut v), "a migrated file has nothing left to do");
        let mut v: Value = toml::from_str(
            "[battle_model]
best_budget_ms = 5000
",
        )
        .unwrap();
        assert!(!best_budget_three_seconds_up(&mut v), "a time in range carries over");
    }

    #[test]
    fn a_best_time_under_fifteen_seconds_is_raised_to_it() {
        for (stored, want) in [(1000, 15000), (10000, 15000), (15000, 15000), (30000, 30000)] {
            let mut v: Value =
                toml::from_str(&format!("[battle_model]\nbest_budget_ms = {stored}\n")).unwrap();
            assert_eq!(run(&mut v), stored < 15000, "{stored} ms changes only when shorter");
            assert_eq!(v["battle_model"]["best_budget_ms"].as_integer(), Some(want));
            assert!(!run(&mut v), "a migrated file has nothing left to do");
        }
    }

    #[test]
    fn the_fight_menu_depth_is_dropped() {
        let mut v: Value = toml::from_str(
            "[recorder]
max_fights = 1000
fight_menu_rows = 40
",
        )
        .unwrap();
        assert!(run(&mut v));
        let rec = v.get("recorder").unwrap();
        assert!(rec.get("fight_menu_rows").is_none());
        assert_eq!(rec.get("max_fights").and_then(Value::as_integer), Some(1000));
        assert!(!run(&mut v), "a migrated file has nothing left to do");
    }

    #[test]
    fn run_numbers_are_forgotten() {
        let mut v: Value = toml::from_str(
            "[battle_run]
times = 0
stop_after_misses = 3
",
        )
        .unwrap();
        assert!(run(&mut v));
        assert!(v.get("battle_run").is_none());
        assert!(!run(&mut v), "a migrated file has nothing left to do");
    }

    #[test]
    fn presets_favorites_and_the_default_fold_into_named_enemies() {
        let old = r#"
[enemy]
default_target = "My boss"
hp = 1.0
def = 2.0
atk = 0.0
level = 60
kind = "boss"
ignore_def = 0.0

[[enemy_presets]]
id = "squishy"
label = "Squishy"
hidden = true
hp = 140000.0
def = 4500.0
atk = 5000.0
level = 60
kind = "pvp"
ignore_def = 0.25
spd = 250.0
res = 600.0
acc = 400.0

[[enemy_presets]]
id = ""
label = "My boss"
hidden = false
hp = 1000000.0
def = 9000.0
atk = 0.0
level = 80
kind = "boss"
ignore_def = 0.0
spd = 0.0
res = 0.0
acc = 0.0
max_hp_cap = 0.05

[[favorites]]
label = "Dragon's Lair · Stage 25"
region = "DragonsLair"
difficulty = "None"
stage = 25
stageId = 2069025
area = "DragonsLair"
"#;
        let mut v: Value = toml::from_str(old).unwrap();
        assert!(run(&mut v));
        let root = v.as_table().unwrap();
        assert!(!root.contains_key("enemy_presets"));
        assert!(!root.contains_key("favorites"));
        let enemies = root["enemies"].as_array().unwrap();
        assert_eq!(enemies.len(), 3);
        assert_eq!(enemies[0]["id"].as_str(), Some("squishy"));
        assert_eq!(enemies[0]["hidden"].as_bool(), Some(true));
        assert_eq!(enemies[0]["numbers"]["hp"].as_float(), Some(140000.0));
        let mine = &enemies[1];
        assert_eq!(mine["id"].as_str(), Some("enemy-migrated-1"));
        assert_eq!(mine["numbers"]["max_hp_cap"].as_float(), Some(0.05));
        assert!(mine.get("place").is_none());
        let starred = &enemies[2];
        assert_eq!(starred["place"]["t"].as_str(), Some("dungeon"));
        assert_eq!(starred["place"]["region"].as_str(), Some("dragon"));
        assert_eq!(starred["place"]["stageId"].as_integer(), Some(2069025));
        assert!(starred.get("who").is_none(), "the whole stage names no champion");
        assert!(starred.get("numbers").is_none());
        let enemy = root["enemy"].as_table().unwrap();
        assert!(!enemy.contains_key("default_target"));
        assert_eq!(
            enemy["default_enemy"].as_str(),
            Some("enemy-migrated-1"),
            "the label became the id"
        );
    }

    /// `default_target` named a built-in by ID or a user preset by LABEL. A
    /// user preset LABELLED with a built-in's id, sitting EARLIER in the
    /// list, must not win the name off it.
    #[test]
    fn an_id_beats_a_label_that_merely_looks_like_one() {
        let old = r#"
[enemy]
default_target = "sturdy"

[[enemy_presets]]
id = ""
label = "sturdy"
hp = 1.0

[[enemy_presets]]
id = "sturdy"
label = "Sturdy"
hp = 2.0
"#;
        let mut v: Value = toml::from_str(old).unwrap();
        assert!(run(&mut v));
        assert_eq!(
            v["enemy"]["default_enemy"].as_str(),
            Some("sturdy"),
            "the built-in's id wins over an earlier preset that borrowed it as a label"
        );
    }

    #[test]
    fn a_live_file_is_left_alone() {
        let mut v: Value = toml::from_str("[enemy]\ndefault_enemy = \"squishy\"\n").unwrap();
        assert!(!run(&mut v));
    }

    /// The old key goes whatever it said, so `ai_chat` falls to the shipped
    /// default for everyone — the point of the rename. Asserted for BOTH
    /// stored values, because "it was on" is the case that actually changes
    /// what a user sees.
    #[test]
    fn the_old_chat_key_is_dropped_whatever_it_said() {
        for stored in ["true", "false"] {
            let mut v: Value =
                toml::from_str(&format!("[agent]\nenabled = false\nchat = {stored}\n")).unwrap();
            assert!(run(&mut v), "a file carrying `chat = {stored}` is migrated");
            let agent = v["agent"].as_table().unwrap();
            assert!(!agent.contains_key("chat"), "the old spelling is gone");
            assert!(!agent.contains_key("ai_chat"), "and nothing is carried into the new one");
            // The rest of the section is untouched.
            assert_eq!(agent["enabled"].as_bool(), Some(false));
        }
    }

    /// A file already in the live shape is not rewritten — the loader saves
    /// only when a step reports a change, and an `ai_chat` the user has set
    /// must survive a load untouched.
    #[test]
    fn a_file_that_already_speaks_the_new_key_is_left_alone() {
        let mut v: Value = toml::from_str("[agent]\nai_chat = true\n").unwrap();
        assert!(!run(&mut v));
        assert_eq!(v["agent"]["ai_chat"].as_bool(), Some(true));
    }

    /// A named enemy placed in the Grim Forest with a lowercase difficulty
    /// reads the ladder key; a second load changes nothing.
    #[test]
    fn a_forest_enemy_stored_lowercase_reads_the_ladder_key() {
        let mut v: Value = toml::from_str(
            "[[enemies]]
id = \"e1\"
name = \"Forest\"
[enemies.place]
t = \"grimForest\"
difficulty = \"normal\"
",
        )
        .unwrap();
        assert!(run(&mut v));
        assert_eq!(v["enemies"][0]["place"]["difficulty"].as_str(), Some("Normal"));
        assert!(!forest_places_spell_the_ladder_key(&mut v));
    }

    /// A named enemy placed at a clan boss with the old lowerCamel tier reads
    /// the game's DifficultyId name; a second load changes nothing.
    #[test]
    fn a_clan_boss_enemy_stored_lower_camel_reads_the_tier_id() {
        let mut v: Value = toml::from_str(
            "[[enemies]]
id = \"e1\"
name = \"DL\"
[enemies.place]
t = \"clanBoss\"
boss = \"demonLord\"
difficulty = \"ultraNightmare\"
",
        )
        .unwrap();
        assert!(run(&mut v));
        assert_eq!(v["enemies"][0]["place"]["difficulty"].as_str(), Some("UltraNightmare"));
        assert!(!clan_boss_places_spell_the_tier(&mut v));
    }
}

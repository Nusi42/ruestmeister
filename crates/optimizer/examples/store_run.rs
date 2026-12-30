//! Headless optimizer run straight off the per-account store (`index.db`) —
//! the reproducible twin of the app's Optimize button, for explaining and
//! debugging real results without driving the UI:
//!
//!   cargo run -p optimizer --release --example store_run -- <accountId> <championInstanceId> [capSeconds] [AXIS=PRIO ...] [require=...] [damage=...] [min=...] [shield=...] [team=<teamId>] [dump=<file>] [gear=<file>]
//!
//! Trailing `AXIS=PRIO` args (e.g. `ATK=100 ACC=40`) override the stored
//! priority sliders for theorycraft comparisons without touching the store;
//! `require=none` drops the stored required sets, `require=<setId>x<count>`
//! replaces them (e.g. `require=47x6`); `damage=a1` (or `damage=<skillId>`,
//! `:avg` suffix for the average-hit reading) scores ONLY expected damage
//! against the default custom enemy; `min=none` / `min=AXIS:V,...` overrides the stored floors (model units — CR/CD as fractions);
//! `shield=30%` / `shield=flat:15000` sets the shield-at-cast knob
//! (fraction of Max HP resp. the flat ally-shield value with HP dilution).
//!
//! `dump=<file>` freezes the fully-built run inputs to one JSON
//! [`optimizer::Case`] and exits without searching — the reproducible
//! benchmark fixtures `bench_case` replays live on these
//! (`crates/optimizer/cases/`). Piece data goes to the shared gear file
//! (`gear=<file>`, default `gear.json` next to the case): dumps merge into
//! it, so many fixtures share one gear epoch and the repo stays small. A dump
//! names nothing of the account: piece and champion ids become fixture ids
//! through the folder's local `real-ids.local` map, and the provenance keeps
//! no account id or live tally (see `shared/anon.rs`).
//!
//! Reads the same snapshot families and per-champion settings row the app
//! reads, builds the same pool, runs the same ghost potentials + exact
//! search — across the same cores, `optimizer.threads` from config.toml
//! (auto = all but one), so a headless run and the button take the same time as
//! well as the same path — and prints potentials, progress, and the top
//! builds with per-axis fractions. The db path defaults to
//! `%APPDATA%\ruestmeister\index.db` (override with env `RUESTMEISTER_DB`).
//! Strictly read-only — safe while the app is open.

use gamelink::surface::surface;
use optimizer::pool::{self, GameRules, UiSettings};

#[path = "shared/anon.rs"]
mod anon;
#[path = "shared/case_io.rs"]
mod case_io;
use optimizer::{EhpCurve, STATS};
use serde_json::Value;
use std::collections::HashMap;
use std::time::{Duration, Instant};

/// Same distilled corpora the app embeds.
const SET_CORPUS: &str = include_str!("../../../docs/reference/data/artifact-sets.json");
const HERO_CORPUS: &str = include_str!("../../../docs/reference/data/hero-affinities.json");
const MASTERY_CORPUS: &str = include_str!("../../../docs/reference/data/mastery-tree.json");
const SKILL_CORPUS: &str = include_str!("../../../docs/reference/data/skill-formulas.json");
const BLESSINGS_CORPUS: &str = include_str!("../../../docs/reference/data/blessings.json");
const RELICS_CORPUS: &str = include_str!("../../../docs/reference/data/relics.json");
const HERO_SCALE_CORPUS: &str = include_str!("../../../docs/reference/data/hero-stat-scale.json");
const STAT_RANGES_CORPUS: &str =
    include_str!("../../../docs/reference/data/artifact-stat-ranges.json");

const LABELS: [&str; STATS] = optimizer::AXIS_DEBUG_LABELS;

/// src-tauri `raise_to_max` off the same corpora: the variant, level and
/// rank `pool::Raise::resolve` picks, and her type sheet there
/// (`pool::scale_by_law`, `pool::type_sheet_at`), read from the hero corpus
/// and the scale table.
fn raise_to_max(
    acct: &mut pool::DecodedAccount,
    champion_id: i64,
    rules: &GameRules,
    raise: pool::Raise,
) {
    let heroes: Value = serde_json::from_str(HERO_CORPUS).expect("hero corpus parses");
    let scale: Value = serde_json::from_str(HERO_SCALE_CORPUS).expect("scale table parses");
    let table: std::collections::HashMap<String, f64> =
        serde_json::from_value(scale["scale"].clone()).expect("scale table is level:grade → m");
    let rows = heroes["heroes"].as_array().expect("hero corpus has heroes");
    let ht = &surface().static_data.hero_type;
    let div = rules.hero_id_divisor.max(1);
    let Some(ch) = acct.champions.iter().find(|c| c.id == champion_id) else { return };
    let ids: Vec<i64> = rows.iter().filter_map(|h| h["id"].as_i64()).collect();
    let (ty, level, rank) = raise.resolve(rules, &ids, ch.type_id, ch.rarity);
    let m = pool::scale_by_law(&table, level, rank);
    let sheet = |t: i64, form: u32| {
        let h = rows.iter().find(|h| h["id"].as_i64() == Some(t))?;
        let s = if form >= 2 { &h["forms"][0]["stats"] } else { &h["stats"] };
        let f = |k: &str| s[k].as_f64();
        let base = [
            f("hp")?,
            f("atk")?,
            f("def")?,
            f("spd")?,
            f("res")?,
            f("acc")?,
            f("critRate")?,
            f("critDmg")?,
        ];
        Some(pool::type_sheet_at(base, m?, ht.hp_unit))
    };
    let target = pool::RaiseTarget { type_id: ty, ascension: ty % div, level, rank };
    let relics = pool::relic_defs(RELICS_CORPUS, &rules.stat_axes);
    let awakening = pool::awakening_defs(BLESSINGS_CORPUS, &rules.stat_axes);
    let masteries = pool::mastery_defs(MASTERY_CORPUS, &rules.stat_axes);
    let flats =
        pool::FlatLineDefs { relics: &relics, awakening: &awakening, masteries: &masteries };
    pool::apply_max_ascended(acct, champion_id, &target, &flats, sheet);
}

fn stat_ranges() -> Value {
    serde_json::from_str(STAT_RANGES_CORPUS).unwrap_or(Value::Null)
}

/// Mirrors src-tauri `champion_faction()`: hero corpus name → SSOT value.
fn champion_faction(acct: &pool::DecodedAccount, champion_id: i64) -> i64 {
    #[derive(serde::Deserialize)]
    struct Hero {
        id: i64,
        #[serde(default)]
        faction: Option<String>,
    }
    #[derive(serde::Deserialize)]
    struct File {
        heroes: Vec<Hero>,
    }
    let by_name: HashMap<&str, i64> = surface()
        .artifacts
        .factions
        .iter()
        .filter_map(|(id, name)| id.parse::<i64>().ok().map(|v| (name.as_str(), v)))
        .collect();
    let Some(type_id) = acct.champions.iter().find(|c| c.id == champion_id).map(|c| c.type_id)
    else {
        return 0;
    };
    let f: File = serde_json::from_str(HERO_CORPUS).expect("hero corpus parses");
    f.heroes
        .iter()
        .find(|h| h.id == type_id)
        .and_then(|h| h.faction.as_deref())
        .and_then(|name| by_name.get(name).copied())
        .unwrap_or(0)
}

fn fmt_axes(v: &[f64; STATS]) -> String {
    v.iter().zip(LABELS).map(|(x, l)| format!("{l} {x:.1}")).collect::<Vec<_>>().join(" · ")
}

fn main() {
    let mut args = std::env::args().skip(1);
    let account =
        args.next().expect("usage: store_run <accountId> <championInstanceId|name> [capSeconds]");
    // An instance id, or a champion NAME resolved against the store roster
    // (case-insensitive substring; must be unique).
    let champion_arg =
        args.next().expect("usage: store_run <accountId> <championInstanceId|name> [capSeconds]");
    let mut cap = Duration::from_secs(300);
    let mut overrides: Vec<(usize, f64)> = Vec::new();
    let mut dump: Option<String> = None;
    let mut gear: Option<String> = None;
    let mut team: Option<String> = None;
    let mut require: Option<Vec<pool::UiRequiredSet>> = None;
    let mut damage_arg: Option<(String, bool)> = None;
    let mut min_arg: Option<Vec<(usize, f64)>> = None;
    // shield=30% (fraction of Max HP) or shield=flat:15000 (absolute) —
    // the Battle tab's shield-at-cast knob for damage theorycrafting/fixtures.
    let mut shield_arg: Option<(f64, f64)> = None;
    for a in args {
        if let Some((label, v)) = a.split_once('=') {
            if label.eq_ignore_ascii_case("dump") {
                dump = Some(v.to_string());
                continue;
            }
            if label.eq_ignore_ascii_case("gear") {
                gear = Some(v.to_string());
                continue;
            }
            if label.eq_ignore_ascii_case("team") {
                team = Some(v.to_string());
                continue;
            }
            if label.eq_ignore_ascii_case("min") {
                // min=none clears every stored floor; min=AXIS:V[,AXIS:V]
                // replaces them (values in MODEL units — CR/CD as
                // fractions, e.g. min=CR:1.0 for a 100% C.RATE floor).
                min_arg = Some(if v.eq_ignore_ascii_case("none") {
                    Vec::new()
                } else {
                    v.split(',')
                        .map(|pair| {
                            let (axis, val) = pair.split_once(':').expect("min=AXIS:VALUE");
                            let s = LABELS
                                .iter()
                                .position(|l| l.eq_ignore_ascii_case(axis))
                                .unwrap_or_else(|| panic!("unknown axis {axis}"));
                            (s, val.parse::<f64>().expect("floor value is a number"))
                        })
                        .collect()
                });
                continue;
            }
            if label.eq_ignore_ascii_case("damage") {
                // damage=aN[:avg] (kit position, the game's numbering) or
                // damage=<skillTypeId>[:avg] — score ONLY expected damage
                // (priority 100) against the default custom enemy; `min=none` / `min=AXIS:V,...` overrides the stored floors (model units — CR/CD as fractions).(mirrors
                // the app's visible defaults). Resolved after the roster
                // loads (aN needs the champion's kit).
                let (skill, mode) = v.split_once(':').unwrap_or((v, ""));
                damage_arg = Some((skill.to_string(), mode.eq_ignore_ascii_case("avg")));
                continue;
            }
            if label.eq_ignore_ascii_case("shield") {
                shield_arg = Some(if let Some(flat) = v.strip_prefix("flat:") {
                    (0.0, flat.parse::<f64>().expect("shield=flat:<value>"))
                } else {
                    let pct = v.trim_end_matches('%');
                    (pct.parse::<f64>().expect("shield=<pct>% or shield=flat:<value>") / 100.0, 0.0)
                });
                continue;
            }
            if label.eq_ignore_ascii_case("require") {
                require = Some(if v.eq_ignore_ascii_case("none") {
                    Vec::new()
                } else {
                    let (set, pieces) = v.split_once('x').expect("require=<setId>x<count>");
                    vec![pool::UiRequiredSet {
                        set: set.parse().expect("set id is a number"),
                        pieces: pieces.parse().expect("piece count is a number"),
                    }]
                });
                continue;
            }
            let axis = LABELS
                .iter()
                .position(|l| l.eq_ignore_ascii_case(label))
                .unwrap_or_else(|| panic!("unknown axis {label}"));
            overrides.push((axis, v.parse().expect("priority is a number")));
        } else {
            cap = Duration::from_secs(a.parse().expect("capSeconds is a number"));
        }
    }

    let db_path = std::env::var("RUESTMEISTER_DB").unwrap_or_else(|_| {
        format!("{}\\ruestmeister\\index.db", std::env::var("APPDATA").expect("APPDATA set"))
    });
    let conn =
        rusqlite::Connection::open_with_flags(&db_path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
            .expect("store opens read-only");
    let fam = |name: &str| -> Value {
        conn.query_row(
            "SELECT json FROM snapshots WHERE account_id = ?1 AND family = ?2",
            [account.as_str(), name],
            |r| r.get::<_, String>(0),
        )
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or(Value::Null)
    };
    let rules = GameRules::from_surface(HERO_CORPUS, &stat_ranges());
    let mut acct = pool::decode_account(
        &fam("artifacts"),
        &fam("champions"),
        &fam("bonuses"),
        &fam("tags"),
        &rules,
    );

    // Instance id, or a unique case-insensitive name match over the roster.
    let champion_id: i64 = match champion_arg.parse::<i64>() {
        Ok(id) => id,
        Err(_) => {
            #[derive(serde::Deserialize)]
            struct Hero {
                id: i64,
                #[serde(default)]
                name: Option<String>,
            }
            #[derive(serde::Deserialize)]
            struct File {
                heroes: Vec<Hero>,
            }
            let heroes =
                serde_json::from_str::<File>(HERO_CORPUS).expect("hero corpus parses").heroes;
            let name_of = |type_id: i64| -> Option<&str> {
                let base = surface().battle.skill_kit.base_type(type_id);
                heroes
                    .iter()
                    .find(|h| h.id == type_id || h.id == base)
                    .and_then(|h| h.name.as_deref())
            };
            let needle = champion_arg.to_lowercase();
            let matches: Vec<(i64, &str)> = acct
                .champions
                .iter()
                .filter_map(|ch| {
                    let n = name_of(ch.type_id)?;
                    n.to_lowercase().contains(&needle).then_some((ch.id, n))
                })
                .collect();
            match matches.as_slice() {
                [(id, name)] => {
                    println!("champion \"{name}\" → instance {id}");
                    *id
                }
                [] => panic!("no champion named like {champion_arg:?} in the store"),
                many => panic!(
                    "ambiguous name {champion_arg:?}: {:?}",
                    many.iter().map(|(id, n)| format!("{n} ({id})")).collect::<Vec<_>>()
                ),
            }
        }
    };

    // How many builds a run keeps — the app-wide Optimizer knob, read from the
    // same config.toml the app uses so a headless run and the button agree.
    // `Config::load` falls back to defaults when the file is absent, which is
    // the right answer on a machine that has never opened the app.
    // Threads come from the SAME knob for the same reason: the app splits the
    // exhaustive pass across `effective_threads()` (auto = every core but
    // one), and a
    // headless run that stayed single-threaded was not the same search — it
    // ran out of time where the button finished. Measured on the Bellower
    // case: 800 s still incomplete on one thread, 88.5 s complete on 32.
    // No APPDATA means no config.toml to read, which is exactly what
    // `Config::default()` already stands for — spelling its results_shown as a literal
    // here would let the shipped default drift away from the twin's.
    let cfg = std::env::var("APPDATA").map_or_else(
        |_| appconfig::Config::default(),
        |appdata| {
            appconfig::Config::load(
                &std::path::PathBuf::from(appdata).join("ruestmeister").join("config.toml"),
            )
        },
    );
    let (top_n, threads) = (cfg.optimizer.results_shown, cfg.optimizer.effective_threads());

    let settings_json: String = conn
        .query_row(
            "SELECT json FROM settings WHERE account_id = ?1 AND champion_id = ?2",
            rusqlite::params![account, champion_id],
            |r| r.get(0),
        )
        .unwrap_or_else(|_| {
            // No stored row (champion never opened in the optimizer) — the
            // app's factory defaults: nothing scored, everything searched.
            println!("no stored settings — factory defaults");
            serde_json::json!({
                "stats": (0..STATS).map(|_| serde_json::json!({"priority": 0})).collect::<Vec<_>>(),
                "slots": {},
                "pool": {"othersGear": true, "excludedChampions": [], "excludedTags": []},
                "search": {"topN": top_n}
            })
            .to_string()
        });
    // `search` is APP-WIDE, not per-champion: the UI retired it from stored
    // settings (`mergeSettings` drops it) and `solverSettings`
    // re-attaches it from the Optimizer config on every request. Reading a
    // stored row straight off the store therefore yields settings with no
    // `search` at all, so supply it here the way the app does — otherwise
    // every champion that HAS a stored row fails to parse, which is exactly
    // what the factory-defaults branch above was quietly avoiding.
    let mut settings_value: Value = serde_json::from_str(&settings_json).expect("settings parse");
    // `team=<teamId or prefix>`: the member's setup AS THE TEAM RUNS IT —
    // the plan's own copy with the shared cards laid on (`mergeTeamSettings`
    // in src/optimizer/model.ts). Not mirrored: the area a team's PLACE
    // implies (`withPlaceArea`); a linked member takes the plan's stored area.
    if let Some(prefix) = &team {
        let teams = fam("teams");
        let all = teams["teams"].as_object();
        let t = match all.and_then(|m| m.get(prefix.as_str())) {
            Some(t) => t,
            None => {
                let hits: Vec<&Value> = all
                    .into_iter()
                    .flatten()
                    .filter(|(id, _)| id.starts_with(prefix.as_str()))
                    .map(|(_, t)| t)
                    .collect();
                match hits[..] {
                    [t] => t,
                    [] => panic!("no team id starting {prefix:?}"),
                    _ => panic!("{} team ids start {prefix:?} — give more of it", hits.len()),
                }
            }
        };
        let plan = &t["plan"];
        let m = plan["members"]
            .as_array()
            .and_then(|ms| ms.iter().find(|m| m["heroId"].as_i64() == Some(champion_id)))
            .unwrap_or_else(|| panic!("champion {champion_id} is not in team {prefix}"));
        // `teamMemberSettings` gives a member on a NAMED config that config,
        // which this mirror does not read — refuse rather than capture the
        // wrong setup.
        assert!(
            m["presetId"].as_str().is_none(),
            "champion {champion_id} runs a named config in team {prefix} — not mirrored here"
        );
        if m["settings"].is_object() {
            settings_value = m["settings"].clone();
        }
        let linked = |k: &str| m[k].as_bool() != Some(false);
        if linked("linkedEnemy") && plan["enemy"].is_object() {
            settings_value["damage"]["enemy"] = plan["enemy"].clone();
            // The rest of the Enemy card; absent on an older plan reads as none.
            settings_value["damage"]["enemyEffects"] =
                plan.get("enemyEffects").cloned().unwrap_or_else(|| serde_json::json!([]));
            for k in ["enemyBuffs", "enemyDebuffs", "aliveEnemies", "hitsOnTarget", "hitsTaken"] {
                settings_value["damage"]["counts"][k] = plan["enemyCounts"][k].clone();
            }
        }
        if linked("linkedAura") && plan["context"].is_object() {
            let ctx = &mut settings_value["context"];
            ctx["aura"] = plan["context"]["aura"].clone();
            ctx["areaBonuses"] = plan["context"]["areaBonuses"].clone();
            if linked("linkedEnemy") {
                ctx["area"] = plan["context"]["area"].clone();
            }
        }
        if linked("linkedPool") {
            if let (Some(own), Some(shared)) =
                (settings_value["pool"].as_object_mut(), plan["pool"].as_object())
            {
                own.extend(shared.iter().map(|(k, v)| (k.clone(), v.clone())));
            }
        }
        println!("team {prefix}: member setup with the shared cards laid on");
    }
    if let Some(obj) = settings_value.as_object_mut() {
        obj.entry("search").or_insert_with(|| serde_json::json!({ "topN": top_n }));
    }
    let mut ui: UiSettings = serde_json::from_value(settings_value).expect("settings parse");
    // Migration parity with the app (mergeSettings): a stored tie-breaker
    // list of exactly ["ehp"] is the RETIRED factory default, not a user
    // choice — tie mode costs real search time (measured 15×+ on dense
    // damage plateaus).
    if ui.tie_breakers.len() == 1 && ui.tie_breakers[0].as_str() == Some("ehp") {
        ui.tie_breakers.clear();
    }
    for &(axis, v) in &overrides {
        if let Some(cfg) = ui.stats.get_mut(axis) {
            cfg.priority = v;
        }
    }
    if let Some(req) = require.take() {
        ui.required_sets = req;
    }
    if let Some(mins) = min_arg.take() {
        for cfg in ui.stats.iter_mut() {
            cfg.min = None;
        }
        for (s, v) in mins {
            if let Some(cfg) = ui.stats.get_mut(s) {
                cfg.min = Some(v);
            }
        }
    }
    if let Some((skill, avg)) = damage_arg.take() {
        // A pure-damage theorycraft: the damage share owns its axes; zero the
        // stat and eHP shares so the run is exactly "best expected damage".
        // `aN` = the champion's Nth ACTIVE skill (game numbering).
        let skill_type_id = if let Some(pos) =
            skill.strip_prefix(['a', 'A']).and_then(|n| n.parse::<usize>().ok())
        {
            let type_id = acct
                .champions
                .iter()
                .find(|ch| ch.id == champion_id)
                .expect("champion in store")
                .type_id;
            let corpus = combat::Corpus::from_json(SKILL_CORPUS).expect("skill corpus parses");
            // Her form-1 casts, numbered the way the app numbers them — the
            // ONE kit rule (`pool::kit_with_forms`), so A2 here is A2 there.
            let kit: Vec<&combat::SkillDef> = pool::kit_with_forms(&corpus, &rules, type_id)
                .into_iter()
                .filter(|(form, _, s)| *form == 1 && s.active)
                .map(|(_, _, s)| s)
                .collect();
            let s = kit
                .get(pos.saturating_sub(1))
                .unwrap_or_else(|| panic!("kit has no A{pos} (only {} actives)", kit.len()));
            println!("A{pos} → skill {} ({:?})", s.id, s.name.as_deref().unwrap_or("?"));
            Some(s.id)
        } else {
            Some(skill.parse().expect("skill type id is a number (or aN)"))
        };
        for cfg in ui.stats.iter_mut() {
            cfg.priority = 0.0;
        }
        ui.ehp_priority = 0.0;
        let (own_shield, own_shield_flat) = shield_arg.unwrap_or((0.0, 0.0));
        ui.damage = Some(pool::UiDamageConfig {
            max_booked: true,
            rotation: None,
            priority: 100.0,
            skill_type_id,
            crit_mode: if avg { optimizer::CritMode::Avg } else { optimizer::CritMode::Crit },
            own_shield,
            own_shield_flat,
            set_shields: false,
            own_hp: 1.0,
            enemy: pool::UiEnemy {
                live_arena: false,
                hp: 100_000.0,
                def: 3000.0,
                level: 60,
                atk: 0.0,
                spd: 0.0,
                res: 0.0,
                acc: 0.0,
                hits_aoe: false,
                kind: None,
                dungeon: false,
                def_destroyed: 0.0,
                cruelty: 0.0,
                ignore_def: 0.0,
                hp_frac: 1.0,
                max_hp_cap: None,
                max_hp_cap_flat: None,
                max_hp_cap_flat_is_initial: false,
            },
            effects: Default::default(),
            own_effects: Vec::new(),
            enemy_effects: Vec::new(),
            counts: Default::default(),
        });
    } else if let Some((frac, flat)) = shield_arg {
        if let Some(cfg) = ui.damage.as_mut() {
            cfg.own_shield = frac;
            cfg.own_shield_flat = flat;
        }
    }

    // Max level and ascension, the way the app raises her (src-tauri
    // `raise_to_max`): the chosen (else top) variant at the chosen (else
    // top) level and rank.
    if let Some(raise) = ui.ascended() {
        raise_to_max(&mut acct, champion_id, &rules, raise);
    }
    let masteries = pool::mastery_defs(MASTERY_CORPUS, &rules.stat_axes);
    let (mut ctx, mut current) =
        pool::champion_ctx(&acct, champion_id, &masteries, ui.masteries.as_deref(), ui.form)
            .expect("champion has a stat capture");
    // Aura + area, exactly as the app folds them — a replay that skipped this
    // would score a DIFFERENT fight than the run it is replaying.
    let area_tracks: std::collections::HashMap<String, pool::AreaTrackDef> = surface()
        .areas
        .bonus_tracks
        .iter()
        .map(|(key, t)| {
            (
                key.clone(),
                pool::AreaTrackDef {
                    // Same door as src-tauri's `area_tracks()` — `None` is
                    // reserved for "no sheet stat" (Ignore DEF).
                    axis: t.stat.map(|id| optimizer::stat_id_to_axis(id).unwrap_or(usize::MAX)),
                    percent: t.percent,
                },
            )
        })
        .collect();
    let context = pool::context_bonus(&ui.context, &area_tracks);
    pool::apply_context_bonus(&mut ctx, &mut current, &context);
    // The champion's synced sheet — the reference for any "does the store
    // read what the game shows" stat check, printed before anything runs.
    println!("current sheet: {}", fmt_axes(&current));
    let faction = champion_faction(&acct, champion_id);
    let (pieces, fixed, report) = pool::build_pool(&acct, champion_id, faction, &ui, &rules);
    let c = &surface().battle.combat;
    // Damage pseudo-stat: compile exactly the way the app does (combat's
    // linear probe over the stored skill pick + enemy). A configured share
    // that fails to compile is a hard error — silent no-damage would replay
    // a DIFFERENT run than the app's.
    let corpus = combat::Corpus::from_json(SKILL_CORPUS).expect("skill corpus parses");
    let sets_json: Value = serde_json::from_str(SET_CORPUS).unwrap_or(Value::Null);
    let cc = pool::DamageCompileCtx {
        corpus: &corpus,
        vocab: &surface().battle.formula,
        rules: &rules,
        crit_cap: c.crit_chance_cap,
        area_ignore_def: context.ignore_def,
        sets_json: &sets_json,
        battle: pool::default_battle(c.turn_meter_max),
        chance_overrides: surface()
            .battle
            .effect_chance_overrides
            .iter()
            .filter_map(|(k, v)| k.parse().ok().map(|k: i64| (k, *v)))
            .collect(),
        blessing_skill_of: pool::blessing_skill_map(
            BLESSINGS_CORPUS,
            &corpus,
            gamelink::surface::surface().battle.skill_kit.blessing_id_range,
        ),
        relic_skill_of: pool::relic_skill_map(RELICS_CORPUS),
        stone_skill_of: pool::stone_skill_map(
            RELICS_CORPUS,
            &surface().relics.live_arena_stone_group,
        ),
        relic_defs: pool::relic_defs(RELICS_CORPUS, &rules.stat_axes),
        status_folds: pool::StatusFolds::from_surface(),
    };
    // The sheet the app scores (src-tauri `scored_ctx`): the theorycraft
    // picks, then what the scored blessing and relic add to her own sheet.
    pool::apply_relic_pick(
        &mut ctx,
        &acct,
        champion_id,
        &cc.relic_defs,
        ui.relic_id,
        ui.relic_level,
    );
    let awakening = pool::awakening_defs(BLESSINGS_CORPUS, &rules.stat_axes);
    pool::apply_awakening_pick(&mut ctx, &acct, champion_id, &awakening, ui.blessing_grade);
    pool::apply_grant_stats(&cc, &acct, champion_id, &mut ctx, &ui);
    let damage = ui.damage.as_ref().and_then(|cfg| {
        match pool::compile_damage(
            cfg,
            &cc,
            &acct,
            champion_id,
            &ctx,
            ui.form,
            ui.masteries.as_deref(),
            ui.blessing_id,
            ui.relic_id,
            ui.relic_level,
            ui.stone_picks.as_deref(),
        ) {
            Ok(d) => Some(d),
            Err(e) if pool::priority_share(cfg.priority) > 0.0 => {
                panic!("damage compile failed: {}", e.key)
            }
            Err(_) => None,
        }
    });
    // Her own grants fold into eHP the way the app folds them — read in the
    // same fight (the taken multiplier, the enemy's ignore-DEF they cancel).
    let grant_taken = pool::apply_grant_ehp(&cc, &acct, champion_id, &ctx, &mut ui);
    let solver = pool::solver_settings(
        &ui,
        EhpCurve {
            max_mitigation: c.ehp_max_mitigation,
            def_exp_factor: c.ehp_def_exp_factor,
            def_exp_divisor: c.ehp_def_exp_divisor,
        },
        damage,
        &pool::StatusFolds::from_surface(),
        grant_taken,
    );
    let defs = pool::set_defs(SET_CORPUS, &rules.stat_axes);

    if let Some(path) = dump {
        let case_path = std::path::PathBuf::from(&path);
        let dir = case_path.parent().unwrap_or(std::path::Path::new(".")).to_path_buf();
        let gear_name = gear.unwrap_or_else(|| "gear.json".to_string());
        // Fixture ids, never the account's own (see `shared/anon.rs`).
        let mut ids = anon::IdMap::load(&dir);
        ids.admit_pieces(pieces.iter().chain(fixed.iter()).map(|p| p.id));
        let mut scrub = |list: &[optimizer::Piece]| -> Vec<optimizer::Piece> {
            list.iter().map(|p| optimizer::Piece { id: ids.piece(p.id), ..p.clone() }).collect()
        };
        let (pieces, fixed) = (scrub(&pieces), scrub(&fixed));
        let refs: Vec<&optimizer::Piece> = pieces.iter().chain(fixed.iter()).collect();
        let (added, versions) =
            case_io::merge_gear(&dir.join(&gear_name), &refs, serde_json::json!({}));
        let (pool_v, fixed_v) = versions.split_at(pieces.len());
        // Provenance with nothing of the account in it: no account id, no
        // live piece tally, the champion under its fixture id.
        let meta = serde_json::json!({
            "championInstanceId": ids.champion(champion_id),
            "faction": faction,
            "pool": { "total": report.total },
            "priorityOverrides": overrides
                .iter()
                .map(|&(axis, v)| format!("{}={v}", LABELS[axis]))
                .collect::<Vec<_>>(),
            "requiredSets": ui.required_sets
                .iter()
                .map(|r| serde_json::json!({ "set": r.set, "pieces": r.pieces }))
                .collect::<Vec<_>>(),
        });
        ids.save(&dir);
        let case = optimizer::Case {
            meta,
            gear: gear_name,
            pool: pieces.iter().zip(pool_v).map(|(p, &v)| case_io::piece_ref(p, v)).collect(),
            fixed: fixed.iter().zip(fixed_v).map(|(p, &v)| case_io::piece_ref(p, v)).collect(),
            sets: defs,
            ctx,
            settings: solver,
            expected: Vec::new(),
            expected_potentials: None,
            expected_ehp_potential: None,
            expected_damage_potential: None,
        };
        case_io::save_case(&case_path, &case);
        println!(
            "case written: {path} ({} pool + {} fixed piece refs, {added} pieces new in {})",
            case.pool.len(),
            case.fixed.len(),
            case.gear,
        );
        return;
    }

    println!("account {account} champion {champion_id} (faction {faction})");
    println!("pool: {} of {} owned pieces, {} fixed", report.total, report.owned, fixed.len());
    println!("base : {}", fmt_axes(&ctx.base));
    println!("other: {}", fmt_axes(&ctx.other));
    let weighted: Vec<String> = (0..STATS)
        .filter(|&s| solver.rules[s].weight > 0.0)
        .map(|s| format!("{} {:.2}", LABELS[s], solver.rules[s].weight))
        .collect();
    println!(
        "eHP {:.2} · weights {} · tie breakers {:?}",
        solver.ehp_weight,
        weighted.join(" / "),
        solver.tie_breakers
    );

    let started = Instant::now();
    let potentials =
        optimizer::stat_potentials(&pieces, &fixed, &defs, &ctx, &solver, threads, |_, _| {
            started.elapsed() < cap
        });
    println!(
        "potentials ({:.1}s): {}",
        started.elapsed().as_secs_f64(),
        fmt_axes(&potentials.stats)
    );
    if potentials.ehp != 1.0 {
        println!("  eHP potential: {:.1}", potentials.ehp);
    }
    if potentials.damage != 1.0 {
        println!("  damage potential: {:.1}", potentials.damage);
    }
    let gearless = ctx.gearless();
    for s in 0..STATS {
        if solver.rules[s].weight > 0.0 {
            let floor = gearless[s];
            println!(
                "  {}: potential {:.1}, no-gear floor {:.1} → gear headroom {:.1} ({:.1}% of potential)",
                LABELS[s],
                potentials.stats[s],
                floor,
                potentials.stats[s] - floor,
                100.0 * (potentials.stats[s] - floor) / potentials.stats[s].max(1e-9)
            );
        }
    }
    // The ceiling BUILDS themselves — what a 100%-one-stat sheet drags along
    // on every other axis. This is the frontier the mixed run trades on.
    for s in 0..STATS {
        if solver.rules[s].weight > 0.0 {
            let mut ghost = solver.clone();
            ghost.potentials = [1.0; STATS];
            ghost.tie_breakers = Vec::new();
            ghost.top_n = 1;
            for (axis, rule) in ghost.rules.iter_mut().enumerate() {
                rule.weight = if axis == s { 1.0 } else { 0.0 };
            }
            // `optimize_ghost`, not `optimize` — the app scans its ceilings
            // with the ghost entry point precisely because the mini warm start
            // inside every probe turned the scan from seconds into minutes.
            // The twin has to take the button's path here too.
            let best = optimizer::optimize_ghost(&pieces, &fixed, &defs, &ctx, &ghost, |_| {
                started.elapsed() < cap
            });
            if let Some(b) = best.builds.first() {
                println!("  {}-ceiling build: {}", LABELS[s], fmt_axes(&b.totals));
                println!("    sets {:?}", b.sets);
            }
        }
    }

    let mut solver = solver;
    potentials.apply_to(&mut solver);
    let mut last = Instant::now();
    let out = optimizer::optimize_with(&pieces, &fixed, &defs, &ctx, &solver, threads, |p| {
        if last.elapsed().as_secs() >= 5 {
            last = Instant::now();
            println!(
                "  … {:.1}% settled · {} checked · best {:.4}",
                p.covered * 100.0,
                p.checked,
                p.best
            );
        }
        started.elapsed() < cap
    });
    println!(
        "search: complete={} · {} evaluated · {} checked · {:.1}s total",
        out.complete,
        out.evaluated,
        out.checked,
        started.elapsed().as_secs_f64()
    );
    let kept: Vec<String> =
        out.reduction.iter().map(|r| format!("s{} {}→{}", r.slot, r.candidates, r.kept)).collect();
    println!("dominance: {}", kept.join(" · "));
    for (i, b) in out.builds.iter().enumerate() {
        println!("#{} score {:.4} ({:.1}%)", i + 1, b.score, b.score * 100.0);
        for s in 0..STATS {
            if solver.rules[s].weight > 0.0 {
                println!(
                    "   {}: total {:.1} = {:.2}% of potential {:.1}",
                    LABELS[s],
                    b.totals[s],
                    100.0 * b.totals[s].min(solver.rules[s].cap.unwrap_or(f64::MAX))
                        / solver.potentials[s],
                    solver.potentials[s]
                );
            }
        }
        println!("   totals: {}", fmt_axes(&b.totals));
        println!("   sets {:?} · pieces {:?}", b.sets, b.piece_ids);
    }
}

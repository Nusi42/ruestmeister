//! SSOT-derived game-truth verification (dev diagnostics).
//!
//! The check list is DERIVED from `shared/game-surface.json` itself: the
//! verifier walks the raw manifest, every top-level section MUST have a
//! handler here, and an unknown section fails as "no verifier" — so adding
//! SSOT entries without diagnostics coverage is structurally impossible to
//! forget. Within sections, string entries are verified generically (model
//! paths probed, type names probed, field maps checked against live object
//! dumps), so new keys are picked up automatically.
//!
//! Per-entry outcomes:
//! - verified: holds true/false against the running game;
//! - context-gated: `SKIPPED —` detail with guidance when the needed screen
//!   (a battle, the arena) is not up — holds stays true;
//! - informational: values unverifiable in isolation (method names, enum
//!   constants) are listed as `info:` so nothing is silently ignored.

use std::collections::hash_map::{Entry, HashMap};
use std::collections::HashSet;

use crate::dump::has_fields;
use gamelink::surface::{raw_json, surface, SpendSignal};
use gamelink::{GameLink, LinkError};
use serde::Serialize;
use serde_json::Value;

/// What kind of game detail a check pins down.
#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Subject {
    Path,
    Type,
    /// A named method on a game type (navigation entry points, dialog commands).
    Method,
    Resource,
    Battle,
    Arena,
    Bundle,
    Info,
    Coverage,
}

#[derive(Debug, Clone, Serialize)]
pub struct TruthCheck {
    pub used_for: String,
    pub target: String,
    pub subject: Subject,
    pub holds: bool,
    pub detail: String,
}

fn check(
    subject: Subject,
    used_for: impl Into<String>,
    target: impl Into<String>,
    holds: bool,
    detail: impl Into<String>,
) -> TruthCheck {
    let c = TruthCheck {
        used_for: used_for.into(),
        target: target.into(),
        subject,
        holds,
        detail: detail.into(),
    };
    if !c.holds {
        log::warn!("game-truth drift: {} ({})", c.target, c.detail);
    }
    c
}

/// Non-comment `key → string value` entries of a JSON object.
fn string_entries(val: &Value) -> Vec<(String, String)> {
    val.as_object()
        .map(|o| {
            o.iter()
                .filter(|(k, _)| !k.starts_with('_'))
                .filter_map(|(k, v)| v.as_str().map(|s| (k.clone(), s.to_owned())))
                .collect()
        })
        .unwrap_or_default()
}

/// All field-name strings of a JSON value (strings + arrays of strings),
/// skipping comment keys — the generic "what the SSOT expects on this dump".
fn field_names(val: &Value) -> Vec<String> {
    let mut out = Vec::new();
    match val {
        Value::String(s) => out.push(s.clone()),
        Value::Array(items) => {
            for item in items {
                if let Some(s) = item.as_str() {
                    out.push(s.to_owned());
                }
            }
        }
        Value::Object(o) => {
            for (k, v) in o {
                if !k.starts_with('_') {
                    out.extend(field_names(v));
                }
            }
        }
        _ => {}
    }
    out
}

/// Field names present on a bridge context dump.
fn dump_fields(dump: &Value) -> Vec<String> {
    dump.get("fields")
        .and_then(Value::as_array)
        .map(|fs| {
            fs.iter()
                .filter_map(|f| f.get("name").and_then(Value::as_str).map(str::to_owned))
                .collect()
        })
        .unwrap_or_default()
}

/// Member names of an `/appmodel-inspect` dump (static-data records).
fn inspect_members(dump: &Value) -> Vec<String> {
    dump.get("members")
        .and_then(Value::as_array)
        .map(|ms| {
            ms.iter()
                .filter_map(|m| m.get("name").and_then(Value::as_str).map(str::to_owned))
                .collect()
        })
        .unwrap_or_default()
}

/// The direct `*Field` string values of one SSOT subtree — the field names
/// the SSOT claims exist on ONE record type. Nested objects describe OTHER
/// record types and are deliberately not descended into.
fn direct_field_names(val: &Value) -> Vec<String> {
    val.as_object()
        .map(|o| {
            o.iter()
                .filter(|(k, _)| !k.starts_with('_') && k.ends_with("Field"))
                .filter_map(|(_, v)| v.as_str().map(str::to_owned))
                .collect()
        })
        .unwrap_or_default()
}

/// One aggregate check: every `expected` name exists in `have`.
fn fields_check(
    subject: Subject,
    used_for: &str,
    target: &str,
    expected: &[String],
    have: &[String],
) -> TruthCheck {
    let missing: Vec<&String> = expected.iter().filter(|e| !have.contains(e)).collect();
    if missing.is_empty() {
        check(subject, used_for, target, true, format!("{} fields present", expected.len()))
    } else {
        check(
            subject,
            used_for,
            target,
            false,
            format!(
                "missing: {}",
                missing.iter().map(|s| s.as_str()).collect::<Vec<_>>().join(", ")
            ),
        )
    }
}

/// Verifies the whole SSOT against the running game. See module docs.
pub async fn verify(link: &GameLink) -> Result<Vec<TruthCheck>, LinkError> {
    let raw: Value = serde_json::from_str(raw_json())
        .expect("shared/game-surface.json parses (compile-time embedded)");
    let sections = raw.as_object().expect("SSOT root is an object");
    let mut out: Vec<TruthCheck> = Vec::new();
    // The live ResourceTypeId member names, probed once for every section
    // that names a resource (groups and references alike).
    let resource_ids: HashSet<String> = link
        .probe_type(&surface().resource_ids.enum_type)
        .await?
        .values
        .into_iter()
        .map(|v| v.name)
        .collect();

    for (section, val) in sections {
        if section.starts_with('_') {
            continue;
        }
        match section.as_str() {
            "paths" => verify_paths(link, val, &mut out).await?,
            "commands" => verify_types(link, val, "game command", &mut out).await,
            "resources" => verify_resources(link, &mut out).await?,
            "resourceGroups" => verify_resource_groups(val, &resource_ids, &mut out),
            "resourceIds" => verify_resource_ids(link, &mut out).await?,
            "fillingResources" | "railResources" | "stepResources" => {
                verify_resource_refs(section, val, &raw, &resource_ids, &mut out)
            }
            "shards" => verify_shards(link, &mut out).await?,
            "artifacts" => verify_artifacts(link, val, &mut out).await,
            "ui" => verify_ui(link, val, &mut out).await,
            "staticData" => verify_static_data(link, val, &mut out).await?,
            "bootstrap" => verify_types(link, val, "walker bootstrap type", &mut out).await,
            "sell" => verify_sell(link, val, &mut out).await,
            "equip" => verify_equip(link, val, &mut out).await,
            "navigation" => verify_navigation(link, val, &mut out).await,
            "icons" => verify_icons(link, val, &mut out).await,
            "battle" => verify_battle(link, val, &mut out).await,
            "arena" => verify_arena(link, &mut out).await,
            "dungeon" => verify_dungeon(link, &mut out).await,
            "statOracle" => verify_stat_oracle(link, val, &mut out).await?,
            "sellScreen" => verify_screen_paths(link, val, &surface().checkroom.dialog, "sellScreen", "open a champion's gear panel and press Sell", &mut out).await,
            "checkroom" => verify_checkroom(link, val, &mut out).await,
            "upgrade" => verify_upgrade(link, val, &mut out).await,
            "heroesSelection" => verify_heroes_selection(link, val, &mut out).await,
            "clanBoss" => verify_clan_boss(link, val, &mut out).await,
            "doomTower" => verify_doom_tower(link, val, &mut out).await,
            "keyLegs" => verify_key_legs(link, val, &mut out).await?,
            "liveArena" => verify_live_arena(link, &mut out).await,
            "price" => verify_price(link, &mut out).await,
            "effectExamples" => verify_effect_examples(link, val, &mut out).await,
            "altarOfSouls" | "energy" | "leveling" | "relics" | "stageDrops" | "summons" => {
                verify_mixed_section(link, section, val, &mut out).await?
            }
            "areas" | "stageTuning" => out.push(check(
                Subject::Info,
                format!("{section} tables"),
                section.clone(),
                true,
                "info: display labels / static-data tuning read by the corpus dumps — refreshed by npm run game:refresh, not probeable in isolation",
            )),
            "launcher" => out.push(check(
                Subject::Info,
                "launcher arguments",
                section.clone(),
                true,
                "info: Plarium Play's command line, nothing the running game knows — proven by every cold start",
            )),
            "quests" | "inbox" => out.push(check(
                Subject::Info,
                format!("{section} constants"),
                section.clone(),
                true,
                "info: enum values/ranges consumed by the daily tasks — verified by task behavior",
            )),
            other => out.push(check(
                Subject::Coverage,
                "SSOT diagnostics coverage",
                other,
                false,
                "SSOT section has NO verifier — add one to autopilot::truth::verify",
            )),
        }
    }
    Ok(out)
}

/// The out-of-battle stat oracle (BACKLOG A10): the game's own per-source
/// calculators. Every piece it needs is checkable WITHOUT invoking anything —
/// the host types exist, each configured method is really declared on its type,
/// the league enum is an enum, and the model paths resolve. That matters more
/// here than elsewhere: these calls are how the optimizer reaches 0.0-error
/// stats, and a renamed calculator would otherwise surface as silently wrong
/// numbers rather than an error.
async fn verify_stat_oracle(
    link: &GameLink,
    val: &Value,
    out: &mut Vec<TruthCheck>,
) -> Result<(), LinkError> {
    let obj = match val.as_object() {
        Some(o) => o,
        None => return Ok(()),
    };
    let text = |key: &str| obj.get(key).and_then(Value::as_str).unwrap_or_default().to_owned();

    // Which configured methods must exist on which configured type.
    let extensions = text("extensionsType");
    let mut wanted: Vec<(String, Vec<String>)> = Vec::new();
    let mut on_extensions: Vec<String> =
        ["statBonusesMethod", "statBonusesMethodUnrounded", "baseStatsMethod"]
            .iter()
            .map(|k| text(k))
            .filter(|m| !m.is_empty())
            .collect();
    if let Some(per_source) = obj.get("perSource") {
        on_extensions.extend(string_entries(per_source).into_iter().map(|(_, m)| m));
    }
    wanted.push((extensions.clone(), on_extensions));
    wanted.push((text("artifactExtensionsType"), vec![text("heroArtifactsMethod")]));
    wanted.push((text("artifactSetupType"), vec![text("artifactSetupFactory")]));
    // FromVillageData is knowingly broken (see the SSOT comment) but must still
    // EXIST; BuildCapitolBonus is the route we actually call.
    wanted.push((
        text("buildingSetupType"),
        vec![
            text("buildingSetupFactory"),
            text("buildingCapitolFactory"),
            text("buildingObservatoryFactory"),
        ],
    ));
    wanted.push((text("academySetupType"), vec![text("academySetupFactory")]));

    for (type_name, methods) in wanted {
        if type_name.is_empty() {
            continue;
        }
        match link.probe_type(&type_name).await {
            Ok(p) if p.exists => {
                let have: Vec<String> = p.methods.iter().map(|m| m.name.clone()).collect();
                let missing: Vec<&String> =
                    methods.iter().filter(|m| !m.is_empty() && !have.contains(m)).collect();
                let holds = missing.is_empty();
                out.push(check(
                    Subject::Path,
                    "statOracle calculators",
                    &type_name,
                    holds,
                    if holds {
                        format!("{} method(s) present", methods.len())
                    } else {
                        format!(
                            "missing: {}",
                            missing.iter().map(|s| s.as_str()).collect::<Vec<_>>().join(", ")
                        )
                    },
                ));
            }
            Ok(_) => out.push(check(
                Subject::Path,
                "statOracle calculators",
                &type_name,
                false,
                "type no longer exists",
            )),
            Err(e) => out.push(check(
                Subject::Path,
                "statOracle calculators",
                &type_name,
                false,
                e.to_string(),
            )),
        }
    }

    // Enum-typed arguments are checked as enums, so a type swap can't turn our
    // int into a silently different meaning.
    for (label, key) in [
        ("statOracle league enum", "arenaLeagueEnumType"),
        ("statOracle element enum", "elementEnumType"),
    ] {
        let name = text(key);
        if name.is_empty() {
            continue;
        }
        let (holds, detail) = match link.probe_type(&name).await {
            Ok(p) if p.exists && p.is_enum => (true, format!("enum, {} members", p.values.len())),
            Ok(p) if p.exists => (false, "exists but is NOT an enum".to_owned()),
            Ok(_) => (false, "type no longer exists".to_owned()),
            Err(e) => (false, e.to_string()),
        };
        out.push(check(Subject::Path, label, name, holds, detail));
    }

    if let Some(paths) = obj.get("paths") {
        verify_paths(link, paths, out).await?;
    }
    Ok(())
}

/// Every entry of `paths` is a model property chain — probed in one batch.
/// New paths are covered automatically. Keys ending in `Field` are NOT
/// chains from the session root but field names applied to records found
/// via a sibling path (the hero-mastery fields) — probing those as root
/// paths produced permanent false drift, so they report as info instead.
async fn verify_paths(
    link: &GameLink,
    val: &Value,
    out: &mut Vec<TruthCheck>,
) -> Result<(), LinkError> {
    let (fields, entries): (Vec<(String, String)>, Vec<(String, String)>) =
        string_entries(val).into_iter().partition(|(k, _)| k.ends_with("Field"));
    // A `*Command` entry names a command TYPE (heroLockCommand), not a chain.
    let (commands, entries): (Vec<(String, String)>, Vec<(String, String)>) =
        entries.into_iter().partition(|(k, _)| k.ends_with("Command"));
    for (key, name) in commands {
        out.push(type_check(link, format!("paths.{key}"), &name).await);
    }
    for (key, name) in fields {
        out.push(check(
            Subject::Info,
            format!("paths.{key}"),
            name,
            true,
            "info: field name on a record reached via a sibling path — verified by its reader (champion sync)",
        ));
    }
    let joined = entries.iter().map(|(_, v)| v.as_str()).collect::<Vec<_>>().join(",");
    let resolved = link.probe_many(&joined).await?;
    for (key, path) in entries {
        let (holds, detail) = path_verdict(resolved.get(&path), |p| {
            p.value
                .as_ref()
                .map(|v| format!("{} = {v}", p.type_name.as_deref().unwrap_or("?")))
                .unwrap_or_else(|| "resolved".into())
        });
        out.push(check(Subject::Path, format!("paths.{key}"), path, holds, detail));
    }
    Ok(())
}

/// The verdict on one chain of a `probe_many` answer: `resolved` words a hit,
/// a miss carries the bridge's reason.
fn path_verdict(
    p: Option<&gamelink::Probe>,
    resolved: impl FnOnce(&gamelink::Probe) -> String,
) -> (bool, String) {
    match p {
        Some(p) if p.resolved => (true, resolved(p)),
        Some(p) => (false, p.reason.clone().unwrap_or_else(|| "unresolved".into())),
        None => (false, "no answer from bridge".into()),
    }
}

/// One type-existence check.
async fn type_check(link: &GameLink, used_for: String, name: &str) -> TruthCheck {
    type_row(&link.probe_type(name).await, used_for, name)
}

/// The row a type's probe makes, for a caller that reads the probe further.
fn type_row(
    probe: &gamelink::LinkResult<gamelink::TypeProbe>,
    used_for: impl Into<String>,
    name: &str,
) -> TruthCheck {
    let (holds, detail) = match probe {
        Ok(p) if p.exists => (true, "type present".to_owned()),
        Ok(_) => (false, "type no longer exists".to_owned()),
        Err(e) => (false, e.to_string()),
    };
    check(Subject::Type, used_for, name, holds, detail)
}

/// Every string of a section, at its dotted key (`rankUp.command`), comment
/// keys skipped. Arrays of strings count; numbers and nested numbers do not.
fn leaf_strings(prefix: &str, val: &Value, out: &mut Vec<(String, String)>) {
    match val {
        Value::String(s) => out.push((prefix.to_owned(), s.clone())),
        Value::Array(items) => {
            for (i, item) in items.iter().enumerate() {
                leaf_strings(&format!("{prefix}[{i}]"), item, out);
            }
        }
        Value::Object(o) => {
            for (k, v) in o {
                if !k.starts_with('_') {
                    let key = if prefix.is_empty() { k.clone() } else { format!("{prefix}.{k}") };
                    leaf_strings(&key, v, out);
                }
            }
        }
        _ => {}
    }
}

/// The string at a dotted key of a section (`events.listPath`), if any.
fn leaves_lookup(val: &Value, dotted: &str) -> Option<String> {
    dotted.split('.').try_fold(val, |v, k| v.get(k))?.as_str().map(str::to_owned)
}

/// A section that mixes game types, rooted model chains and member names
/// (relics, leveling, summons, …). What can be checked with no screen up is:
/// every TYPE it names exists, and every ROOTED chain (`*Path`, dotted, no
/// `/`) resolves — `StaticData.` on the app root, the rest on the session.
/// Member, method and screen-context names hang off objects only a flow
/// reaches; they are listed as info, verified by the flow that reads them.
async fn verify_mixed_section(
    link: &GameLink,
    section: &str,
    val: &Value,
    out: &mut Vec<TruthCheck>,
) -> Result<(), LinkError> {
    let mut leaves = Vec::new();
    leaf_strings("", val, &mut leaves);
    // A chain beside a `listPath` hangs off that list's records (an event's
    // `questPath`): it is probed under the list's first record…
    let list_of = |key: &str| -> Option<String> {
        let parent = key.rsplit_once('.').map_or("", |(p, _)| p);
        let list_key =
            if parent.is_empty() { "listPath".to_owned() } else { format!("{parent}.listPath") };
        if key == list_key {
            return None;
        }
        leaves_lookup(val, &list_key)
    };
    let is_type = |v: &str| {
        surface().bootstrap.type_namespaces.iter().any(|root| v.starts_with(root.as_str()))
    };
    let is_chain = |k: &str, v: &str| {
        k.ends_with("Path") && v.contains('.') && !v.contains('/') && !v.starts_with('_')
    };
    let mut app = Vec::new();
    let mut session = Vec::new();
    let mut names = Vec::new();
    for (key, v) in leaves {
        if is_type(&v) {
            out.push(type_check(link, format!("{section}.{key}"), &v).await);
        } else if is_chain(&key, &v) {
            // …unless it starts at the list's own root (`GlobalEvents.DataJson`).
            let root = |p: &str| p.split('.').next().unwrap_or_default().to_owned();
            let v = match list_of(&key) {
                Some(list) if root(&list) != root(&v) => format!("{list}.#0.{v}"),
                _ => v,
            };
            if v.starts_with("StaticData.") {
                app.push((key, v))
            } else {
                session.push((key, v))
            }
        } else {
            names.push(key);
        }
    }
    for (chains, on_app) in [(app, true), (session, false)] {
        if chains.is_empty() {
            continue;
        }
        let joined = chains.iter().map(|(_, v)| v.as_str()).collect::<Vec<_>>().join(",");
        let resolved = if on_app {
            link.probe_many_app(&joined).await?
        } else {
            link.probe_many(&joined).await?
        };
        for (key, path) in chains {
            let (holds, detail) = path_verdict(resolved.get(&path), |_| "resolved".to_owned());
            out.push(check(Subject::Path, format!("{section}.{key}"), path, holds, detail));
        }
    }
    if !names.is_empty() {
        out.push(check(
            Subject::Info,
            format!("{section} member names"),
            format!("{} names", names.len()),
            true,
            "info: fields, methods and screen paths on objects a flow walks to — verified by that flow",
        ));
    }
    Ok(())
}

/// Every string entry names a game type — existence is probed. Constructor
/// shapes are noted informationally (argument shapes are not checkable).
async fn verify_types(link: &GameLink, val: &Value, used_for: &str, out: &mut Vec<TruthCheck>) {
    for (key, type_name) in string_entries(val) {
        let (holds, detail) = match link.probe_type(&type_name).await {
            Ok(p) if p.exists => (
                true,
                if p.zero_arg_ctor {
                    "type present, zero-arg constructible"
                } else {
                    "type present"
                }
                .to_owned(),
            ),
            Ok(_) => (false, "type no longer exists".to_owned()),
            Err(e) => (false, e.to_string()),
        };
        out.push(check(Subject::Type, format!("{used_for} ({key})"), type_name, holds, detail));
    }
}

/// Resource names from the typed SSOT list vs the live `/resources` map.
async fn verify_resources(link: &GameLink, out: &mut Vec<TruthCheck>) -> Result<(), LinkError> {
    let map = link.resources().await?;
    for tracked in &surface().resources {
        let (holds, detail) = match map.get(tracked.name.as_str()) {
            Some(v) => (true, format!("= {v}")),
            None => (false, "name absent from /resources".into()),
        };
        out.push(check(
            Subject::Resource,
            tracked.used_for.clone(),
            tracked.name.clone(),
            holds,
            detail,
        ));
    }
    // The change probe's spend proxies read their resource by model chain
    // (`paths.resourcesRoot` + the name), not off `/resources`: probe that.
    let spend: Vec<(SpendSignal, String)> =
        SpendSignal::ALL.into_iter().map(|signal| (signal, surface().spend_path(signal))).collect();
    let joined = spend.iter().map(|(_, p)| p.as_str()).collect::<Vec<_>>().join(",");
    let resolved = link.probe_many(&joined).await?;
    for (signal, path) in spend {
        // Types only, never values: these are the account's own numbers.
        let (holds, detail) = path_verdict(resolved.get(&path), |p| {
            p.type_name.clone().unwrap_or_else(|| "resolved".into())
        });
        out.push(check(Subject::Path, format!("spend signal ({signal:?})"), path, holds, detail));
    }
    Ok(())
}

/// `*Path` entries are property chains (probed); plain field names are
/// consumed by the bridge endpoints and noted informationally.
async fn verify_static_data(
    link: &GameLink,
    val: &Value,
    out: &mut Vec<TruthCheck>,
) -> Result<(), LinkError> {
    let entries = string_entries(val);
    let paths: Vec<(String, String)> =
        entries.iter().filter(|(k, _)| k.ends_with("Path")).cloned().collect();
    if !paths.is_empty() {
        // Static data hangs off the AppModel singleton, NOT the session
        // wrapper (a game update removed UserWrapper.StaticData) — so
        // these chains are probed with the app root.
        let joined = paths.iter().map(|(_, v)| v.as_str()).collect::<Vec<_>>().join(",");
        let resolved = link.probe_many_app(&joined).await?;
        for (key, path) in paths {
            let (holds, detail) = path_verdict(resolved.get(&path), |_| "resolved".to_owned());
            out.push(check(Subject::Path, format!("staticData.{key}"), path, holds, detail));
        }
    }
    let other: Vec<String> =
        entries.into_iter().filter(|(k, _)| !k.ends_with("Path")).map(|(k, _)| k).collect();
    if !other.is_empty() {
        out.push(check(
            Subject::Info,
            "staticData field names + localization",
            other.join(", "),
            true,
            "info: consumed by the plugin's /skill-names, /effect-names and localizer — verified by those endpoints returning data",
        ));
    }

    // Object-valued subsections need explicit coverage here — an unhandled one
    // fails, so new SSOT structure can't silently skip diagnostics.
    for (key, sub) in val.as_object().into_iter().flatten() {
        if key.starts_with('_') || !sub.is_object() {
            continue;
        }
        match key.as_str() {
            "localization" => out.push(check(
                Subject::Info,
                "staticData.localization",
                "localizer surface",
                true,
                "info: verified by /skill-names and /localize-debug resolving names",
            )),
            "fixedPoint" => out.push(check(
                Subject::Info,
                "staticData.fixedPoint",
                "Q32.32 fixed-point spec",
                true,
                "info: verified by /skill-types book values decoding to the known +5% steps (combat corpus test)",
            )),
            "skillType" => verify_skill_type_fields(link, sub, out).await,
            "heroType" => out.push(check(
                Subject::Info,
                "staticData.heroType",
                "hero record fields (affinity corpus)",
                true,
                "info: verified by scripts/dump-heroes.mjs producing non-empty hero-affinities.json (re-run after game updates)",
            )),
            // Record-field subsections: the SSOT names fields on ONE static
            // record type reachable as `<listPath>.#0` — checked against the
            // live record's member dump. Same probe the original captures
            // used, so it is a proven-safe read path.
            "artifactSet" => {
                verify_static_record(link, val, "artifactSetInfosPath", key, sub, out).await
            }
            "blessing" => verify_static_record(link, val, "blessingsPath", key, sub, out).await,
            "relicStone" => {
                verify_static_record(link, val, "relicStonesPath", key, sub, out).await
            }
            "mastery" => verify_static_record(link, val, "masteryTypesPath", key, sub, out).await,
            // These two mix LEVELS in one flat object: some `*Field` names sit
            // on the data singleton (the rules tables), others on a record it
            // holds. So a name counts as present if EITHER level declares it —
            // asserting one level reports drift that is not there.
            "relic" => verify_two_level_record(link, val, sub, "relicsPath", key, out).await,
            "doubleAscend" => verify_two_level_record(link, val, sub, "", key, out).await,
            // Champion tags: an enum plus the game's own name helper. Both are
            // types, so this needs no screen and no record.
            "heroMarker" => verify_hero_marker(link, sub, out).await,
            other => out.push(check(
                Subject::Coverage,
                format!("staticData.{other}"),
                other,
                false,
                "no verifier for this staticData subsection — add one in truth.rs (verify_static_data)",
            )),
        }
    }
    Ok(())
}

/// Probes `/skill-types` and checks that the SSOT's `staticData.skillType`
/// field names (used by scripts/dump-skills.mjs to distill the corpus) are
/// present on live records. Fails with guidance when the bridge predates the
/// endpoint (plugin rebuild + game restart needed).
async fn verify_skill_type_fields(link: &GameLink, val: &Value, out: &mut Vec<TruthCheck>) {
    let resp = match link.skill_types(&[("from", "0"), ("count", "40")]).await {
        Ok(v) => v,
        Err(e) => {
            out.push(check(
                Subject::Path,
                "skill static data (/skill-types)",
                "staticData.skillType",
                false,
                format!("endpoint unavailable ({e}) — old plugin? rebuild + restart the game"),
            ));
            return;
        }
    };
    let items: Vec<&Value> =
        resp.get("items").and_then(Value::as_array).map(|a| a.iter().collect()).unwrap_or_default();
    if items.is_empty() {
        out.push(check(
            Subject::Path,
            "skill static data (/skill-types)",
            "staticData.skillType",
            false,
            resp.get("error")
                .and_then(Value::as_str)
                .unwrap_or("endpoint returned no records — old plugin? rebuild + restart the game")
                .to_string(),
        ));
        return;
    }

    let str_at = |k: &str| val.get(k).and_then(Value::as_str).map(str::to_owned);
    let record_keys: Vec<String> =
        items.iter().filter_map(|i| i.as_object()).flat_map(|o| o.keys().cloned()).collect();
    // Skill-record fields the distiller reads (schema keys of the SSOT subtree).
    let expected: Vec<String> =
        ["groupField", "cooldownField", "maxLevelField", "effectsField", "levelBonusesField"]
            .iter()
            .filter_map(|k| str_at(k))
            .collect();
    out.push(fields_check(
        Subject::Path,
        "skill static-data record fields (corpus distiller)",
        "staticData.skillType",
        &expected,
        &record_keys,
    ));

    // Effect-record fields, from the first record that carries effects. Chance
    // is a Nullable that only serializes when set, so it stays out of the check.
    if let Some(effect) = items.iter().find_map(|i| {
        str_at("effectsField")
            .and_then(|f| i.get(&f).cloned())
            .and_then(|e| e.as_array().and_then(|a| a.first().cloned()))
            .filter(Value::is_object)
    }) {
        let effect_keys: Vec<String> =
            effect.as_object().map(|o| o.keys().cloned().collect()).unwrap_or_default();
        let expected: Vec<String> = val
            .get("effect")
            .and_then(Value::as_object)
            .map(|o| {
                o.iter()
                    .filter(|(k, _)| !k.starts_with('_') && k.as_str() != "chanceField")
                    .filter_map(|(_, v)| v.as_str().map(str::to_owned))
                    .collect()
            })
            .unwrap_or_default();
        out.push(fields_check(
            Subject::Path,
            "skill effect-record fields (multiplier formulas)",
            "staticData.skillType.effect",
            &expected,
            &effect_keys,
        ));
    } else {
        out.push(check(
            Subject::Path,
            "skill effect-record fields (multiplier formulas)",
            "staticData.skillType.effect",
            false,
            "no record with effects in the probe window",
        ));
    }
}

/// One static-data record type: dump `<listPath>.#0` via `/appmodel-inspect`
/// and require every direct `*Field` name of the SSOT subtree on it. Nested
/// objects (statBonus, skillBonus, subSet) describe OTHER record types whose
/// instances are often null on record #0 — they stay informational, verified
/// by their distillers.
async fn verify_static_record(
    link: &GameLink,
    static_data: &Value,
    path_key: &str,
    name: &str,
    sub: &Value,
    out: &mut Vec<TruthCheck>,
) {
    let Some(list_path) = static_data.get(path_key).and_then(Value::as_str) else {
        return;
    };
    let record_path = format!("{list_path}.#0");
    let used_for = format!("staticData.{name} record fields");
    match link.appmodel_inspect(&record_path).await {
        Ok(d) if d.get("members").is_some() => {
            out.push(fields_check(
                Subject::Path,
                &used_for,
                &record_path,
                &direct_field_names(sub),
                &inspect_members(&d),
            ));
        }
        Ok(d) => out.push(check(
            Subject::Path,
            &used_for,
            &record_path,
            false,
            d.get("error")
                .and_then(Value::as_str)
                .unwrap_or("record #0 did not resolve")
                .to_string(),
        )),
        Err(e) => out.push(check(Subject::Path, &used_for, &record_path, false, e.to_string())),
    }
    let nested: Vec<String> = sub
        .as_object()
        .into_iter()
        .flatten()
        .filter(|(k, v)| !k.starts_with('_') && v.is_object())
        .map(|(k, _)| k.clone())
        .collect();
    if !nested.is_empty() {
        out.push(check(
            Subject::Info,
            format!("staticData.{name} nested records"),
            nested.join(", "),
            true,
            "info: fields of nested record types (often null on record #0) — verified by their distillers/readers",
        ));
    }
}

/// The `artifacts` section: the enum types with their SSOT name↔value
/// tables, the storage-resolver chain types, and the avatar context the
/// artifact-art read drives. The stat/slot tables are empirically validated
/// (vault-wide distribution checks recorded in the SSOT comments) and stay
/// informational.
async fn verify_artifacts(link: &GameLink, val: &Value, out: &mut Vec<TruthCheck>) {
    for (enum_key, map_key) in [("rarityEnumType", "rarities"), ("factionEnumType", "factions")] {
        let Some(type_name) = val.get(enum_key).and_then(Value::as_str) else { continue };
        let probe = link.probe_type(type_name).await;
        let (holds, detail) = match &probe {
            Ok(p) if p.exists && p.is_enum => {
                // Every SSOT `"<value>": "<Name>"` entry must match the live
                // enum — a moved member would silently re-label gear.
                let mut wrong: Vec<String> = Vec::new();
                for (num, name) in val
                    .get(map_key)
                    .and_then(Value::as_object)
                    .into_iter()
                    .flatten()
                    .filter(|(k, _)| !k.starts_with('_'))
                {
                    let claimed: Option<i64> = num.parse().ok();
                    let name = name.as_str().unwrap_or_default();
                    match (p.enum_value(name), claimed) {
                        (Some(live), Some(c)) if live == c => {}
                        (Some(live), Some(c)) => {
                            wrong.push(format!("{name} live {live} vs SSOT {c}"))
                        }
                        (None, _) => wrong.push(format!("{name} not a member")),
                        (_, None) => wrong.push(format!("{num} not numeric")),
                    }
                }
                if wrong.is_empty() {
                    (true, format!("enum, all {map_key} entries match"))
                } else {
                    (false, wrong.join("; "))
                }
            }
            Ok(p) if p.exists => (false, "exists but is NOT an enum".to_owned()),
            Ok(_) => (false, "type no longer exists".to_owned()),
            Err(e) => (false, e.to_string()),
        };
        out.push(check(
            Subject::Type,
            format!("artifacts.{enum_key}+{map_key}"),
            type_name,
            holds,
            detail,
        ));
    }

    if let Some(storage) = val.get("storage") {
        for key in ["resolverType", "adapterType"] {
            let Some(type_name) = storage.get(key).and_then(Value::as_str) else { continue };
            out.push(type_check(link, format!("artifacts.storage.{key}"), type_name).await);
        }
    }

    if let Some(avatar) = val.get("avatar") {
        if let Some(type_name) = avatar.get("contextType").and_then(Value::as_str) {
            let set_method = avatar.get("setMethod").and_then(Value::as_str).unwrap_or_default();
            let (holds, detail) = match link.probe_type(type_name).await {
                Ok(p) if p.exists => match (p.zero_arg_ctor, p.has_method(set_method)) {
                    (true, true) => (true, format!("constructible, {set_method}() present")),
                    (false, _) => (false, "no zero-arg constructor".to_owned()),
                    (_, false) => (false, format!("no {set_method} method")),
                },
                Ok(_) => (false, "type no longer exists".to_owned()),
                Err(e) => (false, e.to_string()),
            };
            out.push(check(
                Subject::Type,
                "artifacts.avatar (artifact-art read)",
                type_name,
                holds,
                detail,
            ));
        }
    }

    out.push(check(
        Subject::Info,
        "artifacts constant tables",
        "slots · mainStats · statKinds · accessorySlots · slotUnlockAscension · factionNameKeys · storage fields",
        true,
        "info: verified empirically against the vault (SSOT comments) and by the artifact reader — review after gear patches",
    ));
}

/// `fillingResources`, `railResources`, `stepResources`: every resource
/// reference (`_resourceRefComment`) must land on ResourceTypeId members the
/// live game has — a group index past its members, a dead `ref` path, a prefix
/// that matches nothing, or an id the game dropped all read as an empty figure
/// on screen, never as an error.
fn verify_resource_refs(
    section: &str,
    val: &Value,
    raw: &Value,
    ids: &HashSet<String>,
    out: &mut Vec<TruthCheck>,
) {
    let members = |g: &str| -> Vec<String> {
        raw["resourceGroups"]
            .as_array()
            .into_iter()
            .flatten()
            .find(|e| e["id"] == g)
            .map(|e| field_names(&e["members"]))
            .unwrap_or_default()
    };
    let at_path = |p: &str| -> Option<String> {
        p.split('.').try_fold(raw, |v, k| v.get(k)).and_then(Value::as_str).map(str::to_owned)
    };
    // (label, entry) for each reference the section holds; a row with
    // `items` (the rail's) holds several.
    let mut refs: Vec<(String, &Value)> = Vec::new();
    let entries: Vec<(String, &Value)> = match val {
        Value::Array(a) => a.iter().enumerate().map(|(i, e)| (i.to_string(), e)).collect(),
        Value::Object(o) => o.iter().map(|(k, e)| (k.clone(), e)).collect(),
        _ => Vec::new(),
    };
    for (label, e) in entries {
        match e["items"].as_array() {
            Some(items) => {
                let row = e["id"].as_str().unwrap_or(&label);
                refs.extend(items.iter().enumerate().map(|(i, x)| (format!("{row}[{i}]"), x)));
            }
            None => refs.push((label, e)),
        }
    }
    for (label, e) in refs {
        let (holds, detail) = if let Some(g) = e["group"].as_str() {
            let m = members(g);
            let n = e["at"]
                .as_u64()
                .map(|n| n as usize + 1)
                .or(e["first"].as_u64().map(|n| n as usize));
            match n {
                Some(n) if n <= m.len() => {
                    let missing: Vec<&String> =
                        m[..n].iter().filter(|x| !ids.contains(x.as_str())).collect();
                    let names = if e["at"].is_u64() { m[n - 1].clone() } else { m[..n].join(", ") };
                    if missing.is_empty() {
                        (true, names)
                    } else {
                        (false, format!("not a game id: {missing:?}"))
                    }
                }
                _ => (false, format!("group '{g}' has no member there ({} member(s))", m.len())),
            }
        } else if let Some(p) = e["ref"].as_str() {
            match at_path(p) {
                Some(id) if ids.contains(id.as_str()) => (true, id),
                Some(id) => (false, format!("{p} = {id}, not a game id")),
                None => (false, format!("{p} names no string")),
            }
        } else if let Some(p) = e["prefixRef"].as_str() {
            match at_path(p) {
                Some(pre) => {
                    let hits = ids.iter().filter(|k| k.starts_with(&pre)).count();
                    (hits > 0, format!("{pre}* matches {hits} id(s)"))
                }
                None => (false, format!("{p} names no string")),
            }
        } else if let Some(id) = e["id"].as_str() {
            let holds = ids.contains(id);
            (holds, if holds { id.to_owned() } else { format!("{id} is not a game id") })
        } else {
            (false, format!("unknown reference shape: {e}"))
        };
        out.push(check(
            Subject::Resource,
            format!("{section} resource"),
            format!("{section}[{label}]"),
            holds,
            detail,
        ));
    }
}

/// The Home board's resource source: the id enum is an enum, the helper
/// declares the icon and name lookups the corpus dump calls, and the raw
/// dictionary resolves to entries. A rename anywhere here would leave the
/// board empty or its pictures stale without any call failing.
async fn verify_resource_ids(link: &GameLink, out: &mut Vec<TruthCheck>) -> Result<(), LinkError> {
    let r = &surface().resource_ids;
    let e = link.probe_type(&r.enum_type).await?;
    out.push(check(
        Subject::Type,
        "resource ids (the Home board's keys)",
        r.enum_type.clone(),
        e.exists && e.is_enum,
        format!("{} member(s)", e.values.len()),
    ));
    let h = link.probe_type(&r.helper_type).await?;
    for m in [&r.icon_method, &r.name_method] {
        out.push(check(
            Subject::Method,
            "a resource's own picture / name",
            format!("{}.{m}", r.helper_type),
            h.has_method(m),
            if h.has_method(m) { "declared" } else { "not declared" },
        ));
    }
    let raw_values = surface().raw_values_path();
    let entries = link.inspect_entries(&raw_values).await?;
    out.push(check(
        Subject::Path,
        "the account's resources by id",
        raw_values,
        !entries.is_empty(),
        format!("{} entr(ies)", entries.len()),
    ));
    Ok(())
}

/// Summoning shards: the kind enum is an enum, and the held list reads with
/// the kind and count fields the Home board takes from it.
async fn verify_shards(link: &GameLink, out: &mut Vec<TruthCheck>) -> Result<(), LinkError> {
    let s = &surface().shards;
    let e = link.probe_type(&s.enum_type).await?;
    out.push(check(
        Subject::Type,
        "shard kinds (the Home board's shard tiles)",
        s.enum_type.clone(),
        e.exists && e.is_enum,
        format!("{} member(s)", e.values.len()),
    ));
    let items = link.inspect_items(&s.list_path).await?;
    let readable =
        items.iter().all(|i| i.contains_key(&s.type_field) && i.contains_key(&s.count_field));
    out.push(check(
        Subject::Path,
        "the account's shards",
        s.list_path.clone(),
        readable,
        format!("{} kind(s) held", items.len()),
    ));
    let e = link.probe_type(&s.item_enum_type).await?;
    for id in &s.summon_items {
        let known = e.values.iter().any(|v| &v.name == id);
        out.push(check(
            Subject::Type,
            "a summon currency held as an item (Prism Crystals)",
            format!("{}.{id}", s.item_enum_type),
            known,
            if known { "an item id" } else { "no such item id" },
        ));
    }
    Ok(())
}

/// Resource-group membership vs the game's resource id ENUM: every exact
/// member must be an id; every prefix must match at least one. Checked
/// against the enum rather than the account's own counters, because an
/// account holds only what it has touched — a missing name here means the
/// enum member rotted, not that the account has none.
fn verify_resource_groups(val: &Value, ids: &HashSet<String>, out: &mut Vec<TruthCheck>) {
    for group in val.as_array().into_iter().flatten() {
        let name = group.get("id").and_then(Value::as_str).unwrap_or("?");
        let members: Vec<String> = field_names(group.get("members").unwrap_or(&Value::Null));
        let missing: Vec<&str> =
            members.iter().filter(|m| !ids.contains(m.as_str())).map(String::as_str).collect();
        let mut dead_prefixes: Vec<String> = Vec::new();
        let mut prefix_hits = 0usize;
        for p in field_names(group.get("prefixes").unwrap_or(&Value::Null)) {
            let hits = ids.iter().filter(|k| k.starts_with(&p)).count();
            prefix_hits += hits;
            if hits == 0 {
                dead_prefixes.push(p);
            }
        }
        let holds = missing.is_empty() && dead_prefixes.is_empty();
        let detail = if holds {
            format!("{} member(s), {} prefix match(es)", members.len(), prefix_hits)
        } else {
            let mut parts = Vec::new();
            if !missing.is_empty() {
                parts.push(format!("missing: {}", missing.join(", ")));
            }
            if !dead_prefixes.is_empty() {
                parts.push(format!("prefix matches nothing: {}", dead_prefixes.join(", ")));
            }
            parts.join("; ")
        };
        out.push(check(
            Subject::Resource,
            format!("resource group '{name}'"),
            format!("resourceGroups[{name}]"),
            holds,
            detail,
        ));
    }
}

/// The `ui` section: every dialog container the view layer iterates must
/// exist in the scene (`/view-containers`); a renamed canvas path makes a
/// whole dialog family invisible while every call still reports ok — the
/// exact failure mode that once hid blocking message boxes.
async fn verify_ui(link: &GameLink, val: &Value, out: &mut Vec<TruthCheck>) {
    match link.view_containers().await {
        Ok(d) if d.get("containers").is_some() => {
            for c in d.get("containers").and_then(Value::as_array).into_iter().flatten() {
                let path = c.get("path").and_then(Value::as_str).unwrap_or("?");
                let found = c.get("found").and_then(Value::as_bool).unwrap_or(false);
                out.push(check(
                    Subject::Path,
                    "ui.dialogContainers",
                    path,
                    found,
                    if found {
                        "scene object present".to_owned()
                    } else {
                        "NOT found (inactive or renamed — check on a normal screen before declaring rot)"
                            .to_owned()
                    },
                ));
            }
        }
        Ok(_) | Err(_) => out.push(check(
            Subject::Path,
            "ui.dialogContainers",
            "/view-containers",
            false,
            "endpoint unavailable — old plugin? rebuild + restart the game (npm run bridge:inject)",
        )),
    }
    let _ = val;
    out.push(check(
        Subject::Info,
        "ui command plumbing",
        "dialogViewPrefix · commandsField · dialogCloseCommand · messageBox",
        true,
        "info: verified by every context-call flow (delegates dict + Close) — see ui._commandsComment",
    ));
}

async fn verify_sell(link: &GameLink, val: &Value, out: &mut Vec<TruthCheck>) {
    for (key, v) in string_entries(val) {
        match key.as_str() {
            "command" | "dto" => {
                out.push(type_check(link, format!("sell.{key}"), &v).await);
            }
            _ => out.push(check(
                Subject::Info,
                format!("sell.{key}"),
                v,
                true,
                "info: DTO field name — verified by the sell flow itself",
            )),
        }
    }
}

/// The equip surface: the three command types and their request DTOs must
/// exist, and each DTO must still carry the properties the equipper sets —
/// a renamed field is exactly the drift that would otherwise surface as a
/// half-applied build on a live account.
async fn verify_equip(link: &GameLink, val: &Value, out: &mut Vec<TruthCheck>) {
    let str_at = |key: &str| val.get(key).and_then(Value::as_str).unwrap_or_default().to_owned();

    // Each command must exist AND still take the int arity the equipper
    // constructs it with — a changed arity is the drift that would otherwise
    // surface as a half-applied build on a live account.
    for (key, arity) in [("activateCommand", 2usize), ("swapCommand", 4), ("deactivateCommand", 2)]
    {
        let name = str_at(key);
        if name.is_empty() {
            continue;
        }
        let (holds, detail) = match link.probe_type(&name).await {
            Ok(p) if !p.exists => (false, "type no longer exists".to_owned()),
            Ok(p) => {
                let ok = p
                    .ctors
                    .iter()
                    .any(|c| c.params.len() == arity && c.params.iter().all(|t| t == "Int32"));
                (
                    ok,
                    if ok {
                        format!("{arity}-int constructor present")
                    } else {
                        format!("no {arity}-int constructor — the command's argument shape changed")
                    },
                )
            }
            Err(e) => (false, e.to_string()),
        };
        out.push(check(Subject::Type, format!("equip.{key}"), name, holds, detail));
    }

    for key in ["capacity", "accessoryCapacity"] {
        if let Some(v) = val.get(key) {
            out.push(check(
                Subject::Info,
                format!("equip.{key}"),
                v.to_string(),
                true,
                "info: vault ceiling / transient peak — account setting, not readable from the game",
            ));
        }
    }
}

/// Champion tags: the enum, and the game's own name helper. `nameMethod` is a
/// METHOD on the extensions type, not a type of its own — probing it as one is
/// how this first read as drift when it was not.
async fn verify_hero_marker(link: &GameLink, sub: &Value, out: &mut Vec<TruthCheck>) {
    for key in ["enumType", "extensionsType"] {
        let Some(name) = sub.get(key).and_then(Value::as_str) else { continue };
        let probe = link.probe_type(name).await;
        out.push(type_row(&probe, format!("staticData.heroMarker.{key}"), name));

        // The helper must still declare the method the tag names are read through.
        if key == "extensionsType" {
            let Some(method) = sub.get("nameMethod").and_then(Value::as_str) else { continue };
            let (holds, detail) = match &probe {
                Ok(p) if p.exists => {
                    let found = p.methods.iter().any(|m| m.name == method);
                    (
                        found,
                        if found {
                            "method declared".to_owned()
                        } else {
                            "no such method on the extensions type".to_owned()
                        },
                    )
                }
                _ => (false, "extensions type did not resolve".to_owned()),
            };
            out.push(check(
                Subject::Method,
                "staticData.heroMarker.nameMethod",
                method,
                holds,
                detail,
            ));
        }
    }
}

/// A section whose `*Field` names span two levels: the static-data singleton
/// at its own `dataPath`, and (when `list_key` names one) a record in a list
/// beside it. A name is present if either level declares it — see the callers.
async fn verify_two_level_record(
    link: &GameLink,
    static_data: &Value,
    sub: &Value,
    list_key: &str,
    name: &str,
    out: &mut Vec<TruthCheck>,
) {
    let mut have: Vec<String> = Vec::new();
    let mut looked_at: Vec<String> = Vec::new();

    if let Some(path) = sub.get("dataPath").and_then(Value::as_str) {
        if let Ok(d) = link.appmodel_inspect(path).await {
            have.extend(inspect_members(&d));
            looked_at.push(path.to_owned());
        }
    }
    if let Some(list_path) = static_data.get(list_key).and_then(Value::as_str) {
        let record = format!("{list_path}.#0");
        if let Ok(d) = link.appmodel_inspect(&record).await {
            have.extend(inspect_members(&d));
            looked_at.push(record);
        }
    }
    let used_for = format!("staticData.{name} record fields");
    if looked_at.is_empty() {
        out.push(check(Subject::Path, &used_for, name, false, "no level resolved"));
        return;
    }
    // Names the SSOT declares for rows INSIDE a collection on this record (a
    // Dictionary's values) cannot be reached by a member dump of the holder.
    // They are read — and so verified — by the corpus dumpers every refresh.
    let (reachable, in_rows): (Vec<String>, Vec<String>) = direct_field_names(sub)
        .into_iter()
        .partition(|f| have.contains(f) || !ROW_LEVEL.contains(&f.as_str()));
    out.push(fields_check(Subject::Path, &used_for, &looked_at.join(" + "), &reachable, &have));
    if !in_rows.is_empty() {
        out.push(check(
            Subject::Info,
            format!("{used_for} (row level)"),
            in_rows.join(", "),
            true,
            "info: fields of rows inside a collection on this record — verified by scripts/dump-meta.mjs each npm run game:refresh",
        ));
    }
}

/// Field names the SSOT declares for rows nested inside a collection, which a
/// member dump of the holding record cannot see. See `verify_two_level_record`.
const ROW_LEVEL: &[&str] = &["Grade", "StatBonusByKindId"];

/// Screen-gated context paths: an SSOT section whose every string is a path
/// under one dialog. When the dialog is up each path is read and must exist;
/// when it is not, the whole section reports SKIPPED with the way to open it —
/// the same shape as the dungeon and arena checks.
///
/// This is the class of drift a type probe CANNOT see: these are private
/// fields on view contexts, and a renamed one reads back null rather than
/// erroring, so the flow silently does nothing.
async fn verify_screen_paths(
    link: &GameLink,
    val: &Value,
    dialog: &str,
    name: &str,
    how_to_open: &str,
    out: &mut Vec<TruthCheck>,
) {
    // Paths only: methods and enum constants are names a dump cannot confirm.
    let mut paths: Vec<String> = collect_paths(val);
    paths.sort();
    paths.dedup();
    verify_dialog_paths(link, dialog, name, how_to_open, &paths, false, out).await;
}

/// The `paths` of `dialog`, read while it is up; SKIPPED with `how_to_open`
/// while it is not. `all_rooted`: every path hangs off the dialog itself, so
/// one that does not resolve from its root is drift rather than a path
/// relative to a walked-to owner.
async fn verify_dialog_paths(
    link: &GameLink,
    dialog: &str,
    name: &str,
    how_to_open: &str,
    paths: &[String],
    all_rooted: bool,
    out: &mut Vec<TruthCheck>,
) {
    let open = link.open_dialogs().await.unwrap_or_default();
    if !open.iter().any(|d| d == dialog) {
        out.push(check(
            Subject::Info,
            format!("{name} context paths"),
            dialog,
            true,
            format!("SKIPPED — {how_to_open}, then re-run to verify the {name} surface"),
        ));
        return;
    }
    let (mut missing, mut relative) = dialog_path_misses(link, dialog, paths).await;
    if all_rooted {
        missing.append(&mut relative);
    }
    out.push(check(
        Subject::Path,
        format!("{name} context paths"),
        format!("{} dialog-rooted paths under {dialog}", paths.len() - relative.len()),
        missing.is_empty(),
        if missing.is_empty() {
            format!("{} paths resolve", paths.len() - relative.len())
        } else {
            format!("unresolved: {}", missing.join(", "))
        },
    ));
    if !relative.is_empty() {
        out.push(check(
            Subject::Info,
            format!("{name} relative paths"),
            relative.join(", "),
            true,
            "info: paths relative to a walked-to owner (a cell, a group) — verified by the flow that reaches it: cargo run -p autopilot --example gear_rehearsal",
        ));
    }
}

/// The `paths` of an open `dialog` that do not resolve: `(missing, relative)`.
///
/// Not every SSOT path hangs off the dialog. Some are RELATIVE — a field on
/// a rack cell, on a group inside a list — and are reached only once their
/// owner has been walked to. Resolving those from the dialog root reports a
/// correct SSOT as drift, so they are checked by the flow that walks there
/// (the rehearsal example) rather than guessed at here.
async fn dialog_path_misses(
    link: &GameLink,
    dialog: &str,
    paths: &[String],
) -> (Vec<String>, Vec<String>) {
    let mut missing = Vec::new();
    let mut relative = Vec::new();
    // One dump per parent: paths share them (`_phase/…`, `_enemyInfo/…`).
    let mut dumps: HashMap<Option<&str>, Option<Vec<String>>> = HashMap::new();
    for path in paths {
        let (parent, leaf) = match path.rsplit_once('/') {
            Some((p, l)) => (Some(p), l),
            None => (None, path.as_str()),
        };
        // A parent that does not itself resolve means this path is relative to
        // something else — distinct from a leaf missing on a parent that does.
        // A BARE leaf is the same case: its "parent" is the dialog root, which
        // always resolves, so absence there means it belongs to a walked-to
        // owner rather than to the dialog.
        if let Entry::Vacant(slot) = dumps.entry(parent) {
            let dump = link.context_inspect_quiet(dialog, parent).await.ok();
            slot.insert(dump.filter(has_fields).map(|d| dump_fields(&d)));
        }
        match &dumps[&parent] {
            Some(fields) => {
                if !fields.iter().any(|f| f == leaf) {
                    if parent.is_some() {
                        missing.push(path.clone());
                    } else {
                        relative.push(path.clone());
                    }
                }
            }
            None => relative.push(path.clone()),
        }
    }
    (missing, relative)
}

/// Every `*Path`/`*path` string in a section, flattened.
fn collect_paths(val: &Value) -> Vec<String> {
    let mut out = Vec::new();
    if let Some(obj) = val.as_object() {
        for (k, v) in obj {
            if k.starts_with('_') {
                continue;
            }
            match v {
                Value::String(s) if k.ends_with("Path") || k.ends_with("path") => {
                    out.push(s.clone())
                }
                Value::Object(_) => out.extend(collect_paths(v)),
                _ => {}
            }
        }
    }
    out
}

/// The gear-UPGRADE commands. Type-checkable without any screen, and worth
/// checking hard: the app dispatches `instantCommand` with a level limit, and
/// a renamed DTO field would spend silver against a default.
async fn verify_upgrade(link: &GameLink, val: &Value, out: &mut Vec<TruthCheck>) {
    // Only the TYPE-valued keys are probed as types; the rest of this section
    // is DTO field names, checked against the DTO's own members below.
    for (key, name) in string_entries(val) {
        if !(key.ends_with("Command") || key == "dto" || key == "locationEnum") {
            continue;
        }
        out.push(type_check(link, format!("upgrade.{key}"), &name).await);
    }
    let Some(dto) = val.get("dto").and_then(Value::as_str) else {
        return;
    };
    let expected: Vec<String> = ["dtoArtifactField", "dtoLocationField", "dtoLevelLimitField"]
        .iter()
        .filter_map(|k| val.get(*k).and_then(Value::as_str).map(str::to_owned))
        .collect();
    match link.probe_type(dto).await {
        Ok(p) if p.exists => {
            let have: Vec<String> = p.props.iter().map(|m| m.name.clone()).collect();
            out.push(fields_check(Subject::Type, "upgrade DTO fields", dto, &expected, &have));
        }
        Ok(_) => out.push(check(
            Subject::Type,
            "upgrade DTO fields",
            dto,
            false,
            "DTO type no longer exists",
        )),
        Err(e) => out.push(check(Subject::Type, "upgrade DTO fields", dto, false, e.to_string())),
    }
    out.push(check(
        Subject::Info,
        "upgrade.locationInventory / locationInbox",
        "ArtifactLocation enum values",
        true,
        "info: enum constants — the locationEnum itself is probed above",
    ));
}

/// The fitting room. Gated on the champion overlay; the two commands are
/// types and are checked regardless of what screen is up.
async fn verify_checkroom(link: &GameLink, val: &Value, out: &mut Vec<TruthCheck>) {
    for key in ["activeCommand", "artifactCommand"] {
        let Some(name) = val.get(key).and_then(Value::as_str) else {
            continue;
        };
        out.push(type_check(link, format!("checkroom.{key}"), name).await);
    }
    let dialog = val.get("dialog").and_then(Value::as_str).unwrap_or_default().to_owned();
    verify_screen_paths(link, val, &dialog, "checkroom", "open a champion", out).await;
}

/// Every fight mode's champion picker. The dialogs share one shape, so
/// whichever one is open is the one verified.
async fn verify_heroes_selection(link: &GameLink, val: &Value, out: &mut Vec<TruthCheck>) {
    let open = link.open_dialogs().await.unwrap_or_default();
    let dialogs = val.get("dialogs").map(string_entries).unwrap_or_default();
    match dialogs.iter().find(|(_, d)| open.iter().any(|o| o == d)) {
        Some((mode, dialog)) => {
            verify_screen_paths(link, val, dialog, "heroesSelection", "", out).await;
            out.push(check(
                Subject::Info,
                "heroesSelection mode",
                format!("{mode} ({dialog})"),
                true,
                "info: the picker that was open — the other modes share this shape",
            ));
        }
        None => out.push(check(
            Subject::Info,
            "heroesSelection pickers",
            format!("{} mode dialogs", dialogs.len()),
            true,
            "SKIPPED — open any fight's champion selection and re-run",
        )),
    }
    out.push(check(
        Subject::Info,
        "heroesSelection.startBattleWith / selectedHeroIds",
        "picker methods",
        true,
        "info: method names — exercised by the dungeon driver end to end",
    ));
}

/// The three clan-boss modes. Each boss's difficulty enum is its OWN type and
/// they disagree (see the SSOT's `_difficultyComment`) — a fight is started BY
/// VALUE, so a renumbered enum is a live-fire hazard, which is why the enums
/// are probed rather than trusted.
async fn verify_clan_boss(link: &GameLink, val: &Value, out: &mut Vec<TruthCheck>) {
    let bosses = val.get("bosses").and_then(Value::as_array).map(Vec::as_slice).unwrap_or(&[]);
    for boss in bosses {
        let Some(name) = boss.get("key").and_then(Value::as_str) else {
            continue;
        };
        let Some(enum_type) = boss.get("difficultyEnum").and_then(Value::as_str) else {
            continue;
        };
        let (holds, detail) = match link.probe_type(enum_type).await {
            Ok(p) if p.exists => (true, "difficulty enum present".to_owned()),
            Ok(_) => (false, "enum no longer exists".to_owned()),
            Err(e) => (false, e.to_string()),
        };
        out.push(check(
            Subject::Type,
            format!("clanBoss.{name} difficulty enum"),
            enum_type,
            holds,
            detail,
        ));
    }
    out.push(check(
        Subject::Info,
        "clanBoss transitions",
        "bosses[].transition",
        true,
        "info: navigation keys — verified by the navigation section's transition checks",
    ));
}
/// The Doom Tower map. The difficulty enum is checkable anywhere; the map's
/// own difficulty field only while the map is up. The slot fields hang off
/// scene objects, not the HUD's context — `scripts/doom-tower.mjs --list`
/// walks every slot and is their check.
async fn verify_doom_tower(link: &GameLink, val: &Value, out: &mut Vec<TruthCheck>) {
    let str_of = |k: &str| val.get(k).and_then(Value::as_str).unwrap_or_default();
    let enum_type = str_of("difficultyEnum");
    let (holds, detail) = match link.probe_type(enum_type).await {
        Ok(p) if p.exists && p.is_enum => (true, "enum present".to_owned()),
        Ok(p) if p.exists => (false, "type is no longer an enum".to_owned()),
        Ok(_) => (false, "type no longer exists".to_owned()),
        Err(e) => (false, e.to_string()),
    };
    out.push(check(Subject::Type, "doomTower.difficultyEnum", enum_type, holds, detail));

    let hud = str_of("hud");
    let field = str_of("selectedDifficulty");
    let open = link.open_dialogs().await.unwrap_or_default();
    if !open.iter().any(|d| d == hud) {
        out.push(check(
            Subject::Info,
            "doomTower map fields",
            hud,
            true,
            "SKIPPED — open the Doom Tower map, then re-run to verify the doomTower surface",
        ));
    } else {
        let (holds, detail) = match link.context_inspect_quiet(hud, None).await {
            Ok(d) if dump_fields(&d).iter().any(|f| f == field) => {
                (true, "field present".to_owned())
            }
            Ok(_) => (false, format!("no field {field} on the map")),
            Err(e) => (false, e.to_string()),
        };
        out.push(check(
            Subject::Path,
            "doomTower.selectedDifficulty",
            format!("{hud}/{field}"),
            holds,
            detail,
        ));
    }
    out.push(check(
        Subject::Info,
        "doomTower slots",
        "mapSlots / bossSlots / secretSlots and their fields",
        true,
        "info: scene objects walked slot by slot — verified by node scripts/doom-tower.mjs --list",
    ));
}

/// One model chain a key leg reads with no screen open: the check's label,
/// the chain probed, and every `keyLegs` key (dotted, under `keyLegs`) it is
/// built from — so the keys it does NOT use can be named (`key_leg_chains`).
type LegChain = (String, String, Vec<String>);

/// Every model chain the key legs read with no screen open, built from the
/// same typed surface the legs read. A chain lists the `keyLegs` keys it
/// joins; `verify_key_legs` reports every other key as info, so a key the
/// list leaves out is named, never dropped.
fn key_leg_chains() -> Vec<LegChain> {
    let s = surface();
    let (k, res) = (&s.key_legs, s.paths.resources_root.as_str());
    let (cb, fw, dt, cc, gf, it, bg) = (
        &k.clan_boss,
        &k.faction_wars,
        &k.doom_tower,
        &k.cursed_city,
        &k.grim_forest,
        &k.iron_twins,
        &k.background,
    );
    let on = |a: &str, b: &str| format!("{a}.{b}");
    // A chain is named by the key it reads, and is built from that key plus
    // the record keys `via` it hangs under.
    let chain = |label: &str, path: String, via: &[&str]| -> LegChain {
        let keys = via.iter().chain([&label]).map(|k| (*k).to_owned()).collect();
        (label.to_owned(), path, keys)
    };
    let mut chains: Vec<LegChain> = vec![
        chain("clanBoss.keys", on(res, &cb.keys), &[]),
        chain("clanBoss.maxKeys", on(&cb.settings, &cb.max_keys), &["clanBoss.settings"]),
        chain(
            "clanBoss.freeKeyHours",
            on(&cb.settings, &cb.free_key_hours),
            &["clanBoss.settings"],
        ),
        chain(
            "clanBoss.refreshHourUtc",
            on(&cb.settings, &cb.refresh_hour_utc),
            &["clanBoss.settings"],
        ),
        chain("clanBoss.ticks", on(&cb.start_time, &cb.ticks), &["clanBoss.startTime"]),
        chain("clanBoss.bosses", cb.bosses.clone(), &[]),
        chain("clanBoss.userId", cb.user_id.clone(), &[]),
        chain(
            "clanBoss.quickMaxField",
            on(&cb.quick_max, &cb.quick_max_field),
            &["clanBoss.quickMax"],
        ),
        chain("clanBoss.rewardRanges", cb.reward_ranges.clone(), &[]),
        chain("clanBoss.pending", cb.pending.clone(), &[]),
        // Not a keyLegs key (SSOT `clanBoss`), probed here with the legs.
        ("clanBoss.hydraUsedHeroes".into(), s.clan_boss.hydra_used_heroes.clone(), vec![]),
        chain("factionWars.stageResults", fw.stage_results.clone(), &[]),
        chain("factionWars.maxSeen", on(&fw.wrapper, &fw.max_seen), &["factionWars.wrapper"]),
        chain("doomTower.goldKeys", on(res, &dt.gold_keys), &[]),
        chain("doomTower.silverKeys", on(res, &dt.silver_keys), &[]),
        chain("doomTower.difficulties", dt.difficulties.clone(), &[]),
        chain("doomTower.region", on(&dt.wrapper, &dt.region), &["doomTower.wrapper"]),
        chain(
            "doomTower.leftSeconds",
            format!("{}.{}.{}", dt.wrapper, dt.left, dt.left_seconds),
            &["doomTower.wrapper", "doomTower.left"],
        ),
        chain("cursedCity.keys", on(res, &cc.keys), &[]),
        chain("cursedCity.stages", cc.stages.clone(), &[]),
        chain("grimForest.energy", on(res, &gf.energy), &[]),
        chain("grimForest.account.data", gf.account.data.clone(), &[]),
        chain("grimForest.goblins.tiers", gf.goblins.tiers.clone(), &[]),
        chain("grimForest.goals.states", gf.goals.states.clone(), &[]),
        chain("ironTwins.keys", on(res, &it.keys), &[]),
        chain("ironTwins.maxKeys", on(&it.settings, &it.max_keys), &["ironTwins.settings"]),
        chain("background.state", bg.state.clone(), &[]),
        chain("tagTeamKey.definitions", k.tag_team_key.definitions.clone(), &[]),
    ];
    for (kind, per) in [("redraws", &gf.account.redraws), ("charms", &gf.account.charms)] {
        let mut per: Vec<_> = per.iter().collect();
        per.sort();
        chains.extend(
            per.into_iter()
                .map(|(d, f)| chain(&format!("grimForest.account.{kind}.{d}"), on(res, f), &[])),
        );
    }
    chains
}

/// Every leaf key of an SSOT subtree, dotted from its root — a map's own
/// keys (`difficultyOf.Hard`) included, annotations skipped.
fn leaf_keys(val: &Value, prefix: &str, out: &mut Vec<String>) {
    match val.as_object() {
        Some(o) => {
            for (k, v) in o.iter().filter(|(k, _)| !k.starts_with('_')) {
                let key = if prefix.is_empty() { k.clone() } else { format!("{prefix}.{k}") };
                leaf_keys(v, &key, out);
            }
        }
        None => out.push(prefix.to_owned()),
    }
}

/// The `keyLegs` keys no chain of [`key_leg_chains`] is built from, by leg
/// (`clanBoss` → `["id", "attacks", …]`).
fn key_legs_left_out(section: &Value, chains: &[LegChain]) -> Vec<(String, Vec<String>)> {
    let used: HashSet<&str> =
        chains.iter().flat_map(|(_, _, keys)| keys).map(String::as_str).collect();
    let mut legs = Vec::new();
    for (leg, val) in section.as_object().into_iter().flatten() {
        if leg.starts_with('_') {
            continue;
        }
        let mut keys = Vec::new();
        leaf_keys(val, leg, &mut keys);
        let left: Vec<String> = keys
            .into_iter()
            .filter(|k| !used.contains(k.as_str()))
            // A leg that is a bare value is its own one key: named as is.
            .map(|k| k.strip_prefix(&format!("{leg}.")).map_or(k.clone(), str::to_owned))
            .collect();
        if !left.is_empty() {
            legs.push((leg.clone(), left));
        }
    }
    legs
}

/// The routine's key legs: every model chain they read with no screen open
/// ([`key_leg_chains`]), probed from the user wrapper, and the ones it does
/// not hold (`StaticData.…`, `_userWrapper.…`) from the AppModel. Every
/// other `keyLegs` key — a field under a probed record, a map, overlay or
/// scene-object field that needs its screen up, a method, an enum or a
/// constant — is named in one info line per leg: the legs that read them
/// are their check.
async fn verify_key_legs(
    link: &GameLink,
    section: &Value,
    out: &mut Vec<TruthCheck>,
) -> Result<(), LinkError> {
    let chains = key_leg_chains();
    let joined = chains.iter().map(|(_, p, _)| p.as_str()).collect::<Vec<_>>().join(",");
    let user = link.probe_many(&joined).await?;
    let unresolved: Vec<&str> = chains
        .iter()
        .filter(|(_, p, _)| !user.get(p).is_some_and(|r| r.resolved))
        .map(|(_, p, _)| p.as_str())
        .collect();
    let app = if unresolved.is_empty() {
        Default::default()
    } else {
        link.probe_many_app(&unresolved.join(",")).await?
    };
    for (key, path, _) in &chains {
        // Types only, never values: these are the account's own numbers.
        let (holds, detail) = match (user.get(path), app.get(path)) {
            (Some(p), _) if p.resolved => {
                (true, format!("{} (user)", p.type_name.as_deref().unwrap_or("?")))
            }
            (_, Some(p)) if p.resolved => {
                (true, format!("{} (app)", p.type_name.as_deref().unwrap_or("?")))
            }
            (u, a) => (
                false,
                a.or(u)
                    .and_then(|p| p.reason.clone())
                    .unwrap_or_else(|| "no answer from bridge".into()),
            ),
        };
        out.push(check(Subject::Path, format!("keyLegs.{key}"), path.clone(), holds, detail));
    }
    for (leg, left) in key_legs_left_out(section, &chains) {
        out.push(check(
            Subject::Info,
            format!("keyLegs.{leg} (not probed)"),
            left.join(", "),
            true,
            "info: not a chain from the session root — a field under a probed record, a screen, overlay or scene-object field, a method, an enum or a constant; verified by the leg that reads it",
        ));
    }
    Ok(())
}

/// Live Arena: the token resource anywhere; the main dialog's and the draft
/// dialog's own paths while that dialog is up (the draft only during a match).
/// The quest, reward and slot fields under them are relative to a walked-to
/// item, and are the runner's check.
async fn verify_live_arena(link: &GameLink, out: &mut Vec<TruthCheck>) {
    let l = &surface().live_arena;
    // Off `/resources`, the map the Live Arena runner reads it from.
    let (holds, detail) = match link.resources().await {
        Ok(m) if m.contains_key(&l.tokens) => (true, "resource present".to_owned()),
        Ok(_) => (false, "name absent from /resources".to_owned()),
        Err(e) => (false, e.to_string()),
    };
    out.push(check(Subject::Resource, "liveArena.tokens", &l.tokens, holds, detail));

    let main: Vec<String> = [
        &l.battle_tab,
        &l.schedule_active,
        &l.schedule_timer,
        &l.daily_quest,
        &l.regular_quest,
        &l.daily_wins,
        &l.season_chest,
    ]
    .into_iter()
    .chain(&l.milestones)
    .cloned()
    .collect();
    let draft: Vec<String> = [
        &l.enemy_points,
        &l.player_points,
        &l.player_season_points,
        &l.enemy_season_points,
        &l.league,
        &l.enemy_name,
        &l.enemy_level,
        &l.enemy_clan,
        &l.enemy_first_places,
        &l.enemy_first_places_season,
        &l.leader_slot,
        &l.phase_path,
        &l.phase,
        &l.is_player_turn,
        &l.can_confirm,
        &l.our_squad,
        &l.their_squad,
    ]
    .into_iter()
    .cloned()
    .collect();
    // Every path listed here hangs off the dialog itself.
    verify_dialog_paths(link, &l.dialog, "liveArena.dialog", "open Live Arena", &main, true, out)
        .await;
    verify_dialog_paths(
        link,
        &l.draft_dialog,
        "liveArena.draftDialog",
        "be in a Live Arena draft",
        &draft,
        true,
        out,
    )
    .await;
    out.push(check(
        Subject::Info,
        "liveArena methods and relative fields",
        "find / confirm / claims / slots / finish overlay",
        true,
        "info: method names and fields of walked-to items — verified by the Live Arena runner",
    ));
}

/// A stage's price chain (`price` section): the stage record carries the
/// win-only flag and a start condition, which carries the three prices, each
/// a Resources whose dictionary holds the count that marks a price unread.
/// The stage is the first rung of the first dungeon region the corpus ladders
/// — any stage has the same record type.
async fn verify_price(link: &GameLink, out: &mut Vec<TruthCheck>) {
    use gamelink::place::{complete_place, FightPlace};
    let p = &surface().price;
    let mut regions: Vec<&String> = surface().navigation.dungeon_regions.keys().collect();
    regions.sort();
    let stage_id = regions.into_iter().find_map(|region| {
        complete_place(FightPlace::Dungeon {
            region: region.clone(),
            difficulty: String::new(),
            stage: 1,
            stage_id: None,
        })
        .stage_id()
    });
    let Some(id) = stage_id else {
        out.push(check(
            Subject::Path,
            "price chain",
            &p.stage_path,
            false,
            "the corpus names no dungeon stage",
        ));
        return;
    };
    let stage = format!("{}.{id}", p.stage_path);
    // (path, the member names it must carry)
    let condition = |f: &str| f.split_once('.').map_or(f, |(head, _)| head).to_owned();
    let leaf = |f: &str| f.rsplit_once('.').map_or(f, |(_, tail)| tail).to_owned();
    let start = format!("{stage}.{}", p.start_price);
    let levels: Vec<(String, Vec<String>)> = vec![
        (stage.clone(), vec![p.only_on_win.clone(), condition(&p.start_price)]),
        (
            format!("{stage}.{}", condition(&p.start_price)),
            [&p.start_price, &p.first_win_price, &p.finish_price].iter().map(|f| leaf(f)).collect(),
        ),
        (start.clone(), vec![p.raw_values.clone()]),
        (format!("{start}.{}", p.raw_values), vec![p.raw_count.clone()]),
    ];
    for (path, expected) in levels {
        let target = path.clone();
        match link.appmodel_inspect(&path).await {
            Ok(d) if d.get("members").is_some() => {
                out.push(fields_check(
                    Subject::Path,
                    "price chain",
                    &target,
                    &expected,
                    &inspect_members(&d),
                ));
            }
            Ok(d) => out.push(check(
                Subject::Path,
                "price chain",
                &target,
                false,
                d.get("error").and_then(Value::as_str).unwrap_or("did not resolve").to_string(),
            )),
            Err(e) => out.push(check(Subject::Path, "price chain", &target, false, e.to_string())),
        }
    }
}

/// The grants the optimizer's help uses as worked examples: each id must
/// still name a live mastery or blessing, or the help shows a blank row.
async fn verify_effect_examples(link: &GameLink, val: &Value, out: &mut Vec<TruthCheck>) {
    for (group, list_key) in
        [("masteries", "staticData.masteryTypesPath"), ("blessings", "staticData.blessingsPath")]
    {
        let ids: Vec<String> = val
            .get(group)
            .and_then(Value::as_object)
            .into_iter()
            .flatten()
            .filter_map(|(_, v)| v.as_i64().map(|i| i.to_string()))
            .collect();
        let used_for = format!("effectExamples.{group}");
        match link.fetch_raw("/static-names", &[("key", list_key), ("fields", "Id")]).await {
            Ok(live) => {
                let have: Vec<String> =
                    live.as_object().into_iter().flatten().map(|(k, _)| k.clone()).collect();
                out.push(fields_check(Subject::Path, &used_for, list_key, &ids, &have));
            }
            Err(e) => out.push(check(Subject::Path, &used_for, list_key, false, e.to_string())),
        }
    }
}

async fn verify_navigation(link: &GameLink, val: &Value, out: &mut Vec<TruthCheck>) {
    verify_transition_classes(link, val.get("transitions"), out).await;

    let Some(type_name) = val.get("transitionType").and_then(Value::as_str) else {
        return;
    };
    verify_legacy_transition(link, val, type_name, out).await;
}

/// The per-destination transition classes (the primary navigation surface):
/// each must exist, be zero-arg constructible, and declare the action method —
/// exactly the three things `/call-new` relies on. A renamed class would
/// otherwise fail only at the moment a user asks to go somewhere.
async fn verify_transition_classes(
    link: &GameLink,
    val: Option<&Value>,
    out: &mut Vec<TruthCheck>,
) {
    let Some(val) = val else { return };
    let ns = val.get("namespace").and_then(Value::as_str).unwrap_or_default();
    let action = val.get("actionMethod").and_then(Value::as_str).unwrap_or_default();
    if ns.is_empty() || action.is_empty() {
        return;
    }
    for (key, class) in string_entries(val.get("targets").unwrap_or(&Value::Null)) {
        let full = format!("{ns}.{class}");
        let (holds, detail) = match link.probe_type(&full).await {
            Ok(p) if p.exists => {
                let has_action = p.methods.iter().any(|m| m.name == action);
                match (p.zero_arg_ctor, has_action) {
                    (true, true) => (true, format!("constructible, {action}() present")),
                    (false, true) => (false, "no zero-arg constructor".to_owned()),
                    (_, false) => (false, format!("no {action} method")),
                }
            }
            Ok(_) => (false, "type no longer exists".to_owned()),
            Err(e) => (false, e.to_string()),
        };
        out.push(check(
            Subject::Type,
            format!("navigation.transitions.{key}"),
            full,
            holds,
            detail,
        ));
    }
}

async fn verify_legacy_transition(
    link: &GameLink,
    val: &Value,
    type_name: &str,
    out: &mut Vec<TruthCheck>,
) {
    let probe = link.probe_type(type_name).await;
    out.push(type_row(&probe, "navigation.transitionType", type_name));

    // Each target is a static method NAME on that type — checkable against the
    // probe's member list, which is how a silently-removed screen entry point
    // is caught (five of them had rotted away). `dungeonMethod`
    // is the same kind of claim; region ids stay invocation-only.
    let Ok(probe) = probe else { return };
    if !probe.exists {
        return;
    }
    let mut named: Vec<(String, String)> =
        string_entries(val.get("targets").unwrap_or(&Value::Null));
    if let Some(m) = val.get("dungeonMethod").and_then(Value::as_str) {
        named.push(("dungeonMethod".to_owned(), m.to_owned()));
    }
    for (key, method) in named {
        let holds = probe.has_method(&method);
        out.push(check(
            Subject::Method,
            format!("navigation.{key}"),
            &method,
            holds,
            if holds {
                format!("static method present on {type_name}")
            } else {
                format!("NOT on {type_name} — the game moved or renamed this entry point")
            },
        ));
    }
    out.push(check(
        Subject::Info,
        "navigation.dungeonRegions",
        "region ids",
        true,
        "info: enum ids — verifiable only by invocation",
    ));

    // The generic Transitions.Perform(Destination) entry point, plus every
    // SSOT destination checked against the live enum's OWN members (name AND
    // value) — how the re-pointed screens (the ones whose Open* methods
    // rotted, A13) are kept honest without invoking them.
    let Some(gt) = val.get("genericTransition") else { return };
    if let (Some(gt_type), Some(gt_method)) =
        (gt.get("type").and_then(Value::as_str), gt.get("method").and_then(Value::as_str))
    {
        let (holds, detail) = match link.probe_type(gt_type).await {
            Ok(p) if p.exists && p.has_method(gt_method) => {
                (true, format!("{gt_method} present on {gt_type}"))
            }
            Ok(p) if p.exists => (false, format!("{gt_method} NOT on {gt_type}")),
            Ok(_) => (false, "type no longer exists".to_owned()),
            Err(e) => (false, e.to_string()),
        };
        out.push(check(
            Subject::Method,
            "navigation.genericTransition",
            format!("{gt_type}.{gt_method}"),
            holds,
            detail,
        ));
    }
    // The static member the live Transitions instance is fetched from.
    if let (Some(host_type), Some(static_path)) =
        (gt.get("hostType").and_then(Value::as_str), gt.get("staticPath").and_then(Value::as_str))
    {
        let (holds, detail) = match link.probe_type(host_type).await {
            Ok(p) if p.exists && p.props.iter().any(|m| m.name == static_path) => {
                (true, format!("static {static_path} present on {host_type}"))
            }
            Ok(p) if p.exists => (false, format!("{static_path} NOT on {host_type}")),
            Ok(_) => (false, "host type no longer exists".to_owned()),
            Err(e) => (false, e.to_string()),
        };
        out.push(check(
            Subject::Path,
            "navigation.genericTransition.staticPath",
            format!("{host_type}.{static_path}"),
            holds,
            detail,
        ));
    }
    let Some(dest_type) = gt.get("destinationType").and_then(Value::as_str) else { return };
    let destinations = val.get("destinations").and_then(Value::as_object);
    let probe = link.probe_type(dest_type).await;
    let (holds, detail) = match &probe {
        Ok(p) if p.exists && p.is_enum => (true, format!("enum, {} members", p.values.len())),
        Ok(p) if p.exists => (false, "exists but is not an enum".to_owned()),
        Ok(_) => (false, "type no longer exists".to_owned()),
        Err(e) => (false, e.to_string()),
    };
    out.push(check(
        Subject::Type,
        "navigation.genericTransition.destinationType",
        dest_type,
        holds,
        detail,
    ));
    let (Ok(probe), Some(destinations)) = (probe, destinations) else { return };
    if !probe.is_enum {
        return;
    }
    for (key, dest) in destinations {
        if key.starts_with('_') {
            continue; // SSOT comment key
        }
        let name = dest.get("name").and_then(Value::as_str).unwrap_or_default();
        let value = dest.get("value").and_then(Value::as_i64);
        let (holds, detail) = match (probe.enum_value(name), value) {
            (Some(live), Some(claimed)) if live == claimed => {
                (true, format!("{name} = {live} on the live enum"))
            }
            (Some(live), Some(claimed)) => {
                (false, format!("{name} moved: live {live} vs SSOT {claimed}"))
            }
            (None, _) => (false, format!("'{name}' is not a member of {dest_type}")),
            (_, None) => (false, "SSOT entry has no value".to_owned()),
        };
        out.push(check(
            Subject::Type,
            format!("navigation.destinations.{key}"),
            name.to_owned(),
            holds,
            detail,
        ));
    }
}

/// Icon homes vs the client's live `/bundles` list. The `/icon` lookup matches
/// each kind's home string against the asset PATH *or* the BUNDLE NAME (see
/// GameAssets.Icon), so only bundle-name-style homes are checkable here:
/// `effectBundle` must appear as a loaded bundle (version-suffixed names
/// count); path-style homes (`heroBundlePrefix`, `markerPath`) live inside
/// bundles named per revision and can only be proven by a successful icon
/// fetch — reported as info, never as failures.
async fn verify_icons(link: &GameLink, val: &Value, out: &mut Vec<TruthCheck>) {
    match link.bundles().await {
        Ok(bundles) => {
            for (key, name) in string_entries(val) {
                if key == "effectBundle" {
                    let holds =
                        bundles.iter().any(|b| b == &name || b.starts_with(&format!("{name}_")));
                    let detail = if holds {
                        "bundle present".to_owned()
                    } else {
                        "no loaded bundle matches (bundles load lazily — may appear later)"
                            .to_owned()
                    };
                    out.push(check(Subject::Bundle, format!("icons.{key}"), name, holds, detail));
                } else {
                    out.push(check(
                        Subject::Info,
                        format!("icons.{key}"),
                        name,
                        true,
                        "info: asset-path filter (matched inside per-revision bundles) — \
                         verified by icon fetches, not the bundle list",
                    ));
                }
            }
        }
        Err(e) => out.push(check(
            Subject::Bundle,
            "icon bundles",
            "icons",
            false,
            format!("/bundles unavailable: {e}"),
        )),
    }
}

/// Every status effect the game can put on a unit is one a plan can name:
/// each live `Status*` effect type must sit in `statusFamilies`, and each id
/// listed there must still exist. A patch that adds an effect (11.80's True
/// Strike) otherwise ships without anyone noticing — the plan simply never
/// offers it. Battle-independent: `/effect-names` reads static data.
async fn verify_status_families(link: &GameLink, val: &Value, out: &mut Vec<TruthCheck>) {
    let used_for = "battle.statusFamilies vs live effect types";
    let live = match link.fetch_raw("/effect-names", &[]).await {
        Ok(v) => v,
        Err(e) => {
            out.push(check(Subject::Type, used_for, "/effect-names", false, e.to_string()));
            return;
        }
    };
    let listed: Vec<String> = val
        .get("statusFamilies")
        .and_then(Value::as_object)
        .into_iter()
        .flatten()
        .flat_map(|(_, f)| f.get("ids").and_then(Value::as_array).cloned().unwrap_or_default())
        .filter_map(|id| id.as_i64().map(|i| i.to_string()))
        .collect();
    let live = live.as_object().cloned().unwrap_or_default();
    let unlisted: Vec<String> = live
        .iter()
        .filter(|(id, e)| {
            e.get("category").and_then(Value::as_str).is_some_and(|c| c.starts_with("Status"))
                && !listed.contains(id)
        })
        .map(|(id, e)| format!("{id} {}", e.get("name").and_then(Value::as_str).unwrap_or("?")))
        .collect();
    let gone: Vec<&String> = listed.iter().filter(|id| !live.contains_key(*id)).collect();
    let holds = unlisted.is_empty() && gone.is_empty();
    let detail = if holds {
        format!("{} listed ids, every live status effect covered", listed.len())
    } else {
        format!(
            "not listed: [{}]; gone from the game: [{}] — recapture /effect-names into effect-types.json and update statusFamilies",
            unlisted.join(", "),
            gone.iter().map(|s| s.as_str()).collect::<Vec<_>>().join(", ")
        )
    };
    out.push(check(Subject::Type, used_for, "/effect-names", holds, detail));
}

/// The battle surface — verifiable only with a fight on screen. Every field
/// map is walked from the RAW SSOT battle section, so new fields are covered
/// automatically.
async fn verify_battle(link: &GameLink, val: &Value, out: &mut Vec<TruthCheck>) {
    let b = &surface().battle;
    verify_status_families(link, val, out).await;

    // Formula vocabulary (battle.formula) — battle-independent: the token map
    // and kind names are exercised offline by crates/combat's corpus tests
    // (which re-parse docs/reference/data/skill-formulas.json), and the corpus
    // itself is refreshed live via scripts/dump-skills.mjs.
    out.push(check(
        Subject::Info,
        "skill-formula vocabulary (battle.formula)",
        format!(
            "{} tokens; kinds {}/{}",
            b.formula.vars.len(),
            b.formula.damage_kind,
            b.formula.heal_kind
        ),
        true,
        "info: verified by crates/combat corpus tests — refresh the corpus with scripts/dump-skills.mjs after a game update",
    ));

    // statRoles must stay a subset of statFields (which are themselves checked
    // against the live stat block below) — a rename in one but not the other
    // is exactly the drift this catches.
    let r = &b.stat_roles;
    let roles = [
        &r.max_hp,
        &r.attack,
        &r.defence,
        &r.speed,
        &r.resistance,
        &r.accuracy,
        &r.crit_chance,
        &r.crit_damage,
        &r.ignore_defence,
    ];
    let missing: Vec<&str> =
        roles.iter().filter(|v| !b.stat_fields.contains(v)).map(|v| v.as_str()).collect();
    out.push(check(
        Subject::Battle,
        "damage-pipeline stat roles (battle.statRoles)",
        "battle.statRoles ⊆ battle.statFields",
        missing.is_empty(),
        if missing.is_empty() {
            "consistent".to_string()
        } else {
            format!("not in statFields: {}", missing.join(", "))
        },
    ));

    let state = match link.context_inspect_quiet(&b.dialog, Some(&b.state_path)).await {
        Ok(v) if has_fields(&v) => v,
        _ => {
            out.push(check(
                Subject::Battle,
                "battle surface (state, hero, skills, effects, bonuses, names)",
                "battle.*",
                true,
                "SKIPPED — start a battle (any mode) and re-run to verify the whole battle surface",
            ));
            return;
        }
    };
    let sub = |k: &str| val.get(k).cloned().unwrap_or(Value::Null);

    // BattleState fields (incl. team list names + activeHero + finished flag).
    // `heroesField` is a field of the TEAM objects, not of State — the reader
    // walks State/<team>/Heroes, and the hero dump below proves that chain.
    let expected_state: Vec<String> =
        field_names(&sub("state")).into_iter().filter(|f| f != &b.state.heroes_field).collect();
    out.push(fields_check(
        Subject::Battle,
        "battle state fields",
        "battle.state",
        &expected_state,
        &dump_fields(&state),
    ));

    // ActiveHero resolves to a hero-shaped object.
    let active_path = format!("{}/{}", b.state_path, b.state.active_hero);
    match link.context_inspect_quiet(&b.dialog, Some(&active_path)).await {
        Ok(d) if has_fields(&d) => out.push(check(
            Subject::Battle,
            "current-turn unit (ActiveHero)",
            active_path,
            dump_fields(&d).contains(&b.hero.id),
            "resolves with the hero id field",
        )),
        _ => out.push(check(
            Subject::Battle,
            "current-turn unit (ActiveHero)",
            active_path,
            false,
            "did not resolve",
        )),
    }

    // First unit of the first team carries the whole per-unit surface.
    let hero_path = format!("{}/{}/{}/#0", b.state_path, b.state.teams[0], b.state.heroes_field);
    let hero = match link.context_inspect_quiet(&b.dialog, Some(&hero_path)).await {
        Ok(v) if has_fields(&v) => v,
        _ => {
            out.push(check(
                Subject::Battle,
                "battle hero dump",
                hero_path,
                false,
                "unit #0 did not resolve",
            ));
            return;
        }
    };
    // `statImpactDict` is a field INSIDE the StatImpactByEffects holder (the
    // C5 read path is hero/StatImpactByEffects/_statsImpactByEffect) — it is
    // checked at that depth below, not on the hero itself.
    let expected_hero: Vec<String> =
        field_names(&sub("hero")).into_iter().filter(|f| f != &b.hero.stat_impact_dict).collect();
    out.push(fields_check(
        Subject::Battle,
        "battle hero fields",
        "battle.hero",
        &expected_hero,
        &dump_fields(&hero),
    ));

    let impact_path = format!("{hero_path}/{}", b.hero.stat_impact);
    match link.context_inspect_quiet(&b.dialog, Some(&impact_path)).await {
        Ok(d) if has_fields(&d) => out.push(fields_check(
            Subject::Battle,
            "per-effect stat deltas (C5 read path)",
            "battle.hero.statImpactDict",
            std::slice::from_ref(&b.hero.stat_impact_dict),
            &dump_fields(&d),
        )),
        _ => out.push(check(
            Subject::Battle,
            "per-effect stat deltas (C5 read path)",
            impact_path,
            false,
            "StatImpactByEffects did not resolve",
        )),
    }

    // Stat blocks: current + base, all statFields present.
    for (label, field) in [("current stats", &b.hero.stats), ("base stats", &b.hero.stats_base)] {
        let path = format!("{hero_path}/{field}");
        match link.context_inspect_quiet(&b.dialog, Some(&path)).await {
            Ok(d) if has_fields(&d) => out.push(fields_check(
                Subject::Battle,
                label,
                "battle.statFields",
                &field_names(&sub("statFields")),
                &dump_fields(&d),
            )),
            _ => out.push(check(Subject::Battle, label, path, false, "block did not resolve")),
        }
    }

    // Skill entry fields.
    let skill_path = format!("{hero_path}/{}/#0", b.hero.skills);
    match link.context_inspect_quiet(&b.dialog, Some(&skill_path)).await {
        Ok(d) if has_fields(&d) => out.push(fields_check(
            Subject::Battle,
            "battle skill fields",
            "battle.skill",
            &field_names(&sub("skill")),
            &dump_fields(&d),
        )),
        _ => out.push(check(
            Subject::Battle,
            "battle skill fields",
            skill_path,
            false,
            "skill #0 did not resolve",
        )),
    }

    // Hero-state flags + effect entry fields.
    let hs_path = format!("{hero_path}/{}", b.hero.hero_state);
    match link.context_inspect_quiet(&b.dialog, Some(&hs_path)).await {
        Ok(hs) if has_fields(&hs) => {
            out.push(fields_check(
                Subject::Battle,
                "hero-state flags",
                "battle.heroState",
                &field_names(&sub("heroState")),
                &dump_fields(&hs),
            ));
            let eff_path = format!("{hs_path}/{}/#0", b.hero_state.applied_effects);
            match link.context_inspect_quiet(&b.dialog, Some(&eff_path)).await {
                Ok(e) if has_fields(&e) => out.push(fields_check(
                    Subject::Battle,
                    "effect entry fields",
                    "battle.effect",
                    // The protection's own fields (and its enum's names) live on
                    // the `Protection` object, which an unprotected effect lacks.
                    &field_names(&sub("effect"))
                        .into_iter()
                        .filter(|f| {
                            f != &b.effect.protection_mode
                                && f != &b.effect.protection_chance
                                && !b.effect.protection_modes.contains(f)
                        })
                        .collect::<Vec<_>>(),
                    &dump_fields(&e),
                )),
                _ => out.push(check(
                    Subject::Battle,
                    "effect entry fields",
                    "battle.effect",
                    true,
                    "SKIPPED — unit #0 has no active effects; re-run with a buff/debuff on it",
                )),
            }
        }
        _ => out.push(check(
            Subject::Battle,
            "hero-state flags",
            hs_path,
            false,
            "hero state did not resolve",
        )),
    }

    // Bonuses: every {source}{Flat,Percent} pair + the single percent blocks.
    let bonuses_path = format!("{hero_path}/{}", b.hero.bonuses);
    match link.context_inspect_quiet(&b.dialog, Some(&bonuses_path)).await {
        Ok(d) if has_fields(&d) => {
            let mut expected: Vec<String> = Vec::new();
            for s in &b.bonus_sources {
                expected.push(format!("{s}{}", b.bonus_suffixes.flat));
                expected.push(format!("{s}{}", b.bonus_suffixes.percent));
            }
            expected.extend(b.bonus_percent_blocks.iter().cloned());
            out.push(fields_check(
                Subject::Battle,
                "bonus source fields",
                "battle.bonusSources",
                &expected,
                &dump_fields(&d),
            ));
        }
        _ => out.push(check(
            Subject::Battle,
            "bonus source fields",
            bonuses_path,
            false,
            "Bonuses did not resolve",
        )),
    }

    // Name leaves on the hero type.
    for (label, leaf) in
        [("champion name", &b.name_path), ("champion short name", &b.short_name_path)]
    {
        let path = format!("{hero_path}/{}/{leaf}", b.hero.type_ref);
        let holds = matches!(
            link.context_inspect_quiet(&b.dialog, Some(&path)).await,
            Ok(v) if v.get("string").is_some()
        );
        out.push(check(
            Subject::Battle,
            label,
            path,
            holds,
            if holds { "resolves" } else { "did not resolve" },
        ));
    }

    // Battle record (replay action log) reachable.
    let record_path = format!("{}/{}", b.record.processor_path, b.record.record_field);
    let holds = matches!(
        link.context_inspect_quiet(&b.dialog, Some(&record_path)).await,
        Ok(v) if has_fields(&v)
    );
    out.push(check(
        Subject::Battle,
        "battle record (action log)",
        record_path,
        holds,
        if holds { "resolves" } else { "did not resolve" },
    ));

    // Constant tables that only their consumers can validate.
    out.push(check(
        Subject::Info,
        "battle constant tables",
        "effectKindNames · effectCategories · statEffectKinds · skillKit · combat · fixedScale",
        true,
        "info: verified empirically (docs/reference/data) — review after balance patches",
    ));
}

/// The arena surface — verifiable only with the Classic Arena screen open.
/// Dungeon surface. Like the arena's, most of it is SCREEN-GATED: the dialog
/// contexts only exist while their screen is open. What can be checked whenever
/// a dungeon region is open is checked (stage rows + the champion picker,
/// including the `_squadCompleted` gate that silently blocks the start button);
/// the rest is exercised by the dungeon driver itself.
async fn verify_dungeon(link: &GameLink, out: &mut Vec<TruthCheck>) {
    let d = &surface().dungeon;
    let open = link.open_dialogs().await.unwrap_or_default();

    if open.iter().any(|o| o == &d.dialogs.list) {
        let row = format!("{}/#0", d.stages_path);
        match link.context_inspect_quiet(&d.dialogs.list, Some(&row)).await {
            Ok(dump) => {
                let want = d.contexts.get("stageRow").map(String::as_str).unwrap_or_default();
                let holds = dump.get("context").and_then(Value::as_str) == Some(want);
                out.push(check(
                    Subject::Path,
                    "dungeon stage row",
                    row,
                    holds,
                    "stage row #0 context type",
                ));
            }
            Err(e) => {
                out.push(check(Subject::Path, "dungeon stage row", row, false, e.to_string()))
            }
        }
    } else {
        out.push(check(
            Subject::Info,
            "dungeon stage list",
            "dungeon.stagesPath",
            true,
            "SKIPPED — open a dungeon region and re-run to verify the stage list",
        ));
    }

    if open.iter().any(|o| o == &d.dialogs.heroes_selection) {
        match link.context_inspect_quiet(&d.dialogs.heroes_selection, Some(&d.picking.path)).await {
            Ok(dump) => out.push(fields_check(
                Subject::Path,
                "dungeon picker fields",
                "dungeon.picking",
                std::slice::from_ref(&d.picking.squad_completed),
                &dump_fields(&dump),
            )),
            Err(e) => out.push(check(
                Subject::Path,
                "dungeon picker",
                &d.picking.path,
                false,
                e.to_string(),
            )),
        }
    } else {
        out.push(check(
            Subject::Info,
            "dungeon champion picker",
            "dungeon.picking / squad / methods",
            true,
            "SKIPPED — open a dungeon stage's champion selection and re-run",
        ));
    }

    out.push(check(
        Subject::Info,
        "dungeon start + finish surface",
        "dungeon.methods / confirm / finish",
        true,
        "info: method names — exercised by the dungeon driver (autopilot::dungeon)",
    ));
}

async fn verify_arena(link: &GameLink, out: &mut Vec<TruthCheck>) {
    let a = &surface().arena;
    let open = link.open_dialogs().await.unwrap_or_default();
    if !open.iter().any(|d| d == &a.dialogs.list) {
        out.push(check(
            Subject::Arena,
            "arena surface (dialogs, rows, methods)",
            "arena.*",
            true,
            "SKIPPED — open the Classic Arena screen and re-run to verify the arena surface",
        ));
        return;
    }
    let row = format!("{}/#0", a.paths.opponent_list);
    match link.context_inspect_quiet(&a.dialogs.list, Some(&row)).await {
        Ok(d) => {
            let ctx_ok =
                d.get("context").and_then(Value::as_str) == Some(a.contexts.opponent_row.as_str());
            out.push(check(
                Subject::Arena,
                "opponent row context",
                &a.contexts.opponent_row,
                ctx_ok,
                "row #0 context type",
            ));
            out.push(fields_check(
                Subject::Arena,
                "opponent row fields",
                "arena.paths",
                std::slice::from_ref(&a.paths.opponent_user_id_field),
                &dump_fields(&d),
            ));
            let power = format!("{row}/{}", a.paths.opponent_team_power_value);
            let holds = matches!(
                link.context_inspect_quiet(&a.dialogs.list, Some(&power)).await,
                Ok(v) if v.get("string").is_some()
            );
            out.push(check(
                Subject::Arena,
                "opponent team power",
                power,
                holds,
                if holds { "resolves" } else { "did not resolve" },
            ));
        }
        Err(e) => out.push(check(Subject::Arena, "opponent list", row, false, e.to_string())),
    }
    out.push(check(
        Subject::Info,
        "arena boards + result dialogs",
        "arena.boards / dialogs.battleFinish / tagTeamResult",
        true,
        "info: method names — verified by the arena legs themselves",
    ));
}

#[cfg(test)]
mod tests {
    use super::*;

    fn key_legs_section() -> Value {
        let raw: Value = serde_json::from_str(raw_json()).expect("SSOT parses");
        raw["keyLegs"].clone()
    }

    /// Every key a probed chain claims is a real `keyLegs` key, so a typo
    /// cannot hide the key it meant behind a name that is not there.
    #[test]
    fn key_leg_chains_name_real_keys() {
        let mut all = Vec::new();
        leaf_keys(&key_legs_section(), "", &mut all);
        let all: HashSet<String> = all.into_iter().collect();
        for (label, path, keys) in key_leg_chains() {
            assert!(!path.is_empty(), "{label} has a chain");
            for k in keys {
                assert!(all.contains(&k), "{label} claims {k}, which keyLegs does not hold");
            }
        }
    }

    /// Probed and left-out keys add up to every `keyLegs` key: nothing is
    /// both, and nothing is neither.
    #[test]
    fn every_key_leg_key_is_probed_or_named() {
        let section = key_legs_section();
        let chains = key_leg_chains();
        let mut all = Vec::new();
        leaf_keys(&section, "", &mut all);
        let used: HashSet<String> = chains.iter().flat_map(|(_, _, k)| k.clone()).collect();
        let left: HashSet<String> = key_legs_left_out(&section, &chains)
            .into_iter()
            .flat_map(|(leg, keys)| keys.into_iter().map(move |k| format!("{leg}.{k}")))
            .collect();
        assert!(used.is_disjoint(&left));
        for k in &all {
            assert!(used.contains(k) || left.contains(k), "{k} is neither probed nor named");
        }
        assert!(left.contains("clanBoss.attacks") && left.contains("cursedCity.isPassed"));
        assert!(!left.contains("clanBoss.keys"));
    }
}

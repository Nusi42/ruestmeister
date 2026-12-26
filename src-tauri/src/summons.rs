//! The Summons page: Mercy counts per shard kind and rarity, kept by
//! watching the account summon (SSOT `_summonsComment`).
//!
//! For the shards the game keeps no Mercy count the client can read, so the
//! app counts what it SEES: the bridge hooks the game's summon commands
//! (SSOT `_hooksComment`) and [`watch_loop`] reads each summon from them —
//! which kind, which champions — so a reward champion never counts and a
//! x10 summon is ten. Without the hooks (an older bridge, a renamed command)
//! it falls back to the held shards: a kind whose count fell takes the
//! newest champions. Each summon moves the counters the way the game's own
//! Mercy text says: one counter per kind and rarity, reset only by a summon
//! of THAT rarity. Cursed Remnants and Prism Crystals summon too. For
//! Cursed Remnants the game DOES hold the counter ([`ShardRules::game_counts`]):
//! the app reads it and only keeps the champions they gave. Prism Crystals'
//! counter is not readable (`_prismComment`), so the app counts those itself.
//!
//! The document is per account ([`SUMMONS_FAMILY`]) and has ONE loader,
//! [`load`]. v1 is the only shape so far; a later shape adds a dated step in
//! front of it.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::Mutex;
use std::time::{Duration, Instant};

// A raw `/context-inspect` answer is read by field name (`fields[]`: name,
// `i32`), a `List` by its count field — the walker's own shape, one reader.
use autopilot::dump::{field_i32 as raw_field, SIZE as LIST_SIZE};
use gamelink::surface::surface;
use gamelink::GameLink;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{Emitter, Manager, State};

use crate::app_events::SUMMONS_CHANGED_EVENT;
use crate::store::{self, SUMMONS_FAMILY};

/// How often the held shards are read — only while the summon hooks are
/// not in (an older bridge, a renamed command).
const POLL: Duration = Duration::from_secs(3);
/// How often the bridge is asked for summons it saw: a lock on its side,
/// nothing on the game's main thread.
const TICK: Duration = Duration::from_secs(2);
/// How often the watch asks who the account is while nothing happens (an
/// in-game account switch).
const IDENTITY_EVERY: Duration = Duration::from_secs(60);
/// How often, with the hooks in, the held counts are checked against what
/// the hooks saw — a summon the game applied some other way is still
/// counted.
const RECONCILE_EVERY: Duration = Duration::from_secs(30);
/// How long a summon the hooks have not shown waits for its record before
/// the held counts decide (the record and the count can land a tick apart).
const HOOK_GRACE: Duration = Duration::from_secs(6);
/// How long a fallen shard count waits for its champions to show on the
/// roster before the app counts what it found.
const PENDING_MAX: Duration = Duration::from_secs(20);
/// How often the game's summon events are read again.
const EVENTS_EVERY: Duration = Duration::from_secs(600);
/// How many summons the document keeps, newest first.
const HISTORY_CAP: usize = 500;

/// One of the game's drop rules for one rarity of one shard kind. `chance`
/// and `step` are fractions (0.005 = 0.5%); `from` is how many summons
/// without the rarity pass before `step` starts adding.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DropRule {
    pub rarity: String,
    pub chance: f64,
    #[serde(default)]
    pub step: Option<f64>,
    #[serde(default)]
    pub from: Option<i64>,
}

/// A shard kind's drop rules, in the game's order (lowest rarity first).
/// Cursed Remnants and Prism Crystals are kinds too, named by the game's own
/// resource and item names.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShardRules {
    pub kind: String,
    pub rules: Vec<DropRule>,
    /// The game holds this kind's Mercy counts: the app reads them, and a
    /// count is never set by hand.
    #[serde(default)]
    pub game_counts: bool,
    /// What one summon costs NOW, in what the account holds of this kind: 1
    /// for a shard, the game's own price for Prism Crystals (it changes with
    /// the event) and Cursed Remnants. None for rules the last read did not
    /// answer: a kind that cannot be summoned now (Prism Crystals between
    /// their events).
    #[serde(default)]
    pub price: Option<i64>,
}

/// A server event that gives one shard kind its own drop rules for a while
/// (a 2x summon event).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShardEvent {
    pub kind: String,
    pub name: String,
    pub from_ms: i64,
    pub to_ms: i64,
    pub rules: Vec<DropRule>,
}

/// One champion the app saw come from a shard.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Summon {
    pub at_ms: i64,
    pub kind: String,
    pub hero_id: i64,
    pub type_id: i64,
    pub rarity: String,
    /// Two kinds fell in one read, so which kind gave this champion is the
    /// app's best guess.
    #[serde(default)]
    pub unsure: bool,
    /// The summons it took, this one included, since the last champion of
    /// its rarity from its kind: the count it reset. None where the rarity
    /// is not counted, or the summon was recorded before the field.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub took: Option<i64>,
}

/// The stored document, live shape.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SummonsDoc {
    /// Summons since the last champion of that rarity, by kind then rarity.
    pub counts: BTreeMap<String, BTreeMap<String, i64>>,
    /// When a kind's counts were last set by hand.
    pub set_ms: BTreeMap<String, i64>,
    /// The summons the app saw, newest first.
    pub history: Vec<Summon>,
    /// Every summon the app saw, per kind.
    pub seen: BTreeMap<String, i64>,
    /// Of those, how many gave each rarity, by kind then rarity: the
    /// account's own rate beside the game's chance.
    pub hits: BTreeMap<String, BTreeMap<String, i64>>,
    /// The game's rules as last read, and when.
    pub rules: Vec<ShardRules>,
    pub rules_ms: Option<i64>,
    /// Shard events as last read (running or still to come).
    pub events: Vec<ShardEvent>,
}

/// THE loader: whatever the store holds (nothing, or any shape it ever
/// had) in, the live shape out. v1 is the only shape: decode, defaults for
/// what is missing; a value that does not decode is an empty document.
pub fn load(raw: Value) -> SummonsDoc {
    if raw.is_null() {
        return SummonsDoc::default();
    }
    serde_json::from_value(raw).unwrap_or_default()
}

/// The rarities a kind counts toward: every one with Mercy, and every one
/// from `countFrom` up that is not the kind's commonest (`_countFromComment`)
/// — else its top rarity. `src/summons/odds.ts` `counted` is the same rule:
/// on a tie for the commonest both take the LAST (`max_by`).
pub fn counted(rules: &[DropRule]) -> Vec<String> {
    let order = &surface().static_data.hero_type.rarity_order;
    let rank = |rarity: &str| order.iter().position(|o| o == rarity);
    let from = rank(&surface().summons.count_from);
    let commonest =
        rules.iter().max_by(|a, b| a.chance.total_cmp(&b.chance)).map(|r| r.rarity.as_str());
    let out: Vec<String> = rules
        .iter()
        .filter(|r| {
            r.step.is_some()
                || (Some(r.rarity.as_str()) != commonest
                    && matches!((rank(&r.rarity), from), (Some(n), Some(f)) if n >= f))
        })
        .map(|r| r.rarity.clone())
        .collect();
    if !out.is_empty() {
        return out;
    }
    rules.last().map(|r| vec![r.rarity.clone()]).unwrap_or_default()
}

impl SummonsDoc {
    fn rules_of(&self, kind: &str) -> Option<&[DropRule]> {
        self.rules.iter().find(|r| r.kind == kind).map(|r| r.rules.as_slice())
    }

    /// What one Prism Crystal summon costs: known while their event runs.
    fn prism_price(&self) -> Option<i64> {
        let kind = &surface().summons.prism.kind;
        self.rules.iter().find(|r| &r.kind == kind).and_then(|r| r.price)
    }

    /// Counts `summons` (oldest first): each moves its kind's counters —
    /// the rarity it is resets, every other counted rarity goes up by one.
    pub fn add(&mut self, summons: &[Summon]) {
        for s in summons {
            let tracked = match self.rules_of(&s.kind) {
                Some(rules) => counted(rules),
                // Rules not read yet: move the counters the kind already has.
                None => self
                    .counts
                    .get(&s.kind)
                    .map(|c| c.keys().cloned().collect())
                    .unwrap_or_default(),
            };
            let counts = self.counts.entry(s.kind.clone()).or_default();
            let took = tracked
                .contains(&s.rarity)
                .then(|| counts.get(&s.rarity).copied().unwrap_or(0) + 1);
            for rarity in tracked {
                let n = counts.entry(rarity.clone()).or_insert(0);
                *n = if rarity == s.rarity { 0 } else { *n + 1 };
            }
            *self.seen.entry(s.kind.clone()).or_insert(0) += 1;
            *self.hits.entry(s.kind.clone()).or_default().entry(s.rarity.clone()).or_insert(0) += 1;
            self.history.insert(0, Summon { took, ..s.clone() });
        }
        self.history.truncate(HISTORY_CAP);
    }
}

/// Which new champions came from which fallen shard kind.
///
/// `drops` are the kinds whose count fell and by how much, in the game's
/// order; `fresh` the champions that are new since the last roster read,
/// oldest first (ids rise as champions arrive). One summon is one shard and
/// one champion, so a kind that fell by n takes the newest n. A champion who
/// came another way first (a reward) is older and is left out. When two
/// kinds fell in one read the champions are split in the kinds' order and
/// every one is marked unsure.
pub fn attribute(drops: &[(String, i64)], fresh: &[(i64, i64, String)], at_ms: i64) -> Vec<Summon> {
    let wanted: i64 = drops.iter().map(|(_, n)| n).sum();
    let skip = fresh.len().saturating_sub(wanted.max(0) as usize);
    let mut champs = fresh[skip..].iter();
    let unsure = drops.len() > 1;
    let mut out = Vec::new();
    for (kind, n) in drops {
        for (id, type_id, rarity) in champs.by_ref().take((*n).max(0) as usize) {
            out.push(Summon {
                at_ms,
                kind: kind.clone(),
                hero_id: *id,
                type_id: *type_id,
                rarity: rarity.clone(),
                unsure,
                took: None,
            });
        }
    }
    out
}

// ---------------------------------------------------------------------------
// Reading the game
// ---------------------------------------------------------------------------

fn rule_of(item: &serde_json::Map<String, Value>) -> Option<DropRule> {
    let s = &surface().summons;
    Some(DropRule {
        rarity: item.get(&s.rarity_field)?.as_str()?.to_owned(),
        chance: item.get(&s.chance_field)?.as_f64()?,
        step: item.get(&s.step_field).and_then(Value::as_f64),
        from: item.get(&s.from_field).and_then(Value::as_i64),
    })
}

/// The game's drop rules for every shard kind (static data).
pub async fn read_rules(link: &GameLink) -> Result<Vec<ShardRules>, String> {
    let s = &surface().summons;
    let kinds = link.appmodel_items(&s.rules_path).await.map_err(appconfig::link_rejection)?;
    let mut out = Vec::new();
    for (i, kind) in kinds.iter().enumerate() {
        let Some(name) = kind.get(&s.kind_field).and_then(Value::as_str) else { continue };
        let path = format!("{}.#{i}.{}", s.rules_path, s.rules_field);
        let items = link.appmodel_items(&path).await.map_err(appconfig::link_rejection)?;
        let rules: Vec<DropRule> = items.iter().filter_map(rule_of).collect();
        if !rules.is_empty() {
            out.push(ShardRules {
                kind: name.to_owned(),
                rules,
                game_counts: false,
                price: Some(1),
            });
        }
    }
    Ok(out)
}

/// Chances by the game's category, folded onto champion rarities (`rarity_of`
/// names the ones that are not), in the game's order — rising rarity.
fn fold_chances(
    entries: Vec<(String, Value)>,
    rarity_of: &BTreeMap<String, String>,
) -> Vec<DropRule> {
    let mut out: Vec<DropRule> = Vec::new();
    for (category, chance) in entries {
        let Some(chance) = chance.as_f64() else { continue };
        let rarity = rarity_of.get(&category).cloned().unwrap_or(category);
        match out.iter_mut().find(|r| r.rarity == rarity) {
            Some(r) => r.chance += chance,
            None => out.push(DropRule { rarity, chance, step: None, from: None }),
        }
    }
    out
}

/// Cursed Remnants' rules (static data, `_remnantComment`) and what one
/// summon costs of them.
pub async fn read_remnant_rules(link: &GameLink) -> Result<ShardRules, String> {
    let r = &surface().summons.remnant;
    let members = link.appmodel_members(&r.rules_path).await.map_err(appconfig::link_rejection)?;
    let chances = link
        .appmodel_entries(&format!("{}.{}", r.rules_path, r.chances_field))
        .await
        .map_err(appconfig::link_rejection)?;
    let mut rules = fold_chances(chances, &r.rarity_of);
    if let Some(rule) = rules.iter_mut().find(|x| x.rarity == r.mercy_rarity) {
        rule.step = members.get(&r.step_field).and_then(Value::as_f64);
        rule.from = members.get(&r.from_field).and_then(Value::as_i64);
    }
    let price_path = format!("{}.{}.{}", r.rules_path, r.price_field, surface().price.raw_values);
    let price = link
        .appmodel_entries(&price_path)
        .await
        .ok()
        .and_then(|entries| entries.into_iter().find(|(k, _)| *k == r.kind))
        .and_then(|(_, v)| v.as_f64())
        .map(|v| v as i64);
    // A price not read is no price: a guess would turn every Remnant held
    // into a summon of its own.
    Ok(ShardRules { kind: r.kind.clone(), rules, game_counts: true, price })
}

/// The running limited summon's rules (Prism Crystals, `_prismComment`),
/// its price included; `None` while no limited summon runs.
pub async fn read_prism_rules(link: &GameLink) -> Option<ShardRules> {
    let p = &surface().summons.prism;
    let info = link.inspect_members_quiet(&p.info_path).await.ok()?;
    let price = info.get(&p.price_field).and_then(Value::as_i64)?;
    let chances =
        link.inspect_entries(&format!("{}.{}", p.info_path, p.chances_field)).await.ok()?;
    let mut rules = fold_chances(chances, &p.rarity_of);
    let mercy_path = format!("{}.{}", p.info_path, p.mercy_field);
    let mercy = link.inspect_entries(&mercy_path).await.ok()?;
    for (key, _) in mercy {
        let Ok(m) = link.inspect_members_quiet(&format!("{mercy_path}.{key}")).await else {
            continue;
        };
        let rarity = p.rarity_of.get(&key).cloned().unwrap_or(key);
        if let Some(rule) = rules.iter_mut().find(|r| r.rarity == rarity) {
            rule.step = m.get(&p.step_field).and_then(Value::as_f64).map(|x| x / p.step_scale);
            rule.from = m.get(&p.from_field).and_then(Value::as_i64);
        }
    }
    (!rules.is_empty()).then(|| ShardRules {
        kind: p.kind.clone(),
        rules,
        game_counts: false,
        price: Some(price),
    })
}

/// The Mercy counts the game holds, by kind then rarity: Cursed Remnants
/// only (`_remnantComment`). Prism Crystals' are not readable (`_prismComment`):
/// the app counts those itself.
async fn read_game_counts(link: &GameLink) -> BTreeMap<String, BTreeMap<String, i64>> {
    let r = &surface().summons.remnant;
    let mut out = BTreeMap::new();
    if let Ok(m) = link.inspect_members_quiet(&r.count_path).await {
        if let Some(n) = m.get(&r.count_field).and_then(Value::as_i64) {
            out.insert(r.kind.clone(), [(r.mercy_rarity.clone(), n)].into());
        }
    }
    out
}

impl SummonsDoc {
    /// Takes the counts the game holds as they are.
    fn take_game_counts(&mut self, game: &BTreeMap<String, BTreeMap<String, i64>>) {
        for (kind, counts) in game {
            let mine = self.counts.entry(kind.clone()).or_default();
            for (rarity, n) in counts {
                mine.insert(rarity.clone(), *n);
            }
        }
    }

    /// Takes freshly read rules. A kind the read did not answer keeps the
    /// rules it had: Prism Crystals' are only there while their event runs.
    fn take_rules(&mut self, read: Vec<ShardRules>, now_ms: i64) {
        let mut next = read;
        for old in &self.rules {
            if !next.iter().any(|r| r.kind == old.kind) {
                // Its chances stay on the card; its price is gone with the
                // summon it priced.
                next.push(ShardRules { price: None, ..old.clone() });
            }
        }
        if self.rules != next {
            self.rules = next;
            self.rules_ms = Some(now_ms);
        }
    }

    fn game_counts(&self, kind: &str) -> bool {
        self.rules.iter().any(|r| r.kind == kind && r.game_counts)
    }
}

/// The shard events the client knows, running or still to come. The
/// shape is the type's declared one (`_summonsComment`); a read that does
/// not resolve is no event rather than an error.
pub async fn read_events(link: &GameLink) -> Result<Vec<ShardEvent>, String> {
    let s = &surface().summons;
    let ticks = &surface().inbox.ticks_field;
    let events = link.inspect_items(&s.events_path).await.map_err(appconfig::link_rejection)?;
    let mut out = Vec::new();
    for (i, ev) in events.iter().enumerate() {
        if ev.get(&s.event_kind_field).and_then(Value::as_str) != Some(s.shard_event_kind.as_str())
        {
            continue;
        }
        let at = format!("{}.#{i}", s.events_path);
        let shards = format!("{at}.{}", s.event_shards_field);
        let Ok(head) = link.inspect_members_quiet(&shards).await else { continue };
        let Some(kind) = head.get(&s.event_shard_kind_field).and_then(Value::as_str) else {
            continue;
        };
        let rules = link
            .inspect_items(&format!("{shards}.{}", s.rules_field))
            .await
            .map(|items| items.iter().filter_map(rule_of).collect::<Vec<_>>())
            .unwrap_or_default();
        let when = |field: &str| {
            let path = format!("{at}.{field}");
            async move {
                link.inspect_members_quiet(&path)
                    .await
                    .ok()
                    .and_then(|m| m.get(ticks).and_then(Value::as_i64))
                    .map(autopilot::arena::ticks_to_unix_ms)
            }
        };
        let (Some(from_ms), Some(to_ms)) =
            (when(&s.event_from_field).await, when(&s.event_to_field).await)
        else {
            continue;
        };
        out.push(ShardEvent {
            kind: kind.to_owned(),
            name: ev
                .get(&s.event_name_field)
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_owned(),
            from_ms,
            to_ms,
            rules,
        });
    }
    Ok(out)
}

/// A number per kind that FALLS by one with each summon of that kind: the
/// held shards; the held Prism Crystals in whole summons (`prism_price`,
/// the stored Prism rule's price, known while their event runs); and for Cursed Remnants minus the game's
/// own count of every summon made — their held count would need the whole
/// resource dictionary, and the game counts the summons anyway.
async fn summon_meter(
    link: &GameLink,
    prism_price: Option<i64>,
) -> Result<BTreeMap<String, i64>, String> {
    let s = &surface().shards;
    let items = link.inspect_items(&s.list_path).await.map_err(appconfig::link_rejection)?;
    let mut out: BTreeMap<String, i64> = items
        .iter()
        .filter_map(|i| {
            Some((i.get(&s.type_field)?.as_str()?.to_owned(), i.get(&s.count_field)?.as_i64()?))
        })
        .collect();
    let r = &surface().summons.remnant;
    if let Ok(m) = link.inspect_members_quiet(&r.count_path).await {
        if let Some(total) = m.get(&r.total_field).and_then(Value::as_i64) {
            out.insert(r.kind.clone(), -total);
        }
    }
    if let Some(price) = prism_price.filter(|p| *p > 0) {
        let kind = &surface().summons.prism.kind;
        // An item the account never held has no box: zero crystals.
        let held = crate::leveling::item_count(link, kind).await.unwrap_or(0);
        out.insert(kind.clone(), held / price);
    }
    Ok(out)
}

/// A roster row's rarity by NAME: the bridge sends the number of the SSOT
/// `rarityOrder` (1 = its first), a name is taken as it is.
fn rarity_of_row(row: &Value) -> Option<String> {
    let r = row.get("rarity")?;
    if let Some(name) = r.as_str() {
        return Some(name.to_owned());
    }
    let n = usize::try_from(r.as_i64()?).ok()?.checked_sub(1)?;
    surface().static_data.hero_type.rarity_order.get(n).cloned()
}

/// Every champion on the roster as (id, type id, rarity), oldest first.
async fn roster_ids(link: &GameLink) -> Result<Vec<(i64, i64, String)>, String> {
    let raw = link.champions_raw().await.map_err(appconfig::link_rejection)?;
    let mut out: Vec<(i64, i64, String)> = raw
        .get("champions")
        .and_then(Value::as_array)
        .map(|rows| {
            rows.iter()
                .filter_map(|r| {
                    Some((r.get("id")?.as_i64()?, r.get("typeId")?.as_i64()?, rarity_of_row(r)?))
                })
                .collect()
        })
        .unwrap_or_default();
    out.sort_by_key(|(id, _, _)| *id);
    Ok(out)
}

// ---------------------------------------------------------------------------
// The document
// ---------------------------------------------------------------------------

/// Serializes every read-change-write of a document: the watch loop and a
/// count set by hand may land at the same moment.
static DOC_LOCK: Mutex<()> = Mutex::new(());

fn change(
    app: &tauri::AppHandle,
    account: &str,
    edit: impl FnOnce(&mut SummonsDoc),
) -> Result<SummonsDoc, String> {
    let Some(st) = app.try_state::<store::Store>() else {
        return Err(appconfig::internal("account store unavailable"));
    };
    let _guard = DOC_LOCK.lock().unwrap_or_else(|p| p.into_inner());
    let mut doc = load(st.family_value(account, SUMMONS_FAMILY));
    let before = doc.clone();
    edit(&mut doc);
    if doc != before {
        let json = serde_json::to_string(&doc).map_err(appconfig::internal)?;
        st.authored_write(|| st.put_family(account, SUMMONS_FAMILY, &json))?;
        let _ = app.emit(SUMMONS_CHANGED_EVENT, account);
    }
    Ok(doc)
}

/// The stored Prism Crystal price for `account`: the document is the one
/// place it is kept.
fn stored_prism_price(app: &tauri::AppHandle, account: &str) -> Option<i64> {
    let st = app.try_state::<store::Store>()?;
    load(st.family_value(account, SUMMONS_FAMILY)).prism_price()
}

/// READ — the Summons page's document for `account_id`.
#[tauri::command]
pub fn summons(store: State<'_, store::Store>, account_id: String) -> SummonsDoc {
    load(store.family_value(&account_id, SUMMONS_FAMILY))
}

/// Sets a kind's count for one rarity by hand: summons made while the app
/// was not watching, or a count read off another tool.
#[tauri::command]
pub fn summons_set_count(
    app: tauri::AppHandle,
    account_id: String,
    kind: String,
    rarity: String,
    count: i64,
) -> Result<SummonsDoc, String> {
    // Cursed Remnants: the game's count is the count. Decided on the same
    // read the edit makes, under the document's lock.
    let mut game_counts = false;
    let doc = change(&app, &account_id, |doc| {
        game_counts = doc.game_counts(&kind);
        if !game_counts {
            doc.counts.entry(kind.clone()).or_default().insert(rarity, count.max(0));
            doc.set_ms.insert(kind, store::now_ms());
        }
    })?;
    if game_counts {
        let msg = appconfig::UiMsg::new(appconfig::app_messages::SUMMONS_GAME_COUNTS);
        return Err(msg.into_rejection());
    }
    Ok(doc)
}

// ---------------------------------------------------------------------------
// The watch
// ---------------------------------------------------------------------------

/// What the watch knows about the account the game has open.
#[derive(Default)]
struct Watch {
    account: Option<String>,
    counts: BTreeMap<String, i64>,
    /// The newest champion id the last roster read saw.
    newest: Option<i64>,
    /// Kinds that fell and wait for their champions, and since when.
    pending: Vec<(String, i64)>,
    pending_since: Option<Instant>,
    events_at: Option<Instant>,
    /// The shard kinds in the game's own order (its rules list).
    order: Vec<String>,
    /// The bridge sees each summon (`_hooksComment`); the cursor into its
    /// record of calls.
    hooked: bool,
    from: i64,
    /// The shard kind enum, number → name.
    kinds: BTreeMap<i64, String>,
    /// Summons the hooks saw per kind since the held counts were last read,
    /// and every champion they gave: the check against the held counts
    /// counts only what the hooks missed.
    seen_by_hook: BTreeMap<String, i64>,
    hooked_ids: BTreeSet<i64>,
    /// Champions the held counts' check counted: a hook record that comes
    /// later for one of them is not counted again.
    meter_ids: BTreeSet<i64>,
    meter_at: Option<Instant>,
    identity_at: Option<Instant>,
}

/// Reads every kind's rules into the document and the watch. True when
/// the Prism Crystal price moved: their held count then means another
/// number of summons.
async fn refresh_rules(
    link: &GameLink,
    app: &tauri::AppHandle,
    account: &str,
    w: &mut Watch,
) -> bool {
    let mut rules = match read_rules(link).await {
        Ok(rules) => rules,
        Err(e) => {
            log::debug!("summons: rules not read: {e}");
            return false;
        }
    };
    match read_remnant_rules(link).await {
        Ok(remnant) => rules.push(remnant),
        Err(e) => log::debug!("summons: Cursed Remnants' rules not read: {e}"),
    }
    rules.extend(read_prism_rules(link).await);
    if rules.is_empty() {
        return false;
    }
    w.order = rules.iter().map(|r| r.kind.clone()).collect();
    let now = store::now_ms();
    let mut moved = false;
    let _ = change(app, account, |doc| {
        let before = doc.prism_price();
        doc.take_rules(rules, now);
        moved = doc.prism_price() != before;
    });
    moved
}

/// Reads the counts the game holds into the document.
async fn refresh_game_counts(link: &GameLink, app: &tauri::AppHandle, account: &str) {
    let game = read_game_counts(link).await;
    if !game.is_empty() {
        let _ = change(app, account, |doc| doc.take_game_counts(&game));
    }
}

/// Every summon hook as `Command:Method`: each command with each method
/// that applies a summon's answer.
fn hooks() -> Vec<String> {
    let h = &surface().summons.hooks;
    [&h.shard, &h.prism, &h.remnant]
        .iter()
        .flat_map(|c| h.methods.iter().map(move |m| format!("{}:{m}", c.command)))
        .collect()
}

/// Whether every summon hook is in, by the bridge's listing.
fn all_hooked(listing: &Value) -> bool {
    let hooked: Vec<&str> = listing
        .get("hooked")
        .and_then(Value::as_array)
        .map(|a| a.iter().filter_map(Value::as_str).collect())
        .unwrap_or_default();
    hooks().iter().all(|x| hooked.contains(&x.as_str()))
}

/// Whether a recorded hook (`Command:Method`) is one of `command`'s.
fn is_of(hook: &str, command: &str) -> bool {
    hook.rsplit_once(':').is_some_and(|(c, _)| c == command)
}

/// The shard kind enum, number → name (the bridge's raw read gives the
/// number), read once off the game's own type.
async fn shard_kind_names(link: &GameLink) -> BTreeMap<i64, String> {
    match link.probe_type(&surface().shards.enum_type).await {
        Ok(t) => t.values.into_iter().map(|v| (v.value, v.name)).collect(),
        Err(e) => {
            log::debug!("summons: shard kinds not read: {e}");
            BTreeMap::new()
        }
    }
}

/// One summon the game ran, as a hooked call shows it: the kind and the
/// champions (id, type id) it gave. The record is read raw: field by name,
/// a list by its `_size` and `#N` elements in one batched hop.
async fn seen_summon(
    link: &GameLink,
    kinds: &BTreeMap<i64, String>,
    seq: i64,
    hook: &str,
) -> Option<(String, Vec<(i64, i64)>)> {
    let s = &surface().summons;
    let h = &s.hooks;
    let root = |arg: u8| format!("{}{seq}:{arg}", appconfig::CALL_EVENT_ROOT_PREFIX);
    let (spec, kind) = if is_of(hook, &h.shard.command) {
        let request = link.context_inspect(&root(h.shard.request_arg?), None).await.ok()?;
        let n = raw_field(&request, h.shard.kind_field.as_deref()?)?;
        (&h.shard, kinds.get(&n)?.clone())
    } else if is_of(hook, &h.prism.command) {
        (&h.prism, s.prism.kind.clone())
    } else if is_of(hook, &h.remnant.command) {
        (&h.remnant, s.remnant.kind.clone())
    } else {
        return None;
    };
    let response = root(spec.response_arg);
    let mut heroes: Vec<(i64, i64)> = match &spec.heroes_field {
        Some(list) => {
            let head = link.context_inspect(&response, Some(list)).await.ok()?;
            let size = raw_field(&head, LIST_SIZE)?.max(0);
            let paths: Vec<String> = (0..size).map(|i| format!("{list}/#{i}")).collect();
            let rows = link.context_inspect_many(&response, &paths).await.ok()?;
            paths
                .iter()
                .filter_map(|p| {
                    let row = rows.get(p)?;
                    Some((raw_field(row, &h.hero_id_field)?, raw_field(row, &h.hero_type_field)?))
                })
                .collect()
        }
        // One champion: the response's own fields.
        None => {
            let raw = link.context_inspect(&response, None).await.ok()?;
            let id = raw_field(&raw, spec.hero_id_field.as_deref()?)?;
            vec![(id, raw_field(&raw, spec.hero_type_field.as_deref()?)?)]
        }
    };
    // The order the summons rolled — the one Mercy follows — is the order
    // of their ids (`_hooksComment`, ORDER).
    heroes.sort_by_key(|(id, _)| *id);
    Some((kind, heroes))
}

/// The summons the bridge recorded since `from`, oldest first, with each
/// champion's rarity off the roster (one read for all of them), and the
/// cursor past them. `None` when the bridge does not answer.
async fn seen_summons(
    link: &GameLink,
    kinds: &BTreeMap<i64, String>,
    from: i64,
) -> Option<(Vec<Summon>, i64, Value)> {
    let listing = link.call_events(None, from).await.ok()?;
    let next = listing.get("next").and_then(Value::as_i64).unwrap_or(from);
    let events = listing.get("events").and_then(Value::as_array).cloned().unwrap_or_default();
    let mut seen: Vec<(i64, String, i64, i64)> = Vec::new();
    for e in &events {
        let (Some(seq), Some(hook)) =
            (e.get("seq").and_then(Value::as_i64), e.get("hook").and_then(Value::as_str))
        else {
            continue;
        };
        let at = e.get("unixMs").and_then(Value::as_i64).unwrap_or_else(store::now_ms);
        match seen_summon(link, kinds, seq, hook).await {
            Some((kind, heroes)) => {
                seen.extend(heroes.into_iter().map(|(id, t)| (at, kind.clone(), id, t)));
            }
            None => log::warn!("summons: call {seq} ({hook}) not read"),
        }
    }
    if seen.is_empty() {
        return Some((Vec::new(), next, listing));
    }
    let ids: Vec<i64> = seen.iter().map(|(_, _, id, _)| *id).collect();
    let rarity: BTreeMap<i64, String> = link
        .champions_rows(&ids)
        .await
        .unwrap_or_default()
        .iter()
        .filter_map(|r| Some((r.get("id")?.as_i64()?, rarity_of_row(r)?)))
        .collect();
    // A champion without a rarity would move every counter and reset none:
    // the records stay unread, and the next tick reads them again.
    if ids.iter().any(|id| !rarity.contains_key(id)) {
        log::debug!("summons: rarities not read yet, records kept");
        return Some((Vec::new(), from, listing));
    }
    let summons = seen
        .into_iter()
        .filter_map(|(at_ms, kind, hero_id, type_id)| {
            Some(Summon {
                at_ms,
                kind,
                hero_id,
                type_id,
                rarity: rarity.get(&hero_id)?.clone(),
                unsure: false,
                took: None,
            })
        })
        .collect();
    Some((summons, next, listing))
}

/// Watches the account summon, for as long as the app runs.
///
/// SEEN, NOT GUESSED: the bridge hooks the game's summon commands
/// (`_hooksComment`), and the watch asks it every [`TICK`] for calls since
/// the last — a lock on the bridge's side, off the game's main thread, so an
/// idle tick costs the game nothing. Who the account is, is asked only when
/// a summon landed or every [`IDENTITY_EVERY`]. A hook that will not install
/// leaves the watch on the held counts ([`summon_meter`]), as before.
pub async fn watch_loop(
    link: GameLink,
    app: tauri::AppHandle,
    battle: std::sync::Arc<crate::BattleFlag>,
) {
    let mut w = Watch::default();
    loop {
        tokio::time::sleep(if w.hooked { TICK } else { POLL }).await;
        // No summon happens in a battle, and its frames are the player's.
        if battle.in_battle() {
            continue;
        }
        let ask_who = w.account.is_none()
            || !w.hooked
            || w.identity_at.is_none_or(|t| t.elapsed() >= IDENTITY_EVERY);
        if ask_who {
            let Some(account) = link.live_identity().await.social_id else {
                w = Watch::default();
                continue;
            };
            w.identity_at = Some(Instant::now());
            if w.account.as_deref() != Some(account.as_str()) {
                w = start(&link, &app, account).await;
                continue;
            }
        }
        let Some(account) = w.account.clone() else { continue };
        if w.events_at.is_none_or(|t| t.elapsed() >= EVENTS_EVERY) {
            w.events_at = Some(Instant::now());
            match read_events(&link).await {
                Ok(events) => {
                    let _ = change(&app, &account, |doc| doc.events = events);
                }
                Err(e) => log::debug!("summons: events not read: {e}"),
            }
            // A limited summon starts and ends on the server's clock; the
            // game's own counts move with summons made on another device.
            let moved = refresh_rules(&link, &app, &account, &mut w).await;
            if !w.hooked && moved {
                let price = stored_prism_price(&app, &account);
                w.counts = summon_meter(&link, price).await.unwrap_or_default();
                continue;
            }
            refresh_game_counts(&link, &app, &account).await;
        }
        let summons = if w.hooked {
            let Some((summons, next, listing)) = seen_summons(&link, &w.kinds, w.from).await else {
                // The game is gone (or restarted with a fresh bridge): from
                // the top, hooks and all.
                w = Watch::default();
                continue;
            };
            if !all_hooked(&listing) {
                w = Watch::default();
                continue;
            }
            w.from = next;
            if !summons.is_empty()
                && link.live_identity().await.social_id.as_deref() != Some(account.as_str())
            {
                // Summons landed on another account than the one watched.
                w = Watch::default();
                continue;
            }
            let mut summons: Vec<Summon> =
                summons.into_iter().filter(|s| !w.meter_ids.contains(&s.hero_id)).collect();
            for s in &summons {
                note_hooked(&mut w, s);
            }
            // The check against the held counts: what the hooks missed.
            if !w.pending.is_empty() || w.meter_at.is_none_or(|t| t.elapsed() >= RECONCILE_EVERY) {
                w.meter_at = Some(Instant::now());
                if let Some(missed) = counted_from_meter(&link, &app, &mut w).await {
                    if !missed.is_empty() {
                        log::warn!("summons: {} summon(s) the hooks did not show", missed.len());
                    }
                    w.meter_ids.extend(missed.iter().map(|s| s.hero_id));
                    summons.extend(missed);
                }
            }
            if summons.is_empty() {
                continue;
            }
            summons.sort_by_key(|s| s.hero_id);
            summons
        } else {
            match counted_from_meter(&link, &app, &mut w).await {
                Some(summons) => summons,
                None => continue,
            }
        };
        let game = read_game_counts(&link).await;
        if summons.is_empty() && game.is_empty() {
            continue;
        }
        log::info!("summons: counted {} summon(s)", summons.len());
        if let Err(e) = change(&app, &account, |doc| {
            doc.add(&summons);
            doc.take_game_counts(&game);
        }) {
            log::warn!("summons: not saved: {e}");
        }
    }
}

/// A fresh watch for `account`: its rules, the summon hooks, the game's
/// counts — and, if a hook will not install, the held counts to watch.
async fn start(link: &GameLink, app: &tauri::AppHandle, account: String) -> Watch {
    let mut w = Watch {
        account: Some(account.clone()),
        identity_at: Some(Instant::now()),
        ..Watch::default()
    };
    refresh_rules(link, app, &account, &mut w).await;
    match link.call_events(Some(&hooks().join(",")), 0).await {
        Ok(listing) if all_hooked(&listing) => {
            w.hooked = true;
            w.kinds = shard_kind_names(link).await;
            // Calls from before this watch began are not counted again.
            w.from = listing.get("next").and_then(Value::as_i64).unwrap_or(0);
            log::info!("summons: the game's summon commands are hooked");
        }
        Ok(listing) => {
            log::warn!("summons: hooks not in, counting from held shards: {}", listing["errors"])
        }
        Err(e) => log::info!("summons: no summon hooks ({e}), counting from held shards"),
    }
    // The baseline for the held counts — the fallback's whole watch, and
    // with the hooks in, the check of what they missed.
    match roster_ids(link).await {
        Ok(ids) => w.newest = ids.last().map(|(id, _, _)| *id),
        Err(e) => log::debug!("summons: roster not read: {e}"),
    }
    w.counts = summon_meter(link, stored_prism_price(app, &account)).await.unwrap_or_default();
    w.meter_at = Some(Instant::now());
    refresh_game_counts(link, app, &account).await;
    w.events_at = Some(Instant::now());
    w
}

/// A summon the hooks showed: it settles a fall of the held count already
/// waiting for it, or is remembered for the next check.
fn note_hooked(w: &mut Watch, s: &Summon) {
    w.hooked_ids.insert(s.hero_id);
    match w.pending.iter_mut().find(|(k, n)| *k == s.kind && *n > 0) {
        Some((_, n)) => *n -= 1,
        None => *w.seen_by_hook.entry(s.kind.clone()).or_insert(0) += 1,
    }
    w.pending.retain(|(_, n)| *n > 0);
    if w.pending.is_empty() {
        w.pending_since = None;
    }
}

/// The held counts' watch: a kind whose count fell by more than the hooks
/// showed (all of it, without hooks) waits for the new champions on the
/// roster and takes the newest ones — by rising id, the order they rolled.
/// `None` while nothing is to be counted.
async fn counted_from_meter(
    link: &GameLink,
    app: &tauri::AppHandle,
    w: &mut Watch,
) -> Option<Vec<Summon>> {
    let price = stored_prism_price(app, w.account.as_deref()?);
    let counts = summon_meter(link, price).await.ok()?;
    // A kind that fell joins the wait, less what the hooks already showed;
    // one that rose (a reward) only moves the baseline.
    let seen = std::mem::take(&mut w.seen_by_hook);
    let kinds: BTreeSet<&String> = counts.keys().chain(w.counts.keys()).collect();
    for kind in kinds {
        let before = w.counts.get(kind).copied().unwrap_or(0);
        let now = counts.get(kind).copied().unwrap_or(0);
        let missed = before - now - seen.get(kind).copied().unwrap_or(0);
        if missed > 0 {
            match w.pending.iter_mut().find(|(k, _)| k == kind) {
                Some((_, n)) => *n += missed,
                None => w.pending.push((kind.clone(), missed)),
            }
            w.pending_since.get_or_insert_with(Instant::now);
        }
    }
    w.counts = counts;
    if w.pending.is_empty() {
        return None;
    }
    // With the hooks in, their record may be a tick behind the count.
    if w.hooked && w.pending_since.is_some_and(|t| t.elapsed() < HOOK_GRACE) {
        return None;
    }
    let ids = roster_ids(link).await.ok()?;
    let fresh: Vec<(i64, i64, String)> = match w.newest {
        Some(newest) => ids
            .iter()
            .filter(|(id, ..)| *id > newest && !w.hooked_ids.contains(id))
            .cloned()
            .collect(),
        None => Vec::new(),
    };
    let wanted: i64 = w.pending.iter().map(|(_, n)| n).sum();
    let waited = w.pending_since.is_some_and(|t| t.elapsed() >= PENDING_MAX);
    if (fresh.len() as i64) < wanted && !waited {
        return None;
    }
    w.hooked_ids.clear();
    let mut drops = std::mem::take(&mut w.pending);
    drops.sort_by_key(|(k, _)| w.order.iter().position(|o| o == k).unwrap_or(usize::MAX));
    w.pending_since = None;
    w.newest = ids.last().map(|(id, _, _)| *id).or(w.newest);
    Some(attribute(&drops, &fresh, store::now_ms()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rule(rarity: &str, chance: f64, mercy: Option<(f64, i64)>) -> DropRule {
        DropRule {
            rarity: rarity.into(),
            chance,
            step: mercy.map(|m| m.0),
            from: mercy.map(|m| m.1),
        }
    }

    fn summon(kind: &str, id: i64, rarity: &str) -> Summon {
        Summon {
            at_ms: 1,
            kind: kind.into(),
            hero_id: id,
            type_id: 10,
            rarity: rarity.into(),
            unsure: false,
            took: None,
        }
    }

    fn ancient() -> ShardRules {
        ShardRules {
            kind: "Ancient".into(),
            rules: vec![
                rule("Rare", 0.915, None),
                rule("Epic", 0.08, Some((0.02, 20))),
                rule("Legendary", 0.005, Some((0.05, 200))),
            ],
            game_counts: false,
            price: Some(1),
        }
    }

    /// A kind counts every rarity with Mercy, and every one from Rare up
    /// that is not its commonest (`_countFromComment`).
    #[test]
    fn a_kind_counts_its_mercy_rarities_and_its_rare_ones() {
        assert_eq!(counted(&ancient().rules), ["Epic", "Legendary"]);
        let mystery =
            [rule("Common", 0.742, None), rule("Uncommon", 0.244, None), rule("Rare", 0.014, None)];
        assert_eq!(counted(&mystery), ["Rare"]);
        let primal = [
            rule("Rare", 0.825, None),
            rule("Epic", 0.16, None),
            rule("Legendary", 0.01, Some((0.01, 75))),
            rule("Mythical", 0.005, Some((0.1, 200))),
        ];
        assert_eq!(counted(&primal), ["Epic", "Legendary", "Mythical"]);
        let sacred = [rule("Epic", 0.94, None), rule("Legendary", 0.06, Some((0.02, 12)))];
        assert_eq!(counted(&sacred), ["Legendary"]);
        assert!(counted(&[]).is_empty());
    }

    /// The game's rule: a summon resets only its own rarity's count. A
    /// Legendary leaves the Epic count running.
    #[test]
    fn a_summon_resets_only_its_own_rarity() {
        let mut doc = SummonsDoc { rules: vec![ancient()], ..Default::default() };
        doc.counts.insert("Ancient".into(), [("Epic".into(), 5), ("Legendary".into(), 150)].into());
        doc.add(&[summon("Ancient", 1, "Rare"), summon("Ancient", 2, "Legendary")]);
        let c = &doc.counts["Ancient"];
        assert_eq!(c["Epic"], 7, "a Rare and a Legendary both count toward Epic");
        assert_eq!(c["Legendary"], 0);
        doc.add(&[summon("Ancient", 3, "Epic")]);
        assert_eq!(doc.counts["Ancient"]["Epic"], 0);
        assert_eq!(doc.counts["Ancient"]["Legendary"], 1);
        assert_eq!(doc.seen["Ancient"], 3);
        assert_eq!(doc.history[0].hero_id, 3, "newest first");
    }

    /// A counted rarity's summon keeps how many it took: the count it reset,
    /// itself included. An uncounted one keeps none.
    #[test]
    fn a_summon_keeps_the_count_it_took() {
        let mut doc = SummonsDoc { rules: vec![ancient()], ..Default::default() };
        doc.counts.insert("Ancient".into(), [("Epic".into(), 5), ("Legendary".into(), 150)].into());
        doc.add(&[summon("Ancient", 1, "Rare"), summon("Ancient", 2, "Legendary")]);
        assert_eq!(doc.history[0].took, Some(152), "the Rare counted too");
        assert_eq!(doc.history[1].took, None, "Rare is not counted");
        let back: Summon = serde_json::from_value(serde_json::json!({
            "atMs": 1, "kind": "Ancient", "heroId": 1, "typeId": 10, "rarity": "Epic"
        }))
        .unwrap();
        assert_eq!(back.took, None, "a summon stored before the field reads");
    }

    /// A kind that fell by n takes the newest n champions; an older new one
    /// (a reward) is left out.
    #[test]
    fn a_fallen_kind_takes_the_newest_champions() {
        let fresh = vec![(10, 1, "Rare".into()), (11, 2, "Epic".into()), (12, 3, "Rare".into())];
        let got = attribute(&[("Void".into(), 2)], &fresh, 5);
        assert_eq!(got.iter().map(|s| s.hero_id).collect::<Vec<_>>(), [11, 12]);
        assert!(got.iter().all(|s| s.kind == "Void" && !s.unsure));
        // Two kinds at once: split in order, every one unsure.
        let got = attribute(&[("Ancient".into(), 1), ("Void".into(), 2)], &fresh, 5);
        assert_eq!(
            got.iter().map(|s| s.kind.as_str()).collect::<Vec<_>>(),
            ["Ancient", "Void", "Void"]
        );
        assert!(got.iter().all(|s| s.unsure));
        // Fewer champions than shards: the ones there are.
        assert_eq!(attribute(&[("Void".into(), 5)], &fresh, 5).len(), 3);
    }

    /// A category that is not a rarity adds onto the one it draws (a Void
    /// Epic is an Epic, a featured Legendary a Legendary), in the game's order.
    #[test]
    fn categories_fold_onto_rarities() {
        let fold: BTreeMap<String, String> = [("VoidEpic".into(), "Epic".into())].into();
        let got = fold_chances(
            vec![
                ("Epic".into(), serde_json::json!(0.825)),
                ("VoidEpic".into(), serde_json::json!(0.15)),
                ("Mythical".into(), serde_json::json!(0.025)),
            ],
            &fold,
        );
        assert_eq!(got.iter().map(|r| r.rarity.as_str()).collect::<Vec<_>>(), ["Epic", "Mythical"]);
        assert!((got[0].chance - 0.975).abs() < 1e-9);
    }

    /// Each summon counts once toward its kind and once toward its rarity:
    /// the account's own rate.
    #[test]
    fn each_summon_counts_toward_its_rarity_rate() {
        let mut doc = SummonsDoc { rules: vec![ancient()], ..SummonsDoc::default() };
        doc.add(&[
            summon("Ancient", 1, "Rare"),
            summon("Ancient", 2, "Epic"),
            summon("Ancient", 3, "Rare"),
        ]);
        assert_eq!(doc.seen["Ancient"], 3);
        assert_eq!(doc.hits["Ancient"]["Rare"], 2);
        assert_eq!(doc.hits["Ancient"]["Epic"], 1);
    }

    /// Rules a read did not answer stay (Prism Crystals' event is over),
    /// without a price: nothing can be summoned by them now. The game's
    /// counts replace the app's.
    #[test]
    fn missing_rules_stay_and_game_counts_win() {
        let prism = ShardRules {
            kind: "Prism".into(),
            rules: vec![rule("Legendary", 0.06, Some((0.04, 20)))],
            game_counts: true,
            price: Some(1),
        };
        let mut doc = SummonsDoc { rules: vec![ancient(), prism.clone()], ..Default::default() };
        doc.take_rules(vec![ancient()], 7);
        assert_eq!(doc.rules.len(), 2, "Prism kept");
        assert_eq!(doc.rules[1].price, None, "its price went with its summon");
        assert_eq!(doc.rules_ms, Some(7), "the price changed");
        doc.take_rules(vec![ancient()], 8);
        assert_eq!(doc.rules_ms, Some(7), "nothing changed since");
        assert!(doc.game_counts("Prism") && !doc.game_counts("Ancient"));
        doc.counts.insert("Prism".into(), [("Legendary".into(), 3)].into());
        doc.add(&[summon("Prism", 1, "Epic")]);
        let game = [("Prism".into(), [("Legendary".into(), 9)].into())].into();
        doc.take_game_counts(&game);
        assert_eq!(doc.counts["Prism"]["Legendary"], 9);
        assert_eq!(doc.history.len(), 1, "the champion is kept");
    }

    /// The Prism Crystal price is the Prism rule's own: there while a read
    /// answers it, gone once a read no longer does.
    #[test]
    fn the_prism_price_is_the_prism_rules() {
        let kind = surface().summons.prism.kind.clone();
        let prism = ShardRules { kind, rules: vec![], game_counts: false, price: Some(250) };
        let mut doc = SummonsDoc { rules: vec![ancient(), prism.clone()], ..Default::default() };
        assert_eq!(doc.prism_price(), Some(250));
        doc.take_rules(vec![ancient()], 7);
        assert_eq!(doc.prism_price(), None);
        assert_eq!(SummonsDoc { rules: vec![ancient()], ..Default::default() }.prism_price(), None);
    }

    /// Nothing stored, and a value that does not decode, are an empty
    /// document; a stored one comes back as written.
    #[test]
    fn the_loader_takes_any_value() {
        assert_eq!(load(Value::Null), SummonsDoc::default());
        assert_eq!(load(serde_json::json!("junk")), SummonsDoc::default());
        let mut doc = SummonsDoc::default();
        doc.counts.insert("Legendary".into(), [("Legendary".into(), 9)].into());
        assert_eq!(load(serde_json::to_value(&doc).unwrap()), doc);
    }

    /// The bridge's rarity number is the SSOT order (1 = Common); a name
    /// stays a name.
    #[test]
    fn a_rarity_number_reads_as_its_name() {
        assert_eq!(rarity_of_row(&serde_json::json!({ "rarity": 1 })).as_deref(), Some("Common"));
        assert_eq!(rarity_of_row(&serde_json::json!({ "rarity": 4 })).as_deref(), Some("Epic"));
        assert_eq!(
            rarity_of_row(&serde_json::json!({ "rarity": "Rare" })).as_deref(),
            Some("Rare")
        );
        assert_eq!(rarity_of_row(&serde_json::json!({ "rarity": 0 })), None);
    }

    /// A raw field is read by name off `/context-inspect`'s `fields`.
    #[test]
    fn a_raw_field_reads_by_name() {
        let raw = serde_json::json!({ "fields": [
            { "name": "ShardTypeId", "i32": 1 }, { "name": "Count", "i32": 10 }
        ] });
        assert_eq!(raw_field(&raw, "Count"), Some(10));
        assert_eq!(raw_field(&raw, "Missing"), None);
    }

    /// A hook record settles a fall of the held count that waits for it;
    /// with nothing waiting it is remembered for the next check.
    #[test]
    fn a_hook_record_settles_a_waiting_fall() {
        let mut w = Watch {
            pending: vec![("Mystery".into(), 2)],
            pending_since: Some(Instant::now()),
            ..Watch::default()
        };
        note_hooked(&mut w, &summon("Mystery", 1, "Common"));
        assert_eq!(w.pending, [("Mystery".to_string(), 1)]);
        note_hooked(&mut w, &summon("Mystery", 2, "Common"));
        assert!(w.pending.is_empty() && w.pending_since.is_none());
        note_hooked(&mut w, &summon("Void", 3, "Rare"));
        assert_eq!(w.seen_by_hook["Void"], 1);
        assert!(w.hooked_ids.contains(&3));
    }
}

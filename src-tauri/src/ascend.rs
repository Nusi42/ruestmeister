//! Ascension with potions (`docs/farm-spec.md`, "Ascension"): what each step
//! costs (READ) and the step itself (WRITE: refuse, send, read back). The
//! command, its arguments and where a step's cost sits are SSOT
//! `leveling.ascend`. Until `driven` is true the write refuses every ask.

use std::collections::BTreeMap;

use appconfig::{app_messages, UiMsg};
use gamelink::surface::surface;
use gamelink::{GameLink, LinkError};
use serde::Deserialize;
use serde_json::Value;
use tauri::State;

/// A step's cost: the game's resource id → amount.
pub type Cost = BTreeMap<String, i64>;

/// The steps of one champion's base type, from ascension 0: step `a` costs
/// what going from ascension `a` to `a + 1` takes. Her top ascension is the
/// number of steps. A bridge that stops answering is an error, never a
/// shorter list: that would read as a champion already at her top.
async fn steps_of(link: &GameLink, base: i64) -> Result<Vec<Cost>, String> {
    let s = surface();
    let mut out = Vec::new();
    for a in 0..s.static_data.hero_type.max_grade {
        let path = format!(
            "{}.{}.{}.{}",
            s.static_data.hero_type_by_id_path,
            base + a,
            s.leveling.ascend.materials_field,
            s.price.raw_values
        );
        let raw = match link.appmodel_inspect(&path).await {
            Ok(raw) => raw,
            // The type has no such step.
            Err(LinkError::Rejected { .. }) => break,
            Err(e) => return Err(appconfig::link_rejection(e)),
        };
        let cost = cost_of(&raw);
        if cost.is_empty() {
            break;
        }
        out.push(cost);
    }
    Ok(out)
}

/// A Resources dictionary dump as id → amount; zero amounts left out.
fn cost_of(raw: &Value) -> Cost {
    raw.get("entries")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|e| {
            let n = e.get("value")?.as_f64()?.round() as i64;
            if n <= 0 {
                return None;
            }
            Some((e.get("key")?.as_str()?.to_owned(), n))
        })
        .collect()
}

/// READ — the ascension steps of each of these champion types (any variant
/// of a type answers for its base): base type id → steps from ascension 0.
#[tauri::command]
pub async fn ascend_costs(
    link: State<'_, GameLink>,
    type_ids: Vec<i64>,
) -> Result<BTreeMap<i64, Vec<Cost>>, String> {
    let kit = &surface().battle.skill_kit;
    let mut out = BTreeMap::new();
    for id in type_ids {
        let base = kit.base_type(id);
        if let std::collections::btree_map::Entry::Vacant(e) = out.entry(base) {
            e.insert(steps_of(&link, base).await?);
        }
    }
    Ok(out)
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AscendAsk {
    pub hero_id: i64,
    /// The ascension she reaches: her next one.
    pub to: i64,
}

/// One champion as the ascension reads her.
struct Hero {
    grade: i64,
    ascension: i64,
}

async fn hero(link: &GameLink, id: i64) -> Result<Option<(i64, Hero)>, String> {
    let rows = link.champions_rows(&[id]).await.map_err(appconfig::link_rejection)?;
    let kit = &surface().battle.skill_kit;
    Ok(rows.first().and_then(|r| {
        let type_id = r.get("typeId")?.as_i64()?;
        let grade = r.get("grade")?.as_i64()?;
        Some((kit.base_type(type_id), Hero { grade, ascension: type_id - kit.base_type(type_id) }))
    }))
}

/// Why this step is not sent, or None. `steps`: her type's, from 0.
fn refusal(
    ask: &AscendAsk,
    h: &Hero,
    steps: &[Cost],
    held: &BTreeMap<String, f64>,
    driven: bool,
) -> Option<UiMsg> {
    let next = h.ascension + 1;
    if ask.to != next {
        return Some(
            UiMsg::new(app_messages::ASCEND_NOT_NEXT).with("now", h.ascension).with("next", next),
        );
    }
    let Some(cost) = steps.get(h.ascension as usize) else {
        return Some(UiMsg::new(app_messages::ASCEND_AT_TOP));
    };
    let from = surface().static_data.hero_type.ascend_from_grade;
    if h.grade < next || h.grade < from {
        return Some(
            UiMsg::new(app_messages::ASCEND_RANK_LOW)
                .with("next", next)
                .with("rank", next.max(from)),
        );
    }
    if cost.iter().any(|(id, n)| held.get(id).copied().unwrap_or(0.0) < *n as f64) {
        return Some(UiMsg::new(app_messages::ASCEND_SHORT));
    }
    (!driven).then(|| UiMsg::new(app_messages::ASCEND_NOT_DRIVEN))
}

/// Ascends one champion one step. Refused (a `UiMsg` rejection) before
/// anything is sent when the game would refuse it or the potions are short;
/// answers once she reads at the new ascension.
#[tauri::command]
pub async fn champion_ascend(
    link: State<'_, GameLink>,
    account: String,
    job: AscendAsk,
) -> Result<(), String> {
    crate::playing(&link, &account).await?;
    ascend(&link, &job).await
}

async fn ascend(link: &GameLink, ask: &AscendAsk) -> Result<(), String> {
    let a = &surface().leveling.ascend;
    let Some((base, h)) = hero(link, ask.hero_id).await? else {
        return Err(UiMsg::new(app_messages::RANK_UP_HERO_GONE)
            .with("id", ask.hero_id)
            .into_rejection());
    };
    let steps = steps_of(link, base).await?;
    let held = crate::resource_ids_of(link).await?;
    if let Some(no) = refusal(ask, &h, &steps, &held, a.driven) {
        return Err(no.into_rejection());
    }
    // The command's number is how many steps she ascends, not the ascension
    // she reaches: always one, the step `refusal` just checked.
    let specs = format!("i:{};i:1", ask.hero_id);
    link.game_command_specs(&a.command, &specs).await.map_err(appconfig::link_rejection)?;
    crate::leveling::read_back(|| async move {
        Ok(hero(link, ask.hero_id).await?.filter(|(_, now)| now.ascension >= ask.to).map(|_| ()))
    })
    .await?
    .ok_or_else(|| UiMsg::new(app_messages::ASCEND_DID_NOT_CHANGE).into_rejection())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn steps() -> Vec<Cost> {
        // Made-up: each step one more Orb_TestLow.
        (1..=4).map(|n| BTreeMap::from([("Orb_TestLow".to_owned(), n)])).collect()
    }
    fn key(to: i64, grade: i64, ascension: i64, potions: f64, driven: bool) -> Option<String> {
        let held = BTreeMap::from([("Orb_TestLow".to_owned(), potions)]);
        refusal(&AscendAsk { hero_id: 1, to }, &Hero { grade, ascension }, &steps(), &held, driven)
            .map(|u| u.key)
    }

    #[test]
    fn a_step_the_game_takes_passes() {
        assert_eq!(key(1, 3, 0, 1.0, true), None);
        assert_eq!(key(3, 3, 2, 9.0, true), None);
    }

    #[test]
    fn what_the_game_would_refuse_is_never_sent() {
        let s = |k: &str| Some(k.to_owned());
        // One step at a time.
        assert_eq!(key(2, 6, 0, 9.0, true), s(app_messages::ASCEND_NOT_NEXT));
        // Never past the rank, none below the lowest ascending rank.
        assert_eq!(key(3, 2, 2, 9.0, true), s(app_messages::ASCEND_RANK_LOW));
        assert_eq!(key(1, 1, 0, 9.0, true), s(app_messages::ASCEND_RANK_LOW));
        // Her type lists no fifth step.
        assert_eq!(key(5, 6, 4, 9.0, true), s(app_messages::ASCEND_AT_TOP));
        assert_eq!(key(2, 6, 1, 1.0, true), s(app_messages::ASCEND_SHORT));
        // Not driven live yet: refused last, once all else passes.
        assert_eq!(key(1, 3, 0, 1.0, false), s(app_messages::ASCEND_NOT_DRIVEN));
    }

    #[test]
    fn a_dictionary_dump_reads_as_a_cost() {
        let raw = serde_json::json!({"entries": [
            {"key": "Orb_SpiritMid", "value": 4}, {"key": "Orb_ArcaneMid", "value": 3.0},
            {"key": "Silver", "value": 0}
        ]});
        let c = cost_of(&raw);
        assert_eq!(c.get("Orb_SpiritMid"), Some(&4));
        assert_eq!(c.get("Orb_ArcaneMid"), Some(&3));
        assert!(!c.contains_key("Silver"));
    }
}

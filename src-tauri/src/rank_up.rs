//! WRITE — ranks a champion up (`docs/farm-spec.md`, P3): refuse, send, read
//! back. Every rule the game would refuse on is checked here first, right
//! before the write: a refused rank-up raises the game's error box and leaves
//! the client poisoned (MEMORY.md), so the check is not optional. The
//! command and how its request is built are SSOT `leveling.rankUp`.

use std::collections::{BTreeMap, HashSet};

use appconfig::{app_messages, UiMsg};
use gamelink::surface::surface;
use gamelink::GameLink;
use serde::Deserialize;
use serde_json::Value;
use tauri::State;

/// One rank-up, as the farm planner names it (`RankJob`).
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RankUpAsk {
    pub hero_id: i64,
    pub to_grade: i64,
    pub materials: Vec<i64>,
    pub chickens: i64,
}

/// What a roster row says about one champion (the bridge's `/champions`).
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Champ {
    pub id: i64,
    pub grade: i64,
    pub level: i64,
    /// XP inside the current level.
    pub xp: i64,
    pub locked: bool,
    /// The pieces worn: slot and piece id.
    pub worn: Vec<(i64, i64)>,
    /// Wears a relic. Only gear is taken off, not relics.
    pub relic: bool,
}

fn champ_of(row: &Value) -> Option<Champ> {
    let int = |k: &str| row.get(k).and_then(Value::as_i64);
    Some(Champ {
        id: int("id")?,
        grade: int("grade")?,
        level: int("level")?,
        xp: int("xp").unwrap_or(0),
        locked: row.get("locked").and_then(Value::as_bool).unwrap_or(false),
        worn: worn_of(row),
        relic: row.get("relic").is_some_and(Value::is_object),
    })
}

/// The pieces a roster row wears, as (slot, piece id).
fn worn_of(row: &Value) -> Vec<(i64, i64)> {
    let worn = row.get("artifacts").and_then(Value::as_object);
    worn.into_iter().flatten().filter_map(|(k, v)| Some((k.parse().ok()?, v.as_i64()?))).collect()
}

/// Why the game would refuse this rank-up (or the run may not make it), or
/// None. `allowed` is what the run's confirm dialog showed; a material
/// outside it is never used up. Team and Keep marks are the app's and are
/// already out of `allowed`.
/// `chickens_held` counts the chickens of the target's own rank.
fn refusal(
    ask: &RankUpAsk,
    champs: &[Champ],
    allowed: &HashSet<i64>,
    materials_by_rank: &BTreeMap<i64, i64>,
    silver_by_rank: &BTreeMap<i64, i64>,
    silver: f64,
    chickens_held: i64,
) -> Option<UiMsg> {
    let find = |id: i64| champs.iter().find(|c| c.id == id);
    let gone = |id: i64| Some(UiMsg::new(app_messages::RANK_UP_HERO_GONE).with("id", id));
    let Some(target) = find(ask.hero_id) else { return gone(ask.hero_id) };
    let ht = &surface().static_data.hero_type;
    let top = materials_by_rank.keys().max().copied().unwrap_or(ht.max_grade);
    if target.grade >= top {
        return Some(UiMsg::new(app_messages::RANK_UP_AT_TOP));
    }
    if ask.to_grade != target.grade + 1 {
        return Some(
            UiMsg::new(app_messages::RANK_UP_NOT_NEXT)
                .with("grade", target.grade)
                .with("next", target.grade + 1),
        );
    }
    let top_level = ht.max_level_for(target.grade);
    if target.level < top_level {
        return Some(
            UiMsg::new(app_messages::RANK_UP_NOT_AT_MAX_LEVEL)
                .with("level", target.level)
                .with("top", top_level),
        );
    }
    let need = materials_by_rank.get(&ask.to_grade).copied().unwrap_or(0);
    let got = ask.materials.len() as i64 + ask.chickens;
    if ask.chickens < 0 || got != need {
        return Some(
            UiMsg::new(app_messages::RANK_UP_WRONG_COUNT).with("need", need).with("got", got),
        );
    }
    if ask.chickens > chickens_held {
        return Some(
            UiMsg::new(app_messages::RANK_UP_CHICKENS_SHORT)
                .with("need", ask.chickens)
                .with("rank", target.grade)
                .with("have", chickens_held),
        );
    }
    if let Some(no) = unfit(target.id, &ask.materials, champs, allowed, Some(target.grade)) {
        return Some(no);
    }
    let cost = silver_by_rank.get(&ask.to_grade).copied().unwrap_or(0);
    if silver < cost as f64 {
        return Some(
            UiMsg::new(app_messages::RANK_UP_SILVER_SHORT)
                .with("need", cost)
                .with("have", silver.floor() as i64),
        );
    }
    None
}

/// Why one of `materials` may not be used up on champion `target`, or None.
/// `grade`: the rank each must have; None takes any.
pub(crate) fn unfit(
    target: i64,
    materials: &[i64],
    champs: &[Champ],
    allowed: &HashSet<i64>,
    grade: Option<i64>,
) -> Option<UiMsg> {
    let mut seen = HashSet::new();
    for &id in materials {
        let m = champs.iter().find(|c| c.id == id);
        let reason = if id == target {
            "the-target"
        } else if !seen.insert(id) {
            "listed-twice"
        } else if m.is_none() {
            return Some(UiMsg::new(app_messages::RANK_UP_HERO_GONE).with("id", id));
        } else if !allowed.contains(&id) {
            "not-confirmed"
        } else if m.is_some_and(|m| grade.is_some_and(|g| g != m.grade)) {
            "wrong-rank"
        } else if m.is_some_and(|m| m.locked) {
            "locked"
        } else if m.is_some_and(|m| m.relic) {
            "wearing-relic"
        } else {
            continue;
        };
        return Some(
            UiMsg::new(app_messages::RANK_UP_MATERIAL_UNFIT).with("id", id).with("reason", reason),
        );
    }
    None
}

/// Why the pieces in `slots` would not fit in the storage, or None. The
/// storage holds artifacts and accessories apart, each with its own limit;
/// `loose` is how many of each lie in it now.
fn no_room(slots: &[i64], loose: (i64, i64)) -> Option<UiMsg> {
    let s = surface();
    let acc = slots.iter().filter(|&&k| is_accessory(k)).count() as i64;
    let over =
        |have: i64, add: i64, cap: u32| if add > 0 { have + add - i64::from(cap) } else { 0 };
    let gear_over = over(loose.0, slots.len() as i64 - acc, s.equip.capacity);
    let acc_over = over(loose.1, acc, s.equip.accessory_capacity);
    if gear_over > 0 {
        return Some(UiMsg::new(app_messages::EQUIP_NO_ROOM_ARTIFACTS).with("free", gear_over));
    }
    (acc_over > 0)
        .then(|| UiMsg::new(app_messages::EQUIP_NO_ROOM_ACCESSORIES).with("free", acc_over))
}

fn is_accessory(slot: i64) -> bool {
    surface().artifacts.accessory_slots.iter().any(|&a| i64::from(a) == slot)
}

/// How many artifacts and accessories nobody wears. Pieces still in the
/// inbox take no room in the storage.
async fn loose_gear(link: &GameLink) -> Result<(i64, i64), String> {
    let all = link.artifacts_raw().await.map_err(appconfig::link_rejection)?;
    let roster = link.champions_raw().await.map_err(appconfig::link_rejection)?;
    let list = |v: &Value, k: &str| v.get(k).and_then(Value::as_array).cloned().unwrap_or_default();
    let pieces = list(&all, "artifacts");
    if pieces.is_empty() {
        return Err("the gear storage could not be read".to_owned());
    }
    let worn: HashSet<i64> =
        list(&roster, "champions").iter().flat_map(worn_of).map(|(_, id)| id).collect();
    let (mut gear, mut acc) = (0, 0);
    for p in &pieces {
        let int = |k: &str| p.get(k).and_then(Value::as_i64).unwrap_or(0);
        let inbox = p.get("inbox").and_then(Value::as_bool).unwrap_or(false);
        if inbox || worn.contains(&int("id")) {
            continue;
        }
        if is_accessory(int("kindId")) {
            acc += 1;
        } else {
            gear += 1;
        }
    }
    Ok((gear, acc))
}

/// Takes all gear off the materials and waits until none is worn. The game
/// refuses a material that wears gear (SSOT `_rankUpComment`).
pub(crate) async fn take_gear_off(link: &GameLink, materials: &[&Champ]) -> Result<(), String> {
    let geared: Vec<&&Champ> = materials.iter().filter(|c| !c.worn.is_empty()).collect();
    if geared.is_empty() {
        return Ok(());
    }
    let slots: Vec<i64> = geared.iter().flat_map(|c| c.worn.iter().map(|w| w.0)).collect();
    if let Some(no) = no_room(&slots, loose_gear(link).await?) {
        return Err(no.into_rejection());
    }
    let s = surface();
    for c in &geared {
        let pieces = c.worn.iter().map(|w| w.1.to_string()).collect::<Vec<_>>().join(",");
        let specs = format!("i:{};new:{}(ints:{pieces})", c.id, s.relics.int_list_type);
        link.game_command_specs(&s.equip.deactivate_many_command, &specs)
            .await
            .map_err(appconfig::link_rejection)?;
    }
    let ids: Vec<i64> = geared.iter().map(|c| c.id).collect();
    let ids = &ids;
    crate::leveling::read_back(|| async move {
        Ok(rows(link, ids).await?.iter().all(|c| c.worn.is_empty()).then_some(()))
    })
    .await?
    .ok_or_else(|| UiMsg::new(app_messages::RANK_UP_GEAR_STAYED).into_rejection())
}

pub(crate) async fn rows(link: &GameLink, ids: &[i64]) -> Result<Vec<Champ>, String> {
    let rows = link.champions_rows(ids).await.map_err(appconfig::link_rejection)?;
    Ok(rows.iter().filter_map(champ_of).collect())
}

/// Ranks one champion up with champion materials and chickens. Gear a
/// material wears goes back to the storage first. Refused (a `UiMsg`
/// rejection) before anything is sent when the game or the run would not
/// allow it; answers once the champion reads at the new rank.
#[tauri::command]
pub async fn champion_rank_up(
    link: State<'_, GameLink>,
    account: String,
    job: RankUpAsk,
    allowed: Vec<i64>,
) -> Result<(), String> {
    crate::playing(&link, &account).await?;
    rank_up(&link, &job, &allowed.into_iter().collect()).await
}

async fn rank_up(link: &GameLink, ask: &RankUpAsk, allowed: &HashSet<i64>) -> Result<(), String> {
    let s = surface();
    let r = &s.leveling.rank_up;
    let ids: Vec<i64> = std::iter::once(ask.hero_id).chain(ask.materials.iter().copied()).collect();
    let champs = rows(link, &ids).await?;
    let (materials_by_rank, silver_by_rank) = crate::leveling::rank_tables(link).await?;
    let silver = crate::leveling::account_silver(link).await.unwrap_or(0) as f64;
    // A chicken stands in for a champion of the target's own rank; none for ★1.
    let grade = champs.iter().find(|c| c.id == ask.hero_id).map_or(0, |c| c.grade);
    let chicken = s.leveling.chicken_items.get(&grade.to_string());
    let chickens_held = match (chicken, ask.chickens > 0) {
        (Some(item), true) => crate::leveling::item_count(link, item).await?,
        _ => 0,
    };
    if let Some(no) =
        refusal(ask, &champs, allowed, &materials_by_rank, &silver_by_rank, silver, chickens_held)
    {
        return Err(no.into_rejection());
    }
    // The item's number, from the game's own enum: the array takes numbers.
    let chicken_no = match chicken.filter(|_| ask.chickens > 0) {
        Some(item) => crate::leveling::item_number(link, item).await?,
        None => 0,
    };

    let materials: Vec<&Champ> = champs.iter().filter(|c| ask.materials.contains(&c.id)).collect();
    take_gear_off(link, &materials).await?;

    // The request's item list and its chicken array are built as held
    // objects — the spec language cannot build a list of DTOs in one go.
    let list = GameLink::hold_name("rankUpItems");
    let items = GameLink::hold_name("rankUpChickens");
    let mats = ask.materials.iter().map(i64::to_string).collect::<Vec<_>>().join(",");
    let size = format!("l:{}", ask.chickens);
    let sent = async {
        link.call_new_held(&r.item_list_type, None, None, None, Some(&list), None).await?;
        link.call_new_held(&r.item_array_type, Some(&size), None, None, Some(&items), None).await?;
        for slot in 0..ask.chickens {
            let set = format!("i:{slot};i:{chicken_no}");
            link.call_held(&items, Some("set_Item"), Some(&set), None, None).await?;
        }
        let item = format!(
            "new:{}(){{{}=i:{};{}=ints:{mats};{}=dp:@held:{items}|}}",
            r.item_dto, r.target_field, ask.hero_id, r.materials_field, r.chickens_field
        );
        link.call_held(&list, Some("Add"), Some(&item), None, None).await?;
        let dto = format!(
            "new:{}(){{{}=dp:@held:{list}|;{}=b:false}}",
            r.dto, r.items_field, r.deactivate_field
        );
        link.game_command_specs(&r.command, &dto).await
    }
    .await;
    let _ = link.held_drop(&list).await;
    let _ = link.held_drop(&items).await;
    sent.map_err(appconfig::link_rejection)?;

    crate::leveling::read_back(|| async move {
        let now = rows(link, &[ask.hero_id]).await?;
        Ok(now.first().is_some_and(|c| c.grade == ask.to_grade).then_some(()))
    })
    .await?
    .ok_or_else(|| UiMsg::new(app_messages::RANK_UP_DID_NOT_CHANGE).into_rejection())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn champ(id: i64, grade: i64, level: i64) -> Champ {
        Champ { id, grade, level, xp: 0, locked: false, worn: Vec::new(), relic: false }
    }
    fn tables() -> (BTreeMap<i64, i64>, BTreeMap<i64, i64>) {
        (
            [(2, 1), (3, 2), (4, 3), (5, 4), (6, 5)].into(),
            [(2, 1_500), (3, 4_000), (4, 9_600), (5, 22_400), (6, 35_200)].into(),
        )
    }
    fn ask(hero_id: i64, to_grade: i64, materials: &[i64], chickens: i64) -> RankUpAsk {
        RankUpAsk { hero_id, to_grade, materials: materials.to_vec(), chickens }
    }
    /// The message key a refusal carries, or None.
    fn key(a: &RankUpAsk, champs: &[Champ], allowed: &[i64], silver: f64) -> Option<String> {
        held(a, champs, allowed, silver, 0)
    }
    /// The same, with `chickens` of the target's rank held.
    fn held(
        a: &RankUpAsk,
        champs: &[Champ],
        allowed: &[i64],
        silver: f64,
        chickens: i64,
    ) -> Option<String> {
        let (m, s) = tables();
        refusal(a, champs, &allowed.iter().copied().collect(), &m, &s, silver, chickens)
            .map(|u| u.key)
    }

    #[test]
    fn a_ready_rank_up_passes() {
        let c = [champ(1, 2, 20), champ(2, 2, 1), champ(3, 2, 5)];
        assert_eq!(key(&ask(1, 3, &[2, 3], 0), &c, &[2, 3], 5_000.0), None);
    }

    #[test]
    fn the_target_is_checked() {
        let c = [champ(1, 2, 19), champ(2, 2, 1), champ(6, 6, 60)];
        assert_eq!(
            key(&ask(9, 3, &[2], 0), &c, &[2], 9e9),
            Some(app_messages::RANK_UP_HERO_GONE.to_owned())
        );
        assert_eq!(
            key(&ask(6, 7, &[], 5), &c, &[], 9e9),
            Some(app_messages::RANK_UP_AT_TOP.to_owned())
        );
        assert_eq!(
            key(&ask(1, 4, &[2], 0), &c, &[2], 9e9),
            Some(app_messages::RANK_UP_NOT_NEXT.to_owned())
        );
        assert_eq!(
            key(&ask(1, 3, &[2, 2], 0), &c, &[2], 9e9),
            Some(app_messages::RANK_UP_NOT_AT_MAX_LEVEL.to_owned())
        );
    }

    #[test]
    fn the_materials_are_checked() {
        let mut locked = champ(4, 2, 1);
        locked.locked = true;
        let mut geared = champ(5, 2, 1);
        geared.worn = vec![(1, 70)];
        let mut relic = champ(6, 2, 1);
        relic.relic = true;
        let c = [champ(1, 2, 20), champ(2, 2, 1), champ(3, 1, 10), locked, geared, relic];
        let all = [2, 3, 4, 5, 6];
        let unfit = Some(app_messages::RANK_UP_MATERIAL_UNFIT.to_owned());
        assert_eq!(
            key(&ask(1, 3, &[2], 0), &c, &all, 9e9),
            Some(app_messages::RANK_UP_WRONG_COUNT.to_owned())
        );
        assert_eq!(key(&ask(1, 3, &[2, 1], 0), &c, &all, 9e9), unfit);
        assert_eq!(key(&ask(1, 3, &[2, 2], 0), &c, &all, 9e9), unfit);
        assert_eq!(key(&ask(1, 3, &[2, 3], 0), &c, &all, 9e9), unfit);
        assert_eq!(key(&ask(1, 3, &[2, 4], 0), &c, &all, 9e9), unfit);
        // Gear is taken off; a relic would be lost.
        assert_eq!(key(&ask(1, 3, &[2, 5], 0), &c, &all, 9e9), None);
        assert_eq!(key(&ask(1, 3, &[2, 6], 0), &c, &all, 9e9), unfit);
        assert_eq!(key(&ask(1, 3, &[2, 4], 0), &c, &[2], 9e9), unfit);
        assert_eq!(
            key(&ask(1, 3, &[2, 9], 0), &c, &[2, 9], 9e9),
            Some(app_messages::RANK_UP_HERO_GONE.to_owned())
        );
    }

    #[test]
    fn gear_goes_to_the_storage_only_while_it_fits() {
        let e = &surface().equip;
        let (gear, acc) = (i64::from(e.capacity), i64::from(e.accessory_capacity));
        let ring = i64::from(surface().artifacts.accessory_slots[0]);
        let key = |slots: &[i64], loose| no_room(slots, loose).map(|u| u.key);
        assert_eq!(key(&[1, 2, ring], (gear - 2, acc - 1)), None);
        assert_eq!(
            key(&[1, 2], (gear - 1, 0)),
            Some(app_messages::EQUIP_NO_ROOM_ARTIFACTS.to_owned())
        );
        assert_eq!(
            key(&[ring], (0, acc)),
            Some(app_messages::EQUIP_NO_ROOM_ACCESSORIES.to_owned())
        );
        // A full pool that takes nothing new stops nothing.
        assert_eq!(key(&[1], (0, acc + 5)), None);
    }

    #[test]
    fn chickens_and_silver_are_checked() {
        let c = [champ(1, 2, 20), champ(2, 2, 1)];
        let short = Some(app_messages::RANK_UP_CHICKENS_SHORT.to_owned());
        assert_eq!(held(&ask(1, 3, &[2], 1), &c, &[2], 9e9, 0), short);
        assert_eq!(held(&ask(1, 3, &[2], 1), &c, &[2], 9e9, 1), None);
        assert_eq!(held(&ask(1, 3, &[], 2), &c, &[], 9e9, 1), short);
        assert_eq!(held(&ask(1, 3, &[], 2), &c, &[], 9e9, 2), None);
        let c = [champ(1, 2, 20), champ(2, 2, 1), champ(3, 2, 1)];
        assert_eq!(
            key(&ask(1, 3, &[2, 3], 0), &c, &[2, 3], 3_999.0),
            Some(app_messages::RANK_UP_SILVER_SHORT.to_owned())
        );
    }

    #[test]
    fn a_roster_row_reads_its_gear_and_lock() {
        let row = serde_json::json!({"id": 7, "grade": 2, "level": 20, "locked": true, "artifacts": {"1": 5}, "relic": {"id": 3}});
        assert_eq!(
            champ_of(&row),
            Some(Champ {
                id: 7,
                grade: 2,
                level: 20,
                xp: 0,
                locked: true,
                worn: vec![(1, 5)],
                relic: true
            })
        );
        let bare = serde_json::json!({"id": 8, "grade": 1, "level": 1, "artifacts": {}});
        let bare = champ_of(&bare).unwrap();
        assert!(bare.worn.is_empty() && !bare.relic);
    }

    /// LIVE, WRITES: ranks a champion up, using up MATERIALS. By hand only:
    /// `HERO=<id> TO=<rank> MATERIALS=<id,id> CHICKENS=<n> cargo test -p ruestmeister --lib rank_up::tests::live_rank_up -- --ignored --nocapture`
    #[tokio::test]
    #[ignore = "writes to the live game"]
    async fn live_rank_up() {
        let link = GameLink::localhost(appconfig::DEFAULT_BRIDGE_PORT);
        let num = |k: &str| std::env::var(k).ok().and_then(|v| v.parse().ok()).unwrap_or(0);
        let materials: Vec<i64> = std::env::var("MATERIALS")
            .unwrap_or_default()
            .split(',')
            .filter_map(|s| s.trim().parse().ok())
            .collect();
        let ask = RankUpAsk {
            hero_id: num("HERO"),
            to_grade: num("TO"),
            materials: materials.clone(),
            chickens: num("CHICKENS"),
        };
        match rank_up(&link, &ask, &materials.into_iter().collect()).await {
            Ok(()) => println!("ranked up"),
            Err(e) => println!("refused: {e}"),
        }
    }
}

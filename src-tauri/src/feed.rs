//! WRITE — levels a champion up by using up other champions, the Tavern's
//! level-up (`docs/farm-spec.md`, "XP food"): refuse, send, read back. The
//! command and how its request is built are SSOT `leveling.feed`. Checked
//! here first: the game takes food past the rank's top level and drops its
//! XP, and a refused request poisons the client (MEMORY.md).

use std::collections::{BTreeMap, HashSet};

use appconfig::{app_messages, UiMsg};
use gamelink::surface::surface;
use gamelink::GameLink;
use serde::Deserialize;
use tauri::State;

use crate::rank_up::{rows, take_gear_off, unfit, Champ};

/// One feeding: the champion leveled, and the champions used up.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FeedAsk {
    pub hero_id: i64,
    pub food: Vec<i64>,
}

/// The game's tables a feeding is checked against, each by rank.
struct Tables {
    /// XP from level L to L+1 at index L−1.
    to_next: BTreeMap<i64, Vec<i64>>,
    /// XP a champion gives as food, at level − 1.
    food_xp: BTreeMap<i64, Vec<i64>>,
    food_silver: BTreeMap<i64, i64>,
}

impl Tables {
    fn gives(&self, c: &Champ) -> i64 {
        let at = (c.level.max(1) - 1) as usize;
        self.food_xp.get(&c.grade).and_then(|r| r.get(at)).copied().unwrap_or(0)
    }
}

/// Why this feeding is not sent, or None. `allowed`: what the run's confirm
/// dialog showed; nobody else is used up.
fn refusal(
    ask: &FeedAsk,
    champs: &[Champ],
    allowed: &HashSet<i64>,
    t: &Tables,
    silver: i64,
) -> Option<UiMsg> {
    let Some(target) = champs.iter().find(|c| c.id == ask.hero_id) else {
        return Some(UiMsg::new(app_messages::RANK_UP_HERO_GONE).with("id", ask.hero_id));
    };
    let top = surface().static_data.hero_type.max_level_for(target.grade);
    if target.level >= top {
        return Some(UiMsg::new(app_messages::BREW_AT_TOP).with("top", top));
    }
    if let Some(no) = unfit(target.id, &ask.food, champs, allowed, None) {
        return Some(no);
    }
    let food: Vec<&Champ> = champs.iter().filter(|c| ask.food.contains(&c.id)).collect();
    let need = crate::leveling::xp_to_top(&t.to_next, target.grade, target.level, target.xp);
    let total: i64 = food.iter().map(|c| t.gives(c)).sum();
    let least = food.iter().map(|c| t.gives(c)).min().unwrap_or(0);
    // No food, or food the table does not know, would be used up for nothing.
    if least <= 0 || total - least >= need {
        return Some(UiMsg::new(app_messages::FEED_WASTED).with("count", food.len() as i64));
    }
    let cost: i64 = food.iter().filter_map(|c| t.food_silver.get(&c.grade)).sum();
    (silver < cost).then(|| {
        UiMsg::new(app_messages::FEED_SILVER_SHORT).with("need", cost).with("have", silver)
    })
}

/// Feeds champions to a champion. Gear the food wears goes back to the
/// storage first. Refused (a `UiMsg` rejection) before anything is sent when
/// the game or the run would not allow it; answers once the champion reads
/// changed.
#[tauri::command]
pub async fn champion_feed(
    link: State<'_, GameLink>,
    account: String,
    job: FeedAsk,
    allowed: Vec<i64>,
) -> Result<(), String> {
    crate::playing(&link, &account).await?;
    feed(&link, &job, &allowed.into_iter().collect()).await
}

async fn feed(link: &GameLink, ask: &FeedAsk, allowed: &HashSet<i64>) -> Result<(), String> {
    let l = &surface().leveling;
    let ids: Vec<i64> = std::iter::once(ask.hero_id).chain(ask.food.iter().copied()).collect();
    let champs = rows(link, &ids).await?;
    let (food_xp, food_silver) = crate::leveling::food_tables(link).await?;
    let tables = Tables { to_next: crate::leveling::xp_table(link).await?, food_xp, food_silver };
    let silver = crate::leveling::account_silver(link).await.unwrap_or(0);
    if let Some(no) = refusal(ask, &champs, allowed, &tables, silver) {
        return Err(no.into_rejection());
    }
    let food: Vec<&Champ> = champs.iter().filter(|c| ask.food.contains(&c.id)).collect();
    take_gear_off(link, &food).await?;

    let mut before = champs.iter().find(|c| c.id == ask.hero_id).map(|c| (c.level, c.xp));
    for batch in ask.food.chunks(l.feed.most.max(1)) {
        before = send(link, ask.hero_id, batch, before).await?;
    }
    Ok(())
}

/// Sends one batch and waits until the champion no longer reads `before`;
/// answers her level and XP then.
async fn send(
    link: &GameLink,
    hero_id: i64,
    food: &[i64],
    before: Option<(i64, i64)>,
) -> Result<Option<(i64, i64)>, String> {
    let l = &surface().leveling;
    let items = GameLink::hold_name("feedItems");
    let list = food.iter().map(i64::to_string).collect::<Vec<_>>().join(",");
    let sent = async {
        link.call_new_held(&l.rank_up.item_array_type, Some("l:0"), None, None, Some(&items), None)
            .await?;
        let specs = format!("i:{};ints:{list};dp:@held:{items}|;b:false;b:false", hero_id);
        link.game_command_specs(&l.feed.command, &specs).await
    }
    .await;
    let _ = link.held_drop(&items).await;
    sent.map_err(appconfig::link_rejection)?;

    crate::leveling::read_back(|| async move {
        let now = rows(link, &[hero_id]).await?.first().map(|c| (c.level, c.xp));
        Ok((now.is_some() && now != before).then_some(now))
    })
    .await?
    .ok_or_else(|| UiMsg::new(app_messages::FEED_DID_NOT_CHANGE).into_rejection())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Made-up tables: 1,000 XP a level, a rank r champion gives r × 1,000.
    fn tables() -> Tables {
        Tables {
            to_next: (1..=6).map(|r| (r, vec![1_000; (r * 10 - 1) as usize])).collect(),
            food_xp: (1..=6).map(|r| (r, vec![r * 1_000; (r * 10) as usize])).collect(),
            food_silver: (1..=6).map(|r| (r, r * 100)).collect(),
        }
    }
    fn champ(id: i64, grade: i64, level: i64) -> Champ {
        Champ { id, grade, level, xp: 0, locked: false, worn: Vec::new(), relic: false }
    }
    fn key(hero_id: i64, food: &[i64], champs: &[Champ], silver: i64) -> Option<String> {
        let ask = FeedAsk { hero_id, food: food.to_vec() };
        refusal(&ask, champs, &[1, 2, 3, 4].into(), &tables(), silver).map(|u| u.key)
    }

    #[test]
    fn food_that_still_counts_passes() {
        let c = [champ(1, 2, 18), champ(2, 1, 1), champ(3, 2, 1)];
        // 2,000 XP to the top: the ★2 covers it, the ★1 half of it.
        assert_eq!(key(1, &[3], &c, 200), None);
        assert_eq!(key(1, &[2], &c, 100), None);
    }

    #[test]
    fn what_the_game_or_the_run_would_not_take_is_refused() {
        let mut locked = champ(4, 1, 1);
        locked.locked = true;
        let c = [champ(1, 2, 18), champ(2, 1, 1), champ(3, 2, 1), locked, champ(5, 1, 1)];
        let s = |k: &str| Some(k.to_owned());
        assert_eq!(key(9, &[2], &c, 900), s(app_messages::RANK_UP_HERO_GONE));
        assert_eq!(key(1, &[9], &c, 900), s(app_messages::RANK_UP_HERO_GONE));
        for food in [[1], [4], [5]] {
            assert_eq!(key(1, &food, &c, 900), s(app_messages::RANK_UP_MATERIAL_UNFIT));
        }
        // The ★2 alone reaches the top: the ★1 would be lost whole.
        assert_eq!(key(1, &[2, 3], &c, 900), s(app_messages::FEED_WASTED));
        assert_eq!(key(1, &[], &c, 900), s(app_messages::FEED_WASTED));
        assert_eq!(key(1, &[3], &c, 199), s(app_messages::FEED_SILVER_SHORT));
        let top = [champ(1, 2, 20), champ(2, 1, 1)];
        assert_eq!(key(1, &[2], &top, 900), s(app_messages::BREW_AT_TOP));
    }
}

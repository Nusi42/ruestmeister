//! WRITE — levels a champion up with brews (`docs/farm-spec.md`, P0.7):
//! refuse, send, read back. The command and how its request is built are
//! SSOT `leveling.brewUp`. Checked here first because the game takes brews
//! past a rank's top level and drops their XP: a brew is never sent whole
//! into nothing.

use std::collections::BTreeMap;

use appconfig::{app_messages, UiMsg};
use gamelink::surface::surface;
use gamelink::GameLink;
use serde::Deserialize;
use serde_json::Value;
use tauri::State;

use crate::leveling::xp_to_top;
use autopilot::dump::member;

/// One brewing: `count` brews of one affinity (the game's word, a key of
/// SSOT `leveling.brewItems`) for one champion. No affinity: XP Barrels
/// (`leveling.xpBarrelItem`), which fill her to her rank's top level.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrewAsk {
    pub hero_id: i64,
    pub affinity: Option<String>,
    pub count: i64,
}

/// What the check needs of the champion and the brew.
#[derive(Debug, Clone, PartialEq)]
struct Facts {
    grade: i64,
    level: i64,
    /// XP inside her current level.
    xp: i64,
    /// What one brew gives HER (own affinity or not).
    brew_xp: i64,
    held: i64,
}

/// The brews that reach the top level, the last one partly lost.
fn brews_to_top(need: i64, brew_xp: i64) -> i64 {
    if brew_xp <= 0 {
        return 0;
    }
    (need + brew_xp - 1) / brew_xp
}

fn refusal(ask: &BrewAsk, f: &Facts, table: &BTreeMap<i64, Vec<i64>>) -> Option<UiMsg> {
    let top = surface().static_data.hero_type.max_level_for(f.grade);
    let need = xp_to_top(table, f.grade, f.level, f.xp);
    if f.level >= top || need <= 0 {
        return Some(UiMsg::new(app_messages::BREW_AT_TOP).with("top", top));
    }
    let enough = brews_to_top(need, f.brew_xp);
    if ask.count > enough {
        return Some(
            UiMsg::new(app_messages::BREW_TOO_MANY).with("count", ask.count).with("need", enough),
        );
    }
    if ask.count < 1 || ask.count > f.held {
        return Some(match &ask.affinity {
            Some(affinity) => UiMsg::new(app_messages::BREW_SHORT)
                .with("need", ask.count)
                .with("affinity", affinity.as_str())
                .with("have", f.held),
            None => {
                UiMsg::new(app_messages::BARREL_SHORT).with("need", ask.count).with("have", f.held)
            }
        });
    }
    None
}

/// (rank, level, XP) of one champion, or None when the roster lacks her.
async fn standing(link: &GameLink, id: i64) -> Result<Option<(i64, i64, i64)>, String> {
    let rows = link.champions_rows(&[id]).await.map_err(appconfig::link_rejection)?;
    let int = |r: &Value, k: &str| r.get(k).and_then(Value::as_i64);
    Ok(rows.iter().find_map(|r| {
        (int(r, "id")? == id).then_some(())?;
        Some((int(r, "grade")?, int(r, "level")?, int(r, "xp").unwrap_or(0)))
    }))
}

/// Levels one champion up with brews of one affinity. Refused (a `UiMsg`
/// rejection) before anything is sent when the game would take the brews
/// for nothing; answers once the champion reads changed.
#[tauri::command]
pub async fn champion_brew(
    link: State<'_, GameLink>,
    account: String,
    job: BrewAsk,
) -> Result<(), String> {
    crate::playing(&link, &account).await?;
    brew(&link, &job).await
}

async fn brew(link: &GameLink, ask: &BrewAsk) -> Result<(), String> {
    let s = surface();
    let (l, b) = (&s.leveling, &s.leveling.brew_up);
    let rej = appconfig::link_rejection;
    let item = match &ask.affinity {
        Some(a) => l.brew_items.get(a).ok_or_else(|| format!("no brew {a}"))?,
        None => &l.xp_barrel_item,
    };
    let Some((grade, level, xp)) = standing(link, ask.hero_id).await? else {
        return Err(UiMsg::new(app_messages::BREW_HERO_GONE)
            .with("id", ask.hero_id)
            .into_rejection());
    };
    let data = link
        .appmodel_inspect(&format!("{}.{item}.{}", b.item_data_path, b.level_up_data_field))
        .await
        .map_err(rej)?;
    let num = |k: &str| member(&data, k).and_then(Value::as_i64).unwrap_or(0);
    let element = member(&data, &b.element_field).and_then(Value::as_str).map(str::to_owned);
    let hero_type = link
        .fetch_raw(
            "/inspect",
            &[("path", &format!("{}.{}.{}", s.paths.hero_by_id, ask.hero_id, b.hero_type_field))],
        )
        .await
        .map_err(rej)?;
    let affinity = member(&hero_type, &b.affinity_field).and_then(Value::as_str);
    let own = element.is_some() && element.as_deref() == affinity;
    let facts = Facts {
        grade,
        level,
        xp,
        brew_xp: if own { num(&b.own_xp_field) } else { num(&b.xp_field) },
        held: crate::leveling::item_count(link, item).await?,
    };
    let table = crate::leveling::xp_table(link).await?;
    if let Some(no) = refusal(ask, &facts, &table) {
        return Err(no.into_rejection());
    }
    // The command's map takes the item's NUMBER, read from the game's enum.
    let item_no = crate::leveling::item_number(link, item).await?;

    let inner = GameLink::hold_name("brewItems");
    let outer = GameLink::hold_name("brewHeroes");
    let sent = async {
        link.call_new_held(&b.inner_dict_type, None, None, None, Some(&inner), None).await?;
        let add = format!("i:{item_no};i:{}", ask.count);
        link.call_held(&inner, Some("Add"), Some(&add), None, None).await?;
        link.call_new_held(&b.outer_dict_type, None, None, None, Some(&outer), None).await?;
        let add = format!("i:{};dp:@held:{inner}|", ask.hero_id);
        link.call_held(&outer, Some("Add"), Some(&add), None, None).await?;
        link.game_command_specs(&b.command, &format!("dp:@held:{outer}|")).await
    }
    .await;
    let _ = link.held_drop(&outer).await;
    let _ = link.held_drop(&inner).await;
    sent.map_err(rej)?;

    crate::leveling::read_back(|| async move {
        Ok((standing(link, ask.hero_id).await? != Some((grade, level, xp))).then_some(()))
    })
    .await?
    .ok_or_else(|| UiMsg::new(app_messages::BREW_DID_NOT_CHANGE).into_rejection())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Rank 3: ten levels of 1,000 XP each (made-up numbers).
    fn table() -> BTreeMap<i64, Vec<i64>> {
        [(3, vec![1_000; 29])].into()
    }
    fn facts(level: i64, xp: i64, held: i64) -> Facts {
        Facts { grade: 3, level, xp, brew_xp: 12_500, held }
    }
    fn key(count: i64, f: &Facts) -> Option<String> {
        let ask = BrewAsk { hero_id: 1, affinity: Some("Magic".into()), count };
        refusal(&ask, f, &table()).map(|u| u.key)
    }

    #[test]
    fn xp_to_top_counts_from_inside_her_level() {
        assert_eq!(xp_to_top(&table(), 3, 29, 300), 700);
        assert_eq!(xp_to_top(&table(), 3, 1, 0), 29_000);
        assert_eq!(xp_to_top(&table(), 3, 30, 0), 0);
    }

    #[test]
    fn a_brew_that_still_counts_passes() {
        // 29,000 XP to the top: three brews, the third partly lost.
        assert_eq!(key(3, &facts(1, 0, 5)), None);
        assert_eq!(key(1, &facts(29, 300, 5)), None);
    }

    #[test]
    fn brews_lost_whole_short_or_at_top_are_refused() {
        let s = |k: &str| Some(k.to_owned());
        assert_eq!(key(4, &facts(1, 0, 9)), s(app_messages::BREW_TOO_MANY));
        assert_eq!(key(2, &facts(29, 300, 5)), s(app_messages::BREW_TOO_MANY));
        assert_eq!(key(3, &facts(1, 0, 2)), s(app_messages::BREW_SHORT));
        assert_eq!(key(0, &facts(1, 0, 2)), s(app_messages::BREW_SHORT));
        assert_eq!(key(1, &facts(30, 0, 5)), s(app_messages::BREW_AT_TOP));
    }

    /// LIVE, WRITES: spends brews. By hand only:
    /// `HERO=<id> AFFINITY=<Magic|Force|Spirit|Void|empty for the XP Barrel> COUNT=<n> cargo test -p ruestmeister --lib brew_up::tests::live_brew -- --ignored --nocapture`
    #[tokio::test]
    #[ignore = "writes to the live game"]
    async fn live_brew() {
        let link = GameLink::localhost(appconfig::DEFAULT_BRIDGE_PORT);
        let var = |k: &str| std::env::var(k).unwrap_or_default();
        let ask = BrewAsk {
            hero_id: var("HERO").parse().unwrap_or(0),
            affinity: Some(var("AFFINITY")).filter(|a| !a.is_empty()),
            count: var("COUNT").parse().unwrap_or(0),
        };
        match brew(&link, &ask).await {
            Ok(()) => println!("brewed"),
            Err(e) => println!("refused: {e}"),
        }
    }
}

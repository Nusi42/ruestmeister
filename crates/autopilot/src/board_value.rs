//! WHAT A BOARD SAYS ABOUT WHO IS WINNING: per side, the share of champions
//! standing, the share of HP left, turn meter, the buffs, debuffs and crowd
//! control carried per unit, and how much of each kit is ready — the numbers the board model weighs
//! (`src/boardModel.ts`). One reader for the fight archive and the shadow
//! alike, so a past fight and a move tried ahead are read the same way.
//!
//! Every number is a share of the side's slots, never a count: a Hydra
//! board and a four-a-side arena board are on one scale. A fallen unit
//! counts in the slots and in nothing else.

use crate::battle::{BattleSnapshot, UnitView};
use gamelink::surface::surface;
use serde::{Deserialize, Serialize};
use std::sync::OnceLock;

/// A Mythical's OTHER body: given a champion type and the kit it carries
/// now, how many cooldown skills the body it is not in has; None for a
/// champion with one body. The engine swaps the kit under one type id, so a
/// board shows the body in use and nothing of the other — while that body
/// waits off the board with every skill ready (no recorded battle,
/// brought a body back with a skill still on cooldown). Read alone, a
/// Metamorph looked like a cooldown reset worth about an enemy's death, and
/// BEST switched bodies whenever the one in use was on cooldown.
pub type OtherBody = dyn Fn(i64, &[i64]) -> Option<usize> + Send + Sync;

static OTHER_BODY: OnceLock<Box<OtherBody>> = OnceLock::new();

/// Sets where the other body is looked up (the app does, from the skill
/// corpus, which this crate cannot reach). Unset, a unit counts the body in
/// use alone. Only the first call counts.
pub fn set_other_body(f: Box<OtherBody>) {
    let _ = OTHER_BODY.set(f);
}

/// One side of a board.
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
pub struct Side {
    /// Champions standing, as a share of the side's slots.
    pub alive: f32,
    /// HP left (of each unit's max, less what was destroyed), averaged over
    /// the slots.
    pub hp: f32,
    /// Turn meter (a full bar = 1), averaged over the slots.
    pub tm: f32,
    /// Buffs carried, per slot.
    pub buffs: f32,
    /// Debuffs carried, per slot.
    pub debuffs: f32,
    /// Units under crowd control, as a share of the slots.
    pub cc: f32,
    /// The share of each standing unit's skills past its first that are off
    /// cooldown, averaged over the slots — what a cooldown cut or a cooldown
    /// raise changes (worth about as much as buffs in the recorded battles).
    /// A Mythical counts both bodies, the one not in use as
    /// ready ([`set_other_body`]).
    #[serde(default)]
    pub ready: f32,
}

/// Which reader made a board: a board kept by an older one is read again.
pub const VERSION: u32 = 4;

/// A board as the model reads it: our side and theirs.
#[derive(Debug, Clone, Copy, Default, PartialEq, Serialize, Deserialize)]
pub struct Board {
    pub ours: Side,
    pub theirs: Side,
    /// The wave the board is in (the engine's `CurrentRound`, from 1): the
    /// board model reads it against the stage's waves, since a fresh wave is
    /// a full enemy side in a fight that goes well.
    #[serde(default)]
    pub round: i64,
}

/// The board's numbers; None when a side is missing or empty (between
/// waves, a board read mid-transition).
pub fn read(snap: &BattleSnapshot) -> Option<Board> {
    let side_of = |player: bool| {
        snap.teams.iter().find(|t| t.is_player == player).filter(|t| !t.units.is_empty())
    };
    Some(Board {
        ours: side(&side_of(true)?.units),
        theirs: side(&side_of(false)?.units),
        round: snap.current_round,
    })
}

/// Our units that deal no more damage from `snap` on (aiming for damage):
/// fallen, eaten, or on the way to it (SSOT `battle.heroState.devourKinds`).
pub fn gone(snap: &BattleSnapshot) -> Vec<i64> {
    let hs = &surface().battle.hero_state;
    let teams = snap.teams.iter().filter(|t| t.is_player);
    teams
        .flat_map(|t| &t.units)
        .filter(|u| {
            fallen(u)
                || u.status.contains(&hs.devoured_flag)
                || u.effects
                    .iter()
                    .any(|e| e.kind.as_ref().is_some_and(|k| hs.devour_kinds.contains(k)))
        })
        .map(|u| u.id)
        .collect()
}

/// Three decimals: the archive keeps thousands of boards, and the model
/// reads nothing finer.
fn round(x: f32) -> f32 {
    (x * 1000.0).round() / 1000.0
}

/// Fallen: no HP left, or the engine's dead flag.
fn fallen(u: &UnitView) -> bool {
    u.hp <= 0.0 || u.status.iter().any(|f| *f == surface().battle.hero_state.dead_flag)
}

/// HP left as a share of the unit's max, less what was destroyed.
fn hp_share(u: &UnitView) -> f32 {
    let b = &surface().battle;
    let max = u.stats.get(&b.stat_roles.max_hp).copied().unwrap_or(u.hp) - u.destroyed_hp;
    (u.hp / max.max(1.0)).min(1.0) as f32
}

/// Turn meter as a share of a full bar.
fn tm_share(u: &UnitView) -> f32 {
    (u.turn_meter / surface().battle.combat.turn_meter_max).clamp(0.0, 1.0) as f32
}

/// The unit's own kit skills that have a cooldown: every skill past the first.
fn cooldown_skills(u: &UnitView) -> impl Iterator<Item = &crate::battle::SkillView> + '_ {
    u.skills.iter().filter(|k| k.max_cooldown > 0 && u.kit_skill_ids.contains(&k.type_id))
}

fn side(units: &[UnitView]) -> Side {
    let b = &surface().battle;
    let cc = &b.hero_state.cc_flags;
    let mut s = Side::default();
    for u in units.iter().filter(|u| !fallen(u)) {
        s.alive += 1.0;
        s.hp += hp_share(u);
        s.tm += tm_share(u);
        for e in &u.effects {
            match e.category.as_deref() {
                Some(c) if c == b.effect_categories.buff => s.buffs += 1.0,
                Some(c) if c == b.effect_categories.debuff => s.debuffs += 1.0,
                _ => {}
            }
        }
        if u.status.iter().any(|f| cc.contains(f)) {
            s.cc += 1.0;
        }
        let kit: Vec<_> = cooldown_skills(u).collect();
        let away = OTHER_BODY.get().and_then(|f| f(u.type_id, &u.kit_skill_ids)).unwrap_or(0);
        let all = kit.len() + away;
        if all > 0 {
            let ready = kit.iter().filter(|k| k.cooldown == 0).count() + away;
            s.ready += ready as f32 / all as f32;
        }
    }
    let n = units.len() as f32;
    Side {
        alive: round(s.alive / n),
        hp: round(s.hp / n),
        tm: round(s.tm / n),
        buffs: round(s.buffs / n),
        debuffs: round(s.debuffs / n),
        cc: round(s.cc / n),
        ready: round(s.ready / n),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn unit(hp: f64, max: f64, tm: f64, status: &[&str], effects: &[&str]) -> serde_json::Value {
        let b = &surface().battle;
        json!({
            "slot": 0, "name": null, "type_id": 1, "level": 60, "grade": 6, "ascension": 6,
            "owner_id": 1, "hp": hp, "damage_taken": 0.0, "turn_meter": tm,
            "stats": { (b.stat_roles.max_hp.clone()): max }, "base_stats": {},
            "skills": [
                { "name": null, "type_id": 1, "cooldown": 0, "max_cooldown": 0, "level": 1, "rank": 1, "priority": 0 },
                { "name": null, "type_id": 2, "cooldown": 0, "max_cooldown": 4, "level": 1, "rank": 1, "priority": 0 },
                { "name": null, "type_id": 3, "cooldown": 2, "max_cooldown": 5, "level": 1, "rank": 1, "priority": 0 },
            ],
            "kit_skill_ids": if status.is_empty() && effects.len() == 2 { json!([1, 2, 3]) } else { json!([1, 3]) },
            "status": status,
            "effects": effects.iter().map(|c| json!({
                "name": null, "kind": null, "category": c, "type_id": 1, "turn_left": 1,
                "lifetime": 1, "producer_id": 0, "skill_type_id": 0
            })).collect::<Vec<_>>(),
        })
    }

    #[test]
    fn a_side_is_read_as_shares_of_its_slots() {
        let b = &surface().battle;
        let (buff, debuff) = (&b.effect_categories.buff, &b.effect_categories.debuff);
        let stun = &b.hero_state.cc_flags[0];
        let snap: BattleSnapshot = serde_json::from_value(json!({
            "in_battle": true, "current_round": 1, "current_turn": 3,
            "teams": [
                { "index": 0, "is_player": true, "units": [
                    unit(500.0, 1000.0, 50.0, &[], &[buff, buff]),
                    unit(0.0, 1000.0, 0.0, &[&b.hero_state.dead_flag], &[]),
                ]},
                { "index": 1, "is_player": false, "units": [
                    unit(2000.0, 1000.0, 250.0, &[stun], &[debuff]),
                ]},
            ],
        }))
        .unwrap();
        let board = read(&snap).unwrap();
        assert_eq!(board.round, 1, "the wave rides with the board");
        assert_eq!(
            board.ours,
            Side { alive: 0.5, hp: 0.25, tm: 0.25, buffs: 1.0, debuffs: 0.0, cc: 0.0, ready: 0.25 },
            "the fallen champion counts in the slots and in nothing else"
        );
        assert_eq!(
            board.theirs,
            Side { alive: 1.0, hp: 1.0, tm: 1.0, buffs: 0.0, debuffs: 1.0, cc: 1.0, ready: 0.0 },
            "HP and turn meter top out at a full bar"
        );
    }

    #[test]
    fn a_mythical_counts_the_body_off_the_board_as_ready() {
        // Type 7 has two bodies; the one not in use holds two cooldown skills.
        set_other_body(Box::new(|type_id, _| (type_id == 7).then_some(2)));
        let mut mythical = unit(1000.0, 1000.0, 0.0, &[], &[]);
        mythical["type_id"] = json!(7);
        let snap: BattleSnapshot = serde_json::from_value(json!({
            "in_battle": true, "current_round": 1, "current_turn": 1,
            "teams": [
                { "index": 0, "is_player": true, "units": [mythical] },
                { "index": 1, "is_player": false, "units": [unit(1000.0, 1000.0, 0.0, &[], &[])] },
            ],
        }))
        .unwrap();
        let board = read(&snap).unwrap();
        // In use: skill 3 on cooldown (skill 2 is outside this kit); away: two ready.
        assert_eq!(board.ours.ready, round(2.0 / 3.0), "both bodies count");
        assert_eq!(board.theirs.ready, 0.0, "a champion with one body counts its kit alone");
    }

    #[test]
    fn a_board_without_a_side_is_not_read() {
        let snap: BattleSnapshot = serde_json::from_value(json!({
            "in_battle": true, "current_round": 1, "current_turn": 1,
            "teams": [{ "index": 0, "is_player": true, "units": [] }],
        }))
        .unwrap();
        assert!(read(&snap).is_none());
    }
}

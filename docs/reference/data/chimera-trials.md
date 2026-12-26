# Chimera trials — how they count, as measured

What the trial counters actually do, read off whole-fight copies
(`battle.copyFight`: each move's `progress` step per tier, with the effects on
the actor and the boss before it). The wording of every trial is
`battle.trialTexts`; this file only records where the counter behaves in a way
the wording does not say.

## Chains

- The three tiers of a chain are worked one after another. A tier arms on the
  move its predecessor completes, in the same form stretch — a hard tier can
  land two boss turns after its normal one.
- A form stretch is five boss turns (Ultimate, Ram, Ultimate, Lion, Ultimate,
  Viper, …), so each form comes round every 30 boss turns. Every tier of a
  form must land inside that form's stretches.
- "Within N of its turns" keeps a window: when it closes without the target,
  the progress falls back (a negative step) and starts again.
- A "single skill" tier reports 0 until one cast meets the target, then jumps
  to it.
- A window "within N of its turns" counts the form's own turns only: progress
  made on a Ram's last turn was kept through the Ultimate, Lion and Viper
  stretches and cleared when the next Ram began. Moves on the turn before a
  form begins count nothing for it.

## Per trial

- **Ram #2 hard** (one skill under Weaken + Decrease DEF, no MAX-HP skills):
  a Balar the Lost A3 counts, though it places Poison — the MAX-HP exclusion
  does not cover a skill that only places Poison. The Ram's Duel cuts the
  hit unless the Chimera is under Fear; with Fear, Increase ATK and
  Increase C. DMG it lands, without them it falls short.
- **Ram #3 easy** (damage while under Decrease DEF and "your Champions are
  under Perfect Veil"): only a VEILED attacker's hits count — an unveiled
  563k hit counted nothing. An ally attack counts through the joining allies'
  own veils. Elva Autumnborn's passive veils the lowest-HP ally for a turn,
  so a freshly revived ally is the one carrying it.
- **Ram #3 hard** (block 7 stuns): Hammertail Quake stuns the four allies it
  did not target first, so one Quake into Block Debuffs on all of them is +4;
  Monstrous Stomp is +1. Quake strips Block Debuffs after it. The Ram's five
  turns ran Stampede, Quake, Stomp, Stampede, Quake in about 80% of 132
  stretches, so the two Quakes that make 7 are the last of one Ram stretch
  and the first of the next — Ram #3 normal must be done in the first.
- **Lion #2 easy** (no MAX-HP skills) also counts Balar's A2 and A3.
- **Viper #2 easy** (Poison damage under Poison Sensitivity): each Poison tick
  and each detonated Poison steps it. Three Poisons detonated at once under
  Poison Sensitivity completed it in one move, on the Viper's first turn. The Chimera holds ten debuffs, and the
  usual Viper set (Poison Sensitivity, Block Buffs, Block Active Skills,
  Decrease ATK/DEF, Weaken, Decrease RES) leaves little room for Poison.
- **Viper #2 hard** (revive an ally) counts only a revive inside a Viper
  stretch, after #2 normal is done. Reviving every fallen ally at once leaves
  nobody to revive when it counts; an ally kept down until the next Viper
  stretch completed it.

## The Ram's own turns

- **Lock Horns** removes Fear as soon as it stops one of the Chimera's turns,
  so Fear must be placed again before every Ram turn.
- The Chimera holds ten debuffs; each Poison stack takes one. Three Poison
  from one skill and a debuff extension (Lady Mikage's A2 adds a turn to
  every debuff) kept the bar at ten for three Ram turns, and Fear found no
  slot — eight placements in a row came to nothing.

## The Viper's own turns

- **Haze of Pestilence** (its first turn after the change) steals all our
  buffs except Continuous Heal — Increase ACC, Strengthen and Shield
  included — and places three Poison and Poison Sensitivity on every ally.
  Buffs placed just before the change are lost.
- **Stinger Cyclone** moves every debuff on the Chimera onto our side, so
  Poison and the trial debuffs vanish from it.
- Viper #2 normal (everyone alive for 3 Chimera turns) needs three Viper
  turns after #2 easy, so #2 easy must land by the stretch's second turn
  for #2 normal to land in the same stretch.
- The form's RES is fresh at its first turn: a debuffer's first cast there
  was resisted outright where the same cast after other debuffs (each
  Authoratrix Lamasu places takes 10 RES) landed.

## What ends a run early

- **Lion, Shred Reality** (its 2nd and 5th turn): Decrease DEF and Weaken on
  the target, past Block Debuffs, spread to everyone, then a hit on all.
  Without Decrease ATK on the Chimera it killed two allies at once; with it,
  the same turn cost each ally a tenth of their HP. **Atomizing Roar** (1st
  and 4th turn) removes Decrease ATK first, so it has to be placed again
  after each Roar.
- **Lion, Hunter's Gaze**: the passive marks the ally with the highest DEF,
  and removing the mark casts Annihilation Claw on everyone. A cleanse of
  all allies (Elva Autumnborn's A2) removes it.
- **Lion's first Roar** one-shot an ally with no Strengthen. Our buffs
  survive the form change; the Chimera's buffs and debuffs do not.

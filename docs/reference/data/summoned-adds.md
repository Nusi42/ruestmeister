# Summoned adds — the units a stage lineup never lists

A fight contains units the static team does not name: the boss SUMMONS them.
Found chasing "show the Spider's Den spiderlings' stats".

## The link is structured — never parse text

A SkillType's Effects each carry a `SummonParams`:

    { BaseTypeId, LevelFormula, GradeFormula, AscendLevelFormula,
      RemoveAfterDeath, SlotsLimit }

(SSOT `battle.skillKit._summonComment`.) Tainted Skavag's "Tainted Brood [P]"
(266003) names BaseTypeId **25600 = Tainted Spiderling**, `SlotsLimit` 10, with
level and grade inherited from the summoner — so a spawned unit's sheet is
computable EXACTLY from the owner's level and its own base stats, both of which
the corpus already has in full.

⚠ Reading note: `SummonParams` repeats down an Effect's `RealEffect` chain (one
record, not several). Take the first and stop.

## Scope — swept live over all 5,679 skills

**24 summoning skills, 25 distinct add types, 147 summoner hero types, 75
stages.** Not a Spider's Den quirk: five add families across most of the
dungeon roster.

- Small Spider / Black Spiderling / Tainted Spiderling — Skavag, Agreth and
  Tainted Skavag (Spider's Den, Frost Spider, Eternal Dragon)
- Eternal Priest + Eternal Guard — Iragoth (Eternal Dragon, Plagueholme)
- Dreadbomb — Bommal (Dark Fae, Deadrise)

Cobblemarket and Deadrise field several of those bosses too, so one fix lights
up all 75 stages at once.

## The spiderlings are three units, not one

The Spider's Den fields **no spiderling at all** in `stage-lineups.json`:
Normal lists 14 Skavag variants, Hard 4 Tainted Skavag, and that is the whole
lineup. They arrive at runtime.

They are three DISTINCT units sharing a shape, so a fix must not collapse them
— each has its OWN kit ids over an identical sheet (HP 6250, SPD 100, Void,
Common), one per difficulty tier:

- Black: `22620, 23130, 23200, 25390, 25510`
- Tainted: `22660, 22970, 25600-25630`
- Frost: `22730, 22740, 22920, 22930, 23250, 23260, 25400, 25410`

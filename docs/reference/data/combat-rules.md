# Combat rules — verified game mechanics

Rules of the game's combat math that aren't readable from the client but are
verified by observation. Constants live in `shared/game-surface.json`
(`battle.combat`); this file records the rule + evidence. Grows as more rules
are pinned down. (Turn-meter mechanics have their own capture doc:
`turn-meter.md`.)

## Crit Rate: the "cap before debuffs" rule is RETRACTED

**Do not treat Crit Rate as the exception.** The rule this section used to
state — Crit Rate hard-caps at 100% first, so a champion at 120% CR under a 30%
Decrease C.RATE sits at 70% rather than 90%, and overcap buys no debuff
protection — was withdrawn. What it
actually rested on:

- **One recollection, never reproduced**. No capture, no trace.
- **It never distinguished anything.** At exactly 100% base CR, "clamp then
  subtract 30 points" and "subtract from base" both give 70%. The only datum
  separating the two models was the remembered *120%*, which is the part now in
  doubt.
- **The game has no such cap.** `SharedModel.Meta.Heroes.BattleStats` is a bare
  ten-axis `Fixed` sheet plus arithmetic (`Change`, `Operation`,
  `UpdateWithBonuses`, …) — no clamp, no normalise. `/find-types` finds no
  crit-cap constant anywhere in the assemblies. `battle.combat.critChanceCap`
  is OURS.
- **Every stat that HAS been measured contradicts it.** ATK, DEF, RES and ACC
  each take their debuff as a fraction of the raw base, nothing clipped first
  (see "Pre-debuff caps", below). A crit-rate exception would be the odd one
  out, and nothing supports it.

Working assumption now: **Crit Rate behaves like the rest** — the debuff applies
to the true base. What would settle it: one fight in which a champion whose
base `CriticalChance` exceeds 1.0 takes a Decrease C.RATE debuff, reading
`BaseStats.CriticalChance` against live `Stats.CriticalChance` (the same method
that settled RES and ACC). Effects `250`/`251` are `StatusReduceCriticalChance`,
family label `DecreaseCriticalChance15` — so 251 should be the 30% variant under
the family-label rule. An arena opponent's team is the natural venue: real
player champions overcap crit rate, Hydra heads do not.

Where the 1.0 constant is still legitimately used, because a crit
*probability* cannot exceed certainty:

- `src-tauri/src/damage.rs` — the damage estimate's crit weight.
- `src/optimizer/model.ts` — the crit-rate axis ceiling, so the solver stops
  paying for crit past certainty. If overcap turns out to protect against
  debuffs, this ceiling becomes wrong too.

The battle board no longer clamps the displayed value: `displayStats()` shows
the engine's own number, overcap and all.

## Effective HP (eHP)

User-provided (replaces the earlier linear approximation, which
overstated tanky units ~4×):

    EHP = HP / ( (1 − 0.85·(1 − e^(−2·DEF·(1−ID)/3000))) · (1 − DR) )

- `ID` = the attacker's Ignore Defense (fraction); `DR` = the defender's
  damage reduction (Strengthen and similar passives). Both are 0 in the
  attacker-less per-unit display the app shows.
- Validated: HP 155,927 / DEF 5,162 → 879,637 (user reference: ≈879,809).
- SSOT: `battle.combat.ehpMaxMitigation / ehpDefExpFactor / ehpDefExpDivisor`;
  implementation: `ehp()` in `src/stats.ts`.
- Follow-up: feed real `DR` once effect strengths are readable
  (StatImpactByEffects), and attacker-relative eHP (ID from the attacker's
  IgnoreDefence stat) if matchup views return.

## Blessings: static vs dynamic (user-described)

Blessings split into two categories with very different visibility:

- **Static stat blessings** show up in `BattleHero.Bonuses` as
  `BlessingFlat`/`BlessingPercent` → the "Blessing" column of the app's
  stat-sources table. Covered today.
- **Proc/dynamic blessings** act inside combat resolution and do NOT appear
  in the stat pairs:
  - *Crushing Rend*: ignores enemy DEF equal to the enemy champion level,
    once per round (until rank-6 awakening) — effectively a per-target
    DEF-ignore inside the damage formula (the `ID` term of the eHP curve).
  - *Cruelty*: on hit, decreases the target's DEF until end of round;
    multiple Cruelty blessings share one combined cap at their max awakening
    rank. The shred lands on the ENEMY at hit time — if the engine folds it
    into the target's live `Stats` block, the app's DEF↓ delta coloring
    already shows it exactly (worth one live check); if it only exists in
    `StatImpactByEffects`, it stays invisible until the Dictionary walker.

Reads: `BattleHero.BlessingId` is emitted per unit (`blessing_id`), and
blessing SKILLS additionally appear in the battle skill list among the
granted entries (observed live: "Crushing Rend" chip with real icon art —
the blessing-skill bundle serves some ids). Observed granted-id families
beyond masteries (500xxx): gear-set skills (localized "Set Skill: …" names),
3000xxx and 4000xxx blocks (blessing/relic sub-skills, mostly unlocalized) —
an id-range classification for a proper per-family split is an open item.
The blessing id→name mapping is CLOSED (`blessings.json` ships to the web
side; the roster's identity cluster and the optimizer's Blessing & relic
card name the equipped blessing with divinity, rarity and awakening rank).

## DEF reduction: three mechanisms, one number (live)

Several unrelated things reduce the same DEF, the game shows only the result,
and they are NOT interchangeable in the model. Measured in one Doom Tower Void
fight — Harima + Androc the Glorious, manual mode, all casts driven through
`CreateCmdManually` — against **Angar**, base DEF **9747**, using
`scripts/def-trace.mjs --once` before and after each cast.

### They ADD on the champion's own base, they do not multiply

The headline, and it was measured three separate times rather than argued:

| Cruelty | destroyed | live DEF | additive (base × (1−Σ)) | multiplicative |
|--:|--:|--:|--:|--:|
| 4% | 15% | **7895** | 9747 × 0.81 = 7895.07 ✓ | 0.96·0.85 → 7953.6 ✗ |
| 12% | 15% | **7115** | 9747 × 0.73 = 7115.31 ✓ | 0.88·0.85 → 7290.8 ✗ |
| 20% | 15% | **6336** | 9747 × 0.65 = 6335.55 ✓ | 0.80·0.85 → 6627.9 ✗ |

Each reduction is a fraction of the champion's OWN base sheet, summed, and
applied once — the same convention stage modifiers and gear lines use. The
multiplicative reading is off by 60–290 DEF at these depths and diverges
further as the reductions grow, so it is not a rounding question.

### 1. The Cruelty blessing writes the stat, and leaves NO effect row

Blessing **1202 `Exterminator` ("Cruelty")** — "decreases their DEF until the
end of the Round, once per hit", capped 40% (20% on a boss), the cap shared
between champions carrying it.

**It never appears in `AppliedEffects`.** Angar's `_heroState/AppliedEffects`
was empty (`[—]`) at −4.0% and carried only unrelated rows at −27%. So a model
that derives DEF debuffs from the effect list misses Cruelty entirely; the live
`<Stats>k__BackingField.Defence` is the only witness.

Observed **≈4% per HIT**, accumulating within the round: one cast of Androc's
A1 gave −4%, later casts −8% each (a two-hit landing). The 40% cap was NOT
reached before the team wiped, so **whether the destroyed portion counts toward
Cruelty's cap is still open** — as is the boss-side 20% variant.

### 2. `DestroyStats` takes a fraction of BASE, and `MaxDestruction` is a cap

Harima's A2 "Purgative Punishment" carries
`DestroyStatsParams { StatKindId: Defence, IsFlat: false, MaxDestructionFormula: "0.3" }`.

One cast removed **exactly 15% of base** (1462 of 9747 = 15.000%) — half the
0.3 in the manifest. So `MaxDestructionFormula` is a CEILING on cumulative
destruction, not the per-cast amount. A second cast never landed (3-turn
cooldown, the team died first), so whether two casts reach 30% and then stop is
still open.

**Destruction outlives its caster**: Harima died at turn 15 and Angar stayed at
−35% with her 15% still in it.

### 3. Attacker-side ignore-DEF never touches the target's sheet

Harima wears **Savage** (granted battle skill `100010`, "ignores 25% of enemy
DEF") and her kit has `IgnoreDefenceModifier` (49004 "Demon Slayer [P]"). Her
A1 hit Angar twice for real damage (99,570 → 68,790 → …) and his DEF did not
move by one point either time.

So ignore-DEF — the Savage/Cruel/Lethal/Instinct sets, the Helmsmasher mastery,
a skill's own modifier — is a term in the DAMAGE formula and must never be
folded into the target's DEF stat. `DamageObjective.ignore_def_own` is the
right home; adding it to a stat would double-count against a live read.

That is also the clean control for §1: a hit from a champion WITHOUT Cruelty
leaves DEF untouched, so the shred is the blessing's, not "any hit".

### What this means for the model

- Read the target's **live `Stats.Defence`** — it already carries Cruelty and
  destruction, correctly summed, and neither is reconstructible from the
  effect list.
- Keep ignore-DEF strictly on the attacker's side of the damage formula.
- When composing reductions offline, SUM the fractions against the base sheet;
  never chain them multiplicatively.

Where the optimizer does this: the Scenario tab's Enemy card
carries the Decrease DEF chip, a **DEF destroyed** field and a **Cruelty
shred** field (capped 40%, 20% on a boss), all shares of the base DEF summed
in `UiEnemy::live_def` (`crates/optimizer/src/pool.rs`); Weaken on the enemy
is the damage objective's taken multiplier; every stat effect folds additively
per axis (`fold_status_effects`). eHP is rated against the attacker: the
Enemy card's **Ignore DEF** and the champion's own DEF / Weaken / Strengthen
picks scale it (`Settings::ehp_def_scale` / `ehp_taken_mult`, display twin
`scenarioEhp` in `src/optimizer/model.ts`).

### Destroyed DEF is one total; each source stops at its own ceiling

Measured on a **Nightmare Hydra** (Head of Blight, base DEF 5320 — a BOSS, so
the blessing's 20% branch), driving every cast manually. Cruelty carriers at
two awakening ranks: ≈4%/hit and ≈2%/hit.

| turn | cast | this cast | total |
|---|---|--:|--:|
| t2 | Marichka `75001` — a **TeamAttack**, she has no Cruelty | −2% | 2% |
| t3 | Androc A1 | −8% | 10% |
| t10 | Androc A1 | −4% | 14% |
| t18 | Marichka `75001` (TeamAttack) | −4% | 18% |
| t19 | Androc A1 | **−2%** | **20.00%** |
| t25 | Harima A2 `49002` — DestroyStats, 15% on a non-boss | **0%** | 20.00% |

Two things fall out, and the second is the one that matters for the model:

1. **The engine TRUNCATES the last contribution to land exactly on the cap.**
   Androc's A1 gives 4–8%; at 18% it delivered exactly 2%. So the cap is a
   ceiling applied to the running total, not a per-source limit.
2. ~~At the cap, DEF destruction added NOTHING.~~ **WITHDRAWN — that row is
   confounded.** The head was under `PoisonCloud` at the time, which forces
   GLANCING hits (see below), and `DestroyStats` does not activate on a
   glancing hit. The 0% is therefore uninterpretable and must not be read as
   evidence for the cap.

The cap conclusion does NOT rest on that row. It rests on the TRUNCATIONS,
which are positive measurements: a contribution that would cross the ceiling
arrives clipped to exactly the remaining room. Three of them, on three heads,
from both orders — see the table below. **Every source adds to ONE total
(`BattleHero.DestroyedStatsOnRound`, points per stat, cleared when the next
round starts), and each source stops at ITS OWN ceiling of that total**: the
`MaxDestructionFormula` of its `DestroyStats` effect. The 20% here is
Cruelty's own ceiling on a boss at that awakening (40% on a non-boss), not a
rule of the game: a source with a higher ceiling still adds above it (read
live: one skill took five stats to 10% each, three 5% hits took DEF to 25%).
Which ceiling a skill has is read off the corpus at runtime
(`combat::trackers::destroys`). The Decrease DEF debuff is not part of the
total. The non-boss fight above fits: Cruelty 20% + destroyed 15% = 35% sat
under Cruelty's 40% and never clamped.

**DestroyStats on an UNTOUCHED boss head removes exactly 15% of base**, three
times over (second and third Nightmare Hydra): Head of Blight
5320 → 4522 as a fight's first DEF event, Head of Mischief 3547 → 3015, and
Head of Wrath 5007 → 4256 — each with no Cruelty on the target, no PoisonCloud,
and a non-glancing affinity. So destruction is not boss-immune.

The confirming run, on one head, in order:

| step | cast | this cast | total |
|---|---|--:|--:|
| destroy first, on a clean head | Harima A2 | −15.00% | 15% |
| then Cruelty | Androc A1 | −4.00% | 19% |
| the clamp | Androc A1 (normally 4–8%) | **−1.00%** | **20.00%** |
| three further casts | Cruelty carriers | 0% | 20.00% |

The engine truncated a 4–8% contribution to **exactly 1%** to land on 20.00%,
from the other direction this time (destruction first, Cruelty filling the
remainder up to its own 20%). Both orders give the same stop, so Cruelty's
ceiling is on the TOTAL: the sources share one budget.

### Other observations from the same fight

- **A TeamAttack procs the JOINING ally's Cruelty.** Marichka carries no
  blessing of the kind, yet her `United We Triumph` moved DEF by exactly a
  carrier's per-hit rate (−2%, later −4%). So "whenever this Champion hits"
  includes hits they are dragged into. Lady Mikage's `82501` produced 0% only
  because both carriers were already at the shared cap by then.
- **Accumulation is per HIT, not once per champion per round** — Androc
  contributed at t3 and again at t10 within round 1.
- **Strictly per target.** Only the attacked head moved; the other three sat at
  100.0% of base throughout.
- **A `PoisonCloud` on the target did not block Cruelty** — it was standing on
  the head from ~t10 while the decrease kept landing. Worth re-checking for
  masteries/relics, where the account owner suspects it does interfere.

### Controls this measurement needs

Three things can make a DEF reduction silently not happen, and reading a 0%
without ruling them out is how a cap gets invented where there is none:

- **A GLANCING hit procs nothing.** Harima's DestroyStats relation is
  `"ActivateOnGlancingHit": false` — it is in the corpus, and the Cruelty-shaped
  relations carry the same flag. A weak-affinity attack has a glancing CHANCE,
  so a single 0% against an affinity you lose to proves nothing. Harima is
  Force: neutral into the Force heads (Blight, Mischief), **weak into the
  Spirit head (Torment)**, strong into the Magic one (Wrath). Pick a neutral or
  strong target when measuring, or repeat until the distribution is clear.
- **`PoisonCloud` on the target** — the account owner reports it can interfere
  with mastery/blessing/relic procs. It did NOT block Cruelty (the decrease kept
  landing on a head carrying `PoisonCloud(2)`), but whether it blocks
  DestroyStats is UNTESTED: the one head that had it was already at the cap, so
  a 0% there says nothing. Test needs a PoisonCloud head BELOW the cap.
- **`Feared` and the other CC flags on the ATTACKER.** Read
  `_heroState` (`Feared`, `IsStunned`, `IsProvoked`, `ActiveSkillsBlocked` …)
  before attributing a missing proc to the mechanic under test.

A fourth, mechanical: a Hydra head can go momentarily UNTARGETABLE. Twice a
cast at Head of Blight left the turn unadvanced while the same skill at another
head went through immediately — same symptom as an illegal target or a
cooldown, and no error until it is retried.

### DestroyStats is 15% of base, four times over

Every clean reading of Harima's `49002` (`MaxDestructionFormula "0.3"`) on a
target with room under the cap:

| target | kind | affinity for Harima (Force) | other state | result |
|---|---|---|---|--:|
| Angar (Doom Tower) | wave | — | 4% Cruelty already on | **−15.00%** |
| Head of Blight | BOSS | neutral (Force) | untouched, first DEF event of the fight | **−15.00%** |
| Head of Mischief | BOSS | neutral (Force) | untouched, no PoisonCloud | **−15.00%** |
| Head of Torment | BOSS | **weak** (into Spirit) | untouched | **−15.00%** |

So: boss or not, weak affinity or not, it is 15% of the target's BASE DEF, and
`MaxDestructionFormula` is a ceiling on cumulative destruction rather than the
per-cast amount. The weak-affinity row matters because
`"ActivateOnGlancingHit": false` means a GLANCING hit would proc nothing — a
weak affinity only makes glancing possible, and it did not fire here. One weak
reading is therefore never evidence on its own; take a neutral or strong target
when measuring.

And three independent clamps at the boss ceiling, on three different heads and
from both orders (Cruelty-first and destroy-first):

| head | before | contribution that crossed | after |
|---|--:|--:|--:|
| Blight (Cruelty only) | 18% | Androc A1, normally 4–8% → **2%** | 20.00% |
| Blight (destroy 15% first) | 19% | Androc A1 → **1%** | 20.00% |
| Torment | 19% | Cruelty → **1%** | 20.00% |

### PoisonCloud forces GLANCING hits, and that is what silences a proc

**`PoisonCloud` makes each hit a WEAK (glancing) hit, unless the head carries an
HP Burn debuff.** It does not block effects directly — it changes the hit type,
and effects flagged `"ActivateOnGlancingHit": false` (DestroyStats, and the
Cruelty-shaped relations) then never fire. Described by the account owner
and CONFIRMED live by a clean A/B, same skill, same
fight, both targets at full DEF with the whole 20% of cap room available:

| target state | Harima `49002` result |
|---|--:|
| `PoisonCloud`, **no** Burn, neutral affinity | **0%** — and three WEAK hits were seen on screen |
| `PoisonCloud` **+ HP Burn**, strong affinity | **−15.00%**, plus 211,304 damage |

So the Burn is a real counter, not a mitigation: with it up the proc lands at
full value on a head that is still clouded.

The ids, for a test that has to detect the state:

| thing | id | category | who applies it |
|---|--:|---|---|
| `PoisonCloud` | 610 | **StatusBuff** | the Hydra, on its own heads |
| HP Burn (`AoEContinuousDamage`, family `Burn`) | 470 | StatusDebuff | a player — the counter |

This is why a whole session of destroy attempts read as "blocked": the first
team fielded carried **no Burn at all**, so once the Hydra clouded a head there was no way to land a
non-glancing hit on it. Bring a Burn champion to test anything proc-based
against a Hydra.

⚠ AND MOST BURN SKILLS CANNOT BREAK THE LOOP THEMSELVES (account owner): many
apply the Burn as a rider on a HIT (`Relation.Phases: ["AfterDamageDealt"]`),
and a clouded head cannot be properly hit — so the fix has to be a skill that
applies Burn with NO hit requirement. In the corpus 110 skills apply effect 470
and only **49** do so without riding a hit; the cleanest carry no `Relation` at
all. The one used here was **Sulfuryion's `81402` "Blazing Barrier"** —
`ApplyDebuff` at `AllEnemies`, no relation, so it burns every head regardless
of hit type. Searsha's `76102` also qualifies but additionally strips buffs,
which is pointless here (below) and would change what is being measured.

**PoisonCloud from the Hydra is PROTECTED and cannot be removed** (account
owner — the golden border in the UI). Protection is a first-class thing in the
data: `ApplyStatusEffectParams.StatusEffectInfos[]` carries a `Protection`
field alongside `TypeId`/`Duration`. So "cleanse it off" is not a strategy;
countering it with Burn is.

**How protection works** (live, a Strengthen 25% placed protected
on a whole team; SSOT `battle.effect._protectionComment` has the paths):

- An applied effect's `Protection` is null, or `{Mode, Chance}`. `Mode` is
  `ProtectedFromEnemies` (0) or `FullyProtected` (1). `Chance` is unset when
  the protection always holds; the engine rolls it in `IsProtectedFor`.
- `ProtectedFromEnemies`: the enemy side cannot remove, steal or transfer it.
  `FullyProtected`: neither side can.
- A skill reaches through protection only when it says so: `RemoveProtected`
  on a removal, `IncludeProtected` on a conversion or transfer,
  `ShouldOverrideProtection` on a multiply. Almost every one says `false`.
- `ChangeEffectProtection` (12 skills, e.g. Totem Warden 39004) protects
  effects as they are placed, and `RandomEnemyWithNotProtectedBuff` aims
  past protected buffs.

UNKNOWN, and the account owner flags it as unknown too: whether the HP-Burn
counter is a Hydra-specific interaction or the general counter to poison. Do
not assume either way.

**GATE EVERY PROC MEASUREMENT ON THE HIT TYPE, do not eyeball it.**
`SharedModel.Battle.Effects.HitType` is a plain enum — `Normal 0, Crushing 1,
Critical 2, Glancing 3` — and `HitTypeModifierResult` carries `OldHitType` /
`NewHitType`. Until a trial can state "these hits were not Glancing", a zero
from a proc-carrying effect is uninterpretable — which is exactly how one
`PoisonCloud` trial here produced a convincing-looking null that meant nothing.

### Driving a Hydra: five things that break attribution

Learned the hard way, and every one of them first read as a mechanic:

- **A REDIRECT EXISTS, but do not trust our evidence for when it fires.** The
  account owner reports that a Hydra head without the mark debuff
  redirects an incoming attack to a different head — which would make every
  target assignment suspect. A clean retest did NOT reproduce it: from a fresh
  board with all four heads at 100% and `FireMark` sitting on Head of Blight,
  Harima's `49002` aimed at the UNMARKED Head of Wrath put its full **−15.00%**
  DEF destruction *and* 211,540 damage on **Wrath**, while the marked Blight
  took nothing from that cast.
  The earlier "redirect" reading in this file was CONFOUNDED and has been
  withdrawn: those fights had several champions under `Fear`, which makes a
  champion **miss her turn**. Missed turns produce no damage at all, and the
  damage that did land came from the unfeared champions attacking a different
  head — which reads exactly like a redirect if you are not checking who
  actually acted. So: the mechanic is the account owner's to state, our data
  neither confirms nor locates it, and any future test must first rule out
  Fear on every attacker.
  For reference when testing: the mark is a DEBUFF and which one varies —
  the corpus carries `Mark` 440, `ElectricMark` 590, `FireMark` 740,
  `MarkOfMadness` 750, `HuntersMark` 860, `MarkOfDeath` 950 — so read the
  head's effect list rather than assuming a fixed id.
- **`Fear` (effect 490/491) makes the champion MISS HER TURN.** It does not
  redirect anything — that was this file's earlier reading and it was wrong.
  It matters for a driver because a feared
  champion produces exactly the same symptom as every other refused cast: the
  turn does not advance. Marichka's A3 (`75003`, ally-targeted) cleanses it.
  Always read the attacker's `_heroState` before blaming the mechanic under
  test.
- **`Devoured`.** A champion can be eaten (`IsDevoured`, with the head carrying
  `IsDigestingNow` / `Digestion(n)`), after which she never takes a turn. The
  model names the responsible head exactly — that is how to find it.
  The order, seen in a whole Nightmare Hydra fight played in the battle copy
  (six champions, a plan without give-ups): ONE champion at a
  time carries `HungerCounter`, from turn 1 on; about 115–125 battle turns
  after it was placed she is `Devoured` (`IsDevoured`), and the next one
  carries the counter on that same turn (marked 1 → eaten 112, 112 → 236,
  236 → 355, 355 → 471, 471 → 522, 522 → 550). The later ones went faster
  as the team thinned. Who is marked next decides how long a key champion
  keeps dealing damage.
- **Extra turns.** Some champions act again immediately, so "one action per
  champion per round" is not a safe assumption when attributing a change.
- **A head can go momentarily UNTARGETABLE**, giving the same
  turn-does-not-advance symptom as an illegal target or a cooldown.

### Decrease DEF is a SEPARATE channel from the Cruelty shred

Measured live, Nightmare Hydra, with Androc the Glorious in FORM 2
(`885701 "Gildthorn Assault"`, whose `ApplyDebuff` carries **no relation**, so
it lands without needing a hit and reaches every head).

One cast, four heads, all starting at 100% of base:

| head | DEF | reduction | took the hit? |
|---|---|--:|---|
| Torment | 3964 → 1586 | **−60.00%** | no |
| Wrath | 5007 → 2003 | **−60.00%** | no |
| Blight | 5320 → 1915 | −64.00% | yes |
| Mischief | 3547 → 1277 | −64.00% | yes |

So **effect 151 is a 60% Decrease DEF** (the `family` string
`DecreaseDefence30` names the family, not the magnitude — 150 and 151 are the
two strengths), and the two heads that additionally took a HIT carry exactly
4% more, which is Androc's Cruelty. Arithmetic stays additive on the base
sheet: 5320 × (1 − 0.64) = 1915.2 against 1915 measured.

Three ways it differs from the Cruelty shred, and each matters to the model:

1. **It is NOT bound by Cruelty's 20% boss ceiling.** It took 60% off a boss
   outright, and Cruelty then added 2% MORE on top of a head already at −64%
   (Blight 1915 → 1809 = −66%). So that ceiling governs the BLESSING's own
   accumulation, not the total DEF reduction — see the correction below.
2. **It shows up as an effect row** (`StatusReduceDefence`), which the Cruelty
   shred never does. A debuff-list reader sees this one and misses that one.
3. **It is TEMPORARY.** When it expired, Torment and Wrath returned to exactly
   100.0% of base and Blight fell back to its Cruelty-only −12%. Cruelty's
   share persists to the end of the round; the debuff's does not.

⚠ CORRECTION to "the cap bounds TOTAL DEF reduction". That reading came from
Cruelty clamping to exactly the room left under 20% when 15% had been
DESTROYED first. It does not survive this test: a 60% debuff was not clamped,
and Cruelty still added on top of it. The consistent statement is that
**Cruelty will not raise the total past its own 40%/20% ceiling**, and the open
question is precisely which other reductions it counts — destruction appeared
to count, the temporary debuff demonstrably does not. Do not model a single
global DEF-reduction cap.

### Weaken never touches the sheet — it is a damage-side multiplier

Same fight, same cast (`885702 "Palisade Breaker"`, which applies Weaken 350
alongside Decrease ATK 131 and Decrease RES 721). Every stat of the three
affected heads was read before and after:

| head | Attack | Resistance | Health / DEF / SPD / crit |
|---|--:|--:|---|
| Blight | 10014.08 → 5007.04 (**−50%**) | 295 → 147.5 (**−50%**) | unchanged by this skill |
| Torment | 11891.72 → 5945.86 (**−50%**) | 275 → 137.5 (**−50%**) | unchanged |
| Mischief | 10639.96 → 5319.98 (**−50%**) | 255 → 127.5 (**−50%**) | unchanged |

Effect **350 `IncreaseDamageTaken` was present on all three afterwards and no
stat in the block corresponds to it.** The ATK and RES moves are the OTHER two
debuffs on the same skill. So Weaken is not modelled on the enemy sheet at all
— it belongs in the damage objective as a taken-damage multiplier, and reading
a target's live `Stats` will never reveal it. The effect row is the only
witness, which is the opposite of the Cruelty shred (stat only, no row).

### The `family` string names the family, the higher id is DOUBLE

Three independent measurements in one cast, and it explains a trap: the
`effect-types.json` `family` label carries a NUMBER that is only the weaker
variant's strength.

| effect | family label | measured |
|--:|---|--:|
| 151 `StatusReduceDefence` | `DecreaseDefence30` | **60%** |
| 131 `StatusReduceAttack` | `DecreaseAttack25` | **50%** |
| 721 `StatusReduceResistance` | `DecreaseResistance25` | **50%** |

Each is exactly twice its family label, and each sits one id above the base
variant (150/130/720). So **never read the magnitude off the family name** —
`DecreaseDefence30` applied as effect 151 removes 60%, not 30%. Whether the
+1 = double rule holds beyond these three is untested, but it is consistent
across all three axes measured here.

### Stat debuffs are base-relative and additive, and RES has no pre-debuff cap

Read from the same cast, against each head's own `BaseStats` rather than its
live sheet — which is what makes the claim precise:

| head | RES base → live | ATK base → live | effects |
|---|--:|--:|---|
| Blight | 295 → **147.50** | 10014.08 → **5007.04** | 131, 721 |
| Torment | 275 → **137.50** | 11891.72 → **5945.86** | 131, 721 |
| Mischief | 255 → **127.50** | 10639.96 → **5319.98** | 131, 721 |
| Wrath | 305 → **305.00** | 8449.38 → **8449.38** | 121 **and** 131 |

Every debuffed value is exactly 50% OF BASE. Wrath is the control that settles
the arithmetic: it carries an Increase ATK (121) and a Decrease ATK (131) at
once and its live ATK equals its base to the decimal — `base × (1 + 0.5 − 0.5)`.
So stat debuffs SUM as fractions of the base sheet exactly like gear lines,
stage modifiers and the DEF reductions above; they are not multiplicative on
the running value. (Wrath took no `721`, hence its untouched RES.)

**RESISTANCE has no pre-debuff cap up to at least 295** (BACKLOG C6). If one
applied below that, Blight's 295 would have been clipped before halving and
landed under 147.5; it landed exactly on it, as did 275 and 255.

No stat measured so far clips before its debuff. Crit Rate was long written up
as the exception; that rule is retracted — see the top of this file.

⚠ Still untested for C6: **ACC and C.DMG**. Neither was debuffed here — both
sat unmoved through the whole cast — so nothing was learned about them. That
needs a champion applying Decrease ACC or Decrease C.DMG against a target whose
value is high enough for a cap to show.

### ACCURACY has no pre-debuff cap either (C6)

Nightmare Hydra. Geomancer's `48801 "Tremor Staff"` applies
Decrease ACC (effect **231**) and it landed on three heads across two casts:

| head | ACC base → live |
|---|--:|
| Blight | 330 → **165.00** |
| Wrath | 320 → **160.00** |
| Mischief | 350 → **175.00** |

Exactly 50% of base every time, so nothing clipped the value first: **ACC is
uncapped up to at least 350**. Effect 231 on family `DecreaseAccuracy25` is
again DOUBLE the family label, a fourth witness for that rule.

The same fight also confirmed the base-relative rule for a BUFF: Head of Wrath
took `121` (Increase ATK, family `IncreaseAttack25`) and its ATK went
8449.38 → **12674.07** = base × 1.5 exactly. So buffs and debuffs alike are
fractions of the base sheet, and the +1-id-doubles rule spans both.

⚠ **C.DMG cannot be tested on a Hydra** and the attempt is recorded so nobody
repeats it. Two independent blockers:
1. The heads sit at C.DMG **0.50**, far below any plausible cap, so even a
   successful debuff there proves nothing about a ceiling. A cap test needs a
   target whose C.DMG is high — a player team in the arena runs 200–300%.
2. Landing it needs ACC over the target's RES. Ursuga Warcaller's
   `53302 "Barrel Through"` was resisted outright at an ACC well below the head's
   RES **295–305**, and no head ever showed effect 270/271.
   Note `53302` is NOT hit-free despite carrying no `AfterDamageDealt`: its
   relation is `AfterEffectProcessedOnTarget` with
   `"ActivateOnGlancingHit": false`. When screening for "applies without a
   hit", check for ANY `Relation`, not just the damage phase.

## Stats a counter grows (PassiveChangeStats × a hero counter)

A passive that raises its owner's stat "each time" is two parts: a
`SetHeroCounter` effect counts (hits taken, heals received), and a
`PassiveChangeStats` effect aimed at its owner (`changeStats.selfTargets`)
adds `per × count` of the stat, its mult reading the counter
(`0.05*B_HP*HeroCounterWithId(1)`), capped by its `ValueRange` max
(`B_HP` = 100%). A name in the formula other than the counter is the base
stat it scales on; a formula with none adds flat points (`5*HeroCounterWithId(1)`
SPD, up to 100). The counter's own limit is its setter's (`counters`). 95
such effects in the corpus; `combat::trackers::grows` reads them, no list.

- **`B_HP` is the battle's composed base sheet** (`base_stats`, gear
  included), not the champion's pure base. Read off a recording: after two counted
  hits `stats` Health stood exactly 2 × 5% of `base_stats` Health above it.
- The raise stays until the battle ends; the counter keeps it.
- A gemstone names its counter by the game's name
  (`HeroCounterWithId(Stone26Counter_Counter)`, its setter's `CounterId` -204
  beside it, as for shared counters) and multiplies by `sameSkillCount`
  (copies worn), read as one.

**A hidden helper keeps the count, the visible skill reads it.** Sulfurous
Breath (105104, visible) holds the MAX HP effect; 105105 (`visible: false`,
no name) holds the two setters of counter 1 (+1 a hit, +2 a weak hit, max
20). Nothing links them but the counter: the passive's mult reads counter 1.
Over the corpus, every hidden helper with a counter worth showing and a
visible skill of its champion reads that counter in a visible one but three
(27 of 30; `a_hidden_helpers_counter_is_read_by_a_visible_skill`). Some
counters are read by an active skill instead (93405 → its A3). A grant's
hidden skill (a gemstone, a blessing) has no kit and keeps its own tile.

## Debuff landing: ACC against RES — CONFIRMED

The account owner supplied the game's own curve, and it is one continuous
function of `d = res − acc` in two branches that meet exactly at `d = 30`
(both give 0.70):

| branch | condition | chance |
|---|---|---|
| low | `d ≥ 30` | `0.03 + 0.67·e^(3·(0.3 − d/100))` |
| high | `d < 30` | `0.97 − 0.27·e^(6·(d/100 − 0.3))` |

It **saturates rather than clamping** — 0.97 as accuracy runs away, 0.03 as
resistance does — which is the game's 3% absolute fail/succeed rate seen from
either end. SSOT `battle.debuffLand`; the app reads it through
`debuffLandChance` / `accuracyForLandChance` / `resistanceForLandChance`.

**Accuracy is heavily favoured, and the asymmetry is the useful part:**

| you want | you need |
|---|---|
| land 95% | `acc = res + 14` |
| land 90% | `acc = res − 7` (their resistance can exceed yours) |
| land 50% | `acc = res − 42` |
| resist 95% (hold them to 5%) | `res = acc + 148` |

⚠ **Some skills are guaranteed** and never consult this at all, so a threshold
shown beside such a skill is noise. The app states the numbers against a
champion, not against a cast.

The app quotes the two directions at SEPARATE chances (Settings → Champion
stats; `stats.debuff_land_chance` / `stats.debuff_resist_chance`, shipping at
0.95 and 0.90). One number for both would be wrong in practice: 95% landing is
~14 accuracy, while 95% resisting is ~148 resistance and 90% is ~105. Both are
held to the band the curve can actually reach — one whole percent inside its
asymptotes (`DEBUFF_CHANCE_BAND`, derived from the SSOT curve).

⚠ **Not the "+25 / +105" some in-game stat tools print in orange.** That is a
cruder convention and disagrees with this curve — `acc = res + 105` sits at
96.99%, not 95%. Read the white values from such a tool and derive from this.

## Damage formula — CROSS-CHECKED

An independently-supplied form of the per-hit damage matches ours term for
term, and its mitigation constants are the three already in SSOT
`battle.combat` (`0.85`, `2`, `3000`):

```
mult · (1 + SkillLvlDmg) · (1 + C.DMG) · (1 + Δdmg) · (1 + Weaken)
     · (1 − DmgRedux) · (1 − 0.85·(1 − e^(−2·TargetDEF·(1 − ignoreDEF)/3000)))
```

Mapping onto `crates/combat/src/damage.rs`: `mult` is the evaluated effect
multiplier × `count`; `(1 + SkillLvlDmg)` is `book_multiplier`; `(1 + C.DMG)`
is the crit branch; `(1 + Δdmg)` is `amps.dmg_mul`; Weaken and DmgRedux are the
objective's taken multipliers; and the mitigation term is
`Mitigation::through` verbatim. A concrete hit computed both ways agrees to
2e-13.

The one real difference is framing, not arithmetic: that form is the CRIT hit,
where we report a floor/ceiling band (non-crit floor, crit ceiling, each with
the ±`damageVariance` roll).

# Enemy-MAX-HP damage and the boss caps

Skills whose damage scales on the TARGET's MAX HP (`TRG_HP`, `TRG_B_HP`) ignore
the attacker's gear almost entirely — 10% of a 200M-HP boss is 20M however the
champion is built. Bosses therefore carry a **cap passive** that clamps such a
hit — most to a fraction of their own MAX HP, the Clan Boss and the Chimera to
a flat number of HP. Without it a Coldheart A3 estimate against a Clan Boss
reads far more than the fight actually gives, and the optimizer happily gears
for damage the game will never pay out.

Derived from the embedded corpus (`skill-formulas.json`, live capture) — the
game's own static data, not community write-ups. The community lists
([AyumiLove](https://ayumilove.net/raid-shadow-legends-enemy-max-hp-skill-champions/),
[HellHades](https://hellhades.com/best-enemy-max-hp-champions-in-raid-shadow-legends/))
agree with the champion side and were used as a cross-check; they do not state
the per-boss cap values, which is why the corpus is the source of truth here.

**There are TWO cap shapes.** Most bosses clamp to a FRACTION of their own max
HP (below); the Demon Lord and the Chimera clamp to an ABSOLUTE number of HP
instead. Read "The absolute shape" before assuming a percentage covers a fight
— for the Chimera it is not a rounding error but the wrong unit, off by ~660×.

⚠ **AND ON THE CHIMERA THE CAP APPLIES EARLY.** It clamps the INITIAL formula
value, not the finished hit: the multiplier chain (crit, amps, debuffs,
mitigation) then scales the capped base, so real damage EXCEEDS the stated cap
and varies cast to cast. Measured live — see "The Chimera's cap is a
floor on the BASE".

**THE TELL IS THE GAME'S OWN WORDING.** The four Chimera passives are the ONLY
ones that say *"**Initial** incoming damage inflicted by skills that scale
based on the Chimera's MAX HP cannot exceed …"*. All 13 others — the whole
fractional family AND both Demon Lords, who share the Chimera's flat SHAPE —
say plainly *"damage … cannot exceed"*. So the shape does not decide where the
clamp lands; the word "initial" does. The SSOT records it per skill as
`capsInitialDamage`, and nothing may set that flag without the word or a live
measurement.

## The mechanism, in the game's own terms

The cap is NOT a hidden engine rule. It is an ordinary passive effect on the
boss:

| field | value |
|---|---|
| `KindId` | `ChangeCalculatedDamage` |
| `MultiplierFormula` | `-(CALCULATED_DMG-<cap>*HP)` |
| `Condition` | `reletionEffectScalesByTargetHp&&CALCULATED_DMG>=<cap>*HP&&ownerIsRelatedEffectTarget` |

Read it literally: *when the incoming effect scales by the target's HP, and the
damage it calculated is at least `cap × my MAX HP`, subtract the excess.* `HP`
is the OWNER's (the boss's) max HP, because the boss owns the passive. The net
effect is `min(damage, cap × bossMaxHp)`.

`reletionEffectScalesByTargetHp` (the game's own typo, kept verbatim — it is a
data key) is the engine flag marking the incoming effect as max-HP-scaled. It
appears in **67 effects** across the corpus and nowhere in our code before
the cap was modeled.

Two consequences worth stating plainly:

- The cap is **per hit**, not per turn — `CALCULATED_DMG` is one effect's
  damage. A multi-hit max-HP skill is capped on each hit.
- The cap applies to the **whole calculated hit**, so a mixed formula
  (`2*ATK+0.1*TRG_HP`, Royal Guard) is capped as one number once it counts as
  max-HP-scaled. The ATK half does not get a free pass.

⚠ On the CHIMERA, read `DMG_MUL` here as the damage the FORMULA produced,
before the multiplier chain — not the number that lands; the live measurements
below show the chain applying after the subtraction. Whether the fractional
family's `CALCULATED_DMG` means the same thing is untested — its name suggests
the finished hit, and no measurement contradicts that yet.

## Which bosses cap, and at what

Eleven cap passives exist. Their owners come from the hero corpus via the kit
rule (`floor(skillId/skillIdDivisor) == floor(heroTypeId/heroIdDivisor)`).

| skill | cap | who carries it |
|---|---|---|
| 200009 `Almighty Strength [P]` | **10%** | The classic dungeon/Doom-Tower roster (18 bosses): Hellrazor, Klyssus, Fyro, Skavag, Agreth, Kuldath, Sorath, Grythion, Iragoth, Bommal, Astranyx, Iron Twins, Al-Naemeh, Akumori, and the Tainted variants |
| 200014 `Almighty Strength [P]` | **5%** | The newer/Guardian roster (30 bosses): Force/Magic/Void/Spirit/Arcane Guardian, The Mirrorer, The Protector, The Disruptor, The Incinerator, The Dueler, Minotaur, Borgoth, Amius, Phrygius, Mimic, Tauraze, Maximoz, Draugnell, Leshun, and the Tainted variants |
| 200020 `Almighty Strength [P]` | **5%** | Amius the Lunar Archon |
| 260010 `Almighty Serpent [P]` | **10%** | Hydra (shared/primary head passive) |
| 260404 `Almighty Decay [P]` | 10% | Hydra — Head of Decay |
| 260803 `Almighty Torment [P]` | 10% | Hydra — Head of Torment |
| 261204 `Almighty Blight [P]` | 10% | Hydra — Head of Blight |
| 261604 `Almighty Suffering [P]` | 10% | Hydra — Head of Suffering |
| 262003 `Almighty Mischief [P]` | 10% | Hydra — Head of Mischief |
| 262403 `Almighty Wrath [P]` | 10% | Hydra — Head of Wrath |
| 270206 (unnamed in dump) | **5%** | Mimic |

So the picture is simple enough to model as a policy rather than a per-boss
table: **10% is the older/legacy cap, 5% the modern one**, and every capping
unit is a `boss`-flagged hero. That matches the community's read ("bosses
started at 10%, newer ones are 5%").

### The cap belongs to the DIFFICULTY VARIANT, not the boss's name

Each boss has ~35 hero-type rows (one per difficulty tier), and **only the top
variant carries the cap passive**. Klyssus 22100–22105 have no cap at all; only
22106 does. Hellrazor is the same shape (22060–22065 uncapped, 22066 capped).

That is the game being sensible — a Stage-6 dungeon boss has little enough HP
that a percentage skill is no threat — but it means "which cap does Klyssus
have?" is the wrong question. The right one is "which Klyssus?", and the answer
comes from the picked `heroTypeId`, which is exactly what the Stage tab hands
over. A kind-based default (`boss → 10%`) can only ever be a starting guess;
the per-variant lookup is the truth.

Two cap passives sit in the skill corpus but on no hero record: 260010
(the Hydra's shared "Almighty Serpent") and 270206 (the Mimic's own — her hero
rows carry the generic 200014 at the same 5%, so her fight still caps
correctly). Both are pinned as known-unowned by
`the_cap_table_matches_the_corpus`.

### Watch out: skill 200020's description lies

Its text says *"cannot exceed 10%"* while its formula says `0.05*HP`. **The
formula is the truth** — descriptions are localized strings that drift after a
balance patch. Anyone re-deriving this table from in-game text will get 200020
wrong.

### What does NOT cap

- **Wave enemies and PvP champions** carry no such passive: max-HP damage is
  uncapped there (which is exactly why Coldheart shreds Arena tanks).
- **Minions** — no cap passive of their own. A skill that avoids minions does
  so through its own `targetIsMinion` branch, not through this mechanism.

## The absolute shape: caps stated in HP

Six passives clamp max-HP-scaled damage to a **flat number of HP** rather than
to a share of the boss's bar. They gate on the same engine flag
(`reletionEffectScalesByTargetHp`), so they are the same mechanism — but the
`KindId` and the formula differ, which is exactly why a sweep for
`ChangeCalculatedDamage` missed them:

| | fractional shape | absolute shape |
|---|---|---|
| `KindId` | `ChangeCalculatedDamage` | `ChangeDamageMultiplier` |
| formula | `-(CALCULATED_DMG-<cap>*HP)` | `-(DMG_MUL-<constant>)` |
| depends on the boss's HP | yes | **no** |

| skill | owner | cap |
|---|---|---|
| 200008 `Infernal Resilience [P]` | Demon Lord (Clan Boss), rows 22260–22296 | **75,000** |
| 280104 `Titanic Endurance [P]` | Tainted Demon Lord, rows 28010–28016 | **100,000** |
| 1266907 `Almighty Chimera [P]` | Chimera, rows 26690–26926 | **100,000–200,000 by level** |
| 2266907 `Almighty Ram [P]` | Chimera (Ram head) | same ladder |
| 3266906 `Almighty Lion [P]` | Chimera (Lion head) | same ladder |
| 4266907 `Almighty Viper [P]` | Chimera (Viper head) | same ladder |

### The Chimera's ladder is the difficulty tier

Its passive branches on `ownersLevel`, not on the boss's name or HP:

```
-(((ownersLevel<=100)*(DMG_MUL-100000))
 +((ownersLevel>100&&ownersLevel<=150)*(DMG_MUL-120000))
 +((ownersLevel>150&&ownersLevel<=200)*(DMG_MUL-140000))
 +((ownersLevel>200&&ownersLevel<=250)*(DMG_MUL-160000))
 +((ownersLevel>250&&ownersLevel<=280)*(DMG_MUL-180000))
 +((ownersLevel>280&&ownersLevel<=300)*(DMG_MUL-200000)))
```

Those six bands ARE the six difficulties, and this is not an inference:
`stage-lineups.json` fields the Chimera at level **100/150/200/250/280/300**
for Easy/Normal/Hard/Brutal/Nightmare/Ultra-Nightmare, identically across all
four rotations. So the level a stage pick already carries selects the cap
exactly, with no difficulty→cap table to maintain separately.

Why a fraction cannot stand in: a Nightmare Chimera has **1,195,000,000** max
HP. Ten percent of that is 119.5M against a real ceiling of **180,000** — an
estimate ~660× too generous. Modelling it as "boss → 10%" is worse than
modelling nothing, and modelling nothing (what we did before) still
reads every max-HP hit at its uncapped ceiling.

### What the flat table deliberately leaves out

These passives carry further clamps on damage channels the optimizer does not
score, and they are NOT in `maxHpDamageCapFlatSkills` because nothing would
read them:

- per-tick Poison — 10,000 (2.5%) / 20,000 (5%)
- per-tick HP Burn — 40,000
- reflected damage, Warmaster and Giant Slayer — 100,000 (this is the
  REFLECT/mastery channel of the passive. Note the mastery riders are ALSO
  ordinary max-HP `Damage` effects — Warmaster `0.04*TRG_HP`, Giant Slayer
  `0.03*TRG_HP` on a boss — so on a Chimera they take the normal max-HP capped
  base like any other max-HP hit. Which of the two clamps the engine applies to
  a rider is NOT established: the recorded casts did not separate them.)
- Smite — 100,000–350,000 by tier

The Demon Lord's 200008 also tiers by the ATTACKER's rarity (75,000
Legendary+, 50,000 Epic, 15,000 Rare and below) and lifts to 250,000 for the
Smite-class effect ids 5001632/5001612. We pin **75,000**: it is the cap that
binds for the champions a Clan Boss run is actually built around, and a higher
one would invent damage. Add a rarity axis only once the optimizer takes the
attacker's rarity as an input.

## Which champions actually deal it

37 kit skills on non-boss champions have a `Damage` effect scaling on the
target's max HP. Only **5** carry their own `targetIsBoss` / `targetIsMinion`
branch (Bladechorister Caldor, Cinda Forgeheart, Kurosa the Covetous, Odin
Faefather, Seer) — for those, evaluating the formula already yields the right
answer and the boss cap is a second, outer clamp. The other **32 are capped
only by the boss's passive**, which is precisely the set our model used to get
wrong.

The headline offenders (highest max-HP fraction first):

| champion | rarity | skill | formula |
|---|---|---|---|
| Valkanen | Legendary | 80203 | `1*TRG_HP` — 100% of enemy max HP |
| Tolf the Maimed | Epic | 63703 | `(TRG_CUR_HP+TRG_SHIELDS_SUM_VALUE)-(0.5*TRG_HP)` |
| Defiled Sinner | Epic | 36504 | `0.15*TRG_HP` |
| Coldheart | Rare | 403 | `TRG_HP*0.1+ATK*1.7` |
| Gnut | Legendary | 80103 | `1.5*DEF+0.1*TRG_HP` |
| Septimus | Legendary | 4402 | `3.5*ATK+0.1*TRG_HP` |
| Royal Guard | Epic | 1302 | `2*ATK+0.1*TRG_HP` |
| Husk / Graazur / Androc | — | 12102 / 79202 / 885703 | `0.1*TRG_HP` |
| Acrizia | Legendary | 47201–47203 | `0.02`–`0.05*TRG_HP` |
| Armiger, Cecilia, Galleus | — | 10502, 101902, 88506 | `…*DEF+0.05*TRG_HP` |
| Marius, Sydax, Wallmaster Othorion | — | 87302, 105402, 88002 | `…+0.03…0.035*TRG_HP` |
| Steel Bowyer | Rare | 31304 | `0.02*TRG_HP+3*ATK` |
| Kalvalax | Legendary | 66403 | `(3.5*ATK)+(<CD stacks>*0.01*TRG_HP)` |

Valkanen against an uncapped model is the extreme case: the estimate reads a
full boss health bar per cast.

## How we model it

`crates/combat` detects max-HP scaling **structurally**, the same way the
engine's flag does — never by matching formula strings:

1. An effect is max-HP-scaled when its parsed formula's free names include a
   token the vocabulary maps to the target's `MaxHp` or `BaseMaxHp` slot
   (`Expr::free_names` + `Vocab::lookup`). New tokens in a future patch are
   picked up automatically as long as the SSOT maps them.
2. The cap fraction comes from the SSOT (`battle.combat.maxHpDamageCap`),
   selected by the target's kind. Unknown kind → no cap (a ceiling, honest:
   we never invent a clamp for a fight we can't identify).
3. The clamp applies **per effect, after mitigation and crit** — matching
   `CALCULATED_DMG` — to both the floor and the ceiling of the range.
   ⚠ For the CHIMERA this is measurably WRONG: its cap clamps the initial
   formula value and the multiplier chain then scales the capped base (bug
   C19, evidence below). The fractional-cap bosses are unmeasured; this step
   describes what the code does, which may still be right for them.

Grant riders (Warmaster / Giant Slayer `TRG_HP` hits) go through the same
clamp: they are max-HP-scaled effects and the boss passive does not care who
produced them.

Both shapes ride the same clamp: `Mitigation` carries `max_hp_damage_cap` (the
fraction) and `max_hp_damage_cap_flat` (HP), and **the stricter binds**, so a
passive that ever stated both needs no new rule. The flat value resolves per
target from `maxHpDamageCapFlatSkills` at the target's LEVEL
(`max_hp_cap_flat_for_type`), because the Chimera's ladder branches on it.

Two carriers of the same number, deliberately:

- **the solver** carries each shape at its own point in the chain
  (`pool.rs`): the Chimera's initial cap as `max_hp_hit_cap` on the formula
  value, the fractional family and the Demon Lords as `max_hp_final_cap` on
  the finished hit — the stricter when a target states both. Both are
  `× hits`, and only when every scoring hit is max-HP-scaled. Formerly
  the finished-hit shape was left out on purpose ("the honest
  ceiling"), and a 5% Proving Grounds boss read ~2M for Marius' A2 where the
  fight paid 250k a hit — a ceiling so far above the fight that it geared for
  damage the boss never lets through;
- **the live estimate** clamps each hit off the snapshot's own hero type and
  level.

A fractional cap binding in the fight is now MEASURED, not just read off the
corpus: Marius' A2 (`1.2*DEF+0.03*TRG_HP`) lands exactly 250,000 a hit on a
level-300 Proving Grounds boss (5% of ~5.0M). Whether
`CALCULATED_DMG` is read before or after DEF mitigation is still not pinned by
that number — the hit exceeds the cap either way for a real Marius.

The UI states the unit rather than hiding it: the Enemy card's "Caps MAX HP
damage at" is one field with a **% of MAX HP / Flat HP** toggle, and a stage
pick fills whichever unit that boss actually uses.

## The Chimera's cap is a floor on the BASE, not a ceiling on the hit

⚠ **Measured live against the real Chimera; it contradicts the
reading the rest of this file was written under.** Everything in this section
is about the CHIMERA. The other bosses were not measured and are assumed to
work as the rest of this file describes. On the Chimera, the cap does NOT clamp
the finished hit. It clamps the INITIAL formula value, and the whole multiplier
chain then scales that capped base:

```text
final = min(raw_formula, cap) x crit x amps x debuffs x mitigation x variance
```

Plarium states this themselves (official Chimera notes): *"the restriction
applies to the initial amount of damage before all the contributing factors get
calculated, like critical DMG, buffs, debuffs, passives, etc."* A hit therefore
routinely **exceeds** the stated cap, and two identical casts land on
**different** numbers.

### The four casts that settle it

Husk `12102` "Despair" — `0.1*TRG_HP`, ONE hit, no condition on the damage
effect, single enemy, `CurrentFormIndex` 0 throughout. Read as the delta of the
Chimera's own `DamageTaken`, one actor per turn, baseline taken immediately
before each cast:

| fight | Chimera MAX HP | cap | cast A | cast B |
|---|---|---|---|---|
| Ultra-Nightmare (lvl 300) | 1,608,851,430 | 200,000 | 396,113.6 | 422,036.7 |
| Easy (lvl 100) | 59,172,600 | 100,000 | 321,097.6 | 246,649.7 |

Three things fall out, each fatal to the "clamps the finished hit" reading:

1. **Identical casts differ** — 321,097.6 then 246,649.7 in the SAME fight
   (-23.2%). A `min()` cannot return two values. Nothing sits at a ceiling.
2. **The cap halved, the damage did not.** Easy's cap is half Ultra-Nightmare's,
   so pinned damage would give ratio 0.50. Observed mean ratio **0.6939**.
3. **It does not free-scale on MAX HP either.** Easy's Chimera has 27x less HP;
   an unclamped `0.1*TRG_HP` would be 27x smaller. It was 1.4x smaller.

### The model reconciles exactly

Dividing each cast by its own fight's cap gives the post-cap multiplier:

| fight | cap | post-cap multiplier (mean) |
|---|---|---|
| Easy | 100,000 | **2.8388x** |
| Ultra-Nightmare | 200,000 | **2.0454x** |

Predicted Easy/Ultra ratio `(100000 x 2.8388) / (200000 x 2.0454)` = **0.6939**,
observed **0.6939**. The Ultra-Nightmare multiplier is the lower of the two
because that Chimera carried far more DEF (2,082-8,009 vs 1,167), so mitigation
ate more of the post-cap chain. Both sit in the same 2-3x band — crit and
mitigation, nothing cap-shaped.

### What this changes for gearing

The advice inverts — **against a Chimera**, and only there until someone
measures another boss:

- **Raw formula scaling above the cap is wasted** — a bigger `TRG_HP`
  coefficient buys nothing once `raw > cap`, and every max-HP skill is far
  above it (Despair is 59x the cap even on Easy).
- **Every multiplier downstream is fully effective** — crit, C.DMG, damage
  amps, Ignore DEF, Weaken all scale the capped base and are worth exactly what
  they are worth anywhere else.

The old reading said gear buys nothing once the cap binds. That is wrong: the
cap flattens only the formula term, never the chain.

### What this leaves open

The decomposition of a single cast is NOT settled. The post-cap multipliers
(2.0-2.8x) are consistent with Husk's crit and the fights' mitigation, but the
casts were not instrumented per-component, and the casters wore Ignore-DEF gear.
Warmaster/Giant Slayer riders (`0.04`/`0.03*TRG_HP` on a boss) are themselves
max-HP-scaled and take their own capped base, so a cast may carry more than one.
Nothing here pins how many fired. Do not read a rider count out of these four
numbers — earlier attempts to do exactly that produced three successive wrong
models before the Plarium note settled the ordering.

## Verification

`cargo test -p combat` covers the detector, the per-kind cap selection, the
per-effect clamp, the mixed-formula case, the flat clamp and the
stricter-of-the-two fold. `cargo test -p ruestmeister` pins the tables against the
corpus: `the_flat_cap_reads_the_chimeras_difficulty_ladder` walks the six
Chimera tiers by hero id and level, and `the_flat_cap_table_matches_the_corpus`
asserts every row is somebody's real passive, that the bands rise, and that the
two tables never name the same skill. `enemy-card-max-hp-cap.spec.ts` covers
the two-unit field.

The numbers above are reproducible from the corpus. The sweep that FINDS every
cap passive — the one that would have caught the absolute shape the first time
— keys on the engine flag rather than on a `KindId`:

```bash
# every skill whose condition carries reletionEffectScalesByTargetHp
node -e "…"   # see git history of this file for the extraction one-liners
```

Re-run after a corpus refresh. A new fractional cap updates
`maxHpDamageCapSkills`; a new absolute one updates `maxHpDamageCapFlatSkills`
(`flat` for a constant, `byLevel` for a ladder) — both in `game-surface.json`,
and both guarded by the tests above.

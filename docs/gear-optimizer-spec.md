# Gear optimizer — what a build's quality depends on

Everything that influences a build's quality and so is configurable on the
Optimizer page (requirements taken with the user). The page is
whole from day one: a feature not built yet stands in its final place,
disabled, behind a gate in `src/capabilities.ts` (app-wide), so shipping it
flips one entry. Standing decisions: all account data lives in the
per-account store (`index.db`); the search is exact and exhaustive, with no
caps. What is still open is in `docs/BACKLOG.md` (F1, F1h).

## 1. Optimization modes (the score function)

- **Balanced / stat-priority** — rank builds by a weighted sum over stats.
  Per-stat priorities are pool shares; each weighted stat is always
  normalized by its **potential** — the max that stat can reach from this
  pool (min floors and max ceilings excluded, a stat-gated bonus counted at
  its best case: these rules constrain the run, not the yardstick), found
  by a ghost single-stat run before the real search — so the score is "fraction of achievable" per
  axis (0..1 overall) and a SPD point and an HP point compare fairly.
- **Damage** — rank by damage of a **chosen skill** (e.g. "A1"): this is our
  `crates/combat` engine's home turf — skill formula, multipliers, crit math,
  amplifier grants. Per-skill include-checkboxes and priority for multi-skill
  rotations; passives folded in (e.g. a [P] that adds damage vs lower-ATK
  targets).
- **Survival / eHP** — rank by effective HP (HP × DEF mitigation, our
  verified eHP curve), optionally attacker-relative (Ignore DEF).
- **Presets**: saved settings the user names and reorders.
- **Tie breakers** rank equal-score builds by ordered keys; the **tie
  tolerance** (0..20%) widens "equal": builds within it
  of the best score rank by the keys instead of raw score. Solver semantics
  and admissibility: `Settings::tie_tolerance` in `crates/optimizer`.

## 2. Champion context

- Current champion with full stat breakdown (base | bonus split per stat),
  from the exact out-of-battle stat oracle (0.0 error is the bar).
- **Masteries**: the champion's current picks, read off her mastery tree,
  and simulating different stat-affecting
  masteries (Blade Disciple ATK+75, Deadly Precision CR+5%, Keen Strike
  CD+10%, Flawless Execution CD+20%, Tough/Iron Skin, Defiant/Unshakeable,
  Steadfast, Pinpoint/Eagle Eye, Elixir of Life, **Lore of Steel** — set/glyph
  amplifier, auto-detected but overridable).
- **Aura**: leader-skill aura type + area applicability.
- **Area bonus** (Great Hall / arena-area bonuses) — per-area stat adders
  (columns of the stat oracle).
- **Blessing + relic**: current ones apply; see Theorycraft (§7).

## 3. Battle scenario (feeds damage/eHP modes)

- **Boss/enemy presets** (Clan Boss, Hydra, Chimera per rotation/stage,
  Dragon, Arena) and a **custom enemy**. Each carries enemy HP / ATK /
  DEF / SPD / C.RATE / C.DMG / RES / ACC (with stage modifiers) and level.
- Custom enemy: DEF, HP, level (drives level-gated formulas), "enemy ignores
  DEF %", owner damage-reduction %, enemy AoE damage reduction %.
- **Enemy buffs** (e.g. Increase DEF, shields) and **debuffs** (Decrease
  DEF, Weaken…) — multi-select; each maps to stat/damage modifiers.
- **Own buffs/debuffs** the team will provide (Increase ATK, C.DMG buffs …).
- **DEF destroyed** at cast (a share; stacks with Decrease DEF and Cruelty).
- Our damage engine already models: formulas, affinity, crit, grants,
  variance; enemy-side context maps onto `UnitCtx` + effect modifiers
  (BACKLOG C1 closes the remaining gaps).

## 4. Stat constraints

Per stat (HP, ATK, DEF, SPD, C.RATE, C.DMG, RES, ACC):
- **Min** (hard floor — e.g. SPD ≥ 310, ACC ≥ boss floor), **Max** (cap the
  search), **Cap** (treat surplus as worthless, e.g. C.RATE 100%), each also
  relative to another stat (`StatConfig`, `src/optimizer/model.ts`).
- Priority level per stat (for balanced mode).

## 5. Item pool

- Own equipped gear · other champions' gear (excluding chosen champions,
  champion tags and teams) · gear tags it may only or never use · gear
  still in the inbox (`PoolConfig`, `src/optimizer/model.ts`).
- Theorycraft pool transforms: **score at level 16** (upgrade planning —
  this IS the max primary bonus: main values depend only on rank/slot/level,
  never on rarity or ascension, verified across the SFC account-DB sample),
  **max ascension bonus** (rank caps the ascend level; needs level 12),
  per-slot ascension stat override (current vs chosen). Where a stat can
  HURT the run (max ceiling, shield-diluted HP), the in-between milestones
  and ascend levels enter the pool as competing variants and the exact
  search picks — never a blind jump to the max.
- The data comes from `/artifacts`: id, kindId (slot), rankId,
  rarityId, setKindId, level, ascendLevel, primary/secondary/ascend blocks
  incl. `statValue`, `glyphValue`, `mValue` — i.e. substats, glyph boosts and
  ascension stats are all readable. `/champions` gives equipped slot→artifact
  maps + lock/tier state.

## 6. Slots, sets, glyphs

- **Slots**: per-slot include toggle; per-slot allowed MAIN stats (e.g.
  gloves: C.DMG only; boots: SPD/DEF%; chest: ATK%/DEF%/ACC); per-slot
  ascension-stat choice.
- **Sets**: required sets with piece count (4-pc one click; 2-pc/9-pc pick
  the count; multiple requirements, e.g. "2× Bloodshield"); allowed/excluded
  set list (click to exclude — the solver must know every set's bonus:
  BACKLOG A9 `artifact-sets` read); accessory sets (Refresh, Cleansing,
  Bloodshield, Reaction, Revenge) and proc/"variable" sets whose value is
  conditional (Swift Parry, Deflection, Protection, Stone Skin, Supersonic,
  Merciless, Slayer, Feral, Pinpoint, Mercurial, …), counted with their
  stat components.
- **Glyphs theorycraft**: per-stat glyph floor ("assume every piece glyphed to
  value X per stat", chips = rank-6 level-1..6 values), normalize-all toggle,
  exclude glyphs entirely. (Glyph truth per piece already comes
  from `/artifacts`.)

## 7. Theorycraft overrides & comparison

- **Try relic** (any relic in the game at any level) and **try blessing**
  (any, grade 1–6★) replacing the equipped ones for the run.
- **Comparing alternatives** is cueing whole runs, one per choice, not a
  cartesian "strategy × blessing × relic" inside one run:
  a blessing, relic or mastery pick changes a stat fold, not the
  search space. A set requirement does reshape it, so set alternatives stay
  in one run (`setAlternatives`).

## 8. Computation & results

- Search: exact, local in Rust (`crates/optimizer`), step by step below. It
  keeps the best builds, as many as Settings say (`results_shown`, default
  `DEFAULT_RESULTS_SHOWN`). Why it is built this way:
  `docs/reference/optimizer-performance.md`.
- Results: ranked builds with full stat sheet, set composition, per-piece
  list, delta vs current build; a build is equipped only after the user
  confirms which pieces move.
- **Run history** (beside the champion picker): every Optimize that is not
  cancelled within its first 5 s lands there with its results, one row per
  champion + setup (the latest run of a setup replaces its earlier row),
  capped by Settings → Optimizer search → "Keep history" (default 1000). The
  cap bites only when a run is added or the list is read — never as the
  number is typed (Settings autosaves per keystroke); the battle recorder's
  "Keep the last" follows the same rule at the next fight. Store:
  `optimizer_history` (`store_history_*`), model: `src/optimizer/history.ts`.
- **Unnamed teams**: cueing an ad-hoc team stores it as a team flagged
  `unnamed` (the queue only reads stored teams), named "fight ·
  time" (no prefix). Settings → Optimizer search → "Keep unnamed teams" (default 10, 0
  allowed) is how many IDLE ones survive — one that is the Optimizer's
  subject, has a queue entry or is worn by a team always does; the sweep
  runs when the Optimizer stores the next one (`sweepUnnamedTeams`). Naming
  it anywhere (the subject bar's pencil, the Teams page) clears the flag.
  A membership edit in the Optimizer's champion picker FORKS a named team
  to the draft (the named team never changes there — the Teams page's
  Add/Remove do that) and edits an unnamed team in place.
- **Team/batch mode**: a champion's settings are saved as a plan; the run
  queue works through several champions with **gear exclusivity** (each
  piece goes to at most one champion, by order): `docs/optimizer-queue.md`.

### What a run does, step by step

**1. The gear pool** (`pool::build_pool`). Every piece the settings allow goes
into the pool of its slot. Left out: locked slots, accessories of another
faction, unclaimed gear, gear the owner rules, protected teams, never-use tags
or an earlier queue entry keep back, and pieces a slot's main stat or tag
choice rules out. A kept slot offers only the piece she wears. When the
required sets need every slot that can carry them, those slots offer only
these sets.

**2. Prepare** (`stat_potentials`), only for a goal of several parts. Damage,
eHP and each weighted stat get their own maximum, without the minimums and
maximums, and with bonuses that depend on a stat counted as active. Each part
of a build's score is measured against its maximum. One part after another
runs on all cores to its end (`layers.rs`: fill one slot of every half-finished
build, keep only those no other one beats); there is no time limit.

**3. Finding builds** (`optimize_impl`). Still no search, only what makes it
fast:

- Every piece becomes one row of stats for this champion, percentages already
  worked out on her base stats.
- A piece that another piece of its slot equals or beats in everything the run
  looks at is dropped. Pieces are compared within their set; all sets that
  change nothing in this run count as one. Rank 1 stays exact. A lower rank can
  miss a build that only swaps in such a weaker piece.
- Minimums she meets without any gear drop out.
- For every slot, tables say what the slots after it can add at most: per stat,
  per mix of stats, and for damage and eHP jointly with every minimum and
  required set of the setup. The tables hold exactly as many as it has
  (`Profile`): room for more makes every check slower. What damage sets add
  counts only as far as the open slots can complete them together (`room.rs`):
  one piece fills one slot, and a required set takes its slots first.
- The slots get their order: the one with the most pieces left first, the one
  with the fewest last. The ways beside the plain walk take the slot first that
  can add most to the hardest minimum, a piece's share of its set's bonus
  included. Within a slot the best piece comes first.
- A first list: quick builds slot by slot, then swaps of one piece, and of two
  for the best ones. The swap of two is the best one out of all pieces
  (`pairs.rs`): pieces are bundled by set and split in halves, and a bundle is
  left out only when even its best stats cannot win.

**4. Full sweep** (`optimize_with`). Half the cores, at least one, walk the
whole tree: a build is filled slot by slot, and a branch is left as soon as the
tables show that nothing below it can enter the list, meet a minimum or a
required set, or stay under a maximum. The other half, at least one, runs four
ways in turns (`turns.rs`); the one that has worked the least is next:

- **Rounds** open the most promising half-finished builds first. The others
  wait, none is lost. What a build can still reach counts a set by the pieces
  already worn: the last missing one brings the whole bonus, a step the open
  slots cannot fill brings nothing.
- **Finishing** completes the builds a round just opened and improves them by
  swaps.
- **Set swaps** (`set_swaps.rs`) put all missing pieces of a set into a listed
  build at once and let the other slots settle around them. Every set step goes
  in once in every choice of slots, and the one that comes closest to a better
  build is settled first.
- **Small searches** look at a shortlist of every slot, once freely and once
  with each damage set required. They run only for a damage goal with a
  minimum, on a pool at least twice the shortlist.

All of them share one list, so a better build found by one raises the bar for
all. When Settings allow one core, the two halves share it in slices of equal
length (`OneCore`). `optimize` is the plain walk alone, for
benchmarks and tests.

**5. The end.** The list is proven when the plain walk is through, or when the
rounds have nothing left waiting; the first of the two ends the run. Finishing,
the set swaps and the small searches only find builds, they prove nothing. Otherwise
auto-finish ends the run after the set seconds without a better build, counted
in the full sweep only, or the user does. The list is then the best found, not
proven. Builds of equal score are ordered by the tie breakers.

Several set choices (`setAlternatives`) are one search each; their builds end up
in one list. The cores are all but one unless Settings say otherwise
(`auto_cores`).

## 9. What it reads

The artifact vault with substats, glyphs and ascension (`/artifacts`), the
equipped maps and lock state (`/champions`), the set kind per piece, the
skill corpus and the damage engine with grants and affinity
(`crates/combat`), the eHP curve, the blessing and relic per champion, and
the sell rules (the never-sell guard).

## 10. Page layout

The Optimizer page has tabs Team · Stats · Scenario · Sets · Slots & Glyphs ·
Candidates · Results.

## 11. Grants that move with her own gear

A champion-level grant (mastery, blessing, relic, a gemstone in the relic) is
read ONCE, on her sheet WITHOUT gear (`grant_reading`). Two of one gemstone
are one reading at two copies (`GrantAt`, the formulas' `sameSkillCount`). A
grant amplifier whose relation fires on another kind of damage (reflected
damage, poison and HP Burn ticks, bombs: `params.Relation.EffectKindIds`
without `Damage`, SSOT `relationKinds`) reads nothing: it amplifies neither a
cast nor a hit on her. A theorycrafted relic's gem slots are its kind's
(`relicSlots`: relics.json `relics[].sockets`, else a relic of that kind the
roster wears); it holds nothing, so only its picks count (`scored_stones`). Three shapes read her own stats, so that one
reading is wrong for every real build; the solver scores each one per build.
The game facts behind them (what `B_*` reads, which grants have which shape)
are in `docs/reference/data/damage-formula.md`, "Grants that read her own
stats". `cargo run -p combat --example gear_grants` lists every grant whose
scored effect reads her own stats and how a build reaches it (`GATE`,
`RIDER`, `SHARE`, or `--` for read once). Run it after a corpus refresh: the
`--` lines are what is left.

- **A share of her own stats.** `combat::damage::stat_line_forms` fits each
  line as `c0 + Σ k_s·x_s` at probe points across the gear box (any counter,
  ally count or HP share pinned by the Scenario as a constant factor),
  verifies it (a cap or a FLOOR of a stat fails and keeps the one reading),
  and marks a line read through a counter pinned to one (`per_unit`: one
  unit's worth, not her share — never coupled). `pool::apply_grant_stats`
  puts each `k` into `ChampionCtx::coupling` and `c0`, like every plain
  grant value, into `ChampionCtx::grant_points`, at the row's weight.
  `ChampionCtx::sheet` applies the couplings to the pre-buff sheet (base,
  non-gear bonuses, gear) and adds the grant points after: a grant's stat
  change is a buff, so one grant never feeds another's share. The coupling
  is linear, so it is applied to every PART of a sheet (each piece's
  vector, each set bonus, the gearless start); the exact score, every bound
  and dominance stay right with no channel of their own (`k ≥ 0` keeps every
  contribution non-negative). The damage probe leaves the grant points out
  of its `B_*` reads (`UnitCtx::grant_points`) and keeps them in the live
  ones.
- **A comparison of her stat with the enemy's** on an amplifier effect.
  `combat::damage::gated_grant_reading` reads the grant without the gated
  effect (`base`) and the gated effect ALONE with the comparison dropped;
  that reading is the gate's channels (ignore-DEF added, damage multiplier
  and damage-taken cut multiplied on top of `base`). Whether the gate is
  live is the rest of that effect's own condition, never the rest of the
  grant. The threshold comes from fitting the comparison's two sides along
  the axis; the target side reads the configured enemy in both relations.
  The solver (`GearGate`) turns each gate on per build from the build's
  game-exact sheet (Lore of Steel rounding included, `Search::rate`), so the
  score and the reported damage agree at the threshold. Every bound takes
  the gate's best case (`gate_ceiling`, `taken_ceiling`, the `score_at_opt` /
  `ehp_at_opt` twins of the score bound and the covers). A gate whose bonus
  sits on the LOW side (Bring It Down, Sigil) makes its axis harming for
  dominance, like a flat-shield dilution's HP. `run_settings` — the one
  setup the run and every preview share — calls `settle_gates`, which takes
  each axis's reachable range over the pool and the kept pieces: a gate on
  across all of it becomes a constant (bounded at its value), one off
  across it drops out.
- **Flat rider damage that scales with her stats.** `combat::damage::rider_form`
  fits the rider the same way. The objective adds `R(t) = c0 + Σ coeff·t` to
  the finished hit, un-mitigated, never critting, outside every amp and cap
  (`DamageObjective::rider`). It is affine, so the direction planes take it
  exactly; it is not part of `L`, so the damage profiles stand down for such
  a run, as they do for a cross term. A rider that reads no gear axis stays
  out (a constant cannot reorder builds), and one whose condition the
  Scenario never opens reads zero.

The reference row reads on the builds' scale: her captured sheet goes
through the same `ChampionCtx::sheet` (`scored_ctx`).

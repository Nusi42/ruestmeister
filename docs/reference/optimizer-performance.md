# Optimizer search performance — why the search is built this way

What a run does, step by step: `docs/gear-optimizer-spec.md` §8. This file gives
the measured reason behind each choice. Open asks are in `docs/BACKLOG.md` (F1).

The best build usually arrives within seconds; the rest of a run is proof. Of 264
real setups, 168 are proven on 6 cores within 30 s after the last gain.

The auto-finish wait is the user's number in full, never shortened by coverage.
The quiet clock starts with stage 3 (`watchTick` in `src/optimizer/queue.ts`).

## Several ways that take turns

Half the cores walk the whole tree, the other half runs several ways in turns
over the same list (`turns.rs`): the walk is strong at proving, the ways at
finding builds that meet several floors and a required set at once.

**No way has a time budget, and no number is fitted to a setup.** The way that
has worked the least is next; one that finds nothing counts more each time.

- **Rounds grow** while nothing better turns up and start small after a find:
  small ones find, wide ones prove, because they compare more builds at once.
- **Slot order**: first the slot that can add most to the hardest floor, a
  piece's share of its set's bonus included.
- **Two bounds, half the picks each**: they rank differently, and each finds
  builds early that the other one opens late.
- **Compare with the strongest few hundred**: a full comparison grows with the
  square of a set group; with 100 or fewer the runs lose builds.
- **Set swaps** (`set_swaps.rs`): a better build often wears another set, and
  every step towards it looks worse until the set is complete. The tries are
  ordered by the whole build with the set in. What it lacks weighs little at
  first and more each time (a penalty method), so the slots settle on a strong
  build and not on the nearest allowed one.
- **The swap of two looks at all pieces** (`pairs.rs`): bundles of pieces are
  bounded and split, so the best pair is exact at a fraction of the checks.
- **Damage sets share the open slots** (`room.rs`): this tight bound proves
  damage builds with one required set up to 14 times faster.
- **A set counts by the pieces worn** in what a build can still reach.
- **Tables are as large as the setup**: a check gets slower with every floor they
  have room for, so they hold exactly the setup's own.

Measured without a gain: more cores for the ways beside the walk, larger rounds
at the start, one bound only, a beam of fixed width, a max ceiling folded into
the bounds, two open slots solved by a run of their own (0.3 s per pair, nearly
all preparation).

`Outcome::limit` is a proven upper bound, not an estimate of the gap: on hard
setups it stays well above the best build, so it is not shown.

## The plain walk on many cores

Workers take units off an atomic cursor and share one incumbent, whose pruning
floor is read lock-free. It scales to about 16 threads; from there memory
bandwidth is the limit, not locks, scheduling or the cost of a fork.

- **Units are (root, depth-1) prefixes** (`split_prefixes`): the pass cannot beat
  its longest unit, and a single root can hold most of the work.
- **An early strong build matters more than threads**: what the shared floor does
  not cut yet, every worker explores.
- **The cursor stays**: Rayon tied with it or was slower.
- **Auto counts logical processors**: 49% more nodes on long runs, 4% slower on
  short ones.

## A required set is a floor of the bound, not only a count

A bound that only counts pieces assumes the best piece in every open slot, even
where the slot still owes the set. So each required set is one more floor of the
damage and eHP profiles (`floor_pot`): 2-12 times the coverage at the same number
of checks. `exact_damage_with_required_set_seed_sweep` guards the credit for the
slot's own tail. Point lists are sorted by that count, so a scan stops at the
first point that owes too much (`CurveProfile::req_k`).

## Prepare

No ghost reads the clock, so its divisor is the same on every PC. `ghost_probe`
prints the time of every goal of a frozen case.

- **A live stat gate** ("+6% damage while the enemy has more MAX HP") makes HP
  harmful, which keeps many more pieces in play. Ghosts count it as always on.
- **A max ceiling on the scored stat** turns the goal into hunting an exact sum.
  Ghosts run without it and clamp.
- **A product of two stats** (ATK × SPD) is no sum over the pieces. The profiles
  walk one additive cover of it (`DamageObjective::product_covers`); more covers,
  a fitted one or finer buckets add cost and no speed.
- **Slot by slot, keeping only builds no other one beats** (`layers.rs`): the
  hardest goals take 5 s on 24 cores, at a peak of 534 MB.

## How to measure

- **Two versions of the search**: side by side on many setups, both stopped the
  way a run stops (seconds without a gain in the sweep). The threads race, so two
  runs of one version can differ: repeat what differs.
- **The plain walk**: compare work, not time; a busy machine changes wall clock
  and cpu time alike. `node scripts/optimizer-ab.mjs <base.exe> <new.exe> <cases>`
  runs each case on one thread and a fixed check budget and prints coverage,
  leaves, best score and the cost per check.
- **Use a damage-hard case** (harima, sieg). On titus-a1 `cover_cap` is 1, so
  anything around the covers reads as free.
- `optimizer --example threads_bench` with `tight=FLOOR` loads the exhaustive
  pass; its default goal prunes too hard to show anything.
- Read coverage only from the Exhaustive phase, and judge joint-break changes by
  the sfxbrk counters.
- Never time an unoptimized binary: at opt-level 0 the search is 19 times slower.
  `[profile.dev.package.optimizer]` pins opt-level 3.

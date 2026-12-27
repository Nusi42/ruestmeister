# Optimizer search performance — what was measured, and what not to re-try

Findings from the gear optimizer's exhaustive pass, all measured rather than
reasoned. They live here because they are **reference, not open work**: the
open asks are in `docs/BACKLOG.md` (F1), and this is what the next person
needs to avoid paying for the same probe twice.

Every "do not re-open" below was actually built and A/B'd. The obvious
answers were mostly wrong, which is the whole reason this file exists.

## Where the time goes

FINDING is solved — the optimum arrives in seconds on real fixtures. PROVING
is not: on endgame-shaped pools no build proves at interactive timescales, the
mass sitting at depths 7-8 where 98-99.6% of nodes die *at entry* (the bounds
are right, one level too late).

Product call: the auto-finish wait is the user's number in full, never
shortened by coverage (a few percent settled say little about the rest, and
how fast they arrive depends on the PC). The quiet clock counts only from
stage 3's own start (`watchTick` in `src/optimizer/queue.ts`).

## The root split, and why it flattens

`optimize_with` (Settings → "Processor cores", auto = all) hands root
candidates to N workers off an atomic cursor, sharing ONE incumbent: a top-N
heap behind a mutex, with the pruning floor republished as an atomic so the
hot path reads it lock-free.

Measured on 32 cores: complete cases 9.2 s → 2.5 s (3.7×, then flat past 16).
`sieg` at 90 s went 0.066% → 2.239% covered at 32 threads (16× the node rate),
same optimum at the same second in every configuration.

Why it flattens — measured on titus-a1, 32-core box. **The obvious
answers are all wrong and cost a probe each:**

- **NOT lock contention.** Workers check within 0.1% of the sequential node
  count, and the pruning floor is a lock-free atomic read.
- **NOT root imbalance in the scheduling sense**, so work stealing buys
  nothing: 187 root subtrees, 11.1 s total work, longest single subtree
  0.614 s. The critical-path bound at 16 threads is 0.69 s — the atomic cursor
  already schedules within noise of optimal.
- **NOT fork cost.** A worker's scratch clone measured 2.3 ms.
- **IT IS BANDWIDTH/CONTENTION, not capacity.** Per-core throughput falls
  5.1M → 3.6M checks/core-sec from 4 to 16 threads (~30% more time per node):
  total CPU work rises 7.5 s → 10.5 s for the same 41.9M checks while wall
  clock only moves 3.60 s → 2.44 s. The curve degrades smoothly from thread 1
  (1.80× → 1.50× → 1.23× → 1.19×) with no knee, so a "working set ÷ L3" rule
  would mispredict it — and L3 is not a usable divisor anyway on a 9950X3D
  (two CCDs, 96 MB + 32 MB, reported as one 131072 KB number true of no core).

## The split unit was the real wall

A unit is indivisible, so the pass can never beat `total_work / longest_unit`
— and on the runs that matter the longest unit is the whole pass. On the real
fixtures: titus 226 roots, longest 18.9 s of 180.5 s (a 9.6× ceiling against a
measured 5.8-6.0×); the Nais damage case completed exactly ONE of its 347 root
subtrees in 120 s at 32 threads, i.e. a 1.0× ceiling — cores bought nothing
they could prove.

`split_prefixes` splits on (root, depth-1) prefixes instead of roots alone:
titus 32 threads 26.3 s → 19.0 s (1.38×, interleaved A/B, same optimum),
synthetic 32 threads 5.80× → ~10×, and speculative excess FELL (+8.05% →
+3.14%). Fine units cost ~4% at 8 threads (inside the ±17% band), so the
`MIN_UNITS` floor applies only from `FINE_SPLIT_WORKERS` up.

## Speculative work is the ceiling on some loads

Splitting the root races the workers to arm the shared incumbent, so a
parallel run explores branches a sequential walk would already have pruned. On
load A that excess reaches +140% bound checks at 16 threads and +203% at 32 —
the wall clock REGRESSES past 4 threads (2.95 s → 3.79 s). Load B stays near
+5% and scales to ~7× at 16-32. Same binary, same box: the difference is
purely how fast the incumbent converges.

Attack this — a better warm start before the split, or ordering roots by
likely incumbent quality — **not the thread pool**. One such attack landed
(grant-family seeding), arming the incumbent 31× earlier on the
Nais case. It is the cheapest lever left: the preliminaries cost seconds, the
pass costs minutes.

## A required set is a floor of the bound, not only a count

The 4× Stone Skin damage runs (four of nine slots spent on a set the
objective barely scores, the rest left to "any 4-piece damage set") lived at
depths 5-6: 715M of 728M nodes on the Predator case in 300 s single-threaded,
~99% killed at entry by the damage profiles, 539 leaves, 0.002% covered.
The requirement entered the search only as a FEASIBILITY count, so every
value bound kept assuming each remaining slot takes its best piece — a
Lethal or Savage one — even while four of those slots still owed Stone Skin.
Restricting the Predator pool to its best build's Stone Skin slots
(`pattern_probe`) took the same budget from 0.002% to 14% covered: the
looseness was the owed pieces, not the search order.

The fix folds each required set into the damage/eHP profiles as one more
floor coordinate (`floor_pot`: 1 per piece of that set, running value = the
path's worn count; the joint break credits one more piece while the slot's
tail still holds the set). Exact — oracle-tested by
`exact_damage_with_required_set_seed_sweep`, which fails if the tail credit
is dropped. Measured on the ten captured team members (`team-*-ss4-dmg`,
200M checks, 1 thread, seed stage off): coverage 2-12× higher at the same
check count on nine, unchanged on one, one case now PROVES its optimum
(68.8M checks; base reached 2.2%), two find a better rank 1 inside the
budget. Runs without a required set build the same profiles as before and
did not move (identical counters on `team-predator-noreq-dmg`).

The first cut cost per check: profile point scans rose 2.5-11×, and 85%
of all scans (1.07G of 1.26G on Polara) were points rejected by the
required count alone. Every stored point list is now sorted by that count,
highest first, and the scan stops at the first point that owes too many
pieces (`CurveProfile::req_k`). Same tree to the node — coverage, leaves,
best and direction evals identical on all fourteen `team-*` cases — with
point scans down 2.8-4.5×; against the solver before either change, direction
evals plus point scans per check are now LOWER on every Stone Skin case
(Predator 841M → 410M per 50M checks, for 2.8× the coverage).

## Measuring on a busy machine

Wall clock AND process cpu time measure the neighbours here: the same run,
same counters, same result, read 61.8 s vs 35.7 s cpu back to back while
other builds ran (SMT and cache contention bill the process). Compare WORK
instead — `node scripts/optimizer-ab.mjs <base.exe> <new.exe> <cases>`
runs each case single-threaded on a fixed check budget (`bench_case
checks=N`) with the seed stage off (`RUESTMEISTER_SEED_BUDGET=0`; its budget is
wall-clock and would otherwise make two runs differ), and prints coverage,
leaves, best score and the per-check cost proxies (direction evals,
profile point scans). `scripts/cpu-time.ps1` is there when cpu time is
worth reading on a quiet machine.

No GHOST reads the clock: each runs to its end, so its divisor is the same on
every PC.

## What makes a Prepare ghost slow

Measured one ingredient at a time on goals that did not finish in minutes.
In all of them the best build showed up within seconds; the rest was proof.

- **A live stat gate** ("+6% damage while the enemy has more MAX HP"): HP
  turns harmful, so dominance keeps 298 pieces of a slot instead of 51. Counted
  as always on, the same goals finish in 2-8 s on one core. `team-nais-ss4-dmg`
  went from 0.0007% covered in 20 s to done, and its divisor cut off at 45 s
  had been 1.8% too low.
- **A max ceiling on the scored stat**: the walk hunts for the sum that lands
  exactly on it. Without the ceiling, and clamped to it: at once.
- **A product of two stats** (ATK × SPD): not a sum over the pieces, so the
  damage profiles had to stand down. They now walk an additive cover of it
  (`DamageObjective::product_covers`, `X·Y ≤ ((k·X + Y/k)/2)²`): one goal
  went from 19.2G checks and 124 s to 0.6G and 19 s on 24 cores, others from
  8 s to under 1 s. ONE cover beats three on the hard goals: each is scanned
  at every node. A k fitted to the best build gains little; finer curve buckets
  and larger point sets gain nothing. Tried and dropped: narrow SPD bands
  (each band's own floor is the slow part) and a tangent plane, which finds
  the same build from any start but is no faster to prove.
  What settled it is `crates/optimizer/src/layers.rs`: fill one slot of every
  half-finished build at a time and keep only those no other one beats. The
  hardest goal (no set requirement) fell from 250 s and 12.4G checks to 5 s
  on 24 cores, 9 s on 6, at a peak of 534 MB. Every goal goes
  this way: on 6 of 264 real setups the plain walk did not finish the eHP goal
  in 40 s, the layers took about 1 s. Comparing builds
  across different set pieces too halves the layers but costs more than it
  saves.
- **A rider** (Phantom Touch, `3.5×ATK` outside the hit's factors) stood the
  profiles down too. It adds up piece by piece, so it rides their linear
  share: a quarter of the checks.
- **One core per goal** left the others idle: 85 s became 6.7 s on 24 cores.

`ghost_probe` prints the time of every goal of a frozen case.

## Two walks beside each other

"FINDING is solved" did not hold for floored damage runs with a required set.
On ten captured 4-piece Stone Skin builds, 6 cores and 40 s, the plain walk
ended below the best known build on seven of them, by up to 14%.

A run now walks the space twice at once, half the cores each, over one list
(`optimize_with`): the plain walk seeds, sweeps and reports as ever;
`layers::rounds` beside it opens the most promising half-finished builds of
each slot first and lets the others wait in a pile. It opens nothing twice and
drops nothing, so empty piles prove the whole list, and the first walk to come
to its end ends the run. It starts while the seeding, one core, still runs.

On 264 real setups, stopped after 20 s without a gain: 226 the same best
build, 31 better (by up to 16%), 1 worse; the runs both versions prove took
the same time in all (265 s and 267 s). The one worse is luck of the split:
the plain walk alone finds that build on 6, 7 and 8 cores, not on 4, 5 or 12.

What was measured on the way:

- **The rounds alone are not enough.** In the plain walk's place they lost up
  to 4% on setups where it stumbles on the build within seconds.
- **Slot order decides most** in the rounds. The slots that can add most to the
  hardest floor first: Polara 45 970 → 51 645, Solanar's best after 2 s. The
  widest or the narrowest slot first, or all floors weighed together, each lost
  clearly on some build. The seeding keeps the widest slot first: it lost three
  of its finds in the other order.
- **Open a slot only while little waits behind it.** Opening every slot every
  round grew the middle piles into the millions and starved the last slots.
- **Compare with the strongest few hundred only.** The full comparison grows
  with the square of a set group: one round of Nais took 23 s, then 0.1 s.
- **How the waiting ones are ranked hardly matters**, nor do rounds of changing
  size: the same builds at the same time.
- A fixed beam (the 50 000 best per slot) needs a number that fits no two
  builds: 20 000 missed Solanar's best, 50 000 took Nais 45 s.

The discrepancy waves, once a stage of their own between the seeding and the
sweep, went when the rounds came: on 43 setups that score eHP and damage
together they found a better build on one, which the run finds without them
too, and cost a third of the time. The minis stay: without them six of the 43
ended worse, one by 14%.

To compare two versions of the search, stop both the way a run stops (seconds
without a gain in the sweep, not a fixed time), run them side by side, and
repeat what is not proven: a single run on a busy machine misleads.

## Built, measured, reverted — do not re-open on a hunch

**Rayon.** `run_exhaustive` was reimplemented on
`rayon::ThreadPoolBuilder` + `par_iter().with_min_len(1)` over root indices
(same forks, same shared incumbent, same non-`Send` callback kept on the
reporting thread) and A/B'd against the cursor on two synthetic loads via
`threads_bench`, interleaved, best-of-2/3. It LOST or tied everywhere: load A
(per_slot=600 tight=550) 4 threads 2.95 s cursor vs 4.30 s rayon, 32 threads
3.79 s vs 3.86 s; load B (per_slot=400 tight=600 seed=777) 32 threads
2.16-2.56 s cursor vs 2.46-3.66 s rayon, with rayon far noisier run to run.

A first single-repeat pass made rayon look like a 9.4× win on load B — it was
one lucky run, and repeats erased it. The experiment was reverted; only the
bench was kept. Rayon cannot help because the bottleneck is speculative work
plus memory bandwidth, neither of which is a scheduling problem.

**Sharing the hot tables.** `cover_*`, `dir_cand_*` and the
`cand_suffix*` family moved behind `Arc` so workers share one copy instead of
deep-copying. A/B on the damage-hard cases (harima, sieg — the ones where
`cover_cap` is actually `COVER_PTS`, not the 1 a non-hard run collapses to):
node rate within ±4% either way, peak RSS 64.8 → 64.7 MB. The per-worker share
is far smaller than the estimate that motivated it (the fat allocations are
the one-time prep/pool tables). The `Arc`s were KEPT — strictly less work per
fork, and free — but do not cite them as an optimisation and do not re-derive
the idea expecting a win.

**Hyperthreads: keep Auto = all LOGICAL processors**.
Worth ~+49% node rate on runs that never prove (sieg 971M → 1.44B checked at
16 → 32 threads on a 16-core/32-thread box) and costing ~4% on runs that
complete (titus 2.37 s → 2.47 s). The hard runs are where the time goes, so
logical wins; the picker still offers every count for "I want my machine
back".

## Benchmarking rules

The first fixtures were captured at `STATS` 16 and were padded to 18
(the two set axes, zero): `siphi-spd`, `siphi-spd-prot6` and
`nell-atk-acc` pass their original expectations unchanged. The
synthetic `optimizer --example threads_bench` is the deterministic
alternative — `tight=FLOOR` is the mode that actually loads the exhaustive
pass, since the default single-axis objective prunes so hard the pass is <1%
of the run and every thread count reads as identical.

- **Benchmark on a damage-hard case** (harima/sieg). titus-a1 is not one:
  `cover_cap` collapses to 1 there, so anything touching the cover machinery
  reads as free.
- **Run-to-run variance on capped runs is ±17%** — a single pair of numbers
  proves nothing below that. Measure per-core throughput, never wall clock
  alone.
- **Coverage over-reported on cancelled parallel runs in older builds.**
  Each worker incremented the settled counter after its unit returned, but a
  cancelled walk returns exactly like a finished one, so every in-flight
  worker booked a unit it had abandoned. On a 32-thread cancel that is 32
  units claimed where ONE finished: the Nais case read 9.222% (= 32/347 roots)
  against a true 0.288%. Any older coverage figure from a capped
  parallel run is inflated by up to the thread count; single-threaded numbers
  are unaffected.

### Instrument rules (three generations of instrument lies already paid for)

- Read coverage ONLY from the Exhaustive phase (`damage_bench` / `bench_case`).
- Judge joint-break changes by the sfxbrk counters, never wall clock alone.
- Build the synthetic sweep AND verify the instrument BEFORE optimizing.
- Re-raise grid resolution only with a witness on the fixed instruments (the
  design then: DEFERRED-FINE — coarse for seeds/waves, fine swapped in for the
  exhaustive pass).
- **Never time the search through an unoptimized binary.** The dev app ran the
  optimizer at opt-level 0 (~19× slow), and the prep-derived
  preliminaries budget inflated with it, so every stage stretched alike and
  threading read as doing nothing. `[profile.dev.package.optimizer]` now pins
  opt-level 3.
- On a parallel run compare `bench_case`'s "live" counter against the folded
  total — the progress stream once carried one worker's share (~1/32) and made
  32 cores read slower than one.

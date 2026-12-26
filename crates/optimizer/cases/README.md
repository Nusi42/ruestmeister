# Optimizer benchmark fixtures

Frozen `optimizer::Case` files — a real run's complete solver inputs plus its
verified findings, so performance AND correctness stay reproducible after the
account's gear moves on. Piece data lives once in a shared gear file
(`gear-<shape>-<date>.json`) that every fixture references by piece id;
several gear files can coexist, each fixture names its own. A piece whose
lines differ between captures (glyph floors, level-16 or ascension
theorycraft, an upgrade) is stored as a further VERSION of its id, and a
case names version k as `<id>#k` (version 0 bare) — so one file serves
every capture of an account and stored versions never move.

Capture (straight off the app store, read-only; merges into the gear file):

    cargo run -p optimizer --release --example store_run -- <accountId> <championInstanceId> dump=crates/optimizer/cases/<name>.json [gear=<file>] [AXIS=PRIO ...] [require=none|<setId>x<count>] [damage=a1|<skillId>[:avg]]

`team=<teamId or prefix>` captures the champion as that team runs it: the
plan's own copy of her setup with the team's shared enemy, aura and gear
pool laid on (the place-derived Observatory area is not mirrored). A
member's pool can carry level-16 or ascension theorycraft that the solo
setup does not, so its pieces differ from another member's; those land as
versions in the same gear file.

`damage=` swaps the stored objective for a pure expected-damage run (A1 or a
specific skill, crit-hit reading unless `:avg`) against the default custom
enemy — the compile runs exactly like the app's.

Record today's findings as the expected outcome (per-rank score, pieces,
shown stat sheet):

    cargo run -p optimizer --release --example bench_case -- crates/optimizer/cases/<name>.json record=on

Replay / measure / assert (same ghost-potentials + exact-search pipeline as
the app's Optimize button; exits non-zero on drift):

    cargo run -p optimizer --release --example bench_case -- crates/optimizer/cases/*.json [repeat=N] [cap=SECONDS] [ties=off] [weights=none|AXIS:PRIO,...]

`weights=` re-targets a fixture's pool at a different objective for A/B
pruning experiments — priorities are UI pool shares and the eHP pseudo-stat
is an axis like any other (`weights=EHP:100` = the classic survival
objective; `EHP:50,SPD:100` a mix; a scored eHP parks HP/DEF). Like
`ties=off`, an override skips the recorded assertions.

Prepare-stage regression guard (the hang — floored damage/eHP
ghosts outran any budget and left unit divisors, so a blended run never
produced a single score):

    cargo run -p optimizer --release --example ghost_probe -- crates/optimizer/cases/*.json [cap=SECONDS]

`ghost_probe` runs ONLY the ghost-potentials stage and exits non-zero when a
case that arms ghosts still holds a 1.0 fallback at the cap — the hang
coming back. `sieg-a3-dmg80-ehp20-floors.json` (derived from the sieg case,
no recorded expectations) pins the arming shape: a damage+eHP blend under
binding SPD/CR floors.

Reading the output:

- `best from X s` — when the rank-1 score last improved: finding vs. proving
  time. A long tail after it means the bounds, not the search order, are the
  bottleneck.
- `PASS / FAIL` — the recorded expectation: ghost-run potentials, scores and
  shown stats to 1e-6, pieces exact. Potentials are asserted separately (and
  first), so a ghost-run regression is named as such instead of surfacing as
  mysterious score drift — scores divide by them. `PASS (tie-variant)` means
  a build differing only inside an exact score-and-sheet tie — legal, rank
  order in a perfect tie is not specified. A pruning change that turns a
  PASS into a FAIL is a bug, not a speedup.
- `ties=off` isolates the cost of the case's tie breakers (tie mode weakens
  cuts and widens dominance); assertions are skipped.
- `stats=on` adds the profiling view: the incumbent trajectory (every rank-1
  improvement with elapsed time), warm-start quality (best/floor/cost — the
  heap's floor is what every bound cuts against), and the per-depth cut
  breakdown (which bound kills where; `direvals`/`profpts` are the cost
  proxies). Read it before touching pruning: it names the wall.

No fixture names the account it came from. `store_run` writes every piece
and champion instance id as a small fixture id (same order as the real ones)
and leaves the account id and live tallies out of `meta`; the real → fixture
mapping stays on the capturing machine in `real-ids.local` (git-ignored —
never commit it), which is what lets the next capture there merge into an
existing gear file. A clone without that file still captures safely: its
new ids start above every id in the folder, so a known piece is merely filed
again under a new id. Fixtures captured before this existed were rewritten
by `node scripts/anonymize-optimizer-cases.mjs`, which changes only the id
spans and checks that nothing else moved. Gear files are still NOT embedded
manifests and must never ship in a build artifact.

Damage fixtures carry the FULL set-grant audit: per-tier
ignore-DEF ladders (Gnadenlos 35% at 6 pieces, Slayer 30% AoE-only,
Steinspalter 20%), constant grants applied once (engine dedup),
`sameSkillCount` formulas per completion (Grausam), and damage-multiplier
sets (Wut +10%, Elan up to +48%) — evaluated per skill through the same
amplifier reading the battle estimates use. The richer objective makes the
near-optimal plateau denser, so damage runs cost more than the pre-audit
numbers; tie breakers multiply that (~15× measured — they stay opt-in).

| fixture | config | why it's here |
| --- | --- | --- |
| `nell-atk-acc.json` | balanced ATK 100 + ACC 100, no floors, eHP tie-break, top 10, 9 slots | the two-axis no-floor plateau: >600 s incomplete before the pure-score direction bound, 0.0 s after |
| `siphi-spd.json` | balanced SPD 100 solo, RES+eHP tie-break (stored config minus required sets) | single-axis reference; the whole top-5 ties at score 1.0, so the tie plateau does the work (~0.8 s) |
| `siphi-spd-prot6.json` | balanced SPD 100 solo + required set 47 (Schutz) ×6 | required-set feasibility pruning on a variable set (~2 s) |
| `harima-a2-cr-damage.json` | Harima A2 damage (6.24×DEF, crit hit) + SPD ≥ 265 + C.RATE ≥ 100% floor, cap 100% | the UI prefill shape (min AND soft cap at the crit cap) on a DEF scaler; re-recorded (15G checks, 960 s on 32 threads) |
| `sieg-a3-spd-cr-damage.json` | Siegfrund A3 damage (7.2×ATK, AoE, crit hit) + SPD ≥ 300 AND C.RATE ≥ 100% (cap 100%) | the real double-floor config — hardest known shape, no recorded expectation yet (completion far beyond 1 h single-threaded; see BACKLOG: 3D frontier / rayon) |
| `nais-a-stoneskin4-damage.json` | Nais A2 alt-form damage (crit hit) + SPD ≥ 300 AND C.RATE ≥ 100% (cap 100%) + required set 48 (Stone Skin) ×4, 4831 pool | a real setup, and the witness for grant-family seeding. The double floor of `sieg-a3` WITH a 4-piece requirement on a variable set, so four of nine slots are spent before a grant set can be worn — which is what the family ranking has to account for. A/B over the seeding split: 61223 → 63336 at every cap from 30 s to 120 s, incumbent armed at 4.2 s instead of ~130 s; both arms converge to 71115 by 420 s, so the gain is entirely in the range a user actually waits. Coverage stays brutal either way (0.012% at 90 s, 0.074% at 420 s) — the number Results now states |
| `nais-b-noreq-damage.json` | the same run with the required set dropped | what the 4× Stone Skin requirement COSTS on a damage objective: 93625 vs 61223 at the same 120 s budget. Stone Skin is a variable set granting HP/RES/DEF only, so it spends 4 of 9 slots on stats the objective does not score |
| `team-*-ss4-dmg.json` (10) | team members set to damage + required Stone Skin ×4, the rest free (all in `gear-team-20261101.json`) | the "any 4-piece damage set beside 4 Stone Skin" shape; A/B with `scripts/optimizer-ab.mjs`. `team-torrux-ss4-dmg` completes (68.8M checks single-threaded) and carries recorded expectations; the rest never complete and are coverage benchmarks |
| `team-predator-noreq-dmg.json` | `team-predator-ss4-dmg` with the required set dropped | the control: a required-set change must leave it untouched |
| `team-predator-ss4-lethal4-dmg.json` | damage + SPD, Stone Skin ×4 AND Lethal ×4 required | both sets pinned — what remains is one free slot |
| `team-joan-bolster-ehp.json`, `team-krixia-ss4-spd.json` | eHP / SPD runs with required sets (both complete) | required sets on non-damage objectives |
| `torrux-ss4-small.json` | every 5th pool entry of `team-torrux-ss4-dmg`: damage + Stone Skin ×4, five slots free | replayed by `cargo test` (`tests/real_cases.rs`, ~1 s) — the real-gear guard for the required-set profile floor; a wrong point order there loses its rank 3 |

# Turn meter + battle skill list — engine mechanics (live capture)

Measured with `scripts/tm-trace.mjs` (read-only, 250ms sampling)
during a VoidTower manual fight. Experiment: Cardinal's revive-with-max-TM
skill + comparison against the in-game yellow TM bars.

## The still-frame

The engine froze awaiting manual skill input (0 ticks across 60s+240s traces),
leaving a precise still-frame right after Cardinal's revive turn:

| unit | SPD | TM (exact) | interpretation |
|---|---|---|---|
| team0/slot0 | 100 | 307.0000 | revived at 300 + 100×0.07 |
| team0/slot1 | 100 | 307.0000 | revived at 300 + 100×0.07 |
| team0/slot3 | 95 | 306.6500 | revived at 300 + 95×0.07 |
| team0/slot2 (Cardinal, spd 154) | 154 | 10.7772 | reset to 0 at turn END, then 154×0.07 |
| team0/slot4 | 102 | 0.0000 | anomaly — alive (hp 940) yet did not tick; open |

Three independent units fit the same tick window t = **0.07000** to four
decimals — fill is exactly ∝ SPD.

## Conclusions

1. **Engine TM units are display-percent, 1:1.** The in-game yellow bar fills
   at 100 and caps visually there while the value overfills past it (confirmed
   against the live screenshot: an enemy at engine 104.3 shows a full bar).
   `turnMeterMax = 100` = full bar = act threshold.
2. **"Max turn meter" for skill fills = 300 (300%).** The revive wrote exactly
   300.000 — the overfill cap for fills (`turnMeterOverfillCap`). Ticks then
   carried the revived units to 307, so whether the cap binds ticking is open.
3. **Ticks continue during turn-resolution windows** — all living units gain
   SPD×t, including units already ≥100 (and even ≥300).
4. **The engine freezes while awaiting manual input** — no ticks at a manual
   decision point (auto battles flow continuously).
5. **The actor resets to 0 at the END of its turn** (Cardinal at 0 + one
   post-turn tick window).
6. **Next actor = highest TM ≥ 100, ties by team order** (revived units tied
   at 307.0000; the earlier slot got the turn).

## Battle skill list — kit vs granted (same probe)

Raw skill entries (`Skills/#i`) mix the champion's kit with granted entries:

- Cardinal (hero type **2006**): kit **20001 / 20002 / 20004** (its 3 actives),
  then **500212, 500312, 500222, …** (masteries — 500xxx range, e.g. Tough
  Skin) and **600110** (relic/arena-side grant).
- Hero type **800** → kit **8001 / 8002 / 8003**.

Rule (SSOT `battle.skillKit`): kit ⇔
`floor(skillId / 100) == floor(heroTypeId / 10)`; masteries occupy
[500000, 599999]. The `<Priority>/<IsStarter>/<Disabled>` backing fields read
as 0 with garbage in `Disabled` (wrong hint decode) — the id rule is the
reliable discriminator.

## Consumers

- `shared/game-surface.json` → `battle.combat` (turnMeterMax 100, overfill cap
  300), `battle.skillKit`.
- `src/stats.ts` → `turnOrder()` simulation, `tmPercent()`, `isKitSkill()`,
  `isMasterySkill()`.

## Second capture — full fight under auto-flow (409s, 200ms)

A complete fight traced end-to-end (1344 samples, 126 turns) refined the model:

1. **Fill is windowed, not smooth**: between turns ALL living units jump
   simultaneously by `SPD × Δt_window`. Same-window jumps across units are in
   exact speed ratio (97:98 units always 6.93:7.00, 13.86:14.00, …); window
   sizes repeat on a quantized grid (0.05, 1/14, 0.1, 1/7, 3/14, 0.25, 2/7…)
   — consistent with the engine's tick-based timing (`AllTicks`).
2. **The race runs on EFFECTIVE speed**: one unit's per-window quantum shifted
   through four distinct values during the fight (11.08 → 12.74 → 14.40 →
   16.56) in ratios matching speed buffs/debuffs — so aura/buffs change fill
   rate live. (The UI simulation uses the live `Speed` stat: correct.)
3. **Sub-100 "acts" are sampling aliasing**: of 126 resets, the crossing tick
   + act + reset often fell inside one 200ms gap, so the last-seen TM sat
   below 100. Glimpsed values ≥100 (105.8, 104.6, 101.3) and an act from
   317.0 (overfilled revived unit) bracket the threshold at 100.
4. **Revive TM is per-effect, not universal**: two units revived at
   306.23 = exactly 300 + one tick window, but a third revived with **TM 0**
   (a different revive source — passive/blessing — grants no TM).

## Third capture — speed-aura fight (300s, 200ms, speeds probed at start)

Same experiment with a speed-aura lead; per-unit speeds known from the
fight-start probe. This closes the model:

1. **Shared window Δt is exact**: in every turn-transition window, all nine
   units' jump/SPD ratios agree to 4 decimals (0.1400 / 0.2800 / 0.0700 …).
   Windows sit on a 0.07-quantized grid.
2. **Effective speed is what races** — three independent proofs: Cardinal ran
   at its aura-boosted 186 (154 in the aura-less fight, ratio 1.208 ≈ 21%
   aura); a slowed enemy filled at exactly 0.7× the shared window (30% SPD
   debuff); two buffed units later filled at exactly 1.3× (30% SPD buff).
3. **Revive re-confirmed, twice-over**: skill revive wrote exactly 300 (+ one
   tick by sample time → 307.37); the passive-revive path granted **TM 0**
   again. Per-effect, not universal.
4. **300 caps the fill, not the meter**: a revived unit ticked from 307.4 to
   **327.0** and acted directly from there — overfill acts work, ticking
   continues above 300.
5. **Event-driven TM grants are real**: one unit gained +40 TM (= 2 × 20%)
   in the window where two allies died — a when-ally-dies passive; exactly
   the category that makes the rail a per-snapshot estimate by design.
6. Dead units do not tick (0-TM revive stayed 0 until normal windows resumed).

Every finding matches the shipped `turnOrder()` simulation (fill ∝ live
`Speed`, act ≥100, highest-first, reset at turn end) — no code change needed.

## Open

- slot4 anomaly from capture 1: alive at TM exactly 0.0000 without ticking —
  possibly a non-ticking summon/guardian unit (BattleTeam has `TeamGuardian`);
  recheck if it reappears.
- The exact tick-grid constant (windows = k × 0.07 engine units) — cosmetic;
  the continuous approximation is exact enough for the rail.
- Whether a direct TM-fill skill (not SPD buff) respects the 300 cap on
  living units — the staged boost turned out to be a SPD buff, so untested.

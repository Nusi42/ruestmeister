# Anomalous accessories

Observations behind the anomalous-accessory support (added by a game update).
The vocabulary the code uses lives in the SSOT
(`shared/game-surface.json` → `artifacts.anomalousStatKinds`); this file keeps
the evidence and the open unknowns. SellfileCreator's deeper ledger —
per-value tables, sellfile wire format, judgment log — is
`SellfileCreator/docs/technical/anomalous-accessories.md`; don't restate it
here.

## What they are

Accessories (Ring/Amulet/Banner, slots 7–9) whose substats include one or
more of eight new stat kinds. **There is no piece-level flag** — the substat
lines alone make a piece anomalous, and classic lines coexist on the same
piece. They can never be a primary stat.

All eight are percent-shaped and **all eight are bonuses**: the *dealt*
family increases damage dealt in that content, the *taken* family decreases
damage taken there (a defensive bonus, NOT a penalty). The game stores the
taken family as **negative** fractions; every decoder folds to magnitude —
direction lives in the stat identity.

## Id mapping (captured live)

`/probe-type?name=SharedModel.Meta.Artifacts.ArtifactStatKindId` on the live
enum — no anomalous item needed. Game members 13..20 map uniformly onto the
RSL-Helper/SFC id space at **ours = game − 2** (game 11/12 are
CriticalDamage/CriticalHeal):

| ours | key             | game member          | game id |
|-----:|-----------------|----------------------|--------:|
| 11   | pveDmgPlus      | DealtDamagePve       | 13 |
| 12   | pvpDmgPlus      | DealtDamagePvp       | 14 |
| 13   | bossDmgPlus     | DealtDamageBoss      | 15 |
| 14   | dungeonDmgPlus  | DealtDamageDungeons  | 16 |
| 15   | pveDmgMinus     | TakenDamagePve       | 17 |
| 16   | pvpDmgMinus     | TakenDamagePvp       | 18 |
| 17   | bossDmgMinus    | TakenDamageBoss      | 19 |
| 18   | dungeonDmgMinus | TakenDamageDungeons  | 20 |

**Two enums, one trap (measured live on 17 anomalous pieces).**
The table above is `ArtifactStatKindId` — what `ArtifactExtensions.ToStatKindId(bonus)`
answers for a *classic* bonus. For an anomalous bonus it answers **0**, so
the reader must fall back to the bonus's own `KindId` (the battle
`StatKindId` enum), and there the anomalous members are numbered **11..18 =
our ids exactly** (not game − 2): every 11..14 value on the account was
positive (dealt), every 15..18 negative (taken). Both vocabularies now live
in the SSOT — `artifacts.artifactStatKinds` (ArtifactStatKindId → our stat +
flat) and `anomalousStatKinds[].statKindId` — and the plugin builds its
tables from them; before that it hardcoded the first and had no second, so
every anomalous block came out as stat id 0 and the vault showed none.

The solver carries them as axes 8..15 (`axis = id − 3`,
`optimizer::ANOM`); champion BattleStats sheets never carry them (their
sheet axes honestly read 0 — worn pieces are the only source of totals).

## Observed values (example DB)

The example RSL Helper DB holds four anomalous
accessories (converted bridge-shape copy, with made-up ids:
`anomalous-artifacts.sample.json`, regenerate with
`node scripts/import-rslhelper-gear.mjs <db> --anomalous-only --out …`).
Every anomalous line on them is ±1.25% (Q32.32 raw ±53687091) at zero rolls,
rank 5, epic/legendary — SFC's 1.25-per-roll grid at rank 5. Sets seen:
48, 58, and 1000 (a post-update set id our `artifact-sets.json` corpus does
not know yet — see BACKLOG).

## How they enter a score

Derived from the modifier chain in `damage-formula.md` ("The full
modifier chain"), not from a live probe. A hit is one long product in which
DEF mitigation is a single factor; a damage-taken modifier is a separate
factor beside it — the chain lists Weaken as a straight `× (1+x)` next to
`× DEF mitigation`, and the optimizer already models that sibling channel
(`StatusChannel::DamageTakenMult`) as scaling the whole compiled form. The
two families therefore land as multiplicative layers, not as stat points:

```text
damage dealt  ×= 1 + Σ dealt          # Damage objective (anom_factor)
damage taken  ×= 1 − Σ taken          # eHP = HP / ((1 − mit(DEF)) × (1 − Σ taken))
```

Consequences the code has to respect:

- The taken form is **convex with a pole at Σ = 1** — every consumer clamps
  the denominator. The dealt form is affine and needs no clamp.
- Same-kind bonuses stack additively inside each sum; at 1.25%-grid
  magnitudes the additive-vs-multiplicative gap is noise.
- **Which** axes fold is content-matched, never a hand-copied id list: the
  Scenario enemy kind contributes its contents (boss → pve+boss, wave → pve,
  pvp → pvp), the dungeon flag adds `dungeon`, and each family then selects
  by `direction`.

Worth confirming against one real hit when a fight allows: whether the taken
layer is truly separate from mitigation (assumed here) rather than folded
into the DEF curve, and whether the two families compose additively with
each other as assumed.

## Open unknowns

- Base/per-roll values at ranks other than 5; glyphability (no glyph seen).
- Whether setless anomalous accessories exist.
- Whether the new stats ever surface in any oracle sheet (assumed not; the
  parity check deliberately compares only the classic 8 axes).

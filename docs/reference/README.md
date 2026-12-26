# Reference — Rüstmeister game-mechanics notes

Our own reverse-engineering notes on *how the game works* and *how to reach
things in it* — the durable knowledge behind Rüstmeister's battle players, gear
optimizer, and static-data extraction. These are mechanics and navigation
recipes, not application code.

> Version note: verify version-bound specifics (IL2CPP offsets, some paths)
> against the live game via the bridge's `/inspect` before relying on an
> exact offset or path. Method/command names and game mechanics are far more
> stable than offsets.

## Contents

- **`game-ids.md`** — ID reference tables (slots/stats/effects/masteries/
  regions, all re-verifiable via our own endpoints), the Fixed-point decode,
  vault-verifiable gameplay gotchas, and the static-first-then-decompile
  reverse-engineering procedure.
- **`game-surface.md`** — IL2CPP navigation recipes for the game surface:
  per-feature navigation targets, MVVM context-call paths + methods, and game
  command type names (FQNs), discoverable/verifiable through our own bridge
  primitives. Recipes, not implementation status — what the bridge actually
  serves is `gamebridge/src/GameBridgePlugin.cs`.
- **`data/`** — our own live captures (see `data/README.md`): battle engine +
  BattleHUD dumps, asset/icon serving, combat rules, turn meter, the damage
  formula, and the generated skill/hero corpora.

Everything here must be backed by our own implementation, captures, or
tooling — knowledge we cannot re-derive ourselves does not belong in this
repo.

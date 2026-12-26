// App-wide capability registry — every feature that is designed but not yet
// working sits here with a state and user-language tooltip. UI renders such
// controls in their final place, disabled, with a gate chip (src/gated.tsx);
// shipping the feature (or landing a game capture) flips ONE entry and the
// control wakes up in place — the layout never changes.
//
// States: "planned" = designed, buildable, not built · "data" = blocked on a
// game capture/read we don't have yet · "live" = no gate (render normally).
// Copy rule: plain language a player understands — what it needs, never
// backlog ids or reverse-engineering trivia.
//
// This registry is MODULE state and cannot call `t` itself, so `tip` holds a
// catalog KEY: whoever renders the chip translates it (the `NAV` table in
// App.tsx is the same pattern). The prose itself lives in
// `src/i18n/catalogs/en-US.ts` under `capability.*`.

import type { I18nKey } from "./i18n";

export type CapabilityState = "live" | "planned" | "data";

export type Capability = {
  state: CapabilityState;
  /** Catalog key for the tooltip shown on the gate chip — translate at the
   *  point of render, never here. */
  tip: I18nKey;
};

const CAPABILITIES = {
  // ----- optimizer -----
  "optimizer.stat.damage": {
    state: "live",
    tip: "capability.optimizerStatDamage",
  },
  "optimizer.masteries": {
    state: "live",
    tip: "capability.optimizerMasteries",
  },
  "optimizer.aura": {
    state: "live",
    tip: "capability.optimizerAura",
  },
  "optimizer.battle.rotation": {
    state: "planned",
    tip: "capability.optimizerBattleRotation",
  },
  "optimizer.glyphs.theorycraft": {
    state: "live",
    tip: "capability.optimizerGlyphsTheorycraft",
  },
  "optimizer.pool.transforms": {
    state: "live",
    tip: "capability.optimizerPoolTransforms",
  },
  "optimizer.theorycraft.blessing": {
    state: "live",
    tip: "capability.optimizerTheorycraftBlessing",
  },
  "optimizer.theorycraft.relic": {
    state: "live",
    tip: "capability.optimizerTheorycraftRelic",
  },
  "optimizer.theorycraft.compare": {
    state: "planned",
    tip: "capability.optimizerTheorycraftCompare",
  },
  "optimizer.scope.team": {
    state: "live",
    tip: "capability.optimizerScopeTeam",
  },
  "optimizer.apply.loadout": {
    state: "live",
    tip: "capability.optimizerApplyLoadout",
  },
  "optimizer.apply.tryFitting": {
    state: "live",
    tip: "capability.optimizerApplyTryFitting",
  },
  "gear.sell.stage": {
    state: "live",
    tip: "capability.gearSellStage",
  },
  "gear.sell.mirror": {
    state: "live",
    tip: "capability.gearSellMirror",
  },
  "gear.upgrade.run": {
    state: "live",
    tip: "capability.gearUpgradeRun",
  },
  "teams.apply": {
    state: "live",
    tip: "capability.teamsApply",
  },
  "roster.equipSpares": {
    state: "live",
    tip: "capability.rosterEquipSpares",
  },
  "stagePicker.readStages": {
    state: "planned",
    tip: "capability.stagePickerReadStages",
  },
  "optimizer.slots.ascension": {
    state: "live",
    tip: "capability.optimizerSlotsAscension",
  },
  // ----- rest of the app (extend freely — one entry per known gap) -----
} as const satisfies Record<string, Capability>;

export type CapabilityId = keyof typeof CAPABILITIES;

export function capability(id: CapabilityId): Capability {
  return CAPABILITIES[id];
}

export function isLive(id: CapabilityId): boolean {
  return capability(id).state === "live";
}

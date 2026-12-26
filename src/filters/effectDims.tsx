// The champion effect filter: what her skills DO, the
// way the game's own champion filter asks it — Buffs and Debuffs as the
// effect catalogue every other "which effect?" uses (`EffectGrid`), and the
// Other Effects split Positive / Negative.
//
// A champion matches when her skills do EVERY picked effect (actives and
// passives, both forms of a Mythical) — picks narrow, like the game's.

import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useState } from "react";
import { PickChip, PickRow } from "../components";
import { EffectGrid } from "../effectGrid";
import gameSurface from "../gameSurface";
import type { I18nKey, TranslateFn } from "../i18n";
import { useT } from "../i18n";
import { GameIcon } from "../icons";
import { effectCategory, effectIconId, effectLabel, STATUS_FAMILIES } from "../plans";
import { CONTROLS } from "../theme";
import { SetToggles, type CountNoun } from "./controls";
import type { FilterDim } from "./core";

/** What one champion's skills do, in the filter's own terms. */
export type ChampEffects = { families: ReadonlySet<string>; others: ReadonlySet<string> };

/** The context the two dimensions need: whether every row's effects have
 *  been read (they hide until then, like the aura filter). */
export type EffectsCtx = { t: TranslateFn; effectsRead: boolean };

/** Status type id → its family (`plans.ts` FAMILIES). */
const FAMILY_OF_TYPE = new Map<number, string>(
  STATUS_FAMILIES.flatMap((f) => f.ids.map((id) => [id, f.family] as const)),
);

/** The backend's answer as the filter reads it. */
export function champEffectsOf(
  statuses: readonly number[],
  others: readonly string[],
): ChampEffects {
  const families = new Set<string>();
  for (const id of statuses) {
    const f = FAMILY_OF_TYPE.get(id);
    if (f) families.add(f);
  }
  return { families, others: new Set(others) };
}

// ---- Buffs and debuffs ------------------------------------------------------

const ON = "on";

function StatusEffectsControl({
  value,
  onChange,
}: {
  value: Set<string>;
  onChange: (next: Set<string>) => void;
}) {
  const t = useT();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const toggle = (family: string, on: boolean) => {
    const next = new Set(value);
    if (on) next.add(family);
    else next.delete(family);
    onChange(next);
  };
  const icon = (family: string, size: number) => (
    <GameIcon
      kind="effect"
      id={effectIconId(family)}
      size={size}
      fallback={effectLabel(family).slice(0, 1)}
    />
  );
  return (
    <PickRow
      label={t("filter.champ.effects")}
      tip={t("filter.champ.effectsTip")}
      empty={t("filter.champ.effectsEmpty")}
      onAdd={setAnchor}
      onClear={() => onChange(new Set())}
      chips={[...value].map((family) => {
        const cat = effectCategory(family);
        return (
          <PickChip
            key={family}
            label={effectLabel(family)}
            accent={cat === "buff" ? "success" : cat === "debuff" ? "error" : undefined}
            icon={icon(family, CONTROLS.statusIcon.chip)}
            removeLabel={effectLabel(family)}
            onRemove={() => toggle(family, false)}
          />
        );
      })}
    >
      <EffectGrid
        anchor={anchor}
        onClose={() => setAnchor(null)}
        entries={STATUS_FAMILIES.map((f) => ({
          key: f.family,
          name: f.label,
          kind: f.category ?? "neutral",
          icon: icon(f.family, CONTROLS.statusIcon.row),
          search: f.family,
          options: [{ value: ON, aria: f.label }],
        }))}
        picked={(key) => (value.has(key) ? ON : null)}
        onPick={(key, v) => toggle(key, v != null)}
      />
    </PickRow>
  );
}

export function champStatusEffectsDim<Row, Ctx extends EffectsCtx>(
  of: (row: Row) => ChampEffects | undefined,
): FilterDim<Row, Set<string>, Ctx> {
  return {
    id: "effects",
    section: "effects",
    defaultValue: new Set(),
    hidden: (ctx) => !ctx.effectsRead,
    predicate: (v) => {
      if (v.size === 0) return null;
      return (row) => {
        const e = of(row);
        return e != null && [...v].every((f) => e.families.has(f));
      };
    },
    chip: (v, ctx) =>
      ctx.t("filter.champ.effectsChip", { effects: [...v].map((f) => effectLabel(f)).join(" · ") }),
    Control: ({ value, onChange }) => <StatusEffectsControl value={value} onChange={onChange} />,
  };
}

// ---- Other effects ----------------------------------------------------------

type Side = "positive" | "negative";
const CE = gameSurface.battle.formula.champEffects;
/** Every Other Effects key with its side, in the game's list order. */
const OTHERS: { key: string; side: Side }[] = [
  ...Object.entries(CE.tick.groups).map(([key, g]) => ({ key, side: g.side as Side })),
  ...Object.entries(CE.others).map(([key, o]) => ({ key, side: o.side as Side })),
];

/** Our words for each key (the catalog), named once. */
const OTHER_LABEL: Record<string, I18nKey> = {
  activateHeal: "champEffect.activateHeal",
  activateBurn: "champEffect.activateBurn",
  activatePoison: "champEffect.activatePoison",
  allyAttack: "champEffect.allyAttack",
  decreaseDebuffDuration: "champEffect.decreaseDebuffDuration",
  decreaseCooldown: "champEffect.decreaseCooldown",
  fillTurnMeter: "champEffect.fillTurnMeter",
  extraTurn: "champEffect.extraTurn",
  heal: "champEffect.heal",
  increaseBuffDuration: "champEffect.increaseBuffDuration",
  allyProtection: "champEffect.allyProtection",
  passiveCounterattack: "champEffect.passiveCounterattack",
  removeDebuffs: "champEffect.removeDebuffs",
  revive: "champEffect.revive",
  debuffSpread: "champEffect.debuffSpread",
  decreaseBombTimer: "champEffect.decreaseBombTimer",
  decreaseBuffDuration: "champEffect.decreaseBuffDuration",
  decreaseTurnMeter: "champEffect.decreaseTurnMeter",
  destroyMaxHp: "champEffect.destroyMaxHp",
  equalizeTurnMeter: "champEffect.equalizeTurnMeter",
  increaseDebuffDuration: "champEffect.increaseDebuffDuration",
  increaseCooldown: "champEffect.increaseCooldown",
  removeBuffs: "champEffect.removeBuffs",
  stealBuffs: "champEffect.stealBuffs",
  transferDebuffs: "champEffect.transferDebuffs",
  buffSpread: "champEffect.buffSpread",
  equalizeHp: "champEffect.equalizeHp",
  summon: "champEffect.summon",
  debuffImmunity: "champEffect.debuffImmunity",
  exchangeHp: "champEffect.exchangeHp",
  ignoreDef: "champEffect.ignoreDef",
  ignoreShields: "champEffect.ignoreShields",
  sureCrit: "champEffect.sureCrit",
};

const label = (t: TranslateFn, key: string) => (OTHER_LABEL[key] ? t(OTHER_LABEL[key]) : key);
const sorted = (t: TranslateFn, side: Side) =>
  OTHERS.filter((o) => o.side === side)
    .map((o) => ({ value: o.key, label: label(t, o.key) }))
    .sort((a, b) => a.label.localeCompare(b.label));

export function champOtherEffectsDim<Row, Ctx extends EffectsCtx>(
  of: (row: Row) => ChampEffects | undefined,
  noun: CountNoun,
): FilterDim<Row, Set<string>, Ctx> {
  return {
    id: "otherEffects",
    section: "effects",
    label: "filter.champ.otherEffects",
    defaultValue: new Set(),
    hidden: (ctx) => !ctx.effectsRead,
    optionKey: (row) => [...(of(row)?.others ?? [])],
    predicate: (v) => {
      if (v.size === 0) return null;
      return (row) => {
        const e = of(row);
        return e != null && [...v].every((k) => e.others.has(k));
      };
    },
    chip: (v, ctx) =>
      ctx.t("filter.champ.effectsChip", {
        effects: [...v].map((k) => label(ctx.t, k)).join(" · "),
      }),
    Control: ({ value, onChange, ctx, counts }) => (
      <Stack spacing={CONTROLS.gap.wrap}>
        {(["positive", "negative"] as const).map((side) => (
          <Stack key={side} spacing={CONTROLS.gap.wrap}>
            <Typography variant="caps">
              {ctx.t(side === "positive" ? "filter.champ.positive" : "filter.champ.negative")}
            </Typography>
            <SetToggles
              options={sorted(ctx.t, side)}
              value={value}
              onChange={onChange}
              counts={counts}
              noun={noun}
            />
          </Stack>
        ))}
      </Stack>
    ),
  };
}

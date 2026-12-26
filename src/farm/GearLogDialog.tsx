/**
 * The gear one farm run brought in: the Gear page's own grid and filters over
 * the run's log (`gearLog.ts`), plus Kept and Sold. The grid draws only what
 * is on screen, so a run of thousands opens like one of ten.
 */
import { useMemo, useState } from "react";
import Stack from "@mui/material/Stack";
import { DEFAULT_GEAR_FAMILY_EXCLUSIVE, SELL_FAMILIES, type HeroRow } from "../api";
import {
  AppDialog,
  collectionSummary,
  CollectionHeader,
  FILL_HEIGHT,
  FilterBar,
} from "../components";
import { SetToggles } from "../filters/controls";
import {
  useFilterSet,
  type FilterDim,
  type FilterSection,
  type OptionCounts,
} from "../filters/core";
import {
  GEAR_DIMS,
  GEAR_SECTIONS,
  gearFamily,
  GearFamilyToggles,
  pieceSourceIndex,
  setsOn,
  type GearFilterCtx,
} from "../filters/gearDims";
import { useT, type TranslateFn } from "../i18n";
import { GearAccordionGrid, type GearCell, type GearGridView } from "../optimizer/gearGrid";
import {
  usedTags as usedTagsOf,
  type AccountData,
  type Tags,
  type UiPiece,
} from "../optimizer/model";
import { useApp } from "../state";
import { CONTROLS } from "../theme";
import type { GearRunLog } from "./gearLog";

type Fate = "kept" | "sold";
const FATES: readonly Fate[] = ["kept", "sold"];
const FATE_LABEL = { kept: "farm.gearKept", sold: "farm.gearSold" } as const;

type LogCtx = GearFilterCtx & { fateOf: (p: UiPiece) => Fate };

function FateToggles(props: {
  t: TranslateFn;
  value: Set<Fate>;
  onChange: (next: Set<Fate>) => void;
  counts?: OptionCounts;
}) {
  return (
    <SetToggles
      options={FATES.map((f) => ({ value: f, label: props.t(FATE_LABEL[f]) }))}
      value={props.value}
      onChange={props.onChange}
      all={FATES}
      counts={props.counts}
      noun="noun.pieces"
    />
  );
}

const gearFate: FilterDim<UiPiece, Set<Fate>, LogCtx> = {
  id: "farmFate",
  section: "fate",
  defaultValue: new Set(),
  optionKey: (p, ctx) => ctx.fateOf(p),
  predicate: (v, ctx) => (v.size === 0 ? null : (p) => v.has(ctx.fateOf(p))),
  chip: (v, ctx) =>
    FATES.filter((f) => v.has(f))
      .map((f) => ctx.t(FATE_LABEL[f]))
      .join(", "),
  Control: ({ value, onChange, counts, ctx }) => (
    <FateToggles t={ctx.t} value={value} onChange={onChange} counts={counts} />
  ),
};

const SECTIONS: FilterSection<LogCtx>[] = [
  { id: "fate", label: "farm.gearFate" },
  ...GEAR_SECTIONS,
];
/** A run's drops are seen whole: accessories beside the artifacts, where
 *  the Gear page opens on artifacts alone. */
const logFamily: typeof gearFamily = { ...gearFamily, defaultValue: new Set(SELL_FAMILIES) };
const DIMS = [gearFate, logFamily, ...GEAR_DIMS.filter((d) => d !== gearFamily)] as const;

export function GearLogDialog(props: {
  log: GearRunLog;
  /** The run's place and time, under the title. */
  lead: string;
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
  saveTags: (tags: Tags) => void;
  onClose: () => void;
}) {
  const t = useT();
  const { data, log } = props;
  const familyExclusive = useApp().config?.gear.family_exclusive ?? DEFAULT_GEAR_FAMILY_EXCLUSIVE;
  const [view, setView] = useState<GearGridView | null>(null);
  const byId = useMemo(() => new Map(log.items.map((i) => [i.piece.id, i])), [log]);
  const pieces = useMemo(() => log.items.map((i) => i.piece), [log]);
  const ctx = useMemo<LogCtx>(
    () => ({
      t,
      setsPresent: setsOn(pieces),
      sourceOf: pieceSourceIndex(data.champions),
      familyExclusive,
      hasInboxGear: false,
      tags: data.tags,
      usedTags: usedTagsOf(
        data.tags,
        "gear",
        pieces.map((p) => p.id),
      ),
      fateOf: (p) => (byId.get(p.id)?.sold ? "sold" : "kept"),
    }),
    [t, pieces, data.champions, data.tags, familyExclusive, byId],
  );
  const filter = useFilterSet<UiPiece, LogCtx>(`farmGear:${log.run}`, DIMS, SECTIONS, ctx, pieces);
  const { predicate } = filter;
  // The wash and the rule under the card are the Gear page's: here they say
  // what happened to the piece.
  const cells = useMemo<GearCell[]>(
    () =>
      pieces.filter(predicate).map((piece) => {
        const at = byId.get(piece.id)!;
        return {
          piece,
          sfcVerdict: {
            id: piece.id,
            keep: !at.sold,
            matched: true,
            ...(at.rule && { rule: at.rule }),
          },
          sfcNamesRule: at.rule != null,
        };
      }),
    [pieces, predicate, byId],
  );
  return (
    <AppDialog
      open
      onClose={props.onClose}
      size="wide"
      tall
      title={t("farm.gearLogTitle")}
      lead={props.lead}
      cancel={{ label: t("common.close") }}
      bodySx={{ display: "flex", flexDirection: "column" }}
    >
      <Stack spacing={CONTROLS.gap.toolbar} sx={FILL_HEIGHT} data-testid="farm-gear-log">
        <CollectionHeader
          filter={
            <FilterBar
              chips={filter.chips}
              summary={collectionSummary({
                shown: cells.length,
                total: pieces.length,
                noun: "noun.pieces",
                groups: view?.groups,
                t,
              })}
              onClearAll={filter.clearAll}
              quick={
                <>
                  <GearFamilyToggles
                    value={filter.get(logFamily)}
                    onChange={(v) => filter.set(logFamily, v)}
                    exclusive={familyExclusive}
                  />
                  <FateToggles
                    t={t}
                    value={filter.get(gearFate)}
                    onChange={(v) => filter.set(gearFate, v)}
                  />
                </>
              }
            >
              {filter.renderPanel()}
            </FilterBar>
          }
        />
        <GearAccordionGrid
          cells={cells}
          data={data}
          heroOf={props.heroOf}
          onSaveTags={props.saveTags}
          fill
          viewKey={filter.key}
          onView={setView}
        />
      </Stack>
    </AppDialog>
  );
}

// THE SUMMONS PAGE: one altar per shard kind with its Mercy counts, what
// they mean for the next summons, and the champions the app saw come out.
// The counting is the backend's (`summons.rs` watches the account summon);
// the odds are the game's own rules (`summons/odds.ts`). Counts made while
// the app was closed are set by hand: a count is its own field (click it).

import { usePinnedEdge, useWindowShape } from "../responsive";
import { rarityName } from "../relics";
import { fixed } from "../i18n/locale";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Snackbar from "@mui/material/Snackbar";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { Theme } from "@mui/material/styles";
import HourglassTopRounded from "@mui/icons-material/HourglassTopRounded";
import RemoveRounded from "@mui/icons-material/RemoveRounded";
import TrendingUpRounded from "@mui/icons-material/TrendingUpRounded";
import {
  api,
  SUMMONS_CHANGED_EVENT,
  uiMsgFromError,
  type DropRule,
  type GameEvent,
  type HeroRow,
  type Summon,
  type SummonsDoc,
} from "../api";
import { useApp } from "../state";
import {
  Card,
  CountCorner,
  FILL_HEIGHT,
  PAGE_END,
  Explainer,
  IconLabel,
  intOrNull,
  NumberField,
  StatusBadge,
  BADGE_FRAME,
  useTickingNowMs,
  whenLabel,
  markName,
  nameMarks,
} from "../components";
import { useT, type I18nKey, type TranslateFn } from "../i18n";
import { manualMark } from "../pageManual";
import {
  CONTROLS,
  GOLD_LIT,
  rarityInk,
  RARITY_COLORS,
  SHARD_COLORS,
  TABULAR,
  TRACKS_FIT,
} from "../theme";
import { RESOURCE_ICONS, SHARDS } from "../resourceIcons";
import gameSurface from "../gameSurface";
import { useKeyedResult } from "../uiSession";
import { useAccount } from "../optimizer/useAccount";
import { summonsHeld, useAccountBoard, type Held } from "../accountBoard";
import { OWN_FACE } from "../faceCard";
import { FaceStrip, FitFaceStrip, type ArtFace } from "../rosterPicker";
import { FitAltar, SeenTotal, SummonSky, type MercyRing } from "../summons/summonArt";
import {
  chanceAt,
  countOf,
  countedNow,
  eventNow,
  hasMercy,
  haulOf,
  mercyMarkOf,
  SPREAD_OF_10,
  NEXT_MANY,
  progressOf,
  RECENT_SUMMONS,
  summonEvents,
  summonsToCertain,
  summonsToMercy,
} from "../summons/odds";
import { MilestoneRewards } from "../farm/milestoneRewards";
import { grouped } from "../arenaStats";

/** A figure cell of the table: digits of one width, at the end. Every text
 *  cell IS its Typography, never wrapped in a box, so all of a row's text
 *  sits on one baseline. */
const FIGURE = { ...TABULAR, textAlign: "end" } as const;
/** An icon cell of the table, at the end. */
const ICON_CELL = { display: "flex", justifyContent: "flex-end" } as const;

/** A chance `pct` rounds to a whole 100%: shown as certain. */
const shownCertain = (x: number) => x * 100 >= 99.95;

/** A chance as a percentage: two decimals under 1%, one above, none for a
 *  whole number or one shown as certain. */
function pct(x: number): string {
  const p = x * 100;
  const digits = p > 0 && p < 1 ? 2 : shownCertain(x) || Number.isInteger(p) ? 0 : 1;
  return `${fixed(p, digits)}%`;
}

/** A summon kind's light (`SHARD_COLORS`), the skin's gold for one not listed. */
export const colorOf = (kind: string) => SHARD_COLORS[kind] ?? GOLD_LIT;
const PRISM = gameSurface.summons.prism.kind;
const CARD_ORDER: readonly string[] = Object.values(gameSurface.summons.shardKinds);

/** A summon kind's picture and the game's name for it: a shard, Prism
 *  Crystals (an item, listed with the shards) or Cursed Remnants (a
 *  resource). */
export function artOf(kind: string): {
  art: "shard" | "item" | "resource";
  icon: string;
  name: string;
} {
  const shard = SHARDS[kind];
  if (shard) {
    return {
      art: shard.art === "item" ? "item" : "shard",
      icon: shard.icon,
      name: shard.name ?? kind,
    };
  }
  const resource = RESOURCE_ICONS[kind];
  return { art: "resource", icon: resource?.icon ?? kind, name: resource?.name ?? kind };
}
const rarityColor = (rarity: string) => RARITY_COLORS[rarity] ?? GOLD_LIT;

/** One counted rarity's ring on the altar, at `count`. */
export function ringOf(rule: DropRule, count: number): MercyRing {
  return {
    rarity: rule.rarity,
    color: rarityColor(rule.rarity),
    progress: progressOf(rule, count),
    mercyMark: mercyMarkOf(rule),
    inMercy: hasMercy(rule) && chanceAt(rule, count) > rule.chance,
  };
}

/** The counted rarities as one table: a row each with its count, its
 *  chances and where Mercy stands, the columns lined up across the rows. */
function RarityTable(props: {
  t: TranslateFn;
  rules: DropRule[];
  doc: SummonsDoc;
  kind: string;
  /** The summons the account can make now, or why there is no number. */
  held: Held;
  /** Null where the game keeps the count: it is not set by hand. */
  onSet: ((rarity: string, count: number) => void) | null;
  nameOf: (typeId: number) => string | null;
}) {
  const { t, rules, doc, kind, held } = props;
  const seen = doc.seen[kind] ?? 0;
  // Too wide for its card, the table
  // scrolls sideways in its own box, the row's champion and rarity pinned
  // at the left — the rarity at the champion's measured width.
  const onEdge = usePinnedEdge();
  const [grid, setGrid] = useState<HTMLElement | null>(null);
  const [pin2, setPin2] = useState(0);
  useLayoutEffect(() => {
    if (!grid) return;
    const read = () => {
      const first = grid.firstElementChild;
      if (!first) return;
      setPin2(first.getBoundingClientRect().width + parseFloat(getComputedStyle(grid).columnGap));
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(grid);
    return () => ro.disconnect();
  }, [grid]);
  // `mark`: the name the manual gives a head whose own text holds a number.
  const head = (text: string, end: boolean, mark?: I18nKey) => (
    <Typography
      variant="hint"
      sx={{
        ...(end && { textAlign: "end" }),
        // A head wraps between its words rather than make the table scroll;
        // the heads stand on one line at the bottom.
        alignSelf: "end",
        textWrap: "balance",
      }}
      {...(mark && manualMark(mark))}
    >
      {text}
    </Typography>
  );
  const allHead =
    // "All 0" says nothing: with none held (or none read yet) the head is
    // just "All", and the cells' hover says why they are empty.
    typeof held === "number" && held > 0
      ? t("summons.allHead", { count: held })
      : t("summons.allHeadBare");
  // The ground reaches over the column gap to the right too: what scrolls
  // under a pin must not show through the gap beside it. Scrolled, the edge
  // pin draws its rule at the far side of that gap.
  const ground = "var(--pin-ground, var(--mui-palette-background-paper))";
  const pin = (left: number | string, edge: boolean) => ({
    position: "sticky",
    left,
    zIndex: 1,
    alignSelf: "stretch",
    display: "flex",
    alignItems: "center",
    bgcolor: ground,
    boxShadow: (th: Theme) => `${th.spacing(CONTROLS.gap.toolbar)} 0 0 0 ${ground}`,
    ...(edge && {
      "[data-scrolled] &": {
        boxShadow: (th: Theme) => {
          const g = th.spacing(CONTROLS.gap.toolbar);
          return `${g} 0 0 0 ${ground}, calc(${g} + ${CONTROLS.hairline}px) 0 0 0 var(--mui-palette-divider)`;
        },
      },
    }),
  });
  const table = (
    <Box
      ref={(el: HTMLElement | null) => {
        setGrid(el);
        onEdge(el);
      }}
      sx={{
        display: "grid",
        gridTemplateColumns: "repeat(8, auto)",
        columnGap: CONTROLS.gap.toolbar,
        rowGap: CONTROLS.gap.wrap,
        alignItems: "center",
        // Its heads wrap before the table scrolls.
        ...TRACKS_FIT,
        "& > :nth-child(1), & > [data-testid^='summons-line-'] > :nth-child(1)": pin(0, false),
        "& > :nth-child(2), & > [data-testid^='summons-line-'] > :nth-child(2)": pin(pin2, true),
        // The two pinned heads stand on the heads' bottom line too.
        "& > :nth-child(-n+2)": { alignItems: "flex-end" },
      }}
    >
      {head(t("summons.lastHead"), false)}
      {head(t("summons.sinceHead"), false)}
      {head(t("summons.countHead"), true)}
      {head(t("summons.next"), true)}
      {head(t("summons.nextMany", { count: NEXT_MANY }), true, "manual.summons.manyHead")}
      {head(allHead, true, "summons.allHeadBare")}
      {head(t("summons.youHead"), true)}
      {head(t("summons.mercyHead"), true)}
      {rules.map((rule) => (
        <RarityRow
          key={rule.rarity}
          t={t}
          rule={rule}
          last={doc.history.find((s) => s.kind === kind && s.rarity === rule.rarity) ?? null}
          nameOf={props.nameOf}
          count={countOf(doc, kind, rule.rarity)}
          seen={seen}
          hits={doc.hits[kind]?.[rule.rarity] ?? 0}
          held={held}
          onSet={props.onSet}
        />
      ))}
    </Box>
  );
  // Sideways scroll makes the box a vertical one too: a face's corner chip
  // hanging past the last row would scroll the table by its overhang. The
  // padding holds it inside the box, the margin gives that room back, so the
  // card is no taller (doubled: the card's Stack zeroes its children's margins).
  return (
    <Box
      sx={{
        overflowX: "auto",
        minWidth: 0,
        pb: CONTROLS.gap.wrap,
        "&&": { mb: -CONTROLS.gap.wrap },
      }}
    >
      {table}
    </Box>
  );
}

/** One counted rarity's row of the table: its name, count, chances and
 *  Mercy — a glyph where the rarity has none. Its own box takes no room
 *  (`contents`): the cells sit in the table's grid. */
function RarityRow(props: {
  t: TranslateFn;
  rule: DropRule;
  /** The newest champion of this rarity the app saw from this kind. */
  last: Summon | null;
  nameOf: (typeId: number) => string | null;
  count: number;
  seen: number;
  hits: number;
  held: Held;
  onSet: ((rarity: string, count: number) => void) | null;
}) {
  const { t, rule, count, seen, hits, held, onSet } = props;
  const rarity = rarityName(t, rule.rarity);
  const now = chanceAt(rule, count);
  const toCertain = summonsToCertain(rule, count);
  const toMercy = summonsToMercy(rule, count);
  // Mercy's cell: still to come ("Starts in 200") or already adding
  // ("Certain in 75"), each with its whole meaning in the hover (the two read alike).
  const where = !hasMercy(rule)
    ? null
    : toMercy && toMercy > 0
      ? {
          on: false,
          count: toMercy,
          name: t("summons.mercyInName"),
          tip: t("summons.mercyInTip", {
            count: toMercy,
            rarity,
            chance: pct(rule.chance),
          }),
        }
      : {
          on: true,
          count: toCertain ?? 0,
          name: t("summons.certainInName"),
          tip: t("summons.certainInTip", {
            count: toCertain ?? 0,
            rarity,
            step: pct(rule.step ?? 0),
          }),
        };
  const mercy =
    where != null ? (
      <Box sx={ICON_CELL}>
        <IconLabel label={where.name} detail={where.tip}>
          <Stack
            direction="row"
            sx={{ alignItems: "center", justifyContent: "flex-end", gap: CONTROLS.gap.wrap }}
            data-testid={where.on ? "summons-mercy-on" : "summons-mercy-wait"}
            {...manualMark(where.on ? "summons.certainInName" : "summons.mercyInName")}
          >
            {where.on ? (
              <TrendingUpRounded fontSize="small" sx={{ color: rarityColor(rule.rarity) }} />
            ) : (
              <HourglassTopRounded fontSize="small" color="disabled" />
            )}
            <Typography variant="label" sx={TABULAR}>
              {where.count}
            </Typography>
          </Stack>
        </IconLabel>
      </Box>
    ) : (
      <Box sx={ICON_CELL}>
        <IconLabel label={t("summons.noMercy")} detail={t("summons.noMercyTip")}>
          <RemoveRounded
            fontSize="small"
            color="disabled"
            aria-label={t("summons.noMercy")}
            data-testid="summons-no-mercy"
          />
        </IconLabel>
      </Box>
    );
  const cells = [
    <CountCell
      key="count"
      t={t}
      rarity={rarity}
      count={count}
      onSet={onSet && ((n) => onSet(rule.rarity, n))}
    />,
    <Explainer
      key="next"
      tip={t(now > rule.chance ? "summons.nextMercyTip" : "summons.nextTip", {
        chance: pct(now),
        rarity,
        base: pct(rule.chance),
      })}
    >
      <Typography variant="label" sx={FIGURE} data-testid="summons-next">
        {pct(now)}
      </Typography>
    </Explainer>,
    <HaulCell
      key="many"
      t={t}
      rule={rule}
      count={count}
      summons={NEXT_MANY}
      of="next"
      testId="summons-next-many"
    />,
    <HaulCell
      key="all"
      t={t}
      rule={rule}
      count={count}
      summons={held}
      of="all"
      testId="summons-all"
    />,
    seen > 0 ? (
      <Explainer key="you" tip={t("summons.youTip", { hits, count: seen })}>
        <Typography variant="label" sx={FIGURE} data-testid="summons-rate">
          {pct(hits / seen)}
        </Typography>
      </Explainer>
    ) : (
      <Explainer key="you" tip={t("summons.recentEmpty")}>
        <Typography variant="label" color="text.disabled" sx={FIGURE} data-testid="summons-rate">
          {t("summons.youNone")}
        </Typography>
      </Explainer>
    ),
  ];
  return (
    <Box sx={{ display: "contents" }} data-testid={`summons-line-${rule.rarity}`}>
      <LastCell t={t} rarity={rarity} last={props.last} nameOf={props.nameOf} />
      <Typography variant="label" sx={{ color: rarityInk(rule.rarity) }}>
        {rarity}
      </Typography>
      {cells}
      {mercy}
    </Box>
  );
}

/** The newest champion of a rarity and the summons it took. Laid out with
 *  no champion too (a reserved face), so the table never moves when the
 *  first one lands. */
function LastCell(props: {
  t: TranslateFn;
  rarity: string;
  last: Summon | null;
  nameOf: (typeId: number) => string | null;
}) {
  const { t, rarity, last } = props;
  const name = last
    ? (props.nameOf(last.typeId) ?? t("stagePick.unnamedChampion", { id: last.typeId }))
    : "";
  const tip =
    last == null
      ? t("summons.lastNone", { rarity })
      : last.took != null
        ? nameMarks(t("summons.lastTip", { name: markName(name), count: last.took }))
        : nameMarks(t("summons.lastTipBare", { name: markName(name) }));
  return (
    <Explainer tip={tip}>
      <Stack
        direction="row"
        sx={{ alignItems: "center", gap: CONTROLS.gap.wrap }}
        data-testid="summons-last"
      >
        {/* The summons it took is the face's corner badge, not
            a bare number between columns. */}
        <CountCorner count={last?.took ?? 0}>
          <FaceStrip
            champs={
              last ? [{ typeId: last.typeId, id: last.heroId, rarity: last.rarity, name }] : []
            }
            reserve={1}
            size={CONTROLS.avatar.table}
            sourceOf={OWN_FACE}
          />
        </CountCorner>
      </Stack>
    </Explainer>
  );
}

/** The hover sentences of a haul cell, by the summons it is about. */
const HAUL_TIPS = {
  next: {
    chance: "summons.nextManyTip",
    range: "summons.nextManyRangeTip",
    sure: "summons.nextManyRangeSureTip",
  },
  all: { chance: "summons.allTip", range: "summons.allRangeTip", sure: "summons.allRangeSureTip" },
} as const satisfies Record<string, Record<string, I18nKey>>;

/** What a number of summons gives of one rarity — the next ten, or
 *  everything held: the chance of at least one, and once that is all but
 *  sure, how many in 8 of 10 cases ("31–41"). The hover says both, the
 *  average, and how many Mercy makes certain. */
function HaulCell(props: {
  t: TranslateFn;
  rule: DropRule;
  count: number;
  summons: Held;
  of: keyof typeof HAUL_TIPS;
  testId: string;
}) {
  const { t, rule, count, summons, of } = props;
  const { chance, step, from } = rule;
  // Thousands of summons are real work, and the page draws every second.
  const haul = useMemo(
    () => (typeof summons === "number" && summons > 0 ? haulOf(rule, count, summons) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the rule is rebuilt each draw; its numbers are what count
    [chance, step, from, count, summons],
  );
  if (haul == null) {
    return (
      <Explainer
        tip={t(
          summons === "closed"
            ? "summons.allClosedTip"
            : summons === "unread"
              ? "summons.allUnreadTip"
              : "summons.allNoneTip",
        )}
      >
        <Typography variant="label" color="text.disabled" sx={FIGURE} data-testid={props.testId}>
          {t("summons.youNone")}
        </Typography>
      </Explainer>
    );
  }
  // Until one is all but sure, the chance of one; then how many.
  const chanceShown = !shownCertain(haul.atLeastOne);
  const range =
    haul.low === haul.high
      ? String(haul.low)
      : t("summons.allRange", { low: haul.low, high: haul.high });
  const values = {
    count: summons as number,
    rarity: rarityName(t, rule.rarity),
    chance: pct(haul.atLeastOne),
    range,
    share: SPREAD_OF_10,
    mean: fixed(haul.mean, 1),
    sure: haul.sure,
  };
  const tips = HAUL_TIPS[of];
  const tip = t(chanceShown ? tips.chance : haul.sure > 0 ? tips.sure : tips.range, values);
  return (
    <Explainer tip={tip}>
      <Typography variant="label" sx={FIGURE} data-testid={props.testId}>
        {chanceShown ? values.chance : range}
      </Typography>
    </Explainer>
  );
}

/** A count, and the field that corrects it: a click turns the number into
 *  a field in the same place, Enter or leaving it saves, Escape keeps the
 *  count (the count is its own input). The cell is
 *  as wide and as tall as the field in every state, so a click moves
 *  nothing. Where the game keeps the count it is only shown. */
function CountCell(props: {
  t: TranslateFn;
  rarity: string;
  count: number;
  onSet: ((count: number) => void) | null;
}) {
  const { t, rarity, count, onSet } = props;
  const [editing, setEditing] = useState(false);
  const fieldRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (editing) fieldRef.current?.querySelector("input")?.focus();
  }, [editing]);
  const number = (
    <Typography variant="heading" sx={TABULAR} data-testid="summons-count">
      {count}
    </Typography>
  );
  return (
    <Box
      sx={{
        display: "flex",
        justifyContent: "flex-end",
        alignItems: "center",
        minWidth: CONTROLS.numberField.width,
        minHeight: CONTROLS.buttonHeight,
      }}
    >
      {onSet == null ? (
        <Box data-testid="summons-game-counts">
          <IconLabel label={t("summons.gameCountLabel")} detail={t("summons.gameCounts")}>
            {number}
          </IconLabel>
        </Box>
      ) : editing ? (
        <Box
          ref={fieldRef}
          onBlur={() => setEditing(false)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              setEditing(false);
            } else if (e.key === "Enter") setEditing(false);
          }}
        >
          <NumberField
            value={count}
            min={0}
            commitOnBlur
            onChange={(raw) => {
              const n = intOrNull(raw);
              if (n != null && n !== count) onSet(n);
            }}
          />
        </Box>
      ) : (
        <IconLabel
          label={t("summons.setCountName", { rarity })}
          detail={t("summons.setCountTip", { rarity })}
        >
          <ButtonBase
            aria-label={t("summons.setCountName", { rarity })}
            onClick={() => setEditing(true)}
          >
            {number}
          </ButtonBase>
        </IconLabel>
      )}
    </Box>
  );
}

/** One shard kind's card. Exported for the page's manual, which draws it
 *  with made-up counts (`manualShots/summons.tsx`). */
export function ShardCard(props: {
  kind: string;
  doc: SummonsDoc;
  nowMs: number;
  mountMs: number;
  nameOf: (typeId: number) => string | null;
  onSet: (kind: string, rarity: string, count: number) => void;
  /** The summons the account can make now, or why there is no number. */
  held: Held;
}) {
  const t = useT();
  const narrow = useWindowShape().narrow;
  const { kind, doc, nowMs } = props;
  const art = artOf(kind);
  const name = art.name;
  const gameCounts = doc.rules.find((r) => r.kind === kind)?.gameCounts ?? false;
  const tracked = countedNow(doc, kind, nowMs).reverse();
  const event = eventNow(doc, kind, nowMs);
  const rings = tracked.map((rule) => ringOf(rule, countOf(doc, kind, rule.rarity)));
  const mine = doc.history.filter((s) => s.kind === kind);
  // The history is newest first; the strip reads like the game's reveal,
  // the oldest at the left and the newest at the right (read the other
  // way, the counts looked wrong).
  const faces: ArtFace[] = mine
    .slice(0, RECENT_SUMMONS)
    .reverse()
    .map((s) => ({
      typeId: s.typeId,
      id: s.heroId,
      rarity: s.rarity,
      name: props.nameOf(s.typeId),
    }));
  // A burst for a counted rarity that landed while the page was open.
  const landed = mine.find(
    (s) => s.atMs > props.mountMs && tracked.some((r) => r.rarity === s.rarity),
  );
  const ends = event ? whenLabel(t, event.toMs, nowMs) : null;
  return (
    <Card
      fill
      title={name}
      tip={t("summons.cardTip")}
      badge={
        <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}>
          {event && ends && (
            <StatusBadge
              color="warning"
              label={t("summons.event")}
              tip={t("summons.eventTip", { name: markName(event.name), when: ends.short })}
            />
          )}
          {/* Anchored on the frame itself: a wrapper between it and the row
              set it on a line box, a pixel below the Event badge. */}
          <IconLabel bare label={t("summons.seenLabel")} detail={t("summons.seenTip")}>
            {/* The count wears a badge's
                frame, as a count at a header's end does. */}
            <Box
              {...manualMark("summons.seenLabel")}
              sx={{
                display: "flex",
                alignItems: "center",
                // The Event badge's frame, so the two stand as one row.
                ...BADGE_FRAME,
                borderColor: colorOf(kind),
              }}
            >
              <SeenTotal count={doc.seen[kind] ?? 0} color={colorOf(kind)} kind={kind} />
            </Box>
          </IconLabel>
        </Stack>
      }
    >
      {/* Across: the shard takes what the table and
          the strip leave, as large as the card's height allows. */}
      <Box
        sx={{
          display: "grid",
          // The shard keeps one width in every card, the table
          // fills the rest — every card's table starts at the same x.
          gridTemplateColumns: `${CONTROLS.shardTracker.altarW}px minmax(0, 1fr)`,
          columnGap: CONTROLS.gap.section,
          flex: 1,
          minHeight: 0,
          // A phone has no width for the shard
          // beside its table — the shard stands above it.
          ...(narrow && { gridTemplateColumns: "minmax(0, 1fr)", rowGap: CONTROLS.gap.section }),
        }}
        data-testid={`summons-card-${kind}`}
      >
        <Box
          sx={{
            minHeight: CONTROLS.shardTracker.altarMin,
            // Above the table, the shard is a small mark.
            ...(narrow && {
              minHeight: 0,
              height: CONTROLS.shardTracker.altarNarrowH,
            }),
          }}
        >
          <FitAltar
            kind={kind}
            icon={art.icon}
            art={art.art}
            prismatic={kind === PRISM}
            name={name}
            color={colorOf(kind)}
            rings={rings}
            event={event != null}
            burstKey={landed?.heroId ?? null}
            burstColor={landed ? rarityColor(landed.rarity) : colorOf(kind)}
          />
        </Box>
        <Stack spacing={CONTROLS.gap.section} sx={{ justifyContent: "flex-start", minWidth: 0 }}>
          <RarityTable
            t={t}
            rules={tracked}
            doc={doc}
            kind={kind}
            held={props.held}
            onSet={gameCounts ? null : (rarity, count) => props.onSet(kind, rarity, count)}
            nameOf={props.nameOf}
          />
          <Stack spacing={CONTROLS.gap.wrap}>
            {/* The strip is laid out with no faces too (its reserved slots), so a
              card keeps its height when the first summon lands (a press never
              moves a control). The empty line sits over it, hidden once faces show. */}
            <Box
              sx={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", alignItems: "center" }}
              data-testid="summons-recent"
              {...manualMark("manual.summons.recent")}
            >
              {/* One reserved slot, never seen: the strip's height in every state. */}
              <Box sx={{ gridArea: "1 / 1", visibility: "hidden" }} aria-hidden>
                <FaceStrip champs={[]} reserve={1} sourceOf={OWN_FACE} />
              </Box>
              {/* Overlapped to fit the card when ten do not fit side by side. */}
              <Box sx={{ gridArea: "1 / 1", minWidth: 0 }}>
                {/* Whole faces only, never one over the next. */}
                <FitFaceStrip champs={faces} max={RECENT_SUMMONS} whole sourceOf={OWN_FACE} />
              </Box>
              <Typography
                variant="hint"
                sx={{ gridArea: "1 / 1", visibility: faces.length > 0 ? "hidden" : "visible" }}
              >
                {t("summons.recentEmpty")}
              </Typography>
            </Box>
          </Stack>
        </Stack>
      </Box>
    </Card>
  );
}

/** The running summoning events and Champion Chase tournaments: per event
 *  its points now and its next milestone with what it pays. Nothing while
 *  none runs. */
export function SummonEventsCard(props: {
  events: readonly GameEvent[];
  nowMs: number;
  heroOf: (typeId: number) => HeroRow | undefined;
}) {
  const t = useT();
  const running = summonEvents(props.events, props.nowMs);
  if (running.length === 0) return null;
  return (
    <Card title={t("summons.eventsTitle")} tip={t("summons.eventsTip")}>
      {/* One grid: every event's title, points and next milestone line up. */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: "max-content max-content minmax(0, 1fr)",
          alignItems: "center",
          columnGap: CONTROLS.gap.section,
          rowGap: CONTROLS.gap.wrap,
        }}
        data-testid="summons-events"
        {...manualMark("manual.summons.events")}
      >
        {running.map(({ event, next }) => (
          <Box key={event.id} sx={{ display: "contents" }} data-testid="summons-event">
            <Typography variant="heading">{event.title}</Typography>
            <Typography variant="body" sx={TABULAR} data-testid="summons-event-points">
              {t("summons.eventPoints", { points: grouped(event.points) })}
            </Typography>
            <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}>
              <Typography variant="hint" sx={TABULAR}>
                {next
                  ? t("summons.eventNext", { points: grouped(next.points) })
                  : t("summons.eventsDone")}
              </Typography>
              {next && <MilestoneRewards rewards={next.rewards} heroOf={props.heroOf} small />}
            </Stack>
          </Box>
        ))}
      </Box>
    </Card>
  );
}

export default function SummonsPage() {
  const t = useT();
  const { viewAccount } = useApp();
  const { heroOf } = useAccount();
  const nowMs = useTickingNowMs(true);
  const [mountMs] = useState(() => Date.now());
  const [docOf, setDoc] = useKeyedResult<SummonsDoc>();

  // The events and tournaments, read with the document: a summon raises
  // their points. A game not connected has none.
  const [eventsOf, setEvents] = useKeyedResult<GameEvent[]>();

  // The document: read for the viewed account, and again whenever the
  // backend says that account's one changed.
  useEffect(() => {
    if (!viewAccount) return;
    let alive = true;
    const read = () => {
      void api.summons(viewAccount).then((d) => alive && setDoc(viewAccount, d));
      void api
        .eventsNow()
        .catch((): GameEvent[] => [])
        .then((e) => alive && setEvents(viewAccount, e));
    };
    read();
    const un = listen<string>(SUMMONS_CHANGED_EVENT, (e) => {
      if (e.payload === viewAccount) read();
    });
    return () => {
      alive = false;
      void un.then((f) => f());
    };
  }, [viewAccount, setDoc, setEvents]);
  const doc = viewAccount ? docOf(viewAccount) : null;
  const events = (viewAccount ? eventsOf(viewAccount) : null) ?? [];

  // The cards in the SSOT's order (`shardKinds`); a kind it does not list
  // follows in the game's own order.
  const kinds = useMemo(() => {
    const read = doc?.rules.map((r) => r.kind) ?? [];
    const rank = (k: string) => {
      const i = CARD_ORDER.indexOf(k);
      return i < 0 ? CARD_ORDER.length + read.indexOf(k) : i;
    };
    return read.slice().sort((a, b) => rank(a) - rank(b));
  }, [doc]);
  const sky = useMemo(() => kinds.map(colorOf), [kinds]);
  const nameOf = (typeId: number) => heroOf(typeId)?.name ?? null;
  const { board } = useAccountBoard();
  const priceOf = (kind: string) => doc?.rules.find((r) => r.kind === kind)?.price ?? null;

  // A refused correction says why; the field shows the stored count again.
  const [refused, setRefused] = useState<string | null>(null);
  const save = (kind: string, rarity: string, count: number) => {
    if (!viewAccount) return;
    void api
      .summonsSetCount(viewAccount, kind, rarity, count)
      .then((d) => setDoc(viewAccount, d))
      .catch((e: unknown) => setRefused(t("summons.setFailed", { error: uiMsgFromError(t, e) })));
  };

  return (
    <Box sx={{ position: "relative", ...FILL_HEIGHT }} data-testid="summons-page">
      <SummonSky colors={sky} />
      <Stack
        spacing={CONTROLS.gap.section}
        sx={{
          position: "relative",
          zIndex: 1,
          // The page's height; taller where the cards need it, and then
          // the page scrolls with its gap under the last card (`PAGE_END`).
          // A grid, so the cards' row is a height their rows share.
          display: "grid",
          gridTemplateRows: "auto 1fr",
          minHeight: "100%",
          ...PAGE_END,
        }}
      >
        <Stack spacing={CONTROLS.gap.section}>
          <Typography variant="hint">{t("summons.watchHint")}</Typography>
          <SummonEventsCard events={events} nowMs={nowMs} heroOf={heroOf} />
        </Stack>
        {doc && kinds.length > 0 ? (
          <Box
            sx={{
              display: "grid",
              // A window narrower than one
              // card takes the card at its width.
              gridTemplateColumns: `repeat(auto-fit, minmax(min(${CONTROLS.shardTracker.cardMinW}px, 100%), 1fr))`,
              // Each row as tall as its cards, the room left shared among the
              // rows (an `fr` row with no height to share would make every row
              // as tall as the tallest when the cards spill).
              gridAutoRows: "auto",
              gap: CONTROLS.gap.section,
            }}
          >
            {kinds.map((kind) => (
              <ShardCard
                key={kind}
                kind={kind}
                doc={doc}
                nowMs={nowMs}
                mountMs={mountMs}
                nameOf={nameOf}
                onSet={save}
                held={summonsHeld(board, kind, priceOf(kind))}
              />
            ))}
          </Box>
        ) : (
          <Typography variant="note">{t("summons.noRules")}</Typography>
        )}
      </Stack>
      <Snackbar
        open={refused != null}
        autoHideDuration={6000}
        onClose={() => setRefused(null)}
        message={refused}
      />
    </Box>
  );
}

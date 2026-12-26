// THE RECORD BOOK on the Arena page (`src/recordBook.ts` computes it): the
// Record tab (the season in tiles and a chart, the standings, the splits),
// the Champions tab (ours and theirs), the Head to head tab (the teams that
// played, duos, enemies met again, records, every day) and a battle's draft
// for its box score. One arena or all three; a Live Arena battle out of time
// is a plain loss.

import { SideMark, SourceMark, StepMarkLabeled } from "../draftMarks";
import { Glyph, MEANING_GLYPHS, SIDE_COLOR } from "../glyphRegistry";
import { fixed } from "../i18n/locale";
import { ChampFace } from "../champFaceParts";
import { useMemo, useState, type ReactNode } from "react";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import {
  Card,
  Fact,
  FitScroll,
  IconLabel,
  SearchField,
  type StatCol,
  TruncatedText,
  useNowMs,
  useStatSort,
  ValueRow,
  WhenText,
  WhenTip,
  spanLabel,
  whenHour,
  markName,
  nameMarks,
  PickerSummary,
  FLEX_FILL,
  SCROLL_COLUMN,
  ScrollColumn,
} from "../components";
import {
  draftLeader,
  type ArenaBattle,
  type ArenaLog,
  type DraftLog,
  type UnitBuild,
} from "../arenaLog";
import { Face } from "../moveList";
import { FaceStrip } from "../rosterPicker";
import { useLiveBanMenu } from "../liveBanMenu";
import { grouped, signed, since, type Period } from "../arenaStats";
import {
  arenaOf,
  metSourceOf,
  noNumbers,
  type FaceSource,
  type MetScope,
  type Side,
} from "../faceCard";
import { baseTypeId, champHit } from "../heroKind";
import { useFold, useT, type I18nKey, type TranslateFn } from "../i18n";
import {
  bestAnswer,
  champLines,
  daily,
  duoKey,
  duos,
  expectedPct,
  games,
  headToHead,
  kindsOf,
  records,
  seasonLine,
  sides,
  type BookKind,
  type BookRecord,
  type ChampLine,
  type HeadToHead,
  type SideRow,
  type StandingRow,
  lastN,
  played,
  splits,
  standings,
  streaks,
  wlt,
  type Game,
  type Outcome,
  type Split,
  type Streak,
  type Wlt,
} from "../recordBook";
import { CONTROLS, NUM, NO_VALUE, SCREEN_READER_ONLY, PALETTE_VAR, withAlpha } from "../theme";
import { useBoxWidth, usePinnedEdge, useWindowShape } from "../responsive";
import type { HeroOf } from "../teamFight";

/** The line over a block of a card. */
export const RULE = { borderTop: CONTROLS.hairline, borderColor: "divider" } as const;

/** A table head that stays over its rows while they scroll under it. */
export const PINNED_HEAD = {
  position: "sticky",
  top: 0,
  zIndex: 1,
  bgcolor: "background.paper",
} as const;
/** A pane's own scroll box (`FitScroll`) clips at its edge: room for the
 *  portraits' frames and rings. */
export const PANE_PAD = { p: CONTROLS.gap.wrap } as const;
/** A row of cards side by side, wrapping under each other when narrow. */
const CARD_ROW = {
  gap: CONTROLS.gap.section,
  flexWrap: "wrap",
  alignItems: "flex-start",
} as const;
/** One `StatTable` row: the table's own columns (`subgrid`), so the row is
 *  a box that can light up under the pointer. */
const TABLE_ROW = {
  gridColumn: "1 / -1",
  display: "grid",
  gridTemplateColumns: "subgrid",
  alignItems: "center",
  py: CONTROLS.gap.wrap / 2,
} as const;
/** A `TABLE_ROW` whose first cell stays while the rest scroll sideways, on
 *  the card's paper. */
const PINNED_FIRST = {
  "& > :first-child": {
    position: "sticky",
    left: 0,
    zIndex: 1,
    bgcolor: "var(--pin-ground, var(--mui-palette-background-paper))",
  },
  // `usePinnedEdge`: its edge once the rest scrolled under it.
  "[data-scrolled] & > :first-child": {
    borderRight: CONTROLS.hairline,
    borderRightStyle: "solid",
    borderRightColor: "divider",
  },
} as const;
/** A body row lit under the pointer — its pinned first cell too, over the
 *  paper it needs to hide what scrolls beneath it. */
const LIT_ROW = {
  "&:hover": { bgcolor: "action.hover" },
  "&:hover > :first-child": {
    backgroundImage:
      "linear-gradient(var(--mui-palette-action-hover), var(--mui-palette-action-hover))",
  },
} as const;

const OUT_KEY: Record<Outcome, I18nKey> = { W: "book.outW", L: "book.outL" };

/** A share as a record book prints it: .610, 1.000; a dash for none. */
const pctText = (p: number | null) => (p == null ? NO_VALUE : fixed(p, 3).replace(/^0/, ""));

const wltText = (t: TranslateFn, r: Wlt) => t("book.wl", { w: r.w, l: r.l });
const streakText = (t: TranslateFn, s: Streak | null) =>
  s ? t("book.streak", { out: t(OUT_KEY[s.out]), n: s.n }) : NO_VALUE;

/** Our leader's type id in a game, where the draft kept one. */
const leaderOf = (g: Game) => draftLeader(g.b.draft, true);

type BookProps = {
  log: ArenaLog;
  kind: BookKind;
  period: Period;
  heroOf: HeroOf;
};

/** The averages a face on this page reads (window rule): the arena it
 *  stands in — Live Arena reads Live Arena only — over the page's Period. */
export const pageScope = (kind: string, period: Period, nowMs: number): MetScope => ({
  // The book's All tab reads every arena.
  arena: kind === "all" ? "all" : arenaOf(kind),
  sinceMs: since(period, nowMs, kind),
});

/** A face of ONE recorded battle (battle first, `docs/face-cards.md`): her
 *  build in it, either side; where the log kept nothing on her, what a
 *  battle without numbers shows — her average in that arena, over the
 *  page's Period where the page has one. */
export function battleFace(
  build: UnitBuild | null | undefined,
  typeId: number,
  side: Side,
  kind: string,
  sinceMs?: number | null,
): FaceSource {
  return { k: "fought", build, else: noNumbers(typeId, side, { arena: arenaOf(kind), sinceMs }) };
}

/** The games a tab of the book reads: its arena (or all three), its period. */
function useGames(p: BookProps): Game[] {
  const now = useNowMs();
  const fromMs = since(p.period, now, p.kind);
  return useMemo(() => games(p.log, kindsOf(p.kind), fromMs), [p.log, p.kind, fromMs]);
}

/** A champion as the arena tables name them: the short name, else the full
 *  one. */
export const champName = (heroOf: HeroOf, typeId: number): string | null => {
  const h = heroOf(typeId);
  return h?.shortName ?? h?.name ?? null;
};

export function RecordTab(props: BookProps) {
  const t = useT();
  const now = useNowMs();
  const fromMs = since(props.period, now, props.kind);
  const gs = useGames(props);
  const { narrow, phone } = useWindowShape();
  if (!gs.length) return <Typography variant="hint">{t("arena.empty")}</Typography>;
  // ONE team says nothing a table of teams could (a
  // Live Arena account usually drafts with one): its card goes, and the one
  // figure only it had joins the season's.
  const teams = standings(gs);
  const lone = teams.length < 2 ? (teams[0] ?? null) : null;
  const kinds = kindsOf(props.kind);
  const gems = props.log.gems
    .filter((x) => (kinds as readonly string[]).includes(x.kind) && x.atMs >= fromMs)
    .reduce((s, x) => s + x.gems, 0);

  const season = <SeasonCard games={gs} gems={gems} lone={lone} />;
  const standingsCard = !lone && (
    <StandingsCard
      games={gs}
      rows={teams}
      heroOf={props.heroOf}
      scope={pageScope(props.kind, props.period, now)}
    />
  );
  const splitsCard = <SplitsCard games={gs} heroOf={props.heroOf} />;
  // A narrow window: one column, a flow (`data-scroll-flow`) — the season,
  // the standings and the splits under each other, and the tab's box scrolls
  // them, never a card (on a phone, the page).
  if (narrow) {
    const flow = (
      <Stack spacing={CONTROLS.gap.section} data-scroll-flow="">
        {season}
        {standingsCard}
        {splitsCard}
      </Stack>
    );
    return phone ? flow : <Box sx={SCROLL_COLUMN}>{flow}</Box>;
  }
  // Wider: two columns side by side, each its own scroll box. The splits
  // stand alone in theirs and scroll their rows under their head (`docs/ui-rules.md`,
  // "A card alone in its column"), so a long list of them never scrolls
  // the tab; the season and the standings scroll together in theirs.
  return (
    <Stack direction="row" sx={{ ...FLEX_FILL, gap: CONTROLS.gap.section, alignItems: "stretch" }}>
      <Stack spacing={CONTROLS.gap.section} sx={{ ...SCROLL_COLUMN, flex: "1 1 0", minWidth: 0 }}>
        {season}
        {standingsCard}
      </Stack>
      <Box sx={{ ...SCROLL_COLUMN, flex: "1 1 0", minWidth: 0 }}>{splitsCard}</Box>
    </Stack>
  );
}

/** The season and its chart in one card, as the Summary's totals: the facts
 *  on the left, the chart beside. `lone`: the only team that played, whose
 *  damage stands here in place of a table of teams. */
export function SeasonCard(props: { games: Game[]; gems: number; lone: StandingRow | null }) {
  const t = useT();
  const { games: gs, gems, lone } = props;
  // The draft's columns wherever a game kept one (Live Arena).
  const live = gs.some((g) => g.b.draft);
  const rec = wlt(gs);
  const st = streaks(gs);
  const points = gs.reduce((s, g) => s + g.points, 0);
  const exp = expectedPct(gs);
  // A game that ended in the draft timed the wait for its result screen.
  const timed = played(gs).flatMap((g) => g.b.draft?.battleMs ?? []);
  const unfought = wlt(gs.filter((g) => g.noFight));
  // Our turns of the draft: from the step before each pick of ours to it.
  const turns = gs.flatMap((g) => {
    const steps = g.b.draft?.steps ?? [];
    return steps.flatMap((s, i) =>
      s.ours && s.kind === "pick" && i > 0 && !steps[i - 1]!.ours
        ? [s.atMs - steps[i - 1]!.atMs]
        : [],
    );
  });
  const byGame = gs.reduce((s, g) => s + (g.b.draft?.picksByGame ?? 0), 0);
  const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
  return (
    <Card title={t("book.season")}>
      <Stack direction="row" sx={CARD_ROW}>
        <Box
          sx={{
            flex: `1 1 ${CONTROLS.arena.cardMin}px`,
            minWidth: 0,
            display: "grid",
            // Narrower facts, so a season's five stand on one row.
            gridTemplateColumns: `repeat(auto-fill, minmax(${CONTROLS.arena.factW}px, 1fr))`,
            gap: CONTROLS.gap.section,
          }}
        >
          <Fact label={t("book.tileRecord")} value={`${wltText(t, rec)} · ${pctText(rec.pct)}`} />
          <Fact
            label={t("book.tileStreak")}
            value={`${streakText(t, st.now)} · ${t("book.longest", {
              streak: streakText(t, st.longestW),
            })}`}
          />
          <Fact label={t("book.tileLast10")} value={wltText(t, lastN(gs, 10))} />
          <Fact
            label={t("book.tilePoints")}
            value={`${signed(points)} · ${t("book.perBattle", { n: signed(points / gs.length) })}`}
          />
          {exp != null && (
            <Fact
              label={t("book.tileExpected")}
              value={t("book.wl", {
                w: Math.round(exp * rec.g),
                l: rec.g - Math.round(exp * rec.g),
              })}
            />
          )}
          {timed.length > 0 && (
            <Fact
              label={t("book.tileLength")}
              value={`${spanLabel(t, mean(timed))} · ${t("book.longestTime", {
                time: spanLabel(t, Math.max(...timed)),
              })}`}
            />
          )}
          {lone?.dmgPerGame != null && (
            <Fact label={t("book.tileDamage")} value={signed(lone.dmgPerGame)} />
          )}
          {unfought.g > 0 && <Fact label={t("book.tileNoFight")} value={wltText(t, unfought)} />}
          {live && turns.length > 0 && (
            <Fact
              label={t("book.tileDraft")}
              value={`${spanLabel(t, mean(turns))} · ${t("book.byGame", { n: byGame })}`}
            />
          )}
          <Fact label={t("book.tileGems")} value={gems} />
        </Box>
        {gs.length > 1 && (
          <Box
            sx={{
              flex: `1 1 ${CONTROLS.arena.cardMin}px`,
              minWidth: 0,
              // The chart takes the card's room (it draws to it).
            }}
          >
            <SeasonChart games={gs} />
          </Box>
        )}
      </Stack>
    </Card>
  );
}

export function StandingsCard(props: {
  games: readonly Game[];
  rows: StandingRow[];
  heroOf: HeroOf;
  scope: MetScope;
}) {
  const t = useT();
  return (
    <Card title={t("book.standings")}>
      {/* The draft's columns wherever a game kept one (Live Arena). */}
      <Standings
        rows={props.rows}
        live={props.games.some((g) => g.b.draft)}
        heroOf={props.heroOf}
        scope={props.scope}
      />
    </Card>
  );
}

export function SplitsCard(props: { games: readonly Game[]; heroOf: HeroOf }) {
  const t = useT();
  return (
    <Card title={t("book.splits")}>
      <Splits cuts={splits(props.games, leaderOf)} heroOf={props.heroOf} />
    </Card>
  );
}

/** A record-book column: a stat column (`StatCol`) and its cell. A string
 *  cell is a number, set right in the table's mono; anything else is drawn
 *  as it is. `words` sets the header left, over a cell of words. */
type Col<R> = StatCol<R> & {
  cell: (r: R) => ReactNode;
  variant?: "body" | "hint";
  words?: boolean;
  /** Which way is best: the column's best cell wears the mark (`bestAmong`). */
  best?: "high" | "low";
};

const colOf = <R,>(
  t: TranslateFn,
  key: I18nKey,
  tip: I18nKey | null,
  cell: Col<R>["cell"],
  sort?: Col<R>["sort"],
  variant?: Col<R>["variant"],
  // A tip that names the PCT column fills it from that column's own label.
): Col<R> => ({
  id: key,
  label: t(key),
  tip: tip ? t(tip, { pct: t("book.colPct") }) : undefined,
  cell,
  sort,
  variant,
});

/** A streak as one number to sort by: wins up, losses down. */
const streakRank = (s: Streak | null) => (s ? (s.out === "W" ? s.n : -s.n) : null);

/** The record book's table: the first column names the row, the rest are
 *  numbers; every header sorts and says what it counts. `groupOf` keeps
 *  rows under their group's heading, sorted within it.
 *
 *  It ends at the window's bottom and scrolls in its card (the page scrolled, and the heads and the tabs went with it),
 *  so it is the last card of its column. The heads are one opaque band
 *  pinned over the rows, the first column stays while the rest scroll
 *  sideways, and the row under the pointer is lit across the gap a wide
 *  window leaves between a name and its numbers. `cap` only stops it at the
 *  window, for a table with a fitted one under it (`FitScroll cap`). */
function StatTable<R>(props: {
  cols: Col<R>[];
  rows: readonly R[];
  rowKey: (r: R) => string | number;
  groupOf?: (r: R) => { key: string; label: string };
  cap?: boolean;
  /** The rows that may lead a column with a `best` (enough battles). */
  bestAmong?: (r: R) => boolean;
}) {
  const { cols, groupOf } = props;
  const { sorted, head } = useStatSort(props.rows, cols);
  // Each `best` column's best value, marked in its cell — only where ONE row
  // holds it: team-mates tie on every team figure, and a tie leads nothing.
  const bestOf = new Map<string, number>();
  const among = props.bestAmong ? props.rows.filter(props.bestAmong) : [];
  for (const c of cols) {
    if (!c.best || !c.sort) continue;
    const vs = among.map((r) => c.sort!(r)).filter((v): v is number => typeof v === "number");
    if (vs.length < 2) continue;
    const top = c.best === "high" ? Math.max(...vs) : Math.min(...vs);
    if (vs.filter((v) => v === top).length > 1 || (c.best === "high" && top <= 0)) continue;
    bestOf.set(c.id, top);
  }
  const isBest = (c: Col<R>, r: R) =>
    bestOf.has(c.id) && props.bestAmong!(r) && c.sort!(r) === bestOf.get(c.id);
  // The pinned first cells' ground and edge.
  const onGrid = usePinnedEdge();
  const order = groupOf ? [...new Set(props.rows.map((r) => groupOf(r).key))] : [];
  const rows = groupOf
    ? [...sorted].sort((a, z) => order.indexOf(groupOf(a).key) - order.indexOf(groupOf(z).key))
    : sorted;
  return (
    <FitScroll cap={props.cap} sx={{ ...PANE_PAD, pt: 0, overflowX: "auto" }}>
      <Box
        ref={onGrid}
        sx={{
          display: "grid",
          // The name keeps a floor and the others their widest cell, head
          // included: a narrow window scrolls the numbers sideways under the
          // name instead of cutting it to nothing or laying one head over
          // the next.
          gridTemplateColumns: `minmax(${CONTROLS.arena.heatNameW}px, max-content) repeat(${cols.length - 1}, max-content)`,
          columnGap: CONTROLS.gap.section,
          alignItems: "center",
          // `usePinnedEdge`: the pinned column as its portraits
          // alone where that brings one more column into view — its head's
          // word and its names kept for a screen reader.
          "&[data-name-off]": {
            gridTemplateColumns: `max-content repeat(${cols.length - 1}, max-content)`,
          },
          "&[data-name-off] [data-col-name], &[data-name-off] > :first-child > :first-child .MuiTypography-root":
            SCREEN_READER_ONLY,
        }}
      >
        {/* The heads: ONE opaque band across every column and the gaps
            between them, over the rows' pinned first cells. */}
        <Box
          sx={{
            ...TABLE_ROW,
            ...PINNED_FIRST,
            ...PINNED_HEAD,
            zIndex: 2,
            borderBottom: CONTROLS.hairline,
            borderColor: "divider",
          }}
        >
          {cols.map((c, i) => head(c, { num: i > 0 && !c.words }))}
        </Box>
        {rows.map((r, k) => {
          const g = groupOf?.(r);
          const first = g && (k === 0 || groupOf!(rows[k - 1]!).key !== g.key);
          return (
            <Box key={props.rowKey(r)} sx={{ display: "contents" }}>
              {first && (
                <Typography
                  variant="label"
                  sx={{ gridColumn: "1 / -1", ...RULE, pt: CONTROLS.gap.wrap }}
                >
                  {g.label}
                </Typography>
              )}
              <Box sx={{ ...TABLE_ROW, ...PINNED_FIRST, ...LIT_ROW }}>
                {cols.map((c, i) => {
                  const v = c.cell(r);
                  return typeof v === "string" && i > 0 && isBest(c, r) ? (
                    // The column's best: its mark before the figure, its word
                    // on the mark's hover.
                    <Stack
                      key={c.id}
                      direction="row"
                      sx={{
                        justifyContent: "flex-end",
                        alignItems: "center",
                        gap: CONTROLS.moves.tmGap,
                      }}
                    >
                      <Glyph of="best" />
                      <Typography variant="body" sx={NUM}>
                        {v}
                      </Typography>
                    </Stack>
                  ) : typeof v === "string" && i > 0 ? (
                    c.variant === "hint" ? (
                      <Typography key={c.id} variant="hint" sx={NUM}>
                        {v}
                      </Typography>
                    ) : (
                      <Typography key={c.id} variant="body" sx={NUM}>
                        {v}
                      </Typography>
                    )
                  ) : typeof v === "string" ? (
                    <TruncatedText key={c.id} variant="body" text={v} />
                  ) : (
                    // The first cell is a box of its own: it is the one pinned.
                    <Box key={c.id} sx={i ? { display: "contents" } : { minWidth: 0 }}>
                      {v}
                    </Box>
                  );
                })}
              </Box>
            </Box>
          );
        })}
      </Box>
    </FitScroll>
  );
}

function Standings(props: { rows: StandingRow[]; live: boolean; heroOf: HeroOf; scope: MetScope }) {
  const t = useT();
  const widest = Math.max(0, ...props.rows.map((r) => r.champs.length));
  const cols: Col<StandingRow>[] = [
    // A team is its champions: their faces, and its name where it has one
    // (never "not saved" beside the faces).
    colOf(
      t,
      "book.colTeam",
      null,
      (r) => (
        <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.wrap, minWidth: 0 }}>
          <FaceStrip
            champs={r.champs.map((typeId) => ({
              typeId,
              name: props.heroOf(typeId)?.name ?? null,
            }))}
            count={r.champs.length}
            // Every row as wide as the biggest team: the names stand in one
            // column.
            reserve={widest}
            // Her builds in THIS team's battles, as a team row on the Arena
            // page reads them; a Live Arena team (an app team id) by who fought.
            sourceOf={metSourceOf("ours", {
              ...props.scope,
              ...(Number.isFinite(Number(r.teamKey))
                ? { teamId: Number(r.teamKey) }
                : { comp: r.champs }),
            })}
          />
          {r.teamName && (
            <Box data-col-name="" sx={{ minWidth: 0 }}>
              <TruncatedText variant="body" text={r.teamName} />
            </Box>
          )}
        </Stack>
      ),
      (r) => r.teamName,
    ),
    colOf(
      t,
      "book.colG",
      "book.colGTip",
      (r) => String(r.g),
      (r) => r.g,
    ),
    colOf(
      t,
      "book.colW",
      "book.colWTip",
      (r) => String(r.w),
      (r) => r.w,
    ),
    colOf(
      t,
      "book.colL",
      "book.colLTip",
      (r) => String(r.l),
      (r) => r.l,
    ),
    colOf(
      t,
      "book.colPct",
      "book.colPctTip",
      (r) => pctText(r.pct),
      (r) => r.pct,
    ),
    colOf(
      t,
      "book.colStreak",
      "book.colStreakTip",
      (r) => streakText(t, r.streak),
      (r) => streakRank(r.streak),
    ),
    colOf(
      t,
      "book.colLast10",
      "book.colLast10Tip",
      (r) => wltText(t, r.last10),
      (r) => r.last10.pct,
    ),
    ...(props.live
      ? [
          colOf<StandingRow>(
            t,
            "book.colFirst",
            "book.colFirstTip",
            (r) => wltText(t, r.first),
            (r) => r.first.pct,
          ),
          colOf<StandingRow>(
            t,
            "book.colSecond",
            "book.colSecondTip",
            (r) => wltText(t, r.second),
            (r) => r.second.pct,
          ),
        ]
      : []),
    colOf(
      t,
      "book.colPoints",
      "book.colPointsTip",
      (r) => signed(r.points),
      (r) => r.points,
    ),
    colOf(
      t,
      "book.colDamage",
      "book.colDamageTip",
      (r) => (r.dmgPerGame == null ? NO_VALUE : signed(r.dmgPerGame)),
      (r) => r.dmgPerGame,
    ),
    ...(props.live
      ? [
          colOf<StandingRow>(
            t,
            "book.colLength",
            "book.colLengthTip",
            (r) => (r.meanMs == null ? NO_VALUE : spanLabel(t, r.meanMs)),
            (r) => r.meanMs,
          ),
        ]
      : []),
  ];
  // A few teams as tall as they are, never past the window.
  return <StatTable cap cols={cols} rows={props.rows} rowKey={(r) => r.teamKey} />;
}

const GROUP_KEY: Record<Split["group"], I18nKey> = {
  draft: "book.splitDraft",
  hour: "book.splitHour",
  points: "book.splitPoints",
  leader: "book.splitLeader",
  length: "book.splitLength",
  after: "book.splitAfter",
};

function splitName(t: TranslateFn, s: Split, heroOf: HeroOf): string {
  switch (s.group) {
    case "draft":
      return t(s.key === "first" ? "book.weFirst" : "book.weSecond");
    case "hour": {
      // A two-hour bucket of the UTC day; the last one ends at 00:00.
      const h = Number(s.key);
      // In the user's own clock format, read on the UTC day the game buckets
      // by: the hour alone, so every bucket's name has one width.
      const clock = (x: number) => whenHour(Date.UTC(2000, 0, 1, x % 24), "UTC");
      return t("book.hours", { from: clock(h), to: clock(h + 2) });
    }
    case "points":
      return t(s.key === "more" ? "book.theyMore" : "book.theyFewer");
    case "leader":
      return heroOf(Number(s.key))?.name ?? t("arena.champGone");
    case "length":
      return t(s.key === "short" ? "book.short" : s.key === "mid" ? "book.mid" : "book.long");
    case "after":
      return t(s.key === "loss" ? "book.afterLoss" : "book.afterWin");
  }
}

function Splits(props: { cuts: Split[]; heroOf: HeroOf }) {
  const t = useT();
  const pts = (s: Split) => s.games.reduce((x, g) => x + g.points, 0) / s.games.length;
  const cols: Col<Split>[] = [
    colOf(t, "book.colSplit", null, (s) =>
      // An hour is a figure: mono digits, so the hours stand at one width.
      s.group === "hour" ? (
        <Typography variant="body" sx={{ ...NUM, textAlign: "left", whiteSpace: "nowrap" }}>
          {splitName(t, s, props.heroOf)}
        </Typography>
      ) : (
        splitName(t, s, props.heroOf)
      ),
    ),
    colOf(
      t,
      "book.colG",
      "book.colGTip",
      (s) => String(s.games.length),
      (s) => s.games.length,
    ),
    colOf(
      t,
      "book.colRecord",
      "book.colRecordTip",
      (s) => wltText(t, wlt(s.games)),
      (s) => wlt(s.games).w,
    ),
    colOf(
      t,
      "book.colPct",
      "book.colPctTip",
      (s) => pctText(wlt(s.games).pct),
      (s) => wlt(s.games).pct,
    ),
    colOf(t, "book.colPerBattle", "book.colPerBattleTip", (s) => signed(pts(s)), pts),
  ];
  return (
    <StatTable
      cols={cols}
      rows={props.cuts}
      rowKey={(s) => `${s.group}|${s.key}`}
      groupOf={(s) => ({ key: s.group, label: t(GROUP_KEY[s.group]) })}
    />
  );
}
/** The season game by game, in two panels over one row of games: points so
 *  far above, the last ten's share won below — two measures, two scales,
 *  never one plot. A game's column answers its hover. */
function SeasonChart(props: { games: Game[] }) {
  const t = useT();
  const { points, last10 } = seasonLine(props.games);
  // The chart is drawn at the width its card gives it, never
  // scaled — its axis words keep their size on a phone, and it fills a wide
  // card.
  const [boxRef, boxW] = useBoxWidth();
  const { chartH: H, chartPad: P, chartPadY: PY } = CONTROLS.arena;
  const W = boxW > 0 ? boxW : CONTROLS.arena.chartW;
  const axisFont = CONTROLS.arena.axisFont;
  const n = points.length;
  const x = (i: number) => P + (i * (W - 2 * P)) / Math.max(1, n - 1);
  const lo = Math.min(0, ...points);
  const hi = Math.max(1, ...points);
  // Panel one: points; panel two, under it: the share 0–1.
  const yPts = (v: number) => H - PY - ((v - lo) / (hi - lo)) * (H - 2 * PY);
  const yPct = (v: number) => 2 * H - PY - v * (H - 2 * PY);
  const path = (ys: number[], y: (v: number) => number) =>
    ys.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
  const ink = PALETTE_VAR.textSecondary;
  const rule = (y: number, label: string) => (
    <g key={label + y}>
      <line
        x1={P}
        x2={W - P}
        y1={y}
        y2={y}
        stroke={PALETTE_VAR.divider}
        strokeWidth={CONTROLS.hairline}
      />
      <text
        x={P - CONTROLS.arena.chartDot}
        y={y}
        textAnchor="end"
        dominantBaseline="middle"
        fill={ink}
        fontSize={axisFont}
      >
        {label}
      </text>
    </g>
  );
  const colW = (W - 2 * P) / Math.max(1, n - 1);
  return (
    <Stack ref={boxRef} spacing={CONTROLS.gap.wrap}>
      <Typography variant="hint">{t("book.chartHint")}</Typography>
      <Box
        component="svg"
        viewBox={`0 0 ${W} ${2 * H}`}
        role="img"
        aria-label={t("book.chart")}
        sx={{ width: W, maxWidth: "100%", height: "auto", display: "block" }}
      >
        {rule(yPts(hi), signed(hi))}
        {rule(yPts(0), "0")}
        {rule(yPct(1), pctText(1))}
        {rule(yPct(0.5), pctText(0.5))}
        {rule(yPct(0), pctText(0))}
        <path d={path(points, yPts)} fill="none" stroke={PALETTE_VAR.primary} strokeWidth={2} />
        <path d={path(last10, yPct)} fill="none" stroke={PALETTE_VAR.primary} strokeWidth={2} />
        {props.games.map((_, i) => (
          <IconLabel
            key={i}
            bare
            label={t("book.chartPoint", {
              n: i + 1,
              points: signed(points[i]!),
              pct: pctText(last10[i]!),
            })}
          >
            <rect
              x={x(i) - colW / 2}
              y={0}
              width={colW}
              height={2 * H}
              fill={withAlpha(PALETTE_VAR.primary, 0)}
            />
          </IconLabel>
        ))}
      </Box>
    </Stack>
  );
}

// ── Champions ────────────────────────────────────────────────────────────

/** Our champions' columns whose best cell wears the mark, and which way is
 *  best. A column whose best is a matter of taste (turns, damage taken, the
 *  pick's number) has none. */
const BEST_COL: Partial<Record<I18nKey, "high" | "low">> = {
  "book.colDrafted": "high",
  "book.colTheyBanned": "high",
  "book.colG": "high",
  "book.colRecord": "high",
  "book.colPct": "high",
  "book.colPlusMinus": "high",
  "book.colLed": "high",
  "book.colLedPct": "high",
  "book.colDealt": "high",
  "book.colHealed": "high",
  "book.colKills": "high",
  "book.colDied": "low",
  "book.colTop": "high",
};

export function ChampionsTab(props: BookProps & { /** The side it opens on. */ side?: Side }) {
  const t = useT();
  const gs = useGames(props);
  const [side, setSide] = useState<Side>(props.side ?? "ours");
  const [per, setPer] = useState<"battle" | "total">("battle");
  // A champion by name, above either side's table.
  const [query, setQuery] = useState("");
  const fold = useFold();
  const { phone } = useWindowShape();
  const ours = side === "ours";
  const lines = useMemo(() => champLines(gs, ours), [gs, ours]);
  const scope = pageScope(props.kind, props.period, useNowMs());
  // Their champion's menu bans her in a Live Arena team.
  const banMenu = useLiveBanMenu();
  if (!gs.length) return <Typography variant="hint">{t("arena.empty")}</Typography>;
  // A face: her average over the Period on the side she stands — the
  // builds she wore (ours) or was met with (theirs). The best answers on
  // their side are ours (`of`).
  const face = (typeId: number, name: string | null, of: Side = side) => (
    <ChampFace
      champ={{ typeId }}
      name={name ?? ""}
      source={{ k: "met", side: of, typeId, scope }}
      inRow="hold"
    >
      <Box
        component="span"
        sx={{ display: "inline-flex" }}
        {...(of === "theirs" ? banMenu.bind(typeId, name ?? "") : {})}
      >
        <Face typeId={typeId} name={name} />
      </Box>
    </ChampFace>
  );
  const drafted = gs.filter((g) => g.b.draft).length;
  const each = (v: number, l: ChampLine) =>
    per === "total" ? grouped(v) : l.fought ? grouped(Math.round(v / l.fought)) : NO_VALUE;
  const tenth = (v: number, l: ChampLine) =>
    per === "total" ? grouped(v) : l.fought ? fixed(v / l.fought, 1) : NO_VALUE;
  type C = Col<ChampLine>;
  const c = (key: I18nKey, tip: I18nKey, cell: C["cell"], sort: C["sort"]): C =>
    colOf(t, key, tip, cell, sort);
  const perOf = (v: number, l: ChampLine) => (per === "total" ? v : l.fought ? v / l.fought : null);
  const draftCols: C[] = !drafted
    ? []
    : ours
      ? [
          c(
            "book.colDrafted",
            "book.colDraftedTip",
            (l) => String(l.drafted),
            (l) => l.drafted,
          ),
          c(
            "book.colPickNo",
            "book.colPickNoTip",
            (l) => (l.meanPick == null ? NO_VALUE : fixed(l.meanPick, 1)),
            (l) => l.meanPick,
          ),
          c(
            "book.colTheyBanned",
            "book.colTheyBannedTip",
            (l) => String(l.banned),
            (l) => l.banned,
          ),
        ]
      : [
          c(
            "book.colPickRate",
            "book.colPickRateTip",
            (l) => `${Math.round((100 * l.drafted) / drafted)}%`,
            (l) => l.drafted,
          ),
          c(
            "book.colFirstPick",
            "book.colFirstPickTip",
            (l) => String(l.firstPick),
            (l) => l.firstPick,
          ),
          c(
            "book.colWeBanned",
            "book.colWeBannedTip",
            (l) => String(l.banned),
            (l) => l.banned,
          ),
          c(
            "book.colAfterBan",
            "book.colAfterBanTip",
            (l) => pctText(l.bannedRec.pct),
            (l) => l.bannedRec.pct,
          ),
        ];
  const ledCols: C[] = drafted
    ? [
        c(
          "book.colLed",
          "book.colLedTip",
          (l) => String(l.led.g),
          (l) => l.led.g,
        ),
        c(
          "book.colLedPct",
          "book.colLedPctTip",
          (l) => pctText(l.led.pct),
          (l) => l.led.pct,
        ),
      ]
    : [];
  const answers = new Map(
    ours ? [] : lines.map((l) => [l.typeId, bestAnswer(gs, l.typeId)] as const),
  );
  const nameCol: C = colOf(
    t,
    "book.colChamp",
    null,
    (l) => {
      const name = champName(props.heroOf, l.typeId);
      return (
        <Stack
          direction="row"
          spacing={CONTROLS.gap.wrap}
          sx={{ alignItems: "center", minWidth: 0 }}
        >
          {face(l.typeId, name)}
          {/* (`data-col-name`: what the pinned column drops where that
              brings one more column into view.) */}
          <Box data-col-name="" sx={{ minWidth: 0 }}>
            <TruncatedText variant="body" text={name ?? t("arena.champGone")} />
          </Box>
        </Stack>
      );
    },
    (l) => champName(props.heroOf, l.typeId),
  );
  const cols: C[] = ours
    ? [
        nameCol,
        ...draftCols,
        c(
          "book.colG",
          "book.colGTip",
          (l) => String(l.g),
          (l) => l.g,
        ),
        c(
          "book.colRecord",
          "book.colRecordTip",
          (l) => wltText(t, l),
          (l) => l.w,
        ),
        c(
          "book.colPct",
          "book.colPctTip",
          (l) => pctText(l.pct),
          (l) => l.pct,
        ),
        c(
          "book.colPlusMinus",
          "book.colPlusMinusTip",
          (l) => signed(l.points),
          (l) => l.points,
        ),
        ...ledCols,
        c(
          "book.colDealt",
          "book.colDealtTip",
          (l) => each(l.dealt, l),
          (l) => perOf(l.dealt, l),
        ),
        c(
          "book.colHealed",
          "book.colHealedTip",
          (l) => each(l.healed, l),
          (l) => perOf(l.healed, l),
        ),
        c(
          "book.colTaken",
          "book.colTakenTip",
          (l) => each(l.taken, l),
          (l) => perOf(l.taken, l),
        ),
        c(
          "book.colTurns",
          "book.colTurnsTip",
          (l) => tenth(l.turns, l),
          (l) => perOf(l.turns, l),
        ),
        c(
          "book.colKills",
          "book.colKillsTip",
          (l) => tenth(l.kills, l),
          (l) => perOf(l.kills, l),
        ),
        c(
          "book.colDied",
          "book.colDiedTip",
          (l) =>
            per === "total"
              ? String(l.deaths)
              : l.fought
                ? `${Math.round((100 * l.deaths) / l.fought)}%`
                : NO_VALUE,
          (l) => perOf(l.deaths, l),
        ),
        c(
          "book.colTop",
          "book.colTopTip",
          (l) => String(l.top),
          (l) => l.top,
        ),
      ]
    : [
        nameCol,
        c(
          "book.colMet",
          "book.colMetTip",
          (l) => String(l.g),
          (l) => l.g,
        ),
        ...draftCols,
        c(
          "book.colWeWon",
          "book.colWeWonTip",
          (l) => wltText(t, l),
          (l) => l.w,
        ),
        c(
          "book.colPct",
          "book.colPctTip",
          (l) => pctText(l.pct),
          (l) => l.pct,
        ),
        c(
          "book.colTheirDealt",
          "book.colTheirDealtTip",
          (l) => each(l.dealt, l),
          (l) => perOf(l.dealt, l),
        ),
        ...(drafted
          ? [
              c(
                "book.colTheyLed",
                "book.colTheyLedTip",
                (l) => String(l.led.g),
                (l) => l.led.g,
              ),
            ]
          : []),
        {
          ...c(
            "book.colAnswer",
            "book.colAnswerTip",
            (l) => {
              const a = answers.get(l.typeId);
              if (!a) return <TruncatedText variant="hint" text={t("book.answerNone")} />;
              const name = champName(props.heroOf, a.typeId);
              return (
                <Stack
                  direction="row"
                  spacing={CONTROLS.gap.wrap}
                  sx={{ alignItems: "center", minWidth: 0 }}
                >
                  {face(a.typeId, name, "ours")}
                  <TruncatedText variant="body" text={name ?? t("arena.champGone")} />
                </Stack>
              );
            },
            (l) => {
              const a = answers.get(l.typeId);
              return a ? champName(props.heroOf, a.typeId) : null;
            },
          ),
          words: true,
        },
        c(
          "book.colAnswerPct",
          "book.colAnswerPctTip",
          (l) => {
            const a = answers.get(l.typeId);
            return a ? pctText(a.rec.pct) : NO_VALUE;
          },
          (l) => answers.get(l.typeId)?.rec.pct ?? null,
        ),
        c(
          "book.colAnswerG",
          "book.colAnswerGTip",
          (l) => String(answers.get(l.typeId)?.rec.g ?? NO_VALUE),
          (l) => answers.get(l.typeId)?.rec.g ?? null,
        ),
      ];
  const sorted = [...lines].sort((a, z) => (ours ? z.points - a.points : z.g - a.g) || z.g - a.g);
  const q = fold(query.trim());
  const shownLines = q
    ? sorted.filter((l) => {
        const h = props.heroOf(l.typeId);
        return champHit(q, fold, { names: [h?.name, h?.shortName], typeId: l.typeId });
      })
    : sorted;
  const pickers = (
    <>
      <ValueRow
        label={t("book.side")}
        value={side}
        onChange={setSide}
        options={[
          { value: "ours", label: t("book.ours") },
          { value: "theirs", label: t("book.theirs") },
        ]}
      />
      <ValueRow
        label={t("book.per")}
        value={per}
        onChange={setPer}
        options={[
          { value: "battle", label: t("book.perOne") },
          { value: "total", label: t("book.perAll") },
        ]}
      />
    </>
  );
  return (
    <Stack spacing={CONTROLS.gap.section}>
      {/* A phone folds the two pickers into one summary row. */}
      {phone ? (
        <PickerSummary
          heading={t("book.pickers")}
          summary={`${t(ours ? "book.ours" : "book.theirs")} · ${t(per === "battle" ? "book.perOne" : "book.perAll")}`}
        >
          {pickers}
        </PickerSummary>
      ) : (
        <Stack direction="row" sx={{ gap: CONTROLS.gap.section, flexWrap: "wrap" }}>
          {pickers}
        </Stack>
      )}
      <Card
        title={t(ours ? "book.ourChamps" : "book.theirChamps")}
        // The search: the card's head, pinned with its title.
        head={
          <SearchField
            placeholder={t("arena.findChamp")}
            value={query}
            onChange={setQuery}
            fullWidth
          />
        }
      >
        {/* "Nothing matches" answers a search; with none typed the table
            stands, empty or not, as it did before the search. */}
        {q && shownLines.length === 0 ? (
          <Typography variant="hint">{t("common.noMatch")}</Typography>
        ) : (
          <StatTable
            cols={ours ? cols.map((x) => ({ ...x, best: BEST_COL[x.id as I18nKey] })) : cols}
            rows={shownLines}
            rowKey={(l) => l.typeId}
            // The best of each column among the champions with enough battles
            // (`CONTROLS.arena.bestMinGames`).
            bestAmong={ours ? (l) => l.g >= CONTROLS.arena.bestMinGames : undefined}
          />
        )}
      </Card>
      {banMenu.menu}
    </Stack>
  );
}

// ── Head to head ─────────────────────────────────────────────────────────

/** How many of our champions the duo grid crosses: the most played. */
const DUO_CHAMPS = 8;

const RECORD_KEY: Record<BookRecord["k"], I18nKey> = {
  longestWin: "book.recLongestWin",
  fastestWin: "book.recFastestWin",
  longestBattle: "book.recLongestBattle",
  mostDealt: "book.recMostDealt",
  mostHealed: "book.recMostHealed",
  bestDay: "book.recBestDay",
  mostPointsDay: "book.recMostPointsDay",
};

/** A colour around `all`, our own rate: above it in the primary colour,
 *  below it in the warning one, stronger the further off. */
const shadeOf = (all: number) => (p: number | null) =>
  p == null
    ? "transparent"
    : withAlpha(
        p >= all ? PALETTE_VAR.primary : PALETTE_VAR.warning,
        Math.min(0.7, Math.abs(p - all) * 3 + 0.08),
      );

/** What a card of the tab reads: the games, and the averages its faces show. */
type MetCardProps = { games: Game[]; scope: MetScope; heroOf: HeroOf };

const facesOf = (heroOf: HeroOf, ids: number[]) =>
  ids.map((typeId) => ({ typeId, name: champName(heroOf, typeId) }));

export function HeadToHeadTab(props: BookProps) {
  const t = useT();
  const now = useNowMs();
  const gs = useGames(props);
  const { phone } = useWindowShape();
  const [box, width] = useBoxWidth();
  if (!gs.length) return <Typography variant="hint">{t("arena.empty")}</Typography>;
  // A face's card: her average over the Period, in the narrowest group she
  // stands in here (scope rule).
  const card: MetCardProps = {
    games: gs,
    scope: pageScope(props.kind, props.period, now),
    heroOf: props.heroOf,
  };
  const most = mostPlayed(gs);
  // TWO COLUMNS that each stack their cards, so a short card leaves no hole
  // beside a tall one: the duos and the teams on the left, the records, the
  // days and the enemies on the right.
  // Lists, not fragments: a column counts its cards (`ScrollColumn`).
  const left = [
    most.length > 1 && <DuosCard key="duos" {...card} most={most} />,
    <TeamsPlayedCard key="teams" {...card} />,
  ];
  const right = [
    <RecordsCard key="records" games={gs} heroOf={props.heroOf} />,
    <DaysCard key="days" games={gs} />,
    <MetAgainCard key="met" {...card} />,
  ];
  // Room for both side by side: each column scrolls on its own, a column of
  // one card inside that card (`docs/ui-rules.md`, "Each column scrolls on
  // its own"), and the tab never scrolls as a whole.
  if (!phone && width >= 2 * CONTROLS.arena.bookTableW)
    return (
      <Stack
        ref={box}
        direction="row"
        sx={{ ...FLEX_FILL, gap: CONTROLS.gap.section, "& > *": { flex: "1 1 0", minWidth: 0 } }}
      >
        <ScrollColumn keep="arena/headToHead/0" lane={0}>
          {left}
        </ScrollColumn>
        <ScrollColumn keep="arena/headToHead/1" lane={1}>
          {right}
        </ScrollColumn>
      </Stack>
    );
  // Narrower: a flow (`data-scroll-flow`), the columns under each other, and
  // the tab's box scrolls them, never a card (on a phone, the page).
  const col = (cards: ReactNode) => (
    <Stack
      spacing={CONTROLS.gap.section}
      sx={{ flex: `1 1 ${CONTROLS.arena.bookTableW}px`, minWidth: 0 }}
    >
      {cards}
    </Stack>
  );
  const flow = (
    <Stack direction="row" sx={CARD_ROW} data-scroll-flow="">
      {col(left)}
      {col(right)}
    </Stack>
  );
  return phone ? (
    flow
  ) : (
    <Box ref={box} sx={SCROLL_COLUMN}>
      {flow}
    </Box>
  );
}

/** Our most played champions, for the duo grid. */
export function mostPlayed(gs: Game[]): number[] {
  const fought = played(gs);
  return [...new Set(fought.flatMap((g) => g.ours))]
    .map((c) => ({ c, n: fought.filter((g) => g.ours.includes(c)).length }))
    .sort((a, z) => z.n - a.n)
    .slice(0, DUO_CHAMPS)
    .map((x) => x.c);
}

/** Every two of our most played champions, and the share won with both. */
export function DuosCard(props: MetCardProps & { most: number[] }) {
  const t = useT();
  const { games: gs, most } = props;
  const pairs = duos(gs);
  const shade = shadeOf(wlt(gs).pct ?? 0);
  const metOf = metSourceOf("ours", props.scope);
  const champ = (typeId: number) => champName(props.heroOf, typeId) ?? t("arena.champGone");
  return (
    <Card title={t("book.duos")}>
      <Stack spacing={CONTROLS.gap.wrap}>
        <Typography variant="hint">{t("book.duosHint")}</Typography>
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: `auto repeat(${most.length}, minmax(0, 1fr))`,
            gap: CONTROLS.hairline,
            alignItems: "center",
          }}
        >
          <Box />
          {most.map((c) => (
            <Box key={c} sx={{ display: "flex", justifyContent: "center" }}>
              <ChampFace
                champ={{ typeId: c }}
                name={champName(props.heroOf, c) ?? ""}
                source={metOf({ typeId: c })}
              >
                <Face typeId={c} name={champName(props.heroOf, c)} />
              </ChampFace>
            </Box>
          ))}
          {most.map((a) => (
            <Box key={a} sx={{ display: "contents" }}>
              <ChampFace
                champ={{ typeId: a }}
                name={champName(props.heroOf, a) ?? ""}
                source={metOf({ typeId: a })}
              >
                <Face typeId={a} name={champName(props.heroOf, a)} />
              </ChampFace>
              {most.map((b) => {
                const r = a === b ? undefined : pairs.get(duoKey(a, b));
                const cell = (
                  <Typography
                    variant="hint"
                    sx={{
                      ...NUM,
                      textAlign: "center",
                      bgcolor: shade(r?.pct ?? null),
                      py: CONTROLS.gap.wrap,
                    }}
                  >
                    {r ? pctText(r.pct) : ""}
                  </Typography>
                );
                return r ? (
                  <IconLabel
                    key={b}
                    bare
                    label={t("book.duoTip", {
                      a: champ(a),
                      b: champ(b),
                      pct: pctText(r.pct),
                      n: r.g,
                    })}
                  >
                    {cell}
                  </IconLabel>
                ) : (
                  <Box key={b}>{cell}</Box>
                );
              })}
            </Box>
          ))}
        </Box>
      </Stack>
    </Card>
  );
}

function RecordsCard(props: { games: Game[]; heroOf: HeroOf }) {
  const t = useT();
  const now = useNowMs();
  // A phone puts each record's name on a line of its own, its
  // value and day under it — beside them the name broke over two lines.
  const { phone } = useWindowShape();
  const recs = records(props.games);
  const champ = (typeId: number | undefined) =>
    (typeId != null && champName(props.heroOf, typeId)) || t("arena.champGone");
  const recValue = (r: BookRecord) => {
    switch (r.k) {
      case "longestWin":
        return t("book.streak", { out: t("book.outW"), n: r.value });
      case "fastestWin":
      case "longestBattle":
        return spanLabel(t, r.value);
      case "mostDealt":
      case "mostHealed":
        return `${grouped(r.value)} · ${champ(r.typeId)}`;
      case "bestDay":
        return t("book.wl", { w: r.w ?? 0, l: r.l ?? 0 });
      case "mostPointsDay":
        return signed(r.value);
    }
  };
  return (
    <Card title={t("book.records")}>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: phone ? "minmax(0, 1fr) auto" : "minmax(0, 1fr) repeat(2, auto)",
          columnGap: CONTROLS.gap.section,
          rowGap: CONTROLS.gap.wrap,
          alignItems: "center",
          overflowX: "auto",
        }}
      >
        {recs.map((r) => (
          <Box key={r.k} sx={{ display: "contents" }}>
            <Typography variant="hint" sx={phone ? { gridColumn: "1 / -1" } : undefined}>
              {t(RECORD_KEY[r.k])}
            </Typography>
            <Typography variant="body" sx={NUM}>
              {recValue(r)}
            </Typography>
            <WhenText ms={r.at.atMs} nowMs={now} sx={NUM} />
          </Box>
        ))}
      </Box>
    </Card>
  );
}

/** One square per game day, coloured by how far it was from the usual. */
export function DaysCard(props: { games: Game[] }) {
  const t = useT();
  const days = daily(props.games);
  const shade = shadeOf(wlt(props.games).pct ?? 0);
  return (
    <Card title={t("book.everyDay")}>
      <Stack spacing={CONTROLS.gap.wrap}>
        <Typography variant="hint">{t("book.everyDayHint")}</Typography>
        <Box sx={{ display: "flex", gap: CONTROLS.hairline, flexWrap: "wrap" }}>
          {days.map((d) => (
            <IconLabel
              key={d.dayMs}
              bare
              label={`${wltText(t, d.rec)} · ${signed(d.points)}`}
              detail={<WhenTip ms={d.games[0]!.atMs} />}
            >
              <Box
                sx={{
                  width: CONTROLS.moves.face,
                  height: CONTROLS.moves.face,
                  bgcolor: shade(d.rec.pct),
                  border: CONTROLS.hairline,
                  borderColor: "divider",
                }}
              />
            </IconLabel>
          ))}
        </Box>
      </Stack>
    </Card>
  );
}

/** The champions of ours that fought together, and their record. */
export function TeamsPlayedCard(props: MetCardProps) {
  const t = useT();
  const now = useNowMs();
  const teams = sides(props.games);
  const teamCols: Col<SideRow>[] = [
    colOf(t, "book.colChamps", null, (r) => (
      <FaceStrip
        champs={facesOf(props.heroOf, r.champs)}
        count={r.champs.length}
        // The builds this side wore, in its own games.
        sourceOf={metSourceOf("ours", { ...props.scope, comp: r.champs })}
      />
    )),
    colOf(
      t,
      "book.colG",
      "book.colGTip",
      (r) => String(r.g),
      (r) => r.g,
    ),
    colOf(
      t,
      "book.colRecord",
      "book.colRecordTip",
      (r) => wltText(t, r),
      (r) => r.w,
    ),
    colOf(
      t,
      "book.colPct",
      "book.colPctTip",
      (r) => pctText(r.pct),
      (r) => r.pct,
    ),
    colOf(
      t,
      "book.colPlusMinus",
      "book.colPlusMinusTip",
      (r) => signed(r.points),
      (r) => r.points,
    ),
    colOf(
      t,
      "book.colDamage",
      "book.colDamageTip",
      (r) => (r.dmg == null ? NO_VALUE : signed(r.dmg)),
      (r) => r.dmg,
    ),
    colOf(
      t,
      "book.colLast",
      "book.colLastTip",
      (r) => <WhenText ms={r.lastMs} nowMs={now} sx={NUM} />,
      (r) => r.lastMs,
      "hint",
    ),
  ];
  return (
    <Card title={t("book.teamsPlayed")}>
      <StatTable cap cols={teamCols} rows={teams} rowKey={(r) => r.champs.join()} />
    </Card>
  );
}

/** The enemies we met more than once, and our record against each. */
export function MetAgainCard(props: MetCardProps) {
  const t = useT();
  const now = useNowMs();
  const met = headToHead(props.games).filter((h) => h.g > 1);
  const metCols: Col<HeadToHead>[] = [
    colOf(
      t,
      "book.colEnemy",
      null,
      (h) => h.name,
      (h) => h.name,
    ),
    colOf(
      t,
      "book.colMet",
      "book.colMetEnemyTip",
      (h) => String(h.g),
      (h) => h.g,
    ),
    colOf(
      t,
      "book.colSeries",
      "book.colSeriesTip",
      (h) => wltText(t, h),
      (h) => h.pct,
    ),
    colOf(
      t,
      "book.colLast",
      "book.colLastResultTip",
      (h) => (
        <Typography variant="hint" sx={NUM}>
          {t(OUT_KEY[h.last.out])} · <WhenText ms={h.last.atMs} nowMs={now} />
        </Typography>
      ),
      (h) => h.last.atMs,
      "hint",
    ),
    colOf(t, "book.colTheirPicks", "book.colTheirPicksTip", (h) => {
      const picks = [...h.theirs.entries()].sort((a, z) => z[1] - a[1]).slice(0, 5);
      return (
        <FaceStrip
          champs={facesOf(
            props.heroOf,
            picks.map(([c]) => c),
          )}
          count={picks.length}
          // How THIS enemy builds them.
          sourceOf={metSourceOf("theirs", { ...props.scope, enemyId: h.enemyId })}
        />
      );
    }),
  ];
  return (
    <Card title={t("book.headToHead")}>
      {met.length ? (
        <StatTable cols={metCols} rows={met} rowKey={(h) => h.enemyId} />
      ) : (
        <Typography variant="hint">{t("book.metOnce")}</Typography>
      )}
    </Card>
  );
}

// ── One battle's draft, for its box score ────────────────────────────────

/** POWER, the one way every arena figure shows it: the glove and the
 *  number, which power it is in the hover (one
 *  symbol, no "team power" and "account power" spelled out). */
export function PowerValue(props: {
  value: number;
  of: "team" | "account";
  /** Inside a fact's value: its look, not the hint line's. */
  inFact?: boolean;
}) {
  const t = useT();
  const Power = MEANING_GLYPHS.power.Icon;
  // Inline TEXT, the glove sized to it and set on its baseline: a box of
  // its own would sit on the line by the icon's edge, not the text's.
  const body = (
    <>
      <Power color="action" sx={{ ...CONTROLS.inlineGlyph, mr: CONTROLS.gap.wrap }} />
      {grouped(props.value)}
    </>
  );
  return (
    <IconLabel bare label={t(props.of === "team" ? "book.teamPower" : "book.accountPower")}>
      {props.inFact ? (
        <Box component="span" sx={{ whiteSpace: "nowrap" }}>
          {body}
        </Box>
      ) : (
        <Typography component="span" variant="hint" sx={{ whiteSpace: "nowrap" }}>
          {body}
        </Typography>
      )}
    </IconLabel>
  );
}

/** A Live Arena battle's head: both sides' points before and after, how
 *  long it ran, who picked first. */
export function DraftHead(props: { b: ArenaBattle; d: DraftLog }) {
  const t = useT();
  const { b, d } = props;
  const after = (p: number | null, delta: number | null) =>
    p == null ? NO_VALUE : delta == null ? grouped(p) : `${grouped(p)} → ${grouped(p + delta)}`;
  return (
    <Stack direction="row" sx={{ gap: CONTROLS.gap.section, flexWrap: "wrap" }}>
      <Fact label={t("book.ourPoints")} value={after(d.us.points, b.points)} />
      <Fact label={t("book.theirPoints")} value={after(d.them.points, null)} />
      {d.them.seasonPoints != null && (
        <Fact label={t("book.theirSeason")} value={grouped(d.them.seasonPoints)} />
      )}
      {d.them.level != null && <Fact label={t("book.theirLevel")} value={d.them.level} />}
      {d.them.accountPower != null && (
        <Fact
          label={t("book.theirPower")}
          value={<PowerValue value={d.them.accountPower} of="account" inFact />}
        />
      )}
      {d.them.wins != null && d.them.losses != null && (
        <Fact
          label={t("book.theirRecord")}
          value={t("book.theirRecordValue", {
            w: d.them.wins,
            l: d.them.losses,
            sw: d.them.seasonWins ?? 0,
            sl: d.them.seasonLosses ?? 0,
          })}
        />
      )}
      {d.them.clan && (
        <Fact
          label={t("book.theirClan")}
          value={nameMarks(
            t("book.clan", {
              tag: d.them.clan.tag,
              name: markName(d.them.clan.name),
              level: d.them.clan.level ?? NO_VALUE,
              power: d.them.clan.power,
              rank: d.them.clan.rank,
            }),
          )}
        />
      )}
      {d.them.firstPlaces != null && (
        <Fact
          label={t("book.firstPlaces")}
          value={t("book.firstPlacesValue", {
            all: d.them.firstPlaces,
            season: d.them.firstPlacesSeason ?? 0,
          })}
        />
      )}
      {d.battleMs != null && <Fact label={t("book.tileLength")} value={spanLabel(t, d.battleMs)} />}
      {d.weFirst != null && (
        <Fact
          label={t("book.splitDraft")}
          value={t(d.weFirst ? "book.weFirst" : "book.weSecond")}
        />
      )}
    </Stack>
  );
}

type Step = DraftLog["steps"][number];

/** Every pick, ban and leader in the order made: whose, which champion, why
 *  (ours: the answer, the order, the roster, or the game), and how long the
 *  turn took. */
export function DraftSteps(props: {
  d: DraftLog;
  heroOf: HeroOf;
  /** The battle the draft made, and its builds (both sides, each as
   *  herself): a pick or a leader opens as she fought in it. */
  b: ArenaBattle;
  builds: readonly UnitBuild[];
  /** The page's Period, for a champion the battle kept nothing on. */
  sinceMs?: number | null;
}) {
  const t = useT();
  const { d } = props;
  const why = (s: Step) => {
    const by = s.by;
    if (!s.ours || !by) return "";
    if (by.k === "game") return t("book.byTheGame");
    if (by.k === "roster") return t("book.byRoster");
    if (by.k === "call") return t("book.byCall", { n: by.i + 1 });
    return t(
      s.kind === "pick"
        ? "book.byPickOrder"
        : s.kind === "ban"
          ? "book.byBanOrder"
          : "book.byLeadOrder",
      { n: by.i + 1 },
    );
  };
  let pick = 0;
  // Tiles in the order made, as many to a line as fit, each ONE line: a
  // draft of fourteen steps takes a few short lines, so the battle's tables
  // under it stay in view.
  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: `repeat(auto-fill, minmax(${CONTROLS.arena.draftStepMin}px, 1fr))`,
        gap: CONTROLS.gap.wrap,
      }}
    >
      {d.steps.map((s, i) => {
        const name = s.typeId == null ? null : champName(props.heroOf, s.typeId);
        const took = i ? s.atMs - d.steps[i - 1]!.atMs : s.atMs;
        const side = s.ours ? SIDE_COLOR.ours : SIDE_COLOR.theirs;
        // Whose champion: a pick or a leader is the stepper's, a ban the
        // other side's. A ban never fought, so it has no build here.
        const hers = s.kind === "ban" ? !s.ours : s.ours;
        const at = s.typeId;
        const build =
          s.kind === "ban" || at == null
            ? undefined
            : props.builds.find(
                (u) =>
                  u.ally === hers &&
                  (hers && s.heroId
                    ? u.heroId === s.heroId
                    : baseTypeId(u.typeId) === baseTypeId(at)),
              );
        return (
          <Stack
            key={i}
            direction="row"
            data-testid="draft-step"
            sx={{
              alignItems: "center",
              gap: CONTROLS.gap.toolbar,
              minWidth: 0,
              pl: CONTROLS.gap.wrap,
              borderLeft: CONTROLS.hairline,
              borderColor: side,
            }}
          >
            <Typography
              variant="hint"
              sx={{
                ...NUM,
                minWidth: CONTROLS.arena.draftStepNum,
                flexShrink: 0,
                display: "inline-flex",
                justifyContent: "flex-end",
              }}
            >
              {s.kind === "pick" ? ++pick : <StepMarkLabeled kind={s.kind} />}
            </Typography>
            {s.typeId != null ? (
              // Ours carries her copy (`heroId`): her menu.
              <ChampFace
                champ={{ id: hers ? s.heroId : 0, typeId: s.typeId }}
                name={name ?? ""}
                source={battleFace(
                  build,
                  s.typeId,
                  hers ? "ours" : "theirs",
                  props.b.kind,
                  props.sinceMs,
                )}
              >
                <Face typeId={s.typeId} name={name} />
              </ChampFace>
            ) : (
              <Box />
            )}
            {/* One line: the name shrinks; the marks and the seconds never
                do. */}
            <TruncatedText
              variant="body"
              text={name ?? t("arena.champGone")}
              sx={{ minWidth: 0, flexShrink: 1 }}
            />
            <SideMark ours={s.ours} />
            <Typography variant="hint" sx={{ ...NUM, flexShrink: 0 }}>
              {spanLabel(t, took)}
            </Typography>
            {s.ours && s.by && <SourceMark by={s.by} words={why(s)} />}
          </Stack>
        );
      })}
    </Box>
  );
}

// The Moves card's stats fold: what the battle adds up to per champion —
// so far, or where the moves played ahead end, one at a time (never the two side by side) — each champion opening into its
// skills, and the facts a place keeps beside the board: a Chimera's trials
// (and the turn each landed), a Hydra's devoured champions (and the turn
// each was taken).

import { fixed } from "./i18n/locale";
import { ChampFace } from "./champFaceParts";
import { useEffect, useMemo, useRef, type MouseEvent } from "react";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import ChevronRightRounded from "@mui/icons-material/ChevronRightRounded";
import ExpandMoreRounded from "@mui/icons-material/ExpandMoreRounded";
import GpsFixedRounded from "@mui/icons-material/GpsFixedRounded";
import ShieldRounded from "@mui/icons-material/ShieldRounded";
import type { BattleUnit, HistoryEntry, TurnMeta } from "./api";
import {
  foldRows,
  HoverCard,
  IconLabel,
  TruncatedText,
  useControlMenus,
  ViewTabs,
  Explainer,
  markName,
} from "./components";
import { TURN_ICON } from "./condChips";
import gameSurface from "./gameSurface";
import { useT, type TranslateFn } from "./i18n";
import {
  Face,
  landedPct,
  moveTotals,
  OTHER_LINE,
  perCast,
  skillBreakdown,
  skillLines,
  unitKey,
  type UnitBreakdown,
} from "./moveList";
import { TRIAL_FORM_LABEL, TRIAL_TIER_LABEL, type TrialState } from "./plans";
import { fmtNum, kitSkills, shortName } from "./stats";
import { CONTROLS, NO_VALUE, TABULAR } from "./theme";
import { useSessionState } from "./uiSession";

/** The figures' face: the UI face's even digits, as every
 *  other table of the app sets its numbers. */
const NUM = { ...TABULAR, textAlign: "right" } as const;
const MARK = { fontSize: CONTROLS.moves.tmGlyph, flexShrink: 0 } as const;
/** A row of the table that stays in view while it scrolls — its column
 *  heads (top) and its total (bottom), on the card's own paper. */
const PINNED_ROW = {
  gridColumn: "1 / -1",
  display: "grid",
  gridTemplateColumns: "subgrid",
  alignItems: "center",
  position: "sticky",
  zIndex: 1,
  bgcolor: "background.paper",
} as const;

/** How often each unit fell (by its key: a mirror fight's two Androcs are
 *  two), counted ONCE over a list rather than re-scanned per champion — this
 *  card asked it four times for every unit on the board, each a full walk of
 *  the fight's whole history. */
function deathCounts(rows: HistoryEntry[] | null): Map<string, number> {
  const n = new Map<string, number>();
  for (const e of rows ?? []) {
    for (const d of e.deaths) {
      const k = unitKey(d.ownerId, d.id);
      n.set(k, (n.get(k) ?? 0) + 1);
    }
  }
  return n;
}

type StatsView = "done" | "ahead";

/** Turn meter each of ours gave the others of ours over `rows`, in turns
 *  (a full bar, SSOT `turnMeterMax`, is one turn; was the support worth its
 *  slot?). A boost is credited to whoever the game names as its producer,
 *  else to the row's actor (a recording older than the producer); the
 *  actor's own bar is the turn itself and never in the row. */
export function turnMeterGiven(
  rows: readonly HistoryEntry[] | null,
  ours: ReadonlySet<string>,
): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of rows ?? [])
    for (const d of e.deltas) {
      if (d.turnMeter <= 0) continue;
      const target = unitKey(d.ownerId, d.id);
      const by =
        d.byId != null && d.byOwnerId != null
          ? unitKey(d.byOwnerId, d.byId)
          : unitKey(e.actorOwnerId, e.actorId);
      if (by === target || !ours.has(by) || !ours.has(target)) continue;
      out.set(by, (out.get(by) ?? 0) + d.turnMeter / gameSurface.battle.combat.turnMeterMax);
    }
  return out;
}

/** A unit's skill lines: the kit its rows carried, else its own. */
function linesOf(u: BattleUnit, b: UnitBreakdown | undefined) {
  if (!b) return [];
  return skillLines(b, b.kit.length ? b.kit : kitSkills(u).map((s) => [s.type_id, s.name]));
}

export function BattleStats({
  units,
  history,
  upTo,
  ahead,
  soFar,
  trials,
  trialsAhead,
  timeline,
  stateKey,
  playing,
}: {
  /** The champions the totals are listed for — our side, in board order. */
  units: BattleUnit[];
  /** The moves that LANDED. */
  history: HistoryEntry[];
  /** Those behind the landed turn on screen, where one is picked: what So
   *  far then counts (`rowsUpTo`). */
  upTo?: HistoryEntry[] | null;
  /** The moves played ahead, when a roll-out stands; null otherwise. Played
   *  ahead adds them ALL to what landed: the battle where the play-ahead
   *  ends, whatever row is picked. */
  ahead: HistoryEntry[] | null;
  /** The moves played ahead that So far counts too — those up to the row
   *  picked in the list; absent = none picked, So far is what landed. So far
   *  then wears the play-ahead's accent: part of it has not happened. */
  soFar?: HistoryEntry[] | null;
  trials: TrialState | null;
  /** The trials as the moves played ahead would leave them; null without. */
  trialsAhead: TrialState | null;
  timeline: TurnMeta[];
  /** Whose fold this is — its view and its open rows are kept per surface
   *  (`useSessionState`), so the Battle page and the plan tab never share. */
  stateKey: string;
  /** The host's "play ahead after each turn" switch (`useAheadSettings`).
   *  Handed down, never read here: `useSessionState` does not sync two
   *  mounted readers, so a second read would miss the flip it watches for. */
  playing: boolean;
}) {
  const t = useT();
  // null = no tab picked yet this session: the
  // moves played ahead then lead wherever there are any.
  const [picked, setPicked] = useSessionState<StatsView | null>(
    `${stateKey}:statsView`,
    () => null,
  );
  const [open, setOpen] = useSessionState<string[]>(`${stateKey}:statsOpen`, () => []);
  // Switching play ahead ON shows what it plays. The
  // SWITCH, not its rows: an ask between two turns leaves the rows empty
  // for a moment, and that must not undo a "So far" picked meanwhile.
  const wasPlayingRef = useRef(playing);
  useEffect(() => {
    if (playing && !wasPlayingRef.current) setPicked("ahead");
    wasPlayingRef.current = playing;
  }, [playing, setPicked]);
  // The view a pick names, where it can be shown: nothing played ahead is
  // the battle so far; nothing landed yet (the plan tab's card, a fight's
  // first turn) is what is played ahead.
  const wanted = picked ?? (ahead ? "ahead" : "done");
  const soFarRows = useMemo(
    () => upTo ?? (soFar?.length ? [...history, ...soFar] : history),
    [history, soFar, upTo],
  );
  const endRows = useMemo(() => (ahead ? [...history, ...ahead] : null), [history, ahead]);
  const view: StatsView =
    wanted === "ahead" && ahead ? "ahead" : soFarRows.length || !ahead ? "done" : "ahead";
  const rows = view === "ahead" ? endRows : soFarRows;
  // This card sits under a page that re-renders on the fight's own beat, so
  // every walk of the rows here runs once a second for as long as the fight
  // lasts — and the history is the whole fight.
  const totals = useMemo(() => (rows ? moveTotals(rows) : null), [rows]);
  const split = useMemo(() => (rows ? skillBreakdown(rows) : null), [rows]);
  const deaths = useMemo(() => deathCounts(rows), [rows]);
  const tm = useMemo(
    () => turnMeterGiven(rows, new Set(units.map((u) => unitKey(u.owner_id, u.id)))),
    [rows, units],
  );
  const tmTotal = [...tm.values()].reduce((a, b) => a + b, 0);
  const tmText = (v: number) => (v > 0 ? `+${fixed(v, 1)}` : NO_VALUE);
  const of = (u: BattleUnit) => totals?.get(unitKey(u.owner_id, u.id)) ?? { dealt: 0, healed: 0 };
  const total = units.reduce(
    (acc, u) => ({
      dealt: acc.dealt + of(u).dealt,
      healed: acc.healed + of(u).healed,
    }),
    { dealt: 0, healed: 0 },
  );
  // The moves played ahead wear the accent, everywhere — So far too, while
  // it counts some up to a row picked.
  const tone = view === "ahead" || soFar?.length ? { color: "primary.main" } : {};
  const keys = units.map((u) => unitKey(u.owner_id, u.id));
  const isOpen = (k: string) => open.includes(k);
  // One champion, or — the Ctrl-click, and the menu's second row — all of
  // them, taking this one's new state.
  const toggle = (k: string, all: boolean) => {
    const next = !isOpen(k);
    setOpen((cur) => (all ? (next ? keys : []) : next ? [...cur, k] : cur.filter((x) => x !== k)));
  };
  const menus = useControlMenus();
  const devoured = timeline.flatMap((m) => (m.devoured ?? []).map((d) => ({ ...d, at: m })));
  return (
    <Stack
      spacing={CONTROLS.gap.wrap}
      sx={{ px: CONTROLS.pad.tight, pb: CONTROLS.gap.wrap, minHeight: 0, flex: "0 1 auto" }}
    >
      <ViewTabs<StatsView>
        sub
        ariaLabel={t("battle.statsViews")}
        value={view}
        onChange={setPicked}
        tabs={[
          {
            value: "done",
            label: t("battle.statsSoFar"),
            dead: soFarRows.length ? undefined : t("battle.statsSoFarNone"),
          },
          {
            value: "ahead",
            label: t("battle.statsAhead"),
            dead: ahead ? undefined : t("battle.statsAheadNone"),
          },
        ]}
      />
      <Stack data-testid="stats-scroll" spacing={CONTROLS.gap.wrap} sx={{ minHeight: 0 }}>
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: "auto 1fr auto auto auto",
            // One view at a time leaves the room for air between the figures.
            columnGap: CONTROLS.gap.toolbar,
            rowGap: 0,
            alignItems: "center",
          }}
        >
          <Box sx={{ ...PINNED_ROW, top: 0 }}>
            <Box />
            <Box />
            <Typography variant="hint" sx={{ ...NUM, ...tone }}>
              {t("battle.statsDealt")}
            </Typography>
            <Typography variant="hint" sx={{ ...NUM, ...tone }}>
              {t("battle.statsHealed")}
            </Typography>
            <Explainer tip={t("battle.statsTurnMeterTip")}>
              <Typography variant="hint" sx={{ ...NUM, ...tone }}>
                {t("battle.statsTurnMeter")}
              </Typography>
            </Explainer>
          </Box>
          {units.map((u) => {
            const k = unitKey(u.owner_id, u.id);
            const v = of(u);
            const b = split?.get(k);
            const lines = linesOf(u, b);
            const fell = deaths.get(k) ?? 0;
            const resisted = b?.resisted ?? 0;
            const expanded = isOpen(k);
            const click = (e: MouseEvent) => toggle(k, e.ctrlKey || e.metaKey);
            return (
              <Box key={k} sx={{ display: "contents" }}>
                <Box
                  data-testid="stats-unit"
                  role="button"
                  aria-expanded={expanded}
                  tabIndex={0}
                  onClick={click}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter" && e.key !== " ") return;
                    e.preventDefault();
                    toggle(k, e.ctrlKey || e.metaKey);
                  }}
                  {...menus.bind(
                    shortName(u),
                    foldRows(t, expanded, (all) => toggle(k, all)),
                  )}
                  sx={{
                    gridColumn: "1 / -1",
                    display: "grid",
                    gridTemplateColumns: "subgrid",
                    alignItems: "center",
                    cursor: "pointer",
                    borderRadius: CONTROLS.badgeRadius,
                    ...(expanded && { bgcolor: "action.selected" }),
                    "&:hover": { bgcolor: "action.hover" },
                    "&:focus-visible": {
                      outline: `${CONTROLS.focusRing}px solid`,
                      outlineColor: "primary.main",
                      outlineOffset: -CONTROLS.focusRing,
                    },
                  }}
                >
                  <ChampFace
                    champ={{ id: u.inventory_hero_id || undefined, typeId: u.type_id }}
                    name={u.name ?? shortName(u)}
                    // Only the row's own skill table: the damage this fight.
                    source={{ k: "noCard", why: "hostPlate" }}
                  >
                    <HoverCard content={<SkillPeek lines={lines} resisted={resisted} />}>
                      <Face typeId={u.type_id} name={u.name} />
                    </HoverCard>
                  </ChampFace>
                  <Stack
                    direction="row"
                    spacing={CONTROLS.gap.wrap}
                    sx={{ minWidth: 0, alignItems: "center" }}
                  >
                    {expanded ? (
                      <ExpandMoreRounded sx={{ ...MARK, color: "primary.main" }} />
                    ) : (
                      <ChevronRightRounded sx={{ ...MARK, color: "text.secondary" }} />
                    )}
                    <TruncatedText variant="hint" text={shortName(u)} />
                    {/* The same mark the move list puts on the fallen, with
                      how often. */}
                    {fell > 0 && (
                      <TruncatedText
                        variant="hint"
                        sx={{
                          color: view === "ahead" ? "primary.main" : "error.main",
                        }}
                        text={t("battle.statsDeaths", { n: fell })}
                      />
                    )}
                    {resisted > 0 && (
                      <IconLabel label={t("battle.statsResisted", { n: resisted })}>
                        <Stack
                          direction="row"
                          spacing={CONTROLS.moves.tmGap}
                          data-testid="stats-resisted"
                          sx={{
                            alignItems: "center",
                            color: "text.secondary",
                            ...tone,
                          }}
                        >
                          <ShieldRounded sx={MARK} />
                          <Typography variant="hint" noWrap sx={{ ...NUM, color: "inherit" }}>
                            {resisted}
                          </Typography>
                        </Stack>
                      </IconLabel>
                    )}
                  </Stack>
                  <Typography variant="hint" sx={{ ...NUM, ...tone }}>
                    {fmtNum(v.dealt)}
                  </Typography>
                  <Typography variant="hint" sx={{ ...NUM, ...tone }}>
                    {fmtNum(v.healed)}
                  </Typography>
                  <Typography
                    variant="hint"
                    data-testid="stats-turn-meter"
                    sx={{ ...NUM, ...tone, ...(tm.get(k) ? null : { color: "text.disabled" }) }}
                  >
                    {tmText(tm.get(k) ?? 0)}
                  </Typography>
                </Box>
                {expanded &&
                  lines.map(({ line, slot, name, altStart }) => {
                    const each = perCast(line);
                    const pct = landedPct(line);
                    return (
                      <Box key={line.skillTypeId} sx={{ display: "contents" }}>
                        {altStart && (
                          <TruncatedText
                            variant="hint"
                            sx={{ gridColumn: "2 / -1", color: "text.secondary" }}
                            text={t("battle.statsAltForm")}
                          />
                        )}
                        <Box
                          data-testid="stats-skill"
                          sx={{
                            gridColumn: "1 / -1",
                            display: "grid",
                            gridTemplateColumns: "subgrid",
                            alignItems: "center",
                          }}
                        >
                          <IconLabel
                            label={
                              line.skillTypeId === OTHER_LINE
                                ? t("battle.statsOther")
                                : (name ?? slot)
                            }
                          >
                            <Typography
                              variant="label"
                              noWrap
                              sx={{
                                ...NUM,
                                textAlign: "center",
                                color: "text.secondary",
                              }}
                            >
                              {slot}
                            </Typography>
                          </IconLabel>
                          <Stack
                            direction="row"
                            spacing={CONTROLS.gap.wrap}
                            sx={{
                              minWidth: 0,
                              alignItems: "center",
                              justifyContent: "space-between",
                            }}
                          >
                            <TruncatedText
                              variant="hint"
                              sx={{ color: "text.secondary" }}
                              text={
                                line.skillTypeId === OTHER_LINE
                                  ? t("battle.statsOther")
                                  : each != null
                                    ? t("battle.statsEach", {
                                        n: line.casts,
                                        each: fmtNum(each),
                                      })
                                    : t("battle.statsCasts", { n: line.casts })
                              }
                            />
                            {pct != null && (
                              <IconLabel label={t("battle.statsLandedTip", { n: pct })}>
                                <Stack
                                  direction="row"
                                  spacing={CONTROLS.moves.tmGap}
                                  data-testid="stats-landed"
                                  sx={{ alignItems: "center", ...tone }}
                                >
                                  <GpsFixedRounded sx={{ ...MARK, color: "text.secondary" }} />
                                  <Typography
                                    variant="hint"
                                    noWrap
                                    sx={{ ...NUM, color: "inherit" }}
                                  >
                                    {t("battle.statsLanded", { n: pct })}
                                  </Typography>
                                </Stack>
                              </IconLabel>
                            )}
                          </Stack>
                          <Typography variant="hint" sx={{ ...NUM, ...tone }}>
                            {fmtNum(line.dealt)}
                          </Typography>
                          <Typography variant="hint" sx={{ ...NUM, ...tone }}>
                            {fmtNum(line.healed)}
                          </Typography>
                        </Box>
                      </Box>
                    );
                  })}
              </Box>
            );
          })}
          <Box sx={{ ...PINNED_ROW, bottom: 0 }}>
            <Box />
            <TruncatedText variant="caps" text={t("battle.statsTotal")} />
            <Typography variant="hint" sx={{ ...NUM, ...tone }}>
              {fmtNum(total.dealt)}
            </Typography>
            <Typography variant="hint" sx={{ ...NUM, ...tone }}>
              {fmtNum(total.healed)}
            </Typography>
            <Typography variant="hint" sx={{ ...NUM, ...tone }}>
              {tmText(tmTotal)}
            </Typography>
          </Box>
        </Box>
        {menus.menu}
        {trials && (
          <Stack spacing={0}>
            <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "baseline" }}>
              <TruncatedText
                variant="caps"
                text={t("rules.trials.completed", { n: trials.done })}
              />
              {trialsAhead && trialsAhead.done > trials.done && (
                <TruncatedText
                  variant="hint"
                  sx={{ color: "primary.main" }}
                  text={t("battle.statsTrialsWould", { n: trialsAhead.done })}
                />
              )}
            </Stack>
            <TrialGrid trials={trials} trialsAhead={trialsAhead} />
          </Stack>
        )}
        {devoured.length > 0 && (
          <Stack spacing={0}>
            <TruncatedText variant="caps" text={t("battle.statsDevoured")} />
            {devoured.map((d) => (
              <Stack
                key={`${d.owner_id}:${d.id}:${d.at.index}`}
                direction="row"
                spacing={CONTROLS.gap.wrap}
                sx={{ alignItems: "center", minWidth: 0 }}
              >
                <ChampFace
                  champ={{ typeId: d.type_id }}
                  name={d.name ?? shortName(d)}
                  source={{ k: "noCard", why: "silent" }}
                >
                  <Face typeId={d.type_id} name={d.name} />
                </ChampFace>
                <TruncatedText
                  variant="hint"
                  text={t("battle.statsDevouredAt", {
                    name: markName(d.name ?? t("battle.turnActorUnnamed")),
                    turn: d.at.turn,
                    round: d.at.round,
                  })}
                />
              </Stack>
            ))}
          </Stack>
        )}
      </Stack>
    </Stack>
  );
}

/** A champion's face hover: every skill line with its name, how often it was
 *  cast, what it did in all and per cast, and how many of its debuffs stuck —
 *  then what it shrugged off, and the gesture that opens the row. */
function SkillPeek({ lines, resisted }: { lines: ReturnType<typeof linesOf>; resisted: number }) {
  const t = useT();
  const head = { ...NUM, color: "text.secondary" };
  return (
    <Stack spacing={CONTROLS.gap.wrap}>
      {lines.length > 0 && (
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: CONTROLS.moves.statsPeekCols,
            columnGap: CONTROLS.gap.toolbar,
            alignItems: "center",
          }}
        >
          <Box />
          <Box />
          <Typography variant="hint" sx={head}>
            {t("battle.statsColCasts")}
          </Typography>
          <Typography variant="hint" sx={head}>
            {t("battle.statsDealt")}
          </Typography>
          <Typography variant="hint" sx={head}>
            {t("battle.statsColEach")}
          </Typography>
          <Typography variant="hint" sx={head}>
            {t("battle.statsHealed")}
          </Typography>
          <Typography variant="hint" sx={head}>
            {t("battle.statsColLanded")}
          </Typography>
          {lines.map(({ line, slot, name, altStart }) => {
            const each = perCast(line);
            const pct = landedPct(line);
            return (
              <Box key={line.skillTypeId} sx={{ display: "contents" }}>
                {altStart && (
                  <TruncatedText
                    variant="hint"
                    sx={{ gridColumn: "1 / -1", color: "text.secondary" }}
                    text={t("battle.statsAltForm")}
                  />
                )}
                <Typography variant="hint" sx={{ ...NUM, textAlign: "left" }}>
                  {slot}
                </Typography>
                <TruncatedText
                  variant="hint"
                  text={line.skillTypeId === OTHER_LINE ? t("battle.statsOther") : (name ?? "")}
                />
                <Typography variant="hint" sx={NUM}>
                  {line.casts || ""}
                </Typography>
                <Typography variant="hint" sx={NUM}>
                  {fmtNum(line.dealt)}
                </Typography>
                <Typography variant="hint" sx={NUM}>
                  {each != null ? fmtNum(each) : ""}
                </Typography>
                <Typography variant="hint" sx={NUM}>
                  {fmtNum(line.healed)}
                </Typography>
                <Typography variant="hint" sx={NUM}>
                  {pct != null ? t("battle.statsLanded", { n: pct }) : ""}
                </Typography>
              </Box>
            );
          })}
        </Box>
      )}
      {resisted > 0 && (
        <Typography variant="hint">{t("battle.statsResisted", { n: resisted })}</Typography>
      )}
      <Typography variant="hint" sx={{ color: "text.secondary" }}>
        {t("gesture.doAll")}
      </Typography>
    </Stack>
  );
}
/** One tier of a chain, as its cell draws and its hover says it. */
type TierView = {
  state: "done" | "would" | "current" | "locked";
  /** The ENEMY's turn it landed on; null where the engine stamped none. */
  turn: number | null;
};

/**
 * THE TRIALS, IN THE GAME'S OWN SHAPE: a row per form,
 * a column per trial — the panel's "Trial #1..#3" — so a cell is found where
 * the game's own tab has it. A chain's three tiers are ONE cell, because they
 * are one road: Normal opens when Easy is done, Hard when Normal is. Three
 * pips say how far along it is — done, would land by the moves played ahead
 * (the accent), being worked on (a ring), still locked — then the enemy's
 * turn the last tier landed on, and how far the tier being worked on has come.
 * Every tier's own line waits in the cell's hover.
 */
function TrialGrid({
  trials,
  trialsAhead,
}: {
  trials: TrialState;
  trialsAhead: TrialState | null;
}) {
  const t = useT();
  const forms = [...new Set(trials.chains.map((c) => c.chain.form))];
  const columns = [...new Set(trials.chains.map((c) => c.chain.index))].sort((a, b) => a - b);
  return (
    <Box
      sx={{
        display: "grid",
        // The form names' track is the list's two turn columns wide
        // (`CONTROLS.moves.trialLead`): the trials line up with the rows.
        gridTemplateColumns: `${CONTROLS.moves.trialLead}px repeat(${columns.length}, minmax(0, 1fr))`,
        columnGap: CONTROLS.gap.toolbar,
        alignItems: "center",
      }}
    >
      <Box />
      {columns.map((n) => (
        <TruncatedText
          key={n}
          variant="hint"
          sx={{ color: "text.secondary" }}
          text={t("battle.statsTrialCol", { n: n + 1 })}
        />
      ))}
      {forms.map((form) => (
        <Box key={form} sx={{ display: "contents" }}>
          <TruncatedText variant="hint" text={TRIAL_FORM_LABEL[form]} />
          {columns.map((n) => {
            const ci = trials.chains.findIndex((c) => c.chain.form === form && c.chain.index === n);
            const c = trials.chains[ci];
            if (!c) return <Box key={n} />;
            const ahead = trialsAhead?.chains[ci];
            const tiers: TierView[] = c.tiers.map((tier, j) => {
              if (tier.done) return { state: "done", turn: tier.turn };
              const would = ahead?.tiers[j];
              if (would?.done) return { state: "would", turn: would.turn };
              return { state: j === c.tier ? "current" : "locked", turn: null };
            });
            const landed = tiers.filter((x) => x.state === "done" || x.state === "would");
            const last = landed[landed.length - 1];
            // The tier being worked on once the moves ahead are counted in: a
            // chain they finish has none.
            const working = tiers.some((x) => x.state === "current");
            return (
              <IconLabel
                key={n}
                label={t("battle.statsTrialCell", { form: TRIAL_FORM_LABEL[form], n: n + 1 })}
                detail={
                  <Stack>
                    {tiers.map((x, j) => (
                      <Typography key={j} variant="hint">
                        {tierLine(t, t(TRIAL_TIER_LABEL[j]), x, c.progress)}
                      </Typography>
                    ))}
                  </Stack>
                }
                bare
              >
                <Stack
                  direction="row"
                  data-testid="trial-cell"
                  spacing={CONTROLS.gap.wrap}
                  sx={{ alignItems: "center", minWidth: 0 }}
                >
                  <Stack direction="row" spacing={CONTROLS.moves.tmGap} sx={{ flex: "none" }}>
                    {tiers.map((x, j) => (
                      <TierPip key={j} state={x.state} />
                    ))}
                  </Stack>
                  {last?.turn != null && (
                    <Stack
                      direction="row"
                      spacing={CONTROLS.moves.tmGap}
                      sx={{
                        alignItems: "center",
                        color: last.state === "done" ? "success.main" : "primary.main",
                      }}
                    >
                      <TURN_ICON sx={{ fontSize: CONTROLS.moves.tmGlyph }} />
                      <Typography variant="hint" noWrap sx={{ ...NUM, color: "inherit" }}>
                        {last.turn}
                      </Typography>
                    </Stack>
                  )}
                  {/* Only once there IS some: the ring pip already says which
                      tier is being worked on, and nine cells of "0%" say
                      nothing. */}
                  {working && c.progress > 0 && (
                    <Typography variant="hint" noWrap sx={{ ...NUM, color: "text.secondary" }}>
                      {`${c.progress}%`}
                    </Typography>
                  )}
                </Stack>
              </IconLabel>
            );
          })}
        </Box>
      ))}
    </Box>
  );
}

/** One tier's line of a cell's hover — a whole sentence per state. */
function tierLine(t: TranslateFn, tier: string, x: TierView, progress: number): string {
  switch (x.state) {
    case "done":
      return x.turn == null
        ? t("battle.statsTierDone", { tier })
        : t("battle.statsTierDoneAt", { tier, turn: x.turn });
    case "would":
      return x.turn == null
        ? t("battle.statsTierWould", { tier })
        : t("battle.statsTierWouldAt", { tier, turn: x.turn });
    case "current":
      return t("battle.statsTierAt", { tier, n: progress });
    case "locked":
      return t("battle.statsTierLocked", { tier });
  }
}

/** A tier as a pip: filled once it landed (the accent where only the moves
 *  played ahead land it), a ring while it is the one being worked on, a dim
 *  ring while it is still locked. */
function TierPip({ state }: { state: TierView["state"] }) {
  const color =
    state === "done"
      ? "success.main"
      : state === "would" || state === "current"
        ? "primary.main"
        : "text.disabled";
  return (
    <Box
      data-tier={state}
      sx={{
        width: CONTROLS.plans.dot,
        height: CONTROLS.plans.dot,
        boxSizing: "border-box",
        borderRadius: CONTROLS.circle,
        border: CONTROLS.hairline,
        borderColor: color,
        bgcolor: state === "done" || state === "would" ? color : "transparent",
      }}
    />
  );
}

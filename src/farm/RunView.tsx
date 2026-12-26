/**
 * The farm run's live parts (`docs/farm-spec.md`, "The page", Running): what the farm
 * that plays shows in its card on the Runs tab (`LiveFarm`: the pace, the bar,
 * the stop rules with theirs), the team with their levels (`LiveTeam`), the
 * run's log (`FarmLog`), and the run strip beside the page's tabs
 * (`FarmRunStrip`) with the run's presses, on every tab while the run plays.
 * The Runs tab itself, playing or ended, is `HistoryTab.tsx`.
 */
import { useMemo, type ReactNode } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import LinearProgress from "@mui/material/LinearProgress";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { grouped } from "../arenaStats";
import {
  ColorDot,
  Fact,
  resourceLabel,
  runGroupSx,
  TruncatedText,
  TRUNCATES,
  whenLabel,
  type BadgeColor,
  spanMinutesLabel,
  markName,
  nameMarks,
} from "../components";
import { OWN_FACE } from "../faceCard";
import { fightPlaceLabel, placeLabel } from "../fightPlace";
import { ItemIcon } from "../icons";
import { useT, type I18nKey, type TranslateFn } from "../i18n";
import { champFaces, champIndex, type AccountData } from "../optimizer/model";
import { FaceStrip } from "../rosterPicker";
import { runStepWords, RunningPresses } from "../runConsole";
import { useBattleRun } from "../state";
import type { HeroOf } from "../teamFight";
import { CONTROLS, NO_VALUE, TABULAR } from "../theme";
import { stopSummary } from "./FarmsTab";
import {
  GEAR_DIDS,
  maxLevelFor,
  type FarmEnd,
  type FarmLine,
  type FarmRunEnding,
  type FarmRunFarm,
  type FarmRunWhy,
  type GearDid,
  type ShortWhy,
  type StopRule,
} from "./model";
import { runPace } from "./pace";
import { GearThumbs, usePieceCards } from "./GearOverview";
import type { GearLogItem } from "./gearLog";
import { ROWS, RankFaces } from "./UsedUp";
import { lineFaces, lineName } from "./lineWho";
import { useFarmRun, type FarmRunState } from "./run";
import { progress } from "./stop";

/** The potion rule as one row per potion: each with its own bar. */
const eachPotion = (rule: StopRule): StopRule[] =>
  rule.kind === "potionsGained"
    ? Object.entries(rule.counts).map(([id, n]) => ({ kind: rule.kind, counts: { [id]: n } }))
    : [rule];

export const ENDING: Record<FarmRunEnding, { key: I18nKey; color: BadgeColor }> = {
  done: { key: "farm.ending.done", color: "success" },
  you: { key: "farm.ending.you", color: "default" },
  limit: { key: "farm.ending.limit", color: "warning" },
  failed: { key: "farm.ending.failed", color: "error" },
};
export const WHY: Record<FarmRunWhy, I18nKey> = {
  energy: "farm.why.energy",
  outOf: "farm.why.outOf",
  lossStreak: "farm.why.lossStreak",
  noPoints: "farm.why.noPoints",
  gameError: "farm.why.gameError",
  noEvents: "farm.why.noEvents",
};
const SHORT: Record<ShortWhy, I18nKey> = {
  noFood: "farm.short.noFood",
  rankUpWaiting: "farm.short.rankUpWaiting",
  ascendWaiting: "farm.short.ascendWaiting",
  allMastered: "farm.short.allMastered",
  noTables: "farm.short.noTables",
};
const FARM_END: Record<FarmEnd, I18nKey> = {
  rule: "farm.farmEnd.rule",
  short: "farm.farmEnd.short",
  run: "farm.farmEnd.run",
  notReached: "farm.farmEnd.notReached",
};

/** How a run ended, in words: the ending, then why where it says more. */
const endingWords = (t: TranslateFn, ending: FarmRunEnding, why: FarmRunWhy | null) =>
  why ? `${t(ENDING[ending].key)} · ${t(WHY[why])}` : t(ENDING[ending].key);

/** How one farm ended, in words. */
export function farmEndWords(t: TranslateFn, f: FarmRunFarm): string {
  if (f.end === "rule")
    return t("farm.farmEnd.rule", { rule: stopSummary(t, f.rule ?? undefined) });
  if (f.end === "short" && f.short) return t(SHORT[f.short]);
  return t(FARM_END[f.end]);
}

/** The battles played and won, in words. */
export function playedWords(t: TranslateFn, farms: readonly FarmRunFarm[]): string {
  const sum = (k: "battles" | "won") => farms.reduce((n, f) => n + f[k], 0);
  return t("farm.histDidValue", { battles: grouped(sum("battles")), won: grouped(sum("won")) });
}

/** What the run took when its energy ran out, in words. */
export function refillWords(t: TranslateFn, farms: readonly FarmRunFarm[]): string {
  const sum = (k: keyof FarmRunFarm["refill"]) => farms.reduce((n, f) => n + f.refill[k], 0);
  return sum("energy") === 0
    ? t("farm.histNothing")
    : t("farm.tookEnergyValue", {
        energy: grouped(sum("energy")),
        flasks: grouped(sum("flasks")),
        packs: grouped(sum("packs")),
        gems: grouped(sum("gems")),
      });
}

function lineWords(
  t: TranslateFn,
  farms: readonly FarmRunFarm[],
  l: FarmLine,
  names: (ids: readonly number[] | undefined) => string,
): string {
  const farm = (l.farm == null ? null : farms[l.farm]?.name) ?? "";
  switch (l.k) {
    case "started":
      return t("farm.line.started", { count: l.count ?? 0 });
    case "farmStarted":
      return t("farm.line.farmStarted", { farm: markName(farm) });
    case "swap":
      return t("farm.line.swap", { out: names(l.out) || NO_VALUE, in: names(l.in) || NO_VALUE });
    case "stage":
      return t("farm.line.stage", { stage: fightPlaceLabel(t, l.stageId ?? 0) ?? NO_VALUE });
    case "brewed":
      return l.affinity == null
        ? t("farm.line.barreled", { name: markName(names(l.hero == null ? [] : [l.hero])) })
        : t("farm.line.brewed", {
            name: markName(names(l.hero == null ? [] : [l.hero])),
            count: l.count ?? 0,
            affinity: l.affinity,
          });
    case "brewWaiting":
      return t("farm.line.brewWaiting", {
        name: markName(names(l.hero == null ? [] : [l.hero])),
        detail: l.detail ?? "",
      });
    case "fed":
      return t("farm.line.fed", {
        name: markName(names(l.hero == null ? [] : [l.hero])),
        count: l.count ?? 0,
      });
    case "feedWaiting":
      return t("farm.line.feedWaiting", {
        name: markName(names(l.hero == null ? [] : [l.hero])),
        detail: l.detail ?? "",
      });
    case "rankedUp":
      return t("farm.line.rankedUp", {
        name: markName(names(l.hero == null ? [] : [l.hero])),
        grade: l.grade ?? 0,
      });
    case "rankUpWaiting":
      return t("farm.line.rankUpWaiting", {
        name: markName(names(l.hero == null ? [] : [l.hero])),
        grade: l.grade ?? 0,
        detail: l.detail ?? "",
      });
    case "ascended":
      return t("farm.line.ascended", {
        name: markName(names(l.hero == null ? [] : [l.hero])),
        ascension: l.count ?? 0,
      });
    case "ascendWaiting":
      return t("farm.line.ascendWaiting", {
        name: markName(names(l.hero == null ? [] : [l.hero])),
        ascension: l.count ?? 0,
        detail: l.detail ?? "",
      });
    case "flask":
      return t("farm.line.flask", { count: grouped(l.count ?? 0) });
    case "pack":
      return t("farm.line.pack", { count: grouped(l.count ?? 0) });
    case "bought":
      return t("farm.line.bought", { count: grouped(l.count ?? 0), gems: grouped(l.gems ?? 0) });
    case "energyWaiting":
      return t("farm.line.energyWaiting", { detail: l.detail ?? "" });
    case "gear":
      return t("farm.line.gear", { upgraded: l.count ?? 0, sold: l.sold ?? 0 });
    case "gearBattle":
      return gearBattleWords(t, l);
    case "gearWaiting":
      return t("farm.line.gearWaiting", { detail: l.detail ?? "" });
    case "farmEnded":
      return t("farm.line.farmEnded", { farm: markName(farm), rule: stopSummary(t, l.rule) });
    case "farmShort":
      return t("farm.line.farmShort", {
        farm: markName(farm),
        why: l.short ? t(SHORT[l.short]) : "",
      });
    case "battleFailed":
      return t("farm.line.battleFailed", { detail: l.detail ?? "" });
    case "battleOutOf":
      return t("farm.line.battleOutOf", {
        detail: l.outOf
          ? t("battleRun.outOf", { ...l.outOf, resource: resourceLabel(l.outOf.resource) })
          : "",
      });
    case "ended":
      return t("farm.line.ended", { ending: endingWords(t, l.ending ?? "done", l.why ?? null) });
    case "shutdownRefused":
      return t("farm.line.shutdownRefused", { detail: l.detail ?? "" });
  }
}

const GEAR_WORDS: Record<GearDid, I18nKey> = {
  dropped: "farm.line.gearDropped",
  upgraded: "farm.line.gearUpgraded",
  sold: "farm.line.gearSold",
};

/** One battle's gear in one line: how many pieces dropped, were upgraded and
 *  were sold, only the parts that happened. */
function gearBattleWords(t: TranslateFn, l: FarmLine): string {
  const dids = (l.pieces ?? []).flatMap((p) => p.did ?? []);
  return GEAR_DIDS.flatMap((d) => {
    const count = dids.filter((x) => x === d).length;
    return count ? [t(GEAR_WORDS[d], { count: grouped(count) })] : [];
  }).join(t("farm.line.gearJoin"));
}

/** "What happened": one line per thing the run did, the newest first, each
 *  with the faces of its champions. A champion gone since keeps her face and
 *  name from the line itself (`FarmLine.who`). A running run and a past one
 *  in History read alike. */
export function FarmLog(props: {
  lines: readonly FarmLine[];
  farms: readonly FarmRunFarm[];
  /** The run's gear log: a piece's card on hover, a sold one's too. */
  gear: readonly GearLogItem[] | null;
  data: AccountData;
  heroOf: HeroOf;
  nowMs: number;
}) {
  const t = useT();
  const { lines, farms, heroOf } = props;
  const byId = useMemo(() => champIndex(props.data.champions), [props.data.champions]);
  const cardOf = usePieceCards(props.gear, props.data);
  return (
    <Stack spacing={0.5} data-testid="farm-happened">
      {[...lines].reverse().map((l, i) => {
        const names = (ids: readonly number[] | undefined) =>
          (ids ?? []).map((id) => lineName(id, l, byId, heroOf, t)).join(", ");
        return (
          <Stack
            key={lines.length - i}
            direction="row"
            sx={{ gap: CONTROLS.gap.toolbar, minWidth: 0, alignItems: "center" }}
          >
            <Typography variant="hint" sx={{ ...TABULAR, flexShrink: 0 }}>
              {whenLabel(t, l.atMs, props.nowMs).short}
            </Typography>
            <RankFaces faces={lineFaces(l, byId, heroOf)} cardOf={(c) => byId.has(c.id)} />
            {l.pieces?.length ? (
              <GearThumbs
                pieces={l.pieces.map((p) => ({
                  piece: p,
                  fate: p.did?.[p.did.length - 1] ?? "dropped",
                }))}
                cardOf={cardOf}
                data={props.data}
                heroOf={heroOf}
                testId="farm-line-gear"
              />
            ) : null}
            <Typography variant="body">{nameMarks(lineWords(t, farms, l, names))}</Typography>
          </Stack>
        );
      })}
    </Stack>
  );
}

/** The time a run still needs, to the minute. */
function leftWords(t: TranslateFn, ms: number): string {
  return t("farm.paceLeft", { span: spanMinutesLabel(t, ms) });
}

const battleWords = (t: TranslateFn, p: { n: number; total: number | null }) =>
  p.total == null
    ? t("farm.paceBattle", { n: grouped(p.n) })
    : t("farm.paceBattleOf", { n: grouped(p.n), total: grouped(p.total) });

/** The pieces the run sold over all its farms. */
const soldOf = (run: FarmRunState) => run.farms.reduce((n, f) => n + f.gear.sold, 0);

/** A figure in tabular digits. */
const figure = (v: ReactNode) => (
  <Box component="span" sx={TABULAR}>
    {v}
  </Box>
);

/** The farm that plays, inside its card on the Runs tab: what it plays, the
 *  pace, the bar, what the app does now, and its stop rules with their bars. */
export function LiveFarm({ run }: { run: FarmRunState }) {
  const t = useT();
  const { battleRun } = useBattleRun();
  const farm = run.at == null ? null : run.list[run.at]!;
  const step = !run.done && battleRun && !battleRun.done && battleRun.step ? battleRun.step : null;
  const pace = runPace(run);
  const perBattle = pace.played > 0 ? run.energy / pace.played : 0;
  return (
    <Stack spacing={CONTROLS.gap.wrap} data-testid="farm-now">
      <Typography variant="label" sx={TABULAR} data-testid="farm-pace-battle">
        {battleWords(t, pace)}
      </Typography>
      <Fact
        label={t("farm.billEnergy")}
        value={figure(
          run.budget != null
            ? t("farm.spentOf", { now: grouped(run.energy), target: grouped(run.budget) })
            : pace.total != null
              ? t("farm.spentOfAbout", {
                  now: grouped(run.energy),
                  target: grouped(Math.round(perBattle * pace.total)),
                })
              : grouped(run.energy),
        )}
      />
      <Typography variant="hint" sx={TABULAR} data-testid="farm-pace-left">
        {pace.leftMs != null ? leftWords(t, pace.leftMs) : t("farm.paceFirst")}
      </Typography>
      <LinearProgress
        variant="determinate"
        value={pace.total ? Math.min(100, (100 * pace.played) / pace.total) : 0}
        sx={{ visibility: pace.total ? "visible" : "hidden" }}
      />
      <Typography variant="hint">
        {run.paused
          ? t("farm.nowPaused")
          : step
            ? runStepWords(t, step).line
            : t("farm.nowLooking")}
      </Typography>
      <Typography variant="label">{t("farm.rulesTitle")}</Typography>
      {(farm?.stop ?? []).flatMap(eachPotion).map((rule, i) => {
        const bar = run.counters ? progress(rule, run.counters, run.events) : null;
        return (
          <Stack key={i} spacing={0.5}>
            <Stack
              direction="row"
              sx={{ justifyContent: "space-between", gap: CONTROLS.gap.toolbar }}
            >
              <Typography variant="body">
                {rule.kind === "potionsGained"
                  ? Object.keys(rule.counts).map((id) => (
                      <ItemIcon key={id} item={id} size={CONTROLS.itemIcon} named />
                    ))
                  : stopSummary(t, rule)}
              </Typography>
              <Typography variant="hint" sx={TABULAR}>
                {bar
                  ? t("farm.ruleNow", { now: grouped(bar.now), target: grouped(bar.target) })
                  : ""}
              </Typography>
            </Stack>
            <LinearProgress
              variant="determinate"
              value={bar && bar.target > 0 ? Math.min(100, (100 * bar.now) / bar.target) : 0}
              sx={{ visibility: bar ? "visible" : "hidden" }}
            />
          </Stack>
        );
      })}
    </Stack>
  );
}

/** A champion's rank and level, and how far to the rank's top level. */
export function LevelBar({ at }: { at: { grade: number; level: number } | null }) {
  const t = useT();
  const max = at ? maxLevelFor(at.grade) : 0;
  return (
    <Stack spacing={0.5} sx={{ minWidth: 0 }}>
      <Typography variant="hint" sx={TABULAR}>
        {at ? t("farm.histThen", { grade: at.grade, level: at.level }) : NO_VALUE}
      </Typography>
      <LinearProgress
        variant="determinate"
        value={at && max ? Math.min(100, (100 * at.level) / max) : 0}
      />
    </Stack>
  );
}

/** The team that plays, each with their level bar. */
export function LiveTeam(props: { run: FarmRunState; data: AccountData; heroOf: HeroOf }) {
  const t = useT();
  const byId = useMemo(() => champIndex(props.data.champions), [props.data.champions]);
  const team = champFaces(props.run.team, byId, props.heroOf);
  return team.length ? (
    <Box
      sx={{ ...ROWS, gridTemplateColumns: "max-content minmax(0, 1fr)" }}
      data-testid="farm-champions"
    >
      {team.map((c, i) => (
        <Box key={i} sx={{ display: "contents" }}>
          <FaceStrip affinity sourceOf={OWN_FACE} champs={[c]} count={1} />
          <LevelBar at={(c && byId.get(c.id)) || null} />
        </Box>
      ))}
    </Box>
  ) : (
    <Typography variant="hint">{t("farm.champsNone")}</Typography>
  );
}

/** THE RUN STRIP beside the Farm page's tabs, on every tab while a run
 *  plays: the farm, its battle, the time left and the gear sold, and the
 *  run's one combined press (`FarmPresses`) — its only one.
 *  One line that never wraps; each number holds a reserved track in tabular
 *  digits, so a changing value never moves its neighbours. A click opens
 *  the Runs tab, the run picked. */
export function FarmRunStrip(props: { onOpen: () => void }) {
  const t = useT();
  const ctl = useFarmRun();
  const run = ctl.run;
  if (!run || run.done) return null;
  const farm = run.at == null ? null : run.list[run.at]!;
  const pace = runPace(run);
  const W = CONTROLS.farmStrip;
  const track = (w: string, text: string, testId: string) => (
    <Typography variant="hint" data-testid={testId} sx={{ ...TABULAR, width: w, flexShrink: 0 }}>
      {text}
    </Typography>
  );
  return (
    <Stack
      direction="row"
      data-testid="farm-status"
      sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar, whiteSpace: "nowrap" }}
    >
      <ButtonBase
        onClick={props.onOpen}
        aria-label={t("farm.tab.history")}
        sx={{ gap: CONTROLS.gap.toolbar, justifyContent: "flex-start" }}
      >
        <ColorDot badgeColor="primary" />
        <TruncatedText
          variant="label"
          sx={{ ...TRUNCATES, maxWidth: W.nameMaxW }}
          text={farm ? placeLabel(t, farm.place) : t("farm.stripStarting")}
        />
        {track(W.battleW, battleWords(t, pace), "farm-status-battle")}
        {track(W.leftW, pace.leftMs == null ? "" : leftWords(t, pace.leftMs), "farm-status-left")}
        {track(W.soldW, t("farm.stripSold", { count: grouped(soldOf(run)) }), "farm-status-sold")}
      </ButtonBase>
      <Box
        data-testid="farm-status-presses"
        sx={{ display: "flex", width: CONTROLS.routineCols.pressW, flexShrink: 0 }}
      >
        <FarmPresses run={run} />
      </Box>
    </Stack>
  );
}

/** The run's presses: the ONE combined control every run shares (Pause,
 *  Finish, Stop), on the strip. */
function FarmPresses({ run }: { run: FarmRunState }) {
  const ctl = useFarmRun();
  return (
    <Box sx={{ ...runGroupSx(), flex: 1 }}>
      <RunningPresses
        price={null}
        pause={{ on: run.paused, onToggle: () => ctl.pause(!run.paused) }}
        onFinish={ctl.finish}
        onStop={ctl.stop}
      />
    </Box>
  );
}

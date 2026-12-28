// THE ARENA PAGE — Classic and Tag Team as the top tabs, each with what the
// arena legs learned (Overview, Battles, Matchups) and whom they skip
// (Avoided enemies). Everything here is the arena
// log (src/arenaLog.ts) read through src/arenaStats.ts: no game read, so the
// page works with the game closed.

import { StepMark } from "../draftMarks";
import { providers } from "../providers";
import { ChanceGlyph, Figure, Glyph, SIDE_COLOR } from "../glyphRegistry";
import { loadStored } from "../storage";
import { ChampFace } from "../champFaceParts";
import { useChampLookup } from "../champTile";
import { useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { ExtrasWorn, NEED_AXIS, setRow, spreadHover, WornRows } from "../spreadCard";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import Snackbar from "@mui/material/Snackbar";
import Typography from "@mui/material/Typography";
import { writeImage } from "@tauri-apps/plugin-clipboard-manager";
import { uiMsgFromError } from "../appMessages";
import ChevronRightRounded from "@mui/icons-material/ChevronRightRounded";
import MoreHorizRounded from "@mui/icons-material/MoreHorizRounded";
import DeleteSweepOutlined from "@mui/icons-material/DeleteSweepOutlined";
import DoNotDisturbOnOutlined from "@mui/icons-material/DoNotDisturbOnOutlined";
import ExpandMoreRounded from "@mui/icons-material/ExpandMoreRounded";
import ReplayRounded from "@mui/icons-material/ReplayRounded";
import { SetToggles } from "../filters/controls";
import type { HeroOf } from "../teamFight";
import {
  avoidByHand,
  avoidVerdict,
  boardById,
  clearAvoided,
  deleteBefore,
  findInBattle,
  isAvoided,
  buildsInOrder,
  buildsWithPicked,
  leaveOut,
  leaveOutBattle,
  leaveOutEnemy,
  NOT_SAVED,
  ourTeams,
  removeAvoided,
  slotsByRound,
  type ArenaBattle,
  type AuraEstimate,
  type ArenaKind,
  type ArenaLog,
  type AvoidEntry,
  type MetEnemy,
  type UnitBuild,
  soloBuilds,
  teamKey,
  ARENA_KINDS,
  decodeArenaLog,
  enemyClanOf,
  enemyClanNameOf,
  isArenaKind,
  isListBattle,
  type LogKind,
} from "../arenaLog";
import { PlayingMark } from "../runConsole";
import { TURN_ICON } from "../condChips";
import { DAY_MS, HOUR_MS } from "../timeUnits";
import { learnFromConfig, type ArenaStepSettings } from "../arenaPlan";
import {
  learnedOf,
  MIN_TOGETHER,
  teamsToBuild,
  type GroupStrength,
  type Learned,
  type Recommended,
} from "../arenaModel";
import { baseTypeId, champHit } from "../heroKind";
import {
  ACC_AXIS,
  fmtStatAmount,
  fmtStatValue,
  RES_AXIS,
  ROLE_AXIS,
  SPD_AXIS,
  type UiChampion,
} from "../optimizer/model";
import {
  bouts,
  buildMatchups,
  theirStrongest,
  metSpread,
  gearNeeds,
  type GearNeeds,
  byTime,
  comps,
  cellPct,
  winPct,
  matchups,
  record,
  seasonStartMs,
  triesOf,
  since,
  teamChamps,
  teamRows,
  grouped,
  type Bout,
  type BuildMatchup,
  type Period,
  buildProfiles,
  builtFor,
  type BuildProfile,
  type ProfileAxis,
} from "../arenaStats";
import {
  AppDialog,
  Card,
  FLEX_FILL,
  TipContent,
  TipList,
  CountBadge,
  Fact,
  FitScroll,
  FlagTile,
  IconLabel,
  MenuRow,
  OutcomeMark,
  PickMenuRow,
  RowMenu,
  SCROLL_COLUMN,
  SCROLL_END,
  spanLabel,
  rowMenuProps,
  menuUnder,
  SearchField,
  StatusMark,
  type MenuAt,
  Toolbar,
  useConfirm,
  useNowMs,
  ValueRow,
  PickerSummary,
  ViewTabs,
  whenDay,
  whenLabel,
  whenStamp,
  whenClock,
  WhenTip,
  TruncatedText,
  HoverCard,
  StatGrid,
  StatName,
  type StatCol,
  useStatSort,
  PageLoading,
  hoverMarks,
  HeadBand,
  PANE_SX_CURSOR,
  useListKeys,
  markName,
} from "../components";
import { tNodes, useFold, useT, type I18nKey, type TranslateFn } from "../i18n";
import { useAccount } from "../optimizer/useAccount";
import { manualMark } from "../pageManual";
import { leftOutRow, useLiveBanMenu } from "../liveBanMenu";
import { avoidRulesOf, legFor, type ArenaLeg } from "../routine";
import {
  readGameArenaLog,
  readHandFights,
  useArenaLog,
  useRoutine,
  useRoutines,
} from "../routineRun";
import {
  battleFace,
  champName,
  ChampionsTab,
  pageScope,
  DraftHead,
  DraftSteps,
  HeadToHeadTab,
  PANE_PAD,
  PINNED_HEAD,
  PowerValue,
  RecordTab,
  RULE,
} from "./arenaRecord";
import type { BookKind } from "../recordBook";
import { ARENA_LOG_FAMILY } from "../api";
import { useApp } from "../state";
import { NARROW_QUERY, useBoxWidth, usePinnedEdge, useWindowShape } from "../responsive";
import { useAuraEstimate } from "../buildCard";
import { metSourceOf, type FaceSource, type MetScope, type Side } from "../faceCard";
import { battleGear } from "../battleBuild";
import { SetsCell } from "../optimizer/gearDetail";
import { pieceIndex, SETS_BY_SKILL } from "../optimizer/model";
import CheckroomRounded from "@mui/icons-material/CheckroomRounded";
import {
  ArtAvatar,
  artFaces,
  ChampName,
  FaceStrip,
  FitFaceStrip,
  type ArtFace,
} from "../rosterPicker";
import { nodeShotBytes } from "../shotButton";
import { Face, type UnitSummary } from "../moveList";
import { fmtNum } from "../stats";
import {
  CONTROLS,
  NUM,
  NO_VALUE,
  TABULAR,
  TRACKS_WIDE,
  PALETTE_VAR,
  withAlpha,
  ROW_REVEAL_CLASS,
  TOUCH_KEEP_CLASS,
} from "../theme";
import { REVEALS_ON_ROW } from "../choiceChip";
import { ARENA_KIND_KEY, ARENA_TAB_KEY, nextFrame, useSessionState } from "../uiSession";
import { ChanceWithWhy, ChancesTab } from "./arenaChances";
import { MenuIcon } from "../menuIcons";
import { useChampFaces } from "../champFacesContext";

type Tab =
  | "record"
  | "champions"
  | "headToHead"
  | "overview"
  | "battles"
  | "matchups"
  | "defence"
  | "avoided"
  // The list's chances and why (out of the Routine page).
  | "chances";
/** The record book's tabs: every arena has them, all three together too.
 *  The rest read the chances and the lists — Classic and Tag Team alone
 *  (Live Arena matches players: no list, no defence, nobody to avoid). */
const BOOK_TABS: readonly Tab[] = ["record", "champions", "headToHead", "battles"];

/** A Summary card's ⓘ: what the card is, in a line or two. What each of
 *  its numbers means lives in the page's manual (`ARENA_MANUAL`). */
const cardTip = (lines: string[]) => <TipContent points={lines} />;

/** `builds`: OUR side's, parallel to `ids` — each names the copy who fought. */
const faces = (
  ids: number[],
  heroOf: HeroOf,
  builds?: readonly (UnitBuild | undefined)[],
): ArtFace[] =>
  artFaces(
    ids,
    (typeId) => heroOf(typeId)?.name,
    (i) => builds?.[i]?.heroId,
  );

/** A strip's `sourceOf` for faces of one recorded battle, slot by slot:
 *  `builds` is parallel to the strip's faces (`buildsInOrder`). */
const battleFaces =
  (b: ArenaBattle, builds: readonly (UnitBuild | undefined)[], side: Side, sinceMs?: number) =>
  (c: { typeId: number }, k: number): FaceSource =>
    battleFace(builds[k], c.typeId, side, b.kind, sinceMs);

/** An enemy as a menu needs them: who, in which arena. */
/** `battleId`: the menu opened on one recorded battle with them, which it
 *  can leave out of the chances on its own. */
export type EnemyRef = { kind: ArenaKind; battleId?: string } & MetEnemy;

/** The row that puts an enemy on the avoided list, or takes them off it. */
export function AvoidRow(props: { avoided: boolean; onClick: () => void }) {
  const t = useT();
  return props.avoided ? (
    <MenuRow
      icon={<MenuIcon of="playEnemyAgain" />}
      label={t("arena.playAgain")}
      detail={t("arena.playAgainDetail")}
      onClick={props.onClick}
    />
  ) : (
    <MenuRow
      icon={<MenuIcon of="avoidEnemy" />}
      label={t("routine.avoidThis")}
      detail={t("arena.avoidDetailMenu")}
      onClick={props.onClick}
    />
  );
}

/**
 * THE enemy's menu ("one row, one menu"): the same on
 * the Enemies now list, the avoided list and the recorded battles — avoid
 * them, or play them again. Spread `bind(enemy)` on each row (or hand
 * `open(enemy)` to a row's `menu`) and render `menu` once.
 */
export function useEnemyMenu(log: ArenaLog, onSave: (log: ArenaLog) => void) {
  const t = useT();
  const [open, setOpen] = useState<{
    at: MenuAt;
    e: EnemyRef;
    picture?: () => void;
  } | null>(null);
  const close = () => setOpen(null);
  const e = open?.e;
  const avoided = e != null && isAvoided(log, e.kind, e.userId);
  const enemyOut = e != null && log.leftOutEnemies.includes(e.userId);
  const battleOut = e?.battleId != null && log.leftOutBattles.includes(e.battleId);
  const menu = (
    <RowMenu
      at={open?.at ?? null}
      onClose={close}
      heading={t("arena.enemyTitle")}
      name={e?.name}
      change={
        e
          ? [
              <AvoidRow
                key="avoid"
                avoided={avoided}
                onClick={() => {
                  close();
                  onSave(
                    avoided
                      ? removeAvoided(log, e.kind, e.userId)
                      : avoidByHand(log, e.kind, e, Date.now()),
                  );
                }}
              />,
              // Learning: the battle on its own, then
              // every battle with this enemy — by user id, both arenas.
              ...(e.battleId != null
                ? [
                    leftOutRow(t, "battle", battleOut, () => {
                      close();
                      onSave(leaveOutBattle(log, e.battleId!, !battleOut));
                    }),
                  ]
                : []),
              leftOutRow(t, "enemy", enemyOut, () => {
                close();
                onSave(leaveOutEnemy(log, e.userId, !enemyOut));
              }),
            ]
          : undefined
      }
      picture={open?.picture ? { label: t("arena.battleShot"), run: open.picture } : undefined}
    />
  );
  /** `picture`: a battle row's own picture, copied by the menu's camera row. */
  const openFor = (enemy: EnemyRef, picture?: () => void) => (at: MenuAt) =>
    setOpen({ at, e: enemy, picture });
  return {
    open: openFor,
    bind: (enemy: EnemyRef) => rowMenuProps(t("arena.enemyTitle"), openFor(enemy)),
    menu,
  };
}

export default function ArenaPage({
  onNavigate,
}: {
  /** An arena with no battle yet points to the Routine, where they come from. */
  onNavigate?: (page: "routine") => void;
}) {
  const t = useT();
  const { data, pending, heroOf } = useAccount();
  const routine = useRoutine();
  const accountId = data?.accountId ?? null;
  // Which arena is the TOP tab, the view the second
  // ("Classic and Tag Team are by themselves also tabs").
  const [kind, setKind] = useSessionState<BookKind>(ARENA_KIND_KEY, () => "classic");
  const [pickedTab, setTab] = useSessionState<Tab>(ARENA_TAB_KEY, () => "record");
  // The tabs that read the chances and the lists: Classic and Tag Team.
  const list = isArenaKind(kind) ? kind : null;
  const tab = !list && !BOOK_TABS.includes(pickedTab) ? "record" : pickedTab;
  const [periodPicked, setPeriodPicked] = useState<Period>("days30");
  // "This season" belongs to one arena: All reads 30 days, and a
  // return to one arena brings the season back.
  const period: Period = periodPicked === "season" && kind === "all" ? "days30" : periodPicked;
  const [picked, setPicked] = useState<string | null>(null);
  const [cutting, setCutting] = useState(false);

  const run = routine.run;
  const { online, config } = useApp();
  const countTests = config?.arena.count_test_battles ?? false;
  const [log, saveLog, logRead] = useArenaLog(accountId);
  // THE GAME'S OWN LOG of who attacked our defence, and of the battles
  // played by hand, rolls over after a dozen rows; reading it whenever this
  // page opens with the game up keeps them. The Live Arena and Siege
  // battles played by hand come from the fight archive, game up or not.
  // Merged into the log as stored NOW, so an edit elsewhere is not undone.
  useEffect(() => {
    if (!accountId) return;
    let live = true;
    // A log that cannot be READ is left alone: saving a merge into an empty
    // one would write every kept battle away.
    const load = (): Promise<unknown> =>
      loadStored({ account: accountId }, ARENA_LOG_FAMILY).catch(() => undefined);
    void (async () => {
      const known: unknown = await load();
      if (known === undefined) return;
      const pieces = pieceIndex(data?.pieces ?? []);
      const held = decodeArenaLog(known);
      const [game, hand] = await Promise.all([
        online ? readGameArenaLog(ARENA_KINDS, held, pieces) : null,
        readHandFights(accountId, held, pieces, countTests),
      ]);
      const raw = await load();
      if (raw === undefined || !live) return;
      const stored = decodeArenaLog(raw);
      const next = hand(game ? game(stored) : stored);
      if (next !== stored) saveLog(next);
    })();
    return () => {
      live = false;
    };
    // `saveLog` is rebuilt each render; the read is due once per visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online, accountId, countTests]);
  const [routines] = useRoutines(accountId);
  const { phone } = useWindowShape();

  // Still reading the account or its log: never an empty record for battles
  // that have not arrived.
  if (pending || (accountId && !logRead)) return <PageLoading />;

  // A BOARD on every window but a phone: the page fills the window and never
  // scrolls, the head band stands still, and what scrolls is under the tab
  // strips — the tab's own box (`SCROLL_COLUMN`), or its columns and cards
  // (`docs/ui-rules.md`, "One vertical scrollbar in a stack"). A phone's page
  // scrolls under its pinned band.
  const scroll = (view: ReactNode) => (phone ? view : <Box sx={SCROLL_COLUMN}>{view}</Box>);
  return (
    // A flex gap: `spacing` by margins would undo the band's own.
    <Stack spacing={CONTROLS.gap.section} useFlexGap sx={phone ? undefined : { height: "100%" }}>
      <ArenaTabs
        pinned={phone}
        kind={kind}
        onKind={setKind}
        tab={tab}
        onTab={setTab}
        period={period}
        onPeriod={setPeriodPicked}
        avoided={log.avoided}
        onCut={() => setCutting(true)}
        canCut={log.battles.some((b) => b.kind === kind)}
      />
      {/* No battle of this arena at all: one line and the way to get one,
      never a tab of empty cards. The Avoided list stands on its own. */}
      {!(kind === "all" ? log.battles.length : log.battles.some((b) => b.kind === kind)) &&
      tab !== "avoided" &&
      tab !== "chances" ? (
        scroll(
          <Stack
            direction="row"
            useFlexGap
            sx={{ flexWrap: "wrap", alignItems: "center", gap: CONTROLS.gap.wrap }}
          >
            <Typography variant="hint">{t("arena.empty")}</Typography>
            {onNavigate && (
              <Button onClick={() => onNavigate("routine")}>{t("arena.toRoutine")}</Button>
            )}
          </Stack>,
        )
      ) : (
        <Box sx={phone ? undefined : { ...FLEX_FILL, display: "flex", flexDirection: "column" }}>
          {/* The record and head to head lay out their own columns (each
              scrolls on its own beside the other); every other tab scrolls
              in one box. */}
          {tab === "record" && <RecordTab log={log} kind={kind} period={period} heroOf={heroOf} />}
          {tab === "headToHead" && (
            <HeadToHeadTab log={log} kind={kind} period={period} heroOf={heroOf} />
          )}
          {tab !== "record" &&
            tab !== "headToHead" &&
            scroll(
              <>
                {tab === "champions" && (
                  <ChampionsTab log={log} kind={kind} period={period} heroOf={heroOf} />
                )}
                {tab === "overview" && list && (
                  <OverviewTab log={log} kind={list} period={period} heroOf={heroOf} />
                )}
                {tab === "battles" && (
                  <BattlesTab
                    log={log}
                    kind={kind}
                    period={period}
                    heroOf={heroOf}
                    picked={picked}
                    onPick={setPicked}
                    onSave={saveLog}
                  />
                )}
                {tab === "chances" && list && (
                  <ChancesTab
                    // One list per arena: its read and its picked enemy.
                    key={list}
                    kind={list}
                    log={log}
                    onSave={saveLog}
                    heroOf={heroOf}
                    run={run}
                  />
                )}
                {tab === "matchups" && list && (
                  <MatchupsTab
                    log={log}
                    kind={list}
                    period={period}
                    heroOf={heroOf}
                    onSave={saveLog}
                  />
                )}
                {tab === "defence" && list && (
                  <DefenceTab log={log} kind={list} period={period} heroOf={heroOf} />
                )}
                {tab === "avoided" && list && (
                  <AvoidedTab
                    log={log}
                    kind={list}
                    heroOf={heroOf}
                    board={run?.arena?.board ?? null}
                    leg={legFor(routines, list)}
                    onSave={saveLog}
                  />
                )}
              </>,
            )}
        </Box>
      )}
      <CutDialog
        open={cutting && kind !== "all"}
        kind={kind === "all" ? "classic" : kind}
        log={log}
        onClose={() => setCutting(false)}
        onSave={(next) => {
          saveLog(next);
          setCutting(false);
        }}
      />
    </Stack>
  );
}

/** BOTH TAB ROWS STAY AT THE WINDOW'S TOP: where the
 *  page still scrolls (cards stacked in a narrow window) the cards slide
 *  under them. */
export function ArenaTabs(props: {
  kind: BookKind;
  onKind: (kind: BookKind) => void;
  tab: Tab;
  onTab: (tab: Tab) => void;
  period: Period;
  onPeriod: (period: Period) => void;
  avoided: ArenaLog["avoided"];
  onCut: () => void;
  /** The arena has battles to delete (its ⋯ offers it). */
  canCut?: boolean;
  /** The page scrolls (a phone): the strips pin as its head band. */
  pinned?: boolean;
}) {
  const t = useT();
  const { kind, tab, period } = props;
  const hasList = isArenaKind(kind);
  const seasonFrom = seasonStartMs(kind, useNowMs());
  const avoidedN = props.avoided.filter((a) => a.kind === kind).length;
  const narrow = useWindowShape().narrow;
  // "Delete battles…" destroys — a glyph of its own beside the
  // Period (its dialog asks first), never a second ⋯ beside the strip's,
  // and only where there are battles to delete.
  const cut = kind !== "all" && props.canCut && (
    <IconLabel label={t("arena.cut")}>
      <IconButton aria-label={t("arena.cut")} onClick={props.onCut}>
        <DeleteSweepOutlined sx={{ fontSize: CONTROLS.actionGlyph }} />
      </IconButton>
    </IconLabel>
  );
  // No period on Avoided enemies, nor on the list's Chances.
  const noPeriod = tab === "avoided" || tab === "chances";
  const periodRow = (
    <Box aria-hidden={noPeriod} sx={{ visibility: noPeriod ? "hidden" : "visible" }}>
      <Toolbar>
        <ValueRow
          label={t("arena.periodLabel")}
          value={period}
          onChange={props.onPeriod}
          options={[
            { value: "days7" as Period, label: t("arena.days7") },
            { value: "days30" as Period, label: t("arena.days30") },
            {
              value: "season" as Period,
              label: t("arena.season"),
              disabled: seasonFrom == null,
              hover:
                seasonFrom == null
                  ? t("arena.seasonNoneTip")
                  : t("arena.seasonTip", { when: whenStamp(t, seasonFrom) }),
            },
            { value: "all" as Period, label: t("arena.all") },
          ]}
        />
        {cut}
      </Toolbar>
    </Box>
  );
  // A narrow window: the arena and the period fold into one
  // summary row (a sheet holds them); only the views' strip stays at the top.
  const split = narrow;
  const kinds = [
    { value: "classic" as BookKind, label: t("arena.classic") },
    { value: "tagTeam" as BookKind, label: t("arena.tagTeam") },
    { value: "live" as BookKind, label: t("arena.live") },
    { value: "siege" as BookKind, label: t("arena.siege") },
    { value: "all" as BookKind, label: t("arena.allKinds") },
  ];
  const periodWord = {
    days7: t("arena.days7"),
    days30: t("arena.days30"),
    season: t("arena.season"),
    all: t("arena.all"),
  }[period];
  return (
    <>
      {split && (
        <PickerSummary
          heading={t("arena.pickers")}
          summary={[kinds.find((k) => k.value === kind)?.label, periodWord].join(" · ")}
        >
          <ValueRow
            vertical
            label={t("arena.kindLabel")}
            value={kind}
            onChange={props.onKind}
            options={kinds}
          />
          {periodRow}
        </PickerSummary>
      )}
      <HeadBand off={props.pinned === false}>
        <Stack spacing={split ? 0 : CONTROLS.gap.section}>
          {!split && (
            <ViewTabs
              ariaLabel={t("arena.kindLabel")}
              value={kind}
              onChange={props.onKind}
              tabs={kinds}
            />
          )}
          <ViewTabs
            sub
            ariaLabel={t("arena.tabs")}
            value={tab}
            onChange={props.onTab}
            tabs={[
              { value: "record" as Tab, label: t("arena.tabRecord") },
              { value: "champions" as Tab, label: t("arena.tabChampions") },
              { value: "headToHead" as Tab, label: t("arena.tabHeadToHead") },
              { value: "battles" as Tab, label: t("arena.tabBattles") },
              { value: "overview" as Tab, label: t("arena.tabOverview") },
              { value: "matchups" as Tab, label: t("arena.tabMatchups") },
              { value: "defence" as Tab, label: t("arena.tabDefence") },
              {
                value: "avoided" as Tab,
                label: t("arena.tabAvoided"),
                mark: avoidedN > 0 ? <CountBadge label={String(avoidedN)} /> : undefined,
              },
              { value: "chances" as Tab, label: t("arena.tabChances") },
            ].filter((x) => hasList || BOOK_TABS.includes(x.value))}
            // Kept on every view and only hidden on Avoided enemies: the strip
            // must not change height under the tabs.
            trailing={split ? undefined : periodRow}
          />
        </Stack>
      </HeadBand>
    </>
  );
}

/** "Delete battles…": one arena's battles older than
 *  a span, gone for good — an old meta cut by hand. Says how many first. */
function CutDialog(props: {
  open: boolean;
  kind: LogKind;
  log: ArenaLog;
  onClose: () => void;
  onSave: (log: ArenaLog) => void;
}) {
  const t = useT();
  const now = useNowMs();
  const [days, setDays] = useState("30");
  const next = deleteBefore(props.log, props.kind, now - Number(days) * DAY_MS);
  const gone = props.log.battles.length - next.battles.length;
  return (
    <AppDialog
      open={props.open}
      onClose={props.onClose}
      size="form"
      title={t("arena.cutTitle")}
      lead={t("arena.cutLead")}
      action={{
        label: t("arena.cutAction", { count: gone }),
        onClick: () => props.onSave(next),
        disabled: gone === 0,
        disabledReason: t("arena.cutNone"),
        destructive: true,
      }}
    >
      <ValueRow
        label={t("arena.cutOlder")}
        value={days}
        onChange={setDays}
        options={CUT_DAYS.map((n) => ({
          value: String(n),
          label: t("arena.daysN", { n }),
        }))}
      />
    </AppDialog>
  );
}
const CUT_DAYS = [7, 30, 90] as const;

/** Our name over our face strip: the box fills the face slot and, like the
 *  faces, stands at its right edge, so the name ends where the faces end —
 *  and still shows for a battle that kept no faces. The name is cut to the
 *  slot (its hover shows it whole); it never widens it. */
// Our faces start the row (`PickMenuRow`), so their name over
// them starts where they do.
const NAME_OVER_FACES = {
  display: "grid",
  justifyItems: "start",
  width: "100%",
} as const;
const NAME_FITS_FACES = {
  width: 0,
  minWidth: "100%",
  textAlign: "left",
} as const;

/** An instant whose clock is the widest a day has, in any format. */
const WIDEST_CLOCK_MS = new Date(2000, 0, 1, 23, 58).getTime();
/** A battle row's trailing tracks: one mark, one ⋯, and a clock or a
 *  short stamp. The Routine log's lines take the same, to line up. A clock
 *  track is as wide as the user's own clock at its widest — "23:58" or
 *  "11:58 PM" — in digit widths, with half a digit to spare. */
const battleTracks = (clock?: boolean) => ({
  status: CONTROLS.battleRow.status,
  actions: CONTROLS.battleRow.actions,
  when: clock ? `${whenClock(WIDEST_CLOCK_MS).length + 0.5}ch` : CONTROLS.pickRow.when,
});

/** A track's width as a CSS length: a number is px. */
const cssLen = (v: number | string) => (typeof v === "number" ? `${v}px` : v);

/** The container query under which a battle row's length goes under its
 *  middle (`battleRowGrid`). */
const VS_NARROW = `@container (max-width: ${CONTROLS.layout.battleVsW}px)` as const;
/** ONE GRID for every row of a battle list —
 *  an arena battle and a step's line alike (the Routine page's log), so
 *  whatever the step, a row ends in the same columns: how long it ran, the
 *  result, the clock, the ⋯ at the right end (`docs/ui-rules.md`). What
 *  differs by step stands in the two tracks before them: the lead (a line's
 *  faces, our team) and the middle (a line's words; their team, the points,
 *  the chance and both powers). A narrower list puts the length under the
 *  middle; a narrow one the lead on a line of its own too. The result, the
 *  clock and the ⋯ keep the right edge. Its box sits inside one with
 *  `containerType: "inline-size"`. */
export const battleRowGrid = (clock?: boolean) => {
  const { status, when, actions } = battleTracks(clock);
  const tail = `${cssLen(status)} ${cssLen(when)} ${cssLen(actions)}`;
  // A team of five whatever the row holds, so every row's middle starts at
  // one x; more faces overlap in it (`FitFaceStrip`).
  const lead = `${CONTROLS.faceStripW(5)}px`;
  return {
    display: "grid",
    gridTemplateAreas: '"lead main len mark when more"',
    gridTemplateColumns: `${lead} minmax(0, 1fr) ${CONTROLS.routineLog.lengthW}px ${tail}`,
    columnGap: CONTROLS.gap.toolbar,
    rowGap: 0,
    alignItems: "center",
    // The result, the clock and the ⋯ stay on the middle's line, never
    // centred over it and the length: the points and the result then
    // share one line.
    [VS_NARROW]: {
      gridTemplateAreas: '"lead main mark when more" "lead len . . ."',
      gridTemplateColumns: `${lead} minmax(0, 1fr) ${tail}`,
      "& [data-row-len]": { justifyContent: "flex-start" },
    },
    [`@container (max-width: ${CONTROLS.layout.battleVsStackW}px)`]: {
      gridTemplateAreas: '"lead lead lead lead" "main mark when more" "len . . ."',
      gridTemplateColumns: `minmax(0, 1fr) ${tail}`,
    },
  } as const;
};

/** The grid's length cell — the turns and the time a battle ran;
 *  empty when it kept neither. */
export function RowLength(props: { turns?: number | null; ms?: number | null; label: string }) {
  const t = useT();
  const { turns, ms } = props;
  return (
    <Box
      data-row-len=""
      sx={{ gridArea: "len", display: "flex", justifyContent: "flex-end", minWidth: 0 }}
    >
      {(turns != null || ms != null) && (
        <IconLabel label={props.label}>
          <Stack
            direction="row"
            sx={{ alignItems: "center", gap: CONTROLS.gap.wrap, color: "text.secondary" }}
          >
            {turns != null && (
              <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.moves.tmGap }}>
                <TURN_ICON sx={{ fontSize: CONTROLS.moves.tmGlyph }} />
                <Typography variant="hint" sx={{ ...TABULAR, color: "inherit" }}>
                  {turns}
                </Typography>
              </Stack>
            )}
            {ms != null && (
              <Typography variant="hint" noWrap sx={{ ...TABULAR, color: "inherit" }}>
                {spanLabel(t, ms)}
              </Typography>
            )}
          </Stack>
        </IconLabel>
      )}
    </Box>
  );
}

/** One battle as ONE row on the list's grid
 *  (`battleRowGrid`) — our team leads, their team, the points and the facts
 *  (the chance, both powers) stand in the middle, and the length, the
 *  result, the clock and the ⋯ end it, where every row of the list ends. A
 *  list too narrow for both powers drops them and keeps the chance, one
 *  narrower still drops the chance too (the detail card keeps them all).
 *  `ruled`: a hairline under the row. */
function BattleVsRow(p: {
  selected: boolean;
  onClick: () => void;
  ours: ReactNode;
  theirs: ReactNode;
  status?: ReactNode;
  when: string;
  whenTip: ReactNode;
  clock?: boolean;
  battleMs?: number | null;
  count?: ReactNode;
  tip?: ReactNode;
  facts?: ReactNode;
  menu: { title: string; open: (at: MenuAt) => void };
  ruled?: boolean;
}) {
  const t = useT();
  return (
    <Box
      data-cursor={p.selected ? "true" : undefined}
      {...rowMenuProps(p.menu.title, p.menu.open)}
      sx={{
        containerType: "inline-size",
        ...(p.ruled && { borderBottom: CONTROLS.hairline, borderColor: "divider" }),
      }}
    >
      <Box
        role="button"
        onClick={p.onClick}
        sx={{
          ...battleRowGrid(p.clock),
          px: CONTROLS.pad.box,
          py: CONTROLS.pickRow.padY,
          cursor: "pointer",
          bgcolor: p.selected ? "action.selected" : undefined,
          "&:hover": { bgcolor: p.selected ? "action.selected" : "action.hover" },
          // What fits stays (the detail card keeps them all): both powers
          // from a list this wide on, the chance from the next width down.
          [`@container (max-width: ${CONTROLS.layout.battleFactsW}px)`]: {
            "& [data-vs-power]": { display: "none" },
            "& [data-vs-facts]": { minWidth: CONTROLS.routineLog.factsChanceW },
          },
          // (The grid's own rule for this width, the chance added to it.)
          [VS_NARROW]: {
            ...battleRowGrid(p.clock)[VS_NARROW],
            "& [data-vs-facts]": { display: "none" },
          },
        }}
      >
        <Box sx={{ gridArea: "lead", minWidth: 0 }}>{p.ours}</Box>
        <Stack
          direction="row"
          sx={{ gridArea: "main", alignItems: "center", gap: CONTROLS.gap.section, minWidth: 0 }}
        >
          <Box sx={{ minWidth: 0, flex: "1 1 0" }}>{p.theirs}</Box>
          {p.count && <Box sx={{ flex: "0 0 auto", ...TABULAR }}>{p.count}</Box>}
          {/* Always there, empty for a hand fight: the points before it end
              at one x on every row. */}
          <Stack
            data-vs-facts=""
            sx={{
              alignItems: "flex-start",
              minWidth: CONTROLS.routineLog.factsW,
              flex: "0 0 auto",
              ...TABULAR,
            }}
          >
            {p.facts}
          </Stack>
        </Stack>
        <RowLength ms={p.battleMs} label={t("book.tileLength")} />
        <Box sx={{ gridArea: "mark", display: "flex", justifyContent: "flex-end" }}>{p.status}</Box>
        <Box sx={{ gridArea: "when", textAlign: "right", minWidth: 0, ...TABULAR }}>
          <IconLabel label={p.whenTip} detail={p.tip} bare>
            <Typography data-when="" variant="hint" noWrap sx={{ color: "text.primary" }}>
              {p.when}
            </Typography>
          </IconLabel>
        </Box>
        <Box sx={{ gridArea: "more" }}>
          <IconLabel label={t("common.more")} detail={t("common.moreDetail")}>
            <IconButton
              aria-label={t("common.more")}
              onClick={(e) => {
                e.stopPropagation();
                p.menu.open(menuUnder(e.currentTarget));
              }}
            >
              <MoreHorizRounded sx={{ fontSize: CONTROLS.actionGlyph }} />
            </IconButton>
          </IconLabel>
        </Box>
      </Box>
    </Box>
  );
}

/** Our side in a battle row's lead. One team is one strip; a
 *  Tag Team's three are three strips side by side, one face each and the
 *  "+N" of the rest (named on its hover) — nine faces in one strip, or
 *  three in a third of it, overlapped past reading. `sizes`: each team's
 *  faces, in the strip's order. */
function LeadTeams(props: {
  strip: { champs: ArtFace[]; sourceOf: (c: { typeId: number }, k: number) => FaceSource };
  sizes: number[];
  markOf?: ComponentProps<typeof FitFaceStrip>["markOf"];
}) {
  const { strip, sizes } = props;
  if (sizes.length < 2)
    // The right-click stays the battle row's own menu.
    return (
      <FitFaceStrip {...strip} max={Number.MAX_SAFE_INTEGER} markOf={props.markOf} menu={false} />
    );
  return (
    // As wide as the lead (its grid puts a strip at its start, at its own
    // width): each third then fits its faces to its share.
    <Stack direction="row" sx={{ gap: CONTROLS.gap.toolbar, minWidth: 0, width: "100%" }}>
      {sizes.map((n, g) => {
        const at = sizes.slice(0, g).reduce((a, x) => a + x, 0);
        return (
          <Box key={g} sx={{ flex: "1 1 0", minWidth: 0 }}>
            <FitFaceStrip
              champs={strip.champs.slice(at, at + n)}
              sourceOf={(c, k) => strip.sourceOf(c, at + k)}
              size={CONTROLS.avatar.pickRowEnemy}
              max={1}
              markOf={props.markOf}
              menu={false}
            />
          </Box>
        );
      })}
    </Stack>
  );
}

/** An enemy's clan tag beside their name ("[TAG]"), its hover naming it;
 *  nothing without one. The enemy list and the battle rows alike. `name`:
 *  the clan's full name, read with the tag wherever it is known,
 *  after the tag — cut first when the row is tight, the tag never. Two
 *  items of the row it stands in (a flex row), so the name shrinks against
 *  the row's other text. */
export function ClanTag({ tag, name }: { tag: string | undefined; name?: string | null }) {
  const t = useT();
  if (!tag) return null;
  return (
    <>
      <IconLabel bare label={t("book.clanLabel")}>
        <Typography
          component="span"
          variant="hint"
          data-testid="clan-tag"
          sx={{ whiteSpace: "nowrap", flexShrink: 0 }}
        >
          {t("book.clanTag", { tag })}
        </Typography>
      </IconLabel>
      {name && (
        <TruncatedText
          variant="hint"
          text={name}
          data-testid="clan-name"
          sx={{ minWidth: 0, flexShrink: CLAN_NAME_SHRINK }}
        />
      )}
    </>
  );
}
/** How much faster the clan's name gives way than the rest of its row. */
const CLAN_NAME_SHRINK = 1000;

/** A battle row's facts, each where it was read — the chance
 *  it was picked at and both teams' power. */
function BattleFacts({ b }: { b: ArenaBattle }) {
  const t = useT();
  return (
    <>
      {b.chance != null && (
        <Typography variant="hint" sx={{ whiteSpace: "nowrap" }}>
          <ChanceGlyph
            pct={Math.round(b.chance * 100)}
            words={t("arena.predicted", { pct: Math.round(b.chance * 100) })}
          />
        </Typography>
      )}
      {(b.myPower ?? 0) > 0 && b.enemyPower > 0 && (
        <Typography component="span" variant="hint" data-vs-power="" sx={{ whiteSpace: "nowrap" }}>
          <PowerValue value={b.myPower!} of="team" /> <Glyph of="against" />{" "}
          <PowerValue value={b.enemyPower} of="team" />
        </Typography>
      )}
    </>
  );
}

/**
 * RECORDED BATTLES AS ROWS — the Arena page's Battles tab and a playing
 * leg's battles alike. Your team's faces lead the row, the opponents ride
 * its detail line. With `onOpen` the host shows the picked one (the Battles
 * tab's detail pane); without, a click opens it under its row.
 */
export function BattleRows(props: {
  /** Newest first. */
  battles: readonly ArenaBattle[];
  heroOf: HeroOf;
  log: ArenaLog;
  onSave: (log: ArenaLog) => void;
  openId?: string | null;
  onOpen?: (id: string) => void;
  /** Other rows woven in by time, newest first like the battles (the
   *  Routine page's log: what each step said between its battles). */
  between?: readonly { key: string; atMs: number; node: ReactNode }[];
  /** A leading column before each battle row (the step that played it):
   *  the woven-in rows lead with the same column, so it lines up. */
  leadOf?: (b: ArenaBattle) => ReactNode;
  /** The instant the rows read against (the learn-from window): a past
   *  day's list (the Routine page's log) passes that day's end. Absent, now. */
  nowMs?: number;
  /** The list is ONE day, named in its title (the Routine page's log): each
   *  row shows its clock. Reading "yesterday" against the day's end said it
   *  of every row before midnight, since a game day spans two calendar days. */
  clock?: boolean;
  /** The page's Period (window rule), for a face the battle kept nothing
   *  on; absent, Learn from. */
  sinceMs?: number;
  /** Every row drawn, not a page at a time: the camera is taking the
   *  list's picture, and a row not drawn would be missing from it. */
  whole?: boolean;
  /** A battle's rounds in the order its faces stand (`findInBattle`), so
   *  the team a search found is not behind the "+N". Absent, as played. */
  roundsOf?: (b: ArenaBattle) => readonly number[] | undefined;
  /** Battles still playing (the Routine page's Today): drawn as every row, with the turning mark where the
   *  ending will stand and no learned badge. */
  playing?: ReadonlySet<string>;
}) {
  const t = useT();
  const enemyMenu = useEnemyMenu(props.log, props.onSave);
  // A Live Arena battle's menu bans their champions in the team that played.
  const banMenu = useLiveBanMenu({ log: props.log, onSave: props.onSave });
  const realNow = useNowMs();
  const now = props.nowMs ?? realNow;
  // Each face as herself: her leader's aura out (`soloBuilds`).
  const est = useAuraEstimate(props.battles);
  const [ownOpen, setOwnOpen] = useState<string | null>(null);
  const openId = props.onOpen ? (props.openId ?? null) : ownOpen;
  // THE ROW AS A PICTURE (a win or a loss to post): a
  // row that opens under itself is copied open, as the screen shows it. A
  // shut one opens first and stays open, so what was copied is in view.
  const [shot, setShot] = useState<{ ok: boolean; why?: string } | null>(null);
  const copyRow = async (b: ArenaBattle) => {
    setOwnOpen(b.id);
    // Two frames: the row draws open and its measured face strips settle.
    await nextFrame();
    await nextFrame();
    try {
      const el = keys.ref.current?.querySelector<HTMLElement>(
        `[data-battle-row="${CSS.escape(b.id)}"]`,
      );
      if (el) await writeImage(await nodeShotBytes(el, CONTROLS.shotW.battleList));
      setShot({ ok: el != null });
    } catch (err) {
      setShot({ ok: false, why: uiMsgFromError(t, err) });
    }
  };
  const { config } = useApp();
  const h = learnFromConfig(config, now);
  // A page of rows at a time, the next when the list's foot scrolls into
  // view: every row draws a dozen portraits, and a record of hundreds drawn
  // at once took seconds to open.
  const [shown, setShown] = useState(BATTLE_PAGE);
  const footRef = useRef<HTMLDivElement | null>(null);
  // Battles and the rows between them, newest first, paged together. Only
  // rows woven in need the sort: the battles come newest first.
  const { battles, between } = props;
  const rows = useMemo(
    (): ({ k: "b"; b: ArenaBattle } | { k: "n"; key: string; node: ReactNode })[] =>
      between?.length
        ? [
            ...battles.map((b) => ({ k: "b" as const, b, at: b.atMs })),
            ...between.map((n) => ({ k: "n" as const, key: n.key, node: n.node, at: n.atMs })),
          ].sort((x, y) => y.at - x.at)
        : battles.map((b) => ({ k: "b" as const, b })),
    [battles, between],
  );
  const drawn = props.whole ? rows.length : shown;
  const more = drawn < rows.length;
  /** A battle picked by click or key: opened — a click on the one open
   *  under its row shuts it (`toggle`). */
  const pickBattle = (b: ArenaBattle, toggle = false) => {
    if (props.onOpen) props.onOpen(b.id);
    else setOwnOpen(toggle && openId === b.id ? null : b.id);
  };
  // The list walks by key (`useListKeys`): a battle past the drawn page draws
  // the rows up to it.
  const keys = useListKeys(
    battles.map((b) => b.id),
    openId,
    (id) => {
      const b = battles.find((x) => x.id === id);
      if (!b) return;
      pickBattle(b);
      const at = rows.findIndex((r) => r.k === "b" && r.b.id === id);
      setShown((n) => Math.max(n, at + 1));
    },
  );
  useEffect(() => {
    const el = footRef.current;
    if (!el || !more) return;
    const io = new IntersectionObserver(([e]) => {
      if (e?.isIntersecting) setShown((n) => n + BATTLE_PAGE);
    });
    io.observe(el);
    return () => io.disconnect();
  }, [more, shown]);
  return (
    <Box sx={{ minWidth: 0 }}>
      <Stack {...keys} spacing={CONTROLS.gap.wrap} sx={PANE_SX_CURSOR}>
        {enemyMenu.menu}
        {banMenu.menu}
        {rows.slice(0, drawn).map((r) => {
          if (r.k === "n") return <Box key={r.key}>{r.node}</Box>;
          const { b } = r;
          const when = props.clock ? whenClock(b.atMs) : whenLabel(t, b.atMs, now).short;
          const open = openId === b.id;
          const draft = draftMarks(b);
          const builds = buildsWithPicked(
            b,
            b.fights.flatMap((f) => soloBuilds(f.builds, est)),
          );
          // Each face opens its champion as THIS battle had them, slot by slot.
          // Joined in board order, then both put in the rounds' order.
          const rounds = props.roundsOf?.(b);
          const strip = (teams: number[][], side: Side) => {
            const ids = teams.flat();
            const worn = buildsInOrder(
              ids.map((typeId) => ({ typeId })),
              builds,
              side === "ours",
            );
            const board = faces(ids, props.heroOf, side === "ours" ? worn : undefined);
            const slots = slotsByRound(teams, rounds ?? [...teams.keys()]);
            return {
              champs: slots.map((i) => board[i]),
              sourceOf: battleFaces(
                b,
                slots.map((i) => worn[i]),
                side,
                props.sinceMs,
              ),
            };
          };
          const picture = props.onOpen ? undefined : () => void copyRow(b);
          // Only a real name: a team the faces below already show needs no
          // "not saved" over it.
          const teamNames = (rounds?.flatMap((i) => b.teams[i] ?? []) ?? b.teams)
            .map((x) => x.name)
            .filter(Boolean)
            .join(" · ");
          return (
            <Box key={b.id} data-battle-row={b.id}>
              {/* The lead stands in the row's own padding, as a woven-in
                row's does; the battle row takes the rest. */}
              <Stack
                direction="row"
                sx={{ alignItems: "center", minWidth: 0, pl: props.leadOf ? CONTROLS.pad.box : 0 }}
              >
                {props.leadOf?.(b)}
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <BattleVsRow
                    // A list that weaves in other rows (the Routine page's
                    // log) has step lines that carry no rule; its battle
                    // rows go without one too, so the log reads as one list.
                    ruled={props.between == null}
                    selected={open}
                    onClick={() => pickBattle(b, true)}
                    ours={
                      <Box sx={NAME_OVER_FACES}>
                        <TruncatedText
                          variant="body"
                          sx={NAME_FITS_FACES}
                          text={teamNames || " "}
                        />
                        {/* A Tag Team's three teams: a face each and
                              the count of the rest, side by side. */}
                        <LeadTeams
                          strip={strip(ourTeams(b), "ours")}
                          sizes={(rounds ?? [...ourTeams(b).keys()]).map(
                            (i) => ourTeams(b)[i]?.length ?? 0,
                          )}
                          markOf={draft ? (c) => draft.mark(c.typeId, true) : undefined}
                        />
                      </Box>
                    }
                    theirs={
                      <Stack sx={{ minWidth: 0 }}>
                        <Stack
                          direction="row"
                          sx={{ alignItems: "center", gap: CONTROLS.gap.wrap, minWidth: 0 }}
                        >
                          <TruncatedText
                            variant="body"
                            text={b.enemyName || t("arena.noEnemyName")}
                          />
                          <ClanTag tag={enemyClanOf(b)} name={enemyClanNameOf(b)} />
                          {props.playing?.has(b.id)
                            ? null
                            : learnedBadge(learnedOf(b, props.log, h), b.test)}
                          {b.how === "hand" && (
                            <Glyph of="byHand" words={t("arena.playedByHand")} />
                          )}
                        </Stack>
                        <FitFaceStrip
                          {...strip(b.enemyTeams, "theirs")}
                          whole
                          size={CONTROLS.avatar.pickRowEnemy}
                          markOf={draft ? (c) => draft.mark(c.typeId, false) : undefined}
                        />
                      </Stack>
                    }
                    status={
                      props.playing?.has(b.id) ? (
                        <PlayingMark />
                      ) : b.won == null ? undefined : (
                        <OutcomeMark victory={b.won} />
                      )
                    }
                    when={when}
                    whenTip={<WhenTip ms={b.atMs} />}
                    clock={props.clock}
                    battleMs={b.battleMs}
                    tip={
                      draft
                        ? draft.line(t, props.heroOf)
                        : battleTip(t, b, triesOf(props.log).get(b.id))
                    }
                    count={
                      b.points == null ? undefined : b.points >= 0 ? (
                        <Typography variant="good">
                          {t("arena.pointsWon", { n: b.points })}
                        </Typography>
                      ) : (
                        <Typography variant="warn">
                          {t("arena.pointsLost", { n: Math.abs(b.points) })}
                        </Typography>
                      )
                    }
                    facts={<BattleFacts b={b} />}
                    menu={
                      isListBattle(b)
                        ? {
                            title: t("arena.enemyTitle"),
                            open: enemyMenu.open(
                              {
                                kind: b.kind,
                                battleId: b.id,
                                userId: b.enemyId,
                                name: b.enemyName,
                                teams: b.enemyTeams,
                                teamPower: b.enemyPower,
                              },
                              picture,
                            ),
                          }
                        : {
                            title: t("arena.enemyTitle"),
                            open: banMenu.openBattle(
                              b.enemyName || t("arena.noEnemyName"),
                              faces(b.enemyTeams.flat(), props.heroOf).map((c) => ({
                                typeId: c.typeId,
                                name: c.name ?? t("arena.champGone"),
                              })),
                              b.draft?.teamId ?? null,
                              b.id,
                              picture,
                              b.kind === "live",
                            ),
                          }
                    }
                  />
                </Box>
              </Stack>
              {open && !props.onOpen && (
                <BattleDetail b={b} heroOf={props.heroOf} log={props.log} sinceMs={props.sinceMs} />
              )}
            </Box>
          );
        })}
        {more && <Box ref={footRef} sx={{ minHeight: CONTROLS.pickRow.minH }} />}
        <Snackbar
          open={shot != null}
          autoHideDuration={4000}
          onClose={() => setShot(null)}
          message={
            shot && (
              <Stack>
                <span>{t(shot.ok ? "battle.shotCopied" : "battle.shotFailed")}</span>
                {shot.why && <Typography variant="hint">{shot.why}</Typography>}
              </Stack>
            )
          }
        />
      </Stack>
    </Box>
  );
}
/** Battle rows drawn per page (`BattleRows`). */
const BATTLE_PAGE = 30;

/** THE STRONGEST CHAMPIONS (the hardest enemy
 *  champions and the champions that win together were one question): one,
 *  two, three or four, as tabs, every number the model's — one champion's
 *  own strength, a group's what it adds beyond each alone — either side.
 *  A face reads as met on their side; a group's, as met in that group,
 *  beside their usual numbers.
 *  Hidden while no tab says anything. */
type GroupSize = 1 | 2 | 3 | 4;
export function StrongCard(props: {
  groups: Record<GroupSize, GroupStrength[]>;
  heroOf: HeroOf;
  /** The page's averages: the Overview's arena over its Period. */
  scope: MetScope;
}) {
  const t = useT();
  type Size = "1" | "2" | "3" | "4";
  const [size, setSize] = useSessionState<Size>("arena:togetherSize", () => "1");
  const sizes = ["1", "2", "3", "4"] as const;
  if (sizes.every((n) => !props.groups[Number(n) as GroupSize].length)) return null;
  const shown = size;
  const rows = props.groups[Number(shown) as GroupSize];
  const label = {
    "1": t("arena.together1"),
    "2": t("arena.together2"),
    "3": t("arena.together3"),
    "4": t("arena.together4"),
  };
  return (
    <Card fill title={t("arena.strongTitle")} tip={cardTip([t("arena.strongTip")])}>
      <ViewTabs
        sub
        ariaLabel={t("arena.togetherTabs")}
        value={shown}
        onChange={(v) => setSize(v as Size)}
        tabs={sizes.map((n) => ({ value: n, label: label[n] }))}
      />
      <Box
        sx={{
          // ONE line a group — the faces (a hover names each),
          // how often met, the figure at the row's end (`FACE_ROWS`).
          ...FACE_ROWS,
          ...CARD_LIST,
        }}
      >
        {!rows.length && (
          <Typography variant="hint" sx={WHOLE_ROW}>
            {t("arena.togetherNone")}
          </Typography>
        )}
        {rows.map((x) => (
          <Box key={x.members.join(",")} sx={ROW}>
            <>
              <FaceStrip
                champs={faces(x.members, props.heroOf)}
                count={x.members.length}
                size={CONTROLS.avatar.pickRowEnemy}
                // Each as met on THEIR side (your own
                // builds you know), in the battles the group fought together,
                // set against her usual.
                sourceOf={(c): FaceSource =>
                  x.members.length > 1
                    ? {
                        k: "met",
                        side: "theirs",
                        typeId: c.typeId,
                        scope: { ...props.scope, comp: x.members },
                        group: {
                          names: x.members
                            .filter((m) => m !== baseTypeId(c.typeId))
                            .map((m) =>
                              markName(champName(props.heroOf, m) ?? t("arena.champGone")),
                            )
                            .join(" · "),
                        },
                      }
                    : metSourceOf("theirs", props.scope)(c)
                }
              />

              <Typography variant="hint" sx={{ textAlign: "left" }}>
                <Figure
                  text={t("arena.metShort", { count: x.n })}
                  words={t("arena.met", { count: x.n })}
                />
              </Typography>
            </>
            <Typography variant="good" sx={{ textAlign: "right" }}>
              {`+${Math.round(x.points)}`}
            </Typography>
          </Box>
        ))}
      </Box>
    </Card>
  );
}

/** The word for each axis a build is measured on (`buildProfiles`). */
const AXIS_WORD: Record<ProfileAxis, I18nKey> = {
  speed: "arena.axisSpeed",
  accuracy: "arena.axisAccuracy",
  resistance: "arena.axisResistance",
  bulk: "arena.axisBulk",
  crit: "arena.axisCrit",
};

/** What a champion is usually built for, as one line: the axes their
 *  recorded builds stand out on, or that they are built evenly. */
function builtForLine(t: TranslateFn, p: BuildProfile): string {
  const axes = builtFor(p);
  return axes.length
    ? t("arena.builtFor", { axes: axes.map((a) => t(AXIS_WORD[a])).join(" · "), count: p.builds })
    : t("arena.builtEven", { count: p.builds });
}

/** A champion's gear needs, the words over her face's card (`info`): the
 *  stats their wins reached, in the stat colours, and the effect sets worn
 *  in most of them. Her name is the card's own header under it. */
function NeedsCard(props: {
  battles: readonly ArenaBattle[];
  typeId: number;
  est: AuraEstimate;
  /** Their usual build, where the log kept any. */
  profile?: BuildProfile;
}) {
  const t = useT();
  // Read only while the hover is open: the plate mounts with it.
  const n: GearNeeds | null = useMemo(
    () => gearNeeds(props.battles, props.typeId, CONTROLS.arena.fewBattles, props.est),
    [props.battles, props.typeId, props.est],
  );
  return (
    <Stack spacing={CONTROLS.gap.section}>
      <Box>
        {props.profile && (
          <Typography variant="hint" component="div">
            {builtForLine(t, props.profile)}
          </Typography>
        )}
        <Typography variant="hint" component="div">
          {n ? t("arena.needsFrom", { wins: n.wins, losses: n.losses }) : t("arena.needsNone")}
        </Typography>
      </Box>
      {n && (
        <StatGrid
          rows={n.stats.map((st) => {
            const axis = NEED_AXIS[st.role]!;
            return {
              key: st.role,
              label: <StatName axis={axis} />,
              value: (
                <Typography variant="body">
                  {t("arena.needAtLeast", { value: fmtStatAmount(axis, st.need) })}
                </Typography>
              ),
              value2: (
                <Typography variant="hint">
                  {st.lossMid == null
                    ? ""
                    : t("arena.needLosses", { value: fmtStatAmount(axis, st.lossMid) })}
                </Typography>
              ),
            };
          })}
        />
      )}
      {n && (
        <WornRows
          heading={t("arena.spreadSets")}
          total={n.wins}
          rows={n.sets.map(([id, share]) => ({
            id,
            count: Math.round(share * n.wins),
            ...setRow(id, t),
          }))}
        />
      )}
      {n && <ExtrasWorn worn={n} total={n.wins} />}
    </Stack>
  );
}

/** What a team to build's chance rests on: the four
 *  and every smaller group of them that fought together, each with its own
 *  record and the chance that gives, then each champion's own. */
function BuildGroupsCard(props: { rec: Recommended; heroOf: HeroOf }) {
  const t = useT();
  const { rec } = props;
  const rows = [
    rec,
    ...rec.groups.filter((g) => g.members.length > 1 && g.battles > 0),
    ...rec.groups.filter((g) => g.members.length === 1),
  ];
  return (
    <Stack spacing={CONTROLS.gap.section}>
      <Typography variant="hint">{t("arena.buildGroupsLead")}</Typography>
      <Box sx={tableSx(`auto minmax(0, 1fr) ${CONTROLS.arena.numW}px`)}>
        {rows.map((g) => (
          <Box key={g.members.join(",")} sx={ROW}>
            <FaceStrip
              champs={faces(g.members, props.heroOf)}
              count={g.members.length}
              size={CONTROLS.avatar.pickRowEnemy}
              // Inside the % cell's plate: no card of their own (`inPlate`).
              sourceOf={(c) => ({ k: "kind", typeId: c.typeId })}
            />
            <Typography variant="hint">
              {g.battles ? (
                <Figure
                  text={t("common.ofShort", { n: g.won, total: g.battles })}
                  words={t("arena.buildWonOf", { won: g.won, count: g.battles })}
                />
              ) : (
                t("arena.buildNever")
              )}
            </Typography>
            <Typography variant="mono" sx={{ textAlign: "right" }}>
              {t("optimizer.percent", { n: Math.round(g.p * 100) })}
            </Typography>
          </Box>
        ))}
      </Box>
    </Stack>
  );
}

/** A team to build's line under its faces: its own record, or — a tested
 *  three and one swap — who joins which record. */
function buildLine(t: TranslateFn, r: Recommended, heroOf: HeroOf): string {
  const name = (c: number) => champName(heroOf, c) ?? t("arena.champGone");
  if (r.swap) return t("arena.buildSwap", { in: name(r.swap.in), out: name(r.swap.out) });
  return t("arena.buildTogether", { won: r.won, count: r.battles });
}

/**
 * TEAMS TO BUILD: from the champions you own, the
 * fours you fielded and their swaps of one champion for one built alike
 * (`teamsToBuild`). Each face's hover says what that champion is usually
 * built for and what they wore to win, on either side: stats, sets,
 * blessings, relics and masteries. The row says what the team has behind
 * it — its record as a four, or who came in for whom — and the
 * percentage's hover lists every group's record.
 */
export function TeamsToBuild(props: {
  log: ArenaLog;
  kind: ArenaKind;
  battles: readonly ArenaBattle[];
  heroOf: HeroOf;
  /** The champions a swap can come from: yours. */
  champions: readonly Pick<UiChampion, "typeId">[];
}) {
  const t = useT();
  const { champions } = props;
  const est = useAuraEstimate(props.log.battles);
  // Read once an hour at most, as the battles' weights move per hour.
  const hour = Math.floor(useNowMs() / HOUR_MS);
  const { config } = useApp();
  const profiles = useMemo(
    () => buildProfiles(props.log.battles, learnFromConfig(config, hour * HOUR_MS)),
    [props.log.battles, config, hour],
  );
  const recs = useMemo(
    () =>
      teamsToBuild(
        props.log,
        props.kind,
        learnFromConfig(config, hour * HOUR_MS),
        champions,
        profiles,
      ),
    [champions, props.log, props.kind, config, hour, profiles],
  );
  const saved = useMemo(
    () => new Set([...teamChamps(props.battles).values()].map(teamKey)),
    [props.battles],
  );
  if (!recs.length) return null;
  return (
    <Card
      fill
      title={t("arena.buildTitle")}
      tip={cardTip([t("arena.buildOrderTip", { count: MIN_TOGETHER })])}
    >
      <Box
        sx={{
          ...FACE_ROWS,
          ...CARD_LIST,
        }}
      >
        {recs.map((r) => {
          const key = teamKey(r.members);
          return (
            <Box key={key} sx={ROW}>
              <>
                {/* Her identity card, her gear needs on a plate above it
                  (`info`). A strip of its own: `FaceStrip` takes no words
                  per face. */}
                <Stack direction="row" sx={{ gap: CONTROLS.gap.wrap, flexShrink: 0 }}>
                  {faces(r.members, props.heroOf).map((c, i) => (
                    <ChampFace
                      key={i}
                      champ={c}
                      name={c.name ?? t("arena.champGone")}
                      source={{ k: "kind", typeId: c.typeId }}
                      info={
                        <NeedsCard
                          battles={props.log.battles}
                          typeId={c.typeId}
                          est={est}
                          profile={profiles.get(baseTypeId(c.typeId))}
                        />
                      }
                    >
                      <ArtAvatar face={c} size={CONTROLS.avatar.pickRowEnemy} />
                    </ChampFace>
                  ))}
                </Stack>
                {/* What it lacks and whether it is saved, in ONE
                    column (`FACE_ROWS`); the badge wraps under the words
                    only where both cannot fit. */}
                <Stack
                  direction="row"
                  sx={{
                    flexWrap: "wrap",
                    alignItems: "center",
                    columnGap: CONTROLS.gap.toolbar,
                    minWidth: 0,
                  }}
                >
                  <Typography variant="hint" sx={{ minWidth: 0 }}>
                    {buildLine(t, r, props.heroOf)}
                  </Typography>
                  {saved.has(key) && <CountBadge label={t("arena.buildSaved")} />}
                </Stack>
              </>
              <HoverCard fill content={<BuildGroupsCard rec={r} heroOf={props.heroOf} />}>
                <Typography variant="mono" sx={{ textAlign: "right", alignSelf: "center" }}>
                  {t("optimizer.percent", { n: Math.round(r.p * 100) })}
                </Typography>
              </HoverCard>
            </Box>
          );
        })}
      </Box>
    </Card>
  );
}

/** BATTLES AGAINST OUR DEFENCE: who attacked us,
 *  with what, and whether the defence held — from the game's own log, which
 *  keeps no gear. Our side is the defence as it stood when the row was read. */
export function DefenceTab(props: TabProps) {
  const t = useT();
  const now = useNowMs();
  const from = since(props.period, now, props.kind);
  const rows = props.log.defences.filter((d) => d.kind === props.kind && d.atMs >= from).reverse();
  // Our own battles in this arena, over the Period: an attacker we also met
  // there shows how they built each champion.
  const scope = pageScope(props.kind, props.period, now);
  // OUR DEFENCE: the log keeps type ids only, so each
  // face is her copy today — by type, from the account — with a plate saying
  // so; no copy, her identity.
  const { copyOf } = useChampLookup();
  const defenceSource = (c: { typeId: number }): FaceSource => {
    const own = copyOf(c.typeId);
    return own
      ? { k: "copy", heroId: own.id, plate: t("face.defenceToday") }
      : { k: "kind", typeId: c.typeId };
  };
  return (
    <Card title={t("arena.defenceTitle")}>
      <Stack spacing={CONTROLS.gap.wrap}>
        {rows.length === 0 && <Typography variant="hint">{t("arena.defenceEmpty")}</Typography>}
        {/* Its own scrollbar: the rows scroll under the card's head. */}
        <FitScroll sx={PANE_PAD}>
          <Stack spacing={CONTROLS.gap.wrap}>
            {rows.map((d) => {
              const when = whenLabel(t, d.atMs, now);
              return (
                <PickMenuRow
                  key={`${d.enemyId}|${d.atMs}`}
                  standalone
                  // Our side first, as a battle row has it; their attackers
                  // under their name (the sides stood
                  // the other way round).
                  faces={
                    <Box sx={NAME_OVER_FACES}>
                      {/* No word over our own defence — every row of this
                          card is ours — only its line, so the faces stand
                          level with theirs. */}
                      <Typography variant="body">{" "}</Typography>
                      <FaceStrip
                        champs={faces(d.defence.flat(), props.heroOf)}
                        sourceOf={defenceSource}
                      />
                    </Box>
                  }
                  title={d.enemyName}
                  detail={
                    <FaceStrip
                      champs={faces(d.attackers.flat(), props.heroOf)}
                      count={CONTROLS.enemyFaceCount}
                      size={CONTROLS.avatar.pickRowEnemy}
                      // An attacker we also met here: how they build each
                      // champion, over the Period.
                      sourceOf={metSourceOf("theirs", { ...scope, enemyId: d.enemyId })}
                    />
                  }
                  status={d.won == null ? undefined : <OutcomeMark victory={d.won} />}
                  count={
                    d.points == null ? undefined : d.points >= 0 ? (
                      <Typography variant="good">
                        {t("arena.pointsWon", { n: d.points })}
                      </Typography>
                    ) : (
                      <Typography variant="warn">
                        {t("arena.pointsLost", { n: Math.abs(d.points) })}
                      </Typography>
                    )
                  }
                  when={when.short}
                  whenTip={<WhenTip ms={d.atMs} />}
                />
              );
            })}
          </Stack>
        </FitScroll>
      </Stack>
    </Card>
  );
}

/** A battle's team by name; one played by hand that was not one of the
 *  game's saved teams, in the catalog's words. A Live Arena battle names
 *  the app team that drafted it, though no saved team of the game stands
 *  behind it. */
export const teamName = (t: TranslateFn, x: { id: number; name: string }) =>
  x.id <= NOT_SAVED && !x.name ? t("arena.notSaved") : x.name;

/** How a battle teaches the chances, in the catalog's words. */
const learnedText = (t: TranslateFn, l: Learned) =>
  l.k === "counts"
    ? t("arena.learnedCounts", { pct: l.pct })
    : l.k === "outBattle"
      ? t("arena.learnedOutBattle")
      : l.k === "outEnemy"
        ? t("arena.learnedOutEnemy")
        : l.k === "old"
          ? t("arena.learnedTooOld", { from: t("settings.arenaFrom") })
          : l.k === "noFight"
            ? t("arena.learnedNoFight")
            : t("arena.learnedNoResult");

/** The one word a battle row wears when it teaches the chances nothing —
 *  left out by hand or too old; none while it counts. A Siege test battle
 *  says so whether it counts or not: its menu tells which. */
const learnedBadge = (l: Learned, test?: true) =>
  test ? (
    <Glyph of="testBattle" />
  ) : l.k === "outBattle" || l.k === "outEnemy" ? (
    <Box component="span" {...manualMark("arena.leftOut")}>
      <Glyph of="leftOut" />
    </Box>
  ) : l.k === "old" ? (
    <Glyph of="tooOld" />
  ) : undefined;

/** A Live Arena battle's leaders and bans, both sides, grade-free: the
 *  marks under its faces (a star leads, a ban sign was banned) and the
 *  row's words for them, so a mark never stands alone. Null elsewhere. */
function draftMarks(b: ArenaBattle) {
  const d = b.draft;
  if (!d) return null;
  const step = (kind: "ban" | "lead", ours: boolean) =>
    d.steps.find((s) => s.kind === kind && s.ours === ours)?.typeId ?? null;
  const base = (v: number | null) => (v == null ? null : baseTypeId(v));
  // Our leader and the champion of ours THEY banned; their leader and ours.
  const lead = { true: base(step("lead", true)), false: base(step("lead", false)) };
  const banned = { true: base(step("ban", false)), false: base(step("ban", true)) };
  return {
    mark: (typeId: number, ours: boolean) => {
      const c = baseTypeId(typeId);
      if (c === lead[`${ours}`]) return <StepMark kind="lead" />;
      if (c === banned[`${ours}`]) return <StepMark kind="ban" />;
      return null;
    },
    line: (t: TranslateFn, heroOf: HeroOf) => {
      // Each champion by her face and name ("A name in a hover is shown").
      const name = (v: number | null) =>
        v == null ? (
          NO_VALUE
        ) : (
          <ChampName face={{ typeId: v, name: heroOf(v)?.name ?? t("arena.champGone") }} />
        );
      const row = (key: I18nKey, v: number | null) => tNodes(t, key, {}, { name: name(v) });
      return (
        <TipList
          items={[
            row("book.rowLead", lead.true),
            row("book.rowTheirBan", banned.true),
            row("book.rowTheirLead", lead.false),
            row("book.rowBan", banned.false),
          ]}
        />
      );
    },
  };
}

/** A battle row's hover: power, try and points, one per line, never a "·"
 *  run-on (`TipList`). Each power only where it was read; the try where
 *  one can be told (`triesOf`). */
const battleTip = (t: TranslateFn, b: ArenaBattle, tryN: number | undefined) => (
  <TipList
    items={[
      ...(b.how === "hand" ? [t("arena.playedByHand")] : []),
      ...(b.enemyPower > 0 ? [t("arena.tipTeamPower", { power: grouped(b.enemyPower) })] : []),
      ...(b.enemyAccountPower > 0
        ? [t("arena.tipAccountPower", { power: grouped(b.enemyAccountPower) })]
        : []),
      ...(tryN == null ? [] : [t("arena.tipTry", { n: tryN })]),
      // Points the result never showed: no line, never "— points".
      ...(b.points == null ? [] : [t("arena.tipPoints", { points: b.points })]),
    ]}
  />
);

/** One recorded battle, opened: what it was, then each battle of it (Tag
 *  Team: its three rounds, top to bottom, each four against four) with both
 *  sides' end-of-battle tables side by side. */
export function BattleDetail(props: {
  b: ArenaBattle;
  heroOf: HeroOf;
  log: ArenaLog;
  /** The page's Period (window rule), for a face the battle kept nothing
   *  on; absent, Learn from. */
  sinceMs?: number;
}) {
  const t = useT();
  const { config } = useApp();
  const learned = learnedOf(props.b, props.log, learnFromConfig(config, useNowMs()));
  const tryN = triesOf(props.log).get(props.b.id);
  const { b, heroOf, sinceMs } = props;
  const est = useAuraEstimate([b]);
  const tag = b.kind === "tagTeam";
  const rounds = tag ? Math.max(3, b.enemyTeams.length) : 1;
  const quick = b.fights.some((f) => f.quick);
  return (
    <Stack
      data-testid="arena-battle-detail"
      spacing={CONTROLS.gap.section}
      sx={{ p: CONTROLS.gap.wrap, minWidth: 0 }}
    >
      <Stack
        direction="row"
        sx={{
          alignItems: "baseline",
          gap: CONTROLS.gap.toolbar,
          flexWrap: "wrap",
        }}
      >
        {/* No result mark: the row above it already shows how it ended. The
            name and its clan on one line, the clan's full name cut first. */}
        <Stack
          direction="row"
          sx={{ alignItems: "baseline", gap: CONTROLS.gap.toolbar, minWidth: 0, maxWidth: "100%" }}
        >
          <TruncatedText variant="heading" text={b.enemyName || t("arena.noEnemyName")} />
          <ClanTag tag={enemyClanOf(b)} name={enemyClanNameOf(b)} />
        </Stack>
        {/* Each power where it was read; the try where one can be told
            (`triesOf`) — a Live Arena battle has none. */}
        {b.how === "hand" && <Glyph of="byHand" words={t("arena.playedByHand")} />}
        {b.enemyPower > 0 && <PowerValue value={b.enemyPower} of="team" />}
        {b.enemyAccountPower > 0 && <PowerValue value={b.enemyAccountPower} of="account" />}
        {!b.draft && (tryN != null || b.points != null) && (
          <Typography variant="hint">
            {tryN == null
              ? t("arena.tipPoints", { points: b.points ?? 0 })
              : b.points == null
                ? t("arena.tipTry", { n: tryN })
                : t("arena.tryPoints", { n: tryN, points: b.points })}
          </Typography>
        )}
        {b.chance != null && (
          <Box component="span" {...manualMark("manual.arena.chanceMid")}>
            {/* A list battle's chance: why it was picked, on its glyph's hover. */}
            {isListBattle(b) ? (
              <ChanceWithWhy b={b} log={props.log} heroOf={heroOf} />
            ) : (
              <ChanceGlyph
                pct={Math.round(b.chance * 100)}
                words={t("arena.predicted", { pct: Math.round(b.chance * 100) })}
              />
            )}
          </Box>
        )}
        {/* What it teaches the chances now. */}
        <Typography variant="hint" {...manualMark("manual.arena.weightMid")}>
          {hoverMarks(learnedText(t, learned))}
        </Typography>
      </Stack>
      {quick && <Typography variant="hint">{t("arena.quickNote")}</Typography>}
      {/* A Live Arena battle: its points, length and the draft that made it. */}
      {b.draft && <DraftHead b={b} d={b.draft} />}
      {b.draft && b.draft.steps.length > 0 && (
        <Stack spacing={CONTROLS.gap.wrap}>
          <Typography variant="label">{t("book.picks")}</Typography>
          <DraftSteps
            d={b.draft}
            heroOf={heroOf}
            b={b}
            builds={buildsWithPicked(
              b,
              b.fights.flatMap((f) => soloBuilds(f.builds, est)),
            )}
            sinceMs={sinceMs}
          />
        </Stack>
      )}
      {/* ONE grid for every round, so the rounds' faces, names and their
          faces stand in the same columns; each
          round's table spans the whole row under its line. */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: tag
            ? "auto auto minmax(0, max-content) auto auto 1fr"
            : "minmax(0, max-content) auto auto 1fr",
          columnGap: CONTROLS.gap.toolbar,
          rowGap: CONTROLS.gap.wrap,
          alignItems: "center",
          // A card too narrow for both teams
          // side by side stacks them (theirs under "Against"); squeezed into
          // the row, the faces were drawn over each other.
          ...(!tag && {
            containerType: "inline-size",
            // (Its own query styles only what is inside: each item spans
            // the row.)
            [`@container (max-width: ${CONTROLS.layout.arenaVsRowW}px)`]: {
              "& > * > *": { gridColumn: "1 / -1" },
              "& [data-row-gap]": { display: "none" },
            },
          }),
        }}
      >
        {Array.from({ length: rounds }, (_, i) => {
          // A round with an empty table (one the series never reached) has no numbers.
          const fight = b.fights[i]?.units.length ? b.fights[i]! : null;
          const fought = fight?.units.filter((u) => u.ally).map((u) => u.typeId) ?? [];
          const ours = fought.length ? fought : (b.teams[i]?.champs ?? []);
          const theirs = fight?.units.filter((u) => !u.ally).map((u) => u.typeId) ?? [];
          const theirFaces = theirs.length ? theirs : (b.enemyTeams[i] ?? []);
          const won = tag ? (b.rounds[i] ?? null) : b.won;
          // Each champion as herself (her leader's aura out), slot by slot:
          // two of one champion are two builds. Ours as picked where the
          // round recorded none (a quick series, a battle that never began).
          const solo = buildsWithPicked(b, soloBuilds(b.fights[i]?.builds ?? [], est));
          const ourBuilds = buildsInOrder(faces(ours, heroOf), solo, true);
          const theirBuilds = buildsInOrder(faces(theirFaces, heroOf), solo, false);
          return (
            <Box key={i} sx={{ display: "contents" }}>
              {/* The team's name on its own line, over its own faces. */}
              {tag && <Box />}
              {tag && <Box />}
              <TruncatedText variant="label" text={b.teams[i]?.name ?? ""} />
              <Box data-row-gap="" sx={{ gridColumn: "span 3" }} />
              {tag && <Typography variant="caps">{t("arena.round", { n: i + 1 })}</Typography>}
              {tag && (won != null ? <OutcomeMark victory={won} /> : <Box />)}
              {/* Each team edged in its side's colour, as its table below is;
                  the swords between them say "against". */}
              <Box sx={{ ...SIDE_EDGE, borderColor: SIDE_COLOR.ours }}>
                <FaceStrip
                  champs={faces(ours, heroOf, ourBuilds)}
                  count={ours.length}
                  sourceOf={battleFaces(b, ourBuilds, "ours", sinceMs)}
                />
              </Box>
              <Box data-against="" sx={{ display: "flex", justifySelf: "start" }}>
                <Glyph of="against" />
              </Box>
              <Box sx={{ ...SIDE_EDGE, borderColor: SIDE_COLOR.theirs }}>
                <FaceStrip
                  champs={faces(theirFaces, heroOf)}
                  count={theirFaces.length}
                  sourceOf={battleFaces(b, theirBuilds, "theirs", sinceMs)}
                />
              </Box>
              {fight && fight.turns > 0 ? (
                <Typography variant="hint">
                  <Glyph
                    of="turns"
                    value={fight.turns}
                    words={t("arena.turns", { n: fight.turns })}
                  />
                </Typography>
              ) : (
                <Box />
              )}
              <Box sx={{ gridColumn: "1 / -1", minWidth: 0, pb: CONTROLS.gap.wrap }}>
                {fight ? (
                  <Box sx={SIDES}>
                    <EndTable
                      heading={t("arena.yourTeam")}
                      units={fight.units.filter((u) => u.ally)}
                      builds={solo.filter((x) => x.ally)}
                      quick={fight.quick}
                      heroOf={heroOf}
                      kind={b.kind}
                      sinceMs={sinceMs}
                    />
                    <EndTable
                      heading={t("arena.theirTeam")}
                      units={fight.units.filter((u) => !u.ally)}
                      builds={solo.filter((x) => !x.ally)}
                      quick={fight.quick}
                      heroOf={heroOf}
                      kind={b.kind}
                      sinceMs={sinceMs}
                      theirs
                    />
                  </Box>
                ) : (
                  tag &&
                  b.rounds[i] == null &&
                  b.fights.length > 0 && (
                    <Typography variant="hint">{t("arena.notPlayed")}</Typography>
                  )
                )}
              </Box>
            </Box>
          );
        })}
      </Box>
    </Stack>
  );
}

/** A team's faces in a battle's detail, edged in its side's colour on the
 *  left as its table below is (`SIDE_COLOR` names which). */
const SIDE_EDGE = {
  borderLeft: CONTROLS.arena.sideEdge,
  pl: CONTROLS.gap.wrap,
  minWidth: 0,
} as const;

/** The two sides' tables: side by side where BOTH fit whole, else stacked.
 *  A wrapping flex row, each table based on its own full width: a fixed
 *  breakpoint guessed that width, and a guess too low split the sides into
 *  two squeezed tables — names gone, "0 of 0" on three lines, headings over
 *  each other. */
const SIDES = {
  display: "flex",
  flexWrap: "wrap",
  gap: CONTROLS.gap.section,
  "& > *": { flex: "1 1 auto" },
} as const;
type Sums = Omit<UnitSummary, "typeId" | "ally" | "skills" | "died"> & {
  /** How many fell: 1 or 0 for a champion, the count for a team. */
  died: number;
};
const sumsOf = (u: UnitSummary): Sums => ({ ...u, died: u.died ? 1 : 0 });

/** The stats a battle table shows beside each build: who moves first, and
 *  whose debuffs land. */
const BUILD_STATS = (["speed", "resistance", "accuracy"] as const).map((role) => ({
  role,
  axis: ROLE_AXIS[role]!,
}));

/** One side's end-of-battle table: a row per champion — its damage as a bar
 *  against the side's best — closed by the team's total. A champion with
 *  skill lines opens into them. `quick`: the result screen's table, which has
 *  no debuffs and no skills. */
function EndTable(props: {
  heading: string;
  units: UnitSummary[];
  /** This side's builds as the battle began. Present, the table gains the
   *  Gear cell and `BUILD_STATS`; a battle recorded before builds were kept
   *  reads as it always did. */
  builds?: UnitBuild[];
  quick: boolean;
  heroOf: HeroOf;
  theirs?: boolean;
  /** The battle's arena and the page's Period: a face the battle kept
   *  nothing on reads her average there. */
  kind: string;
  sinceMs?: number;
}) {
  const t = useT();
  const [open, setOpen] = useState<number | null>(null);
  const cols = props.quick ? 3 : 5;
  // The box score's own columns, where the fight's history gave them.
  const box = !props.quick && props.units.some((u) => u.turns > 0);
  const builds = props.builds ?? [];
  const withBuild = builds.length > 0;
  const unitBuilds = buildsInOrder(props.units, builds, !props.theirs);
  // A row is the champion's SLOT in the side (`props.units[k]`), so a sort
  // keeps every twin with their own build and their own skill lines.
  const sumAt = (k: number) => sumsOf(props.units[k]!);
  const col = (
    id: string,
    label: string,
    tip: I18nKey,
    sort: (s: Sums) => number,
  ): StatCol<number> => ({ id, label, tip: t(tip), sort: (k) => sort(sumAt(k)) });
  const heads: StatCol<number>[] = [
    col("dealt", t("battle.statsDealt"), "arena.statDealtTip", (s) => s.dealt),
    col("taken", t("arena.statTaken"), "arena.statTakenTip", (s) => s.taken),
    col("healed", t("battle.statsHealed"), "arena.statHealedTip", (s) => s.healed),
    col("landed", t("arena.statLanded"), "arena.statLandedTip", (s) => s.landed),
    col("resisted", t("arena.statResisted"), "arena.statResistedTip", (s) => s.resisted),
  ]
    .slice(0, cols)
    .concat(
      box
        ? [
            col("turns", t("book.colTurns"), "arena.statTurnsTip", (s) => s.turns),
            col("kills", t("book.colKills"), "arena.statKillsTip", (s) => s.kills),
            col("died", t("book.colDied"), "arena.statDiedTip", (s) => s.died),
            col("buffs", t("book.colBuffs"), "arena.statBuffsTip", (s) => s.buffs),
          ]
        : [],
    );
  const statCols: StatCol<number>[] = withBuild
    ? BUILD_STATS.map((s) => ({
        id: s.role,
        label: <StatName axis={s.axis} />,
        sort: (k: number) => unitBuilds[k]?.stats[s.role] ?? null,
      }))
    : [];
  const cells = (u: Sums) =>
    [
      fmtNum(u.taken),
      fmtNum(u.healed),
      // The figures alone: the column's head says what they are.
      t("common.ofShort", { n: u.landed, total: u.tried }),
      String(u.resisted),
    ]
      .slice(0, cols - 1)
      .concat(box ? [String(u.turns), String(u.kills), String(u.died), String(u.buffs)] : []);
  const { sorted, head } = useStatSort(
    props.units.map((_, k) => k),
    [...statCols, ...heads],
  );
  const top = Math.max(1, ...props.units.map((u) => u.dealt));
  const sum = props.units.map(sumsOf).reduce<Sums>(
    (a, u) => ({
      dealt: a.dealt + u.dealt,
      taken: a.taken + u.taken,
      healed: a.healed + u.healed,
      tried: a.tried + u.tried,
      landed: a.landed + u.landed,
      resisted: a.resisted + u.resisted,
      turns: a.turns + u.turns,
      kills: a.kills + u.kills,
      died: a.died + u.died,
      buffs: a.buffs + u.buffs,
    }),
    {
      dealt: 0,
      taken: 0,
      healed: 0,
      tried: 0,
      landed: 0,
      resisted: 0,
      turns: 0,
      kills: 0,
      died: 0,
      buffs: 0,
    },
  );
  const grid = {
    display: "grid",
    gridTemplateColumns: `minmax(${CONTROLS.arena.nameMin}px, 1fr) ${withBuild ? `auto repeat(${BUILD_STATS.length}, auto) ` : ""}${CONTROLS.arena.dealtW}px repeat(${heads.length - 1}, auto)`,
    columnGap: CONTROLS.gap.toolbar,
    alignItems: "center",
  } as const;
  return (
    <Box
      data-testid={props.theirs ? "end-table-theirs" : "end-table-ours"}
      sx={{
        ...grid,
        // Every column at its own width, the
        // champion's pinned at the left while the rest scroll under it, on
        // the panel's own tint over the paper.
        gridTemplateColumns: grid.gridTemplateColumns.replace(/\bauto\b/g, "max-content"),
        "& > [data-end-first], & > * > [data-end-first], & > * > * > [data-end-first]": {
          position: "sticky",
          left: 0,
          zIndex: 1,
          bgcolor: "background.paper",
          backgroundImage:
            "linear-gradient(var(--mui-palette-action-hover), var(--mui-palette-action-hover))",
        },
        rowGap: CONTROLS.gap.wrap,
        minWidth: 0,
        // Narrower than the table: it scrolls sideways instead of squeezing —
        // no cell wraps ("0 of 0" on three lines) and no heading runs into
        // the next one.
        whiteSpace: "nowrap",
        overflowX: "auto",
        // A panel per side, edged in its bar's colour.
        bgcolor: "action.hover",
        borderLeft: CONTROLS.arena.sideEdge,
        borderColor: props.theirs ? SIDE_COLOR.theirs : SIDE_COLOR.ours,
        borderRadius: CONTROLS.microRadius,
        p: CONTROLS.gap.wrap,
      }}
    >
      {/* Every header stands on the row's foot, under a two-line one. */}
      <Typography data-end-first="" variant="label" sx={{ alignSelf: "end" }}>
        {props.heading}
      </Typography>
      {withBuild && (
        <Typography variant="hint" sx={{ alignSelf: "end" }}>
          {t("arena.statGear")}
        </Typography>
      )}
      {statCols.map((c) => head(c, { num: true, variant: "hint", wrap: true }))}
      {heads.map((c) => head(c, { num: true, variant: "hint", wrap: true }))}
      {sorted.map((k) => {
        const u = props.units[k]!;
        const name = champName(props.heroOf, u.typeId);
        const opens = u.skills.length > 0;
        const isOpen = open === k;
        return (
          // The whole row opens its skills, not just the chevron;
          // the chevron's click reaches here too. The skill lines
          // sit outside it, so a click in them leaves the row open.
          <Box key={k} data-end-row="" sx={{ display: "contents" }}>
            <Box
              onClick={opens ? () => setOpen(isOpen ? null : k) : undefined}
              sx={{ display: "contents", cursor: opens ? "pointer" : undefined }}
            >
              <Stack
                data-end-first=""
                direction="row"
                spacing={CONTROLS.gap.wrap}
                sx={{ alignItems: "center", minWidth: 0 }}
              >
                {opens ? (
                  <IconButton
                    aria-expanded={isOpen}
                    aria-label={t("arena.skillsOf", { name: name ?? "" })}
                  >
                    {isOpen ? <ExpandMoreRounded /> : <ChevronRightRounded />}
                  </IconButton>
                ) : (
                  // The chevron's own room, so every name in the table starts at
                  // one x whether or not its champion opens.
                  <IconButton disabled aria-hidden tabIndex={-1} sx={{ visibility: "hidden" }}>
                    <ChevronRightRounded />
                  </IconButton>
                )}
                {/* The build THIS battle had, the row's own (battle first);
                    ours, where the fight named her copy, with her menu. */}
                <ChampFace
                  champ={{ id: unitBuilds[k]?.heroId ?? 0, typeId: u.typeId }}
                  name={name ?? ""}
                  source={battleFace(
                    unitBuilds[k],
                    u.typeId,
                    props.theirs ? "theirs" : "ours",
                    props.kind,
                    props.sinceMs,
                  )}
                >
                  <Face typeId={u.typeId} name={name} />
                </ChampFace>
                <TruncatedText variant="hint" text={name ?? t("arena.champGone")} />
              </Stack>
              {withBuild && <BuildGear b={unitBuilds[k]} />}
              {withBuild &&
                BUILD_STATS.map((s) => {
                  const v = unitBuilds[k]?.stats[s.role];
                  return (
                    <Typography key={s.role} variant="hint" sx={NUM}>
                      {v != null ? fmtStatValue(s.axis, v) : NO_VALUE}
                    </Typography>
                  );
                })}
              <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
                <Bar
                  pct={(100 * u.dealt) / top}
                  color={props.theirs ? SIDE_COLOR.theirs : SIDE_COLOR.ours}
                />
                <Typography variant="hint" sx={{ ...NUM, flex: 1 }}>
                  {fmtNum(u.dealt)}
                </Typography>
              </Stack>
              {cells(sumsOf(u)).map((c, j) => (
                <Typography key={j} variant="hint" sx={NUM}>
                  {c}
                </Typography>
              ))}
            </Box>
            {isOpen && <SkillLinesOf skills={u.skills} />}
          </Box>
        );
      })}
      {/* The total is ONE row under ONE unbroken rule, so it reads as this
          team's sum and not as a line through the table. */}
      <Box
        sx={{
          gridColumn: "1 / -1",
          display: "grid",
          gridTemplateColumns: "subgrid",
          alignItems: "center",
          ...RULE,
          pt: CONTROLS.gap.wrap,
        }}
      >
        <Typography data-end-first="" variant="label">
          {t("arena.teamTotal")}
        </Typography>
        {withBuild && <Box />}
        {withBuild && BUILD_STATS.map((s) => <Box key={s.role} />)}
        <Typography variant="label" sx={NUM}>
          {fmtNum(sum.dealt)}
        </Typography>
        {cells(sum).map((c, j) => (
          <Typography key={j} variant="label" sx={NUM}>
            {c}
          </Typography>
        ))}
      </Box>
    </Box>
  );
}

/** A champion's Gear cell as the battle met them — the Champions table's
 *  own cell: the sets, the empty slots, the piece map on hover. A battle
 *  recorded before its pieces were read shows the sets it still knows:
 *  ours as counted then, an enemy's as their set skills gave away. */
function BuildGear(props: { b: UnitBuild | undefined }) {
  const b = props.b;
  if (!b) return <Box />;
  if (b.pieces.length > 0) {
    const g = battleGear(b.pieces);
    return <SetsCell sets={g.sets} pieceIds={g.pieceIds} pieceById={g.pieceById} empty={g.empty} />;
  }
  const known = Object.keys(b.sets).length
    ? Object.entries(b.sets).map(([set, n]): [number, number] => [Number(set), n])
    : b.setSkills.flatMap((id): [number, number][] => {
        const set = SETS_BY_SKILL.get(id)?.[0];
        return set != null ? [[set, 1]] : [];
      });
  return <SetsCell sets={known} pieceIds={[]} />;
}

/** A champion's skill lines under its row: what each skill did. */
function SkillLinesOf(props: { skills: UnitSummary["skills"] }) {
  const t = useT();
  return (
    <Box
      sx={{
        gridColumn: "1 / -1",
        display: "grid",
        // The numbers follow the longest skill name; the room left over goes
        // to the end, not between a name and its numbers.
        gridTemplateColumns: "auto minmax(0, max-content) repeat(4, auto) 1fr",
        columnGap: CONTROLS.gap.toolbar,
        rowGap: CONTROLS.gap.wrap,
        pl: CONTROLS.gap.section,
        py: CONTROLS.gap.wrap,
        bgcolor: "action.hover",
        borderRadius: CONTROLS.microRadius,
      }}
    >
      <Box />
      <Box />
      {[
        t("battle.statsColCasts"),
        t("battle.statsDealt"),
        t("battle.statsColEach"),
        t("battle.statsColLanded"),
      ].map((h) => (
        <Typography key={h} variant="hint" sx={NUM}>
          {h}
        </Typography>
      ))}
      <Box />
      {props.skills.map((s, i) => (
        <Box key={i} sx={{ display: "contents" }}>
          <Typography variant="mono">{s.slot}</Typography>
          <TruncatedText variant="hint" text={s.name ?? t("battle.statsOther")} />
          <Typography variant="hint" sx={NUM}>
            {s.casts || NO_VALUE}
          </Typography>
          <Typography variant="hint" sx={NUM}>
            {fmtNum(s.dealt || s.healed)}
          </Typography>
          <Typography variant="hint" sx={NUM}>
            {s.casts ? fmtNum((s.dealt || s.healed) / s.casts) : NO_VALUE}
          </Typography>
          <Typography variant="hint" sx={NUM}>
            {s.tried ? t("common.ofShort", { n: s.landed, total: s.tried }) : NO_VALUE}
          </Typography>
          <Box />
        </Box>
      ))}
    </Box>
  );
}

const fillOf = (pct: number) => `${Math.max(0, Math.min(100, pct))}%`;

/** The empty track of `Bar` and `ShiftBar`. */
const BAR_TRACK = {
  width: CONTROLS.arena.barW,
  height: CONTROLS.arena.barH,
  borderRadius: CONTROLS.microRadius,
  bgcolor: "action.hover",
  flexShrink: 0,
  // A bar gives way in a narrow cell.
  maxWidth: "100%",
} as const;

export function Bar(props: { pct: number; quiet?: boolean; color?: string }) {
  return (
    <Box sx={BAR_TRACK}>
      <Box
        sx={{
          width: fillOf(props.pct),
          height: CONTROLS.fill,
          borderRadius: CONTROLS.microRadius,
          bgcolor: props.quiet ? "text.disabled" : (props.color ?? "primary.main"),
        }}
      />
    </Box>
  );
}

/** What one step does to a chance: from the middle, right for more and left
 *  for less, full at `arena.shiftFull` points. The two sides differ in
 *  lightness as well as hue, so they read without colour. */
export function ShiftBar(props: { points: number }) {
  const half = Math.min(50, (Math.abs(props.points) / CONTROLS.arena.shiftFull) * 50);
  const up = props.points >= 0;
  return (
    <Box sx={{ ...BAR_TRACK, position: "relative" }}>
      <Box
        sx={{
          position: "absolute",
          top: 0,
          bottom: 0,
          left: up ? "50%" : `${50 - half}%`,
          right: up ? `${50 - half}%` : "50%",
          borderRadius: CONTROLS.microRadius,
          bgcolor: up ? "info.main" : "warning.main",
        }}
      />
    </Box>
  );
}

type TabProps = {
  log: ArenaLog;
  kind: ArenaKind;
  period: Period;
  heroOf: HeroOf;
};

/** A table whose rows line up: the columns are the grid's, the rows only
 *  place their cells (`display: contents`). */
const tableSx = (cols: string) =>
  ({
    display: "grid",
    gridTemplateColumns: cols,
    // A row narrower than the card stands at its start, its
    // figure beside it — never flung to the far edge.
    justifyContent: "start",
    columnGap: CONTROLS.gap.toolbar,
    rowGap: CONTROLS.gap.wrap,
    alignItems: "center",
  }) as const;
const ROW = { display: "contents" } as const;
/** `usePinnedEdge`: the heat map's first cell on a phone —
 *  pinned on the left, opaque, edged once the columns scrolled under it. */
const PIN_CELL = {
  position: "sticky",
  left: 0,
  zIndex: 1,
  bgcolor: "var(--pin-ground, var(--mui-palette-background-paper))",
  "[data-scrolled] &": {
    borderRight: CONTROLS.hairline,
    borderRightStyle: "solid",
    borderRightColor: "divider",
  },
} as const;
/** A Summary card's face rows, ONE line
 *  each — the faces, what the row says in a column of its own (a second
 *  line only where it cannot fit), the figure in a column at the row's end.
 *  Every row's parts stand in the same columns. */
const FACE_ROWS = {
  ...tableSx(`auto minmax(0, 1fr) ${CONTROLS.arena.numW}px`),
  justifyContent: "stretch",
} as const;
/** A line across every column of a `tableSx` grid. */
const WHOLE_ROW = { gridColumn: "1 / -1" } as const;
/** A list in a `Card fill`: it takes what the card leaves under its title
 *  and scrolls inside past it. */
const CARD_LIST = {
  ...FLEX_FILL,
  overflowY: "auto",
  ...SCROLL_END,
  // The scrollbar's lane is kept while the list fits, so switching what it
  // lists (Strongest champions' one to four) never moves its numbers.
  scrollbarGutter: "stable",
  alignContent: "start",
  // A scrolling box clips at its edge: room for the portraits' frames and
  // rings, which reach a little past their cells.
  p: CONTROLS.gap.wrap,
} as const;

/** The Summary's cards: as many columns as fit, every row an equal share of
 *  the window under the totals — never under `fitScrollMin`, where a small
 *  window scrolls the grid instead. */
const SUMMARY_GRID = {
  display: "grid",
  gridTemplateColumns: `repeat(auto-fit, minmax(min(${CONTROLS.cardGrid.minW}px, 100%), 1fr))`,
  gridAutoRows: `minmax(${CONTROLS.fitScrollMin}px, 1fr)`,
  gap: CONTROLS.gap.section,
  scrollbarGutter: "auto",
  // One card to a row in a narrow window, the page scrolling —
  // each card as tall as it holds, never the tallest one's height.
  [`@media ${NARROW_QUERY}`]: { gridAutoRows: "auto" },
} as const;

const NO_CHAMPIONS: readonly UiChampion[] = [];

/** THE TOTALS AND THE WEEKS IN ONE CARD: the facts in
 *  a block on the left, the chart beside them — a card's height less above
 *  the lists. */
export function TotalsCard(props: {
  r: ReturnType<typeof record>;
  all: Bout[];
  teams: ReturnType<typeof teamRows>;
  period: Period;
  /** The arena, for the season's days. */
  kind: ArenaKind;
  /** The enemies on this arena's avoided list. */
  avoided: number;
}) {
  const t = useT();
  const now = useNowMs();
  const { r, all, teams } = props;
  const chartTeams = teams.slice(0, 3);
  const spans = byTime(
    all,
    chartTeams.map((x) => x.id),
    now,
    props.period,
    props.kind,
  );
  const byLabel = t(props.period === "all" ? "arena.byWeek" : "arena.byDay");
  // Thirty days are too many names for one row: every few, counted back
  // from the newest, so today is always named.
  const labelEvery = Math.ceil(spans.startMs.length / CONTROLS.arena.chartLabels);
  const colors = [PALETTE_VAR.primary, PALETTE_VAR.warning, PALETTE_VAR.secondary];
  const { chartW: W, chartH: H, chartPad: P, chartPadY: PY, chartAxisH: AX } = CONTROLS.arena;
  const x = (i: number) => P + (i * (W - 2 * P)) / Math.max(1, spans.startMs.length - 1);
  const y = (pct: number) => H - PY - (pct / 100) * (H - 2 * PY);
  return (
    <Card title={t("arena.totals")} tip={cardTip([t("arena.totalsChartTip")])}>
      <Stack
        direction="row"
        sx={{ gap: CONTROLS.gap.section, flexWrap: "wrap", alignItems: "flex-start" }}
      >
        <Box
          sx={{
            display: "flex",
            flexWrap: "wrap",
            columnGap: CONTROLS.gap.section,
            rowGap: CONTROLS.gap.toolbar,
          }}
        >
          <Fact label={t("arena.kpiBattles")} value={r.count} />
          <Fact
            label={t("arena.kpiWon")}
            value={r.wonPct == null ? NO_VALUE : t("optimizer.percent", { n: r.wonPct })}
          />
          <Fact label={t("arena.kpiPoints")} value={grouped(r.points)} />
          <Fact label={t("arena.kpiGems")} value={r.gems} />
          {r.predictedPct != null && (
            <Fact
              label={t("arena.kpiPredicted")}
              value={t("arena.kpiPredictedDetail", {
                predicted: r.predictedPct,
                won: r.predictedWonPct ?? 0,
              })}
            />
          )}
          <Fact label={t("arena.kpiAvoided")} value={props.avoided} />
        </Box>
        <Box sx={{ flex: `1 1 ${CONTROLS.arena.cardMin}px`, minWidth: 0, maxWidth: W }}>
          <Stack spacing={CONTROLS.gap.toolbar}>
            <Toolbar>
              <Typography variant="label">{byLabel}</Typography>
              {chartTeams.map((team, i) => (
                <Stack
                  key={team.id}
                  direction="row"
                  sx={{ alignItems: "center", gap: CONTROLS.gap.wrap }}
                >
                  <Box
                    sx={{
                      width: CONTROLS.dotSize,
                      height: CONTROLS.dotSize,
                      borderRadius: CONTROLS.circle,
                      bgcolor: colors[i],
                    }}
                  />
                  <Typography variant="hint">{team.name}</Typography>
                </Stack>
              ))}
            </Toolbar>
            <Box
              component="svg"
              viewBox={`0 0 ${W} ${H + AX}`}
              role="img"
              aria-label={byLabel}
              sx={{
                // Never wider than drawn, so never taller: a narrow card
                // scales it down whole, with no empty band around it.
                width: W,
                maxWidth: "100%",
                height: "auto",
                display: "block",
              }}
            >
              {[0, 25, 50, 75, 100].map((p) => (
                <g key={p}>
                  <line
                    x1={P}
                    x2={W - P}
                    y1={y(p)}
                    y2={y(p)}
                    stroke={PALETTE_VAR.divider}
                    strokeWidth={CONTROLS.hairline}
                  />
                  <text
                    x={P - CONTROLS.arena.chartDot}
                    y={y(p)}
                    textAnchor="end"
                    dominantBaseline="middle"
                    fill={PALETTE_VAR.textSecondary}
                    fontSize={CONTROLS.microFont}
                  >
                    {t("optimizer.percent", { n: p })}
                  </text>
                </g>
              ))}
              {/* Each day or week named under its point, by the day it began. */}
              {spans.startMs.map((ms, k) =>
                (spans.startMs.length - 1 - k) % labelEvery ? null : (
                  <text
                    key={ms}
                    x={x(k)}
                    y={H + AX / 2}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fill={PALETTE_VAR.textSecondary}
                    fontSize={CONTROLS.microFont}
                  >
                    {whenDay(t, ms, now)}
                  </text>
                ),
              )}
              {spans.series.map((s, i) => {
                const pts = s.pct.flatMap((v, k) => (v == null ? [] : [[x(k), y(v)] as const]));
                // A day or week the team did not play has no point: the line
                // runs on to the next one it did.
                return (
                  <g key={s.teamId}>
                    <polyline
                      points={pts.map(([a, b]) => `${a},${b}`).join(" ")}
                      fill="none"
                      stroke={colors[i]}
                      strokeWidth={CONTROLS.arena.chartLine}
                    />
                    {pts.map(([a, b], k) => (
                      <circle
                        key={k}
                        cx={a}
                        cy={b}
                        r={CONTROLS.arena.chartDot / 2}
                        fill={colors[i]}
                      />
                    ))}
                  </g>
                );
              })}
            </Box>
          </Stack>
        </Box>
      </Stack>
    </Card>
  );
}

/** The enemy teams met most, each with our team that did best against it. */
export function CompsCard(props: {
  rows: ReturnType<typeof comps>;
  heroOf: HeroOf;
  scope: MetScope;
}) {
  const t = useT();
  const { rows: met, scope } = props;
  return (
    <Card fill title={t("arena.comps")} tip={cardTip([t("arena.compsBestTip")])}>
      <Box
        sx={{
          ...FACE_ROWS,
          ...CARD_LIST,
        }}
      >
        {met.map((c, i) => (
          <Box key={i} sx={ROW}>
            <FaceStrip
              champs={faces(c.champs, props.heroOf)}
              count={CONTROLS.enemyFaceCount}
              size={CONTROLS.avatar.pickRowEnemy}
              // As met in this line-up, over the Period.
              sourceOf={metSourceOf("theirs", { ...scope, comp: c.champs })}
            />
            {/* How often and who did best as ONE line that
                wraps only where it cannot fit (`FACE_ROWS`). */}
            <Typography variant="hint" sx={{ minWidth: 0 }}>
              <Figure
                text={t("arena.metShort", { count: c.met })}
                words={t("arena.met", { count: c.met })}
              />
              {" · "}
              {c.best ? (
                <>
                  {hoverMarks(t("arena.compBestOf", { team: markName(c.best.name) }))}{" "}
                  <Figure
                    text={t("common.ofShort", { n: c.best.w, total: c.best.n })}
                    words={t("arena.buildWonOf", { won: c.best.w, count: c.best.n })}
                  />
                </>
              ) : (
                t("arena.compNoBest")
              )}
            </Typography>
            {/* No bar here: four faces and two lines of text fill a
                      masonry column, and the number says it. */}
            <Typography variant="mono" sx={{ textAlign: "right" }}>
              {t("optimizer.percent", { n: c.pct })}
            </Typography>
          </Box>
        ))}
      </Box>
    </Card>
  );
}

/** Our teams: how often each won, the most played first. */
export function YourTeamsCard(props: {
  rows: ReturnType<typeof teamRows>;
  champsOf: ReadonlyMap<number, number[]>;
  heroOf: HeroOf;
  scope: MetScope;
}) {
  const t = useT();
  const { narrow } = useWindowShape();
  const stack = narrow;
  const few = CONTROLS.arena.fewBattles;
  const { rows: teams, champsOf, scope } = props;
  return (
    <Card
      fill
      title={t("arena.teams")}
      tip={cardTip([t("arena.teamsPctTip"), t("arena.teamsSureTip", { count: few })])}
    >
      <Box
        sx={{
          // A phone keeps the row ONE line too and leaves the
          // bar out (`FACE_ROWS`).
          ...(stack ? FACE_ROWS : tableSx(`auto minmax(0, 1fr) auto ${CONTROLS.arena.numW}px`)),
          ...CARD_LIST,
        }}
      >
        {teams.map((team) => (
          <Box key={team.id} sx={ROW}>
            <FaceStrip
              champs={faces(champsOf.get(team.id) ?? [], props.heroOf)}
              size={CONTROLS.avatar.pickRowEnemy}
              // The builds this team wore in its battles (by its id), over
              // the Period.
              sourceOf={metSourceOf("ours", { ...scope, teamId: team.id })}
            />
            {/* The name over its battles: the name keeps the width. */}
            <Stack sx={{ minWidth: 0 }}>
              <TruncatedText variant="label" text={team.name} />
              <TruncatedText
                variant="hint"
                text={
                  team.n < few
                    ? t("arena.notSure", { count: team.n })
                    : t("arena.teamDetail", { count: team.n })
                }
              />
            </Stack>
            {!stack && <Bar pct={team.pct} quiet={team.n < few} />}
            <Typography variant="mono" sx={{ textAlign: "right" }}>
              {t("optimizer.percent", { n: team.pct })}
            </Typography>
          </Box>
        ))}
      </Box>
    </Card>
  );
}

/** OVERVIEW: the totals, the teams, the weeks, the hardest champions, the
 *  enemy teams met most and the latest battles. */
function OverviewTab(props: TabProps) {
  const t = useT();
  const now = useNowMs();
  const { data } = useAccount();
  const champions = data?.champions ?? NO_CHAMPIONS;
  const r = useMemo(
    () => record(props.log, props.kind, since(props.period, now, props.kind)),
    [props.log, props.kind, props.period, now],
  );
  const est = useAuraEstimate(r.battles);
  const all = useMemo(() => bouts(r.battles, est), [r.battles, est]);
  const teams = useMemo(() => teamRows(all), [all]);
  const champsOf = useMemo(() => teamChamps(r.battles), [r.battles]);
  // Every face here reads its average over the Period (window rule).
  const scope = pageScope(props.kind, props.period, now);
  // Their champions, alone and in groups, that beat us more often than
  // enemies usually do — their side only.
  const together = useMemo(() => {
    const of = (size: 1 | 2 | 3 | 4) =>
      theirStrongest(all, size, CONTROLS.arena.fewBattles, CONTROLS.arena.topRows).filter(
        (x) => x.points >= 1,
      );
    return { 1: of(1), 2: of(2), 3: of(3), 4: of(4) };
  }, [all]);
  if (!r.count) return <Typography variant="hint">{t("arena.empty")}</Typography>;

  const met = comps(all, CONTROLS.arena.topRows, 1);
  return (
    <Stack spacing={CONTROLS.gap.section}>
      <TotalsCard
        r={r}
        all={all}
        teams={teams}
        period={props.period}
        kind={props.kind}
        avoided={props.log.avoided.filter((a) => a.kind === props.kind).length}
      />

      {/* THE LISTS FILL THE WINDOW (the masonry
          put each card wherever its column had room, so the page read
          differently at every width and ran past the window). The cards
          stand in one order, a row of them shares the height the window
          leaves under the totals, and each list scrolls inside its card. */}
      <FitScroll sx={SUMMARY_GRID}>
        {met.length > 0 && <CompsCard rows={met} heroOf={props.heroOf} scope={scope} />}
        <YourTeamsCard rows={teams} champsOf={champsOf} heroOf={props.heroOf} scope={scope} />

        <TeamsToBuild
          log={props.log}
          kind={props.kind}
          battles={r.battles}
          heroOf={props.heroOf}
          champions={champions}
        />

        <StrongCard groups={together} heroOf={props.heroOf} scope={scope} />
      </FitScroll>
    </Stack>
  );
}

const RESULTS = ["won", "lost"] as const;
type BattleResult = (typeof RESULTS)[number];
const FIND_IN = ["ours", "theirs"] as const satisfies readonly Side[];

/** One filter of the battle list: its caption, then a button per value, each
 *  on or off by itself. None on and all on both filter nothing. */
function ListFilter<T extends string>(props: {
  label: string;
  all: readonly T[];
  labelOf: (v: T) => string;
  value: Set<T>;
  onChange: (next: Set<T>) => void;
}) {
  return (
    <Stack
      direction="row"
      role="group"
      aria-label={props.label}
      sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}
    >
      <TruncatedText variant="caps" text={props.label} />
      <SetToggles
        options={props.all.map((value) => ({ value, label: props.labelOf(value) }))}
        all={props.all}
        value={props.value}
        onChange={props.onChange}
      />
    </Stack>
  );
}

/** The recorded battles: which to show, what the win chance uses of them,
 *  and the rows. */
export function BattleListCard(props: {
  /** Every battle of the arena and the period, and the ones that match. */
  all: readonly ArenaBattle[];
  list: readonly ArenaBattle[];
  kind: BookKind;
  log: ArenaLog;
  onSave: (log: ArenaLog) => void;
  heroOf: HeroOf;
  sinceMs: number;
  /** Empty: won and lost, and the ones whose result was not read. */
  result: Set<BattleResult>;
  onResult: (result: Set<BattleResult>) => void;
  query: string;
  onQuery: (query: string) => void;
  /** Whose names the find box reads; empty: both sides'. */
  side: Set<Side>;
  onSide: (side: Set<Side>) => void;
  /** The order a battle's rounds stand in (`BattleRows`). */
  roundsOf?: (b: ArenaBattle) => readonly number[] | undefined;
  /** Absent, a battle opens under its own row (no detail pane beside). */
  openId?: string | null;
  onOpen?: (id: string) => void;
}) {
  const t = useT();
  const now = useNowMs();
  const { config } = useApp();
  const { all, list, result, query } = props;
  // What the chances learn from, of the battles this period shows.
  const learnFrom = learnFromConfig(config, now);
  const learned = all.map((b) => learnedOf(b, props.log, learnFrom).k);
  const learnedN = learned.filter((k) => k === "counts").length;
  const leftOutN = learned.filter((k) => k === "outBattle" || k === "outEnemy").length;
  const oldN = learned.filter((k) => k === "old").length;
  return (
    <Card
      title={t("arena.battles")}
      // The search and everything that filters the list: the card's head,
      // pinned while its rows scroll.
      head={
        <Stack spacing={CONTROLS.gap.wrap}>
          <SearchField
            placeholder={t("arena.findBattle")}
            value={query}
            onChange={props.onQuery}
            fullWidth
          />
          <Toolbar sx={{ columnGap: CONTROLS.gap.section }}>
            <ListFilter
              label={t("arena.findIn")}
              all={FIND_IN}
              labelOf={(v) => t(v === "ours" ? "book.ours" : "book.theirs")}
              value={props.side}
              onChange={props.onSide}
            />
            <ListFilter
              label={t("arena.resultLabel")}
              all={RESULTS}
              labelOf={(v) => t(v === "won" ? "arena.resultWon" : "arena.resultLost")}
              value={result}
              onChange={props.onResult}
            />
          </Toolbar>
        </Stack>
      }
    >
      <Stack spacing={CONTROLS.gap.wrap}>
        {/* What the chances learn from, of this arena's battles. */}
        {props.kind !== "all" && (
          <Toolbar>
            <Typography variant="hint" {...manualMark("manual.arena.usesMid")}>
              {t("arena.learnedSummary", { n: learnedN, count: all.length })}
            </Typography>
            {leftOutN > 0 && <CountBadge label={t("arena.learnedLeftOut", { count: leftOutN })} />}
            {oldN > 0 && (
              <CountBadge
                label={t("arena.learnedOld", { count: oldN, from: t("settings.arenaFrom") })}
              />
            )}
          </Toolbar>
        )}
        {!list.length && <Typography variant="hint">{t("arena.findNone")}</Typography>}
        {/* Its own scrollbar: a long record never stretches the page. */}
        <FitScroll sx={PANE_PAD}>
          <BattleRows
            battles={list}
            heroOf={props.heroOf}
            log={props.log}
            onSave={props.onSave}
            openId={props.openId}
            onOpen={props.onOpen}
            sinceMs={props.sinceMs}
            roundsOf={props.roundsOf}
          />
        </FitScroll>
      </Stack>
    </Card>
  );
}

/** BATTLES: the list on the left, the picked battle on the right
 *  — stacked where the window is too narrow for both. */
function BattlesTab(
  props: Omit<TabProps, "kind"> & {
    kind: BookKind;
    picked: string | null;
    onPick: (id: string) => void;
    onSave: (log: ArenaLog) => void;
  },
) {
  const t = useT();
  const now = useNowMs();
  const [result, setResult] = useState<Set<BattleResult>>(() => new Set());
  const [query, setQuery] = useState("");
  const [side, setSide] = useState<Set<Side>>(() => new Set());
  const [boxRef, boxW] = useBoxWidth();
  const fold = useFold();
  const heroOf = props.heroOf;
  const all = useMemo(
    () => record(props.log, props.kind, since(props.period, now, props.kind)).battles,
    [props.log, props.kind, props.period, now],
  );
  const { list, rounds } = useMemo(() => {
    const q = fold(query.trim());
    const has = (v: string | null | undefined) => !!v && fold(v).includes(q);
    // The find box reads the opponent, our teams' names and every champion on
    // the side picked, by short or full name.
    const hasChamp = (id: number) => {
      const h = heroOf(id);
      return champHit(q, fold, { names: [h?.name, h?.shortName], typeId: id });
    };
    const where = side.size === 1 ? [...side][0] : "both";
    const rounds = new Map<string, number[]>();
    const list = all
      .filter((b) => !result.size || (b.won != null && result.has(b.won ? "won" : "lost")))
      .filter((b) => {
        if (!q) return true;
        const found = findInBattle(b, where, has, hasChamp);
        if (found) rounds.set(b.id, found);
        return found != null;
      })
      .reverse();
    return { list, rounds };
  }, [all, result, query, side, heroOf, fold]);
  if (!all.length) return <Typography variant="hint">{t("arena.empty")}</Typography>;
  // Too narrow for the list and the battle side by side, a
  // battle opens under its own row — list, then detail, in one place.
  const inline = boxW > 0 && boxW < CONTROLS.arena.sideBySideW;
  const picked = inline ? null : (list.find((b) => b.id === props.picked) ?? list[0] ?? null);
  return (
    <Stack
      ref={boxRef}
      direction="row"
      sx={{
        gap: CONTROLS.gap.section,
        flexWrap: "nowrap",
        alignItems: "flex-start",
      }}
    >
      {/* Grows a hair beside the battle (999 to 1), and the whole row once
          the battle wraps under it, so the two cards line up. */}
      <Box
        sx={{
          flex: `1 1 ${CONTROLS.arena.sideListW}px`,
          minWidth: 0,
        }}
      >
        <BattleListCard
          all={all}
          list={list}
          kind={props.kind}
          log={props.log}
          onSave={props.onSave}
          heroOf={heroOf}
          sinceMs={since(props.period, now, props.kind)}
          result={result}
          onResult={setResult}
          query={query}
          onQuery={setQuery}
          side={side}
          onSide={setSide}
          roundsOf={(b) => rounds.get(b.id)}
          openId={inline ? undefined : (picked?.id ?? null)}
          onOpen={inline ? undefined : props.onPick}
        />
      </Box>
      {picked && (
        <Box
          sx={{
            flex: `1 1 ${CONTROLS.arena.sideDetailW}px`,
            minWidth: 0,
          }}
        >
          <Card title={t("arena.battle")}>
            <FitScroll sx={PANE_PAD}>
              {/* Keyed: a champion opened in one battle stays shut in the next. */}
              <BattleDetail
                key={picked.id}
                b={picked}
                heroOf={props.heroOf}
                log={props.log}
                sinceMs={since(props.period, now, props.kind)}
              />
            </FitScroll>
          </Card>
        </Box>
      )}
    </Stack>
  );
}

/** The glyph at a Matchups name cell's end that leaves an enemy champion
 *  out of every chance, or counts them again. It waits for the row's
 *  pointer (`REVEALS_ON_ROW` on the row, which a left-out row leaves off);
 *  while they are left out it always shows, lit: that state must not be
 *  missed. A touch screen keeps it. */
export function ChampOutGlyph(props: { out: boolean; onClick: () => void }) {
  const t = useT();
  const { out } = props;
  return (
    <Box
      className={`${ROW_REVEAL_CLASS} ${TOUCH_KEEP_CLASS}`}
      sx={{
        display: "inline-flex",
        flex: "none",
      }}
    >
      <IconLabel
        label={out ? t("arena.countAgain") : t("arena.leaveOut")}
        detail={out ? t("arena.countAgainDetail") : t("arena.leaveOutDetail")}
      >
        <IconButton
          aria-label={t("arena.leaveOut")}
          aria-pressed={out}
          onClick={props.onClick}
          sx={{ color: out ? "warning.main" : "text.secondary" }}
        >
          <MenuIcon of="leaveOutChampion" sx={{ fontSize: CONTROLS.actionGlyph }} />
        </IconButton>
      </IconLabel>
    </Box>
  );
}

/** A champion's menu in Matchups: her kit and model to read, and the
 *  verb her row's glyph holds — leave her out of every chance, or count her
 *  again (a reworked champion). */
function useChampMenu(log: ArenaLog, onSave: (log: ArenaLog) => void) {
  const t = useT();
  const faces = useChampFaces();
  const [open, setOpen] = useState<{
    at: MenuAt;
    typeId: number;
    name: string;
  } | null>(null);
  const close = () => setOpen(null);
  const out = open != null && log.leftOut.includes(open.typeId);
  const menu = (
    <RowMenu
      at={open?.at ?? null}
      onClose={close}
      heading={t("arena.champTitle")}
      name={open?.name}
      act={
        open && faces
          ? [
              <MenuRow
                key="skills"
                icon={<MenuIcon of="skills" />}
                label={t("champTable.skills")}
                reads
                onClick={() => {
                  close();
                  faces.viewKit(open.typeId);
                }}
              />,
              <MenuRow
                key="model"
                icon={<MenuIcon of="model" />}
                label={t("model.title")}
                reads
                onClick={() => {
                  close();
                  faces.viewModel(open.typeId);
                }}
              />,
            ]
          : undefined
      }
      change={
        open
          ? [
              <MenuRow
                key="out"
                icon={<MenuIcon of={out ? "countChampion" : "leaveOutChampion"} />}
                label={out ? t("arena.countAgain") : t("arena.leaveOut")}
                detail={out ? t("arena.countAgainDetail") : t("arena.leaveOutDetail")}
                onClick={() => {
                  close();
                  onSave(leaveOut(log, open.typeId, !out));
                }}
              />,
            ]
          : undefined
      }
    />
  );
  return {
    menu,
    bind: (typeId: number, name: string) =>
      rowMenuProps(t("arena.champTitle"), (at) => setOpen({ at, typeId, name })),
  };
}

export function MatchupsTab(props: TabProps & { onSave: (log: ArenaLog) => void }) {
  const t = useT();
  // A phone's row is one line — the face alone, pinned, and the
  // other columns scroll sideways under it (`docs/ui-rules.md`).
  const { narrow } = useWindowShape();
  const metUnder = narrow;
  const heatGrid = usePinnedEdge();
  const now = useNowMs();
  const few = CONTROLS.arena.fewBattles;
  const [sort, setSort] = useState<"hard" | "met" | "name">("hard");
  const [query, setQuery] = useState("");
  // The team the side card reads as a list; none picked = the most played.
  const [focus, setFocus] = useState<number | null>(null);
  // Each champion's rows split by the build they wore:
  // a view of the same record, remembered for the session.
  const [byBuild, setByBuild] = useSessionState("arena:matchupsByBuild", () => false);
  const menu = useChampMenu(props.log, props.onSave);
  const r = useMemo(
    () => record(props.log, props.kind, since(props.period, now, props.kind)),
    [props.log, props.kind, props.period, now],
  );
  const est = useAuraEstimate(r.battles);
  // A champion's face: as met on their side over the Period.
  const theirFace = metSourceOf("theirs", pageScope(props.kind, props.period, now));
  const all = useMemo(() => bouts(r.battles, est), [r.battles, est]);
  const teams = useMemo(() => teamRows(all).slice(0, CONTROLS.arena.matchTeams), [all]);
  const heroOf = props.heroOf;
  // Every champion met, once: the grid takes those met often enough, the
  // side card every one its team met.
  const met = useMemo(() => matchups(all, 1), [all]);
  const fold = useFold();
  const rows = useMemo(() => {
    const q = fold(query.trim());
    const named = (id: number) => champName(heroOf, id) ?? "";
    // The filter reads both names: "Krixia" finds Night Queen Krixia.
    const m = met.filter((x) => {
      if (x.all.n < CONTROLS.arena.matchMinMet) return false;
      if (!q) return true;
      const h = heroOf(x.typeId);
      return champHit(q, fold, { names: [h?.name, h?.shortName], typeId: x.typeId });
    });
    if (sort === "met") return [...m].sort((a, b) => b.all.n - a.all.n);
    if (sort === "name")
      return [...m].sort((a, b) => named(a.typeId).localeCompare(named(b.typeId)));
    return m;
  }, [met, sort, query, heroOf, fold]);
  if (!all.length) return <Typography variant="hint">{t("arena.empty")}</Typography>;
  const buildsOf = (typeId: number): BuildMatchup[] => (byBuild ? buildMatchups(all, typeId) : []);
  const overall = winPct(all);
  const cols = [{ id: null, name: t("arena.allTeams"), pct: overall }, ...teams];
  const focused = teams.find((x) => x.id === focus) ?? teams[0] ?? null;
  // Its hardest champions: lowest win rate against them first, the
  // champions it met most breaking a tie.
  const weakBuilds =
    focused && byBuild
      ? met
          .flatMap((m) =>
            buildsOf(m.typeId).flatMap((b) => {
              const c = b.cells.get(focused.id);
              return c ? [{ typeId: m.typeId, build: b, ...c, pct: cellPct(c) }] : [];
            }),
          )
          .sort((a, b) => a.pct - b.pct || b.n - a.n)
          .slice(0, CONTROLS.arena.topRows)
      : [];
  const weak = focused
    ? met
        .flatMap((m) => {
          const c = m.cells.get(focused.id);
          return c ? [{ typeId: m.typeId, ...c, pct: cellPct(c) }] : [];
        })
        .sort((a, b) => a.pct - b.pct || b.n - a.n)
        .slice(0, CONTROLS.arena.topRows)
    : [];
  const cell = (c: { n: number; w: number } | undefined, usual: number, label: string) => {
    if (!c) return <Box />;
    const p = cellPct(c);
    const sure = c.n >= few;
    const d = p - usual;
    const tint = d >= 0 ? PALETTE_VAR.primary : PALETTE_VAR.warning;
    return (
      <IconLabel label={label} fullWidth>
        <Stack
          sx={{
            flex: 1,
            height: CONTROLS.arena.heatCellH,
            alignItems: "center",
            justifyContent: "center",
            borderRadius: CONTROLS.microRadius,
            // The fill stays dark enough for light text on any tint
            // (pale text on full orange was unreadable);
            // how far it leans shows in the fill's depth AND its frame.
            bgcolor: sure
              ? withAlpha(tint, Math.min(0.4, Math.abs(d) / 60 + 0.12))
              : "action.hover",
            border: CONTROLS.hairline,
            borderColor: sure
              ? withAlpha(tint, Math.min(1, Math.abs(d) / 30 + 0.3))
              : "transparent",
          }}
        >
          {sure && <Typography variant="label">{t("optimizer.percent", { n: p })}</Typography>}
          <Typography
            variant="hint"
            sx={{ whiteSpace: "nowrap", ...(sure && { color: "text.primary" }) }}
          >
            <Figure
              text={t("common.ofShort", { n: c.w, total: c.n })}
              words={t("arena.landedOf", { landed: c.w, tried: c.n })}
            />
          </Typography>
        </Stack>
      </IconLabel>
    );
  };
  /** One row's cells, a champion's or one build's of theirs: every team. */
  const cellsOf = (m: Pick<BuildMatchup, "all" | "cells">, champ: string) =>
    cols.map((c) => {
      const got = c.id === null ? m.all : m.cells.get(c.id);
      return (
        <Box key={c.id ?? "all"} sx={{ minWidth: 0 }}>
          {cell(
            got,
            c.pct,
            t("arena.cellTip", {
              team: c.id === null ? c.name : markName(c.name),
              champ: markName(champ),
              won: got?.w ?? 0,
              count: got?.n ?? 0,
            }),
          )}
        </Box>
      );
    });
  return (
    <Stack
      direction="row"
      sx={{ gap: CONTROLS.gap.section, flexWrap: "wrap", alignItems: "flex-start" }}
    >
      <Box sx={{ flex: `999 1 ${CONTROLS.arena.detailW}px`, minWidth: 0 }}>
        <Card
          title={t("arena.heatmap")}
          badge={
            <Toolbar>
              <Typography variant="hint">{t("arena.heatmapLead")}</Typography>
              <FlagTile
                label={t("arena.byBuild")}
                detail={t("arena.byBuildTip")}
                on={byBuild}
                onClick={() => setByBuild(!byBuild)}
              >
                <CheckroomRounded sx={{ fontSize: CONTROLS.actionGlyph }} />
              </FlagTile>
              <ValueRow
                label={t("arena.sortLabel")}
                value={sort}
                onChange={setSort}
                options={[
                  { value: "hard" as const, label: t("arena.sortHard") },
                  { value: "met" as const, label: t("arena.sortMet") },
                  { value: "name" as const, label: t("arena.sortName") },
                ]}
              />
            </Toolbar>
          }
        >
          {menu.menu}
          {/* A phone's search stands above the sideways scroller,
              at the box's width, so it never scrolls out of reach. */}
          {metUnder && (
            <Box sx={{ ...PANE_PAD, pb: 0 }}>
              <SearchField
                placeholder={t("arena.findChamp")}
                value={query}
                onChange={setQuery}
                fullWidth
              />
            </Box>
          )}
          {/* Its own scrollbar, the heads pinned over it.
              No padding on top: a pinned head stops at the padding's edge,
              and rows showed through the strip above it. */}
          <FitScroll sx={{ ...PANE_PAD, pt: 0, overflowX: "auto" }}>
            <Box
              ref={heatGrid}
              sx={{
                ...tableSx(
                  metUnder
                    ? `auto auto repeat(${cols.length}, min-content)`
                    : `${CONTROLS.arena.heatNameW}px auto repeat(${cols.length}, minmax(${CONTROLS.arena.heatCellMin}px, 1fr))`,
                ),
                // A phone's columns keep their widths; the box scrolls.
                ...(metUnder && TRACKS_WIDE),
              }}
            >
              {/* The heads are ONE opaque band across every column and the
                  gaps between them, so no row shows through or around it as
                  the rows scroll under. */}
              <Box
                sx={{
                  ...PINNED_HEAD,
                  ...WHOLE_ROW,
                  display: "grid",
                  gridTemplateColumns: "subgrid",
                  alignItems: "stretch",
                }}
              >
                {metUnder ? (
                  <>
                    <Box sx={PIN_CELL} />
                    <Box />
                  </>
                ) : (
                  <Box sx={{ gridColumn: "span 2", display: "flex", alignItems: "end" }}>
                    <SearchField
                      placeholder={t("arena.findChamp")}
                      value={query}
                      onChange={setQuery}
                      fullWidth
                    />
                  </Box>
                )}
                {cols.map((c) => {
                  const head = (
                    <Stack sx={{ alignItems: "center", minWidth: 0 }}>
                      <TruncatedText variant="label" text={c.name} />
                      {/* A phone's column has room for the figure only: the
                          head's name says whose usual it is. */}
                      <Typography variant="hint" sx={{ whiteSpace: "nowrap" }}>
                        {metUnder
                          ? t("optimizer.percent", { n: c.pct })
                          : t("arena.usually", { pct: c.pct })}
                      </Typography>
                    </Stack>
                  );
                  // A team's head picks the team the side card reads.
                  return c.id === null ? (
                    <Box key="all">{head}</Box>
                  ) : (
                    <Button
                      key={c.id}
                      variant="text"
                      {...manualMark("manual.arena.teamHeadMid")}
                      aria-pressed={focused?.id === c.id}
                      onClick={() => setFocus(c.id)}
                      sx={{
                        minWidth: 0,
                        // Two lines (its name, its usual rate): the head grows to them, so its
                        // underline sits below both rather than through the second.
                        height: "auto",
                        textTransform: "none",
                        // The picked team underlined, as a tab is.
                        borderRadius: 0,
                        borderBottomStyle: "solid",
                        borderBottomWidth: CONTROLS.focusRing,
                        borderColor: focused?.id === c.id ? "primary.main" : "transparent",
                      }}
                    >
                      {head}
                    </Button>
                  );
                })}
              </Box>
              {!rows.length && (
                <Typography variant="hint" sx={WHOLE_ROW}>
                  {t("arena.findNone")}
                </Typography>
              )}
              {rows.map((m) => {
                const name = champName(props.heroOf, m.typeId) ?? t("arena.champGone");
                const out = props.log.leftOut.includes(m.typeId);
                return (
                  // Left out, the glyph stays in sight: no reveal hides it.
                  <Box key={m.typeId} sx={{ ...ROW, ...(!out && REVEALS_ON_ROW) }}>
                    <Stack
                      direction="row"
                      spacing={CONTROLS.gap.wrap}
                      {...menu.bind(m.typeId, name)}
                      sx={{
                        alignItems: "center",
                        minWidth: 0,
                        // The glyphs stand in one column at the cells' end
                        // (beating the Stack's own spacing margin).
                        [`& > .${ROW_REVEAL_CLASS}`]: { ml: "auto" },
                        // The face and name dim; the lit glyph says why.
                        ...(out && { [`& > :not(.${ROW_REVEAL_CLASS})`]: { opacity: 0.5 } }),
                        // A phone's row is one line, the face its
                        // pinned first cell (its hover names the champion).
                        ...(metUnder && PIN_CELL),
                      }}
                    >
                      <FaceStrip
                        champs={faces([m.typeId], props.heroOf)}
                        size={CONTROLS.avatar.pickRowEnemy}
                        sourceOf={theirFace}
                      />
                      {!metUnder && <TruncatedText variant="label" text={name} />}
                      <ChampOutGlyph
                        out={out}
                        onClick={() => props.onSave(leaveOut(props.log, m.typeId, !out))}
                      />
                    </Stack>
                    <Typography variant="hint" sx={{ textAlign: "right", whiteSpace: "nowrap" }}>
                      <Figure
                        text={t("arena.metShort", { count: m.all.n })}
                        words={t("arena.met", { count: m.all.n })}
                      />
                    </Typography>
                    {cellsOf(m, name)}
                    {buildsOf(m.typeId).map((bm) => (
                      <Box key={bm.key} sx={{ display: "contents" }}>
                        <Stack
                          direction="row"
                          spacing={CONTROLS.gap.wrap}
                          sx={{
                            alignItems: "center",
                            minWidth: 0,
                            pl: CONTROLS.gap.section,
                            // A phone's build is its sets alone,
                            // pinned; their hover is its numbers' spread.
                            ...(metUnder && PIN_CELL),
                          }}
                        >
                          {metUnder ? (
                            <HoverCard
                              content={spreadHover(bm.units, name) ?? t("arena.needsNone")}
                              inRow="yield"
                            >
                              <Box>
                                <BuildSets b={bm} />
                              </Box>
                            </HoverCard>
                          ) : (
                            <>
                              <BuildSets b={bm} />
                              {/* Its typical numbers; the hover is the whole
                                  spread, which spells the cut text out too. */}
                              <HoverCard
                                content={spreadHover(bm.units, name) ?? t("arena.needsNone")}
                                inRow="yield"
                              >
                                <Typography variant="hint" noWrap sx={{ minWidth: 0 }}>
                                  {buildStatsText(t, bm.units)}
                                </Typography>
                              </HoverCard>
                            </>
                          )}
                        </Stack>
                        <Typography
                          variant="hint"
                          sx={{ textAlign: "right", whiteSpace: "nowrap" }}
                        >
                          <Figure
                            text={t("arena.metShort", { count: bm.all.n })}
                            words={t("arena.met", { count: bm.all.n })}
                          />
                        </Typography>
                        {cellsOf(bm, name)}
                      </Box>
                    ))}
                  </Box>
                );
              })}
            </Box>
          </FitScroll>
        </Card>
      </Box>
      {focused && (
        <Box sx={{ flex: `1 1 ${CONTROLS.arena.cardMin}px`, minWidth: 0 }}>
          <Card
            title={t(byBuild ? "arena.weakBuildsTitle" : "arena.weakTitle", {
              team: markName(focused.name),
            })}
          >
            <Stack spacing={CONTROLS.gap.toolbar}>
              <Typography variant="hint">{t("arena.weakLead")}</Typography>
              {byBuild ? (
                weakBuilds.length ? (
                  <FitScroll sx={PANE_PAD}>
                    <Box
                      sx={tableSx(`auto auto minmax(0, 1fr) auto ${CONTROLS.arena.numW}px auto`)}
                    >
                      {weakBuilds.map((w) => (
                        <Box key={`${w.typeId}:${w.build.key}`} sx={ROW}>
                          <FaceStrip
                            champs={faces([w.typeId], props.heroOf)}
                            size={CONTROLS.avatar.pickRowEnemy}
                            // This build of hers, against the focused team
                            // of ours.
                            sourceOf={metSourceOf("theirs", {
                              ...pageScope(props.kind, props.period, now),
                              vsOurs: { teamId: focused.id },
                              build: w.build.key,
                            })}
                          />
                          <TruncatedText
                            variant="label"
                            text={champName(props.heroOf, w.typeId) ?? t("arena.champGone")}
                          />
                          <BuildSets b={w.build} />
                          <RecordCells of={w} few={few} />
                        </Box>
                      ))}
                    </Box>
                  </FitScroll>
                ) : (
                  <Typography variant="hint">{t("arena.weakNone")}</Typography>
                )
              ) : weak.length ? (
                <FitScroll sx={PANE_PAD}>
                  <Box sx={tableSx(`auto minmax(0, 1fr) auto ${CONTROLS.arena.numW}px auto`)}>
                    {weak.map((w) => (
                      <Box key={w.typeId} sx={ROW}>
                        <FaceStrip
                          champs={faces([w.typeId], props.heroOf)}
                          size={CONTROLS.avatar.pickRowEnemy}
                          sourceOf={theirFace}
                        />
                        <TruncatedText
                          variant="label"
                          text={champName(props.heroOf, w.typeId) ?? t("arena.champGone")}
                        />
                        <RecordCells of={w} few={few} />
                      </Box>
                    ))}
                  </Box>
                </FitScroll>
              ) : (
                <Typography variant="hint">{t("arena.weakNone")}</Typography>
              )}
            </Stack>
          </Card>
        </Box>
      )}
    </Stack>
  );
}

/** A build row's typical SPD, RES and ACC ("—" where none was kept). */
function buildStatsText(t: TranslateFn, units: readonly UnitBuild[]): ReactNode {
  const s = metSpread(units);
  const at = (role: string) => {
    const st = s?.stats.find((x) => x.role === role);
    return st ? fmtStatValue(NEED_AXIS[role]!, st.typical) : NO_VALUE;
  };
  return tNodes(
    t,
    "arena.buildStats",
    { spd: at("speed"), acc: at("accuracy"), res: at("resistance") },
    {
      spdName: <StatName axis={SPD_AXIS} />,
      accName: <StatName axis={ACC_AXIS} />,
      resName: <StatName axis={RES_AXIS} />,
    },
  );
}

/** A row's last three cells: the win rate as a bar and as a figure, and the
 *  wins out of the battles. */
function RecordCells(props: { of: { n: number; w: number; pct: number }; few: number }) {
  const t = useT();
  const { n, w, pct } = props.of;
  return (
    <>
      <Bar pct={pct} quiet={n < props.few} />
      <Typography variant="mono" sx={{ textAlign: "right" }}>
        {t("optimizer.percent", { n: pct })}
      </Typography>
      <Typography variant="hint" sx={{ textAlign: "right" }}>
        <Figure
          text={t("common.ofShort", { n: w, total: n })}
          words={t("arena.landedOf", { landed: w, tried: n })}
        />
      </Typography>
    </>
  );
}

/** A build's EFFECT sets as the Gear cell draws them; a build only its
 *  skills gave away is outlined dashed and says so on hover. */
function BuildSets(props: { b: BuildMatchup }) {
  const t = useT();
  const cell = props.b.sets.length ? (
    <SetsCell sets={props.b.sets} pieceIds={[]} />
  ) : (
    <Typography variant="hint">{t("arena.noEffectSet")}</Typography>
  );
  if (!props.b.seen) return cell;
  return (
    <IconLabel label={t("arena.buildSeen")}>
      <Box
        sx={{
          display: "inline-flex",
          border: CONTROLS.hairline,
          borderStyle: "dashed",
          borderColor: "divider",
          borderRadius: CONTROLS.microRadius,
          p: CONTROLS.pad.tight,
        }}
      >
        {cell}
      </Box>
    </IconLabel>
  );
}

function avoidStatus(
  t: TranslateFn,
  a: AvoidEntry,
  now: ReturnType<typeof boardById>,
  rules: ArenaStepSettings["avoid"],
  nowMs: number,
  regearPct: number,
) {
  const v = avoidVerdict(a, now.get(a.enemyId) ?? null, rules, nowMs, regearPct);
  switch (v.k) {
    case "avoid":
      return (
        <StatusMark
          icon={<DoNotDisturbOnOutlined />}
          label={t("arena.statusAvoided")}
          color="warning"
        />
      );
    case "newTeam":
      return (
        <StatusMark
          icon={<ReplayRounded />}
          label={t("arena.statusTryAgain")}
          detail={t("arena.whyNewTeam")}
          color="primary"
        />
      );
    case "powerMoved":
      return (
        <StatusMark
          icon={<ReplayRounded />}
          label={t("arena.statusTryAgain")}
          detail={
            v.pct < 0
              ? t("arena.whyWeaker", { pct: -v.pct })
              : t("arena.whyStronger", { pct: v.pct })
          }
          color="primary"
        />
      );
    case "forgotten":
      return (
        <StatusMark
          icon={<ReplayRounded />}
          label={t("arena.statusTryAgain")}
          detail={t("arena.whyForgotten")}
          quiet
        />
      );
  }
}

export function AvoidedTab(props: {
  log: ArenaLog;
  kind: ArenaKind;
  heroOf: HeroOf;
  board: Parameters<typeof boardById>[0];
  /** The leg that meets these enemies next: "try again" is judged by ITS
   *  rules, the usual ones where no routine plays this arena. */
  leg: ArenaLeg | null;
  onSave: (log: ArenaLog) => void;
}) {
  const t = useT();
  const confirm = useConfirm();
  const nowMs = useNowMs();
  const enemyMenu = useEnemyMenu(props.log, props.onSave);
  const est = useAuraEstimate(props.log.battles);
  const now = boardById(props.board?.kind === props.kind ? props.board : null);
  const rules = avoidRulesOf(props.leg, props.kind);
  const { config } = useApp();
  const regear = learnFromConfig(config, nowMs).regearPct!;
  const rows = props.log.avoided
    .filter((a) => a.kind === props.kind)
    .sort((a, b) => b.lostAtMs - a.lostAtMs);
  return (
    <Card
      title={t("arena.tabAvoided")}
      badge={
        <Button
          color="error"
          disabled={!rows.length}
          onClick={async () => {
            if (
              await confirm({
                title: t("arena.clearConfirm"),
                detail: t("arena.clearConfirmDetail"),
                action: t("common.clear"),
              })
            )
              props.onSave(clearAvoided(props.log, props.kind));
          }}
        >
          {t("arena.clearList")}
        </Button>
      }
    >
      <Stack spacing={CONTROLS.gap.wrap}>
        {enemyMenu.menu}
        <Typography variant="hint">{t("arena.avoidedIntro")}</Typography>
        <Typography variant="hint">
          {!props.leg
            ? t("arena.rulesUsual", { pct: regear, days: rules.forgetDays ?? 0 })
            : rules.forgetDays == null
              ? t("arena.rulesOfLegNever", {
                  routine: markName(props.leg.routine.name),
                  pct: regear,
                })
              : t("arena.rulesOfLeg", {
                  routine: markName(props.leg.routine.name),
                  pct: regear,
                  days: rules.forgetDays,
                })}
        </Typography>
        {rows.length === 0 && <Typography variant="hint">{t("arena.avoidedEmpty")}</Typography>}
        {/* Its own scrollbar: the intro stays, the rows scroll under it. */}
        <FitScroll sx={PANE_PAD}>
          <Stack spacing={CONTROLS.gap.wrap}>
            {rows.map((a) => {
              const seen = now.get(a.enemyId);
              const when = whenLabel(t, a.lostAtMs, nowMs);
              const last = providers.arenaScout.lastMet(
                props.log.battles,
                props.kind,
                a.enemyId,
                [a.teams.flat()],
                est,
              )[0];
              return (
                <PickMenuRow
                  key={a.enemyId}
                  standalone
                  faces={
                    <FaceStrip
                      champs={faces(a.teams.flat(), props.heroOf)}
                      count={CONTROLS.enemyFaceCount}
                      size={CONTROLS.avatar.pickRowEnemy}
                      // As the scout knows them, else her average here.
                      sourceOf={(c, k) => battleFace(last?.[k], c.typeId, "theirs", props.kind)}
                    />
                  }
                  title={a.name}
                  titleBadges={
                    <CountBadge
                      label={
                        a.byHand ? t("arena.byHand") : t("arena.lostCount", { count: a.losses })
                      }
                    />
                  }
                  detail={
                    seen
                      ? t("arena.avoidDetailNow", {
                          power: grouped(a.power),
                          now: grouped(seen.teamPower),
                        })
                      : t("arena.avoidDetail", { power: grouped(a.power) })
                  }
                  status={avoidStatus(t, a, now, rules, nowMs, regear)}
                  when={when.short}
                  whenTip={<WhenTip ms={a.lostAtMs} />}
                  menu={{
                    title: t("arena.enemyTitle"),
                    open: enemyMenu.open({
                      kind: a.kind,
                      userId: a.enemyId,
                      name: a.name,
                      teams: a.teams,
                      teamPower: a.power,
                    }),
                  }}
                />
              );
            })}
          </Stack>
        </FitScroll>
      </Stack>
    </Card>
  );
}

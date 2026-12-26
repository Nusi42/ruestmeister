// Taking the Gear screen's selection UP to a level, one piece at a time.
//
// The sell counterpart (`sellStage.tsx`) stages a SET: the game's sell mode
// holds many ticks at once, so the whole selection syncs in one call and the
// player presses Sell themselves. Upgrading cannot work that way — the game
// upgrades one piece per interaction — so a selection here is not a screen
// state but a PLAN: an ordered list of operations, each spending silver, each
// able to fail. That difference is why this is a run with a start, a pause and
// a stop rather than a second button beside Stage.
//
// The plan is a GOAL: pick a target level, and every selected piece under it
// is taken to it. Pieces already at or above the target are filtered out —
// there is nothing to do — but they stay ON SCREEN, greyed, saying so: nine of
// thirty-eight quietly vanishing is how a user loses trust in a count.
//
// The guard is NOT the sell guard, and the differences are the point:
//   · a tag the user set to "never upgrade" is the ONLY thing that holds
//     a piece — their own instruction, set per account in Settings. It holds
//     the run the way the sell guard holds a stage round, and it is lifted the
//     same way: Upgrade asks once, naming every held piece, and an answer of
//     "upgrade them anyway" takes them along. A veto
//     stops what runs unwatched — Mirror, which has nobody to ask — never a
//     user standing in front of the plan reading what it would do;
//   · the sellfile's verdict does NOT hold. It used to, on the reasoning that
//     silver spent on gear you are about to sell is wasted, but that is the
//     user's call and not ours to make for them:
//     upgrading a piece is exactly how you find out whether it is worth
//     keeping, and a keep verdict is no instruction to upgrade either. The
//     Sellfile filters are right there for anyone who wants that cut;
//   · INBOX gear is allowed, unlike selling: unclaimed gear cannot be sold but
//     it can be levelled;
//   · `UiPiece.locked` is NOT consulted. The game has no player-facing gear
//     lock — that flag is the bridge's `readOnly`, which the sell guard holds
//     on because selling such a piece would fail. Upgrading has no such
//     problem, so there is nothing here to hold.
//
// The PLAN is readable for free — opening the panel spends nothing, and
// seeing what a run would touch (and skip, and why) is useful on its own.
// Upgrade is the one thing that spends: one backend call per piece walks it
// to the target (`autopilot::upgrade`, no game screen opened), and the
// account's gear-statistics record folds each piece's levels in.
//
// Sell and upgrade, the same button with the run set to it, is the farm's
// gear pass over the selection (`sellAndUpgrade`, `src/farm/gear.ts`): the
// pieces go up check by check, the
// sellfile judges them at each check, and what it sells is sold before the
// next levels. It asks once, because a sale cannot be undone.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import Slider from "@mui/material/Slider";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import MenuItem from "@mui/material/MenuItem";
import Select from "@mui/material/Select";
import {
  Explainer,
  FieldRow,
  FLEX_FILL,
  GROWING_DIALOG,
  heldPiecesDetail,
  IconLabel,
  SectionTitle,
  SCROLL_PANE,
  StatusBand,
  useConfirm,
  TruncatedText,
  ValueRow,
} from "./components";
import { type GearStats, recordWalk, rollMilestones } from "./gearStats";
import { GearStatsPanel } from "./gearStatsPanel";
import { grouped } from "./arenaStats";
import { api, type GameEvent, type HeroRow, type SfcPieceVerdict, uiMsgFromError } from "./api";
import { judgeNew, SELLFILE_CHECK_ARGS, storedAccount, sellAndUpgrade } from "./farm/gear";
import { MilestoneRewards } from "./farm/milestoneRewards";
import type { FarmRun } from "./farm/model";
import { dropReached, eventOpen } from "./farm/points";
import { farmsDropReached, farmsLoad } from "./farm/store";
import { Gated } from "./gated";
import { useT, type TranslateFn } from "./i18n";
import {
  type FollowPlace,
  GearAccordionGrid,
  type GearCell,
  type GearFollow,
} from "./optimizer/gearGrid";
import {
  ASCEND_MIN_LEVEL,
  MAX_LEVEL,
  type AccountData,
  slotName,
  type Tags,
  type UiPiece,
  vetoedByTag,
} from "./optimizer/model";
import { manualMark } from "./pageManual";
import type { SellGuard } from "./sellStage";
import { useSessionState } from "./uiSession";
import { useApp } from "./state";
import { CONTROLS, TABULAR } from "./theme";
import { RunFooter, RunNowPill, RunStrip, useFollowState } from "./runStrip";
import { goalReached, upgradesScore, upgradeTo, type PointsGoal } from "./upgradeStop";
import { MenuIcon } from "./menuIcons";

/** The levels a player actually aims for — the game's own upgrade milestones,
 *  where the primary stat steps. Every level in between is still reachable;
 *  these are the ones the slider LABELS.
 *
 *  Derived from the ceiling in the distilled reference rather than spelled
 *  out, so a game that raises the cap moves this with it. */
export const LEVEL_MILESTONES = rollMilestones(MAX_LEVEL);

/** Nothing re-read yet — shared, so an untouched panel allocates nothing and
 *  the merge can short-circuit on its emptiness. */
const NO_PIECES: ReadonlyMap<number, UiPiece> = new Map();
const NO_IDS: ReadonlySet<number> = new Set();

/** Every level gets a tick; the milestones also get a NUMBER under them. A
 *  tick on each step is what makes the four worth aiming for readable as
 *  landmarks rather than as the only stops. */
const LEVEL_MARKS = Array.from({ length: MAX_LEVEL + 1 }, (_, level) => ({
  value: level,
  label: LEVEL_MILESTONES.includes(level) ? String(level) : undefined,
}));

/** Why a selected piece is not in the run. `done` is not a hold — there is
 *  simply nothing left to do to it — but it shares the channel so the panel
 *  can account for every piece the user selected. `sold`: Sell and upgrade
 *  sold it in this run; it is gone once the account is read again.
 *
 *  Sell and upgrade adds three (`planSell`): `sellFirst`, the sellfile sells
 *  it now, so it is sold before any level; `keptBack`, the sellfile sells it
 *  but the guard keeps it, so it stays as it is; `unjudged`, the sellfile has
 *  not judged it, so it is neither upgraded nor sold. */
export type UpgradeHold = "done" | "tag" | "sold" | "sellFirst" | "keptBack" | "unjudged";

/** How the run treats the sellfile: `keep` upgrades and sells nothing,
 *  `sell` asks the sellfile at each check and sells what it sells. */
export type RunMode = "keep" | "sell";

/** What Sell and upgrade's plan judges with: the sellfile's verdicts by id
 *  and the sell guard, as the Gear page already holds them for its cards and
 *  its sell buttons — one read, never a second fetch here. Null without a
 *  sellfile. */
export type RunSellfile = {
  verdicts: ReadonlyMap<number, SfcPieceVerdict>;
  guard: SellGuard;
} | null;

/** One selected piece, as the plan reads it. */
export type PlanEntry = {
  piece: UiPiece;
  /** Absent = in the run. */
  hold?: UpgradeHold;
};

/**
 * The selection split against a target level. THE plan — the panel renders it
 * and the (future) walk consumes it, so neither can hold its own opinion about
 * what a target means.
 *
 * Order is the selection's own: a run walks the pieces in the order the grid
 * lists them, which is the order the user sees.
 */
export function planUpgrade(
  selection: readonly number[],
  pieceById: Map<number, UiPiece>,
  tags: Tags,
  target: number,
): PlanEntry[] {
  const out: PlanEntry[] = [];
  for (const id of selection) {
    const piece = pieceById.get(id);
    if (!piece) continue;
    // The user's OWN veto is the only hold: they said "never upgrade what
    // carries this tag", and nothing else here overrides what they asked
    // for. A sellfile verdict is an opinion about SELLING, not about what is
    // worth levelling.
    const hold: UpgradeHold | undefined = vetoedByTag(tags, "upgrade", id)
      ? "tag"
      : piece.level >= target
        ? "done"
        : undefined;
    out.push({ piece, hold });
  }
  return out;
}

/**
 * The plan as Sell and upgrade meets it, from what the pass itself decides at
 * its first read (`judgeNew`): what it sells is sold before any level, what the
 * guard keeps and what the sellfile has not judged stay as they are. A piece
 * the sellfile keeps goes up, and is asked again at each check on the way.
 */
export function planSell(
  entries: readonly PlanEntry[],
  judged: { sell: readonly number[]; held: readonly number[]; upgrade: readonly UiPiece[] },
): PlanEntry[] {
  const sell = new Set(judged.sell);
  const held = new Set(judged.held);
  const up = new Set(judged.upgrade.map((p) => p.id));
  return entries.map((e) => {
    if (e.hold === "done" || e.hold === "sold") return e;
    const id = e.piece.id;
    if (sell.has(id)) return { ...e, hold: "sellFirst" };
    if (e.hold === "tag") return e;
    if (held.has(id)) return { ...e, hold: "keptBack" };
    if (!up.has(id)) return { ...e, hold: "unjudged" };
    return e;
  });
}

/** What the plan's summary line states — counted once, because the panel says
 *  these numbers and the run's own progress is measured against them. */
export function planTally(entries: readonly PlanEntry[]): {
  run: number;
  done: number;
  /** Left as they are: the user's "never upgrade" tag, and with Upgrade and
   *  sell also what the guard keeps back and what the sellfile has not
   *  judged. */
  held: number;
  /** Sold before any level (Sell and upgrade). */
  sold: number;
} {
  let run = 0;
  let done = 0;
  let held = 0;
  let sold = 0;
  for (const e of entries) {
    if (e.hold == null) run++;
    else if (e.hold === "done") done++;
    else if (e.hold === "sellFirst") sold++;
    else if (e.hold !== "sold") held++;
  }
  return { run, done, held, sold };
}

/** One entry's band text — the line under its card. A held piece says WHY in
 *  the user's own terms; a piece in the run says where it is going. */
export function bandText(entry: PlanEntry, target: number, t: TranslateFn): string {
  switch (entry.hold) {
    case "done":
      return t("upgradeRun.bandDone");
    case "tag":
      return t("upgradeRun.bandTag");
    case "sold":
      return t("upgradeRun.bandSold");
    case "sellFirst":
      return t("upgradeRun.bandSellFirst");
    case "keptBack":
      return t("upgradeRun.bandKeptBack");
    case "unjudged":
      return t("upgradeRun.bandUnjudged");
    default:
      return t("upgradeRun.bandPlanned", { from: entry.piece.level, to: target });
  }
}

/**
 * The Upgrade entry point beside the Stage buttons — one control, gated.
 *
 * The ellipsis is doing real work: this OPENS the run panel, it does not
 * start upgrading. Stage ticks boxes and is free; a run spends silver, so the
 * two must not read as interchangeable despite sitting together.
 */
export function UpgradeRunControls({
  selection,
  ticked,
  shown,
  pieceById,
  data,
  heroOf,
  onSaveTags,
  onSaveGearStats,
  sellfile,
}: {
  /** The ticked pieces the screen still shows. */
  selection: readonly number[];
  /** Every ticked piece, the ones a filter hides included. */
  ticked: readonly number[];
  /** Every shown piece — the plan's subject when nothing is ticked, so an
   *  unticked screen means "all of these" rather than "nothing". */
  shown: readonly number[];
  /** The screen's vault index. */
  pieceById: Map<number, UiPiece>;
  /** The account: its tags (the veto), and its gear-statistics record —
   *  what past runs did, read when the record is opened. */
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
  onSaveTags: (tags: Tags) => void;
  /** The record as a run leaves it — written through the account, so the
   *  next run starts from it. */
  onSaveGearStats: (stats: GearStats) => void;
  /** The account's sellfile and sell guard: Sell and upgrade needs one. */
  sellfile: RunSellfile;
}) {
  const stats = data.gearStats;
  const t = useT();
  const [open, setOpen] = useState(false);
  // The record of past runs, opened by the glyph beside Upgrade.
  const [statsOpen, setStatsOpen] = useState(false);
  // Nothing ticked means every shown piece. The button
  // is dead only when none of them can go up — a screen of +16s has nothing
  // to plan.
  // "Nothing ticked" means nothing at all: with ticks the filter hides, all
  // shown pieces are not what the user picked, so the button waits instead
  // of spending silver on them. A tick on a piece that is gone from the
  // account (sold) is none.
  const ticksHidden = selection.length === 0 && ticked.some((id) => pieceById.has(id));
  const pieces = selection.length > 0 ? selection : ticksHidden ? [] : shown;
  const canUpgrade = pieces.some((id) => (pieceById.get(id)?.level ?? MAX_LEVEL) < MAX_LEVEL);
  return (
    <>
      {/* NOT gated: opening the plan spends nothing, and being able to read
          what a run WOULD do — and what it would skip, and why — is useful on
          its own. Only Upgrade is gated, because only Upgrade spends silver.

          The framed glyph beside it (Upgrade's own frame) opens the RECORD of past runs: a statistic about
          upgrading belongs to the upgrade verb, not to a nav entry of its
          own. Its own button, never a right-click menu of one row — and live
          while Upgrade is dead, because "what did my past runs cost?" has
          nothing to do with the current selection. */}
      <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
        <Explainer wrap tip={ticksHidden ? t("upgradeRun.ticksHidden") : undefined}>
          <Button disabled={!canUpgrade} onClick={() => setOpen(true)}>
            {t("upgradeRun.open")}
          </Button>
        </Explainer>
        <IconLabel label={t("gearStats.open")} detail={t("gearStats.openDetail")}>
          <Button
            aria-label={t("gearStats.open")}
            aria-haspopup="dialog"
            onClick={() => setStatsOpen(true)}
          >
            <MenuIcon of="gearStatistics" fontSize="small" />
          </Button>
        </IconLabel>
      </Stack>
      {statsOpen && <GearStatsPanel stats={stats} onClose={() => setStatsOpen(false)} />}
      {open && (
        <UpgradeRunDialog
          selection={pieces}
          pieceById={pieceById}
          data={data}
          heroOf={heroOf}
          onSaveTags={onSaveTags}
          onSaveGearStats={onSaveGearStats}
          sellfile={sellfile}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

/**
 * The run panel: pick a target, read what the run will touch, start it.
 *
 * The target is set FIRST and the plan reacts to it live, so the player always
 * sees what will actually be spent on before anything is. Once running it
 * locks: moving it mid-run would silently redefine what the remaining pieces
 * cost, so changing your mind means Stop and a fresh plan against gear as it
 * then stands.
 */
function UpgradeRunDialog({
  selection,
  pieceById,
  data,
  heroOf,
  onSaveTags,
  onSaveGearStats,
  sellfile,
  onClose,
}: {
  selection: readonly number[];
  pieceById: Map<number, UiPiece>;
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
  onSaveTags: (tags: Tags) => void;
  /** The account's record so far is `data.gearStats` — a run folds its
   *  levels into a copy and hands it back once at the end. */
  onSaveGearStats: (stats: GearStats) => void;
  sellfile: RunSellfile;
  onClose: () => void;
}) {
  const hasSellfile = sellfile != null;
  const tags = data.tags;
  const stats = data.gearStats;
  const t = useT();
  const confirm = useConfirm();
  // The most useful default: the level a piece must reach before it can be
  // ascended, which is where most upgrading actually stops.
  const [target, setTarget] = useState(ASCEND_MIN_LEVEL);
  // The pieces this run has re-read from the game, whole. A run changes what
  // it touches well before the store hears about it, so the panel replanned
  // from the vault copy it opened with: every card still said "12 → 16" after
  // the game had done it.
  //
  // The whole ROW, not just the level: the primary stat and every substat
  // scale with it, so a merge that moved the level alone showed the new level
  // beside the old numbers (the same panel). Refreshed
  // through `api.artifactRows` and decoded by `decodePiece` — the sync's own
  // decoder, so a refreshed piece is built exactly as a synced one is.
  const [refreshed, setRefreshed] = useState<ReadonlyMap<number, UiPiece>>(NO_PIECES);
  // The store catching up is not a second opinion, it is the same read
  // arriving late — so a refreshed piece simply stands until the store's copy
  // agrees. Keyed by id, dropped when the store's own level reaches it.
  const planned = useMemo(() => {
    if (refreshed.size === 0) return pieceById;
    const merged = new Map(pieceById);
    for (const [id, piece] of refreshed) {
      const stored = merged.get(id);
      if (stored && piece.level > stored.level) merged.set(id, piece);
    }
    return merged;
  }, [pieceById, refreshed]);
  // What Sell and upgrade sold here: the store drops it with its next read.
  const [sold, setSold] = useState<ReadonlySet<number>>(NO_IDS);
  const plain = useMemo(
    () =>
      planUpgrade(selection, planned, tags, target).map((e) =>
        sold.has(e.piece.id) ? { ...e, hold: "sold" as const } : e,
      ),
    [selection, planned, tags, target, sold],
  );
  // Upgrade only, or sell what the sellfile sells: ONE run either way,
  // started by one button, and the cards say what this mode does to each.
  // Kept for the session, so a player who sells reopens on selling.
  const [mode, setMode] = useSessionState<RunMode>("upgradeRun:mode", () => "keep");
  const selling = mode === "sell" && hasSellfile;
  // What the sell pass would judge at its first read, from the page's own
  // verdicts and guard: they re-read with the sync that follows a run, so
  // the levels it gained are judged anew.
  const entries = useMemo(() => {
    if (!selling || !sellfile) return plain;
    const pieces = plain.filter((e) => e.hold == null || e.hold === "tag").map((e) => e.piece);
    return planSell(
      plain,
      judgeNew(pieces, () => true, sellfile.verdicts, sellfile.guard, true),
    );
  }, [plain, selling, sellfile]);
  // The events that pay points for upgrades now, and where the run stops in
  // each: the goal picked on the Farm page, unless changed here. A game not
  // connected has none.
  const [events, setEvents] = useState<GameEvent[]>([]);
  const [picked, setPicked] = useState<FarmRun["eventGoals"]>([]);
  const [stopAt, setStopAt] = useState<Record<number, number | null>>({});
  useEffect(() => {
    let alive = true;
    void Promise.all([api.eventsNow(), farmsLoad(data.accountId)]).then(
      ([all, farms]) => {
        if (!alive) return;
        setEvents(all.filter((ev) => eventOpen(ev, Date.now()) && upgradesScore(ev)));
        setPicked(dropReached(farms.run.eventGoals, all));
        void farmsDropReached(data.accountId, all);
      },
      () => {},
    );
    return () => {
      alive = false;
    };
  }, [data.accountId]);
  const stops = useMemo<EventStop[]>(
    () =>
      events.map((event) => {
        const goal = picked.find((g) => g.eventId === event.id)?.points ?? null;
        const at = event.id in stopAt ? stopAt[event.id]! : goal;
        // Points already reached are no stop: nothing would be upgraded.
        const open = (p: number) => p > event.points;
        const choices = [...event.milestones.map((m) => m.points), ...(goal == null ? [] : [goal])];
        return {
          event,
          at: at != null && open(at) ? at : null,
          choices: [...new Set(choices)].filter(open).sort((a, b) => a - b),
        };
      }),
    [events, picked, stopAt],
  );
  // What the run has done so far. `busy` is the ONE thing the buttons read,
  // so Upgrade/Stop cannot disagree with what is actually happening.
  const [run, setRun] = useState<UpgradeRunState>({
    busy: false,
    spent: 0,
    levels: 0,
    current: null,
    error: null,
    reached: null,
    report: null,
    done: 0,
    total: 0,
    to: null,
    sold: null,
  });
  // Read by the loop rather than closed over: a Stop pressed mid-run must be
  // seen by the iteration already in flight, and state would be stale there.
  const stoppedRef = useRef(false);

  const stop = useCallback(() => {
    stoppedRef.current = true;
  }, []);

  // The account's record, accumulated across the whole run and written ONCE
  // at the end — a store write per level would be dozens of round trips for a
  // number nobody reads until the screen is opened.
  const recordRef = useRef<GearStats>(stats);

  // Every level moves the vault's change counter, and the live poll answers
  // each with a full vault read on the game's main thread — between pieces,
  // in competition with the run's own reads. Held for the run; the release
  // syncs once, which is when the new levels land in the store.
  const { holdLiveSync, config } = useApp();
  useEffect(() => {
    if (!run.busy) return;
    holdLiveSync("upgrade-run", true);
    return () => holdLiveSync("upgrade-run", false);
  }, [run.busy, holdLiveSync]);

  /** Shows the events' fresh points, and drops the farm goals they reach. */
  const showEvents = useCallback(
    (fresh: GameEvent[]) => {
      setEvents((old) => old.map((ev) => fresh.find((x) => x.id === ev.id) ?? ev));
      void farmsDropReached(data.accountId, fresh);
    },
    [data.accountId],
  );

  /** The event points a run stopped at, in words. */
  const reachedText = useCallback(
    (goals: PointsGoal[], fresh: GameEvent[]) => {
      const goal = goalReached(goals, fresh);
      return t("upgradeRun.reached", {
        event: events.find((ev) => ev.id === goal?.eventId)?.title ?? "",
        points: grouped(goal?.points ?? 0),
      });
    },
    [events, t],
  );

  /**
   * Walks the plan, one piece at a time.
   *
   * Serial on purpose — the game has ONE upgrade overlay, so two pieces at
   * once would fight over it. Each piece's levels are driven by the backend
   * in a single call; this loop only decides what comes next.
   *
   * Stop is checked BETWEEN pieces: a level already in flight has been paid
   * for and cannot be recalled, so pretending otherwise would be dishonest.
   */
  const start = useCallback(async () => {
    // The pieces the user's own veto holds — asked about ONCE, before a coin
    // is spent (`heldPiecesDetail` names each piece and why it is held).
    // `done` is not a hold: there is nothing to do
    // to those pieces, so there is nothing to override.
    const held = entries.filter((e) => e.hold === "tag");
    // All of them or none: the question is asked about the held pieces as a
    // group, so the answer is one boolean rather than a per-piece pick.
    let takeHeld = held.length > 0;
    if (takeHeld) {
      // Answered no: the run still goes ahead with everything NOT held. The
      // question was about the held pieces alone, so a no cannot cancel a run
      // the user already asked for by clicking Upgrade.
      takeHeld = await confirm({
        title: t("upgradeRun.heldTitle", { count: held.length }),
        detail: heldPiecesDetail(
          t,
          t("upgradeRun.heldLead"),
          held.map((e) => ({ piece: e.piece, why: "upgradeRun.bandTag" as const })),
        ),
        action: t("upgradeRun.upgradeAnyway"),
      });
    }
    // Answered "upgrade them anyway": the held pieces join the run, in the
    // grid's own order — the order the plan is read in.
    const queue = entries
      .filter((e) => e.hold == null || (takeHeld && e.hold === "tag"))
      .map((e) => e.piece.id);
    // Nothing to walk — the only way here is a plan of held pieces alone whose
    // ask was declined. Returning BEFORE the reset below is the point: a run
    // that upgrades nothing must not erase what an earlier one spent, or the
    // footer's silver total would vanish and Close would revert to Cancel on
    // silver that is gone for good.
    if (queue.length === 0) return;
    stoppedRef.current = false;
    setRun(startedRun(queue.length));
    const goals = goalsOf(stops);
    let spent = 0;
    let levels = 0;
    let finished = 0;
    for (const id of queue) {
      if (stoppedRef.current) break;
      setRun((r) => ({ ...r, current: id }));
      try {
        // No game UI is opened, so there is nothing to lose track of between
        // pieces. One call takes the piece to the target; with an event's
        // points to stop at, one per level that pays (`upgradeTo`).
        const piece = planned.get(id);
        if (!piece) continue;
        const walk = await upgradeTo(
          data.accountId,
          { piece, from: piece.level },
          target,
          goals,
          () => !stoppedRef.current,
          showEvents,
        );
        const gained = walk.steps.reduce((n, s) => n + s.levelAfter - s.levelBefore, 0);
        spent += walk.steps.reduce((n, s) => n + s.silver, 0);
        levels += Math.max(0, gained);
        // Shown at once, whether or not it reached the target: a run that stalls
        // out of silver has still moved these pieces. Without a fresh read the
        // card stays on the store's copy, which the sync corrects later.
        const { after } = walk;
        if (after) setRefreshed((m) => new Map(m).set(id, after));
        // Fold it into the account's record. The cost covers every attempt of
        // every level crossed, which is the honest figure — the game bills
        // for the failures too; the record spreads it over the levels.
        recordRef.current = recordWalk(recordRef.current, piece, walk, Date.now());
        if (walk.end !== "stopped" && walk.steps.length) finished += 1;
        setRun((r) => ({ ...r, spent, levels, done: finished }));
        if (walk.end === "goal") {
          const fresh = await api.eventsNow();
          showEvents(fresh);
          setRun((r) => ({ ...r, reached: reachedText(goals, fresh) }));
          break;
        }
        // Short of the target means the game stopped early — out of silver,
        // and the next piece would hit the same wall.
        if (walk.end === "stalled") {
          setRun((r) => ({ ...r, error: t("upgradeRun.stalled") }));
          break;
        }
      } catch (e) {
        setRun((r) => ({ ...r, error: uiMsgFromError(t, e) }));
        break;
      }
    }
    setRun((r) => ({ ...r, busy: false, current: null }));
    // One write for the whole run.
    if (recordRef.current !== stats) onSaveGearStats(recordRef.current);
  }, [
    data.accountId,
    entries,
    target,
    t,
    planned,
    stats,
    onSaveGearStats,
    confirm,
    stops,
    showEvents,
    reachedText,
  ]);

  /**
   * Sell and upgrade: the farm's gear pass over the pieces under the target.
   * They go up check by check, the sellfile judges them at each check, and
   * what it sells and the guard allows is sold before the next levels. The
   * pieces at the target are judged once more. One question first, because a
   * sale cannot be undone; the "never upgrade" tag holds without asking.
   */
  const startSell = useCallback(async () => {
    const ok = await confirm({
      title: t("upgradeRun.sellTitle"),
      detail: t("upgradeRun.sellDetail"),
      action: t("upgradeRun.sell"),
    });
    if (!ok) return;
    // Every piece not at the level yet: the pass judges them itself, and
    // the plan's cards only foretell what it will decide.
    const pick = new Set(
      entries.filter((e) => e.hold !== "done" && e.hold !== "sold").map((e) => e.piece.id),
    );
    stoppedRef.current = false;
    setRun({ ...startedRun(pick.size), sold: 0 });
    const goals = goalsOf(stops);
    try {
      const out = await sellAndUpgrade({
        t,
        accountId: data.accountId,
        ids: pick,
        to: target,
        // The panel's own order, as Upgrade goes.
        order: [...pick],
        goals,
        guardTeamGear: config?.gear.guard_team_gear,
        held: async () => !stoppedRef.current,
        onPiece: (id) => setRun((r) => ({ ...r, current: id })),
        onEvents: showEvents,
        // The bar counts one round at a time: what is sold takes no further
        // part, so the next round's total is only what is left.
        onRound: (round) => setRun((r) => ({ ...r, ...round })),
        onUpgraded: (piece) => setRefreshed((m) => new Map(m).set(piece.id, piece)),
        onSold: (ids) => setSold((s) => new Set([...s, ...ids])),
        onTally: (tally) =>
          setRun((r) => ({
            ...r,
            spent: tally.silverSpent,
            levels: tally.levels,
            sold: tally.sold,
          })),
      });
      const fresh = out.end === "goal" ? await api.eventsNow().catch(() => null) : null;
      if (fresh) showEvents(fresh);
      setRun((r) => ({
        ...r,
        error:
          out.end === "noSellfile"
            ? t("farm.gearNoSellfile")
            : out.end === "stalled"
              ? t("upgradeRun.stalled")
              : null,
        reached: fresh ? reachedText(goals, fresh) : null,
        report: t("upgradeRun.sellReport", {
          sold: out.tally.sold,
          silver: grouped(out.tally.silverEarned),
          held: out.held,
        }),
      }));
    } catch (e) {
      setRun((r) => ({ ...r, error: uiMsgFromError(t, e) }));
    }
    // The pass wrote the record itself: the panel and the page take it up, so
    // a later Upgrade adds to it.
    const after = await storedAccount(data.accountId).catch(() => null);
    if (after && after.gearStats !== recordRef.current) {
      recordRef.current = after.gearStats;
      onSaveGearStats(after.gearStats);
    }
    setRun((r) => ({ ...r, busy: false, current: null }));
  }, [
    confirm,
    t,
    entries,
    stops,
    data.accountId,
    target,
    config,
    showEvents,
    reachedText,
    onSaveGearStats,
  ]);

  return (
    // Not closable while a run walks: Escape or a backdrop click would
    // unmount the loop's only Stop with the loop still spending.
    // pick-surface-allow: the body is also the page manual's shot, drawn
    // without a frame, so its title and buttons live in `UpgradeRunBody`.
    <Dialog
      open
      onClose={run.busy ? undefined : onClose}
      maxWidth="lg"
      fullWidth
      slotProps={GROWING_DIALOG}
    >
      <UpgradeRunBody
        entries={entries}
        target={target}
        onTarget={setTarget}
        stops={stops}
        onStopAt={(id, points) => setStopAt((m) => ({ ...m, [id]: points }))}
        run={run}
        data={data}
        heroOf={heroOf}
        onSaveTags={onSaveTags}
        onClose={onClose}
        mode={selling ? "sell" : "keep"}
        onMode={setMode}
        onStart={() => void (selling ? startSell() : start())}
        hasSellfile={hasSellfile}
        onStop={stop}
      />
    </Dialog>
  );
}

/** A run just started, over `total` pieces. */
const startedRun = (total: number): UpgradeRunState => ({
  busy: true,
  spent: 0,
  levels: 0,
  current: null,
  error: null,
  reached: null,
  report: null,
  done: 0,
  total,
  to: null,
  sold: null,
});

/** The event points the run stops at. */
const goalsOf = (stops: readonly EventStop[]): PointsGoal[] =>
  stops.flatMap((s) => (s.at == null ? [] : [{ eventId: s.event.id, points: s.at }]));

/** One running event that pays points for upgrades, and the points the run
 *  stops at (null: none). */
export type EventStop = { event: GameEvent; at: number | null; choices: number[] };

/** What a run has done so far. `busy` is the ONE thing the buttons read. */
export type UpgradeRunState = {
  busy: boolean;
  spent: number;
  levels: number;
  /** The piece being worked on — its card wears the marker. */
  current: number | null;
  error: string | null;
  /** The event points that ended it, in words. */
  reached: string | null;
  /** What Sell and upgrade sold and held, in words. */
  report: string | null;
  /** Pieces this run finished, of the `total` it set out to do (0 before
   *  the first Upgrade: the strip then counts the plan). */
  done: number;
  total: number;
  /** Sell and upgrade: the level this round takes its pieces to; `done` and
   *  `total` then count that round. Null outside a round. */
  to: number | null;
  /** Pieces Sell and upgrade sold; null in a run that sells nothing. */
  sold: number | null;
};

/** The run panel's body: the target, the plan's cards and Upgrade/Stop — apart
 *  from the dialog so the page manual can show it without opening a run. */
export function UpgradeRunBody({
  entries,
  target,
  onTarget,
  stops,
  onStopAt,
  run,
  data,
  heroOf,
  onSaveTags,
  onClose,
  mode,
  onMode,
  onStart,
  hasSellfile,
  onStop,
}: {
  entries: PlanEntry[];
  target: number;
  onTarget: (level: number) => void;
  stops: EventStop[];
  onStopAt: (eventId: number, points: number | null) => void;
  run: UpgradeRunState;
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
  onSaveTags: (tags: Tags) => void;
  onClose: () => void;
  /** Upgrade only, or sell what the sellfile sells: the one button runs
   *  this mode, and the cards say what it does to each piece. */
  mode: RunMode;
  onMode: (mode: RunMode) => void;
  onStart: () => void;
  /** Selling needs a sellfile: without one its choice is dimmed. */
  hasSellfile: boolean;
  onStop: () => void;
}) {
  const t = useT();
  const tally = useMemo(() => planTally(entries), [entries]);
  // Pulled out of the run state so the memo below depends on the VALUE — a
  // `run.current` in a dependency array is a mutable read, which is exactly
  // what the exhaustive-deps rule warns about.
  const current = run.current;

  // The list follows the piece being upgraded until the user scrolls; the
  // strip's Show and the Now pill bring it back.
  const follow = useFollowState();
  // The grid is virtualized: a card outside its window is not in the page,
  // so neither the scroll nor the pill can find it by its element. The grid
  // follows the piece itself and says where it sits.
  const [place, setPlace] = useState<FollowPlace>(null);
  // Show and the pill ask for the piece AGAIN: while the list still follows,
  // `follow.resume()` changes no state, so the tick is what re-runs the
  // grid's scroll for a piece outside its window.
  const [showTick, setShowTick] = useState(0);
  const showNow = () => {
    follow.resume();
    setShowTick((n) => n + 1);
  };
  const gridFollow = useMemo<GearFollow>(
    () => ({ id: current, keep: follow.following, tick: showTick, onPlace: setPlace }),
    [current, follow.following, showTick],
  );
  const currentEntry = current != null ? entries.find((e) => e.piece.id === current) : undefined;
  /** What is being upgraded now: its slot and the levels it is crossing. */
  const now = currentEntry ? (
    <TruncatedText
      variant="hint"
      text={t("upgradeRun.nowPiece", {
        slot: slotName(currentEntry.piece.slot),
        levels: bandText(currentEntry, target, t),
      })}
    />
  ) : null;

  // Every entry carries a band, in the run or not — the grid's footer height
  // is reserved per grid, so a card without one would be a layout hole rather
  // than a tidy gap. It is also why "already there" is written out.
  const cells = useMemo<GearCell[]>(
    () =>
      entries.map((e) => ({
        piece: e.piece,
        footer: <UpgradeBand entry={e} target={target} live={current === e.piece.id} />,
      })),
    [entries, target, current],
  );

  return (
    <Stack spacing={CONTROLS.gap.toolbar} sx={{ p: CONTROLS.gap.section, ...FLEX_FILL }}>
      <SectionTitle>{t("upgradeRun.title")}</SectionTitle>

      {/* The target, and what it does to the plan — one row, because they
            are one question: the number is only meaningful beside the count
            it produces. */}
      {/* The three settings are FieldRows: one label column, so the slider,
          the toggle and the points field start at one edge (each
          row packed its own label, and nothing lined up). */}
      {/* The mark labels hang BELOW the track, so the row needs room for
          them — without it they were drawn over whatever followed.
          Bottom padding OUTSIDE the row rather than a
          taller row: the label and the tally stay centred on the track, and
          the row keeps one row's height (no bracket beside it). */}
      <Box sx={{ pb: CONTROLS.gap.section }}>
        <FieldRow label={t("upgradeRun.target")}>
          <Stack
            direction="row"
            spacing={CONTROLS.gap.section}
            sx={{ alignItems: "center", flex: 1, minWidth: 0 }}
          >
            {/* EVERY level is reachable (`step` 1), and the milestones are
              merely LABELLED — a player who wants +7 can have it, and the
              four they usually aim for are one click away. `step={null}`
              here would have restricted the target to the milestones alone,
              which is not what a "target level" means. */}
            <Slider
              value={target}
              min={0}
              max={MAX_LEVEL}
              step={1}
              marks={LEVEL_MARKS}
              valueLabelDisplay="auto"
              // Locked while a run walks: moving it would change what the pieces
              // still waiting cost.
              disabled={run.busy}
              onChange={(_, v) => onTarget(v as number)}
              aria-label={t("upgradeRun.targetAria")}
              sx={{ maxWidth: CONTROLS.slots.filterSlider, flexShrink: 0 }}
            />
            {/* One whole key with placeholders — a translator can reorder the
              counts freely. */}
            <Typography variant="hint">
              {mode === "sell"
                ? t("upgradeRun.tallySell", {
                    run: tally.run,
                    sold: tally.sold,
                    done: tally.done,
                    held: tally.held,
                  })
                : t("upgradeRun.tally", { run: tally.run, done: tally.done, held: tally.held })}
            </Typography>
          </Stack>
        </FieldRow>
      </Box>

      {/* What the run does with gear the sellfile sells: one run either way,
          so it is a value of the run, not a second button beside Start.
          Locked while a run walks, like the
          target. */}
      <FieldRow label={t("upgradeRun.mode")}>
        <ValueRow<RunMode>
          bare
          label={t("upgradeRun.mode")}
          value={mode}
          onChange={onMode}
          options={[
            {
              value: "keep",
              label: t("upgradeRun.modeKeep"),
              hover: t("upgradeRun.modeKeepTip"),
              disabled: run.busy,
            },
            {
              value: "sell",
              // The button's own name: the manual says it reads the same.
              label: t("upgradeRun.sell"),
              hover: hasSellfile
                ? t("upgradeRun.sellTip", SELLFILE_CHECK_ARGS)
                : t("farm.gearNoSellfile"),
              disabled: run.busy || !hasSellfile,
            },
          ]}
        />
      </FieldRow>

      {/* Where an event's points end the run. The line stands without an
          event too, so the events' read moves nothing. */}
      <Stack
        sx={{ justifyContent: "center", minHeight: CONTROLS.run.footerH }}
        data-testid="upgrade-stops"
      >
        {stops.length === 0 && (
          <Typography variant="hint">{t("upgradeRun.stopNoEvent")}</Typography>
        )}
        {stops.map(({ event, at, choices }) => {
          const pointsLabel = (p: number) => t("upgradeRun.stopPoints", { points: grouped(p) });
          // The points take one column as wide as the longest of them, so
          // every milestone's rewards start at one edge (they trailed
          // each label at its own width). `ch` per
          // character holds the widest label: its digits are tabular.
          const pointsW = `${Math.max(0, ...choices.map((p) => pointsLabel(p).length))}ch`;
          // A milestone shows what it pays, as the Farm page's events do; a
          // goal set between milestones pays nothing of its own.
          const rewardsAt = (p: number) =>
            event.milestones.find((m) => m.points === p)?.rewards ?? [];
          // One line for the open list (`minWidth`: the column) and the
          // closed field (none: it stays as wide as its own goal).
          const pointsLine = (p: number, minWidth?: string) => (
            <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}>
              <Box component="span" sx={{ ...TABULAR, minWidth }}>
                {pointsLabel(p)}
              </Box>
              <MilestoneRewards rewards={rewardsAt(p)} heroOf={heroOf} small />
            </Stack>
          );
          return (
            <FieldRow key={event.id} label={t("upgradeRun.stopAt", { event: event.title })}>
              <Select
                value={at ?? 0}
                disabled={run.busy}
                onChange={(e) => onStopAt(event.id, Number(e.target.value) || null)}
                // The closed field shows the goal and what it pays,
                // without the open list's column width.
                renderValue={(v) => (v ? pointsLine(v) : t("upgradeRun.stopNever"))}
                inputProps={{ "aria-label": t("upgradeRun.stopAtAria", { event: event.title }) }}
                // Its name carries the event's, so the manual pins it by this.
                {...manualMark("manual.gear.up.stopMid")}
              >
                <MenuItem value={0}>{t("upgradeRun.stopNever")}</MenuItem>
                {choices.map((p) => (
                  <MenuItem key={p} value={p}>
                    {pointsLine(p, pointsW)}
                  </MenuItem>
                ))}
              </Select>
              {/* The live points ride behind the field, not in the label: a
                  long event title in the two-line label cut them off. */}
              <Typography variant="hint" sx={TABULAR}>
                {t("upgradeRun.stopNow", { points: grouped(event.points) })}
              </Typography>
            </FieldRow>
          );
        })}
      </Stack>

      {/* THE RUN STRIP: how far, which piece NOW,
          and what has been spent — above the list, so it can be read
          wherever the list is scrolled. There from the first paint (before
          Upgrade it counts the plan and reads Now "—"), so starting, ticking
          and ending move nothing. */}
      <RunStrip
        done={run.done}
        total={run.total > 0 ? run.total : tally.run}
        count={
          run.to == null
            ? undefined
            : t("upgradeRun.round", { level: run.to, done: run.done, total: run.total })
        }
        now={now}
        onShow={showNow}
        tally={
          <Typography variant="hint">
            {t(run.sold == null ? "upgradeRun.spent" : "upgradeRun.spentSold", {
              silver: grouped(Math.round(run.spent)),
              levels: run.levels,
              sold: run.sold ?? 0,
            })}
          </Typography>
        }
      />

      <Box
        sx={{
          position: "relative",
          flex: 1,
          minHeight: 0,
          display: "flex",
          flexDirection: "column",
        }}
      >
        <RunNowPill dir={place} now={now} onShow={showNow} />
        <Box
          onWheel={follow.release}
          onPointerDown={follow.release}
          onKeyDown={follow.release}
          onTouchStart={follow.release}
          sx={SCROLL_PANE}
        >
          <GearAccordionGrid
            cells={cells}
            data={data}
            heroOf={heroOf}
            onSaveTags={onSaveTags}
            hasFooters
            follow={gridFollow}
          />
        </Box>
      </Box>

      <RunFooter
        notice={run.error ?? run.report ?? run.reached}
        tone={run.error ? "error" : "warning"}
      >
        {/* Close, not Cancel, once a run has spent: nothing can be taken
            back, so offering "cancel" would be a lie. */}
        <Button onClick={onClose} disabled={run.busy}>
          {run.spent > 0 ? t("common.close") : t("common.cancel")}
        </Button>
        {/* ONE button in one place through the run's whole life: Upgrade
            becomes Stop while it walks. Stop takes effect BETWEEN pieces —
            a level in flight is already paid for and cannot be recalled.

            Upgrade is live while anything COULD run — the held pieces
            included, since the confirm can take them along. It is dead only
            when every piece is already at the target, which no answer can
            change. Sell and upgrade asks nothing about held pieces: it is
            live only while a piece goes up or is sold first, since a piece
            kept back or not judged yet is left as it is. */}
        <Gated id="gear.upgrade.run">
          {run.busy ? (
            <Button variant="destructive" onClick={onStop}>
              {t("upgradeRun.stop")}
            </Button>
          ) : (
            <Button
              variant="primary"
              disabled={
                mode === "sell"
                  ? tally.run === 0 && tally.sold === 0
                  : tally.run === 0 && tally.held === 0
              }
              onClick={onStart}
            >
              {mode === "sell" ? t("upgradeRun.sell") : t("upgradeRun.start")}
            </Button>
          )}
        </Gated>
      </RunFooter>
    </Stack>
  );
}

/** The band under one card: silver and outcome is the whole vocabulary, and
 *  deliberately nothing else — no stat deltas, roll counts or efficiency
 *  scores. A grid of forty cards each carrying five figures is unreadable at
 *  exactly the moment the user needs to spot the one that went wrong.
 *
 *  (The silver half waits on the bridge's `price` reaching the UI model; until
 *  then a planned piece states its levels, which it does know.) */
function UpgradeBand({
  entry,
  target,
  live,
}: {
  entry: PlanEntry;
  target: number;
  /** The piece the run is on RIGHT NOW — the app's "this, now" colour, the
   *  same mark the queue's running row wears. */
  live?: boolean;
}) {
  const t = useT();
  // The user's own veto, and a sale that cannot be undone: both stand out.
  const held = entry.hold === "tag" || entry.hold === "sellFirst";
  const text = live ? t("upgradeRun.bandRunning") : bandText(entry, target, t);
  return (
    <Box sx={{ height: "100%" }}>
      <StatusBand
        height="100%"
        live={live}
        color={held ? "warning.main" : entry.hold ? "text.disabled" : "text.primary"}
        border={held ? "warning.main" : "divider"}
        label={text}
      >
        {/* A held band is where the manual points for the tag that holds it. */}
        <span {...(entry.hold === "tag" ? manualMark("settings.upgradeLocked") : {})}>{text}</span>
      </StatusBand>
    </Box>
  );
}

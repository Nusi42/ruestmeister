// THE MOVES CARD beside the plan tree (Teams › Battle plan): "how would THIS plan play from here?",
// answered while the plan is being written. It is the Battle page's card
// (`MovesCard`) reading the app's ONE play-ahead (src/playAheadStore.ts): a
// play-ahead the Battle page or a play-ahead battle's guard was given for
// this plan is already on screen here, and one asked for here serves them.
// While the fight follows it, it stands minus the moves that landed — it is
// never played again for a turn it already said. An edit to the plan marks
// the answer stale rather than replaying on its own: a press is one shadow
// cast, and the user is mid-edit.
//
// THE ROWS TALK TO THE PLAN: a move of ours played ahead
// remembers the skill priorities that chose it (`ShadowRollout.chosenBy`), so resting on
// it lights them in the tree, and a click puts the tree's preview on the
// board that move was decided on — "why did it do that?", answered in place.
// ONE CARD, ONE BEHAVIOUR ("the Turns card here and
// on the Battle page act weirdly different"). The moves that LANDED are
// listed above the moves played ahead, as on the Battle page; the
// "play ahead after each turn" switch is the Battle page's own setting
// (`useAheadSettings`), so a fight left there is played ahead here
// the same way; the card folds to the same rail. What stays the tab's own
// is what the tab is FOR: a row played ahead talks to the plan.

import { teamT } from "./planCopies";
import { bestLine, matchLine, sayLineBreak, shownLineNow, watchShownLine } from "./bestMove";
import { providers } from "./providers";
import { boardIsPvp } from "./pvpBoard";
import { useBestDrive } from "./bestDrive";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Typography from "@mui/material/Typography";
import {
  api,
  type BattleSnapshot,
  type BattleUnit,
  type HistoryEntry,
  type ShadowRollout,
} from "./api";
import { liveTrials } from "./battleRunner";
import { inBattleNow } from "./inBattle";
import { BattleStats } from "./battleStats";
import { FILL_HEIGHT } from "./components";
import type { useFightPreview } from "./fightPreview";
import { useAheadSettings } from "./aheadReach";
import { useT, type TranslateFn } from "./i18n";
import { useMoveFilter } from "./moveFilter";
import { MoveList, rowsUpTo, type EndRow } from "./moveList";
import { MovesCard } from "./movesCard";
import {
  answerFor,
  asksPlan,
  covers,
  givesWay,
  isPaused,
  playAheadStore,
  reachGrows,
  standingFor,
  teamQuestion,
  usePlayAheadStore,
  type Question,
} from "./playAheadStore";
import {
  battleGoalWord,
  bestLineEnding,
  endingColor,
  rolloutFailedText,
  rolloutOutcomeText,
  trialNamer,
} from "./playAheadText";
import {
  FIGHT_ACTION_LABEL,
  trialStateOf,
  trialsAfter,
  type FieldedTeam,
  type TeamPlan,
  type TrialState,
} from "./plans";
import { actionTone } from "./rulesBoard";
import { useBattleRun } from "./state";
import { useSessionState } from "./uiSession";

/** How often the card asks where the running battle stands. */
const STANDING_POLL_MS = 2000;

/** Two reads of the landed moves are one when they end on the same row: the
 *  list is re-read every tick, and a fresh array each time re-rendered a
 *  thousand-row list for nothing. The last row is compared whole — it may
 *  be the open window, still growing. */
function sameRows(a: HistoryEntry[] | null, b: HistoryEntry[] | null): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  return JSON.stringify(a[a.length - 1]) === JSON.stringify(b[b.length - 1]);
}

/** The plan a play-ahead is asked with, kept whole: the switch asks again on
 *  its own with the plan that was ASKED, never a half-made edit. */
type AskedPlan = { key: string; plan: TeamPlan | null; aim: FieldedTeam };

/** The card's question at a board of the running battle — the press's and
 *  the every-turn switch's alike. `stamp` makes a press a new ask even at a
 *  board that was asked already. */
function tabQuestion(
  at: { fight: number; moves: number },
  asked: AskedPlan,
  reach: number,
  stamp = "",
): Question {
  return {
    key: `tab|${at.fight}|${at.moves}|${reach}|${asked.key}${stamp && `|${stamp}`}`,
    fight: at.fight,
    moves: at.moves,
    plan: asked.plan,
    planKey: asked.key,
    aim: asked.aim,
    reach,
  };
}

/** THE PLAY-AHEAD'S END ROW, in words: what the
 *  RESULT SCREEN does there — a give-up is only the way to it — else, with
 *  no battle goal to judge, how it ended; and the colour of that answer. One
 *  sentence for both screens that show the row. */
function aheadEndWords(t: TranslateFn, r: ShadowRollout): { text: string; color?: string } | null {
  const verdict = r.battleGoal?.verdict ?? null;
  if (verdict)
    return {
      text: t(r.stop === "giveUp" ? "teams.aheadEndGivenUp" : "teams.aheadEndPlayedOut", {
        action: t(FIGHT_ACTION_LABEL[verdict]),
      }),
      color: actionTone(verdict),
    };
  const o = rolloutOutcomeText(t, r);
  if (!o) return null;
  return { text: o.text, color: endingColor(o) };
}

/** THE END ROW as the Turns list draws it, for a play-ahead that reached
 *  an end (`ShadowRollout.end`); null for none. `picked`: its board is the
 *  one shown, so a click lets it go. */
export function aheadEndRowOf(
  t: TranslateFn,
  r: ShadowRollout | null | undefined,
  picked: boolean,
  onPick: () => void,
): EndRow | null {
  const words = r?.end ? aheadEndWords(t, r) : null;
  if (!r?.end || !words) return null;
  return {
    ...words,
    turn: r.end.board.current_turn,
    picked,
    line: picked ? t("teams.aheadRowBack") : t("teams.aheadEndShows"),
    onPick,
  };
}

/** THE LINE BEST PLAYS BY as the Turns list draws it ahead: what its last
 *  live search found, minus the moves that landed as it said. Null while
 *  nothing of ours plays (`on`), or once the battle that began at `started`
 *  went another way. One rule for both screens that show the list. */
export function useBestAhead(
  on: boolean,
  started: number | null,
  history: readonly HistoryEntry[],
) {
  const t = useT();
  const line = useSyncExternalStore(watchShownLine, shownLineNow);
  const match = useMemo(
    () => (on && started != null ? matchLine(line, started, history) : null),
    [on, line, started, history],
  );
  const broke = match?.broke ?? null;
  useEffect(() => {
    if (broke) sayLineBreak(broke);
  }, [broke]);
  const rows = match?.ahead;
  if (!rows?.length) return null;
  return {
    label: t("battle.bestHeading"),
    entries: rows,
    outcome: bestLineEnding(t, line, line?.end ?? rows[rows.length - 1]?.turn),
  };
}

/** No landed moves: one array, so a memo on it holds. */
const NO_ROWS: HistoryEntry[] = [];

export function PlayAheadPanel({
  fieldedTeam,
  pv,
  rail,
  onHoverSkillPriorities,
  onPickSkillPriorities,
  onPickBoard,
  runAhead,
}: {
  fieldedTeam: FieldedTeam;
  /** A team is playing a play-ahead battle (`runPlaysAhead`): the press is
   *  dead and nothing is asked here. */
  runAhead: boolean;
  /** The tab's fight preview: a clicked move puts its board on it. */
  pv: ReturnType<typeof useFightPreview>;
  /** Folded to the narrow rail — held by the tab, whose column narrows. */
  rail: { on: boolean; onToggle: () => void };
  /** The skill priorities that chose the move under the pointer; null = none is. */
  onHoverSkillPriorities: (skillPriorities: string[] | null) => void;
  /** A move was clicked: the skill priorities that chose it, for the tree to show. */
  onPickSkillPriorities: (skillPriorities: string[]) => void;
  /** A landed move of ours was clicked: its board is going up on the
   *  preview under this key, and the tree is to light the skill priority that fires
   *  there. */
  onPickBoard: (key: string) => void;
}) {
  const t = useT();
  // How far (the battle's end), "play ahead after each turn", and how long
  // the ask at work still takes — the Battle page's own settings and the
  // same count-down.
  const { reach, each, setEach, controls: aheadControls } = useAheadSettings();
  // The stats fold, as on the Battle page: off until asked for.
  const [stats, setStats] = useSessionState("teams:aheadStats", () => false);
  // Which way the list reads, as on the Battle page: the card's own toggle.
  const [newestFirst, setNewestFirst] = useSessionState("teams:aheadNewestFirst", () => false);
  // Memoized on the team, as on the Battle page: the key serializes the
  // whole plan, and this card re-renders with every report of an ask.
  const { plan, planKey } = useMemo(() => teamQuestion(fieldedTeam), [fieldedTeam]);
  const store = usePlayAheadStore();
  // The plan the answer on screen was asked with: an edit since makes it
  // stale, said under the heading rather than replayed.
  const [asked, setAsked] = useState<AskedPlan>(() => ({ key: planKey, plan, aim: fieldedTeam }));
  // While it plays ahead after each turn, the switch asks the plan AS IT IS
  // NOW: it once kept asking the one Play last pressed, so an edit went on
  // being answered by the plan before it.
  // Adjusted during render, React's pattern for state that follows a prop.
  if (each && asked.key !== planKey) setAsked({ key: planKey, plan, aim: fieldedTeam });
  // Null until the first read answers: the press is never dead for the
  // moment the tab takes to look.
  const [inBattle, setInBattle] = useState<boolean | null>(null);
  // The answer held for the plan on screen, as it stands in the running
  // battle — asked of the recorder on a slow tick, since this tab has no
  // move list of its own to compare against.
  const [standing, setStanding] = useState<ShadowRollout | null>(null);
  // The rows an ask showed last, held until the next read of `standing`:
  // when an ask ends — played out or stopped —
  // its rows go before the answer is read back, and the list blinked empty.
  const [bridge, setBridge] = useState<HistoryEntry[] | null>(null);
  // The held answer's rows that NO LONGER HOLD (`outdatedRows`): on show, in
  // italic, until something fresher is there.
  const [outdated, setOutdated] = useState<HistoryEntry[] | null>(null);
  // The moves of the running battle that LANDED, from its first row.
  const [landed, setLanded] = useState<HistoryEntry[] | null>(null);
  // The running battle's start: which recorded fight its landed moves are.
  const [liveFight, setLiveFight] = useState<number | null>(null);
  // The Chimera's trials as the LIVE fight has them — what the card's stats
  // and its rows' trial marks read on the Battle page too, so a play-ahead
  // says "would land" against what has landed. Asked when the record moved,
  // not on every tick (`liveTrials`).
  const [trials, setTrials] = useState<TrialState | null>(null);
  const [trialsFor] = useState(liveTrials);
  // Our champions on the LIVE board, read once per battle: whom the stats
  // fold lists while the first play-ahead still plays — an answer's own
  // board only comes with the answer, and the table stood empty until then.
  // The board itself is kept too: it says whether the fight has trials.
  const [liveUnits, setLiveUnits] = useState<{
    fight: number;
    units: BattleUnit[];
    board: BattleSnapshot;
  } | null>(null);
  // The running battle is one the app plays no moves of ahead (`MoveAdvisor`).
  const [barred, setBarred] = useState(false);
  const unitsForRef = useRef<number | null>(null);
  const fightBoardRef = useRef<BattleSnapshot | null>(null);
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      const on = await inBattleNow();
      // Any answer for this plan is SHOWN, however far it reaches (`reach:
      // 1`): one that stopped short is the fight ahead all the same, and
      // asking more of it once hid it and said nothing was played.
      const now = on ? await standingFor({ planKey: asked.key, reach: 1 }, { landed: true }) : null;
      if (!alive) return;
      const read = now?.landed ?? null;
      setInBattle(on);
      setStanding(now ? now.data : null);
      setBridge(null);
      const stale = now?.outdated ?? null;
      setOutdated((prev) => (sameRows(prev, stale) ? prev : stale));
      setLanded((prev) => (sameRows(prev, read) ? prev : read));
      setLiveFight(now ? now.fight : null);
      // THE SWITCH PLAYS AHEAD ON ITS OWN, as on the Battle page: once no
      // answer stands — none yet, a move that differed, the rows ran out.
      // THE SCREEN ON VIEW DECIDES: an ask of THIS
      // plan in flight (the Battle page's, played on after it was left) is
      // shown here and waited for; one of another plan gives way.
      // Only a team that is PLAYING is never overtaken. One ask per board: a
      // failed one is held under its key and is not made again. An answer
      // that stands but stops short of the reach grown since is asked
      // further too.
      const held = answerFor(playAheadStore.get(), asked.key);
      const farEnough =
        now?.data != null &&
        held != null &&
        covers(held, { fight: now.fight, planKey: asked.key, reach });
      const going = playAheadStore.get().asking;
      const waits = barred || runAhead || asksPlan(going, asked.key);
      if (now && each && !farEnough && !waits) {
        // One that stopped at the old reach and stands is CONTINUED.
        void playAheadStore.ask(tabQuestion(now, asked, reach), {
          resume: (now.data != null && reachGrows(held, reach)) || now.topsUp,
        });
      }
      if (now && unitsForRef.current !== now.fight) {
        const fight = now.fight;
        const board = await api.battleState().catch(() => null);
        if (!alive) return;
        const units = board?.teams.find((tm) => tm.is_player)?.units;
        // Marked read only once it answered, like the trials below.
        if (board && units?.length) {
          unitsForRef.current = fight;
          fightBoardRef.current = board;
          setBarred(!providers.moveAdvisor.offered(boardIsPvp(board)));
          setLiveUnits({ fight, units, board });
        }
      }
      const trialsNow = await trialsFor(
        now ? `${now.fight}:${now.moves}` : "",
        now && unitsForRef.current === now.fight ? fightBoardRef.current : null,
      );
      if (alive) setTrials(trialsNow);
    };
    void tick();
    const id = setInterval(() => void tick(), STANDING_POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
    // The answer moving is a reason to look again at once; so is the switch.
  }, [asked, reach, each, barred, runAhead, store.answers, trialsFor]);

  const [failed, setFailed] = useState(false);
  // Busy = THIS plan is being played ahead, here or on the Battle page. Any
  // other plan's ask is not this card's to show or stop.
  const going = store.asking;
  const busy = going != null && going.q.planKey === asked.key;
  // A team PLAYING ahead plays ahead itself.
  const runLocked = runAhead ? t("battle.aheadByRun") : undefined;
  /** `fresh` throws the moves played ahead away (Play again); otherwise a
   *  stopped play-ahead that still stands is continued. */
  const play = async (fresh = false) => {
    // At ANY reach: a pause is continued however far it is then played.
    const now = await standingFor({ planKey, reach: 1 });
    const q: AskedPlan = { key: planKey, plan, aim: fieldedTeam };
    setAsked(q);
    setFailed(false);
    // A new answer is another fight ahead: the board of the old one leaves.
    pv.showBoard(null);
    onHoverSkillPriorities(null);
    // A stopped play-ahead that still stands is CONTINUED, not played again.
    const data = await playAheadStore.ask(tabQuestion(now, q, reach, String(Date.now())), {
      // The store as it stands NOW, past the await — not this render's.
      resume: !fresh && isPaused(answerFor(playAheadStore.get(), planKey)) && now.data != null,
    });
    setFailed(!data);
  };

  // The rows of the ask at work, as they come — only an ask of THIS plan's:
  // another team's (the Battle page may be playing another ahead) or a Try is
  // no answer to this card's question.
  const soFar = store.partial;
  const partial = busy && soFar && soFar.key === going?.key ? soFar.rows : null;
  // A play-ahead that BROKE OFF gives way to the rows in flight (`givesWay`):
  // its outcome line once stood under them.
  const shown = standing && givesWay(standing, !!partial?.length) ? null : standing;
  // Held across the gap between an ask's end and the read that follows it;
  // adjusted during render, React's pattern for state that follows a prop.
  if (partial && partial !== bridge) setBridge(partial);
  // The rows that no longer hold stand in until the next play-ahead's FIRST
  // row comes, as on the Battle page — an ask with none yet blanks nothing.
  const fresh = partial ?? shown?.rows ?? bridge;
  // The live fight's moves that landed.
  const before = landed ?? NO_ROWS;
  // The line BEST plays by, where no pre-play stands, as on the Battle page.
  const { battleRun } = useBattleRun();
  const drive = useBestDrive();
  const playing = (battleRun != null && !battleRun.done) || drive.on || drive.other;
  const bestAhead = useBestAhead(playing && inBattle === true, liveFight, before);
  const bestLeads = bestAhead != null && !fresh?.length;
  const showsOutdated = !bestLeads && !fresh?.length && outdated != null;
  const aheadRows = showsOutdated ? outdated : (fresh ?? NO_ROWS);
  // Every row the card can show, for its filter.
  const rows = [...before, ...(bestLeads ? bestAhead.entries : aheadRows)];
  const stale = shown != null && asked.key !== planKey;
  const locked =
    inBattle === false ? t("teams.aheadNoBattle") : barred ? t("prePlay.deadPvpReason") : runLocked;
  /** Throws the moves played ahead away, on both screens: nothing plays
   *  ahead on its own until Go. */
  const clearAhead = () => {
    setEach(false);
    playAheadStore.clear();
    setFailed(false);
    setBridge(null);
    setOutdated(null);
  };

  // ---- the rows talk to the plan ----
  // While the ask plays, the moves it played so far already talk to the
  // plan and open their boards; the answer it ends
  // in keeps the ask's key, so a board opened meanwhile stays picked.
  const chosenBy = partial ? soFar?.chosenBy : shown?.chosenBy;
  const shownKey = partial ? going?.key : answerFor(store, asked.key)?.key;
  const boardKey = (e: HistoryEntry) => `${shownKey ?? ""}#${e.index}`;
  const pickedRow = pv.board ? aheadRows.find((e) => boardKey(e) === pv.board?.key) : undefined;
  const link = {
    linked: (e: HistoryEntry) => e.actorIsPlayer && chosenBy?.[e.index] != null,
    onHover: (e: HistoryEntry | null) =>
      onHoverSkillPriorities(e ? (chosenBy?.[e.index]?.skillPriorities ?? null) : null),
    onPick: (e: HistoryEntry) => {
      // "Why did it do that?": the tree scrolls to the skill priority and lights it —
      // whether or not the board that far ahead was kept.
      const skillPriorities = chosenBy?.[e.index]?.skillPriorities;
      if (skillPriorities?.length) onPickSkillPriorities(skillPriorities);
      const kept = chosenBy?.[e.index];
      const held = kept?.board;
      if (pv.board?.key === boardKey(e)) pv.showBoard(null);
      else if (held)
        pv.showBoard({
          key: boardKey(e),
          snapshot: held,
          label: t("teams.aheadBoard", { turn: e.turn ?? held.current_turn }),
          trials: trialStateOf(kept.trials),
        });
    },
    picked: pickedRow?.index ?? null,
    why: (e: HistoryEntry) => bestLine(t, chosenBy?.[e.index]?.best),
    line: (e: HistoryEntry) =>
      pv.board?.key === boardKey(e)
        ? t("teams.aheadRowBack")
        : chosenBy?.[e.index]?.board
          ? t("teams.aheadRowShows")
          : t("teams.aheadRowNotKept"),
  };
  const ourUnits =
    shown?.board?.teams.find((tm) => tm.is_player)?.units ??
    (inBattle ? liveUnits?.units : undefined) ??
    [];
  // While the play-ahead still plays, the trials its rows so far landed —
  // as live as the damage they add up to; then the answer's own list.
  const trialsAhead =
    partial && trials ? trialsAfter(trials, partial) : trialStateOf(shown?.trials);
  // THE STATS STAND ON THE BOARD SHOWN, as on the Battle page:
  // with a move's board up in the preview, So
  // far is the battle up to it and the trials the ones it was kept with;
  // Played ahead stays where the play-ahead ends.
  const boardCut = pickedRow
    ? { soFar: rowsUpTo(aheadRows, pickedRow.index), trials: pv.board?.trials ?? null }
    : null;
  // THE BOARD IT ENDED ON: the battle goal stopped the fight
  // there, or the battle ended, and no move follows it to keep it — so the
  // closing row shows it, the way a row shows its own.
  const endKey = `${shownKey ?? ""}#end`;
  const ended = !partial && !showsOutdated ? shown?.end : undefined;
  const endRow = aheadEndRowOf(t, ended ? shown : null, pv.board?.key === endKey, () =>
    pv.board?.key === endKey || !ended
      ? pv.showBoard(null)
      : pv.showBoard({
          key: endKey,
          snapshot: ended.board,
          label: t("teams.aheadEndBoard", { turn: ended.board.current_turn }),
          trials: trialStateOf(ended.trials),
        }),
  );
  const filter = useMoveFilter("teams:aheadFilter", rows, liveUnits?.board ?? null);
  const shownRows = filter.apply(before);
  const playedAhead = bestLeads
    ? { ...bestAhead, entries: filter.apply(bestAhead.entries) }
    : shown || partial || failed || showsOutdated
      ? {
          label: t("battle.planHeading"),
          entries: filter.apply(aheadRows),
          ...(showsOutdated ? { outdated: t("battle.aheadOutdated") } : {}),
          outcome: shown ? rolloutOutcomeText(t, shown) : failed ? rolloutFailedText(t) : null,
          goal: shown?.battleGoal
            ? battleGoalWord(teamT(t, fieldedTeam), fieldedTeam, shown.battleGoal)
            : null,
          end: endRow,
          again: {
            label: t("battle.previewAgain"),
            onClick: () => void play(true),
            disabled: busy || locked != null,
          },
          ...(locked ? {} : { clear: { label: t("battle.previewClear"), onClick: clearAhead } }),
        }
      : null;
  // A move of the LIVE fight that landed, picked: the board its turn started
  // on comes out of the recording and goes up on the preview, as a move
  // played ahead does (only those were clickable).
  const landedKey = (e: HistoryEntry) => `landed#${liveFight ?? ""}#${e.index}`;
  const pickLanded = async (e: HistoryEntry) => {
    const key = landedKey(e);
    if (pv.board?.key === key) return pv.showBoard(null);
    const fights = await api.recorderFights().catch(() => []);
    const fight = fights.find((f) => f.started_ms === liveFight);
    if (!fight) return;
    const snap = await api.recorderBoard(fight.index, e.index).catch(() => null);
    if (!snap) return;
    pv.showBoard({
      key,
      snapshot: snap,
      label: t("teams.landedBoard", { turn: e.turn ?? snap.current_turn }),
    });
    if (e.actorIsPlayer) onPickBoard(key);
  };
  const pickedLanded = before.find((e) => pv.board?.key === landedKey(e))?.index;
  const empty = locked ?? t("teams.aheadEmpty");
  // Go CONTINUES a stopped play-ahead that still stands; a fresh one is the
  // every-turn switch's to ask, which Go switches on.
  const continues = isPaused(answerFor(store, asked.key)) && shown != null && !stale;
  return (
    <MovesCard
      // As tall as the tab has room (`BesideMoves`), and the list scrolls
      // ITSELF: a play-ahead to the end of a Chimera fight is a thousand
      // rows.
      sx={FILL_HEIGHT}
      rail={rail}
      filter={filter.chip}
      order={{ newestFirst, onToggle: () => setNewestFirst((v) => !v) }}
      stats={{
        open: stats,
        onToggle: () => setStats((v) => !v),
        // From the first move played ahead, not from the answer: the rows so
        // far add up as they come, and the trials with them.
        body: ourUnits.length ? (
          <BattleStats
            stateKey="teams"
            playing={each}
            units={ourUnits}
            history={before}
            ahead={aheadRows.length ? aheadRows : null}
            upTo={pickedLanded != null ? rowsUpTo(before, pickedLanded) : null}
            soFar={boardCut?.soFar}
            trials={boardCut ? boardCut.trials : pickedLanded != null ? null : trials}
            trialsAhead={trialsAhead}
            timeline={[]}
          />
        ) : null,
      }}
      ahead={{
        ...aheadControls(busy),
        onPlay: () => {
          // A stopped play-ahead is continued; one of a plan edited since is
          // played again by the plan as it is now.
          if (continues || stale) void play();
        },
        continues,
        locked,
      }}
      note={stale ? <Typography variant="hint">{t("teams.aheadStale")}</Typography> : undefined}
    >
      {filter.on && shownRows.length === 0 && !playedAhead?.entries.length ? (
        rows.length ? (
          <Typography variant="hint">{t("battle.movesFilterNone")}</Typography>
        ) : (
          <Typography variant="hint">{empty}</Typography>
        )
      ) : shownRows.length || playedAhead ? (
        <MoveList
          focusKey={filter.key}
          entries={shownRows}
          // The live fight's last move — where the play-ahead under it starts.
          current={pickedLanded ?? before[before.length - 1]?.index ?? -1}
          now={pickedLanded == null}
          onPick={(row) => {
            const e = before.find((x) => x.index === row);
            if (e) void pickLanded(e);
          }}
          rail={rail.on}
          playedAhead={playedAhead}
          link={playedAhead && !bestLeads ? link : undefined}
          newestFirst={newestFirst}
          trialName={trialNamer(t, trials, trialsAhead)}
        />
      ) : (
        <Typography variant="hint">{empty}</Typography>
      )}
    </MovesCard>
  );
}

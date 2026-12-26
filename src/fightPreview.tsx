import { markName } from "./components";
// The PREVIEW the decision board and the fight-rules board share: a source
// (off / the live battle) and the loaded `EvalInput`. A host may also put a
// board of ITS OWN on it (`showBoard` — the board a move played ahead was
// decided on): that one sits OVER the source without replacing it. The units
// themselves are drawn by the host (the plan board's kit rail wears them as
// turn-meter rings and drags them onto chips).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, type BattleSnapshot, type BattleUnit, uiMsgFromError } from "./api";
import { useT } from "./i18n";
import { evalTeams, isDead } from "./states";
import { liveTrials } from "./battleRunner";
import { useRetainedState } from "./uiSession";
import { providers } from "./providers";
import { boardIsPvp } from "./pvpBoard";
import { sameChamp, type EvalInput, type FightContext, type TrialState } from "./plans";

export type PreviewSource = "off" | "live";

/** A board the HOST supplies, shown over the source: a future moment a
 *  play-ahead holds. `key` is the host's name for it (which row is on
 *  screen), `label` what the source row says is up. */
export type SuppliedBoard = {
  key: string;
  snapshot: BattleSnapshot;
  label: string;
  /** The trials as they stood on it; absent = unknown. */
  trials?: TrialState | null;
};

/** How often a "live" preview re-reads the running battle. The battle screen
 *  polls `battle_state` at the same cadence, so the cost is a known one. */
const LIVE_POLL_MS = 1000;

/** Every status family carried by a unit in the preview — what the effect
 *  chooser offers beside the catalogue. */
export function seenEffects(input: EvalInput | null): string[] {
  if (!input) return [];
  return [
    ...new Set(
      input.snapshot.teams.flatMap((t) =>
        t.units.flatMap((u) => u.effects.map((e) => e.kind ?? "")),
      ),
    ),
  ].filter(Boolean);
}

/** Whom a board is previewed FOR. `team`: whoever is ACTING (an enemy turn,
 *  or an unknown actor, falls back to the first living ally — the tree still
 *  previews, just for the next of ours). Otherwise the named champion, or
 *  any living ally when none is named. Undefined = nobody to preview. */
function previewUnit(
  snap: BattleSnapshot,
  team: boolean,
  champTypeId: number | null,
): BattleUnit | undefined {
  const { my } = evalTeams(snap);
  return team
    ? (my?.units.find((u) => u.id === snap.active_hero_id && !isDead(u)) ??
        my?.units.find((u) => !isDead(u)))
    : champTypeId == null
      ? my?.units.find((u) => !isDead(u))
      : my?.units.find((u) => sameChamp(u.type_id, champTypeId));
}

/**
 * Loads the preview input for a source. `team` = the team-plan board: the
 * input's `unit` is whoever is ACTING (any living ally when nobody allied
 * is), with estimates for them. `champTypeId` names one champion instead
 * (retired boards); null without `team` = any ally, no estimates (fight
 * rules never say "self").
 *
 * `initial` is deliberately explicit at every call site rather than
 * defaulted: "live" costs a whole `battle_state` walk of the running game
 * before the screen settles, so which board pays that on open is a decision,
 * never an inherited default.
 */
export function useFightPreview({
  champTypeId,
  champName,
  team = false,
  initial,
  teamId,
  retainKey,
}: {
  /** The team a supplied board is held for. */
  teamId: string;
  champTypeId: number | null;
  champName?: string;
  team?: boolean;
  initial: PreviewSource;
  /** Keeps the source and a supplied board across a remount — the Teams
   *  page left for the Battle page and back. */
  retainKey?: string;
}) {
  const t = useT();
  const [source, setSource] = useRetainedState<PreviewSource>(
    retainKey ? `${retainKey}:source` : null,
    () => initial,
  );
  // A session may still hold the retired "recording" source: it reads as off.
  const preview: PreviewSource = source === "live" ? "live" : "off";
  // A board of the host's own, over the source. Picking a source — the one
  // already picked too — takes it off again. Held WITH the team it was put
  // up for: the retained slot is one per page, and another team's board
  // under this team's plan reads as a broken tree. One slot, so the session
  // holds at most one board.
  const [held, setHeld] = useRetainedState<{ team: string; board: SuppliedBoard } | null>(
    retainKey ? `${retainKey}:board` : null,
    () => null,
  );
  const board = held?.team === teamId ? held.board : null;
  const setBoard = useCallback(
    (b: SuppliedBoard | null) => setHeld(b && { team: teamId, board: b }),
    [setHeld, teamId],
  );
  const setPreview = useCallback(
    (v: PreviewSource) => {
      setBoard(null);
      setSource(v);
    },
    [setBoard, setSource],
  );
  // The live board's trials — asked once per turn, not on every poll.
  const [trialsFor] = useState(liveTrials);
  const [loaded, setLoaded] = useState<{
    key: string;
    input: EvalInput | null;
    note: string | null;
    /** No battle runs: what the note says, as a flag a host can branch on. */
    noBattle?: boolean;
  } | null>(null);
  const previewKey = `${preview}:${champTypeId}:${team}`;
  // The live board the shown input was read off, as the poll compares it.
  const liveShownRef = useRef<{ key: string; board: string } | null>(null);
  const current = loaded?.key === previewKey ? loaded : null;
  // A supplied board needs no load: it is already here, and it is read the
  // way the play-ahead read it — no damage numbers (the shadow was busy
  // being the play-ahead), no fight before it.
  const boardInput = useMemo((): EvalInput | null => {
    if (!board) return null;
    const snap = board.snapshot;
    const { allies, enemies } = evalTeams(snap);
    const unit = previewUnit(snap, team, champTypeId);
    return unit
      ? {
          unit,
          allies,
          enemies,
          snapshot: snap,
          estimates: null,
          fight: { timeline: [snap], elapsedS: null, outcome: null, trials: board.trials ?? null },
        }
      : null;
  }, [board, team, champTypeId]);
  const input = board ? boardInput : (current?.input ?? null);
  const note = board ? null : (current?.note ?? null);
  const noBattle = !board && current?.noBattle === true;

  /** `still` guards every write: the effect below passes a flag that its
   *  cleanup clears, so a superseded load stays silent. A manual reload
   *  passes nothing and writes unless the live board is the one shown. */
  const reload = useCallback(
    async (still: () => boolean = () => true) => {
      if (preview === "off") return;
      const fail = (message: string, noBattle = false) => {
        liveShownRef.current = null;
        if (still()) setLoaded({ key: previewKey, input: null, note: message, noBattle });
      };
      try {
        let snap: BattleSnapshot | null = null;
        let ctx: FightContext | undefined;
        const live = await api.battleState();
        // A game standing still answers the poll with a fresh copy of the
        // board already shown: taking it redrew the whole plan tree once a
        // second, and a 30-skill-priority tree held up a play-ahead beside it to a
        // move or two a second. The same board is no new input.
        const seen = JSON.stringify(live);
        const shown = liveShownRef.current;
        if (shown?.key === previewKey && shown.board === seen) return;
        if (live.in_battle) snap = live;
        else fail(t("preview.noLiveBattle"), true);
        const trials = await trialsFor(snap ? String(snap.current_turn) : "", snap);
        if (snap) ctx = { timeline: [snap], elapsedS: null, outcome: null, trials };
        if (!snap) return;
        const { my, other, allies, enemies, aliveAllies } = evalTeams(snap);
        const unit = previewUnit(snap, team, champTypeId);
        if (!unit || !my || !other) {
          fail(
            champTypeId == null || team
              ? t("preview.nobodyAlive")
              : t("preview.championNotInBattle", {
                  champion: markName(champName ?? t("preview.theChampion")),
                }),
          );
          return;
        }
        let estimates = null;
        const estimated = providers.planReader.estimates(boardIsPvp(snap));
        if ((champTypeId != null || team) && estimated) {
          try {
            estimates = await api.damageEstimates(
              unit,
              enemies,
              aliveAllies.length,
              allies.length - aliveAllies.length,
              enemies.length,
            );
          } catch {
            // Estimates are optional — est-based conditions read as unknown.
          }
        }
        if (!still()) return;
        setLoaded({
          key: previewKey,
          input: { unit, allies, enemies, snapshot: snap, estimates, fight: ctx },
          note: null,
        });
        liveShownRef.current = { key: previewKey, board: seen };
      } catch (err) {
        fail(uiMsgFromError(t, err));
      }
    },
    [preview, previewKey, champTypeId, champName, team, t, trialsFor],
  );

  // Escape is the other way back from a supplied board. A menu or a dialog
  // that is open takes the key first (it stops there), so this only hears
  // an Escape nothing else wanted.
  useEffect(() => {
    if (!board) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) setBoard(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [board, setBoard]);

  useEffect(() => {
    // The source rests while a supplied board is up: nothing of it shows,
    // and a live source would walk the running game once a second for it.
    if (board) return;
    // A load is a chain of awaits, so a slower earlier one can finish AFTER a
    // newer one. Its `setLoaded` would then tag the OLD key and `current`
    // (which matches on key) would read null — the board blanking until the
    // source changed again. The last effect to run is the only one allowed to
    // write.
    let live = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async; every setLoaded runs after an await
    void reload(() => live);
    // "Live" means live: the running game moves on its own, and a preview
    // that only fetched when the source changed showed the battle as it stood the moment it was chosen — so the
    // acting champion went stale after every turn, ours or the game's. The
    // battle screen polls the same read at this cadence.
    const id =
      preview === "live"
        ? setInterval(() => {
            void reload(() => live);
          }, LIVE_POLL_MS)
        : null;
    return () => {
      live = false;
      if (id != null) clearInterval(id);
    };
  }, [reload, preview, board]);

  // One object until something in it moves: the plan tree is memoized on it.
  return useMemo(
    () => ({ preview, setPreview, board, showBoard: setBoard, input, note, noBattle, reload }),
    [preview, setPreview, board, setBoard, input, note, noBattle, reload],
  );
}

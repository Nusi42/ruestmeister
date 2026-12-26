// The ONE preview → confirm → apply dialog for every gear write (backlog G1):
// the optimizer's "Equip on champion", the presets' batch apply and the
// champions table's "Fill empty slots" all mount THIS instead of growing
// their own copy. Equipping writes to a real account, so the flow is
// preview → confirm → apply, never one click; the preview is the BRIDGE's own
// plan (it reads the live equip map), not a guess from the synced snapshot —
// gear moves in game between a sync and this dialog.
//
// Layout contract (the old dialogs grew past the
// window): three zones, and only the middle scrolls. The header (title +
// headline + alerts) and the footer (notes + verbs) stay put; the member list
// scrolls inside the body, which is at least `CONTROLS.dialog.browseH` tall
// and at most the window's height. A single target skips the list for the
// optimizer's big centered map.
//
// Batch semantics: ALL members are planned in one bridge call (per-member
// preview calls re-walked the whole account each time — minutes of
// "Checking…" on a real batch), then applied
// strictly TOP TO BOTTOM one champion at a time (the bridge's own
// one-piece-at-a-time contract). A
// mid-walk failure stops the batch — but the dialog stays up: the failed row
// says why, later rows read "not reached", and "Re-check & resume" re-plans
// the remaining members against the account as it now stands (the vault
// changed) for a fresh confirm. The USER can stop the walk the same way: the
// confirm verb becomes Stop while it writes (Cancel
// greys out during a write, so a long batch had no exit), which ends it
// between champions and lands in that same resumable state. A piece named by
// two members goes to the FIRST — the second would otherwise silently
// undress the first mid-walk.

import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import {
  api,
  EQUIP_SYNC_HOLD,
  equipStepFailed,
  storeAfterEquip,
  touchedPieceIds,
  uiMsgFromError,
  type EquipBatchPlan,
  type EquipOutcome,
  type EquipStep,
  type HeroRow,
} from "./api";
import {
  FLEX_FILL,
  GROWING_DIALOG,
  MaybeIconLabel,
  SectionTitle,
  SCROLL_PANE,
  StatusBand,
  TagButton,
  TruncatedText,
  markName,
  nameMarks,
} from "./components";
import { ChampIdentityRow, GearMiniMap, type SlotMark } from "./optimizer/gearDetail";
import {
  champIndex,
  ACCESSORY_SLOTS,
  type AccountData,
  type UiChampion,
  type UiPiece,
  champDisplayName,
  champFaces,
  pieceIndex,
  slotName,
  type Tags,
} from "./optimizer/model";
import { fetchArtifactIconNames } from "./icons";
import { useT, type TranslateFn } from "./i18n";
import { useApp } from "./state";
import { CONTROLS, NO_VALUE } from "./theme";
import { FaceStrip, FitFaceStrip } from "./rosterPicker";
import { ownSourceOf } from "./faceCard";
import type { TeamSavedOf } from "./champFacesContext";
import { RunFooter, RunNowPill, RunStrip, useRunFollow } from "./runStrip";

/** One champion's share of the plan. */
export type EquipTarget = {
  heroId: number;
  /** What should END UP on her — the ids handed to preview/executeEquip. */
  pieceIds: number[];
  /** Caller-known slot notes merged under the plan's own marks (a preset's
   *  lost pieces); the plan's mark wins a contested slot. */
  extraMarks?: Map<number, SlotMark>;
};

/** The "save to team" offer: which team the tick would write, and the write
 *  itself. A host that has no team — or one it may not change — passes none,
 *  and the tick is not offered at all.
 *
 *  `landed` is what the walk PUT ON, per member: never the pieces that were
 *  asked for. A stopped or partly refused walk hands over exactly the gear
 *  the champion now wears, so a snapshot cannot promise a piece the game
 *  refused to move, and a member the walk never reached is absent rather
 *  than present-and-empty. */
export type EquipSaveToTeam = {
  name: string;
  save: (landed: Map<number, number[]>) => void;
  /** Whether the team ALREADY records exactly this gear for these members —
   *  then the press is dimmed and reads "Saved", whether it was pressed here
   *  or the team was saved so before. */
  holds: (gear: ReadonlyMap<number, readonly number[]>) => boolean;
};

type MemberState =
  | { kind: "plan"; plan: EquipOutcome }
  | { kind: "error"; error: string }
  | { kind: "applied"; outcome: EquipOutcome };

type Phase = "planning" | "ready" | "applying" | "done";

/** A step that would move gear (plan-time refusals carry action "none"). */
const isMove = (s: EquipStep) => s.action !== "none" && !s.error;

/** Members per batch call. A batch clears each champion losing pieces once
 *  for all of them, so bigger is fewer game commands; Stop is read between
 *  calls, so smaller stops sooner. 25 once took 63 s, a Stop nobody could
 *  see work; 8 answers a Stop within seconds. */
const EQUIP_BATCH_SIZE = 8;

/** A step that FAILED mid-walk — its move was attempted (action set) and did
 *  not land. apply(), resume() and the row glyph must agree on this: resume
 *  keeps members WITHOUT one out of the re-plan. */
const stepFailed = equipStepFailed;

/** Members per bridge call: bounds the query URL, the game's main-thread
 *  hop per call, and gives the list back its progressive fill — 340
 *  champions in one request was one very long freeze. Each chunk carries the
 *  net vault growth the chunks before it leave behind (see `plan`), so the
 *  bridge's capacity census still judges the WHOLE batch. */
const PLAN_CHUNK = 50;

/** How many members a header alert names before folding into "+N more" — the
 *  header zone is FIXED (layout contract above), and a batch-wide failure
 *  would otherwise print one entry per member. The rows carry the details. */
const ALERT_NAMES = 5;
const capNames = (all: string[], t: TranslateFn) =>
  all.length <= ALERT_NAMES
    ? all.join(", ")
    : // name-mark-allow: the items are whole lines whose champion names are marked already
      t("equipPlan.andMore", {
        names: all.slice(0, ALERT_NAMES).join(", "),
        rest: all.length - ALERT_NAMES,
      });

/** What an offscreen CARD reserves while `contentVisibility` skips its
 *  paint. It must be the height the card really renders at — see
 *  `equipPlan.cardH`, which is measured for exactly that reason. */
const CARD_INTRINSIC = `auto ${CONTROLS.equipPlan.cardH}px`;

const EMPTY_IDS: number[] = [];

/** What she ends up WEARING: the plan's pieces, plus whatever she already
 *  wears in slots the plan doesn't touch. A slot the bridge refused (at plan
 *  time) or FAILED mid-walk keeps its CURRENT piece, which is what is really
 *  there.
 *
 *  The one door for "her finished loadout" — the card's map reads it, and so
 *  does "Save to team". The steps ALONE are not a loadout: a walk reports the
 *  moves it made, so a champion who already wore four of her six target
 *  pieces has four steps that moved nothing, and a snapshot taken off the
 *  moves would quietly drop the gear she kept. */
function resultingGear(steps: readonly EquipStep[], champ: UiChampion | undefined): number[] {
  const refusedSlots = new Set(steps.filter((s) => s.error).map((s) => s.slot));
  return [
    ...steps.filter((s) => !refusedSlots.has(s.slot)).map((s) => s.artifactId),
    ...Object.entries(champ?.equipped ?? {})
      .filter(
        ([slot, id]) =>
          id > 0 && !steps.some((s) => String(s.slot) === slot && !refusedSlots.has(s.slot)),
      )
      .map(([, id]) => id),
  ];
}

/** What one member's row shows — derived per render from her state. */
type MemberView = {
  heroId: number;
  name: string;
  /** The store champion, for the avatar and its hover summary (undefined:
   *  no longer on the roster — the slot stays reserved). */
  champ: UiChampion | undefined;
  state: MemberState | undefined;
  /** Sub-line under the name ("checking…", "3 pieces move", the error). */
  sub: string;
  /** Status glyph + its palette key — the row's state at a glance. */
  glyph: string;
  glyphColor: string;
  marks: Map<number, SlotMark>;
  /** The finished loadout: her plan's pieces plus what she keeps wearing. */
  resulting: number[];
};

/** Everything one member's row (or the single-target body) shows — derived
 *  from her own state alone, so the row component can memo on it. */
function deriveMemberView(
  // `target`, not `t`: this helper now takes the translate function, and the
  // old parameter name would shadow it.
  target: EquipTarget,
  state: MemberState | undefined,
  active: boolean,
  phase: Phase,
  effectiveIds: number[],
  champById: Map<number, UiChampion>,
  heroOf: (typeId: number) => HeroRow | undefined,
  /** A helper outside the React tree cannot call a hook, so it takes `t`. */
  t: TranslateFn,
): MemberView {
  const champ: UiChampion | undefined = champById.get(target.heroId);
  const name = (heroId: number) => champDisplayName(champById.get(heroId), heroOf, t);
  const shown =
    state?.kind === "applied" ? state.outcome : state?.kind === "plan" ? state.plan : null;
  const steps = shown?.steps ?? [];
  const moves = steps.filter((s) => s.action !== "none");
  const applied = state?.kind === "applied";

  // Marks: the caller's notes first, then the plan's own (which win a
  // contested slot). Before applying every move is pending; after, each
  // says whether it landed; a member the walk never reached keeps → so the
  // eye finds the stop, not a wall of ⋯.
  const marks = new Map<number, SlotMark>(target.extraMarks ?? []);
  const owner = (heroId: number) => (heroId > 0 ? name(heroId) : t("equipPlan.theVaultMid"));
  for (const s of steps) {
    if (s.slot <= 0) continue;
    // One WHOLE key per case — with the freed piece and without — rather
    // than a sentence with a clause appended. The slot NAME is the game's.
    if (applied && s.done) {
      marks.set(s.slot, {
        badge: "✓",
        tone: "good",
        tip: t(s.displaced > 0 ? "equipPlan.markEquippedFrees" : "equipPlan.markEquipped", {
          slot: slotName(s.slot),
          owner: owner(s.fromHero),
        }),
      });
    } else if (s.error) {
      marks.set(s.slot, {
        badge: "✕",
        tone: "bad",
        tip: t("equipPlan.markRefused", {
          slot: slotName(s.slot),
          reason: s.error ?? t("equipPlan.cantBeEquipped"),
        }),
      });
    } else if (s.action !== "none") {
      const walked = applied || active;
      marks.set(s.slot, {
        badge: walked ? "⋯" : "→",
        tone: walked ? "warn" : "info",
        pending: true,
        tip: walked
          ? t("equipPlan.markNotReached", { slot: slotName(s.slot) })
          : t(s.displaced > 0 ? "equipPlan.markTakesFrees" : "equipPlan.markTakes", {
              slot: slotName(s.slot),
              owner: owner(s.fromHero),
            }),
      });
    }
  }

  // The map reads as the finished loadout, not a floating handful of movers.
  const resulting = resultingGear(steps, champ);

  let sub: string;
  let glyph: string;
  let glyphColor: string;
  if (state == null) {
    sub = t("equipPlan.checkingRow");
    glyph = "⋯";
    glyphColor = "text.secondary";
  } else if (state.kind === "error") {
    // The reason is in the dialog's alert, once per distinct reason; the
    // band is too narrow to hold it.
    sub = t("equipPlan.rowCouldntCheck");
    glyph = "✕";
    glyphColor = "error.main";
  } else if (state.kind === "applied") {
    const landed = state.outcome.steps.filter((s) => s.done).length;
    const failed = state.outcome.steps.some(stepFailed);
    sub = t("equipPlan.rowMoved", { landed, total: moves.length });
    glyph = failed ? "✕" : "✓";
    glyphColor = failed ? "error.main" : "success.main";
  } else if (!state.plan.steps.some(isMove)) {
    // Nothing moves — but "already equipped" must not paper over a plan the
    // bridge REFUSED: a member whose every piece was turned down wears none
    // of it.
    const refusedN = state.plan.steps.filter((s) => s.error).length;
    if (refusedN > 0) {
      sub = t("equipPlan.rowRefused", { count: refusedN });
      glyph = "✕";
      glyphColor = "warning.main";
    } else {
      sub = t(
        effectiveIds.length === 0 ? "equipPlan.rowNothingToEquip" : "equipPlan.rowAlreadyEquipped",
      );
      glyph = NO_VALUE;
      glyphColor = "text.secondary";
    }
  } else if (active) {
    sub = t("equipPlan.rowEquipping");
    glyph = "⋯";
    glyphColor = "warning.main";
  } else {
    const n = state.plan.steps.filter(isMove).length;
    sub = t("equipPlan.rowMoves", { count: n });
    glyph = phase === "applying" || phase === "done" ? "·" : "→";
    glyphColor = phase === "applying" || phase === "done" ? "text.secondary" : "info.main";
  }

  return {
    heroId: target.heroId,
    name: name(target.heroId),
    champ,
    state,
    sub,
    glyph,
    glyphColor,
    marks,
    resulting,
  };
}

/** One batch member's CARD, memoized: an apply-walk update replaces ONE
 *  member's state object, so only her card re-derives — deriving all N per
 *  update made the dialog O(n²) over the batch, jank exactly while the
 *  account was being written.
 *
 *  The card is the champion's IDENTITY half (`ChampIdentityRow`, shared with
 *  the roster's champion card) beside her gear map, with a status band under
 *  it — the same shape the gear screen's cards wear, so the two long in-game
 *  walks read alike. */
const MemberCard = memo(function MemberCard({
  target,
  state,
  active,
  phase,
  effectiveIds,
  champById,
  heroOf,
  data,
  pieceById,
}: {
  target: EquipTarget;
  state: MemberState | undefined;
  active: boolean;
  phase: Phase;
  effectiveIds: number[];
  champById: Map<number, UiChampion>;
  heroOf: (typeId: number) => HeroRow | undefined;
  data: AccountData;
  pieceById: Map<number, UiPiece>;
}) {
  const t = useT();
  const v = deriveMemberView(target, state, active, phase, effectiveIds, champById, heroOf, t);
  return (
    <Stack
      data-hero={target.heroId}
      spacing={CONTROLS.gap.wrap}
      sx={{
        // Offscreen cards skip layout and paint — a wide selection mounts
        // hundreds of 3×3 maps, and painting them all froze the dialog. The
        // reserved intrinsic height keeps the scrollbar honest.
        contentVisibility: "auto",
        containIntrinsicSize: CARD_INTRINSIC,
      }}
    >
      <Stack
        direction="row"
        spacing={CONTROLS.gap.toolbar}
        sx={{
          alignItems: "center",
          p: CONTROLS.gap.wrap,
          border: CONTROLS.hairline,
          // The member being written wears the app's "this, now" colour, the
          // same mark the queue's running row carries.
          borderColor: active ? "primary.main" : "divider",
          borderRadius: CONTROLS.badgeRadius,
          ...(active && { bgcolor: "action.selected" }),
        }}
      >
        {/* A member no longer on the roster keeps the box, so a card with a
            missing champion is still card-shaped. */}
        <Box sx={{ flex: 1, minWidth: 0 }}>
          {v.champ ? (
            <ChampIdentityRow champ={v.champ} data={data} heroOf={heroOf} identity="icons" />
          ) : (
            <TruncatedText variant="label" text={v.name} />
          )}
        </Box>
        <GearMiniMap pieceById={pieceById} pieceIds={v.resulting} marks={v.marks} />
      </Stack>
      {/* The status band: what happened to THIS member, in one line. */}
      <StatusBand
        height={CONTROLS.equipPlan.bandH}
        color={v.glyphColor}
        border={v.glyphColor === "text.secondary" ? "divider" : v.glyphColor}
        label={`${v.glyph} ${v.sub}`}
      >
        {v.glyph} {v.sub}
      </StatusBand>
    </Stack>
  );
});

export function EquipPlanDialog({
  data,
  heroOf,
  title,
  targets,
  alerts,
  controls,
  onClose,
  saveToTeam,
  onSaveTags,
  savedOf,
}: {
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
  title: string;
  targets: EquipTarget[];
  /** Caller-specific warnings rendered with the dialog's own (a preset's
   *  gone pieces, the optimizer's theorycraft note). */
  alerts?: ReactNode;
  /** Caller-owned controls in the fixed header (the spare-gear fill's family
   *  toggles). Receives whether the dialog is mid-WRITE — controls that
   *  change the plan must disable then; the caller remounts the dialog (new
   *  `key`) to re-plan. */
  controls?: (locked: boolean) => ReactNode;
  /** Told whether the walk RAN — true once every move was attempted (a
   *  stop part-way still counts: pieces did move), false on a cancel before
   *  Equip. The Optimizer holds the equipped build for the champion on a
   *  true. */
  onClose: (applied: boolean) => void;
  /** Offers "Save to team" beside the verbs (see `EquipSaveToTeam`). */
  saveToTeam?: EquipSaveToTeam;
  /** Offers the "Tag" menu beside the verbs, over every member and every
   *  piece the plan names. A host that cannot save tags passes none. */
  onSaveTags?: (tags: Tags) => void;
  /** The saved gear of the team the run equips, per member, where the host
   *  knows one (Known team rule): the faces' cards show Saved | Now. Absent
   *  = each champion as she stands now. */
  savedOf?: TeamSavedOf;
}) {
  const t = useT();
  const { holdLiveSync } = useApp();
  // Targets are FIXED for the dialog's lifetime (hosts mount it per press),
  // so the dedupe runs once: a piece belongs to the first member that lists
  // it, and later claims are dropped with a mark instead of stolen mid-walk.
  const [{ effective, dupes }] = useState(() => {
    const claimedBy = new Map<number, number>();
    const effective = new Map<number, number[]>();
    const dupes: { heroId: number; pieceId: number; byHeroId: number }[] = [];
    for (const target of targets) {
      const keep: number[] = [];
      for (const id of target.pieceIds) {
        const by = claimedBy.get(id);
        if (by == null) {
          claimedBy.set(id, target.heroId);
          keep.push(id);
        } else if (by !== target.heroId) {
          dupes.push({ heroId: target.heroId, pieceId: id, byHeroId: by });
        }
      }
      effective.set(target.heroId, keep);
    }
    return { effective, dupes };
  });

  const [pieceById] = useState(() => pieceIndex(data.pieces));
  const [champById] = useState(() => champIndex(data.champions));
  const champName = (heroId: number) => champDisplayName(champById.get(heroId), heroOf, t);

  const [states, setStates] = useState<Map<number, MemberState>>(() => new Map());
  const [phase, setPhase] = useState<Phase>("planning");
  /** The member the batch stopped at, and WHY when the walk did not choose
   *  it: a refusal or a failed call names itself, since nothing else on
   *  screen carries the game's reason. A stop the USER pressed has no detail
   *  and no alert — they know why it stopped, and the resume verb below is
   *  the only thing left to say. */
  const [stopped, setStopped] = useState<{ heroId: number; detail: string | null } | null>(null);
  /** The members `apply` is writing right now (one batch call) — the rows
   *  that show ⋯; the first is scrolled into view. */
  const [activeIds, setActiveIds] = useState<readonly number[]>([]);
  // Invalidates an in-flight planning walk when the dialog unmounts.
  const runRef = useRef(0);
  // Stop, read by the loop rather than closed over: a press mid-walk must be
  // seen by the iteration already in flight, where state would be stale.
  const stopRef = useRef(false);
  /** Stop pressed, the champion in flight not yet answered — the verb says
   *  so, since her pieces keep landing until the bridge comes back. */
  const [stopping, setStopping] = useState(false);
  /** The team has been told what landed. Recording it is a SECOND act, asked
   *  for after the walk rather than promised before it:
   *  the user can see what actually moved — a stop or a refusal
   *  included — before deciding that is the team's gear now. */
  const [saved, setSaved] = useState(false);

  /** Plans `ids` (read-only) in ONE batch call — on top of `base`, which
   *  resume seeds with the members that already landed. Callers set phase
   *  "planning" themselves (the mount starts there); this only advances it
   *  to "ready". */
  async function plan(ids: number[], base: Map<number, MemberState>) {
    const run = ++runRef.current;
    // Yield once so every state update below lands asynchronously — a batch
    // with nothing to preview would otherwise set state in the same tick the
    // mount effect runs in.
    await Promise.resolve();
    const out = new Map(base);
    // Members with nothing left (all pieces claimed above, or the caller
    // found none) need no bridge round trip — the bridge would refuse an
    // empty list as an error.
    const wanting = ids.filter((heroId) => (effective.get(heroId) ?? []).length > 0);
    const wantingSet = new Set(wanting);
    for (const heroId of ids)
      if (!wantingSet.has(heroId))
        // No steps means nothing to apply, so there is no route to name.
        out.set(heroId, { kind: "plan", plan: { planned: true, route: "", steps: [] } });
    // The bridge's vault-ceiling census only sees ONE call, so each chunk
    // hands it the net occupancy the chunks before it would leave behind
    // (per pool — mirrors the census's own arithmetic: a displaced piece
    // stays vault-side (+1), an activate consumes a vault piece (-1) unless
    // it was stolen off another champion). Without this, chunk N+1 is judged
    // against the pre-batch vault and a >50-member batch can preview clean
    // yet run the vault dry mid-apply.
    let gearBias = 0;
    let accBias = 0;
    for (let at = 0; at < wanting.length; at += PLAN_CHUNK) {
      const slice = wanting.slice(at, at + PLAN_CHUNK);
      try {
        const rows = await api.previewEquipBatch(
          slice.map((heroId) => ({ heroId, ids: effective.get(heroId) ?? [] })),
          gearBias,
          accBias,
        );
        for (const r of rows) {
          out.set(
            r.heroId,
            r.outcome
              ? { kind: "plan", plan: r.outcome }
              : {
                  kind: "error",
                  error:
                    r.error != null ? uiMsgFromError(t, r.error) : t("equipPlan.noPlanCameBack"),
                },
          );
          for (const s of r.outcome?.steps ?? []) {
            if (!isMove(s)) continue;
            const delta = (s.displaced > 0 ? 1 : 0) - (s.fromHero > 0 ? 0 : 1);
            if (ACCESSORY_SLOTS.has(s.slot)) accBias += delta;
            else gearBias += delta;
          }
        }
        // A member the answer somehow skipped must not hang on "checking…".
        for (const heroId of slice)
          if (!out.has(heroId))
            out.set(heroId, { kind: "error", error: t("equipPlan.noPlanCameBack") });
      } catch (e) {
        // A whole-chunk refusal (offline, vault unreadable, vault too full)
        // lands on each of its members — the alert aggregates it.
        for (const heroId of slice)
          if (!out.has(heroId)) out.set(heroId, { kind: "error", error: uiMsgFromError(t, e) });
      }
      if (runRef.current !== run) return;
      setStates(new Map(out));
    }
    if (runRef.current !== run) return;
    setStates(out);
    setPhase("ready");
  }

  useEffect(() => {
    void plan(
      targets.map((target) => target.heroId),
      new Map(),
    );
    return () => {
      runRef.current += 1;
    };
    // targets are fixed for the dialog's lifetime (mounted per press).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // One round-trip for all the art the maps will show — the moving pieces AND
  // the untouched worn ones, since the resulting loadout renders both. Fired
  // AFTER planning: this bridge hop and the plan share the game's one
  // main-thread pump, and thousands of piece names queued ahead of the plan
  // made "Checking…" wait on wallpaper.
  const iconsRef = useRef(false);
  useEffect(() => {
    if (phase === "planning" || iconsRef.current) return;
    iconsRef.current = true;
    void fetchArtifactIconNames([
      ...[...effective.values()].flat(),
      ...targets.flatMap((target) => Object.values(champById.get(target.heroId)?.equipped ?? {})),
    ]);
    // targets/effective/champById are fixed for the dialog's lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  /**
   * Walks the batch, one champion at a time.
   *
   * Stop is checked BETWEEN champions: one `executeEquip` moves a whole
   * loadout inside the game and cannot be recalled, so a champion in flight
   * finishes. What it stops is everyone after her — and it lands in the same
   * `stopped` state a mid-walk failure does, so "Re-check & resume" picks the
   * batch back up against the account as it then stands.
   */
  async function apply() {
    setPhase("applying");
    stopRef.current = false;
    setStopping(false);
    // THE POLL IS PARKED FOR THE WHOLE WALK. Every
    // champion's equip moves the vault's change counter, and the 3 s tick
    // answers each one with a full ~4 s vault read on the game's main thread —
    // so a batch of ten paid several of them, between the very equips they
    // were slowing down. Held here rather than per champion so the ticks
    // BETWEEN members are parked too; the release below syncs once.
    holdLiveSync(EQUIP_SYNC_HOLD, true);
    // A save made against the PLAN is spent the moment the walk starts: what
    // lands may differ from what was proposed, so the press comes back and
    // the team can take the outcome instead.
    setSaved(false);
    const next = new Map(states);
    /** What every champion's equip did, for ONE store refresh at the end.
     *
     *  Not one per champion: each reads `/champions`, rewrites the whole
     *  vault JSON and reloads every screen — ~4 s against a ~0.6 s equip,
     *  and fired beside the next champion's equip it competed with it for
     *  the game's main thread. Not inside the walk
     *  either: Cancel is shut for the whole walk (`locked` below) and the
     *  refresh may wait out `BULK_READ_TIMEOUT` (60 s) on a stuttering game
     *  ("sometimes the equip dialog isn't
     *  closable"). The `finally` runs it after the phase is "done", and a
     *  batch that stopped halfway still refreshes what it moved. */
    const outcomes: EquipOutcome[] = [];
    /** Whether the walk put anything on — read in the `finally`, where the
     *  vault is marked once the refresh has settled. */
    let walked = false;
    try {
      const todo = targets.filter((target) => {
        const s = next.get(target.heroId);
        return s?.kind === "plan" && s.plan.steps.some(isMove);
      });
      for (let i = 0; i < todo.length; i += EQUIP_BATCH_SIZE) {
        const chunk = todo.slice(i, i + EQUIP_BATCH_SIZE);
        const first = chunk[0]!.heroId;
        if (stopRef.current) {
          setStopped({ heroId: first, detail: null });
          break;
        }
        setActiveIds(chunk.map((c) => c.heroId));
        let rows: EquipBatchPlan[];
        try {
          rows = await api.executeEquipBatch(
            data.accountId,
            chunk.map((c) => ({ heroId: c.heroId, ids: effective.get(c.heroId) ?? [] })),
          );
        } catch (e) {
          setStopped({
            heroId: first,
            detail: t("equipPlan.stoppedAt", {
              champion: markName(champName(first)),
              error: uiMsgFromError(t, e),
            }),
          });
          break;
        }
        /** The first member of the chunk that did not land whole. */
        let stop: { heroId: number; detail: string } | null = null;
        for (const { heroId } of chunk) {
          const row = rows.find((r) => r.heroId === heroId);
          if (!row?.outcome) {
            stop ??= {
              heroId,
              detail: t("equipPlan.stoppedAt", {
                champion: markName(champName(heroId)),
                error: uiMsgFromError(t, row?.error ?? ""),
              }),
            };
            continue;
          }
          next.set(heroId, { kind: "applied", outcome: row.outcome });
          outcomes.push(row.outcome);
          const failure = row.outcome.steps.find(stepFailed);
          // One WHOLE key per case: the game names the slot when it has one,
          // and the generic word is ours.
          if (failure)
            stop ??= {
              heroId,
              detail: t("equipPlan.stoppedAtSlot", {
                champion: markName(champName(heroId)),
                slot: failure.slot > 0 ? slotName(failure.slot) : t("equipPlan.gearMid"),
                error: failure.error ?? "",
              }),
            };
        }
        setStates(new Map(next));
        if (stop) {
          setStopped(stop);
          break;
        }
      }
      setActiveIds([]);
      setStopping(false);
      setPhase("done");
      // THE VAULT HAS MOVED. Gear changed in the game,
      // and the store will not know until the next sync — so everything keyed
      // on the vault's content tag went on describing an account that had
      // changed underneath it, the Results tab's stale banner included. Marked
      // whenever the walk ATTEMPTED a move: a run stopped part-way still moved
      // pieces, and a partial change is exactly the kind that must not pass for
      // no change.
      walked = [...next.values()].some((s) => s.kind === "applied");
    } finally {
      // The store catches up BEFORE the hold lifts: releasing it syncs, and a
      // refresh still in flight then would be racing the very read it exists
      // to spare. This wait is off the walk — the phase is already "done", so
      // the dialog is closable and the user is not held by it. The same
      // mark-then-refresh as every other equip path (`storeAfterEquip`):
      // marked whenever the walk ATTEMPTED a move or a move was confirmed (a
      // walk that threw before `walked` was set may still have moved pieces).
      if (walked || touchedPieceIds(outcomes).length > 0)
        await storeAfterEquip(data.accountId, outcomes);
      // The poll comes back, and releasing the LAST hold syncs once — against
      // counters the refresh has brought forward, so that sync finds
      // nothing to read.
      //
      // In a `finally` because the hold is the app's OWN sync: a walk that
      // throws somewhere this function does not catch would otherwise park
      // the poll for the rest of the session, and nothing on screen would say
      // why the app had stopped noticing the game.
      holdLiveSync(EQUIP_SYNC_HOLD, false);
    }
  }

  /** What the team should REMEMBER, per member — its new saved gear.
   *
   *  Two sources, and which one answers depends on how far the dialog has
   *  got (the press is offered from the confirm phase,
   *  so it has to mean something before anything has moved):
   *
   *   - a member the walk has APPLIED is read off her outcome through
   *     `resultingGear` — her WHOLE loadout, the same thing her card's map
   *     draws: the pieces that landed plus the ones she already wore in the
   *     slots the walk left alone. A refused or failed slot keeps the piece
   *     really in it. Reading the moves alone would have saved a snapshot
   *     with only the pieces that happened to move in it;
   *   - anyone else is read off `effective`, the loadout the dialog is
   *     proposing. That is the honest answer to "save what would be
   *     equipped": it is what the Equip beside it would put on.
   *
   *  A member with no pieces either way is skipped rather than saved empty,
   *  so her existing snapshot is left exactly as it was. */
  // Memoized: a big batch re-renders on every walk tick, and the map is
  // rebuilt only when a member's state moves.
  const gearToSave = useMemo(() => {
    const out = new Map<number, number[]>();
    for (const target of targets) {
      const s = states.get(target.heroId);
      const ids =
        s?.kind === "applied"
          ? resultingGear(s.outcome.steps, champById.get(target.heroId))
          : (effective.get(target.heroId) ?? []);
      if (ids.length > 0) out.set(target.heroId, ids);
    }
    return out;
  }, [targets, states, effective, champById]);

  /** After a stop: keep the members that landed clean, re-plan everyone else
   *  against the account as it NOW stands, and ask for a fresh confirm. */
  function resume() {
    setStopped(null);
    // Re-arm "Save to team", like `apply` does: what the resumed walk lands
    // is not what the save recorded before the stop.
    setSaved(false);
    const keep = new Map<number, MemberState>();
    const replan: number[] = [];
    for (const target of targets) {
      const s = states.get(target.heroId);
      const cleanlyApplied = s?.kind === "applied" && !s.outcome.steps.some(stepFailed);
      if (cleanlyApplied) keep.set(target.heroId, s);
      else replan.push(target.heroId);
    }
    setStates(keep);
    setPhase("planning");
    void plan(replan, keep);
  }

  // Aggregates for the headline and the alerts, in ONE memoized pass — they
  // rerun per member during the apply walk, and six separate sweeps over
  // every member's steps multiplied that cost. An applied member's plan is
  // replaced by its outcome, so the intended total counts BOTH shapes — the
  // denominator must not shrink as members land.
  const {
    totalMoves,
    doneMoves,
    movers,
    appliedCount,
    failedIds,
    refused,
    planErrors,
    errorGroups,
  } = useMemo(() => {
    let totalMoves = 0;
    let doneMoves = 0;
    let movers = 0;
    let appliedCount = 0;
    /** Members whose walk left a slot failed, in walk order. */
    const failedIds: number[] = [];
    const refused: { heroId: number; step: EquipStep }[] = [];
    const planErrors: [number, { kind: "error"; error: string }][] = [];
    for (const [heroId, s] of states) {
      if (s.kind === "error") {
        planErrors.push([heroId, s]);
        continue;
      }
      if (s.kind === "applied") {
        appliedCount += 1;
        if (s.outcome.steps.some(stepFailed)) failedIds.push(heroId);
        let moves = 0;
        for (const x of s.outcome.steps) {
          if (x.action !== "none") moves += 1;
          if (x.done) doneMoves += 1;
        }
        totalMoves += moves;
        if (moves > 0) movers += 1;
        continue;
      }
      let moves = 0;
      for (const x of s.plan.steps) {
        if (x.error) refused.push({ heroId, step: x });
        if (!isMove(x)) continue;
        moves += 1;
      }
      totalMoves += moves;
      if (moves > 0) movers += 1;
    }
    // Same reason, one line: a full vault fails every member alike.
    const errorGroups = new Map<string, number>();
    for (const [, s] of planErrors) errorGroups.set(s.error, (errorGroups.get(s.error) ?? 0) + 1);
    return {
      totalMoves,
      doneMoves,
      movers,
      appliedCount,
      failedIds,
      refused,
      planErrors,
      errorGroups,
    };
  }, [states]);

  const multi = targets.length > 1;
  const busy = phase === "planning" || phase === "applying";
  // Closing is only forbidden while the account is actually being WRITTEN —
  // the dialog IS the walk, and unmounting it would leave the loop writing
  // with nothing on screen saying so. A walk is left through Stop instead,
  // which ends it between champions. Planning is read-only — cancelling it
  // must always work (a long batch check held the
  // user hostage).
  const locked = phase === "applying";

  // During apply the card being written follows into view — until the USER
  // scrolls (a champion landing every second or two kept tugging the pane
  // back off whatever was being read). From then on
  // the strip's Show and the Now pill bring it back and follow again, so the
  // run never drops out of sight. The signal is the
  // gesture — a wheel, a drag of the bar, a page key — not the resulting
  // scroll event, which our own `scrollIntoView` fires too.
  const listRef = useRef<HTMLDivElement | null>(null);
  const follow = useRunFollow(
    listRef,
    "data-hero",
    activeIds.length > 0 ? String(activeIds[0]) : null,
  );
  /** Who is being written now — the call in flight's faces: as many as the
   *  run strip's width holds there, a few in the floating pill. */
  const activeFaces = activeIds.length > 0 ? champFaces(activeIds, champById, heroOf) : null;
  const faceSource = ownSourceOf(savedOf);
  const nowFaces = activeFaces && (
    <FaceStrip champs={activeFaces} count={CONTROLS.run.nowFaces} sourceOf={faceSource} />
  );
  const stripFaces = activeFaces && (
    <FitFaceStrip champs={activeFaces} whole sourceOf={faceSource} />
  );
  const finished = phase === "done";
  /** The TEAM already records the gear this dialog would save. */
  const alreadySaved = useMemo(
    () => saveToTeam?.holds(gearToSave) ?? false,
    [saveToTeam, gearToSave],
  );

  const headline =
    phase === "planning"
      ? t("equipPlan.checkingHeadline")
      : phase === "applying"
        ? t("equipPlan.equipping", { done: doneMoves, total: totalMoves })
        : phase === "done"
          ? t("equipPlan.moved", { done: doneMoves, total: totalMoves })
          : multi
            ? t("equipPlan.wouldMoveAcross", { pieces: totalMoves, champions: movers })
            : t("equipPlan.wouldMove", { pieces: totalMoves });

  return (
    // pick-surface-allow: the layout contract below (a header, a scrolling
    // middle, three reserved verb slots) is not AppDialog's one-commit footer.
    <Dialog
      open
      onClose={locked ? undefined : () => onClose(phase === "done")}
      // SIZED TO WHAT IT HOLDS. A batch needs two
      // `cardMinW` columns side by side, which `sm` cannot give: one champion
      // in an `md` plate left a card marooned in a half-empty pane. So the
      // plate follows the target count — one card wide, or two.
      maxWidth={multi ? "md" : "sm"}
      fullWidth
      slotProps={GROWING_DIALOG}
    >
      {/* THE LAYOUT CONTRACT (every state change
          reflowed the dialog). The body fills the plate — at least
          `dialog.browseH`, at most the window — split into three zones, and
          only the middle one may change:

            header  title · headline (reserved) · the caller's controls
            middle  every alert, then the member cards — SCROLLS
            footer  the verbs, in three reserved slots

          So an alert arriving, a headline growing a line or a verb changing
          its label moves nothing that is already on screen.

          ONE BODY for one champion and for a batch:
          a single target is the same grid with one card in it, not its own
          centred map. Two bodies meant two of everything — two heights, two
          renderers, and a single-champion dialog that had drifted into looking
          like a different feature. The dialog is `sm` rather than `xs` because
          the footer's three reserved slots (3 × `verbW`) do not fit an `xs`
          plate: Equip hung off the right edge and the whole dialog scrolled
          sideways. */}
      <Box
        sx={{
          p: CONTROLS.gap.section,
          ...FLEX_FILL,
          display: "flex",
          flexDirection: "column",
        }}
      >
        <Box sx={{ flex: "none" }}>
          <SectionTitle>{title}</SectionTitle>
          {/* Two lines reserved: "2 pieces would move across 2 champions —
              nothing has changed yet" wraps where "Equipping…" does not. */}
          <Box sx={{ minHeight: CONTROLS.equipPlan.headlineH }}>
            <Typography variant="note">{headline}</Typography>
          </Box>
          {/* THE RUN STRIP: how far, who is being
              written NOW and a Show back to them — under the title, so it is
              readable wherever the list is scrolled. A batch only: one card
              has nowhere to scroll. Present from the first paint, so nothing
              moves when the walk starts. */}
          {multi && (
            <RunStrip
              done={appliedCount}
              total={movers}
              now={stripFaces}
              onShow={() => follow.show()}
              tone={failedIds.length > 0 ? "warning" : finished && !stopped ? "success" : "info"}
              tally={
                <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
                  <Typography variant="hint" color="success">
                    {t("run.landed", { count: appliedCount - failedIds.length })}
                  </Typography>
                  <Typography
                    variant="hint"
                    color={failedIds.length > 0 ? "error.main" : undefined}
                  >
                    {t("run.failed", { count: failedIds.length })}
                  </Typography>
                  {finished && failedIds.length > 0 && (
                    <Button onClick={() => follow.show(String(failedIds[0]))}>
                      {t("run.show")}
                    </Button>
                  )}
                </Stack>
              }
            />
          )}
          {controls?.(locked)}
        </Box>

        {/* The middle. Every alert lives HERE, not in the header: they arrive
            when planning ends, and in the header that pushed the whole body
            down. At the top of the scroller they are still the first thing
            read. */}
        <Box
          sx={{
            position: "relative",
            flex: 1,
            minHeight: 0,
            display: "flex",
            flexDirection: "column",
            mt: CONTROLS.gap.toolbar,
          }}
        >
          <RunNowPill dir={follow.offscreen} now={nowFaces} onShow={() => follow.show()} />
          <Box
            ref={listRef}
            data-zone="middle"
            onWheel={follow.release}
            onPointerDown={follow.release}
            onKeyDown={follow.release}
            onTouchStart={follow.release}
            sx={SCROLL_PANE}
          >
            <Stack spacing={CONTROLS.gap.toolbar}>
              {phase !== "planning" && planErrors.length > 0 && (
                <Alert severity="error">
                  {multi
                    ? [...errorGroups].map(([error, count]) => (
                        <Box key={error}>{t("equipPlan.couldntCheck", { count, error })}</Box>
                      ))
                    : planErrors[0][1].error}
                </Alert>
              )}
              {phase !== "planning" && refused.length > 0 && (
                <Alert severity="warning">
                  {nameMarks(
                    t("equipPlan.refused", {
                      count: refused.length,
                      names: capNames(
                        refused.map(({ heroId, step }) => {
                          const slot =
                            step.slot > 0 ? slotName(step.slot) : t("equipPlan.pieceMid");
                          return t(multi ? "equipPlan.whoseSlotError" : "equipPlan.slotError", {
                            champion: markName(champName(heroId)),
                            slot,
                            error: step.error ?? "",
                          });
                        }),
                        t,
                      ),
                    }),
                  )}
                </Alert>
              )}
              {dupes.length > 0 && (
                <Alert severity="info">{t("equipPlan.dupes", { count: dupes.length })}</Alert>
              )}
              {/* Only for a batch that HAD members: an empty target list is the
                caller's own story (its alert says why). */}
              {phase === "ready" &&
                targets.length > 0 &&
                totalMoves === 0 &&
                planErrors.length === 0 &&
                refused.length === 0 && (
                  <Alert severity="success">
                    {t(multi ? "equipPlan.nothingMovesMulti" : "equipPlan.nothingMovesSingle")}
                  </Alert>
                )}
              {alerts}

              {/* A GRID, not a list: the cards share
                the dialog's width evenly, so a wide dialog shows two or
                three members per line instead of one. ONE champion is simply
                one card in it — the same renderer, so the two can never drift
                apart again. */}
              <Box
                sx={{
                  display: "grid",
                  gridTemplateColumns: `repeat(auto-fill, minmax(${CONTROLS.equipPlan.cardMinW}px, 1fr))`,
                  gap: CONTROLS.gap.toolbar,
                }}
              >
                {targets.map((target) => (
                  <MemberCard
                    key={target.heroId}
                    target={target}
                    state={states.get(target.heroId)}
                    active={activeIds.includes(target.heroId)}
                    phase={phase}
                    effectiveIds={effective.get(target.heroId) ?? EMPTY_IDS}
                    champById={champById}
                    heroOf={heroOf}
                    data={data}
                    pieceById={pieceById}
                  />
                ))}
              </Box>
            </Stack>
          </Box>
        </Box>

        {/* THE FOOTER: tools on the RESULT at the left
            edge, the way out and the phase's action at the right. A slot the
            phase leaves empty closes up — a finished walk used to leave Tag
            floating mid-footer beside a hole where Cancel had been. Every
            verb still reserves `verbW`, so a label change slides nothing. */}
        <Box sx={{ mt: CONTROLS.gap.toolbar }}>
          <RunFooter
            // Why the walk stopped: the one thing a press adds, on the
            // footer's reserved line so the dialog never grows under it.
            notice={stopped?.detail}
            tone="warning"
            tools={
              <>
                {/* TAG — the Pieces card's own menu, so a build tagged before
                    it is equipped needs no trip back.
                    It tags what the plan PROPOSES: tags are ours, not the
                    game's, so they do not wait for the walk. */}
                {onSaveTags != null && (
                  <TagButton
                    tags={data.tags}
                    champIds={targets.map((x) => x.heroId)}
                    pieceIds={[...effective.values()].flat()}
                    gearNone={t("build.tagGearNoneBuild")}
                    disabled={locked}
                    onSaveTags={onSaveTags}
                  />
                )}
                {/* SAVE TO TEAM — visible from the confirm phase on: "record
                    this as the team's gear" is a fair thing to ask before the
                    walk as well as after. What it saves follows the phase
                    (`gearToSave`) — the proposed loadout up front, what landed
                    once the walk has been through. Dimmed while the walk
                    WRITES, and once the team holds exactly this gear — pressed
                    here or saved so before. */}
                {saveToTeam != null && (
                  <MaybeIconLabel
                    // name-mark-allow: the team's members are the dialog's own rows, in sight
                    label={t(
                      saved || alreadySaved
                        ? "equipPlan.savedToTeamTip"
                        : "equipPlan.alsoSaveToTeamTip",
                      { name: markName(saveToTeam.name) },
                    )}
                  >
                    <Button
                      disabled={saved || alreadySaved || locked || phase === "planning"}
                      onClick={() => {
                        if (gearToSave.size > 0) saveToTeam.save(gearToSave);
                        setSaved(true);
                      }}
                      sx={{ minWidth: CONTROLS.equipPlan.verbW }}
                    >
                      {t(
                        saved || alreadySaved
                          ? "equipPlan.savedToTeam"
                          : "equipPlan.alsoSaveToTeam",
                      )}
                    </Button>
                  </MaybeIconLabel>
                )}
              </>
            }
          >
            {/* The way out — Cancel while there is something to confirm or
                write, Close beside "Check and resume" once a stopped walk
                waits. A walk that finished whole has only Close, in the
                action's own place at the right edge. */}
            {(!finished || stopped != null) && (
              <Button
                onClick={() => onClose(finished)}
                disabled={locked}
                sx={{ minWidth: CONTROLS.equipPlan.verbW }}
              >
                {t(finished ? "common.close" : "common.cancel")}
              </Button>
            )}
            {/* ONE button in one place through the walk's whole life (the
                upgrade run's shape): Equip becomes Stop while a BATCH writes,
                so a long walk is never a ride the user cannot get off. A
                single target has nothing to spare and keeps "Equipping…". */}
            {phase === "applying" && multi ? (
              <Button
                variant="destructive"
                onClick={() => {
                  stopRef.current = true;
                  setStopping(true);
                }}
                disabled={stopping}
                sx={{ minWidth: CONTROLS.equipPlan.verbW }}
              >
                {t(stopping ? "equipPlan.stopping" : "equipPlan.stop")}
              </Button>
            ) : finished ? (
              stopped ? (
                <Button
                  variant="primary"
                  onClick={resume}
                  sx={{ minWidth: CONTROLS.equipPlan.verbW }}
                >
                  {t("equipPlan.recheckResume")}
                </Button>
              ) : (
                // Nothing is left to confirm: the way out, outlined like
                // every Close.
                <Button onClick={() => onClose(true)} sx={{ minWidth: CONTROLS.equipPlan.verbW }}>
                  {t("common.close")}
                </Button>
              )
            ) : (
              <Button
                variant="primary"
                onClick={() => void apply()}
                disabled={busy || totalMoves === 0}
                sx={{ minWidth: CONTROLS.equipPlan.verbW }}
              >
                {t(
                  phase === "planning"
                    ? "equipPlan.checking"
                    : phase === "applying"
                      ? "equipPlan.equippingAction"
                      : "equipPlan.equip",
                )}
              </Button>
            )}
          </RunFooter>
        </Box>
      </Box>
    </Dialog>
  );
}

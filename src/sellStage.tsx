// Staging gear for sale IN THE GAME from the Gear screen's selection.
//
// The game sells from its own sell screen: tick pieces, read the silver
// total, press Sell, answer "Are you sure". This module drives the ticking
// and stops there — the Sell button stays the user's, the same way the
// Fitting Room's Equip does for try-fitting. Nothing here ever sells.
//
// Two shapes over ONE backend call (`api.sellStage`, a SYNC: the game's ticks
// for a family become exactly the ids given):
//   - the Stage buttons — one round per family, with a report;
//   - the Mirror toggle — the same sync, re-run as the selection changes, so
//     selecting ticks and unselecting unticks.
// Artifacts and accessories are separate in game (sell mode is per tab, and
// switching drops every tick), which is why there are two buttons and why
// Mirror follows one family at a time.
//
// Mirror has TWO directions, and the game's own sell mode picks which.
// Switching Mirror on never enters sell mode: the grid goes
// single-select, and the ONE piece selected here is opened in the game's
// gear panel (app → game, `api.sellShow`) while the piece the player taps
// there becomes the selection here (game → app) — the two stay one piece.
// The player's own Sell button in game switches to ticking: the grid is the
// usual multi-select pile again and the ticks there follow the selection
// here, starting from the selection as it stands; Cancel or Sell there
// switches back. Mirror never puts the game into sell mode itself
// — that button is the player's.
// No status line — the toggle is the state.
//
// The guard: a piece the app itself says to keep (`guardHold`, or one the
// sellfile keeps) is asked about before it is ticked (user-facing rule from docs/ui-rules.md: big removals ask
// first). Mirror cannot ask on every click, so it HOLDS those pieces back.

import { grouped } from "./i18n/locale";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import Divider from "@mui/material/Divider";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import {
  api,
  MIRROR_DEBOUNCE_MS,
  MIRROR_POLL_MS,
  SELL_FAMILIES,
  type HeroRow,
  type SellFamily,
  type SellGroupHint,
  type SellStageReport,
  type SfcPieceVerdict,
  uiMsg,
  uiMsgFromError,
} from "./api";
import IconButton from "@mui/material/IconButton";
import WarningAmberRounded from "@mui/icons-material/WarningAmberRounded";
import {
  IconLabel,
  MaybeIconLabel,
  SectionTitle,
  SettingSwitch,
  SlotIcon,
  TruncatedText,
  hoverMarks,
} from "./components";
import { SellKeptDialog } from "./sellKeptDialog";
import { type I18nKey, useT } from "./i18n";
import { manualMark } from "./pageManual";
import { useApp } from "./state";
import { useStableCallback } from "./uiSession";
import { familyOfSlot } from "./filters/gearDims";
import type { SfcPieceLookup, SfcSelectionFeed } from "./filters/sfcVerdicts";
import { Gated } from "./gated";
import {
  ACCESSORY_SLOTS,
  type AccountData,
  guardedTeamGear,
  SLOT_IDS_DISPLAY,
  slotName,
  type Tags,
  type UiPiece,
  vetoedByTag,
} from "./optimizer/model";
import { CONTROLS } from "./theme";

/** The slot whose sprite stands for a family on its Tick press: the first
 *  of each in the game's own gear-screen order (a weapon, a ring). */
const FAMILY_SLOT: Record<SellFamily, number> = {
  artifacts: SLOT_IDS_DISPLAY.find((s) => !ACCESSORY_SLOTS.has(s)) ?? SLOT_IDS_DISPLAY[0],
  accessories: SLOT_IDS_DISPLAY.find((s) => ACCESSORY_SLOTS.has(s)) ?? SLOT_IDS_DISPLAY[0],
};

/** The two families as WORDS, for the sentences that name one. Catalog keys,
 *  translated where they render — the noun rides into a whole sentence as a
 *  placeholder rather than being spliced into an English frame. */
const FAMILY_KEY: Record<SellFamily, I18nKey> = {
  artifacts: "sellStage.family.artifactsMid",
  accessories: "sellStage.family.accessoriesMid",
};

/** Why a selected piece is held back from a sell tick. */
export type Hold = "inbox" | "tag" | "locked" | "team" | "build" | "sellfile" | "safeguard";

export const HOLD_KEY: Record<Hold, I18nKey> = {
  inbox: "sellStage.hold.inbox",
  tag: "sellStage.hold.tag",
  locked: "sellStage.hold.locked",
  team: "sellStage.hold.team",
  build: "sellStage.hold.build",
  sellfile: "sellStage.hold.sellfile",
  safeguard: "sellStage.hold.safeguard",
};

/** Where the game's gear panel most likely lists a piece — read once here so
 *  a stage round and a show round always hand the driver the same shape. */
export const hintFor = (piece: UiPiece): SellGroupHint => ({
  set: piece.set,
  faction: piece.requiredFaction,
});

/** What the app keeps from being sold, whatever the sellfile says. */
export type SellGuard = {
  tags: Tags;
  /** `guardedTeamGear`: the teams' saved gear, empty with the setting off. */
  teamGear: ReadonlySet<number>;
  /** The pieces of the builds an agent locked (`optimizerSellCandidates`). */
  neverSell: ReadonlySet<number>;
};

/** An account's guard. `guardTeams` is the setting `gear.guard_team_gear`,
 *  undefined while the config has not landed. */
export const sellGuardOf = (
  account: Pick<AccountData, "tags" | "teams">,
  neverSell: Iterable<number>,
  guardTeams: boolean | undefined,
): SellGuard => ({
  tags: account.tags,
  teamGear: guardedTeamGear(account.teams, guardTeams),
  neverSell: new Set(neverSell),
});

/** Why the guard keeps a piece, or null. THE order of the reasons, for the
 *  Gear page, a farm run and the agent's sell tools alike. The user's OWN veto
 *  leads: they said "never sell what carries this tag", and hearing their own
 *  instruction back explains the hold better than a rule they did not set
 *  (Settings ▸ Tags ▸ Never sell). */
export function guardHold(piece: Pick<UiPiece, "id" | "locked">, guard: SellGuard): Hold | null {
  return guardHolds(piece, guard)[0] ?? null;
}

/** EVERY reason the guard keeps a piece, in `guardHold`'s order — for a
 *  question that lets the user override them one by one
 *  (`sellKeptDialog.tsx`). */
export function guardHolds(piece: Pick<UiPiece, "id" | "locked">, guard: SellGuard): Hold[] {
  const out: Hold[] = [];
  if (vetoedByTag(guard.tags, "sell", piece.id)) out.push("tag");
  if (piece.locked) out.push("locked");
  if (guard.teamGear.has(piece.id)) out.push("team");
  if (guard.neverSell.has(piece.id)) out.push("build");
  return out;
}

/** Why the sellfile keeps a piece, or null. A SAFEGUARDED piece is held like
 *  any other the sellfile keeps, but the reason differs and the user is about
 *  to override it: "a safeguard ranks this among the best" is a
 *  different thing to weigh than "the sellfile keeps it". Checked before
 *  `keep`, because such a piece is also `keep`. */
export const sfcHold = (verdict: SfcPieceVerdict | undefined): Hold | null =>
  verdict?.safeguarded ? "safeguard" : verdict?.keep ? "sellfile" : null;

/** The selection split the way the game needs it: per family, with the
 *  pieces that should not go silently set aside.
 *
 *  `ready` and `protectedIds` are DISJOINT — `ready` is what may be ticked
 *  with no question asked, which is exactly what Mirror sends. A Stage round
 *  adds the kept pieces the user picked (`SellKeptDialog`). */
type Split = Record<
  SellFamily,
  {
    ready: number[];
    protectedIds: number[];
    holds: Map<number, Hold>;
    inbox: number;
    /** Where each stageable piece sits in the game's tab (its set and
     *  faction lock) — the driver starts its walk at those groups. */
    hints: Record<number, SellGroupHint>;
  }
>;

export function splitSelection(
  selection: readonly number[],
  pieceById: Map<number, UiPiece>,
  sfcPiece: SfcPieceLookup,
  guard: SellGuard,
): Split {
  const empty = () => ({
    ready: [] as number[],
    protectedIds: [] as number[],
    holds: new Map<number, Hold>(),
    inbox: 0,
    hints: {} as Record<number, SellGroupHint>,
  });
  const split: Split = { artifacts: empty(), accessories: empty() };
  for (const id of selection) {
    const piece = pieceById.get(id);
    if (!piece) continue;
    const bucket = split[familyOfSlot(piece.slot)];
    // Inbox gear cannot be ticked from the champion screen at all — not a
    // question to ask, a fact to state.
    if (piece.inbox) {
      bucket.inbox += 1;
      bucket.holds.set(id, "inbox");
      continue;
    }
    const hold: Hold | null = guardHold(piece, guard) ?? sfcHold(sfcPiece?.(id));
    // Both lists can reach a round — a kept piece once the user has picked
    // it — so both carry a hint; inbox gear, which never can, has already
    // `continue`d above.
    bucket.hints[id] = hintFor(piece);
    if (hold) {
      bucket.holds.set(id, hold);
      bucket.protectedIds.push(id);
      continue;
    }
    bucket.ready.push(id);
  }
  return split;
}

/** How many selected pieces a family holds — ready and held alike (every
 *  held piece, inbox gear included, sits in `holds`). */
const selectedIn = (bucket: Split[SellFamily]) => bucket.ready.length + bucket.holds.size;

/** Whole-number silver, the game's own figure. */
const silver = (n: number) => grouped(n);

/**
 * The sell group for the Gear screen's selection row: the two Stage buttons
 * and the Mirror toggle. Renders always (disabled when inert) so the row
 * never shifts. Mirror itself is the SCREEN's (`useSellMirror`) — it decides
 * the grid's selection mode, so it cannot live in a header row that comes
 * and goes with the grid's view.
 */
export function SellStageControls({
  mirror,
  data,
  heroOf,
}: {
  mirror: SellMirror;
  /** What the kept-pieces question draws its cards from. */
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
}) {
  const t = useT();
  // The selection split the way the game needs it — Mirror's, so the two
  // never disagree about what is ready and what is held.
  const { split } = mirror;
  const [round, setRound] = useState<{
    family: SellFamily;
    ids: number[];
    hints: Record<number, SellGroupHint>;
  } | null>(null);
  // The family whose kept pieces are being asked about (`SellKeptDialog`).
  const [asking, setAsking] = useState<SellFamily | null>(null);

  const stage = useCallback(
    (family: SellFamily) => {
      const { ready, protectedIds, hints } = split[family];
      // Kept pieces in the selection: ask which of them may go.
      if (protectedIds.length > 0) setAsking(family);
      else setRound({ family, ids: ready, hints });
    },
    [split],
  );

  const button = (family: SellFamily) => {
    const { ready: unprotected, protectedIds, inbox } = split[family];
    // The button counts everything a round CAN carry — the protected pieces
    // included, since "Stage anyway" sends them. Mirror's number is the
    // narrower one (`ready`), which is why the two can differ.
    const ready = [...unprotected, ...protectedIds];
    const noun = t(FAMILY_KEY[family]);
    // Mirror ticks the game itself while it is selling, and pushes the
    // selection the moment the player enters sell mode there; a round on top
    // would race it — two syncs toggling the same cells untick them. Off
    // Mirror a round is the way in: the driver enters sell mode itself.
    const why = mirror.on
      ? t(mirror.selling ? "sellStage.mirrorSelling" : "sellStage.mirrorFollowing")
      : ready.length === 0
        ? inbox > 0
          ? t("sellStage.inboxOnly", { family: noun })
          : t("sellStage.pickSomeFirst", { family: noun })
        : undefined;
    return (
      // SHORT: the family is its slot sprite, the
      // words "Tick 2"; the whole sentence is the name and the hover.
      <MaybeIconLabel
        label={why ?? t("sellStage.stageFamily", { family: noun, count: ready.length })}
        detail={why ? undefined : t("sellStage.stageFamilyTip")}
      >
        <Button
          // Its name carries the count and the family: the manual pins it by this.
          {...manualMark(`manual.gear.tick.${family}`)}
          disabled={why != null}
          aria-label={t("sellStage.stageFamily", { family: noun, count: ready.length })}
          startIcon={<SlotIcon name={slotName(FAMILY_SLOT[family])} />}
          onClick={() => stage(family)}
        >
          {t("sellStage.stageShort", { count: ready.length })}
        </Button>
      </MaybeIconLabel>
    );
  };

  return (
    <>
      <Gated id="gear.sell.stage">
        <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
          {button("artifacts")}
          {button("accessories")}
        </Stack>
      </Gated>
      <Gated id="gear.sell.mirror">
        {/* A SETTING — it makes the game and the page follow each other
            from now on — so a switch with its word,
            never a toggle that lit up like the buttons beside it. No status
            line: the switch is the state. A FAILURE is not
            status: the switch turns the error colour and says what went
            wrong on hover, since a switch that is on over a game that
            stopped following would be a lie. */}
        <MirrorSwitch
          on={mirror.on}
          error={mirror.error}
          toggle={mirror.toggle}
          held={mirror.held}
          askKept={mirror.askKept}
        />
      </Gated>
      {asking && (
        <SellKeptDialog
          family={t(FAMILY_KEY[asking])}
          ready={split[asking].ready}
          kept={split[asking].protectedIds}
          holds={split[asking].holds}
          pieceById={mirror.pieceById}
          sfcPiece={mirror.sfcPiece}
          guard={mirror.guard}
          data={data}
          heroOf={heroOf}
          onCancel={() => setAsking(null)}
          onTick={(kept) => {
            const { ready, hints } = split[asking];
            setAsking(null);
            // The kept pieces the user picked join the round.
            setRound({ family: asking, ids: [...ready, ...kept].sort((a, b) => a - b), hints });
          }}
        />
      )}
      {round && (
        <SellStageDialog
          family={round.family}
          ids={round.ids}
          hints={round.hints}
          onClose={() => setRound(null)}
        />
      )}
    </>
  );
}

/** Mirror's switch — the Gear screen's selection row and the nav rail
 *  under the creator draw this one — with the warning beside it while Mirror
 *  holds kept pieces back from the game's ticks. The
 *  warning opens the kept-pieces question, where they can be let go. */
function MirrorSwitch({
  on,
  error,
  toggle,
  held,
  askKept,
}: Pick<SellMirror, "on" | "error" | "toggle" | "held" | "askKept">) {
  const t = useT();
  return (
    <Stack direction="row" sx={{ alignItems: "center", minWidth: 0 }}>
      <SettingSwitch
        label={t("sellStage.mirror")}
        on={on}
        onChange={() => toggle()}
        error={error != null}
        hover={error ?? undefined}
      />
      {/* The warning's slot is empty, never gone: a warning appearing must
          not shift the row (or the nav rail) around it. Zero height: the
          button is taller than the switch and overhangs instead of
          pushing the lines below down. */}
      <Box
        sx={{
          width: CONTROLS.iconButtonSlot,
          height: 0,
          flexShrink: 0,
          display: "flex",
          alignItems: "center",
        }}
      >
        {on && held > 0 && (
          <IconLabel
            label={t("sellStage.mirrorHeld", { count: held })}
            detail={t("sellStage.mirrorHeldTip", { mirror: t("sellStage.mirror") })}
          >
            <IconButton
              color="warning"
              onClick={askKept}
              aria-label={t("sellStage.mirrorHeld", { count: held })}
            >
              <WarningAmberRounded fontSize="small" />
            </IconButton>
          </IconLabel>
        )}
      </Box>
    </Stack>
  );
}

/** The kept-pieces question for what Mirror holds back — drawn by the Gear
 *  screen (which stays mounted while Mirror is on), opened from the warning
 *  beside the switch on the screen or in the nav rail. A piece let go here
 *  is ticked by Mirror until it is switched off. */
export function SellMirrorKept({
  mirror,
  data,
  heroOf,
}: {
  mirror: SellMirror;
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
}) {
  const t = useT();
  const family = mirror.askingKept;
  if (family == null) return null;
  const bucket = mirror.split[family];
  return (
    <SellKeptDialog
      family={t(FAMILY_KEY[family])}
      ready={bucket.ready}
      kept={bucket.protectedIds}
      holds={bucket.holds}
      pieceById={mirror.pieceById}
      sfcPiece={mirror.sfcPiece}
      guard={mirror.guard}
      data={data}
      heroOf={heroOf}
      onCancel={mirror.closeKept}
      onTick={(kept) => {
        mirror.letKeptGo(kept);
        mirror.closeKept();
      }}
    />
  );
}

/** The driver rounds Mirror asks for — see `drive` in `useSellMirror`.
 *
 *  `cancel` is SFC's alone: nothing on this screen leaves the game's sell
 *  mode by itself (that button is the player's), so it exists only for the
 *  creator's view state to act on. */
type Round = "sync" | "adopt" | "show" | "cancel";

export type SellMirror = {
  on: boolean;
  toggle: () => void;
  /** The game is in sell mode: Mirror is ticking there (app → game). False
   *  while off, and until the first read after the toggle has answered. */
  selling: boolean;
  /** The grid is single-select and the one piece is shared both ways —
   *  opened in the game's gear panel when selected here, selected here when
   *  tapped there — from the moment the toggle goes on
   *  (on enters no sell mode, it narrows the selection), until a read says
   *  the game is selling. */
  following: boolean;
  /** The last driver failure while on (the bridge down, the champion screen
   *  not reachable) — the toggle wears it. Null once a round succeeds. */
  error: string | null;
  /** The selection split per family with the holds — the Stage buttons'
   *  input too, computed once here. */
  split: Split;
  /** The Gear screen's family button pressed while selling: it counts as
   *  the player switching the game's tab. Ticks of
   *  the other family go, and the game turns to this family's tab. A no-op
   *  while not selling. */
  pickFamily: (family: SellFamily) => void;
  /** How many selected pieces Mirror holds back while the game is selling
   *  (kept by the app, not let go) — 0 when none, or when not selling. */
  held: number;
  /** Those pieces' ids. */
  heldIds: readonly number[];
  /** Opens the kept-pieces question for the held ones (the warning beside
   *  the switch); `askingKept` is the family it is open for. */
  askKept: () => void;
  askingKept: SellFamily | null;
  closeKept: () => void;
  /** Kept pieces the user let go: Mirror ticks them until it is switched off. */
  letKeptGo: (ids: readonly number[]) => void;
  /** What the split was made from — the question reads every reason. */
  pieceById: Map<number, UiPiece>;
  sfcPiece: SfcPieceLookup;
  guard: SellGuard;
};

const NO_IDS: readonly number[] = [];

/** Which family wins when both arrive at once (a "select all", an outside
 *  selection): the one with more pieces ready, artifacts on a tie. */
const leadFamily = (split: Split): SellFamily =>
  split.accessories.ready.length > split.artifacts.ready.length ? "accessories" : "artifacts";

/** The family a selected id belongs to — null for one the vault does not
 *  carry (a stale selection). */
const familyOfId = (pieceById: Map<number, UiPiece>, id: number): SellFamily | null => {
  const piece = pieceById.get(id);
  return piece ? familyOfSlot(piece.slot) : null;
};

/** "Nothing pushed yet" for every family — what the last-pushed keys start
 *  from, and go back to on every edge that drops the game's ticks. */
const noKeys = (): Record<SellFamily, string> => ({ artifacts: "", accessories: "" });

/** The poll's step while the gear panel is NOT open in game — nothing can
 *  be tapped there, so the read only has to notice the panel coming back
 *  (`MIRROR_POLL_MS` is the step while it is). */
const MIRROR_IDLE_POLL_MS = 2000;

/**
 * Mirror: the game and the Gear screen follow each other, the direction set
 * by the game's own sell mode (see the module note).
 *
 * ON — no sell mode (the toggle used to run the sell
 * driver's whole chain and land the game in sell mode). Mirror starts
 * FOLLOWING, and the grid goes single at once — the selection as it stands
 * collapses to one piece, which is then shown in the game like any selection
 * change. The player's own Sell button in game is what turns it into
 * SELLING; their Cancel or Sell turns it back.
 *
 * FOLLOWING (not selling) — one piece, both ways. App → game: the selected
 * piece is opened in the game's gear panel (`api.sellShow`, after the same
 * debounce as a tick burst) unless the game already shows it — which is how
 * a piece that arrived from the game's own tap is not sent back. Game → app:
 * the piece the player taps open there is handed to `onGameSelect` (the
 * grid reveals it), once per tap: the same piece tapped again after the
 * panel closed selects again; a piece the app itself opened counts as
 * tapped, so it is not handed back either.
 *
 * SELLING — the game's sell ticks follow the selection. The game ENTERING
 * sell mode (the toggle finding it there counts) pushes the selection as it
 * stands, so the ticks start from what the screen shows — unless the screen
 * has nothing selected and the player has ticks there already: those are
 * ADOPTED as the selection instead of clicked off (`api.sellAdopt`). Then
 * one family at a time, the one the LAST change touched (a tab switch in
 * game drops every tick, so following both at once is impossible). Pieces
 * the guard holds back are left unticked, never asked about: a question per
 * click would make the mode unusable. Rounds are serialised (`drive`): a
 * change landing while one is in flight is owed and runs once more after,
 * with the latest wish. The live poll is HELD meanwhile (`holdLiveSync`): every tick moves
 * the vault's change counter, and the poll paid a full vault read per click
 * burst for gear that had not changed.
 *
 * A THIRD input, once Mirror is on: SellfileCreator. We announce its
 * `autoSellSupported` capability, which turns the creator's own picker into a
 * sell/view state, and each push says which (`sfcSelection.sell`). That is an
 * instruction rather than a hint, so Mirror obeys it: SELL puts the game into
 * sell mode and stages the pushed pieces (this is the one thing that enters
 * sell mode without the player's own button — a remote sell/view toggle IS
 * the deliberate press); VIEW cancels any sell mode,
 * whoever started it, and drops back to showing the one piece.
 *
 * A SELL push counts as SELLING from the moment it is dispatched, before any
 * read confirms it (`sellPushed`). The grid must already be wide when that
 * push's ids land in it — a single-select grid keeps one and drops the rest,
 * and the app → game effect then reads the collapsed selection as the truth
 * and unticks what the push had just staged. The guard
 * still applies in full — a piece Mirror holds back for the player is held
 * back for the creator too.
 *
 * `on` is the APP's (`state.tsx`), not this hook's: whether Mirror is on has
 * to be knowable without mounting the Gear screen, because it is what keeps
 * that screen mounted. Everything else here — the read loop, the debounce,
 * the driver — still lives and dies with the screen; App just does not
 * unmount it while Mirror is on (switching to the
 * creator tore the loop down and the game stopped following).
 */
export function useSellMirror({
  selection,
  pieceById,
  sfcPiece,
  guard,
  sfcSelection,
  onGameSelect,
  onGameSelection,
}: {
  selection: readonly number[];
  pieceById: Map<number, UiPiece>;
  sfcPiece: SfcPieceLookup;
  guard: SellGuard;
  /** What SellfileCreator last pushed, and under which picker state — the
   *  third direction, see the doc above. The SELECTION half is the screen's
   *  to apply (it lands whatever page is showing); this hook reads the feed
   *  only for the sell/view INSTRUCTION riding with it. */
  sfcSelection: SfcSelectionFeed;
  /** The game's tap, to reveal here. */
  onGameSelect: (id: number) => void;
  /** The game's own ticks, to become the selection here — Mirror going on
   *  with nothing selected adopts them rather than clicking them all off. */
  onGameSelection: (ids: number[]) => void;
}): SellMirror {
  const t = useT();
  const { mirrorOn: on, setMirrorOn: setOn, holdLiveSync, viewAccount } = useApp();
  const accountOf = useStableCallback(() => viewAccount ?? "");
  const [error, setError] = useState<string | null>(null);
  // What the last read of the game said. Null until the first read lands
  // after the toggle goes on — following until then (see the type).
  const [game, setGame] = useState<{
    panelOpen: boolean;
    sellMode: boolean;
    family: SellFamily | null;
    /** The creator push this read speaks for — see `sellPushed`. Reads are
     *  skipped while a round drives, so a read landing here has seen whatever
     *  the latest push did. */
    epoch: number;
  } | null>(null);
  // The same, for the read loop to spot the game ENTERING sell mode without
  // a side effect inside a state updater.
  const sellModeRef = useRef<boolean | null>(null);
  // How many ticks the game reported as it entered sell mode — the adopt
  // decision's input, read once on that edge. A ref, not state: the count
  // moves with every tick Mirror places, and none of those re-renders.
  const entryCountRef = useRef(0);
  // The game's tab decides the family — set by the read loop on the edge
  // into sell mode and on a tab switch there, consumed by the app → game
  // effect, which narrows the selection to that family.
  const gameLedRef = useRef(false);
  // The creator's push count when Mirror was last switched ON — the floor
  // `sellPushed` measures against, so a push from a previous Mirror session
  // (already consumed by `actedSfcRef`) cannot read as still pending. STATE,
  // not a ref: `sellPushed` is computed during render, and it only ever moves
  // on the toggle, which re-renders anyway.
  const [onAtEpoch, setOnAtEpoch] = useState(0);
  // A creator SELL push enters sell mode itself, and the grid has to widen
  // BEFORE that push's ids land in it — otherwise a following (single-select)
  // grid keeps one of them and drops the rest, and the app → game effect then
  // reads that collapsed selection as the truth and unticks everything the
  // push had just staged, one piece at a time.
  //
  // DERIVED, not stored: a creator SELL push whose round no read has answered
  // yet counts as selling. `game.epoch` is the push the last read spoke for,
  // written by the read loop with the rest of what it saw; a push newer than
  // that has been dispatched but not yet confirmed.
  //
  // Reads are skipped while a round drives, so the first read after a push
  // always speaks for the finished round — it either confirms sell mode (and
  // `sellMode` carries it from there) or says the round never got there, and
  // the grid narrows again. `game` is nulled on toggle, so a fresh Mirror
  // inherits nothing.
  //
  // Measured against the epoch Mirror was TOGGLED ON at, not against 0: `game`
  // is nulled on toggle, so a push from an earlier Mirror session would read as
  // "dispatched, unconfirmed" and open the grid multi-select for a poll — while
  // `actedSfcRef` has already consumed it, so no round would ever answer.
  const sellPushed =
    sfcSelection.sell && sfcSelection.epoch > Math.max(game?.epoch ?? 0, onAtEpoch);
  const selling = on && (game?.sellMode === true || sellPushed);
  const following = on && !selling;

  // Kept pieces the user let go for this Mirror session, from the warning
  // beside the switch (`SellMirrorKept`): Mirror ticks them like any ready
  // piece. Cleared with the switch, so a new session holds them back again.
  const [letGo, setLetGo] = useState<ReadonlySet<number>>(() => new Set());
  // Which family's held pieces are being asked about, if any.
  const [askingKept, setAskingKept] = useState<SellFamily | null>(null);

  const split = useMemo(
    () => withLetGo(splitSelection(selection, pieceById, sfcPiece, guard), letGo),
    [selection, pieceById, sfcPiece, guard, letGo],
  );

  const familyRef = useRef<SellFamily | null>(null);
  const lastReadyRef = useRef<Record<SellFamily, string>>(noKeys());
  const debounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // The game's tap last handed over, so a poll does not hand the same one
  // over again while its panel stays open.
  const lastTapRef = useRef<number | null>(null);
  // The piece the game's gear panel shows, by the last read or the last
  // show — what a selection here is compared with before it is sent over.
  const shownRef = useRef<number | null>(null);
  const showDebounceRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const select = useStableCallback(onGameSelect);
  // The creator's latest push number, for the read loop to tag onto what it
  // saw — as a stable callback so a push does not tear the loop down.
  const latestSfcEpoch = useStableCallback(() => sfcSelection.epoch);
  const adoptSelection = useStableCallback(onGameSelection);

  // The latest split, for a round that runs after a change landed while
  // another was in flight — the closure it was asked from is stale by then.
  const splitRef = useRef(split);
  useEffect(() => {
    splitRef.current = split;
  }, [split]);

  // ONE driver round at a time — the game is one screen, and two rounds
  // over it would race each other's tab switches and clicks. A round asked
  // for while one is in flight is OWED, by kind (the latest ask of each, in
  // the order they came), and runs once after; every round reads its inputs
  // — the family, the wanted set, the piece to show — at RUN time, so a
  // burst collapses to one round with the latest wish. A failure is worn by
  // the toggle (see SellStageControls), never swallowed: a lit Mirror over a
  // game that stopped following would be a lie.
  const driverRef = useRef<{ busy: boolean; owed: Map<Round, () => Promise<void>> }>({
    busy: false,
    owed: new Map(),
  });
  const drive = useCallback(
    async (kind: Round, round: () => Promise<void>) => {
      const driver = driverRef.current;
      if (driver.busy) {
        driver.owed.set(kind, round);
        return;
      }
      driver.busy = true;
      let next: (() => Promise<void>) | undefined = round;
      while (next) {
        try {
          await next();
          setError(null);
        } catch (e) {
          setError(uiMsgFromError(t, e));
        }
        const owed = driver.owed.entries().next();
        next = owed.done ? undefined : owed.value[1];
        if (!owed.done) driver.owed.delete(owed.value[0]);
      }
      driver.busy = false;
    },
    [t],
  );

  // App → game while selling: the game's ticks for `family` become the
  // selection's. `ready` already excludes the protected pieces — Mirror
  // cannot ask about them on every click, so it holds them back. The family
  // is pinned when the round is asked for; the wanted set is read when it
  // runs (an owed round carries the latest family of its own).
  //
  // `from` overrides that read for a round whose wanted set is NOT the
  // grid's selection — the creator's sell push, which is staged before the
  // grid can hold it (a following grid is single-select). Passing the split
  // rather than writing `splitRef` keeps the ref the selection's alone: the
  // effect that syncs it fires on the very re-render the push causes, and
  // would otherwise clobber the round's inputs before it ran.
  const sync = useCallback(
    (family: SellFamily, from?: Split) =>
      drive("sync", async () => {
        const { ready, hints } = (from ?? splitRef.current)[family];
        await api.sellStage(accountOf(), family, ready, hints);
        // A stage ENTERS sell mode on its way in (the driver's
        // `ensure_sell_mode`), and what it ticked is exactly what was just
        // pushed. So the read after it must not take sell mode for a fresh
        // entry: that edge clears every pushed key, and the app → game
        // effect then staged the same set a second time whenever the grid's
        // selection landed after that read (a full run met it twice: two
        // `sell_stage` calls with the same ids).
        sellModeRef.current = true;
      }),
    [drive, accountOf],
  );

  // Read the game while on: which way Mirror runs, and the tap to follow.
  useEffect(() => {
    if (!on) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = async () => {
      // Not while a round is driving the screen — the read would see the
      // driver's own tab switches and ticks mid-flight. It waits one poll
      // step, not an idle one: a round on the panel means the panel is up.
      let delay = MIRROR_POLL_MS;
      if (!driverRef.current.busy) {
        delay = MIRROR_IDLE_POLL_MS;
        try {
          const s = await api.sellStatus();
          if (!alive) return;
          if (s.panelOpen) delay = MIRROR_POLL_MS;
          // The game ENTERING sell mode — on the first read after the
          // toggle as much as on a later one: the ticks there start from the
          // selection as it stands, so the app → game effect below must see
          // it all as changed. What the game had ticked already is kept for
          // the adopt decision (the effect on `selling` below).
          //
          // The game leads on a TAB SWITCH, never on this edge. Sell mode
          // opens on whatever tab the panel happened to be showing — the
          // artifacts one, mostly — and that is not a choice the player
          // made: they picked pieces here and then pressed Sell. Treating
          // it as one threw an accessory selection away and pushed an empty
          // artifacts set (Mirror's sell half never
          // ticked accessories, while view/select did). The driver switches
          // the tab for whatever family the selection holds.
          const entered = s.sellMode && sellModeRef.current !== true;
          if (entered) {
            lastReadyRef.current = noKeys();
            entryCountRef.current = s.count;
            // Nothing ticked on the tab it opened on: that tab already holds
            // the empty set, so an empty selection here has nothing to push.
            // Left unpinned, the app → game effect read the missing family as
            // a switch and staged an empty round for it — a stray call that
            // also ran ahead of the creator's own push (a full run met two
            // `sell_stage` calls where one was asked for). A selection that
            // holds pieces still differs from "" and is pushed as before.
            if (s.count === 0 && s.family != null) familyRef.current = s.family;
          }
          sellModeRef.current = s.sellMode;
          // The optimistic widening from a creator SELL push has served its
          // purpose once a read can speak for the game — either it confirms
          // sell mode (and `game.sellMode` carries it from here) or the round
          // never got there and the grid must go back to single. Reads are
          // skipped while a round drives, so this one is never mid-flight.
          // The player switching TABS in the sell panel drops every tick
          // there: follow them — the game leads — and push that family's
          // selection onto the tab they are now on.
          if (!entered && s.sellMode && s.family != null && familyRef.current !== s.family) {
            familyRef.current = s.family;
            lastReadyRef.current[s.family] = "";
            gameLedRef.current = true;
          }
          // The push this read speaks for — read at RUN time, never closed
          // over, so the loop is not restarted by every creator push.
          const epoch = latestSfcEpoch();
          setGame((prev) =>
            prev?.panelOpen === s.panelOpen &&
            prev.sellMode === s.sellMode &&
            prev.family === s.family &&
            prev.epoch === epoch
              ? prev
              : { panelOpen: s.panelOpen, sellMode: s.sellMode, family: s.family, epoch },
          );
          if (!s.sellMode) {
            const tap = s.selectedArtifactId;
            shownRef.current = tap;
            if (tap == null) {
              lastTapRef.current = null;
            } else if (tap !== lastTapRef.current) {
              lastTapRef.current = tap;
              select(tap);
            }
          }
        } catch {
          // A flaky read is not a state; the next one answers.
        }
      }
      if (!alive) return;
      timer = setTimeout(() => void read(), delay);
    };
    void read();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
    // Both callbacks are stable (`useStableCallback`), so neither restarts
    // the loop — they are listed only to satisfy the rule.
  }, [on, select, latestSfcEpoch]);

  // The game's own ticks become the selection here, for a sell mode the
  // player entered with nothing selected on this screen: a push of the
  // (empty) selection would have clicked every one of them off. The adopted
  // ids are what the app → game effect must then see as the current push,
  // or it would push the still-empty selection over them before the grid's
  // own change lands.
  const adopt = useCallback(
    (family: SellFamily) =>
      drive("adopt", async () => {
        familyRef.current = family;
        const ticked = await api.sellAdopt(family);
        lastReadyRef.current[family] = ticked.join(",");
        adoptSelection(ticked);
      }),
    [drive, adoptSelection],
  );
  // SFC → game. The creator's picker is a sell/view state (we announce
  // `autoSellSupported`), and each push carries which — an INSTRUCTION, so
  // Mirror acts rather than merely highlighting.
  //
  // Keyed on the push's EPOCH, never on the flag: the flag is a level, and a
  // level cannot tell "the user toggled to sell again" from a re-render. The
  // epoch counts pushes, so every push acts exactly once and a repeat of the
  // same state is still obeyed (the game may have drifted since).
  //
  // Only the INSTRUCTION is read here. The ids are the screen's to apply —
  // it does that already, from the same feed — and this round then reads the
  // selection they became at RUN time, through `splitRef`, so the guard sees
  // the pieces exactly as the grid holds them.
  const cancel = useCallback(
    () =>
      drive("cancel", async () => {
        // Every tick off and sell mode left. The read loop notices and flips
        // `selling` back, which is what returns the grid to single-select.
        await api.sellUnstage();
        familyRef.current = null;
        lastReadyRef.current = noKeys();
      }),
    [drive],
  );
  const sfcEpoch = sfcSelection.epoch;
  const sfcSell = sfcSelection.sell;
  const sfcIds = sfcSelection.ids;
  const actedSfcRef = useRef(0);
  useEffect(() => {
    // Nothing to obey before the first push, and nothing to obey while off:
    // the toggle is what grants the creator the game, so a push arriving
    // with Mirror off is a highlight and no more.
    if (!on || sfcEpoch === 0 || sfcEpoch === actedSfcRef.current) return;
    if (!sfcSell) {
      // VIEW: cancel unconditionally — a sell mode
      // the PLAYER started is dropped too. The creator's toggle is the one
      // control that speaks for both, so honouring it only for sell modes we
      // opened would make the same click mean two things. Nothing here reads
      // the selection, so it acts on the push at once.
      actedSfcRef.current = sfcEpoch;
      void cancel();
      return;
    }
    // SELL: stage the pieces the PUSH names, split here rather than read
    // back off the grid.
    //
    // Going through the grid looks tidier and does not work: until this
    // round lands, Mirror is still FOLLOWING, and a following grid is
    // single-select — it keeps at most one id, so a two-piece push can never
    // become the selection and a round waiting for it would wait for ever.
    // The screen widens the grid only once `selling` turns true, which is
    // this round's own effect. So the push is the input, and the grid
    // catches up after (the read loop sees sell mode and the app → game
    // effect takes over from there).
    actedSfcRef.current = sfcEpoch;
    // The grid widens NOW, not when the read loop confirms sell mode: this
    // push's ids are about to land in it, and a single-select grid would keep
    // one and drop the rest (see `sellPushed`).
    // The same guard the user's own selection gets: a piece it or the
    // sellfile keeps is held back, never ticked. The creator gets no more reach than the player.
    const split = splitSelection(sfcIds, pieceById, sfcPiece, guard);
    const present = SELL_FAMILIES.filter((f) => selectedIn(split[f]) > 0);
    if (present.length === 0) return;
    // One tab at a time, by the same "bigger side wins" rule the app → game
    // effect uses when a selection straddles both families.
    const family = present.length === 1 ? present[0]! : leadFamily(split);
    const ready = split[family].ready;
    // The game's ticks for this family become the push's, so what was last
    // pushed for it no longer describes the tab — the app → game effect must
    // not then see its own key and skip the follow-up.
    familyRef.current = family;
    lastReadyRef.current[family] = ready.join(",");
    // Staged from the PUSH's split, not the grid's, and entering sell mode
    // on the way in (the driver's `ensure_sell_mode`) — the remote press
    // this capability exists to carry.
    void sync(family, split);
  }, [on, sfcEpoch, sfcSell, sfcIds, pieceById, sfcPiece, guard, cancel, sync]);

  // The selection as the effect below last saw it — what "just added" is
  // measured against. Written by the effect declared AFTER it, so a run of
  // the effect below still sees the previous selection.
  const prevSelectionRef = useRef<readonly number[]>([]);

  // App → game, while selling. ONE family at a time — the game sells either
  // artifacts or accessories, never both:
  //   - the SELECTION decides on the way in: the player picked those pieces
  //     here and then pressed Sell, and the tab sell mode happened to open
  //     on is not a choice they made. The driver switches the tab for it;
  //   - the game's tab decides whenever the player switches tabs THERE
  //     while selling: the selection here narrows to that family;
  //   - here, the family touched LAST wins: a piece of the other family
  //     joining the selection drops the family that was there (both at
  //     once — a "select all" — and the bigger one stays).
  // The family left in the selection is then the one the game shows (the
  // driver switches the tab for it); with nothing selected, the family last
  // shown is what the (now empty) push clears. Runs AFTER the render that
  // made the grid a pile again — a selection written while it was still
  // single would collapse to one piece.
  useEffect(() => {
    if (!selling || game?.family == null) return;
    // Which families the selection holds — `split` bucketed every piece
    // already (a hold is a piece too).
    const present = SELL_FAMILIES.filter((f) => selectedIn(split[f]) > 0);
    const narrowTo = (family: SellFamily) =>
      adoptSelection(selection.filter((id) => familyOfId(pieceById, id) === family));
    if (gameLedRef.current) {
      gameLedRef.current = false;
      if (present.some((f) => f !== game.family)) {
        // eslint-disable-next-line react-you-might-not-need-an-effect/no-pass-live-state-to-parent -- the game's tab switch is the event, see above
        narrowTo(game.family);
        return;
      }
    }
    if (present.length === 2) {
      const before = new Set(prevSelectionRef.current);
      const added = new Set(
        selection.filter((id) => !before.has(id)).map((id) => familyOfId(pieceById, id)),
      );
      // eslint-disable-next-line react-you-might-not-need-an-effect/no-pass-live-state-to-parent -- a selection change in sell mode is the event: the game takes one family at a time
      narrowTo(added.size === 1 ? [...added][0]! : leadFamily(split));
      return;
    }
    // Hand-placed ticks adopted on the edge in — once, and only with nothing
    // selected here: a later tab switch (which drops every tick) re-runs
    // this and must not adopt again.
    const count = entryCountRef.current;
    entryCountRef.current = 0;
    if (count > 0 && present.length === 0) {
      void adopt(game.family);
      return;
    }
    const family = present[0] ?? familyRef.current ?? game.family;
    const key = split[family].ready.join(",");
    // Nothing the game cares about moved — a re-render from some OTHER input
    // (`split` is rebuilt whenever the guard or the sellfile verdicts land).
    // Leave any pending debounce alone: cancelling it here and returning
    // without setting a new one silently dropped the last click's sync. A
    // family SWITCH is a change whatever the key says: the driver's tab
    // switch dropped that family's ticks, so its last pushed set is stale.
    if (family === familyRef.current && key === lastReadyRef.current[family]) return;
    lastReadyRef.current[family] = key;
    familyRef.current = family;
    // The timer lives in a ref, NOT in the effect's cleanup: the effect
    // re-runs on every `split` identity change, and a cleanup would cancel a
    // debounce the early return above never reschedules. Only a real change
    // restarts the clock, and leaving sell mode / off clears it.
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => void sync(family), MIRROR_DEBOUNCE_MS);
  }, [selling, game?.family, selection, split, pieceById, sync, adopt, adoptSelection]);
  useEffect(() => {
    prevSelectionRef.current = selection;
  }, [selection]);

  // The family button on the Gear screen, while selling: the player's tab
  // switch, made here. Without it a tick the button hides kept the game on
  // its tab, and every artifact ticked after an accessory sell the guard
  // held back was narrowed away again.
  const pickFamily = useCallback(
    (family: SellFamily) => {
      if (!selling) return;
      adoptSelection(selection.filter((id) => familyOfId(pieceById, id) === family));
      if (family === familyRef.current) return;
      // This family's ticks as the round will push them, recorded so the
      // effect above does not push the same set a second time.
      familyRef.current = family;
      lastReadyRef.current[family] = splitRef.current[family].ready.join(",");
      clearTimeout(debounceRef.current);
      void sync(family);
    },
    [selling, selection, pieceById, adoptSelection, sync],
  );

  // App → game while following: the selected piece is opened in the game's
  // gear panel — decided at RUN time against what the game shows, since a
  // tap that arrived from the game meanwhile has already made the two agree.
  // The one piece to share, while following: the grid keeps at most one
  // (`single`), so two ids only ever mean the collapse has not rendered yet.
  const sharedId = following && selection.length === 1 ? selection[0] : null;
  const shared = useMemo(() => {
    const piece = sharedId != null ? pieceById.get(sharedId) : undefined;
    // Inbox gear is not in the gear panel's lists at all — nothing to show.
    // The set and faction tell the driver which group to look in first.
    return piece && !piece.inbox
      ? { id: piece.id, family: familyOfSlot(piece.slot), hint: hintFor(piece) }
      : null;
  }, [sharedId, pieceById]);
  // …read at RUN time by the show round (with its family, so the driver
  // picks the tab), the way `splitRef` is for ticks.
  const wantShow = useStableCallback(() => shared);
  const show = useCallback(
    () =>
      drive("show", async () => {
        const want = wantShow();
        if (want == null || want.id === shownRef.current) return;
        await api.sellShow(want.family, want.id, want.hint);
        // What the game shows now, and — for the read loop — a tap already
        // handed over, so it is not selected here a second time.
        shownRef.current = want.id;
        lastTapRef.current = want.id;
      }),
    [drive, wantShow],
  );
  // Scheduled on the piece's ID, never on the vault's identity: a live sync
  // that re-decodes the pieces must not re-open a panel the player closed.
  // And only once a read has answered — the first read decides the
  // direction (the game may be selling already), and nothing is driven
  // before it says.
  const gameKnown = game != null;
  useEffect(() => {
    if (!following || !gameKnown) return;
    const want = wantShow();
    if (want == null || want.id === shownRef.current) return;
    clearTimeout(showDebounceRef.current);
    showDebounceRef.current = setTimeout(show, MIRROR_DEBOUNCE_MS);
  }, [following, gameKnown, sharedId, wantShow, show]);

  // Drop a pending debounce when its direction ends, or on unmount.
  useEffect(() => {
    if (selling) return;
    clearTimeout(debounceRef.current);
  }, [selling]);
  useEffect(() => {
    if (following) return;
    clearTimeout(showDebounceRef.current);
  }, [following]);
  useEffect(
    () => () => {
      clearTimeout(debounceRef.current);
      clearTimeout(showDebounceRef.current);
    },
    [],
  );

  // Hold the live poll while ticking — see AppState.holdLiveSync. Keyed on
  // the one boolean, so the hold is taken and released exactly on its edges
  // (a cleanup that ran on every render would sync on each release).
  useEffect(() => {
    if (!selling) return;
    holdLiveSync("mirror", true);
    return () => holdLiveSync("mirror", false);
  }, [selling, holdLiveSync]);

  // The app-level flag exists to keep the Gear screen MOUNTED, so it must
  // never outlive this hook: the screen still tears itself down on the paths
  // no `hidden` can survive (the account going away takes the whole body
  // with it, `data` being non-null is what the body is built on). Left set,
  // the toggle would claim Mirror is on over a torn-down read loop, and a
  // user on another page would have no toggle to reset it with — exactly
  // the silent stop this was lifted to cure. `setOn` is stable, so this runs
  // on unmount only.
  useEffect(() => () => setOn(false), [setOn]);

  const toggle = useCallback(() => {
    // A fresh start either way, and nothing driven: following until the
    // first read says the game is selling, no tap remembered, nothing
    // pushed yet — the read loop's sell-mode edge is what pushes.
    lastTapRef.current = null;
    shownRef.current = null;
    sellModeRef.current = null;
    familyRef.current = null;
    lastReadyRef.current = noKeys();
    // Pushes up to here belong to the session being left: `actedSfcRef` has
    // already consumed them, so they must not read as pending against the
    // nulled `game` below (see `sellPushed`).
    setOnAtEpoch(sfcSelection.epoch);
    setGame(null);
    setError(null);
    setLetGo(new Set());
    setAskingKept(null);
    setOn(!on);
  }, [on, setOn, sfcSelection.epoch]);

  // Held back while the game is selling: the ticks there are short of the
  // selection here, which is what the warning beside the switch says.
  const heldFamily: SellFamily | null = !selling
    ? null
    : (SELL_FAMILIES.find((f) => split[f].protectedIds.length > 0) ?? null);
  const heldIds = heldFamily ? split[heldFamily].protectedIds : NO_IDS;
  const held = heldIds.length;
  const askKept = useCallback(() => setAskingKept(heldFamily), [heldFamily]);
  const closeKept = useCallback(() => setAskingKept(null), []);
  const letKeptGo = useCallback(
    (ids: readonly number[]) => setLetGo((prev) => new Set([...prev, ...ids])),
    [],
  );

  return {
    on,
    toggle,
    selling,
    following,
    error,
    split,
    pickFamily,
    held,
    heldIds,
    askKept,
    askingKept,
    closeKept,
    letKeptGo,
    pieceById,
    sfcPiece,
    guard,
  };
}

/** `split` with the pieces the user let go moved from held to ready. */
function withLetGo(split: Split, letGo: ReadonlySet<number>): Split {
  if (letGo.size === 0) return split;
  const move = (b: Split[SellFamily]): Split[SellFamily] => {
    const holds = new Map(b.holds);
    for (const id of letGo) holds.delete(id);
    return {
      ...b,
      ready: [...b.ready, ...b.protectedIds.filter((id) => letGo.has(id))],
      protectedIds: b.protectedIds.filter((id) => !letGo.has(id)),
      holds,
    };
  };
  return { artifacts: move(split.artifacts), accessories: move(split.accessories) };
}

// ---- Mirror in the nav rail, while the creator shows --
// The Gear screen OWNS Mirror (its hook needs the grid), and the creator page
// is where the user drives it from — so the screen publishes the switch and
// its selection counts here, and the rail reads them. App keeps the Gear
// screen mounted while the creator shows, so the published state is live.

export type NavMirror = Pick<
  SellMirror,
  "on" | "selling" | "error" | "toggle" | "held" | "heldIds" | "askKept" | "letKeptGo"
> & {
  counts: Record<SellFamily, number>;
};

/** The Mirror the Gear screen hands out, null while that screen is not
 *  mounted — what the `gear.mirror` agent tool drives. */
export const mirrorNow = (): NavMirror | null => navMirror;

let navMirror: NavMirror | null = null;
const navSubs = new Set<() => void>();
const navSubscribe = (fn: () => void) => {
  navSubs.add(fn);
  return () => void navSubs.delete(fn);
};
const setNavMirror = (next: NavMirror | null) => {
  navMirror = next;
  navSubs.forEach((fn) => fn());
};

/** The Gear screen hands its Mirror to the nav rail; gone with the screen. */
export function usePublishNavMirror(mirror: SellMirror) {
  const { on, selling, error, toggle, split, held, heldIds, askKept, letKeptGo } = mirror;
  const artifacts = selectedIn(split.artifacts);
  const accessories = selectedIn(split.accessories);
  useEffect(() => {
    setNavMirror({
      on,
      selling,
      error,
      toggle,
      held,
      heldIds,
      askKept,
      letKeptGo,
      counts: { artifacts, accessories },
    });
  }, [on, selling, error, toggle, held, heldIds, askKept, letKeptGo, artifacts, accessories]);
  useEffect(() => () => setNavMirror(null), []);
}

/** What the rail lays out while no Gear screen has handed it a Mirror:
 *  the same lines, never seen — they only hold the panel's room. */
const NAV_MIRROR_ROOM: NavMirror = {
  on: false,
  selling: false,
  error: null,
  toggle: () => {},
  held: 0,
  heldIds: [],
  askKept: () => {},
  letKeptGo: () => {},
  counts: { artifacts: 0, accessories: 0 },
};

/** The rail's three lines under the creator: Mirror and what is selected.
 *  One line each, cut rather than wrapped — the rail never changes width.
 *  ALWAYS laid out: off the creator, or before the
 *  Gear screen hands over its Mirror, the panel is hidden in place, so what
 *  the rail shows under it never moves with the page. */
export function NavMirrorPanel(props: { shown: boolean }) {
  const live = useSyncExternalStore(navSubscribe, () => navMirror);
  const visible = props.shown && live != null;
  return <NavMirrorView mirror={visible ? live : null} />;
}

/** The panel over the Mirror it is given (null: its room alone) — apart from
 *  the rail so the page manual can draw it. */
export function NavMirrorView({ mirror }: { mirror: NavMirror | null }) {
  const t = useT();
  const visible = mirror != null;
  const m = mirror ?? NAV_MIRROR_ROOM;
  return (
    <Stack
      aria-hidden={!visible || undefined}
      inert={!visible || undefined}
      sx={{ minWidth: 0, visibility: visible ? "visible" : "hidden" }}
    >
      {/* The divider goes with the panel: no Gear data yet, no rule alone. */}
      <Divider sx={{ my: CONTROLS.pad.box }} />
      <Gated id="gear.sell.mirror">
        <MirrorSwitch
          on={m.on}
          error={m.error}
          toggle={m.toggle}
          held={m.held}
          askKept={m.askKept}
        />
      </Gated>
      {SELL_FAMILIES.map((f) => (
        <TruncatedText
          key={f}
          variant="hint"
          // Hidden, a line keeps its height and says nothing: no page
          // finds words in a panel nobody can see.
          text={
            visible
              ? t("sellStage.navSelected", { count: m.counts[f], family: t(FAMILY_KEY[f]) })
              : " "
          }
        />
      ))}
    </Stack>
  );
}

/**
 * One staging round — runs the sync exactly once per open and reports what
 * the game did. No preview/confirm step here (the guard asked before this
 * opened, and ticking changes no account state); the confirmation that
 * matters is the game's own, after its Sell button.
 */
export function SellStageDialog({
  family,
  ids,
  hints,
  onClose,
}: {
  family: SellFamily;
  ids: number[];
  hints: Record<number, SellGroupHint>;
  onClose: () => void;
}) {
  const t = useT();
  const [report, setReport] = useState<SellStageReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [unstaged, setUnstaged] = useState(false);

  // This request DRIVES the game (navigates, switches tab, enters sell mode,
  // clicks pieces), so it must fire exactly once per open — keyed on the
  // VALUES, the same one-shot shape as try-fitting.
  //
  // The reply is NOT tied to the effect's lifetime: under StrictMode the
  // effect mounts twice, and a cleanup that dropped the first reply left the
  // dialog "busy" for good. The one-shot ref already
  // stops a second request; the only reply worth dropping is one that lands
  // after the dialog is gone, which the mounted ref answers.
  const runKey = `${family}|${ids.join(",")}`;
  const dispatchedRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  // `hints` only ORDERS the driver's walk, so it is not part of the key —
  // re-firing a game-driving request over a hint is worse than using a
  // slightly older one. Read at RUN time so the request never closes over a
  // stale map either, the way `wantShow` is in `useSellMirror`.
  const wantHints = useStableCallback(() => hints);
  const { viewAccount } = useApp();
  const accountOf = useStableCallback(() => viewAccount ?? "");
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  useEffect(() => {
    if (dispatchedRef.current === runKey) return;
    dispatchedRef.current = runKey;
    api
      .sellStage(accountOf(), family, ids, wantHints())
      .then((r) => mountedRef.current && setReport(r))
      .catch((e) => mountedRef.current && setError(uiMsgFromError(t, e)));
    // `runKey` carries every value that decides the request; `hints` rides
    // a ref, above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runKey]);

  const unstage = useCallback(() => {
    api
      .sellUnstage()
      .then(() => setUnstaged(true))
      .catch((e) => setError(uiMsgFromError(t, e)));
  }, [t]);

  const busy = !report && !error;
  return (
    // pick-surface-allow: the body is also the page manual's shot, drawn
    // without a frame, so its title and buttons live in `SellStageBody`.
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="xs" fullWidth>
      <SellStageBody
        family={family}
        count={ids.length}
        report={report}
        error={error}
        unstaged={unstaged}
        onUnstage={unstage}
        onClose={onClose}
      />
    </Dialog>
  );
}

/** What a staging round says, and its buttons — the dialog's body, apart so
 *  the page manual can show it without opening a round. */
export function SellStageBody({
  family,
  count,
  report,
  error,
  unstaged,
  onUnstage,
  onClose,
}: {
  family: SellFamily;
  /** How many pieces the round was asked to tick. */
  count: number;
  report: SellStageReport | null;
  error: string | null;
  unstaged: boolean;
  onUnstage: () => void;
  onClose: () => void;
}) {
  const t = useT();
  const noun = t(FAMILY_KEY[family]);
  const busy = !report && !error;
  return (
    <Box sx={{ p: CONTROLS.gap.section }}>
      <SectionTitle>{t("sellStage.dialogTitle", { family: noun })}</SectionTitle>
      {busy && <Typography variant="note">{t("sellStage.ticking", { count })}</Typography>}
      {error && <Alert severity="error">{error}</Alert>}
      {report && !unstaged && (
        <Stack spacing={CONTROLS.gap.wrap}>
          {/* ONE key per outcome, never a sentence built from clauses: the
                count, whether the game shows others ticked too, and the price
                are all placeholders so a translator can reorder the whole
                line. */}
          <Typography variant="note">
            {t(
              report.count !== report.staged.length
                ? report.staged.length === count
                  ? "sellStage.tickedAllPlusOthers"
                  : "sellStage.tickedSomePlusOthers"
                : report.staged.length === count
                  ? "sellStage.tickedAll"
                  : "sellStage.tickedSome",
              {
                count,
                staged: report.staged.length,
                total: report.count,
                silver: silver(report.priceSilver),
              },
            )}
          </Typography>
          {report.unstaged.length > 0 && (
            <Typography variant="hint">
              {t("sellStage.untickedOthers", { count: report.unstaged.length })}
            </Typography>
          )}
          {report.equippedFilterOn && (
            <Typography variant="hint">{t("sellStage.equippedFilterOn")}</Typography>
          )}
          {report.skipped.length > 0 && (
            <Alert severity="warning">
              <Stack>
                {report.skipped.map((s) => (
                  <Typography key={s.artifactId} variant="hint">
                    {hoverMarks(
                      t("sellStage.skippedPiece", {
                        piece: s.artifactId,
                        why: uiMsg(t, s.reason),
                      }),
                    )}
                  </Typography>
                ))}
              </Stack>
            </Alert>
          )}
          <Typography variant="hint">{t("sellStage.nothingSoldYet")}</Typography>
        </Stack>
      )}
      {unstaged && <Typography variant="note">{t("sellStage.everyTickOff")}</Typography>}
      <Stack
        direction="row"
        spacing={CONTROLS.gap.wrap}
        sx={{ justifyContent: "flex-end", mt: CONTROLS.gap.section }}
      >
        {report && !unstaged && <Button onClick={onUnstage}>{t("sellStage.unstageAll")}</Button>}
        <Button disabled={busy} onClick={onClose}>
          {t("common.close")}
        </Button>
      </Stack>
    </Box>
  );
}

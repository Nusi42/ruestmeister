// What SellfileCreator's last uploaded sellfile says about each piece, and the
// selection SFC pushes when someone clicks gear in its own inspector.
//
// Both halves are one-way, and for the same reason: SFC is the WebSocket
// CLIENT and we answer it. It uploads a sellfile and pushes a selection; it
// has no inbound handler for either in reverse, so nothing here tries to
// drive the creator.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { subjectOfEpochKey, useKeyedResult } from "../uiSession";
import { api, listenHere, SFC_SELECT_EVENT, type SfcPieceVerdict, type SfcVerdicts } from "../api";
import {
  familyOfSlot,
  type GearFilterCtx,
  gearSfcScope,
  gearSfcVerdict,
  type SfcVerdictKind,
} from "./gearDims";
import type { FilterSet } from "./core";
import { isMainWindow } from "../windowRole";
import type { UiPiece } from "../optimizer/model";

/** A verdict lookup for the gear filter context, or `null` when SFC has never
 *  uploaded a sellfile (the toggles then show disabled, saying why). */
export type SfcVerdictLookup = ((p: UiPiece) => SfcVerdictKind | undefined) | null;

/** The FULL verdict for a piece — the card needs the deciding rule's name
 *  beside the keep/sell tint, which the filter's kind alone cannot carry. */
export type SfcPieceLookup = ((id: number) => SfcPieceVerdict | undefined) | null;

/**
 * The verdicts every mount so far was answered with, by account and sync
 * epoch — what a REMOUNT paints from.
 *
 * Without it each mount started from "no answer yet": the retained verdict
 * toggles had nothing to narrow by, the grid painted the whole vault, and the
 * answer arriving a moment later redrew it filtered.
 * A mount still refetches — a new sellfile arrives with no event of its own,
 * so the refetch is how it shows up — but it paints from here meanwhile, and
 * the usual answer (the same sellfile again) changes nothing on screen.
 *
 * Read only in a state INITIALIZER, never during render; the effect writes it.
 */
const lastAnswer = new Map<string, { key: string; value: SfcVerdicts | null }>();

/** The same answer again — the usual result of a refetch. Compared by
 *  VALUE, items included: a refresh re-judges the same sellfile against
 *  newer gear, so identical metadata can carry different verdicts, and
 *  keeping the old object would keep the old verdicts. */
function sameAnswer(a: SfcVerdicts | null, b: SfcVerdicts | null): boolean {
  if (a == null || b == null) return a === b;
  return (
    a.receivedMs === b.receivedMs &&
    a.fileName === b.fileName &&
    a.ruleCount === b.ruleCount &&
    JSON.stringify(a.items) === JSON.stringify(b.items)
  );
}

/**
 * Fetches the verdicts and turns them into a per-piece lookup.
 *
 * Judged against the gear of `accountId` — the account the page SHOWS, so
 * a stored account picked in the switcher is judged by ITS sellfile and not
 * by whichever account synced last. Re-fetched on `epoch` — the caller
 * passes the account sync epoch, so gear read after the upload gets judged
 * too rather than sitting verdict-less until SFC happens to upload again.
 *
 * A piece in NEITHER list is deliberately `undefined`, not "keep": gear
 * acquired since the upload was never evaluated, and calling that a keep
 * would present a guess as the sellfile's answer.
 */
export function useSfcVerdicts(
  accountId: string | null,
  epoch: number,
  /** The sellfile epoch (`AppState.sellfileEpoch`) — a new export re-reads
   *  the verdicts on its own, without the account sync. */
  sellfileEpoch: number,
): {
  lookup: SfcVerdictLookup;
  /** By artifact id, for the cards. */
  pieceLookup: SfcPieceLookup;
  verdicts: SfcVerdicts | null;
  /** Whether any piece is SAFEGUARDED, i.e. whether the judging sellfile can
   *  express that verdict at all — only a `.sfc` recipe document can. Drives
   *  whether the third toggle is offered. */
  hasSafeguards: boolean;
  /** Whether an answer for THIS account is in hand — this epoch's, or the
   *  previous epoch's while a re-fetch for a newer one is on its way. False
   *  only for an account never answered for, when `verdicts` reads null and
   *  a screen that narrows by verdict has nothing to narrow by yet. (The
   *  subject-retaining `useKeyedResult` — see there for why the epoch is
   *  not part of it.) */
  settled: boolean;
} {
  // Keyed on the SUBJECT (the account) as well as the epoch: switching
  // accounts must read as "no answer yet", never as the previous account's
  // verdicts still tinting this one's gear while the new fetch is in flight.
  // Seeded from what an earlier mount was answered for the account, so a
  // remount paints at once.
  const account = accountId ?? "";
  const key = `${account}|${epoch}.${sellfileEpoch}`;
  const [read, write, settledFor] = useKeyedResult<SfcVerdicts | null>({
    subjectOf: subjectOfEpochKey,
    initial: () => lastAnswer.get(account) ?? null,
  });
  const settled = settledFor(key);
  const verdicts = read(key);

  useEffect(() => {
    let alive = true;
    const settle = (v: SfcVerdicts | null) => {
      if (!alive) return;
      // The same answer again — the usual result of a refetch — keeps the
      // object the surface already narrows by, so nothing downstream
      // recomputes for it. One entry per account, so a long session of
      // epoch bumps holds one verdict list, not one per bump.
      const prev = lastAnswer.get(account);
      const next = prev !== undefined && sameAnswer(prev.value, v) ? prev.value : v;
      lastAnswer.set(account, { key, value: next });
      write(key, next);
    };
    // A missing sellfile is the normal state, not an error — the command
    // answers null for it. A genuine failure (no bridge, unreadable gear)
    // leaves the toggles hidden, which is the same honest "no answer".
    void api
      .sfcVerdicts(accountId)
      .then((v) => {
        // A payload that is present but not the shape we know means the
        // BACKEND is a different version than this frontend. Say so in the
        // console rather than silently reading as "no sellfile": the toggles
        // would look merely unused, and the real fix (restart the app onto
        // the rebuilt binary) would never suggest itself.
        if (v != null && !Array.isArray(v.items)) {
          console.warn(
            `[sfc-verdicts] backend returned an unknown shape (keys: ${Object.keys(v).join(",")}) — restart the app to pick up the rebuilt binary`,
          );
          settle(null);
          return;
        }
        settle(v);
      })
      .catch(() => settle(null));
    return () => {
      alive = false;
    };
  }, [key, account, accountId, write]);

  const pieceLookup = useCallback<NonNullable<SfcPieceLookup>>(
    (id) => (verdicts ? verdictIndex(verdicts).get(id) : undefined),
    [verdicts],
  );
  const lookup = useCallback<NonNullable<SfcVerdictLookup>>(
    (p) => {
      const found = verdicts ? verdictIndex(verdicts).get(p.id) : undefined;
      if (found == null) return undefined;
      // A rescue is its OWN answer, not a flavour of keep: the sellfile's
      // rules condemned the piece and a safeguard overruled them. Folding it
      // into "keep" would hide exactly the pieces worth a second look.
      if (found.safeguarded) return "safeguarded";
      return found.keep ? "keep" : "sell";
    },
    [verdicts],
  );

  // Whether this sellfile can express a rescue at all — true once any piece
  // is one. Derived rather than asked of the backend: a `.hsf` can never
  // produce one, so "none present" and "the format cannot say" are the same
  // fact from the UI's side, and both mean the toggle has nothing to offer.
  const hasSafeguards = useMemo(
    () => (verdicts?.items ?? []).some((i) => i?.safeguarded === true),
    [verdicts],
  );

  return {
    lookup: verdicts ? lookup : null,
    pieceLookup: verdicts ? pieceLookup : null,
    verdicts,
    hasSafeguards,
    settled,
  };
}

/**
 * The sellfile engine's improvement chance per piece, read ONLY while `on`
 * (the engine costs several times a verdict). `null` until an answer for
 * this account is in hand, and for an account with no sellfile. Re-read on
 * the same epochs as the verdicts, since both move with gear and sellfile.
 */
export function useImproveChances(
  accountId: string | null,
  epoch: number,
  sellfileEpoch: number,
  on: boolean,
): { chance: ((p: UiPiece) => number | undefined) | null; error: unknown } {
  const key = `${accountId ?? ""}|${epoch}.${sellfileEpoch}`;
  const [read, write] = useKeyedResult<
    { chances: Record<string, number> | null } | { error: unknown }
  >({
    subjectOf: subjectOfEpochKey,
  });
  useEffect(() => {
    if (!on) return;
    let alive = true;
    void api
      .sfcImprovementChances(accountId)
      .then((chances) => alive && write(key, { chances }))
      .catch((error: unknown) => {
        // Kept apart from "no sellfile", so the filter can say why it is dead.
        console.warn("[sfc-chances] read failed:", error);
        if (alive) write(key, { error });
      });
    return () => {
      alive = false;
    };
  }, [on, key, accountId, write]);
  const answer = read(key);
  const chances = answer && "chances" in answer ? answer.chances : null;
  const error = answer && "error" in answer ? answer.error : null;
  const chance = useMemo(() => (chances ? (p: UiPiece) => chances[p.id] : null), [chances]);
  return { chance, error };
}

/** id → verdict, memoized per verdicts object so the lookup stays O(1) and
 *  the map is not rebuilt per piece.
 *
 *  `items` is VALIDATED rather than trusted. This crosses a process boundary:
 *  the backend is a separate binary that the user can be running at a
 *  different version than the frontend (a dev tree mid-rebuild, an app left
 *  open across an update). A shape mismatch there must degrade to "no
 *  verdicts" — the same state as no sellfile — instead of throwing inside a
 *  render and taking the whole Gear screen down with it (an older
 *  backend still sent `{keep,sell}` id lists and
 *  `for (const item of v.items)` threw on undefined). */
const INDEX = new WeakMap<SfcVerdicts, Map<number, SfcPieceVerdict>>();
export function verdictIndex(v: SfcVerdicts): Map<number, SfcPieceVerdict> {
  const cached = INDEX.get(v);
  if (cached) return cached;
  const map = new Map<number, SfcPieceVerdict>();
  if (Array.isArray(v.items)) {
    // Rows are checked individually too: one malformed entry costs its own
    // verdict, never the rest of the list.
    for (const item of v.items) {
      if (typeof item?.id === "number" && typeof item.keep === "boolean") {
        map.set(item.id, item);
      }
    }
  }
  INDEX.set(v, map);
  return map;
}

/** One `selectArtifacts` push, as the backend relays it (Rust
 *  `sfclink::server::SfcSelection`). */
type SfcSelectPayload = {
  /** The account the ids belong to; null while the creator's has no id. */
  player_id: string | null;
  ids: number[];
  sell: boolean;
};

/** The push before any has landed — also what a malformed one reads as. */
const NO_PUSH: SfcSelectPayload = { player_id: null, ids: [], sell: false };

/**
 * Runs `onSelect` with the artifact ids SFC just selected, and the picker
 * state they were selected under.
 *
 * SFC sends this on EVERY selection change including a deselect (an empty
 * array), so the handler must treat empty as "clear", not as "nothing to do".
 *
 * MODULE-PRIVATE on purpose: the listener lives as long as its caller, so a
 * SCREEN must not be the caller — a push that lands while the user is on
 * another page would be heard by nobody and lost. `useSfcSelectionFeed`
 * below is the only caller, and what the app holds the feed with.
 */
function useSfcSelection(onSelect: (push: SfcSelectPayload) => void): void {
  useEffect(() => {
    const un = listenHere<SfcSelectPayload>(SFC_SELECT_EVENT, (e) =>
      onSelect(e.payload ?? NO_PUSH),
    );
    return () => {
      void un.then((f) => f());
    };
  }, [onSelect]);
}

/** The last selection SFC pushed, and WHEN — a counter, not a timestamp.
 *
 *  The counter is what makes the selection applicable late: a screen records
 *  the epoch it last adopted, so it can tell a push it has not seen yet from
 *  the one it already applied and the user has since ticked away from. */
export type SfcSelectionFeed = {
  ids: readonly number[];
  /** SFC's picker when these ids were picked: `true` = sell, `false` = view.
   *
   *  Ours to ACT on, not merely to display — we announce SFC's
   *  `autoSellSupported`, which is what turns its picker into this state.
   *  Mirror reads it as the instruction it is: sell stages the pieces in the
   *  game, view opens the one piece and cancels any sell. It reports the MODE
   *  and never a count, so `ids` is always read in full. */
  sell: boolean;
  /** 0 = SFC has pushed nothing this session; nothing to adopt. */
  epoch: number;
};

/** The feed before the first push — a constant, so a screen's adopt effect
 *  does not re-run on every render of the provider above it. */
const NO_SFC_SELECTION: SfcSelectionFeed = { ids: [], sell: false, epoch: 0 };

/**
 * Holds the last selection SFC pushed, for the APP to hold and a screen to
 * read — call it once, above the screens, never in one of them.
 *
 * SFC pushes a selection whenever someone clicks in the creator's inspector,
 * whatever page this app happens to be showing (the gear
 * screen must select the pieces even when it was not mounted at the time).
 * Kept as a value rather than delivered as a callback for exactly that: the
 * Gear screen adopts it when it MOUNTS, which a call that already happened
 * cannot do.
 *
 * `paused` is the app bar's creator switch. A parked
 * push is DROPPED, not banked: the epoch does not move, so resuming adopts
 * nothing and the app's selection stays where the user left it. Banking the
 * last one instead would fire it minutes later at whatever is on screen
 * then, which is the surprise the switch was pressed to avoid.
 */
export function useSfcSelectionFeed(paused: boolean, account: string | null): SfcSelectionFeed {
  const [feed, setFeed] = useState<SfcSelectionFeed>(NO_SFC_SELECTION);
  // Read through a ref so parking does not re-subscribe: the listener stays
  // up either way and simply stops acting, which keeps the Tauri event
  // channel from being torn down and rebuilt on every press. Written in an
  // effect, not during render — a push cannot arrive before the commit that
  // follows it, so there is no window where the switch reads stale.
  const nowRef = useRef({ paused, account });
  useEffect(() => {
    nowRef.current = { paused, account };
  }, [paused, account]);
  useSfcSelection(
    useCallback(({ ids, sell, player_id }: SfcSelectPayload) => {
      if (nowRef.current.paused) return;
      // Another account's creator: the window that shows it takes this. One
      // that names no account is the main window's.
      if (player_id ? player_id !== nowRef.current.account : !isMainWindow()) return;
      setFeed((prev) => ({ ids, sell, epoch: prev.epoch + 1 }));
    }, []),
  );
  return feed;
}

// ---------------------------------------------------------------------------
// Scope — the compare mode (SFC's own name; its code still says `matched`)
// ---------------------------------------------------------------------------

/**
 * How a piece relates to the comparison Scope is drawing.
 *
 * `primary` — the gear the question is about, at full strength.
 * `companion` — gear that COMPETES with a primary (same set and slot, so a
 *   like-for-like alternative), dimmed beside it.
 * `other` — unrelated, and hidden.
 */
export type ScopeGroup = "primary" | "companion" | "other";

/**
 * Which end of the comparison leads — SFC's three readings of its
 * Keep/Sell buttons while Scope is on:
 *
 * - `sell` (Scope alone, or "SFC sell"): the sold pieces lead, their
 *   alternatives dim beside them.
 * - `keep` ("SFC keep" alone): the surviving siblings lead, the sold piece
 *   dims — the same comparison read from the other end.
 * - `both`: everything in the comparison at full strength, nothing dimmed.
 *
 * While comparing, the toggles choose the focus and do NOT pre-filter the
 * rows — a comparison needs both its sides on screen (SFC does the same:
 * in its context mode Keep/Sell stop being plain filters).
 */
export type ScopeFocus = "sell" | "keep" | "both";

/**
 * The comparison key: what counts as "the same kind of piece".
 *
 * Set + slot, because that is what makes two pieces alternatives for one
 * another. Accessories add the FACTION, since a faction-locked ring cannot
 * replace one locked to another faction — they are not substitutes however
 * alike they look.
 *
 * Setless ARMOUR (set 0) has no companions at all: it competes with nothing
 * in particular, so pairing it by slot alone would drag in every unrelated
 * piece. Setless ACCESSORIES are different — "no set" is a real kind of
 * ring, the kind that predates accessory sets — and they compete with each
 * other within slot and faction. SFC gives them their own set id for exactly
 * this (`ACCESSORY_NO_SET_ID`), and the grouping here mirrors that.
 */
function companionKey(p: UiPiece): string | null {
  const accessory = familyOfSlot(p.slot) === "accessories";
  if (p.set === 0 && !accessory) return null;
  return accessory ? `${p.set}:${p.slot}:${p.requiredFaction}` : `${p.set}:${p.slot}`;
}

/**
 * Groups pieces for the compare mode.
 *
 * The anchors are always the SOLD pieces — selling is the consequential,
 * irreversible verdict, so "what would replace this?" is the question worth
 * answering. `focus` says which end of that comparison leads (see
 * `ScopeFocus`).
 *
 * Verdicts come from the sellfile and are never altered here; this decides
 * only what is shown and how strongly. A piece with no verdict is `other` —
 * the sellfile never judged it, so it belongs to no comparison.
 */
export function scopeGroups(
  pieces: readonly UiPiece[],
  verdictOf: (id: number) => { keep: boolean } | undefined,
  focus: ScopeFocus,
): Map<number, ScopeGroup> {
  // Anchor on every sold piece's key, in one pass, so membership is a lookup
  // rather than a scan per piece.
  const soldKeys = new Set<string>();
  for (const p of pieces) {
    if (verdictOf(p.id)?.keep === false) {
      const key = companionKey(p);
      if (key != null) soldKeys.add(key);
    }
  }

  const out = new Map<number, ScopeGroup>();
  for (const p of pieces) {
    const verdict = verdictOf(p.id);
    // Never judged: part of no comparison.
    if (verdict == null) {
      out.set(p.id, "other");
      continue;
    }
    const key = companionKey(p);
    const sold = !verdict.keep;
    // A sold piece anchors the comparison; a kept piece sharing an anchor's
    // key is one of its alternatives. A kept piece with no sold sibling is
    // part of no comparison at all.
    const companion = !sold && key != null && soldKeys.has(key);
    if (!sold && !companion) {
      out.set(p.id, "other");
      continue;
    }
    // In the comparison: the focused end leads, the other end companions
    // (with "both" every piece leads — nothing is dimmed).
    const leads = focus === "both" || (focus === "keep" ? companion : sold);
    out.set(p.id, leads ? "primary" : "companion");
  }
  return out;
}

/**
 * How a surface READS the sellfile toggles — the one place that turns the two
 * dimensions' values into the three answers every host needs.
 *
 * Extracted when the optimizer's Candidates panel mounted the same section:
 * the reading below is subtle enough that two copies
 * would drift, and the bug it encodes was found the hard way once already.
 *
 * `keep` is the row filter to apply INSTEAD of the plain predicate: while
 * comparing, the verdict toggles pick the FOCUS rather than narrowing, so the
 * rows come from the predicate WITHOUT `gearSfcVerdict` and unrelated gear
 * leaves the list entirely — that IS the mode. `decorate` then says how each
 * surviving piece reads (its verdict, whether the rule is named, whether it
 * dims as a companion).
 *
 * Split this way because the two hosts build DIFFERENT cells — the Gear
 * screen's carry only sellfile fields, the Candidates panel's also carry the
 * run's theorycrafted piece, its ceiling and its verdict band — so the shared
 * part is the decisions, not the cell shape.
 */
export function useSfcMode<Ctx extends GearFilterCtx>(
  filter: Pick<FilterSet<UiPiece, Ctx>, "get" | "predicate" | "predicateWithout">,
  sfcPiece: SfcPieceLookup,
  /** Name the deciding rule on every judged card, toggle or no toggle.
   *
   *  The Gear screen's setting: that screen is where
   *  keeping and selling is decided, and "which rule made this a sell?" is
   *  the question it exists to answer — having to engage all three toggles
   *  first to read it was the long way round. It REVERSES the earlier
   *  "a caption on every card is noise" for this one surface, deliberately
   *  and by setting; the Candidates panel passes nothing and keeps the old
   *  reading, because there the run's own verdict is the subject. */
  alwaysNameRules = false,
): {
  /** Whether the user ENGAGED the controls — what makes the cards name the
   *  deciding rule. Not the same as "rows are narrowed": comparing asks too. */
  namesRules: boolean;
  /** Scope is on AND there are verdicts to compare with. */
  comparing: boolean;
  focus: ScopeFocus;
  /** One pass for the surface: the pieces it shows, in the mode's own terms
   *  (see above), each with the sellfile fields to spread into whatever cell
   *  the host builds around it. */
  shown: (pieces: readonly UiPiece[]) => {
    piece: UiPiece;
    sfc: {
      sfcVerdict: SfcPieceVerdict | undefined;
      sfcNamesRule: boolean;
      sfcDimmed: boolean;
    };
  }[];
} {
  const verdictFilter = filter.get(gearSfcVerdict);
  // Whether the user ENGAGED the sellfile controls at all — not whether rows
  // are being narrowed, which is a different question. Comparing is asking
  // too, hence the `|| scoping`.
  //
  // This is also why `gearSfcVerdict` passes no `all` to its toggles: under
  // the framework's "every option on = no filter" rule both-on would collapse
  // the set to empty, a plain `size > 0` would read that as "not asking", and
  // the rule names vanished exactly when the user had turned everything on.
  // Both-on is a real narrowing here — judged gear
  // only — so the collapse must not fire in the first place.
  const scoping = filter.get(gearSfcScope).size > 0;
  const namesRules = verdictFilter.size > 0 || scoping || alwaysNameRules;
  // Scope is a COMPARE mode: it reorders attention rather than narrowing a
  // list, so it runs after the ordinary filters on what they left.
  const comparing = scoping && sfcPiece != null;
  // While comparing, the verdict toggles choose the FOCUS rather than
  // narrowing the rows: "SFC keep" alone reads the comparison from the other
  // end (the surviving siblings lead, the sold piece dims), both on shows the
  // whole comparison at full strength. Letting them filter first is what
  // broke the mode: with "SFC keep" on the sold
  // anchors were gone before the grouping ran, so nothing had a sibling, and
  // with "SFC sell" on the alternatives were — so every comparison was a
  // sold piece standing alone. SFC's own context mode reads the buttons the
  // same way.
  //
  // A SAFEGUARDED piece is kept, so it reads with the keep end: "the gear
  // that survives" is the side of the comparison it belongs to.
  const wantsKeep = verdictFilter.has("keep") || verdictFilter.has("safeguarded");
  const focus: ScopeFocus =
    wantsKeep && verdictFilter.has("sell") ? "both" : wantsKeep ? "keep" : "sell";

  const { predicate, predicateWithout } = filter;
  const shown = useCallback(
    (pieces: readonly UiPiece[]) => {
      const survivors = pieces.filter(comparing ? predicateWithout(gearSfcVerdict.id) : predicate);
      const groups = comparing ? scopeGroups(survivors, sfcPiece, focus) : null;
      return (
        survivors
          // Unrelated gear leaves the list entirely while comparing — that IS
          // the mode: everything on screen belongs to the comparison.
          .filter((p) => groups == null || groups.get(p.id) !== "other")
          .map((p) => ({
            piece: p,
            sfc: {
              sfcVerdict: sfcPiece?.(p.id) ?? undefined,
              sfcNamesRule: namesRules,
              sfcDimmed: groups?.get(p.id) === "companion",
            },
          }))
      );
    },
    [predicate, predicateWithout, sfcPiece, namesRules, comparing, focus],
  );

  return { namesRules, comparing, focus, shown };
}

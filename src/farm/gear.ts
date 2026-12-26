/**
 * Upgrading and selling gear check by check, judged by the account's sellfile.
 * Two callers: a farm run (`docs/farm-spec.md`, "Gear handling while farming")
 * takes the pieces that dropped DURING the run, and the Gear page's upgrade
 * dialog (Sell and upgrade, `src/upgradeRun.tsx`) the selected ones. The sell
 * guard is the Gear page's own (`splitSelection`).
 */
import { api, type GameEvent, type SfcPieceVerdict, type StoreDump } from "../api";
import { recordWalk } from "../gearStats";
import type { TranslateFn } from "../i18n";
import {
  decodeAccount,
  pieceIndex,
  vetoedByTag,
  type AccountData,
  type UiPiece,
} from "../optimizer/model";
import { readStore } from "../optimizer/useAccount";
import { sellGuardOf, splitSelection, type SellGuard } from "../sellStage";
import { sleep } from "../uiSession";
import { upgradeTo, type PointsGoal } from "../upgradeStop";
import { noteSeen, noteSold, type GearLogItem } from "./gearLog";
import { UPGRADE_LEVELS, type FarmRun, type GearTally } from "./model";
import { SILVER_KEY } from "./potions";

type GearSettings = FarmRun["gear"];

/** What one pass does: a farm's gear settings, to any level. `eachCheck`
 *  sells before the first upgrade and again after every check, so the silver
 *  pays for the next levels (the upgrade dialog's Sell and upgrade). */
export interface PassSettings {
  upgrade: { on: boolean; to: number; bySellfile: boolean };
  sell: { on: boolean; order: GearSettings["sell"]["order"] | "eachCheck" };
}

/** A resource's amount now, by its snapshot key (`potions.ts`); null when
 *  it does not read. */
export async function resourceNow(key: string | undefined): Promise<number | null> {
  if (!key) return null;
  const have = await api.resourceSnapshot().catch(() => null);
  return have?.[key] ?? null;
}

/** The account's silver now; null when it does not read. */
export const silverNow = async (): Promise<number | null> => {
  const held = await resourceNow(SILVER_KEY);
  // The game holds fractions; nothing shown or stored does.
  return held == null ? null : Math.round(held);
};

/** What a pass did so far: the run's gear tally and the levels it gained. */
export type PassTally = GearTally & { levels: number };

/** `tally` with one step's counts added; a count the step lacks adds 0. */
export function addTally<T extends GearTally>(tally: T, step: Partial<T>): T {
  const out = { ...tally } as Record<keyof T, number>;
  for (const k of Object.keys(out) as (keyof T)[]) out[k] += (step[k] as number | undefined) ?? 0;
  return out as T;
}

/** The levels a sellfile's checks stand at: every step but the top one. */
export const SELLFILE_CHECKS = UPGRADE_LEVELS.slice(0, -1);

/** The checks as the `{first}`, `{second}`, `{third}` of a catalog text. */
export const SELLFILE_CHECK_ARGS = {
  first: SELLFILE_CHECKS[0],
  second: SELLFILE_CHECKS[1],
  third: SELLFILE_CHECKS[2],
};

/** How often, and how far apart, the silver is read again after a sale. */
const SILVER_READS = 10;
const SILVER_READ_MS = 300;

export const gearOn = (g: GearSettings): boolean => g.upgrade.on || g.sell.on;

/** The level a piece goes to next, or null when it is done. By the sellfile
 *  it stops at each check on the way, where it is judged again. */
export function nextTarget(
  level: number,
  { to, bySellfile }: Pick<PassSettings["upgrade"], "to" | "bySellfile">,
): number | null {
  if (level >= to) return null;
  const check = bySellfile ? SELLFILE_CHECKS.find((c) => c > level) : undefined;
  return Math.min(check ?? to, to);
}

/** A farm run's subject: the pieces not held at its start, worn by nobody. */
export const newGear =
  (before: ReadonlySet<number>) =>
  (p: UiPiece): boolean =>
    !before.has(p.id) && p.owner == null;

/** The pieces a pass handles (`subject`): what may be upgraded (all, or by the
 *  sellfile only what it keeps), what the sellfile sells and nothing else
 *  holds, and what it sells but the guard holds. A worn piece is never sold. */
export function judgeNew(
  pieces: readonly UiPiece[],
  subject: (p: UiPiece) => boolean,
  verdicts: ReadonlyMap<number, SfcPieceVerdict>,
  guard: SellGuard,
  bySellfile: boolean,
): { upgrade: UiPiece[]; sell: number[]; held: number[] } {
  const mine = pieces.filter(subject);
  const condemned = mine.filter((p) => verdicts.get(p.id)?.keep === false);
  const loose = condemned.filter((p) => p.owner == null).map((p) => p.id);
  const split = splitSelection(loose, pieceIndex([...mine]), (id) => verdicts.get(id), guard);
  const sell = [...split.artifacts.ready, ...split.accessories.ready];
  const sold = new Set(sell);
  return {
    upgrade: mine.filter(
      (p) =>
        (!bySellfile || verdicts.get(p.id)?.keep === true) &&
        !vetoedByTag(guard.tags, "upgrade", p.id),
    ),
    sell,
    held: condemned.filter((p) => !sold.has(p.id)).map((p) => p.id),
  };
}

/** The dump the last `storedAccount` read: the store sends again only the heavy
 *  families that changed since. */
let held: StoreDump | null = null;

/** The account as stored now. Null when it cannot be read.
 *  ponytail: a changed vault comes back whole from the store (local, not the
 *  game); a read of the changed rows alone when a farm makes it measurable. */
export async function storedAccount(accountId: string): Promise<AccountData | null> {
  const dump = await readStore(accountId, held).catch(() => null);
  if (dump) held = dump;
  return dump ? decodeAccount(dump) : null;
}

/** Reads the account's new and changed gear from the game into the store, and
 *  the account back. A patch, not the Sync button's walk of every piece. */
export async function gearNow(t: TranslateFn, accountId: string): Promise<AccountData> {
  const { account_id: live } = await api.storeSync(false, true);
  if (live !== accountId) throw new Error(t("backend.otherAccount"));
  const data = await storedAccount(accountId);
  if (!data) throw new Error(t("farm.gearUnread"));
  return data;
}

/** One round of a pass: every piece it takes to the level `to`. */
export interface PassRound {
  to: number;
  done: number;
  total: number;
}

export interface GearPass {
  t: TranslateFn;
  accountId: string;
  settings: PassSettings;
  /** The pieces this pass handles; no other piece is upgraded or sold. */
  subject: (p: UiPiece) => boolean;
  goals: readonly PointsGoal[];
  /** A farm run's History: the new gear (every piece not in `before`),
   *  filled in as the pass goes. */
  log?: { items: Map<number, GearLogItem>; before: ReadonlySet<number> };
  /** Settings ▸ Gear lists: a piece in a team's saved gear is not sold. */
  guardTeamGear: boolean | undefined;
  /** Waits while paused; false once stopped. */
  held: () => Promise<boolean>;
  silver: () => Promise<number | null>;
  /** Told after every step, so what was spent counts even when a later step
   *  fails. `levels`: the levels the step gained. */
  onDone: (step: Partial<GearTally> & { levels?: number }) => void;
  /** The order the pieces go in within a round (piece ids); a piece not
   *  listed goes after, in the store's order. */
  order?: readonly number[];
  /** The piece being upgraded now; null between rounds. */
  onPiece?: (id: number | null) => void;
  /** Told as a round starts and after each of its pieces: the level it takes
   *  them to, how many are done, and how many it takes. */
  onRound?: (round: PassRound) => void;
  /** Told after each upgrade: the piece as the game reads it now. */
  onUpgraded?: (piece: UiPiece) => void;
  /** Told the pieces a sale sold. */
  onSold?: (ids: number[]) => void;
  /** Told as pieces drop, reach a new level (at that level) or are sold. */
  onPieces?: (k: "gearDropped" | "gearUpgraded" | "gearSold", pieces: UiPiece[]) => void;
  /** Gets the events' points after every piece's upgrade, so a display can
   *  follow the run (`upgradeTo`). */
  onEvents?: (events: GameEvent[]) => void;
}

/** How a pass ended. "noSellfile": nothing can judge the gear. "goal",
 *  "stalled", "stopped": an upgrade ended it early (`upgradeTo`). */
export type PassEnd = "done" | "noSellfile" | "goal" | "stalled" | "stopped";

/** One pass over the subject's gear. `held`: how many pieces the sellfile
 *  sells but the guard keeps, at the last judge. */
export async function gearPass(p: GearPass): Promise<{ end: PassEnd; held: number }> {
  const read = async () => {
    const data = await gearNow(p.t, p.accountId);
    const verdicts = await api.sfcVerdicts(p.accountId);
    if (!verdicts) return null;
    const byId = new Map(verdicts.items.map((v) => [v.id, v]));
    // What locked builds hold comes with a look at every champion's settings:
    // asked only when there is something to sell.
    const condemned = data.pieces.some((x) => p.subject(x) && byId.get(x.id)?.keep === false);
    const never =
      p.settings.sell.on && condemned
        ? (await api.optimizerSellCandidates(p.accountId)).neverSell
        : [];
    if (p.log) {
      const fresh = noteSeen(p.log.items, data.pieces, p.log.before, (id) => byId.get(id));
      if (fresh.length) p.onPieces?.("gearDropped", fresh);
    }
    const guard = sellGuardOf(data, never, p.guardTeamGear);
    return {
      data,
      ...judgeNew(data.pieces, p.subject, byId, guard, p.settings.upgrade.bySellfile),
    };
  };
  // Each piece is sent once: a refused one is not sent again in this pass.
  const sent = new Set<number>();
  const sell = async (all: number[]) => {
    const ids = all.filter((id) => !sent.has(id));
    if (!ids.length || !(await p.held())) return;
    for (const id of ids) sent.add(id);
    const had = await p.silver();
    const { sold } = await api.executeSell(p.accountId, ids);
    p.onSold?.(sold);
    if (p.log) {
      noteSold(p.log.items, sold);
      const items = p.log.items;
      const gone = sold.flatMap((id) => items.get(id)?.piece ?? []);
      if (gone.length) p.onPieces?.("gearSold", gone);
    }
    // The game answers the sale before its silver is there.
    let has = await p.silver();
    for (let i = 0; i < SILVER_READS && sold.length && had != null && has === had; i++) {
      await sleep(SILVER_READ_MS);
      has = await p.silver();
    }
    p.onDone({
      sold: sold.length,
      silverEarned: had == null || has == null ? 0 : Math.max(0, has - had),
    });
  };
  const { on: selling, order } = p.settings.sell;
  let now = await read();
  if (!now) return { end: "noSellfile", held: 0 };
  if (selling && order !== "upgradeThenSell") await sell(now.sell);
  let end: PassEnd = "done";
  /** The level each piece reached here: a stored copy that lags behind must
   *  not send it again. */
  const reached = new Map<number, number>();
  const from = (x: UiPiece) => Math.max(x.level, reached.get(x.id) ?? 0);
  const rank = new Map(p.order?.map((id, i) => [id, i]));
  const place = (x: UiPiece) => rank.get(x.id) ?? rank.size;
  for (let over = !p.settings.upgrade.on; !over;) {
    const due = now.upgrade.flatMap((piece) => {
      // Sent for sale first: gone, though this read still holds it.
      const to = sent.has(piece.id) ? null : nextTarget(from(piece), p.settings.upgrade);
      return to == null ? [] : [{ piece, to }];
    });
    if (!due.length) break;
    // One level per round, the lowest any piece is still below: a piece
    // already past it waits for the round of its own next check.
    const check = Math.min(...due.map((x) => x.to));
    const todo = due.filter((x) => x.to === check).sort((a, b) => place(a.piece) - place(b.piece));
    let stats = now.data.gearStats;
    const round = (done: number) => p.onRound?.({ to: check, done, total: todo.length });
    round(0);
    try {
      for (const [i, { piece, to }] of todo.entries()) {
        if (!(await p.held())) return { end: "stopped", held: now.held.length };
        p.onPiece?.(piece.id);
        const was = from(piece);
        const walk = await upgradeTo(
          p.accountId,
          { piece, from: was },
          to,
          p.goals,
          p.held,
          p.onEvents,
        );
        stats = recordWalk(stats, piece, walk, Date.now());
        if (walk.after) p.onUpgraded?.(walk.after);
        for (const s of walk.steps) {
          const first = s.levelAfter > s.levelBefore && !reached.has(piece.id);
          if (s.levelAfter > s.levelBefore) reached.set(piece.id, s.levelAfter);
          p.onDone({
            upgraded: first ? 1 : 0,
            silverSpent: s.silver,
            levels: Math.max(0, s.levelAfter - s.levelBefore),
          });
        }
        // Said once the walk is over, at the level it reached.
        const level = reached.get(piece.id) ?? 0;
        if (level > was) p.onPieces?.("gearUpgraded", [{ ...piece, level }]);
        // Out of silver, a goal's points reached, or stopped: no next piece.
        if (walk.end !== "target") {
          end = walk.end;
          over = true;
          break;
        }
        round(i + 1);
      }
    } finally {
      p.onPiece?.(null);
      if (stats !== now.data.gearStats)
        await api.storeSaveGearStats(p.accountId, stats).catch(() => {});
    }
    // Judged again at its new level: what the sellfile now sells is sold below.
    // Nothing to judge it by any more: no piece goes further, none is sold.
    const next = await read();
    if (!next) return { end: "noSellfile", held: 0 };
    now = next;
    if (selling && order === "eachCheck") await sell(now.sell);
  }
  // A stop sells nothing more. The pieces at the target are judged once more.
  if (end !== "stopped" && selling) await sell(now.sell);
  return { end, held: now.held.length };
}

/** Sell and upgrade, the Gear page's button and its agent tool alike: a pass
 *  over `ids` up to `to`, check by check, the sellfile judging every piece at
 *  each check and what it sells sold before the next levels. `onTally` hears
 *  the running tally after every step. */
export async function sellAndUpgrade(
  p: Omit<GearPass, "settings" | "subject" | "silver" | "onDone" | "log"> & {
    ids: ReadonlySet<number>;
    to: number;
    onTally?: (tally: PassTally) => void;
  },
): Promise<{ end: PassEnd; held: number; tally: PassTally }> {
  const { ids, to, onTally, ...rest } = p;
  let tally: PassTally = { upgraded: 0, sold: 0, silverSpent: 0, silverEarned: 0, levels: 0 };
  const out = await gearPass({
    ...rest,
    settings: {
      upgrade: { on: true, to, bySellfile: true },
      sell: { on: true, order: "eachCheck" },
    },
    subject: (x) => ids.has(x.id),
    silver: silverNow,
    onDone: (step) => {
      tally = addTally(tally, step);
      onTally?.(tally);
    },
  });
  return { ...out, tally };
}

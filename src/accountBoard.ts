// What the viewed account holds (`AccountBoard`), for every page that shows
// it: Home's tiles and the Shard Tracker's "All" column read one board.

import { useEffect } from "react";
import { api, type AccountBoard } from "./api";
import gameSurface from "./gameSurface";
import { RESOURCE_POLL_MS, useApp } from "./state";
import { useKeyedResult } from "./uiSession";

/**
 * The board: synced from the game while it runs the viewed account (the
 * backend keeps each read under the account it came from), and otherwise
 * the copy last kept — so a start, a lost connection or another saved
 * account shows what it held rather than nothing. A paused game connection
 * is left alone, as the shared poll leaves it. `live`: the board is the
 * game's own, read now.
 */
export function useAccountBoard(): { board: AccountBoard | null; live: boolean } {
  const { online, bridgePaused, liveAccount, viewAccount } = useApp();
  const [boardOf, setBoard] = useKeyedResult<AccountBoard>({ keep: "accountBoard" });
  const live = online && liveAccount != null && liveAccount === viewAccount;
  useEffect(() => {
    if (live || !viewAccount) return;
    let alive = true;
    api
      .storedAccountBoard(viewAccount)
      .then((b) => alive && b && setBoard(viewAccount, b))
      // Console only: the raw rejection is the evidence a developer wants.
      // eslint-disable-next-line no-restricted-syntax -- see the line above
      .catch((err: unknown) => console.warn(`kept board read failed: ${String(err)}`));
    return () => {
      alive = false;
    };
  }, [live, viewAccount, setBoard]);
  useEffect(() => {
    if (!live || bridgePaused || !viewAccount) return;
    let alive = true;
    const probe = () => {
      api
        .accountBoard()
        // An in-game account switch in flight: the read is kept under its
        // own account by the backend, and shown only for that one.
        .then((b) => alive && b.account.social_id === viewAccount && setBoard(viewAccount, b))
        // Console only: the raw rejection is the evidence a developer wants.
        // eslint-disable-next-line no-restricted-syntax -- see the line above
        .catch((err: unknown) => console.warn(`board read failed: ${String(err)}`));
    };
    probe();
    const timer = setInterval(probe, RESOURCE_POLL_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [live, bridgePaused, viewAccount, setBoard]);
  return { board: viewAccount ? boardOf(viewAccount) : null, live };
}

/**
 * The board of `accountId` outside React (an agent tool), by the hook's
 * rule: the game's own while it runs that account, otherwise the copy last
 * kept; null when neither is there. A live read of another account (an
 * in-game switch) is never taken for this one.
 */
export async function readAccountBoard(
  accountId: string,
  online: boolean,
): Promise<AccountBoard | null> {
  if (online) {
    const live = await api.accountBoard().catch(() => null);
    if (live?.account.social_id === accountId) return live;
  }
  return api.storedAccountBoard(accountId).catch(() => null);
}

/** The summons of one kind the account can make now, or why there is no
 *  number: `closed`, the kind cannot be summoned now (Prism Crystals
 *  between their events); `unread`, what it holds or what one summon costs
 *  was never read. */
export type Held = number | "closed" | "unread";

const PRISM = gameSurface.summons.prism.kind;

/** How many summons of `kind` the account can make now: what it holds of
 *  the kind (a shard or item count, or a resource such as Cursed Remnants)
 *  over what one summon costs now (`ShardRules.price`). No price is a
 *  closed summon only for Prism Crystals; for any other kind it was not read. */
export function summonsHeld(board: AccountBoard | null, kind: string, price: number | null): Held {
  if (price == null || price <= 0) return kind === PRISM ? "closed" : "unread";
  if (!board) return "unread";
  return Math.floor((board.shards[kind] ?? board.resources[kind] ?? 0) / price);
}

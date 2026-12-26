import { api } from "./api";
import { sleep } from "./uiSession";

/** How long one answer serves every poll that asks (ms). */
const SHARED_MS = 1000;

let last: { at: number; answer: Promise<boolean> } | null = null;

/** Whether the game is in a battle, for a POLL: every poller (the plan
 *  toolbar, the play-ahead panel, the Teams page, the icon loader) shares one
 *  bridge ask per second instead of each asking for itself. A bridge that
 *  does not answer is no battle. A one-shot check that acts on the answer
 *  asks `api.inBattle()` itself. */
export function inBattleNow(): Promise<boolean> {
  const now = Date.now();
  if (last && now - last.at < SHARED_MS) return last.answer;
  const answer = api.inBattle().catch(() => false);
  last = { at: now, answer };
  return answer;
}

/** How long Play waits for a champion picker after opening a fight's place
 *  — the stage tap is the user's, and a minute of hesitation is not a fault. */
export const PICKER_WAIT_MS = 180_000;
export const PICKER_POLL_MS = 1500;

/** Waits up to `ms` for a champion picker to come up, looking every
 *  `pollMs` while `waiting()` holds; true once it is up. */
export async function pickerUp(
  ms: number,
  pollMs: number,
  waiting: () => boolean,
): Promise<boolean> {
  for (const until = Date.now() + ms; Date.now() < until && waiting();) {
    if (await api.pickerOpen().catch(() => false)) return true;
    await sleep(pollMs);
  }
  return false;
}

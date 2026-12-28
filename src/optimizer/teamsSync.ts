/**
 * The ONE write path for an account's teams, and the signal every account
 * cache listens to. `tagsSync`'s twin — see `writePath` for the shared
 * machinery.
 *
 * The overlap this closes was worse than the tags case: nothing shared the
 * in-flight marker, so a TeamsPage edit's pending teams could overlay away an
 * Optimizer plan or gear-snapshot write on the next refetch and persist that
 * stale value back. The queue refreshes a team's snapshot mid-run, so the
 * losing write is one the user never made and cannot see go missing.
 */
import { api } from "../api";
import { keepSavedBefore, queueSession, settleQueueTeams } from "./queue";
import { pieceIndex, withPieceSnapshots, type Teams, type UiChampion, type UiPiece } from "./model";
import { writePath } from "./writePath";
import { champKey } from "../kits";
import { plansFollowMembers, skipsFollowMembers } from "../teamFight";

const path = writePath<Teams>(api.storeSaveTeams, (accountId, teams) => {
  // THE QUEUE RE-SETTLES WHO BUILDS WHOM HERE. A cued
  // team's members are read from its stored plan at run time, so this write
  // can put a champion an earlier reserving entry builds into a later one —
  // where she is now built above, and loses what that entry held for her.
  // Nothing leaves the queue.
  //
  // Only for the account the queue is actually holding: another account's
  // teams say nothing about these entries, and its own queue is settled when
  // it is adopted.
  if (queueSession.accountId === accountId) settleQueueTeams(teams);
});

export const pendingTeamsFor = path.pendingFor;
/** Writes `teams` with every saved piece's snapshot refreshed from `pieces`
 *  — the account's vault as the caller holds it (`withPieceSnapshots`). The
 *  vault is a REQUIRED argument so no surface can save a team and leave a
 *  piece unrecorded; a caller without the account passes `[]`, which keeps
 *  every snapshot as it was. Listeners receive the snapshotted value.
 *
 *  `was` — the teams this write replaces, as the caller holds them — is
 *  REQUIRED for the same reason: a queued champion's saved gear that this
 *  write saves over is kept first (`keepSavedBefore`), whichever surface
 *  saved over it. Null = the caller holds none. It also lets the skill
 *  toggles of a team's "Better skill casts" and the copies its plan names
 *  follow members moved (`skipsFollowMembers`, `plansFollowMembers`);
 *  `champions` say which members are copies of one champion. */
export const saveTeamsToStore = (
  accountId: string,
  teams: Teams,
  pieces: UiPiece[],
  was: Teams | null,
  champions: readonly UiChampion[],
) => {
  const kinds = new Map(champions.map((c) => [c.id, champKey(c.typeId)]));
  const followed = plansFollowMembers(was, skipsFollowMembers(was, teams), (id) => kinds.get(id));
  if (was && queueSession.accountId === accountId) keepSavedBefore(was, teams);
  return path.save(accountId, withPieceSnapshots(followed, pieceIndex(pieces)));
};
export const onTeamsSaved = path.onSaved;

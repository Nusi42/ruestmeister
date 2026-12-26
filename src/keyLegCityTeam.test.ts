/**
 * The team that plays a Cursed City stage (`firstThatFits`): the first team
 * placed there whose champions can all enter, not just the first placed.
 * Made-up ids.
 */
import { firstThatFits } from "./keyLegRun";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`keyLegCityTeam: ${what}`);
};

// The stage's rotation lets in 1-5 and 7, not 6.
const inRotation = new Set([1, 2, 3, 4, 5, 7]);
const tried: string[] = [];
const pick = (ids: readonly number[], size: number) => {
  tried.push(ids.join());
  return Promise.resolve(ids.filter((id) => inRotation.has(id)).slice(0, size));
};
const a = { name: "A", heroIds: [1, 2, 3, 4, 6] };
const b = { name: "B", heroIds: [1, 2, 3, 4, 5] };

ok((await firstThatFits([a, b], 5, pick))?.name === "B", "a team missing one champion is passed");
ok(tried.length === 2, "each team is tried in turn");
tried.length = 0;
ok((await firstThatFits([b, a], 5, pick))?.name === "B", "the first that fits plays");
ok(tried.length === 1, "no team after it is tried");
ok((await firstThatFits([a], 5, pick)) === null, "none fits: null");
ok((await firstThatFits([], 5, pick)) === null, "no team: null");
// A pool bigger than the field: its first five the stage lets in.
const pool = await firstThatFits([{ name: "P", heroIds: [6, 1, 2, 3, 4, 5, 7] }], 5, pick);
ok(pool?.heroIds.join() === "1,2,3,4,5", "a pool fields the first it can");

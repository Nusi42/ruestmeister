/**
 * The champions of a "What happened" line: a champion still here is drawn
 * as the account has her, one gone is drawn from the line itself, and a
 * rank-up line wears the new rank.
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import type { HeroRow } from "../api";
import type { UiChampion } from "../optimizer/model";
import { lineFaces, lineIds, thenRow } from "./lineWho";
import type { FarmLine } from "./model";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`FAIL: ${what}`);
};

const heroOf = (typeId: number) =>
  ({ id: typeId, name: `Hero ${typeId}`, shortName: null, rarity: "Epic" }) as unknown as HeroRow;
const here = new Map([
  [
    1,
    { id: 1, typeId: 10, grade: 5, level: 40, masteryIds: [], skills: [] } as unknown as UiChampion,
  ],
]);

const swap: FarmLine = {
  atMs: 1,
  k: "swap",
  out: [1, 2],
  in: [3],
  who: [
    { id: 1, typeId: 10, grade: 3, level: 30 },
    { id: 2, typeId: 20, grade: 2, level: 12 },
  ],
};
ok(lineIds(swap).join() === "1,2,3", "the ids in the order the line names them");
const faces = lineFaces(swap, here, heroOf);
ok(faces.length === 2, "one never kept and not here has no face");
ok(faces[0]!.grade === 3, "a champion here wears the rank the line kept");
ok(
  faces[1]!.id === 2 && faces[1]!.name === "Hero 20" && faces[1]!.level === 12,
  "a gone one is her kind",
);

const ranked: FarmLine = { atMs: 2, k: "rankedUp", hero: 2, grade: 4, who: swap.who!.slice(1) };
ok(lineFaces(ranked, here, heroOf)[0]!.grade === 4, "a rank-up line wears the new rank");
ok(
  lineFaces({ atMs: 3, k: "started", count: 1 }, here, heroOf).length === 0,
  "no champions, no faces",
);

// The Used card draws eaten food from what was kept: rank and level then.
const eaten = thenRow({ id: 7, typeId: 20, grade: 3, level: 10 }, heroOf);
ok(eaten.grade === 3 && eaten.level === 10 && eaten.id === 7, "eaten food keeps rank and level");

console.log("farm/lineWho: ok");

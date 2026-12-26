/**
 * `rosterOrder` — the game's champion list sorted By Rank: stars, level,
 * ascension, rarity, empowerment, awakening, affinity (Void first), then the
 * newest kind and the newest copy. Run: `npm run test:unit`.
 */
import type { RosterChamp } from "./api";
import { rosterOrder } from "./rosterPicker";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`rosterOrder: ${what}`);
};
const base: Partial<RosterChamp> = {
  id: 1,
  baseId: 10,
  rarity: "Epic",
  affinity: "Magic",
  grade: 5,
  level: 1,
  ascension: 0,
  empower: 0,
  blessingGrade: 0,
};
const champ = (over: Partial<RosterChamp>) => ({ ...base, ...over }) as RosterChamp;

// Each key, strongest first: a lead in one beats a lead in every later one.
const leads: Partial<RosterChamp>[] = [
  { grade: 6 },
  { level: 50 },
  { ascension: 5 },
  { rarity: "Legendary" },
  { empower: 4 },
  { blessingGrade: 6 },
  { affinity: "Void" },
  { baseId: 20 },
  { id: 2 },
];
leads.forEach((lead, i) => {
  const later = Object.assign({}, ...leads.slice(i + 1)) as Partial<RosterChamp>;
  const what = Object.keys(lead)[0];
  ok(rosterOrder(champ(lead), champ(later)) < 0, `${what} comes before every later key`);
  ok(rosterOrder(champ(later), champ(lead)) > 0, `${what} the other way round`);
});

const affinities = ["Spirit", "Void", "Magic", "Force"]
  .map((affinity) => champ({ affinity }))
  .sort(rosterOrder)
  .map((c) => c.affinity);
ok(affinities.join(",") === "Void,Force,Magic,Spirit", `affinities — got ${affinities.join(",")}`);

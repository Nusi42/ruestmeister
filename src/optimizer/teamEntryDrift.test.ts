/**
 * A member's drift (`teamEntryDrift`): saved gear missing a slot she can use is
 * drift too — Equip cannot fill it. A member with nothing saved is another state.
 *
 * Run: `npm run test:unit`. Plain asserts, no framework. Ids are made up.
 */
import { teamEntryDrift, type TeamGearEntry, type UiChampion, type UiPiece } from "./model";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`teamEntryDrift: ${what}`);
};

const champ = (ascension: number, grade: number, equipped: Record<string, number>) =>
  ({ id: 1, typeId: 1, ascension, grade, equipped }) as unknown as UiChampion;
const entry = (gear: Record<string, number>) => ({ savedAt: 0, gear }) as TeamGearEntry;
const pieces = new Map<number, UiPiece>(
  [11, 12, 13, 14, 15, 16, 17].map((id) => [id, { id } as UiPiece]),
);
const six = { "1": 11, "2": 12, "3": 13, "4": 14, "5": 15, "6": 16 };

// Rank 3: the six artifact slots only (the Ring needs rank 4, the Amulet ascension 5).
let d = teamEntryDrift(entry(six), champ(0, 3, six), pieces);
ok(d.empty.length === 0 && d.inSync, "six pieces fill every slot she can use");

d = teamEntryDrift(entry({ ...six, "4": 0 } as Record<string, number>), champ(0, 3, six), pieces);
ok(d.gone.length === 1, "a saved id the account lacks is gone, not empty");

const five = { "1": 11, "2": 12, "3": 13, "4": 14, "5": 15 };
d = teamEntryDrift(entry(five), champ(0, 3, six), pieces);
ok(d.empty.join() === "6" && !d.inSync, "a bare usable slot is drift, and is named");

// The Ring opens at rank 4 and the Amulet at ascension 5: with both she needs them saved.
d = teamEntryDrift(entry(six), champ(5, 6, { ...six, "7": 17 }), pieces);
ok(d.empty.includes(7) && d.empty.includes(8) && !d.empty.includes(9), "accessories by ascension");

d = teamEntryDrift(entry({}), champ(5, 6, six), pieces);
ok(d.empty.length === 0 && d.inSync, "nothing saved at all is not 'empty slots'");

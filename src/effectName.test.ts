/**
 * A skill text names its buffs and debuffs in brackets; the skills dialog
 * puts each one's icon in front. These are the names the game writes most —
 * each must reach a family, spaced either way the game spells it.
 *
 * Run: `npm run test:unit`.
 */
import { effectFamilyByName } from "./plans";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`effectName: ${what}`);
};

for (const name of [
  "Shield",
  "Stun",
  "HP Burn",
  "Poison",
  "Freeze",
  "Decrease DEF",
  "Provoke",
  "Fear",
  "True Fear",
  "Increase ATK",
  "Decrease SPD",
  "Weaken",
  "Block Damage",
  "Increase C. RATE",
  "Increase C.RATE",
  "Increase С.DMG", // the game's own typo: a Cyrillic C
  "Bone Armor",
  "Lightning Orb",
  "Keen Sight",
  "Duel",
  "Polymorph",
])
  ok(effectFamilyByName(name) != null, `"${name}" names no family`);
ok(effectFamilyByName("Passive Effect") == null, "a non-effect bracket stays plain");

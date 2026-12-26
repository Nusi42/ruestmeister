/**
 * `gameTextMarks`: a gear set's text from the game carries no colour markup,
 * so its buff, debuff and stat-bonus words are found by the game's own
 * vocabulary — and the text itself is never changed.
 *
 * Run: `npm run test:unit`.
 */
import { gameTextMarks } from "./plans";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`gameTextMarks: ${what}`);
};

const marked = (text: string) =>
  gameTextMarks(text)
    .filter((m) => m.kind != null || m.stat != null)
    .map((m) => `${m.kind ?? m.stat}:${m.text}`);

// Mercurial's 9-piece line and its set line, as the game writes them.
const nine =
  "Set Bonus (9 pcs.): Grants the wearer 3 Total Guard stacks at the start of the Round. Each stack blocks all incoming damage and any associated effects.";
ok(marked(nine).join() === "buff:Total Guard", `Total Guard is a buff: ${marked(nine).join()}`);
ok(
  gameTextMarks(nine)
    .map((m) => m.text)
    .join("") === nine,
  "the runs give the text back whole",
);

const set =
  "Variable Set. Equip 1-9 pieces for: HP +15%, RES +40, SPD +32%; up to 3 Total Guard stacks.";
ok(
  marked(set).join() === "Health:HP +15%,Resistance:RES +40,Speed:SPD +32%,buff:Total Guard",
  `stat bonuses carry their stat: ${marked(set).join()}`,
);

// Either side of the number, the game's spacing either way, and its aliases.
ok(marked("+15% C. DMG").join() === "CriticalDamage:+15% C. DMG", "C. DMG");
ok(marked("+10 % ATK").join() === "Attack:+10 % ATK", "a spaced percent");
ok(
  marked("2 Set: SPD +10%, RESIST +40").join() === "Speed:SPD +10%,Resistance:RESIST +40",
  "RESIST",
);

// Debuffs, and a plural or singular of the family's name.
ok(marked("4 Set: 50% chance to place Hex debuff for 2 turns").join() === "debuff:Hex", "Hex");
ok(marked("Places a Block Debuff buff on the wearer").join() === "buff:Block Debuff", "singular");

// Not a stat bonus: the stat named alone, or a bonus to something else.
ok(marked("Stone Skin shield value becomes 75% of HP").join() === "buff:Stone Skin", "HP alone");
ok(marked("4 Set: +30% HP Ally Shield for 3 Turns").join() === "buff:Shield", "an HP shield");
ok(marked("HP 100%-76% = +10% Damage").length === 0, "an HP range");

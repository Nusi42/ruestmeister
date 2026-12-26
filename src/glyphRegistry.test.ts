/**
 * ONE ICON, ONE MEANING (`docs/ui-rules.md`, "A glyph before a word"): no
 * icon stands for two things across the meanings (`MEANING_GLYPHS`) and the verbs
 * (`MENU_ICONS`). A verb may share its icon with the state it leaves — the
 * pairs below, each with its reason — and nothing else may.
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import { MEANING_GLYPHS, PLACE_GLYPHS } from "./glyphRegistry";
import { MENU_ICONS } from "./menuIcons";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`glyphs: ${what}`);
};

/** A verb and the state it leaves, drawn alike on purpose. */
const SAME_MEANING: readonly (readonly [string, string])[] = [
  // "Leave this battle out" leaves a battle "Left out".
  ["menu:leaveOutBattle", "glyph:leftOut"],
  // "Save" leaves a thing "Saved".
  ["menu:save", "glyph:saved"],
];

const owners = new Map<unknown, string[]>();
const add = (icon: unknown, who: string) => owners.set(icon, [...(owners.get(icon) ?? []), who]);
for (const [k, g] of Object.entries(MEANING_GLYPHS)) {
  // A place sits in both maps under its own name: one meaning, read twice.
  if (k in PLACE_GLYPHS) continue;
  add(g.Icon, `glyph:${k}`);
}
for (const [k, Icon] of Object.entries(MENU_ICONS)) add(Icon, `menu:${k}`);

const paired = (a: string, b: string) =>
  SAME_MEANING.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
for (const who of owners.values()) {
  if (who.length < 2) continue;
  const clash = who.some((a, i) => who.slice(i + 1).some((b) => !paired(a, b)));
  ok(!clash, `one icon, several meanings: ${who.join(", ")}`);
}

// Every place has its glyph, and the place menu rows draw it.
for (const k of Object.keys(PLACE_GLYPHS)) ok(k in MENU_ICONS, `no menu icon for place ${k}`);

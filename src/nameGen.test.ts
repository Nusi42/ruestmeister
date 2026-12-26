/**
 * The one check `suggestName` earns: a loop with a collision path and a
 * probability the UI reads (the glow fires on `playful`).
 *
 * Run: `npm run test:unit` — this and its siblings, through vite. Plain
 * asserts, no framework and no Node types (this file sits in the app's
 * program, which has none).
 */
import {
  blockedReason,
  copyName,
  FORTY_TWO,
  NAME_LISTS,
  suggestName,
  type NameKind,
} from "./nameGen";
import { translate, type TranslateFn } from "./i18n";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`nameGen: ${what}`);
};

// A seed is the whole point of the seed parameter: same seed, same name.
ok(
  // Two calls on purpose: the same seed must give the same name.
  // eslint-disable-next-line no-self-compare -- see above
  suggestName([], "team", 42).name === suggestName([], "team", 42).name,
  "a seed must be reproducible",
);

// Never hands back a name already taken.
const taken = [suggestName([], "team", 7).name];
ok(!taken.includes(suggestName(taken, "team", 7).name), "a suggestion must avoid `taken`");

// Even when a long run of candidates collides, it yields something fresh
// rather than repeating.
const many = Array.from({ length: 400 }, (_, i) => suggestName([], "team", i).name);
ok(!many.includes(suggestName(many, "team", 3).name), "a crowded list still yields a fresh name");

// The flag the glow reads is the roll itself — one in five, not the 8.6% a
// second hidden draw produced.
let playful = 0;
let fortyTwo = 0;
const N = 20000;
for (let i = 0; i < N; i++) {
  const s = suggestName([], "team", i);
  if (s.playful) playful++;
  if (s.name.endsWith(FORTY_TWO)) {
    fortyTwo++;
    ok(s.flourish != null, "a ㊷ roll always plays a flourish");
  } else ok((s.flourish === "glow") === s.playful, "an ordinary roll glows exactly when playful");
}
const rate = playful / N;
ok(rate > 0.18 && rate < 0.22, `playful rate ${rate.toFixed(4)} should be ~0.2`);
const rate42 = fortyTwo / N;
ok(rate42 > 0.02 && rate42 < 0.04, `㊷ rate ${rate42.toFixed(4)} should be ~0.03`);

// Each kind rolls its own words: a plain roll ends in one of that kind's nouns.
const KINDS: NameKind[] = [
  "team",
  "group",
  "filter",
  "config",
  "routine",
  "tag",
  "enemy",
  "condition",
];
for (const kind of KINDS) {
  const nouns = [...NAME_LISTS[`${kind}.plain`]!, ...NAME_LISTS[`${kind}.fun`]!];
  for (let i = 0; i < 300; i++) {
    const s = suggestName([], kind, i);
    ok(blockedReason(s.name) == null, `${kind} rolled a blocked name: ${s.name}`);
    if (!s.playful && !s.name.endsWith(FORTY_TWO))
      ok(
        nouns.some((n) => s.name.endsWith(` ${n}`)),
        `${kind}: "${s.name}" ends in none of its nouns`,
      );
  }
}

// The safety filter: no list holds a banned word, and it catches the
// phrases two harmless words can spell.
for (const [list, words] of Object.entries(NAME_LISTS))
  for (const w of words) ok(blockedReason(w) == null, `${list} holds "${w}" (${blockedReason(w)})`);
for (const bad of [
  "Storm Division",
  "Iron March",
  "Grand Dragon Wardens",
  "Pale Kin",
  "Crystal Night Shift",
])
  ok(blockedReason(bad) != null, `the filter lets "${bad}" through`);
ok(blockedReason("Crossroads Wardens") == null, "whole words only: crossroads is not cross");

// copyName: the suffix comes from the template, never stacks, and counts up
// past every taken name.
const t: TranslateFn = (key, params) => translate("en-US", key, params);
ok(copyName(t, "Arena", ["Arena"]) === "Arena (copy)", "first copy is plain");
ok(copyName(t, "Arena", ["Arena", "Arena (copy)"]) === "Arena (copy 2)", "second copy counts");
ok(
  copyName(t, "Arena (copy)", ["Arena", "Arena (copy)"]) === "Arena (copy 2)",
  "cloning a copy never stacks",
);
ok(copyName(t, "Arena (copy 2)", ["Arena (copy 2)"]) === "Arena (copy)", "a freed slot is reused");
// An ALREADY stacked name (written before the suffix was stripped at all)
// unwinds completely rather than growing another level.
ok(
  copyName(t, "Arena (copy) (copy)", ["Arena (copy) (copy)"]) === "Arena (copy)",
  "a stacked suffix unwinds completely",
);
ok(
  copyName(t, "Arena (copy 2) (copy)", ["Arena (copy 2) (copy)"]) === "Arena (copy)",
  "a mixed stack unwinds completely",
);
ok(
  copyName(t, "A (b) [c]", ["A (b) [c]"]) === "A (b) [c] (copy)",
  "regex characters in a name are literal",
);

console.log(`nameGen ok — playful rate ${rate.toFixed(4)}`);

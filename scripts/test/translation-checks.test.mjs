// A translated string against its English one (scripts/lib/translation-checks.mjs).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import {
  checkString,
  guideBoldDiff,
  labelNames,
  languageRules,
} from "../lib/translation-checks.mjs";

const RULES = `
| Say | For | de-DE |
| --- | --- | --- |
| battle | one combat | Kampf |

| Never (de-DE) | Say instead (de-DE) |
| --- | --- |
| abspielen, /\\bman kann\\b/ | spielen |

| Abbreviation | Means |
| --- | --- |
| HP | stat |

| Abbreviation (de-DE) | Means |
| --- | --- |
| LP, K.o. | stat, knock-out |

| Same as English (de-DE) |
| --- |
| OK |

| Limit | Value |
| --- | --- |
| Words per sentence | 5 |

| Limit (de-DE) | Value |
| --- | --- |
| Length ratio for a label | 1.4 |
| Length ratio otherwise | 1.6 |
| Shortest English counted for a ratio | 4 |
`;
const rules = languageRules(RULES, "de-DE");
const run = (en, tr, key = "a.b") => checkString({ key, en, tr, lang: "de-DE", rules });

test("a faithful translation passes", () => {
  assert.deepEqual(run("Click “{stop}” · {n} battles.", "Klicke auf “{stop}” · {n} Kämpfe."), {
    errors: [],
    warnings: [],
  });
});

test("placeholders, control marks, quotes and lines must match", () => {
  assert.match(run("{n} battles", "Kämpfe").errors.join(), /placeholders/);
  assert.match(run("Click “{stop}”.", "Klicke auf „{stop}“.").errors.join(), /control marks/);
  assert.match(run('Delete "{name}"?', "{name} löschen?").errors.join(), /straight quotes/);
  assert.match(run("One.\nTwo.", "Eins. Zwei.").errors.join(), /lines/);
});

test("the blue “…” mark survives translation", () => {
  const names = labelNames(new Map([["x.exact", "Exact"]]), new Map([["x.exact", "Genau"]]));
  const mark = (en, tr) => checkString({ key: "a.b", en, tr, lang: "de-DE", rules, names }).errors;
  assert.deepEqual(mark("Pick “Exact”.", "Wähle “Genau”."), []);
  assert.match(mark("Pick “Exact”.", "Wähle “Exact”.").join(), /de-DE label “Genau”/);
  assert.match(mark("Pick “Exact”.", "Wähle Genau.").join(), /0 “…” marks, English has 1/);
  assert.match(mark("Pick it.", "Wähle “es”.").join(), /1 “…” marks, English has 0/);
  assert.match(mark("Pick “{x}”.", "Wähle “{x}.").join(), /unbalanced/);
  assert.match(mark("Say “so”.", "Sag „so“.").join(), /„ ‚ » «/);
  assert.match(mark("Say “so”.", "Sag »so«.").join(), /„ ‚ » «/);
});

test("the translated guide bolds what English bolds", () => {
  const en = new Map([
    ["nav.home", "Home"],
    ["b.stop", "When you click “{stop}”"],
  ]);
  const de = new Map([
    ["nav.home", "Start"],
    ["b.stop", "Wenn du auf “{stop}” klickst"],
  ]);
  const diff = (e, d) => guideBoldDiff(e, d, en, de);
  const EN = "# A\nOpen **Home**.\n## B\n**When you click “Stop”** it ends.\n";
  assert.deepEqual(
    diff(EN, "# A\nÖffne **Start**.\n## B\n**Wenn du auf “Stopp” klickst** endet es.\n"),
    [],
  );
  assert.match(
    diff(EN, "# A\nÖffne Start.\n## B\n**Wenn du auf “Stopp” klickst**\n").join(),
    /English bolds "Home"/,
  );
  assert.match(
    diff(EN, "# A\nÖffne **Home**.\n## B\n**Wenn du auf “Stopp” klickst**\n").join(),
    /bold "Home" has no English bold/,
  );
  assert.match(
    diff(EN, "# A\nÖffne **Start**.\n## B\nWenn du auf “Stopp” klickst\n").join(),
    /English bolds "When you click/,
  );
});

test("banned words, address, upper case and limits fail", () => {
  assert.match(run("Play it.", "Abspielen.").errors.join(), /abspielen/);
  assert.match(run("You can.", "Man kann.").errors.join(), /man kann/);
  assert.match(run("Pick one.", "Wählen Sie einen.").errors.join(), /formal address/);
  assert.match(run("Go.", "Los!").errors.join(), /exclamation/);
  assert.match(run("HP left", "XYZ übrig").errors.join(), /upper-case "XYZ"/);
  assert.deepEqual(run("HP and KO", "LP und K.o.").errors, []);
  assert.match(run("One two.", "Eins zwei drei vier fünf sechs.").errors.join(), /6 words/);
  assert.match(run("One.", "Eins. Zwei.").errors.join(), /more sentences/);
});

test("soft findings warn", () => {
  assert.match(run("A · B", "A B").warnings.join(), /"·"/);
  assert.match(run("Save it", "Speichere es jetzt sofort").warnings.join(), /as long as English/);
  assert.match(run("Delete all", "Delete all").warnings.join(), /same as English/);
  assert.deepEqual(run("OK", "OK").warnings, []);
  assert.match(run("{name} wins.", "{name} gewinnt, weil sie stark ist.").warnings.join(), /"sie"/);
  assert.match(run("One battle.", "Ein Spiel.").warnings.join(), /"Kampf"/);
});

test("the rule file's German tables parse", () => {
  const md = readFileSync(join(import.meta.dirname, "..", "..", "docs", "wording.md"), "utf8");
  const de = languageRules(md, "de-DE");
  assert.ok(de.never.length > 10, "the Never (de-DE) table");
  assert.ok(de.abbreviations.has("LP") && de.englishAbbreviations.has("HP"));
  assert.ok(de.glossary.some(([e, t]) => e === "tag" && t === "Markierung"));
  assert.ok(de.glossary.some(([e, t]) => e === "Doom Tower" && t === "Turm des Verderbens"));
  assert.equal(de.limits["Length ratio for a label"], 1.4);
});

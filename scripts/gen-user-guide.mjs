#!/usr/bin/env node
// The user guide (userDocs/README.md), built from the in-app help so a page is
// explained ONCE: its manual behind the "?" (src/manuals/, words in the
// catalog under `manual.`). docs/user-guide.md holds what no manual covers
// (first start, Settings, backups …) and a line
//
//   <!-- manual: farm -->
//
// where a page's manual goes. A manual's tab becomes a `###`, its section's
// heading a `####`, its paragraphs a list with every control's name in bold.
//
//   node scripts/gen-user-guide.mjs               rewrite userDocs/README.md
//   node scripts/gen-user-guide.mjs --check       fail if it is stale (build gate)
//   node scripts/gen-user-guide.mjs --print farm  one manual as the guide shows it
//   node scripts/gen-user-guide.mjs --print farm de-DE   … in a translated guide
//
// The guide is whole and plain on purpose, with no marker in it: the About
// dialog, the installer (README.txt) and GitHub all show this one file.
//
// A translated guide is the same build in another language: its source
// docs/user-guide.<lang>.md beside the English one, its manuals in that
// language's catalog, out to userDocs/README.<lang>.md (the About dialog
// picks it by the app's language). It is built only once its source exists,
// it keeps the English skeleton (the same headings and manual markers in the
// same order), and it is refused while a manual it shows still has a string
// in English: a guide is never half one language.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { appModules, ROOT } from "./app-modules.mjs";
import { catalogEntries } from "./lib/catalog.mjs";
import { fillGuide, manualMarkdown, skeleton, skeletonDiff } from "./lib/user-guide.mjs";

/** Every guide: English, then a translation per catalog that has a source. */
const GUIDES = [
  { lang: "en-US", source: "docs/user-guide.md", out: "userDocs/README.md" },
  { lang: "de-DE", source: "docs/user-guide.de.md", out: "userDocs/README.de.md" },
];

/** Two champions for the battle plan's manual: it shows its examples with the
 *  team's own, and its words are the same for any two. */
const kit = (first) => [
  { type_id: first, name: "", cooldown: 0, side: "enemy" },
  { type_id: first + 1, name: "", cooldown: 3, side: "enemy" },
];
const MEMBERS = [
  { type_id: 10, name: "", kit: kit(101) },
  { type_id: 20, name: "", kit: kit(201) },
];

/** Every manual by the name the source calls it: FARM_MANUAL is `farm`, in
 *  each language, with the catalog keys each language read. */
async function readManuals(langs) {
  const app = await appModules();
  try {
    const pages = await app.load("src/pageManuals.ts");
    const { manualTabs } = await app.load("src/planManualExamples.ts");
    const { sayParts } = await app.load("src/pageManual.tsx");
    const { translate } = await app.load("src/i18n/index.tsx");
    const tabsOf = Object.fromEntries(
      Object.entries(pages).map(([name, manual]) => [
        name.replace(/_MANUAL$/, "").toLowerCase(),
        manual.tabs,
      ]),
    );
    tabsOf.plan = manualTabs(...MEMBERS).map((tab) => ({
      label: tab.label,
      groups: tab.sections.map((s) => ({
        heading: "example" in s ? s.example.title : s.title,
        lines: s.lines,
      })),
    }));
    const out = {};
    for (const lang of langs) {
      const used = new Set();
      const t = (key, params) => (used.add(key), translate(lang, key, params));
      const say = (line, bold) =>
        sayParts(t, line)
          .map((p) => (typeof p === "string" ? p : bold ? `**${p.name}**` : p.name))
          .join("");
      const manuals = Object.fromEntries(
        Object.entries(tabsOf).map(([name, tabs]) => [name, manualMarkdown(tabs, say)]),
      );
      out[lang] = { manuals, used };
    }
    return out;
  } finally {
    await app.close();
  }
}

const read = (p) => readFileSync(join(ROOT, p), "utf8");
const guides = GUIDES.filter((g) => g.lang === "en-US" || existsSync(join(ROOT, g.source)));
for (const g of GUIDES)
  if (!guides.includes(g) && existsSync(join(ROOT, g.out))) {
    console.error(`gen:guide: ${g.out} has no source — write ${g.source}, or delete it.`);
    process.exit(1);
  }
const rendered = await readManuals(GUIDES.map((g) => g.lang));
const printAt = process.argv.indexOf("--print");
if (printAt >= 0) {
  const name = process.argv[printAt + 1];
  const lang = process.argv[printAt + 2] ?? "en-US";
  const manuals = rendered[lang]?.manuals ?? {};
  if (!(name in manuals)) {
    console.error(`gen:guide: no manual "${name}". There are: ${Object.keys(manuals).join(", ")}`);
    process.exit(1);
  }
  console.log(manuals[name]);
  process.exit(0);
}
const englishSkeleton = skeleton(read(GUIDES[0].source));
let failed = false;
for (const g of guides) {
  const source = read(g.source);
  const { manuals, used } = rendered[g.lang];
  if (g.lang !== "en-US") {
    const drift = skeletonDiff(englishSkeleton, skeleton(source));
    const own = new Set(
      catalogEntries(join(ROOT, "src", "i18n", "catalogs", `${g.lang}.ts`)).map((e) => e.key),
    );
    const english = [...used].filter((k) => !own.has(k));
    if (drift || english.length > 0) {
      if (drift) console.error(`gen:guide: ${g.source} left the English skeleton at ${drift}.`);
      if (english.length > 0)
        console.error(
          `gen:guide: ${g.out} would mix languages — ${english.length} strings its manuals show ` +
            `are not in ${g.lang}.ts yet, e.g. ${english.slice(0, 5).join(", ")}.`,
        );
      failed = true;
      continue;
    }
  }
  const guide = fillGuide(source, manuals);
  if (!process.argv.includes("--check")) {
    writeFileSync(join(ROOT, g.out), guide);
    console.log(`gen:guide: wrote ${g.out}`);
  } else if (!existsSync(join(ROOT, g.out)) || read(g.out) !== guide) {
    console.error(
      `check:guide: ${g.out} is stale or was edited by hand.\n` +
        `Edit ${g.source} or the page's manual (src/manuals/), then run \`npm run gen:guide\`.`,
    );
    failed = true;
  } else {
    console.log(`check:guide: ${g.out} matches the manuals.`);
  }
}
if (failed) process.exit(1);

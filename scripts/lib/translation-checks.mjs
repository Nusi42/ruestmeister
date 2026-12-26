// A translated catalog string held to its English one (docs/wording.md,
// "Translations"). Pure, so scripts/test/translation-checks.test.mjs can hold
// it; scripts/check-translation.mjs reads the files and reports.
//
// Every language rule comes from the rule file: a table whose header carries
// the language code in brackets ("Never (de-DE)") and the glossary's language
// column. A new language adds its tables there; nothing here names German.

import { boldNames, esc, pluralOther, splitEntries, tablesOf } from "./wording-keys.mjs";

const SYMBOLS = ["·", "—", "…", "≈", "★", "→"];
// The address rules are the one per-language part that is grammar, not a
// word list; a language without an entry has none checked.
const ADDRESS = {
  "de-DE": [
    {
      re: /(?<![.?!:]\s|^|\n|“|„)\b(Sie|Ihnen|Ihre[mnrs]?)\b/,
      what: 'formal address ("Sie", "Ihnen", "Ihr") — the app says du',
    },
    { re: /!/, what: 'an exclamation mark — the app never shouts ("!")' },
  ],
};
// Pronouns that would give a champion a gender, by language.
const PRONOUNS = { "de-DE": /\b(sie|er|ihn|ihm|ihr|ihre[mnrs]?|sein|seine[mnrs]?)\b/i };
const CHAMPION_SLOT = /\{(name|champion|who|hero)\}/;

const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const controlMarks = (s) => [...s.matchAll(/“\{(\w+)\}”/g)].map((m) => m[1]).sort();
/** What each “…” mark holds — the text hoverMarks draws in blue. */
const marksOf = (s) => [...s.matchAll(/“([^“”]*)”/g)].map((m) => m[1]);
/** Quotes the blue mark does not read: German, guillemets, single low-9. */
const FOREIGN_QUOTES = /[„‚»«]/;
const count = (s, sub) => s.split(sub).length - 1;
const sameList = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

/** The rules for one language, read from the rule file's text. */
export function languageRules(markdown, lang) {
  const tables = tablesOf(markdown);
  const col = (t, name) => t.header.find((h) => h === `${name} (${lang})`);
  const out = {
    never: [],
    abbreviations: new Set(),
    englishAbbreviations: new Set(),
    glossary: [],
    same: new Set(),
    limits: {},
    englishLimits: {},
  };
  for (const t of tables) {
    const never = col(t, "Never");
    if (never)
      for (const row of t.rows)
        for (const entry of splitEntries(row[never])) {
          if (!entry) continue;
          const m = entry.match(/^\/(.+)\/$/);
          out.never.push({
            text: entry,
            re: m
              ? new RegExp(m[1], "i")
              : new RegExp(`(?<![\\p{L}-])${esc(entry)}(?![\\p{L}-])`, "iu"),
          });
        }
    const abbr = col(t, "Abbreviation");
    if (abbr)
      for (const row of t.rows)
        // An entry of several words (GIVE UP) allows each of them.
        for (const a of row[abbr].split(/[,\s]+/)) if (a) out.abbreviations.add(a);
    if (t.header.includes("Abbreviation"))
      for (const row of t.rows)
        for (const a of row.Abbreviation.split(/[,\s]+/)) if (a) out.englishAbbreviations.add(a);
    const same = col(t, "Same as English");
    if (same)
      for (const row of t.rows) for (const w of row[same].split(",")) out.same.add(w.trim());
    const limit = col(t, "Limit");
    if (limit) for (const row of t.rows) out.limits[row[limit]] = Number(row.Value);
    if (t.header.includes("Limit"))
      for (const row of t.rows) out.englishLimits[row.Limit] = Number(row.Value);
    const game = col(t, "Game name");
    if (t.header.includes("Say") && t.header.includes(lang)) addPairs(out.glossary, t, "Say", lang);
    if (game) addPairs(out.glossary, t, game, "Client");
  }
  return out;
}

function addPairs(into, table, from, to) {
  for (const row of table.rows) {
    const en = row[from].split(",").map((s) => s.trim());
    const tr = row[to].split(",").map((s) => s.replace(/\(.*\)/, "").trim());
    if (en.length !== tr.length) continue; // a row of unequal lists says one thing twice
    en.forEach((e, i) => e && tr[i] && into.push([e, tr[i]]));
  }
}

/** Short words a translation writes with a period that ends no sentence
 *  ("max. LP", "z. B.", "3 Mio."). */
const ABBREVIATED =
  /(?:^|[\s(])(?:max|min|mio|tsd|lv|nr|ca|bzw|usw|inkl|ggf|evtl|vs|geschw|std|sek|z|b|d|h|u|a|s)\.$/i;
const sentencesOf = (s) =>
  s
    .split(/(?<=[.!?])\s+/)
    .reduce((out, part) => {
      if (out.length && ABBREVIATED.test(out[out.length - 1])) out[out.length - 1] += ` ${part}`;
      else out.push(part);
      return out;
    }, [])
    .map((x) => x.trim())
    .filter(Boolean);
const words = (s) => s.split(/\s+/).filter((w) => /[\p{L}0-9]/u.test(w)).length;

/** A word's stem, enough to match its inflections: umlauts folded, so
 *  "Kampf" finds "Kämpfe", and a long word's last two letters dropped. */
const fold = (w) => w.toLowerCase().replace(/ä/g, "a").replace(/ö/g, "o").replace(/ü/g, "u");
const stem = (w) => fold(w.length > 5 ? w.slice(0, w.length - 2) : w);

/**
 * One translated string against its English one.
 * `names` maps an English catalog value to its translations (`labelNames`).
 * @param {{key: string, en: string, tr: string, lang: string, rules: ReturnType<typeof languageRules>,
 *   hover?: RegExp, names?: Map<string, Set<string>>}} a
 * @returns {{errors: string[], warnings: string[]}}
 */
export function checkString({ key, en: enRaw, tr: trRaw, lang, rules, hover = /Tip$/, names }) {
  // Each language writes its own plural forms (rule 8); the checks read the
  // words a user sees.
  const en = pluralOther(enRaw);
  const tr = pluralOther(trRaw);
  const errors = [];
  const warnings = [];
  if (!sameList(placeholders(en), placeholders(tr)))
    errors.push(`placeholders {${placeholders(en)}} in English, {${placeholders(tr)}} here`);
  if (!sameList(controlMarks(en), controlMarks(tr)))
    errors.push(
      `control marks “{…}” differ: English “${controlMarks(en)}”, here “${controlMarks(tr)}”`,
    );
  // The blue mark (hoverMarks, src/components.tsx) is “…” and nothing else:
  // a lost, extra or unbalanced mark, or a „…“, breaks it.
  if (FOREIGN_QUOTES.test(tr))
    errors.push("„ ‚ » « — a mark is “…” (U+201C U+201D), as in English");
  if (!/^[^“”]*(“[^“”]*”[^“”]*)*$/.test(tr)) errors.push("unbalanced “ ” marks");
  else if (marksOf(en).length !== marksOf(tr).length)
    errors.push(`${marksOf(tr).length} “…” marks, English has ${marksOf(en).length}`);
  // A control's label English quotes as typed (“Exact”) is quoted here as
  // this language's label of the same key (“Genau”).
  for (const m of marksOf(en)) {
    const want = names?.get(m);
    if (want && !marksOf(tr).some((x) => want.has(x)))
      errors.push(`English marks “${m}” — mark its ${lang} label “${[...want].join("” or “")}”`);
  }
  if (count(en, '"') !== count(tr, '"')) errors.push('straight quotes "…" differ from English');
  if (count(en, "\n") !== count(tr, "\n"))
    errors.push(
      `${count(tr, "\n") + 1} lines, English has ${count(en, "\n") + 1} — keep the \\n structure`,
    );
  const plain = tr.replace(/\{\w+\}/g, " ");
  for (const n of rules.never)
    if (n.re.test(plain)) errors.push(`"${n.text}" is never said (Never (${lang}))`);
  for (const a of ADDRESS[lang] ?? []) if (a.re.test(plain)) errors.push(a.what);
  for (const m of plain.matchAll(/(?<![\p{L}.])(\p{Lu}[\p{Lu}.-]*\p{Lu}\.?)(?![\p{L}])/gu)) {
    const w = m[1];
    if (
      !rules.abbreviations.has(w) &&
      !rules.abbreviations.has(w.replace(/\.$/, "")) &&
      !rules.englishAbbreviations.has(w.replace(/\.$/, ""))
    )
      errors.push(`upper-case "${w}" is in neither abbreviation table`);
  }
  // The English limits, in words: a translation may be shorter, never longer.
  const L = rules.englishLimits;
  const manual = key.startsWith("manual.");
  const wordLimit = manual ? L["Words per sentence in a manual"] : L["Words per sentence"];
  for (const s of sentencesOf(plain))
    if (wordLimit && words(s) > wordLimit)
      errors.push(`${words(s)} words in one sentence (limit ${wordLimit})`);
  // German splits rather than joins: a translation may use more sentences
  // than English, up to the string's own limit (or English's count, where
  // English already has more).
  const sentenceLimit = Math.max(
    sentencesOf(en.replace(/\{\w+\}/g, " ")).length,
    (manual ? L["Sentences per manual string"] : L["Sentences per catalog string"]) ?? 0,
  );
  if (sentencesOf(plain).length > sentenceLimit)
    errors.push(`more sentences than the limit (${sentenceLimit})`);
  if (hover.test(key) && L["Words per hover"] && words(plain) > L["Words per hover"])
    errors.push(`${words(plain)} words in a hover (limit ${L["Words per hover"]})`);

  for (const s of SYMBOLS)
    if (count(en, s) !== count(tr, s))
      warnings.push(`"${s}" ${count(en, s)}× in English, ${count(tr, s)}× here`);
  const shortest = rules.limits["Shortest English counted for a ratio"] ?? 8;
  if (en.length >= shortest) {
    const label = !/[.?!:]$/.test(en.trim()) && words(en) <= 4;
    const limit = rules.limits[label ? "Length ratio for a label" : "Length ratio otherwise"];
    const ratio = tr.length / en.length;
    if (limit && ratio > limit)
      warnings.push(
        `${ratio.toFixed(2)}× as long as English (${label ? "label" : "text"} limit ${limit})`,
      );
  }
  const englishWords = en.replace(/\{\w+\}/g, " ");
  if (tr === en && /[a-z]{3,}/.test(englishWords) && !rules.same.has(en.trim()))
    warnings.push(`same as English — untranslated? (or list it under Same as English (${lang}))`);
  const pronoun = PRONOUNS[lang];
  if (pronoun) {
    const after = tr.split(CHAMPION_SLOT).slice(2); // text after a champion slot
    for (let i = 0; i < after.length; i += 2) {
      const next = after[i].split(/\s+/).filter(Boolean).slice(0, 5).join(" ");
      const m = next.match(pronoun);
      if (m)
        warnings.push(
          `"${m[0]}" right after a champion's slot — repeat the slot or say "der Champion"`,
        );
    }
  }
  // Longest terms first, each match masked, so "turn off" is not read as "turn".
  let masked = englishWords;
  const seen = new Set();
  for (const [e, t] of [...rules.glossary].sort((a, b) => b[0].length - a[0].length)) {
    const enRe = new RegExp(`(?<![\\w-])${esc(e)}s?(?![\\w-])`, "gi");
    if (!enRe.test(masked) || seen.has(e.toLowerCase())) continue;
    seen.add(e.toLowerCase());
    masked = masked.replace(enRe, " ");
    const want = t.split(/\s+/).map(stem);
    if (!want.some((w) => fold(tr).includes(w)))
      warnings.push(`English says "${e}" — the ${lang} word is "${t}"`);
  }
  return { errors, warnings };
}

/** Every English catalog value to the values its keys have in the
 *  translation (English where a key has none yet: that is what shows). */
export function labelNames(english, translated) {
  const out = new Map();
  for (const [key, en] of english) {
    if (!out.has(en)) out.set(en, new Set());
    out.get(en).add(translated.get(key) ?? en);
  }
  return out;
}

/** A label holding “{slot}” marks as a doc writes it, the slot filled. */
const filledRe = (v) =>
  new RegExp(
    `^${v
      .split(/“\{\w+\}”/)
      .map(esc)
      .join("“[^”]+”")}$`,
  );

/**
 * The translated guide bolds what the English one bolds, section by section
 * (the skeleton is the same, gen:guide holds it): each English bold has a
 * bold here that is the same key's translation. A bold that fills a quoted
 * slot (**When you click “Stop”**) matches its key's translated template.
 * @param {string} enDoc @param {string} trDoc
 * @param {Map<string, string>} english key → English value
 * @param {Map<string, string>} translated key → translated value
 * @returns {string[]} one line per English bold missing here, or bold here English lacks
 */
export function guideBoldDiff(enDoc, trDoc, english, translated) {
  const names = labelNames(english, translated);
  const templates = [...english]
    .filter(([, v]) => /“\{\w+\}”/.test(v) && !/[{}]/.test(v.replace(/“\{\w+\}”/g, "")))
    .map(([k, v]) => [filledRe(v), filledRe(translated.get(k) ?? v)]);
  const accepts = (name) => {
    const want = names.get(name);
    if (want) return (x) => want.has(x);
    const t = templates.filter(([re]) => re.test(name)).map(([, tr]) => tr);
    return t.length ? (x) => t.some((re) => re.test(x)) : (x) => x === name;
  };
  const sections = (d) => d.split(/^(?=#{1,6} )/m);
  const en = sections(enDoc);
  const tr = sections(trDoc);
  const out = [];
  en.forEach((section, i) => {
    const head = section.split("\n")[0];
    const left = [...boldNames(tr[i] ?? "")].map((b) => b.name);
    for (const { name } of boldNames(section)) {
      const at = left.findIndex(accepts(name));
      if (at < 0) out.push(`${head}: English bolds "${name}", this guide has no bold for it`);
      else left.splice(at, 1);
    }
    for (const name of left) out.push(`${head}: bold "${name}" has no English bold`);
  });
  return out;
}

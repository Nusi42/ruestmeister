// Which catalog keys are which kind of text, and the rule-21 quote check.
// Shared by scripts/check-wording.mjs and its self-test. The suffix lists are
// read from docs/wording.md (the ONE rule file), never typed here.

/** `Tip` -> `(?:\.t|T)ip` so a bare last segment ("liveRoles.tip") counts as
 *  well as a suffix ("liveDraft.orderTip"); a trailing "…" lets a longer key
 *  name follow ("Point…" -> pointPlace, pointBoundMax). */
function suffixRe(list) {
  return new RegExp(
    `(${list
      .split(/,\s*|\s+or\s+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => {
        const tail = s.endsWith("…");
        const w = tail ? s.slice(0, -1) : s;
        return `(?:\\.${w[0].toLowerCase()}|${w[0]})${w.slice(1)}${tail ? "[A-Z]\\w*" : ""}`;
      })
      .join("|")})$`,
  );
}

/** Both key classes from the rule file's text, or an error string.
 *  hover: length limits AND rule 21. explain: rule 21 only. */
export function keyClasses(rules) {
  const flat = rules.replace(/\s+/g, " ");
  const hover = flat.match(/keys ending in ([^)]+)\)/)?.[1];
  const explain = flat.match(/explanation keys? \(ending in ([^)]+)\)/)?.[1];
  if (!hover) return { error: "no longer lists the hover key suffixes" };
  if (!explain)
    return {
      error: 'no longer lists the explanation key suffixes ("explanation keys (ending in …)")',
    };
  return { hover: suffixRe(hover), explain: suffixRe(explain) };
}

/** Rule 6: which keys may start lowercase, from the rule file's text
 *  ("a key whose name ends in …; a key in the areas …"), or an error
 *  string. Returns a predicate over catalog keys. */
export function lowercaseKeys(rules) {
  const flat = rules.replace(/\s+/g, " ");
  const m = flat.match(/a key whose name ends in ([^;]+); a key in the areas (.+?)\.(?= [A-Z])/);
  if (!m)
    return {
      error:
        'no longer lists the keys that may start lowercase ("a key whose name ends in …; a key in the areas …")',
    };
  const suffix = suffixRe(m[1]);
  const areas = m[2]
    .split(/,\s*|\s+or\s+/)
    .map((a) => a.trim() + ".")
    .filter((a) => a.length > 1);
  return { may: (key) => suffix.test(key) || areas.some((a) => key.startsWith(a)) };
}

/** Rule 6: the string's first word is all lowercase ("none", "until …"), so
 *  it reads as the middle of a sentence. "eHP" and "{slot} …" do not count. */
export function startsLowercase(text) {
  const word = text.match(/^[^\s{}·—:,.…()]+/)?.[0];
  return !!word && /^[a-z]/.test(word) && word === word.toLowerCase();
}

/** Rule 8: each `{count|one:piece|other:pieces}` as its `other` form, so a
 *  check reads the words a user sees ("3 pieces") instead of the syntax. */
export const pluralOther = (text) =>
  text.replace(/\{\w+\|([^{}]*)\}/g, (_, forms) => {
    const other = forms.split("|").find((f) => f.startsWith("other:"));
    return other ? other.slice("other:".length) : " ";
  });

/** Rule 8, the cheap half: a count (`{count}`, `{n}`, `{total}`, or a
 *  placeholder named for its noun, `{points} points`) before a plural noun
 *  — one word between at most — with no plural form. A verb right after a
 *  count is a control's name doing something (`{tick} ticks`), so a manual's
 *  string is not read, and "is", "has", "was" never count. Returns the
 *  phrases found. */
export function bareCountedPlurals(text) {
  const plain = text.replace(/\{\w+\|[^{}]*\}/g, "§");
  return (
    [...plain.matchAll(/\{(\w+)\}((?: [a-z-]+)?) ([a-z]+s)\b/g)]
      .filter(([, name, , noun]) => /^(count|n|total)$/.test(name) || name === noun)
      // A word that starts another phrase ("the {count} your rules sell").
      .filter(
        ([, , gap]) => !/^ (your|their|our|as|of|in|for|to|from|with|and|or|the|a|an)$/.test(gap),
      )
      .filter(([, , , noun]) => !/^(is|has|was|as|this|its|does|goes)$/.test(noun))
      .map((m) => m[0])
  );
}

/** `// wording-allow: <reason>` on the line above a catalog key (1-based
 *  `line`) exempts that key from every per-key rule. */
export const allowedAbove = (lines, line) => /\/\/\s*wording-allow:/.test(lines[line - 2] ?? "");

/** Rule 21 for one string: every curly-quoted run must be one `{slot}`, so a
 *  rename of the control reaches the text. Returns the typed names. */
export function typedQuotes(text) {
  return [...text.matchAll(/“([^”]*)”/g)].map((m) => m[1]).filter((n) => !/^\{\w+\}$/.test(n));
}

/** Slots that only ever hold a NAME (marked by its style, never quoted). A
 *  slot that may hold a control's label (`team`, `enemy`, `tag`, `filter`)
 *  is not listed: its curly quotes are the control mark. */
const NAME_SLOTS = new Set([
  "name",
  "names",
  "preset",
  "champion",
  "skill",
  "boss",
  "member",
  "who",
]);

/** Rule 21: a NAME is marked by its style (`markName`), never by quotes.
 *  Returns the quoted runs that hold a name slot: any straight-quoted slot,
 *  or a curly-quoted one from NAME_SLOTS. */
export function quotedNames(text) {
  const runs = [...text.matchAll(/"([^"]*)"/g)].map((m) => [m[1], true]);
  for (const m of text.matchAll(/“([^”]*)”/g)) runs.push([m[1], false]);
  return runs
    .filter(([run, straight]) => {
      const slots = [...run.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
      return straight ? slots.length > 0 : slots.some((s) => NAME_SLOTS.has(s));
    })
    .map(([run]) => run);
}

// ---------------------------------------------------------------------------
// Rule 21, unmarked names: a hover that writes a control's label in plain
// words instead of “{slot}”.
// ---------------------------------------------------------------------------

/** A key passed to `t`: `"a.b"`, or a template `\`a.b.${x}\`` whose fixed
 *  part names a family of keys, kept as `a.b.*` (one per mode, aim, kind). */
const T_KEY = String.raw`t\(\s*["\`]([\w.]*\w)(\.\$\{[^}]*\})?["\`]`;
const keyOf = (key, family) => (family ? `${key}.*` : key);

/** Where the sources hand a catalog key to a control as its NAME: the
 *  `label`, `title` or `heading` of a component (`label={t("k")}`, or
 *  `label: t("k")` in a table of tabs or rows), and the text of a `Button`
 *  or `Tab`. A regex, not a parse, so the hook stays fast. */
const LABEL_SITE = new RegExp(
  String.raw`\b(?:label|title|heading)(?:=\{|:\s*)${T_KEY}|<(?:Button|Tab|MenuItem|ToggleButton)\b[^>]*>\s*\{${T_KEY}`,
  "g",
);

/** A label handed over as a FUNCTION (`label={auraName}`,
 *  `label={(id) => nameOf(id)}`): its keys are read from the function's own
 *  text, through the small helpers it calls. */
const LABEL_FN_SITE = /\blabel=\{(?=\s*(?:\(|[A-Za-z_$][\w$]*\s*\}))/g;

/** A label given as an expression: `label={…}` or `label: …` in a table. */
const LABEL_EXPR_SITE = /\b(?:label|title|heading)(?:(=)\{|:\s*)/g;

/** A page manual's bold slots and the keys it lists under `elsewhere`. */
const MANUAL_SLOTS = /\[\s*"manual\.[\w.]+",\s*\{([^}]*)\}|\belsewhere:\s*\[([^\]]*)\]/g;

/** The expression that starts at `from`, up to its comma or closing bracket. */
function exprAt(text, from) {
  let depth = 0;
  for (let i = from; i < text.length && i < from + LABEL_FN_MAX + 1; i++) {
    const c = text[i];
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c) && depth-- === 0) return text.slice(from, i);
    else if (c === "," && depth === 0) return text.slice(from, i);
  }
  return text.slice(from, from + LABEL_FN_MAX + 1);
}

/** The keys a piece of code passes to `t`. */
const tKeys = (code) =>
  [...code.matchAll(new RegExp(String.raw`\b${T_KEY}`, "g"))].map((m) => keyOf(m[1], m[2]));

/** The text between the bracket at `open` and its match. */
function balanced(text, open) {
  const close = { "{": "}", "(": ")" }[text[open]];
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === text[open]) depth++;
    else if (text[i] === close && --depth === 0) return text.slice(open + 1, i);
  }
  return text.slice(open + 1);
}

/** A helper this short is a name lookup; a longer one is a component or a
 *  routine, whose strings are not a label. */
const LABEL_FN_MAX = 300;

/** Every small function the sources define, by name: `function f(…) {…}`,
 *  or `const f = (…) => …` to the end of its line. */
function smallFunctions(sources) {
  const defs = new Map();
  for (const text of sources) {
    for (const m of text.matchAll(/\bfunction\s+([\w$]+)\s*(?:<[^>]*>)?\(/g)) {
      const params = m.index + m[0].length - 1;
      let body = text.indexOf("{", params + balanced(text, params).length + 2);
      // A brace in type position (`): { n: number } {`) is a return type's
      // object literal, not the body: step over it.
      while (body >= 0 && /[:|&<,(]\s*$/.test(text.slice(params, body)))
        body = text.indexOf("{", body + balanced(text, body).length + 2);
      if (body < 0) continue;
      const code = balanced(text, body);
      if (code.length <= LABEL_FN_MAX) defs.set(m[1], code);
    }
    for (const m of text.matchAll(/\bconst\s+([\w$]+)\s*=\s*\([^)]*\)(?:\s*:[^=]+)?\s*=>(.*)/g))
      if (m[2].length <= LABEL_FN_MAX) defs.set(m[1], m[2]);
  }
  return defs;
}

/** The keys a label function can return: its own `t` calls and those of
 *  the small helpers it names, a few hops deep. */
function labelFnKeys(code, defs, seen = new Set(), depth = 0) {
  const keys = tKeys(code);
  if (depth > 3) return keys;
  for (const [name] of code.matchAll(/\b[A-Za-z_$][\w$]*\b/g)) {
    if (seen.has(name) || !defs.has(name)) continue;
    seen.add(name);
    keys.push(...labelFnKeys(defs.get(name), defs, seen, depth + 1));
  }
  return keys;
}

/** Every catalog key some source passes as a control's name, directly or
 *  through a label function. `sources` holds the .ts files too, so a helper
 *  defined in a plain module resolves. A template key (`a.b.${x}`) names
 *  each key of `catalog` one segment under `a.b`. */
export function labelKeys(sources, catalog = []) {
  const found = new Set();
  const defs = smallFunctions(sources);
  for (const text of sources) {
    // A label picked by a ternary (`label={on ? t("a") : t("b")}`) names a
    // control with every key it can pick.
    for (const m of text.matchAll(LABEL_EXPR_SITE)) {
      const code =
        m[1] === "="
          ? balanced(text, m.index + m[0].length - 1)
          : exprAt(text, m.index + m[0].length);
      if (code.length <= LABEL_FN_MAX && /\?[^?]*:/.test(code))
        for (const k of tKeys(code)) found.add(k);
    }
    // A page manual's bold slots (`["manual.x", { tab: "a.tab" }]`) and the
    // controls it names off its card (`elsewhere: ["a.b"]`) are controls. A
    // `manual.` key there is the manual's own word for a part of a picture.
    for (const m of text.matchAll(MANUAL_SLOTS))
      for (const k of (m[1] ?? m[2]).matchAll(/"([\w.]+)"/g))
        if (!k[1].startsWith("manual.")) found.add(k[1]);
    for (const m of text.matchAll(LABEL_SITE))
      found.add(m[1] ? keyOf(m[1], m[2]) : keyOf(m[3], m[4]));
    for (const m of text.matchAll(LABEL_FN_SITE))
      for (const k of labelFnKeys(balanced(text, m.index + m[0].length - 1), defs)) found.add(k);
  }
  const keys = new Set([...found].filter((k) => !k.endsWith(".*")));
  const families = [...found].filter((k) => k.endsWith(".*")).map((k) => k.slice(0, -1));
  for (const k of catalog)
    if (families.some((f) => k.startsWith(f) && !k.slice(f.length).includes("."))) keys.add(k);
  return keys;
}

/** A name in capitals joined by a slash ("ATK/DEF"): never a word of prose,
 *  so it counts even where a sentence starts. */
const CAPS_NAME = /^[A-Z]+(?:\/[A-Z]+)+$/;

/** `s` as a literal inside a RegExp. */
export const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A finder for unmarked names. `labels` maps key -> English label; `allow`
 *  lists the phrases that are not a control's name (the game's places,
 *  stats). Only a label that reads as a name counts: it starts with a
 *  capital, has at most four words, no slot and no sentence stop. It counts
 *  where it keeps its capital mid-sentence. With `starts` (a hover, an
 *  explanation, a manual: prose that explains controls) a name of two words
 *  or more counts at a sentence's start too ("Losses in a row ends the
 *  farm"). A one-word name there is skipped — at a sentence's start its
 *  capital says nothing — and so is every name in a label, chip or log
 *  line, which often opens with the same words. A lowercase "pick order" is
 *  a concept, not a control. Returns (key, text, starts) -> [{ name, from }]. */
export function namesFinder(labels, allow = []) {
  const keysOf = new Map();
  for (const [key, raw] of Object.entries(labels)) {
    const name = raw.replace(/…$/, "").trim();
    const named = /^[A-Z][a-z]/.test(name) || CAPS_NAME.test(name);
    if (!named || /[{\n.?!:]/.test(name) || name.split(/\s+/).length > 4) continue;
    keysOf.set(name, [...(keysOf.get(name) ?? []), key]);
  }
  const byLength = (a, b) => b.length - a.length;
  // `edge` is what may not touch a match: an allowed "DEF" keeps clear of
  // the "ATK/DEF" a label spells, so the label still counts.
  const anyOf = (list, edge = "\\w-") =>
    new RegExp(
      `(?<![${edge}])(?:${[...list].sort(byLength).map(esc).join("|")})(?![${edge}])`,
      "g",
    );
  if (keysOf.size === 0) return () => [];
  const nameRe = anyOf(keysOf.keys());
  const allowed = allow.filter(Boolean);
  const allowRe = allowed.length ? anyOf(allowed, "\\w/-") : null;
  // A label that holds an allowed phrase ("Food & brews" over "Food") is
  // looked for first, or the mask would hide it.
  const longer = [...keysOf.keys()].filter(
    (n) => !allowed.includes(n) && allowRe && n.search(allowRe) >= 0,
  );
  const longerRe = longer.length ? anyOf(longer) : null;
  const mask = (s) => "#".repeat(s.length);
  return (key, text, starts = false) => {
    const whole = text
      .replace(/\{[^}]*\}/g, " X ")
      .trim()
      .replace(/[.:]$/, "");
    let plain = text.replace(/“[^”]*”/g, " X ").replace(/\{[^}]*\}/g, " X ");
    // An allowed phrase longer than the label ("Optimizer run") still wins.
    const spans = allowRe ? [...plain.matchAll(allowRe)].map((m) => [m.index, m[0].length]) : [];
    const held = longerRe
      ? [...plain.matchAll(longerRe)].filter(
          (m) =>
            !spans.some(
              ([at, len]) =>
                len > m[0].length && at <= m.index && at + len >= m.index + m[0].length,
            ),
        )
      : [];
    for (const m of held)
      plain = plain.slice(0, m.index) + mask(m[0]) + plain.slice(m.index + m[0].length);
    if (allowRe) plain = plain.replace(allowRe, mask);
    const out = [];
    for (const m of [...held, ...plain.matchAll(nameRe)].sort((a, b) => a.index - b.index)) {
      const start = /(^|[.!?:…—]\s*|\n\s*)$/.test(plain.slice(0, m.index));
      if (start && !CAPS_NAME.test(m[0]) && !(starts && /\s/.test(m[0]))) continue;
      // A page named in plain words ("the Teams page") and a text that is the
      // label itself (a manual's heading over that control) mark nothing.
      if (/^(?: and [A-Z]\w*)? pages?\b/.test(plain.slice(m.index + m[0].length))) continue;
      if (whole === m[0]) continue;
      const keys = keysOf.get(m[0]);
      // A hover may name its own control (`settings.arenaTip` -> `settings.arena`).
      if (keys.some((k) => key.startsWith(k))) continue;
      const area = key.split(".")[0];
      out.push({ name: m[0], from: keys.find((k) => k.startsWith(area + ".")) ?? keys[0] });
    }
    return out;
  };
}

/** The label keys the sources put into a text's slots:
 *  `t("a.tip", { tab: t("a.tab") })` -> "a.tip" -> { tab: "a.tab" }. */
export function slotLabels(sources) {
  const out = new Map();
  for (const text of sources)
    for (const m of text.matchAll(/\bt\(\s*"([\w.]+)",\s*(?=\{)/g)) {
      const code = balanced(text, m.index + m[0].length);
      for (const s of code.matchAll(/\b(\w+):\s*t\(\s*"([\w.]+)"\s*,?\s*\)/g))
        out.set(m[1], { ...out.get(m[1]), [s[1]]: s[2] });
    }
  return out;
}

/** Rule 21 for a filled slot: a slot that takes a control's label but stands
 *  without its curly quotes, so the name shows as prose. `isName` says
 *  whether a key is a control's label. Returns [{ slot, from }]. */
export function bareSlots(text, slots, isName) {
  const plain = text.replace(/“[^”]*”/g, " ");
  return Object.entries(slots ?? {})
    .filter(([slot, from]) => isName(from) && plain.includes(`{${slot}}`))
    .map(([slot, from]) => ({ slot, from }));
}

/** Every markdown table in the rule file, as rows keyed by header cell. */
export function tablesOf(markdown) {
  const tables = [];
  const lines = markdown.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (!/^\|/.test(lines[i]) || !/^\|\s*-{3,}/.test(lines[i + 1] ?? "")) continue;
    const header = cells(lines[i]);
    const rows = [];
    for (i += 2; i < lines.length && /^\|/.test(lines[i]); i++) {
      const c = cells(lines[i]);
      const row = {};
      header.forEach((h, k) => (row[h] = c[k] ?? ""));
      rows.push(row);
    }
    tables.push({ header, rows });
  }
  return tables;
}

/** A row's cells; `\|` inside a cell is a literal pipe (the regexes need it). */
export function cells(line) {
  return line
    .replace(/^\|/, "")
    .replace(/\|\s*$/, "")
    .split(/(?<!\\)\|/)
    .map((c) => c.replaceAll("\\|", "|").trim());
}

/** A Never cell's entries: split on commas, except inside a /regex/. */
export function splitEntries(cell) {
  const out = [];
  let cur = "";
  let inRe = false;
  for (const ch of cell) {
    if (ch === "/") inRe = !inRe;
    if (ch === "," && !inRe) {
      out.push(cur.trim());
      cur = "";
    } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

/** The app's own name: bold in a guide without being a catalog string. */
export const APP_NAME = "Rüstmeister";

/** Every name a markdown doc sets in bold (rule 3: bold is a control's or
 *  page's name): its line breaks folded, so a bold phrase may wrap; a path
 *  (`A › B`, `A → B`) split into its names; a trailing stop, colon or comma
 *  off. `index` is where the bold starts in the folded text. The English
 *  guide's check and each translated guide's read it the same way. */
export function* boldNames(doc) {
  const folded = doc.replace(/\r?\n(?!\r?\n)/g, " ");
  for (const m of folded.matchAll(/\*\*([^*]+)\*\*/g))
    for (const part of m[1].split(/\s+(?:→|›)\s+/))
      yield {
        name: part
          .replace(/\s+/g, " ")
          .replace(/[.:,]$/, "")
          .trim(),
        index: m.index,
      };
}

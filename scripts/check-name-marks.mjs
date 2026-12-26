// A name shown to the user is marked, and a hover's champion has her face
// (`docs/ui-rules.md`, "A name in a hover is shown, not just said"). Scans
// every `.ts` and `.tsx` file of `src/`:
//
//   - EVERY `t(key, { … })` / `tNodes(…)` whose sentence has a NAME slot
//     (name, names, subject, target, boss, preset, member, mate, who, team,
//     skill, enemy, champion, …) fails when that slot is plain text: a toast,
//     a dialog title, a menu, a note, a log line, a hover alike. Marked is
//     `markName(…)`, markup, a helper that marks inside (`MARKED`), a local
//     holding one, or a catalog word / number (UI words are no names). A
//     `x.label` read of a local literal is as marked as its `label`s;
//   - an aria label is exempt (`plainName` text, an `aria…` attribute or key);
//   - in a HOVER (a `Tooltip`'s title, an `IconLabel`'s label or detail, an
//     `Explainer`'s tip, a `HoverCard`'s content, a `TipContent`'s lines,
//     directly or through a local `const`) a CHAMPION's name (the value reads
//     a champion: `champ…`, `hero…`, `faceName`, `namesOf`, `nameParts`,
//     `fullName`, `actorLabel`) must be markup, her face beside her name
//     (`ChampName`).
//
// The exception says why, on the line above the call:
// `// name-mark-allow: <reason>` (a file name, a place, a gear piece, a
// relic, an effect, text stored as typed — the rule's own exceptions).

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { catalogEntries } from "./lib/catalog.mjs";

/** The parameters that carry a name in the catalog's sentences. */
export const NAME_PARAMS = new Set([
  "name",
  "names",
  "subject",
  "target",
  "boss",
  "preset",
  "member",
  "team",
  "who",
  "champ",
  "hero",
  "mate",
  "enemy",
  "skill",
  "champion",
]);

/** A JSX element that draws its prop as a hover, and the props it draws. */
const HOVER_TAG = /Tooltip|IconLabel|Explainer|HoverCard|TipContent|TipList|HoverLines|StatusMark/;
const HOVER_ATTR = new Set([
  "title",
  "label",
  "detail",
  "tip",
  "content",
  "info",
  "lead",
  "points",
  "note",
  "lines",
  "items",
]);

/** What returns a name already marked: `markName` itself, and the helpers
 *  that mark inside (a joined list, a subject's champion). */
const MARKED = /\b(markName|capNames|subjectLabel|targetLabel|matesLabel|whoLabel|holderLabel)\b/;

/** A number said in a name's param (`target: grouped(points)`). */
const NUMBER_SHAPE = /^(grouped|fmt\w*|Math\.\w+|String|Number|\d)/;

const CHAMP_VALUE =
  /\b(champ\w*|hero\w*|faceName|rosterShortName|namesOf|nameParts|fullName|actorLabel)\b/i;

/** The findings of one source file: `file:line  key {param} …`.
 *  `catalog` maps a key to its English sentence. */
export function unmarkedNames(file, text, catalog) {
  const sf = ts.createSourceFile(
    file,
    text,
    ts.ScriptTarget.Latest,
    true,
    /\.ts$/.test(file) ? ts.ScriptKind.TS : ts.ScriptKind.TSX,
  );
  const lines = text.split("\n");
  const out = [];
  const seen = new Set();

  // The `const x = …` initialisers visible from `at`, by name: the nearest
  // enclosing block's first, as a reader resolves them.
  const declsOf = (at, name) => {
    const found = [];
    for (let n = at.parent; n; n = n.parent) {
      if (!ts.isBlock(n) && !ts.isSourceFile(n)) continue;
      const walk = (m) => {
        if (
          ts.isVariableDeclaration(m) &&
          ts.isIdentifier(m.name) &&
          m.name.text === name &&
          m.initializer
        )
          found.push(m.initializer);
        if (m !== n && ts.isFunctionLike(m) && m.parent !== n) return;
        ts.forEachChild(m, walk);
      };
      ts.forEachChild(n, walk);
      if (found.length) return found;
    }
    return found;
  };

  const keysOf = (arg) => {
    if (ts.isStringLiteral(arg) || ts.isNoSubstitutionTemplateLiteral(arg)) return [arg.text];
    if (ts.isConditionalExpression(arg)) return [...keysOf(arg.whenTrue), ...keysOf(arg.whenFalse)];
    if (ts.isParenthesizedExpression(arg)) return keysOf(arg.expression);
    return [];
  };

  // The `label` values of a local object/array literal an identifier names:
  // `{ team: opt.label }` is as marked as what `label` is set to.
  const labelsOf = (value, depth = 0) => {
    const ids = [];
    const find = (m) => {
      if (ts.isIdentifier(m)) ids.push(m);
      ts.forEachChild(m, find);
    };
    find(value);
    const labels = [];
    for (const id of ids)
      for (const d of declsOf(id, id.text)) {
        const lit = (m) => {
          if (ts.isPropertyAssignment(m) && m.name.getText(sf) === "label")
            labels.push(m.initializer);
          ts.forEachChild(m, lit);
        };
        lit(d);
        // `const pick = opts[0]`: one step on, to the literal `opts` names.
        if (!labels.length && depth < 1) labels.push(...labelsOf(d, depth + 1));
      }
    return labels;
  };
  // Text that names nothing of the user's: a literal, a catalog word.
  const isWord = (e, depth = 0) => {
    if (depth > 3) return false;
    // A local that holds a word (`const skill = t("plan.skillSlot", …)`), or a
    // local arrow that returns one.
    const callee = ts.isCallExpression(e) && ts.isIdentifier(e.expression) ? e.expression : null;
    const id = ts.isIdentifier(e) ? e : callee;
    if (id && !/^(t|tNodes)$/.test(id.text)) {
      const decls = declsOf(id, id.text).map((d) =>
        callee && ts.isArrowFunction(d) && !ts.isBlock(d.body) ? d.body : callee ? null : d,
      );
      return decls.length > 0 && decls.every((d) => d && isWord(d, depth + 1));
    }
    return isWordShape(e, (x) => isWord(x, depth + 1));
  };
  const isWordShape = (e, isWord) =>
    ts.isStringLiteralLike(e) ||
    ts.isNumericLiteral(e) ||
    (ts.isCallExpression(e) &&
      ts.isIdentifier(e.expression) &&
      /^(t|tNodes)$/.test(e.expression.text)) ||
    (ts.isConditionalExpression(e) && isWord(e.whenTrue) && isWord(e.whenFalse)) ||
    (ts.isParenthesizedExpression(e) && isWord(e.expression));

  const checkCall = (call, viaNodes, hover) => {
    const everywhere = !hover;
    if (seen.has(call)) return;
    seen.add(call);
    // `tNodes(t, key, params, nodes)`: its markup slots are shown already.
    const [keyArg, params] = viaNodes ? call.arguments.slice(1) : call.arguments;
    if (!params || !ts.isObjectLiteralExpression(params)) return;
    const line = sf.getLineAndCharacterOfPosition(call.getStart()).line;
    const above = lines.slice(Math.max(0, line - 2), line + 1).join("\n");
    if (/name-mark-allow:\s*\S/.test(above)) return;
    // An aria label is read, never drawn: plain names there (`plainName`).
    if (keysOf(keyArg).length && keysOf(keyArg).every((k) => /aria/i.test(k))) return;
    for (let a = call.parent; a && !ts.isBlock(a); a = a.parent) {
      if (ts.isJsxAttribute(a) && /^(aria|placeholder|data-)/.test(a.name.getText(sf))) return;
      if (ts.isPropertyAssignment(a) && /^aria/i.test(a.name.getText(sf))) return;
      if (ts.isCallExpression(a) && a.expression.getText(sf) === "plainName") return;
    }
    const sentences = keysOf(keyArg).map((k) => catalog.get(k) ?? "");
    for (const p of params.properties) {
      const param = p.name && ts.isIdentifier(p.name) ? p.name.text : null;
      if (!param || !NAME_PARAMS.has(param)) continue;
      if (!sentences.some((s) => s.includes(`{${param}}`))) continue;
      const value = ts.isPropertyAssignment(p) ? p.initializer : p.name;
      if (isWord(value) || NUMBER_SHAPE.test(value.getText(sf))) continue;
      const src = value.getText(sf);
      if (everywhere) {
        const lab = labelsOf(value);
        if (lab.length && lab.every(isWord)) continue;
      }
      // A local's own initialiser says what it holds (`who = champDisplayName(…)`).
      const locals = [];
      const collect = (m) => {
        if (ts.isIdentifier(m)) locals.push(...declsOf(m, m.text).map((d) => d.getText(sf)));
        ts.forEachChild(m, collect);
      };
      collect(value);
      const held = locals.join(" ");
      const marked = MARKED.test(src) || /<\w/.test(src) || (everywhere && MARKED.test(held));
      const champ =
        hover && (CHAMP_VALUE.test(src) || CHAMP_VALUE.test(held) || /champ|hero/i.test(param));
      if (marked && !champ) continue;
      out.push(
        `${file}:${line + 1}  ${keysOf(keyArg).join(" | ")} {${param}} = ${src.slice(0, 60)} — ${
          champ
            ? "a champion's name in a hover comes with her face (ChampName via tNodes)"
            : "a name shown to the user is markName(…) (or markup)"
        }`,
      );
    }
  };

  // Every `t(…)` reached from a hover prop, through local consts, a few deep.
  const reach = (node, depth, visited) => {
    if (!node || visited.has(node)) return;
    visited.add(node);
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      if (node.expression.text === "t") checkCall(node, false, true);
      if (node.expression.text === "tNodes") checkCall(node, true, true);
    }
    if (
      ts.isIdentifier(node) &&
      depth < 4 &&
      !(node.parent && ts.isPropertyAccessExpression(node.parent) && node.parent.name === node)
    )
      for (const init of declsOf(node, node.text)) reach(init, depth + 1, visited);
    ts.forEachChild(node, (c) => reach(c, depth, visited));
  };

  const visit = (n) => {
    if (
      ts.isJsxAttribute(n) &&
      n.initializer &&
      ts.isIdentifier(n.name) &&
      HOVER_ATTR.has(n.name.text)
    ) {
      const tag = n.parent.parent.tagName?.getText(sf) ?? "";
      if (HOVER_TAG.test(tag)) reach(n.initializer, 0, new Set());
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  // Every other sentence: a toast, a dialog title, a menu, a note, a log line.
  const every = (n) => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression)) {
      if (n.expression.text === "t") checkCall(n, false, false);
      if (n.expression.text === "tNodes") checkCall(n, true, false);
    }
    ts.forEachChild(n, every);
  };
  every(sf);
  return out;
}

if (process.argv[1]?.endsWith("check-name-marks.mjs")) {
  const root = join(import.meta.dirname, "..");
  const catalog = new Map(
    catalogEntries(join(root, "src/i18n/catalogs/en-US.ts")).map((e) => [e.key, e.value]),
  );
  const files = [];
  const walk = (d) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.tsx?$/.test(f) && !/\.(test|d)\.|catalogs/.test(f)) files.push(p);
    }
  };
  walk(join(root, "src"));
  const found = files.flatMap((f) =>
    unmarkedNames(relative(root, f).replaceAll("\\", "/"), readFileSync(f, "utf8"), catalog),
  );
  if (found.length) {
    console.error(
      `check:names — ${found.length} name(s) in a hover drawn as plain text (docs/ui-rules.md, "A name in a hover is shown, not just said"):\n` +
        found.map((f) => `  ${f}`).join("\n") +
        "\nMark it (markName, or ChampName through tNodes for a champion), or say why above the call: // name-mark-allow: <reason>",
    );
    process.exit(1);
  }
  console.log("check:names — every name in a hover is marked.");
}

// Rule 21, the blue half. A catalog string with a quoted slot (“{slot}”) is
// drawn in the app's blue only when it passes through `hoverMarks` — InfoTip,
// Explainer, IconLabel, TipContent and friends do that for their tip/detail,
// a hand-written Typography does not. This finds text that may hold “{ and is
// rendered as JSX child text without it:
//   - `t("key")` whose string holds “{;
//   - `t(expr)` with a computed key, when a key it can name holds “{: a
//     literal in the expression, a value of the same-file table it indexes
//     (`TABLE[x]`), a same-file `prop: "key"` (`x.prop`), or the same-file
//     variable it is;
//   - a call to a helper of this file that returns such text unwrapped;
//   - `uiMsg(…)` / `uiMsgFromError(…)`, when a backend message holds “{.

const QUOTED = "“{";
const MSG_RENDERERS = new Set(["uiMsg", "uiMsgFromError"]);

/** [{ line, key }] for each unwrapped quoted-slot string in the parsed
 *  source `sf` (parents set). `catalog` maps key -> English value; `ts` is
 *  the TypeScript module. `messageKeys` are the backend message keys (the
 *  quoted ones make a bare `uiMsg` a finding). */
export function unwrappedQuotes(ts, sf, catalog, messageKeys = []) {
  const quoted = (k) => (catalog[k] ?? "").includes(QUOTED);
  const isT = (n) => ts.isCallExpression(n) && n.expression.getText(sf) === "t" && n.arguments[0];
  const literalKey = (n) => isT(n) && ts.isStringLiteralLike(n.arguments[0]);

  // Same-file string data, by the name that holds it: a variable or table
  // (`const T = {…}` / `[…]` / `"k"`) and a property (`prop: "k"`).
  const byVar = new Map();
  const byProp = new Map();
  const add = (map, name, node) => {
    const keys = literalsIn(ts, node).filter(quoted);
    if (keys.length) map.set(name, [...(map.get(name) ?? []), ...keys]);
  };
  const msgKey = messageKeys.find(quoted);
  // Helpers (by name) whose returned text holds an unwrapped quoted key.
  const helpers = new Map();
  const scan = (n) => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer)
      add(byVar, n.name.text, n.initializer);
    if (ts.isPropertyAssignment(n) && (ts.isIdentifier(n.name) || ts.isStringLiteral(n.name)))
      add(byProp, n.name.text, n.initializer);
    const named = helperName(ts, n);
    if (named) {
      const key = returnedQuote(ts, sf, named.body, quoted);
      if (key) helpers.set(named.name, key);
    }
    ts.forEachChild(n, scan);
  };
  scan(sf);

  const out = [];
  const visit = (n) => {
    let key = null;
    if (ts.isCallExpression(n) && renderedBare(ts, n)) {
      const callee = n.expression.getText(sf);
      if (literalKey(n)) key = quoted(n.arguments[0].text) ? n.arguments[0].text : null;
      else if (isT(n)) key = computedKeys(ts, n.arguments[0], byVar, byProp, quoted)[0] ?? null;
      else if (MSG_RENDERERS.has(callee)) key = msgKey ?? null;
      else key = helpers.get(callee) ?? null;
    }
    if (key) out.push({ line: sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1, key });
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

/** Every string literal in `node`, not inside a nested function. */
function literalsIn(ts, node) {
  const out = [];
  const walk = (n) => {
    if (ts.isStringLiteralLike(n)) out.push(n.text);
    else if (!ts.isFunctionLike(n)) ts.forEachChild(n, walk);
  };
  walk(node);
  return out;
}

/** The quoted keys a computed `t(…)` argument can name; [] when unknown. */
function computedKeys(ts, arg, byVar, byProp, quoted) {
  const out = literalsIn(ts, arg).filter(quoted);
  const walk = (n) => {
    if (ts.isElementAccessExpression(n) && ts.isIdentifier(n.expression))
      out.push(...(byVar.get(n.expression.text) ?? []));
    else if (ts.isPropertyAccessExpression(n)) out.push(...(byProp.get(n.name.text) ?? []));
    else if (ts.isIdentifier(n)) out.push(...(byVar.get(n.text) ?? []));
    if (!ts.isFunctionLike(n)) ts.forEachChild(n, walk);
  };
  walk(arg);
  return out;
}

/** `function f(…) {…}` or `const f = (…) => …`: its name and body. */
function helperName(ts, n) {
  if (ts.isFunctionDeclaration(n) && n.name && n.body) return { name: n.name.text, body: n.body };
  if (
    ts.isVariableDeclaration(n) &&
    ts.isIdentifier(n.name) &&
    n.initializer &&
    (ts.isArrowFunction(n.initializer) || ts.isFunctionExpression(n.initializer))
  )
    return { name: n.name.text, body: n.initializer.body };
  return null;
}

/** The first quoted key a function body returns without hoverMarks: a
 *  `t("key")` inside a return statement (or an expression body), not
 *  wrapped on the way. Nested functions are not followed. */
function returnedQuote(ts, sf, body, quoted) {
  let found = null;
  const inReturn = (n) => {
    if (found) return;
    if (ts.isCallExpression(n)) {
      const callee = n.expression.getText(sf);
      if (callee === "hoverMarks") return;
      if (callee === "t" && n.arguments[0] && ts.isStringLiteralLike(n.arguments[0])) {
        if (quoted(n.arguments[0].text)) found = n.arguments[0].text;
        return;
      }
    }
    if (ts.isFunctionLike(n) || ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)) return;
    ts.forEachChild(n, inReturn);
  };
  if (!ts.isBlock(body)) {
    inReturn(body);
    return found;
  }
  const walk = (n) => {
    if (found || ts.isFunctionLike(n)) return;
    if (ts.isReturnStatement(n) && n.expression) inReturn(n.expression);
    else ts.forEachChild(n, walk);
  };
  ts.forEachChild(body, walk);
  return found;
}

/** Climb from the call to the JSX expression it sits in: bare when that is a
 *  child of an element and no `hoverMarks(…)` is passed on the way. An
 *  attribute value (a tip, a hint prop) is not child text — the component
 *  that takes it decides. */
function renderedBare(ts, call) {
  for (let p = call.parent; p; p = p.parent) {
    if (ts.isCallExpression(p) && p.expression.getText() === "hoverMarks") return false;
    if (ts.isJsxExpression(p)) return ts.isJsxElement(p.parent) || ts.isJsxFragment(p.parent);
    if (ts.isJsxAttribute(p) || ts.isArrowFunction(p) || ts.isFunctionLike(p) || ts.isStatement(p))
      return false;
  }
  return false;
}

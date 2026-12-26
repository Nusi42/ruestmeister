#!/usr/bin/env node
// UI tokens: ALL visual constants — sizes,
// radii, borders, paddings, font sizes — live in src/theme.ts (tokens + MUI
// overrides) or src/components.tsx (primitives reading those tokens). Page
// code composes primitives and carries no raw style values.
//
// This script counts raw style values per file, and any raw style value in
// page code fails the build — name a token in CONTROLS (theme.ts) or compose
// a components.tsx primitive instead. Every other rule here fails the same
// way on any finding; the only exception is the rule's own allow comment
// with a reason (`// pick-surface-allow: <reason>` and its siblings), never
// a count to stay under. Gates `npm run build`; run alone as
// `npm run check:ui`.

import { unwrappedQuotes } from "./lib/unwrapped-quotes.mjs";
import { globSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { createRequire } from "node:module";
import { catalogEntries } from "./lib/catalog.mjs";

const ROOT = decodeURIComponent(new URL("..", import.meta.url).pathname).replace(
  /^\/([A-Za-z]:)/,
  "$1",
);
const SRC = join(ROOT, "src");

// Files that ARE the design system (or its documented, self-contained
// contracts) — the only places raw values are allowed.
const EXEMPT = new Set([
  "theme.ts",
  "components.tsx",
  "champCard.tsx", // board+video card: own engineered layout contract
  "videoStage.tsx", // rasterizer: mirrors champCard's contract
  "motion.ts", // the ONE timing spec (its own token home)
  "summonArt.tsx", // the Summons page's altar and sky: a drawing, its geometry is the art
]);

// Raw style values in sx/style props: numeric geometry, paddings, fonts,
// borders. Spacing-scale margins (m*, gap, spacing) are conventions too but
// tracked with the same counter — primitives absorb them over time.
//
// NOT counted: an exact `0` (it turns a property OFF — there is no number to
// centralize; the TRUNCATES/FLEX_FILL spreads in components.tsx name the
// common ones) and the layout keywords `100%`/`auto` (keywords cannot
// drift). Everything else — including `0.5`, `"50%"`, computed expressions —
// still counts.
const PATTERNS = [
  /\b(?:fontSize|borderRadius|height|minHeight|maxHeight|width|minWidth|maxWidth|lineHeight|letterSpacing)\s*:\s*([\d"'`][^,;}\n]*)/g,
  /\b(?:p|px|py|pl|pr|pt|pb|m|mx|my|ml|mr|mt|mb|gap|rowGap|columnGap|spacing)\s*:\s*([\d.][^,;}\n]*)/g,
  /\bborder(?:Top|Bottom|Left|Right)?\s*:\s*([\d"'`][^,;}\n]*)/g,
];
const EXEMPT_VALUE = /^["'`]?(?:0|100%|auto)["'`]?$/;

/** Every source file the token rules apply to. */
const sources = () => globSync("**/*.{ts,tsx,css}", { cwd: SRC }).map((rel) => join(SRC, rel));

/** A file's text with its comments (line and block, JSX's `{/* … *\/}` too)
 *  blanked, so a literal QUOTED in one is not flagged; line numbers survive. */
const uncommented = (file) =>
  readFileSync(file, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "))
    .replace(/^\s*\/\/.*$/gm, "");

// ---------------------------------------------------------------------------
// Look overrides at call sites.
// The theme decides what a Button looks like; a call site that
// passes `variant` is re-deciding it, which is exactly how the app ended up
// with the same kind of action filled on one screen and outlined on the next.
//
// What IS allowed is a NAMED look defined in the theme (`variant="primary"`
// — the one committing action of a screen). Those read as intent and the
// theme still owns what they look like. `variant="text"` stays legal too: a
// frameless inline control (an accordion header, an "all / none" link) is a
// different control, not a restyled button.
//
// Banned is the stock MUI vocabulary — `contained`/`outlined` at a call site
// is the call site re-deciding what the theme owns. To add an exception,
// define and document a named variant in theme.ts and use that.
// ---------------------------------------------------------------------------
// Each entry bans one attribute on one tag unless the value is in `allowed`
// (quoted literals; add `dynamic: true` to also allow computed `{…}` values,
// or `dynamicIn: ["file.tsx"]` to allow them in named files ONLY — the right
// spelling when a widely-used tag needs the escape for one primitive).
// `attr` defaults to "variant".
//
// The MUI controls under `size` all default to small in theme.ts — a call
// site restating (or re-deciding) size is exactly the drift the variant fix
// closed. App-own primitives (GameIcon, ChampAvatar, …) are NOT listed: their
// numeric `size` is geometry data read from CONTROLS, not a look.
const SIZE_TAGS = [
  "Button",
  "IconButton",
  "ToggleButton",
  "ToggleButtonGroup",
  "TextField",
  "Switch",
  "Checkbox",
  "Select",
  "Slider",
  "Autocomplete",
  "Table",
];
const CHECKS = [
  {
    tag: "Button",
    allowed: ["text", "primary", "destructive"],
    // `dynamic` so a PRIMITIVE may choose between two NAMED variants from a
    // prop — `AppDialog` picks `destructive` or `primary` for the one
    // committing button. The rule it enforces is "the look has a name the
    // theme owns", and both branches do; what stays banned everywhere is
    // MUI's own `contained`/`outlined` vocabulary, which has no name here.
    dynamic: true,
    why: "the theme decides a Button's look — use a named variant or drop `variant`",
  },
  {
    // Typography names a ROLE (hint/note/label/value/good/bad/…), never a
    // size. `overline`/`h6`/`body1` remain until they get roles of their own.
    tag: "Typography",
    allowed: [
      "hint",
      "note",
      "label",
      "good",
      "bad",
      "warn",
      "info",
      "muted",
      "heading",
      "reading",
      "tint",
      "caps",
      "body",
      "mono",
      "overline",
      "h6",
      "body1",
      "inherit",
    ],
    // A PRIMITIVE may forward a role it was handed (`TruncatedText` passes
    // its caller's `variant` straight through) — but only a primitive, so
    // this is `dynamicIn`, not `dynamic`. Button can afford the blanket form
    // because there is one `AppDialog`; Typography has hundreds of call
    // sites, and letting every one of them pass `variant={x}` is exactly the
    // "a size, computed" this rule exists to catch. The escape lives where
    // the primitives do.
    dynamicIn: ["components.tsx"],
    why: "name the text ROLE (hint/note/label/value/…), not a size",
  },
  ...SIZE_TAGS.map((tag) => ({
    tag,
    attr: "size",
    allowed: [],
    why: "the theme owns control sizes (defaultProps in theme.ts) — drop `size`",
  })),
  {
    // `color` on a button NAMES A STATE (destructive, converged) — the only
    // legal literals are the state channels; `primary`/`secondary` are looks.
    tag: "Button",
    attr: "color",
    allowed: ["error", "success", "warning", "inherit"],
    dynamic: true,
    why: "`color` names a state (error/success/warning) — never a look",
  },
  {
    // Selected ToggleButtons paint primary from the theme; a state channel
    // (banned = error, verdict buckets = success/warning) may be named.
    tag: "ToggleButton",
    attr: "color",
    allowed: ["error", "success", "warning"],
    dynamic: true,
    why: "selected toggles are already primary — name a state channel or drop `color`",
  },
];

const overrides = [];

// THE TYPEFACE IS THE SKIN'S — a `fontFamily` may
// name only a FONTS token (theme.ts) or `inherit`. A literal stack at a call
// site is how the app ended up rendering the video card in 'Segoe UI' while
// the board card used the theme face, and two pages in the BROWSER'S default
// monospace. Unlike the geometry count below, this applies to EVERY file:
// champCard/videoStage own their layout contract, not their typeface, and
// theme.ts itself must route through FONTS too.
const FAMILY_RE = /\bfontFamily\s*:\s*([^,;}\n]+)/g;
const FAMILY_OK = /^(?:FONTS\.\w+|["']inherit["'])$/;
for (const file of sources()) {
  const name = relative(SRC, file).replaceAll("\\", "/");
  const text = readFileSync(file, "utf8");
  for (const line of text.split("\n").entries()) {
    const [i, src] = line;
    // Skip comment lines: the rule is DOCUMENTED in prose that necessarily
    // quotes the very literals it bans.
    if (/^\s*(?:\/\/|\*|\/\*)/.test(src)) continue;
    for (const m of src.matchAll(FAMILY_RE)) {
      const value = m[1].trim().replace(/,$/, "");
      if (FAMILY_OK.test(value)) continue;
      overrides.push(
        `${name}:${i + 1}  fontFamily: ${value} — the skin owns the typeface; use FONTS.ui / FONTS.mono.`,
      );
    }
  }
}

for (const file of sources()) {
  const name = relative(SRC, file).replaceAll("\\", "/");
  const text = readFileSync(file, "utf8");
  for (const { tag, attr = "variant", allowed, dynamic, dynamicIn, why } of CHECKS) {
    const ok = [];
    if (allowed.length) ok.push(`["'](?:${allowed.join("|")})["']`);
    if (dynamic || dynamicIn?.includes(name)) ok.push("\\{");
    const guard = ok.length ? `(?!${ok.join("|")})` : "";
    // `[^<>]` — stop at the tag's own end AND at any nested element: an
    // attribute inside `startIcon={<GameIcon size=…>}` belongs to GameIcon,
    // not to the outer tag being checked.
    const re = new RegExp(`<${tag}\\b[^<>]*?\\s${attr}=${guard}`, "gs");
    for (const m of text.matchAll(re)) {
      const line = text.slice(0, m.index).split("\n").length;
      overrides.push(`${name}:${line}  <${tag} ${attr}=…>: ${why}.`);
    }
  }
}

// ---------------------------------------------------------------------------
// A LIST YOU PICK FROM IS A `PickMenu`; A DIALOG IS AN `AppDialog`.
// Two rules.
//
// The hard one: the MUI parts a pick row and a dialog frame are assembled
// from — `ListItemText`, `ListItemIcon`, `ListSubheader` and the `Dialog*`
// family — and the tab strip's `Tabs`/`Tab` may be imported in
// `components.tsx` and nowhere else. Twelve files
// had hand-built the same icon + primary/secondary row between them, with
// four spellings of a date and ids on screen where names belonged; the row
// exists now, and this is what stops a thirteenth.
//
// The second: a raw `<Menu`, `<Popover` or `<Dialog` in page code fails. A
// menu is a PickMenu or VerbMenu, a panel under a control an AnchoredPanel,
// a dialog an AppDialog. A surface that genuinely is none of them (a body
// the page manual also draws as its shot) says why above it.
// ---------------------------------------------------------------------------
const PICK_OR_DIALOG =
  "a list you pick from is a PickMenu/PickMenuRow and a dialog is an AppDialog (components.tsx).";
/** Each banned part, with what to use instead. */
const LIST_PARTS = new Map([
  ["ListItemText", PICK_OR_DIALOG],
  ["ListItemIcon", PICK_OR_DIALOG],
  ["ListSubheader", PICK_OR_DIALOG],
  ["DialogTitle", PICK_OR_DIALOG],
  ["DialogContent", PICK_OR_DIALOG],
  ["DialogActions", PICK_OR_DIALOG],
  // A tab strip is `ViewTabs`: text on an underline,
  // dead tabs that say why, arrows only while the strip really overflows.
  ["Tabs", "a tab strip is ViewTabs (components.tsx)."],
  ["Tab", "a tab strip is ViewTabs (components.tsx)."],
]);
/** The design system itself, and nothing else. The allowlist this replaced
 *  named seventeen files as debt; they are all converted now, so the rule is
 *  simply the rule. Adding an entry back means arguing
 *  that some surface needs its own row — and the answer has been no every
 *  time: a menu is verbs (`MenuRow`) or subjects (`PickMenuRow`), a dialog is
 *  an `AppDialog`, a nav rail is `NavRow`, and a select whose options need
 *  more than a line is `SelectOptionText`. */
const LIST_PARTS_ALLOWED = new Set(["components.tsx"]);
// Matched over the WHOLE FILE rather than line by line, because Prettier wraps
// a named-import list the moment it outgrows the print width — and a
// line-anchored regex then sees `import {`, matches nothing, and the ban is
// off for that file. The bypass needed no intent: adding a fourth MUI import
// to a file was enough to disable the rule there, silently.
const MUI_IMPORT_RE =
  /import\s+(?:type\s+)?(?:([A-Za-z_$][\w$]*)\s*,?\s*)?(?:\{([^}]*)\})?\s*from\s*["']@mui\/material(?:\/([A-Za-z]+))?["']/g;
for (const file of sources()) {
  const name = relative(SRC, file).replaceAll("\\", "/");
  if (LIST_PARTS_ALLOWED.has(name)) continue;
  const text = readFileSync(file, "utf8");
  for (const m of text.matchAll(MUI_IMPORT_RE)) {
    // A deep import (`@mui/material/ListItemText`) names the part in its PATH,
    // whatever the local binding is called; a barrel import names them in the
    // braces. `as` aliases and `type` modifiers are stripped so a renamed
    // import cannot walk past.
    const named = m[3]
      ? [m[3]]
      : [
          ...(m[1] ? [m[1]] : []),
          ...(m[2] ?? "").split(",").map((x) =>
            x
              .replace(/^type\s+/, "")
              .split(/\s+as\s+/)[0]
              .trim(),
          ),
        ].filter(Boolean);
    const line = text.slice(0, m.index).split("\n").length;
    for (const part of named) {
      const instead = LIST_PARTS.get(part);
      if (instead != null) overrides.push(`${name}:${line}  imports ${part} — ${instead}`);
    }
  }
}

// ---------------------------------------------------------------------------
// ONE "NO VALUE" MARK. A cell, a value or a face with
// nothing to show shows `NO_VALUE` (theme.ts). Ninety bare em dashes had
// already drifted: two counts in the app bar were en dashes. HARD rule: a
// bare dash as a string literal or as JSX text fails. A dash inside prose
// ("Paused — click to resume") is punctuation and lives in the catalog,
// which this does not scan; a comment is skipped.
// ---------------------------------------------------------------------------
{
  const BARE_DASH = [/"[—–]"/, /'[—–]'/, />[—–]</, /^\s*[—–]\s*$/];
  for (const file of sources()) {
    const name = relative(SRC, file).replaceAll("\\", "/");
    if (name === "theme.ts" || name.startsWith("i18n/")) continue;
    uncommented(file)
      .split("\n")
      .forEach((line, i) => {
        if (!BARE_DASH.some((re) => re.test(line))) return;
        overrides.push(`${name}:${i + 1}  a bare dash — "no value" is NO_VALUE (theme.ts).`);
      });
  }
}

// ---------------------------------------------------------------------------
// ONE SPELLING OF TABULAR DIGITS. Digits of one width
// are `TABULAR` (theme.ts); fifty-odd hand-typed copies, two of them local
// constants of their own, had already grown. HARD rule: the raw property
// outside theme.ts fails. Comments are skipped.
// ---------------------------------------------------------------------------
{
  for (const file of sources()) {
    const name = relative(SRC, file).replaceAll("\\", "/");
    if (name === "theme.ts") continue;
    uncommented(file)
      .split("\n")
      .forEach((line, i) => {
        if (!/tabular-nums|fontVariantNumeric/.test(line)) return;
        overrides.push(`${name}:${i + 1}  raw tabular digits — spread TABULAR (theme.ts).`);
      });
  }
}

// ---------------------------------------------------------------------------
// HOVERS ARE OURS, NEVER THE BROWSER'S. Two rules.
//
// The hard one: a native `title=` on a DOM element hands the hover to the OS,
// which arrives after its own delay, in the OS font, unstyled and unreadable
// beside the app's plates — and is invisible to a touch or keyboard user. Not
// even to unroll ellipsed text any more: that is
// `TruncatedText` / `MeasuredHover`, our own plate, armed only while cut.
//
// Anything that EXPLAINS goes through `IconLabel` (a name), `Explainer`
// (prose about a named control) or `HoverCard` (a rich preview).
//
// The second: a raw `<Tooltip` outside `components.tsx` fails the build.
//
// The last holdout was `champCard.tsx`, whose board/video layout is pinned
// to the pixel: it hand-rolled a `Tooltip` for years because the wrapper
// span the named variants render would move things. That is now `bare` on
// `IconLabel`/`Explainer` — the ONE thing the card actually needed — so the
// plate, the placement and the voice are shared even where the anchor
// cannot be wrapped. If another surface needs the same, it takes `bare`; it
// does not take its own tooltip.
// ---------------------------------------------------------------------------
// Components that own `title` as CONTENT (a card heading, a dialog title, the
// tooltip's own plate) rather than passing it to the DOM. Everything else
// carrying `title=` is presumed to be a native hover.
const TITLE_IS_CONTENT =
  /^(?:Tooltip|Card|AppDialog|PickMenu|PickMenuRow|PickCatalog|Dialog\w*|HoverCard|IconLabel|MaybeIconLabel|Explainer|ListRowText|SelectOptionText|FaceStrip|StatPickerGrid|EquipPlanDialog|ManualDialog|ChampTableDialog|ChampSelectDialog|CollectionHeader|SectionTitle)$/;
// An `<iframe title>` is an ACCESSIBLE NAME, not a hover — the attribute is
// how the element is labelled at all, and no tooltip is ever shown for it.
// NOTHING else belongs here by TAG. `Box` was listed once and was a hole
// straight through the rule: a `Box` puts its `title` on a plain div/span,
// which is the native OS hover this check exists to ban, and two live ones
// sat behind the exemption unreported. A `Box` that IS an iframe still
// qualifies, but on what it renders (`component="iframe"`), not on its name.
const TITLE_IS_A11Y = /^iframe$/;
const RENDERS_IFRAME = /component=["']iframe["']/;
for (const file of sources()) {
  const name = relative(SRC, file).replaceAll("\\", "/");
  const text = readFileSync(file, "utf8");
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*(?:\/\/|\*|\/\*)/.test(lines[i])) continue;
    for (const m of lines[i].matchAll(/\btitle=/g)) {
      // Walk back to the tag this attribute belongs to: Prettier puts a long
      // attribute list on its own lines, so the `<Tag` is often rows above.
      // Elements that OPENED AND CLOSED in between are skipped — a nested
      // `<HistoryRounded/>` inside a `faces={…}` prop does not own a `title=`
      // that follows it; the `<PickMenuRow` above it does.
      let tag = null;
      let tagLine = i;
      let buried = 0;
      for (let j = i; j >= 0 && j > i - 30 && tag == null; j--) {
        const seg = j === i ? lines[j].slice(0, m.index) : lines[j];
        // Right to left, so an opening tag meets the closers that came after
        // it: `/>` and `</X>` each bury one element; a `<X` either pays off a
        // burial or is the owner we are looking for.
        const toks = [...seg.matchAll(/<\/[A-Za-z][\w.]*>|\/>|<([A-Za-z][\w.]*)\b/g)].reverse();
        for (const tok of toks) {
          if (tok[1] == null) buried++;
          else if (buried > 0) buried--;
          else {
            tag = tok[1];
            tagLine = j;
            break;
          }
        }
      }
      if (tag == null || TITLE_IS_CONTENT.test(tag) || TITLE_IS_A11Y.test(tag)) continue;
      // A `Box` (or any polymorphic primitive) that RENDERS an iframe is an
      // iframe: its `title` is the accessible name, never a hover. Judged on
      // the element's OWN attribute list, so `component` counts wherever
      // Prettier put it relative to `title`. The list runs from the tag to
      // the first line that CLOSES it — a bare `>` or `/>` at the end of a
      // line, which is how Prettier always ends a multi-line tag, and which
      // a `"& > *"` selector inside `sx` cannot look like.
      let attrs = "";
      for (let j = tagLine; j < Math.min(lines.length, tagLine + 30); j++) {
        attrs += lines[j] + "\n";
        if (/\/?>\s*$/.test(lines[j])) break;
      }
      if (RENDERS_IFRAME.test(attrs)) continue;
      overrides.push(
        `${name}:${i + 1}  <${tag} title=…>: hovers are ours — use IconLabel / Explainer / HoverCard, ` +
          `and TruncatedText / MeasuredHover to unroll cut text.`,
      );
    }
  }
}

/** The comment block right above line `at` (0-based) — `//` lines, a
 *  `{/* … *\/}` or a `/* … *\/`, as Prettier leaves them — as one string. */
function commentAbove(lines, at) {
  const out = [];
  let inBlock = false;
  for (let j = at - 1; j >= 0 && j > at - 12; j--) {
    const l = lines[j].trim();
    if (inBlock) {
      out.unshift(l);
      if (/^(?:\{\s*)?\/\*/.test(l)) inBlock = false;
      continue;
    }
    if (l.startsWith("//")) out.unshift(l);
    else if (/\*\/\s*\}?$/.test(l)) {
      out.unshift(l);
      inBlock = !/^(?:\{\s*)?\/\*/.test(l);
    } else break;
  }
  return out.join(" ");
}

/** Per file outside the design system: the matches of `re` NOT excused by
 *  `// <tag>: <reason>` in the comment right above their line. */
function countUnallowed(re, tag) {
  const allow = new RegExp(`${tag}:\\s*\\S`);
  const out = {};
  for (const file of sources()) {
    const name = relative(SRC, file).replaceAll("\\", "/");
    if (name === "components.tsx") continue;
    const text = readFileSync(file, "utf8").replace(/\r\n/g, "\n");
    const lines = text.split("\n");
    let n = 0;
    for (const m of text.matchAll(re)) {
      const line = text.slice(0, m.index).split("\n").length - 1;
      if (!allow.test(commentAbove(lines, line))) n++;
    }
    if (n > 0) out[name] = n;
  }
  return out;
}

// A genuine dialog or panel that is neither says why above it:
// `// pick-surface-allow: <reason>`.
const pickCounts = countUnallowed(/<(?:Menu|Popover|Dialog)\b/g, "pick-surface-allow");

// ONE ROW, ONE MENU. A right-click opens the menu of
// the thing under the pointer, and that thing says so: it wears the hover
// outline, its menu names it and rings it, and the menu of the thing around
// it is one row away. All of that comes from `rowMenuProps` / `RowMenu` /
// `useControlMenus` in components.tsx — a hand-written `onContextMenu=`
// gets none of it, or worse, does something unseen. One that must stay
// says why: `// context-menu-allow: <reason>`.
const contextCounts = countUnallowed(/\bonContextMenu=/g, "context-menu-allow");

// ONE QUESTION, ONE CONTROL. A button group answered
// three questions that looked alike: which view, which value, is it on. A
// view is `ViewTabs`, a value a captioned `ValueRow`, a flag a `Switch` or a
// `FlagTile` (components.tsx). A raw `<ToggleButtonGroup` is none of them,
// unless `// toggle-group-allow: <reason>` above it says what it is instead.
const groupCounts = countUnallowed(/<ToggleButtonGroup\b/g, "toggle-group-allow");

// EVERY CHAMPION FACE NAMES ITS SOURCE. A
// portrait — `<ChampAvatar`, `<ArtAvatar`, `<Face`,
// `<GameIcon kind="hero"` — drawn outside a `<ChampFace>` decides for itself
// what its hover shows, which is how the app grew six card bodies and three
// ways to say "never met". `ChampFace` requires a `FaceSource`, and the
// resolver (`faceCard.tsx`) owns every card and fallback. Counted by the AST,
// so a face already inside one is not counted. NO EXCUSE COMMENT: a face that
// deliberately opens no card says so in its source (`noCard` with a reason).
// The only exemption is a primitive's OWN definition, where one portrait
// primitive draws another (ChampGridCell draws a ChampAvatar).
const faceCounts = {};
{
  const ts = createRequire(import.meta.url)("typescript");
  const FACE_TAGS = new Set(["ChampAvatar", "ArtAvatar", "Face"]);
  // The primitives themselves, by the ONE file each is defined in: inside
  // their own bodies they compose. A function of the same name anywhere else
  // is not exempt. FaceStrip builds each portrait and wraps it in ChampFace;
  // its type already requires a source for every face (`sourceOf`).
  const PRIMITIVES = new Map([
    ["ChampAvatar", "rosterPicker.tsx"],
    ["ArtAvatar", "rosterPicker.tsx"],
    ["FaceStrip", "rosterPicker.tsx"],
    ["Face", "moveList.tsx"],
    ["ChampGridCell", "optimizer/champRows.tsx"],
  ]);
  for (const file of globSync("**/*.tsx", { cwd: SRC }).map((rel) => join(SRC, rel))) {
    const name = relative(SRC, file).replaceAll("\\", "/");
    const text = readFileSync(file, "utf8");
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    let n = 0;
    const visit = (node, inFace, inPrimitive) => {
      const open = ts.isJsxElement(node)
        ? node.openingElement
        : ts.isJsxSelfClosingElement(node)
          ? node
          : null;
      const tag = open?.tagName.getText(sf);
      if (open && !inFace && !inPrimitive) {
        const hero =
          tag === "GameIcon" &&
          open.attributes.properties.some(
            (p) =>
              ts.isJsxAttribute(p) &&
              p.name.getText(sf) === "kind" &&
              p.initializer?.getText(sf) === '"hero"',
          );
        if (FACE_TAGS.has(tag) || hero) n++;
      }
      const fn =
        (ts.isFunctionDeclaration(node) && node.name?.getText(sf)) ||
        (ts.isVariableDeclaration(node) && node.name.getText(sf)) ||
        null;
      ts.forEachChild(node, (c) =>
        visit(
          c,
          inFace || tag === "ChampFace",
          inPrimitive || (fn != null && PRIMITIVES.get(fn) === name),
        ),
      );
    };
    visit(sf, false, false);
    if (n > 0) faceCounts[name] = n;
  }
}

// A raw `<Tooltip` outside the design system: the named three (IconLabel,
// Explainer, HoverCard) are the vocabulary; this counts what still is not
// spelled in it. One that must stay says why: `// raw-tooltip-allow: <reason>`.
const tooltipCounts = countUnallowed(/<Tooltip\b/g, "raw-tooltip-allow");

// ---------------------------------------------------------------------------
// ELLIPSED TEXT CAN BE READ. Text this app CUT — a
// one-line `textOverflow: ellipsis` or a `WebkitLineClamp` — must offer the
// whole string on hover, and always through the same idiom: `MeasuredHover`
// (or `TruncatedText`, which is `MeasuredHover` plus the clamp). Both arm the
// plate only while the text is ACTUALLY cut, which is the thing the native
// `title=` used to do for free and the reason a plain `Tooltip` is not the
// answer here — it would repeat a fully-readable line on every row of a list.
//
// Why this is not a proximity grep: it was written as one first and every
// covered site read as a violation. A clamp reaches its hover three ways, and
// only one of them is nearby —
//
//   - wrapped right there (`<MeasuredHover><Box sx={{…ellipsis}}/>`),
//   - through a SHARED sx const (`NAME_SX` in queueRail, declared 200 lines
//     from the rows that spread it),
//   - or from the CALLER, in another file entirely (`MiddleEllipsis` clamps,
//     and the `MaybeIconLabel` naming it whole sits around `StatAimButton`
//     in optimizer/tabs.tsx).
//
// So a clamp is resolved to the element that OWNS it, and a hover counts if
// it encloses that element, spreads into it, or wraps the component whose
// body holds it. What is left is a genuinely unreadable cut, and it fails.
// MUI's `noWrap` prop IS a one-line ellipsis (nowrap + hidden + ellipsis),
// so it counts as a clamp too (it had slipped past).
const CLAMP = /textOverflow\s*:\s*["']ellipsis["']|WebkitLineClamp|\bnoWrap\b(?!\s*=\s*\{\s*false)/;
const HOVER_IDIOM =
  /MeasuredHover|TruncatedText|MaybeIconLabel|IconLabel|HoverCard|ChampFace|Explainer/;
/** The same idiom as an OPENING TAG — what can wrap an element. */
const HOVER_TAG =
  /<(?:MeasuredHover|TruncatedText|MaybeIconLabel|IconLabel|HoverCard|ChampFace|Explainer)\b/;
/** The `NAME_SX = {…}` / `const TRUNCATES = {…}` a row spreads instead of
 *  spelling the clamp inline: the const's NAME is what the call sites carry,
 *  so a clamp inside one is judged where it is SPREAD, not where it is
 *  declared. */
const SX_CONST = /^\s*(?:export\s+)?const\s+([A-Z][A-Z0-9_]*(?:_SX)?)\s*(?::[^=]*)?=\s*\{/;
/** A component whose CALLER owns the hover. The clamp is inside its body, the
 *  plate is around its call site, and no window over one file can see both:
 *  `ChampGridCell` shows a short name and every caller wraps it in the
 *  `HoverCard` carrying the full one; `MiddleEllipsis` clamps and the
 *  `MaybeIconLabel` naming the text whole sits around `StatAimButton` in
 *  another file. Listing one is a CLAIM, so the guard verifies it: every call
 *  site must really be wrapped, and the entry is reported as dead the day the
 *  last one is. */
//  `SlotCell` ("A3") sits in a move row whose plate opens with the cast in
//  full; `IconBadge`'s one caller (the turn-order rail) wraps it in the
//  unit's `ChampFace`, whose info states the same position in words.
const HOVER_BY_CALLER = [
  "ChampGridCell",
  "MiddleEllipsis",
  "StatAimButton",
  "SlotCell",
  "IconBadge",
];
/** An sx FRAGMENT returned by a helper (`lineClamp(2)`), the function-shaped
 *  sibling of the shared consts above: the clamp lives in the helper and the
 *  hover belongs to whoever spreads it. */
const SX_HELPER = /^\s*(?:export\s+)?function\s+(lineClamp|truncates?)\b/i;
/** Is the element that owns the clamp at `at` enclosed by a hover?
 *
 *  INDENTATION, not a line count. A fixed window is what makes this check
 *  cry wolf: the `TruncatedText` covering the skill picker sits 59 lines
 *  above its clamp, and `RUN_LABEL_ONE_LINE` is declared five THOUSAND lines
 *  from the button it styles. Widening the window to reach them would let it
 *  match any hover anywhere nearby and stop meaning anything.
 *
 *  So: walk OUT to the enclosing JSX — every line indented less than the
 *  clamp's own element, up to the top of the expression — and take the
 *  hover only if it wraps at that lower depth. A sibling deeper in the tree
 *  (a hover on the badge NEXT to the cut text) never counts. */
function hoveredAround(lines, at) {
  const indentOf = (s) => /^(\s*)\S/.exec(s)?.[1].length ?? Infinity;
  // The element's own opening tag: the nearest `<Tag` at or above the clamp.
  let open = at;
  while (open > 0 && !/<[A-Za-z]/.test(lines[open])) open--;
  const depth = indentOf(lines[open]);
  // Out and up: a wrapper is a tag indented LESS than this element. Stop at
  // the start of the enclosing function/const — past it is another subject.
  //
  // Only a hover that is still OPEN here wraps it. A `</MeasuredHover>`, a
  // one-line `<TruncatedText … />`, or a hover whose element closed before
  // this one began is a SIBLING further up the tree — counting those let
  // one converted line quietly cover its untouched neighbours. Prettier
  // closes an element at its own indent, so a line at or under the hover's
  // indent between the two (other than the `>` ending a multi-line opening
  // tag) means it has closed.
  for (let j = open - 1; j >= 0 && j > open - 400; j--) {
    const line = lines[j];
    if (/^(?:export\s+)?(?:function|const|class)\s/.test(line)) break;
    const d = indentOf(line);
    if (d >= depth || !HOVER_TAG.test(line) || /\/>\s*$/.test(line)) continue;
    let closed = false;
    for (let k = j + 1; k < open && !closed; k++) {
      closed = indentOf(lines[k]) <= d && !/^\s*>\s*$/.test(lines[k]);
    }
    if (!closed) return true;
  }
  // And the tag itself may BE the hover (`<TruncatedText text={…} />`), or
  // carry one on the same line.
  return HOVER_IDIOM.test(lines.slice(open, at + 1).join("\n"));
}
const clampCounts = {};
for (const file of sources()) {
  const name = relative(SRC, file).replaceAll("\\", "/");
  const text = readFileSync(file, "utf8");
  const lines = text.split("\n");
  // A clamp inside one of these consts is charged to wherever the const is
  // spread; collect their names first so the walk below can recognise them.
  const sxConsts = new Map();
  // A component whose caller owns the hover: everything from its declaration
  // to the next top-level one is judged at the call sites instead.
  const byCaller = [];
  for (let i = 0; i < lines.length; i++) {
    const decl = /^\s*(?:export\s+)?function\s+(\w+)/.exec(lines[i]);
    if (decl == null || !HOVER_BY_CALLER.includes(decl[1])) continue;
    let end = lines.length;
    for (let j = i + 1; j < lines.length; j++) {
      if (/^(?:export\s+)?(?:function|const|class)\s/.test(lines[j])) {
        end = j;
        break;
      }
    }
    byCaller.push([i, end]);
  }
  for (let i = 0; i < lines.length; i++) {
    const h = SX_HELPER.exec(lines[i]);
    if (h != null) {
      // The helper's body, treated exactly like a shared const: charged to
      // whoever spreads it, not to the line that spells the clamp.
      for (let j = i; j < Math.min(lines.length, i + 25); j++) {
        if (CLAMP.test(lines[j])) sxConsts.set(h[1], [i, j]);
        if (/^\}/.test(lines[j]) && j > i) break;
      }
      continue;
    }
    const m = SX_CONST.exec(lines[i]);
    if (m == null) continue;
    let depth = 0;
    for (let j = i; j < Math.min(lines.length, i + 40); j++) {
      depth += (lines[j].match(/\{/g) ?? []).length - (lines[j].match(/\}/g) ?? []).length;
      if (CLAMP.test(lines[j])) sxConsts.set(m[1], [i, j]);
      if (depth <= 0 && j > i) break;
    }
  }
  // A line INSIDE a block comment is prose: a JSX `{/* … */}` note that
  // names `noWrap` on a continuation line is no clamp.
  // Each line as CODE only: block-comment text blanked, a comment carried
  // across lines included.
  const code = [];
  let open = false;
  for (const line of lines) {
    let out = "";
    let at = 0;
    while (at < line.length) {
      const next = line.indexOf(open ? "*/" : "/*", at);
      const end = next < 0 ? line.length : next;
      if (!open) out += line.slice(at, end);
      if (next < 0) break;
      at = next + 2;
      open = !open;
    }
    code.push(out);
  }
  let n = 0;
  for (let i = 0; i < lines.length; i++) {
    if (!CLAMP.test(code[i]) || /^\s*(?:\/\/|\*|\/\*)/.test(lines[i])) continue;
    // Inside a shared const? Then this LINE is not a call site — the spreads
    // are, and each is judged on its own below.
    const inConst = [...sxConsts.values()].some(([from, to]) => i >= from && i <= to);
    if (inConst) continue;
    // Inside a component whose callers carry the plate? Judged there.
    if (byCaller.some(([from, to]) => i >= from && i < to)) continue;
    // The hover may sit anywhere in the enclosing JSX. A generous window
    // upward (the wrapper and its comment) and a short one down (a clamp is
    // near the end of its own element) is what the three shapes above need.
    if (hoveredAround(lines, i)) continue;
    // A clamp aimed at a CHILD by class (`"& > .run-label"`) belongs to that
    // child, not to the element carrying the rule. The class names the
    // component (`RunLabel` renders `className="run-label"`), and if that one
    // is hovered by its caller the text is readable — checked, like every
    // `HOVER_BY_CALLER` entry, at its real call sites above.
    const selector = /["']&\s*>\s*\.([\w-]+)["']/.exec(
      lines.slice(Math.max(0, i - 8), i + 1).join("\n"),
    );
    if (
      selector != null &&
      HOVER_BY_CALLER.some((c) => c.toLowerCase() === selector[1].replaceAll("-", "").toLowerCase())
    ) {
      continue;
    }
    n++;
  }
  // A spread of a clamping const is a call site: judged where it is spread.
  for (const [constName, [from, to]] of sxConsts) {
    for (let i = 0; i < lines.length; i++) {
      if (i >= from && i <= to) continue;
      // A COMMENT naming the const is not a call site — the doc line above
      // `RunLabel` says "see `RUN_LABEL_ONE_LINE`" and was counted as a
      // second clamped element that does not exist.
      if (/^\s*(?:\/\/|\*|\/\*)/.test(lines[i])) continue;
      if (!new RegExp(`\\b${constName}\\b`).test(lines[i])) continue;
      if (hoveredAround(lines, i)) continue;
      n++;
    }
  }
  if (n > 0) clampCounts[name] = n;
}

// `HOVER_BY_CALLER` is a claim about OTHER files, so it is verified rather
// than trusted: each listed component must be wrapped in a hover at every
// call site. Without this the list is a permanent hole — delete the
// `HoverCard` around `ChampGridCell` and nothing would ever say so. It
// fails outright: the list is ours and short.
for (const comp of HOVER_BY_CALLER) {
  let callSites = 0;
  for (const file of sources()) {
    const fileName = relative(SRC, file).replaceAll("\\", "/");
    const lines = readFileSync(file, "utf8").split("\n");
    // Where each listed component's own body is, so a call from INSIDE
    // another one counts as covered: `MiddleEllipsis` is rendered by
    // `StatAimButton`, whose callers carry the plate. The hover is one level
    // further out than this file can see, and that level is already checked
    // at `StatAimButton`'s own call sites.
    const inListed = [];
    for (let i = 0; i < lines.length; i++) {
      const decl = /^\s*(?:export\s+)?function\s+(\w+)/.exec(lines[i]);
      if (decl == null || !HOVER_BY_CALLER.includes(decl[1])) continue;
      let end = lines.length;
      for (let j = i + 1; j < lines.length; j++) {
        if (/^(?:export\s+)?(?:function|const|class)\s/.test(lines[j])) {
          end = j;
          break;
        }
      }
      inListed.push([i, end]);
    }
    for (let i = 0; i < lines.length; i++) {
      if (!new RegExp(`<${comp}\\b`).test(lines[i])) continue;
      callSites++;
      if (inListed.some(([from, to]) => i >= from && i < to)) continue;
      // The plate may be the tag right above, or a `hovered` wrapper built a
      // few lines below the element it wraps — both are "around this call".
      const win = lines.slice(Math.max(0, i - 12), Math.min(lines.length, i + 30)).join("\n");
      if (HOVER_IDIOM.test(win) || hoveredAround(lines, i)) continue;
      overrides.push(
        `${fileName}:${i + 1}  <${comp}> clamps its text and is listed as hovered BY ITS CALLER — but this call site wraps it in no hover. Wrap it, or take the component off HOVER_BY_CALLER in check-ui-tokens.mjs.`,
      );
    }
  }
  if (callSites === 0) {
    overrides.push(
      `HOVER_BY_CALLER lists <${comp}>, which no longer has any call site — drop it from check-ui-tokens.mjs.`,
    );
  }
}

const counts = {};
for (const file of sources()) {
  const name = relative(SRC, file).replaceAll("\\", "/");
  if (EXEMPT.has(name.split("/").pop())) continue;
  const text = readFileSync(file, "utf8");
  let n = 0;
  for (const re of PATTERNS)
    for (const m of text.matchAll(re)) if (!EXEMPT_VALUE.test(m[1].trim())) n++;
  if (n > 0) counts[name] = n;
}

// Every per-file count: today's findings, and what each one means. Any
// entry fails the build.
const COUNTS = [
  {
    now: counts,
    what: "raw style values (move them into theme.ts/components.tsx)",
  },
  {
    now: pickCounts,
    what: "raw Menu/Popover/Dialog — a list you pick from is a PickMenu, verbs a VerbMenu, a panel an AnchoredPanel, a dialog an AppDialog (components.tsx); or say why above it: // pick-surface-allow: <reason>",
  },
  {
    now: tooltipCounts,
    what: "raw <Tooltip> — a hover is an IconLabel (a name), an Explainer (prose about a named control) or a HoverCard (a preview); or say why above it: // raw-tooltip-allow: <reason>",
  },
  {
    now: contextCounts,
    what: "hand-written onContextMenu — a thing's right-click is rowMenuProps + RowMenu, a control's is useControlMenus (components.tsx); or say why above it: // context-menu-allow: <reason>",
  },
  {
    now: groupCounts,
    what: "raw ToggleButtonGroup — a view is ViewTabs, a value a ValueRow (captioned), a flag a Switch or FlagTile (components.tsx); or say why above it: // toggle-group-allow: <reason>",
  },
  {
    now: faceCounts,
    what: "a champion portrait outside <ChampFace> — wrap it so it opens her card (champFaceParts.tsx).",
  },
  {
    // Text we CUT must offer itself whole on hover.
    now: clampCounts,
    what: "ellipsed text with no hover — wrap it in MeasuredHover (or use TruncatedText) so the cut string can still be read.",
  },
];

// ---------------------------------------------------------------------------
// The title of a hover plate is a NAME, never a sentence.
// `IconLabel` / `MaybeIconLabel` / `IconLabelPlate` draw their
// `label` as the plate's title and give it to the control as its name; a
// sentence there is a name nobody can say, and the same kind of text sat in
// the title on one control and under it on the next. A sentence goes in `detail` under the name (an icon-only control)
// or in an `Explainer` (a control that shows its own words, and every reason
// a control is dead). HARD rule: every catalog string a `label` can resolve
// to — each branch of a ternary or `??` — must not end in . ! ? or hold a
// line break. A label built at run time (a reason passed in) is not visible
// here; review holds those.
// ---------------------------------------------------------------------------
{
  const ts = createRequire(import.meta.url)("typescript");
  const catalog = Object.fromEntries(
    catalogEntries(join(SRC, "i18n", "catalogs", "en-US.ts")).map((e) => [e.key, e.value]),
  );
  const messageKeys = Object.values(
    JSON.parse(readFileSync(join(SRC, "..", "shared", "app-messages.json"), "utf8")).messages,
  ).map((m) => m.key);
  // What a menu row may draw itself: the state of a value, never a verb.
  const VALUE_ICONS = /^(CheckBox|RadioButton)/;
  const VERB_MARKS = new Set(["BinIcon", "ReserveMark", "OptimizeMark"]);
  const MENU_ROWS = new Set(["MenuRow", "SubmenuRow", "PickMenuFooterRow"]);
  const NAME_TAGS = new Set(["IconLabel", "MaybeIconLabel", "IconLabelPlate"]);
  // "…" is not a sentence end: it closes a NAME that opens a dialog ("Save as…").
  const SENTENCE = /[.!?]\s*$|\n/;
  for (const file of globSync("**/*.tsx", { cwd: SRC }).map((rel) => join(SRC, rel))) {
    const name = relative(SRC, file).replaceAll("\\", "/");
    const text = readFileSync(file, "utf8");
    const lines = text.split("\n");
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const visit = (n) => {
      const open = ts.isJsxElement(n) ? n.openingElement : ts.isJsxSelfClosingElement(n) ? n : null;
      if (open && NAME_TAGS.has(open.tagName.getText(sf))) {
        const attr = open.attributes.properties.find(
          (p) => ts.isJsxAttribute(p) && p.name.getText(sf) === "label",
        );
        const expr = attr?.initializer;
        const said = [];
        if (expr && ts.isStringLiteral(expr)) said.push(expr.text);
        else if (expr) {
          for (const m of expr.getText(sf).matchAll(/\bt\(\s*"([^"]+)"/g)) {
            if (catalog[m[1]] != null) said.push(catalog[m[1]]);
          }
        }
        for (const s of said.filter((x) => SENTENCE.test(x))) {
          const line = sf.getLineAndCharacterOfPosition(open.getStart(sf)).line + 1;
          overrides.push(
            `${name}:${line}  <${open.tagName.getText(sf)} label="${s.replace(/\n/g, "\\n")}">: ` +
              `the hover title is a NAME — put the sentence in \`detail\`, or use Explainer.`,
          );
        }
      }
      // EVERY MENU ROW WEARS AN ICON: a verb is found by
      // its icon before its word. `MenuRow` requires one, so tsc finds a row
      // without; what tsc cannot see is a verb drawn as a bare `MenuItem` (one
      // with an `onClick` — a `Select`'s option has none). HARD rule; a value
      // that draws its own icon says so on the line above it:
      // `// menu-icon-allow: <reason>` (or the same inside `{/* … */}`).
      if (
        open?.tagName.getText(sf) === "MenuItem" &&
        name !== "components.tsx" &&
        open.attributes.properties.some(
          (p) => ts.isJsxAttribute(p) && p.name.getText(sf) === "onClick",
        )
      ) {
        const line = sf.getLineAndCharacterOfPosition(open.getStart(sf)).line;
        const above = lines[line - 1] ?? "";
        if (!/menu-icon-allow:\s*\S/.test(above))
          overrides.push(
            `${name}:${line + 1}  <MenuItem onClick> — a menu's verb is a MenuRow with the icon the verb wears elsewhere, or say why above it: // menu-icon-allow: <reason>`,
          );
      }
      // ...AT THE THEME'S ONE SIZE: the MuiMenuItem
      // override sizes it, so a size at the call site does nothing. HARD rule.
      if (open && MENU_ROWS.has(open.tagName.getText(sf))) {
        const icon = open.attributes.properties.find(
          (p) => ts.isJsxAttribute(p) && p.name.getText(sf) === "icon",
        );
        if (icon && /fontSize|actionGlyph/.test(icon.getText(sf))) {
          const line = sf.getLineAndCharacterOfPosition(icon.getStart(sf)).line + 1;
          overrides.push(
            `${name}:${line}  <${open.tagName.getText(sf)} icon> sets its own size — the theme sizes a menu's icons (CONTROLS.menuGlyph); drop it.`,
          );
        }
      }
      // ONE VERB, ONE ICON: a menu's verb takes its icon
      // from the table in menuIcons.tsx, as a <MenuRow> or as a control menu's
      // { label, icon, run }. HARD rule.
      const prop = (k) =>
        ts.isObjectLiteralExpression(n)
          ? n.properties.find((p) => ts.isPropertyAssignment(p) && p.name.getText(sf) === k)
          : undefined;
      const rowIcon =
        open && MENU_ROWS.has(open.tagName.getText(sf))
          ? open.attributes.properties.find(
              (p) => ts.isJsxAttribute(p) && p.name.getText(sf) === "icon",
            )
          : prop("label") && prop("run") && prop("icon");
      if (rowIcon) {
        const own = (x) => {
          const tag = ts.isJsxSelfClosingElement(x) ? x.tagName.getText(sf) : null;
          const drawn = tag && text.includes(`import ${tag} from "@mui/icons-material/`);
          if (tag && (VERB_MARKS.has(tag) || (drawn && !VALUE_ICONS.test(tag))))
            overrides.push(
              `${name}:${sf.getLineAndCharacterOfPosition(x.getStart(sf)).line + 1}  <${tag}> on a menu row — a verb's icon is <MenuIcon of="…" />; a new verb gets its own icon in menuIcons.tsx.`,
            );
          ts.forEachChild(x, own);
        };
        own(rowIcon);
      }
      // ...and no two verbs share one.
      if (ts.isVariableDeclaration(n) && n.name.getText(sf) === "MENU_ICONS") {
        const verbOf = new Map();
        const table = (x) => {
          if (ts.isPropertyAssignment(x)) {
            const icon = x.initializer.getText(sf);
            const verb = x.name.getText(sf);
            if (verbOf.has(icon))
              overrides.push(
                `${name}  ${verb} and ${verbOf.get(icon)} share ${icon} — one icon, one verb.`,
              );
            verbOf.set(icon, verb);
          }
          ts.forEachChild(x, table);
        };
        table(n);
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);

    // QUOTES WITH THE BLUE (docs/wording.md rule 21). A string holding
    // “{slot}” is drawn blue only through hoverMarks (InfoTip, Explainer,
    // IconLabel and TipContent do it); the same string as bare JSX text stays
    // plain. Fails outright: wrap it in hoverMarks(...) or hand it to
    // a tip/detail.
    for (const { line, key } of unwrappedQuotes(ts, sf, catalog, messageKeys))
      overrides.push(
        `${name}:${line}  "${key}": a quoted slot rendered as plain text — wrap it in hoverMarks(...) so the name shows blue.`,
      );
  }
}

let failed = false;

if (overrides.length > 0) {
  for (const at of overrides) console.error(`LOOK OVERRIDE  ${at}`);
  failed = true;
}
for (const { now, what } of COUNTS) {
  for (const [file, n] of Object.entries(now)) {
    console.error(`FOUND  ${file}: ${n} ${what}`);
    failed = true;
  }
}
console.log(
  failed
    ? "check:ui FAILED — raw style values, look overrides, native hovers, or hand-built pick surfaces."
    : "check:ui OK (theme owns every control's look).",
);
process.exit(failed ? 1 : 0);

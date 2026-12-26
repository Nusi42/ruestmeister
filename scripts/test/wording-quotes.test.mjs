// Rule 21 self-test: the key classes, the typed-quote check and the
// unwrapped-quote check (check:ui). Add a case per new per-key check.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import {
  allowedAbove,
  bareCountedPlurals,
  bareSlots,
  keyClasses,
  labelKeys,
  lowercaseKeys,
  namesFinder,
  pluralOther,
  slotLabels,
  startsLowercase,
  typedQuotes,
  quotedNames,
} from "../lib/wording-keys.mjs";
import { unwrappedQuotes } from "../lib/unwrapped-quotes.mjs";

const rules = readFileSync(new URL("../../docs/wording.md", import.meta.url), "utf8");
const { hover, explain } = keyClasses(rules);
const ts = createRequire(import.meta.url)("typescript");

test("quoted slot is fine, a typed name is not", () => {
  assert.deepEqual(typedQuotes("Click “{stop}” first."), []);
  assert.deepEqual(typedQuotes("Click “Stop” first."), ["Stop"]);
  assert.deepEqual(typedQuotes("Set “{a}” and “Members”."), ["Members"]);
});

test("a quote around a name slot is refused, a control slot passes", () => {
  assert.deepEqual(quotedNames('Delete "{name}"?'), ["{name}"]);
  assert.deepEqual(quotedNames("Loaded “{name}”."), ["{name}"]);
  assert.deepEqual(quotedNames('Left out by "{filter}"'), ["{filter}"]);
  assert.deepEqual(quotedNames("Click “{stop}” first."), []);
  assert.deepEqual(quotedNames("Loaded {name}."), []);
});

test("key classes come from the rule file", () => {
  assert.ok(hover.test("liveDraft.callsLead"));
  assert.ok(hover.test("liveRoles.tip"), "a bare last segment counts");
  assert.ok(hover.test("enemy.pointPlace"));
  assert.ok(!hover.test("plan.menu.inOff"));
  // explanation keys get the quote check but are not hovers: no length limits
  assert.ok(explain.test("plan.menu.inOff"));
  assert.ok(!hover.test("plan.menu.inOff"));
  assert.ok(!explain.test("liveDraft.callsLead"));
});

const catalog = { "a.quoted": "Open “{page}” first.", "a.plain": "Nothing here." };
const find = (src) =>
  unwrappedQuotes(ts, ts.createSourceFile("x.tsx", src, ts.ScriptTarget.Latest, true), catalog).map(
    (r) => r.key,
  );

test("check:ui — wrapped quote passes, bare fails", () => {
  assert.deepEqual(find(`const X = () => <p>{hoverMarks(t("a.quoted", { page: "p" }))}</p>;`), []);
  assert.deepEqual(find(`const X = () => <InfoTip tip={t("a.quoted")} />;`), []);
  assert.deepEqual(find(`const X = () => <p>{t("a.plain")}</p>;`), []);
  assert.deepEqual(find(`const X = () => <p>{t("a.quoted", { page: "p" })}</p>;`), ["a.quoted"]);
  assert.deepEqual(find(`const X = () => <p>{ok ? t("a.quoted") : null}</p>;`), ["a.quoted"]);
});

test("check:ui — a computed key, a helper and a backend message are followed", () => {
  const msgs = (src) =>
    unwrappedQuotes(ts, ts.createSourceFile("x.tsx", src, ts.ScriptTarget.Latest, true), catalog, [
      "a.quoted",
    ]).map((r) => r.key);
  assert.deepEqual(find(`const X = () => <p>{t(ok ? "a.quoted" : "a.plain")}</p>;`), ["a.quoted"]);
  assert.deepEqual(find(`const K = { x: "a.quoted" }; const X = () => <p>{t(K[k])}</p>;`), [
    "a.quoted",
  ]);
  assert.deepEqual(find(`const R = [{ what: "a.quoted" }]; const X = () => <p>{t(r.what)}</p>;`), [
    "a.quoted",
  ]);
  assert.deepEqual(find(`const K = { x: "a.plain" }; const X = () => <p>{t(K[k])}</p>;`), []);
  assert.deepEqual(find(`const h = (t) => t("a.quoted"); const X = () => <p>{h(t)}</p>;`), [
    "a.quoted",
  ]);
  assert.deepEqual(
    find(`const h = (t) => hoverMarks(t("a.quoted")); const X = () => <p>{h(t)}</p>;`),
    [],
  );
  assert.deepEqual(msgs(`const X = () => <p>{uiMsg(t, m)}</p>;`), ["a.quoted"]);
  assert.deepEqual(msgs(`const X = () => <p>{hoverMarks(uiMsg(t, m))}</p>;`), []);
});

// Unmarked names: made-up labels, not the app's catalog.
const labels = { "roles.members": "Members", "roles.pickOrder": "Pick order", "x.arena": "Arena" };
const names = (key, text) => namesFinder(labels, ["Arena"])(key, text).map((r) => r.name);

test("label keys come from the props that name a control", () => {
  const keys = labelKeys([
    `<Card title={t("a.card")} /><SettingSwitch label={t("a.sw")} />`,
    `const tabs = [{ label: t("a.tab") }];`,
    `<Button onClick={go}>{t("a.go")}</Button>`,
    `<Typography>{t("a.prose")}</Typography><X tip={t("a.tip")} />`,
  ]);
  assert.deepEqual([...keys].sort(), ["a.card", "a.go", "a.sw", "a.tab"]);
});

test("label keys come from templates, ternaries, menus and the manuals' slots", () => {
  const keys = labelKeys(
    [
      `<Row label={t(\`a.mode.\${way}\`)} />`,
      `<Row label={on ? t("a.on") : t("a.off")} detail={t("a.why")} />`,
      `const rows = [{ label: busy ? t("a.busy") : t("a.idle"), tip: t("a.tip") }];`,
      `<MenuItem value="x">{t("a.item")}</MenuItem><ToggleButton value="y">{t("a.flat")}</ToggleButton>`,
      `lines: [["manual.a.x", { tab: "a.tab", pic: "manual.a.part" }]], elsewhere: ["a.menu"]`,
    ],
    ["a.mode.quick", "a.mode.auto", "a.mode.deep.no", "a.tip"],
  );
  assert.deepEqual([...keys].sort(), [
    "a.busy",
    "a.flat",
    "a.idle",
    "a.item",
    "a.menu",
    "a.mode.auto",
    "a.mode.quick",
    "a.off",
    "a.on",
    "a.tab",
  ]);
});

test("a label function's keys resolve through the helpers it calls", () => {
  const keys = labelKeys([
    `const auraName = (key: string) => auraKeyName(key, t);
     <KeyOrder label={auraName} /><KeyOrder label={(id) => t("a.inline")} />`,
    `export function auraKeyName(key: string, t: TranslateFn): string {
      return key === "x" ? t("a.skillStat") : key;
    }`,
    `<KeyOrder label={big} />
     function big() { ${"x;".repeat(200)} return t("a.tooFar"); }`,
    // A return type's braces are not the body.
    `<KeyOrder label={typed} />
     function typed(): { name: string } { return { name: t("a.typed") }; }`,
  ]);
  assert.deepEqual([...keys].sort(), ["a.inline", "a.skillStat", "a.typed"]);
});

test("a capitals name (ATK/DEF) counts at a sentence start, its stats alone do not", () => {
  const find = namesFinder({ "a.stat": "ATK/DEF" }, ["ATK", "DEF"]);
  assert.deepEqual(
    find("a.tip", "Leads.\nATK/DEF is the stat.").map((r) => r.name),
    ["ATK/DEF"],
  );
  assert.deepEqual(find("a.tip", "Hits by DEF or ATK."), []);
  assert.deepEqual(find("a.tip", "Leads.\n“{stat}” is the stat."), []);
});

test("unmarked names: a quoted slot passes, a plain label fails", () => {
  assert.deepEqual(names("roles.tip", "The “{members}” fill the places left."), []);
  assert.deepEqual(names("roles.tip", "The Members fill the places left."), ["Members"]);
  assert.deepEqual(names("roles.tip", "Picks go by the Pick order first."), ["Pick order"]);
  // a typed quote is the other check's finding, not this one's
  assert.deepEqual(names("roles.tip", "The “Members” fill the places left."), []);
  assert.deepEqual(typedQuotes("The “Members” fill the places left."), ["Members"]);
});

test("unmarked names: prose, sentence starts, own control and allowlist pass", () => {
  assert.deepEqual(names("roles.tip", "The members fill the places left."), []);
  assert.deepEqual(names("roles.tip", "Members fill the places left."), []);
  assert.deepEqual(names("roles.tip", "Picks first.\nMembers fill the rest."), []);
  assert.deepEqual(names("roles.membersTip", "The Members of the team."), []);
  assert.deepEqual(names("roles.tip", "Counts battles in the Arena."), []);
});

test("a name of two words counts at a sentence start in prose, not in a label", () => {
  const find = namesFinder({ "f.losses": "Losses in a row", "f.page": "Teams" });
  const hits = (text, starts) => find("f.tip", text, starts).map((r) => r.name);
  assert.deepEqual(hits("Losses in a row ends the farm.", true), ["Losses in a row"]);
  assert.deepEqual(hits("Losses in a row ends the farm.", false), [], "a label or log line");
  assert.deepEqual(hits("Teams keep it.", true), [], "one word at a start says nothing");
  assert.deepEqual(hits("It is on the Teams page.", true), [], "a page in plain words");
  assert.deepEqual(hits("Losses in a row", true), [], "the label itself, a heading");
});

test("unmarked names: the report says which key fills the slot", () => {
  const [hit] = namesFinder(labels)("roles.tip", "The Members fill the places left.");
  assert.equal(hit.from, "roles.members");
});

test("an allowed word does not hide a longer label that holds it", () => {
  const find = (text) =>
    namesFinder({ "f.tab": "Food & brews", "f.run": "Run" }, ["Food", "Optimizer Run"])(
      "a.tip",
      text,
    ).map((r) => r.name);
  assert.deepEqual(find("Set on the Food & brews tab."), ["Food & brews"]);
  assert.deepEqual(find("Relics level on Food."), []);
  assert.deepEqual(find("Starts an Optimizer Run."), []);
});

test("a slot filled with a control's label needs its quotes", () => {
  const slots = slotLabels([
    `t("a.tip", { tab: t("a.tab"), n: count, who: t("a.word") })`,
    `t("b.tip", {
       tab: t("a.tab"),
     })`,
  ]);
  assert.deepEqual(slots.get("a.tip"), { tab: "a.tab", who: "a.word" });
  const isName = (key) => key === "a.tab";
  assert.deepEqual(bareSlots("Set on the {tab} tab by {who}.", slots.get("a.tip"), isName), [
    { slot: "tab", from: "a.tab" },
  ]);
  assert.deepEqual(bareSlots("Set on the “{tab}” tab.", slots.get("b.tip"), isName), []);
  assert.deepEqual(bareSlots("No slots.", undefined, isName), []);
});

test("a wording-allow comment above a key exempts it", () => {
  const lines = [
    "  // wording-allow: the game prints it so",
    '  "a.tip": "The Members fill it.",',
    '  "b.tip": "x",',
  ];
  assert.ok(allowedAbove(lines, 2));
  assert.ok(!allowedAbove(lines, 3));
});

test("rule 6: only a key that continues a sentence may start lowercase", () => {
  const { may } = lowercaseKeys(rules);
  assert.ok(startsLowercase("turned off"));
  assert.ok(!startsLowercase("eHP"), "a word with its own capitals is a name");
  assert.ok(!startsLowercase("{n} turns"), "a slot is not a word");
  assert.ok(!startsLowercase("Turned off"));
  assert.ok(may("teams.stateDriftedMid") && may("filter.wearer.chip") && may("settings.coresUnit"));
  assert.ok(may("cond.hpBelow") && may("fieldedTeam.preCond.power"), "a listed area");
  assert.ok(!may("plan.why.switchedOff") && !may("battleRun.won"));
});

test("rule 8: a count before a plural noun needs its plural form", () => {
  assert.deepEqual(bareCountedPlurals("{pieces} pieces would move"), ["{pieces} pieces"]);
  assert.deepEqual(bareCountedPlurals("Who keeps the {count} contested pieces?"), [
    "{count} contested pieces",
  ]);
  assert.deepEqual(bareCountedPlurals("{count} {count|one:piece is|other:pieces are} here"), []);
  // Not a count, or not a noun.
  assert.deepEqual(bareCountedPlurals("With {area} bonuses"), []);
  assert.deepEqual(bareCountedPlurals("{n} is up"), []);
  assert.deepEqual(bareCountedPlurals("Tick the {count} your rules sell"), []);
  assert.equal(pluralOther("{n} {n|one:turn|other:turns} left"), "{n} turns left");
});

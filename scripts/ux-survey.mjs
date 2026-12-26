#!/usr/bin/env node
// The responsive-layout survey: every page and tab at six window sizes and
// display scalings, on the made-up demo account against the mocked backend,
// scored by the layout gates below. Run it after a change to a page's layout;
// an ordinary `npm run test:e2e` skips the spec (`UX_SURVEY` makes it run).
//
//   npm run ux:survey -- [--out=<dir>] [--pages=farm,arena] [--vp=G,R] [--built]
//
// --built reuses the last `npm run build:bundle`. It writes
// `<out>/shots/*.png`, `<out>/metrics.json`, the gate table `<out>/gate.md`
// and every finding in `<out>/gate-detail.txt`, and exits 1 when a gate
// counts anything. The gates (what each counts per shot):
//   A overlaps         two controls cover each other
//   B sideways         the page, not a box, scrolls sideways (a table that
//                      scrolls in its own box with a pinned first cell is exempt)
//   C cut text         clipped text with no hover that shows it whole
//   D tabs             a tab seen at the widest size is missing, or will not open
//   E touch            a target too small or stolen by another, a hover with no tap
//   F holes            empty lanes in a card grid (wide sizes); the Battle
//                      ally card below the fold on a phone
//   G toolbars         a toolbar that wraps
//   I misplaced        a control with a wide empty stretch on its left, or a
//                      lone child centred in a box over twice its width
//   W more not at end  a row's ⋯ that is not its last control
//   X column pager     tabs that split one table's columns by width
//   Y stacked rows     a table row whose cells stack onto several lines
//   Z scroll rules     a box that scrolls inside another, a tab strip that
//                      scrolls away, a card head that leaves while its card
//                      shows, a fade, a card that scrolls inside on a phone,
//                      a scroll owner that flips between two sizes of one
//                      size class, a card alone in its column that its
//                      column or the page scrolls (its body should), or
//                      that stands alone in its column beside others and
//                      scrolls their shared box, a box that scrolls under a
//                      pinned tab strip (not on a phone or a flow page), a
//                      pinned card head that is not opaque, a fitted list
//                      whose rows reach past it by less than a pixel
//   R repeated words   (reported, never fails) a catalog phrase seen six
//                      times or more in one view — a glyph's candidate
//                      (`docs/ui-rules.md`, "A glyph before a word")
// Details live with each measurement in `tests/playwright/ux-survey.spec.ts`.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const VPS = ["C", "E", "G", "S", "T", "P", "Q", "R"];
const COLS = ["A", "B", "C", "D", "E", "F", "G", "I", "W", "X", "Y", "Z", "R"];
/** Gates that report and never fail the run. */
const REPORT_ONLY = new Set(["R"]);

const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const out = path.resolve(arg("out") ?? path.join(tmpdir(), "ruestmeister-ux-survey"));
const pages = arg("pages");
const vps = arg("vp");

// A filtered run adds to the last one's shots; a whole run starts clean.
if (!pages && !vps && existsSync(out)) rmSync(out, { recursive: true, force: true });

const run = spawnSync("npx playwright test ux-survey.spec.ts --project=chromium --reporter=line", {
  stdio: "inherit",
  shell: true,
  env: {
    ...process.env,
    UX_SURVEY: "1",
    UX_EXTRA: "1",
    UX_OUT: out,
    ...(pages ? { UX_PAGES: pages } : {}),
    ...(vps ? { UX_VP: vps } : {}),
    ...(process.argv.includes("--built") ? { PLAYWRIGHT_BUNDLE_BUILT: "1" } : {}),
  },
});
if (run.status !== 0) process.exit(run.status ?? 1);

const dir = path.join(out, "metrics");
const all = readdirSync(dir)
  .filter((f) => f.endsWith(".json"))
  .map((f) => JSON.parse(readFileSync(path.join(dir, f), "utf8")));
writeFileSync(path.join(out, "metrics.json"), JSON.stringify(all, null, 1));

// D compares each size's tabs with the widest size's.
const seenAtC = {};
for (const m of all) if (m.viewport === "C") seenAtC[m.page] = new Set(m.tabsSeen ?? []);

const rows = [];
const detail = [];
all.sort(
  (a, b) => a.page.localeCompare(b.page) || VPS.indexOf(a.viewport) - VPS.indexOf(b.viewport),
);
for (const m of all) {
  const c = Object.fromEntries(COLS.map((k) => [k, 0]));
  const add = (k, list, where) => {
    c[k] += list.length;
    for (const x of list) detail.push(`${k} ${where} ${x}`);
  };
  for (const r of m.records) {
    const g = r.gate;
    if (!g) continue;
    add("A", g.overlaps, r.file);
    add("B", g.sideways, r.file);
    add("C", g.cutNoHover, r.file);
    add(
      "E",
      [
        ...g.stolen,
        ...g.smallTargets.map((x) => `small ${x}`),
        ...g.hoverNoTap.map((x) => `notap ${x}`),
      ],
      r.file,
    );
    if (["C", "E", "G"].includes(m.viewport)) add("F", g.laneHoles, r.file);
    if (m.page === "battle" && ["Q", "R"].includes(m.viewport) && r.tabs[0] === "open")
      add("F", g.allyTop == null || g.allyTop > 360 ? [`ally card top ${g.allyTop}`] : [], r.file);
    add("G", g.toolbarWraps, r.file);
    add("I", g.misplaced, r.file);
    add("W", g.moreNotEnd ?? [], r.file);
    // A gate the spec did not measure counts, so a spec that drops one shows.
    add("X", g.columnPager ?? ["(not measured)"], r.file);
    add("Y", g.stackedRows ?? ["(not measured)"], r.file);
    add("Z", g.scrollRules ?? ["(not measured)"], r.file);
    add("R", g.repeated ?? ["(not measured)"], r.file);
    for (const x of g.exempt) detail.push(`exempt ${r.file} ${x}`);
  }
  const missing = [...(seenAtC[m.page] ?? [])].filter((t) => !(m.tabsSeen ?? []).includes(t));
  const stuck = m.notes.filter(
    (n) => n.startsWith("tab not clickable") || n.startsWith("prep failed"),
  );
  add("D", [...missing.map((t) => `missing tab ${t}`), ...stuck], `${m.page}@${m.viewport}`);
  rows.push({ page: m.page, vp: m.viewport, ...c });
}

// Z also holds one scroll owner per size class (`useWindowShape`): the same
// page and tab, at two sizes of one class, never differ in a fitted list's
// choice (fit or grow) nor in whether the page or a card scrolls (a size where
// all of it fits says nothing).
const sizeClass = (w) =>
  w < 600 ? "phone" : w < 700 ? "narrow" : w < 1200 ? "medium" : "expanded";
const owners = new Map();
for (const m of all)
  for (const r of m.records) {
    const o = r.gate?.scrollOwner;
    if (!o) continue;
    const key = `${m.page}|${r.tabs.join(">")}|${sizeClass(r.viewport.w)}`;
    if (!owners.has(key)) owners.set(key, []);
    owners.get(key).push({ m, r, o });
  }
for (const [key, seen] of owners) {
  if (seen.length < 2) continue;
  const [first, ...rest] = seen;
  for (const s of rest) {
    const flips = [];
    for (const f of s.o.fits) {
      const [card] = f.split("=");
      const was = first.o.fits.find((x) => x.split("=")[0] === card);
      if (was && was !== f)
        flips.push(
          `${card} ${was.split("=")[1]}@${first.m.viewport} ${f.split("=")[1]}@${s.m.viewport}`,
        );
    }
    const kind = (n) => n?.split(" ")[0];
    if (first.o.now && s.o.now && kind(first.o.now) !== kind(s.o.now))
      flips.push(`${first.o.now}@${first.m.viewport} ${s.o.now}@${s.m.viewport}`);
    const row = rows.find((x) => x.page === s.m.page && x.vp === s.m.viewport);
    row.Z += flips.length;
    for (const x of flips) detail.push(`Z ${s.r.file} owner flips in ${key.split("|")[2]}: ${x}`);
  }
}

let md = `| page | ${VPS.join(" | ")} |\n|---|${VPS.map(() => "---").join("|")}|\n`;
for (const p of new Set(rows.map((r) => r.page))) {
  const cells = VPS.map((v) => {
    const r = rows.find((x) => x.page === p && x.vp === v);
    if (!r) return "-";
    const bad = COLS.filter((k) => r[k]).map((k) => `${k}${r[k]}`);
    return bad.length ? bad.join(" ") : "pass";
  });
  md += `| ${p} | ${cells.join(" | ")} |\n`;
}
const total = Object.fromEntries(COLS.map((k) => [k, rows.reduce((s, r) => s + r[k], 0)]));
md += `\nTotals: ${COLS.map((k) => `${k}=${total[k]}`).join(" ")}\n`;
writeFileSync(path.join(out, "gate.md"), md);
writeFileSync(path.join(out, "gate-detail.txt"), detail.join("\n"));
console.log(`\n${md}\nShots and findings: ${out}`);
process.exit(COLS.some((k) => !REPORT_ONLY.has(k) && total[k] > 0) ? 1 : 0);

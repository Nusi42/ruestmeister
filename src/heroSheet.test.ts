/**
 * `heroSheetAt` against the fixture the Rust twin (`damage::hero_sheet_at`)
 * is also tested on — one expectation, two implementations, so neither can
 * drift alone.
 *
 * Run: `npm run test:unit`.
 */
import { heroSheetAt } from "./optimizer/model";
import fixture from "../tests/fixtures/hero-sheet-at.json";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`heroSheet: ${what}`);
};

for (const c of fixture.cases) {
  const got = heroSheetAt({ ...c.base, boss: false, topAscension: 0 }, c.level, c.grade);
  ok(
    JSON.stringify(got) === JSON.stringify(c.sheet),
    `type ${c.typeId} at ${c.level}:${c.grade} gave ${JSON.stringify(got)}`,
  );
}

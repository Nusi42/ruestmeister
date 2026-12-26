// The map the app takes pictures out of the installed game by
// (docs/reference/data/picture-files.json) names one for all a player can own.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path) => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), "utf8"));
const { families } = read("docs/reference/data/picture-files.json");
const names = (kind) =>
  new Set(
    Object.values(families[kind])
      .flat()
      .flatMap((e) => (typeof e === "string" ? [e.split("/").pop()] : e.slice(1))),
  );
const missing = (kind, rows) => rows.filter((r) => !names(kind).has(String(r.id))).map((r) => r.id);

test("every champion a player can own has a portrait", () => {
  const step = read("shared/game-surface.json").battle.skillKit.heroIdDivisor;
  const heroes = read("docs/reference/data/hero-affinities.json").heroes.filter(
    (h) => h.id % step === 0 && !h.boss && h.faction && h.faction !== "Unknown",
  );
  assert.ok(heroes.length > 0);
  assert.deepEqual(missing("champs", heroes), []);
});

test("so has every relic, blessing and mastery", () => {
  assert.deepEqual(missing("relics", read("docs/reference/data/relics.json").relics), []);
  const { blessings } = read("docs/reference/data/blessings.json");
  for (const kind of ["blessings", "blessings-small"])
    assert.deepEqual(missing(kind, blessings), []);
  const { masteries } = read("docs/reference/data/mastery-tree.json");
  assert.deepEqual(missing("masteries", masteries), []);
});

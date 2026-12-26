/**
 * The relic's gemstones follow the game until a slot is changed: what counts
 * as a theorycraft (`stonesCrafted`), and the loader reading the picks
 * stored while the card had Score "Worn | Theorycraft".
 *
 * Run: `npm run test:unit`.
 */
import { mergeSettings, stonesCrafted, type UiChampion } from "./model";
import fixture from "../../tests/fixtures/optimizer-settings-before-stone-follow.json";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`stonePicks: ${what}`);
};

// Made-up champion: relic kind 87, two of kind 3 and an empty circle.
const champ = {
  relic: {
    typeId: 87,
    stones: [
      { shape: "Triangle", typeId: 3 },
      { shape: "Triangle", typeId: 3 },
      { shape: "Circle", typeId: null },
    ],
  },
} as unknown as UiChampion;
const crafted = (stonePicks: (number | null)[] | null, relicId: number | null = null) =>
  stonesCrafted({ ...mergeSettings({}), relicId, stonePicks }, champ);

ok(!crafted(null), "no pick follows the game");
ok(!crafted([3, null, 0]), "picks equal to the worn gemstones are no theorycraft");
ok(crafted([null, null, 80]), "a pick that differs is a theorycraft");
ok(crafted([0, null, null]), "emptying a slot that holds one is a theorycraft");
ok(!crafted([3, 3, 0], 87), "the worn relic named by its kind is still the worn one");
ok(crafted([80], 12), "a gemstone in a relic she does not wear is a theorycraft");
ok(!crafted([0], 12), "an empty slot in a relic she does not wear holds what it holds");
ok(!stonesCrafted({ ...mergeSettings({}), stonePicks: null }, null), "no champion, no pick");

// MIGRATION (Score "Worn | Theorycraft" retired).
ok(mergeSettings(fixture.worn).stonePicks === null, "Worn follows the game");
ok(
  mergeSettings(fixture.craftUnchanged).stonePicks === null,
  "Theorycraft with every slot kept follows the game",
);
ok(
  JSON.stringify(mergeSettings(fixture.craftPicked).stonePicks) === "[null,null,80]",
  "Theorycraft with a pick keeps it",
);

/**
 * The game's names laid over the built-in English: a shard and a black-market
 * item take the client's name; an unreleased placeholder set and a numbered
 * chest keep theirs, though the client holds a raw l10n template for each.
 * Invented texts, no client string.
 *
 * Run: `npm run test:unit`.
 */
import { NO_GAME_NAMES, fillId, gameKey, setGameNames } from "./gameNames";
import gameSurface from "./gameSurface";
import { MASTERY_BY_ID, setInfo } from "./optimizer/model";
import { ITEMS, SHARDS } from "./resourceIcons";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`gameNamesOverlay: ${what}`);
};

const mastery = MASTERY_BY_ID.get(500161)!;
const masteryEnglish = mastery.description;

const placeholder = setInfo(55);
ok(placeholder?.name == null, "set 55 is an unreleased placeholder in the corpus");
const ancient = SHARDS.Ancient;
const shardKey = fillId(gameSurface.shards.nameKey, ancient.order);
const itemKey = (id: string) => fillId(gameSurface.shards.itemNameKey, ITEMS[id].order);
const chest = ITEMS.RandomChest_Silver2;
const chestEnglish = chest.name;

setGameNames({
  status: { ...NO_GAME_NAMES, lang: "eo" },
  texts: {
    [shardKey]: "Antikva Splitaĵo",
    [gameKey("artifactSet", 55)]: "Increase stamina and spd and acc artifact set name",
    [itemKey("HeroSummonToken")]: "Prismaj Kristaloj",
    [itemKey("RandomChest_Silver2")]: "Random chest_ silver2",
  },
  skills: {},
  masteryTexts: { 500161: "Bonas <color=#1ee600>[Stun]</color>" },
});
ok(ancient.name === "Antikva Splitaĵo", `shard takes the client's name, got ${ancient.name}`);
ok(setInfo(55)?.name == null, "a placeholder set gets no name from the client");
ok(ITEMS.HeroSummonToken.name === "Prismaj Kristaloj", "an item takes the client's name");
ok(SHARDS.HeroSummonToken.name === "Prismaj Kristaloj", "a summon item does too");
ok(mastery.description?.startsWith("Bonas") === true, "a mastery takes the client's text");
ok(chest.name === chestEnglish, `a chest keeps its tier name, got ${chest.name}`);

setGameNames({ status: NO_GAME_NAMES, texts: {}, skills: {}, masteryTexts: {} });
ok(ancient.name === "Ancient Shard", `shard falls back to English, got ${ancient.name}`);
ok(mastery.description === masteryEnglish, "its text falls back to English");
console.log("gameNamesOverlay: ok");

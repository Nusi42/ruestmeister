/**
 * The price a battle takes and what Stop does to it (`src/placeCost.ts`),
 * against the shapes read live (SSOT `price._comment`,
 * `heroesSelection._priceComment`).
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import type { PlaceCost } from "./api";
import {
  payNext,
  priceNow,
  raidTimes,
  resourceOfSprite,
  shortOf,
  stopKeeps,
  winOnly,
} from "./placeCost";

function ok(cond: unknown, what: string) {
  if (!cond) throw new Error(`placeCost: ${what}`);
}

const KEYS = ["Energy", "AllianceHydraKeys", "ChampionJourneyKeys", "ChampionJourneyRerunKeys"];

// The picker names a SPRITE; the account names a key. The resource art's fold joins them.
ok(resourceOfSprite("AllianceHydraKey", KEYS) === "AllianceHydraKeys", "sprite → plural key");
ok(
  resourceOfSprite("ChampionJourney_RerunKey", KEYS) === "ChampionJourneyRerunKeys",
  "an underscore in the sprite folds away, and Rerun stays apart from the first key",
);
ok(resourceOfSprite("FactionKeyBannerLords", KEYS) === null, "no match is no guess");
ok(
  resourceOfSprite("DoubleAscend_FortressKey", [...KEYS, "FortressKeys"]) === "FortressKeys",
  "a feature prefix on the sprite folds away (the Iron Twins key)",
);

// Champion Proving Grounds: a first win takes a key, a later one a rerun key.
const PROVING: PlaceCost = {
  charged: "win",
  first: [{ resource: "ChampionJourneyKeys", amount: 1 }],
  later: [{ resource: "ChampionJourneyRerunKeys", amount: 1 }],
  unread: false,
  spent: [],
};
const cold = priceNow(PROVING, null, KEYS)!;
ok(cold.items[0]!.resource === "ChampionJourneyKeys", "static: the first-win price leads");
ok(cold.later?.[0]?.resource === "ChampionJourneyRerunKeys", "…and names the later one beside it");

// With the picker open its word is final: this stage was won before.
const live = priceNow(PROVING, [{ sprite: "ChampionJourney_RerunKey", amount: 1 }], KEYS)!;
ok(live.items[0]!.resource === "ChampionJourneyRerunKeys", "the picker's price wins");
ok(live.later === null, "and leaves no second price to guess between");
ok(live.charged === "win", "WHEN still comes from the static read");

// One price for every battle: nothing to show beside it.
const DRAGON: PlaceCost = {
  charged: "start",
  first: [{ resource: "Energy", amount: 20 }],
  later: [{ resource: "Energy", amount: 20 }],
  unread: false,
  spent: [],
};
ok(priceNow(DRAGON, null, KEYS)!.later === null, "same price twice is one price");

// A picker showing no price is free — where a later win can be (a Doom Tower
// secret room won before), and never where every battle costs.
const ROOM: PlaceCost = {
  charged: "win",
  first: [{ resource: "DoomTowerSilverKeys", amount: 1 }],
  later: [],
  unread: false,
  spent: [],
};
ok(priceNow(ROOM, [], KEYS)!.items.length === 0, "an empty picker price: won before, free");
ok(priceNow(ROOM, null, KEYS)!.items.length === 1, "no picker: the first-win price still leads");
ok(priceNow(DRAGON, [], KEYS)!.items.length === 1, "an empty picker never frees a paid stage");

// An arena has no static price; a picker price alone counts as paid at the start.
ok(priceNow(null, [{ sprite: "Token", amount: 1 }], KEYS)!.charged === "start", "unknown WHEN");
ok(priceNow(null, null, KEYS) === null, "no price at all");

// What Stop does, by the one fact that decides it.
ok(stopKeeps("win") === "kept", "a give-up is no win");
ok(stopKeeps("accept") === "kept", "nothing is accepted");
ok(stopKeeps("start") === "spent", "paid when the battle began");
ok(stopKeeps("finish") === "closeGame", "the Demon Lord: only closing the game keeps it");

// The check before a try.
ok(shortOf(DRAGON.first, { Energy: 19 })?.resource === "Energy", "19 of 20 is short");
ok(shortOf(DRAGON.first, { Energy: 20 }) === null, "20 of 20 is enough");

// Iron Twins: a win-only price whose energy goes at every start. Stop keeps
// the key; the picker's Super Raid amounts carry over to what is spent.
const TWINS: PlaceCost = {
  charged: "win",
  first: [
    { resource: "Energy", amount: 20 },
    { resource: "FortressKeys", amount: 1 },
  ],
  later: [
    { resource: "Energy", amount: 20 },
    { resource: "FortressKeys", amount: 1 },
  ],
  unread: false,
  spent: [{ resource: "Energy", amount: 20 }],
};
const twins = priceNow(TWINS, null, KEYS)!;
ok(twins.spent[0]?.resource === "Energy", "static: the energy is spent anyway");
ok(
  winOnly(twins)
    .map((i) => i.resource)
    .join() === "FortressKeys",
  "only the key waits for a win",
);
const twinsLive = priceNow(
  TWINS,
  [
    { sprite: "Energy", amount: 40 },
    { sprite: "DoubleAscend_FortressKey", amount: 2 },
  ],
  [...KEYS, "FortressKeys"],
)!;
ok(twinsLive.spent[0]?.amount === 40, "the picker's x2 energy is what is spent");
ok(winOnly(twinsLive)[0]?.amount === 2, "…and its x2 key what a win takes");

// THE NEXT BATTLE IS PAID FOR, OR NOT STARTED: a
// dungeon stage at 20 energy, the account one short after the last battle.
const DUNGEON = (amount: number): PlaceCost => ({
  charged: "start",
  first: [{ resource: "Energy", amount }],
  later: [{ resource: "Energy", amount }],
  unread: false,
  spent: [],
});
const pay = (energy: number, superRaid: boolean, untilOut: boolean) =>
  payNext({
    cost: DUNGEON(superRaid ? 40 : 20),
    costOne: superRaid ? DUNGEON(20) : null,
    live: null,
    have: { Energy: energy },
    superRaid,
    untilOut,
    raid: 2,
  });
ok(pay(19.9, false, true).short?.amount === 20, "19.9 energy does not start a 20-energy battle");
ok(pay(20, false, true).short === null, "20 energy plays the last battle");
ok(
  payNext({
    cost: null,
    costOne: null,
    live: null,
    have: null,
    superRaid: false,
    untilOut: true,
    raid: 2,
  }).short === null,
  "nothing read says nothing",
);

// SUPER RAID'S LAST BATTLE (the Farm's rule): x2 while it fits, one normal
// battle where only that does, so the energy ends closer to 0.
ok(raidTimes(40, 20, 2) === 2 && raidTimes(39, 20, 2) === 1, "x2 needs the whole double");
ok(raidTimes(19, 20, 2) === 0, "not even one");
const x2 = pay(45, true, true);
ok(x2.superRaid && x2.short === null, "45 energy: a Super Raid");
const last = pay(30, true, true);
ok(!last.superRaid && last.short === null, "30 energy: the last battle drops Super Raid");
ok(pay(19, true, true).short?.amount === 20, "19 energy: out, at a normal battle's price");
const counted = pay(30, true, false);
ok(
  counted.superRaid && counted.short?.amount === 40,
  "a counted run keeps Super Raid, and is short",
);
// The open picker's price follows its box: with Super Raid asked it is not used.
ok(
  payNext({
    cost: DUNGEON(40),
    costOne: null,
    live: [{ sprite: "Energy", amount: 20 }],
    have: { Energy: 30 },
    superRaid: true,
    untilOut: false,
    raid: 2,
  }).short?.amount === 40,
  "a picker still showing x1 does not let a Super Raid start short",
);
// …and the other way: the box still ticked from the
// last battle, the run asks a normal one. The start unticks the box, so the
// picker's x2 price is not what the battle costs.
const unticked = (box: boolean, cost: PlaceCost | null) =>
  payNext({
    cost,
    costOne: null,
    live: [{ sprite: "Energy", amount: 32 }],
    have: { Energy: 30 },
    superRaid: false,
    box,
    untilOut: true,
    raid: 2,
  });
ok(
  unticked(true, DUNGEON(16)).short === null,
  "a picker still showing x2 does not stop a normal battle the energy pays",
);
ok(
  unticked(true, { ...DUNGEON(16), unread: true }).short?.amount === 32,
  "a static price that does not read leaves the picker's word",
);
ok(unticked(false, DUNGEON(16)).short?.amount === 32, "a picker without the box: its price");

// A crypt picker draws one sprite for every faction key: the place's own key
// takes it, and with two keys it could stand for, it stands for none.
const CRYPT = "FractionWarKey_BannerLords";
ok(
  resourceOfSprite("FractionWarKey", ["Energy", CRYPT]) === CRYPT,
  "shared sprite → the place's key",
);
ok(
  resourceOfSprite("FractionWarKey", [CRYPT, "FractionWarKey_Dwarves"]) === null,
  "a shared sprite with two candidates names neither",
);
ok(
  payNext({
    cost: null,
    costOne: null,
    live: [{ sprite: "FractionWarKey", amount: 6 }],
    have: { Energy: 30, [CRYPT]: 12 },
    superRaid: false,
    untilOut: false,
    raid: 2,
  }).short === null,
  "12 crypt keys pay a battle of 6",
);

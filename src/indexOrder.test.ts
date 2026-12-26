/**
 * `indexOrder` — the game's champion index: faction in the alliances' menu
 * order, then rarity (Mythical first), then Magic · Force · Spirit · Void,
 * then oldest first. Run:
 * `npm run test:unit`.
 */
import type { RosterChamp } from "./api";
import { indexOrder } from "./rosterPicker";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`indexOrder: ${what}`);
};
const kind = (baseId: number, faction: string, affinity: string, rarity = "Epic") =>
  ({ id: baseId, typeId: baseId, baseId, faction, affinity, rarity }) as RosterChamp;

const sorted = [
  kind(30, "Olympians", "Magic"),
  kind(20, "BannerLords", "Void"),
  kind(10, "BannerLords", "Force"),
  kind(40, "BannerLords", "Magic"),
  kind(50, "HighElves", "Magic"),
  kind(60, "BannerLords", "Magic"),
  kind(70, "BannerLords", "Void", "Common"),
  kind(80, "BannerLords", "Magic", "Legendary"),
]
  .sort(indexOrder)
  .map((k) => k.baseId);
ok(
  sorted.join(",") === "80,40,60,10,20,70,50,30",
  `faction, rarity, affinity, then oldest first — got ${sorted.join(",")}`,
);
// A faction the alliances do not list yet sorts after every listed one.
ok(indexOrder(kind(1, "NewFaction", "Magic"), kind(2, "Olympians", "Void")) > 0, "unknown last");

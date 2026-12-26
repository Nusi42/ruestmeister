// What a run brought in: only what battles give, the run's own use added back.
import gameSurface from "../gameSurface";
import { itemsGained, ScrollLog } from "./gained";

const same = (a: unknown, b: unknown, what: string) => {
  if (JSON.stringify(a) !== JSON.stringify(b))
    throw new Error(`gained: ${what}: ${JSON.stringify(a)}`);
};

const force = gameSurface.leveling.brewItems.Force;
const chicken = gameSurface.leveling.chickenItems[3];
const hero = { id: 1, typeId: 10, grade: 3, level: 30 };

same(
  itemsGained(
    {
      resources: { Energy: 10, Silver: 5, Token: 1.2, Orb_ArtifactLow: 4, Orb_VoidLow: 3 },
      shards: { Mystery: 12, [force]: 5, [chicken]: 2 },
    },
    {
      // Energy, silver and a token that refilled are no drops, nor is a
      // Fortress Key, though its id starts like the souls'.
      resources: {
        Energy: 90,
        Silver: 9,
        Token: 4.7,
        DoubleAscend_FortressKey: 3,
        Orb_ArtifactHigh: 1,
        Orb_ArtifactLow: 9,
        Orb_VoidLow: 3,
      },
      shards: { Ancient: 1, Mystery: 14, [force]: 4 },
    },
    [
      { k: "brewed", hero, affinity: "Force", count: 3, silver: 0 },
      { k: "rankUp", hero, toGrade: 4, food: [], chickens: 2, silver: 0 },
    ],
  ),
  [
    { item: "Orb_ArtifactLow", count: 5 },
    { item: "Orb_ArtifactHigh", count: 1 },
    { item: "Mystery", count: 2 },
    { item: "Ancient", count: 1 },
    // 5 held, 3 used, 4 left: 2 dropped. The chickens were only used.
    { item: force, count: 2 },
  ],
  "drops",
);

const log = new ScrollLog();
log.note([
  { id: 1, got: { Bronze: 100, Gold: 0 }, full: false },
  { id: 2, got: { Bronze: 5, Gold: 0 }, full: false },
]);
log.note([{ id: 1, got: { Bronze: 100, Gold: 8 }, full: false }]);
log.note([{ id: 1, got: { Bronze: 100, Gold: 20 }, full: false }]);
same(log.won(), [{ id: 1, got: { Gold: 20 } }], "scrolls won since the first read");

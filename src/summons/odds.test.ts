/**
 * Mercy odds (`odds.ts`). The rules are the game's own, as read
 * (SSOT `_summonsComment`); the documents are made up.
 *
 * Run: `npm run test:unit`.
 */
import type { DropRule, GameEvent, SummonsDoc } from "../api";
import gameSurface from "../gameSurface";
import {
  chanceAt,
  chanceInNext,
  counted,
  eventNow,
  haulOf,
  progressOf,
  rulesNow,
  summonEvents,
  summonsToCertain,
  summonsToMercy,
} from "./odds";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`summons/odds: ${what}`);
};
const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

const ANCIENT_LEGENDARY: DropRule = { rarity: "Legendary", chance: 0.005, step: 0.05, from: 200 };
const SACRED_LEGENDARY: DropRule = { rarity: "Legendary", chance: 0.06, step: 0.02, from: 12 };
const MYSTERY: DropRule[] = [
  { rarity: "Common", chance: 0.742 },
  { rarity: "Uncommon", chance: 0.244 },
  { rarity: "Rare", chance: 0.014 },
];

// The game's own example: Sacred's 13th summon is 6% + 2% = 8%.
ok(near(chanceAt(SACRED_LEGENDARY, 11), 0.06), "12th Sacred summon is the base chance");
ok(near(chanceAt(SACRED_LEGENDARY, 12), 0.08), "13th Sacred summon adds one step");

// An Ancient Legendary is certain on the 220th summon.
ok(chanceAt(ANCIENT_LEGENDARY, 218) < 1, "219th is not certain yet");
ok(chanceAt(ANCIENT_LEGENDARY, 219) === 1, "220th is certain");
ok(summonsToCertain(ANCIENT_LEGENDARY, 0) === 220, "220 summons from a fresh count");
ok(summonsToCertain(ANCIENT_LEGENDARY, 219) === 1, "the next one, at 219");
ok(summonsToMercy(ANCIENT_LEGENDARY, 150) === 50, "Mercy starts 50 summons on");
ok(summonsToMercy(ANCIENT_LEGENDARY, 205) === 0, "Mercy already adds");

// Ten summons: each miss raises the count before the next one.
const ten = chanceInNext(ANCIENT_LEGENDARY, 215, 10);
ok(ten === 1, "ten from 215 reach the certain 220th");
ok(near(chanceInNext(SACRED_LEGENDARY, 0, 1), 0.06), "one summon is the next chance");

// Mystery has no Mercy: its top rarity is the one it counts.
ok(
  counted(MYSTERY)
    .map((r) => r.rarity)
    .join() === "Rare",
  "Mystery counts Rare",
);
// Primal: its Epic counts beside the Mercy rarities; Sacred skips the
// Epic nearly every summon gives.
const PRIMAL = [
  { rarity: "Rare", chance: 0.825 },
  { rarity: "Epic", chance: 0.16 },
  { rarity: "Legendary", chance: 0.01, step: 0.01, from: 75 },
  { rarity: "Mythical", chance: 0.005, step: 0.1, from: 200 },
];
ok(
  counted(PRIMAL)
    .map((r) => r.rarity)
    .join() === "Epic,Legendary,Mythical",
  "Primal counts Epic, Legendary and Mythical",
);
ok(
  counted([{ rarity: "Epic", chance: 0.94 }, SACRED_LEGENDARY])
    .map((r) => r.rarity)
    .join() === "Legendary",
  "Sacred counts Legendary alone",
);
ok(summonsToCertain(MYSTERY[2]!, 10) === null, "no Mercy, nothing certain");
ok(progressOf(ANCIENT_LEGENDARY, 219) === 1, "full at the certain summon");

// A running event's rule stands in for the game's; a field it leaves out
// keeps the game's.
const doc: SummonsDoc = {
  counts: {},
  setMs: {},
  history: [],
  seen: {},
  hits: {},
  rules: [
    {
      kind: "Ancient",
      rules: [{ rarity: "Rare", chance: 0.915 }, ANCIENT_LEGENDARY],
      gameCounts: false,
      price: 1,
    },
  ],
  rulesMs: 1,
  events: [
    {
      kind: "Ancient",
      name: "x2",
      fromMs: 100,
      toMs: 200,
      rules: [{ rarity: "Legendary", chance: 0.01 }],
    },
  ],
};
ok(eventNow(doc, "Ancient", 150) !== null, "the event runs at 150");
ok(eventNow(doc, "Ancient", 250) === null, "and is over at 250");
const during = rulesNow(doc, "Ancient", 150).find((r) => r.rarity === "Legendary")!;
ok(
  during.chance === 0.01 && during.step === 0.05 && during.from === 200,
  "event chance, game's Mercy",
);
ok(
  rulesNow(doc, "Ancient", 50).find((r) => r.rarity === "Legendary")!.chance === 0.005,
  "before it",
);

// The haul of all held summons.
{
  const none = haulOf(ANCIENT_LEGENDARY, 0, 0);
  ok(none.atLeastOne === 0 && none.mean === 0 && none.high === 0, "no summons, no haul");
  // The chance of at least one is the "Next 10" column's, over all of them.
  const early = haulOf(ANCIENT_LEGENDARY, 0, 10);
  ok(near(early.atLeastOne, chanceInNext(ANCIENT_LEGENDARY, 0, 10)), "at least one");
  ok(early.sure === 0 && early.low === 0, "ten fresh summons make nothing certain");
  // Without Mercy it is the binomial: n × p on average.
  const rare = MYSTERY.find((r) => r.rarity === "Rare")!;
  const mystery = haulOf(rare, 0, 100);
  ok(Math.abs(mystery.mean - 1.4) < 1e-6, "the mean of 100 at 1.4% is 1.4");
  ok(Math.abs(mystery.atLeastOne - (1 - 0.986 ** 100)) < 1e-6, "at least one of 100");
  // Binomial(100, 1.4%): P(0) 24.4%, P(≤2) 83.5%, P(≤3) 94.6% — 8 in 10
  // land in 0 to 3.
  ok(mystery.low === 0 && mystery.high === 3, "the 8-in-10 range of 100");
  // Five summons from certain: one is certain, a second is luck.
  ok(summonsToCertain(ANCIENT_LEGENDARY, 215) === 5, "certain in 5");
  const sure = haulOf(ANCIENT_LEGENDARY, 215, 10);
  ok(sure.sure === 1 && sure.low === 1 && sure.high === 1, "Mercy makes one certain");
  // Many summons: the range sits round the mean, well above the certain ones.
  const many = haulOf(rare, 0, 2582);
  ok(many.low <= many.mean && many.mean <= many.high, "the mean is in the range");
  ok(many.low > 20 && many.high < 50, "2582 summons at 1.4% give about 36");
  // Enough summons for two Mercies make two certain.
  const whole = summonsToCertain(ANCIENT_LEGENDARY, 0)!;
  ok(haulOf(ANCIENT_LEGENDARY, 0, 2 * whole).sure === 2, "two whole ways, two certain");
}

// The events that pay for summons, and each one's next milestone.
{
  const E = gameSurface.leveling.events;
  const ev = (id: number, action: string, extra: Partial<GameEvent> = {}): GameEvent => ({
    id,
    title: String(id),
    state: E.runningState,
    startsAt: null,
    endsAt: null,
    points: 120,
    milestones: [
      { id: 1, points: 100, rewards: [] },
      { id: 2, points: 500, rewards: [{ kind: "resource", id: 1, count: 3 }] },
    ],
    rules: [{ action, points: 10, conditions: {} }],
    farmable: false,
    ...extra,
  });
  const now = 1_000;
  const found = summonEvents(
    [
      ev(1, E.shardsOpenAction),
      ev(2, E.heroSummonAction, { points: 600 }),
      ev(3, E.levelUpAction),
      ev(4, E.shardsOpenAction, { state: "Rewarding" }),
      ev(5, E.heroSummonAction, { endsAt: now }),
      ev(6, E.heroReceiveAction),
    ],
    now,
  );
  ok(found.map((f) => f.event.id).join() === "1,2,6", "only running summon events");
  ok(found[0]!.next?.id === 2, "the next milestone is the first above the points");
  ok(found[1]!.next === null, "every milestone reached: no next");
}

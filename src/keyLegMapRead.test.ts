/**
 * A Grim Forest or Cursed City leg whose map does not read (a leg
 * ended right after a lost battle without a word). The
 * map is read once more before the leg gives up on it, and giving up says
 * so. The game is a fake invoke whose map read answers no part for the
 * leg's place, then the answers it is given.
 */
import { runKeyLeg, type KeyLegCtx } from "./keyLegRun";
import type { CardOffer } from "./api";
import type { KeyStep } from "./keyLegs";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`keyLegMapRead: ${what}`);
};

const NO_ENERGY = {
  energy: 0,
  per: {},
  difficulty: "Hard",
  slots: [],
  charmGoal: null,
};

let reads = 0;
/** What `grim_forest_cards` answers. */
let cards: CardOffer = "none";
const game = (forest: unknown[], city: unknown[] = [null]) => {
  reads = 0;
  (globalThis as unknown as { window: unknown }).window = {
    __TAURI_INTERNALS__: {
      invoke: (cmd: string) => {
        switch (cmd) {
          case "grim_forest_cards":
            return Promise.resolve(cards);
          case "key_leg_state": {
            const n = Math.min(reads++, Math.max(forest.length, city.length) - 1);
            return Promise.resolve({
              clanBoss: null,
              factionWars: null,
              doomTower: null,
              cursedCity: city[Math.min(n, city.length - 1)],
              grimForest: forest[Math.min(n, forest.length - 1)],
            });
          }
          default:
            // Corpus loads (stage champions) answer nothing here.
            return Promise.resolve(null);
        }
      },
      transformCallback: () => 0,
    },
  };
};

const step = {
  k: "grimForest",
  difficulties: ["Hard"],
  gearTeams: {},
  plans: {},
  best: [],
  prePlay: {},
  picks: {},
  bosses: {},
  traits: {},
  leaders: {},
  retries: 0,
  redrawAfter: null,
  redraws: 0,
} as unknown as KeyStep;

const lines: string[] = [];
const ctx = {
  t: (k: string) => k,
  status: () => {},
  note: (s: string) => lines.push(s),
  stopped: () => false,
  hold: async () => {},
  between: async () => {},
  screen: <R>(f: () => Promise<R>) => f(),
  lostToday: async () => new Set<number>(),
  data: { teams: { teams: {}, forest: { roles: [] } } },
  champById: new Map(),
} as unknown as KeyLegCtx;

{
  lines.length = 0;
  game([null, NO_ENERGY]);
  const end = await runKeyLeg(step, ctx);
  ok(reads === 2, `a map that did not read is read again (${reads})`);
  ok(end === "done" && lines.includes("keyLeg.gfNoEnergy"), "the second read is played on");
}
{
  lines.length = 0;
  game([null]);
  const end = await runKeyLeg(step, ctx);
  ok(end === "failed", `nothing played and no map: failed (${end})`);
  ok(lines.includes("keyLeg.noMap"), "giving up on the map says so");
}
{
  lines.length = 0;
  cards = "unshown";
  game([NO_ENERGY]);
  const end = await runKeyLeg(step, ctx);
  cards = "none";
  ok(end === "done", `trait cards the game does not show do not end the leg (${end})`);
  ok(
    lines.filter((l) => l === "keyLeg.gfCardsWaiting").length === 1,
    "waiting trait cards are said once",
  );
}
{
  lines.length = 0;
  cards = "unread";
  game([NO_ENERGY]);
  const end = await runKeyLeg(step, ctx);
  cards = "none";
  ok(end === "failed", `an offer that stays up ends the leg (${end})`);
  ok(
    lines.includes("keyLeg.gfCardsUnread") && !lines.includes("keyLeg.gfCardsWaiting"),
    "an offer that does not read is not called unshown",
  );
}

const city = {
  ...step,
  k: "cursedCity",
  difficulties: ["Hard"],
  order: "hardest",
  amius: "last",
} as unknown as KeyStep;
const NO_KEY = { keys: 0, passed: [], keyStages: {}, keysRequired: 3 };
{
  lines.length = 0;
  game([null], [null, NO_KEY]);
  const end = await runKeyLeg(city, ctx);
  ok(reads === 2, `a city that did not read is read again (${reads})`);
  ok(end === "done" && lines.includes("keyLeg.noKeyNow"), "the second city read is played on");
}
{
  lines.length = 0;
  game([null], [null]);
  const end = await runKeyLeg(city, ctx);
  ok(end === "failed" && lines.includes("keyLeg.noMap"), "a city that never reads says so");
}

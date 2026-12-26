/**
 * The board model (`src/boardModel.ts`): what it learns from decided
 * fights, how a fight and its age count, and that a weight set by hand
 * stands in for the learned one.
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import {
  aimOf,
  boardKinds,
  boardValue,
  FEATURES,
  fitBoardModel,
  kindOf,
  stageWaves,
  type Board,
  type BoardObservation,
  type Side,
  type Weights,
} from "./boardModel";
import { LEARN_ALL } from "./logistic";
import { MoveAdvisor, provide } from "./providers";
import { DAY_MS as DAY } from "./timeUnits";

function ok(cond: unknown, what: string) {
  if (!cond) throw new Error(`boardModel: ${what}`);
}

const side = (hp: number): Side => ({
  alive: 1,
  hp,
  tm: 0.5,
  buffs: 0,
  debuffs: 0,
  cc: 0,
  ready: 0,
});
const board = (ours: number, theirs: number, round = 1): Board => ({
  ours: side(ours),
  theirs: side(theirs),
  round,
});
const flat = Object.fromEntries(FEATURES.map((f) => [f, 0])) as Weights;
const zero = { other: flat, pve: flat };
/** A stage the PvE kind leaves to others; 0 is one no corpus places. */
const OTHER = 3019004;
ok(kindOf(OTHER) === "pve" && kindOf(0) === "pve", "the app has one kind");
// A module's kind: its own battles, its own features.
provide({
  moveAdvisor: new (class extends MoveAdvisor {
    override boardKinds() {
      return [
        {
          key: "other",
          features: FEATURES.filter((f) => f !== "waves"),
          defaults: flat,
          covers: (id: number) => id === OTHER,
          label: () => "",
          learned: () => "",
        },
      ];
    }
  })(),
});
ok(kindOf(OTHER) === "other" && kindOf(0) === "pve", "a module's kind takes its own stages");

// Fights won where our HP led and lost where it trailed: our HP is learned
// to count for us, theirs against.
const fights: BoardObservation[] = Array.from({ length: 40 }, (_, i) => {
  const won = i % 2 === 0;
  return {
    key: `f${i}`,
    stageId: 0,
    startedMs: i * DAY,
    victory: won,
    boards: [board(won ? 0.9 : 0.3, won ? 0.3 : 0.9), board(won ? 0.7 : 0.4, won ? 0.2 : 0.8)],
  };
});
{
  const m = fitBoardModel(fights, LEARN_ALL, { centre: zero }).pve!;
  ok(m.learned["ours.hp"] > 0 && m.learned["theirs.hp"] < 0, "HP is learned the right way round");
  ok(
    boardValue(m, board(0.9, 0.1)) > boardValue(m, board(0.1, 0.9)),
    "the leading board is worth more",
  );
  ok(Math.abs(m.fights - 40) < 1e-9, "a fight counts once, however many boards it has");
  ok(m.boards === 80, "every board is learned from");
}

// Old fights count as Settings says: past the cut-off, nothing.
{
  const h = { nowMs: 40 * DAY, fadeDays: 0, fromDays: 10 };
  ok(
    fitBoardModel(fights, h, { centre: zero }).pve!.fights <= 11,
    "fights past the cut-off are left out",
  );
}

// No fight at all: the defaults stand.
{
  const m = fitBoardModel([], LEARN_ALL);
  ok(
    boardKinds().every((k) => FEATURES.every((f) => m[k.key]!.w[f] === k.defaults[f])),
    "an empty archive keeps the defaults",
  );
}

// A weight set by hand stands in for the learned one, and says so.
{
  const all = fitBoardModel(fights, LEARN_ALL, { overrides: { "pve.ours.hp": -3 } });
  const m = all.pve!;
  ok(
    m.w["ours.hp"] === -3 && m.learned["ours.hp"] !== -3,
    "the hand-set weight is used, the learned one kept",
  );
  ok(m.overridden.length === 1 && m.overridden[0] === "ours.hp", "and it is the one set by hand");
  ok(all.other!.overridden.length === 0, "set for PvE, the other keeps its own");
}

// Each kind learns from its own fights alone.
{
  const theirs = fights.map((f) => ({ ...f, stageId: OTHER }));
  const m = fitBoardModel(theirs, LEARN_ALL, { centre: zero });
  ok(Math.abs(m.other!.fights - 40) < 1e-9 && m.pve!.fights === 0, "each kind its own fights");
}

// THE WAVES CLEARED (a three-wave stage): a board in the last wave of a
// fight that is won counts for us, however full that wave stands.
{
  const book = {
    "7": {
      champions: [
        [1, 1, 1, 0, 1],
        [2, 1, 1, 0, 2],
        [3, 1, 1, 0, 3],
      ],
      modifiers: [],
    },
  };
  ok(stageWaves(book, 7) === 3 && stageWaves(book, 8) === 1, "the waves a stage fields");
  const waved: BoardObservation[] = Array.from({ length: 40 }, (_, i) => {
    const won = i % 2 === 0;
    return {
      key: `w${i}`,
      stageId: 7,
      startedMs: i * DAY,
      victory: won,
      boards: [board(0.8, 1, won ? 3 : 1), board(0.8, 1, won ? 2 : 1)],
    };
  });
  const m = fitBoardModel(waved, LEARN_ALL, {
    centre: zero,
    wavesOf: (id) => stageWaves(book, id),
  });
  ok(m.pve.learned.waves > 0, "the waves cleared count for us");
  ok(
    boardValue(m.pve, board(0.8, 1, 3), 3) > boardValue(m.pve, board(0.8, 1, 1), 3),
    "a fresh last wave is worth more than a fresh first one",
  );
}

// A boss scored by its damage aims for damage with no aim of its own: the
// World Boss (its first stage) beside the Hydra's area.
ok(aimOf(15019001) === "damage", "the World Boss aims for damage");
ok(aimOf(16019001) === "damage", "the Abyss Devourer aims for damage");

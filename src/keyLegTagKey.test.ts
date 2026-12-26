/**
 * A Faction Wars leg and the Tag Team Arena crypt key:
 * while the key is still to be earned and a Tag Team Arena step
 * of the run has battles to come, the leg steps aside ("waiting") without
 * reading the crypts; with none to come it plays on; a claimed key is waited
 * for until the crypts' count shows it, and a crypt that does not play says
 * why. The game is a fake invoke.
 */
import { runKeyLeg, type KeyLegCtx } from "./keyLegRun";
import type { KeyStep } from "./keyLegs";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`keyLegTagKey: ${what}`);
};

type Game = { claim: { claimed: number; pending: boolean }; keys: number[] };
let calls: string[] = [];
const play = (game: Game) => {
  calls = [];
  let read = 0;
  const answer = (cmd: string): unknown => {
    switch (cmd) {
      case "claim_tag_team_key":
        return game.claim;
      case "resource_ids":
        return { FractionWarKey_Barbarians: game.keys[Math.min(read++, game.keys.length - 1)] };
      case "key_leg_state":
        return {
          clanBoss: null,
          factionWars: {
            keys: { FractionWarKey_Barbarians: game.keys[game.keys.length - 1] },
            best: [],
            hardOpen: true,
            open: ["Barbarians"],
          },
          doomTower: null,
          cursedCity: null,
          grimForest: null,
        };
      default:
        throw new Error(`unexpected ${cmd}`);
    }
  };
  (globalThis as unknown as { window: unknown }).window = {
    __TAURI_INTERNALS__: {
      invoke: (cmd: string) => {
        calls.push(cmd);
        return Promise.resolve(answer(cmd));
      },
      transformCallback: () => 0,
    },
  };
};

const step = {
  k: "factionWars",
  rows: [
    {
      region: "Fraction_Barbarians",
      difficulty: "Hard",
      on: true,
      stage: null,
      teamId: null,
      how: "background",
    },
  ],
  push: false,
  claimTagKey: true,
  prePlay: null,
  retries: 0,
} as unknown as KeyStep;

const lines: string[] = [];
const ctx = (coming: boolean) =>
  ({
    t: (k: string) => k,
    status: () => {},
    note: (s: string) => lines.push(s),
    stopped: () => false,
    tagTeamComing: () => coming,
  }) as unknown as KeyLegCtx;

{
  play({ claim: { claimed: 0, pending: true }, keys: [0] });
  ok((await runKeyLeg(step, ctx(true))) === "waiting", "battles to come: the leg waits");
  ok(!calls.includes("key_leg_state"), "waiting reads no crypts");

  play({ claim: { claimed: 0, pending: true }, keys: [0] });
  ok((await runKeyLeg(step, ctx(false))) !== "waiting", "none to come: the leg plays on");
  ok(calls.includes("key_leg_state"), "it reads the crypts");

  // Claimed: the key shows on the third read, and only then is the day read.
  lines.length = 0;
  play({ claim: { claimed: 1, pending: false }, keys: [0, 0, 1] });
  await runKeyLeg(step, ctx(true));
  const reads = calls.filter((c) => c === "resource_ids").length;
  ok(reads === 3, `reads until the key shows (${reads})`);
  ok(calls.indexOf("key_leg_state") > calls.lastIndexOf("resource_ids"), "plan after the key");
  ok(lines.includes("keyLeg.fwClaimed"), "the claim is a line");
  // Stage null and nothing won on Hard: the open crypt says why it waits.
  ok(lines.includes("keyLeg.fwSkipNoStage"), "a crypt that does not play says why");
}

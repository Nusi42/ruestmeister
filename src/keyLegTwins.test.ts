/**
 * An Iron Twins Fortress leg without a key: nothing to play, so it ends as
 * done like every other key leg, also when the routine's gems do not cover
 * the refill. Keys the app could not read are no such answer. The game is a
 * fake invoke.
 */
import { runKeyLeg, type KeyLegCtx } from "./keyLegRun";
import { freshTwinsRow, twinsRegions, type KeyStep } from "./keyLegs";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`keyLegTwins: ${what}`);
};

const keep = twinsRegions()[0]!;
const game = (resources: () => Promise<unknown>) => {
  (globalThis as unknown as { window: unknown }).window = {
    __TAURI_INTERNALS__: {
      invoke: (cmd: string) => {
        if (cmd === "key_leg_state")
          return Promise.resolve({
            ironTwins: {
              keys: 0,
              openDays: { [keep]: [0, 1, 2, 3, 4, 5, 6] },
              best: { [keep]: 9 },
            },
          });
        return cmd === "resource_snapshot" ? resources() : Promise.resolve(null);
      },
      transformCallback: () => 0,
    },
  };
};

const step = (refill: boolean) =>
  ({
    k: "ironTwins",
    rows: [{ ...freshTwinsRow(keep), refill }],
    push: false,
    retries: 0,
  }) as unknown as KeyStep;

const lines: string[] = [];
const ctx = {
  t: (k: string) => k,
  status: () => {},
  note: (s: string) => lines.push(s),
  stopped: () => false,
  hold: async () => {},
  gemsLeft: () => 0,
} as unknown as KeyLegCtx;

for (const [refill, line] of [
  [false, "keyLeg.noKeyNow"],
  [true, "keyLeg.itNoGemsLeft"],
] as const) {
  lines.length = 0;
  game(() => Promise.resolve({}));
  const end = await runKeyLeg(step(refill), ctx);
  ok(
    end === "done" && lines.includes(line),
    `no key, refill ${String(refill)}: done (${end}, ${lines.join()})`,
  );
}
{
  game(() => Promise.reject(new Error("gone")));
  const end = await runKeyLeg(step(false), ctx);
  ok(end === "cantStart", `keys that do not read: not started (${end})`);
}

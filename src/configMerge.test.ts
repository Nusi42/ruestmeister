/**
 * Several writers of one config (`src/configMerge.ts`): each keeps what it
 * changed and loses nothing of the others'.
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import type { AppConfig } from "./api";
import { mergeConfig } from "./configMerge";

const eq = (got: unknown, want: unknown, what: string) => {
  if (JSON.stringify(got) !== JSON.stringify(want))
    throw new Error(`configMerge: ${what}\n got  ${JSON.stringify(got)}`);
};
const doc = (o: object) => o as unknown as AppConfig;

const was = doc({ nav: { hidden: [] }, agent: { key: "" }, ext: { a: 1, b: 1 } });
const mine = doc({ nav: { hidden: ["gems"] }, agent: { key: "" }, ext: { a: 2, b: 1 } });
const now = doc({ nav: { hidden: [] }, agent: { key: "k" }, ext: { a: 1, b: 3, c: 1 } });
const got = mergeConfig(mine, was, now) as unknown as Record<string, Record<string, unknown>>;
eq(got.nav, { hidden: ["gems"] }, "what I changed is kept");
eq(got.agent, { key: "k" }, "what another changed meanwhile is kept");
eq([got.ext!.a, got.ext!.b, got.ext!.c], [2, 3, 1], "add-on settings merge one by one");
eq(mergeConfig(mine, was, was).nav, mine.nav, "nobody else wrote: mine as it is");
eq(
  mergeConfig(doc({ x: 1 }), doc({ x: 1 }), doc({})),
  {},
  "a section that went away is not brought back",
);

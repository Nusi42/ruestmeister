/**
 * The manual's examples say what they come to (`Situation.expect`), and the
 * manual shows what the plan and the battle goal actually decide on each board. This
 * holds the two together: a change to how a plan decides that would make an
 * example lie fails here, before a user reads the lie.
 *
 * Run: `npm run test:unit`.
 */
import type { PlanSkill } from "./kits";
import {
  exampleInput,
  exampleOutcome,
  examplesOf,
  manualTabs,
  type ManualMember,
} from "./planManualExamples";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`manual: ${what}`);
};

const skill = (type_id: number, cooldown: number): PlanSkill => ({
  name: `S${type_id}`,
  type_id,
  cooldown,
  side: "enemy",
});
const me: ManualMember = { type_id: 4710, name: "Me", kit: [skill(47101, 0), skill(47102, 3)] };
const pal: ManualMember = { type_id: 8730, name: "Pal", kit: [skill(87301, 0), skill(87302, 4)] };

for (const two of [true, false]) {
  const tabs = manualTabs(me, two ? pal : null);
  ok(tabs !== null, "a known kit gives the tabs");
  for (const tab of tabs!)
    for (const ex of examplesOf(tab))
      for (const s of ex.situations) {
        const got = exampleOutcome(ex, exampleInput(me, two ? pal : null, s.board));
        ok(got === s.expect, `${tab.id}/${ex.id}/${s.label}: expected ${s.expect}, got ${got}`);
      }
}

// With one champion the examples that need two stand aside; the rest stay.
const solo = manualTabs(me, null)!;
ok(
  !solo.some((tab) => examplesOf(tab).some((ex) => ex.id === "whose")),
  "no second champion, no turn example",
);
ok(
  solo.every((tab) => tab.sections.length > 0),
  "every tab keeps a section with one champion",
);

// No kit known yet: nothing to build the examples from.
ok(manualTabs({ ...me, kit: [] }, pal) === null, "an unknown kit gives no tabs");

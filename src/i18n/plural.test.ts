/**
 * Rule 8 (docs/wording.md): a counted noun takes the form the language's
 * plural rule picks — "1 piece would move", "3 pieces would move".
 *
 * Run: `npm run test:unit`.
 */
import { translate } from "./index";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`plural: ${what}`);
};
const is = (got: string, want: string) => ok(got === want, `"${got}", wanted "${want}"`);

is(translate("en-US", "equipPlan.wouldMove", { pieces: 1 }), "1 piece would move");
is(translate("en-US", "equipPlan.wouldMove", { pieces: 3 }), "3 pieces would move");
is(translate("en-US", "equipPlan.wouldMove", { pieces: 0 }), "0 pieces would move");
is(translate("en-US", "build.rackAll", { count: 1 }), "The 1 piece is in the Fitting Room.");
is(translate("en-US", "teams.contestedTitle", { count: 1 }), "Who keeps the 1 contested piece?");
is(translate("en-US", "equipPlan.rowMoves", { count: 2 }), "2 pieces move");
is(translate("de-DE", "equipPlan.rowMoves", { count: 1 }), "1 Teil wandert");
// A count already written as text ("1,204") is no number: the other form.
is(translate("en-US", "equipPlan.wouldMove", { pieces: "1,204" }), "1,204 pieces would move");
is(translate("en-US", "equipPlan.wouldMove", { pieces: "1" }), "1 piece would move");

/**
 * The draft's loader step for a one-member draft, against a checked-in UI document
 * of the old shape: a draft narrowed to ONE member reads back as no team at
 * all — no member row, no shared halves — so the lone champion runs on her
 * own setup rather than as a "member" of a draft. A real team (two or more)
 * keeps everything.
 *
 * Run: `npm run test:unit`.
 */
import type { StoreDump } from "../api";
import { decodeAccount, defaultAdHocPlan, endTeamIfSolo, newTeamMember } from "./model";
import fixture from "../../tests/fixtures/optimizer-ui-solo-scratch.json";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`soloScratch: ${what}`);
};

const dump: StoreDump = {
  accountId: "made-up",
  label: null,
  lastSyncMs: 0,
  artifacts: [],
  champions: [],
  bonuses: [],
  tags: null,
  gearStats: null,
  teams: null,
  optimizerQueue: null,
  ui: fixture,
  builds: [],
  settings: {},
  presets: [],
  runs: {},
};

const old = decodeAccount(dump).scratchPlan;
ok(old != null, "the draft decodes");
ok(old!.members.length === 0, "a one-member draft reads back with no member");
ok(old!.enemy === null && old!.pool === null && old!.context === null, "its shared halves go");

// A team stays a team.
const two = defaultAdHocPlan();
two.members = [101, 102].map(newTeamMember);
endTeamIfSolo(two);
ok(two.members.length === 2, "two members stay");

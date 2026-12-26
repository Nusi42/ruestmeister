/**
 * `setDescription`: the game's own texts from the corpus win over SFC's
 * curated copy, which went stale when game 12.00 cut a sentence from the
 * 9-piece Mercurial tier. A variable set's tier lines come as the game
 * writes them, count included.
 *
 * Run: `npm run test:unit`.
 */
import curated from "../assets/setDescriptions.json";
import { setDescription } from "./model";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`setDescription: ${what}`);
};

/** Mercurial — the 9-piece variable set. */
const MERCURIAL = 66;
const CUT = "start of this Champion";

const stale = (curated as Record<string, { byPieces?: Record<string, string> }>)[String(MERCURIAL)];
ok(
  stale?.byPieces?.["9"]?.includes(CUT) === true,
  "the curated copy still carries the cut sentence",
);

const desc = setDescription(MERCURIAL);
ok(desc?.game === true, "Mercurial's text is the game's");
const nine = desc?.byPieces?.["9"] ?? "";
ok(nine.includes("(9 pcs.)"), `the 9-piece line names its count as the game writes it: ${nine}`);
ok(nine.includes("Total Guard"), "the 9-piece line is the Total Guard tier");
ok(!nine.includes(CUT), "the 9-piece line has no start-of-turn sentence");

// A classic set reads the game's set text too.
ok(setDescription(1)?.game === true, "a classic set's text is the game's");

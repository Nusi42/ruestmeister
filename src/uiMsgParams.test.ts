/**
 * A backend message's `difficulty` value reads as the game names it
 * (`src/uiMsgParams.ts`), whichever layer raised the message.
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import { uiMsg } from "./appMessages";
import { shownParams } from "./uiMsgParams";

function ok(cond: unknown, what: string) {
  if (!cond) throw new Error(`uiMsgParams: ${what}`);
}

ok(shownParams({ difficulty: "Insane" })?.difficulty === "Nightmare", "a key reads as its name");
ok(shownParams({ difficulty: "Nightmare" })?.difficulty === "Nightmare", "a name stays a name");
ok(shownParams({ difficulty: "Unknown" })?.difficulty === "Unknown", "an unknown key stays");
ok(shownParams({ boss: "x" })?.boss === "x", "other values pass through");
ok(shownParams(undefined) === undefined, "no values: none");

// A message naming one of the app's controls gets it from the catalog
// (`labels` in shared/app-messages.json): Rust knows no control's label.
{
  const t = (key: string, p?: Record<string, string | number>) => `${key}:${p?.start ?? "-"}`;
  ok(
    uiMsg(t, { key: "backend.gameNotStarted" }) === "backend.gameNotStarted:home.startGame:-",
    "a control's name is filled from the catalog",
  );
}

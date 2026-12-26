/**
 * The What's new tab reads the release notes in the app's language
 * (`historyFor`): German gets each release's "Deutsch:" section, English its
 * "English:" one, and a release without the language keeps its English.
 *
 * Run: `npm run test:unit`.
 */
import { historyFor } from "./aboutDialog";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(what);
};

const MD = [
  "# History",
  "Note.",
  "",
  "## v2 — d",
  "English:",
  "- two en",
  "",
  "Deutsch:",
  "- two de",
  "",
  "## v1 — d",
  "English:",
  "- one en",
  "",
].join("\n");

const de = historyFor(MD, "de-DE");
ok(de.includes("# History") && de.includes("## v2") && de.includes("## v1"), "headings stay");
ok(de.includes("- two de") && !de.includes("- two en"), "German section shown");
ok(de.includes("- one en"), "a release without German keeps its English");
ok(!de.includes("Deutsch:") && !de.includes("English:"), "section labels are gone");
const en = historyFor(MD, "en-US");
ok(en.includes("- two en") && !en.includes("- two de"), "English section shown");

#!/usr/bin/env node
// PostToolUse hook: after an edit to the English catalog, the user guide's
// handwritten part or the rule file itself, run the wording check and hand its
// report back to the model (exit 2) while the edit is fresh. The check reads
// the BUILT guide (userDocs/README.md), so an edit to docs/user-guide.md
// builds it first. Silent on every other
// edit and when the check is clean. The rules live in docs/wording.md; the
// check in scripts/check-wording.mjs. Same shape as scripts/notes-hook.mjs.
import { endWithChecks, hookedFile } from "./lib/edit-hook.mjs";

const file = hookedFile();
const guide = /(^|[\\/])docs[\\/]user-guide\.md$/i.test(file);
if (guide || /(^|[\\/])(en-US\.ts|wording\.md)$/i.test(file))
  endWithChecks(
    guide ? ["gen-user-guide.mjs", "check-wording.mjs"] : ["check-wording.mjs"],
    "wording check failed",
    (out) => {
      // The first problems are enough to act on; the full list is one command away.
      const lines = out.split("\n").filter(Boolean);
      const shown = lines.slice(0, 30);
      if (lines.length > shown.length)
        shown.push(
          `  … and ${lines.length - shown.length} more — npm run check:wording prints them all`,
        );
      return shown.length ? shown.join("\n") + "\n" : "";
    },
  );

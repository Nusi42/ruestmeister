#!/usr/bin/env node
// The app was renamed, and its old name must not come back: fails on it, in
// any case, in a tracked file's text or path. Allowed are only the files that
// bring a user's things over from the old name, each with its reason (MAY),
// and the address of the GitHub repository, which still carries it (REPO).
// A new exception is a line here, never a reworded name.
//
//   node scripts/check-old-name.mjs

import { execFileSync } from "node:child_process";

const OLD = "rslplay";

/** The files that must know the old name, and why. */
export const MAY = {
  "scripts/check-old-name.mjs": "this check",
  "scripts/test/old-name.test.mjs": "this check's test",
  "shared/app-consts.json": "OLD_APP_NAME, the one spelling the take-over reads",
  "crates/appconfig/src/app_consts.rs": "generated from it",
  "gamebridge/src/AppConsts.g.cs": "generated from it",
  "src/appConsts.ts": "generated from it",
  "src-tauri/src/takeover.rs": "takes over the old app's folders",
  "src/takeOver.tsx": "asks for it",
  "tests/playwright/take-over.spec.ts": "its test",
  "docs/stored-data.md": "says how the take-over works",
};

/** The findings as `file:line: text`, over `[file, line number, text]` rows. */
export function oldNames(rows) {
  return rows
    .filter(([file, , text]) => !(file in MAY) && text.toLowerCase().includes(OLD))
    .map(([file, line, text]) => `${file}:${line}: ${text.trim().slice(0, 160)}`);
}

/** git's answer; no match is its exit code 1, not a failure. */
function git(...args) {
  try {
    return execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 26 });
  } catch (e) {
    if (e.status === 1) return "";
    throw e;
  }
}

if (process.argv[1]?.endsWith("check-old-name.mjs")) {
  const lines = (s) => s.split("\n").filter(Boolean);
  const rows = lines(git("grep", "-nIi", "--untracked", OLD)).map((l) => {
    const m = /^(.*?):(\d+):(.*)$/.exec(l);
    return [m[1], m[2], m[3].replace(/\r$/, "")];
  });
  const found = oldNames(rows);
  for (const f of lines(git("ls-files")))
    if (f.toLowerCase().includes(OLD)) found.push(`${f}: the file's own name`);
  if (found.length) {
    console.error(`check:old-name: ${found.length} uses of the app's old name:`);
    for (const f of found) console.error(`  ${f}`);
    process.exit(1);
  }
  console.log("check:old-name: clean");
}

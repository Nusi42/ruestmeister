#!/usr/bin/env node
// PostToolUse hook: format the file that was just written, immediately.
//
// The counterpart to scripts/ssot-hook.mjs, and DELIBERATELY the opposite shape.
// The SSOT guard reports a problem only a human or model can fix, so it exits 2
// to push the violation back. Formatting is mechanical — there is nothing to
// decide — so this rewrites the file and always exits 0.
//
// That difference is the whole point. A formatter wired as a BLOCKING gate
// turns every agent edit into write -> build fails on whitespace -> run fixer
// -> re-read -> retry, which burns a cycle and fills the context with diffs
// nobody reasoned about. Formatting silently on write means the model never
// spends a thought on it, and `check:format` in the build then almost never
// fires — which is what a gate should look like.
//
// Silent on non-source edits, and never fails the tool call: a formatter that
// cannot run is not a reason to lose the edit.
import { hookedFile, runScript } from "./lib/edit-hook.mjs";

const file = hookedFile();
if (/\.(cs|rs|tsx?|jsx?|mjs|cjs)$/.test(file)) {
  try {
    runScript("format.mjs", [file]);
  } catch {
    // A syntax error mid-edit is the common case here, and the model is about
    // to fix it anyway; the build gate is the backstop. Never block the write.
  }
}

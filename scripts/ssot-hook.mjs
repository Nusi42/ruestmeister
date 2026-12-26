#!/usr/bin/env node
// PostToolUse hook: after an edit to a source file, run the SSOT guard and, if it
// finds a hardcoded game constant, surface the violations back to the model
// (exit 2) so it's fixed immediately. Silent on non-source edits and when clean.
import { endWithChecks, hookedFile } from "./lib/edit-hook.mjs";

// Only game-facing source.
if (/\.(cs|rs|tsx?)$/.test(hookedFile())) endWithChecks(["check-ssot.mjs"], "SSOT guard failed");

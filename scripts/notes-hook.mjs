#!/usr/bin/env node
// PostToolUse hook: after an edit to BACKLOG.md or MEMORY.md, check that the
// file still reads as what it is — an open list, and durable knowledge — and
// surface the drift back to the model (exit 2) while the edit is fresh.
//
// Both files drift the same way: finished work gets described in place instead
// of deleted, and detail that belongs in docs/ accumulates under a task
// heading. The rule already existed in the files' own headers; a check is what
// makes it hold. Silent on every other edit and when clean.
import { endWithChecks, hookedFile } from "./lib/edit-hook.mjs";

// Only the two files this guard is about — matched on the basename so it
// fires whatever the path separator or working directory.
if (/(^|[\\/])(BACKLOG|MEMORY)\.md$/i.test(hookedFile()))
  endWithChecks(["check-notes.mjs"], "notes guard failed");

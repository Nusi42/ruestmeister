#!/usr/bin/env node
// BACKLOG.md and MEMORY.md each have ONE job, and both drift the same way:
// finished work is described in place instead of deleted, until the open list
// is mostly a changelog and nobody can see what is actually left.
//
// This is the guard for that. It is deliberately CRUDE — it counts
// closed-status phrasing and flags items that have grown past a size a task
// can plausibly be — because the judgement of what to keep is the author's;
// what a check can do is refuse to let it happen silently.
//
//   node scripts/check-notes.mjs          report, exit 1 if over budget
//   node scripts/check-notes.mjs --quiet  same, only the summary
//
// Where the content belongs instead:
//   an open ask                  -> stays, as a few lines
//   how the working system behaves -> docs/reference/ or the topic's own doc
//   a trap that cost a probe     -> MEMORY.md
//   what we already did          -> nowhere. git history is the archive.

import { readFileSync } from "node:fs";

import { NOTE_FILES, SESSION_KEY, sessionLines } from "./lib/notes.mjs";

/** Phrases that mean "this is finished" — the thing a backlog must not carry. */
const CLOSED =
  /\b(SHIPPED|CLOSED|VERIFIED LIVE|MEASURED LIVE|is (?:now )?(?:DONE|FIXED)|landed \d{4}-\d{2}|already (?:ships|works|shipped))\b/gi;

/** An item longer than this is almost always carrying its own history. */
const MAX_ITEM_LINES = 40;
/** How many closure marks an item may carry before it reads as a changelog. */
const MAX_CLOSED_PER_ITEM = 2;

const ITEM = /^\s*-\s\*\*/;

/**
 * A backlog entry is titled by its OPEN PROBLEM. A status phrase ("what is
 * left", "follow-ups", "the tail") says nothing about what is wrong, and
 * invites a list of unrelated problems under one heading.
 */
const STATUS_TITLE =
  /what(?:'s| is| are)? (?:still )?(?:left|open|remaining)|what the .{0,30} left|follow-?ups?\b|follow-?ons?\b|remaining (?:phases?|slices?|depth|work)|open ends|the tail\b/i;

/**
 * MEMORY.md is prose in sections, not a task list: a `- **…**` line there is a
 * bullet inside a standing rule, and the next one may be pages away. Measuring
 * "items" across it reports one 200-line entry that is really a whole section,
 * so the size rule is scoped to the backlog. The closure rule still applies —
 * a memory that describes finished work is as wrong as a backlog that does.
 */
const SIZE_RULE_FILES = new Set(["docs/BACKLOG.md"]);

/** A heading also ends an item — otherwise one bullet swallows the section. */
const HEADING = /^#{1,6}\s|^\*\*[A-Z]/;

function items(text) {
  const lines = text.split("\n");
  const out = [];
  let cur = null;
  lines.forEach((line, i) => {
    if (ITEM.test(line)) {
      if (cur) out.push(cur);
      cur = { head: line.trim().slice(0, 64), start: i + 1, lines: 0, closed: [], raw: [] };
    } else if (HEADING.test(line) && cur) {
      out.push(cur);
      cur = null;
    }
    if (!cur) return;
    cur.lines += 1;
    cur.raw.push(line);
    // Count OCCURRENCES, not lines: two claims of doneness on one line are
    // still two, and a short dense entry slipped through a per-line count.
    const hits = line.match(CLOSED);
    if (hits) for (let n = 0; n < hits.length; n++) cur.closed.push(i + 1);
  });
  if (cur) out.push(cur);
  return out;
}

const problems = [];

for (const file of NOTE_FILES) {
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    continue; // a repo without one of them is not this check's business
  }
  // A session line ties a note to a private session (scripts/lib/notes.mjs);
  // the post-edit hook removes the one Claude Code writes into front matter.
  for (const line of sessionLines(text)) {
    problems.push({
      file,
      line,
      head: SESSION_KEY,
      why: "session data never goes into a note: delete the line",
    });
  }
  for (const it of items(text)) {
    if (it.closed.length > MAX_CLOSED_PER_ITEM) {
      problems.push({
        file,
        line: it.start,
        head: it.head,
        why: `${it.closed.length} closed-status phrases (max ${MAX_CLOSED_PER_ITEM}) — lines ${it.closed
          .slice(0, 6)
          .join(", ")}`,
      });
    }
    const title =
      it.raw
        .slice(0, 3)
        .join(" ")
        .match(/^\s*-\s\*\*([\s\S]*?)\*\*/)?.[1] ?? "";
    if (SIZE_RULE_FILES.has(file) && STATUS_TITLE.test(title)) {
      problems.push({
        file,
        line: it.start,
        head: it.head,
        why: "the title is a status phrase — title the entry by its open problem",
      });
    }
    if (SIZE_RULE_FILES.has(file) && it.lines > MAX_ITEM_LINES) {
      problems.push({
        file,
        line: it.start,
        head: it.head,
        why: `${it.lines} lines (max ${MAX_ITEM_LINES}) — an item this long is carrying reference material`,
      });
    }
  }
}

const quiet = process.argv.includes("--quiet");

if (problems.length === 0) {
  if (!quiet) console.log("notes guard: clean — the open lists read as open lists.");
  process.exit(0);
}

console.error("notes guard: these entries describe finished work or have grown into docs.\n");
for (const p of problems) {
  console.error(`  ${p.file}:${p.line}`);
  console.error(`    ${p.head}`);
  console.error(`    ${p.why}\n`);
}
console.error(
  "Fix by MOVING, not deleting outright:\n" +
    "  · the open ask stays here, as a few lines\n" +
    "  · how the system behaves -> docs/reference/ or the topic's own doc\n" +
    "  · a trap that cost a probe or a killed game -> MEMORY.md\n" +
    "  · what we already did -> nowhere; git history is the archive\n" +
    "A pointer back is only worth it when a reader would NOT already be in\n" +
    "that file for this subject — the doc map in CLAUDE.md is what makes that\n" +
    "true, so add a row there when you add a doc.\n",
);
process.exit(1);

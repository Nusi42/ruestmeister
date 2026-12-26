// The private-data guard's pattern list (docs/git-workflow.md). The values
// that must never reach the repository (real names, private addresses, the
// Windows account name, private folder names) live outside every
// repository, in two files read together:
//
//   ~/.config/common/private-patterns.txt   shared by all the owner's repositories
//   ~/.config/ruestmeister/private-patterns.txt  this repository's own
//
// or in the files `RUESTMEISTER_PRIVATE_PATTERNS` names (a list, separated like
// PATH). A missing file is skipped. One JavaScript regular expression per
// line, matched case-insensitively; `#` starts a comment line. Write a value
// as a whole word (`\bvalue\b`) where it also occurs inside ordinary words.
// The master and its work folders must have at least one of the files:
// without any the guard fails there instead of passing with nothing checked.
// A plain clone (a contributor's, on another machine) passes without one.
//
// Findings name the pattern's file and line number, never the value.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/** The environment variable that overrides the pattern files' paths. */
export const PATTERNS_ENV = "RUESTMEISTER_PRIVATE_PATTERNS";

/** The folders under `~/.config` holding a pattern file: shared, then this repository's. */
export const PATTERN_DIRS = Object.freeze(["common", "ruestmeister"]);

/**
 * Whether a checkout of `role` must have a pattern file: the maintainer's
 * checkouts.
 *
 * @param {"master" | "work" | "plain"} role
 * @returns {boolean}
 */
export function requiresPatterns(role) {
  return role !== "plain";
}

/**
 * The pattern files' paths.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string[]}
 */
export function patternsPaths(env = process.env) {
  const listed = env[PATTERNS_ENV];
  if (listed !== undefined) return listed.split(path.delimiter).filter(Boolean);
  return PATTERN_DIRS.map((dir) => path.join(os.homedir(), ".config", dir, "private-patterns.txt"));
}

/**
 * How a finding names a pattern file: its folder and file name, never the
 * full path (which would name the home folder).
 *
 * @param {string} file
 * @returns {string}
 */
export function patternsLabel(file) {
  return `${path.basename(path.dirname(file))}/${path.basename(file)}`;
}

/**
 * The head of every "no pattern file" line: `tool`, then the files looked
 * for. What follows says whether that is a fault (`missingPatternsMessage`).
 *
 * @param {string} tool
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string}
 */
export function noPatternsHead(tool, env = process.env) {
  return `${tool}: no pattern file (${patternsPaths(env).map(patternsLabel).join(", ")})`;
}

/**
 * What a check says when a checkout that must have a pattern file has none
 * (`requiresPatterns`). `tool` heads the line, as the check's other lines.
 *
 * @param {string} tool
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string}
 */
export function missingPatternsMessage(tool, env = process.env) {
  return (
    `${noPatternsHead(tool, env)}. ` +
    "The master and its work folders need one (docs/git-workflow.md); create it outside the repository."
  );
}

/**
 * The patterns of a pattern file's text, each with its file label and line.
 *
 * @param {string} text
 * @param {string} [file] the label findings use
 * @returns {{ file: string, line: number, re: RegExp }[]}
 */
export function parsePatterns(text, file = "patterns") {
  return text.split(/\r?\n/).flatMap((raw, i) => {
    const source = raw.trim();
    if (source === "" || source.startsWith("#")) return [];
    try {
      return [{ file, line: i + 1, re: new RegExp(source, "i") }];
    } catch {
      // Never echo the pattern itself: it is private.
      throw new Error(`private patterns: ${file}:${i + 1} is not a valid regular expression`);
    }
  });
}

/**
 * The patterns from every pattern file that exists, or `undefined` when none
 * does.
 *
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {{ file: string, line: number, re: RegExp }[] | undefined}
 */
export function loadPatterns(env = process.env) {
  const files = patternsPaths(env).filter((f) => fs.existsSync(f));
  if (files.length === 0) return undefined;
  return files.flatMap((f) => parsePatterns(fs.readFileSync(f, "utf8"), patternsLabel(f)));
}

/**
 * The findings in one text: `<where>:<line>:<column>: private pattern <file>:<n>`.
 *
 * @param {string} text
 * @param {{ file: string, line: number, re: RegExp }[]} patterns
 * @param {string} where
 * @returns {string[]}
 */
export function findPrivate(text, patterns, where) {
  const found = [];
  text.split(/\r?\n/).forEach((line, i) => {
    for (const p of patterns) {
      const m = p.re.exec(line);
      if (m) found.push(`${where}:${i + 1}:${m.index + 1}: private pattern ${p.file}:${p.line}`);
    }
  });
  return found;
}

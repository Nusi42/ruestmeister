#!/usr/bin/env node
// The Claude Code PostToolUse hook (.claude/settings.json): hands the file
// an agent just edited to the per-edit checks, and a shell command's
// checkout to its line-ending repair. Claude Code passes the tool
// call as JSON on stdin (`tool_input.file_path`, or `notebook_path`). On a
// finding the report goes to stderr with exit code 2, which Claude Code
// feeds back to the agent.
//
// Claude Code starts this file from the session's folder
// ($CLAUDE_PROJECT_DIR), often the master, whose copy lags until its main
// moves. So it stays small and stable: it finds the checkout from the edited
// file and hands the file to that checkout's own scripts/lib/after-edit.mjs,
// which does the work.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { runAsScript } from "./lib/run-as-script.mjs";

/** Exit code that makes Claude Code show stderr to the agent. */
const FEEDBACK_EXIT_CODE = 2;

/** The module that handles an edited file, relative to a checkout's root. */
export const AFTER_EDIT = path.join("scripts", "lib", "after-edit.mjs");

/**
 * The edited file named by the hook input, if any.
 *
 * @param {string} stdin
 * @returns {string | undefined}
 */
export function editedFile(stdin) {
  let input;
  try {
    input = JSON.parse(stdin);
  } catch {
    return undefined;
  }
  const tool = input?.tool_input;
  if (typeof tool !== "object" || tool === null) return undefined;
  for (const key of ["file_path", "notebook_path"]) {
    const value = tool[key];
    if (typeof value === "string" && value !== "") return value;
  }
  return undefined;
}

/**
 * The checkout that contains `file`: the nearest folder above it with
 * `.git` and {@link AFTER_EDIT}, or `undefined`.
 *
 * @param {string} file an absolute path
 * @returns {string | undefined}
 */
export function checkoutOf(file) {
  return checkoutAt(path.dirname(path.resolve(file)));
}

/**
 * The checkout that contains the folder `dir` (itself included), or
 * `undefined`.
 *
 * @param {string} dir an absolute path
 * @returns {string | undefined}
 */
export function checkoutAt(dir) {
  for (;;) {
    if (fs.existsSync(path.join(dir, ".git")) && fs.existsSync(path.join(dir, AFTER_EDIT))) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

/**
 * The repository-relative path (`/` separators) of `file`, or `undefined`
 * when it lies outside `base`.
 *
 * @param {string} base
 * @param {string} file
 * @returns {string | undefined}
 */
export function relativeTo(base, file) {
  const rel = path.relative(base, path.resolve(base, file));
  if (rel === "" || rel.startsWith("..") || path.isAbsolute(rel)) return undefined;
  return rel.split(path.sep).join("/");
}

/** The tools that run a shell command, and so may write any file. */
export const SHELL_TOOLS = ["Bash", "PowerShell"];

async function main() {
  const stdin = fs.readFileSync(0, "utf8");
  const named = editedFile(stdin);
  if (named === undefined) {
    // A shell command names no file: the checkout is the one it ran in.
    let input;
    try {
      input = JSON.parse(stdin);
    } catch {
      return;
    }
    if (!SHELL_TOOLS.includes(input?.tool_name) || typeof input?.cwd !== "string") return;
    const root = checkoutAt(path.resolve(input.cwd));
    if (root === undefined) return;
    const handler = await import(pathToFileURL(path.join(root, AFTER_EDIT)).href);
    // An older checkout's module may not have it yet.
    handler.afterShell?.(root);
    return;
  }
  const file = path.resolve(named);
  if (!fs.existsSync(file)) return;
  const root = checkoutOf(file);
  const rel = root === undefined ? undefined : relativeTo(root, file);
  if (root === undefined || rel === undefined) return;
  const handler = await import(pathToFileURL(path.join(root, AFTER_EDIT)).href);
  const report = await handler.afterEdit(root, file, rel);
  if (report === undefined) return;
  console.error(report);
  process.exitCode = FEEDBACK_EXIT_CODE;
}

// Only when run as the hook, so the tests can import the helpers. Never a
// failure of its own: a broken hook must not block edits.
if (runAsScript(import.meta.url)) await main();

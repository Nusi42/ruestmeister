// What the Claude Code post-edit hook does with an edited file, in the
// checkout that holds the file. scripts/post-edit.mjs, which Claude Code
// starts from the session's folder (often the master, whose code lags until
// main moves), only finds the checkout and loads this module from it, so the
// checkout's own, current code decides. Tests in scripts/test/hooks.test.mjs.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { NOTE_FILES, hasToolKeys, withoutToolKeys } from "./notes.mjs";

/**
 * The per-edit hooks, run in this order with the tool call on stdin. Each
 * stays silent (exit 0) when the file is not its business; exit 2 is a
 * finding for the agent.
 */
export const EDIT_HOOKS = [
  "ssot-hook.mjs",
  "format-hook.mjs",
  "notes-hook.mjs",
  "wording-hook.mjs",
];

/**
 * Removes the front-matter keys Claude Code writes into a note
 * (originSessionId, modified, node_type). Other files stay as they are.
 *
 * @param {string} file the absolute path
 * @param {string} rel its repository-relative path (`/` separators)
 * @returns {boolean} whether the file changed
 */
export function cleanNote(file, rel) {
  if (!NOTE_FILES.includes(rel)) return false;
  const text = fs.readFileSync(file, "utf8");
  if (!hasToolKeys(text)) return false;
  fs.writeFileSync(file, withoutToolKeys(text));
  return true;
}

/**
 * Puts LF back into the changed files that hold CRLF although `.gitattributes`
 * stores them as LF. The Edit and Write tools pass the format hook, but a
 * shell edit passes no hook, and on Windows it often writes CRLF (Python's
 * text mode, PowerShell's Set-Content). Git stores LF anyway, so nothing
 * shows in a diff, but the format gate reads the working tree and fails on
 * line endings alone. A file stored as CRLF (`.ps1`) keeps its CRLF.
 *
 * @param {string} root the checkout's root
 * @returns {string[]} the repository-relative paths it rewrote
 */
export function restoreLf(root) {
  const git = (/** @type {string[]} */ args, /** @type {string} */ input = "") =>
    spawnSync("git", args, { cwd: root, input, encoding: "utf8", maxBuffer: 64 << 20 });
  const status = git(["status", "--porcelain", "-z", "--untracked-files=all"]);
  if (status.status !== 0) return [];
  /** @type {string[]} */
  const changed = [];
  const tokens = status.stdout.split("\0");
  for (let i = 0; i < tokens.length; i++) {
    const entry = tokens[i];
    if (entry.length < 4 || entry[0] === "D" || entry[1] === "D") continue;
    changed.push(entry.slice(3));
    // A rename or copy carries its old path as the next token.
    if (/[RC]/.test(entry.slice(0, 2))) i++;
  }
  if (changed.length === 0) return [];
  const attrs = git(["check-attr", "-z", "eol", "--stdin"], changed.join("\0") + "\0");
  if (attrs.status !== 0) return [];
  /** @type {string[]} */
  const fixed = [];
  const out = attrs.stdout.split("\0");
  for (let i = 0; i + 2 < out.length; i += 3) {
    if (out[i + 2] !== "lf") continue;
    const rel = out[i];
    const file = path.join(root, rel);
    if (!fs.statSync(file, { throwIfNoEntry: false })?.isFile()) continue;
    const bytes = fs.readFileSync(file);
    if (bytes.includes(0) || !bytes.includes("\r\n")) continue;
    fs.writeFileSync(file, bytes.toString("utf8").replaceAll("\r\n", "\n"));
    fixed.push(rel);
  }
  return fixed;
}

/**
 * Handles a shell command: restores LF in the files it changed, then formats
 * those, since a shell edit passed no format hook either.
 *
 * @param {string} root the checkout's root
 */
export function afterShell(root) {
  const fixed = restoreLf(root);
  if (fixed.length === 0) return;
  spawnSync(process.execPath, [path.join(root, "scripts", "format.mjs"), ...fixed], {
    cwd: root,
    stdio: "ignore",
  });
}

/**
 * Handles one edited file: cleans a note, then runs the per-edit hooks of
 * this checkout on it.
 *
 * @param {string} root the checkout's root
 * @param {string} file the edited file's absolute path
 * @param {string} rel its repository-relative path (`/` separators)
 * @returns {Promise<string | undefined>} the findings, if any
 */
export async function afterEdit(root, file, rel) {
  cleanNote(file, rel);
  const input = JSON.stringify({ tool_input: { file_path: file } });
  const reports = [];
  for (const hook of EDIT_HOOKS) {
    const run = spawnSync(process.execPath, [path.join(root, "scripts", hook)], {
      cwd: root,
      input,
      encoding: "utf8",
    });
    if (run.status !== 0) reports.push((run.stderr || run.stdout || `${hook} failed`).trim());
  }
  return reports.length === 0 ? undefined : reports.join("\n\n");
}

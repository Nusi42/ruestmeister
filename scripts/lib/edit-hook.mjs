// What the per-edit hooks (`EDIT_HOOKS` in after-edit.mjs) share: the edited
// file off the tool call on stdin, and a check whose report goes back to the
// agent.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { editedFile } from "../post-edit.mjs";

const SCRIPTS = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

/** The file the tool call on stdin edited; "" when it names none. */
export const hookedFile = () => editedFile(fs.readFileSync(0, "utf8")) ?? "";

/**
 * Runs one script of this folder, quietly.
 *
 * @param {string} name
 * @param {string[]} args
 */
export function runScript(name, args = []) {
  execFileSync(process.execPath, [path.join(SCRIPTS, name), ...args], {
    stdio: ["ignore", "pipe", "pipe"],
  });
}

/**
 * Runs the scripts in order and ends the hook: exit 0 when all pass, else
 * exit 2 with the failed one's output, which reaches the model as blocking
 * feedback.
 *
 * @param {string[]} names
 * @param {string} silent what to say when the failed script said nothing
 * @param {(out: string) => string} shown what of the output to show
 */
export function endWithChecks(names, silent, shown = (out) => out) {
  try {
    for (const name of names) runScript(name);
  } catch (e) {
    const { stdout, stderr } = /** @type {{ stdout?: Buffer, stderr?: Buffer }} */ (e);
    const out = (stdout?.toString() || "") + (stderr?.toString() || "");
    process.stderr.write(shown(out) || `${silent}\n`);
    process.exit(2);
  }
  process.exit(0);
}

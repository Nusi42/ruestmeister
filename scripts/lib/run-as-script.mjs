// Whether a script was started itself, not imported by another module.
//
// Both sides go through realpath: node resolves `import.meta.url` through a
// junction, but leaves `process.argv[1]` as the caller typed it. Compared as
// they are, a script started through a junction to its checkout does nothing
// and still exits 0, and the build goes on without what it should have made.
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const real = (path) => {
  try {
    return realpathSync.native(path);
  } catch {
    return path; // Not on disk: compare what we were given.
  }
};

/** `runAsScript(import.meta.url)`: is this module the script node was given? */
export function runAsScript(metaUrl, started = process.argv[1]) {
  return started !== undefined && real(fileURLToPath(metaUrl)) === real(resolve(started));
}

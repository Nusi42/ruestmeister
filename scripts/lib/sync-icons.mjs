// What the icon sync scripts (`scripts/sync-*-icons*.mjs`) share: the repo
// root, the SSOT, the bridge's read-only JSON route, and the two start-up
// checks (cwebp and the bridge up; the SFC art folder there).

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { bridgeFetch, bridgePort } from "../bridge-port.mjs";
import { cwebp, CWEBP_HINT } from "../webp.mjs";

export const root = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const dataDir = join(root, "docs", "reference", "data");
export const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));
/** Bundle names, asset paths and ids are game constants: they live in the SSOT. */
export const surface = readJson(join(root, "shared", "game-surface.json"));

/** The bridge on its configured port: `get` rejects when it is unreachable. */
export function connectBridge() {
  const PORT = bridgePort();
  const BASE = `http://localhost:${PORT}`;
  return { PORT, get: (u) => bridgeFetch(BASE + u).then((r) => r.json()) };
}

/** True when cwebp is installed and the bridge answers `/status` (a `get`
 *  that resolves `{ error }` instead of rejecting counts as unreachable);
 *  otherwise says why and sets the exit code. */
export async function toolsAndBridgeUp({ PORT, get }) {
  if (!cwebp()) {
    console.error(CWEBP_HINT);
    process.exitCode = 1;
    return false;
  }
  try {
    if ((await get("/status"))?.error) throw new Error("unreachable");
  } catch {
    console.error(`bridge unreachable on :${PORT} — start the game first`);
    process.exitCode = 1;
    return false;
  }
  return true;
}

/** Exits with a message when the SFC asset folder `dir` is not there. */
export function requireArtDir(script, what, dir) {
  if (dir && existsSync(dir)) return;
  console.error(
    `${script}: SFC ${what} art not found at ${dir ?? "<no SFC asset pack configured>"}`,
  );
  process.exit(1);
}

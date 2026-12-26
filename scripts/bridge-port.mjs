// The bridge port the app is actually configured for — the one place the
// scripts agree on it.
//
// Reads `ports.bridge` from the user's config (`%APPDATA%\ruestmeister\
// config.toml`) so tooling keeps working when the port has been changed, and
// falls back to the shipped default. A `--port N` argument always wins.
// It also holds the other things every script must spell the app's way: the
// app's data folder, its store, and the shared/app-consts.json values.
//
//   import { bridgePort } from "./bridge-port.mjs";
//   const PORT = bridgePort(process.argv);

import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** Every value of shared/app-consts.json — the one spelling Rust, TS and the
 *  plugin are generated from — so a script reading it here cannot drift. */
export const APP_CONSTS = Object.fromEntries(
  Object.entries(
    JSON.parse(
      readFileSync(
        join(dirname(fileURLToPath(import.meta.url)), "..", "shared", "app-consts.json"),
        "utf8",
      ),
    ).consts,
  ).map(([name, c]) => [name, c.value]),
);

/** The shipped default bridge port. */
export const DEFAULT_BRIDGE_PORT = APP_CONSTS.DEFAULT_BRIDGE_PORT;

/**
 * The app's data folder on this machine (Tauri identifier `ruestmeister`): the
 * roaming APPDATA on Windows, Application Support on macOS, the XDG config
 * folder elsewhere. Null where the platform's base is unknown. The one place
 * the scripts spell it.
 */
export function appDataDir() {
  const base =
    process.platform === "win32"
      ? process.env.APPDATA
      : process.platform === "darwin"
        ? join(homedir(), "Library", "Application Support")
        : (process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"));
  return base ? join(base, "ruestmeister") : null;
}

/** This machine's store — the same file the app opens — or null. */
export function defaultStorePath() {
  const dir = appDataDir();
  return dir ? join(dir, "index.db") : null;
}

/** The capture of `value` (a regex source with one group) that `key` of
 *  the config's `[section]` holds, or null when unset or unreadable. Only
 *  that section: another may carry the same key. */
function configuredRaw(section, key, value) {
  const dir = appDataDir();
  if (!dir) return null;
  try {
    const toml = readFileSync(join(dir, "config.toml"), "utf8");
    // The section runs to the next header or the end of the FILE (`$` alone
    // would stop at the end of the header's own line under the `m` flag).
    const body = new RegExp(`^\\s*\\[${section}\\]([\\s\\S]*?)(?=^\\s*\\[|(?![\\s\\S]))`, "m").exec(
      toml,
    );
    return (body && new RegExp(`^\\s*${key}\\s*=\\s*${value}`, "m").exec(body[1])?.[1]) ?? null;
  } catch {
    return null;
  }
}

/** One non-negative integer `key` of the config's `[section]`, or null when
 *  unset or unreadable. */
export function configuredInt(section, key) {
  const n = Number(configuredRaw(section, key, "(\\d+)") ?? NaN);
  return Number.isInteger(n) ? n : null;
}

/** One quoted string `key` of the config's `[section]`, or null. */
export function configuredString(section, key) {
  return configuredRaw(section, key, '"([^"]*)"');
}

/** `ports.bridge` from the app config, or null when unset/unreadable. */
export function configuredPort() {
  const port = configuredInt("ports", "bridge");
  return port != null && port > 0 && port < 65536 ? port : null;
}

/** How the arena legs learn (Settings › Arena): the config's `[arena]`
 *  values, else the shipped defaults. */
export function configuredArena() {
  return {
    fadeDays: configuredInt("arena", "fade_days") ?? APP_CONSTS.DEFAULT_ARENA_FADE_DAYS,
    fromDays: configuredInt("arena", "learn_from_days") ?? APP_CONSTS.DEFAULT_ARENA_LEARN_FROM_DAYS,
    regearPct: configuredInt("arena", "regear_pct") ?? APP_CONSTS.DEFAULT_ARENA_REGEAR_PCT,
    // The meta day (`YYYY-MM-DD`, UTC; none set, none applies) and the
    // share a battle before it counts.
    metaChangedOn:
      configuredString("arena", "meta_changed_on") ?? APP_CONSTS.DEFAULT_ARENA_META_CHANGED_ON,
    metaSharePct:
      configuredInt("arena", "meta_share_pct") ?? APP_CONSTS.DEFAULT_ARENA_META_SHARE_PCT,
  };
}

/**
 * The port to talk to: an explicit `--port N` in `argv`, else the configured
 * one, else the shipped default.
 */
export function bridgePort(argv = process.argv) {
  const i = argv.indexOf("--port");
  const explicit = i >= 0 ? Number(argv[i + 1]) : NaN;
  if (Number.isInteger(explicit) && explicit > 0) return explicit;
  return configuredPort() ?? DEFAULT_BRIDGE_PORT;
}

/**
 * The answer of one bridge route. A param that is null or undefined is left
 * out. An answer may be an `error`: `bridgeRead` throws on one.
 */
export async function bridgeGet(route, params = {}) {
  const url = new URL(`http://localhost:${bridgePort()}${route}`);
  for (const [name, value] of Object.entries(params))
    if (value != null) url.searchParams.set(name, String(value));
  return (await bridgeFetch(url)).json();
}

/** `fetch` with the key the bridge asks of every caller
 *  (`crates/gamelink/src/key.rs`); the app makes it at its first start. */
export function bridgeFetch(url, init = {}) {
  const file = join(process.env.LOCALAPPDATA ?? "", "ruestmeister", APP_CONSTS.BRIDGE_KEY_FILE);
  const key = existsSync(file) ? readFileSync(file, "utf8").trim() : "";
  const headers = { ...init.headers, [APP_CONSTS.BRIDGE_KEY_HEADER]: key };
  return fetch(url, { ...init, headers });
}

/** `bridgeGet` for a read that must work. */
export async function bridgeRead(route, params = {}) {
  const body = await bridgeGet(route, params);
  if (body.error) throw new Error(`${route} ${JSON.stringify(params)}: ${body.error}`);
  return body;
}

/** An `/appmodel-inspect` answer's members as a plain object. */
export const membersOf = (dump) =>
  Object.fromEntries((dump.members ?? []).map((m) => [m.name, m.value]));

/**
 * One positional `--name value` argument, or `def` when absent. Deliberately
 * positional and untyped, the way every dump/trace script here reads its
 * flags: `node:util`'s parseArgs wants an option schema declared up front,
 * which is more configuration than these ad-hoc probes have ever needed.
 *
 * A following `--flag` IS returned as the value — callers that care check for
 * a leading `--` themselves (dump-heroes does).
 */
export function arg(name, def = null, argv = process.argv) {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? (argv[i + 1] ?? def) : def;
}

/**
 * The gate every script that CHANGES the live account passes first. The
 * bridge only reads (CLAUDE.md); a script that starts a fight, clicks the
 * map or toggles Auto is the exception, and an exception asks before it
 * acts — not because the move costs anything, but because the account is
 * the user's and a mistyped flag must not spend it.
 *
 * `--yes` is the whole ceremony: one word, so a deliberate run is cheap and
 * an accidental one is impossible. `what` says what is about to happen, in
 * the words the user would use.
 */
export function confirmWrite(what, argv = process.argv) {
  if (argv.includes("--yes")) return;
  console.error(`refusing: ${what} changes the live account.\nAdd --yes to go ahead.`);
  process.exit(2);
}

/**
 * The loaded bundle whose name starts with `stem`. Bundles carry a VERSION
 * suffix (`RelicIcons_1`), so the stem is matched rather than the full name —
 * never match a bundle by its full name (MEMORY.md, learned the hard way).
 * The same convention the SSOT's `icons` section documents for every art
 * family. Null when the game has not loaded that bundle yet.
 */
export async function findBundle(stem, port = bridgePort()) {
  const res = await bridgeFetch(`http://localhost:${port}/bundles`);
  const all = (await res.json()).bundles ?? [];
  return (
    all.find((b) => b === stem) ??
    all.find((b) => b.startsWith(`${stem}_`)) ??
    all.find((b) => b.toLowerCase().startsWith(stem.toLowerCase())) ??
    null
  );
}

/**
 * Refuses to go on unless the game client shows ENGLISH. The dump scripts
 * write the committed corpora, whose names are the app's English fallback;
 * the app reads every other language from the game itself (docs/ssot.md,
 * "Game names"). The client's culture comes from `/localize-many`; a bridge
 * that cannot answer it is too old to tell, so it is refused too. A bridge
 * that is not running at all passes: nothing live is read then.
 */
export async function requireEnglishClient(base) {
  const ssot = JSON.parse(
    readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "..", "shared", "game-surface.json"),
      "utf8",
    ),
  );
  let answer;
  try {
    answer = await fetch(`${base}/localize-many`).then((r) => r.json());
  } catch {
    return;
  }
  const culture = String(answer?.culture ?? "");
  if (culture.startsWith(ssot.gameNames.englishPrefix)) return;
  console.error(
    culture
      ? `The game shows "${culture}". The corpora hold English names: switch the game to English, then run this again.`
      : "The bridge cannot tell the game's language (rebuild it with npm run bridge:inject).",
  );
  process.exit(1);
}

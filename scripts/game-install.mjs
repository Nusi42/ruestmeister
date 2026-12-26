// Where the Plarium Play launcher keeps the game on THIS machine — the one
// place the install layout is spelled, shared by every script that reads the
// client's files directly (bundle-icon sync, avatar export).
//
// Two roots matter, and they hold different things:
//   - `resources`: the launcher's DOWNLOAD cache — every bundle the client has
//     fetched since install, one directory per bundle and version
//     (`<Bundle>_<version>/<hash>/__data`; `__data` IS the UnityFS bundle).
//     Champions live here, one model bundle each, including the ones the
//     account has never seen.
//   - StreamingAssets/AssetBundles: the base set shipped with the client build
//     (`<Bundle>/<version>/<n>/WindowsPlayer/<Bundle>_<version>.unity3d`).
//     Village-resident UI bundles (StatusEffectIcons, Icons, ResourceIcons)
//     sit here; a newer revision of the same bundle may ALSO be in `resources`.
//
// Overridable with RUESTMEISTER_GAME_ROOT for a moved install; nothing here is a
// game constant in the SSOT sense — it is the launcher's filing, not the
// game's vocabulary.

import { readFileSync } from "node:fs";
import { join } from "node:path";

/** `…\PlariumPlay\StandAloneApps\raid-shadow-legends` (or the override). */
export function installRoot() {
  return (
    process.env.RUESTMEISTER_GAME_ROOT ??
    join(process.env.LOCALAPPDATA ?? "", "PlariumPlay", "StandAloneApps", "raid-shadow-legends")
  );
}

/** The launcher's bundle download cache. */
export function resourcesDir() {
  return join(installRoot(), "resources");
}

/** The client build's own bundle set. */
export function streamingBundlesDir() {
  return join(installRoot(), "build", "Raid_Data", "StreamingAssets", "AssetBundles");
}

/** The installed client's build id (the launcher manifest's
 *  `options.buildId`; appconfig::game_build_id reads the same), or null. The
 *  corpus dumps stamp it, so the app knows which game build its embedded
 *  data was read from. */
export function gameBuildId() {
  try {
    const m = JSON.parse(readFileSync(join(installRoot(), "build", "manifest.json"), "utf8"));
    return m?.options?.buildId ?? null;
  } catch {
    return null;
  }
}

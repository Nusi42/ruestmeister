// PNG -> WebP, the one encoder every icon sync uses.
//
// WHY THE SHIPPED ART IS WEBP AND FULL SIZE. The art families used to ship as
// PNGs resampled to a 64px ceiling, on the reasoning that no surface drew an
// avatar bigger than 34px so the detail was waste. Both halves of that aged
// badly: the champion GRID later began drawing portraits at 72px
// (`CONTROLS.champGrid.avatar`), upscaling a 49px-wide source, and the format
// — not the resolution — was what actually cost the disk. Measured
// on the whole champion set: 49x64 PNG = 7.7 MB, the game's own 140x182 at
// `-q 10` = 2.1 MB. Full quality is 3.6x SMALLER than the downscale it
// replaced, so there is no trade left to make — we ship the sprite the game
// draws, and no call site can ever out-grow it.
//
// The settings are SFC's (its asset pack's `npm run convert`), which is where
// the 225 backfilled champion portraits already come from: `-q 10`.
// Matching its quality is the point — a set assembled from two sources must not
// be visibly two sources.

import { execFileSync } from "node:child_process";
import { existsSync, unlinkSync } from "node:fs";
import { join } from "node:path";

/** Champion/icon quality — SFC's own champ setting. Lossy, and at native
 *  resolution indistinguishable: a 140x182 portrait lands at ~1.8 KB, within
 *  5% of the SFC file for the same champion. */
export const WEBP_QUALITY = 10;

/** The compression search, 0 to 6. 6 needs up to 1.6 s for ONE big picture with
 *  transparency (a relic), 4 a hundredth of it, for files as good and about as
 *  small — and a first run makes thousands. */
export const WEBP_METHOD = 4;

/** Where cwebp lives. PATH first so a normal install just works; then the
 *  per-user `Tools\webp\bin` location SFC's own converter uses, resolved from
 *  the HOME of whoever is running — never a literal home directory, since this
 *  repo has several clones and more than one machine runs these syncs.
 *  `WEBP_CWEBP` overrides both. */
function findCwebp() {
  if (process.env.WEBP_CWEBP) return process.env.WEBP_CWEBP;
  const home = process.env.USERPROFILE || process.env.HOME;
  const candidates = ["cwebp", ...(home ? [join(home, "Tools", "webp", "bin", "cwebp.exe")] : [])];
  for (const c of candidates) {
    try {
      execFileSync(c, ["-version"], { stdio: "ignore" });
      return c;
    } catch {
      // not this one
    }
  }
  return null;
}

let cached;
/** The resolved encoder, or null when none is installed. Resolved once. */
export function cwebp() {
  if (cached === undefined) cached = findCwebp();
  return cached;
}

/** Human-readable install hint, for a script that cannot proceed without it. */
export const CWEBP_HINT =
  "cwebp not found — install libwebp (https://developers.google.com/speed/webp/download)\n" +
  "  and put it on PATH, or point WEBP_CWEBP at the executable.";

/**
 * Encodes `pngPath` to `webpPath` at the shared settings.
 *
 * `deleteSource` removes the PNG afterwards, which every icon sync WANTS: the
 * PNG is only ever a scratch file — the bridge speaks PNG, the app ships WebP
 * — and the app's asset globs are `*.webp` only, so a leftover PNG is not
 * coverage, just an unshipped stray that the next run mistakes for a failed
 * transcode. Deleted only once the WebP is actually on disk.
 */
export function pngToWebp(pngPath, webpPath, { deleteSource = false } = {}) {
  const bin = cwebp();
  if (!bin) throw new Error(CWEBP_HINT);
  execFileSync(bin, [
    "-q",
    String(WEBP_QUALITY),
    "-m",
    String(WEBP_METHOD),
    "-quiet",
    pngPath,
    "-o",
    webpPath,
  ]);
  if (deleteSource && existsSync(webpPath)) unlinkSync(pngPath);
  return webpPath;
}

// THE CONFIG HAS SEVERAL WRITERS: a page with a draft, the nav rail, the chat
// window, an agent, an add-on. Each saves the whole document, so each save is
// a three-way merge, section by section: what the writer did not touch stays
// as the others left it.
import type { AppConfig } from "./api";

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

function merge<T extends object>(mine: T, was: T, now: T): T {
  const out = { ...now, ...mine };
  for (const k of new Set([...Object.keys(mine), ...Object.keys(now)]) as Set<keyof T>)
    if (same(mine[k], was[k])) {
      if (k in now) out[k] = now[k];
      else delete out[k];
    }
  return out;
}

/** `mine`, begun on `was`, over the document as it stands `now`. The add-ons'
 *  settings (`ext`) merge one by one. */
export function mergeConfig(mine: AppConfig, was: AppConfig, now: AppConfig): AppConfig {
  const out = merge(mine, was, now);
  return mine.ext || now.ext
    ? { ...out, ext: merge(mine.ext ?? {}, was.ext ?? {}, now.ext ?? {}) }
    : out;
}

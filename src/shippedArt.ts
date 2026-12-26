// The game's pictures the app has at hand, from two places: a local pack's,
// shipped with the build (`scripts/lib/local-pack.mjs`), and the ones in the
// game installed on this PC, which the backend cuts out when one is first
// shown (`src-tauri/src/pictures.rs`). Neither needs the game to run. Where
// both lack one, a surface asks the running game, then draws a symbol.
import { convertFileSrc } from "@tauri-apps/api/core";
import { art } from "virtual:local-pack";
import { api } from "./api";
import { GAME_ART_SCHEME } from "./appConsts";

export type ArtKind =
  | "blessings"
  | "blessings-small"
  | "champs"
  | "effects"
  | "elements"
  | "gear"
  | "gemstones"
  | "items"
  | "markers"
  | "masteries"
  | "relics"
  | "resources"
  | "sets"
  | "shards"
  | "skills";

const maps = new Map<string, Map<string, string>>();
/** One map per kind for the whole run: `loadGameArt` fills the same one. */
function mapOf(kind: string): Map<string, string> {
  let map = maps.get(kind);
  if (!map) maps.set(kind, (map = new Map(Object.entries(art[kind] ?? {}))));
  return map;
}

/** A kind's pictures: name → URL. */
export const shippedArt = (kind: ArtKind): ReadonlyMap<string, string> => mapOf(kind);

/** Adds the pictures of the installed game that the build does not ship: once
 *  before the first render, and again when the game's folder changed. */
export async function loadGameArt(): Promise<void> {
  try {
    const { kinds } = await api.gamePictures();
    for (const [kind, names] of Object.entries(kinds)) {
      const map = mapOf(kind);
      for (const [name, folder] of Object.entries(names))
        if (!art[kind]?.[name]) map.set(name, gameArtUrl(folder, kind, name));
    }
  } catch (e) {
    // Every picture then comes from the running game.
    console.warn("no pictures from the installed game:", e);
  }
}

/** The scheme's own form of an address, whatever the platform makes of it. */
const gameArtUrl = (folder: string, kind: string, name: string): string =>
  convertFileSrc("", GAME_ART_SCHEME) + `${folder}/${kind}/${encodeURIComponent(name)}.png`;

/** The same for a kind whose names are the game's ids. */
export function shippedArtById(kind: ArtKind): {
  get: (id: number) => string | undefined;
  has: (id: number) => boolean;
} {
  const map = mapOf(kind);
  return { get: (id) => map.get(String(id)), has: (id) => map.has(String(id)) };
}

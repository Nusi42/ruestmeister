// A champion somewhere else, in a move of a fight: both picked at random.

import { api } from "../api";
import gameSurface from "../gameSurface";
import { movesOf } from "../../plaCast/viewer/idles.ts";
import { readPack, type Pack } from "../../plaCast/viewer/pack.ts";

export type Mix = {
  /** The scene's name and its pack; null when none of those tried is here. */
  scene: { name: string; pack: Pack } | null;
  /** The move, by its place in the model's `motions`; null for who has none. */
  move: number | null;
};

const SCENES = [...new Set(Object.values(gameSurface.showcase.sceneByFaction))];
/** A scene may lack on this PC: how many are tried for one press. */
const TRIES = 4;

/** One of `list` other than `not`, where there is another. */
export function anyBut<T>(list: readonly T[], not: T | undefined, random = Math.random): T | null {
  const free = list.length > 1 ? list.filter((x) => x !== not) : list;
  return free[Math.floor(random() * free.length)] ?? null;
}

/** Another mix than `last` for this champion. */
export async function newMix(typeId: number, model: Pack, last: Mix | null): Promise<Mix> {
  const move = anyBut(movesOf(model.motions), last?.move ?? undefined);
  let left = SCENES.filter((s) => s !== last?.scene?.name);
  for (let i = 0; i < TRIES; i++) {
    const name = anyBut(left, undefined);
    if (name == null) break;
    const pack = await api
      .championScene(typeId, name)
      .then(readPack)
      .catch(() => null);
    if (pack) return { scene: { name, pack }, move };
    left = left.filter((s) => s !== name);
  }
  return { scene: null, move };
}

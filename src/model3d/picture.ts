// A champion's 3D model as one still picture, with nothing on screen: what an
// agent gets for the dialog a person turns and zooms.

import { api, bytesToBase64 } from "../api";
import { movesOf } from "../../plaCast/viewer/idles.ts";
import { anyBut, newMix } from "./mix";
import { readPack } from "../../plaCast/viewer/pack.ts";
import { Stage } from "../../plaCast/viewer/stage.ts";

/** Dots across and down. */
const [WIDE, HIGH] = [720, 960];

/** One form (0 or 1) of a champion type from the front, as a base64 PNG. A
 *  scene this PC has not got only leaves the background out. `random`: in the
 *  middle of a random move of a fight, and with a background a random one. */
export async function modelPicture(
  typeId: number,
  form: number,
  background: boolean,
  random = false,
): Promise<string> {
  const [model, scene] = await Promise.all([
    api.championModel(typeId, form),
    background && !random ? api.championScene(typeId).catch(() => null) : null,
  ]);
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [WIDE, HIGH];
  const stage = new Stage(canvas);
  try {
    const pack = readPack(model);
    const mix = random && background ? await newMix(typeId, pack, null) : null;
    const move = mix ? mix.move : random ? anyBut(movesOf(pack.motions), undefined) : null;
    stage.setScene(mix ? (mix.scene?.pack ?? null) : scene && readPack(scene));
    stage.setModel(pack);
    if (move != null) {
      stage.play(move);
      stage.run(pack.motions[move]!.seconds / 2);
    }
    return bytesToBase64(await stage.picture());
  } finally {
    stage.dispose();
    // A page has few graphics contexts; the oldest is dropped for a new one.
    canvas.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext();
  }
}

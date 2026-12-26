// THE CAMERA: one button for every "copy a picture
// of this" in the app — the Battle page's cards, the pace graph's window,
// the Teams page's Gear tab, the battle plan's two cards, the Optimizer.
// A click copies the picture(s) to the clipboard; Shift-click saves them to
// the folder the app already saves exports to (Downloads\Rüstmeister,
// `save_export`) and says where. Several pictures from one click are copied
// one after the other, so a clipboard history keeps each — the last one
// copied is the one a plain paste gives.

import { useState, type MouseEvent } from "react";
import { flushSync } from "react-dom";
import Button from "@mui/material/Button";
import CheckRounded from "@mui/icons-material/CheckRounded";
import ErrorOutlineRounded from "@mui/icons-material/ErrorOutlineRounded";
import PhotoCameraRounded from "@mui/icons-material/PhotoCameraRounded";
import { writeImage } from "@tauri-apps/plugin-clipboard-manager";
import { api, bytesToBase64, exportFileSlug } from "./api";
import { APP_NAME, IconLabel, useDidIt, whenStamp } from "./components";
import { useT, type TranslateFn } from "./i18n";
import { uiMsgFromError } from "./appMessages";
import { nextFrame, sleep } from "./uiSession";
import { pngBytes, rasterizeNode } from "./videoStage";
import { SHOT_PAD } from "./cardShot";
import { COLOR_BLIND_ATTR } from "./theme";

/** Long enough apart that a clipboard history keeps both pictures. */
const BETWEEN_COPIES_MS = 700;

/** Frames in a row with nothing changing before a picture is taken, and
 *  the most frames waited for them. */
const QUIET_FRAMES = 3;
const SETTLE_FRAMES = 60;

/** Waits until `node` stops changing: no mutation and no change of size for
 *  `QUIET_FRAMES` frames. A layout measured in script (a face strip, a lane
 *  board) answers a new width a frame or two after it, through its
 *  ResizeObserver and a render. */
async function settled(node: HTMLElement): Promise<void> {
  let changed = true;
  const watch = new MutationObserver(() => {
    changed = true;
  });
  watch.observe(node, { subtree: true, childList: true, attributes: true, characterData: true });
  try {
    let quiet = 0;
    let size = "";
    for (let i = 0; i < SETTLE_FRAMES && quiet < QUIET_FRAMES; i++) {
      await nextFrame();
      const box = node.getBoundingClientRect();
      const now = `${box.width}x${box.height}x${node.scrollWidth}`;
      quiet = changed || now !== size ? 0 : quiet + 1;
      changed = false;
      size = now;
    }
  } finally {
    watch.disconnect();
  }
}

/** Lays the LIVE `node` out at `width`, off screen, while a picture is taken
 *  of it: its own script-measured layouts answer that width, which a clone
 *  never would. A box of its old size holds its place, so nothing around it
 *  moves. Answers the way back. */
function standAside(node: HTMLElement, width: number): () => void {
  const box = node.getBoundingClientRect();
  const hold = document.createElement("div");
  hold.style.cssText = `width:${box.width}px;height:${box.height}px;flex:none;`;
  node.before(hold);
  // CSS properties as the DOM spells them, set over whatever the node had.
  const set: [string, string][] = [
    ["position", "fixed"],
    ["left", "-30000px"],
    ["top", "0"],
    ["width", `${width}px`],
    ["min-width", "0"],
    ["max-width", "none"],
    ["box-sizing", "border-box"],
  ];
  const was = set.map(
    ([k]) => [k, node.style.getPropertyValue(k), node.style.getPropertyPriority(k)] as const,
  );
  for (const [k, v] of set) node.style.setProperty(k, v, "important");
  return () => {
    for (const [k, v, prio] of was)
      if (v) node.style.setProperty(k, v, prio);
      else node.style.removeProperty(k);
    hold.remove();
  };
}

/** A picture of `node` as PNG bytes, THE one way every camera that shoots a
 *  node takes it. The node is laid out at `width` (a `CONTROLS.shotW` token:
 *  the width it has in a 1920 px window) whatever the window is, so one
 *  subject always makes one picture; content wider still (a table) keeps
 *  its own width. The whole of it is pictured, not only what is scrolled
 *  into view: it is cloned onto a host off screen at its full size, less
 *  any part marked `data-shot-skip` (`data-shot-fit` boxes shrink to what is
 *  left). `caption` (a team, a tab, a date) rides on a strip above, so a
 *  picture still says what it is once pasted elsewhere. */
export async function nodeShotBytes(
  node: HTMLElement,
  width: number,
  caption?: string,
): Promise<Uint8Array> {
  const back = standAside(node, width);
  let copy: HTMLElement;
  let wide: number;
  try {
    await settled(node);
    wide = Math.max(width, node.scrollWidth);
    copy = node.cloneNode(true) as HTMLElement;
  } finally {
    back();
  }
  // Two boxes: the HOST sits off screen, the FRAME inside it is what is
  // pictured. Rasterizing the host itself serialized its off-screen
  // position into the picture, which then drew nothing but empty space.
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:-30000px;top:0;";
  // The frame is a stage like the card picture's (`cardShot`): `vstage` and
  // the dark scheme are what the copied CSS hangs the theme's colours on —
  // without them every border fell back to the text colour, bright white.
  // `flow-root` keeps a child's margin inside the frame, so the measured
  // height is the height drawn.
  const frame = document.createElement("div");
  frame.className = "vstage";
  // The picture wears the theme the page wears (the copied CSS keys its
  // colours on these two attributes), so a light page is not pictured as
  // light text on its own background.
  for (const attr of ["data-mui-color-scheme", COLOR_BLIND_ATTR]) {
    const value = document.documentElement.getAttribute(attr);
    if (value) frame.setAttribute(attr, value);
  }
  const look = getComputedStyle(document.body);
  frame.style.cssText = `display:flow-root;box-sizing:content-box;width:${wide}px;padding:${SHOT_PAD}px;background:${look.backgroundColor};color:${look.color};`;
  host.appendChild(frame);
  if (caption) {
    const strip = document.createElement("div");
    strip.textContent = caption;
    strip.style.cssText = `margin-bottom:${SHOT_PAD / 2}px;opacity:0.7;`;
    frame.appendChild(strip);
  }
  // A part marked `data-shot-skip` (a card's buttons) stays out of the picture.
  copy.querySelectorAll("[data-shot-skip]").forEach((el) => el.remove());
  // A box marked `data-shot-fit` (a card sized for the parts just removed)
  // takes the height of what it still holds.
  copy.querySelectorAll<HTMLElement>("[data-shot-fit]").forEach((el) => {
    el.style.height = "auto";
  });
  // In the frame's flow at the width it was laid out at, unclipped: a
  // scrolled list shows all of itself.
  for (const k of ["position", "left", "top", "min-width", "max-width"])
    copy.style.removeProperty(k);
  copy.style.setProperty("width", `${wide}px`, "important");
  copy.style.boxSizing = "border-box";
  copy.style.maxHeight = "none";
  copy.style.height = "auto";
  copy.style.overflow = "visible";
  frame.appendChild(copy);
  document.body.appendChild(host);
  try {
    return await pngBytes(await rasterizeNode(frame));
  } finally {
    host.remove();
  }
}

/** `nodeShotBytes` as a camera's `pictures`: none while `node()` finds
 *  nothing drawn. A windowed list passes `drawAll`, which mounts every row
 *  for the picture — committed at once, so the copy is taken off the whole
 *  list — and gives the window back after. */
export async function nodeShots(
  node: () => HTMLElement | null,
  width: number,
  caption?: string,
  drawAll?: (on: boolean) => void,
): Promise<Uint8Array[]> {
  // Synchronous on purpose: the copy below must see every row, not a frame later.
  // eslint-disable-next-line @eslint-react/dom-no-flush-sync
  if (drawAll) flushSync(() => drawAll(true));
  try {
    const el = node();
    return el ? [await nodeShotBytes(el, width, caption)] : [];
  } finally {
    drawAll?.(false);
  }
}

/** The strip above a picture: what it is, which part, and now. */
export const shotCaption = (t: TranslateFn, what: string, part: string): string =>
  t("shot.caption", { what, part, when: whenStamp(t, Date.now()) });

/** A file name made of words: what was pictured and when, no path parts
 *  (`exportFileSlug`, the rule every export names its file by). */
export function shotFileName(stem: string, n: number | null): string {
  const d = new Date();
  const pad = (v: number) => String(v).padStart(2, "0");
  const when = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  const clean = exportFileSlug(stem) || APP_NAME;
  return `${clean} ${when}${n == null ? "" : ` ${n}`}.png`;
}

type Mark = { ok: true; saved: string | null } | { ok: false; why: string };

/** The camera: `label` names what it copies; `pictures` makes the PNGs, in
 *  the order they are copied (the one to end on last); `stem` names the
 *  files a Shift-click saves. `dead` says why it cannot copy now. */
export function ShotButton(props: {
  label: string;
  pictures: () => Promise<Uint8Array[]>;
  stem: () => string;
  dead?: string;
}) {
  const t = useT();
  const { mark, show } = useDidIt<Mark>();
  const [busy, setBusy] = useState(false);
  const take = async (e: MouseEvent) => {
    const save = e.shiftKey;
    setBusy(true);
    try {
      const shots = await props.pictures();
      if (save) {
        let last = "";
        for (let i = 0; i < shots.length; i++)
          last = await api.saveExport(
            shotFileName(props.stem(), shots.length > 1 ? i + 1 : null),
            bytesToBase64(shots[i]!),
          );
        show({ ok: true, saved: last });
      } else {
        for (let i = 0; i < shots.length; i++) {
          if (i > 0) await sleep(BETWEEN_COPIES_MS);
          await writeImage(shots[i]!);
        }
        show({ ok: true, saved: null });
      }
    } catch (err) {
      show({ ok: false, why: uiMsgFromError(t, err) });
    } finally {
      setBusy(false);
    }
  };
  const name = mark
    ? mark.ok
      ? mark.saved != null
        ? t("shot.saved")
        : t("battle.shotCopied")
      : t("battle.shotFailed")
    : props.label;
  return (
    <IconLabel
      label={name}
      // The reason or the file is EVIDENCE, kept in the hover; the Shift-click
      // is said under the name while nothing has happened yet.
      detail={
        mark
          ? mark.ok
            ? (mark.saved ?? undefined)
            : mark.why
          : (props.dead ?? t("shot.shiftSaves"))
      }
    >
      <Button aria-label={name} disabled={props.dead != null || busy} onClick={(e) => void take(e)}>
        {mark ? (
          mark.ok ? (
            <CheckRounded fontSize="small" color="success" />
          ) : (
            <ErrorOutlineRounded fontSize="small" color="error" />
          )
        ) : (
          <PhotoCameraRounded fontSize="small" />
        )}
      </Button>
    </IconLabel>
  );
}

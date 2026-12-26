// Replay → video. Frames are the battle board's OWN champion cards
// (src/champCard.tsx rendered via src/videoStage.tsx — one renderer for app
// and video). Each turn plays the shared choreography (src/motion.ts): the
// stage renders N sub-frames per snapshot with interpolated HP bars, popping
// effect chips and a pulsing-then-fading highlight layer; the encoder just
// picks the sub-frame for each video frame. Encodes offline via WebCodecs
// H.264 → MP4 1080p/30 (mediabunny); realtime WebM MediaRecorder only as a
// codec fallback.

import {
  BufferTarget,
  EncodedPacket,
  EncodedVideoPacketSource,
  Mp4OutputFormat,
  Output,
} from "mediabunny";
import { api, type BattleSnapshot, type BattleUnit, type HistoryEntry } from "./api";
import { fetchIcon } from "./icons";
import type { I18nKey, TranslateFn } from "./i18n";
import { videoSamples } from "./motion";
import { activeUnit, kitSkills } from "./stats";
import { sleep } from "./uiSession";
import { providers } from "./providers";
import { boardIsPvp } from "./pvpBoard";
import { createStageRenderer, type FrameImages, STAGE_W } from "./videoStage";
import { unitTotalsKey, type CardDiff } from "./champCard";
import { unitKey } from "./moveList";

const W = 1920;
const H = 1080;
const FPS = 30;
const BITRATE = 8_000_000;
const BG = "#0f1216"; // letterbox fill, matches the app's dark background
/** Total time the icon warm-up may take before the export proceeds anyway. */
const WARM_BUDGET_MS = 20_000;

/**
 * Warm the session icon cache so the stage's <GameIcon>s resolve instantly.
 *
 * Best-effort and time-boxed: warming is an OPTIMIZATION — an icon that never
 * arrives costs that frame its art, not the whole export. Waiting on it
 * unconditionally is what turned a busy game into an export that hung with no
 * progress and no error.
 */
async function warmIcons(snapshots: BattleSnapshot[]): Promise<void> {
  const heroes = new Set<number>();
  const effects = new Set<string>();
  const skills = new Set<number>();
  for (const s of snapshots)
    for (const t of s.teams)
      for (const u of t.units) {
        heroes.add(u.type_id);
        // Warm the SAME key the board will draw with (`champCard.tsx`), or the
        // prefetch fills the cache under a name nothing asks for and every
        // effect still letter-falls-back on the first frame.
        for (const e of u.effects) {
          const key = e.icon ?? e.kind;
          if (key) effects.add(key);
        }
        for (const sk of kitSkills(u)) skills.add(sk.type_id);
      }
  const all = Promise.all([
    ...[...heroes].map((id) => fetchIcon("hero", String(id))),
    ...[...effects].map((k) => fetchIcon("effect", k)),
    ...[...skills].map((id) => fetchIcon("skill", String(id))),
  ]);
  await Promise.race([all.catch(() => undefined), sleep(WARM_BUDGET_MS)]);
}

// ------------------------------- turn diffs ---------------------------------

/** What changed for a unit between two boards — the video's turn to turn,
 *  and the Battle page's board played ahead against the live one. */
export function diffUnit(prev: BattleUnit | undefined, unit: BattleUnit): CardDiff {
  const d: CardDiff = {
    hpDelta: 0,
    usedSkillIdx: [],
    newEffects: new Set(),
    changedStats: {},
  };
  if (!prev) return d;
  d.hpDelta = unit.hp - prev.hp;
  const prevKit = kitSkills(prev);
  kitSkills(unit).forEach((s, i) => {
    const p = prevKit[i];
    if (p && s.cooldown > p.cooldown) d.usedSkillIdx.push(i);
  });
  const prevKeys = new Set(prev.effects.map((e) => e.kind ?? String(e.type_id)));
  for (const e of unit.effects) {
    const k = e.kind ?? String(e.type_id);
    if (!prevKeys.has(k)) d.newEffects.add(k);
  }
  for (const [k, v] of Object.entries(unit.stats)) {
    const b = prev.stats[k];
    if (b === undefined) continue;
    const scale = Math.max(Math.abs(b), 1);
    if (Math.abs(v - b) / scale > 0.005) d.changedStats[k] = v > b ? 1 : -1;
  }
  return d;
}

/** A cast the row names: the actor by unit, a helper an ally attack
 *  called in by champion type (all a row knows of it). */
type RowCast = { unit?: string; typeId?: number; skillTypeId: number };

/** The casts of a move row — the actor's, and its helpers'. */
function rowCasts(row: HistoryEntry | undefined): RowCast[] {
  if (!row || !row.skillTypeId) return [];
  return [
    { unit: unitKey(row.actorOwnerId, row.actorId), skillTypeId: row.skillTypeId },
    ...(row.helpers ?? []).map((h) => ({ typeId: h.typeId, skillTypeId: h.skillTypeId })),
  ];
}

/** What the row did to every unit, by `unitKey`: `prev` its start, `snap` where
 *  it led. */
export function snapshotDiffs(
  prev: BattleSnapshot,
  snap: BattleSnapshot,
  row: HistoryEntry | undefined,
): Map<string, CardDiff> {
  const casts = rowCasts(row);
  const map = new Map<string, CardDiff>();
  const units = snap.teams.flatMap((t) => t.units);
  for (const team of snap.teams) {
    const prevTeam = prev.teams.find((p) => p.index === team.index);
    for (const u of team.units)
      map.set(
        unitTotalsKey(u),
        diffUnit(
          prevTeam?.units.find((p) => p.slot === u.slot),
          u,
        ),
      );
  }
  if (casts.length > 0) {
    // EXACT casts off the move row: mark the caster's kit slot directly —
    // covers A1s and cooldown-reset casts the cooldown diff can't see.
    for (const a of casts) {
      const caster = units.find((u) =>
        a.unit != null ? unitTotalsKey(u) === a.unit : u.type_id === a.typeId,
      );
      const d = caster && map.get(unitTotalsKey(caster));
      if (!caster || !d) continue;
      const idx = kitSkills(caster).findIndex((s) => s.type_id === a.skillTypeId);
      if (idx >= 0 && !d.usedSkillIdx.includes(idx)) d.usedSkillIdx.push(idx);
    }
  } else if (row?.actorTypeId && !row.exact && !row.skipped) {
    // Log read failed for this window — fall back to inference: the previous
    // snapshot's ActiveHero acted; no cooldown jump means (approximately) A1.
    // The opening, a skipped turn and an exact row that names none had no cast.
    const actor = activeUnit(prev);
    const d = actor && map.get(unitTotalsKey(actor));
    if (d && d.usedSkillIdx.length === 0) d.usedSkillIdx.push(0);
  }
  return map;
}

// ------------------------------ frame drawing -------------------------------

/** Draws one rasterized sub-frame fitted into the 1920×1080 frame
 *  (letterboxed). All motion is baked into the sub-frame by the stage. */
function drawFrame(g: CanvasRenderingContext2D, img: HTMLImageElement, stageHeight: number) {
  g.fillStyle = BG;
  g.fillRect(0, 0, W, H);
  const scale = Math.min(W / STAGE_W, H / stageHeight);
  const dw = STAGE_W * scale;
  const dh = stageHeight * scale;
  const dx = (W - dw) / 2;
  const dy = (H - dh) / 2;
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = "high";
  g.drawImage(img, dx, dy, dw, dh);
}

/** The sub-frame for video frame k of a snapshot's window. */
function sampleFor(images: FrameImages, k: number, framesPerSnap: number): HTMLImageElement {
  const t = k / framesPerSnap;
  const idx = Math.min(images.frames.length - 1, Math.floor(t * images.frames.length));
  return images.frames[idx];
}

// --------------------------------- encoding ---------------------------------

/** What the encoder reported, as an Error to throw. */
const asError = (reason: unknown): Error =>
  reason instanceof Error ? reason : new Error(String(reason));

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      // `readAsDataURL` always answers a string; the type also allows an ArrayBuffer.
      const uri = typeof reader.result === "string" ? reader.result : "";
      resolve(uri.slice(uri.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error ?? new Error("the picture could not be read"));
    reader.readAsDataURL(blob);
  });
}

async function pickAvcConfig(): Promise<VideoEncoderConfig | null> {
  if (typeof VideoEncoder === "undefined") return null;
  for (const codec of ["avc1.640028", "avc1.42002a"]) {
    const config: VideoEncoderConfig = {
      codec,
      width: W,
      height: H,
      bitrate: BITRATE,
      framerate: FPS,
    };
    try {
      const support = await VideoEncoder.isConfigSupported(config);
      if (support.supported) return config;
    } catch {
      /* try next */
    }
  }
  return null;
}

type FrameProvider = (index: number) => Promise<FrameImages>;

async function encodeMp4(
  t: TranslateFn,
  canvas: HTMLCanvasElement,
  g: CanvasRenderingContext2D,
  config: VideoEncoderConfig,
  count: number,
  provider: FrameProvider,
  framesPerSnap: number,
  onFrame: (done: number) => void,
): Promise<Blob> {
  const target = new BufferTarget();
  const output = new Output({
    target,
    format: new Mp4OutputFormat({ fastStart: "in-memory" }),
  });
  const source = new EncodedVideoPacketSource("avc");
  output.addVideoTrack(source, { frameRate: FPS });
  await output.start();

  let encodeError: unknown = null;
  // add() is async and applies writer backpressure; the encoder's output
  // callback is sync, so chain the adds and let the encode loop await the tail.
  let muxed: Promise<void> = Promise.resolve();
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      muxed = muxed.then(() => source.add(EncodedPacket.fromEncodedChunk(chunk), meta));
      muxed.catch((e) => {
        encodeError ??= e;
      });
    },
    error: (e) => {
      encodeError = e;
    },
  });
  encoder.configure(config);

  const frameUs = 1_000_000 / FPS;
  let frameIndex = 0;
  for (let i = 0; i < count; i++) {
    const images = await provider(i);
    // The final step (the decided fight) holds twice as long: the choreography
    // plays once, then the settled frame stays — sampleFor clamps past t=1.
    const stepFrames = i === count - 1 ? framesPerSnap * 2 : framesPerSnap;
    for (let k = 0; k < stepFrames; k++) {
      drawFrame(g, sampleFor(images, k, framesPerSnap), images.height);
      const frame = new VideoFrame(canvas, {
        timestamp: Math.round(frameIndex * frameUs),
        duration: Math.round(frameUs),
      });
      encoder.encode(frame, { keyFrame: frameIndex % (FPS * 2) === 0 });
      frame.close();
      frameIndex++;
      if (encoder.encodeQueueSize > 8) {
        await muxed;
        await sleep(0);
      }
      if (encodeError) throw asError(encodeError);
    }
    onFrame(i + 1);
  }
  await encoder.flush();
  await muxed;
  if (encodeError) throw asError(encodeError);
  await output.finalize();
  if (!target.buffer) throw new Error(t("video.muxProducedNothing"));
  return new Blob([target.buffer], { type: "video/mp4" });
}

async function encodeWebm(
  canvas: HTMLCanvasElement,
  g: CanvasRenderingContext2D,
  count: number,
  provider: FrameProvider,
  snapFps: number,
  onFrame: (done: number) => void,
): Promise<{ blob: Blob; ext: string }> {
  const mime =
    ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"].find((m) =>
      MediaRecorder.isTypeSupported(m),
    ) ?? "";
  const stream = canvas.captureStream(Math.max(snapFps, 1));
  const recorder = new MediaRecorder(stream, {
    ...(mime ? { mimeType: mime } : {}),
    videoBitsPerSecond: BITRATE,
  });
  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data.size > 0) chunks.push(e.data);
  };
  const done = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve();
  });

  // One frame per snapshot — show the choreography's highlight-strong phase.
  const midSample = (images: FrameImages) =>
    images.frames[Math.min(images.frames.length - 1, Math.floor(images.frames.length * 0.35))];
  {
    const first = await provider(0);
    drawFrame(g, midSample(first), first.height);
  }
  recorder.start();
  const intervalMs = 1000 / snapFps;
  await new Promise<void>((resolve) => {
    let i = 0;
    const step = async () => {
      const images = await provider(i);
      drawFrame(g, midSample(images), images.height);
      onFrame(i + 1);
      i += 1;
      if (i >= count) {
        setTimeout(resolve, 400);
      } else {
        setTimeout(() => void step(), intervalMs);
      }
    };
    void step();
  });
  recorder.stop();
  await done;
  stream.getTracks().forEach((t) => t.stop());
  return { blob: new Blob(chunks, { type: mime || "video/webm" }), ext: "webm" };
}

/**
 * The stages an export goes through, as STABLE kinds. The dialog names them;
 * this module never spells the words, so a phase can neither be compared
 * against display text nor go untranslated.
 */
export type ExportPhase = "readingTurns" | "loadingArt" | "renderingFrames" | "saving";

/** Each phase's catalog key — the dialog's one lookup table. */
export const EXPORT_PHASE_KEY: Record<ExportPhase, I18nKey> = {
  readingTurns: "video.phase.readingTurns",
  loadingArt: "video.phase.loadingArt",
  renderingFrames: "video.phase.renderingFrames",
  saving: "video.phase.saving",
};

/**
 * Renders a recorded fight to MP4 (H.264, 1080p/30fps; WebM only as a codec
 * fallback) and saves it — one window per MOVE ROW, from the board its turn
 * starts on into the next one's (`recorderBoard`), so an extra turn and an
 * ally attack's own casts each get their frames, then the END. `turnsPerSec` paces playback in moves per second —
 * 0.5 / 0.75 / 1 for study, 2 for a quick skim.
 */
export async function exportFightVideo(opts: {
  /** The translator: every message this can fail with is one a user reads. */
  t: TranslateFn;
  fight: number;
  /** When the battle began: an opponent's numbers show a day later. */
  startedMs: number | null;
  label: string;
  turnsPerSec: number;
  onProgress?: (done: number, total: number) => void;
  /** What the export is doing right now — the dialog shows it, so a slow
   *  phase reads as work rather than as a hang. A stable KIND, never the
   *  words: the dialog looks the name up in the catalog (`EXPORT_PHASE_KEY`),
   *  so nothing here can be broken by a translation or compared against text. */
  onPhase?: (phase: ExportPhase) => void;
}): Promise<string> {
  const { t, fight, label, turnsPerSec, onProgress, onPhase } = opts;
  onPhase?.("readingTurns");
  // The rows are the frames, and the history strip's own entries.
  const history = await api.recorderHistory(fight);
  const turnCount = history.length;
  if (turnCount === 0) throw new Error(t("video.nothingRecorded"));
  const total = (turnCount + 1) * 2; // phase 1: fetch, phase 2: encode

  // The board every row starts on, then the end's (one past the last row).
  const boards: { at: number; snap: BattleSnapshot }[] = [];
  const ats = history.map((e) => e.index);
  ats.push(ats[turnCount - 1] + 1);
  for (const [i, at] of ats.entries()) {
    const read = await api.recorderBoard(fight, at);
    const snap =
      read && providers.fightView.board(read, { pvp: boardIsPvp(read), startedMs: opts.startedMs });
    if (snap) boards.push({ at, snap });
    onProgress?.(i + 1, total);
  }
  if (!boards.length) throw new Error(t("video.noSnapshots"));
  onPhase?.("loadingArt");
  await warmIcons(boards.map((b) => b.snap));
  onPhase?.("renderingFrames");

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext("2d");
  if (!g) throw new Error(t("video.noCanvas"));

  const framesPerSnap = Math.max(1, Math.round(FPS / turnsPerSec));
  const onFrame = (i: number) => onProgress?.(turnCount + 1 + i, total);

  const renderer = createStageRenderer();
  const windowMs = 1000 / turnsPerSec;
  const provider: FrameProvider = (i) => {
    const { at, snap: start } = boards[i];
    const next = boards[i + 1];
    // A round's last move leads to new enemies, not to what it did to the old
    // ones: its cast plays on the board it started on.
    const lands = next != null && next.snap.current_round === start.current_round;
    const snap = lands ? next.snap : start;
    const row = history.find((e) => e.index === at);
    return renderer.render({
      // Still this turn, its own unit up, while the move lands.
      snap: {
        ...snap,
        current_turn: start.current_turn,
        active_hero_id: start.active_hero_id,
        active_hero_owner_id: start.active_hero_owner_id,
      },
      prev: next && start,
      diffs: next ? snapshotDiffs(start, snap, row) : new Map(),
      label,
      index: at,
      total: boards.length,
      samples: videoSamples(framesPerSnap),
      windowMs,
      history,
      upTo: lands ? next.at : at,
      end: next == null,
    });
  };

  try {
    const avc = await pickAvcConfig();
    let blob: Blob;
    let ext: string;
    if (avc) {
      blob = await encodeMp4(t, canvas, g, avc, boards.length, provider, framesPerSnap, onFrame);
      ext = "mp4";
    } else {
      ({ blob, ext } = await encodeWebm(canvas, g, boards.length, provider, turnsPerSec, onFrame));
    }
    onPhase?.("saving");
    const b64 = await blobToBase64(blob);
    const safeLabel = label.replace(/[^\w.-]+/g, "_").slice(0, 40);
    return await api.saveExport(`replay-${safeLabel}-${turnsPerSec}sps.${ext}`, b64);
  } finally {
    renderer.dispose();
  }
}

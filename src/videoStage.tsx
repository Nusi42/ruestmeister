// The video's frame renderer — the SAME ChampRow the battle board uses,
// rendered into a hidden DOM stage and rasterized via SVG foreignObject, so
// the video can never drift from the app's cards (one renderer, one look).
//
// Per snapshot the stage renders N sub-frames sampled through the shared turn
// choreography (src/motion.ts): HP bars slide old→new, new effect chips pop
// in, and the highlight layer (cast flash, effect glow, delta chips) holds,
// pulses and fades — the exact curves the live board's CSS transitions use.

import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { ThemeProvider } from "@mui/material/styles";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import theme, { CONTROLS, FONTS } from "./theme";
import { I18nProvider, useT } from "./i18n";
import type { BattleSnapshot, BattleTeam, BattleUnit, HistoryEntry } from "./api";
import { ChampRow, unitTotalsKey, type CardDiff } from "./champCard";
import { APP_NAME } from "./components";
import { gearOfUnit, leaderTest } from "./battleBuild";
import { moveTotals, rowsUpTo } from "./moveList";
import { FightHistory } from "./fightHistory";
import { clamp01, highlightEnvelope, trackT, TRACKS, TURN_MS, type CardMotion } from "./motion";
import { baseMaxHp, destroyedHp, isActiveHero, shieldTotal, teamsOursFirst } from "./stats";
import type { StateContext } from "./states";
import { nextFrame } from "./uiSession";

export const STAGE_W = 1280;

const lerp = (a: number, b: number, p: number) => a + (b - a) * p;

/** One unit's interpolated visuals at window progress t (0..1). The
 *  choreography compresses to the window when it's shorter than TURN_MS and
 *  holds settled for the remainder when it's longer. */
function unitMotion(
  unit: BattleUnit,
  prevTeam: BattleTeam | undefined,
  tWindow: number,
  windowMs: number,
): CardMotion {
  const chorDur = Math.min(TURN_MS, Math.max(1, windowMs));
  const effMs = tWindow * windowMs * (TURN_MS / chorDur);
  const motion: CardMotion = {
    highlight: highlightEnvelope(tWindow),
    chipT: trackT(TRACKS.chip, effMs),
  };
  const prev = prevTeam?.units.find((p) => p.slot === unit.slot);
  if (prev) {
    const hpT = trackT(TRACKS.hp, effMs);
    // Fractions are over each snapshot's OWN live Health stat, so a mid-fight
    // Increase-Max-HP or Destroy-Max-HP still lerps between two well-formed
    // bar states instead of inventing a phantom heal.
    const maxHp = baseMaxHp(unit);
    const prevMaxHp = baseMaxHp(prev);
    motion.hpFrac = lerp(clamp01(prev.hp / prevMaxHp), clamp01(unit.hp / maxHp), hpT);
    motion.shieldFrac = lerp(
      clamp01(shieldTotal(prev) / prevMaxHp),
      clamp01(shieldTotal(unit) / maxHp),
      hpT,
    );
    motion.destroyedFrac = lerp(
      clamp01(destroyedHp(prev) / prevMaxHp),
      clamp01(destroyedHp(unit) / maxHp),
      hpT,
    );
  }
  return motion;
}

function VideoFrame({
  snap,
  prev,
  diffs,
  label,
  index,
  total,
  tWindow,
  windowMs,
  history,
  upTo,
  end,
}: {
  snap: BattleSnapshot;
  prev: BattleSnapshot | null;
  diffs: Map<string, CardDiff>;
  label: string;
  index: number;
  total: number;
  /** Progress through this snapshot's window, 0..1. */
  tWindow: number;
  windowMs: number;
  /** The fight's history rows; the footer shows a window ending at `index`. */
  history: HistoryEntry[];
  /** The row whose start `snap` is: what the totals count up to. */
  upTo: number;
  /** The last window: the board the battle ended on. */
  end: boolean;
}) {
  const t = useT();
  const ctx: StateContext = { snapshot: snap, plan: null, t };
  // The fight's running totals on this board, as the page counts them.
  const totals = moveTotals(rowsUpTo(history, upTo));
  const teams = teamsOursFirst(snap.teams);
  // No arena log here: a Live Arena video marks no leader rather than a
  // guess (`leaderTest`).
  const leads = leaderTest(snap.setup?.stage_id ?? null, null);
  return (
    <Box
      className="vstage"
      data-mui-color-scheme="dark"
      sx={{
        width: STAGE_W,
        bgcolor: "background.default",
        color: "text.primary",
        p: 3,
        boxSizing: "border-box",
        // The rasterizer must mirror the board card EXACTLY, so it takes the
        // app face from the theme like everything else — it used to name
        // 'Segoe UI' here and rendered the video in a different typeface
        // than the card it copies (the skin owns the
        // font, no call site overrides it).
        fontFamily: FONTS.ui,
      }}
    >
      <Stack direction="row" sx={{ alignItems: "baseline", mb: 1.5 }}>
        <Box sx={{ flex: 1 }}>
          <Typography variant="h6" sx={{ lineHeight: 1.2 }}>
            {label}
          </Typography>
          <Typography variant="hint">
            {end
              ? t("video.roundEnd", {
                  round: snap.current_round,
                  index: index + 1,
                  total,
                })
              : t("video.roundTurn", {
                  round: snap.current_round,
                  turn: snap.current_turn,
                  index: index + 1,
                  total,
                })}
          </Typography>
        </Box>
        <Typography variant="hint">{APP_NAME}</Typography>
      </Stack>
      <Stack direction="row" spacing={3} sx={{ alignItems: "flex-start" }}>
        {teams.map((team) => {
          const prevTeam = prev?.teams.find((p) => p.index === team.index);
          return (
            <Box key={team.index} sx={{ flex: 1, minWidth: 0 }}>
              <Typography
                variant="tint"
                sx={{
                  color: team.is_player ? "primary.main" : "error.main",
                  fontWeight: 600,
                  display: "block",
                  mb: 0.5,
                }}
              >
                {team.is_player ? t("video.yourTeam") : t("video.opponent")}
              </Typography>
              {team.units.map((u) => {
                const acting = isActiveHero(snap, u);
                return (
                  <ChampRow
                    key={u.slot}
                    unit={u}
                    selected={acting}
                    pinned={false}
                    next={acting}
                    ctx={ctx}
                    totals={history.length ? (totals.get(unitTotalsKey(u)) ?? null) : null}
                    showIncoming={false}
                    diff={diffs.get(unitTotalsKey(u)) ?? undefined}
                    motion={unitMotion(u, prevTeam, tWindow, windowMs)}
                    gear={gearOfUnit(snap.setup?.builds, u, team.is_player)}
                    leads={leads(u, team.is_player)}
                  />
                );
              })}
            </Box>
          );
        })}
      </Stack>
      {history.length > 0 && (
        // A FIXED window of recent turns, never the whole fight: the stage's
        // height is measured and the encoder scales to fit, so a strip that
        // grew with the fight would silently shrink the cards it sits under.
        <Box sx={{ mt: 1.5 }}>
          <FightHistory
            entries={history}
            current={index}
            window={CONTROLS.battle.videoHistoryWindow}
            scroll={false}
          />
        </Box>
      )}
    </Box>
  );
}

/** App CSS for the detached stage: all rules, with the root-scoped selectors
 *  retargeted at `.vstage` (a foreignObject subtree has no matching `:root`).
 *
 *  `@property` is DROPPED (via a hung export). The
 *  document registers one for the run queue's travelling edge, and copying it
 *  in here stopped the stage rasterizing at all: the export sat in its art
 *  phase until the icon budget expired, on every frame, for a rule that
 *  nothing on the stage even uses. A registration is document-level chrome —
 *  it declares a property's type for the page, it does not style anything —
 *  so the stage has no use for one, and dropping it costs the frames nothing.
 *
 *  Matched on the rule TEXT, not on `instanceof CSSPropertyRule`: the class is
 *  not defined in every engine that can run this (an `instanceof` against a
 *  missing global throws), and `constructor.name` is exactly the kind of
 *  thing a minifier is free to rewrite. The text is what actually reaches the
 *  stage, so it is what is tested. */
function collectCss(): string {
  const out: string[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      for (const rule of Array.from(sheet.cssRules)) {
        const text = rule.cssText;
        if (text.startsWith("@property")) continue;
        out.push(text);
      }
    } catch {
      /* cross-origin sheet — none in this app */
    }
  }
  return out
    .join("\n")
    .replace(/:root/g, ".vstage")
    .replace(/(^|[,}\s])html(?![\w-])/g, "$1.vstage")
    .replace(/(^|[,}\s])body(?![\w-])/g, "$1.vstage");
}

/** N choreography sub-frames of one snapshot window, first→settled. */
export type FrameImages = { frames: HTMLImageElement[]; height: number };

export type StageRenderer = {
  /** Any element, rendered on the stage at `width` and rasterized — the
   *  Battle screen's card picture. The stage is DETACHED, so what it draws
   *  is never cropped to the app's window, and it carries the same theme and
   *  translator the video frames do. */
  shoot: (el: React.ReactElement, width: number) => Promise<HTMLImageElement>;
  render: (args: {
    snap: BattleSnapshot;
    prev: BattleSnapshot | null;
    diffs: Map<string, CardDiff>;
    label: string;
    index: number;
    total: number;
    samples: number;
    windowMs: number;
    /** The whole fight's history rows (the footer windows them per frame). */
    history: HistoryEntry[];
    upTo: number;
    end: boolean;
  }) => Promise<FrameImages>;
  dispose: () => void;
};

/** A COPY of the subtree whose every `<img>` carries its bytes inline.
 *
 *  An SVG `foreignObject` renders with no network of its own: it can draw a
 *  `data:` URI and nothing else. Most art here ships as a FILE — the bundle
 *  sets `assetsInlineLimit: 0`, so a sprite's `src` is an asset URL — and
 *  every one of those came out a broken-image glyph
 *  ("the screenshot is lacking all icons"). Warming the icon memo
 *  cannot fix it: `GameIcon` prefers the shipped URL over the memo, so the
 *  memo only ever holds the art the app does NOT ship.
 *
 *  So the swap happens here, on a CLONE — the live cards the user is looking
 *  at are never touched — and it covers gear, sets, elements, blessings and
 *  relics too, which no warm step ever reached. One sprite that refuses to
 *  load is left as it is: a picture missing one icon beats no picture. */
async function withInlineImages(node: HTMLElement): Promise<HTMLElement> {
  const clone = node.cloneNode(true) as HTMLElement;
  const imgs = [...clone.querySelectorAll("img")].filter(
    (img) => img.src && !img.src.startsWith("data:"),
  );
  // One fetch per distinct URL: a card draws the same star and slot sprite
  // many times over.
  const seen = new Map<string, Promise<string | null>>();
  const asDataUri = (src: string) => {
    const had = seen.get(src);
    if (had) return had;
    const job = fetch(src)
      .then((r) => (r.ok ? r.blob() : null))
      .then(
        (blob) =>
          blob &&
          new Promise<string | null>((done) => {
            const reader = new FileReader();
            // `readAsDataURL` always answers a string; the type also allows an ArrayBuffer.
            reader.onload = () => done(typeof reader.result === "string" ? reader.result : null);
            reader.onerror = () => done(null);
            reader.readAsDataURL(blob);
          }),
      )
      .catch(() => null);
    seen.set(src, job);
    return job;
  };
  await Promise.all(
    imgs.map(async (img) => {
      const uri = await asDataUri(img.src);
      if (uri) img.setAttribute("src", uri);
    }),
  );
  return clone;
}

/** One DOM subtree as an image, through an SVG `foreignObject`.
 *
 *  Exported because the Battle screen's picture button shoots a LIVE node
 *  (the board, or the staging cards) rather than the hidden stage — the same
 *  rasterizer either way, so a picture can never drift from the cards the
 *  video draws. The width comes from the node, since only the stage is
 *  `STAGE_W` wide. */
export async function rasterizeNode(node: HTMLElement): Promise<HTMLImageElement> {
  // Collect CSS AFTER rendering: the stage's own sx classes are generated at
  // its first render — an earlier snapshot misses them and the frame loses
  // its layout (the columns collapse).
  const css = collectCss();
  const box = node.getBoundingClientRect();
  const width = Math.ceil(box.width) || STAGE_W;
  const height = Math.ceil(box.height);
  const html = new XMLSerializer().serializeToString(await withInlineImages(node));
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
    `<foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml">` +
    `<style>${css}</style>${html}</div></foreignObject></svg>`;
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  return img;
}

/** A rasterized image as PNG bytes — what every picture the app copies or
 *  saves is made of (`cardShot`, `shotButton`). */
export async function pngBytes(img: HTMLImageElement): Promise<Uint8Array> {
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no 2d canvas");
  ctx.drawImage(img, 0, 0);
  const blob = await new Promise<Blob | null>((r) => {
    canvas.toBlob(r, "image/png");
  });
  if (!blob) throw new Error("the picture came out empty");
  return new Uint8Array(await blob.arrayBuffer());
}

async function rasterize(host: HTMLElement): Promise<HTMLImageElement> {
  const stage = host.firstElementChild as HTMLElement | null;
  if (!stage) throw new Error("video stage did not render");
  return await rasterizeNode(stage);
}

export function createStageRenderer(): StageRenderer {
  const host = document.createElement("div");
  host.style.cssText = `position:fixed;left:-30000px;top:0;width:${STAGE_W}px;pointer-events:none;`;
  document.body.appendChild(host);
  const root: Root = createRoot(host);

  const renderOnce = async (el: React.ReactElement) => {
    // FLUSHED, not merely scheduled: `createRoot` commits asynchronously, and
    // two animation frames are not a commit — a FRESH root had not put a
    // single node in the host by the time the rasterizer looked, so a picture
    // died on "video stage did not render". The
    // video export never saw it: its root has always committed at least once
    // before anyone reads it. One flush here covers both callers.
    //
    // The rule guards against flushing on a hot path; this is a DETACHED root
    // rendered once per picture (and once per video frame), where the commit
    // is the whole point — the alternative is polling for a child against an
    // arbitrary deadline, which is the timing guess that caused the bug.
    // eslint-disable-next-line @eslint-react/dom-no-flush-sync
    flushSync(() => root.render(el));
    // Two frames AFTER the commit, for what a commit does not do: layout, and
    // images settling (icons are memo-cached data URIs).
    await nextFrame();
    await nextFrame();
  };

  // Same mode config as the app's provider (main.tsx) — a second CSS-vars
  // provider without defaultMode tags ITS default on the document and
  // flips the whole app to light.
  //
  // The I18nProvider is here because this is its OWN React root: context does
  // not cross `createRoot`, so the cards would find no translator at all and
  // throw mid-export. A second provider agrees with the app's — both read the
  // same stored preference, falling back to the same detection.
  const themed = (el: React.ReactElement) => (
    <ThemeProvider theme={theme} defaultMode="dark" noSsr>
      <I18nProvider>{el}</I18nProvider>
    </ThemeProvider>
  );

  return {
    async shoot(el, width) {
      // The host is what pins the width, so the picture is as wide as the
      // cards need rather than as wide as the app's window happens to be.
      host.style.width = `${width}px`;
      await renderOnce(themed(el));
      try {
        return await rasterize(host);
      } finally {
        host.style.width = `${STAGE_W}px`;
      }
    },
    async render({
      snap,
      prev,
      diffs,
      label,
      index,
      total,
      samples,
      windowMs,
      history,
      upTo,
      end,
    }) {
      const frames: HTMLImageElement[] = [];
      let height = 0;
      for (let k = 0; k < samples; k++) {
        await renderOnce(
          themed(
            <VideoFrame
              snap={snap}
              prev={prev}
              diffs={diffs}
              label={label}
              index={index}
              total={total}
              tWindow={k / samples}
              windowMs={windowMs}
              history={history}
              upTo={upTo}
              end={end}
            />,
          ),
        );
        const img = await rasterize(host);
        frames.push(img);
        height = Math.max(height, img.naturalHeight);
      }
      return { frames, height };
    },
    dispose() {
      root.unmount();
      host.remove();
    },
  };
}

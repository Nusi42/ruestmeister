// THE SUMMONS PAGE'S ART: a shard on its altar with one Mercy ring per
// counted rarity, a burst when a top champion lands, and the drifting sky
// behind the page. Self-contained like `champCard.tsx`: its geometry is the
// drawing itself (an SVG viewBox and the sizes around it), so it is exempt
// from the token ratchet — every TEXT around it is the page's, in the
// theme's roles. Nothing here moves a control: each piece is a fixed box,
// and the motion lives inside it.
//
// Motion: SVG's own animations (they need no stylesheet and stop with the
// element) and CSS keyframes for the floating shard. Both are left out when
// the user asked the system for less motion (`prefersStill`).

import { useEffect, useMemo, useRef, useState } from "react";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import { lighten } from "@mui/material/styles";
import { INK_KEEP, TABULAR } from "../theme";
import { manualMark } from "../pageManual";
import { GameIcon } from "../icons";
import { prefersStill, REDUCED_MOTION } from "../motion";

/** One Mercy ring: where the count stands (0..1 of the way to certain),
 *  where Mercy starts on that scale, and whether it adds already. */
export type MercyRing = {
  rarity: string;
  color: string;
  progress: number;
  mercyMark: number | null;
  inMercy: boolean;
};

/**
 * The altar scaled to the box it is given: as large as the box's shorter
 * side allows (the shard shrinks with the room, so the
 * page needs no scrollbar). It measures, because only the laid-out box knows
 * its size; the altar itself is drawn at ALTAR_PX and scaled.
 */
export function FitAltar(props: Parameters<typeof ShardAltar>[0]) {
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [side, setSide] = useState<number | null>(null);
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSide(Math.min(el.clientWidth, el.clientHeight)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Nothing before the box is measured: drawn at its full size, even
  // hidden, it spills past the card and makes the page scroll for a frame,
  // which keeps the page's end gap on (`watchPageEnds`).
  const k = side == null ? 0 : side / ALTAR_PX;
  return (
    <Box ref={boxRef} sx={{ position: "relative", width: "100%", height: "100%" }}>
      <Box
        sx={{
          position: "absolute",
          left: "50%",
          top: "50%",
          width: ALTAR_PX,
          height: ALTAR_PX,
          transform: `translate(-50%, -50%) scale(${k})`,
        }}
      >
        <ShardAltar {...props} />
      </Box>
    </Box>
  );
}

/** The altar's box, in px. */
export const ALTAR_PX = 208;
const VIEW = 200;
const C = VIEW / 2;
const RING_W = 7;
const RING_GAP = 12;
const OUTER_R = 84;
const ICON_PX = 76;

/** The gold of an event's ring and of a sky with no kind to colour it. A
 *  literal, not the skin's `GOLD_LIT`: a canvas cannot read a CSS variable. */
const EVENT_GOLD = "#ffd76a";

/** A circle's length, for its dash pattern. */
const around = (r: number) => 2 * Math.PI * r;

/** A point on a circle at `share` of the way round, clockwise from the top. */
function at(r: number, share: number): { x: number; y: number } {
  const a = share * 2 * Math.PI - Math.PI / 2;
  return { x: C + r * Math.cos(a), y: C + r * Math.sin(a) };
}

/** Rotates its children about the centre, once per `seconds` (negative:
 *  the other way). Still when the user asked for less motion. */
function Spin(props: { seconds: number; still: boolean; children: React.ReactNode }) {
  const to = props.seconds < 0 ? -360 : 360;
  return (
    <g>
      {props.children}
      {!props.still && (
        <animateTransform
          attributeName="transform"
          type="rotate"
          from={`0 ${C} ${C}`}
          to={`${to} ${C} ${C}`}
          dur={`${Math.abs(props.seconds)}s`}
          repeatCount="indefinite"
        />
      )}
    </g>
  );
}

function Ring(props: { ring: MercyRing; r: number; id: string; still: boolean }) {
  const { ring, r, id, still } = props;
  const len = around(r);
  const fill = Math.max(0.004, ring.progress) * len;
  const head = at(r, ring.progress);
  const mark = ring.mercyMark;
  const glow = ring.inMercy ? `url(#${id}-hot)` : `url(#${id}-soft)`;
  return (
    <g>
      {/* The whole way to certain, faint. */}
      <circle
        cx={C}
        cy={C}
        r={r}
        fill="none"
        stroke={ring.color}
        strokeOpacity={0.14}
        strokeWidth={RING_W}
      />
      {/* The stretch where Mercy adds: a brighter track from its start on. */}
      {mark != null && (
        <circle
          cx={C}
          cy={C}
          r={r}
          fill="none"
          stroke={ring.color}
          strokeOpacity={0.28}
          strokeWidth={RING_W}
          strokeDasharray={`0 ${mark * len} ${(1 - mark) * len} ${len}`}
          transform={`rotate(-90 ${C} ${C})`}
        />
      )}
      {/* The count so far. */}
      <circle
        cx={C}
        cy={C}
        r={r}
        fill="none"
        stroke={ring.color}
        strokeWidth={RING_W}
        strokeLinecap="round"
        strokeDasharray={`${fill} ${len}`}
        transform={`rotate(-90 ${C} ${C})`}
        filter={glow}
        style={{ transition: "stroke-dasharray 900ms cubic-bezier(.22,.9,.3,1)" }}
      />
      {/* A light that runs along the count while Mercy adds. */}
      {ring.inMercy && !still && (
        <circle
          cx={C}
          cy={C}
          r={r}
          fill="none"
          stroke="#fff"
          strokeOpacity={0.85}
          strokeWidth={RING_W - 3}
          strokeLinecap="round"
          strokeDasharray={`${len * 0.05} ${len}`}
          transform={`rotate(-90 ${C} ${C})`}
        >
          <animate
            attributeName="stroke-dashoffset"
            from={len * 0.05}
            to={-fill}
            dur="2.6s"
            repeatCount="indefinite"
          />
        </circle>
      )}
      {/* Where the manual pins "the Mercy stretch": its middle. */}
      {mark != null && mark < 1 && (
        <circle
          cx={at(r, (mark + 1) / 2).x}
          cy={at(r, (mark + 1) / 2).y}
          r={0.5}
          fill="none"
          {...manualMark("manual.summons.ringStretch")}
        />
      )}
      {/* Where Mercy starts. */}
      {mark != null && mark > 0 && mark < 1 && (
        <line
          {...manualMark("manual.summons.ringTick")}
          x1={at(r - RING_W, mark).x}
          y1={at(r - RING_W, mark).y}
          x2={at(r + RING_W, mark).x}
          y2={at(r + RING_W, mark).y}
          stroke={ring.color}
          strokeWidth={1.5}
          strokeOpacity={0.9}
        />
      )}
      {/* The count's spark. */}
      <circle
        {...manualMark("manual.summons.ringCount")}
        cx={head.x}
        cy={head.y}
        r={ring.inMercy ? 4.2 : 3}
        fill="#fff"
        filter={`url(#${id}-hot)`}
      >
        {!still && (
          <animate
            attributeName="r"
            values={ring.inMercy ? "3.2;5.4;3.2" : "2.6;3.4;2.6"}
            dur={ring.inMercy ? "1.1s" : "2.4s"}
            repeatCount="indefinite"
          />
        )}
      </circle>
    </g>
  );
}

/** Motes that circle the altar; more of them as the top count fills. */
function Motes(props: { color: string; charge: number; still: boolean }) {
  const n = 4 + Math.round(props.charge * 10);
  const motes = useMemo(
    () =>
      Array.from({ length: 14 }, (_, i) => ({
        r: 92 + ((i * 37) % 9),
        start: (i * 0.61803) % 1,
        seconds: 9 + ((i * 7) % 11),
        size: 0.8 + ((i * 13) % 5) * 0.3,
      })),
    [],
  );
  return (
    <g>
      {motes.slice(0, n).map((m, i) => {
        const p = at(m.r, m.start);
        return (
          <Spin key={i} seconds={i % 2 ? -m.seconds : m.seconds} still={props.still}>
            <circle cx={p.x} cy={p.y} r={m.size} fill={props.color} opacity={0.75}>
              {!props.still && (
                <animate
                  attributeName="opacity"
                  values="0.2;0.95;0.2"
                  dur={`${2 + (i % 4)}s`}
                  repeatCount="indefinite"
                />
              )}
            </circle>
          </Spin>
        );
      })}
    </g>
  );
}

/** A burst of light in `color`: rays and a ring that spread and fade. */
function Burst(props: { color: string }) {
  const rays = Array.from({ length: 18 }, (_, i) => i / 18);
  return (
    <g pointerEvents="none">
      <circle cx={C} cy={C} r={20} fill="none" stroke={props.color} strokeWidth={6}>
        <animate attributeName="r" from="18" to="98" dur="1.4s" fill="freeze" />
        <animate attributeName="stroke-opacity" from="1" to="0" dur="1.4s" fill="freeze" />
        <animate attributeName="stroke-width" from="8" to="1" dur="1.4s" fill="freeze" />
      </circle>
      {rays.map((s) => {
        const a = at(30, s);
        const b = at(99, s);
        return (
          <line
            key={s}
            x1={a.x}
            y1={a.y}
            x2={b.x}
            y2={b.y}
            stroke={props.color}
            strokeWidth={2.4}
            strokeLinecap="round"
          >
            <animate attributeName="stroke-opacity" values="0;1;0" dur="1.6s" fill="freeze" />
            <animate attributeName="stroke-width" values="4;1.5;0" dur="1.6s" fill="freeze" />
          </line>
        );
      })}
    </g>
  );
}

/**
 * One shard kind on its altar. `rings` run outside in: the first is the
 * kind's top counted rarity. `event` lights the golden halo of a running 2x
 * summon event; a new `burstKey` plays one burst in `burstColor`. `art` is
 * the icon family the summon's picture ships in (a shard, or Prism Crystals'
 * item, or Cursed Remnants' resource); `prismatic` turns the glow through
 * every colour.
 */
export function ShardAltar(props: {
  kind: string;
  icon: string;
  art: "shard" | "item" | "resource";
  prismatic?: boolean;
  name: string;
  color: string;
  rings: MercyRing[];
  event: boolean;
  burstKey: number | null;
  burstColor: string;
}) {
  const id = `altar-${props.kind}`;
  const [still] = useState(prefersStill);
  // A burst plays while its key is new and is over once its timer runs out.
  const [over, setOver] = useState<number | null>(null);
  useEffect(() => {
    if (props.burstKey == null || still) return;
    const key = props.burstKey;
    const done = window.setTimeout(() => setOver(key), 1800);
    return () => window.clearTimeout(done);
  }, [props.burstKey, still]);
  const burst = !still && props.burstKey != null && props.burstKey !== over ? props.burstKey : null;
  const charge = props.rings[0]?.progress ?? 0;
  const hot = props.rings.some((r) => r.inMercy);
  return (
    <Box
      sx={{
        position: "relative",
        width: ALTAR_PX,
        height: ALTAR_PX,
        flexShrink: 0,
        "@keyframes summon-float": {
          "0%": { transform: "translate(-50%, -50%) translateY(0px) rotate(-2deg)" },
          "50%": { transform: "translate(-50%, -50%) translateY(-7px) rotate(2deg)" },
          "100%": { transform: "translate(-50%, -50%) translateY(0px) rotate(-2deg)" },
        },
        "@keyframes summon-prism": {
          "0%": { filter: "hue-rotate(0deg)" },
          "100%": { filter: "hue-rotate(360deg)" },
        },
        "@keyframes summon-breathe": {
          "0%": { opacity: 0.45, transform: "translate(-50%, -50%) scale(0.92)" },
          "50%": { opacity: 0.9, transform: "translate(-50%, -50%) scale(1.06)" },
          "100%": { opacity: 0.45, transform: "translate(-50%, -50%) scale(0.92)" },
        },
      }}
    >
      {/* The glow the shard stands in. */}
      <Box
        sx={{
          position: "absolute",
          left: "50%",
          top: "50%",
          width: ICON_PX * 1.9,
          height: ICON_PX * 1.9,
          borderRadius: "50%",
          background: `radial-gradient(circle, ${props.color}${hot ? "88" : "55"} 0%, ${props.color}22 45%, transparent 70%)`,
          animation: [
            `summon-breathe ${hot ? 2.2 : 4.5}s ease-in-out infinite`,
            props.prismatic ? "summon-prism 9s linear infinite" : null,
          ]
            .filter(Boolean)
            .join(", "),
          [REDUCED_MOTION]: { animation: "none", transform: "translate(-50%, -50%)" },
        }}
      />
      <svg
        viewBox={`0 0 ${VIEW} ${VIEW}`}
        width={ALTAR_PX}
        height={ALTAR_PX}
        style={{ position: "absolute", inset: 0, overflow: "visible" }}
      >
        <defs>
          <filter id={`${id}-soft`} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="1.6" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <filter id={`${id}-hot`} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="3.4" result="b" />
            <feMerge>
              <feMergeNode in="b" />
              <feMergeNode in="b" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>
        {/* The altar's rune circles, turning slowly both ways. */}
        <Spin seconds={70} still={still}>
          <circle
            cx={C}
            cy={C}
            r={97}
            fill="none"
            stroke={props.color}
            strokeOpacity={0.35}
            strokeWidth={1}
            strokeDasharray="2 5 9 5"
          />
        </Spin>
        <Spin seconds={-110} still={still}>
          <circle
            cx={C}
            cy={C}
            r={93}
            fill="none"
            stroke={props.color}
            strokeOpacity={0.22}
            strokeWidth={0.8}
            strokeDasharray="1 3"
          />
          {Array.from({ length: 12 }, (_, i) => {
            const p = at(93, i / 12);
            return <circle key={i} cx={p.x} cy={p.y} r={1.4} fill={props.color} opacity={0.5} />;
          })}
        </Spin>
        {props.event && (
          <Spin seconds={14} still={still}>
            <circle
              cx={C}
              cy={C}
              r={99}
              fill="none"
              stroke={EVENT_GOLD}
              strokeWidth={2.2}
              strokeDasharray="14 8"
              filter={`url(#${id}-hot)`}
            />
          </Spin>
        )}
        <Motes color={props.color} charge={charge} still={still} />
        {props.rings.map((ring, i) => (
          <Ring key={ring.rarity} ring={ring} r={OUTER_R - i * RING_GAP} id={id} still={still} />
        ))}
        {burst != null && <Burst key={burst} color={props.burstColor} />}
      </svg>
      {/* The shard itself, floating. */}
      <Box
        sx={{
          position: "absolute",
          left: "50%",
          top: "50%",
          transform: "translate(-50%, -50%)",
          filter: `drop-shadow(0 0 ${hot ? 14 : 8}px ${props.color})`,
          animation: "summon-float 5s ease-in-out infinite",
          [REDUCED_MOTION]: { animation: "none" },
          lineHeight: 0,
        }}
      >
        <GameIcon
          kind={props.art}
          id={props.icon}
          size={ICON_PX}
          fallback={props.name}
          hideMissing
        />
      </Box>
    </Box>
  );
}

type Mote = { x: number; y: number; r: number; v: number; phase: number; color: string };

/**
 * The page's sky: motes in the shard kinds' colours, rising slowly and
 * twinkling. Behind everything, takes no pointer, pauses while the window
 * is hidden, and stands still for a user who asked for less motion.
 */
export function SummonSky(props: { colors: string[] }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const colors = props.colors.join(",");
  useEffect(() => {
    const el = canvasRef.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const palette = colors.split(",").filter(Boolean);
    const still = prefersStill();
    let motes: Mote[] = [];
    let w = 0;
    let h = 0;
    const seed = () => {
      const count = Math.round((w * h) / 9000);
      motes = Array.from({ length: Math.min(160, count) }, (_, i) => ({
        x: Math.random() * w,
        y: Math.random() * h,
        r: 0.4 + Math.random() * 1.8,
        v: 3 + Math.random() * 12,
        phase: Math.random() * Math.PI * 2,
        color: palette[i % Math.max(1, palette.length)] ?? EVENT_GOLD,
      }));
    };
    const fit = () => {
      const dpr = window.devicePixelRatio || 1;
      w = el.clientWidth;
      h = el.clientHeight;
      el.width = Math.max(1, Math.round(w * dpr));
      el.height = Math.max(1, Math.round(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      seed();
    };
    const draw = (t: number) => {
      ctx.clearRect(0, 0, w, h);
      for (const m of motes) {
        const twinkle = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t / 900 + m.phase));
        ctx.globalAlpha = twinkle * 0.7;
        ctx.shadowBlur = 8 * m.r;
        ctx.shadowColor = m.color;
        ctx.fillStyle = m.color;
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (!document.hidden) {
        for (const m of motes) {
          m.y -= m.v * dt;
          m.x += Math.sin(now / 2400 + m.phase) * 4 * dt;
          if (m.y < -4) {
            m.y = h + 4;
            m.x = Math.random() * w;
          }
        }
        draw(now);
      }
      frame = requestAnimationFrame(tick);
    };
    const resize = new ResizeObserver(() => {
      fit();
      if (still) draw(0);
    });
    resize.observe(el);
    fit();
    if (still) draw(0);
    else frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
    };
  }, [colors]);
  return (
    <Box
      component="canvas"
      ref={canvasRef}
      aria-hidden
      sx={{
        position: "absolute",
        inset: 0,
        width: "100%",
        height: "100%",
        pointerEvents: "none",
        zIndex: 0,
      }}
    />
  );
}

/**
 * How many summons the app saw from one kind: a small figure in the card's
 * corner, the shard's colour with a light that sweeps across it now and then
 * ("not in big"). The app's own face — the look is the
 * colour and the light, never a font of its own. Still for a user who asked
 * for less motion.
 */
export function SeenTotal(props: { count: number; color: string; kind: string }) {
  const [still] = useState(prefersStill);
  const light = lighten(props.color, 0.75);
  // On a light theme the text takes a darker step of its colour (`INK_KEEP`).
  const base = `color-mix(in srgb, ${props.color} ${INK_KEEP}, black)`;
  return (
    <Typography
      variant="label"
      component="span"
      data-testid={`summons-seen-${props.kind}`}
      sx={{
        ...TABULAR,
        display: "inline-block",
        backgroundImage: `linear-gradient(100deg, ${base} 35%, ${light} 50%, ${base} 65%)`,
        backgroundSize: "300% 100%",
        backgroundPosition: "100% 0",
        backgroundClip: "text",
        WebkitBackgroundClip: "text",
        color: "transparent",
        filter: `drop-shadow(0 0 3px ${props.color})`,
        "@keyframes summon-shine": {
          "0%": { backgroundPosition: "100% 0" },
          "40%, 100%": { backgroundPosition: "0% 0" },
        },
        ...(still ? null : { animation: "summon-shine 7s ease-in-out infinite" }),
      }}
    >
      {props.count}
    </Typography>
  );
}

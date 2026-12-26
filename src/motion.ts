// ONE timing spec — turn choreography plus the app's few chrome animations.
// Turn-change consumers, zero drift:
//   · the LIVE battle board maps tracks to CSS transitions / mount animations
//     (cards stay mounted with stable keys, the browser tweens),
//   · the VIDEO encoder samples the same curves per sub-frame and renders the
//     stage with interpolated values (src/videoStage.tsx).
// Timings are normalized to a nominal 800 ms turn and compressed when the
// video window (skills/sec) is shorter.

/** The skin's gold as CSS custom properties: their NAMES, set per scheme in
 *  `theme.ts`'s MuiCssBaseline, and the `var()` every surface paints with —
 *  ONE spelling, so a renamed var cannot leave a surface reading one nobody
 *  sets. Defined HERE, not in `theme.ts`, because this file's glow needs it
 *  and `theme.ts` imports this one; `theme.ts` re-exports all three. */
export const SKIN_VAR = { lit: "--skin-gold-lit", title: "--skin-gold-title" } as const;
export const GOLD_LIT = `var(${SKIN_VAR.lit})`;
export const GOLD_TITLE = `var(${SKIN_VAR.title})`;

/** Nominal choreography length; live board always uses this. */
export const TURN_MS = 800;

export type Track = { delay: number; dur: number };

export const TRACKS = {
  /** HP bar slides old→new; the delta chip pops at the bar edge. */
  hp: { delay: 120, dur: 450 } as Track,
  /** New effect chips scale-pop in; badges (cooldown/turns) tick. */
  chip: { delay: 250, dur: 220 } as Track,
} as const;

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export const clamp01 = (x: number): number => clamp(x, 0, 1);

export const cubicOut = (t: number): number => 1 - (1 - t) ** 3;

/** A track's eased progress (0..1) at `ms` into the choreography. */
export function trackT(track: Track, ms: number): number {
  return cubicOut(clamp01((ms - track.delay) / track.dur));
}

/**
 * Video highlight strength across a snapshot window (t normalized 0..1):
 * full-strength hold with two gentle pulses for 70%, fade over the last 30%
 * so the next turn starts clean. (Moved verbatim from the old crossfade.)
 */
export function highlightEnvelope(t: number): number {
  const envelope = t < 0.7 ? 1 : Math.max(0, (1 - t) / 0.3);
  const pulse = 0.775 + 0.225 * Math.cos(2 * Math.PI * 2 * t);
  return envelope * pulse;
}

/** The HP-slide easing as CSS (same cubic as `cubicOut`). */
export const EASE_OUT_CSS = "cubic-bezier(.22,.9,.3,1)";

/** CSS transition string for a track (live-board consumer). */
export function cssTransition(prop: string, track: Track): string {
  return `${prop} ${track.dur}ms ${EASE_OUT_CSS} ${track.delay}ms`;
}

/** Mount-pop animation value for sx `animation:` (pair with POP_KEYFRAMES). */
export const POP_ANIMATION = `ruestmeister-pop ${TRACKS.chip.dur}ms ${EASE_OUT_CSS} both`;

/** Keyframes for POP_ANIMATION — spread into an sx object once per element. */
export const POP_KEYFRAMES = {
  "@keyframes ruestmeister-pop": {
    from: { transform: "scale(.55)", opacity: 0.25 },
    "80%": { transform: "scale(1.06)", opacity: 1 },
    to: { transform: "scale(1)", opacity: 1 },
  },
} as const;

/** The one-off gold glow a name field wears when the die lands on a
 *  playful name (`NameDialog`) — a wink, over before it is chrome. Pair
 *  with GLOW_KEYFRAMES and the REDUCED_MOTION guard. */
export const GLOW_MS = 1600;
export const GLOW_ANIMATION = `ruestmeister-glow ${GLOW_MS}ms ease-out`;

/** Keyframes for GLOW_ANIMATION — spread into the sx object once. */
export const GLOW_KEYFRAMES = {
  "@keyframes ruestmeister-glow": {
    "0%": { boxShadow: "0 0 0 0 transparent" },
    "25%": { boxShadow: `0 0 14px 3px ${GOLD_LIT}` },
    "60%": { boxShadow: `0 0 18px 6px ${GOLD_LIT}` },
    "100%": { boxShadow: "0 0 0 0 transparent" },
  },
} as const;

/** What a name field plays for a special roll (`NameFlourish` in
 *  nameGen.ts): the playful glow, or for a ㊷ one of five. Each is one sx
 *  block for the field's input root, over in under two seconds, and
 *  `NameField` drops it under the REDUCED_MOTION guard. Fireworks are three
 *  bursts of sparks drawn as box-shadows on a pseudo-element, so the field
 *  needs no canvas and no extra DOM. */
export const FLOURISH_MS = 1800;
const SPARKS = (r: number) =>
  [0, 45, 90, 135, 180, 225, 270, 315]
    .map((deg, i) => {
      const a = (deg * Math.PI) / 180;
      const c = i % 2 ? GOLD_LIT : "var(--mui-palette-primary-main)";
      return `${Math.round(Math.cos(a) * r)}px ${Math.round(Math.sin(a) * r)}px 0 1px ${c}`;
    })
    .join(", ");
export const FLOURISH_SX = {
  glow: { ...GLOW_KEYFRAMES, animation: GLOW_ANIMATION },
  shimmer: {
    "@keyframes ruestmeister-shimmer": {
      from: { backgroundPosition: "200% 0" },
      to: { backgroundPosition: "-200% 0" },
    },
    "& input": {
      backgroundImage: `linear-gradient(90deg, currentColor 0%, currentColor 40%, ${GOLD_LIT} 50%, currentColor 60%, currentColor 100%)`,
      backgroundSize: "200% 100%",
      backgroundClip: "text",
      WebkitBackgroundClip: "text",
      WebkitTextFillColor: "transparent",
      animation: `ruestmeister-shimmer ${FLOURISH_MS / 2}ms linear 2`,
    },
  },
  rainbow: {
    "@keyframes ruestmeister-rainbow": {
      from: { filter: "hue-rotate(0deg)" },
      to: { filter: "hue-rotate(360deg)" },
    },
    animation: `ruestmeister-rainbow ${FLOURISH_MS}ms linear`,
  },
  pop: {
    "@keyframes ruestmeister-namepop": {
      "0%": { transform: "scale(1)" },
      "30%": { transform: "scale(1.04) rotate(-0.6deg)" },
      "60%": { transform: "scale(0.99) rotate(0.6deg)" },
      "100%": { transform: "scale(1)" },
    },
    animation: `ruestmeister-namepop ${FLOURISH_MS / 3}ms ease-out 2`,
  },
  fireworks: {
    "@keyframes ruestmeister-sparks": {
      "0%": { boxShadow: SPARKS(2), opacity: 1 },
      "70%": { opacity: 1 },
      "100%": { boxShadow: SPARKS(34), opacity: 0 },
    },
    overflow: "visible",
    "&::after": {
      content: '""',
      position: "absolute",
      left: "50%",
      top: "50%",
      width: 3,
      height: 3,
      borderRadius: "50%",
      pointerEvents: "none",
      opacity: 0,
      animation: `ruestmeister-sparks ${FLOURISH_MS / 3}ms ease-out 3`,
    },
  },
} as const;

/** The user asked for reduced motion — spelled once, for both guards below. */
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

/** Reduced-motion guard for sx blocks that animate. */
export const REDUCED_MOTION = `@media ${REDUCED_MOTION_QUERY}`;

/** The same guard for motion started from CODE (`el.animate`,
 *  `scrollIntoView`), which no media block in an sx can reach. */
export function prefersStill(): boolean {
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

/** The LOCK's answer to a press it refused: every
 *  lock glyph on screen grows and shrinks once, so a click that did nothing
 *  says why. A transform only, so nothing around it moves; with reduced
 *  motion it dims and comes back instead. A glyph takes part by wearing
 *  `lockMarkRef`; a `LockZone` (components.tsx) calls `pulseLockMarks`. */
const LOCK_PULSE_MS = 420;
const LOCK_PULSE_FRAMES: Keyframe[] = [
  { transform: "scale(1)" },
  { transform: "scale(1.45)" },
  { transform: "scale(1)" },
];
const LOCK_PULSE_STILL_FRAMES: Keyframe[] = [{ opacity: 1 }, { opacity: 0.25 }, { opacity: 1 }];
const lockMarks = new Set<Element>();

/** The ref a lock glyph wears to pulse with the others. */
export function lockMarkRef(el: Element | null) {
  if (!el) return;
  lockMarks.add(el);
  return () => {
    lockMarks.delete(el);
  };
}

/** Pulses every lock glyph on screen once. */
export function pulseLockMarks() {
  const frames = prefersStill() ? LOCK_PULSE_STILL_FRAMES : LOCK_PULSE_FRAMES;
  for (const el of lockMarks)
    el.animate(frames, { duration: LOCK_PULSE_MS, easing: "ease-in-out" });
}

/** How long a transient confirmation ("Saved …", "Loaded …") stays up before
 *  fading — long enough to read a sentence, short enough not to become
 *  chrome. Errors are NOT transient; they keep a dismissible Alert. */
export const CONFIG_NOTE_MS = 4000;

/** The fade that takes it away (and brings the next one in). */
export const NOTE_FADE_CSS = `opacity 200ms ${EASE_OUT_CSS}`;

/** How long a control wears its own answer — a tick, an error mark, the word
 *  "Copied" — before going back to what it is. Long enough to catch out of
 *  the corner of an eye, short enough that the control is itself again before
 *  the next press. ONE duration for every such mark,
 *  so two buttons never disagree about how long "it worked" lasts.
 *  `useDidIt` (components.tsx) is what holds it; a plan skill priority lit by a click
 *  on the move it chose (`PlanFace`) fades over the same. */
export const DID_IT_MS = 2000;

/** How long a thing just added to a plan takes to OPEN:
 *  a new skill priority, line or condition grows from nothing, so the
 *  rows under it slide down to make room instead of jumping, and then wears
 *  the same fading light as a skill priority lit from the Moves card (`DID_IT_MS`).
 *  The chip pop's length — quick enough that the next edit is never kept
 *  waiting on it. `useArrivals` (arrival.ts) plays it. */
export const ARRIVE_MS = TRACKS.chip.dur;

/** The frames an arriving box opens along, down a column: from nothing to
 *  the size it has now — its padding and the gap above it too, or those
 *  would jump when it starts. */
export function arriveOpenFrames(el: HTMLElement): Keyframe[] {
  const cs = getComputedStyle(el);
  return [
    { height: "0px", paddingTop: "0px", paddingBottom: "0px", marginTop: "0px", opacity: 0 },
    {
      height: `${el.getBoundingClientRect().height}px`,
      paddingTop: cs.paddingTop,
      paddingBottom: cs.paddingBottom,
      marginTop: cs.marginTop,
      opacity: 1,
    },
  ];
}

/** The frames an arriving box opens along in a row laid ACROSS, where a
 *  height moves nothing: a pop. */
export const ARRIVE_POP_FRAMES: Keyframe[] = [
  { transform: "scale(.85)", opacity: 0 },
  { transform: "scale(1)", opacity: 1 },
];

/** Converged-run "Finish" button: a slow breathing fade — a calm "you can
 *  stop now", never an urgent blink (Optimizer run rail). Pair with BREATHE_KEYFRAMES and the REDUCED_MOTION guard. */
export const BREATHE_ANIMATION = "ruestmeister-breathe 2.4s ease-in-out infinite";

/** Keyframes for BREATHE_ANIMATION — spread into the sx object once. */
export const BREATHE_KEYFRAMES = {
  "@keyframes ruestmeister-breathe": {
    "0%": { opacity: 1 },
    "50%": { opacity: 0.55 },
    "100%": { opacity: 1 },
  },
} as const;

/** The card ornament's glint: a spark of light that runs up the left
 *  bracket, across (unseen) the top edge, and down the right one, then rests
 *  most of the cycle — something you catch when you look for it, never a
 *  blink that pulls the eye. The right bracket's run is the same animation
 *  delayed by `ORNAMENT_GLINT_CROSS_S`. Draws on a path with
 *  `pathLength=100`; pair with ORNAMENT_GLINT_KEYFRAMES and REDUCED_MOTION. */
export const ORNAMENT_GLINT_ANIMATION = "ruestmeister-glint 14s ease-in-out infinite both";
export const ORNAMENT_GLINT_CROSS_S = 1.3;
export const ORNAMENT_GLINT_DASH = "12 200";

/** Keyframes for ORNAMENT_GLINT_ANIMATION — the dash starts before the path
 *  and ends past it, so it never sits visible at a tip. */
export const ORNAMENT_GLINT_KEYFRAMES = {
  "@keyframes ruestmeister-glint": {
    "0%": { strokeDashoffset: 16, opacity: 0 },
    "1%": { opacity: 1 },
    "7%": { opacity: 1 },
    "8%, 100%": { strokeDashoffset: -104, opacity: 0 },
  },
} as const;

/** The herald's scroll in the About box: its text, set twice, rolls up by one
 *  copy and starts over. Slow enough to read. Pair with HERALD_KEYFRAMES and
 *  REDUCED_MOTION. */
export const HERALD_ANIMATION = "ruestmeister-herald 24s linear infinite";

/** Keyframes for HERALD_ANIMATION — spread into the sx object once. */
export const HERALD_KEYFRAMES = {
  "@keyframes ruestmeister-herald": { to: { transform: "translateY(-50%)" } },
} as const;

/** A mark that says "this is happening NOW" — one slow, even rotation. Used
 *  by the run queue's live member (optimizer). Slow on purpose: a fast
 *  spinner reads as "the app is busy, wait", and these searches run for
 *  minutes beside rows the user is meant to keep working with. Pair with
 *  SPIN_KEYFRAMES and the REDUCED_MOTION guard. */
export const SPIN_ANIMATION = "ruestmeister-spin 2.6s linear infinite";

/** Keyframes for SPIN_ANIMATION — spread into the sx object once. */
export const SPIN_KEYFRAMES = {
  "@keyframes ruestmeister-spin": {
    from: { transform: "rotate(0deg)" },
    to: { transform: "rotate(360deg)" },
  },
} as const;

/** The whole "happening now" turn for a glyph's `sx`: the lap, its
 *  keyframes, and stillness for whoever asked for it (the glyph and its
 *  colour stay, the lap goes). */
export const TURNING_SX = {
  animation: SPIN_ANIMATION,
  ...SPIN_KEYFRAMES,
  [REDUCED_MOTION]: { animation: "none" },
} as const;

/** How long one lap of the running chip's border takes. Deliberately slower
 *  than the member mark's spin: the mark is a small glyph whose rotation is
 *  only legible if it moves, while this travels the whole perimeter of a card
 *  and would read as an alarm at that rate. One unhurried lap says "this one
 *  is being worked on" and then gets out of the way. */
export const RUNNING_EDGE_ANIMATION = "ruestmeister-running-edge 4s linear infinite";

/** Keyframes for RUNNING_EDGE_ANIMATION — spread into the sx object once.
 *
 *  A CUSTOM PROPERTY is what rotates, not the element: turning the box itself
 *  would turn its contents with it, and turning a pseudo-element large enough
 *  to cover a wide chip means sizing it to the diagonal and clipping the
 *  overflow.
 *
 *  The property must be REGISTERED as an `<angle>` for this to sweep at all —
 *  an unregistered custom property is an untyped string, and the browser
 *  swaps 0deg for 360deg in a single frame rather than interpolating between
 *  them. That registration is `EDGE_ANGLE_PROPERTY` below and it lives in the
 *  theme's `MuiCssBaseline`, NOT here: Emotion silently DROPS an `@property`
 *  at-rule written into an sx object (verified — the rule reached
 *  no stylesheet), so the one at-rule that cannot be spread is the one this
 *  effect depends on. Keyframes themselves spread fine. */
export const RUNNING_EDGE_KEYFRAMES = {
  "@keyframes ruestmeister-running-edge": {
    from: { "--ruestmeister-edge-angle": "0deg" },
    to: { "--ruestmeister-edge-angle": "360deg" },
  },
} as const;

/**
 * The About box's flight to and from the app name that opens it.
 *
 * The box is the one dialog with a VISIBLE home: the app's name in the
 * top-left corner is both what opens it and what it is about. So it arrives
 * from that corner and shrinks back into it, which answers "where did that
 * go?" without a word — the same trick a window minimising to a taskbar
 * button plays, and for the same reason.
 *
 * `transform-origin` is what aims it, and the dialog sets that from the
 * button's MEASURED position rather than from a constant here: the name moves
 * between the sidebar's header and the app bar depending on whether the nav
 * is hiding, and a hard-coded corner would fly to the wrong one half the
 * time.
 *
 * Out is quicker than in. Arriving is the app showing you something and can
 * afford to be unhurried; leaving is a thing you already decided on, and a
 * slow exit only holds up the screen behind it.
 */
export const GENIE_IN_MS = 260;
export const GENIE_OUT_MS = 200;

/** The eased scale-and-fade, as sx for the flying element. Pair with the
 *  REDUCED_MOTION guard: the two states are a plain fade there, since the
 *  flight is what a reader asked not to be shown.
 *
 *  The SCALE eases and the OPACITY runs linear, which is not fussiness: the
 *  ease-out curve spends most of its change in its first few frames, so a
 *  fade sharing it was down to 1% opacity while the box was still at a third
 *  of its size — the flight was over, invisibly, before it had travelled
 *  (measured on screen). Linear keeps the box legible the whole
 *  way to its corner, which is the entire point of animating it. */
export const GENIE_CSS = {
  enter: {
    transform: "scale(.35)",
    opacity: 0,
  },
  entered: {
    transform: "scale(1)",
    opacity: 1,
    transition: `transform ${GENIE_IN_MS}ms ${EASE_OUT_CSS}, opacity ${GENIE_IN_MS}ms linear`,
  },
  exiting: {
    transform: "scale(.35)",
    opacity: 0,
    transition: `transform ${GENIE_OUT_MS}ms ${EASE_OUT_CSS}, opacity ${GENIE_OUT_MS}ms linear`,
  },
} as const;

/** The `@property` registration `runningEdge` needs, as raw CSS for the
 *  theme's `MuiCssBaseline` to emit (see RUNNING_EDGE_KEYFRAMES for why it
 *  cannot ride in the sx object). */
export const EDGE_ANGLE_PROPERTY = {
  "@property --ruestmeister-edge-angle": {
    syntax: "'<angle>'",
    inherits: "false",
    initialValue: "0deg",
  },
} as const;

/**
 * The RUNNING chip's travelling edge — an arc of light that laps the border.
 *
 * It replaces a tinted background, which said the wrong thing: a filled row is
 * how this app spells SELECTED everywhere else, so the running entry read as
 * "the one you picked" — and in the optimizer that is a live question, since
 * the team on screen and the team being searched are often not the same one.
 * A moving edge cannot be misread that way. Nothing else in the app moves to
 * mean "selected", and selection has no motion to borrow.
 *
 * The ring is drawn, not bordered: a conic gradient fills the padding box and
 * a two-layer mask cuts the middle out of it, leaving only a `width`-thick
 * band. `border-color` cannot do this — a border takes ONE colour at a time,
 * so the best it could manage is the whole outline pulsing together, which is
 * a blink rather than a lap.
 *
 * Pass the ring's own thickness so the caller's existing 1px frame can stay
 * exactly where it is underneath; the arc rides over it and hands the edge
 * back unchanged when the run moves on.
 */
export function runningEdge(width = "1.5px") {
  return {
    ...RUNNING_EDGE_KEYFRAMES,
    "&::after": {
      content: '""',
      position: "absolute",
      // Straddles the host's own border rather than sitting inside it, so the
      // arc reads as the EDGE lighting up and not as a second frame drawn
      // just within the first.
      inset: `-${width}`,
      borderRadius: "inherit",
      padding: width,
      // The arc: a bright head with a soft tail, the rest transparent. Two
      // stops of nothing at either end keep the tail from wrapping around and
      // meeting its own head.
      background:
        "conic-gradient(from var(--ruestmeister-edge-angle), transparent 0deg, transparent 200deg, var(--ruestmeister-edge-tail) 300deg, var(--ruestmeister-edge-head) 348deg, var(--ruestmeister-edge-tail) 360deg)",
      // Fill the ring, punch the middle out. `xor` is what leaves a band:
      // both masks cover the padding box, and only where exactly one of them
      // paints does the gradient survive.
      WebkitMask: "linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)",
      WebkitMaskComposite: "xor",
      mask: "linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)",
      maskComposite: "exclude",
      animation: RUNNING_EDGE_ANIMATION,
      // The arc is decoration over a row full of links and presses.
      pointerEvents: "none",
      // STILL, not gone, for someone who asked for stillness. The whole ring
      // lights at the tail's strength — the row is still marked as the
      // running one, it simply no longer moves. Dropping the mark entirely
      // would cost that reader the only thing saying which entry is live.
      [REDUCED_MOTION]: {
        animation: "none",
        background: "var(--ruestmeister-edge-tail)",
      },
    },
  } as const;
}

/**
 * Per-unit visual overrides for one video sub-frame — every value derived
 * from the curves above by the encoder; the card just displays them.
 */
export type CardMotion = {
  /** 0..1 — scales the used-skill flash, new-effect glow and HP-delta chip. */
  highlight: number;
  /** Visual HP fraction (interpolated prev→current); default: the real value. */
  hpFrac?: number;
  /** Visual shield fraction of max HP (interpolated). */
  shieldFrac?: number;
  /** Visual destroyed-max-HP fraction of the track (interpolated). */
  destroyedFrac?: number;
  /** Enter progress (0..1, eased) for effects that appeared this turn. */
  chipT?: number;
};

/** Number of stage rasterizations per snapshot window in the video. */
export function videoSamples(framesPerSnap: number): number {
  return Math.max(4, Math.min(12, Math.round(framesPerSnap / 2)));
}

/**
 * How long a floating note stays on screen before it clears itself.
 *
 * Long enough to read a sentence without hurrying, short enough that it is
 * gone by the time the user has moved on. It reports a gesture the user just
 * made — they are looking at the window when it appears — so it does not need
 * the dwell a background notification would.
 */
export const FLOATING_NOTE_MS = 8000;

/**
 * MUI CSS-variables theme — the "Stuck" skin (approved proposal §6; palette read off the game's own chrome): deep
 * desaturated navy panels framed by a thin gold molding with a lit inner
 * glow, gold small-caps section titles between diamonds, cyan reserved for
 * the selected thing. The light scheme is the same molding on parchment.
 * The former SFC theme-mirroring ends here — Rüstmeister commits to its own
 * look; SFC keeps its own. Rarity/affinity/stat/tag palettes stay: they
 * are game vocabulary.
 */
import type { ColorBlind, Theme as ThemeId } from "./api";
import { PAGE_SEARCH_FIELD, PAGE_SEARCH_HIGHLIGHT, PAGE_SEARCH_MISS } from "./pageSearch";
import {
  createTheme,
  createColorScheme,
  alpha,
  useColorScheme,
  type Theme,
} from "@mui/material/styles";
import { useCallback, type CSSProperties } from "react";
import { outlinedInputClasses } from "@mui/material/OutlinedInput";
import { inputLabelClasses } from "@mui/material/InputLabel";
import { toggleButtonClasses } from "@mui/material/ToggleButton";
import { toggleButtonGroupClasses } from "@mui/material/ToggleButtonGroup";
import gameSurface from "./gameSurface";
import { saveStored } from "./storage";
import { EDGE_ANGLE_PROPERTY, GOLD_LIT, GOLD_TITLE, SKIN_VAR } from "./motion";

// The named looks this theme adds, taught to the types so a call site can ask
// for one by name and nothing else. Adding a name here is the ONLY way to get
// a look that differs from the default.
declare module "@mui/material/Button" {
  interface ButtonPropsVariantOverrides {
    /** The one committing action of a screen (Optimize). */
    primary: true;
    /** The committing action of a dialog that destroys something (Clear). */
    destructive: true;
    // The stock looks are NOT offered: `contained`/`outlined` at a call site
    // is the call site re-deciding what the theme owns.
    contained: false;
  }
}

/**
 * The app's TEXT ROLES. A call site names what a piece of text IS and the
 * theme decides how it reads — the same rule buttons follow. Every role that
 * existed only as a `variant`+`color` pair repeated at call sites (84× for
 * `caption`+`text.secondary` alone) is named here instead, so "quiet
 * supporting text" is one decision rather than 84 chances to drift.
 *
 * EXACTLY THREE GREY LEVELS — everything else is told
 * apart by SIZE and WEIGHT, never by a fourth shade:
 *
 *   full    text.primary    content: heading · body · label · caps
 *   quiet   text.secondary  supporting: hint · note
 *   faded   text.disabled   deliberately inactive: muted
 *
 * The remaining roles are not grey at all: good/bad/warn are state colours,
 * `info` is the app's own accent, and `tint` inherits its surroundings.
 */
// A type, not an array: the list exists only to name the roles, and nothing
// reads it at runtime (a const array would ship as dead weight in the bundle).
type TextRole =
  // full strength
  | "heading"
  | "body"
  | "label"
  | "caps"
  | "reading"
  // quiet
  | "hint"
  | "note"
  // faded
  | "muted"
  // fixed-pitch
  | "mono"
  // not grey
  | "good"
  | "bad"
  | "warn"
  | "info"
  | "tint";

// The two extra schemes the themes below add to MUI's own `light` and `dark`.
declare module "@mui/material/styles" {
  interface ColorSchemeOverrides {
    dusk: true;
    mist: true;
  }
}

declare module "@mui/material/styles" {
  interface TypographyVariants extends Record<TextRole, React.CSSProperties> {}
  interface TypographyVariantsOptions extends Partial<Record<TextRole, React.CSSProperties>> {}
}

declare module "@mui/material/Typography" {
  interface TypographyPropsVariantOverrides extends Record<TextRole, true> {
    // The stock sizes are NOT offered — `caption`/`body2` at a call site is a
    // size, not a role, and a size cannot be restyled centrally.
    caption: false;
    body2: false;
    subtitle2: false;
  }
}

/**
 * THE app's typefaces — the only two font stacks that exist.
 * Rüstmeister is a NATIVE DESKTOP APP, so it wears the platform's
 * own UI face rather than shipping a webfont: it should look like it belongs
 * on the machine it runs on, and no bundled woff2 means nothing to download,
 * nothing to FOUT, and no font weight in the installer.
 *
 * Each stack is ordered newest-platform-face first, then its predecessor,
 * then the generic. Every entry is a face the OS already has:
 *
 *   Windows 11  Segoe UI Variable · Cascadia Mono
 *   Windows 10  Segoe UI · Consolas
 *   macOS       SF Pro (via -apple-system) · SF Mono, Menlo
 *   Linux       whatever `system-ui` / `monospace` resolves to
 *
 * A call site NEVER writes a `fontFamily` (`check:ui` fails the build on
 * one): naming a family at a call site is how the video rasterizer ended up
 * in a different face than the card it mirrors, and two pages in the
 * BROWSER'S default mono — which is precisely the thing these named stacks
 * exist to keep out. Need mono? Ask for `FONTS.mono`.
 */
const UI_STACK = "'Segoe UI Variable Text', 'Segoe UI', -apple-system, system-ui, sans-serif";
export const FONTS = {
  /** A Roman numeral alone on a small chip: without serifs, "I" is a bar. */
  numeral: "Georgia, 'Times New Roman', serif",
  ui: UI_STACK,
  mono: "'Cascadia Mono', Consolas, 'SF Mono', Menlo, monospace",
  /** Large-text cut of the UI face for the one masthead — Windows 11 ships
   *  optical sizes ("Display" is drawn for headings, "Text" for body); every
   *  other platform falls through to the ordinary UI stack and just scales. */
  wordmark: `'Segoe UI Variable Display', ${UI_STACK}`,
} as const;

/** What a cell, a value or a face shows where there is nothing to show —
 *  the one "no value" mark, so it never drifts between an em dash, an en
 *  dash and a hyphen across screens. `check:ui` fails on a bare one. */
export const NO_VALUE = "—";

/** Figures whose units and letters must line up too ("999.9M" over
 *  "12%"): monospace, right-aligned. Plain digits — a table column
 *  included — want `TABULAR`, which keeps the UI face. */
export const NUM = { fontFamily: FONTS.mono, textAlign: "right" } as const;

/** Digits of one width in the UI face: a figure that counts, ticks or
 *  stands in a column keeps its length and never jitters the line. The
 *  one spelling of it — `check:ui` fails on the raw property anywhere else.
 *  Only where units and letters must line up too is it `NUM` instead. */
export const TABULAR = { fontVariantNumeric: "tabular-nums" } as const;

/** Which colour-blind set a theme wears: `dark` is the one the app has
 *  always had on its navy; `dusk` is the same hues with the blue lifted for
 *  Dusk's lighter paper; `light` is the same hues darkened until they read on
 *  a tinted light page (the bright orange, teal and pink of the dark sets
 *  fail there — 1.5 to 3 against 4.5). Darkened, Okabe-Ito's orange and
 *  vermilion meet at one shade for a red-green eye; there the error is a
 *  deeper step, so the two stay apart by lightness. Dusk's warning is
 *  Okabe-Ito's own yellow for the same reason: its lifted vermilion sits
 *  too near the orange. `themeContrast.test.ts` measures both. */
export type ColorBlindBucket = "dark" | "dusk" | "light";
type Tones = { success: string; warning: string; error: string };

/** The colour-blind palettes (Settings › Language & appearance): the Sellfile Creator's own two sets, so the two apps speak
 *  one language. `normal` is the theme's palette as built. */
export const COLOR_BLIND = {
  okabeIto: {
    dark: { success: "#0072B2", warning: "#E69F00", error: "#D55E00" },
    dusk: { success: "#3a9ee0", warning: "#F0E442", error: "#e8700f" },
    light: { success: "#006096", warning: "#785300", error: "#641400" },
  },
  tritan: {
    dark: { success: "#009E73", warning: "#E69F00", error: "#CC79A7" },
    dusk: { success: "#00ab7d", warning: "#E69F00", error: "#CC79A7" },
    light: { success: "#00684c", warning: "#785300", error: "#96396d" },
  },
} as const satisfies Record<Exclude<ColorBlind, "normal">, Record<ColorBlindBucket, Tones>>;

/** The attribute on `<html>` that names the palette in use. */
export const COLOR_BLIND_ATTR = "data-color-blind";

/** `#rrggbb` as the "r g b" channel MUI's `…Channel` vars hold. */
function hexChannel(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
}

/** A page search's find marker (`usePageSearch`, and every hit of a shipped
 *  doc's search in `DocMarkdown`): the yellow of every browser's and editor's
 *  find, the same in both schemes. Dark text on it, so it reads in the dark
 *  skin as well as the light one. */
export const FIND_MARK = { bg: "#ffd84d", fg: "#1a1a1a" } as const;
/** The ONE hit a doc search stands on (`DocMarkdown`, Enter / Shift+Enter
 *  move it): orange, a step stronger than `FIND_MARK` — again the look every
 *  browser gives the current find — with the same dark text. */
export const FIND_MARK_CURRENT = { bg: "#ff9632", fg: "#1a1a1a" } as const;

/** Gold accents of the Stuck skin, exposed as CSS vars (set per scheme in
 *  MuiCssBaseline): `--skin-gold-lit` frames, `--skin-gold-title` titles. */
export const SKIN = {
  moldingLit: { dark: "#c9a24b", light: "#8a6a2a" },
  titleGold: { dark: "#e9d8a6", light: "#6d5620" },
  /** The soft drop every FLOATING surface casts (tooltip, hover card, menu,
   *  popover) — the one thing that separates a plate hovering over the page
   *  from a panel set into it. */
  floatDrop: { dark: "0 4px 14px rgba(0, 0, 0, 0.45)", light: "0 4px 14px rgba(42, 36, 22, 0.25)" },
} as const;

/** The skin's gold vars — defined in `motion.ts` (see there), re-exported so
 *  every surface keeps importing its colours from the theme. */
export { SKIN_VAR, GOLD_LIT, GOLD_TITLE };

/** The app's own blue, per scheme — what `primary.main` is built from below,
 *  and the one colour anything meaning "this, now" borrows.
 *
 *  It is stated as a constant rather than read back off the palette because
 *  the running edge's CSS vars (`runningEdge`, motion.ts) are emitted in
 *  `MuiCssBaseline`, where the theme being built is not yet available to read
 *  from. The palette owns the value; the edge borrows it, not the reverse. */
export const PRIMARY_HUE = { dark: "#46c8f0", light: "#0e7fa8" } as const;

/** A manual's numbers (`PinBadge`, pageManual.tsx: the pin on a picture,
 *  the number in the text, the frame of the control it names), per scheme.
 *  Magenta, from the Okabe-Ito set: the app's blue is
 *  everywhere on the pictures themselves, and a pin must never read as one of
 *  the card's own controls. Under the tritan palette `error` turns a close
 *  pink, so there the pins are yellow. Read through `MANUAL_PIN`. */
export const MANUAL_PIN_HUE = {
  dark: "#E07BC1",
  light: "#A8357E",
  tritan: { dark: "#F0E442", light: "#7A6E00" },
} as const;
const MANUAL_PIN_VAR = "--manual-pin";
export const MANUAL_PIN = `var(${MANUAL_PIN_VAR})`;

/** The molding's lit inner line, per scheme — the faint second frame that,
 *  with the gold hairline border, is the game's double-frame look. */
const moldingInset = (scheme: "dark" | "light") =>
  `inset 0 0 0 1px ${alpha(SKIN.moldingLit[scheme], scheme === "dark" ? 0.18 : 0.14)}`;

/** `boxShadow` for a surface that FLOATS over the page: the molding's inner
 *  line plus the drop. Both schemes via `applyStyles`, so a theme override
 *  or an `sx` spreads it and gets the same plate every tooltip wears. */
export function floatingShadow(theme: Theme) {
  return {
    boxShadow: `${moldingInset("dark")}, ${SKIN.floatDrop.dark}`,
    ...theme.applyStyles("light", {
      boxShadow: `${moldingInset("light")}, ${SKIN.floatDrop.light}`,
    }),
  };
}

/** The number-field stepper glyph: an up triangle over a down one, as a MASK
 *  (the fill comes from the skin's gold var, so it follows the color scheme —
 *  a background image could not). Inlined rather than an asset: it is chrome
 *  the theme owns, and a data URI keeps it in the one file that styles it. */
const SPINNER_MASK = `url("data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 14">' +
    '<path d="M4 0.5 L7.2 4.4 H0.8 Z" fill="black"/>' +
    '<path d="M4 13.5 L0.8 9.6 H7.2 Z" fill="black"/>' +
    "</svg>",
)}")`;

/** One look of the app. The table below is the ONLY place a theme is
 *  described: MUI's schemes, the CSS variables the skin hangs on, the
 *  colour-blind overrides and the Settings list are all made from it. */
export type ThemeSpec = {
  /** The MUI colour scheme (the `data-mui-color-scheme` on `<html>`). */
  scheme: "dark" | "dusk" | "light" | "mist";
  /** Dark or light family: picks the gold molding, the shadows, the pins. */
  mode: "dark" | "light";
  /** Which colour-blind set it wears. */
  cb: ColorBlindBucket;
  background: { default: string; paper: string };
  divider: string;
  text: { primary: string; secondary: string; disabled: string };
  /** The accent: the selected thing, links, `info`. */
  primary: string;
  /** Good, warning and bad in the usual palette, where MUI's own fail on
   *  this ground (every light theme). */
  state?: Tones;
  /** The fill of a text field or select: a step lighter than the card, so a
   *  field on a light card reads as a place to type, not an empty frame.
   *  None: the field shows the card through it, as on navy. */
  field?: string;
};

/** Where each palette comes from: `navy` is the app's own, as it has always
 *  been. `dusk` takes the slate of bugaboo's Dusk (its canvas and surface,
 *  a little darker and its text a step dimmer). `parchment` is the
 *  Sellfile Creator's light scheme. `mist` takes nail's default
 *  light theme (canvas, text, accent), the page a step darker so it is not
 *  white. Every one keeps the app's gold molding. */
export const THEMES: Record<ThemeId, ThemeSpec> = {
  navy: {
    scheme: "dark",
    mode: "dark",
    cb: "dark",
    background: { default: "#0b1017", paper: "#101a26" },
    // The molding, dimmed — every hairline in the app is gold-tinted.
    divider: "#5f5029",
    // Text steps must stay clearly APART. `secondary` carries most labels in
    // the app (the `hint`/`note` roles), so it has to read as "quiet", never
    // as "disabled": at the old #8b9aab it scored 6.1 against card paper with
    // MUI's default disabled right underneath at 4.4, and card labels looked
    // switched off. Now ~8.2 vs ~3.2 — a gap wide
    // enough that the two can't be confused.
    text: { primary: "#ccd6e0", secondary: "#a6b3c2", disabled: "#5d6b7a" },
    primary: PRIMARY_HUE.dark,
  },
  dusk: {
    scheme: "dusk",
    mode: "dark",
    cb: "dusk",
    background: { default: "#1b1e25", paper: "#232831" },
    divider: "#665731",
    text: { primary: "#d3d8e0", secondary: "#aab2bf", disabled: "#707887" },
    primary: PRIMARY_HUE.dark,
    state: { success: "#66bb6a", warning: "#ffa726", error: "#ff6459" },
  },
  parchment: {
    scheme: "light",
    mode: "light",
    cb: "light",
    background: { default: "#ddd5c2", paper: "#efe9d9" },
    divider: "#a08036",
    text: { primary: "#2a2416", secondary: "#5a5342", disabled: "rgba(42,36,22,0.38)" },
    primary: "#0b6382",
    state: { success: "#1b6842", warning: "#7a5600", error: "#b0203a" },
    field: "#f8f4ea",
  },
  mist: {
    scheme: "mist",
    mode: "light",
    cb: "light",
    background: { default: "#dde2ea", paper: "#ebeef3" },
    divider: "#a39a7e",
    text: { primary: "#1d2129", secondary: "#4c5463", disabled: "rgba(29,33,41,0.42)" },
    primary: "#2c5aa2",
    state: { success: "#1b6842", warning: "#7a5600", error: "#b0203a" },
    field: "#f6f8fb",
  },
};

/** The live scheme's palette as CSS variables. `theme.palette.x` read in JS is
 *  the DEFAULT scheme's hex (navy's), the same in every theme; these follow
 *  the theme on screen, so a stroke, outline or tint drawn from them is
 *  right in Dusk, Mist and every colour-blind mode too. */
export const PALETTE_VAR = {
  primary: "var(--mui-palette-primary-main)",
  secondary: "var(--mui-palette-secondary-main)",
  error: "var(--mui-palette-error-main)",
  errorLight: "var(--mui-palette-error-light)",
  warning: "var(--mui-palette-warning-main)",
  success: "var(--mui-palette-success-main)",
  info: "var(--mui-palette-info-main)",
  divider: "var(--mui-palette-divider)",
  textSecondary: "var(--mui-palette-text-secondary)",
  actionSelected: "var(--mui-palette-action-selected)",
} as const;
/** `color` at `alpha` (0..1) over whatever is behind it — `alpha()` of MUI
 *  cannot take a `var(...)`, this can. */
export const withAlpha = (color: string, alpha: number) =>
  `color-mix(in srgb, ${color} ${+(alpha * 100).toFixed(2)}%, transparent)`;

/** The theme the app wears when the config names none, or one it no longer has. */
export const DEFAULT_THEME: ThemeId = "navy";
export const themeOf = (id: string | undefined): ThemeSpec =>
  (THEMES as Record<string, ThemeSpec | undefined>)[id ?? ""] ?? THEMES[DEFAULT_THEME];

/** `:is([data-mui-color-scheme='a'], …)` for the themes of one family (or
 *  every one that wears one colour-blind bucket). */
const schemesWhere = (pick: (t: ThemeSpec) => boolean) =>
  Object.values(THEMES)
    .filter(pick)
    .map((t) => `[data-mui-color-scheme='${t.scheme}']`)
    .join(", ");

function schemePalette(spec: ThemeSpec) {
  const selectedOpacity = spec.mode === "dark" ? 0.16 : 0.12;
  const tone = (main: string) => (spec.mode === "light" ? { main, light: main } : { main });
  return {
    mode: spec.mode,
    primary:
      spec.mode === "light" ? { main: spec.primary, light: spec.primary } : { main: spec.primary },
    ...(spec.state
      ? {
          // `light` is what the app reads as "this tone as TEXT" (`error.light`
          // on an enemy's name): on a light ground that is the main step itself.
          success: tone(spec.state.success),
          warning: tone(spec.state.warning),
          error: tone(spec.state.error),
        }
      : {}),
    background: spec.background,
    divider: spec.divider,
    action: { selected: alpha(spec.primary, selectedOpacity), selectedOpacity },
    text: spec.text,
  };
}

/** Each colour-blind palette as CSS-variable overrides: every `success.main`
 *  in the app (sx, theme vars) follows; a value read off the JS palette does
 *  not, and none of the good/bad marks does that. One rule per bucket, keyed
 *  on the attribute AND the schemes that wear the bucket, so a theme gets the
 *  variant that reads on its own ground. */
const colorBlindVars = Object.fromEntries(
  Object.entries(COLOR_BLIND).flatMap(([mode, buckets]) =>
    Object.entries(buckets).map(([bucket, set]) => [
      `:root[${COLOR_BLIND_ATTR}='${mode}']:is(${schemesWhere((t) => t.cb === bucket)})`,
      Object.fromEntries(
        Object.entries(set as Tones).flatMap(([tone, hex]) => [
          [`--mui-palette-${tone}-main`, hex],
          [`--mui-palette-${tone}-mainChannel`, hexChannel(hex)],
          [`--mui-palette-${tone}-light`, hex],
          [`--mui-palette-${tone}-dark`, hex],
        ]),
      ),
    ]),
  ),
);

/** A text field's fill (`ThemeSpec.field`), read by `MuiOutlinedInput`. */
const FIELD_FILL_VAR = "--ruestmeister-field-fill";

/** The skin's per-scheme variables (gold molding, scroll thumbs, the running
 *  edge, the manual's pin) — one rule per theme, made from the table. The
 *  navy one is also bare `:root`, so a rasterized subtree with no `<html>`
 *  above it still gets the dark skin. */
const themeSkinVars = () =>
  Object.fromEntries(
    Object.values(THEMES).map((t) => {
      const m = t.mode;
      return [
        t.scheme === "dark"
          ? ":root, :root[data-mui-color-scheme='dark']"
          : `:root[data-mui-color-scheme='${t.scheme}']`,
        {
          [SKIN_VAR.lit]: SKIN.moldingLit[m],
          [SKIN_VAR.title]: SKIN.titleGold[m],
          "--skin-scroll-thumb": alpha(SKIN.moldingLit[m], m === "dark" ? 0.35 : 0.4),
          "--skin-scroll-thumb-hover": alpha(SKIN.moldingLit[m], m === "dark" ? 0.6 : 0.65),
          "--ruestmeister-edge-head": t.primary,
          "--ruestmeister-edge-tail": alpha(t.primary, CONTROLS.runningEdgeTail[m]),
          [MANUAL_PIN_VAR]: MANUAL_PIN_HUE[m],
          [FIELD_FILL_VAR]: t.field ?? "transparent",
        },
      ];
    }),
  );

/** The tritan palette's pins, after the schemes so they win. */
const tritanPinVars = Object.fromEntries(
  (["dark", "light"] as const).map((m) => [
    `:root[${COLOR_BLIND_ATTR}='tritan']:is(${schemesWhere((t) => t.mode === m)})`,
    { [MANUAL_PIN_VAR]: MANUAL_PIN_HUE.tritan[m] },
  ]),
);

/** The local-storage key `index.html` reads (`ground|mode`). */
const GROUND_KEY = "ruestmeister.ground";

/** Apply a theme at once: MUI's mode and scheme both move (the provider
 *  writes the attribute on `<html>` and remembers it in local storage, which
 *  is what paints the right colours on the next start before React runs). */
export function useApplyTheme(): (id: string | undefined) => void {
  const { setMode, setColorScheme } = useColorScheme();
  return useCallback(
    (id) => {
      const t = themeOf(id);
      setColorScheme({ [t.mode]: t.scheme });
      setMode(t.mode);
      // What index.html paints before React mounts. Navy stores nothing: its
      // start-up ground is the one index.html has always had.
      saveStored(
        "machine",
        GROUND_KEY,
        t.scheme === "dark" ? null : `${t.background.default}|${t.mode}`,
      );
    },
    [setMode, setColorScheme],
  );
}

/** Colours drawn as TEXT, a dot or a frame on the page, by theme family: the
 *  hue the app has always used on the dark themes, and a darker step of the
 *  same hue on the light ones, where the bright originals (a pale yellow, a
 *  cyan) vanish. The call sites keep asking a constant for "the ATK colour";
 *  what they get is `var(--ink-…)`, so a theme change needs no re-render.
 *  `themeContrast.test.ts` holds every one of them to its contrast. */
export const INK_VALUES: Record<
  string,
  { dark: string; light: string; dusk?: string; use: "text" | "mark" }
> = {};
function ink(
  name: string,
  dark: string,
  light: string,
  use: "text" | "mark" = "text",
  /** Dusk is a dark ground a step lighter than navy: the few hues that sat
   *  at the edge on navy get a lifted step there. */
  dusk?: string,
): string {
  INK_VALUES[name] = { dark, light, dusk, use };
  return `var(--ink-${name})`;
}
/** The text that sits ON an ink used as a fill (a bar segment): black on the
 *  bright dark-theme inks, white on the darker light-theme ones. */
export const INK_ON = "var(--ink-on)";
/** What a fixed bright colour is mixed with to read as text: `INK_LIFT` is
 *  white on the dark themes (lifting a deep red), black on the light ones;
 *  `INK_KEEP` is how much of a bright colour survives there (all of it on
 *  dark, under half on light, where it must darken to be read). */
export const INK_LIFT = "var(--ink-lift)";
export const INK_KEEP = "var(--ink-keep)";
/** The ink variables, one rule per family; the dark one is bare `:root`, so a
 *  subtree rasterized with no `<html>` above it still has them. */
const inkVars = () => ({
  ":root": {
    "--ink-on": "#000",
    "--ink-lift": "#fff",
    "--ink-keep": "100%",
    ...Object.fromEntries(Object.entries(INK_VALUES).map(([k, v]) => [`--ink-${k}`, v.dark])),
  },
  [`:root:is(${schemesWhere((t) => t.mode === "light")})`]: {
    "--ink-on": "#fff",
    "--ink-lift": "#000",
    "--ink-keep": "45%",
    ...Object.fromEntries(Object.entries(INK_VALUES).map(([k, v]) => [`--ink-${k}`, v.light])),
  },
  [`:root[data-mui-color-scheme='dusk']`]: Object.fromEntries(
    Object.entries(INK_VALUES).flatMap(([k, v]) => (v.dusk ? [[`--ink-${k}`, v.dusk]] : [])),
  ),
});

/**
 * Rarity accents, mirrored from SFC's RARITY_ACCENT_COLORS (same hexes) and
 * keyed by the SSOT rarity names — champ avatars get a border in this color,
 * exactly like SFC's hero cards.
 */
export const RARITY_COLORS: Record<string, string> = {
  Common: ink("r-Common", "#9ca3af", "#6c7586", "mark"),
  Uncommon: ink("r-Uncommon", "#34d399", "#1d8660", "mark"),
  Rare: ink("r-Rare", "#60a5fa", "#0870f2", "mark"),
  Epic: ink("r-Epic", "#7c3aed", "#7c3aed", "mark", "#8b5cf6"),
  Legendary: ink("r-Legendary", "#f9a825", "#a46705", "mark"),
  Mythical: ink("r-Mythical", "#8b0000", "#8b0000", "mark"),
};

/** The items a relic grows with, as words in a hover: Basalt and Starstones
 *  in their art's own colour. */
export const RELIC_ITEM_COLORS = {
  relic: ink("relic", "#ffd54f", "#735700"),
  basalt: ink("basalt", "#ce93d8", "#8a3798"),
  starstone: ink("starstone", "#ff8a65", "#ac2900"),
} as const;

/** Each shard kind's light on the Summons page, keyed by the game's
 *  ShardTypeId names (the Sacred shard is `Legendary`, the Primal one
 *  `Mythical`): the colour its own art glows in. A kind not listed glows in
 *  the skin's gold. */
export const SHARD_COLORS: Record<string, string> = {
  [gameSurface.summons.shardKinds.mystery]: "#5fd38a",
  [gameSurface.summons.shardKinds.ancient]: "#4fb3ff",
  [gameSurface.summons.shardKinds.legendary]: "#ffcf4a",
  [gameSurface.summons.shardKinds.void]: "#b46cff",
  [gameSurface.summons.shardKinds.mythical]: "#ff5a3c",
  // Prism Crystals: near-white, the glow turns through every colour.
  [gameSurface.summons.prism.kind]: "#eef2ff",
  // Cursed Remnants.
  [gameSurface.summons.remnant.kind]: "#ff5fb8",
};

/** Affinity accents (game convention; SFC has none to mirror). */
export const AFFINITY_COLORS: Record<string, string> = {
  Magic: ink("a-Magic", "#42a5f5", "#0b78d0", "mark"),
  Force: ink("a-Force", "#ef5350", "#e81915", "mark"),
  Spirit: ink("a-Spirit", "#66bb6a", "#3b853f", "mark"),
  Void: ink("a-Void", "#ab47bc", "#ab47bc", "mark"),
};

/** The Support role's glyph — the one role with no stat colour of its own
 *  (Attack, Defense and HP wear their stat's). A soft lavender, chosen
 *  to sit apart from both purples already on a champion: Epic's deep
 *  violet frame and Void's orchid emblem. */
export const SUPPORT_ROLE_COLOR = ink("support", "#b39ddb", "#6c43b6");

/** An OR rail in a condition (dashed) — the Support lavender again: the one
 *  hue on the plan board that is neither a truth colour (green / amber) nor
 *  the primary an AND rail runs in. */
export const COND_OR_COLOR = SUPPORT_ROLE_COLOR;

/** A NAMED condition's line, and its tile in the kit sidebar — the skin's
 *  lit gold, so a line that stands for many reads apart from a plain one in
 *  the primary. A CSS var: it follows the colour scheme. */
export const NAMED_COND_COLOR = GOLD_LIT;

/**
 * Stat-NAME colors per optimizer axis (0..7 = HP ATK DEF SPD RES ACC C.RATE
 * C.DMG) — SFC's factory-default substat foreground palette ("use what we have as factory default in the sellfile
 * creator"). Names get tinted; values stay theme-colored.
 */
export const STAT_COLORS: string[] = [
  ink("stat-0", "#8BC34A", "#446321"), // HP
  ink("stat-1", "#FF7043", "#ac2900"), // ATK
  ink("stat-2", "#64B5F6", "#095da1"), // DEF
  ink("stat-3", "#BA68C8", "#8a3798", "text", "#c47bd2"), // SPD
  ink("stat-4", "#FFD54F", "#735700"), // RES
  ink("stat-5", "#2979FF", "#0050d6", "text", "#5b9bff"), // ACC
  ink("stat-6", "#00E5FF", "#006570"), // C.RATE
  ink("stat-7", "#FF80AB", "#b8003e"), // C.DMG
];

/**
 * Anomalous substat NAME colors per anomalous axis (0..7 = PvE⚔ PvP⚔ Boss⚔
 * DNG⚔ PvE🛡 PvP🛡 Boss🛡 DNG🛡) — SFC's measured factory palette (same
 * source as STAT_COLORS): one hue per content mode, the 🛡 (damage-taken
 * reduction) member the lighter of each pair. DNG is deliberately blue-grey,
 * not umber — SFC measured a hue collision with warm selection tints.
 */
export const ANOM_STAT_COLORS: string[] = [
  ink("anom-0", "#4DB6AC", "#1f4b47"), // PvE ⚔  (teal)
  ink("anom-1", "#E57373", "#851919"), // PvP ⚔  (red)
  ink("anom-2", "#B39DDB", "#513289"), // Boss ⚔ (violet)
  ink("anom-3", "#90A4AE", "#38454c"), // DNG ⚔  (blue-grey)
  ink("anom-4", "#B2DFDB", "#29645e"), // PvE 🛡
  ink("anom-5", "#FFCDD2", "#bb0013"), // PvP 🛡
  ink("anom-6", "#D1C4E9", "#6b43b5"), // Boss 🛡
  ink("anom-7", "#CFD8DC", "#4b5e66"), // DNG 🛡
];

/** Stat-name color across the FULL solver axis space (classic 0..7,
 *  anomalous 8..15). */
export function solverAxisColor(axis: number): string {
  return axis < STAT_COLORS.length
    ? STAT_COLORS[axis]
    : (ANOM_STAT_COLORS[axis - STAT_COLORS.length] ?? "#9e9e9e");
}

/** Derived eHP (HP + DEF mitigation) — survival's objective in share bars
 *  and badges; deliberately outside the 8-stat palette. Teal reads as the
 *  fusion of its two inputs, HP green and DEF blue, while staying clear of
 *  C.RATE's electric cyan (far lower luminance and saturation). The old
 *  blue-grey read as *disabled*, exactly wrong for a scored objective. */
export const EHP_COLOR = ink("ehp", "#26A69A", "#17665e");

/** The Damage pseudo-stat (expected skill damage vs the configured enemy) —
 *  like eHP, deliberately outside the 8-stat palette. */
export const DAMAGE_COLOR = ink("damage", "#EF9A9A", "#b31c1c");

/** The same palette keyed by ENGINE stat name (SSOT `artifacts.statKinds`)
 *  — battle surfaces (champ cards, detail panels) speak engine names. */
export const STAT_COLOR_BY_NAME: Record<string, string> = Object.fromEntries(
  Object.entries(gameSurface.artifacts.statKinds as Record<string, string>).map(([id, name]) => [
    name,
    STAT_COLORS[Number(id) - 1],
  ]),
);

/** An effect's colour by its category: a buff green, a debuff red. A
 *  neutral or unknown category has none here; each caller picks its own. */
export const EFFECT_CATEGORY_COLOR: Partial<Record<string, string>> = {
  buff: "success.main",
  debuff: "error.main",
};

/** The star row's three layers, outermost first: gold rank stars, purple
 *  ascension over them, red AWAKENING over that. The nesting is the game's
 *  own rule and holds on live data: awakening
 *  ≤ ascension ≤ rank, so each layer only ever recolours a prefix of the
 *  one before it. */
export const STAR_COLORS = {
  rank: "#fcd34d",
  ascension: "#a855f7",
  awakening: "#ef4444",
} as const;

/** A SOUL's look on the Souls view: the champion's
 *  face in a round, ghost-blue frame edged in her rarity, so a soul and a
 *  copy of her read side by side and the round frame tells them apart. A
 *  full (6★) soul wears a thicker frame and a red glow; the stars a soul
 *  lacks are drawn hollow, so a 5★ reads "5 of 6". */
export const SOUL_LOOK = {
  ground: "#0d1a2a",
  round: "50%",
  /** The frame round a soul ticked in the game's Soul Collection, past the
   *  face (px): its stars above, half the gap to the next soul beside. */
  tickedInset: { top: -9, left: -4, right: -4, bottom: -4 },
  glow: "0 0 6px 1px rgba(110,190,255,.45), inset 0 0 8px rgba(110,190,255,.6)",
  maxGlow: "0 0 8px 2px rgba(239,68,68,.55), inset 0 0 8px rgba(110,190,255,.6)",
  face: "saturate(.35) brightness(.95) sepia(.2) hue-rotate(170deg)",
  faceOpacity: 0.85,
  ring: 1,
  maxRing: 2,
  hollow: "#56606e",
  /** The name strip heading each line. */
  strip: "rgba(204,214,224,.06)",
  /** The line under each line, and the souls/copies divider. */
  rule: "1px solid rgba(95,80,41,.35)",
} as const;

/** The ONE accent for a THEORYCRAFTED value — a number the run assumed rather
 *  than one the piece really has (a swapped ascension, a glyph floor). The
 *  app's own primary: gold is the molding everywhere, so a warning-toned
 *  "changed" cue read as chrome. Not gold, not the
 *  purple ascension / green glyph / red mythical the card already speaks. */
export const THEORYCRAFT_COLOR = "primary.main";

/** The frame of a PROTECTED buff or debuff — one no skill of the other side
 *  can take off. The game's own yellow border, so the board reads like the
 *  game; it replaces the buff green / debuff red the frame wears otherwise. */
export const PROTECTED_EFFECT_COLOR = "#f5c400";

/** What the battle card draws ON game art: a skill's cooldown, a counter, the
 *  chip over the effects. The art looks the same in every theme, so these
 *  keep a dark ground and light text of their own, never the card's. */
export const ON_ART = {
  /** A skill that waits or is blocked: its art darkened, in its own shape. */
  dim: "brightness(0.25)",
  /** The plain dark ground of a plate or a chip on the art. */
  ground: "#0b0d12",
  text: "#eef2f6",
  /** The cooldown's number, the game's own orange. */
  cooldown: "#ffa726",
  /** A counter at its end: filled, so the cue is not the colour alone. */
  full: "#f5c400",
  fullText: "#1b1606",
  /** A plate's faint edge, so it stands off dark art. */
  rim: "rgba(255, 255, 255, 0.25)",
} as const;

/**
 * Tag accents are NOT a theme token: they are per-account data the user
 * edits with the color picker, so they live in the account's own tags
 * model. Read `tagOf(data.tags, id).color`; the seed palette a fresh
 * account starts from is `DEFAULT_TAG_COLORS` in optimizer/model.ts.
 */

/** MUI's spacing base (px per unit) — the theme below keeps the default, and
 *  a token whose value is derived from a spacing unit converts through this
 *  rather than writing 8 out. */
const SPACING_PX = 8;

/** A scroll box at the page's foot, while it scrolls (`rmScrollFoot`). */
const PAGE_END_GAP = { paddingBottom: "var(--rm-end, 0px)" };
/** Status-dot diameter (px) — hoisted so tokens derived from it (the gear
 *  card's tag rail) compute rather than restate the number. */
const DOT_SIZE = 8;
/** Gear-card padding (spacing units) — hoisted for the same reason. */
const GEAR_CARD_PAD = 1.5;
/** The card masonry's column width (px) and the gap between its columns
 *  (spacing units) — hoisted so `cardGrid.sheetMaxW` can DERIVE the
 *  two-column cap from them instead of restating both as literals. Both are
 *  re-exported below as `cardGrid.minW` / `gap.section`, which is what call
 *  sites read. */
const CARD_GRID_MIN_W = 430;
const CARD_GRID_GAP = 1.5;
/** The sellfile rule caption's line box (px) — hoisted because its reserved
 *  HEIGHT and its line-height are the same number by construction, and a
 *  caption whose text box differed from its slot would sit off-centre. */
const SFC_RULE_H = 16;
/** The portrait-grid CELL (px) — square, and the Teams member tile's width
 *  too (it is the same cell with one extra line). Hoisted so both token
 *  groups read one number; see `champGrid.cell` for how it is derived. */
const CHAMP_GRID_CELL = 116;
/** The same cell's WIDTH — see `champGrid.cellW` for why it is not the
 *  height. Hoisted for the same reason: the Teams member tile is this cell
 *  plus a line, so both token groups must read one number. */
const CHAMP_GRID_CELL_W = 88;
/** The gap between those cells — read by `slots.subjectDialog`, which is
 *  declared above `champGrid` and so cannot reach it through CONTROLS. */
const CHAMP_GRID_GAP = 8;
/** MUI DialogContent's own horizontal padding, and the scrollbar lane —
 *  read by `slots.subjectDialog`, which is declared before the keys that
 *  otherwise carry them. */
const DIALOG_BODY_PAD = 24;
const WIDEST_SCROLLBAR = 17;
/** The framed scroll box's hairline, both sides. */
const HAIRLINE = 1;
/** 3×3 gear-map geometry — hoisted so the map's total height DERIVES from
 *  the cell/gap/star tokens instead of restating them (a reserved row height
 *  that drifts from the rendered map makes scrollbars lie). */
const GEAR_MINI_CELL = 36;
const GEAR_MINI_GAP = 0.5;
const GEAR_MINI_STAR_PAD = 6;
/** A `StatusMark`'s box (px). Hoisted because the run band's footnote line
 *  must reserve at least this: the line was sized to its hint text, and the
 *  theorycraft mark beside it was two pixels taller, so the band grew when
 *  the mark appeared. */
const STATUS_MARK = 22;

/** The champion / team picker's slot in a page's top bar (px) — also what
 *  the run rail's width is built from, so the two stay aligned. */
const CHAMPION_PICKER_W = 240;

/** The rule an AND / OR joint trails beside its word (px) — also how long a
 *  skill priority line's bright rule ends are (`plans.ruleCap`), so the two read as
 *  the same mark. */
const JOINT_RULE = 96;

/** Where a floating label rests (px from the field's top): centred in the
 *  one control height, on MUI's 23px label line. */
const FIELD_LABEL_REST_Y = 4;

/**
 * Control-vocabulary geometry — the ONE place for
 * control sizes outside MUI's own defaults. Interactive = Button/ToggleButton
 * (one 30px height, theme radius); read-only = StatusBadge (24px) /
 * CountBadge (18px), square-ish corners so they can't be mistaken for
 * buttons. `slots` are the reserved fixed widths that keep rows from
 * shifting when state appears — reference them by name, never repeat the
 * number at a call site.
 */
export const CONTROLS = {
  /** The responsive layout (`responsive.tsx`): the icon rail,
   *  a phone's bottom bar and its sheets, and the touch target every control
   *  reaches in the phone class (`TOUCH_ATTR` below). */
  layout: {
    railW: 56,
    railItemH: 40,
    touch: 44,
    /** A press held this long shows a pressable anchor's plate (ms). */
    holdMs: 500,
    /** A rail row's label track: its value starts here (px). */
    railLabelW: 112,
    /** A sheet narrower than this stacks each row's parts (px). */
    stackW: 560,
    /** A glyph floor's row on one line at full track (`bandedSlider.width`),
     *  and the track it takes below that. */
    glyphRowW: 470,
    /** A wide table's name column: the most it takes before its words give
     *  way (px). */
    nameColMaxW: 260,
    glyphTrackW: 96,
    bottomNavH: 64,
    sheetRadius: 1.5,
    sheetMaxH: "85vh",
    sideSheetW: 420,
    /** The Relics page's rail: its least width and its share of the page
     *  (%), never past `runRail`; a page narrower than `relicRailPage`
     *  shows one column, the rail as a sheet or under the body (px). The
     *  least holds "How to pay" beside a scroll bar. */
    relicRailMin: 280,
    relicRailShare: 24,
    relicRailPage: 900,
    /** A gemstone kind's card in its grid, least width (px). */
    gemCardMin: 360,
    /** The scroll margin a section heading keeps under the sticky strip. */
    anchorMargin: 120,
    /** The phone bottom bar's labels: never wider than a fifth of 360 px. */
    bottomNavItemMinW: 56,
    /** A phone's champion row: portrait and its key figures. */
    phoneRowFace: 44,
    /** The Enemies table's kind picker: its longest kind whole (px). */
    enemyKindW: 168,
    /** A phone's page padding: above its first line, and at its sides (px). */
    phonePageTop: 8,
    phonePageX: 12,
    /** A card that holds a short form and nothing else: as wide as its
     *  fields read, not the page's width (px). */
    formCardW: 640,
    /** An arena battle's two teams side by side, "Against" between them:
     *  the room they need on one line (px). */
    arenaVsRowW: 500,
    /** A battle list's row (`battleRowGrid`): narrower than
     *  this, its length goes under its middle; narrower than the second,
     *  its lead (faces, our team) takes a line of its own too. The first
     *  keeps the enemy's name readable beside the chance: a 1280 window's
     *  list (about 620) fell under it with its name squeezed to nothing. */
    battleVsW: 720,
    battleVsStackW: 420,
    /** Narrower than this, a battle row drops both powers and
     *  keeps the chance; narrower than `battleVsW`, the chance too — the
     *  detail card keeps them. */
    battleFactsW: 760,
    /** A phone's field row: the label's own room before a control beside
     *  it goes under it instead (px). */
    phoneLabelW: 110,
    /** …the Optimizer's Stats rows as cards: a short figure or a field. */
    statsStackCellW: 104,
    /** A build's figure on a phone card, two to a line. */
    resultsStackCellW: 120,
    /** Home's resource tile and resource section: least widths (px). */
    resourceTileW: 76,
    resourceSectionW: 480,
    /** A tab's side padding (theme spacing): one for every tab, and the
     *  phone's tighter one, so four short tabs fit 360 px. */
    tabPadX: 2,
    tabPadXTouch: 1.25,
    /** A tab not yet measured, and the room "More" keeps (px). */
    tabGuessW: 120,
    /** Between the tabs and the trailing verbs when they share a line. */
    stripGap: 8,
    /** A sheet's room around the rail it shows (px). */
    sheetPad: 48,
    /** A stacked pick row narrower than this (px) puts its result and time
     *  on a line of their own, under both face strips. */
    stackRowsW: 340,
    /** A battle plan narrower than this stacks its kits above the skill
     *  priorities (px): the rail and a skill priority's row side by side. */
    planStackW: 640,
    /** The folded-open kits strip's tallest (px), so the plan stays in view. */
    kitsMaxH: 320,
    /** Between two cards of a board, either way (px). */
    get boardGap() {
      return CARD_GRID_GAP * SPACING_PX;
    },
  },
  /** The one control height (px) — every Button, ToggleButton, IconButton
   *  and single-line field. The subject pickers (`champPickerHeight`) are
   *  the only taller control; in-row actions (`actionGlyph`) the only
   *  smaller one. The theme applies it; a call site never restates it. */
  buttonHeight: 30,
  /** A dialog FOOTER's reserved height. Tall enough for the tallest thing a
   *  footer carries — a toggle group sits higher than a bare button — so a
   *  dialog whose tabs put different controls there keeps one size. */
  footerRow: 55,
  /** The filter bar's chip band is EXACTLY this tall, always — one row of
   *  buttons (`buttonHeight`). Chips wrap freely inside it and the band
   *  scrolls; it never grows. Growing is what moved the collection: a wrapped
   *  chip pushed the whole list down a row, so adding a filter nudged
   *  everything under it. A FIXED band is the same
   *  rule the champion card follows — reserved height, so layout never
   *  shifts — and it costs nothing here, because the chips are a record of
   *  the filter, not something you read top-to-bottom. */
  filterBarHeight: 30,
  /** StatusBadge height (px). */
  statusHeight: 24,
  /** CountBadge / gate-badge height (px). */
  microHeight: 18,
  /** Badge corner radius as a multiple of the theme radius (8px → 6px). */
  badgeRadius: 0.75,
  /** Micro-badge corner radius (8px → 4px). */
  microRadius: 0.5,
  /** Hairline border width (px) on chips/badges/frames. */
  hairline: 1,
  /** The keyboard CURSOR ring (px) on a list row or grid cell — the one
   *  focus mark for virtualized collections, where the row itself cannot
   *  hold focus (it unmounts as it scrolls out) so the scroller does and
   *  paints this on the row the cursor is on. Inset by its own width so it
   *  never grows the row. */
  focusRing: 2,
  /** A typed number in a rail row (Times, Stop after losses) (px). */
  runNumberW: 72,
  /** Where a menu row's words start (the row's padding plus its icon's
   *  slot, px): what sits under a row, lined up with its words. */
  menuTextInset: 52,
  /** The least a run's "Last tries" list keeps before the rail scrolls
   *  instead (px): it fills what is left of the rail and scrolls itself. */
  triesListMinH: 160,
  /** The widest a "Last tries" goal rule's hover card grows (px): a rule
   *  line wraps there rather than running across the screen. */
  goalCardMaxW: 360,
  /** The column a goal rule's AND / OR stands in on that card (px), so the
   *  conditions after it line up. */
  goalCardOpW: 28,
  /** The time bar of the "trying better moves" line (px). */
  searchBarW: 96,
  /** The turn and skill-cast tracks of the Record card's "Now trying" (in
   *  tabular digits): wide enough for "turn 1000" and "12 of 12", so a
   *  number that gains a digit moves nothing beside it. */
  searchNowTurnW: "9ch",
  searchNowCastW: "8ch",
  /** The floor of a stat's figure on the Record card (tabular digits): a
   *  count that gains a digit leaves its glyph where it was. */
  statFigureW: "4ch",
  /** The tracks of the Farm page's run strip beside its tabs (tabular
   *  digits): "Battle 99 of ≈999", "≈99h 59m left", "9,999 sold"; a long farm name is cut, whole on hover. A
   *  number that changes, or an estimate that comes after the first battle,
   *  moves nothing beside it. */
  farmStrip: { nameMaxW: "18ch", battleW: "16ch", leftW: "12ch", soldW: "9ch" },
  /** The widest a pick-list row with a sentence under its name grows (px):
   *  the sentence wraps to a few lines instead. */
  choiceLeadW: 380,
  /** Perfect-circle radius (round badges). */
  circle: "50%",
  /** The half-way offset of a `translate(-50%)` centering pair — an element
   *  pinned to the middle of its container by `left`/`top` rather than by
   *  layout. Named apart from [`circle`] despite the same current value:
   *  they are different ideas, and a radius that stopped being a circle
   *  would silently un-center every one of these. */
  center: "50%",
  /** "Fill the track/parent" — for grid children that must occupy their whole
   *  reserved row rather than shrink to their text height. */
  fill: "100%",
  /** Selected-toggle surfaces, as alpha on the primary channel. A restrained
   *  tint plus a half-strength border: the primary-colored LABEL is what
   *  states the selection, so the fill and frame only have to back it up —
   *  at full strength all three together read as too bright. */
  selectedFill: 0.1,
  selectedFillHover: 0.16,
  selectedBorder: 0.45,
  /** The plate under a VIEW FLAG that is on (`FlagTile`): with no frame to
   *  carry the state, it is a step stronger than a selected toggle's tint. */
  flagLitFill: 0.16,
  flagLitFillHover: 0.24,
  /** Fill of a DISABLED primary button (alpha on the primary channel) — the
   *  shape stays readable while clearly not pressable. */
  primaryDisabledFill: 0.25,
  /** The TAIL of the running entry's travelling edge (`runningEdge`,
   *  motion.ts): the primary hue at the alpha its arc fades out through, and
   *  the strength the whole ring rests at under reduced motion. One token per
   *  scheme, so retuning the falloff is one edit and the two schemes cannot
   *  drift apart. Light needs a touch more to hold against a pale card. */
  runningEdgeTail: { dark: 0.15, light: 0.18 },
  /** A disabled TOGGLE — an option out of reach under the other filters.
   *  Rides beside the greyscale the theme applies: on its own, dimming reads
   *  as "slightly different", which is what hid the state on set tiles (art)
   *  and stat toggles (coloured labels) alike. */
  tileDisabledOpacity: 0.4,
  /** An UNPICKED mastery node, in a tree where the picked ones must read
   *  at a glance: sunk well below
   *  `tileDisabledOpacity` and fully greyed, lifted on hover without ever
   *  looking picked — only the ring says that. */
  masteryUnpicked: { opacity: 0.25, hoverOpacity: 0.7, grayscale: 1, hoverGrayscale: 0.3 },
  /** Content that is THERE but not in play right now — a read-only card
   *  body, a book level not yet booked. The same strength as
   *  `hiddenRowOpacity`, so "not in play" reads the same everywhere. */
  dimmedOpacity: 0.6,
  /** Status-dot diameter (px) in badges and header buttons. */
  dotSize: DOT_SIZE,
  /** The room a mark under a face hangs in (px): a dot, or a glyph as tall
   *  as this (a Live Arena leader's star, a ban sign). */
  faceMark: 12,
  /** A glyph set INSIDE a line of text (the power glove): sized to the
   *  text and dropped onto its baseline, so it reads as part of the line. */
  inlineGlyph: { fontSize: "1.15em", verticalAlign: "-0.2em" },
  /** The AFFINITY emblem tagged on a portrait corner (px). Bigger than the
   *  dot it replaces: the dot only had to be a colour, while the emblem has a
   *  shape to read, and the game draws it about this size against an avatar
   *  too. Also the size of the emblem beside a name, so a champion's affinity
   *  is one size wherever it appears. */
  affinityEmblem: 14,
  /** Which COPY of a champion a portrait is (`copyBadge.tsx`): a chip on its
   *  bottom-right corner, a share of the portrait held between two sizes (px). */
  copyBadge: { share: 0.4, min: 11, max: 19, out: 4, pad: 2, font: 0.72, line: 1 },
  /** The champion portrait's BOTTOM ROW — affinity, blessing, relic, left to
   *  right, the game's own order and its own treatment (see a real champion
   *  card: each mark sits on an opaque dark chip, which is what lets a small
   *  glyph read against arbitrary artwork).
   *
   *  The game puts the LEVEL where we put the relic; we carry a relic instead,
   *  so the two ends are styled alike — same chip, same size — and the row
   *  reads as one band rather than three unrelated stickers. */
  champBadgeRow: {
    /** Chip inset around a mark (px). */
    pad: 1.5,
    /** Gap between chips (px) — tight, so the row reads as one band. */
    gap: 1.5,
    /** How far the row hangs below the portrait's bottom edge, as a FRACTION
     *  of a chip's own height. A fraction rather than a fixed px so the row
     *  keeps the same relationship to the art at every portrait size — the
     *  grid's 18px marks drop further than a table row's 12px ones, which is
     *  what makes both read alike. Raised from 0.3
     *  ("a bit more down"): at 0.45 a chip clears the artwork by nearly half
     *  its height and reads as a band UNDER the portrait rather than one
     *  sitting on its bottom edge. */
    dropFrac: 0.45,
    /** A SMALL portrait's mark (px) — the table row, where three chips share a
     *  37px avatar box. Sized to be READ rather than merely present ("too tiny" at 9): three of these run 42px, so the band
     *  overhangs the portrait by ~2.5px each side. That is deliberate and
     *  safe — the name sits `spacing={1}` (8px) away, so the overhang lands in
     *  the gap and never touches the text. */
    markSmall: 12,
    /** A face strip's lone affinity mark (the Farm page): one chip on a
     *  34px face, small enough to leave the face readable ("too big" at 14). */
    markStrip: 10,
    /** That size's inset — a small chip needs a tighter frame, or the border
     *  and padding eat the art they are supposed to set off. */
    padSmall: 0.5,
    /** Chip ground and its border. Dark and OPAQUE (never a wash): the marks
     *  are small and sit over artwork of any colour. */
    bg: "rgba(12,14,18,0.92)",
    border: "1px solid rgba(255,255,255,0.22)",
  },
  /** A row the user has PUT AWAY (a hidden tag, a hidden preset), shown
   *  where hidden things are managed: legible, visibly not in play. One value
   *  so "hidden" looks the same wherever it is offered. */
  hiddenRowOpacity: 0.6,
  /** A tile a SEARCH did not match, on a wall that dims rather than reflows
   *  (the Sets tab). Deeper than `hiddenRowOpacity` — this is a momentary "not
   *  this one" while you type, not a lasting state — but still legible, since
   *  the wall's whole point is that the tiles keep their places. A card a
   *  page search misses (`usePageSearch`) steps back the same way. */
  searchMissOpacity: 0.3,
  /** A page's own search box beside its toolbar buttons (Settings): fixed,
   *  so typing never moves the buttons beside it. */
  pageSearchW: 240,
  /** A shipped doc's search count ("12 of 140", "Nothing found") beside its
   *  box (`DocMarkdown`): reserved, so the Previous / Next glyphs after it
   *  never move while the count changes length. */
  docFindCountW: 104,
  /** A stat row's Min or Max field, a number in it or a team-mate's
   *  portrait and margin (F16): one width, so a field that changes what it
   *  holds never moves its row. */
  limitFieldW: 88,
  /** An ITEM inside a multi-item cell (one of her sets, one aura clause, one
   *  tag) that the active filter on that column did not ask for, while its
   *  neighbours did. Lighter than `searchMissOpacity`: the row itself IS a
   *  match — this only says which part of the cell earned it — and the
   *  column's sort reads the lit items alone. */
  unmatchedItemOpacity: 0.45,
  /** Content being REFETCHED, held at its old size while the new value lands
   *  (`PendingShell`). Legible enough to keep reading, plainly not current —
   *  the alternative was unmounting it, which re-laid the whole tab out. */
  pendingOpacity: 0.55,
  /** Its fade, long enough to read as a state change rather than a flicker
   *  on the fast fetches (a warm cache answers in well under this). */
  pendingFadeMs: 160,
  /** How long a refetch runs before its content starts to dim at all. Most
   *  answers land inside it, and content that dims and comes back for a
   *  fetch that never needed it reads as the screen rebuilding itself. */
  pendingDelayMs: 250,
  /** How long a page still reading its data stays blank before `PageLoading`
   *  shows its spinner: a fast read paints straight into the finished page. */
  pageLoadingDelayMs: 500,
  /** The longest a page waits for a read of the live game (`useLaidOut`). */
  pageWaitMs: 1000,
  /** Micro text (px): CountBadge, gate badges, icon-badge labels. */
  microFont: 10,
  /** Selected only: the ring a leaving row wears, and how far it dims. */
  leavingRing: 16,
  leavingOpacity: 0.55,
  /** App-wide scrollbar metrics (px) — slim, quiet at rest (the thumb fades
   *  in on hover; colors are the --skin-scroll-thumb vars per scheme). The
   *  `inset` is a transparent border on the thumb, so the painted bar is
   *  narrower than the gutter it sits in. */
  scrollbar: { size: 10, inset: 2 },
  /** Number-field spinner: the up/down stepper is SHOWN on every number field
   *  (browser defaults had some fields with arrows and
   *  some without) and wears the skin instead of the browser's chrome. Width
   *  of the stepper column and the glyph inside it (px). `bleed` is the gap
   *  LEFT between the arrows and the field's frame after the input's own
   *  horizontal padding is cancelled out. */
  spinner: { width: 16, glyph: 7, bleed: 4 },
  /** Text-input horizontal padding (px). Pinned here because the number-field
   *  stepper has to cancel it to sit flush at the frame; leaving it to MUI's
   *  default would let the two drift apart on a version bump. */
  inputPadX: 14,
  /** The one field TEXT size. A select paints its value into a div rather than
   *  an `<input>`, so it has to restate this to stand exactly as tall as the
   *  text field beside it — two rules, therefore one token, or the next size
   *  change silently puts selects back out of pitch. */
  fieldFontSize: "0.85rem",
  /** Spacing conventions in theme-spacing units (×8px) — use through the
   *  layout primitives in components.tsx (Toolbar, WrapRow), not ad hoc. */
  /** What a list fitted to the window's bottom (`FitScroll`) under a
   *  `cap` list keeps free for itself. */
  fitScrollMin: 280,
  /** The least room a fitted list beside other cards scrolls in (about two
   *  rows). With less, it starts at the fold: it grows, and the box around
   *  it scrolls — never a box in a box. */
  fitScrollFloor: 96,
  /** How far a stat column's name (`StatGrid` heads) steps back from the
   *  quiet text colour — a caption, not a value. */
  statHeadOpacity: 0.6,
  /** The Index page's Souls view: one line per champion, her name strip over
   *  her souls and her copies. */
  souls: {
    /** A whole line: the air above the name, the name strip, the icon row
     *  (the table's own row height) — the same for five copies or none. */
    line: 84,
    /** Above the name, never between the name and its icons: a name reads
     *  with the icons UNDER it, not the ones above. */
    air: 12,
    nameStrip: 20,
    /** Souls drawn before "+N" — the track is this wide, so every line's
     *  copies start at the same place. */
    shown: 4,
    /** Copies drawn before "+N". */
    copiesShown: 10,
    /** The souls track (px): `shown` faces in their frames and the gaps. */
    track: 190,
    /** The column between souls and copies: the "probably extra" marker. */
    mark: 24,
    markIcon: 16,
    /** The faces' width as grid cells (px): a frame plus the stars' overhang. */
    cell: 40,
  },
  gap: {
    /** Control rows / toolbars: between controls, and between wrapped rows. */
    toolbar: 1,
    /** Dense wrapping rows of badges/toggles. */
    wrap: 0.5,
    /** Between GROUPS of options under one label (a bit more than the wrap gap
     *  between rows within one), so the groups read as groups. */
    group: 1,
    /** Between stacked page sections/cards — and the card masonry's own
     *  column gap, which is why `cardGrid.sheetMaxW` derives from it. */
    section: CARD_GRID_GAP,
  },
  /** The search-tree window (dev builds, `src/searchTree/`): the outline's
   *  tracks (cast | turn | dealt | line | past the depth | worth | end), the
   *  indent per cast deeper, the open/close glyph's slot, the side panel
   *  comparing two lines, and how far Ctrl + wheel zooms. */
  searchTree: {
    grid: "minmax(440px, 1fr) 56px 110px 120px 110px 130px 150px",
    indent: 18,
    caretW: 28,
    sideW: 340,
    height: "100vh",
    fit: "fit-content",
    zoom: { min: 0.4, max: 2, step: 1.1 },
  },
  /** Padding steps (spacing units) — the ladder for what a BOX carries
   *  inside its frame; gaps BETWEEN siblings use `gap` above. */
  pad: {
    tight: 0.5,
    dense: 0.75,
    box: 1,
    roomy: 1.5,
    page: 2,
  },
  /** Inline field widths (px), picked by CONTENT CLASS — a call site names
   *  what the field holds, never a bespoke number (D0 burn-down:
   *  16 distinct widths app-wide said nothing about why). */
  fieldW: {
    /** Tiny numerics: repeat counts, star gates. */
    count: 70,
    /** Short numbers with a unit (energy floor, minutes, HP %). */
    num: 90,
    /** Compact enums (result policy, order). */
    enum: 110,
    /** Short selects / free-text names. */
    short: 130,
    /** Mode/stage dropdowns. */
    mode: 150,
    /** Name-length selects (plan, preset). */
    name: 170,
    /** Champion/skill pickers. */
    pick: 190,
    /** Wide pickers (teams, saved configs). */
    wide: 220,
    /** The widest row fields (queue task picker). */
    xwide: 240,
    /** The battle on screen in the Battle bar: one width whatever the
     *  place, so a short name never moves the bar (`FightPick`). */
    fight: 320,
  },
  /** Tab strip: one height for the strip and its tabs (px) — the MuiTabs /
   *  MuiTab overrides read it; call sites never restate it. */
  tabHeight: 36,
  /** Action-icon glyph font (px) inside small IconButtons (reorder arrows,
   *  delete) — was 14 or 15 depending on the page. */
  actionGlyph: 14,
  /** A menu row's icon (px), with or without a detail line: the MuiMenuItem
   *  override applies it; a call site never restates it. */
  menuGlyph: 20,
  /** Thin progress strips (Home sync, queue run): height (px). */
  progressBar: { h: 5 },
  /** A pane SPLITTER (`PaneSplitter`): the boundary between a side list and
   *  the page beside it. `gap` is the room it takes while the list is open
   *  (px) - folded it takes none; `w` the invisible grab strip laid over the
   *  boundary; `tab` × `tabH` the folded list's chevron tab, the only thing
   *  ever drawn — narrower than the page padding it stands in; `travel` how far a pointer
   *  moves before a press of the grip has become a drag; `step` what one
   *  arrow key moves it by. */
  splitter: { gap: 16, w: 14, tab: 14, tabH: 44, travel: 3, step: 16 },
  /** The app shell's left nav: column width, icon slot, gap under an item,
   *  and the masthead's height — which is ALSO the app bar's, so the rule
   *  under both runs unbroken across the window.
   *  Pinning it here is what keeps the two from drifting apart as their
   *  contents change. */
  /** `slideMs` is how long the auto-hidden nav takes to fly in or out, and
   *  `closeDelayMs` how long it waits before closing when the pointer leaves
   *  — the app name and the nav are two elements with a gap between them, and
   *  the pointer crosses that gap on the way, so a leave has to be given a
   *  moment to turn out to be an arrival. */
  nav: {
    width: 180,
    iconSlot: 32,
    itemGap: 0.25,
    headerH: 48,
    slideMs: 180,
    closeDelayMs: 220,
    /** The rail's resource figures: two to a row,
     *  each a game picture beside its short figure ("91.7M"). */
    resourceCols: 2,
    resourceIcon: 20,
  },
  /** The Optimizer's run-queue card: member-avatar size and the member rows'
   *  own indent. NO scroll cap: the rail is the column
   *  that scrolls, and a second scroller inside it put two gold thumbs in one
   *  220px lane. `quietOpacity` is the ONE dimming a settled row gets — done,
   *  skipped or failed, entry header and team member alike, so a finished team
   *  never renders brighter inside than out. */
  queueRail: {
    /** An entry's portrait, and the live block's. */
    avatar: 24,
    /** A member's portrait — one step smaller, it rides a one-line row. */
    memberAvatar: 20,
    /** Every state mark: an entry's, a member's, the live subject's. Smaller
     *  than a row control's `small`: it is a state a glance collects, not a
     *  press aimed at. */
    markSize: "0.95rem",
    /** The tick's own padding — tighter than a stock checkbox so it sits in
     *  a row line without growing it. */
    tickPad: 0.25,
    /** An entry's two lines each reserve this: the name line and the status
     *  line hold a `small` IconButton / a Button, and never move. */
    rowLine: 30,
    /** The status line's left inset — under the portrait, clear of the tick.
     *  Spacing units. */
    statusIndent: 4.25,
    /** The run-order number on a member row (px): right-aligned, in the gutter
     *  the old member indent left empty (20px: this plus one gap). */
    numW: 16,
    /** A member row's reserved height: its contents change as the run moves
     *  through it (a mark, a gain), and without a floor every swap moved the
     *  rows below it. Sized to the tallest thing it holds, the tick. */
    memberRowHeight: 30,
    /** The gain lane, reserved whether or not there is a gain (px). */
    gainW: 56,
    quietOpacity: 0.62,
    /** The LIVE BLOCK's lines: every line of the queue card's now-playing
     *  readout is reserved at one of these two heights whether or not it has
     *  something to say, so the block is the same size for a single, a team,
     *  a stack, paused or stopped. The reading line holds the promoted
     *  `reading` role and is the taller. */
    nowLine: "1.25rem",
    nowReadingLine: "1.75rem",
    /** The metamorph-form square glued to a team-bar member chip. Smaller
     *  than the subject bar's (`slots.optimizerForm`): it rides beside a
     *  one-line chip, not a two-line champion picker. */
    formButton: 32,
  },
  /** How many portraits a row's strip DRAWS. A fight can field more (a
   *  six-member team plus its champion), and the rest become a "+N" mark
   *  rather than more faces: past about four the portraits stop being
   *  recognisable as individuals and the name — the part being read — is
   *  what pays for them. */
  historyFaceCount: 6,
  /** The width a row's champion faces RESERVE, whether it carries one or the
   *  full strip.
   *
   *  DERIVED, never typed: `ChampAvatar` draws at `size + faceFramePx` (the
   *  rarity frame), so the strip is six whole faces with the wrap gap between them
   *  — never overlapped. The
   *  number used to be written out as 104 "= 24 + 5*16" while `avatar.default`
   *  had moved to 30 — a six-face strip actually spans 170 and overflowed its
   *  own cell by 66px, which is the clipping into the name that reached a
   *  user. A width that computes cannot drift from the
   *  avatar it reserves room for.
   *
   *  Stated rather than left to the faces, because a menu mixes row sizes: a
   *  five-champion arena team above a single-champion campaign fight let the
   *  narrow row's outcome and name start 80px left of the wide one's, and
   *  nothing in the list lined up. Reserving it
   *  makes every column begin at one x, and a short row simply leaves the
   *  tail of its strip empty. */
  get historyFaceStrip() {
    return this.faceStripW(this.historyFaceCount);
  },
  /** What `ChampAvatar`'s rarity frame adds to a portrait's size (px). */
  faceFramePx: 5,
  /** The room `n` faces of `size` take APART — at least one, at most
   *  `historyFaceCount`, the wrap gap between them. The one formula a
   *  reserved strip and a team button's strip are both sized by. */
  faceStripW(n: number, size?: number) {
    const k = Math.max(1, Math.min(n, this.historyFaceCount));
    return k * ((size ?? this.avatar.pickRow) + this.faceFramePx) + (k - 1) * this.faceGapPx;
  },
  /** THE BATTLE PAGE'S RUN RAIL: wide enough for its Team row to show a
   *  whole team of six — the strip, a name's floor of
   *  120, and 80 for the caret, the button's and the card's padding. */
  get battleRail() {
    return this.historyFaceStrip + 120 + 80;
  },
  /** The gap between a strip's faces, in px — what `historyFaceStrip`
   *  reserves and what a strip that measures its room (`FitFaceStrip`) spends. */
  get faceGapPx() {
    return this.gap.wrap * SPACING_PX;
  },
  /** A strip squeezed into its cell OVERLAPS its faces, down to this share
   *  of each face still showing; past that the rest become the "+N". A third
   *  lets a whole team of six fit a leg card's narrowest tile. */
  faceFitMinShow: 1 / 3,
  /** The least room ONE step of a squeezed strip may take: a face shown
   *  down to `faceFitMinShow`. What `FitFaceStrip` overlaps by and what
   *  `faceFitMinW` reserves are this one number. */
  faceFitStep(size?: number) {
    return this.faceStripW(1, size) * this.faceFitMinShow;
  },
  /** The least width a `FitFaceStrip` of `n` faces needs for EVERY face to
   *  show — overlapped down to `faceFitMinShow`, but no "+N". Capped at
   *  `historyFaceCount` like the strip itself, and rounded up to a whole
   *  pixel, because the strip measures its cell in whole pixels. */
  faceFitMinW(n: number, size?: number) {
    const k = Math.max(1, Math.min(n, this.historyFaceCount));
    return Math.ceil(this.faceStripW(1, size) + (k - 1) * this.faceFitStep(size));
  },
  /** The least width `teams` strips of `n` faces each need SIDE BY SIDE,
   *  `gap` spacing units apart, for every face to show (`faceFitMinW`).
   *  Below it a Tag Team defence stacks one team per line instead. */
  teamsInLineMinW(teams: number, n: number, gap: number, size?: number) {
    return teams * this.faceFitMinW(n, size) + (teams - 1) * gap * SPACING_PX;
  },
  /** How many OPPONENT portraits a fight row draws before the rest become a
   *  "+N". FIVE — a whole arena side, and the most that fits the name column
   *  the strip shares with the title above it (`pickRow.nameMin` is 200 and
   *  five span 171).
   *
   *  It was seven, sized against the free line rather than against a reserved
   *  track. Reserving the track (`enemyFaceStrip`) is what stops
   *  the icons reading as ragged, and a track wide enough for seven would
   *  have widened the whole menu — the opposite of what was asked for in the
   *  same breath ("wasteful with the screen estate"). A row with more says
   *  "+N" and names the rest on the chip's hover, exactly as the team strip
   *  has always done. */
  enemyFaceCount: 5,
  /** The width the OPPONENT strip reserves on a fight row's detail line.
   *
   *  The ally strip has had one (`historyFaceStrip`); the
   *  opponents never did, so their block was as wide as the row happened to
   *  have enemies and the icons read as ragged down the list
   *  ("the zigzag of the icons sucks"). The champions' own stagger
   *  is wanted and is the ally strip's right-alignment; this is the line
   *  BELOW them, where nothing was holding a column at all.
   *
   *  DERIVED the same way: a whole face plus the wrap gap per portrait. */
  get enemyFaceStrip() {
    return this.faceStripW(this.enemyFaceCount, this.avatar.pickRowEnemy);
  },
  /** The least a card of BATTLE ROWS may be (the Arena page's Battles list):
   *  a standalone `PickMenuRow` with both face strips, its status, when and
   *  ⋯ tracks, inside a `FitScroll` pane in a `Card`. None of those tracks
   *  shrinks, so a narrower card ran the time and the points out under the
   *  ⋯ and past the pane's edge. Derived, so a
   *  track that widens widens this with it. */
  get battleListMinW() {
    const { pickRow, gap, pad, scrollbar, hairline } = this;
    const tracks =
      this.historyFaceStrip + this.enemyFaceStrip + pickRow.status + pickRow.when + pickRow.actions;
    // Gaps: the face slot's margin, three between the button's tracks, one
    // before the ⋯; padding: the button's two sides and the ⋯'s right; the
    // pane's `gap.wrap` and the card's `pad.page` on both sides.
    const units = 5 * gap.toolbar + 3 * pad.box + 2 * gap.wrap + 2 * pad.page;
    return tracks + units * SPACING_PX + scrollbar.size + 2 * hairline;
  },
  /** The "+N" corner chip on a face strip's LAST portrait: how far it is
   *  inset from that corner (px, negative to overhang), its side padding
   *  (spacing units) and its type.
   *
   *  It OVERLAYS the portrait rather than following the faces ("+293" on a team of 300 pushed the name and its detail
   *  line right), so the strip reserves room for its faces and nothing
   *  else and a count of any size costs the row no width. Smaller than a
   *  `CountBadge` on purpose — that one is 18px tall with room for a word,
   *  and "+293" in it spanned two faces across their middles. */
  historyFaceMore: { inset: -1, padX: 0.25, font: 9, lineHeight: "13px" },
  /** The "+N" chip's hover: the WHOLE team, at one face size (px).
   *  `named` is the largest team drawn as faces WITH names, in team order —
   *  one column, two past `namedCol` (on the wide plate). A bigger team is
   *  the first `grid` faces in rows of `cols`, "and N more", and the team by
   *  rarity: a team of 300 is a real team, not a real hover. */
  /** `gap`: between its parts and rows (spacing units); `colGap`: between
   *  the two named columns. */
  teamPlate: { face: 20, named: 24, namedCol: 12, grid: 40, cols: 8, gap: 0.5, colGap: 1.5 },
  /** How far the pointer must travel before a drag begins (px). A control
   *  that is BOTH a button and a drag source needs it: without a threshold
   *  the sensor claims the pointer on mousedown and the click never lands
   *  (the optimizer's team-bar chips). */
  dragThreshold: 4,
  /** Team mode: the members card's list width. */
  teamModeMembersW: 470,
  /** The Teams page (champion pools + gear snapshots).
   *  `rail` — master-list width; entries are single-line, so it narrowed
   *  from the two-line era's 230.
   *  `cardMinW` — member-card grid column minimum. Derived, not chosen:
   *  the left column (3×36 + 2×4 = 116 map; the set/holder names beneath
   *  read best at ~150 before wrapping twice) + the two-value stat grid
   *  (~50 label + 2×~45 values + gaps ≈ 156) + a 16 column gap + 2×8
   *  card padding ≈ 340.
   *  Card height is VARIADIC but data-derived, never DOM-measured — nine
   *  one-piece sets on nine different holders is a real snapshot (up to 18
   *  legend/holder lines), so one fixed height
   *  either clips it or gapes everywhere else. Each card computes
   *  `cardBase + max(cardStats, cardMap + lines × cardLine)` from its own
   *  set/holder counts; the grid windows over per-row maxima (prefix sums
   *  instead of one pitch).
   *  `cardBase` — everything around the body: 2×8 padding + ~44 header +
   *  2×8 stack gaps + 1 divider + ~37 footer ≈ 144 (measured live).
   *  `cardStatRow` — one row of the headerless stat grid (≈24.5 measured
   *  live: the `label` line plus the grid's `gap.wrap` row gap).
   *  `cardStats` — the body's floor, DERIVED: the eight stat axes plus the
   *  two derived readings under them (eHP and Damage).
   *  A row count, not a measured total, so adding a row to the card is one
   *  number here rather than a re-measure — the windowing derives every card
   *  height from this and a card whose grid outgrew it would clip.
   *  `cardMap` — the 3×3 map band incl. the gap under it (116 + 8).
   *  `cardLine` — one set-legend or holder line (~22 rendered, 24 with
   *  slack so a rare two-line wrap clips late, not early).
   *  `cardGap` — grid gap (px).
   *  `holderAvatar` — holder-chip avatar (px, inner icon): a name-tag,
   *  not a portrait.
   *  `avatarSlot` — the empty slot where a departed champion's avatar
   *  would sit (ChampAvatar's default box: 30px icon + 5px ring). */
  teams: {
    rail: 200,
    /** The rail under its splitter: the narrowest it is still a list at,
     *  the widest it may grow to, and the width a drag FOLDS it below — a
     *  third of what it opens at, far enough under
     *  `railMin` that letting go there can only have meant "put it away". */
    railMin: 140,
    railMax: 440,
    get railFold() {
      return Math.round(this.rail / 3);
    },
    cardMinW: 340,
    /** A Gear tab card's least width — its gear and stats side by side. */
    gearCardMinW: 320,
    cardBase: 144,
    cardStatRow: 24.5,
    /** The eight stat axes + eHP + Damage. Spelled out rather than imported
     *  from the model's `STAT_COUNT`: the theme imports no app model (only
     *  MUI and the SSOT), and a cycle here would be paid on every module. */
    get cardStats() {
      return (8 + 2) * this.cardStatRow;
    },
    cardMap: 124,
    cardLine: 24,
    cardGap: 10,
    holderAvatar: 16,
    avatarSlot: 35,
    /** The member GRID tile — the ROSTER's own portrait cell (`ChampGridCell`,
     *  so `tileW` is that cell's width) plus one reserved line under the name
     *  band for the gear-state glyph. That extra line is the only thing a
     *  member's tile has that a roster cell does not.
     *    tileW = the roster cell's WIDTH (88; the cell is not square)
     *    tileH = the roster cell's height (116) + the state line
     *    tileState = the glyph's own line */
    tileW: CHAMP_GRID_CELL_W,
    tileState: 18,
    get tileH() {
      return CHAMP_GRID_CELL + this.tileState;
    },
    /** The member TABLE's own extra column (px) — the gear state, the one
     *  thing about a member a roster row cannot say. Icon-only, so it needs
     *  just the glyph plus the cell's padding. */
    stateCol: 56,
  },
  /** The equip-plan dialog (equipPlan.tsx): the batch row's status-glyph
   *  column (px) — one reserved track, so the glyphs and the name column
   *  align down the whole list. */
  equipPlan: {
    statusCol: 18,
    /** The batch dialog's per-member CARD: the
     *  champion's identity half beside her gear map, with a status band
     *  under it — the same shape the gear screen's cards wear.
     *
     *  A MINIMUM, not a fixed box, unlike the roster's champion card: this
     *  grid does not virtualize on a pitch, so the cards may share the
     *  dialog's width evenly instead of leaving a ragged gutter.
     *
     *  DERIVED from what the identity row actually holds, after 268 was
     *  measured too narrow (on a champion carrying
     *  relic, blessing and mastery the icon cluster ran into the name, and
     *  the level/faction line under it collided too). The cluster is
     *  `flexShrink: 0` by design — the name gives way, not the marks — so the
     *  floor has to hold all of it:
     *    avatar   34 (`avatar.table`) + 5 ring          = 39
     *    cluster  affinity+role (2×14) + 3×22 mastery
     *             badges + their gaps                   ≈ 110
     *    name     a short name that still reads         ≈ 90
     *    gap      identity half → map (`gap.toolbar`)   =  8
     *    map      3×36 cells + 2×4 gaps                 = 116
     *    padding  2×8 + the hairline                    ≈ 18
     *  ≈ 380. Two columns of it are why the batch dialog is `md`.
     *
     *  Deliberately NOT the roster card's 312×378: that box carries a full
     *  stat column — eight axes plus eHP, Ignore DEF and Damage — which an
     *  equip walk has no use for, and twelve of them is four screens of
     *  scrolling in a dialog. */
    cardMinW: 380,
    /** The status band under each card: fixed, so a card that has finished
     *  and one still queued are the same height and nothing reflows as the
     *  walk lands (the gear grid's footer rule). */
    bandH: 26,
    /** A whole CARD's height (px) — the height an offscreen one RESERVES
     *  while `contentVisibility` skips its paint.
     *
     *  MEASURED, never derived: the old value added the gear map and the band
     *  and forgot the identity row's own padding and hairline, so every card
     *  materialised 14px taller than the space kept for it. Scroll to the
     *  bottom of a long batch and the pane's height grew under the thumb —
     *  the browser corrected, and the list ticked upward a beat later.
     *  tests/playwright/equip-dialog-layout.spec.ts
     *  compares this against a rendered card and fails on any drift. */
    cardH: 162,
    /** Reserved height (px) for the headline slot under the dialog's title —
     *  the one piece of text the header's phases disagree about. It holds the
     *  TALLEST thing they put in it: two lines of `note` type, or one plus
     *  the walk's `hint` tally, so a phase's sentence can wrap without moving
     *  anything below it (every state change reflowed
     *  the dialog). MEASURED by tests/playwright/equip-dialog-layout.spec.ts,
     *  which fails if the content outgrows it. */
    headlineH: 40,
    /** Every verb in the footer reserves this width (px), so the row is the
     *  same shape in all four phases — "Equip" and "Re-check & resume" are
     *  the extremes, and a button that sized to its label slid the one beside
     *  it sideways on every phase change. MEASURED against the longest label
     *  ("Re-check & resume" renders at 154px), with air for a translation
     *  that runs a little longer; the layout spec fails if a verb outgrows
     *  it. */
    verbW: 168,
  },
  /** A batch run's progress strip and its Now pill (`runStrip.tsx`) — the
   *  equip walk and the upgrade run share them. */
  run: {
    /** The footer ROW (`RunFooter`) reserves this height (px), because its
     *  slots hold buttons of different heights — the action is filled
     *  (39px), the way out beside it is not (31px). A phase where only the
     *  shorter one is drawn would otherwise collapse the row onto it and
     *  lift both. MEASURED, and load-bearing: the layout spec fails without
     *  it. */
    footerH: 39,
    /** The strip's whole height (px): the bar plus one line of text. FIXED and
     *  present from the dialog's first paint, so nothing below it moves when
     *  a run starts, ticks or ends ("the resizing of
     *  the UI while things go on sucks"). */
    stripH: 40,
    /** The bar's thickness (px). */
    barH: 4,
    /** Faces the strip and the pill draw for what is in flight before "+N". */
    nowFaces: 3,
    /** How far the pill floats in from the list's edge (px). */
    pillInset: 8,
    /** The pill: fully round, lifted over the cards, never wider than most
     *  of the list (a long name ellipses inside it). */
    pillRadius: 999,
    pillShadow: 6,
    pillZ: 2,
    pillMaxW: "80%",
  },
  /** The masthead SVG's own geometry (see `Wordmark`): drawing size, the
   *  type size inside it, and where the trailing rule starts. `ruleX` is
   *  MEASURED, not guessed — the name ends at x≈80 at this size in Segoe UI
   *  Variable Display, plus 8px of air. If the size or the face changes,
   *  re-measure (the text's own getBBox in the running app) rather than
   *  eyeballing it.
   *
   *  `versionFont` is the build-number tag `Masthead` sets in the header
   *  cell's bottom-right corner, under the rule. It is small on purpose: the
   *  corner is leftover space, and a version that competed with the name for
   *  attention would be the version winning an argument it should not be in.
   *  `versionDrop` is how far below the mark it hangs (px) — NEGATIVE, i.e.
   *  pulled back up, so the tag sits in the cell's air rather than on the
   *  rule that closes the cell (which at `0` it very nearly touched). */
  wordmark: { w: 148, h: 24, font: 17, ruleX: 122, versionFont: 9.5, versionDrop: -3 },
  /** The Card's corner bracket (see `CardOrnament`): a short L of molding
   *  with a ◆ at its elbow, the same mark the masthead and the app icon
   *  carry. `inset` is the distance from the card's own border (px) — it
   *  clears the Paper's 1px hairline and its lit inner line; `arm` is the
   *  bracket's leg length (px) and `gem` the diamond's half-diagonal (px).
   *  Drawn INSIDE the frame, so the ornament can never overflow a layout.
   *
   *  The arm is a FIXED length, deliberately: a
   *  width-proportional arm was tried so the bracket would scale with a wide
   *  card, and it looked worse — the mark should read the same on every card
   *  rather than stretching to fit the panel it sits on. */
  cardOrnament: { inset: 5, arm: 13, gem: 3.5, stroke: 1.25 },
  /** Header slot buttons (runner/account): inner padding + dot↔label gap. */
  headerBtn: { padX: 1.25, gap: 0.75 },
  /** The bar of a long account read in the header (px). */
  headerBar: 72,
  /** A tile that holds words (`TileToggle words`): its inner padding. */
  wordTile: { padX: 1.25, padY: 0.75 },
  /** An event milestone's reward picture on its tile (px). */
  rewardIcon: 28,
  /** The same on the folded card's short tile. */
  rewardIconSmall: 20,
  /** An event's milestones to scale (Farm page): the line's height, a
   *  milestone mark, the drop and stroke of the curves joining marks to tiles, and the
   *  tiles' width and the least space between two (px). */
  eventTrack: { h: 4, markW: 2, markH: 12, linkH: 24, linkW: 1.5, tileW: 132, tileGap: 6 },
  /** A small IconButton's own box (px) — every IconButton in the app is
   *  `size="small"` by theme default. Used to RESERVE the slot of a button
   *  that comes and goes, so its neighbours never reflow (the subject bar rides all eight tabs, and a control
   *  appearing shifted every control right of it). */
  iconButtonSlot: 30,
  /** Numbered-row index label width (px) (queue rows, team slots). */
  rowIndexW: 18,
  /** Sub-row indent (spacing units) aligning under a numbered row's content
   *  (index width + the toolbar gap). */
  rowIndent: 3.25,
  /** Reward/resource rows (Home + Queue share the idiom): rank glyph, count
   *  and name column widths (px). */
  rewardRow: { rank: 14, count: 55, name: 130 },
  /** Settings page: the one-column form's width cap (px). */
  settingsMaxW: 640,
  /** Plan-page condition/log boxes: scroll cap (px) + mono font (px). */
  logBox: { maxH: 130, font: 11 },
  /** IF/THEN rule blocks: left accent bar width + content inset (spacing). */
  ruleBlock: { bar: 2, inset: 2 },
  /**
   * Plans page geometry — the team builder and the decision board.
   * Every tile here is a FIXED box so a drag never
   * reflows its neighbours: the slot strip, the bench grid and the tree's
   * rows keep their footprint while a ghost moves over them.
   */
  plans: {
    /** A slot's width (px); the drop-to-remove bar is three wide. */
    slot: { w: 104 },
    /** The small face a chip carries (a swap rule naming a champion). */
    faceChip: 16,
    /** The roster pane beside the team (px): its width. It fills the
     *  window's height; the team column beside it scrolls on its own.
     *
     *  Sized to hold a WHOLE number of portrait cells, not to a round figure:
     *  4 cells (4×116) + their 3 gaps (3×8) + the grid's own 8px padding on
     *  both sides = 512, plus the card's padding either side. A width that
     *  falls a few pixels short of a column drops a whole column and leaves
     *  the difference as a dead strip down the right edge,
     *  so this number is derived, never rounded. */
    roster: { w: 544 },
    /** The decision board's KIT RAIL (px): the column's width, a champion's
     *  face inside its turn-meter ring (`ring` thick, `box` = the square the
     *  ringed face ALWAYS reserves, board or no board, so a preview that
     *  loads never shifts a row), the "acts next" mark on its corner, and
     *  the line height of the ×N count on a face shared by copies.
     *  Derived, not rounded: the box, the row gap and four skill tiles
     *  (`skillTile.row` each, `gap.wrap` between) are exactly the width left
     *  inside the rail's frame, padding AND its scrollbar lane
     *  (`scrollbar.size`): 40 + 4 + 4×24 + 3×4 + 2×8 + 2 + 10 = 180. Without
     *  the lane a long pool's scrollbar pushed the fourth skill onto a
     *  second line. */
    rail: { w: 180, face: 32, ring: 3, box: 40, mark: 14, countLH: 1 },
    /** A tree row's minimum height (px) — chips and the skill tile both fit
     *  without the row growing when either appears. */
    nodeRow: 40,
    /** A fold row: skill priorities of hidden champions, as thin as its faces allow. */
    foldRow: 22,
    /** The FALL's spine down a list of skill priorities (px): its column, the line's
     *  thickness, and how far down a skill priority its mark sits — level with the
     *  middle of a skill priority's row (`nodeRow`), and of an IF's head (its chip
     *  plus the block's top padding). `reasonMin` = the narrowest a passed
     *  skill priority's reason gets on its row (px) before the chips give way too.
     *  `gap` = the room between two skill priorities (theme spacing); the solid rule
     *  that parts them runs down its middle. */
    spine: { w: 16, line: 2, leafY: 20, ifY: 18, reasonMin: 72, gap: 1 },
    /** The two outer tracks of a noted head row (`NotedHead`), px: at least
     *  this wide EACH, so the note between them stays centred on the card
     *  when the tail (dot, switch, bin, ⋯) is wider than the lead (grip and
     *  keyword). The tail's width: a dot and three icon buttons with their
     *  gaps. */
    headSide: 128,
    /** The ends of a skill priority line's dashed rule (`RuleNote`), drawn solid and
     *  bright while its middle is faint: as long as
     *  the rule an AND / OR joint trails (`JOINT_RULE`), but never more
     *  than a tenth of the rule. */
    ruleCap: `min(${JOINT_RULE}px, 10%)`,
    /** The widest a note on a skill priority line's rule gets (`RuleNote`): the rule
     *  keeps some dashes either side, so it still reads as the line's top. */
    ruleNote: "60%",
    /** Skill tile in the kit rail and in a CAST row (px). */
    skillTile: { row: 24 },
    /** An effect sprite inside a condition chip (px). */
    unit: { effect: 14 },
    /** Insertion line (px) drawn between rows while a drag is in flight. */
    insert: 2,
    /** How far (px) the drop zone BETWEEN two slot tiles reaches into each
     *  of them. The zone is an overlay on the tiles' own boxes, so it takes
     *  no room; what is left of the tile still takes a swap. */
    gapReach: 16,
    /** The "leads" mark on the first fielded tile (px). */
    leadMark: 16,
    /** ChoiceChip: height (px); a tint on the primary channel (alpha) and
     *  its border (alpha) — the same pair the selected toggle uses, so an
     *  editable token reads as "a control", not as text. `yields` is the
     *  flex-shrink of the chip that gives way FIRST in a one-line row (a
     *  skill's long name before the target beside it). Large on purpose:
     *  the neighbours still shrink by their 1-in-`yields` share, and at 1000
     *  that share was 0.04 px — enough for the browser to ellipse "weakest
     *  ally" beside a chip with room to spare. Below 1/64 px it rounds away. */
    chip: { h: 28, fill: 0.08, border: 0.35, yields: 100000 },
    /** Drop-target lift: a ring on the primary channel (alpha) around a slot
     *  or lane that would take the dragged thing. */
    dropRing: 0.35,
    /** Drag ghost: a slight tilt (deg) and the opacity left behind. */
    ghost: { tilt: -3, left: 0.45 },
    /** Chip menu: width (px) and the list's scroll cap (px). */
    menu: { w: 260, maxH: 360 },
    /** The condition palette (px): its width, the family rail's, the whom
     *  column's, and the height its three columns scroll in — family,
     *  reading and whom side by side, read left to right; `settings` caps
     *  the footer's settings, so the sentence before them keeps its room. */
    palette: { w: 780, rail: 168, whom: 270, h: 400, settings: 440 },
    /** Fired-path truth dot diameter (px). */
    dot: 8,
    /** A condition group as a vertical RAIL: the
     *  line's thickness (px) and the inset of its terms (theme spacing); one
     *  TERM row's fixed height (px) — a chip plus breathing room, so a row
     *  never grows when a dot or a bin shows; the operator pill at the rail's
     *  top (its height and the row it reserves, px), the "+" row at its
     *  foot (px) and a subject's or a stat's glyph on a chip (px). AND runs solid in the primary; OR runs dashed in
     *  `COND_OR_COLOR`. */
    /** `cap` = the tick that closes a nested rail top and bottom (a
     *  bracket); `joint` = the row between a nested rail and its sibling
     *  that carries the outer rail's word, `jointRule` its trailing line;
     *  `pairOverlap` = how far the "++" glyph's second plus tucks under the
     *  first (spacing units). */
    condRail: {
      bar: 2,
      inset: 0.75,
      term: 32,
      pill: 18,
      pillRow: 22,
      foot: 24,
      glyph: 16,
      cap: 8,
      joint: 16,
      jointRule: JOINT_RULE,
      pairOverlap: -0.5,
    },
    /** The narrowest the plan face (kit rail + tree) gets with the Moves
     *  card beside it (px); below it the row scrolls SIDEWAYS, as the Battle
     *  page's board does — the card never drops under the tree, because the
     *  cards fill the tab's height and nothing stands below them. Measured,
     *  not rounded: a cast one lane deep (THEN / ELSE) with a short skill name
     *  and a short target needs 378, the lane and the IF's frame add 40, the
     *  Skill priorities card 26, the kit rail and its gap 186 — 630, and 640 leaves a
     *  name two letters longer unclipped. At 600 (tried) "Slash"
     *  ellipsed to "Sl…". (Measured while a cast still printed its skill's
     *  name; it prints the slot now and needs less, so the floor errs wide —
     *  a condition's row of icon-and-word chips is what uses the room.) */
    besideMin: 640,
  },
  /** A team row: the place label's and the faces' columns (px). */
  teamRow: { place: 120, faces: 220 },
  /** The team STRIP — one fixed-geometry representation of a team, on
   *  the library, the editor header, the queue and the Battle drive bar.
   *  Nothing in it may size to its content: names ellipse, glyph cells are
   *  fixed, the champions row is as tall as the mode's shape needs. */
  strip: {
    /** Card width (px) — the library grid's column. */
    w: 380,
    /** The mode tile (px) and its corner badge's font size. */
    mode: 34,
    badge: 9,
    badgeLine: 1.4,
    /** The glyph row's height (px) and one glyph cell's minimum width. */
    glyphRow: 22,
    glyphCell: 56,
    /** The result cell's width (px): glyph, value and age, ellipsed. */
    result: 110,
  },
  /**
   * Optimizer page: the run rail column beside the tabs (px). Rigid — it
   * keeps this width at every window size, so the content column beside it
   * is what a narrow window eats into.
   *
   * This is one of the three widths the window's `minWidth` (940, in
   * `src-tauri/tauri.conf.json` — JSON carries no comment of its own) is
   * derived from: 180 sidebar + 430 `cardGrid.minW` + 336 here + ~30 of gap
   * is the narrowest window that still shows one whole card beside the rail.
   * Below it the card's fields start slicing in half. If any of the three
   * changes, that number is stale.
   *
   * AS WIDE AS THE TOP BAR'S RIGHT CLUSTER: the team
   * picker (`slots.optimizerChampion`) plus the two icon buttons beside it,
   * each a 40px MUI IconButton after an 8px toolbar gap — so the rail's card
   * starts under the picker's left edge and ends under the last button's.
   */
  runRail: CHAMPION_PICKER_W + 2 * (40 + 8),
  /** The Index's 3D view (px): its narrowest is its row of controls, and
   *  `beside` is the gap plus the list's frame and scrollbar. */
  modelPanel: { minW: 336, maxW: 720, beside: 32 },
  /** The caret half of a split press (the run rail's Optimize pair). Narrow
   *  on purpose: the label beside it is a champion or team NAME and needs
   *  every pixel of the rail's lane, and this only has to hold one glyph. */
  caretSlot: 30,
  /** Battle page geometry: the fight list panel and the per-source stat
   *  grid on cards (px / spacing units). */
  /** The move list (src/moveList.tsx): the column beside the board (px),
   *  its row grid (turn · face · text · number), the actor face (px) and
   *  the indent of a decision line under its move. */
  moves: {
    /** The card is as wide as ONE ROW of its list, and nothing else sizes it
     *  (the head's controls once widened it to 380):
     *  the row's tracks (`cols`, 288) and its eight gaps (32), the row's own
     *  padding and frame (10), the list's scrollbar (10), the card's padding
     *  and frame (10). The head fits inside that: the play-ahead controls
     *  ride the heading row and the Try row has a line of its own. */
    w: 350,
    /** Collapsed: the two turn numbers, the actor's face, the skill slot and
     *  the target's face — the fight's shape with no numbers. Wide enough
     *  for those and nothing more. */
    wRail: 178,
    /** The battle's turn, then the ENEMY's own (the boss's third — the clock
     *  a clan boss, a Hydra and the Chimera's trials run on; empty on a row
     *  of ours), the actor's face, the skill slot ("A3") and the TARGET's face
     *  — then, only when the list is open, the damage, the actor's masteries
     *  that fired on it, the healing and the turn meter the cast moved. The round is a heading over each block, not
     *  a column; the skill's NAME lives in the hover.
     *
     *  Every number column is FIXED and right-aligned so the figures stack in
     *  a straight line down the list — an auto column would size itself to
     *  whatever each row happens to carry and none of them would agree. The
     *  widths are the worst case each can hold: damage reaches "−999.9M",
     *  a mastery is its icon and "×9" ("×12" leans 2 px into healing), healing "+999.9k", and the meter is a
     *  mark, a glyph and "−100%". */
    cols: "26px 22px 20px 21px 20px 48px 33px 43px minmax(55px, 1fr)",
    colsRail: "26px 22px 22px 26px minmax(22px, 1fr)",
    /** The form names' track in the stats fold's trial grid (px): what puts
     *  its first trial on the line the list's ACTOR FACES stand on, so the
     *  fold and the list under it read as one table. A row's face starts 61
     *  in (its frame 1, its padding 4, the two turn tracks 26 + 22 and their
     *  two gaps 8); the grid's first cell starts after the fold's padding (4),
     *  this track and one column gap (8). */
    trialLead: 49,
    face: 20,
    /** The Auto mark on the actor face's lower-right corner (px). */
    autoMark: 11,
    tmGlyph: 12,
    /** Between the turn-meter glyph and its number — they read as one
     *  value, so they sit closer than the row's own gap. */
    tmGap: 0.25,
    decisionIndent: 7.5,
    /** The hover's per-unit lines: the unit's face (px), and the effect
     *  chip — the champion card's frame at the hover's size: border width,
     *  radius, inner padding, and how far a chip that bounced or ran out is
     *  faded. */
    hoverFace: 16,
    /** The hover's table: face · name (a block's heading carries its slot
     *  there too) · damage · the masteries that fired on it (no width where
     *  none did) · healing · turn meter · effects. Fixed number
     *  tracks, like the row's, sized to their worst case ("−539.7k!",
     *  "+72.0k", a glyph and "−100%"); the name track is as wide as its
     *  longest name and the effect track as its chips, so the numbers sit
     *  right behind the names (no hole between the
     *  two). Past the cap it is the name that ellipses. */
    hoverCols:
      "16px minmax(0, max-content) minmax(50px, max-content) max-content 46px minmax(44px, max-content) minmax(44px, auto)",
    /** The same table where several stand in one plate (the what-if list): a
     *  column nobody fills takes no width, so every name keeps to one line. */
    hoverColsTight:
      "16px minmax(0, max-content) max-content max-content max-content max-content minmax(0, auto)",
    /** The pace graph's plot in the Turns card (`PaceGraph`). */
    graphH: 150,
    /** The stats fold's face hover, one line per skill: slot · name · casts ·
     *  damage · per cast · healing · landed %. Number tracks start at their
     *  worst figure ("999.9M", "100%") so the figures stand in columns, and
     *  grow to their header so no word wraps; the name is what ellipses. */
    statsPeekCols:
      "22px minmax(0, max-content) minmax(22px, max-content) minmax(50px, max-content) minmax(46px, max-content) minmax(46px, max-content) minmax(36px, max-content)",
    /** The table's WIDEST (px): it shrink-wraps its content up to this,
     *  inside the wide plate (`tipWideW`) with its padding. */
    hoverW: 430,
    /** How far a block's lines sit in under the unit credited with them. */
    hoverIndent: 2.5,
    chipBorder: 1.5,
    chipRadius: 4,
    chipPad: "1px",
    chipFaded: 0.45,
  },
  battle: {
    panelW: 340,
    /** The board's floor: two team columns of readable cards. A page with
     *  no room for it beside the turns shows the two one at a time rather
     *  than squeezing the cards. */
    boardMinW: 360,
    /** From these board widths on, a card is wide: its numbers stand beside
     *  the skills, not under them, in two columns, then in three (px). */
    wideBoardW: { 2: 740, 3: 860 },
    /** The numbers' share of a wide card, by their columns: each holds its
     *  longest value whole ("Healed 154.5k") (px). */
    cardNumbersW: { 2: 196, 3: 278 },
    /** A card has ONE icon size: an effect's art is `effectIcon` inside a
     *  2.5px ring and pad on each side, and a skill tile (`skillTile`, the
     *  kit's and the granted ones) is as big as that whole frame (px). */
    effectIcon: 18,
    /** One effect icon's step on a card's row, while it has room (px). */
    effectPitch: 26,
    /** The closest steps get on a full row: the turns badge stays readable.
     *  Past it the rest go into a "+N" chip of this width (px). */
    effectMinPitch: 14,
    effectMoreW: 24,
    /** A skill tile on a card: an effect's frame (`effectIcon` + 5), the
     *  gap that steps it like an effect (`effectPitch`), and how much of a
     *  tile the next may cover once a line is full (px; share). */
    skillTile: { min: 23, max: 23 },
    skillTileGap: 3,
    skillTileOverlap: 1 / 3,
    timerW: 110,
    liveDotFont: 12,
    /** How many turns the turn-order rail forecasts ahead. It is a glance
     *  strip on one line — more than this is noise, and anything past the
     *  next few turns is speculation anyway (no TM manipulation is modelled). */
    turnForecast: 10,
    /** Fight-history strip: one column per turn (px), the strip's own height,
     *  the actor portrait, and the gap between/inside columns — all fixed so
     *  the board never reflows as a fight grows. */
    historyCol: 34,
    historyH: 52,
    historyIcon: 20,
    historyGap: 0.25,
    /** A history column with no recorded cast — dimmed rather than dropped,
     *  so the strip keeps one column per turn either way. */
    historyEmptyOpacity: 0.4,
    /** How many recent turns the VIDEO's history footer shows. The board's
     *  strip scrolls the whole fight; the video cannot (its stage height is
     *  measured, and a taller stage shrinks the cards), so it keeps a window. */
    videoHistoryWindow: 12,
  },
  /** Roster picker rows: fixed stat/tag column widths (px), the affinity
   *  dot (px) and the two-line name's line height. */
  roster: { power: 40, spd: 42, blessing: 34, tags: 74, nameLH: 1.2 },
  /** Reserved slot widths (px), named by what lives in them. */
  slots: {
    /** A slot tile's Main stat / Ascension button — FIXED, so a pick never
     *  resizes it and the popover anchored under it never moves;
     *  a longer value ellipses and unrolls on hover. */
    slotFacet: 128,
    /** A select-by row's "picked/size" count ("12/40"), right-aligned in a
     *  fixed column so the counts line up and a tick never moves a row. */
    pickCount: 44,
    /** The select-by menu: a name, its count and its deselect button — far
     *  less than a pick list's portrait strips need. */
    selectByMenu: 360,
    /** The lane a select-like button's ▾ sits in (px), reserved on BOTH
     *  sides so the value centres on the whole button, never under the ▾. */
    chevronLane: 22,
    headerAccount: 190,
    battleRound: 132,
    /** The fight's running damage total beside it — sized for millions, which
     *  a Chimera run reaches (20,263,616 live). */
    battleDamage: 150,
    optimizerChampion: CHAMPION_PICKER_W,
    /** The subject picker beside it ("● CB team ▾" / "Single champion" /
     *  "Ad-hoc team"). FIXED, because its label is the one in the bar that
     *  changes length with the subject: measured 85px on a two-letter team
     *  and 326px on a long one, and every control to its right moved by the
     *  difference. Sized like the config button it
     *  sits near — ~19 characters, which clears both fixed labels and a
     *  typical team name; a longer one ellipses rather than shoving the bar,
     *  the same rule `optimizerSaved` already follows. */
    optimizerTeam: 200,
    /** THE SUBJECT button — the champion picker and the team picker merged
     *  into one control, so it takes the room the two
     *  of them had. It carries more than either did: a six-face strip is
     *  `historyFaceStrip` wide on its own, and the team's name and place
     *  still have to read beside it. Fixed like both halves were, for the
     *  reason `optimizerTeam` states — the label is the subject's own name,
     *  and left to size itself it moved every control to its right. The
     *  strip's share FOLLOWS the strip, so the name keeps its room. */
    get optimizerSubject(): number {
      return CHAMPION_PICKER_W + CONTROLS.historyFaceStrip + 6;
    },
    optimizerPreset: 110,
    /** The Battle plan tab's Drive press, its words being its stop ("until
     *  you click Stop", "to enemy turn 12"): FIXED, so a pick in its menu
     *  moves nothing beside it; a longer stop ellipses. */
    planDriveFace: 170,
    /** Its stops menu: a stop's words and one sentence under them, a number
     *  field at the right. Not a pick list of saved things, so not their
     *  width — that left half the menu empty. */
    planDriveMenu: 400,
    /** The Skill priorities and Battle goal tabs' "Copy … from team" chips: one width, so
     *  switching the tab does not resize the strip's last control. */
    planCopy: 190,
    /** The header's saved-config button ("● SPD/ACC nuker ▾"). */
    optimizerConfig: 200,
    /** The same on a phone's tab strip, beside the open tab. */
    optimizerConfigCompact: 112,
    /** …and the least it gives way to: at the narrowest window the header
     *  holds on ONE line by this button yielding the room the Copy control
     *  needs, so its name ellipses before anything wraps. */
    optimizerConfigMin: 116,
    /** Its menu: config names over their champion/results/date detail line. */
    configMenu: 320,
    /** The run-history button beside the champion picker: an icon and a
     *  drop-down arrow, at the picker's own height. */
    optimizerHistory: 64,
    /** The metamorph form button, glued to the champion picker's right hand.
     *  A SQUARE at the picker's own height, and its width is RESERVED
     *  whether or not the champion has a second form:
     *  it used to be a two-button "Base | Alt form" group that appeared only
     *  for Mythicals, so picking one re-flowed the whole subject bar. */
    optimizerForm: 44,
    /** Its menu — and every other pick list's (`PickMenu`). COMPUTED from
     *  the row's tracks: padding, the six-face strip, the name's floor, the
     *  status, when and actions tracks, and the gaps between the five. A
     *  flat 560 left the name 122px once the tracks had taken theirs;
     *  a width that adds up cannot. */
    get historyMenu() {
      return pickMenuWidth();
    },
    /** THE SUBJECT DIALOG's frame — wider than a plain pick list, because
     *  its Champions tab holds the portrait GRID and the grid's column count
     *  is whatever its width affords. Sized so SEVEN portraits stand in a
     *  row: seven cells and their gaps, plus what the
     *  frame and the scroller take off the way in. Fixed for all three tabs,
     *  so switching tabs never resizes the frame. */
    get subjectDialog() {
      // MEASURED, not read off CONTROLS: this getter is declared above
      // `champGrid`, `pad` and `scrollbar`, so reaching them through
      // CONTROLS yields undefined and the arithmetic collapses to NaN.
      const cells = 7 * CHAMP_GRID_CELL_W + 6 * CHAMP_GRID_GAP;
      // WHAT THE FRAME TAKES before the grid measures anything, traced down
      // the real box chain rather than guessed (it
      // drew six):
      //
      //   the dialog body's own padding either side,
      //   the framed scroll box's hairline border,
      //   the SCROLLBAR — which comes off the scroller's content width, so
      //     the observer reads it as missing room,
      //   and the grid box's own `p: gap`.
      //
      // The scrollbar is the one that was missed: a headless browser draws
      // an OVERLAY bar of zero width, so a measurement there says seven fit
      // while a real window shows six. Sized to the widest a platform is
      // likely to draw (Windows' classic 17), not to the 10 this app styles
      // — if that style ever fails to apply, seven must still fit.
      return cells + 2 * DIALOG_BODY_PAD + 2 * HAIRLINE + WIDEST_SCROLLBAR + 2 * CHAMP_GRID_GAP;
    },
    /** The tallest it grows before its own scrollbar, since the list can
     *  run to a thousand rows. */
    historyMenuMaxH: 560,
    /** The Farm's History list: the least it keeps (five runs) where the
     *  open run's cards take the rest of the window. */
    farmHistoryMinH: 250,
    /** The Runs tab's last card of a column (Champions, Dropped, What
     *  happened): the least it keeps when it takes the rest of the column's
     *  height; past this floor the column scrolls instead. */
    farmHistoryLastMinH: 160,
    /** The Farm's Food now card: the least height its faces get. In its
     *  rail it runs down to the window's foot; past this floor the rail
     *  scrolls instead. */
    foodPanelMinH: 320,
    /** The Farm's Food tab: its narrowest settings column, a little under a
     *  card's `cardGrid.minW`, so two fit beside the Food now rail where the
     *  card grid would give one. */
    foodColMinW: 400,
    /** The transient "Saved …" confirmation beside Reset — capped so a long
     *  config name truncates instead of shoving the header's own controls. */
    configNote: 260,
    /** The champion table's live "{n} selected" — RESERVED, because it is
     *  the one label in that toolbar whose width follows the data: "395
     *  selected" is wider than "2 selected", and the view toggles beside it
     *  wrapped to a second row as the count grew.
     *  It also used to come and go at zero, which moved them too. Sized for
     *  a four-digit count; a longer translation ellipses rather than shoves
     *  the row, the rule `configNote` above already follows. */
    selectedCount: 96,
    /** A dialog press whose WORD changes with what is on screen — the
     *  subject dialog's OK / New / Update. Sized to the widest of them, so
     *  it does not resize under the pointer as the answer changes. */
    dialogVerb: 92,
    truthValue: 84,
    /** Fits "300.0%" — the turn-order rail must not reflow per tick. */
    turnMeter: 37,
    /** The turn-order rail's position label ("10.") — the rail forecasts
     *  POSITIONS, so it needs far less room than a turn-meter percentage. */
    turnPosition: 16,
    /** Faction filter dropdown in roster surfaces. */
    factionFilter: 170,
    /** The glyph picker's grid (`src/glyphs.tsx`) — six tiles a row, so the
     *  catalog reads as a wall rather than as a list. */
    glyphGrid: 268,
    /** The Sets requirement menu (piece counts + their effects). */
    setMenu: 340,
    /** The collection filter panel (`src/filters`): its width, the tallest
     *  it grows before its own scrollbar, and the range sliders inside it. */
    /** Wide enough for the eleven stat toggles on ONE line beside the label. */
    filterPanel: 660,
    filterPanelMaxH: 640,
    /** One active-filter chip in the bar at most: a longer label ellipses
     *  and unrolls on hover, so one long pick never hides the rest. */
    filterChip: 320,
    filterSlider: 220,
    /** The panel is a SHEET: every row is [label column | control]. */
    filterLabel: 108,
    /** The skill picker's dropdown rows — skill descriptions can run long,
     *  so the menu is width-capped and the text wraps inside it. Half again
     *  as wide since the picker began listing the WHOLE kit:
     *  the rows carry descriptions for every skill a champion
     *  has now, and they are what the width is for. The CONTROL stays as
     *  narrow as it was — it must not re-lay the stats table out. */
    skillMenu: 630,
    /** Combat-effect rows: the reserved %-field slot beside Never/%/Always —
     *  present even while hidden, so switching modes never shifts the row. */
    effectPct: 96,
    /** Height a pending effect table holds on its FIRST load, when there are
     *  no previous rows to dim — roughly three rows, so the card opens at the
     *  size it will settle at instead of growing under the pointer. */
    pendingRows: 132,
    /** The 3×3 slot board's tile floor (px) — three across inside a card at
     *  the grid's `minW`, which is what makes the board a board rather than a
     *  list that happens to wrap. Below it the grid drops to two columns. */
    slotTile: 124,
    /** The slot ART behind a tile (px) — a watermark, sized to the tile
     *  rather than to a label beside it. */
    tileArt: 52,
    /** How far it hangs off the tile's bottom-right corner (px, negative).
     *  A small bleed reads as a watermark; too deep and the mark is a
     *  cropped fragment jammed into the corner rather than the slot's own
     *  art. */
    tileArtInset: -2,
    /** …and how faint. Enough to read as the slot's own mark, never enough
     *  to compete with the values printed over it. */
    tileArtOpacity: 0.1,
  },
  /** The Shard Tracker (across, no scrollbar). A
   *  card lays its shard beside its table, so it is wider than a grid card;
   *  the shard takes what the table leaves, never less than `altarMin`. */
  shardTracker: {
    cardMinW: 580,
    altarMin: 120,
    /** The shard's fixed track beside its table, and its height
     *  above the table on a narrow window (px). */
    altarW: 200,
    altarNarrowH: 104,
  },
  /** Settings cards (Scenario / Slots & Glyphs / Settings): the responsive
   *  grid's minimum column width (px). Derived, not chosen: a card must hold
   *  a FieldRow whose 2/3 control side still fits the widest control we put
   *  there — a three-button ToggleButtonGroup ("Collection / Vault /
   *  Reserve") — on ONE line. Below that the triples broke onto three lines
   *  even at full window width. */
  cardGrid: {
    minW: CARD_GRID_MIN_W,
    /** A card that is a narrow SHEET (a fixed list of rows, each a label and
     *  a control or two) capped at TWO columns instead of the full window.
     * Its rows do not grow with the window — past
     *  this the card is mostly empty, and the eye has to travel the whole
     *  screen from a label to its control.
     *
     *  Derived from the two tokens `CardGrid` itself lays out with — two
     *  `minW` columns plus one `gap.section` between them — so it lands
     *  exactly where a two-column card would in the masonry, and moving
     *  either token moves this with it. */
    sheetMaxW: CARD_GRID_MIN_W * 2 + CARD_GRID_GAP * SPACING_PX,
  },
  /** Stage picker: the line-up TABLE's tracks (px), one row per champion.
   * Every track is FIXED, because the stage slider
   *  swaps the whole wave at once and a column that sized to its content
   *  moved under the cursor on every step; only the name gives, and only
   *  when the window narrows. `hp` holds a seven-digit boss ("9,528,993");
   *  `stat` holds "+240%".
   *
   *  A champion's row is TWO fixed lines: the portrait, name and stats, then
   *  her whole kit under them (`skill` tiles for skills, `passive` for
   *  passives). The whole stage casts nothing and keeps one line. The "need"
   *  line under RES and ACC is laid out in every row, shown or not. */
  stageTable: {
    /** The short name under the whole-stage glyph sits tight
     *  under it, its line no taller than its letters. */
    shortLine: 1,
    star: 30,
    slot: 18,
    face: 40,
    nameMin: 140,
    /** The name's least width when the table decides whether
     *  every stat fits (it ellipses, whole on hover), and the room the box
     *  keeps free (px). */
    nameFitMin: 120,
    fitSlack: 16,
    /** The pickers' label track, and the stage value's least
     *  width beside its slider (px). */
    labelW: 110,
    valueMin: 32,
    skill: 28,
    passive: 24,
    /** The gap between two tiles of one group. */
    tileGap: 3,
    hp: 76,
    stat: 56,
    /** Air after the last stat column, inside the row's lit background. */
    endGutter: 14,
    /** The portrait's line — its 34px face, ring and the star row that
     *  overhangs its top — then the skills', whose A1/P badges overhang
     *  their tiles the same way. The air the stars need to clear the line
     *  before ("too tight") is `lineTop`, above the
     *  face only: centred in `line`, half of it sat between the face and
     *  her skills ("can be reduced a bit"). */
    lineTop: 6,
    line: 46,
    /** The "need" line under RES and ACC, kept in every stat cell. */
    needLine: "1lh",
    /** A champion in the fight but not on the board at turn one (a Hydra
     *  head that grows in, a spawned add): her portrait, this faded. */
    arrivingFace: 0.55,
    /** A ladder slider's length per step (Stage, Which one). */
    nodeStep: 24,
    /** A ladder slider's longest length: a 35-floor ladder at `nodeStep`
     *  each ran 840px across a wide card, its thumb far from its value. */
    ladderMaxW: 480,
    /** Up to this many steps a ladder slider ticks each one. */
    stepMarksMax: 40,
  },
  /** The game's own AREA pictures in the stage picker,
   *  drawn dimmed behind the rail's area headers and the place
   *  banner over the line-up — atmosphere, never a contrast problem: the
   *  text on them keeps its own colours. */
  stageArt: {
    rail: 0.3,
    banner: 0.4,
    /** The picture fades out toward the right, where the text does not reach. */
    fade: "linear-gradient(90deg, #000 0%, #000 35%, transparent 95%)",
  },
  /** A horizontal MUI Slider's thumb is CENTRED on its value, so at either end
   *  half of it hangs outside the track — and inside a scroll pane that half
   *  is real overflow, which is what put a stray horizontal scrollbar under
   *  the stage picker. Inset the slider by half a
   *  thumb so it stays within its row instead of hiding the overflow, which
   *  would swallow honest overflow too. The same overhang overlaps a BARE
   *  TEXT neighbor (the tolerance row's label) —
   *  beside a padded button it lands in the padding, beside letters it sits
   *  on them, so any slider flanked by text takes this inset too. */
  sliderInset: "10px",
  /**
   * FieldRow columns: the label takes ONE THIRD of the card, the control and
   * its unit the other two. A fixed label width was
   * the bug — at the grid's minimum column it left the controls ~100px, so
   * every triple button group and every number+unit pair wrapped.
   *
   * `labelMaxW` caps the third on a card that spans the full row: past it a
   * label would sit marooned an inch from its own control. There is no
   * minimum — the label track may shrink and the label ellipses (unrolling on
   * hover), which is what keeps a wide control inside its card.
   *
   * `height` is the row's rhythm (px): the TALLEST control a row holds — a
   * small outlined number field with its unit — so every row is that tall
   * whatever it holds, and a card reads as an even list (rows sat 29px
   * apart in one card and 37 in the next).
   */
  fieldRow: {
    labelFr: 1,
    controlFr: 2,
    labelMaxW: 200,
    /** The most of a row a label column may take (%) when the
     *  card's widest label needs more than its third on one line. */
    labelMaxPct: 45,
    height: 37,
    /** A fixed label column for a card of SHORT known labels (`labelWidth`) —
     *  the glyph sheet's stat names ("C.RATE" is the longest). The one-third
     *  ratio left most of it empty before the slider began. */
    labelStatW: 62,
  },
  /** A stage champion card's affinity dot sits on the FIRST line of a name
   *  that may wrap to three: this is the drop (in line-heights) that centres
   *  it on that line instead of on the block. */
  affinityDotDrop: "0.35lh",
  /** A NUMBER input's width (px). Sized for the counts these actually hold
   *  (a port, a few hundred fights) rather than the text-field default, which
   *  ate the whole value column and wrapped every unit suffix onto its own
   *  line ("no need for 2 lines here"). */
  numberField: {
    /** Five digits and the stepper: a count, a
     *  port, a few thousand points — what nearly every field holds. */
    width: 76,
    /** A field that holds more (`NumberField`'s `wide`): a power cap, an
     *  enemy's HP, a context size — and every control in a column of them. */
    wide: 96,
    /** A day picked on the calendar (`type="date"`): the date as the
     *  reader's system writes it, and its calendar button. */
    date: 156,
    /** The unit slot beside a number ("%", "HP"), RESERVED so a table of
     *  numbers keeps one grid: the unit is a sibling of the input, so a row
     *  that has one is wider than a row that does not, and every cell below
     *  it shifts (the Common enemies table). Cells on
     *  unitless rows hold the slot empty rather than closing it. */
    unitW: 20,
    /** The Common enemies table's ROW-LABEL column. Reserved so "Ignore DEF"
     *  and "Enemy type" state themselves on one line: sized by content they
     *  wrapped to two, which made those rows taller than the cells beside
     *  them and broke the table's rhythm. */
    rowLabelW: 92,
    /** Best move's table of ways to look for damage (Settings): its
     *  row-label column, as narrow as "Skip hopeless casts" on one line;
     *  each column's unit slot, which holds "battle turns" or the "from the
     *  end" pick; and a whole cell — a field and its unit slot — which the
     *  menus that stand alone take. */
    bestLabelW: 124,
    bestUnitW: 132,
    bestCellW: 236,
  },
  /** Tooltip gesture legend ("Click … / Right-click …"): the gesture column's
   *  reserved width, so what each gesture DOES lines up under itself. */
  gestureLegend: { gestureW: 72 },
  /** The hover plate's overline title line (`IconLabelPlate`, so every plate
   *  in the app): tightened line height — the stock overline leading reads
   *  airy inside a hover plate. */
  tipTitleLH: 1.7,
  /** A hover plate's text column (px) — applied to the MuiTooltip plate
   *  itself, so it binds every tooltip in the app. */
  tipMaxW: 300,
  /** The plate of a hover that is a TABLE (the move list's per-unit lines):
   *  wider than a name-and-note plate, so the number columns keep their
   *  tracks and a champion's name still has room. */
  tipWideW: 460,
  /** A relic's hover with its gemstones beside it, two columns of prose;
   *  `col` is the least a column takes before they stack. */
  relicPlate: { w: 620, col: 240, winGap: 48 },
  /** Every menu's widest (theme `MuiMenu`): a long detail line (a team's
   *  five champions, a food mark's rules) grew the menu across the window;
   *  capped, it wraps. A menu with fixed tracks sets its own width. */
  menuMaxW: 420,
  /** A hover plate's gap from its anchor (px): MUI's own 14 plus its 2px
   *  margin, the distance plates always stood at. */
  tipGap: 16,
  /** What a plate leaves free of the window's height and width (px). */
  tipEdge: 16,
  // A hover carrying PARAGRAPHS (a skill kit's descriptions) needs a reading
  // measure rather than the label cap above: wide enough that a sentence is
  // not shredded into three words a line, narrow enough that the eye finds
  // the next line. `HoverCard` lifts the tooltip cap for rich previews, so a
  // plate full of prose has to state its own.
  tipReadingW: 460,
  /** Color picker (tag accents), sized like the Sellfile Creator's so both
   *  apps pick colors the same way: a 260px plate, a
   *  tall saturation square over react-colorful's own 24px hue rail, and a
   *  row of recent-color swatches. */
  colorPicker: {
    width: 260,
    gradientH: 200,
    hueH: 24,
    swatchH: 20,
    swatchCount: 6,
  },
  /** Dialog body: the breathing room a first field needs under the title, and
   *  the inset a footer hint sits at so it lines up with the content above. */
  /** `bodyTop`/`footerInset` are spacing steps; `browseH` is the fixed body
   *  height (px) of a BROWSING dialog — one whose content changes size as you
   *  move through it (the stage picker: a wave of five champions after a wave
   *  of one). Those must not resize their own window,
   *  so the body is a fixed box and each pane scrolls inside it.
   *  Matches the champion table's viewport, the app's other browsing dialog. */
  dialog: { bodyTop: 1, footerInset: 1, browseH: 520 },
  /** The About box's herald (px): the anvil, and the window his titles roll
   *  through — three lines of them, narrow enough that he has more to say. */
  herald: { mark: 88, window: 66, textW: 440 },
  /** A copied picture's width (px) by what it shows (`nodeShotBytes`): the
   *  width the subject has in a 1920 px window, so a picture is the same
   *  whatever the window is. Content wider still keeps its own width. */
  shotW: {
    /** The Routine page's log and one battle of it. */
    battleList: 907,
    /** The Teams page's Gear tab. */
    teamGear: 1492,
    /** A battle plan card. */
    planCard: 938,
    /** An Optimizer tab. */
    optimizerTab: 1360,
    /** A champion's skills dialog. */
    skills: 852,
    /** The three mastery trees. */
    masteries: 724,
    /** The pace graph, at its window's first size. */
    pace: 868,
  },
  /** A page manual: the picture's share of the dialog, and the widest its
   *  text runs, so a line stays easy to read beside a narrow card. `whole`:
   *  a list fitted to its page's window (`FitScroll`) stands as tall as it is
   *  in a picture. */
  manual: {
    shotShare: "58%",
    textW: 760,
    whole: {
      "& [data-fit-min]": { height: "auto !important" },
      "& [style*='max-height']": { maxHeight: "none !important" },
    },
    /** Room over a graph for the numbers of the icons above it. */
    graphRoom: { "& div:has(> svg[role=img])": { pt: 3 } },
    /** The plan's kit rail (px), wide enough that IN ends a row: its number
     *  then stands right of it and not beside "ally IF". */
    kitRailW: 264,
    /** What a slot's tile gets on top of its least width in a picture. */
    slotRoom: 56,
  },
  /** How far a dialog's scrim pushes the page back (alpha over near-black).
   *  MUI's 0.5 is tuned for a light page; this app's ground is already dark,
   *  and since the elevation wash came off (MuiPaper) a navy plate needs the
   *  page darker behind it than that to lift at all. */
  scrim: 0.62,
  /** A BATTLE row's trailing tracks ("the width
   *  reserved … is way too big"): it carries one `OutcomeMark` and one ⋯,
   *  never a word badge, so the pick row's general tracks were mostly air.
   *  A row showing a clock sizes its time track by the clock itself
   *  (`battleTracks`): "10:54" is far narrower than "11:58 PM". */
  battleRow: {
    status: 28,
    actions: 36,
  },
  /** The account menu's rows: no badge, and up to four buttons. */
  accountRow: {
    status: 0,
    when: 0,
    actions: 124,
  },
  /** The one row every list you PICK FROM is built out of — run history, past
   *  battles, the fight archive, saved configs, teams, starred enemies
   *  (`PickMenuRow`, components.tsx). Fixed tracks, so a menu mixing a
   *  six-portrait team row with a one-portrait champion row still has every
   *  column beginning at one x.
   *
   *  `when` fits "yesterday" and "11:40 AM" at the hint size; `status` is
   *  ONE word badge plus ONE mark and stays RESERVED when a row carries
   *  none, which is what keeps the detail line from shifting between rows.
   *  `actions` reserves two icon buttons — they are dimmed at rest and lit on
   *  hover or focus, so the space must exist whether or not they are lit.
   *
   *  The menu's width is DERIVED from these (`slots.historyMenu`): the
   *  tracks plus a floor for the name. It used to be a flat 560, and after
   *  the reserved tracks the name kept 122px — ten characters — which is why
   *  every row read "Champion no lo…". Widen a
   *  track now and the menu widens with it; the name never pays. */
  pickRow: {
    /** A FIXED track, not a floor: one word badge ("Lost") beside one glyph
     *  mark (the boss, a partial run). A state that is not a word — partial,
     *  theorycraft, boss — is a `StatusMark` (a glyph with the word in its
     *  hover), which is what makes two of them fit where two word badges
     *  ran to 120 and took it from the name. A
     *  third fact belongs in the row's hover. */
    status: 92,
    when: 84,
    actions: 56,
    /** The SUBMENU chevron's column, at the row's trailing edge — the glyph's
     *  own width (`fontSize="small"` is 20px) and nothing more.
     *
     *  Reserved on EVERY row of a list where any row has one, so the rows
     *  that do not still line up with the rows that do:
     *  a chevron that sat only where it was needed landed at a
     *  different x on each row. It gets NO toolbar gap either — the marker
     *  belongs to the row's edge, and a gap in front of it read as a column
     *  of its own ("the space reserved for that looks awfully big still"). */
    submenu: 20,
    /** The least the NAME column gets. A pick menu is exactly as wide as
     *  its tracks plus this, so the widest fixed thing on the row never
     *  squeezes the one thing being read. */
    nameMin: 200,
    /** In a window too narrow for the tracks: the name's basis, and how much
     *  harder the faces' empty space shrinks than the name does — so the
     *  faces give up their empty left part first. */
    nameFloor: 96,
    faceShrink: 8,
    /** The row's own vertical padding and its floor, so a one-line row and a
     *  two-line row keep the same pitch down the list. */
    padY: 0.5,
    minH: 46,
    /** How far the resting actions are faded. Visible enough that a row reads
     *  as having them, quiet enough that a list of ten does not read as a
     *  wall of icons. */
    restOpacity: 0.25,
  },
  /** A `StatusMark` — a state drawn as a glyph, the word in its hover: the
   *  box (px) and the glyph inside it. Sized so a word badge and a mark
   *  share the pick row's status track with room to spare. */
  statusMark: STATUS_MARK,
  statusMarkGlyph: 16,
  /** How far a `quiet` mark is faded — the ones that sit on MOST rows of a
   *  list (a fight's outcome). Present and readable, but not competing with
   *  the name for attention the way a column of full-strength red did. */
  statusMarkQuiet: 0.72,
  /** The Enemy card's stage button: a stage label is the game's own text and
   *  runs long, so the button is capped and ellipses rather than stretching
   *  the card. */
  stageButton: 260,
  /** The Stats tab's enemy column reserves this much (px) to the right of
   *  every value for the bracketed "what you need" that only RES and ACC
   *  carry. RESERVED ON EVERY ROW, not sized to content: a track that grew
   *  only where a bracket exists pushed those two rows' real values left of
   *  the eight others, so the one column you scan down stopped lining up.
   *  Wide enough for "(1.234)". */
  debuffNeedTrack: 54,
  /** The room above the Stats table's headings under the Damage block. */
  statsBlockGap: 2,
  /** …and this much (px) for the VALUE beside it. Capped because the widest
   *  thing the column ever holds is an eHP in the tens of millions
   *  ("31.331.823"), and a track sized to its content stretched the table. */
  enemyValue: 92,
  /** The Stats tab's Arena range line: tight, so it ends inside the cell's
   *  own padding — at the hint role's normal line it overhung the last row
   *  and gave the table a vertical scrollbar. */
  arenaRangeLine: 1,
  /** The enemy column's HEADER — a stage label is the game's own text and runs
   *  long ("Champion Proving Grounds · Stage 27"). Capped to exactly what the
   *  column's BODY needs (value track + `gap.wrap` + bracket track) so the
   *  header can never be the thing that widens the column: it sits at the same
   *  width as Reachable and Current beside it and middle-ellipses past that.
   *  Derived, not a fourth number to keep in step.
   *  `gap.wrap` is a SPACING unit, so it goes through `SPACING_PX` to become
   *  the pixels the other two terms already are. */
  get enemyHeader() {
    return this.enemyValue + this.gap.wrap * SPACING_PX + this.debuffNeedTrack;
  },
  /** Stats tab: priority slider width; the share bar's height/max width. */
  prioritySlider: 150,
  /** The Stats sheet's priority slider, narrower, so the sheet fits a
   *  1024 px card unpaged. */
  prioritySliderStats: 80,
  /** Stats tab: the tie tolerance slider — 0..20 % in 0.05 steps is 400
   *  stops, so 400 px gives every stop its own pixel under the mouse. */
  toleranceSlider: 400,
  /** One-click 0/100 snap buttons flanking each priority slider (width). */
  prioritySnap: 34,
  /** Scenario tab: a skill's slider in the rotation — narrower than a stat's
   *  priority, the row also carries the skill's name and its share. */
  rotationSlider: 110,
  shareBar: { h: 16, maxW: 560 },
  /** Banded slider (glyph floors): the value slider over a two-tone range
   *  track (normal-glyph region + enhanced/rarer-glyph region). One home for
   *  its geometry so every row reads identically. */
  bandedSlider: {
    /** Slider track width (px). */
    width: 168,
    /** Band-track height (px) painted behind the slider. */
    bandH: 6,
    /** The editable value readout's width (px). It is a NUMBER field, so it
     *  has to hold the value AND the hover stepper AND the unit adornment —
     *  at the old text-only 58 the number was pushed out of sight entirely.
     *  Widest value "1.050" (~40) + the hover
     *  stepper (16) + the input's own padding. The unit is NOT in here — it
     *  follows the field as its own label, so the browser-drawn stepper can
     *  never land between a value and its unit. */
    readout: 86,
    /** The unit label's reserved slot (px) after the readout — held even for
     *  a kind with no unit, so every row ends at the same x and the controls
     *  after it (the `exact` toggle, the reset) stay aligned. */
    unit: 20,
  },
  /** Tie-breaker editor: reserved row height — moving keys between the
   *  active and available rows must never shift the layout below. */
  tieBreakRow: 38,
  /** Saved-config row in the Manage dialog: reserved height so switching a
   *  name into its rename field never shifts the rows under it. */
  configRow: 52,
  /** The Sets row's trim geometry: the gap it spaces icons with, and the
   *  width to reserve for the "+N" chip that replaces what does not fit.
   *  Both are read by the row's measure pass, so they cannot be guessed at
   *  the call site. `gapPx` DERIVES from `gap.wrap` — the row spaces with
   *  that token, so the measure must not carry a second copy of the number. */
  setsRow: {
    get gapPx() {
      return CONTROLS.gap.wrap * SPACING_PX;
    },
    /** First-pass fallback only: the real chip is measured once it is on
     *  screen. Its own geometry (`microHeight`-tall, `px: 0.75`) plus a
     *  two-character label. */
    overflowChipPx: 30,
  },
  /** The multiplicity badge riding a set icon's bottom-right corner
   * Small enough to leave the art readable, with its own ring
   *  so it survives sitting on any colour. */
  /** A black-market item's picture inside a line of text (brews, chickens). */
  itemIcon: 22,
  setCount: {
    /** The pill's diameter. Sized so a two-digit count still reads at a
     *  glance — the first cut at 13px was legible only when zoomed. */
    size: 16,
    pad: 0.375,
    radius: 8,
    font: "0.6875rem",
  },
  /** Gear iconography (set webp assets + slot SVGs) — one size ladder. */
  gearIcon: {
    /** Inline set icon in table cells / select rows (px). A badged count
     *  hangs off its corner, so the row reserves a little room around it. */
    set: 22,
    /** Set tile icon in the Sets exclude grid (px). */
    setTile: 26,
    /** Slot glyph inline (px). */
    slot: 20,
    /** Slot glyph in the 3×3 Slots grid (px). */
    slotCell: 30,
    /** Set require/ban-grid tile footprint (px) — a column ToggleButton,
     *  icon-only + reserved state line (names live on the hover plate). */
    tileW: 64,
    tileH: 60,
    /** The exclude glyph in a set tile's corner (px). */
    setBan: 15,
    /** Its padding around the glyph (spacing units): a hit area past the art. */
    setBanPad: 0.25,
    /** The ▾ after a set tile's count, which says the line is a press. */
    setStateMark: "1.2em",
    /** A set tile's state line, the press that changes its count (px). */
    setStateLine: 16,
  },
  /** Gear page: piece-card grid minimum column width (px). */
  gearCardMin: 280,
  /** Scenario effect pickers: in-game status icon sizes — chip-inline and
   *  popover row (px) — and the popover's scroll cap (px). */
  /** `nameW`: the effect catalogue's name track (px) — fixed, so every
   *  row's buttons line up; a longer name ellipses and unrolls on hover. */
  statusIcon: { chip: 18, row: 22, inline: 16, popoverMaxH: 480, nameW: 150 },
  /** A `PickChip`'s floor (px) when its row squeezes it: room for the art,
   *  a few letters and the ✕. Below this the parts overlapped rather than
   *  the name ellipsing. */
  pickChipMinW: 96,
  /** A month calendar's day cell (`DayCalendar`), px. */
  calendar: { cell: 32 },
  /** Mastery tree editor (Champion tab): node icon size, fixed cell width,
   *  and the summary row's inline icon size (px). The cell HUGS its icon
   *  (it used to be twice the icon's width, so the
   *  tree read as scattered dots instead of the game's own dense grid); the
   *  slack left over is the gutter between neighbours. */
  masteryIcon: 40,
  /** A skill's art inside the closed damage-skill picker, beside its name. */
  skillPickIcon: 20,
  masteryCell: 52,
  masteryInline: 22,
  /** A tree's cell in a hover plate, where the icons are `masteryInline`: the
   *  three trees fit the wide plate (`tipWideW`). */
  masteryCellPlate: 28,
  /** The optimizer's champion-picker button: tall enough for the star
   *  avatar + two-line name/faction block (matches the champ-table rows). */
  champPickerHeight: 44,
  /** Champ avatar with integrated rank/ascension stars (champ table etc.).
   *
   *  Every champion PORTRAIT size in the app lives here — the four that used
   *  to be raw numbers at their call sites included. `check:ui` does not
   *  police `size` on our own primitives (GameIcon/ChampAvatar take geometry
   *  data, not a look), so nothing failed the build; the sizes had simply
   *  drifted apart where nobody could see them side by side. */
  avatar: {
    /** Avatar box in table rows (px, inner icon; border adds 5). */
    table: 34,
    /** `ChampAvatar`'s own default — the size a caller that names none gets
     *  (the Teams rows). */
    default: 30,
    /** In place of a 3D model this PC has not got. */
    model: 96,
    /** The portraits in a PICK ROW's face strip.
     *
     *  The CHAMPION CARD's portrait (`avatar.table`, which is what
     *  `ChampSummary` draws and so what the Champions screen's cards show),
     *  deliberately — a fight row's faces ARE its identity now, so they are
     *  read the way those cards are read, not skimmed.
     *  Stated as that token rather than as 34, so the two move
     *  together: the reason they match is the point.
     *
     *  Still well under the default: six share one row with the name being
     *  read, and at `avatar.default` a six-face strip was 170px of a 560px
     *  menu, leaving the name 122px — which is why every long row ellipsed
     *  after two words. */
    get pickRow(): number {
      return CONTROLS.avatar.table;
    },
    /** The OPPONENT faces on a pick row: the team's size. Our team beside
     *  theirs is one size on both sides (retiring the
     *  smaller opponents) — the row's order and each side's
     *  name over its faces tell them apart, not a step in size. Its own
     *  token still: an opponent-only strip and the column it holds
     *  (`enemyFaceStrip`) are sized by it. */
    get pickRowEnemy(): number {
      return CONTROLS.avatar.table;
    },
    /** Battle screen: the selected unit's portrait in the detail panel, and
     *  the smaller one in the turn-order forecast strip. */
    battlePanel: 32,
    battleTurn: 16,
    /** The champion CARD's portrait — board and video alike. One renderer
     *  draws both and the video stage is measured, so this is a layout
     *  contract: change it and the exported frames change with it. */
    card: 28,
    /** The rarity ring's stroke (px). */
    ring: 1.5,
    /** Star glyph font size (px) and per-star overlap (px, negative ml). */
    starFont: 12,
    starOverlap: -5,
    /** How far the star row overhangs the avatar's top edge (px). */
    starLift: -8,
  },
  /** Champion table: fixed column widths (px) — the layout must not
   *  re-negotiate while virtualized rows mount (the "wiggle"). */
  champTable: {
    row: 48,
    viewH: 520,
    /** The search's least width on a phone's one toolbar line (px). */
    phoneSearchMin: 96,
    /** How long (ms) after the last scroll event a scroll counts as OVER.
     *  While one is in flight, cells the wheel drags in past the overscan
     *  buffer are drawn as skeletons (`useRealized` in champTable.tsx); at
     *  this idle they fill in. A wheel notch's next event lands well inside
     *  it, so a normal scroll never sees a skeleton pop. */
    scrollIdleMs: 120,
    name: 210,
    /** The two-line name block's line height. */
    nameLH: 1.15,
    /** The role column: a glyph and its word ("Support" is the widest), plus
     *  the sort arrow every sortable header carries. */
    role: 104,
    /** Sized to the HEADER, not the value: every one of these carries a
     *  TableSortLabel, whose sort arrow claims ~18px beside the text. Sized
     *  to "60"/"103%" instead, the widest labels ("Lv", "C.RATE", "C.DMG")
     *  overflowed their own nowrap cells and were cut mid-word — the table
     *  scrolled, but scrolling to the end still showed "C.DM". */
    level: 62,
    stat: 82,
    /** Derived columns (eHP, Ignore DEF): wider headers than a stat label. */
    derived: 106,
    /** The Damage column. Sized to the VALUE for once, not the header: a
     *  big hitter's expected damage runs to seven digits with separators
     *  ("1,240,000"), which is wider than "Damage" plus its sort arrow. */
    damage: 124,
    gear: 180,
    /** The identity columns: one icon each (blessing, relic, bottom-row
     *  mastery) — sized to the HEADER word like the rest, not the icon. */
    blessing: 72,
    relic: 72,
    mastery: 72,
    /** The aura column. Sized to the VALUE, not the header: a clause reads
     *  "+33% ATK (Arena)", and several champions carry two of them. */
    aura: 168,
    tags: 96,
    /** "Last used" — a clock glyph and a short age ("5mo"). */
    lastUsed: 88,
    /** The widths a table too wide for its
     *  box tries first. Each is its header word or its widest value plus
     *  the narrower padding (`cellPad`, theme spacing), whichever is more —
     *  the sort arrow hangs outside the word (`COMPACT_TABLE_SX`). The role
     *  is its glyph. */
    compact: {
      cellPad: 0.75,
      name: 188,
      role: 48,
      level: 52,
      stat: 66,
      derived: 84,
      damage: 82,
      gear: 132,
      relic: 52,
      blessing: 68,
      mastery: 64,
      aura: 136,
      tags: 84,
      lastUsed: 72,
    },
  },
  /** Results table: fixed column widths (px) — live refreshes (best-so-far
   *  every few seconds) must redraw in place, never re-negotiate columns.
   *  A build's diff stands UNDER its value where the pane is narrow, so a
   *  column is as wide as the wider of its value and diff slots plus the
   *  cell's padding; where the widest table fits with the diff BESIDE the
   *  value, it is both slots and `oneLineGap`. The same for every champion
   *  at one width. Sized to the widest real content in each class. */
  resultsTable: {
    /** The table always keeps room for its header row, `tableRows` results
     *  and the reference rows; the open build's field under it scales down
     *  to fit what is left, never above its own size. Its buttons keep
     *  theirs: a control is never scaled.
     *  Not fitting even at `minScale`, they stand at their own size and the
     *  card's body scrolls. */
    fit: { tableRows: 5, minScale: 0.5 },
    /** The HOLD column — the app's leftmost answer to "is this build mine?".
     * It carries the hold press and, beside the
     *  score, the contested-gear mark; sized for one `small` IconButton with
     *  no padding to spare, since it sits before the rank and must not push
     *  the numbers right. */
    hold: 34,
    /** The rank's own track in it, up to three digits: the marks beside it
     *  stand on one line down the table. */
    rank: 24,
    /** The whole rank column at its widest: the rank, a reference row's
     *  marks and its hide press. Counts toward the one-line threshold. */
    indexCol: 72,
    /** "100.0%" beside the contested mark's lane: the least the column takes,
     *  so a run landing never widens it. */
    score: 82,
    /** Set icons + their ×N count badges. The row is ONE line and clips
     * — this is the width three badged sets need, and a build
     *  fielding more fades out into its hover panel rather than wrapping. */
    sets: 170,
    /** Around a row's set icons: it adds nothing to the column's width (a
     *  table cell grows to its content), so the column stays `sets` wide
     *  for every champion and the row trims to "+N" inside it. */
    setsBox: { width: 0, minWidth: "100%" },
    /** Which alternative produced a build: "Alternative N" plus the grant
     *  pairing's two icons, whose NAMES live on their hovers — sized for
     *  that, not for the names, which no honest column width could have
     *  fitted. */
    origin: 156,
    /** The widest text each stat column's two slots hold, [value, change],
     *  as numbers the table's own formatters print: HP/ATK/DEF ("88.888",
     *  "+88.888"), SPD/RES/ACC, C.RATE/C.DMG ("888%", "+888.8%": a change
     *  keeps its tenth), eHP, Ignore DEF and Damage. A change is never
     *  larger than the totals it compares, so it gets the value's digits:
     *  a narrower sample let one champion's "+27.212" or "-35.2%" widen
     *  its column past the slot, and the table moved on a champion switch.
     *  The slots are MEASURED off these in the cells' own fonts (the
     *  Results tab's probe), so the columns are what the text needs. */
    samples: {
      wide: [88_888, 88_888],
      narrow: [888, 888],
      pct: [8.88, 8.888],
      ehp: [888_888, 888_888],
      ignore: [0.888, 0.888],
      damage: [88_888_888, 88_888_888],
    },
    /** The probe the samples are laid out in: unseen, taking no room. */
    probe: {
      position: "absolute",
      width: 0,
      height: 0,
      overflow: "hidden",
      visibility: "hidden",
      pointerEvents: "none",
    },
    probeRow: { display: "flex", width: "max-content", whiteSpace: "nowrap" },
    /** The cell's own horizontal padding a column must also carry
     *  (px:1 → 8+8). */
    cellPad: 16,
    /** Between a value and the diff beside it, on one line (px). */
    oneLineGap: 8,
    /** The lane after an eHP or Damage value for its anomalous mark (px):
     *  reserved in every row, so the values keep one right edge. */
    anomLane: 16,
    /** The anomalous mark: the glyph the stats' own labels carry (⚔ damage
     *  dealt up, 🛡 damage taken down — `anom.*` in the catalogs). */
    anomGlyph: { dealt: "⚔", taken: "🛡" },
    /** The rule under the reference rows, thicker than a row's own line. */
    rule: 2,
    /** A header that takes two lines when the diffs stand under the values. */
    twoLineHead: { display: "inline-block", width: "min-content", whiteSpace: "normal" },
  },
  /** Champion portrait-grid cell (champion table's grid view): cell/avatar
   *  sizes (px), the reserved name band under the avatar (px; up to two
   *  clamped lines at `nameFont`/`nameLineHeight`), and the band's
   *  horizontal gutter (spacing units) that keeps long labels off the
   *  neighbouring cells. */
  champGrid: {
    /** Cell is SQUARE and its budget is exact: starPad 8 + avatar box 75
     *  (72 + 2×1.5 ring) + name band 28 = 111, +5 slack.
     *  The portrait carries the cell — it is the thing being chosen — so it
     *  takes the extra room rather than the name band,
     *  which is already sized to two clamped lines. */
    cell: CHAMP_GRID_CELL,
    /** The cell's WIDTH, which is NOT its height. The height is a fixed
     *  budget (star overhang + avatar box + a two-line name band); the width
     *  only has to hold the 75px avatar box and the name band's gutter, so
     *  making the cell square spent 37px per column on nothing
     *  ("too much gap left/right of the portrait"). Narrower cells
     *  also fit more columns in a given pane, which is what a roster beside a
     *  team actually needs. */
    cellW: CHAMP_GRID_CELL_W,
    gap: CHAMP_GRID_GAP,
    avatar: 72,
    nameFont: 10,
    nameBand: 28,
    nameLineHeight: 1.25,
    namePadX: 0.75,
    /** Top padding (px) that reserves the star row's OVERHANG inside the
     *  cell. The stars are absolutely positioned at `avatar.starLift` (-8)
     *  above the avatar box, so without this they paint outside the cell and
     *  the selection border cuts through them.
     *  8 = the lift; the glyph's own ink starts below its em box top. */
    starPad: 8,
    /** The identity marks (affinity, blessing, relic) in the avatar's bottom
     *  row — small enough to leave the face. Three chips at this size sit
     *  inside the 72px portrait with room to spare. */
    identityIcon: 18,
    /** Air between the identity marks hanging below the avatar and a
     *  one-line name under them (px). */
    nameClear: 2,
  },
  /** Result piece cards (the SFC gear-inspector layout): icon column left
   *  (rarity frame + star row + level chip, wearer below), aligned stat
   *  table right. Star glyphs reuse the `avatar` star ladder. */
  gearCard: {
    /** Card width bounds (px) in the 3×3 detail field. The max is the card's
     *  own content width (icon column + stat table + padding) so cards hug
     *  their content instead of stretching into slabs on a wide window.
     *  The MIN must fit the full substat row or the stat column's clipped
     *  overflow shaves the mythical ring's right edge (reported, and again
     *  when this was 3px short):
     *    stat table 165 = columns 41+40+14+50 (145) + 3×4 gaps (12)
     *                     + 2×4 row pad (8)
     *    + icon 60 + col gap 12 + 2×12 card pad = 261, +2 slack.
     *  Was 274 on a 176px table — the columns are now sized to the corpus's
     *  real worst case and the gaps are tight, which is the 11px. */
    minW: 263,
    maxW: 279,
    /** Art placeholder while the real piece art loads: SLOT glyph share of
     *  the box (the distinguishing art) + the corner set icon's share. The
     *  set icon rides ON the placeholder (bottom-left, clear of the level
     *  badge) over a FLAT card-coloured chip.
     *
     *  It used to wear a radial halo fading to transparent, plus a little
     *  transparency of its own, meant to sit it "in" the tile. Both worked
     *  against the one thing the cue has to do — be legible: the fade left
     *  the icon's edges on bare card, and the opacity dimmed the art itself
     *  rather than only its backdrop. Opaque
     *  backing, full-strength art. */
    placeholderSlotFrac: 0.62,
    placeholderSetFrac: 0.42,
    /** Inset (px) of the set chip's backing around the icon, so the flat
     *  chip reads as a deliberate plate rather than a tight crop. */
    placeholderSetPad: 2,
    /** Empty-slot placeholder minimum height (px) so a row of skipped slots
     *  still reads as card-sized fields, not a collapsed strip. */
    emptyMinH: 116,
    /** A row of the Optimizer's 3×3 Pieces field (px): the tallest card a
     *  slot holds — the main stat (an ascension rides on its line) and four
     *  substats, measured on the demo account with every piece ascended.
     *  Every row is at least this tall whatever it holds, so the field, and
     *  the Results tab's line between its two cards, is the same for every
     *  build and for none. */
    fieldRowH: 149,
    /** The sellfile verdict a card wears: a keep/sell WASH over the whole
     *  card, plus the deciding rule's name under it.
     *
     *  The wash is deliberately fainter than the pool inspector's verdict
     *  band (0.12): that band is one row on a panel the user opened to read
     *  verdicts, while this paints EVERY card on the Gear screen at once, and
     *  at the band's strength a full grid reads as a red-and-green wall that
     *  drowns the rarity frames. Strong enough to group at a glance, weak
     *  enough to stay a backdrop.
     *
     *  A piece the sellfile never judged wears NO wash — absence of colour is
     *  how "no verdict" stays distinct from "kept". */
    sfcTintAlpha: 0.07,
    /** Compare mode ("Scope"): how far a COMPANION recedes — gear that
     *  competes with a sold piece, shown as context beside it. SFC's own
     *  value, and it earns it: far enough back to read as secondary at a
     *  glance, near enough that the substats stay legible, which is the whole
     *  point of putting the alternatives on screen. Unrelated gear is not
     *  dimmed but HIDDEN, so there is no third step to tune. */
    sfcCompanionOpacity: 0.65,
    /** The rule caption's reserved height (px), and the line box that fills
     *  it. RESERVED, not conditional: cards must not change height when a
     *  sellfile lands or when one piece names a rule and its neighbour does
     *  not. Height and line-height are ONE value — a caption whose text box
     *  differed from its reserved slot would sit off-centre. */
    sfcRuleH: SFC_RULE_H,
    sfcRuleLine: `${SFC_RULE_H}px`,
    /** Card padding / icon↔stats gap / stacked row gap (spacing units). */
    pad: GEAR_CARD_PAD,
    colGap: 1.5,
    rowGap: 0.75,
    /** Gear icon box (px, outer), its border (px) + corner radius (theme
     *  multiple), and the art inside it — the art FILLS the box (box − 2×
     *  border), so the rarity border is drawn around the gear piece itself
     *  rather than around a padded tile. */
    iconBox: 60,
    iconBorder: 2,
    radius: 1,
    iconArt: 56,
    /** State-mark badge line height — the glyph centers in its own box. */
    markLineHeight: 1,
    /** Level-chip horizontal padding (spacing units). */
    levelPadX: 0.5,
    /** Wearer avatar inner size (px — ChampAvatar adds its border). */
    avatar: 26,
    /** Storage-source badge square on the avatar corner (px). */
    sourceBadge: 15,
    /** How far corner chips overhang their box edge (px). */
    badgeOut: 6,
    /** The chaos-ore rework badge riding the icon box's TOP-RIGHT corner —
     *  the one corner no other cue claims. A CIRCLE where every neighbour is
     *  a rounded rect: it marks a piece's HISTORY, not a number you read off
     *  it, and the different shape says so before the glyph is even legible.
     *
     *  It overhangs the box's right edge by `badgeOut`, exactly as the level
     *  chip overhangs the opposite corner, and wears that chip's ground, ring
     *  and ink — the pair reads as one vocabulary. */
    rework: {
      /** Diameter (px) — large enough for the glyph to read at card size. */
      size: 16,
      /** Glyph size (px) inside that circle. */
      font: 11,
      /** Fully round — the shape that separates it from the rectangular
       *  level and state chips sharing the same box. */
      radius: "50%",
      /** The glyph centers in its own box, like the state mark's. */
      lineHeight: 1,
      /** Distance from the box's top edge (px). NOT the mirror of the level
       *  chip's -`badgeOut`: the star row hangs past that same edge (centred,
       *  at `avatar.starLift`), so a badge lifted that high would sit right in
       *  the outermost star's lane. Pushed INSIDE the box instead — the
       *  overhang is horizontal only.
       *
       *  This does not fully clear the stars: a six-star row still grazes the
       *  badge's top-left arc by ~1px, which the circle's own ground covers.
       *  Widen that margin here if a future star treatment grows. */
      top: 2,
    },
    /** The tag rail: the piece's tag marks run DOWN the card's left
     *  gutter, inside the padding and left of the icon box, so a tagged
     *  card is the same card as a bare one. Px from the card's left edge —
     *  the dot centred in the gutter the card padding leaves, COMPUTED from
     *  the two tokens it depends on so a padding or dot-size change moves
     *  the rail with them instead of leaving it stranded. */
    tagRailX: (GEAR_CARD_PAD * SPACING_PX - DOT_SIZE) / 2,
    /** Stat-table column widths (px): name · value · roll circle · glyph.
     *  Sized to the longest content the CORPUS can produce, measured in the
     *  row's own font — a wider column is dead space between a
     *  stat and its number, a narrower one truncates:
     *    name  "C.DMG" 38.4 — the longest stat label there is
     *    value "4.080" 38.0 — a main stat's max (substats top out at 565)
     *    roll  a circle, not text: this IS its diameter
     *    glyph "+100%" 47.4 — the widest of the flat max (+1.050, 46.4) and
     *          the percent one; 40 was under-sized and clipped both.
     *  Each carries ~2px of breathing room, no more. */
    statName: 41,
    statValue: 40,
    roll: 14,
    glyphW: 50,
    /** Enhanced-glyph tier dot (px) beside the glyph value — marks a
     *  rare/epic/legendary glyph (above the common ceiling for the rank). */
    glyphDot: 5,
    /** Mythical-substat row accent (mirrors SFC's grid-inspector treatment):
     *  error-tinted fill (alpha), a crisp error ring, and a soft corner radius
     *  (theme-shape multiple). The ring is drawn INSET (px): the stat column
     *  clips its overflow, so anything painted outside the row (an outline, a
     *  spread glow) loses that edge against the card border. The row padding
     *  (spacing units) applies to EVERY substat row, accented or not, so the
     *  ring gets breathing room without shifting a single column. */
    mythBgAlpha: 0.12,
    mythRing: 1,
    mythPadX: 0.5,
    mythRadius: 0.5,
    /** Substat rows a card ALWAYS reserves — the game's maximum. A piece with
     *  fewer lines leaves the remainder blank instead of shrinking, so card
     *  height never wiggles with substat count and a
     *  row of cards keeps one baseline. */
    subRows: 4,
    /** The main-stat header line's reserved height (px) — held even when a
     *  piece has neither a primary nor an ascension line, so the divider and
     *  the substats below it never lift. */
    mainRowH: 21.91,
    /** One reserved substat row's height (px): caption line + the row's own
     *  vertical breathing room. Must match what a real row occupies, or the
     *  reserved block and the drawn rows disagree. */
    subRowH: 20,
  },
  /** The piece inspector's accordion + virtualized card grid (SFC
   *  gear-inspector layout): fixed slice heights are what make the window
   *  math exact — scrolling must never re-measure (the champ-table rule). */
  inspector: {
    /** Scroll viewport height — the dialog is a fixed-height workspace. */
    viewH: "64vh",
    /** The viewport's assumed size (px) for the FIRST paint, before the box
     *  has been measured. A grid seeded at 0 renders one frame as a single
     *  narrow column holding one row, then reflows into the real grid the
     *  moment the measurement lands — which reads as the screen drawing
     *  itself twice. Seeded, the first paint is
     *  already close enough that the correction is invisible.
     *
     *  Deliberately GENEROUS: too small leaves a gap under the fold for a
     *  frame, while too large only renders a few rows that are about to be
     *  needed anyway. The champ table seeds the same way (`T.viewH`). */
    seedW: 1600,
    seedH: 900,
    /** Accordion group header slice height (px), incl. the gap under it.
     *  Both accordion levels share it, so the slice maths stays one number. */
    headerH: 40,
    /** How far a NESTED group header (an accessory's set, under its faction)
     *  sits in from the pane edge (spacing units) — the one indent that says
     *  "this belongs to the header above". */
    nestIndent: 2,
    /** Card-grid column gap (px) — one number for BOTH the CSS gap and the
     *  column-count math, so they can never drift apart. */
    gapPx: 8,
    /** One card-row slice (px): card + verdict footer + row gap. Cards with
     *  fewer substat lines top-align inside the reserved height. */
    rowH: 216,
    /** The verdict footer's reserved height (px) inside a row: badge line +
     *  one why-caption line — fixed so rows never shift while cards reveal. */
    verdictH: 44,
    /** Verdict band tint (alpha on the bucket's palette channel). */
    verdictBgAlpha: 0.12,
    /** Skeleton text-line width (px) for the substat column placeholder. */
    skeletonLine: 130,
  },
  /** The 3×3 mini gear map (Sets-cell hover + champ summary popover). */
  champCard: {
    /** The champion CARD's box (px) — the third champion view (`ChampView`
     *  = "card"), drawn by `ChampCard` around the same `ChampSummary` body
     *  the wearer-avatar hover shows.
     *
     *  Both are FIXED, not min: the card grid virtualizes on a pitch, and a
     *  card that grew for a long faction name or a fourth tag would put
     *  content where the spacers reserved none — the portrait grid's lesson.
     *
     *  Width  = 2×8 card pad + the map column (3×36 + 2×4 gaps = 116) +
     *           12 column gap + the stat table (165, the gear card's own
     *           measured worst case) = 309, +3 slack.
     *
     *  Height is the WORST case measured live (a champion with full stat
     *  sheets, six pieces in six different sets — the longest set legend
     *  and every stat row drawn):
     *           2×8 card pad + identity row 46 + 8 stack gap
     *           + body 304 (the STAT column governs: eight axes + eHP +
     *             Ignore DEF + Damage, taller than the map + its legend +
     *             her aura, which share the map's column)
     *           = 374, +4 slack (sub-pixel row heights round up).
     *  The tags ride the level line (right-aligned, one line, truncated),
     *  so they cost the card no height.
     *  Measured, not estimated: an earlier pass reasoned the stat column
     *  would fit beside the map and clipped eHP, the legend and the identity
     *  lines off every card.
     *
     *  Relic / blessing / mastery ride the NAME line as icons here, so the
     *  spelled-out identity block the hover plate draws (~60px) is not in
     *  this budget — the card is that much shorter for it. */
    cellW: 312,
    cellH: 378,
    /** The card BODY's floor (px): `cellW` less its 2×8 padding. A hover
     *  plate is as wide as its content, so a card with no gear map (a stage
     *  champion, a champion wearing nothing) shrank to its stat column and
     *  broke the name into a letter per line. */
    bodyMinW: 296,
    /** Gap (px) between cards in the grid — the portrait grid's own, so the
     *  two card views read as one family. */
    gap: 8,
  },
  gearMini: {
    /** Cell square (px) and the gear art inside it (px — fills the cell,
     *  same treatment as the card's icon box). */
    cell: GEAR_MINI_CELL,
    art: 32,
    /** Grid gap (spacing units) and the corner level-badge font (px). */
    gap: GEAR_MINI_GAP,
    levelFont: 9,
    /** The rank/ascension star row over each cell (px glyph; six of them
     *  must fit the 36px cell) and the top padding that reserves its
     *  overhang inside the map. */
    starFont: 8,
    starPad: GEAR_MINI_STAR_PAD,
    /** The full rendered map height (px): star overhang + three cell rows +
     *  two gaps — the height a caller reserves for an offscreen map. */
    mapH: GEAR_MINI_STAR_PAD + 3 * GEAR_MINI_CELL + 2 * GEAR_MINI_GAP * SPACING_PX,
  },
  /** The Routine page's log: one line a step said is this tall at least,
   *  so lines with faces and lines without stand alike. */
  routineLog: {
    lineH: 30,
    /** The step column every log row leads with: its chip, three letters
     *  wide (the name is in its hover). */
    stepW: 36,
    /** A battle line's length: the turn mark, up to three digits, and a
     *  span as long as "59m 59s". */
    lengthW: 80,
    /** A battle line's facts (win chance, both powers) at least this wide,
     *  and the same box empty for a hand fight: the points before it end at
     *  one x on every row. `factsChanceW` once the powers are hidden. */
    factsW: 170,
    factsChanceW: 100,
    /** The run's line in the log's head (`RunNowLine`) at least
     *  this wide beside the day buttons, else they all take the line under
     *  the title (px). */
    runLineMin: 240,
  },
  /** The Routine page's columns — the steps, then the run and today with
   *  its log. Chosen by the page's width only, never by the run's state.
   *  `whyMin`: one team's "why" block, three across where they fit. */
  routineCols: {
    /** A step card's width from which its win dots stand beside its name
     *  (below it, on a line of their own). */
    dotsInlineAt: 640,
    /** A step card's width from which its run line shows the game's whole
     *  path (Enemy list › Team picker › …); narrower, only where it is. */
    phasePathAt: 820,
    legsW: 520,
    centerW: 640,
    /** The day's log: wide enough for a battle opened in it — one side's
     *  end-of-battle table whole, the Arena page's detail pane — and for
     *  its widest row, a battle row led by its step
     *  (no sideways scroll in that card). Derived, so a track that widens
     *  widens the column with it. */
    get sideW(): number {
      const c = CONTROLS;
      const chrome =
        (2 * c.gap.wrap + 2 * c.pad.page) * SPACING_PX + c.scrollbar.size + 2 * c.hairline;
      const lead = c.routineLog.stepW + c.pad.box * SPACING_PX;
      return Math.max(c.arena.detailW + chrome, c.battleListMinW + lead);
    },
    whyMin: 300,
    /** The toolbar's presses: one width, idle or playing, so Play turning
     *  into Pause · Finish · Stop moves nothing. */
    pressW: 200,
  },
  /** The gear statistics' two charts (px). */
  gearStats: {
    /** The cost bars' tallest bar; the value line above it and the level
     *  line below are text and add their own height. */
    plotH: 150,
    /** One roll-grid cell, and its least width before the grid scrolls. */
    heatCellH: 30,
    heatCellMin: 44,
    /** The deepest a cell's fill goes: light text stays readable on it, as
     *  on the arena heatmap. */
    heatMaxAlpha: 0.55,
    heatMinAlpha: 0.08,
  },
  /** The arena figures — the Routine page's arena cards and the Arena
   *  page's record (px). One group so a figure's columns line up with the
   *  one beside it. */
  arena: {
    /** The week chart's drawing box and the room its axis labels take —
     *  across for the labels, above and below only half a label's height. */
    chartW: 640,
    chartH: 120,
    chartPad: 36,
    chartPadY: 8,
    /** The band under the plot that names each week. */
    chartAxisH: 16,
    /** At most this many names in that band; more points name every few. */
    chartLabels: 8,
    chartLine: 2,
    chartDot: 4,
    /** One heatmap cell, and the team-name column left of them. */
    heatCellH: 44,
    // 180 = a name, and the leave-out glyph at its end (Matchups).
    heatNameW: 180,
    /** A season fact's least width, and the chart's axis words
     *  (px) — drawn unscaled, never under 11 px. */
    factW: 120,
    axisFont: 11,
    /** How many battles a champion needs before her cell can be marked the
     *  best of its column (Champions): one lucky battle leads nothing. */
    bestMinGames: 3,
    /** A Matchups cell's least width, the teams it shows (all teams beside
     *  them), and how often a champion must have been met to get a row. */
    heatCellMin: 88,
    matchTeams: 6,
    matchMinMet: 2,
    /** Overview: the least width of a card before the row wraps, and the rows a
     *  top-ten card shows. */
    cardMin: 420,
    topRows: 10,
    /** Battles: the list's and the detail pane's basis — side by side when
     *  both fit, the detail under the list when not. */
    listW: 720,
    detailW: 720,
    /** The list and the battle side by side from this page
     *  width (px), each from its basis; narrower, a battle opens under its
     *  row. The list's basis holds a battle row whole (two face strips,
     *  its result and time): narrower, its time was cut off. */
    sideBySideW: 1040,
    sideListW: 640,
    sideDetailW: 360,
    /** Head to head: Teams played and the enemies met again stand side by
     *  side from this basis each (a 1920 window), stacked under it. */
    bookTableW: 680,
    /** An end-of-battle table's damage column. */
    dealtW: 150,
    /** Its name column's floor: the chevron, the face and a few letters of
     *  the name, so a narrow window cuts the name rather than losing it. */
    nameMin: 140,
    /** The stripe down a side's left edge, in its bar's colour, so ours and
     *  theirs read as two panels and not as one long table (px). */
    sideEdge: 3,
    /** Under this many battles a cell, a team or a champion says nothing. */
    fewBattles: 5,
    /** A chance or win-rate bar, and the number beside it. */
    barW: 84,
    barH: 6,
    numW: 48,
    /** The points of chance a step needs to fill its half of a `ShiftBar`. */
    shiftFull: 25,
    /** Under this window width the routine's toolbar shows glyphs. */
    narrowPx: 1000,
    /** One team tile on a leg card, at least; the grid fits as many as the
     *  card is wide. */
    teamTileMin: 200,
    /** One draft step (pick, ban, leader) tile, at least: its one line
     *  (number, face, name, side, seconds, reason); they wrap. */
    draftStepMin: 260,
    /** A step's number ("10") or its ban/leader mark: one width, so the faces
     *  line up. */
    draftStepNum: "4ch",
    /** A leg's today dots: how many at most, and the space between them. */
    dayDots: 12,
    dotGap: 0.375,
  },
} as const;

/** The pick menu's width: every fixed track of a `PickMenuRow`, the name's
 *  floor, and the gaps between the five tracks — `slots.historyMenu` reads
 *  it. A function rather than a getter on `slots` because the tracks live
 *  on `pickRow` and the strip on the root, and a getter's `this` is only
 *  ever its own object. */
function pickMenuWidth(): number {
  const { pickRow, gap, pad } = CONTROLS;
  const tracks =
    CONTROLS.historyFaceStrip +
    pickRow.nameMin +
    pickRow.status +
    pickRow.when +
    pickRow.actions +
    pickRow.submenu;
  // A MenuItem's own horizontal padding is MUI's 16px — the `page` step.
  // FOUR gaps, not five: the submenu marker hugs the row's trailing edge.
  return tracks + 4 * gap.toolbar * SPACING_PX + 2 * pad.page * SPACING_PX;
}

/**
 * The marker class that turns a ToggleButton into the icon-only tile — as
 * tall as it is wide (see the `MuiToggleButton` override below). ONLY
 * `TileToggle` in components.tsx sets it — a call site names the control it
 * wants, never the class, and never the geometry.
 */
export const TILE_TOGGLE_CLASS = "skin-tile-toggle";
/** The WORD tile: a tile that holds lines of text (an event's milestone),
 *  as big as its words. ONLY `TileToggle` sets it. */
export const WORD_TILE_CLASS = "skin-word-tile";
/** The VIEW FLAG tile (`FlagTile`): no frame, lit while on, so an icon-only
 *  "show this" never reads as a button that acts or as one picked value
 *  among others. ONLY `FlagTile` sets it. */
export const FLAG_TILE_CLASS = "skin-flag-tile";

/**
 * A LOCKED team's part of a page. ONLY `LockZone` in
 * components.tsx sets the attribute, while the team is locked. Inside it,
 * every control the lock made dead (`LOCK_DEAD`) shows the "not allowed"
 * cursor — never the pointer, text or grab of the live control — and a press
 * on one pulses the lock. A drag grip says what it is by `DRAG_HANDLE_CLASS`,
 * since a dead grip keeps its grab cursor and nothing else marks it.
 */
export const LOCK_ZONE_ATTR = "data-edit-locked";
export const DRAG_HANDLE_CLASS = "skin-drag-handle";
/** What a lock makes dead: a disabled or read-only control, a drag grip. */
export const LOCK_DEAD = `.Mui-disabled, :disabled:not(fieldset), [aria-disabled="true"], .Mui-readOnly, .${DRAG_HANDLE_CLASS}`;

/** The marker class that paints a bin red (the `MuiCssBaseline` override
 *  below). ONLY `BinIcon` in components.tsx sets it. */
export const BIN_ICON_CLASS = "skin-bin";

/**
 * THE attribute every thing with a menu wears ("one
 * row, one menu"): its menu's title ("CAST skill priority 3"). The `MuiCssBaseline`
 * override below reads it to outline what a right-click would hit, and the
 * open menu reads it to name the thing around its own (`RowMenu`). ONLY
 * `rowMenuProps` in components.tsx sets it.
 */
export const ROW_MENU_ATTR = "data-row-menu";
/** A thing with a menu that is a HEADING with its ⋯ always in sight: no hover
 *  outline. ONLY `rowMenuProps` sets it. */
export const ROW_MENU_HEADING_ATTR = "data-row-menu-heading";
/** Set on a thing while its menu is open: the ring that says what the menu
 *  acts on. ONLY `RowMenu` sets it. */
export const MENU_OPEN_ATTR = "data-menu-open";
/** The class a row's hover-revealed buttons wear (`REVEALS_ON_ROW`). */
export const ROW_REVEAL_CLASS = "row-reveal";
/**
 * A row's own glyphs that its menu also holds: the
 * on/off switch, the NOT pill and the bin. Each wears its class; a surface
 * sets how each shows with `rowGlyphAttr(glyph)` = "off" | "hover" |
 * "always" (the Skill priorities and Battle goal cards' row-buttons menu). With no attribute —
 * the factory setting — the switch and the bin show when the row is pointed
 * at, a group's NOT too, and a line's NOT only while it is on. A glyph in
 * its ON state (a thing switched off, a NOT that negates) always shows.
 */
export const ROW_GLYPHS = ["switch", "not", "bin"] as const;
export type RowGlyph = (typeof ROW_GLYPHS)[number];
export const rowGlyphClass = (g: RowGlyph) => `row-${g}`;
export const rowGlyphAttr = (g: RowGlyph) => `data-row-${g}`;
/** A line's NOT while it is off: no glyph at all, unless asked for. */
export const ROW_NOT_LINE_CLASS = "row-not-line";

/** An outlined small button's horizontal padding and text size — what MUI
 *  gives `variant="outlined" size="small"` and nothing else, restated for the
 *  named variants so a filled button is the same shape as its neighbour. */
const SMALL_BUTTON_TEXT = { paddingLeft: 9, paddingRight: 9, fontSize: "0.8125rem" } as const;

/**
 * The marker class that keeps a ToggleButtonGroup on ONE line (see the
 * `MuiToggleButtonGroup` override below). Groups wrap by default so they can
 * never hang outside a narrow card; this opts a group out where its container
 * is sized to hold the whole run and a wrap would only make the row taller.
 */
export const NOWRAP_TOGGLE_CLASS = "skin-nowrap-toggle";

/** The phone class's mark on <html>: under
 *  it every control is a touch target (`CONTROLS.layout.touch`). */
export const TOUCH_ATTR = "data-touch";
/** A control only a touch screen shows (a row's ⋯ in place of its
 *  hover-revealed bin). */
export const TOUCH_MORE_CLASS = "touch-more";
/** A hover-revealed button a touch screen keeps in sight (no menu holds it). */
export const TOUCH_KEEP_CLASS = "touch-keep";

/** The app's small text size, a hover's only one. */
const SMALL_TEXT = { fontSize: "0.75rem", lineHeight: 1.66 } as const;

/** A level list's lines: the one in play gold, those still ahead dimmed. */
export const LEVEL_MARK = {
  current: { color: GOLD_TITLE },
  ahead: { opacity: CONTROLS.hiddenRowOpacity },
} as const;

const theme = createTheme({
  cssVariables: { colorSchemeSelector: "data-mui-color-scheme" },
  // DARK IS THE DEFAULT SCHEME, and saying so is what puts the dark palette
  // on `:root` (the screenshot came out washed out,
  // its frames gone). Without it MUI picks `light` — the key order does not
  // decide it — and emits `:root, [data-mui-color-scheme="light"]` for the
  // LIGHT vars, leaving dark only under `[data-mui-color-scheme="dark"]`,
  // an attribute the app satisfies by tagging `<html>` (main.tsx).
  //
  // That is invisible in the app and fatal off it: a rasterized subtree (the
  // video stage, a card picture) has no `<html>` to carry the attribute, so
  // every `var(--mui-palette-*)` fell back to the light value while the
  // background stayed dark. The app has only ever shown dark — nothing
  // offers a light switch — so this changes no screen, only what `:root`
  // spells.
  defaultColorScheme: "dark",
  // `dark` and `light` MUI builds; a scheme it does not know (Dusk, Mist) is
  // taken whole, so it is made with the same function MUI builds its own with.
  colorSchemes: Object.fromEntries(
    Object.values(THEMES).map((t) => [
      t.scheme,
      t.scheme === "dark" || t.scheme === "light"
        ? { palette: schemePalette(t) }
        : createColorScheme({ palette: schemePalette(t) }),
    ]),
  ) as Record<ThemeSpec["scheme"], { palette: ReturnType<typeof schemePalette> }>,
  shape: { borderRadius: 8 },
  typography: {
    // THE app face — the platform's own (see FONTS). Before this the theme
    // named no family at all and MUI's Roboto default applied, which is a
    // face the machine does not have; the app rendered in the webview's
    // substitute for it. Naming the platform stack is what makes the app
    // look native, and Segoe UI / SF Pro both carry the TABULAR NUMERALS
    // the champ table, stat sheets and piece cards ask for.
    fontFamily: FONTS.ui,
    fontSize: 14,
    button: { textTransform: "none", fontWeight: 400 },
    h6: { fontWeight: 600 },
    subtitle2: { fontWeight: 600 },
    // The named text ROLES (see TextRole above). SIZE lives here; COLOUR
    // rides along in the MuiTypography variants below, because `typography`
    // entries cannot resolve palette vars.
    //
    // Two sizes carry the whole app: small (`SMALL_TEXT`) for anything beside a
    // control or value, body (0.875rem) for sentences.
    hint: SMALL_TEXT,
    label: SMALL_TEXT,
    good: SMALL_TEXT,
    bad: SMALL_TEXT,
    warn: SMALL_TEXT,
    info: SMALL_TEXT,
    muted: SMALL_TEXT,
    note: { fontSize: "0.875rem", lineHeight: 1.43 },
    /** Ordinary sentence-sized text at full strength — a value or statement
     *  the user reads, not an aside. (`note` is the QUIET body voice.) */
    body: { fontSize: "0.875rem", lineHeight: 1.43 },
    /** MACHINE TEXT the user reads verbatim and may need to compare
     *  character by character — a bridge URL, an apply log, a raw error.
     *  The role exists so a call site asks for "this is machine text"
     *  instead of writing `fontFamily: "monospace"` and landing on the
     *  browser's default mono (which is what two pages did). */
    mono: { fontFamily: FONTS.mono, fontSize: "0.8125rem", lineHeight: 1.5 },
    /** A group/section heading inside a panel (was `subtitle2`). */
    heading: { fontSize: "0.875rem", lineHeight: 1.57, fontWeight: 600 },
    /** THE number a panel is watched for — the one readout whose change is
     *  the reason the panel is on screen (the run rail's "% settled" while a
     *  search is live). Deliberately the app's only size above `body`: a card
     *  that promotes two things has promoted nothing, so the role's scarcity
     *  is what makes it work. Tabular by construction — it redraws in place
     *  roughly once a second, and proportional digits would jitter the whole
     *  line every tick. */
    reading: {
      fontSize: "1.125rem",
      lineHeight: 1.3,
      fontWeight: 600,
      ...TABULAR,
    },
    /** A quiet all-caps section label above a group of controls (was
     *  `overline` + `text.secondary`). */
    caps: {
      fontSize: "0.75rem",
      lineHeight: 2.66,
      letterSpacing: "0.08em",
      textTransform: "uppercase",
    },
    /** Small text that TAKES ITS COLOUR from the surface around it — a stat's
     *  own hue, a tag accent, a two-way state the call site computes. The
     *  one role that inherits rather than naming a colour; the colour still
     *  comes from a token (STAT_COLORS, …) or account data (the tag accents),
     *  never a literal. */
    tint: SMALL_TEXT,
  },
  components: {
    // Desktop-app text behavior: nothing is selectable except real edit
    // fields (regular desktop apps don't let you select labels). The
    // matching context-menu suppression lives in main.tsx (behavior, not
    // style). `.selectable` opts a data region back in if one ever needs
    // it. Dev builds keep everything selectable — copying labels/values
    // while debugging beats fidelity there.
    MuiCssBaseline: {
      styleOverrides: {
        body: { userSelect: import.meta.env.DEV ? "text" : "none" },
        ...colorBlindVars,
        // A page search (`usePageSearch`): the cards it misses step back,
        // the words it found are marked in place (`FIND_MARK`).
        [`[${PAGE_SEARCH_MISS}]`]: { opacity: CONTROLS.searchMissOpacity },
        // The find marker everyone knows: yellow under
        // dark text, in either scheme — never the look of a text selection.
        [`[${PAGE_SEARCH_FIELD}]`]: {
          outline: `${CONTROLS.focusRing}px solid ${FIND_MARK.bg}`,
          outlineOffset: CONTROLS.hairline,
        },
        [`::highlight(${PAGE_SEARCH_HIGHLIGHT})`]: {
          backgroundColor: FIND_MARK.bg,
          color: FIND_MARK.fg,
        },
        // THE FOCUS RING is the skin's, never the browser's:
        // Chromium lights `:focus-visible` after ANY key, so a
        // Shift-click drew its white-and-black ring on whatever it hit. The
        // accent instead, drawn inside the edge (outside, a scrolling card
        // cuts it off). Zero specificity: a control's own focus look wins.
        ":where(:focus-visible)": {
          outline: `${CONTROLS.focusRing}px solid var(--mui-palette-primary-main)`,
          outlineOffset: -CONTROLS.focusRing,
        },
        // A <button> takes the browser's own font, not the page's: our text
        // roles name no family, so the words of a row drawn as a button (a
        // standalone pick row — the Arena page's battles) fell back to Arial.
        button: { fontFamily: "inherit" },
        // A scroll box's end gap (`SCROLL_END`), run by the box's own
        // scroll: a box at the page's foot gets its end gap
        // (`--rm-end`, the page's gap) only while it scrolls: an inactive
        // timeline (nothing to scroll) applies nothing, so the gap never
        // makes a box that fits scroll.
        "@keyframes rmScrollFoot": {
          "0%, 100%": PAGE_END_GAP,
        },
        // The page body's own (`App`): its last box reaches one gap into
        // its padding, so while it scrolls the padding is two gaps.
        "@keyframes rmPageEnd": {
          "0%, 100%": { paddingBottom: "calc(2 * var(--rm-end, 0px))" },
        },
        // A checkbox's words speak the row's voice, never the body's larger
        // size beside a 12 px row (the shared checkbox). `html:root` weighs
        // what an attribute on <html> would, so a component's own class
        // never outranks it.
        ["html:root .MuiFormControlLabel-label"]: SMALL_TEXT,
        // The bottom bar's labels one size, picked or not — the pick is its
        // colour.
        ["html:root .MuiBottomNavigationAction-label"]: {
          fontSize: "0.75rem !important",
        },
        // THE PHONE CLASS (`TOUCH_ATTR` on <html>, set by the shell below
        // 600 px): every control is a 44 px touch target. The real size for
        // a row of its own — tabs, menu and list rows — and for the rest a
        // hit area 44 px each way around what it draws, so a dense row keeps
        // its geometry and nothing comes to overlap (Material's own rule:
        // the target may be larger than the control).
        [`html[${TOUCH_ATTR}] :is(.MuiTab-root, .MuiMenuItem-root, .MuiListItemButton-root)`]: {
          minHeight: CONTROLS.layout.touch,
        },
        [`html[${TOUCH_ATTR}] .MuiTabs-root`]: { minHeight: CONTROLS.layout.touch, height: "auto" },
        // A row's hover-only bin gives way to a ⋯ in sight (`TOUCH_MORE_CLASS`).
        [`.${TOUCH_MORE_CLASS}`]: { display: "none" },
        [`html[${TOUCH_ATTR}] .${TOUCH_MORE_CLASS}`]: { display: "inline-flex" },
        [`html[${TOUCH_ATTR}] .${rowGlyphClass("bin")}`]: { display: "none" },
        // Nor does it keep room for any other hover-revealed button: with no
        // hover they never show, and the row's ⋯ menu holds what they do.
        [`html[${TOUCH_ATTR}] .${ROW_REVEAL_CLASS}:not(.${TOUCH_KEEP_CLASS})`]: {
          display: "none !important",
        },
        [`html[${TOUCH_ATTR}] .${TOUCH_KEEP_CLASS}`]: { visibility: "visible !important" },
        [`html[${TOUCH_ATTR}] .MuiTab-root`]: { height: "auto" },
        // `:where`, so a control's own `::before` (a chip's hit area, a
        // rule) keeps its look. MUI positions every ButtonBase (a clickable
        // chip is one).
        // A row that takes a press (`role="button"`) is 44 px for real: rows
        // stack, and a hit area past a row's edge took the tap meant for the
        // row beside it.
        [`:where(html[${TOUCH_ATTR}] [role="button"]:not(.${DRAG_HANDLE_CLASS}))`]: {
          minHeight: CONTROLS.layout.touch,
          position: "relative",
        },
        // …and reaches 44 px across with a hit area: a narrow one (a row's
        // fold chevron, a drag grip) beside a wider neighbour.
        [`:where(html[${TOUCH_ATTR}] :is([role="button"], .${DRAG_HANDLE_CLASS}))`]: {
          position: "relative",
        },
        [`:where(html[${TOUCH_ATTR}] :is(.MuiButtonBase-root, .MuiOutlinedInput-root, [role="button"], .${DRAG_HANDLE_CLASS}))::before`]:
          {
            content: '""',
            position: "absolute",
            top: "50%",
            left: "50%",
            width: `max(100%, ${CONTROLS.layout.touch}px)`,
            height: `max(100%, ${CONTROLS.layout.touch}px)`,
            transform: "translate(-50%, -50%)",
          },
        "input, textarea, [contenteditable='true'], .selectable": {
          userSelect: "text",
        },
        // A bin is ALWAYS red: deleting is the one
        // verb that should never blend in, on any screen. `BinIcon` carries
        // the class, so no call site ever colours one — and a disabled bin
        // stays muted. NOT MUI's icon data-testid: a production build
        // drops it, and every bin went grey in release only.
        [`.${BIN_ICON_CLASS}`]: { color: "var(--mui-palette-error-main)" },
        [`.Mui-disabled .${BIN_ICON_CLASS}`]: { color: "inherit" },
        // A locked team's dead controls say so under the pointer (`LOCK_ZONE_ATTR`).
        // MUI's disabled button takes no pointer at all, which showed the
        // cursor of whatever lay under it; here it takes the pointer, so the
        // cursor is its own and a press reaches `LockZone` (which stops the
        // click). A control in a disabled fieldset is `:disabled` itself; the
        // frame MUI draws around one (an input's, a switch's, a slider's) is
        // not, so those are named too.
        [`[${LOCK_ZONE_ATTR}] :is(${LOCK_DEAD}), [${LOCK_ZONE_ATTR}] fieldset:disabled :is(.MuiInputBase-root, .MuiButtonBase-root, .MuiSlider-root)`]:
          { cursor: "not-allowed !important", pointerEvents: "auto !important" },
        // What a right-click hits, before it is clicked: the INNERMOST thing
        // with a menu under the pointer wears a faint dashed outline. Zero
        // specificity (`:where`), so a row's own ring (the chosen move, a
        // drop target, the focus) still wins over it. Drawn INSIDE its edge:
        // outside it, a scrolling card cut it off at the first and last row
        // and at a full-width row's right edge.
        // A heading whose ⋯ always shows needs no outline (`ROW_MENU_HEADING_ATTR`).
        [`:where([${ROW_MENU_ATTR}]:not([${ROW_MENU_HEADING_ATTR}]):hover:not(:has([${ROW_MENU_ATTR}]:hover)))`]:
          {
            outline: `${CONTROLS.hairline}px dashed rgba(var(--mui-palette-primary-mainChannel) / 0.55)`,
            outlineOffset: -CONTROLS.hairline,
          },
        // ...and while its menu is open, a solid ring: the menu acts on THIS.
        [`[${ROW_MENU_ATTR}][${MENU_OPEN_ATTR}]`]: {
          outline: `${CONTROLS.focusRing}px solid var(--mui-palette-primary-main)`,
          outlineOffset: -CONTROLS.focusRing,
        },
        // A row's own glyphs, as the surface asks (`ROW_GLYPHS`): hidden,
        // when pointed at (the reveal), or always.
        [`.${rowGlyphClass("switch")}, .${rowGlyphClass("bin")}`]: { display: "contents" },
        ...Object.fromEntries(
          (["switch", "bin"] as const).flatMap((g) => [
            [`[${rowGlyphAttr(g)}="off"] .${rowGlyphClass(g)}`, { display: "none" }],
            [
              `[${rowGlyphAttr(g)}="always"] .${rowGlyphClass(g)} .${ROW_REVEAL_CLASS}`,
              { visibility: "visible" },
            ],
          ]),
        ),
        [`.${rowGlyphClass("not")}.${ROW_NOT_LINE_CLASS}`]: { display: "none" },
        [`[${rowGlyphAttr("not")}="hover"] .${rowGlyphClass("not")}.${ROW_NOT_LINE_CLASS}, [${rowGlyphAttr("not")}="always"] .${rowGlyphClass("not")}.${ROW_NOT_LINE_CLASS}`]:
          { display: "inline-flex" },
        [`[${rowGlyphAttr("not")}="off"] .${rowGlyphClass("not")}.${ROW_REVEAL_CLASS}`]: {
          display: "none",
        },
        [`[${rowGlyphAttr("not")}="always"] .${rowGlyphClass("not")}.${ROW_REVEAL_CLASS}`]: {
          visibility: "visible",
        },
        // Its hover-revealed buttons stay in sight while the menu is open —
        // its own, not those of the rows it holds.
        [`[${MENU_OPEN_ATTR}] .${ROW_REVEAL_CLASS}:not([${MENU_OPEN_ATTR}] [${ROW_MENU_ATTR}] .${ROW_REVEAL_CLASS})`]:
          { visibility: "visible" },
        // The PAGE never scrolls — this is a fixed desktop shell whose panes
        // scroll inside themselves. Without this, a portalled overlay parked
        // near the viewport edge (a tooltip mid-scroll, whose transform lags
        // a frame behind) briefly extends the document box and flashes an app
        // scrollbar, vertical or horizontal.
        // `clip`, not `hidden`: hidden would make the document a scroll
        // container and let stray focus scroll it invisibly.
        "html, body": { overflow: "clip", overscrollBehavior: "none" },
        // The Stuck skin's gold accents as CSS vars, per color scheme —
        // primitives (SectionTitle, Card corners) consume the vars and
        // never branch on the scheme themselves.
        // The running edge's rotating angle, REGISTERED so it interpolates
        // as an angle — see EDGE_ANGLE_PROPERTY. It is emitted here because
        // Emotion drops an `@property` written into an sx object, and an
        // unregistered angle makes the arc jump instead of sweep.
        ...EDGE_ANGLE_PROPERTY,
        ...themeSkinVars(),
        ...inkVars(),
        ...tritanPinVars,
        // Scrollbars, app-wide: slim, in the skin's
        // gold, and ALWAYS VISIBLE while their content actually scrolls.
        //
        // They used to fade in on hover. That made "is there more below?" a
        // question you could only answer by moving the pointer, and it split
        // the app's own rules — the horizontal bar had already been made
        // permanent for exactly this reason, so vertical lists
        // behaved one way and wide tables another. One rule now: a bar is
        // present iff the surface scrolls, everywhere.
        //
        // Nothing needs to check "is it scrollable" — the browser only lays a
        // bar out when there is overflow, so `overflow: auto` already carries
        // that condition. (`scroll` would force an always-present track; the
        // app uses `auto` throughout, which is what makes this work.)
        //
        // The ::-webkit-scrollbar family is what allows a transparent track
        // under a skin-coloured thumb; `scrollbar-width: thin` would opt Chromium into
        // the STANDARD scrollbar instead and make every ::-webkit- rule below
        // inert, so the two spellings must not be mixed. Firefox has no
        // ::-webkit- support and gets the standard properties on their own.
        "@supports not selector(::-webkit-scrollbar)": {
          "*": {
            scrollbarWidth: "thin",
            scrollbarColor: "var(--skin-scroll-thumb) transparent",
          },
        },
        // `*::` — a bare `::-webkit-scrollbar` matches only the root scroller,
        // and every scroll area in this app is a nested Box.
        "*::-webkit-scrollbar": {
          width: `${CONTROLS.scrollbar.size}px`,
          height: `${CONTROLS.scrollbar.size}px`,
        },
        "*::-webkit-scrollbar-track": { background: "transparent" },
        "*::-webkit-scrollbar-corner": { background: "transparent" },
        // Thumb: present whenever the bar is, in both axes.
        "*::-webkit-scrollbar-thumb": {
          background: "var(--skin-scroll-thumb)",
          borderRadius: CONTROLS.scrollbar.size,
          // A visible-but-inset thumb: the border lets the track show through,
          // so the bar reads slim without a hairline gutter of its own.
          border: `${CONTROLS.scrollbar.inset}px solid transparent`,
          backgroundClip: "padding-box",
        },
        // The brighter tone is for the pointer actually ON the bar — hovering
        // the surface must not light it up, or a table would flicker its own
        // scrollbar as the pointer crossed it.
        "*::-webkit-scrollbar-thumb:hover": {
          background: "var(--skin-scroll-thumb-hover)",
        },
        // A tab strip is the exception: MUI already gives it left/right
        // chevrons, so a bar under the tabs is a second answer to a question
        // already answered. Hide the scroller's bar
        // outright rather than let the rule above paint it.
        ".MuiTabs-scroller::-webkit-scrollbar": { height: 0, width: 0 },
      },
    },
    // ONE button LOOK app-wide: every action button is
    // outlined. Filled vs outlined used to be decided per call site — the
    // theme defaulted to contained and 65 buttons overrode it — so the same
    // kind of action looked different from screen to screen. Outlined matches
    // the skin's hairline molding and nothing competes for attention;
    // destructive actions still say so with `color="error"`.
    // Do NOT pass `variant` at a call site: that is what drifted before.
    MuiTypography: {
      // The roles' COLOUR (their size is in `typography` above). Defined once
      // here, so "quiet supporting text" is one decision app-wide instead of
      // a `color="text.secondary"` repeated at every call site.
      // Each role's COLOUR, once. "Quiet supporting text" is one decision
      // app-wide instead of `color="text.secondary"` restated 109 times.
      variants: (
        [
          // quiet supporting text beside a control or value
          ["hint", (t: Theme) => t.vars?.palette.text.secondary],
          // a sentence explaining a panel
          ["note", (t: Theme) => t.vars?.palette.text.secondary],
          // the name of a thing, in the app's ordinary voice
          ["label", (t: Theme) => t.vars?.palette.text.primary],
          // state: it worked / it is fine
          ["good", (t: Theme) => t.vars?.palette.success.main],
          // state: it failed / it is blocked
          ["bad", (t: Theme) => t.vars?.palette.error.main],
          // state: it needs attention but is not an error
          ["warn", (t: Theme) => t.vars?.palette.warning.main],
          // an aside the app is telling you about itself
          // The app's OWN accent, not MUI's stock info blue: these are the
          // app speaking about itself (a plan's IF/THEN keywords, a callout),
          // and cyan is the colour it speaks in everywhere else.
          ["info", (t: Theme) => t.vars?.palette.primary.main],
          // present but deliberately faded (an inactive or N/A value)
          ["muted", (t: Theme) => t.vars?.palette.text.disabled],
          // machine text reads at full strength — it is content, not an aside
          ["mono", (t: Theme) => t.vars?.palette.text.primary],
          // ordinary full-strength sentence text
          ["body", (t: Theme) => t.vars?.palette.text.primary],
          // a heading inside a panel
          ["heading", (t: Theme) => t.vars?.palette.text.primary],
          // the one readout a panel is watched for — full strength, because
          // everything around it has already been quieted to make room
          ["reading", (t: Theme) => t.vars?.palette.text.primary],
          // an all-caps section label, in the SKIN's title gold.
          // Its FORM (uppercase, tracked, small) already sets it
          // apart, so it is not dimmed — it names content, like every other
          // label — and the gold is what makes a
          // heading read as one: the plan board, the rules board and the
          // fight preview each used to paint this by hand at the call site,
          // which is precisely the duplication a named role exists to end.
          ["caps", () => GOLD_TITLE],
          // takes the surrounding colour (see the role's note above)
          ["tint", () => "inherit"],
        ] as const
      ).map(([variant, color]) => ({
        // A `color` given at the call site (a warning's warning.main) wins:
        // the role's colour is the default, never an override of it.
        props: (p: { variant?: string; color?: unknown }) =>
          p.variant === variant && p.color == null,
        style: ({ theme }: { theme: Theme }) => ({ color: color(theme) }),
      })),
      // A role needs a sensible element: MUI only maps the stock variants.
      defaultProps: {
        variantMapping: {
          hint: "span",
          note: "p",
          label: "span",
          good: "span",
          bad: "span",
          warn: "span",
          info: "span",
          muted: "span",
          mono: "code",
          heading: "h3",
          reading: "span",
          tint: "span",
          caps: "span",
          body: "p",
        },
      },
    },
    MuiButton: {
      defaultProps: { variant: "outlined", size: "small" },
      // ONE HEIGHT for every button ("too many
      // different styles and sizes"). MUI sizes a button by PADDING around
      // its content, so whatever a call site put inside decided the height —
      // an icon made it 32, a `label` Typography 28, a named variant 38.5.
      // Pinning the height (content centres in the inline-flex box) makes
      // the content irrelevant. The subject pickers are the one taller
      // control and say so at their call site (`champPickerHeight`).
      styleOverrides: {
        root: {
          height: CONTROLS.buttonHeight,
          paddingTop: 0,
          paddingBottom: 0,
          // A LABEL NEVER LEAVES ITS FRAME ("Add
          // champions…" broke onto two lines and ran out of its button).
          // The height is pinned, so a wrapped label overflows it; and a
          // flex row squeezing a button narrower than its label is the same
          // overflow sideways. A button is as wide as its label, one line,
          // and the row around it gives way instead.
          whiteSpace: "nowrap",
          flexShrink: 0,
          // ICON-ONLY is square — a toolbar action that is a glyph keeps the
          // frame every action has (a frame means "a
          // click does something"), at the toggle's square shape. Its name
          // rides in `aria-label`, the house rule for icon-only controls.
          // `only-of-type`: the ripple is a sibling `span`, never an svg. A
          // button with a start or end icon (Run history's ▾) is not a lone
          // glyph and keeps its width; one that FILLS its lane (the run
          // queue's transport) keeps filling it.
          "&[aria-label]:not(.MuiButton-fullWidth):has(> .MuiSvgIcon-root:only-of-type):not(:has(> .MuiButton-startIcon, > .MuiButton-endIcon))":
            {
              minWidth: CONTROLS.buttonHeight,
              width: CONTROLS.buttonHeight,
              padding: 0,
            },
        },
      },
      // NAMED EXCEPTIONS. A call site never re-decides
      // what a control looks like; when one genuinely needs a different look,
      // that look is DEFINED AND NAMED here and the call site asks for it by
      // name. `variant="primary"` reads as intent ("this is the screen's main
      // action"), where `variant="contained"` was an instruction the theme
      // had no say in — which is how the same action ended up filled on one
      // screen and outlined on the next.
      //
      // Adding one is a deliberate act: give it a name that says WHEN to use
      // it, document that here, and expect it to stay rare.
      variants: [
        {
          // GO: a press that STARTS something that
          // keeps running — Play, Drive, Play ahead, Optimize, a routine, an
          // upgrade or equip run — or the one committing verb of a dialog.
          // One per card. While it runs, its slot holds a `destructive`
          // Stop. Everything that happens once and is done (open, copy,
          // save, add) is the default outline; a view or a setting that is
          // on is never filled.
          props: { variant: "primary" },
          style: ({ theme }: { theme: Theme }) => ({
            // MUI's small padding and 13px text key on its OWN variants, so
            // a named one inherited the medium 6px 16px / 14px instead.
            ...SMALL_BUTTON_TEXT,
            color: theme.vars?.palette.primary.contrastText,
            backgroundColor: theme.vars?.palette.primary.main,
            border: `${CONTROLS.hairline}px solid ${theme.vars?.palette.primary.main}`,
            "&:hover": { backgroundColor: theme.vars?.palette.primary.dark },
            "&.Mui-disabled": {
              backgroundColor: `rgba(${theme.vars?.palette.primary.mainChannel} / ${CONTROLS.primaryDisabledFill})`,
              borderColor: "transparent",
            },
          }),
        },
        {
          // GO's red twin: the committing action of a dialog that DESTROYS
          // something — the Clear in "Clear the run history?" — and the Stop
          // that stands in a running Go's slot. `primary`'s twin in every way
          // but hue: the dialog's one filled button, so a glance says which
          // of the two is the verb and which is the way out (two outlined buttons
          // of equal weight said nothing).
          //
          // Filled rather than the outlined `color="error"` it replaces: with
          // both buttons outlined the red was the only difference, and red on
          // a dark ground at hairline width is a weak signal to hang a
          // destructive action on.
          props: { variant: "destructive" },
          style: ({ theme }: { theme: Theme }) => ({
            // MUI's small padding and 13px text key on its OWN variants, so
            // a named one inherited the medium 6px 16px / 14px instead.
            ...SMALL_BUTTON_TEXT,
            color: theme.vars?.palette.error.contrastText,
            backgroundColor: theme.vars?.palette.error.main,
            border: `${CONTROLS.hairline}px solid ${theme.vars?.palette.error.main}`,
            "&:hover": { backgroundColor: theme.vars?.palette.error.dark },
            "&.Mui-disabled": {
              backgroundColor: `rgba(${theme.vars?.palette.error.mainChannel} / ${CONTROLS.primaryDisabledFill})`,
              borderColor: "transparent",
            },
          }),
        },
      ],
    },
    MuiToggleButton: {
      defaultProps: { size: "small" },
      styleOverrides: {
        root: ({ theme, ownerState }) => {
          // SELECTED reads as the app's primary (it
          // looked grey). MUI's default only tints the background with
          // `action.selected` — cyan at 0.16 over a navy panel composites to
          // a desaturated blue-grey, and the LABEL stays plain text, so
          // nothing on the control is actually the accent color. Coloring the
          // text and the border is what makes the state legible; the fill
          // stays a tint so a row of toggles doesn't turn into solid blocks.
          //
          // A call site may name a STATE channel (`color="error"` = banned,
          // success/warning = verdict buckets) and the same treatment renders
          // in that channel — the theme still owns the look, the call site
          // only names the state. `primary` is the default, never spelled out.
          const state = ownerState?.color;
          const channel =
            state && state !== "standard" && state !== "primary"
              ? theme.vars?.palette[state]
              : theme.vars?.palette.primary;
          return {
            textTransform: "none",
            gap: 5,
            // The same one height as a Button beside it
            // — the 2px padding made every toggle 28.8 next to a
            // 30.8 button, and an icon-only one 26.
            height: CONTROLS.buttonHeight,
            paddingTop: 0,
            paddingBottom: 0,
            // Never squeezed — the Button's rule. NOT kept to one line: a
            // toggle can be a whole card (the stage picker's champions),
            // whose lines wrap inside its grid column.
            flexShrink: 0,
            paddingLeft: 10,
            paddingRight: 10,
            // ICON-ONLY is square, whoever renders it: the named glyph is its
            // only child and the name rides in `aria-label` (the house rule
            // for icon-only controls) — bare, or inside the one hover span a
            // grouped toggle carries its explanation in. The Champions "Alt
            // forms" toggle was 42x26 while Battle's "Live" was a 30x30 tile
            // — same kind of control, two shapes, because each call site chose.
            //
            // The press RIPPLE is not a child that counts: MUI mounts its span
            // on the first click, and a rule that wanted the glyph as the only
            // child turned every icon-only toggle from 30 to 42 wide the
            // moment it was first pressed.
            "&[aria-label]:has(> .MuiSvgIcon-root):not(:has(> :not(.MuiSvgIcon-root, .MuiTouchRipple-root))), &[aria-label]:has(> span > .MuiSvgIcon-root:only-child):not(:has(> :not(span)))":
              {
                width: CONTROLS.buttonHeight,
                padding: 0,
              },
            // The icon-only tile — the set/slot pickers in a filter flyout,
            // rendered by `TileToggle` (components.tsx), which is the only
            // thing that sets this class. Its ONE difference from the toggle
            // above is that it is as TALL as it is WIDE: an icon has no text
            // to justify the horizontal padding, and a wall of sprites reads
            // as a grid only when the cells don't stretch sideways.
            // The CORNER is the app's own — this is not a
            // square-cornered control.
            // OUT OF REACH under the other filters. MUI says "disabled" by
            // dimming the TEXT COLOR, which works for a plain label and fails
            // for everything this app puts in a toggle: a set icon is art
            // with no text at all, and a stat toggle's label is deliberately
            // stat-COLORED (SPD purple, ATK red), so the dim lands on a hue
            // that was never the default one. Both read as "normal, slightly
            // different" (first the set tiles, then
            // the coloured toggles).
            //
            // Greyscale is what actually reads: it removes the very thing
            // carrying the meaning — the art, the stat hue — so an
            // unreachable option is unmistakable without moving or resizing
            // anything. The opacity drop rides along for the plain ones.
            "&.Mui-disabled": {
              filter: "grayscale(1)",
              opacity: CONTROLS.tileDisabledOpacity,
            },
            [`&.${TILE_TOGGLE_CLASS}`]: {
              width: CONTROLS.buttonHeight,
              height: CONTROLS.buttonHeight,
              padding: 0,
            },
            // A tile of words grows with them: the square tile above would
            // spill its lines over whatever sits around it.
            [`&.${TILE_TOGGLE_CLASS}.${WORD_TILE_CLASS}`]: {
              width: "auto",
              height: "auto",
              padding: theme.spacing(CONTROLS.wordTile.padY, CONTROLS.wordTile.padX),
              textTransform: "none",
            },
            // A VIEW FLAG (`FlagTile`) has no frame:
            // a frame says "a click does something", a fill says "this
            // starts something" (Play). Off, it is a quiet glyph; on, the
            // glyph is lit on a soft plate. It changes only what is shown,
            // so it must never look like either kind of button.
            [`&.${FLAG_TILE_CLASS}`]: {
              borderColor: "transparent",
              color: theme.vars?.palette.text.secondary,
            },
            [`&.${FLAG_TILE_CLASS}.Mui-selected`]: {
              color: theme.vars?.palette.primary.main,
              borderColor: "transparent",
              backgroundColor: `rgba(${theme.vars?.palette.primary.mainChannel} / ${CONTROLS.flagLitFill})`,
              "&:hover": {
                backgroundColor: `rgba(${theme.vars?.palette.primary.mainChannel} / ${CONTROLS.flagLitFillHover})`,
              },
            },
            "&.Mui-selected": {
              color: channel?.main ?? theme.palette.primary.main,
              borderColor: `rgba(${channel?.mainChannel} / ${CONTROLS.selectedBorder})`,
              backgroundColor: `rgba(${channel?.mainChannel} / ${CONTROLS.selectedFill})`,
              "&:hover": {
                backgroundColor: `rgba(${channel?.mainChannel} / ${CONTROLS.selectedFillHover})`,
              },
            },
            // PICKED but not changeable (a locked team's Purpose):
            // the dim above is for an option out of reach, and
            // on the picked one it hid the answer. The value still reads in
            // full; only its unpicked siblings fade.
            "&.Mui-selected.Mui-disabled": {
              filter: "none",
              opacity: 1,
              color: channel?.main ?? theme.palette.primary.main,
            },
          };
        },
      },
    },
    // A toggle group WRAPS rather than pushing out of its container: it is a
    // single flex item, so a row of three ("Collection · Vault · Reserve")
    // could not be broken and hung outside the card wherever the column was
    // narrow — the settings grid's two-column band, 870-1000px.
    // Wrapping keeps the buttons whole and the card intact; the
    // segmented look survives because the radius rules below key off the
    // FIRST/LAST child, not off sitting on one line.
    //
    // NAMED EXCEPTION (`NOWRAP_TOGGLE_CLASS`): a group whose container is
    // sized to hold it on one line, where wrapping makes the row TALLER
    // instead of saving it — the optimizer's crit-mode group, on its own
    // line under the skill picker in a cell that spans the value columns
    // (a reading dropped to a second line).
    // Use it only where the width is known to be there; everywhere else
    // wrapping is what keeps the buttons inside their card.
    MuiToggleButtonGroup: {
      defaultProps: { size: "small" },
      styleOverrides: {
        root: ({ theme }) => {
          const divider = theme.vars?.palette.divider ?? theme.palette.divider;
          const g = toggleButtonGroupClasses;
          return {
            flexWrap: "wrap",
            [`&.${NOWRAP_TOGGLE_CLASS}`]: { flexWrap: "nowrap" },
            // A WRAPPED row's first button keeps its left edge. MUI fuses
            // neighbours by giving every button after the first a
            // TRANSPARENT left border over a 1px overlap — the border it
            // expects to borrow from the button before it, which a button
            // that starts a second line has nothing to borrow from ("Spirit" lost
            // its left edge under "Counts in"). A REAL border in the divider colour overlaps the
            // neighbour's right edge on one line and stands alone on the
            // next; disabled and selected-after-selected are MUI's two
            // other transparent cases and get the same treatment.
            [`& .${g.middleButton}, & .${g.lastButton}`]: {
              borderLeft: `1px solid ${divider}`,
            },
            [`& .${g.middleButton}.${toggleButtonClasses.disabled}, & .${g.lastButton}.${toggleButtonClasses.disabled}`]:
              { borderLeft: `1px solid ${divider}` },
            // The primary channel — the state channels (`color="error"`) are
            // rare and sit on one line where this rule never shows.
            [`& .${g.selected} + .${g.grouped}.${g.selected}`]: {
              marginLeft: -1,
              borderLeft: `1px solid rgba(${theme.vars?.palette.primary.mainChannel} / ${CONTROLS.selectedBorder})`,
            },
          };
        },
      },
    },
    MuiTextField: { defaultProps: { size: "small", fullWidth: true } },
    // ONE tab strip: dense (CONTROLS.tabHeight) and sentence-case, app-wide —
    // was `minHeight: 36, textTransform: "none"` restated on every <Tab>.
    //
    // `height`, not `minHeight` alone: MUI's own 12px vertical padding around
    // a 17.5px line makes a tab 41.5px tall, so with only a floor the tabs
    // overflowed the 36px strip and the strip's height depended on whoever
    // squeezed it — the underline sat at a different distance from the labels
    // on a tall tab than on a short one. Pinning the
    // height makes the token mean what it says, and keeps the strip the ONE
    // dense line it is meant to be (it buys real estate for the content
    // below); the padding shrinks to match so the
    // labels stay centred.
    MuiTabs: {
      styleOverrides: {
        root: { minHeight: CONTROLS.tabHeight, height: CONTROLS.tabHeight },
      },
    },
    MuiTab: {
      styleOverrides: {
        root: {
          minHeight: CONTROLS.tabHeight,
          height: CONTROLS.tabHeight,
          paddingTop: 0,
          paddingBottom: 0,
          textTransform: "none",
        },
      },
    },
    // ONE table cell padding — tables set fixed column widths (champ table,
    // results) or hug content; the horizontal padding they all share lives
    // here, not per `<Table sx>`.
    MuiTableCell: {
      styleOverrides: {
        root: ({ theme }) => ({
          paddingLeft: theme.spacing(1),
          paddingRight: theme.spacing(1),
        }),
        // A table's header row sticks under the page's head band and the
        // card heads around it (`STICKY_TOP` in components.tsx); a scroll
        // box of its own sets both to 0 (`SCROLL_OWN`).
        stickyHeader: {
          top: "calc(var(--rm-band-h, 0px) + var(--rm-card-head-h, 0px))",
        },
      },
    },
    // Every control is small — this app is a dense desktop tool. These are
    // the components that had NO theme default, so each call site was
    // deciding size on its own (BACKLOG D0 audit); now the theme
    // owns it and `size=` at a call site is banned by check:ui.
    // A GROUP HEADING inside a menu is the same thing as a panel's section
    // label, so it wears the same title gold — set
    // here rather than at the two call sites that render one, for the same
    // reason the `caps` text role exists.
    MuiListSubheader: {
      styleOverrides: {
        root: ({ theme: t }: { theme: Theme }) => ({
          color: GOLD_TITLE,
          background: "transparent",
          ...t.typography.caps,
        }),
      },
    },
    MuiIconButton: { defaultProps: { size: "small" } },
    MuiSwitch: { defaultProps: { size: "small" } },
    MuiTable: { defaultProps: { size: "small" } },
    MuiSelect: {
      defaultProps: { size: "small" },
      styleOverrides: {
        // A select is a FIELD and has to be exactly as tall as one. The
        // outlined input's `input` rule below sets the app's field text
        // (`CONTROLS.fieldFontSize`, shared so the two cannot drift), but a
        // select paints its value into a `.MuiSelect-select` div
        // rather than an `<input>`, so it never picked that up and rendered
        // 3px taller than every text and number field beside it — enough for
        // a Settings row holding one to break the even pitch the rest of the
        // card keeps (`settings-layout` pins it).
        //
        // The `minHeight` is the other half: MUI floors the select's box at
        // `1.4375em`, which is taller than the line the app's field text
        // actually draws, so the padding stacks on a floor instead of on the
        // text and the control ends up over an <input> with the identical font
        // and padding.
        //
        // With the floor gone and no vertical padding the box is its LINE,
        // and the line is the control height (a field
        // is as tall as the button beside it) — so the whole field opens the
        // list, not just a strip through its middle.
        select: {
          fontSize: CONTROLS.fieldFontSize,
          minHeight: 0,
          paddingTop: 0,
          paddingBottom: 0,
          lineHeight: `${CONTROLS.buttonHeight}px`,
        },
      },
    },
    MuiSlider: {
      defaultProps: { size: "small" },
      styleOverrides: {
        // MUI gives the thumb a 42x42 `::after` — a TOUCH target, so a finger
        // can grab a 12px handle. This app ships in a desktop WebView with a
        // pointer, and that invisible 42px box is 15px wider than the thumb on
        // each side: at either end of the track it hangs outside the slider's
        // own box, and any scroll pane containing it grows a horizontal
        // scrollbar for a thing nobody can see (the
        // stage picker). Sizing it to the thumb makes the hit area match the
        // control, which is what a pointer expects anyway.
        thumb: {
          "&::after": { width: "100%", height: "100%" },
          // A finger is no pointer: in the phone class the target comes back.
          [`html[${TOUCH_ATTR}] &::after`]: {
            width: CONTROLS.layout.touch,
            height: CONTROLS.layout.touch,
          },
        },
      },
    },
    MuiCheckbox: { defaultProps: { size: "small" } },
    MuiAutocomplete: {
      defaultProps: { size: "small" },
      // Its own root padding would stack on the one field height; the
      // outlined input already centres the text.
      styleOverrides: {
        inputRoot: { paddingTop: 0, paddingBottom: 0 },
        input: { paddingTop: 0, paddingBottom: 0 },
      },
    },
    // A floating label RESTS centred in the one field height — MUI places it
    // for its own 40px small field, which would hang it under the text.
    MuiInputLabel: {
      styleOverrides: {
        sizeSmall: {
          [`&:not(.${inputLabelClasses.shrink})`]: {
            transform: `translate(${CONTROLS.inputPadX}px, ${FIELD_LABEL_REST_Y}px) scale(1)`,
          },
        },
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        // Hovering the field's frame (not just the text area) reveals the
        // stepper too — the padding between border and input is still "the
        // field" to the user.
        root: ({ theme }) => ({
          // ONE HEIGHT: a single-line field is as tall as a button
          // — it was 36.5, a select 34 or 41, and neither was the
          // 30 every button beside them should be. The root is inline-flex, so
          // the input centres in it; a click anywhere in it focuses the input.
          [`&:not(.${outlinedInputClasses.multiline})`]: { height: CONTROLS.buttonHeight },
          // The theme's field surface (`ThemeSpec.field`): none on the dark
          // themes, a lighter step than the card on the light ones.
          backgroundColor: `var(${FIELD_FILL_VAR})`,
          '&:hover input[type="number"]::-webkit-inner-spin-button': {
            opacity: 1,
          },
          // A RESTING HAIRLINE IS ALWAYS THE MOLDING.
          // MUI hardcodes the outlined input's border to rgba(255,255,255,.23)
          // — it is the ONE control class that does not read `divider`, so
          // every text field and select wore a grey frame while every button,
          // toggle, panel and badge beside it wore gold. Nobody chose that
          // split; MUI's internals did. Class is told apart by SHAPE and
          // CONTENT (a field holds a caret and a value, a button holds a
          // verb), never by the colour of its frame — colour is spent on
          // STATE alone.
          [`& .${outlinedInputClasses.notchedOutline}`]: {
            borderColor: theme.vars?.palette.divider ?? theme.palette.divider,
          },
          // …and hover does NOT change it. MUI promotes the outline to
          // `text.primary` on hover, which is a near-white hairline — the
          // loudest border in the app, spent on the one state the pointer is
          // already reporting. Hover is carried by the fill; the frame stays
          // put so that a coloured frame always means something.
          [`&:hover .${outlinedInputClasses.notchedOutline}`]: {
            borderColor: theme.vars?.palette.divider ?? theme.palette.divider,
          },
          // The two states a border DOES report, and the only two: this is
          // the active one (cyan — the same accent a selected toggle wears),
          // and this one is wrong (error red). Both are MUI defaults already;
          // they are restated here so the rule reads in one place rather than
          // half here and half in the library.
          [`&.${outlinedInputClasses.focused} .${outlinedInputClasses.notchedOutline}`]: {
            borderColor: theme.vars?.palette.primary.main ?? theme.palette.primary.main,
          },
          [`&.${outlinedInputClasses.error} .${outlinedInputClasses.notchedOutline}`]: {
            borderColor: theme.vars?.palette.error.main ?? theme.palette.error.main,
          },
        }),
        input: {
          fontSize: CONTROLS.fieldFontSize,
          paddingTop: 0,
          paddingBottom: 0,
          paddingLeft: CONTROLS.inputPadX,
          paddingRight: CONTROLS.inputPadX,
          // Numbers read right-aligned, app-wide — the ones digit is what a
          // column of values lines up on. Was decided per call site via
          // `slotProps.htmlInput.style` (D0 burn-down); the theme
          // owns it now.
          '&[type="number"]': { textAlign: "right" },
          // Number-field steppers, app-wide: the same
          // stepper on EVERY number field (browser defaults gave some fields
          // arrows and others none), in the skin's gold rather than the
          // browser's chrome, and REVEALED ON HOVER — a resting field is just
          // its number, so dense forms stay quiet. Hover/focus is also when
          // the wheel works, so the arrows appear exactly when stepping does.
          '&[type="number"]::-webkit-inner-spin-button': {
            opacity: 0,
            transition: "opacity 120ms ease",
            appearance: "none",
            width: CONTROLS.spinner.width,
            alignSelf: "stretch",
            // Flush to the field's right edge. The spin button lives INSIDE
            // the input's content box, and MUI's outlined input carries a
            // 14px right padding — without cancelling it the arrows float in
            // from the frame. The bleed is that
            // padding minus the breathing room we actually want.
            margin: 0,
            marginInlineEnd: `calc(${CONTROLS.spinner.bleed}px - ${CONTROLS.inputPadX}px)`,
            cursor: "pointer",
            background: GOLD_LIT,
            // Two triangles (up over down) as a mask — a background image
            // would not follow the scheme's gold var.
            maskImage: SPINNER_MASK,
            maskRepeat: "no-repeat",
            maskPosition: "center",
            maskSize: `${CONTROLS.spinner.glyph}px auto`,
          },
          // Revealed when the pointer is anywhere over the field, or while it
          // is focused (keyboard users get the affordance too).
          '&[type="number"]:hover::-webkit-inner-spin-button, &[type="number"]:focus::-webkit-inner-spin-button':
            { opacity: 1 },
          '&[type="number"]::-webkit-inner-spin-button:hover': {
            background: GOLD_TITLE,
          },
          // Firefox offers no styling hook for its stepper; it shows one by
          // default, so number fields stay consistent there without help.
        },
      },
    },
    MuiPaper: {
      styleOverrides: {
        // The molding: dim gold hairline + a faint lit inner line — the
        // game's double-frame look, one override for every panel/menu.
        root: ({ theme }) => ({
          border: `1px solid ${theme.vars?.palette.divider ?? theme.palette.divider}`,
          boxShadow: moldingInset("dark"),
          // MUI's dark scheme washes every Paper with a white gradient whose
          // strength grows with ELEVATION. A panel sits at elevation 0 and
          // stays navy; a Menu is 8 (~12% white) and a Dialog 24 (~16.5%), so
          // every menu and every dialog in the app rendered on a gray plate
          // that no part of the skin ever chose
          // ("the grayish bg we use in dialogs and flyouts is somewhat ugly").
          //
          // Nothing is lost by turning it off: what a floating surface needs
          // is to read as ABOVE the page, and `floatingShadow` below already
          // says so with the drop plus the lit molding — the same pair every
          // tooltip wears against the same paper. So a menu is the app's own
          // paper, framed and dropped, rather than a lighter gray.
          backgroundImage: "none",
          // A scroll box inside a card ends at the card's padding, never
          // at the page's foot (`SCROLL_END`); a card whose body
          // scrolls sets its own (`cardScrollEnd`).
          "--rm-end": "0px",
          ...theme.applyStyles("light", {
            boxShadow: moldingInset("light"),
          }),
        }),
      },
    },
    // Menus and popovers FLOAT: the drop the set-in Paper molding omits.
    MuiPopover: {
      styleOverrides: {
        paper: ({ theme }) => floatingShadow(theme),
      },
    },
    // ONE ICON SIZE IN A MENU. MUI sizes the icon of a
    // dense row only, so a row with a detail line kept whatever its call site
    // asked for, and one menu mixed two sizes.
    MuiMenuItem: {
      styleOverrides: {
        root: { "& .MuiListItemIcon-root svg": { fontSize: CONTROLS.menuGlyph } },
      },
    },
    // A toast ("Copied") wears the hover plate's colours. MUI's own inverts
    // the palette, which on this dark theme is a white box.
    MuiSnackbarContent: {
      styleOverrides: {
        root: ({ theme }) => ({
          backgroundColor: theme.vars?.palette.background.paper ?? theme.palette.background.paper,
          color: theme.vars?.palette.text.primary ?? theme.palette.text.primary,
          border: `1px solid ${theme.vars?.palette.divider ?? theme.palette.divider}`,
          ...floatingShadow(theme),
        }),
      },
    },
    // A divider separates two groups: one that ends the list, opens it, or
    // follows another is left over from a group that rendered nothing, so a
    // menu built from conditional sections never draws it.
    MuiMenu: {
      styleOverrides: {
        paper: { maxWidth: CONTROLS.menuMaxW },
        list: {
          "& > .MuiDivider-root:first-child, & > .MuiDivider-root:last-child, & > .MuiDivider-root + .MuiDivider-root":
            { display: "none" },
        },
      },
    },
    // A dialog floats over the page exactly as a menu does, so it wears the
    // same plate — and with the elevation wash gone (MuiPaper above) it needs
    // the drop stated, or a navy dialog would sit on a navy page with only
    // its hairline between them.
    MuiDialog: {
      styleOverrides: {
        paper: ({ theme }) => floatingShadow(theme),
      },
    },
    // The scrim under a dialog. MUI's default is 50% black, tuned for a light
    // page; over this app's near-black ground it barely darkens anything, and
    // a navy plate on a navy page needs the page pushed further back than
    // that. `scrim` is the one number, so the About dialog and a confirm dim
    // the page by the same amount.
    MuiBackdrop: {
      styleOverrides: {
        root: {
          backgroundColor: `rgba(3, 6, 10, ${CONTROLS.scrim})`,
          // The invisible backdrop MUI mounts behind a Menu/Popover must stay
          // invisible: it exists only to catch the click that closes them.
          "&.MuiBackdrop-invisible": { backgroundColor: "transparent" },
        },
      },
    },
    MuiTooltip: {
      defaultProps: {
        arrow: true,
        placement: "top-start",
        disableInteractive: true,
        // A hover plate FOLLOWS its anchor while the page under it scrolls
        // (hover a row in a menu, turn the wheel,
        // and the plate stayed where it opened — ending up below the menu it
        // belonged to). Popper only re-measures on scroll when it is told to:
        // `scroll` listens on every scrolling ancestor, not just the window,
        // which is what a plate anchored inside a scrolling menu needs, and
        // `resize` keeps it right when the window changes under an open one.
        // Placement is measured against the VIEWPORT, which is the only
        // boundary a reader actually has. `altBoundary: true` used to sit on
        // `flip` and `preventOverflow` here, and it was the bug: it measures
        // against the clipping ancestors of the ANCHOR instead, and every
        // champion list hangs its cards inside a `SCROLL_PANE`
        // (`overflow: auto`). Popper then judged a 642px blessing plate to
        // have room above an icon 166px down the page — it "fit" that pane's
        // box — and placed it at y=−476, three quarters of it off the top of
        // the window (measured on the Champions screen in card view).
        // Nothing flipped, because by that measurement nothing was wrong.
        //
        // `fallbackPlacements` is the other half. Popper's default gives a
        // BASE placement exactly ONE alternative — `top` may only become
        // `bottom`, `right` only `left` — so a tall plate that fits neither
        // stays where it started and clips. That is the skill plate running
        // off the top of the window. Naming all four
        // sides lets a plate keep looking: the same blessing plate, too tall
        // for the 166 above and the 612 below, now goes `right` and is fully
        // readable, which is why the call sites that used to pick a side by
        // hand no longer do.
        //
        // The variations are named too, and that is not decoration. Popper
        // takes this list VERBATIM: supplying it replaces the expansion it
        // would otherwise build, which for a variation placement is
        // `top-start -> top-end, bottom-start, bottom-end` — alignment kept.
        // The default placement above IS `top-start`, so a bare list of four
        // sides flipped every such plate to a CENTRED `bottom` and lost the
        // edge it was aligned to. Each side therefore offers `-start` and
        // `-end` beside itself, and the aligned plate that has to move stays
        // aligned. `flipVariations` then has nothing left to guess.
        //
        // Following is not the whole job: a plate that tracks its anchor
        // tracks it straight OUT of a scrolling list, and then floats over
        // the page still pinned to a row nobody can see. `hide` is the
        // modifier that answers it — Popper flags the popper the moment its
        // reference is clipped by a scrolling ancestor, and the style
        // override below reads that flag. It is here, on the shared plate,
        // so every named hover gets it from one place.
        slotProps: {
          popper: {
            modifiers: [
              {
                name: "eventListeners",
                options: { scroll: true, resize: true },
              },
              {
                name: "flip",
                options: {
                  fallbackPlacements: [
                    "bottom-start",
                    "bottom",
                    "bottom-end",
                    "top-start",
                    "top",
                    "top-end",
                    "right-start",
                    "right",
                    "right-end",
                    "left-start",
                    "left",
                    "left-end",
                  ],
                },
              },
              { name: "preventOverflow", options: {} },
              { name: "hide", enabled: true },
              // The plate's gap from its anchor — here, not as MUI's margin
              // (zeroed in `tooltip` below), which sits on the anchor's side
              // only: the box Popper measures was 12px wider beside an anchor
              // than above it, so a plate at the window's edge fitted above,
              // moved, no longer fitted, moved back — every update a flicker
              // (a face in the last column).
              { name: "offset", options: { offset: [0, CONTROLS.tipGap] } },
            ],
          },
        },
      },
      styleOverrides: {
        // The hover plate is a small Stuck panel, not a stock gray pill:
        // navy paper, gold hairline, faint lit inner line, soft drop — the
        // same double-frame every real panel wears. One override themes
        // EVERY tooltip in the app (info tips, icon labels, hints).
        tooltip: ({ theme }) => ({
          backgroundColor: theme.vars?.palette.background.paper ?? theme.palette.background.paper,
          color: theme.vars?.palette.text.primary ?? theme.palette.text.primary,
          border: `1px solid ${theme.vars?.palette.divider ?? theme.palette.divider}`,
          ...floatingShadow(theme),
          // The Paper's own corner: a plate shown alone and the same words on
          // a card's plate (`cardPlate`'s `info`) are one shape
          // ("sometimes rectangular, sometimes rounded").
          borderRadius: theme.vars?.shape.borderRadius ?? theme.shape.borderRadius,
          padding: "6px 10px",
          // ONE SIZE AND TWO VOICES IN EVERY HOVER: a
          // name at full strength, what it says quiet. A page part drawn in a
          // hover loses its page size and its gold capitals here, so no call
          // site has to; gold in a hover means the level in play
          // (`LEVEL_MARK`) and nothing else.
          ...SMALL_TEXT,
          fontWeight: 400,
          "& .MuiTypography-body, & .MuiTypography-note": SMALL_TEXT,
          "& .MuiTypography-heading, & .MuiTypography-caps, & .MuiTypography-overline": {
            ...SMALL_TEXT,
            fontWeight: 400,
            letterSpacing: "normal",
            textTransform: "none",
          },
          "& .MuiTypography-caps, & .MuiTypography-overline": {
            color: theme.vars?.palette.text.primary ?? theme.palette.text.primary,
            "&::before": { content: "none" },
          },
          // One readable column for EVERY plate. The width matches MUI's own
          // default, but stating it here names it: `tipMaxW` is the number the
          // rich hovers (relic, blessing, set) are laid out against, so a plate
          // that wants a different column changes ONE token rather than
          // guessing at a framework default. Binding it here reaches all
          // 60-odd tooltips, the same reason the look above lives here.
          maxWidth: CONTROLS.tipMaxW,
          // A hover is structured text (docs/wording.md, rule 10): a catalog
          // string's `\n` starts a new line — one point per line.
          whiteSpace: "pre-line",
          // Never taller than the window: a plate
          // that fits NO side has no placement Popper can settle on, and it
          // flipped between sides every frame — a flicker. Capped, some side
          // always fits; the rare plate past the cap is cut, not jumping.
          maxHeight: `calc(100vh - ${CONTROLS.tipEdge}px)`,
          overflow: "hidden",
          // No margin on any side, whatever the placement: the gap is the
          // popper's `offset` above, so the measured box is the plate's own.
          [`.MuiTooltip-popper[data-popper-placement] &`]: { margin: 0 },
        }),
        arrow: ({ theme }) => ({
          color: theme.vars?.palette.background.paper ?? theme.palette.background.paper,
          "&::before": {
            border: `1px solid ${theme.vars?.palette.divider ?? theme.palette.divider}`,
          },
        }),
        // A tooltip must never grow the DOCUMENT's scroll box (scrolling with a
        // tip open flashed an app scrollbar, vertical or horizontal). The popper is
        // portalled onto <body> and positioned by transform; mid-scroll its
        // position lags a frame and can land past the viewport edge — enough for
        // the page to mint a scrollbar. A hover plate is never something you scroll to, so it
        // has no business in the overflow calculation at all.
        // A plate whose ANCHOR has been scrolled out of view goes with it.
        // `eventListeners` above makes the plate follow its anchor, which on
        // its own walks it out of a scrolling menu and leaves it floating
        // over the page, pointing at a row that is no longer there. The
        // `hide` modifier sets this attribute the moment the reference is
        // clipped by a scrolling ancestor; `visibility` rather than
        // `display` so Popper keeps measuring and the plate comes back the
        // instant the anchor scrolls in again.
        popper: {
          pointerEvents: "none",
          '&[data-popper-reference-hidden="true"]': { visibility: "hidden" },
        },
      },
    },
  },
});

// `applyStyles("dark" | "light")` — ours and MUI's own — means the FAMILY: it
// matches every scheme of that mode, so a component's dark or light touch-up
// reaches Dusk and Mist too, not only the two schemes MUI names.
const withVars = theme as unknown as { getColorSchemeSelector: (scheme: string) => string };
const mdSelector = withVars.getColorSchemeSelector;
withVars.getColorSchemeSelector = (scheme) =>
  scheme === "dark" || scheme === "light"
    ? `*:where(${schemesWhere((t) => t.mode === scheme)}) &`
    : mdSelector(scheme);

export default theme;

/** The tier numeral on an item's corner (a chicken's or Basalt's rank), gold
 *  with a dark outline so it reads on the orange art and on any panel. */
export const TIER_MARK = {
  position: "absolute",
  right: 0,
  bottom: 0,
  transform: "translate(25%, 15%)",
  fontFamily: FONTS.ui,
  fontWeight: 800,
  fontSize: CONTROLS.setCount.font,
  lineHeight: 1,
  letterSpacing: "0.04em",
  color: GOLD_TITLE,
  textShadow: "0 0 2px #000, 0 0 2px #000, 0 1px 1px #000",
  pointerEvents: "none",
  userSelect: "none",
} as const;

/** A wide table packed to its left edge.
 *  Every column as wide as its widest value or its header (an empty column
 *  shrinks to its header), the name column at most `nameColMaxW`; the room
 *  left over is ONE filler cell at the row's right end (`tr::after`), its
 *  rule running on, never a gap mid-row. */
export function packedTableSx(nameCol: number | null) {
  return {
    width: "100%",
    tableLayout: "auto",
    "& th, & td": { width: "1px", whiteSpace: "nowrap" },
    ...(nameCol != null && {
      [`& tr > [data-col="${nameCol}"] > *`]: { maxWidth: CONTROLS.layout.nameColMaxW },
    }),
    // The cells' own rule colour (MUI's TableCell border, a dimmed
    // divider): the plain divider ran on brighter past the last column.
    "& tr::after": {
      content: '""',
      display: "table-cell",
      borderBottom: CONTROLS.hairline,
      borderBottomStyle: "solid",
      borderBottomColor: "var(--mui-palette-TableCell-border)",
    },
  } as const;
}

const COL_FLOOR = "--col-floor";
/** A head cell's width it has once needed (`useHeldColumns`). */
export const COL_HELD = "--col-held";
/** The same for the pinned column while it goes without its name. */
export const COL_HELD_NAMELESS = "--col-held-nameless";
/** A head cell's planned width, for `steadyColumnsSx`. */
export const colFloor = (width: number) => ({ [COL_FLOOR]: `${width}px` }) as CSSProperties;
/** A virtualized table's columns, over a layout that sizes them to what is
 *  mounted (`packedTableSx`), held still as rows come and go or stand as
 *  skeletons. Where the planned widths fit the box (`planned`), the head alone
 *  sizes them: each its own (`colFloor`) or its word where that is wider; a
 *  longer value is cut. Where they do not, they would push the champion's name
 *  out: there a column is as wide as it needs, and never narrows
 *  (`useHeldColumns`). */
export const steadyColumnsSx = (planned: boolean) =>
  planned
    ? {
        "& thead th": { minWidth: `var(${COL_FLOOR})` },
        "& tbody td": { maxWidth: 0 },
      }
    : {
        "&:not([data-name-off]) thead th, & thead th:not(:first-of-type)": {
          minWidth: `var(${COL_HELD}, 0px)`,
        },
        "&[data-name-off] thead th:first-of-type": {
          minWidth: `var(${COL_HELD_NAMELESS}, 0px)`,
        },
      };

/** A row as wide as its tracks, never narrower than its box —
 *  inside a box that scrolls sideways. */
export const TRACKS_WIDE = { width: "max-content", minWidth: "100%" } as const;
/** The same, for a grid whose cells may wrap: as wide as its box, wider
 *  only once every cell is down to its longest word. */
export const TRACKS_FIT = { width: "fit-content", minWidth: "100%" } as const;
/** A text that is never cut: its own width is the least its box may take. */
export const NEVER_CUT = { minWidth: "max-content" } as const;

/** Out of sight, still read out by a screen reader. */
export const SCREEN_READER_ONLY = {
  position: "absolute",
  width: "1px",
  height: "1px",
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  whiteSpace: "nowrap",
} as const;

/** A row's tint laid over a pinned cell's opaque ground. */
export const PIN_TINT = (tint: string) => ({
  backgroundImage: `linear-gradient(${tint}, ${tint})`,
});
/** `useColumnPages`: a table that scrolls
 *  sideways keeps its first column pinned at the left, on the ground the
 *  table stands on so nothing shows through, with a rule at its edge once the rest has
 *  scrolled under it (`data-scrolled`). `data-name-off`: the column shows
 *  its portrait alone, the name kept for a screen reader. */
export const PINNED_FIRST_COL = {
  "& tr > :first-of-type": {
    position: "sticky",
    left: 0,
    zIndex: 1,
    // The ground `useColumnPages` read; the paper until it has.
    bgcolor: "var(--pin-ground, var(--mui-palette-background-paper))",
  },
  // The row's hover and selected tint over the ground: the opaque pinned
  // cell would otherwise hide the tint its row draws under it.
  "& tr.MuiTableRow-hover:hover > :first-of-type": PIN_TINT("var(--mui-palette-action-hover)"),
  "& tr.Mui-selected > :first-of-type": PIN_TINT("var(--mui-palette-action-selected)"),
  "& tr.Mui-selected.MuiTableRow-hover:hover > :first-of-type": PIN_TINT(
    "rgba(var(--mui-palette-primary-mainChannel) / calc(var(--mui-palette-action-selectedOpacity) + var(--mui-palette-action-hoverOpacity)))",
  ),
  // Over the sticky header's other cells.
  "& thead tr > :first-of-type": { zIndex: 3 },
  "&[data-scrolled] tr > :first-of-type": {
    borderRight: CONTROLS.hairline,
    borderRightStyle: "solid",
    borderRightColor: "divider",
  },
  "&[data-name-off] [data-col-name]": SCREEN_READER_ONLY,
  // No name to say which copy: her portrait does, in the relic mark's corner.
  "&[data-name-off] [data-copy-bare]": { display: "flex" },
  "&[data-name-off] [data-portrait-box]:has([data-copy-bare]) [data-badge-corner]": {
    visibility: "hidden",
  },
} as const;

/** A box that shows whole, its cap lifted. */
export const UNCAPPED_H = { maxHeight: "none" } as const;

/** How much of a rarity's colour its words keep (%). */
const RARITY_INK_KEEP = 65;
/** A rarity's WORDS: its colour, lifted where it is too dark to read
 *  (Mythical's deep red). `RARITY_COLORS` is for frames and marks. */
export const rarityInk = (rarity: string): string =>
  `color-mix(in srgb, ${RARITY_COLORS[rarity] ?? GOLD_LIT} ${RARITY_INK_KEEP}%, ${INK_LIFT})`;

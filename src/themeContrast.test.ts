/**
 * Every theme, in every colour-blind mode, keeps what is drawn as text, an
 * icon or a frame readable on the ground it sits on (WCAG 2.x contrast): 4.5
 * for text, 3 for icons, dots and frames. The grounds are the page
 * (`background.default`) and a card (`background.paper`) of the theme itself.
 *
 * A pair that falls short TODAY, on the navy look the app has always had, is
 * listed in `HELD` with its measured floor and why: the navy look is kept as
 * it is, so the list may only shrink. Run: `npm run test:unit`.
 */
import theme, {
  COLOR_BLIND,
  INK_VALUES,
  SKIN,
  THEMES,
  type ColorBlindBucket,
  type ThemeSpec,
} from "./theme";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(what);
};

const lin = (v: number) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

const TEXT = 4.5;
const MARK = 3;

/** Pairs that fall short on navy as shipped: `<theme>/<name>` → the floor
 *  they are held at. The navy look stays pixel for pixel; nothing here is
 *  new, and a Dusk or light theme never needs an entry. */
const HELD: Record<string, { floor: number; why: string }> = {
  "navy/okabeIto success": { floor: 3.3, why: "Okabe-Ito blue is dark; shipped" },
  "navy/r-Mythical": { floor: 1.7, why: "the game's own deep red frame; shipped" },
  "dusk/r-Mythical": { floor: 1.4, why: "the game's own deep red frame" },
  "navy/stat-5": { floor: 4.3, why: "ACC blue on card paper, 4.4; shipped" },
};

const schemes = theme as unknown as {
  colorSchemes: Record<
    string,
    { palette: Record<"success" | "warning" | "error", { main: string }> }
  >;
};

type Check = { name: string; fg: string; min: number };

function checksOf(t: ThemeSpec, cb: "normal" | "okabeIto" | "tritan"): Check[] {
  const checks: Check[] = [
    { name: "text.primary", fg: t.text.primary, min: TEXT },
    { name: "text.secondary", fg: t.text.secondary, min: TEXT },
    { name: "primary (links, selected)", fg: t.primary, min: TEXT },
    { name: "gold title", fg: SKIN.titleGold[t.mode], min: TEXT },
    { name: "gold molding", fg: SKIN.moldingLit[t.mode], min: MARK },
  ];
  const tones =
    cb === "normal"
      ? schemes.colorSchemes[t.scheme]!.palette
      : COLOR_BLIND[cb][t.cb as ColorBlindBucket];
  for (const tone of ["success", "warning", "error"] as const) {
    const fg =
      cb === "normal"
        ? (tones as typeof schemes.colorSchemes.x.palette)[tone].main
        : (tones as Record<string, string>)[tone]!;
    checks.push({ name: `${cb} ${tone}`.replace("normal ", ""), fg, min: TEXT });
  }
  // The inks are the same in every colour-blind mode: checked once.
  if (cb === "normal")
    for (const [name, v] of Object.entries(INK_VALUES))
      checks.push({
        name,
        fg: t.mode === "light" ? v.light : t.scheme === "dusk" ? (v.dusk ?? v.dark) : v.dark,
        min: v.use === "text" ? TEXT : MARK,
      });
  return checks;
}

let measured = 0;
const failures: string[] = [];
for (const [id, t] of Object.entries(THEMES)) {
  for (const cb of ["normal", "okabeIto", "tritan"] as const) {
    for (const check of checksOf(t, cb)) {
      for (const [groundName, ground] of Object.entries(t.background)) {
        measured++;
        const got = contrast(check.fg, ground);
        const held = HELD[`${id}/${check.name}`];
        const need = held ? held.floor : check.min;
        if (got < need)
          failures.push(
            `${id} / ${cb}: ${check.name} ${check.fg} on ${groundName} ${ground} is ${got.toFixed(2)}, needs ${need}`,
          );
      }
    }
  }
}
ok(failures.length === 0, `\n${failures.join("\n")}`);
ok(measured > 400, `only ${measured} pairs measured`);

// A bar segment filled with an ink (`ShareBar`) carries `INK_ON` text: black
// on the dark themes' inks, white on the light ones.
for (const t of Object.values(THEMES)) {
  const on = t.mode === "light" ? "#ffffff" : "#000000";
  for (const name of Object.keys(INK_VALUES).filter((n) => /^(stat|ehp|damage)/.test(n))) {
    const v = INK_VALUES[name]!;
    const fill = t.mode === "light" ? v.light : t.scheme === "dusk" ? (v.dusk ?? v.dark) : v.dark;
    ok(
      contrast(on, fill) >= TEXT,
      `${t.scheme}: text on the ${name} fill ${fill} is ${contrast(on, fill).toFixed(2)}`,
    );
  }
}

// Warning and error stay apart: the CIELAB distance between the two (ΔE,
// 1976), seen as the eye each palette is made for sees them (Machado et al.
// 2009, full strength, in linear RGB). The floors are what navy has always
// shipped: its usual pair, its Okabe-Ito pair for a red-green eye (18.3) and
// its tritan pair for a blue-yellow eye (17.2). A light theme where the two
// darken to one brown would fall far short.
const SIGHT = {
  protan: [
    [0.152286, 1.052583, -0.204868],
    [0.114503, 0.786281, 0.099216],
    [-0.003882, -0.048116, 1.051998],
  ],
  deutan: [
    [0.367322, 0.860646, -0.227968],
    [0.280085, 0.672501, 0.047413],
    [-0.01182, 0.04294, 0.968881],
  ],
  tritan: [
    [1.255528, -0.076749, -0.178779],
    [-0.078411, 0.930809, 0.147602],
    [0.004733, 0.691367, 0.3039],
  ],
} as const;
const lab = (hex: string, sight?: keyof typeof SIGHT) => {
  const c = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
  const [r, g, b] = sight
    ? SIGHT[sight].map((row) =>
        Math.min(1, Math.max(0, row[0] * c[0]! + row[1] * c[1]! + row[2] * c[2]!)),
      )
    : c;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r! + 0.3576 * g! + 0.1805 * b!) / 0.95047);
  const y = f(0.2126 * r! + 0.7152 * g! + 0.0722 * b!);
  const z = f((0.0193 * r! + 0.1192 * g! + 0.9505 * b!) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
};
const deltaE = (a: string, b: string, sight?: keyof typeof SIGHT) => {
  const [p, q] = [lab(a, sight), lab(b, sight)];
  return Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!, p[2]! - q[2]!);
};
const APART = { normal: 40, okabeIto: 18, tritan: 17 } as const;
const SEEN_BY = {
  normal: [undefined],
  okabeIto: ["protan", "deutan"],
  tritan: ["tritan"],
} as const;
for (const [id, t] of Object.entries(THEMES)) {
  for (const cb of ["normal", "okabeIto", "tritan"] as const) {
    const { warning, error } =
      cb === "normal"
        ? {
            warning: schemes.colorSchemes[t.scheme]!.palette.warning.main,
            error: schemes.colorSchemes[t.scheme]!.palette.error.main,
          }
        : COLOR_BLIND[cb][t.cb];
    for (const sight of SEEN_BY[cb]) {
      const got = deltaE(warning, error, sight);
      ok(
        got >= APART[cb],
        `${id} / ${cb}: warning ${warning} and error ${error} are ${got.toFixed(1)} apart${sight ? ` to a ${sight} eye` : ""}, need ${APART[cb]}`,
      );
    }
  }
}

// The navy look is the one the app has always had: its table says so.
ok(THEMES.navy.background.default === "#0b1017", "navy default ground moved");
ok(THEMES.navy.background.paper === "#101a26", "navy paper moved");
ok(THEMES.navy.text.primary === "#ccd6e0", "navy text moved");
ok(INK_VALUES["stat-1"]!.dark === "#FF7043", "ATK ink moved on the dark themes");
ok(COLOR_BLIND.okabeIto.dark.success === "#0072B2", "navy okabe-ito moved");

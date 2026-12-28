/**
 * The locale every number and date is written in: the APP's language, never
 * the OS's. Left to the OS (`toLocaleString()`, `Intl.NumberFormat(undefined)`)
 * or to `toFixed`, a German app on an English Windows read "1.4% Chance" and
 * "1,234" — a decimal point and a thousands comma, the wrong way round for
 * the reader.
 *
 * Settings › Appearance can override the clock and the number format apart
 * from the language (`appearance.clock`, `appearance.numbers`): a time or a
 * date is written in `timeLocale()`, a number in `numberLocale()`, never in
 * `appLocale()` itself, so one change reaches every figure in the app.
 *
 * A leaf module (type imports only), so any helper can use it without a
 * cycle; `I18nProvider` sets it when the language or a format is read and
 * when it changes.
 */
import type { ClockFormat, NumberStyle } from "../api";

let locale = "en-US";
let clock: ClockFormat = "language";
let numbers: NumberStyle = "language";

/** The language's locale: for its WORDS (a list, a casefold). A number or a
 *  time goes through `numberLocale` / `timeLocale`. */
export const appLocale = (): string => locale;

/** Called by `I18nProvider` only. */
export function setAppLocale(next: string): void {
  locale = next;
}

/** Called by `I18nProvider` only. */
export function setAppFormats(nextClock: ClockFormat, nextNumbers: NumberStyle): void {
  clock = nextClock;
  numbers = nextNumbers;
}

/** The locale whose separators each number style writes: "1,234.5",
 *  "1.234,5" and "1 234,5" (French groups with a narrow no-break space). */
const NUMBER_LOCALES = { comma: "en-US", dot: "de-DE", space: "fr-FR" } as const;

/** "1,234.5" as a number style writes it: the style's own label. */
export const numberSample = (style: Exclude<NumberStyle, "language">): string =>
  new Intl.NumberFormat(NUMBER_LOCALES[style]).format(1234.5);

/** The locale a number is written in; `lang` for a caller that names its
 *  language (a catalog placeholder). */
export const numberLocale = (lang: string = locale): string =>
  numbers === "language" ? lang : NUMBER_LOCALES[numbers];

/** The locale a time or a date is written in. A chosen clock sets the hour
 *  cycle (`-u-hc-`) and the region whose date order goes with it: 12-hour
 *  the US (month first), 24-hour Germany (day first). The language keeps its
 *  words; a language with no such region in CLDR (German has no US form)
 *  keeps its own date order and still gets the clock. */
export const timeLocale = (): string =>
  clock === "language"
    ? locale
    : `${locale.split("-")[0]}-${clock === "h12" ? "US-u-hc-h12" : "DE-u-hc-h23"}`;

/** One `Intl.NumberFormat` per number locale for a fixed set of options:
 *  built on first use in each, so a call costs a string compare, never a key
 *  built from the options. */
function cachedFormat(opts: Intl.NumberFormatOptions): () => Intl.NumberFormat {
  let at = "";
  let f: Intl.NumberFormat | null = null;
  return () => {
    const want = numberLocale();
    if (!f || at !== want) {
      at = want;
      f = new Intl.NumberFormat(want, opts);
    }
    return f;
  };
}

/** A number format for a module-level constant: built before the language is
 *  known, so it reads the locale at each call rather than at import. */
export const localNumbers = (opts: Intl.NumberFormatOptions) => {
  const format = cachedFormat(opts);
  return { format: (n: number): string => format().format(n) };
};

/** The formats `fixed` and `upTo` use, one per digit count. */
const digitFormats = (exact: boolean) => {
  const byDigits: (() => Intl.NumberFormat)[] = [];
  return (digits: number) =>
    (byDigits[digits] ??= cachedFormat({
      minimumFractionDigits: exact ? digits : 0,
      maximumFractionDigits: digits,
      useGrouping: false,
    }))();
};
const fixedFormat = digitFormats(true);
const upToFormat = digitFormats(false);

/** `n.toFixed(digits)` in the app's locale ("1.4" / "1,4"), ungrouped as
 *  `toFixed` is. */
export const fixed = (n: number, digits: number): string => fixedFormat(digits).format(n);

/** `Math.round(n * 10^digits) / 10^digits` in the app's locale: at most
 *  `digits` decimals, trailing zeros dropped ("12.5" / "12,5", "12"),
 *  ungrouped. Rounded by `Math.round` first, so a half rounds up (-0.25 to
 *  -0.2) as it did before the locale. */
export const upTo = (n: number, digits: number): string =>
  upToFormat(digits).format(Math.round(n * 10 ** digits) / 10 ** digits);

/** The formats `grouped` uses, one per digit count. */
const groupedFormats: (() => Intl.NumberFormat)[] = [];

/** A figure with the reader's own digit grouping ("1,234" / "1.234"): a
 *  count, a power, a points or damage total. Whole by default, so a total
 *  summed from per-hit floats does not print its fraction; `digits` allows
 *  that many decimals, trailing zeros dropped. */
export const grouped = (n: number, digits = 0): string =>
  (groupedFormats[digits] ??= cachedFormat({ maximumFractionDigits: digits }))().format(n);

/** A byte count as the user reads it. The battle archive is big
 *  enough that the unit matters — "1.4 GB" is what makes someone decline a
 *  move that "1503238553 bytes" would not. Rounded to one decimal past MB,
 *  because a backup folder's size is a judgement call, not an accounting. */
export function sizeOf(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let n = bytes / 1024;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i += 1;
  }
  // Whole numbers below 10 read better with a decimal ("1.4 GB"), above it
  // the decimal is noise ("340 MB").
  return `${n < 10 ? fixed(n, 1) : Math.round(n)} ${units[i]}`;
}

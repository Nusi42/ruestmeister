// The translation layer.
//
// English is the SOURCE OF TRUTH for keys: `en-US.ts` defines the catalog
// type, and every other language is a partial merged over it. A key a
// translator has not reached yet therefore renders as English rather than as
// a raw key name or a hole — a half-translated app is still a usable one.
//
// No i18n dependency: the whole feature is a typed record, a context and a
// `String.replace` for `{placeholders}`. A counted noun takes its form from
// the language's own plural rule (`Intl.PluralRules`): `{count|one:piece|
// other:pieces}` (docs/wording.md, rule 8). A library would bring ICU syntax
// we do not use, and a second way to spell a lookup.

import type React from "react";
import {
  createContext,
  Fragment,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  DEFAULT_LANGUAGE,
  DEV_LANGUAGES,
  DEV_LANGUAGE_SET,
  LANG_KEY,
  LANGUAGE_LABELS,
  PRODUCTION_LANGUAGES,
  PRODUCTION_LANGUAGE_SET,
  type Language,
} from "./types";
import enUS from "./catalogs/en-US";
import deDE from "./catalogs/de-DE";
import { localValue, onOtherWindow } from "../storage";
import { gameCatalogWord, useGameNamesVersion } from "../gameNames";
import { appLocale, numberLocale, setAppFormats, setAppLocale } from "./locale";
import { api, type AppConfig } from "../api";

/** Every key the app can translate — English is what defines the set. */
export type I18nKey = keyof typeof enUS;

/** A complete catalog: every key present, no exceptions. */
type Catalog = { [K in I18nKey]: string };

/**
 * Values a `{placeholder}` may take. Numbers are formatted by the caller when
 * they need grouping — this only substitutes.
 */
export type TParams = Record<string, string | number>;

/**
 * The translate function, exported so helpers OUTSIDE the React tree can take
 * it as a parameter and still get key checking (a plain `string` parameter
 * would let a typo through).
 */
export type TranslateFn = (key: I18nKey, params?: TParams) => string;

/** A catalog sentence whose `nodes` placeholders are filled with MARKUP — a
 *  stat name in its colour inside "Our fastest {stat} against theirs". The
 *  sentence stays ONE key a translator can reorder; only the slot's content
 *  is markup. Never a sentence spliced from fragments. */
export function tNodes(
  t: TranslateFn,
  key: I18nKey,
  params: TParams,
  nodes: Record<string, ReactNode>,
): ReactNode[] {
  const SLOT = "\u0000";
  const text = t(key, {
    ...params,
    ...Object.fromEntries(Object.keys(nodes).map((n) => [n, `${SLOT}${n}${SLOT}`])),
  });
  return text
    .split(SLOT)
    .map((part, i) => (i % 2 ? <Fragment key={i}>{nodes[part]}</Fragment> : part));
}

/** Dev-only audit catalog: the same keys, every value blank. */
const EMPTY_CATALOG: Catalog = Object.fromEntries(Object.keys(enUS).map((k) => [k, ""])) as Catalog;

// A partial language is merged over English, so a missing key falls back
// rather than vanishing.
const CATALOGS: Record<Language, Catalog> = {
  "en-US": enUS,
  "de-DE": { ...enUS, ...deDE },
  empty: EMPTY_CATALOG,
};

/** The locale numbers and dates are written in: the language's own, and
 *  English for the blank audit catalog. */
const localeOf = (lang: Language): string => (lang === "empty" ? DEFAULT_LANGUAGE : lang);

/** Which keys a Playwright spec reads, for check:quick's choice of specs
 *  (tests/playwright/coverage.ts installs it before the page loads). Read
 *  once here, so `translate` pays no global lookup; undefined outside that
 *  run. The e2e run drives the shipped bundle, so this cannot be a build flag. */
const SPEC_KEYS = (globalThis as { __ruestmeisterKeys?: Set<string> }).__ruestmeisterKeys;

/** A key in one language, its `{placeholders}` filled. `useT` is this bound to
 *  the active language; a script or a test outside React calls it directly. */
export function translate(lang: Language, key: I18nKey, params?: TParams): string {
  SPEC_KEYS?.add(key);
  // A catalog entry that IS a game word follows the game's language, not the
  // app's (docs/ssot.md, "Game names"); the blank audit language still blanks it.
  const game = lang === "empty" ? null : gameCatalogWord(key);
  const value = game ?? CATALOGS[lang][key] ?? enUS[key];
  if (!params) return value;
  return pluralForms(lang, value, params).replace(/\{(\w+)\}/g, (whole, name: string) =>
    // An unknown placeholder is left as written: it is a bug in the
    // catalog, and showing it beats silently dropping the word.
    name in params ? paramText(lang, params[name]!) : whole,
  );
}

/** One `Intl.PluralRules` per language, made on first use. */
const pluralRules = new Map<string, Intl.PluralRules>();

/** `{count|one:piece|other:pieces}` → the form the language's plural rule
 *  picks for `count`: "1 piece", "3 pieces". The forms are named by the
 *  rule's categories (one, few, many, other …), so a language with more
 *  forms than English writes them all; `other` stands in for a missing one,
 *  and for a count that is no number. A form holds no `{placeholder}`. */
function pluralForms(lang: Language, value: string, params: TParams): string {
  return value.replace(/\{(\w+)\|([^{}]*)\}/g, (whole, name: string, list: string) => {
    if (!(name in params)) return whole;
    const locale = localeOf(lang);
    let rules = pluralRules.get(locale);
    if (!rules) pluralRules.set(locale, (rules = new Intl.PluralRules(locale)));
    const n = Number(params[name]);
    const forms = new Map(
      list.split("|").map((f) => [f.slice(0, f.indexOf(":")), f.slice(f.indexOf(":") + 1)]),
    );
    return forms.get(Number.isFinite(n) ? rules.select(n) : "other") ?? forms.get("other") ?? whole;
  });
}

/** A key in the app's current language, for a label read outside React (a
 *  table built once and read at each use). The locale IS the language, but
 *  for the blank audit one, which reads English here. */
export const translateNow = (key: I18nKey, params?: TParams): string =>
  translate(appLocale() as Language, key, params);

/** A placeholder's value as text. A fraction takes the language's decimal
 *  mark ("1.5" / "1,5"); a whole number stays as `String` writes it,
 *  ungrouped, since ids, years and levels ride the same placeholders. */
function paramText(lang: Language, v: string | number): string {
  if (typeof v !== "number" || Number.isInteger(v)) return String(v);
  return v.toLocaleString(numberLocale(localeOf(lang)), {
    useGrouping: false,
    maximumFractionDigits: 20,
  });
}

const isDev: boolean = Boolean(import.meta.env?.DEV);

function isSupported(code: string | null): code is Language {
  if (code == null) return false;
  if (PRODUCTION_LANGUAGE_SET.has(code)) return true;
  // The blank catalog is a development tool. Honouring it in a release build
  // would let a stale preference render an unreadable app with no way back.
  return isDev && DEV_LANGUAGE_SET.has(code);
}

/** The language the OS asks for, as far as we can serve it. */
function detectLanguage(): Language {
  try {
    const wanted = navigator.languages?.length > 0 ? navigator.languages : [navigator.language];
    for (const raw of wanted) {
      const code = String(raw ?? "").toLowerCase();
      // An exact match first ("de-de"), then the bare language ("de"), so a
      // de-AT user gets German rather than English.
      //
      // TWO passes, not one test with an `||`: a single pass returns whichever
      // supported code matches EITHER way first, so the moment two regions of
      // one language ship (pt-BR and pt-PT), a pt-PT browser would be handed
      // whichever of them the list happens to name first.
      for (const supported of PRODUCTION_LANGUAGE_SET) {
        if (code === supported.toLowerCase()) return supported as Language;
      }
      for (const supported of PRODUCTION_LANGUAGE_SET) {
        if (code.split("-")[0] === supported.toLowerCase().split("-")[0]) {
          return supported as Language;
        }
      }
    }
  } catch {
    // A webview without navigator.languages is not worth an error path.
  }
  return DEFAULT_LANGUAGE;
}

/** The language chosen on this PC (the user guide: it stays on this PC). */
const storedLang = localValue("machine", LANG_KEY);

function storedLanguage(): Language {
  const raw = storedLang.get();
  return isSupported(raw) ? raw : detectLanguage();
}

/** The clock and number formats (Settings › Appearance), from the config. */
type Formats = Pick<AppConfig["appearance"], "clock" | "numbers">;

export type I18nContextValue = {
  lang: Language;
  setLang: (lang: Language) => void;
  /** The app pushes the config's formats here whenever they change. */
  setFormats: (formats: Formats) => void;
  t: TranslateFn;
};

/** Whether this window has its formats yet: the first provider of a window
 *  reads them from the config once (the chat and search-tree windows have no
 *  other way to them); a push from the app wins over that read. */
let formatsKnown = false;

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLang] = useState<Language>(() => {
    const first = storedLanguage();
    setAppLocale(localeOf(first));
    return first;
  });

  const [formats, setFormats] = useState<Formats | null>(null);
  const changeFormats = useCallback((next: Formats) => {
    formatsKnown = true;
    setAppFormats(next.clock, next.numbers);
    setFormats(next);
  }, []);
  useEffect(() => {
    if (formatsKnown) return;
    formatsKnown = true;
    void api.getConfig().then(
      (c) => changeFormats(c.appearance),
      () => {
        // No config (a backend that cannot answer): the language's formats.
      },
    );
  }, [changeFormats]);

  const changeLang = useCallback((next: Language) => {
    setAppLocale(localeOf(next));
    setLang(next);
    // Matching the detected language is stored as "no preference", so a
    // user who moves the OS to another language follows it rather than
    // staying pinned to a choice they made once by agreeing with us.
    storedLang.set(next === detectLanguage() ? null : next);
  }, []);

  // The language is this PC's: picked in one window, it is every window's.
  useEffect(
    () =>
      onOtherWindow(LANG_KEY, () => {
        const next = storedLanguage();
        setAppLocale(localeOf(next));
        setLang(next);
      }),
    [],
  );

  // The game's names are part of what `t` answers (catalog words that are
  // game words), and every name-bearing surface already re-renders on `t`:
  // a new set of names is a new `t`.
  const names = useGameNamesVersion();
  const t = useCallback<TranslateFn>(
    (key, params) => translate(lang, key, params),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `names` and `formats` are the point: a new `t` per name set and per format, so every figure is written again
    [lang, names, formats],
  );

  const value = useMemo<I18nContextValue>(
    () => ({ lang, setLang: changeLang, setFormats: changeFormats, t }),
    [lang, changeLang, changeFormats, t],
  );
  return <I18nContext value={value}>{children}</I18nContext>;
}

export function useI18n(): I18nContextValue {
  const ctx = use(I18nContext);
  if (!ctx) throw new Error("useI18n must be used inside <I18nProvider>");
  return ctx;
}

/** The common case: only the translate function. */
export function useT(): TranslateFn {
  return useI18n().t;
}

/**
 * Casefold for MATCHING TEXT A USER READ — a search box against a row's
 * title, a filter against a name.
 *
 * `toLowerCase()` applies the English rule wherever it runs: Turkish maps
 * `I → ı` and `İ → i`, so a Turkish reader typing the word they can SEE on
 * the row fails to match it. The locale-aware form is the same call with the
 * language supplied, and the language is the one the text was rendered in.
 *
 * Not for identifiers. A language code, a game constant, a stored key and an
 * enum spelling are ASCII the user never typed, and casefolding those per
 * locale is how `"ID" === "ıd"` gets to be true somewhere — keep
 * `toLowerCase()` there, where the English rule is the correct rule.
 *
 * The game's own names carry characters nobody types: a non-breaking space,
 * a curly apostrophe, a dash, a soft hyphen, zero-width marks. They read as
 * the plain space, apostrophe and hyphen (or as nothing), so "Kael's" finds
 * "Kael’s". Letters of any language stay as they are: an umlaut is not
 * stripped, and "ä" still does not match "a".
 */
export function foldForSearch(text: string, lang: Language): string {
  return text
    .toLocaleLowerCase(lang)
    .replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, "")
    .replace(/[\p{Zs}]/gu, " ")
    .replace(/[\u2018\u2019\u201B\u02BC\u0060\u00B4]/g, "'")
    .replace(/[\u2010-\u2015\u2212]/g, "-");
}

/** `fold` (the active language's casefold) that keeps every character where
 *  it stood: a hit's offsets in the folded text must be its offsets in the
 *  shown text — a doc search's marks, a page search's highlight ranges. A
 *  fold that changes the length (Turkish İ) falls back to folding one
 *  character at a time and keeping any that would grow. */
export function foldInPlace(text: string, fold: (text: string) => string): string {
  const whole = fold(text);
  if (whole.length === text.length) return whole;
  let out = "";
  for (const c of text) {
    const f = fold(c);
    out += f.length === c.length ? f : c;
  }
  return out;
}

/** `foldForSearch` bound to the active language — what a component filtering
 *  rendered rows wants. */
export function useFold(): (text: string) => string {
  const { lang } = useI18n();
  return useCallback((text: string) => foldForSearch(text, lang), [lang]);
}

/** Names joined the way the active language lists them ("A, B and C") —
 *  never an English ", " spliced into a translated sentence. */
export function useListJoin(): (items: readonly string[]) => string {
  const { lang } = useI18n();
  return useMemo(() => {
    const list = new Intl.ListFormat(lang, { type: "conjunction" });
    return (items: readonly string[]) => list.format(items);
  }, [lang]);
}

/**
 * The languages to offer, each labelled in ITSELF.
 *
 * The blank audit catalog is listed only in a dev build, and first — it is a
 * tool, and a tool belongs where a developer looks for it rather than mixed in
 * among the real languages.
 */
export function useLanguageOptions(): ReadonlyArray<{ code: Language; label: string }> {
  // `isDev` is fixed at build time, so this list is built once and never again.
  return useMemo(() => {
    const production = PRODUCTION_LANGUAGES.map((code) => ({
      code: code as Language,
      label: LANGUAGE_LABELS[code],
    }));
    if (!isDev) return production;
    const dev = DEV_LANGUAGES.map((code) => ({
      code: code as Language,
      label: LANGUAGE_LABELS[code],
    }));
    return [...dev, ...production];
  }, []);
}

export { DEFAULT_LANGUAGE, LANGUAGE_LABELS, PRODUCTION_LANGUAGES, DEV_LANGUAGES } from "./types";
export type { Language } from "./types";

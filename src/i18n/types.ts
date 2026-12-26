// The supported languages, named once.
//
// Every other module — the provider, the selector, the catalog files, the
// README lookup and `scripts/check-i18n.mjs` — reads the codes from here, so
// adding a language is an entry in this list plus its catalog file, never a
// hunt through the UI for places that spell a locale out.

/** Languages a user can pick in a shipped build. */
export const PRODUCTION_LANGUAGES = ["en-US", "de-DE"] as const;

/**
 * Dev-only languages. `empty` renders every catalog string as "" — anything
 * still legible on screen under it is text that never went through `t()`,
 * which makes an audit a glance rather than a grep. It is hidden from release
 * builds, so a user can never strand themselves in a blank app.
 */
export const DEV_LANGUAGES = ["empty"] as const;

export const SUPPORTED_LANGUAGES = [...PRODUCTION_LANGUAGES, ...DEV_LANGUAGES] as const;

export type ProductionLanguage = (typeof PRODUCTION_LANGUAGES)[number];
export type DevLanguage = (typeof DEV_LANGUAGES)[number];
export type Language = (typeof SUPPORTED_LANGUAGES)[number];

/** What a fresh install speaks, and what any unreadable preference falls back to. */
export const DEFAULT_LANGUAGE: ProductionLanguage = "en-US";

export const PRODUCTION_LANGUAGE_SET: ReadonlySet<string> = new Set(PRODUCTION_LANGUAGES);
export const DEV_LANGUAGE_SET: ReadonlySet<string> = new Set(DEV_LANGUAGES);

/** localStorage key holding the chosen language. */
export const LANG_KEY = "ruestmeister.lang";

/** How each language names ITSELF — a language list nobody can read is useless. */
export const LANGUAGE_LABELS: Record<Language, string> = {
  "en-US": "English (EN)",
  "de-DE": "Deutsch (DE)",
  empty: "Empty (dev)",
};

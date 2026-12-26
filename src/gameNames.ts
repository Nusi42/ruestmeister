// The game's own names in the GAME CLIENT's language — what the player sees
// in the game, whatever language the app itself speaks (docs/ssot.md, "Game
// names"). The backend reads and stores them per client language
// (`src-tauri/src/game_names.rs`); this module holds the ones shown now and
// answers lookups by the SSOT's keys (`gameNames` in game-surface.json). A
// name it lacks is the built-in English, so every lookup takes the fallback.
//
// Pure state, no backend import: the i18n layer reads it (`catalogWords`),
// and `gameNamesLoad.ts` fills it. Tables built from names at import time
// register an `onGameNames` applier and are laid over again on every change.

import { useSyncExternalStore } from "react";
import gameSurface from "./gameSurface";
import type { UiMsg } from "./appMessages";

const GN = gameSurface.gameNames;

export type GameNamesStatus = {
  /** The language shown, as the client names it (`de-DE`); null = English built-in. */
  lang: string | null;
  languages: string[];
  readAtMs: number | null;
  /** Set while a read runs. */
  reading: { done: number; total: number } | null;
  /** Why the last read stopped, when it failed. */
  error: UiMsg | null;
};

export type GameNamesData = {
  status: GameNamesStatus;
  texts: Record<string, string>;
  skills: Record<string, string>;
  /** What each mastery does, by its id. */
  masteryTexts: Record<string, string>;
};

export const NO_GAME_NAMES: GameNamesStatus = {
  lang: null,
  languages: [],
  readAtMs: null,
  reading: null,
  error: null,
};

let texts: Record<string, string> = {};
let skills: Record<string, string> = {};
let masteryTexts: Record<string, string> = {};
let status: GameNamesStatus = NO_GAME_NAMES;
/** Bumped whenever the names change — what a render keyed on them watches. */
let version = 0;
const listeners = new Set<() => void>();
const appliers: (() => void)[] = [];

/** The game's text for an l10n key, or null. */
export function gameText(key: string | null | undefined): string | null {
  return key ? (texts[key] ?? null) : null;
}

export type GameNameFamily = keyof typeof GN.keys;

/** An SSOT template's `{id}` filled in: every game key or format with a
 *  record's number in it is spelled this one way. */
export const fillId = (template: string, id: string | number): string =>
  template.replace("{id}", String(id));

/** A family's key for one record (SSOT `gameNames.keys`). */
export function gameKey(family: GameNameFamily, id: string | number): string {
  return fillId(GN.keys[family], id);
}

/** The game's text for one record of a family, or null. */
export function gameName(family: GameNameFamily, id: string | number): string | null {
  return gameText(gameKey(family, id));
}

/** A skill's name in the game's language (a mastery's too), or null. */
export function gameSkillName(id: number): string | null {
  return skills[String(id)] ?? null;
}

/** What a mastery does, in the game's language, or null. */
export function gameMasteryText(id: number): string | null {
  return masteryTexts[String(id)] ?? null;
}

/** The client's short name for a stat, by its engine field, or null. */
export function gameStatShort(field: string): string | null {
  const text = gameText((GN.stats as Record<string, string>)[field]);
  return text == null ? null : statShortClean(text);
}

/** A client stat abbreviation without its dashes and stray dots — German
 *  K.-QT reads KQT — keeping a dot between two letters, as English C.RATE
 *  has it. */
export const statShortClean = (text: string): string =>
  text
    .replace(/-|\.(?!\p{L})|(?<!\p{L})\./gu, "")
    .replace(/\s+/g, " ")
    .trim();

/** The game word a catalog entry stands for (SSOT `gameNames.catalogWords`),
 *  or null — the i18n layer shows it in place of the catalog's English. */
export function gameCatalogWord(catalogKey: string): string | null {
  return gameText((GN.catalogWords as Record<string, string>)[catalogKey]);
}

/** The language the names are in, or null for the English built-in. */
export const gameNamesLang = (): string | null => (Object.keys(texts).length ? status.lang : null);

export const gameNamesStatus = (): GameNamesStatus => status;

/**
 * Runs `apply` now and after every change: a table built from names at
 * import time lays the game's names over its English here, keeping its own
 * English to fall back to.
 */
export function onGameNames(apply: () => void): void {
  appliers.push(apply);
  apply();
}

/** Each record's English as it was built, kept the first time a name is
 *  laid over it — a name the game lacks, or another language without it,
 *  goes back to this, never to the language shown before. */
const BUILT_ENGLISH = new WeakMap<object, Record<string, unknown>>();

/** Sets `fields` on `row` from the game's names; a null takes the row's own
 *  English. The ONE way a table built at import time follows the names. */
export function layGameNames<T extends object>(
  row: T,
  fields: Partial<Record<keyof T & string, unknown>>,
): void {
  const at = row as Record<string, unknown>;
  let en = BUILT_ENGLISH.get(row);
  if (!en) BUILT_ENGLISH.set(row, (en = {}));
  for (const [f, v] of Object.entries(fields)) {
    if (!(f in en)) en[f] = at[f];
    at[f] = v ?? en[f];
  }
}

/** The SSOT label overrides (`gameNames.labels`): every path the game has a
 *  text for takes it, the rest go back to the English they started with. */
const LABEL_ENGLISH = new Map<string, string>();
function applyLabels() {
  for (const [path, key] of Object.entries(GN.labels as Record<string, string>)) {
    const parts = path.split(".");
    const last = parts.pop() as string;
    let node: unknown = gameSurface;
    for (const p of parts) node = (node as Record<string, unknown> | undefined)?.[p];
    if (node == null || typeof node !== "object") continue;
    const holder = node as Record<string, unknown>;
    if (!LABEL_ENGLISH.has(path)) {
      if (typeof holder[last] !== "string") continue;
      LABEL_ENGLISH.set(path, holder[last] as string);
    }
    holder[last] = gameText(key) ?? LABEL_ENGLISH.get(path);
  }
}
appliers.push(applyLabels);

/** Takes a fresh set of names (the loader, a spec) and lays it over every table. */
export function setGameNames(data: GameNamesData): void {
  texts = data.texts ?? {};
  skills = data.skills ?? {};
  masteryTexts = data.masteryTexts ?? {};
  status = data.status ?? NO_GAME_NAMES;
  for (const apply of appliers) apply();
  version++;
  listeners.forEach((l) => l());
}

/** A status change with the same names (a read moving on). */
export function setGameNamesStatus(next: GameNamesStatus): void {
  status = next;
  version++;
  listeners.forEach((l) => l());
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** Re-renders on every change; the number is what a memo keys on. */
export function useGameNamesVersion(): number {
  return useSyncExternalStore(subscribe, () => version);
}

export function useGameNamesStatus(): GameNamesStatus {
  return useSyncExternalStore(subscribe, () => status);
}

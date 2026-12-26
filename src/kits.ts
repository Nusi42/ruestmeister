// Champion kits, from the corpus, never stored. A plan names a skill by its
// TYPE ID; everything about that skill (name, form, cast side, slot number)
// is looked up here, and the runner maps it to the live kit at cast time.
// One cache per session: the corpus answer never changes.

import { useEffect, useState } from "react";
import { api, type SkillText, type TargetSide } from "./api";
import { gameSkillName, layGameNames, onGameNames } from "./gameNames";
import { baseTypeId, HERO_DIV } from "./heroKind";
import { skillDescription } from "./stats";
import skillSlots from "../docs/reference/data/skill-slots.json";

/** One kit entry (kit order). `form` 2 = a Mythical's second form. */
export type PlanSkill = {
  name: string | null;
  type_id: number;
  /** The skill's own cooldown, as the corpus states it (0 = no cooldown). */
  cooldown: number;
  /** A passive — never cast, so a plan can never name it. Only ever set on a
   *  kit fetched WITH passives; a plan's kit has none. */
  passive?: boolean;
  /** The body this skill belongs to, for a boss that swaps between several
   *  (the Chimera). Absent for every ordinary champion. */
  body?: string | null;
  form?: number;
  side: TargetSide;
  /** The skill refuses its OWN caster — its own axis, crossing both the
   *  living and the fallen ally sides. */
  excludesSelf?: boolean;
  /** Veil does not hide a target from this skill (`aimable`). */
  seesVeil?: boolean;
  /** Casting this CHANGES THE CHAMPION'S BODY — a Mythical's way into her
   *  `form: 2` kit, which she cannot reach otherwise. */
  metamorph?: boolean;
  /** False: the skill does the same whatever it is aimed at (an area hit, a
   *  team buff), so one target answers for every one. */
  aimed?: boolean;
};

/** skill id → [hero base, form, slot] — GENERATED from the corpora
 *  (scripts/gen-skill-slots.mjs). The slot is the A-number the hero screen
 *  shows (kit order), and what makes an ascension's twin the same skill. It
 *  does NOT say which picture a skill wears — the game states that per skill
 *  (skill-icons.json); icons only guess from the slot for a skill newer than
 *  the last sync. */
export const SKILL_SLOTS: Record<string, [number, number, number]> = {
  ...(skillSlots.slots as unknown as Record<string, [number, number, number]>),
};

/** Lays the slots of champions the game added or changed after this build
 *  over the generated ones (backend `learned.rs`, which already decided
 *  where a learned kit wins — a skill inserted mid-kit moves the rest). */
export function addLearnedSlots(learned: Record<string, [number, number, number]>): void {
  Object.assign(SKILL_SLOTS, learned);
}

/** The skill among `ids` that stands in `skillId`'s place — same hero, form
 *  and slot. An ascension can swap a skill for an upgraded twin in ONE slot
 *  (Kael 1510 casts 15102, Kael 1513+ casts 15104), so this is what a pick
 *  made on one variant means on another. */
export function skillSlotTwin(skillId: number, ids: readonly number[]): number | undefined {
  const known = SKILL_SLOTS[String(skillId)];
  if (!known) return undefined;
  return ids.find((id) => {
    const k = SKILL_SLOTS[String(id)];
    return k != null && k[0] === known[0] && k[1] === known[1] && k[2] === known[2];
  });
}

/** Where a PLANNED skill sits in a kit: itself, or — an ascension having
 *  swapped it for its twin in the same slot (`skillSlotTwin`) — that twin.
 *  A plan names a skill by id, and the champion who casts it may be another
 *  variant: an imported team's, or her own after she ascended. -1 = neither. */
export function planSkillIndex(kit: readonly { type_id: number }[], skillId: number): number {
  const i = kit.findIndex((s) => s.type_id === skillId);
  if (i >= 0) return i;
  const twin = skillSlotTwin(
    skillId,
    kit.map((s) => s.type_id),
  );
  return twin == null ? -1 : kit.findIndex((s) => s.type_id === twin);
}

/** Ascension variants carry their own type ids; compare champs by base id. */
export function sameChamp(a: number, b: number): boolean {
  return baseTypeId(a) === baseTypeId(b);
}

/** Whether `team` is the side fighting on `board`: every one of its
 *  champions is there. A summon is one more unit, never a miss; a team of
 *  nobody fights nothing. */
export function teamOnBoard(
  team: readonly { type_id: number }[],
  board: readonly number[],
): boolean {
  return team.length > 0 && team.every((s) => board.some((b) => sameChamp(b, s.type_id)));
}

/** Whether every champion `held` (a picker's squad) is one of `team`'s —
 *  so fielding the team replaces nothing the user set up. Nobody held is
 *  true. */
export function heldByTeam(held: readonly number[], team: readonly { type_id: number }[]): boolean {
  return held.every((h) => team.some((s) => sameChamp(h, s.type_id)));
}

/** Ascension variants carry their own type ids — kits key by the base. */
export function champKey(typeId: number): string {
  return String(Math.floor(typeId / HERO_DIV));
}

const cache = new Map<string, PlanSkill[]>();
const pending = new Map<string, Promise<PlanSkill[]>>();
const listeners = new Set<() => void>();

/** The cache key for one ASK. Passives are cached SEPARATELY: the two answers
 *  differ, and one key per champion would serve a plan the passives it can
 *  never name (or a reader the actives-only list, whichever asked first).
 *  Spelled once — three call sites deriving the same key by hand is three
 *  chances for one of them to drift and quietly split the cache. */
export function kitKey(typeId: number, withPassives: boolean): string {
  // A kit read WITH passives is the exact variant's: a later ascension can add
  // a passive (Togron's top form), so one key per champion served the base
  // form's shorter list to whoever asked after it.
  return withPassives ? `${typeId}+p` : champKey(typeId);
}

/** The kit, once loaded; empty until then (or for a champion the corpus does
 *  not know). Sync — the hook below is what re-renders when it lands. */
export function kitOf(typeId: number, withPassives = false): PlanSkill[] {
  return cache.get(kitKey(typeId, withPassives)) ?? [];
}

/** Whether the kit has come back (an empty one included). */
export function kitLoaded(typeId: number, withPassives = false): boolean {
  return cache.has(kitKey(typeId, withPassives));
}

export function loadKit(typeId: number, withPassives = false): Promise<PlanSkill[]> {
  const key = kitKey(typeId, withPassives);
  const have = cache.get(key);
  if (have) return Promise.resolve(have);
  let p = pending.get(key);
  if (!p) {
    p = api
      .heroKit(typeId, withPassives)
      .then((rows) =>
        rows.map((s) => ({
          name: s.name,
          type_id: s.typeId,
          cooldown: s.cooldown,
          ...(s.passive ? { passive: true } : {}),
          ...(s.metamorph ? { metamorph: true } : {}),
          ...(s.aimed === false ? { aimed: false } : {}),
          ...(s.body ? { body: s.body } : {}),
          ...(s.form === 2 ? { form: 2 } : {}),
          side: s.side,
          excludesSelf: s.excludesSelf,
          ...(s.seesVeil ? { seesVeil: true } : {}),
        })),
      )
      .catch(() => [] as PlanSkill[])
      .then((kit) => {
        cache.set(key, kit);
        pending.delete(key);
        listeners.forEach((l) => l());
        return kit;
      });
    pending.set(key, p);
  }
  return p;
}

/** Loads every kit the ids name and hands out a reader for them. The reader
 *  is a fresh function each time a kit lands, so a memo keyed on it
 *  recomputes. */
export function useKits(typeIds: number[], withPassives = false): (typeId: number) => PlanSkill[] {
  const [reader, setReader] = useState(() => (id: number) => kitOf(id, withPassives));
  const key = typeIds.map((id) => kitKey(id, withPassives)).join(",");
  useEffect(() => {
    const bump = () => setReader(() => (id: number) => kitOf(id, withPassives));
    listeners.add(bump);
    for (const id of typeIds) {
      if (!cache.has(kitKey(id, withPassives))) void loadKit(id, withPassives);
    }
    return () => {
      listeners.delete(bump);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the joined key IS the dependency
  }, [key, withPassives]);
  return reader;
}

/** A kit entry by skill type id — or its slot twin (`planSkillIndex`). */
export function skillOf(champTypeId: number, skillTypeId: number): PlanSkill | undefined {
  const kit = kitOf(champTypeId);
  return kit[planSkillIndex(kit, skillTypeId)];
}

/** A skill's slot NUMBER as the game counts it: within its own FORM — a
 *  Mythical's second kit starts at 1 again. The ONE spelling of that count,
 *  for the chips (`skillSlot`) and the seeded plans alike. */
export function slotInForm(kit: PlanSkill[], index: number): number {
  const form = kit[index]?.form ?? 1;
  return kit.slice(0, index).filter((s) => (s.form ?? 1) === form).length + 1;
}

// ------------------------------- skill texts --------------------------------
// The corpus text behind every skill icon's hover — kit skills and the
// granted ones (relic, blessing, mastery) alike. Cached per id for the app's
// life: the corpus is embedded and never changes underneath.

const TEXTS = new Map<number, SkillText | null>();
const textListeners = new Set<() => void>();
let textsInFlight: Promise<void> | null = null;
let textsWanted = new Set<number>();

function fetchTexts() {
  if (textsInFlight) return;
  const ids = [...textsWanted].filter((id) => !TEXTS.has(id));
  textsWanted = new Set();
  if (ids.length === 0) return;
  textsInFlight = api
    .skillTexts(ids)
    .then((got) => {
      for (const id of ids) TEXTS.set(id, got[String(id)] ?? null);
    })
    .catch(() => {
      for (const id of ids) TEXTS.set(id, null);
    })
    .finally(() => {
      textsInFlight = null;
      textListeners.forEach((l) => l());
      fetchTexts();
    });
}

/** The corpus text of a skill, once loaded; undefined while unknown. */
export function skillTextOf(typeId: number): SkillText | null | undefined {
  return TEXTS.get(typeId);
}

/** A skill the game hides from the player: a helper of another one, which can
 *  wear that one's very name (Teox 89805 beside his passive 89804) and gives
 *  itself away only by its text, as in the backend's kit (`damage.rs`,
 *  `speaks`). `SKILL_SLOTS` lists what the hero screen shows; a skill whose
 *  text is not known is never taken for one. */
export function isHiddenHelper(typeId: number, text: SkillText | null | undefined): boolean {
  return (
    text != null &&
    SKILL_SLOTS[String(typeId)] == null &&
    skillDescription(text.description, typeId) == null
  );
}

// The game's names follow its language: a kit already read takes the new
// skill names in place, and every skill text read so far is asked again.
onGameNames(() => {
  for (const kit of cache.values())
    for (const s of kit) layGameNames(s, { name: gameSkillName(s.type_id) });
  listeners.forEach((l) => l());
  const read = [...TEXTS.keys()];
  if (read.length === 0) return;
  TEXTS.clear();
  for (const id of read) textsWanted.add(id);
  fetchTexts();
});

/** Loads the texts for `typeIds` (once each) and re-renders when they land;
 *  returns the reader. */
export function useSkillTexts(typeIds: number[]): (typeId: number) => SkillText | null | undefined {
  // The reader is state, replaced (a fresh identity) when texts land, so
  // consumers memoized on it re-run.
  const [reader, setReader] = useState(() => skillTextOf);
  const key = typeIds.join(",");
  useEffect(() => {
    const listener = () => setReader(() => (id: number) => TEXTS.get(id));
    textListeners.add(listener);
    for (const id of key ? key.split(",").map(Number) : []) if (!TEXTS.has(id)) textsWanted.add(id);
    fetchTexts();
    return () => {
      textListeners.delete(listener);
    };
  }, [key]);
  return reader;
}

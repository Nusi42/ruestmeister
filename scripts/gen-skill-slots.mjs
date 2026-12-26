#!/usr/bin/env node
// A kit skill's SLOT — its A-number — derived ONCE, here, from the two
// corpora, and read as data by the UI and the backend. Neither re-derives it.
//
// The rule: slot is the skill's 1-based position among the VISIBLE skills of
// its form in HER VARIANT'S kit (HeroType.AllSkillTypeIds, hero-affinities.json
// `kit`) — the order the hero screen lists them in (read live off
// Helicath's skill rows). NOT the id's last digits: an ascension can swap a
// skill for an upgraded twin under another id (Kael's Acid Rain is 15102 up to
// ascension 2 and 15104 from 3 — same slot, which is what `skillSlotTwin`
// reads), reorder the kit (Coldheart's A1 is 404), or add a hidden helper that
// takes no slot (Vizug's 89105).
//
// It does NOT decide a skill's PICTURE. The game states that per skill, and
// scripts/sync-bundle-icons.mjs reads it into skill-icons.json — the atlas
// numbering is the artist's and differs from the kit order for 39 champions
// (Helicath's A2 draws 7200_s3). The slot is only the icon GUESS for a skill
// newer than the last sync; the hero keys below (an NPC twin's avatar atlas, a
// boss family's) exist for that guess.
//
//   node scripts/gen-skill-slots.mjs           rewrite docs/reference/data/skill-slots.json
//   node scripts/gen-skill-slots.mjs --check   fail if it is stale (build gate)
//
// A skill is mapped only to the hero whose id space it belongs to (the SSOT
// kit id rule) — shared NPC skills sit in many kits and have no per-hero
// art. The one exception is a boss TIER listing skills minted in its
// family's id space (Skavag 22190's 221806): the family shares one atlas,
// keyed by the avatar every tier names, so those are the tier's own. One skill, one slot: a skill that lands on two different slots across
// a champion's variants is resolved by her HIGHEST variant — the atlas is
// authored for the full kit (Isheth 27066 lists five own skills where 27060
// lists three, and her atlas has s1..s5) — and every such disagreement is
// printed, so a new one is seen rather than drawn wrong quietly.

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { splitMetamorphId } from "../src/metamorph.ts";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const OUT = join(ROOT, "docs", "reference", "data", "skill-slots.json");
const json = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));

const KIT = json("shared/game-surface.json").battle.skillKit;
const heroes = json("docs/reference/data/hero-affinities.json").heroes ?? [];
const corpus = json("docs/reference/data/skill-formulas.json");
const skills = new Map((corpus.skills ?? corpus).map((s) => [s.id, s]));

const slots = new Map(); // skill id -> [heroBase, form, slot]
const conflicts = [];
/** The FORM a kit skill belongs to and the id its slot arithmetic reads, for
 *  the one hero key it could belong to. Three schemes, and a kit only ever
 *  uses one of them (SSOT battle.skillKit):
 *    plain      12501         -> form 1
 *    metamorph  812501        -> form 2, the SSOT digit in front of its own id
 *    chimera    1266901..4..  -> the FORM as a leading digit over one shared
 *                                skill key, form*chimeraFormIdFactor + rest
 *  Null when the id is not this hero's at all — a shared NPC skill sits in
 *  many kits and draws no per-hero art. The chimera reading is tried only
 *  when the plain ones fail, so Fyro's 7-digit slot-10 id (2214010, which
 *  reads as "form 2" to a naive split) stays what it is: her own slot 10.
 */
function formOf(id, heroKey) {
  const own = (n) => Math.floor(n / KIT.skillIdDivisor) === heroKey;
  if (own(id)) return [1, id];
  // A metamorph's form-2 id is its form-1 id wearing the SSOT's digit in
  // front (battle.skillKit._metamorphComment): Alaz 86301 -> 886301, Arne
  // 103001 -> 8103001. Read as a fixed offset of 800000 it once handed
  // Arne's second form to the Chimera rule below as "form 8".
  const [body, lead] = splitMetamorphId(KIT.metamorphFormDigit, id);
  if (body === 2 && own(lead)) return [2, lead];
  // The Chimera carries the FORM as a leading digit over one shared skill key
  // (form*chimeraFormIdFactor + rest). Tried LAST, so a plain kit that simply
  // reaches slot 10 (Fyro 2214010) keeps its own reading.
  const form = Math.floor(id / KIT.chimeraFormIdFactor);
  const rest = id % KIT.chimeraFormIdFactor;
  if (form >= 1 && own(rest)) return [form, rest];
  return null;
}

const avatarOfBase = new Map(heroes.filter((h) => h.avatar).map((h) => [h.id, h.avatar]));
/** The atlas a hero's kit is DRAWN from. An NPC twin — a boss or add the game
 *  fields under an id of its own but draws with another champion's art (the
 *  Proving Grounds' Akumori 23420 wears 26640's model, its Minotaur 23430
 *  wears 22220's) — owns no atlas: her model bundle carries none, and the
 *  only sprites for that fight are the avatar's (verified against
 *  the bundle cache: 2037_ArtifactAwakening_Boss_id23420 holds no skill
 *  sprite, 2037_ArtifactAwakening_Boss_26640 holds 26640_s1..s7). So her kit
 *  is keyed by the first id her avatar names, at each skill's place in HER
 *  kit — the game reads the atlas by slot, never by key. Ten twins drew bare
 *  labels for this. Only faction-Unknown rows: the
 *  9xx campaign-boss champions name a boss avatar too (910 -> 21010) and
 *  Ronda (7360 -> 6205) likewise, and those ship an atlas of their own. */
function atlasOf(h, heroBase) {
  if (h.faction && h.faction !== "Unknown") return heroBase;
  // Through the BASE row: a variant (23421..) names no avatar of its own,
  // and the highest variant is the one whose reading wins below.
  const first = /^\d+/.exec(avatarOfBase.get(heroBase) ?? h.avatar ?? "");
  return first ? Number(first[0]) : heroBase;
}
function familyFormOf(id, h) {
  const ownerBase = Math.floor(id / KIT.skillIdDivisor) * KIT.heroIdDivisor;
  const av = avatarOfBase.get(Math.floor(h.id / KIT.heroIdDivisor) * KIT.heroIdDivisor);
  return av && avatarOfBase.get(ownerBase) === av ? [1, id] : null;
}

// Ascending, so a higher variant overwrites a lower one's reading.
for (const h of [...heroes].sort((a, b) => a.id - b.id)) {
  if (!Array.isArray(h.kit)) continue;
  const heroKey = Math.floor(h.id / KIT.heroIdDivisor);
  const heroBase = heroKey * KIT.heroIdDivisor;
  const atlas = atlasOf(h, heroBase);
  // Each form is its own slot run, in kit order. Forms are NOT parallel — the
  // Chimera's Lion has 6 skills where its other three bodies have 7 — so the
  // set of forms is whatever this kit actually carries, never a fixed [1, 2].
  const byForm = new Map();
  for (const id of h.kit) {
    // A boss TIER lists skills minted in its family's id space, not its
    // own: Skavag 22190's Spiderling Horde is 221806, in 22180's space. The
    // family shares one atlas, keyed by the avatar every tier names, so a
    // skill whose id-space owner wears this hero's avatar is this hero's
    // own, at its place in this kit.
    const found = formOf(id, heroKey) ?? familyFormOf(id, h);
    if (!found) continue;
    // A hidden helper takes no slot: the game lists only visible skills,
    // and the atlas is authored for that list. A skill the formula corpus
    // does not know reads as visible.
    if (skills.get(id)?.visible === false) continue;
    if (!byForm.has(found[0])) byForm.set(found[0], []);
    byForm.get(found[0]).push(id);
  }
  for (const [form, ids] of byForm) {
    ids.forEach((id, i) => {
      const slot = i + 1;
      const prev = slots.get(id);
      // A family TIER never outranks the skill's own hero: 22210 lists 221801
      // too, but the atlas key stays 22180's, and every tier's file is written
      // from that one sprite anyway.
      const ownBase = Math.floor(id / KIT.skillIdDivisor) * KIT.heroIdDivisor;
      if (prev && prev[0] === ownBase && heroBase !== ownBase) return;
      if (prev && (prev[0] !== atlas || prev[1] !== form || prev[2] !== slot)) {
        conflicts.push(`${id}: ${prev.join("/")} vs ${atlas}/${form}/${slot} (type ${h.id})`);
      }
      slots.set(id, [atlas, form, slot]);
    });
  }
}
if (conflicts.length) {
  const list = conflicts.join("\n  ");
  console.error(
    `skill-slots: ${conflicts.length} skill(s) sit on another slot in a lower variant (the highest wins):\n  ${list}`,
  );
}

// The three id schemes `formOf` tells apart, each pinned to a real kit — the
// smallest thing that fails if one starts eating another's ids. The Chimera
// and the 5-digit metamorphs were BOTH read as something else once:
// Arne's 8103001 is his form 2, not "form 8", and the Chimera's
// leading digit is a form where Fyro's identical-width 2214010 is a slot.
for (const [id, want, why] of [
  [12501, [1250, 1, 1], "plain"],
  [886301, [8630, 2, 1], "metamorph, 4-digit hero (offset and leading 8 agree)"],
  [8103001, [10300, 2, 1], "metamorph, 5-digit hero (only the leading 8 is right)"],
  [1266901, [26690, 1, 1], "chimera form 1"],
  [3266906, [26690, 3, 6], "chimera form 3 — six skills where the others have seven"],
  [4266907, [26690, 4, 7], "chimera form 4"],
  [234201, [26640, 1, 1], "NPC twin — drawn from its avatar's atlas"],
]) {
  const got = slots.get(id);
  if (!got || got.join("/") !== want.join("/")) {
    console.error(
      `skill-slots SELF-CHECK failed for ${id} (${why}): ${got?.join("/")} != ${want.join("/")}`,
    );
    process.exit(1);
  }
}
// The DISCRIMINATOR itself: a 7-digit id whose leading digit is a slot rather
// than a form (Fyro's Fire Golem Shield 2214010, hero key 22140) must read as
// her own slot 10 and never as "form 2 of hero 221". It is not in her kit, so
// the map above cannot show it — ask the rule directly.
{
  const got = formOf(2214010, 22140);
  if (!got || got[0] !== 1 || got[1] !== 2214010) {
    console.error(
      `skill-slots SELF-CHECK failed: 2214010 read as ${JSON.stringify(got)}, expected [1, 2214010]`,
    );
    process.exit(1);
  }
}

const sorted = [...slots.entries()].sort((a, b) => a[0] - b[0]);
const doc = {
  _comment:
    "GENERATED by scripts/gen-skill-slots.mjs (npm run gen:slots) from hero-affinities.json kits and skill-formulas.json visibility — do not edit. skill id -> [hero base id, form, slot], slot = the skill's 1-based position among the VISIBLE skills of its form in its variant's kit: the A-number the hero screen shows, and what makes an ascension's twin the same skill. Which PICTURE a skill wears is skill-icons.json (the game's own records); this map only guesses it ({hero}_s{slot}) for a skill newer than the last sync.",
  slots: Object.fromEntries(sorted.map(([id, v]) => [String(id), v])),
};
const text =
  JSON.stringify(doc, null, 1).replaceAll(
    /\[\n\s+(\d+),\n\s+(\d+),\n\s+(\d+)\n\s+\]/g,
    "[$1, $2, $3]",
  ) + "\n";

if (process.argv.includes("--check")) {
  let existing = null;
  try {
    existing = readFileSync(OUT, "utf8");
  } catch {
    /* absent = stale */
  }
  if (existing !== text) {
    console.error("skill-slots.json is stale — run `npm run gen:slots`.");
    process.exit(1);
  }
  console.log(`skill-slots ok — ${sorted.length} skills mapped.`);
} else {
  writeFileSync(OUT, text);
  console.log(`skill-slots: ${sorted.length} skills -> ${OUT}`);
}

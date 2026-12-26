#!/usr/bin/env node
// Hero-corpus dump + distill — READ-ONLY, rerunnable. Refresh after every game
// update (new champions): affinity/faction/rarity per HeroType id feed the
// damage engine's affinity model (docs/reference/data/damage-formula.md).
//
//   node scripts/dump-heroes.mjs [--port N] [--raw <path>] [--icons [dir]] [--refresh]
//
// Needs the bridge's /static-list endpoint (a plugin that has it + game
// restart). Writes docs/reference/data/hero-affinities.json (embedded by the
// app — rebuild after refreshing). All field names come from the SSOT.
//
// --icons additionally exports champion portraits as <heroid>.webp at the
// game's OWN resolution (default dir: hero-icons/ under the repo root) —
// needs cwebp on PATH (or WEBP_CWEBP), see scripts/webp.mjs. Portraits are keyed by the VARIANT-0
// base id (id − id % heroIdDivisor) — variants share their champion's art, so
// one file serves all of them. Avatar bundles load LAZILY: a run exports what
// the game has shown so far and SKIPS files that already exist, so coverage
// grows across reruns — open the champion Index in game (scroll through it)
// and rerun to pick up the rest.
//
// --refresh re-pulls portraits that are already present instead of skipping
// them, and is how a game update reaches ART the patch redrew: with the whole
// set on disk a plain rerun exports nothing at all. It only ever REPLACES a
// file the client actually served, so champions the client cannot draw keep
// the art they have. Pair it with a scroll through the champion Index.
//
// PLAYER CHAMPIONS ONLY: rows with faction Unknown
// are boss/NPC HeroTypes (clan-boss/dungeon tiers, Cursed City / Doom
// Tower / Siege bosses — 1,233 of 8,357 rows) and are excluded. The 9xx
// campaign-boss twins (Champfort, Ma'Shalled, …) DO carry real factions
// but own no champion art, so they surface as a small permanent "not
// loaded" residue alongside ~50 unreleased placeholder rows. Boss art is
// shipped by scripts/sync-bundle-icons.mjs instead, keyed by the `avatar`
// the portrait pass below records for every base row, bosses included.

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { arg, bridgeFetch, bridgePort, requireEnglishClient } from "./bridge-port.mjs";
import { gameBuildId, resourcesDir } from "./game-install.mjs";
import { packArtDir } from "./lib/local-pack.mjs";
import { cwebp, CWEBP_HINT, pngToWebp } from "./webp.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const surface = JSON.parse(readFileSync(join(root, "shared", "game-surface.json"), "utf8"));

const PORT = bridgePort();
const RAW_OUT = arg("raw", null);
/** Re-pull portraits that already exist, instead of only filling gaps. The
 *  post-update refresh: a patch can redraw a champion, and gap-fill alone
 *  would never notice. */
const REFRESH = process.argv.includes("--refresh");
const BASE = `http://localhost:${PORT}`;
// The corpora hold English names: never write another language into them.
await requireEnglishClient(BASE);
const get = (u) => bridgeFetch(BASE + u).then((r) => r.json());

const SD = surface.staticData;
const HT = SD.heroType;
/**
 * The corpus's stat names -> the engine's own field names, from the SSOT.
 *
 * The base sheet and every extra FORM read the same eight, so the engine's
 * spelling of a stat appears once in this file rather than once per reader —
 * a game update that renames one is a `game-surface.json` edit and nothing
 * else. `battle.statRoles` is the SSOT's role -> field map; only the roles a
 * level-1 sheet carries are taken, in the order the corpus writes them.
 */
const STAT_FIELDS = (() => {
  const roles = surface.battle.statRoles;
  return [
    ["hp", roles.maxHp],
    ["atk", roles.attack],
    ["def", roles.defence],
    ["spd", roles.speed],
    ["res", roles.resistance],
    ["acc", roles.accuracy],
    ["critRate", roles.critChance],
    ["critDmg", roles.critDamage],
  ];
})();
const at = (obj, dotted) =>
  dotted.split(".").reduce((o, k) => (o && typeof o === "object" ? o[k] : undefined), obj);

/**
 * A champion's name, or null where the GAME has none.
 *
 * Boss/NPC types carry the untranslated key text as their baked
 * `DefaultValue` — "Hero <id> name", "Hero <id> short name". The game itself
 * never displays those, but every one of them is fielded by a stage, so they
 * reach the stage picker's champion cards. Every consumer already falls back
 * to `#<id>` on a NULL name and none can act on a string, so the placeholder
 * has to die HERE rather than be pattern-matched at each display site.
 *
 * Measured on the checked-in corpus: 50 names and 112 short names.
 */
const realName = (name) =>
  typeof name === "string" && name.trim() !== "" && !/^Hero \d+ (short )?name$/.test(name)
    ? name
    : null;

async function main() {
  try {
    await get("/status");
  } catch {
    console.error(`bridge unreachable on :${PORT} — start the game first`);
    process.exitCode = 1;
    return;
  }

  // Fields WHITELIST is mandatory: a blind HeroType dump hard-crashes il2cpp
  // (uncatchable access violation in some property getter).
  // AllSkillTypeIds (the exact kit discriminator) joined it later — it
  // rendered safely on record #0 in the original capture; if a later record's
  // getter ever crashes, drop it here and re-dump without it.
  const fields = [
    SD.idField,
    HT.elementField,
    HT.factionField,
    HT.rarityField,
    // Her TYPE (Attack / Defense / Health / Support) — the roster's fourth
    // identity axis; DefaultRole is the one of the three role-shaped fields
    // that answers (SSOT `_roleComment`).
    HT.roleField,
    HT.nameField,
    HT.skillIdsField,
    // The type's own level-1 sheet. With the (level, grade) multiplier table
    // (hero-stat-scale.json) it gives ANY champion's stats at ANY level —
    // which is how a stage's champions get their numbers, since nobody owns
    // a level-350 dragon to read them off.
    HT.baseStatsField,
    // Boss types carry it; player champions do not — and a stage's own slot
    // flags do not say (see the SSOT comment).
    HT.bossDataField,
    // The AURA. Its own list, not part of the kit — see the SSOT comment.
    HT.leaderSkillsField,
    // Every BODY the type can wear. `DefaultBaseStats` above is only the
    // first form's, so a boss that swaps bodies needs the array to find the
    // rest (SSOT `_formsComment`).
    HT.formsField,
  ].join(",");
  const raw = [];
  let total = Infinity;
  const CHUNK = 200;
  for (let from = 0; from < total; from += CHUNK) {
    const page = await get(
      `/static-list?key=${encodeURIComponent("staticData.heroTypesPath")}&fields=${encodeURIComponent(fields)}&from=${from}&count=${CHUNK}`,
    );
    if (page.error) {
      console.error(`/static-list failed: ${page.error} — old plugin? rebuild + restart the game`);
      process.exitCode = 1;
      return;
    }
    total = page.total;
    // The row's POSITION in the game's list rides along: the portrait lookup
    // below reaches a row through /appmodel-inspect by list index, since the
    // dictionary it needs does not decode through /static-list.
    (page.items ?? []).forEach((r, i) => {
      if (r) raw.push({ ...r, __index: from + i });
    });
    console.log(`dumped ${raw.length}/${total}`);
  }
  if (RAW_OUT) writeFileSync(RAW_OUT, JSON.stringify(raw, null, 1));

  // Localized names when the bridge offers them (baked DefaultValues are
  // placeholders for many champions); falls back to the baked key text.
  const names = await get("/hero-names").catch(() => ({}));
  const heroes = raw
    .map((r) => {
      const id = r[SD.idField];
      const loc = names[String(id)];
      // Kit = AllSkillTypeIds (the game's own exact kit list; the id
      // arithmetic in battle.skillKit stays the recording-time fallback).
      const kit = r[HT.skillIdsField];
      const base = r[HT.baseStatsField];
      const bossData = r[HT.bossDataField];
      // The aura, kept in the game's own terms: `amount` is the FRACTION the
      // engine folds (`absolute` false), and area/element/faction are the
      // scope, null meaning it applies to everyone everywhere. Dropping the
      // scope would be worse than dropping the aura — 2098 of 4602 entries
      // carry one, so an unfiltered fold would invent bonuses.
      const LS = HT.leaderSkill;
      const aura = (r[HT.leaderSkillsField] ?? [])
        .filter((s) => s && s[LS.statField] != null)
        .map((s) => ({
          stat: s[LS.statField],
          absolute: s[LS.absoluteField] === true,
          amount: s[LS.amountField] ?? 0,
          area: s[LS.areaField] ?? null,
          element: s[LS.elementField] ?? null,
          faction: s[LS.factionField] ?? null,
        }));
      return {
        id,
        name: realName(loc?.name) ?? realName(at(r, HT.nameKeyPath)) ?? null,
        shortName: realName(loc?.short) ?? null,
        affinity: r[HT.elementField] ?? null,
        faction: r[HT.factionField] ?? null,
        rarity: r[HT.rarityField] ?? null,
        role: r[HT.roleField] ?? null,
        kit: Array.isArray(kit) ? kit : null,
        // A BOSS champion type: stage rows marked boss-only are hers alone.
        boss: bossData != null,
        // Only the stats that mean anything off a bare type: the three that
        // scale with level and rank, and the three that never do. Health is
        // the FIFTEENTH the game stores (see hero-stat-scale.json).
        stats: base
          ? Object.fromEntries(STAT_FIELDS.map(([key, field]) => [key, base[field]]))
          : null,
        // The champion's AURA, one entry per stat she boosts. Omitted rather
        // than written as null on the ~46% of types that have none, since
        // this rides in the app's main bundle.
        ...(aura.length > 0 ? { aura } : {}),
        __index: r.__index,
        __forms: r[HT.formsField],
      };
    })
    .filter((h) => h.id != null)
    .sort((a, b) => a.id - b.id);

  // EXTRA FORMS. A HeroType carries an ARRAY of forms, and `DefaultBaseStats`
  // above is only the first of them — so a boss that swaps BODIES mid-fight
  // had every body wearing the first one's sheet. The Chimera is the case:
  // Ultimate, Ram, Lion and Viper differ in ATK, DEF,
  // C.RATE, RES and ACC, and reading one form drew Lion — double ATK, two
  // thirds DEF, triple crit rate — as if it were the tank.
  //
  // Only the champions who HAVE a second form pay for this: the form array
  // rides along in the page above, so the extra reads are one hop per extra
  // form of the handful of multi-form types, not per champion. A form's
  // BaseStats is a Plarium `Fixed` that only /appmodel-inspect resolves, and
  // it arrives as a raw integer over the SSOT's scale.
  // The same eight the base sheet keeps (`STAT_FIELDS`), so a stat is spelled
  // once in this file and once in the SSOT.
  let multiForm = 0;
  for (const h of heroes) {
    const forms = h.__forms;
    delete h.__forms;
    if (!Array.isArray(forms) || forms.length < 2) continue;
    const extra = [];
    for (let i = 1; i < forms.length; i++) {
      const stats = {};
      for (const [key, field] of STAT_FIELDS) {
        const path = `${surface.staticData.heroTypesPath}.#${h.__index}.${HT.formsField}.#${i}.${HT.formBaseStatsField}.${field}`;
        const r = await get(`/appmodel-inspect?path=${encodeURIComponent(path)}`).catch(() => null);
        const raw = r?.members?.find((m) => m.name === HT.fixedRawValueField)?.value;
        if (raw != null) stats[key] = raw / HT.fixedScale;
      }
      // ALL EIGHT OR NONE. A form's sheet is read one probe per stat, and a
      // single flaky one would otherwise write a form missing a field the
      // app's `HeroFormRow` requires — which does not degrade that champion,
      // it panics the whole corpus load at start-up for everyone. A form we
      // could not read in full is a form we do not record.
      if (Object.keys(stats).length < STAT_FIELDS.length) {
        console.warn(
          `form ${i} of hero ${h.id} read only ${Object.keys(stats).length}/${STAT_FIELDS.length} stats — skipped`,
        );
        continue;
      }
      extra.push({
        // The form's own affinity: the Chimera's four differ, and an affinity
        // read off the hero row alone would name the first form's for all.
        ...(forms[i]?.[HT.formElementField] ? { affinity: forms[i][HT.formElementField] } : {}),
        // The form's own role: a Mythical's second body can be a Support
        // where her first is an Attack.
        ...(forms[i]?.[HT.formRoleField] ? { role: forms[i][HT.formRoleField] } : {}),
        stats,
      });
    }
    if (extra.length > 0) {
      h.forms = extra;
      multiForm++;
    }
  }
  console.log(`forms: ${multiForm} champions carry more than one body`);

  // PORTRAIT NAME per base champion. Usually the hero id, but not always:
  // Bystophus (980) is drawn from HeroAvatars/21110, a campaign-boss id with
  // no arithmetic relation to his own (found live — see the SSOT
  // `_visualComment`). The name lives in HeroType.DefaultForm.VisualInfos-
  // BySkinId, a dictionary /static-list cannot decode, so each champion's
  // entry #0 is read through /appmodel-inspect by LIST INDEX — one hop per
  // champion, ~1,150 of them. Recorded only where it DIFFERS from the id, so
  // an absent field means "her own id", which is what every reader assumes
  // anyway; the export below and the app's live hero-icon fallback key the
  // sprite by it.
  const HV = HT.visual;
  const divisor = surface.battle.skillKit.heroIdDivisor;
  let probed = 0;
  let renamed = 0;
  for (const h of heroes) {
    const index = h.__index;
    delete h.__index;
    // BOSSES AND NPCs TOO. A stage that re-fields a boss under a new id says
    // right here which sprite draws it: the Proving Grounds guardian 23300
    // names 22020, its nameless adds name the shared Boss_Add, the Small
    // Minotaur copy names the pair 25270_25300 — none of which any id
    // arithmetic reaches. Skipping faction-Unknown rows here left every one
    // of them drawing initials.
    if (h.id % divisor !== 0) continue;
    // Through the dictionary's own entry array: `#0` on the dictionary itself
    // is KEY 0, which only a few champions use as their skin id.
    const path = `${surface.staticData.heroTypesPath}.#${index}.${HT.defaultFormField}.${HT.visualInfosField}.${HT.visualInfoFirstEntryPath}`;
    const r = await get(`/appmodel-inspect?path=${encodeURIComponent(path)}`).catch(() => null);
    const avatar = r?.members?.find((m) => m.name === HV.avatarNameField)?.value;
    if (avatar == null) continue;
    probed++;
    if (String(avatar) !== String(h.id)) {
      h.avatar = String(avatar);
      renamed++;
    }
  }
  console.log(
    `portraits: ${probed} champions named their sprite, ${renamed} under an id not their own`,
  );

  // Localized faction display names: the SSOT's l10n key templates, tried
  // in order per faction enum name, resolved by the game's own Localizer
  // (whatever locale the account runs). Misses fall back to nothing — the
  // app then shows a camelCase split of the enum name.
  const factions = {};
  const factionNames = Object.values(surface.artifacts.factions).filter((n) => n !== "Unknown");
  for (const name of factionNames) {
    for (const template of surface.artifacts.factionNameKeys) {
      const key = template.replaceAll("{faction}", name);
      const res = await get(`/localize-debug?key=${encodeURIComponent(key)}`).catch(() => null);
      const text =
        res?.results &&
        Object.values(res.results).find(
          (v) => v && v !== key && !v.startsWith(surface.staticData.localization.keyScheme),
        );
      if (text) {
        factions[name] = text;
        break;
      }
    }
  }
  console.log(`faction names: ${Object.keys(factions).length}/${factionNames.length} localized`);

  const out = {
    _comment:
      "DISTILLED hero corpus: HeroType id -> affinity (DefaultElement) / faction / rarity / role (DefaultRole: Attack, Defense, Health, Support) / name / kit (AllSkillTypeIds — the game's own exact kit skill ids) / boss (the type carries BossData — the only reliable boss signal a stage has) / stats (DefaultBaseStats: the level-1 sheet the (level, grade) multipliers scale, health in fifteenths) / avatar (the HeroAvatars sprite the champion is DRAWN from, present only when it is not her own id — Bystophus 980 is HeroAvatars/21110; from HeroType.DefaultForm.VisualInfosBySkinId[0].AvatarName), plus `factions` (enum name -> LOCALIZED display name via SSOT artifacts.factionNameKeys, in the game account's language). Regenerated by scripts/dump-heroes.mjs; embedded by the app (rebuild after refreshing). Re-run after game updates for new champions.",
    source: "bridge /static-list",
    gameBuild: gameBuildId(),
    total,
    factions,
    heroes,
  };
  writeFileSync(
    join(root, "docs", "reference", "data", "hero-affinities.json"),
    JSON.stringify(out, null, 1),
  );
  console.log(`distilled ${heroes.length} heroes -> docs/reference/data/hero-affinities.json`);

  if (process.argv.includes("--icons")) await exportIcons(heroes);
}

/** Where Plarium Play caches the bundles the game has DOWNLOADED. Each is a
 *  directory `<Bundle>_<version>/<hash>/__data` — the `__data` file is the
 *  bundle itself. Overridable for a non-default install (`--resources <dir>`). */
const DEFAULT_RESOURCES = resourcesDir();

/**
 * Mounts every cached `HeroAvatars*` bundle through the bridge, so the export
 * sees the install's WHOLE avatar set rather than the handful the client has
 * drawn. Silent no-op when the cache isn't where we expect (a different
 * launcher, a moved install) — the export then behaves exactly as before.
 */
async function mountCachedAvatarBundles() {
  const res = arg("resources", null) ?? DEFAULT_RESOURCES;
  if (!existsSync(res)) {
    console.log(`  (no bundle cache at ${res} — using only what the client has loaded)`);
    return;
  }
  const stem = surface.icons.heroBundlePrefix.toLowerCase();
  const dirs = readdirSync(res, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name.toLowerCase().startsWith(stem))
    .map((d) => d.name);
  // ONE BUNDLE PER RUN, and only on request. Mounting all 34 at once KILLED the
  // client: each is ~0.5 MB copied into Il2Cpp memory and held for
  // the process's life, on the main thread, while the game is running. The
  // export is incremental anyway, so a slow drip is the right shape — rerun
  // until `remaining` reaches 0.
  const budget = Number(arg("mount", "0")) || 0;
  if (budget <= 0) {
    console.log(
      `  ${dirs.length} cached avatar bundles available — pass --mount N to mount N of them` +
        ` (N small: mounting many at once has crashed the client).`,
    );
    return;
  }
  let mounted = 0;
  let attempted = 0;
  let firstError = null;
  // Flattened to ONE loop over the __data files, so the budget is tested before
  // every single mount. A per-bundle inner loop cannot do that: a directory
  // holding two hash subdirs (a patch that left the old revision behind) would
  // mount both before the outer guard came round again — and mounting more than
  // asked for is exactly the crash this budget exists to prevent.
  for (const dir of dirs) {
    // <bundle>/<hash>/__data — normally one hash directory, not guaranteed.
    const bundleDir = join(res, dir);
    for (const sub of readdirSync(bundleDir, { withFileTypes: true })) {
      if (mounted >= budget) break;
      if (!sub.isDirectory()) continue;
      const data = join(bundleDir, sub.name, "__data");
      if (!existsSync(data)) continue;
      attempted++;
      let r;
      try {
        r = await get(`/load-bundle?path=${encodeURIComponent(data)}`);
      } catch {
        console.log(`  bridge went away mounting ${dir} — stopping (rerun to continue)`);
        return;
      }
      if (r.ok && !r.cached) mounted++;
      // The mount is EXPECTED to fail under the current interop (BACKLOG D0b),
      // so the reason has to reach the operator — a bare "0 mounted" cannot
      // tell a wrong path from the known marshalling failure.
      else if (r.error && firstError == null) firstError = r.error;
    }
    if (mounted >= budget) break;
  }
  console.log(`  mounted ${mounted} new bundle(s) of ${attempted} tried (${dirs.length} cached)`);
  if (mounted === 0 && firstError != null) console.log(`  bridge said: ${firstError}`);
}

/** Portraits ship at the game's OWN resolution — no `max=` is sent, so the
 * bridge serves the sprite unresampled (140x182).
 *
 * This used to be capped at 64px, reasoning that avatars drew at 16-34px so
 * the rest was waste. Both halves aged badly: the champion GRID later drew
 * portraits at 72px (`CONTROLS.champGrid.avatar`) from a 49px-wide source,
 * and the format was what actually cost the disk, not the pixels. Measured
 * over the whole set — 49x64 PNG 7.7 MB, native 140x182 WebP
 * 2.1 MB. Full quality is 3.6x SMALLER, so the trade the cap was making no
 * longer exists. See scripts/webp.mjs. */

/** Exports champion portraits as <baseHeroId>.png — the exact in-game sprite,
 * served by the bridge from the game's own loaded bundles (read-only).
 *
 * These SHIP (the local pack's art/champs/), for the reason gear sets, relics and
 * blessings already do: avatar bundles load LAZILY, so the runtime `/icon`
 * route serves nothing for a champion the client has not drawn. That is why
 * Ronda and the 9xx campaign-boss twins showed initials on a fresh client —
 * not a broken mapping, simply art that had never been fetched. A committed
 * file renders on every machine with no game running.
 *
 * Pass a directory to dump somewhere else instead (a scratch capture). */
async function exportIcons(heroes) {
  // Before a long pull, not 800 fetches into it.
  if (!cwebp()) {
    console.error(`icons: ${CWEBP_HINT}`);
    process.exitCode = 1;
    return;
  }
  // A following `--flag` is NOT the directory value (arg() is positional).
  const dirArg = arg("icons", null);
  const dir = dirArg && !dirArg.startsWith("--") ? dirArg : join(packArtDir(), "champs");
  mkdirSync(dir, { recursive: true });

  // Variants share the variant-0 champion art (SSOT icons comment). Rows
  // with faction Unknown are boss/NPC units — not wanted here (see header).
  const divisor = surface.battle.skillKit.heroIdDivisor;
  const champions = heroes.filter((h) => h.faction && h.faction !== "Unknown");
  const baseIds = [...new Set(champions.map((h) => h.id - (h.id % divisor)))].sort((a, b) => a - b);
  // The sprite a champion is drawn from, where it is not her own id (the
  // corpus `avatar`, see the portrait pass in main). Bystophus's file is still
  // 980.webp — the app keys by hero id — only the asset it is cut from differs.
  const avatarOf = new Map(champions.filter((h) => h.avatar).map((h) => [h.id, h.avatar]));

  // MOUNT the avatar bundles the install has already downloaded, so coverage
  // does not depend on what the client happens to have drawn. The game caches
  // every avatar bundle under `resources/HeroAvatars_*_<ver>/<hash>/__data`
  // but mounts one only when a screen needs it — which is why champions the
  // account does not own, or has never scrolled past, could never be fetched
  // (Ronda, the 9xx campaign-boss twins). Read-only: /load-bundle mounts a
  // copy for our own reading and never touches the client's own bundles.
  await mountCachedAvatarBundles();

  // Every loaded avatar bundle, newest first. Avatars live at the stable path
  // `HeroAvatars/<id>` inside bundles named per revision (HeroAvatars_1,
  // FuseAvatarsLocal, …), so the bundle is found by STEM and the asset by path.
  const avatarBundles = ((await get("/bundles")).bundles ?? []).filter((b) =>
    b.toLowerCase().startsWith(surface.icons.heroBundlePrefix.toLowerCase()),
  );

  let exported = 0;
  let existing = 0;
  let unavailable = 0;
  /** Ids this run wrote a scratch PNG for, so the sweep at the end only ever
   *  touches files this run created — never a caller's own captures in a
   *  `--icons <dir>` scratch directory. */
  const wroteScratchFor = [];
  for (const id of baseIds) {
    const file = join(dir, `${id}.webp`);
    // Only the WebP counts as coverage: the app globs `*.webp` only, so a PNG
    // of the same id renders nothing and is never a reason to skip the pull.
    // --refresh re-pulls what is already there: a game update can REDRAW a
    // champion, and the default gap-fill would then keep the stale portrait
    // forever (every id present = "0 exported", refreshing nothing). A
    // re-pulled id that the client cannot serve keeps the file it has —
    // see the write below, which only replaces art it actually got.
    if (existsSync(file) && !REFRESH) {
      existing++;
      continue;
    }
    // The bundle route FIRST: it is the one that reliably names the asset, and
    // no `max=` is sent, so the sprite arrives at the game's own 140x182 (see
    // the note on the ceiling that used to be here). The PNG the bridge
    // returns is transcoded to WebP below — the same trade
    // sync-bundle-icons.mjs makes, and the settings SFC's library was built at.
    let icon = { error: "no avatar bundle loaded" };
    for (const bundle of avatarBundles) {
      icon = await get(
        `/icon-from-bundle?bundle=${encodeURIComponent(bundle)}&name=${encodeURIComponent(`${surface.icons.heroBundlePrefix}/${avatarOf.get(id) ?? id}`)}`,
      );
      if (!icon.error && icon.png) break;
    }
    // Full-size doors, for art the bundle route cannot reach: a champion whose
    // bundle names its asset differently, and the atlas sub-sprite below.
    if (icon.error || !icon.png) icon = await get(`/icon?kind=hero&id=${id}`);
    if (icon.error || !icon.png) {
      // Special-acquisition champions ship their portrait only as an atlas
      // sub-sprite `{id}_avatar` (SSOT icons._avatarSpriteSuffixComment) —
      // findable by name once the game has RENDERED that champion, so this
      // fallback too grows with reruns (open the champion in the index).
      icon = await get(
        `/icon-by-name?name=${id}${encodeURIComponent(surface.icons.avatarSpriteSuffix)}`,
      );
    }
    if (icon.error || !icon.png) {
      // Third convention: a per-champion SPRITE ATLAS held as a Texture2D
      // (SSOT icons._avatarThirdConventionComment). Only resolvable while the
      // game is DRAWING that champion, so this too grows with reruns.
      icon = await get(
        `/icon-by-name?name=${id}${encodeURIComponent(surface.icons.avatarAtlasInfix)}`,
      );
    }
    if (icon.error || !icon.png) {
      unavailable++;
      continue;
    }
    // The bridge speaks PNG, the app ships WebP: transcode through a scratch
    // file and drop it.
    const scratch = join(dir, `${id}.png`);
    writeFileSync(scratch, Buffer.from(icon.png, "base64"));
    wroteScratchFor.push(id);
    pngToWebp(scratch, file, { deleteSource: true });
    exported++;
  }
  // A stray scratch PNG means a transcode died midway — it is not coverage
  // (the app globs `*.webp` only) and the next run would count it as one, so
  // it goes. Scoped to ids THIS run wrote a scratch for, so a `--icons <dir>`
  // capture sitting beside the caller's own PNGs is left alone.
  let cleaned = 0;
  for (const id of wroteScratchFor) {
    const scratch = join(dir, `${id}.png`);
    if (existsSync(scratch)) {
      unlinkSync(scratch);
      cleaned++;
    }
  }
  if (cleaned > 0)
    console.log(`  cleaned ${cleaned} stray scratch file(s) — transcode failed for those.`);

  console.log(
    REFRESH
      ? `icons: ${exported} re-pulled, ${unavailable} not loaded (kept the art they had) -> ${dir}`
      : `icons: ${exported} exported, ${existing} already present, ${unavailable} not loaded -> ${dir}`,
  );
  if (unavailable > 0) {
    console.log(
      "  avatar bundles load lazily — open the champion Index in game, scroll through it, then rerun to grow coverage.",
    );
  }
}

await main();

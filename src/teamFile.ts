// Saving a team to a file and reading one back — the dialogs and the Rust
// envelope (`teamfile.rs`). What travels is `portableTeam` (src/teamFight.ts).

import { api, TEAM_FILE_EXT, type AppConfig } from "./api";
import type { TranslateFn } from "./i18n";
import type { HeroOf } from "./teamFight";
import {
  importedTeam,
  picksSpelledOut,
  portableMemberIds,
  portableOptimizer,
  portableTeam,
  settingsFromSavedGear,
} from "./teamFight";
import { champKey } from "./kits";
import { teamAimedAtBirth } from "./optimizer/enemy";
import { setsOfPieces } from "./optimizer/gearDetail";
import {
  champIndex,
  defaultSettingsFor,
  defaultTeamPlan,
  gearAsBuild,
  pieceIndex,
  portableChamp,
  savedPieceIndex,
  solverSettings,
  teamsWithNew,
  toSolverPiece,
} from "./optimizer/model";
import type {
  AccountData,
  OptimizerSettings,
  Team,
  TeamMemberPlan,
  Teams,
  UiChampion,
  UiPiece,
} from "./optimizer/model";
import { sharedScenarioOf } from "./optimizer/teamScenario";

function fileNameOf(name: string): string {
  const safe = name.replace(/[\\/:*?"<>|]/g, "").trim();
  return `${safe || "team"}.${TEAM_FILE_EXT}`;
}

/** What a member reached in the gear SAVED on the team — not what she wears
 *  today — as the full sheet (`totals`) and the gear's own share (`gear`), by
 *  solver axis; null where it cannot be worked out (no stat capture yet,
 *  nothing saved). Re-totalled by the search's own functions, so a min built
 *  from it is one the same search can meet. `gone` are the saved pieces the
 *  vault no longer holds, as the team last saw them — they count as if still
 *  here. */
async function savedGearBuild(
  data: AccountData,
  heroId: number,
  pieceIds: number[],
  gone: UiPiece[],
  settings: OptimizerSettings,
  config: AppConfig | null | undefined,
): Promise<{ totals: number[]; gear: number[] } | null> {
  if (pieceIds.length === 0) return null;
  try {
    // Through `solverSettings`, like every other read of the solver: it takes
    // the WIRE shape, and the raw document is refused — which this catch then
    // read as "no stat capture" and the file went out with no mins at all.
    const wire = solverSettings(settings, config?.optimizer, data);
    const { builds } = await api.optimizerRetotalBuilds(
      data.accountId,
      heroId,
      wire,
      [gearAsBuild(pieceIds)],
      gone.map(toSolverPiece),
    );
    return builds[0] ?? null;
  } catch {
    return null;
  }
}

/**
 * A team in its travelling form, WITH its optimizer setup — the one door both
 * the Teams page and the agent tool export through.
 *
 * A member the team set up travels with that setup. One it never did travels
 * with a setup made from the gear saved on the team (`settingsFromSavedGear`),
 * so the other side can build a team like this one either way.
 */
export async function portableTeamWithSetup(
  team: Team,
  data: AccountData,
  heroOf: HeroOf,
  config: AppConfig | null | undefined,
) {
  const champById = champIndex(data.champions);
  const vault = pieceIndex(data.pieces);
  // THE GEAR AS THE TEAM SAVED IT: a sold piece
  // travels as its snapshot last saw it (`savedPieceIndex`), as if it were
  // still here — the same build the Teams page shows.
  const pieceById = Object.values(team.entries).reduce((idx, e) => savedPieceIndex(e, idx), vault);
  const heroIds = portableMemberIds(team, champById);
  // A team that fights somewhere travels AIMED at it. One set up in Team mode
  // already is; one that never was (or whose enemy was never filled) is aimed
  // here through the door every new team takes, so a made setup scores
  // against the place's enemy rather than against nobody.
  const place = team.battle.place;
  const plan =
    team.plan?.enemy != null || place == null
      ? team.plan
      : (await teamAimedAtBirth(team, place, null, config, heroOf).catch(() => team)).plan;
  const enemy = sharedScenarioOf(plan ?? defaultTeamPlan(), place).enemy;
  const base = defaultSettingsFor(config);
  if (enemy) base.damage = { ...base.damage, enemy: structuredClone(enemy) };
  // The TEAM's copy, or the named config it points at — never her own
  // document, which is a different thing and stays home.
  const setupOf = (m: TeamMemberPlan) =>
    data.presets.find((p) => p.id === m.presetId)?.settings ?? m.settings;
  const savedOf = (heroId: number) =>
    Object.values(team.entries[String(heroId)]?.gear ?? {}).filter((id) => pieceById.has(id));
  // A setup that ASKS FOR NOTHING is no setup to travel with. The team holds
  // a copy of a member's settings from the moment she is opened in it, so an
  // untouched one used to go out as it stood — no min, no set — while the
  // members nobody had opened went out with what their gear reached (two of
  // five arrived empty). Hers is kept as the base,
  // so whatever else she was given in it still travels.
  const asksNothing = (s: OptimizerSettings) =>
    s.stats.every((r) => r.min == null && r.max == null && r.priority <= 0) &&
    s.ehpPriority <= 0 &&
    s.damage.priority <= 0 &&
    s.requiredSets.length === 0;
  // Her card and her made setup both stand on this: one build, told once.
  const savedBuilds = new Map(
    await Promise.all(
      heroIds
        .filter((heroId) => champById.has(heroId))
        .map(async (heroId) => {
          const saved = savedOf(heroId);
          const gone = saved.flatMap((id) => (vault.has(id) ? [] : [pieceById.get(id)!]));
          return [heroId, await savedGearBuild(data, heroId, saved, gone, base, config)] as const;
        }),
    ),
  );
  const made = new Map<number, OptimizerSettings>();
  for (const heroId of heroIds) {
    const member = plan?.members.find((m) => m.heroId === heroId);
    const own = member ? setupOf(member) : null;
    // A member not on this account has no gear here to make a setup from.
    if ((own && !asksNothing(own)) || !champById.has(heroId)) continue;
    const saved = savedOf(heroId);
    made.set(
      heroId,
      settingsFromSavedGear(
        own ?? base,
        champById.get(heroId)!,
        savedBuilds.get(heroId)?.totals ?? null,
        saved.map((id) => pieceById.get(id)!.set),
      ),
    );
  }
  // SCORED AS SHE IS HERE: "her own" masteries,
  // blessing and relic mean nothing on another account, so where the setup
  // leaves them at hers they travel spelled out. The other side then sees, on
  // the Scenario tab's own rows and for as long as it stands, that the team
  // was built with picks its champion does not have — and can reset each.
  const asScored = (heroId: number, s: OptimizerSettings): OptimizerSettings => {
    const c = champById.get(heroId);
    return c ? picksSpelledOut(s, c) : s;
  };
  // SHE TRAVELS AS THE SAVED GEAR MAKES HER: her
  // stats and the sets she is geared in (four Stoneskin
  // or nine Protection is part of what a member is) are those of the gear
  // saved on the team — what her mins were made from — so the other side
  // sees one build to reach. With nothing saved, both are what she wears.
  const champOf = (c: UiChampion) => {
    const saved = savedOf(c.id);
    // Imported and not rebuilt yet: the build it came with travels on.
    const aim = team.entries[String(c.id)]?.target;
    if (aim && !saved.length) return aim;
    const sets = setsOfPieces(saved.length ? saved : Object.values(c.equipped), pieceById);
    return portableChamp(c, sets, savedBuilds.get(c.id) ?? null);
  };
  return portableTeam(
    team,
    champById,
    heroOf,
    portableOptimizer(
      plan,
      heroIds,
      (m) => {
        const s = made.get(m.heroId) ?? setupOf(m);
        return s && asScored(m.heroId, s);
      },
      (heroId) => asScored(heroId, made.get(heroId) ?? base),
    ),
    champOf,
  );
}

/** Writes the team; null when the save dialog was cancelled. */
export async function exportTeam(
  t: TranslateFn,
  team: Team,
  data: AccountData,
  heroOf: HeroOf,
  config: AppConfig | null | undefined,
): Promise<string | null> {
  const path = await api.pickSavePath({
    defaultPath: fileNameOf(team.name),
    filters: [{ name: t("teams.fileKind"), extensions: [TEAM_FILE_EXT] }],
  });
  if (!path) return null;
  await api.teamExport(path, team.name, await portableTeamWithSetup(team, data, heroOf, config));
  return path;
}

export async function pickTeamFile(t: TranslateFn): Promise<string | null> {
  const picked = await api.pickPath({
    filters: [{ name: t("teams.fileKind"), extensions: [TEAM_FILE_EXT, "json"] }],
  });
  return typeof picked === "string" ? picked : null;
}

/** Reads a team file and lands it in `teams` under a fresh id; returns the
 *  new teams document and the id. The caller saves. */
export async function importTeamFile(
  path: string,
  accountId: string,
  teams: Teams,
  champions: UiChampion[],
  champById: Map<number, UiChampion>,
  settingsBase?: OptimizerSettings,
) {
  return landTeamFile(
    await api.teamImport(path, accountId),
    teams,
    champions,
    champById,
    settingsBase,
  );
}

/** A team file already read, landed in `teams` — the one door every import
 *  takes (the Teams page, a drop, the agent tool). */
export async function landTeamFile(
  file: { name: string; team: unknown },
  teams: Teams,
  champions: UiChampion[],
  champById: Map<number, UiChampion>,
  settingsBase?: OptimizerSettings,
): Promise<{ teams: Teams; id: string; team: Team }> {
  // The kit of every copy a member could resolve to, by VARIANT: an ascension
  // can swap a skill, and the per-base kit cache does not keep them apart.
  const raw = file.team as { members?: { type_id?: unknown }[] } | null;
  const bases = new Set(
    (Array.isArray(raw?.members) ? raw.members : []).flatMap((m) =>
      typeof m?.type_id === "number" ? [champKey(m.type_id)] : [],
    ),
  );
  const variants = [
    ...new Set(champions.filter((c) => bases.has(champKey(c.typeId))).map((c) => c.typeId)),
  ];
  const kits = new Map(
    await Promise.all(
      variants.map(async (typeId) => {
        const kit = await api.heroKit(typeId, true).catch(() => []);
        return [typeId, kit.map((s) => s.typeId)] as const;
      }),
    ),
  );
  const team = importedTeam(
    file.team,
    file.name,
    teams,
    champions,
    champById,
    settingsBase,
    (t) => kits.get(t) ?? [],
  );
  const id = crypto.randomUUID();
  return { teams: teamsWithNew(teams, id, team), id, team };
}

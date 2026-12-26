// PLAYING A KEY LEG (src/keyLegs.ts): each battle is one Play of one team at
// one place (`startBattleRun`, ×1, on the picker this opened), so auto, the
// battle plan, Pause and Stop behave as on the Battle page. Before every
// battle the leg reads the game again (`api.keyLegState`) and plans from
// what it says, so a key spent, a chest won or a floor climbed is seen at
// once. Endings follow docs/battle-runs.md: a leg with nothing to play ends
// `done` with its reason (design R-1), Stop ends it `you`.

import { clearBackgroundRun, watchRun } from "./battleGate";
import { silentFor } from "./battleRunner";
import { pickerUp } from "./inBattle";
import { sleep } from "./uiSession";
import {
  api,
  BACKEND_MSG,
  uiMsg,
  uiMsgFromError,
  uiMsgOfError,
  type FightPlace,
  type ForestSlot,
  type HeroEffects,
  type SavedTeam,
  type UiMsg,
} from "./api";
import { isAppTeam, type LegWay } from "./arenaPlan";
import type { ArenaBattle, ArenaFight, GemKind, UnitBuild } from "./arenaLog";
import { placeOfPick } from "./fightPlace";
import { runLiveArena } from "./liveArenaRun";
import {
  clanBossArea,
  clanBossDifficulties,
  clanBossDifficultyLabel,
  difficultyLabel,
} from "./gameSurface";
import type { I18nKey, TranslateFn } from "./i18n";
import {
  picksForTry,
  rowTeam,
  gameSquad,
  appTeamsAt,
  CB_FIGHT,
  cryptFight,
  TOWER_FIGHT,
  cryptKey,
  clanBossDayOf,
  clanBossSpentOn,
  DT_HARD,
  DT_NORMAL,
  factionDayOf,
  farmFloor,
  keyLegTeams,
  ladderIds,
  towerBossFloors,
  towerFloors,
  ladderStages,
  LEG_BOSS,
  nextTowerFloor,
  planClanBossKeys,
  planFactionWars,
  type BossFloor,
  CC_BOSS_REGION,
  cityAwaken,
  cityDistricts,
  nextCityStage,
  type CityPick,
  type ClanBossStep,
  type CursedCityStep,
  type DoomTowerStep,
  type GrimForestStep,
  type FactionWarsStep,
  type CryptSkip,
  type IronTwinsStep,
  planIronTwins,
  twinsDayOf,
  twinsSuperRaid,
  twinsFight,
  twinsLadder,
  twinsStages,
  twinsKeysOf,
  type LegHow,
  type KeyHow,
  type KeyStep,
  farmOf,
  silverOf,
  cbWayOf,
  TWINS_REFILL_GEMS,
  legHowDrives,
  dtBossWay,
  cityStage,
  forestGearTeam,
  teamById,
} from "./keyLegs";
import { heroAura, loadHeroAuras } from "./champIdentity";
import {
  auraClausesOf,
  clanBossTiers,
  decodeStageChampions,
  loadStageChampions,
  REGION_BY_KEY,
  regionKeyLabel,
  type AccountData,
  type Team,
  type UiChampion,
} from "./optimizer/model";
import {
  fieldSize,
  givingUpAtDamage,
  heroTriples,
  withoutRetries,
  type FieldedTeam,
  type FightHow,
  type PrePlay,
  playsBest,
  wayDrives,
} from "./plans";
import {
  bestCard,
  cardStats,
  deckTeam,
  defaultTraitOrder,
  drawBelowMust,
  forestKindLabel,
  forestKindName,
  forestSlotName,
  forestStateName,
  isForestOpened,
  goblinStanding,
  isForestFight,
  isForestGoblin,
  leadWithAura,
  defaultAuraOrder,
  lockedBosses,
  nextExploreStep,
  nextForestSlot,
  forestZoneOf,
  nextSpawnStep,
  pickFromDraw,
  stageGoalOf,
  syncDeckTeamsFrom,
  traitStatName,
  wantedSpawns,
  type AuraOrder,
  type ForestPick,
  type GoblinStanding,
} from "./grimForest";
import { saveTeamsFromOutside } from "./optimizer/useAccount";
import { wonOf, type BattleRun } from "./state";
import { fieldGameSquad, fieldTeam, type HeroOf } from "./teamFight";
import { devLap } from "./devLog";
import { markName } from "./nameMark";

/** What a key leg needs from the routine that plays it. */
export type KeyLegCtx = {
  t: TranslateFn;
  data: AccountData;
  heroOf: HeroOf;
  champById: Map<number, UiChampion>;
  /** The step's saved gear on these champions (`team`, else the app team
   *  with exactly them) when the step says so. A failed equip throws: the
   *  routine passes the step. Every battle through `play` is already
   *  equipped but Live Arena's, whose battle begins in its draft; a
   *  background run and Live Arena call it themselves. A caller that
   *  catches what `play` throws must let the failed equip through. */
  wear: (heroIds: readonly number[], team?: Team) => Promise<void>;
  /** The game's saved teams, as read when the routine started. */
  saved: SavedTeam[];
  note: (s: string) => void;
  /** What the leg is doing NOW, on its live card only — never a log line. */
  status: (s: string) => void;
  /** One battle ended: won, lost, or neither (given up, unread). `log`
   *  false counts it without a line (a background run's battles);
   *  `battleMs` is how long it took, where it was timed; `turns` how many
   *  turns it ran, where it was watched. */
  counted: (
    won: boolean | null,
    log?: boolean,
    battleMs?: number | null,
    turns?: number | null,
  ) => void;
  /** What the leg plays now, for the live card. */
  now: (what: string, heroIds: number[], stageId?: number | null) => void;
  /** One battle on the picker that is open (`startBattleRun`, ×1). */
  /** `gearFrom`: the team whose saved gear this battle's champions wear,
   *  where the leg knows it — the battle plan's team,
   *  else the row's own; absent, the app team with exactly
   *  these champions. `presets`: the game's saved team it is, put on the
   *  picker before the start (`RunOptions.presets`). */
  play: (team: LegTeam, gearFrom?: Team, presets?: readonly number[]) => Promise<BattleRun>;
  /** Stop or Finish was pressed. */
  stopped: () => boolean;
  /** Stop itself (not Finish): out of the battle now. */
  stopNow: () => boolean;
  /** Pause is pressed: the player has the game (Live Arena hands over its
   *  search, draft and battle). */
  paused: () => boolean;
  /** A Live Arena search under way (`find`): Stop and Finish meanwhile ask
   *  the game to call it off and wait for its answer. `calledOff` tells, from
   *  what `find` answered, that it was — then they take; an opponent found
   *  first drops a Stop and keeps a Finish. */
  search: <T>(find: () => Promise<T>, calledOff: (r: T) => boolean) => Promise<T>;
  /** Waits while the routine is paused, and while the player is in a match
   *  (a battle on screen, a Live Arena search or draft). A hold moments
   *  after one that read the screen clear does not read it again; `again`
   *  reads anyway (the game has just refused over a match). */
  hold: (again?: boolean) => Promise<void>;
  /** THE GAME'S SCREEN, shared by the routine's two lanes:
   *  a leg that plays beside a background run takes it for one
   *  stage at a time (`screen`); for a leg in the routine's own order it is
   *  already held, and `screen` just runs. */
  screen: <T>(fn: () => Promise<T>) => Promise<T>;
  /** Before a background run with these champions starts, after they wore
   *  the step's saved gear: the pieces they wear that a later leg's team
   *  has saved go onto that team, as the game changes no gear on a
   *  champion a background run holds (the routine's `freeFor`). */
  freeFor: (runIds: readonly number[]) => Promise<void>;
  /** `e` is `play`'s refusal of a stage whose saved gear the background
   *  battles hold (a champion of theirs, or a piece one wears): a city or
   *  forest stage is passed, its line written, and the leg plays its next. */
  gearHeld: (e: unknown) => boolean;
  /** Waits until no background battles go on. False when Stop or Finish
   *  came first. */
  backgroundOver: () => Promise<boolean>;
  /** A background run has started: the screen is free for the legs that
   *  play beside it (Cursed City, Grim Forest, the arenas) while the run is
   *  watched. Its champions' gear stays until it ends (the routine's
   *  `wear`). */
  yieldScreen: () => void;
  /** The run is over (or Stop): waits for the screen back — the stage beside
   *  it under way finishes first. */
  takeScreen: () => Promise<void>;
  /** Between two battles: plays the arena legs whose free list came due
   *  while they waited, then hands back. */
  between: () => Promise<void>;
  /** The routine's gems a day, less what every leg spent today. */
  gemsLeft: () => number;
  /** Records gems the leg spent today under `kind`, which the spending
   *  code names (a Live Arena refill, the Iron Twins key refill). */
  spendGems: (kind: GemKind, gems: number) => Promise<void>;
  /** The stages lost today at `place` on `difficulty` (`lostToday`). */
  lostToday: (place: KeyStep["k"], difficulty: string) => Promise<ReadonlySet<number>>;
  /** Records a stage lost through its retries, for the rest of the day. */
  loseStage: (place: KeyStep["k"], difficulty: string, stageId: number) => Promise<void>;
  /** A battle the leg played goes into the arena log (Live Arena). */
  recordBattle: (b: ArenaBattle) => Promise<void>;
  /** The first fight the recorder holds that began at or after `fromMs`,
   *  summed for the arena log; none when it cannot be read. */
  fightsSince: (fromMs: number) => Promise<ArenaFight[]>;
  /** One of our champions as the account has her (`pickedBuild`); null
   *  for a hero id the account does not hold. */
  pickedBuild: (heroId: number) => UnitBuild | null;
  /** A Tag Team Arena step of this run has battles still to come, and the
   *  leg may step aside for it ("waiting"); false beside a background run. */
  tagTeamComing: () => boolean;
};

/** `waiting`: the leg stepped aside and plays again in the run's turn. */
export type KeyLegEnding = "done" | "you" | "cantStart" | "failed" | "waiting";

/** The open-place answers that mean the champion picker is coming. */
const READY = new Set<string>([
  BACKEND_MSG.OPEN_TIER_READY,
  BACKEND_MSG.OPEN_TOWER_READY,
  BACKEND_MSG.OPEN_DUNGEON_READY,
]);
const PICKER_WAIT_MS = 30_000;
/** How often an open refused over a match is asked again after a hold:
 *  a hold that keeps reading no match while the open keeps seeing one ends
 *  the leg's try rather than ask forever. */
const OPEN_REFUSALS = 3;
/** How long a Clan Boss leg waits for the game to show the battle it just
 *  played before it gives up rather than plan from the read before it. */
const CB_RECORD_WAIT_MS = 30_000;
const CB_RECORD_POLL_MS = 1_000;

/** Opens `place` and waits for its champion picker; null once it is up.
 *  `notOpen` = the place did not come up on this fight (a closed crypt, a
 *  tower map on another difficulty, a picker that never showed) — the
 *  game's words are the note. */
async function openPicker(ctx: KeyLegCtx, place: FightPlace): Promise<"notOpen" | "you" | null> {
  const { t } = ctx;
  // Right before the screen changes, never only at the top of a round: the
  // player may have gone into a match meanwhile (`ctx.hold`, which skips
  // its read right after the round's own). Should the open still refuse
  // over one, the leg holds — reading afresh — and asks again.
  let opened: UiMsg;
  for (let refused = 0; ; refused++) {
    await ctx.hold(refused > 0);
    if (ctx.stopped()) return "you";
    try {
      opened = await api.openPlace(place);
      break;
    } catch (e) {
      if (uiMsgOfError(e)?.key !== BACKEND_MSG.BATTLE_ON_SCREEN || refused >= OPEN_REFUSALS) {
        ctx.note(uiMsgFromError(t, e));
        return "notOpen";
      }
    }
  }
  if (!READY.has(opened.key)) {
    ctx.note(uiMsg(t, opened));
    return "notOpen";
  }
  return waitForPicker(ctx);
}

/** Waits for a champion picker to come up; null once it is up. */
async function waitForPicker(ctx: KeyLegCtx): Promise<"notOpen" | "you" | null> {
  if (await pickerUp(PICKER_WAIT_MS, 500, () => !ctx.stopped())) return null;
  if (ctx.stopped()) return "you";
  ctx.note(ctx.t("battleRun.noPicker"));
  return "notOpen";
}

/** The game's saved team `row` is, as preset ids — none for one of ours,
 *  which is fielded champion by champion. */
const presetsOf = (row: SavedTeam | null): number[] => (row && !isAppTeam(row.id) ? [row.id] : []);

/** A game saved team goes onto the open picker as ITSELF, so its skill
 *  instructions come along; a start with the same champions keeps it. A
 *  battle does this inside its run (`RunOptions.presets`); a background run
 *  is started here. */
async function loadSaved(row: SavedTeam | null): Promise<void> {
  const ids = presetsOf(row);
  if (ids.length) await api.pickerSelectPresets(ids).catch(() => null);
}

/** One battle at `place`: the place opened, the picker waited for, the
 *  team played once. `saved` = the game's saved team it is, if one. */
async function battle(
  ctx: KeyLegCtx,
  place: FightPlace,
  team: LegTeam,
  saved: SavedTeam | null,
): Promise<"notOpen" | "you" | "failed" | { won: boolean | null }> {
  const up = await openPicker(ctx, place);
  if (up) return up;
  return playOpen(
    ctx,
    team,
    saved ? rowTeam(ctx.data.teams, saved)?.team : undefined,
    undefined,
    false,
    presetsOf(saved),
  );
}

/** A battle a leg played: won, lost or neither (null). */
type Fought = { won: boolean | null };
/** What a battle came to, as a trail line says it. */
const foughtWord = (r: Fought) => (r.won ? "won" : r.won === false ? "lost" : "no result");

/** `team` played once on the picker that is open. `notWonIsLost`: a battle
 *  that ended without a win is lost, whatever was read of it — a City or
 *  Forest stage has no third ending (a defeat whose
 *  last death the recorder missed read as no result, so the stage was
 *  neither retried nor kept lost). */
async function playOpen(
  ctx: KeyLegCtx,
  team: LegTeam,
  gearFrom?: Team,
  judge?: () => Promise<boolean | null>,
  notWonIsLost = false,
  presets?: readonly number[],
): Promise<"you" | "failed" | Fought> {
  const br = await ctx.play(team, gearFrom, presets);
  if (ctx.stopped() || br.endReason === "you") return "you";
  if (br.endReason === "failed") {
    ctx.note(br.note);
    return "failed";
  }
  const last = br.results[br.results.length - 1];
  // A battle scored by something else than its result screen says itself
  // whether it was won (a Golden Goblin by its damage tiers).
  const read = judge ? await judge() : wonOf(last?.result);
  const won = notWonIsLost ? read === true : read;
  ctx.counted(won, true, last?.ms, last?.turns);
  return { won };
}

/** How often a background run is looked at while it plays. */
const BACKGROUND_POLL_MS = 5_000;

/** A BACKGROUND RUN at `place` with `row`'s champions: a tower `climb` or a
 *  stage `repeat`ed as often as the keys allow (SSOT
 *  `keyLegs._backgroundComment`). The leg WAITS until it ends: a background
 *  run holds every place with quick or background battles, so meanwhile
 *  only the legs that play beside it use the screen (`ctx.yieldScreen`).
 *  Stop leaves the game's run going — only the game can stop it. */
async function background(
  ctx: KeyLegCtx,
  place: FightPlace,
  row: SavedTeam | null,
  kind: "climb" | "repeat",
  {
    superRaid,
    onDefeat = null,
    fortressKeys = false,
  }: {
    superRaid: boolean;
    /** The game's "continue on defeat" box; null = as the player set it. */
    onDefeat?: boolean | null;
    /** An Iron Twins keep: its gem key-purchase box is unticked. */
    fortressKeys?: boolean;
  },
): Promise<"notOpen" | "you" | "failed" | { battles: number; victories: number }> {
  const { t } = ctx;
  try {
    await clearBackgroundRun(t, place, ctx.stopped);
  } catch (e) {
    ctx.note(uiMsgFromError(t, e));
    return "failed";
  }
  if (ctx.stopped()) return "you";
  await ctx.wear(row?.heroIds ?? [], row ? rowTeam(ctx.data.teams, row)?.team : undefined);
  await ctx.freeFor(row?.heroIds ?? []);
  const up = await openPicker(ctx, place);
  if (up) return up;
  await loadSaved(row);
  try {
    await api.backgroundStart(kind, row?.heroIds ?? [], superRaid, onDefeat, fortressKeys);
  } catch (e) {
    ctx.note(uiMsgFromError(t, e));
    return "failed";
  }
  // Its start is a line of the day's log: the run then writes nothing until
  // it ends, and a start the log never showed read as one that never
  // happened.
  ctx.note(t("keyLeg.bgStarted"));
  // The run holds every place but a few: while it goes, the legs that can
  // play there use the screen. Watching the run is a
  // read, so it needs none.
  ctx.yieldScreen();
  let last = { battles: 0, victories: 0 };
  // A run doing what it should writes NOTHING to the log while it plays:
  // its tally goes to the live card, its battles
  // are counted without a line, and the log gets one line when it ends
  // (and one when it started, above).
  const end = await watchRun(BACKGROUND_POLL_MS, ctx.stopped, (s) => {
    // Each battle the run played since the last look, counted once.
    for (let i = last.victories; i < s.victories; i++) ctx.counted(true, false);
    for (let i = last.battles - last.victories; i < s.battles - s.victories; i++)
      ctx.counted(false, false);
    last = { battles: s.battles, victories: s.victories };
    ctx.status(t("keyLeg.bgRunning", { battles: s.battles, won: s.victories }));
  });
  if (last.battles > 0)
    ctx.note(t("keyLeg.bgRunning", { battles: last.battles, won: last.victories }));
  // Its battles leave no recording: counted as a use of the squad it started
  // with. A run that goes on after a Stop counts the rest when its results
  // are seen, even days later (the pending run is stored).
  void api.usageSettleRun().catch(() => null);
  await ctx.takeScreen();
  if (end === "stopped") {
    ctx.note(t("keyLeg.bgStillRunning"));
    return "you";
  }
  if (end === "unread") {
    ctx.note(t("battleGate.runUnread", silentFor));
    return "failed";
  }
  // The game refuses every other start until an ended run's results are
  // seen: the leg sees its own — once the player is out of any match they
  // went into while the run played (a leg waiting
  // only on its run pressed on into a Live Arena match).
  // A Stop meanwhile still hands back the tally: the run has ENDED and its
  // battles count. Its results stay unseen (the screen is the player's):
  // the next place opened sees them first, and the caller ends on its next
  // look at Stop.
  await ctx.hold();
  if (!ctx.stopped()) await api.backgroundSeeResults().catch(() => false);
  return last;
}

/** A team as a key leg plays it: the fielded team and the way the LEG chose
 *  for it (a team stores no way). */
export type LegTeam = FieldedTeam & { how: FightHow };

/** A team of the leg's list fielded at `place`: our team (or the app team
 *  with a saved team's champions) with its battle plan when the leg says
 *  so; else the game plays it — quick battle or auto. Never retried here: a
 *  key leg plans each battle itself. `superRaid` ticks the Super Raids box
 *  where the game allows it. */
function fieldAt(
  ctx: KeyLegCtx,
  row: SavedTeam,
  place: FightPlace,
  how: KeyHow,
  {
    quick = false,
    superRaid = false,
    fallback = null,
    prePlay = "off",
    most = false,
  }: {
    /** The game plays it as a quick battle (no plan). */
    quick?: boolean;
    superRaid?: boolean;
    /** The team whose plan plays when the row is none of ours (a game squad)
     *  — the Cursed City leg's plan team. */
    fallback?: { id: string; team: Team } | null;
    /** "Use pre-play": a battle played by plan is
     *  played ahead first, and looks for better moves as this says; absent
     *  = plain Play by plan. */
    prePlay?: PrePlay;
    /** No goal to miss (the Clan Boss leg): a search looks for the most
     *  damage at every point in reach (`AheadSearch.most`). */
    most?: boolean;
  } = {},
): LegTeam | null {
  const champs = row.heroIds.flatMap((id) => ctx.champById.get(id) ?? []);
  if (!champs.length) return null;
  // BEST brings its own one-step plan: our team
  // still lends its battle goal where there is one, and a game squad plays
  // BEST too — it never falls back to the game's auto.
  const best = playsBest(how) && !quick;
  let fielded: FieldedTeam | null = null;
  if (wayDrives(how) && !quick) {
    // A row team without a plan of its own plays the fallback's (Cursed
    // City: a placed team takes the leg's plan team).
    const own = rowTeam(ctx.data.teams, row);
    const m = own && (own.team.battle.plan.length || !fallback) ? own : (fallback ?? own);
    // The row's champions and NO OTHERS: the
    // plan team lends its skill priorities, never its champions — appending its other
    // members filled the free slots of a game squad kept short on purpose.
    const order = [...row.heroIds];
    if (m)
      fielded = fieldTeam(
        m.id,
        { ...m.team, order, battle: { ...m.team.battle, place } },
        ctx.champById,
        ctx.heroOf,
        ctx.t,
      );
  }
  const byPlan = fielded != null;
  fielded ??= fieldGameSquad(champs, place, row.name, ctx.heroOf);
  const drives = best || byPlan;
  return withoutRetries<LegTeam>({
    ...fielded,
    ...(most && { search: { ...fielded.search, most: true as const } }),
    how: {
      way: drives ? (best ? "best" : "plan") : quick ? "quick" : "auto",
      superRaid,
      prePlay,
    },
  });
}

/** The first team of `ids` that is still in `teams`. */
const firstOf = (ids: readonly (number | null)[], teams: SavedTeam[]) =>
  ids.flatMap((id) => teams.find((x) => x.id === id) ?? [])[0] ?? null;

/** The row a leg's `teamId` plays at `fight`: null = no team picked, the
 *  squad the game keeps on the picker plays; undefined = the team picked is
 *  not there any more (the leg's log says so). */
function pickedRow(
  ctx: KeyLegCtx,
  teamId: number | null,
  fight: FightPlace | null,
): SavedTeam | null | undefined {
  if (teamId == null) return null;
  const row = fight ? firstOf([teamId], keyLegTeams(ctx.saved, ctx.data.teams, fight)) : null;
  if (!row) ctx.note(ctx.t("keyLeg.noTeamHere"));
  return row ?? undefined;
}

/** A read of the game, or null with the reason in the leg's log. */
const logged = <T>(ctx: KeyLegCtx, read: Promise<T>): Promise<T | null> =>
  read.catch((e: unknown) => {
    ctx.note(ctx.t("keyLeg.syncFailed", { why: uiMsgFromError(ctx.t, e) }));
    return null;
  });

/** The game's key state, or null with the reason in the leg's log. */
const syncState = (ctx: KeyLegCtx, ...args: Parameters<typeof api.keyLegState>) =>
  logged(ctx, api.keyLegState(...args));

// ─── Clan Boss ──────────────────────────────────────────────────────────

async function runClanBoss(step: ClanBossStep, ctx: KeyLegCtx): Promise<KeyLegEnding> {
  const { t } = ctx;
  const row = firstOf([step.teamId], keyLegTeams(ctx.saved, ctx.data.teams, CB_FIGHT));
  if (!row) {
    ctx.note(t("keyLeg.noTeamHere"));
    return "cantStart";
  }
  const tiers = clanBossTiers(clanBossArea(LEG_BOSS) ?? "");
  let played = 0;
  // Never more battles than the keys held at the start: a read that lags a
  // spent key must not start a battle the account cannot pay for.
  let budget: number | null = null;
  if (step.collectRewards) {
    const n = await api.collectClanBossRewards(LEG_BOSS).catch((e: unknown) => {
      ctx.note(uiMsgFromError(t, e));
      return 0;
    });
    if (n > 0) ctx.note(t("keyLeg.cbRewardsCollected", { count: n }));
  }
  // The inbox is asked once per key run out, not on every read.
  let askedInbox = false;
  /** The battle just played, until the game's count shows it. */
  let last: { difficulty: string; spent: number; atMs: number; resetMs: number } | null = null;
  for (;;) {
    await ctx.hold();
    if (ctx.stopped()) return "you";
    const st = await syncState(ctx, [], []);
    if (!st) return played ? "done" : "failed";
    if (!st.clanBoss) {
      ctx.note(t("keyLeg.noClanBoss"));
      return played ? "done" : "cantStart";
    }
    // The last battle must show in the game's count first: a plan from the
    // read before it sees its difficulty unplayed and spends another key.
    // A reset since starts the count from nothing: no rise to wait for.
    if (
      last &&
      Date.now() < last.resetMs &&
      clanBossSpentOn(st.clanBoss, last.difficulty) <= last.spent
    ) {
      if (Date.now() - last.atMs < CB_RECORD_WAIT_MS) {
        await sleep(CB_RECORD_POLL_MS);
        continue;
      }
      ctx.note(t("keyLeg.cbNotRecorded"));
      return "done";
    }
    last = null;
    const { day, quick } = clanBossDayOf(st.clanBoss, Date.now(), tiers);
    budget ??= day.keys;
    const plan = planClanBossKeys(step, day);
    // No key left, and one would have a chest to win: claim inbox keys, as
    // an arena leg uses a refill it holds.
    if (
      day.keys < 1 &&
      step.inboxKeys &&
      !askedInbox &&
      planClanBossKeys(step, { ...day, keys: 1 }).next
    ) {
      askedInbox = true;
      const n = await api.claimInboxClanBossKeys(step.inboxWithinHours).catch((e: unknown) => {
        ctx.note(uiMsgFromError(t, e));
        return 0;
      });
      if (n > 0) {
        budget += n;
        ctx.note(t("keyLeg.cbInboxClaimed", { count: n }));
        continue;
      }
    }
    const d = plan.next;
    if (!d || played >= budget) {
      const held = plan.uses.some((u) => u.why === "reserve");
      ctx.note(
        day.keys < 1 || played >= budget
          ? t("keyLeg.noKeyNow")
          : held
            ? t("keyLeg.cbHeldForReset", { every: t("keyLeg.cbFinish") })
            : t("keyLeg.cbNothingToWin"),
      );
      return "done";
    }
    const way = cbWayOf(step, ctx.data.teams, row);
    const q = way === "quick" && quick.has(d);
    const place: FightPlace = {
      t: "clanBoss",
      boss: LEG_BOSS,
      difficulty: d,
      stageId: null,
    };
    // At the Clan Boss pre-play looks for the most damage for the whole
    // time, then plays the best moves found: the
    // leg judges its battles itself, so there is no goal to meet.
    const team = fieldAt(ctx, row, place, way, {
      quick: q,
      prePlay: step.prePlay[String(row.id)] ?? "off",
      most: true,
    });
    if (!team) {
      ctx.note(t("keyLeg.noTeamHere"));
      return played ? "done" : "cantStart";
    }
    const label = clanBossDifficultyLabel(LEG_BOSS, d);
    ctx.now(label, row.heroIds);
    // Status only: the battle's own line names the difficulty when it ends.
    ctx.status(t(q ? "keyLeg.cbQuick" : "keyLeg.cbPlaying", { difficulty: label }));
    const spent = clanBossSpentOn(st.clanBoss, d);
    const r = await battle(ctx, place, team, row);
    if (r === "you" || r === "failed") return r;
    if (r === "notOpen") return played ? "done" : "cantStart";
    played += 1;
    askedInbox = false;
    last = { difficulty: d, spent, atMs: Date.now(), resetMs: day.resetMs };
  }
}

// ─── Faction Wars ───────────────────────────────────────────────────────

/** The keys of these crypts together, as the game has them now. */
const cryptKeys = (regions: readonly string[]) =>
  api
    .resourceIds()
    .then((res) => regions.reduce((s, r) => s + (res[cryptKey(r)] ?? 0), 0))
    .catch(() => null);

/** How long a claimed Tag Team Arena key may take to show in the crypts'
 *  counts: the plan read right after the claim saw none. */
const TAG_KEY_WAIT_MS = 10_000;
const TAG_KEY_POLL_MS = 500;

/** Why a crypt with keys, or open today, is not played. */
const SKIP_LINE = {
  closed: "keyLeg.fwSkipClosed",
  noKeys: "keyLeg.fwSkipNoKeys",
  hardLocked: "keyLeg.fwSkipHardLocked",
  noStage: "keyLeg.fwSkipNoStage",
} as const satisfies Record<CryptSkip["why"], I18nKey>;

async function runFactionWars(step: FactionWarsStep, ctx: KeyLegCtx): Promise<KeyLegEnding> {
  const { t } = ctx;
  const rows = step.rows.filter((r) => r.on);
  const regions = rows.map((r) => r.region);
  if (step.claimTagKey) {
    const before = await cryptKeys(regions);
    const tag = await api.claimTagTeamKey().catch(() => null);
    // The key is still to be earned and a Tag Team Arena step of this run
    // will play more: wait, so one trip spends it with the rest (a second trip for the one key costs the time).
    if (tag?.pending && ctx.tagTeamComing()) {
      ctx.status(t("keyLeg.fwWaitTagKey"));
      return "waiting";
    }
    if (tag && tag.claimed > 0) {
      ctx.note(t("keyLeg.fwClaimed"));
      // Plan once the key shows, or the plan sees the crypts without it.
      const until = Date.now() + TAG_KEY_WAIT_MS;
      while (before != null && Date.now() < until && !ctx.stopped()) {
        const now = await cryptKeys(regions);
        if (now != null && now > before) break;
        await sleep(TAG_KEY_POLL_MS);
      }
    }
  }
  const st = await syncState(
    ctx,
    rows.map((r) => ({
      region: r.region,
      difficulty: r.difficulty,
      ids: ladderIds(r.region, r.difficulty),
    })),
    [],
  );
  if (!st) return "failed";
  const day = factionDayOf(st.factionWars, regions);
  const { play, skip } = planFactionWars(step, day, ladderStages);
  // Only the crypts a player would expect to play: a closed one without keys
  // is every day's normal.
  for (const s of skip)
    if (day.open.has(s.region) || (day.keys[s.region] ?? 0) > 0)
      ctx.note(t(SKIP_LINE[s.why], { region: regionKeyLabel(s.region) }));
  if (!play.length) {
    ctx.note(skip.length ? t("keyLeg.fwNothing") : t("keyLeg.fwNoneTicked"));
    return "done";
  }
  let played = 0;
  for (const c of play) {
    const row = pickedRow(ctx, c.teamId, cryptFight(c.region));
    if (row === undefined) continue;
    const r = await farmStage(ctx, {
      ...c,
      row,
      retries: step.retries,
      prePlay: c.prePlay,
      label: (stage) => t("keyLeg.stageOf", { region: regionKeyLabel(c.region), stage }),
      // Only the crypt's keys: the whole key state is dozens of bridge reads.
      keys: () =>
        logged(
          ctx,
          api.resourceIds().then((res) => res[cryptKey(c.region)] ?? 0),
        ),
      superRaid: () => true,
      // One background run spends the crypt's keys.
      oneRun: true,
    });
    if (r === "you" || r === "failed") return r;
    played += r;
  }
  return played ? "done" : "cantStart";
}

// ─── Iron Twins ─────────────────────────────────────────────────────────

/**
 * An Iron Twins leg: every ticked keep open today —
 * one a day — its stage until the keys run out. A lost battle keeps its key
 * (the stage is "only victory pays"), so losses in a row past the leg's
 * retries end the keep, or the leg would spend energy until stopped. Out of
 * keys, a keep whose refill is on buys the day's one refill (inside the
 * routine's gems) and plays on.
 */
async function runIronTwins(step: IronTwinsStep, ctx: KeyLegCtx): Promise<KeyLegEnding> {
  const { t } = ctx;
  const first = (await syncState(ctx, [], []))?.ironTwins;
  if (!first) {
    ctx.note(t("keyLeg.itUnread"));
    return "failed";
  }
  const { play, skip } = planIronTwins(step, twinsDayOf(first, Date.now()), twinsStages);
  if (!play.length) {
    ctx.note(
      !skip.length
        ? t("keyLeg.itNoneTicked")
        : skip.every((x) => x.why === "closed")
          ? t("keyLeg.itClosed")
          : t("keyLeg.itNothing"),
    );
    return "done";
  }
  let played = 0;
  // No key left is nothing to play: `done` with its reason, never `cantStart`
  // (docs/battle-runs.md).
  let noKeys = false;
  for (const c of play) {
    const row = pickedRow(ctx, c.teamId, twinsFight(c.region));
    if (row === undefined) continue;
    const ladder = twinsLadder(c.region);
    // The plan skips a keep the corpus does not know; this never plays one.
    if (!ladder) continue;
    // The day's refill is tried once a run: the game sells one a day.
    let refillTried = false;
    const r = await farmStage(ctx, {
      ...c,
      difficulty: ladder,
      row,
      retries: step.retries,
      prePlay: c.prePlay,
      label: (stage) => t("keyLeg.stageN", { stage }),
      keys: async () => {
        // Only the keys: the whole key state is dozens of bridge reads.
        const keys = await logged(ctx, api.resourceSnapshot().then(twinsKeysOf));
        if (keys == null || keys >= 1) return keys;
        if (refillTried || !c.refill) {
          noKeys = true;
          ctx.note(t("keyLeg.noKeyNow"));
          return null;
        }
        refillTried = true;
        // The game's price, capped by what the routine may still spend today.
        const gems = ctx.gemsLeft();
        if (gems < TWINS_REFILL_GEMS) {
          noKeys = true;
          ctx.note(t("keyLeg.itNoGemsLeft"));
          return null;
        }
        const bought = await api.ironTwinsRefill(c.region, gems).catch((e: unknown) => {
          ctx.note(uiMsgFromError(t, e));
          return null;
        });
        if (!bought) return null;
        await ctx.spendGems("ironTwins", bought.gems);
        ctx.note(t("keyLeg.itRefilled", { gems: bought.gems, keys: bought.tokensAfter }));
        return bought.tokensAfter;
      },
      // An odd key left after an x2 run is the next run's, at x1.
      superRaid: twinsSuperRaid,
      fortressKeys: true,
    });
    if (r === "you" || r === "failed") return r;
    played += r;
  }
  return played || noKeys ? "done" : "cantStart";
}

/**
 * One stage farmed until its keys run out — a crypt, a keep. The pushed
 * stage (if any) is tried once first, then `stage` plays: battle by battle,
 * where a lost battle keeps its key and losses in a row past `retries` end
 * it (or the leg would spend energy until stopped); or in the background,
 * where a run that played nothing, won nothing, or lost with no retries
 * ends it — the next run would lose its energy the same way. `keys` is read
 * before every battle (a Super Raid spends two or three at once); null or
 * under one ends the stage. Answers the battles played, or how the leg ends.
 */
async function farmStage(
  ctx: KeyLegCtx,
  f: {
    region: string;
    difficulty: string;
    stage: number;
    /** The stage tried once first; null = none. */
    push: number | null;
    how: LegHow;
    /** Null = the team the game keeps on the picker. */
    row: SavedTeam | null;
    retries: number;
    prePlay: PrePlay;
    label: (stage: number) => string;
    keys: () => Promise<number | null>;
    superRaid: (keys: number) => boolean;
    /** An Iron Twins keep: its gem key-purchase box is unticked. */
    fortressKeys?: boolean;
    /** One background run ends the stage, whatever it played. */
    oneRun?: boolean;
  },
): Promise<number | "you" | "failed"> {
  let stage = f.push ?? f.stage;
  let played = 0;
  const losses = lossCounter(ctx, f.retries);
  for (;;) {
    await ctx.hold();
    if (ctx.stopped()) return "you";
    const keys = await f.keys();
    if (keys == null || keys < 1) return played;
    const stageId = ladderIds(f.region, f.difficulty)[stage - 1] ?? null;
    const place = placeOfPick({ region: f.region, difficulty: f.difficulty, stage, stageId });
    if (!place) return played;
    const label = f.label(stage);
    ctx.now(label, f.row?.heroIds ?? [], stageId);
    const superRaid = f.superRaid(keys);
    if (f.how === "background" && stage === f.stage) {
      const r = await background(ctx, place, f.row, "repeat", {
        superRaid,
        onDefeat: f.retries > 0,
        fortressKeys: f.fortressKeys,
      });
      if (r === "you" || r === "failed") return r;
      if (r === "notOpen") return played;
      played += r.battles;
      const lost = r.victories < r.battles;
      if (f.oneRun || r.battles === 0 || r.victories === 0 || (lost && f.retries === 0))
        return played;
      continue;
    }
    const how = legHowDrives(f.how) ? f.how : "auto";
    const opts = { superRaid, prePlay: f.prePlay };
    const r = await battleWith(ctx, place, f.row, how, opts, (ids) => ctx.now(label, ids, stageId));
    if (r === "you" || r === "failed") return r;
    if (r === "notOpen" || r === null) return played;
    played += 1;
    if (stage !== f.stage) stage = f.stage;
    else if (!losses.goOn(r.won, label)) return played;
  }
}

/** One battle at `place`: `row` fielded, or — no row — the squad the game
 *  keeps on the place's picker (`onGameSquad` names it once read). Null =
 *  nothing to play (no team would field, the picker held nobody). */
async function battleWith(
  ctx: KeyLegCtx,
  place: FightPlace,
  row: SavedTeam | null,
  how: LegWay,
  opts: Parameters<typeof fieldAt>[4],
  onGameSquad: (ids: number[]) => void,
): Promise<Awaited<ReturnType<typeof battle>> | null> {
  if (row) {
    const team = fieldAt(ctx, row, place, how, opts);
    return team ? battle(ctx, place, team, row) : null;
  }
  const up = await openPicker(ctx, place);
  if (up === "you") return up;
  if (up) return null;
  const ids = (await api.pickerSquad().catch(() => null)) ?? [];
  const team = ids.length ? fieldAt(ctx, gameSquad(ids), place, how, opts) : null;
  if (!team) {
    ctx.note(ctx.t("keyLeg.noGameTeam"));
    return null;
  }
  onGameSquad(ids);
  return playOpen(ctx, team);
}

/** Losses in a row on a stage to farm, where a loss keeps its key: up to
 *  `retries` of them are tried again (a win starts the count over). A
 *  battle with no result (out of energy, nothing read) ends it — the next
 *  would end the same way. */
function lossCounter(ctx: KeyLegCtx, retries: number) {
  let inRow = 0;
  return {
    /** Whether to play the stage again after a battle that ended `won`. */
    goOn(won: boolean | null | undefined, stage: string): boolean {
      if (won === true) {
        inRow = 0;
        return true;
      }
      if (won !== false || inRow >= retries) return false;
      inRow += 1;
      ctx.note(ctx.t("keyLeg.ccRetry", { stage, n: inRow, max: retries }));
      return true;
    },
  };
}

// ─── Doom Tower ─────────────────────────────────────────────────────────

async function runDoomTower(step: DoomTowerStep, ctx: KeyLegCtx): Promise<KeyLegEnding> {
  const { t } = ctx;
  const towerTeams = keyLegTeams(ctx.saved, ctx.data.teams, TOWER_FIGHT);
  const climber = firstOf([step.teamId], towerTeams);
  // Our team that plays one tower floor (a boss, a secret room): the one
  // placed at it (`appTeamsAt`).
  // Where there is none, the floor plays the squad the GAME keeps on its
  // picker (a `null` row) — how a player sets a boss team.
  const placedAt = (region: string, difficulty: string, floor: number) => {
    const id = REGION_BY_KEY.get(region)?.difficulties[difficulty]?.ids[floor - 1] ?? null;
    const at: FightPlace = { t: "doomTower", difficulty, floor, stageId: id };
    const row = appTeamsAt(ctx.data.teams, at)[0];
    if (!row) return null;
    return { ...row, heroIds: row.heroIds.slice(0, fieldSize(at)) };
  };
  let played = 0;
  const sync = async () => {
    const st = await syncState(ctx, [], []);
    return st?.doomTower ?? null;
  };
  /** A floor as a place, announced on the live card as played by `row`. */
  const floorPlace = (region: string, difficulty: string, floor: number, row: SavedTeam | null) => {
    const id = REGION_BY_KEY.get(region)?.difficulties[difficulty]?.ids[floor - 1] ?? null;
    ctx.now(
      t("keyLeg.floorOf", { difficulty: difficultyLabel(difficulty), floor }),
      row?.heroIds ?? [],
      id,
    );
    return { t: "doomTower", difficulty, floor, stageId: id } satisfies FightPlace;
  };
  const drivenOr = (h: LegHow) => (legHowDrives(h) ? h : "auto");
  const how = drivenOr(step.how);
  // A boss floor, a secret room and a boss farmed battle by battle: the
  // leg's own way, or under a background climb its `bossHow`.
  const bossWay = drivenOr(dtBossWay(step));
  // Pre-play is the leg's own ways' (a background climb has none).
  const prePlay = step.how === "background" ? "off" : step.prePlay;
  /** One battle on a floor: `row`'s team, or (null) the squad the game
   *  keeps on that floor's picker — read once the picker is up. `way`: a
   *  boss floor's or a secret room's (`bossWay`), else the climb's. */
  const oneTry = async (
    region: string,
    difficulty: string,
    floor: number,
    row: SavedTeam | null,
    way: "auto" | "plan" | "best" = how,
  ): Promise<"you" | "failed" | "notOpen" | { won: boolean | null }> => {
    const place = floorPlace(region, difficulty, floor, row);
    let r: "you" | "failed" | "notOpen" | { won: boolean | null };
    if (row) {
      const team = fieldAt(ctx, row, place, way, { prePlay });
      if (!team) return "notOpen";
      r = await battle(ctx, place, team, row);
    } else {
      const up = await openPicker(ctx, place);
      if (up) return up;
      const ids = (await api.pickerSquad().catch(() => null)) ?? [];
      const game = gameSquad(ids);
      const team = ids.length ? fieldAt(ctx, game, place, way, { prePlay }) : null;
      if (!team) {
        ctx.note(t("keyLeg.dtNoGameTeam", { floor }));
        return "notOpen";
      }
      ctx.now(
        t("keyLeg.floorOf", { difficulty: difficultyLabel(difficulty), floor }),
        ids,
        place.stageId,
      );
      r = await playOpen(ctx, team);
    }
    if (typeof r === "object") played += 1;
    return r;
  };
  /** `attempt`, and again while `lost` says so, up to the leg's retries. */
  const retrying = async <R>(
    floor: number,
    attempt: () => Promise<R>,
    lost: (r: R) => boolean,
  ): Promise<R | "you"> => {
    let r = await attempt();
    for (let n = 1; n <= step.retries && lost(r); n++) {
      await ctx.hold();
      if (ctx.stopped()) return "you";
      // The lost battle is a line already; the retry is the card's status.
      ctx.status(t("keyLeg.dtRetry", { n, max: step.retries, floor }));
      r = await attempt();
    }
    return r;
  };
  /** `oneTry`, and again after a loss. */
  const one: typeof oneTry = (region, difficulty, floor, row, way) =>
    retrying(
      floor,
      () => oneTry(region, difficulty, floor, row, way),
      (r) => typeof r === "object" && r.won === false,
    );
  /** A background run, and again after one that won nothing; every run's
   *  battles count, the lost ones too. */
  const bg = (
    place: ReturnType<typeof floorPlace>,
    row: SavedTeam | null,
    kind: "climb" | "repeat",
    superRaid: boolean,
  ) =>
    retrying(
      place.floor,
      async () => {
        const r = await background(ctx, place, row, kind, { superRaid });
        if (typeof r === "object") played += r.battles;
        return r;
      },
      (r) => typeof r === "object" && r.battles > 0 && r.victories === 0,
    );

  /** Secret rooms not yet won this rotation: our team that plays there, else
   *  the game's squad on the room's picker (a room with none is passed). */
  const secrets = async (): Promise<KeyLegEnding | null> => {
    for (const difficulty of step.difficulties) {
      const tower = await sync();
      if (!tower) return "failed";
      const ladder = REGION_BY_KEY.get(tower.region)?.difficulties[difficulty];
      if (!ladder) continue;
      const rooms = ladder.secret.map((n) => ({ n, id: ladder.ids[n - 1]! }));
      const asked = (
        await api
          .keyLegState(
            [],
            rooms.map((r) => r.id),
          )
          .catch(() => null)
      )?.doomTower;
      const won = new Set(asked?.passed ?? []);
      // A locked room answers its click with a toast and no picker.
      const open = new Set(asked?.unlocked ?? []);
      for (const room of rooms) {
        await ctx.hold();
        if (ctx.stopped()) return "you";
        if (won.has(room.id) || !open.has(room.id)) continue;
        const row = placedAt(tower.region, difficulty, room.n);
        const keys = await sync();
        if (!keys || keys.silver < 1) return null;
        const r = await one(tower.region, difficulty, room.n, row, bossWay);
        if (r === "you" || r === "failed") return r;
      }
    }
    return null;
  };

  /** The silver keys left after the secret rooms FARM a boss: the leg's
   *  pick for this rotation (else the highest won) on its highest floor won,
   *  Hard first. Our team set at that boss plays it — at that floor, or
   *  any floor of the same boss this rotation, since the farmed floor rises
   *  as the tower is climbed — else the game's squad on its picker. In the
   *  background one run spends the keys; else battle by battle until they
   *  run out or one is lost (a loss keeps its key, so it would not end). */
  const bossReplays = async (): Promise<KeyLegEnding | null> => {
    const book = await loadStageChampions();
    for (;;) {
      await ctx.hold();
      if (ctx.stopped()) return "you";
      const tower = await sync();
      if (!tower) return "failed";
      if (tower.silver < 1 || silverOf(step, tower.region) === "never") return null;
      const floors = towerBossFloors(tower.region, book);
      // A team set at this floor, else one set at another floor of the same
      // boss.
      const teamFor = (f: BossFloor) =>
        placedAt(tower.region, f.difficulty, f.floor) ??
        floors
          .filter((o) => o.typeId === f.typeId)
          .flatMap((o) => placedAt(tower.region, o.difficulty, o.floor) ?? [])[0];
      const target = farmFloor(floors, towerFloors(tower), farmOf(step, tower.region), () => true);
      if (!target) {
        ctx.note(t("keyLeg.dtNoFarm"));
        return null;
      }
      const row = teamFor(target);
      // In the background at x2 (Super Raids in the Multi-Battle settings,
      // two keys a battle) while two keys are left, then x1 for an odd one
      // (account owner); a run that won nothing ends the farm — a loss keeps
      // its key, so another run would lose the same battle again.
      if (step.how === "background") {
        const place = floorPlace(tower.region, target.difficulty, target.floor, row);
        const r = await bg(place, row, "repeat", tower.silver >= 2);
        if (r === "you" || r === "failed") return r;
        if (r === "notOpen") return null;
        if (r.victories === 0) {
          if (r.battles > 0) ctx.note(t("keyLeg.dtLost", { floor: target.floor }));
          return null;
        }
        continue;
      }
      const r = await one(tower.region, target.difficulty, target.floor, row, bossWay);
      if (r === "you" || r === "failed") return r;
      if (r === "notOpen" || r.won !== true) return null;
    }
  };

  // THE ORDER: climb to a boss floor, the secret
  // rooms, the boss, its farm, the secret rooms again, climb on. A stuck
  // climb ends with the silver tail below (`SilverUse` says which part each
  // mode plays).
  let region: string;
  // Reached the top of every ticked difficulty: "end" plays its secret
  // rooms only here, not for a run out of gold keys.
  let top = false;
  for (;;) {
    await ctx.hold();
    if (ctx.stopped()) return "you";
    const tower = await sync();
    if (!tower) return played ? "done" : "cantStart";
    region = tower.region;
    const ladderOf = (d: string) => REGION_BY_KEY.get(tower.region)?.difficulties[d];
    const floor = towerFloors(tower);
    const floors = ladderStages(tower.region, step.difficulties[0] ?? "");
    const next = nextTowerFloor(
      step,
      { gold: tower.gold, silver: tower.silver, floor, open: new Set(tower.difficulties) },
      floors,
    );
    if (!next) {
      ctx.note(t("keyLeg.dtTop"));
      top = true;
      break;
    }
    // Nothing to play is `done` with its reason, never `cantStart`
    // (docs/battle-runs.md): the routine comes back in a few hours.
    if (tower.gold < 1) {
      ctx.note(t("keyLeg.noKeyNow"));
      break;
    }
    const boss = ladderOf(next.difficulty)?.boss.includes(next.floor) ?? false;
    if (boss && !step.bosses) {
      ctx.note(t("keyLeg.dtBossesOff", { floor: next.floor }));
      break;
    }
    // A boss floor: our team that plays there; a floor: the climbing team.
    // Neither: the game's squad on the floor's picker.
    const row = boss ? placedAt(tower.region, next.difficulty, next.floor) : climber;
    // A regular floor, in the background: the game climbs on its own until
    // a boss floor, a loss or the keys; a climb that won nothing is stuck.
    if (step.how === "background" && !boss) {
      const place = floorPlace(tower.region, next.difficulty, next.floor, row);
      const r = await bg(place, row, "climb", false);
      if (r === "you" || r === "failed") return r;
      // A floor that does not open is stuck: the silver tail still runs.
      if (r === "notOpen") break;
      if (r.victories === 0) {
        ctx.note(t("keyLeg.dtLost", { floor: next.floor }));
        break;
      }
      continue;
    }
    const mode = silverOf(step, tower.region);
    if (boss && mode === "use") {
      const end = await secrets();
      if (end) return end;
    }
    const r = await one(tower.region, next.difficulty, next.floor, row, boss ? bossWay : how);
    if (r === "you" || r === "failed") return r;
    if (r === "notOpen") break;
    if (r.won === false) {
      // Played in the open, so the lost floor is a line of the log already.
      ctx.status(t("keyLeg.dtLost", { floor: next.floor }));
      break;
    }
    // "end" farms once the climb stops, so the top's secret rooms come
    // before the day's keys are spent.
    if (boss && (mode === "use" || mode === "boss")) {
      const end = (await bossReplays()) ?? (mode === "use" ? await secrets() : null);
      if (end) return end;
    }
  }
  // The climb only gets here stuck: out of gold keys, a lost floor, a boss
  // floor with bosses off, a floor that did not open, or the top of every
  // ticked difficulty.
  const tail = silverOf(step, region);
  if (tail !== "never") {
    const rooms = tail === "use" || (tail === "end" && top);
    const end = (rooms ? await secrets() : null) ?? (await bossReplays());
    if (end) return end;
  }
  return "done";
}

/** Puts `ids` (owned champions, in rank order) on the open picker and reads
 *  back who stands: with `size`, the first `size` it lets in — a champion a
 *  stage's rule or a draw keeps out is passed over. */
async function onPicker(ctx: KeyLegCtx, ids: readonly number[], size?: number): Promise<number[]> {
  const champs = heroTriples(ids, ctx.champById);
  const r = champs.length ? await api.pickerSelect(champs, size).catch(() => null) : null;
  return r?.heroIds ?? [];
}

/** THE TEAM THAT PLAYS A CITY STAGE: each team of
 *  ours placed there, in turn, put on the picker; the first whose champions
 *  can all enter plays, as `pick` placed it. A stage's rotation is its own,
 *  so a second team saved for one stage covers the champions the first
 *  misses. A team bigger than the field is a pool: its first the stage lets
 *  in. Null: none fits. */
export async function firstThatFits<T extends { heroIds: number[] }>(
  teams: readonly T[],
  size: number,
  pick: (ids: readonly number[], size: number) => Promise<number[]>,
): Promise<T | null> {
  for (const team of teams) {
    const picked = await pick(team.heroIds, size);
    if (picked.length >= Math.min(size, team.heroIds.length)) return { ...team, heroIds: picked };
  }
  return null;
}

/** `tryN(0)`, and again after a lost battle, up to `retries` more times —
 *  `tryN(n)` is the n-th retry. Stop between two ends it as "you". */
async function withRetries<R>(
  ctx: KeyLegCtx,
  retries: number,
  what: string,
  tryN: (n: number) => Promise<R>,
): Promise<R | "you"> {
  const lost = (r: R) => typeof r === "object" && r !== null && "won" in r && r.won === false;
  let r = await tryN(0);
  for (let n = 1; n <= retries && lost(r); n++) {
    await ctx.hold();
    if (ctx.stopped()) return "you";
    // The lost battle is a line already; the retry is the card's status.
    ctx.status(ctx.t("keyLeg.ccRetry", { stage: what, n, max: retries }));
    r = await tryN(n);
  }
  return r;
}

/**
 * THE STAGES A CITY OR FOREST LEG PASSED because the background battles held
 * their gear — a champion of theirs, or a piece one
 * wears. The leg plays on; once its walk is through, it waits for those
 * battles to end and walks the difficulties again for those stages only:
 * each is tried once more, then stays passed. `skipOf` is the walk's own
 * passed set per difficulty, so the second walk keeps every stage lost or
 * passed for any other reason out.
 */
export function heldStages() {
  const skips = new Map<string, Passed>();
  const held = new Map<string, Set<number>>();
  const of = <S>(m: Map<string, S>, d: string, make: () => S) => {
    let s = m.get(d);
    if (!s) m.set(d, (s = make()));
    return s;
  };
  /** The difficulties the second walk takes: those with a held stage. */
  let retry = held;
  const out = {
    stopped: false,
    skipOf: (d: string): Set<number> => of(skips, d, () => new Passed()),
    add: (d: string, id: number) => {
      out.skipOf(d).add(id);
      of(held, d, () => new Set<number>()).add(id);
    },
    again: (d: string) => retry.has(d),
    /** Nothing held: false. Else waits for the battles to end and lets the
     *  held stages be picked again — false when Stop or Finish came first. */
    waitAndRetry: async (ctx: KeyLegCtx): Promise<boolean> => {
      if (!held.size) return false;
      ctx.status(ctx.t("keyLeg.heldWaiting"));
      if (!(await ctx.backgroundOver())) {
        out.stopped = true;
        return false;
      }
      ctx.note(ctx.t("keyLeg.heldAgain"));
      // The second walk picks only among the held stages: one never tried
      // (its difficulty ended early) stays out, as does a slot the map
      // filled since.
      for (const [d, ids] of held) {
        const skip = of(skips, d, () => new Passed());
        skip.only = new Set(ids);
        for (const id of ids) skip.delete(id);
      }
      // Held again on the second walk: passed for good.
      retry = new Map(held);
      held.clear();
      return true;
    },
    /** The leg's walk: every difficulty in order, then — once the battles
     *  end — those with a held stage again. */
    async *walk(ctx: KeyLegCtx, difficulties: readonly string[]) {
      yield* difficulties;
      if (await out.waitAndRetry(ctx)) yield* difficulties.filter(out.again);
    },
  };
  return out;
}

/** A walk's passed stages. With `only` set (the second walk), every stage
 *  outside it is passed too — the pickers ask `has` and nothing else. */
class Passed extends Set<number> {
  only: ReadonlySet<number> | null = null;
  override has(id: number) {
    return super.has(id) || (this.only !== null && !this.only.has(id));
  }
}

/** `p`, or "held" where it was refused for gear the background battles
 *  hold (`KeyLegCtx.gearHeld`): the stage is passed (`heldStages`). */
const heldOr = <R>(ctx: KeyLegCtx, p: Promise<R>): Promise<R | "held"> =>
  p.catch((e: unknown) => {
    if (ctx.gearHeld(e)) return "held" as const;
    throw e;
  });

// ─── Cursed City ────────────────────────────────────────────────────────

async function runCursedCity(step: CursedCityStep, ctx: KeyLegCtx): Promise<KeyLegEnding> {
  const { t } = ctx;
  let played = 0;
  let keyStages: Record<string, number[]> = {};
  // Won this run: a read that lags a win must not send the leg back to it.
  const won = new Set<number>();
  const sync = async () => {
    const st = await syncState(ctx, [], []);
    const city = st?.cursedCity ?? null;
    if (city) keyStages = city.keyStages;
    return city;
  };
  const label = (difficulty: string, p: CityPick) => {
    const name = regionKeyLabel(p.region);
    return p.region === CC_BOSS_REGION
      ? t("keyLeg.ccBossOf", { difficulty: difficultyLabel(difficulty), boss: markName(name) })
      : t("keyLeg.ccStageOf", {
          difficulty: difficultyLabel(difficulty),
          region: name,
          stage: p.stage,
        });
  };
  /** One battle at a stage: our team that plays there (the narrowest,
   *  `appTeamsAt`) when the stage takes a full field of it, else the squad
   *  the game keeps on its picker. `skip` = this stage cannot be played (no
   *  team, short of awakening). */
  const oneTry = async (
    difficulty: string,
    p: CityPick,
  ): Promise<"you" | "failed" | "notOpen" | "skip" | "held" | Fought> => {
    const what = label(difficulty, p);
    const place = placeOfPick({ region: p.region, difficulty, stage: p.stage, stageId: p.stageId });
    if (!place) return "notOpen";
    ctx.now(what, [], p.stageId);
    const up = await openPicker(ctx, place);
    if (up) return up;
    // The game's squad is read first: checking ours changes the picker.
    const game = (await api.pickerSquad().catch(() => null)) ?? [];
    let row: SavedTeam | null = game.length ? gameSquad(game) : null;
    let placed = false;
    const ours = appTeamsAt(ctx.data.teams, place);
    const fit = await firstThatFits(ours, fieldSize(place), (ids, n) => onPicker(ctx, ids, n));
    if (fit) {
      row = fit;
      placed = true;
      if (ours.length > 1)
        ctx.note(t("keyLeg.ccTeamOf", { stage: what, n: ours.length, team: markName(fit.name) }));
    }
    if (ours.length && !placed)
      ctx.note(
        ours.length > 1
          ? t("keyLeg.ccNoneFit", { stage: what, n: ours.length })
          : t("keyLeg.ccNotFit", { stage: what }),
      );
    // The game lists nobody here and no team of ours is placed: the leg's
    // plan team may fill the field — never a squad
    // the game keeps short.
    const plan = teamById(ctx.data.teams, step.planTeamId);
    if (!row && plan) {
      const picked = await onPicker(ctx, plan.team.order, fieldSize(place));
      if (picked.length) row = gameSquad(picked, plan.team.name);
    }
    if (!row) {
      ctx.note(t("keyLeg.ccNoTeam", { stage: what }));
      return "skip";
    }
    const need = cityAwaken(p.region, difficulty, p.stage);
    const have = row.heroIds.reduce((n, id) => n + (ctx.champById.get(id)?.blessingGrade ?? 0), 0);
    if (have < need) {
      ctx.note(t("keyLeg.ccAwaken", { stage: what, need, have }));
      return "skip";
    }
    const { how, gear } = cityStage(
      step,
      ctx.data.teams,
      placed ? (rowTeam(ctx.data.teams, row)?.team ?? null) : null,
    );
    const team = fieldAt(ctx, row, place, how, { fallback: plan, prePlay: step.prePlay });
    if (!team) return "skip";
    ctx.now(what, row.heroIds, p.stageId);
    const r = await heldOr(ctx, playOpen(ctx, team, gear, undefined, true));
    if (typeof r === "object") played += 1;
    return r;
  };
  /** `oneTry`, and again after a loss, up to the leg's retries. */
  const one = (difficulty: string, p: CityPick) =>
    withRetries(ctx, step.retries, label(difficulty, p), () => oneTry(difficulty, p));

  // THE ORDER: per difficulty in the leg's order, the
  // keys, Amius, then every stage left, the highest district first. A stage
  // lost through its retries is passed for this run and the next one tried.
  // A stage whose gear the background battles held is passed too, and played
  // once more after they end (`heldStages`).
  const held = heldStages();
  for await (const difficulty of held.walk(ctx, step.difficulties)) {
    const skip = held.skipOf(difficulty);
    const lostEarlier = await ctx.lostToday(step.k, difficulty);
    if (lostEarlier.size) {
      for (const id of lostEarlier) skip.add(id);
      ctx.note(t("keyLeg.lostToday", { n: lostEarlier.size }));
    }
    /** The last stage would not open; a second in a row ends the difficulty. */
    let notOpen = false;
    for (;;) {
      await ctx.hold();
      // An arena leg waiting for its free list plays the moment it is due,
      // not after the whole city: the city is read afresh every stage.
      await ctx.between();
      if (ctx.stopped()) {
        cityTrail(difficulty, "ends: stopped");
        return "you";
      }
      // One stage (its read, its battle, its retries) per turn on the screen:
      // beside a background run, the run's leg gets it back between stages.
      const turn = await ctx.screen(async (): Promise<KeyLegEnding | "next" | "again"> => {
        const city = await readTwice(sync);
        if (!city) {
          ctx.note(t("keyLeg.noMap"));
          cityTrail(difficulty, "ends: the city did not read twice");
          return played ? "done" : "failed";
        }
        if (city.keys < 1) {
          ctx.note(t("keyLeg.noKeyNow"));
          cityTrail(difficulty, "ends: no key");
          return "done";
        }
        const pick = nextCityStage(
          difficulty,
          {
            passed: new Set([...city.passed, ...won]),
            keyStages: keyStages[difficulty] ?? [],
            keysRequired: city.keysRequired,
          },
          skip,
          step,
        );
        if (!pick) {
          ctx.note(t("keyLeg.ccDone", { difficulty: difficultyLabel(difficulty) }));
          cityTrail(difficulty, `next difficulty: nothing left (${skip.size} passed this run)`);
          return "next";
        }
        cityTrail(
          difficulty,
          `stage ${pick.stageId} (${pick.region} ${pick.stage}), ${city.keys} key(s)`,
        );
        const r = await one(difficulty, pick);
        cityTrail(
          difficulty,
          `stage ${pick.stageId}: ${typeof r === "object" ? foughtWord(r) : r}`,
        );
        if (r === "you" || r === "failed") return r;
        // A stage that would not open is passed (a game hitch, say); two in
        // a row and the city itself is not answering: the note says why.
        if (r === "notOpen") {
          if (notOpen) {
            cityTrail(difficulty, "next difficulty: two stages in a row did not open");
            return "next";
          }
          notOpen = true;
          skip.add(pick.stageId);
          return "again";
        }
        notOpen = false;
        if (r === "held") {
          held.add(difficulty, pick.stageId);
          return "again";
        }
        if (r !== "skip" && r.won === true) won.add(pick.stageId);
        else {
          // The lost stage is a line of the log already: status only.
          if (r !== "skip") ctx.status(t("keyLeg.ccLost", { stage: label(difficulty, pick) }));
          if (r !== "skip" && r.won === false)
            await ctx.loseStage(step.k, difficulty, pick.stageId);
          skip.add(pick.stageId);
        }
        return "again";
      });
      if (turn === "next") break;
      if (turn !== "again") return turn;
    }
  }
  return held.stopped ? "you" : "done";
}

// ─── Grim Forest ────────────────────────────────────────────────────────

/** Where the forest leg's time goes, step by step (long waits
 *  between forest fights and opened parts): each mark logs the
 *  time since the last one. Dev builds only (`devLap`). */
const forestLap = devLap("forest leg");

/** How long a map that did not read is given before it is read again. */
const MAP_AGAIN_MS = 5_000;

/** A map read the game may be too busy for right after a battle: tried once
 *  more after a pause before a leg gives up on it. */
async function readTwice<T>(read: () => Promise<T | null>): Promise<T | null> {
  const first = await read();
  if (first) return first;
  await sleep(MAP_AGAIN_MS);
  return read();
}

/** A MAP LEG'S TRAIL, in every build (a user's leg
 *  ended without a word, and nothing in his log said where or why): one
 *  line per tap or stage — what was picked and why, and what came of it —
 *  and one for every way a turn ends the difficulty or the leg. Game names
 *  and stage ids only, never an account's ids. */
const legTrail = (leg: "forest" | "city", difficulty: string, line: string) =>
  console.info(`[${leg} turn] ${difficulty}: ${line}`);
const forestTrail = (difficulty: string, line: string) => legTrail("forest", difficulty, line);
const cityTrail = (difficulty: string, line: string) => legTrail("city", difficulty, line);
/** A slot as the trail names it: `EX7 FoggyForestExtraHardZone EmptyStage/Opened`. */
const trailSlot = (s: ForestSlot) =>
  `${forestSlotName(s.slot) ?? s.slot} ${forestZoneOf(s.slot) || "-"} ${forestKindName(s.kind)}/${forestStateName(s)}`;

async function runGrimForest(step: GrimForestStep, ctx: KeyLegCtx): Promise<KeyLegEnding> {
  const { t } = ctx;
  let played = 0;
  // The account's teams as this run knows them: the deck teams are kept in
  // step with the game's decks as they are read, and saved when they move.
  let teams = ctx.data.teams;
  let redrawsLeft = step.redraws;
  const book = await loadStageChampions();
  const sync = async (difficulty: string) => {
    const st = await syncState(ctx, [], [], difficulty);
    const f = st?.grimForest ?? null;
    const next = f ? syncDeckTeamsFrom(teams, f.per, ctx.champById, t) : null;
    if (next) {
      teams = next;
      saveTeamsFromOutside(next);
    }
    return f;
  };
  /** A slot in words, by its name on the game's map (M92) and its kind. */
  const label = (difficulty: string, slot: ForestSlot) =>
    t("keyLeg.gfStageOf", {
      difficulty: difficultyLabel(difficulty),
      slot: forestSlotName(slot.slot) ?? String(slot.slot),
      kind: forestKindLabel(forestKindName(slot.kind)),
    });
  /** The boss row that answers this stage, if one: its enemies hold the boss. */
  const bossRow = (difficulty: string, stageId: number) => {
    const enemies = new Set(decodeStageChampions(book[String(stageId)]).map((e) => e.heroTypeId));
    return (
      (step.bosses[difficulty] ?? []).find((b) => b.typeIds.some((id) => enemies.has(id))) ?? null
    );
  };
  /** `ids` with their leader first (`leadWithAura`): auras by each
   *  champion's own type (an ascension can bring one), skill stats from the
   *  corpus. A read that fails leaves the pick order standing. */
  const leaderFirst = async (ids: number[], order: AuraOrder) => {
    const typeOf = (h: number) => ctx.champById.get(h)?.typeId;
    const types = [...new Set(ids.flatMap((h) => typeOf(h) ?? []))];
    await loadHeroAuras(types).catch(() => {});
    const effects = await api.heroEffects(types).catch(() => ({}) as Record<string, HeroEffects>);
    return leadWithAura(ids, order, (h) => {
      const ty = typeOf(h);
      if (ty == null) return null;
      const hero = ctx.heroOf(ty);
      return {
        auras: auraClausesOf(heroAura(ty)),
        skillStat: effects[String(ty)]?.skillStat ?? null,
        affinity: hero?.affinity ?? null,
        faction: hero?.faction ?? null,
      };
    });
  };
  /** `ids` as the fight plays them: BEST, a plan team's battle plan with
   *  them fielded, or the game's auto. Retries are the leg's, as everywhere. */
  const fieldForest = (
    ids: number[],
    place: FightPlace,
    plan: { id: string; team: Team } | null,
    best: boolean,
    prePlay: PrePlay,
  ): LegTeam | null => {
    if (best) return fieldAt(ctx, gameSquad(ids), place, "best", { prePlay });
    const planned = plan
      ? fieldTeam(
          plan.id,
          {
            ...plan.team,
            order: ids,
            battle: { ...plan.team.battle, place },
          },
          ctx.champById,
          ctx.heroOf,
          t,
        )
      : null;
    if (!planned) return fieldAt(ctx, gameSquad(ids), place, "auto", { prePlay });
    return withoutRetries<LegTeam>({ ...planned, how: { way: "plan", superRaid: false, prePlay } });
  };
  /** A redraw, when one is left to spend; null = none made. */
  const redraw = async (difficulty: string): Promise<number[] | null> => {
    if (redrawsLeft < 1) return null;
    const got = await api.grimForestRedraw(difficulty).catch((e: unknown) => {
      ctx.note(uiMsgFromError(t, e));
      return null;
    });
    if (got) {
      redrawsLeft -= 1;
      ctx.note(t("keyLeg.gfRedrew", { left: redrawsLeft }));
    }
    return got;
  };
  /** Every trait card a squad level-up offers, taken by the leg's stat
   *  order — several levels gained at once offer one each. False = an offer
   *  is still up that the leg could not answer. Cards the game shows no
   *  pop-up for are said once; the leg then answers only offers that are up. */
  const cardsUnshown = new Set<string>();
  const answerCards = async (difficulty: string): Promise<boolean> => {
    const order = step.traits[difficulty] ?? defaultTraitOrder(difficulty);
    // ponytail: one level per win seen live; 10 is room, not a measured cap.
    for (let n = 0; n < 10; n++) {
      const offered = await api
        .grimForestCards(cardsUnshown.has(difficulty) ? undefined : difficulty)
        .catch((e: unknown) => {
          ctx.note(uiMsgFromError(t, e));
          return "none" as const;
        });
      if (offered === "unread") {
        ctx.note(t("keyLeg.gfCardsUnread"));
        return false;
      }
      if (offered === "unshown") {
        cardsUnshown.add(difficulty);
        ctx.note(t("keyLeg.gfCardsWaiting"));
      }
      if (typeof offered === "string") return true;
      const card = bestCard(offered.cards, order);
      if (card == null) {
        ctx.note(t("keyLeg.gfCardUnknown"));
        return false;
      }
      const taken = await api.grimForestTakeCard(card).catch((e: unknown) => {
        ctx.note(uiMsgFromError(t, e));
        return false;
      });
      if (!taken) {
        ctx.note(t("keyLeg.gfCardNotTaken"));
        return false;
      }
      const stats = cardStats(card).map((st) => traitStatName(st, t));
      ctx.note(t("keyLeg.gfCardTaken", { stats: stats.join(" · ") }));
    }
    return false;
  };
  /** Where goblin slot `slot` stands on `difficulty`; null when its tiers
   *  will not read. */
  const goblinOf = async (difficulty: string, slot: number): Promise<GoblinStanding | null> => {
    const name = forestSlotName(slot);
    if (!name) return null;
    const read = await api.grimForestGoblins(difficulty, [name]).catch((e: unknown) => {
      ctx.note(uiMsgFromError(t, e));
      return null;
    });
    return read ? goblinStanding(read, slot) : null;
  };
  /** One tap on the map: a fight is played, anything else just opens.
   *  `fresh` = draw again before this try (the leg's redraw-after rule);
   *  `n` = which try (0 = the first), whose pick order fields the draw. */
  const oneTry = async (
    difficulty: string,
    pick: ForestPick,
    fresh = false,
    n = 0,
  ): Promise<
    "you" | "failed" | "notOpen" | "blocked" | "skip" | "short" | "held" | "opened" | Fought
  > => {
    const what = label(difficulty, pick.slot);
    ctx.now(what, [], pick.slot.stageId);
    const opened = await api.grimForestOpen(difficulty, pick.slot.slot).catch((e: unknown) => {
      ctx.note(uiMsgFromError(t, e));
      return null;
    });
    forestLap("slot tapped");
    if (!opened) return "notOpen";
    if (opened.key !== BACKEND_MSG.OPEN_FOREST_READY) {
      ctx.note(uiMsg(t, opened));
      // The final boss, short of its Grim Crowns: passed, the walk goes on.
      if (opened.key === BACKEND_MSG.OPEN_FOREST_LOCKED) return "skip";
      // Something over the map, not this difficulty: the next would meet it too.
      const over =
        opened.key === BACKEND_MSG.OPEN_FOREST_POPUP ||
        opened.key === BACKEND_MSG.OPEN_FOREST_DECKS;
      return over ? "blocked" : "notOpen";
    }
    if (!isForestFight(pick.slot)) {
      // Opened, and its pop-ups closed, by the tap itself.
      ctx.note(t("keyLeg.gfOpened", { stage: label(difficulty, pick.slot) }));
      return "opened";
    }
    const up = await waitForPicker(ctx);
    forestLap("picker up");
    if (up) return up;
    const place: FightPlace = {
      t: "grimForest",
      difficulty,
      stage: null,
      stageId: pick.slot.stageId,
    };
    // The picker opens with nothing drawn: the draw comes first.
    let drawn = await api.grimForestDraw(difficulty).catch((e: unknown) => {
      ctx.note(uiMsgFromError(t, e));
      return null;
    });
    if (!drawn) return "notOpen";
    if (fresh) drawn = (await redraw(difficulty)) ?? drawn;
    const deck = deckTeam(teams, difficulty);
    const row = pick.slot.stageId == null ? null : bossRow(difficulty, pick.slot.stageId);
    const picks = picksForTry(row?.picks ?? step.picks[difficulty] ?? [], n);
    const roles = ctx.data.teams.forest.roles;
    // A role is the account's, for both difficulties: here it holds only who
    // this difficulty's deck can draw (no deck read yet: all of them).
    const inDeck = (id: number) => !deck || deck.team.order.includes(id);
    const roleChamps = (roleId: string) =>
      (roles.find((r) => r.id === roleId)?.champs ?? []).filter(inDeck);
    // A draw short of a must line is drawn again while the run's redraws
    // last; a line not pinned spends no token
    // (redraws went one after another with no battle between).
    while (drawBelowMust(drawn, fieldSize(place), picks, roleChamps)) {
      const again = await redraw(difficulty);
      if (!again) break;
      drawn = again;
    }
    forestLap("drawn");
    // A must line, still missed after the redraws: this boss waits for a
    // later draw.
    if (drawBelowMust(drawn, fieldSize(place), picks, roleChamps)) {
      ctx.note(t("keyLeg.gfBelowMinimum", { stage: what, must: t("keyLeg.gfMust") }));
      return "short";
    }
    const chosen = pickFromDraw(drawn, deck?.team.order ?? [], fieldSize(place), picks, roleChamps);
    // The leader is clicked first: the fielded champion whose aura comes
    // first in the row's or difficulty's order.
    const {
      ids: picked,
      leader,
      key,
    } = await leaderFirst(chosen, row?.leaders ?? step.leaders[difficulty] ?? defaultAuraOrder());
    const standing = await onPicker(ctx, picked);
    forestLap("fielded");
    // Evidence for a start the game refuses ("restart the application"):
    // what was drawn, what we asked for, what the picker holds. Ids only.
    console.info(
      `[grim forest] stage ${pick.slot.stageId ?? "?"}: drawn ${drawn.join(",")} · picked ${picked.join(",")} · leads ${leader ?? "-"} (${key ?? "no aura"}) · on the picker ${standing.join(",")}`,
    );
    if (!standing.length) {
      ctx.note(t("keyLeg.gfNoTeam", { stage: what }));
      return "skip";
    }
    // A boss row's way and pre-play (BEST or its team), else the
    // difficulty's; none = auto.
    const own = row != null && (row.best || row.planTeamId != null);
    const plan = teamById(teams, own ? row.planTeamId : (step.plans[difficulty] ?? null));
    const fielded = fieldForest(
      standing,
      place,
      plan,
      own ? row.best : step.best.includes(difficulty),
      own ? row.prePlay : (step.prePlay[difficulty] ?? "off"),
    );
    if (!fielded) return "skip";
    // A Golden Goblin is scored by the damage tiers one fight passes, and
    // its result screen reads Defeat whatever they were (SSOT
    // `keyLegs.grimForest._goblinsComment`): its fight ends once the top
    // tier is passed — where the app plays it; the game's Auto plays it
    // out — and the tiers its slot reached say whether it was won. A goblin
    // whose tiers did not read before the fight is still judged by them
    // after it: its result screen says Defeat whatever happened.
    const isGoblin = isForestGoblin(pick.slot);
    const goblin = isGoblin ? await goblinOf(difficulty, pick.slot.slot) : null;
    const team = goblin ? givingUpAtDamage(fielded, goblin.top) : fielded;
    const judge = isGoblin
      ? async () => {
          const now = await goblinOf(difficulty, pick.slot.slot);
          if (!now) return null;
          ctx.note(t("keyLeg.gfGoblinTiers", { stage: what, reached: now.reached, of: now.of }));
          return now.reached >= now.of;
        }
      : undefined;
    ctx.now(what, standing, pick.slot.stageId);
    // The difficulty's gear team on whoever of it fights, a boss row's
    // battle plan notwithstanding (one source).
    const gear = forestGearTeam(step, ctx.data.teams, difficulty)?.team;
    forestLap("ready to play");
    const r = await heldOr(ctx, playOpen(ctx, team, gear, judge, true));
    if (typeof r === "object") played += 1;
    return r;
  };
  /** `oneTry`, and again after a loss, up to the leg's retries; from the
   *  leg's redraw-after loss on, each retry draws afresh. */
  const one = (difficulty: string, pick: ForestPick) =>
    withRetries(ctx, step.retries, label(difficulty, pick.slot), (n) =>
      oneTry(difficulty, pick, step.redrawAfter != null && n >= step.redrawAfter, n),
    );

  // THE WALK (src/grimForest.ts): per difficulty in the leg's order, the
  // map read afresh before every tap. Energy is shared, so running out ends
  // the leg, not just the difficulty.
  // A slot whose gear the background battles held is played once more
  // after they end (`heldStages`).
  const held = heldStages();
  for await (const difficulty of held.walk(ctx, step.difficulties)) {
    const skip = held.skipOf(difficulty);
    /** Stage ids lost on an earlier run today (read once: this run's
     *  losses are passed already); their slots are passed as the map reads. */
    const lostEarlier = await ctx.lostToday(step.k, difficulty);
    let saidLost = false;
    /** The slot opened last turn, and its kind then. */
    let lastOpened: { slot: number; kind: number } | null = null;
    /** The last tap met something over the map; a second time ends the leg. */
    let blocked = false;
    /** The last tap did not open its slot; a second time in a row ends the
     *  difficulty (the map itself is not answering). */
    let notOpen = false;
    /** The locked final boss was said once for this difficulty. */
    let saidLocked = false;
    /** The reason the last tap was logged with; a repeat is not logged again. */
    let why: string | null = null;
    /** Slots left for a later draw (a boss row's minimum missed): passed like
     *  `skip` until a battle is played, then offered again. */
    const waiting = new Set<number>();
    for (;;) {
      await ctx.hold();
      await ctx.between();
      if (ctx.stopped()) {
        forestTrail(difficulty, "ends: stopped");
        return "you";
      }
      const turn = await ctx.screen(async (): Promise<KeyLegEnding | "next" | "again"> => {
        forestLap("between steps");
        // A level-up waits on the map after a win, and may greet the leg.
        if (!(await answerCards(difficulty))) {
          forestTrail(difficulty, "ends: a trait card offer stays up");
          return "failed";
        }
        forestLap("cards answered");
        // Right after a battle the game may still be busy: a map that does
        // not read is read once more before the leg gives up on it.
        const f = await readTwice(() => sync(difficulty));
        forestLap("map read");
        if (!f) {
          ctx.note(t("keyLeg.noMap"));
          forestTrail(difficulty, "ends: the map did not read twice");
          return played ? "done" : "failed";
        }
        if (f.difficulty !== difficulty) {
          ctx.note(t("backend.openForestDifficulty", { difficulty: difficultyLabel(difficulty) }));
          forestTrail(difficulty, `next difficulty: the map shows ${f.difficulty ?? "none"}`);
          return "next";
        }
        const budget = f.energy;
        if (budget < 1) {
          ctx.note(t("keyLeg.gfNoEnergy"));
          forestTrail(difficulty, "ends: no energy");
          return "done";
        }
        // Nothing worth a step in reach: uncover the map, then an empty step
        // where a spawn an open goal waits for is most due (a walked-out
        // part only for an ambush, while the stage goal is short), else the
        // difficulty is done. Each turn
        // says why, once per change of reason.
        const d = difficultyLabel(difficulty);
        const zone = (slot: number) => regionKeyLabel(forestZoneOf(slot));
        // The final boss short of its Grim Crowns is left off the map, read
        // afresh each turn: a crown won on the way opens it again.
        const locked = new Set(lockedBosses(f.slots, f.per[difficulty]?.crowns ?? 0));
        if (locked.size && !saidLocked) {
          ctx.note(t(BACKEND_MSG.OPEN_FOREST_LOCKED, { difficulty: d }));
          saidLocked = true;
        }
        const slots = f.slots.filter((s) => !locked.has(s.slot));
        const lostSlots = slots.filter((s) => s.stageId != null && lostEarlier.has(s.stageId));
        for (const s of lostSlots) skip.add(s.slot);
        if (lostSlots.length && !saidLost) {
          ctx.note(t("keyLeg.lostToday", { n: lostSlots.length }));
          saidLost = true;
        }
        let pick = nextForestSlot(slots, budget, skip);
        /** Which rule picked the tap, for the trail. */
        let rule = "stage";
        let reason: string | null =
          pick && pick.steps > 1
            ? t("keyLeg.gfWhyToward", { stage: label(difficulty, pick.target) })
            : null;
        if (!pick) {
          pick = nextExploreStep(slots, budget, skip);
          rule = "explore";
          if (pick)
            reason = t("keyLeg.gfWhyExplore", { difficulty: d, zone: zone(pick.slot.slot) });
        }
        if (!pick) {
          pick = nextSpawnStep(
            slots.filter((s) => !skip.has(s.slot)),
            budget,
            wantedSpawns(difficulty, f.slots, f.per[difficulty], f.charmGoal),
            f.per[difficulty]?.spawns ?? [],
          );
          rule = "spawn";
          if (pick) reason = t("keyLeg.gfWhySpawn", { difficulty: d, zone: zone(pick.slot.slot) });
        }
        if (!pick) {
          if (waiting.size)
            ctx.note(t("keyLeg.gfNoBossLeft", { difficulty: d, must: t("keyLeg.gfMust") }));
          // Short of the stage goal with no step left for an ambush: say so,
          // not that the difficulty is done.
          const stages = stageGoalOf(difficulty, f.slots);
          ctx.note(
            stages && stages.passed < stages.goal
              ? t("keyLeg.gfShort", { difficulty: d, passed: stages.passed, goal: stages.goal })
              : t("keyLeg.gfDone", { difficulty: d }),
          );
          // What the walk could start from: every opened slot, skipped or not.
          const open = slots.filter((s) => isForestOpened(s));
          forestTrail(
            difficulty,
            `next difficulty: nothing in reach (energy ${budget}, ${skip.size} passed this run; opened: ${open.map((s) => `${trailSlot(s)}${skip.has(s.slot) ? " passed" : ""}`).join(", ") || "none"})`,
          );
          return "next";
        }
        // A slot opened last turn and offered again as the same kind did
        // not open: passed, not tapped forever. One that changed kind is a
        // spawn on the step just taken.
        if (pick.slot.slot === lastOpened?.slot && pick.slot.kind === lastOpened.kind) {
          forestTrail(difficulty, `passed: ${trailSlot(pick.slot)} did not open last turn`);
          skip.add(pick.slot.slot);
          return "again";
        }
        if (reason && reason !== why) ctx.note(reason);
        why = reason;
        forestLap("step picked");
        forestTrail(
          difficulty,
          `tap ${trailSlot(pick.slot)} → ${trailSlot(pick.target)}, ${pick.steps} step(s), by ${rule}, energy ${budget}`,
        );
        const r = await one(difficulty, pick);
        const came = typeof r === "object" ? foughtWord(r) : r;
        forestTrail(difficulty, `tap ${forestSlotName(pick.slot.slot) ?? pick.slot.slot}: ${came}`);
        forestLap(`step played (${came})`);
        lastOpened = r === "opened" ? { slot: pick.slot.slot, kind: pick.slot.kind } : null;
        if (r === "you" || r === "failed") return r;
        // A level-up raised by the tap is answered on the next turn; what
        // stays up after that is not the leg's to close.
        if (r === "blocked") {
          if (blocked) {
            forestTrail(difficulty, "ends: blocked twice");
            return "failed";
          }
          blocked = true;
          return "again";
        }
        blocked = false;
        // A slot that would not open is passed, not the whole difficulty;
        // two in a row and the map is not answering.
        if (r === "notOpen") {
          if (notOpen) {
            forestTrail(difficulty, "next difficulty: two taps in a row did not open");
            return "next";
          }
          notOpen = true;
          skip.add(pick.slot.slot);
          return "again";
        }
        notOpen = false;
        if (r === "opened") return "again";
        if (r === "short") {
          waiting.add(pick.slot.slot);
          skip.add(pick.slot.slot);
          return "again";
        }
        if (typeof r === "object") {
          for (const w of waiting) skip.delete(w);
          waiting.clear();
        }
        if (r === "held") {
          held.add(difficulty, pick.slot.slot);
          return "again";
        }
        if (r === "skip" || r.won !== true) {
          if (r !== "skip")
            ctx.note(
              t("keyLeg.ccLost", {
                stage: label(difficulty, pick.slot),
              }),
            );
          // A Golden Goblin short of its top tier is lost like any fight:
          // the energy goes to what can be won.
          if (r !== "skip" && r.won === false && pick.slot.stageId != null)
            await ctx.loseStage(step.k, difficulty, pick.slot.stageId);
          skip.add(pick.slot.slot);
        }
        return "again";
      });
      if (turn === "next") break;
      if (turn !== "again") return turn;
    }
  }
  return held.stopped ? "you" : "done";
}

/** Plays one key leg to its end. */
export function runKeyLeg(step: KeyStep, ctx: KeyLegCtx): Promise<KeyLegEnding> {
  switch (step.k) {
    case "clanBoss":
      return runClanBoss(step, ctx);
    case "factionWars":
      return runFactionWars(step, ctx);
    case "doomTower":
      return runDoomTower(step, ctx);
    case "cursedCity":
      return runCursedCity(step, ctx);
    case "grimForest":
      return runGrimForest(step, ctx);
    case "ironTwins":
      return runIronTwins(step, ctx);
    case "liveArena":
      // A session keeps the screen until it ends, beside a run too: the run's
      // leg starting its next run would pull the game out of a match.
      // ponytail: whole session, not per match — the run's next start waits.
      return ctx.screen(() => runLiveArena(step, ctx));
  }
}

/** The place whose gate says whether a key leg can play at all (its level,
 *  a clan for the clan boss) — any place of its kind will do. */
export function keyLegGatePlace(step: KeyStep): FightPlace | null {
  switch (step.k) {
    case "clanBoss":
      return {
        t: "clanBoss",
        boss: LEG_BOSS,
        difficulty: step.finish[0] ?? step.spare[0] ?? clanBossDifficulties(LEG_BOSS)[0] ?? "",
        stageId: null,
      };
    case "factionWars": {
      const r = step.rows[0];
      return r
        ? placeOfPick({ region: r.region, difficulty: r.difficulty, stage: 1, stageId: null })
        : null;
    }
    case "doomTower":
      return {
        t: "doomTower",
        difficulty: step.difficulties[0] ?? DT_NORMAL,
        floor: 1,
        stageId: null,
      };
    case "cursedCity": {
      const region = cityDistricts()[0];
      const difficulty = step.difficulties[0] ?? DT_HARD;
      return region
        ? placeOfPick({
            region,
            difficulty,
            stage: 1,
            stageId: ladderIds(region, difficulty)[0] ?? null,
          })
        : null;
    }
    case "grimForest":
      return {
        t: "grimForest",
        difficulty: step.difficulties[0] ?? DT_HARD,
        stage: null,
        stageId: null,
      };
    case "liveArena":
      return { t: "liveArena" };
    case "ironTwins": {
      const region = step.rows[0]?.region;
      return region ? twinsFight(region) : null;
    }
  }
}

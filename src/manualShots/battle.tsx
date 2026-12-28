/**
 * The Battle page's cards as its manual shows them (`pageManual.tsx`): the
 * real components, fed a made-up team and battle. Nothing here is wired to
 * anything — the manual draws them inert.
 */
import { useMemo, useState, type ReactNode } from "react";
import MenuList from "@mui/material/MenuList";
import Paper from "@mui/material/Paper";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import { IDLE_SEARCH } from "../aheadGuard";
import { AheadSearchFields } from "../aheadSearchFields";
import type { BattleEffect, BattleSkill, BattleUnit, FightPlace, HistoryEntry } from "../api";
import { BattleStats } from "../battleStats";
import { ChampRow, IncomingList, type IncomingDmg } from "../champCard";
import { ChampFace } from "../champFaceParts";
import { placeLabel } from "../fightPlace";
import { GameIcon } from "../icons";
import { useT } from "../i18n";
import { useMoveFilter } from "../moveFilter";
import { MoveList } from "../moveList";
import { MovesCard, type MovesCardProps } from "../movesCard";
import { paceSeries } from "../pace";
import type { ManualShot } from "../pageManual";
import { PaceGraph } from "../paceGraph";
import { fightEnding } from "../playAheadText";
import { AHEAD_SEARCH_OFF, newTeamBattle, type AheadSearch, type FieldedTeam } from "../plans";
import {
  FightNav,
  FightPick,
  GiveUpRow,
  PlayTargetRows,
  playWayRows,
  RecordCard,
  RunCard,
} from "../runConsole";
import { ONE_BATTLE, type BattleRun, type RunStep, type TryStat } from "../state";
import { CONTROLS } from "../theme";
import { useHeroRows } from "./champions";
import { noop } from "./example";

/** Champions the game ships portraits for, on no account. */
const TEAM = [1510, 1500, 1490, 1480, 820];
const ENEMIES = [40, 1330];

/** The place that offers every battle mode. */
const EVERY_MODE: FightPlace = {
  t: "clanBoss",
  boss: "demonLord",
  difficulty: "UltraNightmare",
  stageId: null,
};
/** A dungeon: it has the Super raid switch. */
const DUNGEON: FightPlace = {
  t: "dungeon",
  region: "dragon",
  difficulty: "",
  stage: 20,
  stageId: null,
};

/** A team of five with a battle plan. */
function useExampleTeam(place: FightPlace): FieldedTeam {
  const t = useT();
  return {
    ...newTeamBattle(),
    id: "manual",
    name: t("manual.shot.team"),
    place,
    plan: [{ kind: "auto", id: "a1" }],
    slots: TEAM.map((type_id) => ({ type_id, name: "" })),
    bench: [],
    absent: [],
  };
}

type RunProps = Parameters<typeof RunCard>[0];

function Run({ place = DUNGEON, ...props }: Partial<RunProps> & { place?: FightPlace }) {
  const team = useExampleTeam(place);
  return (
    <RunCard
      team={team}
      pickerOpen
      busy={false}
      onPlay={noop}
      onFinish={noop}
      onStop={noop}
      {...props}
    />
  );
}

/** Ready to play, with both buttons that show only when they have work. */
export const RUN_SHOT: ManualShot = {
  width: CONTROLS.battleRail,
  Shot: () => (
    <Run
      onPickTeam={noop}
      pickerDiffers
      onFieldHere={noop}
      equip={{ count: 2, blocker: null, onEquip: noop }}
    />
  ),
};

/** The card with a menu open under its press. */
function WithMenu({ children, ...run }: Parameters<typeof Run>[0] & { children: ReactNode }) {
  return (
    <Stack spacing={CONTROLS.gap.wrap}>
      <Run {...run} />
      <Paper variant="outlined">
        <MenuList dense>{children}</MenuList>
      </Paper>
    </Stack>
  );
}

function Targets() {
  const t = useT();
  return (
    <WithMenu>
      <PlayTargetRows
        here={{ detail: t("battleRun.playHereDetail"), onClick: noop }}
        there={{
          detail: t("battleRun.playAtPlaceDetail", { place: placeLabel(t, DUNGEON) }),
          onClick: noop,
        }}
      />
    </WithMenu>
  );
}

/** The arrow's two ways to start. */
export const TARGETS_SHOT: ManualShot = { width: CONTROLS.battleRail, Shot: Targets };

function Ways() {
  const t = useT();
  return (
    <WithMenu place={EVERY_MODE}>
      {playWayRows(t, {
        place: EVERY_MODE,
        search: SEARCH,
        pick: { way: "plan", prePlay: "on" },
        onPick: noop,
      })}
    </WithMenu>
  );
}

/** The arrow's battle modes: the ones this place offers. */
export const WAYS_SHOT: ManualShot = { width: CONTROLS.battleRail, Shot: Ways };

const SEARCH: AheadSearch = { ...AHEAD_SEARCH_OFF, turns: 8, from: 1, notBefore: 20 };

/** The search settings, as the battle plan's "Better skill casts" tab shows them. */
export const SEARCH_SHOT: ManualShot = {
  width: CONTROLS.battleRail,
  Shot: () => (
    <Paper variant="outlined" sx={{ p: CONTROLS.pad.box }}>
      <AheadSearchFields value={SEARCH} onChange={noop} slots={[]} />
    </Paper>
  ),
};

/** A battle the app plays. */
export const PLAYING_SHOT: ManualShot = {
  width: CONTROLS.battleRail,
  Shot: () => <Run busy pause={{ on: false, onToggle: noop }} />,
};

/** The same, paused. */
export const PAUSED_SHOT: ManualShot = {
  width: CONTROLS.battleRail,
  Shot: () => <Run busy pause={{ on: true, onToggle: noop }} />,
};

/** A battle played by hand, with the arrow's list open. */
export const HAND_SHOT: ManualShot = {
  width: CONTROLS.battleRail,
  Shot: () => (
    <WithMenu
      onPickTeam={noop}
      onGiveUp={noop}
      liveFight={{
        place: DUNGEON,
        onStop: noop,
        board: TEAM.map((typeId) => ({ typeId, name: null })),
        onAutoOff: noop,
      }}
    >
      <GiveUpRow onClick={noop} />
    </WithMenu>
  ),
};

// ---------------------------------------------------------------------------
// The Record card
// ---------------------------------------------------------------------------

const MINUTE = 60_000;

/** A made-up try: given up on `turn`, or played out. */
function tryOf(ago: number, turn: number, damage: number, gaveUp: boolean): TryStat {
  return {
    endedMs: ago,
    found: !gaveUp,
    playedTo: gaveUp ? null : turn,
    answer: gaveUp ? "retry" : "accept",
    answerRule: null,
    early: null,
    reads: null,
    trialState: null,
    gaveUp,
    ahead: gaveUp,
    turn,
    trials: null,
    turns: turn,
    damage,
    by: { k: "none" },
    ms: 40_000 + turn * 500,
  };
}

/** A pre-playing run in its fourth try, doing `step` now. */
function useExampleRun(step: (nowMs: number) => RunStep): BattleRun {
  const team = { ...useExampleTeam(DUNGEON), search: SEARCH };
  const [nowMs] = useState(() => Date.now());
  return {
    teamId: team.id,
    team,
    note: "",
    attempt: 4,
    decisions: {},
    done: false,
    options: { ...ONE_BATTLE, how: { way: "plan", superRaid: false, prePlay: "search" } },
    battle: 1,
    results: [],
    startedMs: nowMs - 9 * MINUTE,
    endedMs: null,
    endReason: null,
    limit: null,
    cost: null,
    unaccepted: false,
    step: step(nowMs),
    tryStartedMs: nowMs - MINUTE,
    tries: [
      tryOf(nowMs - 7 * MINUTE, 64, 18_400_000, true),
      tryOf(nowMs - 4 * MINUTE, 92, 26_100_000, true),
      tryOf(nowMs - 2 * MINUTE, 118, 33_700_000, false),
    ],
    lastTry: null,
  };
}

function Searching() {
  const run = useExampleRun((nowMs) => ({
    ...IDLE_SEARCH,
    k: "searching",
    plan: 26_100_000,
    best: 31_800_000,
    bestTurn: 110,
    since: nowMs - MINUTE,
    points: 5,
    total: 8,
    reach: 8,
    near: 1,
    turn: 84,
    back: 5,
    phase: "trying",
    cast: 2,
    casts: 6,
    plays: 41,
    found: 3,
    foundAt: nowMs - MINUTE / 2,
    at: 97,
    beat: nowMs,
  }));
  return (
    <Stack spacing={CONTROLS.gap.section}>
      <Run busy pause={{ on: false, onToggle: noop }} onPlayBest={noop} />
      <RecordCard run={run} running paused={false} />
    </Stack>
  );
}

/** A team that retries, while pre-play looks for better skill casts. */
export const RECORD_SHOT: ManualShot = { width: CONTROLS.battleRail, Shot: Searching };

// ---------------------------------------------------------------------------
// The top bar and the Turns card
// ---------------------------------------------------------------------------

/** The top bar's battle buttons, following a running battle. */
function Live() {
  const t = useT();
  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
      <FightNav live onLive={noop} onOlder={noop} />
      <FightPick name={t("fightPlace.arena")} onOpen={noop} />
    </Stack>
  );
}

export const LIVE_SHOT: ManualShot = { width: CONTROLS.fieldW.fight + 160, Shot: Live };

// ---------------------------------------------------------------------------
// The champion card: counters, destroyed and raised stats
// ---------------------------------------------------------------------------

/** A granted skill whose count a relic keeps (the game's own id; it has no
 *  name of its own, so the card holds it for its counter). */
const RELIC_SKILL = 600_040;
const STATS = {
  Health: 66_000,
  Attack: 3_200,
  Defence: 3_900,
  Speed: 118,
  Resistance: 240,
  Accuracy: 260,
};
const BASE = {
  Health: 60_000,
  Attack: 3_200,
  Defence: 5_200,
  Speed: 118,
  Resistance: 240,
  Accuracy: 260,
};

/** Ten buffs and three debuffs: the game holds at most ten of each. */
const EFFECTS: BattleEffect[] = Array.from({ length: 13 }, (_, k) => ({
  name: null,
  kind: null,
  icon: ["StatusIncreaseAttack", "StatusIncreaseDefence", "ContinuousHeal", "StatusReduceSpeed"][
    k % 4
  ]!,
  category: k % 4 === 3 ? "Debuff" : "Buff",
  type_id: 1 + (k % 4),
  turn_left: 1 + (k % 3),
  lifetime: 3,
  producer_id: 1,
  skill_type_id: 0,
  shield_value: null,
  ignore_def_value: null,
  counter: null,
  initial_counter: null,
}));

function CardShot() {
  const t = useT();
  const heroOf = useHeroRows();
  // Her first three skills, by the game's own ids; the card names them itself.
  const kit = [15_101, 15_102, 15_103].map((type_id) => ({ name: null, type_id }));
  const skill = (s: { name: string | null; type_id: number }, i: number): BattleSkill => ({
    name: s.name,
    type_id: s.type_id,
    cooldown: 0,
    max_cooldown: 0,
    level: 6,
    rank: 1,
    priority: 0,
    is_starter: i === 0,
    disabled: false,
  });
  const skills = [...kit.map(skill), skill({ name: null, type_id: RELIC_SKILL }, kit.length)];
  const unit: BattleUnit = {
    ...unitOf(TEAM[0]!, 0),
    name: heroOf(TEAM[0]!)?.name ?? null,
    hp: 51_000,
    stats: STATS,
    base_stats: BASE,
    skills,
    kit_skill_ids: kit.map((s) => s.type_id),
    effects: EFFECTS,
    skill_counters: [
      { skill_type_id: kit[1]!.type_id, value: 6, limit: 9, fires: true },
      { skill_type_id: kit[2]!.type_id, value: 9, limit: 9, fires: true },
      { skill_type_id: RELIC_SKILL, value: 3, limit: 10, fires: false },
    ],
    lost_stats: [
      {
        stat: "Defence",
        points: 1_300,
        percent: 25,
        sources: [
          { owner_id: THEIRS, id: 9, skill_type_id: kit[0]!.type_id, limit: 0.3, flat: false },
        ],
      },
    ],
    grown_stats: [
      {
        stat: "Health",
        points: 6_000,
        percent: 10,
        sources: [
          {
            skill_type_id: kit[1]!.type_id,
            value: 2,
            limit: 10,
            per: 0.05,
            ceiling: 0.5,
            flat: false,
          },
        ],
      },
    ],
  };
  const snapshot = {
    in_battle: true,
    current_round: 3,
    current_turn: 9,
    active_hero_id: -1,
    active_hero_owner_id: 0,
    teams: [{ index: 0, is_player: true, units: [unit] }],
  };
  return (
    <ChampRow
      unit={unit}
      selected={false}
      pinned={false}
      next={false}
      ctx={{ snapshot, plan: null, t }}
      showIncoming={false}
    />
  );
}

/** One board card with a count, a destroyed and a raised stat, and its
 *  buffs and debuffs. */
export const CARDS_SHOT: ManualShot = { width: CONTROLS.fieldW.fight, Shot: CardShot };

const OURS = 1;
const THEIRS = 2;

/** A made-up turn: champion `who` of one side casts skill `slot` (1 to 3) on
 *  `target` of the other. */
function turn(
  index: number,
  ours: boolean,
  who: number,
  slot: number,
  target: number,
  move: { dealt?: number; healed?: number; meter?: number; swept?: boolean } = {},
): HistoryEntry {
  const [mine, other] = ours ? [TEAM, ENEMIES] : [ENEMIES, TEAM];
  const [owner, foe] = ours ? [OURS, THEIRS] : [THEIRS, OURS];
  const onOwn = move.meter != null;
  return {
    index,
    turn: index === 0 ? null : index,
    round: 1,
    actorTypeId: index === 0 ? 0 : mine[who]!,
    actorName: null,
    actorIsPlayer: ours,
    actorId: who + 1,
    actorOwnerId: owner,
    actorTurn: ours ? undefined : Math.ceil(index / 6),
    skillTypeId: index === 0 ? 0 : slot,
    actorKit: [
      [1, null],
      [2, null],
      [3, null],
    ],
    targetName: null,
    targetTypeId: index === 0 || move.swept ? 0 : (onOwn ? mine : other)[target]!,
    skipped: false,
    swept: move.swept,
    deltas: [
      {
        ownerId: onOwn ? owner : foe,
        id: target + 1,
        name: null,
        isPlayer: onOwn === ours,
        damage: move.dealt ?? 0,
        heal: 0,
        turnMeter: move.meter ?? 0,
        byOwnerId: owner,
        byId: who + 1,
      },
    ],
    credits: [{ ownerId: owner, id: who + 1, dealt: move.dealt ?? 0, healed: move.healed ?? 0 }],
    applied: [],
    expired: [],
    deaths: [],
  };
}

const LANDED = [
  turn(0, true, 0, 0, 0),
  turn(1, true, 0, 1, 0, { dealt: 12_400 }),
  turn(2, false, 0, 2, 0, { dealt: 8300, swept: true }),
  turn(3, true, 1, 3, 2, { meter: 15 }),
  turn(4, true, 2, 2, 1, { dealt: 17_900 }),
];
const AHEAD = [
  turn(5, true, 3, 2, 0, { dealt: 21_800 }),
  turn(6, false, 1, 1, 3, { dealt: 6100 }),
  turn(7, true, 4, 1, 1, { dealt: 33_100 }),
];

/** The Turns card over the made-up battle: `by` is who plays the turns
 *  ahead, absent = none are shown. */
function Moves({
  by,
  ...card
}: { by?: "battle.planHeading" | "battle.bestHeading" } & Partial<MovesCardProps>) {
  const t = useT();
  const filter = useMoveFilter("manual:movesFilter", LANDED, null);
  const last = AHEAD[AHEAD.length - 1]!.turn;
  return (
    <MovesCard
      paneLabel={t("battle.movesKeys")}
      rail={{ on: false, onToggle: noop }}
      filter={filter.chip}
      order={{ newestFirst: false, onToggle: noop }}
      stats={{ open: false, onToggle: noop, body: null }}
      graph={{ open: false, onToggle: noop, body: null }}
      ahead={{ each: { on: false, set: noop }, busy: null, onPlay: noop }}
      {...card}
    >
      {"children" in card ? (
        card.children
      ) : (
        <MoveList
          entries={LANDED}
          current={4}
          onPick={noop}
          decisions={{ 4: { kind: "nothingFired", fired: false } }}
          playedAhead={
            by && {
              label: t(by),
              entries: AHEAD,
              outcome: fightEnding(t, true, last),
              again: { label: t("battle.previewAgain"), onClick: noop },
              clear: { label: t("battle.previewClear"), onClick: noop },
              end: {
                text: t("battle.endWon", { turn: last ?? 0 }),
                color: "success.main",
                turn: last,
                picked: false,
                line: "",
                onPick: noop,
              },
            }
          }
        />
      )}
    </MovesCard>
  );
}

/** Turns that landed, the last one left to Auto. */
export const MOVES_SHOT: ManualShot = { width: CONTROLS.moves.w, Shot: () => <Moves /> };

/** Pre-played turns under them. */
export const AHEAD_SHOT: ManualShot = {
  width: CONTROLS.moves.w,
  Shot: () => <Moves by="battle.planHeading" />,
};

/** Waiting for the next turn, to pre-play again. */
export const ARMED_SHOT: ManualShot = {
  width: CONTROLS.moves.w,
  Shot: () => <Moves ahead={{ each: { on: true, set: noop }, busy: null, onPlay: noop }} />,
};

const best = (on: boolean): MovesCardProps["best"] => ({
  on,
  detail: "",
  onClick: noop,
  aims: { title: "", rows: [] },
});

/** Best move off, and playing. */
export const BEST_SHOT: ManualShot = {
  width: CONTROLS.moves.w,
  Shot: () => (
    <Stack spacing={CONTROLS.gap.section}>
      <Moves best={best(false)}>{null}</Moves>
      <Moves best={best(true)} by="battle.bestHeading" />
    </Stack>
  ),
};

// ---------------------------------------------------------------------------
// Stats, graph and damage
// ---------------------------------------------------------------------------

/** One of our champions as a battle holds it, with nothing but a face. */
const unitOf = (type_id: number, at: number): BattleUnit => ({
  slot: at,
  id: at + 1,
  name: null,
  short_name: null,
  type_id,
  level: 60,
  grade: 6,
  ascension: 6,
  owner_id: OURS,
  hp: 1,
  damage_taken: 0,
  turn_meter: 0,
  turn_count: 0,
  stats: {},
  base_stats: {},
  skills: [],
  status: [],
  effects: [],
  relic_type: 0,
  empower_level: 0,
  blessing_id: 0,
  kit_skill_ids: [],
});
const UNITS = TEAM.map(unitOf);

function Stats() {
  const heroOf = useHeroRows();
  const units = UNITS.map((u) => ({ ...u, name: heroOf(u.type_id)?.name ?? null }));
  return (
    <Moves
      stats={{
        open: true,
        onToggle: noop,
        body: (
          <BattleStats
            stateKey="manual"
            playing={false}
            units={units}
            history={LANDED}
            ahead={AHEAD}
            trials={null}
            trialsAhead={null}
            timeline={[]}
          />
        ),
      }}
    >
      {null}
    </Moves>
  );
}

/** The battle's stats, the pre-played turns added. */
export const STATS_SHOT: ManualShot = { width: CONTROLS.moves.w, Shot: Stats };

/** A made-up Hydra battle: every champion acts once per boss turn and
 *  the boss closes the round. `rounds` of them, harder hits as it goes on. */
function bossBattle(rounds: number): HistoryEntry[] {
  return Array.from({ length: rounds * (TEAM.length + 1) }, (_, i) => {
    const who = i % (TEAM.length + 1);
    const n = i + 1;
    return who === TEAM.length
      ? turn(n, false, 0, 1, 0, { dealt: 9000 })
      : turn(n, true, who, 1, 0, { dealt: 90_000 + ((n * 37) % 60) * 1500 + n * 250 });
  });
}
const BOSS_KEY = `${THEIRS}:1`;
const CHAMPS = TEAM.map((_, i) => ({ key: `${OURS}:${i + 1}`, name: "" }));
const KEYS = CHAMPS.map((c) => c.key);
const PLAYED = paceSeries(bossBattle(70), KEYS, BOSS_KEY);
const PREPLAYED = paceSeries(bossBattle(95), KEYS, BOSS_KEY);

/** A Hydra battle, with the turns pre-played and the guess after them. */
export const GRAPH_SHOT: ManualShot = {
  width: CONTROLS.moves.w,
  Shot: () => (
    <Moves
      graph={{
        open: true,
        onToggle: noop,
        body: (
          <Box sx={CONTROLS.manual.graphRoom}>
            <PaceGraph
              stateKey="manual"
              series={PLAYED}
              played={PREPLAYED}
              champs={CHAMPS}
              stageId={null}
              height={CONTROLS.moves.graphH}
              kind="hydra"
              allCap={1000}
              onPopOut={noop}
            />
          </Box>
        ),
      }}
    >
      {null}
    </Moves>
  ),
};

const ESTIMATE: IncomingDmg[] = [
  { label: "A1", min: 8200, max: 21_400, partial: false, title: "" },
  { label: "A2", min: 14_900, max: 38_700, partial: false, title: "" },
  { label: "A3", min: 19_300, max: 50_100, partial: true, title: "" },
];

/** An enemy's portrait with the list its hover opens. */
function Damage() {
  const list = useMemo(() => <IncomingList incoming={ESTIMATE} />, []);
  return (
    <Stack direction="row" spacing={CONTROLS.gap.section} sx={{ alignItems: "flex-start" }}>
      <ChampFace
        champ={{ typeId: ENEMIES[0]! }}
        name=""
        source={{ k: "noCard", why: "silent" }}
        menu={false}
      >
        <GameIcon kind="hero" id={ENEMIES[0]!} size={CONTROLS.avatar.card} round fallback="" />
      </ChampFace>
      <Paper variant="outlined" sx={{ p: CONTROLS.pad.box, flex: 1 }}>
        {list}
      </Paper>
    </Stack>
  );
}

export const DAMAGE_SHOT: ManualShot = { width: CONTROLS.moves.wRail + 60, Shot: Damage };

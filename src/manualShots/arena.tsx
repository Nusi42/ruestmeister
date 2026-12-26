import {
  DEFAULT_ARENA_META_CHANGED_ON,
  DEFAULT_ARENA_META_SHARE_PCT,
  DEFAULT_ARENA_REGEAR_PCT,
} from "../appConsts";
/**
 * The Arena stats page's cards as its manual shows them (`pageManual.tsx`):
 * the real components, all fed ONE made-up arena log. Its champions are kinds
 * of the game, so they have portraits and names. The battles, the enemies and
 * the teams are invented here. Nothing is wired to anything.
 */
import { useMemo, type ReactNode } from "react";
import Box from "@mui/material/Box";
import MenuList from "@mui/material/MenuList";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { LiveDraftSide, LiveDraftStep } from "../api";
import {
  emptyArenaLog,
  type ArenaBattle,
  type ArenaFight,
  type ArenaLog,
  type DefenceBattle,
  type DraftLog,
  type UnitBuild,
} from "../arenaLog";
import {
  bouts,
  comps,
  record,
  teamChamps,
  teamRows,
  theirStrongest,
  type Period,
} from "../arenaStats";
import { Card, MenuRow, useNowMs } from "../components";
import { useT, type TranslateFn } from "../i18n";
import { leftOutRow } from "../liveBanMenu";
import { MenuIcon } from "../menuIcons";
import type { UnitSummary } from "../moveList";
import { useAccount } from "../optimizer/useAccount";
import type { ManualShot } from "../pageManual";
import {
  ArenaTabs,
  AvoidedTab,
  AvoidRow,
  BattleDetail,
  BattleListCard,
  ChampOutGlyph,
  CompsCard,
  DefenceTab,
  MatchupsTab,
  StrongCard,
  TeamsToBuild,
  TotalsCard,
  YourTeamsCard,
} from "../pages/ArenaPage";
import {
  ChampionsTab,
  DaysCard,
  DuosCard,
  MetAgainCard,
  mostPlayed,
  pageScope,
  SeasonCard,
  SplitsCard,
  StandingsCard,
  TeamsPlayedCard,
} from "../pages/arenaRecord";
import { ArenaLearnCard } from "../pages/SettingsPage";
import { games, standings, type BookKind } from "../recordBook";
import { CONTROLS, ROW_REVEAL_CLASS } from "../theme";
import { DAY_MS, HOUR_MS } from "../timeUnits";
import { noop } from "./example";

/** Our three teams and the enemy teams they meet: type ids of the game. */
const OUR_TEAMS = [
  [3560, 4420, 4750, 4630],
  [4760, 4710, 6740, 3170],
  [3560, 4420, 4750, 6200],
];
const THEIR_TEAMS = [
  [960, 6200, 4710, 3560],
  [4760, 6740, 4420, 2160],
  [3670, 4630, 960, 6640],
  [6200, 4750, 3560, 6550],
];
/** Which team each of the eleven enemies fields, and which of ours plays. */
const ENEMY_TEAM = [0, 1, 0, 2, 1, 3, 0, 2, 1, 0, 3];
const PLAYS = [0, 0, 1, 0, 2, 1];
const ENEMY_ID = 100;
/** Set kinds that carry an effect, two to tell builds apart by. */
const SET_A = 48;
const SET_B = 47;

const spread = (seed: number, from: number, to: number) =>
  from + ((seed * 7919) % 1000) * ((to - from) / 1000);

function unit(typeId: number, ally: boolean, slot: number, seed: number, won: boolean) {
  const s = seed * 8 + slot + (ally ? 0 : 4);
  const strong = ally === won;
  const u: UnitSummary = {
    typeId,
    ally,
    dealt: Math.round(spread(s, 20_000, slot === 3 ? 310_000 : 90_000) * (strong ? 1.3 : 0.8)),
    taken: Math.round(spread(s + 3, 30_000, 120_000)),
    healed: slot === 2 ? Math.round(spread(s + 5, 20_000, 80_000)) : 0,
    tried: 4 + (s % 5),
    landed: 2 + (s % 3),
    resisted: s % 4,
    turns: 4 + (s % 4),
    kills: strong ? (slot === 3 ? 2 : s % 2) : 0,
    // Now and then one champion wins it alone.
    died: !strong || (seed % 5 === 2 ? slot !== 3 : s % 5 === 0),
    buffs: slot < 2 ? 3 : 0,
    skills: [{ slot: "A1", name: null, casts: 4, dealt: 12_000, healed: 0, tried: 2, landed: 1 }],
  };
  return u;
}

function build(typeId: number, ally: boolean, slot: number, seed: number): UnitBuild {
  const s = seed * 4 + slot;
  return {
    typeId,
    ally,
    heroId: 0,
    stats: {
      maxHp: Math.round(spread(s, 42_000, 68_000)),
      attack: slot === 3 ? 4_300 : 1_500,
      defence: Math.round(spread(s + 1, 2_600, 4_200)),
      speed: Math.round(spread(s + 2, 0, 22)) + [318, 262, 244, 231][slot]!,
      accuracy: [95, 340, 120, 250][slot]!,
      resistance: [210, 180, 390, 120][slot]!,
      critChance: slot === 3 ? 1 : 0.3,
      critDamage: slot === 3 ? 2.6 : 0.7,
    },
    sets: { [(seed + slot) % 3 ? SET_A : SET_B]: 4 },
    setSkills: [],
    pieces: [],
    masteries: [],
    level: 60,
    grade: 6,
    empower: 0,
    blessing: 0,
    blessingGrade: 0,
    relic: 0,
    relicRank: 0,
    relicLevel: 0,
    aura: {},
  };
}

function fight(ours: number[], theirs: number[], seed: number, won: boolean): ArenaFight {
  return {
    key: "",
    turns: 22 + (seed % 17),
    quick: false,
    units: [
      ...ours.map((c, k) => unit(c, true, k, seed, won)),
      ...theirs.map((c, k) => unit(c, false, k, seed, won)),
    ],
    builds: [
      ...ours.map((c, k) => build(c, true, k, seed)),
      ...theirs.map((c, k) => build(c, false, k, seed)),
    ],
  };
}

/** The classic battles: newest last, one or two a day. */
function classicBattle(t: TranslateFn, i: number, atMs: number): ArenaBattle {
  const team = PLAYS[i % PLAYS.length]!;
  const enemy = i % ENEMY_TEAM.length;
  const comp = ENEMY_TEAM[enemy]!;
  // The first enemy team beats our first team most of the time.
  const won = comp === 0 && team === 0 ? i % 4 === 0 : (i * 5) % 7 !== 3;
  const ours = OUR_TEAMS[team]!;
  const theirs = THEIR_TEAMS[comp]!;
  return {
    id: `classic-${i}`,
    kind: "classic",
    atMs,
    enemyId: ENEMY_ID + enemy,
    enemyName: t("manual.arena.shot.enemy", { n: enemy + 1 }),
    enemyTeams: [theirs],
    enemyPower: 182_000 + enemy * 4_300,
    enemyAccountPower: 4_100_000 + enemy * 210_000,
    teams: [{ id: team + 1, name: t("manual.arena.shot.team", { n: team + 1 }), champs: ours }],
    myPower: 190_000,
    won,
    points: won ? 11 + (i % 5) : -(8 + (i % 4)),
    rounds: [won],
    chance: won ? 0.6 + (i % 5) * 0.06 : 0.45 + (i % 4) * 0.06,
    why: null,
    how: "auto",
    fights: [fight(ours, theirs, i, won)],
    picked: [],
    draft: null,
  };
}

const side = (points: number): LiveDraftSide => ({
  userId: null,
  name: null,
  level: null,
  points,
  seasonPoints: null,
  clan: null,
  firstPlaces: null,
  firstPlacesSeason: null,
  accountPower: null,
  wins: null,
  losses: null,
  seasonWins: null,
  seasonLosses: null,
});

/** A Live Arena battle: five picks a side, a ban and a leader each. */
function liveBattle(t: TranslateFn, i: number, atMs: number): ArenaBattle {
  const won = (i * 3) % 5 !== 1;
  const ours = [...OUR_TEAMS[0]!, 6200];
  const theirs = [...THEIR_TEAMS[i % THEIR_TEAMS.length]!, 4260];
  const noFight = i === 4;
  let at = 0;
  const step = (
    kind: LiveDraftStep["kind"],
    by: boolean,
    typeId: number,
    took: number,
  ): LiveDraftStep => ({
    kind,
    ours: by,
    heroId: 0,
    typeId,
    atMs: (at += took),
    by: by ? { k: "order", i: 0 } : null,
  });
  const weFirst = i % 2 === 0;
  const picks = ours.flatMap((c, k) => {
    const mine = step("pick", true, c, 6_000 + k * 700);
    const other = step("pick", false, theirs[k]!, 9_000);
    return [mine, other];
  });
  const ourBan = theirs[0]!;
  const theirBan = ours[3]!;
  const draft: DraftLog = {
    teamId: "manual",
    weFirst,
    steps: [
      ...picks,
      step("ban", true, ourBan, 5_000),
      step("ban", false, theirBan, 5_000),
      ...(noFight
        ? []
        : [step("lead", true, i % 3 ? 3560 : 4420, 4_000), step("lead", false, theirs[1]!, 4_000)]),
    ],
    calls: [],
    banned: ourBan,
    leader: null,
    theirBan: null,
    theirLeader: theirs[1]!,
    picksByGame: i === 2 ? 1 : 0,
    us: side(2_400 + i * 15),
    them: side(2_400 + i * 15 + (i % 3 ? 120 : -90)),
    league: null,
    draftMs: at,
    battleMs: (70 + ((i * 97) % 560)) * 1000,
  };
  const fought = (ids: number[], ban: number) => ids.filter((c) => c !== ban);
  return {
    ...classicBattle(t, i, atMs),
    id: `live-${i}`,
    kind: "live",
    enemyTeams: [theirs],
    teams: [{ id: 0, name: t("manual.arena.shot.team", { n: 1 }), champs: ours }],
    won: noFight ? true : won,
    points: won || noFight ? 24 : -18,
    rounds: [],
    chance: null,
    fights: noFight ? [] : [fight(fought(ours, theirBan), fought(theirs, ourBan), i, won)],
    draft,
  };
}

const CLASSIC = 40;
const LIVE = 16;

/** The one example log every shot reads, as of `now`. */
function exampleLog(t: TranslateFn, now: number): ArenaLog {
  const back = (i: number, n: number, step: number) => now - (n - i) * step - HOUR_MS;
  const defence = (i: number, won: boolean): DefenceBattle => ({
    kind: "classic",
    atMs: now - (4 - i) * 9 * HOUR_MS,
    enemyId: ENEMY_ID + i,
    enemyName: t("manual.arena.shot.enemy", { n: i + 1 }),
    attackers: [THEIR_TEAMS[i % THEIR_TEAMS.length]!],
    defence: [OUR_TEAMS[1]!],
    won,
    points: won ? 4 : -9,
    rounds: [won],
  });
  const avoid = (i: number, days: number, losses: number) => ({
    kind: "classic" as const,
    enemyId: ENEMY_ID + i,
    name: t("manual.arena.shot.enemy", { n: i + 1 }),
    teams: [THEIR_TEAMS[ENEMY_TEAM[i]!]!],
    power: 182_000 + i * 4_300,
    lostAtMs: now - days * DAY_MS,
    losses,
    byHand: losses === 0,
  });
  return {
    ...emptyArenaLog(),
    battles: [
      ...Array.from({ length: CLASSIC }, (_, i) =>
        classicBattle(t, i, back(i, CLASSIC, 17 * HOUR_MS)),
      ),
      ...Array.from({ length: LIVE }, (_, i) => liveBattle(t, i, back(i, LIVE, 29 * HOUR_MS))),
    ].sort((a, z) => a.atMs - z.atMs),
    avoided: [avoid(0, 1, 2), avoid(3, 3, 1), avoid(6, 5, 0), avoid(9, 18, 1)],
    gems: [
      { atMs: now - 3 * DAY_MS, gems: 60, kind: "classic" },
      { atMs: now - 2 * DAY_MS, gems: 40, kind: "live" },
    ],
    leftOutBattles: [`classic-${CLASSIC - 2}`],
    defences: [defence(0, true), defence(1, false), defence(2, true)],
  };
}

function useExample() {
  const t = useT();
  const now = useNowMs();
  const { heroOf } = useAccount();
  const log = useMemo(() => exampleLog(t, now), [t, now]);
  return { t, now, heroOf, log };
}

const PERIOD: Period = "days30";

/** A list that ends at the window's bottom on its page stands as tall as it
 *  is in the manual. */
function Whole({ children }: { children: ReactNode }) {
  return (
    <Stack spacing={CONTROLS.gap.section} sx={CONTROLS.manual.whole}>
      {children}
    </Stack>
  );
}

const shot = (width: number, Shot: () => ReactNode): ManualShot => ({
  width,
  Shot: () => (
    <Whole>
      <Shot />
    </Whole>
  ),
});

// ── Record ───────────────────────────────────────────────────────────────

function Tabs() {
  const { log } = useExample();
  return (
    <ArenaTabs
      kind="classic"
      onKind={noop}
      tab="record"
      onTab={noop}
      period={PERIOD}
      onPeriod={noop}
      avoided={log.avoided}
      onCut={noop}
      canCut
    />
  );
}
export const TABS_SHOT = shot(940, Tabs);

function useBook(kind: Exclude<BookKind, "all">) {
  const ex = useExample();
  const { log, now } = ex;
  const gs = useMemo(() => games(log, [kind], 0), [log, kind]);
  return { ...ex, gs, card: { games: gs, scope: pageScope(kind, PERIOD, now), heroOf: ex.heroOf } };
}

function Season() {
  const { gs } = useBook("live");
  return <SeasonCard games={gs} gems={40} lone={standings(gs)[0] ?? null} />;
}
export const SEASON_SHOT = shot(660, Season);

function Standings() {
  const { gs, card } = useBook("classic");
  return <StandingsCard {...card} rows={standings(gs)} />;
}
export const STANDINGS_SHOT = shot(760, Standings);

function Splits() {
  const { gs, heroOf } = useBook("live");
  return <SplitsCard games={gs} heroOf={heroOf} />;
}
export const SPLITS_SHOT = shot(560, Splits);

// ── Champions ────────────────────────────────────────────────────────────

function Champions({ side }: { side: "ours" | "theirs" }) {
  const { log, heroOf } = useExample();
  return <ChampionsTab log={log} kind="classic" period={PERIOD} heroOf={heroOf} side={side} />;
}
export const OURS_SHOT = shot(980, () => <Champions side="ours" />);
export const THEIRS_SHOT = shot(860, () => <Champions side="theirs" />);

/** A right-click menu, as `RowMenu` lists its rows. */
function MenuCard({ heading, children }: { heading: string; children: ReactNode }) {
  return (
    <Card plain title={heading}>
      <MenuList dense>{children}</MenuList>
    </Card>
  );
}

function BanMenu() {
  const t = useT();
  return (
    <MenuCard heading={t("arena.champTitle")}>
      <MenuRow icon={<MenuIcon of="ban" />} label={t("liveBan.ban")} onClick={noop} />
    </MenuCard>
  );
}
export const BAN_SHOT = shot(CONTROLS.battleRail, BanMenu);

// ── Head to head ─────────────────────────────────────────────────────────

function Duos() {
  const { gs, card } = useBook("classic");
  return (
    <>
      <DuosCard {...card} most={mostPlayed(gs)} />
      <DaysCard games={gs} />
    </>
  );
}
export const DUOS_SHOT = shot(580, Duos);

function Met() {
  const { card } = useBook("classic");
  return (
    <>
      <TeamsPlayedCard {...card} />
      <MetAgainCard {...card} />
    </>
  );
}
export const MET_SHOT = shot(760, Met);

// ── Battles ──────────────────────────────────────────────────────────────

function BattleList() {
  const { log, heroOf, now } = useExample();
  const { battles } = record(log, "classic", now - 30 * DAY_MS);
  const list = [...battles].reverse().slice(0, 6);
  return (
    <BattleListCard
      all={battles}
      list={list}
      kind="classic"
      log={log}
      onSave={noop}
      heroOf={heroOf}
      sinceMs={0}
      result={new Set()}
      onResult={noop}
      query=""
      onQuery={noop}
      side={new Set()}
      onSide={noop}
      openId={list[0]?.id ?? null}
      onOpen={noop}
    />
  );
}
export const LIST_SHOT = shot(CONTROLS.arena.listW, BattleList);

function Detail({ id }: { id: string }) {
  const { t, log, heroOf } = useExample();
  const b = log.battles.find((x) => x.id === id)!;
  return (
    <Card title={t("arena.battle")}>
      <BattleDetail b={b} heroOf={heroOf} log={log} />
    </Card>
  );
}
export const DETAIL_SHOT = shot(1080, () => <Detail id={`classic-${CLASSIC - 1}`} />);
/** A Live Arena battle: its picks, bans and leaders above the tables. */
export const LIVE_DETAIL_SHOT = shot(1080, () => <Detail id="live-3" />);

// ── Summary ──────────────────────────────────────────────────────────────

function useSummary() {
  const ex = useExample();
  const { log, now } = ex;
  const sums = useMemo(() => {
    const r = record(log, "classic", now - 30 * DAY_MS);
    const all = bouts(r.battles);
    return { r, all, teams: teamRows(all), scope: pageScope("classic", PERIOD, now) };
  }, [log, now]);
  return { ...ex, ...sums };
}

function Totals() {
  const { r, all, teams, log } = useSummary();
  return (
    <TotalsCard
      r={r}
      all={all}
      teams={teams}
      period={PERIOD}
      kind="classic"
      avoided={log.avoided.length}
    />
  );
}
export const TOTALS_SHOT = shot(680, Totals);

function Lists() {
  const { r, all, teams, heroOf, scope } = useSummary();
  return (
    <>
      <CompsCard rows={comps(all, 4, 1)} heroOf={heroOf} scope={scope} />
      <YourTeamsCard rows={teams} champsOf={teamChamps(r.battles)} heroOf={heroOf} scope={scope} />
    </>
  );
}
export const LISTS_SHOT = shot(520, Lists);

function Strong() {
  const { all, heroOf, scope } = useSummary();
  const of = (size: 1 | 2 | 3 | 4) =>
    theirStrongest(all, size, CONTROLS.arena.fewBattles, 5).filter((x) => x.points >= 1);
  return (
    <StrongCard groups={{ 1: of(1), 2: of(2), 3: of(3), 4: of(4) }} heroOf={heroOf} scope={scope} />
  );
}
export const STRONG_SHOT = shot(520, Strong);

/** The champions a swap can come from. */
const OWNED = [...new Set([...OUR_TEAMS, ...THEIR_TEAMS].flat())].map((typeId) => ({ typeId }));

function Build() {
  const { r, log, heroOf } = useSummary();
  return (
    <TeamsToBuild log={log} kind="classic" battles={r.battles} heroOf={heroOf} champions={OWNED} />
  );
}
export const BUILD_SHOT = shot(560, Build);

// ── Matchups, Defence, Avoided enemies ───────────────────────────────────

/** Two of the enemy teams only: a grid short enough to read. */
function Matchups() {
  const { log, heroOf } = useExample();
  const few = useMemo(
    () => ({
      ...log,
      battles: log.battles.filter((b) => [0, 3].some((k) => b.enemyTeams[0] === THEIR_TEAMS[k])),
    }),
    [log],
  );
  return <MatchupsTab log={few} kind="classic" period={PERIOD} heroOf={heroOf} onSave={noop} />;
}
export const MATCHUPS_SHOT = shot(760, Matchups);

function Defence() {
  const { log, heroOf } = useExample();
  return <DefenceTab log={log} kind="classic" period={PERIOD} heroOf={heroOf} />;
}
export const DEFENCE_SHOT = shot(680, Defence);

function Avoided() {
  const { log, heroOf } = useExample();
  // The enemy list as the game shows it now: the second one changed a team.
  const changed = log.avoided[1]!;
  return (
    <AvoidedTab
      log={log}
      kind="classic"
      heroOf={heroOf}
      board={{
        kind: "classic",
        enemies: [
          {
            row: 0,
            userId: changed.enemyId,
            name: changed.name,
            teamPower: changed.power,
            accountPower: 0,
            status: "none",
            playable: true,
            teams: [THEIR_TEAMS[3]!],
          },
        ],
        freeRefresh: false,
        freeRefreshIn: "",
        freeRefreshSecs: null,
        refreshedMs: null,
        refreshGems: null,
        tokens: null,
      }}
      leg={null}
      onSave={noop}
    />
  );
}
export const AVOIDED_SHOT = shot(820, Avoided);

function AvoidMenu() {
  const t = useT();
  return (
    <MenuCard heading={t("arena.enemyTitle")}>
      <AvoidRow avoided={false} onClick={noop} />
      <AvoidRow avoided onClick={noop} />
    </MenuCard>
  );
}
export const AVOID_MENU_SHOT = shot(CONTROLS.battleRail, AvoidMenu);

// ── Win chance ───────────────────────────────────────────────────────────

const LearnCard = () => (
  <Box>
    <ArenaLearnCard
      arena={{
        fade_days: 21,
        learn_from_days: 90,
        regear_pct: DEFAULT_ARENA_REGEAR_PCT,
        meta_changed_on: DEFAULT_ARENA_META_CHANGED_ON,
        meta_share_pct: DEFAULT_ARENA_META_SHARE_PCT,
        count_test_battles: false,
      }}
      onChange={noop}
    />
  </Box>
);
export const LEARN_SHOT = shot(480, LearnCard);

function LeaveOutMenus() {
  const t = useT();
  return (
    <>
      <MenuCard heading={t("arena.enemyTitle")}>
        {leftOutRow(t, "battle", false, noop)}
        {leftOutRow(t, "enemy", false, noop)}
      </MenuCard>
      {/* A Matchups name cell's glyph, both ways: waiting (shown here as
          when the row is pointed at) and lit while left out. */}
      <Card plain title={t("arena.tabMatchups")}>
        <Box sx={{ [`& .${ROW_REVEAL_CLASS}`]: { visibility: "visible" } }}>
          {[false, true].map((out) => (
            <Stack
              key={String(out)}
              direction="row"
              spacing={CONTROLS.gap.wrap}
              sx={{ alignItems: "center" }}
            >
              <ChampOutGlyph out={out} onClick={noop} />
              <Typography variant="hint">
                {out ? t("arena.countAgain") : t("arena.leaveOut")}
              </Typography>
            </Stack>
          ))}
        </Box>
      </Card>
    </>
  );
}
export const LEAVE_OUT_SHOT = shot(CONTROLS.battleRail, LeaveOutMenus);

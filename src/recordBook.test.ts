/**
 * The record book (`src/recordBook.ts`): W-L with a Live Arena battle out of
 * time as a plain loss, streaks, standings by team, splits, champion lines, sides, duos,
 * head to head and records — over made-up battles.
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import { decodeArenaLog, type ArenaLog } from "./arenaLog";
import { DAY_MS as DAY } from "./timeUnits";
import {
  champLines,
  seasonLine,
  daily,
  duoKey,
  duos,
  games,
  headToHead,
  sides,
  records,
  splits,
  standings,
  streaks,
  wlt,
} from "./recordBook";

function ok(cond: unknown, what: string) {
  if (!cond) throw new Error(`FAIL: ${what}`);
}

const T0 = Date.UTC(2026, 9, 20, 6);
const unit = (typeId: number, ally: boolean, dealt: number, taken = 0) => ({
  typeId,
  ally,
  dealt,
  taken,
  healed: ally ? 10 : 0,
  skills: [{ slot: "A1", casts: 2 }],
});
/** A Live Arena battle of team `team` against enemy `enemy`. */
const live = (
  atMs: number,
  won: boolean,
  o: {
    team?: string;
    enemy?: number;
    points?: number;
    weFirst?: boolean;
    ms?: number;
    ours?: number[];
  } = {},
) => {
  const ours = o.ours ?? [1010, 1020, 1030, 1040];
  return {
    kind: "live",
    atMs,
    enemyId: o.enemy ?? 7,
    enemyName: `E${o.enemy ?? 7}`,
    enemyTeams: [[2010, 2020, 2030, 2040, 2050]],
    teams: [{ id: 0, name: o.team ?? "LA", champs: ours }],
    won,
    points: o.points ?? (won ? 9 : -4),
    fights: [
      {
        key: `f${atMs}`,
        turns: 20,
        units: [
          ...ours.map((c, i) => unit(c, true, 100 * (i + 1), 50)),
          unit(2010, false, 80, 300),
        ],
        builds: [],
      },
    ],
    draft: {
      teamId: o.team ?? "team-a",
      weFirst: o.weFirst ?? true,
      steps: [
        { kind: "pick", ours: false, heroId: 0, typeId: 2010, atMs: 1_000 },
        ...ours.map((c, i) => ({
          kind: "pick",
          ours: true,
          heroId: c,
          typeId: c,
          atMs: 2_000 + i,
        })),
        { kind: "ban", ours: false, heroId: 1050, typeId: 1050, atMs: 9_000 },
        { kind: "lead", ours: true, heroId: 1010, typeId: 1010, atMs: 10_000 },
      ],
      us: { points: 7500 },
      them: { userId: o.enemy ?? 7, points: 8000 },
      battleMs: o.ms ?? 180_000,
      draftMs: 60_000,
    },
  };
};
const log: ArenaLog = decodeArenaLog({
  battles: [
    live(T0, true, { ms: 40_000 }),
    live(T0 + 1, true),
    live(T0 + 2, false, { weFirst: false }),
    // Out of time: a plain loss, as the game counts it.
    live(T0 + DAY, false, { points: -3, ms: 1_800_000 }),
    live(T0 + DAY + 1, true, {
      team: "team-b",
      enemy: 8,
      ours: [1010, 1060, 1070, 1080],
    }),
    {
      kind: "classic",
      atMs: T0,
      enemyId: 9,
      enemyTeams: [[1]],
      teams: [{ id: 3, name: "C", champs: [5] }],
      won: true,
      points: 20,
      fights: [],
    },
  ],
});

{
  const g = games(log, ["live"], 0);
  ok(g.length === 5, "five Live Arena games, the Classic one left out");
  const r = wlt(g);
  ok(r.w === 3 && r.l === 2, "3-2: out of time is a loss");
  ok(Math.abs(r.pct! - 3 / 5) < 1e-9, "the share won");
  const s = streaks(g);
  ok(s.now?.out === "W" && s.now.n === 1, "the games end on one win");
  ok(s.longestW?.n === 2, "the longest win streak is two");
  ok(wlt(games(log, ["live", "classic"], 0)).g === 6, "all three arenas together");
}
{
  const st = standings(games(log, ["live"], 0));
  ok(st.length === 2 && st[0]!.teamKey === "team-a" && st[0]!.g === 4, "a team by its app team id");
  ok(st[0]!.first.g === 3 && st[0]!.second.g === 1, "picking first and second");
  ok(st[0]!.points === 9 + 9 - 4 - 3, "points");
}
{
  const g = games(log, ["live"], 0);
  const sp = splits(
    g,
    (x) => x.b.draft?.steps.find((s) => s.kind === "lead" && s.ours)?.typeId ?? null,
  );
  const of = (group: string, key: string) => sp.find((x) => x.group === group && x.key === key);
  ok(of("draft", "second")?.games.length === 1, "we picked second once");
  ok(
    of("length", "short")?.games.length === 1 && of("length", "long")?.games.length === 1,
    "by length",
  );
  ok(of("after", "loss")?.games.length === 2, "two games after a loss");
  ok(of("points", "more")?.games.length === 5, "every enemy had more points");
}
{
  const g = games(log, ["live"], 0);
  const ours = champLines(g, true);
  const a = ours.find((l) => l.typeId === 1010)!;
  ok(a.g === 5 && a.drafted === 5 && a.led.g === 5, "drafted, played and led every game");
  ok(a.meanPick === 1, "always our first pick");
  ok(ours.find((l) => l.typeId === 1050)?.banned === 5, "their ban took 1050 out each time");
  const top = ours.find((l) => l.typeId === 1040)!;
  ok(top.top === 4, "1040 dealt the most of ours in team-a's four");
  const theirs = champLines(g, false);
  ok(theirs.find((l) => l.typeId === 2010)?.firstPick === 5, "their first pick");
}
{
  const g = games(log, ["live"], 0);
  const lu = sides(g);
  ok(lu[0]!.g === 4 && lu[0]!.champs.join() === "1010,1020,1030,1040", "the four that played most");
  const d = duos(g);
  ok(d.get(duoKey(1020, 1010))?.g === 4, "a duo either way round");
  const h = headToHead(g);
  ok(h[0]!.enemyId === 7 && h[0]!.g === 4 && h[0]!.w === 2, "head to head by user id");
  const rec = records(g);
  ok(rec.find((r) => r.k === "fastestWin")?.value === 40_000, "the fastest win");
  ok(rec.find((r) => r.k === "longestBattle")?.value === 1_800_000, "the longest battle");
  ok(rec.find((r) => r.k === "mostDealt")?.value === 400, "the most one champion dealt");
  const days = daily(g);
  ok(days.length === 2 && days[0]!.rec.w === 2, "two game days");
}

{
  const g = games(log, ["live"], 0);
  const s = seasonLine(g);
  ok(s.points.join() === "9,18,14,11,20", "points so far, game by game");
  ok(s.last10[3] === 2 / 4, "the last ten's share");
}

// A GAME THAT ENDED BEFORE ITS BATTLE (the other side left in the picks):
// the season keeps it, no rating counts its champions, its wait is no
// battle length. And a battle whose fight was not read keeps the side as
// picked, less the champion the other side banned.
{
  const walkover = {
    ...live(T0 + 2 * DAY, true, { enemy: 9, ms: 60_000, ours: [1010, 1090] }),
    fights: [],
  };
  walkover.draft.steps = walkover.draft.steps.filter((s) => s.kind === "pick");
  const unread = {
    ...live(T0 + 2 * DAY + 1, true, { enemy: 9, ours: [1010, 1020, 1030, 1040, 1050] }),
    fights: [],
  };
  // A draft that reached its battle: both sides led.
  unread.draft.steps.push({ kind: "lead", ours: false, heroId: 0, typeId: 2010, atMs: 11_000 });
  const two = decodeArenaLog({ battles: [...log.battles, walkover, unread] });
  const g = games(two, ["live"], 0);
  const left = g.find((x) => x.b.atMs === T0 + 2 * DAY)!;
  ok(left.noFight && !g.find((x) => x.b.atMs === T0 + 2 * DAY + 1)!.noFight, "only the walkover");
  ok(wlt(g).w === 5, "the season keeps the walkover's win");
  ok(!champLines(g, true).some((l) => l.typeId === 1090 && l.g > 0), "its picks get no result");
  ok(champLines(g, true).find((l) => l.typeId === 1090)?.drafted === 1, "but stay picked");
  ok(!sides(g).some((s) => s.champs.includes(1090)), "no side of its picks");
  ok(!headToHead(g).some((h) => h.enemyId === 9 && h.g > 1), "no meeting with its enemy");
  ok(records(g).find((r) => r.k === "fastestWin")?.value === 40_000, "its wait is no fastest win");
  ok(standings(g).reduce((s, r) => s + r.g, 0) === g.length - 1, "no team's standing");
  const benched = g.find((x) => x.b.atMs === T0 + 2 * DAY + 1)!;
  ok(benched.ours.join() === "1010,1020,1030,1040", "the banned champion sat it out");
}

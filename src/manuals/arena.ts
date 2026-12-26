import { DEFAULT_ARENA_META_SHARE_PCT } from "../appConsts";
import {
  AVOIDED_SHOT,
  AVOID_MENU_SHOT,
  BAN_SHOT,
  BUILD_SHOT,
  DEFENCE_SHOT,
  DETAIL_SHOT,
  LIVE_DETAIL_SHOT,
  DUOS_SHOT,
  LEARN_SHOT,
  LEAVE_OUT_SHOT,
  LISTS_SHOT,
  LIST_SHOT,
  MATCHUPS_SHOT,
  MET_SHOT,
  OURS_SHOT,
  SEASON_SHOT,
  SPLITS_SHOT,
  STANDINGS_SHOT,
  STRONG_SHOT,
  TABS_SHOT,
  THEIRS_SHOT,
  TOTALS_SHOT,
} from "../manualShots/arena";
import { ENEMIES_NOW_SHOT, WHY_SHOT } from "../manualShots/routine";
import type { PageManual } from "../pageManual";

/** The page's own views in their order, then the win chance they teach. */
export const ARENA_MANUAL: PageManual = {
  title: "manual.arena.title",
  tabs: [
    {
      label: "arena.tabRecord",
      groups: [
        {
          heading: "manual.arena.pick.heading",
          shot: TABS_SHOT,
          lines: [
            "manual.arena.pick.from",
            [
              "manual.arena.pick.views",
              { live: "arena.live", siege: "arena.siege", all: "arena.allKinds" },
              {
                summary: "arena.tabOverview",
                matchups: "arena.tabMatchups",
                defence: "arena.tabDefence",
                avoided: "arena.tabAvoided",
                chances: "arena.tabChances",
              },
            ],
            ["manual.arena.pick.period", { period: "arena.periodLabel" }],
            ["manual.arena.pick.season", { season: "arena.season", all: "arena.allKinds" }],
            ["manual.arena.pick.cut", { cut: "arena.cut" }],
          ],
        },
        {
          heading: "book.season",
          shot: SEASON_SHOT,
          lines: [
            ["manual.arena.season.form", { chart: "book.chart" }],
            ["manual.arena.season.expected", { expected: "book.tileExpected" }],
            ["manual.arena.season.noFight", { noFight: "book.tileNoFight" }],
            ["manual.arena.season.gems", { gems: "book.tileGems" }],
            "manual.arena.season.rounds",
          ],
        },
        {
          heading: "book.standings",
          shot: STANDINGS_SHOT,
          lines: [
            ["manual.arena.standings", { pct: "book.colPct" }],
            ["manual.arena.standings.damage", { damage: "book.colDamage" }],
          ],
        },
        {
          heading: "book.splits",
          shot: SPLITS_SHOT,
          lines: [
            "manual.arena.splits.what",
            ["manual.arena.splits.example", { after: "book.splitAfter", hour: "book.splitHour" }],
            "manual.arena.splits.live",
          ],
        },
      ],
    },
    {
      label: "arena.tabChampions",
      groups: [
        {
          heading: "book.ourChamps",
          shot: OURS_SHOT,
          lines: [
            ["manual.arena.champs.ours", { side: "book.side", per: "book.per" }],
            ["manual.arena.champs.best", { best: "book.bestOfColumn" }],
          ],
        },
        {
          heading: "manual.arena.champs.theirs.heading",
          shot: THEIRS_SHOT,
          lines: [
            ["manual.arena.champs.answer", { answer: "book.colAnswer" }],
            ["manual.arena.champs.weWon", { record: "book.colWeWon" }],
          ],
        },
        {
          heading: "manual.arena.champs.ban.heading",
          shot: BAN_SHOT,
          lines: [
            ["manual.arena.champs.ban", { ban: "liveBan.ban" }],
            "manual.arena.champs.banTeams",
          ],
        },
      ],
    },
    {
      label: "arena.tabHeadToHead",
      groups: [
        {
          heading: "book.duos",
          shot: DUOS_SHOT,
          lines: [
            "manual.arena.duos.what",
            "manual.arena.duos.colour",
            ["manual.arena.duos.days", { days: "book.everyDay" }],
          ],
        },
        {
          heading: "manual.arena.met.heading",
          shot: MET_SHOT,
          lines: [
            ["manual.arena.met.teams", { teams: "book.teamsPlayed" }],
            ["manual.arena.met.again", { again: "book.headToHead" }],
          ],
        },
      ],
    },
    {
      label: "arena.tabBattles",
      groups: [
        {
          heading: "arena.battles",
          shot: LIST_SHOT,
          lines: [
            [
              "manual.arena.battles.list",
              { result: "arena.resultLabel", uses: "manual.arena.usesMid" },
            ],
            [
              "manual.arena.battles.find",
              { findIn: "arena.findIn", theirs: "book.theirs", ours: "book.ours" },
            ],
            "manual.arena.battles.findTag",
            ["manual.arena.battles.out", { out: "arena.leftOut" }],
            "manual.arena.battles.tries",
          ],
        },
        {
          heading: "arena.battle",
          shot: DETAIL_SHOT,
          lines: [
            ["manual.arena.detail.head", { chance: "manual.arena.chanceMid" }],
            "manual.arena.detail.clan",
            ["manual.arena.detail.gear", { gear: "arena.statGear" }],
            "manual.arena.detail.idle",
            "manual.arena.detail.quick",
          ],
        },
        {
          heading: "book.picks",
          shot: LIVE_DETAIL_SHOT,
          lines: [["manual.arena.detail.draft", { picks: "book.picks" }]],
        },
      ],
    },
    {
      label: "arena.tabOverview",
      groups: [
        {
          heading: "arena.totals",
          shot: TOTALS_SHOT,
          lines: [
            ["manual.arena.totals", { chance: "arena.kpiPredicted" }],
            ["manual.arena.totals.gems", { gems: "arena.kpiGems" }],
            ["manual.arena.totals.avoided", { avoided: "arena.kpiAvoided" }],
            ["manual.arena.chart", { chart: "arena.byDay" }, { all: "arena.all" }],
          ],
        },
        {
          heading: "manual.arena.lists.heading",
          shot: LISTS_SHOT,
          lines: [
            ["manual.arena.comps", { comps: "arena.comps" }],
            "manual.arena.comps.best",
            ["manual.arena.teams", { teams: "arena.teams" }],
          ],
        },
        {
          heading: "arena.strongTitle",
          shot: STRONG_SHOT,
          lines: [
            "manual.arena.strong.what",
            ["manual.arena.strong.read", { one: "arena.together1" }],
            "manual.arena.strong.number",
          ],
        },
        {
          heading: "arena.buildTitle",
          shot: BUILD_SHOT,
          lines: [
            "manual.arena.build.which",
            "manual.arena.build.swap",
            "manual.arena.build.pct",
            ["manual.arena.build.marks", { saved: "arena.buildSaved" }],
            "manual.arena.build.hover",
          ],
        },
      ],
    },
    {
      label: "arena.tabMatchups",
      groups: [
        {
          heading: "arena.heatmap",
          shot: MATCHUPS_SHOT,
          lines: [
            "manual.arena.match.cell",
            "manual.arena.match.colour",
            "manual.arena.match.few",
            ["manual.arena.match.build", { build: "arena.byBuild" }],
            ["manual.arena.match.side", { team: "manual.arena.teamHeadMid" }],
          ],
        },
      ],
    },
    {
      label: "arena.tabDefence",
      groups: [
        {
          heading: "arena.defenceTitle",
          shot: DEFENCE_SHOT,
          lines: [
            "manual.arena.defence.what",
            "manual.arena.defence.read",
            "manual.arena.defence.team",
          ],
        },
      ],
    },
    {
      label: "arena.tabAvoided",
      groups: [
        {
          shot: AVOIDED_SHOT,
          lines: [
            "manual.arena.avoid.lost",
            ["manual.arena.avoid.step", { avoid: "arenaLeg.avoid" }],
            [
              "manual.arena.avoid.status",
              { avoided: "arena.statusAvoided", again: "arena.statusTryAgain" },
            ],
            ["manual.arena.avoid.again", {}, { regear: "settings.arenaRegear" }],
            "manual.arena.avoid.now",
            ["manual.arena.avoid.clear", { clear: "arena.clearList" }],
          ],
          elsewhere: ["arenaLeg.avoid"],
        },
        {
          heading: "manual.arena.avoid.hand.heading",
          shot: AVOID_MENU_SHOT,
          lines: [
            [
              "manual.arena.avoid.hand",
              { battles: "arena.tabBattles", avoid: "routine.avoidThis", again: "arena.playAgain" },
            ],
            "manual.arena.avoid.handLive",
          ],
          elsewhere: ["arena.tabBattles"],
        },
      ],
    },
    {
      label: "arena.tabChances",
      groups: [
        {
          heading: "manual.routine.arena.watchHeading",
          shot: ENEMIES_NOW_SHOT,
          lines: [
            ["manual.routine.arena.watch", { enemies: "routine.enemiesNow" }],
            "manual.arena.chances.when",
            "manual.arena.chances.teams",
            "manual.arena.chances.open",
            "manual.routine.arena.avoidNow",
            [
              "manual.arena.chances.enemy",
              { list: "arena.tabAvoided", mark: "arena.statusAvoided" },
            ],
          ],
          // The tab is Avoided enemies' own; the example list avoids nobody.
          elsewhere: ["arena.tabAvoided", "arena.statusAvoided"],
        },
        {
          heading: "manual.routine.arena.whyHeading",
          shot: WHY_SHOT,
          lines: [
            ["manual.routine.arena.why", { why: "routine.why" }],
            "manual.arena.chances.pick",
            ["manual.arena.chances.play", { play: "routine.play" }],
          ],
          // Play shows on Chances alone: the shot is the Routine page's card.
          elsewhere: ["routine.play"],
        },
      ],
    },
    {
      label: "manual.arena.tab.chance",
      groups: [
        {
          shot: DETAIL_SHOT,
          lines: [
            "manual.arena.chance.from",
            "manual.arena.chance.what",
            "manual.arena.chance.gear",
            "manual.arena.chance.unknown",
            ["manual.arena.chance.again", {}, { regear: "settings.arenaRegear" }],
            ["manual.arena.chance.see", { weight: "manual.arena.weightMid" }],
          ],
        },
        {
          heading: "manual.arena.old.heading",
          shot: LEARN_SHOT,
          lines: [
            ["manual.arena.old.fade", { fade: "settings.arenaFade" }],
            ["manual.arena.old.from", { from: "settings.arenaFrom" }],
            [
              "manual.arena.old.meta",
              { meta: "settings.arenaMeta", share: "settings.arenaMetaShare" },
              { pct: DEFAULT_ARENA_META_SHARE_PCT },
            ],
            "manual.arena.old.metaWhat",
            ["manual.arena.old.tests", { count: "settings.arenaTests" }],
          ],
        },
        {
          heading: "manual.arena.out.heading",
          shot: LEAVE_OUT_SHOT,
          lines: [
            [
              "manual.arena.out.battle",
              { battle: "arena.leaveOutBattle", enemy: "arena.leaveOutEnemy" },
            ],
            "manual.arena.out.live",
            ["manual.arena.out.champ", { matchups: "arena.tabMatchups", out: "arena.leaveOut" }],
            "manual.arena.out.back",
          ],
          elsewhere: ["arena.tabMatchups"],
        },
      ],
    },
  ],
};

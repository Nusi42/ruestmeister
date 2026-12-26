import { DEFAULT_RUN_STOP_AFTER_MISSES, DEFAULT_RUN_TIMES } from "../appConsts";
import {
  AHEAD_SHOT,
  ARMED_SHOT,
  BEST_SHOT,
  CARDS_SHOT,
  DAMAGE_SHOT,
  GRAPH_SHOT,
  HAND_SHOT,
  LIVE_SHOT,
  MOVES_SHOT,
  PAUSED_SHOT,
  PLAYING_SHOT,
  RECORD_SHOT,
  RUN_SHOT,
  SEARCH_SHOT,
  STATS_SHOT,
  TARGETS_SHOT,
  WAYS_SHOT,
} from "../manualShots/battle";
import type { PageManual } from "../pageManual";

export const BATTLE_MANUAL: PageManual = {
  title: "manual.battle.title",
  tabs: [
    {
      label: "battleRun.console",
      groups: [
        {
          shot: RUN_SHOT,
          lines: [
            ["manual.battle.run.what", { card: "battleRun.console", team: "battleRun.team" }],
            ["manual.battle.run.where", {}, { board: "battle.board", turns: "battle.turns" }],
            [
              "manual.battle.run.gameTeam",
              { gameTeam: "battleRun.gameTeam" },
              { save: "teamMode.saveAsTeam" },
            ],
            ["manual.battle.run.swap", { swap: "battleRun.fieldHere" }],
            ["manual.battle.run.equip", { equip: "teams.equipTeam" }],
            ["manual.battle.run.times", { times: "battleRun.times" }],
            [
              "manual.battle.run.misses",
              { misses: "battleRun.stopAfterMisses", times: "battleRun.times" },
              { n: DEFAULT_RUN_TIMES, m: DEFAULT_RUN_STOP_AFTER_MISSES },
            ],
            ["manual.battle.run.superRaid", { superRaid: "teamFight.superRaid" }],
          ],
          // A row of the list the Team row opens.
          elsewhere: ["battleRun.gameTeam"],
        },
        {
          heading: "teams.battleGoal",
          shot: RUN_SHOT,
          lines: [
            ["manual.battle.battleGoal", { plan: "teams.tabPlan", teams: "nav.teams" }],
            ["manual.battle.goal.retries", { retries: "battleRun.placeRetriesLabel" }],
          ],
          // The Teams page's.
          elsewhere: ["teams.tabPlan", "nav.teams"],
        },
        {
          heading: "manual.battle.where.heading",
          shot: TARGETS_SHOT,
          lines: [
            ["manual.battle.where.play", { play: "battleRun.play" }],
            [
              "manual.battle.where.menu",
              {
                arrow: "battleRun.otherWays",
                here: "battleRun.playHere",
                atPlace: "battleRun.playAtPlace",
              },
            ],
          ],
        },
      ],
    },
    {
      label: "teamFight.title",
      groups: [
        {
          shot: WAYS_SHOT,
          // The battle plan's "Better skill casts" tab is on the Teams page.
          elsewhere: ["plan.search.tab"],
          lines: [
            ["manual.battle.fight.pick", { arrow: "battleRun.otherWays", play: "battleRun.play" }],
            [
              "manual.battle.fight.default",
              {
                plan: "teamFight.plan",
                prePlay: "prePlay.label",
                search: "prePlay.search",
                on: "prePlay.on",
                tab: "plan.search.tab",
                auto: "teamFight.auto",
              },
            ],
            ["manual.battle.fight.off", { off: "teamFight.off" }],
            ["manual.battle.fight.game", { auto: "teamFight.auto", quick: "teamFight.quick" }],
            ["manual.battle.fight.savedTeam", { auto: "teamFight.auto", quick: "teamFight.quick" }],
            ["manual.battle.fight.best", { best: "teamFight.best" }],
            "manual.battle.fight.bestAim",
            ["manual.battle.fight.plan", { plan: "teamFight.plan" }],
          ],
        },
        {
          heading: "manual.battle.pre.heading",
          shot: WAYS_SHOT,
          lines: [
            [
              "manual.battle.pre.what",
              {
                prePlay: "prePlay.label",
                off: "prePlay.off",
                on: "prePlay.on",
                search: "prePlay.search",
              },
            ],
            [
              "manual.battle.pre.on",
              {
                auto: "teamFight.auto",
                best: "teamFight.best",
                plan: "teamFight.plan",
                quick: "teamFight.quick",
              },
            ],
            ["manual.battle.pre.auto", { auto: "teamFight.auto" }],
            "manual.battle.pre.cost",
          ],
        },
        {
          heading: "aheadSearch.label",
          shot: SEARCH_SHOT,
          lines: [
            ["manual.battle.search.what", { find: "aheadSearch.switch" }],
            ["manual.battle.search.where", {}, { plan: "teamFight.plan", tab: "plan.search.tab" }],
            ["manual.battle.search.miss", {}, { early: "rules.lane.duringTitle" }],
            [
              "manual.battle.search.range",
              {
                howFar: "aheadSearch.howFar",
                advanced: "aheadSearch.advanced",
                from: "aheadSearch.from",
              },
            ],
            ["manual.battle.search.notBefore", { notBefore: "aheadSearch.notBefore" }],
            [
              "manual.battle.search.firstMet",
              { advanced: "aheadSearch.advanced", firstMet: "aheadSearch.firstMet" },
            ],
            ["manual.battle.search.skills", { advanced: "aheadSearch.advanced" }],
            "manual.battle.search.steps",
          ],
        },
      ],
    },
    {
      label: "manual.battle.tab.playing",
      groups: [
        {
          shot: PLAYING_SHOT,
          lines: [
            ["manual.battle.play.pause", { pause: "battleRun.pause" }],
            ["manual.battle.play.finish", { finish: "battleRun.finish" }],
            ["manual.battle.play.stop", { stop: "battleRun.stop" }],
            "manual.battle.play.cost",
            ["manual.battle.play.demon", { stop: "battleRun.stop" }],
          ],
        },
        {
          heading: "manual.battle.paused.heading",
          shot: PAUSED_SHOT,
          lines: [
            ["manual.battle.paused.resume", { resume: "battleRun.resume" }],
            ["manual.battle.paused.auto", { resume: "battleRun.resume" }],
          ],
        },
        {
          heading: "manual.battle.hand.heading",
          shot: HAND_SHOT,
          lines: [
            ["manual.battle.hand.join", {}, { card: "battleRun.console" }],
            ["manual.battle.hand.pause", { pause: "battleRun.pause" }],
            [
              "manual.battle.hand.giveUp",
              { giveUp: "battleRun.giveUp", arrow: "battleRun.otherWays" },
            ],
          ],
        },
        {
          heading: "battleRun.record",
          shot: RECORD_SHOT,
          lines: [
            ["manual.battle.record.what", { record: "battleRun.record" }],
            ["manual.battle.record.tries", { tries: "runTry.label" }],
            ["manual.battle.record.list", { list: "runTry.listTitle" }],
            ["manual.battle.record.best", { best: "battleRun.searchBest" }],
            ["manual.battle.record.tried", { tried: "battleRun.searchTried" }],
            ["manual.battle.record.playBest", { playBest: "battleRun.playBest" }],
          ],
        },
      ],
    },
    {
      label: "battle.moves",
      groups: [
        {
          heading: "manual.battle.live.heading",
          shot: LIVE_SHOT,
          lines: [
            ["manual.battle.live.what", { live: "battle.live" }],
            [
              "manual.battle.live.leave",
              { older: "battle.prevFight", newer: "battle.nextFight", past: "battle.pastFights" },
            ],
            [
              "manual.battle.live.runs",
              { past: "battle.pastFights" },
              { pick: "battleRun.pickTeam", tab: "subject.tabBattle" },
            ],
            ["manual.battle.live.play", { live: "battle.live" }],
            "manual.battle.live.pvp",
          ],
        },
        {
          heading: "manual.battle.cards.heading",
          shot: CARDS_SHOT,
          lines: [
            "manual.battle.cards.counters",
            "manual.battle.cards.destroyed",
            "manual.battle.cards.grown",
            "manual.battle.cards.effects",
          ],
        },
        {
          heading: "manual.battle.keep.heading",
          shot: LIVE_SHOT,
          lines: [
            ["manual.battle.keep.video", {}, { video: "battle.video", pace: "battle.pace" }],
            ["manual.battle.keep.file", {}, { save: "battle.exportJson", load: "battle.import" }],
            [
              "manual.battle.keep.trees",
              {},
              { trees: "battle.searchTrees", record: "settings.searchTree" },
            ],
          ],
        },
        {
          heading: "battle.moves",
          shot: MOVES_SHOT,
          lines: [
            ["manual.battle.turns.list", { turns: "battle.moves" }],
            "manual.battle.turns.marks",
            "manual.battle.turns.decided",
            "manual.battle.turns.auto",
          ],
        },
      ],
    },
    {
      label: "manual.battle.tab.ahead",
      groups: [
        {
          heading: "battle.previewStart",
          shot: AHEAD_SHOT,
          lines: [
            ["manual.battle.ahead.what", { start: "battle.previewStart" }],
            [
              "manual.battle.ahead.rows",
              { end: "manual.battle.ahead.endMid" },
              { back: "battle.aheadBoardBack" },
            ],
            [
              "manual.battle.ahead.who",
              { plan: "battle.planHeading", card: "battleRun.console", auto: "battle.autoHeading" },
            ],
            "manual.battle.ahead.likely",
            [
              "manual.battle.ahead.again",
              { again: "battle.previewAgain", clear: "battle.previewClear" },
            ],
          ],
          // The other card, and what the dashes say without a team.
          elsewhere: ["battleRun.console", "battle.autoHeading"],
        },
        {
          heading: "manual.battle.each.heading",
          shot: ARMED_SHOT,
          lines: [
            [
              "manual.battle.each.what",
              { stop: "battle.previewStopPress" },
              { start: "battle.previewStart", goOn: "battle.previewContinue" },
            ],
            ["manual.battle.each.live", { live: "battle.live" }],
            ["manual.battle.each.run", { prePlay: "prePlay.label" }, { card: "battleRun.console" }],
          ],
          // The top bar's button, and the switch in the Run card's list.
          elsewhere: ["battle.live", "prePlay.label"],
        },
        {
          heading: "manual.battle.turns.bestHeading",
          shot: BEST_SHOT,
          lines: [
            ["manual.battle.turns.best", { start: "battle.bestStart" }, { off: "teamFight.off" }],
            ["manual.battle.best.stop", { stop: "battle.bestStop" }],
            ["manual.battle.best.aim", {}, { place: "battle.bestAimPlace" }],
            "manual.battle.turns.bestTime",
            [
              "manual.battle.turns.bestOpen",
              {},
              { undecided: "battle.endWordUndecided", lost: "battle.endWordLost" },
            ],
            ["manual.battle.best.ahead", { best: "battle.bestHeading" }],
          ],
        },
      ],
    },
    {
      label: "manual.battle.tab.numbers",
      groups: [
        {
          heading: "manual.battle.stats.heading",
          shot: STATS_SHOT,
          lines: [
            [
              "manual.battle.stats.what",
              { show: "battle.statsShow" },
              { meter: "battle.statsTurnMeter" },
            ],
            [
              "manual.battle.stats.views",
              { soFar: "battle.statsSoFar", ahead: "battle.statsAhead" },
            ],
            "manual.battle.stats.boss",
          ],
        },
        {
          heading: "manual.battle.turns.graphHeading",
          shot: GRAPH_SHOT,
          lines: [
            [
              "manual.battle.turns.graph",
              {
                show: "battle.graphShow",
                damage: "pace.viewDamage",
                healing: "pace.viewHealing",
                turns: "pace.viewTurns",
              },
            ],
            ["manual.battle.graph.who", { who: "pace.whoLabel" }],
            "manual.battle.graph.marks",
            "manual.battle.turns.graphGuess",
            ["manual.battle.graph.whole", { whole: "pace.whole" }],
            ["manual.battle.turns.graphWindow", { window: "pace.popOut" }],
          ],
        },
        {
          heading: "manual.battle.turns.numbersHeading",
          shot: DAMAGE_SHOT,
          lines: [
            "manual.battle.turns.numbers",
            "manual.battle.damage.game",
            ["manual.battle.turns.estimate", { estimate: "battle.dmgEstimate" }],
            "manual.battle.damage.leaves",
          ],
        },
      ],
    },
  ],
};

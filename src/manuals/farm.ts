import { MARKS_SHOT } from "../manualShots/champions";
import * as farm from "../manualShots/farm";
import { SOON_DAYS } from "../farm/energy";
import { SELLFILE_CHECK_ARGS } from "../farm/gear";
import { SHOWN } from "../farm/GearOverview";
import { NEW_FARM_LOSSES, NEW_FARM_NO_POINTS } from "../farm/model";
import { SHUTDOWN_ASK_MS } from "../routine";
import type { PageManual } from "../pageManual";

export const FARM_MANUAL: PageManual = {
  title: "manual.farm.title",
  tabs: [
    {
      label: "farm.tab.farms",
      groups: [
        {
          shot: farm.PLACE_SHOT,
          lines: [
            ["manual.farm.what", { place: "farm.placeTitle" }],
            ["manual.farm.team", { saved: "farm.useTeam", pick: "farm.pickMembers" }],
            ["manual.farm.farmThere", {}, { there: "farm.farmThere" }],
            // Shows only while the gear is off, which the shot's team is not.
            ["manual.farm.equip", {}, { equip: "teams.equipTeam" }],
          ],
        },
        {
          heading: "manual.farm.gameHead",
          shot: farm.GAME_SHOT,
          lines: [
            ["manual.farm.game", { game: "farm.fromGame" }],
            [
              "manual.farm.gameStays",
              {},
              { fill: "farm.fill", food: "farm.fill.food", masteries: "farm.fill.masteries" },
            ],
            "manual.farm.gameStaysMinotaur",
            ["manual.farm.gameScrollsWait", {}, { start: "farm.start" }],
            "manual.farm.gameStart",
          ],
        },
      ],
    },
    {
      label: "farm.goalsTitle",
      groups: [
        {
          shot: farm.GOALS_SHOT,
          lines: [
            [
              "manual.farm.fill",
              {
                fill: "farm.fill",
                food: "farm.fill.food",
                none: "farm.fill.none",
              },
              { masteries: "farm.fill.masteries" },
            ],
            [
              "manual.farm.masteries",
              { champs: "farm.addChampGoal" },
              { masteries: "farm.fill.masteries", all: "farm.scrollsAddAll" },
            ],
            "manual.farm.scrollList",
            ["manual.farm.goals", { champs: "farm.addChampGoal", stock: "farm.addStockGoal" }],
            ["manual.farm.goalAscension", { ascension: "farm.goalAscension" }],
            "manual.farm.ascendShort",
            ["manual.farm.removeAll", { removeAll: "common.removeAll" }],
            [
              "manual.farm.goalsMet",
              {},
              { fill: "farm.fill", food: "farm.fill.food", none: "farm.fill.none" },
            ],
            [
              "manual.farm.goalFood",
              {},
              {
                fill: "farm.fill",
                goalFood: "farm.fill.goalFood",
                tab: "farm.tab.food",
                none: "farm.fill.none",
              },
            ],
            "manual.farm.goalsFirst",
            "manual.farm.goalsStepOut",
            [
              "manual.farm.levelFood",
              {},
              { fill: "farm.fill", food: "farm.fill.food", tab: "farm.tab.food" },
            ],
            [
              "manual.farm.brews",
              { brew: "farm.brew" },
              { use: "farm.brewUse", run: "farm.runTitle", off: "farm.brewUse.off" },
            ],
            "manual.farm.brewPlan",
            "manual.farm.brewSpread",
          ],
        },
        {
          heading: "farm.billTitle",
          shot: farm.BILL_SHOT,
          lines: [
            ["manual.farm.bill", { bill: "farm.billTitle", usedUp: "farm.billUsedUp" }],
            "manual.farm.billShort",
            [
              "manual.farm.billCap",
              {},
              // Both stand in the Run card, outside this shot.
              { energy: "farm.energy", battles: "farm.stop.battles" },
            ],
            [
              "manual.farm.ranks",
              { held: "farm.heldCol", made: "farm.madeCol", missing: "farm.missingCol" },
            ],
            [
              "manual.farm.billScrolls",
              { bill: "farm.billTitle" },
              { fill: "farm.fill", masteries: "farm.fill.masteries" },
            ],
            ["manual.farm.billBrings", { brings: "farm.billBrings", sale: "farm.billSale" }],
            "manual.farm.list",
            "manual.farm.listFirst",
            ["manual.farm.waiting", {}, { bill: "farm.billTitle", start: "farm.start" }],
          ],
        },
      ],
    },
    {
      label: "farm.runTitle",
      groups: [
        {
          heading: "manual.farm.energyHead",
          shot: farm.RUN_SHOT,
          lines: [
            ["manual.farm.superRaid", { superRaid: "teamFight.superRaid" }],
            "manual.farm.superRaidNot",
            [
              "manual.farm.way",
              { way: "teamFight.title" },
              { auto: "teamFight.auto", best: "teamFight.best" },
            ],
            [
              "manual.farm.prePlay",
              { prePlay: "prePlay.label" },
              { on: "prePlay.on", search: "prePlay.search" },
            ],
            ["manual.farm.energy", { energy: "farm.energy" }],
            ["manual.farm.refill", { flasks: "farm.flasks", packs: "farm.packs" }],
            ["manual.farm.refillOrder", {}, { days: SOON_DAYS }],
            ["manual.farm.gems", { gems: "farm.gems", packs: "farm.packs" }],
            [
              "manual.farm.brewUse",
              { use: "farm.brewUse", own: "farm.brewUse.own", any: "farm.brewUse.any" },
              { tab: "farm.tab.food" },
            ],
            ["manual.farm.newFood", { newFood: "farm.newFood" }, { history: "farm.tab.history" }],
            [
              "manual.farm.shutdown",
              {
                shutdown: "farm.shutdownOn",
                failed: "farm.shutdownFailed",
                stop: "battleRun.stop",
                finish: "battleRun.finish",
              },
              { end: SHUTDOWN_ASK_MS.end / 1000 },
            ],
            "manual.routine.shutdownWindows",
            ["manual.routine.shutdownLocked", { locked: "routine.shutdownEven.locked" }],
            [
              "manual.farm.stepDown",
              { stepDown: "farm.stepDown" },
              { happened: "farm.happenedTitle" },
            ],
            ["manual.farm.stepDownForecast", {}],
          ],
          // On the run's own screen, while it plays.
          elsewhere: ["battleRun.stop", "battleRun.finish"],
        },
        {
          heading: "farm.stopTitle",
          shot: farm.RUN_SHOT,
          lines: [
            [
              "manual.farm.stop",
              {
                losses: "farm.stop.lossesInRow",
                noPoints: "farm.stop.noPointsInRow",
                battles: "farm.stop.battles",
              },
              { n: NEW_FARM_LOSSES, m: NEW_FARM_NO_POINTS },
            ],
            [
              "manual.farm.brewsOnly",
              { battles: "farm.stop.battles", brews: "farm.brewUse" },
              { off: "farm.brewUse.off", tab: "farm.tab.food" },
            ],
            [
              "manual.farm.stopAll",
              { goals: "farm.stop.goalsMet", nobody: "farm.stop.allMaxLevel" },
              {
                fill: "farm.fill",
                none: "farm.fill.none",
                masteries: "farm.fill.masteries",
                mastered: "farm.stop.allMastered",
              },
            ],
            ["manual.farm.silver", { silver: "farm.stop.silverGained" }],
            ["manual.farm.potions", { potions: "farm.stop.potionsGained" }],
            ["manual.farm.dropsEnergy", {}, { bill: "farm.billTitle" }],
            [
              "manual.farm.potionsOnly",
              { nobody: "farm.stop.allMaxLevel" },
              { fill: "farm.fill", none: "farm.fill.none" },
            ],
            ["manual.farm.stopsAt", { stopsAt: "farm.runStopsAt" }, { events: "farm.tab.events" }],
            [
              "manual.farm.reset",
              { reset: "panelReset.action" },
              {
                run: "farm.runTitle",
                raid: "teamFight.superRaid",
                brews: "farm.brewUse",
                off: "farm.brewUse.off",
                events: "farm.tab.events",
                gear: "farm.gearTitle",
              },
            ],
            [
              "manual.farm.resetMore",
              { reset: "panelReset.action" },
              {
                place: "farm.placeTitle",
                leveling: "farm.goalsTitle",
                eventsCard: "farm.eventsTitle",
                foodTab: "farm.tab.food",
              },
            ],
          ],
        },
        {
          heading: "farm.gearTitle",
          shot: farm.GEAR_SHOT,
          lines: [
            "manual.farm.gear",
            [
              "manual.farm.gearUpgrade",
              { upgrade: "farm.upgradeNew", check: "farm.bySellfile" },
              SELLFILE_CHECK_ARGS,
            ],
            [
              "manual.farm.gearSell",
              { sell: "farm.sellNew", check: "farm.bySellfile", order: "farm.sellOrder" },
              { stop: "battleRun.stop" },
            ],
            [
              "manual.farm.gearSafe",
              {},
              {
                guard: "settings.gearGuardTeams",
                neverSell: "settings.sellLocked",
                neverUpgrade: "settings.upgradeLocked",
              },
            ],
            ["manual.farm.gearEvent", { upgrade: "farm.upgradeNew" }],
          ],
        },
      ],
    },
    {
      label: "manual.farm.playTab",
      groups: [
        {
          heading: "farm.confirmTitle",
          shot: farm.START_SHOT,
          lines: [
            ["manual.farm.start", {}, { start: "farm.start", bill: "farm.billTitle" }],
            ["manual.farm.listEnergy", {}, { bill: "farm.billTitle" }],
            [
              "manual.farm.confirm",
              { confirm: "farm.confirmAction" },
              { plain: "farm.confirmActionPlain", yes: "confirm.yesWord" },
            ],
          ],
        },
        {
          heading: "manual.farm.playHead",
          shot: farm.PLAYING_SHOT,
          // The page's tab strip, above the run's cards.
          elsewhere: ["farm.tab.history"],
          lines: [
            [
              "manual.farm.running",
              {
                runs: "farm.tab.history",
                rules: "farm.rulesTitle",
                champs: "farm.champsTitle",
                dropped: "farm.histDropped",
                used: "farm.histUsed",
                happened: "farm.happenedTitle",
              },
            ],
            ["manual.farm.runningGear", { happened: "farm.happenedTitle" }],
            "manual.farm.pace",
            ["manual.farm.runTab", { runs: "farm.tab.history" }],
            "manual.farm.between",
            ["manual.farm.short", { happened: "farm.happenedTitle" }],
          ],
        },
        {
          heading: "manual.farm.stripHead",
          shot: farm.STRIP_SHOT,
          lines: [
            [
              "manual.farm.strip",
              { pause: "battleRun.pause", finish: "battleRun.finish", stop: "battleRun.stop" },
              { runs: "farm.tab.history" },
            ],
            [
              "manual.farm.presses",
              { pause: "battleRun.pause", finish: "battleRun.finish", stop: "battleRun.stop" },
              { farm: "status.farm" },
            ],
          ],
        },
      ],
    },
    {
      label: "manual.farm.foodTab",
      groups: [
        {
          heading: "farm.whoTitle",
          shot: farm.WHO_SHOT,
          lines: [
            [
              "manual.farm.food.who",
              { rarities: "farm.rarities", never: "farm.never", reserve: "farm.never.reserve" },
            ],
            "manual.farm.food.always",
            ["manual.farm.food.locked", { locked: "farm.never.locked" }],
            ["manual.farm.food.gear", {}, { gear: "farm.never.gear" }],
            ["manual.farm.food.guardian", {}, { guardian: "farm.never.guardian" }],
            ["manual.farm.food.lastCopy", { lastCopy: "farm.lastCopy" }],
            [
              "manual.farm.food.fusions",
              { fusion: "farm.never.fusion", pick: "farm.fusionsChoose" },
            ],
          ],
        },
        {
          heading: "farm.foodNow",
          shot: farm.FOOD_NOW_SHOT,
          lines: [
            ["manual.farm.food.now", { now: "farm.foodNow" }],
            [
              "manual.farm.food.nowFind",
              {
                filter: "common.filter",
                sort: "champTable.sortBy",
                rank: "filter.rank",
                rarity: "champTable.sortRarity",
                game: "champTable.inGameOrder",
              },
            ],
            ["manual.farm.food.nowSelect", { mark: "farm.markMenu" }],
            ["manual.farm.food.levels", { now: "farm.levelsTitle", first: "farm.levelsUntouched" }],
          ],
          // The Sort chip's choices and the selection's menu.
          elsewhere: [
            "filter.rank",
            "champTable.sortRarity",
            "champTable.inGameOrder",
            "farm.markMenu",
          ],
        },
        {
          heading: "farm.markMenu",
          shot: MARKS_SHOT,
          lines: [
            [
              "manual.farm.food.marks",
              { food: "farm.markFood", keep: "farm.markKeep", rules: "farm.markRules" },
            ],
            [
              "manual.farm.food.marksNot",
              { food: "farm.markFood" },
              {
                locked: "farm.never.locked",
                team: "farm.never.inTeam",
                guardian: "farm.never.guardian",
                gear: "farm.never.gear",
              },
            ],
          ],
        },
      ],
    },
    {
      label: "manual.farm.ranksTab",
      groups: [
        {
          heading: "farm.byRankTitle",
          shot: farm.RANK_SHOT,
          lines: [
            [
              "manual.farm.food.byRank",
              { use: "farm.useAs" },
              {
                rankUp: "farm.useAs.rankUp",
                xp: "farm.useAs.xp",
                none: "farm.useAs.none",
              },
            ],
            ["manual.farm.food.level", { level: "farm.levelTo" }],
            [
              "manual.farm.food.autoRankUp",
              { rankUp: "farm.autoRankUp", keep: "farm.keepFood" },
              { fill: "farm.fill", food: "farm.fill.food" },
            ],
            ["manual.farm.food.waste", { waste: "farm.xpWasteMax" }],
          ],
        },
        {
          heading: "farm.chickensTitle",
          shot: farm.CHICKENS_SHOT,
          lines: [["manual.farm.food.chickens", { order: "farm.chickensOrder" }]],
        },
        {
          heading: "farm.brewsTitle",
          shot: farm.BREWS_SHOT,
          lines: [
            "manual.farm.food.brews",
            ["manual.farm.food.barrels", { from: "farm.barrelFrom" }],
          ],
        },
      ],
    },
    {
      label: "farm.tab.events",
      groups: [
        {
          shot: farm.EVENTS_SHOT,
          lines: [
            "manual.farm.events",
            ["manual.farm.eventsPick", { target: "farm.eventTarget" }],
            "manual.farm.eventsPay",
            "manual.farm.eventsXp",
            ["manual.farm.eventsOthers", { others: "farm.eventsOthers" }],
            ["manual.farm.eventsScale", { scale: "farm.eventsUnfold" }],
          ],
        },
        {
          heading: "farm.eventsUnfold",
          shot: farm.SCALE_SHOT,
          lines: [
            ["manual.farm.eventsBattles", { fold: "farm.eventsFold" }],
            "manual.farm.eventsCount",
            "manual.farm.eventsTurns",
          ],
        },
      ],
    },
    {
      label: "farm.tab.history",
      groups: [
        {
          shot: farm.HISTORY_SHOT,
          lines: [
            ["manual.farm.history", {}, { keep: "backup.farmHistoryKeep" }],
            [
              "manual.farm.historyFarm",
              {
                played: "farm.histDid",
                ended: "farm.histEnded",
                took: "farm.tookEnergy",
                champs: "farm.champsTitle",
              },
              { missing: "farm.histMissing" },
            ],
            ["manual.farm.historyFarmed", { dropped: "farm.histDropped" }],
            [
              "manual.farm.historySpent",
              { silver: "farm.histSilver", dropped: "farm.histDropped", used: "farm.histUsed" },
            ],
            ["manual.farm.historyHappened", { happened: "farm.happenedTitle" }],
            [
              "manual.farm.historyGear",
              { dropped: "farm.histDropped", show: "farm.gearShow" },
              { shown: SHOWN },
            ],
          ],
        },
      ],
    },
  ],
};

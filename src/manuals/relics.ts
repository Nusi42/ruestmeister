import * as relics from "../manualShots/relics";
import type { PageManual } from "../pageManual";

export const RELICS_MANUAL: PageManual = {
  title: "manual.relics.title",
  tabs: [
    {
      label: "relics.tabRelics",
      groups: [
        {
          shot: relics.LIST_SHOT,
          lines: [
            "manual.relics.list",
            ["manual.relics.search", {}, { filter: "common.filter", clear: "filterBar.clear" }],
            "manual.relics.card",
            [
              "manual.relics.verdict",
              { mark: "relics.verdict" },
              {
                keep: "relics.verdictKeep",
                food: "relics.verdictFood",
                sell: "relics.verdictSell",
              },
            ],
            ["manual.relics.marks", {}, { keep: "relics.verdictKeep", food: "relics.verdictFood" }],
            ["manual.relics.marksMenu", { keep: "relics.markKeep", food: "relics.markFood" }],
          ],
          // Rows of the card's right-click menu.
          elsewhere: ["relics.markKeep", "relics.markFood"],
        },
        {
          heading: "relics.follow",
          shot: relics.FOLLOW_SHOT,
          lines: [
            ["manual.relics.follow", { off: "relics.followOff", show: "relics.followShow" }],
            "manual.relics.followFilter",
            ["manual.relics.sell", { tick: "relics.followTick", ticked: "relics.tickedMark" }],
            "manual.relics.sellNot",
            ["manual.relics.untick", { off: "relics.followOff", show: "relics.followShow" }],
          ],
        },
      ],
    },
    {
      label: "manual.relics.tabGrow",
      groups: [
        {
          heading: "manual.relics.goalHead",
          shot: relics.GOAL_SHOT,
          lines: [
            ["manual.relics.grow", { to: "relics.growTo", level: "relics.goalLevel" }],
            "manual.relics.growOwn",
          ],
        },
        {
          heading: "manual.relics.payHead",
          shot: relics.PAY_SHOT,
          lines: [
            "manual.relics.rankUp",
            [
              "manual.relics.ways",
              {
                pay: "relics.payWith",
                food: "relics.planSaveBasalt",
                mix: "relics.planBalanced",
                basalt: "relics.planSaveRelics",
              },
            ],
            [
              "manual.relics.mayUse",
              { may: "relics.mayUse", food: "relics.useFood", spare: "relics.useSpare" },
              { sell: "relics.verdictSell" },
            ],
            ["manual.relics.mayUseStart", { spare: "relics.useSpare" }],
            ["manual.relics.never", {}, { keep: "relics.verdictKeep" }],
          ],
        },
        {
          heading: "manual.relics.runHead",
          shot: relics.RUN_SHOT,
          lines: [
            ["manual.relics.run", { go: "relics.grow" }],
            "manual.relics.runSix",
            "manual.relics.made",
            [
              "manual.relics.keepAsFood",
              { keep: "relics.keepAsFood" },
              { food: "relics.verdictFood" },
            ],
            ["manual.relics.pick", { change: "relics.changeFood" }, { keep: "relics.verdictKeep" }],
            ["manual.relics.stop", { stop: "relics.stop" }],
            ["manual.relics.plan", { plan: "relics.plan", ledger: "relics.tabLedger" }],
          ],
          // Stop takes the Grow button's place during a run; the Ledger is
          // another tab of the page.
          elsewhere: ["relics.stop", "relics.tabLedger", "relics.keepAsFood"],
        },
        {
          heading: "manual.relics.lackHead",
          shot: relics.LACK_SHOT,
          lines: ["manual.relics.lack", ["manual.relics.lackSix", { may: "relics.mayUse" }]],
          // The setting is in the picture of "What a rank up uses" above.
          elsewhere: ["relics.mayUse"],
        },
      ],
    },
    {
      label: "relics.tabGemstones",
      groups: [
        {
          shot: relics.GEMS_SHOT,
          lines: [
            "manual.relics.gems",
            [
              "manual.relics.gemWorn",
              { worn: "filter.relic.gemWorn" },
              { filter: "common.filter" },
            ],
            ["manual.relics.gemNot", {}, { keep: "relics.verdictKeep" }],
          ],
          // An option inside the Filter panel.
          elsewhere: ["filter.relic.gemWorn"],
        },
        {
          heading: "manual.relics.gemSellHead",
          shot: relics.TICKED_SHOT,
          lines: [
            ["manual.relics.gemTick", { follow: "relics.follow" }, { relics: "relics.tabRelics" }],
            [
              "manual.relics.gemRules",
              { tick: "manual.relics.tickSell" },
              { sell: "relics.verdictSell" },
            ],
            ["manual.relics.gemUntick", { untick: "relics.untickAll" }],
          ],
        },
      ],
    },
    {
      label: "relics.tabRules",
      groups: [
        {
          heading: "relics.relicRules",
          shot: relics.RULES_SHOT,
          lines: [
            [
              "manual.relics.rules",
              {
                keep: "relics.verdictKeep",
                food: "relics.verdictFood",
                sell: "relics.verdictSell",
              },
            ],
            [
              "manual.relics.ruleCounts",
              {
                all: "relics.countAll",
                best: "relics.countBestEach",
                rest: "relics.countAllButBestEach",
                which: "relics.conditions",
              },
            ],
            "manual.relics.ruleBest",
            "manual.relics.ruleOrder",
            "manual.relics.ruleExample",
            "manual.relics.rulesWorn",
            ["manual.relics.countWorn", { keep: "relics.verdictKeep", worn: "relics.countWorn" }],
            ["manual.relics.hand", { hand: "relics.handRule" }, { relics: "relics.tabRelics" }],
            ["manual.relics.ruleEdit", { add: "relics.addRule" }],
            "manual.relics.defaults",
            ["manual.relics.reset", { reset: "panelReset.action" }, { food: "relics.verdictFood" }],
          ],
        },
        {
          heading: "relics.gemRules",
          shot: relics.GEM_RULES_SHOT,
          lines: [
            [
              "manual.relics.gemRule",
              { gems: "relics.gemRules", keep: "relics.verdictKeep", sell: "relics.verdictSell" },
            ],
            "manual.relics.gemDefaults",
            ["manual.relics.gemReset", { reset: "panelReset.action" }],
          ],
        },
      ],
    },
    {
      label: "relics.tabLedger",
      groups: [
        {
          heading: "relics.plans",
          shot: relics.PLANS_SHOT,
          lines: [
            [
              "manual.relics.ledger",
              { up: "common.moveUp", down: "common.moveDown", bin: "relics.unplan" },
            ],
            ["manual.relics.getsTo", { gets: "relics.getsTo" }],
          ],
        },
        {
          heading: "relics.perRank",
          shot: relics.PER_RANK_SHOT,
          lines: [
            ["manual.relics.perRank", { need: "relics.plansNeed", left: "relics.leftOver" }],
            [
              "manual.relics.perRankAll",
              { food: "relics.verdictFood" },
              { may: "relics.mayUse", sell: "relics.verdictSell" },
            ],
          ],
        },
        {
          heading: "relics.growEvery",
          shot: relics.EVERY_SHOT,
          lines: [
            ["manual.relics.every", { go: "relics.growEvery" }],
            ["manual.relics.everyPays", {}, { mix: "relics.planBalanced", may: "relics.mayUse" }],
          ],
        },
      ],
    },
  ],
};

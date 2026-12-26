import {
  MIRROR_SELL_SHOT,
  MIRROR_SHOT,
  TICK_SHOT,
  UPGRADE_SHOT,
  UPGRADING_SHOT,
  VERDICT_FILTER_SHOT,
  VERDICT_SHOT,
} from "../manualShots/gear";
import { SELLFILE_CHECK_ARGS } from "../farm/gear";
import { ASCEND_MIN_LEVEL, MAX_LEVEL } from "../optimizer/model";
import { USAGE_DAYS } from "../usage";
import type { PageManual } from "../pageManual";

export const GEAR_MANUAL: PageManual = {
  title: "manual.gear.title",
  tabs: [
    {
      label: "filter.sellfile",
      groups: [
        {
          shot: VERDICT_SHOT,
          lines: [
            ["manual.gear.sf.what", { creator: "nav.sellfileCreator" }],
            "manual.gear.sf.colour",
            ["manual.gear.sf.rule", { unmatched: "gearDetail.sfcUnmatched" }],
          ],
          elsewhere: ["nav.sellfileCreator"],
        },
        {
          heading: "common.filter",
          shot: VERDICT_FILTER_SHOT,
          lines: [
            [
              "manual.gear.sf.filter",
              {
                keep: "filter.gear.sfcKeep",
                sell: "filter.gear.sfcSell",
                safeguarded: "filter.gear.sfcSafeguarded",
                scope: "filter.gear.scope",
              },
            ],
            [
              "manual.gear.sf.chance",
              { chance: "filter.gear.improve", show: "filter.gear.improveShow" },
              { max: MAX_LEVEL, sort: "filter.gear.improveSort" },
            ],
          ],
        },
      ],
    },
    {
      label: "manual.gear.tab.sell",
      groups: [
        {
          shot: TICK_SHOT,
          lines: [
            [
              "manual.gear.tick.what",
              {
                artifacts: "manual.gear.tick.artifacts",
                accessories: "manual.gear.tick.accessories",
              },
            ],
            "manual.gear.tick.others",
            ["manual.gear.tick.untick", { untick: "sellStage.unstageAll" }],
          ],
        },
        {
          heading: "manual.gear.tick.keptHeading",
          shot: TICK_SHOT,
          lines: [
            [
              "manual.gear.tick.kept",
              { neverSell: "settings.sellLocked" },
              { guard: "settings.gearGuardTeams" },
            ],
            "manual.gear.tick.keptPick",
            "manual.gear.tick.inbox",
          ],
          // Which tags never sell is set in Settings.
          elsewhere: ["settings.sellLocked"],
        },
      ],
    },
    {
      label: "sellStage.mirror",
      groups: [
        {
          shot: MIRROR_SHOT,
          lines: [
            ["manual.gear.mirror.what", { mirror: "sellStage.mirror" }],
            "manual.gear.mirror.both",
            "manual.gear.mirror.away",
          ],
        },
        {
          heading: ["manual.gear.mirror.sellHeading", { mirror: "sellStage.mirror" }],
          shot: MIRROR_SELL_SHOT,
          lines: [
            "manual.gear.mirror.sell",
            ["manual.gear.mirror.hidden", {}, { clear: "common.clearSelection" }],
            [
              "manual.gear.mirror.family",
              {},
              { artifacts: "filter.gear.artifacts", accessories: "filter.gear.accessories" },
            ],
            ["manual.gear.mirror.kept", { mirror: "sellStage.mirror" }],
            ["manual.gear.mirror.creator", { creator: "nav.sellfileCreator" }],
            ["manual.gear.mirror.end", { mirror: "sellStage.mirror" }],
          ],
          elsewhere: ["nav.sellfileCreator"],
        },
      ],
    },
    {
      label: "manual.gear.tab.upgrade",
      groups: [
        {
          shot: UPGRADE_SHOT,
          lines: [
            ["manual.gear.up.open", { open: "upgradeRun.open", start: "upgradeRun.start" }],
            ["manual.gear.up.which", { open: "upgradeRun.open" }],
            [
              "manual.gear.up.target",
              { target: "upgradeRun.target" },
              { max: MAX_LEVEL, ascend: ASCEND_MIN_LEVEL },
            ],
            [
              "manual.gear.up.held",
              { neverUpgrade: "settings.upgradeLocked", start: "upgradeRun.start" },
            ],
            [
              "manual.gear.up.sell",
              { sell: "upgradeRun.sell", mode: "upgradeRun.mode", modeSell: "upgradeRun.sell" },
              SELLFILE_CHECK_ARGS,
            ],
            ["manual.gear.up.sellCards", { sell: "upgradeRun.sell" }],
            [
              "manual.gear.up.sellKept",
              { neverSell: "settings.sellLocked" },
              { guard: "settings.gearGuardTeams" },
            ],
            ["manual.gear.up.event", { stopAt: "manual.gear.up.stopMid", farm: "nav.farm" }],
            ["manual.gear.up.stats", { open: "upgradeRun.open", stats: "gearStats.open" }],
          ],
          // Another page, and Settings.
          elsewhere: ["nav.farm", "settings.sellLocked"],
        },
        {
          heading: "manual.gear.up.runHeading",
          shot: UPGRADING_SHOT,
          lines: [
            ["manual.gear.up.strip", { show: "run.show" }, { sell: "upgradeRun.sell" }],
            "manual.gear.up.silver",
            ["manual.gear.up.stop", { stop: "upgradeRun.stop" }],
          ],
        },
      ],
    },
    {
      label: "manual.gear.tab.find",
      groups: [
        {
          shot: VERDICT_SHOT,
          lines: [
            ["manual.gear.used", {}, { recent: USAGE_DAYS.month, old: USAGE_DAYS.quarter }],
            ["manual.gear.usedFilter", {}, { used: "usage.lastUsed" }],
            [
              "manual.gear.tags",
              {},
              {
                by: "gearGrid.selectByTag",
                neverSell: "settings.sellLocked",
                neverUpgrade: "settings.upgradeLocked",
              },
            ],
          ],
        },
      ],
    },
  ],
};

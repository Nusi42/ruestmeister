import { LIST_SHOT, MARKS_SHOT, MENU_SHOT } from "../manualShots/champions";
import type { PageManual } from "../pageManual";
import { USAGE_DAYS } from "../usage";

export const CHAMPIONS_MANUAL: PageManual = {
  title: "manual.champions.title",
  tabs: [
    {
      label: "manual.champions.tab.list",
      groups: [
        {
          heading: "manual.champions.selectHeading",
          shot: LIST_SHOT,
          lines: [
            "manual.champions.select",
            "manual.champions.card",
            ["manual.champions.by", { by: "champTable.selectByTeamOrTag" }],
            ["manual.champions.only", { only: "select.onlySelected" }],
          ],
        },
        {
          heading: "manual.champions.viewsHeading",
          shot: LIST_SHOT,
          lines: [
            [
              "manual.champions.views",
              {
                portraits: "champTable.portraitsOnly",
                table: "champTable.tableWithStats",
                cards: "champTable.fullCards",
              },
            ],
            ["manual.champions.alt", { alt: "champTable.altForms" }],
          ],
        },
      ],
    },
    {
      label: "manual.champions.tab.find",
      groups: [
        {
          heading: "manual.champions.findHeading",
          shot: LIST_SHOT,
          lines: [
            [
              "manual.champions.masteries",
              { filter: "common.filter" },
              {
                masteries: "filter.masteries",
                learned: "filter.champ.masteriesLearned",
                full: "filter.champ.fullMasteries",
                partial: "filter.champ.partialMasteries",
                none: "filter.champ.noMasteries",
                column: "champTable.colMastery",
              },
            ],
            ["manual.champions.effects", {}, { effects: "filter.champ.effectsSection" }],
            [
              "manual.champions.used",
              {},
              { used: "usage.lastUsed", recent: USAGE_DAYS.month, old: USAGE_DAYS.quarter },
            ],
            ["manual.champions.copies", {}, { copies: "filter.copies" }],
            ["manual.champions.foodFilter", {}, { food: "filter.food", farm: "nav.farm" }],
            ["manual.champions.guardian", {}, { guardian: "filter.guardian" }],
          ],
        },
        {
          heading: "savedFilter.manageTitle",
          shot: LIST_SHOT,
          lines: [
            [
              "manual.champions.saved",
              { filter: "common.filter" },
              {
                saveAs: "savedFilter.saveAs",
                pin: "savedFilter.pinToBar",
              },
            ],
            "manual.champions.savedWhere",
          ],
        },
      ],
    },
    {
      label: "manual.champions.tab.menu",
      groups: [
        {
          heading: "manual.champions.optimizeHeading",
          shot: MENU_SHOT,
          lines: [
            "manual.champions.menu",
            "manual.champions.one",
            ["manual.champions.several", { these: "champTable.optimizeThese" }],
            ["manual.champions.queue", { queue: "champTable.queueAdd", solo: "queue.groupSolo" }],
            ["manual.champions.clear", { clear: "champTable.clearSettings" }],
          ],
          elsewhere: ["queue.groupSolo"],
        },
        {
          heading: "manual.champions.gearHeading",
          shot: MENU_SHOT,
          lines: [
            ["manual.champions.team", { team: "champTable.addToTeam" }],
            ["manual.champions.fill", { fill: "champTable.fillEmptySlots" }],
            [
              "manual.champions.tags",
              { tags: "champMenu.tags", edit: "tags.edit", by: "champTable.selectByTeamOrTag" },
            ],
            [
              "manual.champions.copyNumbers",
              { number: "champMenu.copyNumber" },
              { setting: "settings.tellCopies" },
            ],
          ],
          // Edit tags… stands in the Tags submenu, which the shot does not open;
          // nobody in the example has a copy, so no Copy number either.
          elsewhere: ["champTable.selectByTeamOrTag", "tags.edit", "champMenu.copyNumber"],
        },
        {
          heading: "manual.champions.lookHeading",
          shot: MENU_SHOT,
          lines: [
            [
              "manual.champions.look",
              {},
              { masteries: "champTable.masteries", skills: "champTable.skills" },
            ],
            ["manual.champions.elsewhere", {}, { show: "champMenu.showOnChampions" }],
          ],
        },
      ],
    },
    {
      label: "manual.champions.tab.marks",
      groups: [
        {
          shot: MARKS_SHOT,
          lines: [
            [
              "manual.champions.lock",
              { lock: "champMenu.lock" },
              { unlock: "champMenu.unlock", lockTick: "farm.never.locked" },
            ],
            ["manual.champions.mark", { mark: "farm.markMenu" }],
            ["manual.champions.food", { food: "farm.markFood" }],
            [
              "manual.champions.foodNever",
              {},
              {
                team: "farm.never.inTeam",
                guardian: "farm.never.guardian",
                gear: "farm.never.gear",
              },
            ],
            ["manual.champions.keep", { keep: "farm.markKeep", rules: "farm.markRules" }],
          ],
        },
      ],
    },
  ],
};

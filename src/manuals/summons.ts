import * as summons from "../manualShots/summons";
import { NEXT_MANY, RECENT_SUMMONS, SPREAD_OF_10 } from "../summons/odds";
import type { PageManual } from "../pageManual";

export const SUMMONS_MANUAL: PageManual = {
  title: "manual.summons.title",
  tabs: [
    {
      label: "manual.summons.tabCard",
      groups: [
        {
          heading: "manual.summons.countsHead",
          shot: summons.CARD_SHOT,
          lines: [
            "manual.summons.what",
            ["manual.summons.count", { count: "summons.countHead" }],
            "manual.summons.watch",
            "manual.summons.set",
            ["manual.summons.faces", { recent: "manual.summons.recent" }, { n: RECENT_SUMMONS }],
          ],
        },
        {
          heading: "manual.summons.oddsHead",
          shot: summons.CARD_SHOT,
          lines: [
            [
              "manual.summons.odds",
              { next: "summons.next", beside: "manual.summons.manyHead" },
              { many: NEXT_MANY },
            ],
            ["manual.summons.all", { all: "summons.allHeadBare" }],
            ["manual.summons.haul", {}, { share: SPREAD_OF_10 }],
            ["manual.summons.dash", {}, { all: "summons.allHeadBare" }],
            ["manual.summons.you", { you: "summons.youHead", seen: "summons.seenLabel" }],
            ["manual.summons.last", { last: "summons.lastHead" }],
          ],
        },
        {
          heading: "summons.mercyHead",
          shot: summons.CARD_SHOT,
          lines: [
            [
              "manual.summons.mercy",
              {
                wait: "summons.mercyInName",
                on: "summons.certainInName",
                none: "summons.noMercy",
              },
            ],
          ],
        },
      ],
    },
    {
      label: "manual.summons.tabRings",
      groups: [
        {
          shot: summons.RINGS_SHOT,
          lines: [
            "manual.summons.ringsWhat",
            [
              "manual.summons.ringsParts",
              {
                count: "manual.summons.ringCount",
                tick: "manual.summons.ringTick",
                stretch: "manual.summons.ringStretch",
              },
            ],
            "manual.summons.ringsNot",
            "manual.summons.ringsNoMercy",
          ],
        },
        { shot: summons.RINGS_MERCY_SHOT, lines: ["manual.summons.ringsGlow"] },
      ],
    },
    {
      label: "manual.summons.tabSpecial",
      groups: [
        {
          heading: "manual.summons.eventHead",
          shot: summons.EVENT_SHOT,
          lines: [["manual.summons.event", { event: "summons.event" }]],
        },
        {
          heading: "manual.summons.eventsHead",
          shot: summons.EVENTS_SHOT,
          lines: ["manual.summons.events"],
        },
        {
          heading: "manual.summons.gameHead",
          shot: summons.REMNANT_SHOT,
          lines: ["manual.summons.game", "manual.summons.prism"],
        },
      ],
    },
  ],
};

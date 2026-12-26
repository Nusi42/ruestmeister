import { FEED_SHOT, NAV_MIRROR_SHOT, VERDICT_SHOT } from "../manualShots/gear";
import type { PageManual } from "../pageManual";

/** What the app does around the creator. The creator's own screen is another
 *  program's and explains itself. */
export const SFC_MANUAL: PageManual = {
  title: "manual.sfc.title",
  tabs: [
    {
      label: "nav.sellfileCreator",
      groups: [
        {
          shot: VERDICT_SHOT,
          lines: [
            "manual.sfc.what",
            ["manual.sfc.gear", { gear: "nav.gear" }],
            "manual.gear.sf.colour",
            ["manual.sfc.farm", { farm: "nav.farm" }],
          ],
          elsewhere: ["nav.gear", "nav.farm"],
        },
        {
          heading: "manual.sfc.mirrorHeading",
          shot: NAV_MIRROR_SHOT,
          lines: [
            ["manual.sfc.select", { gear: "nav.gear", mirror: "sellStage.mirror" }],
            "manual.sfc.view",
            "manual.sfc.sell",
            ["manual.sfc.counts", { mirror: "sellStage.mirror" }],
            ["manual.sfc.held", { mirror: "sellStage.mirror" }],
          ],
          elsewhere: ["nav.gear"],
        },
        {
          heading: "manual.sfc.feedHeading",
          shot: FEED_SHOT,
          lines: [
            ["manual.sfc.feed", { creator: "status.creator" }],
            ["manual.sfc.pause", { creator: "status.creator" }],
          ],
        },
      ],
    },
  ],
};

import { FIGHT_SHOT, PICKERS_SHOT, PLACES_SHOT } from "../manualShots/places";
import type { PageManual } from "../pageManual";

export const PLACES_MANUAL: PageManual = {
  title: "manual.places.title",
  tabs: [
    {
      label: "manual.places.tab.find",
      groups: [
        {
          shot: PLACES_SHOT,
          lines: [
            "manual.places.find",
            ["manual.places.search", { search: "stagePick.searchPlaceholder" }],
          ],
        },
        {
          heading: "manual.places.gameHeading",
          shot: PLACES_SHOT,
          lines: [
            ["manual.places.inGame", { inGame: "stagePick.inGame" }],
            ["manual.places.go", { go: "common.goThere" }],
            ["manual.places.goDead", { go: "common.goThere" }],
          ],
        },
      ],
    },
    {
      label: "manual.places.tab.fight",
      groups: [
        {
          shot: FIGHT_SHOT,
          lines: [
            [
              "manual.places.show",
              {
                difficulty: "stagePick.difficulty",
                stage: "stagePick.stage",
                round: "stagePick.round",
              },
            ],
            "manual.places.stats",
            ["manual.places.highest", { highest: "common.stageHighest" }],
          ],
        },
        {
          heading: "manual.places.needHeading",
          shot: FIGHT_SHOT,
          lines: [
            ["manual.places.needAcc", { acc: "manual.places.needAccMid" }],
            ["manual.places.needRes", { res: "manual.places.needResMid" }],
            [
              "manual.places.needSet",
              { land: "settings.accuracyFor", resist: "settings.resistanceFor" },
            ],
          ],
          elsewhere: ["settings.accuracyFor", "settings.resistanceFor"],
        },
        {
          heading: "manual.places.starHeading",
          shot: FIGHT_SHOT,
          lines: [
            ["manual.places.star", { star: "stagePick.saveFavoriteAria" }],
            [
              "manual.places.starStage",
              { stage: "stagePick.saveStageFavoriteAria", highest: "common.stageHighest" },
            ],
          ],
        },
      ],
    },
    {
      label: "manual.places.tab.more",
      groups: [
        {
          shot: PICKERS_SHOT,
          lines: [
            ["manual.places.affinity", { affinity: "stagePick.axisAffinity" }],
            ["manual.places.rotation", { rotation: "stagePick.axisRotation" }],
            ["manual.places.node", { node: "stagePick.node", which: "stagePick.whichOne" }],
          ],
        },
      ],
    },
  ],
};

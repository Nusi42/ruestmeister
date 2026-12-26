import {
  INDEX_FILTERS_SHOT,
  INDEX_SHOT,
  MODEL_SHOT,
  SOULS_FILTERS_SHOT,
  SOULS_SHOT,
} from "../manualShots/champions";
import type { PageManual } from "../pageManual";

export const INDEX_MANUAL: PageManual = {
  title: "manual.index.title",
  tabs: [
    {
      label: "nav.index",
      groups: [
        {
          shot: INDEX_SHOT,
          lines: ["manual.index.list", ["manual.index.skills", { skills: "champTable.skills" }]],
          elsewhere: ["champTable.skills"],
        },
        {
          heading: "manual.index.modelHeading",
          shot: MODEL_SHOT,
          lines: [
            ["manual.index.model", { model: "model.title" }],
            ["manual.index.modelLook", { reset: "model.reset" }],
            [
              "manual.index.modelForm",
              { form: "model.form", background: "model.background", motion: "model.motion" },
            ],
            ["manual.index.modelMix", { mix: "model.mix", reset: "model.reset" }],
            "manual.index.modelFiles",
          ],
        },
        {
          heading: "manual.index.filterHeading",
          shot: INDEX_FILTERS_SHOT,
          lines: [
            "manual.index.filter",
            ["manual.index.have", { roster: "filter.roster", copies: "filter.copies" }],
          ],
        },
      ],
    },
    {
      label: "souls.tile",
      groups: [
        {
          shot: SOULS_SHOT,
          lines: [["manual.index.souls", { souls: "souls.tile" }], "manual.index.soulLine"],
        },
        {
          heading: "manual.index.soulGameHeading",
          shot: SOULS_SHOT,
          lines: [
            ["manual.index.soulTick", { soul: "manual.index.soulMid" }],
            "manual.index.soulKept",
            [
              "manual.index.soulSelect",
              {
                all: "common.selectAll",
                invert: "common.invertSelection",
                clear: "common.clearSelection",
              },
            ],
            ["manual.index.soulAwaken", { copy: "manual.index.copyMid" }],
          ],
        },
        {
          heading: "manual.index.soulFiltersHeading",
          shot: SOULS_FILTERS_SHOT,
          elsewhere: ["settings.championStats"],
          lines: [
            [
              "manual.index.soulFilters",
              {
                grade: "filter.soulGrade",
                awakened: "filter.soulAwakened",
                extra: "filter.soulExtra",
              },
            ],
            ["manual.index.soulExtra", { stats: "settings.championStats" }],
            ["manual.index.soulExample", { awakened: "filter.soulAwakened" }],
          ],
        },
      ],
    },
  ],
};

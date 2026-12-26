// Relics, Basalt and Starstones as words in a sentence, each in its own
// colour wherever a text weighs them against each other: what something
// costs, uses or can be replaced with (docs/ui-rules.md). The catalog
// sentence holds a slot per item, so a control's name that contains the same
// word ("Relics first") is never touched and keeps the control's blue.
import { Fragment, type ReactNode } from "react";
import Box from "@mui/material/Box";
import { hoverMarks } from "../components";
import { tNodes, type I18nKey, type TParams, type TranslateFn } from "../i18n";
import { RELIC_ITEM_COLORS } from "../theme";

/** The items' words, coloured: what `itemText` fills its slots with. */
export function itemWords(t: TranslateFn) {
  const word = (of: keyof typeof RELIC_ITEM_COLORS, key: I18nKey, params?: TParams) => (
    <Box component="span" sx={{ color: RELIC_ITEM_COLORS[of] }}>
      {t(key, params)}
    </Box>
  );
  return {
    relic: word("relic", "relics.relicWordMid"),
    relics: word("relic", "relics.relicsWordMid"),
    basalt: word("basalt", "relics.basaltWord"),
    relicOfRank: (rank: number) => word("relic", "relics.relicOfRankMid", { rank }),
    relicsOfRank: (rank: number) => word("relic", "relics.relicsOfRankMid", { rank }),
    basaltOfRank: (rank: number) => word("basalt", "relics.basaltOfRankMid", { rank }),
    relicCount: (count: number) => word("relic", "relics.relicsCountWord", { count }),
    basaltCount: (count: number) => word("basalt", "relics.basaltCountWord", { count }),
    starstoneCount: (count: number) => word("starstone", "relics.starstonesWord", { count }),
  };
}

/** A catalog sentence with its items coloured and the controls it quotes in
 *  the control's blue. */
export function itemText(
  t: TranslateFn,
  key: I18nKey,
  params: TParams,
  items: Record<string, ReactNode>,
): ReactNode {
  return tNodes(t, key, params, items).map((part, i) => (
    <Fragment key={i}>{hoverMarks(part)}</Fragment>
  ));
}

// The "Last used" mark: a clock glyph and a short age, coloured by how
// fresh it is, with the last fight on hover — champion, stage, when, and how
// many recorded fights. One drawing for the gear
// card and the champion card.

import type { ReactNode } from "react";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import HistoryRounded from "@mui/icons-material/HistoryRounded";
import HistoryToggleOffRounded from "@mui/icons-material/HistoryToggleOffRounded";
import TodayRounded from "@mui/icons-material/TodayRounded";
import type { HeroRow } from "./api";
import { Explainer, IconLabelPlate, whenAge, WhenTip } from "./components";
import { fightPlaceLabel } from "./fightPlace";
import { useT, type TranslateFn } from "./i18n";
import { champDisplayShortName, type AccountData } from "./optimizer/model";
import { CONTROLS, TABULAR } from "./theme";
import { usageFreshness, type UsageEntry } from "./usage";
import { DAY_MS } from "./timeUnits";

const COLOR = {
  recent: "success.main",
  plain: "text.secondary",
  stale: "warning.main",
  never: "text.disabled",
} as const;

/** The hover for one entry (or none: never used) — a titled plate, one
 *  fact per line: who and where, when, how many recorded battles. */
export function usageHover(
  t: TranslateFn,
  e: UsageEntry | undefined,
  data: AccountData,
  heroOf: (typeId: number) => HeroRow | undefined,
  /** The champion's own mark names no wearer — it is her. */
  withWearer: boolean,
): ReactNode {
  if (!e || e.lastMs <= 0)
    return <IconLabelPlate label={t("usage.lastUsed")} detail={t("usage.hoverNever")} />;
  const champ = withWearer ? data.champions.find((c) => c.id === e.heroId) : undefined;
  const who = withWearer
    ? champ
      ? champDisplayShortName(champ, heroOf, t)
      : (heroOf(e.typeId)?.name ?? t("champion.gone"))
    : null;
  // A list of names, joined once; each fact its own line.
  const whoWhere = [who, fightPlaceLabel(t, e.stageId)].filter(Boolean).join(" · ");
  const lines: ReactNode[] = [
    whoWhere,
    <WhenTip key="when" ms={e.lastMs} />,
    t("usage.hoverCount", { count: e.fights }),
  ];
  return (
    <IconLabelPlate
      label={t("usage.lastUsed")}
      detail={lines
        .filter((l) => l !== "")
        .map((l, i) => (
          <Box key={i} component="span" sx={{ display: "block" }}>
            {l}
          </Box>
        ))}
    />
  );
}

export function UsageMark({
  entry,
  nowMs,
  data,
  heroOf,
  withWearer,
}: {
  entry: UsageEntry | undefined;
  nowMs: number;
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
  withWearer: boolean;
}) {
  const t = useT();
  const last = entry?.lastMs ?? 0;
  const age = last > 0 ? whenAge(t, last, nowMs) : t("when.neverMid");
  // Today and never are a glyph of their own, no word:
  // the two ends of the scale read at a glance, and the word
  // stays in the hover and the spoken name. Every age between is the clock
  // and the age.
  // `whenAge`'s "today" is under one day; decided by the time, never by the word.
  const Glyph = last <= 0 ? HistoryToggleOffRounded : nowMs - last < DAY_MS ? TodayRounded : null;
  const color = COLOR[usageFreshness(last, nowMs)];
  return (
    <Explainer tip={usageHover(t, entry, data, heroOf, withWearer)}>
      {Glyph ? (
        <Box component="span" role="img" aria-label={age} sx={{ display: "inline-flex", color }}>
          <Glyph sx={{ fontSize: CONTROLS.actionGlyph }} />
        </Box>
      ) : (
        <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center", color }}>
          <HistoryRounded sx={{ fontSize: CONTROLS.microFont }} />
          <Typography component="span" sx={{ fontSize: CONTROLS.microFont, ...TABULAR }}>
            {age}
          </Typography>
        </Stack>
      )}
    </Explainer>
  );
}

/**
 * Never / % / Always, shown on real grants: one row
 * per KIND of effect — a condition, a chance, damage taken, stacks, a count —
 * with what Always and a share make of it. A table, not prose: the reader
 * compares across a row. The grants are named by id in the SSOT
 * (`effectExamples`) and read from the corpora, so the names are the game's.
 */
import Box from "@mui/material/Box";
import Divider from "@mui/material/Divider";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { hoverMarks } from "../components";
import gameSurface from "../gameSurface";
import { useT, type I18nKey } from "../i18n";
import { CONTROLS } from "../theme";
import { blessingInfo, MASTERY_BY_ID } from "./model";

const EX = gameSurface.effectExamples;

type Row = { name: string | null | undefined; what: I18nKey; always: I18nKey; share: I18nKey };

function rows(): Row[] {
  const mastery = (id: number) => MASTERY_BY_ID.get(id)?.name;
  const blessing = (id: number) => blessingInfo(id)?.name;
  return [
    {
      name: mastery(EX.masteries.condition),
      what: "effects.ex.conditionWhat",
      always: "effects.ex.conditionAlways",
      share: "effects.ex.conditionShare",
    },
    {
      name: mastery(EX.masteries.chance),
      what: "effects.ex.chanceWhat",
      always: "effects.ex.chanceAlways",
      share: "effects.ex.chanceShare",
    },
    {
      name: mastery(EX.masteries.taken),
      what: "effects.ex.takenWhat",
      always: "effects.ex.takenAlways",
      share: "effects.ex.takenShare",
    },
    {
      name: blessing(EX.blessings.stacks),
      what: "effects.ex.stacksWhat",
      always: "effects.ex.stacksAlways",
      share: "effects.ex.stacksShare",
    },
    {
      name: blessing(EX.blessings.count),
      what: "effects.ex.countWhat",
      always: "effects.ex.countAlways",
      share: "effects.ex.countShare",
    },
  ];
}

/** The examples table — for a card's hover and the page manual alike. Each
 *  example is a block: its name, what it does in grey, then what Always and
 *  a share of hits make of it side by side. */
export function EffectExamples() {
  const t = useT();
  const cell = (head: I18nKey, body: I18nKey) => (
    <Box>
      <Typography variant="label" component="div" sx={{ color: "text.secondary" }}>
        {t(head)}
      </Typography>
      <Typography variant="hint" component="div">
        {t(body)}
      </Typography>
    </Box>
  );
  return (
    <Stack divider={<Divider flexItem />} spacing={CONTROLS.gap.wrap}>
      {rows()
        .filter((r) => r.name)
        .map((r) => (
          <Box key={r.what}>
            <Typography variant="body" component="div">
              {r.name}
            </Typography>
            <Typography variant="hint" component="div" sx={{ color: "text.secondary" }}>
              {hoverMarks(t(r.what, { own: t("scenario.ownChampion") }))}
            </Typography>
            <Box
              sx={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                columnGap: CONTROLS.gap.toolbar,
                mt: CONTROLS.gap.wrap,
              }}
            >
              {cell("effects.modeAlways", r.always)}
              {cell("effects.ex.colShare", r.share)}
            </Box>
          </Box>
        ))}
    </Stack>
  );
}

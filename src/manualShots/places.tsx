/**
 * The Places page as its manual shows it (`pageManual.tsx`): the real place
 * picker, opened on a few of the game's own places.
 */
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import gameSurface from "../gameSurface";
import { stageShape, STAGE_TREE } from "../optimizer/model";
import type { ManualShot } from "../pageManual";
import { StagePickerDialog } from "../stagePicker";
import { CONTROLS } from "../theme";
import { useHeroRows } from "./champions";

/** An area's first place. */
const placeIn = (area: string) => ({
  region: STAGE_TREE.find((a) => a.key === area)?.regions[0]?.key,
});
const { demonLord, hydra } = gameSurface.clanBoss.bosses;
const CAMPAIGN = { region: STAGE_TREE[0].regions[0].key };
const DEMON_LORD = placeIn(demonLord.area);
const HYDRA = placeIn(hydra.area);
/** On a kind of node there are several of. */
const FOREST = {
  ...placeIn(STAGE_TREE.find((a) => stageShape(a.key) === "roguelike")?.key ?? ""),
  stage: 1,
};

const PAGE_H = 640;
const WIDE = CONTROLS.cardGrid.sheetMaxW + CONTROLS.runRail;

function Page() {
  const heroOf = useHeroRows();
  return (
    <Box sx={{ height: PAGE_H, display: "flex" }}>
      <StagePickerDialog initial={CAMPAIGN} aim="stage" heroOf={heroOf} />
    </Box>
  );
}

export const PLACES_SHOT: ManualShot = { width: WIDE, Shot: Page };

function Fight() {
  const heroOf = useHeroRows();
  return <StagePickerDialog initial={CAMPAIGN} aim="stage" heroOf={heroOf} example="fight" />;
}

export const FIGHT_SHOT: ManualShot = { width: CONTROLS.cardGrid.sheetMaxW, Shot: Fight };

function Pickers() {
  const heroOf = useHeroRows();
  return (
    <Stack spacing={CONTROLS.gap.section}>
      {[DEMON_LORD, HYDRA, FOREST].map((at) => (
        <StagePickerDialog
          key={at.region}
          initial={at}
          aim="stage"
          heroOf={heroOf}
          example="pickers"
        />
      ))}
    </Stack>
  );
}

export const PICKERS_SHOT: ManualShot = { width: CONTROLS.slots.filterPanel, Shot: Pickers };

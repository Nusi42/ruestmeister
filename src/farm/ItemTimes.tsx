/** An item and how many: its picture (the game's name on hover) and
 *  "× 2". The brew rows of the Farm page and its confirm dialog. */
import type { ReactNode } from "react";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useT } from "../i18n";
import { ItemIcon } from "../icons";
import { CONTROLS, TABULAR } from "../theme";

export function ItemTimes(props: {
  item: string;
  count: number;
  /** The picture of what is no item, a mastery scroll. */
  icon?: ReactNode;
}) {
  const t = useT();
  return (
    <Stack
      direction="row"
      component="span"
      sx={{ alignItems: "center", gap: CONTROLS.gap.wrap }}
      data-item={props.item}
    >
      {props.icon ?? <ItemIcon item={props.item} size={CONTROLS.itemIcon} named />}
      <Typography variant="body" component="span" sx={TABULAR}>
        {t("farm.itemTimes", { count: props.count })}
      </Typography>
    </Stack>
  );
}

// THE dialog that names a NEW team: the app's one
// name dialog, team words for the die, and the team's group picked right
// under the name instead of on the Teams page afterwards. Every place a team
// is born through a name uses it — New team, both Save as team dialogs, both
// Add to a new team — so the group is offered the same way everywhere.

import { useState, type ComponentProps } from "react";
import MenuItem from "@mui/material/MenuItem";
import TextField from "@mui/material/TextField";
import { NameDialog } from "./components";
import { useT } from "./i18n";
import type { TeamGroup } from "./optimizer/model";

/** The select's value for "no group" — MUI's select shows nothing for "". */
const NO_GROUP = "none";

export function TeamNameDialog(
  props: Omit<ComponentProps<typeof NameDialog>, "kind" | "extra" | "onSubmit"> & {
    /** The account's groups, in their order. None: no picker at all — an
     *  account that never made a group has nothing to pick. */
    groups: readonly TeamGroup[];
    /** The trimmed name, and the group picked (null = none). */
    onSubmit: (name: string, group: string | null) => void;
  },
) {
  const t = useT();
  const { groups, onSubmit, ...rest } = props;
  // Starts on no group every time: saving without a
  // pick works exactly as before the picker was here.
  const [group, setGroup] = useState<string | null>(null);
  return (
    <NameDialog
      {...rest}
      kind="team"
      extra={() =>
        groups.length > 0 && (
          <TextField
            select
            label={t("teams.groupField")}
            value={group ?? NO_GROUP}
            onChange={(e) => setGroup(e.target.value === NO_GROUP ? null : e.target.value)}
          >
            <MenuItem value={NO_GROUP}>{t("teams.noGroup")}</MenuItem>
            {groups.map((g) => (
              <MenuItem key={g.id} value={g.id}>
                {g.name}
              </MenuItem>
            ))}
          </TextField>
        )
      }
      onSubmit={(name) => onSubmit(name, group)}
    />
  );
}

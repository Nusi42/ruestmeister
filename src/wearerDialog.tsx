/**
 * WHO WEARS IT — the Gear filter's wearer pick ("use
 * the What to play dialog"). The same frame and the same two lists as the
 * Battle screen's subject dialog (`battleSubjectDialog.tsx`) — the roster
 * table and the team rows — minus Past battle, and minus that dialog's
 * presses: this one only says WHO, so its one press is Pick.
 *
 * Both tabs keep their ticks while the other is up, so a pick can be some
 * champions AND some teams.
 */
import { useState } from "react";
import Box from "@mui/material/Box";
import type { HeroRow, RosterChamp } from "./api";
import { AppDialog, PickMenu } from "./components";
import { toggleIn } from "./filters/core";
import { useT } from "./i18n";
import { ChampTable } from "./optimizer/champTable";
import { SubjectTabStrip, tickMirror, type SubjectTab } from "./optimizer/subjectParts";
import { TeamPickRows } from "./optimizer/teamMode";
import { orderedTeamIds, type AccountData, type Tags } from "./optimizer/model";
import { CONTROLS } from "./theme";

/** A wearer pick: the champions ticked, the teams ticked. */
export type WearerPick = { champs: number[]; teams: string[] };

export function WearerDialog({
  data,
  heroOf,
  champOf,
  initial,
  onPick,
  onClose,
  onSaveTags,
}: {
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
  champOf: (heroId: number) => RosterChamp | null;
  initial: WearerPick;
  onPick: (pick: WearerPick) => void;
  onClose: () => void;
  onSaveTags: (tags: Tags) => void;
}) {
  const t = useT();
  const [tab, setTab] = useState<SubjectTab>("champion");
  const [ticked, setTicked] = useState<number[]>(initial.champs);
  const [teams, setTeams] = useState(() => new Set(initial.teams));
  const [nowMs] = useState(() => Date.now());
  const teamIds = orderedTeamIds(data.teams);
  const toggleTeam = (id: string) => setTeams((prev) => toggleIn(prev, id));
  return (
    <AppDialog
      open
      onClose={onClose}
      size="subject"
      fixedBodyHeight
      title={t("filter.wearer.dialogTitle")}
      action={{
        label: t("battleSubject.pick"),
        fixedWidth: CONTROLS.slots.dialogVerb,
        onClick: () => {
          onPick({ champs: ticked, teams: [...teams] });
          onClose();
        },
      }}
      bodySx={{ pt: 0, display: "flex", flexDirection: "column", minHeight: 0 }}
      cancel={{ label: t("champTable.cancel") }}
    >
      <SubjectTabStrip tab={tab} onChange={setTab} noBattle />
      {tab === "champion" && (
        <ChampTable
          data={data}
          heroOf={heroOf}
          surface="picker"
          variant="page"
          selectedId={null}
          mode="select"
          pickOnClick={false}
          initialSelection={ticked}
          selectionFooter={tickMirror(ticked, setTicked)}
          onPick={() => {}}
          onActOnRow={() => {}}
          onSaveTags={onSaveTags}
          poolOwner={null}
        />
      )}
      {tab === "team" && (
        <Box sx={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
          <PickMenu
            inline
            anchorEl={null}
            open
            onClose={onClose}
            rowCount={teamIds.length}
            empty={{
              title: t("subject.noTeams"),
              detail: t("subject.noTeamsDetail", { page: t("nav.champions") }),
            }}
          >
            <TeamPickRows
              teams={data.teams}
              ids={teamIds}
              teamId={null}
              champOf={champOf}
              lastRunMs={() => null}
              nowMs={nowMs}
              onPick={toggleTeam}
              pickedIds={teams}
            />
          </PickMenu>
        </Box>
      )}
    </AppDialog>
  );
}

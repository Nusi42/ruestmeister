/**
 * WHAT THE TWO SUBJECT DIALOGS SHARE — the Optimizer's (`subjectDialog`) and
 * the Battle screen's (`battleSubjectDialog`).
 *
 * Both ask "which squad?" through the same three tabs, and their TEAMS tab is
 * the same list: the squad in the game right now, the unnamed team, the
 * stored teams, one filter over all of them. It was typed out in each dialog
 * and the copies drifted — the live row's "is it shown" test read two
 * different things, the unnamed team was one component here and a hand-built
 * row there, and a row-count bug had to be fixed twice. One component now;
 * what differs between the screens (what a press COMMITS, which actions a
 * row carries, which teams are dead) comes in as props.
 */
import { useMemo, useState, type ComponentProps } from "react";
import Box from "@mui/material/Box";
import GroupsRounded from "@mui/icons-material/GroupsRounded";
import PersonRounded from "@mui/icons-material/PersonRounded";
import SaveRounded from "@mui/icons-material/SaveRounded";
import SportsKabaddiRounded from "@mui/icons-material/SportsKabaddiRounded";
import type { RosterChamp } from "../api";
import { PickMenu, PickMenuRow, UNNAMED_TEXT, ViewTabs } from "../components";
import { useFold, useT } from "../i18n";
import { CONTROLS } from "../theme";
import { FaceStrip } from "../rosterPicker";
import { ownSourceOf } from "../faceCard";
import { LiveSquadRow, liveSquadLabel, useLiveSquad, type FightSeedPick } from "./fightSeed";
import { TeamPickRows } from "./teamMode";
import { teamMatches, type AccountData } from "./model";

/** Which list a subject dialog is showing. */
export type SubjectTab = "champion" | "team" | "battle";

/** The three tabs, in the one order and under the one set of names. */
export function SubjectTabStrip({
  tab,
  onChange,
  noBattle = false,
}: {
  tab: SubjectTab;
  onChange: (tab: SubjectTab) => void;
  /** Champions and Team only — a pick of WHO, where a past battle is no
   *  answer (the Gear filter's wearers). */
  noBattle?: boolean;
}) {
  const t = useT();
  return (
    <Box sx={{ mb: CONTROLS.pad.box }}>
      <ViewTabs
        value={tab}
        onChange={onChange}
        ariaLabel={t("subject.tabsAria")}
        tabs={[
          {
            value: "champion",
            icon: <PersonRounded fontSize="small" />,
            label: t("subject.tabChampion"),
          },
          { value: "team", icon: <GroupsRounded fontSize="small" />, label: t("subject.tabTeam") },
          ...(noBattle
            ? []
            : [
                {
                  value: "battle" as const,
                  icon: <SportsKabaddiRounded fontSize="small" />,
                  label: t("subject.tabBattle"),
                },
              ]),
        ]}
      />
    </Box>
  );
}

/**
 * THE CHAMPION TABLE'S LIVE TICKS, mirrored up so the dialog's own footer can
 * carry the press — a dialog commits in one place, and that place is the
 * footer it already has. Returns the `selectionFooter` to hand `ChampTable`.
 *
 * Set DURING the table's render, and only on a real change — React re-renders
 * the host before committing, which is the documented way to derive state
 * from a child without an effect (and an effect here is "pass data to parent
 * in an effect", the thing that makes a render need a second pass). It draws
 * nothing itself.
 */
export function tickMirror(ticked: readonly number[], setTicked: (ids: number[]) => void) {
  return (rows: readonly { id: number }[]) => {
    const ids = rows.map((r) => r.id);
    if (ids.length !== ticked.length || ids.some((id, i) => id !== ticked[i])) setTicked(ids);
    return null;
  };
}

/**
 * THE UNNAMED TEAM as a row — a team you are working on; only its name is
 * missing, so it stands among the saved ones with its members as faces and,
 * where the host can keep it, its own "Save as team" on the right.
 *
 * It is drawn in the Team tab AND in Past battle, for
 * the same reason the live squad is: the two lists are where a user looks
 * for "the team I had a moment ago", and which of them it belongs to is not
 * a question worth making them answer. One component, so no list spells it
 * differently.
 */
export function AdHocTeamRow({
  members,
  champOf,
  selected,
  onPick,
  onPickCommit,
  onSaveAsTeam,
}: {
  members: number[];
  champOf: (heroId: number) => RosterChamp | null;
  selected: boolean;
  onPick: () => void;
  onPickCommit: () => void;
  onSaveAsTeam?: () => void;
}) {
  const t = useT();
  return (
    <PickMenuRow
      selected={selected}
      onClick={onPick}
      onDoubleClick={onPickCommit}
      // An unsaved team keeps no gear of its own: her current state.
      faces={<FaceStrip champs={members.map((id) => champOf(id))} sourceOf={ownSourceOf()} />}
      title={
        <Box component="span" sx={UNNAMED_TEXT}>
          {t("teamMode.adHocTeam")}
        </Box>
      }
      detail={t("teamMode.adHocTeamDetail")}
      actions={
        onSaveAsTeam && [
          {
            icon: <SaveRounded fontSize="small" />,
            label: t("teamMode.saveAsTeam"),
            detail: t("teamMode.saveAsTeamDetail"),
            onClick: onSaveAsTeam,
          },
        ]
      }
    />
  );
}

/**
 * THE TEAMS TAB'S PICK — a stored team, the squad in the game, or the unnamed
 * team. ONE value, so its three kinds of row cannot both be lit, and told
 * apart by KIND, never by an id: the unnamed team and the game's squad have
 * shared one (`GAME_TEAM_ID`), and reading it lit the wrong row.
 */
export type TeamsTabPick =
  { kind: "team"; id: string } | { kind: "live"; pick: FightSeedPick } | { kind: "adHoc" };

/**
 * THE TEAMS TAB — the squad in the game, the unnamed team, the stored teams.
 *
 * A CLICK SELECTS (`onPick`); the host's footer commits; a double click does
 * both (`onCommit`) — one gesture meaning one thing on both screens. What
 * committing DOES is the host's: this list only says which row.
 *
 * Mounted only while its tab is up, which is what keeps the live-squad poll
 * to that tab: the Past battle tab's menu runs its own, and two intervals on
 * one bridge are what that cadence exists to avoid — a menu must never
 * compete with a fight for the game's render thread.
 */
export function SubjectTeamsTab({
  data,
  roster,
  champOf,
  lastRunMs,
  teamId,
  adHocMembers,
  picked,
  onPick,
  onCommit,
  onClose,
  onSaveLive,
  saveLiveMin = 1,
  saveLiveReason,
  onSaveAdHoc,
  rowExtra,
}: {
  data: AccountData;
  roster: readonly { id: number }[];
  champOf: (heroId: number) => RosterChamp | null;
  lastRunMs: (teamId: string) => number | null;
  /** The stored team on screen; null when the subject is not one. */
  teamId: string | null;
  /** The unnamed team's members — empty when there is none. */
  adHocMembers: number[];
  picked: TeamsTabPick | null;
  onPick: (pick: TeamsTabPick) => void;
  onCommit: (pick: TeamsTabPick) => void;
  onClose: () => void;
  /** KEEP THE LIVE SQUAD under a name, from `saveLiveMin` champions up. It
   *  rides on its own row: a verb standing alone has to guess which squad it
   *  means. */
  onSaveLive?: (ids: number[]) => void;
  saveLiveMin?: number;
  /** Why it cannot run — null when it can. */
  saveLiveReason?: string | null;
  onSaveAdHoc?: () => void;
  rowExtra?: ComponentProps<typeof TeamPickRows>["rowExtra"];
}) {
  const t = useT();
  const fold = useFold();
  // One clock per opening of the tab, so every row's "last ran" is measured
  // against the same midnight — the run history's rule, for its reason.
  // `useState` and not `useMemo`: reading the clock is impure, and a memo is
  // free to re-run, which would re-date the rows mid-read.
  const [nowMs] = useState(() => Date.now());
  const [query, setQuery] = useState("");
  // Matched on the name the row draws, its note and its group (`teamMatches`),
  // folded for the active language (the
  // fight lists' rule, for their reason: `toLowerCase` maps Turkish I wrong,
  // so a reader typing the word on the row would not match it).
  const q = fold(query.trim());
  const teamIds = useMemo(
    () =>
      q === ""
        ? data.teams.order
        : data.teams.order.filter((id) => teamMatches(data.teams, id, q, fold, champOf)),
    [data.teams, q, fold, champOf],
  );
  // `useLiveSquad` answers null for "no picker" AND for "nobody here can be
  // fielded", so null is the one test for "no row".
  const liveIds = useLiveSquad(roster);
  // A row like any other in this list, so the filter reaches it too.
  const liveShown =
    liveIds != null && (q === "" || fold(liveSquadLabel(liveIds, champOf)).includes(q));
  const hasAdHoc = adHocMembers.length > 0;

  return (
    // FILLS the fixed body and scrolls inside it, so a long list and a short
    // one leave the frame exactly the same size.
    <Box sx={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
      <PickMenu
        inline
        anchorEl={null}
        open
        onClose={onClose}
        // EVERY ROW THE LIST HOLDS, not just the stored ones: the live squad
        // and the unnamed team are rows too, and counting only teams made a
        // list that HAS rows render "No teams yet" over the top of them.
        rowCount={data.teams.order.length + (liveShown ? 1 : 0) + (hasAdHoc ? 1 : 0)}
        // ALWAYS, however few teams there are: the tab
        // lives in a fixed frame, so a filter that came and went with the
        // count would move the rows under the pointer.
        alwaysFilter
        filter={{
          value: query,
          onChange: setQuery,
          placeholder: t("subject.filterTeams"),
          noMatch: teamIds.length === 0 && !hasAdHoc && !liveShown,
        }}
        empty={{
          title: t("subject.noTeams"),
          detail: t("subject.noTeamsDetail", { page: t("nav.champions") }),
        }}
        noMatch={{ title: t("subject.noTeamMatches"), detail: t("subject.noTeamMatchesDetail") }}
      >
        {/* THE SQUAD IN THE GAME'S PICKER RIGHT NOW, offered here as well as
            on Past battle. It fits neither list — it
            is not saved, and it is not a battle that happened — so it stands
            in both rather than being argued into one. */}
        {liveShown && (
          <LiveSquadRow
            key="live"
            ids={liveIds}
            champOf={champOf}
            selected={picked?.kind === "live"}
            onPick={(pick) => onPick({ kind: "live", pick })}
            onPickCommit={(pick) => onCommit({ kind: "live", pick })}
            onClose={onClose}
            onSaveAsTeam={
              onSaveLive && liveIds.length >= saveLiveMin ? () => onSaveLive(liveIds) : undefined
            }
            saveAsTeamReason={saveLiveReason}
          />
        )}
        {/* NO "Single champion" row: picking one
            champion is what the Champions tab is for. The UNNAMED team is a
            row like any other; only its name is missing. */}
        {hasAdHoc && (
          <AdHocTeamRow
            key="adhoc"
            members={adHocMembers}
            champOf={champOf}
            selected={picked?.kind === "adHoc"}
            onPick={() => onPick({ kind: "adHoc" })}
            onPickCommit={() => onCommit({ kind: "adHoc" })}
            onSaveAsTeam={onSaveAdHoc}
          />
        )}
        <TeamPickRows
          teams={data.teams}
          ids={teamIds}
          teamId={teamId}
          champOf={champOf}
          lastRunMs={lastRunMs}
          nowMs={nowMs}
          onPick={(id) => onPick({ kind: "team", id })}
          onPickCommit={(id) => onCommit({ kind: "team", id })}
          pickedId={picked?.kind === "team" ? picked.id : null}
          rowExtra={rowExtra}
        />
      </PickMenu>
    </Box>
  );
}

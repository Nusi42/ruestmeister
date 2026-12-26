/**
 * THE SUBJECT DIALOG — the one door to what the Optimizer is about.
 *
 * There were three doors, side by side in the header: a champion picker, a
 * team picker and a "from a past battle" button. Three controls for one
 * question ("who am I working on?"), and the first two could contradict each
 * other on screen because they wrote two pieces of state (see `setSubject`).
 *
 * One dialog, three tabs, and exactly one way to commit on each:
 *
 *  - **Champion** — the roster table. Tick several and they are the team;
 *    the press sits under the table, where the live ticks are, and counts
 *    what it is about to commit.
 *  - **Team** — the stored teams, the unnamed one, and the way back to a
 *    single champion. The row IS the press: there is nothing to apply.
 *  - **Past battle** — the archive's fights, each of which MAKES a team from
 *    the champions that fought it. Also a click-to-commit list.
 *
 * It OPENS ON THE TAB THAT MATCHES what is on screen:
 * a team up opens Team, a lone champion opens Champion. The dialog is a
 * question about the subject, and the subject is where the answer starts.
 *
 * None of the three lists is re-implemented here. The champion table is
 * `ChampTable` in its page variant, the team rows are `TeamPickRows` — the
 * same rows the Battle screen draws — and the fights are `FightSeedMenu`
 * laid inline. The tab strip and the whole Team tab are `subjectParts`,
 * shared with the Battle screen's dialog. This module is the frame and what
 * each press commits, nothing more.
 */
import { useMemo, useState } from "react";
import Box from "@mui/material/Box";
import GroupsRounded from "@mui/icons-material/GroupsRounded";
import PersonRounded from "@mui/icons-material/PersonRounded";
import type { HeroRow, RosterChamp } from "../api";
import { AppDialog, ValueRow } from "../components";
import { useT } from "../i18n";
import { CONTROLS } from "../theme";
import { ChampTable } from "./champTable";
import { FightSeedMenu, type FightSeedPick } from "./fightSeed";
import {
  AdHocTeamRow,
  SubjectTabStrip,
  SubjectTeamsTab,
  tickMirror,
  type SubjectTab,
  type TeamsTabPick,
} from "./subjectParts";
import { TEAM_MIN_MEMBERS, type AccountData, type Tags } from "./model";

export type { SubjectTab };

export function SubjectDialog({
  data,
  heroOf,
  teamId,
  members,
  scratchSize,
  scratchMembers,
  poolOwner,
  champOf,
  lastRunMs,
  onPickChampion,
  onApplyMembers,
  onActOnRow,
  onPickTeam,
  onSaveAsTeam,
  onSaveSquad,
  onSeedFromFight,
  onClose,
  onSaveTags,
  excludedFromPool,
  onSetExcludedFromPool,
  onClearSettings,
}: {
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
  /** The team on screen; null = the unnamed one, or a lone champion. */
  teamId: string | null;
  /** The plan's members, which seed the Champion tab's ticks. */
  members: number[];
  /** How many the UNNAMED team holds, or 0 when it is not a team at all. */
  scratchSize: number;
  /** Its members, for the row's faces — the unnamed team is a row like any
   *  other and its portraits are its identity. */
  scratchMembers: number[];
  /** The champion whose gear pool the exclusion menu edits — she is never
   *  excluded from her own. Passed through to the table, which marks no row
   *  here and so cannot work it out for itself. */
  poolOwner: number | null;
  champOf: (heroId: number) => RosterChamp | null;
  lastRunMs: (teamId: string) => number | null;
  onPickChampion: (champ: RosterChamp, checked?: number[]) => void;
  onApplyMembers: (ids: number[]) => void;
  onActOnRow: (champ: RosterChamp) => void;
  onPickTeam: (teamId: string | null) => void;
  onSaveAsTeam: () => void;
  /** KEEP A PICKED SQUAD under a name — the one standing in the game, or the
   *  one that fought a past battle (with the build it wore and the stage it
   *  ran on). Its own handler and not `onSaveAsTeam`: that one keeps the
   *  DRAFT, which is a different squad. */
  onSaveSquad: (members: number[], pick?: FightSeedPick) => void;
  onSeedFromFight: (pick: FightSeedPick) => void;
  onClose: () => void;
  onSaveTags: (tags: Tags) => void;
  excludedFromPool?: number[];
  onSetExcludedFromPool?: (ids: number[]) => void;
  onClearSettings?: (ids: number[]) => void;
}) {
  const t = useT();
  // THE TAB THAT MATCHES THE SUBJECT. Read once, at
  // open: the dialog then belongs to the user, and a tab that re-decided
  // itself while they were ticking champions would move under them.
  // A STORED team only. An unnamed team opens on
  // Champions: it is the team you are still building, so the next thing you
  // want is the roster — and the Team tab would offer you the row you are
  // already standing on.
  const [tab, setTab] = useState<SubjectTab>(() => (teamId != null ? "team" : "champion"));
  // ONE CHAMPION or A TEAM — the dialog's own mode, seeded from what is on
  // screen and then the user's to change. Seeded, not derived: once the
  // dialog is open the switch is what says which question is being asked,
  // and a mode that kept re-reading the page would move under the hand.
  const [one, setOne] = useState(() => members.length < TEAM_MIN_MEMBERS);
  // WHAT IS TICKED, mirrored up from the table so the frame's footer can
  // name what its press will commit.
  const [ticked, setTicked] = useState<number[]>(() => members);
  const roster = useMemo(
    () => data.champions.map((c) => ({ id: c.id, typeId: c.typeId })),
    [data.champions],
  );
  /** WHAT THE OTHER TWO TABS HAVE PICKED, waiting for OK. A single click
   *  selects; the press commits; a double click does both.
   *  Null = nothing picked on that tab yet.
   *
   *  The Team tab's pick is ONE value (`TeamsTabPick`): a stored team, the
   *  live squad — which seeds a team rather than naming one — or the unnamed
   *  team. That last one stands in Past battle too, so
   *  `pickedAdHoc` reads the same value from both tabs: it is the same row
   *  answering the same question, and the two cannot disagree. */
  const [pickedRow, setPickedRow] = useState<TeamsTabPick | null>(() =>
    teamId != null ? { kind: "team", id: teamId } : scratchSize > 0 ? { kind: "adHoc" } : null,
  );
  const [pickedFight, setPickedFight] = useState<FightSeedPick | null>(null);
  const pickedAdHoc = pickedRow?.kind === "adHoc";
  const pickedLive = pickedRow?.kind === "live" ? pickedRow.pick : null;
  /** TAKE a Team-tab row: the unnamed team already exists, the live squad
   *  seeds a team, every other row names one. */
  const takeRow = (row: TeamsTabPick) => {
    if (row.kind === "adHoc") onPickTeam(null);
    else if (row.kind === "live") onSeedFromFight(row.pick);
    else onPickTeam(row.id);
    onClose();
  };

  /** WHAT THE PRESS DOES, in one word.
   *
   *   - `update` — the edit lands on the team already on screen. An UNNAMED
   *     team takes a membership edit itself (`setMembers`), so ticking
   *     champions while one is up changes THAT team rather than making a
   *     second one.
   *   - `new` — it makes a team: out of ticked champions where there is no
   *     unnamed team to edit, or out of the champions that fought a battle.
   *   - `ok` — it takes something that already exists: one champion, or a
   *     stored team.
   */
  const verb: "ok" | "new" | "update" =
    tab === "battle"
      ? // The unnamed team stands in this list too, and it already exists —
        // taking it is OK, where seeding a battle MAKES a team.
        pickedAdHoc
        ? "ok"
        : "new"
      : tab === "team"
        ? // The live squad MAKES a team out of who is standing in the game's
          // picker; every other row on this tab takes one that already exists.
          pickedLive != null
          ? "new"
          : "ok"
        : one
          ? "ok"
          : // A team is on screen and it is the UNNAMED one, so the ticks
            // edit it. A NAMED team forks, which makes a second team, and a
            // lone champion has no team to edit.
            teamId == null && scratchSize > 0
            ? "update"
            : "new";
  const canCommit =
    tab === "champion"
      ? one
        ? ticked.length === 1
        : ticked.length >= TEAM_MIN_MEMBERS
      : tab === "team"
        ? // SOMETHING PICKED on this tab — a stored team, the unnamed one, or
          // the live squad. It used to read `pickedTeam !== undefined`, which
          // a `string | null` can never be, so OK stood live over a tab with
          // nothing chosen: pressing it applied `null` (a subject the user had
          // not picked), and it threw away a fight picked on the other tab.
          pickedRow != null
        : pickedAdHoc || pickedFight != null;
  const commit = () => {
    if (tab === "champion") return onApplyMembers(ticked);
    // THE UNNAMED TEAM, from whichever list it was picked in: it already
    // exists, so it is taken rather than seeded.
    if (pickedAdHoc) return takeRow({ kind: "adHoc" });
    if (tab === "team") {
      if (pickedRow) takeRow(pickedRow);
      return;
    }
    if (pickedFight) {
      onSeedFromFight(pickedFight);
      onClose();
    }
  };

  /** WHAT THIS DIALOG IS ABOUT, said rather than inferred from how many
   *  happen to be ticked. The tabs' own two icons, so "one champion" and "a
   *  team" read as the same two things the strip above already names. */
  const modeSwitch = (
    <ValueRow
      bare
      label={t("optimizer.oneOrTeam")}
      value={one ? "one" : "team"}
      onChange={(v) => setOne(v === "one")}
      options={[
        {
          value: "one",
          label: t("optimizer.oneChampion"),
          icon: <PersonRounded fontSize="small" />,
          hover: t("optimizer.oneChampionTip"),
        },
        {
          value: "team",
          label: t("optimizer.aTeam"),
          icon: <GroupsRounded fontSize="small" />,
          hover: t("optimizer.aTeamTip"),
        },
      ]}
    />
  );

  return (
    <AppDialog
      open
      onClose={onClose}
      // THE PICK-LIST WIDTH — the one the seed menu
      // and every other pick list already stand at (`slots.historyMenu`,
      // computed from the row's own tracks). Two of the three tabs ARE pick
      // lists, so the frame is as wide as the rows it holds and no wider;
      // `wide`, and then `browse`, both left a window of empty space around
      // them. The champion table inside the third tab is happy narrower.
      size="subject"
      // ONE HEIGHT for all three tabs. Each tab's
      // list is a different length — and the archive's arrives a moment
      // after the tab is picked — so a body sized to its content made the
      // frame jump on every switch and then jump again when the fetch
      // landed. The box is fixed and the list scrolls inside it.
      fixedBodyHeight
      title={t("subject.title")}
      // The CHAMPIONS tab commits from the frame's own footer, beside
      // Cancel — one row, which is what a dialog's footer is.
      footerControl={tab === "champion" ? modeSwitch : undefined}
      // ONE PRESS for all three tabs, and it says only what it does:
      // OK takes what is picked, NEW is the press that
      // MAKES something — a team out of ticked champions, or a team out of
      // the champions that fought a battle. No counts, no names: the list
      // above already shows what is picked.
      action={{
        label: t(verb === "new" ? "common.new" : verb === "update" ? "common.update" : "common.ok"),
        // One width for all three words, so the press does not resize as
        // the answer changes under the pointer.
        fixedWidth: CONTROLS.slots.dialogVerb,
        disabled: !canCommit,
        onClick: commit,
      }}
      bodySx={{ pt: 0, display: "flex", flexDirection: "column", minHeight: 0 }}
      cancel={{ label: t("champTable.cancel") }}
    >
      <SubjectTabStrip tab={tab} onChange={setTab} />

      {tab === "champion" && (
        <ChampTable
          data={data}
          heroOf={heroOf}
          surface="picker"
          variant="page"
          // NO selected row: the TICKS are what this list is about, and a
          // second, differently-drawn "current" beside them was a second
          // kind of chosen-ness to read.
          selectedId={null}
          // THE MODE IS THE SWITCH'S, not the tick count's.
          // In `pick` a plain click replaces the selection, so
          // working through champions one after another is one click each —
          // which is how this screen is actually used, and what asking the
          // user to untick a team down to one had taken away.
          // REMOUNTED on the flip (`key`), so the ticks are re-seeded to
          // match the mode. Switching to ONE with four ticked keeps the
          // first of them and drops the rest — the switch is a statement
          // about what you are picking, so it has to leave a selection that
          // statement can be true of. `initialSelection` only ever seeds.
          key={one ? "one" : "team"}
          mode={one ? "pick" : "select"}
          pickOnClick={false}
          initialSelection={one ? ticked.slice(0, 1) : ticked}
          // THE LIVE TICKS, handed up so the FRAME's footer can carry the
          // press — one row with Cancel, not a second bar above it.
          // It draws nothing itself: a dialog commits in
          // one place, and that place is the footer it already has.
          selectionFooter={tickMirror(ticked, setTicked)}
          onPick={onPickChampion}
          onActOnRow={onActOnRow}
          onSaveTags={onSaveTags}
          poolOwner={poolOwner}
          excludedFromPool={excludedFromPool}
          onSetExcludedFromPool={onSetExcludedFromPool}
          onClearSettings={onClearSettings}
        />
      )}

      {tab === "team" && (
        <SubjectTeamsTab
          data={data}
          roster={roster}
          champOf={champOf}
          lastRunMs={lastRunMs}
          teamId={teamId}
          adHocMembers={scratchSize > 0 ? scratchMembers : []}
          picked={pickedRow}
          onPick={setPickedRow}
          onCommit={takeRow}
          onClose={onClose}
          onSaveLive={(ids) => {
            onClose();
            onSaveSquad(ids);
          }}
          saveLiveMin={TEAM_MIN_MEMBERS}
          onSaveAdHoc={() => {
            onClose();
            onSaveAsTeam();
          }}
        />
      )}

      {tab === "battle" && (
        // FILLS the fixed body and scrolls inside it, so a long list and a
        // short one leave the frame exactly the same size.
        <Box sx={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
          {/* The SAME list the header's own button used to hang off — laid
              in rather than re-implemented, so the day headings, the filter,
              the live squad and the per-build submenu all come with it. */}
          <FightSeedMenu
            inline
            anchor={null}
            accountId={data.accountId}
            roster={roster}
            champOf={champOf}
            onClose={onClose}
            // A CLICK SELECTS; OK commits; a double click does both.
            onPick={(pick) => {
              // The unnamed team's row stands above these; picking a fight
              // unpicks it, and leaves the Team tab's own pick alone.
              setPickedRow((row) => (row?.kind === "adHoc" ? null : row));
              setPickedFight(pick);
            }}
            onPickCommit={(pick) => {
              onSeedFromFight(pick);
              onClose();
            }}
            // EVERY FIGHT ROW keeps its own squad — the champions, the build
            // they wore that day and the stage it ran on.
            saveAsTeamMin={TEAM_MIN_MEMBERS}
            onSaveAsTeam={(pick) => {
              onClose();
              onSaveSquad(
                pick.members.map((m) => m.heroId),
                pick,
              );
            }}
            pickedKey={pickedAdHoc ? null : (pickedFight?.key ?? null)}
            // The live squad's pick carries no capture key, so it cannot be
            // marked by one — it is chosen when the tab's pick is a fight
            // with nothing archived behind it.
            liveSelected={!pickedAdHoc && pickedFight != null && pickedFight.key == null}
            // THE UNNAMED TEAM STANDS HERE TOO, for
            // the same reason the live squad stands in the Team tab: both
            // lists are where "the team I had a moment ago" is looked for,
            // and which one owns it is not a question to make anyone answer.
            leadRows={
              scratchSize > 0
                ? [
                    <AdHocTeamRow
                      key="adhoc"
                      members={scratchMembers}
                      champOf={champOf}
                      selected={pickedAdHoc}
                      // Clears the fight it stands above, the way the Team
                      // tab's copy clears its own siblings: one pick per
                      // list, so a stale `pickedFight` cannot survive under
                      // it and seed a battle the user has unpicked.
                      onPick={() => {
                        setPickedFight(null);
                        setPickedRow({ kind: "adHoc" });
                      }}
                      onPickCommit={() => takeRow({ kind: "adHoc" })}
                      onSaveAsTeam={() => {
                        onClose();
                        onSaveAsTeam();
                      }}
                    />,
                  ]
                : undefined
            }
          />
        </Box>
      )}
    </AppDialog>
  );
}

/**
 * THE BATTLE SCREEN'S SUBJECT DIALOG — the one door to "what will I play?".
 *
 * The Optimizer's `subjectDialog` answers "who am I working on?" the same way
 * and this is its sibling, built on the same parts for the same reason: there
 * were several ways to name a team and they could contradict each other.
 *
 * Its tabs are the places a squad comes from:
 *
 *  - **Champions** — the roster table. Tick several and they ARE the team, an
 *    unnamed one the Run card plays as it stands. Battle had no such thing:
 *    its only nameless team was the game's own picked squad, which cannot be
 *    built from this side.
 *  - **Teams** — the stored teams, the squad standing in the game right now,
 *    and the unnamed one once there is one.
 *  - **Past battle** — the archive's fights; each makes a team from the
 *    champions that fought it. The Battle screen could look at a past fight
 *    but never field it again, which is the gap this closes.
 *
 * THE BAR'S FIGHT PICKER IS GONE, folded in here rather than kept beside
 * this: watching a battle and fielding its team are
 * two things to do with ONE row, so they are presses under one list instead
 * of two lists asking about the same fights.
 *
 * THE PRESSES ARE A LADDER, by how far each reaches — the only
 * ordering a reader can predict, and why each is named after its own effect
 * rather than after what it does to the subject:
 *
 *  - **View** — this app only: show that battle in the viewer, changing
 *    nothing about what will be played. Only Past battle has anything to
 *    view; a team carries no recording, and neither does the squad in the
 *    game.
 *  - **Pick** — the SUBJECT: make it what plays, and put it on the game's own
 *    picker where one is already open (`api.pickerSelect`). A WRITE into the
 *    account, and the narrowest there is: it fields the squad and stops.
 *  - **Go there** — THE GAME: bring it to the place this thing fights at and
 *    field them there. The one gesture that moves the game, so it is the only
 *    one that names a place.
 *
 * None of the lists is re-implemented. The table is `ChampTable`, the team
 * rows are `TeamPickRows`, the fights are `FightSeedMenu` laid inline — the
 * same three the Optimizer lays in, and the tab strip and the whole Teams
 * tab are the Optimizer's own (`optimizer/subjectParts`). This module is the
 * frame and what each press commits.
 */
import { useMemo, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import PlaceRounded from "@mui/icons-material/PlaceRounded";
import type { FightPlace, HeroRow, RosterChamp } from "./api";
import { AppDialog, Explainer, StatusMark } from "./components";
import { useT } from "./i18n";
import { placeLabel, placeOfStageId, samePlace } from "./fightPlace";
import { ChampTable } from "./optimizer/champTable";
import { FightSeedMenu, liveSquadPick, type FightSeedPick } from "./optimizer/fightSeed";
import {
  SubjectTabStrip,
  SubjectTeamsTab,
  tickMirror,
  type SubjectTab,
  type TeamsTabPick,
} from "./optimizer/subjectParts";
import { type AccountData, type Tags } from "./optimizer/model";
import type { FieldedTeam } from "./plans";
import { CONTROLS } from "./theme";
import { GAME_TEAM_ID } from "./teamFight";

/** Which list the dialog is showing. */
export type BattleSubjectTab = SubjectTab;

/** The fewest champions an unnamed team can be built from. ONE is a real
 *  answer here, unlike in the Optimizer: a single champion is a perfectly
 *  good thing to send at a campaign stage, and the game is the judge of
 *  whether a squad is fieldable, not this dialog. */
const MIN_MEMBERS = 1;

export function BattleSubjectDialog({
  data,
  heroOf,
  team,
  fielded,
  pickerPlace,
  adHocMembers,
  champOf,
  lastRunMs,
  onPickTeam,
  onApplyMembers,
  onSeedFromFight,
  onViewFight,
  onGoToPlace,
  onSaveAsTeam,
  onSaveFight,
  saveAsTeamReason,
  onClose,
  onSaveTags,
}: {
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
  /** The subject on screen; null when nothing is picked yet. */
  team: FieldedTeam | null;
  /** The teams that CAN fight — a place and someone on the field. */
  fielded: FieldedTeam[];
  /** Where the game's open picker is; null when none is open. */
  pickerPlace: FightPlace | null;
  /** The unnamed team's members, when there is one — its faces are its
   *  identity, exactly as a stored team's are. */
  adHocMembers: number[];
  champOf: (heroId: number) => RosterChamp | null;
  lastRunMs: (teamId: string) => number | null;
  /** THE THREE SUBJECT WRITES. `fieldNow` is whether the squad also goes onto
   *  the picker the game has open THIS moment: true for Pick, false for Go
   *  there — that press navigates first and fields once, on arrival. Fielding
   *  on both sides of the navigation ran two walks over one picker, and the
   *  row press is a toggle: a champion both walks reached went in and out. */
  onPickTeam: (teamId: string, fieldNow: boolean) => void;
  /** Ticked champions become the unnamed team the Run card plays. */
  onApplyMembers: (ids: number[], fieldNow: boolean) => void;
  onSeedFromFight: (pick: FightSeedPick, fieldNow: boolean) => void;
  /** SHOW that fight in the viewer, by its archive key. Changes nothing
   *  about what will be played — the other half of what a past battle is
   *  for, and what the bar's own fight picker used to be. */
  onViewFight: (key: string) => void;
  /** BRING THE GAME to that place and field the champions there — the one
   *  press that reaches out of the app. The subject is taken first, so the
   *  app and the game agree the moment the screen arrives. */
  onGoToPlace: (place: FightPlace, heroIds: number[]) => void;
  onSaveAsTeam: () => void;
  /** KEEP A PAST BATTLE'S SQUAD under a name — the champions, the build they
   *  wore that day and the stage it ran on. Its own handler and not
   *  `onSaveAsTeam`: that one keeps whatever is on SCREEN, which is a
   *  different squad entirely. */
  onSaveFight: (pick: FightSeedPick) => void;
  /** Why Save as team cannot run — null when it can. */
  saveAsTeamReason?: string | null;
  onClose: () => void;
  onSaveTags: (tags: Tags) => void;
}) {
  const t = useT();
  // ALWAYS TEAMS: it is where every kind of squad is listed — stored,
  // the one in the game, the unnamed one — so it answers the question for
  // the most subjects without the user moving.
  const [tab, setTab] = useState<BattleSubjectTab>("team");
  const roster = useMemo(
    () => data.champions.map((c) => ({ id: c.id, typeId: c.typeId })),
    [data.champions],
  );
  /** WHAT EACH TAB HAS PICKED, waiting for the press. A single click selects,
   *  the press commits, a double click does both — the Optimizer's rule, so
   *  one gesture means one thing across both screens. */
  const [ticked, setTicked] = useState<number[]>([]);
  /** THE TEAMS TAB'S PICK (`TeamsTabPick`: one value, told apart by kind).
   *
   *  The unnamed team and the game's squad are told apart by `adHocMembers`,
   *  never by the subject's id: both are built by `fieldGameSquad` and so
   *  both carry `GAME_TEAM_ID`. Reading the id alone lit the unnamed team as
   *  "the game's squad", and pressing Pick on it committed the GAME id — which
   *  the host answers by clearing the unnamed team, so picking the team you
   *  had just built threw it away. */
  const [pickedRow, setPickedRow] = useState<TeamsTabPick | null>(() =>
    team == null
      ? null
      : team.id !== GAME_TEAM_ID
        ? { kind: "team", id: team.id }
        : adHocMembers.length > 0
          ? { kind: "adHoc" }
          : {
              kind: "live",
              pick: liveSquadPick(
                team.slots.flatMap((s) => s.hero_id ?? []),
                team.name,
              ),
            },
  );
  const pickedTeam = pickedRow?.kind === "team" ? pickedRow.id : null;
  const [pickedFight, setPickedFight] = useState<FightSeedPick | null>(null);

  /* THE THREE PRESSES ARE A LADDER, by how far each one reaches — which is
     the only ordering a reader can predict, and the reason they are named
     after their own effect rather than after what they do to the subject:

       View     — this app only: show me that battle.
       Pick      — the SUBJECT: make this what plays.
       Go there — THE GAME: bring it to the place and field them.

     Only the last one reaches outside the app, so only the last one names a
     place. `docs/wording.md` holds the words (and `go there` is in its
     glossary for exactly this: the one gesture that moves the game). */

  /** SOMETHING PICKED on this tab — what arms Pick. */
  const canCommit =
    tab === "champion"
      ? ticked.length >= MIN_MEMBERS
      : tab === "team"
        ? pickedRow != null
        : // A fight with nobody left to field seeds no team — it can only be
          // viewed, so Pick stays dead on it while View is live.
          (pickedFight?.members.length ?? 0) > 0;
  /** PICK — the squad becomes the subject, and is put on the game's own
   *  picker where one is already open. */
  const takeRow = (row: TeamsTabPick, fieldNow: boolean) => {
    if (row.kind === "team") onPickTeam(row.id, fieldNow);
    else if (row.kind === "live") onPickTeam(GAME_TEAM_ID, fieldNow);
    // The unnamed team is taken AS ITS MEMBERS — it has no id of its own.
    else onApplyMembers(adHocMembers, fieldNow);
  };
  const takeSubject = (fieldNow: boolean) => {
    if (tab === "champion") onApplyMembers(ticked, fieldNow);
    else if (tab === "battle") {
      if (pickedFight) onSeedFromFight(pickedFight, fieldNow);
    } else if (pickedRow) takeRow(pickedRow, fieldNow);
  };
  const pick = () => {
    takeSubject(true);
    onClose();
  };
  /** VIEW — show that fight in the viewer, changing nothing about what will
   *  be played. The other half of what a past battle is for, and the reason
   *  the fight picker that used to sit in the bar is gone: watching a fight
   *  and fielding its team are two things to do with one row, so they are
   *  two presses under one list rather than two lists. */
  const canView = tab === "battle" && pickedFight?.key != null;

  /** WHERE THE PICKED THING FIGHTS — a stored team's own place, or the stage
   *  a past battle ran on. Null where there is nothing to go to: the ticked
   *  champions are a squad and not a fight (they have no place of their own),
   *  the squad already in the game is where the game already is, and a
   *  capture that recorded no stage cannot say where it was.
   *
   *  The TEAM's place comes from the team, never from `fieldTeam`'s clipped
   *  view — it is the place the team was built for, which is the whole
   *  question this button answers. */
  const goPlace: FightPlace | null =
    tab === "battle"
      ? // Null for a capture that recorded no stage (`placeOfStageId`).
        placeOfStageId(pickedFight?.stageId ?? 0)
      : tab === "team" && pickedTeam != null
        ? (data.teams.teams[pickedTeam]?.battle.place ?? null)
        : null;
  /** GO THERE — the one press that reaches out of the app: it brings the game
   *  to that place and fields the champions there. Picking first, so the app
   *  and the game agree about what is being played the moment the screen
   *  arrives. */
  const goThere = () => {
    if (!goPlace) return;
    // NOT fielded here: the picker open right now is the place being LEFT.
    takeSubject(false);
    // The MEMBERS this press just committed, handed over with the place: the
    // host's own subject is set in the same tick and cannot be read back yet.
    onGoToPlace(
      goPlace,
      tab === "battle"
        ? (pickedFight?.members.map((m) => m.heroId) ?? [])
        : pickedTeam != null
          ? (data.teams.teams[pickedTeam]?.order ?? [])
          : [],
    );
    onClose();
  };

  return (
    <AppDialog
      open
      onClose={onClose}
      // The pick-list width and ONE height for all three tabs — the
      // Optimizer's frame, for its reasons: two of the three tabs ARE pick
      // lists, and a body sized to its content jumps on every switch.
      size="subject"
      fixedBodyHeight
      title={t("battleSubject.title")}
      // THE LADDER, left to right: View reaches nothing outside this screen,
      // Go there reaches the game. Only Past battle has anything to VIEW — a
      // team carries no recording, and neither does the squad in the game —
      // while Go there stands wherever the pick knows a place.
      secondaryActions={
        <>
          {tab === "battle" && (
            <Explainer
              wrap
              tip={canView ? t("battleSubject.viewTip") : t("battleSubject.viewDead")}
            >
              <Button
                disabled={!canView}
                onClick={() => {
                  if (pickedFight?.key != null) onViewFight(pickedFight.key);
                  onClose();
                }}
              >
                {t("battleSubject.view")}
              </Button>
            </Explainer>
          )}
          {tab !== "champion" && (
            <Explainer
              wrap
              tip={
                goPlace
                  ? t("battleSubject.goThereTip", { place: placeLabel(t, goPlace) })
                  : t("battleSubject.goThereDead")
              }
            >
              <Button disabled={!goPlace || !canCommit} onClick={goThere}>
                {t("common.goThere")}
              </Button>
            </Explainer>
          )}
        </>
      }
      // PICK is the one committing press, on every tab: it says what the
      // subject is, and puts it on the game's picker where one is already
      // open. `pick`, never "select" — the wording file keeps `select` for
      // marking rows in a table, and this chooses one thing from a list.
      action={{
        label: t("battleSubject.pick"),
        fixedWidth: CONTROLS.slots.dialogVerb,
        disabled: !canCommit,
        disabledReason: t(
          tab === "battle" && pickedFight != null
            ? "battleSubject.pickGone"
            : "battleSubject.pickDead",
        ),
        onClick: pick,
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
          selectedId={null}
          mode="select"
          pickOnClick={false}
          initialSelection={ticked}
          // THE LIVE TICKS, handed up so the frame's own footer carries the
          // press — a dialog commits in one place, and that place is the
          // footer it already has.
          selectionFooter={tickMirror(ticked, setTicked)}
          onPick={() => {}}
          onActOnRow={() => {}}
          onSaveTags={onSaveTags}
          poolOwner={null}
        />
      )}

      {tab === "team" && (
        <SubjectTeamsTab
          data={data}
          roster={roster}
          champOf={champOf}
          lastRunMs={lastRunMs}
          teamId={team?.id ?? null}
          adHocMembers={adHocMembers}
          picked={pickedRow}
          onPick={setPickedRow}
          onCommit={(row) => {
            takeRow(row, true);
            onClose();
          }}
          onClose={onClose}
          // KEEPING THE LIVE SQUAD keeps what is on SCREEN, which is that
          // squad while its row is up (the host's own rule).
          onSaveLive={() => {
            onClose();
            onSaveAsTeam();
          }}
          saveLiveReason={saveAsTeamReason}
          // A team that cannot fight is dead here, and one saved for the
          // place the game has open says so.
          rowExtra={(id, saved) => {
            if (!fielded.some((f) => f.id === id))
              return {
                disabled: true,
                reason: t("battleRun.cannotFight", { page: t("nav.teams") }),
              };
            if (!samePlace(saved.battle.place, pickerPlace)) return null;
            return {
              mark: (
                <StatusMark
                  icon={<PlaceRounded />}
                  label={t("battleRun.hereMark")}
                  detail={t("battleRun.hereMarkTip")}
                  color="primary"
                />
              ),
            };
          }}
        />
      )}

      {tab === "battle" && (
        <Box sx={{ flex: 1, minHeight: 0, overflowY: "auto" }}>
          {/* The SAME list the Optimizer lays in — the day headings, the
              filter, the live squad and the per-build submenu all come with
              it rather than being spelled a second time here. */}
          <FightSeedMenu
            inline
            anchor={null}
            accountId={data.accountId}
            roster={roster}
            champOf={champOf}
            onClose={onClose}
            onPick={setPickedFight}
            onPickCommit={(pick) => {
              // `keepUnfieldable` lists fights with NOBODY left to field, and
              // a double click is the natural way to open one. Seeding it
              // would replace the subject with an empty squad, so the gesture
              // does what the footer offers for such a row: it VIEWS it.
              if (pick.members.length > 0) onSeedFromFight(pick, true);
              else if (pick.key != null) onViewFight(pick.key);
              else return;
              onClose();
            }}
            pickedKey={pickedFight?.key ?? null}
            liveSelected={pickedFight != null && pickedFight.key == null}
            // EVERY battle, including ones this account can no longer field:
            // View is half of what this list is for, and a fight whose
            // champions were sold is still a fight to watch. Pick reads
            // `members` and stays dead for those.
            keepUnfieldable
            // EVERY FIGHT ROW keeps its own squad: the champions, the build
            // they wore that day and the stage it ran on — all three of which
            // the row already resolved for its press.
            onSaveAsTeam={onSaveFight}
          />
        </Box>
      )}
    </AppDialog>
  );
}

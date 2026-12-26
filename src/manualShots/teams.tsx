/**
 * The Teams page as its manual shows it (`pageManual.tsx`): the page's own
 * heading, cards and bars, fed a made-up account of seven champions. Nothing
 * here is wired to anything — the manual draws them inert.
 */
import { useMemo, type ReactNode } from "react";
import { DndContext } from "@dnd-kit/core";
import Divider from "@mui/material/Divider";
import MenuList from "@mui/material/MenuList";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import type { FightPlace, RosterDamageRow } from "../api";
import { PickMenuHeading, SectionTitle } from "../components";
import { NO_SENSORS } from "../dnd";
import gameSurface from "../gameSurface";
import { useT } from "../i18n";
import { shippedGearArt } from "../icons";
import { LiveDraftCards } from "../liveDraftCards";
import { PickOrderCard, RolesCard } from "../liveRolesCard";
import {
  ACCESSORY_SLOTS,
  champIndex,
  defaultTags,
  defaultTeams,
  mainStatAtLevel,
  MAX_RANK,
  newTeam,
  NO_SET,
  pieceIndex,
  SET_INFOS,
  SLOT_IDS_DISPLAY,
  slotMainOptions,
  statLineOf,
  type Team,
  type UiChampion,
  type UiPiece,
} from "../optimizer/model";
import { useAccount } from "../optimizer/useAccount";
import type { ManualShot } from "../pageManual";
import {
  cardHeightOf,
  ContestedAlert,
  GearStateToggles,
  MemberCard,
  memberRows,
  pieceLabelOf,
  PlanBar,
  TeamPresses,
  UpdateAllButton,
} from "../pages/TeamsPage";
import { emptyBattleRules, groupOf, newLiveDraft, type LiveDraft, type TeamBattle } from "../plans";
import { playWayRows, RunSettingFields } from "../runConsole";
import { TeamFace } from "../teamFace";
import { TeamNoteCard } from "../teamNoteCard";
import { fieldTeam } from "../teamFight";
import { CONTROLS } from "../theme";
import { exampleAccount, noop } from "./example";

/** How wide each card stands in its picture. */
const W = { ways: 640, mid: 760, draft: 820, plan: 860, team: 980 };

const TEAM_ID = "manual";
/** Champions the game ships portraits for, on no account. */
const KINDS = [1510, 1500, 1490, 1480, 820, 4420, 4630];
/** Their made-up ids: below zero, so no synced champion ever answers to one. */
const IDS = KINDS.map((_, i) => -(i + 1));
const FOES = [40, 1330, 3560];

const DUNGEON: FightPlace = {
  t: "dungeon",
  region: "dragon",
  difficulty: "",
  stage: 20,
  stageId: null,
};

// ---------------------------------------------------------------------------
// The made-up account
// ---------------------------------------------------------------------------

const MAIN_SLOTS = SLOT_IDS_DISPLAY.filter((s) => !ACCESSORY_SLOTS.has(s));
/** Two sets whose art ships for every main slot. */
const [SET_SAVED, SET_WORN] = SET_INFOS.filter(
  (s) =>
    s.setKindId !== NO_SET &&
    s.name != null &&
    MAIN_SLOTS.every((slot) => shippedGearArt({ set: s.setKindId, slot }) != null),
).map((s) => s.setKindId);
const TOP_RARITY = Math.max(...Object.keys(gameSurface.artifacts.rarities).map(Number));
const TOP_LEVEL = 16;

function piece(id: number, slot: number, set: number | undefined, owner: number): UiPiece {
  const key = slotMainOptions(slot)[0];
  const value = key ? mainStatAtLevel(MAX_RANK, slot, key, TOP_LEVEL) : null;
  return {
    id,
    slot,
    set: set ?? NO_SET,
    rank: MAX_RANK,
    rarity: TOP_RARITY,
    level: TOP_LEVEL,
    ascendLevel: 0,
    locked: false,
    requiredFaction: 0,
    mainKey: key ?? null,
    lines: key && value != null ? [statLineOf(key, value, "primary")] : [],
    anomalous: [],
    owner,
    inbox: false,
    reworked: false,
  };
}

/** The first champion's saved pieces: four still worn, two on the second. */
const SAVED = MAIN_SLOTS.map((slot, i) =>
  piece(-100 - i, slot, SET_SAVED, i < 4 ? IDS[0] : IDS[1]),
);
/** What they wear in the other two slots now. */
const WORN = MAIN_SLOTS.slice(4).map((slot, i) => piece(-200 - i, slot, SET_WORN, IDS[0]));
const PIECES = [...SAVED, ...WORN];
const PIECE_BY_ID = pieceIndex(PIECES);
const bySlot = (pieces: UiPiece[]) => Object.fromEntries(pieces.map((p) => [p.slot, p.id]));

/** In the solver's order: HP, ATK, DEF, SPD, RES, ACC, C.RATE, C.DMG. */
const BASE = [18_000, 1200, 1100, 100, 30, 0, 0.15, 0.5];
const BONUS = [24_000, 900, 1500, 95, 60, 180, 0.45, 0.8];

const champion = (id: number, i: number): UiChampion => ({
  id,
  typeId: KINDS[i],
  level: 60,
  xp: 0,
  grade: 6,
  ascension: 6,
  empower: 0,
  blessingGrade: 0,
  rarityId: 0,
  blessingId: 0,
  marker: 0,
  locked: false,
  inStorage: false,
  inReserve: false,
  equipped: i === 0 ? bySlot([...SAVED.slice(0, 4), ...WORN]) : {},
  base: BASE,
  totalBonus: BONUS,
  artifactsBonus: BONUS,
  masteriesBonus: null,
  masteryIds: [],
  relic: null,
  ignoreDefOther: 0,
  skills: [],
  alt: null,
});
const CHAMPIONS = IDS.map(champion);
const CHAMP_BY_ID = champIndex(CHAMPIONS);

const SAVED_AT = Date.now() - 2 * 24 * 60 * 60 * 1000;
const NO_BATTLE: Partial<TeamBattle> = {};

/** The team at `place`, its names from the game's own hero list. */
function useExample(place: FightPlace, battle: Partial<TeamBattle> = NO_BATTLE) {
  const t = useT();
  const { heroOf } = useAccount();
  return useMemo(() => {
    const teams = defaultTeams();
    const blank = newTeam(t("manual.shot.team"), teams, { place });
    const team: Team = {
      ...blank,
      order: IDS,
      entries: Object.fromEntries(
        IDS.map((id, i) => [id, { savedAt: SAVED_AT, gear: i === 0 ? bySlot(SAVED) : {} }]),
      ),
      battle: { ...blank.battle, ...battle },
    };
    teams.teams[TEAM_ID] = team;
    teams.order.push(TEAM_ID);
    const data = exampleAccount({
      accountId: TEAM_ID,
      pieces: PIECES,
      champions: CHAMPIONS,
      tags: defaultTags(),
      teams,
    });
    return {
      t,
      heroOf,
      team,
      teams: teams.teams,
      data,
      fieldedTeam: fieldTeam(TEAM_ID, team, CHAMP_BY_ID, heroOf, t),
    };
  }, [t, heroOf, place, battle]);
}

// ---------------------------------------------------------------------------
// The team and its buttons
// ---------------------------------------------------------------------------

const PRESSES: Parameters<typeof TeamPresses>[0] = {
  playing: null,
  way: "plan",
  prePlay: false,
  onPlay: noop,
  onWays: noop,
  onOptimize: noop,
  inQueue: false,
  queueBlocked: false,
  onQueue: noop,
  onEquip: noop,
  locked: false,
  onLock: noop,
  onMenu: noop,
};

function Head() {
  const t = useT();
  return (
    <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}>
      <SectionTitle>{t("manual.shot.team")}</SectionTitle>
      <TeamPresses {...PRESSES} />
    </Stack>
  );
}

/** The team's heading: its name and what can be done with it. */
export const HEAD_SHOT: ManualShot = { width: W.mid, Shot: Head };

/** A goal of one rule: a lost battle is played again. */
const RETRIES_LOSSES: Partial<TeamBattle> = {
  battleGoal: {
    ...emptyBattleRules(),
    atEnd: [
      {
        id: "r1",
        cond: {
          ...groupOf([
            {
              t: "cond",
              id: "o1",
              subject: { s: "battle" },
              metric: { m: "outcome" },
              cmp: "eq",
              value: { v: "lit", n: 0 },
            },
          ]),
          id: "g1",
        },
        action: { a: "retry" },
      },
    ],
  },
};

const NO_FILTER = { bar: null, shows: () => true, narrowed: false };

function TeamCard({ place, battle }: { place: FightPlace; battle?: Partial<TeamBattle> }) {
  const { team, teams, fieldedTeam, heroOf } = useExample(place, battle);
  return (
    <Stack spacing={CONTROLS.gap.section}>
      <TeamFace
        team={team}
        teamId={TEAM_ID}
        teams={teams}
        fieldedTeam={fieldedTeam}
        champById={CHAMP_BY_ID}
        heroOf={heroOf}
        onChange={noop}
        onAdd={noop}
        onRemove={noop}
        onRemoveMany={noop}
        onReplace={noop}
        onOpenPlan={noop}
        onOpenBattleGoal={noop}
        memberFilter={NO_FILTER}
      />
      <TeamNoteCard
        note={undefined}
        unnamed={false}
        editing={false}
        onEditing={noop}
        onSave={noop}
      />
    </Stack>
  );
}

/** The Team tab: five who play, two reserves. */
export const TEAM_SHOT: ManualShot = {
  width: W.team,
  Shot: () => <TeamCard place={DUNGEON} battle={RETRIES_LOSSES} />,
};

// ---------------------------------------------------------------------------
// Saved gear
// ---------------------------------------------------------------------------

const WORN_DAMAGE: RosterDamageRow = {
  championId: IDS[0],
  damage: 18_400,
  skillTypeId: KINDS[0],
  kitIndex: 1,
  partial: false,
};

function Gear() {
  const { t, data, team, heroOf } = useExample(DUNGEON);
  const auras = useMemo(() => new Map(), []);
  const rows = memberRows(team, CHAMP_BY_ID, heroOf, PIECE_BY_ID, auras, t);
  const row = rows.find((r) => r.heroId === IDS[0])!;
  return (
    <Stack spacing={CONTROLS.gap.toolbar}>
      <Stack direction="row" sx={{ justifyContent: "flex-end" }}>
        <UpdateAllButton disabled={false} onClick={noop} />
      </Stack>
      <ContestedAlert
        what={t("teams.contestedPiece", {
          label: pieceLabelOf(team, PIECE_BY_ID, SAVED[4].id, t),
          holders: [IDS[0], IDS[1]]
            .map((id) => rows.find((r) => r.heroId === id)?.name ?? "")
            .join(", "),
        })}
        onResolve={noop}
      />
      <MemberCard
        row={row}
        height={cardHeightOf(row)}
        data={data}
        heroOf={heroOf}
        pieceById={PIECE_BY_ID}
        champById={CHAMP_BY_ID}
        online
        assumedIgnoreDef={0}
        damageRow={WORN_DAMAGE}
        onApply={noop}
        onUpdate={noop}
        onRemove={noop}
        onReplace={noop}
      />
    </Stack>
  );
}

/** One member's card on the Gear tab: two saved pieces are on someone else. */
export const GEAR_SHOT: ManualShot = { width: CONTROLS.teams.cardMinW + 80, Shot: Gear };

const NO_STATES = new Set<never>();

/** The Gear tab's filter: the three marks a card can wear, with their names. */
export const STATES_SHOT: ManualShot = {
  width: CONTROLS.teams.cardMinW + 80,
  Shot: () => <GearStateToggles value={NO_STATES} onChange={noop} counts={undefined} />,
};

// ---------------------------------------------------------------------------
// A Live Arena team
// ---------------------------------------------------------------------------

const LIVE: FightPlace = { t: "liveArena" };

/** Three roles, a pick order, one draft call, two bans. */
function useLive(): Partial<TeamBattle> {
  const t = useT();
  const { heroOf } = useAccount();
  return useMemo(() => {
    const ref = (type_id: number) => ({ type_id, name: heroOf(type_id)?.name ?? "" });
    const live: LiveDraft = {
      ...newLiveDraft(),
      roles: [
        { id: "r1", name: t("manual.teams.shot.damage"), champs: [IDS[0], IDS[2], IDS[5]] },
        { id: "r2", name: t("manual.teams.shot.support"), champs: [IDS[1], IDS[3], IDS[0]] },
      ],
      picks: [
        { roleId: "r1", count: 2 },
        { roleId: "r2", count: 1 },
      ],
      calls: [
        {
          id: "c1",
          op: "and",
          lines: [{ k: "theyPicked", champs: [ref(FOES[0])], not: false }],
          then: "pick",
          champs: [ref(KINDS[4]), ref(KINDS[5])],
        },
      ],
      bans: [ref(FOES[1]), ref(FOES[2])],
      leaderIds: [IDS[1]],
    };
    return { live };
  }, [t, heroOf]);
}

function Roles() {
  const { team, teams, heroOf } = useExample(LIVE, useLive());
  return (
    <DndContext sensors={NO_SENSORS}>
      <Stack spacing={CONTROLS.gap.section}>
        <RolesCard
          team={team}
          teamId={TEAM_ID}
          teams={teams}
          champById={CHAMP_BY_ID}
          heroOf={heroOf}
          onChange={noop}
        />
        <PickOrderCard team={team} onChange={noop} />
      </Stack>
    </DndContext>
  );
}

export const ROLES_SHOT: ManualShot = { width: W.mid, Shot: Roles };

function Draft() {
  const { team, fieldedTeam, heroOf } = useExample(LIVE, useLive());
  return (
    <DndContext sensors={NO_SENSORS}>
      <LiveDraftCards
        team={team}
        cast={fieldedTeam ?? undefined}
        champById={CHAMP_BY_ID}
        heroOf={heroOf}
        onChange={noop}
      />
    </DndContext>
  );
}

export const DRAFT_SHOT: ManualShot = { width: W.draft, Shot: Draft };

// ---------------------------------------------------------------------------
// Playing
// ---------------------------------------------------------------------------

/** A menu as its press opens it. */
const Open = ({ children }: { children: ReactNode }) => (
  <Paper variant="outlined" sx={{ width: CONTROLS.runRail }}>
    <MenuList dense>{children}</MenuList>
  </Paper>
);

function Ways() {
  const t = useT();
  return (
    <Stack spacing={CONTROLS.gap.wrap}>
      <Stack direction="row" sx={{ gap: CONTROLS.gap.toolbar }}>
        <TeamPresses {...PRESSES} />
      </Stack>
      <Open>
        {playWayRows(t, {
          place: DUNGEON,
          search: null,
          pick: { way: "plan", prePlay: "off" },
          onPick: noop,
        })}
        <Divider />
        <PickMenuHeading>{t("battleRun.thisRun")}</PickMenuHeading>
        <Stack spacing={CONTROLS.pad.dense} sx={{ px: CONTROLS.pad.page, pb: CONTROLS.pad.box }}>
          <RunSettingFields place={DUNGEON} />
        </Stack>
      </Open>
    </Stack>
  );
}

/** Play, with the menu of its arrow open under it. */
export const WAYS_SHOT: ManualShot = { width: W.ways, Shot: Ways };

function Bar() {
  return (
    <PlanBar
      side="skillPriorities"
      onSide={noop}
      pvp={false}
      goalMark={null}
      searchMark={null}
      board={null}
      preview
      onPreview={noop}
      apply={{
        mode: "off",
        stop: { k: "enemy" },
        choose: noop,
        start: noop,
        halt: noop,
        starts: false,
        log: [],
      }}
      copy={null}
    />
  );
}

/** The Battle plan tab's bar, the live preview on. */
export const PLAN_SHOT: ManualShot = { width: W.plan, Shot: Bar };

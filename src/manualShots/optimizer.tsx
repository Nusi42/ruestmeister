/**
 * The Optimizer page's cards as its manual shows them (`pageManual.tsx`): the
 * real components, fed a made-up account — two teams and one champion — with
 * nothing wired to anything. The manual draws them inert.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Box from "@mui/material/Box";
import MenuList from "@mui/material/MenuList";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import ToggleButton from "@mui/material/ToggleButton";
import Typography from "@mui/material/Typography";
import CheckBoxRounded from "@mui/icons-material/CheckBoxRounded";
import { Card, FieldPlate, MenuRow, SubmenuMark } from "../components";
import gameSurface from "../gameSurface";
import { shippedGearArt } from "../icons";
import { EffectExamples } from "../optimizer/effectExamples";
import { PieceCard } from "../optimizer/gearDetail";
import { MarginEditor, RelationFieldBody, matesLabel } from "../optimizer/relationField";
import { relationFieldText } from "../optimizer/relations";
import { heroCorpus } from "../optimizer/useAccount";
import type { ChampionEffectRow, HeroRow, SkillDamageProfile, SolverBuild } from "../api";
import { useT, type TranslateFn } from "../i18n";
import {
  ACC_AXIS,
  ACCESSORY_SLOTS,
  ATK_AXIS,
  BLESSINGS,
  CRIT_DMG_AXIS,
  DEFAULT_TAG_COLORS,
  MASTERY_BY_ID,
  MAX_RANK,
  NO_SET,
  RELICS,
  SET_GROUP_ORDER,
  SET_INFOS,
  SLOT_IDS_DISPLAY,
  SPD_AXIS,
  ascendOptions,
  defaultSettingsFor,
  defaultTags,
  defaultTeamPlan,
  defaultTeams,
  mainStatAtLevel,
  newTeam,
  newTeamMember,
  relicRankName,
  rosterRowOf,
  setGroupOf,
  slotMainOptions,
  slotName,
  solverAxisLabel,
  statLineOf,
  type AccountData,
  type OptimizerSettings,
  type StatRelation,
  type UiChampion,
  type UiPiece,
} from "../optimizer/model";
import {
  VerdictBand,
  poolVerdict,
  type PoolFilterCtx,
  type VerdictRow,
} from "../optimizer/poolInspector";
import {
  emptyQueue,
  FIRST_GEAR_GROUP,
  idleQueueSession,
  idleSearchWatch,
  newTeamEntry,
  SOLO,
  type QueueCtx,
  type QueueEntry,
} from "../optimizer/queue";
import { QueueCard, type QueueSession, type SearchWatch } from "../optimizer/queueRail";
import {
  AuraAreaCard,
  BuildDetail,
  EffectRows,
  EnemyCard,
  GearPoolCard,
  GemstoneSection,
  GlyphFloorsCard,
  GrantPicker,
  OwnChampionCard,
  ResultsTab,
  SetsTab,
  SlotsCard,
  StatPickerGrid,
  StatsTab,
  UpgradesCard,
  orderedMainOptions,
  toBlessingChoice,
  toRelicChoice,
} from "../optimizer/tabs";
import { AfterFinishCard, TeamMode } from "../optimizer/teamMode";
import { manualMark, type ManualShot } from "../pageManual";
import { MemberChip, OptimizerRunCard, TeamLinkButton } from "../pages/OptimizerPage";
import { STONE_SHAPES, STONES } from "../relics";
import { useApp } from "../state";
import { CONTROLS } from "../theme";
import { exampleAccount, noop } from "./example";
import { MenuIcon } from "../menuIcons";

/** The example's ids: two teams that share one champion, and one champion
 *  of their own. */
const TEAM_ID = "manual";
const TEAM_2_ID = "manual2";
const MEMBERS = [1, 2, 3];
const MEMBERS_2 = [3, 5];
const CHAMP_ID = 4;
/** Kinds the game ships portraits for, on no account: the names come from
 *  the hero list. */
const KIND_OF: Record<number, number> = { 1: 3560, 2: 4420, 3: 4630, 4: 1510, 5: 2160 };

const G = CONTROLS.gearCard;
/** A card's own padding around its content, both sides. */
const CARD_PAD = 48;
const THREE_CARDS = 3 * G.minW + 2 * CONTROLS.inspector.gapPx + CARD_PAD;

// ---------------------------------------------------------------------------
// The account
// ---------------------------------------------------------------------------

const MAIN_SLOTS = SLOT_IDS_DISPLAY.filter((s) => !ACCESSORY_SLOTS.has(s));
/** Plain sets whose art ships for every main-gear slot. */
const SETS = SET_INFOS.filter(
  (s) =>
    s.setKindId !== NO_SET &&
    s.name != null &&
    setGroupOf(s) === "fixed" &&
    MAIN_SLOTS.every((slot) => shippedGearArt({ set: s.setKindId, slot }) != null),
).map((s) => s.setKindId);
const RARITY = Math.max(...Object.keys(gameSurface.artifacts.rarities).map(Number));
const TOP_LEVEL = 16;

/** A finished piece, its main stat the game's own value. */
function examplePiece(slot: number, id: number, set: number, extra?: Partial<UiPiece>): UiPiece {
  const key = slotMainOptions(slot).slice(-1)[0];
  const value = key ? mainStatAtLevel(MAX_RANK, slot, key, TOP_LEVEL) : null;
  return {
    id,
    slot,
    set,
    rank: MAX_RANK,
    rarity: RARITY,
    level: TOP_LEVEL,
    ascendLevel: 0,
    locked: false,
    requiredFaction: 0,
    mainKey: key ?? null,
    lines: key && value != null ? [statLineOf(key, value, "primary")] : [],
    anomalous: [],
    owner: null,
    inbox: false,
    reworked: false,
    ...extra,
  };
}

/** One worn piece per main-gear slot, a second one per slot for the builds,
 *  and one still in the Inbox. */
const WORN = MAIN_SLOTS.map((slot, i) => examplePiece(slot, 10 + i, SETS[i < 4 ? 0 : 1]));
const SPARE = MAIN_SLOTS.map((slot, i) => examplePiece(slot, 20 + i, SETS[i < 4 ? 2 : 1]));
const PIECES = [...WORN, ...SPARE, examplePiece(MAIN_SLOTS[0], 30, SETS[3], { inbox: true })];

function exampleChampion(id: number): UiChampion {
  return {
    id,
    typeId: KIND_OF[id],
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
    equipped: id === CHAMP_ID ? Object.fromEntries(WORN.map((p) => [p.slot, p.id])) : {},
    // Made-up round numbers: base, then everything on top, then gear's part.
    base: [15000, 1500, 1000, 100, 30, 0, 0.15, 0.6],
    totalBonus: [24000, 2500, 1300, 95, 60, 140, 0.65, 1.1],
    artifactsBonus: [20000, 2100, 1000, 90, 30, 100, 0.6, 1],
    masteriesBonus: null,
    masteryIds: [],
    relic: null,
    ignoreDefOther: 0,
    skills: [],
    alt: null,
  };
}

const CHAMP = exampleChampion(CHAMP_ID);
const CHAMPIONS = [...MEMBERS, CHAMP_ID, MEMBERS_2[1]].map((id) =>
  id === CHAMP_ID ? CHAMP : exampleChampion(id),
);

function useHeroOf() {
  const [heroes, setHeroes] = useState<Map<number, HeroRow> | null>(null);
  useEffect(() => {
    let alive = true;
    heroCorpus()
      .then((map) => alive && setHeroes(map))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return useMemo(() => (typeId: number) => heroes?.get(typeId), [heroes]);
}

/** The example account: a few pieces, five champions, two teams, one tag.
 *  Its settings weight SPD, so every champion has something to score. */
function useExample() {
  const t = useT();
  const { config } = useApp();
  const heroOf = useHeroOf();
  return useMemo(() => {
    const teams = defaultTeams();
    for (const [id, name, members] of [
      [TEAM_ID, "manual.shot.team", MEMBERS],
      [TEAM_2_ID, "manual.shot.team2", MEMBERS_2],
    ] as const) {
      teams.teams[id] = {
        ...newTeam(t(name), teams, {
          plan: { ...defaultTeamPlan(), members: members.map(newTeamMember), reserveTop: 2 },
        }),
        order: [...members],
      };
      teams.order.push(id);
    }
    const data = exampleAccount({
      accountId: TEAM_ID,
      pieces: PIECES,
      champions: CHAMPIONS,
      tags: {
        ...defaultTags(),
        list: [{ id: 0, label: t("manual.shot.tag"), color: DEFAULT_TAG_COLORS[0], hidden: false }],
        champions: { [MEMBERS[0]]: [0] },
        gear: { [SPARE[0].id]: [0] },
      },
      teams,
    });
    const settings = defaultSettingsFor(config);
    settings.stats[SPD_AXIS].priority = 40;
    return { t, config, heroOf, data, settings };
  }, [t, config, heroOf]);
}

/** The example's settings with `edit` made to a copy of them. */
function useSettings(edit: (s: OptimizerSettings) => void) {
  const ex = useExample();
  const settings = structuredClone(ex.settings);
  edit(settings);
  return { ...ex, settings };
}

// ---------------------------------------------------------------------------
// One champion / a team
// ---------------------------------------------------------------------------

function Run() {
  const t: TranslateFn = useT();
  return (
    <OptimizerRunCard
      t={t}
      constraints={3}
      preview={{
        report: {
          owned: 1480,
          total: 1120,
          perSlot: [],
          dropped: {
            slotDisabled: 0,
            ascensionLocked: 0,
            factionLocked: 0,
            setExcluded: 0,
            setNotRequired: 0,
            ownerExcluded: 0,
            tagProtected: 0,
            pieceProtected: 0,
            tagFiltered: 0,
            mainNotAllowed: 0,
            mainNarrowed: 0,
            inboxExcluded: 0,
          },
          droppedPieces: [],
          pieceIds: [],
          fixedPieceIds: [],
        },
        reduction: null,
        verdicts: null,
        combinations: 2.4e11,
      }}
      keep={{ kept: false, blocked: false, onClick: noop }}
      into={{
        value: SOLO,
        label: t("queue.groupSolo"),
        groups: [
          { id: SOLO, label: t("queue.groupSolo"), solo: true, faces: [] },
          { id: FIRST_GEAR_GROUP, label: t("queue.groupGear"), solo: false, faces: [] },
        ],
        onPick: noop,
      }}
      blockers={[]}
    />
  );
}

/** The team bar: the first member leads, the second is on screen. */
function Bar() {
  const { data, heroOf } = useExample();
  return (
    <Stack direction="row" spacing={CONTROLS.gap.toolbar} sx={{ p: CONTROLS.gap.toolbar }}>
      {data.champions
        .filter((c) => MEMBERS.includes(c.id))
        .map((c, i) => {
          const row = rosterRowOf(c, heroOf);
          return (
            <MemberChip
              key={c.id}
              heroId={c.id}
              row={row}
              name={row.shortName ?? row.name ?? ""}
              source={{ k: "copy", heroId: c.id }}
              leads={i === 0}
              selected={i === 1}
              onMenu={noop}
              onPick={noop}
              onResults={noop}
            />
          );
        })}
    </Stack>
  );
}

export const BAR_SHOT: ManualShot = { width: CONTROLS.cardGrid.minW, Shot: Bar };

const planOf = (data: AccountData) => ({
  ...(data.teams.teams[TEAM_ID].plan ?? defaultTeamPlan()),
  autoEquip: true,
});

function Finish() {
  const { data } = useExample();
  return <AfterFinishCard data={data} plan={planOf(data)} patchPlan={noop} />;
}

export const FINISH_SHOT: ManualShot = { width: CONTROLS.cardGrid.minW, Shot: Finish };

function Team() {
  const { data, config, heroOf } = useExample();
  return (
    <TeamMode
      data={data}
      heroOf={heroOf}
      config={config}
      plan={planOf(data)}
      patchPlan={noop}
      place={null}
      setPlace={noop}
      teamLeader={null}
      onSaveTags={noop}
    />
  );
}

export const TEAM_SHOT: ManualShot = { width: CONTROLS.cardGrid.sheetMaxW, Shot: Team };

/** A shared card on a member's own tab: the team's values, not editable. */
function Linked() {
  const { t, settings } = useSettings((s) => (s.context.aura = [{ axis: SPD_AXIS, amount: 0.19 }]));
  return (
    <AuraAreaCard
      settings={settings}
      onChange={noop}
      areaBonusLevels={{}}
      badge={<TeamLinkButton linked what={t("optimizer.auraAndArea")} onClick={noop} />}
      readOnly
    />
  );
}

export const LINK_SHOT: ManualShot = { width: CONTROLS.cardGrid.minW, Shot: Linked };

// ---------------------------------------------------------------------------
// The queue
// ---------------------------------------------------------------------------

const GROUP_2 = "g2";

/** A team's entry; `ran` names the members who have finished. */
function team(
  id: string,
  teamId: string,
  group: string,
  ran?: readonly number[],
  skipped = false,
): QueueEntry {
  return {
    ...newTeamEntry(id, teamId, group),
    skipped,
    ...(ran && { state: "done", members: Object.fromEntries(ran.map((m) => [m, "done"])) }),
  };
}

function single(id: string, group: string, done = false): QueueEntry {
  return {
    id,
    kind: "single",
    state: done ? "done" : "waiting",
    heroId: CHAMP_ID,
    presetId: null,
    teamCopy: null,
    group,
    reserveTop: 1,
    outcome: done
      ? { score: 0.92, base: 0.8, builds: 10, finishedMs: 0, pieces: SPARE.map((p) => p.id) }
      : null,
    skipped: false,
  };
}

/** Six pieces for each champion named: what a finished team keeps. */
const kept = (entryId: string, ids: readonly number[]) =>
  Object.fromEntries(
    ids.map((id) => [`${entryId}:${id}`, [0, 1, 2, 3, 4, 5].map((n) => id * 100 + n)]),
  );

const sessionOf = (
  queue: Partial<QueueSession["queue"]>,
  rest?: Partial<QueueSession>,
): QueueSession => ({
  ...idleQueueSession(),
  queue: { ...emptyQueue(), ...queue },
  ...rest,
});

const IDLE_WATCH: SearchWatch = idleSearchWatch(0);

function Queue(props: { session: QueueSession; watch?: SearchWatch; draft?: QueueEntry }) {
  const { t, data, settings, heroOf } = useExample();
  const ctx: QueueCtx = {
    accountId: data.accountId,
    data: () => data,
    optimizerCfg: () => undefined,
    settingsOf: () => settings,
    saveTags: noop,
    saveTeams: noop,
    online: () => false,
    holdLiveSync: noop,
    heroName: () => "",
    t,
    manualBusy: () => false,
    onRunRecorded: noop,
    onTeamRecorded: noop,
  };
  return (
    <QueueCard
      data={data}
      heroOf={heroOf}
      onEditTeam={noop}
      onShowResults={noop}
      onStopOrphan={noop}
      onMoveMember={noop}
      ctx={ctx}
      session={props.session}
      watch={props.watch ?? IDLE_WATCH}
      draft={props.draft}
    />
  );
}

/** The Run card alone, for what a run is. */
export const RUN_SHOT: ManualShot = { width: CONTROLS.runRail, Shot: Run };

/** The page's right column: a waiting team, and the champion on screen
 *  dashed above it in Solo. */
const RAIL_SESSION = sessionOf({ entries: [team("q1", TEAM_ID, FIRST_GEAR_GROUP)] });
const RAIL_DRAFT = single("draft", SOLO);

export const RAIL_SHOT: ManualShot = {
  width: CONTROLS.runRail,
  Shot: () => (
    <Stack spacing={CONTROLS.gap.section}>
      <Run />
      <Queue session={RAIL_SESSION} draft={RAIL_DRAFT} />
    </Stack>
  ),
};

/** The team's second member in the last stage, no better build for a while. */
const LIVE_SESSION = sessionOf(
  {
    entries: [
      { ...team("q1", TEAM_ID, FIRST_GEAR_GROUP), members: { [MEMBERS[0]]: "done" } } as QueueEntry,
    ],
  },
  { running: true, current: { entryId: "q1", heroId: MEMBERS[1] } },
);
const LIVE_WATCH: SearchWatch = {
  ...IDLE_WATCH,
  live: true,
  championId: MEMBERS[1],
  startMs: 0,
  nowMs: 95_000,
  best: 0.9,
  rate: 2_400_000,
  converged: true,
  progress: {
    phase: "exhaustive",
    evaluated: 1_250_000,
    checked: 210_000_000,
    best: 0.9,
    covered: 0.4,
  },
  stage: {
    phase: "exhaustive",
    t0: 20_000,
    cmax: 0.4,
    lastC: 0.4,
    lastT: 0,
    coverRate: null,
    etaMs: null,
    etaAt: 0,
  },
};

function Live() {
  // The last gain is told as time gone by: a minute, whenever it is drawn.
  const [watch] = useState(() => ({ ...LIVE_WATCH, bestAt: Date.now() - 65_000 }));
  return <Queue session={LIVE_SESSION} watch={watch} />;
}

export const LIVE_SHOT: ManualShot = { width: CONTROLS.runRail, Shot: Live };

/** Solo and two gear groups. */
const GROUPS_SESSION = sessionOf({
  groups: [FIRST_GEAR_GROUP, GROUP_2],
  entries: [
    single("q0", SOLO, true),
    team("q1", TEAM_ID, FIRST_GEAR_GROUP, MEMBERS),
    single("q2", FIRST_GEAR_GROUP),
    team("q3", TEAM_2_ID, GROUP_2, MEMBERS_2),
  ],
  reserved: { ...kept("q1", MEMBERS), ...kept("q3", MEMBERS_2) },
});

export const GROUPS_SHOT: ManualShot = {
  width: CONTROLS.runRail,
  Shot: () => <Queue session={GROUPS_SESSION} />,
};

/** Two teams that share a champion in one flat order, and a group that is
 *  not flat. */
const FLAT_SESSION = sessionOf({
  groups: [FIRST_GEAR_GROUP, GROUP_2],
  flat: [FIRST_GEAR_GROUP],
  flatOrder: {
    [FIRST_GEAR_GROUP]: [
      { entryId: "q1", heroId: MEMBERS[0] },
      { entryId: "q2", heroId: MEMBERS_2[0] },
      { entryId: "q1", heroId: MEMBERS[1] },
      { entryId: "q2", heroId: MEMBERS_2[1] },
      { entryId: "q1", heroId: MEMBERS[2] },
    ],
  },
  entries: [
    team("q1", TEAM_ID, FIRST_GEAR_GROUP),
    team("q2", TEAM_2_ID, FIRST_GEAR_GROUP),
    single("q3", GROUP_2),
  ],
});

export const FLAT_SHOT: ManualShot = {
  width: CONTROLS.runRail,
  Shot: () => <Queue session={FLAT_SESSION} />,
};

/** A finished team set aside, and a finished champion under it. */
const AGAIN_SESSION = sessionOf({
  entries: [
    team("q1", TEAM_ID, FIRST_GEAR_GROUP, MEMBERS, true),
    single("q2", FIRST_GEAR_GROUP, true),
  ],
  reserved: { ...kept("q1", MEMBERS), q2: SPARE.map((p) => p.id) },
});

export const AGAIN_SHOT: ManualShot = {
  width: CONTROLS.runRail,
  Shot: () => <Queue session={AGAIN_SESSION} />,
};

// ---------------------------------------------------------------------------
// Scoring
// ---------------------------------------------------------------------------

/** Two active skills whose damage grows with ATK and C.DMG. */
const PROFILES: SkillDamageProfile[] = [0, 1].map((i) => ({
  kitIndex: i,
  form: 1,
  active: true,
  maxLevel: 5,
  level: 5,
  booked: i === 0 ? 5 : 3,
  books: [],
  rotation: {
    form: 1,
    kitIndex: i,
    skillId: i + 1,
    auto: (2 - i) / 3,
    cooldown: 3 * i,
    casts: (2 - i) / 3,
    damaging: true,
  },
  skillId: i + 1,
  name: null,
  description: null,
  formulas: [],
  axes: [ATK_AXIS, CRIT_DMG_AXIS],
  partial: false,
  linear: { c0: 0, coeff: [0, 4] },
  reason: null,
  unresolvedFormula: [],
  unresolvedCondition: [],
}));

/** Weighted eHP, Damage and SPD, so HP, DEF, ATK and C.DMG grey out, with an
 *  ACC minimum. `right` shows the table scrolled to its last columns. */
function Stats(props: { only: "stats" | "ties"; right?: boolean }) {
  const { settings, heroOf } = useSettings((s) => {
    s.ehpPriority = 30;
    s.damage.priority = 60;
    s.stats[ACC_AXIS].min = 250;
    s.tieBreakers = [SPD_AXIS, "ehp"];
    s.tieTolerance = 2;
  });
  const ref = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (!props.right) return;
    const box = ref.current?.querySelector("table")?.parentElement;
    if (box) box.scrollLeft = box.scrollWidth;
  });
  return (
    <Box ref={ref}>
      <StatsTab
        settings={settings}
        onChange={noop}
        champ={CHAMP}
        heroOf={heroOf}
        ceilings={{
          values: [82000, 7200, 4900, 340, 420, 510, 1, 3.4],
          ehp: 210000,
          ehpLowerBound: false,
        }}
        ceilingsPending={false}
        profiles={PROFILES}
        areaBonusLevels={{}}
        currentAnom={[]}
        onOpenEnemy={noop}
        only={props.only}
        sheetOpen={props.right}
      />
    </Box>
  );
}

export const STATS_SHOT: ManualShot = {
  width: CONTROLS.cardGrid.sheetMaxW,
  Shot: () => <Stats only="stats" />,
};
export const COLUMNS_SHOT: ManualShot = {
  width: CONTROLS.cardGrid.sheetMaxW,
  Shot: () => <Stats only="stats" right />,
};
export const TIES_SHOT: ManualShot = {
  width: CONTROLS.toleranceSlider + 250,
  Shot: () => <Stats only="ties" />,
};

// ---------------------------------------------------------------------------
// A Min or Max that names team-mates (F16)
// ---------------------------------------------------------------------------

function useMateExample() {
  const heroOf = useHeroOf();
  return useMemo(() => {
    const faces = new Map(CHAMPIONS.map((c) => [c.id, rosterRowOf(c, heroOf)]));
    return {
      faceOf: (id: number) => faces.get(id) ?? null,
      nameOf: (id: number) => faces.get(id)?.name ?? "",
    };
  }, [heroOf]);
}

/** A relation's field as the Stats tab draws it. */
function RelField(props: { rel: StatRelation; kind: "min" | "max"; warn?: boolean }) {
  const t = useT();
  const view = useMateExample();
  return (
    <FieldPlate
      width={CONTROLS.limitFieldW}
      // As `relationWords` titles a relation whose number is not known yet.
      label={t("rel.titlePending", {
        bound: t(props.kind === "min" ? "stats.colMin" : "stats.colMax"),
        mate: matesLabel(t, props.rel, view.nameOf),
        margin: relationFieldText(props.kind, props.rel, SPD_AXIS),
      })}
      warn={props.warn ?? false}
      onOpen={noop}
    >
      <RelationFieldBody
        rel={props.rel}
        kind={props.kind}
        axis={SPD_AXIS}
        view={view}
        gone={false}
      />
    </FieldPlate>
  );
}

/** The manual's own example: Arbiter at least 10 SPD above Lilitu. */
const ONE: StatRelation = { mates: [MEMBERS[0]], by: 10, unit: "flat", at: 0 };
const EVERY: StatRelation = { mates: "all", by: 1, unit: "flat", at: 0 };

/** A field under its column's name. */
function Captioned(props: { caption: string; children: ReactNode }) {
  return (
    <Stack spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
      <Typography variant="caps">{props.caption}</Typography>
      {props.children}
    </Stack>
  );
}

/** One of the field's menus, under the heading it opens with. */
function FieldMenu(props: { kind: "min" | "max"; children: ReactNode }) {
  const t = useT();
  return (
    <Card
      plain
      title={t("rel.menuHeading", {
        stat: solverAxisLabel(SPD_AXIS, t),
        bound: t(props.kind === "min" ? "stats.colMin" : "stats.colMax"),
      })}
    >
      <MenuList dense>{props.children}</MenuList>
    </Card>
  );
}

/** A Min and a Max that name team-mates, the menus that set them, and the
 *  dimmed row a champion optimized alone sees. */
function Relations() {
  const t = useT();
  const stat = solverAxisLabel(SPD_AXIS, t);
  return (
    <Stack spacing={CONTROLS.gap.toolbar}>
      <Stack direction="row" sx={{ gap: CONTROLS.gap.section }}>
        <Captioned caption={t("stats.colMin")}>
          <RelField rel={EVERY} kind="min" />
        </Captioned>
        <Captioned caption={t("stats.colMax")}>
          <RelField rel={ONE} kind="max" />
        </Captioned>
      </Stack>
      <FieldMenu kind="min">
        <MenuRow
          icon={<MenuIcon of="aNumber" />}
          label={t("rel.aNumber")}
          detail={t("rel.aNumberMinDetail", { stat })}
        />
        <MenuRow
          icon={<MenuIcon of="compareMates" />}
          label={t("rel.moreThan")}
          trailing={<SubmenuMark />}
        />
        <MenuRow
          icon={<CheckBoxRounded />}
          label={t("rel.everyMate")}
          detail={t("rel.everyMinDetail", { stat })}
        />
      </FieldMenu>
      <FieldMenu kind="max">
        <MenuRow
          icon={<MenuIcon of="compareMates" />}
          label={t("rel.lessThan")}
          trailing={<SubmenuMark />}
        />
        <MenuRow
          icon={<MenuIcon of="compareMates" />}
          label={t("rel.lessThan")}
          detail={t("rel.aloneDetail")}
          disabled
          trailing={<SubmenuMark />}
        />
      </FieldMenu>
    </Stack>
  );
}

export const RELATION_SHOT: ManualShot = { width: CONTROLS.cardGrid.minW, Shot: Relations };

/** The menu of a field that names a team-mate: the margin and the way back
 *  to a number, under a field whose relation closes a loop. */
function Margin() {
  const t = useT();
  return (
    <Stack spacing={CONTROLS.gap.toolbar}>
      <Box sx={{ alignSelf: "flex-start" }} {...manualMark("manual.opt.rel.warnMid")}>
        <RelField rel={{ ...ONE, mates: [MEMBERS[1]] }} kind="min" warn />
      </Box>
      <FieldMenu kind="min">
        <MarginEditor
          kind="min"
          rel={ONE}
          stat={solverAxisLabel(SPD_AXIS, t)}
          axis={SPD_AXIS}
          lines={[t("rel.bothRun")]}
          onChange={noop}
        />
        <MenuRow
          icon={<MenuIcon of="aNumber" />}
          label={t("rel.backToNumber")}
          detail={t("rel.backKeepsDetail", { value: "251", bound: t("stats.colMin") })}
        />
      </FieldMenu>
    </Stack>
  );
}

export const MARGIN_SHOT: ManualShot = { width: CONTROLS.cardGrid.minW, Shot: Margin };

// ---------------------------------------------------------------------------
// Sets, slots and the gear pool
// ---------------------------------------------------------------------------

/** Two alternatives over one part of the set wall: a required and an
 *  excluded set, then another required one. */
function Sets() {
  const { settings } = useSettings((s) => {
    s.requiredSets = [{ set: SETS[2], pieces: 4 }];
    s.excludedSets = [SETS[0]];
    s.setAlternatives = [{ requiredSets: [{ set: SETS[3], pieces: 4 }], excludedSets: [] }];
  });
  return (
    <SetsTab
      settings={settings}
      onChange={noop}
      wornSets={[[SETS[0], 1]]}
      groups={SET_GROUP_ORDER.slice(0, 1)}
    />
  );
}

export const SETS_SHOT: ManualShot = { width: CONTROLS.cardGrid.sheetMaxW, Shot: Sets };

/** A slot with several main stats to pick from. */
const PICK_SLOT = MAIN_SLOTS.find((s) => slotMainOptions(s).length > 1) ?? MAIN_SLOTS[0];

const slotted = (s: OptimizerSettings) => {
  s.slots[String(MAIN_SLOTS[0])].mode = "current";
  s.slots[String(PICK_SLOT)].mains = orderedMainOptions(PICK_SLOT).slice(-2);
  s.slots[String(PICK_SLOT)].ascend = ascendOptions(PICK_SLOT).slice(0, 2);
};

function Slots() {
  const { settings } = useSettings(slotted);
  return (
    // Room for the number under a slot's middle choice.
    <Box sx={{ "& .MuiToggleButtonGroup-root": { mb: CONTROLS.gap.section } }}>
      <SlotsCard
        settings={settings}
        set={noop}
        championAscension={CHAMP.ascension}
        championRank={CHAMP.grade}
        onMains={noop}
        onAscend={noop}
      />
    </Box>
  );
}

export const SLOTS_SHOT: ManualShot = {
  width: (CONTROLS.slots.slotTile + CONTROLS.manual.slotRoom) * 3,
  Shot: Slots,
};

/** The two pickers a slot opens, as their popovers draw them. */
function Pickers() {
  const { t, settings } = useSettings(slotted);
  const cfg = settings.slots[String(PICK_SLOT)];
  return (
    <Stack spacing={CONTROLS.gap.section}>
      <Paper variant="outlined">
        <StatPickerGrid
          title={t("slots.mainsTitle", { slot: slotName(PICK_SLOT) })}
          options={orderedMainOptions(PICK_SLOT)}
          selected={(key) => cfg.mains.includes(key)}
          onToggle={noop}
          onAll={noop}
          onNone={noop}
        />
      </Paper>
      <Paper variant="outlined">
        <StatPickerGrid
          title={t("slots.ascendTitle", { slot: slotName(PICK_SLOT) })}
          options={ascendOptions(PICK_SLOT)}
          selected={(key) => cfg.ascend.includes(key)}
          lead={
            <Box>
              <ToggleButton value="none">{t("slots.ascendNone")}</ToggleButton>
            </Box>
          }
          onToggle={noop}
          onAll={noop}
          onNone={noop}
        />
      </Paper>
    </Stack>
  );
}

export const PICKERS_SHOT: ManualShot = { width: CONTROLS.cardGrid.minW, Shot: Pickers };

function Upgrades() {
  const { settings } = useSettings((s) => (s.pool.level16 = true));
  return (
    <Stack spacing={CONTROLS.gap.section}>
      <UpgradesCard settings={settings} set={noop} />
      <GlyphFloorsCard settings={settings} set={noop} />
    </Stack>
  );
}

export const UPGRADES_SHOT: ManualShot = { width: CONTROLS.cardGrid.minW, Shot: Upgrades };

/** Every row of the gear pool, with a champion, a tag and a team kept out. */
function Pool() {
  const { data, settings, heroOf } = useSettings((s) => {
    s.pool.othersGear = true;
    s.pool.excludedChampions = [MEMBERS[1]];
    s.pool.excludedTags = [0];
    s.pool.excludedTeams = [TEAM_2_ID];
  });
  return (
    <GearPoolCard
      settings={settings}
      set={noop}
      data={data}
      championId={CHAMP_ID}
      heroOf={heroOf}
      onSaveTags={noop}
    />
  );
}

export const POOL_SHOT: ManualShot = { width: CONTROLS.cardGrid.minW, Shot: Pool };

const verdict = (piece: UiPiece, rest?: Partial<VerdictRow>): VerdictRow => ({
  piece,
  shown: piece,
  ceiling: null,
  bucket: "search",
  beatenBy: null,
  beatenByShown: null,
  beatenByCeiling: null,
  axes: null,
  reason: null,
  ...rest,
});

/** One piece per verdict, as the Candidates tab shows it, under the filter
 *  that picks the verdicts. */
function Candidates() {
  const { t, data, heroOf } = useExample();
  const [a, b, c] = SPARE;
  const rows = [
    verdict(a),
    verdict(b, {
      bucket: "beaten",
      beatenBy: WORN[1],
      beatenByShown: WORN[1],
      axes: [{ stat: SPD_AXIS, own: 9, dominator: 21 }],
    }),
    verdict(c, { bucket: "filtered", reason: t("pool.reasonSetExcluded") }),
  ];
  // The control reads only the words and the counts of the filter's context.
  const ctx = { t, counts: { search: 310, beaten: 640, filtered: 170 } } as PoolFilterCtx;
  return (
    <Card title={t("pieces.title")}>
      <Stack spacing={CONTROLS.gap.toolbar}>
        {poolVerdict.Control && (
          <poolVerdict.Control
            value={new Set(["search", "beaten", "filtered"])}
            onChange={noop}
            ctx={ctx}
          />
        )}
        <Stack direction="row" spacing={CONTROLS.gap.wrap}>
          {rows.map((r) => (
            <Stack key={r.piece.id} spacing={CONTROLS.gap.wrap} sx={{ width: G.minW }}>
              <PieceCard piece={r.piece} data={data} heroOf={heroOf} />
              <Box sx={{ height: CONTROLS.inspector.verdictH }}>
                <VerdictBand row={r} data={data} heroOf={heroOf} />
              </Box>
            </Stack>
          ))}
        </Stack>
      </Stack>
    </Card>
  );
}

export const CANDIDATES_SHOT: ManualShot = { width: THREE_CARDS, Shot: Candidates };

// ---------------------------------------------------------------------------
// The scenario and the enemy
// ---------------------------------------------------------------------------

function Own() {
  const { settings } = useExample();
  return <OwnChampionCard settings={settings} onChange={noop} champ={CHAMP} profiles={PROFILES} />;
}

export const OWN_SHOT: ManualShot = { width: CONTROLS.cardGrid.minW, Shot: Own };

const EX = gameSurface.effectExamples.masteries;

const effect = (id: number, rest: Partial<ChampionEffectRow>): ChampionEffectRow => ({
  skillId: id,
  name: MASTERY_BY_ID.get(id)?.name ?? null,
  description: null,
  ig: 0,
  dmul: 0,
  rider: 0,
  taken: 0,
  active: true,
  unresolved: [],
  chance: null,
  modeled: true,
  ...rest,
});

/** One mastery on each setting: Always, a share of hits, Never. */
function Effects() {
  const { t, settings } = useExample();
  return (
    <Card title={t("scenario.masteries")}>
      <EffectRows
        rows={[
          effect(EX.taken, { taken: 0.05 }),
          effect(EX.chance, { rider: 12000, chance: 0.6 }),
          effect(EX.condition, { dmul: 0.08, active: false }),
        ]}
        settings={settings}
        onChange={noop}
      />
    </Card>
  );
}

export const EFFECTS_SHOT: ManualShot = { width: CONTROLS.cardGrid.minW, Shot: Effects };

/** What Always and a share make of one effect of each kind: the table the
 *  Masteries, Blessing and Relic hovers carry. */
export const EXAMPLES_SHOT: ManualShot = { width: CONTROLS.cardGrid.minW, Shot: EffectExamples };

/** The blessing and the relic the score counts. */
function Grants() {
  const { t, settings } = useExample();
  // Two of one gemstone and an empty slot: the strip the manual explains.
  const [held, other] = STONE_SHAPES;
  const kind = STONES.find((k) => k.shape === held.key)!;
  const champ: UiChampion = {
    ...CHAMP,
    relic: {
      typeId: RELICS[0].id,
      level: 9,
      rank: relicRankName(3),
      stones: [
        { shape: held.key, typeId: kind.id },
        { shape: held.key, typeId: kind.id },
        { shape: other.key, typeId: null },
      ],
    },
  };
  const worn = [
    {
      title: t("scenario.blessingHeading"),
      what: "grant.blessingMid",
      choice: toBlessingChoice(BLESSINGS[0], 4, null, t),
    },
    {
      title: t("scenario.relicHeading"),
      what: "grant.relicMid",
      choice: toRelicChoice(RELICS[0], 0, t),
    },
  ] as const;
  return (
    <Stack spacing={CONTROLS.gap.section}>
      {worn.map((g) => (
        <Card key={g.what} title={g.title}>
          <GrantPicker
            label={g.what}
            choices={[g.choice]}
            worn={g.choice}
            value={null}
            onChange={noop}
          />
          {g.what === "grant.relicMid" && (
            <GemstoneSection
              settings={settings}
              onChange={noop}
              champ={champ}
              rows={[]}
              pending={false}
              firstLoad={false}
              roster={[champ]}
            />
          )}
        </Card>
      ))}
    </Stack>
  );
}

export const GRANTS_SHOT: ManualShot = { width: CONTROLS.cardGrid.minW, Shot: Grants };

function Aura() {
  const { settings } = useSettings((s) => (s.context.aura = [{ axis: SPD_AXIS, amount: 0.19 }]));
  return <AuraAreaCard settings={settings} onChange={noop} areaBonusLevels={{}} />;
}

export const AURA_SHOT: ManualShot = { width: CONTROLS.cardGrid.minW, Shot: Aura };

function Enemy() {
  const { settings, heroOf } = useExample();
  return <EnemyCard settings={settings} set={noop} heroOf={heroOf} />;
}

export const ENEMY_SHOT: ManualShot = { width: CONTROLS.cardGrid.minW, Shot: Enemy };

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

/** Three builds from two alternatives, better than the worn gear in SPD. */
const BUILDS: SolverBuild[] = [0, 1, 2].map((i) => ({
  score: 0.94 - i * 0.02,
  piece_ids: SPARE.map((p) => p.id),
  ascends: [],
  shapes: [],
  totals: [41000 - i * 900, 4300 + i * 150, 2400, 262 - i * 6, 95, 180 + i * 20, 0.9, 1.9],
  gear: [],
  sets: [
    [SETS[i === 1 ? 3 : 2], 1],
    [SETS[1], 1],
  ],
  damage: null,
  setup: i === 1 ? 1 : 0,
}));

/** The team's saved gear: the worn set with one spare piece swapped in. */
const SAVED_IDS = [SPARE[0].id, ...WORN.slice(1).map((p) => p.id)];

function Results() {
  const { t, data, settings, heroOf } = useExample();
  return (
    <ResultsTab
      saved={{
        team: t("manual.shot.team"),
        ids: SAVED_IDS,
        empty: [],
        gone: [],
        build: { ...BUILDS[2], piece_ids: SAVED_IDS, score: 0.85, setup: undefined },
        score: 0.85,
      }}
      data={data}
      champ={CHAMP}
      currentAnom={[]}
      builds={BUILDS}
      scoredWith={settings}
      currentScore={0.81}
      complete
      settingsChanged
      heroOf={heroOf}
      onSaveTags={noop}
      openFirst={false}
    />
  );
}

/** The table's left part, the way a narrow window shows it. */
export const RESULTS_SHOT: ManualShot = { width: CONTROLS.cardGrid.sheetMaxW, Shot: Results };

function Build() {
  const { t, data, settings, heroOf } = useExample();
  return (
    <BuildDetail
      data={data}
      champ={CHAMP}
      build={BUILDS[0]}
      scoredWith={settings}
      heroOf={heroOf}
      onSaveTags={noop}
      saveToTeam={{ name: t("manual.shot.team"), save: noop, holds: () => false }}
    />
  );
}

/** The 3×3 field and, beside it, its column of buttons. */
const BUTTON_COLUMN = 140;

export const BUILD_SHOT: ManualShot = { width: THREE_CARDS + BUTTON_COLUMN, Shot: Build };

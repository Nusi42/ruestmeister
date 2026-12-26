/**
 * The Gear page as its manual shows it (`pageManual.tsx`): the page's own
 * sell and upgrade controls, its piece cards and the two panels they open,
 * fed four made-up pieces. Nothing here is wired to anything — the manual
 * draws them inert.
 */
import { useMemo, type ReactNode } from "react";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";
import type { SfcPieceVerdict } from "../api";
import { Card, StatusSwitch } from "../components";
import {
  gearImproveChance,
  gearImproveView,
  gearSfcScope,
  gearSfcVerdict,
  type GearFilterCtx,
} from "../filters/gearDims";
import gameSurface from "../gameSurface";
import { useT } from "../i18n";
import type { ManualShot } from "../pageManual";
import {
  NavMirrorView,
  SellStageBody,
  sellGuardOf,
  SellStageControls,
  splitSelection,
  type SellMirror,
} from "../sellStage";
import { CONTROLS } from "../theme";
import {
  planUpgrade,
  UpgradeRunBody,
  UpgradeRunControls,
  type EventStop,
  type UpgradeRunState,
} from "../upgradeRun";
import { PieceCard } from "../optimizer/gearDetail";
import { shippedGearArt } from "../icons";
import { exampleAccount, noop } from "./example";
import {
  ACCESSORY_SLOTS,
  ASCEND_MIN_LEVEL,
  DEFAULT_TAG_COLORS,
  defaultTeams,
  EMPTY_TAGS,
  mainStatAtLevel,
  MAX_RANK,
  NO_SET,
  pieceIndex,
  SET_INFOS,
  SLOT_IDS_DISPLAY,
  slotMainOptions,
  statLineOf,
  vetoTable,
  type AccountData,
  type Tags,
  type UiPiece,
} from "../optimizer/model";

const noHero = () => undefined;

const G = CONTROLS.gearCard;
const I = CONTROLS.inspector;
/** Two cards side by side, as large as the page draws them. */
const WIDTH = 2 * G.minW + I.gapPx;

/** Four main-gear slots, the game's first on its gear screen. */
const SLOTS = SLOT_IDS_DISPLAY.filter((s) => !ACCESSORY_SLOTS.has(s)).slice(0, 4);
/** A set whose art ships for all four, so the cards draw real pictures. */
const SET =
  SET_INFOS.find(
    (s) =>
      s.setKindId !== NO_SET &&
      s.name != null &&
      SLOTS.every((slot) => shippedGearArt({ set: s.setKindId, slot }) != null),
  )?.setKindId ?? NO_SET;
/** A rarity whose pieces have substats from the start: the fourth real one
 *  (0 is "none"). */
const RARITY = Object.keys(gameSurface.artifacts.rarities)
  .map(Number)
  .filter((r) => r > 0)
  .sort((x, y) => x - y)[3]!;
/** The levels the four pieces are at. */
const LEVELS = [0, 8, 12, 4];

/** What a substat is made of here: every main stat some slot can have, at
 *  that slot's own value for level 0, which is about the size of a roll. */
const SUBS = SLOT_IDS_DISPLAY.flatMap((slot) =>
  slotMainOptions(slot).map((key) => ({ key, value: mainStatAtLevel(MAX_RANK, slot, key, 0) })),
).filter((x, i, all) => x.value != null && all.findIndex((y) => y.key === x.key) === i);

/** A made-up piece: its main stat the game's own value for `level`, and four
 *  substats from `SUBS`. */
function examplePiece(slot: number, at: number): UiPiece {
  const level = LEVELS[at]!;
  const key = slotMainOptions(slot)[0];
  const value = key ? mainStatAtLevel(MAX_RANK, slot, key, level) : null;
  const subs = SUBS.filter((x) => x.key !== key).slice(at, at + 4);
  return {
    id: at + 1,
    slot,
    set: SET,
    rank: MAX_RANK,
    rarity: RARITY,
    level,
    ascendLevel: 0,
    locked: false,
    requiredFaction: 0,
    mainKey: key ?? null,
    lines: [
      ...(key && value != null ? [statLineOf(key, value, "primary")] : []),
      ...subs.map((x) => statLineOf(x.key, x.value!, "sub")),
    ],
    anomalous: [],
    owner: null,
    inbox: false,
    reworked: false,
  };
}

const PIECES = SLOTS.map(examplePiece);
const PIECE_BY_ID = pieceIndex(PIECES);
const IDS = PIECES.map((p) => p.id);

/** The account the cards read: the example pieces, and one tag that the
 *  second piece carries and that never upgrades. */
function useExampleData(): AccountData {
  const t = useT();
  return useMemo(() => {
    const held = IDS[1]!;
    const tags: Tags = {
      ...EMPTY_TAGS,
      list: [{ id: 0, label: t("manual.shot.tag"), color: DEFAULT_TAG_COLORS[0], hidden: false }],
      gear: { [held]: [0] },
      vetoes: vetoTable((kind) => (kind === "upgrade" ? [0] : [])),
    };
    return exampleAccount({
      accountId: "",
      pieces: PIECES,
      champions: [],
      tags,
      teams: defaultTeams(),
    });
  }, [t]);
}

/** Mirror as the page holds it, over `selected`. */
function exampleMirror(on: boolean, selling: boolean, selected: number[], tags: Tags): SellMirror {
  const guard = { tags, teamGear: new Set<number>(), neverSell: new Set<number>() };
  return {
    on,
    toggle: noop,
    selling: on && selling,
    following: on && !selling,
    error: null,
    split: splitSelection(selected, PIECE_BY_ID, null, guard),
    pickFamily: noop,
    held: 0,
    heldIds: [],
    askKept: noop,
    askingKept: null,
    closeKept: noop,
    letKeptGo: noop,
    pieceById: PIECE_BY_ID,
    sfcPiece: null,
    guard,
  };
}

/** The page header's sell and upgrade controls over `selected`. */
function Header(props: { on: boolean; selling?: boolean; selected: number[] }) {
  const data = useExampleData();
  return (
    <Stack direction="row" spacing={CONTROLS.gap.toolbar} sx={{ alignItems: "center" }}>
      <SellStageControls
        mirror={exampleMirror(props.on, props.selling ?? false, props.selected, data.tags)}
        data={data}
        heroOf={noHero}
      />
      <UpgradeRunControls
        selection={props.selected}
        ticked={props.selected}
        shown={IDS}
        pieceById={PIECE_BY_ID}
        data={data}
        heroOf={noHero}
        onSaveTags={noop}
        onSaveGearStats={noop}
        sellfile={{ verdicts: new Map(), guard: sellGuardOf(data, [], undefined) }}
      />
    </Stack>
  );
}

/** The page's cards: `count` of them, two to a row. */
function Cards(props: {
  count: number;
  selected?: number[];
  verdicts?: SfcPieceVerdict[];
  chances?: number[];
}) {
  const data = useExampleData();
  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: "repeat(2, 1fr)",
        gap: CONTROLS.gap.toolbar,
      }}
    >
      {PIECES.slice(0, props.count).map((p, i) => (
        <PieceCard
          key={p.id}
          piece={p}
          data={data}
          heroOf={noHero}
          selected={props.selected?.includes(p.id)}
          sfcVerdict={props.verdicts?.[i]}
          sfcNamesRule
          improveChance={props.chances?.[i]}
        />
      ))}
    </Box>
  );
}

/** The header over two cards, `selected` ticked. */
function Page(props: { on: boolean; selling?: boolean; selected: number[]; children?: ReactNode }) {
  return (
    <Stack spacing={CONTROLS.gap.section}>
      <Header {...props} />
      <Cards count={2} selected={props.selected} />
      {props.children}
    </Stack>
  );
}

/** Mirror following the game: one piece at a time. */
export const MIRROR_SHOT: ManualShot = {
  width: WIDTH,
  Shot: () => <Page on selected={IDS.slice(0, 1)} />,
};

/** Mirror while the game sells: the ticks follow the selection. */
export const MIRROR_SELL_SHOT: ManualShot = {
  width: WIDTH,
  Shot: () => <Page on selling selected={IDS.slice(0, 2)} />,
};

/** Without Mirror: the tick buttons, and what a round says once it ticked. */
function Ticked() {
  const selected = IDS.slice(0, 2);
  return (
    <Page on={false} selected={selected}>
      <Paper variant="outlined">
        <SellStageBody
          family="artifacts"
          count={selected.length}
          report={{
            family: "artifacts",
            heroId: 0,
            staged: selected,
            unstaged: [],
            skipped: [],
            count: selected.length,
            // Made up, like the pieces.
            priceSilver: 3000,
            equippedFilterOn: false,
            enteredSellMode: true,
          }}
          error={null}
          unstaged={false}
          onUnstage={noop}
          onClose={noop}
        />
      </Paper>
    </Page>
  );
}

export const TICK_SHOT: ManualShot = { width: WIDTH, Shot: Ticked };

// ---------------------------------------------------------------------------
// The sellfile's answers
// ---------------------------------------------------------------------------

/** One piece of each answer: kept by a named rule, sold, saved by a
 *  safeguard, and one no rule fits. */
function useVerdicts(): SfcPieceVerdict[] {
  const t = useT();
  return [
    { id: 1, keep: true, matched: true, rule: t("manual.gear.ruleExample") },
    { id: 2, keep: false, matched: true },
    { id: 3, keep: true, matched: true, safeguarded: true },
    { id: 4, keep: true, matched: false },
  ];
}

function Verdicts() {
  return <Cards count={4} verdicts={useVerdicts()} />;
}

export const VERDICT_SHOT: ManualShot = { width: WIDTH, Shot: Verdicts };

/** The filter's Sellfile rows over the four pieces. */
function VerdictFilter() {
  const t = useT();
  const ctx: GearFilterCtx = {
    t,
    setsPresent: new Map(),
    sourceOf: () => "inventory",
    familyExclusive: true,
    hasInboxGear: false,
    tags: EMPTY_TAGS,
    usedTags: [],
    sfcVerdict: () => "keep",
    sfcHasSafeguards: true,
    improveChance: () => 60,
  };
  const row = (label: string, control: ReactNode) => (
    <Stack spacing={CONTROLS.gap.wrap}>
      <Typography variant="hint">{label}</Typography>
      {control}
    </Stack>
  );
  const Answer = gearSfcVerdict.Control!;
  const Compare = gearSfcScope.Control!;
  const Chance = gearImproveChance.Control!;
  const View = gearImproveView.Control!;
  const shared = { ctx, onChange: noop, counts: undefined };
  return (
    <Card title={t("filter.sellfile")}>
      <Stack spacing={CONTROLS.gap.section}>
        {row(t("filter.verdict"), <Answer {...shared} value={new Set()} />)}
        {row(t("filter.compare"), <Compare {...shared} value={new Set()} />)}
        {row(t("filter.gear.improve"), <Chance {...shared} value={new Set()} />)}
        {row(t("filter.gear.improveView"), <View {...shared} value={new Set(["show"])} />)}
      </Stack>
    </Card>
  );
}

/** The filter's Sellfile section, and a card with its keep chance written. */
export const VERDICT_FILTER_SHOT: ManualShot = { width: WIDTH, Shot: VerdictFilter };

// ---------------------------------------------------------------------------
// The upgrade plan
// ---------------------------------------------------------------------------

const IDLE_RUN: UpgradeRunState = {
  busy: false,
  spent: 0,
  levels: 0,
  current: null,
  error: null,
  reached: null,
  report: null,
  done: 0,
  total: 0,
  to: null,
  sold: null,
};

/** The plan over the example pieces, beside an event that pays for upgrades. */
function Plan({ run }: { run: UpgradeRunState }) {
  const t = useT();
  const data = useExampleData();
  const entries = useMemo(
    () => planUpgrade(IDS.slice(0, 2), PIECE_BY_ID, data.tags, ASCEND_MIN_LEVEL),
    [data.tags],
  );
  const stops: EventStop[] = [
    {
      event: {
        id: 1,
        title: t("manual.gear.eventExample"),
        state: gameSurface.leveling.events.runningState,
        startsAt: null,
        endsAt: null,
        points: 600,
        milestones: [],
        rules: [],
        farmable: true,
      },
      at: 1500,
      choices: [1500, 3000],
    },
  ];
  return (
    <Paper
      variant="outlined"
      sx={{ display: "flex", flexDirection: "column", height: PLAN_H, minHeight: 0 }}
    >
      <UpgradeRunBody
        entries={entries}
        target={ASCEND_MIN_LEVEL}
        onTarget={noop}
        stops={stops}
        onStopAt={noop}
        run={run}
        data={data}
        heroOf={noHero}
        onSaveTags={noop}
        onClose={noop}
        onStart={noop}
        mode="keep"
        onMode={noop}
        hasSellfile
        onStop={noop}
      />
    </Paper>
  );
}
/** The dialog's height for one row of cards. */
const PLAN_H = 2.4 * I.rowH;
const PLAN_W = WIDTH + 5 * I.gapPx;

/** The Upgrade button, and the plan it opens. */
export const UPGRADE_SHOT: ManualShot = {
  width: PLAN_W,
  Shot: () => (
    <Stack spacing={CONTROLS.gap.section}>
      <Header on={false} selected={IDS.slice(0, 2)} />
      <Plan run={IDLE_RUN} />
    </Stack>
  ),
};

/** The same plan, being worked through. */
export const UPGRADING_SHOT: ManualShot = {
  width: PLAN_W,
  Shot: () => (
    <Plan run={{ ...IDLE_RUN, busy: true, spent: 84_000, levels: 6, current: IDS[0]!, total: 2 }} />
  ),
};

// ---------------------------------------------------------------------------
// What the Sellfile Creator's manual borrows
// ---------------------------------------------------------------------------

/** The sidebar's Mirror, as it stands while the creator is open. */
export const NAV_MIRROR_SHOT: ManualShot = {
  width: CONTROLS.nav.width,
  Shot: () => (
    <NavMirrorView
      // Two of the selected pieces held back: the warning beside the switch.
      mirror={{
        on: true,
        selling: true,
        error: null,
        toggle: noop,
        held: 2,
        heldIds: [1, 2],
        askKept: noop,
        letKeptGo: noop,
        counts: { artifacts: 3, accessories: 0 },
      }}
    />
  ),
};

/** The top bar's creator button, feeding. */
function Feed() {
  const t = useT();
  return (
    <Box sx={{ display: "flex" }}>
      <StatusSwitch name={t("status.creator")} color="success" paused={false} onToggle={noop} />
    </Box>
  );
}

export const FEED_SHOT: ManualShot = { width: CONTROLS.nav.width, Shot: Feed };

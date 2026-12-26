/**
 * The Relics page's cards as its manual shows them (`pageManual.tsx`): the
 * real components around one made-up account, with nothing wired. The relic
 * and gemstone kinds are the game's; what is held of them is invented. The
 * verdicts and runs are worked out by the page's own code, so a picture
 * always agrees with the rules it shows.
 */
import { useMemo, type ReactNode } from "react";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import type { OwnedRelic, OwnedStone, RelicInventory, RosterChamp } from "../api";
import { encodeValue } from "../filters/core";
import { useT } from "../i18n";
import type { ManualShot } from "../pageManual";
import { DEFAULT_USE, EMPTY_PLAN, ledger, type RelicPlan } from "../relicPlan";
import { RARITY_ORDER } from "../heroKind";
import { STONE_BY_ID } from "../relics";
import { verdictsOf } from "../relicWorld";
import { GemList, TickedCard } from "../relicsPage/GemsTab";
import { GrowEveryCard, ledgerPlans, PerRankCard, PlansCard } from "../relicsPage/LedgerTab";
import { RelicCard, RelicList, RelicRail, type GrowPart } from "../relicsPage/RelicsTab";
import { GemRules, RelicRules } from "../relicsPage/RulesTab";
import { FollowCard, RelicsContext, useRelics, type RelicsState } from "../relicsPage/shared";
import { relicInfo } from "../optimizer/model";
import { CONTROLS } from "../theme";
import { noop } from "./example";

/** Kinds of the relic corpus: two Rare ones, an Epic and a Mythical one. */
const MASK = 2;
const JOURNAL = 3;
const ELIXIR = 12;
const HEART = 20;
/** Food of three more rarities for the rank 6 pictures: two Epic kinds and
 *  a Legendary one. */
const EFFIGY = 11;
const DRAGONSTONE = 10;
const SIROTH = 16;
/** Two gemstone kinds of one shape: a Legendary and a Rare one. */
const GEM_KEPT = 41;
const GEM_SOLD = 1;

/** The relic the Grow pictures act on, the one a champion wears, and the one
 *  ticked for sale. */
const GROWN = 1;
const WORN = 2;
const TICKED = 5;
/** The relic the two rank 6 pictures aim at rank 6, level 18, and the food
 *  marked for it: a Rare at the top of rank 2 the run ranks up to 3 first,
 *  an Epic at rank 3, an Epic at rank 4 and a Legendary at rank 5. */
const TOWARD_SIX = 10;
const SIX_FOOD = [11, 12, 13, 14];

const relic = (
  id: number,
  typeId: number,
  rank: number,
  level: number,
  stoneId: number | null = null,
): OwnedRelic => ({
  id,
  typeId,
  rank,
  level,
  equipped: id === WORN,
  sockets: [{ shape: STONE_BY_ID.get(GEM_KEPT)?.shape ?? "", stoneId }],
});

const gem = (id: number, typeId: number, equipped = false): OwnedStone => ({
  id,
  typeId,
  equipped,
});

const INV: RelicInventory = {
  relics: [
    relic(GROWN, ELIXIR, 2, 6),
    relic(WORN, HEART, 4, 9, 900),
    relic(3, MASK, 3, 6),
    relic(4, MASK, 2, 3),
    relic(TICKED, MASK, 2, 0),
    relic(6, MASK, 2, 0),
    relic(7, JOURNAL, 2, 0),
    relic(8, JOURNAL, 3, 0),
    relic(9, JOURNAL, 1, 0),
    relic(TOWARD_SIX, ELIXIR, 3, 9),
    relic(11, JOURNAL, 2, 6),
    relic(12, EFFIGY, 3, 0),
    relic(13, DRAGONSTONE, 4, 0),
    relic(14, SIROTH, 5, 0),
  ],
  stones: [
    gem(900, GEM_KEPT, true),
    gem(901, GEM_KEPT),
    gem(902, GEM_SOLD),
    gem(903, GEM_SOLD),
    gem(904, GEM_SOLD),
  ],
  basalt: [4, 2, 0, 3, 4],
  starstones: 2600,
};

/** A rule's filter on one rarity, as the Filter stores it. */
const ofRarity = (rarity: string | null | undefined) => ({
  rarity: encodeValue(new Set([rarity ?? ""])),
});
const likeRelic = (typeId: number) => ofRarity(relicInfo(typeId)?.rarity);
const likeGem = (typeId: number) => ofRarity(STONE_BY_ID.get(typeId)?.rarity);

/** Keep the rarest, keep the best two of each Rare relic, the rest is food:
 *  the example the Rules tab spells out. One relic is marked by hand. */
const PLAN: RelicPlan = {
  ...EMPTY_PLAN,
  rules: [
    { id: 1, hand: true },
    { id: 2, verdict: "keep", count: { kind: "all" }, where: likeRelic(HEART) },
    { id: 3, verdict: "keep", count: { kind: "bestEach", n: 2 }, where: likeRelic(MASK) },
    { id: 4, verdict: "food", count: { kind: "all" }, where: likeRelic(MASK) },
  ],
  marks: { 8: "food", ...Object.fromEntries(SIX_FOOD.map((id) => [id, "food" as const])) },
  gemRules: [
    { id: 1, verdict: "keep", count: { kind: "all" }, where: likeGem(GEM_KEPT) },
    { id: 2, verdict: "sell", count: { kind: "all" }, where: likeGem(GEM_SOLD) },
  ],
  plans: [
    { relicId: GROWN, rank: 3 },
    { relicId: WORN, rank: 5 },
  ],
  use: DEFAULT_USE,
};

/** The champion wearing a relic: a kind the game ships a portrait for, on no
 *  account. */
const WEARER: RosterChamp = {
  id: 100,
  typeId: 3560,
  baseId: 3560,
  name: null,
  shortName: null,
  affinity: null,
  faction: null,
  rarity: RARITY_ORDER[RARITY_ORDER.length - 2] ?? null,
  role: null,
  ascension: 0,
  grade: 6,
  level: 60,
  empower: 0,
  blessingGrade: 0,
  blessingId: 0,
  marker: 0,
  inStorage: false,
  inReserve: false,
  locked: false,
  xp: 0,
  masteries: false,
  bookedSkills: false,
};

const done = () => Promise.resolve();
const WORN_IN = new Map([[WORN, "collection" as const]]);
const WEARERS = new Map([[WORN, { champ: WEARER, place: "collection" as const }]]);

/** THE made-up Relics page every picture here stands in. */
function Example(props: {
  children: ReactNode;
  plans?: RelicPlan["plans"];
  use?: RelicPlan["use"];
  state?: Partial<RelicsState>;
}) {
  const t = useT();
  const { plans = PLAN.plans, use = PLAN.use, state } = props;
  const value = useMemo((): RelicsState => {
    const plan = { ...PLAN, plans, use };
    const world = verdictsOf(INV, plan, WORN_IN, t);
    return {
      inv: INV,
      plan,
      savePlan: noop,
      verdicts: world.verdicts,
      ruleVerdicts: world.ruleVerdicts,
      gemVerdicts: world.gemVerdicts,
      wearers: WEARERS,
      relicCtx: { ...world.ruleCtx, verdicts: world.verdicts, forRule: false },
      gemCtx: { ...world.gemRuleCtx, verdicts: world.gemVerdicts, forRule: false },
      run: done,
      busy: false,
      refresh: noop,
      selectedId: GROWN,
      select: noop,
      follow: "off",
      setFollow: noop,
      ticked: null,
      tick: done,
      followPick: noop,
      ...state,
    };
  }, [t, plans, use, state]);
  return <RelicsContext value={value}>{props.children}</RelicsContext>;
}

const NONE_FOLDED: ReadonlySet<string> = new Set();

// ---------------------------------------------------------------------------
// Relics
// ---------------------------------------------------------------------------

/** Two relic kinds of one group: a worn relic, and a kind with several. */
const LISTED = INV.relics.filter((r) => r.typeId === HEART || r.typeId === JOURNAL);
export const LIST_SHOT: ManualShot = {
  width: CONTROLS.shardTracker.cardMinW,
  Shot: () => (
    <Example>
      <Stack spacing={CONTROLS.gap.section}>
        <RelicList relics={LISTED} folded={NONE_FOLDED} setFolded={noop} onMenu={noop} />
      </Stack>
    </Example>
  ),
};

const TICKING: Partial<RelicsState> = {
  follow: "tick",
  ticked: { kind: "relics", ids: [TICKED] },
};
/** The setting on Tick, over the relic it ticked. */
export const FOLLOW_SHOT: ManualShot = {
  width: CONTROLS.runRail,
  Shot: () => (
    <Example state={TICKING}>
      <Stack spacing={CONTROLS.gap.section}>
        <FollowCard />
        <Box sx={{ display: "grid" }}>
          {INV.relics
            .filter((r) => r.id === TICKED)
            .map((r) => (
              <RelicCard key={r.id} relic={r} selected ticked onPick={noop} onMenu={noop} />
            ))}
        </Box>
      </Stack>
    </Example>
  ),
};

// ---------------------------------------------------------------------------
// Growing one relic: its panel, a stretch at a time
// ---------------------------------------------------------------------------

/** No plan yet, so the panel offers to keep one. */
const NO_PLANS: RelicPlan["plans"] = [];
const growShot = (part: GrowPart): ManualShot => ({
  width: CONTROLS.runRail,
  Shot: () => (
    <Example plans={NO_PLANS}>
      <RelicRail part={part} />
    </Example>
  ),
});
export const GOAL_SHOT = growShot("goal");
export const PAY_SHOT = growShot("pay");

/** A rank 3 relic aimed at rank 6, level 18: three rank ups, each paid with
 *  food relics and Basalt, one food relic made on the way. Basalt of rank 4
 *  and 5 held back, as the run starts, leaves it short; allowed, it is
 *  enough. */
const towardSix = (basaltHigh: boolean): ManualShot => ({
  width: CONTROLS.runRail,
  Shot: () => (
    <Example
      plans={NO_PLANS}
      use={{
        ...DEFAULT_USE,
        basalt: DEFAULT_USE.basalt.map((on) => on || basaltHigh),
      }}
      state={{ selectedId: TOWARD_SIX }}
    >
      <RelicRail part="run" goal={6} />
    </Example>
  ),
});
export const RUN_SHOT = towardSix(true);
export const LACK_SHOT = towardSix(false);

// ---------------------------------------------------------------------------
// Gemstones
// ---------------------------------------------------------------------------

const GEMS_TICKED: Partial<RelicsState> = {
  follow: "tick",
  ticked: { kind: "stones", ids: [902] },
};
export const GEMS_SHOT: ManualShot = {
  width: CONTROLS.runRail,
  Shot: () => (
    <Example state={GEMS_TICKED}>
      <Stack spacing={CONTROLS.gap.section}>
        <GemList stones={INV.stones} folded={NONE_FOLDED} setFolded={noop} />
      </Stack>
    </Example>
  ),
};
export const TICKED_SHOT: ManualShot = {
  width: CONTROLS.runRail,
  Shot: () => (
    <Example state={GEMS_TICKED}>
      <Stack spacing={CONTROLS.gap.section}>
        <FollowCard />
        <TickedCard />
      </Stack>
    </Example>
  ),
};

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

/** Wide enough that a rule and a plan each stand on one line, as on the
 *  page. */
const WIDE = 2.8 * CONTROLS.runRail;
export const RULES_SHOT: ManualShot = {
  width: WIDE,
  Shot: () => (
    <Example>
      <RelicRules />
    </Example>
  ),
};
export const GEM_RULES_SHOT: ManualShot = {
  width: WIDE,
  Shot: () => (
    <Example>
      <GemRules />
    </Example>
  ),
};

// ---------------------------------------------------------------------------
// Ledger
// ---------------------------------------------------------------------------

const IDLE = {
  running: false,
  at: null,
  start: () => Promise.resolve({ done: 0, error: null }),
  stop: noop,
};

type LedgerPart = "plans" | "ranks" | "every";
function Ledger({ part }: { part: LedgerPart }) {
  const { inv, plan, verdicts } = useRelics();
  const all = ledgerPlans(inv, plan, verdicts);
  if (part === "ranks") return <PerRankCard rows={ledger(inv, verdicts, plan.plans)} />;
  if (part === "every") return <GrowEveryCard all={all} runner={IDLE} />;
  return <PlansCard all={all} running={false} />;
}
const ledgerShot = (part: LedgerPart, width: number): ManualShot => ({
  width,
  Shot: () => (
    <Example>
      <Ledger part={part} />
    </Example>
  ),
});
export const PLANS_SHOT = ledgerShot("plans", WIDE);
export const PER_RANK_SHOT = ledgerShot("ranks", CONTROLS.shardTracker.cardMinW);
export const EVERY_SHOT = ledgerShot("every", CONTROLS.runRail);

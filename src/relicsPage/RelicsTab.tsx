// The Relics tab: the relics as cards in an accordion — the game's groups in
// the game's order, each relic kind folded inside its group — narrowed by
// the relic filter; the rail grows the one picked: a goal rank and level,
// how a rank up is paid, and the steps that get there as one run (one panel, where Level, Rank and Grow were three tabs).
import { RARITY_ORDER } from "../heroKind";
import { useMemo, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import Checkbox from "@mui/material/Checkbox";
import LinearProgress from "@mui/material/LinearProgress";
import FormControlLabel from "@mui/material/FormControlLabel";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { OwnedRelic } from "../api";
import { gameRichText, RelicIcon, RelicLabel, RelicStatRows } from "../champIdentity";
import {
  FLEX_FILL,
  Card,
  collectionSummary,
  Explainer,
  FilterBar,
  SearchField,
  foldEvery,
  FoldAllButton,
  FoldBar,
  MenuRow,
  RowMenu,
  rowMenuProps,
  type MenuAt,
  IconLabel,
  InfoTip,
  NumberField,
  SectionTitle,
  TipContent,
  toggleFold,
  TruncatedText,
  useConfirm,
  ValueRow,
  hoverMarks,
  PANE_SX_CURSOR,
  useListKeys,
  markName,
  SCROLL_END,
} from "../components";
import { useFilterSet } from "../filters/core";
import { useSavedFilters } from "../filters/presets";
import { RELIC_CATALOG, RELIC_DIMS, RELIC_SECTIONS, relicQuery } from "../filters/relicDims";
import { useT } from "../i18n";
import { relicInfo, relicSkillLevel, type RelicInfo } from "../optimizer/model";
import {
  compareStrategies,
  foodOrder,
  foodPicks,
  growPool,
  holdsGemstones,
  isHandRule,
  markRelic,
  type Mark,
  shortfall,
  suggestStrategy,
  type FoodChoice,
  type GrowStep,
  type Strategy,
} from "../relicPlan";
import {
  byRelicGroup,
  listName,
  gameOrder,
  RELIC_GROUPS,
  relicGroupOf,
  RELIC_SUBGROUPS,
  topLevel,
  RELIC_TOP_RANK,
} from "../relics";
import { StarRow } from "../rosterPicker";
import { CONTROLS, TABULAR } from "../theme";
import { useRetainedState } from "../uiSession";
import { stonesIn } from "../wornStones";
import {
  GrowSteps,
  GrowTotals,
  LackList,
  UsedUpList,
  WAY_KEYS,
  growNote,
  useGrowRunner,
} from "./grow";
import { itemText, itemWords } from "./itemWords";
import {
  BasaltIcon,
  FollowCard,
  GemSlots,
  isTicked,
  nameOf,
  NoteLine,
  RailGrid,
  rarityColor,
  TickedMark,
  useRelics,
  VerdictMark,
  WearerFace,
  type Note,
} from "./shared";
import { MenuIcon } from "../menuIcons";
import { manualMark } from "../pageManual";

const G = CONTROLS.gearCard;

type KindFold = {
  typeId: number;
  name: string;
  info: RelicInfo | undefined;
  relics: OwnedRelic[];
};
type GroupFold = { key: string; name: string; count: number; kinds: KindFold[] };

/** The relics as the accordion holds them: the game's groups in the game's
 *  order; inside one, each relic kind — by the game's event group, then
 *  rarest first, then name — its best relic first. */
function groupsOf(relics: OwnedRelic[], unnamed: string): GroupFold[] {
  const byGroup = new Map<string, Map<number, OwnedRelic[]>>();
  for (const r of relics) {
    const key = relicGroupOf(r.typeId);
    const kinds = byGroup.get(key) ?? new Map<number, OwnedRelic[]>();
    kinds.set(r.typeId, [...(kinds.get(r.typeId) ?? []), r]);
    byGroup.set(key, kinds);
  }
  return [...byGroup.entries()]
    .map(([key, kinds]) => ({
      key,
      name: key ? listName(RELIC_GROUPS, key) : unnamed,
      count: [...kinds.values()].reduce((n, list) => n + list.length, 0),
      kinds: [...kinds.entries()]
        .map(([typeId, list]) => {
          const info = relicInfo(typeId);
          return {
            typeId,
            info,
            name: info?.name ?? unnamed,
            relics: list.sort((a, b) => b.rank - a.rank || b.level - a.level || a.id - b.id),
          };
        })
        .sort(
          (a, b) =>
            gameOrder(RELIC_SUBGROUPS, a.info?.group ?? "") -
              gameOrder(RELIC_SUBGROUPS, b.info?.group ?? "") ||
            RARITY_ORDER.indexOf(b.info?.rarity ?? "") -
              RARITY_ORDER.indexOf(a.info?.rarity ?? "") ||
            a.name.localeCompare(b.name),
        ),
    }))
    .sort((a, b) => byRelicGroup(a.key, b.key));
}

/** A relic kind's art at row size; nothing for a kind this app does not know. */
function SmallRelicIcon({ typeId }: { typeId: number }) {
  const info = relicInfo(typeId);
  return info ? <RelicIcon relic={info} size={CONTROLS.avatar.default} /> : null;
}

/** The relic's art in its rarity frame, rank stars on top, level in the
 *  corner; the whole relic on hover, as the Optimizer shows it. */
function RelicArt({ relic }: { relic: OwnedRelic }) {
  const { inv } = useRelics();
  const info = relicInfo(relic.typeId);
  const art = (
    <Box
      sx={{
        position: "relative",
        width: G.iconBox,
        height: G.iconBox,
        borderRadius: G.radius,
        border: G.iconBorder,
        borderStyle: "solid",
        borderColor: rarityColor(relic.typeId) ?? "divider",
        display: "grid",
        placeItems: "center",
      }}
    >
      <StarRow count={relic.rank} ascended={0} />
      {info && <RelicIcon relic={info} size={G.iconArt} />}
      <Typography
        component="span"
        sx={{
          position: "absolute",
          right: -G.badgeOut,
          bottom: -G.badgeOut,
          fontSize: CONTROLS.microFont,
          ...TABULAR,
          bgcolor: "background.paper",
          border: CONTROLS.hairline,
          borderColor: "divider",
          borderRadius: CONTROLS.microRadius,
          px: G.levelPadX,
        }}
      >
        +{relic.level}
      </Typography>
    </Box>
  );
  return info ? (
    <RelicLabel relic={info} level={relic.level} stones={stonesIn(inv, relic.id)}>
      {art}
    </RelicLabel>
  ) : (
    art
  );
}

/** The marks a click on a relic card's verdict steps through; null is none. */
const MARK_CYCLE: readonly (Mark | null)[] = ["keep", "food", null];

/** What a click on a relic card's verdict does next, as its hover says it. */
const NEXT_MARK_HINT = {
  keep: "relics.clickKeep",
  food: "relics.clickFood",
  clear: "relics.clickClear",
} as const;

/** One owned relic as a card: art, wearer, rank and level, stats at its
 *  level, gemstone slots, the verdict the rules give it. A real button. */
export function RelicCard(props: {
  relic: OwnedRelic;
  selected: boolean;
  /** The game holds it ticked for sale. */
  ticked: boolean;
  onPick: () => void;
  onMenu: (at: MenuAt) => void;
}) {
  const t = useT();
  const { verdicts, ruleVerdicts, wearers, plan, savePlan } = useRelics();
  const { relic } = props;
  const info = relicInfo(relic.typeId);
  const verdict = verdicts.get(relic.id);
  const hand = plan.rules.find(isHandRule);
  // A click on the verdict steps the mark: Keep, Food, then no mark, so the
  // rules decide again. A mark that says what the rules say anyway is
  // skipped (a rule's Keep goes on to Food), and so is Food on a worn relic.
  const mark = plan.marks[String(relic.id)] ?? null;
  const byRules = ruleVerdicts.get(relic.id)?.verdict;
  const at = MARK_CYCLE.indexOf(mark);
  const next =
    [1, 2]
      .map((i) => MARK_CYCLE[(at + i) % MARK_CYCLE.length])
      .find((m) => m == null || (m !== byRules && !(m === "food" && relic.equipped))) ?? null;
  // Unmarked with nowhere to go (a worn relic the rules keep): no button.
  const cycles = mark != null || next != null;
  return (
    <ButtonBase
      onClick={props.onPick}
      {...rowMenuProps(nameOf(relic, t), props.onMenu)}
      aria-pressed={props.selected}
      data-cursor={props.selected ? "true" : undefined}
      sx={{
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "flex-start",
        textAlign: "left",
        gap: G.colGap,
        border: CONTROLS.hairline,
        borderColor: props.selected ? "primary.main" : "divider",
        bgcolor: props.selected ? "action.selected" : undefined,
        borderRadius: G.radius,
        p: G.pad,
      }}
    >
      <Box
        {...(props.ticked ? manualMark("relics.tickedMark") : {})}
        sx={{ position: "absolute", right: 0, top: 0, display: "inline-flex" }}
      >
        <TickedMark on={props.ticked} />
      </Box>
      <Stack spacing={CONTROLS.gap.toolbar} sx={{ alignItems: "center", width: G.iconBox }}>
        <RelicArt relic={relic} />
        <WearerFace wearer={wearers.get(relic.id)} />
      </Stack>
      <Stack spacing={CONTROLS.gap.wrap} sx={{ overflow: "hidden", flex: 1 }}>
        <LevelMeter
          level={relic.level}
          top={topLevel(relic.rank)}
          words={t("relics.rankLevel", {
            rank: relic.rank,
            level: relic.level,
            top: topLevel(relic.rank),
          })}
        />
        {info && <RelicStatRows relic={info} level={relic.level} />}
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <GemSlots relic={relic} size={CONTROLS.statusMark} />
          <Box component="span" {...manualMark("relics.verdict")} sx={{ display: "inline-flex" }}>
            <VerdictMark
              verdict={verdict?.verdict}
              byHand={hand != null && verdict?.rule === hand.id}
              onClick={cycles ? () => savePlan(markRelic(plan, relic.id, next)) : undefined}
              clickHint={
                cycles
                  ? t(NEXT_MARK_HINT[next ?? "clear"], {
                      keep: t("relics.verdictKeep"),
                      food: t("relics.verdictFood"),
                    })
                  : undefined
              }
            />
          </Box>
        </Box>
      </Stack>
    </ButtonBase>
  );
}

/** A relic's menu: mark it Keep or Food by hand, or clear its mark. A mark
 *  decides where the hand rule stands among the relic rules. */
function RelicMenu(props: { relic: OwnedRelic; at: MenuAt; onClose: () => void }) {
  const t = useT();
  const { plan, savePlan } = useRelics();
  const { relic } = props;
  const mark = plan.marks[String(relic.id)];
  const set = (m: Mark | null) => {
    savePlan(markRelic(plan, relic.id, m));
    props.onClose();
  };
  return (
    <RowMenu
      at={props.at}
      onClose={props.onClose}
      heading={t("relics.panel")}
      name={nameOf(relic, t)}
      change={[
        <MenuRow
          key="keep"
          icon={<MenuIcon of="markKeep" />}
          label={t("relics.markKeep")}
          selected={mark === "keep"}
          onClick={() => set("keep")}
        />,
        <MenuRow
          key="food"
          icon={<MenuIcon of="markFood" />}
          label={t("relics.markFood")}
          selected={mark === "food"}
          disabled={relic.equipped}
          detail={relic.equipped ? t("relics.markFoodWorn") : undefined}
          onClick={() => set("food")}
        />,
        <MenuRow
          key="clear"
          icon={<MenuIcon of="clearMark" />}
          label={t("relics.markClear")}
          disabled={mark == null}
          detail={mark == null ? t("relics.markNone") : undefined}
          onClick={() => set(null)}
        />,
      ]}
    />
  );
}

/** The ways to pay, in the order the row shows them: relics first, a mix,
 *  Basalt first. Each is an order the planner falls back through. */
const WAYS: readonly Strategy[] = ["saveBasalt", "balanced", "saveRelics"];
const TIP_KEYS = {
  saveBasalt: "relics.planSaveBasaltTip",
  balanced: "relics.planBalancedTip",
  saveRelics: "relics.planSaveRelicsTip",
} as const;
const WHY_KEYS = {
  saveBasalt: "relics.whyFood",
  balanced: "relics.whyMix",
  saveRelics: "relics.whyBasalt",
} as const;

/** Food picked by hand for one rank up, as it is being picked. */
type Pick = FoodChoice;

/** The hand pick for the relic's rank up from `rank`: any unequipped relic
 *  of that rank (a hand pick overrides the rules) and Basalt the account
 *  holds. Applies once it adds up to the rank's count. */
function FoodPicker(props: {
  relic: OwnedRelic;
  rank: number;
  pick: Pick;
  onPick: (pick: Pick) => void;
  onReset: () => void;
}) {
  const t = useT();
  const { inv } = useRelics();
  const { rank, pick } = props;
  const held = inv.basalt[rank - 1] ?? 0;
  const candidates = inv.relics
    .filter((r) => r.id !== props.relic.id && !r.equipped && r.rank === rank)
    // The plan's own food order, relics holding gemstones last.
    .sort((a, b) => Number(holdsGemstones(a)) - Number(holdsGemstones(b)) || foodOrder(a, b));
  const got = pick.ids.size + pick.basalt;
  const toggle = (id: number) => {
    const ids = new Set(pick.ids);
    if (ids.has(id)) ids.delete(id);
    else ids.add(id);
    props.onPick({ ...pick, ids });
  };
  return (
    <Stack spacing={CONTROLS.gap.wrap} sx={{ pl: CONTROLS.gap.section }}>
      {got === rank ? (
        <Typography variant="label" sx={TABULAR}>
          {t("relics.picked", { got, need: rank })}
        </Typography>
      ) : (
        <Typography variant="warn" sx={TABULAR}>
          {t("relics.picked", { got, need: rank })}
        </Typography>
      )}
      <Stack direction="row" spacing={CONTROLS.gap.toolbar} sx={{ alignItems: "center" }}>
        <BasaltIcon rank={rank} size={CONTROLS.avatar.default} />
        <Typography variant="label">{t("relics.basaltToUse")}</Typography>
        <NumberField
          value={pick.basalt}
          min={0}
          onChange={(raw) => {
            const n = Math.floor(Number(raw));
            props.onPick({
              ...pick,
              basalt: Number.isFinite(n) ? Math.max(0, Math.min(held, rank, n)) : 0,
            });
          }}
        />
      </Stack>
      {candidates.length === 0 ? (
        <Typography variant="hint">{t("relics.noFood")}</Typography>
      ) : (
        candidates.map((c) => (
          <Stack
            key={c.id}
            direction="row"
            spacing={CONTROLS.gap.toolbar}
            sx={{ alignItems: "center" }}
          >
            <Checkbox
              checked={pick.ids.has(c.id)}
              onChange={() => toggle(c.id)}
              slotProps={{ input: { "aria-label": nameOf(c, t) } }}
            />
            <SmallRelicIcon typeId={c.typeId} />
            <Stack sx={{ overflow: "hidden" }}>
              <TruncatedText
                variant="label"
                text={nameOf(c, t)}
                sx={{ color: rarityColor(c.typeId) }}
              />
              <TruncatedText
                variant={holdsGemstones(c) ? "warn" : "hint"}
                text={
                  holdsGemstones(c)
                    ? t("relics.holdsGemstones")
                    : t("relics.foodLevel", { level: c.level })
                }
              />
            </Stack>
          </Stack>
        ))
      )}
      <Box>
        <Button onClick={props.onReset}>{t("relics.planPick")}</Button>
      </Box>
    </Stack>
  );
}

/** The panel's three stretches. Its manual draws them one at a time
 *  (`manualShots/relics.tsx`); the page draws all three. */
export type GrowPart = "goal" | "pay" | "run";

/** The picked relic's one panel: a goal (a rank and a level — its own rank
 *  only levels it), how a rank up is paid, what the run may use, the steps
 *  and their cost, and one button that runs them. Levelling, one rank up and
 *  a whole chain are the same run of different length. */
function GrowPanel({
  relic,
  part,
  goal: goalAt,
}: {
  relic: OwnedRelic;
  part?: GrowPart;
  goal?: number;
}) {
  const t = useT();
  const confirm = useConfirm();
  const { inv, plan, savePlan, verdicts, refresh, busy } = useRelics();
  const planned = plan.plans.find((p) => p.relicId === relic.id);
  const levelable = relic.level < topLevel(relic.rank);
  const ranks = [
    ...(levelable ? [relic.rank] : []),
    ...Array.from({ length: RELIC_TOP_RANK - relic.rank }, (_, i) => relic.rank + i + 1),
  ];
  const [goalPick, setGoalPick] = useState<number>(
    planned?.rank ?? goalAt ?? (relic.rank < RELIC_TOP_RANK ? relic.rank + 1 : relic.rank),
  );
  const goal = ranks.includes(goalPick) ? goalPick : (ranks[0] ?? relic.rank);
  const ranksUp = goal > relic.rank;
  // On its own rank the relic levels from where it is; above it, from the
  // level its last rank up leaves (the top of the rank below), which is
  // the "no levelling after" choice.
  const lowest = ranksUp ? topLevel(goal - 1) : relic.level + 1;
  const levels = Array.from(
    { length: Math.max(0, topLevel(goal) - lowest + 1) },
    (_, i) => lowest + i,
  );
  const [levelPick, setLevelPick] = useState<number | null>(null);
  const level = levelPick != null && levels.includes(levelPick) ? levelPick : topLevel(goal);
  const [picking, setPicking] = useState<ReadonlyMap<number, Pick>>(() => new Map());
  const [editing, setEditing] = useState<number | null>(null);
  const [wayPick, setWayPick] = useState<Strategy | null>(null);
  const [note, setNote] = useState<Note>(null);
  const reserved = useMemo(
    () => new Set(plan.plans.map((p) => p.relicId).filter((id) => id !== relic.id)),
    [plan.plans, relic.id],
  );
  // A hand pick plans once it adds up, and only for a rank up this goal makes.
  const picks = foodPicks(relic, goal, inv, picking);
  const growGoal = { rank: goal, level: ranksUp && level === lowest ? null : level, picks };
  const pool = growPool(inv, verdicts, plan.use, reserved);
  const three = compareStrategies(relic, growGoal, pool);
  const suggested = ranksUp ? suggestStrategy(three) : null;
  const way = wayPick ?? suggested ?? "balanced";
  const growth = three[way];
  const lack = growth.short ? shortfall(relic, growGoal, pool, way) : null;
  const runner = useGrowRunner(refresh);
  // A Food relic that grows outranks the rest and loses the mark with its
  // standing, so the run marks it again by hand, unless the user unticks it.
  const isFood = verdicts.get(relic.id)?.verdict === "food";
  const [keepPick, setKeepPick] = useState<boolean | null>(null);
  const keepAsFood = keepPick ?? isFood;
  const setUse = (patch: Partial<typeof plan.use>) =>
    savePlan({ ...plan, use: { ...plan.use, ...patch } });
  const info = relicInfo(relic.typeId);
  if (ranks.length === 0) return <Typography variant="hint">{t("relics.atTopRank")}</Typography>;
  const w = itemWords(t);
  const levelOnly = !ranksUp;
  const stuck = growth.steps.length === 0;
  // The button names where the run ends; one that cannot start names the goal.
  const go = levelOnly
    ? t("relics.levelUpTo", { level })
    : t("relics.growToRank", {
        rank: stuck ? goal : growth.reached,
        level: stuck ? level : growth.level,
      });
  const grow = async () => {
    const losesGemstones = growth.steps.some((s) => s.kind === "rank" && s.loseGems);
    const yes = await confirm({
      title: levelOnly
        ? t("relics.confirmLevel", { name: markName(nameOf(relic, t)), level })
        : t("relics.confirmGrow", { name: markName(nameOf(relic, t)), rank: growth.reached }),
      detail: (
        <>
          <Box>
            {levelOnly
              ? itemText(
                  t,
                  "relics.confirmLevelDetail",
                  {},
                  { starstones: w.starstoneCount(growth.starstones) },
                )
              : itemText(
                  t,
                  "relics.confirmGrowSteps",
                  { steps: growth.steps.length },
                  { starstones: w.starstoneCount(growth.starstones) },
                )}
          </Box>
          {growth.usedUp.length > 0 && (
            <Box sx={{ mt: CONTROLS.gap.section }}>
              <Box>{itemText(t, "relics.confirmRankRelics", {}, { relics: w.relics })}</Box>
              <UsedUpList ids={growth.usedUp} relics={inv.relics} />
            </Box>
          )}
          {losesGemstones && <Box>{t("relics.confirmRankGemstones")}</Box>}
        </>
      ),
      action: go,
    });
    if (!yes) return;
    const out = await runner.start(growth.steps);
    if (isFood && keepAsFood && out.done > 0) savePlan(markRelic(plan, relic.id, "food"));
    setNote(growNote(t, out));
  };
  const togglePlan = () =>
    savePlan({
      ...plan,
      plans: planned
        ? plan.plans.filter((p) => p.relicId !== relic.id)
        : [...plan.plans, { relicId: relic.id, rank: goal }],
    });
  /** The relic's own rank ups can have their food picked by hand. */
  const changeFood = (s: GrowStep) =>
    s.kind === "rank" && s.relicId === relic.id && s.madeFor == null ? (
      <Stack spacing={CONTROLS.gap.wrap}>
        <Box>
          <Button
            aria-expanded={editing === s.from}
            disabled={runner.running}
            onClick={() => {
              if (editing === s.from) return setEditing(null);
              if (!picking.has(s.from))
                setPicking(
                  new Map(picking).set(s.from, { ids: new Set(s.materialIds), basalt: s.basalt }),
                );
              setEditing(s.from);
            }}
          >
            {s.picked ? t("relics.changeFoodPicked") : t("relics.changeFood")}
          </Button>
        </Box>
        {editing === s.from && (
          <FoodPicker
            relic={relic}
            rank={s.from}
            pick={picking.get(s.from) ?? { ids: new Set(), basalt: 0 }}
            onPick={(p) => setPicking(new Map(picking).set(s.from, p))}
            onReset={() => {
              const next = new Map(picking);
              next.delete(s.from);
              setPicking(next);
              setEditing(null);
            }}
          />
        )}
      </Stack>
    ) : null;
  const goalPart = (
    <>
      <ValueRow
        label={t("relics.growTo")}
        value={String(goal)}
        onChange={(v) => {
          setGoalPick(Number(v));
          if (planned && Number(v) > relic.rank)
            savePlan({
              ...plan,
              plans: plan.plans.map((p) =>
                p.relicId === relic.id ? { ...p, rank: Number(v) } : p,
              ),
            });
        }}
        // The caption names the rank: an option is its number alone, so
        // every rank fits one line.
        options={ranks.map((r) => ({ value: String(r), label: String(r) }))}
      />
      <ValueRow
        label={t("relics.goalLevel")}
        value={String(level)}
        onChange={(v) => setLevelPick(Number(v))}
        options={levels.map((l) => ({ value: String(l), label: String(l) }))}
      />
      {/* The stats at the goal's level, laid out the way a card lists them. */}
      {info && (
        <Stack spacing={CONTROLS.gap.wrap}>
          <Typography variant="caps">
            {/* name-mark-allow: a relic's skill level, not a name */}
            {t("relics.atLevel", { level, skill: relicSkillLevel(level) })}
          </Typography>
          <RelicStatRows relic={info} level={level} />
        </Stack>
      )}
    </>
  );
  const payPart = (
    <>
      <SectionTitle text={t("relics.payWith")}>
        {t("relics.payWith")}
        <InfoTip
          tip={
            <TipContent
              lead={t("relics.payWithLead")}
              points={WAYS.map((s) =>
                itemText(
                  t,
                  TIP_KEYS[s],
                  { way: t(WAY_KEYS[s]) },
                  { relic: w.relic, basalt: w.basalt },
                ),
              )}
              note={t("relics.payWithNote")}
            />
          }
        />
      </SectionTitle>
      <ValueRow
        label={t("relics.payWith")}
        bare
        value={way}
        onChange={(v) => setWayPick(v as Strategy)}
        options={WAYS.map((s) => ({
          value: s,
          label: t(WAY_KEYS[s]),
          // Levelling alone pays nothing but Starstones: the ways stand,
          // dimmed, so the panel keeps its shape.
          disabled: !ranksUp,
          hover: itemText(
            t,
            "relics.planFigures",
            { rank: three[s].reached },
            {
              starstones: w.starstoneCount(three[s].starstones),
              basalt: w.basaltCount(three[s].basaltUsed.reduce((a, b) => a + b, 0)),
              relics: w.relicCount(three[s].usedUp.length),
            },
          ),
        }))}
      />
      <Typography variant="hint" sx={{ visibility: ranksUp ? "visible" : "hidden" }}>
        {suggested
          ? itemText(
              t,
              WHY_KEYS[suggested],
              { way: t(WAY_KEYS[suggested]) },
              { relic: w.relic, relics: w.relics, basalt: w.basalt },
            )
          : t("relics.noWay")}
      </Typography>
      <SectionTitle>{t("relics.mayUse")}</SectionTitle>
      <Stack direction="row" sx={{ flexWrap: "wrap", columnGap: CONTROLS.gap.toolbar }}>
        <FormControlLabel
          control={<Checkbox checked={plan.use.food} onChange={(_, on) => setUse({ food: on })} />}
          label={t("relics.useFood")}
        />
        <FormControlLabel
          control={
            <Checkbox checked={plan.use.spare} onChange={(_, on) => setUse({ spare: on })} />
          }
          label={t("relics.useSpare")}
        />
        {plan.use.basalt.map((on, i) => (
          <FormControlLabel
            key={i}
            control={
              <Checkbox
                checked={on}
                onChange={(_, v) =>
                  setUse({ basalt: plan.use.basalt.map((b, j) => (j === i ? v : b)) })
                }
              />
            }
            label={
              <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
                <BasaltIcon rank={i + 1} size={CONTROLS.statusMark} />
                <span>{t("relics.useBasalt", { rank: i + 1 })}</span>
              </Stack>
            }
          />
        ))}
      </Stack>
      <Typography variant="hint">
        {hoverMarks(t("relics.mayUseNever", { keep: t("relics.verdictKeep") }))}
      </Typography>
    </>
  );
  const runPart = (
    <>
      <SectionTitle>{t("relics.runCosts")}</SectionTitle>
      <GrowTotals growth={growth} starstones={inv.starstones} relics={inv.relics} />
      {growth.short && lack ? (
        <Stack spacing={CONTROLS.gap.wrap}>
          <LackList growth={growth} lack={lack} rank={goal} level={level} />
          {/* Nothing the run may use pays the next rank up, so the plan has
              no step to change the food of: the pick is offered here. */}
          {growth.short.reason === "items" &&
            changeFood({
              kind: "rank",
              relicId: relic.id,
              from: growth.short.rank,
              materialIds: [],
              basalt: 0,
            })}
        </Stack>
      ) : (
        <Typography variant="good">{t("relics.reaches", { rank: growth.reached })}</Typography>
      )}
      {!stuck && (
        <GrowSteps steps={growth.steps} relics={inv.relics} at={runner.at} after={changeFood} />
      )}
      {isFood && (
        <Stack direction="row" sx={{ alignItems: "center" }}>
          <FormControlLabel
            control={
              <Checkbox
                checked={keepAsFood}
                disabled={runner.running}
                onChange={(_, on) => setKeepPick(on)}
              />
            }
            label={t("relics.keepAsFood")}
          />
          <InfoTip tip={t("relics.keepAsFoodTip", { food: t("relics.verdictFood") })} />
        </Stack>
      )}
      <Stack direction="row" spacing={CONTROLS.gap.toolbar} sx={{ alignItems: "center" }}>
        {runner.running ? (
          <Button variant="destructive" onClick={runner.stop}>
            {t("relics.stop")}
          </Button>
        ) : (
          <Explainer wrap tip={stuck ? t("relics.growStuckDetail") : t("relics.growDetail")}>
            <Button
              {...manualMark("relics.grow")}
              variant="primary"
              disabled={stuck || busy}
              onClick={() => void grow()}
            >
              {go}
            </Button>
          </Explainer>
        )}
        <Button onClick={togglePlan} disabled={runner.running || (!planned && !ranksUp)}>
          {planned ? t("relics.unplan") : t("relics.plan")}
        </Button>
      </Stack>
      <NoteLine note={note} idle={t("relics.growDetail")} />
    </>
  );
  return (
    <Stack spacing={CONTROLS.gap.toolbar}>
      {part == null || part === "goal" ? goalPart : null}
      {part == null || part === "pay" ? payPart : null}
      {part == null || part === "run" ? runPart : null}
    </Stack>
  );
}

/** The rail for the picked relic; `part` draws one stretch of it, and
 *  `goal` is the rank it opens aimed at (a manual's picture; the page opens
 *  on the relic's plan or the next rank). */
export function RelicRail({ part, goal }: { part?: GrowPart; goal?: number }) {
  const t = useT();
  const { inv, selectedId, wearers } = useRelics();
  const selected = inv.relics.find((r) => r.id === selectedId) ?? null;
  return (
    <Card title={selected ? nameOf(selected, t) : t("relics.panel")}>
      {!selected ? (
        <Typography variant="hint">{t("relics.pickOne")}</Typography>
      ) : (
        <Stack spacing={CONTROLS.gap.toolbar}>
          {(part == null || part === "goal") && (
            <Stack direction="row" spacing={CONTROLS.gap.toolbar} sx={{ alignItems: "center" }}>
              <RelicArt relic={selected} />
              <Stack spacing={CONTROLS.gap.wrap}>
                <Typography variant="hint">
                  {t("relics.rankLevel", {
                    rank: selected.rank,
                    level: selected.level,
                    top: topLevel(selected.rank),
                  })}
                </Typography>
                <WearerFace wearer={wearers.get(selected.id)} />
              </Stack>
            </Stack>
          )}
          <GrowPanel key={selected.id} relic={selected} part={part} goal={goal} />
        </Stack>
      )}
    </Card>
  );
}

/** A relic's level on its tile: a bar toward its rank's top level and the
 *  figures beside it. The stars on its art already say the rank; the words
 *  ("Rank 5 · level 9 of 15") are its hover and its spoken name. */
function LevelMeter(props: { level: number; top: number; words: string }) {
  const t = useT();
  return (
    <IconLabel label={props.words} fullWidth>
      <Stack
        direction="row"
        role="img"
        aria-label={props.words}
        sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar, width: "100%" }}
      >
        <LinearProgress
          variant="determinate"
          value={props.top ? Math.min(100, (100 * props.level) / props.top) : 0}
          sx={{ flex: 1 }}
        />
        <Typography variant="hint" sx={TABULAR}>
          {t("common.ofShort", { n: props.level, total: props.top })}
        </Typography>
      </Stack>
    </IconLabel>
  );
}

/** The relics as the accordion: the game's groups, each relic kind folded
 *  inside its group, a card per relic. */
export function RelicList(props: {
  relics: OwnedRelic[];
  folded: ReadonlySet<string>;
  setFolded: (next: (prev: Set<string>) => Set<string>) => void;
  onMenu: (relic: OwnedRelic, at: MenuAt) => void;
}) {
  const t = useT();
  const { selectedId, select, ticked, followPick } = useRelics();
  const { relics, folded, setFolded } = props;
  const unnamed = t("relics.unnamed");
  const groups = useMemo(() => groupsOf(relics, unnamed), [relics, unnamed]);
  /** Folds one group, or — the "all of them" gesture — it and its siblings. */
  const toggle = (key: string, siblings: string[], all: boolean) =>
    setFolded((prev) => toggleFold(prev, key, siblings, all));
  const everyKey = groups.flatMap((g) => [`g:${g.key}`, ...g.kinds.map((k) => `k:${k.typeId}`)]);
  const pick = (r: OwnedRelic) =>
    followPick("relics", r.id, r.equipped ? t("relics.equippedNoSale") : undefined);
  // The keys walk the cards in sight: folded kinds are skipped.
  const inSight = groups.flatMap((g) =>
    folded.has(`g:${g.key}`)
      ? []
      : g.kinds.flatMap((k) => (folded.has(`k:${k.typeId}`) ? [] : k.relics)),
  );
  const keys = useListKeys(
    inSight.map((r) => r.id),
    selectedId,
    (id) => {
      const r = inSight.find((x) => x.id === id)!;
      select(id);
      pick(r);
    },
  );
  return (
    <Stack {...keys} spacing={CONTROLS.gap.section} sx={PANE_SX_CURSOR}>
      {groups.length === 0 && <Typography variant="hint">{t("relics.empty")}</Typography>}
      {groups.map((g) => {
        const groupKey = `g:${g.key}`;
        const groupOpen = !folded.has(groupKey);
        const kindKeys = g.kinds.map((k) => `k:${k.typeId}`);
        return (
          <Stack key={g.key} spacing={CONTROLS.gap.wrap}>
            <FoldBar
              label={g.name}
              open={groupOpen}
              end={
                <FoldAllButton
                  allFolded={everyKey.every((k) => folded.has(k))}
                  onToggle={() => setFolded((prev) => foldEvery(prev, everyKey))}
                />
              }
              count={g.count}
              onToggle={(all) =>
                toggle(
                  groupKey,
                  groups.map((x) => `g:${x.key}`),
                  all,
                )
              }
            />
            {groupOpen &&
              g.kinds.map((k, i) => {
                const kindOpen = !folded.has(kindKeys[i]);
                return (
                  <Stack key={k.typeId} spacing={CONTROLS.gap.wrap}>
                    <FoldBar
                      depth={1}
                      label={k.name}
                      open={kindOpen}
                      icon={k.info && <RelicIcon relic={k.info} size={CONTROLS.gearIcon.set} />}
                      count={t("relics.groupCount", { count: k.relics.length })}
                      onToggle={(all) => toggle(kindKeys[i], kindKeys, all)}
                      end={
                        <FoldAllButton
                          allFolded={kindKeys.every((k) => folded.has(k))}
                          onToggle={() => setFolded((prev) => foldEvery(prev, kindKeys))}
                        />
                      }
                    />
                    {kindOpen && (
                      <Stack spacing={CONTROLS.gap.wrap} sx={{ pl: CONTROLS.inspector.nestIndent }}>
                        {k.info?.description && (
                          <Typography variant="hint">{gameRichText(k.info.description)}</Typography>
                        )}
                        <Box
                          role="list"
                          aria-label={k.name}
                          sx={{
                            display: "grid",
                            gridTemplateColumns: `repeat(auto-fill, minmax(${G.minW}px, 1fr))`,
                            gap: CONTROLS.gap.toolbar,
                          }}
                        >
                          {k.relics.map((r) => (
                            <Box role="listitem" key={r.id} sx={{ display: "grid" }}>
                              <RelicCard
                                relic={r}
                                selected={r.id === selectedId}
                                ticked={isTicked(ticked, "relics", r.id)}
                                onPick={() => {
                                  select(r.id === selectedId ? null : r.id);
                                  pick(r);
                                }}
                                onMenu={(at) => props.onMenu(r, at)}
                              />
                            </Box>
                          ))}
                        </Box>
                      </Stack>
                    )}
                  </Stack>
                );
              })}
          </Stack>
        );
      })}
    </Stack>
  );
}

export function RelicsTab() {
  const t = useT();
  const { inv, relicCtx, selectedId, select } = useRelics();
  const [menu, setMenu] = useState<{ relic: OwnedRelic; at: MenuAt } | null>(null);
  const filter = useFilterSet("relics", RELIC_DIMS, RELIC_SECTIONS, relicCtx, inv.relics);
  const saved = useSavedFilters(RELIC_CATALOG, filter);
  const shown = useMemo(() => inv.relics.filter(filter.predicate), [inv.relics, filter.predicate]);
  // What the user folded away, kept while the page is left and come back to.
  const [folded, setFolded] = useRetainedState<Set<string>>("relics:folded", () => new Set());
  return (
    <RailGrid
      narrow="detail"
      follow={selectedId}
      onClose={() => select(null)}
      heading={t("relics.panel")}
    >
      <Stack spacing={CONTROLS.gap.section} sx={{ minWidth: 0, minHeight: 0 }}>
        <FilterBar
          chips={filter.chips}
          summary={collectionSummary({
            shown: shown.length,
            total: inv.relics.length,
            noun: "noun.relics",
            t,
          })}
          onClearAll={filter.clearAll}
          saved={saved}
          quick={
            <SearchField
              placeholder={t("relics.searchName")}
              value={filter.get(relicQuery)}
              onChange={(v) => filter.set(relicQuery, v)}
              sx={{ width: CONTROLS.slots.optimizerChampion }}
            />
          }
        >
          {filter.renderPanel()}
        </FilterBar>
        <Stack
          spacing={CONTROLS.gap.section}
          sx={{ overflow: "auto", ...SCROLL_END, ...FLEX_FILL }}
        >
          <RelicList
            relics={shown}
            folded={folded}
            setFolded={setFolded}
            onMenu={(relic, at) => setMenu({ relic, at })}
          />
        </Stack>
      </Stack>
      <Stack spacing={CONTROLS.gap.section} sx={{ overflow: "auto", ...SCROLL_END }}>
        {menu && <RelicMenu relic={menu.relic} at={menu.at} onClose={() => setMenu(null)} />}
        <FollowCard />
        <RelicRail />
      </Stack>
    </RailGrid>
  );
}

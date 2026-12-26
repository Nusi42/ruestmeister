/**
 * The Farm page's Food tab: who may be food, the chickens a run may use,
 * and what food of each rank is for — set once for the account and used by
 * every farm that fills places with food (`docs/farm-spec.md`, "The model").
 */
import { rarityName } from "../relics";
import { useMemo, useState, type ReactNode } from "react";
import type { Theme } from "@mui/material/styles";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { FusionRecipe, HeroRow, LevelingNow } from "../api";
import {
  AppDialog,
  ColorDot,
  FILL_HEIGHT,
  FLEX_FILL,
  FieldRow,
  IconLabel,
  InfoTip,
  intOrNull,
  NumberField,
  PanelReset,
  ColumnsRow,
  ScrollColumn,
  useAllMenu,
  ValueRow,
  markName,
  plainName,
  nameMarks,
} from "../components";
import gameSurface from "../gameSurface";
import { manualMark } from "../pageManual";
import { useT } from "../i18n";
import type { AccountData } from "../optimizer/model";
import { ownSourceOf } from "../faceCard";
import { ItemIcon } from "../icons";
import { gameNameOf } from "../resourceIcons";
import { grouped } from "../arenaStats";
import { FaceStrip, type ArtFace } from "../rosterPicker";
import { CONTROLS, RARITY_COLORS, TABULAR } from "../theme";
import { FarmCard, FarmRail } from "./FarmCard";
import { useBoxWidth } from "../responsive";
import { useDraws } from "../arenaLegDialog";
import { chickenItem } from "./gained";
import { chickensHeld, farmRoster, foodIds, foodLevels, planFarm } from "./roster";
import { TOP_RARITY } from "../heroKind";
import { defaultFoodSettings, withTop } from "./store";
import { FoodNowList } from "./FoodNowList";
import {
  BARREL_FROM,
  CHICKEN_RANKS,
  clampBarrelFrom,
  FOOD_RANKS,
  goalHeroIds,
  maxLevelFor,
  TOP_RANK,
  type Farm,
  type FoodRank,
  type FoodRankRule,
  type FoodSettings,
} from "./model";
import { Figure } from "../glyphRegistry";

/** A read-only count of the food-by-level table, centred under its caption. */
const COUNT_CELL = { justifySelf: "center" } as const;
type Never = keyof FoodSettings["never"];
const NEVER: readonly Never[] = [
  "locked",
  "inTeam",
  "guardian",
  "gear",
  "masteries",
  "ascended",
  "collection",
  "vault",
  "reserve",
  "bookedSkills",
  "empowered",
  "fusion",
];

/** A tick among siblings: Ctrl/⌘-click, or its right-click menu, gives
 *  every sibling this one's new state. */
function TickBox(props: {
  label: string;
  on: boolean;
  onFlip: (all: boolean) => void;
  /** A mark before the words: a rarity's colour dot. */
  mark?: ReactNode;
  /** Why it is fixed: the tick is dead in place, saying so. */
  fixed?: string;
  /** No words beside it: a grid column's caption says what it is. */
  bare?: boolean;
}) {
  const t = useT();
  const all = useAllMenu(props.label, props.onFlip);
  const box = (
    <Checkbox
      checked={props.on}
      disabled={props.bare && props.fixed != null}
      slotProps={{ input: { "aria-label": plainName(props.label) } }}
      onClick={(e) => props.onFlip(e.ctrlKey || e.metaKey)}
      {...all.bind}
    />
  );
  return (
    <>
      <IconLabel label={props.label} detail={props.fixed ?? t("gesture.doAll")}>
        {props.bare ? (
          <span>{box}</span>
        ) : (
          <FormControlLabel
            disabled={props.fixed != null}
            control={box}
            label={
              // A flex row: the dot is an empty span, which a line of text
              // would draw zero-wide.
              <Stack
                component="span"
                direction="row"
                sx={{ alignItems: "center", gap: CONTROLS.gap.wrap }}
              >
                {props.mark}
                <Typography variant="body">{nameMarks(props.label)}</Typography>
              </Stack>
            }
          />
        )}
      </IconLabel>
      {all.menu}
    </>
  );
}

export function FoodTab(props: {
  food: FoodSettings;
  save: (next: FoodSettings) => void;
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
  /** The game's fusion recipes; empty while the game is not read. */
  fusions: FusionRecipe[];
  /** The champions placed as faction guardians; null while not read. */
  guardians: number[] | null;
  /** Every farm: their own champions and goal champions are never food. */
  farms: readonly Farm[];
  /** The game's stock now: the chickens held; null while not read. */
  leveling: LevelingNow | null;
}) {
  const t = useT();
  const draws = useDraws();
  const [box, width] = useBoxWidth();
  // The grid's tracks, as `FOOD_GRID`'s auto-fill counts them.
  const gap = CONTROLS.layout.boardGap;
  const tracks = Math.max(1, Math.floor((width + gap) / (CONTROLS.slots.foodColMinW + gap)));
  const { food, save } = props;
  const held = props.leveling ? chickensHeld(props.leveling) : null;
  const outputs = [...new Set(props.fusions.map((f) => f.outputTypeId))];
  const fusionName = (typeId: number) => {
    const f = props.fusions.find((x) => x.outputTypeId === typeId);
    return t("farm.fusionName", {
      name: markName(props.heroOf(typeId)?.name ?? t("champion.unknownKind")),
      rank: f?.outputGrade ?? 0,
    });
  };
  // The champions a fusion needs: what the tick keeps, drawn as faces.
  const materialsOf = (output: number): ArtFace[] =>
    props.fusions
      .filter((f) => f.outputTypeId === output)
      .flatMap((f) => f.materials)
      .map((m) => {
        const hero = props.heroOf(m.typeId);
        return { typeId: m.typeId, name: hero?.name ?? null, rarity: hero?.rarity ?? null };
      });
  const [choosing, setChoosing] = useState(false);
  const foodNow = useMemo(
    () =>
      foodIds(props.data, props.heroOf, props.food, props.farms, {
        fusions: props.fusions,
        guardians: props.guardians ?? [],
      }),
    [props.data, props.heroOf, props.food, props.farms, props.fusions, props.guardians],
  );
  // The food of each rank now, by level, and how many the farm's plan maxes.
  const levels = useMemo(() => {
    const farm = props.farms[0];
    const bill = farm
      ? planFarm(farm, farmRoster(props.data, props.heroOf), props.data, food, props.leveling)
      : null;
    const goals = new Set(props.farms.flatMap((f) => goalHeroIds(f.goals)));
    return foodLevels(props.data, food, foodNow, bill, goals);
  }, [props.farms, props.data, props.heroOf, food, props.leveling, foodNow]);
  const rarities = gameSurface.staticData.heroType.rarityOrder;
  // One tick per rarity, with its colour: which rarities may be food, and
  // which keep their last copy.
  const rarityTicks = (key: "rarities" | "lastCopy") => (
    <Stack direction="row" sx={{ flexWrap: "wrap", columnGap: CONTROLS.gap.toolbar }}>
      {rarities.map((r) => (
        <TickBox
          key={r}
          label={rarityName(t, r)}
          mark={<ColorDot color={RARITY_COLORS[r]} />}
          on={food[key].includes(r)}
          fixed={
            r !== TOP_RARITY
              ? undefined
              : key === "rarities"
                ? t("farm.topNeverFood", { food: t("farm.markFood") })
                : t("farm.topKeepsLast")
          }
          onFlip={(all) => {
            const on = !food[key].includes(r);
            const next = all
              ? on
                ? [...rarities]
                : []
              : rarities.filter((x) => (x === r ? on : food[key].includes(x)));
            save({ ...food, [key]: withTop(next, key === "lastCopy") });
          }}
        />
      ))}
    </Stack>
  );
  // Each card puts back only its own parts of the food settings.
  const reset = (title: string, keys: (keyof FoodSettings)[]) => (
    <PanelReset
      onReset={() => {
        const d = defaultFoodSettings();
        save({ ...food, ...Object.fromEntries(keys.map((k) => [k, d[k]])) });
      }}
      panel={title}
    />
  );
  const setRank = (r: FoodRank, rule: Partial<FoodRankRule>) =>
    save({ ...food, byRank: { ...food.byRank, [r]: { ...food.byRank[r], ...rule } } });

  // Read only: the food of each rank now, by level.
  const levelsTable = (
    <Stack spacing={CONTROLS.gap.wrap}>
      <Stack direction="row" sx={{ alignItems: "center" }}>
        <Typography variant="caps">{t("farm.levelsTitle")}</Typography>
        <InfoTip
          tip={t("farm.levelsTip", {
            partWay: t("farm.levelsPartWay"),
            max: t("farm.levelsMax"),
          })}
        />
      </Stack>
      <Box
        data-testid="farm-food-levels"
        sx={{
          display: "grid",
          gridTemplateColumns: "repeat(5, max-content)",
          alignItems: "center",
          columnGap: CONTROLS.gap.section,
          rowGap: CONTROLS.gap.wrap,
        }}
      >
        <span />
        {(
          [
            "farm.levelsUntouched",
            "farm.levelsPartWay",
            "farm.levelsAtLevel",
            "farm.levelsMax",
          ] as const
        ).map((k) => (
          <Typography key={k} variant="label" sx={COUNT_CELL}>
            {t(k)}
          </Typography>
        ))}
        {FOOD_RANKS.map((r) => {
          const l = levels[r]!;
          const off = food.byRank[r].use === "none";
          const atLevel =
            food.byRank[r].use === "rankUp" && food.byRank[r].levelTo != null ? l.atLevel : null;
          const max =
            l.maxNeeded > 0
              ? t("farm.levelsMaxOf", {
                  now: grouped(l.max),
                  need: grouped(l.maxNeeded),
                })
              : grouped(l.max);
          const cells: [string, string | number | null][] = [
            [
              "untouched",
              l.made > 0
                ? t("farm.levelsPlus", {
                    now: grouped(l.untouched),
                    made: grouped(l.made),
                  })
                : l.untouched,
            ],
            ["partway", l.partWay],
            ["at", atLevel],
            ["max", max],
          ];
          return (
            <Box key={r} sx={{ display: "contents" }}>
              <Typography variant="body">{t("farm.rankStars", { rank: r })}</Typography>
              {cells.map(([k, v]) => (
                <Typography
                  key={k}
                  variant="body"
                  sx={{ ...TABULAR, ...COUNT_CELL }}
                  data-testid={`farm-levels-${k}-${r}`}
                >
                  {off || v == null
                    ? t("farm.levelToNone")
                    : typeof v === "number"
                      ? grouped(v)
                      : v}
                </Typography>
              ))}
            </Box>
          );
        })}
      </Box>
    </Stack>
  );

  const who = (
    <FarmCard
      key="who"
      heading={t("farm.whoTitle")}
      tip={t("farm.whoTip")}
      badge={reset(t("farm.whoTitle"), ["rarities", "lastCopy", "never", "ignoredFusions"])}
    >
      <Stack spacing={CONTROLS.gap.toolbar}>
        <FieldRow label={t("farm.rarities")}>{rarityTicks("rarities")}</FieldRow>
        <FieldRow label={t("farm.never")}>
          <Stack direction="row" sx={{ flexWrap: "wrap", columnGap: CONTROLS.gap.toolbar }}>
            {NEVER.map((k) => (
              <TickBox
                key={k}
                label={t(`farm.never.${k}`)}
                on={food.never[k]}
                onFlip={(all) => {
                  const on = !food.never[k];
                  save({
                    ...food,
                    never: Object.fromEntries(
                      NEVER.map((x) => [x, all || x === k ? on : food.never[x]]),
                    ) as FoodSettings["never"],
                  });
                }}
              />
            ))}
          </Stack>
        </FieldRow>
        <FieldRow label={t("farm.lastCopy")} tip={t("farm.lastCopyTip")}>
          {rarityTicks("lastCopy")}
        </FieldRow>
        {outputs.length > 0 && (
          // Hidden in place while the rule is off: the tick never moves the rows below.
          <Box sx={{ visibility: food.never.fusion ? "visible" : "hidden" }}>
            <FieldRow label={t("farm.fusions")} tip={t("farm.fusionsTip")}>
              <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}>
                <Typography variant="body" sx={TABULAR} data-testid="farm-fusions-kept">
                  {t("farm.fusionsKept", {
                    kept: outputs.filter((id) => !food.ignoredFusions.includes(id)).length,
                    count: outputs.length,
                  })}
                </Typography>
                <Button onClick={() => setChoosing(true)}>{t("farm.fusionsChoose")}</Button>
              </Stack>
            </FieldRow>
          </Box>
        )}
        <AppDialog
          open={choosing}
          onClose={() => setChoosing(false)}
          title={t("farm.fusionsTitle")}
          lead={t("farm.fusionsLead")}
          size="form"
          action={{ label: t("common.done"), onClick: () => setChoosing(false) }}
        >
          <Box
            data-testid="farm-fusions-grid"
            sx={{
              display: "grid",
              gridTemplateColumns: "max-content max-content 1fr",
              alignItems: "center",
              columnGap: CONTROLS.gap.toolbar,
              rowGap: CONTROLS.gap.wrap,
            }}
          >
            {outputs.map((id) => (
              <Box key={id} sx={{ display: "contents" }}>
                <TickBox
                  label={fusionName(id)}
                  on={!food.ignoredFusions.includes(id)}
                  onFlip={(all) => {
                    const on = food.ignoredFusions.includes(id);
                    const ignored = all
                      ? on
                        ? []
                        : outputs
                      : on
                        ? food.ignoredFusions.filter((x) => x !== id)
                        : [...food.ignoredFusions, id];
                    // A fusion the game no longer offers is forgotten here,
                    // so the list never outgrows the game's own.
                    save({
                      ...food,
                      ignoredFusions: ignored.filter((x) => outputs.includes(x)),
                    });
                  }}
                />
                <Typography variant="hint">{t("farm.fusionFrom")}</Typography>
                <FaceStrip
                  affinity
                  champs={materialsOf(id)}
                  menu={false}
                  sourceOf={ownSourceOf()}
                />
              </Box>
            ))}
          </Box>
        </AppDialog>
      </Stack>
    </FarmCard>
  );
  const chickens = (
    <FarmCard
      key="chickens"
      heading={t("farm.chickensTitle")}
      tip={t("farm.chickensTip")}
      badge={reset(t("farm.chickensTitle"), ["chickens"])}
    >
      <Stack spacing={CONTROLS.gap.toolbar}>
        <HeldKeepHead />
        {CHICKEN_RANKS.map((r) => (
          <FieldRow
            key={r}
            name={gameNameOf(chickenItem(r))}
            label={<ItemHeld item={chickenItem(r)} held={held ? held[r] : null} />}
          >
            <NumberField
              value={food.chickens.keep[r]}
              min={0}
              onChange={(raw) =>
                save({
                  ...food,
                  chickens: {
                    ...food.chickens,
                    keep: {
                      ...food.chickens.keep,
                      [r]: intOrNull(raw),
                    },
                  },
                })
              }
              placeholder={t("farm.chickensAll")}
            />
          </FieldRow>
        ))}
        <FieldRow
          label={t("farm.chickensOrder")}
          tip={t("farm.chickensOrderTip", {
            first: t("farm.chickensOrder.first"),
            last: t("farm.chickensOrder.last"),
          })}
        >
          <ValueRow<"first" | "last">
            bare
            label={t("farm.chickensOrder")}
            value={food.chickens.first ? "first" : "last"}
            onChange={(v) =>
              save({ ...food, chickens: { ...food.chickens, first: v === "first" } })
            }
            options={[
              { value: "first", label: t("farm.chickensOrder.first") },
              { value: "last", label: t("farm.chickensOrder.last") },
            ]}
          />
        </FieldRow>
      </Stack>
    </FarmCard>
  );
  const brews = (
    <FarmCard
      key="brews"
      heading={t("farm.brewsTitle")}
      tip={t("farm.brewsTip")}
      badge={reset(t("farm.brewsTitle"), ["brews"])}
    >
      <Stack spacing={CONTROLS.gap.toolbar} data-testid="farm-brews-keep">
        <HeldKeepHead />
        {[
          ...Object.entries(gameSurface.leveling.brewItems).map(([affinity, item]) => ({
            item,
            held: props.leveling?.brews[affinity],
            keep: food.brews.keep[affinity] ?? null,
            set: (n: number | null) =>
              save({
                ...food,
                brews: { ...food.brews, keep: { ...food.brews.keep, [affinity]: n } },
              }),
          })),
          {
            item: gameSurface.leveling.xpBarrelItem,
            held: props.leveling?.xpBarrels,
            keep: food.brews.barrels,
            set: (n: number | null) => save({ ...food, brews: { ...food.brews, barrels: n } }),
          },
        ].map((row) => {
          return (
            <FieldRow
              key={row.item}
              name={gameNameOf(row.item)}
              label={<ItemHeld item={row.item} held={row.held ?? null} />}
              tip={t("farm.brewKeepTip")}
            >
              <NumberField
                value={row.keep}
                min={0}
                onChange={(raw) => row.set(intOrNull(raw))}
                placeholder={t("farm.chickensAll")}
              />
            </FieldRow>
          );
        })}
        <FieldRow label={t("farm.barrelFrom")} tip={t("farm.barrelFromTip")}>
          <NumberField
            value={food.brews.barrelFrom}
            min={BARREL_FROM.min}
            onChange={(raw) =>
              save({
                ...food,
                brews: {
                  ...food.brews,
                  barrelFrom: clampBarrelFrom(intOrNull(raw) ?? BARREL_FROM.max),
                },
              })
            }
            unit={t("farm.barrelFromUnit")}
          />
        </FieldRow>
      </Stack>
    </FarmCard>
  );
  const byRank = (
    <FarmCard
      key="byRank"
      heading={t("farm.byRankTitle")}
      tip={t("farm.byRankTip")}
      badge={reset(t("farm.byRankTitle"), ["byRank", "xpWasteMax"])}
    >
      {/* One grid: the two captions head their columns once, and every
                rank's controls line up under them. */}
      <Box
        data-testid="farm-by-rank"
        sx={{
          display: "grid",
          gridTemplateColumns: "repeat(5, max-content)",
          alignItems: "center",
          columnGap: CONTROLS.gap.toolbar,
          rowGap: CONTROLS.gap.wrap,
          // Narrower than its five columns (a phone): each rank's
          // tiles take a line of their own, its three fields the
          // line under them, below their captions.
          [`@container (max-width: ${CONTROLS.layout.stackW}px)`]: {
            gridTemplateColumns: "repeat(4, max-content)",
            "& > [data-stack=span], & > * > [data-stack=span]": {
              gridColumn: "2 / span 3",
            },
            "& > [data-stack=col2], & > * > [data-stack=col2]": { gridColumn: 2 },
          },
        }}
      >
        <span />
        {/* Marked: each rank's row of tiles carries the same name. */}
        <Stack
          data-stack="span"
          direction="row"
          sx={{ alignItems: "center" }}
          {...manualMark("farm.useAs")}
        >
          <Typography variant="caps">{t("farm.useAs")}</Typography>
          <InfoTip
            tip={t("farm.useAsTip", {
              rankUp: t("farm.useAs.rankUp"),
              xp: t("farm.useAs.xp"),
              none: t("farm.useAs.none"),
            })}
          />
        </Stack>
        <Stack data-stack="col2" direction="row" sx={{ alignItems: "center" }}>
          <Typography variant="caps">{t("farm.levelTo")}</Typography>
          <InfoTip tip={t("farm.levelToTip", { xp: t("farm.useAs.xp") })} />
        </Stack>
        <Stack direction="row" sx={{ alignItems: "center" }}>
          <Typography variant="caps">{t("farm.autoRankUp")}</Typography>
          <InfoTip tip={t("farm.autoRankUpTip")} />
        </Stack>
        <Stack direction="row" sx={{ alignItems: "center" }}>
          <Typography variant="caps">{t("farm.keepFood")}</Typography>
          <InfoTip tip={t("farm.keepFoodTip")} />
        </Stack>
        {FOOD_RANKS.map((r) => (
          <Box key={r} sx={{ display: "contents" }}>
            <Typography variant="body">{t("farm.rankStars", { rank: r })}</Typography>
            <Box data-stack="span">
              <ValueRow<FoodRankRule["use"]>
                bare
                label={t("farm.useAs")}
                value={food.byRank[r].use}
                onChange={(use) => setRank(r, { use })}
                options={[
                  {
                    value: "rankUp",
                    label: t("farm.useAs.rankUp"),
                    disabled: r === TOP_RANK,
                    hover: r === TOP_RANK ? t("farm.useAs.rankUpNone6") : undefined,
                  },
                  {
                    value: "xp",
                    label: t("farm.useAs.xp"),
                    hover: t("farm.useAs.xpTip"),
                  },
                  { value: "none", label: t("farm.useAs.none") },
                ]}
              />
            </Box>
            {/* One cell: the field and its unit are two elements. */}
            <Box data-stack="col2" sx={{ display: "flex", alignItems: "center" }}>
              <NumberField
                // Rank-up food and XP food are leveled; a rank that is
                // not food is never fielded as food. Off, the field
                // reads "–"; the stored level waits for a food use.
                value={food.byRank[r].use === "none" ? null : food.byRank[r].levelTo}
                min={0}
                disabled={food.byRank[r].use === "none"}
                placeholder={t("farm.levelToNone")}
                unit={t("farm.levelToUnit", { max: maxLevelFor(r) })}
                onChange={(raw) => {
                  // Empty or 0 is "not leveled"; past the cap is the cap.
                  const n = intOrNull(raw);
                  setRank(r, { levelTo: n ? Math.min(n, maxLevelFor(r)) : null });
                }}
              />
            </Box>
            <TickBox
              bare
              label={t("farm.autoRankUpRank", { rank: r })}
              on={r !== TOP_RANK && food.byRank[r].use === "rankUp" && food.byRank[r].rankUp}
              fixed={
                r === TOP_RANK
                  ? t("farm.useAs.rankUpNone6")
                  : food.byRank[r].use !== "rankUp"
                    ? t("farm.autoRankUpOff", { rankUp: t("farm.useAs.rankUp") })
                    : undefined
              }
              onFlip={(all) => {
                const rankUp = !food.byRank[r].rankUp;
                const ranks = all ? FOOD_RANKS.filter((x) => x !== TOP_RANK) : [r];
                save({
                  ...food,
                  byRank: Object.fromEntries(
                    FOOD_RANKS.map((x) => [
                      x,
                      ranks.includes(x) ? { ...food.byRank[x], rankUp } : food.byRank[x],
                    ]),
                  ) as FoodSettings["byRank"],
                });
              }}
            />
            <Box sx={{ display: "flex", alignItems: "center" }}>
              <NumberField
                // A rank that is not food has nothing to keep.
                value={food.byRank[r].use === "none" ? null : food.byRank[r].keep}
                min={0}
                disabled={food.byRank[r].use === "none"}
                placeholder={t("farm.levelToNone")}
                onChange={(raw) => setRank(r, { keep: intOrNull(raw) ?? 0 })}
              />
            </Box>
          </Box>
        ))}
      </Box>
      <FieldRow label={t("farm.xpWasteMax")} tip={t("farm.xpWasteMaxTip")}>
        <NumberField
          value={food.xpWasteMax}
          min={0}
          unit={t("common.unitPercent")}
          onChange={(raw) => save({ ...food, xpWasteMax: intOrNull(raw) ?? 0 })}
        />
      </FieldRow>
    </FarmCard>
  );

  return (
    // The settings on the left, the food now in the rail on the right, as the
    // Farm tab keeps its The run card.
    <FarmRail
      hideMain={
        !draws(
          t("farm.whoTitle"),
          t("farm.chickensTitle"),
          t("farm.brewsTitle"),
          t("farm.byRankTitle"),
        )
      }
      hideRail={!draws(t("farm.foodNow"))}
      // Narrow, the rail is a bar — the count it leads with.
      bar={
        <Typography variant="body" sx={TABULAR}>
          {t("tags.carriedChampions", { count: foodNow.size })}
        </Typography>
      }
      main={
        // One track: one grid, "Who" taking two rows so the rank sheet fills
        // the hole under Chickens and Brews.
        // Two tracks: the rank sheet spans both, so the grid is one scroll
        // (`docs/ui-rules.md`, "Each column scrolls on its own": a card that
        // spans the board). Two columns from three tracks up: Who on the
        // left, the rest beside it, each scrolling on its own; Who, alone in
        // its column, inside its card.
        <Box ref={box} sx={{ containerType: "inline-size" }}>
          {tracks >= 3 ? (
            <ColumnsRow
              sx={{
                display: "flex",
                gap: CONTROLS.gap.section,
                "& > *": { minWidth: 0 },
                "& > :first-of-type": { flex: "1 1 0" },
                "& > :last-of-type": { flex: `${tracks - 1} 1 0` },
              }}
            >
              <ScrollColumn keep="farm/food/0" lane={0}>
                {[who]}
              </ScrollColumn>
              <ScrollColumn keep="farm/food/1" lane={1}>
                {[
                  <Box key="kept" sx={foodGrid(tracks - 1)}>
                    {chickens}
                    {brews}
                  </Box>,
                  <Box key="byRank" sx={foodGrid(tracks - 1)}>
                    <Box sx={TWO_COLUMNS}>{byRank}</Box>
                  </Box>,
                ]}
              </ScrollColumn>
            </ColumnsRow>
          ) : (
            <Box sx={FOOD_GRID}>
              <Box sx={{ gridRow: "span 2" }}>{who}</Box>
              {chickens}
              {brews}
              {/* Five columns are wider than one card column: the card spans two. */}
              <Box sx={TWO_COLUMNS}>{byRank}</Box>
            </Box>
          )}
        </Box>
      }
      rail={
        <Box sx={{ ...FLEX_FILL, display: "flex", flexDirection: "column", "& > *": FLEX_FILL }}>
          <FarmCard
            fill
            heading={t("farm.foodNow")}
            tip={t("farm.foodNowTip", { rankUp: t("farm.useAs.rankUp"), xp: t("farm.useAs.xp") })}
          >
            <Stack spacing={CONTROLS.gap.toolbar} sx={FILL_HEIGHT}>
              {levelsTable}
              <Typography variant="body" sx={TABULAR} data-testid="farm-food-count">
                {t("tags.carriedChampions", { count: foodNow.size })}
              </Typography>
              <FoodNowList data={props.data} heroOf={props.heroOf} foodNow={foodNow} />
            </Stack>
          </FarmCard>
        </Box>
      }
    />
  );
}

/** The Food tab's grid, each card as tall as its content unless placed
 *  otherwise. A column may be a little narrower than a card elsewhere, so two
 *  fit beside the rail. */
const FOOD_GRID = {
  display: "grid",
  // Never wider than the box: a phone has less than one column's floor.
  gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${CONTROLS.slots.foodColMinW}px), 1fr))`,
  gridAutoFlow: "row dense",
  gap: (t: Theme) => t.spacing(CONTROLS.gap.section),
  alignItems: "start",
} as const;

/** A column's own grid of `n` tracks, as wide as `FOOD_GRID`'s. */
const foodGrid = (n: number) => ({
  ...FOOD_GRID,
  gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))`,
});

/** Two columns where the grid has two; the whole row where it has one. */
const TWO_COLUMNS = {
  [`@container (min-width: ${CONTROLS.cardGrid.sheetMaxW}px)`]: { gridColumn: "span 2" },
} as const;

/** The food rows' heads, said once over them: how many the account has,
 *  and how many to keep. The rows carry the figures alone. */
function HeldKeepHead() {
  const t = useT();
  return (
    <FieldRow label={<Typography variant="hint">{t("farm.heldHead")}</Typography>}>
      <Typography variant="hint">{t("farm.keepHead")}</Typography>
    </FieldRow>
  );
}

/** A food row's label: the item's picture (its name on hover), then how
 *  many the account has. */
function ItemHeld(props: { item: string; held: number | null }) {
  const t = useT();
  return (
    <Stack
      direction="row"
      component="span"
      sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}
    >
      <ItemIcon item={props.item} size={CONTROLS.itemIcon} named />
      {props.held != null && (
        <Typography variant="body" component="span">
          <Figure
            text={grouped(props.held)}
            words={t("farm.itemHeld", { count: grouped(props.held) })}
          />
        </Typography>
      )}
    </Stack>
  );
}

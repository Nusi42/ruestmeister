// A Grow run ("the app takes care of the whole chain"):
// the steps a plan lists — levelling, ranking up, and making the food a rank
// lacks out of lower relics — sent one at a time. Each step is checked by the
// backend against the game's rules and read back; a step that fails stops
// the run there, and Stop halts it between steps.
import { useEffect, useRef, useState, type ReactNode } from "react";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { api, type OwnedRelic } from "../api";
import { uiMsgFromError } from "../appMessages";
import { Explainer, IconLabel, TipContent, useInPlate } from "../components";
import { ItemIcon } from "../icons";
import { useT, type TranslateFn } from "../i18n";
import { MenuIcon } from "../menuIcons";
import { STARSTONE } from "../relics";
import {
  asNewRelics,
  fromRankBelow,
  type GrowPlan,
  type GrowStep,
  type Shortfall,
  type Strategy,
} from "../relicPlan";
import { CONTROLS, RARITY_COLORS, RELIC_ITEM_COLORS, TABULAR } from "../theme";
import { itemText, itemWords } from "./itemWords";
import { BasaltIcon, nameOf, RelicMark, RelicName, type Note } from "./shared";

/** The ways to pay by their catalog names. */
export const WAY_KEYS = {
  saveBasalt: "relics.planSaveBasalt",
  balanced: "relics.planBalanced",
  saveRelics: "relics.planSaveRelics",
} as const;

/** The hover of a missing Basalt or relic: the other kind works as well,
 *  and the two steps that make that many relics out of the rank below.
 *  Whole sentences, each item's words in its own colour. */
function MissingDetail(props: { of: "basalt" | "relics"; rank: number; count: number }) {
  const t = useT();
  const below = fromRankBelow(props.rank, props.count);
  const w = itemWords(t);
  return (
    <Stack component="span" spacing={CONTROLS.gap.wrap}>
      <span>
        {itemText(
          t,
          "relics.useInstead",
          {},
          {
            item: props.of === "basalt" ? w.relicsOfRank(props.rank) : w.basaltOfRank(props.rank),
          },
        )}
      </span>
      {below && (
        <>
          <span>
            {itemText(
              t,
              "relics.belowLead",
              { count: props.count },
              {
                relics: w.relicsOfRank(props.rank),
              },
            )}
          </span>
          <Box component="ol" sx={{ m: 0, pl: CONTROLS.inspector.nestIndent }}>
            <li>
              {itemText(
                t,
                "relics.belowLevel",
                { count: below.relics, level: below.level },
                {
                  relics: w.relicsOfRank(below.rank),
                  starstones: w.starstoneCount(below.starstones),
                },
              )}
            </li>
            <li>
              {itemText(
                t,
                "relics.belowRankUp",
                { count: below.either },
                {
                  relics: w.relicsOfRank(below.rank),
                  basalt: w.basaltOfRank(below.rank),
                },
              )}
            </li>
          </Box>
        </>
      )}
    </Stack>
  );
}

/** What is missing as art and figures: Starstones, then Basalt and relics by
 *  rank. `label` names the row for a screen reader. Inside a hover each
 *  stands on a line of its own, its name written out (`Figure`). */
function LackFigures({ lack, label }: { lack: Shortfall; label: string }) {
  const t = useT();
  const inPlate = useInPlate();
  return (
    <Box
      component="span"
      role="group"
      aria-label={label}
      sx={{
        display: "flex",
        ...(inPlate ? { flexDirection: "column" } : { flexWrap: "wrap" }),
        columnGap: CONTROLS.gap.section,
        rowGap: CONTROLS.gap.wrap,
      }}
    >
      {lack.starstones > 0 && (
        <Figure of="starstone" name={t("relics.starstones")} icon={<StarstoneIcon />}>
          {lack.starstones}
        </Figure>
      )}
      {lack.basalt.map(
        (n, i) =>
          n > 0 && (
            <Figure
              key={`basalt${i}`}
              of="basalt"
              name={t("relics.basalt", { rank: i + 1 })}
              detail={<MissingDetail of="basalt" rank={i + 1} count={n} />}
              icon={<BasaltIcon rank={i + 1} size={ICON} />}
            >
              {t("relics.timesCount", { count: n })}
            </Figure>
          ),
      )}
      {lack.relics.map(
        (n, i) =>
          n > 0 && (
            <Figure
              key={`relic${i}`}
              of="relic"
              name={t("relics.relicsOfRank", { rank: i + 1 })}
              detail={<MissingDetail of="relics" rank={i + 1} count={n} />}
              icon={<MenuIcon of="markFood" fontSize="small" />}
            >
              {/* The written name already says the rank. */}
              {inPlate
                ? t("relics.timesCount", { count: n })
                : t("relics.rankTimes", { rank: i + 1, count: n })}
            </Figure>
          ),
      )}
    </Box>
  );
}

/** The missing relics and Basalt as new relics of one rarity, a row each:
 *  how many, and the Starstones that grow them. Null when only Starstones
 *  are missing. */
function lackAsNew(lack: Shortfall, t: TranslateFn): ReactNode {
  // A rank-k Basalt and a rank-k relic do the same job: both can be new relics.
  const fresh = asNewRelics(lack.relics.map((n, i) => n + (lack.basalt[i] ?? 0)));
  return fresh.length > 0 ? (
    <>
      <TipContent lead={itemText(t, "relics.lackNewLead", {}, { relics: itemWords(t).relics })} />
      <Box
        component="span"
        sx={{
          display: "grid",
          gridTemplateColumns: "max-content max-content max-content",
          columnGap: CONTROLS.gap.section,
          rowGap: CONTROLS.gap.wrap,
          alignItems: "center",
          ...TABULAR,
        }}
      >
        {fresh.map((f) => (
          <Box key={f.rarity} component="span" sx={{ display: "contents" }}>
            <Box component="span" sx={{ color: RARITY_COLORS[f.rarity] }}>
              {f.rarity}
            </Box>
            <span>{t("relics.timesCount", { count: f.count })}</span>
            <Figure of="starstone" name={t("relics.starstones")} icon={<StarstoneIcon />}>
              {f.starstones}
            </Figure>
          </Box>
        ))}
      </Box>
    </>
  ) : null;
}

/** Where a plan stops and what it still needs for the goal, on the Grow
 *  panel. The words' hover counts it as new relics; each figure's names it. */
export function LackList(props: {
  growth: GrowPlan;
  lack: Shortfall;
  rank: number;
  level: number;
}) {
  const t = useT();
  const lead = t("relics.lackGoal", { rank: props.rank, level: props.level });
  return (
    <Stack spacing={CONTROLS.gap.wrap}>
      <Explainer wrap tip={lackAsNew(props.lack, t)}>
        <Typography variant="warn" component="div">
          <div>
            {t("relics.stopsAt", { rank: props.growth.reached, level: props.growth.level })}
          </div>
          <div>{lead}</div>
        </Typography>
      </Explainer>
      <Typography variant="warn" component="div">
        <LackFigures lack={props.lack} label={lead} />
      </Typography>
    </Stack>
  );
}

/** What a plan that stops short still needs to reach `rank` with `way`:
 *  the hover of its "Stops at rank" cell on the Ledger. */
export function LackTip({ lack, rank, way }: { lack: Shortfall; rank: number; way: Strategy }) {
  const t = useT();
  const lead = t("relics.lackLead", { rank, way: t(WAY_KEYS[way]) });
  return (
    <Stack spacing={CONTROLS.gap.wrap}>
      <TipContent lead={lead} />
      <LackFigures lack={lack} label={lead} />
      {lackAsNew(lack, t)}
    </Stack>
  );
}

/** One step in words. `list` joins the relics it uses the way the reader's
 *  language lists names (`useListJoin` on a page). */
export function stepText(
  step: GrowStep,
  relics: readonly OwnedRelic[],
  t: TranslateFn,
  list: (items: readonly string[]) => string,
): string {
  const name = (id: number) => {
    const r = relics.find((x) => x.id === id);
    return r ? nameOf(r, t) : t("relics.unnamed");
  };
  if (step.kind === "level") {
    // name-mark-allow: a relic's name, not in the rule
    return t("relics.stepLevel", {
      name: name(step.relicId),
      from: step.from,
      to: step.to,
      cost: step.cost,
    });
  }
  const used = step.materialIds.map(name);
  // name-mark-allow: a relic's name, not in the rule
  return t("relics.stepRank", {
    name: name(step.relicId),
    from: step.from,
    to: step.from + 1,
    uses:
      used.length > 0 && step.basalt > 0
        ? t("relics.usesBoth", { relics: list(used), basalt: step.basalt })
        : used.length > 0
          ? list(used)
          : t("relics.usesBasalt", { basalt: step.basalt }),
  });
}

const ICON = CONTROLS.statusMark;

/** A figure beside its art, the thing's name on hover. Inside a hover the
 *  name is written out in the item's colour instead: a plate never holds a
 *  second one (`useInPlate`). */
function Figure(props: {
  of: keyof typeof RELIC_ITEM_COLORS;
  name: string;
  icon: ReactNode;
  children: ReactNode;
  /** More under the name on the hover plate. */
  detail?: ReactNode;
}) {
  const inPlate = useInPlate();
  const figure = (
    <Box
      component="span"
      // Art and a figure: the name is what a screen reader says for it.
      role="group"
      aria-label={props.name}
      sx={{ display: "inline-flex", alignItems: "center", gap: CONTROLS.gap.wrap, ...TABULAR }}
    >
      {props.icon}
      {inPlate && (
        <Box component="span" sx={{ color: RELIC_ITEM_COLORS[props.of] }}>
          {props.name}
        </Box>
      )}
      <span>{props.children}</span>
    </Box>
  );
  return inPlate ? (
    figure
  ) : (
    <IconLabel label={props.name} detail={props.detail}>
      {figure}
    </IconLabel>
  );
}

const StarstoneIcon = () => <ItemIcon item={STARSTONE} size={ICON} />;

/** What one step costs, as art: Starstones for a level, the relics and
 *  Basalt a rank up eats. */
function StepCost({ step, relics }: { step: GrowStep; relics: readonly OwnedRelic[] }) {
  const t = useT();
  if (step.kind === "level")
    return (
      <Figure of="starstone" name={t("relics.starstones")} icon={<StarstoneIcon />}>
        {step.cost}
      </Figure>
    );
  return (
    <Box
      component="span"
      sx={{
        display: "inline-flex",
        alignItems: "center",
        flexWrap: "wrap",
        gap: CONTROLS.gap.wrap,
      }}
    >
      {step.materialIds.map((id) => {
        const r = relics.find((x) => x.id === id);
        return r ? <RelicMark key={id} relic={r} /> : null;
      })}
      {step.basalt > 0 && (
        <Figure
          of="basalt"
          name={t("relics.basalt", { rank: step.from })}
          icon={<BasaltIcon rank={step.from} size={ICON} />}
        >
          {t("relics.timesCount", { count: step.basalt })}
        </Figure>
      )}
    </Box>
  );
}

/** The plan's steps, in order: the relic and its state before → after,
 *  what it costs on the line under it. Food made for a later rank up is indented under
 *  it; the step being sent lit, the finished ones ticked. */
export function GrowSteps(props: {
  steps: GrowStep[];
  relics: readonly OwnedRelic[];
  at: number | null;
  /** More under a step, on its own line (the Relics tab's Change food). */
  after?: (step: GrowStep) => ReactNode;
}) {
  const t = useT();
  if (props.steps.length === 0)
    return <Typography variant="hint">{t("relics.noSteps")}</Typography>;
  return (
    <Box
      component="ol"
      sx={{
        m: 0,
        p: 0,
        listStyle: "none",
        display: "grid",
        gridTemplateColumns: "max-content max-content 1fr",
        columnGap: CONTROLS.gap.toolbar,
        rowGap: CONTROLS.gap.wrap,
        alignItems: "center",
      }}
    >
      {props.steps.map((s, i) => {
        const done = props.at != null && i < props.at;
        const tone = props.at === i ? "info.main" : done ? "text.secondary" : undefined;
        const r = props.relics.find((x) => x.id === s.relicId);
        return (
          <Box component="li" key={i} sx={{ display: "contents" }}>
            <Typography variant="body" sx={{ ...TABULAR, color: tone }}>
              {done ? "✓" : i + 1}
            </Typography>
            <Typography
              variant="body"
              component="span"
              sx={{ pl: s.madeFor != null ? CONTROLS.gap.section : 0, color: tone }}
            >
              {r ? <RelicName relic={r} /> : t("relics.unnamed")}
            </Typography>
            <Typography variant="body" sx={{ ...TABULAR, color: tone }}>
              {s.kind === "level"
                ? t("relics.stepLevelChange", { from: s.from, to: s.to })
                : t("relics.stepRankChange", { from: s.from, to: s.from + 1 })}
            </Typography>
            {/* What the step costs, on a line of its own under the relic: a rank
                up can eat six relics and Basalt, too many for a column. */}
            <Typography
              variant="body"
              component="span"
              sx={{
                gridColumn: "2 / -1",
                pl: s.madeFor != null ? CONTROLS.gap.section : 0,
                color: tone,
              }}
            >
              <StepCost step={s} relics={props.relics} />
            </Typography>
            {props.after && (
              <Box
                sx={{
                  gridColumn: "2 / -1",
                  pl: s.madeFor != null ? CONTROLS.gap.section : 0,
                }}
              >
                {props.after(s)}
              </Box>
            )}
          </Box>
        );
      })}
    </Box>
  );
}

/** Relics as their art and name in their rarity's colour, with rank and
 *  level; copies alike in all three share a row, their count in front — the
 *  food hover and the Grow question. */
export function UsedUpList({
  ids,
  relics,
}: {
  ids: readonly number[];
  relics: readonly OwnedRelic[];
}) {
  const t = useT();
  const rows = new Map<string, { relic: OwnedRelic; count: number }>();
  for (const id of ids) {
    const r = relics.find((x) => x.id === id);
    if (!r) continue;
    const key = `${r.typeId}:${r.rank}:${r.level}`;
    const row = rows.get(key);
    if (row) row.count++;
    else rows.set(key, { relic: r, count: 1 });
  }
  return (
    <Box
      component="span"
      sx={{
        display: "grid",
        gridTemplateColumns: "max-content max-content max-content",
        columnGap: CONTROLS.gap.toolbar,
        rowGap: CONTROLS.gap.wrap,
        alignItems: "center",
        ...TABULAR,
      }}
    >
      {[...rows.values()]
        .sort(
          (a, b) =>
            nameOf(a.relic, t).localeCompare(nameOf(b.relic, t)) ||
            a.relic.rank - b.relic.rank ||
            a.relic.level - b.relic.level,
        )
        .map(({ relic: r, count }) => (
          <Box key={r.id} component="span" sx={{ display: "contents" }}>
            <Box component="span" sx={{ textAlign: "right" }}>
              {count > 1 && t("relics.copiesCount", { count })}
            </Box>
            <RelicName relic={r} />
            <span>{t("relics.rankShort", { rank: r.rank, level: r.level })}</span>
          </Box>
        ))}
    </Box>
  );
}

/** A plan's totals, a line each: Starstones, the Basalt of every rank it
 *  uses (no line when it uses none), the relics it uses up. */
export function GrowTotals({
  growth,
  starstones,
  relics,
}: {
  growth: GrowPlan;
  starstones: number;
  relics: readonly OwnedRelic[];
}) {
  const t = useT();
  const basalt = growth.basaltUsed.flatMap((n, i) =>
    n > 0
      ? [
          <Figure
            key={i}
            of="basalt"
            name={t("relics.basalt", { rank: i + 1 })}
            icon={<BasaltIcon rank={i + 1} size={ICON} />}
          >
            {t("relics.timesCount", { count: n })}
          </Figure>,
        ]
      : [],
  );
  return (
    <Stack spacing={CONTROLS.gap.wrap}>
      <Typography variant="hint" component="div">
        <Figure of="starstone" name={t("relics.starstones")} icon={<StarstoneIcon />}>
          {t("relics.ofHave", { cost: growth.starstones, have: starstones })}
        </Figure>
      </Typography>
      {basalt.length > 0 && (
        <Typography
          variant="hint"
          component="div"
          sx={{ display: "flex", flexWrap: "wrap", columnGap: CONTROLS.gap.section }}
        >
          {basalt}
        </Typography>
      )}
      <Typography variant="hint" component="div">
        <Figure
          of="relic"
          name={t("relics.usedUpName")}
          icon={<MenuIcon of="markFood" fontSize="small" />}
          // The relics the run uses up, each as it stands now.
          detail={growth.usedUp.length > 0 && <UsedUpList ids={growth.usedUp} relics={relics} />}
        >
          {growth.usedUp.length}
        </Figure>
      </Typography>
    </Stack>
  );
}

/** Sends one Grow step — the one dispatch the page's runner and the agent's
 *  `relics.grow` share. Gems are given up only with food picked by hand,
 *  after the question named them. */
export const sendGrowStep = (s: GrowStep) =>
  s.kind === "level"
    ? api.relicLevelUp(s.relicId, s.to)
    : api.relicRankUp(s.relicId, s.materialIds, s.basalt, s.loseGems ?? false);

/** A finished run as the outcome line words it. */
export function growNote(t: TranslateFn, out: { done: number; error: unknown }): Note {
  return out.error
    ? {
        text: t("relics.growStopped", { done: out.done, error: uiMsgFromError(t, out.error) }),
        bad: true,
      }
    : { text: t("relics.growDone", { done: out.done }), bad: false };
}

/** Sends a plan's steps one at a time. `at` is the step being sent (null
 *  while idle); `stop` halts the run before the next step. A run whose
 *  surface goes away (another relic picked, another tab) stops there too:
 *  its Stop button went with it. */
export function useGrowRunner(onDone: () => void) {
  const [at, setAt] = useState<number | null>(null);
  const stoppedRef = useRef(false);
  useEffect(
    () => () => {
      stoppedRef.current = true;
    },
    [],
  );
  const start = async (steps: GrowStep[]): Promise<{ done: number; error: unknown }> => {
    stoppedRef.current = false;
    let done = 0;
    try {
      for (const [i, s] of steps.entries()) {
        if (stoppedRef.current) break;
        setAt(i);
        await sendGrowStep(s);
        done = i + 1;
      }
      return { done, error: null };
    } catch (e) {
      return { done, error: e };
    } finally {
      setAt(null);
      onDone();
    }
  };
  return {
    running: at != null,
    at,
    start,
    stop: () => {
      stoppedRef.current = true;
    },
  };
}

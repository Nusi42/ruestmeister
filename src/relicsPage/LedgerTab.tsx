// The Ledger tab: the plans in order, what each
// needs per rank and how far it gets; per rank, what the account holds
// against what the plans need; what that means in plain sentences; and one
// run that grows every plan as far as the pool lets it, earlier plans first.
import { useMemo, useState, type ReactNode } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import KeyboardArrowDownRounded from "@mui/icons-material/KeyboardArrowDownRounded";
import KeyboardArrowUpRounded from "@mui/icons-material/KeyboardArrowUpRounded";
import {
  BinIcon,
  Card,
  Explainer,
  IconLabel,
  useConfirm,
  hoverMarks,
  SCROLL_END,
} from "../components";
import { useT } from "../i18n";
import { itemsNeeded, ledger, planAll, type Strategy } from "../relicPlan";
import { manualMark } from "../pageManual";
import { RELIC_TOP_RANK } from "../relics";
import { CONTROLS, NO_VALUE, TABULAR, TOUCH_ATTR } from "../theme";
import { useColumnPages } from "../responsive";
import { GrowSteps, LackTip, growNote, useGrowRunner } from "./grow";
import { itemText, itemWords } from "./itemWords";
import { nameOf, NoteLine, RailGrid, useRelics, type Note } from "./shared";

const RANKS = Array.from({ length: RELIC_TOP_RANK - 1 }, (_, i) => i + 1);
/** The way every plan here pays. */
const WAY: Strategy = "balanced";

const TOUCH_PAD = { [`html[${TOUCH_ATTR}] &`]: { px: CONTROLS.gap.wrap } };

function Cell({
  children,
  align = "right",
}: {
  children: React.ReactNode;
  align?: "left" | "right";
}) {
  return (
    <Typography
      component="td"
      variant="body"
      sx={{
        textAlign: align,
        px: CONTROLS.gap.toolbar,
        // Figures stay on one line; only a text column may wrap.
        // A short name ("Rank 1") stays
        // whole too; a phone's cells sit closer to make the room.
        whiteSpace: "nowrap",
        ...TOUCH_PAD,
        ...TABULAR,
      }}
    >
      {children}
    </Typography>
  );
}
function Head({
  children,
  align = "right",
}: {
  children: React.ReactNode;
  align?: "left" | "right";
}) {
  return (
    <Typography
      component="th"
      variant="label"
      sx={{ textAlign: align, px: CONTROLS.gap.toolbar, whiteSpace: "nowrap", ...TOUCH_PAD }}
    >
      {children}
    </Typography>
  );
}

/** Every plan's run, as the plans' order leaves the pool. */
type AllPlans = ReturnType<typeof planAll>;

/** Every plan paid the Ledger's one way. */
export const ledgerPlans = (
  inv: Parameters<typeof planAll>[0],
  plan: Parameters<typeof planAll>[1],
  verdicts: Parameters<typeof planAll>[2],
): AllPlans => planAll(inv, plan, verdicts, WAY);

/** The plans in order, what each needs and how far it gets. */
export function PlansCard({ all, running }: { all: AllPlans; running: boolean }) {
  const t = useT();
  const { inv, plan, savePlan, select } = useRelics();
  // The relic stays in view while the
  // table scrolls sideways.
  const { onTable: plansTable, pinSx: plansPinSx } = useColumnPages();
  const move = (i: number, by: number) => {
    const next = [...plan.plans];
    const [item] = next.splice(i, 1);
    next.splice(i + by, 0, item);
    savePlan({ ...plan, plans: next });
  };
  return (
    <Card title={t("relics.plans")}>
      <Typography variant="hint">{t("relics.plansLead")}</Typography>
      {plan.plans.length === 0 ? (
        <Typography variant="hint">
          {hoverMarks(
            t("relics.noPlans", { relics: t("relics.tabRelics"), plan: t("relics.plan") }),
          )}
        </Typography>
      ) : (
        // A narrow window scrolls the table sideways rather than clip
        // its last column (the plan's arrows and bin).
        <Box sx={{ overflowX: "auto" }}>
          <Box
            component="table"
            ref={plansTable}
            sx={{ borderCollapse: "collapse", width: "100%", ...plansPinSx }}
          >
            <thead>
              <tr>
                <Head align="left">{t("relics.relic")}</Head>
                <Head>{t("relics.now")}</Head>
                <Head>{t("relics.target")}</Head>
                {RANKS.map((r) => (
                  <Head key={r}>{t("relics.itemsOfRank", { rank: r })}</Head>
                ))}
                <Head>{t("relics.starstones")}</Head>
                <Head align="left">{t("relics.getsTo")}</Head>
                <Head>{""}</Head>
              </tr>
            </thead>
            <tbody>
              {plan.plans.map((p, i) => {
                const r = inv.relics.find((x) => x.id === p.relicId);
                const grown = all.find((x) => x.relicId === p.relicId);
                const growth = grown?.growth;
                const need = r ? itemsNeeded(r.rank, p.rank) : new Map<number, number>();
                return (
                  <tr key={p.relicId}>
                    <Cell align="left">
                      <Button onClick={() => select(p.relicId)} disabled={!r}>
                        {r ? nameOf(r, t) : t("relics.unnamed")}
                      </Button>
                    </Cell>
                    <Cell>
                      {r ? t("relics.rankShort", { rank: r.rank, level: r.level }) : NO_VALUE}
                    </Cell>
                    <Cell>{t("relics.rankOption", { rank: p.rank })}</Cell>
                    {RANKS.map((k) => (
                      <Cell key={k}>{need.get(k) ?? NO_VALUE}</Cell>
                    ))}
                    <Cell>{growth?.starstones ?? 0}</Cell>
                    <Cell align="left">
                      {!r ? (
                        t("relics.planGone")
                      ) : r.rank >= p.rank ? (
                        t("relics.planDone")
                      ) : growth?.short ? (
                        <Explainer
                          wrap
                          tip={grown?.lack && <LackTip lack={grown.lack} rank={p.rank} way={WAY} />}
                        >
                          {t("relics.planStops", { rank: growth.reached })}
                        </Explainer>
                      ) : (
                        t("relics.reaches", { rank: p.rank })
                      )}
                    </Cell>
                    <Cell>
                      <Stack direction="row">
                        <IconLabel label={t("common.moveUp")}>
                          <span>
                            <IconButton
                              disabled={i === 0 || running}
                              onClick={() => move(i, -1)}
                              aria-label={t("common.moveUp")}
                            >
                              <KeyboardArrowUpRounded fontSize="small" />
                            </IconButton>
                          </span>
                        </IconLabel>
                        <IconLabel label={t("common.moveDown")}>
                          <span>
                            <IconButton
                              disabled={i === plan.plans.length - 1 || running}
                              onClick={() => move(i, 1)}
                              aria-label={t("common.moveDown")}
                            >
                              <KeyboardArrowDownRounded fontSize="small" />
                            </IconButton>
                          </span>
                        </IconLabel>
                        <IconLabel label={t("relics.unplan")}>
                          <IconButton
                            disabled={running}
                            onClick={() =>
                              savePlan({
                                ...plan,
                                plans: plan.plans.filter((x) => x.relicId !== p.relicId),
                              })
                            }
                            aria-label={t("relics.unplan")}
                          >
                            <BinIcon />
                          </IconButton>
                        </IconLabel>
                      </Stack>
                    </Cell>
                  </tr>
                );
              })}
            </tbody>
          </Box>
        </Box>
      )}
    </Card>
  );
}

/** The "left over" figure: under its head, padded as every other cell
 * . */
const LEFT_OVER_SX = {
  textAlign: "right",
  px: CONTROLS.gap.toolbar,
  typography: "body",
} as const;

/** Per rank, what the account holds against what the plans need. */
export function PerRankCard({ rows }: { rows: ReturnType<typeof ledger> }) {
  const t = useT();
  const { onTable, pinSx } = useColumnPages();
  const table = (
    <Box
      component="table"
      ref={onTable}
      // As wide as its figures, not the card — a rank's name
      // sits near its numbers.
      // (`alignSelf`: a card's column would stretch it back to its width.)
      sx={{
        borderCollapse: "collapse",
        width: "auto",
        alignSelf: "flex-start",
        ...pinSx,
      }}
    >
      <thead>
        <tr>
          <Head align="left">{t("filter.rank")}</Head>
          <Head>{t("relics.basaltColumn")}</Head>
          <Head>{t("relics.verdictFood")}</Head>
          <Head>{t("relics.spare")}</Head>
          <Head>{t("relics.plansNeed")}</Head>
          <Head>{t("relics.leftOver")}</Head>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.rank} data-ledger-rank={r.rank}>
            <Cell align="left">{t("relics.rankOption", { rank: r.rank })}</Cell>
            <Cell>{r.basalt}</Cell>
            <Cell>{r.food}</Cell>
            <Cell>{r.spare}</Cell>
            <Cell>{r.need}</Cell>
            {r.left < 0 ? (
              <Typography component="td" variant="bad" sx={{ ...LEFT_OVER_SX, ...TABULAR }}>
                {r.left}
              </Typography>
            ) : (
              <Typography component="td" variant="good" sx={{ ...LEFT_OVER_SX, ...TABULAR }}>
                {r.left > 0 ? `+${r.left}` : r.left}
              </Typography>
            )}
          </tr>
        ))}
      </tbody>
    </Box>
  );
  return (
    <Card title={t("relics.perRank")}>
      {/* A narrow card scrolls the table in its own box, the
          rank pinned. */}
      <Box sx={{ overflowX: "auto", minWidth: 0 }}>{table}</Box>
      <Typography variant="hint">
        {hoverMarks(
          t("relics.perRankLead", {
            free: t("relics.spare"),
            left: t("relics.leftOver"),
            basalt: t("relics.basaltColumn"),
            food: t("relics.verdictFood"),
          }),
        )}
      </Typography>
    </Card>
  );
}

/** One run for every plan. */
export function GrowEveryCard({
  all,
  runner,
}: {
  all: AllPlans;
  runner: ReturnType<typeof useGrowRunner>;
}) {
  const t = useT();
  const w = itemWords(t);
  const confirm = useConfirm();
  const { inv, busy } = useRelics();
  const [note, setNote] = useState<Note>(null);
  const steps = all.flatMap((p) => p.growth.steps);
  const cost = all.reduce((sum, p) => sum + p.growth.starstones, 0);
  const growAll = async () => {
    const yes = await confirm({
      title: t("relics.confirmGrowAll", { plans: all.length }),
      detail: itemText(
        t,
        "relics.confirmGrowSteps",
        { steps: steps.length },
        { starstones: w.starstoneCount(cost) },
      ),
      action: t("relics.grow"),
    });
    if (!yes) return;
    setNote(growNote(t, await runner.start(steps)));
  };

  return (
    <Card title={t("relics.growEvery")}>
      <Stack spacing={CONTROLS.gap.toolbar}>
        <Typography variant="hint">{t("relics.growEveryLead")}</Typography>
        <GrowSteps steps={steps} relics={inv.relics} at={runner.at} />
        {runner.running ? (
          <Button variant="destructive" onClick={runner.stop}>
            {t("relics.stop")}
          </Button>
        ) : (
          <Explainer
            wrap
            tip={steps.length === 0 ? t("relics.noSteps") : t("relics.growEveryDetail")}
          >
            <Button
              {...manualMark("relics.growEvery")}
              variant="primary"
              disabled={steps.length === 0 || busy}
              onClick={() => void growAll()}
            >
              {t("relics.growEveryGo", { cost })}
            </Button>
          </Explainer>
        )}
        <NoteLine note={note} idle={t("relics.growEveryLead")} />
      </Stack>
    </Card>
  );
}

export function LedgerTab() {
  const t = useT();
  const w = itemWords(t);
  const { inv, plan, verdicts, refresh } = useRelics();
  const rows = useMemo(() => ledger(inv, verdicts, plan.plans), [inv, verdicts, plan.plans]);
  const all = useMemo(() => ledgerPlans(inv, plan, verdicts), [inv, plan, verdicts]);
  const runner = useGrowRunner(refresh);
  // What the plans' goals cost, not what the run can pay of them.
  const need = all.reduce((sum, p) => sum + (p.lack?.goalStarstones ?? p.growth.starstones), 0);
  const tooFew = need > inv.starstones;

  // What the ledger says, worst first.
  const sayings: { bad: boolean; text: ReactNode }[] = [];
  const worst = [...rows].filter((r) => r.left < 0).sort((a, b) => a.left - b.left)[0];
  if (worst) {
    sayings.push({
      bad: true,
      text: t("relics.sayShort", {
        rank: worst.rank,
        need: worst.need,
        held: worst.basalt + worst.food,
      }),
    });
  }
  const top = rows[rows.length - 1];
  if (top && top.need > top.basalt) {
    sayings.push({ bad: true, text: t("relics.sayTopRank", { rank: top.rank }) });
  }
  for (const r of rows) {
    const above = rows.find((x) => x.rank === r.rank + 1);
    if (r.left > 0 && above && above.left < 0) {
      sayings.push({
        bad: false,
        text: hoverMarks(
          t("relics.saySurplus", {
            rank: r.rank,
            count: r.left,
            next: r.rank + 1,
            grow: t("relics.grow"),
          }),
        ),
      });
    }
  }
  sayings.push({
    bad: tooFew,
    // A warning keeps its one colour; only the plain sentence colours the item.
    text: itemText(
      t,
      "relics.sayStarstones",
      { have: inv.starstones },
      {
        starstones: tooFew ? t("relics.starstonesWord", { count: need }) : w.starstoneCount(need),
      },
    ),
  });

  return (
    <RailGrid narrow="above">
      <Stack spacing={CONTROLS.gap.section} sx={{ overflow: "auto", ...SCROLL_END, minWidth: 0 }}>
        <PlansCard all={all} running={runner.running} />
        <PerRankCard rows={rows} />
        <Card title={t("relics.sayings")}>
          <Stack spacing={CONTROLS.gap.wrap}>
            {sayings.map((s, i) =>
              s.bad ? (
                <Typography key={i} variant="warn">
                  {s.text}
                </Typography>
              ) : (
                <Typography key={i} variant="body">
                  {s.text}
                </Typography>
              ),
            )}
          </Stack>
        </Card>
      </Stack>
      <Box sx={{ overflow: "auto", ...SCROLL_END }}>
        <GrowEveryCard all={all} runner={runner} />
      </Box>
    </RailGrid>
  );
}

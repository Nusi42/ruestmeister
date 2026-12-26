/**
 * The Runs tab: one row per run, newest first, the run that plays on top;
 * and what the picked one did, in the same cards playing or ended — its
 * farm (with the pace and the stop rules while it plays), the team, what
 * dropped and the silver, what it used up, and what happened
 * (`docs/farm-spec.md`, "Runs").
 */
import { useMemo, useState, type ReactNode } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { Theme } from "@mui/material/styles";
import ArrowBackRounded from "@mui/icons-material/ArrowBackRounded";
import { grouped, signed } from "../arenaStats";
import {
  BinIcon,
  Card,
  Fact,
  FLEX_FILL,
  IconLabel,
  PANE_SX_CURSOR,
  PickMenuRow,
  SCROLL_COLUMN,
  StatusBadge,
  useConfirm,
  useListKeys,
  useNowMs,
  whenLabel,
  markName,
  nameMarks,
} from "../components";
import { useT, type I18nKey } from "../i18n";
import { GameIcon } from "../icons";
import { baseTypeId } from "../heroKind";
import { champIndex, type AccountData, type Tags } from "../optimizer/model";
import type { ArtFace } from "../rosterPicker";
import { useApp } from "../state";
import type { HeroOf } from "../teamFight";
import { CONTROLS, TABULAR } from "../theme";
import {
  CARD_SCROLL,
  LAST_CARD,
  RUN_COLUMN,
  RUN_COLUMNS,
  RUN_DETAIL_CONTAINER,
  WHOLE_CARD,
} from "./FarmCard";
import { LONG_LIST, RANK_UPS, RankFaces, ROWS, WrapFaces } from "./UsedUp";
import { thenRow } from "./lineWho";
import { GearLogDialog } from "./GearLogDialog";
import { GearOverview } from "./GearOverview";
import { chickenItem, usedItems } from "./gained";
import { byLevel, type GearRunLog } from "./gearLog";
import { ItemTimes } from "./ItemTimes";
import { usedUpIn, type ChampThen, type FarmRunFarm, type FarmRunRecord } from "./model";
import {
  ENDING,
  farmEndWords,
  FarmLog,
  LiveFarm,
  LevelBar,
  LiveTeam,
  playedWords,
  refillWords,
  WHY,
} from "./RunView";
import { useFarmRun, type FarmRunState } from "./run";
import { runPace } from "./pace";
import { SCROLLS } from "./scrolls";
import { farmRunRemove, keptRuns, useFarmGear, useFarmRuns } from "./store";

/** Adds up `n` per key. */
function sums<K>(rows: readonly [K, number][]): [K, number][] {
  const out = new Map<K, number>();
  for (const [k, n] of rows) out.set(k, (out.get(k) ?? 0) + n);
  return [...out];
}

/** Where the run's silver came from and went, biggest first; the battles are
 *  what no other line explains. Null when the silver did not read. */
export function silverLines(
  r: Pick<FarmRunRecord, "farms" | "silver">,
  /** A run that plays: the lines known so far, no battles line and no total. */
  partial = false,
): { label: I18nKey; silver: number }[] | null {
  const { start, end } = r.silver;
  if (!partial && (start == null || end == null)) return null;
  const spent = (k: FarmRunFarm["spent"][number]["k"]) =>
    r.farms.flatMap((f) => f.spent).reduce((n, s) => n + (s.k === k ? s.silver : 0), 0);
  const gear = (k: "silverSpent" | "silverEarned") => r.farms.reduce((n, f) => n + f.gear[k], 0);
  const known: { label: I18nKey; silver: number }[] = [
    { label: "farm.silver.sold", silver: gear("silverEarned") },
    { label: "farm.silver.upgrades", silver: -gear("silverSpent") },
    { label: "farm.silver.rankUps", silver: -spent("rankUp") },
    { label: "farm.silver.fed", silver: -spent("fed") },
    { label: "farm.silver.brews", silver: -spent("brewed") },
  ];
  if (start == null || end == null) return known.filter((x) => x.silver !== 0);
  const rest = end - start - known.reduce((n, x) => n + x.silver, 0);
  return [{ label: "farm.silver.battles" as const, silver: rest }, ...known].filter(
    (x) => x.silver !== 0,
  );
}

/** The run that plays, as its record will read once it ends. */
const liveRecord = (r: FarmRunState, nowMs: number): FarmRunRecord => ({
  id: r.id,
  startedMs: r.startedMs,
  endedMs: nowMs,
  ending: "done",
  why: null,
  farms: r.farms,
  silver: r.silver,
  items: r.items,
  champions: null,
  team: null,
  log: r.lines,
});

export function FarmHistory(props: {
  data: AccountData;
  heroOf: HeroOf;
  saveTags: (tags: Tags) => void;
  /** With no run yet: the next step, back to the farm. */
  onFarms?: () => void;
  /** A manual's picture: these runs and this gear, nothing read. */
  example?: { runs: FarmRunRecord[]; gear: GearRunLog };
}) {
  const t = useT();
  const confirm = useConfirm();
  const stored = useFarmRuns(props.example ? null : props.data.accountId);
  const nowMs = useNowMs();
  const days = useApp().config?.recorder.farm_history_keep_days;
  const [openId, setOpenId] = useState<string | null>(null);
  // Past the kept days a run is gone from the page at once; the store drops
  // it at its next write (`farmRunAdd`).
  const list = props.example?.runs ?? keptRuns(stored?.list ?? [], nowMs, days);
  // The run that plays is the list's top row, picked unless another is.
  const liveRun = useFarmRun().run;
  const live = liveRun && !liveRun.done ? liveRun : null;
  const livePicked = live != null && (openId == null || openId === "live");
  const open = list.find((r) => r.id === openId) ?? list[0] ?? null;
  const rowIds = [...(live ? ["live"] : []), ...list.map((r) => r.id)];
  const pickedId = livePicked ? "live" : (open?.id ?? null);
  /** Asks, then removes an ended run with its gear: the bin and Delete. */
  const removeRun = async (r: FarmRunRecord) => {
    if (
      await confirm({
        title: t("history.removeRunTitle"),
        detail: nameMarks(
          t("farm.histRemoveDetail", {
            name: markName(runName(r)),
            when: whenLabel(t, r.startedMs, nowMs).full,
          }),
        ),
        action: t("common.remove"),
      })
    )
      await farmRunRemove(props.data.accountId, r.id);
  };
  // The list walks by key; Delete asks about an ended run, never the live one.
  const keys = useListKeys(rowIds, pickedId, setOpenId, (id) => {
    const r = list.find((x) => x.id === id);
    if (r) void removeRun(r);
  });
  if (!open && !live)
    return (
      <Stack
        direction="row"
        useFlexGap
        sx={{ flexWrap: "wrap", alignItems: "center", gap: CONTROLS.gap.wrap }}
      >
        <Typography variant="hint">{t("farm.historyEmptyDetail")}</Typography>
        {props.onFarms && <Button onClick={props.onFarms}>{t("farm.historyToFarm")}</Button>}
      </Stack>
    );
  return (
    // The tab fills the window and never scrolls: the list gives way first,
    // down to five runs; the open run's columns take the rest.
    <Stack spacing={CONTROLS.gap.section} sx={{ ...FLEX_FILL, ...RUN_DETAIL_CONTAINER }}>
      <Stack
        {...keys}
        data-testid="farm-history"
        sx={{ ...LONG_LIST, ...PANE_SX_CURSOR, flexShrink: 1, minHeight: 0 }}
      >
        {live && (
          <PickMenuRow
            standalone
            title={live.farms.map((f) => f.name).join(", ")}
            detail={t("farm.historyDetail", {
              battles: grouped(runPace(live).played),
              energy: grouped(live.energy),
            })}
            status={<StatusBadge label={t("routine.stateLive")} color="primary" />}
            when={whenLabel(t, live.startedMs, nowMs).short}
            whenTip={whenLabel(t, live.startedMs, nowMs).full}
            // Its bin dimmed, not missing: the badge and time stay in the
            // other rows' columns.
            actions={[
              {
                icon: <BinIcon fontSize="small" />,
                label: t("history.removeNameFromHistory", {
                  name: live.farms.map((f) => markName(f.name)).join(", "),
                }),
                detail: t("farm.histRemoveLive"),
                disabled: true,
                destructive: true,
                onClick: () => {},
              },
            ]}
            selected={livePicked}
            onClick={() => setOpenId("live")}
          />
        )}
        {list.map((r) => {
          const when = whenLabel(t, r.startedMs, nowMs);
          const name = runName(r);
          return (
            <PickMenuRow
              key={r.id}
              standalone
              title={name}
              detail={t("farm.historyDetail", {
                battles: grouped(r.farms.reduce((n, f) => n + f.battles, 0)),
                energy: grouped(r.farms.reduce((n, f) => n + f.energy, 0)),
              })}
              status={
                <StatusBadge
                  label={t(ENDING[r.ending].key)}
                  color={ENDING[r.ending].color}
                  tip={r.why ? t(WHY[r.why]) : undefined}
                />
              }
              when={when.short}
              whenTip={when.full}
              actions={[
                {
                  icon: <BinIcon fontSize="small" />,
                  label: t("history.removeNameFromHistory", { name: markName(name) }),
                  destructive: true,
                  onClick: () => void removeRun(r),
                },
              ]}
              selected={!livePicked && open?.id === r.id}
              onClick={() => setOpenId(r.id)}
            />
          );
        })}
      </Stack>
      {livePicked ? (
        <Stack
          data-testid="farm-run"
          sx={{
            ...DETAIL_FILL,
            display: "flex",
            // It reaches into the page's gap for the scroll box it holds, as
            // an ended run's box does itself (`SCROLL_END`): the list
            // above keeps one height for both.
            "&&": { mb: "calc(-1 * var(--rm-end, 0px))" },
          }}
        >
          <Box
            data-testid="farm-history-run"
            data-cols={runCols(liveRecord(live, nowMs))}
            sx={{
              ...SCROLL_COLUMN,
              ...RUN_COLUMNS,
              flex: "1 1 0",
              minHeight: 0,
              "&&": { mb: 0 },
            }}
          >
            <RunDetail
              run={liveRecord(live, nowMs)}
              live={live}
              {...props}
              when={whenLabel(t, live.startedMs, nowMs).full}
            />
          </Box>
        </Stack>
      ) : (
        open && (
          <Box
            data-testid="farm-history-run"
            data-cols={runCols(open)}
            sx={{ ...SCROLL_COLUMN, ...RUN_COLUMNS, ...DETAIL_FILL }}
          >
            <RunDetail
              key={open.id}
              run={open}
              {...props}
              when={whenLabel(t, open.startedMs, nowMs).full}
            />
          </Box>
        )
      )}
    </Stack>
  );
}

/** The picked run's detail, playing or ended alike: it takes all the list
 *  leaves, and the list gives way to it down to its floor, so picking another
 *  run never moves the list's foot. Basis 0: its content never pushes the
 *  list below it. */
const DETAIL_FILL = {
  flex: "1 1 0",
  minHeight: (th: Theme) =>
    `calc(100% - ${CONTROLS.slots.farmHistoryMinH}px - ${th.spacing(CONTROLS.gap.section)})`,
} as const;

/** How many columns a run's detail draws: the third (Used, What happened)
 *  only for a run that used something or kept lines (`RunDetail`). */
const runCols = (run: FarmRunRecord) =>
  run.log?.length || run.farms.some((f) => f.spent.length) ? 3 : 2;

const runName = (r: FarmRunRecord) => r.farms.map((f) => f.name).join(", ");

function RunDetail(props: {
  run: FarmRunRecord;
  when: string;
  data: AccountData;
  heroOf: HeroOf;
  saveTags: (tags: Tags) => void;
  example?: { gear: GearRunLog };
  /** The run that plays; `run` is then its record so far (`liveRecord`). */
  live?: FarmRunState;
}) {
  const t = useT();
  const { run, data, heroOf, live } = props;
  const nowMs = useNowMs();
  const gear = useFarmGear(props.example ? null : data.accountId);
  const liveGear = live?.gear;
  const log = useMemo(
    () =>
      liveGear
        ? { run: run.id, items: liveGear }
        : (props.example?.gear ?? gear?.runs.find((r) => r.run === run.id) ?? null),
    [liveGear, run.id, props.example?.gear, gear],
  );
  const levels = useMemo(() => byLevel(log?.items ?? []), [log]);
  const [showGear, setShowGear] = useState(false);
  const byId = useMemo(() => champIndex(data.champions), [data.champions]);

  /** A champion as the run had them: their art and name come from their kind,
   *  since one used up is no longer on the account. */
  const face = (c: ChampThen): ArtFace => {
    const hero = heroOf(c.typeId) ?? heroOf(baseTypeId(c.typeId));
    return {
      typeId: c.typeId,
      name: hero?.name ?? null,
      rarity: hero?.rarity ?? null,
      ...(byId.has(c.id) && { id: c.id }),
    };
  };
  const faces = (list: readonly ChampThen[]) => (
    <WrapFaces
      faces={list.map(face)}
      infoOf={(i) => t("farm.histThen", { grade: list[i]!.grade, level: list[i]!.level })}
    />
  );
  /** The food as it was when eaten: stars and level then, not now. */
  const food = (list: readonly ChampThen[]) => (
    <RankFaces levels faces={list.map((c) => thenRow(c, heroOf))} cardOf={(c) => byId.has(c.id)} />
  );
  const who = (c: ChampThen, then: string) => (
    <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}>
      {faces([c])}
      <Typography variant="body">{then}</Typography>
    </Stack>
  );
  const from = (
    <IconLabel label={t("farm.confirmUsesUp")}>
      <ArrowBackRounded fontSize="small" color="action" />
    </IconLabel>
  );

  const spent = run.farms.flatMap((f) => f.spent);
  const scrolls = run.farms.flatMap((f) => f.scrolls);
  const used = usedUpIn(spent);
  const rankUps = spent.flatMap((s) => (s.k === "rankUp" ? [s] : []));
  const fed = spent.flatMap((s) => (s.k === "fed" ? [s] : []));
  const items = usedItems(spent);
  const byRank = sums(used.map((c): [number, number] => [c.grade, 1])).sort((a, b) => a[0] - b[0]);
  const silver = silverLines(run, live != null);
  const figure = (v: ReactNode) => (
    <Typography variant="body" sx={{ ...TABULAR, textAlign: "right" }}>
      {v}
    </Typography>
  );

  return (
    <>
      <Box sx={RUN_COLUMN}>
        {run.farms.map((f, i) => {
          const playing = live != null && live.at === i;
          return (
            <Card key={f.farmId} title={f.name} tip={playing ? t("farm.progressTip") : undefined}>
              <Stack spacing={CONTROLS.gap.wrap} data-testid="farm-history-farm">
                <Fact label={t("farm.histDid")} value={playedWords(t, [f])} />
                {playing ? (
                  <LiveFarm run={live} />
                ) : (
                  <>
                    <Fact label={t("farm.histEnded")} value={farmEndWords(t, f)} />
                    <Fact
                      label={t("farm.histSpent")}
                      value={t("farm.histSpentValue", { energy: grouped(f.energy) })}
                    />
                  </>
                )}
                {f.missing.length > 0 && (
                  <Fact
                    label={t("farm.histMissing")}
                    value={f.missing
                      .map((m) => t("farm.histMissingFood", { count: m.count, grade: m.grade }))
                      .join(", ")}
                  />
                )}
                <Fact label={t("farm.tookEnergy")} value={refillWords(t, [f])} />
              </Stack>
            </Card>
          );
        })}
        {!live && !!run.team?.length && (
          <Card title={t("farm.champsTitle")}>
            <Box
              sx={{ ...ROWS, gridTemplateColumns: "max-content minmax(0, 1fr)" }}
              data-testid="farm-history-team"
            >
              {run.team.map((c) => (
                <Box key={c.id} sx={{ display: "contents" }}>
                  {faces([c])}
                  <LevelBar at={c} />
                </Box>
              ))}
            </Box>
          </Card>
        )}
        {live && (
          <Box sx={WHOLE_CARD}>
            <Card fill title={t("farm.champsTitle")}>
              <LiveTeam run={live} data={data} heroOf={heroOf} />
            </Card>
          </Box>
        )}
      </Box>
      <Box sx={RUN_COLUMN}>
        <Box sx={LAST_CARD}>
          <Card fill title={t("farm.histDropped")} tip={t("farm.histDroppedTip")}>
            <Stack spacing={CONTROLS.gap.wrap} sx={CARD_SCROLL} data-testid="farm-history-farmed">
              {!!run.items?.length && (
                <Stack direction="row" sx={{ flexWrap: "wrap", gap: CONTROLS.gap.section }}>
                  {run.items.map((x) => (
                    <ItemTimes key={x.item} {...x} />
                  ))}
                </Stack>
              )}
              {!!run.champions?.length && faces(run.champions)}
              {scrolls.map((s, i) => (
                <Stack
                  key={i}
                  direction="row"
                  sx={{ alignItems: "center", gap: CONTROLS.gap.section }}
                  data-testid="farm-history-scrolls"
                >
                  {faces([s.hero])}
                  {SCROLLS.map(
                    ({ kind, name, icon }) =>
                      !!s.got[kind] && (
                        <ItemTimes
                          key={kind}
                          item={kind}
                          count={s.got[kind]}
                          icon={
                            <IconLabel label={t(name)}>
                              <Box
                                component="span"
                                role="img"
                                aria-label={t(name)}
                                sx={{ display: "inline-flex" }}
                              >
                                <GameIcon
                                  kind="item"
                                  id={icon}
                                  size={CONTROLS.itemIcon}
                                  fallback="◆"
                                />
                              </Box>
                            </IconLabel>
                          }
                        />
                      ),
                  )}
                </Stack>
              ))}
              {
                log && log.items.length > 0 ? (
                  <>
                    <Box
                      data-testid="farm-history-gear"
                      sx={{
                        ...ROWS,
                        gridTemplateColumns: "minmax(0, 1fr) max-content max-content",
                      }}
                    >
                      <Typography variant="label">{t("farm.gearLevel")}</Typography>
                      <Typography variant="label" sx={{ textAlign: "right" }}>
                        {t("farm.gearKept")}
                      </Typography>
                      <Typography variant="label" sx={{ textAlign: "right" }}>
                        {t("farm.gearSold")}
                      </Typography>
                      {levels.map((l) => (
                        <Box key={l.level} sx={{ display: "contents" }}>
                          <Typography variant="body" sx={TABULAR}>
                            {t("farm.upgradeTo.level", { level: l.level })}
                          </Typography>
                          {figure(grouped(l.kept))}
                          {figure(grouped(l.sold))}
                        </Box>
                      ))}
                    </Box>
                    <GearOverview
                      items={log.items}
                      lines={run.log ?? []}
                      data={data}
                      heroOf={heroOf}
                      empty={t("farm.histNothing")}
                    />
                    <Button onClick={() => setShowGear(true)}>{t("farm.gearShow")}</Button>
                  </>
                ) : null /* No gear, no line: many farms drop none. */
              }
              {/* A run that plays shows no silver until it has some;
                  an ended one always has its total. */}
              {live && !silver?.length ? null : (
                <Typography variant="label">{t("farm.histSilver")}</Typography>
              )}
              {live && !silver?.length ? null : silver ? (
                <Box
                  sx={{ ...ROWS, gridTemplateColumns: "minmax(0, 1fr) max-content" }}
                  data-testid="farm-history-silver"
                >
                  {silver.map((x) => (
                    <Box key={x.label} sx={{ display: "contents" }}>
                      <Typography variant="body">{t(x.label)}</Typography>
                      {figure(signed(x.silver))}
                    </Box>
                  ))}
                  {!live && (
                    <>
                      <Typography variant="label">{t("farm.silver.total")}</Typography>
                      {figure(signed(run.silver.end! - run.silver.start!))}
                      <Typography variant="label">{t("farm.silver.held")}</Typography>
                      {figure(grouped(run.silver.end!))}
                    </>
                  )}
                </Box>
              ) : (
                <Typography variant="hint">{t("farm.histSilverUnread")}</Typography>
              )}
            </Stack>
          </Card>
        </Box>
      </Box>
      <Box sx={RUN_COLUMN}>
        {/* Only a run that used something: a farm
            without food leaves no card saying "Nobody". */}
        {(items.length > 0 || byRank.length > 0 || rankUps.length > 0 || fed.length > 0) && (
          <Card title={t("farm.histUsed")}>
            {/* Its whole height: the column scrolls, not the card too. */}
            <Stack spacing={CONTROLS.gap.toolbar} data-testid="farm-history-champions">
              {items.length > 0 && (
                <Stack
                  direction="row"
                  data-testid="farm-history-items"
                  sx={{ flexWrap: "wrap", gap: CONTROLS.gap.section }}
                >
                  {items.map((x) => (
                    <ItemTimes key={x.item} {...x} />
                  ))}
                </Stack>
              )}
              {/* No "Nobody" line: the card shows only when something was
                  used, so an empty rank list beside brews says nothing. */}
              {byRank.length > 0 && (
                <Typography variant="body">
                  {byRank
                    .map(([grade, count]) => t("farm.histByRank", { grade, count: grouped(count) }))
                    .join(", ")}
                </Typography>
              )}
              {rankUps.length > 0 && (
                <>
                  <Typography variant="label">{t("farm.histRankUps")}</Typography>
                  <Box sx={RANK_UPS}>
                    {rankUps.map((s, i) => (
                      <Box key={i} sx={{ display: "contents" }}>
                        {who(s.hero, t("farm.confirmRankUpMid", { grade: s.toGrade }))}
                        {from}
                        <Stack
                          direction="row"
                          sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar, minWidth: 0 }}
                        >
                          {food(s.food)}
                          {s.chickens > 0 && (
                            <ItemTimes item={chickenItem(s.hero.grade)} count={s.chickens} />
                          )}
                        </Stack>
                      </Box>
                    ))}
                  </Box>
                </>
              )}
              {fed.length > 0 && (
                <>
                  <Typography variant="label">{t("farm.histFed")}</Typography>
                  <Box sx={RANK_UPS}>
                    {fed.map((s, i) => (
                      <Box key={i} sx={{ display: "contents" }}>
                        {who(
                          s.hero,
                          t("farm.histThen", { grade: s.hero.grade, level: s.hero.level }),
                        )}
                        {from}
                        {food(s.food)}
                      </Box>
                    ))}
                  </Box>
                </>
              )}
            </Stack>
          </Card>
        )}
        {/* An old record that kept no lines leaves no card saying "Nothing". */}
        {run.log?.length ? (
          // Two scrollbars under Used.
          <Box sx={WHOLE_CARD}>
            <Card fill title={t("farm.happenedTitle")} tip={t("farm.histHappenedTip")}>
              <Box sx={CARD_SCROLL}>
                <FarmLog
                  lines={run.log}
                  farms={run.farms}
                  gear={log?.items ?? null}
                  data={data}
                  heroOf={heroOf}
                  nowMs={nowMs}
                />
              </Box>
            </Card>
          </Box>
        ) : null}
      </Box>
      {showGear && log && (
        <GearLogDialog
          log={log}
          lead={`${run.farms.map((f) => f.name).join(", ")} · ${props.when}`}
          data={data}
          heroOf={heroOf}
          saveTags={props.saveTags}
          onClose={() => setShowGear(false)}
        />
      )}
    </>
  );
}

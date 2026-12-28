// The FIGHT-RULES board — the team editor's third face (the rules are the
// TEAM's own, unnamed) — with two fixed lanes.
// DURING the fight (checked after every turn of ours) a satisfied rule gives
// up; AT THE END (the result screen) it retries, accepts or stops the queue.
// Rules are ordered and the first satisfied one acts. The preview walks a
// recording with its whole timeline, so "dead · ever" and the wall clock
// read as they would have in that fight — red = would act on this turn,
// amber = would act if the fight ended here.
//
// What the game side still lacks (BACKLOG B2b/B3): driving the per-mode
// finish dialogs, the Chimera trial panel read, and the outcome. Rules can
// be authored and backtested now.

import { usePlanT } from "./champTile";
import { useMemo, useState, type ReactNode } from "react";
import { useArrivals } from "./arrival";
import { DndContext, type DragEndEvent } from "@dnd-kit/core";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import SearchOffRounded from "@mui/icons-material/SearchOffRounded";
import {
  ChoiceChip,
  DragGrip,
  DropGap,
  Keyword,
  NotedHead,
  RowBin,
  RowMore,
  ROW_REST,
  useRowButtons,
  TruthDot,
  verdictKey,
  type Choice,
} from "./choiceChip";
import { clipPut, clipRuleLane, clipTake, useClipKind } from "./clipboard";
import {
  Card,
  MenuRow,
  moveRows,
  RowMenu,
  rowMenuProps,
  type MenuAt,
  FILL_HEIGHT,
  FLEX_FILL,
  FRAMED,
  TruncatedText,
  boardRowKey,
  Explainer,
  useEditLock,
  MeasuredHover,
  DropBin,
  DragGhost,
  ClearAllButton,
  StatusMark,
  SCROLL_END,
} from "./components";
import {
  GroupChips,
  OffSwitch,
  dropTerm,
  groupTip,
  strandedIn,
  type CondCtx,
  type TermDrag,
  type TermGapDrop,
} from "./condChips";
import { CopyFromTeamChip, type CopySources } from "./copyFromTeam";
import { FallRow, fallsDown, RestMark, SpineMark } from "./fall";
import { type BIN_DROP, BOARD_AUTOSCROLL, boardCollision, lockedSensors, useBoardDnd } from "./dnd";
import { seenEffects, type useFightPreview } from "./fightPreview";
import { type I18nKey, type TranslateFn } from "./i18n";
import { type NamedCast } from "./namedChampPick";
import type { PlaceCost } from "./api";
import { usePlaceCost } from "./runConsole";
import { useApp } from "./state";
import { uid } from "./model";
import { CONTROLS, ROW_REVEAL_CLASS, PALETTE_VAR, withAlpha } from "./theme";
import {
  FIGHT_ACTION_LABEL,
  LANE_ACTIONS,
  STANDARD_KIT_SLOTS,
  adoptNamed,
  evaluateRules,
  refsIn,
  termAlone,
  freshGroupIds,
  withNote,
  withOff,
  gapToIndex,
  metricLabel,
  newFightRule,
  atEndSpeaks,
  atEndVerdict,
  NO_SWITCHES,
  ruleCondText,
  rulesSummary,
  type AtEndVerdict,
  type FightAction,
  type FightRule,
  type BattleRules,
  type EvalInput,
  type NamedCond,
  type RuleLane,
  type TeamBattle,
  type RulesTrace,
  type RetryBudget,
  type RetryThen,
  rulesIds,
  ruleNumbers,
  hasGoalRules,
  removeTerm,
  ruleRetries,
} from "./plans";
import { MenuIcon } from "./menuIcons";
import { saveTemplateRow, useTemplateSaver } from "./condTemplateUi";

/** Marks a rule block's head row (keyword, verdict, bin). */
const RULE_HEAD = "rule-head";

/** A lane's head: its name, then the hint. In
 *  a narrow card the hint drops under the name rather than squeezing a
 *  two-word name onto two lines. */
const LANE_HEAD_SX = {
  alignItems: "baseline",
  gap: CONTROLS.gap.toolbar,
  flexWrap: "wrap",
  rowGap: 0,
} as const;
const LANE_TITLE_SX = { whiteSpace: "nowrap" };

type DragData = { kind: "rule"; lane: RuleLane; id: string } | TermDrag;
/** `bin`: the drop-to-delete bar (`DropBin`) — a rule or a condition let go
 *  there goes, as its menu's Delete takes it. */
type DropData = { zone: "gap"; lane: RuleLane; index: number } | TermGapDrop | typeof BIN_DROP;

/** A module-level table holds catalog KEYS; the row translates them where it
 *  renders. `add` and `group` are whole labels per lane, never "Add a rule "
 *  with a lane name appended — clause order is the language's own call. */
const LANE_TITLE: Record<
  RuleLane,
  { title: I18nKey; hint: I18nKey; add: I18nKey; group: I18nKey }
> = {
  during: {
    title: "rules.lane.duringTitle",
    hint: "rules.lane.duringHint",
    add: "rules.lane.addDuring",
    group: "rules.row.duringGroup",
  },
  atEnd: {
    title: "rules.lane.atEndTitle",
    hint: "rules.lane.atEndHint",
    add: "rules.lane.addAtEnd",
    group: "rules.row.atEndGroup",
  },
};

/** Catalog KEYS for what happens once the retry budget is spent. */
const RETRY_THEN_LABEL: Record<RetryThen, I18nKey> = {
  accept: "rules.retry.acceptMid",
  stopQueue: "rules.retry.stopQueueMid",
};

/** Both lanes judged against the shown turn; null = no turn is shown. */
export type RulesTraces = { during: RulesTrace; atEnd: RulesTrace };

/** The TAB's, handed to the face: the Battle goal switch says the verdict while the
 *  skill priorities are on screen, so it is judged once, above both. */
export function useRulesTraces(
  rules: BattleRules,
  input: EvalInput | null,
  named: readonly NamedCond[],
): RulesTraces | null {
  return useMemo(
    () =>
      input
        ? {
            during: evaluateRules(rules.during, input, named),
            atEnd: evaluateRules(rules.atEnd, input, named),
          }
        : null,
    [rules, input, named],
  );
}

/** What the battle goal would do on the shown turn. `color` is the answer's own
 *  (`actionTone`): the result screen's word is what decides. */
export type RulesVerdict = { tone: "error" | "warning"; text: string; color: string };

export function rulesVerdict(
  t: TranslateFn,
  traces: RulesTraces | null,
  rules: BattleRules,
  named: readonly NamedCond[],
): RulesVerdict | null {
  if (!traces) return null;
  // GIVEN UP: the give-up is only the way to the result screen, whose answer
  // decides — so that answer leads, judged as the run
  // judges a give-up, a battle lost. The rule that gave up is the hover's.
  if (traces.during.fired) {
    const atEnd = traces.atEnd.fired;
    const action = atEndVerdict(rules, atEnd, false) ?? "retry";
    const word = t(FIGHT_ACTION_LABEL[action]);
    return {
      tone: "error",
      color: actionTone(action),
      text: atEnd
        ? t("rules.verdict.givenUpRule", { action: word, cond: ruleCondText(t, atEnd, named) })
        : t("rules.verdict.givenUpOtherwise", { action: word }),
    };
  }
  if (traces.atEnd.fired)
    return {
      tone: "warning",
      color: actionTone(traces.atEnd.fired.action.a),
      text: t("rules.verdict.atEnd", {
        action: t(FIGHT_ACTION_LABEL[traces.atEnd.fired.action.a]),
        cond: ruleCondText(t, traces.atEnd.fired, named),
      }),
    };
  // No rule would act: nothing is said.
  return null;
}

/** The verdict as a dot: the colour says it, the sentence waits in the hover. */
export function VerdictDot({ verdict }: { verdict: RulesVerdict }) {
  return <TruthDot value={verdict.tone === "error" ? "fire" : null} tip={verdict.text} />;
}

/** "Copy the battle goal from another team" — with the named conditions its rules
 *  use, so it decides here as it did there (`adoptNamed`). */
export function RulesCopyChip({
  rules,
  named,
  teamId,
  sources,
  onChange,
}: {
  rules: BattleRules;
  named: readonly NamedCond[];
  /** The team being edited — excluded from the copy sources. */
  teamId: string;
  sources: CopySources;
  onChange: (patch: Pick<TeamBattle, "battleGoal" | "named">) => void;
}) {
  const t = usePlanT();
  return (
    <CopyFromTeamChip
      sources={sources}
      selfId={teamId}
      chipLabel={t("rules.copy.chip")}
      chipAria={t("rules.copy.chipAria")}
      confirmTitle={t("rules.copy.confirmTitle")}
      hasContent={(l) => hasGoalRules(l.battleGoal)}
      detail={(l) => rulesSummary(t, l.battleGoal, l.named, 1)}
      targetNonEmpty={hasGoalRules(rules)}
      onCopy={(src) => {
        const lanes = [...src.battleGoal.during, ...src.battleGoal.atEnd];
        const used = new Set(lanes.flatMap((r) => [...refsIn(r.cond)]));
        const { named: next, remap } = adoptNamed(named, src.named, used);
        const copy = (r: FightRule): FightRule => ({ ...r, cond: remap(r.cond) });
        const s = structuredClone(src.battleGoal);
        onChange({
          battleGoal: { ...s, during: s.during.map(copy), atEnd: s.atEnd.map(copy) },
          named: next,
        });
      }}
      tip={t("rules.copy.tip")}
    />
  );
}

/** The team editor's "Fight rules" face — edits `team.battleGoal`. */
export function RulesFace({
  scope,
  rules,
  onChange,
  pv,
  traces,
  cast,
  named = [],
  help,
  camera,
}: {
  /** The card head's "?" — the host's, which holds the team the manual
   *  casts. */
  help?: ReactNode;
  /** The host's camera for the two plan cards, where the Skill priorities
   *  card has its own. */
  camera?: ReactNode;
  /** Whose battle goal this is (the team's id): another team's battle goal on screen is
   *  not an edit, and nothing arrives with it (`useArrivals`). */
  scope: string;
  rules: BattleRules;
  onChange: (r: BattleRules) => void;
  /** The team and where it fights — whom a rule can name. */
  cast: NamedCast;
  /** The team's named conditions — what a named line in a rule says. They
   *  are written on the plan's face. */
  named?: readonly NamedCond[];
  /** The tab's fight preview (see `PlanFace`). */
  pv: ReturnType<typeof useFightPreview>;
  /** The lanes judged against the shown turn (`useRulesTraces`). */
  traces: RulesTraces | null;
}) {
  const t = usePlanT();
  // A locked team (`EditLock`): nothing on the board can be picked up.
  const locked = useEditLock() != null;
  const rowButtons = useRowButtons();
  const set = (patch: Partial<BattleRules>) => onChange({ ...rules, ...patch });
  const setLane = (lane: RuleLane, list: FightRule[]) => set({ [lane]: list });
  // The source row is the tab's (one Preview for the skill priorities and the battle goal);
  // this face only needs what it evaluates the rules against.
  const { input } = pv;
  const verdict = rulesVerdict(t, traces, rules, named);
  // What an edit added opens where it lands and lights, as on the plan.
  const ids = useMemo(() => rulesIds(rules), [rules]);
  useArrivals(scope, ids);
  const ruleNo = useMemo(() => ruleNumbers(rules), [rules]);
  // What a retry, an accept and a stop cost here: when the place charges is
  // static data, and Super Raid does not change it.
  const { online } = useApp();
  const cost = usePlaceCost(
    cast.place ? { place: cast.place, switches: NO_SWITCHES } : null,
    !online,
  );
  // A win-only price whose energy goes at every start (Iron Twins): a
  // retry is not free.
  const costNote = cost
    ? cost.spent.length
      ? "rules.retry.noteWinSpent"
      : RETRY_COST_NOTE[cost.charged]
    : null;

  // The line, group or whole rule condition being kept as a template, while
  // its name is asked.
  const templateSaver = useTemplateSaver(named);

  // ---- drag ----
  const [dragging, setDragging] = useState<DragData | null>(null);
  // Why the last drop went nowhere; the next drag takes it away.
  const [refusal, setRefusal] = useState<string | null>(null);
  const sensors = useBoardDnd();
  const onDragEnd = (e: DragEndEvent) => {
    setDragging(null);
    const drag = e.active.data.current as DragData | undefined;
    const drop = e.over?.data.current as DropData | undefined;
    if (!drag || !drop) return;
    if (drop.zone === "bin") {
      if (drag.kind === "rule") {
        setLane(
          drag.lane,
          rules[drag.lane].filter((r) => r.id !== drag.id),
        );
        return;
      }
      // A condition: out of whichever rule's IF holds it; its rail settles.
      const land = (list: FightRule[]) =>
        list.map((r) => {
          if (r.cond.id !== drag.rootId) return r;
          const rest = removeTerm(r.cond, drag.id);
          return rest ? { ...r, cond: rest } : r;
        });
      set({ during: land(rules.during), atEnd: land(rules.atEnd) });
      return;
    }
    if (drag.kind === "rule" && drop.zone === "gap" && drop.lane === drag.lane) {
      const list = rules[drag.lane];
      const from = list.findIndex((r) => r.id === drag.id);
      if (from < 0) return;
      const without = list.filter((r) => r.id !== drag.id);
      const at = Math.max(0, Math.min(gapToIndex(from, drop.index), without.length));
      if (at === from) return;
      setLane(drag.lane, [...without.slice(0, at), list[from], ...without.slice(at)]);
      return;
    }
    // A condition term — a condition or a whole group — dropped on a gap of
    // a rail of ANY rule's IF, in either lane.
    if (drag.kind === "term" && drop.zone === "termGap") {
      const all = [...rules.during, ...rules.atEnd];
      const term = all.map((r) => termAlone(r.cond, drag.id)).find((x) => x != null);
      const lane: RuleLane = rules.during.some((r) => r.cond.id === drop.rootId)
        ? "during"
        : "atEnd";
      // The lanes do not speak the same language (the outcome is only known
      // at the end): a term the lane has no words for stays where it was,
      // and the card says why.
      const stranded = term ? strandedIn(t, term, lane, STANDARD_KIT_SLOTS) : null;
      if (stranded) {
        setRefusal(
          t(lane === "during" ? "rules.drop.notDuring" : "rules.drop.notAtEnd", {
            metric: metricLabel(t, stranded.metric, true),
          }),
        );
        return;
      }
      const moved = dropTerm(
        all.map((r) => r.cond),
        drag,
        drop,
      );
      if (!moved) return;
      const land = (list: FightRule[]) =>
        list.map((r) => ({ ...r, cond: moved.get(r.cond.id) ?? r.cond }));
      set({ during: land(rules.during), atEnd: land(rules.atEnd) });
    }
  };

  // Whether the clock shows is its own whole caption, not a tail appended.
  return (
    <DndContext
      sensors={lockedSensors(sensors, locked)}
      collisionDetection={boardCollision}
      autoScroll={BOARD_AUTOSCROLL}
      onDragStart={(e) => {
        setRefusal(null);
        setDragging((e.active.data.current as DragData) ?? null);
      }}
      onDragEnd={onDragEnd}
      onDragCancel={() => setDragging(null)}
    >
      {/* As tall as the tab has room, like the Moves card beside it: the
          rules scroll inside the card, its head stays put. */}
      <Stack spacing={CONTROLS.gap.section} sx={FILL_HEIGHT}>
        <Box
          // The card is as tall as its rules,
          // up to the room the tab has — no blank band under a short goal.
          sx={{ flex: "0 1 auto", minHeight: 0, display: "flex", flexDirection: "column" }}
          {...rowButtons.attrs}
          data-shot="plan-battleGoal"
        >
          <Card
            title={t("rules.card.title")}
            plain
            fill
            // In the title row's own reserved height, so neither moves a rule:
            // why the last drop went nowhere, else what the rules would do on
            // the shown turn — said only when one WOULD act.
            badge={
              <Stack
                direction="row"
                sx={{ flex: 1, minWidth: 0, alignItems: "center", gap: CONTROLS.gap.toolbar }}
              >
                {refusal ? (
                  <MeasuredHover label={refusal}>
                    {(ref) => (
                      <Typography
                        ref={ref}
                        variant="warn"
                        role="alert"
                        noWrap
                        sx={{ minWidth: 0, ml: CONTROLS.gap.toolbar }}
                      >
                        {refusal}
                      </Typography>
                    )}
                  </MeasuredHover>
                ) : (
                  verdict && (
                    <Stack
                      direction="row"
                      data-testid="battle-goal-verdict"
                      sx={{
                        alignItems: "center",
                        gap: CONTROLS.gap.toolbar,
                        minWidth: 0,
                        ml: CONTROLS.gap.toolbar,
                      }}
                    >
                      <TruthDot value={verdict.tone === "error" ? "fire" : null} />
                      {/* One line, whatever the rule says: the whole of it is its hover. */}
                      <TruncatedText
                        variant="heading"
                        text={verdict.text}
                        sx={{ minWidth: 0, color: verdict.color }}
                      />
                    </Stack>
                  )
                )}
                <Box sx={{ flex: 1 }} />
                {camera}
                {rowButtons.button}
                {rowButtons.menu}
                <ClearAllButton
                  label={t("rules.clear.label")}
                  empty={hasGoalRules(rules) ? undefined : t("rules.clear.empty")}
                  confirmTitle={t("rules.clear.confirmTitle")}
                  confirmDetail={t("rules.clear.confirmDetail", {
                    otherwise: t("rules.lane.otherwise"),
                  })}
                  onClear={() => set({ during: [], atEnd: [] })}
                />
                {help}
              </Stack>
            }
          >
            <Stack
              spacing={CONTROLS.gap.section}
              sx={{
                ...FLEX_FILL,
                overflowY: "auto",
                scrollbarGutter: "stable",
                ...SCROLL_END,
              }}
            >
              {(["during", "atEnd"] as const).map((lane) => (
                <LaneView
                  key={lane}
                  lane={lane}
                  list={rules[lane]}
                  numbers={ruleNo}
                  trace={traces?.[lane] ?? null}
                  ctx={{
                    lane,
                    // A rule names an ENEMY whose kit is unknown when it is
                    // written, so the slots are the standard four rather than
                    // one champion's real count — enough to say "the boss's A3
                    // is ready", which is what these lanes are for. Zero here
                    // suppressed the kit metrics entirely.
                    skillSlots: STANDARD_KIT_SLOTS,
                    input,
                    cast,
                    effectKinds: seenEffects(input),
                    trace: traces?.[lane] ?? null,
                    // No board of units stands on this face, so none is dragged.
                    unitDrag: false,
                    termDrag: dragging?.kind === "term" ? dragging : null,
                    named: { list: named, onTemplate: templateSaver.open },
                  }}
                  dragging={dragging}
                  onChange={(list) => setLane(lane, list)}
                  footer={
                    lane === "atEnd" && (
                      <AtEndOtherwise
                        list={rules.atEnd}
                        otherwise={rules.otherwise}
                        onPick={(otherwise) => set({ otherwise })}
                      />
                    )
                  }
                />
              ))}
              <RetryRow
                retry={rules.retry}
                onChange={(retry) => set({ retry })}
                costNote={costNote}
              />
            </Stack>
          </Card>
        </Box>
      </Stack>
      <DropBin label={t("common.dropDelete")} takes={() => true} />
      {templateSaver.dialog}
      <DragGhost
        label={() => (dragging?.kind === "term" ? dragging.label : t("rules.drag.ghost"))}
      />
    </DndContext>
  );
}

/** The retry budget under the two lanes: how many, and what comes after. */
export function RetryRow({
  retry,
  onChange,
  costNote,
}: {
  retry: RetryBudget;
  onChange: (retry: RetryBudget) => void;
  /** What a retry costs at the team's place; null = not known. */
  costNote: I18nKey | null;
}) {
  const t = usePlanT();
  return (
    <Stack
      direction="row"
      sx={{
        alignItems: "center",
        gap: CONTROLS.gap.wrap,
        flexWrap: "wrap",
        p: CONTROLS.pad.dense,
        ...FRAMED,
        borderStyle: "dashed",
      }}
    >
      <Typography variant="note">{t("rules.retry.lead")}</Typography>
      <ChoiceChip
        ariaLabel={t("rules.retry.aria")}
        label={retry.max == null ? "∞" : String(retry.max)}
        mono
        options={[
          { key: "inf", label: "∞" },
          ...[0, 1, 2, 3, 5, 10].map((n) => ({ key: String(n), label: String(n) })),
        ]}
        value={retry.max == null ? "inf" : String(retry.max)}
        onPick={(k) => onChange({ ...retry, max: k === "inf" ? null : Number(k) })}
      />
      <Typography variant="note">{t("rules.retry.afterMid")}</Typography>
      <ChoiceChip
        ariaLabel={t("rules.retry.thenAria")}
        label={t(RETRY_THEN_LABEL[retry.then])}
        options={(Object.keys(RETRY_THEN_LABEL) as RetryThen[]).map((k) => ({
          key: k,
          label: t(RETRY_THEN_LABEL[k]),
        }))}
        value={retry.then}
        onPick={(k) => onChange({ ...retry, then: k as RetryThen })}
      />
      {costNote && <Typography variant="hint">{t(costNote)}</Typography>}
    </Stack>
  );
}

// ---------------------------------- lanes ------------------------------------

export function LaneView({
  lane,
  list,
  trace,
  ctx,
  dragging,
  onChange,
  numbers,
  footer,
}: {
  lane: RuleLane;
  list: FightRule[];
  trace: RulesTrace | null;
  ctx: CondCtx;
  dragging: DragData | null;
  onChange: (list: FightRule[]) => void;
  /** Every rule's number in the battle goal (`ruleNumbers`). */
  numbers?: ReadonlyMap<string, number>;
  /** Drawn under the lane's + rule — the at-end lane's Otherwise, which
   *  reads after every rule, the ones still to be added included. */
  footer?: React.ReactNode;
}) {
  const t = usePlanT();
  const lock = useEditLock();
  const showGaps = dragging?.kind === "rule" && dragging.lane === lane;
  const replace = (id: string, next: FightRule | null) =>
    onChange(
      next === null ? list.filter((r) => r.id !== id) : list.map((r) => (r.id === id ? next : r)),
    );
  const move = (id: string, dir: -1 | 1) => {
    const i = list.findIndex((r) => r.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    const next = [...list];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  // THE FALL (`fall.tsx`), as down the plan's skill priorities: the lane is read top
  // down until one rule acts, and on the shown turn its spine is lit that far.
  const actsAt = (i: number) => trace?.fired?.id === list[i].id;
  const falls = fallsDown(list.length, trace != null, actsAt);
  return (
    <Stack spacing={CONTROLS.gap.wrap}>
      <Stack direction="row" sx={LANE_HEAD_SX}>
        <Typography variant="caps" sx={LANE_TITLE_SX}>
          {t(LANE_TITLE[lane].title)}
        </Typography>
        <Typography variant="hint">{t(LANE_TITLE[lane].hint)}</Typography>
      </Stack>
      {list.length > 0 && (
        <Stack spacing={CONTROLS.plans.spine.gap}>
          {list.map((rule, i) => (
            <FallRow
              key={rule.id}
              fall={falls[i]}
              markY={CONTROLS.plans.spine.ifY}
              k={i}
              count={list.length}
              arrive={rule.id}
            >
              {showGaps && <Gap lane={lane} index={i} />}
              <RuleRow
                rule={rule}
                lane={lane}
                fired={actsAt(i)}
                truth={trace?.truth.get(rule.id)}
                ctx={ctx}
                ghost={dragging?.kind === "rule" && dragging.id === rule.id}
                onChange={(r) => replace(rule.id, r)}
                // `all` is the app's gesture for every sibling: the lane's rules.
                onSwitch={(all) =>
                  onChange(list.map((r) => (all || r.id === rule.id ? withOff(r, !rule.off) : r)))
                }
                onMove={(dir) => move(rule.id, dir)}
                onAddBelow={() =>
                  onChange([...list.slice(0, i + 1), newFightRule(lane), ...list.slice(i + 1)])
                }
                first={i === 0}
                last={i === list.length - 1}
                number={numbers?.get(rule.id)}
                onPasteAt={(below, r) =>
                  onChange([...list.slice(0, i + below), r, ...list.slice(i + below)])
                }
              />
            </FallRow>
          ))}
        </Stack>
      )}
      {showGaps ? (
        <Gap lane={lane} index={list.length} tail />
      ) : (
        <Explainer wrap tip={lock}>
          <Button
            variant="text"
            sx={{ alignSelf: "flex-start" }}
            aria-label={t(LANE_TITLE[lane].add)}
            disabled={lock != null}
            onClick={() => onChange([...list, newFightRule(lane)])}
          >
            {t("rules.lane.addRule")}
          </Button>
        </Explainer>
      )}
      {footer}
    </Stack>
  );
}

/** The colour an answer is drawn in, on a rule and on the Otherwise alike —
 *  and on the battle goal's verdict and a play-ahead's closing row. */
export function actionTone(a: FightAction["a"]): string {
  return a === "giveUp"
    ? "error.main"
    : a === "retry"
      ? "warning.main"
      : a === "accept"
        ? "success.main"
        : "text.secondary";
}

/** WHAT HAPPENS TO A BATTLE NO RULE MATCHED, said on the card: it decides as
 *  much as any rule above it, and unsaid it was a trap — a lane with only a
 *  retry rule read "won or lost" for everything else.
 *  Once the lane has a rule it is the user's pick (a
 *  fixed accept turned "90 bn or more → stop" into "accept anything less").
 *  The words follow `atEndVerdict` (src/plans.ts), the one that decides.
 *  No `onPick` = read only (the manual's examples). */
export function AtEndOtherwise({
  list,
  otherwise,
  onPick,
}: {
  list: FightRule[];
  otherwise: AtEndVerdict;
  onPick?: (v: AtEndVerdict) => void;
}) {
  const t = usePlanT();
  // The SAME test the decision itself makes (`atEndSpeaks`, src/plans.ts):
  // the card may never promise something other than what the lane does.
  if (!atEndSpeaks(list))
    return (
      <Stack direction="row" sx={LANE_HEAD_SX}>
        <Typography variant="caps">{t("rules.lane.otherwiseWon")}</Typography>
        <Typography variant="hint">{t("rules.lane.otherwiseWonHint")}</Typography>
      </Stack>
    );
  const word = (
    <Box component="span" sx={{ color: actionTone(otherwise), fontWeight: 600 }}>
      {t(FIGHT_ACTION_LABEL[otherwise])}
    </Box>
  );
  return (
    <Stack
      direction="row"
      sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar, flexWrap: "wrap" }}
    >
      <Typography variant="caps">{t("rules.lane.otherwise")}</Typography>
      <Typography variant="note">{t("rules.row.arrow")}</Typography>
      {onPick ? (
        <ChoiceChip
          ariaLabel={t("rules.lane.otherwiseAria")}
          label={word}
          options={LANE_ACTIONS.atEnd.map((a) => ({ key: a, label: t(FIGHT_ACTION_LABEL[a]) }))}
          value={otherwise}
          onPick={(k) => onPick(k as AtEndVerdict)}
        />
      ) : (
        <Typography variant="note">{word}</Typography>
      )}
      <Typography variant="hint">{t("rules.lane.otherwiseHint")}</Typography>
    </Stack>
  );
}

/** What the retry budget costs at the team's place, by WHEN the place
 *  charges (`PlaceCost.charged`, docs/battle-runs.md). A place whose price
 *  is not read says nothing rather than guess. */
const RETRY_COST_NOTE: Record<PlaceCost["charged"], I18nKey> = {
  start: "rules.retry.noteStart",
  win: "rules.retry.noteWin",
  accept: "rules.retry.noteAccept",
  finish: "rules.retry.noteFinish",
};

/** The drop band between two rules — the shared band (`DropGap`) carrying
 *  this board's droppable id and payload. */
function Gap({ lane, index, tail = false }: { lane: RuleLane; index: number; tail?: boolean }) {
  return (
    <DropGap
      id={`gap:${lane}:${index}`}
      data={{ zone: "gap", lane, index } satisfies DropData}
      tail={tail}
    />
  );
}

function RuleRow({
  rule,
  lane,
  fired,
  truth,
  ctx,
  ghost,
  onChange,
  onSwitch,
  onMove,
  onAddBelow,
  onPasteAt,
  first,
  last,
  number,
}: {
  rule: FightRule;
  lane: RuleLane;
  fired: boolean;
  truth: boolean | null | undefined;
  ctx: CondCtx;
  ghost: boolean;
  onChange: (r: FightRule | null) => void;
  /** Off or back on — the whole rule; `all` = every rule of its lane. */
  onSwitch: (all: boolean) => void;
  onMove: (dir: -1 | 1) => void;
  onAddBelow: () => void;
  /** Puts `r` above this rule (0) or below it (1). */
  onPasteAt: (below: 0 | 1, r: FightRule) => void;
  /** The lane's first and last rule cannot move further that way. */
  first: boolean;
  last: boolean;
  /** The rule's place in the battle goal (`ruleNumbers`), shown in its grip. */
  number?: number;
}) {
  // Re-renders on a store's tick, then reads that store directly: the
  // React Compiler would cache the read (stale paste, hold, Drive label).
  "use no memo";
  const t = usePlanT();
  const actions: Choice[] = LANE_ACTIONS[lane].map((a) => ({
    key: a,
    label: t(FIGHT_ACTION_LABEL[a]),
  }));
  const tone = actionTone(rule.action.a);
  // ---- clipboard: typed by LANE — a during-rule only pastes among during
  // rules (its give-up action is not legal at the end, and vice versa).
  const clip = useClipKind();
  const clipLane = clip === "fightRule" ? clipRuleLane() : null;
  const crossLane = clipLane != null && clipLane !== lane;
  const [menu, setMenu] = useState<MenuAt | null>(null);
  /** The rule says "no search" and can still act on it (`quietRule`). */
  const quiet = rule.noSearch === true && ruleRetries(rule);
  const copy = () => clipPut({ kind: "fightRule", lane, rule });
  const cut = () => {
    copy();
    onChange(null);
  };
  const pasteAt = (below: 0 | 1) => () => {
    const item = clipTake();
    if (item?.kind === "fightRule" && item.lane === lane) onPasteAt(below, item.rule);
  };
  const paste = pasteAt(1);
  /** One more of this rule, right below it — fresh ids (unique within the
   *  lane) and the clipboard untouched, exactly what `clipTake` hands a
   *  paste. */
  const duplicate = () =>
    onPasteAt(1, { ...structuredClone(rule), id: uid(), cond: freshGroupIds(rule.cond) });
  const locked = useEditLock() != null;
  const onKeyDown = (e: React.KeyboardEvent) => {
    boardRowKey(e, {
      locked,
      copy,
      menu: setMenu,
      cut,
      paste,
      move: onMove,
      remove: () => onChange(null),
      enter: onAddBelow,
    });
  };
  // The rule's mark on its lane's spine: the verdict dot alone, what it means
  // waiting in its hover; a ring while no turn is
  // shown, or for a rule switched off, which is not read.
  const mark =
    truth !== undefined && ctx.trace ? (
      <TruthDot
        value={fired ? "fire" : truth}
        quiet
        label={
          fired
            ? lane === "during"
              ? t("rules.row.wouldGiveUp")
              : t("rules.row.wouldActAtEnd")
            : truth === true
              ? t("rules.row.trueLater")
              : t(verdictKey(truth))
        }
        tip={groupTip(t, rule.cond, ctx.trace, ctx.named?.list ?? [])}
      />
    ) : (
      <RestMark />
    );
  // No frame of its own: the spine holds the lane
  // together. The rule that acts is lit in what it does.
  const firedTone = lane === "during" ? PALETTE_VAR.error : PALETTE_VAR.warning;
  return (
    <>
      <SpineMark markY={CONTROLS.plans.spine.ifY}>{mark}</SpineMark>
      {/* A BLOCK, like the plan's IF: the head row (keyword, switch, bin), the
          condition reading down its rail, then what the rule does. */}
      <Stack
        role="group"
        aria-label={t(LANE_TITLE[lane].group)}
        tabIndex={0}
        onKeyDown={onKeyDown}
        {...rowMenuProps(t("rules.menu.rule"), setMenu)}
        sx={{
          gap: CONTROLS.gap.wrap,
          px: CONTROLS.pad.box,
          py: CONTROLS.pad.tight,
          minWidth: 0,
          ...FRAMED,
          borderColor: fired ? firedTone : "transparent",
          ...(fired && { bgcolor: withAlpha(firedTone, CONTROLS.plans.chip.fill) }),
          ...(ghost && { opacity: CONTROLS.plans.ghost.left }),
          // Switched off: dimmed, as a plan skill priority is.
          ...(rule.off && { opacity: CONTROLS.dimmedOpacity }),
          "&:focus-visible": {
            outline: `${CONTROLS.plans.insert}px solid`,
            outlineColor: "primary.main",
          },
          // The bin answers the HEAD row; the block takes the focus, so the
          // head hears that through its parent.
          [`&:focus-visible > .${RULE_HEAD} .${ROW_REVEAL_CLASS}`]: { visibility: "visible" },
          [`&:focus-visible > .${RULE_HEAD} .${ROW_REST}`]: { visibility: "hidden" },
        }}
      >
        <NotedHead
          className={RULE_HEAD}
          lead={
            <>
              <DragGrip
                id={`rule:${rule.id}`}
                data={{ kind: "rule", lane, id: rule.id } satisfies DragData}
                label={t("rules.row.dragRule")}
                number={number}
              />
              <Keyword>{t("plan.if")}</Keyword>
            </>
          }
          note={rule.note ?? ""}
          noteAria={t("rules.row.noteAria")}
          onNote={(text) => onChange(withNote(rule, text))}
          tail={
            <>
              <OffSwitch
                off={rule.off === true}
                onLabel={t("rules.row.switchOn")}
                offLabel={t("rules.row.switchOff")}
                detail={t("cond.switchOffDetail")}
                onSwitch={onSwitch}
              />
              <RowBin row label={t("rules.row.deleteRule")} onClick={() => onChange(null)} />
              {/* The ⋯ opens the menu a right-click opens, as on a step. */}
              <RowMore onOpen={setMenu} />
            </>
          }
        />
        <GroupChips group={rule.cond} onChange={(cond) => onChange({ ...rule, cond })} ctx={ctx} />
        <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}>
          <Typography variant="note">{t("rules.row.arrow")}</Typography>
          {/* ONE answer is no choice: a lane that
              offers one — the during lane's give up — says it, and what
              follows, instead of drawing a pick list of one. */}
          {actions.length > 1 ? (
            <ChoiceChip
              ariaLabel={t("rules.row.actionAria")}
              label={
                <Box component="span" sx={{ color: tone, fontWeight: 600 }}>
                  {t(FIGHT_ACTION_LABEL[rule.action.a])}
                </Box>
              }
              options={actions}
              value={rule.action.a}
              onPick={(k) => onChange({ ...rule, action: { a: k as FightAction["a"] } })}
            />
          ) : (
            <>
              <Typography variant="note" sx={{ color: tone, fontWeight: 600 }}>
                {t(FIGHT_ACTION_LABEL[rule.action.a])}
              </Typography>
              <Typography variant="hint">{t("rules.row.giveUpThen")}</Typography>
            </>
          )}
          {/* Laid out always, shown while the rule says "no search", so the
              row never moves when it changes. */}
          <Box sx={{ visibility: quiet ? "visible" : "hidden", display: "flex" }}>
            <StatusMark
              icon={<SearchOffRounded />}
              label={t("rules.row.noSearchMark")}
              detail={t("rules.row.noSearchDetail")}
              color="warning"
            />
          </Box>
        </Stack>
        <RowMenu
          at={menu}
          onClose={() => setMenu(null)}
          heading={t("rules.menu.rule")}
          name={t(LANE_TITLE[lane].title)}
          change={[
            // Kept for any team: changes nothing here, so a locked team keeps
            // one too. An empty condition keeps nothing worth a name.
            ...(ctx.named?.onTemplate && rule.cond.terms.length > 0
              ? [
                  saveTemplateRow(t, "template", () => {
                    setMenu(null);
                    ctx.named?.onTemplate?.(rule.cond);
                  }),
                ]
              : []),
            <MenuRow
              key="noSearch"
              icon={<MenuIcon of={rule.noSearch ? "searchRule" : "dontSearchRule"} />}
              label={t(rule.noSearch ? "rules.row.search" : "rules.row.noSearch")}
              detail={
                !rule.noSearch && !ruleRetries(rule)
                  ? t("rules.row.noSearchDead")
                  : t(rule.noSearch ? "rules.row.searchDetail" : "rules.row.noSearchDetail")
              }
              // A flag left on a rule that no longer retries can still be
              // taken off; only switching it on needs a retry.
              disabled={locked || (!rule.noSearch && !ruleRetries(rule))}
              onClick={() => {
                setMenu(null);
                const { noSearch: _was, ...rest } = rule;
                onChange(rule.noSearch ? rest : { ...rest, noSearch: true });
              }}
            />,
          ]}
          arrange={[
            ...moveRows(t, {
              first,
              last,
              keys: true,
              move: (by) => {
                setMenu(null);
                onMove(by);
              },
            }),
          ]}
          clip={{
            cut,
            copy,
            paste:
              clip === "fightRule" && !crossLane
                ? { above: pasteAt(0), below: pasteAt(1) }
                : {
                    why:
                      crossLane && clipLane
                        ? t("rules.row.crossLane", { lane: t(LANE_TITLE[clipLane].title) })
                        : t("rules.row.pasteNoRule"),
                  },
            duplicate,
          }}
          onOff={{
            off: rule.off === true,
            label: t(rule.off ? "rules.row.switchOn" : "rules.row.switchOff"),
            run: () => onSwitch(false),
            all: () => onSwitch(true),
          }}
          del={{ label: t("rules.row.deleteRule"), run: () => onChange(null) }}
        />
      </Stack>
    </>
  );
}

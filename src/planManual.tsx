/**
 * THE MANUAL behind the Skill priorities card's "?": what the
 * skill priorities and the battle goal do, said plainly, each paragraph beside an example that is the
 * app's OWN board — the real Skill priorities tree and battle goal lane, read by the real
 * `evaluatePlan` / `evaluateRules` on a made-up board the reader switches
 * (`planManualExamples.ts`). A change to how a plan decides or looks shows
 * here as it does on the card; `planManual.test.ts` holds each example to
 * what it says it comes to.
 *
 * An example can be edited to try things. Nothing reaches the team: each
 * holds its own copy, and it stands in a drag context with no sensors.
 */
import { Fragment, useMemo, useState, type ReactNode } from "react";
import { DndContext } from "@dnd-kit/core";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { Keyword } from "./choiceChip";
import { useConfirm, ValueRow } from "./components";
import type { CondCtx } from "./condChips";
import { NO_SENSORS } from "./dnd";
import { escapeRegExp } from "./nameGen";
import { seenEffects } from "./fightPreview";
import { useT, type I18nKey, type TranslateFn } from "./i18n";
import { useKits, type PlanSkill } from "./kits";
import { HelpButton, ManualDialog, ManualSection } from "./pageManual";
import { castOf, KitRailExample, Tree } from "./planBoard";
import {
  exampleInput,
  firedRuleNo,
  manualTabs,
  namedExample,
  type ManualExample,
  type ManualMember,
  type ManualSection as PlanSectionSpec,
  type ManualTab,
  type Situation,
} from "./planManualExamples";
import {
  champKey,
  evaluatePlan,
  evaluateRules,
  fieldedCopies,
  firedSkillPriorityNo,
  NODE_KINDS,
  STANDARD_KIT_SLOTS,
  skillPriorityNumbers,
  teamPlanOf,
  type AtEndVerdict,
  type EvalInput,
  type FieldedTeam,
  type FightAction,
  type PlanNode,
  type RetryBudget,
} from "./plans";
import { AtEndOtherwise, LaneView, RetryRow } from "./rulesBoard";
import { CONTROLS } from "./theme";

/**
 * A sentence with the plan language's keywords drawn as the board draws
 * them. The keywords are the plan's own names — IF, THEN, CAST … — fixed in
 * every language like the app's name, and spelled once in the app (the skill priority
 * kinds, the lane and operator keys); this only finds them in a sentence to
 * dress them, it never reads the sentence for its meaning.
 */
function KeywordText({ text }: { text: string }) {
  const t = useT();
  const tones = useMemo(() => keywordTones(t), [t]);
  const re = useMemo(
    () => new RegExp(`(?<![\\w…])(${[...tones.keys()].map(escapeRegExp).join("|")})(?![\\w])`, "g"),
    [tones],
  );
  return text.split(re).map((p, i) => {
    if (i % 2 === 0) return <Fragment key={i}>{p}</Fragment>;
    return (
      <Keyword key={i} tone={tones.get(p)}>
        {p}
      </Keyword>
    );
  });
}

function keywordTones(t: TranslateFn): Map<string, "primary" | "then" | "else"> {
  const tones = new Map<string, "primary" | "then" | "else">();
  for (const k of NODE_KINDS) tones.set(k.keyword, "primary");
  tones.set(t("plan.lane.elseIf"), "else");
  for (const key of ["plan.line.in", "cond.op.and", "cond.op.or", "cond.not.label"] as const)
    tones.set(t(key), "primary");
  tones.set(t("plan.lane.then"), "then");
  tones.set(t("plan.lane.otherwise"), "else");
  return tones;
}

/** A battle goal rule's action, as the example's result line says it. */
const RULE_SAID: Record<FightAction["a"], I18nKey> = {
  giveUp: "plan.manual.result.giveUp",
  retry: "plan.manual.result.retry",
  accept: "plan.manual.result.accept",
  stopQueue: "plan.manual.result.stop",
};

/** An at-end example no rule spoke for, by its Otherwise. */
const NONE_SAID: Record<AtEndVerdict, I18nKey> = {
  accept: "plan.manual.result.noneAccept",
  retry: "plan.manual.result.noneRetry",
  stopQueue: "plan.manual.result.noneStop",
};

/** THE "?" that opens this manual — on `tab`, the card whose head holds it
 *  (Skill priorities, or the Battle goal). */
export function PlanManualButton(props: { fieldedTeam: FieldedTeam; tab?: ManualTab["id"] }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const { fieldedTeam } = props;
  const kits = useKits([...fieldedTeam.slots, ...fieldedTeam.bench].map((c) => c.type_id));
  return (
    <>
      <HelpButton label={t("plan.manual.title")} onClick={() => setOpen(true)} />
      {open && (
        <SkillPrioritiesManual
          fieldedTeam={fieldedTeam}
          kits={kits}
          tab={props.tab}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

export function SkillPrioritiesManual(props: {
  fieldedTeam: FieldedTeam;
  kits: (typeId: number) => PlanSkill[];
  /** The tab it opens on: the card whose "?" was pressed. */
  tab?: ManualTab["id"];
  onClose: () => void;
}) {
  const t = useT();
  const { fieldedTeam, kits } = props;
  // The team's first two champions, by slot: whom the examples cast.
  const champs = useMemo(() => {
    const seen = new Map<string, ManualMember>();
    for (const s of [...fieldedTeam.slots, ...fieldedTeam.bench]) {
      const k = champKey(s.type_id);
      if (!seen.has(k)) seen.set(k, { type_id: s.type_id, name: s.name, kit: kits(s.type_id) });
    }
    return [...seen.values()].slice(0, 2);
  }, [fieldedTeam, kits]);
  const [me, pal = null] = champs;
  // Memoized: each example's board is keyed on its situation object.
  const tabs = useMemo(() => (me ? manualTabs(me, pal) : null), [me, pal]);
  const [tabId, setTabId] = useState<ManualTab["id"]>(props.tab ?? "skillPriorities");
  const tab = tabs?.find((x) => x.id === tabId) ?? tabs?.[0];
  return (
    <ManualDialog
      title={t("plan.manual.title")}
      onClose={props.onClose}
      tabs={tabs && tab && me ? tabs.map((x) => ({ id: x.id, label: t(x.label) })) : undefined}
      tab={tab?.id}
      onTab={setTabId}
    >
      {!tabs || !tab || !me ? (
        <Typography variant="hint">{t("plan.manual.noChampions")}</Typography>
      ) : (
        <>
          <Typography variant="hint">{t("plan.manual.tryIt")}</Typography>
          {tab.sections.map((x) => (
            <PlanSection
              key={`${tab.id}:${"example" in x ? x.example.id : x.card}`}
              section={x}
              me={me}
              pal={pal}
              fieldedTeam={fieldedTeam}
              kits={kits}
            />
          ))}
        </>
      )}
    </ManualDialog>
  );
}

/** Whose champions the examples cast, and the team they stand in. */
type ExampleOf = {
  me: ManualMember;
  pal: ManualMember | null;
  fieldedTeam: FieldedTeam;
  kits: (typeId: number) => PlanSkill[];
};

const dressed = (text: string) => <KeywordText text={text} />;

/** One section: its example or its piece of the board, live, and beside it
 *  the text that explains it, its controls pinned (`ManualSection`). */
function PlanSection({ section, ...of }: ExampleOf & { section: PlanSectionSpec }) {
  const { lines, elsewhere } = section;
  const groups = useMemo(
    () => [
      { heading: "example" in section ? section.example.title : section.title, lines, elsewhere },
    ],
    [section, lines, elsewhere],
  );
  return (
    <ManualSection
      groups={groups}
      dress={dressed}
      liveW={"card" in section && section.card === "rail" ? CONTROLS.manual.kitRailW : undefined}
      live={
        "example" in section ? (
          <Example ex={section.example} {...of} />
        ) : section.card === "rail" ? (
          <RailCard {...of} />
        ) : (
          <RetriesCard />
        )
      }
    />
  );
}

/** The rail a plan is built from, with this team's first champions. Nothing
 *  can be dropped here, so it is drawn dead. */
function RailCard({ fieldedTeam, kits }: ExampleOf) {
  const t = useT();
  const named = useMemo(() => [namedExample(t("plan.manual.namedExample"))], [t]);
  return (
    <Box inert sx={{ "& [data-testid=kit-rail]": { width: CONTROLS.manual.kitRailW } }}>
      <DndContext sensors={NO_SENSORS}>
        <KitRailExample fieldedTeam={fieldedTeam} kits={kits} named={named} />
      </DndContext>
    </Box>
  );
}

/** The goal's retry row, at a place where only an accepted result costs. */
function RetriesCard() {
  const [retry, setRetry] = useState<RetryBudget>({ max: 3, then: "accept" });
  return <RetryRow retry={retry} onChange={setRetry} costNote="rules.retry.noteAccept" />;
}

/** One example: the boards to read it on, what it comes to on the board
 *  picked, and the plan or the goal lane itself. */
function Example(props: ExampleOf & { ex: ManualExample }) {
  const t = useT();
  const { ex, me, pal } = props;
  const [at, setAt] = useState(0);
  const sit = ex.situations[at] ?? ex.situations[0];
  const input = useMemo(() => exampleInput(me, pal, sit.board), [me, pal, sit]);
  const label = (s: Situation) =>
    t(s.label, {
      name: (s.who === 1 ? pal : me)?.name ?? "",
      pct: s.board.hpPct ?? 100,
      foe: s.board.foeHpPct ?? 100,
      turn: s.board.battleTurn ?? 1,
      damage: s.board.damage ?? 0,
    });
  return (
    <Stack spacing={CONTROLS.gap.toolbar}>
      <ValueRow
        bare
        label={t("plan.manual.boardAria")}
        value={String(at)}
        onChange={(v) => setAt(Number(v))}
        options={ex.situations.map((s, i) => ({ value: String(i), label: label(s) }))}
      />
      {ex.kind === "plan" ? (
        <PlanExample
          nodes={ex.nodes}
          input={input}
          fieldedTeam={props.fieldedTeam}
          kits={props.kits}
        />
      ) : (
        <BattleGoalExample ex={ex} input={input} fieldedTeam={props.fieldedTeam} />
      )}
    </Stack>
  );
}

/** What an example came to, said under its switch: the one line a reader
 *  checks the board against. */
function Result({ children }: { children: ReactNode }) {
  return (
    <Box
      data-testid="manual-result"
      sx={{
        borderLeft: CONTROLS.hairline,
        borderColor: "primary.main",
        pl: CONTROLS.gap.toolbar,
      }}
    >
      <Typography variant="body">{children}</Typography>
    </Box>
  );
}

function PlanExample(props: {
  nodes: PlanNode[];
  input: EvalInput;
  fieldedTeam: FieldedTeam;
  kits: (typeId: number) => PlanSkill[];
}) {
  const t = useT();
  const confirm = useConfirm();
  const [nodes, setNodes] = useState(props.nodes);
  const team: FieldedTeam = {
    ...props.fieldedTeam,
    plan: nodes,
    named: [],
    battleGoal: { ...props.fieldedTeam.battleGoal, during: [], atEnd: [] },
  };
  const { input } = props;
  const trace = evaluatePlan(teamPlanOf(team), input);
  const skillPriorityNo = skillPriorityNumbers(nodes);
  const fired = firedSkillPriorityNo(nodes, trace);
  const cond: CondCtx = {
    lane: "plan",
    input,
    skillSlots: Math.max(STANDARD_KIT_SLOTS, input.unit.kit_skill_ids.length),
    copiesOf: (typeId) => fieldedCopies(team, typeId),
    cast: castOf(team),
    effectKinds: seenEffects(input),
    trace,
    unitDrag: false,
    termDrag: null,
    named: { list: [] },
  };
  return (
    <>
      <Result>
        <KeywordText
          text={
            fired ? t("plan.manual.result.fires", { n: fired }) : t("plan.manual.result.noneFires")
          }
        />
      </Result>
      <DndContext sensors={NO_SENSORS}>
        <Tree
          path={[]}
          fieldedTeam={team}
          trace={trace}
          chosen={null}
          input={input}
          cond={cond}
          kits={props.kits}
          hidden={new Set()}
          onShow={() => {}}
          entered
          skillPriorityNo={skillPriorityNo}
          dragging={null}
          onChange={setNodes}
          patch={(p) => p.plan && setNodes(p.plan)}
          confirm={confirm}
        />
      </DndContext>
    </>
  );
}

function BattleGoalExample(props: {
  ex: Extract<ManualExample, { kind: "battleGoal" }>;
  input: EvalInput;
  fieldedTeam: FieldedTeam;
}) {
  const t = useT();
  const { ex, input } = props;
  const [rules, setRules] = useState(ex.rules);
  const trace = evaluateRules(rules, input, []);
  const n = firedRuleNo(rules, trace);
  const said = trace.fired
    ? t(RULE_SAID[trace.fired.action.a], { n })
    : t(ex.lane === "during" ? "plan.manual.result.goesOn" : NONE_SAID[ex.otherwise ?? "accept"]);
  return (
    <>
      <Result>
        <KeywordText text={said} />
      </Result>
      <DndContext sensors={NO_SENSORS}>
        <LaneView
          lane={ex.lane}
          list={rules}
          trace={trace}
          ctx={{
            lane: ex.lane,
            skillSlots: STANDARD_KIT_SLOTS,
            input,
            cast: castOf(props.fieldedTeam),
            effectKinds: seenEffects(input),
            trace,
            unitDrag: false,
            termDrag: null,
            named: { list: [] },
          }}
          dragging={null}
          onChange={setRules}
          footer={
            ex.lane === "atEnd" && (
              <AtEndOtherwise list={rules} otherwise={ex.otherwise ?? "accept"} />
            )
          }
        />
      </DndContext>
    </>
  );
}

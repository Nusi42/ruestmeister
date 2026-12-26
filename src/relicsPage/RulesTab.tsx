// The Rules tab: rules as sentences, "Keep · the best
// 12 of each · of Aspect of Siroth" — a verdict, how many, and the relics (or
// gemstones) they are about, said with the Filter's own conditions. The rules
// run in order: the first that claims a relic decides it; an equipped relic is
// never used up or sold. Each rule
// says how many it decides; the side panel totals the verdicts. The relics
// marked by hand (a relic card's menu) decide where their one row stands,
// which moves like any rule.
import { Fragment, type ReactNode, useEffect, useMemo, useState } from "react";
import { arrayMove } from "@dnd-kit/sortable";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import {
  AppDialog,
  BinIcon,
  Card,
  IconLabel,
  useConfirm,
  NumberField,
  PanelReset,
  SortableBox,
  SortableKeys,
  ValueRow,
  hoverMarks,
  SCROLL_END,
} from "../components";
import {
  type AnyDim,
  decodeValue,
  encodeValue,
  type FilterSection,
  useFilterSet,
} from "../filters/core";
import {
  GEM_DIMS,
  GEM_SECTIONS,
  RELIC_DIMS,
  RELIC_SECTIONS,
  type GemFilterCtx,
  type RelicFilterCtx,
} from "../filters/relicDims";
import { useT, type I18nKey } from "../i18n";
import {
  isHandRule,
  nextRuleId,
  resetRules,
  type FilterRule,
  type FilterValues,
  type GemRule,
  type HandRule,
  type RuleCount,
  type RuleVerdict,
} from "../relicPlan";
import { manualMark } from "../pageManual";
import { CONTROLS, TABULAR } from "../theme";
import { RailGrid, useRelics, VERDICT_WORD } from "./shared";
import { useWindowShape } from "../responsive";

type CountKind = RuleCount["kind"];
const COUNT_KEYS: Record<CountKind, I18nKey> = {
  all: "relics.countAll",
  bestEach: "relics.countBestEach",
  allButBestEach: "relics.countAllButBestEach",
};

/** What a count claims, on its option's hover — "best" is a relic's rank
 *  then level; gemstones of one kind are alike, so the oldest. */
const COUNT_HOVERS: Record<"relic" | "gem", Record<CountKind, I18nKey>> = {
  relic: {
    all: "relics.countAllDetail",
    bestEach: "relics.countBestEachRelicDetail",
    allButBestEach: "relics.countAllButBestEachRelicDetail",
  },
  gem: {
    all: "relics.countAllDetail",
    bestEach: "relics.countBestEachGemDetail",
    allButBestEach: "relics.countAllButBestEachGemDetail",
  },
};

/** What "count worn ones too" does, on its hover. */
const WORN_HOVERS: Record<"relic" | "gem", I18nKey> = {
  relic: "relics.countWornRelicDetail",
  gem: "relics.countWornGemDetail",
};

/** How many a rule claims, worded by what it does with them. */
const CLAIMS_KEYS: Record<"keep" | "food" | "sell", I18nKey> = {
  keep: "relics.claimsKeep",
  food: "relics.claimsFood",
  sell: "relics.claimsSell",
};

/** The chips a stored "of these" reads as, through the catalog's own words.
 *  A chip is a node, and stays one: `String` would print an element as
 *  "[object Object]". The row puts the separators between them. */
function chipsOf<Row, Ctx>(
  dims: readonly AnyDim<Row, Ctx>[],
  where: FilterValues,
  ctx: Ctx,
): ReactNode[] {
  return dims.flatMap((dim) => {
    if (!(dim.id in where)) return [];
    const chip = dim.chip?.(decodeValue(where[dim.id]), ctx);
    return chip == null || chip === "" ? [] : [chip];
  });
}

/** Edits one rule's "of these" in the Filter's own panel. */
function ConditionsDialog<Row, Ctx>(props: {
  surface: string;
  dims: readonly AnyDim<Row, Ctx>[];
  sections: readonly FilterSection<Ctx>[];
  ctx: Ctx;
  rows: readonly Row[];
  where: FilterValues;
  onSave: (where: FilterValues) => void;
  onClose: () => void;
}) {
  const t = useT();
  const filter = useFilterSet(props.surface, props.dims, props.sections, props.ctx, props.rows);
  // Start from the rule's own conditions, not whatever this surface held.
  // Once, on opening: the dialog is keyed by the rule, so a different rule
  // is a fresh mount.
  const { clearAll, patch } = filter;
  const seed = props.where;
  useEffect(() => {
    clearAll();
    patch(Object.fromEntries(Object.entries(seed).map(([k, v]) => [k, decodeValue(v)])));
    // Seeds once per mount; later edits come from the panel itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const matches = props.rows.filter(filter.predicate).length;
  return (
    <AppDialog
      open
      onClose={props.onClose}
      size="form"
      title={t("relics.conditions")}
      lead={t("relics.conditionsMatch", { count: matches })}
      action={{
        label: t("common.ok"),
        onClick: () => {
          props.onSave(
            Object.fromEntries(
              filter.dims
                .filter((d) => filter.isActive(d))
                .map((d) => [d.id, encodeValue(filter.get(d))]),
            ),
          );
          props.onClose();
        },
      }}
    >
      {filter.renderPanel()}
    </AppDialog>
  );
}

/** A rule that names what it claims with a filter. */
type AnyRule = FilterRule | GemRule;
/** Any row of a rule list, the hand rule included. */
type ListRule = AnyRule | HandRule;

// What a rule decides stands right after the
// rule, not across the row from it; only the bin keeps the row's end.
const COUNT_AT_END = {};
const TALLY_SX = { alignSelf: "flex-start" };
const TALLY_ROW_SX = {
  justifyContent: "space-between",
  gap: CONTROLS.gap.section,
};

const ROW_SX = {
  alignItems: "center",
  flexWrap: "wrap",
  gap: CONTROLS.gap.toolbar,
  py: CONTROLS.gap.wrap,
} as const;

/** A rule's row: its words wrap as they must, the bin keeps the row's end
 *  (it never wraps onto a line alone). */
function RuleLine(props: { id: number; children: ReactNode; bin: ReactNode }) {
  return (
    // The bin on the rule's first line, a rule between rules: a rule that
    // wraps onto lines still reads as one.
    <Stack
      direction="row"
      data-rule={props.id}
      sx={{
        ...ROW_SX,
        flexWrap: "nowrap",
        alignItems: "flex-start",
        borderTop: CONTROLS.hairline,
        borderColor: "divider",
      }}
    >
      <Stack direction="row" sx={{ ...ROW_SX, py: 0, flex: 1, minWidth: 0 }}>
        {props.children}
      </Stack>
      {props.bin}
    </Stack>
  );
}

/** The hand rule's row: the relics marked by hand, decided here. */
function HandRow(props: { id: number; keep: number; food: number; onDelete: () => void }) {
  const t = useT();
  return (
    <RuleLine
      id={props.id}
      bin={
        <IconLabel label={t("relics.deleteRule")}>
          <IconButton onClick={props.onDelete} aria-label={t("relics.deleteRule")}>
            <BinIcon />
          </IconButton>
        </IconLabel>
      }
    >
      <Typography variant="label">{t("relics.handRule")}</Typography>
      <Typography variant="hint">{t("relics.handRuleDetail")}</Typography>
      <Typography variant="label" sx={{ ...COUNT_AT_END, ...TABULAR }}>
        {t("relics.handCounts", { keep: props.keep, food: props.food })}
      </Typography>
    </RuleLine>
  );
}

/** One rule as a sentence. */
function RuleRow<Row, Ctx>(props: {
  rule: AnyRule;
  verdicts: readonly ("keep" | "food" | "sell")[];
  dims: readonly AnyDim<Row, Ctx>[];
  ctx: Ctx;
  decides: number;
  of: "relic" | "gem";
  onChange: (rule: AnyRule) => void;
  onDelete: () => void;
  onEdit: () => void;
}) {
  const t = useT();
  const phone = useWindowShape().phone;
  const { rule } = props;
  const chips = chipsOf(props.dims, rule.where, props.ctx);
  const n = rule.count.kind === "all" ? null : rule.count.n;
  return (
    <RuleLine
      id={rule.id}
      bin={
        <IconLabel label={t("relics.deleteRule")}>
          <IconButton onClick={props.onDelete} aria-label={t("relics.deleteRule")}>
            <BinIcon />
          </IconButton>
        </IconLabel>
      }
    >
      <ValueRow
        label={t("relics.verdict")}
        bare
        value={rule.verdict}
        onChange={(v) => props.onChange({ ...rule, verdict: v } as AnyRule)}
        options={props.verdicts.map((v) => ({ value: v, label: t(VERDICT_WORD[v]) }))}
      />
      <ValueRow
        label={t("relics.howMany")}
        bare
        vertical={phone}
        value={rule.count.kind}
        onChange={(kind) =>
          props.onChange({
            ...rule,
            count: kind === "all" ? { kind } : { kind, n: n ?? 1 },
          } as AnyRule)
        }
        options={(Object.keys(COUNT_KEYS) as CountKind[]).map((k) => ({
          value: k,
          label: t(COUNT_KEYS[k]),
          hover: t(COUNT_HOVERS[props.of][k]),
        }))}
      />
      {n != null && (
        <NumberField
          value={n}
          min={0}
          onChange={(raw) => {
            const next = Math.max(0, Math.floor(Number(raw)) || 0);
            props.onChange({ ...rule, count: { ...rule.count, n: next } as RuleCount } as AnyRule);
          }}
        />
      )}
      {n != null && rule.verdict === "keep" && (
        <IconLabel label={t("relics.countWorn")} detail={t(WORN_HOVERS[props.of])}>
          <FormControlLabel
            control={
              <Checkbox
                checked={rule.countWorn === true}
                onChange={(_, on) =>
                  props.onChange({ ...rule, countWorn: on ? true : undefined } as AnyRule)
                }
              />
            }
            label={t("relics.countWorn")}
            // MUI's pull to the left lays the label over the field
            // before it (and over the drag handle once the row wraps).
            sx={{ ml: 0 }}
          />
        </IconLabel>
      )}
      <Typography variant="hint">{t("relics.ofMid")}</Typography>
      <Button {...manualMark("relics.conditions")} onClick={props.onEdit}>
        {chips.length > 0
          ? chips.map((chip, i) => (
              <Fragment key={i}>
                {i > 0 && " · "}
                {chip}
              </Fragment>
            ))
          : t("relics.everythingMid")}
      </Button>
      <Typography variant="label" sx={{ ...COUNT_AT_END, ...TABULAR }}>
        {t(CLAIMS_KEYS[rule.verdict], { count: props.decides })}
      </Typography>
    </RuleLine>
  );
}

/** A list of rules over one catalog, with its editor. */
function RuleList<Row extends { id: number }, Ctx, R extends ListRule>(props: {
  heading: string;
  lead: string;
  rules: R[];
  verdictsOffered: readonly ("keep" | "food" | "sell")[];
  of: "relic" | "gem";
  defaultVerdict: AnyRule["verdict"];
  dims: readonly AnyDim<Row, Ctx>[];
  sections: readonly FilterSection<Ctx>[];
  ctx: Ctx;
  rows: readonly Row[];
  verdicts: ReadonlyMap<number, RuleVerdict<string>>;
  surface: string;
  onSave: (rules: R[]) => void;
  /** Puts the list back to its defaults; `resetDetail` says what else goes. */
  onReset: () => void;
  resetDetail?: string;
  /** Asked before a rule goes; the hand rule takes the marks with it. */
  confirmDelete?: (rule: R) => Promise<boolean>;
}) {
  const t = useT();
  const [editing, setEditing] = useState<number | null>(null);
  const decides = (id: number, verdict?: string) =>
    props.rows.filter(
      (r) =>
        props.verdicts.get(r.id)?.rule === id &&
        (verdict == null || props.verdicts.get(r.id)?.verdict === verdict),
    ).length;
  const edit = props.rules.find((r): r is R & AnyRule => r.id === editing && !isHandRule(r));
  const remove = async (rule: R) => {
    if (props.confirmDelete && !(await props.confirmDelete(rule))) return;
    props.onSave(props.rules.filter((r) => r.id !== rule.id));
  };
  return (
    <Card
      title={props.heading}
      badge={
        <PanelReset onReset={props.onReset} detail={props.resetDetail} panel={props.heading} />
      }
    >
      <Typography variant="hint">{hoverMarks(props.lead)}</Typography>
      {/* Dragged into a new order, or onto the bin to delete. */}
      <SortableKeys
        ids={props.rules.map((r) => String(r.id))}
        onMove={(from, to) => props.onSave(arrayMove(props.rules, from, to))}
        remove={{
          label: t("common.dropDelete"),
          at: (i) => void remove(props.rules[i]),
        }}
      >
        {props.rules.map((rule) => (
          <SortableBox key={rule.id} id={String(rule.id)} grip={t("relics.moveRule")}>
            {isHandRule(rule) ? (
              <HandRow
                id={rule.id}
                keep={decides(rule.id, "keep")}
                food={decides(rule.id, "food")}
                onDelete={() => void remove(rule)}
              />
            ) : (
              <RuleRow
                rule={rule}
                verdicts={props.verdictsOffered}
                dims={props.dims}
                ctx={props.ctx}
                decides={decides(rule.id)}
                of={props.of}
                onChange={(next) =>
                  props.onSave(props.rules.map((r) => (r.id === rule.id ? (next as R) : r)))
                }
                onDelete={() => void remove(rule)}
                onEdit={() => setEditing(rule.id)}
              />
            )}
          </SortableBox>
        ))}
      </SortableKeys>
      <Box>
        <Button
          onClick={() =>
            props.onSave([
              ...props.rules,
              {
                id: nextRuleId(props.rules),
                verdict: props.defaultVerdict,
                count: { kind: "all" },
                where: {},
              } as AnyRule as R,
            ])
          }
        >
          {t("relics.addRule")}
        </Button>
      </Box>
      {edit && (
        <ConditionsDialog
          key={edit.id}
          surface={`${props.surface}:${edit.id}`}
          dims={props.dims}
          sections={props.sections}
          ctx={props.ctx}
          rows={props.rows}
          where={edit.where}
          onSave={(where) =>
            props.onSave(props.rules.map((r) => (r.id === edit.id ? { ...r, where } : r)))
          }
          onClose={() => setEditing(null)}
        />
      )}
    </Card>
  );
}

/** The relic rules, as their own card. */
export function RelicRules() {
  const t = useT();
  const confirm = useConfirm();
  const { inv, plan, savePlan, verdicts, relicCtx } = useRelics();
  const ruleCtx: RelicFilterCtx = useMemo(() => ({ ...relicCtx, forRule: true }), [relicCtx]);
  return (
    <RuleList
      heading={t("relics.relicRules")}
      lead={t("relics.relicRulesLead", { keep: t("relics.verdictKeep") })}
      rules={plan.rules}
      verdictsOffered={["keep", "food", "sell"]}
      of="relic"
      defaultVerdict="keep"
      dims={RELIC_DIMS}
      sections={RELIC_SECTIONS}
      ctx={ruleCtx}
      rows={inv.relics}
      verdicts={verdicts}
      surface="relicRule"
      // The hand rule goes with its marks: nothing would decide them.
      onSave={(rules) =>
        savePlan({ ...plan, rules, marks: rules.some(isHandRule) ? plan.marks : {} })
      }
      onReset={() => savePlan(resetRules(plan, "relics"))}
      resetDetail={
        Object.keys(plan.marks).length > 0
          ? t("relics.resetDropsMarks", {
              count: Object.keys(plan.marks).length,
              hand: t("relics.handRule"),
            })
          : undefined
      }
      confirmDelete={async (rule) => {
        const marked = Object.keys(plan.marks).length;
        if (!isHandRule(rule) || marked === 0) return true;
        return confirm({
          title: t("relics.confirmDropMarks", { count: marked }),
          detail: t("relics.confirmDropMarksDetail"),
          action: t("relics.deleteRule"),
        });
      }}
    />
  );
}

/** The gemstone rules, as their own card. */
export function GemRules() {
  const t = useT();
  const { inv, plan, savePlan, gemVerdicts, gemCtx } = useRelics();
  const gemRuleCtx: GemFilterCtx = useMemo(() => ({ ...gemCtx, forRule: true }), [gemCtx]);
  return (
    <RuleList
      heading={t("relics.gemRules")}
      lead={t("relics.gemRulesLead", { keep: t("relics.verdictKeep") })}
      rules={plan.gemRules}
      verdictsOffered={["keep", "sell"]}
      of="gem"
      defaultVerdict="keep"
      dims={GEM_DIMS}
      sections={GEM_SECTIONS}
      ctx={gemRuleCtx}
      rows={inv.stones}
      verdicts={gemVerdicts}
      surface="gemRule"
      onSave={(gemRules) => savePlan({ ...plan, gemRules })}
      onReset={() => savePlan(resetRules(plan, "gems"))}
    />
  );
}

export function RulesTab() {
  const t = useT();
  const { inv, verdicts } = useRelics();
  const tally = (verdict: string) =>
    inv.relics.filter((r) => verdicts.get(r.id)?.verdict === verdict).length;
  return (
    <RailGrid narrow="below">
      <Stack spacing={CONTROLS.gap.section} sx={{ overflow: "auto", ...SCROLL_END, minWidth: 0 }}>
        <RelicRules />
        <GemRules />
      </Stack>
      <Box sx={{ overflow: "auto", ...SCROLL_END }}>
        <Card title={t("relics.verdictsTitle")}>
          <Stack spacing={CONTROLS.gap.wrap}>
            {/* The numbers stand by their words,
                not across the card from them. */}
            <Stack spacing={CONTROLS.gap.wrap} sx={TALLY_SX}>
              {(["keep", "food", "sell"] as const).map((v) => (
                <Stack key={v} direction="row" sx={TALLY_ROW_SX}>
                  <Typography variant="label">{t(VERDICT_WORD[v])}</Typography>
                  <Typography variant="label" sx={TABULAR}>
                    {tally(v)}
                  </Typography>
                </Stack>
              ))}
              <Stack direction="row" sx={TALLY_ROW_SX}>
                <Typography variant="hint">{t("relics.verdictNone")}</Typography>
                <Typography variant="hint" sx={TABULAR}>
                  {inv.relics.length - tally("keep") - tally("food") - tally("sell")}
                </Typography>
              </Stack>
            </Stack>
            <Typography variant="hint">
              {hoverMarks(
                t("relics.verdictsMeaning", {
                  keep: t("relics.verdictKeep"),
                  food: t("relics.verdictFood"),
                  sell: t("relics.verdictSell"),
                }),
              )}
            </Typography>
          </Stack>
        </Card>
      </Box>
    </RailGrid>
  );
}

/**
 * Settings › BEST step: how long BEST may try moves on a turn, and what a
 * board is worth to it — the board model's weights, learned from the
 * recorded battles (`src/boardModel.ts`), each said in words and each open
 * to a number typed by hand that replaces the learned one until it is
 * cleared. Old battles count as the arena's do.
 * Each kind of battle has its own weights (`boardKinds`), one tab each.
 */
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Switch from "@mui/material/Switch";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import TextField from "@mui/material/TextField";
import IconButton from "@mui/material/IconButton";
import MenuItem from "@mui/material/MenuItem";
import Select from "@mui/material/Select";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import UndoRounded from "@mui/icons-material/UndoRounded";
import { useState, type ReactNode } from "react";
import {
  api,
  MAX_BEST_BUDGET_MS,
  MIN_BEST_BUDGET_MS,
  type AppConfig,
  type BestSetup,
} from "../api";
import { allSetups, copySetup, isShipped, setupInUse, setupName } from "../bestSetups";
import { providers } from "../providers";
import {
  boardKinds,
  overrideKey,
  PVE,
  type Feature,
  type Kind,
  type KindModel,
} from "../boardModel";
import { CLOCK_MARGIN_MS, DAMAGE_LEAVES, DAMAGE_SCORES } from "../bestMove";
import { useBoardModel } from "../boardModelStore";
import {
  Card,
  Explainer,
  FieldRow,
  IconLabel,
  NumberField,
  PanelReset,
  SettingSwitch,
  TableScroller,
  TRUNCATES,
  StatusBadge,
  TipContent,
  ViewTabs,
  hoverMarks,
  NameField,
} from "../components";
import { CONTROLS, TRACKS_WIDE } from "../theme";
import { useT, type I18nKey, type TranslateFn } from "../i18n";
import { suggestName } from "../nameGen";
import { useColumnPages } from "../responsive";

const FADE_DAYS = [0, 30, 90, 180] as const;
const FROM_DAYS = [0, 365, 180, 90] as const;

/** How much a weight moves a typical board, in words: the weight times how
 *  much its feature varies over the battles learned from. */
function strengthOf(model: KindModel, f: Feature): { key: I18nKey; level: number } {
  const e = model.w[f] * model.spread[f];
  if (e >= 0.3) return { key: "settings.boardStrongFor", level: 2 };
  if (e >= 0.05) return { key: "settings.boardFor", level: 1 };
  if (e <= -0.3) return { key: "settings.boardStrongAgainst", level: -2 };
  if (e <= -0.05) return { key: "settings.boardAgainst", level: -1 };
  return { key: "settings.boardHardly", level: 0 };
}

/** A weight's strength as five pips from the middle: lit toward the right in
 *  the good colour for you, toward the left in the error colour against you,
 *  only the middle ring where it hardly matters. The words are its hover and
 *  its spoken name. */
function StrengthPips(props: { level: number; words: string }) {
  const { level } = props;
  return (
    <IconLabel label={props.words}>
      <Stack
        direction="row"
        role="img"
        aria-label={props.words}
        data-strength={level}
        sx={{ gap: CONTROLS.arena.dotGap, alignItems: "center" }}
      >
        {[-2, -1, 0, 1, 2].map((i) => {
          const lit =
            i !== 0 && Math.sign(i) === Math.sign(level) && Math.abs(i) <= Math.abs(level);
          return (
            <Box
              key={i}
              sx={{
                width: CONTROLS.dotSize,
                height: CONTROLS.dotSize,
                borderRadius: CONTROLS.circle,
                border: CONTROLS.hairline,
                borderColor: lit ? "transparent" : "divider",
                bgcolor: lit ? (i > 0 ? "success.main" : "error.main") : undefined,
              }}
            />
          );
        })}
      </Stack>
    </IconLabel>
  );
}

/** The deepest a least depth may ask for: each level costs about four times
 *  the one before, and it is played whatever the time per turn. */
const MAX_MIN_DEPTH = 15;
/** The most a whole-number damage field takes (depth, turns, casts). */
const MAX_DAMAGE_FIELD = 99;
/** The widest margin the cut takes: past it, it cuts next to nothing. */
const MAX_SLACK = 9;
type Damage = BestSetup["damage"];

/**
 * One CELL of the Common enemies table (and of this card's own), whatever control it holds — a number
 * and its unit, a select, a switch, the Defaults header.
 *
 * Every column is one pitch top to bottom: a fixed box the width of a number
 * field, plus the reserved unit slot, laid out left-to-right so the control
 * starts at the same x in every row (the header sat
 * 24px right of the fields under it, and the Enemy type select 4px right
 * again, because each was aligned against a different box).
 *
 * `flex-start`, not `flex-end`: the unit slot is held open on EVERY row, so
 * the controls line up on their LEFT edge and the units line up with each
 * other down the "%" column. Right-alignment would push a unitless row's
 * control into the slot.
 */
export const CELL_BOX = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "flex-start",
  flexWrap: "nowrap",
} as const;

/** A whole number typed in a field, kept within `lo`..`hi`; null when the
 *  field holds none. */
const wholeIn = (raw: string, lo: number, hi: number): number | null => {
  const n = Number(raw);
  return raw.trim() && Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : null;
};

/** A time per turn typed in seconds, as ms within the time a turn may take;
 *  null when the field holds none. */
const budgetMsIn = (raw: string): number | null => {
  const n = Number(raw);
  return raw.trim() && Number.isFinite(n)
    ? Math.round(Math.min(MAX_BEST_BUDGET_MS, Math.max(MIN_BEST_BUDGET_MS, n * 1000)))
    : null;
};

/** Best move's search trees (`appconfig::BestTrees`): kept with each fight and drawn in the search-tree window
 *  (`src/searchTree/model.ts`), which also opens from the Battle page. */
function SearchTreeSwitch({
  trees,
  put,
  onError,
}: {
  trees: AppConfig["battle_model"]["trees"];
  put: (trees: AppConfig["battle_model"]["trees"]) => void;
  onError: (e: unknown) => void;
}) {
  const t = useT();
  const open = () => void api.searchTreeOpen().catch(onError);
  return (
    <Stack sx={{ gap: CONTROLS.gap.wrap }}>
      <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}>
        <SettingSwitch
          label={t("settings.searchTree")}
          detail={t("settings.searchTreeDetail", { page: t("nav.battle") })}
          on={trees.record}
          onChange={(record) => put({ ...trees, record })}
        />
        <Button onClick={open}>{t("settings.searchTreeOpen")}</Button>
      </Stack>
      <SettingSwitch
        label={t("settings.searchTreeDeeper")}
        detail={t("settings.searchTreeDeeperDetail")}
        on={trees.deeper}
        disabled={!trees.record}
        onChange={(deeper) => put({ ...trees, deeper })}
      />
    </Stack>
  );
}

/** One row of the table: its label and hover, and per column either a
 *  field with its unit beside it, in the unit's reserved slot, or one
 *  control `whole` across the cell. `put` writes that column, `off` where it
 *  cannot be edited. */
type SetupRow = {
  label: I18nKey;
  tip: string;
  field?: SetupCell;
  unit?: SetupCell;
  whole?: SetupCell;
};
type SetupCell = (
  s: BestSetup,
  put: (patch: Partial<BestSetup>) => void,
  off: boolean,
) => ReactNode;

/** The bounds of a time per turn, in the seconds its fields take. */
export const BUDGET_RANGE = { min: MIN_BEST_BUDGET_MS / 1000, max: MAX_BEST_BUDGET_MS / 1000 };

/** What the Abyss Devourer's turn clock does to a time per turn
 *  (`turnBudgetMs`). */
const coopBudget = (t: TranslateFn) =>
  t("settings.bestBudgetCoop", { margin: CLOCK_MARGIN_MS / 1000 });

/** The rows, in the order the table lists them. */
function setupRows(t: TranslateFn): SetupRow[] {
  const time = t("settings.bestBudget");
  const dmg = (s: BestSetup, putS: (p: Partial<BestSetup>) => void) => (patch: Partial<Damage>) =>
    putS({ damage: { ...s.damage, ...patch } });
  const number = (
    value: (s: BestSetup) => number | null,
    set: (s: BestSetup, raw: string) => Partial<Damage> | null,
    opts: { min?: (s: BestSetup) => number; dead?: (s: BestSetup) => boolean; empty?: string } = {},
  ): SetupCell =>
    function NumberCell(s, putS, off) {
      return (
        <NumberField
          wide
          value={value(s)}
          min={opts.min?.(s) ?? 1}
          placeholder={opts.empty}
          disabled={off || opts.dead?.(s) === true}
          commitOnBlur
          onChange={(raw) => {
            const patch = set(s, raw);
            if (patch) dmg(s, putS)(patch);
          }}
        />
      );
    };
  const unit = (key: I18nKey): SetupCell =>
    function UnitCell() {
      return t(key);
    };
  return [
    {
      label: "settings.bestBudget",
      tip: t("settings.bestBudgetDamageLead", BUDGET_RANGE),
      field: (s, putS, off) => (
        <NumberField
          wide
          value={s.budget_ms / 1000}
          min={BUDGET_RANGE.min}
          disabled={off}
          commitOnBlur
          onChange={(raw) => {
            const ms = budgetMsIn(raw);
            if (ms != null) putS({ budget_ms: ms });
          }}
        />
      ),
      unit: unit("settings.bestSecondsUnit"),
    },
    {
      label: "settings.bestMinDepth",
      tip: t("settings.bestMinDepthLead", { time }),
      field: number(
        (s) => s.damage.min_depth,
        (_, raw) => {
          const n = wholeIn(raw, 1, MAX_MIN_DEPTH);
          return n == null ? null : { min_depth: n };
        },
      ),
      unit: unit("settings.bestDepthUnit"),
    },
    {
      label: "settings.bestMaxDepth",
      tip: t("settings.bestMaxDepthLead", { time }),
      field: number(
        (s) => (s.damage.max_depth > 0 ? s.damage.max_depth : null),
        (_, raw) => ({ max_depth: wholeIn(raw, 1, MAX_DAMAGE_FIELD) ?? 0 }),
        { empty: t("settings.bestMaxDepthEmpty") },
      ),
      unit: unit("settings.bestDepthUnit"),
    },
    {
      label: "settings.bestLeaf",
      tip: t("settings.bestLeafLead"),
      whole: (s, putS, off) => (
        <Select
          value={s.damage.leaf}
          disabled={off}
          onChange={(e) => dmg(s, putS)({ leaf: e.target.value as Damage["leaf"] })}
          sx={{ width: CONTROLS.numberField.bestCellW }}
        >
          {DAMAGE_LEAVES.map((l) => (
            <MenuItem key={l} value={l}>
              {t(`settings.bestLeaf.${l}`)}
            </MenuItem>
          ))}
        </Select>
      ),
    },
    {
      label: "settings.bestLeafN",
      tip: t("settings.bestLeafNLead", {
        best: t("settings.bestLeaf.greedy"),
        auto: t("settings.bestLeaf.ai"),
      }),
      field: number(
        (s) => s.damage.leaf_n,
        (_, raw) => {
          const n = wholeIn(raw, 1, MAX_DAMAGE_FIELD);
          return n == null ? null : { leaf_n: n };
        },
        { dead: (s) => s.damage.leaf === "none" },
      ),
      unit: (s) =>
        t(s.damage.leaf === "ai" ? "settings.bestLeafNBattleUnit" : "settings.bestLeafNTurnsUnit"),
    },
    {
      label: "settings.bestScore",
      tip: t("settings.bestScoreLead", {
        dealt: t("settings.bestScore.dealt"),
        end: t("settings.bestScore.expected"),
        pace: t("settings.bestScore.pace"),
      }),
      whole: (s, putS, off) => (
        <Select
          value={s.damage.score}
          disabled={off}
          onChange={(e) => dmg(s, putS)({ score: e.target.value as Damage["score"] })}
          sx={{ width: CONTROLS.numberField.bestCellW }}
        >
          {DAMAGE_SCORES.map((x) => (
            <MenuItem key={x} value={x}>
              {t(`settings.bestScore.${x}`)}
            </MenuItem>
          ))}
        </Select>
      ),
    },
    {
      label: "settings.bestFollow",
      tip: t("settings.bestFollowLead", { fromEnd: t("settings.bestFollowFromEndUnit") }),
      // Counted from the line's start, or back from its end:
      // 0 from the end plays all of it.
      field: number(
        (s) => s.damage.follow,
        (s, raw) => {
          const n = wholeIn(raw, s.damage.follow_from_end ? 0 : 1, MAX_DAMAGE_FIELD);
          return n == null ? null : { follow: n };
        },
        { min: (s) => (s.damage.follow_from_end ? 0 : 1) },
      ),
      unit: (s, putS, off) => (
        <Select
          value={s.damage.follow_from_end ? "end" : "start"}
          disabled={off}
          onChange={(e) =>
            dmg(
              s,
              putS,
            )({
              follow_from_end: e.target.value === "end",
              // At least 1 played from the start.
              ...(e.target.value === "start" && { follow: Math.max(1, s.damage.follow) }),
            })
          }
          sx={{ width: CONTROLS.numberField.bestUnitW }}
        >
          <MenuItem value="start">{t("settings.bestCastsUnit")}</MenuItem>
          <MenuItem value="end">{t("settings.bestFollowFromEndUnit")}</MenuItem>
        </Select>
      ),
    },
    {
      label: "settings.bestCut",
      tip: `${t("settings.bestCutLead")}\n${t("settings.bestCutOnlyDealt", { dealt: t("settings.bestScore.dealt") })}`,
      // The cut speaks damage dealt: ranked otherwise, nothing is cut
      // (`damageSearch`'s `beaten`), so the field is dead there.
      field: (s, putS, off) => (
        <NumberField
          wide
          value={s.damage.cut ? s.damage.slack : null}
          placeholder={t("settings.bestCutEmpty")}
          min={1}
          disabled={off || s.damage.score !== "dealt"}
          commitOnBlur
          onChange={(raw) => {
            const n = Number(raw);
            if (!raw.trim()) dmg(s, putS)({ cut: false });
            else if (Number.isFinite(n))
              dmg(s, putS)({ cut: true, slack: Math.min(MAX_SLACK, Math.max(1, n)) });
          }}
        />
      ),
    },
  ];
}

/**
 * BEST MOVE'S WAYS TO LOOK FOR DAMAGE
 * (`src/bestSetups.ts`): one column each, one row a field, as the Enemies
 * card — no noun for them on screen, each goes by its name. "Best move
 * plays by" picks the one in use, app-wide (the brain button's menu picks
 * it too); Add beside it copies that one. The two that ship cannot be
 * edited; the user's own are renamed in their heading, kept out of the
 * brain button's menu, and removed.
 */
function BestSetupsTable({
  m,
  put,
}: {
  m: AppConfig["battle_model"];
  put: (patch: Partial<AppConfig["battle_model"]>) => void;
}) {
  const t = useT();
  const setups = allSetups(m);
  const inUse = setupInUse(m);
  const brain = t("battle.bestStart");
  const write = (id: string) => (patch: Partial<BestSetup>) =>
    put({ setups: m.setups.map((s) => (s.id === id ? { ...s, ...patch } : s)) });
  const rows = setupRows(t);
  // Every way stays a column; a card too
  // narrow for them scrolls the table sideways under its pinned labels.
  const { onTable: fitTable, pinSx: fitPinSx } = useColumnPages();
  const label = (text: string, tip: ReactNode) => (
    <Explainer wrap tip={tip}>
      <Typography variant="label">{text}</Typography>
    </Explainer>
  );
  const fixedTip = (s: BestSetup) =>
    isShipped(s)
      ? hoverMarks(t("settings.bestSetupFixed", { add: t("settings.bestSetupAdd") }))
      : undefined;
  return (
    <Stack spacing={CONTROLS.gap.toolbar} sx={TRUNCATES}>
      <Typography variant="hint">
        {hoverMarks(t("settings.bestDamageOnly", { best: t("settings.battleModel") }))}
      </Typography>
      <FieldRow
        label={t("settings.bestPlaysBy")}
        tip={<TipContent lead={t("settings.bestPlaysByLead", { brain })} />}
      >
        <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}>
          <Select value={inUse.id} onChange={(e) => put({ setup: String(e.target.value) })}>
            {setups.map((s) => (
              <MenuItem key={s.id} value={s.id}>
                {setupName(t, s)}
              </MenuItem>
            ))}
          </Select>
          {/* A copy of the one in use: what a new one most likely starts
              from. */}
          <IconLabel label={t("settings.bestSetupAdd")} detail={t("settings.bestSetupAddDetail")}>
            <Button
              onClick={() =>
                put({
                  setups: [
                    ...m.setups,
                    // A rolled name, never "Mine 3" (as a condition's or an
                    // enemy's).
                    copySetup(
                      inUse,
                      suggestName(
                        setups.map((s) => setupName(t, s)),
                        "config",
                      ).name,
                    ),
                  ],
                })
              }
            >
              {t("settings.bestSetupAdd")}
            </Button>
          </IconLabel>
        </Stack>
      </FieldRow>
      <TableScroller stickyFirstCol>
        <Table ref={fitTable} sx={{ ...TRACKS_WIDE, ...fitPinSx }}>
          <TableHead>
            <TableRow>
              <TableCell
                sx={{
                  width: CONTROLS.numberField.bestLabelW,
                  minWidth: CONTROLS.numberField.bestLabelW,
                }}
              />
              {setups.map((s) => (
                <TableCell key={s.id}>
                  {/* The shipped names stand as fields that cannot be typed in,
                      as the Enemies card's built-in ones. */}
                  <Explainer wrap tip={fixedTip(s)}>
                    {isShipped(s) ? (
                      <TextField
                        value={setupName(t, s)}
                        disabled
                        slotProps={{ htmlInput: { "aria-label": t("settings.bestSetupName") } }}
                        sx={{ width: CONTROLS.numberField.bestCellW }}
                      />
                    ) : (
                      <NameField
                        kind="config"
                        compact
                        ariaLabel={t("settings.bestSetupName")}
                        value={s.name}
                        taken={setups.filter((o) => o.id !== s.id).map((o) => setupName(t, o))}
                        onChange={(name) => write(s.id)({ name })}
                        sx={{ width: CONTROLS.numberField.bestCellW }}
                      />
                    )}
                  </Explainer>
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.label}>
                <TableCell>{label(t(r.label), hoverMarks(r.tip))}</TableCell>
                {setups.map((s) => {
                  const off = isShipped(s);
                  const putS = write(s.id);
                  return (
                    <TableCell key={s.id}>
                      <Explainer wrap tip={fixedTip(s)}>
                        {r.whole ? (
                          <Box sx={{ ...CELL_BOX, width: CONTROLS.numberField.bestCellW }}>
                            {r.whole(s, putS, off)}
                          </Box>
                        ) : (
                          <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={CELL_BOX}>
                            {r.field?.(s, putS, off)}
                            {/* The unit's slot is reserved on every row, so
                                the table reads as one grid. */}
                            <Box
                              component="span"
                              sx={{
                                ...CELL_BOX,
                                width: CONTROLS.numberField.bestUnitW,
                                flex: "0 0 auto",
                                color: off ? "text.disabled" : undefined,
                              }}
                            >
                              {r.unit?.(s, putS, off)}
                            </Box>
                          </Stack>
                        )}
                      </Explainer>
                    </TableCell>
                  );
                })}
              </TableRow>
            ))}
            <TableRow>
              <TableCell>
                {label(
                  t("settings.bestSetupInMenu"),
                  hoverMarks(t("settings.bestSetupInMenuTip", { brain })),
                )}
              </TableCell>
              {setups.map((s) => (
                <TableCell key={s.id}>
                  <Switch
                    checked={!m.hidden_setups.includes(s.id)}
                    slotProps={{ input: { "aria-label": setupName(t, s) } }}
                    onChange={(e) =>
                      put({
                        hidden_setups: e.target.checked
                          ? m.hidden_setups.filter((id) => id !== s.id)
                          : [...m.hidden_setups, s.id],
                      })
                    }
                  />
                </TableCell>
              ))}
            </TableRow>
            {/* Only one of the user's own can go: the shipped ones are
                kept out of the menu instead. Taking one out of a list being
                edited in place does not ask (house rule). */}
            {m.setups.length > 0 && (
              <TableRow>
                <TableCell />
                {setups.map((s) => (
                  <TableCell key={s.id}>
                    {!isShipped(s) && (
                      <Button
                        variant="text"
                        onClick={() =>
                          put({
                            setups: m.setups.filter((x) => x.id !== s.id),
                            hidden_setups: m.hidden_setups.filter((id) => id !== s.id),
                          })
                        }
                      >
                        {t("settings.bestSetupRemove")}
                      </Button>
                    )}
                  </TableCell>
                ))}
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableScroller>
    </Stack>
  );
}

/** One time per turn, typed in seconds and kept in ms. */
export function BudgetRow({
  label,
  tip,
  ms,
  onChange,
}: {
  label: string;
  tip: ReactNode;
  ms: number;
  onChange: (ms: number) => void;
}) {
  const t = useT();
  return (
    <FieldRow label={label} tip={tip}>
      <NumberField
        value={ms / 1000}
        unit={t("settings.bestSecondsUnit")}
        min={MIN_BEST_BUDGET_MS / 1000}
        commitOnBlur
        onChange={(raw) => {
          const next = budgetMsIn(raw);
          if (next != null) onChange(next);
        }}
      />
    </FieldRow>
  );
}

export function BattleModelCard({
  draft,
  set,
  onError,
  part,
}: {
  /** One half of the card — the search's
   *  settings, or the fastest-win board's — as a card of its own. */
  part?: "search" | "board";
  draft: AppConfig;
  set: (patch: Partial<AppConfig>) => void;
  /** A reset whose defaults could not be read. */
  onError: (e: unknown) => void;
}) {
  const t = useT();
  const m = draft.battle_model;
  const all = useBoardModel(draft);
  const kinds = boardKinds();
  const [picked, setPicked] = useState<Kind>(PVE);
  const shown = kinds.find((k) => k.key === picked) ?? kinds[0]!;
  const kind = shown.key;
  const model = all?.[kind] ?? null;
  const put = (patch: Partial<AppConfig["battle_model"]>) =>
    set({ battle_model: { ...m, ...patch } });
  const setWeight = (f: Feature, value: number | null) => {
    const weights = { ...m.weights };
    if (value == null) delete weights[overrideKey(kind, f)];
    else weights[overrideKey(kind, f)] = value;
    put({ weights });
  };
  const search = part !== "board";
  const board = part !== "search";
  return (
    <Card
      title={part === "board" ? t("settings.bestBoard") : t("settings.battleModel")}
      tip={
        <TipContent
          lead={t("settings.battleModelTip")}
          points={[
            t("settings.battleModelPointWin"),
            t("settings.battleModelPointTime"),
            t("settings.battleModelPointBoard"),
            t("settings.battleModelPointLearn"),
          ]}
        />
      }
    >
      <Stack spacing={CONTROLS.gap.toolbar}>
        {/* The time per turn of every aim but damage: a look for damage takes
            its own from the table below. */}
        {search && (
          <BudgetRow
            label={t("settings.bestBudgetPve")}
            tip={
              <TipContent
                lead={t("settings.bestBudgetLead", BUDGET_RANGE)}
                points={[coopBudget(t)]}
              />
            }
            ms={m.pve_budget_ms}
            onChange={(pve_budget_ms) => put({ pve_budget_ms })}
          />
        )}
        {search && providers.moveAdvisor.settings(draft, set)}
        {search && <BestSetupsTable m={m} put={put} />}
        {search && (
          <SearchTreeSwitch trees={m.trees} put={(trees) => put({ trees })} onError={onError} />
        )}
        {board && (
          <Typography variant="hint" sx={{ whiteSpace: "pre-line" }}>
            {hoverMarks(t("settings.boardOnlyWin", { best: t("settings.battleModel") }))}
          </Typography>
        )}
        {board && (
          <>
            <FieldRow
              label={t("settings.boardFade")}
              tip={<TipContent lead={t("settings.boardFadeLead")} />}
            >
              <Select
                value={m.fade_days}
                onChange={(e) => put({ fade_days: Number(e.target.value) })}
              >
                {FADE_DAYS.map((n) => (
                  <MenuItem key={n} value={n}>
                    {n ? t("settings.boardDays", { n }) : t("settings.boardFadeNever")}
                  </MenuItem>
                ))}
              </Select>
            </FieldRow>
            <FieldRow
              label={t("settings.boardFrom")}
              tip={<TipContent lead={t("settings.boardFromLead")} />}
            >
              <Select
                value={m.learn_from_days}
                onChange={(e) => put({ learn_from_days: Number(e.target.value) })}
              >
                {FROM_DAYS.map((n) => (
                  <MenuItem key={n} value={n}>
                    {n ? t("settings.boardDays", { n }) : t("settings.boardFromAll")}
                  </MenuItem>
                ))}
              </Select>
            </FieldRow>
            {kinds.length > 1 && (
              <ViewTabs<Kind>
                sub
                value={kind}
                onChange={setPicked}
                ariaLabel={t("settings.boardKinds")}
                tabs={kinds.map((k) => ({ value: k.key, label: k.label(t) }))}
              />
            )}
            {/* The kinds' notes share one cell, the others hidden: the
            longer note holds the height, so switching tabs moves nothing. */}
            <Box sx={{ display: "grid" }}>
              {kinds.map((k) => (
                <Typography
                  key={k.key}
                  variant="hint"
                  aria-hidden={k !== shown}
                  sx={{
                    gridArea: "1 / 1",
                    // The catalog breaks the line after the first sentence.
                    whiteSpace: "pre-line",
                    visibility: k === shown ? "visible" : "hidden",
                  }}
                >
                  {model ? k.learned(t, Math.round(model.fights)) : t("settings.boardLearning")}
                </Typography>
              ))}
              {/* Until the model has answered, the learned note's room is held
              by a hidden copy: the line that replaces "Learning…" is longer. */}
              {!model &&
                kinds.map((k) => (
                  <Typography
                    key={`room-${k.key}`}
                    variant="hint"
                    aria-hidden
                    sx={{ gridArea: "1 / 1", whiteSpace: "pre-line", visibility: "hidden" }}
                  >
                    {k.learned(t, 0)}
                  </Typography>
                ))}
            </Box>
            {shown.features.map((f) => {
              const hand = m.weights[overrideKey(kind, f)];
              const byHand = hand != null;
              const strength = model ? strengthOf(model, f) : null;
              return (
                <FieldRow
                  key={f}
                  label={t(`settings.board.${f}` as I18nKey)}
                  tip={<TipContent lead={t(`settings.board.${f}Lead` as I18nKey)} />}
                  badge={
                    byHand ? (
                      <StatusBadge label={t("settings.boardByHand")} color="primary" />
                    ) : undefined
                  }
                >
                  <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
                    <NumberField
                      value={hand ?? (model ? Number(model.learned[f].toFixed(2)) : null)}
                      commitOnBlur
                      onChange={(raw) => setWeight(f, raw.trim() === "" ? null : Number(raw))}
                    />
                    {strength && <StrengthPips level={strength.level} words={t(strength.key)} />}
                    {byHand && (
                      <IconLabel label={t("settings.boardUseLearned")}>
                        <IconButton
                          aria-label={t("settings.boardUseLearned")}
                          onClick={() => setWeight(f, null)}
                        >
                          <UndoRounded />
                        </IconButton>
                      </IconLabel>
                    )}
                  </Stack>
                </FieldRow>
              );
            })}
            <PanelReset
              onReset={() => {
                // Only what is shown: a kind that is not keeps its own.
                const shownKeys = kinds.flatMap((k) =>
                  k.features.map((f) => overrideKey(k.key, f)),
                );
                const kept = Object.entries(m.weights).filter(([k]) => !shownKeys.includes(k));
                put({ weights: Object.fromEntries(kept) });
              }}
              name={t("settings.boardEveryWeight")}
              nameMid={t("settings.boardEveryWeightMid")}
            />
          </>
        )}
      </Stack>
    </Card>
  );
}

// A CONDITION, read DOWN: a group is a vertical RAIL
// — a coloured line down the left of its terms, solid for AND and dashed for
// OR, the operator as a pill at its top once it holds two terms (one term
// binds with nothing and shows none) — and each term is ONE fixed-height
// row of chips under it: `[subject] [metric] [when] [cmp] [value]`. A nested
// group is an indented rail among the terms. Shared by the decision board (a
// champion's IF skill priority) and the fight-rules board (IF … → give up / retry).
// One language, three hosts; `LaneVocab` says which subjects and metrics a
// host offers, so a chip that makes no sense in a lane is never on the menu
// (no "outcome" during a fight, no "skill ready" on the result screen, no
// "self" in a fight rule).
//
// EVERY subject and every metric is a picture AND its short text, all alike
// (bare glyphs beside worded chips read as a puzzle).
// Each has an icon of its own — `SUBJECT_ICON`, `METRIC_ICON`, `STAT_GLYPH`,
// beside the option lists; the chip and its menu row draw from the same
// table — ours green, theirs red. A named champion's picture is their face.
// In a row too narrow the WORDS ellipse; the pictures never shrink.
//
// A term — one condition, or a nested GROUP by the handle on its head row —
// drags to any gap of any rail of any condition of the same board: another
// rule's IF, another skill priority's IF (the host's DndContext lands it through
// `dropTerm`). Alt+↑/↓ is the key twin within a rail and Delete removes the
// focused term.

import type { FightPlace } from "./api";
import { fixed, grouped } from "./i18n/locale";
import { ChampFace } from "./champFaceParts";
import { usePlanCopyChoices, usePlanFaceSource, usePlanT } from "./champTile";
import { champPickLabel } from "./planCopies";
import { placeIsPvp } from "./fightPlace";
import { providers } from "./providers";
import {
  Fragment,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useState,
} from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import MenuItem from "@mui/material/MenuItem";
import MenuList from "@mui/material/MenuList";
import Stack from "@mui/material/Stack";
import InputAdornment from "@mui/material/InputAdornment";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import type { SvgIconComponent } from "@mui/icons-material";
import AddRounded from "@mui/icons-material/AddRounded";
import AirlineSeatFlatRounded from "@mui/icons-material/AirlineSeatFlatRounded";
import ArrowCircleDownRounded from "@mui/icons-material/ArrowCircleDownRounded";
import ArrowCircleUpRounded from "@mui/icons-material/ArrowCircleUpRounded";
import AutoAwesomeRounded from "@mui/icons-material/AutoAwesomeRounded";
import AvTimerRounded from "@mui/icons-material/AvTimerRounded";
import RepeatOneRounded from "@mui/icons-material/RepeatOneRounded";
import BadgeRounded from "@mui/icons-material/BadgeRounded";
import BarChartRounded from "@mui/icons-material/BarChartRounded";
import BookmarkRounded from "@mui/icons-material/BookmarkRounded";
import BloodtypeRounded from "@mui/icons-material/BloodtypeRounded";
import BoltRounded from "@mui/icons-material/BoltRounded";
import CasinoRounded from "@mui/icons-material/CasinoRounded";
import ChangeHistoryRounded from "@mui/icons-material/ChangeHistoryRounded";
import CompressRounded from "@mui/icons-material/CompressRounded";
import CrisisAlertRounded from "@mui/icons-material/CrisisAlertRounded";
import DataSaverOffRounded from "@mui/icons-material/DataSaverOffRounded";
import EmojiEventsRounded from "@mui/icons-material/EmojiEventsRounded";
import FavoriteRounded from "@mui/icons-material/FavoriteRounded";
import FlagRounded from "@mui/icons-material/FlagRounded";
import FlareRounded from "@mui/icons-material/FlareRounded";
import FortRounded from "@mui/icons-material/FortRounded";
import FormatListNumberedRounded from "@mui/icons-material/FormatListNumberedRounded";
import GppGoodRounded from "@mui/icons-material/GppGoodRounded";
import FilterCenterFocusRounded from "@mui/icons-material/FilterCenterFocusRounded";
import PinRounded from "@mui/icons-material/PinRounded";
import GpsFixedRounded from "@mui/icons-material/GpsFixedRounded";
import GroupRounded from "@mui/icons-material/GroupRounded";
import GroupsRounded from "@mui/icons-material/GroupsRounded";
import HandshakeRounded from "@mui/icons-material/HandshakeRounded";
import HealingRounded from "@mui/icons-material/HealingRounded";
import HeartBrokenRounded from "@mui/icons-material/HeartBrokenRounded";
import FunctionsRounded from "@mui/icons-material/FunctionsRounded";
import HourglassBottomRounded from "@mui/icons-material/HourglassBottomRounded";
import ToggleOffRounded from "@mui/icons-material/ToggleOffRounded";
import ToggleOnRounded from "@mui/icons-material/ToggleOnRounded";
import LayersRounded from "@mui/icons-material/LayersRounded";
import HowToRegRounded from "@mui/icons-material/HowToRegRounded";
import LinkRounded from "@mui/icons-material/LinkRounded";
import LocalFireDepartmentRounded from "@mui/icons-material/LocalFireDepartmentRounded";
import LocalHospitalRounded from "@mui/icons-material/LocalHospitalRounded";
import LockRounded from "@mui/icons-material/LockRounded";
import LoopRounded from "@mui/icons-material/LoopRounded";
import MonitorHeartRounded from "@mui/icons-material/MonitorHeartRounded";
import MoodBadRounded from "@mui/icons-material/MoodBadRounded";
import OfflineBoltRounded from "@mui/icons-material/OfflineBoltRounded";
import PersonPinRounded from "@mui/icons-material/PersonPinRounded";
import PersonRounded from "@mui/icons-material/PersonRounded";
import PersonSearchRounded from "@mui/icons-material/PersonSearchRounded";
import PersonalInjuryRounded from "@mui/icons-material/PersonalInjuryRounded";
import RemoveModeratorRounded from "@mui/icons-material/RemoveModeratorRounded";
import ReplayRounded from "@mui/icons-material/ReplayRounded";
import ReplyRounded from "@mui/icons-material/ReplyRounded";
import ScheduleRounded from "@mui/icons-material/ScheduleRounded";
import ShieldRounded from "@mui/icons-material/ShieldRounded";
import SportsKabaddiRounded from "@mui/icons-material/SportsKabaddiRounded";
import SportsMmaRounded from "@mui/icons-material/SportsMmaRounded";
import StadiumRounded from "@mui/icons-material/StadiumRounded";
import HeightRounded from "@mui/icons-material/HeightRounded";
import TimelapseRounded from "@mui/icons-material/TimelapseRounded";
import TransformRounded from "@mui/icons-material/TransformRounded";
import BeachAccessRounded from "@mui/icons-material/BeachAccessRounded";
import VerticalAlignBottomRounded from "@mui/icons-material/VerticalAlignBottomRounded";
import VerticalAlignTopRounded from "@mui/icons-material/VerticalAlignTopRounded";
import gameSurface from "./gameSurface";
import {
  ChoiceChip,
  DragGrip,
  DropGap,
  REVEALS_ON_ROW,
  RowBin,
  RowMore,
  TruthDot,
  verdictKey,
  type Choice,
} from "./choiceChip";
import { clipCond, clipPut, clipTake, useClipKind } from "./clipboard";
import {
  RowMenu,
  rowMenuProps,
  type MenuAt,
  IconLabel,
  isMenuKey,
  menuUnder,
  MenuHint,
  MenuRow,
  moveRows,
  PickMenuHeading,
  useAllMenu,
  useTypedDraft,
  useEditLock,
  TruncatedText,
  ValueRow,
  AnchoredPanel,
  StatName,
  markName,
} from "./components";
import { clampValue, SIDE_MAX, valueSpec, valueText, type ValueSpec } from "./condValues";
import { CMP_WORD, condReadOut, statReadOut } from "./condReadOut";
import { CondPalette } from "./condPalette";
import { GameIcon } from "./icons";
import { NamedChampChip, NamedChampEditor, type NamedCast } from "./namedChampPick";
import { slotInForm } from "./kits";
import { fullName } from "./stats";
import { EFFECT_DESCRIPTIONS } from "./effectDescriptions";
import { tNodes, type I18nKey, type TranslateFn } from "./i18n";
import { EffectGridPanel, type EffectGridEntry } from "./effectGrid";
import { droppable, type DropProps } from "./dnd";
import {
  COND_OR_COLOR,
  CONTROLS,
  FONTS,
  NAMED_COND_COLOR,
  ROW_NOT_LINE_CLASS,
  ROW_REVEAL_CLASS,
  rowGlyphClass,
  STAT_COLOR_BY_NAME,
  EFFECT_CATEGORY_COLOR,
} from "./theme";
import {
  CMP_LABEL,
  STATUS_FAMILIES,
  condLabel,
  effectCategory,
  effectIconId,
  effectLabel,
  effectTierName,
  effectTierPct,
  isSetEffect,
  freshTermIds,
  mapConds,
  moveTerm,
  CAST_CLOCKS,
  CHIMERA_AT,
  CHIMERA_FORMS,
  CHIMERA_FORM_LABEL,
  chimeraFormCount,
  chimeraTimeLabel,
  type ChimeraForm,
  TRIAL_FORMS,
  TRIAL_FORM_LABEL,
  TRIAL_TIER_LABEL,
  champCopies,
  metricLabel,
  statLabel,
  newCond,
  addOutside,
  moveIn,
  moveOut,
  otherOp,
  outlineMoves,
  removeTerm,
  takeApart,
  groupOne,
  withNot,
  readsCounted,
  startCount,
  stopCount,
  stopsIntoCount,
  termAlone,
  withCount,
  type UnitCount,
  withOff,
  subjectLabel,
  champKey,
  groupCondText,
  inlineRef,
  mentionsSelf,
  refLabel,
  termLabel,
  type ChampRef,
  type Cmp,
  type Cond,
  type CondDetail,
  type CondGroup,
  type CondRef,
  type CondTerm,
  type EvalInput,
  type MetricRef,
  type NamedCond,
  type PlanSkill,
  type Protected,
  type SubjectRef,
  type UnitPick,
  type RankReading,
  LOWEST_HP,
  type CastClock,
  type TrialChain,
  wholeSide,
} from "./plans";
import { MenuIcon } from "./menuIcons";
import { saveTemplateRow } from "./condTemplateUi";

const STAT_FIELDS: string[] = gameSurface.battle.statFields;

/** A condition line said whole (`condReadOut`), a stat it reads named in
 *  the stat's own colour, as every stat list names it. */
export function condReadOutNode(t: TranslateFn, c: Cond, place: FightPlace | null): ReactNode {
  const read = statReadOut(t, c, place);
  if (read == null) return condReadOut(t, c, place);
  const said = tNodes(t, "cond.read.stat", read.slots, {
    stat: <StatName stat={read.stat} name={statLabel(t, read.stat)} />,
  });
  return c.not ? tNodes(t, "condText.not", {}, { cond: said }) : said;
}

/** The effect icon as it shows on the battle board, by family: square art
 *  in a hairline frame tinted by category (the board's own look). */
export function EffectGlyph({
  family,
  size = CONTROLS.plans.unit.effect,
}: {
  family: string;
  size?: number;
}) {
  const cat = effectCategory(family);
  // Decorative beside the name: the fallback letter must not join the
  // row's accessible name ("P Poison").
  return (
    <Box
      component="span"
      aria-hidden
      sx={{
        display: "inline-flex",
        lineHeight: 0,
        border: CONTROLS.hairline,
        borderRadius: CONTROLS.microRadius,
        borderColor: (cat && EFFECT_CATEGORY_COLOR[cat]) ?? "divider",
        overflow: "hidden",
      }}
    >
      <GameIcon
        kind="effect"
        id={effectIconId(family)}
        size={size}
        fallback={effectLabel(family).slice(0, 1)}
      />
    </Box>
  );
}

/** A chooser key: the family, or "family#tierId" for one tier of it. */
export type EffectPick = { kind: string; tier?: number };
export function effectKey(p: EffectPick): string {
  return p.tier != null ? `${p.kind}#${p.tier}` : p.kind;
}
export function parseEffectKey(key: string): EffectPick {
  const [kind, tier] = key.split("#");
  return tier ? { kind, tier: Number(tier) } : { kind };
}

/** Does the family offer an "any tier" row — tiers told apart by a
 *  MAGNITUDE, or by a NAME (Fear / True Fear, Veil / Perfect Veil)? */
function isTiered(family: string): boolean {
  const f = STATUS_FAMILIES.find((x) => x.family === family);
  return !!(f?.tiers || f?.tierNames);
}

function effectTip(t: TranslateFn, family: string, tier?: number): ReactNode {
  const cat = effectCategory(family);
  const what = t(
    cat === "buff"
      ? "cond.effect.buff"
      : cat === "debuff"
        ? "cond.effect.debuff"
        : cat === "neutral"
          ? "cond.effect.status"
          : "cond.effect.statusUnknown",
  );
  const desc = EFFECT_DESCRIPTIONS[family];
  const text = desc ? t(desc) : null;
  const pct = tier != null ? effectTierPct(family, tier) : null;
  // One WHOLE line per case: a language decides for itself where the tier
  // qualifier sits, so nothing is spliced onto the category word here.
  const line =
    pct != null
      ? t("cond.effect.whatTier", { what, pct })
      : tier == null && isTiered(family)
        ? t("cond.effect.whatAnyTier", { what })
        : what;
  return (
    <Stack>
      <Typography variant="heading">{effectLabel(family, tier)}</Typography>
      <Typography variant="hint">{line}</Typography>
      {text && <Typography variant="hint">{text}</Typography>}
    </Stack>
  );
}

/**
 * The same chooser as the shared catalogue grid (`EffectGrid`): one row per family, its tiers — by magnitude or by name —
 * and "any tier" as the row's buttons, an untiered family as one press.
 * Families the preview's units carry that the catalogue lacks lead, in a
 * group of their own.
 */
function effectGridEntries(t: TranslateFn, seen: string[]): EffectGridEntry[] {
  const known = new Set(STATUS_FAMILIES.map((f) => f.family));
  const entry = (family: string, group?: string): EffectGridEntry => {
    const f = STATUS_FAMILIES.find((x) => x.family === family);
    const tiered = !!(f?.tiers || f?.tierNames);
    return {
      key: family,
      name: effectLabel(family),
      kind: effectCategory(family) ?? "neutral",
      icon: <EffectGlyph family={family} />,
      search: family,
      detail: effectTip(t, family),
      note: isSetEffect(family) ? t("cond.effect.setBonus") : undefined,
      group,
      options: tiered
        ? [
            ...f!.ids.map((id) => ({
              value: effectKey({ kind: family, tier: id }),
              label: effectTierName(family, id) ?? `${effectTierPct(family, id) ?? id}%`,
              aria: effectLabel(family, id),
            })),
            {
              value: effectKey({ kind: family }),
              label: t("cond.effect.anyTier"),
              aria: t("cond.effect.anyTierOf", { name: effectLabel(family) }),
            },
          ]
        : [{ value: effectKey({ kind: family }), aria: effectLabel(family) }],
    };
  };
  const extra = [...new Set(seen)].filter((k) => k && !known.has(k)).sort();
  return [
    ...extra.map((k) => entry(k, t("cond.effect.groupSeen"))),
    ...STATUS_FAMILIES.map((f) => entry(f.family)),
  ];
}

/**
 * "Which copy?" — shown only when the preview's side holds more than one
 * of the champion (or a copy is already named): "Kael I", "Kael II", as the
 * whole app numbers them; "any copy" = the first one found.
 */
export function CopyChip({
  copies,
  champ,
  side,
  onPick,
}: {
  copies: number;
  champ: ChampRef;
  side: "ally" | "enemy";
  onPick: (nth: number | undefined) => void;
}) {
  const t = usePlanT();
  const copyChoices = usePlanCopyChoices();
  const { nth } = champ;
  if (copies < 2 && nth == null) return null;
  return (
    <ChoiceChip
      ariaLabel={t("cond.copy.aria")}
      label={nth ? champPickLabel(t, champ, side) : t("cond.copy.any")}
      options={[
        { key: "", label: t("cond.copy.any"), detail: t("cond.copy.anyDetail") },
        ...copyChoices(champ, side, Math.max(copies, nth ?? 0, 2)),
      ]}
      value={nth ? String(nth) : ""}
      onPick={(k) => onPick(k === "" ? undefined : Number(k))}
      tip={t("cond.copy.tip")}
    />
  );
}

/** The chip that names an effect: icon + in-game name, the menu above. */
export function EffectChip({
  value,
  seen,
  onPick,
  ariaLabelKey = "cond.effect.chip",
  compact = false,
}: {
  value: EffectPick;
  seen: string[];
  onPick: (pick: EffectPick) => void;
  /** A catalog KEY, not text — the chip is named where it renders. */
  ariaLabelKey?: I18nKey;
  /** The chip before it already names the effect: once one is picked, show
   *  its glyph alone (the name stays in the hover). */
  compact?: boolean;
}) {
  const bare = compact && !!value.kind;
  const t = usePlanT();
  return (
    <ChoiceChip
      ariaLabel={t(ariaLabelKey)}
      icon={value.kind ? <EffectGlyph family={value.kind} /> : undefined}
      label={bare ? null : value.kind ? effectLabel(value.kind, value.tier) : t("cond.effect.pick")}
      compact={bare}
      tone={value.kind ? "plain" : "bad"}
      editor={(close) => (
        <EffectGridPanel
          entries={effectGridEntries(t, seen)}
          picked={(family) => (value.kind === family ? effectKey(value) : null)}
          onPick={(_, k) => {
            if (k != null) onPick(parseEffectKey(k));
            close();
          }}
        />
      )}
      tip={value.kind ? effectTip(t, value.kind, value.tier) : t("cond.effect.tip")}
    />
  );
}

/** Which host a condition sits in — decides the vocabulary. */
export type Lane = "plan" | "during" | "atEnd";

export type CondCtx = {
  lane: Lane;
  /** The loaded preview, for "which copy" pickers; null = none. */
  input: EvalInput | null;
  /** Skill metrics are ACTOR-relative in a team plan, so the chooser offers
   *  generic slots A1..An — this is n. 0 = no skill metrics (fight rules). */
  skillSlots: number;
  /** How many copies of a champion the TEAM being edited fields — the acting
   *  condition's copy chip; absent = count from the preview instead. */
  copiesOf?: (typeId: number) => number;
  /** The team being edited and where it fights — whom a chip that names a
   *  champion offers; absent = only the shown board is known. */
  cast?: NamedCast;
  /** Effect families seen on units in the loaded preview — offered beside
   *  the catalogue, so a boss-only status the list does not know can still
   *  be named. */
  effectKinds: string[];
  /** The evaluator's answers for this preview, if one is loaded. */
  trace: { truth: Map<string, boolean | null>; values: Map<string, CondDetail> } | null;
  /** A unit is being dragged from the preview board — subject and value
   *  chips light. */
  unitDrag: boolean;
  /** A condition term in flight — a condition or a nested group — or null.
   *  Every rail of the board opens its gaps for it, but the rails INSIDE a
   *  dragged group: a group never lands in itself. */
  termDrag: { id: string; rootId: string } | null;
  /** The terms of a rail stand SIDE BY SIDE, wrapping, instead of one under
   *  another (the Skill priorities card's toggle): a long condition costs the tree
   *  width rather than height. The rail's line, pill and "+" are the same. */
  across?: boolean;
  /** A line that does not fit WRAPS onto a second row, each chip keeping
   *  its whole text, instead of cutting its chips short (the named condition's editor, read at any width). */
  wrap?: boolean;
  /** The team's named conditions — what a named line says, and what it can
   *  be switched to. Absent = none known here. */
  named?: NamedCtx;
  /** This condition is a TARGET's (`where`): subject "target" — the unit
   *  being weighed — leads the list. Absent = nobody is being weighed. */
  weighs?: boolean;
  /** The counting group these lines stand in (`CondGroup.count`): subject
   *  "each of them" leads the list, and its lines leave that chip out, as
   *  the group's head says whom. Set by the rail itself. */
  counts?: UnitCount;
};

/** Named conditions as a board offers them (`NamedCond`). */
export type NamedCtx = {
  list: readonly NamedCond[];
  /** Gives a group a name, nested or whole — the host writes the whole team at once
   *  (`nameGroup`). Absent = groups are not named from here. */
  onName?: (groupId: string) => void;
  /** Opens a named condition's editor. Absent = not edited from here. */
  onEdit?: (id: string) => void;
  /** Keeps a line, a group or a whole condition as a template
   *  (`SaveTemplateDialog`). Absent = nothing is kept from here: the
   *  manual's examples, whose edits reach nothing. */
  onTemplate?: (term: CondTerm) => void;
};

/** What the board's drop targets read when a unit lands on a chip: the
 *  SUBJECT chip names that unit as who the condition is about, the VALUE
 *  chip compares against that unit's own reading of the metric. */
export type SubjectDrop = { zone: "chip"; accept: "subject" | "value"; id: string };

/** A condition term in flight — a host adds this to its own drag union. */
export type TermDrag = { kind: "term"; id: string; rootId: string; label: string };

/** A gap of a rail: before the term now at `index` of group `groupId`. */
export type TermGapDrop = { zone: "termGap"; rootId: string; groupId: string; index: number };

/** The host's half of a term drop. `roots` is every condition the board
 *  holds (each rule's IF, each skill priority's IF); the answer is the ones the move
 *  changed, by root id — one when the term stayed in its condition, two when
 *  it crossed into another. Null = refused (`moveTerm`), nothing changes. */
export function dropTerm(
  roots: CondGroup[],
  drag: TermDrag,
  drop: TermGapDrop,
): Map<string, CondGroup> | null {
  const from = roots.find((r) => r.id === drag.rootId);
  const to = roots.find((r) => r.id === drop.rootId);
  const moved = from && to ? moveTerm(from, to, drag.id, drop.groupId, drop.index) : null;
  return moved
    ? new Map([
        [from!.id, moved.from],
        [to!.id, moved.to],
      ])
    : null;
}

/** The first condition of a term (at any depth) a PLACE has no words for —
 *  a subject or a metric its menus do not offer ("outcome" during the
 *  battle, "the unit weighed" outside a target's IF).
 *  What a paste and a drop ask before a term lands; null = all legal.
 *  `weighs` = the place is a target's IF (`CondCtx.weighs`), `counts` = it
 *  stands in a counting group. */
export function strandedIn(
  t: TranslateFn,
  term: CondTerm,
  lane: Lane,
  skillSlots: number,
  weighs = false,
  counts = false,
): Cond | null {
  if (term.t === "group") {
    for (const x of term.terms) {
      const c = strandedIn(t, x, lane, skillSlots, weighs, counts || term.count != null);
      if (c) return c;
    }
    return null;
  }
  // A named condition's line crosses anywhere; its lines are asked where
  // they are written.
  if (term.t === "ref") return null;
  const offers = (subject: SubjectRef, metric: MetricRef) =>
    (subject.s === "same" ||
      subjectOptions(t, lane, weighs, counts).some((o) => o.key === subjKey(subject))) &&
    metricOptions(t, lane, subject.s === "same" ? term.subject : subject, skillSlots).some(
      (o) => o.key === metricKey(metric),
    );
  const legal =
    offers(term.subject, term.metric) &&
    (term.value.v !== "ref" || offers(term.value.subject, term.value.metric));
  return legal ? null : term;
}

/** The host's half of a unit drop: the condition whose chip took the unit
 *  now names it — as its subject, or as whose value it compares against
 *  (the left-hand metric mirrored, the comparison everybody means: "my SPD
 *  against theirs"). Conditions at any depth; the rest come back as they are. */
export function bindUnitDrop(
  root: CondGroup,
  drop: SubjectDrop,
  side: "ally" | "enemy",
  champ: ChampRef,
): CondGroup {
  const subject: SubjectRef = { s: side, pick: { p: "champ", ...champ } };
  return mapConds(root, (c) =>
    c.id !== drop.id
      ? c
      : drop.accept === "subject"
        ? { ...c, subject }
        : {
            ...c,
            value: { v: "ref", subject, metric: c.value.v === "ref" ? c.value.metric : c.metric },
          },
  );
}

const RAIL = CONTROLS.plans.condRail;
const ROLES = gameSurface.battle.statRoles;

// ---------------------------------- keys -------------------------------------

export type SubjKey =
  | "self"
  | "battle"
  | "same"
  | "it"
  | "counted"
  | "team"
  | "enemies"
  | `${"ally" | "enemy"}:${UnitPick["p"]}`;

export function subjKey(s: SubjectRef): SubjKey {
  if (s.s === "ally" || s.s === "enemy") return `${s.s}:${s.pick.p}`;
  return s.s;
}

export function subjFromKey(key: SubjKey, prev: SubjectRef): SubjectRef {
  if (
    key === "self" ||
    key === "battle" ||
    key === "same" ||
    key === "it" ||
    key === "counted" ||
    key === "team" ||
    key === "enemies"
  )
    return { s: key };
  const [side, pick] = key.split(":") as ["ally" | "enemy", UnitPick["p"]];
  if (pick === "atLeast")
    return {
      s: side,
      pick: { p: "atLeast", n: "pick" in prev && prev.pick.p === "atLeast" ? prev.pick.n : 1 },
    };
  if (pick === "ranked")
    return {
      s: side,
      pick: "pick" in prev && prev.pick.p === "ranked" ? prev.pick : { p: "ranked", by: LOWEST_HP },
    };
  if (pick === "champ") {
    // A name stays only on its own SIDE: an enemy's name is nobody in the
    // team, so crossing over asks again rather than naming an ally "Chimera".
    const prevChamp =
      prev.s === side && prev.pick.p === "champ"
        ? prev.pick
        : { p: "champ" as const, type_id: 0, name: "" };
    return { s: side, pick: prevChamp };
  }
  return { s: side, pick: { p: "all" } };
}

/** Whose side a glyph speaks for, as its colour: green ours, red theirs —
 *  the ring colours a named champion's face wears (`SideFace`). */
type GlyphTone = "self" | "ally" | "enemy" | "neutral";
const TONE_COLOR: Record<GlyphTone, string> = {
  self: "primary.main",
  ally: "success.main",
  enemy: "error.main",
  neutral: "text.secondary",
};

type Glyph = { Icon: SvgIconComponent; color: string };

/** THE subject icons — one per subject, no two alike; the chip and its menu
 *  row both draw from here. A NAMED champion shows their face instead, once
 *  one is picked. */
const SUBJECT_ICON: Record<SubjKey, { Icon: SvgIconComponent; tone: GlyphTone }> = {
  self: { Icon: PersonPinRounded, tone: "self" },
  "ally:all": { Icon: GroupsRounded, tone: "ally" },
  "ally:ranked": { Icon: HealingRounded, tone: "ally" },
  "ally:atLeast": { Icon: PersonRounded, tone: "ally" },
  "ally:champ": { Icon: HowToRegRounded, tone: "ally" },
  "enemy:all": { Icon: SportsKabaddiRounded, tone: "enemy" },
  "enemy:ranked": { Icon: HeartBrokenRounded, tone: "enemy" },
  "enemy:atLeast": { Icon: MoodBadRounded, tone: "enemy" },
  "enemy:champ": { Icon: PersonSearchRounded, tone: "enemy" },
  team: { Icon: HandshakeRounded, tone: "ally" },
  enemies: { Icon: CrisisAlertRounded, tone: "enemy" },
  battle: { Icon: StadiumRounded, tone: "neutral" },
  same: { Icon: ReplyRounded, tone: "neutral" },
  it: { Icon: FilterCenterFocusRounded, tone: "neutral" },
  counted: { Icon: PinRounded, tone: "neutral" },
};

/** A glyph at chip size. It never shrinks: in a row too narrow for its
 *  chips the WORDS ellipse, the pictures stay. */
function ChipGlyph({ Icon, color }: Glyph) {
  return <Icon sx={{ fontSize: RAIL.glyph, color, flex: "none" }} />;
}

export function SubjectGlyph({ k }: { k: SubjKey }) {
  const { Icon, tone } = SUBJECT_ICON[k];
  return <ChipGlyph Icon={Icon} color={TONE_COLOR[tone]} />;
}

/** A subject's menu row: its words beside the icon its chip will wear. */
function subjectChoice(key: SubjKey, label: string, more: Partial<Choice> = {}): Choice {
  return { key, label, icon: <SubjectGlyph k={key} />, ...more };
}

export function subjectOptions(
  t: TranslateFn,
  lane: Lane,
  weighs = false,
  counts = false,
): Choice[] {
  // Either lane has groups that count.
  const counted = counts ? [subjectChoice("counted", t("cond.subject.counted"))] : [];
  const allies = t("cond.subject.groupAllies");
  const enemies = t("cond.subject.groupEnemies");
  const fight = t("cond.subject.groupFight");
  const units: Choice[] = [
    subjectChoice("ally:atLeast", t("cond.subject.atLeastAllies"), { group: allies }),
    subjectChoice("ally:all", t("cond.subject.everyAlly"), { group: allies }),
    subjectChoice("ally:ranked", t("cond.subject.rankedAlly"), { group: allies }),
    subjectChoice("ally:champ", t("cond.subject.namedAlly"), { group: allies }),
    subjectChoice("enemy:atLeast", t("cond.subject.atLeastEnemies"), { group: enemies }),
    subjectChoice("enemy:all", t("cond.subject.everyEnemy"), { group: enemies }),
    subjectChoice("enemy:ranked", t("cond.subject.rankedEnemy"), { group: enemies }),
    subjectChoice("enemy:champ", t("cond.subject.namedEnemy"), { group: enemies }),
  ];
  const sides = t("cond.subject.groupSides");
  const sideRows = [
    subjectChoice("team", t("cond.subject.myTeam"), { group: sides }),
    subjectChoice("enemies", t("cond.subject.theEnemies"), { group: sides }),
  ];
  if (lane === "plan") {
    // A target's own condition weighs one unit at a time. A whole side reads
    // the same for every one of them, so there it gates the whole pick — like
    // "at least 1 enemy" does — and stays offered.
    return [
      ...counted,
      ...(weighs
        ? [subjectChoice("it", t("cond.subject.it"), { group: t("cond.subject.groupMe") })]
        : []),
      subjectChoice("self", t("cond.subject.self"), { group: t("cond.subject.groupMe") }),
      ...sideRows,
      ...units,
      subjectChoice("battle", t("cond.subject.theFight"), { group: fight }),
    ];
  }
  return [
    ...counted,
    ...sideRows,
    ...units,
    subjectChoice("battle", t("cond.subject.theFight"), { group: fight }),
  ];
}

export type MetricKey = Exclude<MetricRef["m"], "stat"> | `stat:${string}`;

export function metricKey(m: MetricRef): MetricKey {
  return m.m === "stat" ? `stat:${m.stat}` : m.m;
}

export function metricFromKey(key: MetricKey, prev: MetricRef): MetricRef {
  if (key.startsWith("stat:")) return { m: "stat", stat: key.slice(5) };
  const prevKind = "kind" in prev ? prev.kind : "";
  const prevWhen = "when" in prev ? prev.when : "now";
  // The protection filter rides along between the effect metrics: an
  // "unprotected Block Debuffs" asked as a count is still about those.
  const prot = "prot" in prev ? prev.prot : undefined;
  switch (key) {
    case "effectTurns":
      return { m: "effectTurns", kind: prevKind, prot };
    case "effectTurnsSum":
      return {
        m: "effectTurnsSum",
        kind: prevKind,
        tier: "tier" in prev ? prev.tier : undefined,
        prot,
      };
    case "effectCount":
      // The tier rides along: "has Poison 5%" asked as a count is still
      // about that poison.
      return {
        m: "effectCount",
        kind: prevKind,
        tier: "tier" in prev ? prev.tier : undefined,
        prot,
      };
    case "effect":
      return { m: "effect", kind: prevKind, when: prevWhen, prot };
    case "buffCount":
    case "debuffCount":
      return { m: key, prot, ...("kinds" in prev && prev.kinds && { kinds: true as const }) };
    case "dead":
      return { m: "dead", when: prevWhen };
    case "revivable":
      return { m: "revivable" };
    case "acting":
      return prev.m === "acting" ? prev : { m: "acting", type_id: 0, name: "" };
    case "trial":
      return {
        m: "trial",
        chain: prev.m === "trial" ? prev.chain : { form: "ram", index: 0 },
        q: "tier",
      };
    case "chimeraForm":
      return prev.m === "chimeraForm" ? prev : { m: "chimeraForm", form: "ram" };
    case "skillReady":
    case "skillCooldown":
    case "skillLocked":
    case "casts":
    case "estMin":
    case "estMax":
      return { m: key, skill: "skill" in prev ? prev.skill : 0 };
    default:
      return { m: key } as MetricRef;
  }
}

/** `cond` reading `metric` instead. A yes/no reading starts as "yes" and an
 *  outcome as a win: the comparison and number the old reading had would
 *  ask something the new one cannot answer. */
export function withMetric(cond: Cond, metric: MetricRef): Cond {
  const m = metric;
  const snap =
    m.m === "skillReady" ||
    m.m === "skillLocked" ||
    m.m === "outcome" ||
    (m.m === "trial" && m.q === "done")
      ? { cmp: "eq" as const, value: { v: "lit" as const, n: m.m === "outcome" ? 0 : 1 } }
      : m.m === "dead" ||
          m.m === "revivable" ||
          m.m === "effect" ||
          m.m === "acting" ||
          m.m === "chimeraForm"
        ? { cmp: "gte" as const, value: { v: "lit" as const, n: 1 } }
        : {};
  return { ...cond, metric: m, ...snap };
}

/** The metrics a subject can carry in a lane, each beside the icon its chip
 *  will wear (`METRIC_ICON`). */
export function metricOptions(
  t: TranslateFn,
  lane: Lane,
  subject: SubjectRef,
  skillSlots: number,
): Choice[] {
  return metricRows(t, lane, subject, skillSlots).map((o) => ({
    ...o,
    icon: <MetricGlyph k={o.key as MetricKey} />,
  }));
}

/** The fight clock's readings that ignore the subject — the same number
 *  for every unit, so ranking units by one ranks nobody. */
const FIGHT_WIDE = [
  "battleTurn",
  "round",
  "wallclock",
  "alliesAlive",
  "enemiesAlive",
] as const satisfies readonly MetricKey[];

/** The readings that are a yes or a no on one unit (1 or 0). A ranking by one
 *  never rules anybody out — "highest · has effect Digestion" with no head
 *  digesting still picks one — yet read like a requirement,
 *  so a ranking does not offer them: an IF line says who must
 *  have something, "how many of an effect" ranks by it. ("dead" ranks nobody:
 *  every unit weighed is alive.) A stored ranking by one is turned into its
 *  count by the store's loader (`migrations.rs`, `rankings_read_a_number`). */
const YES_NO = [
  "dead",
  "revivable",
  "effect",
  "skillReady",
  "skillLocked",
  "acting",
] as const satisfies readonly MetricKey[];

/** A side (team / enemies) only counts and sums; a single unit reads its own
 *  state; the fight reads the clock, the counters and — at the end — the
 *  outcome. */
function metricRows(t: TranslateFn, lane: Lane, subject: SubjectRef, skillSlots: number): Choice[] {
  const side = subject.s === "team" || subject.s === "enemies";
  const fight = subject.s === "battle";
  // Health and the stats are ONE list: they are
  // all a number the unit has.
  const gStats = t("cond.metric.groupStats");
  const gEffects = t("cond.metric.groupEffects");
  const gFight = t("cond.metric.groupFight");
  const gActorSkills = t("cond.metric.groupActorSkills");
  const gKitSkills = t("cond.metric.groupKitSkills");
  const gSide = t("cond.metric.groupSide");
  const gChimera = t("cond.metric.groupChimera");
  const unitHealth: Choice[] = [
    { key: "hpPct", label: t("cond.metric.hpPct"), group: gStats },
    { key: "hp", label: t("cond.metric.hp"), group: gStats, detail: t("cond.metric.hpDetail") },
    {
      key: "maxHp",
      label: t("cond.metric.maxHp"),
      group: gStats,
      detail: t("cond.metric.maxHpDetail"),
    },
    { key: "ehp", label: t("cond.metric.ehp"), group: gStats, detail: t("cond.metric.ehpDetail") },
    {
      key: "maxHpPct",
      label: t("cond.metric.maxHpPct"),
      group: gStats,
      detail: t("cond.metric.maxHpPctDetail"),
    },
    { key: "shield", label: t("cond.metric.shield"), group: gStats },
    {
      key: "shieldPct",
      label: t("cond.metric.shieldPct"),
      group: gStats,
      detail: t("cond.metric.shieldPctDetail"),
    },
    { key: "tmPct", label: t("cond.metric.tmPct"), group: gStats },
  ];
  const unitEffects: Choice[] = [
    {
      key: "effect",
      label: t("cond.metric.hasEffect"),
      group: gEffects,
      detail: t("cond.metric.nowOrEver"),
    },
    {
      key: "effectCount",
      label: t("cond.metric.effectCount"),
      group: gEffects,
      detail: t("cond.metric.effectCountDetail"),
    },
    {
      key: "effectTurns",
      label: t("cond.metric.effectTurns"),
      group: gEffects,
      detail: t("cond.metric.effectTurnsDetail"),
    },
    {
      key: "effectTurnsSum",
      label: t("cond.metric.effectTurnsSum"),
      group: gEffects,
      detail: t("cond.metric.effectTurnsSumDetail"),
    },
    {
      key: "buffCount",
      label: t("cond.metric.buffCount"),
      group: gEffects,
      detail: t("cond.metric.countDetail"),
    },
    {
      key: "debuffCount",
      label: t("cond.metric.debuffCount"),
      group: gEffects,
      detail: t("cond.metric.countDetail"),
    },
  ];
  const unitFight: Choice[] = [
    {
      key: "dead",
      label: t("cond.metric.dead"),
      group: gFight,
      detail: t("cond.metric.nowOrEver"),
    },
    {
      key: "revivable",
      label: t("cond.metric.revivable"),
      group: gFight,
      detail: t("cond.metric.revivableDetail"),
    },
    { key: "damageTaken", label: t("cond.metric.damageTaken"), group: gFight },
  ];
  // A kit SLOT read on whichever unit the condition is about — under a team
  // plan that is the actor, and on a named enemy it is that enemy's own kit
  // ("the boss's A3 is ready"). Generic slots rather than one champion's skill
  // names, because a team plan does not know whose turn it will be.
  const kitState: Choice[] =
    skillSlots > 0
      ? [
          { key: "skillReady", label: t("cond.metric.skillReady"), group: gKitSkills },
          { key: "skillCooldown", label: t("cond.metric.skillCooldown"), group: gKitSkills },
          { key: "skillLocked", label: t("cond.metric.skillLocked"), group: gKitSkills },
          // Only our own casts are counted, so an enemy subject has none.
          ...(subject.s === "self" || subject.s === "ally"
            ? [
                {
                  key: "casts",
                  label: t("cond.metric.casts"),
                  group: gKitSkills,
                  detail: t("cond.metric.castsDetail"),
                },
              ]
            : []),
        ]
      : [];
  // The estimates are ACTOR-relative in a way the two above are not: they ask
  // what the ACTOR's skill would do TO this unit, so they only make sense
  // where an actor is on turn, and never as "the enemy's own A2".
  const estimates: Choice[] =
    skillSlots > 0
      ? [
          { key: "estMin", label: t("cond.metric.estMin"), group: gActorSkills },
          { key: "estMax", label: t("cond.metric.estMax"), group: gActorSkills },
        ]
      : [];
  // "self is [champion]" — only self can BE somebody.
  const acting: Choice[] =
    lane === "plan" && subject.s === "self"
      ? [
          {
            key: "acting",
            label: t("cond.metric.acting"),
            group: t("cond.metric.groupMe"),
            detail: t("cond.metric.actingDetail"),
          },
        ]
      : [];
  const stats: Choice[] = STAT_FIELDS.map((s) => ({
    key: `stat:${s}`,
    label: statLabel(t, s),
    group: gStats,
    ...(s === ROLES.maxHp && { detail: t("cond.stat.maxHpDetail") }),
  }));
  // "turns taken" is the one clock metric that reads the SUBJECT (a side sums
  // its units' turns, a unit reports its own), so it belongs to every subject.
  // The rest of the clock — battle turn, round, wall clock, alive counts —
  // ignores the subject, and offering it here would just duplicate the same
  // number under a second name.
  const subjectTurn: Choice = { key: "turn", label: t("cond.metric.turn"), group: gFight };
  const sideMetrics: Choice[] = [
    {
      key: "dead",
      label: t("cond.metric.dead"),
      group: gSide,
      detail: t("cond.metric.deadSideDetail"),
    },
    {
      key: "revivable",
      label: t("cond.metric.revivable"),
      group: gSide,
      detail: t("cond.metric.revivableSideDetail"),
    },
    {
      key: "effect",
      label: t("cond.metric.hasEffect"),
      group: gSide,
      detail: t("cond.metric.effectSideDetail"),
    },
    {
      key: "effectCount",
      label: t("cond.metric.effectCount"),
      group: gSide,
      detail: t("cond.metric.effectCountSideDetail"),
    },
    {
      key: "effectTurnsSum",
      label: t("cond.metric.effectTurnsSum"),
      group: gSide,
      detail: t("cond.metric.effectCountSideDetail"),
    },
    { key: "damageDealt", label: t("cond.metric.damageDealt"), group: gSide },
    { key: "damageTaken", label: t("cond.metric.damageTaken"), group: gSide },
    subjectTurn,
  ];
  // The fight's own metrics as two named runs, so the unit lanes can take
  // just the clock ones by NAME. The old code filtered them by their group's
  // TEXT ("Fight") — a language renaming that header would have made the
  // filter silently match nothing and the chips vanish.
  const affinity: Choice[] =
    lane === "plan"
      ? [
          {
            key: "affinity",
            label: t("cond.metric.affinity"),
            group: gFight,
            detail: t("cond.metric.affinityDetail"),
          },
        ]
      : [];
  const fightClock: Choice[] = [
    subjectTurn,
    ...FIGHT_WIDE.map((key) => ({ key, label: t(`cond.metric.${key}`), group: gFight })),
  ];
  const fightMetrics: Choice[] = [
    ...fightClock,
    { key: "trialsDone", label: t("cond.metric.trialsDone"), group: gChimera },
    {
      key: "trial",
      label: t("cond.metric.trialChain"),
      group: gChimera,
      detail: t("cond.metric.trialChainDetail"),
    },
    {
      key: "chimeraForm",
      label: t("cond.metric.chimeraFormPick"),
      group: gChimera,
      detail: t("cond.metric.chimeraFormDetail"),
    },
    ...(lane === "atEnd"
      ? [
          {
            key: "outcome",
            label: t("cond.metric.outcome"),
            group: t("cond.metric.groupResult"),
            detail: t("cond.metric.outcomeDetail"),
          },
        ]
      : []),
    ...affinity,
  ];
  if (side) return sideMetrics;
  if (fight) return fightMetrics;
  if (lane === "plan")
    return [
      ...acting,
      ...unitHealth,
      ...stats,
      ...unitEffects,
      ...unitFight,
      ...kitState,
      ...estimates,
      ...fightClock,
      ...affinity,
    ];
  return [...unitHealth, ...stats, ...unitEffects, ...unitFight, ...kitState, subjectTurn];
}

// ---------------------------------- glyphs -----------------------------------

/** A stat's glyph, keyed by the engine's stat name through the SSOT's roles
 *  — the same marks the champion roles wear, plus one each for the rest. A
 *  stat the table does not know wears the bar chart. */
const STAT_GLYPH: Record<string, SvgIconComponent> = {
  [ROLES.maxHp]: FavoriteRounded,
  [ROLES.attack]: LocalFireDepartmentRounded,
  [ROLES.defence]: ShieldRounded,
  [ROLES.speed]: BoltRounded,
  [ROLES.resistance]: GppGoodRounded,
  [ROLES.accuracy]: GpsFixedRounded,
  [ROLES.critChance]: CasinoRounded,
  [ROLES.critDamage]: FlareRounded,
  [ROLES.ignoreDefence]: RemoveModeratorRounded,
  [ROLES.critHeal]: LocalHospitalRounded,
};

const HP_COLOR = STAT_COLOR_BY_NAME[ROLES.maxHp];

/** The app's ONE glyph for a unit's own turns — the "turn" metric's chip,
 *  and wherever else a number of turns wants a mark instead of the word
 *  (the stats fold's trial table). */
export const TURN_ICON = ReplayRounded;

/** THE metric icons — one per metric, no two alike (the stats have their own
 *  in `STAT_GLYPH`); the chip and its menu row both draw from here. */
const METRIC_ICON: Record<Exclude<MetricRef["m"], "stat">, Glyph> = {
  hpPct: { Icon: MonitorHeartRounded, color: HP_COLOR },
  hp: { Icon: BloodtypeRounded, color: HP_COLOR },
  ehp: { Icon: FortRounded, color: HP_COLOR },
  maxHp: { Icon: HeightRounded, color: HP_COLOR },
  maxHpPct: { Icon: CompressRounded, color: HP_COLOR },
  shield: { Icon: BeachAccessRounded, color: TONE_COLOR.neutral },
  shieldPct: { Icon: DataSaverOffRounded, color: TONE_COLOR.neutral },
  tmPct: { Icon: TimelapseRounded, color: TONE_COLOR.self },
  effect: { Icon: AutoAwesomeRounded, color: TONE_COLOR.neutral },
  effectTurns: { Icon: HourglassBottomRounded, color: TONE_COLOR.neutral },
  effectTurnsSum: { Icon: FunctionsRounded, color: TONE_COLOR.neutral },
  effectCount: { Icon: LayersRounded, color: TONE_COLOR.neutral },
  buffCount: { Icon: ArrowCircleUpRounded, color: TONE_COLOR.ally },
  debuffCount: { Icon: ArrowCircleDownRounded, color: TONE_COLOR.enemy },
  acting: { Icon: BadgeRounded, color: TONE_COLOR.self },
  skillReady: { Icon: OfflineBoltRounded, color: TONE_COLOR.ally },
  skillCooldown: { Icon: AvTimerRounded, color: TONE_COLOR.neutral },
  skillLocked: { Icon: LockRounded, color: TONE_COLOR.enemy },
  casts: { Icon: RepeatOneRounded, color: TONE_COLOR.neutral },
  estMin: { Icon: VerticalAlignBottomRounded, color: TONE_COLOR.neutral },
  estMax: { Icon: VerticalAlignTopRounded, color: TONE_COLOR.neutral },
  turn: { Icon: TURN_ICON, color: TONE_COLOR.neutral },
  battleTurn: { Icon: FormatListNumberedRounded, color: TONE_COLOR.neutral },
  round: { Icon: LoopRounded, color: TONE_COLOR.neutral },
  alliesAlive: { Icon: GroupRounded, color: TONE_COLOR.ally },
  enemiesAlive: { Icon: GroupsRounded, color: TONE_COLOR.enemy },
  affinity: { Icon: ChangeHistoryRounded, color: TONE_COLOR.neutral },
  dead: { Icon: AirlineSeatFlatRounded, color: TONE_COLOR.neutral },
  revivable: { Icon: HealingRounded, color: TONE_COLOR.neutral },
  damageDealt: { Icon: SportsMmaRounded, color: TONE_COLOR.neutral },
  damageTaken: { Icon: PersonalInjuryRounded, color: TONE_COLOR.neutral },
  wallclock: { Icon: ScheduleRounded, color: TONE_COLOR.neutral },
  trialsDone: { Icon: EmojiEventsRounded, color: TONE_COLOR.neutral },
  trial: { Icon: LinkRounded, color: TONE_COLOR.neutral },
  chimeraForm: { Icon: TransformRounded, color: TONE_COLOR.enemy },
  outcome: { Icon: FlagRounded, color: TONE_COLOR.neutral },
};

/** A stat reading's chip label wears its stat colour, as the hover does. */
const metricColor = (k: MetricKey): string | undefined =>
  k.startsWith("stat:") ? STAT_COLOR_BY_NAME[k.slice(5)] : undefined;

export function MetricGlyph({ k }: { k: MetricKey }) {
  if (!k.startsWith("stat:")) return <ChipGlyph {...METRIC_ICON[k as keyof typeof METRIC_ICON]} />;
  const stat = k.slice(5);
  return (
    <ChipGlyph
      Icon={STAT_GLYPH[stat] ?? BarChartRounded}
      color={STAT_COLOR_BY_NAME[stat] ?? TONE_COLOR.neutral}
    />
  );
}

/** A champion's face at chip size, ringed by SIDE — green an ally, red an
 *  enemy — since one champion can stand on both. */
function SideFace({
  side,
  typeId,
  name,
}: {
  side: "ally" | "enemy";
  typeId: number;
  name: string;
}) {
  return (
    <Box
      component="span"
      sx={{
        display: "inline-flex",
        lineHeight: 0,
        flex: "none",
        border: CONTROLS.hairline,
        borderColor: TONE_COLOR[side],
        borderRadius: CONTROLS.circle,
      }}
    >
      {/* The chip IS her face (`useSubjectFace`): the portrait in it opens
          nothing more. */}
      <ChampFace
        champ={{ typeId }}
        name={name}
        source={{ k: "noCard", why: "inCard" }}
        menu={false}
      >
        <GameIcon
          kind="hero"
          id={typeId}
          size={CONTROLS.plans.faceChip}
          fallback={name.slice(0, 2)}
          round
        />
      </ChampFace>
    </Box>
  );
}

/** The champion a subject's chip names, as a face (`ChoiceChip`'s `face`):
 *  the card the plan's other faces of her open. Undefined for a subject that
 *  names nobody. */
function useSubjectFace() {
  const sourceOf = usePlanFaceSource();
  return (s: SubjectRef) => {
    const c = namedChamp(s);
    return c
      ? { champ: { typeId: c.type_id }, name: c.name, source: sourceOf(c, c.side) }
      : undefined;
  };
}

/** A unit subject's pick, of kind `p`; null for a side, the fight, "self"… */
function pickOf<P extends UnitPick["p"]>(s: SubjectRef, p: P): Extract<UnitPick, { p: P }> | null {
  return (s.s === "ally" || s.s === "enemy") && s.pick.p === p
    ? (s.pick as Extract<UnitPick, { p: P }>)
    : null;
}

/** The champion a subject NAMES, once one is picked — the one subject whose
 *  chip wears a face and a name of its own. */
function namedChamp(s: SubjectRef): (ChampRef & { side: "ally" | "enemy" }) | null {
  const champ = pickOf(s, "champ");
  return champ?.type_id ? { ...champ, side: s.s as "ally" | "enemy" } : null;
}

/** "any" for one, "at least n" from two: the usual case reads as itself. */
function atLeastWord(t: TranslateFn, n: number): string {
  return n === 1 ? t("cond.pick.any") : t("cond.pick.atLeast", { n });
}

/** What a subject's chip wears: ALWAYS a picture and its short text (a bare glyph beside worded chips read as a puzzle). A
 *  named champion is their face and their name; every other subject its own
 *  icon (`SUBJECT_ICON`) and its words. */
function subjectChip(
  t: TranslateFn,
  s: SubjectRef,
  sideOnly = false,
): { icon: ReactNode; label: string } {
  const champ = namedChamp(s);
  return champ
    ? {
        icon: <SideFace side={champ.side} typeId={champ.type_id} name={champ.name} />,
        label: champ.name,
      }
    : {
        icon: <SubjectGlyph k={subjKey(s)} />,
        // `sideOnly`: the line's own subject, where "at least n" and a
        // ranking name the side and their own chips beside it say how many,
        // or which one. A value's subject has no such chips: its words say all.
        label:
          sideOnly && (pickOf(s, "atLeast") || pickOf(s, "ranked"))
            ? t(s.s === "ally" ? "cond.subject.sideAlly" : "cond.subject.sideEnemy")
            : subjectWords(t, s),
      };
}

/** The subject in words — the hover's line and the chip's accessible name. */
function subjectWords(t: TranslateFn, s: SubjectRef): string {
  if ((s.s === "ally" || s.s === "enemy") && s.pick.p === "champ")
    // name-mark-allow: the chip's own label and its aria name; the name is the chip
    return t("cond.subject.namedLabel", {
      // The model's own `"ally"` / `"enemy"` is a KIND, not copy — it takes
      // a key per side rather than being interpolated raw.
      side: t(s.s === "ally" ? "cond.subject.sideAlly" : "cond.subject.sideEnemy"),
      who: s.pick.name ? champPickLabel(t, s.pick, s.s) : t("cond.subject.pickShort"),
    });
  return subjectLabel(t, s);
}

// ---------------------------------- rails ------------------------------------

/**
 * A group as a RAIL: the line down the left says how its terms bind (solid
 * primary = AND, dashed lavender = OR), the pill at its top says it in a
 * word and flips it, every term is one row under it, and the "+" at its foot
 * adds a line. A NESTED rail is a BRACKET — its line capped top and bottom —
 * and where it meets a sibling the outer rail's word stands between them, so
 * two ANDs inside an OR read as two (one unbroken bar
 * read as one group). The top rail, while it binds, has a "++" beside its
 * "+": a line OUTSIDE everything (`addOutside`).
 *
 * The moves between levels — Move in, Move out, Take apart, removing — act
 * on the whole CONDITION (`top`), because they change more than one rail
 * (`plans.ts`, "the outline"). A chip, the operator and the order within a
 * rail stay this rail's own edits. Every term has one menu, kept by the rail
 * it stands in: the grip's click or a right-click opens it.
 *
 * Read ACROSS (`CondCtx.across`) the same parts stand side by side and wrap:
 * the pill leads, the terms follow it, the "+" closes the run.
 */
export function GroupChips({
  group,
  onChange,
  ctx: around,
  top,
  held = false,
  onRemove,
  onSwitch,
  onFlipAll,
  onNot,
  onStep,
  onMenu,
  emptyMark,
}: {
  group: CondGroup;
  onChange: (g: CondGroup) => void;
  ctx: CondCtx;
  /** The whole condition and its write. Absent = this IS the root. */
  top?: { root: CondGroup; onRoot: (g: CondGroup) => void };
  /** This group is inside the group being dragged (its own rails stay shut). */
  held?: boolean;
  /** Takes the whole nested group out of its parent — the head row's bin.
   *  The root group has no parent and passes none. */
  onRemove?: () => void;
  /** Switches the nested group off or on (`all` = its siblings too). The
   *  root IS the condition: to rest it, switch its skill priority off. */
  onSwitch?: (all: boolean) => void;
  /** "All of them" (Ctrl/⌘-click or right-click on the pill): gives every
   *  SIBLING group — the ones nested in the same parent — this operator.
   *  Absent on the root, which has no siblings. */
  onFlipAll?: (op: "and" | "or") => void;
  /** Negates the nested group or stops (`all` = every sibling group takes
   *  its new state). The root negates itself. */
  onNot?: (all: boolean) => void;
  /** Alt+↑/↓ on the head row: one place up or down its parent's rail. */
  onStep?: (dir: -1 | 1) => void;
  /** Opens the menu the PARENT rail keeps for this group. */
  onMenu?: (at: MenuAt) => void;
  /** What this condition MEANS while no line of it is on — empty, or every
   *  line switched off — where that is a state someone wants, not a slip
   *  (an IN line's IF, empty = never in that phase). It stands on the rail
   *  as a chip of its own, a value the condition has, with its reason in
   *  the hover. Absent = the "add one" warning. */
  emptyMark?: { label: string; tip: string };
}) {
  // Re-renders on a store's tick, then reads that store directly: the
  // React Compiler would cache the read (stale paste, hold, Drive label).
  "use no memo";
  const tr = usePlanT();
  const { count } = group;
  const ctx = count ? { ...around, counts: count } : around;
  const root = top?.root ?? group;
  const setRoot = top?.onRoot ?? onChange;
  const nested = top != null;
  /** A move between levels; refused (null) = nothing changes. The term it
   *  moved gets the keyboard back in the rail it landed in. */
  const move = (next: CondGroup | null, focus?: string) => {
    if (!next) return;
    setRoot(next);
    if (focus) refocusTerm(focus);
  };
  const setTerm = (i: number, t: CondTerm) =>
    onChange({ ...group, terms: group.terms.map((x, j) => (j === i ? t : x)) });
  const moveWithin = (i: number, dir: -1 | 1) => {
    const to = i + dir;
    if (to < 0 || to >= group.terms.length) return;
    const terms = [...group.terms];
    [terms[i], terms[to]] = [terms[to], terms[i]];
    onChange({ ...group, terms });
  };
  const fresh = () => {
    const c = newCond();
    // A target's line is about the target, a counting group's about the unit
    // counted; a rule's first subject is the team, not "self" — there is no
    // self.
    if (ctx.counts || ctx.weighs)
      return {
        ...c,
        subject: ctx.counts ? { s: "counted" as const } : { s: "it" as const },
        metric: { m: "hpPct" as const },
        cmp: "lt" as const,
        value: { v: "lit" as const, n: 50 },
      };
    return ctx.lane === "plan"
      ? c
      : {
          ...c,
          subject: { s: "team" as const },
          metric: { m: "dead" as const, when: "ever" as const },
          cmp: "gte" as const,
          value: { v: "lit" as const, n: 1 },
        };
  };
  const truth = ctx.trace?.truth.get(group.id);
  const named = ctx.named?.list ?? [];
  // ---- the term menu: the moves, then the clipboard (right-click or the
  // grip's click). A term taken out settles the group it left (`removeTerm`).
  const clip = useClipKind();
  const [menu, setMenu] = useState<({ i: number } & MenuAt) | null>(null);
  // A clipped line this place has no words for stays on the clipboard: the
  // paste rows dim and say which line (`strandedIn`).
  const clipped = menu && clip === "cond" ? clipCond() : null;
  const pasteMisfit =
    clipped && strandedIn(tr, clipped, ctx.lane, ctx.skillSlots, ctx.weighs, ctx.counts != null);
  /** Pastes the clipboard's condition so it stands at `at` in this rail. */
  const pasteAt = (at: number) => {
    const item = clipTake();
    if (item?.kind !== "cond") return;
    onChange({
      ...group,
      terms: [...group.terms.slice(0, at), item.term, ...group.terms.slice(at)],
    });
  };
  const removeAt = (i: number) => move(removeTerm(root, group.terms[i].id));
  // Switched off, a term stays and no longer counts. `all` is the app's
  // gesture for every sibling: the rail's other terms take the new state.
  const switchTerm = (i: number, all: boolean) => {
    const off = !group.terms[i].off;
    onChange({
      ...group,
      terms: group.terms.map((x, j) => (all || j === i ? withOff(x, off) : x)),
    });
  };
  // NOT on a term; `all` gives it to every sibling of the same KIND — a
  // line's to the rail's lines, a group's to its groups.
  const notTerm = (i: number, all: boolean) => {
    const term = group.terms[i];
    const not = !term.not;
    onChange({
      ...group,
      terms: group.terms.map((x, j) => (j === i || (all && x.t === term.t) ? withNot(x, not) : x)),
    });
  };
  // A nested group drags as a whole by the handle on its head row; the root
  // IS the condition and stays where it is.
  const isDragging = ctx.termDrag?.id === group.id;
  // The gaps open for a term of ANY condition of the board — but never
  // inside the group in flight, which cannot land in itself. They take no
  // room (`DropGap`), so a drag shifts nothing.
  const inFlight = held || ctx.termDrag?.id === group.id;
  const showGaps = ctx.termDrag != null && !inFlight;
  const gap = (index: number) => {
    const data: TermGapDrop = {
      zone: "termGap",
      rootId: root.id,
      groupId: group.id,
      index,
    };
    return (
      showGaps && <DropGap id={`termgap:${group.id}:${index}`} data={data} upright={ctx.across} />
    );
  };
  // ONE term binds with nothing, so its group shows no AND / OR;
  // the pill comes with the second term. The rail's line and
  // inset stay, so the first term does not move sideways when it does. A
  // nested group keeps the head row even then: its handle lives there.
  const binds = group.terms.length > 1;
  // ...and its rail is DRAWN as AND whatever its stored operator:
  // a dashed OR line under one term said a difference that
  // makes none. The operator itself stays, for when a second term comes.
  const and = group.op === "and" || !binds;
  const opColor = and ? "primary.main" : COND_OR_COLOR;
  // A NEGATED group keeps its head row whatever it holds: the NOT is there.
  const negated = group.not === true;
  // The top rail's "++": while the pointer is on it, the whole rail wears
  // the outline of the group it would open.
  const [outsideLit, setOutsideLit] = useState(false);
  const joins = otherOp(group.op);
  const outsideBtn = !nested && binds && (
    <AddOutsideButton
      op={joins}
      onLit={setOutsideLit}
      onAdd={() => {
        const c = fresh();
        setOutsideLit(false);
        move(addOutside(root, c), c.id);
      }}
    />
  );
  const lock = useEditLock();
  const headKeys = (e: ReactKeyboardEvent) => {
    if (!ownKey(e)) return; // the pills keep their keys
    if (lock != null && !isMenuKey(e)) return; // a locked team: its menu only
    if (e.altKey && e.key === "ArrowRight") move(moveIn(root, group.id), group.id);
    else if (e.altKey && e.key === "ArrowLeft") move(moveOut(root, group.id), group.id);
    else if (e.altKey && e.key === "ArrowUp") onStep?.(-1);
    else if (e.altKey && e.key === "ArrowDown") onStep?.(1);
    else if (e.key === "Delete") onRemove?.();
    else if (isNotKey(e)) onNot?.(false);
    else if (isMenuKey(e) && onMenu) onMenu(menuUnder(e.currentTarget));
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const menuTerm = menu ? group.terms[menu.i] : undefined;
  const menuSays = menuTerm ? outlineMoves(root, menuTerm.id) : null;
  // What a term's menu says about NAMES: a group can be given one, a named
  // line can be written out in place or opened for editing.
  const onTemplate = ctx.named?.onTemplate;
  const namedRows = (term: CondTerm, i: number): ReactNode[] =>
    [
      ...namingRows(term, i),
      // Any line or group: kept as a template, for any team to copy.
      onTemplate &&
        saveTemplateRow(tr, "template", () => {
          setMenu(null);
          // A template is read anywhere: outside this group nobody is counted.
          onTemplate(termAlone(root, term.id) ?? term);
        }),
    ].filter(Boolean);
  const namingRows = (term: CondTerm, i: number): ReactNode[] => {
    const nc = ctx.named;
    if (!nc) return [];
    const pick = (f: () => void) => () => {
      setMenu(null);
      f();
    };
    if (term.t === "group" && nc.onName && !readsCounted(term)) {
      const onName = nc.onName;
      return [
        <MenuRow
          key="name"
          icon={<MenuIcon of="nameCondition" />}
          label={tr("named.nameGroup")}
          detail={lock ?? tr("named.nameGroupDetail")}
          disabled={lock != null}
          onClick={pick(() => onName(term.id))}
        />,
      ];
    }
    if (term.t !== "ref") return [];
    const written = inlineRef(term, nc.list);
    const onEdit = nc.onEdit;
    return [
      <MenuRow
        key="inline"
        icon={<MenuIcon of="unlinkCondition" />}
        label={tr("named.inline")}
        detail={lock ?? tr("named.inlineDetail")}
        disabled={!written || lock != null}
        onClick={pick(() => written && setTerm(i, written))}
      />,
      ...(onEdit
        ? [
            <MenuRow
              key="edit"
              icon={<MenuIcon of="edit" />}
              label={tr("named.edit")}
              onClick={pick(() => onEdit(term.ref))}
            />,
          ]
        : []),
    ];
  };
  const termRows =
    menu && menuTerm && menuSays
      ? termMenuRows(tr, menuTerm, menuSays, {
          close: () => setMenu(null),
          up: menu.i > 0 ? () => moveWithin(menu.i, -1) : null,
          down: menu.i < group.terms.length - 1 ? () => moveWithin(menu.i, 1) : null,
          in: () => move(moveIn(root, menuTerm.id), menuTerm.id),
          out: () => move(moveOut(root, menuTerm.id), menuTerm.id),
          apart: () => move(takeApart(root, menuTerm.id)),
          not: () => notTerm(menu.i, false),
          stopsInto: stopsIntoCount(root, menuTerm.id),
          count:
            menuTerm.t === "ref"
              ? null
              : menuTerm.t === "group" && menuTerm.count
                ? () => move(stopCount(root, menuTerm.id))
                : () => move(startCount(root, menuTerm.id)),
          group:
            menuTerm.t === "group"
              ? null
              : { run: () => move(groupOne(root, menuTerm.id)), op: otherOp(group.op) },
        })
      : null;
  const menuIsGroup = menuTerm?.t === "group";
  return (
    <Box
      role={nested ? "group" : undefined}
      aria-label={nested ? tr("cond.group.aria") : undefined}
      // A nested group arrives whole (`useArrivals`); the root arrives with
      // whatever holds it.
      data-arrive={nested ? group.id : undefined}
      // A nested group is a thing with a menu: the one its PARENT rail keeps.
      {...(nested && onMenu ? rowMenuProps(tr("cond.menu.group"), onMenu) : {})}
      sx={{
        position: "relative",
        minWidth: 0,
        pl: RAIL.inset,
        borderLeft: RAIL.bar,
        borderLeftStyle: and ? "solid" : "dashed",
        borderColor: opColor,
        ...(nested && {
          "&::before, &::after": {
            content: '""',
            position: "absolute",
            left: -RAIL.bar,
            width: RAIL.cap,
            borderTop: RAIL.bar,
            borderTopStyle: and ? "solid" : "dashed",
            borderColor: opColor,
          },
          "&::before": { top: 0 },
          "&::after": { bottom: 0 },
        }),
        ...(ctx.across && {
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          columnGap: CONTROLS.gap.toolbar,
        }),
        ...(outsideLit && {
          outline: RAIL.bar,
          outlineStyle: joins === "and" ? "solid" : "dashed",
          outlineColor: joins === "and" ? "primary.main" : COND_OR_COLOR,
          outlineOffset: RAIL.bar,
        }),
        ...(isDragging && { opacity: CONTROLS.plans.ghost.left }),
        ...(group.off && { opacity: CONTROLS.dimmedOpacity }),
      }}
    >
      {(binds || nested || negated || count) && (
        <Stack
          direction="row"
          data-term={nested ? group.id : undefined}
          tabIndex={nested ? 0 : undefined}
          onKeyDown={nested ? headKeys : undefined}
          sx={{
            alignItems: "center",
            gap: CONTROLS.gap.wrap,
            // A counting head holds chips, as tall as a line's.
            height: count ? RAIL.term : RAIL.pillRow,
            borderRadius: CONTROLS.microRadius,
            "&:focus-visible": {
              outline: `${CONTROLS.plans.insert}px solid`,
              outlineColor: "primary.main",
            },
            ...REVEALS_ON_ROW,
          }}
        >
          {nested && (
            <DragGrip
              id={`term:${group.id}`}
              data={
                {
                  kind: "term",
                  id: group.id,
                  rootId: root.id,
                  label: tr("cond.groupPlaceholder"),
                } satisfies TermDrag
              }
              label={tr("cond.group.drag")}
            />
          )}
          {binds && (
            <OpPill
              op={group.op}
              onFlip={(all) => {
                const next = and ? "or" : "and";
                if (all && onFlipAll) onFlipAll(next);
                else onChange({ ...group, op: next });
              }}
              siblings={onFlipAll != null}
            />
          )}
          {/* NOT, beside the word it negates. It waits for the pointer while
              it is off, and stays in sight — and in the way — while it is on. */}
          <NotPill
            on={negated}
            // The ROOT's NOT is the only way to negate the whole condition —
            // it has no menu — so the card's row buttons never hide it.
            glyph={nested}
            siblings={onNot != null}
            onFlip={(all) => (onNot ? onNot(all) : onChange(withNot(group, !negated)))}
          />
          {count && (
            <CountChips
              count={count}
              onChange={(next) => onChange(withCount(group, next))}
              onStop={() => move(stopCount(root, group.id))}
              stopsInto={stopsIntoCount(root, group.id)}
            />
          )}
          <Box sx={{ flex: 1 }} />
          {nested && ctx.trace && truth !== undefined && (
            <TruthDot value={truth} tip={count && groupTip(tr, group, ctx.trace, named)} />
          )}
          {onSwitch && (
            <OffSwitch
              off={group.off === true}
              onLabel={tr("cond.group.switchOn")}
              offLabel={tr("cond.group.switchOff")}
              detail={tr("cond.switchOffDetail")}
              onSwitch={onSwitch}
            />
          )}
          {onRemove && <RowBin row label={tr("cond.deleteGroup")} onClick={onRemove} />}
          {nested && onMenu && <RowMore onOpen={onMenu} />}
        </Stack>
      )}
      {group.terms.map((term, i) => (
        <Fragment key={term.id}>
          {/* Where a nested rail meets a sibling, the word that binds them —
              read down, where brackets stack; across, the pill says it. */}
          {!ctx.across && i > 0 && (term.t === "group" || group.terms[i - 1].t === "group") && (
            <Stack
              direction="row"
              aria-hidden
              sx={{
                alignItems: "center",
                gap: CONTROLS.gap.wrap,
                height: RAIL.joint,
                color: opColor,
              }}
            >
              <Typography variant="label" sx={{ fontWeight: 700, color: "inherit" }}>
                {tr(and ? "cond.op.and" : "cond.op.or")}
              </Typography>
              <Box
                sx={{
                  flex: 1,
                  maxWidth: RAIL.jointRule,
                  borderTop: CONTROLS.hairline,
                  borderTopStyle: and ? "solid" : "dashed",
                  borderColor: "currentColor",
                  opacity: CONTROLS.dimmedOpacity,
                }}
              />
            </Stack>
          )}
          {gap(i)}
          {term.t !== "group" ? (
            <TermRow
              term={term}
              rootId={root.id}
              ctx={ctx}
              onChange={(c) => setTerm(i, c)}
              onRemove={() => removeAt(i)}
              onSwitch={(all) => switchTerm(i, all)}
              onNot={(all) => notTerm(i, all)}
              onMove={(dir) => moveWithin(i, dir)}
              onIn={() => move(moveIn(root, term.id), term.id)}
              onOut={() => move(moveOut(root, term.id), term.id)}
              onMenu={(at) => setMenu({ i, ...at })}
            />
          ) : (
            <GroupChips
              group={term}
              onChange={(g) => setTerm(i, g)}
              ctx={ctx}
              top={{ root, onRoot: setRoot }}
              held={inFlight}
              onRemove={() => removeAt(i)}
              onSwitch={(all) => switchTerm(i, all)}
              onFlipAll={(op) =>
                onChange({
                  ...group,
                  terms: group.terms.map((x) => (x.t === "group" ? { ...x, op } : x)),
                })
              }
              onNot={(all) => notTerm(i, all)}
              onStep={(dir) => moveWithin(i, dir)}
              onMenu={(at) => setMenu({ i, ...at })}
            />
          )}
        </Fragment>
      ))}
      {gap(group.terms.length)}
      {emptyMark && group.terms.every((x) => x.off) ? (
        <Stack direction="row" sx={{ alignItems: "center", height: RAIL.term }}>
          {/* A WORD, not a chip: it has nothing to
              pick, and a chip with an empty list promises a choice. */}
          <IconLabel label={emptyMark.tip}>
            <Typography variant="hint" noWrap>
              {emptyMark.label}
            </Typography>
          </IconLabel>
        </Stack>
      ) : (
        group.terms.length === 0 && (
          // A condition whose last term was dragged away: it says what that
          // means rather than standing there as a bare "+".
          <Stack direction="row" sx={{ alignItems: "center", height: RAIL.term }}>
            <TruncatedText variant="warn" text={tr("cond.emptyRail")} />
          </Stack>
        )
      )}
      <Stack direction="row" sx={{ alignItems: "center", height: RAIL.foot }}>
        <AddTermButton
          fresh={fresh}
          ctx={ctx}
          onAdd={(c) => onChange({ ...group, terms: [...group.terms, c] })}
        />
        {outsideBtn}
      </Stack>
      <RowMenu
        at={menu}
        onClose={() => setMenu(null)}
        heading={tr(
          menuIsGroup
            ? "cond.menu.group"
            : menuTerm?.t === "ref"
              ? "cond.menu.named"
              : "cond.menu.term",
        )}
        name={
          menuTerm && menuTerm.t !== "group"
            ? termLabel(tr, menuTerm, ctx.named?.list ?? [])
            : undefined
        }
        change={
          menu && menuTerm && termRows
            ? [...termRows.change, ...namedRows(menuTerm, menu.i)]
            : undefined
        }
        arrange={termRows?.arrange}
        clip={{
          cut: () => {
            if (!menu) return;
            clipPut({ kind: "cond", term: group.terms[menu.i] });
            removeAt(menu.i);
          },
          copy: () => menu && clipPut({ kind: "cond", term: group.terms[menu.i] }),
          paste:
            clip !== "cond" || !menu
              ? { why: tr("cond.clip.pasteNoCond") }
              : pasteMisfit
                ? { why: tr("cond.fit.notHere", { line: condLabel(tr, pasteMisfit) }) }
                : { above: () => pasteAt(menu.i), below: () => pasteAt(menu.i + 1) },
          // Fresh ids, clipboard untouched: what `clipTake` hands a paste.
          duplicate: () => {
            if (!menu) return;
            const src = group.terms[menu.i];
            if (!src) return;
            const copy = freshTermIds(structuredClone(src));
            onChange({
              ...group,
              terms: [...group.terms.slice(0, menu.i + 1), copy, ...group.terms.slice(menu.i + 1)],
            });
          },
        }}
        onOff={
          menu && menuTerm
            ? {
                off: menuTerm.off === true,
                label: tr(
                  menuIsGroup
                    ? menuTerm.off
                      ? "cond.group.switchOn"
                      : "cond.group.switchOff"
                    : menuTerm.off
                      ? "cond.switchOn"
                      : "cond.switchOff",
                ),
                run: () => switchTerm(menu.i, false),
                all: () => switchTerm(menu.i, true),
              }
            : undefined
        }
        del={
          menu
            ? {
                label: tr(menuIsGroup ? "cond.deleteGroup" : "cond.delete"),
                run: () => removeAt(menu.i),
              }
            : undefined
        }
      />
    </Box>
  );
}

/** What "Stop counting" leaves its lines asking about. */
const stopDetail = (stopsInto: boolean) =>
  stopsInto ? "cond.count.stopInsideDetail" : "cond.count.stopDetail";

/** A counting group's own chips, after its AND / OR: how many, and of whom.
 *  The second also ends the counting, the only way to on a whole condition,
 *  which has no menu. */
function CountChips({
  count,
  onChange,
  onStop,
  stopsInto,
}: {
  count: UnitCount;
  onChange: (count: UnitCount) => void;
  onStop: () => void;
  /** `stopsIntoCount` of this group. */
  stopsInto: boolean;
}) {
  const t = usePlanT();
  const sides = {
    enemy: t("cond.count.enemies", { n: count.n }),
    ally: t("cond.count.allies", { n: count.n }),
  };
  return (
    <>
      <ChoiceChip
        ariaLabel={t("cond.count.aria")}
        label={t("cond.pick.atLeast", { n: count.n })}
        options={Array.from({ length: Math.max(SIDE_MAX, count.n) }, (_, i) => ({
          key: String(i + 1),
          label: t("cond.pick.atLeast", { n: i + 1 }),
        }))}
        value={String(count.n)}
        onPick={(k) => onChange({ ...count, n: Number(k) })}
        tip={t("cond.count.groupTip")}
      />
      <ChoiceChip
        ariaLabel={t("cond.count.whoAria")}
        icon={<SubjectGlyph k={`${count.side}:atLeast`} />}
        label={sides[count.side]}
        options={[
          { key: "enemy", label: sides.enemy, icon: <SubjectGlyph k="enemy:atLeast" /> },
          { key: "ally", label: sides.ally, icon: <SubjectGlyph k="ally:atLeast" /> },
          { key: "stop", label: t("cond.count.stop"), detail: t(stopDetail(stopsInto)) },
        ]}
        value={count.side}
        onPick={(k) =>
          k === "stop" ? onStop() : onChange({ ...count, side: k as UnitCount["side"] })
        }
        tip={t("cond.count.groupTip")}
      />
    </>
  );
}

/** Whether a key on a term row (or a group's head) is the row's to take:
 *  pressed on the row itself, or Alt+an arrow pressed on one of its chips —
 *  a chip has no use for those, and a line just edited keeps the focus on the
 *  chip last picked. Never from a field, and never from a chip's menu, which
 *  React bubbles here from its portal but the DOM does not hold. */
function ownKey(e: ReactKeyboardEvent): boolean {
  if (e.target === e.currentTarget) return true;
  const el = e.target as HTMLElement;
  return (
    e.altKey &&
    e.key.startsWith("Arrow") &&
    e.currentTarget.contains(el) &&
    el.tagName !== "INPUT" &&
    el.tagName !== "TEXTAREA"
  );
}

/** N negates the focused term — with no modifier, so Ctrl+N stays the
 *  browser's and Alt+N nobody's. */
function isNotKey(e: ReactKeyboardEvent): boolean {
  return (e.key === "n" || e.key === "N") && !e.ctrlKey && !e.metaKey && !e.altKey;
}

/** Puts the keyboard back on a term a move re-parented: React mounts it
 *  afresh in its new rail once the condition is written, a frame or a few
 *  later, and until then the old row still holds the focus. */
function refocusTerm(id: string, tries = 10) {
  requestAnimationFrame(() => {
    const el = document.querySelector<HTMLElement>(`[data-term="${CSS.escape(id)}"]`);
    if (el && el !== document.activeElement) el.focus();
    else if (tries > 0) refocusTerm(id, tries - 1);
  });
}

/** The AND/OR/NOT words a reason names, each from that control's own label. */
function opSlots(t: TranslateFn) {
  return { and: t("cond.op.and"), or: t("cond.op.or"), not: t("cond.not.label") };
}

/** The term menu's own rows, above the clipboard: Move up, Move down, Move
 *  in, Move out, Take apart (a group) and NOT. The line under each verb is `outlineMoves`'s —
 *  what the move does from where the term stands, or why it cannot. */
function termMenuRows(
  t: TranslateFn,
  term: CondTerm,
  says: NonNullable<ReturnType<typeof outlineMoves>>,
  run: {
    close: () => void;
    /** Null at that end of the rail. */
    up: (() => void) | null;
    down: (() => void) | null;
    in: () => void;
    out: () => void;
    apart: () => void;
    not: () => void;
    /** `stopsIntoCount` of this term. */
    stopsInto: boolean;
    /** Count who meets this, or stop; null where nothing can be counted. */
    count: (() => void) | null;
    /** Make a group of this one line; null for a group. `op` is how the
     *  next line will join it. */
    group: { run: () => void; op: "and" | "or" } | null;
  },
): { arrange: ReactNode[]; change: ReactNode[] } {
  const pick = (f: () => void) => () => {
    run.close();
    f();
  };
  const ops = opSlots(t);
  const arrange: ReactNode[] = [
    ...moveRows(t, {
      first: !run.up,
      last: !run.down,
      keys: true,
      move: (by) => pick((by < 0 ? run.up : run.down) ?? (() => {}))(),
    }),
    <MenuRow
      key="in"
      icon={<MenuIcon of="moveIn" />}
      label={t("cond.move.in")}
      detail={t(says.in.say, ops)}
      disabled={says.in.off}
      trailing={<MenuHint>{t("cond.move.inKey")}</MenuHint>}
      onClick={pick(run.in)}
    />,
    <MenuRow
      key="out"
      icon={<MenuIcon of="moveOut" />}
      label={t("cond.move.out")}
      detail={t(says.out.say, ops)}
      disabled={says.out.off}
      trailing={<MenuHint>{t("cond.move.outKey")}</MenuHint>}
      onClick={pick(run.out)}
    />,
  ];
  const change: ReactNode[] = [];
  if (run.group) {
    const g = run.group;
    change.push(
      <MenuRow
        key="group"
        icon={<MenuIcon of="makeGroup" />}
        label={t("cond.groupOne")}
        detail={t(g.op === "and" ? "cond.groupOneAnd" : "cond.groupOneOr", ops)}
        onClick={pick(g.run)}
      />,
    );
  }
  if (says.apart)
    change.push(
      <MenuRow
        key="apart"
        icon={<MenuIcon of="takeApart" />}
        label={t("cond.apart")}
        detail={t(says.apart.say, ops)}
        disabled={says.apart.off}
        onClick={pick(run.apart)}
      />,
    );
  if (run.count) {
    const counting = term.t === "group" && term.count != null;
    change.push(
      <MenuRow
        key="count"
        icon={<MenuIcon of="countMatches" />}
        label={t(counting ? "cond.count.stop" : "cond.count.start")}
        detail={t(
          counting
            ? stopDetail(run.stopsInto)
            : term.t === "group"
              ? "cond.count.startDetail"
              : "cond.count.startLineDetail",
        )}
        onClick={pick(run.count)}
      />,
    );
  }
  change.push(
    <MenuRow
      key="not"
      icon={<MenuIcon of="negate" />}
      label={t(term.not ? "cond.not.stop" : "cond.not.negate")}
      detail={term.not ? undefined : t("cond.not.turnOnDetail")}
      dense={false}
      trailing={<MenuHint>{t("cond.not.key")}</MenuHint>}
      onClick={pick(run.not)}
    />,
  );
  return { arrange, change };
}
/**
 * THE SWITCH of a term, a group or a skill priority: off, it stays where it is and no
 * longer counts. It waits for the pointer or the focus beside the bin while
 * the thing is ON, and stays in sight while it is OFF — that is the state
 * that must not be missed. Ctrl/⌘-click or right-click gives every sibling
 * the new state (the one gesture for "all of them").
 */
export function OffSwitch({
  off,
  onLabel,
  offLabel,
  detail,
  onSwitch,
}: {
  off: boolean;
  /** What a press does while it is off ("Switch … on"), and while it is on. */
  onLabel: string;
  offLabel: string;
  detail: string;
  onSwitch: (all: boolean) => void;
}) {
  const t = usePlanT();
  const lock = useEditLock();
  const label = off ? onLabel : offLabel;
  const Glyph = off ? ToggleOffRounded : ToggleOnRounded;
  const sw = (
    <Box
      className={off ? undefined : ROW_REVEAL_CLASS}
      sx={{ display: "inline-flex", flex: "none" }}
    >
      <IconLabel
        label={label}
        detail={
          <Stack>
            {!off && <Typography variant="hint">{detail}</Typography>}
            <Typography variant="hint">{lock ?? t("gesture.doAll")}</Typography>
          </Stack>
        }
      >
        <IconButton
          aria-label={label}
          aria-pressed={!off}
          disabled={lock != null}
          onClick={(e) => onSwitch(e.ctrlKey || e.metaKey)}
          // No menu of its own: a right-click reaches
          // its row's, which turns this one off or all of them.
          sx={{ color: off ? "warning.main" : "text.secondary" }}
        >
          <Glyph sx={{ fontSize: CONTROLS.actionGlyph }} />
        </IconButton>
      </IconLabel>
    </Box>
  );
  // OFF it always shows: that state must not be missed. ON it is one of the
  // row's buttons, drawn where the surface shows them.
  return off ? sw : <span className={rowGlyphClass("switch")}>{sw}</span>;
}

/** NOT, as a pill beside the rail's AND / OR: the group then holds when its
 *  lines, bound that way, do NOT. Off, it is a faint dashed outline that
 *  waits for the pointer; on, it is filled and always there — a negated group read as
 *  a plain one is the mistake to prevent. Ctrl/⌘-click or right-click gives
 *  every sibling the new state. On a LINE (`line`) it stands only while it
 *  is on, before the first chip: turning it on is the menu's or N's, and a
 *  line without it keeps its whole width for its chips. */
function NotPill({
  on,
  onFlip,
  siblings,
  line = false,
  glyph = true,
}: {
  on: boolean;
  onFlip: (all: boolean) => void;
  siblings: boolean;
  line?: boolean;
  /** A row glyph the card's row buttons show or hide (`ROW_GLYPHS`). */
  glyph?: boolean;
}) {
  const t = usePlanT();
  const label = t(
    line
      ? on
        ? "cond.not.lineOff"
        : "cond.not.lineOn"
      : on
        ? "cond.not.turnOff"
        : "cond.not.turnOn",
  );
  const all = useAllMenu(label, onFlip);
  const lock = useEditLock();
  return (
    <Box
      // Its glyph class (`ROW_GLYPHS`); a line's while off draws nothing
      // unless the card asks for it.
      className={[
        glyph ? rowGlyphClass("not") : null,
        on ? null : ROW_REVEAL_CLASS,
        line && !on ? ROW_NOT_LINE_CLASS : null,
      ]
        .filter(Boolean)
        .join(" ")}
      sx={{ display: "inline-flex", flex: "none" }}
    >
      <IconLabel
        label={label}
        detail={
          <Stack>
            <Typography variant="hint">
              {t(
                line
                  ? on
                    ? "cond.not.lineIsOn"
                    : "cond.not.turnOnDetail"
                  : on
                    ? "cond.not.isOn"
                    : "cond.not.turnOnDetail",
              )}
            </Typography>
            {siblings && <Typography variant="hint">{t("gesture.doAll")}</Typography>}
            {lock != null && <Typography variant="hint">{lock}</Typography>}
          </Stack>
        }
      >
        <ButtonBase
          aria-label={label}
          aria-pressed={on}
          disabled={lock != null}
          onClick={(e) => onFlip(siblings && (e.ctrlKey || e.metaKey))}
          // Without siblings a right-click is the line's or group's own.
          {...(siblings ? all.bind : {})}
          sx={{
            height: RAIL.pill,
            px: CONTROLS.pad.dense,
            borderRadius: CONTROLS.badgeRadius,
            border: CONTROLS.hairline,
            borderColor: on ? "warning.main" : "divider",
            bgcolor: on ? "warning.main" : "transparent",
            color: on ? "warning.contrastText" : "text.secondary",
            typography: "label",
            fontWeight: 700,
            flex: "none",
            // Off, it is an offer the hover reveals, not a state: quieter than
            // the switch and bin beside it (too eye
            // catching), and full strength only under the pointer itself.
            ...(!on && {
              borderStyle: "dashed",
              color: "text.disabled",
              "&:hover, &:focus-visible": { color: "text.secondary" },
            }),
          }}
        >
          {t("cond.not.label")}
        </ButtonBase>
      </IconLabel>
      {siblings && all.menu}
    </Box>
  );
}

/** The operator pill at a rail's top: the word, in the rail's colour. A press
 *  flips this group; Ctrl/⌘-click or right-click gives every sibling group
 *  the new operator (the one gesture for "all of them"). */
function OpPill({
  op,
  onFlip,
  siblings,
}: {
  op: "and" | "or";
  onFlip: (all: boolean) => void;
  siblings: boolean;
}) {
  const t = usePlanT();
  const and = op === "and";
  const tip = t(and ? "cond.op.andTip" : "cond.op.orTip");
  const all = useAllMenu(tip, onFlip);
  const lock = useEditLock();
  return (
    <>
      <IconLabel label={tip} detail={lock ?? (siblings ? t("gesture.doAll") : undefined)}>
        <ButtonBase
          disabled={lock != null}
          onClick={(e) => onFlip(siblings && (e.ctrlKey || e.metaKey))}
          // Without siblings a right-click is the group's own.
          {...(siblings ? all.bind : {})}
          sx={{
            height: RAIL.pill,
            px: CONTROLS.pad.dense,
            borderRadius: CONTROLS.badgeRadius,
            border: CONTROLS.hairline,
            borderStyle: and ? "solid" : "dashed",
            borderColor: and ? "primary.main" : COND_OR_COLOR,
            color: and ? "primary.main" : COND_OR_COLOR,
            typography: "label",
            fontWeight: 700,
            flex: "none",
          }}
        >
          {t(and ? "cond.op.and" : "cond.op.or")}
        </ButtonBase>
      </IconLabel>
      {siblings && all.menu}
    </>
  );
}

/** The rail's "+", a glyph like the bin: opens the condition palette on a
 *  fresh line; Add puts the line the palette built at the end of the rail. A
 *  group is made by Move in, from two real lines. */
function AddTermButton({
  fresh,
  ctx,
  onAdd,
}: {
  fresh: () => Cond;
  ctx: CondCtx;
  /** A built line, or a template's copy (a line or a whole group). */
  onAdd: (c: CondTerm) => void;
}) {
  const t = usePlanT();
  const lock = useEditLock();
  const [anchor, setAnchor] = useState<{ el: HTMLElement; cond: Cond } | null>(null);
  return (
    <>
      <IconLabel label={t("cond.add.label")} detail={lock ?? t("cond.add.detail")}>
        <IconButton
          aria-label={t("cond.add.label")}
          onClick={(e) => setAnchor({ el: e.currentTarget, cond: fresh() })}
          disabled={lock != null}
        >
          <AddRounded sx={{ fontSize: CONTROLS.actionGlyph }} />
        </IconButton>
      </IconLabel>
      <AnchoredPanel
        anchorEl={anchor?.el ?? null}
        onClose={() => setAnchor(null)}
        label={t("cond.add.label")}
      >
        {anchor && (
          <CondPalette
            cond={anchor.cond}
            ctx={ctx}
            verb="cond.palette.add"
            onPick={(c) => {
              onAdd(c);
              setAnchor(null);
            }}
            // Templates only where the board can keep them: the manual's
            // example board changes nothing, so its palette offers none.
            onPickTerm={
              ctx.named?.onTemplate
                ? (c) => {
                    onAdd(c);
                    setAnchor(null);
                  }
                : undefined
            }
          />
        )}
      </AnchoredPanel>
    </>
  );
}

/** The TOP rail's "++", right of its "+": a line OUTSIDE everything, joined
 *  to it by the other operator (`addOutside`). Beside the "+" rather than on
 *  the rail's line (squeezed under the first one it
 *  read as a stray glyph). Pointed at or focused, it lights the outline of
 *  the group it would open. */
function AddOutsideButton({
  op,
  onAdd,
  onLit,
}: {
  /** The operator the new line joins by. */
  op: "and" | "or";
  onAdd: () => void;
  onLit: (lit: boolean) => void;
}) {
  const t = usePlanT();
  const label = t("cond.add.outside");
  const lock = useEditLock();
  return (
    <IconLabel
      label={label}
      detail={lock ?? t(op === "and" ? "cond.add.outsideAnd" : "cond.add.outsideOr", opSlots(t))}
    >
      <IconButton
        aria-label={label}
        disabled={lock != null}
        onClick={onAdd}
        onMouseEnter={() => onLit(true)}
        onMouseLeave={() => onLit(false)}
        onFocus={() => onLit(true)}
        onBlur={() => onLit(false)}
        sx={{
          "&:hover, &:focus-visible": { color: op === "and" ? "primary.main" : COND_OR_COLOR },
        }}
      >
        <Box
          component="span"
          sx={{ display: "inline-flex", "& > svg + svg": { ml: RAIL.pairOverlap } }}
        >
          <AddRounded sx={{ fontSize: RAIL.glyph }} />
          <AddRounded sx={{ fontSize: RAIL.glyph }} />
        </Box>
      </IconButton>
    </IconLabel>
  );
}

/**
 * ONE term: a fixed-height row under its rail — handle, chips, the truth dot
 * and the bin, which waits for the pointer or the focus in a box it always
 * reserves. The row takes the focus itself: Alt+↑/↓ moves it within its
 * rail, Alt+→/← one level in or out, N negates it, Delete removes it. The
 * grip's click, a right-click and the Menu key open the term menu. The
 * grip IS its menu button (no ⋯ of its own): side by side, a condition's
 * lines cannot spare the width of one more button each.
 */
function TermRow({
  term: cond,
  rootId,
  ctx,
  onChange,
  onRemove,
  onSwitch,
  onNot,
  onMove,
  onIn,
  onOut,
  onMenu,
}: {
  /** One condition, or a line that stands for a named one. */
  term: Cond | CondRef;
  rootId: string;
  ctx: CondCtx;
  onChange: (c: Cond | CondRef) => void;
  onRemove: () => void;
  /** Off or back on; `all` = the rail's other terms too. */
  onSwitch: (all: boolean) => void;
  /** Negated or not; `all` = the rail's other lines too. */
  onNot: (all: boolean) => void;
  onMove: (dir: -1 | 1) => void;
  onIn: () => void;
  onOut: () => void;
  onMenu: (at: MenuAt) => void;
}) {
  const t = usePlanT();
  const lock = useEditLock();
  const isDragging = ctx.termDrag?.id === cond.id;
  const chips =
    cond.t === "cond" ? (
      <CondChips cond={cond} onChange={onChange} ctx={ctx} />
    ) : (
      <RefChips r={cond} onChange={onChange} ctx={ctx} />
    );
  return (
    <Stack
      direction="row"
      role="group"
      aria-label={t("cond.term.aria")}
      data-term={cond.id}
      data-arrive={cond.id}
      {...rowMenuProps(t(cond.t === "ref" ? "cond.menu.named" : "cond.menu.term"), onMenu)}
      tabIndex={0}
      onKeyDown={(e) => {
        if (!ownKey(e)) return; // chips and fields keep their keys
        if (lock != null && !isMenuKey(e)) return; // a locked team: its menu only
        if (e.altKey && e.key === "ArrowUp") onMove(-1);
        else if (e.altKey && e.key === "ArrowDown") onMove(1);
        else if (e.altKey && e.key === "ArrowRight") onIn();
        else if (e.altKey && e.key === "ArrowLeft") onOut();
        else if (e.key === "Delete") onRemove();
        else if (isNotKey(e)) onNot(false);
        else if (isMenuKey(e)) onMenu(menuUnder(e.currentTarget));
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
      sx={{
        // Wrapped, the grip and the switches stand by the line's FIRST row.
        alignItems: ctx.wrap ? "flex-start" : "center",
        gap: CONTROLS.gap.wrap,
        ...(ctx.wrap ? { minHeight: RAIL.term } : { height: RAIL.term }),
        "& > *": ctx.wrap ? { minHeight: RAIL.term, alignItems: "center" } : {},
        minWidth: 0,
        borderRadius: CONTROLS.microRadius,
        ...(isDragging && { opacity: CONTROLS.plans.ghost.left }),
        ...(cond.off && { opacity: CONTROLS.dimmedOpacity }),
        "&:focus-visible": {
          outline: `${CONTROLS.plans.insert}px solid`,
          outlineColor: "primary.main",
        },
        ...REVEALS_ON_ROW,
      }}
    >
      <DragGrip
        id={`term:${cond.id}`}
        data={
          {
            kind: "term",
            id: cond.id,
            rootId,
            label: termLabel(t, cond, ctx.named?.list ?? []),
          } satisfies TermDrag
        }
        label={t("cond.term.drag")}
      />
      <NotPill on={cond.not === true} siblings line onFlip={onNot} />
      {ctx.wrap ? (
        // Only the chips wrap: the switch, bin and ⋯ stay on the first row.
        <Box
          sx={{
            flex: 1,
            minWidth: 0,
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: CONTROLS.gap.wrap,
          }}
        >
          {chips}
        </Box>
      ) : (
        chips
      )}
      <OffSwitch
        off={cond.off === true}
        onLabel={t("cond.switchOn")}
        offLabel={t("cond.switchOff")}
        detail={t("cond.switchOffDetail")}
        onSwitch={onSwitch}
      />
      {/* The more button's box is ALWAYS there, so the dots of a rail's rows
          stand in one column. */}
      <RowBin row label={t("cond.delete")} onClick={onRemove} />
      <RowMore onOpen={onMenu} />
    </Stack>
  );
}

/**
 * A named condition's line: its NAME as one chip in the named colour (the
 * menu switches it to another of the team's; the hover reads its lines),
 * then — where its lines ask about "self" — ABOUT WHOM, then its dot.
 */
function RefChips({
  r,
  onChange,
  ctx,
}: {
  r: CondRef;
  onChange: (r: CondRef) => void;
  ctx: CondCtx;
}) {
  const t = usePlanT();
  const list = ctx.named?.list ?? [];
  const def = list.find((n) => n.id === r.ref);
  const truth = ctx.trace?.truth.get(r.id);
  const name = def?.name ?? t("named.gone");
  // Whom "about whom" can name: the team's fielded champions, a copy each
  // where one is fielded twice.
  const slots = ctx.cast?.slots ?? [];
  const who = slots.flatMap((s, i): ChampRef[] => {
    const k = champKey(s.type_id);
    const all = slots.filter((x) => champKey(x.type_id) === k).length;
    const nth = slots.slice(0, i + 1).filter((x) => champKey(x.type_id) === k).length;
    if (all < 2) return nth === 1 ? [{ type_id: s.type_id, name: s.name }] : [];
    return [{ type_id: s.type_id, name: s.name, nth }];
  });
  const whoKey = (c: ChampRef | undefined) => (c ? `${champKey(c.type_id)}:${c.nth ?? ""}` : "");
  return (
    <>
      <ChoiceChip
        ariaLabel={t("named.chipAria", { name })}
        icon={<BookmarkRounded sx={{ fontSize: RAIL.glyph, color: NAMED_COND_COLOR }} />}
        label={name}
        tone={def ? "named" : "bad"}
        options={list.map((n) => ({
          key: n.id,
          label: n.name,
          detail: groupCondText(t, n.cond, list),
        }))}
        value={r.ref}
        onPick={(k) => onChange({ ...r, ref: k })}
        tip={
          def ? (
            <Stack>
              <Typography variant="heading">{def.name}</Typography>
              <Typography variant="hint">{groupCondText(t, def.cond, list)}</Typography>
            </Stack>
          ) : undefined
        }
      />
      {def && mentionsSelf(def.cond, list, new Set([def.id])) && (
        <ChoiceChip
          ariaLabel={t("named.whoAria")}
          label={r.who ? champPickLabel(t, r.who, "ally") : t("named.whoActing")}
          options={[
            { key: "", label: t("named.whoActing"), detail: t("named.whoActingDetail") },
            ...who.map((c) => ({
              key: whoKey(c),
              label: champPickLabel(t, c, "ally"),
              detail: t("named.whoChampDetail"),
            })),
          ]}
          value={whoKey(r.who)}
          onPick={(k) => {
            const { who: _was, ...rest } = r;
            const c = who.find((x) => whoKey(x) === k);
            onChange(c ? { ...rest, who: c } : rest);
          }}
          tip={t("named.whoTip")}
        />
      )}
      <Box sx={{ flex: 1 }} />
      {ctx.trace && truth !== undefined && <TruthDot value={truth} />}
    </>
  );
}

type ChipsProps = {
  cond: Cond;
  onChange: (c: Cond) => void;
  ctx: CondCtx;
};

/** One condition's chips, then a spacer and its truth dot — the inside of a
 *  term row (the row itself, its handle and its bin are `TermRow`'s). */
const CondChips = droppable<ChipsProps>(
  ({ cond }) => ({
    id: `chip:subject:${cond.id}`,
    data: { zone: "chip", accept: "subject", id: cond.id } satisfies SubjectDrop,
  }),
  CondChipsBody,
);

function CondChipsBody({ cond, onChange, ctx, dropRef, dropOver }: ChipsProps & DropProps) {
  const t = usePlanT();
  // A named champion's card, under the chip's own words.
  const faceOf = useSubjectFace();
  const { trace } = ctx;
  const detail = trace?.values.get(cond.id);
  const truth = trace?.truth.get(cond.id);
  const champPick = pickOf(cond.subject, "champ");
  const unitDrag = ctx.unitDrag;

  const words = subjectWords(t, cond.subject);
  const chip = subjectChip(t, cond.subject, true);
  const named = namedChamp(cond.subject) != null;
  // The whole line is a key rather than the label with a suffix appended to it.
  const subjectLine = (() => {
    const label = subjectLabel(t, cond.subject);
    if (!detail || !(detail.unit || detail.candidates > 1)) return label;
    return t("cond.subject.candidates", { label, n: detail.candidates });
  })();
  // A chip that shows a face says WHOSE SIDE in its hover, board or no board.
  const bound = detail
    ? detail.unit
      ? t("cond.subject.boundTo", { who: markName(fullName(detail.unit)) })
      : detail.candidates === 0
        ? t("cond.subject.nobodyMatched")
        : cond.subject.s === "team" || cond.subject.s === "enemies"
          ? t("cond.subject.wholeSide")
          : t("cond.subject.fightWide")
    : null;
  const subjectFace = faceOf(cond.subject);
  const subjectTip = (
    <Stack>
      {/* ONE heading: who the chip's face stands for, else what it bound. */}
      {(named || bound != null) && (
        <Typography variant="heading">{named ? words : bound}</Typography>
      )}
      {detail ? (
        <>
          {named && <Typography variant="hint">{bound}</Typography>}
          <Typography variant="hint">{subjectLine}</Typography>
          {unitDrag && <Typography variant="hint">{t("cond.subject.dropHere")}</Typography>}
        </>
      ) : (
        <Typography variant="hint">{t("cond.subject.dragHint")}</Typography>
      )}
    </Stack>
  );

  const valueTip =
    detail && detail.lhs != null ? (
      <ValueTip cond={cond} detail={detail} truth={truth ?? null} />
    ) : undefined;
  // The reading's chip and the whom's open the same palette: who and what
  // are picked together.
  const palette = (close: () => void) => (
    <CondPalette
      cond={cond}
      ctx={ctx}
      onPick={(c) => {
        onChange(c);
        close();
      }}
    />
  );

  return (
    <>
      <ChoiceChip
        ariaLabel={t("cond.metric.ariaNamed", {
          name: metricLabel(t, cond.metric, true),
        })}
        icon={<MetricGlyph k={metricKey(cond.metric)} />}
        label={metricLabel(t, cond.metric, true)}
        labelColor={metricColor(metricKey(cond.metric))}
        editor={palette}
        // A trace shows what the line read; otherwise the line said whole.
        tip={
          <>
            {valueTip ?? condReadOutNode(t, cond, ctx.cast?.place ?? null)}
            {notShown(cond, ctx.cast?.place ?? null, ctx.counts) && (
              <Box component="span" sx={{ display: "block" }}>
                {t("cond.notShownInPvp")}
              </Box>
            )}
          </>
        }
      />
      {/* A counting group's head says whom; the reading's chip still opens
          the same palette to ask about someone else. */}
      {cond.subject.s !== "counted" && (
        <ChoiceChip
          ariaLabel={t("cond.subject.ariaNamed", { name: words })}
          icon={chip.icon}
          label={chip.label}
          editor={palette}
          tip={subjectTip}
          face={subjectFace}
          tone={
            unitDrag
              ? dropOver
                ? "hot"
                : "plain"
              : champPick && !champPick.type_id
                ? "bad"
                : "plain"
          }
          dropRef={dropRef}
        />
      )}
      <CondTail cond={cond} onChange={onChange} ctx={ctx} />
      <Box sx={{ flex: 1 }} />
      {trace && truth !== undefined && (
        <TruthDot
          value={truth}
          tip={detail ? <ValueTip cond={cond} detail={detail} truth={truth} /> : undefined}
        />
      )}
    </>
  );
}

/** Whether a line asks something of an opponent the game does not show at
 *  `place` (`PlanReader.reads`), on either side of its compare. */
function notShown(c: Cond, place: FightPlace | null, counts?: UnitCount): boolean {
  if (!placeIsPvp(place)) return false;
  const hides = (s: SubjectRef, m: MetricRef) =>
    (s.s === "enemy" || (s.s === "counted" && counts?.side === "enemy")) &&
    !providers.planReader.reads(m.m, true);
  if (hides(c.subject, c.metric)) return true;
  if (c.value.v !== "ref") return false;
  return hides(c.value.subject.s === "same" ? c.subject : c.value.subject, c.value.metric);
}

/** The line's settings after its reading and whom: the whom's own chips
 *  (how many, ranked by what, which champion), the reading's (the effect,
 *  when, how counted), then its yes/no, or its compare and value.
 *  The line shows them, and so does the palette, so a new line is set up
 *  whole before it is added. */
export function CondTail({ cond, onChange, ctx }: ChipsProps) {
  const t = usePlanT();
  const champPick = pickOf(cond.subject, "champ");
  const atLeast = pickOf(cond.subject, "atLeast");
  const ranked = pickOf(cond.subject, "ranked")?.by ?? null;
  // Only reached from the chips of a unit subject, so the side is one.
  const setPick = (pick: UnitPick) =>
    onChange({ ...cond, subject: { s: cond.subject.s as "ally" | "enemy", pick } });
  const setRanked = (by: RankReading) => setPick({ p: "ranked", by });
  const isReady = cond.metric.m === "skillReady";
  const isLocked = cond.metric.m === "skillLocked";
  const isOutcome = cond.metric.m === "outcome";
  const isTier = cond.metric.m === "trial" && cond.metric.q === "tier";
  const isTrialDone = cond.metric.m === "trial" && cond.metric.q === "done";
  // On ONE unit "dead" and "has effect" are yes/no; only a side counts them.
  const unitSubject = !wholeSide(cond.subject) && cond.subject.s !== "battle";
  const boolMetric =
    unitSubject &&
    (cond.metric.m === "dead" || cond.metric.m === "effect" || cond.metric.m === "revivable")
      ? cond.metric.m
      : null;
  const boolYes = cond.value.v === "lit" && cond.value.n >= 1 && cond.cmp !== "eq";
  const boolOptions: Choice[] =
    boolMetric === "dead"
      ? [
          { key: "1", label: t("cond.bool.isDead") },
          { key: "0", label: t("cond.bool.isAlive") },
        ]
      : boolMetric === "revivable"
        ? [
            { key: "1", label: t("cond.bool.isRevivable") },
            { key: "0", label: t("cond.bool.isNotRevivable") },
          ]
        : [
            { key: "1", label: t("cond.bool.present") },
            { key: "0", label: t("cond.bool.absent") },
          ];
  /** The chip of a value that is 1 or 0: which of its two words holds. */
  const yesNo = (aria: I18nKey, yes: I18nKey, no: I18nKey) => {
    const on = cond.value.v === "lit" && cond.value.n >= 1;
    return (
      <ChoiceChip
        ariaLabel={t(aria)}
        label={t(on ? yes : no)}
        options={[
          { key: "1", label: t(yes) },
          { key: "0", label: t(no) },
        ]}
        value={on ? "1" : "0"}
        onPick={(k) => onChange({ ...cond, cmp: "eq", value: { v: "lit", n: Number(k) } })}
      />
    );
  };
  return (
    <>
      {/* Whom first, as the line names it: how many, which one, who. */}
      {atLeast && (
        <ChoiceChip
          ariaLabel={t("cond.count.aria")}
          label={atLeastWord(t, atLeast.n)}
          options={Array.from({ length: Math.max(SIDE_MAX, atLeast.n) }, (_, i) => ({
            key: String(i + 1),
            label: atLeastWord(t, i + 1),
          }))}
          value={String(atLeast.n)}
          onPick={(k) => setPick({ p: "atLeast", n: Number(k) })}
          tip={t("cond.count.tip")}
        />
      )}
      {ranked && <RankReadingChips by={ranked} onChange={setRanked} ctx={ctx} />}
      {champPick && (
        <CopyChip
          copies={
            ctx.input
              ? champCopies(
                  cond.subject.s === "ally" ? ctx.input.allies : ctx.input.enemies,
                  champPick.type_id,
                ).length
              : 0
          }
          champ={champPick}
          side={cond.subject.s as "ally" | "enemy"}
          onPick={(nth) =>
            onChange({
              ...cond,
              subject: {
                s: cond.subject.s as "ally" | "enemy",
                pick: { ...champPick, nth },
              },
            })
          }
        />
      )}
      {champPick && (
        <NamedChampChip
          ariaLabelKey="cond.subject.namedChampAria"
          side={cond.subject.s as "ally" | "enemy"}
          cast={ctx.cast}
          input={ctx.input}
          value={champPick}
          onPick={(pick) =>
            onChange({
              ...cond,
              subject: {
                s: cond.subject.s as "ally" | "enemy",
                pick: { p: "champ", ...pick },
              },
            })
          }
        />
      )}
      <MetricParamChip
        metric={cond.metric}
        onChange={(m) => onChange({ ...cond, metric: m })}
        ctx={ctx}
      />
      {cond.metric.m === "acting" || cond.metric.m === "chimeraForm" ? null : isReady ? (
        yesNo("cond.bool.readyAria", "cond.bool.isReady", "cond.bool.isNotReady")
      ) : isLocked ? (
        yesNo("cond.bool.lockedAria", "cond.bool.isLocked", "cond.bool.isUnlocked")
      ) : isOutcome ? (
        yesNo("cond.bool.outcomeAria", "cond.bool.isWon", "cond.bool.isLost")
      ) : boolMetric ? (
        <ChoiceChip
          ariaLabel={
            boolMetric === "dead"
              ? t("cond.bool.deadAria")
              : boolMetric === "revivable"
                ? t("cond.bool.revivableAria")
                : t("cond.bool.effectAria")
          }
          label={boolOptions[boolYes ? 0 : 1].label}
          options={boolOptions}
          value={boolYes ? "1" : "0"}
          // yes = "≥ 1" (the evaluator's 1/0), no = "= 0".
          onPick={(k) =>
            onChange({
              ...cond,
              cmp: k === "1" ? "gte" : "eq",
              value: { v: "lit", n: k === "1" ? 1 : 0 },
            })
          }
        />
      ) : isTrialDone ? (
        yesNo("cond.bool.doneAria", "cond.bool.isDone", "cond.bool.isNotDone")
      ) : (
        <>
          <ChoiceChip
            ariaLabel={t("cond.cmp.aria")}
            icon={<CmpGlyph cmp={cond.cmp} />}
            label={t(CMP_WORD[cond.cmp])}
            compact
            options={(Object.keys(CMP_LABEL) as Cmp[]).map((c) => ({
              key: c,
              label: t(CMP_WORD[c]),
              icon: <CmpGlyph cmp={c} />,
            }))}
            value={cond.cmp}
            onPick={(k) => onChange({ ...cond, cmp: k as Cmp })}
          />
          {isTier ? (
            <ChoiceChip
              ariaLabel={t("cond.tier.aria")}
              label={t(
                TRIAL_TIER_LABEL[
                  Math.max(0, Math.min(3, cond.value.v === "lit" ? cond.value.n : 0))
                ],
              )}
              options={TRIAL_TIER_LABEL.map((tier, i) => ({
                key: String(i),
                label: t(tier),
                detail: t(TRIAL_TIER_DETAIL[i]),
              }))}
              value={String(cond.value.v === "lit" ? cond.value.n : 0)}
              onPick={(k) => onChange({ ...cond, value: { v: "lit", n: Number(k) } })}
            />
          ) : (
            <ValueChip cond={cond} onChange={onChange} ctx={ctx} />
          )}
        </>
      )}
    </>
  );
}

/** What each current tier means, beside it in the tier picker: the chain is
 *  ON that tier, so the one before it is the last one done. */
const TRIAL_TIER_DETAIL = [
  "cond.tier.easyDetail",
  "cond.tier.normalDetail",
  "cond.tier.hardDetail",
  "cond.tier.allDoneDetail",
] as const satisfies readonly I18nKey[];
/** A number as the hovers show it. `?` for a value the game never showed —
 *  a symbol, not a word, so it needs no catalog entry. */
export function fmt(n: number | null): string {
  if (n == null) return "?";
  return Number.isInteger(n) ? grouped(n) : fixed(n, 1);
}

function ValueTip({
  cond,
  detail,
  truth,
}: {
  cond: Cond;
  detail: CondDetail;
  truth: boolean | null;
}) {
  const t = usePlanT();
  const verdict = t(verdictKey(truth));
  const who = detail.unit ? markName(fullName(detail.unit)) : subjectLabel(t, cond.subject);
  const metric = metricLabel(t, cond.metric);
  return (
    <Stack>
      <Typography
        variant="mono"
        sx={{
          color:
            truth === true ? "success.main" : truth === null ? "warning.main" : "text.secondary",
        }}
      >
        {t("cond.verdict.line", {
          lhs: fmt(detail.lhs),
          cmp: CMP_LABEL[cond.cmp],
          rhs: fmt(detail.rhs),
          verdict,
        })}
      </Typography>
      <Typography variant="hint">
        {detail.candidates > 1
          ? t("cond.verdict.ofDeciding", { metric, who, n: detail.candidates })
          : t("cond.verdict.of", { metric, who })}
      </Typography>
      {truth === null && <Typography variant="hint">{t("cond.verdict.unknownWhy")}</Typography>}
    </Stack>
  );
}

/** The skill tile beside a skill chip — real art when the game has shown it. */
export function SkillTile({
  skills,
  index,
  size,
  labelled = false,
}: {
  skills: PlanSkill[];
  index: number;
  size: number;
  /** The slot is written BESIDE the tile: with no art the tile stays an
   *  empty frame rather than saying "A2" a second time. */
  labelled?: boolean;
}) {
  const s = skills[index];
  const slot = labelled ? "" : skillSlot(skills, index);
  return (
    <Box
      sx={{
        width: size,
        height: size,
        flex: "none",
        overflow: "hidden",
        border: CONTROLS.hairline,
        borderColor: "divider",
        borderRadius: CONTROLS.badgeRadius,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {s ? (
        <GameIcon kind="skill" id={s.type_id} size={size} fallback={slot} />
      ) : (
        <Typography variant="label">{slot}</Typography>
      )}
    </Box>
  );
}

/** "A1" … counted within the skill's FORM, the way the game numbers a
 *  Mythical's second kit from A1 again. The id never says the form: where
 *  two forms meet in words, the hover names the form. */
export function skillSlot(skills: PlanSkill[], index: number): string {
  return `A${index < skills.length ? slotInForm(skills, index) : index + 1}`;
}

export function kitSkillName(skills: PlanSkill[], index: number): string {
  return slotNamed(skillSlot(skills, index), skills[index]?.name);
}

/** "A2 · Name", or the slot alone while no name is known — the one spelling
 *  of a slot with its name. */
export function slotNamed(slot: string, name: string | null | undefined): string {
  return name ? `${slot} · ${name}` : slot;
}

/** The two directions a ranking reads its metric in — the rows of every
 *  ranking's direction chip (a target's adds "by order" after them). */
export function rankDirChoices(t: TranslateFn): Choice[] {
  return [
    { key: "lowest", label: rankDirWord(t, "lowest") },
    { key: "highest", label: rankDirWord(t, "highest") },
  ];
}

export function rankDirWord(t: TranslateFn, dir: RankReading["dir"]): string {
  return t(dir === "highest" ? "plan.target.highestWord" : "plan.target.lowestWord");
}

/** A ranking by a reading as chips: its direction, then its metric. A ranked
 *  subject wears them, on a line's own side and on a compared value's. */
function RankReadingChips({
  by,
  onChange,
  ctx,
}: {
  by: RankReading;
  onChange: (by: RankReading) => void;
  ctx: CondCtx;
}) {
  const t = usePlanT();
  return (
    <>
      <ChoiceChip
        ariaLabel={t("plan.target.byAria")}
        label={rankDirWord(t, by.dir)}
        options={rankDirChoices(t)}
        value={by.dir}
        onPick={(k) => onChange({ ...by, dir: k as RankReading["dir"] })}
      />
      <UnitMetricChips
        ariaLabel={t("plan.target.byMetricAria")}
        metric={by.metric}
        onChange={(metric) => onChange({ ...by, metric })}
        ctx={ctx}
      />
    </>
  );
}

/**
 * A reading of ONE unit — its chip and its parameter's (which effect, which
 * stat, now or ever) — for what is not a condition: what a target's ranking
 * sorts by. The same list and the same chips a condition about "target"
 * offers, so a reading added to conditions is there too.
 */
export function UnitMetricChips({
  metric,
  onChange,
  ctx,
  ariaLabel,
}: {
  metric: MetricRef;
  onChange: (m: MetricRef) => void;
  ctx: CondCtx;
  ariaLabel: string;
}) {
  const t = usePlanT();
  // Only a reading that is a NUMBER ranks: not one that is the same for
  // every unit, and not a yes/no (`YES_NO`).
  const options = metricOptions(t, ctx.lane, { s: "it" }, ctx.skillSlots).filter(
    (o) =>
      !(YES_NO as readonly string[]).includes(o.key) &&
      !(FIGHT_WIDE as readonly string[]).includes(o.key),
  );
  return (
    <>
      <ChoiceChip
        ariaLabel={ariaLabel}
        icon={<MetricGlyph k={metricKey(metric)} />}
        label={metricLabel(t, metric, true)}
        labelColor={metricColor(metricKey(metric))}
        options={options}
        value={metricKey(metric)}
        onPick={(k) => onChange(metricFromKey(k as MetricKey, metric))}
      />
      <MetricParamChip metric={metric} onChange={onChange} ctx={ctx} />
    </>
  );
}

/** The protection filter's three answers (`Protected` in plans.ts). */
const PROT_CHOICE = {
  any: { label: "cond.prot.any", detail: "cond.prot.anyDetail" },
  open: { label: "cond.prot.open", detail: "cond.prot.openDetail" },
  protected: { label: "cond.prot.protected", detail: "cond.prot.protectedDetail" },
} as const satisfies Record<Protected | "any", { label: I18nKey; detail: I18nKey }>;

function MetricParamChip({
  metric,
  onChange,
  ctx,
}: {
  metric: MetricRef;
  onChange: (m: MetricRef) => void;
  ctx: CondCtx;
}) {
  const t = usePlanT();
  const { skillSlots, effectKinds } = ctx;
  const when =
    "when" in metric ? (
      <ChoiceChip
        ariaLabel={t("cond.when.aria")}
        label={metric.when === "ever" ? t("cond.when.ever") : t("cond.when.now")}
        options={[
          { key: "now", label: t("cond.when.now"), detail: t("cond.when.nowDetail") },
          { key: "ever", label: t("cond.when.ever"), detail: t("cond.when.everDetail") },
        ]}
        value={metric.when}
        onPick={(k) => onChange({ ...metric, when: k as "now" | "ever" })}
      />
    ) : null;
  // Shown by the metric's KIND, never by `"prot" in metric`: a saved plan
  // drops an unset filter, and the chip must still be there to set it.
  const protChip = (prot: Protected | undefined, pick: (p: Protected | undefined) => void) => (
    <ChoiceChip
      ariaLabel={t("cond.prot.aria")}
      label={t(PROT_CHOICE[prot ?? "any"].label)}
      options={(Object.keys(PROT_CHOICE) as (keyof typeof PROT_CHOICE)[]).map((key) => ({
        key,
        label: t(PROT_CHOICE[key].label),
        detail: t(PROT_CHOICE[key].detail),
      }))}
      value={prot ?? "any"}
      onPick={(k) => pick(k === "any" ? undefined : (k as Protected))}
    />
  );
  if (
    metric.m === "effectTurns" ||
    metric.m === "effectTurnsSum" ||
    metric.m === "effectCount" ||
    metric.m === "effect"
  ) {
    const turns = metric.m === "effectTurns" || metric.m === "effectTurnsSum";
    return (
      <>
        <EffectChip
          value={{ kind: metric.kind, tier: metric.tier }}
          seen={effectKinds}
          onPick={(p) => onChange({ ...metric, kind: p.kind, tier: p.tier })}
        />
        {protChip(metric.prot, (prot) => onChange({ ...metric, prot }))}
        {turns && (
          // One reading, two ways to count: the palette lists it once.
          <ChoiceChip
            ariaLabel={t("cond.turnsHow.aria")}
            label={t(metric.m === "effectTurnsSum" ? "cond.turnsHow.sum" : "cond.turnsHow.longest")}
            options={[
              {
                key: "effectTurns",
                label: t("cond.turnsHow.longest"),
                detail: t("cond.metric.effectTurnsDetail"),
              },
              {
                key: "effectTurnsSum",
                label: t("cond.turnsHow.sum"),
                detail: t("cond.metric.effectTurnsSumDetail"),
              },
            ]}
            value={metric.m}
            onPick={(k) => onChange({ ...metric, m: k as "effectTurns" | "effectTurnsSum" })}
          />
        )}
        {when}
      </>
    );
  }
  if (metric.m === "buffCount" || metric.m === "debuffCount")
    return (
      <>
        {protChip(metric.prot, (prot) => onChange({ ...metric, prot }))}
        <ChoiceChip
          ariaLabel={t("cond.kinds.aria")}
          label={t(metric.kinds ? "cond.kinds.kinds" : "cond.kinds.copies")}
          options={[
            { key: "copies", label: t("cond.kinds.copies"), detail: t("cond.kinds.copiesDetail") },
            { key: "kinds", label: t("cond.kinds.kinds"), detail: t("cond.kinds.kindsDetail") },
          ]}
          value={metric.kinds ? "kinds" : "copies"}
          onPick={(k) => {
            const { kinds: _drop, ...rest } = metric;
            onChange(k === "kinds" ? { ...rest, kinds: true } : rest);
          }}
        />
      </>
    );
  if (metric.m === "dead") return when;
  if (metric.m === "acting") {
    const copies = ctx.copiesOf
      ? ctx.copiesOf(metric.type_id)
      : ctx.input
        ? champCopies(ctx.input.allies, metric.type_id).length
        : 0;
    return (
      <>
        <ChoiceChip
          ariaLabel={t("cond.acting.aria")}
          label={metric.name || t("cond.subject.pickChampion")}
          tone={metric.type_id ? "plain" : "bad"}
          editor={(close) => (
            <NamedChampEditor
              side="ally"
              cast={ctx.cast}
              input={ctx.input}
              value={metric.type_id ? metric : null}
              label={t("cond.subject.championField")}
              onPick={(pick) => {
                onChange({ ...metric, ...pick });
                close();
              }}
            />
          )}
        />
        {metric.type_id > 0 && (
          <CopyChip
            copies={copies}
            champ={metric}
            side="ally"
            onPick={(nth) => onChange({ ...metric, nth })}
          />
        )}
      </>
    );
  }
  if (metric.m === "trial") {
    const chains: Choice[] = TRIAL_FORMS.flatMap((form) =>
      [0, 1, 2].map((index) => ({
        key: `${form}:${index}`,
        label: t("cond.trial.chainLabel", { form: TRIAL_FORM_LABEL[form], n: index + 1 }),
        group: TRIAL_FORM_LABEL[form],
      })),
    );
    const qs: Choice[] = [
      { key: "tier", label: t("cond.trial.currentTier") },
      { key: "done", label: t("cond.trial.done") },
      { key: "progress", label: t("cond.trial.progress") },
    ];
    return (
      <>
        <ChoiceChip
          ariaLabel={t("cond.trial.chainAria")}
          label={t("cond.trial.chainLabel", {
            form: TRIAL_FORM_LABEL[metric.chain.form],
            n: metric.chain.index + 1,
          })}
          options={chains}
          value={`${metric.chain.form}:${metric.chain.index}`}
          onPick={(k) => {
            const [form, index] = k.split(":");
            onChange({ ...metric, chain: { form, index: Number(index) } as TrialChain });
          }}
          tip={t("cond.trial.chainTip")}
        />
        <ChoiceChip
          ariaLabel={t("cond.trial.questionAria")}
          label={qs.find((q) => q.key === metric.q)?.label ?? ""}
          options={qs}
          value={metric.q}
          onPick={(k) => onChange({ ...metric, q: k as "tier" | "done" | "progress" })}
        />
      </>
    );
  }
  if (metric.m === "chimeraForm") {
    const count = chimeraFormCount(metric.form);
    const nthLabel = (n?: number) => chimeraTimeLabel(t, metric.form, n);
    const atLabel = (at?: number) =>
      at == null
        ? t("cond.chimera.whole")
        : at > 0
          ? t("cond.chimera.after", { n: at })
          : t("cond.chimera.before", { n: -at });
    return (
      <>
        <ChoiceChip
          ariaLabel={t("cond.chimera.formAria")}
          label={CHIMERA_FORM_LABEL[metric.form]}
          options={CHIMERA_FORMS.map((f) => ({ key: f, label: CHIMERA_FORM_LABEL[f] }))}
          value={metric.form}
          onPick={(k) => {
            const form = k as ChimeraForm;
            // A 7th Ultimate is no Ram: an out-of-range time falls back to every.
            const nth = metric.nth && metric.nth <= chimeraFormCount(form) ? metric.nth : undefined;
            onChange({ ...metric, form, nth });
          }}
        />
        <ChoiceChip
          ariaLabel={t("cond.chimera.timeAria")}
          label={nthLabel(metric.nth)}
          options={[
            { key: "0", label: nthLabel() },
            ...Array.from({ length: count }, (_, i) => ({
              key: String(i + 1),
              label: nthLabel(i + 1),
            })),
          ]}
          value={String(metric.nth ?? 0)}
          onPick={(k) => onChange({ ...metric, nth: Number(k) || undefined })}
        />
        <ChoiceChip
          ariaLabel={t("cond.chimera.turnAria")}
          label={atLabel(metric.at)}
          mono={metric.at != null}
          options={[
            { key: "all", label: atLabel() },
            ...CHIMERA_AT.map((at) => ({
              key: String(at),
              label: atLabel(at),
              detail:
                at > 0
                  ? t("cond.chimera.afterDetail", { n: at })
                  : t("cond.chimera.beforeDetail", { n: -at }),
            })),
          ]}
          value={metric.at == null ? "all" : String(metric.at)}
          onPick={(k) => onChange({ ...metric, at: k === "all" ? undefined : Number(k) })}
          tip={t("cond.chimera.turnTip")}
        />
      </>
    );
  }
  if ("skill" in metric && skillSlots > 0) {
    // Generic slots: the metric reads whichever unit the condition is ABOUT
    // — the actor under a team plan, a named enemy in a rule — so the chooser
    // cannot promise one champion's skill names. The subject is stated beside
    // it on the row, which is what says whose A2 this is.
    const none: PlanSkill[] = [];
    const skillChip = (
      <ChoiceChip
        ariaLabel={t("cond.skill.aria")}
        icon={<SkillTile skills={none} index={metric.skill} size={CONTROLS.plans.skillTile.row} />}
        label={skillSlot(none, metric.skill)}
        options={Array.from({ length: skillSlots }, (_, si) => ({
          key: String(si),
          label: t("cond.skill.kitSlot", { slot: skillSlot(none, si) }),
          icon: <SkillTile skills={none} index={si} size={CONTROLS.plans.skillTile.row} />,
        }))}
        value={String(metric.skill)}
        onPick={(k) => onChange({ ...metric, skill: Number(k) })}
        tip={t("cond.skill.tip")}
      />
    );
    if (metric.m === "estMin" || metric.m === "estMax")
      return (
        <>
          {skillChip}
          {/* One reading, two ends of the estimate: the palette lists it once. */}
          <ChoiceChip
            ariaLabel={t("cond.estHow.aria")}
            label={t(metric.m === "estMax" ? "cond.estHow.highest" : "cond.estHow.lowest")}
            options={[
              { key: "estMin", label: t("cond.estHow.lowest") },
              { key: "estMax", label: t("cond.estHow.highest") },
            ]}
            value={metric.m}
            onPick={(k) => onChange({ ...metric, m: k as "estMin" | "estMax" })}
          />
        </>
      );
    if (metric.m !== "casts") return skillChip;
    const since = metric.since;
    return (
      <>
        {skillChip}
        <ChoiceChip
          ariaLabel={t("cond.casts.sinceAria")}
          label={t(since ? CAST_SINCE_LABEL[since.clock] : "cond.casts.wholeFight")}
          options={[
            { key: "fight", label: t("cond.casts.wholeFight") },
            ...CAST_CLOCKS.map((c) => ({ key: c, label: t(CAST_SINCE_LABEL[c]) })),
          ]}
          value={since?.clock ?? "fight"}
          onPick={(k) => {
            const { since: _was, ...rest } = metric;
            onChange(
              k === "fight"
                ? rest
                : { ...rest, since: { clock: k as CastClock, from: since?.from ?? 1 } },
            );
          }}
          tip={t("cond.casts.sinceTip")}
        />
        {since && (
          <ChoiceChip
            ariaLabel={t("cond.casts.fromAria")}
            label={String(since.from)}
            mono
            compact
            editor={(close) => (
              <Box sx={{ p: CONTROLS.pad.box }}>
                <LitValueField
                  spec={FROM_SPEC}
                  value={since.from}
                  onChange={(n) => onChange({ ...metric, since: { ...since, from: n } })}
                  onEnter={close}
                />
              </Box>
            )}
          />
        )}
      </>
    );
  }
  return null;
}

/** The "since" chip's words, one whole phrase per clock. */
const CAST_SINCE_LABEL = {
  round: "cond.casts.sinceRound",
  battleTurn: "cond.casts.sinceBattleTurn",
  enemyTurn: "cond.casts.sinceEnemyTurn",
} as const satisfies Record<CastClock, I18nKey>;

/**
 * The right-hand side. A NUMBER is just the number
 * (the "a number" chip in front of it said nothing); comparing against another
 * unit's reading stays one press away — the list under the number field, or a
 * champion's face dropped on the chip. Once it compares against a unit the
 * chips for that follow: whose, which metric (and its parameters), and "a
 * number" is on the first one's menu to come back.
 */
const ValueChip = droppable<ChipsProps>(
  ({ cond }) => ({
    id: `chip:value:${cond.id}`,
    data: { zone: "chip", accept: "value", id: cond.id } satisfies SubjectDrop,
  }),
  ValueChipBody,
);

function ValueChipBody({ cond, onChange, ctx, dropRef, dropOver }: ChipsProps & DropProps) {
  const t = usePlanT();
  // A named champion's card, under the chip's own words.
  const faceOf = useSubjectFace();
  const { skillSlots, lane, unitDrag } = ctx;
  const units: Choice[] = [
    subjectChoice("same", t("cond.against.thisUnit"), {
      detail: t("cond.against.thisUnitDetail"),
    }),
    ...(lane === "plan"
      ? [
          ...(ctx.weighs ? [subjectChoice("it", t("cond.subject.it"))] : []),
          ...(ctx.counts && cond.subject.s !== "counted"
            ? [subjectChoice("counted", t("cond.subject.counted"))]
            : []),
          subjectChoice("self", t("cond.subject.self")),
        ]
      : [
          subjectChoice("team", t("cond.subject.myTeam")),
          subjectChoice("enemies", t("cond.subject.theEnemies")),
        ]),
    subjectChoice("battle", t("cond.subject.theFight")),
    subjectChoice("ally:ranked", t("cond.subject.rankedAlly")),
    subjectChoice("enemy:ranked", t("cond.subject.rankedEnemy")),
  ];
  const pickAgainst = (k: string) => {
    if (k === "abs") {
      onChange({ ...cond, value: { v: "lit", n: 0 } });
      return;
    }
    const subject = subjFromKey(
      k as SubjKey,
      cond.value.v === "ref" ? cond.value.subject : { s: "same" },
    );
    // Keep the metric when we were already comparing; else mirror the
    // left-hand metric, the most common comparison ("my SPD vs theirs").
    const metric = cond.value.v === "ref" ? cond.value.metric : cond.metric;
    onChange({ ...cond, value: { v: "ref", subject, metric } });
  };
  const tone = unitDrag && dropOver ? "hot" : "plain";
  const tip = (
    <Stack>
      <Typography variant="hint">{t("cond.against.tip")}</Typography>
      {unitDrag && <Typography variant="hint">{t("cond.subject.dropHere")}</Typography>}
    </Stack>
  );
  if (cond.value.v === "lit") {
    const n = cond.value.n;
    const spec = valueSpec(cond.metric, cond.subject, ctx.cast?.place ?? null, ctx.counts);
    const set = (v: number) => onChange({ ...cond, value: { v: "lit", n: v } });
    return (
      <ChoiceChip
        ariaLabel={t("cond.value.aria")}
        label={valueText(t, spec, n)}
        mono
        compact
        tone={tone}
        tip={tip}
        dropRef={dropRef}
        editor={(close) => (
          <Stack>
            <ValueEditor spec={spec} value={n} onChange={set} onEnter={close} />
            <Divider />
            <MenuList aria-label={t("cond.against.aria")}>
              <PickMenuHeading>{t("cond.against.aria")}</PickMenuHeading>
              {units.map((o) => (
                // menu-icon-allow: a value that draws its own icon.
                <MenuItem
                  key={o.key}
                  onClick={() => {
                    pickAgainst(o.key);
                    close();
                  }}
                  sx={{ gap: CONTROLS.gap.toolbar }}
                >
                  {o.icon}
                  {o.label}
                  {o.detail != null && <MenuHint>{o.detail}</MenuHint>}
                </MenuItem>
              ))}
            </MenuList>
          </Stack>
        )}
      />
    );
  }
  const ref = cond.value;
  // A ranked unit names its side here; its ranking chips follow.
  const chip = subjectChip(t, ref.subject, true);
  const refFace = faceOf(ref.subject);
  const refRank = pickOf(ref.subject, "ranked")?.by ?? null;
  return (
    <>
      <ChoiceChip
        ariaLabel={t("cond.against.aria")}
        icon={chip.icon}
        label={chip.label}
        options={[
          {
            key: "abs",
            label: t("cond.against.number"),
            detail: t("cond.against.numberDetail"),
          },
          ...units,
        ]}
        value={subjKey(ref.subject)}
        onPick={pickAgainst}
        tone={tone}
        face={refFace}
        tip={
          <Stack>
            {namedChamp(ref.subject) && (
              <Typography variant="heading">{subjectWords(t, ref.subject)}</Typography>
            )}
            {tip}
          </Stack>
        }
        dropRef={dropRef}
      />
      {refRank && (
        <RankReadingChips
          by={refRank}
          onChange={(by) =>
            onChange({
              ...cond,
              value: {
                ...ref,
                subject: { s: ref.subject.s as "ally" | "enemy", pick: { p: "ranked", by } },
              },
            })
          }
          ctx={ctx}
        />
      )}
      <ChoiceChip
        ariaLabel={t("cond.against.metricAria")}
        icon={<MetricGlyph k={metricKey(ref.metric)} />}
        label={metricLabel(t, ref.metric)}
        labelColor={metricColor(metricKey(ref.metric))}
        options={metricOptions(
          t,
          lane,
          ref.subject.s === "same" ? cond.subject : ref.subject,
          skillSlots,
        )}
        value={metricKey(ref.metric)}
        onPick={(k) =>
          onChange({
            ...cond,
            value: {
              ...ref,
              metric: metricFromKey(k as MetricKey, ref.metric),
            },
          })
        }
      />
      <MetricParamChip
        metric={ref.metric}
        onChange={(m) => onChange({ ...cond, value: { ...ref, metric: m } })}
        ctx={ctx}
      />
    </>
  );
}
export function groupTip(
  t: TranslateFn,
  g: CondGroup,
  trace: NonNullable<CondCtx["trace"]>,
  named: readonly NamedCond[],
): ReactNode {
  const met = g.count ? trace.values.get(g.id) : undefined;
  // Only the lines that COUNT: one switched off is not evaluated and wears no
  // truth, so listing it would read "unknown" for a line that is not there.
  const lines = g.terms
    .filter((term) => !term.off)
    .map((term) => {
      const v = trace.truth.get(term.id);
      const d = term.t === "cond" ? trace.values.get(term.id) : undefined;
      const label =
        term.t === "cond"
          ? t("cond.groupTip.condLabel", {
              subject: subjectLabel(t, term.subject),
              metric: metricLabel(t, term.metric),
              cmp: CMP_LABEL[term.cmp],
            })
          : term.t === "ref"
            ? refLabel(t, term, named)
            : t("cond.groupTip.nested");
      const verdict = t(verdictKey(v));
      return d && d.lhs != null
        ? t("cond.groupTip.lineWithValues", {
            label,
            lhs: fmt(d.lhs),
            rhs: fmt(d.rhs),
            verdict,
          })
        : t("cond.groupTip.line", { label, verdict });
    });
  return (
    <Stack>
      <Typography variant="heading">
        {t(
          g.op === "and"
            ? g.not
              ? "cond.groupTip.notAllOf"
              : "cond.groupTip.allOf"
            : g.not
              ? "cond.groupTip.noneOf"
              : "cond.groupTip.anyOf",
        )}
      </Typography>
      {met?.lhs != null && (
        <Typography variant="hint">
          {t("cond.count.matched", { n: met.lhs, all: met.candidates })}
        </Typography>
      )}
      {lines.map((l, i) => (
        <Typography key={i} variant="hint">
          {l}
        </Typography>
      ))}
    </Stack>
  );
}

/** A comparison's symbol at glyph size, in the mono face. */
function CmpGlyph({ cmp }: { cmp: Cmp }) {
  return (
    <Box component="span" sx={{ fontFamily: FONTS.mono, color: "primary.main", flex: "none" }}>
      {CMP_LABEL[cmp]}
    </Box>
  );
}

/** A window's first round or boss turn: 1 or later. */
const FROM_SPEC: ValueSpec = { unit: null, min: 1, max: null, step: 1, picks: [] };

/** The value editor: the reading's usual values as one row of presses,
 *  the least and the most marked, then the number field whose arrows step
 *  from there, and the range in words (`valueSpec`). */
function ValueEditor(props: {
  spec: ValueSpec;
  value: number;
  onChange: (n: number) => void;
  onEnter: () => void;
}) {
  const t = usePlanT();
  const { spec } = props;
  const last = spec.picks.length - 1;
  const ends = (n: number, i: number) =>
    i === 0 && n === spec.min
      ? t("cond.value.leastChip")
      : i === last && n === spec.max
        ? t("cond.value.mostChip")
        : null;
  return (
    <Stack sx={{ p: CONTROLS.pad.box, gap: CONTROLS.gap.toolbar }}>
      {spec.picks.length > 0 && (
        <ValueRow
          bare
          label={t("cond.value.picksAria")}
          value={spec.picks.includes(props.value) ? String(props.value) : null}
          onChange={(v) => props.onChange(Number(v))}
          options={spec.picks.map((n, i) => {
            const end = ends(n, i);
            return {
              value: String(n),
              label: (
                <Stack sx={{ alignItems: "center" }}>
                  <Box component="span" sx={{ fontFamily: FONTS.mono }}>
                    {valueText(t, spec, n)}
                  </Box>
                  {end != null && (
                    <Typography variant="hint" component="span" color="text.secondary">
                      {end}
                    </Typography>
                  )}
                </Stack>
              ),
            };
          })}
        />
      )}
      <LitValueField {...props} />
      <Typography variant="hint" color="text.secondary">
        {spec.max == null
          ? t("cond.value.rangeOpen", { min: valueText(t, spec, spec.min) })
          : t("cond.value.range", {
              min: valueText(t, spec, spec.min),
              max: valueText(t, spec, spec.max),
            })}
      </Typography>
    </Stack>
  );
}

/** The literal a condition compares against. Its own component so the typed
 *  draft (`useTypedDraft`) has a hook to live in: a half-typed number stays
 *  in the field until you leave it or press Enter. The arrows step by the
 *  reading's step and stop at its ends; a typed number is held to them. */
function LitValueField(props: {
  spec: ValueSpec;
  value: number;
  onChange: (n: number) => void;
  onEnter: () => void;
}) {
  const t = usePlanT();
  // DEFERRED: a report here rewrites the whole teams document and re-runs the
  // queue's admission rule (`teamsSync`), so a threshold typed as "15000"
  // would do it five times — and an intermediate value can eject a cued
  // entry. The field already commits on blur and on Enter.
  const { spec } = props;
  const field = useTypedDraft(
    String(props.value),
    (raw) => props.onChange(clampValue(spec, Number(raw) || 0)),
    true,
  );
  return (
    <TextField
      autoFocus
      type="number"
      label={t("cond.value.numberField")}
      {...field}
      slotProps={{
        htmlInput: { min: spec.min, max: spec.max ?? undefined, step: spec.step },
        input: {
          endAdornment:
            spec.unit == null ? undefined : (
              <InputAdornment position="end">{spec.unit}</InputAdornment>
            ),
        },
      }}
      onKeyDown={(e) => {
        field.onKeyDown(e);
        if (e.key === "Enter") props.onEnter();
      }}
    />
  );
}

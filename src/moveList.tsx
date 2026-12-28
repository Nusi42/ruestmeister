// The MOVE LIST — the fight written down turn by turn, the way a chess game
// is: who acted, what they cast, on whom, and what moved on the board because
// of it. One row per applied command (an extra turn is its own row, a stunned
// turn too), NEWEST FIRST (the live turn is the one
// being watched, and it must not sit at the bottom of a long scroll);
// clicking a row shows the board its turn STARTS on, and the last row the end
// (`recorderBoard`). It replaced the scrubber and the history
// strip: a lost fight is read back by scrolling the
// list to where things went downhill, not by dragging a slider.
//
// The rows come from the recorder (`recorder_history`). An EXACT row is read
// off the engine's own results for that command (the plugin's hook): the
// damage per hit, the heals, the effects with the game's resist verdict, the
// allies an ally attack called in. A row recorded without the hook is the
// diff between the two snapshots around its turn — the cast is still exact
// (the engine's command log), the numbers are the HP that moved, and a tick
// (poison, HP burn, continuous heal) is credited to the effect's producer.

import { bestLine } from "./bestMove";
import { decisionWords } from "./battleRunner";
import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import ClearAllRounded from "@mui/icons-material/ClearAllRounded";
import RefreshRounded from "@mui/icons-material/RefreshRounded";
import BlockRounded from "@mui/icons-material/BlockRounded";
import CloseRounded from "@mui/icons-material/CloseRounded";
import GroupsRounded from "@mui/icons-material/GroupsRounded";
import PersonAddAlt1Rounded from "@mui/icons-material/PersonAddAlt1Rounded";
import RemoveRounded from "@mui/icons-material/RemoveRounded";
import RestaurantRounded from "@mui/icons-material/RestaurantRounded";
import UndoRounded from "@mui/icons-material/UndoRounded";
import SpeedRounded from "@mui/icons-material/SpeedRounded";
import EmojiEventsRounded from "@mui/icons-material/EmojiEventsRounded";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { Decisions, EffectChange, FightDigest, HistoryEntry, MovedUnit } from "./api";
import {
  AutoMark,
  ColorDot,
  FRAMED,
  IconLabel,
  NAME_LOOK,
  listStepKey,
  rowMenuProps,
  SCROLL_END,
  type BadgeColor,
  type MenuAt,
  TruncatedText,
} from "./components";
import { historySkillLabel, kitSlotLabel } from "./fightHistory";
import { CopyBadge } from "./copyBadge";
import type { CopyMark } from "./copyMarks";
import { ChampFace } from "./champFaceParts";
import { MasteryIcon } from "./champIdentity";
import gameSurface from "./gameSurface";
import { GameIcon, skillForm } from "./icons";
import { tNodes, useT, type I18nKey, type TranslateFn } from "./i18n";
import { ChampName } from "./rosterPicker";
import { MASTERY_BY_ID } from "./optimizer/model";
import { manualMark } from "./pageManual";
import { effectLabel } from "./plans";
import { fmtNum } from "./stats";
import { CONTROLS, TABULAR } from "./theme";
import { propsEqual, useStableCallback } from "./uiSession";
import { windowRange } from "./windowRange";

const CATEGORIES = gameSurface.battle.effectCategories;

/** The number cells. Right-aligned and tabular so the digits stack in a
 *  straight line down the list, and free to shrink so a long figure clips
 *  inside its own column rather than pushing the whole row out of true. */
const FIGURE_CELL = {
  textAlign: "right",
  ...TABULAR,
  minWidth: 0,
  overflow: "hidden",
} as const;

/** A row's event marks — a Hydra took a champion, someone is back, someone
 *  joined — at the size of the row's other glyphs, and never squeezed: the
 *  last cell is narrow and clips what does not fit, which a word did first. */
const ROW_MARK = { fontSize: CONTROLS.moves.tmGlyph, flexShrink: 0 } as const;

/** What else a move can have done, MOST TELLING FIRST: the order its marks
 *  are drawn in, and the order the card's filter offers them in. */
export const MOVE_MARKS = ["devoured", "trial", "deaths", "kills", "revived", "arrived"] as const;
export type MoveMark = (typeof MOVE_MARKS)[number];

/** Who fell in a move, by side — each fall carries its unit's side. One line
 *  per SLOT: two copies of one champion falling together are two falls. */
export function fallenBySide(e: HistoryEntry): { ours: MovedUnit[]; theirs: MovedUnit[] } {
  const units = (own: boolean) => {
    const seen = new Set<string>();
    return e.deaths.filter((d) => {
      const key = unitKey(d.ownerId, d.id);
      if (d.isPlayer !== own || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };
  return { ours: units(true), theirs: units(false) };
}

/**
 * The champion type of a unit a move names, for her face: the type the
 * recorder carried on the unit itself, else what the move's own record knows
 * (the actor, a damage row) — a capture recorded before the recorder carried
 * it. Undefined when nothing knows her: the marked name stands alone then.
 */
export function movedTypeOf(e: HistoryEntry, u: MovedUnit): number | undefined {
  if (u.typeId) return u.typeId;
  if (e.actorOwnerId === u.ownerId && e.actorId === u.id) return e.actorTypeId || undefined;
  return e.deltas.find((d) => d.ownerId === u.ownerId && d.id === u.id && d.typeId)?.typeId;
}

/** Which marks a move wears (`RowMarks` draws them; the filter reads them). */
export function moveMarksOf(e: HistoryEntry): MoveMark[] {
  const fell = e.deaths.length ? fallenBySide(e) : null;
  const has: Record<MoveMark, boolean> = {
    devoured: (e.devoured?.length ?? 0) > 0,
    trial: (e.trialsDone?.length ?? 0) > 0,
    deaths: (fell?.ours.length ?? 0) > 0,
    kills: (fell?.theirs.length ?? 0) > 0,
    revived: (e.revived?.length ?? 0) > 0,
    arrived: (e.arrived?.length ?? 0) > 0,
  };
  return MOVE_MARKS.filter((m) => has[m]);
}

/** THE glyph of a mark — one per mark, on a row and in the card's filter
 *  alike. A trial landed by a move played ahead wears the accent. */
export function MarkGlyph({ mark, ghost = false }: { mark: MoveMark; ghost?: boolean }) {
  const t = useT();
  switch (mark) {
    case "devoured":
      return <RestaurantRounded sx={{ ...ROW_MARK, color: "error.light" }} />;
    case "trial":
      return (
        <EmojiEventsRounded sx={{ ...ROW_MARK, color: ghost ? "primary.main" : "success.main" }} />
      );
    case "deaths":
    case "kills":
      // One glyph ("†"): nothing to wrap and nothing to cut, so no clamp.
      return (
        <Typography
          variant="hint"
          sx={{ color: mark === "deaths" ? "error.light" : "success.main", flexShrink: 0 }}
        >
          {t("move.deadMark")}
        </Typography>
      );
    case "revived":
      return <UndoRounded sx={{ ...ROW_MARK, color: "success.main" }} />;
    case "arrived":
      return <PersonAddAlt1Rounded sx={{ ...ROW_MARK, color: "text.secondary" }} />;
  }
}

/**
 * WHAT ELSE A MOVE DID, as marks on its row: a Hydra took a champion, a
 * Chimera trial landed, one of ours fell, an enemy fell, someone is back,
 * someone joined — in THAT order, which is how much each changes the fight.
 * Every mark is a glyph; its word and the names wait
 * in its hover. A row has room for `max` of them: the first ones are drawn,
 * and their hover goes on to say the rest, so nothing a move did is ever
 * only in a cell that clipped it.
 */
function RowMarks({
  e,
  ghost,
  trialNames,
  max,
}: {
  e: HistoryEntry;
  ghost: boolean;
  trialNames: string | undefined;
  max: number;
}) {
  const t = useT();
  const { ours, theirs } = fallenBySide(e);
  const typeOf = (u: MovedUnit) => movedTypeOf(e, u);
  const list = (xs: MovedUnit[] | undefined): ReactNode =>
    (xs ?? []).flatMap((u, i) => {
      const typeId = typeOf(u);
      const one = typeId ? (
        <ChampName key={`${u.ownerId}:${u.id}`} face={{ typeId, name: u.name }} name={u.name} />
      ) : (
        <Box key={`${u.ownerId}:${u.id}`} component="span" sx={NAME_LOOK}>
          {u.name}
        </Box>
      );
      return i ? [", ", one] : [one];
    });
  const says = (key: I18nKey, xs: MovedUnit[] | undefined) =>
    tNodes(t, key, {}, { names: list(xs) });
  type Mark = { key: MoveMark; label: ReactNode; plain: string };
  // name-mark-allow: plain text, for the glyph's aria label
  const plainOf = (key: I18nKey, xs: MovedUnit[]) =>
    t(key, { names: xs.map((u) => u.name).join(", ") });
  const all: (Mark | false)[] = [
    (e.devoured?.length ?? 0) > 0 && {
      key: "devoured",
      label: says("move.devoured", e.devoured),
      plain: plainOf("move.devoured", e.devoured ?? []),
    },
    trialNames != null && {
      key: "trial",
      // name-mark-allow: a trial's name, not a champion's
      label: t("move.trialDone", { names: trialNames }),
      plain: t("move.trialDone", { names: trialNames }),
    },
    ours.length > 0 && {
      key: "deaths",
      label: says("move.deaths", ours),
      plain: plainOf("move.deaths", ours),
    },
    theirs.length > 0 && {
      key: "kills",
      label: says("move.kills", theirs),
      plain: plainOf("move.kills", theirs),
    },
    (e.revived?.length ?? 0) > 0 && {
      key: "revived",
      label: says("move.revived", e.revived),
      plain: plainOf("move.revived", e.revived ?? []),
    },
    (e.arrived?.length ?? 0) > 0 && {
      key: "arrived",
      label: says("move.arrived", e.arrived),
      plain: plainOf("move.arrived", e.arrived ?? []),
    },
  ];
  const marks = all.filter((m): m is Mark => m !== false);
  const hidden = marks.slice(max);
  return marks.slice(0, max).map((m) => (
    <IconLabel
      key={m.key}
      label={m.label}
      detail={
        hidden.length > 0 ? (
          <Stack>
            {hidden.map((h) => (
              <Typography key={h.key} variant="hint">
                {h.label}
              </Typography>
            ))}
          </Stack>
        ) : undefined
      }
    >
      {/* Named, because a glyph says nothing to a reader that cannot see it. */}
      <Box
        component="span"
        role="img"
        aria-label={m.plain}
        sx={{ display: "inline-flex", flexShrink: 0 }}
      >
        <MarkGlyph mark={m.key} ghost={ghost} />
      </Box>
    </IconLabel>
  ));
}

/** A unit's running totals — the card's dealt · healed · taken cells. */
export type Totals = { dealt: number; healed: number; taken: number };

/** The key the totals are summed under: owner + battle-instance id. */
export function unitKey(ownerId: number, id: number): string {
  return `${ownerId}:${id}`;
}

/** What marks a key as a NAME stand-in rather than a unit's own key. */
const BY_NAME = "name:";

/** An effect change's unit: its key where the recording carried an id, its
 *  name only where it did not — a mirror fight's other copy shares it. */
function changeUnitKey(c: EffectChange): string {
  return c.unitId != null && c.unitOwnerId != null
    ? unitKey(c.unitOwnerId, c.unitId)
    : `${BY_NAME}${c.unitName ?? ""}`;
}

/** The rows behind the board row `index` STARTS on, which is what a turn
 *  shows everywhere: every row before it, and of the row itself only what ran
 *  before its unit could choose. An index past the last row is the end, and
 *  counts them all. */
export function rowsUpTo(entries: readonly HistoryEntry[], index: number): HistoryEntry[] {
  const before = entries.filter((e) => e.index < index);
  const opening = entries.find((e) => e.index === index)?.opening;
  return opening ? [...before, { ...opening, index }] : before;
}

/** What `entries` add up to per unit. */
export function moveTotals(entries: readonly HistoryEntry[]): Map<string, Totals> {
  const out = new Map<string, Totals>();
  const at = (k: string) => {
    let v = out.get(k);
    if (!v) {
      v = { dealt: 0, healed: 0, taken: 0 };
      out.set(k, v);
    }
    return v;
  };
  for (const e of entries) {
    for (const c of e.credits) {
      const v = at(unitKey(c.ownerId, c.id));
      v.dealt += c.dealt;
      v.healed += c.healed;
    }
    for (const d of e.deltas) at(unitKey(d.ownerId, d.id)).taken += d.damage;
  }
  return out;
}

/** One line of a champion's stats breakdown: a skill of its kit, or — under
 *  `OTHER_LINE` — what no cast of its own carried: its passives, its
 *  effects ticking on another unit's turn. */
export type SkillLine = {
  skillTypeId: number;
  /** Casts of THIS skill — what "each" divides by. */
  casts: number;
  dealt: number;
  healed: number;
  /** Effects it placed on the OTHER side, and how many of them stuck. Exact
   *  rows only: an older recording names no producer, and counts neither. */
  tried: number;
  landed: number;
};

/** The line for what no cast of the champion's own carried. */
export const OTHER_LINE = 0;

/** A unit's breakdown: its lines by skill, the kit its rows carried (for the
 *  slot labels and the names), and how many effects it shrugged off. */
export type UnitBreakdown = {
  lines: Map<number, SkillLine>;
  kit: [number, string | null][];
  resisted: number;
};

/**
 * The stats fold's per-skill split, per unit (by `unitKey`).
 *
 * A credit to the row's ACTOR is its cast's; one to an ally an ally attack
 * called in is that ally's skill (`helpers`, found by champion type on the
 * actor's side); any other credit — a poison ticking, a passive answering —
 * is the producer's `OTHER_LINE`. Effects the same way, by `by*`.
 *
 * ponytail: a passive or a tick that lands INSIDE the champion's own turn is
 * summed into the active it cast; splitting it needs the recorder to name a
 * credit's source (docs/BACKLOG.md).
 */
export function skillBreakdown(entries: HistoryEntry[]): Map<string, UnitBreakdown> {
  // Which side each unit stands on, and its champion type — read off every
  // place a row names a unit, once.
  const side = new Map<string, boolean>();
  const typeOf = new Map<string, number>();
  const note = (k: string, isPlayer: boolean, typeId?: number) => {
    side.set(k, isPlayer);
    if (typeId) typeOf.set(k, typeId);
  };
  for (const e of entries) {
    note(unitKey(e.actorOwnerId, e.actorId), e.actorIsPlayer, e.actorTypeId);
    for (const d of e.deltas) note(unitKey(d.ownerId, d.id), d.isPlayer, d.typeId);
    for (const c of e.applied)
      if (c.unitId != null && c.unitOwnerId != null)
        note(unitKey(c.unitOwnerId, c.unitId), c.unitIsPlayer, c.unitTypeId);
  }
  const keyOfType = (typeId: number, isPlayer: boolean) => {
    for (const [k, t] of typeOf) if (t === typeId && side.get(k) === isPlayer) return k;
    return null;
  };
  const out = new Map<string, UnitBreakdown>();
  const unit = (k: string) => {
    let u = out.get(k);
    if (!u) {
      u = { lines: new Map(), kit: [], resisted: 0 };
      out.set(k, u);
    }
    return u;
  };
  const line = (k: string, skillTypeId: number) => {
    const lines = unit(k).lines;
    let l = lines.get(skillTypeId);
    if (!l) {
      l = { skillTypeId, casts: 0, dealt: 0, healed: 0, tried: 0, landed: 0 };
      lines.set(skillTypeId, l);
    }
    return l;
  };
  for (const e of entries) {
    const actor = unitKey(e.actorOwnerId, e.actorId);
    // The skill each unit cast in this row: the actor's, and each helper's.
    const cast = new Map<string, number>();
    if (e.skillTypeId) {
      cast.set(actor, e.skillTypeId);
      unit(actor).kit = e.actorKit;
    }
    for (const h of e.helpers ?? []) {
      const k = keyOfType(h.typeId, e.actorIsPlayer);
      if (k == null || k === actor || !h.skillTypeId) continue;
      cast.set(k, h.skillTypeId);
      if (!unit(k).kit.length) unit(k).kit = h.kit;
    }
    for (const [k, skill] of cast) line(k, skill).casts += 1;
    const skillOf = (k: string) => cast.get(k) ?? OTHER_LINE;
    for (const c of e.credits) {
      const k = unitKey(c.ownerId, c.id);
      const l = line(k, skillOf(k));
      l.dealt += c.dealt;
      l.healed += c.healed;
    }
    for (const c of e.applied) {
      if (c.unitId != null && c.unitOwnerId != null && c.resisted)
        unit(unitKey(c.unitOwnerId, c.unitId)).resisted += 1;
      // "Nobody" is all zeros — and unit id 0 is a real unit, so the TYPE
      // says it: no champion is type 0.
      if (c.byId == null || c.byOwnerId == null || !c.byTypeId) continue;
      const by = unitKey(c.byOwnerId, c.byId);
      // Only what it aimed at the other side: a buff on an ally always lands.
      if (side.get(by) === undefined || side.get(by) === c.unitIsPlayer) continue;
      const l = line(by, skillOf(by));
      l.tried += 1;
      if (!c.resisted) l.landed += 1;
    }
  }
  return out;
}

/** One champion's end-of-battle line: the stats fold's numbers, summed over
 *  its skills — what the arena log keeps of a fight once the full capture
 *  may be pruned from the archive. */
export type UnitSummary = {
  typeId: number;
  ally: boolean;
  dealt: number;
  taken: number;
  healed: number;
  /** Effects it aimed at the other side, and how many stuck. */
  tried: number;
  landed: number;
  /** Effects it shrugged off. */
  resisted: number;
  /** Its own turns, the enemies that fell to its moves, whether it fell,
   *  and the effects it placed on its own side — a box score's columns.
   *  0 / false on a battle logged before they were kept. */
  turns: number;
  kills: number;
  died: boolean;
  buffs: number;
  /** Its lines skill by skill, as the stats fold shows them ("+" for what no
   *  cast of its own carried). The name is the fight's own. */
  skills: SkillSummary[];
};

export type SkillSummary = {
  slot: string;
  name: string | null;
  casts: number;
  dealt: number;
  healed: number;
  tried: number;
  landed: number;
};

/** Every champion of a fight as a `UnitSummary`: allies first, each side in
 *  BOARD order — by the digest's battle-instance ids where it kept them (two
 *  of one champion then stand in their own slots), else by type id; a unit
 *  in neither goes last. */
export function fightSummary(
  entries: HistoryEntry[],
  board: Pick<FightDigest, "allyTypeIds" | "enemyTypeIds"> &
    Partial<Pick<FightDigest, "allyUnitIds" | "enemyUnitIds">>,
): UnitSummary[] {
  const totals = moveTotals(entries);
  const split = skillBreakdown(entries);
  const box = boxCounts(entries);
  const who = new Map<string, { typeId: number; ally: boolean; id: number }>();
  for (const e of entries) {
    if (e.actorTypeId)
      who.set(unitKey(e.actorOwnerId, e.actorId), {
        typeId: e.actorTypeId,
        ally: e.actorIsPlayer,
        id: e.actorId,
      });
    for (const d of e.deltas)
      if (d.typeId)
        who.set(unitKey(d.ownerId, d.id), { typeId: d.typeId, ally: d.isPlayer, id: d.id });
  }
  // A champion who never moved and was never hit fought all the same: each
  // board slot no row named gets a line with nothing to its name. A slot is
  // its battle-instance id where the digest kept them, else the n-th of its
  // type. A fight with no rows at all stays empty: it was not read.
  for (const ally of who.size ? [true, false] : []) {
    const types = ally ? board.allyTypeIds : board.enemyTypeIds;
    const ids = (ally ? board.allyUnitIds : board.enemyUnitIds) ?? [];
    const named = [...who.values()].filter((u) => u.ally === ally);
    types.forEach((typeId, i) => {
      if (typeId <= 0) return;
      const id = ids.length ? (ids[i] ?? -1) : -1;
      const here = ids.length
        ? named.some((u) => u.id === id)
        : named.filter((u) => u.typeId === typeId).length >
          types.slice(0, i).filter((x) => x === typeId).length;
      if (!here) who.set(`idle:${ally}:${i}`, { typeId, ally, id });
    });
  }
  const rank = (u: { typeId: number; ally: boolean; id: number }) => {
    const ids = (u.ally ? board.allyUnitIds : board.enemyUnitIds) ?? [];
    const at = ids.length
      ? ids.indexOf(u.id)
      : (u.ally ? board.allyTypeIds : board.enemyTypeIds).indexOf(u.typeId);
    return (u.ally ? 0 : 1000) + (at < 0 ? 999 : at);
  };
  return [...who]
    .sort(([, a], [, z]) => rank(a) - rank(z))
    .map(([k, { typeId, ally }]) => {
      const t = totals.get(k);
      const b = split.get(k);
      const lines = b ? [...b.lines.values()] : [];
      return {
        typeId,
        ally,
        dealt: t?.dealt ?? 0,
        taken: t?.taken ?? 0,
        healed: t?.healed ?? 0,
        tried: lines.reduce((s, l) => s + l.tried, 0),
        landed: lines.reduce((s, l) => s + l.landed, 0),
        resisted: b?.resisted ?? 0,
        turns: box.get(k)?.turns.size ?? 0,
        kills: box.get(k)?.kills ?? 0,
        died: box.get(k)?.died ?? false,
        buffs: box.get(k)?.buffs ?? 0,
        skills: b
          ? skillLines(b).map(({ line: l, slot, name }) => ({
              slot,
              name,
              casts: l.casts,
              dealt: l.dealt,
              healed: l.healed,
              tried: l.tried,
              landed: l.landed,
            }))
          : [],
      };
    });
}

/** Per unit (`unitKey`): its own turns, the enemies that died in a move of
 *  its own (a kill goes to the move's actor), whether it fell, and the
 *  effects it placed on its own side, credited to the effect's producer
 *  where the row names one. */
function boxCounts(entries: HistoryEntry[]) {
  const out = new Map<
    string,
    { turns: Set<number>; kills: number; died: boolean; buffs: number }
  >();
  const of = (k: string) => {
    let x = out.get(k);
    if (!x) out.set(k, (x = { turns: new Set(), kills: 0, died: false, buffs: 0 }));
    return x;
  };
  const down = new Set<string>();
  for (const e of entries) {
    const actor = unitKey(e.actorOwnerId, e.actorId);
    if (e.actorTypeId && e.turn != null) of(actor).turns.add(e.turn);
    // A unit that came back can fall again.
    for (const r of e.revived ?? []) down.delete(unitKey(r.ownerId, r.id));
    // An older recording kept no deaths. Rows that share a board can each
    // list the same fall (met live: six KOs for four enemies), so
    // a unit falls once until it is revived.
    for (const d of e.deaths ?? []) {
      const k = unitKey(d.ownerId, d.id);
      if (down.has(k)) continue;
      down.add(k);
      of(k).died = true;
      if (e.actorTypeId && d.isPlayer !== e.actorIsPlayer) of(actor).kills++;
    }
    for (const a of e.applied ?? []) {
      if (a.resisted || a.unitIsPlayer !== e.actorIsPlayer) continue;
      // Owner and id both 0: the row named nobody.
      const named = a.byOwnerId != null && a.byId != null && (a.byOwnerId || a.byId);
      of(named ? unitKey(a.byOwnerId!, a.byId!) : actor).buffs++;
    }
  }
  return out;
}

/** Where a slot stands among its body's: A1, A2, …, then P. */
function slotRank(slot: string): number {
  if (slot === "P") return 50;
  const n = /^A(\d+)$/.exec(slot);
  return n ? Number(n[1]) : 99;
}

/** A unit's skill lines as the stats show them — the fold, its hover and the
 *  agent's `battle.skillStats` alike: each with its slot ("A2", "+" for
 *  `OTHER_LINE`) and name, body by body (a Mythical casts from two, each
 *  numbered on its own, so its second body's lines open with a heading:
 *  `altStart`), in slot order, the "other" line last. Only lines that carry
 *  something. `kit` defaults to the one the rows carried. */
export function skillLines(b: UnitBreakdown, kit: [number, string | null][] = b.kit) {
  const lines = [...b.lines.values()]
    .filter((l) => l.casts || l.dealt || l.healed || l.tried)
    .map((l) => {
      const other = l.skillTypeId === OTHER_LINE;
      const slot = other ? "+" : (kitSlotLabel(kit, l.skillTypeId) ?? "?");
      return {
        line: l,
        slot,
        name: kit.find(([k]) => k === l.skillTypeId)?.[1] ?? null,
        form: other ? Number.MAX_SAFE_INTEGER : skillForm(l.skillTypeId),
        rank: other ? Number.MAX_SAFE_INTEGER : slotRank(slot),
        altStart: false,
      };
    })
    .sort((a, z) => a.form - z.form || a.rank - z.rank);
  const forms = lines.filter((l) => l.line.skillTypeId !== OTHER_LINE);
  for (let i = 1; i < forms.length; i++)
    if (forms[i].form !== forms[i - 1].form) forms[i].altStart = true;
  return lines;
}

/** What a cast of the skill did, on average: its damage, else its healing. */
export function perCast(l: SkillLine): number | null {
  if (!l.casts) return null;
  const v = l.dealt || l.healed;
  return v ? Math.round(v / l.casts) : null;
}

/** The share of its debuffs that stuck, where it aimed any. */
export function landedPct(l: SkillLine): number | null {
  return l.tried ? Math.round((100 * l.landed) / l.tried) : null;
}

/** What the actor is credited with this turn, plus the turn meter its cast
 *  moved. The meter is folded the way the skill is aimed: one unit's own
 *  figure when it moved a single bar, the AVERAGE over the units it touched
 *  when it swept several — a team fill reads as one number rather than five
 *  identical ones. Signed, so a reduction stays negative. */
export function moveDelta(e: HistoryEntry): { dealt: number; healed: number; turnMeter: number } {
  const c = e.credits.find((x) => x.ownerId === e.actorOwnerId && x.id === e.actorId);
  const moved = e.deltas.filter((d) => d.turnMeter !== 0);
  const turnMeter = moved.length
    ? moved.reduce((sum, d) => sum + d.turnMeter, 0) / moved.length
    : 0;
  return { dealt: c?.dealt ?? 0, healed: c?.healed ?? 0, turnMeter };
}

/** Adds `procs` (`[mastery id, times]`) to the running counts. */
export function addProcs(into: Map<number, number>, procs: readonly [number, number][] = []) {
  for (const [id, n] of procs) into.set(id, (into.get(id) ?? 0) + n);
}

/** The actor's own masteries that fired, and how often each over all its
 *  targets: the sum of the counts its hover lists. */
export function moveProcs(e: HistoryEntry): [number, number][] {
  const actor = unitKey(e.actorOwnerId, e.actorId);
  const fired = new Map<number, number>();
  for (const d of e.deltas) {
    if (unitKey(d.byOwnerId ?? 0, d.byId ?? 0) === actor) addProcs(fired, d.procs);
  }
  return [...fired];
}

/** The damage one side dealt over `rows`: ours, or theirs — EVERY credit of
 *  that side's units, whoever's turn it landed on. Counting only each
 *  actor's own cast missed passives, counterattacks, ally attacks and ticks
 *  on the enemy's turn: a Hydra line whose Turns card said 37.9 bn was
 *  searched as 31.5 bn, blind to one champion's whole share.
 *  The side's owners are read off the rows themselves. */
export function sideDealt(rows: readonly HistoryEntry[], ours: boolean): number {
  const side = new Set<number>();
  for (const e of rows) {
    if (e.actorIsPlayer === ours) side.add(e.actorOwnerId);
    for (const d of e.deltas) if (d.isPlayer === ours) side.add(d.ownerId);
  }
  let n = 0;
  for (const e of rows) for (const c of e.credits) if (side.has(c.ownerId)) n += c.dealt;
  return n;
}

/** The rows that concern one unit: its own turns, and the turns that moved
 *  its HP or its effects. */
export function movesOf(entries: HistoryEntry[], ownerId: number, id: number, name: string | null) {
  const own = unitKey(ownerId, id);
  const byName = name == null ? null : `${BY_NAME}${name}`;
  const mine = (c: EffectChange) => {
    const k = changeUnitKey(c);
    return k === own || k === byName;
  };
  return entries.filter(
    (e) =>
      (e.actorOwnerId === ownerId && e.actorId === id) ||
      e.deltas.some((d) => d.ownerId === ownerId && d.id === id) ||
      e.applied.some(mine) ||
      e.expired.some(mine),
  );
}

/** The effect's name — the tiered one when the catalogue knows the type,
 *  the game's own label otherwise. */
function effectName(c: EffectChange): string {
  return c.kind ? effectLabel(c.kind, c.typeId) : (c.name ?? String(c.typeId));
}

/** Cached beside [`LINES`], and for the same reason: `reached` runs twice per
 *  row in the list's render body — the hover's title and the target cell. */
const REACHED = new WeakMap<HistoryEntry, UnitLine[]>();

/** The units the row touched OTHER than the actor — whom the cast reached,
 *  whoever did it; one entry per unit. */
function reached(e: HistoryEntry): UnitLine[] {
  const had = REACHED.get(e);
  if (had) return had;
  const actor = unitKey(e.actorOwnerId, e.actorId);
  const seen = new Set<string>();
  const made = unitLines(e).filter((l) => {
    // The name stands in only for a line that HAS no unit id: a mirror
    // fight's other Androc is someone else, whatever he is called.
    if (l.unit === actor || (l.unit.startsWith(BY_NAME) && l.name === e.actorName)) return false;
    if (seen.has(l.unit)) return false;
    seen.add(l.unit);
    return true;
  });
  REACHED.set(e, made);
  return made;
}

/** Who made the move, in words: its name, else the catalog's phrase — never
 *  a "?" or an id on screen. */
export function actorLabel(t: TranslateFn, e: Pick<HistoryEntry, "actorName">): string {
  return e.actorName ?? t("battle.turnActorUnnamed");
}

/** The HOVER's title: who → whom. Nobody after the arrow when the cast
 *  touched only the actor; "all" when it reached every living unit of the
 *  side(s) it touched; "(multiple)" for several. The cast itself is the
 *  detail's first line. */
export function moveText(t: TranslateFn, e: HistoryEntry): string {
  const from = actorLabel(t, e);
  const others = reached(e);
  const to = e.swept
    ? t("move.allMid")
    : others.length > 1
      ? t("move.multiple")
      : (e.targetName ?? others[0]?.name ?? null);
  return to && to !== from ? `${from} → ${to}` : from;
}

/** The cast, in words: "A3 Crumbling Blast", or why there was none. */
function castText(t: TranslateFn, e: HistoryEntry): string {
  const label = historySkillLabel(e);
  const skillName = e.actorKit.find(([id]) => id === e.skillTypeId)?.[1] ?? null;
  return e.skillTypeId
    ? [label, skillName].filter(Boolean).join(" ")
    : e.skipped
      ? t("move.skipped")
      : t("move.noCast");
}

/** One unit's line of the hover: everything the row did to it. */
type UnitLine = {
  key: string;
  /** The unit's own key — one unit has a line per unit that moved it. */
  unit: string;
  /** WHO did it: "" for the actor (or an older recording that cannot say),
   *  else the credited unit's key — the ally an ally attack called in, the
   *  passive's owner, the poisoner. The hover groups lines by it. */
  by: string;
  byTypeId: number;
  byName: string | null;
  typeId: number;
  name: string | null;
  isPlayer: boolean;
  dead: boolean;
  /** A Hydra took it this row; it is back on the board this row. */
  devoured: boolean;
  revived: boolean;
  arrived: boolean;
  damage: number;
  heal: number;
  turnMeter: number;
  crit: boolean;
  /** The masteries that fired on it, and how often: [mastery id, times]. */
  procs: Map<number, number>;
  applied: EffectChange[];
  expired: EffectChange[];
};

/** `unitLines` per ROW, kept as long as the row object is.
 *
 *  Three readers want the same fold of one row — the hover's title
 *  (`moveText` → `reached`), the target cell (`reached` again) and the hover
 *  body (`unitLines`) — and the first two run in the list's render body, so
 *  a fight's worth of rows rebuilt their maps on every poll tick. A row is
 *  immutable once the backend hands it over, so the answer is cached against
 *  it and a new row object simply misses. */
const LINES = new WeakMap<HistoryEntry, UnitLine[]>();

/** The row's movement folded per (who did it, unit): the actor's own doing
 *  first, then each other unit's block in the order it appeared, allies
 *  before enemies within a block. A delta names its unit by id; an effect
 *  change by id where the recording carried one, by name where it did not;
 *  a death by name, which is all the row has for it. */
function unitLines(e: HistoryEntry): UnitLine[] {
  const had = LINES.get(e);
  if (had) return had;
  const made = buildUnitLines(e);
  LINES.set(e, made);
  return made;
}

function buildUnitLines(e: HistoryEntry): UnitLine[] {
  const lines = new Map<string, UnitLine>();
  const actor = unitKey(e.actorOwnerId, e.actorId);
  type Credited = { byOwnerId?: number; byId?: number; byTypeId?: number; byName?: string | null };
  const byOf = (c: Credited) => {
    const by = c.byId != null && (c.byOwnerId || c.byId) ? unitKey(c.byOwnerId ?? 0, c.byId) : "";
    return by === actor ? "" : by;
  };
  const at = (
    c: Credited,
    unit: string,
    typeId: number,
    name: string | null,
    isPlayer: boolean,
  ) => {
    const by = byOf(c);
    const key = `${by}|${unit}`;
    let l = lines.get(key);
    if (!l) {
      l = {
        key,
        unit,
        by,
        byTypeId: c.byTypeId ?? 0,
        byName: c.byName ?? null,
        typeId,
        name,
        isPlayer,
        dead: false,
        devoured: false,
        revived: false,
        arrived: false,
        damage: 0,
        heal: 0,
        turnMeter: 0,
        crit: false,
        procs: new Map(),
        applied: [],
        expired: [],
      };
      lines.set(key, l);
    }
    if (!l.typeId && typeId) l.typeId = typeId;
    return l;
  };
  for (const d of e.deltas) {
    const l = at(d, unitKey(d.ownerId, d.id), d.typeId ?? 0, d.name, d.isPlayer);
    l.damage += d.damage;
    l.heal += d.heal;
    l.turnMeter += d.turnMeter;
    l.crit ||= d.crit ?? false;
    addProcs(l.procs, d.procs);
  }
  for (const c of e.applied)
    at(c, changeUnitKey(c), c.unitTypeId ?? 0, c.unitName, c.unitIsPlayer).applied.push(c);
  for (const c of e.expired)
    at(c, changeUnitKey(c), c.unitTypeId ?? 0, c.unitName, c.unitIsPlayer).expired.push(c);
  // A death, a devour and a return name their unit by its KEY: every line
  // of that unit (one per crediting hand) wears it, and a unit no line moved
  // gets one of its own.
  const mark = (units: MovedUnit[], set: (l: UnitLine) => void) => {
    for (const u of units) {
      const key = unitKey(u.ownerId, u.id);
      const own = [...lines.values()].filter((l) => l.unit === key);
      if (own.length) own.forEach(set);
      else set(at({}, key, movedTypeOf(e, u) ?? 0, u.name, u.isPlayer));
    }
  };
  mark(e.deaths, (l) => (l.dead = true));
  mark(e.devoured ?? [], (l) => (l.devoured = true));
  mark(e.revived ?? [], (l) => (l.revived = true));
  mark(e.arrived ?? [], (l) => (l.arrived = true));
  const all = [...lines.values()];
  const blocks = [...new Set(all.map((l) => l.by))].sort((a, b) =>
    a === "" ? -1 : b === "" ? 1 : 0,
  );
  return blocks.flatMap((by) => {
    const own = all.filter((l) => l.by === by);
    return [...own.filter((l) => l.isPlayer), ...own.filter((l) => !l.isPlayer)];
  });
}

/** The kit slots a credited unit cast in the row ("A1", "P"), off the
 *  helpers the row names for it — its block's heading. */
function castSlots(e: HistoryEntry, l: UnitLine): string {
  return (e.helpers ?? [])
    .filter((h) => (l.byTypeId ? h.typeId === l.byTypeId : h.name === l.byName))
    .map((h) => kitSlotLabel(h.kit, h.skillTypeId))
    .filter((s): s is string => s != null)
    .join(" ");
}

/** An effect as a small framed icon — the champion card's chip without its
 *  own hover (this already sits inside one): buff green, debuff red, the
 *  turns it was placed for beside it. Dimmed and crossed when the unit
 *  shrugged it off, dimmed alone when it ran out. */
function EffectGlyph({ change, gone = false }: { change: EffectChange; gone?: boolean }) {
  const border =
    change.category === CATEGORIES.buff
      ? "success.main"
      : change.category === CATEGORIES.debuff
        ? "error.main"
        : "info.main";
  const faded = gone || change.resisted;
  return (
    <Stack direction="row" spacing={CONTROLS.moves.tmGap} sx={{ alignItems: "center" }}>
      <Box
        sx={{
          position: "relative",
          border: CONTROLS.moves.chipBorder,
          borderColor: border,
          borderRadius: CONTROLS.moves.chipRadius,
          p: CONTROLS.moves.chipPad,
          lineHeight: 0,
          opacity: faded ? CONTROLS.moves.chipFaded : 1,
        }}
      >
        <GameIcon
          kind="effect"
          id={change.icon ?? change.kind ?? change.typeId}
          size={CONTROLS.moves.tmGlyph}
          fallback={effectName(change).slice(0, 1)}
        />
        {change.resisted && (
          <CloseRounded
            sx={{
              position: "absolute",
              inset: 0,
              m: "auto",
              fontSize: CONTROLS.moves.tmGlyph,
              color: "error.light",
            }}
          />
        )}
      </Box>
      {!gone && !change.resisted && change.turns > 0 && (
        <Typography variant="hint" sx={TABULAR}>
          {change.turns}
        </Typography>
      )}
    </Stack>
  );
}

/** The masteries that fired, right behind the damage they went into: the icon,
 *  and a count where it is more than one. No hover of its own: the row's names
 *  each unit's. */
function Procs({ procs }: { procs: [number, number][] }) {
  return (
    <Stack direction="row" spacing={CONTROLS.moves.tmGap} sx={{ alignItems: "center" }}>
      {procs.map(([id, n]) => {
        const mastery = MASTERY_BY_ID.get(id);
        return (
          mastery && (
            <Fragment key={id}>
              <MasteryIcon mastery={mastery} size={CONTROLS.moves.hoverFace} />
              {n > 1 && (
                <Typography variant="hint" sx={TABULAR}>
                  ×{n}
                </Typography>
              )}
            </Fragment>
          )
        );
      })}
    </Stack>
  );
}

/** The hover: what moved, as a TABLE with one line per unit — its face and
 *  name (and the slot it cast in, when the cast called it in), the HP it
 *  lost and got back, the turn meter its bar moved, then the effects that
 *  landed (or bounced) and the ones that ran out. Fixed tracks, so the
 *  figures stack down the plate the way the row's do. Also the shape of an
 *  exact ANSWER (a cast a shadow ran), which is a move that has not happened.
 *
 *  Drawn ONLY inside a hover plate (a move row's, a card's), so its lines
 *  WRAP rather than cut: the plate is where text is
 *  read whole, and it never holds a cut line of its own. */
export function MoveDetail({
  e,
  names,
}: {
  e: HistoryEntry;
  /** Short names by type id, for a plate of several moves of one unit (the
   *  what-if list): one line a unit, and no turn line, the same under each. */
  names?: ReadonlyMap<number, string>;
}) {
  const t = useT();
  const lines = unitLines(e);
  const cast = e.turn == null ? null : castText(t, e);
  return (
    <Box
      sx={{
        display: "grid",
        // No width of its own: the plate shrink-wraps, so the table is as
        // wide as its content up to the cap.
        maxWidth: CONTROLS.moves.hoverW,
        gridTemplateColumns: names ? CONTROLS.moves.hoverColsTight : CONTROLS.moves.hoverCols,
        columnGap: CONTROLS.gap.wrap,
        rowGap: CONTROLS.moves.tmGap,
        alignItems: "center",
        minWidth: 0,
      }}
    >
      {cast && (
        <Typography variant="hint" sx={{ gridColumn: "1 / -1" }}>
          {cast}
        </Typography>
      )}
      {!names && e.turn != null && !!e.actorTurn && (
        <Typography
          variant="hint"
          sx={{ gridColumn: "1 / -1", color: e.actorIsPlayer ? undefined : "error.light" }}
        >
          {t(e.actorIsPlayer ? "move.allyTurn" : "move.enemyTurn", { n: e.actorTurn })}
        </Typography>
      )}
      {!lines.length && (
        <Typography variant="hint" sx={{ gridColumn: "1 / -1" }}>
          {t("move.nothingMoved")}
        </Typography>
      )}
      {lines.map((l, i) => (
        <Fragment key={l.key}>
          {/* A block someone OTHER than the actor is credited with — the
              ally an ally attack called in, the passive's owner — opens
              with that unit and the kit slots it cast in. */}
          {l.by !== "" && lines[i - 1]?.by !== l.by && (
            <>
              <Who
                typeId={l.byTypeId}
                name={names?.get(l.byTypeId) ?? l.byName ?? "?"}
                slot={castSlots(e, l)}
              />
              <Box sx={{ gridColumn: "3 / -1" }} />
            </>
          )}
          <Who
            typeId={l.typeId}
            name={[
              names?.get(l.typeId) ?? l.name ?? "?",
              l.dead ? t("move.deadMark") : "",
              l.devoured ? t("move.devouredMarkMid") : "",
              l.revived ? t("move.revivedMarkMid") : "",
              l.arrived ? t("move.arrivedMarkMid") : "",
            ]
              .filter(Boolean)
              .join(" ")}
            enemy={!l.isPlayer}
            indent={l.by !== ""}
          />
          <Typography variant="hint" sx={{ ...FIGURE_CELL, color: "error.light" }}>
            {l.damage > 0 ? `−${fmtNum(Math.round(l.damage))}${l.crit ? "!" : ""}` : ""}
          </Typography>
          <Procs procs={[...l.procs]} />
          <Typography variant="hint" sx={{ ...FIGURE_CELL, color: "success.main" }}>
            {l.heal > 0 ? `+${fmtNum(Math.round(l.heal))}` : ""}
          </Typography>
          <Stack
            direction="row"
            spacing={CONTROLS.moves.tmGap}
            sx={{ alignItems: "center", justifyContent: "flex-end", minWidth: 0 }}
          >
            {l.turnMeter !== 0 && (
              <>
                <SpeedRounded
                  sx={{
                    fontSize: CONTROLS.moves.tmGlyph,
                    color: l.turnMeter < 0 ? "error.light" : "primary.main",
                  }}
                />
                <Typography
                  variant="hint"
                  sx={{ ...FIGURE_CELL, color: l.turnMeter < 0 ? "error.light" : "primary.main" }}
                >
                  {t("move.turnMeter", { n: Math.round(l.turnMeter) })}
                </Typography>
              </>
            )}
          </Stack>
          <Stack direction="row" spacing={CONTROLS.moves.tmGap} sx={{ flexWrap: "wrap" }}>
            {l.applied.map((c, i) => (
              <EffectGlyph key={`a${i}`} change={c} />
            ))}
            {l.expired.map((c, i) => (
              <EffectGlyph key={`x${i}`} change={c} gone />
            ))}
          </Stack>
        </Fragment>
      ))}
    </Box>
  );
}

/** A hover line's unit: face and name in ONE cell over the table's first
 *  two tracks, so a block's lines indent as a whole under the unit credited
 *  with them, face included. */
function Who({
  typeId,
  name,
  slot,
  enemy = false,
  indent = false,
}: {
  typeId: number;
  name: string;
  /** The kit slots a block's unit cast in ("A1", "P"), after its name. */
  slot?: string;
  enemy?: boolean;
  indent?: boolean;
}) {
  return (
    <Stack
      direction="row"
      spacing={CONTROLS.gap.wrap}
      sx={{
        gridColumn: "1 / 3",
        alignItems: "center",
        minWidth: 0,
        pl: indent ? CONTROLS.moves.hoverIndent : 0,
      }}
    >
      {/* A line of a hover plate, which cannot itself be hovered. */}
      <ChampFace champ={{ typeId }} name={name ?? ""} source={{ k: "noCard", why: "inPlate" }}>
        <Face typeId={typeId} name={name} size={CONTROLS.moves.hoverFace} />
      </ChampFace>
      <Typography
        variant="hint"
        sx={{ color: enemy ? "error.light" : "text.primary", minWidth: 0 }}
      >
        {name}
      </Typography>
      {slot && (
        <Typography variant="hint" sx={{ color: "text.secondary", ...TABULAR, flexShrink: 0 }}>
          {slot}
        </Typography>
      )}
    </Stack>
  );
}

/** The actor's or the target's face, at the row's fixed size so the grid
 *  never shifts when one is missing. */
export function Face({
  typeId,
  name,
  size = CONTROLS.moves.face,
  copy = null,
}: {
  typeId: number;
  name: string | null;
  size?: number;
  /** Which copy she is, where the host knows (`usePlanCopy`). */
  copy?: CopyMark | null;
}) {
  const box = { width: size, height: size, flexShrink: 0 };
  if (!typeId) return <Box sx={box} />;
  return (
    <Box sx={{ ...box, lineHeight: 0, ...(copy && { position: "relative" }) }}>
      <GameIcon kind="hero" id={typeId} size={size} round fallback={(name ?? "?").slice(0, 1)} />
      {copy && <CopyBadge mark={copy} face={size} />}
    </Box>
  );
}

/** Whom the cast reached, as art: the group glyph when it reached several
 *  units, the one unit's face, and nothing at all when only the actor. */
function TargetCell({ e }: { e: HistoryEntry }) {
  const others = reached(e);
  if (e.swept || others.length > 1)
    return <GroupsRounded sx={{ fontSize: CONTROLS.moves.face, color: "text.secondary" }} />;
  const one = e.targetTypeId
    ? { typeId: e.targetTypeId, name: e.targetName }
    : others[0]
      ? { typeId: others[0].typeId, name: others[0].name }
      : null;
  // The move row's plate names the target.
  if (one)
    return (
      <ChampFace
        champ={{ typeId: one.typeId }}
        name={one.name ?? ""}
        source={{ k: "noCard", why: "hostPlate" }}
      >
        <Face typeId={one.typeId} name={one.name} />
      </ChampFace>
    );
  return <Box sx={{ width: CONTROLS.moves.face, height: CONTROLS.moves.face }} />;
}

/** The cast: its kit slot ("A3"), or a glyph when there was none — crossed
 *  out for a turn crowd control ate, a dash for a window whose cast log read
 *  nothing. The words are the hover's job.
 *
 *  Hovered BY ITS CALLER (`HOVER_BY_CALLER` in check-ui-tokens.mjs): the
 *  move row's plate opens its detail with the cast in full ("A3 Crumbling
 *  Blast", `castText`), so a cut slot label is read there. */
function SlotCell({ e, pending }: { e: HistoryEntry; pending: boolean }) {
  if (pending) return <Box />;
  if (!e.skillTypeId) {
    const Glyph = e.skipped ? BlockRounded : RemoveRounded;
    return <Glyph sx={{ fontSize: CONTROLS.moves.tmGlyph, color: "text.secondary" }} />;
  }
  return (
    <Typography variant="label" noWrap sx={TABULAR}>
      {historySkillLabel(e) ?? ""}
    </Typography>
  );
}

/** The rows a list shows: the turns. The recorder's opening row (no `turn`:
 *  the board before anyone acted) is none — a row shows the board its turn
 *  STARTS on, so the first turn's own row already shows that board. */
const turnsOf = (entries: HistoryEntry[]) => entries.filter((e) => e.turn != null);

/**
 * Which row ↑/↓/Home/End reach from the row numbered `currentRow` (its
 * `HistoryEntry.index`; one the list does not show starts at its top), over
 * `entries` AS SHOWN — under a filter the next row is the next that matches.
 *
 * The arrows walk the list AS DRAWN, so which index they reach depends on
 * which way round it is — and the list is drawn both ways (`newestFirst`).
 * With the newest at the top, visually UP is the NEWER row, the HIGHER index:
 * the shared step (`listStepKey`, which walks a list as drawn) is asked about
 * the MIRRORED position and its answer mirrored back, so Home is the top row
 * as drawn, which is the newest turn. Oldest-first, the drawn order and the
 * index order are the same and nothing is mirrored.
 *
 * Reading the arrows as "up = index − 1" regardless is the obvious bug here,
 * and it steps the wrong way down the whole list — so the caller passes the
 * direction the list is actually in, never a default.
 *
 * Returns null for a key this list does not answer, so the caller can leave
 * the event alone.
 */
export function moveListKey(
  key: string,
  currentRow: number,
  entries: HistoryEntry[],
  newestFirst: boolean,
  /** One past the fight's last row: its end, or a running fight's now. */
  end: number,
): number | null {
  const rows = [...turnsOf(entries).map((m) => m.index), end];
  const last = rows.length - 1;
  const at = Math.max(0, rows.indexOf(currentRow));
  // Newest-first, the step is asked about the mirrored position.
  const drawn = listStepKey(key, newestFirst ? last - at : at, last);
  if (drawn == null) return null;
  return rows[newestFirst ? last - drawn : drawn] ?? null;
}

/** THE END as a row of the list: the board no move follows. */
export type EndRow = {
  text: string;
  /** A palette colour for the words — the result's. */
  color?: string;
  turn: number | null;
  picked: boolean;
  /** What a click would do, as the hover's last line. */
  line?: string;
  onPick: () => void;
};

/** How a fight or a play-ahead ended — won or lost, and on which turn — or
 *  why playing ahead stopped short of an end: the sentence, its tone (set
 *  when it IS an end), and the one word a play-ahead with no battle goal
 *  wears as its chip (the heading always says how it went, battle goal or
 *  not). */
export type MoveEnding = { text: string; tone?: "won" | "lost"; word: string; color: BadgeColor };

/** ROWS PLAYED AHEAD THAT TALK TO THE PLAN (Teams › Battle plan): a move of
 *  ours the plan decided answers the pointer and the keyboard — resting on it
 *  lights the skill priorities that chose it, a click (or Enter) shows the board it was
 *  decided on. The list only reports; the host owns what that does. */
export type PlayedAheadLink = {
  /** Whether the plan decided this row — the enemy's never is. */
  linked: (e: HistoryEntry) => boolean;
  /** The pointer or the focus came to rest on a linked row; null = left. */
  onHover: (e: HistoryEntry | null) => void;
  onPick: (e: HistoryEntry) => void;
  /** The row whose board is on screen, by its `index` — marked the way the
   *  turn on screen is among landed rows. */
  picked: number | null;
  /** What a click would do, as the last line of the row's hover. */
  line: (e: HistoryEntry) => string | undefined;
  /** Why the move was made, where there is more to say than the skill
   *  priority it lights (BEST: how many moves it tried, and the next best),
   *  as a line of the row's hover above the click's. */
  why?: (e: HistoryEntry) => string | undefined;
  /** The menu of a row played ahead (its right-click, the Menu key); absent =
   *  the host has none. Every row played ahead has it, linked or not: a verb
   *  that cannot act says why there. */
  menu?: (e: HistoryEntry, at: MenuAt) => void;
};

/** Marks a linked row, for the arrow keys that walk from one to the next. */
const LINKED = "data-linked";
/** Marks the play-ahead's closing row: walked to like a linked row, but not
 *  one — no move of ours chose it. */
const AHEAD_END = "data-ahead-end";
/** The play-ahead's heading: a mark, not words (its words are its hover). */
const AHEAD_DASHES = "——";

/** Whose move a row is (its actor's `unitKey`). The selected champion's rows are lit
 *  by ONE rule on the list (the `ACTOR` rule in `MoveList`'s `sx`), not by a row prop: the selection
 *  follows the acting champion, so a prop re-rendered that champion's rows
 *  on every board update — ~20 rows a render. */
const ACTOR = "data-actor";

/** What a row reports, as ONE object whose identity never changes for the
 *  life of the list. The host's own callbacks (`onPick`, the `link` it
 *  rebuilds on every render) are read at CALL time from a ref the list keeps
 *  current — handing a row the callbacks themselves would give every row new
 *  props on every update, and the memo below would never hold. */
type RowActions = {
  /** A click, or Enter / Space on a linked row. */
  pick: (e: HistoryEntry, linked: boolean) => void;
  /** The pointer or the focus came to rest on a linked row; null = left. */
  hover: (e: HistoryEntry | null) => void;
  /** ↑ / ↓ from one linked row to the next. */
  step: (from: HTMLElement, dir: -1 | 1) => void;
  /** The row's menu opens (`PlayedAheadLink.menu`). */
  menu: (e: HistoryEntry, at: MenuAt) => void;
};

/** A ROW'S PROPS ARE ITS WHOLE DEPENDENCE ON THE LIST. The list is handed a
 *  growing array a few times a second while a play-ahead plays (up to the
 *  fight's turn cap), and again on every landed move — so an update must cost
 *  the NEW rows only. Everything here is either the row object itself (the
 *  feeder appends to one array of the same objects), a primitive the list
 *  worked out for it, or an identity that never changes (`actions`, the
 *  cursor's ref). Never a fresh object or closure: one would re-render every
 *  row on every update, which is what made a long play-ahead crawl. */
type MoveRowProps = {
  e: HistoryEntry;
  /** A move played ahead, not one that landed. */
  ghost: boolean;
  /** The turn in progress (`MoveList.inProgress`): only its actor is known. */
  pending: boolean;
  isCurrent: boolean;
  /** The list keeps this row in view, without marking it (`MoveList.now`). */
  follows: boolean;
  isPicked: boolean;
  linked: boolean;
  /** The ONE tab stop among the linked rows — the first. */
  tabStop: boolean;
  /** The host takes a click on a landed row (`onPick`). */
  clickable: boolean;
  /** Why the move was made, and what a click would do: the hover's last
   *  lines. A fresh array each render; `sameRow` compares its lines. */
  extra: (string | undefined)[] | undefined;
  /** The row opens a menu (`PlayedAheadLink.menu`). */
  hasMenu: boolean;
  /** A move played ahead that no longer holds: drawn in italic. */
  outdated: boolean;
  /** The Chimera trials the move landed, named and joined. */
  trialNames: string | undefined;
  /** The plan's or the battle goal's word on the turn — as its two values, since the
   *  host may rebuild the `Decisions` table on every render. */
  decisionText: string | undefined;
  /** The plan had nothing to say and the game played the turn on Auto: a
   *  mark before the face instead of a line under the row,
   *  its words in the row's hover. */
  decisionAuto: boolean;
  cols: string;
  rail: boolean;
  cursorRef: RefObject<HTMLDivElement | null>;
  actions: RowActions;
};

/** Two rows' props are the same: every prop by identity, except `extra`,
 *  which the list builds as a fresh array for a linked row on every render
 *  (its lines come from the host's callbacks) — compared by its lines. By
 *  identity alone every played-ahead row redrew on every update: ~670 rows
 *  a list render, 1.2-1.8 s of each turn of ours. */
const sameRow = propsEqual<MoveRowProps>({
  extra: (x, y) => !!x && !!y && x.length === y.length && x.every((v, i) => v === y[i]),
});

/** One move: the hover around the grid row, and the plan's word under it. */
const MoveRow = memo(function MoveRow({
  e,
  ghost,
  pending,
  isCurrent,
  follows,
  isPicked,
  linked,
  tabStop,
  clickable,
  extra,
  hasMenu,
  outdated,
  trialNames,
  decisionText,
  decisionAuto,
  cols,
  rail,
  cursorRef,
  actions,
}: MoveRowProps) {
  const t = useT();
  const { dealt, healed, turnMeter } = moveDelta(e);
  const cursor = isCurrent && !ghost;
  // The Auto mark's words ride the row's own hover: one hover per row.
  const notes = [decisionAuto && decisionText, ...(extra ?? [])].filter(Boolean);
  return (
    <>
      <IconLabel
        label={pending ? actorLabel(t, e) : moveText(t, e)}
        detail={
          pending ? (
            <Typography variant="hint">
              {t("move.inProgressTip", { turn: e.turn ?? "" })}
            </Typography>
          ) : notes.length ? (
            <Stack spacing={CONTROLS.gap.wrap}>
              <MoveDetail e={e} />
              {notes.map((n) => (
                <Typography key={n as string} variant="hint">
                  {n}
                </Typography>
              ))}
            </Stack>
          ) : (
            <MoveDetail e={e} />
          )
        }
        placement="left"
        fullWidth
        wide
      >
        <Box
          // The row on screen — a picked move played ahead too — is the one
          // the list keeps in view.
          ref={isCurrent || follows ? cursorRef : undefined}
          data-move={ghost ? `next-${e.index}` : e.index}
          // The keyboard cursor's row. The ring is painted by the
          // FOCUSED pane (`PANE_SX_CURSOR`), never by the row: a row
          // scrolls out and cannot hold focus itself.
          data-cursor={cursor ? "true" : undefined}
          // The current row keeps its own fill over the selection's (the `ACTOR` rule).
          data-current={isCurrent ? "true" : undefined}
          {...(hasMenu &&
            rowMenuProps(t("move.rowTitle", { turn: e.turn ?? "" }), (at) => actions.menu(e, at)))}
          role={clickable || linked ? "button" : undefined}
          onClick={clickable || linked ? () => actions.pick(e, linked) : undefined}
          {...{ [ACTOR]: unitKey(e.actorOwnerId, e.actorId) }}
          {...(linked && {
            [LINKED]: "true",
            "aria-pressed": isPicked,
            tabIndex: tabStop ? 0 : -1,
            onMouseEnter: () => actions.hover(e),
            onMouseLeave: () => actions.hover(null),
            onFocus: () => actions.hover(e),
            onBlur: () => actions.hover(null),
            onKeyDown: (ev: KeyboardEvent<HTMLElement>) => {
              if (ev.key === "Enter" || ev.key === " ") actions.pick(e, true);
              else if (ev.key === "ArrowDown") actions.step(ev.currentTarget, 1);
              else if (ev.key === "ArrowUp") actions.step(ev.currentTarget, -1);
              else return;
              ev.preventDefault();
              ev.stopPropagation();
            },
          })}
          sx={{
            display: "grid",
            // The row is the whole line: it fills the
            // hover's anchor span, so a picked move is framed edge to edge.
            flex: 1,
            gridTemplateColumns: cols,
            alignItems: "center",
            gap: CONTROLS.gap.wrap,
            px: CONTROLS.pad.tight,
            ...FRAMED,
            borderColor: isCurrent ? "primary.main" : "transparent",
            bgcolor: isCurrent ? "action.selected" : undefined,
            cursor: clickable || linked ? "pointer" : "default",
            ...(linked && {
              "&:focus-visible": {
                outline: `${CONTROLS.focusRing}px solid`,
                outlineColor: "primary.main",
                outlineOffset: -CONTROLS.focusRing,
              },
            }),
            color: e.actorIsPlayer ? "text.primary" : "error.light",
            ...(outdated && { fontStyle: "italic", opacity: 0.7 }),
            minWidth: 0,
          }}
        >
          <Typography variant="hint" noWrap sx={{ color: "text.secondary", ...TABULAR }}>
            {e.turn}
          </Typography>
          {/* The actor's own turn beside the battle's: the boss's clock in
              red, ours in the row's quiet colour. */}
          <Typography
            variant="hint"
            noWrap
            sx={{ ...FIGURE_CELL, color: e.actorIsPlayer ? "text.secondary" : "error.light" }}
          >
            {e.actorTurn || ""}
          </Typography>
          <Box sx={{ position: "relative", lineHeight: 0 }}>
            {/* The move row's plate names who acted. */}
            <ChampFace
              champ={{ typeId: e.actorTypeId }}
              name={e.actorName ?? ""}
              source={{ k: "noCard", why: "hostPlate" }}
            >
              <Face typeId={e.actorTypeId} name={e.actorName} />
            </ChampFace>
            {decisionAuto && <AutoMark label={decisionText} />}
          </Box>
          <SlotCell e={e} pending={pending} />
          {rail ? (
            // Folded, the row has no numbers — but what the move DID besides
            // still shows, as one mark beside the target:
            // the track has the room, the card gets no wider.
            <Stack
              direction="row"
              spacing={CONTROLS.moves.tmGap}
              sx={{ alignItems: "center", minWidth: 0 }}
            >
              <TargetCell e={e} />
              <RowMarks e={e} ghost={ghost} trialNames={trialNames} max={1} />
            </Stack>
          ) : (
            <TargetCell e={e} />
          )}
          {!rail && (
            <>
              <Typography variant="label" noWrap sx={FIGURE_CELL}>
                {dealt > 0 ? `−${fmtNum(Math.round(dealt))}` : ""}
              </Typography>
              <Procs procs={moveProcs(e)} />
              <Typography variant="label" noWrap sx={{ ...FIGURE_CELL, color: "success.main" }}>
                {healed > 0 ? `+${fmtNum(Math.round(healed))}` : ""}
              </Typography>
              <Stack
                direction="row"
                spacing={CONTROLS.moves.tmGap}
                sx={{
                  alignItems: "center",
                  justifyContent: "flex-end",
                  minWidth: 0,
                  overflow: "hidden",
                }}
              >
                {/* What else the move did — see `RowMarks`. A turn meter's
                    figure leaves room for one. */}
                <RowMarks
                  e={e}
                  ghost={ghost}
                  trialNames={trialNames}
                  max={turnMeter !== 0 ? 1 : 4}
                />
                {turnMeter !== 0 && (
                  <>
                    {/* The same glyph the champion card puts beside a
                        turn meter — one icon per concept, app-wide. */}
                    <SpeedRounded
                      sx={{
                        fontSize: CONTROLS.moves.tmGlyph,
                        flexShrink: 0,
                        color: turnMeter < 0 ? "error.light" : "primary.main",
                      }}
                    />
                    <Typography
                      variant="label"
                      noWrap
                      sx={{
                        ...FIGURE_CELL,
                        color: turnMeter < 0 ? "error.light" : "primary.main",
                      }}
                    >
                      {t("move.turnMeter", { n: Math.round(turnMeter) })}
                    </Typography>
                  </>
                )}
              </Stack>
            </>
          )}
        </Box>
      </IconLabel>
      {decisionText != null && !decisionAuto && !rail && (
        <TruncatedText
          variant="hint"
          // Two lines: a give-up that did not land says why, and the whole
          // text still unrolls on hover when it is cut.
          lines={2}
          sx={{
            pl: CONTROLS.moves.decisionIndent,
            color: "text.secondary",
          }}
          text={decisionText}
        />
      )}
    </>
  );
}, sameRow);

/** A row's PLACE in the list: what the list hangs around a row — a
 *  round's heading above the round's first row. Apart from the row on
 *  purpose: the `MoveRow` inside is memoized on the row's own props. */
const MoveRowPlace = memo(function MoveRowPlace({
  headingRound,
  headingTop,
  ...row
}: MoveRowProps & {
  /** The round whose heading opens here; null = none. */
  headingRound: number | null;
  /** The list's very first row: its heading needs no air above it. */
  headingTop: boolean;
}) {
  const t = useT();
  return (
    <Box {...{ [ROW_PLACE]: "" }}>
      {headingRound != null && (
        <TruncatedText
          variant="caps"
          sx={{
            color: "text.secondary",
            px: CONTROLS.pad.tight,
            pt: headingTop ? 0 : CONTROLS.gap.wrap,
          }}
          text={t("move.round", { n: headingRound })}
        />
      )}
      <MoveRow {...row} />
    </Box>
  );
}, sameRow);

/** Marks a row's place (`MoveRowPlace`): what the window measures its pitch on. */
const ROW_PLACE = "data-move-place";
/** Below this many rows the list is drawn whole. */
const WINDOW_FROM = 150;
/** Rows drawn beyond each edge of the view, and the step the window moves in:
 *  a wheel spin is a render every few rows, not one per scroll event. */
const WINDOW_STEP = 10;
/** A row's height before one was measured — only where the first window
 *  falls; the next read takes the pitch off the rows drawn. */
const ROW_GUESS_PX = 26;

/**
 * THE ROWS NEAR THE VIEW, `[start, end, pitch]` over `count` items; null =
 * draw them all. A Hydra runs to 2000 turns, and with every row in the page
 * each landed turn laid the whole list out again: seconds of a blocked page
 * a turn, late in a long fight. The pick lists' window
 * (`useRowWindow`, components.tsx) on the list that scrolls itself: the pitch
 * is the MEDIAN height of the rows drawn (a round heading or a decision line
 * does not drag it), and the spacers only have to reserve about the right
 * total.
 */
function useMoveWindow(host: HTMLElement | null, count: number, newestFirst: boolean) {
  const pitchRef = useRef(ROW_GUESS_PX);
  const read = useCallback(() => {
    if (count < WINDOW_FROM) return "";
    // Before the list is laid out: the LIVE end, where it opens — drawing
    // every row once to find out cost the first open over a second.
    if (host == null) {
      const n = WINDOW_STEP * 4;
      return newestFirst ? `0:${n}:${ROW_GUESS_PX}` : `${count - n}:${count}:${ROW_GUESS_PX}`;
    }
    const heights = [...host.querySelectorAll<HTMLElement>(`:scope > [${ROW_PLACE}]`)]
      .map((el) => el.offsetHeight)
      .sort((x, y) => x - y);
    const median = heights[Math.floor(heights.length / 2)] ?? 0;
    if (median > 0) pitchRef.current = median;
    const pitch = pitchRef.current;
    const [start, end] = windowRange(host.scrollTop, host.clientHeight, pitch, count, WINDOW_STEP);
    const from = Math.floor(start / WINDOW_STEP) * WINDOW_STEP;
    const to = Math.min(count, Math.ceil(end / WINDOW_STEP) * WINDOW_STEP);
    return `${from}:${to}:${pitch}`;
  }, [host, count, newestFirst]);
  const snap = useSyncExternalStore(
    useCallback(
      (onChange: () => void) => {
        if (!host) return () => {};
        host.addEventListener("scroll", onChange, { passive: true });
        // The card resized (the stats above it opened): more or fewer rows fit.
        const resized = new ResizeObserver(onChange);
        resized.observe(host);
        return () => {
          host.removeEventListener("scroll", onChange);
          resized.disconnect();
        };
      },
      [host],
    ),
    read,
    () => "",
  );
  return snap === "" ? null : (snap.split(":").map(Number) as [number, number, number]);
}

/** The items a window draws: those in `[start, end)` and every PINNED one —
 *  the row on screen, the play-ahead's heading and end, the linked rows'
 *  tab stop, which must be there to be scrolled to, stand sticky or take
 *  focus — with one spacer for each run of the rest. */
function windowItems(
  items: { el: ReactNode; pin: boolean }[],
  win: [number, number, number] | null,
): ReactNode[] {
  if (win == null) return items.map((it) => it.el);
  const [start, end, pitch] = win;
  const out: ReactNode[] = [];
  let gap = 0;
  const close = (at: number) => {
    if (gap > 0)
      out.push(<Box key={`gap-${at}`} aria-hidden sx={{ height: gap * pitch, flexShrink: 0 }} />);
    gap = 0;
  };
  items.forEach((it, i) => {
    if (it.pin || (i >= start && i < end)) {
      close(i);
      out.push(it.el);
    } else gap++;
  });
  close(items.length);
  return out;
}

export function MoveList({
  entries,
  current,
  now = false,
  inProgress = null,
  onPick,
  decisions,
  rail = false,
  highlight = null,
  playedAhead = null,
  end = null,
  link,
  newestFirst = false,
  trialName,
  focusKey,
}: {
  entries: HistoryEntry[];
  /** The displayed ROW's index — framed, kept in view, and where the
   *  keyboard cursor sits (`data-cursor`, painted by the focused pane). */
  current: number;
  /** The turn IN PROGRESS: a row for its actor, as soon as she is known —
   *  turn number and face; the cast and what it did fill in when it lands,
   *  in the same row (it has the index the landed row will have). Clicking
   *  it shows the live board. */
  inProgress?: HistoryEntry | null;
  /** No turn is picked: `current` is only the newest one, kept in view. The
   *  board shown is the one after it, so no row is marked as the one shown. */
  now?: boolean;
  onPick?: (row: number) => void;
  decisions?: Decisions;
  /** The COLLAPSED rail: face, skill index (`A2`), turn number, round tag
   *  (`r2`) and the target — the shape of the fight without the words. */
  rail?: boolean;
  /** The selected champion: its own turns are lit, so one list reads as
   *  that champion's record too. */
  highlight?: { ownerId: number; id: number } | null;
  /** THE MOVES THAT FOLLOW a candidate, as a shadow of the fight played
   *  them: shown where "next" is (above a newest-first list, below an
   *  oldest-first one), under a heading whose hover names the candidate
   *  and the outcome (`outcome`). */
  playedAhead?: {
    label: string;
    entries: HistoryEntry[];
    outcome: MoveEnding | null;
    /** The battle goal's word on the play-ahead, beside the heading: one word
     *  badge, the reason in its hover. */
    goal?: { label: string; color: BadgeColor; detail: string } | null;
    /** Throw these moves away and play ahead from scratch — after the
     *  plan changed. Absent = the host has none. */
    again?: { label: string; onClick: () => void; disabled?: boolean };
    /** Throws the moves played ahead away, on both screens (a button of its own, never a click count on the press). */
    clear?: { label: string; onClick: () => void };
    /** The moves NO LONGER HOLD — a different move landed — and are kept on
     *  show, in italic, until Play ahead plays again:
     *  the words said under the heading. */
    outdated?: string;
    /** WHERE IT ENDED: the closing row after the
     *  last move, for the board no move follows — the one the battle goal stopped
     *  the fight on, or the result. A click shows it as a row's board is
     *  shown; absent = it reached no end, or nothing was kept. */
    end?: EndRow | null;
  } | null;
  /** The end of the fight ON SCREEN, once it is over: the row after its
   *  last move, shown while nothing is played ahead of it. */
  end?: EndRow | null;
  /** The rows played ahead answer the pointer (`PlayedAheadLink`); absent = they
   *  are read only, as on the Battle page. */
  link?: PlayedAheadLink;
  /** Newest move at the top (the old reading); by default the list runs
   *  oldest to newest and keeps the newest row in view as turns land. */
  newestFirst?: boolean;
  /** Names a Chimera trial a move landed, for the mark's hover; null for an
   *  id the board cannot place. */
  trialName?: (id: number) => string | null;
  /** Changes when the host shows OTHER rows of the same fight (its filter
   *  was picked or cleared): the row last clicked — else the one on screen —
   *  is then brought back into view, in the middle of the list. A reader who
   *  found a move through the filter must not lose it by clearing it. */
  focusKey?: string;
}) {
  const t = useT();
  const currentRef = useRef<HTMLDivElement | null>(null);
  // THE LIST OWNS ITS SCROLLING (it did not, and could not hold a position it
  // did not own). The pane around it is a column whose head — the title, the
  // Try row, the stats — stays put; this is the part that moves.
  const scrollRef = useRef<HTMLDivElement | null>(null);
  // The list's element as STATE too, for the window: it measures and
  // subscribes the moment the element lands, and may not read a ref in render.
  const [host, setHost] = useState<HTMLDivElement | null>(null);
  const attach = useCallback((node: HTMLDivElement | null) => {
    scrollRef.current = node;
    if (node != null) setHost(node);
  }, []);
  // THE LIST FOLLOWS THE ROW ON SCREEN ONLY WHILE THE READER CAN SEE IT:
  // a turn landing moved `current` and dragged a reader
  // who had scrolled off to read back to it, every turn. Scrolled away, the
  // list holds still; bringing the row back into view (or Live) re-arms it.
  const followRef = useRef(true);
  // SCROLLED TO AN END MEANS STAYING THERE. The list
  // grows at both ends — a turn lands on one, the moves played ahead appear on
  // the other — and the browser holds the scroll OFFSET, so rows arriving above
  // the viewport slide everything down under a reader who had not moved. A
  // reader parked at an end wants that end; anywhere in the middle is a row
  // they chose to look at, and the offset the browser keeps already holds it.
  //
  // Noted on every scroll, so the restore knows where the READER was rather
  // than where the new rows put them. A pixel of slack: a fractional scroll
  // height never reaches an end exactly.
  const atEndRef = useRef<{ top: boolean; bottom: boolean }>({ top: true, bottom: true });
  const noteEnd = () => {
    const el = scrollRef.current;
    if (!el) return;
    const row = currentRef.current?.getBoundingClientRect();
    const view = el.getBoundingClientRect();
    if (row) followRef.current = row.bottom > view.top && row.top < view.bottom;
    atEndRef.current = {
      top: el.scrollTop <= 1,
      bottom: el.scrollHeight - el.scrollTop - el.clientHeight <= 1,
    };
  };
  useEffect(() => {
    if (followRef.current) currentRef.current?.scrollIntoView({ block: "nearest" });
    noteEnd();
  }, [current]);
  // After every commit, before the paint — so the end is back under the reader
  // without a frame of the wrong position in between.
  //
  // THE LIVE END WINS when both read as one (a list nobody has scrolled, and
  // every list short enough not to overflow, reads as parked at both). That is
  // the TOP reading newest-first and the bottom otherwise — the end the new
  // rows land on. Taking `bottom` unconditionally threw a newest-first reader
  // down to the oldest move on any re-render that did not also move `current`,
  // which the row's own `scrollIntoView` then had nothing to correct.
  const holdEnd = () => {
    const el = scrollRef.current;
    if (!el) return;
    const { top, bottom } = atEndRef.current;
    // Both ends, so there is a choice to make: take the live one.
    const end = top && bottom ? (newestFirst ? "top" : "bottom") : top ? "top" : bottom && "bottom";
    if (end === "top") el.scrollTop = 0;
    else if (end === "bottom") el.scrollTop = el.scrollHeight;
  };
  useLayoutEffect(holdEnd);
  // …and whenever the list's own box changes size: the stats above it opening
  // shrink it without a commit here, and a list parked at its end must stay
  // there (the last turn was pushed out of sight under a reader who had not
  // moved).
  const holdEndOnResize = useStableCallback(holdEnd);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => holdEndOnResize());
    ro.observe(el);
    return () => ro.disconnect();
  }, [holdEndOnResize]);
  // The row the reader last clicked, as its `data-move` says it.
  const lastPickRef = useRef<string | null>(null);
  const focusedRef = useRef(focusKey);
  useEffect(() => {
    if (focusedRef.current === focusKey) return;
    focusedRef.current = focusKey;
    const host = scrollRef.current;
    const picked = lastPickRef.current;
    const row =
      (picked != null && host?.querySelector(`[data-move="${CSS.escape(picked)}"]`)) ||
      currentRef.current;
    row?.scrollIntoView({ block: "center" });
    // Where the reader now IS — before the next commit asks (`atEndRef`), or a
    // list that read as parked at its end would be thrown back there.
    noteEnd();
  }, [focusKey]);
  const cols = rail ? CONTROLS.moves.colsRail : CONTROLS.moves.cols;
  // Newest first, and SECTIONED by round: a round's heading sits above its
  // newest row, so reading down the list the heading reads "everything under
  // here is round N". A fight with one round (every clan boss) gets none.
  const ghosts = new Set(playedAhead?.entries ?? []);
  // The moves that follow sit where "next" is: above a newest-first list,
  // below an oldest-first one.
  const ghostRows = playedAhead?.entries ?? [];
  const turns = turnsOf(inProgress ? [...entries, inProgress] : entries);
  const rows = newestFirst
    ? [...ghostRows.slice().reverse(), ...turns.slice().reverse()]
    : [...turns, ...ghostRows];
  // The moves that follow count too: a roll-out that crosses into the next
  // round restarts its turn numbers, and without the heading that read as a
  // list wrapping around.
  const multiRound = rows.some((e) => e.round !== rows[0].round);
  // The play-ahead's heading STAYS IN VIEW: on top
  // while its moves scroll under it, and at the bottom edge while they are
  // still below — a heading's size with full-size buttons, since it is
  // what the rows under it are read by. A child of the LIST itself, not of
  // the moves' block: a sticky box never leaves its parent, so inside the
  // block it could not stand at the bottom while the block was below.
  // ONE chip, always in the same place: the battle goal's word where there is a
  // battle goal, else how the play-ahead ended.
  const aheadChip =
    playedAhead?.goal ??
    (playedAhead?.outcome
      ? {
          label: playedAhead.outcome.word,
          color: playedAhead.outcome.color,
          detail: playedAhead.outcome.text,
        }
      : null);
  const aheadHead = playedAhead && (
    <Box
      sx={{
        position: "sticky",
        top: 0,
        bottom: 0,
        zIndex: 1,
        bgcolor: "background.paper",
      }}
    >
      <Stack
        direction="row"
        sx={{ alignItems: "center", gap: CONTROLS.gap.wrap, px: CONTROLS.pad.tight, minWidth: 0 }}
      >
        {/* Two dashes stand for the heading: its
            words — which play-ahead, and how it ended — are in their hover,
            and the goal's word beside them says the rest. */}
        <IconLabel label={playedAhead.label} detail={playedAhead.outcome?.text}>
          <Typography
            variant="heading"
            noWrap
            role="img"
            aria-label={playedAhead.label}
            sx={{ color: "primary.main" }}
          >
            {AHEAD_DASHES}
          </Typography>
        </IconLabel>
        {aheadChip && (
          // A dot and a word, no frame; it gives way — ellipsed — never the
          // buttons at the right.
          <IconLabel label={aheadChip.label} detail={aheadChip.detail} bare>
            <Stack
              direction="row"
              sx={{ alignItems: "center", gap: CONTROLS.gap.wrap, minWidth: 0 }}
            >
              <ColorDot badgeColor={aheadChip.color} />
              <Typography variant="label" noWrap sx={{ minWidth: 0 }}>
                {aheadChip.label}
              </Typography>
            </Stack>
          </IconLabel>
        )}
        <Box sx={{ flex: 1 }} />
        {playedAhead.again && (
          <IconLabel label={playedAhead.again.label}>
            <IconButton
              aria-label={playedAhead.again.label}
              disabled={playedAhead.again.disabled}
              onClick={playedAhead.again.onClick}
            >
              <RefreshRounded />
            </IconButton>
          </IconLabel>
        )}
        {playedAhead.clear && (
          <IconLabel label={playedAhead.clear.label}>
            <IconButton aria-label={playedAhead.clear.label} onClick={playedAhead.clear.onClick}>
              <ClearAllRounded />
            </IconButton>
          </IconLabel>
        )}
      </Stack>
      {playedAhead.outdated && (
        <Typography variant="hint" component="div" sx={{ px: CONTROLS.pad.tight }}>
          {playedAhead.outdated}
        </Typography>
      )}
    </Box>
  );
  const emptyAhead = playedAhead && ghostRows.length === 0;
  // ONE tab stop for the linked rows, the first; ↑ / ↓ walk the rest — a
  // play-ahead to the end holds hundreds, and a Tab through each would never
  // leave the list.
  const firstLinked = link ? ghostRows.find(link.linked) : undefined;
  // The host's callbacks as they stand NOW, for `actions` to read when a row
  // reports — kept current after every commit, which is before any event.
  const hostRef = useRef({ onPick, link });
  useEffect(() => {
    hostRef.current = { onPick, link };
  });
  // Made once (`RowActions`): nothing in it is captured from a render.
  const [actions] = useState<RowActions>(() => ({
    pick: (e, linked) => {
      lastPickRef.current = linked ? `next-${e.index}` : String(e.index);
      const host = hostRef.current;
      if (linked) host.link?.onPick(e);
      else host.onPick?.(e.index);
    },
    hover: (e) => hostRef.current.link?.onHover(e),
    menu: (e, at) => hostRef.current.link?.menu?.(e, at),
    step: (from, dir) => {
      const all = [
        ...(scrollRef.current?.querySelectorAll<HTMLElement>(`[${LINKED}],[${AHEAD_END}]`) ?? []),
      ];
      all[all.indexOf(from) + dir]?.focus();
    },
  }));
  // An end as a row of its own: the board no move follows. The play-ahead's
  // is walked to with ↑ / ↓ like the linked rows above it; the shown fight's
  // is a landed row, which the pane's own arrows walk.
  const endRowOf = (at: EndRow, ahead: boolean) => (
    <IconLabel
      key={ahead ? "ahead-end" : "end"}
      label={at.text}
      detail={at.line}
      placement="left"
      fullWidth
      wide
    >
      {/* The whole line is the row: it fills the anchor (an inline-flex
          span), and its words ellipse inside it — their whole text is the
          hover's title, as on every row. */}
      <Stack
        direction="row"
        role="button"
        aria-pressed={at.picked}
        tabIndex={-1}
        ref={!ahead && at.picked ? currentRef : undefined}
        {...(ahead
          ? { [AHEAD_END]: "true", ...manualMark("manual.battle.ahead.endMid") }
          : { "data-testid": "move-ending" })}
        onClick={at.onPick}
        onKeyDown={(ev: KeyboardEvent<HTMLElement>) => {
          if (ev.key === "Enter" || ev.key === " ") at.onPick();
          else if (!ahead) return;
          else if (ev.key === "ArrowDown") actions.step(ev.currentTarget, 1);
          else if (ev.key === "ArrowUp") actions.step(ev.currentTarget, -1);
          else return;
          ev.preventDefault();
          ev.stopPropagation();
        }}
        sx={{
          alignItems: "center",
          gap: CONTROLS.gap.wrap,
          px: CONTROLS.pad.tight,
          ...FRAMED,
          borderColor: at.picked ? "primary.main" : "transparent",
          bgcolor: at.picked ? "action.selected" : undefined,
          cursor: "pointer",
          "&:focus-visible": {
            outline: `${CONTROLS.focusRing}px solid`,
            outlineColor: "primary.main",
            outlineOffset: -CONTROLS.focusRing,
          },
          flex: 1,
          minWidth: 0,
        }}
      >
        <Typography
          variant="hint"
          noWrap
          sx={{ flexShrink: 0, color: "text.secondary", ...TABULAR }}
        >
          {at.turn ?? ""}
        </Typography>
        <Typography
          variant="hint"
          noWrap
          sx={{ flex: 1, minWidth: 0, ...(at.color && { color: at.color }) }}
        >
          {at.text}
        </Typography>
      </Stack>
    </IconLabel>
  );
  const endRow = playedAhead?.end && endRowOf(playedAhead.end, true);
  // The shown fight's own end stands at the list's LIVE end — and only while
  // nothing is played ahead of it.
  const landedFoot = end && !playedAhead ? endRowOf(end, false) : null;
  const els = rows.map((e, i) => {
    const ghost = ghosts.has(e);
    // The first row of a round carries its heading — reading downwards,
    // the heading opens the block it names. A played-ahead row's heading is
    // the candidate it follows from; it still gets a round heading where
    // the moves ahead cross into the next round, or the list would read
    // as wrapping around.
    const heading =
      multiRound &&
      (i === 0 || rows[i - 1].round !== e.round || (!ghost && ghosts.has(rows[i - 1])));
    const said = e.turn == null || ghost ? undefined : decisions?.[e.turn];
    // A cast the row itself shows is said once: the plan's line stands
    // only where the move was NOT the plan's.
    // ponytail: the skill is compared, not the target — an area skill's
    // row names no one target; compare targets if a wrong aim ever hides.
    const asPlanned =
      said?.kind === "cast" &&
      [historySkillLabel(e), e.actorKit.find(([id]) => id === e.skillTypeId)?.[1]].includes(
        said.skill,
      );
    // The turn in progress has cast nothing yet: its plan is no mismatch.
    const decision = asPlanned || (said?.kind === "cast" && e === inProgress) ? undefined : said;
    const linked = ghost && link != null && link.linked(e);
    const isPicked = linked && link.picked === e.index;
    // Everything a row is handed is worked out HERE and passed as a
    // primitive (`MoveRowProps`): an unchanged row gets the props it had.
    return (
      <MoveRowPlace
        key={ghost ? `next-${e.index}` : e.index}
        headingRound={heading ? e.round : null}
        headingTop={i === 0}
        e={e}
        ghost={ghost}
        pending={e === inProgress}
        isCurrent={(!now && !ghost && e.index === current) || isPicked || (now && e === inProgress)}
        follows={!ghost && e.index === current}
        isPicked={isPicked}
        linked={linked}
        tabStop={e === firstLinked}
        clickable={onPick != null}
        extra={
          linked
            ? [link.why?.(e), link.line(e)]
            : decision?.best
              ? [bestLine(t, decision.best)]
              : undefined
        }
        hasMenu={ghost && link?.menu != null}
        outdated={ghost && playedAhead?.outdated != null}
        trialNames={
          e.trialsDone && e.trialsDone.length > 0
            ? e.trialsDone.map((id) => trialName?.(id) ?? t("move.trialUnnamedMid")).join(", ")
            : undefined
        }
        decisionText={decision ? decisionWords(t, decision) : undefined}
        decisionAuto={decision?.kind === "nothingFired"}
        cols={cols}
        rail={rail}
        cursorRef={currentRef}
        actions={actions}
      />
    );
  });
  // What a row needs to be drawn wherever the window stands: the row on
  // screen (scrolled to), a picked row played ahead, the linked rows' tab stop.
  const pinned = (e: HistoryEntry) =>
    e.index === current ||
    e === inProgress ||
    e === firstLinked ||
    (link?.picked === e.index && ghosts.has(e));
  const rowItems = els.map((el, i) => ({ el, pin: pinned(rows[i]), ghost: ghosts.has(rows[i]) }));
  const landedItems = rowItems.filter((it) => !it.ghost);
  const aheadItems = rowItems.filter((it) => it.ghost);
  // The end row closes the moves: under the last one reading down,
  // over the newest one reading up. The heading and the end are pinned: one
  // stands sticky over the moves, the other is walked to with the arrows.
  const headItem = { el: <Fragment key="ahead-head">{aheadHead}</Fragment>, pin: true };
  const endItem = { el: endRow, pin: true };
  const aheadAll = aheadItems.length
    ? [headItem, ...(newestFirst ? [endItem, ...aheadItems] : [...aheadItems, endItem])]
    : [];
  const items = newestFirst ? [...aheadAll, ...landedItems] : [...landedItems, ...aheadAll];
  const win = useMoveWindow(host, items.length, newestFirst);
  return (
    <Stack
      ref={attach}
      onScroll={noteEnd}
      spacing={0}
      sx={{
        minWidth: 0,
        flex: 1,
        minHeight: 0,
        overflowY: "auto",
        // Its end gap is the card's (`cardScrollEnd` on the moves card).
        ...SCROLL_END,
        // A windowed list is never the browser's scroll anchor: its spacers
        // are estimates, and an anchor nudged by a swap read as a scroll.
        ...(win && { overflowAnchor: "none" }),
        // The selected champion's own turns, lit — a current row keeps its
        // own (stronger) fill, which its inline `bgcolor` already sets.
        ...(highlight && {
          [`& [${ACTOR}="${unitKey(highlight.ownerId, highlight.id)}"]:not([data-current])`]: {
            bgcolor: "action.hover",
          },
        }),
      }}
    >
      {newestFirst && landedFoot}
      {newestFirst && emptyAhead && aheadHead}
      {windowItems(items, win)}
      {!newestFirst && emptyAhead && aheadHead}
      {!newestFirst && landedFoot}
    </Stack>
  );
}

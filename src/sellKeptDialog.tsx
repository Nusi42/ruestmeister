// The question a Tick round asks when the selection holds pieces the app
// would keep (`guardHold`, the sellfile, a safeguard): which of them may go
// anyway?
//
// The kept pieces come in GROUPS, one per reason and per WHO said so — the
// safeguard or rule by name, the team by name, the never-sell tag by name —
// because that is the unit a user decides about ("the speed safeguard is too
// strict, the team gear stays"). A piece kept for two reasons is in both
// groups: it is one piece, so picking it in one group
// picks it in the other too. A group is ticked whole, or opened to pick
// single pieces, drawn as the Gear grid draws them (`PieceCard`: main stat,
// substats with rolls and glyphs, ascension, wearer, tags). Nothing kept is
// picked at first: the safe answer is the default, and the committing button
// turns red only once a kept piece rides along.
//
// A pick lives for this one round. Nothing is stored; the next round asks
// again.

import { useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import Box from "@mui/material/Box";
import Checkbox from "@mui/material/Checkbox";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import type { HeroRow } from "./api";
import { AppDialog, InfoTip, markName, plainName, TipContent, TruncatedText } from "./components";
import type { SfcPieceLookup } from "./filters/sfcVerdicts";
import { type TranslateFn, useT } from "./i18n";
import { PieceCard } from "./optimizer/gearDetail";
import {
  type AccountData,
  pieceName,
  teamSavedPieces,
  type Teams,
  type UiPiece,
} from "./optimizer/model";
import { guardHolds, type Hold, HOLD_KEY, sfcHold, type SellGuard } from "./sellStage";
import { CONTROLS } from "./theme";

/** One group of kept pieces: what keeps them, in words, and which they are. */
export type KeptGroup = { key: string; label: string; ids: number[] };

/** Every team whose saved gear holds a piece: named teams by name, the
 *  Optimizer's unnamed ones as `null` (they have no name to show). */
function teamsByPiece(teams: Teams): Map<number, (string | null)[]> {
  const out = new Map<number, (string | null)[]>();
  for (const team of Object.values(teams.teams)) {
    const name = team.unnamed || !team.name ? null : team.name;
    for (const id of teamSavedPieces(team)) {
      const names = out.get(id) ?? [];
      if (!names.includes(name)) names.push(name);
      out.set(id, names);
    }
  }
  return out;
}

/** EVERY reason that keeps a piece, each as the group it joins: each
 *  never-sell tag it carries, its in-game lock, each team whose saved gear
 *  holds it, a locked build, the sellfile's rule or safeguard. WHETHER a
 *  piece is kept is `guardHolds` and `sfcHold`'s, the split's own rules;
 *  this only names the tag, team or rule behind each. */
function reasonsOf(
  piece: UiPiece,
  guard: SellGuard,
  sfcPiece: SfcPieceLookup,
  teamsOf: Map<number, (string | null)[]>,
  t: TranslateFn,
): { key: string; label: string }[] {
  const out: { key: string; label: string }[] = [];
  const plain = (hold: Hold) => out.push({ key: hold, label: t(HOLD_KEY[hold]) });
  for (const hold of guardHolds(piece, guard)) {
    if (hold === "tag") {
      const carried = new Set(guard.tags.gear[String(piece.id)] ?? []);
      for (const tag of guard.tags.list) {
        if (carried.has(tag.id) && guard.tags.vetoes.sell.includes(tag.id))
          out.push({
            key: `tag:${tag.id}`,
            label: t("sellStage.keptTag", { tag: markName(tag.label) }),
          });
      }
    } else if (hold === "team") {
      for (const team of teamsOf.get(piece.id) ?? [null]) {
        if (team == null) plain("team");
        else
          out.push({
            key: `team:${team}`,
            label: t("sellStage.keptTeam", { team: markName(team) }),
          });
      }
    } else plain(hold);
  }
  const verdict = sfcPiece?.(piece.id);
  const hold = sfcHold(verdict);
  if (hold && verdict?.rule)
    out.push({
      key: `${hold}:${verdict.rule}`,
      label: t(hold === "safeguard" ? "sellStage.keptSafeguard" : "sellStage.keptRule", {
        rule: verdict.rule,
      }),
    });
  else if (hold) plain(hold);
  return out;
}

/** The kept pieces in their groups, the biggest group first. A piece kept
 *  for several reasons is in SEVERAL groups — it is still one piece, so a
 *  pick made in one group shows in all of them (the pick is by piece id). */
export function keptGroups(
  ids: readonly number[],
  holds: ReadonlyMap<number, Hold>,
  pieceById: ReadonlyMap<number, UiPiece>,
  guard: SellGuard,
  sfcPiece: SfcPieceLookup,
  teams: Teams,
  t: TranslateFn,
): KeptGroup[] {
  const teamsOf = teamsByPiece(teams);
  const by = new Map<string, KeptGroup>();
  for (const id of ids) {
    const piece = pieceById.get(id);
    const reasons = piece ? reasonsOf(piece, guard, sfcPiece, teamsOf, t) : [];
    // The split held it, so there is a reason even where the lookups above
    // found none (a verdict that moved since): that one stands in.
    const hold = holds.get(id);
    if (reasons.length === 0 && hold) reasons.push({ key: hold, label: t(HOLD_KEY[hold]) });
    for (const { key, label } of reasons) {
      const group = by.get(key) ?? { key, label, ids: [] };
      group.ids.push(id);
      by.set(key, group);
    }
  }
  return [...by.values()].sort(
    (a, b) => b.ids.length - a.ids.length || a.label.localeCompare(b.label),
  );
}

/** How much of a list is picked: all, some, or none — a checkbox's three looks. */
function pickState(ids: readonly number[], picked: ReadonlySet<number>) {
  const n = ids.reduce((sum, id) => sum + (picked.has(id) ? 1 : 0), 0);
  return { n, all: n > 0 && n === ids.length, some: n > 0 && n < ids.length };
}

export function SellKeptDialog(props: {
  /** The family's noun as it reads mid-sentence ("artifacts"). */
  family: string;
  /** The pieces that go with no question asked. */
  ready: readonly number[];
  /** The kept ones, and why each is kept. */
  kept: readonly number[];
  holds: ReadonlyMap<number, Hold>;
  pieceById: ReadonlyMap<number, UiPiece>;
  sfcPiece: SfcPieceLookup;
  /** The sell guard the split was made with — read whole here, for every
   *  reason a piece is kept rather than only the first. */
  guard: SellGuard;
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
  onCancel: () => void;
  /** The kept pieces the user picked, in no particular order. */
  onTick: (kept: number[]) => void;
}) {
  const t = useT();
  const { kept, holds, sfcPiece, guard, data, pieceById } = props;
  const groups = useMemo(
    () => keptGroups(kept, holds, pieceById, guard, sfcPiece, data.teams, t),
    [kept, holds, pieceById, guard, sfcPiece, data.teams, t],
  );
  const [picked, setPicked] = useState<ReadonlySet<number>>(() => new Set());
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  // Where a shift-click range starts: the last card clicked, per group.
  const anchorRef = useRef(new Map<string, number>());

  const flip = (ids: readonly number[], on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });

  /** A card clicked: it flips; with Shift held, every card from the last one
   *  clicked in this group to this one takes this one's new state — the Gear
   *  grid's own range gesture. */
  const clickCard = (group: KeptGroup, index: number, e: MouseEvent | KeyboardEvent) => {
    const id = group.ids[index]!;
    const on = !picked.has(id);
    const from = anchorRef.current.get(group.key);
    if (e.shiftKey && from != null) {
      const [lo, hi] = from < index ? [from, index] : [index, from];
      flip(group.ids.slice(lo, hi + 1), on);
    } else {
      flip([id], on);
    }
    anchorRef.current.set(group.key, index);
  };

  const total = pickState(kept, picked);
  const count = props.ready.length + total.n;
  return (
    <AppDialog
      open
      onClose={props.onCancel}
      size="wide"
      tall
      title={
        <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
          <span>{t("sellStage.keptTitle", { kept: kept.length })}</span>
          {/* What this question shows and what can be done in it. */}
          <InfoTip
            wide
            tip={
              <TipContent
                lead={t("sellStage.keptTip.lead")}
                points={[
                  t("sellStage.keptTip.rows"),
                  t("sellStage.keptTip.both"),
                  t("sellStage.keptTip.open"),
                  t("sellStage.keptTip.cards"),
                ]}
                note={t("sellStage.keptTip.sold")}
              />
            }
          />
        </Stack>
      }
      lead={
        <Box component="span" sx={{ whiteSpace: "pre-line" }}>
          {t("sellStage.keptLead", {
            ready: props.ready.length,
            total: props.ready.length + kept.length,
            family: props.family,
            kept: kept.length,
          })}
        </Box>
      }
      // How many of the ticked ones the app would otherwise keep — beside
      // the button, not in it: a verb with two numbers read as nonsense.
      footerHint={total.n > 0 ? t("sellStage.keptRiding", { kept: total.n }) : undefined}
      action={{
        label: t("sellStage.stageShort", { count }),
        onClick: () => props.onTick([...picked]),
        // Red once a kept piece rides along: that part is the override.
        destructive: total.n > 0,
        disabled: count === 0,
        disabledReason: t("sellStage.pickKeptFirst"),
      }}
    >
      <Stack sx={{ minHeight: 0, overflowY: "auto" }}>
        <GroupRow
          label={t("sellStage.keptAll", { count: kept.length })}
          state={total}
          size={kept.length}
          onFlip={() => flip(kept, !total.all)}
        />
        {groups.map((group) => {
          const isOpen = open.has(group.key);
          return (
            <Box key={group.key}>
              <GroupRow
                label={group.label}
                state={pickState(group.ids, picked)}
                size={group.ids.length}
                onFlip={() => flip(group.ids, !pickState(group.ids, picked).all)}
                open={isOpen}
                onOpen={() =>
                  setOpen((prev) => {
                    const next = new Set(prev);
                    if (isOpen) next.delete(group.key);
                    else next.add(group.key);
                    return next;
                  })
                }
              />
              {isOpen && (
                // ponytail: every card of the group is drawn at once; a group
                // of several hundred would want the Gear grid's windowing.
                <Box
                  onKeyDown={(e) => {
                    // Ctrl+A picks the whole open group, as in the Gear grid.
                    if (e.key === "a" && (e.ctrlKey || e.metaKey)) {
                      e.preventDefault();
                      flip(group.ids, true);
                    }
                  }}
                  sx={{
                    display: "grid",
                    gridTemplateColumns: `repeat(auto-fill, minmax(${CONTROLS.gearCard.minW}px, 1fr))`,
                    gap: CONTROLS.gap.wrap,
                    py: CONTROLS.gap.wrap,
                  }}
                >
                  {group.ids.map((id, index) => {
                    const piece = pieceById.get(id);
                    if (!piece) return null;
                    const on = picked.has(id);
                    return (
                      <Box
                        key={id}
                        role="checkbox"
                        aria-checked={on}
                        aria-label={pieceName(piece, t)}
                        tabIndex={0}
                        onClick={(e) => clickCard(group, index, e)}
                        onKeyDown={(e) => {
                          if (e.key === " " || e.key === "Enter") {
                            e.preventDefault();
                            clickCard(group, index, e);
                          }
                        }}
                        sx={{ cursor: "default", userSelect: "none" }}
                      >
                        <PieceCard piece={piece} data={data} heroOf={props.heroOf} selected={on} />
                      </Box>
                    );
                  })}
                </Box>
              )}
            </Box>
          );
        })}
      </Stack>
    </AppDialog>
  );
}

/** One row of the list: open/close (groups only), the tick, what keeps the
 *  pieces, and how many are picked of how many. */
function GroupRow(props: {
  label: string;
  state: ReturnType<typeof pickState>;
  size: number;
  onFlip: () => void;
  open?: boolean;
  onOpen?: () => void;
}) {
  const t = useT();
  return (
    <>
      <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
        {props.onOpen ? (
          <IconButton
            onClick={props.onOpen}
            aria-expanded={props.open}
            aria-label={t(props.open ? "sellStage.hidePieces" : "sellStage.showPieces")}
          >
            {props.open ? <ExpandMoreIcon /> : <ChevronRightIcon />}
          </IconButton>
        ) : (
          // The "all" row has nothing to open; the gap keeps its tick in line.
          <Box sx={{ width: CONTROLS.iconButtonSlot }} />
        )}
        <Checkbox
          checked={props.state.all}
          indeterminate={props.state.some}
          onChange={props.onFlip}
          slotProps={{ input: { "aria-label": plainName(props.label) } }}
        />
        <TruncatedText text={props.label} variant="body" sx={{ flex: 1, minWidth: 0 }} />
        <Typography variant="note">
          {props.state.n > 0
            ? t("sellStage.keptOf", { picked: props.state.n, count: props.size })
            : props.size}
        </Typography>
      </Stack>
      <Divider />
    </>
  );
}

// THE MOVES CARD'S FILTER: one small picker in the
// card's head that narrows the list — landed moves and moves played ahead
// alike — to ONE thing: a champion's moves (ours or the enemy's), one skill
// of theirs, or the moves that did something besides (a Hydra took someone, a
// trial landed, someone fell, …). A right-click on the picker shows every
// move again.
//
// THE FLYOUT IS A PANEL OF ICONS, not a list: a row
// per champion — the face, then the skills they cast as their kit slots
// ("A1", "A2"), in kit order — ours above the enemy's, and under them the
// marks a move can wear, as the glyphs the rows wear. Names wait in hovers.
//
// What is offered comes off the ROWS, never off a board: whoever acted, the
// skills they cast, the marks a move wears (`moveMarksOf`). So a pick always
// has something to show, and the Battle plan tab's card — which has no board
// until an answer brings one — offers exactly what the Battle page does.

import { useMemo, type ReactNode } from "react";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import FilterListOffRounded from "@mui/icons-material/FilterListOffRounded";
import FilterListRounded from "@mui/icons-material/FilterListRounded";
import type { HistoryEntry } from "./api";
import { ChampFace } from "./champFaceParts";
import { FRAMED, IconLabel, TruncatedText } from "./components";
import { kitSlotLabel } from "./fightHistory";
import { useT, type I18nKey } from "./i18n";
import {
  actorLabel,
  Face,
  MarkGlyph,
  MOVE_MARKS,
  moveMarksOf,
  unitKey,
  type MoveMark,
} from "./moveList";
import { CONTROLS, TABULAR } from "./theme";
import { useSessionState } from "./uiSession";

/** No filter: every move. */
const ALL = "";

/** A module table holds catalog KEYS, translated where they render. */
const MARK_LABEL: Record<MoveMark, I18nKey> = {
  devoured: "move.filter.devoured",
  trial: "move.filter.trial",
  deaths: "move.filter.deaths",
  kills: "move.filter.kills",
  revived: "move.filter.revived",
  arrived: "move.filter.arrived",
};

/** A champion the rows saw act, with the skills they saw them cast. */
type FilterUnit = {
  key: string;
  /** The battle-instance id — the board's own order within a side. */
  id: number;
  name: string;
  typeId: number;
  own: boolean;
  skills: { key: string; slot: string; name: string | null; at: number }[];
};

/** What the card's head draws (`MovesCard`), and what narrows the rows. */
export type MoveFilter = {
  chip: {
    icon: ReactNode;
    /** The pick in words, for the chip's hover; null = no filter. The chip
     *  itself is the glyph alone, lit while a pick narrows the list. */
    label: string | null;
    /** The flyout (`MoveFilterPanel`); `close` shuts it after a pick. */
    panel: (close: () => void) => ReactNode;
    /** Every move again — the chip's right-click. */
    onClear: () => void;
  };
  /** A filter is on: an empty list then means "nothing matches". */
  on: boolean;
  /** Changes with the pick: the list brings the row last looked at back
   *  into view when it does (`MoveList.focusKey`). */
  key: string;
  apply: (rows: HistoryEntry[]) => HistoryEntry[];
};

/** The filter of one host's card, remembered under `sessionKey`, offering
 *  what `rows` — every row the card can show — hold. A pick the rows no
 *  longer offer (another fight) reads as no filter. */
export function useMoveFilter(sessionKey: string, rows: HistoryEntry[]): MoveFilter {
  const t = useT();
  const [picked, setPicked] = useSessionState(sessionKey, () => ALL);
  const { units, marks, test, short } = useMemo(() => {
    const units = new Map<string, FilterUnit>();
    const marks = new Set<MoveMark>();
    const test = new Map<string, (e: HistoryEntry) => boolean>();
    const short = new Map<string, string>();
    for (const e of rows) {
      for (const m of moveMarksOf(e)) marks.add(m);
      if (e.turn == null || !e.actorTypeId) continue;
      const unit = unitKey(e.actorOwnerId, e.actorId);
      let u = units.get(unit);
      if (!u) {
        u = {
          key: `u|${unit}`,
          id: e.actorId,
          name: actorLabel(t, e),
          typeId: e.actorTypeId,
          own: e.actorIsPlayer,
          skills: [],
        };
        units.set(unit, u);
        test.set(u.key, (x) => unitKey(x.actorOwnerId, x.actorId) === unit);
        short.set(u.key, u.name);
      }
      const skillTypeId = e.skillTypeId;
      const key = `s|${unit}|${skillTypeId}`;
      if (!skillTypeId || test.has(key)) continue;
      const slot = kitSlotLabel(e.actorKit, skillTypeId) ?? "?";
      const at = e.actorKit.findIndex(([id]) => id === skillTypeId);
      const name = e.actorKit[at]?.[1] ?? null;
      u.skills.push({ key, slot, name, at: at < 0 ? Number.MAX_SAFE_INTEGER : at });
      test.set(
        key,
        (x) => unitKey(x.actorOwnerId, x.actorId) === unit && x.skillTypeId === skillTypeId,
      );
      short.set(key, [u.name, slot, name].filter(Boolean).join(" · "));
    }
    for (const m of MOVE_MARKS) {
      if (!marks.has(m)) continue;
      test.set(`m|${m}`, (x) => moveMarksOf(x).includes(m));
      short.set(`m|${m}`, t(MARK_LABEL[m]));
    }
    // Ours above theirs, each side in the board's own order; a kit in ITS.
    const ordered = [...units.values()].sort(
      (a, b) => Number(b.own) - Number(a.own) || a.id - b.id,
    );
    for (const u of ordered) u.skills.sort((a, b) => a.at - b.at);
    return { units: ordered, marks: MOVE_MARKS.filter((m) => marks.has(m)), test, short };
  }, [rows, t]);
  const match = test.get(picked);
  const value = match ? picked : ALL;
  return {
    chip: {
      icon: <FilterListRounded sx={{ fontSize: CONTROLS.actionGlyph }} />,
      label: match ? (short.get(picked) ?? null) : null,
      panel: (close) => (
        <MoveFilterPanel
          units={units}
          marks={marks}
          value={value}
          onPick={(key) => {
            setPicked(key);
            close();
          }}
        />
      ),
      onClear: () => setPicked(ALL),
    },
    on: match != null,
    key: value,
    apply: (list) => (match ? list.filter(match) : list),
  };
}

/** One thing the panel offers: a framed tile, lit while it is the pick; what
 *  it IS waits in its hover. */
function Pick({
  label,
  detail,
  on,
  onClick,
  children,
}: {
  label: string;
  detail?: string;
  on: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  const T = CONTROLS.plans.skillTile.row;
  return (
    <IconLabel label={label} detail={detail}>
      <ButtonBase
        aria-label={label}
        aria-pressed={on}
        onClick={onClick}
        sx={{
          ...FRAMED,
          minWidth: T,
          height: T,
          px: CONTROLS.pad.tight,
          boxSizing: "border-box",
          borderColor: on ? "primary.main" : "divider",
          bgcolor: on ? "action.selected" : "background.default",
        }}
      >
        {children}
      </ButtonBase>
    </IconLabel>
  );
}

function MoveFilterPanel({
  units,
  marks,
  value,
  onPick,
}: {
  units: FilterUnit[];
  marks: MoveMark[];
  value: string;
  onPick: (key: string) => void;
}) {
  const t = useT();
  const side = (own: boolean) => {
    const of = units.filter((u) => u.own === own);
    if (!of.length) return null;
    return (
      <Stack spacing={CONTROLS.gap.wrap}>
        <TruncatedText
          variant="caps"
          sx={{ color: own ? "primary.main" : "error.main" }}
          text={t(own ? "battle.yourTeam" : "battle.opponent")}
        />
        {of.map((u) => (
          <Stack
            key={u.key}
            direction="row"
            role="group"
            aria-label={u.name}
            spacing={CONTROLS.gap.wrap}
            sx={{ alignItems: "center" }}
          >
            <Pick label={u.name} on={value === u.key} onClick={() => onPick(u.key)}>
              {/* The toggle's name plate stays its hover. */}
              <ChampFace
                champ={{ typeId: u.typeId }}
                name={u.name}
                source={{ k: "noCard", why: "hostPlate" }}
              >
                <Face typeId={u.typeId} name={u.name} />
              </ChampFace>
            </Pick>
            {u.skills.map((k) => (
              <Pick
                key={k.key}
                label={[k.slot, k.name].filter(Boolean).join(" ")}
                detail={u.name}
                on={value === k.key}
                onClick={() => onPick(k.key)}
              >
                {/* A kit slot ("A3") is one word on a button that grows with
                    it: nothing to wrap, nothing to cut — and `Pick`'s plate
                    names the slot and the skill in full. */}
                <Typography variant="label" sx={TABULAR}>
                  {k.slot}
                </Typography>
              </Pick>
            ))}
          </Stack>
        ))}
      </Stack>
    );
  };
  return (
    <Stack spacing={CONTROLS.gap.toolbar} sx={{ p: CONTROLS.pad.box }}>
      <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
        <Pick label={t("battle.movesFilterAll")} on={value === ALL} onClick={() => onPick(ALL)}>
          <FilterListOffRounded sx={{ fontSize: CONTROLS.actionGlyph }} />
        </Pick>
      </Stack>
      {side(true)}
      {side(false)}
      {marks.length > 0 && (
        <Stack spacing={CONTROLS.gap.wrap}>
          <TruncatedText variant="caps" text={t("move.filter.group")} />
          <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ flexWrap: "wrap" }}>
            {marks.map((m) => (
              <Pick
                key={m}
                label={t(MARK_LABEL[m])}
                on={value === `m|${m}`}
                onClick={() => onPick(`m|${m}`)}
              >
                <MarkGlyph mark={m} />
              </Pick>
            ))}
          </Stack>
        </Stack>
      )}
      {units.length === 0 && marks.length === 0 && (
        <Box>
          <Typography variant="hint">{t("battle.noMovesYet")}</Typography>
        </Box>
      )}
    </Stack>
  );
}

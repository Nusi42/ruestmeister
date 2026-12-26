// The fight history strip: one column per turn, left to right, each showing
// WHO acted and WHICH skill they cast. One renderer for the battle board and
// the exported video, so the two can never drift (same rule as champCard).
//
// It reads the recorder's exact cast log (the engine's own `_record.Commands`,
// served per fight by `recorder_history`) rather than inferring from cooldown
// diffs — so A1s and cooldown-reset casts appear correctly.
//
// Geometry is FIXED per column (CONTROLS.battle.historyCol/historyH): a fight
// growing from 3 turns to 80 must never change the strip's height or make the
// board reflow.

import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useEffect, useRef, type Ref } from "react";
import type { HistoryEntry } from "./api";
import { ChampFace } from "./champFaceParts";
import { FRAMED } from "./components";
import { GameIcon, skillForm, skillFormTwin } from "./icons";
import { isPassiveSkill, isPlaceholderSkillName } from "./stats";
import { CONTROLS } from "./theme";
import { useT } from "./i18n";

/**
 * The kit label for the skill an entry recorded ("A1", "A3", "P").
 *
 * Mirrors `kitBadges` (src/stats.ts) exactly — actives count up in kit order,
 * passives read "P", and unnamed internals are skipped so they never shift the
 * numbering. The rules live in one place because a strip that called a cast
 * "A3" while the champion card called it "A4" would be worse than no label.
 */
export function historySkillLabel(entry: HistoryEntry): string | null {
  return kitSlotLabel(entry.actorKit, entry.skillTypeId);
}

/** The same label for any unit's kit — the allies an ally attack called in
 *  carry their own kit beside the skill they used. */
export function kitSlotLabel(kit: [number, string | null][], skillTypeId: number): string | null {
  if (!skillTypeId) return null;
  const ids = kit.map(([id]) => id);
  // The cast as the kit lists it, else its twin in the body the kit was read
  // in: a Mythical casts its other body's skills, and the kit is read after
  // the window, in whichever body it ended.
  const cast = ids.includes(skillTypeId) ? skillTypeId : skillFormTwin(skillTypeId, ids);
  if (cast == null) return null;
  // A kit that lists both bodies numbers each on its own — the second body's
  // A1 is not the kit's A6.
  const form = skillForm(cast);
  let actives = 0;
  for (const [typeId, name] of kit) {
    if (skillForm(typeId) !== form) continue;
    const skill = { name, type_id: typeId } as Parameters<typeof isPassiveSkill>[0];
    if (isPlaceholderSkillName(skill)) continue;
    const passive = isPassiveSkill(skill);
    if (!passive) actives += 1;
    if (typeId === cast) return passive ? "P" : `A${actives}`;
  }
  return null;
}

/**
 * The strip. `current` is the column to mark (the displayed turn); on the board
 * it scrolls to follow playback, in the video it renders a fixed window ending
 * at `current` (a taller/wider stage would shrink the champion cards).
 */
export function FightHistory({
  entries,
  current,
  window: windowSize,
  scroll = true,
}: {
  entries: HistoryEntry[];
  current: number;
  /** Render at most this many columns, ending at `current`. */
  window?: number;
  /** Follow `current` by scrolling (board) vs. render a fixed slice (video). */
  scroll?: boolean;
}) {
  const t = useT();
  // `current` is a ROW (`HistoryEntry.index`) — the one the video frame is
  // drawn for. A row the list does not carry leaves the cursor at the NEWEST
  // entry: reading it as −1 sliced the window to nothing and blanked the
  // whole strip.
  const found = entries.findIndex((e) => e.index === current);
  const cursor = found < 0 ? entries.length - 1 : found;
  const shown = windowSize
    ? entries.slice(Math.max(0, cursor - windowSize + 1), cursor + 1)
    : entries;
  const currentRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!scroll) return;
    currentRef.current?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [current, scroll]);

  // Nothing has been CAST yet — a freshly started fight records its first turn
  // before anyone acts, and a lone empty column reads as a rendering fault
  // rather than as "no history yet".
  if (!entries.some((e) => e.actorTypeId)) return null;

  return (
    <Stack direction="row" spacing={0.5} sx={{ alignItems: "center", minWidth: 0 }}>
      <Typography variant="caps" sx={{ flex: "0 0 auto", mr: CONTROLS.gap.wrap }}>
        {t("battle.turnHistory")}
      </Typography>
      <Box
        sx={{
          display: "flex",
          gap: CONTROLS.battle.historyGap,
          flex: 1,
          minWidth: 0,
          height: CONTROLS.battle.historyH,
          alignItems: "stretch",
          overflowX: scroll ? "auto" : "hidden",
          overflowY: "hidden",
        }}
      >
        {shown.map((e) => (
          <HistoryColumn
            key={e.index}
            entry={e}
            isCurrent={e.index === entries[cursor]?.index}
            ref={e.index === entries[cursor]?.index ? currentRef : undefined}
          />
        ))}
      </Box>
    </Stack>
  );
}

/** One turn's column: the actor's portrait over the skill it cast. */
function HistoryColumn({
  entry,
  isCurrent,
  ref,
}: {
  entry: HistoryEntry;
  isCurrent: boolean;
  ref?: Ref<HTMLDivElement>;
}) {
  const t = useT();
  const label = historySkillLabel(entry);
  // The champion by NAME. A capture that kept no name says so in words — it
  // used to print `#22066`, the stored type id, as if that were who acted.
  const who =
    entry.actorName ?? (entry.actorTypeId ? t("battle.turnActorUnnamed") : t("battle.turnNoCast"));
  return (
    // The strip is drawn only on the video's offscreen stage: nothing
    // hovers there, so the face opens nothing.
    <ChampFace
      champ={{ typeId: entry.actorTypeId }}
      name={who}
      source={{ k: "noCard", why: "silent" }}
    >
      <Box
        ref={ref}
        sx={{
          width: CONTROLS.battle.historyCol,
          flex: "0 0 auto",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: CONTROLS.battle.historyGap,
          ...FRAMED,
          // The current turn is framed; every other column keeps the same box
          // with a transparent border, so marking one never shifts the row.
          borderColor: isCurrent ? "primary.main" : "transparent",
          // Whose turn it was, at a glance: allies and enemies read apart.
          bgcolor: entry.actorIsPlayer ? "action.selected" : "action.hover",
          opacity: entry.actorTypeId ? 1 : CONTROLS.battle.historyEmptyOpacity,
        }}
      >
        {entry.actorTypeId ? (
          <GameIcon
            kind="hero"
            id={entry.actorTypeId}
            size={CONTROLS.battle.historyIcon}
            round
            fallback={who.slice(0, 1)}
          />
        ) : (
          // The portrait's slot stays reserved on a turn with no recorded
          // cast, so those columns line up with the rest.
          <Box
            sx={{
              width: CONTROLS.battle.historyIcon,
              height: CONTROLS.battle.historyIcon,
            }}
          />
        )}
        <Typography variant="hint" noWrap>
          {label ?? t("battle.turnNoSkill")}
        </Typography>
      </Box>
    </ChampFace>
  );
}

/**
 * THE status-effect catalogue — one surface for every place that asks "which
 * effect?": the Optimizer's Scenario pickers and the
 * battle plan's effect chips used to answer it with two lists that looked
 * nothing alike. This one keeps the best of both: every effect the game
 * knows, by icon AND name, buffs and debuffs side by side with their
 * strengths as buttons on the row, and a filter box on top.
 *
 * The grid only draws. What a row means — a Scenario pick with a strength, a
 * plan condition with "any tier" — is the host's: it hands in the entries,
 * says which option of a row is lit, and hears which one was pressed.
 */
import { useMemo, useState, type ReactNode } from "react";
import { Box, Stack, ToggleButton } from "@mui/material";
import CheckRounded from "@mui/icons-material/CheckRounded";
import { IconLabel, PopoutSearch, SectionTitle, TruncatedText, AnchoredPanel } from "./components";
import { useT } from "./i18n";
import { CONTROLS, EFFECT_CATEGORY_COLOR } from "./theme";

/** One option of a row: a strength ("25%"), a named tier ("True Fear"),
 *  "any tier" — or, with no label, the row's single "carried" press. */
export type EffectGridOption = {
  value: string;
  label?: string;
  /** The press's whole name ("Decrease DEF 60%") — its label alone ("60%")
   *  says nothing without the row. */
  aria?: string;
};

export type EffectGridEntry = {
  key: string;
  name: string;
  /** The column it stands in, by the game's own category. */
  kind: "buff" | "debuff" | "neutral";
  icon: ReactNode;
  options: EffectGridOption[];
  /** What a pick of this row does — the hover under its name. */
  detail?: ReactNode;
  /** A glyph beside the name (the not-yet mark), in a reserved slot. */
  marker?: ReactNode;
  /** Extra words the filter matches (the family, a tier name). */
  search?: string;
  /** A group of its own ahead of the three kinds ("Seen in this battle"). */
  group?: string;
  /** Tells two rows of one name apart ("set bonus" for the Shield set's
   *  Shield beside the skill's). */
  note?: string;
};

type PanelProps = {
  entries: EffectGridEntry[];
  /** The option of this row that is lit, or null. */
  picked: (key: string) => string | null;
  /** A press: the option pressed, or null when the lit one was pressed again. */
  onPick: (key: string, value: string | null) => void;
};

/** The catalogue in its own popover — the Optimizer's Effects row. */
export function EffectGrid({
  anchor,
  onClose,
  ...panel
}: PanelProps & { anchor: HTMLElement | null; onClose: () => void }) {
  const t = useT();
  return (
    <AnchoredPanel anchorEl={anchor} onClose={onClose} label={t("effects.rowLabel")}>
      {/* Mounted only while open, so the filter starts empty every time. */}
      {anchor != null && <EffectGridPanel {...panel} />}
    </AnchoredPanel>
  );
}

/** The catalogue's body — for a host that already owns the popover (a
 *  battle plan's effect chip opens it from its own). */
export function EffectGridPanel({ entries, picked, onPick }: PanelProps) {
  const t = useT();
  const [query, setQuery] = useState("");
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q === "") return entries;
    return entries.filter((e) => `${e.name} ${e.search ?? ""}`.toLowerCase().includes(q));
  }, [entries, query]);
  // Columns in one order: a host's own groups first, then buffs, debuffs and
  // the effects that are neither. An empty column is not drawn.
  const columns = useMemo(() => {
    const own = [...new Set(shown.flatMap((e) => (e.group ? [e.group] : [])))];
    const kinds: { title: string; rows: EffectGridEntry[] }[] = [
      ...own.map((g) => ({ title: g, rows: shown.filter((e) => e.group === g) })),
      { title: t("effects.buffs"), rows: shown.filter((e) => !e.group && e.kind === "buff") },
      { title: t("effects.debuffs"), rows: shown.filter((e) => !e.group && e.kind === "debuff") },
      { title: t("effects.other"), rows: shown.filter((e) => !e.group && e.kind === "neutral") },
    ];
    return kinds.filter((c) => c.rows.length > 0);
  }, [shown, t]);
  return (
    <Stack>
      <PopoutSearch
        autoFocus
        placeholder={t("pickMenu.filterPlaceholder")}
        value={query}
        onChange={setQuery}
      />
      <Stack
        direction="row"
        spacing={CONTROLS.gap.section}
        sx={{
          px: CONTROLS.pad.box,
          pb: CONTROLS.pad.box,
          alignItems: "flex-start",
          maxHeight: CONTROLS.statusIcon.popoverMaxH,
          overflow: "auto",
        }}
      >
        {columns.length === 0 && <SectionTitle>{t("effects.noMatch")}</SectionTitle>}
        {columns.map((c) => (
          <Box key={c.title}>
            <SectionTitle>{c.title}</SectionTitle>
            <Box
              sx={{
                display: "grid",
                gridTemplateColumns: `max-content ${CONTROLS.statusIcon.nameW}px max-content max-content`,
                gap: CONTROLS.gap.wrap,
                alignItems: "center",
              }}
            >
              {c.rows.map((e) => (
                <EffectGridRow key={e.key} entry={e} lit={picked(e.key)} onPick={onPick} />
              ))}
            </Box>
          </Box>
        ))}
      </Stack>
    </Stack>
  );
}

function EffectGridRow({
  entry: e,
  lit,
  onPick,
}: {
  entry: EffectGridEntry;
  lit: string | null;
  onPick: (key: string, value: string | null) => void;
}) {
  const t = useT();
  const color = EFFECT_CATEGORY_COLOR[e.kind] ?? "text.primary";
  return (
    <>
      <IconLabel label={e.name} detail={e.detail}>
        <Box component="span" sx={{ display: "inline-flex" }}>
          {e.icon}
        </Box>
      </IconLabel>
      <TruncatedText
        // name-mark-allow: an effect's name, not a thing the rule names
        text={e.note ? t("effects.nameWithNote", { name: e.name, note: e.note }) : e.name}
        variant="body"
        sx={{ color }}
      />
      {/* Reserved: a marked row must not push its buttons out of line. */}
      <Box sx={{ display: "inline-flex", visibility: e.marker ? "visible" : "hidden" }}>
        {e.marker}
      </Box>
      <Stack direction="row" spacing={CONTROLS.gap.wrap}>
        {e.options.map((o) => (
          <ToggleButton
            key={o.value}
            value={o.value}
            selected={lit === o.value}
            aria-label={o.aria ?? o.label ?? t("effects.carried", { name: e.name })}
            onChange={() => onPick(e.key, lit === o.value ? null : o.value)}
          >
            {o.label ?? <CheckRounded fontSize="small" />}
          </ToggleButton>
        ))}
      </Stack>
    </>
  );
}

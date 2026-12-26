// Saved filters ("like the Sellfile Creator's"): a
// filter the user built once, kept under a name, and put back on with one
// click — on every surface that speaks the same filter vocabulary.
//
// Three decisions this rests on, all of them the user's:
//
//   · They belong to the ACCOUNT (a filter can name
//     the account's own tags), kept in its store (`FILTERS_FAMILY`), so they
//     survive a restart and travel between PCs with the profile bundle like
//     every other thing the user authored.
//   · They belong to a CATALOG, not to a screen: a champion filter saved on
//     the Champions page is offered by the optimizer's picker dialog too, and
//     a gear one by the Gear screen and the pool inspector alike. A dimension
//     the surface does not mount is simply skipped — that is what lets the
//     pool inspector's extra verdict filter ride in the same list.
//   · Applying MERGES into what the bar already narrows by rather than
//     replacing it, and clicking an applied one takes it back off. So two
//     saved filters can be worn at once, and a pinned button is a toggle. The
//     per-value rules for "add", "take off" and "already on" are structural
//     and live in `core.tsx` (`mergeValue` / `liftValue` / `holdsValue`) — a
//     dimension declares nothing to take part.
//
// What is saved is only what NARROWS: a dimension resting at its default is
// not written down, so a preset never quietly resets a filter it says nothing
// about.
import { useMemo, useState } from "react";
import Box from "@mui/material/Box";
import Checkbox from "@mui/material/Checkbox";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import KeyboardArrowDownRounded from "@mui/icons-material/KeyboardArrowDownRounded";
import KeyboardArrowUpRounded from "@mui/icons-material/KeyboardArrowUpRounded";
import PushPinOutlined from "@mui/icons-material/PushPinOutlined";
import PushPinRounded from "@mui/icons-material/PushPinRounded";
import { type FilterPreset } from "../api";
import { changeSavedFilters, useSavedFiltersDoc } from "./savedFilters";
import {
  MenuEmptyRow,
  BinIcon,
  AppDialog,
  IconLabel,
  InfoTip,
  MenuRow,
  NameDialog,
  PickMenuRow,
  TileToggle,
  type SavedFilterCluster,
  useConfirm,
  useNowMs,
  useNowOnOpen,
  WhenTip,
  TruncatedText,
  markName,
  type MenuAt,
  RowMenu,
} from "../components";
import { GlyphPicker, letterGlyph } from "../glyphs";
import { clashOf, savedLabel } from "../optimizer/configBar";
import { useFold, useT } from "../i18n";
import { useApp } from "../state";
import { CONTROLS } from "../theme";
import {
  type AnyDim,
  decodeValue,
  encodeValue,
  type FilterSet,
  holdsValue,
  liftValue,
  mergeValue,
} from "./core";
import { MenuIcon } from "../menuIcons";

/** What a saved filter is DRAWN as: the glyph it was given, else the name's
 *  first letter. One definition — the pinned button, the menu row and the
 *  picker's own face all have to agree. */
function faceOf(preset: FilterPreset): string {
  return preset.glyph || letterGlyph(preset.name);
}

/** One dimension a saved filter has something to say about, resolved against
 *  the surface actually showing it. */
type Entry<Row, Ctx> = { dim: AnyDim<Row, Ctx>; value: unknown };

/** What a preset's stored JSON means HERE: its dimensions that this surface
 *  mounts, decoded. A dimension the surface does not have is dropped — the
 *  preset still applies, minus that part — and a malformed snapshot (a
 *  hand-edited store) reads as an empty list rather than throwing. */
function entriesOf<Row, Ctx>(
  preset: FilterPreset,
  dims: readonly AnyDim<Row, Ctx>[],
): Entry<Row, Ctx>[] {
  let raw: unknown;
  try {
    raw = JSON.parse(preset.state);
  } catch {
    return [];
  }
  if (raw == null || typeof raw !== "object" || Array.isArray(raw)) return [];
  const stored = raw as Record<string, unknown>;
  return dims.flatMap((dim) =>
    dim.id in stored ? [{ dim, value: decodeValue(stored[dim.id]) }] : [],
  );
}

/** Everything one preset means to one surface, worked out once per render. */
type Resolved<Row, Ctx> = {
  preset: FilterPreset;
  entries: Entry<Row, Ctx>[];
  /** It says something this surface can act on. */
  applicable: boolean;
  /** Everything it asks for is already in force — so its button is ON and
   *  the next click lifts it back off. */
  applied: boolean;
};

/**
 * A surface's saved filters, ready for its `FilterBar`: the pinned one-click
 * buttons, the menu holding the whole list, and the opener the bar hangs off
 * the Filter button's RIGHT-CLICK.
 *
 * Why a hook returning parts rather than one component: the menu belongs to
 * the Filter button, which the bar owns — so the bar needs the opener, while
 * the pins and the menu itself are rendered where they belong. There is no
 * second "Saved" control in the row; the bar already has a Filter button, and
 * a filter and the filters you saved are the same subject.
 *
 * Everything is null until the account's list has arrived — the bar must not
 * offer an empty saved list for one frame on every start.
 */
export function useSavedFilters<Row, Ctx>(
  /** `CHAMP_CATALOG` / `GEAR_CATALOG` — the vocabulary these dimensions are. */
  catalog: string,
  filter: FilterSet<Row, Ctx>,
): SavedFilterCluster | undefined {
  const { viewAccount } = useApp();
  const doc = useSavedFiltersDoc(viewAccount);
  const confirm = useConfirm();
  const t = useT();
  const fold = useFold();
  // Where the menu opens: the cursor, like every other context menu in the
  // app (the roster row's, the gear cell's).
  // ONE clock for the whole list, restamped per OPENING rather than taken at
  // mount: this cluster is mounted for as long as the page is, so a frozen
  // clock would keep calling a filter saved at 23:50 "today" after midnight.
  const { nowMs, stamp: stampNow } = useNowOnOpen();
  const [menuAt, setMenuAt] = useState<MenuAt | null>(null);
  const openMenu = (at: MenuAt) => {
    stampNow();
    setMenuAt(at);
  };
  const [saveAs, setSaveAs] = useState<string | null>(null);
  const [manageOpen, setManageOpen] = useState(false);

  const { dims, get, patch, isActive } = filter;
  const all = useMemo(() => doc?.presets ?? [], [doc]);
  const mine = useMemo(() => all.filter((p) => p.catalog === catalog), [all, catalog]);

  // The PARSE is separate from the "is it on right now" test on purpose: `get`
  // changes identity on every keystroke in the search box, and re-running
  // `JSON.parse` + `decodeValue` for every saved preset per keystroke is work
  // nothing asked for. What each preset MEANS here only changes when the
  // presets or the surface's dimensions do.
  const parsed = useMemo(
    () => mine.map((preset) => ({ preset, entries: entriesOf(preset, dims) })),
    [mine, dims],
  );

  const resolved = useMemo<Resolved<Row, Ctx>[]>(
    () =>
      parsed.map(({ preset, entries }) => ({
        preset,
        entries,
        applicable: entries.length > 0,
        applied:
          entries.length > 0 &&
          entries.every((e) => holdsValue(get(e.dim), e.value, e.dim.defaultValue)),
      })),
    [parsed, get],
  );

  /** Rewrite this catalog's list, keeping the other catalogs' entries as
   *  they are — the account holds one flat list for every screen. */
  const write = (next: FilterPreset[]) => {
    if (!viewAccount) return;
    // A change that could not be read or saved leaves the list as shown:
    // its readers move only on a change that landed.
    void changeSavedFilters(viewAccount, (d) => ({
      ...d,
      presets: [...d.presets.filter((p) => p.catalog !== catalog), ...next],
    })).catch(() => {});
  };

  /** Put a saved filter ON (merge) or take it OFF (lift) — one state write,
   *  so the list re-filters once. */
  const toggle = (r: Resolved<Row, Ctx>) => {
    const step = r.applied ? liftValue : mergeValue;
    patch(
      Object.fromEntries(
        r.entries.map((e) => [e.dim.id, step(get(e.dim), e.value, e.dim.defaultValue)]),
      ),
    );
  };

  /** What "save" writes down: every dimension that is NARROWING right now. */
  const snapshot = () => {
    const out: Record<string, unknown> = {};
    for (const dim of dims) if (isActive(dim)) out[dim.id] = encodeValue(get(dim));
    return out;
  };
  const activeCount = dims.filter((d) => isActive(d)).length;

  const save = (name: string, glyph: string, pinned: boolean) => {
    // Same name = a deliberate overwrite, within this catalog only — the
    // optimizer's Save as… does exactly this.
    const clash = clashOf(mine, name, fold);
    const entry: FilterPreset = {
      id: clash?.id ?? crypto.randomUUID(),
      name,
      catalog,
      // The pin is decided in the save dialog itself (it starts as the
      // overwritten filter's). An overwrite keeps the face unless a new one
      // was picked: the user is re-cutting what the filter MEANS.
      pinned,
      glyph: glyph || clash?.glyph || "",
      state: JSON.stringify(snapshot()),
      updated_ms: Date.now(),
    };
    write(clash ? mine.map((p) => (p.id === clash.id ? entry : p)) : [...mine, entry]);
  };

  const remove = async (p: FilterPreset) => {
    if (
      await confirm({
        title: t("savedFilter.deleteTitle"),
        detail: t("savedFilter.deleteDetail", { name: p.name }),
        action: t("common.delete"),
      })
    )
      write(mine.filter((x) => x.id !== p.id));
  };

  const update = (id: string, change: Partial<FilterPreset>) =>
    write(mine.map((p) => (p.id === id ? { ...p, ...change } : p)));

  const move = (id: string, by: -1 | 1) => {
    const at = mine.findIndex((p) => p.id === id);
    const to = at + by;
    if (at < 0 || to < 0 || to >= mine.length) return;
    const next = [...mine];
    const [moved] = next.splice(at, 1);
    next.splice(to, 0, moved);
    write(next);
  };

  if (!doc) return undefined;
  const pinned = resolved.filter((r) => r.preset.pinned && r.applicable);

  const pins = (
    <>
      {pinned.map((r) => (
        <IconLabel
          key={r.preset.id}
          label={r.preset.name}
          detail={
            r.applied
              ? t("savedFilter.onTakeItBackOff")
              : t("savedFilter.adds", { n: r.entries.length })
          }
        >
          {/* ICON-ONLY, like the Sellfile Creator's pinned presets:
              the bar gets ONE row and never wraps, so a pinned
              filter costs a square rather than however long its name is. The
              face is the glyph the user picked (Manage…), or the name's first
              letter until they pick one; either way the NAME is one hover
              away, which is where every icon-only control in this app puts
              it. `TileToggle` is that square, with the skin's
              own selected treatment saying which are ON. */}
          <TileToggle
            value={r.preset.id}
            selected={r.applied}
            onChange={() => toggle(r)}
            menu={{ title: t("savedFilter.manageTitle"), open: openMenu }}
          >
            <Box component="span" aria-label={t("savedFilter.named", { name: r.preset.name })}>
              {faceOf(r.preset)}
            </Box>
          </TileToggle>
        </IconLabel>
      ))}
    </>
  );

  const menu = (
    <>
      <RowMenu
        at={menuAt}
        onClose={() => setMenuAt(null)}
        heading={t("savedFilter.manageTitle")}
        add={[
          <MenuRow
            key="saveAs"
            disabled={activeCount === 0}
            onClick={() => {
              setMenuAt(null);
              setSaveAs("");
            }}
            icon={<MenuIcon of="saveAs" />}
            label={t("savedFilter.saveAs")}
            detail={
              activeCount === 0
                ? t("savedFilter.nothingFiltered")
                : t("savedFilter.keeps", { n: activeCount })
            }
          />,
        ]}
        change={
          resolved.length === 0
            ? [
                <MenuEmptyRow
                  key="none"
                  label={t("savedFilter.noneYet")}
                  detail={t("savedFilter.noneYetHint")}
                />,
              ]
            : resolved.map((r) => (
                <PickMenuRow
                  key={r.preset.id}
                  selected={r.applied}
                  disabled={!r.applicable}
                  onClick={() => {
                    setMenuAt(null);
                    toggle(r);
                  }}
                  /* The row wears the SAME face as the pinned button, so a glyph
                     learnt in one place is recognised in the other. */
                  mark
                  faces={
                    <Box component="span" aria-hidden>
                      {faceOf(r.preset)}
                    </Box>
                  }
                  title={r.preset.name}
                  detail={
                    !r.applicable
                      ? t("savedFilter.notApplicable")
                      : r.applied
                        ? t("savedFilter.on")
                        : t("savedFilter.count", { n: r.entries.length })
                  }
                  when={savedLabel(t, r.preset.updated_ms, nowMs)}
                  whenTip={<WhenTip ms={r.preset.updated_ms} />}
                />
              ))
        }
        arrange={[
          <MenuRow
            key="manage"
            disabled={mine.length === 0}
            onClick={() => {
              setMenuAt(null);
              setManageOpen(true);
            }}
            icon={<MenuIcon of="manage" />}
            label={t("savedFilter.manage")}
            detail={t("savedFilter.manageWhat")}
          />,
        ]}
      />

      {saveAs != null && (
        <SaveAsDialog
          existing={mine}
          count={activeCount}
          onClose={() => setSaveAs(null)}
          onSave={(name, glyph, pinned) => {
            setSaveAs(null);
            save(name, glyph, pinned);
          }}
        />
      )}

      {manageOpen && (
        <ManageDialog
          presets={mine}
          onClose={() => setManageOpen(false)}
          onRename={(id, name) => update(id, { name })}
          onGlyph={(id, glyph) => update(id, { glyph })}
          onPin={(id, pinned) => update(id, { pinned })}
          onMove={move}
          onDelete={remove}
        />
      )}
    </>
  );

  return { pins, menu, open: openMenu, count: mine.length };
}

/** Naming the thing being saved: the app's ONE name dialog (a suggested
 *  name, the die, the ✕ — the same as a new team's), with the glyph picked
 *  right here rather than in Manage… afterwards.
 *  A name already taken says so, and the verb turns into Overwrite. */
function SaveAsDialog({
  existing,
  count,
  onClose,
  onSave,
}: {
  existing: FilterPreset[];
  /** How many dimensions are narrowing — what the preset will hold. */
  count: number;
  onClose: () => void;
  onSave: (name: string, glyph: string, pinned: boolean) => void;
}) {
  const t = useT();
  const fold = useFold();
  const [glyph, setGlyph] = useState("");
  // Untouched, the box follows the name: saving over a pinned filter starts
  // pinned, so an overwrite never quietly unpins it.
  const [pin, setPin] = useState<boolean | null>(null);
  const clashAt = (name: string) => clashOf(existing, name, fold);
  const pinnedFor = (name: string) => pin ?? clashAt(name)?.pinned ?? false;
  return (
    <NameDialog
      label={t("savedFilter.nameLabel")}
      kind="filter"
      initial=""
      taken={existing.map((p) => p.name)}
      action={(name) => (clashAt(name) ? t("savedFilter.overwrite") : t("common.save"))}
      helper={(name) => {
        const clash = clashAt(name);
        return clash
          ? t("savedFilter.overwritesExisting", { name: markName(clash.name) })
          : t("savedFilter.holds", { n: count });
      }}
      lead={(name) => <GlyphPicker value={glyph} name={name} onChange={setGlyph} />}
      extra={(name) => (
        <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.wrap }}>
          <Checkbox
            checked={pinnedFor(name)}
            onChange={(e) => setPin(e.target.checked)}
            slotProps={{ input: { "aria-label": t("savedFilter.pinToBar") } }}
          />
          <Typography variant="label">
            {t("savedFilter.pinToBar")}
            <InfoTip tip={t("savedFilter.pinWhy")} />
          </Typography>
        </Stack>
      )}
      onSubmit={(name) => onSave(name, glyph, pinnedFor(name))}
      onClose={onClose}
    />
  );
}

/**
 * The rename box, held LOCALLY until it is done — the optimizer's manager
 * idiom. A preset lives in the store, and saving it is a round trip: writing
 * on every keystroke would both hammer the backend and fight the typist, since
 * the field reads back from a list that has not caught up yet. So the draft
 * is local, Enter or leaving the field commits it, Escape puts it back, and an
 * empty name is no name at all.
 */
function NameField({ value, onCommit }: { value: string; onCommit: (name: string) => void }) {
  const [draft, setDraft] = useState(value);
  // The committed name is the truth: if it changes underneath (a write that
  // did not land, a list replaced from elsewhere), the draft follows it
  // rather than sitting on stale text a later blur would write back over the
  // newer one.
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    setDraft(value);
  }
  const commit = () => {
    const name = draft.trim();
    if (name === "" || name === value) setDraft(value);
    else onCommit(name);
  };
  return (
    <TextField
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") setDraft(value);
      }}
      sx={{ flex: 1, minWidth: 0 }}
    />
  );
}

/** The rare work: rename, pin, reorder, delete — the shape the optimizer's
 *  preset manager already taught, one row per saved filter. */
function ManageDialog({
  presets,
  onClose,
  onRename,
  onGlyph,
  onPin,
  onMove,
  onDelete,
}: {
  presets: FilterPreset[];
  onClose: () => void;
  onRename: (id: string, name: string) => void;
  onGlyph: (id: string, glyph: string) => void;
  onPin: (id: string, pinned: boolean) => void;
  onMove: (id: string, by: -1 | 1) => void;
  onDelete: (preset: FilterPreset) => void;
}) {
  const t = useT();
  // ONE clock for the whole list (see `useNowMs`).
  const nowMs = useNowMs();
  return (
    <AppDialog
      open
      onClose={onClose}
      size="form"
      title={t("savedFilter.manageTitle")}
      // A manager has nothing to COMMIT — every act in it (rename, pin, move,
      // delete) has already happened by the time it is read. So there is one
      // way out and no filled verb beside it.
      cancel={{ label: t("common.close") }}
    >
      <Stack spacing={CONTROLS.gap.wrap} sx={{ pt: CONTROLS.dialog.bodyTop }}>
        {presets.map((p, i) => (
          <Stack
            key={p.id}
            direction="row"
            spacing={CONTROLS.gap.wrap}
            sx={{ alignItems: "center" }}
          >
            {/* The face first, then the name — the row reads in the order
                  the filter bar will show them. */}
            <GlyphPicker value={p.glyph} name={p.name} onChange={(glyph) => onGlyph(p.id, glyph)} />
            <NameField value={p.name} onCommit={(name) => onRename(p.id, name)} />
            <TruncatedText variant="hint" text={savedLabel(t, p.updated_ms, nowMs)} />
            <IconLabel
              label={p.pinned ? t("savedFilter.unpin") : t("savedFilter.pinToBar")}
              detail={p.pinned ? undefined : t("savedFilter.pinWhy")}
            >
              <IconButton
                aria-label={
                  p.pinned
                    ? t("savedFilter.unpinNamed", { name: p.name })
                    : t("savedFilter.pinNamed", { name: p.name })
                }
                onClick={() => onPin(p.id, !p.pinned)}
              >
                {p.pinned ? (
                  <PushPinRounded fontSize="small" color="primary" />
                ) : (
                  <PushPinOutlined fontSize="small" />
                )}
              </IconButton>
            </IconLabel>
            {/* The ends of the list keep their buttons, disabled — a row
                  that lost a control would shift the ones beside it. */}
            <IconLabel label={t("common.moveUp")}>
              <IconButton
                aria-label={t("savedFilter.moveUpNamed", { name: p.name })}
                disabled={i === 0}
                onClick={() => onMove(p.id, -1)}
              >
                <KeyboardArrowUpRounded fontSize="small" />
              </IconButton>
            </IconLabel>
            <IconLabel label={t("common.moveDown")}>
              <IconButton
                aria-label={t("savedFilter.moveDownNamed", { name: p.name })}
                disabled={i === presets.length - 1}
                onClick={() => onMove(p.id, 1)}
              >
                <KeyboardArrowDownRounded fontSize="small" />
              </IconButton>
            </IconLabel>
            <IconLabel label={t("common.delete")}>
              <IconButton
                aria-label={t("savedFilter.deleteNamed", { name: p.name })}
                color="error"
                onClick={() => onDelete(p)}
              >
                <BinIcon fontSize="small" />
              </IconButton>
            </IconLabel>
          </Stack>
        ))}
      </Stack>
    </AppDialog>
  );
}

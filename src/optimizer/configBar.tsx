// The optimizer's config manager: save / load / delete / export named
// optimizer configs, and the run each one was saved with.
//
// One surface, two depths: the header bar carries the
// daily gestures (which config is loaded, is it dirty, Save, and the list to
// load from) one click deep, and the rare bulk work — rename, delete several,
// export a selection, import a file — sits in the Manage dialog behind it.
//
// A config carries its RESULTS, not just its settings: the whole point of
// keeping one is to re-open its builds and equip them later without
// re-searching, so the run travels with the settings that scored it.

import { useRef, useState, type ReactNode } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import ArrowDropDownRounded from "@mui/icons-material/ArrowDropDownRounded";
import KeyboardArrowDownRounded from "@mui/icons-material/KeyboardArrowDownRounded";
import KeyboardArrowUpRounded from "@mui/icons-material/KeyboardArrowUpRounded";
import ScienceRounded from "@mui/icons-material/ScienceRounded";
import VisibilityOffRounded from "@mui/icons-material/VisibilityOffRounded";
import VisibilityRounded from "@mui/icons-material/VisibilityRounded";
import {
  PickMenu,
  VerbMenu,
  BinIcon,
  AppDialog,
  ColorDot,
  FLEX_TRUNCATES,
  IconLabel,
  InfoTip,
  markName,
  MenuEmptyRow,
  MenuRow,
  NameDialog,
  PanelReset,
  PickMenuHeading,
  PickMenuRow,
  slotButtonSx,
  StatusMark,
  TipContent,
  TRUNCATES,
  useConfirm,
  useNowMs,
  useNowOnOpen,
  whenLabel,
  WhenTip,
  Explainer,
  useCutText,
  allRows,
  useControlMenus,
  TruncatedText,
} from "../components";
import { copyName } from "../nameGen";
import { CONTROLS } from "../theme";
import {
  CARD_LABEL,
  CARD_SCOPES,
  PANEL_SCOPE_LABEL,
  PANEL_SCOPES,
  presetCardsOf,
  TAB_CARDS,
  panelPresetDetail,
  type CardScope,
  theorycraftActive,
  type OptimizerPreset,
  type PanelPreset,
  type PanelScope,
  type PresetPlace,
} from "./model";
import { useFold, useT, type TranslateFn } from "../i18n";
import { MenuIcon } from "../menuIcons";

/**
 * The Copy control — `[Copy ▾]` with its two directions (copying is the gesture beside Reset, not two rows buried in the
 * preset menu). The SAME control on every tab bar and in the page header —
 * a tab's opens with that tab's cards ticked, the header's with every card.
 */
export function CopyMenu({
  onCopyFrom,
  onCopyTo,
  targets,
  disabled,
}: {
  onCopyFrom: () => void;
  onCopyTo: () => void;
  /** How many champions a copy could reach; 0 disables both rows. */
  targets?: number | null;
  disabled?: boolean;
}) {
  const t = useT();
  const [menuAt, setMenuAt] = useState<HTMLElement | null>(null);
  return (
    <>
      <Button
        disabled={disabled}
        onClick={(e) => setMenuAt(e.currentTarget)}
        endIcon={<ArrowDropDownRounded />}
      >
        {t("config.copy")}
      </Button>
      <VerbMenu
        anchorEl={menuAt}
        onClose={() => setMenuAt(null)}
        minWidth={CONTROLS.slots.configMenu}
      >
        <MenuRow
          disabled={targets === 0}
          onClick={() => {
            setMenuAt(null);
            onCopyTo();
          }}
          icon={<MenuIcon of="copyTo" />}
          label={t("config.copyTo")}
          detail={targets === 0 ? t("config.copyToNone") : t("config.copyToDetail")}
        />
        <MenuRow
          disabled={targets === 0}
          onClick={() => {
            setMenuAt(null);
            onCopyFrom();
          }}
          icon={<MenuIcon of="copyFrom" />}
          label={t("config.copyFrom")}
          detail={targets === 0 ? t("config.copyFromNone") : t("config.copyFromDetail")}
        />
      </VerbMenu>
    </>
  );
}

/** How many card names the button spells before the rest become a count.
 *  Three fits the footer beside Cancel and the apply verb at the dialog's
 *  narrowest; a fourth name pushed them off the edge. */
const NAMED_CARDS = 3;

/**
 * The copy dialog's WHAT — one button in the dialog's footer, beside the verb
 * it feeds, NAMING the cards that will move; it opens a menu of the cards
 * grouped by tab, a checkbox each (a strip of chips
 * ABOVE the dialog's own title read as a filter bar). A card the team shares
 * while linked is the team's: offered dead, and says so.
 *
 * The button used to read "3 cards": a count says how
 * much moves but never what, and which cards move is the entire question. So
 * it spells the names, and only the tail past `NAMED_CARDS` falls back to a
 * count — the label has to stay a button.
 *
 * The LAST ticked card cannot be unticked: a copy of nothing writes every
 * target back unchanged and closes as if it had worked, so the state is
 * refused where it is reached rather than caught at the verb. Offered dead
 * with its reason, the same way every other impossible control here is.
 */
export function CopyCardsMenu({
  cards,
  linked,
  onChange,
}: {
  cards: readonly CardScope[];
  linked: ReadonlySet<CardScope>;
  onChange: (cards: CardScope[]) => void;
}) {
  const t = useT();
  const [menuAt, setMenuAt] = useState<HTMLElement | null>(null);
  const toggle = (card: CardScope) =>
    onChange(cards.includes(card) ? cards.filter((c) => c !== card) : [...cards, card]);
  // In the menu's own order, not the order they were ticked — the button and
  // the list under it then read the same way down.
  const ticked = CARD_SCOPES.filter((c) => cards.includes(c));
  const names = ticked.slice(0, NAMED_CARDS).map((c) => t(CARD_LABEL[c]));
  const rest = ticked.length - names.length;
  const label =
    ticked.length === 0
      ? t("optimizer.copyCardsNone")
      : // name-mark-allow: the names are the cards' own words, not things the user named
        t(rest > 0 ? "optimizer.copyCardsMore" : "optimizer.copyCardsNames", {
          names: names.join(t("optimizer.copyCardsJoin")),
          rest,
        });
  return (
    <>
      <Button onClick={(e) => setMenuAt(e.currentTarget)} endIcon={<ArrowDropDownRounded />}>
        {label}
      </Button>
      <PickMenu
        anchorEl={menuAt}
        open={menuAt != null}
        onClose={() => setMenuAt(null)}
        width={CONTROLS.slots.configMenu}
        rowCount={PANEL_SCOPES.reduce((n, scope) => n + TAB_CARDS[scope].length, 0)}
        neverFilter
      >
        {PANEL_SCOPES.map((scope) => [
          <PickMenuHeading key={scope}>{t(PANEL_SCOPE_LABEL[scope])}</PickMenuHeading>,
          ...TAB_CARDS[scope].map((card) => {
            const on = cards.includes(card) && !linked.has(card);
            // Linked = the team's, so it cannot move; the LAST one on cannot
            // come off, or the dialog would apply nothing.
            const why = linked.has(card)
              ? t("optimizer.cardLinked", { tab: t("optimizer.tabTeam") })
              : on && ticked.length === 1
                ? t("optimizer.cardKeepOne")
                : undefined;
            return (
              // Stays open on a tick — the point is to tick several.
              <MenuRow
                key={card}
                dense
                disabled={why != null}
                onClick={() => toggle(card)}
                icon={<Checkbox edge="start" checked={on} tabIndex={-1} />}
                label={t(CARD_LABEL[card])}
                detail={why}
              />
            );
          }),
        ])}
      </PickMenu>
    </>
  );
}

/** When a saved thing was last written, in the app's ONE voice for a time
 *  (`whenLabel`, components.tsx): today is the clock, yesterday says so, and
 *  anything older is its date.
 *
 *  It used to be its own `toLocaleString` — the fourth spelling of a date in
 *  the app, beside the run history's, the fight seed's and the archive's, so
 *  the same instant read four ways depending on which list you opened.
 *  The clock is passed in for the same reason the history
 *  passes one: a list must not disagree with itself about which day is today.
 */
export function savedLabel(t: TranslateFn, ms: number, nowMs: number): string {
  return whenLabel(t, ms, nowMs).short;
}

/**
 * The saved thing a NAME would overwrite — one definition for every list of
 * named things the user can save into: filter presets, panel presets, configs.
 * The Save as… dialog warns by it and the save itself acts on it, so they
 * cannot disagree about what counts as the same name.
 *
 * Names are the user's own words, so the match ignores surrounding space and
 * case — folded for the ACTIVE language, since `toLowerCase()` maps Turkish
 * I → ı and would let a Turkish reader save two presets that read identically.
 */
export function clashOf<P extends { name: string }>(
  saved: readonly P[],
  name: string,
  fold: (text: string) => string,
): P | undefined {
  const want = fold(name.trim());
  return want === "" ? undefined : saved.find((p) => fold(p.name.trim()) === want);
}

// --------------------------- hidden & ordered -------------------------------
// A saved preset has a PLACE: the manage dialog is
// where a list is arranged — move a preset up or down, or put it away — and
// the pick list holds the put-away ones back until asked for them.
//
// Both bars below get the same three parts, so the config list and a panel's
// list behave identically.
// ----------------------------------------------------------------------------

/** What the pick list shows, and what it is holding back. */
function pickList<T extends PresetPlace>(list: T[], showHidden: boolean) {
  const hidden = list.filter((p) => p.hidden).length;
  return { shown: showHidden ? list : list.filter((p) => !p.hidden), hidden };
}

/** The pick list's last row when something is put away: the ONE control that
 *  says a shorter list is a choice rather than a loss. */
function HiddenRow({
  count,
  showing,
  onToggle,
}: {
  count: number;
  showing: boolean;
  onToggle: () => void;
}) {
  const t = useT();
  if (count === 0) return null;
  return (
    <MenuRow
      onClick={onToggle}
      icon={showing ? <MenuIcon of="hide" /> : <MenuIcon of="show" />}
      label={showing ? t("config.hideThemAgain") : t("config.showHidden", { count })}
      detail={showing ? t("config.backToShortList") : t("config.putAway", { count })}
    />
  );
}

/** A manage row's place controls: where it sits, and whether it shows.
 *  `IconLabel` rather than a bare Tooltip because the ends of the list are
 *  DISABLED arrows, and a disabled button swallows its own hover. */
function PlaceActions({
  at,
  count,
  hidden,
  onMove,
  onHide,
}: {
  at: number;
  count: number;
  hidden: boolean;
  onMove: (by: -1 | 1) => void;
  onHide: (hidden: boolean) => void;
}) {
  const t = useT();
  return (
    <>
      <IconLabel label={t(at === 0 ? "config.alreadyFirst" : "common.moveUp")}>
        <IconButton aria-label={t("common.moveUp")} disabled={at === 0} onClick={() => onMove(-1)}>
          <KeyboardArrowUpRounded fontSize="small" />
        </IconButton>
      </IconLabel>
      <IconLabel label={t(at === count - 1 ? "config.alreadyLast" : "common.moveDown")}>
        <IconButton
          aria-label={t("common.moveDown")}
          disabled={at === count - 1}
          onClick={() => onMove(1)}
        >
          <KeyboardArrowDownRounded fontSize="small" />
        </IconButton>
      </IconLabel>
      <IconLabel
        label={t(hidden ? "config.showInList" : "config.hideFromList")}
        detail={hidden ? undefined : t("config.hideKeepsAll")}
      >
        {/* The same eye, the same reading as the Tags dialog's: the icon
            shows what the row IS, and clicking flips it. */}
        <IconButton
          aria-label={t(hidden ? "config.show" : "config.hide")}
          onClick={() => onHide(!hidden)}
        >
          {hidden ? (
            <VisibilityOffRounded fontSize="small" />
          ) : (
            <VisibilityRounded fontSize="small" />
          )}
        </IconButton>
      </IconLabel>
    </>
  );
}

/** The put-away marker, wherever a hidden preset is shown anyway. A MARK
 *  like every other state — and the SAME crossed eye
 *  the row's own hide button wears, so the state and the act that causes it
 *  read as one thing. */
function HiddenTag() {
  const t = useT();
  return (
    <StatusMark
      icon={<VisibilityOffRounded />}
      label={t("config.hiddenTag")}
      detail={t("config.hiddenTagTip")}
    />
  );
}

/** A config (or a history run) whose settings carry theorycraft — glyph
 *  floors, ascension picks or the level-16 / max-ascension upgrades. Its
 *  scores are what those pieces WOULD do, so the list says so before you load
 *  it. Shared with the run history, the pieces panel, the Scenario rows and
 *  the run band — one spelling of the word and one explanation of it.
 *
 *  A MARK rather than a word badge: the flask says
 *  "these numbers are hypothetical" at a glance, and the word is one hover
 *  away. It began as a mark in the run history alone, where a second word
 *  badge beside a name was what pushed the name into an ellipsis; every
 *  other surface wanted the same compactness for the same reason — a config
 *  row carries this beside its name too, and the run band beside a
 *  dot-separated fact line that is already ellipsing. */
export function TheorycraftTag({ tip, breathe }: { tip?: string; breathe?: boolean } = {}) {
  const t = useT();
  return (
    <StatusMark
      icon={<ScienceRounded />}
      label={t("config.theorycraftTag")}
      color="primary"
      // Inside the optimizer's tabs a flask APPEARS where a pick was just
      // made, and a still glyph there went unnoticed:
      // it breathes. The lists and the run band name a finished thing and
      // stay still.
      breathe={breathe}
      // A surface that knows WHAT was theorycrafted says so on the hover
      // (the Scenario rows: "Scored instead of …"); the generic line is
      // for the lists, which only know that something was.
      detail={tip ?? t("config.theorycraftTagTip")}
    />
  );
}

/** What a config holds, in one line: its champion label and its run.
 *
 *  The AGE used to end this line too. It has its own column on the shared
 *  row now (`PickMenuRow`), which is what makes it scannable down the list —
 *  saying it twice would just make the line longer. */
function presetDetail(p: OptimizerPreset, t: TranslateFn): string {
  const parts: string[] = [];
  if (p.championName) parts.push(p.championName);
  parts.push(
    p.run ? t("config.savedBuilds", { count: p.run.builds.length }) : t("config.settingsOnly"),
  );
  return parts.join(t("config.detailJoin"));
}

export type ConfigBarProps = {
  presets: OptimizerPreset[];
  /** The loaded config (null = none, or the settings were never saved). */
  loadedId: string | null;
  /** The live settings differ from the loaded config — Save means something. */
  dirty: boolean;
  /** True while a run is going: loading a config mid-run would swap the
   *  settings under it, so the load gestures rest. */
  busy: boolean;
  /** A finished run is on screen and can be saved along with the config. */
  hasRun: boolean;
  onSave: (opts: { id: string | null; name: string; withRun: boolean }) => void;
  onLoad: (preset: OptimizerPreset, opts: { withRun: boolean }) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (ids: string[]) => void;
  /** Put a config away, or bring it back — it keeps everything either way. */
  onHide: (id: string, hidden: boolean) => void;
  /** Move it one place up (`-1`) or down (`1`) in the user's own order. */
  onMove: (id: string, by: -1 | 1) => void;
  onExport: (ids: string[]) => void;
  onImport: (file: File) => void;
  /** The WHOLE-setup resets, last in the menu: each
   *  tab bar resets its own tab, so the header needs no button of its own.
   *  Each asks first, on its own. */
  resets?: {
    key: string;
    label: string;
    detail?: string;
    icon: ReactNode;
    disabled?: boolean;
    run: () => void;
  }[];
};

export function ConfigBar(props: ConfigBarProps) {
  const t = useT();
  const fold = useFold();
  // ONE clock for the whole list — two rows either side of a midnight tick
  // must not disagree about which day is today. Restamped per OPENING rather
  // than taken at mount: this bar lives as long as the page does, so a clock
  // frozen at mount would still call 23:50 "today" after midnight.
  const { nowMs, stamp: stampNow } = useNowOnOpen();
  const [menuAt, setMenuAt] = useState<HTMLElement | null>(null);
  const [saveAs, setSaveAs] = useState<{ name: string; withRun: boolean } | null>(null);
  const [manageOpen, setManageOpen] = useState(false);
  // Whether the pick list is currently showing what was put away. A view, not
  // a setting: it lives as long as the page does and starts short again.
  const [showHidden, setShowHidden] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const loaded = props.presets.find((p) => p.id === props.loadedId) ?? null;
  const { shown, hidden: hiddenCount } = pickList(props.presets, showHidden);
  // The button's name gives way at a narrow window; while it is cut, the one
  // plate leads with the whole name over the control's own words.
  const { measure: measureName, cut: nameCut } = useCutText();

  const openSaveAs = () =>
    setSaveAs({
      // A copy is named by the ONE copy rule ("X (copy 2)", in every
      // language); nothing loaded opens with a rolled name.
      name: loaded
        ? copyName(
            t,
            loaded.name,
            props.presets.map((p) => p.name),
          )
        : "",
      // Saving a config while results are on screen keeps them by default —
      // that is what makes the config re-openable later.
      withRun: props.hasRun,
    });

  return (
    <>
      {/* Which config is loaded, and whether the live settings still match
          it. Without the dirty dot the name lies the moment a slider moves. */}
      <Explainer
        tip={
          <Stack spacing={0.5}>
            {nameCut && loaded && <Box component="span">{loaded.name}</Box>}
            <TipContent
              lead={
                loaded
                  ? t(props.dirty ? "config.loadedDirty" : "config.loadedClean", {
                      name: markName(loaded.name),
                    })
                  : t("config.noneLoaded")
              }
              points={[t("config.pointKeeps"), t("config.pointResults")]}
            />
          </Stack>
        }
      >
        <Button
          onClick={(e) => {
            stampNow();
            setMenuAt(e.currentTarget);
          }}
          endIcon={<ArrowDropDownRounded />}
          sx={{
            ...slotButtonSx(CONTROLS.slots.optimizerConfig, CONTROLS.gap.wrap),
            // Gives way, to a floor, so the header never wraps (see the token).
            flexShrink: 1,
            minWidth: CONTROLS.slots.optimizerConfigMin,
          }}
        >
          {/* Reserved dot slot: appearing on edit must not shift the name. */}
          <Box
            component="span"
            sx={{ width: CONTROLS.dotSize, display: "inline-flex", flex: "0 0 auto" }}
          >
            {props.dirty && <ColorDot badgeColor="warning" />}
          </Box>
          <Typography ref={measureName} variant="body" noWrap sx={TRUNCATES}>
            {loaded ? loaded.name : t("config.noConfig")}
          </Typography>
        </Button>
      </Explainer>

      <VerbMenu
        anchorEl={menuAt}
        onClose={() => setMenuAt(null)}
        minWidth={CONTROLS.slots.configMenu}
      >
        <MenuRow
          disabled={loaded == null || !props.dirty}
          onClick={() => {
            setMenuAt(null);
            if (loaded) props.onSave({ id: loaded.id, name: loaded.name, withRun: props.hasRun });
          }}
          icon={<MenuIcon of="save" />}
          label={loaded ? t("config.saveNamed", { name: markName(loaded.name) }) : t("config.save")}
          detail={
            loaded == null
              ? t("config.nothingLoaded", { saveAs: t("config.saveAs") })
              : props.dirty
                ? t(props.hasRun ? "config.overwriteWithResults" : "config.overwrite")
                : t("config.noChanges")
          }
        />
        <MenuRow
          onClick={() => {
            setMenuAt(null);
            openSaveAs();
          }}
          icon={<MenuIcon of="saveAs" />}
          label={t("config.saveAs")}
        />

        <Divider />

        {shown.length === 0 && (
          <MenuEmptyRow
            label={t(hiddenCount > 0 ? "config.everyConfigHidden" : "config.noConfigsYet")}
            detail={t(hiddenCount > 0 ? "config.showThemBelow" : "config.saveAsKeepsSettings", {
              manage: t("config.manage"),
            })}
          />
        )}
        {shown.map((p) => (
          <PickMenuRow
            key={p.id}
            selected={p.id === props.loadedId}
            disabled={props.busy}
            onClick={() => {
              setMenuAt(null);
              props.onLoad(p, { withRun: p.run != null });
            }}
            title={p.name}
            // The tags ride WITH the name: what a config assumes is part of
            // picking it, not a detail to discover after loading. On the
            // shared row they never shrink, so a long config name ellipses
            // into them instead of squeezing them away.
            titleBadges={
              <>
                {theorycraftActive(p.settings) && <TheorycraftTag />}
                {p.hidden && <HiddenTag />}
              </>
            }
            detail={presetDetail(p, t)}
            when={savedLabel(t, p.updatedMs, nowMs)}
            whenTip={<WhenTip ms={p.updatedMs} />}
          />
        ))}
        <HiddenRow
          count={hiddenCount}
          showing={showHidden}
          onToggle={() => setShowHidden((v) => !v)}
        />

        <Divider />

        <MenuRow
          onClick={() => {
            setMenuAt(null);
            fileRef.current?.click();
          }}
          icon={<MenuIcon of="importFile" />}
          label={t("config.importFromFile")}
        />
        <MenuRow
          disabled={props.presets.length === 0}
          onClick={() => {
            setMenuAt(null);
            props.onExport(props.presets.map((p) => p.id));
          }}
          icon={<MenuIcon of="exportFile" />}
          label={t("config.exportAll")}
        />
        <MenuRow
          disabled={props.presets.length === 0}
          onClick={() => {
            setMenuAt(null);
            setManageOpen(true);
          }}
          icon={<MenuIcon of="manage" />}
          label={t("config.manage")}
          detail={t("config.manageDetail")}
        />
        {props.resets?.length ? <Divider /> : null}
        {props.resets?.map((r) => (
          <MenuRow
            key={r.key}
            destructive
            disabled={r.disabled}
            onClick={() => {
              setMenuAt(null);
              r.run();
            }}
            icon={r.icon}
            label={r.label}
            detail={r.detail}
          />
        ))}
      </VerbMenu>

      <input
        ref={fileRef}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) props.onImport(f);
          e.target.value = "";
        }}
      />

      {saveAs && (
        <SaveAsDialog
          initial={saveAs}
          hasRun={props.hasRun}
          existing={props.presets}
          onClose={() => setSaveAs(null)}
          onSave={(name, withRun) => {
            setSaveAs(null);
            // Same name = deliberate overwrite of that config.
            const clash = clashOf(props.presets, name, fold);
            props.onSave({ id: clash?.id ?? null, name, withRun });
          }}
        />
      )}

      {manageOpen && (
        <ManageDialog
          presets={props.presets}
          onClose={() => setManageOpen(false)}
          onRename={props.onRename}
          onDelete={props.onDelete}
          onHide={props.onHide}
          onMove={props.onMove}
          onExport={props.onExport}
        />
      )}
    </>
  );
}

/**
 * The panel-scoped twin of `ConfigBar` (proposal §2).
 *
 * Deliberately the SAME shape as the page header's `[config ▾] [Reset]`, one
 * level down — a user who has used that control has used this one. It sits
 * where the panel's `PanelReset` already sat, so no panel grows a new row.
 *
 * A panel preset is account-wide: a slot template or a set of glyph floors is
 * worth exactly as much on the next champion.
 */
export function PanelBar({
  scope,
  presets,
  loadedId,
  dirty,
  onSave,
  onLoad,
  onRename,
  onDelete,
  onHide,
  onMove,
  onReset,
  compact,
}: {
  scope: PanelScope;
  /** This scope's presets only — the caller filters. */
  presets: PanelPreset[];
  loadedId: string | null;
  /** The panel differs from the preset it loaded. */
  dirty: boolean;
  onSave: (opts: { id: string | null; name: string }) => void;
  onLoad: (preset: PanelPreset) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (ids: string[]) => void;
  /** Put a preset away, or bring it back. */
  onHide: (id: string, hidden: boolean) => void;
  /** Move it one place up (`-1`) or down (`1`) within this scope's list. */
  onMove: (id: string, by: -1 | 1) => void;
  onReset: () => void;
  /** A phone's tab strip: a narrower preset button, Reset as its icon. */
  compact?: boolean;
}) {
  const [menuAt, setMenuAt] = useState<HTMLElement | null>(null);
  const [saveAs, setSaveAs] = useState<string | null>(null);
  const [manageOpen, setManageOpen] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const loaded = presets.find((p) => p.id === loadedId) ?? null;
  const t = useT();
  const fold = useFold();
  // ONE clock for the whole list (see `useNowMs`).
  const nowMs = useNowMs();
  // The table holds a KEY; the panel's name becomes text once, here, and
  // every sentence below takes it as a value.
  const noun = t(PANEL_SCOPE_LABEL[scope]);
  const { shown, hidden: hiddenCount } = pickList(presets, showHidden);
  // The Gear pool tab's bar is Copy and Reset alone: its one card never
  // goes into a preset (`presetCardsOf`), so there is nothing to save.
  const withPresets = presetCardsOf(scope).length > 0;
  return (
    <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
      {withPresets && (
        <Explainer
          tip={
            <TipContent
              lead={
                loaded
                  ? t(dirty ? "config.loadedDirty" : "config.loadedClean", {
                      name: markName(loaded.name),
                    })
                  : t("config.panelNoneLoaded", { panel: noun })
              }
              points={[t("config.panelPointHolds", { panel: noun }), t("config.panelPointAccount")]}
            />
          }
        >
          {/* Bordered like every other button: this is
            the page header's control one level down, and it used to be the
            one `variant="text"` in the app — a borderless label floating
            beside an outlined Reset read as a caption, not a control. */}
          <Button
            onClick={(e) => setMenuAt(e.currentTarget)}
            endIcon={<ArrowDropDownRounded />}
            sx={slotButtonSx(
              compact ? CONTROLS.slots.optimizerConfigCompact : CONTROLS.slots.optimizerConfig,
              CONTROLS.gap.wrap,
            )}
          >
            {/* Reserved dot slot — appearing on edit must not shift the name. */}
            <Box
              component="span"
              sx={{ width: CONTROLS.dotSize, display: "inline-flex", flex: "0 0 auto" }}
            >
              {dirty && <ColorDot badgeColor="warning" />}
            </Box>
            <Typography variant="body" noWrap sx={TRUNCATES}>
              {loaded ? loaded.name : t("config.noPreset")}
            </Typography>
          </Button>
        </Explainer>
      )}
      <PanelReset onReset={onReset} panel={noun} compact={compact} />

      <VerbMenu
        anchorEl={menuAt}
        onClose={() => setMenuAt(null)}
        minWidth={CONTROLS.slots.configMenu}
      >
        <MenuRow
          disabled={loaded == null || !dirty}
          onClick={() => {
            setMenuAt(null);
            if (loaded) onSave({ id: loaded.id, name: loaded.name });
          }}
          icon={<MenuIcon of="save" />}
          label={loaded ? t("config.saveNamed", { name: markName(loaded.name) }) : t("config.save")}
          detail={
            loaded == null
              ? t("config.nothingLoaded", { saveAs: t("config.saveAs") })
              : dirty
                ? t("config.panelOverwrite", { panel: noun })
                : t("config.noChanges")
          }
        />
        <MenuRow
          onClick={() => {
            setMenuAt(null);
            setSaveAs(
              loaded
                ? copyName(
                    t,
                    loaded.name,
                    presets.map((p) => p.name),
                  )
                : "",
            );
          }}
          icon={<MenuIcon of="saveAs" />}
          label={t("config.saveAs")}
          detail={t("config.panelOnly", { panel: noun })}
        />

        <Divider />

        {shown.length === 0 && (
          <MenuEmptyRow
            label={t(hiddenCount > 0 ? "config.everyPanelHidden" : "config.noPanelPresetsYet", {
              panel: noun,
            })}
            detail={t(hiddenCount > 0 ? "config.showThemBelow" : "config.saveAsKeepsPanel", {
              manage: t("config.manage"),
            })}
          />
        )}
        {shown.map((p) => (
          <PickMenuRow
            key={p.id}
            selected={p.id === loadedId}
            onClick={() => {
              setMenuAt(null);
              onLoad(p);
            }}
            title={p.name}
            titleBadges={p.hidden ? <HiddenTag /> : undefined}
            detail={panelPresetDetail(p)}
            when={savedLabel(t, p.updatedMs, nowMs)}
            whenTip={<WhenTip ms={p.updatedMs} />}
          />
        ))}
        <HiddenRow
          count={hiddenCount}
          showing={showHidden}
          onToggle={() => setShowHidden((v) => !v)}
        />

        <Divider />

        <MenuRow
          disabled={presets.length === 0}
          onClick={() => {
            setMenuAt(null);
            setManageOpen(true);
          }}
          icon={<MenuIcon of="manage" />}
          label={t("config.manage")}
          detail={t("config.managePanelDetail")}
        />
      </VerbMenu>

      {saveAs != null && (
        <PanelSaveAsDialog
          initial={saveAs}
          noun={noun}
          existing={presets}
          onClose={() => setSaveAs(null)}
          onSave={(name) => {
            setSaveAs(null);
            // Same name = deliberate overwrite, within this scope only.
            const clash = clashOf(presets, name, fold);
            onSave({ id: clash?.id ?? null, name });
          }}
        />
      )}

      {manageOpen && (
        <PanelManageDialog
          noun={noun}
          presets={presets}
          onClose={() => setManageOpen(false)}
          onRename={onRename}
          onDelete={onDelete}
          onHide={onHide}
          onMove={onMove}
        />
      )}
    </Stack>
  );
}

/** Naming a panel preset: the app's ONE name dialog, with config words for
 *  the die. A name already taken says so, and the verb turns into
 *  Overwrite. */
function PanelSaveAsDialog({
  initial,
  noun,
  existing,
  onClose,
  onSave,
}: {
  initial: string;
  noun: string;
  existing: PanelPreset[];
  onClose: () => void;
  onSave: (name: string) => void;
}) {
  const t = useT();
  const fold = useFold();
  const clashAt = (name: string) => clashOf(existing, name, fold);
  return (
    <NameDialog
      label={t("config.name")}
      kind="config"
      initial={initial}
      taken={existing.map((p) => p.name)}
      action={(name) => t(clashAt(name) ? "config.overwriteAction" : "config.save")}
      helper={(name) => {
        const clash = clashAt(name);
        return clash
          ? t("config.overwritesExisting", { name: markName(clash.name) })
          : t("config.panelHoldsOnly", { panel: noun });
      }}
      onSubmit={onSave}
      onClose={onClose}
    />
  );
}

/** A preset's name while it is edited: kept on Enter or on leaving the field,
 *  dropped on Escape or when left empty. */
function RenameField({
  row,
  edited,
  onEdit,
  onRename,
}: {
  row: { id: string; name: string };
  edited: string;
  onEdit: (next: { id: string; name: string } | null) => void;
  onRename: (id: string, name: string) => void;
}) {
  return (
    <TextField
      autoFocus
      value={edited}
      onChange={(e) => onEdit({ id: row.id, name: e.target.value })}
      onBlur={() => {
        const name = edited.trim();
        if (name !== "" && name !== row.name) onRename(row.id, name);
        onEdit(null);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") onEdit(null);
      }}
      sx={{ flex: 1 }}
    />
  );
}

function PanelManageDialog({
  noun,
  presets,
  onClose,
  onRename,
  onDelete,
  onHide,
  onMove,
}: {
  noun: string;
  presets: PanelPreset[];
  onClose: () => void;
  onRename: (id: string, name: string) => void;
  onDelete: (ids: string[]) => void;
  onHide: (id: string, hidden: boolean) => void;
  onMove: (id: string, by: -1 | 1) => void;
}) {
  const t = useT();
  // ONE clock for the whole list (see `useNowMs`).
  const nowMs = useNowMs();
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const confirm = useConfirm();
  const askDelete = async (p: PanelPreset) => {
    if (
      await confirm({
        title: t("config.deleteNamed", { name: markName(p.name) }),
        detail: t("config.deletePanelDetail", { panel: noun }),
        action: t("config.delete"),
      })
    )
      onDelete([p.id]);
  };
  return (
    <AppDialog
      open
      onClose={onClose}
      size="form"
      title={t("config.savedPanelPresets", { panel: noun })}
      // The hint belongs with the controls it explains, not above the list.
      footerHint={t("config.renameHint")}
      // A manager commits nothing: renaming, reordering and deleting have all
      // already happened by the time it is closed.
      cancel={{ label: t("config.close") }}
    >
      {/* The whole list, hidden ones included: this is where a list is
            arranged, and a preset you cannot see here would be unreachable. */}
      <Stack divider={<Divider />}>
        {presets.map((p, i) => (
          <Stack
            key={p.id}
            direction="row"
            sx={{ alignItems: "center", gap: CONTROLS.gap.wrap, minHeight: CONTROLS.configRow }}
          >
            {editing?.id === p.id ? (
              <RenameField row={p} edited={editing.name} onEdit={setEditing} onRename={onRename} />
            ) : (
              <Box
                sx={{
                  ...FLEX_TRUNCATES,
                  cursor: "text",
                  // Put away, and it looks it — while the row's own controls
                  // stay at full strength, since this is where you get it back.
                  opacity: p.hidden ? CONTROLS.hiddenRowOpacity : undefined,
                }}
                onClick={() => setEditing({ id: p.id, name: p.name })}
              >
                <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
                  <TruncatedText variant="body" component="p" text={p.name} />
                  {p.hidden && <HiddenTag />}
                </Stack>
                <TruncatedText
                  variant="hint"
                  text={`${panelPresetDetail(p)} · ${savedLabel(t, p.updatedMs, nowMs)}`}
                />
              </Box>
            )}
            <PlaceActions
              at={i}
              count={presets.length}
              hidden={p.hidden}
              onMove={(by) => onMove(p.id, by)}
              onHide={(hidden) => onHide(p.id, hidden)}
            />
            <IconLabel label={t("config.deleteThisPreset")}>
              <IconButton
                aria-label={t("config.delete")}
                color="error"
                onClick={() => void askDelete(p)}
              >
                <BinIcon fontSize="small" />
              </IconButton>
            </IconLabel>
          </Stack>
        ))}
        {presets.length === 0 && (
          <Typography variant="hint">{t("config.noPresetsLeft")}</Typography>
        )}
      </Stack>
    </AppDialog>
  );
}

/** Naming a config: the app's ONE name dialog, with config words for the
 *  die and "keep the results" decided right under the name. */
function SaveAsDialog({
  initial,
  hasRun,
  existing,
  onClose,
  onSave,
}: {
  initial: { name: string; withRun: boolean };
  hasRun: boolean;
  existing: OptimizerPreset[];
  onClose: () => void;
  onSave: (name: string, withRun: boolean) => void;
}) {
  const t = useT();
  const fold = useFold();
  const [withRun, setWithRun] = useState(initial.withRun);
  const clashAt = (name: string) => clashOf(existing, name, fold);
  return (
    <NameDialog
      label={t("config.name")}
      kind="config"
      initial={initial.name}
      taken={existing.map((p) => p.name)}
      action={(name) => t(clashAt(name) ? "config.overwriteAction" : "config.save")}
      helper={(name) => {
        const clash = clashAt(name);
        return clash ? t("config.overwritesExisting", { name: markName(clash.name) }) : undefined;
      }}
      extra={() => (
        <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.wrap }}>
          <Checkbox
            checked={withRun && hasRun}
            disabled={!hasRun}
            onChange={(e) => setWithRun(e.target.checked)}
            slotProps={{ input: { "aria-label": t("config.keepResults") } }}
          />
          <Typography variant="label">
            {t("config.keepResults")}
            {!hasRun && <InfoTip tip={t("config.keepResultsNone")} />}
          </Typography>
        </Stack>
      )}
      onSubmit={(name) => onSave(name, withRun)}
      onClose={onClose}
    />
  );
}

function ManageDialog({
  presets,
  onClose,
  onRename,
  onDelete,
  onHide,
  onMove,
  onExport,
}: {
  presets: OptimizerPreset[];
  onClose: () => void;
  onRename: (id: string, name: string) => void;
  onDelete: (ids: string[]) => void;
  onHide: (id: string, hidden: boolean) => void;
  onMove: (id: string, by: -1 | 1) => void;
  onExport: (ids: string[]) => void;
}) {
  const t = useT();
  const ticks = useControlMenus();
  // ONE clock for the whole list (see `useNowMs`).
  const nowMs = useNowMs();
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const ids = [...picked];
  const confirm = useConfirm();
  /** One question for one config or many — and it says whether saved results
   *  go with them, since those are the part that took the longest to make. */
  const askDelete = async (targets: OptimizerPreset[]) => {
    if (targets.length === 0) return;
    const withRuns = targets.filter((p) => p.run != null).length;
    const ok = await confirm({
      title:
        targets.length === 1
          ? t("config.deleteNamed", { name: markName(targets[0].name) })
          : t("config.deleteManyConfigs", { count: targets.length }),
      detail:
        withRuns > 0 ? t("config.deleteWithRuns", { count: withRuns }) : t("config.deleteNoRuns"),
      action: t("config.delete"),
    });
    if (ok) {
      onDelete(targets.map((p) => p.id));
      setPicked(new Set());
    }
  };
  return (
    <AppDialog
      open
      onClose={onClose}
      size="form"
      title={t("config.savedConfigs")}
      footerHint={t("config.renameHint")}
      cancel={{ label: t("config.close") }}
      // Export and Delete act on the TICKED rows, so neither is the dialog's
      // one committing act — the dialog is a manager, and both are verbs you
      // aim at a selection inside it. Delete is the destructive one and wears
      // the red; Export stays a quiet outline beside it.
      secondaryActions={
        <>
          <Button disabled={ids.length === 0} onClick={() => onExport(ids)}>
            {ids.length > 0 ? t("config.exportCount", { count: ids.length }) : t("config.export")}
          </Button>
          <Button
            variant="destructive"
            disabled={ids.length === 0}
            onClick={() => void askDelete(presets.filter((p) => picked.has(p.id)))}
          >
            {ids.length > 0 ? t("config.deleteCount", { count: ids.length }) : t("config.delete")}
          </Button>
        </>
      }
    >
      {/* The whole list, hidden ones included — this is where it is
            arranged, so nothing may be missing from it. */}
      {ticks.menu}
      <Stack divider={<Divider />}>
        {presets.map((p, i) => (
          <Stack
            key={p.id}
            direction="row"
            sx={{
              alignItems: "center",
              gap: CONTROLS.gap.wrap,
              minHeight: CONTROLS.configRow,
            }}
          >
            {/* The app's "all of them" gesture: Ctrl/⌘-click ticks every
                config the way this one goes; the
                right-click menu offers both. */}
            <IconLabel label={t("gesture.doAll")}>
              <Checkbox
                checked={picked.has(p.id)}
                onChange={(e) => {
                  const m = e.nativeEvent as MouseEvent;
                  if (m.ctrlKey || m.metaKey)
                    setPicked(e.target.checked ? new Set(presets.map((x) => x.id)) : new Set());
                  else toggle(p.id);
                }}
                {...ticks.bind(
                  p.name,
                  allRows(t, (all) =>
                    all
                      ? setPicked(picked.has(p.id) ? new Set() : new Set(presets.map((x) => x.id)))
                      : toggle(p.id),
                  ),
                )}
              />
            </IconLabel>
            {editing?.id === p.id ? (
              <RenameField row={p} edited={editing.name} onEdit={setEditing} onRename={onRename} />
            ) : (
              <Box
                sx={{
                  ...FLEX_TRUNCATES,
                  cursor: "text",
                  // Put away, and it looks it — while the row's own controls
                  // stay at full strength, since this is where you get it back.
                  opacity: p.hidden ? CONTROLS.hiddenRowOpacity : undefined,
                }}
                onClick={() => setEditing({ id: p.id, name: p.name })}
              >
                <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
                  <TruncatedText variant="body" component="p" text={p.name} />
                  {theorycraftActive(p.settings) && <TheorycraftTag />}
                  {p.hidden && <HiddenTag />}
                </Stack>
                {/* The manage dialog lays its own rows out and has no
                    when-column, so the age joins the line here. */}
                <TruncatedText
                  variant="hint"
                  text={[presetDetail(p, t), savedLabel(t, p.updatedMs, nowMs)].join(
                    t("config.detailJoin"),
                  )}
                />
              </Box>
            )}
            <PlaceActions
              at={i}
              count={presets.length}
              hidden={p.hidden}
              onMove={(by) => onMove(p.id, by)}
              onHide={(hidden) => onHide(p.id, hidden)}
            />
          </Stack>
        ))}
        {presets.length === 0 && (
          <Typography variant="hint">{t("config.noConfigsLeft")}</Typography>
        )}
      </Stack>
    </AppDialog>
  );
}

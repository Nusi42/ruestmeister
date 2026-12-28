// Settings: each setting exactly once, grouped onto the shared Card /
// FieldRow layout (one look for every settings
// surface) and laid out in the shared CardGrid, which MASONRIES them into as
// many columns as the window fits (one on a narrow one). These cards range
// from 113px to 645px tall, so a row-locked grid left holes under every
// short one; the columns read DOWN rather than across. The old "Default
// sellfile" field is gone — sell tasks carry their own path (the TOML key
// stays for compatibility but nothing edits it here).
//
// One card, one subject: each card here owns a single concern, so a setting
// is where its name says it is rather than in a card that happens to have
// room. Cards that carry a wide body (dev diagnostics) take the full width
// via CardSpan.

import { resetCopyNumbers } from "../copyNumberStore";
import { usePageSearch } from "../pageSearch";
import { UpdateRow } from "../updates";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Box from "@mui/material/Box";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import Button from "@mui/material/Button";
import MenuItem from "@mui/material/MenuItem";
import Select from "@mui/material/Select";
import Stack from "@mui/material/Stack";
import WarningAmberRounded from "@mui/icons-material/WarningAmberRounded";
import CheckCircleRounded from "@mui/icons-material/CheckCircleRounded";
import RestartAltRounded from "@mui/icons-material/RestartAltRounded";
import Slider from "@mui/material/Slider";
import Switch from "@mui/material/Switch";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import TextField from "@mui/material/TextField";
import {
  ATK_AXIS,
  SPD_AXIS,
  RES_AXIS,
  ACC_AXIS,
  clampDebuffChance,
  DEBUFF_CHANCE_BAND,
  DEF_AXIS,
  ENEMY_KINDS,
  HP_AXIS,
  type EnemyKind,
  enemyKindLabel,
  namedEnemies,
  namedEnemyById,
  defaultEnemy,
  enemyDefaultsFor,
  type ResolvedEnemyDefaults,
  isBuiltInEnemy,
  maxHpCapDefault,
  newNumbersEnemy,
  type Tags,
  tagOf,
  tagPickOptions,
  VETO_KINDS,
  type VetoKind,
  withTagVetoList,
  clampAutoTagTopN,
  AUTO_TAG_MAX,
} from "../optimizer/model";
import { useAccount } from "../optimizer/useAccount";
import { useSfcReset } from "./SellfileCreatorPage";
import Typography from "@mui/material/Typography";
import { numberSample } from "../i18n/locale";
import {
  api,
  type AppConfig,
  CHAMP_SURFACES,
  CHAMP_VIEW_KEY,
  CHAMP_VIEWS,
  type ChampSurface,
  type ChampView,
  DEFAULT_BRIDGE_PORT,
  DEFAULT_BATTLE_GAP_SECONDS,
  DEFAULT_CONVERGE_SECONDS,
  MIN_CONVERGE_SECONDS,
  DEFAULT_RESULTS_SHOWN,
  MAX_BATTLE_GAP_SECONDS,
  DEFAULT_SELECTION_GRACE_SECONDS,
  DEFAULT_SFC_PORT,
  MAX_SELECTION_GRACE_SECONDS,
  COLOR_BLIND_KEYS,
  COLOR_BLIND_MODES,
  CLOCK_FORMAT_KEYS,
  CLOCK_FORMATS,
  type ClockFormat,
  NUMBER_STYLES,
  type NumberStyle,
  type ColorBlind,
  type Theme,
  THEMES_IN_ORDER,
  THEME_KEYS,
  type EnemyNumbers,
  type NamedEnemy,
  NAV_AUTOHIDE,
  NAV_AUTOHIDE_KEYS,
  type PathReport,
  type PathStatus,
  SETTINGS_AUTOSAVE_MS,
  uiMsg,
  uiMsgFromError,
} from "../api";
import { BackupCard } from "./backupCard";
import { GameNamesRow } from "./gameNamesRow";
import { AgentCard } from "./agentCard";
import { mergeConfig } from "../configMerge";
import { BattleModelCard, CELL_BOX } from "./battleModelCard";
import { useApp } from "../state";
import { useKeyedResult } from "../uiSession";
import {
  Card,
  CardGrid,
  COLUMNS_HOST,
  FLEX_FILL,
  SCROLL_COLUMN,
  EditTagsDialog,
  FieldRow,
  ValueRow,
  PickListRow,
  IconLabel,
  Explainer,
  NameField,
  NUMBER_FIELD_WIDTH,
  NumberField,
  PanelReset,
  SearchField,
  StatusBadge,
  ViewTabs,
  TableScroller,
  TruncatedText,
  HeadBand,
  TipContent,
  tagOption,
  Toolbar,
  TRUNCATES,
  useConfirm,
  useDidIt,
  markName,
  nameMarks,
} from "../components";
import { useWindowShape } from "../responsive";
import { suggestName } from "../nameGen";
import { type BoardSection, useColumnPages } from "../responsive";
import { CONTROLS, STAT_COLORS, TRACKS_WIDE, useApplyTheme } from "../theme";
import {
  useI18n,
  useLanguageOptions,
  useT,
  type I18nKey,
  type Language,
  type TranslateFn,
} from "../i18n";

/** The auto-tag as the two controls edit it: raising the COUNT off zero
 *  keeps whatever the account already points at (a fresh one points at
 *  "Optimized for"), and falls back to the list's first only when that choice
 *  is gone; the picker changes only the tag. Never a pointer at nothing
 *  while the count is above zero. */
function setAutoTag(tags: Tags, topN: number, tag: number | null): Tags {
  /** The id, if it still names a tag — `tagOf` is the one id lookup. */
  const live = (id: number | null) => (id != null && tagOf(tags, id) ? id : null);
  const chosen = live(tag) ?? live(tags.autoTag.tag) ?? tags.list[0]?.id ?? null;
  return {
    ...tags,
    autoTag: { topN: chosen != null ? clampAutoTagTopN(topN) : 0, tag: chosen },
  };
}

/** Empty veto list, hoisted so an account-less render hands the pick rows
 *  the same array every time — a fresh `[]` per render would remount them. */
const NO_VETO: number[] = [];

/** The Settings row per veto kind — its five labels, keyed the same way
 *  for every kind, so a new action on a piece is one entry in
 *  `VETO_KINDS` and one set of catalog keys. */
const VETO_ROW: Record<VetoKind, { label: I18nKey; empty: I18nKey; pick: I18nKey }> = {
  sell: {
    label: "settings.sellLocked",
    empty: "settings.sellLockedEmpty",
    pick: "settings.sellLockedPick",
  },
  upgrade: {
    label: "settings.upgradeLocked",
    empty: "settings.upgradeLockedEmpty",
    pick: "settings.upgradeLockedPick",
  },
};

/** A stored fraction as the whole percent its field shows. */
const pctOf = (fraction: number) => Math.round(fraction * 100);

/**
 * An install path the app has to find on disk: type it, pick it, or leave it
 * empty and let the app locate it.
 *
 * Where the value LANDED is the point — a path that is merely stored tells the
 * user nothing, and the two failures that actually happen (a typo, a moved
 * install) look identical to a plain text box. But that answer arrives from
 * Rust a beat AFTER the page paints, so a line rendered under the field grew
 * the card by two lines on every visit and shoved the whole column down.
 * The verdict therefore lives in the row's own hover,
 * where it costs no height:
 *
 * - Fine: the label's (i) carries what the field means AND what was found.
 *   Nothing on screen moves when the answer lands.
 * - Broken: an error badge appears BESIDE the label — inside the label row's
 *   existing height, so still no reflow — and the hover says why. A failure
 *   has to be visible without hovering; a success must not cost a line.
 *
 * The resolved path comes from Rust, which is what launches the game; the UI
 * never derives a second opinion.
 */
function PathField(props: {
  label: string;
  /** What the field is FOR — the static half of the hover. */
  tip: ReactNode;
  /** Empty means "auto-detect" — what the placeholder promises. */
  value: string;
  onChange: (v: string) => void;
  /** Null while the first check is still in flight. */
  status: PathStatus | null;
  /** A folder picker, or a file picker for an executable. */
  pick: "folder" | "file";
  /** Extension filter for `pick: "file"`, e.g. `exe`. */
  fileType?: string;
}) {
  const t = useT();
  const { status } = props;
  const browse = async () => {
    const chosen = await api.pickPath({
      directory: props.pick === "folder",
      // Start where the value already points, so re-picking lands near it.
      defaultPath: status?.resolved || undefined,
      ...(props.pick === "file" && props.fileType
        ? { filters: [{ name: props.label, extensions: [props.fileType] }] }
        : {}),
    });
    if (typeof chosen === "string") props.onChange(chosen);
  };
  const broken = status != null && !status.ok;
  // What the hover says about WHERE the value landed, under the static
  // explanation. Three states, each saying the one thing the field cannot:
  //
  // - still checking — the row is not asserting anything yet;
  // - typed in — the path is already in the field above, so repeating it is
  //   noise; what the user cannot see is that we looked and it is really there;
  // - auto-detected — the resolved path is the ONLY place it is visible at all.
  const found = !status
    ? t("path.checking")
    : !status.ok
      ? uiMsg(t, status.detail)
      : status.explicit
        ? t("path.foundExplicit")
        : t("path.foundAuto", { resolved: status.resolved });
  return (
    <FieldRow
      label={props.label}
      fill
      // TWO separate lines, default-first.
      //
      // "Looks in" is the app's BEHAVIOUR and is the same on every machine —
      // it is what someone pastes into a forum post or a bug report when
      // asking why a path did not resolve. It carries `%LOCALAPPDATA%`
      // unexpanded, so it says exactly where the app searches without
      // exposing the reader's Windows account name.
      //
      // The resolved path is the opposite: this machine's own answer, and the
      // one that DOES name the user. Keeping them apart means the shareable
      // half can be copied without dragging the private half along — which is
      // the whole reason they are two points and not one sentence.
      tip={
        <TipContent
          lead={props.tip}
          points={
            status?.searched ? [t("path.looksIn", { where: status.searched }), found] : [found]
          }
        />
      }
      // Only when something is WRONG: the happy path stays quiet, and the
      // badge rides in the label row rather than adding a line of its own.
      badge={broken ? <StatusBadge label={t("path.notFound")} color="error" /> : undefined}
    >
      <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ width: "100%", minWidth: 0 }}>
        <TextField
          placeholder={t("path.autoDetect")}
          value={props.value}
          onChange={(e) => props.onChange(e.target.value)}
          error={broken}
          sx={{ flex: 1, minWidth: 0 }}
        />
        <Button onClick={() => void browse()}>{t("path.browse")}</Button>
      </Stack>
    </FieldRow>
  );
}

/** The "Starts at" row's two non-target answers, as the SELECT's own values.
 *
 *  Both lead with a space, which no target key can: a built-in's is one of
 *  three words and a user's is a label they typed (an all-blank one would not
 *  be a name). Neither is what gets STORED — None stores `""` and Custom stores
 *  nothing at all — because an empty select value renders as an empty box
 *  rather than as the word "None". */
const NO_TARGET = " none";
const CUSTOM_TARGET = " custom";

/** What a column of the Enemies table holds: the fight's numbers, plus — for
 *  a named enemy — its label and whether it is offered. The pinned Defaults
 *  column is just the numbers. A PLACED enemy (a starred fight) has no numbers
 *  of its own; its column shows zeros, disabled, and the hover says why. */
type EnemyColumnValue = EnemyNumbers & { label?: string; hidden?: boolean };

const NO_NUMBERS: EnemyNumbers = {
  hp: 0,
  def: 0,
  atk: 0,
  level: 0,
  // Never empty: nothing named is a Wave enemy.
  kind: "wave",
  ignore_def: 0,
  spd: 0,
  res: 0,
  acc: 0,
  max_hp_cap: null,
  max_hp_cap_flat: null,
};

/** Why an enemy's fields are inert — the hover its disabled controls cannot
 *  show for themselves, so the greying is never just a dead control: a
 *  built-in's numbers are shipped. Undefined for a user's own enemy, which
 *  is editable. */
const fixedTip = (named: NamedEnemy, t: TranslateFn) =>
  isBuiltInEnemy(named) ? t("settings.enemyFixed") : undefined;

/**
 * The two SHAPES a boss's max-HP damage clamp comes in, as the Common targets
 * table's two cap rows — a share of the target's own MAX HP, or an absolute
 * number of HP.
 *
 * One entry per shape, for the same reason the numeric rows below are one
 * entry per axis: the rows differ only in the field they read, the unit and
 * the clamp, and every other line of them (the boss-only gate, the built-in
 * disable, the hover, the "filling one clears the other" rule) is identical.
 * `other` is what each clears, so the exclusivity is stated once and cannot
 * end up pointing the wrong way.
 */
const CAP_SHAPES = [
  {
    key: "max_hp_cap",
    other: "max_hp_cap_flat",
    label: "settings.capShare",
    tip: "settings.capShareTip",
    unit: "%",
    show: (p: EnemyNumbers | ResolvedEnemyDefaults) =>
      p.max_hp_cap == null ? null : pctOf(p.max_hp_cap),
    parse: (raw: string) => Math.min(100, Math.max(0, Number(raw) || 0)) / 100,
  },
  {
    key: "max_hp_cap_flat",
    other: "max_hp_cap",
    label: "settings.capFlat",
    tip: "settings.capFlatTip",
    unit: "HP",
    show: (p: EnemyNumbers | ResolvedEnemyDefaults) => p.max_hp_cap_flat ?? null,
    parse: (raw: string) => Math.max(0, Number(raw) || 0),
  },
] as const satisfies readonly {
  key: keyof EnemyNumbers;
  other: keyof EnemyNumbers;
  /** Catalog KEYS — a module table names its text, the row translates it. */
  label: I18nKey;
  tip: I18nKey;
  unit: string;
  /** Any COLUMN — see `PRESET_FIELDS.get`. */
  show: (p: EnemyNumbers | ResolvedEnemyDefaults) => number | null;
  parse: (raw: string) => number;
}[];

/**
 * The NUMERIC rows of the Common targets table, in the order they read.
 *
 * One entry per row rather than per column: the card is transposed (a target
 * is a column, a field is a row), so the field's label, its hover and how it
 * clamps belong in one place and every column renders from it. Adding an axis
 * later — the backlog's C13 SPD/RES/ACC — is one entry here, not one edit per
 * target.
 */
const PRESET_FIELDS: {
  /** Catalog KEYS — the table names its text, the row translates it. */
  label: I18nKey;
  unit: string;
  /** Absent on a row whose label says it all (HP, DEF). */
  tip?: I18nKey;
  /** The stat axis this row IS, so its label wears the app's colour for it —
   *  the same one the Stats tab, the champion cards and the gear panels use.
   *  Null for a row that is not a stat (Level, Ignore DEF). */
  axis: number | null;
  /** Reads any COLUMN of the table — a named target or the pinned Defaults.
   *  The two carry the same fight fields, which is what lets one row renderer
   *  serve both and stops the pair drifting the way two cards did. */
  get: (p: EnemyNumbers | ResolvedEnemyDefaults) => number;
  set: (raw: string) => Partial<EnemyNumbers>;
}[] = [
  {
    label: "settings.defaultsHp",
    unit: "",
    axis: HP_AXIS,
    get: (p) => p.hp,
    set: (raw) => ({ hp: Math.max(1, Number(raw) || 0) }),
  },
  {
    label: "settings.defaultsDef",
    unit: "",
    axis: DEF_AXIS,
    get: (p) => p.def,
    set: (raw) => ({ def: Math.max(0, Number(raw) || 0) }),
  },
  {
    label: "settings.defaultsAtk",
    unit: "",
    tip: "settings.defaultsAtkTip",
    axis: ATK_AXIS,
    get: (p) => p.atk,
    set: (raw) => ({ atk: Math.max(0, Number(raw) || 0) }),
  },
  {
    label: "settings.defaultsSpd",
    unit: "",
    tip: "settings.enemySpdTip",
    axis: SPD_AXIS,
    get: (p) => p.spd ?? 0,
    set: (raw) => ({ spd: Math.max(0, Number(raw) || 0) }),
  },
  {
    label: "settings.defaultsRes",
    unit: "",
    tip: "settings.enemyResTip",
    axis: RES_AXIS,
    get: (p) => p.res ?? 0,
    set: (raw) => ({ res: Math.max(0, Number(raw) || 0) }),
  },
  {
    label: "settings.defaultsAcc",
    unit: "",
    tip: "settings.enemyAccTip",
    axis: ACC_AXIS,
    get: (p) => p.acc ?? 0,
    set: (raw) => ({ acc: Math.max(0, Number(raw) || 0) }),
  },
  {
    label: "settings.defaultsLevel",
    unit: "",
    tip: "settings.defaultsLevelTip",
    axis: null,
    get: (p) => p.level,
    set: (raw) => ({ level: Math.max(1, Math.round(Number(raw) || 0)) }),
  },
  {
    label: "settings.defaultsIgnoreDef",
    unit: "%",
    tip: "settings.defaultsIgnoreDefTip",
    axis: null,
    get: (p) => Math.round(p.ignore_def * 100),
    set: (raw) => ({
      ignore_def: Math.min(100, Math.max(0, Number(raw) || 0)) / 100,
    }),
  },
];

/** What each champion SURFACE is called in the settings rows. Only the label
 *  is stated here — which config field a surface's view lives in is
 *  `CHAMP_VIEW_KEY`'s answer (api.ts), so this screen never spells one. */
const SURFACE_LABEL: Record<ChampSurface, I18nKey> = {
  champions: "settings.openAsChampions",
  picker: "settings.openAsPicker",
  teams: "settings.openAsTeams",
};

/** What each view is CALLED in the settings buttons. */
const VIEW_LABEL: Record<ChampView, I18nKey> = {
  grid: "settings.openAsGrid",
  table: "settings.openAsTable",
  card: "settings.openAsCard",
};

/** The three champion places, in the order the filter bar shows them. */
const ROSTER_PLACES = [
  { key: "show_collection", label: "settings.placeCollection" },
  { key: "show_vault", label: "settings.placeVault" },
  { key: "show_reserve", label: "settings.placeReserve" },
] as const satisfies readonly { key: string; label: I18nKey }[];

/** The choices Settings › Arena offers; 0 = never fades / every battle. */
const ARENA_FADE_DAYS = [0, 7, 14, 21, 42] as const;
const ARENA_FROM_DAYS = [0, 90, 30, 7] as const;
/** The cards a Settings search weighs: the masonry's children, all but the
 *  first (the row holding the search itself). */
const settingsCards = (root: HTMLElement) => [
  ...root.querySelectorAll<HTMLElement>("[data-board-card]"),
];

/** The four categories the cards fall into. */
const SETTINGS_SECTIONS: { id: string; title: I18nKey; keys: string[] }[] = [
  {
    id: "app",
    title: "settings.sectionApp",
    keys: ["launch", "updates", "appearance", "connection", "backup", "agent"],
  },
  { id: "features", title: "settings.sectionFeatures", keys: ["creator", "optimizer", "battles"] },
  {
    id: "ai",
    title: "settings.sectionBattleAi",
    // The wide table first: nothing stands above it, so no lane waits for it.
    keys: ["enemies", "bestMove", "bestBoard", "arena", "championStats"],
  },
  {
    id: "lists",
    title: "settings.sectionLists",
    keys: ["championLists", "gearLists", "tags"],
  },
];

export default function SettingsPage() {
  const { config, saveConfig, dev, sfcFeed, accounts, viewAccount } = useApp();
  // A phone has no sidebar: the switches that only change the sidebar hide.
  const { phone } = useWindowShape();
  const { t, lang, setLang, setFormats } = useI18n();
  const applyTheme = useApplyTheme();
  const languageOptions = useLanguageOptions();
  const [draft, setDraft] = useState(config);
  const [search, setSearch] = useState("");
  const searchRootRef = usePageSearch(search, settingsCards);
  const rootRef = searchRootRef;
  const [picked, setPicked] = useState(SETTINGS_SECTIONS[0]!.id);
  const sections: BoardSection[] = SETTINGS_SECTIONS.map((sec) => ({
    ...sec,
    title: t(sec.title),
  }));
  // The tags card edits ACCOUNT data, not the config file: which tag the
  // optimizer presses is one of the account's own tags, so it lives with
  // them (and deleting that tag switches the auto-tag off in the same
  // write). Read through the shared account cache like every other screen.
  const { data: account, pending: accountPending, saveTags } = useAccount();
  const [editingTags, setEditingTags] = useState(false);
  // Why a tag control is disabled: the store is still answering, or there
  // is no account to have tags yet.
  // A card that edits ONE account says so in its head;
  // every other card is the whole app's and wears nothing.
  const accountBadge = viewAccount ? (
    <StatusBadge
      label={nameMarks(
        t("settings.thisAccount", {
          account: markName(
            accounts.find((a) => a.account_id === viewAccount)?.label ?? t("account.unnamed"),
          ),
        }),
      )}
      tip={t("settings.thisAccountTip")}
    />
  ) : undefined;
  const noAccountWhy = account
    ? undefined
    : accountPending
      ? t("settings.accountLoading")
      : t("settings.accountNone");
  // The tags the two veto rows offer — every SHOWN tag, used or not (a veto
  // can be set before the tag marks a piece), with the count of pieces each
  // marks. `tagPickOptions` is shared with the optimizer's pool tab, so the
  // same tag shows the same count on both screens.
  const gearTagOptions = useMemo(
    () => (account ? tagPickOptions(account.tags, "gear", { unused: true }) : []),
    [account],
  );
  const [error, setError] = useState<string | null>(null);
  // The enemy just added: its name field takes the focus, so the next
  // keystroke names it.
  const [freshEnemy, setFreshEnemy] = useState<string | null>(null);
  // What the last creator reset did, beside its row. It ASKS first: the
  // creator's accounts and saved work are exactly the kind of thing the app's
  // one confirm dialog exists for.
  const confirm = useConfirm();
  const sfcReset = useSfcReset();
  // The outcome as a STATE rather than a sentence: a success is a tick beside
  // the button, and only the two answers a tick cannot give carry words.
  const { mark: resetMark, show: showResetMark } = useDidIt<"done" | "empty" | "failed">();
  const resetCreator = useCallback(async () => {
    if (
      !(await confirm({
        title: t("settings.creatorResetTitle"),
        detail: t("settings.creatorResetDetail"),
        action: t("settings.creatorResetAction"),
      }))
    )
      return;
    try {
      const report = await sfcReset();
      // A reset that removed nothing does NOT get the tick: the creator
      // storing nothing and the reset silently failing look identical from
      // here, so the honest wording covers both rather than a mark claiming
      // work that may not have happened.
      showResetMark(report.framed && report.removed > 0 ? "done" : "empty");
    } catch {
      showResetMark("failed");
    }
  }, [confirm, sfcReset, showResetMark, t]);
  const resetCopies = async () => {
    if (
      await confirm({
        title: t("settings.tellCopiesResetTitle"),
        detail: t("settings.tellCopiesResetDetail"),
        action: t("settings.tellCopiesReset"),
      })
    )
      await resetCopyNumbers().catch((e) => setError(uiMsgFromError(t, e)));
  };
  // The machine's core count — the CPU picker's ceiling and what "Auto"
  // resolves to. Null until it answers; the picker then offers Auto alone,
  // which is the value that needs no ceiling to be correct.
  const [cores, setCores] = useState<number | null>(null);
  // What "auto" resolves to here — every core but one. A SECOND read rather
  // than `cores - 1`: the rule lives in Rust (`appconfig::auto_cores`) and a
  // subtraction here would be a second copy of it.
  const [autoCores, setAutoCores] = useState<number | null>(null);
  // Where the game + launcher paths currently land. Unlike the two above this
  // is re-asked on every edit — it is the answer to what was just typed, so it
  // is held KEYED by the pair it answers for: the instant a field changes the
  // row reads "not checked yet" instead of asserting the previous path's
  // verdict about the new value ("Found", under a typo).
  const [pathsFor, setPathsFor] = useKeyedResult<PathReport>();
  // Debounced autosave: the timer and the latest draft live in refs so a
  // re-render never drops a pending write, and unmounting (navigating off the
  // page) flushes it rather than losing the edit.
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRef = useRef<AppConfig | null>(null);

  // Settings AUTOSAVE and say nothing about it: only a FAILED write is news
  // the user has to act on.
  const writeConfig = useCallback(
    async (next: AppConfig) => {
      setError(null);
      try {
        await saveConfig(next);
      } catch (err) {
        setError(uiMsgFromError(t, err));
      }
    },
    [saveConfig, t],
  );

  // Others save the config while this page is open (the nav rail, the chat
  // window, an agent, an add-on): what they changed joins the draft and an
  // edit still waiting, or the next save would put the old value back.
  const seenRef = useRef(config);
  useEffect(() => {
    const was = seenRef.current;
    seenRef.current = config;
    if (!was || !config || was === config) return;
    if (pendingRef.current) pendingRef.current = mergeConfig(pendingRef.current, was, config);
    // eslint-disable-next-line react-you-might-not-need-an-effect/no-derived-state -- the draft holds unsaved edits: what others saved joins it when it lands
    setDraft((d) => d && mergeConfig(d, was, config));
  }, [config]);

  const queueSave = useCallback(
    (next: AppConfig) => {
      pendingRef.current = next;
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      saveTimerRef.current = setTimeout(() => {
        saveTimerRef.current = null;
        const doc = pendingRef.current;
        pendingRef.current = null;
        if (doc) void writeConfig(doc);
      }, SETTINGS_AUTOSAVE_MS);
    },
    [writeConfig],
  );

  /** Save a patch NOW and wait for it, instead of queueing it behind the
   *  autosave debounce.
   *
   *  For the settings a backend call immediately acts on: the backend
   *  resolves "where does my work go" and "are fights kept" from the SAVED
   *  config, so a debounced write would have `profile_move_folder` /
   *  `profile_apply_fight_setting` read the value the user just changed away
   *  from — moving nothing, or pointing the archive at the old place. Any
   *  pending debounce is cancelled first, so the stale draft it holds cannot
   *  land afterwards and undo this write.
   *
   *  Takes the base to patch rather than closing over `draft`, so it needs no
   *  per-render identity and can be declared here, above the early returns
   *  that the draft's own loading state requires. */
  const commit = useCallback(
    async (base: AppConfig, patch: Partial<AppConfig>) => {
      const next = { ...base, ...patch };
      setDraft(next);
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      pendingRef.current = null;
      await writeConfig(next);
    },
    [writeConfig],
  );

  useEffect(
    () => () => {
      // Leaving the page with an edit still in the debounce window: write it
      // now, or the change the user made would silently vanish.
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        if (pendingRef.current) void saveConfig(pendingRef.current);
      }
    },
    [saveConfig],
  );

  // The core count does not change while the app runs — ask once. Both
  // numbers together: the ceiling that clamps what is typed, and what auto
  // chose, which the field SHOWS while auto is on.
  useEffect(() => {
    let live = true;
    void api
      .cpuCores()
      .then((n) => {
        if (live) setCores(n);
      })
      .catch(() => {});
    void api
      .cpuCoresAuto()
      .then((n) => {
        if (live) setAutoCores(n);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  // Re-resolve the two install paths whenever either field changes — this is
  // a disk check on the DRAFT, so it answers what is on screen rather than
  // what was last saved. Independent of the autosave debounce: the readout
  // should keep up with typing even though the file write does not.
  const gameDirDraft = draft?.paths.game_dir ?? "";
  const launcherDraft = draft?.paths.launcher_exe ?? "";
  // The pair the answer belongs to. A newline separates them because neither
  // field can contain one, so no two different pairs share a key.
  const pathKey = `${gameDirDraft}\n${launcherDraft}`;
  useEffect(() => {
    if (!draft) return;
    let live = true;
    void api
      .pathStatus(gameDirDraft, launcherDraft)
      .then((r) => {
        if (live) setPathsFor(pathKey, r);
      })
      // A failed check says nothing rather than claiming the path is broken:
      // the row simply stays blank for this value, which is honest — we did
      // not manage to look.
      .catch(() => {});
    return () => {
      live = false;
    };
    // `draft` itself is deliberately not a dependency: every unrelated
    // setting would re-run a disk check.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathKey, gameDirDraft, launcherDraft, setPathsFor, !draft]);
  const paths = pathsFor(pathKey);

  // Config arrives async; adopt it once.
  // The Enemies table keeps every column; a card too narrow for
  // them scrolls it sideways under its pinned labels (`useColumnPages`).
  const { onTable: enemyFitTable, pinSx: enemyPinSx } = useColumnPages();
  if (!draft && config) {
    setDraft(config);
    return null;
  }
  if (!draft) return null;

  // Settings AUTOSAVE — no Save button. Edits are
  // written on a short debounce so typing a path doesn't rewrite the config
  // file per keystroke; nothing is reported unless a write FAILS.
  const set = (patch: Partial<typeof draft>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    queueSave(next);
  };
  // The clock and the number format apply at once, not after the save: a
  // page opened before the save lands is already written in them.
  const setAppearance = (appearance: AppConfig["appearance"]) => {
    setFormats(appearance);
    set({ appearance });
  };

  // The named enemies, RESOLVED: an absent key means the shipped three, so the
  // card edits what the optimizer actually offers rather than an empty list
  // that would read as "you have none". A stored copy of a built-in supplies
  // only its `hidden` — the shipped three's numbers are fixed.
  //
  // `stored` is the whole list, which is what every write below hands back;
  // the TABLE shows the NUMBERS enemies alone (a
  // starred fight is just that — it lives in the same list because it is
  // one kind of named enemy, but it has no numbers to edit here and is
  // starred and un-starred in the picker). Writes go by ID, never by the
  // table's position, so the filter cannot make a cell edit the wrong row.
  const stored = namedEnemies(draft);
  const enemyList = stored.filter((e) => e.numbers != null);
  /** WHICH enemy the Enemy defaults are aimed at, resolved once — the row's
   *  reading, the fields' numbers and every write below all hang off it. */
  const aimedAt = defaultEnemy(draft);
  /** What the "Starts at" row reads: an enemy id, None, or Custom. */
  const startsAt =
    aimedAt?.id ||
    (draft.enemy.hp === 0 &&
    draft.enemy.def === 0 &&
    (draft.enemy.atk ?? 0) === 0 &&
    (draft.enemy.spd ?? 0) === 0 &&
    (draft.enemy.res ?? 0) === 0 &&
    (draft.enemy.acc ?? 0) === 0 &&
    draft.enemy.kind === "wave" &&
    draft.enemy.ignore_def === 0
      ? NO_TARGET
      : CUSTOM_TARGET);
  /**
   * The numbers the Enemy-defaults fields SHOW, which is what a new scenario
   * will actually start at.
   *
   * A default aimed at a named target resolves through the name, so the fields
   * state what that target says TODAY — an old config that cached a target's
   * earlier numbers (or one whose built-in has since been re-aimed) shows the
   * live values rather than the stale copy it happens to carry. Unaimed, the
   * stored numbers are the answer.
   *
   * Always the CONFIG's own shape, whichever branch answered — a named enemy
   * carries `id`/`label`/`hidden`, none of which belongs in `enemy`, so it is
   * mapped through the one function that states that mapping rather than
   * spread whole.
   */
  const enemyShown: ResolvedEnemyDefaults = aimedAt
    ? enemyDefaultsFor(aimedAt)
    : {
        default_enemy: "",
        hp: draft.enemy.hp,
        def: draft.enemy.def,
        atk: draft.enemy.atk ?? 0,
        spd: draft.enemy.spd ?? 0,
        res: draft.enemy.res ?? 0,
        acc: draft.enemy.acc ?? 0,
        level: draft.enemy.level,
        kind: draft.enemy.kind,
        ignore_def: draft.enemy.ignore_def,
        max_hp_cap: draft.enemy.max_hp_cap ?? null,
        max_hp_cap_flat: draft.enemy.max_hp_cap_flat ?? null,
      };
  /** Editing any number by hand means the defaults are no longer that target:
   *  the pick SEEDS the fields, so a typed value takes the name off and keeps
   *  what was typed (plus everything the target had contributed). */
  const setEnemy = (at: number, patch: Partial<EnemyColumnValue>) => {
    const { label, hidden, ...numbers } = patch;
    // An enemy is named by its stable ID, so renaming the one the defaults
    // are aimed at moves nothing: the setting still points at it.
    const id = enemyList[at]?.id;
    const next = stored.map((e) =>
      e.id === id
        ? {
            ...e,
            ...(label != null ? { label } : {}),
            ...(hidden != null ? { hidden } : {}),
            numbers: e.numbers == null ? null : { ...e.numbers, ...numbers },
          }
        : e,
    );
    set({ enemies: next });
  };

  /**
   * The table's COLUMNS: the pinned Defaults, then every named enemy.
   *
   * One shape for both, so each row below is written once and the Defaults
   * column cannot drift from the enemies beside it — which is exactly what
   * happened while they were two cards (the cap rows' "filling one clears the
   * other" rule was implemented twice and disagreed).
   *
   * Plain DATA, with no `write` closure per column: building one during render
   * closes over `draft`, which the ref lint reads as state captured too early.
   * `writeColumn` below takes the column instead.
   */
  const enemyColumns: {
    /** Its index in `enemyList`, or null for the Defaults column — which is
     *  not in that list at all. */
    index: number | null;
    /** The enemy's own id; null for the Defaults column. */
    id: string | null;
    /** The one column that is not an enemy: no name to edit, no Show switch
     *  and no Remove button, because it is always there and always applies. */
    defaults: boolean;
    name: string;
    /** The fight this column states, in the shape every row reads. */
    value: ResolvedEnemyDefaults | EnemyColumnValue;
    /** Its numbers cannot be typed over (a built-in's shipped vocabulary, or
     *  a starred fight's, which come from its place). */
    fixedNumbers: boolean;
    /** The hover explaining that, or undefined where there is nothing to say. */
    fixedLabel: string | undefined;
  }[] = [
    {
      index: null,
      id: null,
      defaults: true,
      name: t("settings.defaultsColumn"),
      value: enemyShown,
      // Editable, and deliberately: typing over a seeded number is how the
      // defaults stop being the enemy they were filled from ("Custom").
      fixedNumbers: false,
      fixedLabel: undefined,
    },
    ...enemyList.map((named, at) => ({
      index: at,
      id: named.id,
      defaults: false,
      name: named.label,
      value: { ...(named.numbers ?? NO_NUMBERS), label: named.label, hidden: named.hidden },
      fixedNumbers: isBuiltInEnemy(named),
      fixedLabel: fixedTip(named, t),
    })),
  ];
  /** Write one cell, whichever column it is in. The Defaults column rebuilds
   *  the CONFIG's enemy block — which is what clears `default_enemy`, since
   *  the defaults stop being the enemy they were seeded from the moment one of
   *  their numbers is typed over. A named enemy adds `label`/`hidden`, which
   *  that block has no place for, so they are dropped. */
  const writeColumn = (column: { index: number | null }, patch: Partial<EnemyColumnValue>) => {
    if (column.index != null) return setEnemy(column.index, patch);
    const { label: _l, hidden: _h, ...fight } = patch;
    set({ enemy: { ...enemyShown, ...fight, default_enemy: "" } });
  };

  // Reset takes the defaults from the BACKEND (Config::default()), so the UI
  // never carries its own idea of what a default is — the same source the
  // first-run config file is written from.
  const resetToDefaults = async () => {
    setError(null);
    try {
      const defaults = await api.defaultConfig();
      setDraft(defaults);
      queueSave(defaults);
    } catch (err) {
      setError(uiMsgFromError(t, err));
    }
  };

  const toolbar = (
    <Toolbar>
      {/* The page searched in place: left of
        Reset, on its row — cards that miss dim, matches are marked. */}
      <SearchField
        placeholder={t("settings.search")}
        value={search}
        onChange={setSearch}
        fullWidth={false}
        sx={{ width: CONTROLS.pageSearchW }}
      />
      <Box sx={{ flex: 1 }} />
      {/* The page's ONE piece of news. Errors only: a save that worked is
        not news (settings save themselves, and
        saying "Saved" after every keystroke is the app congratulating
        itself for doing its job). */}
      {error && (
        <Typography variant="tint" sx={{ color: "error.main" }}>
          {error}
        </Typography>
      )}
      <PanelReset
        onReset={() => void resetToDefaults()}
        name={t("settings.everySetting")}
        nameMid={t("settings.everySettingMid")}
      />
    </Toolbar>
  );
  return (
    // A BOARD on every window but a phone: the page fills the window, the
    // head band stands, and the cards' columns each scroll on its own under
    // it, one lane in its box (`docs/ui-rules.md`, "Each column scrolls on
    // its own"). A phone's page scrolls under its pinned band.
    <Box
      ref={rootRef}
      sx={{
        "& [data-board-card][data-search-miss]": { display: "none" },
        ...(phone ? null : { height: "100%", display: "flex", flexDirection: "column" }),
      }}
    >
      <HeadBand sx={{ pb: CONTROLS.gap.toolbar, mb: CONTROLS.gap.section }}>
        {toolbar}
        {/* Which part am I looking at: tabs, real ones at every width —
              a tab shows its category alone. A search looks through all. */}
        <Box sx={{ mt: CONTROLS.gap.toolbar }}>
          <ViewTabs
            value={picked}
            onChange={setPicked}
            ariaLabel={t("settings.sectionsAria")}
            tabs={sections.map((sec) => ({ value: sec.id, label: sec.title }))}
          />
        </Box>
      </HeadBand>
      <Box sx={phone ? undefined : { ...SCROLL_COLUMN, ...COLUMNS_HOST, ...FLEX_FILL }}>
        <CardGrid
          columns="settings"
          sections={sections}
          headings
          // A search looks through every category at once; a tab shows its own.
          merge={!!search}
          only={!search ? picked : null}
        >
          <Card key="launch" title={t("settings.gameLaunch")}>
            <Stack spacing={CONTROLS.gap.toolbar}>
              <FieldRow
                label={t("settings.launchMode")}
                tip={t(
                  draft.launch.mode === "inject"
                    ? "settings.launchInjectTip"
                    : "settings.launchDoorstopTip",
                )}
              >
                <TextField
                  select
                  fullWidth={false}
                  value={draft.launch.mode}
                  onChange={(e) =>
                    set({
                      launch: { ...draft.launch, mode: e.target.value as "inject" | "doorstop" },
                    })
                  }
                >
                  <MenuItem value="inject">{t("settings.launchInject")}</MenuItem>
                  {(dev || draft.launch.mode === "doorstop") && (
                    <MenuItem value="doorstop">{t("settings.launchDoorstop")}</MenuItem>
                  )}
                </TextField>
              </FieldRow>
              <PathField
                label={t("settings.gameFolder")}
                tip={t("settings.gameFolderTip")}
                value={draft.paths.game_dir}
                onChange={(v) => set({ paths: { ...draft.paths, game_dir: v } })}
                status={paths?.game_dir ?? null}
                pick="folder"
              />
              <PathField
                label={t("settings.plariumPlay")}
                tip={t("settings.plariumPlayTip")}
                value={draft.paths.launcher_exe}
                onChange={(v) => set({ paths: { ...draft.paths, launcher_exe: v } })}
                status={paths?.launcher_exe ?? null}
                pick="file"
                fileType="exe"
              />
              <FieldRow label={t("settings.runtimeBundle")} fill>
                <TextField
                  placeholder="%LOCALAPPDATA%\ruestmeister\bridge-runtime"
                  value={draft.paths.bundle_dir}
                  onChange={(e) => set({ paths: { ...draft.paths, bundle_dir: e.target.value } })}
                />
              </FieldRow>
              {/* Starting the game unasked. Last in the
              card, and off by default: the rows above say WHERE the game is
              and HOW it is reached, this one decides whether the app acts on
              that by itself — the most disruptive thing it can do without
              being told. A game already running is attached to rather than
              restarted, so turning this on cannot cost a battle in progress. */}
              <FieldRow
                label={t("settings.launchAuto")}
                tip={<TipContent lead={t("settings.launchAutoNote")} />}
              >
                <Switch
                  checked={draft.launch.autostart}
                  onChange={(e) =>
                    set({ launch: { ...draft.launch, autostart: e.target.checked } })
                  }
                />
              </FieldRow>
            </Stack>
          </Card>

          <Card key="updates" title={t("settings.updates")}>
            <Stack spacing={CONTROLS.gap.toolbar}>
              <FieldRow
                label={t("settings.updatesAuto")}
                tip={<TipContent lead={t("settings.updatesAutoLead")} />}
              >
                <Switch
                  checked={draft.updates.check}
                  onChange={(e) => set({ updates: { ...draft.updates, check: e.target.checked } })}
                />
              </FieldRow>
              <UpdateRow />
            </Stack>
          </Card>

          {/* The app's own language. First in the column because it changes
          every other word on this page — a user who came here to switch
          languages should not have to read English to find the switch. */}
          <Card key="appearance" title={t("settings.appearance")} tip={t("settings.appearanceTip")}>
            <Stack spacing={CONTROLS.gap.toolbar}>
              <FieldRow label={t("language.label")} tip={t("language.tip")}>
                <TextField
                  select
                  fullWidth={false}
                  value={lang}
                  onChange={(e) => setLang(e.target.value as Language)}
                >
                  {languageOptions.map((option) => (
                    <MenuItem key={option.code} value={option.code}>
                      {option.label}
                    </MenuItem>
                  ))}
                </TextField>
              </FieldRow>
              {/* The clock and the number format, each apart from the
              language: an English reader in Germany may want 24 hours and
              "1.234,5". */}
              <FieldRow
                label={t("settings.clock")}
                tip={<TipContent lead={t("settings.clockLead")} />}
              >
                <ValueRow
                  bare
                  label={t("settings.clock")}
                  value={draft.appearance.clock}
                  onChange={(v) => setAppearance({ ...draft.appearance, clock: v as ClockFormat })}
                  options={CLOCK_FORMATS.map((mode) => ({
                    value: mode,
                    label: t(CLOCK_FORMAT_KEYS[mode]),
                  }))}
                />
              </FieldRow>
              <FieldRow
                label={t("settings.numbers")}
                tip={<TipContent lead={t("settings.numbersLead")} />}
              >
                <ValueRow
                  bare
                  label={t("settings.numbers")}
                  value={draft.appearance.numbers}
                  onChange={(v) =>
                    setAppearance({ ...draft.appearance, numbers: v as NumberStyle })
                  }
                  options={NUMBER_STYLES.map((style) => ({
                    value: style,
                    label:
                      style === "language" ? t("settings.formatAsLanguage") : numberSample(style),
                  }))}
                />
              </FieldRow>
              {/* Giving the page the nav's 180px back. It
              sits with the language rather than on the creator's card even
              though the creator is the page that earns it first: the setting
              is about THIS WINDOW's chrome, and one of its three answers is
              "everywhere". */}
              {/* The look: one table in theme.ts, applied at once here and
                at start by the shell (App.tsx). A list, not segments: four
                names do not fit one row. */}
              <FieldRow
                label={t("settings.theme")}
                tip={<TipContent lead={t("settings.themeLead")} />}
              >
                <TextField
                  select
                  fullWidth={false}
                  value={draft.appearance.theme}
                  onChange={(e) => {
                    const v = e.target.value as Theme;
                    applyTheme(v);
                    set({ appearance: { ...draft.appearance, theme: v } });
                  }}
                >
                  {THEMES_IN_ORDER.map((id) => (
                    <MenuItem key={id} value={id}>
                      {t(THEME_KEYS[id])}
                    </MenuItem>
                  ))}
                </TextField>
              </FieldRow>
              {/* Good and bad told apart by colour: the
                Sellfile Creator's three palettes, app-wide. */}
              <FieldRow
                label={t("settings.colorBlind")}
                tip={<TipContent lead={t("settings.colorBlindLead")} />}
              >
                <ValueRow
                  bare
                  label={t("settings.colorBlind")}
                  value={draft.appearance.color_blind}
                  onChange={(v) =>
                    set({ appearance: { ...draft.appearance, color_blind: v as ColorBlind } })
                  }
                  options={COLOR_BLIND_MODES.map((mode) => ({
                    value: mode,
                    label: t(COLOR_BLIND_KEYS[mode]),
                  }))}
                />
              </FieldRow>
              <FieldRow
                label={t("settings.navAutohide")}
                tip={<TipContent lead={t("settings.navAutohideLead")} />}
              >
                <ValueRow
                  bare
                  label={t("settings.navAutohide")}
                  value={draft.nav.autohide}
                  onChange={(mode) => set({ nav: { ...draft.nav, autohide: mode } })}
                  options={NAV_AUTOHIDE.map((mode) => ({
                    value: mode,
                    label: t(NAV_AUTOHIDE_KEYS[mode]),
                  }))}
                />
              </FieldRow>
              {/* The resources under the nav's pages: one
                switch for the whole panel; single figures hide from its menu. */}
              {!phone && (
                <FieldRow label={t("settings.navResources")}>
                  <Switch
                    checked={draft.nav.resources}
                    slotProps={{ input: { "aria-label": t("settings.navResources") } }}
                    onChange={(e) => set({ nav: { ...draft.nav, resources: e.target.checked } })}
                  />
                </FieldRow>
              )}
            </Stack>
          </Card>

          {/* One card, one subject: this is the game
          connection only — the creator's port moved to its own card, and
          replays to theirs. */}
          <Card
            key="connection"
            title={t("settings.gameConnection")}
            tip={t("settings.gameConnectionTip")}
          >
            <Stack spacing={CONTROLS.gap.toolbar}>
              <FieldRow label={t("settings.bridgePort")}>
                <NumberField
                  value={draft.ports.bridge}
                  onChange={(raw) =>
                    set({ ports: { ...draft.ports, bridge: Number(raw) || DEFAULT_BRIDGE_PORT } })
                  }
                />
              </FieldRow>
              <GameNamesRow />
            </Stack>
          </Card>

          {/* Directly below the game connection: the
          creator's own connection, its own port, in one place. */}
          <Card key="creator" title={t("settings.creator")} tip={t("settings.creatorTip")}>
            <Stack spacing={CONTROLS.gap.toolbar}>
              {!phone && (
                <FieldRow label={t("settings.creatorShow")}>
                  <Switch
                    checked={draft.sfc.embed}
                    onChange={(e) => set({ sfc: { ...draft.sfc, embed: e.target.checked } })}
                  />
                </FieldRow>
              )}
              {/* Where a launch STARTS, not what it allows: the creator's own
              expert toggle is the way to the full builder, and it remembers
              that choice — so this is a starting point, not a restriction. */}
              <FieldRow
                label={t("settings.creatorSimple")}
                tip={<TipContent note={t("settings.creatorSimpleNote")} />}
              >
                <Switch
                  checked={draft.sfc.simple}
                  onChange={(e) => set({ sfc: { ...draft.sfc, simple: e.target.checked } })}
                />
              </FieldRow>
              {/* Paying the creator's cold start while the user is elsewhere.
              It sits under the two switches that shape
              how the creator opens because it is a third one — it changes
              WHEN the frame is built, never what is on screen. Disabled with
              the sidebar entry: a page nobody is offered has nothing to warm
              up, and that reason has to be visible — so the hover rides
              Explainer's anchor span, which a disabled switch cannot
              carry itself. */}
              <Explainer
                wrap
                tip={draft.sfc.embed ? undefined : t("settings.creatorAutoNeedsShow")}
                fullWidth
              >
                <FieldRow
                  label={t("settings.creatorAuto")}
                  tip={<TipContent lead={t("settings.creatorAutoLead")} />}
                >
                  <Switch
                    checked={draft.sfc.autostart}
                    disabled={!draft.sfc.embed}
                    onChange={(e) => set({ sfc: { ...draft.sfc, autostart: e.target.checked } })}
                  />
                </FieldRow>
              </Explainer>
              {/* Opting OUT of the feed entirely: the app
              listens from boot so a creator opened at any moment is answered,
              which is right for anyone who makes sellfiles and pointless for
              anyone who does not. */}
              <FieldRow
                label={t("settings.creatorFeed")}
                tip={
                  <TipContent
                    lead={t("settings.creatorFeedLead")}
                    note={t("settings.creatorFeedNote")}
                  />
                }
              >
                <Switch
                  checked={draft.sfc.serve}
                  onChange={(e) => set({ sfc: { ...draft.sfc, serve: e.target.checked } })}
                />
              </FieldRow>
              {/* The address the creator must be pointed at. The EMBEDDED one now
              takes it from the launch URL we hand its frame (SFC 8ac00a75 —
              it used to read only that param's presence and dial its own
              8080, which is what made entering it by hand necessary). A
              separately installed creator still has to be told once. */}
              <FieldRow
                label={t("settings.feedOutside")}
                tip={<TipContent lead={t("settings.feedOutsideDetail")} />}
              >
                <Switch
                  checked={draft.sfc.outside}
                  disabled={!draft.sfc.serve}
                  onChange={(e) => set({ sfc: { ...draft.sfc, outside: e.target.checked } })}
                />
              </FieldRow>
              <FieldRow label={t("settings.feedPort")} tip={t("settings.feedPortTip")}>
                <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
                  {/* Committed on blur / Enter, not per keystroke: the feed
                  rebinds the moment the config saves, and a half-typed
                  "425" would bind a port nobody meant and drop the
                  creator's connection on the way to "42590". */}
                  <NumberField
                    value={draft.ports.sfc}
                    commitOnBlur
                    onChange={(raw) =>
                      set({ ports: { ...draft.ports, sfc: Number(raw) || DEFAULT_SFC_PORT } })
                    }
                  />
                  {/* The feed rebinds when the port is committed, and a port that turns
                  out to be taken leaves it on the OLD one rather than trading
                  a working feed for none — which is exactly the state worth a
                  mark here, since the number on screen is then not the port
                  the creator reaches. Judged against the SAVED port the feed
                  reports, never the draft: an edit in progress is not a
                  failed bind. */}
                  {sfcFeed?.boundPort != null && sfcFeed.boundPort !== sfcFeed.port && (
                    <IconLabel
                      label={t("settings.feedOtherPort")}
                      detail={t("settings.feedPortTaken", {
                        wanted: sfcFeed.port,
                        bound: sfcFeed.boundPort,
                      })}
                    >
                      {/* The name rides a span: SvgIcon hides itself from the
                      accessibility tree, so a role on it would be ignored. */}
                      <Box
                        component="span"
                        role="img"
                        aria-label={t("settings.feedOtherPort")}
                        sx={{ display: "inline-flex" }}
                      >
                        <WarningAmberRounded color="warning" fontSize="small" />
                      </Box>
                    </IconLabel>
                  )}
                </Stack>
              </FieldRow>
              {/* Starting the creator clean. The creator
              keeps its accounts, its saved work and its own settings in its
              OWN storage — a different origin, which neither this page nor
              our config can reach, so the clearing happens inside its frame
              (`src-tauri/src/sfc_reset.rs`). It sits at the BOTTOM of the
              card: the switches above shape how the creator opens, this
              throws away what it has. */}
              <FieldRow label={t("settings.creatorReset")}>
                {/* The mark rides BESIDE the verb, the way
                the feed port's warning does: a reset is one gesture with one
                answer, and a tick beside the button that was just pressed
                says "done" without a line of prose. Only success is a tick —
                "nothing was stored" and a failure are not things a checkmark
                can say, so those keep their words. */}
                <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center" }}>
                  {/* RED: it wipes everything the creator saved (a reset of stored data is dangerous). */}
                  <Button color="error" startIcon={<RestartAltRounded />} onClick={resetCreator}>
                    {t("settings.creatorResetAction")}
                  </Button>
                  {resetMark === "done" && (
                    <IconLabel
                      label={t("settings.creatorReset")}
                      detail={t("settings.creatorResetDone")}
                    >
                      {/* The name rides a span: SvgIcon hides itself from the
                      accessibility tree, so a role on it would be ignored. */}
                      <Box
                        component="span"
                        role="img"
                        aria-label={t("settings.creatorResetDone")}
                        sx={{ display: "inline-flex" }}
                      >
                        <CheckCircleRounded color="success" fontSize="small" />
                      </Box>
                    </IconLabel>
                  )}
                  {resetMark && resetMark !== "done" && (
                    <Typography variant="hint">
                      {resetMark === "empty"
                        ? t("settings.creatorResetEmpty")
                        : t("settings.creatorResetFailed")}
                    </Typography>
                  )}
                </Stack>
              </FieldRow>
            </Stack>
          </Card>

          {/* eHP shown outside the optimizer needs an attacker to be defined at
          all, and a stat table has no fight to read one from.
          Stating the assumption once here beats every table
          quietly assuming the defender's best case. */}
          {/* Below the creator: the third thing that listens on a port. */}
          <AgentCard key="agent" draft={draft} set={set} />

          <Card
            key="championStats"
            title={t("settings.championStats")}
            tip={t("settings.championStatsTip", { page: t("nav.optimizer") })}
          >
            <FieldRow
              label={t("settings.ehpAgainst")}
              tip={
                <TipContent
                  lead={t("settings.ehpAgainstLead")}
                  points={[
                    t("settings.ehpPointZero"),
                    t("settings.ehpPointLethal"),
                    t("settings.ehpPointDisplayOnly"),
                  ]}
                />
              }
            >
              <NumberField
                value={pctOf(draft.stats.assumed_ignore_def)}
                unit={t("settings.ehpUnit")}
                onChange={(raw) =>
                  set({
                    stats: {
                      ...draft.stats,
                      assumed_ignore_def: Math.min(100, Math.max(0, Number(raw) || 0)) / 100,
                    },
                  })
                }
              />
            </FieldRow>
            <FieldRow
              label={t("settings.accuracyFor")}
              tip={
                <TipContent
                  lead={t("settings.accuracyForLead")}
                  points={[
                    t("settings.accuracyPointBand", {
                      min: pctOf(DEBUFF_CHANCE_BAND.min),
                      max: pctOf(DEBUFF_CHANCE_BAND.max),
                    }),
                  ]}
                />
              }
            >
              <NumberField
                value={pctOf(draft.stats.debuff_land_chance)}
                unit={t("settings.accuracyUnit")}
                onChange={(raw) =>
                  set({
                    stats: {
                      ...draft.stats,
                      // Held inside the curve's reachable band, the same band the
                      // surfaces hold a hand-edited config to.
                      debuff_land_chance: clampDebuffChance((Number(raw) || 0) / 100),
                    },
                  })
                }
              />
            </FieldRow>
            <FieldRow
              label={t("settings.resistanceFor")}
              tip={<TipContent lead={t("settings.resistanceForLead")} />}
            >
              <NumberField
                value={pctOf(draft.stats.debuff_resist_chance)}
                unit={t("settings.resistanceUnit")}
                onChange={(raw) =>
                  set({
                    stats: {
                      ...draft.stats,
                      debuff_resist_chance: clampDebuffChance((Number(raw) || 0) / 100),
                    },
                  })
                }
              />
            </FieldRow>
            <FieldRow
              label={t("settings.extraSoulDays")}
              tip={
                <TipContent
                  lead={t("settings.extraSoulDaysLead", { souls: t("souls.tile") })}
                  points={[
                    t("settings.extraSoulDaysPointOthers"),
                    t("settings.extraSoulDaysPointZero"),
                  ]}
                />
              }
            >
              <NumberField
                value={draft.stats.spare_soul_days}
                unit={t("settings.extraSoulDaysUnit")}
                onChange={(raw) =>
                  set({
                    stats: {
                      ...draft.stats,
                      spare_soul_days: Math.max(0, Math.floor(Number(raw) || 0)),
                    },
                  })
                }
              />
            </FieldRow>
          </Card>

          {/* Roster defaults. The game keeps champions in three places and an
          account can hold far more in the reserve than in the collection, so
          which ones a list STARTS with is a real preference.
          Every list still has its own filter bar on top. */}
          <ArenaLearnCard key="arena" arena={draft.arena} onChange={(arena) => set({ arena })} />

          <BattleModelCard
            key="bestMove"
            part="search"
            draft={draft}
            set={set}
            onError={(e) => setError(uiMsgFromError(t, e))}
          />
          {/* Best move's second half — the fastest-win board — is
            a card of its own, so neither needs two lanes. */}
          <BattleModelCard
            key="bestBoard"
            part="board"
            draft={draft}
            set={set}
            onError={(e) => setError(uiMsgFromError(t, e))}
          />

          <Card key="championLists" title={t("settings.championLists")}>
            <Stack spacing={CONTROLS.gap.toolbar}>
              <FieldRow label={t("settings.showByDefault")}>
                {/* Several may be on at once — checkboxes, so it
                  never reads as a one-of-three pick like the rows below. */}
                <Stack direction="row" sx={{ flexWrap: "wrap", columnGap: CONTROLS.gap.toolbar }}>
                  {ROSTER_PLACES.map(({ key, label }) => {
                    const on = draft.roster[key];
                    const last =
                      on && ROSTER_PLACES.filter((p) => draft.roster[p.key]).length === 1;
                    return (
                      <FormControlLabel
                        key={key}
                        label={t(label)}
                        disabled={last}
                        control={
                          <Checkbox
                            checked={on}
                            onChange={() => set({ roster: { ...draft.roster, [key]: !on } })}
                          />
                        }
                      />
                    );
                  })}
                </Stack>
              </FieldRow>
              <FieldRow
                label={t("settings.tellCopies")}
                tip={<TipContent lead={t("settings.tellCopiesLead")} />}
              >
                <Stack direction="row" spacing={CONTROLS.gap.toolbar} sx={{ alignItems: "center" }}>
                  <Switch
                    checked={draft.roster.tell_copies}
                    onChange={(_, on) => set({ roster: { ...draft.roster, tell_copies: on } })}
                    slotProps={{ input: { "aria-label": t("settings.tellCopies") } }}
                  />
                  <Button
                    startIcon={<RestartAltRounded />}
                    disabled={!draft.roster.tell_copies}
                    onClick={() => void resetCopies()}
                  >
                    {t("settings.tellCopiesReset")}
                  </Button>
                </Stack>
              </FieldRow>
              {/* One row per SURFACE. The three lists are the same component
              over the same champions, but they are asked different questions
              — "which champion?" in a picker, "how do these compare?" on the
              Champions screen, "what is this team wearing?" on Teams — and a
              single shared default answered none of them well.
              Each list still has its own view buttons. */}
              {CHAMP_SURFACES.map((surface) => {
                const key = CHAMP_VIEW_KEY[surface];
                return (
                  <FieldRow key={surface} label={t(SURFACE_LABEL[surface])}>
                    <ValueRow
                      bare
                      label={t(SURFACE_LABEL[surface])}
                      value={draft.roster[key]}
                      onChange={(v) => set({ roster: { ...draft.roster, [key]: v } })}
                      options={CHAMP_VIEWS.map((v) => ({ value: v, label: t(VIEW_LABEL[v]) }))}
                    />
                  </FieldRow>
                );
              })}
            </Stack>
          </Card>

          {/* App-wide optimizer search behavior (moved
          off the per-champion optimizer tabs: how a run ends is app
          behavior, not champion scoring). */}
          <Card
            key="optimizer"
            title={t("settings.optimizerSearch")}
            tip={t("settings.optimizerSearchTip")}
          >
            <Stack spacing={CONTROLS.gap.toolbar}>
              <FieldRow label={t("settings.keepTop")}>
                <NumberField
                  value={draft.optimizer.results_shown}
                  unit={t("settings.keepTopUnit")}
                  onChange={(raw) =>
                    set({
                      optimizer: {
                        ...draft.optimizer,
                        results_shown: Math.max(1, Number(raw) || DEFAULT_RESULTS_SHOWN),
                      },
                    })
                  }
                />
              </FieldRow>
              {/* The converge timer is one signal with two consumers: it arms
              the green Finish either way; the switch decides whether the
              run then presses it itself (default
              on). */}
              <FieldRow
                label={t("settings.autoFinish")}
                tip={<TipContent lead={t("settings.autoFinishLead")} />}
              >
                <Switch
                  checked={draft.optimizer.auto_finish}
                  onChange={(e) =>
                    set({ optimizer: { ...draft.optimizer, auto_finish: e.target.checked } })
                  }
                />
                <NumberField
                  value={draft.optimizer.converge_seconds}
                  unit={t("common.secondsUnit")}
                  onChange={(raw) =>
                    set({
                      optimizer: {
                        ...draft.optimizer,
                        converge_seconds: Math.max(
                          MIN_CONVERGE_SECONDS,
                          Math.round(Number(raw) || DEFAULT_CONVERGE_SECONDS),
                        ),
                      },
                    })
                  }
                />
              </FieldRow>
              {/* Processor cores. Auto — every core but one (`appconfig::auto_cores`)
              — is the default: a run is something you start and watch, and a
              search that claimed EVERY core left the machine, this app's own
              window included, fighting the solver for a slot. The number is
              there to go lower still, or to claim that last core. It changes
              only how FAST a run gets there — never which build it finds. */}
              {/* Switch + number, like "Auto-finish after" above: a machine with
              32 cores turned a dropdown into a 33-item menu that covered the
              screen. On = automatic, and the field
              still SHOWS what that resolved to, so "every core but one" is a
              number you can read rather than a promise. */}
              <FieldRow
                label={t("settings.cores")}
                tip={<TipContent note={t("settings.coresNote")} />}
              >
                <Switch
                  checked={draft.optimizer.threads === 0}
                  onChange={(e) =>
                    set({
                      optimizer: {
                        ...draft.optimizer,
                        // Leaving auto starts from the number auto was ALREADY
                        // running at, so the switch alone changes nothing and the
                        // first thing the user does is adjust it, not discover it.
                        // (It used to start from the machine's full count, which
                        // silently handed the search a core the moment the switch
                        // came off.)
                        threads: e.target.checked ? 0 : (autoCores ?? cores ?? 1),
                      },
                    })
                  }
                />
                <NumberField
                  value={draft.optimizer.threads === 0 ? (autoCores ?? 0) : draft.optimizer.threads}
                  unit={t("settings.coresUnit")}
                  disabled={draft.optimizer.threads === 0}
                  onChange={(raw) =>
                    set({
                      optimizer: {
                        ...draft.optimizer,
                        // Clamped to what this machine has: a config carried over
                        // from a bigger box would otherwise show a count that
                        // cannot happen (the search clamps it too).
                        threads: Math.min(
                          Math.max(1, Math.round(Number(raw) || 1)),
                          cores ?? Number.MAX_SAFE_INTEGER,
                        ),
                      },
                    })
                  }
                />
              </FieldRow>
              {/* The run history's cap. Like "Keep the last" for fights, the
              number is applied only when a run is ADDED (or the list read),
              never as it is typed here — this page autosaves per keystroke,
              and "1000" passes through 1 and 10 on the way. */}
              <FieldRow label={t("settings.keepHistory")}>
                <NumberField
                  value={draft.optimizer.history_runs}
                  unit={t("settings.keepHistoryUnit")}
                  onChange={(raw) =>
                    set({
                      optimizer: {
                        ...draft.optimizer,
                        history_runs: Math.max(1, Math.round(Number(raw) || 1000)),
                      },
                    })
                  }
                />
              </FieldRow>
              {/* Unnamed teams: how many drafts the
              Optimizer stored to run stay around unused. Applied when the
              next one is stored, never as typed — same reason as above. 0
              is a real answer here ("keep none"), so the parse must not
              turn an empty field into the default. */}
              <FieldRow
                label={t("settings.keepUnnamedTeams")}
                tip={
                  <TipContent
                    points={[
                      t("settings.keepUnnamedTeamsPointUsed"),
                      t("settings.keepUnnamedTeamsPointDropped"),
                    ]}
                  />
                }
              >
                <NumberField
                  value={draft.optimizer.unnamed_teams_kept}
                  unit={t("settings.keepUnnamedTeamsUnit")}
                  onChange={(raw) =>
                    set({
                      optimizer: {
                        ...draft.optimizer,
                        unnamed_teams_kept: Math.max(0, Math.round(Number(raw) || 0)),
                      },
                    })
                  }
                />
              </FieldRow>
            </Stack>
          </Card>

          {/* The NAMED targets the optimizer offers as one click each — the
          Scenario tab's "Common targets" row and the Stats tab's target menu
          both read this list.

          DEFAULTS ARE THE FIRST COLUMN. They used to be
          a card of their own beside this one, stating the same nine rows in a
          second shape — and the relationship between the two was a sentence in
          a tip ("what an enemy doesn't state stays at your Enemy defaults")
          rather than something the screen showed. As a pinned column the
          fallback is visible: every target is read against the one on its
          left, and a blank cell is where the fallback happens.

          The Defaults column is not a target and never behaves like one — it
          cannot be renamed, hidden or removed, which is exactly what
          `defaultsColumn` encodes. 

          The shipped three are FIXED: their numbers are
          a shared vocabulary — "Sturdy" has to mean the same thing in a note,
          a screenshot and this app, and it stops meaning anything once each
          account can re-aim it. They can still be switched off, and a user's
          own targets are editable in every field. So the only writable thing
          about a built-in is whether it is OFFERED. */}
          {/* NOT a CardSpan: the table is as wide as its enemies need and no
          wider, so the card takes its ordinary grid cell and `TableScroller`
          gives the table its own horizontal scrollbar once enough enemies are
          added to outgrow it (reaffirmed
          after the Defaults column joined). A forced full-width row left most
          of the line empty. */}
          <Card
            key="enemies"
            title={t("settings.enemies")}
            tip={
              <TipContent
                lead={t("settings.enemiesLead", { page: t("nav.optimizer") })}
                points={[
                  t("settings.enemiesPointRest", { defaults: t("settings.defaultsColumn") }),
                ]}
              />
            }
          >
            {/* TRUNCATES is what lets `TableScroller` actually clamp: without it
              the table's intrinsic width is the floor, so the card grows past
              its grid cell instead of the table growing a scrollbar of its
              own. */}
            <Stack spacing={CONTROLS.gap.toolbar} sx={TRUNCATES}>
              {/* Pick a named enemy and the Defaults COLUMN fills from it — the
            whole column in one act, and the starting fight then has a NAME on
            the Enemy card and the Stats column instead of being an anonymous
            set of numbers. The cells stay editable: the
            pick SEEDS them, so typing over one is allowed and simply means the
            defaults are no longer that enemy ("Custom").

            ABOVE the table rather than a row in it: it aims one column at
            another, which is not a fact about the fight the way every row
            below is. */}
              <FieldRow
                label={t("settings.startsAt")}
                tip={t("settings.startsAtTip", { defaults: t("settings.defaultsColumn") })}
              >
                {/* Add beside the pick above the table,
                  as Best move's table has it. */}
                <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}>
                  <TextField
                    select
                    fullWidth={false}
                    // The same width the table's number fields take, so the row is
                    // the one pitch every other row is (`settings-layout` pins it)
                    // rather than the taller box an unsized select renders as.
                    sx={NUMBER_FIELD_WIDTH}
                    value={startsAt}
                    onChange={(e) => {
                      const id = e.target.value;
                      set({
                        enemy: enemyDefaultsFor(
                          namedEnemyById(draft, id),
                          // "None" zeroes the stated numbers but never the LEVEL: the
                          // formulas that read it divide by it.
                          draft.enemy.level,
                        ),
                      });
                    }}
                  >
                    {/* Zeroed numbers ARE a fight the card can state, so None is a real
                choice and sits with the enemies. */}
                    <MenuItem value={NO_TARGET}>{t("settings.enemyNone")}</MenuItem>
                    {/* Every NUMBERS enemy, HIDDEN ones included: hiding keeps one out
                of the optimizer's quick menus, while the default is a deliberate
                pick rather than a menu being browsed. A starred fight cannot be
                the default — its numbers need the corpus to resolve. */}
                    {enemyList
                      .filter((named) => named.numbers != null)
                      .map((named) => (
                        <MenuItem key={named.id} value={named.id}>
                          {named.label}
                        </MenuItem>
                      ))}
                    {/* Only while the fields are aimed at nothing yet state something —
                a hand-typed fight, or a target that has since been deleted.
                Unselectable: it is what the fields ALREADY say, so there is
                nothing to switch TO, and the row must not read "None" beside
                numbers that are anything but. */}
                    {startsAt === CUSTOM_TARGET && (
                      <MenuItem value={CUSTOM_TARGET} disabled>
                        {t("settings.enemyCustom")}
                      </MenuItem>
                    )}
                  </TextField>
                  <Button
                    onClick={() => {
                      // A rolled enemy name, never "Enemy 4";
                      // its column's name field takes the focus.
                      const fresh = newNumbersEnemy(
                        draft,
                        suggestName(
                          enemyList.map((e) => e.label),
                          "enemy",
                        ).name,
                      );
                      setFreshEnemy(fresh.id);
                      set({ enemies: [...stored, fresh] });
                    }}
                  >
                    {t("settings.enemyAdd")}
                  </Button>
                </Stack>
              </FieldRow>

              {/* One COLUMN per target, one ROW per field:
                the question this card answers is "how do these
                targets differ", and a column each puts the same field on one
                line so DEF can be read straight across. It also matches the
                Stats tab's own layout, where a target IS a column.
                The three built-in targets are always here — hiding is what
                takes one out of the menus, so the table is never empty. */}
              <TableScroller stickyFirstCol>
                <Table ref={enemyFitTable} sx={{ ...TRACKS_WIDE, ...enemyPinSx }}>
                  <TableHead>
                    <TableRow>
                      {/* The row-label column, sized ONCE here — a sticky first
                        column takes its width from this cell, and left to
                        content "Ignore DEF" and "Enemy type" wrapped to two
                        lines and made their rows taller than the cells beside
                        them. */}
                      {/* The row-label column, sized ONCE here — a sticky first
                        column takes its width from this cell. Wide enough that
                        the labels below read on one or two lines rather than
                        being squeezed to one word per line. */}
                      <TableCell sx={{ width: CONTROLS.numberField.rowLabelW }}>
                        {t("settings.enemyRow")}
                      </TableCell>
                      {enemyColumns.map((column, i) => (
                        <TableCell key={i}>
                          {/* The Defaults column is NAMED, not typed: it is the
                            one column that is not a target, so there is
                            nothing to rename. A disabled field there would
                            offer an edit that can never happen.

                            A built-in target's NAME is fixed with its
                            numbers: the two are one thing, and "Sturdy"
                            renamed while keeping the shipped numbers would be
                            the same drift by another route. */}
                          {column.defaults ? (
                            // Centred in a box as tall as the name FIELDS beside
                            // it: a bare label is shorter than a TextField, so it
                            // floated above their line.
                            <Explainer
                              wrap
                              // name-mark-allow: a card's title, quoted as a control's name
                              tip={t("settings.defaultsColumnTip", { enemy: t("enemy.title") })}
                            >
                              <Box
                                sx={{
                                  ...CELL_BOX,
                                  height: CONTROLS.buttonHeight,
                                  ...NUMBER_FIELD_WIDTH,
                                  justifyContent: "center",
                                }}
                              >
                                <Typography variant="label">{column.name}</Typography>
                              </Box>
                            </Explainer>
                          ) : (
                            <Explainer wrap tip={column.fixedLabel}>
                              {column.fixedNumbers ? (
                                <TextField value={column.name} disabled sx={NUMBER_FIELD_WIDTH} />
                              ) : (
                                <NameField
                                  kind="enemy"
                                  compact
                                  ariaLabel={t("settings.enemyNameField")}
                                  value={column.name}
                                  taken={enemyList
                                    .filter((_, at) => at !== column.index)
                                    .map((e) => e.label)}
                                  autoFocus={column.id === freshEnemy}
                                  onChange={(label) => writeColumn(column, { label })}
                                  sx={NUMBER_FIELD_WIDTH}
                                />
                              )}
                            </Explainer>
                          )}
                        </TableCell>
                      ))}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {PRESET_FIELDS.map((field) => (
                      <TableRow key={field.label}>
                        <TableCell>
                          <Explainer wrap tip={field.tip == null ? undefined : t(field.tip)}>
                            {/* The stat rows wear the app's axis colours, same
                              as every other stat surface. `Typography` sets
                              its own colour, so the token has to land HERE
                              rather than on the cell around it. */}
                            <Typography
                              variant="label"
                              sx={field.axis == null ? null : { color: STAT_COLORS[field.axis] }}
                            >
                              {t(field.label)}
                            </Typography>
                          </Explainer>
                        </TableCell>
                        {enemyColumns.map((column, i) => (
                          <TableCell key={i}>
                            {/* The unit is a SIBLING of the input, so in a cell
                              this narrow it wrapped to its own line.
                              One nowrap row keeps the two
                              on the same line, which is what makes them read
                              as one value. */}
                            <Explainer wrap tip={column.fixedLabel}>
                              <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={CELL_BOX}>
                                <NumberField
                                  wide
                                  value={field.get(column.value)}
                                  disabled={column.fixedNumbers}
                                  onChange={(raw) => writeColumn(column, field.set(raw))}
                                />
                                {/* The unit rides in a RESERVED slot, not as
                                  `NumberField`'s own sibling: it is a sibling
                                  either way, so a row that has one used to be
                                  wider than a row that does not and pushed
                                  every cell under it out of line. Held open
                                  and empty on the unitless rows, the table
                                  reads as one grid. */}
                                <Box
                                  component="span"
                                  sx={{
                                    width: CONTROLS.numberField.unitW,
                                    flex: "0 0 auto",
                                    color: column.fixedNumbers ? "text.disabled" : undefined,
                                  }}
                                >
                                  {field.unit}
                                </Box>
                              </Stack>
                            </Explainer>
                          </TableCell>
                        ))}
                      </TableRow>
                    ))}
                    {/* Which anomalous accessory bonuses count — its own row
                      because it is a pick, not a number. */}
                    <TableRow>
                      <TableCell>
                        <Explainer wrap tip={t("settings.defaultsEnemyKindTip")}>
                          <Typography variant="label">{t("settings.enemyKind")}</Typography>
                        </Explainer>
                      </TableCell>
                      {enemyColumns.map((column, i) => (
                        <TableCell key={i}>
                          {/* A SELECT, not a toggle group: three buttons abreast
                            are far wider than a column, and stacking them
                            vertically breaks the house rule that a control
                            group sits on one line. One narrow control per
                            column keeps both. Never empty:
                            an old "not chosen" loads as a Wave
                            enemy. */}
                          <Explainer wrap tip={column.fixedLabel}>
                            <Select
                              value={column.value.kind}
                              disabled={column.fixedNumbers}
                              onChange={(e) => {
                                const next = String(e.target.value);
                                writeColumn(column, {
                                  kind: next,
                                  // The max-HP clamp follows the kind, exactly as
                                  // the Enemy defaults card does it.
                                  max_hp_cap: maxHpCapDefault(next as EnemyKind),
                                  // …and so does the ABSOLUTE one: it belongs to a
                                  // NAMED boss, so no kind implies one and a kind
                                  // change drops it. Both cap rows only render for
                                  // a boss-kind target, so a value left behind here
                                  // is invisible AND live — the solver folds
                                  // `max_hp_cap_flat` with no kind gate, so a
                                  // 75,000 typed for a Clan Boss would go on
                                  // clamping the estimate after the target became
                                  // a PvP one.
                                  max_hp_cap_flat: null,
                                });
                              }}
                              // The same width the number fields take, so the
                              // column reads as one pitch top to bottom — and
                              // clear of the reserved unit slot, or it would sit
                              // that slot's width right of every field above it.
                              // As wide as its longest kind, so a kind
                              // is never cut while the column has room.
                              sx={{ minWidth: CONTROLS.layout.enemyKindW }}
                              // A kind's name is longer than the column: it
                              // ellipses, and its hover unrolls it.
                              renderValue={(kind) => (
                                <TruncatedText text={enemyKindLabel(kind as EnemyKind, t)} />
                              )}
                            >
                              {ENEMY_KINDS.map((kind) => (
                                <MenuItem key={kind} value={kind}>
                                  {enemyKindLabel(kind, t)}
                                </MenuItem>
                              ))}
                            </Select>
                          </Explainer>
                        </TableCell>
                      ))}
                    </TableRow>
                    {/* The two cap SHAPES, one row each rather than behind a
                      unit toggle: a column is too narrow for a %-vs-flat
                      button pair, and a boss states one shape or the other, so
                      an empty cell already says "not this one".

                      Boss-only: nothing else carries the passive. Each ROW
                      shows whenever any COLUMN is a boss — the Defaults
                      included — and the cells of the others stay empty; a row
                      that appeared and vanished per column would not line up
                      with anything.

                      Written once from CAP_SHAPES: the two differ only in the
                      field they read, the unit and the clamp. That single
                      renderer is also what now keeps the Defaults column in
                      step, which two hand-written copies did not — they had
                      already drifted over clearing the other unit. */}
                    {enemyColumns.some((c) => c.value.kind === "boss") &&
                      CAP_SHAPES.map(({ key, other, label, tip, unit, show, parse }) => (
                        <TableRow key={key}>
                          <TableCell>
                            <Explainer wrap tip={t(tip)}>
                              <Typography variant="label">{t(label)}</Typography>
                            </Explainer>
                          </TableCell>
                          {enemyColumns.map((column, i) => (
                            <TableCell key={i}>
                              {column.value.kind === "boss" && (
                                <Explainer wrap tip={column.fixedLabel}>
                                  <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={CELL_BOX}>
                                    <NumberField
                                      wide
                                      value={show(column.value)}
                                      // The unit rides in the reserved slot below,
                                      // for the same reason the numeric rows do.
                                      placeholder={t("field.noLimit")}
                                      disabled={column.fixedNumbers}
                                      onChange={(raw) =>
                                        writeColumn(column, {
                                          // An emptied field is "this boss does not
                                          // cap this way", a different answer from 0
                                          // ("the cap takes everything").
                                          [key]: raw.trim() === "" ? null : parse(raw),
                                          // Exclusive with the other shape: a boss
                                          // states its ceiling in ONE unit, so
                                          // filling this one clears the other.
                                          // Emptying clears nothing: "neither" is a
                                          // real answer.
                                          ...(raw.trim() === "" ? {} : { [other]: null }),
                                        })
                                      }
                                    />
                                    <Box
                                      component="span"
                                      sx={{
                                        width: CONTROLS.numberField.unitW,
                                        flex: "0 0 auto",
                                        color: column.fixedNumbers ? "text.disabled" : undefined,
                                      }}
                                    >
                                      {unit}
                                    </Box>
                                  </Stack>
                                </Explainer>
                              )}
                            </TableCell>
                          ))}
                        </TableRow>
                      ))}
                    {/* HIDE keeps a target out of the optimizer's menus without
                      losing what it was set to — the only way to put a
                      built-in one away, and offered for every target so the
                      gesture is the same everywhere.

                      The Defaults cell is EMPTY: they are not offered in a
                      menu, they are what every card starts at, so there is
                      nothing to switch off. A disabled switch there would
                      read as a setting that happens to be unavailable. */}
                    {/* A row with nothing to switch is not shown. */}
                    {enemyColumns.some((column) => !column.defaults) && (
                      <TableRow>
                        <TableCell>
                          <Explainer wrap tip={t("settings.enemyShowTip")}>
                            <Typography variant="label">{t("settings.enemyShow")}</Typography>
                          </Explainer>
                        </TableCell>
                        {enemyColumns.map((column, i) => (
                          <TableCell key={i}>
                            {/* Centred over the column's FIELDS, not flushed to the
                            cell's right edge: the fields above stop at the
                            reserved unit slot, so a right-aligned switch sat
                            past all of them. */}
                            {!column.defaults && (
                              <Box
                                sx={{
                                  ...CELL_BOX,
                                  ...NUMBER_FIELD_WIDTH,
                                  justifyContent: "center",
                                }}
                              >
                                <Switch
                                  checked={!(column.value as EnemyColumnValue).hidden}
                                  onChange={(e) =>
                                    writeColumn(column, { hidden: !e.target.checked })
                                  }
                                />
                              </Box>
                            )}
                          </TableCell>
                        ))}
                      </TableRow>
                    )}
                    {/* Only a target the USER added can be removed — the
                      built-in ones are hidden instead, so the app can always
                      offer them back. Their cells stay EMPTY rather than
                      saying "built in": the row exists to offer an action, and
                      a label where the button would be is noise on every
                      column that has none. Taking one
                      out of a list being edited in place does not ask (house
                      rule). The row itself only appears once something can
                      actually be removed. */}
                    {enemyList.some((named) => !isBuiltInEnemy(named)) && (
                      <TableRow>
                        <TableCell />
                        {enemyColumns.map((column, i) => (
                          <TableCell key={i}>
                            {/* `column.index` indexes `enemyList`, never the column
                              position: the Defaults column sits in front of
                              it, so the two are off by one and filtering on
                              the column's own position would remove the enemy
                              LEFT of the button pressed. Removal goes by id
                              into the WHOLE stored list — the starred fights
                              the table does not show stay. */}
                            {column.index != null && !isBuiltInEnemy(enemyList[column.index]!) && (
                              <Button
                                variant="text"
                                onClick={() => {
                                  const id = enemyList[column.index!]!.id;
                                  set({ enemies: stored.filter((e) => e.id !== id) });
                                }}
                              >
                                {t("settings.enemyRemove")}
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
          </Card>

          {/* Tags: the optimizer's auto-tag — whether
          a finished run marks its top build's pieces, and with which tag —
          and the door to the tag editor. Per ACCOUNT, unlike the rest of
          this screen: a tag is the account's own. */}
          <Card
            key="tags"
            title={t("settings.tags")}
            tip={t("settings.tagsTip")}
            badge={accountBadge}
          >
            <Stack spacing={CONTROLS.gap.toolbar}>
              <FieldRow
                label={t("settings.autoTag")}
                tip={
                  <TipContent
                    lead={t("settings.autoTagLead")}
                    points={[t("settings.autoTagPointZero"), t("settings.autoTagPointTeam")]}
                  />
                }
              >
                {/* A COUNT, not a switch: "off" and "how
                deep" were never two questions — zero is off, and the number
                says how many of the run's best builds get marked. */}
                <Explainer wrap tip={noAccountWhy}>
                  <Stack
                    direction="row"
                    spacing={CONTROLS.gap.toolbar}
                    sx={{ alignItems: "center" }}
                  >
                    <Slider
                      value={account?.tags.autoTag.topN ?? 0}
                      min={0}
                      max={AUTO_TAG_MAX}
                      step={1}
                      marks
                      valueLabelDisplay="auto"
                      disabled={!account}
                      onChange={(_, v) => {
                        if (!account) return;
                        saveTags(setAutoTag(account.tags, clampAutoTagTopN(v as number), null));
                      }}
                      aria-label={t("settings.autoTagAria")}
                      sx={{ width: CONTROLS.slots.filterSlider, flexShrink: 0 }}
                    />
                    <Typography variant="hint" noWrap>
                      {(account?.tags.autoTag.topN ?? 0) === 0
                        ? t("settings.autoTagOff")
                        : t("settings.autoTagTop", { n: account?.tags.autoTag.topN ?? 0 })}
                    </Typography>
                  </Stack>
                </Explainer>
                <TextField
                  select
                  fullWidth={false}
                  disabled={!account || account.tags.autoTag.topN <= 0}
                  value={account?.tags.autoTag.tag ?? ""}
                  onChange={(e) => {
                    if (!account) return;
                    saveTags(
                      setAutoTag(
                        account.tags,
                        Math.max(1, account.tags.autoTag.topN),
                        Number(e.target.value),
                      ),
                    );
                  }}
                >
                  {/* Dot and name on ONE line, in the closed field as much as in
                  the open menu — see `tagOption`,
                  shared with the team plan's picker so the two cannot drift. */}
                  {(account?.tags.list ?? []).map(tagOption)}
                </TextField>
              </FieldRow>
              {/* The two VETOES: tags that forbid the app
              acting on a piece. Two lists, not one — "never sell this" and
              "never spend silver on this" are opposite intents, so a single
              list would make the user give up whichever meaning they needed
              less. Same pick row the optimizer's pool tab uses for its own
              "gear by tag" narrowings, so the three offer one list with
              one set of counts. Every shown tag is offered, used or not:
              a veto is a rule for the pieces the tag WILL mark. */}
              {VETO_KINDS.map((kind) => (
                <PickListRow
                  key={kind}
                  label={t(VETO_ROW[kind].label)}
                  empty={t(VETO_ROW[kind].empty)}
                  catalogTitle={t(VETO_ROW[kind].pick)}
                  options={gearTagOptions}
                  value={account?.tags.vetoes[kind] ?? NO_VETO}
                  onChange={(next) => {
                    if (!account) return;
                    saveTags(withTagVetoList(account.tags, kind, next));
                  }}
                  disabled={!account || gearTagOptions.length === 0}
                  disabledReason={noAccountWhy ?? t("settings.vetoNoTags")}
                />
              ))}
              <FieldRow label={t("settings.tagsManage")}>
                <Explainer wrap tip={noAccountWhy}>
                  <Button disabled={!account} onClick={() => setEditingTags(true)}>
                    {t("settings.tagsEdit")}
                  </Button>
                </Explainer>
              </FieldRow>
            </Stack>
          </Card>
          {editingTags && account && (
            <EditTagsDialog
              tags={account.tags}
              onChange={saveTags}
              onClose={() => setEditingTags(false)}
            />
          )}

          {/* Gear list defaults: the artifacts / accessories buttons beside the
          gear filter. */}
          <Card key="gearLists" title={t("settings.gearLists")}>
            <FieldRow
              label={t("settings.gearFamilies")}
              tip={
                <TipContent
                  lead={t("settings.gearFamiliesLead", {
                    artifacts: t("filter.gear.artifacts"),
                    accessories: t("filter.gear.accessories"),
                  })}
                />
              }
            >
              <ValueRow
                bare
                label={t("settings.gearFamilies")}
                value={draft.gear.family_exclusive ? "exclusive" : "together"}
                onChange={(v) =>
                  set({ gear: { ...draft.gear, family_exclusive: v === "exclusive" } })
                }
                options={[
                  { value: "together", label: t("settings.gearTogether") },
                  { value: "exclusive", label: t("settings.gearOneAtATime") },
                ]}
              />
            </FieldRow>
            {/* What the sellfile would do with each piece, shown from the start.
The Gear screen is where keeping and
            selling is decided, so the creator's answer belongs there — all
            three verdicts at once, as if the toggles had been pressed. Only
            a DEFAULT: the filter bar still turns them off per view. */}
            <FieldRow
              label={t("settings.gearVerdict")}
              tip={<TipContent lead={t("settings.gearVerdictLead")} />}
            >
              {/* On or off is a switch, like every other
              yes/no on this page — not two segments. */}
              <Switch
                checked={draft.gear.show_sfc_verdict}
                onChange={(e) =>
                  set({ gear: { ...draft.gear, show_sfc_verdict: e.target.checked } })
                }
                slotProps={{ input: { "aria-label": t("settings.gearVerdict") } }}
              />
            </FieldRow>
            {/* A sale cannot be undone, so on by default. */}
            <FieldRow
              label={t("settings.gearGuardTeams")}
              tip={
                <TipContent
                  lead={t("settings.gearGuardTeamsLead", { mirror: t("sellStage.mirror") })}
                />
              }
            >
              <Switch
                checked={draft.gear.guard_team_gear}
                onChange={(e) =>
                  set({ gear: { ...draft.gear, guard_team_gear: e.target.checked } })
                }
                slotProps={{ input: { "aria-label": t("settings.gearGuardTeams") } }}
              />
            </FieldRow>
            {/* Selected only: how long an unticked row
            stays before it leaves — champions and gear alike. */}
            <FieldRow
              label={t("settings.selectionGrace")}
              tip={
                <TipContent
                  lead={t("settings.selectionGraceLead", {
                    selectedOnly: t("select.onlySelected"),
                  })}
                />
              }
            >
              <NumberField
                value={draft.selection.grace_seconds}
                commitOnBlur
                unit={t("common.secondsUnit")}
                onChange={(raw) =>
                  set({
                    selection: {
                      grace_seconds:
                        raw.trim() === ""
                          ? DEFAULT_SELECTION_GRACE_SECONDS
                          : Math.max(
                              0,
                              Math.min(MAX_SELECTION_GRACE_SECONDS, Math.round(Number(raw) || 0)),
                            ),
                    },
                  })
                }
              />
            </FieldRow>
          </Card>

          {/* Every run's pace, from one battle's start to the next. */}
          <Card key="battles" title={t("settings.battles")}>
            <FieldRow
              label={t("settings.battleGap")}
              tip={
                <TipContent lead={t("settings.battleGapLead", { max: MAX_BATTLE_GAP_SECONDS })} />
              }
            >
              <NumberField
                value={draft.battles.gap_seconds}
                commitOnBlur
                unit={t("common.secondsUnit")}
                onChange={(raw) =>
                  set({
                    battles: {
                      gap_seconds:
                        raw.trim() === ""
                          ? DEFAULT_BATTLE_GAP_SECONDS
                          : Math.max(
                              0,
                              Math.min(MAX_BATTLE_GAP_SECONDS, Math.round(Number(raw) || 0)),
                            ),
                    },
                  })
                }
              />
            </FieldRow>
          </Card>

          {/* Carrying the user's own work between two PCs.
          Its own file: the card owns a fair amount of state of its own (the
          folder's status, the backup list, what is running) and none of it
          belongs to the settings draft. */}
          <BackupCard
            key="backup"
            draft={draft}
            set={set}
            commit={(patch) => commit(draft, patch)}
          />
        </CardGrid>
      </Box>
    </Box>
  );
}

/** How the arena legs learn their chances (an old meta
 *  must stop deciding). The record pages still show every battle; only the
 *  chances weigh them. */
export function ArenaLearnCard(props: {
  arena: AppConfig["arena"];
  onChange: (arena: AppConfig["arena"]) => void;
}) {
  const t = useT();
  return (
    <Card title={t("settings.arena")} tip={t("settings.arenaTip")}>
      <Stack spacing={CONTROLS.gap.toolbar}>
        <FieldRow
          label={t("settings.arenaFade")}
          tip={<TipContent lead={t("settings.arenaFadeLead")} />}
        >
          {/* A pick list, not a ValueRow: five two-word values wrap in a
                narrow column. */}
          <Select
            value={props.arena.fade_days}
            onChange={(e) => props.onChange({ ...props.arena, fade_days: Number(e.target.value) })}
          >
            {ARENA_FADE_DAYS.map((n) => (
              <MenuItem key={n} value={n}>
                {n ? t("settings.arenaDays", { n }) : t("settings.arenaFadeNever")}
              </MenuItem>
            ))}
          </Select>
        </FieldRow>
        <FieldRow
          label={t("settings.arenaFrom")}
          tip={<TipContent lead={t("settings.arenaFromLead", { page: t("nav.arena") })} />}
        >
          {/* A pick list, as the fade above: four day counts wrap in a
                narrow column. */}
          <Select
            value={props.arena.learn_from_days}
            onChange={(e) =>
              props.onChange({ ...props.arena, learn_from_days: Number(e.target.value) })
            }
          >
            {ARENA_FROM_DAYS.map((n) => (
              <MenuItem key={n} value={n}>
                {n ? t("settings.arenaDays", { n }) : t("settings.arenaFromAll")}
              </MenuItem>
            ))}
          </Select>
        </FieldRow>
        <FieldRow
          label={t("settings.arenaRegear")}
          tip={
            <TipContent
              lead={t("settings.arenaRegearLead")}
              points={[t("settings.arenaRegearPointAvoid"), t("settings.arenaRegearPointWin")]}
            />
          }
        >
          <NumberField
            value={props.arena.regear_pct}
            min={0}
            unit={t("settings.arenaRegearUnit")}
            onChange={(raw) =>
              props.onChange({
                ...props.arena,
                regear_pct: Math.max(0, Math.floor(Number(raw) || 0)),
              })
            }
          />
        </FieldRow>
        <FieldRow
          label={t("settings.arenaMeta")}
          tip={<TipContent lead={t("settings.arenaMetaLead")} />}
        >
          {/* The platform's own date field: a day typed or picked. Empty
                sets no day. */}
          <TextField
            type="date"
            value={props.arena.meta_changed_on}
            onChange={(e) => props.onChange({ ...props.arena, meta_changed_on: e.target.value })}
            slotProps={{ htmlInput: { "aria-label": t("settings.arenaMeta") } }}
            sx={{ width: CONTROLS.numberField.date }}
          />
        </FieldRow>
        <FieldRow
          label={t("settings.arenaMetaShare")}
          tip={<TipContent lead={t("settings.arenaMetaShareLead")} />}
        >
          <NumberField
            value={props.arena.meta_share_pct}
            min={0}
            unit={t("settings.arenaMetaShareUnit")}
            onChange={(raw) =>
              props.onChange({
                ...props.arena,
                meta_share_pct: Math.min(100, Math.max(0, Math.floor(Number(raw) || 0))),
              })
            }
          />
        </FieldRow>
        <FieldRow
          label={t("settings.arenaTests")}
          tip={<TipContent lead={t("settings.arenaTestsTip", { page: t("nav.arena") })} />}
        >
          <Switch
            checked={props.arena.count_test_battles}
            slotProps={{ input: { "aria-label": t("settings.arenaTests") } }}
            onChange={(e) =>
              props.onChange({ ...props.arena, count_test_battles: e.target.checked })
            }
          />
        </FieldRow>
      </Stack>
    </Card>
  );
}

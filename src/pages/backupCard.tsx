/**
 * Backup & sync — carrying the user's own work between two PCs, and the one home for recorded fights too.
 *
 * The mental model this card has to convey, and the reason its copy avoids the
 * word "sync" for the whole thing: there are TWO channels with different jobs.
 *
 * - The **current copy** is the handoff. It is overwritten every time the user
 *   works, and it is what the other PC picks up. Always up to date, no history.
 * - **Backups** are the history. They are kept far more rarely (a cooldown,
 *   and only when something actually changed), then thinned, so a folder does
 *   not fill with dozens of near-identical files from one evening.
 *
 * Nothing here speaks of bundles, digests or cooldowns in those words: the
 * user's question is "will my work be on my other PC", and the card answers
 * that.
 *
 * WHY the fight settings live here (the old "Battle replays" card is gone):
 * the two cards overlapped and split one subject down
 * the middle. "How many fights to keep" and "how much disk they may use" sat
 * in one card while "also copy those fights to the other PC" and "copy them
 * now" sat in the other — so the switch that decides whether the archive
 * travels was never beside the limits that decide how big it is. One card,
 * one subject.
 *
 * The archive itself now LIVES in the backup folder,
 * so it travels with everything else and there is no "copy them over" step to
 * offer. What is left to decide is whether fights are kept at all, because
 * the archive is hundreds of megabytes against kilobytes for the rest — so
 * the switch is "Keep them", and off sends new fights to a temp folder that
 * is wiped when the app closes. The old separate "Saved in" row is gone with
 * the separate location it used to name.
 *
 * Restoring is ONE door. It used to be three buttons
 * that looked identical but meant different things — "Restore latest", a
 * disclosure that expanded a list in place, and a file picker — with the list
 * then rendering long file names into a row that had no room for them and
 * broke the card's layout. Now a single "Restore…" opens a dialog that offers
 * the latest copy, the earlier backups and a file from anywhere as what they
 * are: three sources for one action, in a surface with room for a path.
 */
import { fixed } from "../i18n/locale";
import { useCallback, useEffect, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Divider from "@mui/material/Divider";
import MenuItem from "@mui/material/MenuItem";
import Radio from "@mui/material/Radio";
import Select from "@mui/material/Select";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";

import {
  api,
  type AppConfig,
  type BackupEntry,
  asRestoreMode,
  countTotal,
  DEFAULT_FARM_HISTORY_KEEP_DAYS,
  DEFAULT_MAX_ARCHIVE_MB,
  DEFAULT_MAX_ARENA_FIGHTS,
  DEFAULT_ROUTINE_LOG_KEEP_DAYS,
  DEFAULT_USAGE_KEEP_DAYS,
  DEFAULT_MAX_FIGHTS,
  type FolderSize,
  type ProfileStatus,
  RESTORE_MODE_KEYS,
  RESTORE_MODES,
  type RestoreReport,
  uiMsg,
  uiMsgFromError,
} from "../api";
import { useApp } from "../state";
import { useT, type TranslateFn } from "../i18n";
import {
  BusyButton,
  AppDialog,
  Card,
  FieldRow,
  NumberField,
  StatusBadge,
  TipContent,
  TRUNCATES,
  useConfirm,
  whenStamp,
  TruncatedText,
  intOr,
  WhenText,
  useNowMs,
} from "../components";
import { CONTROLS } from "../theme";
import { useKeyedResult } from "../uiSession";

/** How a moment reads in this card — the app's one absolute stamp
 *  (`whenStamp`, components.tsx), never a `toLocaleString` of its own. Every
 *  timestamp here is something the user compares against their own memory of
 *  when they last played, so it is spelled out rather than relative; what
 *  this adds over `whenStamp` is only that a backup's time can be genuinely
 *  ABSENT (a store that has never synced), which reads as "never". */
function when(ms: number | null | undefined, t: TranslateFn): string {
  if (ms == null || ms <= 0) return t("backup.neverMid");
  return whenStamp(t, ms);
}

/** A byte count as the user reads it. The archive is the one thing here big
 *  enough that the unit matters — "1.4 GB" is what makes someone decline a
 *  move that "1503238553 bytes" would not. Rounded to one decimal past MB,
 *  because a backup folder's size is a judgement call, not an accounting. */
export function sizeOf(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let n = bytes / 1024;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i += 1;
  }
  // Whole numbers below 10 read better with a decimal ("1.4 GB"), above it
  // the decimal is noise ("340 MB").
  return `${n < 10 ? fixed(n, 1) : Math.round(n)} ${units[i]}`;
}

/** The restore report's unit, counted once. */
const items = (n: number, t: TranslateFn) => t("backup.items", { count: n });

/** The one-line summary of what a restore wrote, in the user's terms. Counts
 *  per table would be noise ("6 snapshots"); what they want to know is that
 *  it landed and roughly how much.
 *
 *  Exported because a restore can also be started by dropping the file on the
 *  window (`dropZone.tsx`), and the same action has to read the same however
 *  it was asked for — including the `config_error` half, which a second copy
 *  of this wording dropped, reporting a half-done restore as a clean one. */
export function restoreSummary(r: RestoreReport, t: TranslateFn): string {
  const n = countTotal(r.counts);
  const gone = r.counts.deleted;
  const machine = r.machine ?? "";
  // One WHOLE sentence per reading rather than a head glued to a tail: where
  // the machine name sits and how the clauses order are the language's own.
  const said =
    n === 0
      ? gone > 0
        ? t(machine ? "backup.restoredNothingGoneFrom" : "backup.restoredNothingGone", {
            machine,
            gone: items(gone, t),
          })
        : t(machine ? "backup.restoredNothingFrom" : "backup.restoredNothing", { machine })
      : gone > 0
        ? t(machine ? "backup.restoredGoneFrom" : "backup.restoredGone", {
            items: items(n, t),
            machine,
            when: when(r.written_ms, t),
            gone: items(gone, t),
          })
        : t(machine ? "backup.restoredFrom" : "backup.restored", {
            items: items(n, t),
            machine,
            when: when(r.written_ms, t),
          });
  // The store rows landed but the settings did not — said plainly, because
  // the restore DID happen and reporting a clean success would hide the one
  // part the user may need to redo by hand.
  return r.config_error
    ? t("backup.restoreConfigFailed", { summary: said, error: r.config_error })
    : said;
}

/** A group heading inside the card: the card carries three subjects now
 *  (where it goes, what travels, the fights themselves) and a flat list of
 *  nine rows reads as one undifferentiated pile. Quiet on purpose — the card
 *  already has THE title, and these only have to divide it. */
function Group(props: { label: string; first?: boolean }) {
  return (
    <Box sx={{ pt: props.first ? 0 : CONTROLS.pad.tight }}>
      <Typography variant="label" sx={{ color: "text.secondary" }}>
        {props.label}
      </Typography>
      <Divider sx={{ mt: CONTROLS.pad.tight }} />
    </Box>
  );
}

/** What a restore can be aimed at. `path` undefined = the folder's current
 *  copy (what the backend restores when asked for nothing); `"file"` is the
 *  picker, which has no path until the user chooses one. */
type Source = { kind: "latest" } | { kind: "backup"; entry: BackupEntry } | { kind: "file" };

/** One choice in the restore dialog: a radio, what it is, and where it came
 *  from. Declared at module scope — a component defined inside a render is a
 *  fresh type on every pass, which remounts it and throws away its state. */
function SourceRow(props: {
  source: Source;
  primary: string;
  /** The row IS a moment (a backup): `primary` reads as its short time,
   *  with the time's own hover. */
  primaryMs?: number;
  secondary?: string;
  badge?: string;
  chosen: Source | null;
  onPick: (s: Source) => void;
}) {
  const { chosen, source } = props;
  const nowMs = useNowMs();
  const picked =
    chosen != null &&
    chosen.kind === source.kind &&
    (chosen.kind === "backup" && source.kind === "backup"
      ? chosen.entry.path === source.entry.path
      : true);
  return (
    <Stack
      direction="row"
      spacing={CONTROLS.gap.wrap}
      onClick={() => props.onPick(source)}
      sx={{ alignItems: "center", cursor: "pointer", py: CONTROLS.pad.tight, minWidth: 0 }}
    >
      <Radio checked={picked} sx={{ flexShrink: 0 }} />
      {/* TRUNCATES is what lets the two lines below actually ellipse: a flex
          child's floor is its own content, so without a zero floor a long
          backup name pushes the row wider than the dialog instead of
          truncating — the exact break this dialog exists to fix. */}
      <Box sx={{ ...TRUNCATES, flex: 1 }}>
        {props.primaryMs != null && props.primaryMs > 0 ? (
          <Box>
            <WhenText ms={props.primaryMs} nowMs={nowMs} variant="body" />
          </Box>
        ) : (
          <TruncatedText variant="body" component="p" text={props.primary} />
        )}
        {props.secondary != null && (
          // The hover unrolls THIS line when the name is too long for the
          // dialog — and stays away when it fits.
          <TruncatedText
            variant="hint"
            text={props.secondary}
            component="div"
            sx={{ color: "text.secondary" }}
          />
        )}
      </Box>
      {props.badge != null && <StatusBadge label={props.badge} color="success" />}
    </Stack>
  );
}

/**
 * The one restore door. Every source the app can restore from, as a list of
 * choices with one verb under them — so picking WHICH is a separate gesture
 * from deciding TO, and a long backup file name has a full dialog width to
 * sit in rather than a card row that it used to break.
 */
function RestoreDialog(props: {
  status: ProfileStatus | null;
  backups: BackupEntry[] | null;
  onClose: () => void;
  /** `kind` is what the caller BRANCHES on; `label` is only ever read out. */
  onPick: (path: string | undefined, label: string, kind: Source["kind"]) => void;
}) {
  const t = useT();
  const { status, backups } = props;
  const hasLatest = Boolean(status?.sync_ms);
  // Pre-select the answer almost everyone wants: the folder's current copy.
  // Falling back to nothing rather than to the newest backup, because a
  // backup is history and restoring one silently would be a surprise.
  const [chosen, setChosen] = useState<Source | null>(hasLatest ? { kind: "latest" } : null);
  return (
    <AppDialog
      open
      onClose={props.onClose}
      size="form"
      title={t("backup.restoreTitle")}
      lead={t("backup.restoreLead")}
      bodySx={{ pt: CONTROLS.dialog.bodyTop }}
      cancel={{ label: t("backup.cancel") }}
      action={{
        label: t("backup.restoreAction"),
        // A restore REPLACES what is on disk, so it wears the destructive
        // red — and takes focus, because the dialog exists to do it.
        destructive: true,
        autoFocus: true,
        disabled: chosen == null,
        onClick: () => {
          if (!chosen) return;
          // The KIND drives the branch, never the label: a label is
          // translated copy, and comparing against it broke the moment it
          // stopped being English.
          if (chosen.kind === "latest")
            props.onPick(undefined, t("backup.sourceLatestMid"), "latest");
          else if (chosen.kind === "backup")
            props.onPick(
              chosen.entry.path,
              t("backup.sourceBackupFromMid", { when: when(chosen.entry.modified_ms, t) }),
              "backup",
            );
          else props.onPick(undefined, "", "file");
        },
      }}
    >
      <Box sx={{ mt: CONTROLS.pad.box }}>
        {hasLatest && (
          <SourceRow
            source={{ kind: "latest" }}
            primary={t("backup.sourceLatestPrimary")}
            secondary={t(status?.sync_machine ? "backup.savedWhenBy" : "backup.savedWhen", {
              when: when(status?.sync_ms, t),
              machine: status?.sync_machine ?? "",
            })}
            chosen={chosen}
            onPick={setChosen}
          />
        )}
        {backups != null && backups.length > 0 && (
          <>
            <Divider sx={{ my: CONTROLS.pad.tight }} />
            <Typography variant="label" sx={{ color: "text.secondary" }}>
              {t("backup.earlierBackups")}
            </Typography>
            {backups.map((b) => (
              <SourceRow
                key={b.path}
                source={{ kind: "backup", entry: b }}
                primary={when(b.modified_ms, t)}
                primaryMs={b.modified_ms}
                secondary={b.name}
                badge={b.protected ? t("backup.keptForGood") : undefined}
                chosen={chosen}
                onPick={setChosen}
              />
            ))}
          </>
        )}
        <Divider sx={{ my: CONTROLS.pad.tight }} />
        {/* Deliberately NOT gated on the folder: restoring a file from
              anywhere is exactly what someone needs when the folder is gone,
              or when the backup came over on a memory stick. */}
        <SourceRow
          source={{ kind: "file" }}
          primary={t("backup.fromAFile")}
          secondary={t("backup.fromAFileDetail")}
          chosen={chosen}
          onPick={setChosen}
        />
      </Box>
    </AppDialog>
  );
}

export function BackupCard(props: {
  draft: AppConfig;
  set: (patch: Partial<AppConfig>) => void;
  /** Save a patch NOW and wait for it, rather than queueing it behind the
   *  settings autosave debounce.
   *
   *  The two settings this card acts on from the backend — the folder and the
   *  keep-fights switch — are resolved by Rust from the SAVED config, so a
   *  debounced write would have `profile_move_folder` measure and move the
   *  OLD folder onto itself, and `profile_apply_fight_setting` re-point the
   *  archive using the value the user just switched away from. */
  commit: (patch: Partial<AppConfig>) => Promise<void>;
}) {
  const { draft, set, commit } = props;
  const confirm = useConfirm();
  const dir = draft.profile.dir;
  /** The folder as SAVED — what every backend call here actually acts on,
   *  and so what the readout below is keyed and re-fetched by. It trails the
   *  draft by the settings autosave debounce.
   *
   *  Trimmed, because the backend's `effective_dir` trims before it answers
   *  and files its verdict under THAT: a path pasted with a stray space would
   *  otherwise be stored under one key and read under another, leaving the
   *  readout blank for as long as the folder stays picked. */
  const t = useT();
  const savedDir = (useApp().config?.profile.dir ?? "").trim();

  /** The readout, KEYED by the folder it describes (the house rule for
   *  fetch-for-a-subject state). A folder that has just been re-picked reads
   *  as "not checked yet" rather than asserting the previous folder's verdict
   *  about the new one — the same trap the install-path rows avoid. */
  const [statusFor, setStatusFor] = useKeyedResult<ProfileStatus>();
  /** The backup list, keyed the same way and for the same reason. `null` =
   *  never asked; it is fetched when the restore dialog opens, since a folder
   *  of forty files is not something to put on screen unasked. */
  const [backupsFor, setBackupsFor] = useKeyedResult<BackupEntry[]>();
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  /** The folder being TYPED, before it is committed.
   *
   *  The field cannot autosave per keystroke like the rest of Settings does:
   *  committing a folder offers to MOVE everything into it, and asking that
   *  of "D", then "D:", then "D:\On"… would be unusable. So typing is held
   *  here and committed on blur or Enter; Browse commits at once, since a
   *  picked folder is already a whole answer. `null` = not being edited. */
  const [pending, setPending] = useState<string | null>(null);

  const status = statusFor(savedDir);
  const backups = backupsFor(savedDir);

  /** Re-ask what the folder holds, filing the answer under `under`.
   *
   *  The backend takes no folder — it resolves one from the saved config and
   *  answers for THAT — so what this parameter carries is which KEY the answer
   *  belongs to, and every caller passes the saved folder it is acting for.
   *
   *  That key is the CONFIGURED value, not the resolved path the backend
   *  reports: the two are the same string only when the user named a folder.
   *  An empty setting resolves to the app's own data folder, so keying by the
   *  resolved path would file the answer under a name nothing ever looks up,
   *  and the readout would stay blank forever. */
  const refresh = useCallback(
    (under: string) => {
      void api
        .profileStatus()
        .then((r) => setStatusFor(under, r))
        .catch((e) => setError(uiMsgFromError(t, e)));
    },
    [setStatusFor, setError, t],
  );

  // Ask once per folder, keyed on the SAVED folder rather than the draft: the
  // backend reads the saved config, so asking before the debounced write lands
  // would only re-answer for the previous folder. When the save does land this
  // re-runs, and the answer arrives under the new folder's key.
  //
  // The effect only FETCHES — clearing is implicit, because a folder nothing
  // has answered for yet reads as null.
  useEffect(() => {
    // eslint-disable-next-line react-you-might-not-need-an-effect/no-derived-state -- a backend fetch, see above
    refresh(savedDir);
  }, [savedDir, refresh]);

  /** Every action here shares one shape: name what is running (so the label
   *  can say so), clear the last message, run, report. */
  const run = async (what: string, fn: () => Promise<string | null>) => {
    setBusy(what);
    setError(null);
    setNote(null);
    try {
      const said = await fn();
      if (said) setNote(said);
      // Under the folder that is saved NOW: an action may have changed it
      // (a move), and the answer belongs to where the work actually is.
      refresh(savedDir);
    } catch (e) {
      // `uiMsgFromError`, not `String(e)`: `profile_restore`,
      // `profile_move_folder` and the bundle write reject with a SERIALIZED
      // UiMsg so their reasons can be translated. Stringifying that put raw
      // json on screen; an OS error still passes through untouched.
      setError(uiMsgFromError(t, e));
    } finally {
      setBusy(null);
    }
  };

  /** Point the card at a new folder, offering to bring what is already
   *  there along.
   *
   *  The order matters: the config is written FIRST and AWAITED, because the
   *  backend resolves "where does my work go" from the SAVED config and the
   *  move has to land in the new place. Through `commit` rather than `set`
   *  for exactly that reason — a debounced write would still be pending when
   *  the two calls below run, and `profile_move_folder` would resolve its destination to that
   *  same old folder, hit its `from == to` guard and silently move nothing.
   *
   *  The OLD path is captured before that write — once it lands, nothing else
   *  remembers where the work used to be.
   *
   *  Declining is a real answer, not a deferral: the new folder simply starts
   *  empty and the old one is left exactly as it was. */
  const pickFolder = async (next: string) => {
    const fromLabel = status?.dir ?? "";
    await commit({ profile: { ...draft.profile, dir: next } });
    if (!fromLabel || fromLabel === next.trim()) return;

    // Count first — "move 2,140 files (1.4 GB)?" is a different question from
    // "move your work?", and the size is the whole reason someone declines.
    let size: FolderSize = { files: 0, bytes: 0 };
    try {
      size = await api.profileFolderSize(fromLabel);
    } catch {
      // A folder we cannot measure is still worth offering to move; the
      // prompt just cannot say how big it is.
    }
    if (size.files === 0) return;

    const ok = await confirm({
      title: t("backup.moveTitle"),
      detail: t("backup.moveDetail", {
        move: t("backup.moveAction"),
        count: size.files,
        size: sizeOf(size.bytes),
        folder: fromLabel,
      }),
      action: t("backup.moveAction"),
    });
    if (!ok) return;

    await run("move", async () => {
      const r = await api.profileMoveFolder(fromLabel);
      if (r.failed > 0) {
        return t("backup.movePartial", { moved: r.moved, total: r.moved + r.failed });
      }
      return r.moved === 0
        ? t("backup.moveNothingToDo")
        : t("backup.moved", { count: r.moved, size: sizeOf(r.bytes) });
    });
  };

  /** Commit what was typed into the folder field: same door as Browse, so a
   *  typed path and a picked one behave identically (including the move
   *  offer). A field left unchanged commits nothing. */
  const commitFolder = async () => {
    const next = pending;
    setPending(null);
    if (next == null || next.trim() === dir.trim()) return;
    await pickFolder(next);
  };

  const browse = async () => {
    const chosen = await api.pickPath({
      directory: true,
      defaultPath: status?.dir || undefined,
    });
    if (typeof chosen === "string") await pickFolder(chosen);
  };

  /** Switching fights off asks what to do with the ones already saved — a big
   *  removal, so it asks (the house rule), and "keep them" is a real answer.
   *  Switching them ON just re-points the archive.
   *
   *  Through `commit`, not `set`: `profile_apply_fight_setting` re-reads
   *  `keep_fights` from the SAVED config, so behind the autosave debounce it
   *  would re-point the archive using the value the user just switched away
   *  from — keeping fights on disk after they were switched off. */
  const setKeepFights = async (keep: boolean) => {
    await commit({ profile: { ...draft.profile, keep_fights: keep } });
    if (keep) {
      await run("fights", async () => {
        await api.profileApplyFightSetting();
        return null;
      });
      return;
    }
    const saved = status?.fights ?? 0;
    if (saved > 0) {
      const drop = await confirm({
        title: t("backup.dropFightsTitle"),
        detail: t("backup.dropFightsDetail", {
          count: saved,
          size: sizeOf(status?.fight_bytes ?? 0),
        }),
        action: t("backup.dropFightsAction"),
      });
      if (drop) {
        await run("fights", async () => {
          const gone = await api.profileDropFights();
          return t("backup.deletedFights", { count: gone });
        });
        return;
      }
    }
    await run("fights", async () => {
      await api.profileApplyFightSetting();
      return null;
    });
  };

  /** Open the one restore door, fetching the backup list on the way in so the
   *  dialog can offer every source at once. A folder that cannot be listed
   *  still opens the dialog — "from a file" works without it. */
  const openRestore = async () => {
    setRestoring(true);
    setError(null);
    setNote(null);
    if (savedDir && backups == null) {
      try {
        setBackupsFor(savedDir, await api.profileBackups());
      } catch (e) {
        setError(uiMsgFromError(t, e));
      }
    }
  };

  const restoreFrom = async (path: string | undefined, label: string) => {
    // A restore overwrites work with someone else's — the one destructive
    // thing this card does, so it asks (the house rule for a big change).
    // The safety snapshot taken behind it is worth saying out loud: it is
    // what makes saying yes recoverable.
    const ok = await confirm({
      title: t("backup.restoreConfirmTitle"),
      detail: t("backup.restoreConfirmDetail", { source: label }),
      action: t("backup.restoreAction"),
    });
    if (!ok) return;
    await run("restore", async () => {
      const report = await api.profileRestore(path);
      return restoreSummary(report, t);
    });
  };

  /** What the dialog picked. The file source has no path yet — it opens the
   *  picker first, and a cancelled picker simply does nothing. */
  const pickedRestore = async (
    path: string | undefined,
    label: string,
    kind: "latest" | "backup" | "file",
  ) => {
    setRestoring(false);
    if (kind === "file") {
      const chosen = await api.pickPath({
        defaultPath: dir || undefined,
        filters: [{ name: t("backup.savedWorkFilter"), extensions: ["zst", "json"] }],
      });
      if (typeof chosen !== "string") return;
      await restoreFrom(chosen, t("backup.sourcePickedFileMid"));
      return;
    }
    await restoreFrom(path, label);
  };

  /** There is ALWAYS a folder now: an empty setting
   *  resolves to the app's own data folder, so nothing here is ever "off" and
   *  no control has to be disabled for want of one. */
  const on = true;
  const badge =
    status?.ok === false ? (
      <StatusBadge label={t("backup.badgeUnreachable")} color="error" />
    ) : status?.incoming ? (
      <StatusBadge label={t("backup.badgeWorkWaiting")} color="warning" />
    ) : status ? (
      <StatusBadge label={t("backup.badgeReady")} color="success" />
    ) : undefined;

  return (
    <Card
      title={t("backup.title")}
      badge={badge}
      tip={
        <TipContent
          lead={t("backup.lead")}
          points={[t("backup.pointTravels"), t("backup.pointNotTravels")]}
        />
      }
    >
      <Stack spacing={CONTROLS.gap.toolbar}>
        <Group label={t("backup.groupWhere")} first />
        <FieldRow
          label={t("backup.folder")}
          fill
          tip={
            <TipContent
              points={[t("backup.folderPointSynced"), t("backup.folderPointMove")]}
              note={t("backup.folderNote")}
            />
          }
        >
          <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ width: "100%", minWidth: 0 }}>
            {/* The RESOLVED folder is what the placeholder shows when the
                field is empty, so the row never reads as "nowhere" — the same
                empty-means-auto idiom the install paths use. Committed on
                blur, not per keystroke: a typed path is offered a MOVE, and
                asking that of "D", then "D:", then "D:\\O"… would be unusable. */}
            <TextField
              value={pending ?? dir}
              placeholder={status?.dir || t("backup.ownFolder")}
              onChange={(e) => setPending(e.target.value)}
              onBlur={() => void commitFolder()}
              onKeyDown={(e) => {
                if (e.key === "Enter") void commitFolder();
              }}
              error={status?.ok === false}
              sx={{ flex: 1, minWidth: 0 }}
            />
            <Button onClick={browse}>{t("backup.browse")}</Button>
          </Stack>
        </FieldRow>

        {/* What the folder currently holds — the two questions a user
            actually has ("is my work getting there", "is there history to go
            back to"), because a path that is merely stored answers neither.

            EXACTLY TWO LINES, ALWAYS, once a folder is set. `profile_status`
            answers a beat after the page paints, and a block that was absent
            and then appeared — at two, three or four lines depending on what
            the folder happened to hold — moved the buttons under it every
            time. So the height is reserved rather
            than grown: both lines render while the answer is still in flight
            (as "Checking…"), each is `noWrap`, and the two SITUATIONAL facts
            that used to add lines of their own were moved rather than kept:

            - "newer work is waiting" is already the card's own `work waiting`
              badge, so the sentence was saying twice what the badge says once;
            - the fight counts belong beside the fights switch, which is where
              they now are.

            An unreachable folder replaces line one and blanks line two, so
            even the error case is the same two lines tall. */}
        {on && (
          <Box sx={{ pl: CONTROLS.pad.box, minWidth: 0 }}>
            {/* One row tall, so a long reason ellipses and the hover unrolls
                it — the same string, never a second one. */}
            <TruncatedText
              variant="hint"
              component="div"
              sx={status && !status.ok ? { color: "error.main" } : undefined}
              text={
                !status
                  ? t("backup.checking")
                  : !status.ok
                    ? uiMsg(t, status.detail) || t("backup.folderUnusable")
                    : status.sync_ms
                      ? t(
                          status.sync_machine
                            ? "backup.currentCopySavedBy"
                            : "backup.currentCopySaved",
                          { when: when(status.sync_ms, t), machine: status.sync_machine ?? "" },
                        )
                      : status.is_default
                        ? t("backup.thisPcOnly")
                        : t("backup.noWorkYet")
              }
            />
            {/* The second line always occupies its row even when it has
                nothing to say — a non-breaking space, so the block cannot
                change height between an ok folder and a broken one. */}
            <TruncatedText
              variant="hint"
              text={
                !status
                  ? "\u00a0"
                  : !status.ok
                    ? "\u00a0"
                    : status.backups > 0
                      ? t("backup.backupsKept", {
                          count: status.backups,
                          when: when(status.newest_backup_ms, t),
                        })
                      : t("backup.noBackupsYet")
              }
            />
          </Box>
        )}

        <Stack direction="row" sx={{ flexWrap: "wrap", gap: CONTROLS.gap.toolbar }}>
          {/* BusyButton: the word changes, the width does not,
              so the row does not jump while it works. */}
          <BusyButton
            busy={busy === "backup"}
            disabled={busy != null}
            label={t("backup.backUpNow")}
            busyLabel={t("backup.saving")}
            onClick={() =>
              run("backup", async () => {
                await api.profileBackup(true);
                return t("backup.savedNote");
              })
            }
          />
          {/* ONE restore door for all three sources.
              Never gated on the folder: a file from anywhere is exactly what
              is needed when the folder is gone. */}
          <BusyButton
            busy={busy === "restore"}
            disabled={busy != null}
            label={t("backup.restoreOpen")}
            busyLabel={t("backup.restoring")}
            onClick={() => void openRestore()}
          />
        </Stack>

        {note && (
          <Typography variant="hint" color="success">
            {note}
          </Typography>
        )}
        {error && (
          <Typography variant="hint" color="error">
            {error}
          </Typography>
        )}

        <Group label={t("backup.groupTravels")} />
        <FieldRow label={t("backup.saveMyWork")}>
          <Switch
            checked={draft.profile.auto_backup}
            onChange={(e) => set({ profile: { ...draft.profile, auto_backup: e.target.checked } })}
          />
        </FieldRow>

        <FieldRow
          label={t("backup.whenNewer")}
          tip={
            <TipContent
              points={[
                t("backup.whenNewerPointAsk"),
                t("backup.whenNewerPointAuto"),
                t("backup.whenNewerPointIgnore"),
              ]}
            />
          }
        >
          <Select
            // Through `asRestoreMode` because the config is hand-editable: a
            // typo there would otherwise leave the Select with no matching
            // item and render blank, hiding which mode is actually in force.
            value={asRestoreMode(draft.profile.auto_restore)}
            onChange={(e) =>
              set({
                profile: {
                  ...draft.profile,
                  auto_restore: asRestoreMode(e.target.value),
                },
              })
            }
          >
            {/* From the one list of modes, so a mode added there appears here
                rather than being silently unofferable. */}
            {RESTORE_MODES.map((mode) => (
              <MenuItem key={mode} value={mode}>
                {t(RESTORE_MODE_KEYS[mode])}
              </MenuItem>
            ))}
          </Select>
        </FieldRow>

        {/* The fight settings, with the switch that decides whether they are
            kept at all — the whole point of merging the old "Battle replays"
            card in here. Fights live in the backup folder with everything
            else now, so there is no "copy them over" step and no second path
            to show: they simply travel, like presets and builds do. */}
        <Group label={t("backup.groupFights")} />
        <FieldRow
          label={t("backup.keepFights")}
          tip={<TipContent note={t("backup.keepFightsNote")} />}
        >
          <Switch
            checked={draft.profile.keep_fights}
            onChange={(e) => void setKeepFights(e.target.checked)}
          />
        </FieldRow>

        {/* Older fights are dropped when a fight is SAVED or when the list is
            opened. These four commit on LEAVING the field rather than per
            keystroke: "500" passes through 5 and 50, and a fight saved while
            5 was the standing value would prune the archive to five. The
            autosave debounce usually outruns typing, but "usually" is not a
            guarantee worth an archive. */}
        <FieldRow label={t("backup.keepLast")} tip={t("backup.keepLastTip")}>
          <NumberField
            value={draft.recorder.max_fights}
            commitOnBlur
            unit={t("backup.keepLastUnit")}
            onChange={(raw) =>
              set({
                recorder: {
                  ...draft.recorder,
                  max_fights: Math.max(1, intOr(raw, DEFAULT_MAX_FIGHTS)),
                },
              })
            }
          />
        </FieldRow>

        {/* Arena battles under their own count, so an evening of arena
            cannot push the dungeon runs out. */}
        <FieldRow label={t("backup.keepLast")} tip={t("backup.keepLastArenaTip")}>
          <NumberField
            value={draft.recorder.max_arena_fights}
            commitOnBlur
            unit={t("backup.keepLastArenaUnit")}
            onChange={(raw) =>
              set({
                recorder: {
                  ...draft.recorder,
                  max_arena_fights: Math.max(1, intOr(raw, DEFAULT_MAX_ARENA_FIGHTS)),
                },
              })
            }
          />
        </FieldRow>

        {/* The count alone does not bound size — a long fight is megabytes and
            a short one kilobytes — so the disk budget is its own limit and
            whichever runs out first drops the oldest fights. */}
        <FieldRow label={t("backup.usingAtMost")} tip={t("backup.usingAtMostTip")}>
          {/* An EMPTIED field falls back to the shipped default, the same as
              the count above — not to 0, which is the explicit "no byte cap
              at all" answer and the opposite of what clearing a box means. A
              typed 0 still reaches it, because `Number("0") || d` only takes
              the fallback when the field parses to nothing. */}
          <NumberField
            value={draft.recorder.max_archive_mb}
            commitOnBlur
            unit="MB"
            onChange={(raw) =>
              set({
                recorder: {
                  ...draft.recorder,
                  max_archive_mb: intOr(raw, DEFAULT_MAX_ARCHIVE_MB),
                },
              })
            }
          />
        </FieldRow>

        {/* The Last used record forgets a piece or champion a sync no longer
            finds only after this many days, so a bad read cannot wipe it. */}
        <FieldRow label={t("backup.usageKeep")} tip={t("backup.usageKeepTip")}>
          <NumberField
            value={draft.recorder.usage_keep_days}
            commitOnBlur
            unit={t("backup.usageKeepUnit")}
            onChange={(raw) =>
              set({
                recorder: {
                  ...draft.recorder,
                  usage_keep_days: Math.max(1, intOr(raw, DEFAULT_USAGE_KEEP_DAYS)),
                },
              })
            }
          />
        </FieldRow>

        {/* The Routine page's log: what each step said is deleted after
            this many days (a year by default). */}
        <FieldRow label={t("backup.routineLogKeep")} tip={t("backup.routineLogKeepTip")}>
          <NumberField
            value={draft.recorder.routine_log_keep_days}
            commitOnBlur
            unit={t("backup.usageKeepUnit")}
            onChange={(raw) =>
              set({
                recorder: {
                  ...draft.recorder,
                  routine_log_keep_days: Math.max(1, intOr(raw, DEFAULT_ROUTINE_LOG_KEEP_DAYS)),
                },
              })
            }
          />
        </FieldRow>

        {/* The Farm page's History: a run and the gear it brought in are
            deleted after this many days. */}
        <FieldRow label={t("backup.farmHistoryKeep")} tip={t("backup.farmHistoryKeepTip")}>
          <NumberField
            value={draft.recorder.farm_history_keep_days}
            commitOnBlur
            unit={t("backup.usageKeepUnit")}
            onChange={(raw) =>
              set({
                recorder: {
                  ...draft.recorder,
                  farm_history_keep_days: Math.max(1, intOr(raw, DEFAULT_FARM_HISTORY_KEEP_DAYS)),
                },
              })
            }
          />
        </FieldRow>

        {/* What the archive actually holds — the one line that says whether
            the two limits above are anywhere near binding. Reserved like the
            folder readout, so it cannot move the rows under it. */}
        {on && (
          <Box sx={{ pl: CONTROLS.pad.box, minWidth: 0 }}>
            <TruncatedText
              variant="hint"
              text={
                !draft.profile.keep_fights
                  ? t("backup.untilClosed")
                  : !status
                    ? t("backup.checking")
                    : status.fights > 0
                      ? t("backup.fightsSaved", {
                          count: status.fights,
                          size: sizeOf(status.fight_bytes),
                        })
                      : t("backup.noFightsYet")
              }
            />
          </Box>
        )}
      </Stack>

      {restoring && (
        <RestoreDialog
          status={status}
          backups={backups}
          onClose={() => setRestoring(false)}
          onPick={(path, label, kind) => void pickedRestore(path, label, kind)}
        />
      )}
    </Card>
  );
}

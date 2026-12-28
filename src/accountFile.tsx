/**
 * An account as one zip: the export dialog, the import dialog, and the one
 * host that shows either (`accountfile.rs` writes and reads the file).
 *
 * The host stands at the app's root, not in the account menu: a file dropped
 * on any page opens the same import dialog the menu does.
 */
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import Box from "@mui/material/Box";
import Checkbox from "@mui/material/Checkbox";
import Divider from "@mui/material/Divider";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import {
  api,
  uiMsgFromError,
  type AccountExported,
  type AccountExportPreview,
  type AccountFilePeek,
} from "./api";
import {
  AppDialog,
  FieldRow,
  FloatingNote,
  markName,
  TruncatedText,
  whenStamp,
} from "./components";
import { useT, type TranslateFn } from "./i18n";
import { grouped, sizeOf } from "./i18n/locale";
import { FLOATING_NOTE_MS } from "./motion";
import { useApp } from "./state";
import { CONTROLS, TABULAR } from "./theme";

type Request =
  | { kind: "export"; accountId: string; name: string }
  | { kind: "import"; nth: number; path: string; file: AccountFilePeek }
  | { kind: "error"; text: string };

let request: Request | null = null;
let imports = 0;
const listeners = new Set<() => void>();
function show(next: Request | null) {
  request = next;
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function openAccountExport(accountId: string, name: string) {
  show({ kind: "export", accountId, name });
}

/** Reads the file and asks before anything is imported; rejects with the
 *  reason when it is no account file this app can take. */
export async function openAccountImport(path: string): Promise<void> {
  const file = await api.accountFileRead(path);
  show({ kind: "import", nth: ++imports, path, file });
}

/** The account menu's Import: pick a file, then the same dialog a drop opens. */
export async function pickAccountImport(t: TranslateFn): Promise<void> {
  try {
    const path = await api.pickPath({
      filters: [{ name: t("accountFile.kind"), extensions: ["zip"] }],
    });
    if (typeof path === "string") await openAccountImport(path);
  } catch (e) {
    show({ kind: "error", text: uiMsgFromError(t, e) });
  }
}

/** Opens the folder an imported account's logs and battles are in. */
export async function showAccountFiles(t: TranslateFn, accountId: string): Promise<void> {
  try {
    await api.accountFilesShow(accountId);
  } catch (e) {
    show({ kind: "error", text: uiMsgFromError(t, e) });
  }
}

export function AccountFileHost() {
  const now = useSyncExternalStore(subscribe, () => request);
  useEffect(() => {
    if (now?.kind !== "error") return;
    const timer = setTimeout(() => show(null), FLOATING_NOTE_MS);
    return () => clearTimeout(timer);
  }, [now]);
  if (now == null) return null;
  // Only what THIS dialog asked: another file may have been dropped while its
  // import ran, and its dialog stands there now.
  const close = () => {
    if (request === now) show(null);
  };
  if (now.kind === "error") return <FloatingNote text={now.text} tone="error" />;
  if (now.kind === "export")
    return (
      <ExportDialog key={now.accountId} accountId={now.accountId} name={now.name} onClose={close} />
    );
  // Another file dropped while the dialog stands: its own name, not the last one's.
  return <ImportDialog key={now.nth} path={now.path} file={now.file} onClose={close} />;
}

function Head(props: { children: ReactNode }) {
  return (
    <Box>
      <Typography variant="label" sx={{ color: "text.secondary" }}>
        {props.children}
      </Typography>
      <Divider sx={{ mt: CONTROLS.pad.tight }} />
    </Box>
  );
}

/** One part of the file: whether it goes in, what it is, what it weighs. */
function Part(props: {
  label: string;
  detail: string;
  /** Empty while the app still measures; the row keeps its place. */
  size: string;
  on: boolean;
  /** Always in the file: ticked, and not to be changed. */
  fixed?: boolean;
  disabled?: boolean;
  onChange?: (on: boolean) => void;
}) {
  return (
    <Stack
      component="label"
      direction="row"
      spacing={CONTROLS.gap.wrap}
      sx={{
        alignItems: "center",
        minWidth: 0,
        cursor: props.fixed || props.disabled ? "default" : "pointer",
      }}
    >
      <Checkbox
        checked={props.on}
        disabled={props.fixed || props.disabled}
        onChange={(e) => props.onChange?.(e.target.checked)}
        slotProps={{ input: { "aria-label": props.label } }}
      />
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="body" component="p">
          {props.label}
        </Typography>
        <TruncatedText
          variant="hint"
          component="div"
          text={props.detail}
          sx={{ color: "text.secondary" }}
        />
      </Box>
      <Typography
        variant="hint"
        sx={{ ...TABULAR, color: "text.secondary", flexShrink: 0, whiteSpace: "nowrap" }}
      >
        {props.size}
      </Typography>
    </Stack>
  );
}

function ErrorLine(props: { text: string | null }) {
  return props.text ? (
    <Typography variant="hint" role="alert" sx={{ color: "error.main" }}>
      {props.text}
    </Typography>
  ) : null;
}

function ExportDialog(props: { accountId: string; name: string; onClose: () => void }) {
  const { accountId, name, onClose } = props;
  const t = useT();
  const [sizes, setSizes] = useState<AccountExportPreview | null>(null);
  const [arena, setArena] = useState(true);
  const [logs, setLogs] = useState(true);
  const [fights, setFights] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<AccountExported | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .accountExportPreview(accountId)
      .then((s) => alive && setSizes(s))
      .catch((e) => alive && setError(uiMsgFromError(t, e)));
    return () => {
      alive = false;
    };
  }, [accountId, t]);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      setDone(await api.accountExport(accountId, { arena, logs, fights }, note));
    } catch (e) {
      setError(uiMsgFromError(t, e));
    } finally {
      setBusy(false);
    }
  };

  if (done)
    return (
      <AppDialog
        open
        onClose={onClose}
        size="form"
        title={t("accountFile.doneTitle")}
        lead={t("accountFile.doneLead")}
        cancel={{ label: t("accountFile.close") }}
        action={{
          label: t("accountFile.showInFolder"),
          autoFocus: true,
          onClick: () => {
            api
              .exportShow(done.name)
              .then(onClose)
              .catch((e) => setError(uiMsgFromError(t, e)));
          },
        }}
      >
        <Stack spacing={CONTROLS.gap.wrap}>
          <TruncatedText variant="body" component="p" text={done.name} />
          <Typography variant="hint" sx={{ color: "text.secondary" }}>
            {t("accountFile.doneWhere", { size: sizeOf(done.bytes) })}
          </Typography>
          <ErrorLine text={error} />
        </Stack>
      </AppDialog>
    );

  const total =
    sizes &&
    sizes.account_bytes +
      (arena ? sizes.arena_bytes : 0) +
      (logs ? sizes.log_bytes : 0) +
      (fights ? sizes.fight_bytes : 0);
  const about = (bytes: number | undefined) => (bytes == null ? "" : `≈ ${sizeOf(bytes)}`);
  return (
    <AppDialog
      open
      onClose={onClose}
      size="form"
      keepOpen={busy}
      title={t("accountFile.exportTitle", { account: markName(name) })}
      lead={t("accountFile.exportLead")}
      footerHint={total == null ? undefined : about(total)}
      cancel={{ disabled: busy }}
      action={{
        label: t(busy ? "accountFile.exporting" : "accountFile.export"),
        disabled: busy,
        onClick: () => void run(),
      }}
    >
      <Stack spacing={CONTROLS.gap.toolbar}>
        <Head>{t("accountFile.inFile")}</Head>
        <Part
          fixed
          on
          label={t("accountFile.account")}
          detail={t("accountFile.accountDetail")}
          size={about(sizes?.account_bytes)}
        />
        <Part
          fixed
          on
          label={t("accountFile.settings")}
          detail={t("accountFile.settingsDetail")}
          size=""
        />
        <Part
          on={arena}
          disabled={busy}
          onChange={setArena}
          label={t("accountFile.arena")}
          detail={t("accountFile.arenaDetail")}
          size={about(sizes?.arena_bytes)}
        />
        <Part
          on={logs}
          disabled={busy}
          onChange={setLogs}
          label={t("accountFile.logs")}
          detail={t("accountFile.logsDetail")}
          size={about(sizes?.log_bytes)}
        />
        <Part
          on={fights}
          disabled={busy || sizes?.fights === 0}
          onChange={setFights}
          label={t("accountFile.battles")}
          detail={t("accountFile.battlesDetail", { count: sizes?.fights ?? 0 })}
          size={about(sizes?.fight_bytes)}
        />
        <Head>{t("accountFile.neverInFile")}</Head>
        <Typography variant="hint" sx={{ color: "text.secondary" }}>
          {t("accountFile.neverDetail")}
        </Typography>
        <Head>{t("accountFile.note")}</Head>
        <TextField
          multiline
          minRows={2}
          maxRows={6}
          fullWidth
          disabled={busy}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t("accountFile.notePlaceholder")}
          slotProps={{ htmlInput: { "aria-label": t("accountFile.note"), maxLength: 2000 } }}
        />
        <ErrorLine text={error} />
      </Stack>
    </AppDialog>
  );
}

function Fact(props: { label: string; children: string }) {
  return (
    <FieldRow label={props.label}>
      <TruncatedText variant="body" text={props.children} />
    </FieldRow>
  );
}

function ImportDialog(props: { path: string; file: AccountFilePeek; onClose: () => void }) {
  const { path, file, onClose } = props;
  const t = useT();
  const { reloadStore, setViewAccount } = useApp();
  const inGame = file.label ?? t("account.unnamed");
  const [name, setName] = useState(file.imported_as ?? file.label ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const again = file.imported_as != null;

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const id = await api.accountImport(path, name);
      await reloadStore();
      setViewAccount(id);
      onClose();
    } catch (e) {
      setError(uiMsgFromError(t, e));
      setBusy(false);
    }
  };

  const also = [
    file.arena ? t("accountFile.arena") : null,
    file.logs > 0 ? t("accountFile.logs") : null,
    file.fights > 0 ? t("accountFile.battlesCount", { count: file.fights }) : null,
  ].filter((s) => s != null);
  return (
    <AppDialog
      open
      onClose={onClose}
      size="form"
      keepOpen={busy}
      title={t(again ? "accountFile.againTitle" : "accountFile.importTitle")}
      lead={t(again ? "accountFile.againLead" : "accountFile.importLead")}
      cancel={{ disabled: busy }}
      action={{
        label: t(
          busy
            ? "accountFile.importing"
            : again
              ? "accountFile.replace"
              : "accountFile.importAction",
        ),
        destructive: again,
        disabled: busy || name.trim() === "",
        onClick: () => void run(),
      }}
    >
      <Stack spacing={CONTROLS.gap.toolbar}>
        <FieldRow label={t("accountFile.nameHere")} fill>
          <TextField
            fullWidth
            disabled={busy}
            value={name}
            onChange={(e) => setName(e.target.value)}
            slotProps={{ htmlInput: { "aria-label": t("accountFile.nameHere"), maxLength: 60 } }}
          />
        </FieldRow>
        <Head>{t("accountFile.inFile")}</Head>
        <Fact label={t("accountFile.inGameName")}>{inGame}</Fact>
        <Fact label={t("accountFile.exported")}>
          {t("accountFile.exportedWhen", {
            when: whenStamp(t, file.written_ms),
            version: file.app_version,
          })}
        </Fact>
        <Fact label={t("accountFile.account")}>
          {t("accountFile.counts", {
            champions: grouped(file.champions),
            pieces: grouped(file.pieces),
            teams: grouped(file.teams),
          })}
        </Fact>
        <Fact label={t("accountFile.optimizer")}>
          {t(file.auto_finish ? "accountFile.optimizerFinish" : "accountFile.optimizerNoFinish", {
            seconds: file.converge_seconds,
            cores: file.optimizer_cores,
            all: file.cpu_cores,
          })}
        </Fact>
        {file.cpu !== "" && <Fact label={t("accountFile.cpu")}>{file.cpu}</Fact>}
        {also.length > 0 && <Fact label={t("accountFile.also")}>{also.join(", ")}</Fact>}
        {file.note !== "" && (
          <>
            <Head>{t("accountFile.theirNote")}</Head>
            <Typography variant="body" sx={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
              {file.note}
            </Typography>
          </>
        )}
        <Typography variant="hint" sx={{ color: "text.secondary" }}>
          {t("accountFile.importNote")}
        </Typography>
        <ErrorLine text={error} />
      </Stack>
    </AppDialog>
  );
}

/**
 * Starting an account's game beside the ones that run (the account menu,
 * docs/several-games.md): the question before the first start on this PC, the
 * start itself, and the dialog that says what it is doing. The backend starts
 * the game (`account_start.rs`) and tells its steps, so a start from Home that
 * needs Plarium Play shows the same dialog.
 */
import Button from "@mui/material/Button";
import CircularProgress from "@mui/material/CircularProgress";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useEffect, useState } from "react";
import {
  ACCOUNT_START_EVENT,
  api,
  listenHere,
  type AccountStartProgress,
  type AccountStarted,
} from "./api";
import { AppDialog, hoverMarks, useConfirm } from "./components";
import { useT, type TranslateFn } from "./i18n";
import { markName } from "./nameMark";
import { localValue } from "./storage";
import { CONTROLS } from "./theme";

/** Whether the user has agreed once to Plarium Play being closed. */
const asked = localValue("machine", "ruestmeister.accountStartAsked");

/** What came of a start, for the account that was wanted. */
export type StartResult =
  /** Its game is open. */
  | { kind: "open"; accountId: string }
  /** Another account's game came up. */
  | { kind: "other"; accountId: string; name: string | null }
  /** The game is open, but nobody has logged in yet. */
  | { kind: "noLogin" }
  /** The user gave it up. */
  | { kind: "stopped" };

export function startResult(wanted: string | null, got: AccountStarted | null): StartResult {
  if (!got) return { kind: "stopped" };
  if (got.account_id == null) return { kind: "noLogin" };
  return wanted == null || got.account_id === wanted
    ? { kind: "open", accountId: got.account_id }
    : { kind: "other", accountId: got.account_id, name: got.name };
}

/** Asks before the first start on this PC. False: not now. */
export function useAskStart(): () => Promise<boolean> {
  const t = useT();
  const confirm = useConfirm();
  return async () => {
    if (asked.get() != null) return true;
    const ok = await confirm({
      title: t("account.startAskTitle"),
      detail: t("account.startAskDetail"),
      action: t("account.startAskAction"),
    });
    if (ok) asked.set("1");
    return ok;
  };
}

/** What the running start of this window is doing, null while none runs. */
export function useStartProgress(): AccountStartProgress | null {
  const [now, setNow] = useState<AccountStartProgress | null>(null);
  useEffect(() => {
    const un = listenHere<AccountStartProgress | null>(ACCOUNT_START_EVENT, (e) =>
      setNow(e.payload),
    );
    return () => void un.then((f) => f());
  }, []);
  return now;
}

function stepText(t: TranslateFn, now: AccountStartProgress, name: string | null): string {
  switch (now.step) {
    case "launcher":
      return t("account.startLauncher");
    case "pick":
      return name ? t("account.startPick", { account: markName(name) }) : t("account.startPickAny");
    case "game":
      return t("account.startGame");
    case "login":
      return t("account.startLogin");
  }
}

/** What a start has to say at its end: its title and one sentence. */
export type StartNote = { title: string; text: string };

export function StartNoteDialog({ note, onClose }: { note: StartNote; onClose: () => void }) {
  const t = useT();
  return (
    <AppDialog
      open
      onClose={onClose}
      title={note.title}
      cancel={false}
      action={{ label: t("common.close"), onClick: onClose, autoFocus: true }}
    >
      <Typography variant="body">{hoverMarks(note.text)}</Typography>
    </AppDialog>
  );
}

/** Says what the start is doing. It can be hidden, and comes back when the
 *  user has to do something. */
export function AccountStartDialog({
  now,
  name,
}: {
  now: AccountStartProgress | null;
  name: string | null;
}) {
  const t = useT();
  // Hidden for the steps that need nothing from the user, or for one that does.
  const need = now == null ? null : now.step === "pick" ? "user" : "wait";
  const [hidden, setHidden] = useState<"user" | "wait" | null>(null);
  // The next start shows itself again.
  if (need == null && hidden != null) setHidden(null);
  const [stopping, setStopping] = useState(false);
  if (need !== "user" && stopping) setStopping(false);
  if (now == null || need == null || hidden === need) return null;
  return (
    <AppDialog
      open
      onClose={() => setHidden(need)}
      title={name ? t("account.startingTitle", { account: name }) : t("account.startingAny")}
      cancel={{ label: t("account.startHide") }}
      secondaryActions={
        need === "user" && (
          <Button
            disabled={stopping}
            onClick={() => {
              setStopping(true);
              void api.accountStartCancel();
            }}
          >
            {t("account.startStop")}
          </Button>
        )
      }
    >
      <Stack direction="row" spacing={CONTROLS.gap.section} sx={{ alignItems: "center" }}>
        <CircularProgress size={20} sx={{ flex: "0 0 auto" }} />
        <Typography variant="body" role="status">
          {hoverMarks(stepText(t, now, name))}
        </Typography>
      </Stack>
    </AppDialog>
  );
}

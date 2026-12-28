/**
 * Dropping a file on the window, from any screen.
 *
 * # Why this is one place and not per-page
 *
 * The file the user drops is not implied by where they dropped it: a saved
 * backup dropped on the Champions page is still a saved backup. So the window
 * accepts a drop ANYWHERE, one listener answers it, and what happens next is
 * decided by what the file turns out to BE.
 *
 * # Identify, then interpret
 *
 * The two steps stay apart on purpose, and the split is what makes this
 * extensible:
 *
 * 1. **Identify** — `api.identifyDrop()` reads only the file's envelope (the
 *    `kind`/`format` header every file this app writes carries) and reports
 *    what it claims to be. It never parses the body, so a 100 MB file that is
 *    not ours costs one small read.
 * 2. **Interpret** — the handler registered for that `kind` takes over. It is
 *    the only code that knows the shape.
 *
 * Adding a droppable file type is therefore: give the written file a `kind`,
 * add one entry to `HANDLERS`. Nothing here changes, and no existing handler
 * is touched.
 *
 * # What the user sees
 *
 * A file we recognise is never applied on sight — a drop is easy to do by
 * accident, and these are destructive. Recognition produces the same
 * confirmation the equivalent button would ask, so the drop is a shortcut to
 * an action, never a way around its question. A file we do not recognise is
 * named as such and nothing happens.
 */
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";

import {
  ACCOUNT_FILE_KIND,
  api,
  type DroppedFile,
  TEAM_FILE_KIND,
  PROFILE_BUNDLE_KIND,
} from "./api";
import { AccountFileHost, openAccountImport } from "./accountFile";
import { useApp } from "./state";
import { importTeamFile } from "./teamFile";
import { peekAccount, saveTeamsFromOutside } from "./optimizer/useAccount";
import { champIndex, defaultSettingsFor } from "./optimizer/model";
import { DropOverlay, FloatingNote, useConfirm, markName } from "./components";
import { FLOATING_NOTE_MS } from "./motion";
import { restoreSummary } from "./pages/backupCard";
import { uiMsg, uiMsgFromError } from "./api";
import { useT, type TranslateFn } from "./i18n";

/** What a handler needs in order to do its job and report back. */
type DropContext = {
  file: DroppedFile;
  confirm: ReturnType<typeof useConfirm>;
  /** A handler lives at module scope and cannot call a hook, so the
   *  translate function is handed to it like `confirm` already is. */
  t: TranslateFn;
  /** After a kind that writes over the store (`useApp`). */
  reloadStore: () => Promise<void>;
  /** The tasks document and its writer, for kinds that ADD to the user's own
   *  work rather than restore over it — handed in for the same reason `t` is.
   *  Reading it here, at drop time, is what keeps a handler from writing over
   *  a doc that moved on while the window sat idle. */
};

/** What one recognised file kind does when dropped: `apply` performs it and
 *  returns the line shown afterwards. Returning null means the user declined,
 *  and nothing is said. */
type DropHandler = {
  apply: (ctx: DropContext) => Promise<string | null>;
};

/**
 * Every file kind the window accepts, by the `kind` its envelope carries.
 *
 * THE dispatch table — the whole extension point. A kind absent from here is
 * reported to the user as unrecognised rather than guessed at.
 */
const HANDLERS: Record<string, DropHandler> = {
  [PROFILE_BUNDLE_KIND]: {
    apply: async ({ file, confirm, t, reloadStore }) => {
      // The same question the Backup card asks, for the same reason: this
      // overwrites what is on this PC with what is in the file. A drop is a
      // shortcut to the action, never a way around its confirmation.
      const ok = await confirm({
        title: t("drop.restoreTitle"),
        detail: t("drop.restoreDetail", { name: file.name }),
        action: t("drop.restoreAction"),
      });
      if (!ok) return null;
      const report = await api.profileRestore(file.path);
      await reloadStore();
      return restoreSummary(report, t);
    },
  },
  // Someone's account. Its own dialog says what is in the file and asks.
  [ACCOUNT_FILE_KIND]: {
    apply: async ({ file }) => {
      await openAccountImport(file.path);
      return null;
    },
  },
  // A shared team. Unlike a bundle this ADDS — nothing of the user's own is
  // touched — so the question it asks is "add this?", not "overwrite?". It is
  // still asked, because a drop is easy to do by accident and silently
  // growing someone's teams is not a thing to do unannounced.
  [TEAM_FILE_KIND]: {
    apply: async ({ file, confirm, t }) => {
      // There is nowhere to put it before the first sync — teams are stored
      // per account. Said BEFORE the question rather than as a failure after
      // it, so the user is not asked to confirm something that cannot happen.
      const data = peekAccount();
      if (!data) throw new Error(t("teams.needSync"));
      const ok = await confirm({
        title: t("drop.teamTitle"),
        // name-mark-allow: a file name
        detail: t("drop.teamDetail", { name: file.name }),
        action: t("drop.teamAction"),
      });
      if (!ok) return null;
      const champById = champIndex(data.champions);
      // Read with this account's defaults, as the Teams page's Import reads it.
      const config = await api.getConfig().catch(() => null);
      const added = await importTeamFile(
        file.path,
        data.accountId,
        data.teams,
        data.champions,
        champById,
        defaultSettingsFor(config),
      );
      saveTeamsFromOutside(added.teams);
      return t("teams.imported", { name: markName(added.team.name) });
    },
  },
};

/** Hosts the window-wide drop target. Mount once, at the root. */
export function DropZone({ children }: { children: ReactNode }) {
  const t = useT();
  const confirm = useConfirm();
  const { reloadStore } = useApp();
  /** The app state a handler reads, through a ref rather than the closure.
   *
   *  Two reasons, and both bite. The doc and the account arrive
   *  ASYNCHRONOUSLY, well after this mounts, so a handler holding the value
   *  captured when the drop listener was installed would see the app as it
   *  was at startup — no account, an empty doc — and refuse or overwrite on
   *  that basis. And the context value is a fresh object on every render, so
   *  depending on it directly would tear down and reinstall the webview's
   *  drag subscription continuously.
   *
   *  Written after every commit, read only when a drop actually lands, which
   *  is always after all of them. */
  const [over, setOver] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** One drop at a time: a restore is destructive and two overlapping ones
   *  would race over the same store. A drop arriving mid-restore is ignored
   *  rather than queued — the user can drop it again. */
  const busyRef = useRef(false);

  /** Stable, so the note's own dismiss timer counts down once rather than
   *  being re-armed by every re-render of this component — a second drag
   *  hovering the window would otherwise keep the previous note up for good. */
  const clearSaid = useCallback(() => {
    setNote(null);
    setError(null);
  }, []);

  const handle = useCallback(
    async (paths: string[]) => {
      // The overlay comes down FIRST, before any reason to give up on the
      // drop: no `leave` event follows a `drop`, so an early return that
      // skipped this would leave the whole window dimmed for the rest of the
      // session with nothing able to clear it.
      setOver(false);
      if (busyRef.current) return;
      // One file per drop. Several at once would each need their own
      // confirmation, and a queue of destructive questions is not something to
      // put in front of someone who dropped a folder by mistake.
      const [path] = paths;
      if (!path) return;

      busyRef.current = true;
      setError(null);
      setNote(null);
      try {
        const file = await api.identifyDrop(path);
        const handler = file.kind ? HANDLERS[file.kind] : undefined;
        if (!handler) {
          // Named, not swallowed: the user did something deliberate and is
          // owed an answer. `detail` carries the backend's reason when it has
          // one ("This is not a file this app can open.").
          setError(
            // name-mark-allow: a file name
            file.detail ? uiMsg(t, file.detail) : t("drop.unrecognised", { name: file.name }),
          );
          return;
        }
        const said = await handler.apply({ file, confirm, t, reloadStore });
        if (said) setNote(said);
      } catch (e) {
        // `uiMsgFromError`, not `String(e)`: `profile_restore` rejects with a
        // SERIALIZED UiMsg so its reason can be translated, and stringifying
        // that puts raw json on screen. Anything else passes through.
        setError(uiMsgFromError(t, e));
      } finally {
        busyRef.current = false;
      }
    },
    [confirm, reloadStore, t],
  );

  useEffect(() => {
    // `onDragDropEvent` returns a promise for the unlisten fn, so the cleanup
    // has to await it — and must still unlisten if the effect tore down while
    // the subscription was in flight.
    let alive = true;
    let stop: (() => void) | undefined;
    // Wrapped in `Promise.resolve().then(...)` rather than called directly,
    // because `getCurrentWebview()` reads `window.__TAURI_INTERNALS__` and so
    // throws SYNCHRONOUSLY when there is no Tauri runtime — a bare call would
    // throw straight out of the effect, past the `.catch` below, and take the
    // whole app down instead of merely leaving it without a drop target.
    void Promise.resolve()
      .then(() =>
        getCurrentWebview().onDragDropEvent((event) => {
          if (event.payload.type === "enter" || event.payload.type === "over") {
            setOver(true);
          } else if (event.payload.type === "drop") {
            void handle(event.payload.paths);
          } else {
            setOver(false);
          }
        }),
      )
      .then((un) => {
        if (alive) stop = un;
        else un();
      })
      // A window that cannot subscribe (a plain browser, the dev server opened
      // outside the app) simply has no drop target; everything else works.
      .catch(() => {});
    return () => {
      alive = false;
      stop?.();
    };
  }, [handle]);

  return (
    <>
      {children}
      {over && <DropOverlay label={t("drop.openDropped")} />}
      <AccountFileHost />
      <DropResult note={note} error={error} onClose={clearSaid} />
    </>
  );
}

/** What the drop had to say, once. Rendered apart from the overlay so a
 *  message outlives the drag that produced it. */
function DropResult(props: { note: string | null; error: string | null; onClose: () => void }) {
  const { note, error, onClose } = props;
  useEffect(() => {
    if (!note && !error) return;
    const t = setTimeout(onClose, FLOATING_NOTE_MS);
    return () => clearTimeout(t);
  }, [note, error, onClose]);

  if (!note && !error) return null;
  return <FloatingNote text={error ?? note ?? ""} tone={error ? "error" : "ok"} />;
}

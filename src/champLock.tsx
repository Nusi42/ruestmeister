/**
 * The champion menu's in-game lock: one row that locks the champions it is
 * opened on, or unlocks them when every one is locked already. It acts in
 * the game (`api.setHeroLocks`), so it is dead while the game is not
 * connected or shows another account; afterwards a sync brings the new
 * lock into the app.
 */
import { useState, type ReactNode } from "react";
import Snackbar from "@mui/material/Snackbar";
import { api } from "./api";
import { uiMsgFromError } from "./appMessages";
import { Explainer, MenuRow } from "./components";
import { useT } from "./i18n";
import { useAccount } from "./optimizer/useAccount";
import { useApp } from "./state";
import { MenuIcon } from "./menuIcons";

export function useHeroLock(): {
  rows: (ids: readonly number[], close: () => void) => ReactNode[];
  /** The note a lock leaves when it fails: render it once, beside the menu. */
  note: ReactNode;
} {
  const t = useT();
  const { data } = useAccount({ fetch: false });
  const { online, account, sync } = useApp();
  const [note, setNote] = useState<string | null>(null);

  const rows = (ids: readonly number[], close: () => void): ReactNode[] => {
    if (!data || ids.length === 0) return [];
    const byId = new Map(data.champions.map((c) => [c.id, c]));
    const allLocked = ids.every((id) => byId.get(id)?.locked);
    const why = !online
      ? t("backend.gameNotRunning")
      : account?.social_id !== data.accountId
        ? t("account.syncOtherAccount")
        : null;
    const lock = !allLocked;
    return [
      <Explainer key="game-lock" wrap tip={why}>
        <MenuRow
          icon={lock ? <MenuIcon of="lockInGame" /> : <MenuIcon of="unlockInGame" />}
          label={t(lock ? "champMenu.lock" : "champMenu.unlock")}
          detail={t(lock ? "champMenu.lockDetail" : "champMenu.unlockDetail")}
          disabled={why != null}
          onClick={() => {
            close();
            void api
              .setHeroLocks(data.accountId, [...ids], lock)
              .then((missed) => {
                if (missed.length > 0) setNote(t("champMenu.lockMissed", { count: missed.length }));
              })
              .catch((e: unknown) =>
                setNote(t("champMenu.lockFailed", { error: uiMsgFromError(t, e) })),
              )
              .finally(() => void sync());
          }}
        />
      </Explainer>,
    ];
  };

  return {
    rows,
    note: (
      <Snackbar
        open={note != null}
        autoHideDuration={6000}
        onClose={() => setNote(null)}
        message={note}
      />
    ),
  };
}

/**
 * A NEWER VERSION OF THE APP: asked for at the start and every few hours
 * (Settings switches it off), offered on Home and in the header, installed
 * when the user says so and never while the app is doing something.
 *
 * One store for the whole app, so Home, the header, Settings and the agent
 * tools tell one story. The backend (`src-tauri/src/updates.rs`) asks, fetches
 * and installs; this file decides when.
 */
import { useEffect, useSyncExternalStore } from "react";
import { listen } from "@tauri-apps/api/event";
import Button from "@mui/material/Button";
import LinearProgress from "@mui/material/LinearProgress";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { api, changesGame, UPDATE_PROGRESS_EVENT, uiMsgFromError, type UpdateInfo } from "./api";
import { historyFor } from "./aboutDialog";
import { APP_NAME, Card, DocLines, hoverMarks } from "./components";
import { useFarmRun } from "./farm/run";
import { useI18n, useT } from "./i18n";
import { queueSession, searchWatch, useQueueSelect } from "./optimizer/queue";
import { useDrive } from "./planDrive";
import { useRoutine } from "./routineRun";
import { useApp, useBattleRun } from "./state";
import { CONTROLS } from "./theme";
import { HOUR_MS } from "./timeUnits";
import { useAppVersion } from "./uiSession";
import { isMainWindow } from "./windowRole";

const CHECK_EVERY_MS = 6 * HOUR_MS;
/** How often a wait for the app to finish what it does looks again. */
const WAIT_LOOK_MS = 1_000;
/** How long the game's automatic start waits for the first check, and then
 *  for the answer to the version it found: nobody may be at the PC. */
const FIRST_CHECK_MS = 10_000;
const ANSWER_MS = 60_000;

export type UpdateState = {
  /** The newer version there is. */
  offer: UpdateInfo | null;
  /** `loading` fetches it, `ready` holds it, `installing` closes the app. */
  phase: "idle" | "loading" | "ready" | "installing";
  percent: number;
  /** The user said install: it happens once it is fetched and nothing runs. */
  wanted: boolean;
  /** "Later" was said for this version: quiet until the next start. */
  later: string | null;
  /** A check the user asked for is under way, and when the last one answered. */
  checking: boolean;
  checkedMs: number | null;
  /** The first check has answered, failed or taken too long. */
  tried: boolean;
  /** The offer was left unanswered for `ANSWER_MS`. */
  ignored: boolean;
  /** The backend's rejection, worded where it is shown. */
  error: unknown;
};

const NONE: UpdateState = {
  offer: null,
  phase: "idle",
  percent: 0,
  wanted: false,
  later: null,
  checking: false,
  checkedMs: null,
  tried: false,
  ignored: false,
  error: null,
};
let state = NONE;
const listeners = new Set<() => void>();
function set(patch: Partial<UpdateState>) {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const updateNow = (): UpdateState => state;
export const useUpdate = (): UpdateState => useSyncExternalStore(subscribe, updateNow);

/** Asks for a newer version. `asked`: the user did, so a failure is said. */
export async function checkForUpdate(asked: boolean): Promise<UpdateInfo | null> {
  // One that is being fetched or installed is the answer already.
  if (state.phase !== "idle") return state.offer;
  set({ checking: asked, error: null });
  try {
    const offer = await api.updateCheck();
    // Asked for again: it is shown, whatever was said about it before.
    set({
      offer,
      checkedMs: Date.now(),
      checking: false,
      tried: true,
      ...(asked && { later: null }),
    });
    return offer;
  } catch (error) {
    set({ checking: false, tried: true, ...(asked && { error }) });
    if (asked) throw error;
    return null;
  }
}

/** Installs the offered version: fetched at once, installed when nothing of
 *  the app's runs (`UpdateKeeper`). */
export async function installUpdate(): Promise<void> {
  if (!state.offer || state.phase === "installing") return;
  set({ wanted: true, error: null });
  if (state.phase !== "idle") return;
  set({ phase: "loading", percent: 0 });
  try {
    await api.updateDownload();
    set({ phase: "ready" });
  } catch (error) {
    set({ phase: "idle", wanted: false, error });
  }
}

/** Takes the install back while it still waits. */
export const cancelInstall = () => {
  if (state.phase !== "installing") set({ wanted: false });
};
export const updateLater = () => set({ later: state.offer?.version ?? null, wanted: false });

async function installNow() {
  set({ phase: "installing" });
  try {
    // The app closes here; it answers only where that failed.
    await api.updateInstall();
  } catch (error) {
    set({ phase: "ready", wanted: false, error });
  }
}

/** Whether a run, a drive or a search of the app's is going on. */
function useWorking(): boolean {
  const { battleRun } = useBattleRun();
  const routine = useRoutine().run;
  const farm = useFarmRun().run;
  const drive = useDrive();
  const searches = useQueueSelect(() => queueSession.running || searchWatch.live);
  return (
    (battleRun != null && !battleRun.done) ||
    (routine != null && !routine.done) ||
    (farm != null && !farm.done) ||
    drive.mode !== "off" ||
    searches
  );
}

/** Tells the app whether this window plays: then it keeps its game, and
 *  closing it only hides it (Rust `account_windows.rs`). Mounted once, inside
 *  the run providers. */
export function BusyKeeper() {
  const working = useWorking();
  const waits = useRoutine().later != null;
  const busy = working || waits;
  useEffect(() => {
    void api.windowBusy(busy).catch(console.warn);
  }, [busy]);
  return null;
}

/** Asks on its own, and installs what is wanted once nothing runs. Mounted
 *  once, inside the run providers. */
export function UpdateKeeper() {
  const { config } = useApp();
  const { phase, wanted } = useUpdate();
  const working = useWorking();
  const asks = config?.updates.check === true && isMainWindow();
  useEffect(() => {
    if (!asks) return;
    void checkForUpdate(false);
    const timer = setInterval(() => void checkForUpdate(false), CHECK_EVERY_MS);
    return () => clearInterval(timer);
  }, [asks]);
  useEffect(() => {
    const un = listen<number>(UPDATE_PROGRESS_EVENT, (e) => set({ percent: e.payload }));
    return () => void un.then((f) => f());
  }, []);
  const due = wanted && phase === "ready" && !working;
  useEffect(() => {
    if (!due) return;
    let over = false;
    const look = async () => {
      // A gear change, a sale or a level-up has no run of its own.
      if (changesGame() || (await api.otherWindowsBusy().catch(() => false)) || over) return;
      over = true;
      clearInterval(timer);
      void installNow();
    };
    const timer = setInterval(() => void look(), WAIT_LOOK_MS);
    void look();
    return () => {
      over = true;
      clearInterval(timer);
    };
  }, [due]);
  return null;
}

/** The version to offer on its own: not one skipped, nor one put off. */
export function useOffer(): UpdateInfo | null {
  const { config } = useApp();
  const { offer, later } = useUpdate();
  if (!offer || offer.version === later || offer.version === config?.updates.skipped) return null;
  return offer;
}

/** Whether the game's automatic start waits for the update: an install closes
 *  the app, and the next version finds the game open and has to close it to
 *  renew the game connection. */
export function useUpdateBeforeGame(): boolean {
  const { config } = useApp();
  const { tried, ignored, wanted, phase, error } = useUpdate();
  const offered = useOffer() != null;
  const asks = config?.updates.check === true && isMainWindow();
  useEffect(() => {
    if (!asks || tried) return;
    const timer = setTimeout(() => set({ tried: true }), FIRST_CHECK_MS);
    return () => clearTimeout(timer);
  }, [asks, tried]);
  useEffect(() => {
    if (!offered || ignored) return;
    const timer = setTimeout(() => set({ ignored: true }), ANSWER_MS);
    return () => clearTimeout(timer);
  }, [offered, ignored]);
  if (wanted || phase === "installing") return true;
  return (asks && !tried) || (offered && !ignored && error == null);
}

/** Install and restart, or how far that is and what it waits for. */
export function InstallPress() {
  const t = useT();
  const { phase, percent, wanted, error } = useUpdate();
  const waits = wanted && phase === "ready";
  return (
    <Stack spacing={CONTROLS.gap.wrap} sx={{ minWidth: 0 }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
        {wanted || phase === "installing" ? (
          <Button onClick={cancelInstall} disabled={phase === "installing"}>
            {t("common.cancel")}
          </Button>
        ) : (
          <Button variant="primary" onClick={() => void installUpdate()}>
            {t("update.install")}
          </Button>
        )}
        <Typography variant="hint" role="status">
          {phase === "installing"
            ? t("update.installing")
            : waits
              ? t("update.waits")
              : wanted
                ? t("update.loading", { pct: percent })
                : t("update.restartsNote")}
        </Typography>
      </Stack>
      {wanted && phase === "loading" && <LinearProgress variant="determinate" value={percent} />}
      {error != null && (
        <Typography variant="bad" role="alert">
          {hoverMarks(uiMsgFromError(t, error))}
        </Typography>
      )}
    </Stack>
  );
}

/** Home's card for a newer version: what is new, and the three answers. */
export function UpdateCard() {
  const { t, lang } = useI18n();
  const { config, saveConfig } = useApp();
  const { wanted } = useUpdate();
  const offer = useOffer();
  if (!offer) return null;
  const notes = historyFor(offer.notes, lang).trim();
  const skip = () => {
    if (config)
      void saveConfig({ ...config, updates: { ...config.updates, skipped: offer.version } });
  };
  return (
    <Card title={t("update.title", { app: APP_NAME, version: offer.version })}>
      <Stack spacing={CONTROLS.gap.toolbar}>
        {notes && <DocLines source={notes} />}
        <Stack
          direction="row"
          sx={{ gap: CONTROLS.gap.toolbar, flexWrap: "wrap", alignItems: "flex-start" }}
        >
          <InstallPress />
          {!wanted && (
            <>
              <Button onClick={updateLater}>{t("update.later")}</Button>
              <Button onClick={skip}>{t("update.skip")}</Button>
            </>
          )}
        </Stack>
      </Stack>
    </Card>
  );
}

/** Settings' row: ask now, and what came of it. One the user skipped or put
 *  off shows here all the same. */
export function UpdateRow() {
  const t = useT();
  const version = useAppVersion();
  const { offer, checking, checkedMs, error, phase } = useUpdate();
  const said = checking
    ? t("settings.updatesChecking")
    : offer
      ? t("settings.updatesOut", { version: offer.version })
      : checkedMs != null
        ? t("settings.updatesNone")
        : t("settings.updatesNever");
  return (
    <Stack spacing={CONTROLS.gap.toolbar}>
      <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
        <Button
          disabled={checking || phase !== "idle"}
          onClick={() => void checkForUpdate(true).catch(() => {})}
        >
          {t("settings.updatesNow")}
        </Button>
        <Typography variant="hint" role="status">
          {version != null ? `v${version} · ${said}` : said}
        </Typography>
      </Stack>
      {offer ? (
        <InstallPress />
      ) : (
        error != null && (
          <Typography variant="bad" role="alert">
            {hoverMarks(uiMsgFromError(t, error))}
          </Typography>
        )
      )}
    </Stack>
  );
}

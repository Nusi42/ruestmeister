// SHUT DOWN WHEN A RUN ENDS — the one question and the one call, for every
// run that offers it (the Routine page's routines, the Farm page's run).

import { api } from "./api";
import { confirmRef } from "./components";
import type { I18nKey, TranslateFn } from "./i18n";
import { SHUTDOWN_ASK_MS } from "./routine";

/**
 * Asks before the PC shuts down at a run's end, then shuts it down. The
 * question answers yes unanswered (`SHUTDOWN_ASK_MS.end`); Cancel keeps the
 * PC on, and so does a run that started while it was open (`busy`). While
 * another window plays, searches or waits for a start, nothing is asked and
 * the PC stays on: its run would be cut off. A
 * refusal (no right to, Windows locked) goes to `refused`; a program that
 * will not close stops the shutdown later, and nothing reports it.
 * `forceIfLocked` answers the refusal of a locked Windows by force.
 */
export async function shutdownAtEnd(
  t: TranslateFn,
  detail: I18nKey,
  busy: () => boolean,
  refused: (e: unknown) => void | Promise<void>,
  forceIfLocked: boolean,
): Promise<void> {
  if (!confirmRef.current) return;
  const othersBusy = () => api.otherWindowsBusy().catch(() => false);
  if (await othersBusy()) {
    console.info("[shutdown] skipped, another window is busy");
    return;
  }
  const now = await confirmRef.current({
    title: t("routine.shutdownEndTitle"),
    detail: t(detail, { cancel: t("common.cancel") }),
    action: t("routine.shutdownNow"),
    timeoutMs: SHUTDOWN_ASK_MS.end,
    timeoutAnswer: true,
  });
  const live = now && ((await othersBusy()) || busy());
  console.info(`[shutdown] ${now ? (live ? "skipped, a run is live" : "starting") : "cancelled"}`);
  if (now && !live) await api.shutdownPc(forceIfLocked).catch(refused);
}

// SHUT DOWN WHEN A RUN ENDS — the one question and the one call, for every
// run that offers it (the Routine page's routines, the Farm page's run).

import { api } from "./api";
import { confirmRef } from "./components";
import type { I18nKey, TranslateFn } from "./i18n";
import { SHUTDOWN_ASK_MS } from "./routine";

/**
 * Asks before the PC shuts down at a run's end, then shuts it down. The
 * question answers yes unanswered (`SHUTDOWN_ASK_MS.end`); Cancel keeps the
 * PC on, and so does a run that started while it was open (`busy`). A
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
  const now = await confirmRef.current({
    title: t("routine.shutdownEndTitle"),
    detail: t(detail, { cancel: t("common.cancel") }),
    action: t("routine.shutdownNow"),
    timeoutMs: SHUTDOWN_ASK_MS.end,
    timeoutAnswer: true,
  });
  console.info(
    `[shutdown] ${now ? (busy() ? "skipped, a run is live" : "starting") : "cancelled"}`,
  );
  if (now && !busy()) await api.shutdownPc(forceIfLocked).catch(refused);
}

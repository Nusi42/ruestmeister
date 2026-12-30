/**
 * The main window's side of the agent door: hears `AGENT_CALL_EVENT`, builds
 * a `ToolCtx` from the live app, runs the registry (`agentTools.ts`) and
 * answers with `agent_reply`. Mounted once, in the shell — it needs what
 * only the shell has: the page setter, the confirm dialog, the app state.
 *
 * A game action's confirmation goes to the AGENT'S client when that client
 * can be asked (MCP elicitation, `elicit: true` on the call) and to the
 * app's own dialog otherwise — the same dialog the button would raise, so
 * there is one confirm surface whoever is driving. A deletion asks the
 * client when it can be asked and proceeds when it cannot (ask there instead of here).
 */
import { useEffect, useRef } from "react";
import { listen } from "@tauri-apps/api/event";
import { AGENT_CALL_EVENT, api, type AgentStatus, uiMsgFromError } from "./api";
import { dispatch, type ToolCtx } from "./agentTools";
import { useConfirm } from "./components";
import { useFold, useI18n } from "./i18n";
import type { AboutTab } from "./aboutDialog";
import { decodeAccount, defaultSettingsFor } from "./optimizer/model";
import { heroCorpus, peekAccount, peekKnown } from "./optimizer/useAccount";
import { saveTagsToStore } from "./optimizer/tagsSync";
import { saveTeamsToStore } from "./optimizer/teamsSync";
import type { Page } from "./pageIds";
import { useApp } from "./state";
import { useAppVersion } from "./uiSession";
import { isMainWindow } from "./windowRole";

type AgentCall = { id: number; method: string; params: unknown; elicit: boolean };

/** The elicitation form a yes/no question takes: one boolean, titled. */
const YES_NO_SCHEMA = {
  type: "object",
  properties: { confirm: { type: "boolean", title: "Confirm", description: "Yes to go ahead." } },
  required: ["confirm"],
};

export function useAgentHost(
  setPage: (page: Page) => void,
  openAbout: (tab: AboutTab, find: string) => void,
) {
  const app = useApp();
  const { t, lang } = useI18n();
  const fold = useFold();
  const confirm = useConfirm();
  const version = useAppVersion();
  // The latest of everything a call may need, read at call time rather than
  // captured when the listener mounted — the listener lives for the window.
  const latestRef = useRef({ app, t, lang, fold, confirm, setPage, openAbout, version });
  useEffect(() => {
    latestRef.current = { app, t, lang, fold, confirm, setPage, openAbout, version };
  });

  useEffect(() => {
    // Every window hears the call; one answers it.
    if (!isMainWindow()) return;
    // Tauri does not wait on a listener; this one answers the call itself.
    // eslint-disable-next-line @typescript-eslint/no-misused-promises -- see above
    const un = listen<AgentCall>(AGENT_CALL_EVENT, async (event) => {
      const { id, method, params, elicit } = event.payload;
      const { app, t, lang, fold, confirm, setPage, openAbout, version } = latestRef.current;
      let agent: AgentStatus | null = null;
      try {
        agent = await api.agentStatus();
      } catch {
        // status is a nicety for app.status; the call itself does not need it
      }
      /** A team run is on and not over. */
      const runPlaying = () => !(app.battleRunNow()?.done ?? true);
      const ctx: ToolCtx = {
        account: async () => {
          const held = peekAccount();
          if (held && held.accountId === (app.viewAccount ?? held.accountId)) return held;
          const dump = await api.storeGet(app.viewAccount ?? undefined);
          return dump ? decodeAccount(dump, defaultSettingsFor(app.config)) : null;
        },
        heroes: heroCorpus,
        config: app.config,
        viewAccount: app.viewAccount,
        online: app.online,
        live: app.account
          ? { level: app.account.level, power: app.account.total_power, name: app.account.name }
          : null,
        agent,
        version: version ?? "",
        t,
        lang,
        fold,
        openPage: setPage,
        openAbout,
        saveTeams: (a, teams) =>
          saveTeamsToStore(a.accountId, teams, a.pieces, a.teams, a.champions),
        saveTags: (accountId, tags) => saveTagsToStore(accountId, tags),
        saveConfig: app.saveConfig,
        // Only the light families are read here, so the held tags go along:
        // the heavy ones then come back as "unchanged" markers, not megabytes.
        builds: async () =>
          (await api.storeGet(app.viewAccount ?? undefined, peekKnown()))?.builds ?? [],
        settings: async (championId) =>
          (await api.storeGet(app.viewAccount ?? undefined, peekKnown()))?.settings?.[
            String(championId)
          ],
        forgetAccount: app.forgetAccount,
        showAccount: app.showAccount,
        reloadStore: app.reloadStore,
        sync: () => app.sync(),
        startBattleRun: app.startBattleRun,
        pauseBattleRun: (on) => {
          const playing = runPlaying();
          if (playing) app.pauseBattleRun(on);
          return playing;
        },
        finishBattleRun: () => {
          const playing = runPlaying();
          if (playing) app.finishBattleRun();
          return playing;
        },
        playBestSoFar: () => {
          const looking = app.battleRunNow()?.step?.k === "searching";
          if (looking) app.playBestSoFar();
          return looking;
        },
        stopBattleRun: (closeGame) => {
          const playing = runPlaying();
          if (playing) app.stopBattleRun({ closeGame });
          return playing;
        },
        battleRunCost: () => app.battleRunNow()?.cost ?? null,
        battleRunPlaying: runPlaying,
        battleRun: () => app.battleRunNow(),
        ask: async (question) => {
          if (elicit) {
            try {
              const answer = await api.agentElicit(id, question, YES_NO_SCHEMA);
              return answer.action === "accept" && answer.content?.confirm === true;
            } catch {
              // The client could not be asked after all — fall through to
              // the app's own answer for this kind.
            }
          }
          // Every question that is asked at all is asked of somebody: a
          // client that cannot be asked leaves it to the app's own dialog.
          return confirm({
            title: question,
            detail: t("agent.askedByAgent"),
            action: t("common.continue"),
          });
        },
      };
      try {
        const result = await dispatch(method, params, ctx);
        await api.agentReply(id, result, null);
      } catch (e) {
        await api.agentReply(id, null, uiMsgFromError(t, e));
      }
    });
    return () => {
      void un.then((f) => f());
    };
  }, []);
}

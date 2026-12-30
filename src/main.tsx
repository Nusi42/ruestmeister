import React, { lazy, Suspense, useEffect } from "react";
import ReactDOM from "react-dom/client";
import createCache from "@emotion/cache";
import { CacheProvider } from "@emotion/react";
import { ThemeProvider } from "@mui/material/styles";
import CssBaseline from "@mui/material/CssBaseline";
import InitColorSchemeScript from "@mui/material/InitColorSchemeScript";
import { debug, error, info, warn } from "@tauri-apps/plugin-log";
import theme, { COLOR_BLIND_ATTR, useApplyTheme } from "./theme";
import { api } from "./api";
import { I18nProvider } from "./i18n";
import App from "./App";
import { inTextField } from "./components";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { loadLearnedGameData } from "./learnedData";
import { loadGameNames, watchGameNames } from "./gameNamesLoad";
import { loadGameArt } from "./shippedArt";
import { loadModules } from "./modules";
import { CHAT_WINDOW, PACE_WINDOW, SEARCH_TREE_WINDOW, WINDOW_PARAM } from "./appConsts";
import "./App.css";

// Mirror webview console output into the shared ruestmeister.log so front-end
// failures are diagnosable without devtools open. One direction only
// (JS → file); Rust logs are not echoed back here, so no feedback loop.
type ConsoleLevel = "log" | "info" | "warn" | "error" | "debug";
const sinks: Record<ConsoleLevel, (msg: string) => Promise<void>> = {
  log: info,
  info,
  warn,
  error,
  debug,
};
(Object.keys(sinks) as ConsoleLevel[]).forEach((level) => {
  const original = console[level].bind(console);
  console[level] = (...args: unknown[]) => {
    original(...args);
    sinks[level](args.map(String).join(" ")).catch(() => {});
  };
});
window.addEventListener(
  "error",
  (e) => void error(`window error: ${e.message} (${e.filename}:${e.lineno})`),
);
window.addEventListener(
  "unhandledrejection",
  (e) => void error(`unhandled rejection: ${String(e.reason)}`),
);

// React's DEVELOPMENT build writes one `performance.measure` per component
// render (its DevTools "Components ⚛" track), and the browser's User Timing
// buffer is unbounded. Measured on the Battle page during a fight:
// 3.6 MILLION entries in 100 s (~38k per 10 s) with the JS heap flat at
// ~300 MB — the renderer grew to 5 GB OUTSIDE the heap and was killed, which
// is the "Battle screen alone OOMs" report. The entries reach DevTools' trace
// the moment they are written, so emptying the buffer loses nothing; the
// production build writes none, and this then costs one call per 10 s.
setInterval(() => {
  performance.clearMeasures();
  performance.clearMarks();
}, 10_000);

// Desktop-app behavior: the webview's browser context menu never shows —
// right-click is an app gesture (champion menus etc.). Only real edit
// fields keep the native menu (cut/copy/paste). Handlers that open their
// own menus call preventDefault themselves; this is the base rule.
window.addEventListener("contextmenu", (e) => {
  if (!inTextField(e.target)) e.preventDefault();
});

// Which app this webview is: the main window, or the CHAT window — a second
// Tauri window off the same bundle, told apart by its label (Rust names it
// `chat`), or by `?window=chat` for a browser that has no label to give (the
// mocked Playwright run).
/** Whether this webview is the window labelled `label`. */
const isWindow = (label: string) =>
  new URLSearchParams(window.location.search).get(WINDOW_PARAM) === label ||
  getCurrentWindow().label === label;
const isChat = isWindow(CHAT_WINDOW);
// Lazy: the chat carries the WebLLM runtime (megabytes the main window
// never runs), so it is a chunk of its own, parsed only by the chat window.
const ChatApp = lazy(() => import("./chat/ChatApp"));
// The search-tree window (dev builds, `src/searchTree/`), the same way.
const isSearchTree = isWindow(SEARCH_TREE_WINDOW);
const SearchTreeApp = lazy(() => import("./searchTree/SearchTreeApp"));
// The pace graph's own window (`src/paceWindow/`), the same way.
const isPace = isWindow(PACE_WINDOW);
const PaceApp = lazy(() => import("./paceWindow/PaceApp"));

/** A second window (chat, pace, search tree) wears the saved theme and
 *  colour-blind set too: the main window's shell does this from its config;
 *  these read it once at start. A later pick in Settings reaches them through
 *  MUI's own local-storage sync. */
function WindowLook() {
  const applyTheme = useApplyTheme();
  useEffect(() => {
    api
      .getConfig()
      .then((c) => {
        applyTheme(c.appearance.theme);
        document.documentElement.setAttribute(COLOR_BLIND_ATTR, c.appearance.color_blind);
      })
      // No config: the default look, as before.
      .catch(() => {});
  }, [applyTheme]);
  return null;
}

// The app's main thread blocked past this is said in the log (dev builds):
// while it is busy nothing in the app moves — no click, no leg, no poll
// answered (lags everywhere).
const BUSY_MS = 200;
if (import.meta.env.DEV && typeof PerformanceObserver !== "undefined") {
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries())
        if (e.duration > BUSY_MS) console.info(`[busy] main thread ${Math.round(e.duration)} ms`);
    }).observe({ type: "longtask" });
  } catch {
    // A webview without long-task timing: nothing to say.
  }
}

// Emotion warns on `:nth-child` / `:first-child` because a server render that
// hydrates can pick the wrong sibling. This app is a webview that never renders
// on a server (`noSsr` below), so the warning is off for every sheet at once.
const emotionCache = createCache({ key: "css" });
emotionCache.compat = true;

// The learned tables, the installed game's pictures and any add-on join before the first
// render, so nothing is drawn from a table that is about to grow.
watchGameNames();
void Promise.all([loadLearnedGameData(), loadGameNames(), loadGameArt(), loadModules()]).then(() =>
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      <InitColorSchemeScript attribute="data-mui-color-scheme" defaultMode="dark" />
      <CacheProvider value={emotionCache}>
        <ThemeProvider theme={theme} defaultMode="dark" noSsr>
          <CssBaseline />
          <I18nProvider>
            {(isChat || isSearchTree || isPace) && <WindowLook />}
            {isChat ? (
              <Suspense fallback={null}>
                <ChatApp />
              </Suspense>
            ) : isSearchTree ? (
              <Suspense fallback={null}>
                <SearchTreeApp />
              </Suspense>
            ) : isPace ? (
              <Suspense fallback={null}>
                <PaceApp />
              </Suspense>
            ) : (
              <App />
            )}
          </I18nProvider>
        </ThemeProvider>
      </CacheProvider>
    </React.StrictMode>,
  ),
);

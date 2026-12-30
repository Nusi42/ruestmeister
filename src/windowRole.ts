// Which of the app's windows this page is in (docs/several-games.md): the main
// one, or one opened for one account (Rust `account_windows.rs`). What the app
// does once, on its own or for an agent, is the main window's.
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ACCOUNT_PARAM, MAIN_WINDOW } from "./appConsts";

export const isMainWindow = (): boolean => getCurrentWindow().label === MAIN_WINDOW;

/** The account this window was opened for; null in the main one. */
export const windowAccount = (): string | null =>
  isMainWindow() ? null : new URLSearchParams(window.location.search).get(ACCOUNT_PARAM);

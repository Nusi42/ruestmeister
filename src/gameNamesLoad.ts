// Fills `gameNames.ts` from the backend: once before the first render, and
// again whenever the backend says its names changed (a read ended, the game
// switched language). A read that is still running only moves the status.
import { listen } from "@tauri-apps/api/event";
import { api, GAME_NAMES_EVENT } from "./api";
import { setGameNames, setGameNamesStatus, type GameNamesStatus } from "./gameNames";

export async function loadGameNames(): Promise<void> {
  try {
    setGameNames(await api.gameNames());
  } catch (e) {
    // No names is the English built-in, which every surface shows anyway.
    console.warn("game names unavailable:", e);
  }
}

let watching = false;
export function watchGameNames(): void {
  if (watching) return;
  watching = true;
  void listen<GameNamesStatus>(GAME_NAMES_EVENT, (e) => {
    if (e.payload.reading) setGameNamesStatus(e.payload);
    else void loadGameNames();
  });
}

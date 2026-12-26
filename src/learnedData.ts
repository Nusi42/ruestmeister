// Game data the backend learned from the running client after this build
// (src-tauri/src/learned.rs): the skill slots of champions it added or
// changed, any status effect family the SSOT does not list yet, and every
// champion's affinity (built in and learned). Merged
// into the UI's own tables
// once, before the first render, so every surface reads them like built-in
// data. Learned during THIS run, they reach the UI at the next start; the
// backend's estimates and kits use them at once.
import { setAffinities } from "./affinity";
import { api } from "./api";
import { addLearnedSlots } from "./kits";
import { addLearnedFamilies } from "./plans";

export async function loadLearnedGameData(): Promise<void> {
  try {
    const learned = await api.learnedGameData();
    setAffinities(learned.affinities);
    addLearnedSlots(learned.skillSlots);
    addLearnedFamilies(learned.families);
  } catch (e) {
    // Nothing learned is the built-in tables, which is what every surface
    // shows without this anyway.
    console.warn("learned game data unavailable:", e);
  }
}

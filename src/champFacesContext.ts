// What every champion FACE in the app can reach without its host wiring it:
// the champion card on hover, the same card with a
// team's saved gear where that gear is in play, and the one champion menu.
//
// The context lives apart from its provider (`champMenu.tsx`) so the face
// components can read it without importing the pages the menu navigates to.
// Outside the provider (a picture rasterized on a detached stage, a unit
// test) it is null, and a face is a picture with its name on hover.
import { createContext, use, type ReactNode } from "react";
import type { MenuAt } from "./components";
import type { MetBuild } from "./arenaStats";
import type { TeamGearEntry, UiChampion } from "./optimizer/model";

/** A team's saved gear for one champion. `team` names it on the card where
 *  the screen does not already say which team it is (a step dialog's guess);
 *  absent on a team's own faces, where saying it would only repeat the
 *  screen. */
export type SavedGearOf = { entry: TeamGearEntry; team?: string };

/** What a face names: her type, and `id` where it is the account's copy
 *  (absent for an enemy, a bare type, a champion no longer here). */
export type FaceRef = { id?: number; typeId: number };

export type ChampFaces = {
  /** The account's copy behind a face, or null for a face it does not own
   *  (an enemy, a champion no longer here, a bare type). */
  ownedOf: (face: FaceRef) => UiChampion | null;
  /** The champion card, with `saved`'s gear and Saved column where given. */
  card: (champ: UiChampion, saved?: SavedGearOf | null) => ReactNode;
  /** Every build of her kind (any grade) the arena met on the other side —
   *  what `met` spreads, for a host that lays the numbers out itself. */
  metBuilds: (typeId: number) => readonly MetBuild[] | undefined;
  /** Her menu at a pointer (`rowMenuProps`). */
  openMenu: (heroId: number, at: MenuAt) => void;
  /** Her menu's rows, for a host whose own row menu carries them as a
   *  submenu (`ChampSubmenuRow`). `close` closes the host's menu. */
  rows: (heroId: number, close: () => void) => ReactNode[];
  /** A stored team's saved gear for one member — the Members card's own
   *  hover, for a host that knows the team only by id. */
  teamSaved: (teamId: string, heroId: number) => SavedGearOf | null;
  /** Opens her masteries or her skills — the one pair of read-only views,
   *  shared with the Champions table's own menu. */
  view: (kind: "masteries" | "skills", heroId: number) => void;
  /** Opens a champion TYPE's skills — her kit as the game states it, for a
   *  face that names no copy (a picker row, an enemy). */
  viewKit: (typeId: number) => void;
  /** Opens a champion TYPE as a 3D model. */
  viewModel: (typeId: number) => void;
};

export const ChampFacesContext = createContext<ChampFaces | null>(null);

export function useChampFaces(): ChampFaces | null {
  return use(ChampFacesContext);
}

export type SavedTeam = { name: string; unnamed: boolean; entries: Record<string, TeamGearEntry> };

/** ONE known team's saved gear for one member — null for no team, an
 *  unnamed draft (no saved gear is in play there) or a member it keeps none
 *  for. `named` puts the team's name on the card, for a screen that does not
 *  show which team it picked. */
export function teamSavedOf(
  team: SavedTeam | null | undefined,
  heroId: number,
  named = false,
): SavedGearOf | null {
  const entry = team && !team.unnamed ? team.entries[String(heroId)] : undefined;
  return team && entry ? { entry, ...(named && { team: team.name }) } : null;
}

/** A team's saved gear on a face of ours (`savedOfTeam`): null for a face
 *  it keeps none for. */
export type TeamSavedOf = (face: FaceRef) => SavedGearOf | null;

/** A strip's `savedOf` for the faces of ONE known team: each member's saved
 *  gear in it (`teamSavedOf`). Undefined where no saved gear is in play. */
export function savedOfTeam(
  team: SavedTeam | null | undefined,
  named = false,
): TeamSavedOf | undefined {
  if (!team || team.unnamed) return undefined;
  return (face) => (face.id != null ? teamSavedOf(team, face.id, named) : null);
}

// WHAT AN ADD-ON MAY USE OF THE APP (docs/modules.md), and nothing else: an
// add-on built once keeps running on later versions while what stands here
// keeps its shape and its meaning. A change to either that a built add-on
// would notice raises `MODULE_API` (`shared/app-consts.json`); something new
// here does not.
import * as react from "react";
import * as jsx from "react/jsx-runtime";
import { api } from "./api";
import * as kit from "./moduleKit";
import { useApp } from "./state";

export { MAX_BEST_BUDGET_MS, MIN_BEST_BUDGET_MS } from "./appConsts";
export { CLOCK_MARGIN_MS, MAX_MOVES, meetsAhead, moveKey, rankMoves } from "./bestMove";
export { FEATURES, weightsOf } from "./boardModel";
export { buildsInOrder, powerMoved, soloBuilds } from "./arenaLog";
export { weightOf } from "./arenaModel";
export { regearOf } from "./arenaPlan";
export { baseTypeId } from "./heroKind";
export { appLocale } from "./i18n/locale";
export { moduleSettings, setAboutFooter, useModuleSettings } from "./modules";
export { BudgetRow } from "./pages/battleModelCard";
export { TipContent, useDidIt } from "./components";
export { CONTROLS } from "./theme";
export { default as ButtonBase } from "@mui/material/ButtonBase";
export { default as SvgIcon } from "@mui/material/SvgIcon";
export { stageIsPvp } from "./pvpBoard";
export { ArenaScout, FightView, MoveAdvisor, PlanReader, provide } from "./providers";

/** `api.shadowMoves` and `api.shadowReplies`, the only calls to the backend. */
export const shadowMoves = api.shadowMoves;
export const shadowReplies = api.shadowReplies;

/** Saves one of the add-ons' settings (`AppConfig.ext`); it does nothing until
 *  the config is read. */
export function useSaveModuleSetting(): (key: string, value: unknown) => void {
  const { config, saveConfig } = useApp();
  return (key, value) => {
    if (config) void saveConfig({ ...config, ext: { ...config.ext, [key]: value } });
  };
}

export type { AppConfig, ArenaEnemy, BattleUnit } from "./api";
export type { ArenaBattle, ArenaKind, ArenaLog, AuraEstimate, UnitBuild } from "./arenaLog";
export type { LearnFrom, MetBuilds } from "./arenaModel";
export type { AheadOf, Flying } from "./bestAhead";
export type {
  BestAnswer,
  BestLevel,
  Judged,
  LiveRows,
  Move,
  MoveOutcome,
  Replied,
  SearchTurn,
  TurnSearch,
} from "./bestMove";
export type { Aim, Board, BoardKind, KindModel, Side } from "./boardModel";
export type { PlanSkill } from "./kits";
export type { Battle } from "./providers";

/** What an add-on's default export is called with. */
export const parts = { kit, react, jsx };

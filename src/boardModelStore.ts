// THE BOARD MODEL AS THE APP HOLDS IT: the archive's decided battles read
// once a session (`board_observations`), and the fit made again only when
// what shapes it changes — Settings › Battle's fade, cut-off and hand-set
// weights, or the hour.

import { useEffect } from "react";
import { api, type AppConfig } from "./api";
import {
  boardKinds,
  fitBoardModel,
  stageWaves,
  type BoardModel,
  type BoardObservation,
} from "./boardModel";
import { HOUR_MS } from "./timeUnits";
import type { LearnFrom } from "./logistic";
import { oneSubject, useKeyedResult } from "./uiSession";
import { loadStageChampions, type StageBook } from "./optimizer/model";

let observations: { hour: number; asked: Promise<BoardObservation[]> } | null = null;

/** The archive's decided battles, asked again once the hour turns (battles
 *  archived since count from then); a failed ask is asked again. */
function boardObservations(nowMs: number): Promise<BoardObservation[]> {
  const hour = Math.floor(nowMs / HOUR_MS);
  if (observations?.hour !== hour) {
    const asked = api.boardObservations();
    observations = { hour, asked };
    asked.catch(() => {
      if (observations?.asked === asked) observations = null;
    });
  }
  return observations.asked;
}

type Shape = { learn: LearnFrom; overrides: Record<string, number> };

function shapeOf(config: AppConfig, nowMs: number): Shape {
  const m = config.battle_model;
  return {
    learn: {
      nowMs: Math.floor(nowMs / HOUR_MS) * HOUR_MS,
      fadeDays: m.fade_days,
      fromDays: m.learn_from_days,
    },
    overrides: m.weights,
  };
}

/** The settings that shape the fit, as one key; the hour comes on top. */
const settingsKey = (m: AppConfig["battle_model"], kinds = boardKinds()) =>
  `${m.fade_days}|${m.learn_from_days}|${JSON.stringify(m.weights)}|${kinds.map((k) => k.key).join()}`;

/** The stage line-ups, for how many waves each stage fields; none when
 *  they would not load (every stage then reads as one wave). */
export const stageBook = (): Promise<StageBook | null> => loadStageChampions().catch(() => null);

let held: { key: string; model: Promise<BoardModel> } | null = null;

/** The board model as the settings shape it now. */
export function boardModelFor(config: AppConfig, nowMs = Date.now()): Promise<BoardModel> {
  const shape = shapeOf(config, nowMs);
  // Read once: a kind may come or go while the battles load.
  const kinds = boardKinds();
  const key = `${settingsKey(config.battle_model, kinds)}|${shape.learn.nowMs}`;
  if (held?.key !== key) {
    const model = Promise.all([boardObservations(nowMs), stageBook()]).then(([obs, book]) =>
      fitBoardModel(obs, shape.learn, {
        kinds,
        overrides: shape.overrides,
        wavesOf: (id) => stageWaves(book, id),
      }),
    );
    held = { key, model };
    model.catch(() => {
      if (held?.model === model) held = null;
    });
  }
  return held.model;
}

/** The board model for a screen: null until the first fit lands. The
 *  last fit stands while a changed setting's is worked out, so the numbers
 *  move once rather than emptying in between. */
export function useBoardModel(config: AppConfig | null): BoardModel | null {
  const [read, write] = useKeyedResult<BoardModel>({ subjectOf: oneSubject });
  // The settings that shape the fit; the hour is the fit's own business.
  const m = config?.battle_model;
  const key = m ? settingsKey(m) : "";
  useEffect(() => {
    if (!config) return;
    let alive = true;
    void boardModelFor(config).then(
      (m) => alive && write(key, m),
      () => {},
    );
    return () => {
      alive = false;
    };
    // `config` is read through `key`, which holds every setting the fit uses.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return config ? read(key) : null;
}

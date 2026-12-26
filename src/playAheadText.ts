// THE WORDS FOR A PLAY-AHEAD, shared by the Battle page's move list, the
// Battle plan tab's panel and the team card: the battle goal's badge and the line
// under the last row played ahead. Text is chosen here once, so the two never drift.

import type { BattleGoalVerdict, ShadowRollout } from "./api";
import type { BadgeColor } from "./components";
import type { I18nKey, TranslateFn } from "./i18n";
import type { MoveEnding } from "./moveList";
import {
  atEndSpeaks,
  battleGoalRule,
  ruleSummary,
  trialOf,
  TRIAL_FORM_LABEL,
  TRIAL_TIER_LABEL,
  type AtEndVerdict,
  type FieldedTeam,
  type TrialState,
} from "./plans";

/** How a move row NAMES a Chimera trial it landed (`MoveList.trialName`): by
 *  the live board's list, else the play-ahead's — the ids are the engine's
 *  either way. Null for an id neither can place. */
export function trialNamer(
  t: TranslateFn,
  live: TrialState | null,
  ahead: TrialState | null,
): (id: number) => string | null {
  return (id) => {
    const st = live ?? ahead;
    const x = st && trialOf(st, id);
    return x
      ? t("move.trialName", {
          form: TRIAL_FORM_LABEL[x.form],
          n: x.n,
          tier: t(TRIAL_TIER_LABEL[x.tier]),
        })
      : null;
  };
}

/** A play-ahead no at-end rule spoke for, by the lane's Otherwise. */
const NO_RULE_SAID: Record<AtEndVerdict, I18nKey> = {
  accept: "battle.aheadNoRule",
  retry: "battle.aheadNoRuleRetry",
  stopQueue: "battle.aheadNoRuleStop",
};

/**
 * The battle goal's word on a play-ahead, as a badge with the reason in its hover:
 * ON COURSE when the moves played ahead meet the battle goal, WOULD NOT MEET IT
 * when they do not, and OPEN while the play-ahead reached no end.
 */
export function battleGoalWord(
  t: TranslateFn,
  team: Pick<FieldedTeam, "battleGoal" | "named">,
  battleGoal: BattleGoalVerdict,
): { label: string; color: BadgeColor; detail: string } {
  const rule = battleGoalRule(team.battleGoal, battleGoal.ruleId);
  // Given up, and the at-end lane took it as it stood: the give-up is the
  // news, not the rule that gave it up.
  const detail =
    battleGoal.by === "during" && battleGoal.met === true
      ? t("battle.aheadGivenUpMet", { turn: battleGoal.turn })
      : rule
        ? t("battle.aheadRule", { rule: ruleSummary(t, rule, team.named), turn: battleGoal.turn })
        : battleGoal.action === "giveUp"
          ? t("battle.aheadPlanGivesUp", { turn: battleGoal.turn })
          : battleGoal.by === "open" || battleGoal.met == null
            ? t("battle.aheadOpen", { turn: battleGoal.turn })
            : // No rule spoke: the lane's OTHERWISE decided (`atEndVerdict`). A
              // lane with a rule answers with its own pick; one without reads
              // whether the battle was won — the same test the decision
              // itself makes (`atEndSpeaks`), never a second copy.
              atEndSpeaks(team.battleGoal.atEnd)
              ? t(NO_RULE_SAID[team.battleGoal.otherwise], { turn: battleGoal.turn })
              : battleGoal.met
                ? t("battle.aheadWon", { turn: battleGoal.turn })
                : t("battle.aheadLost", { turn: battleGoal.turn });
  return battleGoal.met === true
    ? { label: t("battle.battleGoalOnCourse"), color: "success", detail }
    : battleGoal.met === false
      ? { label: t("battle.battleGoalMissed"), color: "error", detail }
      : { label: t("battle.battleGoalOpen"), color: "default", detail };
}

/** A play-ahead that was asked and brought no answer. */
export const rolloutFailedText = (t: TranslateFn): MoveEnding => ({
  text: t("battle.tryFailed"),
  word: t("battle.endWordNoAnswer"),
  color: "warning",
});

/**
 * The line under the last row played ahead — only where the list does not
 * end on its own: the fight still going when the moves asked for ran out,
 * the plan giving up, or the shadow breaking off. An ending (a side fallen,
 * the turn cap) is the last row itself. An older answer without a reason
 * reads its ending off the verdict.
 */
export function rolloutOutcomeText(t: TranslateFn, r: ShadowRollout): MoveEnding | null {
  const stop = r.stop ?? (r.won == null && !r.finished ? "budget" : "end");
  const n = r.rows.length;
  switch (stop) {
    case "budget":
      return { text: t("battle.tryOpen", { n }), word: t("battle.endWordOpen"), color: "default" };
    case "stopped":
      return {
        text: t("battle.tryStoppedByYou", { n }),
        word: t("battle.endWordStopped"),
        color: "default",
      };
    case "giveUp":
      return {
        text: t("battle.tryGiveUp", { n }),
        word: t("battle.endWordGiveUp"),
        color: "error",
      };
    case "error":
    case "overtaken":
      return {
        text: t("battle.tryStopped", { n }),
        word: t("battle.endWordBrokeOff"),
        color: "warning",
      };
    default:
      // The fight's END: who won it, and when. An end with no verdict (the
      // turn cap with both sides standing) says nothing it does not know.
      return fightEnding(t, r.won, r.turn);
  }
}

/** How the line Best move plays by ends. A search that found no win and did
 *  not try everything (`open`) says so, never that the battle is lost. */
export function bestLineEnding(
  t: TranslateFn,
  line: { won: boolean | null; open?: true } | null,
  turn: number | null | undefined,
): MoveEnding | null {
  if (!line?.open) return fightEnding(t, line?.won, turn);
  return {
    text:
      line.won === false && turn != null
        ? t("battle.bestOpenLoses", { turn })
        : t("battle.bestOpen"),
    word: t("battle.endWordUndecided"),
    color: "default",
  };
}

/** The colour of an ending's words: the result's, none where it is no end. */
export const endingColor = (e: MoveEnding | null): string | undefined =>
  e?.tone && (e.tone === "won" ? "success.main" : "error.light");

/** How a fight ended, as the list's closing line; null where it is not
 *  known who won. */
export function fightEnding(
  t: TranslateFn,
  won: boolean | null | undefined,
  turn: number | null | undefined,
): MoveEnding | null {
  if (won == null || turn == null) return null;
  return {
    text: t(won ? "battle.endWon" : "battle.endLost", { turn }),
    tone: won ? "won" : "lost",
    word: t(won ? "battle.endWordWon" : "battle.endWordLost"),
    color: won ? "success" : "error",
  };
}

import { markName } from "./components";
// Driving a live fight: one turn at a time, the whole team on ONE tree.
//
// The rule that makes a team playable: the team plan evaluates fresh on
// every allied turn with the actor as `self`; a champion the tree never
// names gets the game's own auto for exactly that turn (nothing fires → the
// flick). Otherwise an unplanned champion stalls the fight waiting for a
// human — which is what happened when only one champion's plan was armed.
//
// Writes only ever happen on a champion's own turn, and only while the caller
// keeps the loop armed.

import {
  api,
  type Decision,
  type DecisionSaid,
  type MoveChoice,
  type SkillDamage,
  uiMsg,
  uiMsgFromError,
  type UiMsg,
} from "./api";
import { loadKit, type PlanSkill } from "./kits";
import { bestMove, bestSummary, type BestAnswer, type BestOpts } from "./bestMove";
import { laStartLine, liveTurnClockS, logLaTurn, type LaTurn } from "./laTurnLog";
import { searchAhead } from "./bestAhead";
import type { BattleSkill, BattleSnapshot, BattleUnit, ShadowPick } from "./api";
import { legalTarget, pickOf } from "./tryMove";
import {
  actedSkillPriorityId,
  decisionTurn,
  driveStopCheck,
  evaluatePlan,
  evaluateRules,
  findNode,
  planReadsEstimates,
  ruleCondText,
  trialStateOf,
  type CastRecord,
  type DriveStop,
  type FightContext,
  type BattleGoal,
  type TeamPlan,
  type TrialState,
} from "./plans";
import { boardHasTrials } from "./fightPlace";
import { providers } from "./providers";
import { boardIsPvp } from "./pvpBoard";
import { aimable, fullName, isActiveHero, isRevivable, kitSkills } from "./stats";
import type { TranslateFn } from "./i18n";
import { damageDealt, evalTeams, isDead } from "./states";
import { turnClock } from "./turnTiming";
import { fixed } from "./i18n/locale";

/** STOP, out of the battle the game is fighting: given up and its result
 *  left without accepting — or, at the Demon Lord (`closeGame`), the game
 *  closed and started again, the one way its key survives. True when the
 *  battle was left. One door for a run's Stop, the Run card's Stop of a
 *  battle no run plays, and the agent's. */
export async function leaveBattle(closeGame = false): Promise<boolean> {
  if (!closeGame) return api.stopBattle();
  await api.gameRestart();
  return true;
}

/** Progress lines for the caller's log panel. */
export type TurnLog = (message: string) => void;

/** What `unit`'s skills do to `targets` — the enemies, or one of `unit`'s
 *  own side a skill is aimed at: the game's OWN answer when
 *  `exact` (the fight is live and `unit` is the one acting — a shadow of the
 *  fight casts each skill), else the formula estimate. The one door every
 *  reader of an estimate goes through, so they all switch together.
 *  `allies` is `unit`'s whole side, fallen included: the formula counts both. */
export async function damageFor(
  unit: BattleUnit,
  targets: BattleUnit[],
  allies: BattleUnit[],
  exact: boolean,
  /** Called with the answers so far: the formula's first, then with each
   *  skill's exact answer as it lands — one skill takes the shadow about a
   *  second, the whole kit longer than a turn of an auto-played fight. */
  onPartial?: (answers: SkillDamage[]) => void,
  /** False once the caller no longer wants the answer — a newer ask took
   *  over, or the screen moved on. Asked BETWEEN skills, because each one is
   *  a real cast into the game's shadow: without it a caller that had walked
   *  away still spent a second per remaining skill, and three quick changes
   *  of selection left three loops casting over each other. */
  alive: () => boolean = () => true,
  /** The skills worth a cast; the rest keep the formula's answer. */
  only: (s: BattleSkill) => boolean = () => true,
  /** The open play-ahead session `unit` acts in, a turn the live fight has
   *  not reached; absent = the live fight's own turn. */
  session?: number,
): Promise<SkillDamage[]> {
  const standing = allies.filter((u) => !isDead(u)).length;
  let answers = await api.damageEstimates(
    unit,
    targets,
    standing,
    allies.length - standing,
    targets.length,
  );
  if (!exact || !alive()) return answers;
  onPartial?.(answers);
  for (const s of kitSkills(unit)) {
    if (!alive()) break;
    if (s.cooldown > 0 || !only(s)) continue;
    let one: SkillDamage[];
    try {
      one =
        session == null
          ? await api.shadowEstimates(unit, targets, [s.type_id])
          : await api.shadowSessionEstimates(session, unit, targets, [s.type_id]);
    } catch {
      // the estimate stands in for this skill, and the rest
      break;
    }
    if (!one.length) continue;
    answers = [...answers.filter((a) => a.skillTypeId !== s.type_id), ...one];
    onPartial?.(answers);
  }
  return answers;
}

/** `unit`'s exact numbers where the play-ahead `session` stands (`damageFor`
 *  on its own point), or null where they could not be had — a plan then
 *  reads its estimate conditions as unknown. What every walk of a shadow
 *  hands the plan's decision. */
export function exactOn(
  unit: BattleUnit,
  enemies: BattleUnit[],
  allies: BattleUnit[],
  session: number,
  alive?: () => boolean,
): Promise<SkillDamage[] | null> {
  return damageFor(unit, enemies, allies, true, undefined, alive, undefined, session).catch(
    () => null,
  );
}

/** Whether the game's own answer is worth asking (`damageFor`'s `exact`):
 *  with the game's Auto on the game picks the turn, not the user, and the
 *  formula is enough. An unread HUD still asks. */
export const hudLetsAsk = (): Promise<boolean> =>
  api.battleHudInput().then(
    (hud) => !hud.auto,
    () => true,
  );

/** Which of `unit`'s skills may be aimed at which unit, from its kit's
 *  sides — the hover's what-if lists a skill only where it could be cast.
 *  An unread kit reads every skill as an enemy skill, so its formula
 *  numbers still show rather than none at all. */
export async function aimsOf(
  unit: BattleUnit,
  allies: readonly BattleUnit[],
): Promise<(skillTypeId: number, target: BattleUnit) => boolean> {
  const kit = await loadKit(unit.type_id).catch((): PlanSkill[] => []);
  return (skillTypeId, target) => {
    const k = kit.find((x) => x.type_id === skillTypeId);
    return legalTarget(k?.side, k?.excludesSelf === true, unit, target, allies);
  };
}

/** The plan's word on one turn, resolved to what the engine can take: a
 *  live-kit skill and a LEGAL target, the GIVE UP skill priority, or nothing — the game's
 *  own Auto for this turn. `said` is the word for the move list; `firedIds`
 *  the skill priorities on the path that decided it (`EvalTrace.fired`, in tree order)
 *  — what a move played ahead remembers, so its row can light them. */
export type TurnChoice = {
  said: DecisionSaid;
  firedIds: string[];
  /** Every move BEST tried and what each was worth, where BEST decided. */
  best?: BestAnswer;
} & (
  | { kind: "cast"; skill: BattleSkill; liveIndex: number; target: BattleUnit }
  | { kind: "giveup" }
  /** `rest`: an Auto step for the rest of the battle decided it. */
  | { kind: "auto"; rest?: true }
);

/**
 * Decides ONE turn for `unit` by the team tree — the same decision whether
 * the live fight or a shadow of it is being played (`src/playAhead.ts`),
 * which is what makes a play-ahead by the plan the plan's own. A cast whose
 * target is not legal for the skill's side falls to `auto`, the way the
 * live runner then flicks: the tree gates this at authoring time, but a
 * plan written before a skill's side was known — or a board that turned a
 * corpse back into a hero — still lands here.
 */
export async function decideTurn(
  unit: BattleUnit,
  snapshot: BattleSnapshot,
  plan: TeamPlan,
  opts: {
    /** The acting unit's damage numbers, or null = est conditions unknown. */
    estimates: SkillDamage[] | null;
    fight?: FightContext;
    /** Where the live turn's lines go, worded from the catalog; absent =
     *  a shadow turn, which says nothing. */
    say?: { log: TurnLog; t: TranslateFn };
    /** The play-ahead session `unit` acts in, a turn the live battle has not
     *  reached; absent = the live battle's own turn. What BEST tries its
     *  moves on. */
    session?: number;
    /** How deep a BEST here may search and when it is due, inside a move
     *  BEST itself is trying (`bestMove`); absent = as deep as its time per
     *  turn allows. */
    best?: Pick<BestOpts, "depth" | "deadline" | "record" | "due" | "refused">;
  },
): Promise<TurnChoice> {
  const { allies, enemies, aliveAllies } = evalTeams(snapshot);
  const say = opts.say;
  // The fight-wide context comes from the LOOP: without it every metric
  // beyond the current units — wallclock, trials, and the `ever` forms of
  // dead/effect — reads unknown, and an AND holding one of those never
  // becomes true, so the rule silently never fires.
  const trace = evaluatePlan(plan, {
    unit,
    allies,
    enemies,
    snapshot,
    estimates: opts.estimates,
    fight: opts.fight,
  });
  const d = trace.decision;
  const kit = kitSkills(unit);
  const s = d.action === "cast" ? kit[d.liveIndex] : undefined;
  const said: DecisionSaid =
    d.action === "giveup"
      ? { kind: "planGiveUp" }
      : d.action === "cast"
        ? castSaid(s, d.liveIndex, d.target)
        : { kind: "nothingFired" };
  const firedIds = [...trace.fired];
  if (d.action === "giveup") return { kind: "giveup", said, firedIds };
  if (d.action === "auto" && d.nodeId) {
    const node = findNode(plan.nodes, d.nodeId);
    if (node?.kind === "auto" && node.rest) return { kind: "auto", rest: true, said, firedIds };
  }
  // Where the app looks for no best move (`MoveAdvisor`) its step is the
  // game's Auto.
  if (d.action === "best" && !providers.moveAdvisor.offered(boardIsPvp(snapshot)))
    return { kind: "auto", said, firedIds };
  if (d.action === "best") {
    const node = findNode(plan.nodes, d.nodeId);
    const best = await bestMove(unit, snapshot, opts.session ?? null, {
      plan,
      ...(opts.fight?.turnClockS != null && { turnClockS: opts.fight.turnClockS }),
      ...(opts.fight?.turnAt != null && { turnAt: opts.fight.turnAt }),
      ...(node?.kind === "best" && node.aim ? { aim: node.aim } : {}),
      ...opts.best,
    }).catch(() => {
      say?.log(say.t("battleRun.logBestFailed", { name: markName(fullName(unit)) }));
      return null;
    });
    const b = best?.best;
    if (!best || !b) return { kind: "auto", said, firedIds, ...(best ? { best } : {}) };
    say?.log(
      say.t("battleRun.logBestTried", {
        name: markName(fullName(unit)),
        moves: best.moves
          .map(
            (m) =>
              `A${m.liveIndex + 1}→${fullName(m.target)} ${m.value == null ? "-" : fixed(m.value, 2)}`,
          )
          .join(", "),
      }),
    );
    return {
      kind: "cast",
      skill: b.skill,
      liveIndex: b.liveIndex,
      target: b.target,
      said: castSaid(b.skill, b.liveIndex, b.target),
      firedIds,
      best,
    };
  }
  if (d.action !== "cast") return { kind: "auto", said, firedIds };
  // The LIVE kit's index — a plan's index counts both of a Mythical's
  // forms, the live kit only the current one.
  const idx = d.liveIndex;
  // Aim at a LEGAL side: the engine throws (and the game pops its own
  // error dialog) if e.g. an ally buff is cast at an enemy. The tree's own
  // target wins when it resolved one; otherwise the skill's side decides —
  // enemy skills at the first living enemy, support at self.
  let target = d.target;
  const kitEntry = s
    ? (await loadKit(unit.type_id)).find((k) => k.type_id === s.type_id)
    : undefined;
  const side = kitEntry?.side;
  // Ally Protection, an HP swap: legal on any ally BUT the caster.
  const excludesSelf = kitEntry?.excludesSelf === true;
  const openEnemies = aimable(enemies, kitEntry?.seesVeil);
  // LAST GATE before the engine: a target on the wrong side builds a
  // command the battle loop then throws on, which ends the fight (Edge of
  // Death @ a living ally).
  if (target && side) {
    if (
      !legalTarget(side, excludesSelf, unit, target, allies) ||
      (side === "enemy" && !openEnemies.includes(target))
    ) {
      say?.log(
        say.t("battleRun.logIllegalTarget", {
          name: markName(fullName(unit)),
          target: markName(fullName(target)),
        }),
      );
      // Fall through to the side's own fallback below; with nothing legal
      // there either, the cast is dropped and the turn goes to auto.
      target = null;
    }
  }
  if (!target && s) {
    // The ally that fell first (lowest slot), and a living ally other than
    // the caster — the caster herself only where the skill allows her.
    const firstFallen = () => allies.filter(isRevivable).sort((a, b) => a.slot - b.slot)[0] ?? null;
    const livingAlly = () => aliveAllies.find((u) => u !== unit) ?? (excludesSelf ? null : unit);
    target =
      side === "ally"
        ? // A blind support fallback aims at a LIVING ally: this is the
          // "the tree named no target" path, not a revive, and the plan
          // says nothing about wanting a corpse.
          // …and never the caster when the skill refuses it: with no one
          // else standing there is no legal target, so the turn flicks.
          livingAlly()
        : side === "deadAlly"
          ? // A revive wants a CORPSE, and nothing else is legal — with
            // nobody down the cast is dropped (auto flick) rather than
            // aimed at a living hero, which the engine throws on.
            firstFallen()
          : side === "anyAlly"
            ? // The fallen first (it is a revive); with nobody down its
              // buffs still land, so a living ally takes it.
              (firstFallen() ?? livingAlly())
            : side === "selfcast"
              ? excludesSelf
                ? null
                : unit
              : (openEnemies[0] ?? null);
  }
  if (s && target) return { kind: "cast", skill: s, liveIndex: idx, target, said, firedIds };
  return { kind: "auto", said, firedIds };
}

/** How many refused moves BEST replaces in one turn before the game's Auto
 *  plays it: each search takes a turn's time. */
const REFUSED_TRIES = 2;

/** A cast as the Moves list says it: the skill's name (else its slot) and
 *  the target, where there is one. */
function castSaid(
  skill: BattleSkill | undefined,
  liveIndex: number,
  target: BattleUnit | null | undefined,
): DecisionSaid {
  return {
    kind: "cast",
    skill: skill?.name ?? `A${liveIndex + 1}`,
    ...(target ? { target: fullName(target) } : {}),
  };
}

/**
 * The turn as a play-ahead PLAYED it (`MoveChoice.pick`, src/playAhead.ts),
 * on the live board: the shadow's board is the live one, ids and all, so the
 * same skill at the same unit is the same move. Null when the live board does
 * not hold them — then the plan decides afresh.
 */
export function playedChoice(
  unit: BattleUnit,
  snapshot: BattleSnapshot,
  m: MoveChoice,
): TurnChoice | null {
  const said: DecisionSaid = { kind: "nothingFired" };
  if (!m.pick) return { kind: "auto", said, firedIds: m.skillPriorities };
  const { skillTypeId, targetId, targetOwnerId } = m.pick;
  const kit = kitSkills(unit);
  const liveIndex = kit.findIndex((s) => s.type_id === skillTypeId);
  const target = snapshot.teams
    .flatMap((t) => t.units)
    .find((u) => u.id === targetId && u.owner_id === targetOwnerId);
  if (liveIndex < 0 || !target) return null;
  const skill = kit[liveIndex];
  return {
    kind: "cast",
    skill,
    liveIndex,
    target,
    said: castSaid(skill, liveIndex, target),
    firedIds: m.skillPriorities,
  };
}

/**
 * Plays ONE turn for `unit`.
 *
 * With a plan, the team tree decides for this actor (`decideTurn`); a cast
 * that will not fire falls through to the auto flick, so a blocked skill
 * never wedges the fight. Without a plan (or when nothing in it names this
 * champion), the flick IS the turn — the game plays them exactly as it
 * would if we were not here.
 *
 * Returns `"giveUpRefused"` when a give-up was tried and did not land, so the
 * loop can latch it — the tree would decide giveup again next turn, and
 * re-invoking the unverified GiveUp (with its ~6s dialog poll) every turn is
 * exactly the hammering the battle-engine safety rules forbid.
 */
export async function playTurn(
  unit: BattleUnit,
  snapshot: BattleSnapshot,
  plan: TeamPlan | null,
  log: TurnLog,
  opts: {
    /** The log lines a user reads come from the catalog. */
    t: TranslateFn;
    allowGiveUp?: boolean;
    fight?: FightContext;
    /** The plan's word on this turn, for the move list. */
    onDecision?: (decision: Decision) => void;
    /** A cast of the plan's that LANDED — what a `casts` condition counts. */
    onCast?: (skill: BattleSkill) => void;
    /** This turn as a play-ahead by this plan played it: played as it
     *  was played ahead (`playedChoice`), instead of decided again. */
    playedAhead?: MoveChoice | null;
    /** The plan's GIVE UP skill priority gave the fight up, and the give-up LANDED. */
    onGaveUp?: (skillPriorityId: string | null) => void;
    /** False once the run was stopped: a turn decided after Stop (a BEST
     *  search cut short) presses nothing. */
    armed?: () => boolean;
    /** A Live Arena turn's `[la turn]` line, filled as the turn is played. */
    la?: LaTurn;
  },
): Promise<"giveUpRefused" | undefined> {
  let giveUpRefused = false;
  const { t, la } = opts;

  if (plan && plan.nodes.length) {
    const { allies, enemies } = evalTeams(snapshot);
    const played = opts.playedAhead ? playedChoice(unit, snapshot, opts.playedAhead) : null;
    if (played) log(t("battleRun.logPlayedAhead", { name: markName(fullName(unit)) }));
    let estimates = null;
    // Only a plan that READS a damage number pays for one: the exact answer
    // is a shadow cast per skill, about a second each, and it was paid on
    // every turn of every plan (8–10 s a turn).
    if (!played && planReadsEstimates(plan) && providers.planReader.estimates(boardIsPvp(snapshot)))
      try {
        estimates = await damageFor(
          unit,
          enemies,
          allies,
          snapshot.in_battle && snapshot.active_hero_id === unit.id,
        );
      } catch {
        // est-based conditions read as unknown
      }
    const decide = (refused: ShadowPick[]) =>
      decideTurn(unit, snapshot, plan, {
        estimates,
        fight: opts.fight,
        say: { log, t },
        best: { refused },
      });
    const say = (choice: TurnChoice) =>
      // Fired when a skill priority of the plan decided the turn, an explicit
      // Auto one too, whether decided here or played from a play-ahead.
      opts.onDecision?.({
        ...choice.said,
        fired: choice.firedIds.length > 0,
        ...(choice.best && { best: bestSummary(choice.best) }),
      });
    let choice = played ?? (await decide([]));
    // STOPPED while it decided: the search was cut, and nothing is pressed.
    if (opts.armed?.() === false) return;
    say(choice);
    if (choice.kind === "giveup") {
      if (la) la.end = "giveup";
      if (opts.allowGiveUp === false) {
        log(t("battleRun.logPlanGiveUpRefused", { name: markName(fullName(unit)) }));
      } else {
        const rep = await api.battleGiveUp();
        const name = markName(fullName(unit));
        log(
          rep.ended
            ? t("battleRun.logPlanGiveUp", { name })
            : t("battleRun.logPlanGiveUpMissed", { name, detail: uiMsg(t, rep.detail) }),
        );
        if (rep.ended) {
          opts.onGaveUp?.(actedSkillPriorityId(plan.nodes, choice.firedIds));
          return;
        }
        // The game refused (or we could not see it end) — keep the fight
        // moving rather than stranding this champion's turn, and tell the
        // loop so it never calls GiveUp again this fight.
        log(t("battleRun.logGiveUpMissed"));
        giveUpRefused = true;
      }
    }
    // The game's Auto for the rest of the battle: turned on, and the run's
    // loop presses nothing while it is on.
    if (choice.kind === "auto" && choice.rest) {
      if (la) la.end = "auto";
      await api.battleAutoOn();
      log(t("battleRun.logAutoRest", { name: markName(fullName(unit)) }));
      return giveUpRefused ? "giveUpRefused" : undefined;
    }
    // A move of BEST's the game refuses is looked for again without it.
    const refused: ShadowPick[] = [];
    while (choice.kind === "cast") {
      const { skill: s, liveIndex: idx, target } = choice;
      if (la)
        la.sent = {
          a: idx + 1,
          skillTypeId: s.type_id,
          ms: Date.now() - (opts.fight?.turnAt ?? Date.now()),
        };
      const rep = await api.battleCast(idx, s.type_id, target.id, fullName(target));
      if (la) {
        la.end = rep.acted ? "cast" : rep.refused ? "refused" : "missed";
        la.detail = rep.acted ? undefined : rep.detail;
      }
      log(
        t("battleRun.logCast", {
          name: markName(fullName(unit)),
          skill: markName(s.name ?? `A${idx + 1}`),
          target: markName(fullName(target)),
          detail: rep.detail,
        }),
      );
      if (rep.acted) {
        opts.onCast?.(s);
        return giveUpRefused ? "giveUpRefused" : undefined;
      }
      if (rep.refused && choice.best && refused.length < REFUSED_TRIES) {
        log(
          t("battleRun.logCastRefused", {
            skill: markName(s.name ?? `A${idx + 1}`),
            target: markName(fullName(target)),
          }),
        );
        refused.push(pickOf(s, target));
        if (la) la.refused = refused.length;
        choice = await decide([...refused]);
        if (opts.armed?.() === false) return;
        say(choice);
        continue;
      }
      log(t("battleRun.logCastMissed"));
      break;
    }
  }

  if (!plan?.nodes.length) opts.onDecision?.({ kind: "notInPlan", fired: false });
  // A cast that went wrong keeps its reason; the game's Auto plays the turn.
  if (la && !la.end) la.end = "auto";
  const rep = await api.battleFlickAuto();
  log(
    t(plan?.nodes.length ? "battleRun.logAuto" : "battleRun.logNotInPlan", {
      name: markName(fullName(unit)),
      detail: rep.detail,
    }),
  );
  return giveUpRefused ? "giveUpRefused" : undefined;
}

/** The ally whose turn it is, or null when the game is not waiting on one. */
export function activeAlly(snapshot: BattleSnapshot): BattleUnit | null {
  const my = snapshot.teams.find((t) => t.is_player);
  return (my?.units ?? []).find((u) => isActiveHero(snapshot, u)) ?? null;
}

/**
 * The LIVE fight's trials — the one reader every live surface asks (the
 * Battle screen, the play-ahead card, the plan's live preview, the runner).
 * Read again only when `at` moved (the caller's clock: a turn, a recorded
 * move); `at` "" is no fight, and a fight whose place has none is never read.
 *
 * AN EMPTY READ IS NOT AN ANSWER where the place HAS trials: the bridge hands
 * back an empty list when the game was busy, exactly as outside the Chimera,
 * so what was read before stands and the next call asks again. The runner
 * used to take the first empty read as "no trials here" for the whole fight,
 * and every trial step read unknown after it.
 */
export function liveTrials(readTrials = () => api.battleTrials()) {
  let readAt = "";
  let held: TrialState | null = null;
  return async (at: string, snap: BattleSnapshot | null): Promise<TrialState | null> => {
    const has = boardHasTrials(snap);
    if (at === "" || has === false) {
      readAt = at;
      held = null;
      return null;
    }
    if (at === readAt) return held;
    const read = await readTrials().catch(() => null);
    if (!read || (!read.length && has)) return held;
    readAt = at;
    held = trialStateOf(read);
    return held;
  };
}

/** Why a run loop stopped, for the caller's log. `reached`: the drive's own
 *  stop came up, and the turn of ours it came up on is left standing.
 *  `lost`: the game stopped answering for `LOST_MS` — the battle's state is
 *  unknown, so it is neither over nor stopped. */
export type RunEnd = "battleOver" | "stopped" | "neverStarted" | "reached" | "lost" | "stalled";

/** A fight the GAME plays that shows no progress (turn count, screen state)
 *  for this long has stalled: the leg ends as failed (`stallWatch`). */
export const STALL_MS = 10 * 60_000;

/** The stall rule as a pure function of the clock: `seen(key, now)` is true
 *  once `key` (the fight's progress, say turns + screen) has stood unchanged
 *  for `STALL_MS`. `reset(now)` restarts the wait (a run the user paused). */
export function stallWatch(startMs: number) {
  let key = "";
  let since = startMs;
  return {
    seen(k: string, now: number): boolean {
      if (k !== key) {
        key = k;
        since = now;
      }
      return now - since >= STALL_MS;
    },
    reset(now: number) {
      since = now;
    },
  };
}

/**
 * How long the game may go without answering a battle read before the loop
 * gives up on it. A read that fails is NOT a closed HUD: the game froze for
 * 7 s mid-battle, the one failed read ended the fight, and a Chimera battle
 * still running was judged and "accepted". A
 * freeze is waited out; a game that stays silent this long has closed.
 */
export const LOST_MS = 60_000;
/** The values every "the game did not answer" message takes, so the
 *  text says `LOST_MS` and never spells it out. */
export const silentFor = { seconds: LOST_MS / 1000 };

/** Tracks how long reads have been failing in a row: `failed()` says whether
 *  the game has been silent for `LOST_MS`, `answered()` resets it. */
export function silence(now = () => Date.now()) {
  let since: number | null = null;
  return {
    failed: () => now() - (since ??= now()) >= LOST_MS,
    answered: () => {
      since = null;
    },
  };
}

/**
 * How long to wait for the battle HUD to appear before giving up on a fight
 * that was just started. The scene load is well past the 2s the start call
 * itself waits for, and a loop that treated "no HUD yet" as "fight over"
 * declared victory before the first turn.
 */
const HUD_WAIT_MS = 30_000;
// One small HUD read; the wait after a turn of ours is dead time on top of
// the game's own animation, so it is kept short.
const POLL_MS = 350;
/** How often a fight the game's Auto plays is read for the live row. */
const AUTO_READ_MS = 1000;

/**
 * Drives every ally turn until the battle ends or `armed()` goes false.
 *
 * `planFor` hands over the team tree for each turn — null leaves that
 * champion entirely to the player.
 */
export async function runTurns(opts: {
  armed: () => boolean;
  /** PAUSED: a turn of ours is left standing — nothing is read, judged or
   *  played — until this says false again. A manual fight waits for its input
   *  as long as it takes; the enemy's moves before our next turn still land. */
  paused?: () => boolean;
  planFor: (
    unit: BattleUnit,
    snapshot: BattleSnapshot,
  ) => TeamPlan | null | Promise<TeamPlan | null>;
  /** Skip a champion entirely (the single-plan editor leaves others manual). */
  skip?: (unit: BattleUnit) => boolean;
  /** The battle goal: its DURING lane is checked on every allied turn before the
   *  plan acts (a satisfied rule gives the fight up), its named conditions
   *  read where its lines stand for them. */
  aim?: BattleGoal;
  /** The log lines a user reads, a fired rule and a failed turn's error
   *  come from the catalog. */
  t: TranslateFn;
  /** The play-ahead guard of a play-ahead battle: asked on every allied
   *  turn after the during lane and before the plan acts; a verdict that
   *  says so gives the fight up. */
  beforeTurn?: () => Promise<{
    giveUp: boolean;
    /** HOLD the turn: nothing is played, and the guard is asked again on the
     *  next poll. A manual fight waits for its input as long as it takes. */
    hold?: boolean;
  }>;
  /** The Chimera trials as they stand, each time they are read. */
  onTrials?: (trials: TrialState) => void;
  /** Where the fight's boards are kept, one per turn of ours — the caller's
   *  own array where it wants them after the fight (the at-end lane reads
   *  what "ever" happened off them). */
  timeline?: BattleSnapshot[];
  /** A turn came up: ours to play, or (`auto`) one the game's Auto plays,
   *  read about once a second so the live row still follows the fight. `turn`
   *  is the battle turn, as the decisions are keyed; `damage` is what our side
   *  has dealt so far. */
  onTurn?: (turn: number, damage: number, auto?: boolean) => void;
  /** The battle goal's during lane gave the fight up, and the give-up LANDED; the
   *  rule as words, and its id. */
  onBattleGoalGaveUp?: (rule: string, ruleId: string) => void;
  /** The plan's GIVE UP skill priority gave the fight up, and the give-up LANDED. */
  onPlanGaveUp?: (skillPriorityId: string | null) => void;
  /** The guard's give-up LANDED — the fight is over by its word. Not called
   *  when the game refused it: that fight plays on to a result of its own. */
  onGuardGaveUp?: () => void;
  /** The plan's or the battle goal's word on a turn, keyed by the battle turn. */
  onDecision?: (turn: number, decision: Decision) => void;
  log: TurnLog;
  /** Resolves after `ms`; injected so a caller can cancel its own timer. */
  wait: (ms: number) => Promise<void>;
  /** Stop after the first turn played (the editor's "once"). */
  once?: boolean;
  /** A Live Arena battle: every turn has the game's clock
   *  (`liveTurnClockS`). */
  liveArena?: boolean;
  /** A Tag Team series: a give-up loses one battle and the HUD stays up for
   *  the next (SSOT `tagTeamResult._betweenRoundsComment`), so a give-up
   *  that reads as refused landed — never latched. */
  series?: boolean;
  /** This turn of ours as a play-ahead played it, where one stands — then
   *  it is played as it was played ahead (`playTurn`'s `playedAhead`). */
  playedAhead?: (unit: BattleUnit, snapshot: BattleSnapshot) => Promise<MoveChoice | null>;
  /** Where driving stops by itself: the turn of ours it comes up on is left
   *  standing, as Stop leaves it. */
  stop?: DriveStop;
}): Promise<RunEnd> {
  const reached = opts.stop ? driveStopCheck(opts.stop) : null;
  // The HUD is not up the moment a fight starts — the scene has to load. Until
  // it has been seen ONCE, a missing HUD means "not yet", not "over".
  let sawHud = false;
  // When the HUD was first seen (Live Arena's `[la turn] start` line).
  let hudAt: number | null = null;
  let laStarted = false;
  let waited = 0;
  // Continue was pressed on the game's own pause: the fight HAS started, so
  // a HUD that never comes back is its end, not a battle that never began.
  let resumed = false;
  // Fight-wide context, accumulated across the loop: the metrics that read
  // beyond the current turn have no other source.
  const startedAt = Date.now();
  const timeline: BattleSnapshot[] = opts.timeline ?? [];
  const casts: CastRecord[] = [];
  const trialsFor = liveTrials();
  // One refused GiveUp latches for the whole fight — the tree would decide it
  // again every turn, and the call is unverified live (see playTurn).
  let giveUpRefused = false;
  // Gives the fight up on somebody's word (the battle goal's during lane, the
  // play-ahead guard) and says so on the decision line; true when it landed.
  const giveUp = async (
    snap: BattleSnapshot,
    said: (detail?: UiMsg) => DecisionSaid,
  ): Promise<boolean> => {
    const rep = await api.battleGiveUp();
    const d = said(rep.detail);
    opts.onDecision?.(decisionTurn(snap), { ...d, fired: true });
    opts.log(decisionWords(opts.t, d));
    if (!rep.ended && !opts.series) giveUpRefused = true;
    return rep.ended;
  };
  // The battle so far, as a turn reads it now.
  // `turnAt`: when the turn of ours it is read for was seen; absent for a
  // search ahead, whose turn is not up yet.
  const fightNow = (trials: FightContext["trials"], turnAt?: number): FightContext => {
    const elapsedS = (Date.now() - startedAt) / 1000;
    return {
      timeline,
      elapsedS,
      ...(opts.liveArena && { turnClockS: liveTurnClockS(elapsedS) }),
      // Every place's: only a turn clock counts from it (`turnDue`) —
      // Live Arena's, or a place's fixed one (the Abyss Devourer).
      ...(turnAt != null && { turnAt }),
      // Only the result screen knows it, and the loop stops before then.
      outcome: null,
      trials,
      casts,
    };
  };
  const quiet = silence();
  const clock = turnClock();
  let autoReadAt = 0;
  while (opts.armed()) {
    const pollAt = Date.now();
    clock.poll(pollAt);
    // A read that did not get through says nothing about the HUD: poll
    // again, and only a game silent for `LOST_MS` ends the loop.
    let hud: Awaited<ReturnType<typeof api.battleHudInput>>;
    try {
      hud = await api.battleHudInput();
      clock.hudRead(Date.now() - pollAt);
      quiet.answered();
    } catch (err) {
      // The last error is the evidence of why the game went silent.
      if (quiet.failed()) {
        opts.log(uiMsgFromError(opts.t, err));
        return "lost";
      }
      await opts.wait(POLL_MS);
      continue;
    }
    // A turn of ours stood on this poll: nothing to search ahead for.
    let ours = false;
    try {
      if (hud.open) {
        sawHud = true;
        hudAt ??= pollAt;
      } else {
        if (sawHud) return "battleOver";
        waited += POLL_MS;
        if (waited >= HUD_WAIT_MS) return resumed ? "battleOver" : "neverStarted";
      }
      // The game paused itself near its turn cap: Continue, unless Paused.
      if (hud.turn_limit_pause && !opts.paused?.()) {
        // The HUD answers again a beat after Continue: until it does, a
        // missing HUD is "not yet", as at the start — never the fight's end.
        if (await api.battleResumeTurnLimit()) {
          sawHud = false;
          waited = 0;
          resumed = true;
        }
        await opts.wait(POLL_MS);
        continue;
      }
      if (hud.open && hud.waiting && !hud.auto && !opts.paused?.()) {
        clock.ready(Date.now());
        const snap = await api.battleState();
        clock.lap("board");
        timeline.push(snap);
        const actor = activeAlly(snap);
        if (actor && !opts.skip?.(actor)) {
          ours = true;
          if (reached?.(snap)) return "reached";
          opts.onTurn?.(decisionTurn(snap), damageDealt(snap));
          const trials = await trialsFor(String(snap.current_turn), snap);
          clock.lap("trials");
          if (trials) opts.onTrials?.(trials);
          // The game's clock was running when the HUD was asked: it counts
          // from that poll. Live Arena's first turn counts from the run's
          // start: its clock ran before the app saw the turn.
          const fight = fightNow(
            trials,
            opts.liveArena && snap.current_turn === 1 ? startedAt : pollAt,
          );
          // The aim first: a satisfied during rule ends the fight instead
          // of playing the turn. One refused GiveUp latches, as below.
          if (opts.aim?.battleGoal.during.length && !giveUpRefused) {
            const { allies, enemies } = evalTeams(snap);
            const trace = evaluateRules(
              opts.aim.battleGoal.during,
              {
                unit: actor,
                allies,
                enemies,
                snapshot: snap,
                estimates: null,
                fight,
              },
              opts.aim.named,
            );
            if (trace.fired && !opts.paused?.()) {
              const rule = ruleCondText(opts.t, trace.fired, opts.aim.named);
              const said = (detail?: UiMsg): DecisionSaid => ({
                kind: "battleGoalGiveUp",
                rule,
                ...(detail && { detail }),
              });
              if (await giveUp(snap, said)) {
                opts.onBattleGoalGaveUp?.(rule, trace.fired.id);
                return "battleOver";
              }
            }
          }
          // Then the guard: a battle played ahead that would miss the battle goal
          // is given up here, to be retried, rather than played to its loss.
          // One refused GiveUp latches, as above.
          clock.lap("during rules");
          if (opts.beforeTurn && !giveUpRefused) {
            const v = await opts.beforeTurn();
            clock.lap("play-ahead check");
            const said = (detail?: UiMsg): DecisionSaid => ({
              kind: "aheadGiveUp",
              ...(detail && { detail }),
            });
            // PAUSED while it asked: nothing is pressed until Resume.
            if (opts.paused?.()) {
              await opts.wait(POLL_MS);
              continue;
            }
            if (v.giveUp && (await giveUp(snap, said))) {
              opts.onGuardGaveUp?.();
              return "battleOver";
            }
            // Not yet cleared to play: the turn stands, and this comes round
            // again on the next poll.
            if (v.hold) {
              await opts.wait(POLL_MS);
              continue;
            }
          }
          // The plan first: where both read the team, a failed read fails the
          // turn here, before a play-ahead could quietly stand in for it.
          const plan = await opts.planFor(actor, snap);
          clock.lap("plan");
          const playedAhead = await opts.playedAhead?.(actor, snap).catch(() => null);
          clock.lap("played-ahead move");
          if (opts.paused?.()) {
            await opts.wait(POLL_MS);
            continue;
          }
          const la: LaTurn | undefined =
            opts.liveArena && fight.turnClockS != null
              ? { turn: decisionTurn(snap), seenMs: pollAt - startedAt, clockS: fight.turnClockS }
              : undefined;
          if (la && !laStarted) {
            laStarted = true;
            console.info(laStartLine(hudAt == null ? null : hudAt - startedAt, la.turn, la.seenMs));
          }
          const played = await playTurn(actor, snap, plan, opts.log, {
            t: opts.t,
            playedAhead,
            allowGiveUp: !giveUpRefused,
            fight,
            onDecision: (decision) => opts.onDecision?.(decisionTurn(snap), decision),
            onCast: (skill) => casts.push({ unitId: actor.id, skillTypeId: skill.type_id, snap }),
            onGaveUp: opts.onPlanGaveUp,
            armed: opts.armed,
            la,
          });
          if (la)
            logLaTurn(
              la,
              actor.id,
              kitSkills(actor).map((k) => k.type_id),
            );
          clock.lap("cast");
          clock.cast(decisionTurn(snap));
          if (played === "giveUpRefused" && !opts.series) giveUpRefused = true;
          if (opts.once) return "stopped";
        }
      } else if (hud.open && hud.auto && pollAt - autoReadAt >= AUTO_READ_MS) {
        // The game's Auto plays: nothing to decide, but the live row still
        // follows the fight's turn and damage.
        autoReadAt = pollAt;
        // Only the row reads it: a read that fails waits for the next one
        // rather than writing an error line every second.
        const snap = await api.battleState().catch(() => null);
        if (snap) opts.onTurn?.(decisionTurn(snap), damageDealt(snap), true);
      }
      // No turn of ours to play: BEST searches the next one ahead while the
      // enemy is up (`src/bestAhead.ts`), never taking the shadow from
      // anything else.
      const seen = timeline[timeline.length - 1];
      const looks = !!seen && providers.moveAdvisor.offered(boardIsPvp(seen));
      if (!ours && hud.open && !hud.auto && !opts.paused?.() && !opts.once && looks) {
        searchAhead({ planFor: opts.planFor, fight: () => fightNow(null) });
      }
    } catch (err) {
      opts.log(uiMsgFromError(opts.t, err));
    }
    await opts.wait(POLL_MS);
  }
  return "stopped";
}

/** A turn's decision, in words — the one place a `Decision` becomes a line. */
export function decisionWords(t: TranslateFn, d: DecisionSaid): string {
  switch (d.kind) {
    case "cast":
      return d.target == null
        ? t("decision.cast", { skill: markName(d.skill) })
        : t("decision.castAt", { skill: markName(d.skill), target: markName(d.target) });
    case "planGiveUp":
      return t("decision.planGiveUp");
    case "nothingFired":
      return t("decision.nothingFired");
    case "notInPlan":
      return t("decision.notInPlan");
    // A landed give-up needs no reason; one that did not says why.
    case "battleGoalGiveUp":
      return d.detail
        ? t("decision.battleGoalGiveUpMissed", { rule: d.rule, detail: uiMsg(t, d.detail) })
        : t("decision.battleGoalGiveUp", { rule: d.rule });
    case "aheadGiveUp":
      return d.detail
        ? t("decision.aheadGiveUpMissed", { detail: uiMsg(t, d.detail) })
        : t("decision.aheadGiveUp");
  }
}

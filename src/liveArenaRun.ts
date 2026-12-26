// PLAYING A LIVE ARENA LEG: collect the quest rewards that are ready, then
// battle after battle — a search (one token), the draft played from the
// team placed at Live Arena (src/keyLegs.ts `LiveArenaStep`), the battle on
// Auto, its result — until the leg's count, the tokens or the window run
// out. The draft itself is the backend's (autopilot::live_arena::draft):
// every turn has a clock, so it is answered there, in one call.

import { loadStored } from "./storage";
import { planRoles } from "./liveRoles";
import {
  api,
  ARENA_LOG_FAMILY,
  uiMsgFromError,
  type LiveDraftOutcome,
  type LiveDraftPlan,
  type LiveResult,
} from "./api";
import {
  battlesToday,
  decodeArenaLog,
  draftReachedBattle,
  gemsToday,
  liveBattle,
} from "./arenaLog";
import { gemsForRefill, learnFromConfig, pvpWay, refillTerms, sessionClock } from "./arenaPlan";
import { battleOnScreen, handAutoOver } from "./battleGate";
import { MINUTE_MS } from "./timeUnits";
import { sleep } from "./uiSession";
import { heroAura, loadHeroAuras } from "./champIdentity";
import { baseTypeId } from "./heroKind";
import { sameChamp } from "./kits";
import type { KeyLegCtx, KeyLegEnding } from "./keyLegRun";
import { liveBanOrder, liveLeaderOrder, liveLegTeam, type LiveArenaStep } from "./keyLegs";
import { auraClausesOf, type Team } from "./optimizer/model";
import { withoutRetries, type FieldedTeam } from "./plans";
import { fieldTeam } from "./teamFight";

/** How long a search may wait for an opponent before it is called off. */
export const FIND_WAIT_MS = 3 * MINUTE_MS;
/** The longest a draft lasts: six turns of a minute and two of half one. */
export const DRAFT_LIMIT_MS = 10 * MINUTE_MS;
/** The longest a battle is waited for (the game ends one at 30 minutes). */
const BATTLE_WAIT_MS = 35 * MINUTE_MS;
/** One look at the battle. */
export const FINISH_LOOK_MS = 5_000;
/** Searches in a row without an opponent before the leg gives up. */
const MAX_EMPTY_SEARCHES = 2;

/** The battles a quest line counts so far: '3/5' → 3; 0 unread. */
const questCount = (progress: string) => Number(/^\s*(\d+)/.exec(progress)?.[1] ?? 0);

export async function runLiveArena(step: LiveArenaStep, ctx: KeyLegCtx): Promise<KeyLegEnding> {
  const { t } = ctx;
  const team = liveLegTeam(step, ctx.data.teams);
  // The draft takes the pick order's roles first (src/liveRoles.ts), then
  // the members in their order.
  const pool = (team?.order ?? []).filter((h) => ctx.champById.has(h));
  if (!team || !pool.length) {
    ctx.note(t("keyLeg.laNoTeam", { page: t("nav.teams") }));
    return "cantStart";
  }
  const typeOf = (h: number) => {
    const ty = ctx.champById.get(h)?.typeId;
    return ty == null ? undefined : baseTypeId(ty);
  };
  // The plan, decided once from the team's draft (`battle.live`): its
  // calls, whom it bans, who leads.
  const live = team.battle.live;
  const log = decodeArenaLog(
    await loadStored({ account: ctx.data.accountId }, ARENA_LOG_FAMILY).catch(() => null),
  );
  // Weighed as the arena chances are (Settings › Arena).
  const config = await api.getConfig().catch(() => null);
  const bans = liveBanOrder(
    live.bans.map((b) => baseTypeId(b.type_id)),
    log.battles,
    log.leftOut,
    learnFromConfig(config, Date.now()),
  );
  // Auras by each champion's own type id: an ascension can bring one.
  const ownType = (h: number) => ctx.champById.get(h)?.typeId;
  const types = [...new Set(pool.flatMap((h) => ownType(h) ?? []))];
  await loadHeroAuras(types).catch(() => {});
  const plan: LiveDraftPlan = {
    pool,
    roles: planRoles(live, pool),
    rolesEach: live.fill === "each",
    bans,
    leaders: liveLeaderOrder(pool, live.leaderIds, (h) =>
      auraClausesOf(heroAura(ownType(h) ?? -1)),
    ),
    calls: live.calls.flatMap((c) => {
      // THEN names members by type: the first member of that kind picks or
      // leads (a draft fields one of a kind); a ban names theirs.
      const ids = c.champs.flatMap((ref) => {
        const ty = baseTypeId(ref.type_id);
        if (c.then === "ban") return [ty];
        const h = pool.find((x) => typeOf(x) === ty);
        return h == null ? [] : [h];
      });
      return ids.length && c.lines.length
        ? [
            {
              or: c.op === "or",
              lines: c.lines.map((l) =>
                "champs" in l
                  ? {
                      ...l,
                      champs: l.champs.map((x) => ({ ...x, type_id: baseTypeId(x.type_id) })),
                    }
                  : l,
              ),
              then: c.then,
              ids: [...new Set(ids)],
            },
          ]
        : [];
    }),
  };
  // The battle plan plays when the leg says so and there is one; BEST
  // needs none; else the game's Auto.
  const how = pvpWay(step.how);
  const byPlan = how === "best" || (how === "plan" && team.battle.plan.length > 0);
  /** The pool wears its saved gear — once, before the first search, and
   *  only once Live Arena is open with a token: a closed arena equipped its
   *  pool all the same and took pieces off other teams for nothing. */
  let geared = false;

  const claim = async () => {
    const n = await api.liveArenaClaim(step.seasonRewards).catch(() => 0);
    if (n > 0) ctx.note(t("keyLeg.laClaimed", { count: n }));
  };
  let played = 0;
  let gemsSpent = 0;
  let lastPrice = 0;
  // What the day already holds when the leg starts; this run's add on top.
  // ponytail: read once, so a run across 00:00 UTC still counts yesterday's.
  const startMs = Date.now();
  const loggedToday = battlesToday(log, "live", startMs);
  const gemsBefore = gemsToday(log, startMs, "live");
  let empty = 0;
  /** The last search met no token, whatever the count read. */
  let noTokens = false;
  const ended = (e: KeyLegEnding): KeyLegEnding => (e === "cantStart" && played ? "done" : e);
  await claim();
  for (;;) {
    await ctx.hold();
    // No `ctx.between()`: a Live Arena session keeps the screen until it
    // ends. An arena leg whose free list came due plays after it (the
    // Classic leg pulled the game out of Live Arena between two battles).
    if (ctx.stopped()) return "you";
    if (step.times > 0 && !step.perDay && played >= step.times) return "done";
    const st = await api.liveArenaState().catch((e: unknown) => {
      ctx.note(uiMsgFromError(t, e));
      return null;
    });
    if (!st) return ended("failed");
    // The daily quest sees battles played by hand; the log, those past its five.
    if (
      step.times > 0 &&
      step.perDay &&
      Math.max(questCount(st.dailyBattles.progress), loggedToday + played) >= step.times
    )
      return "done";
    if (!st.open) {
      ctx.note(t("keyLeg.laClosed"));
      return ended("cantStart");
    }
    if ((st.tokens ?? 0) < 1 || noTokens) {
      noTokens = false;
      // The day's five battles give a refill: collected first.
      await claim();
      if (step.refill === "none") {
        ctx.note(t("routine.outOfTokens"));
        return ended("cantStart");
      }
      // How long the open session runs is the screen's own countdown; when
      // the arena opens next, the schedule's.
      const terms = refillTerms({
        gems:
          step.refill === "buy"
            ? gemsForRefill(
                Math.min(step.gemsPerDay - gemsBefore - gemsSpent, ctx.gemsLeft()),
                lastPrice,
              )
            : 0,
        withinHours: step.refillWithinHours,
        minSessionMinutes: step.minSessionMinutes,
        leftMin: st.timerSecs == null ? null : st.timerSecs / 60,
        nextOpenMin: sessionClock(st.periods, Date.now()).nextOpenMin,
      });
      try {
        const r = await api.liveArenaRefill(terms.gems, terms.heldWithinMinutes);
        if (r.gems > 0) {
          gemsSpent += r.gems;
          lastPrice = r.gems;
          await ctx.spendGems("live", r.gems);
        }
        ctx.note(r.item ? t("routine.refillUsed") : t("routine.refillBought", { gems: r.gems }));
      } catch (e) {
        ctx.note(
          terms.late
            ? t("routine.refillLate", { n: step.minSessionMinutes })
            : t("routine.outOfTokensWhy", { why: uiMsgFromError(t, e) }),
        );
        return ended("cantStart");
      }
      continue;
    }
    // Each battle's steps are the card's status, not lines of the log: the
    // battle itself is a row of Today (the arena log), so a line per step
    // repeated it four times over.
    if (!geared) {
      await ctx.wear(team.order, team);
      geared = true;
    }
    ctx.now(t("keyLeg.laSearching"), []);
    ctx.status(t("keyLeg.laSearching"));
    // Stop or Finish while searching calls the search off — unless the game
    // matched an opponent first: then the draft below is played as normal.
    const found = await ctx.search(
      () =>
        api.liveArenaFind(FIND_WAIT_MS, step.winStreakSignUp).catch((e: unknown) => {
          ctx.note(uiMsgFromError(t, e));
          return null;
        }),
      (r) => r === "noOpponent",
    );
    if (found == null) return ended("failed");
    if (found !== "draft" && ctx.stopped()) return "you";
    if (found === "notOpen") {
      ctx.note(t("keyLeg.laClosed"));
      return ended("cantStart");
    }
    if (found === "noTokens") {
      noTokens = true;
      continue;
    }
    if (found === "signUpNeeded" || found === "signUpFailed") {
      ctx.note(
        found === "signUpNeeded"
          ? t("keyLeg.laSignUpNeeded", { signUp: t("keyLeg.laWinStreakSignUp") })
          : t("keyLeg.laSignUpFailed"),
      );
      return ended("cantStart");
    }
    // Called off by the player while paused: not a search that found nobody.
    if (found === "noOpponent" && ctx.paused()) continue;
    if (found === "noOpponent") {
      ctx.note(t("keyLeg.laNoOpponent"));
      if (++empty >= MAX_EMPTY_SEARCHES) return ended("cantStart");
      continue;
    }
    empty = 0;
    ctx.now(t("keyLeg.laDrafting"), []);
    ctx.status(t("keyLeg.laDrafting"));
    const draftFrom = Date.now();
    const d = await api.liveArenaDraft(plan, DRAFT_LIMIT_MS).catch((e: unknown) => {
      ctx.note(uiMsgFromError(t, e));
      return null;
    });
    if (!d) return ended("failed");
    const battleFrom = Date.now();
    ctx.now(t("keyLeg.liveArena"), d.ours);
    ctx.status(t(byPlan ? "keyLeg.laBattlePlan" : "keyLeg.laBattle"));
    // An opponent who walked out of the draft leaves no battle to wait for:
    // its result is up already.
    const reached = draftReachedBattle(d.steps);
    // STOP in a draft or a match walks out of it: a loss.
    // No way out of a draft is known, so a Stop there gives the
    // battle up as soon as it comes up. Finish plays it out.
    let out = false;
    // Paused, the run starts held: the player has the battle, and Resume
    // hands it to the plan.
    if (byPlan && reached && !ctx.stopNow()) {
      const fielded = await fieldDrafted(team, d, ctx);
      // The run joins the battle the draft started and drives its turns; the
      // result is read below as on Auto. A Stop — ours, or the Battle page's —
      // gave the battle up there already.
      if (fielded) {
        const br = await ctx
          .play({
            ...fielded,
            how: { way: how === "best" ? "best" : "plan", superRaid: false, prePlay: "off" },
          })
          .catch((e: unknown) => {
            ctx.note(uiMsgFromError(t, e));
            return null;
          });
        out = br?.endReason === "you" && (ctx.stopNow() || !ctx.stopped());
      }
    }
    /** `ms`: how long the battle may take to come up — after a draft, a
     *  minute; during the match, it is up already (or over). */
    const walkOut = async (ms: number) => {
      out = true;
      ctx.note(t("keyLeg.laWalkedOut"));
      if (reached && (await battleUp(ms, () => false)))
        await api.stopBattle().catch((e: unknown) => ctx.note(uiMsgFromError(t, e)));
    };
    if (!out && ctx.stopNow()) await walkOut(HUD_WAIT_MS);
    const until = Date.now() + BATTLE_WAIT_MS;
    let r: LiveResult | null = null;
    // PAUSE HANDS THE BATTLE OVER: Auto is turned off once, then left as
    // the player sets it; Resume puts it back on.
    let handedOver = false;
    // Walked out: a few looks read the loss; it is not waited for.
    for (let outLooks = 0; !r && Date.now() < until;) {
      if (!out && ctx.stopNow()) await walkOut(1_000);
      const held = ctx.paused();
      handedOver = await handAutoOver(held, handedOver, (e) => ctx.note(uiMsgFromError(t, e)));
      r = await api.liveArenaFinish(FINISH_LOOK_MS, !held).catch(() => null);
      if (out && ++outLooks >= 3) break;
    }
    played += 1;
    // Its time to the result read, the same in the arena log and the leg's.
    const battleMs = r ? Date.now() - battleFrom : null;
    await ctx
      .recordBattle(
        liveBattle(d, r, {
          teamId: team.id,
          teamName: team.name,
          plan,
          byPlan,
          typeOf: (h) => ctx.champById.get(h)?.typeId,
          draftMs: battleFrom - draftFrom,
          battleMs,
          fights: await ctx.fightsSince(battleFrom),
          picked: d.ours.flatMap((h) => ctx.pickedBuild(h) ?? []),
        }),
      )
      .catch((e: unknown) => ctx.note(uiMsgFromError(t, e)));
    ctx.counted(r?.won ?? null, true, battleMs);
    // The result and its points are on the battle's row; only a result
    // that did not show is news for the log.
    if (r?.won == null) ctx.note(t("keyLeg.laUnread"));
    else ctx.status(t(r.won ? "keyLeg.laWon" : "keyLeg.laLost", { points: r.points ?? 0 }));
    // The Battle page's Stop ends the routine too, as at every other leg.
    if (out) return "you";
    await claim();
  }
}

/** How long the battle may take to come up after the draft. */
const HUD_WAIT_MS = 60_000;

/** Waits up to `ms` for the battle to come up; false when it did not, or
 *  `give` said to stop waiting. */
async function battleUp(ms: number, give: () => boolean): Promise<boolean> {
  const until = Date.now() + ms;
  while (Date.now() < until && !give()) {
    if (await battleOnScreen()) return true;
    await sleep(500);
  }
  return false;
}

/** The team as the battle has it: the drafted champions their ban left in,
 *  in the draft's order, its plan and way its own; null when the battle
 *  never came up. Only those four are fielded — a fifth slot the board does
 *  not have reads to the run as somebody else's battle. The run neither
 *  retries nor answers the result: the leg reads it. */
async function fieldDrafted(
  team: Team & { id: string },
  d: LiveDraftOutcome,
  ctx: KeyLegCtx,
): Promise<FieldedTeam | null> {
  if (!(await battleUp(HUD_WAIT_MS, ctx.stopNow))) return null;
  // Who fights is the board's word; their ban as the draft read it when the
  // board cannot be read.
  const board = (await api.battleState().catch(() => null))?.teams.find((tm) => tm.is_player);
  const order = d.ours.filter((h) => {
    const ty = ctx.champById.get(h)?.typeId;
    return board
      ? ty != null && board.units.some((u) => sameChamp(u.type_id, ty))
      : h !== d.theirBan;
  });
  const fielded = fieldTeam(team.id, { ...team, order }, ctx.champById, ctx.heroOf, ctx.t);
  return fielded && withoutRetries(fielded);
}

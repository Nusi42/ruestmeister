import { SURE_AFTER } from "../arenaPlan";
import gameSurface from "../gameSurface";
import { SILVER_USES, SILVER_WORDS } from "../keyLegs";
import * as shot from "../manualShots/routine";
import type { ManualLine, PageManual } from "../pageManual";
import { SHUTDOWN_ASK_MS } from "../routine";

const FOREST = gameSurface.keyLegs.grimForest;

export const ROUTINE_MANUAL: PageManual = {
  title: "manual.routine.title",
  tabs: [
    {
      label: "routine.legs",
      groups: [
        {
          shot: shot.ADD_SHOT,
          lines: [
            ["manual.routine.legs.what", { add: "routine.addStep" }],
            ["manual.routine.legs.kinds", { team: "routine.addTeam" }],
          ],
        },
        {
          heading: "manual.routine.legs.heading",
          shot: shot.STEPS_SHOT,
          lines: [
            "manual.routine.legs.edit",
            ["manual.routine.legs.now", { chances: "arena.tabChances" }, { arena: "nav.arena" }],
            ["manual.routine.legs.aside", { aside: "routine.setAside" }],
            "manual.routine.legs.locked",
            ["manual.routine.legs.more", { add: "routine.new" }],
          ],
          // In the menu of the button at the top left.
          elsewhere: ["routine.new"],
        },
        {
          heading: "manual.routine.log.heading",
          shot: shot.LOG_SHOT,
          lines: [
            ["manual.routine.legs.today", { log: "routine.logToday" }],
            ["manual.routine.log.fold", {}],
            [
              "manual.routine.log.days",
              { before: "routine.logDayBefore", pick: "routine.logPickDay" },
              { keep: "backup.routineLogKeep" },
            ],
            ["manual.routine.log.step", { steps: "routine.legs" }],
            ["manual.routine.log.now", { log: "routine.logToday" }],
            ["manual.routine.log.battle", { chances: "arena.tabChances" }, { arena: "nav.arena" }],
            ["manual.routine.log.picture", { copy: "arena.battleShot" }],
            ["manual.routine.log.run", { steps: "routine.legs" }],
          ],
          // Steps is a card of its own, drawn in the section above; Chances
          // is the Arena stats page's; the picture's row is in a battle's menu.
          elsewhere: ["routine.legs", "arena.tabChances", "arena.battleShot"],
        },
      ],
    },
    {
      label: "manual.routine.tab.run",
      groups: [
        {
          heading: "manual.routine.run.heading",
          shot: shot.PLAY_SHOT,
          lines: [
            ["manual.routine.run.play", { play: "routine.play" }],
            ["manual.routine.run.playAt", { play: "routine.play", playAt: "routine.startAtMenu" }],
            [
              "manual.routine.run.onlyStep",
              {
                only: "routine.playOnlyStep",
                restore: "routine.restoreGear",
                shutDown: "routine.onlyStepShutDown",
              },
            ],
            [
              "manual.routine.run.stop",
              { pause: "battleRun.pause", finish: "battleRun.finish", stop: "battleRun.stop" },
            ],
            "manual.routine.run.background",
            ["manual.routine.run.demonLord", { stop: "battleRun.stop" }],
            "manual.routine.run.yours",
          ],
          // A step's menu, the settings card below and the question at the start.
          elsewhere: [
            "routine.startAtMenu",
            "routine.playOnlyStep",
            "routine.restoreGear",
            "routine.onlyStepShutDown",
          ],
        },
        {
          heading: "routine.settingsTitle",
          shot: shot.SETTINGS_SHOT,
          lines: [
            [
              "manual.routine.cantStart.what",
              {
                cantStart: "routine.cantStart",
                skip: "routine.cantStartSkip",
                stop: "routine.cantStartStop",
              },
            ],
            ["manual.routine.cantStart.keys", { stop: "routine.cantStartStop" }],
            "manual.routine.cantStart.failed",
            ["manual.routine.restoreGear", { restore: "routine.restoreGear" }],
            ["manual.routine.gems", { gems: "routine.gemsPerDay" }],
            [
              "manual.routine.shutdown",
              {
                shutdown: "routine.shutdownOn",
                stop: "battleRun.stop",
                finish: "battleRun.finish",
              },
              { start: SHUTDOWN_ASK_MS.start / 1000, end: SHUTDOWN_ASK_MS.end / 1000 },
            ],
            [
              "manual.routine.shutdownEven",
              {
                cantStart: "routine.shutdownEven.cantStart",
                failed: "routine.shutdownEven.failed",
              },
            ],
            "manual.routine.shutdownWindows",
            ["manual.routine.shutdownLocked", { locked: "routine.shutdownEven.locked" }],
          ],
          // In the toolbar, drawn in the section above.
          elsewhere: ["battleRun.stop", "battleRun.finish"],
        },
        {
          heading: "manual.routine.gear.heading",
          shot: shot.GEAR_SHOT,
          lines: [
            ["manual.routine.gearEach", { gear: "arenaLeg.gearOn" }],
            ["manual.routine.gearTeam", { gearTeam: "keyLeg.gearTeam" }],
            "manual.routine.gearWhen",
            ["manual.routine.gearFailed", {}, { partial: "routine.statePartial" }],
          ],
        },
        {
          heading: "manual.routine.beside.heading",
          shot: shot.BACKGROUND_SHOT,
          lines: [
            [
              "manual.routine.beside",
              { background: "keyLeg.howBackground", autoClimb: "keyLeg.dtAutoClimb" },
            ],
            "manual.routine.besideSteps",
            "manual.routine.besideGear",
            "manual.routine.besideHeld",
          ],
        },
      ],
    },
    {
      label: "manual.routine.tab.fight",
      groups: [
        {
          shot: shot.MODES_SHOT,
          lines: [
            [
              "manual.routine.fight.who",
              {
                how: "arenaLeg.how",
                auto: "arenaLeg.howAuto",
                best: "teamFight.best",
                plan: "arenaLeg.howPlan",
              },
            ],
            "manual.routine.fight.where",
            ["manual.routine.fight.borrow", { plan: "arenaLeg.howPlan" }],
            ["manual.routine.fight.lost", { auto: "arenaLeg.howAuto" }],
            ["manual.routine.fight.ahead", { prePlay: "prePlay.label" }],
            [
              "manual.routine.fight.demonLord",
              { auto: "arenaLeg.howAuto", prePlay: "prePlay.label" },
              { quick: "arenaLeg.howQuick", search: "prePlay.search" },
            ],
          ],
        },
        {
          heading: "manual.routine.fight.limitHeading",
          shot: shot.LIMITS_SHOT,
          lines: [
            ["manual.routine.fight.retry", { retries: "keyLeg.dtRetries" }],
            ["manual.routine.fight.limit", { maxMinutes: "arenaLeg.maxMinutes" }],
          ],
        },
        {
          heading: "manual.routine.fight.teamHeading",
          shot: shot.TEAM_STEP_SHOT,
          lines: [
            [
              "manual.routine.fight.team",
              {
                times: "routine.timesLabel",
                misses: "routine.stopAfterMisses",
                how: "teamFight.title",
              },
            ],
            [
              "manual.routine.fight.newGear",
              { newGear: "routine.newGearTitle", sell: "farm.sellNew", upgrade: "farm.upgradeNew" },
            ],
            ["manual.routine.fight.superRaid", { superRaid: "teamFight.superRaid" }],
          ],
        },
      ],
    },
    {
      label: "manual.routine.tab.arena",
      groups: [
        {
          heading: "manual.routine.arena.enemiesHeading",
          shot: shot.ENEMY_RULES_SHOT,
          lines: [
            "manual.routine.arena.pick",
            [
              "manual.routine.arena.limits",
              { team: "arenaLeg.maxTeamPower", account: "arenaLeg.maxAccountPower" },
            ],
            ["manual.routine.arena.chance", { minChance: "arenaLeg.minChance" }, { n: SURE_AFTER }],
            ["manual.routine.arena.avoid", { avoid: "arenaLeg.avoid" }],
          ],
        },
        {
          heading: "manual.routine.arena.teamsHeading",
          shot: shot.CLASSIC_TEAMS_SHOT,
          lines: [
            ["manual.routine.arena.teams", { who: "keyLeg.whoFielded" }],
            [
              "manual.routine.arena.pickTeam",
              { best: "arenaLeg.pickBest", order: "arenaLeg.pickOrder" },
            ],
            [
              "manual.routine.arena.pickWon",
              { best: "arenaLeg.pickBest", minChance: "arenaLeg.minChance" },
            ],
            ["manual.routine.arena.rows", { prePlay: "prePlay.label", gear: "arenaLeg.gearOn" }],
            ["manual.routine.arena.record", { gear: "arenaLeg.gearOn" }],
            ["manual.routine.arena.hide", { hide: "arenaLeg.hideTeam" }],
          ],
          // The chance line sits in the enemies section's picture.
          elsewhere: ["arenaLeg.minChance"],
        },
        {
          heading: "manual.routine.arena.tagHeading",
          shot: shot.TAG_TEAMS_SHOT,
          lines: [
            ["manual.routine.arena.tag", { order: "arenaLeg.order" }],
            [
              "manual.routine.arena.tagQuick",
              { quick: "arenaLeg.howQuick", auto: "arenaLeg.howAuto" },
            ],
          ],
        },
        {
          heading: "manual.routine.arena.timesHeading",
          shot: shot.COUNT_SHOT,
          lines: [
            [
              "manual.routine.arena.times",
              { tokens: "arenaLeg.untilTokens", day: "arenaLeg.perDay" },
            ],
            [
              "manual.routine.arena.loss",
              { afterLoss: "arenaLeg.afterLoss", next: "arenaLeg.retryNext" },
            ],
          ],
        },
        {
          heading: "arenaLeg.tokensOut",
          shot: shot.TOKENS_SHOT,
          lines: [
            [
              "manual.routine.arena.tokens",
              {
                tokensOut: "arenaLeg.tokensOut",
                end: "arenaLeg.tokensEnd",
                held: "arenaLeg.tokensHeld",
                buy: "arenaLeg.tokensRefill",
              },
            ],
            ["manual.routine.arena.within", { within: "arenaLeg.refillWithin" }],
            "manual.routine.arena.lostRefill",
            ["manual.routine.arena.late", { minSession: "arenaLeg.minSession" }],
          ],
        },
        {
          heading: "manual.routine.arena.listHeading",
          shot: shot.NEW_LIST_SHOT,
          lines: [
            ["manual.routine.arena.list", { free: "arenaLeg.listFree" }],
            ["manual.routine.arena.listEarly", { early: "arenaLeg.listEarly" }],
            [
              "manual.routine.arena.listBuy",
              { buy: "arenaLeg.listBuy", gems: "arenaLeg.gemsPerDay" },
            ],
            "manual.routine.arena.listWait",
          ],
        },
      ],
    },
    {
      label: "keyLeg.liveArena",
      groups: [
        {
          shot: shot.LIVE_TEAM_SHOT,
          lines: [["manual.routine.la.team", { team: "keyLeg.laTeam" }]],
        },
        {
          heading: "manual.routine.la.rewardsHeading",
          shot: shot.LIVE_REWARDS_SHOT,
          lines: [
            ["manual.routine.la.more", { season: "keyLeg.laSeasonRewards" }],
            ["manual.routine.la.signUp", { signUp: "keyLeg.laWinStreakSignUp" }],
            ["manual.routine.la.tokens", { tokensOut: "arenaLeg.tokensOut" }],
          ],
        },
        {
          heading: "manual.routine.la.handsHeading",
          shot: shot.PAUSED_SHOT,
          lines: [
            [
              "manual.routine.run.livePause",
              { pause: "battleRun.pause", resume: "battleRun.resume" },
            ],
            ["manual.routine.run.live", { finish: "battleRun.finish", stop: "battleRun.stop" }],
            [
              "manual.routine.run.liveFound",
              { finish: "battleRun.finish", stop: "battleRun.stop" },
            ],
          ],
        },
      ],
    },
    {
      label: "keyLeg.clanBoss",
      groups: [
        {
          heading: "manual.routine.cb.heading",
          shot: shot.BOSS_KEYS_SHOT,
          lines: [
            [
              "manual.routine.cb.days",
              {
                difficulties: "keyLeg.cbDifficulties",
                every: "keyLeg.cbFinish",
                spare: "keyLeg.cbSpare",
              },
            ],
            "manual.routine.cb.cannot",
          ],
        },
        {
          heading: "manual.routine.cb.planHeading",
          shot: shot.BOSS_PLAN_SHOT,
          lines: [
            ["manual.routine.cb.plan", { plan: "keyLeg.cbPlan" }],
            [
              "manual.routine.cb.kept",
              {},
              { reserve: "keyLeg.cbReserve", every: "keyLeg.cbFinish", spare: "keyLeg.cbSpare" },
            ],
          ],
        },
        {
          heading: "manual.routine.cb.moreHeading",
          shot: shot.BOSS_MORE_SHOT,
          lines: [
            ["manual.routine.cb.chests", { collect: "keyLeg.cbCollectRewards" }],
            [
              "manual.routine.cb.inbox",
              { inbox: "keyLeg.cbInboxKeys", within: "keyLeg.cbInboxWithin" },
            ],
          ],
        },
      ],
    },
    {
      label: "keyLeg.factionWars",
      groups: [
        {
          heading: "manual.routine.fw.heading",
          shot: shot.CRYPTS_SHOT,
          lines: [
            ["manual.routine.fw", { crypts: "keyLeg.fwCrypts" }],
            [
              "manual.routine.fw.row",
              { stage: "keyLeg.stage" },
              { highest: "keyLeg.highest", game: "keyLeg.pickerTeam" },
            ],
            [
              "manual.routine.fw.background",
              { background: "keyLeg.howBackground" },
              { retries: "keyLeg.dtRetries" },
            ],
          ],
        },
        {
          heading: "manual.routine.fw.dayHeading",
          shot: shot.CRYPT_DAY_SHOT,
          lines: [
            ["manual.routine.fw.push", { push: "keyLeg.fwPush" }, { highest: "keyLeg.highest" }],
            ["manual.routine.fw.retries", { retries: "keyLeg.dtRetries" }],
            ["manual.routine.fw.tagKey", { claim: "keyLeg.fwClaimTagKey" }],
          ],
        },
      ],
    },
    {
      label: "keyLeg.ironTwins",
      groups: [
        {
          heading: "manual.routine.it.heading",
          shot: shot.TWINS_SHOT,
          lines: [
            ["manual.routine.it", { affinities: "keyLeg.itAffinities" }],
            [
              "manual.routine.it.refill",
              { refill: "keyLeg.itRefill", settings: "routine.settingsTitle" },
            ],
            [
              "manual.routine.it.background",
              { refill: "keyLeg.itRefill" },
              { background: "keyLeg.howBackground" },
            ],
          ],
          // A card of the page itself, drawn under Playing.
          elsewhere: ["routine.settingsTitle"],
        },
        {
          heading: "manual.routine.fw.dayHeading",
          shot: shot.TWINS_DAY_SHOT,
          lines: [
            ["manual.routine.fw.push", { push: "keyLeg.fwPush" }, { highest: "keyLeg.highest" }],
            ["manual.routine.it.retries", { retries: "keyLeg.dtRetries" }],
          ],
        },
      ],
    },
    {
      label: "keyLeg.doomTower",
      groups: [
        {
          heading: "manual.routine.dt.heading",
          shot: shot.TOWER_CLIMB_SHOT,
          lines: [
            ["manual.routine.dt", { first: "keyLeg.dtOrder", team: "keyLeg.dtClimbTeam" }],
            ["manual.routine.dt.lost", { retries: "keyLeg.dtRetries" }],
          ],
        },
        {
          heading: "manual.routine.dt.bossHeading",
          shot: shot.TOWER_BOSS_SHOT,
          lines: [
            ["manual.routine.dt.auto", { autoClimb: "keyLeg.dtAutoClimb" }],
            ["manual.routine.dt.bosses", { bosses: "keyLeg.dtBossesOn" }],
            "manual.routine.dt.bossTeam",
            ["manual.routine.dt.bossHow", { bossHow: "keyLeg.dtBossHow" }],
          ],
        },
        {
          heading: "manual.routine.dt.silverHeading",
          shot: shot.TOWER_SILVER_SHOT,
          lines: [
            "manual.routine.dt.silver",
            ...SILVER_USES.map((use): ManualLine => [
              "manual.routine.dt.silverMode",
              { mode: SILVER_WORDS[use].label },
              { detail: { quote: SILVER_WORDS[use].detail } },
            ]),
            ["manual.routine.dt.farm", { farm: "keyLeg.dtFarm" }],
          ],
        },
      ],
    },
    {
      label: "keyLeg.cursedCity",
      groups: [
        {
          heading: "manual.routine.cc.orderHeading",
          shot: shot.CITY_ORDER_SHOT,
          lines: [
            [
              "manual.routine.cc.order",
              { first: "keyLeg.ccOrder", next: "keyLeg.ccNext", amius: "keyLeg.ccAmius" },
            ],
          ],
        },
        {
          heading: "manual.routine.cc.teamHeading",
          shot: shot.CITY_TEAMS_SHOT,
          lines: [
            "manual.routine.cc",
            [
              "manual.routine.cc.plan",
              { how: "arenaLeg.how", plan: "arenaLeg.howPlan" },
              { best: "teamFight.best" },
            ],
            [
              "manual.routine.cc.gear",
              { gearTeam: "keyLeg.gearTeam" },
              { none: "keyLeg.gearNone" },
            ],
          ],
        },
        {
          heading: "manual.routine.lost.heading",
          shot: shot.CITY_LIMITS_SHOT,
          lines: [
            ["manual.routine.lost.retries", { retries: "keyLeg.dtRetries" }],
            "manual.routine.lost.today",
            "manual.routine.lost.gaveUp",
            "manual.routine.lost.notOpen",
          ],
        },
      ],
    },
    {
      label: "keyLeg.grimForest",
      groups: [
        {
          heading: "manual.routine.gf.walkHeading",
          shot: shot.FOREST_MAP_SHOT,
          lines: [
            ["manual.routine.gf.first", { first: "keyLeg.ccOrder" }],
            "manual.routine.gf.walk",
            ["manual.routine.gf.walkEmpty", {}, { stages: FOREST.goals.stageGoal.Hard }],
            ["manual.routine.gf.crowns", {}, { crowns: FOREST.walk.crownsNeeded }],
          ],
        },
        {
          heading: "manual.routine.gf.rolesHeading",
          shot: shot.FOREST_ROLES_SHOT,
          lines: [
            ["manual.routine.gf.roles", { add: "keyLeg.gfAddRole" }],
            ["manual.routine.gf.champs", { champs: "keyLeg.gfRoleChamps" }],
            ["manual.routine.gf.removeAll", { removeAll: "common.removeAll" }],
            ["manual.routine.gf.copyRoles", { copy: "liveRoles.copyFrom" }],
          ],
        },
        {
          heading: "manual.routine.gf.picksHeading",
          shot: shot.FOREST_WHO_SHOT,
          lines: [
            ["manual.routine.gf.picks", { picks: "keyLeg.gfPicks" }],
            ["manual.routine.gf.must", { must: "keyLeg.gfMust" }],
            "manual.routine.gf.picksNone",
            ["manual.routine.gf.fill", { fill: "pickFill.label" }],
            ["manual.routine.gf.tries", { same: "keyLeg.gfTrySame" }],
            [
              "manual.routine.gf.aura",
              { aura: "keyLeg.gfAura", skillStat: "keyLeg.gfAuraSkillStat" },
            ],
            [
              "manual.routine.gf.gear",
              {},
              { gearTeam: "keyLeg.gearTeam", none: "keyLeg.gearNone" },
            ],
            ["manual.routine.gf.copyWho", { copy: "manual.routine.copyMid" }],
          ],
        },
        {
          heading: "manual.routine.gf.bossHeading",
          shot: shot.FOREST_BOSS_SHOT,
          lines: [
            [
              "manual.routine.gf.bosses",
              { addBosses: "keyLeg.gfAddBoss" },
              { none: "keyLeg.gfBossPlanDifficulty" },
            ],
            ["manual.routine.gf.own", { own: "keyLeg.gfBossPicks", edit: "keyLeg.gfEditBosses" }],
            ["manual.routine.gf.copyBoss", { copy: "manual.routine.copyMid" }],
          ],
        },
        {
          heading: "manual.routine.gf.traitsHeading",
          shot: shot.FOREST_TRAITS_SHOT,
          lines: ["manual.routine.gf.traits"],
        },
        {
          heading: "manual.routine.gf.limitsHeading",
          shot: shot.FOREST_LIMITS_SHOT,
          lines: [
            ["manual.routine.gf.retries", { retries: "keyLeg.dtRetries" }],
            "manual.routine.lost.gaveUp",
            "manual.routine.lost.notOpen",
            ["manual.routine.gf.redraws", { redraws: "keyLeg.gfRedraws" }],
            ["manual.routine.gf.redrawAfter", { after: "keyLeg.gfRedrawAfter" }],
            ["manual.routine.gf.goblin", { best: "teamFight.best", plan: "arenaLeg.howPlan" }],
          ],
          // The difficulty's own battle mode, in its frame of the dialog.
          elsewhere: ["teamFight.best", "arenaLeg.howPlan"],
        },
      ],
    },
  ],
};

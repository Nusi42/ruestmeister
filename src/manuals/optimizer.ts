import * as opt from "../manualShots/optimizer";
import { DEFAULT_UNNAMED_TEAMS_KEPT } from "../appConsts";
import type { PageManual } from "../pageManual";

export const OPTIMIZER_MANUAL: PageManual = {
  title: "manual.opt.title",
  tabs: [
    {
      label: "manual.opt.tab.subject",
      groups: [
        {
          heading: "manual.opt.champ.heading",
          shot: opt.RUN_SHOT,
          lines: [
            [
              "manual.opt.champ.pick",
              {},
              { subject: "optimizer.subject", battle: "subject.tabBattle" },
            ],
            ["manual.opt.champ.runs", {}, { battle: "subject.tabBattle" }],
            ["manual.opt.champ.what", { stats: "optimizer.tabStats" }],
            [
              "manual.opt.champ.size",
              {
                limits: "optimizer.constraintsLabel",
                candidates: "optimizer.candidatesLabel",
                combos: "optimizer.combinationsLabel",
              },
              { card: "optimizer.runCardTitle" },
            ],
            [
              "manual.opt.champ.keep",
              { keep: "optimizer.keep", into: "optimizer.into", play: "queue.play" },
            ],
            ["manual.opt.champ.then", { results: "optimizer.tabResults" }],
            ["manual.opt.champ.form", {}, { base: "optimizer.baseForm", alt: "optimizer.altForm" }],
          ],
          // The page's tabs, and a button of the Run queue card.
          elsewhere: ["optimizer.tabStats", "optimizer.tabResults", "queue.play"],
        },
        {
          heading: "manual.opt.team.heading",
          shot: opt.BAR_SHOT,
          lines: [
            "manual.opt.team.order",
            "manual.opt.team.run",
            "manual.opt.team.click",
            ["manual.opt.team.change", {}, { remove: "optimizer.takeOutOfTeam" }],
            [
              "manual.opt.team.unnamed",
              {},
              {
                name: "optimizer.nameTeam",
                keep: "settings.keepUnnamedTeams",
                n: DEFAULT_UNNAMED_TEAMS_KEPT,
              },
            ],
          ],
        },
        {
          heading: "teamMode.afterFinishTitle",
          shot: opt.FINISH_SHOT,
          lines: [
            ["manual.opt.team.reserve", { reserve: "teamMode.reserveTopBuilds" }],
            [
              "manual.opt.team.after",
              {
                equip: "teamMode.equipBest",
                tag: "teamMode.tagPieces",
                save: "teamMode.saveWinnerSnapshot",
              },
            ],
          ],
        },
        {
          heading: "manual.opt.team.sharedHeading",
          shot: opt.TEAM_SHOT,
          lines: [
            [
              "manual.opt.team.shared",
              {
                aura: "optimizer.auraAndArea",
                pool: "optimizer.gearPool",
                enemy: "optimizer.enemy",
              },
            ],
          ],
        },
        {
          heading: "manual.opt.team.ownHeading",
          shot: opt.LINK_SHOT,
          // A slot named `link`: the rule takes it for `String.prototype.link`.
          // eslint-disable-next-line @typescript-eslint/no-deprecated -- see above
          lines: [["manual.opt.team.unlink", { link: "manual.opt.team.linkMid" }]],
        },
        {
          heading: "manual.opt.save.heading",
          shot: opt.BAR_SHOT,
          lines: [
            [
              "manual.opt.save.config",
              {},
              { saveAs: "config.saveAs", results: "config.keepResults" },
            ],
            "manual.opt.save.preset",
            [
              "manual.opt.save.copy",
              {},
              { copy: "config.copy", to: "config.copyTo", from: "config.copyFrom" },
            ],
            "manual.opt.save.team",
          ],
        },
      ],
    },
    {
      label: "queue.cardTitle",
      groups: [
        {
          shot: opt.RAIL_SHOT,
          lines: [
            ["manual.opt.queue.all", { play: "queue.play" }],
            ["manual.opt.queue.draft", { play: "queue.play", keep: "optimizer.keep" }],
            "manual.opt.queue.team",
            "manual.opt.queue.idle",
          ],
        },
        {
          heading: "manual.opt.queue.liveHeading",
          shot: opt.LIVE_SHOT,
          lines: [
            [
              "manual.opt.queue.stages",
              {},
              {
                one: "optimizer.phasePreparing",
                two: "optimizer.phaseFindingBuilds",
                three: "optimizer.phaseFocusedSweep",
                four: "optimizer.phaseFullSearch",
              },
            ],
            ["manual.opt.queue.finish", { finish: "queue.finish" }],
            ["manual.opt.queue.stop", { pause: "queue.pause", stop: "queue.stop" }],
          ],
        },
        {
          heading: "manual.opt.queue.kindsHeading",
          shot: opt.GROUPS_SHOT,
          lines: [
            "manual.opt.queue.reserving",
            "manual.opt.queue.groups",
            ["manual.opt.queue.free", { solo: "queue.groupSolo" }],
            [
              "manual.opt.queue.which",
              { solo: "queue.groupSolo" },
              { fresh: "optimizer.intoNew", into: "optimizer.into" },
            ],
            "manual.opt.queue.shared",
            [
              "manual.opt.queue.hold",
              { hold: "results.colHold", results: "optimizer.tabResults" },
              { reserve: "teamMode.reserveTopBuilds" },
            ],
            ["manual.opt.queue.worn", {}, { keepWorn: "slots.modeKeepWorn" }],
            ["manual.opt.queue.move", { solo: "queue.groupSolo" }],
          ],
          // The Results tab's own column.
          elsewhere: ["results.colHold", "optimizer.tabResults"],
        },
        {
          heading: "manual.opt.queue.flatHeading",
          shot: opt.FLAT_SHOT,
          lines: [
            ["manual.opt.queue.flatten", { flatten: "queue.flatten" }],
            "manual.opt.queue.flatTwice",
            ["manual.opt.queue.flatBack", { back: "queue.flattenBack" }],
          ],
        },
        {
          heading: "manual.opt.queue.againHeading",
          shot: opt.AGAIN_SHOT,
          lines: [
            ["manual.opt.queue.aside", { tick: "manual.opt.queue.tickMid" }],
            ["manual.opt.queue.rerun", { here: "queue.rerunHere", only: "queue.rerunAlone" }],
            "manual.opt.queue.aim",
            ["manual.opt.queue.restart", { restart: "queue.restart" }],
            ["manual.opt.queue.equip", { equip: "queue.equip" }],
            ["manual.opt.queue.equipAll", { all: "queue.equipGroup" }],
            [
              "manual.opt.queue.stays",
              {},
              { clear: "queue.clearFinished", solo: "queue.groupSolo" },
            ],
          ],
        },
      ],
    },
    {
      label: "manual.opt.tab.score",
      groups: [
        {
          shot: opt.STATS_SHOT,
          lines: [
            ["manual.opt.score.priority", { priority: "stats.colPriority" }],
            "manual.opt.score.fair",
            ["manual.opt.score.limits", { min: "stats.colMin", max: "stats.colMax" }],
            [
              "manual.opt.score.reach",
              { reachable: "stats.colReachable", current: "stats.colCurrent" },
            ],
          ],
        },
        {
          heading: "stats.rowEhp",
          shot: opt.STATS_SHOT,
          lines: [
            ["manual.opt.score.ehp", { ehp: "stats.rowEhp" }],
            ["manual.opt.score.ehpDef", { enemy: "optimizer.enemy" }],
          ],
          // A card of the Scenario tab.
          elsewhere: ["optimizer.enemy"],
        },
        {
          heading: "stats.rowDamage",
          shot: opt.STATS_SHOT,
          lines: [
            [
              "manual.opt.score.damage",
              { damage: "stats.rowDamage", scenario: "optimizer.tabScenario" },
            ],
            [
              "manual.opt.score.damageOff",
              {
                damage: "stats.rowDamage",
                skill: "stats.damageSkill",
                results: "optimizer.tabResults",
              },
              { ties: { quote: "tieBreak.title" }, none: { quote: "stats.damageSkillNone" } },
            ],
            ["manual.opt.score.rotation", { rotation: "scenario.rotation" }],
            [
              "manual.opt.score.crit",
              {
                crit: "stats.critLabel",
                never: "effects.modeNever",
                always: "effects.modeAlways",
                min: "stats.colMin",
              },
            ],
            "manual.opt.score.floor",
          ],
          elsewhere: ["optimizer.tabScenario", "optimizer.tabResults"],
        },
        {
          heading: "manual.opt.score.aimHeading",
          shot: opt.COLUMNS_SHOT,
          lines: [
            ["manual.opt.score.enemy", { current: "stats.colCurrent" }],
            ["manual.opt.score.arena", { arena: "stats.colArena" }],
            ["manual.opt.score.cap", { sheet: "stats.sheetColumns", cap: "stats.colCap" }],
          ],
        },
        {
          heading: "tieBreak.title",
          shot: opt.TIES_SHOT,
          lines: [
            ["manual.opt.score.tie", { tie: "tieBreak.title" }],
            ["manual.opt.score.tolerance", { tolerance: "tieBreak.tolerance" }],
            "manual.opt.score.goal",
          ],
        },
      ],
    },
    {
      label: "manual.opt.tab.relations",
      groups: [
        {
          shot: opt.RELATION_SHOT,
          lines: [
            [
              "manual.opt.rel.what",
              {
                min: "stats.colMin",
                max: "stats.colMax",
                more: "rel.moreThan",
                less: "rel.lessThan",
              },
            ],
            ["manual.opt.rel.every", { every: "rel.everyMate" }],
            "manual.opt.rel.alone",
          ],
        },
        {
          heading: "manual.opt.rel.orderHeading",
          shot: opt.RELATION_SHOT,
          lines: [
            "manual.opt.rel.order",
            ["manual.opt.rel.example", { min: "stats.colMin", max: "stats.colMax" }],
            ["manual.opt.rel.easier", { min: "stats.colMin", max: "stats.colMax" }],
            "manual.opt.rel.source",
          ],
        },
        {
          heading: "manual.opt.rel.marginHeading",
          shot: opt.MARGIN_SHOT,
          lines: [
            ["manual.opt.rel.margin", { by: "rel.moreBy" }],
            "manual.opt.rel.several",
            "manual.opt.rel.aura",
            "manual.opt.rel.tighter",
            ["manual.opt.rel.slot", { back: "rel.backToNumber" }],
            ["manual.opt.rel.loop", { warn: "manual.opt.rel.warnMid" }],
            ["manual.opt.rel.results", { results: "optimizer.tabResults" }],
          ],
          elsewhere: ["optimizer.tabResults"],
        },
      ],
    },
    {
      label: "optimizer.tabScenario",
      groups: [
        {
          heading: "scenario.ownChampion",
          shot: opt.OWN_SHOT,
          lines: [
            "manual.opt.scen.what",
            [
              "manual.opt.scen.max",
              { booked: "scenario.maxBooked", ascended: "scenario.maxAscended" },
            ],
            ["manual.opt.scen.own", { hp: "scenario.hpAtCast", shield: "scenario.shieldAtCast" }],
            ["manual.opt.scen.shields", { shields: "scenario.setShields" }],
            [
              "manual.opt.scen.counts",
              {
                carrying: "scenario.carrying",
                allies: "scenario.allies",
                battle: "scenario.battleSoFar",
              },
            ],
            ["manual.opt.scen.rotation", { rotation: "scenario.rotation" }],
          ],
        },
        {
          heading: "manual.opt.scen.effectsHeading",
          shot: opt.EFFECTS_SHOT,
          lines: [
            "manual.opt.scen.stats",
            "manual.opt.scen.combat",
            [
              "manual.opt.scen.modes",
              {
                never: "effects.modeNever",
                always: "effects.modeAlways",
              },
            ],
            ["manual.opt.scen.when", { never: "effects.modeNever" }],
            "manual.opt.scen.constant",
            "manual.opt.scen.unscored",
          ],
        },
        {
          heading: "manual.opt.scen.examplesHeading",
          shot: opt.EXAMPLES_SHOT,
          lines: [
            "manual.opt.scen.stacks",
            ["manual.opt.scen.counted", { own: "scenario.ownChampion" }],
            "manual.opt.scen.perBuild",
          ],
          elsewhere: ["scenario.ownChampion"],
        },
        {
          heading: "manual.opt.scen.swapHeading",
          shot: opt.GRANTS_SHOT,
          lines: [
            [
              "manual.opt.scen.swap",
              { blessing: "scenario.blessingHeading", relic: "scenario.relicHeading" },
            ],
            ["manual.opt.scen.gemstones", { relic: "scenario.relicHeading" }],
            ["manual.opt.scen.gemstonesFollow", { gemstones: "scenario.gemstones" }],
            "manual.opt.scen.gemstonesPicked",
            ["manual.opt.scen.met", {}, { met: "arena.metInArena" }],
          ],
        },
        {
          heading: "optimizer.auraAndArea",
          shot: opt.AURA_SHOT,
          lines: [
            ["manual.opt.scen.aura", { aura: "aura.rowLabel", area: "area.label" }],
            "manual.opt.scen.auraFill",
          ],
        },
      ],
    },
    {
      label: "optimizer.enemy",
      groups: [
        {
          shot: opt.ENEMY_SHOT,
          lines: [
            ["manual.opt.enemy.why", { damage: "stats.rowDamage", ehp: "stats.rowEhp" }],
            [
              "manual.opt.enemy.place",
              { pick: "stats.pickAStage" },
              { highest: "common.stageHighest" },
            ],
            "manual.opt.enemy.star",
            "manual.opt.enemy.team",
            ["manual.opt.enemy.def", { destroyed: "enemy.defDestroyed", cruelty: "enemy.cruelty" }],
            ["manual.opt.enemy.level", { level: "enemy.level", kind: "enemy.kind" }],
          ],
          // Rows of the Stats tab.
          elsewhere: ["stats.rowDamage", "stats.rowEhp"],
        },
        {
          heading: "manual.opt.enemy.ignoreHeading",
          shot: opt.ENEMY_SHOT,
          lines: [
            ["manual.opt.enemy.theirs", { ignore: "enemy.ignoreDef", ehp: "stats.rowEhp" }],
            "manual.opt.enemy.mine",
            [
              "manual.opt.enemy.mineRows",
              { never: "effects.modeNever", scenario: "optimizer.tabScenario" },
            ],
          ],
          elsewhere: ["stats.rowEhp", "effects.modeNever", "optimizer.tabScenario"],
        },
        {
          heading: "manual.opt.enemy.defaultsHeading",
          shot: opt.ENEMY_SHOT,
          lines: [["manual.opt.enemy.defaults", { settings: "nav.settings" }]],
          elsewhere: ["nav.settings"],
        },
      ],
    },
    {
      label: "optimizer.tabSets",
      groups: [
        {
          shot: opt.SETS_SHOT,
          lines: [
            "manual.opt.sets.require",
            "manual.opt.sets.exclude",
            ["manual.opt.sets.all", { all: "sets.banAll" }],
            "manual.opt.sets.fit",
            ["manual.opt.sets.worn", { worn: "sets.wearsNow" }],
          ],
        },
        {
          heading: "manual.opt.sets.altHeading",
          shot: opt.SETS_SHOT,
          lines: [
            ["manual.opt.sets.alt", { add: "sets.addAlternative" }],
            ["manual.opt.sets.altMore", { remove: "sets.remove" }],
            ["manual.opt.sets.met", {}, { met: "arena.metInArena" }],
          ],
        },
      ],
    },
    {
      label: "optimizer.tabSlots",
      groups: [
        {
          heading: "slots.title",
          shot: opt.SLOTS_SHOT,
          lines: [
            [
              "manual.opt.slots.modes",
              { search: "slots.modeSearch", worn: "slots.modeKeepWorn", empty: "slots.modeEmpty" },
            ],
            ["manual.opt.slots.facets", { main: "slots.facetMain", ascend: "slots.facetAscend" }],
          ],
        },
        {
          heading: "manual.opt.slots.pickHeading",
          shot: opt.PICKERS_SHOT,
          lines: [
            "manual.opt.slots.mains",
            "manual.opt.slots.ascend",
            ["manual.opt.slots.ascendNone", { none: "slots.ascendNone" }],
          ],
        },
        {
          heading: "manual.opt.slots.upgradeHeading",
          shot: opt.UPGRADES_SHOT,
          // The Theorycraft button stands on the tab strip, the Scenario
          // settings on their own tab.
          elsewhere: ["config.theorycraftTag", "optimizer.tabScenario", "scenario.maxBooked"],
          lines: [
            [
              "manual.opt.slots.upgrades",
              { level: "upgrades.level16", ascension: "upgrades.maxAscension" },
            ],
            ["manual.opt.slots.glyphs", { glyphs: "glyphs.title", exact: "glyphs.exact" }],
            "manual.opt.slots.theory",
            [
              "manual.opt.slots.theoryOff",
              {
                button: "config.theorycraftTag",
                scenario: "optimizer.tabScenario",
                booked: "scenario.maxBooked",
              },
            ],
          ],
        },
        {
          heading: "pool.title",
          shot: opt.POOL_SHOT,
          lines: [
            "manual.opt.pool.what",
            [
              "manual.opt.pool.others",
              { others: "pool.othersGear", excluded: "pool.excludedChampions" },
            ],
            ["manual.opt.pool.protect", { tags: "pool.protectTags", teams: "pool.protectTeams" }],
            [
              "manual.opt.pool.tagged",
              { only: "pool.onlyTaggedGear", never: "pool.neverTaggedGear" },
            ],
            ["manual.opt.pool.inbox", { inbox: "pool.inboxGear" }],
          ],
        },
      ],
    },
    {
      label: "optimizer.tabCandidates",
      groups: [
        {
          shot: opt.CANDIDATES_SHOT,
          lines: [
            "manual.opt.cand.what",
            ["manual.opt.cand.worth", { worth: "pool.worthSearching" }],
            ["manual.opt.cand.beaten", { beaten: "pool.beaten" }],
            ["manual.opt.cand.filtered", { filtered: "pool.filteredOut" }],
          ],
        },
      ],
    },
    {
      label: "optimizer.tabResults",
      groups: [
        {
          heading: "results.buildsTitle",
          shot: opt.RESULTS_SHOT,
          // The row stands only after the saved gear changed while the
          // champion was queued, and the option that saves is the Team tab's.
          elsewhere: ["results.colSavedBefore", "teamMode.saveWinnerSnapshot"],
          lines: [
            ["manual.opt.res.table", { score: "results.colScore" }],
            ["manual.opt.res.refs", { current: "stats.colCurrent", saved: "teams.colSaved" }],
            [
              "manual.opt.res.before",
              {
                before: "results.colSavedBefore",
                save: "teamMode.saveWinnerSnapshot",
                saved: "teams.colSaved",
              },
            ],
            [
              "manual.opt.res.hide",
              {
                hide: "results.hideRow",
                current: "stats.colCurrent",
                before: "results.colSavedBefore",
              },
            ],
            "manual.opt.res.same",
            ["manual.opt.res.gone", { saved: "teams.colSaved" }],
            "manual.opt.res.change",
            "manual.opt.res.anom",
            [
              "manual.opt.res.from",
              { from: "results.colFrom", group: "results.groupByAlternative" },
            ],
            ["manual.opt.res.hold", { hold: "results.colHold" }],
            "manual.opt.res.marks",
            ["manual.opt.res.old", { builds: "results.buildsTitle" }],
          ],
        },
        {
          heading: "manual.opt.res.buildHeading",
          shot: opt.BUILD_SHOT,
          lines: [
            [
              "manual.opt.res.equip",
              { equip: "build.equipOnChampion", tryOn: "build.tryFittingOnChampion" },
            ],
            "manual.opt.res.keeps",
            ["manual.opt.res.save", { save: "equipPlan.alsoSaveToTeam", tag: "build.tag" }],
          ],
        },
        {
          heading: "manual.opt.hist.heading",
          shot: opt.RESULTS_SHOT,
          lines: [
            ["manual.opt.hist.what", {}, { history: "history.buttonLabel" }],
            [
              "manual.opt.hist.keep",
              {},
              { keep: "settings.keepHistory", clear: "history.clearHistoryItem" },
            ],
          ],
        },
      ],
    },
  ],
};

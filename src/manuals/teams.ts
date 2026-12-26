import { AHEAD_SHOT } from "../manualShots/battle";
import {
  DRAFT_SHOT,
  GEAR_SHOT,
  HEAD_SHOT,
  PLAN_SHOT,
  ROLES_SHOT,
  STATES_SHOT,
  TEAM_SHOT,
  WAYS_SHOT,
} from "../manualShots/teams";
import type { PageManual } from "../pageManual";

/** The team's own rules. The skill priorities and the battle goal are the plan's manual
 *  (`plan.manual.title`), which this one points to rather than repeats, and what
 *  each battle mode does is the Battle page's. */
export const TEAMS_MANUAL: PageManual = {
  title: "manual.teams.title",
  tabs: [
    {
      label: "teams.tabTeam",
      groups: [
        {
          shot: TEAM_SHOT,
          lines: [
            ["manual.teams.place.what", { playsAt: "playsAt.title" }],
            ["manual.teams.place.lead", { team: "field.title", leads: "field.leads" }],
            "manual.teams.place.drag",
            ["manual.teams.place.pool", { pool: "teams.pool" }],
            ["manual.teams.place.removeAll", { removeAll: "common.removeAll", pool: "teams.pool" }],
            ["manual.teams.battleGoal.where", { battleGoal: "teams.battleGoal" }],
            "manual.teams.place.two",
            "manual.teams.place.nowhere",
            [
              "manual.teams.note.what",
              { add: "teams.noteAdd" },
              { more: "common.more", edit: "teams.noteMenu" },
            ],
            "manual.teams.note.unnamed",
          ],
        },
        {
          heading: "manual.teams.head.heading",
          shot: HEAD_SHOT,
          lines: [
            ["manual.teams.head.play", { play: "teams.play" }],
            ["manual.teams.head.optimize", { optimize: "teams.optimize", queue: "teams.queue" }],
            ["manual.teams.gear.lock", { lock: "teams.lock" }],
            ["manual.teams.list.filter", {}, { filter: "teams.filterTeams" }],
            [
              "manual.teams.list.file",
              {},
              { export: "teams.exportMenu", import: "teams.import", new: "common.new" },
            ],
            ["manual.teams.list.battle", {}, { new: "common.new", battle: "teams.fromBattle" }],
            ["manual.teams.list.runs", {}, { battle: "teams.fromBattle" }],
            [
              "manual.teams.list.unnamed",
              {},
              { name: "teams.nameTeam", keep: "settings.keepUnnamedTeams" },
            ],
          ],
        },
      ],
    },
    {
      label: "manual.teams.tab.gear",
      groups: [
        {
          shot: GEAR_SHOT,
          lines: [
            "manual.teams.gear.what",
            [
              "manual.teams.gear.equip",
              { equip: "teams.equip", equipTeam: "teams.equipTeam" },
              { play: "teams.play" },
            ],
            ["manual.teams.gear.background", {}, { background: "keyLeg.howBackground" }],
            ["manual.teams.gear.update", { update: "teams.update", updateAll: "teams.resaveAll" }],
            ["manual.teams.gear.columns", { saved: "teams.colSaved", now: "teams.colNow" }],
            ["manual.teams.gear.damage", { damage: "teams.damage" }],
            ["manual.teams.gear.resolve", { resolve: "teams.contestedAction" }],
            "manual.teams.gear.remove",
          ],
          // A button at the top of the team.
          elsewhere: ["teams.equipTeam"],
        },
        {
          heading: "manual.teams.state.heading",
          shot: STATES_SHOT,
          lines: [
            "manual.teams.state.where",
            [
              "manual.teams.state.same",
              { asSaved: "teams.stateInSync", drifted: "teams.stateDrifted" },
            ],
            ["manual.teams.state.empty", { empty: "teams.stateEmpty", update: "teams.update" }],
            ["manual.teams.state.gone", { gone: "teams.stateGone", update: "teams.update" }],
          ],
          // On the member's card.
          elsewhere: ["teams.update"],
        },
      ],
    },
    {
      label: "fightPlace.liveArena",
      groups: [
        {
          heading: "liveRoles.title",
          shot: ROLES_SHOT,
          lines: [
            ["manual.teams.roles.what", { roles: "liveRoles.title" }],
            [
              "manual.teams.roles.fill",
              { champs: "liveRoles.champs", addRole: "liveRoles.addRole" },
            ],
            [
              "manual.teams.roles.removeAll",
              { removeAll: "common.removeAll", champs: "liveRoles.champs" },
            ],
            ["manual.teams.roles.copy", { copy: "liveRoles.copyFrom" }],
            ["manual.teams.roles.order", { pickOrder: "liveRoles.pickOrder" }],
            "manual.teams.roles.twice",
            [
              "manual.teams.roles.short",
              { fill: "pickFill.label", top: "pickFill.top", each: "pickFill.each" },
            ],
            ["manual.teams.roles.shortExample", {}, { top: "pickFill.top", each: "pickFill.each" }],
            ["manual.teams.roles.rest", { members: "liveRoles.members" }],
          ],
          // The card above the roles.
          elsewhere: ["liveRoles.members"],
        },
        {
          heading: "liveDraft.title",
          shot: DRAFT_SHOT,
          lines: [
            ["manual.teams.draft.calls", { calls: "liveDraft.calls", add: "liveDraft.addCall" }],
            ["manual.teams.draft.lines", { line: "liveDraft.addLine" }],
            ["manual.teams.draft.any", {}, { they: "liveDraft.theyPicked", not: "liveDraft.not" }],
            [
              "manual.teams.draft.when",
              {},
              {
                banned: "liveDraft.theyBanned",
                lead: "liveDraft.then.lead",
                pickNo: "liveDraft.pickNo",
                pick: "liveDraft.then.pick",
              },
            ],
            ["manual.teams.draft.removeAll", { removeAll: "common.removeAll" }],
            ["manual.teams.draft.first", { calls: "liveDraft.calls" }],
            ["manual.teams.draft.bans", { bans: "liveDraft.bans", champs: "liveDraft.banChamps" }],
            ["manual.teams.draft.leaders", { leaders: "liveDraft.leaders" }],
          ],
        },
      ],
    },
    {
      label: "teamFight.title",
      groups: [
        {
          shot: WAYS_SHOT,
          lines: [
            ["manual.teams.fight.pick", { arrow: "battleRun.otherWays", play: "teams.play" }],
            ["manual.teams.fight.keep", { title: "teamFight.title" }],
            ["manual.teams.fight.default", { plan: "teamFight.plan", auto: "teamFight.auto" }],
            ["manual.teams.fight.ahead", { ahead: "prePlay.label" }],
            [
              "manual.teams.fight.run",
              {
                thisRun: "battleRun.thisRun",
                times: "battleRun.times",
                misses: "battleRun.stopAfterMisses",
              },
            ],
            ["manual.teams.fight.more", { manual: "manual.battle.title" }],
          ],
          // The Battle page's own question mark.
          elsewhere: ["manual.battle.title"],
        },
      ],
    },
    {
      label: "teams.tabPlan",
      groups: [
        {
          shot: PLAN_SHOT,
          lines: [
            [
              "manual.teams.plan.sides",
              { skillPriorities: "plan.skillPriorities.title", battleGoal: "rules.card.title" },
            ],
            ["manual.teams.plan.search", { search: "plan.search.tab" }, { find: "prePlay.search" }],
            ["manual.teams.plan.manual", { manual: "plan.manual.title" }],
            ["manual.teams.plan.preview", { preview: "plan.preview.label" }],
            ["manual.teams.plan.once", { once: "plan.apply.once" }],
            [
              "manual.teams.plan.drive",
              { drive: "manual.teams.plan.driveMid", pick: "plan.apply.pick" },
            ],
            ["manual.teams.plan.start", {}, { once: "plan.apply.once" }],
            ["manual.teams.plan.paused", {}, { resume: "battleRun.resume" }],
          ],
          // The question mark on either card under the bar.
          elsewhere: ["plan.manual.title"],
        },
        {
          heading: "manual.teams.ahead.heading",
          shot: AHEAD_SHOT,
          lines: [
            ["manual.teams.ahead.what", { turns: "battle.moves", start: "battle.previewStart" }],
            "manual.teams.ahead.rows",
            "manual.teams.ahead.end",
            ["manual.teams.ahead.stale", { start: "battle.previewStart" }],
          ],
        },
      ],
    },
  ],
};

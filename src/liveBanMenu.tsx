// BAN IN LIVE ARENA, from wherever an enemy champion shows.
// An enemy face's menu bans her in a Live Arena team: the one
// that played the battle first, where there is one. A Live Arena battle's
// menu bans any of their champions in the team that played it. A ban joins
// the end of the team's ban order (`liveWithChamp`). A battle's menu also
// leaves that battle out of the chances, or counts it again, as a Classic
// or Tag Team battle's does (Live Arena teaches them).

import { useState } from "react";
import { leaveOutBattle, type ArenaLog } from "./arenaLog";
import { MenuRow, RowMenu, rowMenuProps, type MenuAt, markName } from "./components";
import { baseTypeId } from "./heroKind";
import { liveArenaTeams } from "./keyLegs";
import { useT, type I18nKey, type TranslateFn } from "./i18n";
import type { Team as StoredTeam } from "./optimizer/model";
import { useAccount } from "./optimizer/useAccount";
import { liveWithChamp } from "./plans";
import { MenuIcon, type MenuVerb } from "./menuIcons";

const LEFT_OUT: Record<
  "battle" | "enemy",
  Record<"leave" | "count", readonly [MenuVerb, I18nKey, I18nKey]>
> = {
  battle: {
    leave: ["leaveOutBattle", "arena.leaveOutBattle", "arena.leaveOutBattleDetail"],
    count: ["countBattle", "arena.countBattleAgain", "arena.countBattleAgainDetail"],
  },
  enemy: {
    leave: ["leaveOutEnemy", "arena.leaveOutEnemy", "arena.leaveOutEnemyDetail"],
    count: ["countEnemy", "arena.countEnemyAgain", "arena.countEnemyAgainDetail"],
  },
};

/** THE row that leaves a battle, or every battle with an enemy, out of the
 *  chances — or counts it again (`out`): one look on every menu that has it
 *  (`useEnemyMenu`, a Live Arena battle's). */
export function leftOutRow(
  t: TranslateFn,
  what: "battle" | "enemy",
  out: boolean,
  onClick: () => void,
) {
  const [verb, label, detail] = LEFT_OUT[what][out ? "count" : "leave"];
  return (
    <MenuRow
      key={`${what}Out`}
      icon={<MenuIcon of={verb} />}
      label={t(label)}
      detail={t(detail)}
      onClick={onClick}
    />
  );
}

type Champ = { typeId: number; name: string };
type Team = StoredTeam & { id: string };
type Target = {
  at: MenuAt;
  heading: string;
  champs: Champ[];
  teamId: string | null;
  /** A battle's menu: each of their champions, rather than one face's. */
  battle: boolean;
  /** A battle's menu: the battle, which it can leave out of the chances. */
  battleId?: string;
  /** A battle row's own picture, copied by the menu's camera row. */
  picture?: () => void;
  /** False for a Siege battle: Live Arena bans do not apply there. */
  bans: boolean;
};

/** `bind(typeId, name, teamId)` on an enemy face, or `openBattle(heading,
 *  champs, teamId, battleId, picture)` as a battle row's menu; render `menu` once.
 *  `teamId` is the Live Arena team that played the battle, when known.
 *  `learn` is the log a battle's menu leaves the battle out of, read as it
 *  stands when the row is clicked. */
export function useLiveBanMenu(learn?: { log: ArenaLog; onSave: (log: ArenaLog) => void }) {
  const t = useT();
  const { data, saveTeams } = useAccount();
  const [open, setOpen] = useState<Target | null>(null);
  const teams = data?.teams;
  const liveTeams = liveArenaTeams(teams);
  const ban = (team: Team, c: Champ) => {
    if (!teams) return;
    const live = liveWithChamp(
      team.battle.live,
      { zone: "liveBans" },
      { heroId: null, type_id: c.typeId, name: c.name },
    );
    saveTeams({
      ...teams,
      teams: {
        ...teams.teams,
        [team.id]: { ...teams.teams[team.id]!, battle: { ...team.battle, live } },
      },
    });
  };
  const row = (key: string, label: string, team: Team, c: Champ) => {
    const has = team.battle.live.bans.some((b) => baseTypeId(b.type_id) === c.typeId);
    return (
      <MenuRow
        key={key}
        icon={<MenuIcon of="ban" />}
        label={label}
        detail={has ? t("liveBan.already") : team.locked ? t("teams.lockedBanner") : undefined}
        disabled={has || team.locked}
        onClick={() => {
          setOpen(null);
          ban(team, c);
        }}
      />
    );
  };
  const rows = (o: Target) => {
    const played = liveTeams.find((x) => x.id === o.teamId);
    if (o.battle) {
      // A battle: each of their champions, in the team that played it.
      const team = played ?? liveTeams[0];
      return team
        ? o.champs.map((c) =>
            row(String(c.typeId), t("liveBan.banChamp", { name: markName(c.name) }), team, c),
          )
        : [];
    }
    const c = o.champs[0];
    if (!c) return [];
    // A face: every Live Arena team, the one that played first.
    const sorted = played ? [played, ...liveTeams.filter((x) => x !== played)] : liveTeams;
    return sorted.map((team) =>
      row(
        team.id,
        liveTeams.length > 1
          ? t("liveBan.banFor", { team: markName(team.name) })
          : t("liveBan.ban"),
        team,
        c,
      ),
    );
  };
  const shown = open?.bans ? rows(open) : [];
  const battleId = open?.battleId;
  const battleOut = battleId != null && !!learn?.log.leftOutBattles.includes(battleId);
  const menu = (
    <RowMenu
      at={open?.at ?? null}
      onClose={() => setOpen(null)}
      heading={open?.heading}
      change={
        learn && battleId != null
          ? [
              leftOutRow(t, "battle", battleOut, () => {
                setOpen(null);
                learn.onSave(leaveOutBattle(learn.log, battleId, !battleOut));
              }),
            ]
          : undefined
      }
      picture={open?.picture ? { label: t("arena.battleShot"), run: open.picture } : undefined}
      act={
        open?.bans && !shown.length
          ? [
              <MenuRow
                key="none"
                icon={<MenuIcon of="ban" />}
                label={t("liveBan.ban")}
                detail={t("liveBan.noTeam")}
                disabled
              />,
            ]
          : shown
      }
    />
  );
  const bind = (typeId: number, name: string, teamId: string | null = null) =>
    rowMenuProps(name, (at) =>
      setOpen({
        at,
        heading: name,
        champs: [{ typeId: baseTypeId(typeId), name }],
        teamId,
        battle: false,
        bans: true,
      }),
    );
  const openBattle =
    (
      heading: string,
      champs: Champ[],
      teamId: string | null,
      battleId?: string,
      picture?: () => void,
      bans = true,
    ) =>
    (at: MenuAt) =>
      setOpen({
        at,
        heading,
        champs: champs.map((c) => ({ ...c, typeId: baseTypeId(c.typeId) })),
        teamId,
        battle: true,
        battleId,
        picture,
        bans,
      });
  return { bind, openBattle, menu };
}

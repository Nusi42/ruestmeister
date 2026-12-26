// A LIVE ARENA TEAM'S ROLES ON THE TEAM TAB: one
// card of roles as the Grim Forest step's dialog has them — a row per role,
// its name typed in place, "+ Champions…" and its champions as faces, most
// wanted first (drag to move, click to take out); a member's tile dropped on
// a row joins that role. A champion may stand in several roles. Then the
// PICK ORDER: how many of each role the draft takes (src/liveRoles.ts).

import { SourceHeading } from "./draftMarks";
import { savedOfTeam } from "./champFacesContext";
import { ownSourceOf } from "./faceCard";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import AddRounded from "@mui/icons-material/AddRounded";
import ArrowDropDownRounded from "@mui/icons-material/ArrowDropDownRounded";
import ContentCopyRounded from "@mui/icons-material/ContentCopyRounded";
import PushPinOutlined from "@mui/icons-material/PushPinOutlined";
import PushPinRounded from "@mui/icons-material/PushPinRounded";
import { useDroppable } from "@dnd-kit/core";
import {
  Card,
  CountBadge,
  IconLabel,
  InfoTip,
  KeyOrder,
  MenuEmptyRow,
  MenuRow,
  moveRows,
  MoreButton,
  NumberField,
  RemoveAllButton,
  RowMenu,
  ValueRow,
  VerbMenu,
  useConfirm,
  useEditLock,
  type MenuAt,
  NameField,
  markName,
} from "./components";
import { useListJoin, useT, type TranslateFn } from "./i18n";
import { whole } from "./decode";
import { LIVE_PICKS, rolePicks, roleChamps, withRoleChamps } from "./liveRoles";
import { uid } from "./model";
import { ChampSelectDialog } from "./optimizer/champTable";
import { champFaces, forestRoleName, type Team, type UiChampion } from "./optimizer/model";
import { useAccount } from "./optimizer/useAccount";
import {
  pickLines,
  PICK_MAX_COUNT,
  type LiveDraft,
  type LiveRole,
  type PickFill,
  type PickLine,
} from "./plans";
import { FaceStrip, LitFace } from "./rosterPicker";
import type { HeroOf } from "./teamFight";
import type { RosterChamp } from "./api";
import { CONTROLS } from "./theme";
import { suggestName } from "./nameGen";
import { MenuIcon } from "./menuIcons";

type Patch = (patch: Partial<Team>) => void;

/** A role row's tracks: name, Champions…, ⋯, the faces — which wrap in
 *  their own cell. */
const ROW_GRID = {
  display: "grid",
  gridTemplateColumns: "auto auto auto minmax(0, 1fr)",
  alignItems: "center",
  columnGap: CONTROLS.gap.toolbar,
} as const;

/** Words said in the room `room` takes: `room` laid out unseen, the words
 *  over it — so what later stands there moves nothing under it. */
function InRoomOf(props: { room: ReactNode; sx?: object; children: ReactNode }) {
  return (
    <Box sx={{ position: "relative" }}>
      <Box sx={{ ...props.sx, visibility: "hidden" }} aria-hidden>
        {props.room}
      </Box>
      <Stack sx={{ position: "absolute", inset: 0, justifyContent: "center" }}>
        {props.children}
      </Stack>
    </Box>
  );
}

/** No role yet, said in the room ONE role row takes:
 *  a row's controls laid out unseen, the words over them — so the first
 *  role added takes this room and moves nothing under it. */
function EmptyRoleRow() {
  const t = useT();
  return (
    <InRoomOf
      sx={ROW_GRID}
      room={
        <>
          <TextField fullWidth={false} value="" disabled />
          <Button startIcon={<AddRounded />} disabled>
            {t("liveRoles.champs")}
          </Button>
          <MoreButton onOpen={() => {}} />
          {/* The same empty face list a new role shows: the same height. */}
          <KeyOrder
            value={[] as number[]}
            options={[] as number[]}
            hideSpent
            bare
            label={() => null}
            empty={<Typography variant="hint">{t("liveRoles.dropHere")}</Typography>}
            onChange={() => {}}
          />
        </>
      }
    >
      <Typography variant="hint">{t("liveRoles.noRoles")}</Typography>
    </InRoomOf>
  );
}

/** A role's champion picker's note (`ChampTable.noteOf`): for each champion standing in roles other than `own`, the
 *  names of those roles — a champion may stand in several, and the picker
 *  says where else she already does. */
export function useOtherRolesNote(
  t: TranslateFn,
  roles: readonly { id: string; name: string; champs: readonly number[] }[],
  own: string | null,
): (row: RosterChamp) => string | null {
  const join = useListJoin();
  const notes = useMemo(() => {
    const names = new Map<number, string[]>();
    for (const r of roles) {
      if (r.id === own) continue;
      for (const h of r.champs) names.set(h, [...(names.get(h) ?? []), r.name]);
    }
    return new Map(
      [...names].map(([h, list]) => [h, t("liveRoles.alsoIn", { roles: join(list) })]),
    );
  }, [t, join, roles, own]);
  return useCallback((row: RosterChamp) => notes.get(row.id) ?? null, [notes]);
}

/** Where a member's tile lands on a role row (the Team tab's drag). */
export type RoleDropAt = { zone: "liveRole"; roleId: string };

/** The team with its Live Arena draft (and maybe its members) changed. */
export function patchLive(team: Team, onChange: Patch, live: Partial<LiveDraft>, order?: number[]) {
  onChange({
    battle: { ...team.battle, live: { ...team.battle.live, ...live } },
    ...(order ? { order } : {}),
  });
}

/** THE ROLES: a row per role, then a new role or another team's roles. */
export function RolesCard(props: {
  team: Team;
  teamId: string;
  teams: Record<string, Team>;
  champById: Map<number, UiChampion>;
  heroOf: HeroOf;
  onChange: Patch;
}) {
  const t = useT();
  const roles = props.team.battle.live.roles;
  /** The champion pointed at: their face lights in every role. */
  const [lit, setLit] = useState<number | null>(null);
  return (
    <Card
      title={t("liveRoles.title")}
      tip={t("liveRoles.tip", {
        members: t("liveRoles.members"),
        pickOrder: t("liveRoles.pickOrder"),
      })}
    >
      {roles.length === 0 && <EmptyRoleRow />}
      {roles.map((r, i) => (
        <RoleRow
          // Keyed by the stored name too: an undo starts the name field over.
          key={`${r.id}:${r.name}`}
          {...props}
          role={r}
          index={i}
          lit={lit}
          onLit={setLit}
        />
      ))}
      <AddRoleRow {...props} />
    </Card>
  );
}

function RoleRow(props: {
  team: Team;
  role: LiveRole;
  index: number;
  lit: number | null;
  onLit: (id: number | null) => void;
  champById: Map<number, UiChampion>;
  heroOf: HeroOf;
  onChange: Patch;
}) {
  const t = useT();
  const confirm = useConfirm();
  const { data, heroOf, saveTags } = useAccount();
  const lockedWhy = useEditLock();
  const locked = lockedWhy != null;
  const { team, role, index } = props;
  const roles = team.battle.live.roles;
  const [menu, setMenu] = useState<MenuAt | null>(null);
  const [picking, setPicking] = useState(false);
  // The name is typed here and saved when the field is left: one undo step
  // per rename, not one per letter.
  const [name, setName] = useState(role.name);
  const { setNodeRef, isOver } = useDroppable({
    id: `liveRole:${role.id}`,
    data: { zone: "liveRole", roleId: role.id } satisfies RoleDropAt,
    disabled: locked,
  });
  const champs = roleChamps(role, team.order);
  const others = useMemo(
    () => roles.map((r) => ({ ...r, champs: roleChamps(r, team.order) })),
    [roles, team.order],
  );
  const noteOf = useOtherRolesNote(t, others, role.id);
  const setRoles = (next: LiveRole[]) => patchLive(team, props.onChange, { roles: next });
  const put = (p: Partial<LiveRole>) =>
    setRoles(roles.map((r) => (r.id === role.id ? { ...r, ...p } : r)));
  const move = (to: number) => {
    const next = [...roles];
    const [r] = next.splice(index, 1);
    next.splice(to, 0, r);
    setRoles(next);
  };
  const remove = async () => {
    setMenu(null);
    if (
      champs.length > 0 &&
      !(await confirm({
        title: t("liveRoles.deleteTitle", { name: markName(role.name) }),
        detail: t("liveRoles.deleteDetail", { count: champs.length }),
        action: t("common.delete"),
      }))
    )
      return;
    setRoles(roles.filter((r) => r.id !== role.id));
  };
  const commit = () => {
    const next = name.trim();
    if (!next || next === role.name) return setName(role.name);
    put({ name: next });
  };
  return (
    <Box
      ref={setNodeRef}
      data-testid="live-role"
      sx={{
        ...ROW_GRID,
        borderRadius: CONTROLS.badgeRadius,
        ...(isOver && { outline: 1, outlineColor: "primary.main" }),
      }}
    >
      <NameField
        kind="team"
        value={name}
        disabled={locked}
        taken={roles.filter((r) => r.id !== role.id).map((r) => r.name)}
        onChange={setName}
        onBlur={commit}
        onEnter={commit}
        ariaLabel={t("liveRoles.roleName")}
      />
      <Stack direction="row" sx={{ alignItems: "center" }}>
        <Button startIcon={<AddRounded />} disabled={locked} onClick={() => setPicking(true)}>
          {t("liveRoles.champs")}
        </Button>
        <RemoveAllButton
          count={champs.length}
          ask={t("common.removeAllChampsTitle", { count: champs.length })}
          detail={t("liveRoles.removeAllDetail")}
          onRemove={() => put({ champs: [] })}
        />
      </Stack>
      <MoreButton onOpen={setMenu} />
      {/* Most wanted first: drag a face to move it, click one to take it out
          of the role (they stay a member). */}
      <KeyOrder
        value={champs}
        options={champs}
        hideSpent
        bare
        binLabel={t("keyOrder.dropOut")}
        label={(id) => (
          <LitFace id={id} lit={props.lit} onLit={props.onLit}>
            <FaceStrip
              champs={champFaces([id], props.champById, props.heroOf)}
              count={1}
              // The Members card's own hover: this team's saved gear for her.
              sourceOf={ownSourceOf(savedOfTeam(team))}
            />
          </LitFace>
        )}
        empty={<Typography variant="hint">{t("liveRoles.dropHere")}</Typography>}
        onChange={(next) => put({ champs: next })}
      />
      <RowMenu
        at={menu}
        onClose={() => setMenu(null)}
        heading={t("liveRoles.roleMenu", { n: index + 1 })}
        name={role.name}
        arrange={[
          ...moveRows(t, {
            first: index === 0,
            last: index === roles.length - 1,
            disabled: locked,
            move: (by) => {
              setMenu(null);
              move(index + by);
            },
          }),
        ]}
        del={{ label: t("liveRoles.deleteRole"), disabled: locked, run: () => void remove() }}
      />
      {picking && data && (
        // The Teams page's champion picker, narrowed to the team: one widened
        // to and picked from the roster joins it as a member too.
        <ChampSelectDialog
          data={data}
          heroOf={heroOf}
          onSaveTags={saveTags}
          title={t("liveRoles.pickMembers", { role: role.name })}
          applyLabel={t("common.save")}
          initialSelection={champs}
          scopes={[{ key: "team", label: t("liveDraft.teamScope"), ids: team.order, browse: true }]}
          noteOf={noteOf}
          onApply={(ids) => {
            setPicking(false);
            const next = withRoleChamps(roles, team.order, role.id, ids);
            patchLive(team, props.onChange, { roles: next.roles }, next.order);
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </Box>
  );
}

/** Roles another place holds, offered by "Copy roles from…". */
export type RoleSource = {
  key: string;
  label: string;
  roles: readonly { name: string; champs: readonly number[] }[];
};

/** "Copy roles from…" and its menu (a Live Arena team's Roles card, the
 *  Grim Forest step's dialog): a row per source, `none` when there is none. */
export function CopyRolesButton(props: {
  sources: readonly RoleSource[];
  none: string;
  disabled?: boolean;
  onCopy: (roles: RoleSource["roles"]) => void;
}) {
  const t = useT();
  const [at, setAt] = useState<HTMLElement | null>(null);
  return (
    <>
      <Button
        startIcon={<ContentCopyRounded />}
        endIcon={<ArrowDropDownRounded />}
        disabled={props.disabled}
        onClick={(e) => setAt(e.currentTarget)}
      >
        {t("liveRoles.copyFrom")}
      </Button>
      <VerbMenu
        anchorEl={at}
        onClose={() => setAt(null)}
        oneRow="one row while only one other team has roles to copy"
      >
        {props.sources.map((x) => (
          <MenuRow
            key={x.key}
            icon={<MenuIcon of="copyFrom" />}
            label={x.label}
            detail={t("liveRoles.copyCount", { count: x.roles.length })}
            onClick={() => {
              setAt(null);
              props.onCopy(x.roles);
            }}
          />
        ))}
        {props.sources.length === 0 && <MenuEmptyRow label={props.none} />}
      </VerbMenu>
    </>
  );
}

/** At the foot of the Roles card: a new role, or another team's roles. */
function AddRoleRow(props: {
  team: Team;
  teamId: string;
  teams: Record<string, Team>;
  onChange: Patch;
}) {
  const t = useT();
  const confirm = useConfirm();
  const { data } = useAccount();
  const locked = useEditLock() != null;
  const { team } = props;
  const roles = team.battle.live.roles;
  // Roles from elsewhere keep only this team's members: a role never brings
  // a champion the team does not hold.
  const copy = async (from: RoleSource["roles"]) => {
    if (
      roles.length > 0 &&
      !(await confirm({
        title: t("liveRoles.copyAskTitle", { team: markName(team.name) }),
        detail: t("liveRoles.copyAskDetail", { count: roles.length }),
        action: t("liveRoles.copyAction"),
      }))
    )
      return;
    const next = from.map((r) => ({
      id: uid(),
      name: r.name,
      champs: r.champs.filter((h) => team.order.includes(h)),
    }));
    patchLive(team, props.onChange, { roles: next, picks: [] });
  };
  const forest = data?.teams.forest.roles ?? [];
  const sources: RoleSource[] = [
    ...Object.entries(props.teams)
      .filter(([id, x]) => id !== props.teamId && x.battle.live.roles.length > 0)
      .map(([id, x]) => ({ key: id, label: x.name, roles: x.battle.live.roles })),
    ...(forest.length > 0
      ? [
          {
            key: "forest",
            label: t("liveRoles.copyForest"),
            roles: forest.map((r) => ({ name: forestRoleName(t, r), champs: r.champs })),
          },
        ]
      : []),
  ];
  return (
    <Stack direction="row" sx={{ gap: CONTROLS.gap.toolbar, flexWrap: "wrap" }}>
      <Button
        startIcon={<AddRounded />}
        disabled={locked}
        onClick={() =>
          patchLive(team, props.onChange, {
            // A rolled name, never one "New role" after another.
            roles: [
              ...roles,
              {
                id: uid(),
                name: suggestName(
                  roles.map((r) => r.name),
                  "team",
                ).name,
                champs: [],
              },
            ],
          })
        }
      >
        {t("liveRoles.addRole")}
      </Button>
      <CopyRolesButton
        sources={sources}
        none={t("liveRoles.copyNone")}
        disabled={locked}
        onCopy={(from) => void copy(from)}
      />
    </Stack>
  );
}

/** A PICK ORDER (a Grim Forest step's, a Live Arena team's): every role in
 *  the order it fills the field, each with a count;
 *  a role at 0 takes nobody, and the order is dragged.
 *  Under it, how the roles share the places (`fill`). */
export function PickOrderList(props: {
  value: readonly PickLine[];
  roles: readonly { id: string; name: string }[];
  /** What an order with no role says. */
  empty: ReactNode;
  onChange: (v: PickLine[]) => void;
  fill: PickFill;
  onFill: (v: PickFill) => void;
  /** What the place's own rule says first, in the Fill hover. */
  fillLead?: string;
  /** A Grim Forest order: each count gets a toggle making it a must. */
  musts?: boolean;
}) {
  const t = useT();
  const lines = pickLines(props.value, props.roles);
  const lineOf = (id: string) => lines.find((x) => x.roleId === id);
  const countOf = (id: string) => lineOf(id)?.count ?? 0;
  return (
    <>
      <KeyOrder
        value={lines.map((x) => x.roleId)}
        options={lines.map((x) => x.roleId)}
        fixed
        label={(id) => props.roles.find((r) => r.id === id)?.name ?? ""}
        // A role at 0 takes nobody: it reads quieter than one that plays.
        color={(id) => (countOf(id) === 0 ? "text.secondary" : undefined)}
        empty={props.empty}
        extra={(id) => (
          <>
            <NumberField
              value={countOf(id)}
              min={0}
              onChange={(raw) =>
                props.onChange(
                  lines.map((x) =>
                    x.roleId === id ? { ...x, count: whole(Number(raw), 0, PICK_MAX_COUNT) } : x,
                  ),
                )
              }
            />
            {props.musts && (
              <IconLabel
                label={t("keyLeg.gfMust")}
                detail={t(lineOf(id)?.must ? "keyLeg.gfMustTip" : "keyLeg.gfMustOffTip", {
                  count: countOf(id),
                  role: props.roles.find((r) => r.id === id)?.name ?? "",
                })}
              >
                <IconButton
                  aria-label={t("keyLeg.gfMust")}
                  aria-pressed={lineOf(id)?.must === true}
                  onClick={() =>
                    props.onChange(
                      lines.map((x) => {
                        if (x.roleId !== id) return x;
                        const { must: _was, ...rest } = x;
                        return x.must ? rest : { ...rest, must: true };
                      }),
                    )
                  }
                >
                  {lineOf(id)?.must ? (
                    <PushPinRounded fontSize="inherit" />
                  ) : (
                    <PushPinOutlined fontSize="inherit" />
                  )}
                </IconButton>
              </IconLabel>
            )}
          </>
        )}
        onChange={(ids) =>
          props.onChange(
            ids.map((roleId) => ({ ...lineOf(roleId)!, roleId, count: countOf(roleId) })),
          )
        }
      />
      <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}>
        <ValueRow<PickFill>
          label={t("pickFill.label")}
          value={props.fill}
          onChange={props.onFill}
          options={[
            { value: "top", label: t("pickFill.top"), hover: t("pickFill.topHover") },
            {
              value: "each",
              label: t("pickFill.each"),
              hover: t("pickFill.eachHover"),
            },
          ]}
        />
        <InfoTip
          tip={[
            props.fillLead,
            t("pickFill.tip", { top: t("pickFill.top"), each: t("pickFill.each") }),
          ]
            .filter(Boolean)
            .join("\n")}
        />
      </Stack>
    </>
  );
}

/** THE PICK ORDER (a Live Arena team's): every role, dragged
 *  into the order the draft asks for them, each with how many it takes. */
export function PickOrderCard(props: { team: Team; onChange: Patch }) {
  const t = useT();
  const live = props.team.battle.live;
  const sum = rolePicks(live);
  return (
    <Card
      title={<SourceHeading source="order">{t("liveRoles.pickOrder")}</SourceHeading>}
      tip={t("liveRoles.pickOrderTip", {
        members: t("liveRoles.members"),
        fill: t("pickFill.label"),
      })}
      badge={
        <CountBadge
          label={t("liveRoles.sum", { count: sum, places: LIVE_PICKS })}
          color={sum > LIVE_PICKS ? "warning" : undefined}
        />
      }
    >
      <PickOrderList
        value={live.picks}
        roles={live.roles}
        // No role yet, said in the room a role's chip and count take, so
        // the first role moves nothing under this card.
        empty={
          <InRoomOf room={<NumberField value={0} onChange={() => {}} />}>
            {t("liveRoles.pickOrderEmpty")}
          </InRoomOf>
        }
        onChange={(picks) => patchLive(props.team, props.onChange, { picks })}
        fill={live.fill}
        onFill={(fill) => patchLive(props.team, props.onChange, { fill })}
      />
      <Typography variant="hint">
        {sum <= LIVE_PICKS
          ? t("liveRoles.sumUnder", { count: LIVE_PICKS - sum })
          : t(live.fill === "each" ? "liveRoles.sumOverEach" : "liveRoles.sumOver")}
      </Typography>
    </Card>
  );
}

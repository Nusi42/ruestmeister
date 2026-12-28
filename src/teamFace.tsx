// The TEAM tab of the Teams page (design, "Teams into Teams",
// round 2): WHERE the team fights, the FIELD in the mode's shape, the POOL
// beyond it, and the BATTLE GOAL at a glance. A team that fights NOWHERE has none of
// that — one Members card, since it only remembers gear. No roster pane —
// adding champions is a gesture (an empty slot, or the Add button) that opens
// the one champion picker as a dialog; this face only arranges who is in.
//
// Drag vocabulary (one mechanism, dnd-kit, shared with the decision board):
//   • drag = MOVE; copying is never a gesture here.
//   • a target that would take the drag lights up; the rest stay inert.
//   • dropping on an occupied slot SWAPS, BETWEEN two field tiles INSERTS
//     (the others shift), on the pool takes the champion off the field (the
//     pool's first steps up).
//   • the first fielded champion LEADS — the tile wears the mark, and "Move
//     first" is how a menu or a key puts somebody there.
//   • Esc cancels; dropping nowhere does nothing.
// Every gesture has a click or key twin (the tile's context menu, Alt+←/→
// and Alt+Home on a focused slot), which is also what the e2e specs drive.

import { nameWithCopy, useCopyMarks } from "./copyMarks";
import { useWindowShape } from "./responsive";
import { memberSource, type FaceSource } from "./faceCard";
import { ChampFace, ChampSubmenuRow, LeadFlag } from "./champFaceParts";
import { addToRole } from "./liveRoles";
import { patchLive, PickOrderCard, RolesCard, type RoleDropAt } from "./liveRolesCard";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DndContext,
  DragOverlay,
  useDraggable,
  useDroppable,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import AddRounded from "@mui/icons-material/AddRounded";
import ErrorOutlineRounded from "@mui/icons-material/ErrorOutlineRounded";
import type { HeroRow } from "./api";
import { PlanFaceTeamContext, useChampLookup, usePlanT, type ResolvedChamp } from "./champTile";
import { ChampGridCell } from "./optimizer/champRows";
import {
  isMenuKey,
  type MenuAt,
  menuUnder,
  RowMenu,
  rowMenuProps,
  Card,
  IconLabel,
  Explainer,
  MenuRow,
  RemoveAllButton,
  ROUNDED,
  StatusBadge,
  useEditLock,
  TruncatedText,
  DropBin,
  markName,
  nameMarks,
} from "./components";
import { type BIN_DROP, BOARD_AUTOSCROLL, boardCollision, lockedSensors, useBoardDnd } from "./dnd";
import { EnemyRow } from "./enemyRow";
import { LiveDraftCards, type DraftCallDrag, type LiveGapDrop } from "./liveDraftCards";
import { useT, type TranslateFn } from "./i18n";
import {
  absentChampion,
  enemyDefaults,
  materializedTeamPlan,
  rosterRowOf,
  sharedEnemyOf,
  type OptimizerSettings,
  type Team,
  type TeamPlan,
  type UiChampion,
} from "./optimizer/model";
import { teamScenarioSettings } from "./optimizer/teamScenario";
import { applyStagePick, reaimForPlace } from "./optimizer/enemy";
import type { StagePick } from "./stagePicker";
import { useApp } from "./state";
import { leaderAt, moveMember, type MemberDrop } from "./teamFight";
import {
  FIGHT_ACTION_LABEL,
  MAX_BENCH,
  champKey,
  fieldShape,
  fieldSize,
  fieldedCopies,
  isArenaPlace,
  liveMoveCall,
  liveWithChamp,
  ruleCondText,
  teamPlaceOf,
  walkNodes,
  type FightRule,
  type FightPlace,
  type FieldedTeam,
  type LiveDropAt,
  type PoolChamp,
  type BattleRules,
  type RetryBudget,
  type NamedCond,
} from "./plans";
import { useTheme } from "@mui/material/styles";
import { CONTROLS, PALETTE_VAR, withAlpha } from "./theme";
import { MenuIcon } from "./menuIcons";
import { shortName } from "./stats";

// ------------------------------- shared helpers ------------------------------

type DragData = { kind: "member"; index: number; heroId: number; champ: PoolChamp };
/** `bin`: the drop-to-delete bar (`DropBin`) — a member let go there leaves
 *  the team, asked as the Remove glyph asks. */
type DropData = MemberDrop | LiveDropAt | LiveGapDrop | RoleDropAt | typeof BIN_DROP;

/** What is wrong with the fight half, as short badges. Two owned copies of a
 *  champion on one field are two members and fine; the plan binding to a
 *  copy that is not fielded is what the badges catch. */
export function fieldProblems(
  fieldedTeam: FieldedTeam,
  t: TranslateFn,
  heroOf: (typeId: number) => HeroRow | undefined,
): string[] {
  const out: string[] = [];
  const flagged = new Set<string>();
  for (const n of walkNodes(fieldedTeam.plan)) {
    if (n.kind !== "cast") continue;
    const copies = fieldedCopies(fieldedTeam, n.champ.type_id);
    const key = `${champKey(n.champ.type_id)}:${n.champ.nth ?? 0}`;
    if (flagged.has(key)) continue;
    // A champion the plan names and nobody fields is NOT a problem to say
    // here: a plan written for one team is carried to
    // another on purpose — an import, a replaced member — and the plan tab's
    // own palette shows who its skill priorities are for.
    if (copies > 0 && n.champ.nth && n.champ.nth > copies) {
      flagged.add(key);
      const hero = heroOf(n.champ.type_id);
      const short = hero
        ? shortName({ name: hero.name, short_name: hero.shortName, type_id: hero.id })
        : n.champ.name;
      out.push(t("field.problemBound", { name: markName(short), copies }));
    }
  }
  if (fieldedTeam.bench.length > MAX_BENCH)
    out.push(t("field.problemTooManyPool", { count: fieldedTeam.bench.length, max: MAX_BENCH }));
  return out;
}

type Member = {
  heroId: number;
  champ: PoolChamp & { hero_id: number };
  resolved: ResolvedChamp | null;
  /** Not on this account (`Team.absent`): the tile draws her art. */
  absent: boolean;
};

/** The members' search and filter (the Teams page's one, shared with the
 *  Gear tab): the bar to draw, and who it lets through. */
export type MemberFilter = {
  bar: ReactNode;
  shows: (heroId: number) => boolean;
  /** Something narrows: the order cannot be arranged while some are hidden. */
  narrowed: boolean;
};

// ---------------------------------- the face --------------------------------

export function TeamFace({
  team,
  teamId,
  teams,
  fieldedTeam,
  champById,
  heroOf,
  onChange,
  onAdd,
  onRemove,
  onRemoveMany,
  onReplace,
  onOpenPlan,
  onOpenBattleGoal,
  memberFilter,
}: {
  team: Team;
  /** Its key, and every team — a Live Arena team copies roles from them. */
  teamId: string;
  teams: Record<string, Team>;
  /** The team as the fight sees it (`fieldTeam`); null = fights nowhere. */
  fieldedTeam: FieldedTeam | null;
  champById: Map<number, UiChampion>;
  heroOf: (typeId: number) => HeroRow | undefined;
  /** Patches the team (through the page's undo). */
  onChange: (patch: Partial<Team>) => void;
  /** Opens the champion picker. */
  onAdd: () => void;
  /** Takes a member out of the team (the page asks first). */
  onRemove: (heroId: number) => void;
  /** Takes several members out in ONE save ("Remove all"; the card asks). */
  onRemoveMany: (heroIds: number[]) => void;
  /** Somebody else takes a member's place (the page opens the picker). */
  onReplace: (heroId: number) => void;
  /** Opens the Battle plan tab — soloed on one champion's skill priorities when given. */
  onOpenPlan: (soloTypeId: number | null) => void;
  /** Opens the Battle plan tab on its battle goal. */
  onOpenBattleGoal: () => void;
  /** The Members card's search and filter. */
  memberFilter: MemberFilter;
}) {
  const t = useT();
  const lookup = useChampLookup();
  /** A member's card shows THIS team's saved gear for her beside what she
   *  wears, where the team keeps any for her. A
   *  member not on this account is her kind alone — never a made-up sheet. */
  const memberHover = useCallback(
    (r: ResolvedChamp): FaceSource =>
      memberSource(team, { id: r.champ && !r.absent ? r.champ.id : null, typeId: r.row.typeId }),
    [team],
  );
  // Why every membership edit here is dead — a LOCKED team (`EditLock`).
  // Adding, removing and re-ordering all change what the team IS, so the
  // lock takes all three; opening the plan and hovering a champion do not
  // change anything and stay live.
  const theme = useTheme();
  const lockedWhy = useEditLock();
  const locked = lockedWhy != null;
  const [dragging, setDragging] = useState<DragData | null>(null);
  // A Live Arena draft call on the move (its number, for the ghost).
  const [callDrag, setCallDrag] = useState<number | null>(null);
  const place = team.battle.place;
  // A Live Arena team is drawn as its members, its roles and its pick
  // order: no field of its own.
  const byRoles = place?.t === "liveArena";
  const fieldN = place ? fieldSize(place) : 0;
  const shape = place ? fieldShape(place) : { rows: 0, cols: 0 };

  /** Every member as the tile draws it, in field order. A member no longer
   *  on the account has no champion — the tile says so. */
  const { order, absent } = team;
  const members = useMemo<Member[]>(
    () =>
      order.map((heroId) => {
        const c = champById.get(heroId);
        const gone = absent[String(heroId)];
        const champ: PoolChamp & { hero_id: number } = c
          ? {
              type_id: c.typeId,
              name: heroOf(c.typeId)?.name ?? t("champion.unnamed", { id: c.typeId }),
              hero_id: heroId,
            }
          : gone
            ? { type_id: gone.typeId, name: gone.name, hero_id: heroId }
            : { type_id: 0, name: t("champion.goneId", { id: heroId }), hero_id: heroId };
        // Not on this account: the champion as her file had her, where it
        // said; else a bare face of her kind — never an owned copy of it.
        const fake = gone ? absentChampion(heroId, { absent }) : null;
        const resolved: ResolvedChamp | null = c
          ? lookup.resolve(champ)
          : fake
            ? { row: rosterRowOf(fake, heroOf), champ: fake, absent: true }
            : gone
              ? { ...lookup.resolve(champ, true), absent: true }
              : null;
        return { heroId, champ, resolved, absent: gone != null };
      }),
    // The two halves this reads, never the whole team: a plan edit or a gear
    // snapshot makes a new `Team` with the same members, and re-resolving
    // every one of them against the account re-renders every tile.
    [order, absent, champById, heroOf, lookup, t],
  );
  const pool = members.slice(fieldN);
  /** How many tiles the field draws, and who LEADS: the first fielded member
   *  still on the account — a run leaves out one who is gone, so the next
   *  one stands first. */
  const fielded = Math.min(members.length, fieldN);
  const leadIndex = leaderAt(members, fieldN, (m) => m.resolved != null && !m.absent);
  const fieldFoot = leadIndex >= 0 || members.slice(0, fieldN).some((m) => m.absent);
  const problems = useMemo(
    () => (fieldedTeam ? fieldProblems(fieldedTeam, t, heroOf) : []),
    [fieldedTeam, t, heroOf],
  );

  const sensors = useBoardDnd();
  const onDragStart = (e: DragStartEvent) => {
    const d = e.active.data.current as DragData | DraftCallDrag | undefined;
    if (d?.kind === "draftCall") setCallDrag(d.n);
    else setDragging(d ?? null);
  };
  const onDragEnd = (e: DragEndEvent) => {
    setDragging(null);
    setCallDrag(null);
    const drag = e.active.data.current as DragData | DraftCallDrag | undefined;
    const drop = e.over?.data.current as DropData | undefined;
    if (!drag || !drop) return;
    // The Live Arena draft: a call moved between the others, or a member
    // dropped onto a line, a THEN, the ban or the leader order.
    const live = team.battle.live;
    if (drag.kind === "draftCall") {
      // The drop-to-delete bar takes the call out, as its menu's Delete.
      if (drop.zone === "bin") {
        const calls = live.calls.filter((x) => x.id !== drag.id);
        onChange({ battle: { ...team.battle, live: { ...live, calls } } });
        return;
      }
      const next = drop.zone === "liveGap" ? liveMoveCall(live, drag.id, drop.index) : live;
      if (next !== live) onChange({ battle: { ...team.battle, live: next } });
      return;
    }
    if (drop.zone === "bin") {
      onRemove(drag.heroId);
      return;
    }
    if (drop.zone === "liveGap") return;
    // A member dropped onto a role joins it (they stay a member).
    if (drop.zone === "liveRole") {
      patchLive(team, onChange, { roles: addToRole(live.roles, drop.roleId, drag.heroId) });
      return;
    }
    if (drop.zone.startsWith("live")) {
      const champ = {
        heroId: drag.heroId,
        type_id: drag.champ.type_id,
        name: drag.champ.name,
      };
      onChange({
        battle: { ...team.battle, live: liveWithChamp(live, drop as LiveDropAt, champ) },
      });
      return;
    }
    const next = moveMember(team.order, fieldN, drag.index, drop as MemberDrop);
    if (next.some((id, i) => id !== team.order[i])) onChange({ order: next });
  };
  const move = (from: number, to: number) => {
    if (locked || to < 0 || to >= members.length) return;
    onChange({ order: moveMember(team.order, fieldN, from, { zone: "slot", index: to }) });
  };
  /** The insert's click and key twin: to the front, everybody else one back. */
  const moveFirst = (from: number) => {
    if (locked || from <= 0) return;
    onChange({ order: moveMember(team.order, fieldN, from, { zone: "gap", index: 0 }) });
  };

  const tileProps = {
    dragging,
    hover: memberHover,
    onMove: move,
    // Nowhere has no field and so nobody to lead it.
    onFirst: place == null ? undefined : moveFirst,
    onRemove,
    onReplace,
    onOpenPlan,
  };
  /** "Remove all" for a card's members: asks with the count and says the
   *  saved gear goes too; a locked team refuses it like any edit. */
  const removeAll = (of: Member[]) => (
    <RemoveAllButton
      count={of.length}
      ask={t("teams.removeReserveTitle", { count: of.length, team: markName(team.name) })}
      detail={t("teams.removeMemberDetail")}
      onRemove={() => onRemoveMany(of.map((m) => m.heroId))}
    />
  );
  const addButton = (
    <Explainer wrap tip={lockedWhy}>
      <Button startIcon={<AddRounded />} disabled={locked} onClick={onAdd}>
        {t("teams.addChampions")}
      </Button>
    </Explainer>
  );

  return (
    <DndContext
      sensors={lockedSensors(sensors, locked)}
      collisionDetection={boardCollision}
      autoScroll={BOARD_AUTOSCROLL}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={() => {
        setDragging(null);
        setCallDrag(null);
      }}
    >
      <Stack spacing={CONTROLS.gap.section}>
        <TeamPlaceCard team={team} onChange={onChange} heroOf={heroOf} locked={locked} />

        {place == null ? (
          // NOWHERE: one card, everybody in it, nothing to arrange
          // — the team is a gear memory, not a fight.
          <MembersCard
            members={members}
            action={addButton}
            filter={memberFilter}
            {...tileProps}
            canPlan={false}
          />
        ) : (
          <>
            {/* A Live Arena team: its members (the order the picks fall back
                on), its roles as the Grim Forest step's dialog has them —
                a member's tile dropped on a role joins it — and its pick
                order. */}
            {byRoles && (
              <>
                <PoolCard
                  heading={t("liveRoles.members")}
                  pool={members}
                  fieldN={0}
                  action={
                    <>
                      {addButton}
                      {removeAll(members)}
                    </>
                  }
                  {...tileProps}
                  onFirst={undefined}
                  canPlan
                />
                <RolesCard
                  team={team}
                  teamId={teamId}
                  teams={teams}
                  champById={champById}
                  heroOf={heroOf}
                  onChange={onChange}
                />
                <PickOrderCard team={team} onChange={onChange} />
              </>
            )}
            {!byRoles && (
              <Stack
                direction="row"
                sx={{ gap: CONTROLS.gap.section, alignItems: "flex-start", flexWrap: "wrap" }}
              >
                <Box
                  // Never wider than the pane —
                  // the tiles wrap instead of running past its edge.
                  sx={(theme) => ({
                    flex: `999 1 calc(${shape.cols} * ${CONTROLS.champGrid.cellW}px + ${theme.spacing(
                      CONTROLS.gap.toolbar * (shape.cols - 1) + CONTROLS.pad.page * 4,
                    )})`,
                    minWidth: 0,
                    maxWidth: "100%",
                    // The last tile's drop zone reaches past the row's
                    // end; the card no longer leaves room for it there.
                    overflowX: "clip",
                  })}
                >
                  <Card
                    title={t("field.title")}
                    badge={
                      <Stack
                        direction="row"
                        sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}
                      >
                        <Typography variant="hint">
                          {Math.min(members.length, fieldN)} / {fieldN}
                        </Typography>
                        {/* THE way in: one plain button,
                          beside the count it grows. An empty slot opens the
                          same picker. */}
                        {addButton}
                      </Stack>
                    }
                  >
                    {Array.from({ length: shape.rows }, (_, r) => (
                      <Box key={r} sx={TILE_GRID}>
                        {Array.from({ length: shape.cols }, (_, c) => {
                          const i = r * shape.cols + c;
                          const m = members[i];
                          if (!m)
                            return (
                              <SlotDrop
                                key={`empty-${i}`}
                                foot={fieldFoot}
                                index={i}
                                dragging={dragging}
                                onClick={locked ? undefined : onAdd}
                              />
                            );
                          return (
                            <SlotTile
                              key={`slot:${m.heroId}`}
                              index={i}
                              member={m}
                              hover={memberHover}
                              dragging={dragging}
                              onSkillPriorities={() => onOpenPlan(m.champ.type_id)}
                              onMove={(dir) => move(i, i + dir)}
                              onFirst={() => moveFirst(i)}
                              onRemove={() => onRemove(m.heroId)}
                              onReplace={() => onReplace(m.heroId)}
                              leads={i === leadIndex}
                              foot={fieldFoot}
                              gapBefore={locked ? undefined : c === 0 ? "start" : "between"}
                              gapAfter={!locked && i === fielded - 1}
                            />
                          );
                        })}
                      </Box>
                    ))}
                    {problems.length > 0 && (
                      <Stack
                        direction="row"
                        sx={{ gap: CONTROLS.gap.wrap, flexWrap: "wrap", mt: CONTROLS.gap.toolbar }}
                      >
                        {problems.map((p) => (
                          <StatusBadge key={p} label={p} color="warning" />
                        ))}
                      </Stack>
                    )}
                  </Card>
                </Box>

                {/* An arena's goal is always to win: no card for it. */}
                {!isArenaPlace(team.battle.place) && (
                  <Box sx={{ flex: 1, minWidth: CONTROLS.teams.cardMinW }}>
                    <PlanFaceTeamContext value={fieldedTeam}>
                      <BattleGoalCard
                        rules={team.battle.battleGoal}
                        named={team.battle.named}
                        onOpen={onOpenBattleGoal}
                      />
                    </PlanFaceTeamContext>
                  </Box>
                )}
              </Stack>
            )}

            {/* The pool: members beyond the field. Drawn when there are any,
                and while a drag is on so a fielded champion has somewhere to
                go. */}
            {!byRoles && (pool.length > 0 || dragging) && (
              <PoolCard
                pool={pool}
                fieldN={fieldN}
                action={
                  <>
                    {addButton}
                    {removeAll(pool)}
                  </>
                }
                {...tileProps}
                canPlan
              />
            )}

            {/* A Live Arena team's draft beside its pick order (its members). */}
            {place.t === "liveArena" && (
              <LiveDraftCards
                team={team}
                cast={fieldedTeam ?? undefined}
                champById={champById}
                heroOf={heroOf}
                onChange={(live) => onChange({ battle: { ...team.battle, live } })}
              />
            )}
          </>
        )}
      </Stack>

      {/* A locked team loses nobody and no call: no bar. */}
      <DropBin
        label={t("field.removeFromTeam")}
        takes={(_id, d) => !locked && d?.kind === "member"}
      />
      <DropBin
        label={t("common.dropDelete")}
        takes={(_id, d) => !locked && d?.kind === "draftCall"}
      />

      <DragOverlay dropAnimation={null} zIndex={theme.zIndex.modal}>
        {dragging && (
          <Box sx={{ transform: `rotate(${CONTROLS.plans.ghost.tilt}deg)` }}>
            <ChampFace
              champ={{ typeId: dragging.champ.type_id }}
              name={dragging.champ.name}
              source={{ k: "noCard", why: "silent" }}
              menu={false}
            >
              <ChampGridCell
                row={lookup.resolve(dragging.champ).row}
                champ={lookup.resolve(dragging.champ).champ ?? undefined}
                height={CONTROLS.champGrid.cell}
                checked
              />
            </ChampFace>
          </Box>
        )}
        {callDrag != null && (
          <Typography variant="label" sx={{ transform: `rotate(${CONTROLS.plans.ghost.tilt}deg)` }}>
            {t("liveDraft.callTitle", { n: callDrag })}
          </Typography>
        )}
      </DragOverlay>
    </DndContext>
  );
}

// ---------------------------------- enemy -----------------------------------

/**
 * WHERE the team plays — what a routine fields it at and what it is built
 * against (one place) — the one Enemy row (src/enemyRow.tsx), which the
 * Optimizer's Enemy card hosts too. Here it writes the team's own place AND
 * the team's shared enemy (a champion may be picked
 * from here too, it just is not displayed here — that detail is the
 * Optimizer's): a stage pick goes through the same `applyStagePick` the
 * Optimizer uses, on a scratch scenario seeded from the plan, and what it
 * filled lands on `Team.plan.enemy` with the place on `battle.place`. A kind
 * change re-aims the shared enemy the same way the Optimizer's row does, so
 * a plan cannot keep naming a stage the team no longer fights.
 *
 * The plan's CONTEXT is left alone unless the team already shares one: a
 * fresh shared context would be laid over every linked member's own aura.
 * A shared context does take the place's area: while a place is set the
 * area is derived from it wherever the team's fight is read
 * (`sharedScenarioOf`), so the copy is what a switch to Nowhere keeps — the
 * area of the last place picked.
 * A team with no plan and no pick keeps having none — a kind change alone
 * only moves the place.
 */
function TeamPlaceCard({
  team,
  onChange,
  heroOf,
  locked = false,
}: {
  team: Team;
  onChange: (patch: Partial<Team>) => void;
  /** Champion identity for the stage picker's cards — without it every
   *  stage champion draws as a bare `#id`. */
  heroOf: (typeId: number) => HeroRow | undefined;
  /** WHERE the team fights is part of what the team IS, so a locked team
   *  shows the row without letting it be re-aimed. */
  locked?: boolean;
}) {
  const t = useT();
  const phone = useWindowShape().narrow;
  const { config } = useApp();
  const place = team.battle.place;
  /** The team's fight as a scenario, for the shared fill doors to act on. */
  const scratch = (plan: TeamPlan): OptimizerSettings => teamScenarioSettings(config, plan, place);
  /** The team AS IT IS NOW, for a write that lands after an await. The patch
   *  is merged onto the render-time `team` by the caller, so a write built
   *  from a stale closure carries stale SIBLINGS too — a rename or a member
   *  dragged in while the corpus loaded would be reverted by the place we
   *  were resolving. Read the fresh team instead, and patch that. */
  const liveTeamRef = useRef(team);
  useEffect(() => {
    liveTeamRef.current = team;
  }, [team]);
  /** Both halves back onto the team: the place, and the enemy without it. */
  const adopt = (plan: TeamPlan, s: OptimizerSettings) =>
    onChange({
      battle: { ...liveTeamRef.current.battle, place: teamPlaceOf(s.damage.enemy.place) },
      plan: {
        ...plan,
        enemy: sharedEnemyOf(s.damage.enemy),
        context: plan.context == null ? null : { ...plan.context, area: s.context.area },
      },
    });
  /** Which `setPlace` is the live one. `reaimForPlace` awaits the stage
   *  corpus and a hero-stats round trip, so picks fired close together
   *  resolve in whatever order they finish — and the arena cap field fires
   *  one PER KEYSTROKE. Only the newest may write, or typing "1500" can
   *  settle on "150". */
  const placeGenRef = useRef(0);
  const setPlace = (picked: FightPlace | null) => {
    const next = teamPlaceOf(picked);
    const gen = ++placeGenRef.current;
    if (team.plan == null) {
      onChange({ battle: { ...liveTeamRef.current.battle, place: next } });
      return;
    }
    const plan = team.plan;
    const s = scratch(plan);
    void reaimForPlace(s, next, enemyDefaults(config), heroOf).then(() => {
      if (gen !== placeGenRef.current) return;
      adopt(plan, s);
    });
  };
  const aimStage = (pick: StagePick) => {
    const plan = materializedTeamPlan(team);
    const s = scratch(plan);
    applyStagePick(s, pick);
    adopt(plan, s);
  };
  const row = (
    <EnemyRow
      place={place}
      setPlace={setPlace}
      onStage={aimStage}
      heroOf={heroOf}
      disabled={locked}
    />
  );
  return (
    <Card title={t("playsAt.title")}>
      {phone ? (
        // On a phone the kinds take the
        // card's whole width as words alone, and the place picked stands
        // on its own line under them.
        <Box
          sx={{
            "& > .MuiStack-root": { flexWrap: "wrap", rowGap: CONTROLS.gap.toolbar },
            "& .MuiToggleButtonGroup-root": { flex: "1 1 100%" },
            "& .MuiToggleButtonGroup-root > .MuiToggleButton-root": {
              flex: "1 1 0",
              minWidth: 0,
              px: CONTROLS.pad.tight,
              whiteSpace: "nowrap",
            },
            "& .MuiToggleButton-root .MuiStack-root > :not(:last-child), & .MuiToggleButton-root .MuiStack-root > :only-child":
              { display: "none" },
          }}
        >
          {row}
        </Box>
      ) : (
        row
      )}
    </Card>
  );
}

// ----------------------------------- battle goal -----------------------------------

/** How many rules a lane shows here before "+N more" — the card is a glance,
 *  bounded by content rather than by a scroll. */
const BATTLE_GOAL_RULES_SHOWN = 3;

/** The battle goal at a glance: the at-end lane, the quit-early lane, the retry
 *  budget. Read-only — the card opens the Battle plan tab on its battle goal, where
 *  it is edited. */
export function BattleGoalCard({
  rules,
  named,
  onOpen,
}: {
  rules: BattleRules;
  named: readonly NamedCond[];
  onOpen: () => void;
}) {
  const t = usePlanT();
  // A rule switched off does not count, so the glance leaves it out.
  const atEnd = rules.atEnd.filter((r) => !r.off);
  const during = rules.during.filter((r) => !r.off);
  const empty = atEnd.length === 0 && during.length === 0;
  const lane = (title: string, list: FightRule[]) =>
    list.length === 0 ? null : (
      <Stack key={title} sx={{ gap: CONTROLS.gap.wrap }}>
        <Typography variant="caps">{title}</Typography>
        {list.slice(0, BATTLE_GOAL_RULES_SHOWN).map((r) => (
          <TruncatedText
            key={r.id}
            variant="body"
            component="p"
            text={t("teams.battleGoalRule", {
              cond: ruleCondText(t, r, named),
              action: t(FIGHT_ACTION_LABEL[r.action.a]),
            })}
          />
        ))}
        {list.length > BATTLE_GOAL_RULES_SHOWN && (
          // The rules past the first ones, one a line, on its hover.
          <Explainer
            tip={list
              .slice(BATTLE_GOAL_RULES_SHOWN)
              .map((r) =>
                t("teams.battleGoalRule", {
                  cond: ruleCondText(t, r, named),
                  action: t(FIGHT_ACTION_LABEL[r.action.a]),
                }),
              )
              .join("\n")}
          >
            <Typography variant="hint">
              {t("teams.battleGoalMore", { count: list.length - BATTLE_GOAL_RULES_SHOWN })}
            </Typography>
          </Explainer>
        )}
      </Stack>
    );
  return (
    <Card title={t("teams.battleGoal")}>
      {/* The body opens the tab — a card gives the whole thing to aim at, and
          no Open button repeats what a click already says. */}
      <Stack onClick={onOpen} sx={{ gap: CONTROLS.gap.toolbar, cursor: "pointer" }}>
        {empty ? (
          <Typography variant="note">{t("teams.battleGoalEmpty")}</Typography>
        ) : (
          <>
            {lane(t("rules.lane.atEndTitle"), atEnd)}
            {lane(t("rules.lane.duringTitle"), during)}
          </>
        )}
        <Typography variant="hint">{retryText(t, rules.retry)}</Typography>
      </Stack>
    </Card>
  );
}

/** A team's retry budget as one line — the Battle goal card's and the Run card's. */
export function retryText(t: TranslateFn, retry: RetryBudget): string {
  if (retry.max == null) return t("teams.battleGoalRetryUnlimited");
  const then = t(retry.then === "stopQueue" ? "rules.retry.stopQueueMid" : "rules.retry.acceptMid");
  return t("teams.battleGoalRetry", { n: retry.max, then });
}

// ------------------------------- members / pool ------------------------------
// The pool and the nowhere card draw the SAME tile as the field, with the same
// menu, drag, remove and Add: one way to handle a member
// wherever they sit.

function TileRow({
  members,
  from,
  dragging,
  hover,
  canPlan,
  onMove,
  onFirst,
  onRemove,
  onReplace,
  onOpenPlan,
  shows,
}: {
  members: Member[];
  /** The absolute order index of `members[0]`. */
  from: number;
  /** Who a filter lets through; the rest are not drawn, and no gap is while
   *  some are hidden — an insert between filtered tiles has no true place. */
  shows?: { shows: (heroId: number) => boolean; narrowed: boolean };
  dragging: DragData | null;
  hover: (r: ResolvedChamp) => FaceSource;
  canPlan: boolean;
  onMove: (from: number, to: number) => void;
  /** Puts a member first, where they lead; absent where nobody leads. */
  onFirst?: (from: number) => void;
  onRemove: (heroId: number) => void;
  onReplace: (heroId: number) => void;
  onOpenPlan: (soloTypeId: number | null) => void;
}) {
  // Insert zones as on the field, dark on a LOCKED team. The pool's first
  // gap has the field's end gap's order index; each zone's id names its
  // edge, so the two stay two targets.
  const locked = useEditLock() != null || shows?.narrowed === true;
  const gapBefore = (i: number): GapEdge | undefined =>
    locked ? undefined : i > 0 ? "between" : "start";
  const foot = members.some((m) => m.absent);
  return (
    <Box sx={TILE_GRID}>
      {members.map((m, i) =>
        shows && !shows.shows(m.heroId) ? null : (
          <SlotTile
            key={`slot:${m.heroId}`}
            index={from + i}
            member={m}
            hover={hover}
            dragging={dragging}
            onSkillPriorities={canPlan ? () => onOpenPlan(m.champ.type_id) : undefined}
            onMove={(dir) => onMove(from + i, from + i + dir)}
            onFirst={onFirst && (() => onFirst(from + i))}
            onRemove={() => onRemove(m.heroId)}
            onReplace={() => onReplace(m.heroId)}
            foot={foot}
            gapBefore={gapBefore(i)}
            gapAfter={!locked && i === members.length - 1}
          />
        ),
      )}
    </Box>
  );
}

/** The grid every member tile stands in, the field's and the pool's: the
 *  roster grid's own columns (a cell wide, a toolbar gap apart), so the
 *  insert zones over each tile's edges meet in the gap between two. */
const TILE_GRID = {
  display: "grid",
  gridTemplateColumns: `repeat(auto-fill, ${CONTROLS.champGrid.cellW}px)`,
  gap: CONTROLS.gap.toolbar,
} as const;

/** A member tile's height: the roster cell, plus the line under its name
 *  where a mark stands (the lead flag, an absent member's) — held by every
 *  tile of a grid in which any tile has one, so a row keeps one height. */
const tileH = (foot: boolean) => (foot ? CONTROLS.teams.tileH : CONTROLS.champGrid.cell);

/** A team that fights nowhere has no field: everyone is its pool. */
function MembersCard({
  members,
  action,
  filter,
  ...tiles
}: {
  members: Member[];
  action: ReactNode;
  filter: MemberFilter;
} & Omit<Parameters<typeof TileRow>[0], "members" | "from" | "shows">) {
  const t = useT();
  return (
    <Card
      title={t("teams.pool")}
      // The search and filter ride the title row (two rows above
      // the tiles were wasted space); their summary is the
      // count.
      badge={
        <Stack
          direction="row"
          sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar, minWidth: 0, flexWrap: "wrap" }}
        >
          {filter.bar}
          {action}
        </Stack>
      }
    >
      {/* Narrowed by a filter, "last" is a place nobody can see. */}
      <PoolZone off={filter.narrowed}>
        <TileRow members={members} from={0} shows={filter} {...tiles} />
      </PoolZone>
    </Card>
  );
}

function PoolCard({
  pool,
  fieldN,
  action,
  heading,
  ...tiles
}: {
  pool: Member[];
  fieldN: number;
  action: ReactNode;
  /** Its own title where the pool is the whole team (Live Arena). */
  heading?: string;
} & Omit<Parameters<typeof TileRow>[0], "members" | "from">) {
  const t = useT();
  return (
    <Card
      title={heading ?? t("teams.pool")}
      badge={
        <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}>
          <Typography variant="hint">{pool.length}</Typography>
          {action}
        </Stack>
      }
    >
      <PoolZone>
        <TileRow members={pool} from={fieldN} {...tiles} />
      </PoolZone>
    </Card>
  );
}

/** The pool's open space as a drop target (`moveMember`'s "pool"): a fielded
 *  member dropped here leaves the field, a pool member goes last. */
function PoolZone({ children, off = false }: { children: ReactNode; off?: boolean }) {
  const { setNodeRef, isOver } = useDroppable({
    id: "poolzone",
    data: { zone: "pool" } satisfies DropData,
    disabled: off,
  });
  return (
    <Box
      ref={setNodeRef}
      sx={{
        minHeight: CONTROLS.champGrid.cell,
        borderRadius: CONTROLS.badgeRadius,
        ...(isOver && { outline: 1, outlineColor: "primary.main" }),
      }}
    >
      {children}
    </Box>
  );
}

// ----------------------------------- slots -----------------------------------

function SlotTile({
  index,
  member,
  hover,
  dragging,
  onSkillPriorities,
  onMove,
  onFirst,
  onRemove,
  onReplace,
  leads = false,
  foot,
  gapBefore,
  gapAfter = false,
}: {
  /** The grid holds the marks' line under every tile (`tileH`). */
  foot: boolean;
  index: number;
  member: Member;
  hover: (r: ResolvedChamp) => FaceSource;
  dragging: DragData | null;
  /** Opens the Battle plan tab with this champion's palette soloed; absent
   *  where there is no plan (a team that fights nowhere). */
  onSkillPriorities?: () => void;
  onMove: (dir: -1 | 1) => void;
  /** Puts this member first, where they lead; absent where nobody leads. */
  onFirst?: () => void;
  onRemove: () => void;
  onReplace: () => void;
  /** This member leads the team: the tile wears the mark. */
  leads?: boolean;
  /** The insert zone in front of this tile: "between"
   *  straddles the gap to the tile before, "start" opens a row and reaches
   *  as far out past its edge. */
  gapBefore?: GapEdge;
  /** A row's last tile also carries the zone behind it. */
  gapAfter?: boolean;
}) {
  const t = useT();
  // Why moving and removing are dead — a LOCKED team (`EditLock`). The menu
  // still opens: soloing the plan is a look, not a change.
  const lockedWhy = useEditLock();
  const locked = lockedWhy != null;
  const {
    setNodeRef: dragRef,
    attributes: dragAttrs,
    listeners: dragListeners,
  } = useDraggable({
    id: `member:${member.heroId}`,
    data: {
      kind: "member",
      index,
      heroId: member.heroId,
      champ: member.champ,
    } satisfies DragData,
  });
  const { setNodeRef: dropRef, isOver: dropOver } = useDroppable({
    id: `slotzone:${index}`,
    data: { zone: "slot", index } satisfies DropData,
  });
  const [menu, setMenu] = useState<MenuAt | null>(null);
  const memberName = nameWithCopy(
    member.champ.name,
    { id: member.champ.hero_id, typeId: member.champ.type_id },
    useCopyMarks(),
  );
  const self = dragging?.heroId === member.heroId;
  const state = self ? "ghost" : dropOver ? "drop" : "plain";
  return (
    <>
      <Box
        ref={dropRef}
        // The anchor of the overlays below (the lead mark, the insert zones):
        // they sit ON the tile's box, so none of them takes room.
        sx={{ position: "relative" }}
        {...rowMenuProps(memberName, setMenu)}
        onKeyDown={(e) => {
          if (isMenuKey(e)) {
            e.preventDefault();
            setMenu(menuUnder(e.currentTarget));
            return;
          }
          if (locked) return;
          if (e.altKey && e.key === "ArrowLeft") onMove(-1);
          else if (e.altKey && e.key === "ArrowRight") onMove(1);
          else if (e.altKey && e.key === "Home" && onFirst) onFirst();
          else if (e.key === "Delete") onRemove();
          else return;
          e.preventDefault();
        }}
      >
        {member.resolved ? (
          // The roster's own cell (`ChampGridCell`), as the Champions grid
          // draws her; the slot's menu carries her (case B). No card while a
          // tile is dragged.
          <ChampFace
            champ={{ id: member.resolved.champ?.id, typeId: member.resolved.row.typeId }}
            name={member.resolved.row.name ?? ""}
            source={dragging ? { k: "noCard", why: "silent" } : hover(member.resolved)}
            menu={false}
          >
            <ChampGridCell
              row={member.resolved.row}
              champ={member.resolved.champ ?? undefined}
              height={tileH(foot)}
              checked={state === "drop"}
              dim={state === "ghost"}
              // The dnd ATTRIBUTES stay on a locked tile (they are what make
              // it a focusable button, which its menu and key handling need);
              // only the drag LISTENERS come off, so it cannot be picked up.
              grip={{
                ref: dragRef,
                props: locked ? { ...dragAttrs } : { ...dragAttrs, ...dragListeners },
              }}
              footer={
                // The marks' line, held empty: the marks stand on it from
                // outside her face, whose hover is her card alone.
                foot ? <Box sx={{ height: CONTROLS.teams.tileState }} /> : undefined
              }
            />
          </ChampFace>
        ) : (
          // A member who left the account still holds the slot — the fight
          // skips them, the tile says why, and the menu takes them out.
          <EmptySlot
            foot={foot}
            drop={dropOver}
            slotRef={dragRef}
            label={<Typography variant="hint">{t("teams.memberLeft")}</Typography>}
          />
        )}
        {member.absent && (
          // NOT ON THIS ACCOUNT, said by one mark under the name; the press
          // asks who takes her place.
          <Box
            sx={{
              position: "absolute",
              left: 0,
              right: 0,
              bottom: 0,
              height: CONTROLS.teams.tileState,
              display: "flex",
              justifyContent: "center",
              alignItems: "center",
            }}
          >
            <IconLabel label={t("teams.memberAbsent")} detail={lockedWhy ?? t("teams.replaceTip")}>
              <span>
                <ButtonBase
                  aria-label={t("teams.replace")}
                  disabled={locked}
                  // The tile under it drags: this press is not a drag.
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={onReplace}
                  sx={{ ...ROUNDED, color: "error.main", display: "flex" }}
                >
                  <ErrorOutlineRounded sx={{ fontSize: CONTROLS.plans.leadMark }} />
                </ButtonBase>
              </span>
            </IconLabel>
          </Box>
        )}
        {leads && <LeadFlag corner="bottom" />}
        {gapBefore && <GapDrop index={index} edge={gapBefore} dragging={dragging} />}
        {gapAfter && <GapDrop index={index + 1} edge="end" dragging={dragging} />}
      </Box>
      <RowMenu
        at={menu}
        onClose={() => setMenu(null)}
        heading={t("teams.memberMenu")}
        name={memberName}
        change={[
          <MenuRow
            key="replace"
            icon={<MenuIcon of="replace" />}
            label={t("teams.replace")}
            detail={t("teams.replaceTip")}
            disabled={locked}
            onClick={() => {
              onReplace();
              setMenu(null);
            }}
          />,
          ...(member.resolved && onSkillPriorities
            ? [
                <MenuRow
                  key="plan"
                  icon={<MenuIcon of="skillPriorities" />}
                  label={nameMarks(
                    t("field.planSkillPrioritiesFor", { name: markName(memberName) }),
                  )}
                  reads
                  onClick={() => {
                    onSkillPriorities();
                    setMenu(null);
                  }}
                />,
              ]
            : []),
          // Her own menu, one step in.
          ...(member.resolved?.champ
            ? [
                <ChampSubmenuRow
                  key="champ"
                  heroId={member.resolved.champ.id}
                  onClose={() => setMenu(null)}
                />,
              ]
            : []),
        ]}
        arrange={[
          ...(onFirst
            ? [
                <MenuRow
                  key="first"
                  icon={<MenuIcon of="moveFirst" />}
                  label={t("field.moveFirst")}
                  detail={t("field.leads")}
                  disabled={locked || index === 0}
                  onClick={() => {
                    onFirst();
                    setMenu(null);
                  }}
                />,
              ]
            : []),
          <MenuRow
            key="left"
            icon={<MenuIcon of="moveLeft" />}
            label={t("field.moveLeft")}
            disabled={locked || index === 0}
            onClick={() => {
              onMove(-1);
              setMenu(null);
            }}
          />,
          <MenuRow
            key="right"
            icon={<MenuIcon of="moveRight" />}
            label={t("field.moveRight")}
            disabled={locked}
            onClick={() => {
              onMove(1);
              setMenu(null);
            }}
          />,
        ]}
        del={{ label: t("field.removeFromTeam"), run: onRemove, disabled: locked }}
      />
    </>
  );
}

type GapEdge = "between" | "start" | "end";

/**
 * The insert zone BETWEEN two member tiles: dropping here puts the dragged
 * member in front of `index` and shifts the rest (`moveMember`'s "gap").
 *
 * An overlay on the tile's own box, never a sibling in the row — it reaches
 * `gapReach` into the tiles either side, so the field is exactly as wide with
 * it as without. It takes no pointer (dnd-kit reads rectangles, the tile
 * underneath keeps its clicks and its hover) and it is a target only while a
 * drag WOULD land somewhere new: the gaps either side of the dragged tile
 * itself change nothing, so they stay dark. Where it overlaps a tile the
 * smaller rectangle wins `boardCollision`, so the tile's middle still swaps.
 */
function GapDrop({
  index,
  edge,
  dragging,
}: {
  /** The order index the dragged member lands in front of. */
  index: number;
  edge: GapEdge;
  dragging: DragData | null;
}) {
  const lands = dragging != null && dragging.index !== index && dragging.index + 1 !== index;
  const { setNodeRef, isOver } = useDroppable({
    // The edge is in the id: the pool's start and the field's end share an
    // index, and dnd-kit keeps one droppable per id.
    id: `gapzone:${index}:${edge}`,
    data: { zone: "gap", index } satisfies DropData,
    disabled: !lands,
  });
  const reach = CONTROLS.plans.gapReach;
  return (
    <Box
      ref={setNodeRef}
      sx={(theme) => {
        // Both from tokens: the row's own gap, and the reach either side.
        const gap = theme.spacing(CONTROLS.gap.toolbar);
        const back = `calc(-1 * (${gap} + ${reach}px))`;
        const span = `calc(${gap} + ${reach * 2}px)`;
        return {
          position: "absolute",
          top: 0,
          bottom: 0,
          display: "flex",
          pointerEvents: "none",
          // A row's ends are as wide as a seam between two tiles: they reach
          // out past the row's edge as far as a gap does (the pool's front was a sliver to aim at).
          width: span,
          justifyContent: "center",
          ...(edge === "end" ? { right: back } : { left: back }),
        };
      }}
    >
      {lands && isOver && (
        <Box
          data-testid="field-insert-line"
          sx={{
            width: CONTROLS.plans.insert,
            borderRadius: CONTROLS.badgeRadius,
            bgcolor: "primary.main",
          }}
        />
      )}
    </Box>
  );
}

/** An empty slot: a drop target while dragging, and otherwise the way in —
 *  clicking it opens the picker. */
function SlotDrop({
  index,
  dragging,
  onClick,
  foot,
}: {
  index: number;
  /** As `SlotTile`'s. */
  foot: boolean;
  dragging: DragData | null;
  /** Absent on a LOCKED team: the slot still draws and still takes a drop
   *  target's place in the grid, it just does not open the picker. */
  onClick?: () => void;
}) {
  const t = useT();
  const { setNodeRef: dropRef, isOver: dropOver } = useDroppable({
    id: `slotzone:${index}`,
    data: { zone: "slot", index } satisfies DropData,
  });
  return (
    <Box
      role={onClick ? "button" : undefined}
      aria-label={onClick ? t("teams.addChampions") : undefined}
      onClick={dragging ? undefined : onClick}
      sx={{ cursor: dragging || !onClick ? undefined : "pointer" }}
    >
      <EmptySlot
        foot={foot}
        drop={dropOver}
        slotRef={dropRef}
        label={
          dragging ? (
            <AddRounded fontSize="small" />
          ) : (
            <Typography variant="hint">{t("field.emptySlot")}</Typography>
          )
        }
      />
    </Box>
  );
}

/** An EMPTY slot: a member tile's footprint, dashed. */
function EmptySlot({
  foot,
  drop,
  slotRef,
  label,
}: {
  foot: boolean;
  drop: boolean;
  slotRef: (el: HTMLElement | null) => void;
  label: ReactNode;
}) {
  return (
    <Stack
      ref={slotRef}
      sx={() => ({
        width: CONTROLS.champGrid.cellW,
        height: tileH(foot),
        alignItems: "center",
        justifyContent: "center",
        boxSizing: "border-box",
        borderRadius: CONTROLS.badgeRadius,
        border: CONTROLS.hairline,
        borderStyle: "dashed",
        borderColor: drop ? "primary.main" : "divider",
        color: "text.disabled",
        ...(drop && {
          bgcolor: withAlpha(PALETTE_VAR.primary, CONTROLS.plans.chip.fill),
          boxShadow: `0 0 0 ${CONTROLS.plans.insert}px ${withAlpha(PALETTE_VAR.primary, CONTROLS.plans.dropRing)}`,
        }),
      })}
    >
      {label}
    </Stack>
  );
}

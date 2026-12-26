// TEAM SETUP — the Optimizer's first TAB (it began life
// as a header mode). One PLAN on screen: its members in optimization order
// (first in line picks gear first — the page's team bar shows the same
// members as chips), the Scenario tab's own Aura & area and Enemy cards
// shared across the team, the reserve count, and what happens after each
// member finishes. The PLAN only: how the team did
// is answered by the queue rail and the Results tab, and a third copy of it
// here was one surface too many. The plan lives wherever the
// host says — a stored TEAM (every edit saves straight onto it), or the
// session's CUSTOM scratch (the default subject: a
// one-shot plan that becomes a stored team the moment it is queued, or when
// Save as team names it). Running it is the rail's ▶ Optimize team.
//
// The team shares THREE cards (`SHARED_CARDS`): Aura & area, Enemy and the
// Gear pool, each with its own link on the member. Everything else a member
// runs with is the TEAM'S copy of her setup (`TeamMemberPlan.settings`), not
// the champion's document: a team is a document rather than a view onto the
// roster, so the same champion can sit in two teams with two setups.

import { memberSource, type FaceSource } from "../faceCard";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import LockRounded from "@mui/icons-material/LockRounded";
import RadioButtonUncheckedRounded from "@mui/icons-material/RadioButtonUncheckedRounded";
import SwapHorizRounded from "@mui/icons-material/SwapHorizRounded";
import ErrorOutlineRounded from "@mui/icons-material/ErrorOutlineRounded";
import ErrorRounded from "@mui/icons-material/ErrorRounded";
import type { AppConfig, RosterChamp } from "../api";
import type { HeroOf } from "../teamFight";
import {
  tagOption,
  Card,
  ColorDot,
  teamGroupLabel,
  EditLock,
  Explainer,
  MeasuredHover,
  MenuEmptyRow,
  ColumnsRow,
  ScrollColumn,
  NoteText,
  PickMenu,
  PickMenuHeading,
  PickMenuRow,
  type PickAction,
  StatusMark,
  UNNAMED_TEXT,
  useTypedDraft,
  whenLabel,
  WhenTip,
} from "../components";
import { useFold, useT } from "../i18n";
import { manualMark } from "../pageManual";
import { CONTROLS } from "../theme";
import { placeLabel, playsRank } from "../fightPlace";
import { fieldSize } from "../plans";
import { FaceStrip } from "../rosterPicker";
import { useBoxWidth, useWindowShape } from "../responsive";
import { useAccount } from "./useAccount";
import { AuraAreaCard, EnemyCard, GearPoolCard } from "./tabs";
import {
  champIndex,
  absentFaceOf,
  driftedLabel,
  activeTeamTag,
  layScenarioOnPlan,
  orderedTeamIds,
  pieceIndex,
  teamVerdictsOf,
  slicesDiffer,
  teamMatches,
  teamMenuRows,
  type TeamMenuRow,
  visibleTags,
  type AccountData,
  type OptimizerSettings,
  type Tags,
  type Team,
  type Teams,
  type TeamPlan,
  type TeamVerdict,
} from "./model";
import { teamScenarioSettings } from "./teamScenario";
import type { FightPlace } from "../plans";

/**
 * A SAVED TEAM'S FACES — one answer for every place that draws a team as
 * portraits: the pick list's rows AND the button that shows the team picked
 * (a face's hover in the list and on the button
 * after the pick read differently). Spread onto a `FaceStrip` or
 * `FitFaceStrip`: its members in field order — a member not on this account
 * still has a face (`Team.absent`) — each face naming its source (Known team
 * rule, `docs/face-cards.md`): her copy with THIS team's saved gear (Saved |
 * Now), and a member not on the account her identity card.
 */
export function useTeamFaces() {
  // A reader: the corpus the page on screen fetched (no store read per list).
  const { heroOf } = useAccount({ fetch: false });
  return useCallback(
    (saved: Team, champOf: (heroId: number) => RosterChamp | null) => ({
      champs: saved.order.map((heroId) => champOf(heroId) ?? absentFaceOf(saved, heroId, heroOf)),
      sourceOf: (face: { typeId: number }, i: number): FaceSource => {
        const heroId = saved.order[i];
        return memberSource(saved, {
          id: heroId != null && champOf(heroId) ? heroId : null,
          typeId: face.typeId,
        });
      },
    }),
    [heroOf],
  );
}

/** A team row's gear mark: red where a saved piece left the account, amber
 *  where the saved gear leaves a usable slot empty, amber
 *  where a member wears other gear than her saved one, nothing when every
 *  member here wears exactly what was saved. The Teams rail's words. */
function GearDriftMark({ v }: { v: TeamVerdict | undefined }) {
  const t = useT();
  if (!v) return null;
  if (v.gone > 0)
    return (
      <StatusMark
        icon={<ErrorRounded />}
        label={t("teams.gonePieces", { count: v.gone })}
        detail={t("teams.stateGoneTip")}
        color="error"
      />
    );
  if (v.empty > 0)
    return (
      <StatusMark
        icon={<ErrorOutlineRounded />}
        label={t("teams.emptySlots", { count: v.empty })}
        detail={t("teams.stateEmptyTip")}
        color="warning"
      />
    );
  if (v.drifted === 0) return null;
  return (
    <StatusMark
      icon={<SwapHorizRounded />}
      label={driftedLabel(t, v)}
      detail={t("teams.stateDriftedTip")}
      color="warning"
    />
  );
}

/** The two headings of a list that puts the teams built for a place first. */
const BUILT_HERE = "built-here";
const BUILT_ELSEWHERE = "built-elsewhere";

const teamsBuiltFor = (teams: Teams, ids: readonly string[], place: FightPlace): string[] =>
  ids.filter((id) => playsRank(teams.teams[id]?.battle.place ?? null, place) != null);
const without = (ids: readonly string[], drop: readonly string[]): string[] =>
  ids.filter((id) => !drop.includes(id));

/**
 * The ROWS every team pick list draws — the Optimizer's subject picker and
 * the Battle screen's team subject (the Battle list had
 * grown its own headings and its own row, and read as a foreign list). The
 * user's SECTIONS head the list, then Ungrouped, then the unnamed drafts —
 * the same grouping the Teams rail draws, so a section made there is a
 * heading here too (`groupTeamIds`). An account with no sections sees no
 * headings, which is the flat list this has always been.
 *
 * `rowExtra` is what a host may say about ONE team — the Battle screen dims
 * a team that cannot fight and marks the ones saved for the open picker.
 * The list itself never reorders for it: a team is where the user filed it.
 * Only a host that picks a team FOR a place (`builtFor`) gets the teams built
 * for that place under their own heading at the top.
 */
export function TeamPickRows({
  teams,
  teamId,
  champOf,
  lastRunMs,
  nowMs,
  onPick,
  onPickCommit,
  pickedId,
  pickedIds,
  rowExtra,
  ids,
  builtFor,
}: {
  teams: Teams;
  /** The selected team; null for none. */
  teamId: string | null;
  champOf: (heroId: number) => RosterChamp | null;
  lastRunMs: (teamId: string) => number | null;
  /** One clock per opening, so every row's "last ran" is measured against
   *  the same midnight. */
  nowMs: number;
  onPick: (teamId: string) => void;
  /** A DOUBLE CLICK: pick it AND commit. Where a host selects on a click
   *  and commits from its own press, this is the fast path that does both. */
  onPickCommit?: (teamId: string) => void;
  /** Which row reads as CHOSEN. Defaults to `teamId` — the subject on
   *  screen — so a list that merely shows the current team needs nothing;
   *  a host that selects before committing passes its own pick. */
  pickedId?: string | null;
  /** SEVERAL rows chosen at once — a list you tick (the Gear filter's
   *  wearers). Wins over `pickedId`. */
  pickedIds?: ReadonlySet<string>;
  rowExtra?: (
    teamId: string,
    team: Team,
  ) => {
    disabled?: boolean;
    reason?: string;
    mark?: ReactNode;
    /** A second verb on the row, beside the pick itself. */
    actions?: PickAction[];
  } | null;
  /** Only these teams, in the list's own order — what a host's filter box
   *  left. Undefined = every team, which is what a list with no filter
   *  wants. */
  ids?: readonly string[];
  /** The place the team is picked for: teams built for it head the list. */
  builtFor?: FightPlace;
}) {
  const t = useT();
  // ONCE for the whole list: this reads the account, and reading it per row
  // is the decode-per-row stall the fight lists already learned about.
  const teamFaces = useTeamFaces();
  const { data } = useAccount({ fetch: false });
  // GEAR VS. TEAM, once per list: the Teams page's own verdict, so a row
  // here says "not wearing the saved gear" exactly when the rail does.
  const verdicts = useMemo(
    () => teamVerdictsOf(teams, champIndex(data?.champions ?? []), pieceIndex(data?.pieces ?? [])),
    [data?.champions, data?.pieces, teams],
  );
  const listed = ids ?? orderedTeamIds(teams);
  const here = builtFor ? teamsBuiltFor(teams, listed, builtFor) : [];
  const rest = teamMenuRows(teams, here.length ? without(listed, here) : ids);
  const rows: TeamMenuRow[] = here.length
    ? [
        { kind: "head", key: BUILT_HERE, groupId: "" },
        ...here.map((id) => ({ kind: "team", id }) as const),
        // The user's own groups have headings; a flat list needs one here.
        ...(rest[0]?.kind === "team"
          ? [{ kind: "head", key: BUILT_ELSEWHERE, groupId: "" } as const]
          : []),
        ...rest,
      ]
    : rest;
  return (
    <>
      {/* `saved`, not `t`: the row's own translate function is `t`, and the
        old name shadowed it. The user's SECTIONS head the list, then
        Ungrouped, then the unnamed drafts — the same grouping the Teams
        rail draws, so a section made there is a heading here too
        (`groupTeamIds`). An account with no sections sees no headings,
        which is the flat list this has always been. */}
      {rows.map((row) =>
        row.kind === "head" ? (
          <PickMenuHeading key={row.key}>
            {row.key === BUILT_HERE
              ? t("farm.builtForHere")
              : row.key === BUILT_ELSEWHERE
                ? t("teamMode.otherTeams")
                : teamGroupLabel(teams, row.groupId, t)}
          </PickMenuHeading>
        ) : (
          (() => {
            const id = row.id;
            const saved = teams.teams[id];
            if (!saved) return null;
            // The members are the STRIP, in field order:
            // the first `fieldSize` stand on the field and the "+N" is
            // literally the pool. The row used to carry a colour dot and
            // "N members" — no face at all — and an unnamed team, named
            // after its members, put the member list where a name goes
            // and clipped at four. The team's colour rings the first face
            // instead, and the unnamed team is titled as what it is.
            const place = saved.battle.place;
            const fielded = place ? Math.min(saved.order.length, fieldSize(place)) : 0;
            const pool = saved.order.length - fielded;
            const field =
              place == null
                ? t("teamMode.memberCount", { count: saved.order.length })
                : pool > 0
                  ? t("teamMode.fieldedPool", { fielded, pool })
                  : t("teamMode.fielded", { fielded });
            const detail = [
              place ? placeLabel(t, place) : null,
              field,
              saved.unnamed ? t("teamMode.unnamedDetail") : null,
            ]
              .filter(Boolean)
              .join(" · ");
            const extra = rowExtra?.(id, saved);
            const ran = lastRunMs(id);
            const when = ran == null ? null : whenLabel(t, ran, nowMs);
            return (
              <PickMenuRow
                key={id}
                selected={
                  pickedIds
                    ? pickedIds.has(id)
                    : id === (pickedId !== undefined ? pickedId : teamId)
                }
                disabled={extra?.disabled}
                onClick={() => onPick(id)}
                onDoubleClick={onPickCommit ? () => onPickCommit(id) : undefined}
                faces={
                  // THE APP'S ONE CHAMPION CARD on a team's faces,
                  // with this team's saved gear — the same faces
                  // the picked team's button draws (`useTeamFaces`).
                  <FaceStrip {...teamFaces(saved, champOf)} />
                }
                /* The team's COLOUR leads its NAME, exactly as it does on
                 the picker's own button — not a ring on the first face
                 (that said "this champion is special" when the fact is
                 about the team) and not ahead of the portraits, where it
                 read as part of the strip.
                 Inside the title so it travels with the words it marks.

                 An unnamed team keeps its STORED name here, in the
                 unnamed style, the way the button and the Teams rail
                 show it — the app names a draft after where and when it
                 ran, and that is worth reading. The members being faces
                 is what lets it: a draft named after them no longer
                 needs the whole list to fit. */
                filterText={saved.name}
                title={
                  <Box
                    component="span"
                    sx={{
                      // FLEX and full width, not `inline-flex`: an inline
                      // box sizes to its content, so a long team name grew
                      // the title past the column instead of ellipsing in
                      // it. The row's own `noWrap` sits on the Typography
                      // above and cannot reach a child that lays itself
                      // out — this span has to bound its own name.
                      display: "flex",
                      alignItems: "center",
                      gap: CONTROLS.gap.wrap,
                      minWidth: 0,
                      width: "100%",
                      ...(saved.unnamed ? UNNAMED_TEXT : {}),
                    }}
                  >
                    <ColorDot color={saved.color} />
                    {/* The name is the only part that shrinks, and it
                      ellipses on its own: the row's `noWrap` is on the
                      Typography ABOVE this span and cannot clip a child
                      that sets its own overflow. */}
                    <MeasuredHover label={saved.name}>
                      {(ref) => (
                        <Box
                          ref={ref}
                          component="span"
                          sx={{
                            minWidth: 0,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {saved.name}
                        </Box>
                      )}
                    </MeasuredHover>
                  </Box>
                }
                detail={detail}
                /* No DRAFT mark: an unnamed team is always filed under
                 the "Unnamed · from the Optimizer" heading (its group
                 is built in and nothing else lands there), so the mark
                 only ever restated the heading above it —
                 "being in that group is prolly enough".
                 A mark earns its place by saying something the row's
                 position does not. */
                status={
                  <>
                    {extra?.mark}
                    <GearDriftMark v={verdicts.get(id)} />
                    {saved.locked && (
                      <StatusMark
                        icon={<LockRounded />}
                        label={t("teamMode.lockedMark")}
                        detail={t("teamMode.lockedMarkTip")}
                        color="primary"
                      />
                    )}
                    {!saved.unnamed && saved.plan == null && (
                      <StatusMark
                        icon={<RadioButtonUncheckedRounded />}
                        label={t("teamMode.noPlanMark")}
                      />
                    )}
                  </>
                }
                when={when?.short}
                whenTip={ran == null ? undefined : <WhenTip ms={ran} />}
                tip={saved.name}
                // The team's note under its name,
                // then why the row cannot be picked here, when it cannot.
                tipDetail={
                  saved.note != null ? (
                    <>
                      <NoteText text={saved.note} />
                      {extra?.reason != null && (
                        <Box component="span" sx={{ display: "block" }}>
                          {extra.reason}
                        </Box>
                      )}
                    </>
                  ) : (
                    extra?.reason
                  )
                }
                actions={extra?.actions}
              />
            );
          })()
        ),
      )}
      {teams.order.length === 0 && <MenuEmptyRow label={t("teamMode.noSavedTeams")} />}
    </>
  );
}

/**
 * THE TEAM LIST HUNG OFF A CONTROL — every "which team?" that opens from a
 * button or a chip (a routine's team leg, "Copy … from team", "Add to team").
 * The rows are `TeamPickRows`, so a team reads the same in every list: its
 * faces, its section, its place. Mount it only while open: the rows read the
 * account once per mount.
 */
export function TeamPickMenu({
  anchorEl,
  onClose,
  teams,
  champOf,
  ids,
  teamId = null,
  lastRunMs = () => null,
  onPick,
  rowExtra,
  footer,
  builtFor,
}: {
  anchorEl: HTMLElement | null;
  onClose: () => void;
  teams: Teams;
  champOf: (heroId: number) => RosterChamp | null;
  /** Only these teams; every team when undefined. */
  ids?: readonly string[];
  teamId?: string | null;
  lastRunMs?: (teamId: string) => number | null;
  /** The menu closes, then the host hears which team. */
  onPick: (teamId: string) => void;
  rowExtra?: Parameters<typeof TeamPickRows>[0]["rowExtra"];
  footer?: ReactNode;
  /** The place the team is picked for: teams built for it head the list. */
  builtFor?: FightPlace;
}) {
  const t = useT();
  const fold = useFold();
  const [nowMs] = useState(() => Date.now());
  const [query, setQuery] = useState("");
  const listed = orderedTeamIds(teams, ids);
  const here = builtFor ? teamsBuiltFor(teams, listed, builtFor) : [];
  // In the order shown, so Enter takes the top row.
  const all = here.length ? [...here, ...without(listed, here)] : listed;
  const q = fold(query.trim());
  const shown = all.filter((id) => teamMatches(teams, id, q, fold, champOf));
  return (
    <PickMenu
      anchorEl={anchorEl}
      open={anchorEl != null}
      onClose={onClose}
      rowCount={all.length}
      filter={{
        value: query,
        onChange: setQuery,
        placeholder: t("subject.filterTeams"),
        noMatch: shown.length === 0,
        // Enter on a filter that matches nothing picks nothing.
        onEnter: () => {
          if (shown.length === 0) return;
          onClose();
          onPick(shown[0]);
        },
      }}
      empty={{
        title: t("subject.noTeams"),
        detail: t("subject.noTeamsDetail", { page: t("nav.champions") }),
      }}
      noMatch={{ title: t("subject.noTeamMatches"), detail: t("subject.noTeamMatchesDetail") }}
      footer={footer}
    >
      <TeamPickRows
        teams={teams}
        ids={shown}
        teamId={teamId}
        champOf={champOf}
        lastRunMs={lastRunMs}
        nowMs={nowMs}
        onPick={(id) => {
          onClose();
          onPick(id);
        }}
        rowExtra={rowExtra}
        builtFor={builtFor}
      />
    </PickMenu>
  );
}

export function TeamMode({
  data,
  heroOf,
  config,
  plan,
  patchPlan,
  lockedWhy,
  place,
  setPlace,
  teamLeader,
  onSaveTags,
}: {
  data: AccountData;
  heroOf: HeroOf;
  config: AppConfig | null;
  /** The plan on screen. The host keys this component by subject (team id or
   *  "custom"), so the scenario holder below re-seeds when it changes. */
  plan: TeamPlan;
  /** THE plan write path — the host decides where the plan lives: saved onto
   *  a stored team (materialized on its first edit), or the session's Custom
   *  scratch. */
  patchPlan: (mut: (p: TeamPlan) => void) => void;
  /** Why every write below is dead — set when the shown team is LOCKED,
   *  undefined when it is not. The controls take it straight as their hint;
   *  `patchTeamPlan` refuses underneath either way. */
  lockedWhy?: string;
  /** WHERE the team fights — the team's own place (`Team.battle.place`), or
   *  the scratch's. The Enemy card's Where row edits it here, and that MOVES
   *  where the team runs: one store, one place. */
  place: FightPlace | null;
  setPlace: (place: FightPlace | null) => void;
  /** Who leads the team on screen — the Aura card offers her aura in one
   *  press. Null for the Custom scratch, which has no field order. */
  teamLeader: { typeId: number; name: string } | null;
  /** The Gear pool card's exclusion picker edits tags too. */
  onSaveTags: (tags: Tags) => void;
}) {
  const { phone } = useWindowShape();
  const [box, width] = useBoxWidth();
  // The three shared cards edit a full OptimizerSettings holder; only their
  // slices are read back onto the plan, and the place onto the team.
  const [scenario, setScenario] = useState<OptimizerSettings>(() =>
    teamScenarioSettings(config, plan, place),
  );
  const adoptScenario = (next: OptimizerSettings) => {
    setScenario(next);
    // The place is the team's own, written below — the plan keeps the
    // enemy without it.
    patchPlan((p) => layScenarioOnPlan(p, next));
    if (slicesDiffer(next.damage.enemy.place, place)) setPlace(next.damage.enemy.place);
  };
  const setScenarioMut = (mut: (s: OptimizerSettings) => void) => {
    const next = structuredClone(scenario);
    mut(next);
    adoptScenario(next);
  };

  // WHO is in the team, WHAT ORDER they run in, and what each one runs WITH
  // are all answered by the page's team bar now:
  // champions are ticked in the header's picker, the chips drag
  // left-to-right into running order, and a right-click on one reaches its
  // config. So this tab is the SHARED half only — what every member has in
  // common, which is the only thing a per-member chip cannot say.
  // Card order: Aura & area, then the card about how the RUN behaves, then
  // the Enemy last. The leader and the place are settled first, the
  // mechanics of the queue next, and the target — the one card that gets
  // dialed in and re-dialed — sits at the end where it is easy to return to.
  // The Gear pool joins the left stack under the run card. Aura & area, Gear
  // pool and Enemy are the settings tabs' own cards, shared across the team
  // the same way. This tab is the SETUP only — how the team did is the queue
  // rail's and the Results tab's answer, not a third copy of it here.
  // A list, not a fragment: a column counts its cards (`ScrollColumn`).
  const left = [
    <AuraAreaCard
      key="aura"
      settings={scenario}
      onChange={adoptScenario}
      areaBonusLevels={data.areaBonusLevels}
      teamLeader={teamLeader}
      readOnly={lockedWhy != null}
    />,
    // ONE card for everything a finishing member triggers: reserving its
    // pieces, equipping them, tagging them and saving them are one subject —
    // what the queue does when a run ends — and two cards asking it split the
    // answer in half. The reserve leads, because it is what happens FIRST and
    // the only one of the four that is not optional.
    <AfterFinishCard
      key="after"
      plan={plan}
      patchPlan={patchPlan}
      lockedWhy={lockedWhy}
      data={data}
    />,
    // The shared Gear pool — the same card the Slots tab shows a member, here
    // as the team's own copy. No champion to keep out of her own exclusions:
    // the team is nobody.
    <GearPoolCard
      key="pool"
      settings={scenario}
      set={setScenarioMut}
      data={data}
      championId={null}
      heroOf={heroOf}
      onSaveTags={onSaveTags}
      readOnly={lockedWhy != null}
    />,
  ];
  // The Enemy card carries the stage picker, and a pick writes the team's
  // shared enemy AND its place — both part of what the team IS. `readOnly`
  // is the cards' own existing gate (it is how a LINKED member's copy is
  // shown), so a locked team reuses it rather than growing a second way to be
  // uneditable.
  const enemy = (
    <EnemyCard
      key="enemy"
      settings={scenario}
      set={setScenarioMut}
      heroOf={heroOf}
      readOnly={lockedWhy != null}
    />
  );
  // TWO columns, placed by hand: the three short cards stack on the left and
  // add up to about the Enemy's height, the Enemy takes the right (a masonry
  // balanced by height left one column mostly blank). Each column scrolls on
  // its own, the Enemy inside its card (`docs/ui-rules.md`, "Each column
  // scrolls on its own"). One column when the window cannot hold two.
  const columns = !phone && width >= 2 * CONTROLS.cardGrid.minW + CONTROLS.layout.boardGap;
  return (
    // A locked team's controls here are dead: the zone says so (`EditLock`).
    // The lock sentence is the PAGE's, said once above the tabs for all of
    // them; `lockedWhy` still reaches the controls below, which explain
    // themselves in their own hovers.
    <EditLock why={lockedWhy}>
      <Box ref={box} sx={{ flex: 1, minWidth: 0 }}>
        {columns ? (
          <ColumnsRow
            sx={{
              display: "flex",
              gap: CONTROLS.gap.section,
              "& > *": { flex: "1 1 0", minWidth: 0 },
            }}
          >
            <ScrollColumn keep="optimizer/team/0" lane={0}>
              {left}
            </ScrollColumn>
            <ScrollColumn keep="optimizer/team/1" lane={1}>
              {enemy}
            </ScrollColumn>
          </ColumnsRow>
        ) : (
          <Stack spacing={CONTROLS.gap.section}>
            {left}
            {enemy}
          </Stack>
        )}
      </Box>
    </EditLock>
  );
}

/** WHEN A MEMBER FINISHES — what the queue does with their top builds. */
export function AfterFinishCard({
  plan,
  patchPlan,
  lockedWhy,
  data,
}: {
  plan: TeamPlan;
  patchPlan: (mut: (p: TeamPlan) => void) => void;
  /** See `TeamMode`'s. */
  lockedWhy?: string;
  data: AccountData;
}) {
  const t = useT();
  // The tags this plan may point at, decided ONCE: the switch's default
  // pick and the Select's options have to be the same list, or the switch
  // can seed an id the Select cannot render. Every SHOWN tag, used or not:
  // this picks what the run WILL mark, so a tag that marks no gear yet is
  // exactly the one a fresh plan wants (the `unused` side of `tagPickOptions`).
  const pickableTags = visibleTags(data.tags);
  return (
    <Card title={t("teamMode.afterFinishTitle")} tip={t("teamMode.afterFinishTip")}>
      <Stack spacing={1}>
        {/* A label and a count, not a sentence with a number wedged into
          the middle of it — the hint below says
          what reserving DOES, so the row itself does not have to. */}
        <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
          <Typography variant="body">{t("teamMode.reserveTopBuilds")}</Typography>
          <Explainer wrap tip={lockedWhy}>
            <span>
              <ReserveTopField
                value={plan.reserveTop}
                disabled={lockedWhy != null}
                onChange={(n) => patchPlan((p) => (p.reserveTop = n))}
              />
            </span>
          </Explainer>
          <Typography variant="hint">{t("teamMode.reserveHint")}</Typography>
        </Stack>
        <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
          <Explainer wrap tip={lockedWhy}>
            <span {...manualMark("teamMode.equipBest")}>
              <Switch
                checked={plan.autoEquip}
                disabled={lockedWhy != null}
                onChange={(e) => patchPlan((p) => (p.autoEquip = e.target.checked))}
              />
            </span>
          </Explainer>
          <Typography variant="body">{t("teamMode.equipBest")}</Typography>
          <Typography variant="hint">{t("teamMode.equipBestHint")}</Typography>
        </Stack>
        {/* The team's tag is the TEAM's, not the app-wide auto-tag:
a team marks its members' winning
            gear with the tag this plan names, and Settings → Tags
            answers the different question of what a hand-run marks.
            So switching this on picks a tag straight away rather
            than offering a "borrow the other one" option — on with
            nothing chosen would mark nothing. */}
        <Stack
          direction="row"
          spacing={1}
          sx={{
            alignItems: "center",
            flexWrap: "wrap",
            rowGap: CONTROLS.gap.wrap,
          }}
        >
          <Switch
            {...manualMark("teamMode.tagPieces")}
            checked={plan.autoTagOn}
            disabled={lockedWhy != null}
            onChange={(e) =>
              patchPlan((p) => {
                p.autoTagOn = e.target.checked;
                if (p.autoTagOn && p.tagId == null) p.tagId = pickableTags[0]?.id ?? null;
              })
            }
          />
          <Typography variant="body">{t("teamMode.tagPieces")}</Typography>
          <TextField
            select
            disabled={lockedWhy != null || !plan.autoTagOn}
            // Only an id the OPTIONS carry, never `plan.tagId` raw:
            // a tag deleted (or hidden) since the plan was saved has
            // no MenuItem, and MUI renders an out-of-range Select as a
            // blank field with no way back. Empty reads as "nothing
            // chosen", which is what it now is, and the hint below says
            // so.
            value={pickableTags.some((s) => s.id === plan.tagId) ? plan.tagId : ""}
            onChange={(e) =>
              patchPlan((p) => (p.tagId = e.target.value === "" ? null : Number(e.target.value)))
            }
            sx={{ width: CONTROLS.fieldW.pick }}
            fullWidth={false}
          >
            {pickableTags.map(tagOption)}
          </TextField>
          {/* On with nothing chosen marks nothing, and a switch that
              silently does nothing is the one state worth saying out
              loud — reachable on a plan saved when the picker still
              offered to borrow the app-wide tag, on an account with
              no tags at all, and on a plan whose chosen tag has
              since been DELETED. That last one is why the test is
              `activeTeamTag` rather than `tagId == null`: a
              dangling id left the Select rendering blank (MUI has no
              option to match) with nothing on screen to say why. */}
          {plan.autoTagOn && activeTeamTag(data.tags, plan) == null && (
            <Typography variant="hint">{t("teamMode.pickATag")}</Typography>
          )}
        </Stack>
        <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
          <Explainer wrap tip={lockedWhy}>
            <span {...manualMark("teamMode.saveWinnerSnapshot")}>
              <Switch
                checked={plan.refreshSnapshot}
                disabled={lockedWhy != null}
                onChange={(e) => patchPlan((p) => (p.refreshSnapshot = e.target.checked))}
              />
            </span>
          </Explainer>
          <Typography variant="body">{t("teamMode.saveWinnerSnapshot")}</Typography>
        </Stack>
      </Stack>
    </Card>
  );
}

/** How many builds the reserve keeps per champion — at least one. Its own
 *  component so the typed draft (`useTypedDraft`) has a hook to live in. */
function ReserveTopField(props: {
  value: number;
  disabled: boolean;
  onChange: (n: number) => void;
}) {
  // DEFERRED: each report deep-clones the account's teams and writes the whole
  // document (`patchTeamPlan` → `teamsSync`), so "12" would do it twice.
  const field = useTypedDraft(
    String(props.value),
    (raw) => props.onChange(Math.max(1, Number(raw) || 1)),
    true,
  );
  return (
    <TextField
      type="number"
      disabled={props.disabled}
      {...field}
      sx={{ width: CONTROLS.fieldW.count }}
      fullWidth={false}
    />
  );
}

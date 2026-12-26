// The four KEY LEG dialogs of a routine (src/keyLegs.ts): Clan Boss, Faction
// Wars, Doom Tower and Cursed City. One column of titled blocks, as the arena leg dialog
// ("use the style we already have"). Each edits a copy
// and hands it back on Save. What the game says right now (keys, damage,
// open crypts, floors) is shown where it was read; a leg plays without it.

import { savedOfTeam } from "./champFacesContext";
import { PrePlayChip, PrePlayRow } from "./runConsole";
import { type PrePlay } from "./plans";
import { useMemo, useState, type ComponentProps, type ReactNode } from "react";
import AddRounded from "@mui/icons-material/AddRounded";
import CheckRounded from "@mui/icons-material/CheckRounded";
import CloseRounded from "@mui/icons-material/CloseRounded";
import EditRounded from "@mui/icons-material/EditRounded";
import ContentCopyRounded from "@mui/icons-material/ContentCopyRounded";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import FormControlLabel from "@mui/material/FormControlLabel";
import Checkbox from "@mui/material/Checkbox";
import Divider from "@mui/material/Divider";
import IconButton from "@mui/material/IconButton";
import MenuItem from "@mui/material/MenuItem";
import type { Theme } from "@mui/material/styles";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import type { KeyState, SavedTeam } from "./api";
import {
  Block,
  NewGearFields,
  Choice,
  GearFlag,
  LegDialog,
  MaxMinutesField,
  RefillBlock,
  RowWay,
  TeamButton,
  TimesBlock,
  useDraws,
  WAY_WORD,
  wayOptions,
} from "./arenaLegDialog";
import { HOUR_MS } from "./timeUnits";
import { isAppTeam, LEG_WAYS, pvpWay } from "./arenaPlan";
import {
  CardGrid,
  CardSpan,
  FieldRow,
  Explainer,
  BinIcon,
  IconLabel,
  InfoTip,
  KeyOrder,
  NumberField,
  useConfirm,
  PickMenu,
  PickMenuHeading,
  PickMenuRow,
  SettingSwitch,
  TruncatedText,
  hoverMarks,
  ValueRow,
  ViewTabs,
  useNowMs,
  weekdayLabel,
  WhenText,
  intOr,
  NameField,
  RemoveAllButton,
  markName,
} from "./components";
import { clanBossDifficulties, clanBossDifficultyLabel, difficultyLabel } from "./gameSurface";
import {
  AURA_KEYS,
  auraKeyName,
  type AuraOrder,
  deckTeam,
  defaultAuraOrder,
  defaultTraitOrder,
  forestBosses,
  forestKindLabel,
  type ForestBossGroup,
  type ForestBossInfo,
  TRAIT_STATS,
  traitStatName,
  type TraitOrder,
} from "./grimForest";
import { useT, type I18nKey, type TranslateFn } from "./i18n";
import {
  DT_HARD,
  copyBossRow,
  copyForestWho,
  otherForestDifficulty,
  DT_NORMAL,
  HARD_FIRST,
  FW_HARD,
  FW_NORMAL,
  LEG_BOSS,
  cryptFaction,
  freshCryptRow,
  wholeHours,
  keysToTop,
  planClanBossKeys,
  towerBossFloors,
  towerBosses,
  towerRotations,
  type ClanBossDay,
  type ClanBossStep,
  type CursedCityStep,
  type DoomTowerStep,
  type FactionDay,
  type FactionWarsStep,
  type FarmPick,
  type ForestBoss,
  type GrimForestStep,
  type KeyUse,
  type LiveArenaStep,
  GF_MAX_REDRAWS,
  appTeamRow,
  type AppTeamRow,
  MAX_RETRIES,
  picksForTry,
  type ForestPicks,
  type ForestTries,
  clampRetries,
  farmOf,
  SILVER_USES,
  DT_BOSS_HOWS,
  SILVER_WORDS,
  silverOf,
  liveArenaTeams,
  cbWayOf,
  planSourceOf,
  rowTeam,
  freshTwinsRow,
  regionRows,
  utcWeekday,
  type IronTwinsStep,
  type LegHow,
  type TwinsRow,
  TWINS_REFILL_GEMS,
  CB_FIGHT,
  rowSearchOf,
  teamSearchOf,
  forestGearTeam,
} from "./keyLegs";
import {
  champIndex,
  ENGINE_STAT_FIELDS,
  REGION_BY_KEY,
  champFaces,
  regionKeyLabel,
  regionLabel,
  regionGroupOf,
  regionGroupVariants,
  rosterRowOf,
  forestRoleName,
  type ForestRole,
  type ForestRoles,
  type AccountData,
  type Team,
  orderedTeamIds,
} from "./optimizer/model";
import { manualMark } from "./pageManual";
import { stageChampName, useStageBook } from "./stagePicker";
import { ownSourceOf, type FaceSource } from "./faceCard";
import { Bar } from "./pages/ArenaPage";
import { ChampSelectDialog } from "./optimizer/champTable";
import { saveTeamsFromOutside, useAccount } from "./optimizer/useAccount";
import { FaceStrip, LitFace } from "./rosterPicker";
import {
  CopyRolesButton,
  PickOrderList,
  useOtherRolesNote,
  type RoleSource,
} from "./liveRolesCard";
import { AffinityMark } from "./champIdentity";
import { fmtNum } from "./stats";
import type { HeroOf } from "./teamFight";
import { CONTROLS, solverAxisColor } from "./theme";
import { suggestName } from "./nameGen";

type Common<S> = {
  open: boolean;
  step: S;
  data: AccountData | null;
  heroOf: HeroOf;
  onSave: (step: S) => void;
  onClose: () => void;
};

/** One team out of `teams`, picked from the app's pick list — each row the
 *  team's faces over its name (docs/ui-rules.md: a list you pick from is a
 *  `PickMenu` of `PickMenuRow`s). The button shows the team picked, faces
 *  and all; "No team" while none is. */
function TeamPick(props: {
  label: string;
  value: number | null;
  teams: SavedTeam[];
  data: AccountData | null;
  heroOf: HeroOf;
  onChange: (id: number | null) => void;
  disabled?: boolean;
  /** What picking no team means here; "No team" by default. */
  noneLabel?: string;
  /** A team must be picked: no "no team" row. */
  required?: boolean;
  /** One width on every row of a list (`TeamButton`). */
  column?: boolean;
  /** The step equips the saved gear of the team with the same champions:
   * every face's card then shows that gear. */
  gear?: boolean;
  /** The rows ARE our own teams (a battle plan's): each face shows its
   *  team's saved gear whatever the step equips (Known team rule). */
  own?: boolean;
  /** A BEST row under the "no team" one (a boss row): on = BEST is picked, and the button says so. */
  best?: { on: boolean; onPick: () => void };
}) {
  const t = useT();
  const none = props.best?.on ? t("teamFight.best") : (props.noneLabel ?? t("keyLeg.noTeam"));
  const [at, setAt] = useState<HTMLElement | null>(null);
  const champById = champIndex(props.data?.champions ?? []);
  // The team whose gear the step equips, as the run picks it (`rowTeam`) —
  // named on the card for a game team, since the screen names only ours.
  const savedOf = (team: SavedTeam) =>
    props.gear || props.own
      ? savedOfTeam(rowTeam(props.data?.teams, team)?.team, !isAppTeam(team.id))
      : undefined;
  const faces = (team: SavedTeam) => (
    <FaceStrip
      champs={champFaces(team.heroIds, champById, props.heroOf)}
      sourceOf={ownSourceOf(savedOf(team))}
    />
  );
  const picked = props.best?.on ? null : (props.teams.find((x) => x.id === props.value) ?? null);
  const pick = (id: number | null) => {
    setAt(null);
    props.onChange(id);
  };
  return (
    <>
      <TeamButton
        label={props.label}
        none={none}
        disabled={props.disabled}
        column={props.column}
        team={
          picked && {
            name: picked.name,
            champs: champFaces(picked.heroIds, champById, props.heroOf),
          }
        }
        sourceOf={ownSourceOf(picked ? savedOf(picked) : null)}
        onOpen={setAt}
      />
      <PickMenu
        anchorEl={at}
        open={at != null}
        onClose={() => setAt(null)}
        rowCount={props.teams.length + (props.required ? 0 : 1) + (props.best ? 1 : 0)}
      >
        {!props.required && (
          <PickMenuRow title={props.noneLabel ?? t("keyLeg.noTeam")} onClick={() => pick(null)} />
        )}
        {props.best && (
          <PickMenuRow
            title={t("teamFight.best")}
            detail={t("keyLeg.bestRow")}
            onClick={() => {
              setAt(null);
              props.best?.onPick();
            }}
          />
        )}
        {props.teams.map((team) => (
          <PickMenuRow
            key={team.id}
            faces={faces(team)}
            title={team.name}
            detail={t(isAppTeam(team.id) ? "keyLeg.ourTeam" : "keyLeg.gameTeam")}
            onClick={() => pick(team.id)}
          />
        ))}
      </PickMenu>
    </>
  );
}

/** The background way as `label` names it; its detail names it the same. */
const backgroundOption = (t: TranslateFn, label: string) =>
  ({
    value: "background",
    label,
    detail: t("keyLeg.howBackgroundDetail", { mode: label }),
  }) as const;

// ─── Clan Boss ──────────────────────────────────────────────────────────

type Role = "finish" | "spare" | "off";

/** A crypt's place in its Off | Normal | Hard group while it is not played —
 *  beside the two ladder keys, which are the corpus's. */
const FW_OFF = "off";

/** A row's second line (a crypt, an Iron Twins keep) starts under its
 *  controls: past the row's own name column. */
const underName = (th: Theme) =>
  `calc(${CONTROLS.fieldW.mode}px + ${th.spacing(CONTROLS.gap.toolbar)})`;

/** A row's stage (a crypt, an Iron Twins keep): "Highest won" — with the
 *  stage, once read — or one of its `top` stages. */
function StageSelect(props: {
  value: number | null;
  best: number | undefined;
  top: number;
  disabled: boolean;
  onChange: (stage: number | null) => void;
}) {
  const t = useT();
  return (
    <TextField
      select
      fullWidth={false}
      disabled={props.disabled}
      value={props.value == null ? "" : String(props.value)}
      onChange={(e) => props.onChange(e.target.value === "" ? null : Number(e.target.value))}
      sx={{ width: CONTROLS.fieldW.mode, flex: "none" }}
      slotProps={{
        select: { displayEmpty: true },
        htmlInput: { "aria-label": t("keyLeg.stage") },
      }}
    >
      <MenuItem value="">
        {props.best != null ? t("keyLeg.highestOf", { stage: props.best }) : t("keyLeg.highest")}
      </MenuItem>
      {Array.from({ length: props.top }, (_, i) => (
        <MenuItem key={i + 1} value={String(i + 1)}>
          {t("keyLeg.stageN", { stage: i + 1 })}
        </MenuItem>
      ))}
    </TextField>
  );
}

/** A row's team and, beside it, its way (a crypt, an Iron Twins keep); no
 *  team = the game's team on the picker. A new team starts on its default:
 *  its plan where it has one; a background run stays one. */
function TeamWay(props: {
  teams: SavedTeam[];
  teamId: number | null;
  how: LegHow;
  disabled: boolean;
  data: AccountData | null;
  heroOf: HeroOf;
  /** The leg equips saved gear: its faces show it (`TeamPick`'s `gear`). */
  gear?: boolean;
  onChange: (p: { teamId?: number | null; how: LegHow }) => void;
  /** The row's own pre-play (per row). */
  prePlay: PrePlay;
  onPrePlay: (prePlay: PrePlay) => void;
}) {
  const t = useT();
  const team = props.teams.find((x) => x.id === props.teamId);
  return (
    <>
      <TeamPick
        column
        label={t("arenaLeg.teams")}
        value={props.teamId}
        teams={props.teams}
        data={props.data}
        heroOf={props.heroOf}
        disabled={props.disabled}
        gear={props.gear}
        noneLabel={t("keyLeg.pickerTeam")}
        onChange={(teamId) => {
          const picked = props.teams.find((x) => x.id === teamId);
          const how =
            props.how === "background"
              ? props.how
              : picked && planSourceOf(props.data?.teams, picked)
                ? "plan"
                : "auto";
          props.onChange({ teamId, how });
        }}
      />
      <Box sx={{ flex: "none" }}>
        <RowWay
          team={team ?? { id: props.teamId ?? 0, heroIds: [] }}
          data={props.data}
          value={props.how}
          compact
          disabled={props.disabled}
          onChange={(how) => props.onChange({ how })}
          options={wayOptions(t, ["background", ...LEG_WAYS])}
        />
      </Box>
      <PrePlayChip
        value={props.prePlay}
        onChange={props.onPrePlay}
        way={props.how}
        place={null}
        search={team ? rowSearchOf(props.data?.teams, team) : null}
        dead={props.disabled ? t("prePlay.deadRowOffReason") : undefined}
      />
    </>
  );
}

/** What every leg with new gear asks: what happens to the gear it drops. */
function NewGearBlock(
  props: Pick<ComponentProps<typeof NewGearFields>, "value" | "onChange"> & {
    data: AccountData | null;
  },
) {
  const t = useT();
  return (
    <Block heading={t("routine.newGearTitle")}>
      <NewGearFields
        accountId={props.data?.accountId}
        value={props.value}
        onChange={props.onChange}
      />
    </Block>
  );
}

/** Each day of a leg whose lost battle keeps its key: whether it pushes a
 *  stage further, and how often it tries again. */
function EachDayBlock(props: {
  push: boolean;
  retries: number;
  onChange: (p: { push?: boolean; retries?: number }) => void;
}) {
  const t = useT();
  return (
    <Block heading={t("keyLeg.fwEachDay")}>
      <SettingSwitch
        on={props.push}
        onChange={(push) => props.onChange({ push })}
        label={t("keyLeg.fwPush")}
      />
      <RetriesField value={props.retries} onChange={(retries) => props.onChange({ retries })} />
      <Typography variant="hint">{t("keyLeg.keptKeyRetriesLead")}</Typography>
    </Block>
  );
}

/** A leg's tries again after a lost battle, 0..20. */
function RetriesField(props: { value: number; onChange: (retries: number) => void }) {
  const t = useT();
  return (
    <FieldRow label={t("keyLeg.dtRetries")}>
      <NumberField
        value={props.value}
        min={0}
        unit={t("keyLeg.dtRetriesUnit")}
        onChange={(raw) => props.onChange(clampRetries(Number(raw)))}
      />
    </FieldRow>
  );
}

/** What a plan line says about why its key goes where it goes. */
const KEY_USE_WHY: Record<Exclude<KeyUse["why"], "kept">, I18nKey> = {
  finish: "keyLeg.cbFinish",
  spare: "keyLeg.cbSpare",
  reserve: "keyLeg.cbReserve",
};

export function ClanBossLegDialog(
  props: Common<ClanBossStep> & { teams: SavedTeam[] | null; day: ClanBossDay | null },
) {
  const t = useT();
  const nowMs = useNowMs();
  const [s, setS] = useState(props.step);
  const set = (p: Partial<ClanBossStep>) => setS((x) => ({ ...x, ...p }));
  // Hardest first: the order both lists keep (UNM before NM).
  const hardFirst = [...clanBossDifficulties(LEG_BOSS)].reverse();
  const roleOf = (d: string): Role =>
    s.finish.includes(d) ? "finish" : s.spare.includes(d) ? "spare" : "off";
  const setRole = (d: string, role: Role) => {
    const with_ = (list: string[], on: boolean) =>
      hardFirst.filter((x) => (x === d ? on : list.includes(x)));
    set({ finish: with_(s.finish, role === "finish"), spare: with_(s.spare, role === "spare") });
  };
  const day = props.day;
  const plan = day ? planClanBossKeys(s, day) : null;
  const name = (d: string) => clanBossDifficultyLabel(LEG_BOSS, d);
  const teams = props.teams ?? [];
  const picked = teams.find((x) => x.id === s.teamId) ?? null;
  const cbWay = picked ? cbWayOf(s, props.data?.teams, picked) : "quick";
  // Keys waiting for a difficulty's first battle are not idle: the unsure
  // line says why they wait.
  const kept = plan?.unsure.length ? 0 : (plan?.uses.filter((u) => u.why === "kept").length ?? 0);
  return (
    <LegDialog
      open={props.open}
      onClose={props.onClose}
      size="board"
      dividers
      heading={t("keyLeg.clanBoss")}
      action={{ label: t("arenaLeg.save"), onClick: () => props.onSave(s) }}
    >
      <CardGrid>
        <Block heading={t("keyLeg.cbDifficulties")}>
          {hardFirst.map((d) => {
            const top = day?.topChest[d];
            const dealt = day?.damage[d] ?? 0;
            const need = day ? keysToTop(day, d) : null;
            const status = !plan
              ? null
              : plan.won.includes(d) || (need === 0 && top != null)
                ? t("keyLeg.cbWon")
                : plan.cannot.includes(d)
                  ? t("keyLeg.cbCannot")
                  : need
                    ? t("keyLeg.cbKeysLeft", { count: need })
                    : null;
            // TWO LINES a difficulty, always: its name,
            // the chest bar, the damage and what the plan says, then its list
            // under them. One line wrapped its list whenever the status was
            // long, so the rows did not line up.
            return (
              <Stack key={d} sx={{ gap: CONTROLS.gap.wrap }}>
                <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}>
                  <TruncatedText variant="body" sx={{ flex: 1 }} text={name(d)} />
                  {top != null && (
                    <>
                      <Bar pct={Math.min(100, (100 * dealt) / top)} quiet={roleOf(d) === "off"} />
                      <Typography variant="hint" sx={{ flexShrink: 0 }}>
                        {t("keyLeg.cbDamageOf", { dealt: fmtNum(dealt), top: fmtNum(top) })}
                      </Typography>
                    </>
                  )}
                  {status && <TruncatedText variant="hint" text={status} />}
                </Stack>
                <ValueRow
                  bare
                  label={name(d)}
                  value={roleOf(d)}
                  onChange={(role) => setRole(d, role)}
                  options={[
                    { value: "finish", label: t("keyLeg.cbFinish") },
                    { value: "spare", label: t("keyLeg.cbSpare") },
                    { value: "off", label: t("keyLeg.cbOff") },
                  ]}
                />
              </Stack>
            );
          })}
          <Typography variant="hint">
            {hoverMarks(t("keyLeg.cbDifficultiesLead", { every: t("keyLeg.cbFinish") }))}
          </Typography>
        </Block>

        <Block heading={t("keyLeg.whoFielded")}>
          {!teams.length ? (
            <Typography variant="hint">{t("keyLeg.cbTeamsNone")}</Typography>
          ) : (
            <FieldRow label={t("routine.teamLabel")}>
              <TeamPick
                label={t("routine.teamLabel")}
                value={picked?.id ?? null}
                teams={teams}
                data={props.data}
                heroOf={props.heroOf}
                gear={s.gear}
                onChange={(teamId) => set({ teamId })}
              />
            </FieldRow>
          )}
          {/* How it fights on a row of its own, in the Play menu's words and
              order; pre-play beside it, a setting of its own,
              standing dead before a team is picked. */}
          {picked && (
            <FieldRow label={t("teamFight.title")}>
              <RowWay
                // Four ways are more than a half-width row holds
                // (Battle plan wrapped under the rest).
                compact
                team={picked}
                data={props.data}
                value={cbWay}
                onChange={(way) => set({ ways: { ...s.ways, [String(picked.id)]: way } })}
                options={wayOptions(t, ["quick", ...LEG_WAYS])}
              />
            </FieldRow>
          )}
          <Stack spacing={CONTROLS.gap.wrap}>
            <PrePlayRow
              value={picked ? (s.prePlay[String(picked.id)] ?? "off") : "off"}
              onChange={(next) =>
                picked && set({ prePlay: { ...s.prePlay, [String(picked.id)]: next } })
              }
              way={picked ? cbWay : null}
              place={CB_FIGHT}
              search={picked ? rowSearchOf(props.data?.teams, picked) : null}
              noGoal
            />
            <Typography variant="hint">{t("prePlay.aimMost")}</Typography>
          </Stack>
          <GearFlag on={s.gear} onChange={(gear) => set({ gear })} />
          <MaxMinutesField value={s.maxMinutes} onChange={(maxMinutes) => set({ maxMinutes })} />
        </Block>

        <Block heading={t("keyLeg.cbPlan")}>
          {!plan ? (
            <Typography variant="hint">{t("keyLeg.cbPlanUnread")}</Typography>
          ) : (
            <>
              {plan.uses.map((u, i) => (
                <Stack key={i} direction="row" sx={{ gap: CONTROLS.gap.toolbar }}>
                  {u.atMs <= nowMs ? (
                    <Typography variant="hint" sx={{ minWidth: CONTROLS.fieldRow.labelStatW }}>
                      {t("keyLeg.now")}
                    </Typography>
                  ) : (
                    <WhenText
                      ms={u.atMs}
                      nowMs={nowMs}
                      sx={{ minWidth: CONTROLS.fieldRow.labelStatW }}
                    />
                  )}
                  <Typography variant="body" sx={{ flex: 1, minWidth: 0 }}>
                    {u.difficulty || u.reserveFor
                      ? name(u.difficulty ?? u.reserveFor ?? "")
                      : t("keyLeg.cbKept")}
                  </Typography>
                  <Typography variant="hint">
                    {u.why === "kept" ? "" : t(KEY_USE_WHY[u.why])}
                  </Typography>
                </Stack>
              ))}
              {plan.cannot.map((d) => (
                <Typography key={d} variant="warn">
                  {t("keyLeg.cbCannotLine", { difficulty: name(d) })}
                </Typography>
              ))}
              {plan.unsure.map((d) => (
                <Typography key={d} variant="hint">
                  {t("keyLeg.cbUnsure", { difficulty: name(d) })}
                </Typography>
              ))}
              {kept ? (
                <Typography variant="warn">{t("keyLeg.cbKeptLine", { count: kept })}</Typography>
              ) : (
                <Typography variant="info">{t("keyLeg.cbAllUsed")}</Typography>
              )}
              {plan.playWithinMs === 0 ? (
                <Typography variant="warn">{t("keyLeg.cbLosingNow")}</Typography>
              ) : (
                plan.playWithinMs != null && (
                  <Typography variant="info">
                    {t("keyLeg.cbPlayWithin", { hours: Math.round(plan.playWithinMs / HOUR_MS) })}
                  </Typography>
                )
              )}
            </>
          )}
        </Block>

        <Block heading={t("keyLeg.fwFirst")}>
          <SettingSwitch
            on={s.collectRewards}
            onChange={(collectRewards) => set({ collectRewards })}
            label={t("keyLeg.cbCollectRewards")}
          />
        </Block>

        <Block heading={t("keyLeg.cbKeysOut")}>
          <SettingSwitch
            on={s.inboxKeys}
            onChange={(inboxKeys) => set({ inboxKeys })}
            label={t("keyLeg.cbInboxKeys")}
          />
          {s.inboxKeys && (
            <FieldRow label={t("keyLeg.cbInboxWithin")} tip={t("keyLeg.cbInboxWithinTip")}>
              <NumberField
                value={s.inboxWithinHours}
                min={0}
                placeholder={t("field.noLimit")}
                unit={t("arenaLeg.hoursUnit")}
                onChange={(raw) => set({ inboxWithinHours: wholeHours(raw) })}
              />
            </FieldRow>
          )}
        </Block>
        <NewGearBlock
          data={props.data}
          value={s.newGear}
          onChange={(newGear) => set({ newGear })}
        />
      </CardGrid>
    </LegDialog>
  );
}

// ─── Faction Wars ───────────────────────────────────────────────────────

export function FactionWarsLegDialog(
  props: Common<FactionWarsStep> & {
    /** Every crypt, in the game's order. */
    regions: string[];
    /** The teams each crypt may field (saved teams and ours that play there). */
    teamsOf: (region: string) => SavedTeam[];
    day: FactionDay | null;
    /** The number of stages of a crypt's ladder. */
    stages: (region: string, difficulty: string) => number;
  },
) {
  const t = useT();
  const [s, setS] = useState(props.step);
  const set = (p: Partial<FactionWarsStep>) => setS((x) => ({ ...x, ...p }));
  const day = props.day;
  const champById = champIndex(props.data?.champions ?? []);
  // Only teams of the crypt's own faction can play it.
  const cryptTeams = (region: string) => {
    const faction = cryptFaction(region);
    return props.teamsOf(region).filter(
      (team) =>
        team.heroIds.length > 0 &&
        team.heroIds.every((id) => {
          const c = champById.get(id);
          return c != null && rosterRowOf(c, props.heroOf).faction === faction;
        }),
    );
  };
  // A crypt the leg has no row for follows what the game says as it is read,
  // until it is edited.
  const rows = regionRows(s, props.regions, (region) =>
    freshCryptRow(region, day, cryptTeams(region)),
  );
  const setRow = (region: string, p: Partial<FactionWarsStep["rows"][number]>) =>
    set({ rows: rows.map((r) => (r.region === region ? { ...r, ...p } : r)) });
  return (
    <LegDialog
      open={props.open}
      onClose={props.onClose}
      size="board"
      dividers
      heading={t("keyLeg.factionWars")}
      action={{ label: t("arenaLeg.save"), onClick: () => props.onSave({ ...s, rows }) }}
    >
      <CardGrid>
        <Block wide heading={t("keyLeg.fwCrypts")}>
          {rows.map((row, i) => {
            const label = regionKeyLabel(row.region);
            const top = props.stages(row.region, row.difficulty);
            const best = day?.best[row.region]?.[row.difficulty];
            const teams = cryptTeams(row.region);
            // TWO LINES a crypt: the crypt (its keys
            // under its name), whether and on which difficulty it is played
            // (ONE group: Off | Normal | Hard) and the stage; then, under
            // the group, the team with its way beside it — never a way
            // alone on a line, which read as the next crypt's. Every crypt
            // draws every field, dead while it is off, so the list reads
            // down in columns. The lists show their empty choice
            // ("Highest won", "No team") as a value.
            // A rule between crypts: each crypt's two lines read as one.
            return (
              <Stack key={row.region} spacing={CONTROLS.gap.wrap}>
                {i > 0 && <Divider />}
                <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}>
                  <Stack sx={{ width: CONTROLS.fieldW.mode, flex: "none", minWidth: 0 }}>
                    <TruncatedText variant="label" text={label} />
                    {day && (
                      <Typography variant="hint">
                        {t("keyLeg.fwKeys", { keys: day.keys[row.region] ?? 0 })}
                      </Typography>
                    )}
                  </Stack>
                  <Box sx={{ flex: "none" }}>
                    <ValueRow
                      bare
                      label={label}
                      value={row.on ? row.difficulty : FW_OFF}
                      onChange={(v) =>
                        setRow(
                          row.region,
                          v === FW_OFF
                            ? { on: false }
                            : v === row.difficulty
                              ? { on: true }
                              : { on: true, difficulty: v, stage: null },
                        )
                      }
                      options={[
                        { value: FW_OFF, label: t("keyLeg.off") },
                        { value: FW_NORMAL, label: difficultyLabel(FW_NORMAL) },
                        { value: FW_HARD, label: difficultyLabel(FW_HARD) },
                      ]}
                    />
                  </Box>
                  <StageSelect
                    value={row.stage}
                    best={best}
                    top={top}
                    disabled={!row.on}
                    onChange={(stage) => setRow(row.region, { stage })}
                  />
                </Stack>
                <Stack
                  direction="row"
                  sx={{
                    alignItems: "center",
                    gap: CONTROLS.gap.toolbar,
                    // Under the group: past the crypt's own column.
                    pl: underName,
                  }}
                >
                  <TeamWay
                    teams={teams}
                    teamId={row.teamId}
                    how={row.how}
                    disabled={!row.on}
                    gear={s.gear}
                    data={props.data}
                    heroOf={props.heroOf}
                    onChange={(p) => setRow(row.region, p)}
                    prePlay={row.prePlay}
                    onPrePlay={(prePlay) => setRow(row.region, { prePlay })}
                  />
                </Stack>
              </Stack>
            );
          })}
          <Typography variant="hint">{t("keyLeg.fwCryptsLead")}</Typography>
          <GearFlag on={s.gear} onChange={(gear) => set({ gear })} />
          <MaxMinutesField value={s.maxMinutes} onChange={(maxMinutes) => set({ maxMinutes })} />
        </Block>

        <EachDayBlock push={s.push} retries={s.retries} onChange={set} />

        <Block heading={t("keyLeg.fwFirst")}>
          <SettingSwitch
            on={s.claimTagKey}
            onChange={(claimTagKey) => set({ claimTagKey })}
            label={t("keyLeg.fwClaimTagKey")}
          />
        </Block>
      </CardGrid>
    </LegDialog>
  );
}

// ─── Iron Twins ─────────────────────────────────────────────────────────

/** An Iron Twins leg: one row per affinity — ticked,
 *  its stage, its team and way, and whether its day buys the key
 *  refill — laid out as the Faction Wars crypts. */
export function IronTwinsLegDialog(
  props: Common<IronTwinsStep> & {
    /** Every keep, in the game's order. */
    regions: readonly string[];
    /** The teams each keep may field (saved teams and ours that play there). */
    teamsOf: (region: string) => SavedTeam[];
    /** What the game says now; null = not read. */
    state: KeyState["ironTwins"] | null;
    /** The number of stages of a keep. */
    stages: (region: string) => number;
    /** The routine's gems a day, which every refill must fit inside. */
    routineGems: number;
  },
) {
  const t = useT();
  const nowMs = useNowMs();
  const [s, setS] = useState(props.step);
  const set = (p: Partial<IronTwinsStep>) => setS((x) => ({ ...x, ...p }));
  const st = props.state;
  const today = utcWeekday(nowMs);
  // The affinity of a keep, read off the champions it fields (as the stage
  // picker names it); null until the line-ups are loaded.
  const book = useStageBook();
  const { regions, heroOf } = props;
  const affinities = useMemo(() => {
    const group = regions[0] ? regionGroupOf(regions[0]) : null;
    const affinityOf = (id: number) => heroOf(id)?.affinity;
    return new Map(
      (group ? regionGroupVariants(group, book, affinityOf) : []).map((v) => [
        v.regionKey,
        v.affinity,
      ]),
    );
  }, [regions, heroOf, book]);
  const rows = regionRows(s, props.regions, freshTwinsRow);
  const setRow = (region: string, p: Partial<TwinsRow>) =>
    set({ rows: rows.map((r) => (r.region === region ? { ...r, ...p } : r)) });
  return (
    <LegDialog
      open={props.open}
      onClose={props.onClose}
      size="board"
      dividers
      heading={t("keyLeg.ironTwins")}
      action={{ label: t("arenaLeg.save"), onClick: () => props.onSave({ ...s, rows }) }}
    >
      <CardGrid>
        <Block wide heading={t("keyLeg.itAffinities")}>
          {st && (
            <Typography variant="hint">
              {t("keyLeg.itKeys", { keys: st.keys, max: st.maxKeys })}
            </Typography>
          )}
          {rows.map((row, i) => {
            const affinity = affinities.get(row.region) ?? null;
            const label = affinity ?? regionKeyLabel(row.region);
            const days = st?.openDays[row.region] ?? null;
            const best = st?.best[row.region];
            const teams = props.teamsOf(row.region);
            // THREE LINES an affinity, as a crypt's two: the affinity (when
            // it opens under its name), ticked and its stage; then the team
            // with its way; then whether its day buys the key refill.
            return (
              <Stack key={row.region} spacing={CONTROLS.gap.wrap}>
                {i > 0 && <Divider />}
                <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}>
                  <Stack
                    direction="row"
                    sx={{
                      width: CONTROLS.fieldW.mode,
                      flex: "none",
                      minWidth: 0,
                      alignItems: "center",
                      gap: CONTROLS.gap.wrap,
                    }}
                  >
                    {affinity && <AffinityMark affinity={affinity} />}
                    <Stack sx={{ minWidth: 0 }}>
                      <TruncatedText variant="label" text={label} />
                      {days && (
                        <Typography variant="hint">
                          {days.includes(today)
                            ? t("keyLeg.itOpenToday")
                            : t("keyLeg.itOpenOn", {
                                days: days.map((d) => weekdayLabel(d)).join(", "),
                              })}
                        </Typography>
                      )}
                    </Stack>
                  </Stack>
                  {/* Whether it plays, as a crypt's Off | Normal | Hard:
one group, no difficulty. */}
                  <Box sx={{ flex: "none" }}>
                    <ValueRow
                      bare
                      label={label}
                      value={row.on ? "on" : "off"}
                      onChange={(v) => setRow(row.region, { on: v === "on" })}
                      options={[
                        { value: "off", label: t("keyLeg.off") },
                        { value: "on", label: t("keyLeg.itOn") },
                      ]}
                    />
                  </Box>
                  <StageSelect
                    value={row.stage}
                    best={best}
                    top={props.stages(row.region)}
                    disabled={!row.on}
                    onChange={(stage) => setRow(row.region, { stage })}
                  />
                </Stack>
                <Stack
                  direction="row"
                  sx={{
                    alignItems: "center",
                    gap: CONTROLS.gap.toolbar,
                    flexWrap: "wrap",
                    // Under the tick: past the affinity's own column.
                    pl: underName,
                  }}
                >
                  <TeamWay
                    teams={teams}
                    teamId={row.teamId}
                    how={row.how}
                    disabled={!row.on}
                    gear={s.gear}
                    data={props.data}
                    heroOf={props.heroOf}
                    onChange={(p) => setRow(row.region, p)}
                    prePlay={row.prePlay}
                    onPrePlay={(prePlay) => setRow(row.region, { prePlay })}
                  />
                </Stack>
                <Stack
                  direction="row"
                  sx={{
                    alignItems: "center",
                    gap: CONTROLS.gap.toolbar,
                    flexWrap: "wrap",
                    pl: underName,
                  }}
                >
                  <SettingSwitch
                    label={t("keyLeg.itRefill")}
                    hover={t("keyLeg.itRefillTip")}
                    on={row.refill}
                    disabled={!row.on}
                    onChange={(refill) => setRow(row.region, { refill })}
                  />
                  {row.on && row.refill && props.routineGems < TWINS_REFILL_GEMS && (
                    <Typography variant="hint" sx={{ color: "warning.main" }}>
                      {t("keyLeg.itRefillOverCap", {
                        price: TWINS_REFILL_GEMS,
                        gems: props.routineGems,
                      })}
                    </Typography>
                  )}
                </Stack>
              </Stack>
            );
          })}
          <Typography variant="hint">{t("keyLeg.itAffinitiesLead")}</Typography>
          <GearFlag on={s.gear} onChange={(gear) => set({ gear })} />
          <MaxMinutesField value={s.maxMinutes} onChange={(maxMinutes) => set({ maxMinutes })} />
        </Block>

        <EachDayBlock push={s.push} retries={s.retries} onChange={set} />
      </CardGrid>
    </LegDialog>
  );
}

// ─── Doom Tower ─────────────────────────────────────────────────────────

export function DoomTowerLegDialog(
  props: Common<DoomTowerStep> & {
    teams: SavedTeam[];
    /** Highest floor won per difficulty, where it was read. */
    floors: Record<string, number> | null;
  },
) {
  const t = useT();
  const [s, setS] = useState(props.step);
  const dtTeam = props.teams.find((x) => x.id === s.teamId) ?? null;
  const set = (p: Partial<DoomTowerStep>) => setS((x) => ({ ...x, ...p }));
  // Each rotation's bosses, off the stage line-ups (loaded on demand).
  const book = useStageBook();
  const bosses = useMemo(
    () =>
      book
        ? Object.fromEntries(
            towerRotations().map((r) => [r, towerBosses(towerBossFloors(r, book))]),
          )
        : null,
    [book],
  );
  const setFarm = (r: string, v: string) => {
    const pick: FarmPick = v === "highest" ? "highest" : Number(v);
    set({ farm: { ...s.farm, [r]: pick } });
  };
  return (
    <LegDialog
      open={props.open}
      onClose={props.onClose}
      size="board"
      dividers
      heading={t("keyLeg.doomTower")}
      action={{ label: t("arenaLeg.save"), onClick: () => props.onSave(s) }}
    >
      <CardGrid>
        <Block heading={t("keyLeg.dtDifficulties")}>
          <DifficultyRows
            value={s.difficulties}
            onChange={(difficulties) => set({ difficulties })}
            info={(d) =>
              props.floors ? t("keyLeg.dtFloor", { floor: props.floors[d] ?? 0 }) : null
            }
            firstLabel={t("keyLeg.dtOrder")}
          />
        </Block>

        <Block heading={t("keyLeg.whoFielded")}>
          <FieldRow label={t("keyLeg.dtClimbTeam")}>
            <TeamPick
              label={t("keyLeg.dtClimbTeam")}
              value={s.teamId}
              teams={props.teams}
              data={props.data}
              heroOf={props.heroOf}
              noneLabel={t("keyLeg.pickerTeam")}
              gear={s.gear}
              onChange={(teamId) => set({ teamId })}
            />
          </FieldRow>
          <GearFlag on={s.gear} onChange={(gear) => set({ gear })} />
          <MaxMinutesField value={s.maxMinutes} onChange={(maxMinutes) => set({ maxMinutes })} />
        </Block>

        <Block heading={t("arenaLeg.how")}>
          <Choice
            value={s.how}
            onChange={(how) => set({ how })}
            options={[
              backgroundOption(t, t("keyLeg.dtAutoClimb")),
              { value: "auto", label: t(WAY_WORD.auto) },
              { value: "best", label: t(WAY_WORD.best), detail: t("teamFight.bestCost") },
              { value: "plan", label: t(WAY_WORD.plan), detail: t("keyLeg.planDetail") },
            ]}
          />
          <PrePlayRow
            value={s.prePlay}
            onChange={(prePlay) => set({ prePlay })}
            way={
              s.how === "plan" && !(dtTeam && planSourceOf(props.data?.teams, dtTeam))
                ? "auto"
                : s.how
            }
            place={null}
            search={dtTeam ? rowSearchOf(props.data?.teams, dtTeam) : null}
          />
        </Block>

        <Block heading={t("keyLeg.dtBosses")}>
          <SettingSwitch
            on={s.bosses}
            onChange={(bosses) => set({ bosses })}
            label={t("keyLeg.dtBossesOn")}
          />
          {/* Under a background climb only the regular floors climb on
              their own: boss floors and secret rooms play one by one, Auto
              or Best move. Any other way plays them
              too, so the row stays in place, dead with the reason. */}
          <FieldRow label={t("keyLeg.dtBossHow")}>
            <ValueRow
              bare
              label={t("keyLeg.dtBossHow")}
              value={s.bossHow}
              onChange={(bossHow) => set({ bossHow })}
              options={DT_BOSS_HOWS.map((v) => ({
                value: v,
                label: t(WAY_WORD[v]),
                disabled: s.how !== "background",
                hover:
                  s.how !== "background"
                    ? t("keyLeg.dtBossHowDead", { mode: t("keyLeg.dtAutoClimb") })
                    : undefined,
              }))}
            />
          </FieldRow>
          <Typography variant="hint">{t("keyLeg.dtBossesLead")}</Typography>
        </Block>

        <Block wide heading={t("keyLeg.dtSilver")}>
          {towerRotations().map((r) => {
            return (
              <FieldRow key={r} label={regionKeyLabel(r)}>
                <Stack spacing={CONTROLS.gap.wrap}>
                  <ValueRow
                    bare
                    label={t("keyLeg.dtSilver")}
                    value={silverOf(s, r)}
                    onChange={(v) => set({ silver: { ...s.silver, [r]: v } })}
                    options={SILVER_USES.map((v) => ({
                      value: v,
                      label: t(SILVER_WORDS[v].label),
                      hover: t(SILVER_WORDS[v].detail),
                    }))}
                  />
                  {silverOf(s, r) !== "never" && bosses && (
                    <ValueRow
                      bare
                      label={t("keyLeg.dtFarm")}
                      value={String(farmOf(s, r))}
                      onChange={(v) => setFarm(r, v)}
                      options={[
                        { value: "highest", label: t("keyLeg.dtFarmHighest") },
                        ...(bosses[r] ?? []).flatMap((id) => {
                          const name = props.heroOf(id)?.name;
                          return name ? [{ value: String(id), label: name }] : [];
                        }),
                      ]}
                    />
                  )}
                </Stack>
              </FieldRow>
            );
          })}
          <Typography variant="hint">{t("keyLeg.dtFarmLead")}</Typography>
        </Block>

        <Block heading={t("keyLeg.gfLimits")}>
          <RetriesField value={s.retries} onChange={(retries) => set({ retries })} />
          <Typography variant="hint">{t("keyLeg.dtRetriesLead")}</Typography>
        </Block>
      </CardGrid>
    </LegDialog>
  );
}

// ─── Cursed City ────────────────────────────────────────────────────────

export function CursedCityLegDialog(
  props: Common<CursedCityStep> & {
    /** Stages won and stages in all, per difficulty, where it was read. */
    won: Record<string, { won: number; of: number }> | null;
  },
) {
  const t = useT();
  const [s, setS] = useState(props.step);
  const set = (p: Partial<CursedCityStep>) => setS((x) => ({ ...x, ...p }));
  /** BEST or a plan team plays the stages: pre-play has turns to play. */
  return (
    <LegDialog
      open={props.open}
      onClose={props.onClose}
      size="board"
      dividers
      heading={t("keyLeg.cursedCity")}
      action={{ label: t("arenaLeg.save"), onClick: () => props.onSave(s) }}
    >
      <CardGrid>
        <Block heading={t("keyLeg.dtDifficulties")}>
          <DifficultyRows
            value={s.difficulties}
            onChange={(difficulties) => set({ difficulties })}
            info={(d) => {
              const w = props.won?.[d];
              return w ? t("keyLeg.ccWon", { won: w.won, of: w.of }) : null;
            }}
            firstLabel={t("keyLeg.ccOrder")}
          />
          <FieldRow label={t("keyLeg.ccNext")}>
            <ValueRow
              bare
              label={t("keyLeg.ccNext")}
              value={s.order}
              onChange={(order) => set({ order })}
              options={[
                {
                  value: "hardest",
                  label: t("keyLeg.ccHardest"),
                  hover: t("keyLeg.ccHardestDetail"),
                },
                {
                  value: "easiest",
                  label: t("keyLeg.ccEasiest"),
                  hover: t("keyLeg.ccEasiestDetail"),
                },
              ]}
            />
          </FieldRow>
          <FieldRow label={t("keyLeg.ccAmius")}>
            <ValueRow
              bare
              label={t("keyLeg.ccAmius")}
              value={s.amius}
              onChange={(amius) => set({ amius })}
              options={[
                {
                  value: "first",
                  label: t("keyLeg.ccAmiusFirst"),
                  hover: t("keyLeg.ccAmiusFirstDetail"),
                },
                {
                  value: "last",
                  label: t("keyLeg.ccAmiusLast"),
                  hover: t("keyLeg.ccAmiusLastDetail"),
                },
              ]}
            />
          </FieldRow>
        </Block>

        <Block heading={t("keyLeg.whoFielded")}>
          <Typography variant="hint">{t("keyLeg.ccFieldedLead")}</Typography>
          <FieldRow label={t("keyLeg.gearTeam")}>
            <GearTeamPick
              value={s.gearTeamId}
              onChange={(gearTeamId) => set({ gearTeamId })}
              data={props.data}
              heroOf={props.heroOf}
            />
          </FieldRow>
          <Typography variant="hint">{t("keyLeg.gearTeamLead")}</Typography>
          <Typography variant="hint">{t("keyLeg.ccPlacedGear")}</Typography>
          <MaxMinutesField value={s.maxMinutes} onChange={(maxMinutes) => set({ maxMinutes })} />
        </Block>

        <Block heading={t("arenaLeg.how")}>
          <PlanFromChoice
            value={s.planTeamId}
            onChange={(planTeamId) => set({ planTeamId })}
            best={s.best}
            onBest={(best) => set({ best })}
            data={props.data}
            heroOf={props.heroOf}
          />
          <Typography variant="hint">{t("keyLeg.ccPlacedPlan")}</Typography>
          <PrePlayRow
            value={s.prePlay}
            onChange={(prePlay) => set({ prePlay })}
            way={s.best ? "best" : s.planTeamId != null ? "plan" : "auto"}
            place={null}
            search={teamSearchOf(props.data?.teams, s.best ? null : s.planTeamId)}
          />
        </Block>

        <Block heading={t("keyLeg.gfLimits")}>
          <RetriesField value={s.retries} onChange={(retries) => set({ retries })} />
          <Typography variant="hint">{t("keyLeg.ccRetriesLead")}</Typography>
        </Block>
        <NewGearBlock
          data={props.data}
          value={s.newGear}
          onChange={(newGear) => set({ newGear })}
        />
      </CardGrid>
    </LegDialog>
  );
}

/** The Grim Forest's two kinds of boss, the forest's own first. */
const BOSS_GROUP_ORDER: readonly ForestBossGroup[] = ["forest", "champion"];
const BOSS_GROUP_LABEL: Record<ForestBossGroup, I18nKey> = {
  forest: "keyLeg.gfBossForest",
  champion: "keyLeg.gfBossChampion",
};

/** Our named teams `keep` lets through, as the key legs' team rows. */
function namedTeams(
  data: AccountData | null,
  keep: (team: Team) => boolean = () => true,
): AppTeamRow[] {
  return (data ? orderedTeamIds(data.teams) : []).flatMap((id) => {
    const team = data?.teams.teams[id];
    return team && !team.unnamed && keep(team) ? [appTeamRow(id, team, team.order)] : [];
  });
}

/** The teams a leg can take its battle plan from: named ones whose plan has
 *  skill priorities. */
const planTeams = (data: AccountData | null): AppTeamRow[] =>
  namedTeams(data, (team) => team.battle.plan.length > 0);

/** THE GEAR TEAM: the one team whose saved gear a
 *  city or forest step puts on, apart from its battle mode — any named team
 *  of ours, or no gear change. Its faces show the gear it saved. */
function GearTeamPick(props: {
  value: string | null;
  onChange: (id: string | null) => void;
  data: AccountData | null;
  heroOf: HeroOf;
}) {
  const t = useT();
  const teams = namedTeams(props.data);
  return (
    <TeamPick
      label={t("keyLeg.gearTeam")}
      value={teams.find((x) => x.teamKey === props.value)?.id ?? null}
      teams={teams}
      data={props.data}
      heroOf={props.heroOf}
      noneLabel={t("keyLeg.gearNone")}
      own
      onChange={(id) => props.onChange(teams.find((x) => x.id === id)?.teamKey ?? null)}
    />
  );
}

/** The two difficulties, `difficulties`' first one first. */
const difficultyOrder = (difficulties: readonly string[]): string[] =>
  difficulties[0] === DT_NORMAL ? [...HARD_FIRST].reverse() : [...HARD_FIRST];

/** WHERE (one shape in every leg with difficulties):
 *  each difficulty a ticked row in the label column, what the game says of
 *  it in the control column, then which one plays first. */
function DifficultyRows(props: {
  /** The ticked difficulties, the first one plays first. */
  value: readonly string[];
  onChange: (difficulties: string[]) => void;
  info?: (d: string) => ReactNode;
  firstLabel: string;
}) {
  const t = useT();
  const order = difficultyOrder(props.value);
  const onTick = (d: string, on: boolean) =>
    props.onChange(order.filter((x) => (x === d ? on : props.value.includes(x))));
  const onFirst = (first: string) =>
    props.onChange(difficultyOrder([first]).filter((x) => props.value.includes(x)));
  return (
    <>
      {order.map((d) => (
        <FieldRow
          key={d}
          label={
            <FormControlLabel
              control={
                <Checkbox
                  checked={props.value.includes(d)}
                  onChange={(e) => onTick(d, e.target.checked)}
                />
              }
              label={<Typography variant="body">{difficultyLabel(d)}</Typography>}
            />
          }
        >
          {props.info?.(d) != null && <Typography variant="hint">{props.info(d)}</Typography>}
        </FieldRow>
      ))}
      <FieldRow label={props.firstLabel}>
        <ValueRow
          bare
          label={props.firstLabel}
          value={order[0]!}
          onChange={onFirst}
          options={[
            { value: DT_HARD, label: t("keyLeg.dtHardFirst") },
            { value: DT_NORMAL, label: t("keyLeg.dtNormalFirst") },
          ]}
        />
      </FieldRow>
    </>
  );
}

/** HOW A BATTLE PLAYS where the leg takes a plan from a team (who is fielded and whose plan plays are two questions):
 *  the game's auto, or a battle plan — its team picked right beside it, in
 *  the key legs' one team picker. A battle plan always names its team, so
 *  choosing it takes the first one that has a plan. The team's champions
 *  are NOT fielded: only its skill priorities play. */
function PlanFromChoice(props: {
  value: string | null;
  onChange: (id: string | null) => void;
  best: boolean;
  onBest: (on: boolean) => void;
  data: AccountData | null;
  heroOf: HeroOf;
}) {
  const t = useT();
  const teams = planTeams(props.data);
  return (
    <Choice
      value={props.best ? "best" : props.value ? "plan" : "auto"}
      onChange={(v) => {
        props.onBest(v === "best");
        props.onChange(v === "plan" ? (teams[0]?.teamKey ?? null) : null);
      }}
      options={[
        { value: "auto", label: t(WAY_WORD.auto) },
        { value: "best", label: t(WAY_WORD.best), detail: t("teamFight.bestCost") },
        {
          value: "plan",
          label: t(WAY_WORD.plan),
          detail: t("keyLeg.planFromLead"),
          dead: teams.length ? undefined : t("keyLeg.planNoTeams"),
          // Always drawn, dead under Auto battle: a picker that came and went
          // with the radio moved the rows below it.
          beside: (
            <PlanTeamPick
              value={props.value}
              onChange={props.onChange}
              data={props.data}
              heroOf={props.heroOf}
              disabled={props.value == null}
            />
          ),
        },
      ]}
    />
  );
}

/** The team a battle plan comes from, in the key legs' one team picker:
 *  only teams with a plan. `none` = the row's choice of no team of its own
 *  (a boss row: the leg's plan); without it a team must be picked. */
function PlanTeamPick(props: {
  value: string | null;
  onChange: (id: string | null) => void;
  data: AccountData | null;
  heroOf: HeroOf;
  none?: string;
  label?: string;
  disabled?: boolean;
  best?: { on: boolean; onPick: () => void };
}) {
  const t = useT();
  const teams = planTeams(props.data);
  return (
    <TeamPick
      best={props.best}
      label={props.label ?? t("keyLeg.planFrom")}
      value={teams.find((x) => x.teamKey === props.value)?.id ?? null}
      teams={teams}
      data={props.data}
      heroOf={props.heroOf}
      noneLabel={props.none}
      required={props.none == null}
      disabled={props.disabled || (!teams.length && !props.best)}
      // A plan's team is ours: its faces show its own saved gear.
      own
      onChange={(id) => props.onChange(teams.find((x) => x.id === id)?.teamKey ?? null)}
    />
  );
}

/** A PICK ORDER PER TRY: the first try's, and — with
 *  retries — one tab per retry. Every tab shows the same control, so a tab
 *  change moves nothing: a retry without its own
 *  shows the order it plays (the try before it), and editing it gives the
 *  retry its own; "Same as before", on the tab strip's line, takes it back.
 *  `copy` stands left of it on that line. */
function PickTries(props: {
  value: ForestTries;
  retries: number;
  roles: ForestRole[];
  onChange: (v: ForestTries) => void;
  copy?: ReactNode;
}) {
  const t = useT();
  const [tab, setTab] = useState(0);
  const shown = Math.min(tab, props.retries);
  const own = props.value[shown] ?? null;
  const plays = picksForTry(props.value, shown);
  const put = (n: number, p: ForestPicks | null) => {
    const next = [...props.value];
    while (next.length <= n) next.push(null);
    next[n] = p;
    while (next.length > 1 && next[next.length - 1] == null) next.pop();
    props.onChange(next);
  };
  return (
    <Stack spacing={CONTROLS.gap.toolbar}>
      {props.retries > 0 ? (
        <ViewTabs
          sub
          ariaLabel={t("keyLeg.gfPicks")}
          value={String(shown)}
          onChange={(v) => setTab(Number(v))}
          tabs={Array.from({ length: props.retries + 1 }, (_, n) => ({
            value: String(n),
            label: n === 0 ? t("keyLeg.gfFirstTry") : t("keyLeg.gfRetryN", { n }),
          }))}
          trailing={
            <Stack direction="row" sx={{ gap: CONTROLS.gap.toolbar }}>
              {props.copy}
              <Button disabled={shown === 0 || own == null} onClick={() => put(shown, null)}>
                {t("keyLeg.gfTrySame")}
              </Button>
            </Stack>
          }
        />
      ) : (
        props.copy != null && <Box sx={{ alignSelf: "flex-end" }}>{props.copy}</Box>
      )}
      <PickOrderList
        value={plays.lines}
        roles={props.roles.map((r) => ({ id: r.id, name: forestRoleName(t, r) }))}
        empty={t("keyLeg.gfPicksEmpty")}
        onChange={(lines) => put(shown, { ...plays, lines })}
        fill={plays.fill}
        onFill={(fill) => put(shown, { ...plays, fill })}
        fillLead={t("keyLeg.gfPicksTip")}
        musts
      />
    </Stack>
  );
}

/** Copies a setting to the other difficulty: the copy icon says "copy",
 *  the words say where to, and the hover what it replaces there — or, while
 *  it cannot, why (`dead`). */
function CopyToButton(props: {
  to: string;
  tip: string;
  dead: string | null;
  onClick: () => void;
}) {
  const t = useT();
  return (
    <Explainer wrap tip={props.dead ?? props.tip}>
      <Button
        {...manualMark("manual.routine.copyMid")}
        startIcon={<ContentCopyRounded />}
        disabled={props.dead != null}
        onClick={props.onClick}
      >
        {t("keyLeg.gfCopyWho", { difficulty: props.to })}
      </Button>
    </Explainer>
  );
}

/** Who leads, by aura: every aura key in one order, dragged to rank them
 *  (the trait cards' control). The fielded champion whose aura works in
 *  the Grim Forest and ranks highest goes first on the picker. */
function AuraOrderField(props: {
  value: AuraOrder;
  label: (key: string) => string;
  onChange: (v: AuraOrder) => void;
}) {
  const t = useT();
  return (
    <Stack spacing={CONTROLS.gap.toolbar} data-testid="forest-leader-aura">
      <Typography variant="body">
        {t("keyLeg.gfAura")}
        <InfoTip tip={t("keyLeg.gfAuraTip", { skillStat: t("keyLeg.gfAuraSkillStat") })} />
      </Typography>
      <KeyOrder
        value={props.value}
        options={AURA_KEYS}
        label={props.label}
        empty={null}
        fixed
        onChange={props.onChange}
      />
    </Stack>
  );
}

/** The Grim Forest's state as the routine reads it (`KeyState.grimForest`). */
type ForestRead = NonNullable<KeyState["grimForest"]>;

/** A whole number from a field, held to `lo`..`hi`; junk = `lo`. */
const clampWhole = (raw: string, lo: number, hi: number) => {
  const n = Math.round(Number(raw));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : lo;
};

export function GrimForestLegDialog(
  props: Common<GrimForestStep> & {
    /** What the game holds, where it was read. */
    forest: ForestRead | null;
  },
) {
  const t = useT();
  const [s, setS] = useState(props.step);
  const set = (p: Partial<GrimForestStep>) => setS((x) => ({ ...x, ...p }));
  /** BEST or a plan team plays difficulty `d`: pre-play has turns to play. */
  const ticked = difficultyOrder(s.difficulties).filter((d) => s.difficulties.includes(d));
  const data = props.data;
  const champById = champIndex(data?.champions ?? []);
  // The ROLES are the account's (`Teams.forest`), shared by every Grim
  // Forest leg: edited here, written with the leg on Save.
  const [roles, setRoles] = useState<ForestRoles>(() => data?.teams.forest ?? { roles: [] });
  const confirm = useConfirm();
  const { saveTags } = useAccount();
  /** The champion pointed at: their face lights in every role. */
  const [lit, setLit] = useState<number | null>(null);
  /** The role whose champions the picker is open for. */
  const [picking, setPicking] = useState<string | null>(null);
  const putRole = (id: string, patch: Partial<ForestRole>) =>
    setRoles({ roles: roles.roles.map((r) => (r.id === id ? { ...r, ...patch } : r)) });
  /** A role goes; one with champions asks first (docs/ui-rules.md: big removals
   *  ask), and the pick lines that named it go with it. */
  const removeRole = async (r: ForestRole) => {
    if (
      r.champs.length > 0 &&
      !(await confirm({
        title: t("keyLeg.gfRoleDeleteTitle", { name: markName(forestRoleName(t, r)) }),
        detail: t("keyLeg.gfRoleDeleteDetail", { count: r.champs.length }),
        action: t("common.delete"),
      }))
    )
      return;
    setRoles({ roles: roles.roles.filter((x) => x.id !== r.id) });
    dropLines((id) => id !== r.id);
  };
  /** This step's pick lines keep only the roles `keep` says. */
  const dropLines = (keep: (roleId: string) => boolean) => {
    const drop = (tries: ForestTries): ForestTries =>
      tries.map((p) => (p ? { ...p, lines: p.lines.filter((l) => keep(l.roleId)) } : p));
    set({
      picks: Object.fromEntries(Object.entries(s.picks).map(([d, tries]) => [d, drop(tries)])),
      bosses: Object.fromEntries(
        Object.entries(s.bosses).map(([d, rows]) => [
          d,
          rows.map((b) => (b.picks ? { ...b, picks: drop(b.picks) } : b)),
        ]),
      ),
    });
  };
  // Another team's roles keep only who a Grim Forest deck holds; before a
  // deck is read, every champion owned.
  const decks = data
    ? [...new Set(HARD_FIRST.flatMap((x) => deckTeam(data.teams, x)?.team.order ?? []))]
    : [];
  const offers = (id: number) => (decks.length ? decks.includes(id) : champById.has(id));
  const copyFrom: RoleSource[] = Object.entries(data?.teams.teams ?? {})
    .filter(([, x]) => x.battle.live.roles.length > 0)
    .map(([id, x]) => ({ key: id, label: x.name, roles: x.battle.live.roles }));
  const copyRoles = async (from: RoleSource["roles"]) => {
    if (
      roles.roles.some((r) => r.champs.length > 0) &&
      !(await confirm({
        title: t("keyLeg.gfCopyAskTitle"),
        detail: t("keyLeg.gfCopyAskDetail", { count: roles.roles.length }),
        action: t("liveRoles.copyAction"),
      }))
    )
      return;
    setRoles({
      roles: from.map((r) => ({
        id: crypto.randomUUID(),
        name: r.name,
        champs: r.champs.filter(offers),
      })),
    });
    dropLines(() => false);
  };
  // The picker says where else a champion already stands:
  // the other roles, by the names shown here.
  const named = useMemo(
    () => roles.roles.map((r) => ({ ...r, name: forestRoleName(t, r) })),
    [roles, t],
  );
  const otherRoles = useOtherRolesNote(t, named, picking);
  const triesAt = (d: string): ForestTries => s.picks[d] ?? [];
  /** The difficulty whose own settings show (one
   *  Hard | Normal strip instead of every block repeating both). */
  const [diffTab, setDiffTab] = useState<string>(ticked[0] ?? DT_HARD);
  const d = ticked.includes(diffTab) ? diffTab : (ticked[0] ?? DT_HARD);
  /** The other difficulty, where the tab's "who" and boss rows are copied
   *  to (set up once, copied to the other map); the
   *  copy is dead until it is ticked. */
  const other = otherForestDifficulty(d);
  const there = { difficulty: difficultyLabel(other) };
  const otherOff = !s.difficulties.includes(other);
  /** The bosses ticked in the open picker, added as ONE row. */
  const [bossPicked, setBossPicked] = useState<number[]>([]);
  /** The row the open picker changes; null = it adds a new row. */
  const [bossRow, setBossRow] = useState<number | null>(null);
  const book = useStageBook();
  const [bossAt, setBossAt] = useState<HTMLElement | null>(null);
  // The stage's namer, so the row and the boss's card read one name.
  const bossName = (typeId: number) => stageChampName(t, typeId, props.heroOf(typeId)?.name);
  const bossesOf = (d: string) => s.bosses[d] ?? [];
  const putBosses = (d: string, rows: ForestBoss[]) => set({ bosses: { ...s.bosses, [d]: rows } });
  const orderOf = (d: string): TraitOrder => s.traits[d] ?? defaultTraitOrder(d);
  const leadersOf = (d: string): AuraOrder => s.leaders[d] ?? defaultAuraOrder();
  const auraName = (key: string) => auraKeyName(key, t);
  // A stat in the stat palette wears its colour, as on the tie breakers.
  const statColor = (stat: string) => {
    const axis = ENGINE_STAT_FIELDS.indexOf(stat);
    return axis < 0 ? undefined : solverAxisColor(axis);
  };
  const statName = (stat: string) => traitStatName(stat, t);
  // The map's bosses per difficulty, with the kinds and zones that say how
  // hard each is (two groups, a face, a difficulty).
  const known = useMemo(
    () => new Map(book ? HARD_FIRST.map((d) => [d, forestBosses(d, book)] as const) : []),
    [book],
  );
  /** A boss as the stage she stands on fields her — the Pick a place
   *  card, not a made-up sheet; her type alone where the map lists none. */
  const bossSource = (info: ForestBossInfo | null | undefined, typeId: number): FaceSource =>
    info
      ? { k: "place", stageId: info.at.stageId, region: info.at.region, enemy: info.at.enemy }
      : { k: "kind", typeId };
  /** The tab's gear team's saved gear: what the run puts on. */
  const gearSavedOf = savedOfTeam(forestGearTeam(s, data?.teams, d)?.team, true);
  const infoOf = (d: string, typeId: number) =>
    known.get(d)?.find((x) => x.typeId === typeId) ?? null;
  const bossDetail = (x: ForestBossInfo) =>
    [
      ...x.kinds.map(forestKindLabel),
      ...x.zones.flatMap((z) => {
        const r = REGION_BY_KEY.get(z);
        return r ? [regionLabel(r)] : [];
      }),
    ].join(t("enemy.pickedJoin"));
  const offered = bossAt ? (known.get(d) ?? []) : [];
  /** What the game holds for the tab's difficulty, where it was read. */
  const held = props.forest?.per[d] ?? null;
  const draws = useDraws();
  const framed =
    ticked.length > 0 &&
    draws(t("keyLeg.whoFielded"), t("arenaLeg.how"), t("keyLeg.gfBosses"), t("keyLeg.gfTraits"));
  return (
    <LegDialog
      open={props.open}
      onClose={props.onClose}
      size="board"
      dividers
      heading={t("keyLeg.grimForest")}
      action={{
        label: t("arenaLeg.save"),
        onClick: () => {
          if (data && roles !== data.teams.forest)
            saveTeamsFromOutside({ ...data.teams, forest: roles });
          props.onSave(s);
        },
      }}
    >
      <CardGrid>
        <Block heading={t("keyLeg.dtDifficulties")}>
          <DifficultyRows
            value={s.difficulties}
            onChange={(difficulties) => set({ difficulties })}
            firstLabel={t("keyLeg.ccOrder")}
          />
          <Typography variant="hint">
            {props.forest == null
              ? t("keyLeg.gfOrderLead")
              : t("keyLeg.gfEnergyLead", { n: props.forest.energy })}
          </Typography>
        </Block>

        <Block wide heading={t("keyLeg.gfRoles")}>
          {roles.roles.map((r) => (
            <Box
              key={r.id}
              data-testid="forest-role"
              // Name, ✕, + Champions…, the champions — the faces wrap inside
              // their OWN cell, never under the name;
              // the button stands before them, where the rows line it up.
              sx={{
                display: "grid",
                // The faces take what is left; at the dialog's edge they wrap
                // inside their own cell.
                gridTemplateColumns: "auto auto auto minmax(0, auto)",
                justifyContent: "start",
                alignItems: "center",
                columnGap: CONTROLS.gap.toolbar,
              }}
            >
              <NameField
                kind="team"
                value={forestRoleName(t, r)}
                taken={roles.roles.filter((o) => o.id !== r.id).map((o) => forestRoleName(t, o))}
                onChange={(name) => putRole(r.id, { name })}
                ariaLabel={t("keyLeg.gfRoleName")}
              />
              <IconLabel label={t("keyLeg.gfRemove")}>
                <IconButton
                  aria-label={t("keyLeg.gfRemove")}
                  color="error"
                  onClick={() => void removeRole(r)}
                >
                  <BinIcon fontSize="small" />
                </IconButton>
              </IconLabel>
              <Stack direction="row" sx={{ alignItems: "center" }}>
                <Button startIcon={<AddRounded />} onClick={() => setPicking(r.id)}>
                  {t("keyLeg.gfRoleChamps")}
                </Button>
                <RemoveAllButton
                  count={r.champs.length}
                  ask={t("common.removeAllChampsTitle", { count: r.champs.length })}
                  detail={t("common.removeAllChampsDetail")}
                  onRemove={() => putRole(r.id, { champs: [] })}
                />
              </Stack>
              {/* Its champions, most wanted first: drag one to move it, press
                  one to take it out. */}
              <KeyOrder
                value={r.champs}
                options={r.champs}
                hideSpent
                bare
                binLabel={t("keyOrder.dropOut")}
                label={(id) => (
                  <LitFace id={id} lit={lit} onLit={setLit}>
                    <FaceStrip
                      champs={champFaces([id], champById, props.heroOf)}
                      count={1}
                      // Ticked to equip saved gear: her card shows the gear
                      // of the difficulty's battle plan team — the one the
                      // run equips from.
                      sourceOf={ownSourceOf(gearSavedOf)}
                    />
                  </LitFace>
                )}
                empty={null}
                onChange={(champs) => putRole(r.id, { champs })}
              />
            </Box>
          ))}
          <Stack direction="row" sx={{ gap: CONTROLS.gap.toolbar, flexWrap: "wrap" }}>
            <Button
              startIcon={<AddRounded />}
              onClick={() =>
                setRoles({
                  roles: [
                    ...roles.roles,
                    // A rolled name, never one "New role" after another.
                    {
                      id: crypto.randomUUID(),
                      name: suggestName(
                        roles.roles.map((r) => forestRoleName(t, r)),
                        "team",
                      ).name,
                      champs: [],
                    },
                  ],
                })
              }
            >
              {t("keyLeg.gfAddRole")}
            </Button>
            <CopyRolesButton
              sources={copyFrom}
              none={t("keyLeg.gfCopyNone")}
              onCopy={(from) => void copyRoles(from)}
            />
          </Stack>
          <Typography variant="hint">{t("keyLeg.gfRolesLead")}</Typography>
          {picking != null && data && (
            // The Teams page's champion picker: it
            // opens narrowed to the Grim Forest decks, one click from the
            // whole roster (the Live Arena roles'
            // "This team"). Kept champions keep their place; new ones join
            // the end.
            <ChampSelectDialog
              data={data}
              heroOf={props.heroOf}
              onSaveTags={saveTags}
              scopes={[{ key: "decks", label: t("keyLeg.gfDeckScope"), ids: decks, browse: true }]}
              noteOf={otherRoles}
              title={t("keyLeg.gfRoleChamps")}
              applyLabel={t("arenaLeg.save")}
              initialSelection={roles.roles.find((x) => x.id === picking)?.champs ?? []}
              onApply={(ids) => {
                const was = roles.roles.find((x) => x.id === picking)?.champs ?? [];
                const kept = was.filter((id) => ids.includes(id));
                putRole(picking, {
                  champs: [...kept, ...ids.filter((id) => !kept.includes(id))],
                });
                setPicking(null);
              }}
              onClose={() => setPicking(null)}
            />
          )}
          <MaxMinutesField value={s.maxMinutes} onChange={(maxMinutes) => set({ maxMinutes })} />
        </Block>

        {/* One difficulty's own settings, framed: inside, the tab's
            difficulty; outside, the leg. */}
        {framed && (
          <CardSpan>
            <Stack
              data-testid="forest-difficulty"
              spacing={CONTROLS.gap.section}
              sx={{
                border: CONTROLS.hairline,
                borderColor: "primary.main",
                borderRadius: CONTROLS.microRadius,
                px: CONTROLS.pad.page,
                pb: CONTROLS.pad.page,
              }}
            >
              <Stack spacing={CONTROLS.gap.toolbar}>
                <ViewTabs
                  ariaLabel={t("keyLeg.dtDifficulties")}
                  value={d}
                  onChange={setDiffTab}
                  tabs={ticked.map((x) => ({ value: x, label: difficultyLabel(x) }))}
                />
                {/* What the game holds for this difficulty, in one line. */}
                {held != null && (
                  <Typography variant="hint">
                    {t("keyLeg.gfFacts", {
                      charms: held.charms,
                      redraws: held.redraws,
                      cards: held.cards.length,
                    })}
                  </Typography>
                )}
              </Stack>
              <CardGrid>
                <Block heading={t("keyLeg.whoFielded")}>
                  <FieldRow label={t("keyLeg.gfDeck")}>
                    {(() => {
                      const deck = data ? deckTeam(data.teams, d) : null;
                      return (
                        <Stack
                          direction="row"
                          sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar, minWidth: 0 }}
                        >
                          {deck ? (
                            <>
                              <FaceStrip
                                champs={champFaces(deck.team.order, champById, props.heroOf)}
                                // The battle plan team's gear: what the run
                                // puts on.
                                sourceOf={ownSourceOf(gearSavedOf)}
                              />
                              <TruncatedText variant="label" text={deck.team.name} />
                            </>
                          ) : (
                            // An empty face slot holds the strip's height, so the
                            // row is as tall on a difficulty without a deck and the
                            // blocks under it do not move when the tab changes.
                            <>
                              <FaceStrip
                                champs={[]}
                                reserve={1}
                                sourceOf={() => ({ k: "noCard", why: "seat" })}
                              />
                              <Typography variant="hint">{t("keyLeg.gfNoDeck")}</Typography>
                            </>
                          )}
                        </Stack>
                      );
                    })()}
                  </FieldRow>
                  {/* The difficulty's gear team: its
                      deck team until another is picked. */}
                  <FieldRow label={t("keyLeg.gearTeam")}>
                    <GearTeamPick
                      value={forestGearTeam(s, data?.teams, d)?.id ?? null}
                      onChange={(id) =>
                        set({
                          gearTeams: {
                            ...s.gearTeams,
                            [d]:
                              id == null
                                ? { k: "none" }
                                : id === (data && deckTeam(data.teams, d)?.id)
                                  ? { k: "deck" }
                                  : { k: "team", teamId: id },
                          },
                        })
                      }
                      data={props.data}
                      heroOf={props.heroOf}
                    />
                  </FieldRow>
                  <Stack spacing={CONTROLS.gap.toolbar} data-testid="forest-picks">
                    <Typography variant="body">{t("keyLeg.gfPicks")}</Typography>
                    <PickTries
                      key={d}
                      value={triesAt(d)}
                      retries={s.retries}
                      roles={roles.roles}
                      onChange={(v) => set({ picks: { ...s.picks, [d]: v } })}
                      copy={
                        // Set up once, copied to the other difficulty.
                        <CopyToButton
                          to={there.difficulty}
                          dead={otherOff ? t("keyLeg.gfCopyBossOff", there) : null}
                          tip={t("keyLeg.gfCopyWhoDetail", {
                            ...there,
                            picks: t("keyLeg.gfPicks"),
                            aura: t("keyLeg.gfAura"),
                            gear: t("keyLeg.gearTeam"),
                          })}
                          onClick={() => set(copyForestWho(s, d, other))}
                        />
                      }
                    />
                  </Stack>
                  <AuraOrderField
                    key={d}
                    value={leadersOf(d)}
                    label={auraName}
                    onChange={(order) => set({ leaders: { ...s.leaders, [d]: order } })}
                  />
                </Block>

                <Block heading={t("arenaLeg.how")}>
                  <PlanFromChoice
                    key={d}
                    value={s.plans[d] ?? null}
                    onChange={(id) => set({ plans: { ...s.plans, [d]: id } })}
                    best={s.best.includes(d)}
                    onBest={(on) =>
                      set({
                        best: on ? [...new Set([...s.best, d])] : s.best.filter((x) => x !== d),
                      })
                    }
                    data={data}
                    heroOf={props.heroOf}
                  />
                  <PrePlayRow
                    value={s.prePlay[d] ?? "off"}
                    onChange={(next) => {
                      const { [d]: _was, ...rest } = s.prePlay;
                      set({ prePlay: next === "off" ? rest : { ...rest, [d]: next } });
                    }}
                    way={s.best.includes(d) ? "best" : s.plans[d] != null ? "plan" : "auto"}
                    place={null}
                    search={teamSearchOf(
                      data?.teams,
                      s.best.includes(d) ? null : (s.plans[d] ?? null),
                    )}
                  />
                </Block>

                <Block wide heading={t("keyLeg.gfBosses")}>
                  <Stack spacing={CONTROLS.gap.toolbar} data-testid="forest-bosses">
                    {bossesOf(d).map((b, i) => {
                      const put = (row: ForestBoss) =>
                        putBosses(
                          d,
                          bossesOf(d).map((x, k) => (k === i ? row : x)),
                        );
                      const infos = b.typeIds.flatMap((id) => infoOf(d, id) ?? []);
                      // Set up once, copied to the other map:
                      // its row there for these bosses is
                      // replaced. It stands on the pick order's tab line.
                      // The copy is made on the press; the row only asks
                      // whether any of its bosses is there.
                      const onMap = (id: number) => infoOf(other, id) != null;
                      const copy = (
                        <CopyToButton
                          to={there.difficulty}
                          dead={
                            otherOff
                              ? t("keyLeg.gfCopyBossOff", there)
                              : !book
                                ? t("keyLeg.gfBookLoading")
                                : !b.typeIds.some(onMap)
                                  ? t("keyLeg.gfCopyBossNone", there)
                                  : null
                          }
                          tip={t("keyLeg.gfCopyBossDetail", there)}
                          onClick={() => {
                            const copied = copyBossRow(s.bosses, b, other, onMap);
                            if (copied) set({ bosses: copied });
                          }}
                        />
                      );
                      return (
                        <Stack key={b.typeIds.join()} spacing={CONTROLS.gap.toolbar}>
                          {/* A line between bosses: each row
                          is faces, a plan and its own pick order, and two
                          read as one without it. */}
                          {i > 0 && <Divider />}
                          <Stack
                            direction="row"
                            sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}
                          >
                            <FaceStrip
                              champs={b.typeIds.map((typeId) => ({
                                typeId,
                                name: bossName(typeId),
                              }))}
                              sourceOf={(c) => bossSource(infoOf(d, c.typeId), c.typeId)}
                            />
                            <Stack sx={{ flex: 1, minWidth: 0 }}>
                              <TruncatedText
                                variant="label"
                                text={b.typeIds.map(bossName).join(t("enemy.pickedJoin"))}
                              />
                              {infos[0] && (
                                <TruncatedText variant="hint" text={bossDetail(infos[0])} />
                              )}
                            </Stack>
                            <PlanTeamPick
                              value={b.planTeamId}
                              onChange={(planTeamId) => put({ ...b, planTeamId, best: false })}
                              best={{
                                on: b.best,
                                onPick: () => put({ ...b, planTeamId: null, best: true }),
                              }}
                              data={data}
                              heroOf={props.heroOf}
                              none={t("keyLeg.gfBossPlanDifficulty")}
                              label={t("keyLeg.gfBossPlan")}
                            />
                            {/* Its own pre-play beside its own way;
                                the difficulty's way brings the
                                difficulty's. */}
                            <PrePlayChip
                              value={b.prePlay}
                              onChange={(prePlay) => put({ ...b, prePlay })}
                              way={b.best ? "best" : "plan"}
                              place={null}
                              search={teamSearchOf(data?.teams, b.best ? null : b.planTeamId)}
                              dead={
                                b.best || b.planTeamId != null
                                  ? undefined
                                  : t("keyLeg.gfBossPrePlayDead")
                              }
                            />
                            <IconLabel
                              label={t("keyLeg.gfEditBosses")}
                              detail={book ? undefined : t("keyLeg.gfBookLoading")}
                            >
                              <IconButton
                                aria-label={t("keyLeg.gfEditBosses")}
                                disabled={!book}
                                onClick={(e) => {
                                  setBossPicked(b.typeIds);
                                  setBossRow(i);
                                  setBossAt(e.currentTarget);
                                }}
                              >
                                <EditRounded fontSize="small" />
                              </IconButton>
                            </IconLabel>
                            <IconLabel label={t("keyLeg.gfRemove")}>
                              <IconButton
                                aria-label={t("keyLeg.gfRemove")}
                                onClick={() =>
                                  putBosses(
                                    d,
                                    bossesOf(d).filter((_, k) => k !== i),
                                  )
                                }
                              >
                                <CloseRounded fontSize="small" />
                              </IconButton>
                            </IconLabel>
                          </Stack>
                          <Stack
                            direction="row"
                            sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}
                          >
                            <SettingSwitch
                              on={b.picks != null}
                              onChange={(on) =>
                                put({
                                  ...b,
                                  picks: on ? [...triesAt(d)] : null,
                                  leaders: on ? [...leadersOf(d)] : null,
                                })
                              }
                              label={t("keyLeg.gfBossPicks")}
                            />
                            <Box sx={{ flex: 1 }} />
                            {b.picks == null && copy}
                          </Stack>
                          {b.picks != null && (
                            <>
                              <PickTries
                                value={b.picks}
                                retries={s.retries}
                                roles={roles.roles}
                                onChange={(picks) => put({ ...b, picks })}
                                copy={copy}
                              />
                              <AuraOrderField
                                value={b.leaders ?? leadersOf(d)}
                                label={auraName}
                                onChange={(leaders) => put({ ...b, leaders })}
                              />
                            </>
                          )}
                        </Stack>
                      );
                    })}
                    <Explainer wrap tip={book ? undefined : t("keyLeg.gfBookLoading")}>
                      <Button
                        startIcon={<AddRounded />}
                        disabled={!book}
                        sx={{ alignSelf: "flex-start" }}
                        onClick={(e) => {
                          setBossPicked([]);
                          setBossRow(null);
                          setBossAt(e.currentTarget);
                        }}
                      >
                        {t("keyLeg.gfAddBoss")}
                      </Button>
                    </Explainer>
                  </Stack>
                  <Typography variant="hint">
                    {hoverMarks(
                      t("keyLeg.gfBossesLead", {
                        plan: t("keyLeg.gfBossPlanDifficulty"),
                        picks: t("keyLeg.gfPicks"),
                      }),
                    )}
                  </Typography>
                  <PickMenu
                    anchorEl={bossAt}
                    open={bossAt != null}
                    onClose={() => setBossAt(null)}
                    rowCount={offered.length}
                    // Several at once: the ticked bosses
                    // become ONE row, sharing its plan and pick order.
                    footer={
                      <Stack
                        direction="row"
                        sx={{
                          justifyContent: "flex-end",
                          px: CONTROLS.pad.box,
                          py: CONTROLS.pad.tight,
                        }}
                      >
                        <Button
                          variant="primary"
                          disabled={!bossPicked.length}
                          onClick={() => {
                            // A row changed keeps its plan and pick order.
                            putBosses(
                              d,
                              bossRow == null
                                ? [
                                    ...bossesOf(d),
                                    {
                                      typeIds: bossPicked,
                                      planTeamId: null,
                                      best: false,
                                      prePlay: "off",
                                      picks: null,
                                      leaders: null,
                                    },
                                  ]
                                : bossesOf(d).map((x, k) =>
                                    k === bossRow ? { ...x, typeIds: bossPicked } : x,
                                  ),
                            );
                            setBossAt(null);
                          }}
                        >
                          {t(bossRow == null ? "keyLeg.gfAddPicked" : "keyLeg.gfSetPicked", {
                            count: bossPicked.length,
                          })}
                        </Button>
                      </Stack>
                    }
                  >
                    {BOSS_GROUP_ORDER.flatMap((group) => {
                      const inGroup = offered.filter((x) => x.group === group);
                      if (!inGroup.length) return [];
                      return [
                        <PickMenuHeading key={`h:${group}`}>
                          {t(BOSS_GROUP_LABEL[group])}
                        </PickMenuHeading>,
                        ...inGroup.map((x) => {
                          // In another row already; the row being changed may keep its own.
                          const had = bossesOf(d).some(
                            (b, k) => k !== bossRow && b.typeIds.includes(x.typeId),
                          );
                          const on = bossPicked.includes(x.typeId);
                          return (
                            <PickMenuRow
                              key={x.typeId}
                              faces={
                                <FaceStrip
                                  champs={[{ typeId: x.typeId, name: bossName(x.typeId) }]}
                                  sourceOf={() => bossSource(x, x.typeId)}
                                />
                              }
                              title={bossName(x.typeId)}
                              detail={bossDetail(x)}
                              status={on ? <CheckRounded fontSize="small" /> : null}
                              disabled={had}
                              onClick={() =>
                                setBossPicked(
                                  on
                                    ? bossPicked.filter((id) => id !== x.typeId)
                                    : [...bossPicked, x.typeId],
                                )
                              }
                            />
                          );
                        }),
                      ];
                    })}
                  </PickMenu>
                </Block>

                <Block wide heading={t("keyLeg.gfTraits")}>
                  <Stack spacing={CONTROLS.gap.toolbar} data-testid="trait-order">
                    <KeyOrder
                      key={d}
                      value={orderOf(d)}
                      options={TRAIT_STATS}
                      label={statName}
                      color={statColor}
                      empty={null}
                      fixed
                      onChange={(order) => set({ traits: { ...s.traits, [d]: order } })}
                    />
                  </Stack>
                </Block>
              </CardGrid>
            </Stack>
          </CardSpan>
        )}

        <Block heading={t("keyLeg.gfLimits")}>
          <RetriesField value={s.retries} onChange={(retries) => set({ retries })} />
          <FieldRow label={t("keyLeg.gfRedrawAfter")}>
            <NumberField
              value={s.redrawAfter}
              min={1}
              unit={t("keyLeg.gfLossesUnit")}
              placeholder={t("field.noLimit")}
              onChange={(raw) =>
                set({
                  redrawAfter: raw.trim() === "" ? null : clampWhole(raw, 1, MAX_RETRIES),
                })
              }
            />
          </FieldRow>
          <FieldRow label={t("keyLeg.gfRedraws")}>
            <NumberField
              value={s.redraws}
              unit={t("keyLeg.gfTokensUnit")}
              min={0}
              onChange={(raw) => set({ redraws: clampWhole(raw, 0, GF_MAX_REDRAWS) })}
            />
          </FieldRow>
          <Typography variant="hint">{t("keyLeg.gfLimitsLead")}</Typography>
        </Block>
        <NewGearBlock
          data={props.data}
          value={s.newGear}
          onChange={(newGear) => set({ newGear })}
        />
      </CardGrid>
    </LegDialog>
  );
}

// ─── Live Arena ─────────────────────────────────────────────────────────

/** The teams placed at Live Arena, as rows a leg can draft from. */
function liveTeams(data: AccountData | null): AppTeamRow[] {
  return liveArenaTeams(data?.teams).map((team) => appTeamRow(team.id, team, team.order));
}

export function LiveArenaLegDialog(props: Common<LiveArenaStep>) {
  const t = useT();
  const [s, setS] = useState(props.step);
  const set = (p: Partial<LiveArenaStep>) => setS((x) => ({ ...x, ...p }));
  const teams = liveTeams(props.data);
  return (
    <LegDialog
      open={props.open}
      onClose={props.onClose}
      size="board"
      dividers
      heading={t("keyLeg.liveArena")}
      action={{ label: t("arenaLeg.save"), onClick: () => props.onSave(s) }}
    >
      <CardGrid>
        <TimesBlock
          times={s.times}
          perDay={s.perDay}
          unit={t("arenaLeg.battlesUnit")}
          onChange={set}
        />

        <Block heading={t("keyLeg.whoFielded")}>
          <FieldRow label={t("keyLeg.laTeam")}>
            <TeamPick
              label={t("keyLeg.laTeam")}
              value={teams.find((x) => x.teamKey === s.teamId)?.id ?? null}
              teams={teams}
              data={props.data}
              heroOf={props.heroOf}
              noneLabel={t("keyLeg.laFirstTeam")}
              gear={s.gear}
              disabled={!teams.length}
              onChange={(id) => set({ teamId: teams.find((x) => x.id === id)?.teamKey ?? null })}
            />
          </FieldRow>
          <Typography variant="hint">{t("keyLeg.laTeamLead")}</Typography>
          <GearFlag on={s.gear} onChange={(gear) => set({ gear })} />
          <MaxMinutesField value={s.maxMinutes} onChange={(maxMinutes) => set({ maxMinutes })} />
        </Block>

        <Block heading={t("arenaLeg.how")}>
          <Choice
            value={pvpWay(s.how)}
            onChange={(how) => set({ how })}
            options={[
              { value: "auto" as const, label: t(WAY_WORD.auto) },
              { value: "best" as const, label: t(WAY_WORD.best), detail: t("teamFight.bestCost") },
              { value: "plan" as const, label: t(WAY_WORD.plan), detail: t("keyLeg.planDetail") },
            ].filter((o) => pvpWay(o.value) === o.value)}
          />
        </Block>

        <Block heading={t("keyLeg.laRewards")}>
          <SettingSwitch
            on={s.seasonRewards}
            onChange={(seasonRewards) => set({ seasonRewards })}
            label={t("keyLeg.laSeasonRewards")}
          />
          <SettingSwitch
            on={s.winStreakSignUp}
            onChange={(winStreakSignUp) => set({ winStreakSignUp })}
            label={t("keyLeg.laWinStreakSignUp")}
            detail={t("keyLeg.laWinStreakSignUpDetail")}
          />
        </Block>

        <RefillBlock
          refill={s.refill}
          withinHours={s.refillWithinHours}
          heldDetail={t("keyLeg.laHeldDetail")}
          onChange={set}
          withinTip={t("arenaLeg.refillWithinTipSession")}
          minSession={{
            value: s.minSessionMinutes,
            tip: t("arenaLeg.minSessionTipLive"),
            onChange: (minSessionMinutes) => set({ minSessionMinutes }),
          }}
        >
          {s.refill === "buy" && (
            <FieldRow label={t("arenaLeg.gemsPerDay")}>
              <NumberField
                min={0}
                value={s.gemsPerDay}
                unit={t("arenaLeg.gemsUnit")}
                onChange={(raw) => set({ gemsPerDay: intOr(raw, 0) })}
              />
            </FieldRow>
          )}
          <Typography variant="hint">{t("keyLeg.laQuestsLead")}</Typography>
        </RefillBlock>
        <NewGearBlock
          data={props.data}
          value={s.newGear}
          onChange={(newGear) => set({ newGear })}
        />
      </CardGrid>
    </LegDialog>
  );
}

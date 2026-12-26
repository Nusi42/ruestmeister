// The two leg dialogs of a routine: an ARENA leg (Classic or Tag Team — the
// enemies it plays, the saved teams it may field, what it does after a loss,
// when tokens run out and when nobody is left) and a TEAM leg (which team,
// how many times). Both edit a copy and hand it back on Save.

import { PrePlayChip, PrePlayRow } from "./runConsole";
import {
  createContext,
  use,
  useDeferredValue,
  useMemo,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import Radio from "@mui/material/Radio";
import RadioGroup from "@mui/material/RadioGroup";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import MenuItem from "@mui/material/MenuItem";
import Typography from "@mui/material/Typography";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import ArrowDropDownRounded from "@mui/icons-material/ArrowDropDownRounded";
import WarningAmberRounded from "@mui/icons-material/WarningAmberRounded";
import VisibilityOffRounded from "@mui/icons-material/VisibilityOffRounded";
import VisibilityRounded from "@mui/icons-material/VisibilityRounded";
import type { SavedTeam } from "./api";
import type { HeroOf } from "./teamFight";
import {
  arenaLegTeams,
  isAppTeam,
  learn,
  learnFromConfig,
  LEG_WAYS,
  pvpWay,
  pvpWays,
  SURE_AFTER,
  TAG_WAYS,
  tagWayOf,
  type ArenaTeamWay,
  type TypeOf,
  gearRecord,
  savedSides,
} from "./arenaPlan";
import { modelReads, savedGearOf } from "./routineRun";
import { useApp } from "./state";
import { idsKey, type ArenaLog } from "./arenaLog";
import {
  AppDialog,
  Card,
  CountBadge,
  CardGrid,
  CardSpan,
  type SpansBoard,
  FieldRow,
  Explainer,
  FlagTile,
  intOr,
  IconLabel,
  MaybeIconLabel,
  intOrNull,
  NumberField,
  SearchField,
  SectionTitle,
  SettingSwitch,
  StatusMark,
  useNowMs,
  TruncatedText,
  ValueRow,
  hoverMarks,
  markName,
  nameMarks,
} from "./components";
import { champHit } from "./heroKind";
import { useFold, useListJoin, useT, type I18nKey, type TranslateFn } from "./i18n";
import {
  classicWayOf,
  gearClash,
  type LegHow,
  maxMinutesOf,
  planSourceOf,
  rowSavedOf,
  rowSearchOf,
  rowTeam,
  rowTeams,
  wholeHours,
} from "./keyLegs";
import { defaultPick, placeSwitches, placeWays } from "./fightPlace";
import { FIGHT_WAYS, wayNeedsPlan } from "./plans";
import {
  champIndex,
  champFaces,
  champRowOf,
  orderedTeamIds,
  type AccountData,
} from "./optimizer/model";
import { NEW_GEAR_OFF, type ArenaStep, type TeamStep } from "./routine";
import type { FarmRun } from "./farm/model";
import { GearFields, useNoSellfile } from "./farm/FarmsTab";
import { ENERGY_KEY } from "./farm/potions";
import { usePlaceCost } from "./runConsole";
import { switchesOf } from "./plans";
import { oneSubject } from "./uiSession";
import { FaceStrip, FitFaceStrip } from "./rosterPicker";
import { ownSourceOf } from "./faceCard";
import { TeamPickMenu, useTeamFaces } from "./optimizer/teamMode";
import { CONTROLS } from "./theme";
import { MenuIcon } from "./menuIcons";
import { manualMark } from "./pageManual";

/** THE LEG'S BATTLE LIMIT (every leg): a battle
 *  still on after it is given up. Empty = no limit. */
export function MaxMinutesField(props: {
  value: number | null;
  onChange: (v: number | null) => void;
  /** Tag Team: the limit is the whole match's. */
  match?: boolean;
}) {
  const t = useT();
  return (
    <FieldRow
      label={t(props.match ? "arenaLeg.maxMinutesTag" : "arenaLeg.maxMinutes")}
      tip={t("arenaLeg.maxMinutesTip")}
    >
      <NumberField
        min={0}
        value={props.value}
        placeholder={t("field.noLimit")}
        unit={t("arenaLeg.minutesUnit")}
        onChange={(raw) => props.onChange(maxMinutesOf(intOrNull(raw)))}
      />
    </FieldRow>
  );
}

/** How many battles a leg plays — until the tokens run out, a count, or the
 *  game day's count: the arena legs' and Live Arena's one block. `children`
 *  follow it (a leg's own note). */
export function TimesBlock(props: {
  times: number;
  perDay: boolean;
  unit: string;
  onChange: (p: { times: number; perDay: boolean }) => void;
  children?: ReactNode;
}) {
  const t = useT();
  const { times, perDay } = props;
  return (
    <Block heading={t("arenaLeg.times")}>
      <Choice
        value={times === 0 ? "tokens" : perDay ? "day" : "count"}
        onChange={(v) =>
          props.onChange({
            times: v === "tokens" ? 0 : Math.max(1, times || (v === "day" ? 5 : 10)),
            perDay: v === "day",
          })
        }
        options={[
          { value: "tokens", label: t("arenaLeg.untilTokens") },
          { value: "count", label: t("arenaLeg.countOf") },
          { value: "day", label: t("arenaLeg.perDay"), detail: t("arenaLeg.perDayDetail") },
        ]}
      />
      {times > 0 && (
        <FieldRow label={t(perDay ? "arenaLeg.perDay" : "arenaLeg.countOf")}>
          <NumberField
            min={1}
            value={times}
            unit={props.unit}
            onChange={(raw) => props.onChange({ times: Math.max(1, intOr(raw, 1)), perDay })}
          />
        </FieldRow>
      )}
      {props.children}
    </Block>
  );
}

type Refill = "none" | "held" | "buy";

/** What a leg does when no token is left — end, use a held refill (one
 *  running out within some hours), or also buy one: the arena legs' and
 *  Live Arena's one block. `children` follow it (the gems a day, a note). */
export function RefillBlock(props: {
  refill: Refill;
  withinHours: number | null;
  heldDetail: string;
  onChange: (p: { refill?: Refill; refillWithinHours?: number | null }) => void;
  /** The minutes a session must have left before gems buy a refill, and
   *  what they count to — shown while the leg buys. */
  minSession?: { value: number; tip: string; onChange: (minutes: number) => void };
  /** The hours field's hover, where the arena's sessions change its rule. */
  withinTip?: string;
  children?: ReactNode;
}) {
  const t = useT();
  return (
    <Block heading={t("arenaLeg.tokensOut")}>
      <Choice
        value={props.refill}
        onChange={(refill) => props.onChange({ refill })}
        options={[
          { value: "none", label: t("arenaLeg.tokensEnd") },
          { value: "held", label: t("arenaLeg.tokensHeld"), detail: props.heldDetail },
          {
            value: "buy",
            label: t("arenaLeg.tokensRefill"),
            detail: t("arenaLeg.tokensRefillDetail"),
          },
        ]}
      />
      {props.refill !== "none" && (
        <FieldRow
          label={t("arenaLeg.refillWithin")}
          tip={props.withinTip ?? t("arenaLeg.refillWithinTip")}
        >
          <NumberField
            min={0}
            value={props.withinHours}
            placeholder={t("field.noLimit")}
            unit={t("arenaLeg.hoursUnit")}
            onChange={(raw) => props.onChange({ refillWithinHours: wholeHours(raw) })}
          />
        </FieldRow>
      )}
      {props.refill === "buy" && props.minSession && (
        <FieldRow label={t("arenaLeg.minSession")} tip={props.minSession.tip}>
          <NumberField
            min={0}
            value={props.minSession.value}
            unit={t("arenaLeg.minSessionUnit")}
            onChange={(raw) => props.minSession?.onChange(intOr(raw, 0))}
          />
        </FieldRow>
      )}
      {props.children}
    </Block>
  );
}

/** THE CARDS A MANUAL SHOWS of a step's dialog (`manualShots/routine.tsx`):
 *  their headings as drawn. Set, the dialog draws in place as a plain card
 *  and every other card stays out; null, the dialog is itself. */
export const OnlyCardsContext = createContext<readonly string[] | null>(null);

/** Whether the dialog draws a card with any of these headings. */
export function useDraws(): (...headings: string[]) => boolean {
  const only = use(OnlyCardsContext);
  return (...headings) => only == null || headings.some((h) => only.includes(h));
}

/** The frame of every step's dialog. */
export function LegDialog({
  heading,
  ...props
}: Omit<ComponentProps<typeof AppDialog>, "title"> & { heading: string }) {
  const inManual = use(OnlyCardsContext) != null;
  if (!inManual) return <AppDialog {...props} title={heading} />;
  return (
    <Card plain title={heading}>
      {props.children}
    </Card>
  );
}

/** One group of a leg's settings: a card in the dialog's card grid.
 *  Plain, because the dialog is already the framed
 *  surface — an ornament inside it would be frame on frame. */
export function Block(props: {
  heading: string;
  /** True = the card takes the grid's full width: for content that runs
   *  ACROSS — a chain, a row of toggles, faces beside controls — which half
   *  the dialog would wrap onto ragged lines. */
  wide?: boolean;
  /** What the card's signs and rules mean, behind its "?" mark. */
  tip?: string;
  children: ReactNode;
}) {
  const draws = useDraws();
  if (!draws(props.heading)) return null;
  const card = (
    <Card plain title={props.heading} tip={props.tip}>
      {props.children}
    </Card>
  );
  return props.wide ? <CardSpan>{card}</CardSpan> : card;
}
(Block as SpansBoard).spansBoard = (p) => (p as { wide?: boolean }).wide === true;

/** A radio pair (or more) where each answer may carry a line under it. */
export function Choice<V extends string>(props: {
  value: V;
  onChange: (v: V) => void;
  options: {
    value: V;
    label: string;
    detail?: string;
    dead?: string;
    /** A control on the answer's own line, right of it — the team a
     *  battle plan comes from. */
    beside?: ReactNode;
  }[];
}) {
  return (
    <RadioGroup value={props.value} onChange={(e) => props.onChange(e.target.value as V)}>
      {props.options.map((o) => (
        <Stack
          key={o.value}
          direction="row"
          sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar, flexWrap: "wrap" }}
        >
          <Explainer wrap tip={o.dead}>
            <FormControlLabel
              value={o.value}
              disabled={o.dead != null}
              control={<Radio />}
              label={
                <Stack>
                  <Typography variant="body">{o.label}</Typography>
                  {o.detail && <Typography variant="hint">{o.detail}</Typography>}
                </Stack>
              }
            />
          </Explainer>
          {o.beside}
        </Stack>
      ))}
    </RadioGroup>
  );
}

/** Equip the team's saved gear: the same words on every kind of step, as a
 *  row of the card that picks the team — a card holding one switch would be
 *  noise. */
export function GearFlag(props: Omit<ComponentProps<typeof SettingSwitch>, "label">) {
  const t = useT();
  return <SettingSwitch {...props} label={t("arenaLeg.gearOn")} />;
}

/** Each saved team's record line. A team's record is its champions'. */
export function teamRecordOf(
  t: TranslateFn,
  log: ArenaLog,
  kind: ArenaStep["kind"],
  saved: readonly SavedTeam[],
  typeOf: TypeOf,
  stats: ReturnType<typeof learn>,
) {
  const sideOf = savedSides(log, kind, new Map(saved.map((x) => [x.id, x])), typeOf);
  return (teamId: number) => {
    const st = stats.get(sideOf(teamId).teamId!);
    return st?.n
      ? t("arenaLeg.teamRecord", {
          count: Math.round(st.n),
          pct: Math.round((100 * st.w) / st.n),
        })
      : t("arenaLeg.teamNotPlayed");
  };
}

/** Who a ticked Tag Team team plays in a battle with (`mates`), who fits
 *  beside it alone but in no battle with it (`beside`), and who not: a
 *  shared champion, or a saved piece both need. `none`: no battle takes it
 *  (red); `few`: some ticked team never plays with it (orange).
 *  An exact copy is the same team, not one it misses. */
type Fit = {
  mates: SavedTeam[];
  beside: SavedTeam[];
  champ: SavedTeam[];
  gear: SavedTeam[];
  none: boolean;
  few: boolean;
  /** How many battles of three take it (orange's count). */
  trios: number;
};
/** The trio count's cap: more reads "99+". */
const TRIOS_SHOWN = 99;

export function ArenaLegDialog(props: {
  open: boolean;
  step: ArenaStep;
  saved: SavedTeam[] | null;
  data: AccountData | null;
  heroOf: HeroOf;
  log: ArenaLog;
  onSave: (step: ArenaStep) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [s, setS] = useState(props.step);
  const set = (p: Partial<ArenaStep>) => setS((x) => ({ ...x, ...p }));
  const classic = s.kind === "classic";
  const { config } = useApp();
  const nowMs = useNowMs();
  const stats = learn(props.log, s.kind, learnFromConfig(config, nowMs));
  const champById = champIndex(props.data?.champions ?? []);
  // In the Teams list's order: a row where its team
  // of ours stands — a game's saved team where its first copy does — the
  // rest after, as the game lists them. The copy is one placed at the
  // arena: a copy kept for another place is not in this list.
  // Hiding a row does not move the others.
  const saved = useMemo(() => {
    const teams = arenaLegTeams(props.data?.teams, { hiddenTeamIds: [] });
    const at = new Map((teams?.order ?? []).map((k, i) => [k, i]));
    const rank = (x: SavedTeam) => at.get(rowTeam(teams, x)?.id ?? "") ?? at.size;
    return [...(props.saved ?? [])].sort((a, b) => rank(a) - rank(b));
  }, [props.saved, props.data?.teams]);
  const recordOf = teamRecordOf(
    t,
    props.log,
    s.kind,
    saved,
    (h) => champById.get(h)?.typeId,
    stats,
  );
  const ticked = new Set(s.teamIds);
  const toggle = (id: number, on: boolean) =>
    set({
      // Ticking keeps the game's order, so "the first ticked" reads as listed.
      teamIds: saved.map((x) => x.id).filter((x) => (x === id ? on : ticked.has(x))),
      // A ticked team is never hidden.
      hiddenTeamIds: on ? s.hiddenTeamIds.filter((x) => x !== id) : s.hiddenTeamIds,
    });
  // The list's search box and its hidden teams: the
  // search matches a team's name or a champion's; a team hidden from this
  // leg leaves the list until "Show hidden" (a ticked one always stays).
  const fold = useFold();
  const [query, setQuery] = useState("");
  const [showHidden, setShowHidden] = useState(false);
  const isHidden = (id: number) => !ticked.has(id) && s.hiddenTeamIds.includes(id);
  const hiddenCount = saved.filter((x) => isHidden(x.id)).length;
  const hide = (id: number, on: boolean) =>
    set({
      hiddenTeamIds: on ? [...s.hiddenTeamIds, id] : s.hiddenTeamIds.filter((x) => x !== id),
    });
  const needle = fold(query.trim());
  const listed = saved.filter(
    (team) =>
      (showHidden || !isHidden(team.id)) &&
      (needle === "" ||
        fold(team.name).includes(needle) ||
        champFaces(team.heroIds, champById, props.heroOf).some(
          (c) =>
            c != null &&
            champHit(needle, fold, { names: [c.name, c.shortName], typeId: c.typeId, ids: [c.id] }),
        )),
  );
  // One gems-a-day field for lists and refills together, shown under
  // whichever spends first.
  const gemsField = (
    <FieldRow label={t("arenaLeg.gemsPerDay")} tip={t("arenaLeg.gemsPerDayTip")}>
      <NumberField
        min={0}
        value={s.gemsPerDay}
        unit={t("arenaLeg.gemsUnit")}
        onChange={(raw) => set({ gemsPerDay: intOr(raw, 0) })}
      />
    </FieldRow>
  );
  // Tag Team: per ticked team, the ticked teams it plays beside and those
  // a champion or (gear on) a saved piece keeps it from. An exact copy is
  // neither: it is the same team, never a second one in a match. A
  // background render (`useDeferredValue`): the dialog paints first.
  // Gear and plans come only from the teams this list shows.
  const legView = useMemo(
    () => arenaLegTeams(props.data?.teams, s),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the view reads only hiddenTeamIds of the step
    [props.data?.teams, s.hiddenTeamIds],
  );
  const fitInput = useDeferredValue(
    classic ? null : { ids: s.teamIds, gear: s.gear, teams: legView, saved },
    null,
  );
  const fits = useMemo(() => {
    if (!fitInput) return null;
    const byId = new Map(fitInput.saved.map((x) => [x.id, x]));
    const ids = fitInput.ids.filter((id) => byId.has(id));
    const clash = fitInput.gear ? gearClash(fitInput.teams, fitInput.saved) : null;
    const key = (id: number) => idsKey(byId.get(id)!.heroIds);
    const meet = (a: SavedTeam, b: SavedTeam) => !a.heroIds.some((h) => b.heroIds.includes(h));
    const out = new Map<number, Fit>();
    for (const a of ids) {
      const me = byId.get(a)!;
      const fit: Fit = {
        mates: [],
        beside: [],
        champ: [],
        gear: [],
        none: false,
        few: false,
        trios: 0,
      };
      const near: SavedTeam[] = [];
      for (const b of ids) {
        if (b === a || key(b) === key(a)) continue;
        const other = byId.get(b)!;
        if (!meet(me, other)) fit.champ.push(other);
        else if (clash?.([a, b])) fit.gear.push(other);
        else near.push(other);
      }
      // A battle needs two partners that also fit each other and, gear
      // on, leave every saved piece to one of the three.
      const mates = new Set<SavedTeam>();
      near.forEach((b, i) =>
        near.slice(i + 1).forEach((c) => {
          if (meet(b, c) && !clash?.([a, b.id, c.id])) {
            mates.add(b).add(c);
            fit.trios++;
          }
        }),
      );
      fit.mates = near.filter((b) => mates.has(b));
      fit.beside = near.filter((b) => !mates.has(b));
      fit.none = ids.length >= 3 && mates.size === 0;
      fit.few =
        ids.length >= 3 &&
        !fit.none &&
        near.length + fit.champ.length + fit.gear.length > mates.size;
      out.set(a, fit);
    }
    return out;
  }, [fitInput]);
  // Each row's record in its own gear: only the
  // battles its champions fought in the gear this row wears in a battle —
  // its saved gear with Gear on, what they wear now with Gear off. Copies
  // of one team in other gear each get their own. Until it is counted, the
  // row shows its champions' whole record.
  const recordIn = useMemo(
    () => (props.data ? { data: props.data, gear: s.gear, teams: legView, saved } : null),
    [props.data, s.gear, legView, saved],
  );
  const recordInput = useDeferredValue(recordIn, null);
  const gearRecords = useMemo(() => {
    if (!recordInput) return null;
    const { data, gear, teams } = recordInput;
    const reads = modelReads(data, gear ? savedGearOf(teams, recordInput.saved) : undefined);
    const byId = new Map(recordInput.saved.map((x) => [x.id, x]));
    const sideOf = savedSides(props.log, s.kind, byId, reads.typeOf);
    const h = learnFromConfig(config, nowMs);
    const out = new Map<number, string>();
    for (const row of recordInput.saved) {
      const gt = gear ? rowTeam(teams, row)?.id : undefined;
      const now = (id: number) => {
        const speed = reads.statsOf(id, gt)?.speed ?? null;
        const kit = reads.kitOf(id, gt);
        return speed != null || kit ? { speed, kit } : null;
      };
      const { n, w } = gearRecord(props.log, s.kind, h, sideOf(row.id).teamId!, now);
      out.set(
        row.id,
        n
          ? t("arenaLeg.teamRecord", { count: Math.round(n), pct: Math.round((100 * w) / n) })
          : t("arenaLeg.teamNotPlayed"),
      );
    }
    return out;
  }, [recordInput, props.log, s.kind, config, nowMs, t]);
  const listOf = useListJoin();

  return (
    <LegDialog
      open={props.open}
      onClose={props.onClose}
      size="board"
      dividers
      heading={t(classic ? "routine.addClassic" : "routine.addTagTeam")}
      action={{ label: t("arenaLeg.save"), onClick: () => props.onSave(s) }}
    >
      <CardGrid>
        <TimesBlock
          times={s.times}
          perDay={s.perDay}
          unit={t(classic ? "arenaLeg.battlesUnit" : "arenaLeg.seriesUnit")}
          onChange={set}
        >
          {!classic && <Typography variant="hint">{t("arenaLeg.tagTokensNote")}</Typography>}
        </TimesBlock>

        <Block heading={t("arenaLeg.enemies")}>
          <FieldRow label={t(classic ? "arenaLeg.maxTeamPower" : "arenaLeg.maxTeamPowerTag")}>
            <NumberField
              min={0}
              wide
              value={s.maxTeamPower}
              placeholder={t("field.noLimit")}
              onChange={(raw) => set({ maxTeamPower: intOrNull(raw) })}
            />
          </FieldRow>
          <FieldRow label={t("arenaLeg.maxAccountPower")}>
            <NumberField
              min={0}
              wide
              value={s.maxAccountPower}
              placeholder={t("field.noLimit")}
              onChange={(raw) => set({ maxAccountPower: intOrNull(raw) })}
            />
          </FieldRow>
          <FieldRow
            label={t("arenaLeg.minChance")}
            tip={t("arenaLeg.minChanceTip", { n: SURE_AFTER })}
          >
            <NumberField
              min={0}
              value={s.minChance}
              unit={t("arenaLeg.percentUnit")}
              onChange={(raw) => set({ minChance: Math.min(100, intOr(raw, 0)) })}
            />
          </FieldRow>
          <FieldRow
            label={t("arenaLeg.avoid")}
            tip={t("arenaLeg.avoidTip", { page: t("nav.arena") })}
          >
            <Switch
              checked={s.avoid.on}
              onChange={(e) => set({ avoid: { ...s.avoid, on: e.target.checked } })}
            />
          </FieldRow>
          {s.avoid.on && (
            <>
              <FieldRow label={t("arenaLeg.forget")}>
                <NumberField
                  min={0}
                  value={s.avoid.forgetDays}
                  placeholder={t("field.noLimit")}
                  unit={t("arenaLeg.daysUnit")}
                  onChange={(raw) => set({ avoid: { ...s.avoid, forgetDays: intOrNull(raw) } })}
                />
              </FieldRow>
            </>
          )}
        </Block>

        <Block
          wide
          heading={t("keyLeg.whoFielded")}
          // What the row's signs mean.
          tip={t(classic ? "arenaLeg.whoTip" : "arenaLeg.whoTipTag")}
        >
          <Typography variant="hint">
            {!saved.length
              ? hoverMarks(t("arenaLeg.teamsNone", { page: t("nav.teams") }))
              : t("arenaLeg.teamsTicked", { ticked: s.teamIds.length, count: saved.length })}
          </Typography>
          {saved.length > 0 && (
            <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}>
              <SearchField
                fullWidth
                placeholder={t("arenaLeg.findTeam")}
                value={query}
                onChange={setQuery}
              />
              {/* Held in place while nothing is hidden: the box never
                  changes width under the pointer. */}
              <Box sx={{ visibility: hiddenCount > 0 || showHidden ? "visible" : "hidden" }}>
                <FlagTile
                  label={
                    showHidden
                      ? t("arenaLeg.hideHidden")
                      : t("arenaLeg.showHidden", { count: hiddenCount })
                  }
                  on={showHidden}
                  onClick={() => setShowHidden(!showHidden)}
                >
                  <VisibilityRounded sx={{ fontSize: CONTROLS.actionGlyph }} />
                </FlagTile>
              </Box>
            </Stack>
          )}
          {saved.length > 0 && listed.length === 0 && (
            <Typography variant="hint">{t("common.noMatch")}</Typography>
          )}
          <Stack>
            {listed.map((team) => {
              const copies = rowTeams(legView, team);
              const fit = ticked.has(team.id) ? fits?.get(team.id) : undefined;
              // An unticked team does not play: its way and pre-play are dead.
              const unticked = ticked.has(team.id) ? undefined : t("arenaLeg.wayUnticked");
              const classicWay = classicWayOf(s, legView, team);
              const hidden = isHidden(team.id);
              return (
                <Stack
                  key={team.id}
                  direction="row"
                  sx={{
                    alignItems: "center",
                    gap: CONTROLS.gap.toolbar,
                    ...(hidden && { opacity: CONTROLS.hiddenRowOpacity }),
                  }}
                >
                  <Checkbox
                    checked={ticked.has(team.id)}
                    onChange={(e) => toggle(team.id, e.target.checked)}
                    slotProps={{ input: { "aria-label": team.name } }}
                  />
                  <FaceStrip
                    champs={champFaces(team.heroIds, champById, props.heroOf)}
                    // Ticked to equip saved gear: each card shows the gear
                    // of our team with these champions.
                    sourceOf={ownSourceOf(s.gear ? rowSavedOf(legView, team) : null)}
                  />
                  <Stack
                    direction="row"
                    sx={{ flex: 1, minWidth: 0, alignItems: "center", gap: CONTROLS.gap.wrap }}
                  >
                    <TruncatedText variant="label" text={team.name} />
                    {!isAppTeam(team.id) && (
                      <IconLabel
                        label={t("arenaLeg.inGame")}
                        detail={
                          copies.length
                            ? t("arenaLeg.teamMatch", {
                                // Names only: their faces are this row's own strip.
                                team: listOf(copies.map((m) => markName(m.team.name))),
                              })
                            : t("arenaLeg.teamNoMatch")
                        }
                      >
                        <MenuIcon
                          of="teamInGame"
                          fontSize="small"
                          aria-label={t("arenaLeg.inGame")}
                          sx={{ color: "text.secondary" }}
                        />
                      </IconLabel>
                    )}
                    {/* Gear on, yet no team of ours lends this one gear: it
                        plays in what its champions wear. */}
                    {s.gear && !isAppTeam(team.id) && !copies.length && (
                      <IconLabel
                        label={t("arenaLeg.noSavedGear")}
                        detail={t("arenaLeg.noSavedGearWhy")}
                      >
                        <MenuIcon
                          of="gear"
                          fontSize="small"
                          color="warning"
                          aria-label={t("arenaLeg.noSavedGear")}
                        />
                      </IconLabel>
                    )}
                    {(fit?.none || fit?.few) && (
                      <IconLabel
                        label={t(fit.none ? "arenaLeg.fitsNoBattle" : "arenaLeg.fitsFew")}
                        wide
                        detail={
                          <Stack sx={{ gap: CONTROLS.gap.wrap }}>
                            {(
                              [
                                ["arenaLeg.playsWith", fit.mates],
                                ["arenaLeg.fitsBeside", fit.beside],
                                ["arenaLeg.sharesChampion", fit.champ],
                                ["arenaLeg.sharesGear", fit.gear],
                              ] as const
                            ).map(([k, teams]) =>
                              teams.length ? (
                                <Stack key={k} sx={{ gap: CONTROLS.gap.wrap }}>
                                  <Typography variant="hint">{t(k)}</Typography>
                                  {teams.map((x) => (
                                    <Stack
                                      key={x.id}
                                      direction="row"
                                      sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}
                                    >
                                      <FaceStrip
                                        champs={champFaces(x.heroIds, champById, props.heroOf)}
                                        size={CONTROLS.avatar.card}
                                        menu={false}
                                        sourceOf={ownSourceOf(null)}
                                      />
                                      <Typography variant="label">{x.name}</Typography>
                                    </Stack>
                                  ))}
                                </Stack>
                              ) : null,
                            )}
                          </Stack>
                        }
                      >
                        <WarningAmberRounded
                          fontSize="small"
                          color={fit.none ? "error" : "warning"}
                          aria-label={t(fit.none ? "arenaLeg.fitsNoBattle" : "arenaLeg.fitsFew")}
                        />
                      </IconLabel>
                    )}
                    {fit?.few && (
                      <CountBadge
                        color="warning"
                        label={fit.trios > TRIOS_SHOWN ? `${TRIOS_SHOWN}+` : fit.trios}
                        tip={t("arenaLeg.trios", { count: fit.trios })}
                      />
                    )}
                  </Stack>
                  {classic && (
                    <>
                      <RowWay
                        team={team}
                        data={props.data}
                        dead={unticked}
                        value={classicWay}
                        onChange={(way) => set({ ways: { ...s.ways, [String(team.id)]: way } })}
                        options={wayOptions(t, pvpWays(LEG_WAYS))}
                      />
                      {/* The team's own pre-play. */}
                      <PrePlayChip
                        value={s.prePlay[String(team.id)] ?? "off"}
                        onChange={(next) => {
                          const { [String(team.id)]: _was, ...rest } = s.prePlay;
                          set({
                            prePlay: next === "off" ? rest : { ...rest, [String(team.id)]: next },
                          });
                        }}
                        way={classicWay}
                        place={{ t: "arena", max_team_power: null }}
                        search={rowSearchOf(props.data?.teams, team)}
                        dead={unticked}
                      />
                    </>
                  )}
                  {/* Tag Team: each team's own way too;
                      Quick battle only counts when all three
                      of a match are on it. */}
                  {!classic && (
                    <RowWay
                      team={team}
                      data={props.data}
                      dead={unticked}
                      value={tagWayOf(s, team.id)}
                      onChange={(way) => set({ ways: { ...s.ways, [String(team.id)]: way } })}
                      options={wayOptions(t, pvpWays(TAG_WAYS))}
                    />
                  )}
                  {/* A fixed column, so every row's way lines up above the
                      next whatever its record says. */}
                  <Typography
                    variant="hint"
                    sx={{ width: CONTROLS.fieldW.name, flex: "none", textAlign: "right" }}
                  >
                    {gearRecords?.get(team.id) ?? recordOf(team.id)}
                  </Typography>
                  {/* A ticked team plays, so it cannot leave the list: its
                      hide is dead and says why. */}
                  <MaybeIconLabel
                    label={t(hidden ? "arenaLeg.unhideTeam" : "arenaLeg.hideTeam")}
                    detail={ticked.has(team.id) ? t("arenaLeg.hideTicked") : undefined}
                  >
                    <IconButton
                      aria-label={t(hidden ? "arenaLeg.unhideNamed" : "arenaLeg.hideNamed", {
                        team: team.name,
                      })}
                      disabled={ticked.has(team.id)}
                      onClick={() => hide(team.id, !hidden)}
                      {...manualMark("arenaLeg.hideTeam")}
                    >
                      {hidden ? (
                        <VisibilityRounded fontSize="small" />
                      ) : (
                        <VisibilityOffRounded fontSize="small" />
                      )}
                    </IconButton>
                  </MaybeIconLabel>
                </Stack>
              );
            })}
          </Stack>
          {classic ? (
            <Choice
              value={s.pick}
              onChange={(pick) => set({ pick })}
              options={[
                { value: "best", label: t("arenaLeg.pickBest") },
                { value: "order", label: t("arenaLeg.pickOrder") },
              ]}
            />
          ) : (
            <>
              <SectionTitle>{t("arenaLeg.order")}</SectionTitle>
              <Choice
                value={s.order}
                onChange={(order) => set({ order })}
                options={[
                  {
                    value: "matched",
                    label: t("arenaLeg.orderMatched"),
                    detail: t("arenaLeg.orderMatchedDetail"),
                  },
                  { value: "fixed", label: t("arenaLeg.orderFixed") },
                ]}
              />
            </>
          )}
          <GearFlag
            on={s.gear}
            onChange={(gear) => set({ gear })}
            hover={t("arenaLeg.gearTip")}
            detail={!classic && s.gear ? t("arenaLeg.gearTag") : undefined}
          />
        </Block>

        <Block heading={t("arenaLeg.how")}>
          {/* Each team's way is on its row above: Classic's and Tag Team's. */}
          {!classic && (
            <Typography variant="hint">
              {hoverMarks(
                t("arenaLeg.tagWaysLead", {
                  quick: t(WAY_WORD.quick),
                  best: t(WAY_WORD[pvpWay("best")]),
                }),
              )}
            </Typography>
          )}
          <MaxMinutesField
            value={s.maxMinutes}
            match={!classic}
            onChange={(maxMinutes) => set({ maxMinutes })}
          />
        </Block>

        <Block heading={t("arenaLeg.newList")}>
          <SettingSwitch
            on={s.newList.free}
            onChange={(free) => set({ newList: { ...s.newList, free } })}
            label={t("arenaLeg.listFree")}
          />
          <SettingSwitch
            on={s.newList.early}
            onChange={(early) => set({ newList: { ...s.newList, early } })}
            label={t("arenaLeg.listEarly")}
          />
          <SettingSwitch
            on={s.newList.buy}
            onChange={(buy) => set({ newList: { ...s.newList, buy } })}
            label={t("arenaLeg.listBuy")}
          />
          {s.newList.buy && gemsField}
          <Typography variant="hint">{t("arenaLeg.newListLead")}</Typography>
        </Block>

        <RefillBlock
          refill={s.refill}
          withinHours={s.refillWithinHours}
          heldDetail={t(classic ? "arenaLeg.tokensHeldDetail" : "arenaLeg.tokensHeldDetailTag")}
          onChange={set}
          withinTip={classic ? undefined : t("arenaLeg.refillWithinTipSession")}
          minSession={
            classic
              ? undefined
              : {
                  value: s.minSessionMinutes,
                  tip: t("arenaLeg.minSessionTipTag"),
                  onChange: (minSessionMinutes) => set({ minSessionMinutes }),
                }
          }
        >
          {s.refill === "buy" && !s.newList.buy && gemsField}
        </RefillBlock>

        <Block heading={t("arenaLeg.afterLoss")}>
          <FieldRow label={t(classic ? "arenaLeg.retries" : "arenaLeg.retriesTag")}>
            <NumberField
              min={0}
              value={s.retries}
              onChange={(raw) => set({ retries: intOr(raw, 0) })}
            />
          </FieldRow>
          {s.retries > 0 && (
            <Choice
              value={s.retryWith}
              onChange={(retryWith) => set({ retryWith })}
              options={[
                {
                  value: "next",
                  label: t(classic ? "arenaLeg.retryNext" : "arenaLeg.retryNextTag"),
                },
                {
                  value: "same",
                  label: t(classic ? "arenaLeg.retrySame" : "arenaLeg.retrySameTag"),
                },
              ]}
            />
          )}
          <Typography variant="hint">{t("arenaLeg.retryCost")}</Typography>
        </Block>
      </CardGrid>
    </LegDialog>
  );
}

/** What a step does with the gear its battles drop (`NEW_GEAR_STEPS`): the
 *  farm's settings, off until switched on. */
export function NewGearFields(props: {
  accountId: string | null | undefined;
  value: FarmRun["gear"] | undefined;
  onChange: (gear: FarmRun["gear"]) => void;
}) {
  const t = useT();
  const none = useNoSellfile(props.accountId);
  return (
    <>
      <Typography variant="hint">
        {hoverMarks(t("routine.newGearLead", { guard: t("settings.gearGuardTeams") }))}
      </Typography>
      <GearFields none={none} gear={props.value ?? NEW_GEAR_OFF} onChange={props.onChange} />
    </>
  );
}

export function TeamLegDialog(props: {
  open: boolean;
  step: TeamStep;
  data: AccountData | null;
  heroOf: HeroOf;
  onSave: (step: TeamStep) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [s, setS] = useState(props.step);
  const [teamAt, setTeamAt] = useState<HTMLElement | null>(null);
  const teamIds = (props.data ? orderedTeamIds(props.data.teams) : []).filter((id) => {
    const team = props.data!.teams.teams[id];
    return team && !team.unnamed && team.battle.place;
  });
  const picked = teamIds.includes(s.teamId) ? props.data!.teams.teams[s.teamId]! : null;
  const champById = champIndex(props.data?.champions ?? []);
  const champOf = (id: number) => champRowOf(id, champById, props.heroOf);
  const teamFaces = useTeamFaces();
  // How it fights is the LEG's: the ways the team's
  // place offers, the plan-driven ones dead without a plan.
  const battle = props.data?.teams.teams[s.teamId]?.battle ?? null;
  const offered = placeWays(battle?.place ?? null);
  const hasPlan = (battle?.plan.length ?? 0) > 0;
  const cost = usePlaceCost(
    battle?.place ? { place: battle.place, switches: switchesOf(s.how, battle) } : null,
    false,
    // Picking another team keeps the rows until its own price is read.
    oneSubject,
  );
  const usesEnergy = [...(cost?.first ?? []), ...(cost?.spent ?? [])].some(
    (x) => x.resource === ENERGY_KEY,
  );
  const raidHere = placeSwitches(battle?.place ?? null).superRaid;
  return (
    <LegDialog
      open={props.open}
      onClose={props.onClose}
      size="form"
      heading={t("routine.teamLegTitle")}
      action={{ label: t("arenaLeg.save"), onClick: () => props.onSave(s) }}
    >
      <Stack spacing={CONTROLS.gap.toolbar}>
        <FieldRow label={t("routine.teamLabel")}>
          <TeamButton
            label={t("routine.teamLabel")}
            none={t("keyLeg.noTeam")}
            // The faces the team list draws for it (`useTeamFaces`), so a
            // face's hover reads the same before and after the pick.
            team={picked && { name: picked.name, ...teamFaces(picked, champOf) }}
            onOpen={setTeamAt}
          />
          {teamAt && props.data && (
            <TeamPickMenu
              anchorEl={teamAt}
              onClose={() => setTeamAt(null)}
              teams={props.data.teams}
              champOf={champOf}
              ids={teamIds}
              teamId={picked ? s.teamId : null}
              onPick={(teamId) => {
                // A way the new team's place does not offer becomes its default.
                const next = props.data?.teams.teams[teamId]?.battle;
                const keep = next != null && placeWays(next.place)[s.how.way];
                setS({
                  ...s,
                  teamId,
                  how: keep || !next ? s.how : { ...s.how, ...defaultPick(next) },
                });
              }}
            />
          )}
        </FieldRow>
        <FieldRow label={t("routine.timesLabel")}>
          <NumberField
            min={0}
            value={s.times}
            unit={t("routine.timesUnit")}
            disabled={usesEnergy && s.times === 0}
            onChange={(raw) => setS({ ...s, times: intOr(raw, 1) })}
          />
        </FieldRow>
        {/* A place that costs energy plays until a battle costs more than
            is held: the run's own price check before
            each try (`outOf`), never a flask, gem or pack. */}
        {usesEnergy && (
          <SettingSwitch
            on={s.times === 0}
            onChange={(on) => setS({ ...s, times: on ? 0 : 1 })}
            label={t("routine.untilNoEnergy")}
            detail={t("routine.untilNoEnergyDetail")}
          />
        )}
        <FieldRow label={t("routine.stopAfterMisses")}>
          <NumberField
            min={0}
            value={s.stopAfterMisses}
            unit={t("routine.missesUnit")}
            onChange={(raw) => setS({ ...s, stopAfterMisses: intOr(raw, 0) })}
          />
        </FieldRow>
        <GearFlag on={s.gear} onChange={(gear) => setS({ ...s, gear })} />
        <MaxMinutesField
          value={s.maxMinutes}
          onChange={(maxMinutes) => setS({ ...s, maxMinutes })}
        />
        <Stack spacing={CONTROLS.gap.toolbar}>
          <SectionTitle>{t("teamFight.title")}</SectionTitle>
          <Choice
            value={s.how.way}
            onChange={(way) => setS({ ...s, how: { ...s.how, way } })}
            // Pre-play is a setting of its own beside the way.
            options={FIGHT_WAYS.filter((w) => offered[w]).map((w) => ({
              value: w,
              label: t(`teamFight.${w}`),
              detail: t(`teamFight.${w}Cost`),
              dead: wayNeedsPlan(w) && !hasPlan ? t("teamFight.autoLocked") : undefined,
            }))}
          />
          <PrePlayRow
            value={s.how.prePlay}
            onChange={(prePlay) => setS({ ...s, how: { ...s.how, prePlay } })}
            way={battle ? (wayNeedsPlan(s.how.way) && !hasPlan ? "auto" : s.how.way) : null}
            place={battle?.place}
            search={hasPlan && battle ? battle.search : null}
          />
          {/* Dead, never hidden, where the team's place has no Super Raid
              (ui-rules); a step saved on keeps the setting for its next team. */}
          <SettingSwitch
            on={raidHere && s.how.superRaid}
            disabled={!raidHere}
            detail={raidHere ? undefined : t("routine.superRaidNone")}
            hover={t("routine.superRaidTip")}
            onChange={(superRaid) => setS({ ...s, how: { ...s.how, superRaid } })}
            label={t("teamFight.superRaid")}
          />
        </Stack>
        <Stack spacing={CONTROLS.gap.toolbar}>
          <SectionTitle>{t("routine.newGearTitle")}</SectionTitle>
          <NewGearFields
            accountId={props.data?.accountId}
            value={s.newGear}
            onChange={(newGear) => setS({ ...s, newGear })}
          />
        </Stack>
      </Stack>
    </LegDialog>
  );
}

/** THE TEAM BUTTON every routine dialog picks a team with.
 *  Short of room, the name gives way first (ellipsed, whole on
 *  hover), then the faces overlap and end in a "+N" (`FitFaceStrip`); the
 *  arrow always keeps its edge. */
export function TeamButton(props: {
  label: string;
  team: {
    name: string;
    champs: ComponentProps<typeof FitFaceStrip>["champs"];
    /** What each face is (`FaceStrip`'s); absent = our champions as they
     *  stand now, or with `sourceOf`'s gear below. */
    sourceOf?: ComponentProps<typeof FitFaceStrip>["sourceOf"];
  } | null;
  /** What the button says while no team is picked. */
  none: string;
  disabled?: boolean;
  /** One width on every row of a list (a crypt's team), so what stands
   *  after it lines up down the list: a team of six beside a name. */
  column?: boolean;
  /** What each face is where the team does not say (`FaceStrip`'s): the
   *  team's saved gear where the step equips it. Absent = our champions as
   *  they stand now. */
  sourceOf?: ComponentProps<typeof FitFaceStrip>["sourceOf"];
  onOpen: (at: HTMLElement) => void;
}) {
  return (
    <Button
      aria-label={props.label}
      disabled={props.disabled}
      endIcon={<ArrowDropDownRounded />}
      onClick={(e) => props.onOpen(e.currentTarget)}
      sx={{
        // As wide as the team needs — every face apart, the whole name —
        // and narrower only when its row is short of room, never below a
        // wide field (fixed, it squeezed a team
        // into a corner of an empty dialog).
        flex: "0 1 auto",
        maxWidth: "100%",
        minWidth: CONTROLS.fieldW.xwide,
        ...(props.column && { width: CONTROLS.battleRail }),
        height: CONTROLS.champPickerHeight,
        justifyContent: "flex-start",
        gap: CONTROLS.gap.toolbar,
        "& > .MuiButton-endIcon": { ml: "auto" },
      }}
    >
      {props.team ? (
        <>
          {/* The faces' room is the team's own (up to six, apart), and
              the NAME gives way first, down to its floor; only then do
              the faces overlap. */}
          <Box
            sx={{
              // A WIDTH, not only a basis: the button sizes itself by its
              // content, and a strip measured overlapped stayed overlapped
              // in a dialog with room to spare.
              width: CONTROLS.faceStripW(props.team.champs.length),
              flex: "0 1 auto",
              minWidth: CONTROLS.faceStripW(1),
            }}
          >
            <FitFaceStrip
              champs={props.team.champs}
              sourceOf={props.team.sourceOf ?? props.sourceOf ?? ownSourceOf()}
            />
          </Box>
          <TruncatedText
            variant="label"
            sx={{
              flex: `0 ${CONTROLS.pickRow.faceShrink} auto`,
              minWidth: CONTROLS.pickRow.nameFloor,
              textAlign: "left",
            }}
            text={props.team.name}
          />
        </>
      ) : (
        props.none
      )}
    </Button>
  );
}

/** Each way's name wherever a leg offers it: one word per way. */
export const WAY_WORD = {
  quick: "arenaLeg.howQuick",
  auto: "arenaLeg.howAuto",
  best: "teamFight.best",
  plan: "arenaLeg.howPlan",
  background: "keyLeg.howBackground",
} as const satisfies Record<ArenaTeamWay | LegHow, I18nKey>;

/** `RowWay`'s options for `ways`, in that order; "plan" is the one the
 *  battle plan drives. */
export const wayOptions = <W extends keyof typeof WAY_WORD>(t: TranslateFn, ways: readonly W[]) =>
  ways.map((value) => ({ value, label: t(WAY_WORD[value]), plan: value === "plan" }));

/**
 * HOW ONE ROW FIGHTS: the leg's ways as a value on
 * the team's own row, never one for the whole leg. Battle plan only where
 * the row has one: ours, or — for a team saved in the game — the plan of
 * ours with the same champions, named in its hover. A row left on a plan
 * that is gone plays on auto, and a fixed-width ▲ says so until the row's
 * way is picked again; the row wraps rather than overflowing.
 */
export function RowWay<W extends string>(props: {
  team: Pick<SavedTeam, "id" | "heroIds">;
  data: AccountData | null;
  value: W;
  onChange: (way: W) => void;
  /** The leg's ways, in order; `plan` marks the one the battle plan drives. */
  options: { value: W; label: string; plan?: boolean }[];
  disabled?: boolean;
  /** Dead, and why: said in each segment's hover (a team not ticked). */
  dead?: string;
  /** A drop-down rather than segments: for a row that already holds a
   *  line's worth of fields (a Faction Wars crypt). */
  compact?: boolean;
}) {
  const t = useT();
  const source = planSourceOf(props.data?.teams, props.team);
  const noPlan = (o: { plan?: boolean }) => o.plan === true && !source;
  // A dead row says only why it is dead: no "plan lost" mark on it.
  const lost =
    props.dead == null && !source && props.options.some((o) => o.plan && o.value === props.value);
  // Never the one that gives room: a squeezed way wrapped its segments
  // onto two lines.
  return (
    <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.wrap, flex: "none" }}>
      <Box sx={{ width: CONTROLS.statusMark, flex: "none" }}>
        {lost && (
          <StatusMark
            icon={<WarningAmberRounded />}
            label={t("keyLeg.planLost")}
            detail={t("keyLeg.planLostDetail")}
            color="warning"
          />
        )}
      </Box>
      {props.compact ? (
        <TextField
          select
          fullWidth={false}
          disabled={props.disabled || props.dead != null}
          value={props.value}
          onChange={(e) => props.onChange(e.target.value as W)}
          sx={{ width: CONTROLS.fieldW.name }}
          slotProps={{ htmlInput: { "aria-label": t("arenaLeg.how") } }}
        >
          {props.options.map((o) => (
            <MenuItem key={o.value} value={o.value} disabled={noPlan(o)}>
              {o.label}
            </MenuItem>
          ))}
        </TextField>
      ) : (
        <ValueRow
          bare
          label={t("arenaLeg.how")}
          // A dead row presses nothing: a lit segment read as a team that
          // plays.
          value={props.dead == null ? props.value : null}
          onChange={props.onChange}
          options={props.options.map((o) => ({
            value: o.value,
            label: o.label,
            disabled: props.disabled || props.dead != null || noPlan(o),
            hover:
              props.dead ??
              (!o.plan
                ? undefined
                : !source
                  ? t("keyLeg.planNone")
                  : isAppTeam(props.team.id)
                    ? undefined
                    : nameMarks(t("keyLeg.planFromOurs", { team: markName(source.name) }))),
          }))}
        />
      )}
    </Stack>
  );
}

// A LIVE ARENA TEAM'S PICKS AND BANS (merged into one
// card): beside its members — the pick order — the team holds its
// draft calls (IF … THEN pick, ban or lead), its ban
// order (any champion of the game, owned or not) and its leader order. Each
// phase checks its own calls first; when none fires, its order decides. The
// Live Arena leg plays them (src/liveArenaRun.ts); this is where they are
// edited.
//
// A call is a row like a Skill priorities row: dragged by its grip between the
// others, one menu (right-click, ⋯, the Menu key) with the app clipboard, and
// the keys Alt+↑/↓, Delete, Ctrl+C/X/V on the focused row. Every champion
// slot of a call is a LIST, the skill priorities' own (`ChampOrderChips`). A
// champion of the Field or the Pool dropped on a line, a THEN, the ban or the
// leader order joins it (`liveWithChamp`; the drag is the Team tab's own,
// src/teamFace.tsx).

import { SourceHeading } from "./draftMarks";
import { savedOfTeam } from "./champFacesContext";
import { metSourceOf, ownSourceOf, type FaceSource } from "./faceCard";
import { Fragment, useState, type ReactNode } from "react";
import { useDndContext, useDroppable } from "@dnd-kit/core";
import AddRounded from "@mui/icons-material/AddRounded";
import CloseRounded from "@mui/icons-material/CloseRounded";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Checkbox from "@mui/material/Checkbox";
import FormControlLabel from "@mui/material/FormControlLabel";
import IconButton from "@mui/material/IconButton";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import type { HeroRow } from "./api";
import { CatalogueDialog } from "./catalogueDialog";
import { AuraClauseText, AuraStrengthText, useHeroAuras } from "./champIdentity";
import { DragGrip, DropGap, REVEALS_ON_ROW } from "./choiceChip";
import { clipPut, clipTake, useClipKind } from "./clipboard";
import {
  Card,
  FRAMED,
  GroupLabel,
  InfoTip,
  hoverMarks,
  IconLabel,
  KeyOrder,
  Explainer,
  MenuRow,
  moveRows,
  MoreButton,
  NumberField,
  RowMenu,
  ValueRow,
  isMenuKey,
  menuUnder,
  rowMenuProps,
  useEditLock,
  type MenuAt,
} from "./components";
import { baseTypeId } from "./heroKind";
import { useT, type I18nKey } from "./i18n";
import { liveAuraBeats, liveAuraClauses, liveLeaderOrder } from "./keyLegs";
import { uid } from "./model";
import { ChampTableDialog } from "./optimizer/champTable";
import { ChampOrderChips, type NamedCast } from "./namedChampPick";
import {
  auraClausesOf,
  stageEnemyRow,
  type AuraClause,
  type Team,
  rosterRowOf,
  type UiChampion,
} from "./optimizer/model";
import {
  draftSide,
  liveMoveCall,
  newDraftCall,
  newLiveLine,
  withPicked,
  withRef,
  type DraftAct,
  type ChampRef,
  type DraftCall,
  type LiveDraft,
  type LiveDropAt,
  type LiveLine,
  type LiveLineKind,
} from "./plans";
import { useAccount } from "./optimizer/useAccount";
import { FaceStrip, factionLabel } from "./rosterPicker";
import { CONTROLS, ROW_REVEAL_CLASS } from "./theme";
import { MenuIcon } from "./menuIcons";

const LINE_KINDS: readonly LiveLineKind[] = [
  "theyPicked",
  "wePicked",
  "theyBanned",
  "weFirst",
  "theirPoints",
  "pickNo",
];
const KIND_LABEL: Record<LiveLineKind, I18nKey> = {
  theyPicked: "liveDraft.theyPicked",
  wePicked: "liveDraft.wePicked",
  theyBanned: "liveDraft.theyBanned",
  weFirst: "liveDraft.weFirst",
  theirPoints: "liveDraft.theirPoints",
  pickNo: "liveDraft.pickNo",
};
const ACTS: readonly DraftAct[] = ["pick", "ban", "lead"];

/** What a call's grip carries — the Team tab's drag reads it. */
export type DraftCallDrag = { kind: "draftCall"; id: string; n: number };
/** Where a call lands: before the one at `index`. */
export type LiveGapDrop = { zone: "liveGap"; index: number };

/** Which list the champion dialog adds to: a call's line, or its THEN
 *  (`line` null). */
type Picking = { callId: string; line: number | null } | null;

export function LiveDraftCards(props: {
  team: Team;
  /** Whom a call's lists can name of ours: the team's members. */
  cast?: NamedCast;
  champById: ReadonlyMap<number, UiChampion>;
  heroOf: (typeId: number) => HeroRow | undefined;
  onChange: (live: LiveDraft) => void;
}) {
  const t = useT();
  // A locked team's draft reads as the Skill priorities board does: every
  // control where it stands, dead, its hover saying why (`EditLock`).
  const lock = useEditLock();
  const live = props.team.battle.live;
  const set = (p: Partial<LiveDraft>) => props.onChange({ ...live, ...p });
  const [pickingBans, setPickingBans] = useState(false);
  const [picking, setPicking] = useState<Picking>(null);
  // The gaps between calls open while one of them is dragged, as the
  // Skill priorities board's do.
  const movingCall = useDndContext().active?.data.current?.kind === "draftCall";
  // A face for any champion type, owned or not. A type one of the team's
  // members is drawn as THAT member — her copy, so her face carries her card
  // and her menu; a Live Arena team fields one of a kind.
  const memberOfType = new Map<number, UiChampion>();
  for (const h of props.team.order) {
    const c = props.champById.get(h);
    if (c && !memberOfType.has(baseTypeId(c.typeId))) memberOfType.set(baseTypeId(c.typeId), c);
  }
  // The Members card's own hover on every face of ours:
  // her card with this team's saved gear beside what she wears.
  const savedOf = savedOfTeam(props.team);
  const ownSource = ownSourceOf(savedOf);
  // Theirs hover with what we met them wearing in Live Arena — Live Arena
  // battles only; never met, her kind alone (`docs/face-cards.md`).
  const metLive = (typeId: number) => metSourceOf("theirs", { arena: "live" })({ typeId });
  // A face of THEIRS (the ban order): never one of our members, even of a
  // kind we field — a ban names their champion.
  const enemyFace = (typeId: number) => (
    <FaceStrip
      champs={[stageEnemyRow({ heroTypeId: typeId, level: 0, grade: 0 }, props.heroOf(typeId))]}
      count={1}
      sourceOf={() => metLive(typeId)}
      // Theirs: no champion menu (a type, not a copy of ours).
      menu={false}
    />
  );
  /** A draft call's chip: ours, that member's card with this team's saved
   *  gear, as on her face; theirs, what we met them wearing. */
  const sourceOf = (c: ChampRef, side: "ally" | "enemy"): FaceSource => {
    if (side === "enemy") return metLive(c.type_id);
    const own = memberOfType.get(baseTypeId(c.type_id));
    return ownSource(own ?? { typeId: c.type_id });
  };
  // An empty order keeps a face's height, so the first face moves nothing.
  const emptyOrder = (text: string) => (
    <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.wrap }}>
      <FaceStrip champs={[]} reserve={1} sourceOf={() => ({ k: "noCard", why: "seat" })} />
      {text}
    </Stack>
  );
  // The members as champion types, in pick order, each once.
  const memberTypes = [
    ...new Set(
      props.team.order.flatMap((h) => {
        const ty = props.champById.get(h)?.typeId;
        return ty == null ? [] : [baseTypeId(ty)];
      }),
    ),
  ];
  // The members as COPIES: two copies of one champion
  // can differ in blessing, relic and masteries, so the leader order names
  // the copy. Each one's aura as it works in Live Arena, read from her OWN
  // type id (an ascension can bring the aura; the base form may have none);
  // a leader whose aura is stronger than one before them in the order is
  // marked, so the order reads as one to change.
  const members = props.team.order.filter((h) => props.champById.has(h));
  const sheets = useHeroAuras([...new Set(members.map((h) => props.champById.get(h)!.typeId))]);
  const auraOf = (h: number) =>
    liveAuraClauses(auraClausesOf(sheets.get(props.champById.get(h)?.typeId ?? -1)));
  // There is always an order: the leaders named, then
  // the default the leg would fill in (`liveLeaderOrder`), then every other
  // member. Dragging one names them all.
  const leaders = [...new Set([...liveLeaderOrder(members, live.leaderIds, auraOf), ...members])];
  const stronger = new Set(
    leaders.filter((h, i) =>
      leaders.slice(0, i).some((before) => liveAuraBeats(auraOf(h), auraOf(before))),
    ),
  );
  const putCall = (a: DraftCall) => set({ calls: live.calls.map((x) => (x.id === a.id ? a : x)) });
  const insertAt = (i: number, a: DraftCall) =>
    set({ calls: [...live.calls.slice(0, i), a, ...live.calls.slice(i)] });
  // The list the dialog adds to, and what it is about: a line's kind or
  // the THEN's act.
  const pickCall = picking && live.calls.find((c) => c.id === picking.callId);
  const pickLine = pickCall && picking.line != null ? pickCall.lines[picking.line] : null;
  const pickList: ChampRef[] | null = !pickCall
    ? null
    : picking?.line == null
      ? pickCall.champs
      : pickLine && "champs" in pickLine
        ? pickLine.champs
        : null;
  const pickAbout = picking?.line == null ? pickCall?.then : pickLine?.k;
  /** The list the dialog was opened for, as it now reads. */
  const putList = (champs: ChampRef[]) => {
    if (!pickCall || !picking) return;
    const k = picking.line;
    putCall(
      k == null
        ? { ...pickCall, champs }
        : {
            ...pickCall,
            lines: pickCall.lines.map((l, j) => (j === k && "champs" in l ? { ...l, champs } : l)),
          },
    );
  };

  return (
    <Card
      title={t("liveDraft.title")}
      tip={t("liveDraft.titleTip", {
        calls: t("liveDraft.calls"),
        bans: t("liveDraft.bans"),
        leaders: t("liveDraft.leaders"),
        pickOrder: t("liveRoles.pickOrder"),
        members: t("liveRoles.members"),
      })}
    >
      <GroupLabel>
        <SourceHeading source="call">{t("liveDraft.calls")}</SourceHeading>
      </GroupLabel>
      <Typography variant="hint">
        {hoverMarks(
          t("liveDraft.callsLead", {
            pickOrder: t("liveRoles.pickOrder"),
            members: t("liveRoles.members"),
          }),
        )}
      </Typography>
      <Stack spacing={CONTROLS.gap.toolbar}>
        {live.calls.map((a, i) => (
          <Box key={a.id}>
            {movingCall && (
              <DropGap
                id={`liveGap:${i}`}
                data={{ zone: "liveGap", index: i } satisfies LiveGapDrop}
              />
            )}
            <CallRow
              call={a}
              index={i}
              count={live.calls.length}
              cast={props.cast}
              sourceOf={sourceOf}
              onChange={putCall}
              onMove={(to) => props.onChange(liveMoveCall(live, a.id, to))}
              onInsert={(at, x) => insertAt(at, x)}
              onRemove={() => set({ calls: live.calls.filter((x) => x.id !== a.id) })}
              onPick={(line) => setPicking({ callId: a.id, line })}
            />
          </Box>
        ))}
        {movingCall && (
          <DropGap
            id="liveGap:end"
            data={{ zone: "liveGap", index: live.calls.length } satisfies LiveGapDrop}
          />
        )}
      </Stack>
      <Explainer wrap tip={lock}>
        <Button
          startIcon={<AddRounded />}
          disabled={lock != null}
          sx={{ alignSelf: "flex-start" }}
          onClick={() => insertAt(live.calls.length, newDraftCall(uid()))}
        >
          {t("liveDraft.addCall")}
        </Button>
      </Explainer>

      {/* Every group reads the same way: label, lead, content, then its
          add button under the content at the left. */}
      <GroupLabel>
        <SourceHeading source="ban">{t("liveDraft.bans")}</SourceHeading>
        <InfoTip tip={t("liveDraft.bansTip")} />
      </GroupLabel>
      <ChampDrop at={{ zone: "liveBans" }}>
        <KeyOrder
          value={live.bans.map((b) => b.type_id)}
          options={live.bans.map((b) => b.type_id)}
          hideSpent
          bare
          binLabel={t("keyOrder.dropOut")}
          label={enemyFace}
          empty={emptyOrder(t("liveDraft.bansEmpty"))}
          onChange={(types) =>
            set({ bans: types.flatMap((ty) => live.bans.find((b) => b.type_id === ty) ?? []) })
          }
        />
      </ChampDrop>
      <Explainer wrap tip={lock}>
        <Button
          startIcon={<AddRounded />}
          disabled={lock != null}
          sx={{ alignSelf: "flex-start" }}
          onClick={() => setPickingBans(true)}
        >
          {t("liveDraft.banChamps")}
        </Button>
      </Explainer>

      <GroupLabel>
        <SourceHeading source="lead">{t("liveDraft.leaders")}</SourceHeading>
        <InfoTip tip={t("liveDraft.leadersTip")} />
      </GroupLabel>
      <ChampDrop at={{ zone: "liveLeaders" }}>
        <KeyOrder
          value={leaders}
          options={members}
          fixed
          bare
          label={(h) => (
            <Stack sx={{ alignItems: "center" }}>
              <FaceStrip
                champs={[rosterRowOf(props.champById.get(h)!, props.heroOf)]}
                count={1}
                sourceOf={ownSource}
              />
              <LeaderAura clauses={auraOf(h)} stronger={stronger.has(h)} />
            </Stack>
          )}
          empty={emptyOrder(t("liveDraft.leadersEmpty"))}
          onChange={(leaderIds) => set({ leaderIds })}
        />
      </ChampDrop>

      {pickingBans && (
        <CatalogueDialog
          heading={t("liveDraft.bans")}
          mode="select"
          initial={live.bans.map((b) => b.type_id)}
          applyLabel={t("liveDraft.banApply")}
          whose={{ side: "theirs", arena: "live" }}
          onDone={(picked) => {
            set({ bans: withPicked(live.bans, picked) });
            setPickingBans(false);
          }}
          onClose={() => setPickingBans(false)}
        />
      )}
      {/* A THEN that picks or leads names one of the team's members; every
          other list any champion of the game, ours opening on the team. A
          list takes several at once: kept ones keep their place, new ones
          join the end. */}
      {pickList &&
        (pickAbout === "pick" || pickAbout === "lead" ? (
          <MemberDialog
            team={props.team}
            onPick={(typeId, name) => {
              putList(withRef(pickList, { type_id: baseTypeId(typeId), name }));
              setPicking(null);
            }}
            onClose={() => setPicking(null)}
          />
        ) : (
          <CatalogueDialog
            heading={t("liveDraft.pickChampions")}
            mode="select"
            initial={pickList.map((c) => c.type_id)}
            applyLabel={t("liveDraft.pickApply")}
            whose={
              pickAbout && draftSide(pickAbout) === "ally"
                ? { side: "ours", team: props.team }
                : { side: "theirs", arena: "live" }
            }
            scopes={
              pickAbout && draftSide(pickAbout) === "ally"
                ? [{ key: "team", label: t("liveDraft.teamScope"), ids: memberTypes }]
                : undefined
            }
            onDone={(picked) => {
              putList(withPicked(pickList, picked));
              setPicking(null);
            }}
            onClose={() => setPicking(null)}
          />
        ))}
    </Card>
  );
}

/** A place a champion of the Field or the Pool can be dropped on: lit while
 *  one is dragged, ringed while she is over it. */
function ChampDrop(props: { at: LiveDropAt; children: ReactNode; inline?: boolean }) {
  const id = `live:${props.at.zone}:${"callId" in props.at ? props.at.callId : ""}:${"line" in props.at ? props.at.line : ""}`;
  const { setNodeRef, isOver } = useDroppable({ id, data: props.at });
  const { active } = useDndContext();
  const member = active?.data.current?.kind === "member";
  return (
    <Box
      ref={setNodeRef}
      sx={{
        display: props.inline ? "inline-flex" : "block",
        minWidth: 0,
        borderRadius: CONTROLS.badgeRadius,
        // An outline takes no room: lighting a target moves nothing.
        ...(member && { outline: 1, outlineColor: "divider", outlineStyle: "dashed" }),
        ...(member &&
          isOver && { outline: 1, outlineColor: "primary.main", outlineStyle: "solid" }),
      }}
    >
      {props.children}
    </Box>
  );
}

/** A leader's aura under their face: only what works in Live Arena, in the
 *  stat's colour as on the champion card. One line, held empty where there is
 *  none, so every face of the order stands at one height; a mark is an
 *  outline, which takes no room. */
function LeaderAura(props: { clauses: AuraClause[]; stronger: boolean }) {
  const t = useT();
  const line = (
    <Typography
      variant="tint"
      component="div"
      sx={{
        px: CONTROLS.pad.tight,
        borderRadius: CONTROLS.badgeRadius,
        ...(props.stronger && { outline: 1, outlineColor: "warning.main", outlineStyle: "dashed" }),
      }}
    >
      {/* A no-break space holds the line where there is no aura. */}
      {props.clauses.length === 0 && " "}
      {props.clauses.map((c, i) => (
        <Fragment key={i}>
          {i > 0 && " "}
          <AuraStrengthText clause={c} />
        </Fragment>
      ))}
    </Typography>
  );
  if (!props.clauses.length) return line;
  return (
    <IconLabel
      label={t("liveDraft.leaderAura")}
      detail={
        <>
          {props.clauses.map((c, i) => (
            <Typography key={i} variant="tint" component="div">
              <AuraClauseText clause={c} factionName={factionLabel} />
            </Typography>
          ))}
          {props.stronger && (
            <Typography variant="hint">{t("liveDraft.leaderStronger")}</Typography>
          )}
        </>
      }
    >
      {line}
    </IconLabel>
  );
}

/** The team's members in the one champion dialog: whom THEN picks or leads. */
function MemberDialog(props: {
  team: Team;
  onPick: (typeId: number, name: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  const { data, heroOf, saveTags } = useAccount();
  if (!data) return null;
  const members = data.champions.filter((c) => props.team.order.includes(c.id));
  return (
    <ChampTableDialog
      data={{ ...data, champions: members }}
      heroOf={heroOf}
      selectedId={null}
      onSaveTags={saveTags}
      title={t("liveDraft.pickMember")}
      mode="pick"
      pickOnClick
      onPick={(c) => props.onPick(c.typeId, heroOf(c.typeId)?.name ?? "")}
      onClose={props.onClose}
    />
  );
}

/** One draft call: IF its lines (all, or any) THEN, in its phase, pick, ban
 *  or lead the first of its champions that can be. */
function CallRow(props: {
  call: DraftCall;
  index: number;
  count: number;
  cast?: NamedCast;
  /** What a champion a chip names IS, on the chip's side. */
  sourceOf: (c: ChampRef, side: "ally" | "enemy") => FaceSource;
  onChange: (a: DraftCall) => void;
  onMove: (to: number) => void;
  onInsert: (at: number, a: DraftCall) => void;
  onRemove: () => void;
  /** Opens the champion dialog for a line's list, or the THEN's (null). */
  onPick: (line: number | null) => void;
}) {
  // Re-renders on a store's tick, then reads that store directly: the
  // React Compiler would cache the read (stale paste, hold, Drive label).
  "use no memo";
  const t = useT();
  const a = props.call;
  const i = props.index;
  const lock = useEditLock();
  const locked = lock != null;
  const [menuAt, setMenuAt] = useState<MenuAt | null>(null);
  const clipKind = useClipKind();
  const put = (p: Partial<DraftCall>) => props.onChange({ ...a, ...p });
  const putLine = (k: number, l: LiveLine) =>
    put({ lines: a.lines.map((x, j) => (j === k ? l : x)) });
  const title = t("liveDraft.callTitle", { n: i + 1 });
  const copy = () => clipPut({ kind: "draftCall", call: a });
  const cut = () => {
    copy();
    props.onRemove();
  };
  /** The clipboard's call, landing at `at`; false when it holds none. */
  const paste = (at: number) => {
    const item = clipTake();
    if (item?.kind !== "draftCall") return false;
    props.onInsert(at, item.call);
    return true;
  };
  const move = (dir: -1 | 1) => {
    const to = i + dir;
    if (to < 0 || to >= props.count) return;
    props.onMove(dir < 0 ? to : to + 1);
  };
  const onKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    // The row's own keys, only while the row itself has the focus — a field
    // inside it keeps its keys.
    if (e.target !== e.currentTarget) return;
    if (isMenuKey(e)) return setMenuAt(menuUnder(e.currentTarget));
    const ctrl = e.ctrlKey || e.metaKey;
    const done = () => e.preventDefault();
    // Copy only reads, as the menu's Copy does: it works on a locked team.
    if (ctrl && e.key.toLowerCase() === "c") return (done(), copy());
    if (locked) return;
    if (e.altKey && e.key === "ArrowUp") return (done(), move(-1));
    if (e.altKey && e.key === "ArrowDown") return (done(), move(1));
    if (e.key === "Delete") return (done(), props.onRemove());
    if (ctrl && e.key.toLowerCase() === "x") return (done(), cut());
    if (ctrl && e.key.toLowerCase() === "v") return paste(i + 1) && done();
  };
  return (
    <Box
      {...rowMenuProps(title, setMenuAt)}
      tabIndex={0}
      onKeyDown={onKeyDown}
      sx={{
        ...FRAMED,
        ...REVEALS_ON_ROW,
        p: CONTROLS.pad.box,
        display: "flex",
        gap: CONTROLS.gap.toolbar,
        alignItems: "flex-start",
        "&:focus-visible": {
          outline: `${CONTROLS.plans.insert}px solid`,
          outlineColor: "primary.main",
        },
      }}
    >
      <Box sx={{ pt: CONTROLS.pad.tight }}>
        <DragGrip
          id={`draftCall:${a.id}`}
          data={{ kind: "draftCall", id: a.id, n: i + 1 } satisfies DraftCallDrag}
          label={t("liveDraft.dragCall")}
          number={i + 1}
        />
      </Box>
      <Stack spacing={CONTROLS.gap.wrap} sx={{ flex: 1, minWidth: 0 }}>
        {a.lines.length > 1 && (
          <ValueRow
            label={t("liveDraft.joined")}
            value={a.op}
            onChange={(op) => put({ op })}
            options={[
              { value: "and", label: t("liveDraft.all") },
              { value: "or", label: t("liveDraft.any") },
            ]}
          />
        )}
        {a.lines.map((l, k) => (
          <Stack
            key={k}
            direction="row"
            sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar, flexWrap: "wrap" }}
          >
            <Typography variant="label" sx={{ width: CONTROLS.fieldW.count }}>
              {k === 0 ? t("plan.if") : a.op === "or" ? t("liveDraft.or") : t("liveDraft.and")}
            </Typography>
            <Explainer wrap tip={lock}>
              <TextField
                select
                // Read-only, not disabled: the value reads as it stands.
                slotProps={{ htmlInput: { readOnly: locked } }}
                value={l.k}
                aria-label={t("liveDraft.lineKind")}
                onChange={(e) => putLine(k, newLiveLine(e.target.value as LiveLineKind))}
                sx={{ width: CONTROLS.fieldW.wide }}
              >
                {LINE_KINDS.map((kind) => (
                  <MenuItem key={kind} value={kind}>
                    {t(KIND_LABEL[kind])}
                  </MenuItem>
                ))}
              </TextField>
            </Explainer>
            {/* Every kind fills the same slots — the value's width, then NOT,
                held hidden where the kind has none — so switching the kind
                moves nothing. A champion of the Field or the Pool dropped on
                the slot joins it, whatever the kind. */}
            <ChampDrop at={{ zone: "liveLine", callId: a.id, line: k }} inline>
              <Box sx={{ minWidth: CONTROLS.fieldW.xwide }}>
                <LineValue
                  line={l}
                  cast={props.cast}
                  sourceOf={props.sourceOf}
                  onAdd={() => props.onPick(k)}
                  onChange={(nl) => putLine(k, nl)}
                />
              </Box>
            </ChampDrop>
            <Explainer wrap tip={lock}>
              <FormControlLabel
                sx={{ visibility: "not" in l ? "visible" : "hidden" }}
                control={
                  <Checkbox
                    checked={"not" in l && l.not}
                    disabled={!("not" in l)}
                    slotProps={{ input: { readOnly: locked, "aria-readonly": locked } }}
                    onChange={(e) =>
                      !locked && "not" in l && putLine(k, { ...l, not: e.target.checked })
                    }
                  />
                }
                label={<Typography variant="body">{t("liveDraft.not")}</Typography>}
              />
            </Explainer>
            {a.lines.length > 1 && (
              <IconLabel label={t("liveDraft.removeLine")} detail={lock}>
                <IconButton
                  aria-label={t("liveDraft.removeLine")}
                  disabled={locked}
                  onClick={() => put({ lines: a.lines.filter((_, j) => j !== k) })}
                >
                  <CloseRounded fontSize="small" />
                </IconButton>
              </IconLabel>
            )}
          </Stack>
        ))}
        <Explainer wrap tip={lock}>
          <Button
            startIcon={<AddRounded />}
            disabled={locked}
            sx={{ alignSelf: "flex-start" }}
            onClick={() => put({ lines: [...a.lines, newLiveLine("theyPicked")] })}
          >
            {t("liveDraft.addLine")}
          </Button>
        </Explainer>
        {/* THEN: what the call does in which phase, and to whom — the
            first of the list that can be. Switching between ours and theirs
            empties the list: a pick's champions are no ban's. */}
        <Stack
          direction="row"
          sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar, flexWrap: "wrap" }}
        >
          <Typography variant="label" sx={{ width: CONTROLS.fieldW.count }}>
            {t("plan.lane.then")}
          </Typography>
          <ValueRow
            bare
            label={t("liveDraft.thenDoes")}
            value={a.then}
            onChange={(then) =>
              put({
                then,
                champs: draftSide(then) === draftSide(a.then) ? a.champs : [],
              })
            }
            options={ACTS.map((act) => ({ value: act, label: t(`liveDraft.then.${act}`) }))}
          />
          <ChampDrop at={{ zone: "liveThen", callId: a.id }} inline>
            <Stack
              direction="row"
              sx={{ alignItems: "center", gap: CONTROLS.gap.wrap, flexWrap: "wrap" }}
            >
              <ChampOrderChips
                side={draftSide(a.then)}
                cast={props.cast}
                sourceOf={(c) => props.sourceOf(c, draftSide(a.then))}
                input={null}
                order={a.champs}
                required
                hint={t("liveDraft.orderHintFirst")}
                onAdd={() => props.onPick(null)}
                onChange={(champs) => put({ champs })}
              />
            </Stack>
          </ChampDrop>
        </Stack>
      </Stack>
      <Box className={ROW_REVEAL_CLASS}>
        <MoreButton onOpen={setMenuAt} />
      </Box>
      <RowMenu
        at={menuAt}
        onClose={() => setMenuAt(null)}
        heading={title}
        add={[
          <MenuRow
            key="line"
            icon={<MenuIcon of="addLine" />}
            label={t("liveDraft.addLine")}
            onClick={() => {
              setMenuAt(null);
              put({ lines: [...a.lines, newLiveLine("theyPicked")] });
            }}
          />,
          <MenuRow
            key="call"
            icon={<MenuIcon of="addCall" />}
            label={t("liveDraft.addCallBelow")}
            onClick={() => {
              setMenuAt(null);
              props.onInsert(i + 1, newDraftCall(uid()));
            }}
          />,
        ]}
        arrange={[
          ...moveRows(t, {
            first: i === 0,
            last: i >= props.count - 1,
            keys: true,
            move: (by) => {
              setMenuAt(null);
              move(by);
            },
          }),
        ]}
        clip={{
          cut,
          copy,
          paste:
            clipKind === "draftCall"
              ? { above: () => void paste(i), below: () => void paste(i + 1) }
              : { why: t("liveDraft.pasteNoCall") },
          duplicate: () => props.onInsert(i + 1, { ...structuredClone(a), id: uid() }),
        }}
        del={{ label: t("liveDraft.deleteCall"), run: props.onRemove }}
      />
    </Box>
  );
}

/** What a line asks about: champions (any of them), or a number against a
 *  bound. */
function LineValue(props: {
  line: LiveLine;
  cast?: NamedCast;
  sourceOf: (c: ChampRef, side: "ally" | "enemy") => FaceSource;
  onAdd: () => void;
  onChange: (l: LiveLine) => void;
}) {
  const t = useT();
  const l = props.line;
  switch (l.k) {
    case "theyPicked":
    case "wePicked":
    case "theyBanned":
      return (
        <Stack
          direction="row"
          sx={{ alignItems: "center", gap: CONTROLS.gap.wrap, flexWrap: "wrap" }}
        >
          <ChampOrderChips
            side={draftSide(l.k)}
            cast={props.cast}
            sourceOf={(c) => props.sourceOf(c, draftSide(l.k))}
            input={null}
            order={l.champs}
            required
            // A line's list holds when ANY of them is in it; with NOT, when
            // none is (`liveLineHolds`) — the hover says which.
            hint={t(l.not ? "liveDraft.orderHintNone" : "liveDraft.orderHintAny", {
              not: t("liveDraft.not"),
            })}
            onAdd={props.onAdd}
            onChange={(champs) => props.onChange({ ...l, champs })}
          />
        </Stack>
      );
    case "weFirst":
      return null;
    case "theirPoints":
    case "pickNo": {
      const cmps = l.k === "pickNo" ? (["eq", "gt", "lt"] as const) : (["gt", "lt"] as const);
      return (
        <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.wrap }}>
          <ValueRow
            bare
            label={t("liveDraft.compare")}
            value={l.cmp}
            onChange={(cmp) => props.onChange({ ...l, cmp } as LiveLine)}
            options={cmps.map((c) => ({ value: c, label: t(`liveDraft.cmp.${c}`) }))}
          />
          <NumberField
            min={0}
            value={l.value}
            onChange={(raw) =>
              props.onChange({ ...l, value: Math.max(0, Math.round(Number(raw)) || 0) })
            }
          />
        </Stack>
      );
    }
  }
}

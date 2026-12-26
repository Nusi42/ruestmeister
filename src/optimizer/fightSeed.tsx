// "Plan a past battle…" — seeds a team plan from a fight the archive already
// recorded. The fight side of the archive answers "what happened"; this is
// the one place it answers "do that again", which is how most real teams are
// born: you fought with five champions, it went badly, and the plan you want
// to optimize is exactly that team.
//
// It seeds the members AND the fight's own PLACE (`stageId`). The stage used to be dropped here on the grounds that where a
// fight ran is not the fight you intend to optimize FOR — but that is exactly
// backwards for the flow this exists to serve: you fight an arena battle, lose
// it, and want the team aimed at THAT fight. The stage IS the intent.
//
// Best-effort, never a failure: a capture with no setup (`stageId` 0) or an id
// from newer content than this build's corpus seeds the members exactly as
// before, and the place simply stays unset.

import Divider from "@mui/material/Divider";
import HourglassEmptyRounded from "@mui/icons-material/HourglassEmptyRounded";
import SaveRounded from "@mui/icons-material/SaveRounded";
import ScheduleRounded from "@mui/icons-material/ScheduleRounded";
import { api, FIGHT_CHANGED_EVENT, type FightDigest, type RosterChamp } from "../api";
import { fightIsTeams, type FightTeamFilter } from "../teamFight";
import {
  BossMark,
  ColorDot,
  IconLabel,
  PickMenu,
  PickMenuHeading,
  PickMenuRow,
  StatusMark,
  whenDay,
} from "../components";
import { FightDigestRow, groupFights, matchesFight, useFightFaces } from "../fightArchive";
import { FaceStrip } from "../rosterPicker";
import { ownSourceOf } from "../faceCard";
import { listen } from "@tauri-apps/api/event";
import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { useFold, useT } from "../i18n";
import {
  fightGearEntries,
  fightPlanMembers,
  newTeamMember,
  type TeamGearEntry,
  type TeamMemberPlan,
} from "./model";
import { buildChangeColors, gearVariants, historyKey } from "../fightPlace";

/* When a fight happened is `whenClock` + `whenDay` (components.tsx), the
   app's ONE voice for a time: the clock on the row, the day as the heading
   above its group. This file used to carry `fightTime`/`fightDay` of its own
   — the same calendar-midnight comparison written a second time, which is
   exactly what `check-i18n`'s hand-formatted-date rule bans. */

/** One archived fight, ready to offer: who it seeds, when and where it ran,
 *  and how it went. Only PICKABLE fights become options — see `useFightSeeds`. */
export type FightSeedOption = {
  /** The digest itself — the row is drawn from it by `FightDigestRow`, the
   *  one namer every fight list shares. This file used
   *  to pre-word a title, a detail and a clock of its own, which is exactly
   *  how the Battle picker and the seed menus came to spell one fight two
   *  ways. */
  digest: FightDigest;
  /** The consecutive fights this row stands for, newest first, `digest`
   *  included — one entry unless a run of identical seeds was folded. */
  folded: FightDigest[];
  key: string;
  /** The champions who fought it, as text — what the pick NAMES the team,
   *  and what the filter matches. Not the row's title:
   *  the faces already say who, and the names as a title clipped. */
  label: string;
  /** In memory only — not archived yet: the fight is still on, or just
   *  ended and the result dialog has not been read. No outcome to show. */
  unfinished: boolean;
  /** The heading this row groups under; rows repeat it and the menu draws it
   *  once, at each change. */
  day: string;
  /** The clock the whole answer was dated against — one per archive read, so
   *  rows either side of a midnight tick cannot disagree about "today". */
  nowMs: number;
  /** WHERE it ran, as the game's own stage id — the handle both seeded
   *  surfaces re-aim from: a Team's `Where` (via `stagePlaceOf` →
   *  `placeOfPick`) and the Optimizer's Enemy card (via
   *  `resolveWholeStageFavorite`). 0 when the capture carried no setup. */
  stageId: number;
  /** The one thing the row cannot draw — the champions who fought it and are
   *  no longer on the account. Absent where there are none, and then the row
   *  has no hover at all: everything else about it is already on screen. */
  tip?: string;
  /** The members it seeds, in board order. EMPTY only where the list was
   *  asked to keep fights this account cannot field (`keepUnfieldable`) — a
   *  battle whose champions are all gone can still be watched, and a host
   *  that seeds from the row keeps its own press dead for it. */
  members: TeamMemberPlan[];
  /** What those members WORE, by roster id (`fightGearEntries`) — resolved
   *  through the same board pass as `members`, so gear and plan row always
   *  land on the same copy. Empty where the capture kept no gear. */
  gear: Record<string, TeamGearEntry>;
  /** THE BUILDS under this row, newest first — one per distinct gear set the
   *  folded fights wore (`gearVariants`). The first IS this option's own
   *  `gear`, so a plain click seeds the most recent build.
   *
   *  Fewer than two means the run never changed gear and there is nothing to
   *  choose: the row draws no chevron. */
  builds: FightSeedBuild[];
  /** What picking one of `folded` seeds — that fight's own team, place, gear
   *  and capture. A farm row's battles may have had different teams. */
  seedOf: (d: FightDigest) => FightSeedPick;
};

/** One BUILD a folded run wore — what the row's chevron offers. */
export type FightSeedBuild = {
  /** The newest fight wearing it: what picking this seeds, and what dates it. */
  digest: FightDigest;
  /** EVERY fight in the run that wore it, newest first, `digest` included —
   *  handed to the row as its `folded`, so a build worn by several battles
   *  spans them and tallies them exactly as a folded row does anywhere else.
   *  One namer, one anatomy: the count is never stated a second way here. */
  fights: FightDigest[];
  /** What picking it seeds: the gear itself, and the team that wore it — a
   *  farm row's builds may each have had a different team. */
  pick: FightSeedPick;
  /** WHICH SETUP EACH CHAMPION IS IN HERE, as a colour, by board slot —
   *  absent for a champion wearing what the NEWEST build has her in.
   *
   *  A build's rows are otherwise identical (same place, same team, same
   *  faces), so this is the only thing that tells two of them apart. One
   *  colour per distinct setup a champion was seen in, so with several builds
   *  a reader can see which rows share HER gear rather than only that a row
   *  differs somewhere. The newest build is the
   *  reference and is dotted nowhere. */
  changed: Map<number, string>;
};

/** THE DOT under a face in the build list: this champion is wearing something
 *  else here than in the newest build.
 *
 *  The app's own `ColorDot`, on the warning channel — a dot rather than a
 *  word, because it sits under a portrait in a row whose height is fixed and
 *  six of them share one strip. It says only THAT she differs; the row's
 *  hover says how many, and her own card (the face's hover) says what she is
 *  wearing now. */
function ChangedDot({ color }: { color: string }) {
  const t = useT();
  return (
    <IconLabel label={t("fightSeed.changedDot")}>
      <ColorDot color={color} />
    </IconLabel>
  );
}

/* ONE READ PER CHANGE, however many lists are mounted. Every list used to
   listen for itself and refetch both sources on every change — a page with
   four seed menus read the whole archive four times per fight, and a farm
   archives one every 30–60 s. The epoch is counted once, here, and one read
   per epoch (and account) is shared by every list that asks; a read begun
   BEFORE a change stops at its next page and is never handed out after it. */
let fightEpoch = 0;
const epochSubscribers = new Set<() => void>();
let epochListening = false;

function subscribeFightEpoch(onChange: () => void): () => void {
  epochSubscribers.add(onChange);
  if (!epochListening) {
    epochListening = true;
    // Module lifetime: the count must keep up even while no list is mounted,
    // or a list mounted later would be handed a pre-change read.
    listen(FIGHT_CHANGED_EVENT, () => {
      fightEpoch += 1;
      for (const s of epochSubscribers) s();
    }).catch(() => {
      epochListening = false;
    });
  }
  return () => {
    epochSubscribers.delete(onChange);
  };
}

const fightEpochNow = () => fightEpoch;

/** How many archived fights one read brings over the bridge. The archive
 *  arrives a PAGE at a time: the first page paints
 *  the list at once and the rest follow it in, rather than the whole archive
 *  crossing before a row can show. */
const FIGHT_PAGE = 100;

/** Memory and the archive as read so far. `done` = every page is in. */
export type FightSources = {
  live: FightDigest[];
  archived: FightDigest[];
  done: boolean;
  /** The clock, tagged once per read — see `useFightSeedList`. */
  atMs: number;
};

let held: { account: string; epoch: number; snap: FightSources } | null = null;
let reading: { account: string; epoch: number } | null = null;
const heldSubscribers = new Set<() => void>();
const subscribeHeld = (onChange: () => void) => {
  heldSubscribers.add(onChange);
  return () => {
    heldSubscribers.delete(onChange);
  };
};
const heldNow = () => held;

async function readSources(account: string, epoch: number) {
  if (reading?.account === account && reading.epoch === epoch) return;
  if (held?.account === account && held.epoch === epoch) return;
  reading = { account, epoch };
  const current = () => reading?.account === account && reading.epoch === epoch;
  const atMs = Date.now();
  const live = await api.recorderDigests().catch(() => [] as FightDigest[]);
  const archived: FightDigest[] = [];
  for (;;) {
    // An unreadable page is not an error worth a banner here — the list
    // simply offers what it has.
    const page = await api
      .fightArchiveList(undefined, { offset: archived.length, limit: FIGHT_PAGE })
      .catch(() => null);
    if (!current()) return;
    if (page) archived.push(...page);
    const done = page == null || page.length < FIGHT_PAGE;
    held = { account, epoch, snap: { live, archived: [...archived], done, atMs } };
    if (done) reading = null;
    for (const s of heldSubscribers) s();
    if (done) return;
  }
}

/** The fights every past-battle list reads — memory and the archive, the
 *  archive a page at a time. Null until the first page answers (a list then
 *  shows it is reading, never "no battles"); a change keeps the last answer
 *  on screen until the new read's first page replaces it. "" = no subject:
 *  nothing is read. */
export function useFightSources(accountId: string): FightSources | null {
  const epoch = useSyncExternalStore(subscribeFightEpoch, fightEpochNow);
  const now = useSyncExternalStore(subscribeHeld, heldNow);
  useEffect(() => {
    if (accountId !== "") void readSources(accountId, epoch);
  }, [accountId, epoch]);
  return accountId !== "" && now?.account === accountId ? now.snap : null;
}

/** The past-battle list's rows, and whether the archive is still being read
 *  — a list empty SO FAR is not an empty archive. */
function useFightSeedList(
  accountId: string,
  roster: readonly { id: number; typeId: number }[],
  keepUnfieldable: boolean,
  /** ONLY this team's battles (`fightIsTeams`) — the Battle plan tab's list:
   *  a plan is previewed against a fight its own champions fought.
   *  Null = every team's, as everywhere else. */
  team: FightTeamFilter | null,
): { options: FightSeedOption[] | null; loading: boolean } {
  const t = useT();
  const sources = useFightSources(accountId);
  // MEMORY and the archive, unioned. A fight reaches the archive only when
  // it ENDS — and then only after the result dialog has been read, which is
  // up to 15 s later and never for a fight whose dialog does not resolve.
  // Everything a seed needs is settled at the first turn, so the live fight
  // comes from memory and the archive supplies the long tail. The archive
  // WINS on a shared key: it is the same fight, digested again once it
  // finished, so it carries the outcome the live row lacks.
  const answer = useMemo(() => {
    if (!sources) return null;
    const byKey = new Map(sources.live.map((d) => [d.key, d]));
    const archivedKeys = new Set(sources.archived.map((d) => d.key));
    for (const d of sources.archived) byKey.set(d.key, d);
    const pending = new Set(sources.live.map((d) => d.key).filter((k) => !archivedKeys.has(k)));
    // The clock is tagged WITH the rows, once per read — not read during
    // render. Render must be pure (a re-render would otherwise re-date the
    // same list), and one tag per read also means every row in a menu groups
    // against the same midnight.
    return { rows: [...byKey.values()], atMs: sources.atMs, pending };
  }, [sources]);

  // Derived once per archive answer, not per render: the join runs over
  // EVERY fight read so far, and the picker re-renders on every menu open,
  // close and hover.
  const options = useMemo(() => {
    if (!answer || answer.rows.length === 0) return null;
    const { rows: fights, atMs: nowMs, pending } = answer;

    // Newest first — "the last battle" is the question being asked.
    //
    // Unpickable fights are DROPPED, not offered greyed out. A row that cannot
    // seed a team answers no question the user has: the menu exists to pick a
    // team, and a fight whose champions are gone (or that predates the type
    // ids the seed joins on) has no team to give.
    //
    // A list that is also where a fight is WATCHED — the Battle screen's —
    // asks to keep them (`keepUnfieldable`); everywhere else this menu is
    // only ever a way to start a team.
    const newestFirst = [...fights].sort((a, b) => b.startedMs - a.startedMs);
    const pickable = newestFirst
      .filter((f) => team == null || fightIsTeams(f, team))
      // Resolve ONCE, here: the board decides both whether a fight is offered
      // at all and what its row says, and the join is not free. The MEMBERS
      // only: the row draws its own faces now (`useFightFaces`, which does
      // the slot join with the holes kept), so this join answers one
      // question — can this fight seed a team at all?
      .map((f) => ({ f, members: fightPlanMembers(f.allyTypeIds, roster, f.allyHeroIds) }))
      // A fight none of whose champions are still here seeds nothing — but it
      // can still be WATCHED, and a list that is both doors keeps it.
      .filter(({ members }) => keepUnfieldable || members.length > 0);

    // Consecutive fights this menu cannot tell apart are ONE row. Ten farm
    // runs with one team on one stage seed exactly one thing — `onPick`
    // carries only the members and the stage — so nine of them are a wall to
    // scroll past for no choice gained.
    const membersOf = new Map(pickable.map((p) => [p.f.key, p.members]));
    /** What picking ONE fight of a row seeds: its own champions, place, gear
     *  and capture. A farm row's fights may each have had a different team,
     *  so a pick from its chevron is that fight's, never the row's. */
    const seedOf = (d: FightDigest): FightSeedPick => ({
      label: d.allies.join(" · ") || t("fightSeed.nChampions", { n: d.allies.length }),
      members: membersOf.get(d.key)!,
      stageId: d.stageId,
      key: d.key,
      // Dated by the FIGHT, not by now — see `fightGearEntries`.
      gear: fightGearEntries(d.allyTypeIds, d.allyGear ?? [], d.startedMs, roster, d.allyHeroIds),
    });
    //
    // EVERY list folds the same way (`historyKey`): repeats of one team at
    // one place, and every battle ONE FARM RUN played, whoever it fielded —
    // a farm run is several repeats of one battle. A
    // list of captures opens a folded row's battles off its chevron, a seed
    // list its builds, so nothing folded is out of reach. Only a team's own
    // list (`team`) folds nothing: its pick is WHICH battle of that team.
    const groups = groupFights(
      pickable.map(({ f }) => f),
      team != null ? () => null : historyKey,
    );
    const options = groups.map((group) => {
      const f = group.head;
      const head = seedOf(f);
      const members = head.members;
      const dropped = f.allyTypeIds.length - members.length;
      // The BUILDS this row stands for. A folded run is one place and one
      // team, but the gear can have changed inside it, and each build is a
      // different thing to restore — so the row keeps them all and its
      // chevron offers them. Resolved here, where the
      // roster join already happens, rather than per render in the menu.
      const variants = gearVariants(group.all);
      // A colour per distinct setup per champion, read against the NEWEST
      // build — the one the row itself seeds.
      const colors = buildChangeColors(variants.map((v) => v.head));
      const builds = variants.map((v, vi) => ({
        digest: v.head,
        fights: v.all,
        pick: vi === 0 ? head : seedOf(v.head),
        changed: colors[vi] ?? new Map<number, string>(),
      }));
      return {
        digest: f,
        folded: group.all,
        key: f.key,
        label: head.label,
        unfinished: pending.has(f.key),
        day: whenDay(t, f.startedMs, nowMs),
        nowMs,
        stageId: f.stageId,
        // ONLY what the row cannot already show. It used to open with the
        // outcome as a sentence ("Won on Chimera Ultra Nightmare against a
        // boss."), which is the title, the outcome mark and the boss mark
        // read back as prose. The champions the
        // account no longer has are nowhere on the row, so they stay.
        tip: dropped > 0 ? t("fightSeed.moreFought", { count: dropped }) : undefined,
        members,
        // The build that fought, joined to the same copies `members` names.
        // Dated by the FIGHT, not by now — see `fightGearEntries`.
        gear: head.gear,
        // Every build the run wore. `builds[0]` is the newest, which is why
        // `gear` above is simply its own: the row and its first submenu entry
        // are the same pick, said twice.
        builds,
        seedOf,
      };
    });

    // An archive holding nothing PICKABLE reads exactly like an empty one: null,
    // so the caller hides the entry rather than opening a submenu with no rows.
    return options.length ? options : null;
  }, [answer, roster, t, keepUnfieldable, team]);
  return { options, loading: !sources?.done };
}

/** A fight memory holds that the archive has not taken yet: still being
 *  fought, or just ended with its result dialog unread. It stands in the
 *  OUTCOME's place — the third member of that set, so the column reads
 *  tick / cross / hourglass rather than two glyphs and a word.
 *  Quiet for the same reason the other two are: during a
 *  session every recent row wears it. */
function UnfinishedMark() {
  const t = useT();
  return (
    <StatusMark
      icon={<HourglassEmptyRounded />}
      label={t("fightSeed.unfinishedBadge")}
      detail={t("fightSeed.unfinishedBadgeTip")}
      color="warning"
      quiet
    />
  );
}

/** How often a surface re-asks the game what its open picker holds — the
 *  seed menu its champions, the run console its price.
 *
 *  Nothing announces a picker opening or a tap inside it, so this is a poll —
 *  but it only runs while the menu is open, and every tick is a bridge read on
 *  the game's render thread. Matched to the recorder's IDLE cadence: a menu
 *  must never compete with a fight for that thread. */
export const LIVE_PICKER_POLL_MS = 2000;

/** The squad the game's own champion picker holds RIGHT NOW, as roster hero
 *  ids — null when no picker is open, when it answers nothing, or when not one
 *  of its champions is on the roster this app synced.
 *
 *  Polled rather than pushed: nothing in the game announces a picker opening or
 *  a champion being tapped in it, so the only honest answer is to ask. It runs
 *  only while the caller is mounted (a menu, in practice), and the cadence is
 *  the idle recorder's — this rides the same bridge, and a menu is not worth
 *  competing with a fight for the game's render thread.
 *
 *  Ids come back in the picker's own id space, which IS the roster's — unlike
 *  an archived fight, which carries only type ids and has to be joined
 *  (`fightBoardSlots`). Ids the roster does not know are dropped: they are
 *  champions synced after the last account read, and a member the app cannot
 *  resolve would seed a team with a hole in it.
 *
 *  `enabled` STOPS the poll without unmounting the caller — for a host that
 *  keeps this hook at its top level while the list it feeds is on a tab that
 *  is not showing. Two mounted callers are two intervals on the same bridge,
 *  which is the competition this cadence exists to avoid. */
export function useLiveSquad(roster: readonly { id: number }[], enabled = true): number[] | null {
  const [ids, setIds] = useState<number[] | null>(null);
  useEffect(() => {
    // Disabled = no interval and no ask. The last answer is left standing
    // rather than cleared: a host disables this because its list is off
    // screen, and blanking the row it is not showing buys nothing — the
    // next tick after it comes back is one poll away.
    if (!enabled) return;
    let alive = true;
    const ask = () => {
      api
        .pickerSquad()
        .then((got) => {
          if (alive) setIds(got?.length ? got : null);
        })
        .catch(() => {
          if (alive) setIds(null);
        });
    };
    // eslint-disable-next-line react-you-might-not-need-an-effect/no-adjust-state-on-prop-change -- a bridge poll, not a prop adjustment
    ask();
    const timer = setInterval(ask, LIVE_PICKER_POLL_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [enabled]);
  return useMemo(() => {
    if (!ids) return null;
    const known = new Set(roster.map((c) => c.id));
    const kept = ids.filter((id) => known.has(id));
    return kept.length ? kept : null;
  }, [ids, roster]);
}

/** WHAT AN OPTION PICKS — said ONCE, because the row's press and the row's
 *  "Save as team" both commit it and a second spelling is how the two would
 *  come to disagree about the gear. */
function pickOf(o: FightSeedOption): FightSeedPick {
  return { label: o.label, members: o.members, stageId: o.stageId, key: o.key, gear: o.gear };
}

/** WHAT A SEED ROW'S CLICK MEANS, for every row kind in these lists.
 *
 *  A host that SELECTS first (the subject dialog, which commits from its own
 *  press) keeps the list open on a click and takes the double click as "both
 *  halves at once". A host with no press of its own — a menu hanging off a
 *  button — commits on the single click, which is what a menu does.
 *
 *  Said ONCE because these lists have several kinds of row (the live squad,
 *  an archived fight, one of its builds) and they were drifting: the
 *  select-first host was wired into the fight row only, so the others closed
 *  the dialog and threw the selection away — a control that looked live and
 *  did nothing (found by the seed spec).
 *
 *  Module level, so the row drawn OUTSIDE this menu (`LiveSquadRow`, which
 *  the Team tab lays in on its own) wears the same pair rather than a copy of
 *  it — a copy is how the three kinds drifted the first time. */
export function seedRowPress(
  pick: () => FightSeedPick,
  handlers: {
    onPick: (pick: FightSeedPick) => void;
    onPickCommit?: (pick: FightSeedPick) => void;
    onClose: () => void;
  },
) {
  const { onPick, onPickCommit, onClose } = handlers;
  return {
    onClick: () => {
      if (onPickCommit) return onPick(pick());
      onClose();
      onPick(pick());
    },
    onDoubleClick: onPickCommit ? () => onPickCommit(pick()) : undefined,
  };
}

/** WHAT THE LIVE SQUAD SEEDS — the pick a row for it commits.
 *
 *  Its own function because the row is drawn in two places (the squad belongs in the Team tab AND the Past battle tab,
 *  because it is neither and people look for it in both), and the two must
 *  seed the same team. */
export function liveSquadPick(ids: readonly number[], label: string): FightSeedPick {
  return {
    label,
    // The picker answers in the ROSTER's own id space, so these are members
    // already — never `fightPlanMembers`, which joins by TYPE id because that
    // is all an archived battle carries. Running roster ids through that join
    // matches nobody and seeds an empty team (caught by the Teams spec).
    members: ids.map(newTeamMember),
    stageId: 0,
    key: null,
    // The LIVE squad is wearing its gear right now, so there is nothing to
    // restore: freezing what she wears is already the right answer, and that
    // is what an empty map asks for.
    gear: {},
  };
}

/** HOW THE LIVE SQUAD READS as a name — the champions, comma-separated. What
 *  the filter matches and what the row's hover says; never its title, which
 *  is what the row IS (`teams.seedInGame`). */
export function liveSquadLabel(
  ids: readonly number[],
  champOf: (id: number) => RosterChamp | null,
) {
  return ids
    .map((id) => champOf(id)?.name)
    .filter(Boolean)
    .join(" · ");
}

/**
 * THE SQUAD STANDING IN THE GAME'S OWN PICKER RIGHT NOW, as one row.
 *
 * It belongs in the Team tab and in the Past battle tab.
 * It is a poor fit for either — it is not saved, and it is not
 * a battle that happened — so it goes in both rather than being argued into
 * one: whichever list a user opens looking for "the team I just lined up",
 * it is there.
 *
 * One component, so the two never drift into spelling it differently — which
 * is the whole reason the seed menu's three row kinds needed `rowPress`.
 */
export function LiveSquadRow({
  ids,
  champOf,
  selected,
  onPick,
  onPickCommit,
  onClose,
  submenuSlot,
  onHoverNoSubmenu,
  onSaveAsTeam,
  saveAsTeamReason,
}: {
  ids: readonly number[];
  champOf: (id: number) => RosterChamp | null;
  selected: boolean;
  onPick: (pick: FightSeedPick) => void;
  /** Present where the host commits from its OWN press: a click then selects
   *  and the double click does both. Absent in a menu hanging off a button,
   *  where one click is the whole gesture. */
  onPickCommit?: (pick: FightSeedPick) => void;
  onClose: () => void;
  submenuSlot?: boolean;
  onHoverNoSubmenu?: () => void;
  /** KEEP THIS SQUAD under a name. On the row rather than at the foot of the
   *  list: a verb standing alone has to guess which
   *  squad it means, and this one is about the squad it sits on. */
  onSaveAsTeam?: () => void;
  /** Why it cannot run — null when it can. */
  saveAsTeamReason?: string | null;
}) {
  const t = useT();
  const label = liveSquadLabel(ids, champOf);
  const pick = () => liveSquadPick(ids, label);
  return (
    <PickMenuRow
      submenuSlot={submenuSlot}
      onHoverNoSubmenu={onHoverNoSubmenu}
      // The squad standing in the game now: each face is her copy now.
      faces={<FaceStrip champs={ids.map((id) => champOf(id))} sourceOf={ownSourceOf()} />}
      // Titled by WHAT it is; the faces say who, and their names are one
      // hover away. The names as a title clipped at three.
      title={t("teams.seedInGame")}
      detail={t("fightSeed.liveDetail", { n: ids.length })}
      tip={label}
      // The live squad is its own kind of row, and the host says when it is
      // chosen — there is no archived fight behind it to key on.
      selected={selected}
      actions={
        onSaveAsTeam
          ? [
              {
                icon: <SaveRounded fontSize="small" />,
                label: t("teamMode.saveAsTeam"),
                detail: saveAsTeamReason ?? t("battleRun.saveAsTeamDetail"),
                disabled: saveAsTeamReason != null,
                onClick: onSaveAsTeam,
              },
            ]
          : undefined
      }
      {...seedRowPress(pick, { onPick, onPickCommit, onClose })}
    />
  );
}

/** WHERE the game's own picker is standing right now, as a stage id — null
 *  when no picker is open, or one is but will not say.
 *
 *  Polled on the same cadence and for the same reason as [`useLiveSquad`]:
 *  nothing announces a picker opening, so asking is the only honest answer,
 *  and this rides the same bridge as a fight does.
 *
 *  The stage id rather than the region because it is the only handle the
 *  picker gives up — its region/area getters answer with opaque enum boxes,
 *  and one dungeon picker serves six different area-bonus rows, so the
 *  dialog's name cannot tell them apart. Resolve it with `placeOfStageId`. */
export function usePickerStage(enabled = true): number | null {
  const [stage, setStage] = useState<number | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const ask = () => {
      api
        .pickerStage()
        .then((got) => {
          if (alive) setStage(got ?? null);
        })
        .catch(() => {
          if (alive) setStage(null);
        });
    };
    // eslint-disable-next-line react-you-might-not-need-an-effect/no-adjust-state-on-prop-change -- a bridge poll, not a prop adjustment
    ask();
    const timer = setInterval(ask, LIVE_PICKER_POLL_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [enabled]);
  return enabled ? stage : null;
}

/** What a pick hands back: who fought, what to call the team, and where the
 *  battle ran. The LIVE squad has no battle behind it, so it carries no stage
 *  and no archive key — a caller that reads the capture (the Optimizer aims an
 *  arena fight from it) must handle `key: null`. */
export type FightSeedPick = {
  label: string;
  members: TeamMemberPlan[];
  /** The game's own stage id, 0 when there is none to name. */
  stageId: number;
  /** The archived capture, or null for the live squad. */
  key: string | null;
  /** WHAT THEY WORE, by roster id (`fightGearEntries`) — already joined to the
   *  same copies `members` names. Empty where the capture carried no gear (a
   *  fight archived before it was recorded, or one recorded with no synced
   *  roster) and for the live squad, whose gear is simply what she wears now;
   *  a caller then freezes current gear, as it always did. */
  gear: Record<string, TeamGearEntry>;
};

/**
 * THE "from a past battle" list — ONE control, both surfaces ("we have the same kind of button in the Teams screen too, I
 * think we should merge this to one functionality").
 *
 * It used to be two menus over this one hook, and each had grown what the
 * other lacked: the Optimizer's drew the outcome, the boss dot and the
 * dropped-champion count but never offered the LIVE squad; the Teams page's
 * offered the live squad but not one fact about how a fight went, and nested
 * its rows in `Stack`s — which, MUI's MenuList scanning only its immediate
 * children for focusable items, quietly made that list mouse-only. Merging
 * them is how both halves reach both screens and neither can drift again.
 *
 * Modelled on the run history's menu: the champions are
 * PORTRAITS rather than a run-together name line, and past eight rows a filter
 * box opens the archive's depth instead of capping it at a screenful.
 */
export function FightSeedMenu({
  anchor,
  inline,
  accountId,
  roster,
  seeds: given,
  champOf,
  onClose,
  onPick,
  onPickCommit,
  pickedKey,
  liveSelected = false,
  keepUnfieldable = false,
  onSaveAsTeam,
  saveAsTeamMin = 1,
  leadRows,
  team = null,
  fightsOnly = false,
}: {
  /** BATTLES ONLY — no row for the squad in the game's picker, which is not
   *  a battle. For a list whose pick is a fight to WATCH (the Battle page's
   *  past-battle menu). */
  fightsOnly?: boolean;
  /** ONE TEAM'S OWN BATTLES, to look at — the Battle plan tab's list. Only
   *  that team's fights are offered (`fightIsTeams`: played as it, or fought
   *  by the same champions), each row is one capture (nothing folds: the pick
   *  is WHICH battle, not which squad), and the squad in the game's picker is
   *  left out — it is not a battle. */
  team?: FightTeamFilter | null;
  /** The button it hangs off. Null only when `inline`, which has no anchor. */
  anchor: HTMLElement | null;
  /** LAID INTO a surface that is already open — the subject dialog's third
   *  tab — instead of hanging off a button. Same rows, same filter, same
   *  live-squad poll; only the frame differs. */
  inline?: boolean;
  accountId: string;
  roster: readonly { id: number; typeId: number }[];
  /** The rows, when the caller already has them — `FightSeedButton` reads the
   *  archive to decide whether to exist at all, and every one of these hooks
   *  is its own copy of the state, so a menu that asked again re-fetched the
   *  WHOLE archive over the bridge on every open. A caller with no list of its
   *  own (the Teams page's menu) leaves it out and this asks. */
  seeds?: FightSeedOption[] | null;
  /** The roster row for a champion id, for her portrait — null when she is no
   *  longer on the account, and then the row simply shows fewer faces. */
  champOf: (heroId: number) => RosterChamp | null;
  onClose: () => void;
  onPick: (pick: FightSeedPick) => void;
  /** A DOUBLE CLICK: seed it AND commit. Absent, a click commits — which is
   *  what a menu hanging off a button does. */
  onPickCommit?: (pick: FightSeedPick) => void;
  /** Which ARCHIVED row reads as CHOSEN, for a host that selects before
   *  committing. Keyed by the capture behind the row. */
  pickedKey?: string | null;
  /** The LIVE SQUAD row reads as chosen. Its own flag and not a key: the
   *  live squad has no capture behind it, so its pick carries `key: null`
   *  — which is also what "nothing is picked" looks like, and `seedFromFight`
   *  reads that null as "no archived enemy to aim at". A sentinel key would
   *  have to be stripped again before the seed, so the host says it instead. */
  liveSelected?: boolean;
  /** Offer fights this account cannot field — for a list that is also a way
   *  to WATCH one. Their rows seed nothing, so the host's own press must
   *  read `members.length` before arming. See `useFightSeeds`. */
  keepUnfieldable?: boolean;
  /** KEEP A FIGHT'S SQUAD under a name — an action on every row, because it
   *  is about the fight the row is. It hands over the
   *  whole pick, so the saved team gets the champions, the build they wore
   *  that day AND the stage it ran on; a verb at the foot of the list could
   *  only guess at all three. Absent = no action track. */
  onSaveAsTeam?: (pick: FightSeedPick) => void;
  /** How many champions a squad needs before the action is OFFERED — the
   *  host's own notion of a team. A row below it carries no action rather
   *  than one that takes a name and then saves nothing. */
  saveAsTeamMin?: number;
  /** Rows laid ABOVE the fights, inside this menu's own list — the subject
   *  dialog's unnamed team, which belongs in both of its pick lists.
   *  Direct children of the `MenuList`, so they arrive as
   *  an ARRAY of rows rather than wrapped: MUI scans only immediate children
   *  for focusable items, and a row inside a fragment is unreachable by the
   *  arrow keys. */
  leadRows?: ReactNode[];
}) {
  const t = useT();
  const [query, setQuery] = useState("");
  /** The folded row whose BATTLES are open (`keepUnfieldable`), as `buildsAt`. */
  const [fightsAt, setFightsAt] = useState<{ el: HTMLElement; option: FightSeedOption } | null>(
    null,
  );
  /** The row whose BUILDS are open, and the chevron they hang off (null =
   *  shut). Plain state, never retained: reopening a submenu nobody asked for
   *  is a gesture the user never made. */
  const [buildsAt, setBuildsAt] = useState<{ el: HTMLElement; option: FightSeedOption } | null>(
    null,
  );
  // ONCE for the whole menu, handed to every row. Built from what the page
  // already handed this menu — `roster` for the ids, `champOf` for the full
  // row each portrait needs — rather than by reading the account again: a
  // second `useAccount` is a second store read (see `peekAccount`).
  const digestFaces = useFightFaces(
    useMemo(
      () => roster.map((c) => champOf(c.id)).filter((c): c is RosterChamp => c != null),
      // `champOf` is an inline arrow at every call site, so it is a new
      // function each render; keying on the roster it reads from is what
      // makes this list stable.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [roster],
    ),
  );
  // Hooks cannot be skipped, so the fetch is disarmed by its KEY instead: an
  // empty account id is the "no subject" the hook already answers null for.
  const { options: own, loading } = useFightSeedList(
    given === undefined ? accountId : "",
    roster,
    // A team's own list is a list of CAPTURES, like the Battle screen's.
    keepUnfieldable || team != null,
    team,
  );
  const seeds = given === undefined ? own : given;
  // A list of CAPTURES (one that also WATCHES a fight) opens a folded row's
  // BATTLES off its chevron: a farm run of fifty is one
  // row, and every battle in it is still one click away. A seed list opens
  // the row's builds instead — the thing it seeds.
  const listsBattles = keepUnfieldable;
  // No poll at all for a team's own list: the row it feeds is never drawn.
  const live = useLiveSquad(roster, team == null && !fightsOnly);
  // Folded for the ACTIVE language, not by the English rule: `title` and
  // `detail` are catalog output now ("no place", "{n} turns", "vs {enemies}"),
  // and `toLowerCase()` maps Turkish `I → ı`, so a reader typing the word
  // printed on the row would not match the row printing it.
  const fold = useFold();
  const q = fold(query.trim());
  // Matched on the champions, on where it ran and on who was fought — the
  // three things a row is ever looked up by, and the three the Battle
  // picker matches on, worded by the same namer so a search that finds a
  // fight in one list finds it in the other.
  const shown = (seeds ?? []).filter(
    (o) => q === "" || matchesFight(t, fold, q, o.digest, o.label),
  );
  /** Does ANY row here open a build list? The column is reserved on all of
   *  them when one does — a chevron that appears only where it is needed
   *  leaves each row ending at a different x. */
  const anyBuilds = shown.some((o) => (listsBattles ? o.folded.length > 1 : o.builds.length > 1));
  const liveIds = live ?? [];
  const liveLabel = liveSquadLabel(liveIds, champOf);
  // The live squad is a row like any other, so the filter reaches it too.
  const liveShown = live != null && (q === "" || fold(liveLabel).includes(q));

  /** This list's rows, bound to this menu's handlers — see `seedRowPress`,
   *  which `LiveSquadRow` wears too. */
  const rowPress = (pick: () => FightSeedPick) =>
    seedRowPress(pick, { onPick, onPickCommit, onClose });
  /** A submenu's row COMMITS on one click (its question is answered): the
   *  host's commit where it has one, else the pick, with the menu closed. */
  const commitPick = (pick: FightSeedPick) => {
    if (onPickCommit) return onPickCommit(pick);
    onClose();
    onPick(pick);
  };

  return (
    <>
      <PickMenu
        anchorEl={anchor}
        inline={inline}
        // Laid INTO a fixed frame, the filter is always drawn:
        // the tab is the same size whatever the archive holds,
        // so a box that came and went with the row count would move the
        // rows under the pointer. A menu hanging off a button keeps the
        // threshold — a handful of rows there is not something to filter.
        alwaysFilter={inline}
        open
        onClose={onClose}
        rowCount={(seeds ?? []).length + (leadRows?.length ?? 0)}
        filter={{
          value: query,
          onChange: setQuery,
          placeholder: t("fightSeed.filterPlaceholder"),
          noMatch: shown.length === 0 && !liveShown && !leadRows?.length,
        }}
        // THE DEEP LIST IS THOUSANDS OF ROWS, each drawing two portrait
        // strips: only the ones on screen are drawn.
        virtualize
        // Still reading, and nothing to show yet: a spinner, never "no
        // battles" for fights that have not arrived.
        loading={given === undefined && loading}
        empty={
          seeds != null || live != null || leadRows?.length
            ? undefined
            : team != null
              ? // NOT "no recent battles" — there may be a hundred; none of
                // them is this team's.
                { title: t("fightSeed.noneOfTeam") }
              : { title: t("plans.noRecentFights"), detail: t("subject.noBattlesDetail") }
        }
        noMatch={{ title: t("fightSeed.noMatches"), detail: t("fightSeed.noMatchesDetail") }}
      >
        {/* FLATTENED to direct children of the menu, never wrapped: MUI's
          MenuList scans only its immediate children for focusable items, so a
          row nested inside a wrapper element is unreachable by the arrow keys.
          That is why every branch below yields rows rather than fragments. */}

        {/* The host's own rows, above everything — the subject dialog's
          unnamed team. Spread, never wrapped, for the MenuList reason above. */}
        {leadRows}
        {(leadRows?.length ?? 0) > 0 && (liveShown || shown.length > 0) && (
          <Divider key="lead-rule" />
        )}

        {/* The squad standing in the game's own picker RIGHT NOW, above the
          fights that already happened: it is the team the user is looking at,
          and it has no start time to file under a day heading. Present only
          while that picker is open, so the row comes and goes. */}
        {liveShown && (
          <LiveSquadRow
            key="live"
            ids={liveIds}
            champOf={champOf}
            selected={liveSelected}
            onPick={onPick}
            onPickCommit={onPickCommit}
            onClose={onClose}
            submenuSlot={anyBuilds}
            onHoverNoSubmenu={() => setBuildsAt(null)}
            // THE SAME ROW IN BOTH LISTS CARRIES THE SAME ACTION:
            // this row is drawn here AND laid in by a
            // host's own team list, and it is the same squad either way, so
            // "Save as team" cannot be on one and missing from the other.
            // It is the LIVE squad, so it has no capture and no gear — the
            // pick it hands over is the same one its press commits.
            onSaveAsTeam={
              onSaveAsTeam ? () => onSaveAsTeam(liveSquadPick(liveIds, liveLabel)) : undefined
            }
            // Too few to keep: the button stays, dimmed with why, so this
            // row's tracks end where every other row's do.
            saveAsTeamReason={
              liveIds.length < saveAsTeamMin
                ? t("fightSeed.saveAsTeamTooFew", { n: saveAsTeamMin })
                : null
            }
          />
        )}

        {liveShown && shown.length > 0 && <Divider key="live-rule" />}

        {shown.flatMap((o, i) => {
          // The date is a HEADING, drawn once where it changes, rather than a
          // prefix repeated on every row: a session's fights are minutes apart,
          // so a dozen rows would otherwise open with the same date a dozen
          // times and the champions — the part being chosen — would start deep
          // in the line.
          const heading = i === 0 || shown[i - 1]!.day !== o.day ? o.day : null;
          return [
            ...(heading ? [<PickMenuHeading key={`${o.key}-day`}>{heading}</PickMenuHeading>] : []),
            <FightDigestRow
              key={o.key}
              fight={o.digest}
              folded={o.folded}
              faces={digestFaces}
              nowMs={o.nowMs}
              // No detail of its own: the shared row's is the opponents, which
              // is what every fight list shows and what these specs pin. What
              // the pick would BUILD is a hover fact — it belongs to the
              // gesture, not to the fight.
              // Overridden ONLY for a fight memory still holds: the shared row
              // draws the outcome, and for a FOLDED run that is the run's
              // tally, not the newest fight's verdict — stating it here again
              // would quietly undo the grouping this menu does.
              status={
                o.unfinished ? (
                  <>
                    <UnfinishedMark />
                    {o.digest.hasBoss && <BossMark />}
                  </>
                ) : undefined
              }
              // USUALLY NOTHING: the place is the title, the outcome and the
              // boss are marks, the champions are faces that name themselves
              // on hover — so a hover repeating any of it is the row read back
              // as prose. Only the champions the
              // account no longer has have nowhere else to appear.
              tip={o.tip}
              // THE BUILDS, where the run wore more than one. The row still
              // seeds the newest on a plain click; this opens the rest, so a
              // farm run stays ONE row and every build under it is still
              // reachable. Nothing is drawn when the run
              // never changed gear — a submenu with one row in it is a click
              // that asks a question with a single answer. A tight chevron
              // rather than an action: the action track is a fixed width
              // reserved only on rows that HAVE one, so rows with and without
              // landed at two different x.
              // Reserved on EVERY row once any row in this list offers builds,
              // so the rows that do not still end where the rows that do end.
              submenuSlot={anyBuilds}
              // Moving onto a row with one build shuts a sibling's list: it
              // was never about this row.
              onHoverNoSubmenu={() => {
                setBuildsAt(null);
                setFightsAt(null);
              }}
              submenu={
                listsBattles
                  ? o.folded.length > 1
                    ? {
                        label: t("fightSeed.pickFight"),
                        detail: t("fightSeed.pickFightDetail", { count: o.folded.length }),
                        onOpen: (el) => setFightsAt({ el, option: o }),
                      }
                    : undefined
                  : o.builds.length > 1
                    ? {
                        label: t("fightSeed.pickBuild"),
                        detail: t("fightSeed.pickBuildDetail", { count: o.builds.length }),
                        onOpen: (el) => setBuildsAt({ el, option: o }),
                      }
                    : undefined
              }
              selected={pickedKey != null && pickedKey === o.key}
              // Dimmed with its reason on a fight with too few champions,
              // never left out: a row without the action track ended short
              // and its whole content sat off the list's columns.
              actions={
                onSaveAsTeam
                  ? [
                      {
                        icon: <SaveRounded fontSize="small" />,
                        label: t("teamMode.saveAsTeam"),
                        detail:
                          o.members.length < saveAsTeamMin
                            ? t("fightSeed.saveAsTeamTooFew", { n: saveAsTeamMin })
                            : t("fightSeed.saveAsTeamDetail"),
                        disabled: o.members.length < saveAsTeamMin,
                        onClick: () => onSaveAsTeam(pickOf(o)),
                      },
                    ]
                  : undefined
              }
              {...rowPress(() => pickOf(o))}
            />,
          ];
        })}
      </PickMenu>
      {/* THE BATTLES under one folded row, in a list of battles to watch —
          the builds' list for the same reason: one question off a chevron,
          answered by one click. Each is the row the menu above draws. */}
      {fightsAt && (
        <PickMenu
          anchorEl={fightsAt.el}
          open
          hoverOpened
          onClose={() => setFightsAt(null)}
          rowCount={fightsAt.option.folded.length}
          virtualize
        >
          {fightsAt.option.folded.map((d) => (
            <FightDigestRow
              key={d.key}
              fight={d}
              faces={digestFaces}
              nowMs={fightsAt.option.nowMs}
              selected={pickedKey != null && pickedKey === d.key}
              onClick={() => {
                setFightsAt(null);
                // THIS battle's own squad, place and capture: a farm run's
                // battles may each have fielded a different team.
                commitPick(fightsAt.option.seedOf(d));
              }}
            />
          ))}
        </PickMenu>
      )}
      {/* THE BUILDS under one folded row. A second list off the chevron, not a
          second dialog: the question is small ("which gear?") and the answer
          is one click, so it stays inside the gesture that asked it. Picking
          one closes BOTH menus — the row's job is done either way. */}
      {buildsAt && (
        <PickMenu
          anchorEl={buildsAt.el}
          open
          hoverOpened
          onClose={() => setBuildsAt(null)}
          rowCount={buildsAt.option.builds.length}
        >
          {buildsAt.option.builds.map((b, i) => (
            // THE SAME ROW the menu above draws: one
            // namer, one anatomy, one set of faces — a second list of the same
            // battles must not word them a second way. What a build adds is
            // the DOTS: the champions it gears differently from the newest.
            <FightDigestRow
              key={b.digest.key}
              fight={b.digest}
              // The battles this build was worn in — so a build worn five
              // times spans and tallies them, exactly as the row above it
              // does. Without it a build stood for one battle and the other
              // four were nowhere on screen.
              folded={b.fights}
              faces={(typeIds, names, own, opts) =>
                digestFaces(typeIds, names, own, {
                  ...opts,
                  // The card behind each face shows her as THIS build had her.
                  at: b.digest,
                  mark: (slot) => {
                    const color = b.changed.get(slot);
                    return color ? <ChangedDot color={color} /> : null;
                  },
                })
              }
              nowMs={buildsAt.option.nowMs}
              // The newest build is what a plain click on the row already
              // seeds — said here so the two are visibly the same pick.
              status={
                i === 0 ? (
                  <StatusMark
                    icon={<ScheduleRounded />}
                    label={t("fightSeed.newestBuild")}
                    detail={t("fightSeed.newestBuildTip")}
                  />
                ) : undefined
              }
              tip={t("fightSeed.pickBuild")}
              tipDetail={
                b.changed.size > 0
                  ? t("fightSeed.buildChanged", { count: b.changed.size })
                  : t("fightSeed.buildTip")
              }
              // A BUILD COMMITS ON ONE CLICK, unlike the rows that lead to
              // it. Those select because there is a choice still open — which
              // fight, which team — and the footer's press is where it is
              // settled. This list asked one question ("which gear?") off a
              // chevron, and a click has answered it: there is nothing left
              // to confirm, and a double click cannot reach a submenu that
              // shuts on the first one anyway.
              selected={pickedKey != null && pickedKey === b.digest.key}
              onClick={() => {
                setBuildsAt(null);
                // The BUILD's own fight and team, so the enemy is aimed from
                // the same capture the gear came from — one fight, one answer.
                commitPick(b.pick);
              }}
            />
          ))}
        </PickMenu>
      )}
    </>
  );
}

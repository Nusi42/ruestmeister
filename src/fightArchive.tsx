/**
 * A RECORDED FIGHT AS A ROW — what the past-battle lists share: how a fight is
 * titled and told apart (`fightLabel`, `fightTitle`, `fightEnemies`), whose
 * faces it draws (`useFightFaces`), which consecutive fights are one row
 * (`groupFights`), what a typed filter matches (`matchesFight`), and the row
 * itself (`FightDigestRow`, the app's one `PickMenuRow`).
 *
 * The lists are `FightSeedMenu`'s (`optimizer/fightSeed.tsx`): the Optimizer's
 * and the Teams page's "from a past battle", and the Battle screen's Past
 * battle tab. They read `index.json` only (through `fightArchiveList`), so
 * they stay instant however deep the archive is; a fight's full capture is
 * loaded only when one is actually opened.
 */
import Stack from "@mui/material/Stack";
import { useCallback, useMemo, type ReactNode } from "react";
import { type FightDigest, type RosterChamp } from "./api";
import {
  BossMark,
  OutcomeMark,
  PickMenuRow,
  type PickAction,
  whenLabel,
  WhenTip,
} from "./components";
import { arenaOfPlace, noNumbers } from "./faceCard";
import { fightPlaceLabel, placeOfStageId } from "./fightPlace";
import { champHit } from "./heroKind";
import { useT, type TranslateFn } from "./i18n";
import { FaceStrip, FitFaceStrip } from "./rosterPicker";
import { CONTROLS } from "./theme";

/**
 * HOW A FIGHT IS WORDED — one namer, every surface that offers a recorded
 * fight ("those 3 occurrences should all look
 * identical").
 *
 * The three lists — the Battle page's picker, the optimizer's seed menu and
 * the Teams page's — asked one question of one `FightDigest` and answered it
 * two ways: the seed menus titled a row by its PLACE, the Battle picker by
 * whoever was fought. A fight that reads one way in one list and another way
 * in the other is a bug waiting to be reported, so the wording lives here and
 * the surfaces only decide what picking a row DOES.
 *
 * A fight is titled by WHERE it ran, because that is how one is remembered —
 * except in the three arenas, which are one place with hundreds of fights in
 * it. There, "Arena" names nothing the user can tell apart, so the row is
 * titled by WHO was across from it — and as faces
 * rather than names, the same way the team is. The enemy names then ride the
 * detail line, which is where the place would otherwise have been.
 */
export function fightLabel(t: TranslateFn, f: { stageId: number; enemies: string[] }): string {
  // A CONTROL has one line and no faces, so it needs the most telling words
  // this fight has: where it ran, or — for a capture whose setup was never
  // recorded — who was in it. "Place not recorded" is an honest ROW title
  // (the faces beside it carry the identity) and a useless button.
  //
  // Takes the two FIELDS rather than a whole digest, so the Battle picker can
  // name the fight on screen from the recorder's own row (`FightMeta`, which
  // carries the same `stage_id`) before the archive digests are read — same
  // words either way, which is the whole point of naming in one place.
  return f.stageId > 0
    ? (fightPlaceLabel(t, f.stageId) ?? t("fightSeed.noPlace"))
    : f.enemies.join(" · ") || t("archive.unknownEnemies");
}

export function fightTitle(t: TranslateFn, f: FightDigest): string {
  // WHERE, always — the arenas included. An arena row used to be titled by
  // its opponents, because "Arena" tells two of them apart and the names were
  // the only other thing the row had; now every row draws the opponents as
  // faces on the line below, so the title can go back
  // to being the one thing it means everywhere.
  return fightPlaceLabel(t, f.stageId) ?? t("fightSeed.noPlace");
}

/** Who was fought, in words — the row's detail line, and the fallback title
 *  for a capture with no enemy the corpus can draw. */
export function fightEnemies(t: TranslateFn, f: FightDigest): string {
  return f.enemies.join(" · ") || t("archive.unknownEnemies");
}

/** Draws one side of a fight as portraits. `own` picks the team's geometry
 *  (six faces, the larger portrait) over the opponents'.
 *
 *  `mark` is a per-SLOT mark hung under a face — the seed menu's build list
 *  dots the champions whose gear differs from the newest build. Absent
 *  everywhere else, which is every other strip. */
export type FightFaces = (
  typeIds: number[],
  names: string[],
  own: boolean,
  opts?: {
    /** A mark hung under the face of board slot `slot` — the seed menu's
     *  build list dots the champions whose gear differs from the newest
     *  build. By slot: two of one champion can differ. */
    mark?: (slot: number) => ReactNode | null;
    /** THE FIGHT ITSELF, so a face's hover card can show the champion as she
     *  was THEN — her gear, her sheet, her relic at that moment — instead of
     *  as she is today. Absent (an old capture, or a
     *  list that has no digest to hand), the face opens what a battle
     *  without numbers shows (`noNumbers`), never her account copy. */
    at?: FightDigest;
    /** The fight's stage: an arena's names that arena, so a face without
     *  numbers opens her average there (`noNumbers`). */
    stageId?: number | null;
  },
) => ReactNode;

/**
 * A fight's champions as FACES, resolved against the roster — one resolver,
 * every list ("the champ icon borders are not matching
 * their rarity ... u seem to have duplicated code there").
 *
 * A digest carries hero TYPE ids and nothing else, so a strip built straight
 * off one draws bare art: no rarity ring, no stars. The seed menus joined
 * those ids to the roster and handed the row the result, which is why THEIR
 * portraits were framed and the Battle picker's were not — the join lived at
 * two of the three call sites and nowhere near the row that needs it.
 *
 * A champion the account still has is drawn from her ROSTER row, ring and
 * all; anyone else — sold since, never owned, or simply an opponent — from
 * the shipped art by the type id and name the capture kept.
 *
 * The ROSTER comes from the caller, and the resolver is made ONCE PER LIST.
 * Neither is a style choice: `useAccount` has no in-flight guard, so every
 * mount of it fires its own `storeGet` plus a 20 000-row `heroSearch` and
 * decodes the account again (the file says so itself, above `peekAccount`).
 * Reading it inside `FightDigestRow` therefore meant one full account decode
 * PER ROW — forty on a single menu open, on the main thread. That is what
 * emptied the Teams list, threw on the Optimizer and made the Battle picker
 * crawl. Every caller already holds a roster.
 */
export function useFightFaces(roster: readonly RosterChamp[]): FightFaces {
  // By TYPE id: that is the only handle a capture carries.
  const byType = useMemo(() => new Map(roster.map((r) => [r.typeId, r])), [roster]);
  // The copy the fight named, where it did: two of one champion are two rows.
  const byId = useMemo(() => new Map(roster.map((r) => [r.id, r])), [roster]);
  return useCallback(
    (typeIds, names, own, opts) => {
      if (typeIds.length === 0) return undefined;
      // EXACT type id, never `fightBoardSlots`' matcher. That one deliberately
      // also matches ascension VARIANTS (`sameChamp` divides the type id) so a
      // seeded team can be built from the copy the account actually has; for a
      // PORTRAIT it would draw one champion wearing another's face and name,
      // which is worse than the plain art. Seeding and drawing want different
      // strictnesses from one join, so only seeding uses it.
      //
      // The opponents never join at all: they were never on this account.
      const champs = typeIds.map((typeId, i) => {
        const heroId = (own && opts?.at?.allyHeroIds?.[i]) || 0;
        const named = byId.get(heroId);
        return (
          (named?.typeId === typeId ? named : null) ??
          // A copy named but not on the account is a co-op mate's (or gone):
          // never our own copy of her.
          (own && !heroId ? byType.get(typeId) : null) ?? { typeId, name: names[i] ?? null }
        );
      });
      // OURS OVERLAP to the room the row gives them:
      // in a window narrower than the row's tracks, the face cell shrinks —
      // inside a menu MUI's own MenuItem rule outranks `FACE_SLOT`'s floor —
      // and a strip of six spilled out of it and was cut at the row's edge.
      // The opponents' line has a reserved width of its own.
      const Strip = own ? FitFaceStrip : FaceStrip;
      return (
        <Strip
          {...(own ? { end: true } : { count: CONTROLS.enemyFaceCount })}
          champs={champs}
          size={own ? CONTROLS.avatar.pickRow : CONTROLS.avatar.pickRowEnemy}
          // BATTLE FIRST (docs/face-cards.md): every face is this fight's
          // slot as it began, either side — two of one champion wore two
          // builds, so by slot. Where the capture kept nothing on her, the
          // card falls to what a battle without numbers shows, never her
          // account copy.
          sourceOf={(c, i) => ({
            k: "fight",
            at: opts?.at,
            ally: own,
            slot: i,
            heroId: own && c.id != null && c.id > 0 ? c.id : undefined,
            else: noNumbers(c.typeId, own ? "ours" : "theirs", {
              arena: arenaOfPlace(opts?.stageId ? placeOfStageId(opts.stageId) : null),
            }),
          })}
          markOf={opts?.mark ? (_, i) => opts.mark?.(i) ?? null : undefined}
        />
      );
    },
    [byType, byId],
  );
}

/**
 * CONSECUTIVE fights a surface cannot tell apart, folded into one row.
 *
 * Ten dungeon farm runs with the same team on the same stage are ten rows
 * that seed exactly the same team at exactly the same place — the seed menus
 * pass nothing else to `onPick` — so nine of them are a wall to scroll past
 * for no choice gained ("if consecutive [fights] in that
 * drop down dont provide any new value for that screen they live in, we do
 * not need to show each of them").
 *
 * CONSECUTIVE only, never across the list: a run of farming is one thing that
 * happened, and folding two sittings a week apart would hide WHEN. The rows
 * are newest-first, so a group is one uninterrupted stretch.
 *
 * The fold KEY is what the surface can act on, which is why it is a parameter:
 * every past-battle list folds by `historyKey` (the team and the place, or
 * the farm run that played it); a team's own list folds nothing. A key that
 * included the outcome would not fold the farm run at all, since a loss in
 * the middle of nine wins is the same team at the same place.
 *
 * The GROUP's row is the newest fight in it — the one a click should open —
 * and the rest survive as the range the row reports.
 */
export type FightGroup = {
  /** The newest fight of the run: what the row draws and what a pick opens. */
  head: FightDigest;
  /** Every fight folded in, newest first, `head` included. */
  all: FightDigest[];
};

export function groupFights(
  fights: readonly FightDigest[],
  keyOf: (f: FightDigest) => string | null,
): FightGroup[] {
  const out: FightGroup[] = [];
  let lastKey: string | null = null;
  for (const f of fights) {
    const key = keyOf(f);
    // A null key is "never fold this one" — it opens a group of its own and
    // closes it, so the fight after it cannot join the fight before it.
    if (key != null && key === lastKey) {
      out[out.length - 1]!.all.push(f);
    } else {
      out.push({ head: f, all: [f] });
    }
    lastKey = key;
  }
  return out;
}

/** Does a fight answer to what was typed? The three things a fight is ever
 *  looked up by — who was fought, who fought it, and where it ran — matched
 *  the same way in every list that offers one, so a search that finds a fight
 *  in the Battle picker finds it in the seed menus too.
 *
 *  `fold` is the ACTIVE language's fold, never `toLowerCase()`: Turkish maps
 *  I → ı, so a reader typing the word printed on a row would not match it.
 *  `q` is already folded by the caller. `team` lets a surface that joined the
 *  roster match the names it actually drew. */
export function matchesFight(
  t: TranslateFn,
  fold: (s: string) => string,
  q: string,
  f: FightDigest,
  team?: string,
): boolean {
  return (
    fold(fightTitle(t, f)).includes(q) ||
    fold(fightEnemies(t, f)).includes(q) ||
    fold(team ?? f.allies.join(" · ")).includes(q) ||
    fightHasChampId(q, fold, f)
  );
}

/** Whether a champion's whole id finds the fight, on either side: her type
 *  id (or her kind's base), or our copy's roster id (`champHit`). Not a unit
 *  id: those count 0, 1, 2… in every battle, so "3" would find them all.
 *  A digest older than these lists (and the mock's) has none of them. The
 *  archive's own filter, in Rust (`FightFilter::matches`), matches the same. */
export function fightHasChampId(q: string, fold: (s: string) => string, f: FightDigest): boolean {
  const byId = (typeIds: number[] | undefined, ids: (i: number) => number[]) =>
    (typeIds ?? []).some((typeId, i) => champHit(q, fold, { names: [], typeId, ids: ids(i) }));
  return (
    byId(f.allyTypeIds, (i) => (f.allyHeroIds?.[i] ? [f.allyHeroIds[i]] : [])) ||
    byId(f.enemyTypeIds, () => [])
  );
}

/**
 * ONE recorded fight as a pick row — the anatomy every surface that offers a
 * fight draws: the team as faces, where it ran as the name, WHO WAS FOUGHT as
 * faces on the line below it, the outcome and boss as marks, when over the
 * turn count.
 *
 * Shared rather than copied: the archive browser, the
 * Battle page's picker and both seed menus ask the same question of the same
 * `FightDigest`, so everything that differs between them — whether the row
 * sits in a menu or a dialog, what picking it does, whether it carries a
 * trailing action — is a prop, and nothing else is.
 *
 * The opponents are PORTRAITS, under the place, on every kind of fight ("I want the opposing champ icons below the area title, for
 * all stages"). They were names on the detail line, which ran to an ellipsis
 * on any real arena team and told a reader nothing at a glance; faces are the
 * same answer the team's own strip already gives, and the row simply stands a
 * little taller for it. Both sides resolve through `useFightFaces`, so a
 * champion still owned wears her rarity ring in every list.
 */
export function FightDigestRow({
  fight: f,
  folded,
  faces,
  nowMs,
  selected,
  status,
  tip,
  tipDetail,
  actions,
  submenu,
  submenuSlot,
  onHoverNoSubmenu,
  onClick,
  onDoubleClick,
}: {
  fight: FightDigest;
  /** The fights this row stands for when consecutive ones were FOLDED
   *  (`groupFights`) — `fight` is the newest of them. One fight, or none,
   *  draws the row exactly as before; two or more turn the turn count into a
   *  range, the clock into a span and the outcome into a tally, because that
   *  is the whole of what the nine hidden rows still had to say. */
  folded?: readonly FightDigest[];
  /** The list's own face resolver, from `useFightFaces` — taken as a prop
   *  rather than called here because that hook decodes the whole account, and
   *  a row that called it would do so once per row. */
  faces: FightFaces;
  /** The clock the row's time is measured against — one per list, so rows
   *  either side of a midnight tick cannot disagree about "today". */
  nowMs: number;
  selected?: boolean;
  /** Overrides the outcome marks — the picker draws a waiting mark on the
   *  fight being fought, which nothing has decided yet. */
  status?: ReactNode;
  /** Replaces the team-names hover, for a surface with more to say. */
  tip?: string;
  tipDetail?: string;
  actions?: PickAction[];
  /** The row opens another list — a tight chevron at its trailing edge (the
   *  seed menu's builds). Passed straight to the shared row. */
  submenu?: { label: string; detail?: string; onOpen: (anchor: HTMLElement) => void };
  /** The list HAS submenu rows, so this row reserves that column even without
   *  a chevron of its own. */
  submenuSlot?: boolean;
  /** Hovering a row with no submenu shuts whatever a sibling opened. */
  onHoverNoSubmenu?: () => void;
  onClick?: () => void;
  /** A DOUBLE CLICK on the row — a host that selects on a click and commits
   *  from its own press uses it as the fast path that does both. */
  onDoubleClick?: () => void;
}) {
  const t = useT();
  const when = whenLabel(t, f.startedMs, nowMs);
  const enemies = fightEnemies(t, f);
  const enemyFaces = faces(f.enemyTypeIds, f.enemies, false, { stageId: f.stageId });
  // The ALLY strip is drawn against THIS fight, so every face's hover card
  // shows the champion as she was in it — her gear, her sheet, her relic.
  const allyFaces = faces(f.allyTypeIds, f.allies, true, { at: f, stageId: f.stageId });
  // What the FOLDED fights still have to say. `head` is the newest, so the
  // run began at the oldest one's clock and the row spans the two.
  const run = folded && folded.length > 1 ? folded : null;
  const oldest = run?.[run.length - 1];
  const turns = run?.map((d) => d.turns).filter((n) => n > 0) ?? [];
  const lo = turns.length ? Math.min(...turns) : 0;
  const hi = turns.length ? Math.max(...turns) : 0;
  const won = run?.filter((d) => d.victory === true).length ?? 0;
  const lost = run?.filter((d) => d.victory === false).length ?? 0;
  // A row that stands for ONE FARM RUN says so: its battles may have had
  // different teams (the farm swaps champions as they level), so "Farm:"
  // names what ties them. A row drawn without `folded` is one battle of a
  // list that opened, and keeps its place as its name.
  const farmRun =
    f.farmRunId != null &&
    folded != null &&
    folded.length > 0 &&
    folded.every((d) => d.farmRunId === f.farmRunId);
  return (
    <PickMenuRow
      selected={selected}
      // The team who fought it, joined against the roster so an owned
      // champion wears her rarity ring. A champion the account no longer has
      // keeps her PLACE, drawn from the shipped art by the type id and name
      // the capture kept — not a ghost slot: the capture knows who she was,
      // and `champion.gone` is for a roster id that resolves to
      // nobody, which a type id never does. A digest from before type ids
      // were stored has no strip at all, and then the names ride the detail
      // line instead.
      faces={allyFaces}
      // Where it ran is the row's name — a fight is remembered by its place.
      title={farmRun ? t("archive.farmRun", { place: fightTitle(t, f) }) : fightTitle(t, f)}
      // WHO WAS FOUGHT, under the place: portraits where the capture carries
      // enemy type ids, the names where it does not (an older capture, and
      // the names are all it has). The team's own names appear here only
      // when its strip could not be drawn at all — otherwise they would be
      // the faces said twice.
      // Joined with `filter(Boolean)` like every other separated line here:
      // a capture that kept neither type ids nor ally names would otherwise
      // open with a bare separator (" · Opponent not recorded").
      detail={
        enemyFaces ??
        (f.allyTypeIds.length > 0
          ? enemies
          : [f.allies.join(" · "), enemies].filter(Boolean).join(" · "))
      }
      status={
        status ?? (
          <>
            {/* A FOLDED run reports its tally instead of one outcome: nine
                wins and a loss is the fact the hidden rows carried, and a
                single tick would be a claim about only the newest. The mark
                is the majority verdict; its hover has both counts. */}
            {run
              ? (won > 0 || lost > 0) && (
                  // A run that went ONE way keeps that way's glyph; a run
                  // that went both ways takes the neutral one,
                  // because a tick would be a claim about only
                  // the fights that were won. The counts are the hover — the
                  // status track holds one word badge and one glyph, and the
                  // boss mark beside this is the glyph.
                  <OutcomeMark
                    victory={won > 0 && lost > 0 ? null : won > 0}
                    detail={t("archive.runTally", { won, lost })}
                  />
                )
              : /* Victory is genuinely unknown on a capture with no turns to
                 judge by, so it shows nothing rather than guessing. The tick
                 and the cross are the seed menu's own marks — one outcome,
                 one look, every surface. */
                f.victory != null && <OutcomeMark victory={f.victory} />}
            {f.hasBoss && <BossMark />}
          </>
        )
      }
      // A run SPANS: the oldest fight's stamp over the newest's, so "when"
      // stays one cell and still says the whole stretch.
      when={run ? t("archive.runSpan", { count: run.length }) : when.short}
      whenTip={
        run && oldest ? (
          <Stack component="span">
            <span>
              {t("archive.runSpanTip", {
                count: run.length,
                from: whenLabel(t, oldest.startedMs, nowMs).full,
                to: when.full,
              })}
            </span>
            <WhenTip ms={oldest.startedMs} />
            <WhenTip ms={f.startedMs} />
          </Stack>
        ) : (
          <WhenTip ms={f.startedMs} />
        )
      }
      // The turn count becomes a RANGE over a folded run — the one number
      // that genuinely differed between the fights it stands for.
      count={
        run && hi > 0
          ? lo === hi
            ? t("fightSeed.turns", { turns: hi })
            : t("archive.turnRange", { lo, hi })
          : f.turns > 0
            ? t("fightSeed.turns", { turns: f.turns })
            : undefined
      }
      // NO default hover. The row used to repeat both sides as names, which
      // is the one thing the portraits already answer — every face carries
      // its champion's name, so the plate said a second time, in one run-on
      // line, what hovering the face itself says precisely.
      // A surface with something ELSE to say still says it: the
      // seed menus explain what picking the row would build.
      tip={tip}
      tipDetail={tipDetail}
      actions={actions}
      submenu={submenu}
      submenuSlot={submenuSlot}
      onHoverNoSubmenu={onHoverNoSubmenu}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
    />
  );
}

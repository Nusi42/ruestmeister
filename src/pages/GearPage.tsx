// Gear — the ownership screen (proposal §4): every piece on the account on
// the shared SFC browsing surface (`gearGrid`: set accordions over a
// virtualized card grid; paging retired). Run
// verdicts stay on the optimizer's Candidates panel — they are per run
// config; this page shows what you OWN. Sell decisions are the
// SellfileCreator's job (the sell/never-sell lens
// that used to sit in the filter bar is gone). What this page DOES do with
// a selection is stage it for sale in the game (`sellStage.tsx`): tick the
// pieces in the game's own sell screen and leave the Sell button to the user.
//
// Filtering is the shared gear catalog (`src/filters/gearDims`): this page
// owns no filter plumbing, only the surface key its state retains under.
import { nameWithCopy } from "../copyMarks";
import { useEffect, useMemo, useState } from "react";
import Alert from "@mui/material/Alert";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import {
  CollectionHeader,
  collectionSummary,
  FILL_HEIGHT,
  FilterBar,
  PageLoading,
  IconPopover,
  useNowMs,
  ViewTabs,
} from "../components";
import MoreHorizRounded from "@mui/icons-material/MoreHorizRounded";
import { useWindowShape } from "../responsive";
import { sameValue, useFilterSet } from "../filters/core";
import { usageBucket } from "../usage";
import {
  GEAR_CATALOG,
  GEAR_DIMS,
  GEAR_SECTIONS,
  familyOfSlot,
  gearFamily,
  type GearFamily,
  GearFamilyToggles,
  type GearFilterCtx,
  gearTags,
  gearImproveChance,
  gearImproveView,
  type WearerIndex,
  splitWearerKey,
  wearerKey,
  pieceSourceIndex,
  setsOn,
} from "../filters/gearDims";
import { useT } from "../i18n";
import { useSavedFilters } from "../filters/presets";
import { usePruneTagFilter } from "../filters/tagFilter";
import {
  useImproveChances,
  useSfcMode,
  useSfcVerdicts,
  verdictIndex,
} from "../filters/sfcVerdicts";
import { useApp } from "../state";
import {
  GearAccordionGrid,
  type GearCell,
  type GearGridView,
  GearSelectionActions,
} from "../optimizer/gearGrid";
import type { GearStats } from "../gearStats";
import {
  type AccountData,
  pieceIndex,
  rosterRows,
  type Tags,
  teamMemberIds,
  teamSavedPieces,
  usedTags as usedTagsOf,
} from "../optimizer/model";
import { WearerDialog } from "../wearerDialog";
import type { TranslateFn } from "../i18n";
import { useAccount } from "../optimizer/useAccount";
import {
  api,
  DEFAULT_GEAR_FAMILY_EXCLUSIVE,
  DEFAULT_GEAR_SHOW_SFC_VERDICT,
  type HeroRow,
} from "../api";
import {
  sellGuardOf,
  SellMirrorKept,
  SellStageControls,
  usePublishNavMirror,
  useSellMirror,
} from "../sellStage";
import { UpgradeRunControls } from "../upgradeRun";
import {
  subjectOfEpochKey,
  useKeyedResult,
  useRetainedState,
  useStableCallback,
} from "../uiSession";
import { CONTROLS } from "../theme";

/** The grid's selection before it has reported one — a constant, so the
 *  memo behind Mirror's split does not rebuild on every render. */
const NO_SELECTION: readonly number[] = [];

/** The session key this screen retains under — its grid's selection and
 *  scroll, and the SFC push that selection last adopted. Named once so the
 *  two cannot drift onto different keys. */
const GEAR_RETAIN_KEY = "gearPage";

/**
 * The screen's shell: it does nothing but wait for the account.
 *
 * The body is a SEPARATE component that takes a non-null `data`, so every
 * piece of state below — the filter set, the accordion's scroll offset, the
 * selection — is born with the real collection in hand. Built inline instead,
 * the whole screen mounted once against an EMPTY piece list while the store
 * answered: the grid painted unfiltered, the filter counted nothing, and the
 * arriving data rebuilt the lot, which threw away the scroll position and
 * flashed the unfiltered list on the way. The
 * Champions screen never had the problem because `ChampTable` sits behind
 * exactly this guard. The sellfile's verdicts are a second such gate, inside
 * the body (see there).
 */
export default function GearPage({ hidden = false }: { hidden?: boolean }) {
  // ONE `useAccount()` for the screen, its parts handed down. Calling the
  // hook again in the body would give that component its OWN `data` state:
  // `saveTags` calls `setData` on the instance it was taken from, so a
  // tag written through the body's copy left this one — and everything
  // rendered from it — showing the pre-edit account.
  const { data, pending, heroOf, saveTags, saveGearStats } = useAccount();
  const t = useT();
  // Hidden = mounted for Mirror's sake behind another page (see App). It
  // renders nothing at all rather than a hidden box: the waiting alerts have
  // no machinery worth keeping alive, and only the body below carries
  // Mirror. `display: none` on the body — never an early return past it —
  // because unmounting is exactly what this is here to avoid.
  if (!data) {
    if (hidden) return null;
    return pending ? (
      <PageLoading label={t("gearPage.loading")} />
    ) : (
      <Alert severity="info">{t("gearPage.syncFirst")}</Alert>
    );
  }
  return (
    <GearScreen
      data={data}
      heroOf={heroOf}
      saveTags={saveTags}
      saveGearStats={saveGearStats}
      hidden={hidden}
    />
  );
}

/** This screen's filter surface — the key `useFilterSet` retains its values
 *  under. */
const GEAR_SURFACE_KEY = "gearPage";

function GearScreen({
  data,
  heroOf,
  saveTags,
  saveGearStats,
  hidden = false,
}: {
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
  saveTags: (tags: Tags) => void;
  saveGearStats: (stats: GearStats) => void;
  /** Mounted behind another page, only so Mirror keeps driving the game. */
  hidden?: boolean;
}) {
  const t = useT();
  const nowMs = useNowMs();
  // What the accordion knows and the header states: group count + collapse
  // all. `setGridView` is referentially stable, so reporting it costs no
  // extra render loop.
  const [gridView, setGridView] = useState<GearGridView | null>(null);

  const { config, syncEpoch, sellfileEpoch, sfcSelection } = useApp();
  // The pieces of the builds an agent locked, for the sell guard. Keyed on
  // the sync epoch so a fresh sync re-reads it, and RETAINED across the
  // re-read by account: read as empty for the refetch window, the guard was
  // blind exactly while Mirror was ticking. A read
  // that fails keeps the last answer for the same reason.
  const [readNeverSell, writeNeverSell] = useKeyedResult<number[]>({
    subjectOf: subjectOfEpochKey,
  });
  const neverSellKey = `${data.accountId}|${syncEpoch}`;
  useEffect(() => {
    let live = true;
    api
      .optimizerSellCandidates(data.accountId)
      .then((r) => live && writeNeverSell(neverSellKey, r.neverSell))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [data, neverSellKey, writeNeverSell]);
  const neverSell = readNeverSell(neverSellKey);
  const guardTeams = config?.gear.guard_team_gear;
  const { tags, teams } = data;
  const sellGuard = useMemo(
    () => sellGuardOf({ tags, teams }, neverSell ?? [], guardTeams),
    [tags, teams, neverSell, guardTeams],
  );
  const familyExclusive = config?.gear.family_exclusive ?? DEFAULT_GEAR_FAMILY_EXCLUSIVE;
  // What SellfileCreator's last uploaded sellfile says about each piece of
  // the account THIS page shows. Re-read on the sync epoch so gear read AFTER
  // the upload is judged too.
  const {
    lookup: sfcVerdict,
    pieceLookup: sfcPiece,
    verdicts: sfcVerdicts,
    hasSafeguards: sfcHasSafeguards,
    settled: sfcSettled,
  } = useSfcVerdicts(data.accountId, syncEpoch, sellfileEpoch);
  // What Sell and upgrade's plan judges with: the verdicts and the guard
  // this page's cards and sell buttons read, so the plan never fetches its own.
  const upgradeSellfile = useMemo(
    () => (sfcVerdicts ? { verdicts: verdictIndex(sfcVerdicts), guard: sellGuard } : null),
    [sfcVerdicts, sellGuard],
  );
  // The engine's improvement chance costs several times a verdict, so it is
  // read only while a control for it is in use. The controls live in the
  // filter, which is built from the context below — hence the state, set from
  // the filter's own values once it exists.
  const [chancesOn, setChancesOn] = useState(false);
  const { chance: improveChance, error: improveError } = useImproveChances(
    data.accountId,
    syncEpoch,
    sellfileEpoch,
    chancesOn,
  );
  // SFC pushes its gear selection whenever someone clicks in the creator's
  // own inspector; mirror it here. The listening is the APP's (`state.tsx`) —
  // a push lands whatever page is showing, and this screen ADOPTS the last
  // one, so a selection made while the user was elsewhere is waiting for
  // them here rather than lost.
  const applySfcSelection = gridView?.setSelection;
  // Which push has been adopted, so the effect can tell one this screen has
  // not seen from the one it applied and the user has since ticked away
  // from. RETAINED under the grid's own key, because the selection it guards
  // is: the grid restores the user's ticks across a remount, so an epoch
  // that reset to 0 here would re-apply an already-adopted push over them —
  // the very "ticked away from" case this counter exists to exclude. A push
  // that landed while the screen was away has a HIGHER epoch than the
  // retained one, so it still applies on mount, which is the point.
  const [adoptedSfcEpoch, setAdoptedSfcEpoch] = useRetainedState<number>(
    `${GEAR_RETAIN_KEY}:sfcEpoch`,
    () => 0,
  );
  // Applied further down, once the filter set exists — a push of a family the
  // screen is not showing has to move the filter onto it first (`applyPush`).
  // The APPLIER when one is pending, null otherwise: one predicate, so the
  // effect cannot drift from the condition that gates it.
  const pushPending = sfcSelection.epoch === adoptedSfcEpoch ? null : applySfcSelection;
  const sourceOf = useMemo(() => pieceSourceIndex(data.champions), [data.champions]);
  const pieces = data.pieces;
  // ONE vault index for the screen — the sell guard, Mirror and the upgrade
  // plan all resolve ids through it.
  const pieceById = useMemo(() => pieceIndex(pieces), [pieces]);
  // Mirror is the SCREEN's, not the header row's: it decides the grid's
  // selection mode (single while it follows the game's taps), so it must
  // outlive the header's actions, which come and go with the grid's view.
  // Retained under the screen's key like the selection it mirrors.
  const narrow = useWindowShape().narrow;
  const mirror = useSellMirror({
    // Every tick, hidden ones too — see `GearGridView.ticked`.
    selection: gridView?.ticked ?? NO_SELECTION,
    pieceById,
    sfcPiece,
    guard: sellGuard,
    // The same feed the effect above applies the ids from — Mirror reads it
    // for the sell/view INSTRUCTION riding with them (we announce SFC's
    // `autoSellSupported`), and acts once the selection has caught up.
    sfcSelection,
    onGameSelect: useStableCallback((id: number) => gridView?.reveal(id)),
    onGameSelection: useStableCallback((ids: number[]) => gridView?.setSelection(ids)),
  });
  // The rail shows Mirror and the counts while the creator is on screen.
  usePublishNavMirror(mirror);
  const setsPresent = useMemo(() => setsOn(pieces), [pieces]);
  const hasInboxGear = useMemo(() => pieces.some((p) => p.inbox), [pieces]);
  const usedTags = useMemo(
    () =>
      usedTagsOf(
        tags,
        "gear",
        pieces.map((p) => p.id),
      ),
    [tags, pieces],
  );
  const wearers = useMemo(
    () => wearerIndex(data, heroOf, saveTags, t),
    [data, heroOf, saveTags, t],
  );
  const ctx = useMemo<GearFilterCtx>(
    () => ({
      t,
      wearers,
      setsPresent,
      sourceOf,
      familyExclusive,
      hasInboxGear,
      tags,
      usedTags,
      sfcVerdict,
      sfcFile: sfcVerdicts ? { receivedMs: sfcVerdicts.receivedMs } : null,
      sfcHasSafeguards,
      improveChance,
      improveError,
      usageOf: (p) => usageBucket(data.usage.pieces.get(p.id)?.lastMs ?? 0, nowMs),
    }),
    [
      t,
      data.usage,
      nowMs,
      wearers,
      sfcHasSafeguards,
      setsPresent,
      sourceOf,
      familyExclusive,
      hasInboxGear,
      tags,
      usedTags,
      sfcVerdict,
      sfcVerdicts,
      improveChance,
      improveError,
    ],
  );
  // The gear filter RETAINS for the app's lifetime —
  // leaving the screen and coming back finds it as left.
  const filter = useFilterSet(GEAR_SURFACE_KEY, GEAR_DIMS, GEAR_SECTIONS, ctx, pieces);
  // The saved filters for this vocabulary — the bar hangs them off the
  // Filter button's right-click.
  const saved = useSavedFilters(GEAR_CATALOG, filter);
  const improveView = filter.get(gearImproveView);
  const wantChances = filter.get(gearImproveChance).size > 0 || improveView.size > 0;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect, react-you-might-not-need-an-effect/no-derived-state -- the filter is built from the context that carries the figure, so what it reads can only be mirrored after it exists
    setChancesOn(wantChances);
  }, [wantChances]);
  // A tag deleted (or hidden, or lifted off the last piece) drops out of
  // this retained filter with its toggle — see `usePruneTagFilter`.
  usePruneTagFilter(gearTags, usedTags, filter.get, filter.set, pieces);

  // WHICH RULE DECIDED THIS PIECE, without having to ask first.
  // This screen is where keeping and selling is decided, so the
  // name of the recipe — or the safeguard — that made a piece a keep or a
  // sell is the answer it exists to give. Reading it used to mean engaging
  // all three verdict toggles, which is the long way round to a caption.
  //
  // It touches NO filter: the toggles stay where the user left them, the
  // counts do not move, and this only decides whether the card names its
  // rule. Off, the wash alone speaks, which is the earlier reading this
  // setting deliberately reverses for this one screen.
  const nameSfcRules = config?.gear.show_sfc_verdict ?? DEFAULT_GEAR_SHOW_SFC_VERDICT;

  // The creator's push becomes this screen's selection — and the family
  // filter has to be showing what it names, or the pieces land HIDDEN.
  //
  // The grid's `selection` counts only pieces it still SHOWS (by design: the
  // verbs act on what you can see). The family filter starts on artifacts
  // alone, so a push of accessories was checked-but-invisible: Mirror read an
  // EMPTY selection and synced that over the round the push had just staged,
  // taking every tick off again one at a time
  // ("SFC is toggled to sell, I select accessories, they get selected in game
  // and then deselected one by one").
  //
  // Showing what the push names is the honest move: the user asked, from the
  // creator, to act on these pieces. What "showing" means is Settings' call
  // (`family_exclusive`, the same rule the buttons beside the filter obey):
  //
  //   - one at a time — the filter BECOMES the push's families. A push of one
  //     family swaps to it, the way clicking that button would; only a push
  //     straddling both puts both on, because one tab cannot show it and
  //     dropping half a push the user explicitly made is worse;
  //   - together — the push only ever ADDS, so a screen already showing both
  //     is left alone and nothing the user was looking at disappears.
  const applyPush = filter.set;
  const shownFamilies = filter.get(gearFamily);
  useEffect(() => {
    if (!pushPending) return;
    setAdoptedSfcEpoch(sfcSelection.epoch);
    const pushed = new Set<GearFamily>();
    for (const id of sfcSelection.ids) {
      const piece = pieceById.get(id);
      if (piece) pushed.add(familyOfSlot(piece.slot));
    }
    // A push naming nothing this vault carries leaves the filter alone.
    if (pushed.size > 0) {
      const want = familyExclusive ? pushed : new Set([...shownFamilies, ...pushed]);
      if (!sameValue(want, shownFamilies)) applyPush(gearFamily, want);
    }
    pushPending(sfcSelection.ids);
  }, [
    pushPending,
    sfcSelection,
    setAdoptedSfcEpoch,
    shownFamilies,
    applyPush,
    pieceById,
    familyExclusive,
  ]);

  // The sellfile's verdict rides on every cell, NOT only on the filtered-to
  // ones: the wash is how the screen reads at a glance, so it paints whether
  // or not the keep/sell toggles are on.
  //
  // The rule NAME is different — it only earns its line once the user is
  // actually asking about sellfile verdicts (a toggle on). Unasked, the
  // colour already says everything, and a caption on all 8,000 cards is
  // noise.
  // How this surface reads the sellfile toggles — shared with the optimizer's
  // Candidates panel, which mounts the same section (`useSfcMode`).
  const { shown, namesRules: verdictsEngaged } = useSfcMode(filter, sfcPiece, nameSfcRules);
  // Sorting by the figure writes it too: an order nobody can read is a guess.
  const showChance = improveView.size > 0;
  const cells = useMemo<GearCell[]>(
    () =>
      shown(pieces).map(({ piece, sfc }) => ({
        piece,
        ...sfc,
        improveChance: showChance ? improveChance?.(piece) : undefined,
      })),
    [shown, pieces, showChance, improveChance],
  );

  // The SECOND gate, for the shell's reason: a retained verdict toggle narrows
  // by what the sellfile says, and until that answer is in hand the predicate
  // has nothing to narrow by — the grid painted the whole vault and then
  // redrew it filtered. It waits ONLY when a verdict
  // control is engaged (with none, the grid needs no verdict to paint), and
  // only for an account never answered for: a remount paints from the
  // previous answer at once, and so does a sync-epoch re-fetch — the poll
  // bumps the epoch whenever the store moves, and unmounting the screen (and
  // Mirror's state with it) on every bump was the "Gear screen reloads"
  // (see `useSfcVerdicts`'s `settled`).
  if (verdictsEngaged && !sfcSettled) {
    return hidden ? null : <PageLoading label={t("gearPage.loading")} />;
  }

  const actions = gridView != null && (
    <>
      {/* The live selection count, the roster's phrasing — tagging
                  is the card context menu's job, no Tags button up here. */}
      {gridView.selected > 0 && (
        <Typography variant="hint">{gridView.selected} selected</Typography>
      )}
      {/* The champion screen's selection verbs, on gear
                  — one component, shared with the optimizer's
                  piece inspector. */}
      <GearSelectionActions view={gridView} />
      {/* Stage the selection for sale in the game — two buttons
                  because the game sells artifacts and accessories in
                  separate rounds — plus the Mirror toggle. */}
      <SellStageControls mirror={mirror} data={data} heroOf={heroOf} />
      {/* The SECOND verb on the same selection. Ticking boxes is free
                  and reversible; a run spends silver one piece at a time, so
                  the ellipsis is load-bearing — this opens the plan, it does
                  not start upgrading. */}
      <UpgradeRunControls
        selection={gridView.selection}
        ticked={gridView.ticked}
        shown={gridView.shownIds}
        pieceById={pieceById}
        data={data}
        heroOf={heroOf}
        onSaveTags={saveTags}
        onSaveGearStats={saveGearStats}
        sellfile={upgradeSellfile}
      />
    </>
  );
  return (
    <Stack
      spacing={CONTROLS.gap.section}
      // Hidden takes it out of the layout entirely (the creator frame's own
      // rule), so a Gear screen kept alive for Mirror cannot touch the page
      // the user is actually looking at.
      sx={{ ...FILL_HEIGHT, ...(hidden && { display: "none" }) }}
    >
      {/* No title: the app bar already says "Gear"
          — its ⓘ carries what this heading used to explain. */}
      <CollectionHeader
        // Narrow, the selection and selling verbs stand behind
        // one glyph on the filter row — never two rows over the pieces.
        actions={narrow ? undefined : actions}
        filter={
          <FilterBar
            chips={filter.chips}
            summary={collectionSummary({
              shown: cells.length,
              total: data.pieces.length,
              noun: "noun.pieces",
              groups: gridView?.groups,
              t,
            })}
            onClearAll={filter.clearAll}
            saved={saved}
            quick={
              narrow && actions ? (
                <IconPopover
                  label={t("gearPage.actions")}
                  icon={<MoreHorizRounded fontSize="small" />}
                >
                  <Stack
                    direction="row"
                    sx={{ flexWrap: "wrap", alignItems: "center", gap: CONTROLS.gap.toolbar }}
                  >
                    {actions}
                  </Stack>
                </IconPopover>
              ) : (
                !familyExclusive && (
                  <GearFamilyToggles
                    value={filter.get(gearFamily)}
                    onChange={(v) => {
                      filter.set(gearFamily, v);
                      // One family shown while the game sells: the game's tab follows.
                      if (v.size === 1) mirror.pickFamily([...v][0]!);
                    }}
                    exclusive={familyExclusive}
                  />
                )
              )
            }
          >
            {filter.renderPanel()}
          </FilterBar>
        }
      />
      {familyExclusive && (
        <ViewTabs
          ariaLabel={t("gearPage.familyAria")}
          value={[...filter.get(gearFamily)][0] ?? "artifacts"}
          onChange={(v: GearFamily) => {
            filter.set(gearFamily, new Set([v]));
            mirror.pickFamily(v);
          }}
          tabs={[
            { value: "artifacts", label: t("filter.gear.artifacts") },
            { value: "accessories", label: t("filter.gear.accessories") },
          ]}
        />
      )}
      <GearAccordionGrid
        cells={cells}
        data={data}
        heroOf={heroOf}
        onSaveTags={saveTags}
        fill
        chanceFirst={improveView.has("sort")}
        viewKey={`${filter.key}:${improveView.has("sort")}`}
        // The screen's selection and scroll survive leaving it, the same way
        // its filter already does (session-only, like every retained state).
        retainKey={GEAR_RETAIN_KEY}
        // One piece at a time while Mirror follows the game's taps (see
        // `useSellMirror`); the usual pile otherwise.
        single={
          mirror.following ? t("sellStage.mirrorSingle", { mirror: t("sellStage.mirror") }) : null
        }
        onView={setGridView}
      />
      {/* What Mirror holds back, asked about from the warning beside its
          switch — here, at the screen, because the rail opens it too. */}
      <SellMirrorKept mirror={mirror} data={data} heroOf={heroOf} />
    </Stack>
  );
}

/** The Gear filter's wearer picks — `champ:<id>` and `team:<id>` keys,
 *  chosen in `WearerDialog`, resolved to pieces each time the filter runs. */
function wearerIndex(
  data: AccountData,
  heroOf: (typeId: number) => HeroRow | undefined,
  saveTags: (tags: Tags) => void,
  t: TranslateFn,
): WearerIndex {
  const rows = new Map(rosterRows(data.champions, heroOf).map((c) => [c.id, c]));
  const champOf = (id: number) => rows.get(id) ?? null;
  return {
    chipOf: (key) => {
      const { kind, id } = splitWearerKey(key);
      if (kind === "team") {
        const team = data.teams.teams[id];
        return team ? { label: team.name, color: team.color } : { label: t("filter.wearer.gone") };
      }
      const c = rows.get(Number(id));
      return {
        label: c
          ? c.name
            ? nameWithCopy(c.name, c)
            : t("filter.wearer.unnamed")
          : t("filter.wearer.gone"),
      };
    },
    hitOf: (keys, saved) => {
      const champs = new Set<number>();
      const pieces = new Set<number>();
      for (const key of keys) {
        const { kind, id } = splitWearerKey(key);
        if (kind === "champ") champs.add(Number(id));
        else if (kind === "team") {
          const team = data.teams.teams[id];
          if (!team) continue;
          if (saved) for (const pid of teamSavedPieces(team)) pieces.add(pid);
          else for (const h of teamMemberIds(team)) champs.add(h);
        }
      }
      return (p) => pieces.has(p.id) || (p.owner != null && champs.has(p.owner));
    },
    picker: (keys, onPick, onClose) => {
      const picked = [...keys].map(splitWearerKey);
      return (
        <WearerDialog
          data={data}
          heroOf={heroOf}
          champOf={champOf}
          initial={{
            champs: picked.flatMap((k) => (k.kind === "champ" ? [Number(k.id)] : [])),
            teams: picked.flatMap((k) => (k.kind === "team" ? [k.id] : [])),
          }}
          onPick={(p) =>
            onPick(
              new Set([
                ...p.champs.map((id) => wearerKey("champ", id)),
                ...p.teams.map((id) => wearerKey("team", id)),
              ]),
            )
          }
          onClose={onClose}
          onSaveTags={saveTags}
        />
      );
    },
  };
}

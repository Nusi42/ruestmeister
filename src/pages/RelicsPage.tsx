// Relics — the account's relics and gemstones, synced live from the game.
// Four tabs: Relics (the cards, and a rail to
// level up, rank up or grow the picked one), Gemstones (tick them for sale in
// the game), Rules (Keep · Food · Sell as sentences) and Ledger (the plans,
// what they need per rank, and one run that grows them all). Every write is
// checked against the game's own rules in the backend before anything is
// sent, and the account is read again after. The game's rules behind every
// number: docs/reference/data/relic-upgrade.md.
import { useCallback, useEffect, useMemo, useState } from "react";
import Alert from "@mui/material/Alert";
import Stack from "@mui/material/Stack";
import DiamondRounded from "@mui/icons-material/DiamondRounded";
import Inventory2Rounded from "@mui/icons-material/Inventory2Rounded";
import { api, type RelicInventory, type RelicStorageKind, type TickedNow } from "../api";
import { uiMsgFromError } from "../appMessages";
import { FILL_HEIGHT, IconPopover, PageLoading, ResourceTile, ViewTabs } from "../components";
import Box from "@mui/material/Box";
import { useBoxWidth, useWindowShape } from "../responsive";
import { ItemIcon } from "../icons";
import { useFold, useT } from "../i18n";
import { rosterRows } from "../optimizer/model";
import { useAccount } from "../optimizer/useAccount";
import { EMPTY_PLAN, isOldPlan, loadRelicPlan, type RelicPlan } from "../relicPlan";
import { verdictsOf, wornInOf } from "../relicWorld";
import { RELIC_STORAGE, STARSTONE } from "../relics";
import { GemsTab } from "../relicsPage/GemsTab";
import { LedgerTab } from "../relicsPage/LedgerTab";
import { RelicsTab } from "../relicsPage/RelicsTab";
import { RulesTab } from "../relicsPage/RulesTab";
import {
  BasaltIcon,
  isTicked,
  NoteLine,
  RelicsContext,
  RelicsNarrowContext,
  type Follow,
  type RelicsState,
  type Wearer,
} from "../relicsPage/shared";
import { itemText, itemWords } from "../relicsPage/itemWords";
import { RESOURCE_POLL_MS, useApp } from "../state";
import { CONTROLS } from "../theme";
import { publishInventory } from "../wornStones";
import { subjectOfEpochKey, useKeyedResult, useRetainedState } from "../uiSession";

type Tab = "relics" | "gemstones" | "rules" | "ledger";

export default function RelicsPage() {
  const t = useT();
  const fold = useFold();
  const { online, bridgePaused, viewAccount } = useApp();
  const live = online && !bridgePaused;
  const { data: account, heroOf } = useAccount();
  const accountId = account?.accountId ?? "";

  // The account's relics, read live; re-read after every write, and polled
  // like the resources so relics the game hands out while the page is open
  // show up. A poll that reads the same inventory writes nothing.
  const [epoch, setEpoch] = useState(0);
  const key = `relics|${epoch}`;
  const [inventoryFor, setInventory] = useKeyedResult<RelicInventory>({
    subjectOf: subjectOfEpochKey,
  });
  const [readError, setReadError] = useState<string | null>(null);
  useEffect(() => {
    if (!live) return;
    let alive = true;
    let last = "";
    const read = () =>
      void api
        .relicInventory()
        .then((inv) => {
          if (!alive) return;
          setReadError(null);
          const json = JSON.stringify(inv);
          if (json === last) return;
          last = json;
          if (viewAccount) publishInventory(viewAccount, inv);
          setInventory(key, inv);
        })
        .catch((e: unknown) => alive && setReadError(uiMsgFromError(t, e)));
    read();
    const timer = setInterval(read, RESOURCE_POLL_MS);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [key, live, setInventory, t, viewAccount]);
  const inv = inventoryFor(key);
  const refresh = useCallback(() => setEpoch((n) => n + 1), []);

  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null);

  // The page's saved document, per account. A document that did not read is
  // never written over: an edit then stays on screen only, and says so.
  const [planFor, setPlanFor] = useKeyedResult<RelicPlan>();
  const [planUnread, setPlanUnread] = useState<string | null>(null);
  useEffect(() => {
    if (!accountId) return;
    let alive = true;
    void api
      .storeRelicPlan(accountId)
      .then((raw) => {
        if (!alive) return;
        setPlanUnread(null);
        const live = loadRelicPlan(raw);
        setPlanFor(accountId, live);
        // An older shape is written back as the loader made it, so the next
        // read has nothing to migrate. A write that fails only means the
        // next read migrates again.
        if (isOldPlan(raw)) void api.storeSaveRelicPlan(accountId, live).catch(() => {});
      })
      .catch((e: unknown) => {
        if (!alive) return;
        setPlanUnread(accountId);
        setNote({ text: uiMsgFromError(t, e), bad: true });
      });
    return () => {
      alive = false;
    };
  }, [accountId, setPlanFor, t]);
  const plan = planFor(accountId) ?? EMPTY_PLAN;
  const savePlan = useCallback(
    (next: RelicPlan) => {
      setPlanFor(accountId, next);
      if (!accountId || planUnread === accountId) return;
      void api
        .storeSaveRelicPlan(accountId, next)
        .catch((e: unknown) => setNote({ text: uiMsgFromError(t, e), bad: true }));
    },
    [accountId, planUnread, setPlanFor, t],
  );

  // Who wears which relic, and where that champion stands.
  const wearers = useMemo(() => {
    const out = new Map<number, Wearer>();
    if (!account) return out;
    const places = wornInOf(account.champions);
    const rows = rosterRows(account.champions, heroOf);
    for (const [i, c] of account.champions.entries()) {
      const id = c.relic?.id;
      const place = id == null ? undefined : places.get(id);
      if (id != null && place && rows[i]) out.set(id, { champ: rows[i], place });
    }
    return out;
  }, [account, heroOf]);
  const world = useMemo(
    () => (inv ? verdictsOf(inv, plan, wornInOf(account?.champions ?? []), t) : null),
    [inv, plan, account, t],
  );

  const [busy, setBusy] = useState(false);
  const run = useCallback(
    async (work: () => Promise<string>) => {
      setBusy(true);
      try {
        setNote({ text: await work(), bad: false });
      } catch (e) {
        setNote({ text: uiMsgFromError(t, e), bad: true });
      } finally {
        setBusy(false);
        refresh();
      }
    },
    [t, refresh],
  );
  const [selectedId, setSelectedId] = useState<number | null>(null);
  // Too narrow for a rail, the page is ONE
  // column that scrolls whole, its tab strip pinned (`RailGrid`).
  const [pageRef, pageW] = useBoxWidth();
  const narrow = pageW > 0 && pageW < CONTROLS.layout.relicRailPage;
  const phone = useWindowShape().phone;
  const [tab, setTab] = useState<Tab>("relics");

  // What the game's relic storage holds ticked: read when the page opens and
  // after every tick (the game is the truth; the app holds no tick state).
  const [ticked, setTicked] = useState<TickedNow | null>(null);
  useEffect(() => {
    void api
      .relicTickedForSale()
      .then(setTicked)
      .catch(() => setTicked(null));
  }, []);
  const tick = useCallback(
    (kind: RelicStorageKind, ids: number[], on: boolean) =>
      run(async () => {
        const now = await api.relicTickForSale(kind, ids, on);
        setTicked(now);
        return t("relics.tickedInGame", { count: now.ids.length });
      }),
    [run, t],
  );
  const [follow, setFollowState] = useRetainedState<Follow>("relics:follow", () => "off");
  // Ticks live only under Tick: leaving it clears them in the game (it leaves
  // sell mode) and so on every tile here.
  const setFollow = useCallback(
    (next: Follow) => {
      setFollowState(next);
      if (next === "tick" || !ticked?.ids.length) return;
      void api
        .relicLeaveSellMode()
        .then(() => setTicked(null))
        .catch((e: unknown) => setNote({ text: uiMsgFromError(t, e), bad: true }));
    },
    [setFollowState, ticked, t],
  );
  const followPick = useCallback(
    (kind: RelicStorageKind, id: number, noTick?: string) => {
      if (follow === "show") {
        // Shown, not changed: no busy spell and no read of the account after.
        void api
          .relicShowInGame(kind, id)
          .catch((e: unknown) => setNote({ text: uiMsgFromError(t, e), bad: true }));
      } else if (follow === "tick") {
        // One tick at a time: a second would read the ticks before the
        // first one lands and drive the game's storage alongside it.
        if (busy) return;
        if (noTick) setNote({ text: noTick, bad: true });
        else void tick(kind, [id], !isTicked(ticked, kind, id));
      }
    },
    [follow, busy, tick, ticked, t],
  );

  const state: RelicsState | null = useMemo(
    () =>
      inv && world
        ? {
            inv,
            plan,
            savePlan,
            verdicts: world.verdicts,
            ruleVerdicts: world.ruleVerdicts,
            gemVerdicts: world.gemVerdicts,
            wearers,
            relicCtx: { ...world.ruleCtx, verdicts: world.verdicts, fold, forRule: false },
            gemCtx: { ...world.gemRuleCtx, verdicts: world.gemVerdicts, forRule: false },
            run,
            busy,
            refresh,
            selectedId,
            select: (id) => {
              setSelectedId(id);
              if (id != null) setTab("relics");
            },
            follow,
            setFollow,
            ticked,
            tick,
            followPick,
          }
        : null,
    [
      inv,
      world,
      plan,
      savePlan,
      wearers,
      run,
      busy,
      refresh,
      selectedId,
      follow,
      setFollow,
      ticked,
      tick,
      followPick,
      fold,
    ],
  );

  if (!live) return <Alert severity="info">{t("relics.offline")}</Alert>;
  if (readError && !inv) {
    return <Alert severity="error">{t("relics.readFailed", { error: readError })}</Alert>;
  }
  if (!inv || !state) return <PageLoading label={t("relics.loading")} />;
  // The basalt of each rank: in the bar, or behind one picture on a phone.
  const basaltTiles = inv.basalt.map((count, i) => (
    <ResourceTile
      key={i}
      name="basalt"
      value={count}
      label={t("relics.basalt", { rank: i + 1 })}
      hint={itemText(t, "relics.basaltDetail", {}, { relic: itemWords(t).relicOfRank(i + 1) })}
      icon={<BasaltIcon rank={i + 1} size={CONTROLS.avatar.default} />}
    />
  ));

  const unequipped = inv.relics.filter((r) => !r.equipped).length;
  const looseStones = inv.stones.filter((s) => !s.equipped).length;
  return (
    <RelicsContext value={state}>
      <RelicsNarrowContext value={narrow}>
        <Stack
          ref={pageRef}
          spacing={CONTROLS.gap.section}
          sx={{
            ...FILL_HEIGHT,
            // The note stands below the tabs: their scroll boxes stop above
            // it instead of reaching into the page's gap (`SCROLL_END`).
            "--rm-end": "0px",
            ...(narrow && { overflow: "auto" }),
          }}
        >
          <Stack
            direction="row"
            spacing={CONTROLS.gap.toolbar}
            sx={{ alignItems: "center", flexWrap: "wrap" }}
          >
            <ResourceTile
              name={STARSTONE}
              value={inv.starstones}
              label={t("relics.starstones")}
              hint={t("relics.starstonesDetail")}
              icon={<ItemIcon item={STARSTONE} size={CONTROLS.avatar.default} />}
            />
            {!phone && basaltTiles}
            <ResourceTile
              name="storage"
              value={t("relics.storageValue", { used: unequipped, cap: RELIC_STORAGE.relics })}
              label={t("relics.storage")}
              icon={<Inventory2Rounded />}
              hint={t("relics.storageDetail", { used: unequipped, cap: RELIC_STORAGE.relics })}
            />
            <ResourceTile
              name="storage"
              value={t("relics.storageValue", { used: looseStones, cap: RELIC_STORAGE.stones })}
              label={t("relics.gemStorageName")}
              icon={<DiamondRounded />}
              hint={t("relics.gemStorageDetail", { used: looseStones, cap: RELIC_STORAGE.stones })}
            />
            {/* A phone keeps the bar to one line — the basalt of
              each rank behind its picture. */}
            {phone && (
              <IconPopover
                label={t("relics.basaltAll")}
                icon={<BasaltIcon rank={1} size={CONTROLS.avatar.default} />}
              >
                <Stack spacing={CONTROLS.gap.toolbar} sx={{ p: CONTROLS.pad.box }}>
                  {basaltTiles}
                </Stack>
              </IconPopover>
            )}
          </Stack>
          <Box
            sx={
              narrow ? { position: "sticky", top: 0, zIndex: 2, bgcolor: "background.default" } : {}
            }
          >
            <ViewTabs
              value={tab}
              onChange={setTab}
              ariaLabel={t("relics.pageTabs")}
              tabs={[
                { value: "relics", label: t("relics.tabRelics") },
                { value: "gemstones", label: t("relics.tabGemstones") },
                { value: "rules", label: t("relics.tabRules") },
                { value: "ledger", label: t("relics.tabLedger") },
              ]}
            />
          </Box>
          {tab === "relics" ? (
            <RelicsTab />
          ) : tab === "gemstones" ? (
            <GemsTab />
          ) : tab === "rules" ? (
            <RulesTab />
          ) : (
            <LedgerTab />
          )}
          <NoteLine note={note} idle={t("relics.pickOne")} />
        </Stack>
      </RelicsNarrowContext>
    </RelicsContext>
  );
}

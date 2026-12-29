// Home: the glance. Is the game connected (and the ways to bring it up or
// restart it), who the account is and what it holds — live while the game
// runs the viewed account, otherwise as last synced.

import { Fragment, useEffect, useState, type ReactNode } from "react";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import gameSurface from "../gameSurface";
import {
  api,
  type BridgeCheck,
  type LaunchOutcome,
  uiMsg,
  uiMsgFromError,
  type UiMsg,
} from "../api";
import { useApp, useBattleRun } from "../state";
import { useAccountBoard } from "../accountBoard";
import { UpdateCard, useOffer, useUpdateBeforeGame } from "../updates";
import {
  BusyButton,
  Card,
  type ConfirmFn,
  Fact,
  MaybeIconLabel,
  RESOURCE_TILE_GRID,
  ResourceTile,
  StatusBadge,
  useConfirm,
  useNowMs,
  whenLabel,
  TruncatedText,
  hoverMarks,
} from "../components";
import { useT, type I18nKey, type TranslateFn } from "../i18n";
import { GameIcon, ItemIcon } from "../icons";
import { fmtNum } from "../stats";
import { CONTROLS, FONTS, TOUCH_ATTR } from "../theme";
import { BASALT_RANK } from "../relics";
import { ITEMS, RESOURCE_ICONS, SHARDS, type ResourceVariant } from "../resourceIcons";
import { RESOURCE_GROUPS, resourceGroupOf } from "../resourceRefs";
import { useFillingCap } from "../fillingCaps";
import { isMainWindow } from "../windowRole";

// The Home resource board: every counter the account holds, keyed by the
// GAME'S resource ids and organized by the SSOT's resourceGroups
// (member/prefix matching); anything the SSOT doesn't place yet lands in a
// trailing "Other" group so a game patch can never silently hide a resource.

/** The SSOT resource group Basalt is shown with. */
const RELIC_GROUP = "relics";

/** The SSOT resource group rendered with the shards rather than on its own. */
const SHARD_GROUP = "shards";

/** The SSOT group of energy, silver and gems: it stands before Leveling. */
const CORE_GROUP = "core";

/** The game's own number for an id — it runs every tier family Rare < Epic <
 *  Legendary < Mythical and Normal < Hard, so it IS the board's order. An id
 *  newer than the dump sorts last. */
const orderOf = (id: string) => RESOURCE_ICONS[id]?.order ?? Number.MAX_SAFE_INTEGER;
const byGameOrder = (a: string, b: string) => orderOf(a) - orderOf(b) || a.localeCompare(b);
/** The same for a shard kind or summon item: an unknown one sorts last. */
const shardOrderOf = (kind: string) => SHARDS[kind]?.order ?? Number.MAX_SAFE_INTEGER;

/** The leveling items the board reads beside the shards (brews, the XP
 *  Barrel, chickens), in the game's own item order: their own group. */
const LEVELING_ITEMS: ReadonlySet<string> = new Set([
  ...Object.values(gameSurface.leveling.brewItems),
  gameSurface.leveling.xpBarrelItem,
  ...Object.values(gameSurface.leveling.chickenItems),
]);
const itemOrderOf = (id: string) => ITEMS[id]?.order ?? Number.MAX_SAFE_INTEGER;

/** Past this many tiles a group is split into titled rows (`resourceRows`). */
const ROWS_FROM = 12;

/** A row's title: a row the SSOT names (a potion affinity, a dungeon mode —
 *  its words in the catalog), a family's shared game name, or none for the
 *  one row of whatever is left. */
type RowTitle = { row: string } | { family: string } | null;
type ResourceRow = { title: RowTitle; names: string[] };

/** A big group's tiles as titled rows. A prefix the SSOT gives a row
 *  (`rowOf`) keeps everything it caught together under that row's title;
 *  outside those, each family of same-named tiers (a material's Rare, Epic
 *  and Legendary, the faction keys) is a row named by that shared name; the
 *  rest share ONE untitled row, which leads. `names` arrive in the game's
 *  order, so the titled rows run by their first tile and each row from its
 *  lowest tier up. */
export function resourceRows(
  names: string[],
  prefixes: string[],
  rowOf: Record<string, string> = {},
): ResourceRow[] {
  if (names.length <= ROWS_FROM) return [{ title: null, names }];
  const uses = new Map<string, number>();
  for (const n of names) {
    const name = RESOURCE_ICONS[n]?.name;
    if (name) uses.set(name, (uses.get(name) ?? 0) + 1);
  }
  const rest: ResourceRow = { title: null, names: [] };
  const titled = new Map<string, ResourceRow>();
  for (const n of names) {
    const prefix = prefixes.find((p) => n.startsWith(p));
    const row = prefix ? rowOf[prefix] : undefined;
    const name = RESOURCE_ICONS[n]?.name;
    const title: RowTitle = row
      ? { row }
      : name && (uses.get(name) ?? 0) > 1
        ? { family: name }
        : null;
    if (!title) {
      rest.names.push(n);
      continue;
    }
    const key = JSON.stringify(title);
    const into = titled.get(key) ?? { title, names: [] };
    into.names.push(n);
    titled.set(key, into);
  }
  return [...(rest.names.length > 0 ? [rest] : []), ...titled.values()];
}

/** A row title in words: the catalog's for an SSOT row, the game's name for
 *  a family. */
export const ROW_LABELS: Record<string, I18nKey> = {
  magic: "home.resourceRow.magic",
  force: "home.resourceRow.force",
  spirit: "home.resourceRow.spirit",
  void: "home.resourceRow.void",
  arcane: "home.resourceRow.arcane",
  doomTower: "home.resourceRow.doomTower",
  cursedCity: "home.resourceRow.cursedCity",
  grimForest: "home.resourceRow.grimForest",
  provingGrounds: "home.resourceRow.provingGrounds",
};
function rowTitle(t: TranslateFn, title: RowTitle): string {
  if (!title) return "";
  if ("family" in title) return title.family;
  const key = ROW_LABELS[title.row];
  return key ? t(key) : "";
}

const DIFFICULTY_LABELS: Record<"normal" | "hard", I18nKey> = {
  normal: "home.resourceDifficulty.normal",
  hard: "home.resourceDifficulty.hard",
};

/** Which of several same-named resources this is, in words: the faction's
 *  and the rarity's game names, the difficulty from the catalog. */
function variantLabel(t: TranslateFn, v: ResourceVariant | undefined): string | undefined {
  if (v?.faction) return v.faction;
  if (v?.difficulty) return t(DIFFICULTY_LABELS[v.difficulty]);
  return v?.rarity;
}

/** Each SSOT group's label, by its id. A group the catalog does not name
 *  yet reads as "Other" rather than as its id. */
export const GROUP_LABELS: Record<string, I18nKey> = {
  shards: "home.resourceGroup.shards",
  core: "home.resourceGroup.core",
  arena: "home.resourceGroup.arena",
  clanBoss: "home.resourceGroup.clanBoss",
  abyssDevourer: "home.resourceGroup.abyssDevourer",
  dungeons: "home.resourceGroup.dungeons",
  potions: "home.resourceGroup.potions",
  souls: "home.resourceGroup.souls",
  talentTree: "home.resourceGroup.talentTree",
  forge: "home.resourceGroup.forge",
  gearAscension: "home.resourceGroup.gearAscension",
  relics: "home.resourceGroup.relics",
  siege: "home.resourceGroup.siege",
  shop: "home.resourceGroup.shop",
};

/** The trailing catch-all group. It is OURS, not the SSOT's, so it is marked
 *  as such and named where the group renders rather than carrying its label. */
const OTHER_GROUP = Symbol("other");
type ResourceGroup = {
  id: string | typeof OTHER_GROUP;
  names: string[];
  prefixes: string[];
  rowOf: Record<string, string>;
};

/** How the bridge came up, in the user's terms. Outside the tree, so it takes
 *  `t` rather than reaching for a hook. */
function launchNote(t: TranslateFn, o: LaunchOutcome): string {
  if (o.outcome === "already_running") return t("home.bridgeAlreadyConnected");
  if (o.outcome === "attached") return t("home.bridgeAttached", { seconds: o.seconds });
  return t("home.bridgeStarted", { seconds: o.seconds });
}

/** The counters in the SSOT's groups, in its order; a group nothing fell into
 *  is left out unless `keep` names it (items are drawn with its resources). */
export function groupedResources(
  resources: Record<string, number>,
  keep: readonly string[] = [],
): ResourceGroup[] {
  const names = Object.keys(resources);
  const out: ResourceGroup[] = [];
  for (const g of RESOURCE_GROUPS) {
    const mine = names.filter((n) => resourceGroupOf(n) === g);
    const members = (g.members ?? []).filter((m) => mine.includes(m));
    const byPrefix = mine.filter((n) => !members.includes(n));
    // Listed members keep the SSOT's own order — a curated one (the arena's
    // tokens before the Gold Bars they buy with); what a prefix caught
    // follows in the game's order, which runs every tier family upward.
    const all = [...members, ...byPrefix.sort(byGameOrder)];
    if (all.length > 0 || keep.includes(g.id))
      out.push({ id: g.id, names: all, prefixes: g.prefixes ?? [], rowOf: g.rowOf ?? {} });
  }
  const rest = names.filter((n) => !resourceGroupOf(n)).sort(byGameOrder);
  if (rest.length > 0) out.push({ id: OTHER_GROUP, names: rest, prefixes: [], rowOf: {} });
  return out;
}

/** The startup bridge check, fired at most once for the life of the app.
 *
 *  Home mounts and unmounts as the user navigates, and StrictMode runs every
 *  effect twice, but this is not idempotent-and-free: on a stale bundle it
 *  deploys a DLL, and it may put a question on screen. Memoising the promise
 *  means every later subscriber reads the same answer instead of asking the
 *  user twice or triggering another install.
 *
 *  A check that finds an update it cannot take on its own (the game is up, and
 *  installing stops it) comes back `deferred`, and this is where the app ASKS
 *  — the same `useConfirm()` dialog every consequential action goes through.
 *  Declining keeps the note the backend already wrote, which says the update
 *  lands on the next start. */
let bridgeCheckPromise: Promise<BridgeCheck> | null = null;
function bridgeCheckOnce(t: TranslateFn, confirm: ConfirmFn): Promise<BridgeCheck> {
  bridgeCheckPromise ??= api.bridgeCheck().then(async (r) => {
    if (!r.deferred) return r;
    const ok = await confirm({
      title: t("home.bridgeUpdateTitle"),
      detail: t("home.bridgeUpdateDetail"),
      action: t("home.bridgeUpdateAction"),
    });
    return ok ? api.bridgeInstall() : r;
  });
  return bridgeCheckPromise;
}

/** Bringing the game up by ourselves, at most once for the life of the app.
 *
 *  Memoised for the same reason `bridgeCheckOnce` is, only harder: this kills
 *  a launcher and cold-starts Raid. Home unmounts on every navigation and
 *  StrictMode double-fires, so a bare effect would restart the game the user
 *  is already playing.
 *
 *  Attach first, launch second. A game that is already open just has no
 *  bridge in it (the app restarted, or the game was started by hand), and
 *  injecting into it costs nothing and keeps what is on screen; restarting
 *  would throw away a battle in progress. Only when there is no game to
 *  attach to does this start one.
 *
 *  It waits for the bridge check, because that is what installs a stale
 *  bundle — launching first would inject the old one and then have to be
 *  undone.
 *
 *  Memoised on SUCCESS only. A latch that also keeps the rejection would
 *  poison the rest of the session: a game folder that was briefly away (a
 *  network drive not yet mounted, an update in progress) would fail once and
 *  then never be retried, while every later subscriber replayed the same
 *  stale error. Clearing the handle on failure lets the next real attempt
 *  through, and the effect below only re-runs when the bridge is still
 *  answering offline — so this cannot spin. */
let gameAutostartPromise: Promise<LaunchOutcome> | null = null;
function gameAutostartOnce(check: Promise<unknown>): Promise<LaunchOutcome> {
  gameAutostartPromise ??= check
    // A failed check is not a reason not to launch: the bundle in place very
    // likely still works, which is exactly what the manual button assumes.
    .catch(() => undefined)
    // The fallback hangs off the ATTACH alone, not off the whole chain: this
    // branch means "there was no game to attach to", and widening it would
    // let an attach that failed for any other reason (the command missing,
    // the IPC rejecting) cold-start Raid — killing the launcher and taking
    // the screen on a fault that has nothing to do with the game being down.
    .then(() => api.gameAttach().catch(() => api.gameLaunch()))
    .catch((err: unknown) => {
      gameAutostartPromise = null;
      throw err;
    });
  return gameAutostartPromise;
}

/** Narrower tiles on a phone, so a tier row
 *  of three (the ascension potions) and the four leveling items keep one
 *  line there. Wider windows keep the tile wide enough for "48.3M". */
const TILE_GRID = {
  ...RESOURCE_TILE_GRID,
  [`html[${TOUCH_ATTR}] &`]: {
    gridTemplateColumns: `repeat(auto-fill, minmax(${CONTROLS.layout.resourceTileW}px, 1fr))`,
  },
};

/** One resource's tile, hover-labelled. */
function ResourceTileFor({ id, value }: { id: string; value: number }) {
  const t = useT();
  const capOf = useFillingCap();
  const r = RESOURCE_ICONS[id];
  return (
    <ResourceTile
      name={id}
      value={value}
      cap={capOf(id)}
      // The game's own name; where tiers or factions share it, the hover
      // says which one this is.
      label={r?.name ?? undefined}
      hint={variantLabel(t, r?.variant)}
      icon={<ItemIcon item={id} size={30} />}
    />
  );
}

/** The tile of one black-market item (a brew, a chicken, Basalt). */
const ItemTile = ({ id, value }: { id: string; value: number }) => (
  <ResourceTile
    name={id}
    value={value}
    label={ITEMS[id]?.name ?? undefined}
    icon={<ItemIcon item={id} size={30} />}
  />
);

/** A group's rows: a single untitled row is just the grid; titled rows sit
 *  in a two-column grid, the titles in one aligned column beside their
 *  tiles, spaced like the app's control rows. `items` is a row of items,
 *  right under the untitled one that leads (Basalt under the Starstones). */
function ResourceRows({
  rows,
  resources,
  items,
}: {
  rows: ResourceRow[];
  resources: Record<string, number>;
  items?: { title: string; tiles: ReactNode };
}) {
  const t = useT();
  const tiles = (names: string[]) => (
    <Box sx={TILE_GRID}>
      {names.map((id) => (
        <ResourceTileFor key={id} id={id} value={resources[id]} />
      ))}
    </Box>
  );
  if (!items && rows.length === 1 && !rows[0].title) return tiles(rows[0].names);
  const line = (key: string, title: string, content: ReactNode) => (
    <Fragment key={key}>
      <TruncatedText variant="label" text={title} />
      {content}
    </Fragment>
  );
  const lines = rows
    .filter((row) => row.names.length > 0)
    .map((row) =>
      line(
        row.title ? JSON.stringify(row.title) : "rest",
        rowTitle(t, row.title),
        tiles(row.names),
      ),
    );
  if (items) {
    const leads = rows.some((row) => !row.title && row.names.length > 0);
    lines.splice(leads ? 1 : 0, 0, line("items", items.title, items.tiles));
  }
  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: "max-content 1fr",
        columnGap: CONTROLS.gap.section,
        rowGap: CONTROLS.gap.toolbar,
        alignItems: "center",
      }}
    >
      {lines}
    </Box>
  );
}

export default function HomePage() {
  const { health, online, config, viewAccount } = useApp();
  const { battleRun } = useBattleRun();
  const t = useT();
  const confirm = useConfirm();
  const nowMs = useNowMs();
  const [busy, setBusy] = useState<string | null>(null);
  const [setup, setSetup] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // What the startup bridge check did, when it did anything. Null on the
  // common path — a bridge that is already current says nothing at all.
  // Either the backend's own message (a key + values) or this page's catch
  // line, which is already translated — so the state holds both and the
  // render resolves whichever it has.
  const [bridgeNote, setBridgeNote] = useState<UiMsg | string | null>(null);

  const guard = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(label);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(uiMsgFromError(t, err));
    }
    setBusy(null);
  };

  // The bridge installs itself. Costs a small file read when nothing is
  // stale, and needs neither a running game nor a bridge — which is why it
  // can replace the button that used to ask the user to do it by hand.
  //
  // Kicked off ONCE PER APP START, not once per mount: Home is unmounted
  // whenever the user navigates away (`App.tsx` renders it conditionally),
  // and StrictMode double-fires every effect, so a bare `useEffect` here
  // would re-run an install — which stops the game and rewrites a DLL — and
  // re-ask its question on every visit, twice. `bridgeCheckOnce` memoises the
  // promise; this effect only subscribes to its result.
  useEffect(() => {
    if (!isMainWindow()) return;
    let live = true;
    bridgeCheckOnce(t, confirm)
      .then((r) => {
        if (live) setBridgeNote(r.note);
      })
      .catch((err) => {
        // A failed check must not hide the launch buttons: an existing bundle
        // very likely still works, and the user's next move is the same.
        //
        // `uiMsgFromError`, not `String(err)`: `bridge_install` rejects with a
        // SERIALIZED UiMsg so its reason can be translated, and stringifying
        // that put raw json on screen.
        if (live) setBridgeNote(t("home.bridgeCheckFailed", { error: uiMsgFromError(t, err) }));
      });
    return () => {
      live = false;
    };
    // `confirm` is the provider's stable callback, and the memoised promise
    // makes a re-run a no-op anyway — listed so the rule stays on everywhere.
  }, [confirm, t]);

  // Bringing the game up unasked, when the user has asked for exactly that.
  //
  // Gated on THREE things, all of which have to be true at the same moment:
  // the setting is on, the config has actually loaded (it is null until it
  // settles, and a null must not read as "off" — it would silently skip the
  // launch), and the bridge has answered OFFLINE. `health` is null while the
  // first probe is in flight, so waiting for a real answer is what keeps this
  // from starting a game that was already running.
  //
  // `gameAutostartOnce` is memoised, so the effect re-running as `health`
  // moves offline → online is a no-op rather than a second launch.
  const autostartGame = config?.launch.autostart === true && isMainWindow();
  // A newer version is answered first (`useUpdateBeforeGame`).
  const updateFirst = useUpdateBeforeGame();
  const offer = useOffer();
  const startWaits = autostartGame && health?.state === "offline" && updateFirst;
  useEffect(() => {
    if (!autostartGame || updateFirst || health?.state !== "offline") return;
    let live = true;
    // The busy mark is set from inside the chain, not from the effect body:
    // a synchronous setState here is a cascading render, and the launch is
    // asynchronous anyway — the buttons read busy from the first tick either
    // way.
    void Promise.resolve()
      .then(() => {
        if (live) setBusy("launch");
        return gameAutostartOnce(bridgeCheckOnce(t, confirm));
      })
      .then((o) => {
        if (live) setSetup(launchNote(t, o));
      })
      .catch((err) => {
        if (live) setError(uiMsgFromError(t, err));
      })
      .finally(() => {
        if (live) setBusy(null);
      });
    return () => {
      live = false;
    };
  }, [autostartGame, updateFirst, health?.state, confirm, t]);

  const { board, live } = useAccountBoard();
  const account = board?.account;
  const resources = board?.resources;
  const shards = board?.shards;
  const shardKinds = Object.entries(shards ?? {})
    .filter(([kind]) => !LEVELING_ITEMS.has(kind) && !BASALT_RANK.has(kind))
    .sort(([a], [b]) => shardOrderOf(a) - shardOrderOf(b));
  const basalt = [...BASALT_RANK.keys()].filter((id) => shards?.[id] != null);
  // Basalt is an item, not a resource: its group stands even when the
  // account holds no resource of it.
  const resourceGroups = resources
    ? groupedResources(resources, basalt.length > 0 ? [RELIC_GROUP] : [])
    : [];
  /** The SSOT group whose resources join the shard tiles (Primal Quartz). */
  const shardGroup = resourceGroups.find((g) => g.id === SHARD_GROUP);
  const otherGroups = resourceGroups.filter((group) => group !== shardGroup);
  const groupBox = (group: (typeof resourceGroups)[number]) => (
    <Box key={group.id === OTHER_GROUP ? "__other" : group.id}>
      <Typography variant="caps" sx={{ display: "block" }}>
        {t((group.id !== OTHER_GROUP && GROUP_LABELS[group.id]) || "home.otherResources")}
      </Typography>
      <ResourceRows
        rows={resourceRows(group.names, group.prefixes, group.rowOf)}
        resources={resources ?? {}}
        items={
          group.id === RELIC_GROUP && basalt.length > 0
            ? {
                title: t("relics.basaltWord"),
                tiles: (
                  <Box sx={TILE_GRID}>
                    {basalt.map((id) => (
                      <ItemTile key={id} id={id} value={shards?.[id] ?? 0} />
                    ))}
                  </Box>
                ),
              }
            : undefined
        }
      />
    </Box>
  );

  // Closing the game and starting it again, connected: the way back from a
  // game that stopped answering, and how a waiting game connection update
  // lands. Never while a team is playing — that run's own Stop owns the game.
  const restart = async () => {
    const ok = await confirm({
      title: t("home.restartTitle"),
      detail: t("home.restartDetail"),
      action: t("home.restartAction"),
    });
    if (ok) await guard("restart", async () => setSetup(launchNote(t, await api.gameRestart())));
  };

  return (
    <Stack spacing={1.5}>
      <UpdateCard />
      {/* Game and Account side by side where two fit. */}
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${CONTROLS.cardGrid.minW}px), 1fr))`,
          gap: CONTROLS.gap.section,
          alignItems: "start",
        }}
      >
        <Card
          title={t("home.game")}
          badge={
            online ? (
              <StatusBadge label={t("home.connected")} color="success" />
            ) : (
              <StatusBadge label={t("home.offline")} color="error" />
            )
          }
        >
          {online ? (
            <Stack direction="row" spacing={1}>
              <MaybeIconLabel label={battleRun ? t("battleRun.busy") : undefined}>
                <BusyButton
                  label={t("home.restartGame")}
                  busyLabel={t("home.restartingGame")}
                  busy={busy === "restart"}
                  onClick={() => void restart()}
                  disabled={busy !== null || battleRun != null}
                />
              </MaybeIconLabel>
            </Stack>
          ) : (
            <>
              <Typography variant="body" sx={{ mb: CONTROLS.gap.toolbar }}>
                {health?.state === "offline" ? t("home.gameNotRunning") : t("home.probingBridge")}
              </Typography>
              {/* Reserved two-line slot: the probe error appearing/disappearing
              must never shift the card (fixed-layout rule). */}
              <Typography
                variant="warn"
                sx={{
                  display: "block",
                  mb: CONTROLS.gap.section,
                  minHeight: CONTROLS.buttonHeight,
                  // Machine text (a bridge URL + error) — the skin's mono, never
                  // the browser's default one.
                  fontFamily: FONTS.mono,
                  wordBreak: "break-all",
                  overflow: "hidden",
                }}
              >
                {health?.state === "offline" ? hoverMarks(uiMsg(t, health.detail)) : ""}
              </Typography>
              <Stack direction="row" spacing={1}>
                <BusyButton
                  label={t("home.startGame")}
                  busyLabel={t("home.startingGame")}
                  busy={busy === "launch"}
                  onClick={() =>
                    guard("launch", async () =>
                      setSetup(launchNote(t, await api.gameLaunch(viewAccount))),
                    )
                  }
                  disabled={busy !== null}
                />
                {/* The game is already open, just without the bridge (app
                restarted, or the game was started by hand): connect to it
                instead of restarting and losing what's on screen. */}
                <BusyButton
                  label={t("home.attachToGame")}
                  busyLabel={t("home.attaching")}
                  busy={busy === "attach"}
                  onClick={() =>
                    guard("attach", async () =>
                      setSetup(launchNote(t, await api.gameAttach(viewAccount))),
                    )
                  }
                  disabled={busy !== null}
                />
              </Stack>
            </>
          )}
          {/* What the startup check did, when it did anything — an app
              update or a sibling clone's newer bundle is worth one line, and
              a machine running several checkouts is otherwise undiagnosable. */}
          {bridgeNote && (
            <Typography variant="hint" sx={{ display: "block", mt: CONTROLS.gap.toolbar }}>
              {typeof bridgeNote === "string" ? bridgeNote : hoverMarks(uiMsg(t, bridgeNote))}
            </Typography>
          )}
          {startWaits && offer && (
            <Typography variant="hint" sx={{ display: "block", mt: CONTROLS.gap.toolbar }}>
              {t("home.startAfterUpdate")}
            </Typography>
          )}
          {setup && (
            <Typography variant="hint" sx={{ display: "block", mt: CONTROLS.gap.toolbar }}>
              {setup}
            </Typography>
          )}
          {error && (
            <Typography variant="bad" sx={{ display: "block", mt: CONTROLS.gap.toolbar }}>
              {error}
            </Typography>
          )}
        </Card>

        {/* Account (the header shows only WHICH account — details live here) */}
        {board && account && (
          <Card
            title={t("home.account")}
            badge={
              live ? undefined : (
                <Typography variant="hint">
                  {t("account.syncedAt", { when: whenLabel(t, board.read_ms, nowMs).short })}
                </Typography>
              )
            }
          >
            <Stack
              direction="row"
              spacing={3}
              sx={{ flexWrap: "wrap", rowGap: CONTROLS.gap.toolbar }}
            >
              <Fact
                label={t("home.accountName")}
                value={
                  account.alliance_tag
                    ? // name-mark-allow: the account's own in-game name, not a thing the rule names
                      t("home.accountNameTagged", {
                        tag: account.alliance_tag,
                        name: account.name ?? t("home.accountNameUnknown"),
                      })
                    : (account.name ?? t("home.accountNameUnknown"))
                }
              />
              <Fact label={t("home.accountLevel")} value={account.level} />
              <Fact label={t("home.accountPower")} value={fmtNum(account.total_power)} />
            </Stack>
          </Card>
        )}
      </Box>

      {/* Resources — the full account inventory, grouped (real game icons
          via the icon pipeline; disk-cached, so offline shows them too). */}
      {resources && (
        <Card title={t("home.resources")}>
          <Stack
            spacing={0}
            sx={{
              // The sections flow in columns, never one
              // narrow list down a wide card.
              display: "block",
              columnWidth: `${CONTROLS.layout.resourceSectionW}px`,
              columnGap: (th) => th.spacing(CONTROLS.gap.section * 2),
              "& > *": { breakInside: "avoid", mb: CONTROLS.gap.section },
            }}
          >
            {/* Shards lead: the shard kinds (their own list to the game), the
                summon currencies held as items (Prism Crystals), then the
                resources the SSOT's "shards" group claims (Primal Quartz …). */}
            {(shardKinds.length > 0 || shardGroup) && (
              <Box>
                <Typography variant="caps" sx={{ display: "block" }}>
                  {t(GROUP_LABELS[SHARD_GROUP])}
                </Typography>
                <Box sx={TILE_GRID}>
                  {shardKinds.map(([kind, value]) => (
                    <ResourceTile
                      key={kind}
                      name={kind}
                      value={value}
                      label={SHARDS[kind]?.name ?? undefined}
                      icon={
                        <GameIcon
                          kind={SHARDS[kind]?.art === "item" ? "item" : "shard"}
                          id={SHARDS[kind]?.icon ?? kind}
                          size={30}
                          fallback="◆"
                        />
                      }
                    />
                  ))}
                  {shardGroup?.names.map((id) => (
                    <ResourceTileFor key={id} id={id} value={resources[id]} />
                  ))}
                </Box>
              </Box>
            )}
            {otherGroups.filter((group) => group.id === CORE_GROUP).map(groupBox)}
            {shards && Object.keys(shards).some((id) => LEVELING_ITEMS.has(id)) && (
              <Box>
                <Typography variant="caps" sx={{ display: "block" }}>
                  {t("home.resourceGroup.leveling")}
                </Typography>
                <Box sx={TILE_GRID}>
                  {Object.entries(shards)
                    .filter(([id]) => LEVELING_ITEMS.has(id))
                    .sort(([a], [b]) => itemOrderOf(a) - itemOrderOf(b))
                    .map(([id, value]) => (
                      <ItemTile key={id} id={id} value={value} />
                    ))}
                </Box>
              </Box>
            )}
            {otherGroups.filter((group) => group.id !== CORE_GROUP).map(groupBox)}
          </Stack>
        </Card>
      )}
    </Stack>
  );
}

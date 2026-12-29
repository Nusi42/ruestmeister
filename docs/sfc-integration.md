# SellfileCreator integration

Rüstmeister and SellfileCreator (SFC) share gear logic. SFC is vendored as a
git submodule at `SellfileCreator` (its public GitHub repository),
and what Rüstmeister consumes from it are **two built artifacts**: the creator's
self-contained app build (framed as a page) and its **decision library**,
which answers keep/sell. No SFC source is compiled into Rüstmeister — the rules
that decide a verdict live in SFC's repo, where SFC can test them, so our
decisions match its own preview by construction rather than by imitation.

> It tracks SFC's `main`. A clone that develops SFC points the submodule at
> the local SFC repository in its own `.git/config` — see `TECHNICAL.md`.
>
> **SFC's game art is not in the submodule.** It lives in an optional local asset
> pack; SFC's build finds it through
> `%USERPROFILE%\.config\sellfilecreator\game-assets-dir.txt` (SFC's
> `docs/technical/build-and-tooling.md`, "Icon Assets Catalogs"). Without it
> the creator builds with placeholder icons — a release refuses that — and the
> icon syncs (`scripts/sync-*-icons*.mjs`) have nothing to copy;
> `scripts/sfc-checkout.mjs` asks SFC where the pack is.

## Embedded in the app (the "Sellfile creator" page)

SFC's app build is **one self-contained HTML file** — `dist.app/index.html`,
~14 MB, with every asset inlined and *no external references at all*. That is
what makes embedding it a frame rather than a port:

- **Bundled**: `scripts/release/release-win.ps1` builds the submodule and stages it
  as `src-tauri/resources/SellfileCreator.html` (a bundle resource, listed in
  `tauri.conf.json` like the bridge DLLs, and gitignored like them).
- **Framed**: `sfc_frame` resolves the bundled file (`sfc_html_path`) and
  the creator's LAUNCH parameters; `api.sfcFrameSrc()` turns them into a URL
  with `convertFileSrc` plus SFC's own query shape — the one RSL Helper
  opens it with:
  - `?playerid=um…&playerName=…` — the account the window shows (before
    it shows one: the running game's, else the most recently synced). Another
    account shown is another URL in the same frame, since SFC reads this once
    and saves on `beforeunload`. SFC keeps a
    workspace per account and routes inbound gear by its stamp, so launched
    bare it sat on whatever account it last had and dropped our gear with a
    mismatch toast. The store's local placeholder
    account has no id and launches without one.
  - `?endpoint=ws://localhost:<port>/` — switches SFC's RSL Helper
    connection ON, so a first open tries to connect rather than sitting idle,
    and hands it OUR port. SFC extracts the port, PERSISTS it and rebuilds the
    connection as `ws://localhost:<port>/`
    (`extractRslHelperPortFromEndpoint`); only the port is taken, so a
    non-localhost host would be ignored — ours is localhost anyway. It once
    read the param's PRESENCE alone and dialled its own default 8080, which is
    what made entering `ports.sfc` in the creator by hand necessary; since SFC
    `da209adc` it does not. Two edges worth keeping: always spell the port out
    (a portless `ws://localhost/` carries no port and leaves SFC's stored one
    untouched — deliberately, no 80/443 fallback), and the adopted port is
    persisted PERMANENTLY, so it also applies to launches that carry no
    `endpoint` at all — including a separately installed creator the user
    points at real RSL Helper on 8080.
  - `?clientName=Rüstmeister` — what the creator CALLS us wherever its UI names
    the application it talks to ("Connect to …", "Push … Sellfile", auto-push
    tooltips). Unnamed it says "RSL Helper", a different product the user may
    also be running. The name comes from `app_product_name()` — `package_info()
    .name`, which Tauri fills from `productName` in `src-tauri/tauri.conf.json`
    — the same helper the socket's `capabilities` packet uses, so it is not
    spelled a second time. SFC collapses
    whitespace and truncates past 40 characters, and remembers the last name
    it was told so a later launch paints it from the first frame.
  - `?simple` — the creator's streamlined view: the note dialog is the whole
    UI, the rule builder, preview and header stay hidden, and a preset drives
    it. ON by default (`[sfc] simple`): opened from
    here, the creator is a way to GET a sellfile rather than a rule editor.
    The creator keeps its own expert toggle and remembers that choice per
    session, so this decides where a launch STARTS, not what it allows. Read
    by PRESENCE — `?simple=false` would still read as ON — so "off" means the
    param is absent entirely (`api.sfcFrameSrc`).

  SFC strips them from its address bar once read. In a shipped build the
  **asset protocol scope is exactly that one file** (the other scope entries
  are dev-tree paths that do not exist there), and
  `tauri = { features = ["protocol-asset"] }` is what enables it.
- **Champion portraits come from us**: both scripts build the creator with
  `SFC_HOST_CHAMP_ICONS=1`, so it carries no portraits of its own. Framed, it
  posts `{type: "sfc.championIcons.request"}` to its parent once;
  `useSfcChampIcons` on the page answers only that frame with
  `{type: "sfc.championIcons", icons}` — `champIconUrls()` (`src/icons.tsx`),
  our `champArt` as absolute URLs keyed by base hero id. One copy of the
  portraits ships, and a game update that adds champions reaches the creator
  without rebuilding it. The contract is SFC's `userDocs/websocket-jsonrpc.md`,
  "Champion portraits from a host page". A creator built by hand without the
  flag keeps its own portraits and never asks.
- **Its version names ours**: both scripts also pass `SFC_HOST_VERSION` (our
  `Get-AppVersion`), so the creator's footer, help and watermarks read
  `v1.0.50/v0.4.1` — its version, then ours. Our release pins the submodule
  commit, so the pair identifies the build and the creator's own `-dev` is
  dropped; a dev build of ours shows `v1.0.50/v0.4.2-dev`. Files it saves and
  its update check keep its plain version.
- **Dev frames the submodule's own build** (`dev_sfc_build`):
  `dist.app/index.html`, the one build SFC makes. The submodule checks in no prebuilt creator, so a tree that never built SFC
  has none; `scripts/dev-bridge.ps1` builds `dist.app` when SFC's sources
  change.
- **Optional**: `[sfc] embed` (off by default) adds the sidebar entry above
  Settings. `OPTIONAL_PAGES` in `App.tsx` filters `NAV` — the entry still lives
  in `NAV`, which is the one place a page is named.
- **Dev trees**: cargo cannot build unless the resource file exists, and
  building SFC needs a wasm toolchain, so `scripts/dev-bridge.ps1` stages a
  **stand-in** marked `<!-- ruestmeister:sfc-placeholder -->` on its first line.
  `sfc_html_path` recognises that marker and reports "not installed" rather
  than framing it. To get the real thing in dev: `npm run build` inside
  `SellfileCreator` once.

The embedded copy keeps SFC's own look and its own settings deliberately — it
is a second application shown inside ours, and re-skinning it through a frame
is drift the next SFC release breaks.

### One store for the dev app and the release

WebView2 keeps a frame's `localStorage` apart per SITE of the page around it,
so the creator's store belongs to `http://asset.localhost` inside
`http://tauri.localhost`. Under `http://localhost:1420` a dev build's creator
had a second, separate store. `devUrl` in `src-tauri/tauri.conf.json` is
therefore `http://dev.tauri.localhost:1420`: the port and the subdomain do not
count for the site, so the dev app and the release share one store. Plain
`tauri.localhost` cannot be the dev host: Tauri answers it itself, from the
built page. A dev build writes to the same creator accounts and sellfiles as
the installed app.

### Resetting it (`sfc_reset`)

Settings' creator card offers **Reset the creator**: it clears everything SFC
stores — its account registry, its per-account autosaves, its own settings —
so the creator opens as if freshly installed. Ours is untouched.

The route is the non-obvious part, and it is worth reading before "simplifying"
it. SFC keeps all of that in `localStorage` under one prefix
(`SFC_STORAGE_PREFIX` in `shared/app-consts.json`, matching SFC's own
`APP_KEY_PREFIX`), on the **asset protocol's origin** — `http://asset.localhost`
on Windows, where our own page is `http://tauri.localhost`. Three routes that look
obvious are all closed:

- **From our JavaScript.** Cross-origin: our page cannot touch the frame's
  storage, and SFC exposes no `postMessage` handler to ask through.
- **WebView2's own clear API.** `ICoreWebView2Profile2::ClearBrowsingData` has
  **no per-origin form** — not in stable, prerelease or experimental. Its only
  granularity is data kind and time range, and it clears *the whole profile*.
  Even narrowed to the `LOCAL_STORAGE` kind it would take our two keys with it
  (the recent colour swatches, the last viewed account).
- **Deleting the Local Storage leveldb.** One store for every origin, and held
  open by the running webview.

So `src-tauri/src/sfc_reset.rs` evaluates a small script **inside the creator's
own frame** over the DevTools protocol, which WebView2 exposes through
`CallDevToolsProtocolMethod`. A cross-origin iframe is a separate attachable
target: auto-attach with `flatten`, take the session whose target URL is the
framed file, evaluate there. Being the creator's own origin, it reaches exactly
the creator's keys.

Two deliberate choices inside that:

- **Not `Storage.clearDataForOrigin`.** The protocol's own per-origin clear
  would skip the attach dance, but it silently regressed in WebView2
  ([WebView2Feedback #5185][sfc-reset-regression]) — returns success, deletes
  nothing. Evaluating in the frame does not touch that domain.
- **The count is the evidence.** That regression is exactly why the command
  reports how many keys it removed rather than trusting a non-error return: a
  silent no-op must read as a failure, and the UI says "had nothing stored"
  rather than claiming a reset.

### The creator writes back on the way out

Clearing is only half the job, and the half that is easy to get wrong. The
creator keeps its state in **memory** and flushes it to storage on
`beforeunload` — SFC's `useAutosave`, plus the note editor's own handler. So a
"clear, then remount the frame" reset hands the dying page one last chance to
write everything back, and it appears to do nothing
(after exactly that).

The script therefore does two things, in this order:

1. **Seal.** Replace `setItem` with a no-op *for the creator's own keys*, so
   the unload flushes still run and land nowhere. Scoped to the prefix, not the
   whole API — a blanket seal would be a surprising thing to leave behind if
   the remount ever failed. The seal outlives the document, so it also covers
   the flush that fires when the frame is later torn down.
2. **Clear.** Collect the keys first, then delete: `localStorage.key(i)` walks
   a live collection, so removing mid-walk skips entries.

### …and the launch parameters live in that same storage

The script deliberately does **not** reload the frame, and `App.tsx` remounts
it on a **freshly built launch URL** instead (a bumped `frameKey`, so React
builds a new element and `sfcFrameSrc` runs again).

That is not cosmetic. The creator reads `playerid`/`playerName`, `endpoint`,
`clientName` and `simple` from its URL exactly **once at boot**, persists them
under its own `sellfileCreator.` prefix (`clientName.v1`,
`rslHelper.port.v1`, `rslHelper.connectEnabled.v1`, the account registry) and
then **strips them from the address bar**. A reset deletes every one of those
copies — so an in-place reload would reload a stripped URL against an empty
store, and the creator would come back having forgotten which account it
serves, which port to dial, what to call us, and whether to open simplified.
Only a new frame can hand them over again.

So the reset is the one gesture that deliberately breaks the keep-it-mounted
rule above, and the seal is what makes that safe: the teardown's flush lands
nowhere. The frontend's other job is that the creator must be **open** to have
anything to clear (a reset from Settings frames it first; `framed: false` says
it was not).

[sfc-reset-regression]: https://github.com/MicrosoftEdge/WebView2Feedback/issues/5185

## Two capabilities, one artifact format

RSL Helper feeds SFC a per-artifact record called an **ArtifactLog** row.
That shape is essentially the game's own artifact encoding, so Rüstmeister's
bridge reads it directly. One artifact read powers both directions:

```
                    ┌── decide .sfc ─→ decision library → keep/sell → sell
game ──bridge──→ ArtifactLog rows ──┤
                    └── feed SFC ───→ serve as RSL-Helper WebSocket
```

### ArtifactLog row (the wire shape, from SFC `externalCommands.ts`)

```
{ id, revision, price, level, rankId(1..6), kindId(slot 1..9),
  rarityId(1..6), setKindId, requiredFraction(accessory faction),
  rerollsCount, ascendLevel, readOnly(locked),
  primary:   { id, level(roll count), isAbsolute(flat flag), statValue, glyphValue, mValue },
  secondary: [ …same block, ≤4 ],
  ascend:    { …same block } }
```

Encoding facts (game → SFC), all in `rule_engine_native` + `gearDbNormalizer.ts`:
- **Fixed-point**: every `statValue`/`glyphValue`/`mValue` is 32.32 — divide by 2³².
- **The mythical bonus is `mValue` on SFC's wire, `rValue` on the bridge's.**
  The game has two fields: `MythicalValue` (the bridge's `mValue`) is DEAD —
  zero on every block of every piece — and `RarityBasedPowerUpValue` (the
  bridge's `rValue`) is the bonus a rarity-6 piece carries on one line. SFC
  reads the bonus from `mValue` only (`s{n}mlvlid`), so `push_gear` lifts
  `rValue` into `mValue` (`for_sfc`) on every block it sends; until it did,
  every mythical line reached the creator without its bonus.
  The store keeps the bridge's shape.
- **A rule sees base + mythical bonus, never the glyph.** That is SFC's own
  `subValues` (`buildSubValueMap`, "pre-glyph"); `apply.rs` sums
  `statValue + mValue + rValue` to match, so our verdict and SFC's preview of
  the same sellfile cannot disagree on a threshold.
- **Flat flag**: `isAbsolute != 0` ⇒ flat; else percent.
- **Roll count**: the stat block's `level`.
- **Stat id + flat flag** travel as two separate wire fields (`id`,
  `isAbsolute`) — SFC does *not* accept a pre-packed variant. The engine packs
  them into a StatVariant `(statId << 8) | flatBit` internally (HP%=256,
  HP flat=257, SPD=1025, CR=1792, …; `Any`=-1). Values in
  `shared/domain-constants.json`.
- **Unit conversion** for the human value: CR/CDMG ×100; percent HP/ATK/DEF ×100.
- **Slot `kindId`** is the game slot 1-9 (1=helmet, 2=chestplate, 3=gauntlets,
  4=boots, 5=weapon, 6=shield, 7=ring, 8=amulet, 9=banner) — the same numbering
  the `.hsf` `artifactType` uses and the same the importer's
  `DB_SLOT_TO_ARTIFACT_TYPE` maps from. Must be 1-9 or SFC drops the row.
  Accessories are slots 7-9.

## Deciding gear from a `.sfc`

1. SFC sends the recipe document inline on `uploadSfcFile` (it does so because
   we announce `SfcFileAsSellfile`).
2. The document, the account's ArtifactLog rows and its champion rows go to
   the decision library VERBATIM — it does its own normalization, so there is
   no second copy of those rules here (`server::decide_gear`).
3. Back comes one verdict per piece: `keep`, `matched`, `ruleName`,
   `safeguarded`.
4. Decision per piece: a matching rule decides; with **no matching rule the
   item is KEPT** — never sell gear the sellfile didn't call out. A keep a
   safeguard decided reports `safeguarded`, which is a keep with a reason —
   the same test as the creator's preview, recipes marked
   `IgnoredBySafeguards` included.
5. **Preview → confirm → sell.** Selling is irreversible in-game; Rüstmeister
   always shows what would be sold and sells only on explicit confirm.

The compiled `.hsf` is **not accepted at all** — see "The decision library"
below for why, and note `SfcFileAsSellfile` REPLACES `uploadSellfile` rather
than adding to it, so the two could never both be live.

## The Rüstmeister ↔ SFC loop (WebSocket, co-designed contract)

**Rüstmeister hosts the WebSocket server** (RSL Helper's role); SFC is the
client. **The app listens from boot** (`lib.rs` setup, `ports.sfc`) — the
creator is a client that dials `ws://localhost:<port>`, and whoever opens one
cannot also be expected to start a server first, so there is no start button.
The embedded page and a separately installed creator dial the same socket and
are served identically. A listener with no client does no work and never
touches the game; gear is read on request.

**The feed follows Settings live**. `sfc_feed_apply`
(`lib.rs`) is the one place that starts, stops or rebinds it — at boot and
after every `save_config`, which awaits it so the UI's next probe sees the
result. `sfc.serve` off aborts the task, and because the connections live
in a `JoinSet` owned by `BoundServer::serve` rather than as detached tasks,
that closes the creator's socket too, not only the listener. A changed
`ports.sfc` binds the NEW port first and only then drops the old feed: a
taken port leaves the working feed where it was, and `sfc_feed` reports that
as `boundPort ≠ port`, which the Settings row marks with a warning beside
the field (the number on screen is then not the port the creator reaches).
`sfc_feed` still reports `listening` by CONNECTING to the bound port rather
than trusting the task — only a socket that accepts is evidence.

The bidirectional loop makes SFC the sellfile UI and Rüstmeister the
game interface + applier:

```
  SFC (client)                         Rüstmeister (server, ws://localhost:42590)
    │  connect + requestSfcSync  ─────────────▶  read gear from game bridge
    │  ◀───── artifacts / champions / inboxArtifacts / lastUsed
    │  build sellfile from live gear
    │  uploadSfcFile (the .sfc)   ────────────▶  decide → preview → sell
    │                                            …later, gear changes in game
    │  ◀───── artifacts / champions / …          pushed UNASKED by the sync
```

### Keeping a connected creator current

`requestSfcSync` is a creator's *only* question. It asks it once, on connect,
and then never again — so on its own the creator builds sellfiles against the
vault as it stood at connect time: a piece levelled, sold, or moved to another
champion simply never reaches it, and the only cure is a manual reconnect.

So the app volunteers it. `store_sync`'s bulk-ready callback — the same signal
that wakes the app's OWN Gear and Champions screens (`SYNC_BULK_READY_EVENT`)
— also calls `sfc_push_update` (`lib.rs`), which pushes to every connected
creator through the feed's `FeedHandle`. **Nothing new is spoken on the wire**:
the same five notifications (`artifacts`, `champions`, `inboxArtifacts`,
`lastUsed`, `ArtifactByHeroID`), stamped the same way, merged by SFC exactly as
it merges the ones answering its own request. The creator cannot tell an
unsolicited push from a solicited one, and must not be able to — which is why
both go through one `snapshot()` (read + champion enrichment). An un-enriched
push would blank every champion's name to a bare id the moment gear moved.

**Every writer of the synced families pushes, not just the sync.** An in-app
equip patches the store itself (`store_refresh_after_equip`) and stores the
live counters with it, so the next poll finds nothing to read and never
reaches the bulk-ready push. That patch therefore pushes on its own when it
changed anything; a new path that writes the vault or roster outside
`store_sync` must do the same, or the creator silently keeps the old gear.

Four properties are load-bearing:

- **A creator is a push target only after a SUCCESSFUL `requestSfcSync`**, and
  it carries that request's stamp. Before that request the feed does not know
  which account the creator is on, and an unstamped push would have it file the
  running game's vault under whatever account it happens to show. A creator
  that re-syncs (an account switch on its side) re-registers with the new
  stamp rather than gaining a second registration.
- **Reads are grouped by account, and each creator is stamped with its own.**
  Two windows on one account cost one read between them; two windows on two
  accounts get their own gear, because the vault read is the expensive part
  but a wrong stamp is a correctness bug (SFC drops it, or merges it into the
  wrong account).
- **The push reads the STORE, never the game** (`Source::Stored`). It fires
  at the moment `store_sync` has just written the vault and roster, so the
  store holds byte-identical data; a live read would spend a second ~3.8 s
  vault walk on the game's main thread to learn the same thing. `Source::Live`
  — game first, store as fallback — stays what a creator's `requestSfcSync`
  gets.
- **It fails quietly.** A push nobody asked for must not raise an error SFC
  would surface as a toast; an unreadable account is logged and skipped, and
  the other accounts' pushes still go out. The creator keeps the gear it has
  until the next successful push.

Cheap when nobody is connected: with no subscriber `push_update` touches
neither game nor store and returns at once, which is what lets the sync call
it on every bulk write without a condition of its own. Connections are
forgotten when their socket ends, and closed senders are swept on the next
push (a feed torn down by a Settings change drops its receivers, so its stale
registrations sweep themselves).

Transport today (SFC `userDocs/websocket-jsonrpc.md`): JSON-RPC 2.0 over `ws://`;
client requests `requestSfcSync` / `uploadSfcFile` / `selectArtifacts` (the
last carrying `multiSelect`, which our `autoSellSupported` turns into a
sell/view state — see below);
server pushes `artifacts` / `champions` / `inboxArtifacts` / `lastUsed` /
`ArtifactByHeroID` / `selectRule` notifications; optional
`playerId`/`playerName` stamping routes per account. The champions packet's
`artifacts: {slot: artifactId}` inverts to `artifactId → championId` (each
artifact's wearer).

Send-side correctness the importer actually requires (learned from SFC's
source, not the docs):
- **We name OURSELVES with a `capabilities` packet, announcing exactly one
  feature.** Sent on EVERY `requestSfcSync`, ahead of whatever that request
  answers with — including the error answer, which is the case where the user
  is reading SFC's message and most needs to know which application produced
  it. SFC drops the announced set on socket close (the NAME it keeps,
  persisting it as the next start's label), so re-announcing costs nothing.
  The `clientName` is half its purpose: the EMBEDDED creator is named by its
  launch URL, but a separately installed one has no launch URL of ours and
  would call us "RSL Helper" — a different product the user may also run. The
  packet carries no account stamp: it describes the client, not an account.

  What we announce is `autoSellSupported`, and what it changes is on both
  ends: SFC re-labels its Gear Inspector picker as **sell / view** (capping
  view at one piece), and the `multiSelect` flag already on `selectArtifacts`
  stops being a hint about how the user clicked and becomes an INSTRUCTION —
  which Mirror obeys (see below).

  `SfcFileAsSellfile` is always announced: it makes SFC send `uploadSfcFile`
  with the `.sfc` recipe document INSTEAD of `uploadSellfile` (never both),
  and that document is the only sellfile shape this app takes. A compiled
  `.hsf` cannot express a safeguard rescue at all — see "The decision
  library" below.
- **The creator's picker drives Mirror's two directions.** Every
  `selectArtifacts` carries `multiSelect`; under `autoSellSupported` it reads
  as sell (`true`) or view (`false`), and the backend relays both halves to
  the UI on `SFC_SELECT_EVENT` as `{ ids, sell }`. With Mirror ON
  (`src/sellStage.tsx`) the flag is acted on, not merely displayed:
  - **sell** stages the pushed pieces in the game, entering sell mode on the
    way in (`sell_stage`'s own `ensure_sell_mode`). This is the ONE path that
    opens sell mode without the player's own button — a remote sell/view
    toggle is the deliberate press. The pieces come
    from the PUSH, not from the grid: until this round lands Mirror is still
    following, and a following grid is single-select, so a multi-piece push
    could never become the selection first.
  - **view** cancels the game's sell mode UNCONDITIONALLY (`sell_unstage`) —
    including one the player started. The creator's toggle is the one control
    that speaks for both ends, so honouring it only for sell modes we opened
    would make the same click mean two things.

  The sell guard applies in full either way: a piece a saved build wants, one
  the sellfile keeps, one the game refuses to sell is held back, never
  ticked. The creator gets no more reach than the player. With Mirror OFF a
  push is a highlight and nothing more — the toggle is what grants the
  creator the game. Acted on the push's EPOCH rather than the flag's level,
  so each push acts exactly once and a repeat of the same state is still
  obeyed (the game may have drifted since).
- **Sync data is separate notifications, not a reply.** SFC ignores the
  response to `requestSfcSync`; the data must arrive as individual
  no-`id` notifications, each under its exact key (`{"artifacts":[…]}`,
  `{"champions":[…]}`, …). A wrong key or a single aggregate reply loads
  nothing.
- **`readOnly` must be a JSON boolean** (`true`/`false`), not `1`/`0` —
  SFC checks `=== true`.
- **Champion blessing grade is nested**: emit `doubleAscend:{grade:N}`, not a
  flat `doubleAscendGrade` (SFC reads only the nested path → flat is lost).
- **Champion rows need enriching.** The bridge's row carries a type id and
  numbers; SFC's importer reads `Name`, `Rarity` (1..6), `Affinity` and
  `RVault` under those canonical column names (case-insensitively, ahead of
  its `typeId`/`inStorage`/… aliases — and it knows NO alias for
  `inReserve`). RSL Helper's current builds send all four; its May capture
  of the protocol predated that, which is how they got missed. The
  feed crate takes an `enrich_champions` hook and the host (`roster::
  enrich_for_sfc`) fills them from the same join the roster makes: localized
  names from the game when the bridge offers them (cached; absent with the
  game closed), rarity/affinity from the embedded hero corpus. `Rarity` is
  the name's position in SSOT `heroType.rarityOrder` + 1 (one vocabulary for
  champions and gear); `Affinity` uses SFC's own codes (Magic 1, Force 2,
  Spirit 3, Void 4 — `SFC_AFFINITY_CODES`, the creator's wire vocabulary,
  not the game's). Without the name every champion listed as a bare id.
- Artifact rows with `id`/`kindId`/`rankId`/`rarityId` ≤ 0, or `kindId`
  outside 1-9, are silently dropped.
- Response `id` must be the **numeric** request id, or acks are ignored.
- **The stamp names the account SERVED, not the one asked for.** SFC sends
  its active account's `playerId`/`playerName` on `requestSfcSync` and
  `uploadSfcFile`; the feed uses that to pick WHICH account's gear to serve
  and then stamps every notification with the identity of the source it
  actually read (the live game's probed social id + name, or the store's
  account id + label). Echoing SFC's stamp back — the first implementation —
  filed account B's live vault under account A whenever the game happened to
  be on B. SFC's own classifier then does the right thing on its side: a
  matching stamp merges, an unknown one is dropped with a toast, a never-bound
  account adopts the id on first contact. Where the source knows nothing
  about itself (the local placeholder), SFC's own stamp fills the gap.
- **`ArtifactByHeroID` must be sent** — and this REVERSED (SFC commit
  `050ac84e`, adopted here). SFC used to derive equips from
  `champions[].artifacts` alone; it now consumes this feed instead, because
  `champions` is only re-sent when a CHAMPION changes. Moving gear between
  champions therefore leaves the creator showing a piece on the champion it
  has already left, until something unrelated changes that champion. Keys are
  champion INSTANCE ids, string-encoded (verified against a
  capture of RSL Helper's own traffic); each message REPLACES
  the whole mapping, so an unequipped piece is absent rather than reported
  as removed.

**Design intent — a shared, compile-checked contract, not blind mimicry.**
Start mostly-compatible with the above, but the wire shapes are co-owned by
Rüstmeister and SFC and simplified where that aids maintainability, changing SFC
too when needed. The mechanism that makes drift a *compile error* on both
sides:

- Define each message shape once as a Rust struct in the shared crate.
- `ts-rs` exports it to SFC's TS (SFC already generates 88 such types from
  `rule_engine_core`). Rüstmeister uses the Rust type natively; SFC uses the
  generated TS.
- Change the Rust shape → regenerated TS changes → neither side compiles
  until both are updated. Incompatibility can't ship silently.

So new/changed exchange types belong in the shared crate (Rust, ts-rs
exported), never redefined by hand on either side. `shared/domain-constants.json`
is the language-neutral id/encoding SSOT underneath (slots, stats, sets,
factions, rank/rarity codes, roll tables) — consumed by both SFC's TS and
its Rust.

Reuse-not-redefine: `rule_engine_core`'s ts-rs types (`TestItemRaw`,
`RuleRaw`, `EvalMatch`, …) are already authoritative. `rule_engine_native::
sfc_generate` ingests raw artifact+champion JSON + a `.sfc` and returns
merged HSF rules — a ready-made SFC→HSF path if needed.

> Changing SFC (adopting shared types, adjusting its WS client) is a
> separate, explicitly-authorized step — SFC's own guidelines require
> per-prompt commit authorization. Likely finish: extract the shared
> exchange types + `shared/` into a small crate both repos submodule,
> rather than coupling to SFC's whole monorepo.

## The decision library (`sfc_engine.dll`)

SFC builds a native decision library and we LOAD it: hand it a `.sfc` plus
raw gear, get back keep/sell per piece. The normalization rules that decide
whether a threshold matches live in SFC's repo, where SFC can test them,
instead of being re-implemented here where SFC cannot. We own the call and
nothing else.

**Why it is worth a load-time dependency.** A `.hsf` is the FLATTENED output
of SFC's generator and `cleanHsfForExport` strips the
`__source: "safeguards"` marker, so a piece a safeguard RESCUED from a
selling rule is indistinguishable from one nothing protected. Measured
against the real `lategame.sfc` preset and the captured vault SFC keeps as a
parity fixture: **4 of 34 pieces (12%) are rescued**, out of 598 safeguard
rules in a 35,505-rule merged set. On the `.hsf` route every one of them
reads as SELL, and selling is irreversible.

- **The ABI** is three exports — `sfc_decide`, `sfc_version`, `sfc_free`
  (`SellfileCreator/examples/decision-dll/sfc_decide.h` is the contract).
  Loaded with `LoadLibraryW` + `GetProcAddress` in `sfclink::decide`; the
  `windows` crate the injector already uses covers it, so no loader
  dependency was added. Strings the library allocates are released with its
  OWN `sfc_free`, never our allocator.
- **The schema is checked at load.** `sfc_version()` reports
  `{"crate":…,"schema":N}` and a mismatch is FATAL for that library: reading
  a verdict under the wrong shape is how gear gets sold by accident. A
  library that is absent or unusable is logged and read as "not installed",
  which the UI reads as "no sellfile yet" rather than as a broken screen.
- **It decides which document we ask for.** The capability is announced only
  when the library loaded — see the `capabilities` packet above.
- **Stateless and CPU-bound.** ~650 ms for a decision on a real vault,
  dominated by rule building (which is gear-dependent, so caching the parsed
  `.sfc` would not help). Calls run inside `spawn_blocking`. Improvement
  chance is opt-IN and `rules` opt-OUT, because neither feeds a verdict and
  both cost more than one.
- **Where it comes from**: the bundled resource
  (`src-tauri/resources/sfc_engine.dll`), else a dev tree's own build. It is
  **built like any other source we own**, not fetched:
  - `npm run tauri dev` builds it every run via `scripts/dev-bridge.ps1`, so
    a submodule change lands without a second command. **cargo is the change
    detection** — it fingerprints the crate and a no-op costs ~100 ms, so
    there is deliberately no mtime scan of our own beside it; a second one
    could only disagree with cargo's, and it would disagree by deciding
    nothing changed when something had. The staged copy is rewritten only
    when the BITS differ, because tauri's build script watches that file and
    an unconditional copy would relink the app on every start.
  - `release-win.ps1` builds it too, and **throws** where dev warns: a
    release that quietly shipped without it would look fine until a user
    pushed a sellfile.

  A tree that cannot build one gets an EMPTY stand-in — cargo needs the
  resource to exist to link, and unlike the creator's HTML there is no marker
  a loader could read, so the only safe stand-in is one that cannot load.
  `lib_path` therefore treats **zero bytes as "not a library"**: that is what
  stops a stand-in SHADOWING a real build, which is exactly what it did once
  — the app announced no capability, SFC correctly
  sent a `.hsf`, and every push failed.
- **Verified end to end** by `crates/sfclink/tests/decision_library.rs`
  (`--ignored`, needs the built library): the real preset against the real
  captured vault, through our loader and our request envelope.

> **The verdict channel.** The engine answers on two channels and
> `first_match` is the DECISION: a safeguard rescue is PROMOTED into it,
> while `first_non_excluded_match` — seeded from the pre-rescue `first_match`
> — keeps pointing at the sell rule that lost, i.e. the BASELINE. Resolving
> it the other way round reports SELL for every rescued piece. It is
> invisible on a `.hsf` (no rule there can be a keep-override source, so both
> channels agree) and live the moment a `.sfc` is judged, which is why
> `apply.rs` pins it with a test rather than a comment.

## Where the feed's gear comes from (bridge, then store)

`requestSfcSync` reads the **running game** first and falls back to the
**account store's last sync** — and the fallback is not a nicety, it is what
makes the two halves of the app agree.

Rüstmeister's own Gear screen reads the store (`store_get`, families `artifacts` /
`champions`), which persists and works offline. The SFC feed originally read
only the live bridge. With the game closed that produced a flat
contradiction: thousands of pieces listed on our Gear screen
while the creator said *"Database did not contain any gear items"*.

The two sources need no translation between them. The store caches exactly
what `artifacts_raw()` / `champions_raw()` returned — verified against the
live `index.db`, whose `artifacts` family is literally
`{"artifacts":[{"id":<id>,"kindId":1,…,"primary":{…},"rValue":0}]}`, the
same ArtifactLog rows the bridge emits (pinned by
`the_stored_snapshot_is_the_wire_shape`). So the fallback swaps the SOURCE
and nothing else.

Two failure modes are now reported rather than hidden, both for the same
reason — **an empty artifact list is indistinguishable from an empty
account** once SFC imports it:

- bridge unreachable AND nothing synced → the `requestSfcSync` request is
  answered with a JSON-RPC **error** (SFC shows its `message`), not an ack
  followed by empty notifications;
- a source that answers but reports no gear at all → likewise an error.

`uploadSfcFile` decides against the **store only** (`Source::Stored`), so a
document uploaded with the game closed judges the gear the user can actually
see instead of an empty vault. It never reads the game: SFC waits on the
answer, and a live vault walk on a large account (~9 s) plus the decision
outran SFC's 15 s request timeout — the push was applied while SFC reported
"Sellfile push failed". The account sync keeps the store seconds old while
the game runs, and the app re-judges against its own snapshot anyway.

**Both are account-aware.** The store keeps every account the sync has seen,
so a creator bound to account A is served A's stored vault even while the
game is logged into B — the live read is used only when the game IS the
account asked for. An account this app never synced is a JSON-RPC error
naming it ("account um… has not been synced by Rüstmeister"), not an empty vault.

`sfc_verdicts` (the Gear screen's filters) reads the STORE FIRST and the
bridge only when nothing was ever synced. The screen shows the store, so a
verdict about anything else would be about a piece the user cannot see — and
the live read is the expensive part: a full reflection walk over 8,000
artifacts takes seconds, while the evaluation takes a fraction of that.
The sync brings the store forward and the
page re-asks on every sync epoch. The retained sellfile carries the `playerId`
SFC stamped on the upload (every SFC request is stamped once its account is
bound — `SellfileCreator/userDocs/websocket-jsonrpc.md`, "Account
stamping"), and a sellfile built for another account than the one on screen
yields NO verdicts rather than judging the wrong vault; an unstamped one
judges whatever is shown. Measured with the retained real sellfile
(44k rules, 24 MB) against a large vault: parse + configure +
decide = **~460 ms in release**, dominated by rule building (SFC's own
`npm run sfc-engine:bench`, which prints the per-stage split).

**`Ore`** (the chaos-ore gate SFC added to the rule shape in August 2026:
`0` = never reworked only, `1` = reworked only, absent/`-1` = either) needs
nothing here at all — the decision library reads it and gates on the
`rerollsCount` we forward verbatim (the same field SFC's importer reads into
`REROLLCOUNT`; null = never reworked on both sides). A
sellfile from the lategame preset carries ~3k such rules, all `0`.

## When Rüstmeister and the creator disagree about a piece

Rüstmeister never asks SFC for a verdict. It judges its OWN stored gear with the
last `.sfc` SFC pushed, through the decision library; SFC judges the gear its
feed sent it with its own pipeline. A safeguard keeps the top pieces of a
group across the whole pool, so the two can part over a piece neither side
touched. Three things can part them:

- **the gear** — `sfc_verdicts` judges every stored row, while the feed
  leaves unclaimed inbox gear out (`split_gear`), and SFC's copy is only as
  fresh as its last sync;
- **the document** — an edit in the creator reaches Rüstmeister only with the
  next push;
- **the engine** — the library and SFC's app pipeline disagree on identical
  input: a parity bug for SFC.

`node scripts/sfc-verdict-check.mjs` tells them apart on one account. It
reads `index.db` only (the `artifacts`, `champions` and `sellfile` families)
and runs three judges over the same document: **app**, the library over every
stored row, as the Gear page and the Tick dialog read it; **feed**, the
library over what `sfclink::server::feed_snapshot` says the feed sends; and
**sfc**, SFC's own pipeline (`tests/repro/native-dll-decide-expected.ts`, the
reference its decision-parity test uses) over those same feed packets. The
Rüstmeister half is `crates/sfclink/examples/verdict_check.rs`, which calls the
app's own `decide_gear`.

- app ≠ feed is the gear; feed ≠ sfc is the engine. A not-yet-pushed edit
  (the document question) is checked by pushing and running again: a document
  saved from the creator is the RAW one, and the library only ever judges the
  pushed one.
- The stored document arrives with its Note overrides ALREADY applied
  (`buildPushedSfcPayload`); the answers only ride along so a reopened file
  restores them. The sfc judge therefore reads it with
  `NoteRecipeOverridesDisabled` set. Applying the answers a second time
  raised roll minimums and sold pieces the creator keeps — a false parting,
  not an engine one.
- Each parting is **keep/sell** (one judge sells what the other keeps) or
  **reason only** (same fate, different deciding rule). "Safeguarded" is the
  same test on both sides: the deciding rule is a safeguard's.
- `--ids <id>,<id>` shows those pieces whether they agree or not;
  `--dll <path>` judges with another library build (default: the one the app
  loads, `lib_path`'s order); `--json` for a script; `--no-build` reuses
  SFC's compiled test tree (the first run builds it, a minute or two). Needs
  cargo and the creator's `node_modules`.
- It writes the inputs and every verdict into a temp folder it names. That
  folder holds the account's gear: delete it when done.

## What the creator drives on the Gear screen

Two surfaces, both **one-way from SFC to us** — and that direction is not a
choice. SFC is the WebSocket client: it uploads and it pushes, and its
inbound dispatch (`externalCommands.ts`, `normalizeExternalEvent`) branches
only on `selectrule` / `artifacts` / `champions` / `inboxartifacts` /
`lastused` / `artifactbyheroid`. A notification we invented — say a
selection sent back — normalizes to a name that matches nothing and is
dropped in silence. `selectRule` is the ONLY server→SFC UI-control message
that exists.

**The sellfile's verdict per piece** — as a keep/sell WASH on every gear
card, two filter toggles ("SFC keep" / "SFC sell"), and the deciding rule's
name under the card. The three appear on different terms, deliberately:

- the **wash** paints always, toggles or not — it is how the screen reads at
  a glance, and gating it on the filters would show the colour only to
  someone who already knew to look for it;
- the **rule name** appears only while a toggle is on, i.e. while the user is
  actually asking about verdicts. Unasked, the colour already says which way
  a piece went and a caption on every card is noise;
- a piece the sellfile never judged wears **no wash at all** — absence of
  colour is what keeps "no verdict" distinct from "kept".

The caption carries the rule's NAME alone: prefixing it with "Keep"/"Sell"
would repeat in words what the colour already says. An unnamed rule falls
back to the verdict word, since a caption slot with nothing in it answers
nothing.

The rule name is `RuleRaw.RecipeName`, looked up by `EvalMatch.rule_index`
against the rules the engine was configured with. It is genuinely optional:
of the three reference exports only `anomalous.hsf` carries the field at all,
and there every value is blank — so a blank name is treated as absent and the
card shows the verdict word alone. `ConfigName` is its legacy alias, which
SFC promotes at parse time.

**The retained sellfile is PERSISTED, one PER ACCOUNT**, in that account's
store (`sellfile` family, `src-tauri/src/sellfile_shelf.rs`), so the profile
bundle carries it to the other PC; one SFC sent without a `playerId` stamp
belongs to no account and stays `sellfiles/sfc_unstamped.json`. It is SFC's to give
and nothing here can ask for it again, so holding it only in memory meant
every app restart silently disarmed the filters until the user exported once
more — for a file they had already handed us. Only the INPUTS are saved (file
name + `.sfc` text + the account stamp), never the verdicts: gear moves
between runs, so a cached verdict would be stale on arrival while a
re-evaluation is always current. A missing or corrupt file reads as "nothing
retained", which is the same honest state as no upload.

Each account keeps its own, and that is the point: SFC keeps a workspace
per account and the rules differ, so a sellfile only ever answers about the
account it was built for. One shared filename was the earlier design and the
bug — every export overwrote the previous one
whatever account it was for, so with more than one account only the most
recent export survived, and switching accounts disarmed the Gear filters
until the user exported again. A read now simply asks for the account on
screen; an UNSTAMPED sellfile (SFC's account not bound yet) answers for any
account that has none of its own, without displacing one that does.

`uploadSfcFile` retains the `.sfc` document itself in
`sfclink::verdicts::VerdictStore`, not just the evaluation, so the gear page
re-runs it against a later gear read — a piece upgraded after the upload
gets a current answer instead of a frozen one. Three states the UI is
careful about:

- **keep / sell** — the sellfile judged it.
- **no verdict** — the piece is in neither list, i.e. acquired since the
  upload. It matches NEITHER toggle. Folding it into "keep" would present a
  guess as the sellfile's answer.
- **no sellfile at all** — SFC has never uploaded, so the toggles are
  `hidden` rather than offering a question nothing can answer.

**The "SFC safeguarded" toggle** — a Safeguard decided to keep the piece
(a rule would have sold it, no rule named it, or the only rule keeping it is
marked `IgnoredBySafeguards`), SFC's own third state
(`gearInspectorVerdict.ts`, `isMatchKeptBySafeguard`). It is a property of the FORMAT which route can
answer it:

```
  .sfc  ──parse_sfc──→ recipes + safeguard_rules + safeguards_enabled
                            │
     raw artifacts/champions ┤
                            ▼
          collect_and_compute_safeguard_protection_core
                            ▼
          compute_merged_rules_core  ──→  .hsf   ← provenance lost HERE
```

`RuleRaw.__source` (`RULE_SOURCE_SAFEGUARDS`) marks an injected rule and
lives only in memory during generation — verified against the three reference
exports in `SellfileCreator/docs/orig/*.hsf`: `Rules` is the only top-level
key and not one rule carries an underscore field. So a compiled `.hsf` could
never answer this, which is the reason this app does not take one. On the
`.sfc` route the marker survives, and the state is answered per piece.

Three things follow, each deliberate:

- the toggle appears only when a verdict actually CARRIES the state
  (`useSfcVerdicts`'s `hasSafeguards`) — a sellfile whose safeguards are off,
  or that rescued nothing on this vault, offers no row that could only ever
  count zero;
- a safeguarded keep is its OWN answer, never folded into keep. It paints in
  `warning` rather than `success`, because no rule of the sellfile keeps the
  piece: only the safeguard's ranking does, and green would hide exactly
  that;
- the sell stage holds one back under its own reason ("kept by a
  safeguard"), not the plain "kept by the sellfile". A safeguarded piece is
  already `keep`, so it was always held — what changes is that the user
  overriding the hold is told which kind of protection they are overriding.

**Scope — the compare mode** (SFC's name; its own code still says `matched`).
It answers the question a sell verdict raises: sold COMPARED TO WHAT? Sold
pieces show at full strength, the gear that could replace them dims beside
them, and everything unrelated leaves the list. "SFC keep" alone flips the
focus — the surviving siblings lead and the sold piece dims.

The comparison key is **set + slot**, plus **faction for accessories** (a
faction-locked ring cannot replace one locked elsewhere, however alike they
look). Setless ARMOUR has no companions: it competes with nothing in
particular, so pairing it by slot alone would drag in everything. Setless
ACCESSORIES do — "no set" is a real kind of ring — and compete within slot
and faction, as SFC's `ACCESSORY_NO_SET_ID` grouping does.

**While comparing, the verdict toggles choose the FOCUS; they do not narrow
the rows.** SFC reads its Keep/Sell buttons the same way once its context
mode is on: Scope alone or "SFC sell" — sold pieces lead, alternatives dim;
"SFC keep" alone — alternatives lead, the sold piece dims; both — the whole
comparison at full strength. The page therefore filters with
`predicateWithout(gearSfcVerdict.id)` before grouping. Letting the toggles
filter first is what broke the mode: with "SFC keep"
on the sold anchors were gone before any sibling could be found, with "SFC
sell" on the alternatives were, and every comparison collapsed to a sold piece
standing alone. Pinned by `gear-sfc.spec.ts`.

Deliberately NOT ported from SFC: its sources-as-reference-set rule and its
deferred item filters. Both exist to reconcile Scope with SFC's own Sources
control, and our "Worn by" filter is a plain filter throughout. Scope stays
strictly presentational either way — it never reaches the evaluator or the
export, exactly as in SFC.

**Unmatched gear** is kept — never sell what the sellfile didn't call out —
but kept by DEFAULT rather than by decision, and the card says which: the
caption reads *Unmatched* in italic. A gap in the sellfile is worth seeing
as a gap rather than as an answer, so `ItemVerdict.matched` carries the
distinction out of the engine.

> Both verdict toggles on is a REAL state here (judged gear only), so the
> dimension deliberately omits the framework's `all` collapse. Everywhere
> else "every option on" selects the same rows and folds to "no filter";
> here it still excludes everything the sellfile never matched.

**The creator's selection** (`selectArtifacts` → `sfc://select-artifacts` →
`GearGridView.setSelection`). SFC sends its WHOLE selection on every click,
so this REPLACES rather than folds in, and an empty array is a deselect that
must clear — not a no-op. The grid stores ids the filter currently hides
too: dropping them would silently shrink a selection made elsewhere, and the
selection verbs already act only on what is shown.

## Status

- [x] Submodule vendored; Rüstmeister consumes SFC's BUILT artifacts (the app
      build and the decision library), no SFC source in our binary.
- [x] Bridge artifact-read emitting ArtifactLog rows (vault List + equipped
      map via `One(id)` — the lazy `All` enumerable doesn't reflect under
      IL2CPP; reads primary/secondary/ascend stat blocks). Verified live.
- [x] Bridge champion-read with equipped slot→artifactId map.
- [x] Rust: `.sfc` → decision library → preview (`sfclink::decide`,
      `server::decide_gear`). The compiled `.hsf` route is gone.
- [x] Rust: WebSocket feed for SFC (artifacts + champions + inboxArtifacts +
      lastUsed + `ArtifactByHeroID` notifications, `sfclink::server`), served
      from app start.
- [x] Gear screen: keep/sell card wash + deciding rule name, "SFC keep" /
      "SFC sell" filters off the last uploaded sellfile, Scope with SFC's
      focus semantics, and SFC's pushed selection mirrored into the grid.
- [x] Account routing: the creator launches on the account the feed serves
      (`?playerid`/`?playerName`/`?endpoint`), the feed serves the account
      SFC asks for and stamps what it served; champion rows carry
      `Name`/`Rarity`/`Affinity`/`RVault`.
- [x] The creator knows who it is talking to: `?clientName` on the embedded
      frame, a `capabilities` packet (name only, no feature tokens) for a
      separately installed one, and `?simple` for the streamlined view
      (`[sfc] simple`, on by default).
- [x] The creator stays MOUNTED across page switches (hidden, not
      unmounted) — its socket, synced gear and in-progress rules survive a
      trip to another screen.
- [x] The `.sfc` recipe document is received (`uploadSfcFile`, gated on
      announcing `SfcFileAsSellfile`) and judged by SFC's decision library,
      so the third verdict state ("safeguarded") is answered per piece.
- [x] Bridge: sell-by-id-list primitive (`/sell`, `SellArtifactsWithEquippedCmd`
      + `ArtifactsToSellDto.ArtifactsFromStorage`), wired preview → confirm →
      sell. *Needs one live run to confirm against the current game build.*

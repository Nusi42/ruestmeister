# AppModel root — live capture

Captured live via `/debug-session` (injected bridge, logged in).

- Type: `Client.Model.AppModel` in interop assembly **`Unity.Model`**
- `AppModel.Instance` is the game's root model singleton (static property).
- `/inspect` roots at `AppModel.Instance._userWrapper` (type
  `Client.Model.Guard.UserWrapper`) — see `UserSession` / `_userWrapper` below.

## Session root (`UserWrapper`, the `/inspect` root) top-level wrappers
`User, Social, Account, Heroes, Artifacts, BlackMarket, Stages, Village, Forge,
MagicShop, Normalization, Shards, Inbox, Chat, Offers, Payment, Subscriptions,
Quests, PeriodicQuests, UserGameSettings, …`

## AppModel managers (notable, from the live property dump)
Request/response + auto-refresh managers:
`ServerRequestResponse, AllianceRequestResponse, PaymentsAutoRefresh,
LiveArenaMatchMakingAutoRefresh, LiveArenaDraftRequestResponseManager,
LiveArenaBattleRequestResponseManager, SiegeAutoRefresh, Arena3X3Manager,
SpecialProgramRequestResponseManager`.

Systems:
`Settings, ServiceMessages, Payments, StaticDataManager, BattleResultsCache,
NetworkUsageTracker, Time, LazyData (LazyDataManager), TextResources, Auth, Chat,
BattleStateNotifier, Journals (IBattleJournals), AutoRefresh, GameService,
Localizer, Config, Wizard, Advertisement`.

Direct fields of interest:
`UserSession` (type `UserSession`), `_userWrapper` (type `UserWrapper`),
`_userThread`, `_mainThread`, `_ticks`, `Events` (EventQueue), `UserEvents`,
`CmdQueue` (ICmdQueue), `_runningCommands`, `_commandsSession`, `UserId` (Int64),
`ClientVersion` (AppVersion), `IsBattleInProgress` (bool), `IsBattleState`
(bool), `StaticData` (ClientStaticData).

Note `BattleStateNotifier`, `IsBattleInProgress`, `Journals`, and
`LiveArenaBattleRequestResponseManager` are AppModel-level (parents of the
`/inspect` root), so not reachable by descending from `UserWrapper`.

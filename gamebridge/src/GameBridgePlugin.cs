using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Net;
using System.Text;
using System.Threading;
using BepInEx;
using BepInEx.Logging;
using BepInEx.Unity.IL2CPP;
using Il2CppInterop.Runtime.Injection;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace Ruestmeister.GameBridge
{
    /// <summary>
    /// In-game HTTP bridge for Rüstmeister. Runs a loopback listener the desktop
    /// app's `gamelink` client talks to. Started minimal (/status); endpoints
    /// are added as the autopilot needs them.
    /// </summary>
    [BepInPlugin(PluginId, "ruestmeister Game Bridge", "0.7.1-dev")]
    public sealed class GameBridgePlugin : BasePlugin
    {
        public const string PluginId = "ruestmeister.gamebridge";

        // Loopback only — no URL ACL / elevation needed. Host must be the literal
        // "localhost"; HTTP.sys rejects the 127.0.0.1 form for this prefix.
        // The bridge port comes from config: the injector/launcher sets
        // RUESTMEISTER_BRIDGE_PORT before the plugin loads. The fallback covers the
        // dev-only doorstop path, which doesn't set it (AppConsts is generated
        // from shared/app-consts.json, the one source for the number).
        private static readonly int? AppPort = ParseAppPort();
        private static readonly int Port = AppPort ?? AppConsts.DEFAULT_BRIDGE_PORT;
        private static readonly string Prefix = $"http://localhost:{Port}/";

        private static int? ParseAppPort()
        {
            var s = System.Environment.GetEnvironmentVariable("RUESTMEISTER_BRIDGE_PORT");
            return int.TryParse(s, out int p) && p > 0 ? p : (int?)null;
        }

        /// <summary>
        /// Where <see cref="Port"/> came from. The fallback equals the app's
        /// default, so the port NUMBER alone cannot tell the two apart — and a
        /// silently ignored handoff would only surface the day the app picks a
        /// different port (its listener then waits somewhere we never listen).
        /// Logged so that failure is visible immediately instead.
        /// </summary>
        private static string PortSource =>
            AppPort.HasValue ? "from the app" : "app handoff MISSING, using the built-in default";

        internal static ManualLogSource Trace;

        // Work that must touch Unity APIs is queued here by HTTP worker threads
        // and drained on the main thread by <see cref="BridgePump"/>. The label
        // rides along so an overrun can name the endpoint that caused it —
        // "a frame took 40 ms" is not actionable, "/artifacts took 40 ms" is.
        private static readonly ConcurrentQueue<(string Label, Action Work)> MainThreadWork = new();

        /// <summary>
        /// What the pump cost the game, read via <c>/pump-stats</c>. Written
        /// ONLY from the main thread (the drain) and read from HTTP worker
        /// threads; the fields are independent counters rather than a
        /// consistent snapshot, so a read can catch a torn set. That is fine —
        /// this measures frame time, it does not account for it.
        ///
        /// Worst-case is kept rather than an average because the average is
        /// exactly what hides a hitch: 200 quiet frames and one 40 ms stall
        /// average out to nothing, and the 40 ms is the thing being hunted.
        /// </summary>
        private static long _pumpFrames;      // frames that ran at least one item
        private static long _pumpItems;       // items executed
        private static long _pumpOverruns;    // frames that left the queue non-empty
        private static double _pumpWorstMs;   // longest single drain
        private static string _pumpWorstLabel = "";
        private static double _pumpWorstItemMs;  // longest single ITEM (the un-preemptable part)
        private static string _pumpWorstItemLabel = "";
        // The GAME's frame rhythm, whatever caused a stall: the gap between two
        // pump Updates is one rendered frame. This is the number a player
        // feels as lag; the counters above only say what the bridge spent.
        private static long _lastUpdateTicks;
        private static double _worstGapMs;
        private static long _slowFrames;      // gaps above SlowFrameMs
        private const double SlowFrameMs = 50.0;

        private HttpListener _listener;
        private Thread _serverThread;
        private volatile bool _running;

        public override void Load()
        {
            Trace = Log;
            Trace.LogInfo("ruestmeister game bridge loading…");

            ClassInjector.RegisterTypeInIl2Cpp<BridgePump>();
            var host = new GameObject("RuestmeisterGameBridge");
            UnityEngine.Object.DontDestroyOnLoad(host);
            host.hideFlags = HideFlags.HideAndDontSave;
            host.AddComponent<BridgePump>();

            StartServer();
        }

        /// <summary>
        /// How long the pump may spend on bridge work in a single frame. Work
        /// runs on the thread that renders, so this IS a frame-time budget: at
        /// 60 fps the frame is ~16.7 ms, and spending ~2 ms of it costs a
        /// noticeable-but-not-dropped fraction. Draining without a ceiling made
        /// the game stutter for anyone playing while the app was open — the
        /// app's health/resource/sync polls interrupt the main thread every
        /// ~1.5 s on average, forever.
        ///
        /// This is a floor, not a hard cap: the check is BETWEEN items, so one
        /// long item still overruns (it cannot be pre-empted). It bounds the
        /// pile-up — several queued items no longer land in one frame — which
        /// is the case that produced visible hitches.
        ///
        /// RAISED 2.0 -> 5.0 once the callers stopped being the problem. The
        /// budget SPLITS work across frames; it does not make work cheaper, so
        /// a tight budget is only worth its cost while single items are big
        /// enough to pile up. They no longer are: the battle reader asks in
        /// batched waves and the sync/icon warm no longer run during a fight,
        /// which measured live (fight held open) as a worst item of
        /// 4.33 ms and — the number that matters here — overrunFrames of ZERO
        /// across ten samples. Nothing was queueing behind the budget any more,
        /// so the splitting had become pure latency: a wave that fits in one
        /// frame is kinder delivered in one frame than deliberately spread over
        /// three. 5.0 leaves the ceiling above the measured worst item while
        /// staying well inside a 16.7 ms frame.
        /// </summary>
        internal const double FrameBudgetMs = 5.0;

        /// <summary>
        /// Most lines one /batch may carry. A batch runs as a single
        /// main-thread work item, so its length is how long the game can be
        /// frozen by one request.
        /// </summary>
        private const int MaxBatchOps = AppConsts.BRIDGE_MAX_BATCH_OPS;

        /// <summary>
        /// Drains queued main-thread work, up to <see cref="FrameBudgetMs"/> per
        /// frame. Called every frame by the pump; leftovers wait for the next
        /// one, which is safe because every enqueuer blocks on its own item
        /// (see <see cref="OnMainThreadTyped{T}"/>) and so never queues two —
        /// nothing in the queue is waiting on anything else in it.
        ///
        /// Always runs at least one item: a budget already spent by the frame
        /// itself must not starve the queue into a timeout.
        /// </summary>
        internal static void DrainMainThreadWork()
        {
            // Cheapest possible exit for the overwhelmingly common case: an
            // idle queue must cost one atomic read per frame and nothing else,
            // so the instrumentation below never runs on a quiet frame. The
            // frame-gap clock is the one exception: one timestamp per frame.
            long tick = Stopwatch.GetTimestamp();
            if (_lastUpdateTicks != 0)
            {
                double gapMs = (tick - _lastUpdateTicks) * 1000.0 / Stopwatch.Frequency;
                if (gapMs > _worstGapMs) _worstGapMs = gapMs;
                if (gapMs > SlowFrameMs) _slowFrames++;
            }
            _lastUpdateTicks = tick;
            FrameCap.Tick();
            if (MainThreadWork.IsEmpty) return;

            long start = Stopwatch.GetTimestamp();
            double budgetTicks = FrameBudgetMs / 1000.0 * Stopwatch.Frequency;
            double toMs = 1000.0 / Stopwatch.Frequency;
            long itemStart = start;
            int items = 0;
            string last = null;
            do
            {
                if (!MainThreadWork.TryDequeue(out var entry)) break;
                try { entry.Work(); }
                catch (Exception ex) { Trace.LogError("main-thread work: " + ex); }

                items++;
                last = entry.Label;
                long now = Stopwatch.GetTimestamp();
                double itemMs = (now - itemStart) * toMs;
                if (itemMs > _pumpWorstItemMs)
                {
                    _pumpWorstItemMs = itemMs;
                    _pumpWorstItemLabel = entry.Label;
                }
                itemStart = now;
            }
            while (Stopwatch.GetTimestamp() - start < budgetTicks);

            double frameMs = (Stopwatch.GetTimestamp() - start) * toMs;
            _pumpFrames++;
            _pumpItems += items;
            // The queue still holding work means the budget cut the drain
            // short — the deferral this budget exists to cause.
            if (!MainThreadWork.IsEmpty) _pumpOverruns++;
            if (frameMs > _pumpWorstMs)
            {
                _pumpWorstMs = frameMs;
                _pumpWorstLabel = last ?? "";
            }
        }

        /// <summary>
        /// The pump's cost so far, and a reset (<c>?reset=1</c>) so a
        /// measurement can be scoped to one play session. Worst-case entries
        /// name the endpoint responsible.
        /// </summary>
        internal static string PumpStats(bool reset)
        {
            var sb = new StringBuilder(320);
            sb.Append('{');
            sb.Append("\"budgetMs\":").Append(Json.Number(FrameBudgetMs)).Append(',');
            sb.Append("\"frames\":").Append(Json.Number(_pumpFrames)).Append(',');
            sb.Append("\"items\":").Append(Json.Number(_pumpItems)).Append(',');
            sb.Append("\"overrunFrames\":").Append(Json.Number(_pumpOverruns)).Append(',');
            sb.Append("\"worstFrameMs\":").Append(Json.Number(Math.Round(_pumpWorstMs, 2))).Append(',');
            sb.Append("\"worstFrameLabel\":").Append(Json.String(_pumpWorstLabel)).Append(',');
            sb.Append("\"worstItemMs\":").Append(Json.Number(Math.Round(_pumpWorstItemMs, 2))).Append(',');
            sb.Append("\"worstItemLabel\":").Append(Json.String(_pumpWorstItemLabel)).Append(',');
            sb.Append("\"worstGapMs\":").Append(Json.Number(Math.Round(_worstGapMs, 2))).Append(',');
            sb.Append("\"slowFrames\":").Append(Json.Number(_slowFrames)).Append(',');
            sb.Append("\"vaultRead\":").Append(Json.Number(ArtifactReader.RowsRead)).Append(',');
            sb.Append("\"vaultToRead\":").Append(Json.Number(ArtifactReader.RowsToRead)).Append(',');
            sb.Append("\"queued\":").Append(Json.Number(MainThreadWork.Count));
            sb.Append('}');
            if (reset)
            {
                _pumpFrames = _pumpItems = _pumpOverruns = 0;
                _pumpWorstMs = _pumpWorstItemMs = _worstGapMs = 0;
                _slowFrames = 0;
                _pumpWorstLabel = _pumpWorstItemLabel = "";
            }
            return sb.ToString();
        }

        private void StartServer()
        {
            _running = true;
            _serverThread = new Thread(ServerLoop) { IsBackground = true, Name = "ruestmeister-bridge" };
            _serverThread.Start();
        }

        private void ServerLoop()
        {
            try
            {
                _listener = new HttpListener();
                _listener.Prefixes.Add(Prefix);
                try { _listener.Start(); }
                catch (HttpListenerException ex)
                {
                    // The one failure a user can actually hit and fix: another
                    // program owns the port. Without naming it, the app can
                    // only report a generic "offline" and the cause is
                    // invisible. The app picks a free port before injecting
                    // (gamelink::ports), so reaching this means the port was
                    // taken in the moments between that check and this Start.
                    Trace.LogError(
                        "bridge cannot listen on " + Prefix + " — port " + Port
                        + " is in use by another program (win32 " + ex.ErrorCode
                        + "). Set ports.bridge in the app config to a free port. " + ex.Message);
                    return;
                }
                Trace.LogInfo("bridge listening on " + Prefix + " (port " + PortSource + ")");
                while (_running)
                {
                    HttpListenerContext ctx;
                    try { ctx = _listener.GetContext(); }
                    catch (HttpListenerException) { if (!_running) break; continue; }
                    ThreadPool.QueueUserWorkItem(_ => Handle(ctx));
                }
            }
            catch (Exception ex) { Trace.LogError("server loop: " + ex); }
        }

        private void Handle(HttpListenerContext ctx)
        {
            if (!BridgeKey.Allows(ctx.Request))
            {
                ctx.Response.StatusCode = 403;
                Respond(ctx, Json.Error("no key"));
                return;
            }
            var query = ctx.Request.QueryString;
            string body;
            // Attributes any main-thread work this request queues (the label is
            // read at Enqueue, on this thread).
            _currentEndpoint = ctx.Request.Url.AbsolutePath;
            try
            {
                body = ctx.Request.Url.AbsolutePath switch
                {
                    // Answered OFF the main thread on purpose: a probe for
                    // main-thread cost must not add to it, or queue behind the
                    // very stall it is trying to report.
                    "/pump-stats" => PumpStats(query["reset"] == "1"),
                    "/status" => OnMainThread(Endpoints.Status),
                    // The frame cap lifted for `uncapMs` (0: given back) —
                    // while BEST searches, so each bridge request waits for
                    // a shorter frame (FrameCap).
                    "/frame-cap" => OnMainThread(() => FrameCap.Lease(int.TryParse(query["uncapMs"], out var ms) ? ms : 0)),
                    "/resources" => OnMainThread(Endpoints.Resources),
                    "/account" => OnMainThread(Endpoints.Account),
                    // NOT wrapped in OnMainThread: the reader hops on per batch
                    // itself so Unity renders frames between them (an 8k vault
                    // was one ~3.8 s stall). Wrapping it would deadlock — the
                    // outer callback would hold the pump its inner hops wait on.
                    "/artifacts" => ArtifactReader.All(),
                    // Levels only, for the ids asked for — the upgrade driver's
                    // before/after read. NOT wrapped: it takes its own single
                    // hop, and the work is the ids' size, not the vault's.
                    "/artifact-levels" => ArtifactReader.Levels(query["ids"]),
                    // The same, but whole rows — refreshing the few pieces the
                    // app knows changed. A level alone cannot redraw a card:
                    // every stat on it scales with the level.
                    // NOT wrapped in OnMainThread — both hop on themselves.
                    "/artifact-rows" => ArtifactReader.Rows(query["ids"]),
                    // NOT wrapped: one hop to collect, then fingerprints in
                    // time slices. `since` is the caller's last ticket.
                    "/artifact-index" => ArtifactReader.Index(query["since"]),
                    "/artifact-icon-urls" => OnMainThread(() => ArtifactIcons.IconUrls(query["ids"]), 30000),
                    // NOT wrapped in OnMainThread — hops in time slices, as /artifacts does.
                    "/champions" => ChampionReader.All(query["ids"]),
                    "/upgrade" => OnMainThread(() => ArtifactUpgrader.Upgrade(
                        query["id"], query["levelLimit"], query["location"],
                        query["dto"], query["cmd"], query["artifactField"],
                        query["locationField"], query["levelLimitField"]), 30000),
                    "/sell" => OnMainThread(() => ArtifactSeller.Sell(query["ids"], query["dto"], query["cmd"], query["storageField"], query["heroesField"]), 30000),
                    // NOT wrapped in OnMainThread: the equipper hops onto the
                    // main thread per step and waits off it in between, so the
                    // game can run the frames that apply each command. With
                    // `targets` it is the BATCH: one plan for many champions,
                    // or with dryRun=0 their equip in waves (EquipBatch).
                    "/equip" => string.IsNullOrEmpty(query["targets"])
                        ? ArtifactEquipper.Equip(query["heroId"], query["ids"], query["dryRun"] == "1", EquipNames(query))
                        : query["dryRun"] == "0"
                            ? ArtifactEquipper.EquipBatch(query["targets"], EquipNames(query))
                            : ArtifactEquipper.PlanBatch(query["targets"], EquipNames(query),
                                ParseInt(query["gearBias"]), ParseInt(query["accBias"])),
                    "/overlay-close-all" => OnMainThread(UiControl.CloseAllOverlays, 15000),
                    "/context-inspect" => OnMainThread(() => Batchable("/context-inspect", query), 15000),
                    // Many paths, ONE main-thread hop (see ContextTools.InspectMany).
                    // The battle recorder's snapshot is built from this: per-path
                    // reads cost the render thread 150-250 interruptions a turn.
                    "/context-inspect-many" => OnMainThread(() => Batchable("/context-inspect-many", query), 20000),
                    // The engine's own per-command results, captured by a hook
                    // (BattleEvents); each record is then walked through the
                    // two inspect routes above as `dialog=@battle-event:SEQ`.
                    "/battle-events" => OnMainThread(() => BattleEvents.Serve(
                        query["install"], query["type"], query["method"], query["from"], query["clear"], query["cap"],
                        query["dialog"], query["path"]), 20000),
                    // Calls of caller-named game methods, captured by hooks
                    // (CallEvents); an argument is walked as
                    // `dialog=@call-event:SEQ:N`. Installing patches on the
                    // main thread; a plain listing is a lock, served here.
                    "/call-events" => query["install"] == "1"
                        ? OnMainThread(() => CallEvents.Install(query["hooks"]), 20000)
                        : CallEvents.List(query["from"]),
                    "/context-call" => OnMainThread(() => Batchable("/context-call", query), 20000),
                    "/graph-clone" => OnMainThread(() => Batchable("/graph-clone", query), 60000),
                    "/call-static" => OnMainThread(() => StaticInvoker.Call(query["type"], query["method"], query["arg"], query["args"], query["hold"]), 20000),
                    "/call-new" => OnMainThread(() => Batchable("/call-new", query), 20000),
                    // Objects kept by name across requests (Held): a call on
                    // one, and the list / drop endpoint.
                    "/call-held" => OnMainThread(() => Batchable("/call-held", query), 20000),
                    "/held" => OnMainThread(() => Batchable("/held", query), 15000),
                    // Several of the routes above in ONE hop (see Batch).
                    "/batch" => Batch(ctx.Request),
                    "/views" => OnMainThread(Endpoints.Views),
                    "/ui-tree" => OnMainThread(() => ViewProbe.Tree(query["depth"]), 20000),
                    "/view-containers" => OnMainThread(ViewProbe.ContainerReport),
                    "/ui-invoke" => OnMainThread(() => Batchable("/ui-invoke", query), 20000),
                    "/debug-session" => OnMainThread(GameProbe.DebugSession),
                    "/inspect" => OnMainThread(() => Inspector.Describe(query["path"])),
                    "/appmodel-inspect" => OnMainThread(() => Inspector.DescribeAppModel(query["path"])),
                    "/effect-names" => OnMainThread(Inspector.EffectNames, 20000),
                    "/skill-names" => OnMainThread(Inspector.SkillNames, 30000),
                    "/skill-descriptions" => OnMainThread(() => Inspector.SkillDescriptions(query["ids"]), 60000),
                    "/skill-types" => OnMainThread(() => SkillStatic.SkillTypes(query["ids"], query["from"], query["count"]), 60000),
                    "/static-list" => OnMainThread(() => SkillStatic.StaticList(query["key"], query["ids"], query["from"], query["count"], query["fields"]), 60000),
                    "/hero-names" => OnMainThread(Inspector.HeroNames, 60000),
                    // A champion type's sheet at ANY level/rank — the game's own
                    // calculator against a detached copy (HeroStats). Read-only:
                    // the session's hero is cloned, never written.
                    "/hero-stats" => OnMainThread(() => HeroStats.BaseStats(
                        query["hero"], query["heroType"], query["level"], query["grade"],
                        query["form"], query["statsType"], query["statsMethod"],
                        query["members"]), 20000),
                    // The running events: rules and the milestones of the band holding `level` (EventsReader).
                    "/events" => OnMainThread(() => EventsReader.Events(query["level"]), 20000),
                    "/marker-names" => OnMainThread(MarkerNames.All, 20000),
                    "/static-names" => OnMainThread(() => Inspector.StaticNames(query["key"], query["fields"], query["idField"]), 60000),
                    "/find-types" => OnMainThread(() => GameProbe.FindTypes(query["q"], query["limit"]), 60000),
                    "/localize-debug" => OnMainThread(() => Inspector.LocalizeDebug(query["key"]), 15000),
                    // The client's language plus many l10n keys' texts in it, one
                    // hop (the app's per-language game-names store reads by this).
                    "/localize-many" => OnMainThread(() => Inspector.LocalizeMany(query["keys"]), 15000),
                    "/assets" => OnMainThread(() => GameAssets.List(query["type"], query["q"], query["limit"]), 20000),
                    "/icon-by-name" => OnMainThread(() => GameAssets.IconByName(query["name"]), 20000),
                    "/bundles" => OnMainThread(GameAssets.Bundles, 20000),
                    "/bundle-assets" => OnMainThread(() => GameAssets.BundleAssets(query["bundle"], query["q"], query["limit"]), 20000),
                    "/icon-from-bundle" => OnMainThread(() => GameAssets.IconFromBundle(query["bundle"], query["name"], query["max"]), 20000),
                    "/load-bundle" => OnMainThread(() => GameAssets.LoadBundleFromDisk(query["path"]), 30000),
                    "/icon" => OnMainThread(() => GameAssets.Icon(query["kind"], query["id"]), 20000),
                    // Many ids, ONE catalogue walk (see GameAssets.IconMany).
                    // Longer ceiling than /icon: the call does N sprites' work,
                    // and the caller batches precisely to pay this hop once.
                    "/icons" => OnMainThread(() => GameAssets.IconMany(query["kind"], query["ids"]), 60000),
                    "/appmodel-call" => OnMainThread(() => Inspector.CallOnAppModelPath(query["path"], query["method"], query["arg"]), 20000),
                    "/type-call" => OnMainThread(() => Inspector.CallOnTypePath(query["type"], query["path"], query["method"], query["arg"]), 20000),
                    "/probe" => OnMainThread(() => Inspector.Probe(query["path"], query["root"])),
                    "/probe-many" => OnMainThread(() => Inspector.ProbeMany(query["paths"], query["root"])),
                    "/probe-type" => OnMainThread(() => Inspector.ProbeType(query["name"])),
                    "/call" => OnMainThread(() => Batchable("/call", query), 20000),
                    "/command" => OnMainThread(() => Endpoints.Command(query["type"], query["args"], query["native"], query["specs"]), 20000),
                    "/invoke" => OnMainThread(() => Endpoints.Invoke(query["view"], query["method"], query["arg"]), 20000),
                    _ => Json.Error("unknown endpoint"),
                };
            }
            catch (Exception ex)
            {
                Trace.LogWarning("endpoint " + ctx.Request.Url.AbsolutePath + " threw: " + ex);
                body = Json.Error(ex.GetBaseException().Message);
            }
            Respond(ctx, body);
        }

        /// <summary>
        /// Packs the /equip query into the equipper's name bag. Every game
        /// name arrives from the caller (the Rust side reads the SSOT), so the
        /// plugin stays a generic command runner; only the vault ceilings fall
        /// back to the embedded surface when the caller omits them.
        /// </summary>
        private static ArtifactEquipper.Names EquipNames(System.Collections.Specialized.NameValueCollection q)
        {
            var names = new ArtifactEquipper.Names
            {
                ActivateCmd = q["activateCmd"],
                DeactivateCmd = q["deactivateCmd"],
                Capacity = ParseInt(q["capacity"]),
                AccessoryCapacity = ParseInt(q["accessoryCapacity"]),
                HeroAscension = ParseInt(q["heroAscension"]),
                HeroRank = ParseInt(q["heroRank"]),
                HeroFaction = ParseInt(q["heroFaction"]),
                FactionField = q["factionField"],
                // The one-call route's name bag. Absent = the walk, which is
                // slower but complete, so none of these is required.
                BulkCmd = q["bulkCmd"],
                BulkDto = q["bulkDto"],
                DeactivateManyCmd = q["deactivateManyCmd"],
                BulkHeroField = q["bulkHeroField"],
                BulkMovesField = q["bulkMovesField"],
                BulkPresetIdsField = q["bulkPresetIdsField"],
                BulkAutoEquipField = q["bulkAutoEquipField"],
                MoveToField = q["moveToField"],
            };
            foreach (string part in (q["accessorySlots"] ?? "").Split(','))
                if (int.TryParse(part.Trim(), out int slot)) names.AccessorySlots.Add(slot);
            // "slot:need" pairs, straight from the SSOT unlock tables.
            ParsePairs(q["slotRank"], names.SlotRank);
            ParsePairs(q["slotAscension"], names.SlotAscension);
            return names;
        }

        private static void ParsePairs(string raw, System.Collections.Generic.Dictionary<int, int> into)
        {
            foreach (string part in (raw ?? "").Split(','))
            {
                var kv = part.Split(':');
                if (kv.Length == 2 && int.TryParse(kv[0].Trim(), out int k)
                    && int.TryParse(kv[1].Trim(), out int v))
                    into[k] = v;
            }
        }

        /// <summary>A read with <c>compact=1</c> answered compact
        /// (<see cref="Il2CppUi.Compact"/>), the flag down again after.</summary>
        private static string Compacted(System.Collections.Specialized.NameValueCollection query, Func<string> read)
        {
            Il2CppUi.Compact = query["compact"] == "1";
            try { return read(); }
            finally { Il2CppUi.Compact = false; }
        }

        private static int ParseInt(string raw) =>
            int.TryParse((raw ?? "").Trim(), out int v) ? v : 0;

        /// <summary>The routes <c>/batch</c> can run, read off their query ONCE
        /// for both a direct request and a batch line; null for any other
        /// route. Must run on the main thread.</summary>
        private static string Batchable(string route, System.Collections.Specialized.NameValueCollection query) => route switch
        {
            "/context-inspect" => Compacted(query, () => ContextTools.Inspect(query["dialog"], query["context"], query["path"], query["decodeCells"] == "1", query["fields"])),
            "/context-inspect-many" => Compacted(query, () => ContextTools.InspectMany(query["dialog"], query["context"], query["paths"], query["decodeCells"] == "1", query["fields"])),
            "/context-call" => ContextTools.Call(query["dialog"], query["context"], query["path"], query["method"], query["arg"], query["argPath"], query["arg2"], query["argInts"], query["argOpt"], query["probe"] == "1", query["hold"], query["args"]),
            "/call-new" => StaticInvoker.CallOnNew(query["type"], query["method"], query["args"], query["set"], query["ctor"], query["hold"], query["holdResult"]),
            "/call-held" => StaticInvoker.CallHeld(query["name"], query["method"], query["args"], query["holdResult"], query["set"]),
            "/held" => Held.Serve(query["drop"], query["hold"], query["at"]),
            // A shadow's snapshot and its restore ride one hop each.
            "/graph-clone" => GraphClone.Serve(query["from"], query["hold"], query["copy"], query["share"], query["census"] == "1"),
            // A scene object (a map tile) and a model call (IsPassed): the
            // Cursed City reads one per stage, ~200 of them, so they batch.
            "/ui-invoke" => ViewProbe.InvokeAnywhere(query["object"], query["method"], query["probe"] == "1", query["path"], query["fields"]),
            "/call" => Inspector.CallOnPath(query["path"], query["method"], query["arg"]),
            _ => null,
        };

        /// <summary>
        /// SEVERAL requests in ONE main-thread hop. The body is one request per
        /// line — <c>/route?key=value&amp;key=value</c>, values percent-encoded
        /// — over the held-object and context routes only (inspect, inspect-
        /// many, context-call, call-new, call-held, held, ui-invoke, call). They run in order on
        /// the main thread inside a single queued item and stop at the first
        /// one that answers an error (a <c>holdError</c> does not stop it),
        /// since the lines after it usually name what that one should have
        /// produced. The answer is each line's ordinary JSON, in order, plus
        /// where it stopped and what each line cost.
        ///
        /// WHY: every route is a hop onto the render thread, and a hop waits
        /// for the next frame. A shadow battle step (make the AI's move, build
        /// the command, apply it, read its results, read the board) was a dozen
        /// hops of a few milliseconds' work each — the frame waits were the
        /// step. Batched, the work is the same and the waits are one.
        ///
        /// REPEATED: <c>/batch?repeat=N&amp;until=ADDR=VALUE[&amp;until=…]&amp;sliceMs=M</c>
        /// runs the lines again and again in the same hop — a shadow battle
        /// played on move after move, as the game's own quick battle plays a
        /// whole fight in one call — until any <c>until</c> reads true BEFORE a
        /// round (an address as <c>dp:</c> takes it, <c>root|path</c>, whose
        /// scalar's value text equals VALUE: <c>true</c>, <c>-1</c>), a line
        /// fails, N rounds ran, or the round that crossed <c>sliceMs</c>
        /// (default 20) ended — the caller asks again for more. The answer is
        /// the LAST round's replies plus <c>rounds</c> and <c>met</c> (an
        /// <c>until</c> read true). Game paths and values come from the caller.
        ///
        /// A REPEATED BLOCK inside a batch:
        /// <c>#repeat?max=N&amp;until=…[&amp;until=…]&amp;sliceMs=M</c>, lines,
        /// <c>#end</c>. The lines between run again and again, in place, until
        /// any <c>until</c> reads true BEFORE a round, a line fails, N rounds
        /// ran, or the round that crossed <c>sliceMs</c> (default 20) ended —
        /// the enemy's moves after a cast, played inside the batch that tries
        /// every cast at one board. The block answers as ONE result:
        /// <c>{"rounds":n,"met":bool,"stopped":i,"results":[the last
        /// round's replies]}</c>; a line failing inside it ends the block, not
        /// the batch. Blocks do not nest.
        /// </summary>
        private static string Batch(HttpListenerRequest req)
        {
            string text;
            using (var reader = new System.IO.StreamReader(req.InputStream, req.ContentEncoding ?? Encoding.UTF8))
                text = reader.ReadToEnd();
            var ops = new List<(string Route, System.Collections.Specialized.NameValueCollection Query)>();
            foreach (string raw in text.Split('\n'))
            {
                string line = raw.Trim();
                if (line.Length == 0) continue;
                int q = line.IndexOf('?');
                string route = q < 0 ? line : line.Substring(0, q);
                var query = new System.Collections.Specialized.NameValueCollection();
                if (q >= 0)
                {
                    foreach (string pair in line.Substring(q + 1).Split('&'))
                    {
                        if (pair.Length == 0) continue;
                        int eq = pair.IndexOf('=');
                        string k = Uri.UnescapeDataString(eq < 0 ? pair : pair.Substring(0, eq));
                        string v = eq < 0 ? "" : Uri.UnescapeDataString(pair.Substring(eq + 1));
                        query[k] = v;
                    }
                }
                ops.Add((route, query));
            }
            if (ops.Count == 0) return Json.Error("batch: no lines");
            var blocks = ParseBlocks(ops, out string blockError);
            if (blockError != null) return Json.Error(blockError);
            // Every op of a batch runs inside ONE main-thread work item, and
            // the pump's frame budget is checked BETWEEN items, never inside
            // one — so a batch is un-preemptable by design and nothing here
            // bounded it. A runaway caller could hand the render thread
            // minutes of work, outlive its own 30s timeout (whereupon the
            // reply is thrown away but the work carries on), and leave the
            // game frozen with nothing to show for it. The biggest batch any
            // caller actually builds is the shadow's replay chunk plus its
            // setup, well under this.
            if (ops.Count > MaxBatchOps)
                return Json.Error("batch: too many lines (" + ops.Count + " > " + MaxBatchOps + ")");

            var rq = req.QueryString;
            int repeat = ParseInt(rq["repeat"]) is int r && r > 0 ? Math.Min(r, 10000) : 1;
            string[] until = rq.GetValues("until") ?? new string[0];
            double sliceMs = ParseInt(rq["sliceMs"]) is int sm && sm > 0 ? sm : 20;

            return OnMainThread(() =>
            {
                long began = Stopwatch.GetTimestamp();
                StringBuilder sb = null, ms = null;
                int stopped = -1, rounds = 0;
                bool met = false;
                for (int round = 0; round < repeat; round++)
                {
                    if (Met(until)) { met = true; break; }
                    if (round > 0 && (Stopwatch.GetTimestamp() - began) * 1000.0 / Stopwatch.Frequency >= sliceMs) break;
                    rounds++;
                    sb = new StringBuilder(ops.Count * 256);
                    ms = new StringBuilder(ops.Count * 6);
                    sb.Append("{\"results\":[");
                    for (int i = 0; i < blocks.Count; i++)
                    {
                        var node = blocks[i];
                        long t0 = Stopwatch.GetTimestamp();
                        string body = node.Block != null ? RunBlock(node.Block) : RunLine(node.Route, node.Query);
                        if (i > 0) { sb.Append(','); ms.Append(','); }
                        sb.Append(body);
                        ms.Append(Json.Number(Math.Round((Stopwatch.GetTimestamp() - t0) * 1000.0 / Stopwatch.Frequency, 2)));
                        // The routes above spell a failure as a TOP-LEVEL `error`;
                        // that is the only thing that stops a batch.
                        //
                        // A `holdError` used to stop it too, on both counts
                        // wrongly. It rides inside an `"ok":true` reply — the
                        // call LANDED and only the hold came back empty (a method
                        // that returned nothing), so the ops after it are still
                        // worth running. And the test was a `Contains` over the
                        // whole body, which a dump of arbitrary game fields can
                        // satisfy with a field merely NAMED holdError, stopping a
                        // batch that never failed at all.
                        if (body.StartsWith("{\"error\":", StringComparison.Ordinal))
                        {
                            stopped = i;
                            break;
                        }
                    }
                    if (stopped >= 0) break;
                }
                if (sb == null)
                {
                    // Met before the first round: nothing ran.
                    sb = new StringBuilder("{\"results\":[");
                    ms = new StringBuilder();
                }
                sb.Append("],\"stopped\":").Append(stopped).Append(",\"ms\":[").Append(ms).Append(']');
                sb.Append(",\"rounds\":").Append(rounds).Append(",\"met\":").Append(met ? "true" : "false").Append('}');
                return sb.ToString();
            }, 30000);
        }

        /// <summary>One line of a batch, run: its JSON, or an error's.</summary>
        private static string RunLine(string route, System.Collections.Specialized.NameValueCollection query)
        {
            try
            {
                return Batchable(route, query) ?? Json.Error("batch: route not batchable: " + route);
            }
            catch (Exception ex)
            {
                return Json.Error(ex.GetBaseException().Message);
            }
        }

        /// <summary>A batch's lines as run: a plain line, or a repeated block.</summary>
        private sealed class BatchNode
        {
            public string Route;
            public System.Collections.Specialized.NameValueCollection Query;
            public RepeatBlock Block;
        }

        private sealed class RepeatBlock
        {
            public int Max;
            public string[] Until;
            public double SliceMs;
            public List<(string Route, System.Collections.Specialized.NameValueCollection Query)> Lines =
                new List<(string, System.Collections.Specialized.NameValueCollection)>();
        }

        /// <summary>The lines grouped: each <c>#repeat</c> … <c>#end</c> one node.</summary>
        private static List<BatchNode> ParseBlocks(
            List<(string Route, System.Collections.Specialized.NameValueCollection Query)> ops,
            out string error)
        {
            error = null;
            var nodes = new List<BatchNode>();
            RepeatBlock open = null;
            foreach (var (route, query) in ops)
            {
                if (route == "#repeat")
                {
                    if (open != null) { error = "batch: #repeat inside #repeat"; return nodes; }
                    open = new RepeatBlock
                    {
                        Max = ParseInt(query["max"]) is int m && m > 0 ? Math.Min(m, 10000) : 1,
                        Until = (query["until"] ?? "").Split(new[] { '\n' }, StringSplitOptions.RemoveEmptyEntries),
                        SliceMs = ParseInt(query["sliceMs"]) is int sm && sm > 0 ? sm : 20,
                    };
                    nodes.Add(new BatchNode { Block = open });
                }
                else if (route == "#end")
                {
                    if (open == null) { error = "batch: #end without #repeat"; return nodes; }
                    open = null;
                }
                else if (open != null) open.Lines.Add((route, query));
                else nodes.Add(new BatchNode { Route = route, Query = query });
            }
            if (open != null) error = "batch: #repeat without #end";
            return nodes;
        }

        /// <summary>A repeated block, run in place (see <see cref="Batch"/>).</summary>
        private static string RunBlock(RepeatBlock block)
        {
            long began = Stopwatch.GetTimestamp();
            int rounds = 0, stopped = -1;
            bool met = false;
            string[] last = null;
            for (int round = 0; round < block.Max; round++)
            {
                if (Met(block.Until)) { met = true; break; }
                if (round > 0 && (Stopwatch.GetTimestamp() - began) * 1000.0 / Stopwatch.Frequency >= block.SliceMs) break;
                rounds++;
                var replies = new string[block.Lines.Count];
                int ran = 0;
                for (int i = 0; i < block.Lines.Count; i++)
                {
                    var (route, query) = block.Lines[i];
                    replies[i] = RunLine(route, query);
                    ran++;
                    if (replies[i].StartsWith("{\"error\":", StringComparison.Ordinal)) { stopped = i; break; }
                }
                last = replies;
                if (stopped >= 0)
                {
                    Array.Resize(ref last, ran);
                    break;
                }
            }
            // Met after the last round counts too: the caller asks whether
            // the block ended where it was meant to.
            if (!met && stopped < 0 && Met(block.Until)) met = true;
            var sb = new StringBuilder(256);
            sb.Append("{\"rounds\":").Append(rounds).Append(",\"met\":").Append(met ? "true" : "false")
              .Append(",\"stopped\":").Append(stopped).Append(",\"results\":[");
            if (last != null)
                for (int i = 0; i < last.Length; i++) { if (i > 0) sb.Append(','); sb.Append(last[i]); }
            return sb.Append("]}").ToString();
        }

        /// <summary>Whether any <c>until</c> of a repeated batch reads true: its
        /// address (<c>root|path/Field</c>) names a Boolean/Int32/Int64 field of
        /// the object at <c>root|path</c>, whose value text is the one named.
        /// An address that does not resolve reads false.</summary>
        private static bool Met(string[] until)
        {
            foreach (string u in until)
            {
                int eq = u.LastIndexOf('=');
                int slash = eq < 0 ? -1 : u.LastIndexOf('/', eq);
                int bar = u.IndexOf('|');
                if (eq <= 0 || bar < 0) continue;
                // The field is the last segment; what holds it, the rest.
                int cut = slash > bar ? slash : bar;
                string holder = u.Substring(0, cut);
                string field = u.Substring(cut + 1, eq - cut - 1);
                IntPtr p = ContextTools.ResolveAddress(holder, out _);
                if (Il2CppUi.ScalarText(p, field) == u.Substring(eq + 1)) return true;
            }
            return false;
        }

        private static void Respond(HttpListenerContext ctx, string json)
        {
            var buf = Encoding.UTF8.GetBytes(json);
            ctx.Response.ContentType = "application/json";
            ctx.Response.ContentLength64 = buf.Length;
            try { ctx.Response.OutputStream.Write(buf, 0, buf.Length); }
            catch { /* client hung up */ }
            finally { try { ctx.Response.Close(); } catch { } }
        }

        /// <summary>
        /// The endpoint being served on this thread, so queued work can be
        /// attributed to it without threading a label through every call site
        /// (the readers hop per batch from deep inside their own helpers).
        /// Set once per request by <see cref="Handle"/>.
        /// </summary>
        [ThreadStatic] private static string _currentEndpoint;

        /// <summary>Runs <paramref name="work"/> on Unity's main thread, blocking for its result.</summary>
        internal static string OnMainThread(Func<string> work, int timeoutMs = 15000)
            => OnMainThreadTyped(work, timeoutMs);

        /// <summary>
        /// Walks items <c>0..count-1</c> on the main thread in hops cut by TIME,
        /// not by count: each hop runs <paramref name="item"/> until
        /// <see cref="FrameBudgetMs"/> has passed (always at least one item),
        /// then hands the frame back to the game. MUST be called off the main
        /// thread, like every multi-hop reader.
        ///
        /// A fixed batch size was tuned on a fast PC and froze slower ones: a
        /// vault row costs ~1 ms of reflection (measured), so 100
        /// rows were ~100 ms hops — about 10 fps for the whole
        /// read even on the developer machine, worse on a weaker one (user
        /// report: clanmates' games lag while they upgrade gear). A time slice
        /// costs every machine the same frame time; a slower machine just gets
        /// fewer rows per hop and a longer read in the background.
        ///
        /// <paramref name="hopStart"/> runs first in every hop; returning false
        /// aborts the walk and the method returns false (the session went away).
        /// </summary>
        internal static bool WalkInSlices(int count, Func<bool> hopStart, Action<int> item, int timeoutMs, string step)
        {
            double sliceTicks = FrameBudgetMs / 1000.0 * Stopwatch.Frequency;
            int next = 0;
            while (next < count)
            {
                bool ok = OnMainThreadTyped(() =>
                {
                    if (hopStart != null && !hopStart()) return false;
                    long start = Stopwatch.GetTimestamp();
                    do item(next++);
                    while (next < count && Stopwatch.GetTimestamp() - start < sliceTicks);
                    return true;
                }, timeoutMs, step);
                if (!ok) return false;
            }
            return true;
        }

        /// <summary>
        /// The typed form. Multi-step flows that must let the game RUN between
        /// steps (a command whose result only lands frames later) hop back
        /// through this once per step instead of looping on the main thread —
        /// a loop there would block the very Update that applies the change.
        /// </summary>
        /// <param name="step">
        /// Names this hop within a multi-hop endpoint, so /pump-stats can point
        /// at the step that costs rather than only the endpoint — "/champions"
        /// is 30-odd hops, and knowing which one stalls is the whole question.
        /// </param>
        internal static T OnMainThreadTyped<T>(Func<T> work, int timeoutMs = 15000, string step = null)
        {
            T result = default;
            Exception error = null;
            string label = step == null ? (_currentEndpoint ?? "?") : (_currentEndpoint ?? "?") + ":" + step;
            using var done = new ManualResetEventSlim(false);
            MainThreadWork.Enqueue((label, () =>
            {
                try { result = work(); }
                catch (Exception ex) { error = ex; }
                finally { done.Set(); }
            }
            ));
            if (!done.Wait(timeoutMs)) throw new TimeoutException("main-thread timeout");
            if (error != null) throw error;
            return result;
        }
    }
}

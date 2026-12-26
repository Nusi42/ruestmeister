using System;
using System.Collections;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using Il2CppInterop.Runtime.InteropTypes;

namespace Ruestmeister.GameBridge
{
    /// <summary>
    /// Reads the account's artifacts in the "ArtifactLog" row shape that RSL
    /// Helper feeds SellfileCreator — so the same read drives both applying a
    /// sellfile and feeding SFC. Stat values stay in the game's raw fixed-point
    /// (32.32); the consumer divides by 2^32. Stat kind + flat flag come from
    /// the game's own ArtifactStatKindId (via ToStatKindId), which resolves the
    /// CR/CD ambiguity that the plain KindId interop gets wrong.
    /// </summary>
    internal static class ArtifactReader
    {
        // The two stat-kind vocabularies a bonus can be read through, BOTH from
        // the SSOT (artifacts.artifactStatKinds / artifacts.anomalousStatKinds):
        //  · ArtifactStatKindId (what ToStatKindId answers) -> (our stat id, flat)
        //    for the classic kinds — the game encodes flat-vs-percent in it, so
        //    one lookup yields both and resolves the CR/CD ambiguity;
        //  · StatKindId (the bonus's own KindId) for the ANOMALOUS accessory
        //    kinds, which ToStatKindId does not know (it answers 0 for them,
        //    measured live) — their KindId numbers our id space
        //    directly, and every one is percent-shaped. The damage-TAKEN
        //    family arrives with NEGATIVE raw values — emitted as-is, consumers
        //    fold to magnitude (direction lives in the stat identity).
        private static System.Collections.Generic.Dictionary<int, (int Stat, bool Flat)> _byArtifactKind;
        private static System.Collections.Generic.HashSet<int> _anomalousStatKindIds;

        private static void EnsureKindTables()
        {
            if (_byArtifactKind != null) return;
            var byArt = new System.Collections.Generic.Dictionary<int, (int, bool)>();
            foreach (var entry in GameSurface.Object("artifacts.artifactStatKinds").EnumerateObject())
            {
                byArt[int.Parse(entry.Name)] = (
                    entry.Value.GetProperty("stat").GetInt32(),
                    entry.Value.GetProperty("flat").GetBoolean());
            }
            var anom = new System.Collections.Generic.HashSet<int>();
            foreach (var entry in GameSurface.Object("artifacts.anomalousStatKinds").EnumerateObject())
            {
                if (entry.Name.StartsWith("_")) continue;
                // Our id IS the StatKindId value (recorded per entry so a
                // future renumbering is a data edit, not a code hunt).
                int ours = int.Parse(entry.Name);
                int statKindId = entry.Value.GetProperty("statKindId").GetInt32();
                if (statKindId != ours)
                    throw new InvalidOperationException(
                        "anomalousStatKinds." + ours + ".statKindId is " + statKindId +
                        " — the reader emits the SSOT key as the id, so the two must agree");
                anom.Add(statKindId);
            }
            _anomalousStatKindIds = anom;
            _byArtifactKind = byArt;
        }

        private static MethodInfo _toStatKindId;
        private static bool _toStatKindIdResolved;

        // The Artifact row's member names — from the embedded SSOT
        // (artifacts.rowFields), identical strings to what this reader always
        // walked: the migration is literal->SSOT only, never behavioral (a
        // changed read here would silently corrupt sellfiles). The map-walk
        // fields (session Artifacts/ArtifactData, the per-hero dicts, the
        // slot KindId) are the equipper's shared statics.
        private static readonly string IdField = GameSurface.Str("artifacts.rowFields.id");
        private static readonly string RankField = GameSurface.Str("artifacts.rowFields.rank");
        private static readonly string RarityField = GameSurface.Str("artifacts.rowFields.rarity");
        private static readonly string SetKindField = GameSurface.Str("artifacts.rowFields.setKind");
        private static readonly string RequiredFractionField =
            GameSurface.Str("artifacts.rowFields.requiredFraction");
        private static readonly string LevelField = GameSurface.Str("artifacts.rowFields.level");
        private static readonly string AscendLevelField =
            GameSurface.Str("artifacts.rowFields.ascendLevel");
        // Chaos-ore rework counter. SFC's rule engine gates its if_reworked /
        // if_not_reworked recipe tags on this, so a row without it mis-decides
        // every rework rule. The game leaves it null on a never-reworked piece
        // and NullableInt folds that to 0 — exactly what the engine reads.
        private static readonly string RerollsCountField =
            GameSurface.Str("artifacts.rowFields.rerollsCount");
        private static readonly string PrimaryBonusField =
            GameSurface.Str("artifacts.rowFields.primaryBonus");
        private static readonly string SecondaryBonusesField =
            GameSurface.Str("artifacts.rowFields.secondaryBonuses");
        private static readonly string AscendBonusField =
            GameSurface.Str("artifacts.rowFields.ascendBonus");
        private static readonly string StatKindField = GameSurface.Str("artifacts.rowFields.statKind");
        private static readonly string IsAbsoluteField =
            GameSurface.Str("artifacts.rowFields.isAbsolute");
        private static readonly string PowerUpValueField =
            GameSurface.Str("artifacts.rowFields.powerUpValue");
        private static readonly string MythicalValueField =
            GameSurface.Str("artifacts.rowFields.mythicalValue");
        private static readonly string RarityPowerUpValueField =
            GameSurface.Str("artifacts.rowFields.rarityPowerUpValue");
        private static readonly string VaultListField = GameSurface.Str("artifacts.vaultListField");
        private static readonly string UpdatedField = GameSurface.Str("artifacts.updatedField");
        // The changed-artifact map's own counters, named as the sync's change
        // probe names them (the last step of its path).
        private static readonly string UpdatedVersionField = LastStep("paths.artifactUpdatedVersion");
        private static readonly string UpdatedCountField = LastStep("paths.artifactUpdatedCount");
        private static string LastStep(string schemaPath)
        {
            string path = GameSurface.Str(schemaPath);
            return path.Substring(path.LastIndexOf('.') + 1);
        }

        /// <summary>
        /// Reads every artifact as JSON. MUST be called OFF the main thread —
        /// it hops on per time slice itself (see
        /// <see cref="GameBridgePlugin.WalkInSlices"/>), the same shape
        /// ArtifactEquipper uses to let the game run between commands.
        /// Wrapping this in OnMainThread would deadlock: the outer callback
        /// would occupy the pump that its own inner hops wait on.
        /// </summary>
        /// <summary>The rows the running <see cref="All"/> has read and has to
        /// read (0 of 0 while none runs), for /pump-stats.</summary>
        internal static volatile int RowsRead;
        internal static volatile int RowsToRead;

        public static string All()
        {
            try { return ReadAll(); }
            finally { RowsRead = RowsToRead = 0; }
        }

        private static string ReadAll()
        {
            // The artifact set is snapshotted in ONE hop, so the collection is
            // never walked while the game is free to mutate it. Later hops
            // re-read each artifact OBJECT, which is safe — a piece that was
            // sold or changed mid-read yields a stale or failed row, and the
            // per-row try/catch already isolates that. The alternative (holding
            // the collection open across hops) risks an invalidated iterator.
            var snapshot = GameBridgePlugin.OnMainThreadTyped(() =>
            {
                object session = GameProbe.UserSession();
                if (session == null) return null;
                var byId = Collect(session);
                if (byId == null) return null;
                var arr = new object[byId.Count];
                byId.Values.CopyTo(arr, 0);
                return arr;
            }, 30000, "snapshot");
            if (snapshot == null) return Json.Error("no active session or artifact data unreachable");

            var sb = new StringBuilder(Math.Max(8192, snapshot.Length * 400));
            sb.Append("{\"artifacts\":[");
            bool first = true;
            int errors = 0;
            string firstError = null;

            // Each hop walks rows until its time slice is spent. The shared
            // builder is only touched inside hops, and the worker waits for
            // each hop to finish, so the writes are strictly sequential.
            RowsToRead = snapshot.Length;
            GameBridgePlugin.WalkInSlices(snapshot.Length, null, i =>
            {
                RowsRead = i;
                object artifact = snapshot[i];
                if (artifact == null) return;
                // Isolate per-artifact failures so one bad row can't blank the read.
                var row = new StringBuilder(512);
                try { AppendArtifact(row, artifact); }
                catch (Exception ex)
                {
                    errors++;
                    firstError ??= ex.GetBaseException().Message;
                    GameBridgePlugin.Trace.LogWarning("artifact read: " + ex);
                    return;
                }
                if (!first) sb.Append(',');
                first = false;
                sb.Append(row);
            }, 30000, "rows");

            sb.Append(']');
            if (errors > 0) sb.Append(",\"errors\":").Append(errors)
                              .Append(",\"firstError\":").Append(Json.String(firstError));
            sb.Append('}');
            return sb.ToString();
        }

        /// <summary>
        /// Every artifact object by id, from the three stores — shared by the
        /// /artifacts read and the icon-url endpoint. Null when the artifact
        /// data is unreachable.
        /// </summary>
        internal static System.Collections.Generic.Dictionary<int, object> Collect(object session)
        {
            object equipment = Read(session, ArtifactEquipper.SessionArtifactsField);
            object artData = Read(equipment, ArtifactEquipper.ArtifactDataField);
            if (artData == null) return null;

            // The lazy `All` enumerable doesn't reflect safely under IL2CPP, so
            // gather artifact objects from the two concrete stores instead:
            // the vault list (List<Artifact>, index-iterable) and the equipped
            // map (per-hero slot→id, resolved via `One(id)`). Deduped by id.
            var byId = new System.Collections.Generic.Dictionary<int, object>();

            foreach (object art in IndexList(Read(artData, VaultListField)))
                if (art != null) byId[IntOf(art, IdField)] = art;

            var one = Reflect.OneResolver(equipment);
            foreach (object heroData in DictValues(Read(artData, ArtifactEquipper.EquipMapField)))
            {
                foreach (object idObj in DictValues(Read(heroData, ArtifactEquipper.SlotByKindField)))
                {
                    int id = TryInt(idObj);
                    if (id <= 0 || byId.ContainsKey(id)) continue;
                    object art = one?.Invoke(id);
                    if (art != null) byId[id] = art;
                }
            }

            // Third source — the storage resolver's client cache (SSOT
            // artifacts.storage). After the game's storage migration the
            // vault list above is EMPTY: the full artifact set, worn AND
            // unworn, lives here (found live — without this the
            // read returns only equipped gear). Same dedup map.
            try
            {
                var resolver = GameProbe.FindType(GameSurface.Str("artifacts.storage.resolverType"));
                object impl = StaticValue(resolver, GameSurface.Str("artifacts.storage.implementationField"));
                // The static field is declared as the adapter INTERFACE —
                // managed reflection sees no members through it. Downcast to
                // the concrete client adapter (il2cpp class system decides).
                var adapterType = GameProbe.FindType(GameSurface.Str("artifacts.storage.adapterType"));
                impl = StaticInvoker.TryInteropCast(impl, adapterType) ?? impl;
                object cached = Read(impl, GameSurface.Str("artifacts.storage.cachedArtifactsField"));
                if (cached != null)
                {
                    foreach (object art in DictValues(Read(cached, GameSurface.Str("artifacts.storage.artifactsDictField"))))
                    {
                        if (art == null) continue;
                        int id = IntOf(art, IdField);
                        if (id > 0 && !byId.ContainsKey(id)) byId[id] = art;
                    }
                }
                // The cache holds the login payload's full inventory, worn and
                // unworn (live); the interface-typed static hid it
                // until the interop downcast above. No log line here: every sync and every icon lookup
                // runs this, and a line per run only grew the log.
            }
            catch (Exception ex)
            {
                GameBridgePlugin.Trace.LogWarning("storage cache read: " + ex);
            }

            // Fourth source — UNCLAIMED gear in the inbox. Same Artifact type
            // as everything above (verified live, SSOT
            // `inbox._gearComment`), but it is NOT owned yet: it cannot be
            // equipped, sold or glyphed, so it is collected SEPARATELY and the
            // ids are handed back for tagging rather than merged in silently.
            // Deduped against the owned map: a piece is never both.
            try
            {
                int before = InboxIds.Count;
                InboxIds.Clear();
                object items = Reflect.Path(session, GameSurface.Str("inbox.itemsPath"));
                string prizeField = GameSurface.Str("inbox.prizeField");
                string artsField = GameSurface.Str("inbox.prizeArtifactsField");
                foreach (object item in IndexList(items))
                {
                    object prize = Read(item, prizeField);
                    if (prize == null) continue;
                    foreach (object art in IndexList(Read(prize, artsField)))
                    {
                        if (art == null) continue;
                        int id = IntOf(art, IdField);
                        if (id <= 0 || byId.ContainsKey(id)) continue;
                        byId[id] = art;
                        InboxIds.Add(id);
                    }
                }
                // Only when the count moved — the same read runs per sync.
                if (InboxIds.Count != before)
                    GameBridgePlugin.Trace.LogInfo("inbox: " + InboxIds.Count + " unclaimed piece(s)");
            }
            catch (Exception ex)
            {
                GameBridgePlugin.Trace.LogWarning("inbox read: " + ex);
            }

            return byId;
        }

        /// <summary>
        /// Just the LEVEL of the named pieces — `{"levels":{"<id>":12,...}}`,
        /// with an id the account does not hold simply absent.
        ///
        /// The upgrade driver needs one integer per piece, before and after a
        /// command. Getting it from <see cref="All"/> costs a full vault
        /// serialisation: 3.4 s and 5.5 MB on an 8,365-piece account (measured),
        /// on the game's main thread, twice per piece. The map
        /// <see cref="Collect"/> builds is one hop and cheap; what is expensive
        /// is rendering every row. So this shares the collection and writes two
        /// fields.
        ///
        /// ONE main-thread hop, no batching: the work is proportional to the
        /// ids asked for, not to the vault.
        /// </summary>
        public static string Levels(string ids)
        {
            var wanted = ArtifactEquipper.ParseIds(ids);
            if (wanted.Count == 0) return Json.Error("no ids");

            return GameBridgePlugin.OnMainThread(() =>
            {
                object session = GameProbe.UserSession();
                if (session == null) return Json.Error("no active session");
                var byId = Collect(session);
                if (byId == null) return Json.Error("artifact data unreachable");
                var sb = new StringBuilder(64 + wanted.Count * 16);
                sb.Append("{\"levels\":{");
                bool first = true;
                foreach (int id in wanted)
                {
                    if (!byId.TryGetValue(id, out object art) || art == null) continue;
                    int level;
                    try { level = IntOf(art, LevelField); }
                    catch (Exception ex)
                    {
                        GameBridgePlugin.Trace.LogWarning("artifact level read: " + ex);
                        continue;
                    }
                    if (!first) sb.Append(',');
                    first = false;
                    sb.Append('"').Append(id).Append("\":").Append(level);
                }
                sb.Append("}}");
                return sb.ToString();
            }, 30000);
        }

        /// <summary>
        /// The FULL rows of the named pieces — `{"artifacts":[…]}`, the same
        /// shape and the same per-row writer as <see cref="All"/>, with an id
        /// the account does not hold simply absent.
        ///
        /// For refreshing a handful of pieces the app already knows changed (an
        /// upgrade run's own). A level alone is not enough to redraw a card:
        /// the primary stat and every substat scale with it, so a merge that
        /// moved only the level showed the new level beside the old numbers.
        /// Reading `/artifacts` back for that is the 3.2 s / 5.5 MB walk this
        /// whole endpoint family exists to avoid.
        ///
        /// The lookup is one main-thread hop, the rows go out in time slices:
        /// the sync asks for every piece changed since its last index, which
        /// can be hundreds. MUST be called off the main thread.
        /// </summary>
        public static string Rows(string ids)
        {
            var wanted = ArtifactEquipper.ParseIds(ids);
            if (wanted.Count == 0) return Json.Error("no ids");

            // The pieces are looked up in ONE hop, then rendered in time
            // slices exactly like the bulk read: a sync can ask for hundreds.
            var pieces = GameBridgePlugin.OnMainThreadTyped(() =>
            {
                object session = GameProbe.UserSession();
                if (session == null) return null;
                var byId = Collect(session);
                if (byId == null) return null;
                var found = new System.Collections.Generic.List<object>(wanted.Count);
                foreach (int id in wanted)
                    if (byId.TryGetValue(id, out object art) && art != null) found.Add(art);
                return found;
            }, 30000, "lookup");
            if (pieces == null) return Json.Error("no active session or artifact data unreachable");

            var sb = new StringBuilder(256 + pieces.Count * 400);
            sb.Append("{\"artifacts\":[");
            bool first = true;
            bool walked = GameBridgePlugin.WalkInSlices(pieces.Count, null, i =>
            {
                // Isolate per-row failures exactly as the bulk read does:
                // one bad piece must not blank the refresh.
                var row = new StringBuilder(512);
                try { AppendArtifact(row, pieces[i]); }
                catch (Exception ex)
                {
                    GameBridgePlugin.Trace.LogWarning("artifact row read: " + ex);
                    return;
                }
                if (!first) sb.Append(',');
                first = false;
                sb.Append(row);
            }, 30000, "rows");
            // A walk cut short is an error, never a short list that reads as
            // "these pieces are gone".
            if (!walked) return Json.Error("artifact rows unreachable");
            sb.Append("]}");
            return sb.ToString();
        }

        /// <summary>
        /// What the sync needs to patch its stored vault instead of re-reading
        /// it: every id the account holds, the unclaimed (inbox) ones, and the
        /// ids the client changed since login (<c>artifacts.updatedField</c> in
        /// the SSOT). One main-thread hop — the collection, no row rendering.
        ///
        /// <c>session</c> names the login the list belongs to. A relog (the
        /// player went to their phone and came back) builds the list anew, so
        /// changes made elsewhere are in no list at all — the sync patches
        /// only within a session it last read whole.
        ///
        /// The name is <c>plugin load : login generation</c>, never a native
        /// address: a new list can be allocated at the address of a freed one,
        /// and would then pass for the old login. The session and the list
        /// last seen are HELD (<see cref="_heldUpdated"/>; an interop wrapper
        /// keeps its object alive), so while they are held no other object can
        /// take their addresses, and a different address is a different login
        /// for certain. The load
        /// part tells a restarted game apart from the one before.
        ///
        /// <c>updated</c> is NOT the whole list when the caller can say what
        /// it already has. The list never forgets a piece within a login, so
        /// handing it out whole made every sync re-read every piece changed
        /// since login. Instead each answer carries a <c>ticket</c>, and the
        /// bridge keeps a cheap fingerprint (<see cref="Fingerprint"/>) of
        /// every listed piece as of the LAST ticket it gave out. Asked with
        /// that ticket (<paramref name="since"/>), <c>updated</c> names only
        /// the listed pieces that are new to the list or whose fingerprint
        /// moved. Any other ticket — none, an older one (another caller asked
        /// in between, or the caller failed to keep its result), one from
        /// another login or another game run — gets the whole list, which is
        /// always correct, only slower.
        ///
        /// A battle's result REPLACES the map (seen live), and so
        /// does an upgrade, after writing the piece into the old one (seen
        /// live): the new map holds only what came after, so
        /// <c>session</c> moves on. The latest ticket still answers across
        /// that swap when the map it was taken from did not shrink after it
        /// (its held object's counters against the ticket's): <c>updated</c>
        /// is then the pieces of BOTH maps against the ticket's prints — the
        /// old map's keys are read at the swap, so a write it took after the
        /// ticket is still seen — and <c>continues</c> names the session the
        /// ticket belongs to. A map swapped in and out again
        /// between two calls is not held, so it cannot be seen; the result's
        /// rebuild lasts seconds and takes no player action.
        ///
        /// MUST be called off the main thread: the collection is one hop, the
        /// fingerprints are read in time slices like rows (a long list is
        /// thousands of reflection reads).
        /// </summary>
        public static string Index(string since)
        {
            string why = null;
            var snap = GameBridgePlugin.OnMainThreadTyped(() =>
            {
                object session = GameProbe.UserSession();
                if (session == null) { why = "no active session"; return null; }
                var byId = Collect(session);
                if (byId == null) { why = "artifact data unreachable"; return null; }
                if (!(Read(ArtifactEquipper.ArtifactDataOf(session), UpdatedField) is Il2CppObjectBase map))
                {
                    why = "changed-artifact map unreachable";
                    return null;
                }
                // A new session OR a new list is a new login: either alone
                // could be rebuilt while the other is reused.
                var s = session as Il2CppObjectBase;
                string prevSession = null;
                long? prevVersion = null, prevCount = null;
                System.Collections.Generic.List<int> prevKeys = null;
                if (_heldUpdated == null || _heldUpdated.Pointer != map.Pointer
                    || (s != null && (_heldSession == null || _heldSession.Pointer != s.Pointer)))
                {
                    // The map being let go, as it stands now: held, so still
                    // the object the last ticket was taken from.
                    if (_heldUpdated != null)
                    {
                        prevSession = LoadId + ":" + _updatedGeneration;
                        prevVersion = CounterOf(_heldUpdated, UpdatedVersionField);
                        prevCount = CounterOf(_heldUpdated, UpdatedCountField);
                        // Its keys as well: a write it took after the ticket
                        // (an upgrade writes the old map, then the game swaps
                        // it out, seen live) is still listed there.
                        prevKeys = new System.Collections.Generic.List<int>();
                        foreach (object key in Reflect.DictKeys(_heldUpdated))
                        {
                            int id = TryInt(key);
                            if (id > 0) prevKeys.Add(id);
                        }
                    }
                    _heldUpdated = map;
                    _heldSession = s;
                    _updatedGeneration++;
                }
                var listed = new System.Collections.Generic.List<(int Id, object Art)>();
                foreach (object key in Reflect.DictKeys(map))
                {
                    int id = TryInt(key);
                    // A listed piece the account no longer holds (sold) is
                    // dropped by the caller from `ids`; nothing to print.
                    if (id > 0 && byId.TryGetValue(id, out object art) && art != null) listed.Add((id, art));
                }
                // The let-go map's pieces the account still holds, printed
                // with the rest; a piece in both maps is printed once.
                var prevListed = new System.Collections.Generic.List<(int Id, object Art)>();
                if (prevKeys != null)
                {
                    var inNew = new System.Collections.Generic.HashSet<int>();
                    foreach (var (id, _) in listed) inNew.Add(id);
                    foreach (int id in prevKeys)
                        if (!inNew.Contains(id) && byId.TryGetValue(id, out object art) && art != null)
                            prevListed.Add((id, art));
                }
                return new IndexSnap
                {
                    Session = LoadId + ":" + _updatedGeneration,
                    Ids = new System.Collections.Generic.List<int>(byId.Keys),
                    Inbox = new System.Collections.Generic.List<int>(InboxIds),
                    Listed = listed,
                    PrevListed = prevListed,
                    Version = CounterOf(map, UpdatedVersionField),
                    Count = CounterOf(map, UpdatedCountField),
                    PrevSession = prevSession,
                    PrevVersion = prevVersion,
                    PrevCount = prevCount,
                };
            }, 30000, "collect");
            if (snap == null) return Json.Error(why ?? "artifact index unreachable");

            int newCount = snap.Listed.Count;
            var all = new System.Collections.Generic.List<(int Id, object Art)>(snap.Listed);
            all.AddRange(snap.PrevListed);
            var prints = new long?[all.Count];
            bool walked = GameBridgePlugin.WalkInSlices(all.Count, null, i =>
            {
                try { prints[i] = Fingerprint(all[i].Art); }
                catch (Exception ex) { GameBridgePlugin.Trace.LogWarning("artifact fingerprint: " + ex); }
            }, 30000, "fingerprints");
            if (!walked) return Json.Error("artifact fingerprints unreachable");

            var changed = new System.Collections.Generic.List<int>();
            string ticket;
            string continues = null;
            bool known;
            lock (PrintLock)
            {
                // Only the latest ticket of the same login knows the prints…
                bool latest = since != null && since == _printTicket;
                // A map that shrank in place since the ticket lost entries the
                // prints cannot vouch for.
                bool shrank = snap.Count != null && _printCount != null && snap.Count < _printCount;
                known = latest && !shrank && _printTicket.StartsWith(snap.Session + ":");
                // …or of the map just replaced, when that map did not shrink
                // after the ticket: every write it took since is still one of
                // its keys, read at the swap and diffed below with the new
                // map's (see the summary).
                bool carried = false;
                if (!known && latest && snap.PrevSession != null
                    && _printTicket.StartsWith(snap.PrevSession + ":")
                    && snap.PrevVersion != null && _printVersion != null && snap.PrevVersion >= _printVersion
                    && snap.PrevCount != null && _printCount != null && snap.PrevCount >= _printCount)
                {
                    known = true;
                    carried = true;
                    continues = snap.PrevSession;
                }
                var next = new System.Collections.Generic.Dictionary<int, long>(newCount);
                // The let-go map's pieces count only when it carries over;
                // they are never remembered: the next ticket is the new map's.
                int upTo = carried ? all.Count : newCount;
                for (int i = 0; i < upTo; i++)
                {
                    int id = all[i].Id;
                    long? print = prints[i];
                    // A piece whose print could not be read is always re-read
                    // and never remembered, so the next answer asks again.
                    if (i < newCount && print is long p) next[id] = p;
                    if (!known || print == null || !_prints.TryGetValue(id, out long was) || was != print)
                        changed.Add(id);
                }
                _prints = next;
                _printVersion = snap.Version;
                _printCount = snap.Count;
                ticket = snap.Session + ":" + (++_printSerial);
                _printTicket = ticket;
            }

            var sb = new StringBuilder(96 + snap.Ids.Count * 8);
            sb.Append("{\"session\":").Append(Json.String(snap.Session));
            sb.Append(",\"ticket\":").Append(Json.String(ticket));
            // `relative`: `updated` is what changed after the caller's ticket.
            if (known) sb.Append(",\"relative\":true");
            if (continues != null) sb.Append(",\"continues\":").Append(Json.String(continues));
            sb.Append(",\"ids\":[");
            AppendInts(sb, snap.Ids);
            sb.Append("],\"inbox\":[");
            AppendInts(sb, snap.Inbox);
            sb.Append("],\"updated\":[");
            AppendInts(sb, changed);
            sb.Append("]}");
            return sb.ToString();
        }

        private sealed class IndexSnap
        {
            public string Session;
            public System.Collections.Generic.List<int> Ids;
            public System.Collections.Generic.List<int> Inbox;
            public System.Collections.Generic.List<(int Id, object Art)> Listed;
            /// <summary>The let-go map's pieces not in <see cref="Listed"/>.</summary>
            public System.Collections.Generic.List<(int Id, object Art)> PrevListed;
            /// <summary>The map's counters; null when unread.</summary>
            public long? Version, Count;
            /// <summary>The map this call let go, when it let one go.</summary>
            public string PrevSession;
            public long? PrevVersion, PrevCount;
        }

        /// <summary>A counter of the changed-artifact map; null when unread
        /// (no proof is built on a counter that could not be read).</summary>
        private static long? CounterOf(object map, string field)
        {
            object v = Reflect.GetAny(map, field);
            if (v == null) return null;
            try { return Convert.ToInt64(v); }
            catch { return null; }
        }

        /// <summary>
        /// A hash of everything about a piece that a player action can change
        /// in place: its level, ascension, rerolls, lock, and every bonus's
        /// kind, roll count, value, glyph and both mythical values — every
        /// value <see cref="AppendBonus"/> writes. NOT the set, slot, rank or
        /// rarity (a piece never changes those), NOT who wears it (that is the
        /// roster's), NOT the inbox flag (the caller compares that itself).
        /// Far cheaper than a row: no stat-kind translation, no JSON.
        /// `npm run check:fingerprint` (gates the build) fails when the row
        /// writes a field this does not hash and does not list as fixed.
        /// </summary>
        private static long Fingerprint(object art)
        {
            ulong h = 14695981039346656037UL; // FNV-1a 64
            void Mix(long v)
            {
                for (int b = 0; b < 64; b += 8)
                {
                    h ^= (byte)(v >> b);
                    h *= 1099511628211UL;
                }
            }
            void MixBonus(object bonus)
            {
                if (bonus == null) { Mix(-1); return; }
                Mix(TryInt(Read(bonus, StatKindField)));
                Mix(IntOf(bonus, LevelField));
                Mix(BonusValue(bonus));
                Mix(RawFixed(Read(bonus, PowerUpValueField)));
                Mix(RawFixed(Read(bonus, MythicalValueField)));
                Mix(RawFixedNullable(Read(bonus, RarityPowerUpValueField)));
            }
            Mix(IntOf(art, LevelField));
            Mix(NullableIntOf(art, AscendLevelField));
            Mix(NullableIntOf(art, RerollsCountField));
            Mix(LockedOf(art) ? 1 : 0);
            MixBonus(Read(art, PrimaryBonusField));
            int subs = 0;
            object secondaries = Read(art, SecondaryBonusesField);
            if (secondaries != null)
                foreach (object sub in IndexList(secondaries))
                {
                    MixBonus(sub);
                    subs++;
                }
            Mix(subs);
            MixBonus(Read(art, AscendBonusField));
            return (long)h;
        }

        /// <summary>The changed-piece list and the session <see cref="Index"/>
        /// last saw, held so their addresses cannot be reused, and how many
        /// logins came before. Main thread only.</summary>
        private static Il2CppObjectBase _heldUpdated;
        private static Il2CppObjectBase _heldSession;
        private static int _updatedGeneration;
        private static readonly string LoadId = Guid.NewGuid().ToString("N").Substring(0, 8);

        /// <summary>The fingerprints of the listed pieces as of the latest
        /// ticket <see cref="Index"/> handed out — the only ticket they answer
        /// for.</summary>
        private static readonly object PrintLock = new object();
        private static System.Collections.Generic.Dictionary<int, long> _prints =
            new System.Collections.Generic.Dictionary<int, long>();
        private static string _printTicket;
        /// <summary>The map's counters when the prints were taken.</summary>
        private static long? _printVersion, _printCount;
        private static long _printSerial;

        private static void AppendInts(StringBuilder sb, System.Collections.Generic.IEnumerable<int> ints)
        {
            bool first = true;
            foreach (int v in ints)
            {
                if (!first) sb.Append(',');
                first = false;
                sb.Append(v);
            }
        }

        /// <summary>
        /// Ids collected from the INBOX by the last <see cref="Collect"/> —
        /// unclaimed gear, which the row marks so the app can default it out
        /// of the optimizer and the gear list. Rebuilt per read; a field
        /// rather than a return value because `Collect` has three other
        /// callers that want the plain owned map.
        /// </summary>
        internal static readonly System.Collections.Generic.HashSet<int> InboxIds =
            new System.Collections.Generic.HashSet<int>();

        private static void AppendArtifact(StringBuilder sb, object art)
        {
            sb.Append('{');
            sb.Append("\"id\":").Append(IntOf(art, IdField));
            sb.Append(",\"kindId\":").Append(IntOf(art, ArtifactEquipper.SlotKindField)); // slot 1..9
            sb.Append(",\"rankId\":").Append(IntOf(art, RankField));       // stars 1..6
            sb.Append(",\"rarityId\":").Append(IntOf(art, RarityField));   // 1..6
            sb.Append(",\"setKindId\":").Append(IntOf(art, SetKindField));
            sb.Append(",\"requiredFraction\":").Append(IntOf(art, RequiredFractionField));
            // Unclaimed inbox gear — emitted ONLY when true, so an owned
            // piece's row is byte-identical to before.
            if (InboxIds.Contains(IntOf(art, IdField))) sb.Append(",\"inbox\":true");
            sb.Append(",\"level\":").Append(IntOf(art, LevelField));
            sb.Append(",\"ascendLevel\":").Append(NullableIntOf(art, AscendLevelField));
            sb.Append(",\"rerollsCount\":").Append(NullableIntOf(art, RerollsCountField));
            sb.Append(",\"readOnly\":").Append(LockedOf(art) ? "true" : "false");

            AppendBonus(sb, ",\"primary\":", Read(art, PrimaryBonusField));

            sb.Append(",\"secondary\":[");
            object secondaries = Read(art, SecondaryBonusesField);
            bool firstSub = true;
            if (secondaries != null)
            {
                foreach (object sub in IndexList(secondaries))
                {
                    if (sub == null) continue;
                    if (!firstSub) sb.Append(',');
                    firstSub = false;
                    AppendBonus(sb, "", sub);
                }
            }
            sb.Append(']');

            object ascend = Read(art, AscendBonusField);
            if (ascend != null) AppendBonus(sb, ",\"ascend\":", ascend);

            sb.Append('}');
        }

        /// <summary>Appends one stat block, prefixed by <paramref name="label"/> (e.g. `,"primary":`).</summary>
        private static void AppendBonus(StringBuilder sb, string label, object bonus)
        {
            if (bonus == null)
            {
                if (label.Length > 0) sb.Append(label).Append("null");
                return;
            }
            var (stat, flat) = StatKind(bonus);
            sb.Append(label);
            sb.Append("{\"id\":").Append(stat);
            // A block neither table resolved: emit what the game itself says
            // (the bonus's own KindId and what ToStatKindId returned) so the
            // consumer can SEE why it read 0 instead of guessing (the
            // anomalous accessory kinds read 0 on an early sync).
            if (stat == 0)
            {
                sb.Append(",\"kindRaw\":").Append(TryInt(Read(bonus, StatKindField)));
                sb.Append(",\"artKindRaw\":").Append(ArtifactStatKindId(bonus));
            }
            sb.Append(",\"isAbsolute\":").Append(flat ? 1 : 0);
            sb.Append(",\"level\":").Append(IntOf(bonus, LevelField));       // roll count
            sb.Append(",\"statValue\":").Append(BonusValue(bonus));
            sb.Append(",\"glyphValue\":").Append(RawFixed(Read(bonus, PowerUpValueField)));
            // Despite the name, MythicalValue is DEAD in live data (measured:
            // zero on every block of every piece) — the mythical
            // substat bonus rides RarityBasedPowerUpValue below. Emitted as-is;
            // no consumer may treat it as a bonus.
            sb.Append(",\"mValue\":").Append(RawFixed(Read(bonus, MythicalValueField)));
            // The MYTHICAL substat bonus (Nullable<Fixed>; 0 when absent):
            // present on exactly one block of every rarity-6 piece and on
            // nothing below. Verify with `optimizer --example stat_fields`.
            sb.Append(",\"rValue\":").Append(RawFixedNullable(Read(bonus, RarityPowerUpValueField)));
            sb.Append('}');
        }

        /// <summary>A bonus's stat value, raw 32.32 — read through its Fixed
        /// wrapper (a .NET-shaped member name, not a game string).</summary>
        private static long BonusValue(object bonus) => RawFixed(Read(Read(bonus, "Value"), "Value"));

        /// <summary>
        /// (hsf stat id, isFlat) for a bonus. Uses the game's ToStatKindId when
        /// available (authoritative, resolves CR/CD); otherwise falls back to the
        /// bonus's KindId + IsAbsolute, which is correct for everything but CR/CD.
        /// </summary>
        private static (int, bool) StatKind(object bonus)
        {
            EnsureKindTables();
            int kind = ArtifactStatKindId(bonus);
            if (_byArtifactKind.TryGetValue(kind, out var known)) return known;

            // Otherwise the bonus's own KindId (the battle StatKindId): the
            // anomalous kinds, which ToStatKindId does not answer for, number
            // our id space directly and are always percent-shaped; a classic
            // kind (1..8) with a separate absolute flag when ToStatKindId is
            // unavailable altogether.
            int stat = TryInt(Read(bonus, StatKindField));
            if (_anomalousStatKindIds.Contains(stat)) return (stat, false);
            bool flat = Read(Read(bonus, "Value"), IsAbsoluteField) is bool b && b;
            return (stat is >= 1 and <= 8 ? stat : 0, flat);
        }

        private static int ArtifactStatKindId(object bonus)
        {
            if (!_toStatKindIdResolved)
            {
                _toStatKindIdResolved = true;
                var ext = GameProbe.FindType(GameSurface.Str("artifacts.statKindExtensions.type"));
                if (ext != null)
                {
                    string method = GameSurface.Str("artifacts.statKindExtensions.method");
                    string paramType = GameSurface.Str("artifacts.statKindExtensions.bonusParamType");
                    foreach (var m in ext.GetMethods(BindingFlags.Static | BindingFlags.Public))
                    {
                        if (m.Name != method) continue;
                        var ps = m.GetParameters();
                        if (ps.Length == 1 && ps[0].ParameterType.Name.Contains(paramType))
                        {
                            _toStatKindId = m;
                            break;
                        }
                    }
                }
            }
            if (_toStatKindId == null) return 0;
            try { return Convert.ToInt32(_toStatKindId.Invoke(null, new[] { bonus })); }
            catch { return 0; }
        }

        // ---- reflection + fixed-point helpers ----

        /// <summary>
        /// How to read the raw long out of a given `Fixed`-like type: either a
        /// long-typed `RawValue` property or one of the known backing fields.
        /// Resolved once per type — see <see cref="RawAccessorFor"/>.
        /// </summary>
        private readonly struct RawAccessor
        {
            public readonly PropertyInfo Prop;
            public readonly FieldInfo Field;
            public RawAccessor(PropertyInfo prop, FieldInfo field) { Prop = prop; Field = field; }
        }

        /// <summary>
        /// Resolved raw-value accessors by type. This is the hottest reflection
        /// path in the whole bridge: /artifacts reads ~5 stat blocks per piece
        /// and every block resolved its accessor from scratch — on an 8k-piece
        /// account that was ~40,000 GetProperty/GetField calls per read, plus a
        /// 4-name miss loop each time. A type's member set is fixed for the
        /// process's life, so the answer caches (including "no accessor").
        /// </summary>
        private static readonly System.Collections.Generic.Dictionary<Type, RawAccessor> RawAccessors =
            new System.Collections.Generic.Dictionary<Type, RawAccessor>();

        private static RawAccessor RawAccessorFor(Type t)
        {
            // Every caller is on the game's main thread (the readers run inside
            // OnMainThread), so a plain dictionary is enough — same reasoning
            // as Reflect.PropertyCache.
            if (RawAccessors.TryGetValue(t, out var cached)) return cached;

            PropertyInfo prop = t.GetProperty("RawValue", BindingFlags.Public | BindingFlags.Instance);
            if (prop != null && prop.PropertyType != typeof(long)) prop = null;

            // The field fallback is resolved even when a property exists: the
            // original tried the property FIRST and still fell through to the
            // fields if its getter threw, and that behaviour is load-bearing on
            // interop types whose accessors can fail per-instance.
            FieldInfo field = null;
            foreach (string name in new[] { "m_rawValue", "RawValue", "m_value", "_value" })
            {
                var f = t.GetField(name, BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance);
                if (f != null && f.FieldType == typeof(long)) { field = f; break; }
            }
            var accessor = new RawAccessor(prop, field);
            RawAccessors[t] = accessor;
            return accessor;
        }

        /// <summary>
        /// Raw 32.32 fixed-point value (the underlying long), or 0. The game's
        /// `Fixed` exposes it as the `RawValue` property (backed by the private
        /// `m_rawValue` field); other long-typed members are tried as fallbacks.
        /// The consumer divides by 2^32.
        /// </summary>
        private static long RawFixed(object fixedVal)
        {
            if (fixedVal == null) return 0;
            var accessor = RawAccessorFor(fixedVal.GetType());
            if (accessor.Prop != null)
            {
                try { return (long)accessor.Prop.GetValue(fixedVal); }
                catch { }
            }
            if (accessor.Field != null)
            {
                try { return (long)accessor.Field.GetValue(fixedVal); }
                catch { }
            }
            return 0;
        }

        /// <summary>
        /// Raw Fixed inside a (possibly) Nullable wrapper, or 0. il2cpp boxes
        /// a present Nullable&lt;Fixed&gt; as a boxed Fixed — the wrapper's
        /// accessors apply Nullable-layout offsets to that pointer and read
        /// garbage (same trap as skill chances; see SkillStatic's
        /// TryNullableFixed), so the payload is read at the boxed-value
        /// offset. Accessors remain the fallback for a managed nullable.
        /// </summary>
        private static long RawFixedNullable(object value)
        {
            if (value == null) return 0;
            var t = value.GetType();
            if (!t.Name.StartsWith("Nullable")) return RawFixed(value);
            try
            {
                string fixedFull = GameSurface.Str("staticData.fixedPoint.typeName");
                string fixedShort = fixedFull.Substring(fixedFull.LastIndexOf('.') + 1);
                if (t.GetProperty("Pointer")?.GetValue(value) is IntPtr ptr && ptr != IntPtr.Zero
                    && Il2CppUi.ClassName(Il2CppUi.ClassOf(ptr)) == fixedShort)
                {
                    return Marshal.ReadInt64(ptr + Il2CppAbi.BoxedValueOffset);
                }
            }
            catch { }
            if (Read(value, "HasValue") is bool has && !has) return 0;
            return RawFixed(Read(value, "Value"));
        }

        private static readonly string[] LockedFields = GameSurface.StrArray("artifacts.rowFields.locked");

        /// <summary>A piece's lock: the first SSOT candidate that reads as a
        /// bool wins, none reads as unlocked. The seller asks it too.</summary>
        internal static bool LockedOf(object art)
        {
            foreach (string name in LockedFields)
                if (Read(art, name) is bool b) return b;
            return false;
        }

        // Thin delegations to the shared reflection helpers, keeping this
        // reader's call sites readable while the logic lives once in Reflect.
        /// <summary>Static property or field value of a type (the storage
        /// resolver keeps its adapter in a static member).</summary>
        private static object StaticValue(Type t, string name)
        {
            if (t == null || name == null) return null;
            const BindingFlags F = BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic;
            var prop = t.GetProperty(name, F);
            if (prop != null) return prop.GetValue(null);
            return t.GetField(name, F)?.GetValue(null);
        }

        private static object Read(object t, string p) => Reflect.Get(t, p);
        private static int IntOf(object t, string p) => Reflect.IntOf(t, p);
        private static long NullableIntOf(object t, string p) => Reflect.NullableInt(t, p);
        private static int TryInt(object v) => Reflect.Int(v);
        private static IEnumerable IndexList(object l) => Reflect.IndexList(l);
        private static IEnumerable DictValues(object d) => Reflect.DictValues(d);
    }
}

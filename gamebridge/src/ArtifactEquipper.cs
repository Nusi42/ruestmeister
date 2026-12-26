using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Reflection;
using System.Text;

namespace Ruestmeister.GameBridge
{
    /// <summary>
    /// Equips a set of artifacts onto one champion. Like
    /// <see cref="ArtifactSeller"/> this is a GENERIC primitive: every game
    /// name (the command types, their request DTOs, and the DTO property
    /// names) arrives from the caller, sourced from the SSOT — nothing
    /// game-specific is spelled here.
    ///
    /// TWO ROUTES, and the fast one is the default ("equipping gear is very slow"):
    ///
    /// BULK — the whole loadout in TWO server calls, the same machinery the
    /// game's own gear PRESETS use when a player presses Try Equip and all
    /// nine slots change at once: one bulk deactivate per champion involved,
    /// then one bulk activate whose every move names ONLY the piece going on.
    /// The dto can also express a swap (the piece pushed out, the champion it
    /// is taken from) and that form is NOT DRIVABLE — see <see cref="Bulk"/>
    /// for what setting it does. So a nine-piece build costs two round trips
    /// instead of up to twenty-seven.
    ///
    /// WALK — the slot-by-slot sequence below. It is no longer the default,
    /// but it is not legacy either: it is what runs when the vault is too
    /// full for the bulk route's stricter ceiling (see
    /// <see cref="BulkFits"/>), and what finishes any slot the bulk call did
    /// not land. Those two jobs are why every step here re-reads live state
    /// and no-ops on a slot that already holds its piece — the walk is
    /// idempotent, so running it after a partial bulk is a repair, not a
    /// second attempt at the whole build.
    ///
    /// ONE uniform sequence per piece (the swap verb
    /// is retired; every case walks the same two well-trodden commands):
    ///   1. the target slot is occupied -> deactivate OUR worn piece, wait
    ///      until the slot is seen empty;
    ///   2. the wanted piece is worn by another champion -> deactivate it off
    ///      that champion, wait until it is seen vault-side;
    ///   3. activate — by now always a vault piece into an empty slot, the
    ///      simplest shape the server knows.
    /// A piece already sitting on this champion resolves to "none" and is
    /// never touched.
    ///
    /// The walk is strictly ONE PIECE AT A TIME and never batches the
    /// deactivations: the vault holds a bounded number of artifacts and
    /// accessories (equipped gear excluded), so unequipping a whole build up
    /// front could overflow it. Walking slot by slot keeps the transient
    /// vault pressure at two pieces worst case — which is exactly the ceiling
    /// the bulk route cannot promise, and therefore exactly when the walk is
    /// still the right answer. Each step is verified against
    /// the re-read equip map before the next one runs, so a command the game
    /// quietly drops is reported as a failure instead of leaving a silently
    /// empty slot — and the walk stops there rather than digging a deeper
    /// hole.
    ///
    /// EVERY COMMAND HERE IS A SERVER ROUND TRIP, so each one gets its own
    /// main-thread hop, its own wait, AND a settle pause after it confirms
    /// (see <see cref="SettleMs"/>): the local model showing the new state is
    /// the earliest sign of success, not proof the client's command pipeline
    /// is idle — firing the next command in that same beat is where the
    /// remaining intermittent drops lived. Reading a command back in the
    /// frame that issued it always shows the OLD state — that read is not a
    /// check, it is a guaranteed false failure.
    ///
    /// Equipping is a server-persistent change: callers preview + confirm
    /// before reaching here.
    /// </summary>
    internal static class ArtifactEquipper
    {
        /// <summary>Names the caller supplies (all from the SSOT).</summary>
        internal sealed class Names
        {
            public string ActivateCmd, DeactivateCmd;
            /// <summary>
            /// The one-call route's names — the command, its request DTO, that
            /// DTO's four members, and the three members of the per-slot move
            /// dto it carries. ALL OPTIONAL: any of them missing (or naming
            /// something the game no longer has) costs the bulk route and
            /// nothing else, because the walk still equips the build. That is
            /// the whole reason the fallback is kept alive rather than
            /// replaced.
            /// </summary>
            public string BulkCmd, BulkDto, DeactivateManyCmd;
            public string BulkHeroField, BulkMovesField, BulkPresetIdsField, BulkAutoEquipField;
            public string MoveToField;

            /// <summary>Whether the caller supplied every name the bulk route
            /// needs. Not part of <see cref="Missing"/>: an incomplete bag is
            /// a slower equip, never a failed one.</summary>
            public bool HasBulk =>
                !string.IsNullOrEmpty(BulkCmd) && !string.IsNullOrEmpty(BulkDto)
                && !string.IsNullOrEmpty(BulkHeroField) && !string.IsNullOrEmpty(BulkMovesField)
                && !string.IsNullOrEmpty(BulkPresetIdsField)
                && !string.IsNullOrEmpty(BulkAutoEquipField)
                && !string.IsNullOrEmpty(MoveToField)
                && !string.IsNullOrEmpty(DeactivateManyCmd);
            /// <summary>Vault ceilings (gear / accessories, separate pools).</summary>
            public int Capacity, AccessoryCapacity;
            /// <summary>Slot ids that draw on the accessory pool.</summary>
            public HashSet<int> AccessorySlots = new HashSet<int>();
            /// <summary>slot -> champion ascension / star rank it needs.</summary>
            public Dictionary<int, int> SlotAscension = new Dictionary<int, int>();
            public Dictionary<int, int> SlotRank = new Dictionary<int, int>();
            /// <summary>
            /// The target champion's ascension and star rank, resolved by the
            /// caller (ascension is typeId arithmetic against an SSOT
            /// divisor, so it is computed there, not here).
            /// </summary>
            public int HeroAscension, HeroRank;
            /// <summary>
            /// The champion's faction enum value, and the artifact field that
            /// carries a piece's faction lock (0 = unrestricted). An accessory
            /// only ever fits a champion of its own faction.
            /// </summary>
            public int HeroFaction;
            public string FactionField;

            public string Missing()
            {
                if (string.IsNullOrEmpty(ActivateCmd)) return "activate command";
                if (string.IsNullOrEmpty(DeactivateCmd)) return "deactivate command";
                return null;
            }
        }

        /// <summary>One planned (or executed) slot change.</summary>
        private sealed class Step
        {
            public int Slot;
            public int ArtifactId;
            /// <summary>What the champion wears in that slot right now (0 = empty).</summary>
            public int Displaced;
            /// <summary>Current wearer of the wanted piece (0 = vault).</summary>
            public int FromHero;
            /// <summary>[clear+][free+]activate | none</summary>
            public string Action;
            /// <summary>Set when the step could not run (or could not be confirmed).</summary>
            public string Error;
            public bool Done;
        }

        /// <summary>
        /// How long a single step may wait for the game to apply it, and how
        /// long each poll hop yields to the game loop. These commands reach the
        /// server asynchronously: the local model only shows the new slot once
        /// the response lands, which is several frames later. Confirming with a
        /// single immediate read reports a false failure on a command that in
        /// fact succeeded.
        /// </summary>
        private const int ConfirmTimeoutMs = 8000;
        private const int ConfirmPollMs = 100;

        /// <summary>
        /// A main-thread hop costs at least one FRAME, so every wait here is
        /// really "how many frames" — and on a slow PC a frame is not 16.7 ms.
        /// At 10 FPS the game gets a tenth of the update cycles per second to
        /// apply a command in, while these constants keep counting the same
        /// wall-clock milliseconds: the waits silently shrink to a fraction of
        /// the game time they were tuned for, and equipping starts failing
        /// (on a very slow PC, equipping gear often failed).
        ///
        /// So the budgets SCALE with what a hop is actually costing. One
        /// no-op hop is timed at the head of each walk; the ratio against a
        /// healthy 60 FPS frame multiplies both the confirm window and the
        /// settle, clamped so a fast machine is unchanged and a pathological
        /// reading cannot stall a walk for minutes.
        /// </summary>
        private const double HealthyFrameMs = 16.7;
        private const double MaxSlowdown = 6.0;

        /// <summary>
        /// Per-hop ceiling for the measurement itself. Comfortably past the
        /// slowest frame the scale can express (<see cref="MaxSlowdown"/> x
        /// <see cref="HealthyFrameMs"/> = ~100 ms), so a reading inside the
        /// range is never cut off; past it, the hop is not measuring a frame
        /// any more and the walk falls back to the slowest budget.
        /// </summary>
        private const int MeasureHopTimeoutMs = 2000;

        /// <summary>
        /// The whole walk's ceiling, comfortably inside the client's own
        /// (`GameLink::equip`, 600 s) so the caller is still listening when
        /// the per-step report lands.
        ///
        /// It matters because a timed-out step no longer ends the walk (it
        /// takes only its own slot down): nine slots x three waits x a 6x
        /// confirm window is ~21 minutes of waiting if every one of them times
        /// out, which would outlast the client and turn a report full of usable
        /// per-slot results into a bare transport error. Past this, the
        /// remaining steps are marked and the walk answers with what it has.
        /// </summary>
        private const int WalkBudgetMs = 480_000;

        /// <summary>
        /// Extra breathing room AFTER a command has confirmed and BEFORE the
        /// next one goes out. The confirm fires on the
        /// first frame the local model shows the new state — but the client
        /// still runs follow-up bookkeeping in the beats after the server
        /// response lands, and a command issued into that window was
        /// occasionally dropped. A couple of heartbeats of quiet between
        /// consecutive commands costs under a second on a full nine-piece
        /// build and removes the race entirely.
        /// </summary>
        private const int SettleMs = 250;

        /// <summary>
        /// How much slower than a healthy frame this client is running, as a
        /// multiplier in [1, <see cref="MaxSlowdown"/>].
        ///
        /// Measured, not guessed: an empty hop returns only after the pump has
        /// drained it on a later frame, so its round trip IS a frame plus the
        /// queue it waited behind — exactly the quantity every wait below
        /// depends on. Timed once per walk rather than per step, because it is
        /// a property of the machine and the scene, not of one command, and
        /// because the measurement itself costs a frame.
        /// </summary>
        private static double MeasureSlowdown()
        {
            var sw = Stopwatch.StartNew();
            try
            {
                // Two hops: the first can land mid-frame and read short, the
                // second is a full cycle. The pair costs ~2 frames on any
                // client. The per-hop ceiling is generous on purpose: it is a
                // no-op, and the only thing it can be waiting on is the pump.
                GameBridgePlugin.OnMainThreadTyped(() => 0, MeasureHopTimeoutMs);
                GameBridgePlugin.OnMainThreadTyped(() => 0, MeasureHopTimeoutMs);
            }
            catch (Exception)
            {
                // A hop that never came back is not a reason to fail the whole
                // walk before a single command goes out: the measurement is an
                // OPTIMISATION, and losing it costs the slow client its scaled
                // windows, not its per-step report. Throwing here turned
                // /equip into a bare {"error":"main-thread timeout"} and threw
                // away every step's own result — and it got MORE likely the
                // slower the machine, which is exactly the machine this whole
                // change exists for. So the pathological reading is assumed:
                // a pump this backed up is the definition of the slow case.
                GameBridgePlugin.Trace.LogWarning(
                    "equip: could not time a main-thread hop - assuming the slowest budget");
                return MaxSlowdown;
            }
            sw.Stop();
            double frameMs = sw.Elapsed.TotalMilliseconds / 2.0;
            double factor = frameMs / HealthyFrameMs;
            if (!(factor > 1.0)) return 1.0;          // NaN-safe: also catches a fast client
            return factor > MaxSlowdown ? MaxSlowdown : factor;
        }

        /// <summary>Off-main-thread pause between confirmed commands.</summary>
        private static void Settle(double slowdown) =>
            System.Threading.Thread.Sleep((int)(SettleMs * slowdown));

        /// <summary>
        /// The equip-map walk's own field names — from the embedded SSOT
        /// (game-surface.json "equip"), like the vault-ceiling fallbacks: the
        /// rest of the name bag rides in per query, but these never vary per
        /// call. UserSession.Artifacts.ArtifactData.ArtifactDataByHeroId
        /// [heroId].ArtifactIdByKind[kindId] = artifactId. Internal:
        /// <see cref="ArtifactSeller"/> walks the same maps.
        /// </summary>
        internal static readonly string SessionArtifactsField = GameSurface.Str("equip.sessionArtifactsField");
        internal static readonly string ArtifactDataField = GameSurface.Str("equip.artifactDataField");
        internal static readonly string EquipMapField = GameSurface.Str("equip.equipMapField");
        internal static readonly string SlotByKindField = GameSurface.Str("equip.slotByKindField");
        internal static readonly string SlotKindField = GameSurface.Str("equip.slotKindField");

        /// <summary>One champion's slice of a batch preview (see PlanBatch).</summary>
        private sealed class BatchTarget
        {
            public int HeroId, Ascension, Rank, Faction;
            public List<int> Ids;
        }

        /// <summary>
        /// Plans equipping for SEVERAL champions in one call — dry-run only,
        /// nothing is ever dispatched here. One batch used to be one /equip
        /// preview per champion, and each of those walked the whole account's
        /// equip map (and, when checked, the whole artifact census) again —
        /// O(members × account), minutes of "Checking…" on a real batch.
        /// Here the owner map and every target's slot map
        /// come out of ONE pass, and the capacity census runs at most once,
        /// over the batch's concatenated steps in walk order — which is also
        /// the honest model: one member's displaced pieces stay vault-side
        /// while the next member runs.
        ///
        /// `targetsSpec` is `heroId,ascension,rank,faction:ids|…` — the
        /// per-hero gates ride per target, everything else in `names`.
        /// </summary>
        public static string PlanBatch(string targetsSpec, Names names, int gearBias, int accBias)
        {
            var targets = ParseTargets(targetsSpec);
            if (targets.Count == 0)
                return Json.Error("targets required (heroId,asc,rank,faction:ids|…)");

            var plans = PlanFitting(
                targets, names, gearBias, accBias, out Census census, out string refused);
            if (refused != null) return refused;

            // The road each member WOULD take, so a preview can say whether her
            // build is two calls or a slot-by-slot walk. Read against the vault
            // as it stands BEFORE the batch: the equip re-decides against the
            // vault each wave actually finds (EquipBatch), so this is a hint,
            // not a promise.
            var rows = new List<string>(plans.Count);
            foreach (var p in plans)
                rows.Add(Row(p.Key, p.Value,
                    names.HasBulk && BulkFits(p.Value, census, names) ? "bulk" : "walk", true));
            return PlansJson(rows);
        }

        /// <summary>
        /// Equips SEVERAL champions in one call (a big team
        /// where dozens re-equip at a time). The game runs its commands one
        /// after another at ~0.45 s each (MEMORY.md, "Equip speed"), so the only
        /// thing that makes a team faster is FEWER commands — and one
        /// champion's clear per donor, repeated for every member she gives to,
        /// is the waste a batch removes: a donor giving to five members is
        /// cleared once here, not five times.
        ///
        /// The targets run in WAVES, each the longest prefix of what is left
        /// whose pieces the vault can hold all at once (the census
        /// <see cref="BulkFits"/> reads, taken once per wave). A wave is the
        /// bulk route widened to many champions: one
        /// <c>DeactivateArtifactsCmd</c> per champion losing pieces, across the
        /// wave, then one <c>BulkActivateArtifactCmd</c> per member, then ONE
        /// confirm poll over every slot. So a batch never needs more vault
        /// space than equipping its members one by one — a tight vault just
        /// makes the waves smaller, down to one member, which is the
        /// single-champion bulk route.
        ///
        /// A wave ends early where a member wants a piece an earlier member of
        /// the same wave already claimed, or the same champion comes twice:
        /// the next wave re-plans against the state this one left.
        ///
        /// Whatever a wave did not land — every member too big for the vault on
        /// its own, and everything once the fast route cannot run — goes
        /// through <see cref="Walk"/>, which skips the slots that landed.
        /// Answers one row per target in the preview's shape (`plans`), each an
        /// outcome with its own route, or an `error` row.
        /// </summary>
        public static string EquipBatch(string targetsSpec, Names names)
        {
            string missing = names?.Missing();
            if (missing != null)
                return Json.Error(missing + " required (from the SSOT)");
            var targets = ParseTargets(targetsSpec);
            if (targets.Count == 0)
                return Json.Error("targets required (heroId,asc,rank,faction:ids|…)");

            double slowdown = MeasureSlowdown();
            var clock = Stopwatch.StartNew();
            var rows = new Dictionary<BatchTarget, string>();
            // Members the walk finishes, with the steps they reach it with.
            var toWalk = new List<KeyValuePair<BatchTarget, List<Step>>>();
            var bulkIssued = new HashSet<BatchTarget>();

            bool fast = names.HasBulk
                && GameBridgePlugin.OnMainThreadTyped(() => UnresolvedBulkType(names)) == null;
            // All or nothing on the vault: a batch whose pieces cannot all
            // fit is refused BEFORE its first wave, the preview's own check
            // (PlanFitting, as PlanBatch asks it). Waves alone landed the
            // members that fit and refused the rest, leaving a routine's
            // first team geared and its second not.
            var upfront = PlanFitting(targets, names, 0, 0, out _, out string tooFull);
            if (tooFull != null) return tooFull;

            var pending = new List<BatchTarget>(targets);
            while (pending.Count > 0)
            {
                var plans = upfront ?? PlanAll(pending, names);
                upfront = null;
                if (plans == null)
                {
                    // Waves before this one may have landed (server-persistent):
                    // their rows must still be answered, so only the members
                    // still pending get the error.
                    if (rows.Count == 0 && toWalk.Count == 0) return Json.Error("no active session");
                    foreach (var t in pending) rows[t] = ErrorRow(t.HeroId, Json.Error("no active session"));
                    break;
                }
                if (!fast || clock.ElapsedMilliseconds >= WalkBudgetMs)
                {
                    for (int i = 0; i < pending.Count; i++)
                        toWalk.Add(new KeyValuePair<BatchTarget, List<Step>>(pending[i], plans[i].Value));
                    break;
                }

                int wave = WaveLength(plans, names, out bool firstTooBig);
                if (firstTooBig)
                {
                    toWalk.Add(new KeyValuePair<BatchTarget, List<Step>>(pending[0], plans[0].Value));
                    pending.RemoveAt(0);
                    continue;
                }

                var members = plans.GetRange(0, wave);
                bool issued = false;
                string why;
                try { why = RunWave(members, names, slowdown, clock, ref issued); }
                catch (Exception ex) { why = ex.GetBaseException().Message; }
                if (issued)
                    for (int i = 0; i < wave; i++) bulkIssued.Add(pending[i]);
                if (why != null)
                {
                    // A wave that could not run says nothing good about the
                    // next one: the rest walks, and the walk re-reads every
                    // slot, so what this wave did land is simply skipped.
                    GameBridgePlugin.Trace.LogWarning("equip batch: a wave did not finish ("
                        + why + ") - walking the rest member by member");
                    fast = false;
                }
                for (int i = 0; i < wave; i++)
                {
                    var steps = members[i].Value;
                    if (AllLanded(steps)) rows[pending[i]] = Row(pending[i].HeroId, steps, "bulk");
                    else toWalk.Add(new KeyValuePair<BatchTarget, List<Step>>(pending[i], steps));
                }
                pending.RemoveRange(0, wave);
            }

            foreach (var kv in toWalk)
            {
                var t = kv.Key;
                var steps = kv.Value;
                // The walk's own fail-closed vault check, per member: it is the
                // walk's peak (two pieces in transit) that has to fit now.
                CensusFor(steps, names, 0, 0, out string full);
                if (full != null)
                {
                    rows[t] = ErrorRow(t.HeroId, full);
                    continue;
                }
                Walk(t.HeroId, steps, names, slowdown, clock);
                rows[t] = Row(t.HeroId, steps, bulkIssued.Contains(t) ? "bulk+walk" : "walk");
            }

            return PlansJson(targets.ConvertAll(t => rows[t]));
        }

        /// <summary>
        /// How many members, from the front, go in the next wave: the longest
        /// prefix whose displaced and freed pieces the vault holds AT ONCE
        /// (per pool, the question <see cref="BulkFits"/> asks for one member),
        /// stopping before a member that wants a piece the wave already
        /// claimed or comes twice. <paramref name="firstTooBig"/>: not even the
        /// first member fits — she walks, whose peak is two pieces.
        /// </summary>
        private static int WaveLength(
            List<KeyValuePair<int, List<Step>>> plans, Names names, out bool firstTooBig)
        {
            firstTooBig = false;
            var all = new List<Step>();
            foreach (var p in plans) all.AddRange(p.Value);
            // Null when nothing raises occupancy or no ceiling is known.
            Census census = CensusFor(all, names, 0, 0, out string _);
            int gear = census?.Gear ?? 0, acc = census?.Acc ?? 0;
            var claimed = new HashSet<int>();
            var heroes = new HashSet<int>();
            int n = 0;
            foreach (var p in plans)
            {
                if (heroes.Contains(p.Key)) break;
                bool conflict = false;
                int g = 0, a = 0;
                foreach (var s in p.Value)
                {
                    if (!Live(s)) continue;
                    if (claimed.Contains(s.ArtifactId)) conflict = true;
                    int need = (s.Displaced > 0 ? 1 : 0) + (s.FromHero > 0 ? 1 : 0);
                    if (names.AccessorySlots.Contains(s.Slot)) a += need;
                    else g += need;
                }
                if (conflict) break;
                bool fits = census == null
                    || ((names.Capacity <= 0 || gear + g <= names.Capacity)
                        && (names.AccessoryCapacity <= 0 || acc + a <= names.AccessoryCapacity));
                if (!fits)
                {
                    firstTooBig = n == 0;
                    break;
                }
                gear += g;
                acc += a;
                heroes.Add(p.Key);
                foreach (var s in p.Value) if (Live(s)) claimed.Add(s.ArtifactId);
                n++;
            }
            return n;
        }

        /// <summary>
        /// One wave: every piece coming off, grouped by the champion losing it
        /// (once per champion however many members she gives to), then one
        /// activate per member, then one confirm poll over every slot. Null
        /// when it ran to the end — not that every slot landed: each landed
        /// step is marked <c>Done</c> and the caller walks the rest.
        /// <paramref name="issued"/> is set once a command has gone out.
        /// </summary>
        private static string RunWave(
            List<KeyValuePair<int, List<Step>>> members, Names names, double slowdown,
            Stopwatch clock, ref bool issued)
        {
            var comingOff = new Dictionary<int, List<int>>();
            foreach (var m in members)
                foreach (var s in m.Value)
                {
                    if (!Live(s)) continue;
                    if (s.Displaced > 0) AddOnce(Group(comingOff, m.Key), s.Displaced);
                    if (s.FromHero > 0) AddOnce(Group(comingOff, s.FromHero), s.ArtifactId);
                }
            foreach (var pair in comingOff)
            {
                if (clock.ElapsedMilliseconds >= WalkBudgetMs)
                    return "ran out of time before clearing champion " + pair.Key;
                int owner = pair.Key;
                var ids = pair.Value;
                string failed = GameBridgePlugin.OnMainThreadTyped(
                    () => DispatchDeactivateMany(names.DeactivateManyCmd, owner, ids));
                if (failed != null) return "clearing champion " + owner + ": " + failed;
                issued = true;
                if (!AwaitReleased(owner, ids, slowdown))
                    return "champion " + owner + " did not let go of " + ids.Count + " piece(s) in time";
                Settle(slowdown);
            }

            var landing = new List<KeyValuePair<int, List<Step>>>();
            foreach (var m in members)
            {
                var live = m.Value.FindAll(Live);
                if (live.Count == 0) continue;
                if (clock.ElapsedMilliseconds >= WalkBudgetMs)
                    return "ran out of time before activating champion " + m.Key;
                int hero = m.Key;
                string error = GameBridgePlugin.OnMainThreadTyped(
                    () => DispatchBulkActivate(hero, live, names));
                if (error != null) return "activating champion " + hero + ": " + error;
                issued = true;
                landing.Add(new KeyValuePair<int, List<Step>>(hero, live));
            }
            if (landing.Count == 0) return null;

            // ONE poll for the whole wave; each read walks only the members'
            // own slot maps (see SlotMap), never the account's. The window
            // grows with the wave: the game runs the activates one after
            // another (~0.45 s each), so a few dozen take ~25 s to land and a
            // single command's window gave up on most of them (live).
            int budget = (int)((ConfirmTimeoutMs + landing.Count * WaveCommandMs) * slowdown);
            for (int waited = 0; ; waited += ConfirmPollMs)
            {
                bool all = GameBridgePlugin.OnMainThreadTyped(() =>
                {
                    object artData = ArtifactData();
                    bool done = true;
                    foreach (var m in landing)
                    {
                        var mine = SlotMap(artData, m.Key);
                        foreach (var s in m.Value)
                        {
                            if (!s.Done && mine.TryGetValue(s.Slot, out int now) && now == s.ArtifactId)
                                s.Done = true;
                            if (!s.Done) done = false;
                        }
                    }
                    return done;
                });
                if (all) break;
                if (waited >= budget) return "the game did not apply every slot of the wave in time";
                System.Threading.Thread.Sleep(ConfirmPollMs);
            }
            Settle(slowdown);
            return null;
        }

        /// <summary>
        /// Confirm time a wave adds per activate it queued: the game sends its
        /// commands one at a time at ~0.45 s each (MEMORY.md, "Equip speed"),
        /// so the last of N lands about N x that after the first went out.
        /// Twice the measured cost, for a slow server moment.
        /// </summary>
        private const int WaveCommandMs = 1000;

        /// <summary>A step that still has to run.</summary>
        private static bool Live(Step s) => s.Error == null && s.Action != "none" && !s.Done;

        /// <summary>Every step landed, needs nothing or was refused at planning
        /// (a gate) — nothing the walk could still do.</summary>
        private static bool AllLanded(List<Step> steps) => !steps.Exists(Live);

        private static void AddOnce(List<int> list, int id)
        {
            if (!list.Contains(id)) list.Add(id);
        }

        /// <summary>One batch row: the outcome's fields flat beside heroId — ONE
        /// shape for <see cref="PlanBatch"/> (<paramref name="planned"/>) and
        /// <see cref="EquipBatch"/>.</summary>
        private static string Row(int heroId, List<Step> steps, string route, bool planned = false)
        {
            var sb = new StringBuilder(512);
            sb.Append("{\"heroId\":").Append(heroId)
              .Append(",\"planned\":").Append(planned ? "true" : "false")
              .Append(",\"route\":").Append(Json.String(route)).Append(",\"steps\":[");
            AppendSteps(sb, steps);
            sb.Append("]}");
            return sb.ToString();
        }

        /// <summary>A refused member's row: <paramref name="error"/> (a
        /// <see cref="Json.Error"/> object) with heroId spliced in front.</summary>
        private static string ErrorRow(int heroId, string error) =>
            "{\"heroId\":" + heroId + "," + error.Substring(1);

        /// <summary>The batch answer both routes share: <c>{ok, plans:[rows]}</c>.</summary>
        private static string PlansJson(List<string> rows) =>
            "{\"ok\":true,\"plans\":[" + string.Join(",", rows) + "]}";

        /// <summary>
        /// <see cref="PlanAll"/> plus the vault census over the plans'
        /// concatenated steps in walk order — one member's displaced pieces
        /// stay vault-side while the next runs. <paramref name="error"/> is
        /// the whole JSON error to answer with (no session, or the vault
        /// cannot hold the batch); the plans are null then.
        /// </summary>
        private static List<KeyValuePair<int, List<Step>>> PlanFitting(
            List<BatchTarget> targets, Names names, int gearBias, int accBias,
            out Census census, out string error)
        {
            census = null;
            var plans = PlanAll(targets, names);
            if (plans == null)
            {
                error = Json.Error("no active session");
                return null;
            }
            var all = new List<Step>();
            foreach (var p in plans) all.AddRange(p.Value);
            census = CensusFor(all, names, gearBias, accBias, out error);
            return error == null ? plans : null;
        }

        /// <summary>
        /// Plans every target against the LIVE maps, in order, in ONE
        /// main-thread hop: the owner map and each target's slot map come out
        /// of a single pass, and each plan is replayed onto the maps before
        /// the next target plans, so later targets see what earlier ones
        /// leave behind. Null when the session is unreachable.
        /// </summary>
        private static List<KeyValuePair<int, List<Step>>> PlanAll(List<BatchTarget> targets, Names names)
        {
            return GameBridgePlugin.OnMainThreadTyped(() =>
            {
                object artData = ArtifactData();
                if (artData == null) return null;
                var one = Reflect.OneResolver(Reflect.Get(GameProbe.UserSession(), SessionArtifactsField));
                if (one == null) return null;
                var heroes = new HashSet<int>();
                foreach (var t in targets) heroes.Add(t.HeroId);
                var slotMaps = new Dictionary<int, Dictionary<int, int>>();
                var ownerOf = BuildMaps(artData, heroes, slotMaps);
                var result = new List<KeyValuePair<int, List<Step>>>();
                foreach (var t in targets)
                {
                    // The name bag is shared per call; only the hero gates
                    // change per member (single-threaded inside this hop).
                    names.HeroAscension = t.Ascension;
                    names.HeroRank = t.Rank;
                    names.HeroFaction = t.Faction;
                    if (!slotMaps.TryGetValue(t.HeroId, out var mine))
                    {
                        mine = new Dictionary<int, int>();
                        slotMaps[t.HeroId] = mine;
                    }
                    var steps = Plan(t.HeroId, t.Ids, mine, ownerOf, one, names);
                    result.Add(new KeyValuePair<int, List<Step>>(t.HeroId, steps));
                    // Later members plan against the state EARLIER members
                    // leave behind: a stolen piece belongs to its new wearer
                    // and a displaced piece is vault-side by the time the
                    // walk reaches them. Without this replay a cross-member
                    // steal is double-counted by the census below (refusing
                    // a batch that fits) and the donor's preview claims to
                    // free a piece that already left her.
                    foreach (var s in steps)
                    {
                        if (s.Error != null || s.Action == "none") continue;
                        if (s.Displaced > 0) ownerOf.Remove(s.Displaced);
                        if (s.FromHero > 0 && slotMaps.TryGetValue(s.FromHero, out var theirs))
                        {
                            int freedSlot = 0;
                            bool wasWorn = false;
                            foreach (var kv in theirs)
                                if (kv.Value == s.ArtifactId) { freedSlot = kv.Key; wasWorn = true; break; }
                            if (wasWorn) theirs.Remove(freedSlot);
                        }
                        ownerOf[s.ArtifactId] = t.HeroId;
                        mine[s.Slot] = s.ArtifactId;
                    }
                }
                return result;
            });
        }

        /// <summary>Whether any live step could raise vault occupancy — only
        /// then can the capacity census refuse anything (see the skip note in
        /// <see cref="Equip"/>).</summary>
        private static bool RaisesOccupancy(List<Step> steps)
        {
            foreach (var s in steps)
                if (s.Error == null && s.Action != "none" && (s.Displaced > 0 || s.FromHero > 0))
                    return true;
            return false;
        }

        private static List<BatchTarget> ParseTargets(string spec)
        {
            var list = new List<BatchTarget>();
            if (string.IsNullOrEmpty(spec)) return list;
            foreach (string part in spec.Split('|'))
            {
                int colon = part.IndexOf(':');
                if (colon <= 0) continue;
                var head = part.Substring(0, colon).Split(',');
                if (head.Length != 4) continue;
                if (!int.TryParse(head[0].Trim(), out int hero) || hero <= 0) continue;
                int.TryParse(head[1].Trim(), out int asc);
                int.TryParse(head[2].Trim(), out int rank);
                int.TryParse(head[3].Trim(), out int faction);
                var ids = ParseIds(part.Substring(colon + 1));
                if (ids.Count == 0) continue;
                list.Add(new BatchTarget
                {
                    HeroId = hero,
                    Ascension = asc,
                    Rank = rank,
                    Faction = faction,
                    Ids = ids,
                });
            }
            return list;
        }

        /// <summary>
        /// Applies <paramref name="idsCsv"/> to <paramref name="heroIdRaw"/>. With
        /// <paramref name="dryRun"/> the plan is computed and returned without
        /// touching the game — the preview the confirm dialog shows.
        /// </summary>
        public static string Equip(string heroIdRaw, string idsCsv, bool dryRun, Names names)
        {
            string missing = names?.Missing();
            if (missing != null)
                return Json.Error(missing + " required (from the SSOT)");

            if (!int.TryParse((heroIdRaw ?? "").Trim(), out int heroId) || heroId <= 0)
                return Json.Error("heroId required");

            var wanted = ParseIds(idsCsv);
            if (wanted.Count == 0)
                return Json.Error("ids required (comma-separated artifact ids)");

            var steps = GameBridgePlugin.OnMainThreadTyped(() =>
            {
                object artData = ArtifactData();
                if (artData == null) return null;
                var one = Reflect.OneResolver(Reflect.Get(GameProbe.UserSession(), SessionArtifactsField));
                if (one == null) return null;
                // ONE walk yields both maps (SlotMap + OwnerMap here was two
                // full passes over the same dictionaries).
                var slotMaps = new Dictionary<int, Dictionary<int, int>>();
                var ownerOf = BuildMaps(artData, new HashSet<int> { heroId }, slotMaps);
                slotMaps.TryGetValue(heroId, out var mine);
                return Plan(heroId, wanted, mine ?? new Dictionary<int, int>(), ownerOf, one, names);
            });
            if (steps == null) return Json.Error("no active session");

            // Capacity is checked against the WHOLE plan before the first
            // command: a step needs room for the piece it displaces and the
            // one it frees, and running out midway would strand a
            // half-applied build.
            //
            // SKIPPED when no step displaces or steals anything
            // (a batch of vault-champion fills spent MINUTES in
            // previews): a plan that only lifts vault pieces into EMPTY slots
            // can never raise vault occupancy — every activate takes a piece
            // OUT and nothing transits in, so the peak IS the current
            // occupancy, which is a fact, not a risk. The census walk
            // (ArtifactReader.Collect — the whole account's artifacts under
            // reflection, in one main-thread stall) is the expensive half of
            // a preview and can prove nothing here. Any displaced or freed
            // piece brings the full fail-closed check back.
            //
            // The census is KEPT rather than discarded: it also answers the
            // bulk route's (harder) question, so choosing the fast road costs
            // no second walk of the vault.
            Census census = CensusFor(steps, names, 0, 0, out string full);
            if (full != null) return full;

            // The route a real run would take, so a preview can say whether
            // this build is two calls or a slot-by-slot walk.
            bool canBulk = names.HasBulk && BulkFits(steps, census, names);
            if (dryRun) return Result(steps, true, canBulk ? "bulk" : "walk");

            // Costs about two frames, once, before any command goes out — and
            // buys every wait below its true size on THIS machine.
            double slowdown = MeasureSlowdown();
            if (slowdown > 1.5)
            {
                GameBridgePlugin.Trace.LogInfo("equip: client is running ~"
                    + slowdown.ToString("0.0")
                    + "x slower than 60 FPS - confirm windows scaled to match");
            }

            // ONE clock for the whole application, started BEFORE the fast
            // road. Every wait the bulk route takes is a server round trip
            // like the walk's, and a budget that only started counting
            // afterwards could stack a stalled bulk on top of the full walk
            // budget and outlast the client's own ceiling (see WalkBudgetMs)
            // — which loses every per-slot result to a bare transport error,
            // the exact outcome that budget exists to prevent.
            var applyClock = Stopwatch.StartNew();

            // THE FAST ROAD FIRST. Two server calls for the whole loadout
            // when the vault can absorb every displaced and freed piece at
            // once; what they do not land (and everything, if they could not
            // run at all) falls through to the walk below, which skips the
            // slots that already confirmed. A bulk failure is a diagnostic,
            // not a user-facing error: the build still gets equipped, just
            // the slow way.
            string route = "walk";
            if (canBulk)
            {
                bool issued = false;
                string bulkError;
                // That contract has to hold for a hop that never came back
                // too: OnMainThreadTyped THROWS on a main-thread timeout, and
                // letting that escape would turn /equip into a bare
                // {"error":"main-thread timeout"} and throw away every step's
                // own result — with the walk that would have equipped the
                // build never reached. The slow machine is exactly the one
                // that hits it.
                try { bulkError = Bulk(heroId, steps, names, slowdown, applyClock, ref issued); }
                catch (Exception ex) { bulkError = ex.GetBaseException().Message; }
                // "bulk+walk" only when the fast road actually got a command
                // out: a route that failed before issuing one is a plain walk,
                // and saying otherwise makes the field a worse answer to "why
                // was that slow" than no field at all.
                route = bulkError == null ? "bulk" : (issued ? "bulk+walk" : "walk");
                if (bulkError != null)
                {
                    GameBridgePlugin.Trace.LogWarning(
                        "equip: the fast route did not finish (" + bulkError
                        + ") - walking the rest slot by slot");
                }
            }
            else if (names.HasBulk)
            {
                GameBridgePlugin.Trace.LogInfo(
                    "equip: vault too full for the fast route - walking slot by slot");
            }

            Walk(heroId, steps, names, slowdown, applyClock);
            return Result(steps, false, route);
        }


        /// <summary>
        /// Applies <paramref name="steps"/> to <paramref name="heroId"/> slot by
        /// slot — the walk. Skips every step already <c>Done</c> (the bulk
        /// route, or a batch wave, landed it), so it doubles as the repair of
        /// a partial fast run. Shared by <see cref="Equip"/> and
        /// <see cref="EquipBatch"/>.
        /// </summary>
        private static void Walk(
            int heroId, List<Step> steps, Names names, double slowdown, Stopwatch clock)
        {
            // A step that RAN OUT OF TIME takes only its own slot down: the
            // command may well still land, the next piece is independent of
            // it, and abandoning the remaining eight left a half-equipped
            // champion — the worst outcome of the three, and the one a slow
            // machine hit most (one timeout used to end the whole walk).
            // A REJECTED command still aborts: the game refusing a verb means
            // the account is not in the state the plan was built against, and
            // pressing on would be guessing.
            foreach (var step in steps)
            {
                // `Done` here means the bulk call above already landed this
                // slot - the walk is repairing a partial run, not repeating it.
                if (step.Error != null || step.Action == "none" || step.Done) continue;
                // Out of walk time: say so on every remaining slot rather than
                // waiting past the client's own ceiling, which would lose the
                // steps that DID land along with the ones that did not.
                if (clock.ElapsedMilliseconds >= WalkBudgetMs)
                {
                    step.Error = "the walk ran out of time before reaching this slot";
                    continue;
                }

                // What the slot holds RIGHT NOW and WHO WEARS THE WANTED PIECE
                // right now: the plan was made against an older map, the fast
                // route above has moved gear since, and earlier steps have
                // too. Recording them here is also what makes the reported
                // "displaced"/"fromHero" the truth rather than the plan's
                // guess.
                //
                // ONE hop for both: the walk that yields the account's owner
                // map yields this champion's slot map on the way past (see
                // BuildMaps), so asking twice would pay for it twice. Reading
                // the owner BEFORE the clear below is sound — clearing our own
                // slot cannot change who wears a piece we do not have.
                var (worn, ownerNow) = GameBridgePlugin.OnMainThreadTyped(() =>
                {
                    object artData = ArtifactData();
                    var slotMaps = new Dictionary<int, Dictionary<int, int>>();
                    var ownerOf = BuildMaps(artData, new HashSet<int> { heroId }, slotMaps);
                    int mineNow = 0;
                    if (slotMaps.TryGetValue(heroId, out var mine)) mine.TryGetValue(step.Slot, out mineNow);
                    ownerOf.TryGetValue(step.ArtifactId, out int who);
                    return (mineNow, who);
                });
                step.Displaced = worn;

                // The world may have converged since the plan was made — a
                // re-run of a half-applied build is the ordinary way. If the
                // slot ALREADY holds the wanted piece there is nothing to do:
                // stripping it off and putting it back would be two live
                // round trips to reach the state we are already in, each one
                // a fresh chance to drop a command.
                if (worn == step.ArtifactId)
                {
                    step.Displaced = 0;
                    step.Action = "none";
                    step.Done = true;
                    continue;
                }

                // 1. Free OUR slot first. Activate only ever moves a vault
                //    piece into an empty slot, so the slot must be seen empty
                //    before the final command — and doing it first means the
                //    walk needs at most this one extra vault space before the
                //    source piece transits.
                if (worn > 0)
                {
                    step.Error = GameBridgePlugin.OnMainThreadTyped(
                        () => Dispatch(names.DeactivateCmd, heroId, worn));
                    if (step.Error != null)
                    {
                        step.Error = "clearing the slot of #" + worn + ": " + step.Error;
                        return;
                    }
                    if (!AwaitReleased(heroId, worn, slowdown))
                    {
                        step.Error = "the champion did not let go of #" + worn + " in time";
                        continue;
                    }
                    Settle(slowdown);
                }

                // 2. Then take the wanted piece off its current wearer — a
                //    server round trip of its own, with its own hop and wait:
                //    the piece has to be SEEN vault-side before ours reaches
                //    for it.
                //
                //    The wearer is the one read above, NOT the plan's, and it
                //    is the OWNER that was read rather than "does the planned
                //    wearer still have it". The piece may already be
                //    vault-side (the fast route's clear phase may have run
                //    before this walk picked up the remainder, and a re-run of
                //    a half-applied build is the ordinary way), and it may
                //    equally have moved to a THIRD champion since the plan was
                //    made — the narrower question answers "no" there too and
                //    leaves the piece worn, so the activate below reaches for
                //    gear nobody freed and the slot fails for no visible
                //    reason. Deactivating a piece nobody wears is, the other
                //    way round, a command the server has every reason to
                //    refuse, and a refusal here aborts the whole walk.
                step.FromHero = ownerNow == heroId ? 0 : ownerNow;
                if (step.FromHero > 0)
                {
                    step.Error = GameBridgePlugin.OnMainThreadTyped(
                        () => Dispatch(names.DeactivateCmd, step.FromHero, step.ArtifactId));
                    if (step.Error != null)
                    {
                        step.Error = "freeing it from champion " + step.FromHero + ": " + step.Error;
                        return;
                    }
                    if (!AwaitReleased(step.FromHero, step.ArtifactId, slowdown))
                    {
                        step.Error = "champion " + step.FromHero + " did not let go of it in time";
                        continue;
                    }
                    Settle(slowdown);
                }

                // 3. Both sides are settled vault-side — the plain activate.
                //    One main-thread hop per command; between hops the HTTP
                //    thread waits, which is what lets Unity run frames and the
                //    server response land — a loop that stayed on the main
                //    thread would block the very update it is waiting for.
                step.Error = GameBridgePlugin.OnMainThreadTyped(
                    () => Dispatch(names.ActivateCmd, heroId, step.ArtifactId));
                if (step.Error != null) return;

                step.Done = AwaitApplied(heroId, step, slowdown);
                if (!step.Done)
                {
                    step.Error = "the game did not apply it in time (slot unchanged)";
                    continue;
                }
                Settle(slowdown);
            }
        }

        /// <summary>The session's artifact data, or null when unreachable.</summary>
        private static object ArtifactData() => ArtifactDataOf(GameProbe.UserSession());

        /// <summary>
        /// <paramref name="session"/>'s artifact data (the vault list, the
        /// equip map, the changed-piece map), or null when unreachable — the
        /// one walk from a session to it.
        /// </summary>
        internal static object ArtifactDataOf(object session)
            => Reflect.Get(Reflect.Get(session, SessionArtifactsField), ArtifactDataField);

        /// <summary>
        /// Polls the live equip map until the piece shows up in its slot,
        /// sleeping OFF the main thread so the game keeps running (and can
        /// actually apply the change) between reads.
        /// </summary>
        private static bool AwaitApplied(int heroId, Step step, double slowdown)
        {
            int budget = (int)(ConfirmTimeoutMs * slowdown);
            for (int waited = 0; waited < budget; waited += ConfirmPollMs)
            {
                if (GameBridgePlugin.OnMainThreadTyped(() => Confirm(heroId, step, ArtifactData())))
                    return true;
                System.Threading.Thread.Sleep(ConfirmPollMs);
            }
            return false;
        }

        /// <summary>
        /// Polls until none of <paramref name="ids"/> is worn by
        /// <paramref name="fromHero"/> any more. Clearing our own slot, taking
        /// a piece off its current wearer and the bulk route's whole clear
        /// list are the same question, so they share one loop.
        ///
        /// The same asynchrony as <see cref="AwaitApplied"/>, and the reason
        /// this exists at all: a deactivate read back in its own frame ALWAYS
        /// still shows the old owner, because the server has not answered yet.
        /// Activating on top of that either raced the release or, worse, was
        /// reported as "champion N still wears it" — a move that was in fact
        /// fine, refused before it had a chance.
        ///
        /// Reads ONE champion's slots per poll, never the account-wide owner
        /// map (see <see cref="SlotMap"/>): this hops onto the game's main
        /// thread every <see cref="ConfirmPollMs"/>, and walking every
        /// champion's slot dict there is a stall the frame cannot pay — the
        /// very stall the walk is waiting for the game to get past.
        /// </summary>
        private static bool AwaitReleased(int fromHero, List<int> ids, double slowdown)
        {
            int budget = (int)(ConfirmTimeoutMs * slowdown);
            for (int waited = 0; waited < budget; waited += ConfirmPollMs)
            {
                bool free = GameBridgePlugin.OnMainThreadTyped(() =>
                {
                    foreach (var kv in SlotMap(ArtifactData(), fromHero))
                        if (ids.Contains(kv.Value)) return false;
                    return true;
                });
                if (free) return true;
                System.Threading.Thread.Sleep(ConfirmPollMs);
            }
            return false;
        }

        /// <summary>One piece — the walk's shape.</summary>
        private static bool AwaitReleased(int fromHero, int artifactId, double slowdown)
            => AwaitReleased(fromHero, new List<int> { artifactId }, slowdown);

        /// <summary>
        /// Decides the verb per slot from the live equip map. Pieces already on
        /// the champion resolve to "none" — they are never unequipped first.
        /// Takes the champion's slot map and the account's owner map
        /// precomputed: a batch builds both ONCE for all its members.
        /// </summary>
        private static List<Step> Plan(
            int heroId, List<int> wanted, Dictionary<int, int> mine,
            Dictionary<int, int> ownerOf, Func<int, object> one, Names names)
        {
            // Slots this run will fill — a piece landing in a slot displaces
            // whatever the PLAN put there, not only what is worn today.
            var planned = new Dictionary<int, int>(mine);
            // Slots this plan has already spoken for (one piece per slot).
            var claimed = new Dictionary<int, int>();

            var steps = new List<Step>();
            foreach (int id in wanted)
            {
                var step = new Step { ArtifactId = id };
                object art = one(id);
                if (art == null)
                {
                    step.Error = AppConsts.PIECE_GONE;
                    steps.Add(step);
                    continue;
                }

                step.Slot = Reflect.IntOf(art, SlotKindField);
                if (step.Slot <= 0)
                {
                    step.Error = "slot unreadable";
                    steps.Add(step);
                    continue;
                }

                // A slot holds exactly one piece, so a second candidate for it
                // is a malformed request — equipping both would strip the
                // first straight back out (and, for a stolen piece, would have
                // robbed its owner for nothing). Refuse rather than churn.
                if (claimed.TryGetValue(step.Slot, out int already))
                {
                    step.Error = "slot already taken by #" + already + " in this plan";
                    steps.Add(step);
                    continue;
                }

                // Accessory slots unlock on star rank AND ascension. The
                // server would reject the command anyway; refusing here keeps
                // the walk from stopping halfway through a build.
                int needRank = names.SlotRank.TryGetValue(step.Slot, out int r) ? r : 0;
                int needAsc = names.SlotAscension.TryGetValue(step.Slot, out int a) ? a : 0;
                if (names.HeroRank < needRank || names.HeroAscension < needAsc)
                {
                    step.Error = names.HeroRank < needRank
                        ? "the champion needs rank " + needRank + " for this slot"
                        : "the champion needs ascension " + needAsc + " for this slot";
                    steps.Add(step);
                    continue;
                }

                // Faction-locked accessories fit only their own faction.
                if (!string.IsNullOrEmpty(names.FactionField) && names.HeroFaction > 0)
                {
                    int need = Reflect.IntOf(art, names.FactionField);
                    if (need > 0 && need != names.HeroFaction)
                    {
                        step.Error = "this accessory belongs to another faction";
                        steps.Add(step);
                        continue;
                    }
                }

                ownerOf.TryGetValue(id, out int owner);
                step.FromHero = owner == heroId ? 0 : owner;
                planned.TryGetValue(step.Slot, out int worn);

                if (owner == heroId && worn == id)
                {
                    // Already in place — the common case for a partial re-gear.
                    step.Action = "none";
                    claimed[step.Slot] = id;
                    steps.Add(step);
                    continue;
                }

                step.Displaced = worn;
                // The uniform sequence, spelled as its parts: clear = our own
                // slot is emptied first, free = the piece comes off another
                // champion, then always a plain activate.
                step.Action = (worn > 0 ? "clear+" : "")
                    + (step.FromHero > 0 ? "free+" : "")
                    + "activate";
                planned[step.Slot] = id;
                claimed[step.Slot] = id;
                steps.Add(step);
            }
            return steps;
        }

        /// <summary>
        /// How full each vault pool is right now — the expensive half of a
        /// preview, taken ONCE and then reasoned over off the main thread by
        /// both capacity questions: what the walk needs
        /// (<see cref="WalkCapacityError"/>) and the harder thing the bulk
        /// route needs (<see cref="BulkFits"/>).
        /// </summary>
        private sealed class Census
        {
            public int Gear, Acc;
            /// <summary>Set when the vault could not be read at all.</summary>
            public string Error;
        }

        /// <summary>
        /// The vault census both capacity questions read, plus the walk's
        /// verdict on it in <paramref name="error"/>: the whole JSON error
        /// body to answer with, or null when the plan fits.
        ///
        /// Returns null — with no error — when the census could refuse
        /// nothing and is therefore not worth its main-thread stall: no step
        /// raises occupancy (every activate lifts a vault piece into an empty
        /// slot, so the peak IS today's occupancy), or no ceiling is known.
        /// <see cref="BulkFits"/> reads that null the same way.
        /// </summary>
        private static Census CensusFor(
            List<Step> steps, Names names, int gearBias, int accBias, out string error)
        {
            error = null;
            if (!RaisesOccupancy(steps) || (names.Capacity <= 0 && names.AccessoryCapacity <= 0))
                return null;
            var census = GameBridgePlugin.OnMainThreadTyped(
                () => TakeCensus(GameProbe.UserSession(), ArtifactData(), names, gearBias, accBias));
            error = census.Error != null
                ? Json.Error(census.Error)
                : WalkCapacityError(steps, census, names);
            return census;
        }

        /// <summary>
        /// Counts the account's unworn pieces per pool. MAIN THREAD ONLY —
        /// <see cref="ArtifactReader.Collect"/> walks every artifact under
        /// reflection in one stall.
        /// </summary>
        private static Census TakeCensus(
            object session, object artData, Names names, int gearBias, int accBias)
        {
            var census = new Census();
            var equipped = EquippedIds(artData);

            // Vault occupancy = every artifact the account owns that nobody
            // wears, counted per pool. ArtifactReader.Collect is the one place
            // that knows all three stores (post-migration the plain vault list
            // is empty and the real set lives in the storage cache).
            var all = ArtifactReader.Collect(session);
            // Fail CLOSED: an unmeasurable vault is exactly the situation this
            // guard exists for, and the same unreachable data would have made
            // the plan above garbage too.
            if (all == null || all.Count == 0)
            {
                census.Error = "the vault could not be read, so the move can't be checked for space — "
                    + "reopen the game's gear screen and try again";
                return census;
            }

            int gearUsed = 0, accUsed = 0;
            foreach (var kv in all)
            {
                if (equipped.Contains(kv.Key)) continue;
                // Unclaimed inbox gear occupies no vault slot — counting it
                // would report the vault fuller than it is and refuse a move
                // that actually fits.
                if (ArtifactReader.InboxIds.Contains(kv.Key)) continue;
                if (names.AccessorySlots.Contains(Reflect.IntOf(kv.Value, SlotKindField))) accUsed++;
                else gearUsed++;
            }

            // The caller may be one chunk of a larger logical batch: the bias
            // is the net growth its EARLIER chunks would leave behind (can be
            // negative for pure vault-to-empty fills), so the census judges
            // the whole batch, not each chunk against the pre-batch vault.
            gearUsed += gearBias;
            if (gearUsed < 0) gearUsed = 0;
            accUsed += accBias;
            if (accUsed < 0) accUsed = 0;

            census.Gear = gearUsed;
            census.Acc = accUsed;
            return census;
        }

        /// <summary>
        /// Refuses the whole plan when the vault cannot absorb the WALK's
        /// peak. Gear and accessories are separate pools, so each is measured
        /// on its own. Every piece transits the vault (clear -> free ->
        /// activate), so a step's transient need is one slot per deactivate it
        /// runs — two worst case — and what it keeps is the displaced piece
        /// (+1) minus the vault piece an activate consumed (-1).
        /// Returns the JSON error body, or null when the plan fits. Beside
        /// the log-readable "error" it carries "vaultFull" (the pool) and
        /// "free" (slots short), which the app words for the user.
        ///
        /// Pure arithmetic over <see cref="TakeCensus"/>: no game objects, so
        /// it does not need the main thread.
        /// </summary>
        private static string WalkCapacityError(List<Step> steps, Census census, Names names)
        {
            int gearUsed = census.Gear, accUsed = census.Acc;

            // Pressure ACCUMULATES: every displaced piece stays vault-side
            // for good, so N occupied slots cost N slots — taking the max
            // over steps would wave through a plan that runs the vault dry
            // halfway. Track the running occupancy and the transient peak
            // each step reaches on top of it: +1 while our displaced piece
            // waits, +1 while a freed piece transits; an activate then takes
            // one vault piece OUT (for a stolen piece that cancels its
            // transit, for a vault piece it frees the slot it sat in).
            int gearPeak = gearUsed, accPeak = accUsed;
            foreach (var s in steps)
            {
                if (s.Error != null || s.Action == "none") continue;
                bool accessory = names.AccessorySlots.Contains(s.Slot);
                int used = accessory ? accUsed : gearUsed;
                int transient = used
                    + (s.Displaced > 0 ? 1 : 0)
                    + (s.FromHero > 0 ? 1 : 0);
                used += (s.Displaced > 0 ? 1 : 0) - (s.FromHero > 0 ? 0 : 1);
                if (used < 0) used = 0;
                if (accessory)
                {
                    accUsed = used;
                    accPeak = Math.Max(accPeak, transient);
                }
                else
                {
                    gearUsed = used;
                    gearPeak = Math.Max(gearPeak, transient);
                }
            }

            if (names.Capacity > 0 && gearPeak > names.Capacity)
                return VaultFull(AppConsts.VAULT_POOL_GEAR, gearPeak - names.Capacity);
            if (names.AccessoryCapacity > 0 && accPeak > names.AccessoryCapacity)
                return VaultFull(AppConsts.VAULT_POOL_ACCESSORY, accPeak - names.AccessoryCapacity);
            return null;
        }

        private static string VaultFull(string pool, int free)
        {
            return "{\"error\":" + Json.String("the " + pool + " vault is too full to move these pieces safely — free "
                    + free + " more slot(s) and try again")
                + ",\"vaultFull\":" + Json.String(pool) + ",\"free\":" + free + "}";
        }

        /// <summary>
        /// Whether the vault can take the plan with EVERY displaced piece and
        /// EVERY piece freed off another champion sitting in it AT ONCE.
        ///
        /// That is deliberately a harder question than
        /// <see cref="WalkCapacityError"/> asks, and the difference is the
        /// only thing keeping the walk alive. The walk clears one slot at a
        /// time, so its transient need is two pieces however long the build
        /// is; a bulk is ONE server transaction whose internal ordering we do
        /// not get to see, so the honest assumption is that nothing has been
        /// consumed yet while everything has been given back. A plan that
        /// fails here is not refused - it simply takes the slow road.
        ///
        /// A null census means the caller already established that no step
        /// displaces or steals anything (see the skip note in
        /// <see cref="Equip"/>): such a plan only lifts vault pieces into
        /// empty slots, so occupancy strictly FALLS and the answer is yes
        /// without reading the vault at all.
        /// </summary>
        private static bool BulkFits(List<Step> steps, Census census, Names names)
        {
            if (census == null) return true;
            int gear = census.Gear, acc = census.Acc;
            foreach (var s in steps)
            {
                if (s.Error != null || s.Action == "none" || s.Done) continue;
                int need = (s.Displaced > 0 ? 1 : 0) + (s.FromHero > 0 ? 1 : 0);
                if (names.AccessorySlots.Contains(s.Slot)) acc += need;
                else gear += need;
            }
            return (names.Capacity <= 0 || gear <= names.Capacity)
                && (names.AccessoryCapacity <= 0 || acc <= names.AccessoryCapacity);
        }

        /// <summary>
        /// Applies the whole plan in TWO server calls instead of up to
        /// twenty-seven, then waits for the slots to show it. Returns null
        /// when every step landed, or a diagnostic (never user-facing: the
        /// caller falls back to the walk, which repairs whatever this left).
        ///
        /// PHASE 1 — CLEAR. One <c>DeactivateArtifactsCmd(heroId, ids)</c> per
        /// champion involved: our own displaced pieces come off in one call,
        /// and so does everything being taken off each donor. Typically one or
        /// two calls for a whole build.
        ///
        /// PHASE 2 — ACTIVATE. One <c>BulkActivateArtifactCmd</c> whose every
        /// move is a PLAIN ACTIVATE into a slot phase 1 just emptied.
        ///
        /// THE SPLIT IS NOT AN ACCIDENT OF STYLE, IT IS THE ONLY SHAPE THAT
        /// WORKS (probed live). The bulk command's dto can also
        /// express a swap — <c>ArtifactFromId</c> the piece being pushed out,
        /// <c>ArtifactOwnerHeroId</c> the champion the incoming piece is taken
        /// from — and driving it that way FAILS: the client pops its generic
        /// "the game is currently experiencing some issues" error box, the
        /// server refuses the change (a relaunch showed the account still on
        /// the old build), and the client is left inconsistent — the equip map
        /// shows the new pieces while the displaced ones have vanished from
        /// the artifact storage entirely, out of the game's OWN gear list too,
        /// until the client is restarted. Omitting ArtifactFromId does not
        /// help; the swap half of the dto is simply not drivable this way.
        /// Every move being a plain activate into an empty slot is the shape
        /// that was verified to land cleanly, so the deactivations happen
        /// first, in their own command, exactly as the walk does them.
        ///
        /// The plan was built against a map that is now several round trips
        /// old, so the live state is re-read first — that refresh is what
        /// makes the reported <c>displaced</c>/<c>fromHero</c> the truth
        /// rather than the plan's guess, exactly as the walk re-reads per
        /// step. A slot that already holds its piece resolves to "none" here
        /// too and never enters the call.
        ///
        /// PARTIAL SUCCESS IS A NORMAL OUTCOME, not something to undo: each
        /// slot that confirmed is marked done and the walk skips it. Either
        /// this lands everything (the common case, and the point of the
        /// exercise) or it leaves the walk strictly less work than it had.
        /// </summary>
        /// <param name="clock">The whole application's budget, already running
        /// when this is called: the fast route's waits are server round trips
        /// like the walk's, and both have to fit inside the client's ceiling
        /// together (see <see cref="WalkBudgetMs"/>).</param>
        /// <param name="issued">Set once a command has actually gone out, so
        /// the caller can tell a partial fast run (which the walk repairs)
        /// from a fast route that never started.</param>
        private static string Bulk(
            int heroId, List<Step> steps, Names names, double slowdown,
            Stopwatch clock, ref bool issued)
        {
            var live = new List<Step>();
            string prep = GameBridgePlugin.OnMainThreadTyped(() =>
            {
                object artData = ArtifactData();
                if (artData == null) return "no active session";
                // EVERY name resolves before a single piece comes off. Phase 1
                // strips the whole build; discovering only at phase 2 that the
                // activate command or its dto is gone would cost a full
                // unequip and a full walk to put it back — a game update must
                // cost the fast route and nothing else.
                string unresolved = UnresolvedBulkType(names);
                if (unresolved != null) return unresolved;
                var slotMaps = new Dictionary<int, Dictionary<int, int>>();
                var ownerOf = BuildMaps(artData, new HashSet<int> { heroId }, slotMaps);
                if (!slotMaps.TryGetValue(heroId, out var mine)) mine = new Dictionary<int, int>();
                foreach (var s in steps)
                {
                    if (s.Error != null || s.Action == "none" || s.Done) continue;
                    mine.TryGetValue(s.Slot, out int worn);
                    if (worn == s.ArtifactId)
                    {
                        s.Displaced = 0;
                        s.Action = "none";
                        s.Done = true;
                        continue;
                    }
                    s.Displaced = worn;
                    ownerOf.TryGetValue(s.ArtifactId, out int owner);
                    s.FromHero = owner == heroId ? 0 : owner;
                    live.Add(s);
                }
                return null;
            });
            if (prep != null) return prep;
            if (live.Count == 0) return null;

            // PHASE 1 — every piece that has to come off, grouped by the
            // champion wearing it. Our own displaced pieces AND the pieces
            // being taken from other champions leave in one call each, so the
            // whole clearing costs one round trip per champion involved
            // rather than one per piece.
            var comingOff = new Dictionary<int, List<int>>();
            foreach (var s in live)
            {
                if (s.Displaced > 0) Group(comingOff, heroId).Add(s.Displaced);
                if (s.FromHero > 0) Group(comingOff, s.FromHero).Add(s.ArtifactId);
            }
            foreach (var pair in comingOff)
            {
                if (clock.ElapsedMilliseconds >= WalkBudgetMs)
                    return "ran out of time before clearing champion " + pair.Key;
                int owner = pair.Key;
                var ids = pair.Value;
                string failed = GameBridgePlugin.OnMainThreadTyped(
                    () => DispatchDeactivateMany(names.DeactivateManyCmd, owner, ids));
                if (failed != null) return "clearing champion " + owner + ": " + failed;
                // Gear has moved: from here on the walk is a REPAIR, and the
                // route says so. A dispatch that never got a command out
                // leaves this false and the run reads as the plain walk it is.
                issued = true;
                if (!AwaitReleased(owner, ids, slowdown))
                    return "champion " + owner + " did not let go of "
                        + ids.Count + " piece(s) in time";
                Settle(slowdown);
            }

            // PHASE 2 — one call, every move a plain activate into a slot the
            // clear above emptied.
            if (clock.ElapsedMilliseconds >= WalkBudgetMs)
                return "ran out of time before the activate";
            string error = GameBridgePlugin.OnMainThreadTyped(
                () => DispatchBulkActivate(heroId, live, names));
            if (error != null) return error;
            issued = true;

            // ONE confirm poll covering every slot — the same asynchrony as
            // the walk's (the local model only shows the new slots once the
            // response lands), and the same off-main-thread sleep, because a
            // loop that stayed on the main thread would block the very Update
            // that applies the change.
            int budget = (int)(ConfirmTimeoutMs * slowdown);
            for (int waited = 0; ; waited += ConfirmPollMs)
            {
                int landed = GameBridgePlugin.OnMainThreadTyped(() =>
                {
                    var mine = SlotMap(ArtifactData(), heroId);
                    int n = 0;
                    foreach (var s in live)
                    {
                        if (!s.Done && mine.TryGetValue(s.Slot, out int now) && now == s.ArtifactId)
                            s.Done = true;
                        if (s.Done) n++;
                    }
                    return n;
                });
                if (landed == live.Count) break;
                if (waited >= budget)
                    return "the game applied " + landed + " of " + live.Count + " slots in time";
                System.Threading.Thread.Sleep(ConfirmPollMs);
            }
            // Confirmation is not settlement (see SettleMs): the walk usually
            // has nothing left to do, but if it does, it must not fire into
            // the client's follow-up bookkeeping.
            Settle(slowdown);
            return null;
        }

        private static List<int> Group(Dictionary<int, List<int>> by, int key)
        {
            if (!by.TryGetValue(key, out var list)) by[key] = list = new List<int>();
            return list;
        }

        /// <summary>
        /// The first of the fast route's command/DTO types the game does not
        /// have, or null when all three resolve. Asked BEFORE anything comes
        /// off: the walk can equip the build whatever a game update renamed,
        /// but only if the bulk route bows out before it has stripped one.
        /// MAIN THREAD, like every other type lookup here.
        /// </summary>
        private static string UnresolvedBulkType(Names names)
        {
            if (GameProbe.FindType(names.DeactivateManyCmd) == null)
                return names.DeactivateManyCmd + " not found";
            if (GameProbe.FindType(names.BulkCmd) == null) return names.BulkCmd + " not found";
            if (GameProbe.FindType(names.BulkDto) == null) return names.BulkDto + " not found";
            return null;
        }

        /// <summary>
        /// Takes SEVERAL pieces off one champion in a single command —
        /// <c>cmd(int heroId, List&lt;int&gt; artifactIds)</c>. A third
        /// constructor shape beside the plain-int commands the walk uses and
        /// the dto the activate takes, so it gets its own binder: the list's
        /// element type comes from the constructor parameter itself.
        /// </summary>
        private static string DispatchDeactivateMany(string cmdTypeName, int heroId, List<int> ids)
        {
            Type cmdType = GameProbe.FindType(cmdTypeName);
            if (cmdType == null) return cmdTypeName + " not found";

            ConstructorInfo ctor = null;
            Type listType = null;
            foreach (var c in cmdType.GetConstructors(BindingFlags.Public | BindingFlags.Instance))
            {
                var ps = c.GetParameters();
                if (ps.Length != 2 || ps[0].ParameterType != typeof(int)) continue;
                if (Reflect.AddMethod(ps[1].ParameterType) == null) continue;
                ctor = c;
                listType = ps[1].ParameterType;
                break;
            }
            if (ctor == null) return cmdTypeName + " has no (int, list) constructor";

            try
            {
                object list = Activator.CreateInstance(listType);
                MethodInfo add = Reflect.AddMethod(listType);
                foreach (int id in ids) add.Invoke(list, new object[] { id });
                object cmd = ctor.Invoke(new[] { (object)heroId, list });
                GameCommands.Run(cmd, cmdType.Name);
            }
            catch (Exception ex) { return ex.GetBaseException().Message; }
            return null;
        }

        /// <summary>
        /// Builds the bulk request — the champion, one move dto per slot, an
        /// empty preset list and the auto-equip flag off — constructs
        /// <c>cmd(dto)</c> and runs it. Same shape as
        /// <see cref="ArtifactSeller"/>'s dispatch, and for the same reason:
        /// this command really does take a DTO, unlike activate/deactivate,
        /// which take plain ints.
        ///
        /// Every move names ONLY the piece going on. The dto's other two
        /// members are the swap form, which is not drivable — see
        /// <see cref="Bulk"/> for what setting them does.
        ///
        /// The per-slot dto's element type is read off the list's own
        /// <c>Add</c> parameter rather than named in the SSOT — the list
        /// already knows what it holds, and a name that can drift is a name
        /// worth not having.
        /// </summary>
        private static string DispatchBulkActivate(int heroId, List<Step> steps, Names names)
        {
            Type dtoType = GameProbe.FindType(names.BulkDto);
            if (dtoType == null) return names.BulkDto + " not found";

            object dto;
            try { dto = Activator.CreateInstance(dtoType); }
            catch (Exception ex) { return "constructing DTO: " + ex.GetBaseException().Message; }

            string error = SetMember(dtoType, dto, names.BulkHeroField, heroId);
            if (error != null) return error;
            // The game's own auto-equip button sets this; a build the user
            // chose is not the game guessing, so it stays off.
            error = SetMember(dtoType, dto, names.BulkAutoEquipField, false);
            if (error != null) return error;

            var moves = dtoType.GetProperty(names.BulkMovesField);
            if (moves == null) return names.BulkMovesField + " property missing";
            MethodInfo add = Reflect.AddMethod(moves.PropertyType);
            if (add == null) return "no Add(1) on " + moves.PropertyType.FullName;
            Type moveType = add.GetParameters()[0].ParameterType;
            try
            {
                object list = Activator.CreateInstance(moves.PropertyType);
                foreach (var step in steps)
                {
                    object move = Activator.CreateInstance(moveType);
                    error = SetMember(moveType, move, names.MoveToField, step.ArtifactId);
                    if (error != null) return error;
                    add.Invoke(list, new[] { move });
                }
                moves.SetValue(dto, list);
            }
            catch (Exception ex)
            {
                return "populating " + names.BulkMovesField + ": " + ex.GetBaseException().Message;
            }

            // WHICH SAVED PRESET the player pressed - the game's own
            // bookkeeping, and none of our business: the app never creates or
            // applies a preset, it just needs the collection non-null so the
            // command cannot dereference it while assembling the request.
            var presets = dtoType.GetProperty(names.BulkPresetIdsField);
            if (presets == null) return names.BulkPresetIdsField + " property missing";
            try { presets.SetValue(dto, Activator.CreateInstance(presets.PropertyType)); }
            catch (Exception ex)
            {
                return "building an empty " + names.BulkPresetIdsField + ": "
                    + ex.GetBaseException().Message;
            }

            Type cmdType = GameProbe.FindType(names.BulkCmd);
            if (cmdType == null) return names.BulkCmd + " not found";

            ConstructorInfo ctor = null;
            foreach (var c in cmdType.GetConstructors(BindingFlags.Public | BindingFlags.Instance))
            {
                var ps = c.GetParameters();
                if (ps.Length == 1 && ps[0].ParameterType == dtoType) { ctor = c; break; }
            }
            if (ctor == null) return names.BulkCmd + "(dto) ctor not found";

            try
            {
                object cmd = ctor.Invoke(new[] { dto });
                GameCommands.Run(cmd, cmdType.Name);
            }
            catch (Exception ex) { return ex.GetBaseException().Message; }
            return null;
        }

        /// <summary>
        /// Writes one plain DTO member (an id, a flag), converting to whatever
        /// the property really is. Every member this equipper sets is a plain
        /// value type — the dto's two NULLABLE members are the swap form,
        /// which is deliberately never set (see <see cref="Bulk"/>), so the
        /// two-flavour nullable dance the generic command binder has to do is
        /// not needed here.
        /// </summary>
        private static string SetMember(Type owner, object target, string member, object value)
        {
            var prop = owner.GetProperty(member);
            if (prop == null) return member + " property missing on " + owner.Name;
            try
            {
                // IL2CPP fields silently no-op on SetValue, but property
                // setters work - set through the property.
                prop.SetValue(target, Convert.ChangeType(value, prop.PropertyType));
            }
            catch (Exception ex)
            {
                return "setting " + member + " on " + owner.Name + ": " + ex.GetBaseException().Message;
            }
            return null;
        }

        /// <summary>Did the piece actually land in the champion's slot?</summary>
        private static bool Confirm(int heroId, Step step, object artData)
        {
            return SlotMap(artData, heroId).TryGetValue(step.Slot, out int now)
                && now == step.ArtifactId;
        }

        /// <summary>
        /// Constructs the command from plain int arguments and runs it through
        /// the game's own lifecycle. Returns an error string, or null.
        ///
        /// These commands take ints directly (unlike sell, which takes a DTO);
        /// their <c>Validate(guard, dto)</c> members are the internal
        /// server-request path, NOT a construction interface. The IntPtr ctor
        /// every il2cpp wrapper carries is skipped by matching on arity AND
        /// int-typed parameters.
        /// </summary>
        private static string Dispatch(string cmdTypeName, params int[] args)
        {
            Type cmdType = GameProbe.FindType(cmdTypeName);
            if (cmdType == null) return cmdTypeName + " not found";

            ConstructorInfo ctor = null;
            foreach (var c in cmdType.GetConstructors(BindingFlags.Public | BindingFlags.Instance))
            {
                var ps = c.GetParameters();
                if (ps.Length != args.Length) continue;
                bool allInts = true;
                foreach (var p in ps)
                    if (p.ParameterType != typeof(int)) { allInts = false; break; }
                if (allInts) { ctor = c; break; }
            }
            if (ctor == null)
                return cmdTypeName + " has no " + args.Length + "-int constructor";

            try
            {
                var boxed = new object[args.Length];
                for (int i = 0; i < args.Length; i++) boxed[i] = args[i];
                object cmd = ctor.Invoke(boxed);
                GameCommands.Run(cmd, cmdType.Name);
            }
            catch (Exception ex) { return ex.GetBaseException().Message; }
            return null;
        }

        /// <summary>
        /// One champion's slot -> artifact id map. Deliberately NOT
        /// <see cref="BuildMaps"/>: this breaks out after the one hero and
        /// never enters the others' inner dicts, and the 100ms polls
        /// (<see cref="Confirm"/>, <see cref="AwaitReleased(int, List{int}, double)"/>)
        /// live on that.
        /// </summary>
        private static Dictionary<int, int> SlotMap(object artData, int heroId)
        {
            var map = new Dictionary<int, int>();
            foreach (var (key, value) in Reflect.DictEntries(Reflect.Get(artData, EquipMapField)))
            {
                if (Reflect.Int(key) != heroId) continue;
                foreach (var (kind, id) in Reflect.DictEntries(Reflect.Get(value, SlotByKindField)))
                {
                    int artId = Reflect.Int(id);
                    if (artId > 0) map[Reflect.Int(kind)] = artId;
                }
                break;
            }
            return map;
        }

        /// <summary>
        /// ONE pass over the equip map yielding both the account-wide owner
        /// map and a slot map per hero in <paramref name="heroes"/> — what a
        /// batch preview needs, without re-walking ~all champions per member.
        /// </summary>
        private static Dictionary<int, int> BuildMaps(
            object artData, HashSet<int> heroes, Dictionary<int, Dictionary<int, int>> slotMaps)
        {
            var ownerOf = new Dictionary<int, int>();
            foreach (var (key, value) in Reflect.DictEntries(Reflect.Get(artData, EquipMapField)))
            {
                int hero = Reflect.Int(key);
                Dictionary<int, int> mine = null;
                if (heroes.Contains(hero))
                {
                    mine = new Dictionary<int, int>();
                    slotMaps[hero] = mine;
                }
                foreach (var (kind, idObj) in Reflect.DictEntries(Reflect.Get(value, SlotByKindField)))
                {
                    int id = Reflect.Int(idObj);
                    if (id <= 0) continue;
                    ownerOf[id] = hero;
                    if (mine != null) mine[Reflect.Int(kind)] = id;
                }
            }
            return ownerOf;
        }

        /// <summary>artifact id -> the hero wearing it (every champion).</summary>
        private static Dictionary<int, int> OwnerMap(object artData)
            => BuildMaps(artData, new HashSet<int>(), new Dictionary<int, Dictionary<int, int>>());

        /// <summary>Ids currently worn by ANY hero — the owner map's keys.
        /// Shared with <see cref="ArtifactSeller"/>, which must refuse to
        /// sell worn gear from the same equip map.</summary>
        internal static HashSet<int> EquippedIds(object artData)
        {
            var set = new HashSet<int>();
            foreach (var kv in OwnerMap(artData)) set.Add(kv.Key);
            return set;
        }

        /// <summary>The positive ids of a comma-separated list, each once; the
        /// list may stand in brackets.</summary>
        internal static List<int> ParseIds(string csv)
        {
            var ids = new List<int>();
            if (string.IsNullOrEmpty(csv)) return ids;
            foreach (var part in csv.Trim().TrimStart('[').TrimEnd(']').Split(','))
                if (int.TryParse(part.Trim(), out int id) && id > 0 && !ids.Contains(id))
                    ids.Add(id);
            return ids;
        }

        /// <summary>
        /// <paramref name="route"/> is how the build was applied (or, on a
        /// preview, how it would be): `bulk` the two-call route, `walk` slot
        /// by slot, `bulk+walk` the two calls plus a repair pass. It is the
        /// answer to "why was that fast/slow", which is otherwise invisible.
        /// </summary>
        private static string Result(List<Step> steps, bool planned, string route)
        {
            var sb = new StringBuilder(512);
            sb.Append("{\"ok\":true,\"planned\":").Append(planned ? "true" : "false")
              .Append(",\"route\":").Append(Json.String(route)).Append(",\"steps\":[");
            AppendSteps(sb, steps);
            sb.Append("]}");
            return sb.ToString();
        }

        private static void AppendSteps(StringBuilder sb, List<Step> steps)
        {
            for (int i = 0; i < steps.Count; i++)
            {
                var s = steps[i];
                if (i > 0) sb.Append(',');
                sb.Append("{\"slot\":").Append(s.Slot)
                  .Append(",\"artifactId\":").Append(s.ArtifactId)
                  .Append(",\"displaced\":").Append(s.Displaced)
                  .Append(",\"fromHero\":").Append(s.FromHero)
                  .Append(",\"action\":").Append(Json.String(s.Action ?? "none"))
                  .Append(",\"done\":").Append(s.Done ? "true" : "false");
                if (s.Error != null) sb.Append(",\"error\":").Append(Json.String(s.Error));
                sb.Append('}');
            }
        }
    }
}

using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using Il2CppInterop.Runtime.InteropTypes;

namespace Ruestmeister.GameBridge
{
    /// <summary>
    /// Generic reach into a dialog's MVVM context — the view-layer counterpart
    /// to the model-graph <c>/inspect</c>. Needed because many dialog contexts
    /// are invisible to managed reflection (the interop proxy reports the base
    /// MonoBehaviour), so button handlers and displayed values are only
    /// reachable through the raw IL2CPP walk in <see cref="Il2CppUi"/>. An
    /// optional <c>path</c> descends nested child contexts / collection rows
    /// (segments are field names; <c>#N</c> indexes a list). Reusable across
    /// every UI flow (arena, clan boss, dungeon).
    /// </summary>
    internal static class ContextTools
    {
        /// <summary>
        /// Dumps the context (or a nested object under <paramref name="path"/>)
        /// of an open dialog: its methods (button handlers) and fields (with a
        /// value hint).
        /// </summary>
        public static string Inspect(string dialog, string contextClass, string path, bool decodeCells, string fields = null)
        {
            IntPtr obj = Resolve(dialog, contextClass, path, out string err);
            if (obj == IntPtr.Zero) return Json.Error(err);
            // A leaf (string/boxed primitive) returns its value; otherwise dump
            // the object's methods + fields. decodeCells opts in to the
            // composite collection-cell decoder (A11).
            return Il2CppUi.ValueOf(obj) ?? Il2CppUi.DumpContext(obj, decodeCells, Only(fields));
        }

        /// <summary>The <c>fields=a,b,c</c> query as the lean-dump filter
        /// (<see cref="Il2CppUi.DumpContext(IntPtr, bool, HashSet{string})"/>);
        /// null — the full dump — when absent.</summary>
        internal static HashSet<string> Only(string fields)
        {
            if (string.IsNullOrEmpty(fields)) return null;
            var set = new HashSet<string>();
            foreach (string f in fields.Split(','))
                if (f.Trim().Length > 0) set.Add(f.Trim());
            return set.Count == 0 ? null : set;
        }

        /// <summary>A missing path in a compact read: an error, without its text.</summary>
        private const string CompactError = "{\"error\":\"-\"}";

        /// <summary>
        /// Dumps SEVERAL paths under one dialog context in a single call — the
        /// <see cref="Inspector.ProbeMany"/> shape, for the view layer.
        ///
        /// WHY THIS EXISTS: every <see cref="Inspect"/> is one HTTP request and
        /// therefore one hop onto Unity's MAIN THREAD, and the battle recorder
        /// composes a snapshot out of ~15-25 of them PER CHAMPION (hero, three
        /// stat blocks, each skill, each kit entry, each active effect). A 5v5
        /// with buffs up is 150-250 interruptions of the thread that renders
        /// the game, every turn — spread by the pump's frame budget across
        /// dozens of frames, which is the in-battle stutter this collapses.
        ///
        /// The dialog context is resolved ONCE for the whole batch rather than
        /// per path, so the saving is the round trips AND the repeated context
        /// lookup.
        ///
        /// Failure is per PATH, never per batch: an unresolvable path yields
        /// its own error object and the rest still return. One missing field
        /// must not cost the caller the whole snapshot — that is what would
        /// turn a cosmetic miss into a lost recording.
        ///
        /// Reads nothing new: the caller passes the same paths it would have
        /// asked for one at a time (safety rule 6 — no NEW dump path is
        /// introduced by batching proven ones).
        /// </summary>
        public static string InspectMany(string dialog, string contextClass, string paths, bool decodeCells, string fields = null)
        {
            if (string.IsNullOrEmpty(paths))
                return Json.Error("paths is required");
            var only = Only(fields);

            // Resolved once for the batch. An empty path segment addresses the
            // context itself, exactly as Inspect(path: null) does.
            IntPtr ctx = Resolve(dialog, contextClass, null, out string err);
            if (ctx == IntPtr.Zero) return Json.Error(err);

            // A `#*` segment stands for EVERY index of the list, array or
            // dictionary before it — expanded here, so a caller that does not
            // yet know a list's length asks for its elements in the same
            // request as the list itself instead of one request later. Each
            // element answers under its concrete path (`a/#3/b`), exactly as
            // if it had been asked for by number; nested wildcards
            // (`#*/Results/#*`) expand depth-first. An unexpandable wildcard
            // answers ONE error under the path as written.
            var wanted = new List<(string Key, string Path, string Error)>();
            foreach (string path in paths.Split(','))
            {
                string trimmed = path.Trim();
                if (trimmed.Length == 0) continue;
                if (trimmed.Contains("#*")) Expand(ctx, trimmed, wanted);
                else wanted.Add((trimmed, trimmed, null));
            }

            var sb = new StringBuilder(1024);
            sb.Append("{\"results\":{");
            bool first = true;
            foreach (var (key, trimmed, expandErr) in wanted)
            {
                if (!first) sb.Append(',');
                first = false;
                sb.Append(Json.String(key)).Append(':');
                // A compact read keeps a missing path as a key (a reader counts
                // a list's elements by key) but not the sentence about it.
                if (expandErr != null)
                {
                    sb.Append(Il2CppUi.Compact ? CompactError : Json.Error(expandErr));
                    continue;
                }
                try
                {
                    // Follow + error-format via the SAME helper Resolve uses,
                    // so a batched path and a single one cannot report the
                    // same failure with different wording.
                    IntPtr target = FollowFrom(ctx, trimmed, out string pathErr);
                    if (target == IntPtr.Zero)
                    {
                        sb.Append(Il2CppUi.Compact ? CompactError : Json.Error(pathErr));
                        continue;
                    }
                    sb.Append(Il2CppUi.ValueOf(target) ?? Il2CppUi.DumpContext(target, decodeCells, only));
                }
                catch (Exception ex)
                {
                    sb.Append(Json.Error(ex.GetBaseException().Message));
                }
            }
            sb.Append("}}");
            return sb.ToString();
        }

        /// <summary>
        /// Invokes a method on an open dialog's context (or a nested object
        /// under <paramref name="path"/>) — e.g. StartBattle, an opponent row's
        /// fight command, or a checkbox's <c>Set(bool)</c>. With
        /// <paramref name="arg"/> present the target is a one-bool-argument
        /// method (`true`/`false`/`1`/`0`); without it, a zero-arg method.
        /// </summary>
        public static string Call(
            string dialog, string contextClass, string path, string method,
            string arg, string argPath, string arg2, string argInts, string argOpt,
            bool probe, string hold = null, string args = null)
        {
            if (string.IsNullOrEmpty(method))
                return Json.Error("method required");

            IntPtr obj = Resolve(dialog, contextClass, path, out string err);
            if (obj == IntPtr.Zero) return Json.Error(err);

            // TYPED argument specs (the /call-held language), bound by
            // PARAMETER TYPE — the only safe way into an overloaded method:
            // the arity forms below take the first same-arity overload, and
            // HeroFilterContext has five one-arg Set()s.
            // probe=1 must never fall through to a real call.
            if (args != null)
                return probe
                    ? Json.Error("probe is not supported with args")
                    : StaticInvoker.CallOnPointer(obj, method, args, hold);

            // An Int32[] argument (comma-separated ints; empty = the empty
            // array), optionally followed by a Nullable<Int32> (argOpt: an int,
            // or "null" for the empty nullable). The dungeon-start shape:
            // StartBattle(Int32[]) / StartBattle(Int32[], Nullable<Int32>).
            if (argInts != null)
                return CallWithIntArray(obj, method, argInts, argOpt, probe, hold);

            // An OBJECT argument, addressed like any other walker path (e.g. a
            // BattleHero for the battle generator's SelectTargetManually) — the
            // int/bool form can only ever pass null for a reference parameter,
            // which the game rejects with "method threw".
            if (!string.IsNullOrEmpty(argPath))
            {
                IntPtr argObj = Resolve(dialog, contextClass, argPath, out string argErr);
                if (argObj == IntPtr.Zero)
                    return Json.Error("argPath: " + argErr);

                // `arg` alongside `argPath` = a two-parameter (int, reference)
                // method, e.g. CreateCmdManually(skillId, targetHero).
                bool twoArgs = !string.IsNullOrEmpty(arg);
                int objArgc = twoArgs ? 2 : 1;
                IntPtr mo = Il2CppUi.FindMethod(Il2CppUi.ClassOf(obj), method, objArgc);
                if (mo == IntPtr.Zero)
                    return Json.Error("no " + objArgc + "-arg method '" + method + "' on the context");
                try
                {
                    if (twoArgs)
                    {
                        if (!int.TryParse(arg, out int first))
                            return Json.Error("arg must be an integer when combined with argPath");
                        Il2CppUi.InvokeIntObject(mo, obj, first, argObj);
                        return "{\"ok\":true,\"called\":" + Json.String(method) + ",\"argKind\":\"int+object\"}";
                    }
                    Il2CppUi.InvokeObject(mo, obj, argObj);
                    return "{\"ok\":true,\"called\":" + Json.String(method) + ",\"argKind\":\"object\"}";
                }
                catch (Exception ex)
                {
                    return Json.Error(ex.GetBaseException().Message);
                }
            }

            // Two INT parameters (e.g. CreateCmdManually(skillId, targetId)).
            if (!string.IsNullOrEmpty(arg2))
            {
                if (!int.TryParse(arg, out int a) || !int.TryParse(arg2, out int b))
                    return Json.Error("arg and arg2 must both be integers");
                IntPtr m2 = Il2CppUi.FindMethod(Il2CppUi.ClassOf(obj), method, 2);
                if (m2 == IntPtr.Zero)
                    return Json.Error("no 2-arg method '" + method + "' on the context");
                try
                {
                    Il2CppUi.InvokeIntInt(m2, obj, a, b);
                    return "{\"ok\":true,\"called\":" + Json.String(method) + ",\"argKind\":\"int+int\"}";
                }
                catch (Exception ex)
                {
                    return Json.Error(ex.GetBaseException().Message);
                }
            }

            int argc = string.IsNullOrEmpty(arg) ? 0 : 1;
            IntPtr m = Il2CppUi.FindMethod(Il2CppUi.ClassOf(obj), method, argc);
            if (m == IntPtr.Zero)
                return Json.Error("no " + argc + "-arg method '" + method + "' on the context");

            try
            {
                if (argc == 0)
                {
                    // Zero-arg calls render their RETURN — that is how a
                    // getter like SelectedHeroIds() reveals the id space a
                    // start method expects, instead of it being guessed.
                    IntPtr r = Il2CppUi.InvokeVoid(m, obj);
                    return "{\"ok\":true,\"called\":" + Json.String(method)
                         + Held.PutReturned(hold, r)
                         + ",\"returned\":" + Il2CppUi.DescribeResult(r) + "}";
                }
                else
                {
                    // "true"/"false" and any integer (skill ids, indices) — a
                    // bool parameter is marshalled as a 4-byte int, so InvokeInt
                    // serves both.
                    string lower = arg.ToLowerInvariant();
                    int value;
                    if (lower == "true") value = 1;
                    else if (lower == "false") value = 0;
                    else if (!int.TryParse(arg, out value))
                        return Json.Error("arg must be an integer or true/false");
                    Il2CppUi.InvokeInt(m, obj, value);
                }
                return "{\"ok\":true,\"called\":" + Json.String(method) + "}";
            }
            catch (Exception ex)
            {
                return Json.Error(ex.GetBaseException().Message);
            }
        }

        /// <summary>
        /// The Int32[] (+ optional Nullable&lt;Int32&gt;) call form. The method is
        /// bound by PARAMETER TYPE, not just arity (safety rule #1: never invoke
        /// a method whose parameter types you haven't read) — the array class
        /// comes from the bound method's own parameter, and the array is rooted
        /// against the il2cpp GC for the duration of the call.
        /// </summary>
        private static string CallWithIntArray(
            IntPtr obj, string method, string argInts, string argOpt, bool probe, string hold)
        {
            var parts = argInts.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
            var values = new int[parts.Length];
            for (int i = 0; i < parts.Length; i++)
                if (!int.TryParse(parts[i], out values[i]))
                    return Json.Error("argInts must be comma-separated integers");

            bool withOpt = argOpt != null;
            int? optValue = null;
            if (withOpt && argOpt.Length != 0 && argOpt != "null")
            {
                if (!int.TryParse(argOpt, out int ov))
                    return Json.Error("argOpt must be an integer or 'null'");
                optValue = ov;
            }

            // il2cpp type names spell generics WITHOUT the CLR backtick:
            // "System.Nullable<System.Int32>" (verified live).
            string[][] shape = withOpt
                ? new[] { new[] { "System.Int32[]" }, new[] { "System.Nullable", "System.Int32" } }
                : new[] { new[] { "System.Int32[]" } };
            IntPtr m = Il2CppUi.FindMethodTyped(Il2CppUi.ClassOf(obj), method, shape);
            if (m == IntPtr.Zero)
                return Json.Error(
                    "no method '" + method + "' with "
                    + (withOpt ? "(Int32[], Nullable<Int32>)" : "(Int32[])")
                    + " parameters on the context");

            var array = Il2CppUi.NewIntArray(values);
            IntPtr arr = array.Pointer;
            if (arr == IntPtr.Zero)
                return Json.Error("array allocation failed");

            try
            {
                // probe=1 stops HERE: the array is built and read back through
                // the walker, but the game method is NOT invoked. That splits
                // "is our marshalling right" from "is this argument
                // semantically valid" — the second question killed the game
                // once already (crash lesson #7), and only the first one is
                // answerable without risking the client.
                if (probe)
                    return "{\"ok\":true,\"probe\":true,\"method\":" + Json.String(method)
                         + ",\"arrayClass\":" + Json.String(Il2CppUi.ClassName(Il2CppUi.ClassOf(arr)))
                         + ",\"paramClass\":" + Json.String(Il2CppUi.ClassName(Il2CppUi.ParamClass(m, 0)))
                         + ",\"built\":" + Il2CppUi.DescribeIntArray(arr)
                         + (withOpt
                            ? ",\"nullableClass\":" + Json.String(Il2CppUi.ClassName(Il2CppUi.ParamClass(m, 1)))
                            : "")
                         + "}";

                if (!withOpt)
                {
                    IntPtr r = Il2CppUi.InvokeSlots(m, obj, new[] { arr });
                    return "{\"ok\":true,\"called\":" + Json.String(method)
                         + ",\"argKind\":\"int[]\",\"count\":" + values.Length
                         + Held.PutReturned(hold, r)
                         + ",\"returned\":" + Il2CppUi.DescribeResult(r) + "}";
                }
                byte[] nullable = Il2CppUi.NullableIntBytes(Il2CppUi.ParamClass(m, 1), optValue, out string layoutErr);
                if (nullable == null)
                    return Json.Error(layoutErr);
                var pin = GCHandle.Alloc(nullable, GCHandleType.Pinned);
                IntPtr res;
                try { res = Il2CppUi.InvokeSlots(m, obj, new[] { arr, pin.AddrOfPinnedObject() }); }
                finally { pin.Free(); }
                return "{\"ok\":true,\"called\":" + Json.String(method)
                     + ",\"argKind\":\"int[]+int?\",\"count\":" + values.Length
                     + Held.PutReturned(hold, res)
                     + ",\"returned\":" + Il2CppUi.DescribeResult(res) + "}";
            }
            catch (Exception ex)
            {
                return Json.Error(ex.GetBaseException().Message);
            }
            // The wrapper is what keeps the il2cpp array rooted — it must
            // outlive the invoke, not be collected mid-call.
            finally { GC.KeepAlive(array); }
        }

        /// <summary>Resolves a walker address, <c>ROOT|PATH</c> (no bar = the
        /// root alone) — the ONE reader of that syntax: a <c>dp:</c> spec and
        /// <c>/held?hold=&amp;at=</c> both take it. Zero with
        /// <paramref name="error"/> set when it does not resolve.</summary>
        internal static IntPtr ResolveAddress(string address, out string error)
        {
            int bar = (address ?? "").IndexOf('|');
            string root = bar < 0 ? address : address.Substring(0, bar);
            string path = bar < 0 ? null : address.Substring(bar + 1);
            IntPtr ptr = Resolve(root, null, path, out error);
            if (ptr == IntPtr.Zero && error == null) error = "path resolved to null";
            return ptr;
        }

        /// <summary>Resolves the dialog context (or a captured/held root), then
        /// follows the optional path. Internal so the typed-spec language
        /// (<c>dp:</c> in <see cref="StaticInvoker"/>) resolves the same way.</summary>
        internal static IntPtr Resolve(string dialog, string contextClass, string path, out string error)
        {
            error = null;
            if (string.IsNullOrEmpty(dialog))
            {
                error = "dialog required";
                return IntPtr.Zero;
            }

            // A captured battle record is a root like any dialog context — the
            // same walk, the same batching (see BattleEvents).
            IntPtr ctx;
            if (BattleEvents.TryResolveRoot(dialog, out ctx, out string rootErr)
                || CallEvents.TryResolveRoot(dialog, out ctx, out rootErr)
                || Held.TryResolveRoot(dialog, out ctx, out rootErr))
            {
                if (ctx == IntPtr.Zero)
                {
                    error = rootErr;
                    return IntPtr.Zero;
                }
            }
            else
            {
                ctx = string.IsNullOrEmpty(contextClass)
                    ? Il2CppUi.AnyDialogContext(dialog, out _)
                    : Il2CppUi.DialogContext(dialog, contextClass);
            }
            if (ctx == IntPtr.Zero)
            {
                error = "dialog not open or no context found";
                return IntPtr.Zero;
            }

            if (string.IsNullOrEmpty(path)) return ctx;

            IntPtr target = FollowFrom(ctx, path, out string pathErr);
            if (target == IntPtr.Zero) error = pathErr;
            return target;
        }

        /// <summary>
        /// Descends <paramref name="path"/> from an already-resolved context,
        /// producing the ONE wording a path failure is reported with. Shared by
        /// <see cref="Resolve"/> (single) and <see cref="InspectMany"/>
        /// (batched) so the two cannot drift: a caller comparing a batched slot
        /// against a single read must see the same message for the same miss.
        /// </summary>
        private static IntPtr FollowFrom(IntPtr ctx, string path, out string error)
        {
            error = null;
            IntPtr target = Il2CppUi.FollowPath(ctx, path, out string pathErr);
            if (target == IntPtr.Zero) error = "path: " + (pathErr ?? "resolved to null");
            return target;
        }

        /// <summary>Wildcard ceiling per list: a torn count must not turn one
        /// request into a million walks.</summary>
        private const int WildcardCap = 4096;

        /// <summary>
        /// Replaces the FIRST <c>#*</c> of <paramref name="path"/> with every
        /// index of the collection before it, recursing while a wildcard is
        /// left. The prefix is resolved from the context with the same walker
        /// the elements will be read with, so a wildcard reaches exactly what
        /// numbered reads would.
        /// </summary>
        private static void Expand(IntPtr ctx, string path, List<(string, string, string)> into)
        {
            int at = path.IndexOf("#*", StringComparison.Ordinal);
            string prefix = path.Substring(0, at).TrimEnd('/');
            string rest = path.Substring(at + 2);
            string err = null;
            IntPtr list = prefix.Length == 0 ? ctx : FollowFrom(ctx, prefix, out err);
            if (list == IntPtr.Zero)
            {
                into.Add((path, path, err ?? "path: resolved to null"));
                return;
            }
            int n = Il2CppUi.CountOf(list, out string countErr);
            if (n < 0)
            {
                into.Add((path, path, "wildcard: " + countErr));
                return;
            }
            if (n > WildcardCap) n = WildcardCap;
            for (int i = 0; i < n; i++)
            {
                string concrete = (prefix.Length == 0 ? "" : prefix + "/") + "#" + i + rest;
                if (concrete.Contains("#*")) Expand(ctx, concrete, into);
                else into.Add((concrete, concrete, null));
            }
        }
    }

    /// <summary>
    /// Objects the bridge HOLDS BY NAME between requests, as walker roots
    /// (<c>dialog=@held:NAME</c>) and as <c>dp:@held:NAME|path</c> spec values.
    /// A held interop wrapper keeps its il2cpp object rooted (the same
    /// mechanism <see cref="BattleEvents"/> relies on), so a value one call
    /// produced — a constructed object, a method's return — is reachable by
    /// the next call instead of being dropped with the response. Written for
    /// the shadow battle processor (a second engine instance replaying the
    /// live record), which must outlive the request that built it.
    ///
    /// A held object is ALSO what the battle-event hook treats as "not the
    /// live fight": <see cref="Holds"/> is asked for every hooked instance,
    /// so a held processor's commands never enter the ring the recorder
    /// reads. Drop a name with <c>/held?drop=NAME</c>; the object is then the
    /// GC's again.
    /// </summary>
    internal static class Held
    {
        public const string Prefix = "@held:";
        private static readonly object Gate = new object();
        private static readonly Dictionary<string, Il2CppObjectBase> Map = new Dictionary<string, Il2CppObjectBase>();

        /// <summary>Holds a managed interop wrapper under a name (replacing any
        /// previous holder of that name). Null error on success.</summary>
        public static string Put(string name, Il2CppObjectBase obj)
        {
            if (string.IsNullOrEmpty(name) || name.Contains('|') || name.Contains('/'))
                return "hold name must be non-empty and contain no '|' or '/'";
            if (obj == null || obj.Pointer == IntPtr.Zero) return "nothing to hold (null)";
            lock (Gate) Map[name] = obj;
            return null;
        }

        /// <summary>The raw-invoke routes' hook: holds a returned native pointer
        /// under <paramref name="name"/> when one was asked for, yielding the
        /// JSON fragment to splice into the response (empty when not asked).
        /// The wrapper is the base interop object — the walker reads the
        /// object's real class off the pointer, and a typed use goes through
        /// the il2cpp-side cast in the spec binder.</summary>
        public static string PutReturned(string name, IntPtr returned)
        {
            if (string.IsNullOrEmpty(name)) return "";
            string err = returned == IntPtr.Zero
                ? "the method returned nothing to hold"
                : Put(name, new Il2CppSystem.Object(returned));
            return HoldFragment(name, err);
        }

        /// <summary>The reflection routes' hook: <see cref="PutReturned"/> for a
        /// managed call's result, kept as the typed wrapper it came back
        /// as.</summary>
        public static string PutResult(string name, object result)
        {
            if (string.IsNullOrEmpty(name)) return "";
            string err = result is Il2CppObjectBase o
                ? Put(name, o)
                : "the method returned nothing to hold";
            return HoldFragment(name, err);
        }

        private static string HoldFragment(string name, string err) => err == null
            ? ",\"held\":" + Json.String(name)
            : ",\"holdError\":" + Json.String(err);

        /// <summary>The wrapper held under <paramref name="name"/>, or null.</summary>
        public static Il2CppObjectBase Get(string name)
        {
            lock (Gate) return Map.TryGetValue(name ?? "", out var o) ? o : null;
        }

        /// <summary>Whether <paramref name="pointer"/> is a held object — asked
        /// by the battle-event hook for each instance it fires on.</summary>
        public static bool Holds(IntPtr pointer)
        {
            if (pointer == IntPtr.Zero) return false;
            lock (Gate)
            {
                foreach (var o in Map.Values)
                    if (o.Pointer == pointer) return true;
            }
            return false;
        }

        /// <summary>A held object as a walker root, for a <c>dialog</c> spelled
        /// <c>@held:NAME</c>. False when the name is not ours; true with
        /// <c>IntPtr.Zero</c> and a reason when it is ours but unknown.</summary>
        public static bool TryResolveRoot(string dialog, out IntPtr root, out string error)
        {
            root = IntPtr.Zero;
            error = null;
            if (dialog == null || !dialog.StartsWith(Prefix, StringComparison.Ordinal)) return false;
            string name = dialog.Substring(Prefix.Length);
            lock (Gate)
            {
                if (Map.TryGetValue(name, out var o))
                {
                    root = o.Pointer;
                    return true;
                }
            }
            error = "nothing held as '" + name + "'";
            return true;
        }

        /// <summary>The endpoint: lists what is held (name and class), and
        /// <c>drop=NAME</c> releases one (<c>drop=*</c> all).</summary>
        /// <param name="hold">With <paramref name="at"/>: keep the object at
        /// that <c>ROOT|PATH</c> (the walker's address, as a <c>dp:</c> spec
        /// takes it) under this name — the way to a list element, whose
        /// generic List the call routes cannot wrap.</param>
        public static string Serve(string drop, string hold = null, string at = null)
        {
            if (!string.IsNullOrEmpty(hold))
            {
                IntPtr ptr = ContextTools.ResolveAddress(at, out string err);
                if (ptr == IntPtr.Zero) return Json.Error(err);
                string putErr = Put(hold, new Il2CppSystem.Object(ptr));
                if (putErr != null) return Json.Error(putErr);
            }
            var sb = new StringBuilder(256);
            lock (Gate)
            {
                if (drop == "*") Map.Clear();
                else if (!string.IsNullOrEmpty(drop)) Map.Remove(drop);
                sb.Append("{\"held\":[");
                bool first = true;
                foreach (var kv in Map)
                {
                    if (!first) sb.Append(',');
                    first = false;
                    string cls;
                    try { cls = Il2CppUi.ClassName(Il2CppUi.ClassOf(kv.Value.Pointer)); }
                    catch { cls = "?"; }
                    sb.Append("{\"name\":").Append(Json.String(kv.Key))
                      .Append(",\"class\":").Append(Json.String(cls)).Append('}');
                }
            }
            sb.Append("]}");
            return sb.ToString();
        }
    }
}

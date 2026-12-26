using System;
using System.Collections.Generic;
using System.Reflection;
using System.Text;
using HarmonyLib;
using Il2CppInterop.Runtime.InteropTypes;

namespace Ruestmeister.GameBridge
{
    /// <summary>
    /// Captures every battle command the engine APPLIES, with the engine's own
    /// results for it — the exact per-hit numbers, effect applications, extra
    /// turns, counterattacks and ally attacks that a snapshot diff can only
    /// guess at.
    ///
    /// HOW. A Harmony postfix on the engine's apply-command method (the type
    /// and method are the caller's — the Rust side reads them from the SSOT —
    /// so this file names no game string). Its argument is the command, its
    /// return value the list of processor results, one per engine phase, each
    /// holding its action results. The postfix stores both wrappers in a
    /// ring; holding an interop wrapper keeps the il2cpp object rooted, so
    /// the record stays readable after the fact.
    ///
    /// READING. A captured record is a WALKER ROOT: <c>/context-inspect</c>
    /// and <c>/context-inspect-many</c> accept <c>dialog=@battle-event:SEQ</c>
    /// (the results) or <c>@battle-event-arg:SEQ</c> (the command) and walk it
    /// exactly as they walk a dialog context (fields, <c>#N</c> list
    /// elements). Nothing new is serialized here — the same proven walker,
    /// the same batching, the same crash guards.
    ///
    /// The postfix runs INSIDE the game's call on the main thread, so it does
    /// the least possible: one list append under a lock, never a walk.
    /// </summary>
    internal static class BattleEvents
    {
        /// <summary>The walker-root prefix a captured RESULT is addressed by
        /// (the hooked call's return value), and the one for its ARGUMENT
        /// (the command it was called with).</summary>
        public const string RootPrefix = "@battle-event:";
        public const string ArgRootPrefix = "@battle-event-arg:";

        private sealed class Event
        {
            public long Seq;
            /// <summary>The hooked method's first argument (the command) and
            /// its return value (the results) — interop wrappers, whose GC
            /// handles are what keep both alive while they sit in the ring.</summary>
            public Il2CppObjectBase Arg;
            public Il2CppObjectBase Result;
            public long UnixMs;
            /// <summary>The engine that applied it. Not every engine is the
            /// fight on screen: the game plays background battles on engines
            /// of their own, through the same hooked door.</summary>
            public IntPtr Engine;
        }

        private static readonly object Gate = new object();
        private static readonly List<Event> Ring = new List<Event>();
        private static long _next = 1;
        private static Harmony _harmony;
        private static string _hooked;
        /// <summary>Why the hook is not installed. Set only by
        /// <see cref="Install"/>, and cleared the moment one succeeds — a
        /// caller reads this as "the capture is not running".</summary>
        private static string _installError;
        /// <summary>The last exception a CAPTURE threw, and how many. A blip
        /// here is not an install failure: the hook is up and the next
        /// command may well land, so it is reported apart from
        /// <see cref="_installError"/> and never latches the capture off.</summary>
        private static string _lastCaptureError;
        private static int _captureErrors;
        /// <summary>Records kept. Each holds every engine phase's state
        /// snapshot for one command, so this is memory the game did not plan
        /// to keep — a fight's worth, not a session's.</summary>
        private static int _cap = 96;
        /// <summary>The engine the last listing's <c>dialog</c>/<c>path</c>
        /// resolved to — kept for the listing after the fight's view is torn
        /// down, when the path no longer resolves but its last command is
        /// still to be read.</summary>
        private static IntPtr _engine;

        /// <summary>
        /// The endpoint: installs the hook on first use (<c>install=1</c>,
        /// with the game's <c>type</c> and <c>method</c>), lists captured
        /// records from <c>from</c> on, or <c>clear=1</c> drops them.
        /// With <c>dialog</c> (and <c>path</c>) naming the fight's engine, the
        /// list holds only THAT engine's records — a background battle's are
        /// left out. Unresolved, the engine last resolved stands; none yet,
        /// every record is listed.
        /// </summary>
        public static string Serve(string install, string type, string method, string from, string clear, string cap,
            string dialog, string path)
        {
            IntPtr only = IntPtr.Zero;
            if (!string.IsNullOrEmpty(dialog))
            {
                IntPtr live = ContextTools.Resolve(dialog, null, path, out _);
                if (live != IntPtr.Zero) _engine = live;
                only = _engine;
            }
            // A lowered cap takes effect NOW, not at the next captured
            // command: trimming only in the postfix left `cap=8` answering
            // with the old 96 records still listed until the fight moved.
            if (int.TryParse(cap ?? "", out int c) && c > 0)
            {
                _cap = c;
                lock (Gate)
                {
                    while (Ring.Count > _cap) Ring.RemoveAt(0);
                }
            }
            if (install == "1") Install(type, method);
            if (clear == "1")
            {
                lock (Gate) Ring.Clear();
            }
            long.TryParse(from ?? "", out long fromSeq);

            var sb = new StringBuilder(512);
            sb.Append("{\"hooked\":").Append(Json.String(_hooked))
              .Append(",\"error\":").Append(Json.String(_installError))
              .Append(",\"captureError\":").Append(Json.String(_lastCaptureError))
              .Append(",\"captureErrors\":").Append(_captureErrors)
              .Append(",\"cap\":").Append(_cap)
              .Append(",\"next\":").Append(_next)
              .Append(",\"events\":[");
            lock (Gate)
            {
                bool first = true;
                foreach (var e in Ring)
                {
                    if (e.Seq < fromSeq) continue;
                    if (only != IntPtr.Zero && e.Engine != only) continue;
                    if (!first) sb.Append(',');
                    first = false;
                    sb.Append("{\"seq\":").Append(e.Seq).Append(",\"unixMs\":").Append(e.UnixMs).Append('}');
                }
            }
            sb.Append("]}");
            return sb.ToString();
        }

        private static void Install(string typeName, string methodName)
        {
            if (string.IsNullOrEmpty(typeName) || string.IsNullOrEmpty(methodName))
            {
                _installError = "install needs type and method";
                return;
            }
            if (_hooked != null)
            {
                // Already hooked, and Harmony cannot swap the patch out from
                // under a running game. Asking for a DIFFERENT method says
                // the game surface moved — answering "hooked: <the old one>"
                // with no error would read as though the new spelling took.
                string want = typeName + "." + methodName;
                _installError = _hooked == want
                    ? null
                    : "already hooked to " + _hooked + "; restart the game to hook " + want;
                return;
            }
            try
            {
                Type t = AccessTools.TypeByName(typeName)
                    ?? throw new ArgumentException("type not found: " + typeName);
                MethodInfo m = AccessTools.Method(t, methodName)
                    ?? throw new ArgumentException("method not found: " + typeName + "." + methodName);
                _harmony ??= new Harmony(GameBridgePlugin.PluginId + ".battle-events");
                var postfix = new HarmonyMethod(typeof(BattleEvents).GetMethod(
                    nameof(Postfix), BindingFlags.Static | BindingFlags.NonPublic));
                _harmony.Patch(m, postfix: postfix);
                _hooked = typeName + "." + methodName;
                _installError = null;
                GameBridgePlugin.Trace.LogInfo("battle-events: hooked " + _hooked);
            }
            catch (Exception ex)
            {
                _installError = ex.GetBaseException().Message;
                GameBridgePlugin.Trace.LogWarning("battle-events: install failed: " + ex);
            }
        }

        /// <summary>The hook. Runs inside the game's own call: append and leave.
        /// The hooked method must take an object first and RETURN one — the
        /// engine's ApplyCommand(BattleCommand) → List&lt;ProcessorResult&gt; is
        /// the shape this was built for.</summary>
        private static void Postfix(Il2CppObjectBase __instance, Il2CppObjectBase __0, Il2CppObjectBase __result)
        {
            try
            {
                if (__result == null) return;
                // A HELD instance is a shadow processor (Held): its commands
                // are replays and candidates, never moves of the live fight,
                // and the recorder reads this ring as the live fight.
                if (__instance != null && Held.Holds(__instance.Pointer)) return;
                lock (Gate)
                {
                    Ring.Add(new Event
                    {
                        Seq = _next++,
                        Arg = __0,
                        Result = __result,
                        UnixMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
                        Engine = __instance?.Pointer ?? IntPtr.Zero,
                    });
                    while (Ring.Count > _cap) Ring.RemoveAt(0);
                }
            }
            catch (Exception ex)
            {
                // One command that would not capture. The hook is still up
                // and the next may well land, so this is counted and
                // reported, never latched into "the capture failed".
                _lastCaptureError = ex.Message;
                _captureErrors++;
            }
        }

        /// <summary>
        /// A captured record as a walker root, for a <c>dialog</c> spelled
        /// <c>@battle-event:SEQ</c>. False when the name is not ours at all;
        /// true with <c>IntPtr.Zero</c> and a reason when it is ours but gone.
        /// </summary>
        public static bool TryResolveRoot(string dialog, out IntPtr root, out string error)
        {
            root = IntPtr.Zero;
            error = null;
            if (dialog == null) return false;
            bool arg = dialog.StartsWith(ArgRootPrefix, StringComparison.Ordinal);
            if (!arg && !dialog.StartsWith(RootPrefix, StringComparison.Ordinal)) return false;
            string rest = dialog.Substring(arg ? ArgRootPrefix.Length : RootPrefix.Length);
            if (!long.TryParse(rest, out long seq))
            {
                error = "bad event seq";
                return true;
            }
            lock (Gate)
            {
                foreach (var e in Ring)
                {
                    if (e.Seq != seq) continue;
                    var held = arg ? e.Arg : e.Result;
                    if (held == null)
                    {
                        error = "event " + seq + " has no " + (arg ? "argument" : "result");
                        return true;
                    }
                    root = held.Pointer;
                    return true;
                }
            }
            error = "event " + seq + " is no longer held";
            return true;
        }
    }
}

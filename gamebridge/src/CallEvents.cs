using System;
using System.Collections.Generic;
using System.Reflection;
using System.Text;
using HarmonyLib;
using Il2CppInterop.Runtime.InteropTypes;

namespace Ruestmeister.GameBridge
{
    /// <summary>
    /// Records calls of game methods the CALLER names — a generic sibling of
    /// <see cref="BattleEvents"/> for methods that return nothing and take
    /// their data as arguments (a command's <c>Edit(guard, request,
    /// response)</c>, applied when the server's answer lands). The Summons
    /// page hooks the game's summon commands with it, so a summon is SEEN —
    /// which shard, which champions — instead of guessed from counts.
    ///
    /// HOW. <c>install=1&amp;hooks=Type:Method,Type:Method</c> puts a Harmony
    /// postfix on each (the names are the caller's, from the SSOT — this file
    /// names no game string). The postfix keeps the call's object arguments
    /// (from the second on: the first of an <c>Edit</c> is the edit guard)
    /// in a small ring; holding an interop wrapper keeps the il2cpp object
    /// rooted, so a record stays readable after the call.
    ///
    /// READING. A record's argument is a WALKER ROOT: the inspect routes take
    /// <c>dialog=@call-event:SEQ:N</c> (N = the argument's index in the call,
    /// 1 or 2) and walk it like a dialog context. The listing itself is a
    /// lock and a loop — it is served OFF the main thread, so asking for new
    /// records every few seconds costs the game nothing.
    /// </summary>
    internal static class CallEvents
    {
        /// <summary>Spelled once for the plugin and the app (<c>shared/app-consts.json</c>).</summary>
        public const string RootPrefix = AppConsts.CALL_EVENT_ROOT_PREFIX;

        private sealed class Event
        {
            public long Seq;
            public string Hook;
            public long UnixMs;
            /// <summary>Argument index → its wrapper (rooting the object).</summary>
            public Dictionary<int, Il2CppObjectBase> Args;
        }

        private static readonly object Gate = new object();
        private static readonly List<Event> Ring = new List<Event>();
        private const int Cap = 32;
        private static long _next = 1;
        private static Harmony _harmony;
        /// <summary>Hooked method → its name as the caller spelled it.</summary>
        private static readonly Dictionary<MethodBase, string> HookOf = new Dictionary<MethodBase, string>();
        /// <summary>Why a hook asked for is not in, by its name.</summary>
        private static readonly Dictionary<string, string> InstallErrors = new Dictionary<string, string>();
        private static string _lastCaptureError;
        private static int _captureErrors;

        /// <summary>Installs the hooks named (main thread). Each is
        /// <c>Type:Method</c>; one already in is left as it is.</summary>
        public static string Install(string hooks)
        {
            foreach (string raw in (hooks ?? "").Split(','))
            {
                string hook = raw.Trim();
                if (hook.Length == 0) continue;
                lock (Gate)
                {
                    if (HookOf.ContainsValue(hook)) continue;
                }
                int colon = hook.LastIndexOf(':');
                if (colon <= 0 || colon == hook.Length - 1)
                {
                    // The listing reads the errors off the main thread: every
                    // write is under the same lock.
                    lock (Gate) InstallErrors[hook] = "expected Type:Method";
                    continue;
                }
                string typeName = hook.Substring(0, colon);
                string methodName = hook.Substring(colon + 1);
                try
                {
                    Type t = AccessTools.TypeByName(typeName)
                        ?? throw new ArgumentException("type not found: " + typeName);
                    // An Edit can be overloaded (FreeSummonCmd has one with
                    // and one without the response): the one taking the most
                    // arguments, 2 or 3, is the one that carries the data.
                    MethodInfo m = null;
                    foreach (var cand in AccessTools.GetDeclaredMethods(t))
                    {
                        if (cand.Name != methodName || cand.IsStatic) continue;
                        int k = cand.GetParameters().Length;
                        if (k < 2 || k > 3) continue;
                        if (m == null || k > m.GetParameters().Length) m = cand;
                    }
                    if (m == null) throw new ArgumentException("method not found: " + hook);
                    int n = m.GetParameters().Length;
                    string postfix = n switch
                    {
                        2 => nameof(Postfix2),
                        3 => nameof(Postfix3),
                        _ => throw new ArgumentException(hook + " takes " + n + " arguments, not 2 or 3"),
                    };
                    _harmony ??= new Harmony(GameBridgePlugin.PluginId + ".call-events");
                    _harmony.Patch(m, postfix: new HarmonyMethod(typeof(CallEvents).GetMethod(
                        postfix, BindingFlags.Static | BindingFlags.NonPublic)));
                    lock (Gate)
                    {
                        HookOf[m] = hook;
                        InstallErrors.Remove(hook);
                    }
                    GameBridgePlugin.Trace.LogInfo("call-events: hooked " + hook);
                }
                catch (Exception ex)
                {
                    lock (Gate) InstallErrors[hook] = ex.GetBaseException().Message;
                    GameBridgePlugin.Trace.LogWarning("call-events: install failed: " + ex);
                }
            }
            return List(null);
        }

        /// <summary>The records from <c>from</c> on, and which hooks are in.
        /// Off the main thread: it touches no game object.</summary>
        public static string List(string from)
        {
            long.TryParse(from ?? "", out long fromSeq);
            var sb = new StringBuilder(256);
            lock (Gate)
            {
                sb.Append("{\"hooked\":[");
                bool first = true;
                foreach (var h in HookOf.Values)
                {
                    if (!first) sb.Append(',');
                    first = false;
                    sb.Append(Json.String(h));
                }
                sb.Append("],\"errors\":{");
                first = true;
                foreach (var kv in InstallErrors)
                {
                    if (!first) sb.Append(',');
                    first = false;
                    sb.Append(Json.String(kv.Key)).Append(':').Append(Json.String(kv.Value));
                }
                sb.Append("},\"captureError\":").Append(Json.String(_lastCaptureError))
                  .Append(",\"captureErrors\":").Append(_captureErrors)
                  .Append(",\"next\":").Append(_next)
                  .Append(",\"events\":[");
                first = true;
                foreach (var e in Ring)
                {
                    if (e.Seq < fromSeq) continue;
                    if (!first) sb.Append(',');
                    first = false;
                    sb.Append("{\"seq\":").Append(e.Seq)
                      .Append(",\"hook\":").Append(Json.String(e.Hook))
                      .Append(",\"unixMs\":").Append(e.UnixMs).Append('}');
                }
            }
            sb.Append("]}");
            return sb.ToString();
        }

        // The hooks. They run inside the game's own call: append and leave.
        private static void Postfix2(MethodBase __originalMethod, Il2CppObjectBase __1) =>
            Capture(__originalMethod, __1, null);

        private static void Postfix3(MethodBase __originalMethod, Il2CppObjectBase __1, Il2CppObjectBase __2) =>
            Capture(__originalMethod, __1, __2);

        private static void Capture(MethodBase method, Il2CppObjectBase a1, Il2CppObjectBase a2)
        {
            try
            {
                lock (Gate)
                {
                    if (!HookOf.TryGetValue(method, out string hook)) hook = method?.Name;
                    var args = new Dictionary<int, Il2CppObjectBase>();
                    if (a1 != null) args[1] = a1;
                    if (a2 != null) args[2] = a2;
                    Ring.Add(new Event
                    {
                        Seq = _next++,
                        Hook = hook,
                        UnixMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
                        Args = args,
                    });
                    while (Ring.Count > Cap) Ring.RemoveAt(0);
                }
            }
            catch (Exception ex)
            {
                // One call that would not capture; the hook stays up.
                lock (Gate)
                {
                    _lastCaptureError = ex.Message;
                    _captureErrors++;
                }
            }
        }

        /// <summary>
        /// A record's argument as a walker root, for a <c>dialog</c> spelled
        /// <c>@call-event:SEQ:N</c>. False when the name is not ours at all;
        /// true with <c>IntPtr.Zero</c> and a reason when it is ours but gone.
        /// </summary>
        public static bool TryResolveRoot(string dialog, out IntPtr root, out string error)
        {
            root = IntPtr.Zero;
            error = null;
            if (dialog == null || !dialog.StartsWith(RootPrefix, StringComparison.Ordinal)) return false;
            string[] parts = dialog.Substring(RootPrefix.Length).Split(':');
            if (parts.Length != 2 || !long.TryParse(parts[0], out long seq) || !int.TryParse(parts[1], out int arg))
            {
                error = "expected " + RootPrefix + "SEQ:N";
                return true;
            }
            lock (Gate)
            {
                foreach (var e in Ring)
                {
                    if (e.Seq != seq) continue;
                    if (!e.Args.TryGetValue(arg, out var held) || held == null)
                    {
                        error = "event " + seq + " has no argument " + arg;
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

using System;
using System.Reflection;

namespace Ruestmeister.GameBridge
{
    /// <summary>
    /// Dispatches the game's own command objects (its client→server action
    /// layer). Every in-game action ultimately runs such a command, so this is
    /// the cleanest way to trigger collections, refreshes, etc. — no UI involved.
    /// </summary>
    internal static class GameCommands
    {
        /// <summary>
        /// The bridge's argument spelling for an EMPTY nullable — "this
        /// <c>Nullable&lt;T&gt;</c> parameter carries no value". Part of the
        /// bridge's own argument grammar, not a game string, and the Rust side
        /// spells it once as <c>gamelink::EMPTY_NULLABLE</c>.
        /// </summary>
        private const string EmptyNullable = "n:";

        /// <summary>
        /// Constructs the command type by full name and runs it through the
        /// game's own lifecycle.
        ///
        /// Zero-argument commands use managed construction. Commands that
        /// take parameters are only ever built with REAL argument values
        /// (comma-separated in <paramref name="argsCsv"/>) — constructing a
        /// parameterized command with defaults crashes the game; never allow
        /// that path. With <paramref name="native"/>, construction happens
        /// through raw IL2CPP calls: some commands come out broken from
        /// managed reflection (native side uninitialized, execution is a
        /// silent no-op).
        /// </summary>
        public static string Dispatch(string typeName, string argsCsv, bool native)
        {
            if (string.IsNullOrEmpty(typeName))
                throw new ArgumentException("missing command type name");

            var type = GameProbe.FindType(typeName);
            if (type == null)
                throw new ArgumentException("command type not found: " + typeName);

            string[] rawArgs = string.IsNullOrEmpty(argsCsv)
                ? Array.Empty<string>()
                : argsCsv.Split(',');

            GameBridgePlugin.Trace.LogInfo(
                "dispatching game command " + typeName +
                (rawArgs.Length > 0 ? "(" + argsCsv + ")" : "") +
                (native ? " [native]" : ""));

            if (native)
            {
                var ints = new int[rawArgs.Length];
                for (int i = 0; i < rawArgs.Length; i++)
                    ints[i] = int.Parse(rawArgs[i].Trim());
                Il2CppNative.ConstructAndExecute(type, ints);
                return type.Name;
            }

            object command = rawArgs.Length == 0
                ? ConstructZeroArg(type, typeName)
                : ConstructWithArgs(type, typeName, rawArgs);
            Run(command, typeName);
            return type.Name;
        }

        /// <summary>
        /// Dispatches a command whose constructor arguments are TYPED specs
        /// rather than comma-split scalars, then runs it through the game's own
        /// lifecycle exactly as <see cref="Dispatch"/> does.
        ///
        /// This exists for the battle commands: every <c>Create*BattleCmd</c>
        /// carries its whole request in ctor arguments including the squad as
        /// an <c>Int32[]</c>, which the scalar path cannot express — so they
        /// were undispatchable until the spec language grew <c>ints:</c>.
        /// </summary>
        internal static string DispatchTyped(string typeName, string specs)
        {
            if (string.IsNullOrEmpty(typeName))
                throw new ArgumentException("missing command type name");

            var type = GameProbe.FindType(typeName)
                ?? throw new ArgumentException("command type not found: " + typeName);

            GameBridgePlugin.Trace.LogInfo(
                "dispatching game command " + typeName + "(" + specs + ") [typed]");

            object command = StaticInvoker.ConstructWithSpecs(type, specs);
            Run(command, typeName);
            return type.Name;
        }

        /// <summary>
        /// Runs an already-constructed command through the game's lifecycle,
        /// wiring async-error logging first. Shared by the command dispatcher
        /// and callers that build a command with a complex argument (e.g. a DTO)
        /// the generic arg path can't express.
        /// </summary>
        internal static void Run(object command, string label)
        {
            WireErrorLogging(command, label);
            Execute(command);
        }

        private static object ConstructZeroArg(Type type, string typeName)
        {
            var ctor = type.GetConstructor(Type.EmptyTypes)
                ?? throw new ArgumentException(
                    "no zero-arg constructor on " + typeName + " (command needs parameters)");
            return ctor.Invoke(null);
        }

        /// <summary>
        /// Finds a constructor matching the argument count and converts each
        /// value to the parameter's type (int/bool/string/Nullable&lt;T&gt;).
        ///
        /// A nullable parameter takes the literal <c>n:</c> (or an empty
        /// argument) for "no value" and a plain number for a present one. This
        /// is what lets CheckroomArtifactCmd(int?, int?) — stage a piece /
        /// unstage a piece — be driven from the generic /command path.
        ///
        /// TWO flavours of nullable reach this method and they bind
        /// differently, which is not visible from a type's SHORT name (both
        /// print <c>Nullable`1</c>):
        /// <list type="bullet">
        /// <item>managed <see cref="Nullable{T}"/> — reflection wants a boxed
        /// T or a plain null;</item>
        /// <item>interop <c>Il2CppSystem.Nullable&lt;T&gt;</c> — a real object
        /// that must be CONSTRUCTED (no-arg ctor = empty, one-arg = valued);
        /// passing null builds the wrong thing.</item>
        /// </list>
        /// Assuming the managed one cost a failed live dispatch;
        /// <c>/probe-type</c> now emits <c>paramTypes</c> (full
        /// names) so the flavour can be READ instead of guessed. Neither needs
        /// the raw byte-layout marshalling <see cref="Il2CppUi.NullableIntBytes"/>
        /// does for direct method invokes — that is for calling a method, not
        /// for constructing an object.
        /// </summary>
        private static object ConstructWithArgs(Type type, string typeName, string[] rawArgs)
        {
            // Enumerate and arity-filter ONCE: the binding loop and the
            // diagnostic below must agree on which constructors were tried, or
            // the error names shapes the binder never actually considered.
            var candidates = new System.Collections.Generic.List<ConstructorInfo>();
            foreach (var c in type.GetConstructors(BindingFlags.Public | BindingFlags.Instance))
                if (c.GetParameters().Length == rawArgs.Length) candidates.Add(c);

            foreach (var ctor in candidates)
            {
                var parameters = ctor.GetParameters();
                var converted = new object[rawArgs.Length];
                bool ok = true;
                for (int i = 0; i < rawArgs.Length && ok; i++)
                {
                    string raw = rawArgs[i].Trim();
                    var target = parameters[i].ParameterType;
                    bool empty = raw.Length == 0 || raw == EmptyNullable;
                    try
                    {
                        // A nullable comes in TWO flavours here and they bind
                        // differently. The managed one (System.Nullable<T>)
                        // takes a boxed T or a plain null. The INTEROP one
                        // (Il2CppSystem.Nullable<T>) is a real object that has
                        // to be constructed — its no-arg ctor is the empty
                        // value and its one-arg ctor carries the value — and
                        // passing null for it silently builds the wrong thing.
                        var underlying = Nullable.GetUnderlyingType(target);
                        if (underlying != null)
                        {
                            converted[i] = empty ? null : Convert.ChangeType(raw, underlying);
                        }
                        else if (IsIl2CppNullable(target, out var il2cppValueType))
                        {
                            converted[i] = empty
                                ? Activator.CreateInstance(target)
                                : Activator.CreateInstance(
                                    target, Convert.ChangeType(raw, il2cppValueType));
                        }
                        else
                        {
                            converted[i] =
                                target == typeof(bool) ? bool.Parse(raw) :
                                target == typeof(string) ? (object)raw :
                                Convert.ChangeType(raw, target);
                        }
                    }
                    catch { ok = false; }
                }
                if (ok) return ctor.Invoke(converted);
            }
            // Name the SHAPES that were rejected, not just the fact of it. The
            // bare message sent a live session hunting the wrong flavour of
            // Nullable; the parameter types are the one thing that
            // answers "what should the caller have sent?".
            var shapes = new System.Text.StringBuilder();
            foreach (var ctor in candidates)
            {
                var ps = ctor.GetParameters();
                if (shapes.Length > 0) shapes.Append(" | ");
                for (int i = 0; i < ps.Length; i++)
                {
                    if (i > 0) shapes.Append(", ");
                    shapes.Append(ps[i].ParameterType.FullName ?? ps[i].ParameterType.Name);
                }
            }
            throw new ArgumentException(
                "no " + rawArgs.Length + "-arg constructor on " + typeName
                + " accepts the given values (" + string.Join(", ", rawArgs) + "); same-arity shapes: "
                + (shapes.Length > 0 ? shapes.ToString() : "none"));
        }

        /// <summary>
        /// Whether <paramref name="type"/> is the INTEROP nullable
        /// (<c>Il2CppSystem.Nullable&lt;T&gt;</c>) rather than the managed one,
        /// yielding its value type.
        ///
        /// Matched structurally — by generic arity and the <c>value</c> field —
        /// rather than by namespace string, so the check survives an interop
        /// regeneration that moves the type. The managed
        /// <see cref="Nullable{T}"/> is excluded by the caller before this runs.
        /// </summary>
        internal static bool IsIl2CppNullable(Type type, out Type valueType)
        {
            valueType = null;
            if (!type.IsGenericType) return false;
            var args = type.GetGenericArguments();
            if (args.Length != 1) return false;
            if (!type.Name.StartsWith("Nullable", StringComparison.Ordinal)) return false;
            // The interop wrapper carries the payload as a real field; a type
            // merely NAMED Nullable without one is not this shape.
            if (type.GetField("value", BindingFlags.Public | BindingFlags.Instance) == null
                && type.GetProperty("value", BindingFlags.Public | BindingFlags.Instance) == null)
                return false;
            valueType = args[0];
            return true;
        }

        /// <summary>
        /// Server rejections surface asynchronously via the command's IfError
        /// callback; hook it so they at least land in the log.
        /// </summary>
        private static void WireErrorLogging(object command, string typeName)
        {
            try
            {
                var ifError = command.GetType().GetMethod("IfError",
                    BindingFlags.Instance | BindingFlags.Public | BindingFlags.FlattenHierarchy,
                    null, new[] { typeof(Action) }, null);
                ifError?.Invoke(command, new object[]
                {
                    (Action)(() => GameBridgePlugin.Trace.LogWarning("server rejected " + typeName)),
                });
            }
            catch { /* logging hook is best-effort */ }
        }

        /// <summary>
        /// Runs the command. A zero-arg <c>Execute()</c> drives the full
        /// lifecycle (validate → server → apply) and is the reliable path;
        /// some commands lack it and only work enqueued on the game's
        /// command queue, so that is the fallback.
        /// </summary>
        private static void Execute(object command)
        {
            for (var t = command.GetType(); t != null; t = t.BaseType)
            {
                foreach (var m in t.GetMethods(
                             BindingFlags.Instance | BindingFlags.Public |
                             BindingFlags.NonPublic | BindingFlags.DeclaredOnly))
                {
                    if (m.Name == "Execute" && m.GetParameters().Length == 0)
                    {
                        m.Invoke(command, null);
                        return;
                    }
                }
            }

            object appModel = GameProbe.AppModel()
                ?? throw new InvalidOperationException("game model not ready");
            object queue = appModel.GetType().GetProperty("CmdQueue")?.GetValue(appModel)
                ?? throw new InvalidOperationException("command queue unavailable");
            var enqueue = queue.GetType().GetMethod("Enqueue")
                ?? throw new InvalidOperationException("command queue has no Enqueue");
            enqueue.Invoke(queue, new[] { command });
        }
    }
}

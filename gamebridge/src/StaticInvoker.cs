using System;
using System.Reflection;
using System.Text;

namespace Ruestmeister.GameBridge
{
    /// <summary>
    /// Invokes a static method on a game type by full name — a generic gateway
    /// primitive. Navigation, for one, lives on the static <c>Open*</c> methods
    /// of the transition view-model; the type/method/args all come from the
    /// caller (sourced from the SSOT on the Rust side), so no game names live
    /// here. Two calling forms:
    /// <list type="bullet">
    /// <item><c>arg</c> — the original zero-arg / one-int(or enum) form.</item>
    /// <item><c>args</c> — semicolon-separated TYPED argument specs, one per
    /// parameter, for multi-arg statics like the game's own stat calculators
    /// (BACKLOG A10): <c>i:12</c> int/enum · <c>l:9</c> long · <c>b:true</c>
    /// bool · <c>f:1.5</c> float/double · <c>s:text</c> string · <c>n:</c>
    /// null · <c>ints:101,102,103</c> an <c>Int32[]</c> (bare <c>ints:</c> is
    /// the EMPTY array, which is a real argument — use <c>n:</c> for none):
    /// the squad shape every Create*BattleCmd takes, and the reason a battle
    /// command was unconstructible before it existed · <c>p:Heroes.HeroData.HeroById.#123</c> the OBJECT at a
    /// session-rooted model path · <c>ap:StaticData.HeroData</c> the object at
    /// an app-model-rooted path (both use the managed walker's dot + #N path
    /// language) · <c>dp:[DV] SomeDialog|field/#3/Field</c> the object at a
    /// DIALOG-CONTEXT path — the raw-walker's <c>/context-inspect</c> address
    /// language, root and path split at the first <c>|</c>, so a live
    /// view-layer object (a battle's Setup, a held root's member via
    /// <c>dp:@held:NAME|path</c>) can be a constructor or method argument; it
    /// is bound by the il2cpp class system (<see cref="TryInteropCast"/>), so
    /// a wrong object is a bind error, not a crash · <c>c:Full.Type.Method(spec;spec).Optional.Path</c> a NESTED
    /// static call whose return value becomes the argument — the setup
    /// factories the stat calculators need (e.g. BuildingSetup.FromVillageData)
    /// are only reachable this way; the optional dotted suffix walks INTO the
    /// result (e.g. <c>.Values</c> on a returned dictionary) ·
    /// <c>map:Full.Type.Method(collectionSpec)</c> applies a one-arg static to
    /// every element of a collection and yields a typed il2cpp
    /// <c>List&lt;ReturnType&gt;</c> — the game maps meta records to battle
    /// setups (Artifact → ArtifactSetup.FromArtifact) inline at its call
    /// sites, so list-typed calculator arguments are only buildable this way.
    /// With TWO inner specs, <c>map:Full.Type.Method(fixedSpec;collectionSpec)</c>
    /// binds a two-parameter static instead: fixed first argument, mapped
    /// element second (the game's by-id accessors over an id list) ·
    /// <c>new:Full.Type(spec;spec)</c> CONSTRUCTS the argument, with an
    /// optional <c>{name=spec;name=spec}</c> suffix that ASSIGNS to it
    /// afterwards — the game's nested state objects take their subject on
    /// writable properties, not in a ctor.
    /// <c>use:Full.Type(spec;spec)</c> is <c>new:</c> for ONE call: the
    /// object's <c>Dispose</c> runs when the call returns. A game guard MUST
    /// go this way — its ctor takes the user lock, and a <c>new:</c> one
    /// never gave it back (battle-engine.md safety rule 11).
    /// Specs split on <c>;</c> only at parenthesis and brace depth 0, so
    /// nesting composes.</item>
    /// </list>
    /// The return value is rendered into the response: scalars inline, the
    /// game's Fixed as its raw i64 (divide by the SSOT fixedScale), other
    /// objects as one flat level of scalar/Fixed members.
    /// </summary>
    internal static class StaticInvoker
    {
        private const BindingFlags Flags = BindingFlags.Public | BindingFlags.NonPublic
                                           | BindingFlags.Static | BindingFlags.FlattenHierarchy;

        /// <param name="hold">Optional name the call's RETURN is kept under
        /// (<c>Held</c>), for a later call to take as <c>dp:@held:NAME|</c> —
        /// a serializer's bytes, say.</param>
        public static string Call(string typeName, string method, string arg, string argSpecs,
            string hold = null)
        {
            if (string.IsNullOrEmpty(typeName) || string.IsNullOrEmpty(method))
                return Json.Error("type and method required");

            var type = GameProbe.FindType(typeName);
            if (type == null)
                return Json.Error(typeName + " not found");

            return string.IsNullOrEmpty(argSpecs)
                ? LegacyCall(type, method, arg, hold)
                : TypedCall(type, method, argSpecs, hold);
        }

        /// <summary>
        /// Constructs a zero-arg type and calls an INSTANCE method on it, with
        /// the same typed argument specs as <see cref="Call"/>. The game's
        /// navigation lives on such types — one small class per destination
        /// (`…Quests.Transitions.AllianceHydraTransition`) carrying both the
        /// action and its gating predicates (`CouldOpen`, `LockedByLevel`,
        /// `RequiredLevel`) — and none of it is reachable through a static call
        /// or a UI context. `p:` with an EMPTY path yields the session root,
        /// which is what the guard parameters want.
        /// </summary>
        /// <param name="setSpecs">
        /// Optional <c>name=spec</c> pairs, <c>;</c>-separated, ASSIGNED to the
        /// fresh instance BETWEEN construction and the call. Some transitions
        /// carry their subject on a property rather than in the action's
        /// arguments — <c>DungeonRegionTransition._stage</c> is the case this
        /// exists for — so without this they construct empty and navigate
        /// nowhere. Specs are the same typed language as arguments, so a live
        /// object goes in as itself:
        /// <code>
        /// set=_stage=ap:StaticData.StageData.StagesById.2199001
        /// </code>
        /// </param>
        /// <param name="ctorSpecs">
        /// Optional <c>;</c>-separated typed specs for the CONSTRUCTOR, in the
        /// same language as <paramref name="argSpecs"/>. Without it the type
        /// must have a parameterless ctor, which the transitions do and the
        /// game's COMMANDS do not: a command carries its whole request in ctor
        /// arguments (<c>CreatePveBattleCmd(stageId, heroIds[], sourceId, …)</c>),
        /// so it was unreachable here until this existed.
        /// </param>
        /// <param name="hold">Optional name the constructed instance is kept
        /// under (<see cref="Held"/>) for later <c>/call-held</c> and
        /// <c>@held:</c> reads. With it, <paramref name="method"/> may be
        /// empty: construct and hold, call nothing.</param>
        /// <param name="holdResult">Optional name the call's RETURN is kept
        /// under, when it is an il2cpp object.</param>
        public static string CallOnNew(string typeName, string method, string argSpecs,
            string setSpecs = null, string ctorSpecs = null, string hold = null, string holdResult = null)
        {
            if (string.IsNullOrEmpty(typeName) || (string.IsNullOrEmpty(method) && string.IsNullOrEmpty(hold)))
                return Json.Error("type and method required");

            var type = GameProbe.FindType(typeName);
            if (type == null)
                return Json.Error(typeName + " not found");

            object instance;
            try
            {
                if (string.IsNullOrEmpty(ctorSpecs))
                {
                    instance = Activator.CreateInstance(type);
                }
                else
                {
                    if (!TryParseSpecs(ctorSpecs, out object[] ctorValues, out string specError))
                        return Json.Error("ctor " + specError);
                    if (!TryBindCtor(type, ctorValues, out instance, out string bindError))
                        return Json.Error(bindError);
                }
            }
            catch (Exception ex)
            {
                return Json.Error(
                    "cannot construct " + type.FullName + ": " + ex.GetBaseException().Message);
            }
            if (instance == null)
                return Json.Error("constructing " + type.FullName + " returned null");

            if (!string.IsNullOrEmpty(setSpecs)
                && !TryApplySets(instance, type, setSpecs, out string setErr))
                return Json.Error(setErr);

            string heldNote = "";
            if (!string.IsNullOrEmpty(hold))
            {
                string holdErr = Held.Put(hold, instance as Il2CppInterop.Runtime.InteropTypes.Il2CppObjectBase);
                if (holdErr != null) return Json.Error("hold: " + holdErr);
                heldNote = ",\"held\":" + Json.String(hold);
                if (string.IsNullOrEmpty(method))
                    return "{\"ok\":true,\"constructed\":" + Json.String(type.FullName) + heldNote + "}";
            }
            return CallInstance(instance, type, method, argSpecs, holdResult, heldNote);
        }

        /// <summary>
        /// Calls a method on an object held by name (<c>/call-held</c>) — the
        /// same typed argument specs, the same by-type binding as
        /// <see cref="CallOnNew"/>, on an instance that outlived the request
        /// that made it. The shadow battle processor is driven through this:
        /// constructed and held once, then <c>ApplyCommand</c> per replayed
        /// command with a <c>dp:</c> spec naming the live record's entry.
        /// </summary>
        /// <param name="setSpecs">Optional <c>name=spec</c> assignments applied
        /// to the held object BEFORE the call (the same language as
        /// <c>/call-new</c>'s <c>set=</c>); with them <paramref name="method"/>
        /// may be empty — assign and stop. A pure-engine shadow lacks the
        /// flags the client sets on the live state, and this is how a script
        /// puts them there.</param>
        public static string CallHeld(string name, string method, string argSpecs, string holdResult,
            string setSpecs = null)
        {
            if (string.IsNullOrEmpty(name) || (string.IsNullOrEmpty(method) && string.IsNullOrEmpty(setSpecs)))
                return Json.Error("name and method (or set) required");
            object instance = Held.Get(name);
            if (instance == null)
                return Json.Error("nothing held as '" + name + "'");
            var type = instance.GetType();
            if (type == typeof(Il2CppSystem.Object))
            {
                // A raw-invoke return is held as the untyped base wrapper; the
                // object's REAL class decides which proxy type the method is
                // looked up on, so re-wrap it as that.
                instance = Wrap(((Il2CppInterop.Runtime.InteropTypes.Il2CppObjectBase)instance).Pointer,
                    out type, out string wrapErr);
                if (instance == null) return Json.Error(wrapErr);
            }
            if (!string.IsNullOrEmpty(setSpecs))
            {
                if (!TryApplySets(instance, type, setSpecs, out string setErr))
                    return Json.Error(setErr);
                if (string.IsNullOrEmpty(method))
                    return "{\"ok\":true,\"set\":" + Json.String(setSpecs) + "}";
            }
            return CallInstance(instance, type, method, argSpecs, holdResult, "");
        }

        /// <summary>A raw il2cpp object as the interop proxy of its REAL class,
        /// so reflection binds against that class's own overloads.</summary>
        private static object Wrap(IntPtr ptr, out Type type, out string error)
        {
            error = null;
            string cls = Il2CppUi.ClassFullName(Il2CppUi.ClassOf(ptr));
            type = GameProbe.FindType(cls);
            if (type == null)
            {
                error = "no interop type for " + cls;
                return null;
            }
            // The class name of a generic instance is its DEFINITION
            // (`MultiSelectionHolderWithState`2`), which cannot be constructed.
            // Close it with the object's own type arguments, read from il2cpp:
            // the relic storage's selection holder is
            // `<Int32, RelicStorageSelectionType>`, and only the closed type
            // has the methods a tick goes through.
            if (type.ContainsGenericParameters)
            {
                try { type = InteropTypeOf(new Il2CppSystem.Object(ptr).GetIl2CppType()); }
                catch (Exception ex)
                {
                    error = "cannot close " + cls + ": " + ex.GetBaseException().Message;
                    return null;
                }
                if (type == null)
                {
                    error = "no interop type for the type arguments of " + cls;
                    return null;
                }
            }
            try { return Activator.CreateInstance(type, ptr); }
            catch (Exception ex)
            {
                error = "cannot wrap " + cls + ": " + ex.GetBaseException().Message;
                return null;
            }
        }

        /// <summary>The interop proxy type for an il2cpp runtime type, or null.
        /// A closed generic is rebuilt from its definition and its arguments;
        /// a primitive or string argument is the managed one (the proxies
        /// spell <c>List`1[[System.Int32]]</c>); a type of the il2cpp
        /// corlib lives under <c>Il2Cpp</c>-prefixed names.</summary>
        private static Type InteropTypeOf(Il2CppSystem.Type t)
        {
            if (t == null) return null;
            if (t.IsGenericType && !t.IsGenericTypeDefinition)
            {
                Type def = InteropTypeOf(t.GetGenericTypeDefinition());
                if (def == null) return null;
                var il2cppArgs = t.GetGenericArguments();
                var args = new Type[il2cppArgs.Length];
                for (int i = 0; i < args.Length; i++)
                    if ((args[i] = InteropTypeOf(il2cppArgs[i])) == null) return null;
                return def.MakeGenericType(args);
            }
            if (t.Namespace == "System" && (t.IsPrimitive || t.Name == "String"))
                return Type.GetType("System." + t.Name);
            return GameProbe.FindType(t.FullName) ?? GameProbe.FindType("Il2Cpp" + t.FullName);
        }

        /// <summary><c>/context-call</c>'s typed form: a method on the object
        /// a dialog path resolved to, with the same typed argument specs and
        /// the same by-type binding as <see cref="CallHeld"/>.</summary>
        public static string CallOnPointer(IntPtr ptr, string method, string argSpecs, string holdResult)
        {
            object instance = Wrap(ptr, out Type type, out string err);
            return instance == null
                ? Json.Error(err)
                : CallInstance(instance, type, method, argSpecs, holdResult, "");
        }

        /// <summary>The shared tail of <see cref="CallOnNew"/> and
        /// <see cref="CallHeld"/>: parse the argument specs, bind the instance
        /// method by parameter type, invoke, optionally hold the return.</summary>
        private static string CallInstance(object instance, Type type, string method,
            string argSpecs, string holdResult, string extraJson)
        {
            try { return CallInstanceCore(instance, type, method, argSpecs, holdResult, extraJson); }
            finally { DisposeScoped(); }
        }

        private static string CallInstanceCore(object instance, Type type, string method,
            string argSpecs, string holdResult, string extraJson)
        {
            object[] values;
            if (string.IsNullOrEmpty(argSpecs))
            {
                values = new object[0];
            }
            else
            {
                var specs = SplitSpecs(argSpecs);
                values = new object[specs.Count];
                for (int i = 0; i < specs.Count; i++)
                {
                    if (!TryParseSpec(specs[i], 0, out values[i], out string specErr))
                        return Json.Error("args[" + i + "] '" + specs[i] + "': " + specErr);
                }
            }

            if (!TryBindByName(type, method, values, InstanceFlags, out MethodInfo bound,
                    out object[] boundArgs, out string bindErr))
                return Json.Error(bindErr);

            try
            {
                object result = bound.Invoke(instance, boundArgs);
                string held = Held.PutResult(holdResult, result);
                return "{\"ok\":true,\"called\":" + Json.String(type.Name + "." + bound.Name)
                     + extraJson + held
                     + ",\"returned\":" + RenderResult(result) + "}";
            }
            catch (Exception ex)
            {
                return Json.Error(ex.GetBaseException().Message);
            }
        }

        private const BindingFlags InstanceFlags = BindingFlags.Public | BindingFlags.NonPublic
                                                   | BindingFlags.Instance | BindingFlags.FlattenHierarchy;

        /// <summary>The original zero-arg / one-int form; an int also serves
        /// ENUM parameters (interop enums are real .NET enums).</summary>
        private static string LegacyCall(Type type, string method, string arg, string hold = null)
        {
            bool hasArg = !string.IsNullOrEmpty(arg);
            MethodInfo m = type.GetMethod(
                method, Flags, null, hasArg ? new[] { typeof(int) } : Type.EmptyTypes, null);
            if (m == null && hasArg)
            {
                foreach (var candidate in type.GetMethods(Flags))
                {
                    if (candidate.Name != method) continue;
                    var ps = candidate.GetParameters();
                    if (ps.Length == 1 && ps[0].ParameterType.IsEnum)
                    {
                        m = candidate;
                        break;
                    }
                }
            }
            if (m == null)
                return Json.Error(
                    "static " + method + (hasArg ? "(int|enum)" : "()") + " not found on " + type.FullName);

            object[] args = null;
            if (hasArg)
            {
                if (!int.TryParse(arg, out int value))
                    return Json.Error("arg must be an integer");
                var paramType = m.GetParameters()[0].ParameterType;
                args = new object[] { paramType.IsEnum ? Enum.ToObject(paramType, value) : value };
            }

            return Invoke(m, args, hold);
        }

        /// <summary>
        /// The typed multi-arg form: parse each spec (model paths resolve to
        /// live objects here), then bind the first same-name overload whose
        /// parameter list accepts every value.
        /// </summary>
        private static string TypedCall(Type type, string method, string argSpecs, string hold = null)
        {
            try { return TypedCallCore(type, method, argSpecs, hold); }
            finally { DisposeScoped(); }
        }

        /// <summary>The objects `use:` specs built for the call in flight.</summary>
        [ThreadStatic] private static System.Collections.Generic.List<object> _scoped;

        /// <summary>Calls the parameterless <c>Dispose</c> of every object a
        /// <c>use:</c> spec built — by name, because an il2cpp proxy carries
        /// the method without the .NET interface — and forgets them.</summary>
        private static void DisposeScoped()
        {
            var list = _scoped;
            _scoped = null;
            if (list == null) return;
            foreach (var o in list)
            {
                if (o == null) continue;
                try
                {
                    o.GetType().GetMethod("Dispose", BindingFlags.Public | BindingFlags.Instance,
                        null, Type.EmptyTypes, null)?.Invoke(o, null);
                }
                catch (Exception ex)
                {
                    GameBridgePlugin.Trace?.LogWarning(
                        "use: Dispose of " + o.GetType().FullName + " threw: " + ex.GetBaseException().Message);
                }
            }
        }

        private static string TypedCallCore(Type type, string method, string argSpecs, string hold)
        {
            var specs = SplitSpecs(argSpecs);
            var values = new object[specs.Count];
            for (int i = 0; i < specs.Count; i++)
            {
                if (!TryParseSpec(specs[i], 0, out values[i], out string specErr))
                    return Json.Error("args[" + i + "] '" + specs[i] + "': " + specErr);
            }

            if (!TryBindByName(type, method, values, out MethodInfo bound, out object[] boundArgs,
                    out string bindErr))
                return Json.Error(bindErr);

            return Invoke(bound, boundArgs, hold);
        }

        /// <summary>Splits an argument-spec list on <c>;</c> at parenthesis
        /// AND brace depth 0, so nested-call argument lists and a nested
        /// construct's <c>{name=spec;name=spec}</c> set list keep their own
        /// semicolons.</summary>
        private static System.Collections.Generic.List<string> SplitSpecs(string s)
        {
            var parts = new System.Collections.Generic.List<string>();
            int depth = 0, start = 0;
            for (int i = 0; i < s.Length; i++)
            {
                char ch = s[i];
                if (ch == '(' || ch == '{') depth++;
                else if (ch == ')' || ch == '}') depth--;
                else if (ch == ';' && depth == 0)
                {
                    parts.Add(s.Substring(start, i - start));
                    start = i + 1;
                }
            }
            parts.Add(s.Substring(start));
            return parts;
        }

        /// <summary>Binds the first same-name static overload whose parameter
        /// list accepts every parsed value. On failure the error pinpoints the
        /// first rejected argument of each same-arity candidate — runtime type
        /// + assembly + load context on both sides — because interop type
        /// identity (duplicate assemblies, interface metadata) is exactly what
        /// goes wrong silently here.</summary>
        private static bool TryBindByName(Type type, string method, object[] values,
            out MethodInfo bound, out object[] boundArgs, out string error)
            => TryBindByName(type, method, values, Flags, out bound, out boundArgs, out error);

        private static bool TryBindByName(Type type, string method, object[] values,
            BindingFlags flags, out MethodInfo bound, out object[] boundArgs, out string error)
        {
            bound = null;
            boundArgs = null;
            error = null;
            int nameMatches = 0;
            var detail = new StringBuilder();
            // `Name<Full.Type>` asks for a generic method made over that type
            // — the way into a serializer's typed entry point, whose
            // non-generic twin compiles an expression il2cpp cannot run.
            Type generic = null;
            int lt = method.IndexOf('<');
            if (lt > 0 && method.EndsWith(">"))
            {
                string typeName = method.Substring(lt + 1, method.Length - lt - 2);
                generic = GameProbe.FindType(typeName);
                if (generic == null)
                {
                    error = typeName + " not found";
                    return false;
                }
                method = method.Substring(0, lt);
            }
            foreach (var found in type.GetMethods(flags))
            {
                if (found.Name != method) continue;
                if ((generic != null) != found.IsGenericMethodDefinition) continue;
                MethodInfo candidate = found;
                if (generic != null)
                {
                    if (found.GetGenericArguments().Length != 1) continue;
                    try { candidate = found.MakeGenericMethod(generic); }
                    catch { continue; }
                }
                nameMatches++;
                var ps = candidate.GetParameters();
                if (ps.Length != values.Length) continue;
                if (TryBind(values, ps, out boundArgs, out int failedAt))
                {
                    bound = candidate;
                    return true;
                }
                if (failedAt >= 0)
                {
                    object v = values[failedAt];
                    detail.Append("; arg[").Append(failedAt).Append("]: ")
                          .Append(v == null ? "null" : DescribeType(v.GetType()))
                          .Append(" !> ").Append(DescribeType(ps[failedAt].ParameterType));
                }
            }
            error = "no " + (flags.HasFlag(BindingFlags.Static) ? "static " : "")
                  + method + " overload on " + type.FullName + " takes these "
                  + values.Length + " arg(s) (" + nameMatches + " candidate(s) by name)"
                  + detail;
            return false;
        }

        private static string DescribeType(Type t)
        {
            string alc = "?";
            try
            {
                alc = System.Runtime.Loader.AssemblyLoadContext.GetLoadContext(t.Assembly)?.Name ?? "null";
            }
            catch { }
            return t.FullName + " [" + t.Assembly.GetName().Name + " @" + alc + "]";
        }

        private static string Invoke(MethodInfo m, object[] args, string hold = null)
        {
            try
            {
                object result = m.Invoke(null, args);
                string held = Held.PutResult(hold, result);
                return "{\"ok\":true,\"called\":" + Json.String(m.Name)
                     + ",\"returned\":" + RenderResult(result) + held + "}";
            }
            catch (Exception ex)
            {
                return Json.Error(ex.GetBaseException().Message);
            }
        }

        /// <summary>One typed argument spec → a raw parsed value (numbers as
        /// long, model paths resolved to their live object, nested calls
        /// invoked to their return value).</summary>
        private static bool TryParseSpec(string spec, int depth, out object value, out string error)
        {
            value = null;
            error = null;
            int colon = spec.IndexOf(':');
            if (colon <= 0)
            {
                error = "missing 'kind:' prefix (i/l/b/f/s/n/ints/t/p/ap/dp/c/new/use/map)";
                return false;
            }
            string kind = spec.Substring(0, colon);
            string text = spec.Substring(colon + 1);
            switch (kind)
            {
                case "i":
                case "l":
                    if (!long.TryParse(text, out long num))
                    {
                        error = "not an integer";
                        return false;
                    }
                    value = num;
                    return true;
                case "b":
                    if (text != "true" && text != "false" && text != "1" && text != "0")
                    {
                        error = "not a bool";
                        return false;
                    }
                    value = text == "true" || text == "1";
                    return true;
                case "f":
                    if (!double.TryParse(text, System.Globalization.NumberStyles.Float,
                            System.Globalization.CultureInfo.InvariantCulture, out double d))
                    {
                        error = "not a number";
                        return false;
                    }
                    value = d;
                    return true;
                case "s":
                    value = text;
                    return true;
                case "n":
                    return true; // null
                case "ints":
                    // An Int32[] argument — the squad shape. `ints:` with
                    // nothing after it is the EMPTY array, which is a real
                    // argument the game accepts, not a missing one (that is
                    // `n:`). Until this existed, the only int-array path in
                    // the plugin was /context-call's argInts, which reaches an
                    // instance method on an open dialog and so could never
                    // build a COMMAND — CreatePveBattleCmd(stageId, heroIds[],
                    // …), the Doom Tower's own start, was unreachable for that
                    // reason alone.
                    //
                    // No GC.KeepAlive is needed the way CallWithIntArray needs
                    // one: that path takes the raw .Pointer and drops the
                    // wrapper, while the wrapper here stays referenced by the
                    // spec-values array and then the bound-args array, so it
                    // is rooted for the whole invoke.
                    if (!TryParseInts(text, out int[] ints, out error)) return false;
                    value = Il2CppUi.NewIntArray(ints);
                    return true;
                case "t":
                    {
                        // A System.Type argument, by full name — the shape of a
                        // non-generic call that takes (Type, Object), such as a
                        // serializer's.
                        Type t = GameProbe.FindType(text);
                        if (t == null)
                        {
                            error = text + " not found";
                            return false;
                        }
                        value = Il2CppInterop.Runtime.Il2CppType.From(t);
                        return true;
                    }
                case "p":
                case "ap":
                    object root = kind == "p" ? GameProbe.UserSession() : GameProbe.AppModel();
                    if (root == null)
                    {
                        error = kind == "p" ? "no active session" : "app model unavailable";
                        return false;
                    }
                    value = Inspector.WalkPath(root, text);
                    if (value == null)
                    {
                        error = "path resolved to null";
                        return false;
                    }
                    return true;
                case "dp":
                    {
                        // `<dialog root>|<path>` in the raw walker's own address
                        // language, so a view-layer object is an argument. The
                        // value is the untyped base wrapper; TryBind's il2cpp-side
                        // cast types it against the parameter it is bound to.
                        IntPtr ptr = ContextTools.ResolveAddress(text, out error);
                        if (ptr == IntPtr.Zero) return false;
                        value = new Il2CppSystem.Object(ptr);
                        return true;
                    }
                case "c":
                    return TryNestedCall(text, depth, out value, out error);
                case "new":
                    return TryNestedConstruct(text, depth, out value, out error);
                case "use":
                    // `new:` for the length of ONE call: disposed when the
                    // call returns. A game UserGuard takes the user lock in
                    // its ctor and frees it only in Dispose — one built with
                    // `new:` and dropped held a read lock for good, and every
                    // later edit (a battle start) waited on it forever
                    // (game log "Possible deadlock on user guard opening").
                    if (!TryNestedConstruct(text, depth, out value, out error)) return false;
                    (_scoped ??= new System.Collections.Generic.List<object>()).Add(value);
                    return true;
                case "map":
                    return TryMapCall(text, depth, out value, out error);
                default:
                    error = "unknown kind '" + kind + "'";
                    return false;
            }
        }

        /// <summary>Constructs <paramref name="type"/> from a <c>;</c>-separated
        /// typed spec list, or throws with the binder's own diagnostic. The
        /// command dispatcher's door into this file's spec language.</summary>
        internal static object ConstructWithSpecs(Type type, string specText)
        {
            if (!TryParseSpecs(specText, out object[] values, out string parseError))
                throw new ArgumentException(parseError);
            if (!TryBindCtor(type, values, out object instance, out string bindError))
                throw new ArgumentException(bindError);
            return instance;
        }

        /// <summary>A whole <c>;</c>-separated spec list → parsed values.
        /// Shares <see cref="SplitSpecs"/>/<see cref="TryParseSpec"/> with the
        /// argument path so the ctor language cannot drift from it.</summary>
        private static bool TryParseSpecs(string specText, out object[] values, out string error)
        {
            error = null;
            var specs = SplitSpecs(specText);
            values = new object[specs.Count];
            for (int i = 0; i < specs.Count; i++)
            {
                if (!TryParseSpec(specs[i], 0, out values[i], out string specErr))
                {
                    values = null;
                    error = "args[" + i + "] '" + specs[i] + "': " + specErr;
                    return false;
                }
            }
            return true;
        }

        /// <summary>Picks the public constructor whose parameters these values
        /// fit and invokes it, using the same <see cref="TryConvertCtorArg"/>
        /// conversion the nested-construct path uses.</summary>
        private static bool TryBindCtor(Type type, object[] values, out object instance,
            out string error)
        {
            instance = null;
            error = null;
            var detail = new StringBuilder();
            int arityMatches = 0;
            foreach (var ctor in type.GetConstructors(BindingFlags.Public | BindingFlags.Instance))
            {
                var ps = ctor.GetParameters();
                if (ps.Length != values.Length) continue;
                arityMatches++;
                var bound = new object[values.Length];
                int failedAt = -1;
                for (int i = 0; i < values.Length; i++)
                {
                    if (TryConvertCtorArg(values[i], ps[i].ParameterType, out bound[i])) continue;
                    failedAt = i;
                    break;
                }
                if (failedAt < 0)
                {
                    try
                    {
                        instance = ctor.Invoke(bound);
                        return true;
                    }
                    catch (Exception ex)
                    {
                        error = "ctor threw: " + ex.GetBaseException().Message;
                        return false;
                    }
                }
                object v = values[failedAt];
                detail.Append("; arg[").Append(failedAt).Append("]: ")
                      .Append(v == null ? "null" : DescribeType(v.GetType()))
                      .Append(" !> ").Append(DescribeType(ps[failedAt].ParameterType));
            }
            error = "no public constructor on " + type.FullName + " takes these "
                  + values.Length + " arg(s) (" + arityMatches + " by arity)" + detail;
            return false;
        }

        /// <summary>Comma-separated integers for an <c>ints:</c> spec, parsed
        /// exactly as <c>/context-call</c>'s <c>argInts</c> does so the two
        /// int-array routes cannot drift. Empty text = the empty array.</summary>
        private static bool TryParseInts(string text, out int[] values, out string error)
        {
            error = null;
            var parts = text.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
            values = new int[parts.Length];
            for (int i = 0; i < parts.Length; i++)
            {
                if (!int.TryParse(parts[i], out values[i]))
                {
                    values = null;
                    error = "ints: must be comma-separated integers";
                    return false;
                }
            }
            return true;
        }

        private const int MaxMapElements = 512;

        /// <summary>
        /// <c>map:Full.Type.Method(collectionSpec)</c> — applies a one-arg
        /// static method to every element of the collection the inner spec
        /// resolves to, collecting the results into a typed il2cpp
        /// <c>List&lt;ReturnType&gt;</c>. Null elements and null mappings are
        /// skipped. Bounded.
        /// <c>map:Full.Type.Method(fixedSpec;collectionSpec)</c> — same, but
        /// the static takes TWO parameters: the fixed first argument plus the
        /// element. This is how the game's pair-wise accessors compose into
        /// list arguments (e.g. a by-id lookup mapped over an id list).
        /// </summary>
        private static bool TryMapCall(string text, int depth, out object value, out string error)
        {
            value = null;
            error = null;
            if (depth >= 3)
            {
                error = "nested calls too deep (max 3)";
                return false;
            }

            int open = text.IndexOf('(');
            if (open <= 0 || text[text.Length - 1] != ')')
            {
                error = "expected Type.Method(collectionSpec)";
                return false;
            }
            string qualified = text.Substring(0, open);
            int lastDot = qualified.LastIndexOf('.');
            if (lastDot <= 0 || lastDot == qualified.Length - 1)
            {
                error = "expected Full.Type.Method before '('";
                return false;
            }
            string typeName = qualified.Substring(0, lastDot);
            string method = qualified.Substring(lastDot + 1);
            string inner = text.Substring(open + 1, text.Length - open - 2);

            // One inner spec = classic element-only map; two = fixed first
            // argument + mapped element (split at parenthesis depth 0 only,
            // so nested c:/p: specs keep composing).
            var innerSpecs = SplitSpecs(inner);
            if (innerSpecs.Count < 1 || innerSpecs.Count > 2)
            {
                error = "expected (collectionSpec) or (fixedSpec;collectionSpec)";
                return false;
            }
            bool hasFixed = innerSpecs.Count == 2;
            object fixedArg = null;
            if (hasFixed && !TryParseSpec(innerSpecs[0], depth + 1, out fixedArg, out string fixedErr))
            {
                error = "map fixed '" + innerSpecs[0] + "': " + fixedErr;
                return false;
            }
            string collectionSpec = innerSpecs[hasFixed ? 1 : 0];
            if (!TryParseSpec(collectionSpec, depth + 1, out object collection, out string innerErr))
            {
                error = "map collection '" + collectionSpec + "': " + innerErr;
                return false;
            }

            var type = GameProbe.FindType(typeName);
            if (type == null)
            {
                error = typeName + " not found";
                return false;
            }
            int wantParams = hasFixed ? 2 : 1;
            MethodInfo mapper = null;
            foreach (var candidate in type.GetMethods(Flags))
            {
                if (candidate.Name != method) continue;
                if (candidate.GetParameters().Length != wantParams) continue;
                if (candidate.IsGenericMethodDefinition) continue;
                mapper = candidate;
                break;
            }
            if (mapper == null)
            {
                error = "no " + wantParams + "-arg static " + method + " on " + type.FullName;
                return false;
            }
            if (hasFixed)
            {
                var fixedType = mapper.GetParameters()[0].ParameterType;
                if (fixedArg == null)
                {
                    if (fixedType.IsValueType)
                    {
                        error = "fixed argument is null but " + method + " wants " + DescribeType(fixedType);
                        return false;
                    }
                }
                else if (!fixedType.IsInstanceOfType(fixedArg))
                {
                    fixedArg = TryInteropCast(fixedArg, fixedType);
                    if (fixedArg == null)
                    {
                        error = "fixed argument not assignable to " + DescribeType(fixedType);
                        return false;
                    }
                }
            }

            Type elemType = mapper.ReturnType;
            var listType = typeof(Il2CppSystem.Collections.Generic.List<>).MakeGenericType(elemType);
            object list;
            try { list = Activator.CreateInstance(listType); }
            catch (Exception ex)
            {
                error = "cannot create List<" + elemType.Name + ">: " + ex.GetBaseException().Message;
                return false;
            }
            var add = listType.GetMethod("Add", new[] { elemType });
            if (add == null)
            {
                error = "List<" + elemType.Name + "> has no Add";
                return false;
            }

            var pt = mapper.GetParameters()[hasFixed ? 1 : 0].ParameterType;
            int n = 0;
            foreach (object el in Inspector.Enumerate(collection))
            {
                if (el == null) continue;
                if (++n > MaxMapElements)
                {
                    error = "collection exceeds " + MaxMapElements + " elements";
                    return false;
                }
                object arg = el;
                if (!pt.IsInstanceOfType(el))
                {
                    arg = TryInteropCast(el, pt);
                    if (arg == null)
                    {
                        error = "element " + DescribeType(el.GetType())
                              + " not assignable to " + DescribeType(pt);
                        return false;
                    }
                }
                object mapped;
                try
                {
                    mapped = mapper.Invoke(
                        null, hasFixed ? new[] { fixedArg, arg } : new[] { arg });
                }
                catch (Exception ex)
                {
                    error = method + " threw on element " + n + ": "
                          + ex.GetBaseException().Message;
                    return false;
                }
                if (mapped == null) continue;
                try { add.Invoke(list, new[] { mapped }); }
                catch (Exception ex)
                {
                    error = "List.Add failed: " + ex.GetBaseException().Message;
                    return false;
                }
            }
            value = list;
            return true;
        }

        /// <summary>
        /// <c>new:Full.Type(spec;spec)</c> — CONSTRUCTS a value to pass as an
        /// argument, from the same typed specs everything else here takes.
        ///
        /// The case this exists for is the guard. Every navigation predicate
        /// (<c>CouldOpen</c>, <c>LockedByLevel</c>, <c>RequiredLevel</c>) and
        /// every dialog context OnRefresh takes a
        /// <c>Client.Model.Guard.UserReadGuard</c>. The session root is a
        /// <c>UserWrapper</c> and il2cpp refuses the cast, there is no static
        /// factory anywhere, and <c>c:</c> binds STATIC methods only — so the
        /// guard public ctor <c>(UserWrapper, Nullable&lt;int&gt;, GuardMode)</c>
        /// was unreachable, and the whole "is this mode available, what level
        /// does it need" surface with it. Now:
        /// <code>
        /// new:Client.Model.Guard.UserReadGuard(p:;n:;i:0)
        /// </code>
        /// — the session root, no revision, GuardMode.Read.
        ///
        /// Conversion mirrors <c>ConstructWithArgs</c> in GameCommands: an
        /// il2cpp <c>Nullable&lt;T&gt;</c> is a real object whose no-arg ctor IS
        /// the empty value (passing null silently builds the wrong thing), and
        /// an enum parameter takes the underlying integer. Everything else is
        /// passed as the spec resolved it, so a live object (<c>p:</c>) arrives
        /// as itself rather than through a string.
        ///
        /// An optional <c>{name=spec;name=spec}</c> suffix ASSIGNS to the fresh
        /// object before it is handed on, the same <c>name=spec</c> language
        /// <c>/call-new</c>'s <c>set=</c> speaks and through the same code. A
        /// ctor arity carries a subject only when the game happens to pass it
        /// that way; the nested state objects the game wires up itself
        /// (a map item's <c>State</c>, with its <c>Stage</c> and
        /// <c>BattleRequestSourceId</c>) are zero-arg constructible with
        /// WRITABLE properties and nothing else, so without this they can only
        /// be built empty:
        /// <code>
        /// set=State=new:…MapItemContext+State(){Stage=ap:…;OpenedStageId=i:0}
        /// </code>
        /// </summary>
        private static bool TryNestedConstruct(string text, int depth, out object value, out string error)
        {
            value = null;
            error = null;
            if (depth >= 3)
            {
                error = "nested calls too deep (max 3)";
                return false;
            }

            // An optional trailing {sets} comes off first, so the ctor parse
            // below still sees a plain Full.Type(specs). Found by scanning BACK
            // to the brace that MATCHES the trailing one, never by the first
            // '{' in the string: a nested construct may carry its own set list
            // (`new:Outer(new:Inner(){A=i:1}){B=i:2}`), and taking the inner
            // brace would cut the text mid-argument and hand the ctor parse a
            // string with no closing paren.
            string sets = null;
            if (text.Length > 0 && text[text.Length - 1] == '}')
            {
                int brace = -1, braces = 0;
                for (int i = text.Length - 1; i >= 0; i--)
                {
                    if (text[i] == '}') braces++;
                    else if (text[i] == '{' && --braces == 0) { brace = i; break; }
                }
                if (brace <= 0)
                {
                    error = "expected Full.Type(specs){name=spec}";
                    return false;
                }
                sets = text.Substring(brace + 1, text.Length - brace - 2);
                text = text.Substring(0, brace);
            }

            int open = text.IndexOf('(');
            if (open <= 0 || text[text.Length - 1] != ')')
            {
                error = "expected Full.Type(specs)";
                return false;
            }
            string typeName = text.Substring(0, open);
            string inner = text.Substring(open + 1, text.Length - open - 2);

            var type = GameProbe.FindType(typeName);
            if (type == null)
            {
                error = typeName + " not found";
                return false;
            }

            object[] values;
            if (inner.Length == 0)
            {
                values = new object[0];
            }
            else
            {
                var specs = SplitSpecs(inner);
                values = new object[specs.Count];
                for (int i = 0; i < specs.Count; i++)
                {
                    // `n:` yields null and reports SUCCESS - exactly what an
                    // empty nullable argument needs, so it is not an error.
                    if (!TryParseSpec(specs[i], depth + 1, out values[i], out string specErr))
                    {
                        error = "ctor args[" + i + "] '" + specs[i] + "': " + specErr;
                        return false;
                    }
                }
            }

            // Arity-filter once, so a failure names the shapes actually tried
            // rather than every ctor on the type.
            var tried = new System.Text.StringBuilder();
            foreach (var ctor in type.GetConstructors(BindingFlags.Public | BindingFlags.Instance))
            {
                var ps = ctor.GetParameters();
                if (ps.Length != values.Length) continue;
                if (tried.Length > 0) tried.Append("; ");
                var converted = new object[values.Length];
                bool ok = true;
                for (int i = 0; i < ps.Length && ok; i++)
                {
                    tried.Append(ps[i].ParameterType.Name);
                    if (i < ps.Length - 1) tried.Append(", ");
                    if (!TryConvertCtorArg(values[i], ps[i].ParameterType, out converted[i]))
                        ok = false;
                }
                if (!ok) continue;
                try
                {
                    value = ctor.Invoke(converted);
                }
                catch (Exception ex)
                {
                    error = "ctor threw: " + ex.GetBaseException().Message;
                    return false;
                }
                if (value == null) continue;
                if (sets != null && !TryApplySets(value, type, sets, out error))
                {
                    value = null;
                    return false;
                }
                return true;
            }
            error = tried.Length == 0
                ? typeName + " has no public ctor taking " + values.Length + " arg(s)"
                : "no " + typeName + " ctor bound these " + values.Length + " arg(s); tried: " + tried;
            return false;
        }

        /// <summary>
        /// Assigns <c>name=spec</c> pairs to a fresh instance. A name matches a
        /// property or a field, public or not — the game's own subjects sit on
        /// private backing fields (<c>_stage</c>), which is the whole point.
        /// Conversion goes through <see cref="TryConvertCtorArg"/>, so a live
        /// object from <c>p:</c>/<c>ap:</c> is assigned as itself and an enum
        /// takes its underlying integer.
        /// </summary>
        private static bool TryApplySets(object instance, Type type, string setSpecs, out string error)
        {
            error = null;
            const BindingFlags flags = BindingFlags.Instance | BindingFlags.Public
                                       | BindingFlags.NonPublic | BindingFlags.FlattenHierarchy;
            foreach (var pair in SplitSpecs(setSpecs))
            {
                int eq = pair.IndexOf('=');
                if (eq <= 0)
                {
                    error = "set '" + pair + "': expected name=spec";
                    return false;
                }
                string name = pair.Substring(0, eq).Trim();
                string spec = pair.Substring(eq + 1);
                if (!TryParseSpec(spec, 0, out object raw, out string specErr))
                {
                    error = "set '" + name + "': " + specErr;
                    return false;
                }

                var prop = type.GetProperty(name, flags);
                var field = prop == null ? type.GetField(name, flags) : null;
                if (prop == null && field == null)
                {
                    error = "set '" + name + "': no such property or field on " + type.FullName;
                    return false;
                }
                Type target = prop != null ? prop.PropertyType : field.FieldType;
                if (!TryConvertCtorArg(raw, target, out object converted))
                {
                    error = "set '" + name + "': "
                          + (raw == null ? "null" : raw.GetType().FullName)
                          + " is not assignable to " + target.FullName;
                    return false;
                }
                try
                {
                    if (prop != null)
                    {
                        if (!prop.CanWrite)
                        {
                            error = "set '" + name + "': property is read-only";
                            return false;
                        }
                        prop.SetValue(instance, converted);
                    }
                    else
                    {
                        field.SetValue(instance, converted);
                    }
                }
                catch (Exception ex)
                {
                    error = "set '" + name + "' threw: " + ex.GetBaseException().Message;
                    return false;
                }
            }
            return true;
        }

        /// <summary>One already-resolved spec value -> the constructor
        /// parameter type. False when the value cannot BE that parameter, so
        /// the caller moves on to the next overload.</summary>
        private static bool TryConvertCtorArg(object raw, Type target, out object converted)
        {
            converted = null;
            // An il2cpp Nullable is an OBJECT: its no-arg ctor is the empty
            // value, its one-arg ctor carries a value. Null means EMPTY here,
            // never a null reference.
            if (GameCommands.IsIl2CppNullable(target, out Type valueType))
            {
                // Guarded like every other branch here: a spec whose value is
                // not convertible to T must read as a NON-MATCH (the caller
                // moves on to the next overload), never as a throw. Escaping
                // here kills the main-thread work item, which never sets a
                // result and so stalls the request to its 20 s timeout.
                try
                {
                    converted = raw == null
                        ? Activator.CreateInstance(target)
                        : Activator.CreateInstance(target, Convert.ChangeType(raw, valueType));
                    return true;
                }
                catch { return false; }
            }
            if (raw == null)
            {
                // Only a reference (or a managed nullable) can take null.
                if (target.IsValueType && Nullable.GetUnderlyingType(target) == null) return false;
                return true;
            }
            if (target.IsEnum)
            {
                try { converted = Enum.ToObject(target, Convert.ToInt64(raw)); return true; }
                catch { return false; }
            }
            if (target.IsInstanceOfType(raw))
            {
                converted = raw;
                return true;
            }
            converted = TryInteropCast(raw, target);
            if (converted != null) return true;
            // Numbers arrive as long from the spec parser; narrow where the
            // parameter asks for it. A failure here is a non-match, not a fault.
            try { converted = Convert.ChangeType(raw, target); return converted != null; }
            catch { return false; }
        }

        /// <summary>
        /// <c>c:Full.Type.Method(spec;spec).Optional.Path</c> — invokes a
        /// nested static call and yields its return value as the argument,
        /// optionally walking a dotted path into the result. Bounded depth;
        /// binding is type-checked, so a mis-spec fails to bind instead of
        /// invoking with garbage.
        /// </summary>
        private static bool TryNestedCall(string text, int depth, out object value, out string error)
        {
            value = null;
            if (depth >= 3)
            {
                error = "nested calls too deep (max 3)";
                return false;
            }

            int open = text.IndexOf('(');
            if (open <= 0)
            {
                error = "expected Type.Method(args)";
                return false;
            }
            int close = -1, parens = 0;
            for (int i = open; i < text.Length; i++)
            {
                if (text[i] == '(') parens++;
                else if (text[i] == ')' && --parens == 0)
                {
                    close = i;
                    break;
                }
            }
            if (close < 0)
            {
                error = "unbalanced parentheses";
                return false;
            }

            string qualified = text.Substring(0, open);
            int lastDot = qualified.LastIndexOf('.');
            if (lastDot <= 0 || lastDot == qualified.Length - 1)
            {
                error = "expected Full.Type.Method before '('";
                return false;
            }
            string typeName = qualified.Substring(0, lastDot);
            string method = qualified.Substring(lastDot + 1);
            string inner = text.Substring(open + 1, close - open - 1);
            string suffix = text.Substring(close + 1);
            if (suffix.Length > 0 && suffix[0] != '.')
            {
                error = "unexpected text after ')': " + suffix;
                return false;
            }

            var type = GameProbe.FindType(typeName);
            if (type == null)
            {
                error = typeName + " not found";
                return false;
            }

            object[] values;
            if (inner.Length == 0)
            {
                values = new object[0];
            }
            else
            {
                var specs = SplitSpecs(inner);
                values = new object[specs.Count];
                for (int i = 0; i < specs.Count; i++)
                {
                    if (!TryParseSpec(specs[i], depth + 1, out values[i], out string specErr))
                    {
                        error = "nested args[" + i + "] '" + specs[i] + "': " + specErr;
                        return false;
                    }
                }
            }

            if (!TryBindByName(type, method, values, out MethodInfo bound, out object[] boundArgs,
                    out error))
                return false;

            try
            {
                value = bound.Invoke(null, boundArgs);
            }
            catch (Exception ex)
            {
                error = "nested " + method + " threw: " + ex.GetBaseException().Message;
                return false;
            }
            if (value == null)
            {
                error = "nested " + method + " returned null";
                return false;
            }
            if (suffix.Length > 0)
            {
                value = Inspector.WalkPath(value, suffix.Substring(1));
                if (value == null)
                {
                    error = "suffix path '" + suffix + "' resolved to null";
                    return false;
                }
            }
            return true;
        }

        /// <summary>Whether every parsed value fits the candidate's parameter
        /// list; numbers convert (int/long/enum/float), objects must be
        /// instances of the parameter type (interfaces included), with an
        /// il2cpp-side cast fallback for interop objects whose reflection
        /// metadata under-reports assignability. <paramref name="failedAt"/>
        /// is the first rejected index (-1 when bound).</summary>
        private static bool TryBind(object[] values, ParameterInfo[] ps, out object[] bound,
            out int failedAt)
        {
            bound = new object[values.Length];
            failedAt = -1;
            for (int i = 0; i < values.Length; i++)
            {
                var pt = ps[i].ParameterType;
                object v = values[i];
                // An il2cpp Nullable<T> parameter is a struct the callee reads
                // through: a null REFERENCE there is a null dereference inside
                // the game ("Object reference not set", live on
                // GenerateNext(BattleContext, Nullable<Int32>)). `n:` means
                // the EMPTY nullable and a number its value — the ctor path's
                // rule, applied to methods too.
                if (GameCommands.IsIl2CppNullable(pt, out _))
                {
                    if (TryConvertCtorArg(v, pt, out bound[i])) continue;
                    failedAt = i;
                    return false;
                }
                if (v == null)
                {
                    if (pt.IsValueType && Nullable.GetUnderlyingType(pt) == null)
                    {
                        failedAt = i;
                        return false;
                    }
                    continue;
                }
                if (v is long num)
                {
                    if (pt.IsEnum) bound[i] = Enum.ToObject(pt, num);
                    else if (pt == typeof(int)) bound[i] = (int)num;
                    else if (pt == typeof(long)) bound[i] = num;
                    else if (pt == typeof(short)) bound[i] = (short)num;
                    else if (pt == typeof(byte)) bound[i] = (byte)num;
                    else if (pt == typeof(double)) bound[i] = (double)num;
                    else if (pt == typeof(float)) bound[i] = (float)num;
                    else { failedAt = i; return false; }
                    continue;
                }
                if (v is bool b)
                {
                    if (pt != typeof(bool)) { failedAt = i; return false; }
                    bound[i] = b;
                    continue;
                }
                if (v is double dbl)
                {
                    if (pt == typeof(double)) bound[i] = dbl;
                    else if (pt == typeof(float)) bound[i] = (float)dbl;
                    else { failedAt = i; return false; }
                    continue;
                }
                if (v is string s)
                {
                    if (pt != typeof(string)) { failedAt = i; return false; }
                    bound[i] = s;
                    continue;
                }
                if (pt.IsInstanceOfType(v))
                {
                    bound[i] = v;
                    continue;
                }
                object cast = TryInteropCast(v, pt);
                if (cast == null) { failedAt = i; return false; }
                bound[i] = cast;
            }
            return true;
        }

        /// <summary>
        /// Reflection-side assignability lies for interop wrappers (generated
        /// interface lists are incomplete, and generic instantiations can come
        /// from different contexts). When both sides are interop types, let the
        /// il2cpp class system decide instead via
        /// <c>Il2CppObjectBase.TryCast&lt;T&gt;()</c>. Null when not castable.
        /// </summary>
        internal static object TryInteropCast(object value, Type target)
        {
            if (value is not Il2CppInterop.Runtime.InteropTypes.Il2CppObjectBase objBase) return null;
            if (!typeof(Il2CppInterop.Runtime.InteropTypes.Il2CppObjectBase).IsAssignableFrom(target))
                return null;
            try
            {
                var tryCast = typeof(Il2CppInterop.Runtime.InteropTypes.Il2CppObjectBase)
                    .GetMethod("TryCast", Type.EmptyTypes)?.MakeGenericMethod(target);
                return tryCast?.Invoke(objBase, null);
            }
            catch { return null; }
        }

        /// <summary>
        /// Renders an invoke result: scalar (via the shared scalar reader), the
        /// game's Fixed as its raw i64, or one flat level of scalar/Fixed
        /// members (the shape a BattleStats return needs). Never recurses —
        /// deeper reads go through the regular inspect endpoints.
        /// </summary>
        internal static string RenderResult(object value)
        {
            if (Inspector.TryScalar(value, out string json)) return json;

            string rawField = GameSurface.Str("staticData.fixedPoint.rawField");
            if (TryFixedRaw(value, rawField, out long raw)) return raw.ToString();

            var sb = new StringBuilder(256);
            sb.Append("{\"_type\":").Append(Json.String(value.GetType().Name));
            foreach (var p in value.GetType().GetProperties(BindingFlags.Instance | BindingFlags.Public))
            {
                if (p.GetIndexParameters().Length > 0) continue;
                object v;
                try { v = p.GetValue(value); }
                catch { continue; }
                string pj;
                if (!Inspector.TryScalar(v, out pj))
                {
                    if (v == null || !TryFixedRaw(v, rawField, out long praw)) continue;
                    pj = praw.ToString();
                }
                sb.Append(',').Append(Json.String(p.Name)).Append(':').Append(pj);
            }
            sb.Append('}');
            return sb.ToString();
        }

        /// <summary>Reads the Fixed struct's raw backing integer, if the value
        /// is one (field name from the SSOT, never a literal here).</summary>
        private static bool TryFixedRaw(object value, string rawField, out long raw)
        {
            raw = 0;
            var prop = value.GetType().GetProperty(rawField,
                BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic);
            if (prop == null) return false;
            if (prop.PropertyType != typeof(long) && prop.PropertyType != typeof(int)) return false;
            try
            {
                raw = Convert.ToInt64(prop.GetValue(value));
                return true;
            }
            catch { return false; }
        }
    }
}

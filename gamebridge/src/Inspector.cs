using System;
using System.Collections.Generic;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;

namespace Ruestmeister.GameBridge
{
    /// <summary>
    /// Reflection browser over the live game model. Rather than hardcode
    /// property paths guessed from another game version, endpoints are built
    /// by first walking the real object graph on the running client.
    /// </summary>
    internal static class Inspector
    {
        /// <summary>
        /// Describes the object at <paramref name="path"/>, a dot-separated
        /// property chain rooted at the game's user session (empty path =
        /// the session itself). Scalars are rendered with their values;
        /// complex members are listed with their type so the next hop is
        /// visible.
        /// </summary>
        public static string Describe(string path)
            => DescribeFrom(
                GameProbe.UserSession() ?? throw new InvalidOperationException("no active session"),
                path);

        /// <summary>
        /// Like <see cref="Describe"/> but rooted at <c>AppModel.Instance</c> — reaches
        /// StaticData / TextResources / Localizer / BattleStateNotifier (parents of the
        /// session root, unreachable by descending from it). Read-only.
        /// </summary>
        public static string DescribeAppModel(string path)
            => DescribeFrom(
                GameProbe.AppModel() ?? throw new InvalidOperationException("app model unavailable"),
                path);

        private static string DescribeFrom(object target, string path)
        {
            var walked = new List<string>();
            if (!string.IsNullOrEmpty(path))
            {
                foreach (string step in path.Split('.'))
                {
                    if (step.Length == 0) continue;
                    // "#N" indexes a list/array element (e.g. EffectTypes.#0).
                    if (step[0] == '#' && int.TryParse(step.Substring(1), out int idx))
                    {
                        target = IndexAt(target, idx)
                            ?? throw new ArgumentException(
                                "cannot index at '" + step + "' (after " + string.Join(".", walked) + ")");
                    }
                    else
                    {
                        // Member first (existing behavior), then a Dictionary
                        // entry whose Key.ToString() equals the step —
                        // "HeroById.<id>" walks into one hero (
                        // dictionaries were terminal before).
                        object next = Read(target, step) ?? DictEntryByKey(target, step);
                        target = next
                            ?? throw new ArgumentException(
                                "null or missing at '" + step + "' (after " + string.Join(".", walked) + ")");
                    }
                    walked.Add(step);
                }
            }

            var sb = new StringBuilder(4096);
            sb.Append("{\"path\":").Append(Json.String(path ?? ""));
            sb.Append(",\"type\":").Append(Json.String(target.GetType().FullName));
            sb.Append(",\"members\":[");

            bool first = true;
            foreach (var prop in target.GetType().GetProperties(
                         BindingFlags.Instance | BindingFlags.Public))
            {
                if (prop.GetIndexParameters().Length > 0) continue;
                if (!first) sb.Append(',');
                first = false;
                sb.Append('{');
                sb.Append("\"name\":").Append(Json.String(prop.Name)).Append(',');
                sb.Append("\"type\":").Append(Json.String(prop.PropertyType.Name)).Append(',');
                sb.Append("\"value\":").Append(Render(target, prop));
                sb.Append('}');
            }
            sb.Append(']');
            AppendCollection(sb, target);
            sb.Append('}');
            return sb.ToString();
        }

        /// <summary>
        /// A dictionary entry by its key's string form — null when the target
        /// is no dictionary or no key matches (the caller already tried the
        /// member read). Linear scan; inspection paths are one-offs.
        /// </summary>
        private static object DictEntryByKey(object target, string step)
        {
            if (target == null) return null;
            foreach (var entry in Reflect.DictEntries(target))
            {
                if (entry.Key != null && entry.Key.ToString() == step) return entry.Value;
            }
            return null;
        }

        // High enough for full quest/inbox walks (a quest list is ~300
        // entries); flat items are small, so payload stays modest.
        private const int MaxCollectionItems = 1000;

        /// <summary>
        /// When the object is a list (int Count + int indexer) or dictionary
        /// (Count + Keys + Values), appends its contents: list items as flat
        /// objects of their scalar members, dictionary entries as key/value
        /// scalars. Bounded; complex values render as type markers.
        /// </summary>
        private static void AppendCollection(StringBuilder sb, object target)
        {
            var type = target.GetType();
            var countProp = type.GetProperty("Count", BindingFlags.Instance | BindingFlags.Public);
            if (countProp == null || countProp.PropertyType != typeof(int)) return;

            int count;
            try { count = (int)countProp.GetValue(target); }
            catch { return; }

            var indexer = type.GetProperty("Item", BindingFlags.Instance | BindingFlags.Public);
            bool intIndexed = indexer != null
                && indexer.GetIndexParameters().Length == 1
                && indexer.GetIndexParameters()[0].ParameterType == typeof(int);
            // A dictionary KEYED by int has an int indexer too — the hero-parts
            // map (hero type id -> parts held) read as a "list" of positions
            // 0, 1, 2… and came back all null. The Keys member is what tells a
            // dictionary apart, so it is asked first.
            bool isDictionary = type.GetProperty("Keys", BindingFlags.Instance | BindingFlags.Public) != null;

            sb.Append(",\"count\":").Append(count);

            if (intIndexed && !isDictionary)
            {
                sb.Append(",\"items\":[");
                int shown = Math.Min(count, MaxCollectionItems);
                for (int i = 0; i < shown; i++)
                {
                    if (i > 0) sb.Append(',');
                    object item = null;
                    try { item = indexer.GetValue(target, new object[] { i }); }
                    catch { }
                    AppendFlatObject(sb, item);
                }
                sb.Append(']');
                if (count > shown) sb.Append(",\"truncated\":true");
                return;
            }

            // Dictionary shape: enumerate keys, read values through the
            // keyed indexer.
            object keys = Read(target, "Keys");
            if (keys == null || indexer == null) return;
            sb.Append(",\"entries\":[");
            int emitted = 0;
            foreach (object key in Enumerate(keys))
            {
                if (emitted >= MaxCollectionItems) break;
                if (emitted > 0) sb.Append(',');
                emitted++;
                object value = null;
                try { value = indexer.GetValue(target, new[] { key }); }
                catch { }
                sb.Append("{\"key\":").Append(ScalarOrMarker(key));
                sb.Append(",\"value\":").Append(ScalarOrMarker(value)).Append('}');
            }
            sb.Append(']');
            if (count > emitted) sb.Append(",\"truncated\":true");
        }

        /// <summary>
        /// One list item as a flat JSON object of its scalar members — or, when
        /// the item IS a scalar, the value itself. A list of primitives
        /// (`List&lt;int&gt;` of learned mastery ids, for one) has no properties
        /// to enumerate, so without the scalar case every element rendered as
        /// the useless `{"_type":"Int32"}`.
        /// </summary>
        private static void AppendFlatObject(StringBuilder sb, object item)
        {
            if (item == null)
            {
                sb.Append("null");
                return;
            }
            if (TryScalar(item, out string scalar))
            {
                sb.Append(scalar);
                return;
            }
            sb.Append("{\"_type\":").Append(Json.String(item.GetType().Name));
            foreach (var prop in item.GetType().GetProperties(
                         BindingFlags.Instance | BindingFlags.Public))
            {
                if (prop.GetIndexParameters().Length > 0) continue;
                object value;
                try { value = prop.GetValue(item); }
                catch { continue; }
                if (TryScalar(value, out string json))
                    sb.Append(',').Append(Json.String(prop.Name)).Append(':').Append(json);
            }
            sb.Append('}');
        }

        private static string ScalarOrMarker(object value)
        {
            if (TryScalar(value, out string json)) return json;
            return Json.String("<" + value.GetType().Name + ">");
        }

        /// <summary>Reflection-driven enumeration (interop enumerables).</summary>
        internal static System.Collections.Generic.IEnumerable<object> Enumerate(object enumerable)
        {
            var getEnumerator = enumerable.GetType().GetMethod("GetEnumerator", Type.EmptyTypes);
            if (getEnumerator == null) yield break;
            object enumerator = getEnumerator.Invoke(enumerable, null);
            var moveNext = enumerator.GetType().GetMethod("MoveNext", Type.EmptyTypes);
            var current = enumerator.GetType().GetProperty("Current");
            if (moveNext == null || current == null) yield break;
            while ((bool)moveNext.Invoke(enumerator, null))
                yield return current.GetValue(enumerator);
        }

        /// <summary>
        /// Reports whether a property chain still resolves, and what it holds.
        /// Used to re-verify version-bound assumptions after a game update.
        /// <paramref name="root"/> "app" walks from the AppModel singleton
        /// (static data lives there; a game update removed the session
        /// wrapper's own StaticData accessor); default is the user session.
        /// </summary>
        public static string Probe(string path, string root = null)
        {
            if (string.IsNullOrEmpty(path))
                throw new ArgumentException("path is required");

            object target = root == "app" ? GameProbe.AppModel() : GameProbe.UserSession();
            if (target == null)
                return root == "app"
                    ? "{\"resolved\":false,\"reason\":\"app model unavailable\"}"
                    : "{\"resolved\":false,\"reason\":\"no active session\"}";

            string[] steps = path.Split('.');
            for (int i = 0; i < steps.Length; i++)
            {
                // '#<key>' — a collection element (list index / dictionary
                // key), the same step the inspect/call walkers and p: specs
                // speak. Without this, probing e.g. a per-hero dictionary
                // entry silently reads as "feature absent" (the relic-owner
                // sweep bug).
                if (steps[i].Length > 1 && steps[i][0] == '#' &&
                    int.TryParse(steps[i].Substring(1), out int index))
                {
                    object element;
                    try { element = IndexAt(target, index); }
                    catch (Exception ex)
                    {
                        return "{\"resolved\":false,\"reason\":" +
                               Json.String("indexing '" + steps[i] + "' threw: " +
                                           ex.GetBaseException().Message) + "}";
                    }
                    if (element == null)
                        return "{\"resolved\":false,\"reason\":" +
                               Json.String("no element '" + steps[i] + "' in " +
                                           target.GetType().Name) + "}";
                    if (i == steps.Length - 1)
                        return "{\"resolved\":true,\"type\":" + Json.String(element.GetType().Name) +
                               ",\"value\":" + Json.String("<" + element.GetType().Name + ">") + "}";
                    target = element;
                    continue;
                }

                var prop = Reflect.Property(target.GetType(), steps[i]);
                if (prop == null)
                    return "{\"resolved\":false,\"reason\":" +
                           Json.String("no property '" + steps[i] + "' on " + target.GetType().Name) + "}";

                bool last = i == steps.Length - 1;
                if (last)
                {
                    return "{\"resolved\":true,\"type\":" + Json.String(prop.PropertyType.Name) +
                           ",\"value\":" + Render(target, prop) + "}";
                }

                object next;
                try { next = prop.GetValue(target); }
                catch (Exception ex)
                {
                    return "{\"resolved\":false,\"reason\":" +
                           Json.String("reading '" + steps[i] + "' threw: " + ex.GetBaseException().Message) + "}";
                }
                if (next == null)
                    return "{\"resolved\":false,\"reason\":" + Json.String("'" + steps[i] + "' is null") + "}";
                target = next;
            }
            return "{\"resolved\":false,\"reason\":\"empty path\"}";
        }

        /// <summary>
        /// Resolves several property chains in one round trip. Lets the
        /// desktop side compose game state from generic reads instead of
        /// requiring a new endpoint (and a game restart) per field.
        /// </summary>
        public static string ProbeMany(string paths, string root = null)
        {
            if (string.IsNullOrEmpty(paths))
                throw new ArgumentException("paths is required");

            var sb = new StringBuilder(512);
            sb.Append("{\"results\":{");
            bool first = true;
            foreach (string path in paths.Split(','))
            {
                string trimmed = path.Trim();
                if (trimmed.Length == 0) continue;
                if (!first) sb.Append(',');
                first = false;
                sb.Append(Json.String(trimmed)).Append(':');
                try { sb.Append(Probe(trimmed, root)); }
                catch (Exception ex)
                {
                    sb.Append("{\"resolved\":false,\"reason\":")
                      .Append(Json.String(ex.Message)).Append('}');
                }
            }
            sb.Append("}}");
            return sb.ToString();
        }

        /// <summary>
        /// Calls a zero- or one-argument method on the object at a property
        /// chain — the model-side counterpart to invoking on a view.
        /// </summary>
        public static string CallOnPath(string path, string methodName, string arg)
            => CallFrom(
                GameProbe.UserSession() ?? throw new InvalidOperationException("no active session"),
                path, methodName, arg);

        /// <summary>
        /// Like <see cref="CallOnPath"/> but rooted at <c>AppModel.Instance</c>, so
        /// methods on StaticData / Localizer / TextResources are reachable. Read-only
        /// experimentation surface (e.g. resolving a localization key to display text).
        /// </summary>
        public static string CallOnAppModelPath(string path, string methodName, string arg)
            => CallFrom(
                GameProbe.AppModel() ?? throw new InvalidOperationException("app model unavailable"),
                path, methodName, arg);

        private static string CallFrom(object target, string path, string methodName, string arg)
        {
            if (string.IsNullOrEmpty(methodName))
                throw new ArgumentException("method is required");

            if (!string.IsNullOrEmpty(path))
            {
                foreach (string step in path.Split('.'))
                {
                    if (step.Length == 0) continue;
                    if (step[0] == '#' && int.TryParse(step.Substring(1), out int idx))
                        target = IndexAt(target, idx)
                            ?? throw new ArgumentException("cannot index at '" + step + "'");
                    else
                        target = Read(target, step)
                            ?? throw new ArgumentException("null or missing at '" + step + "'");
                }
            }

            return InvokeOnTarget(target, methodName, arg);
        }

        /// <summary>
        /// Calls a method on an object reached from a TYPE's static member — the
        /// static-singleton counterpart to <see cref="CallOnPath"/> (many game
        /// managers live on static properties, e.g. the navigation Transitions
        /// instance). The path's FIRST segment names a static property/field of
        /// the type; the rest are instance hops in the usual dot + #N language.
        /// </summary>
        public static string CallOnTypePath(string typeName, string path, string methodName, string arg)
        {
            if (string.IsNullOrEmpty(typeName))
                throw new ArgumentException("type is required");
            if (string.IsNullOrEmpty(path))
                throw new ArgumentException("path is required (first segment = a static member)");
            var type = GameProbe.FindType(typeName)
                ?? throw new InvalidOperationException(typeName + " not found");

            string[] steps = path.Split('.');
            object target = StaticMember(type, steps[0])
                ?? throw new InvalidOperationException(
                    "static member '" + steps[0] + "' on " + typeName + " is missing or null");
            if (steps.Length > 1)
            {
                target = WalkPath(target, string.Join(".", steps, 1, steps.Length - 1))
                    ?? throw new InvalidOperationException("path resolved to null after '" + steps[0] + "'");
            }
            return InvokeOnTarget(target, methodName, arg);
        }

        /// <summary>A type's static property or field value by name, or null.</summary>
        private static object StaticMember(Type type, string name)
        {
            const BindingFlags flags = BindingFlags.Public | BindingFlags.NonPublic
                                       | BindingFlags.Static | BindingFlags.FlattenHierarchy;
            var prop = type.GetProperty(name, flags);
            if (prop != null) return prop.GetValue(null);
            return type.GetField(name, flags)?.GetValue(null);
        }

        /// <summary>The shared invoke tail of the model-path call surfaces:
        /// bind by name + arity, convert the one optional argument (an int
        /// also serves ENUM parameters, e.g. Perform(Destination)), report
        /// what ran.</summary>
        private static string InvokeOnTarget(object target, string methodName, string arg)
        {
            int argc = arg == null ? 0 : 1;
            MethodInfo method = null;
            for (var t = target.GetType(); t != null && method == null; t = t.BaseType)
            {
                foreach (var m in t.GetMethods(
                             BindingFlags.Instance | BindingFlags.Public |
                             BindingFlags.NonPublic | BindingFlags.DeclaredOnly))
                {
                    if (m.Name == methodName && m.GetParameters().Length == argc)
                    {
                        method = m;
                        break;
                    }
                }
            }
            if (method == null)
                throw new ArgumentException(
                    "no " + argc + "-arg method " + methodName + " on " + target.GetType().Name);

            object[] args = null;
            if (argc == 1)
            {
                var paramType = method.GetParameters()[0].ParameterType;
                args = new[]
                {
                    paramType == typeof(string) ? arg
                    : paramType.IsEnum ? Enum.ToObject(paramType, long.Parse(arg))
                    : Convert.ChangeType(arg, paramType)
                };
            }

            GameBridgePlugin.Trace.LogInfo("call " + target.GetType().Name + "." + methodName);
            object result = method.Invoke(target, args);
            return "{\"called\":" + Json.String(methodName) +
                   ",\"on\":" + Json.String(target.GetType().Name) +
                   ",\"returned\":" + Json.String(result?.ToString()) + "}";
        }

        /// <summary>
        /// Reports whether a game type still exists and can be constructed
        /// with no arguments — the shape every dispatchable command needs.
        /// </summary>
        public static string ProbeType(string typeName)
        {
            if (string.IsNullOrEmpty(typeName))
                throw new ArgumentException("type name is required");

            var type = GameProbe.FindType(typeName);
            if (type == null) return "{\"exists\":false}";
            bool zeroArg = type.GetConstructor(Type.EmptyTypes) != null;

            var sb = new StringBuilder(2048);
            sb.Append("{\"exists\":true,\"zero_arg_ctor\":").Append(zeroArg ? "true" : "false");
            // Enum types list their members (name + numeric value) — this is how
            // enum surfaces like the navigation Destination are captured without
            // invoking anything (interop enums are real .NET enums).
            if (type.IsEnum)
            {
                sb.Append(",\"enum\":true,\"values\":[");
                bool firstVal = true;
                foreach (string name in Enum.GetNames(type))
                {
                    long num;
                    try { num = Convert.ToInt64(Enum.Parse(type, name)); }
                    catch { continue; }
                    if (!firstVal) sb.Append(',');
                    firstVal = false;
                    sb.Append("{\"name\":").Append(Json.String(name))
                      .Append(",\"value\":").Append(num).Append('}');
                }
                sb.Append(']');
            }
            // Data members: interop wrappers surface il2cpp fields as PROPERTIES
            // (the method list below skips accessors as special-name), so without
            // this a field-only record like HeroMasteryData looks empty.
            sb.Append(",\"props\":[");
            bool firstProp = true;
            foreach (var p in type.GetProperties(
                         BindingFlags.Public | BindingFlags.Instance | BindingFlags.Static | BindingFlags.DeclaredOnly))
            {
                if (p.GetIndexParameters().Length > 0) continue;
                if (!firstProp) sb.Append(',');
                firstProp = false;
                // `write` matters: an il2cpp FIELD surfaces here with a setter,
                // an il2cpp read-only PROPERTY without one — which is the
                // difference between a member that can be grafted onto a
                // detached copy and one that cannot (see HeroStats).
                sb.Append("{\"name\":").Append(Json.String(p.Name))
                  .Append(",\"type\":").Append(Json.String(p.PropertyType.Name))
                  // The SHORT name cannot tell managed Nullable<T> from the
                  // interop Il2CppSystem.Nullable<T>, nor say what a List`1
                  // holds - and both are exactly what a caller building a DTO
                  // has to know. The ctor list learned this
                  // (paramTypes); properties are the same trap one level down.
                  .Append(",\"fullType\":").Append(Json.String(
                      p.PropertyType.FullName ?? p.PropertyType.Name))
                  .Append(",\"static\":").Append(p.GetMethod?.IsStatic == true ? "true" : "false")
                  .Append(",\"write\":").Append(p.CanWrite ? "true" : "false")
                  .Append('}');
            }
            // Constructor SIGNATURES, not just the zero-arg flag: a command's
            // real argument shape (DTO? object refs? ints?) is exactly what a
            // caller has to build, and guessing it wrong fails only at
            // dispatch time.
            sb.Append("],\"ctors\":[");
            bool firstCtor = true;
            foreach (var c in type.GetConstructors(BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance))
            {
                var cps = c.GetParameters();
                if (!firstCtor) sb.Append(',');
                firstCtor = false;
                sb.Append("{\"public\":").Append(c.IsPublic ? "true" : "false")
                  .Append(",\"params\":[");
                for (int i = 0; i < cps.Length; i++)
                {
                    if (i > 0) sb.Append(',');
                    sb.Append(Json.String(cps[i].ParameterType.Name));
                }
                // The FULL names too. A short name cannot tell
                // System.Nullable<int> from Il2CppSystem.Nullable<int>, and the
                // two need completely different argument binding — reading the
                // short name and assuming the managed one cost a failed
                // dispatch on CheckroomArtifactCmd.
                sb.Append("],\"paramTypes\":[");
                for (int i = 0; i < cps.Length; i++)
                {
                    if (i > 0) sb.Append(',');
                    sb.Append(Json.String(cps[i].ParameterType.FullName ?? cps[i].ParameterType.Name));
                }
                // Two Booleans side by side say nothing by type; the names do.
                sb.Append("],\"paramNames\":[");
                for (int i = 0; i < cps.Length; i++)
                {
                    if (i > 0) sb.Append(',');
                    sb.Append(Json.String(cps[i].Name ?? ""));
                }
                sb.Append("]}");
            }
            sb.Append("],\"methods\":[");
            bool first = true;
            const BindingFlags flags = BindingFlags.Public | BindingFlags.NonPublic |
                                       BindingFlags.Instance | BindingFlags.Static | BindingFlags.DeclaredOnly;
            foreach (var m in type.GetMethods(flags))
            {
                if (m.IsSpecialName) continue; // skip property get_/set_ accessors
                var ps = m.GetParameters();
                if (!first) sb.Append(',');
                first = false;
                sb.Append("{\"name\":").Append(Json.String(m.Name))
                  .Append(",\"static\":").Append(m.IsStatic ? "true" : "false")
                  .Append(",\"ret\":").Append(Json.String(m.ReturnType.Name))
                  .Append(",\"params\":[");
                for (int i = 0; i < ps.Length; i++)
                {
                    if (i > 0) sb.Append(',');
                    sb.Append(Json.String(ps[i].ParameterType.Name));
                }
                sb.Append("]}");
            }
            sb.Append("]}");
            return sb.ToString();
        }

        /// <summary>Scalar values inline; anything else as a marker or null.</summary>
        private static string Render(object owner, PropertyInfo prop)
        {
            // A field whose type is a GENERIC PARAMETER is read at its il2cpp
            // offset instead of through the interop getter, which hands such a
            // field back boxed and used to render as the box's own ADDRESS:
            // every entry of a Dictionary<int,int> reported one identical
            // number for key AND value, while the plain hashCode beside them
            // read fine (BACKLOG A15). An address does not look wrong, which is
            // exactly why it cost a relic ladder.
            //
            // Narrow on purpose: only a property DECLARED on a generic type,
            // only when the offset read yields a primitive. Everything else
            // takes the getter, so no ordinary read changes shape.
            if (IsGenericInstantiation(prop.DeclaringType)
                && Il2CppPointerOf(owner) is IntPtr self && self != IntPtr.Zero
                && Il2CppUi.ReadPrimitiveField(self, prop.Name, prop.PropertyType.IsEnum)
                    is object direct)
            {
                // An enum-typed key reads back as its underlying integer; the
                // declared type is what turns it into the NAME a reader wants.
                if (prop.PropertyType.IsEnum)
                {
                    try
                    {
                        object boxed = Enum.ToObject(prop.PropertyType, Convert.ToInt64(direct));
                        string name = Enum.GetName(prop.PropertyType, boxed);
                        return name != null ? Json.String(name) : Json.Number(Convert.ToDouble(direct));
                    }
                    catch { /* an unnamed value falls through to the number */ }
                }
                if (TryScalar(direct, out string offsetJson)) return offsetJson;
            }

            object value;
            try { value = prop.GetValue(owner); }
            catch (Exception ex)
            {
                // An EMPTY il2cpp Nullable NREs in its own getter — by
                // construction, not by failure. Reporting that as "<threw: …>"
                // is worse than useless: it reads as a broken probe where the
                // truth is simply "this value is absent", and it is how a
                // leader skill with no Faction scope looked like one we could
                // not read (C15). Narrow on purpose — only a nullable, only an
                // NRE; anything else still surfaces as the fault it is.
                if (prop.PropertyType.Name.StartsWith("Nullable")
                    && ex.GetBaseException() is NullReferenceException)
                    return "null";
                return Json.String("<threw: " + ex.GetBaseException().Message + ">");
            }

            if (TryScalar(value, out string json)) return json;
            return Json.String("<" + value.GetType().Name + ">");
        }

        /// <summary>Whether a type is a CLOSED generic instantiation — the shape
        /// whose fields can be typed by a generic parameter (a dictionary's
        /// Entry, a KeyValuePair). A plain class never is.</summary>
        private static bool IsGenericInstantiation(Type type)
            => type != null && type.IsGenericType;

        /// <summary>The il2cpp object behind an interop wrapper, or Zero. Only a
        /// real game object has one; a plain managed value does not.</summary>
        private static IntPtr Il2CppPointerOf(object owner)
        {
            if (owner == null) return IntPtr.Zero;
            try
            {
                return Reflect.Property(owner.GetType(), "Pointer")?.GetValue(owner) is IntPtr p
                    ? p
                    : IntPtr.Zero;
            }
            catch { return IntPtr.Zero; }
        }

        /// <summary>
        /// Renders a value as JSON if it is scalar-like: primitives, strings,
        /// enums (by name/number), and interop Nullable wrappers (unwrapped —
        /// callers need e.g. a quest's nullable group id as a value, not a
        /// type marker).
        /// </summary>
        internal static bool TryScalar(object value, out string json)
        {
            if (value == null)
            {
                json = "null";
                return true;
            }
            switch (value)
            {
                case bool b: json = b ? "true" : "false"; return true;
                case string s: json = Json.String(s); return true;
                case double d: json = Json.Number(d); return true;
                case float f: json = Json.Number(f); return true;
                case sbyte or byte or short or ushort or int or uint or long or ulong:
                    json = Json.Number(Convert.ToDouble(value));
                    return true;
            }
            var type = value.GetType();
            if (type.IsEnum)
            {
                json = Json.String(value.ToString());
                return true;
            }
            if (type.Name.StartsWith("Nullable"))
            {
                try
                {
                    // il2cpp boxes Nullable<T> as null-or-boxed-T, so a non-null
                    // interop Nullable wrapper usually POINTS AT a boxed T — its
                    // own HasValue/Value accessors misread that layout (see
                    // SkillStatic.TryNullableFixed). Decode the boxed primitive
                    // directly; a genuinely boxed nullable falls through to the
                    // accessors below.
                    // An EMPTY nullable boxes as a null pointer. Say so: the
                    // accessors below throw NRE on it, and the caller then gets
                    // "<threw: …>" for what is simply an absent value.
                    if (type.GetProperty("Pointer")?.GetValue(value) is IntPtr nptr
                        && nptr == IntPtr.Zero)
                    {
                        json = "null";
                        return true;
                    }
                    if (type.GetProperty("Pointer")?.GetValue(value) is IntPtr bptr
                        && bptr != IntPtr.Zero)
                    {
                        // A boxed ENUM presents its OWN class, so it matches none
                        // of the primitive cases below and used to fall through to
                        // the accessors, which misread the layout and left the
                        // value stringified as a process ADDRESS. Those addresses
                        // move every launch, which is what buries real drift in a
                        // corpus re-dump (BACKLOG G3) and what hid a leader
                        // skill's Area/Element/Faction scope (C15). Interop enums
                        // are real .NET enums, so the generic argument names it.
                        Type arg = type.IsGenericType ? type.GetGenericArguments()[0] : null;
                        if (arg != null && arg.IsEnum)
                        {
                            int raw = Marshal.ReadInt32(bptr + Il2CppAbi.BoxedValueOffset);
                            string name = Enum.GetName(arg, Enum.ToObject(arg, raw));
                            json = name != null ? Json.String(name) : Json.Number(raw);
                            return true;
                        }
                        switch (Il2CppUi.ClassName(Il2CppUi.ClassOf(bptr)))
                        {
                            case "Int32":
                                json = Json.Number(Marshal.ReadInt32(bptr + Il2CppAbi.BoxedValueOffset));
                                return true;
                            case "Int64":
                                json = Json.Number(Marshal.ReadInt64(bptr + Il2CppAbi.BoxedValueOffset));
                                return true;
                            case "Boolean":
                                json = Marshal.ReadByte(bptr + Il2CppAbi.BoxedValueOffset) != 0
                                    ? "true" : "false";
                                return true;
                            case "Single":
                                json = Json.Number(BitConverter.ToSingle(
                                    BitConverter.GetBytes(Marshal.ReadInt32(bptr + Il2CppAbi.BoxedValueOffset)), 0));
                                return true;
                            case "Double":
                                json = Json.Number(BitConverter.ToDouble(
                                    BitConverter.GetBytes(Marshal.ReadInt64(bptr + Il2CppAbi.BoxedValueOffset)), 0));
                                return true;
                        }
                    }

                    var hasValue = type.GetProperty("hasValue") ?? type.GetProperty("HasValue");
                    if (hasValue != null && hasValue.GetValue(value) is bool has)
                    {
                        if (!has)
                        {
                            json = "null";
                            return true;
                        }
                        object inner = (type.GetProperty("value") ?? type.GetProperty("Value"))
                            ?.GetValue(value);
                        if (!ReferenceEquals(inner, value)) return TryScalar(inner, out json);
                    }
                }
                catch { /* unreadable nullable — fall through to marker */ }
            }
            json = null;
            return false;
        }

        internal static object Read(object target, string property)
        {
            if (target == null) return null;
            try
            {
                return Reflect.Property(target.GetType(), property)?.GetValue(target);
            }
            catch { return null; }
        }

        /// <summary>Element <paramref name="idx"/> of a list/array via its <c>get_Item</c>.</summary>
        private static object IndexAt(object target, int idx)
        {
            if (target == null) return null;
            try
            {
                var getItem = target.GetType().GetMethod("get_Item", new[] { typeof(int) });
                return getItem?.Invoke(target, new object[] { idx });
            }
            catch { return null; }
        }

        /// <summary>
        /// One JSON object over a static-data list: <paramref name="entry"/>
        /// writes a record's <c>"key":value</c>, or returns false having
        /// written nothing. A record the game cannot hand over is left out.
        /// </summary>
        private static string StaticMap(object list, int capacity, Func<object, StringBuilder, bool> entry)
        {
            var t = list.GetType();
            var countProp = t.GetProperty("Count", BindingFlags.Instance | BindingFlags.Public);
            var getItem = t.GetMethod("get_Item", new[] { typeof(int) });
            if (countProp == null || getItem == null) return Json.Error("unexpected list shape");

            int count = Convert.ToInt32(countProp.GetValue(list));
            var sb = new StringBuilder(capacity);
            sb.Append('{');
            bool first = true;
            for (int i = 0; i < count; i++)
            {
                object el;
                try { el = getItem.Invoke(list, new object[] { i }); }
                catch { continue; }
                if (el == null) continue;

                int before = sb.Length;
                if (!first) sb.Append(',');
                if (entry(el, sb)) first = false;
                else sb.Length = before;
            }
            sb.Append('}');
            return sb.ToString();
        }

        /// <summary>
        /// Builds the effect-name map (EffectTypeId -> display name) from static
        /// data: <c>StaticData.EffectData.EffectTypes[i]</c> → id + Name.DefaultValue.
        /// Read-only; the caller caches it (static data doesn't change at runtime).
        /// </summary>
        public static string EffectNames()
        {
            object app = GameProbe.AppModel()
                ?? throw new InvalidOperationException("app model unavailable");
            object list = ReadPath(app, GameSurface.Str("staticData.effectTypesPath"));
            if (list == null) return "{}";

            string idField = GameSurface.Str("staticData.idField");
            string kindField = GameSurface.Str("staticData.effectKindField");
            string categoryField = GameSurface.Str("staticData.effectCategoryField");
            string familyField = GameSurface.Str("staticData.effectFamilyField");

            return StaticMap(list, 4096, (el, sb) =>
            {
                // EffectType has no localized Name; KindId (enum, e.g. "Stun",
                // "Weaken") is the display name, and Category marks buff/debuff.
                // StatusEffectFamily is the ICON key and the more specific
                // label — the relic shield is KindId "Shield" but family
                // "MagmaShield", which is the sprite the game actually draws.
                object idObj = Read(el, idField);
                object kind = Read(el, kindField);
                object category = Read(el, categoryField);
                object family = Read(el, familyField);
                if (idObj == null || kind == null) return false;

                sb.Append(Json.String(Convert.ToString(idObj)))
                  .Append(":{\"name\":")
                  .Append(Json.String(Convert.ToString(kind)))
                  .Append(",\"family\":")
                  .Append(Json.String(family == null ? null : Convert.ToString(family)))
                  .Append(",\"category\":")
                  .Append(Json.String(Convert.ToString(category)))
                  .Append('}');
                return true;
            });
        }

        /// <summary>
        /// Builds the skill-name map (SkillTypeId -> display name) from static
        /// data: <c>StaticData.SkillData.SkillTypes[i]</c> → Id + Name.DefaultValue.
        /// This is the reliable, complete source — battle-time per-skill reads only
        /// caught a handful. Read-only; the caller caches it.
        /// </summary>
        public static string SkillNames()
        {
            object app = GameProbe.AppModel()
                ?? throw new InvalidOperationException("app model unavailable");
            object list = ReadPath(app, GameSurface.Str("staticData.skillTypesPath"));
            if (list == null) return "{}";

            string idField = GameSurface.Str("staticData.idField");
            string nameField = GameSurface.Str("staticData.skillNameField");

            return StaticMap(list, 1 << 16, (el, sb) =>
            {
                object idObj = Read(el, idField);
                if (idObj == null) return false;
                object nameKey = Read(el, nameField);
                string name = LocalizeKey(app, nameKey) ?? Convert.ToString(idObj);
                if (string.IsNullOrEmpty(name)) return false;

                sb.Append(Json.String(Convert.ToString(idObj)))
                  .Append(':')
                  .Append(Json.String(name));
                return true;
            });
        }

        /// <summary>
        /// Builds the skill-description map (SkillTypeId -> localized tooltip
        /// text) from static data — like <see cref="SkillNames"/>, but over the
        /// Description l10n key. <paramref name="ids"/> (comma list) limits the
        /// output; empty = every skill. Descriptions keep the game's own
        /// markup/placeholders — display code decides how to render them.
        /// Read-only; the caller caches it (static data).
        /// </summary>
        public static string SkillDescriptions(string ids)
        {
            object app = GameProbe.AppModel()
                ?? throw new InvalidOperationException("app model unavailable");
            object list = ReadPath(app, GameSurface.Str("staticData.skillTypesPath"));
            if (list == null) return "{}";

            string idField = GameSurface.Str("staticData.idField");
            string descField = GameSurface.Str("staticData.skillDescriptionField");

            HashSet<long> wanted = null;
            if (!string.IsNullOrEmpty(ids))
            {
                wanted = new HashSet<long>();
                foreach (var part in ids.Split(','))
                    if (long.TryParse(part.Trim(), out long id)) wanted.Add(id);
            }

            return StaticMap(list, 1 << 20, (el, sb) =>
            {
                object idObj = Read(el, idField);
                if (idObj == null) return false;
                if (wanted != null && !wanted.Contains(Convert.ToInt64(idObj))) return false;
                string text = LocalizeKey(app, Read(el, descField));
                if (string.IsNullOrEmpty(text)) return false;

                sb.Append(Json.String(Convert.ToString(idObj)))
                  .Append(':')
                  .Append(Json.String(text));
                return true;
            });
        }

        /// <summary>
        /// Builds the hero-name map (HeroTypeId -> {name, short}) from static
        /// data, LOCALIZED via the Localizer — the baked DefaultValues are
        /// placeholders for many champions ("Hero {id} short name"), so display
        /// names must come from here. Only Id/Name/ShortName getters are touched
        /// (a blind HeroType dump hard-crashes il2cpp — see the SSOT's
        /// _heroNamesComment). Read-only; the caller caches it.
        /// </summary>
        public static string HeroNames()
        {
            object app = GameProbe.AppModel()
                ?? throw new InvalidOperationException("app model unavailable");
            object list = ReadPath(app, GameSurface.Str("staticData.heroTypesPath"));
            if (list == null) return "{}";

            string idField = GameSurface.Str("staticData.idField");
            string nameField = GameSurface.Str("staticData.heroType.nameField");
            string shortField = GameSurface.Str("staticData.heroType.shortNameField");

            return StaticMap(list, 1 << 18, (el, sb) =>
            {
                object idObj = Read(el, idField);
                if (idObj == null) return false;
                string name = LocalizeKey(app, Read(el, nameField));
                string shortName = LocalizeKey(app, Read(el, shortField));
                if (name == null && shortName == null) return false;

                sb.Append(Json.String(Convert.ToString(idObj))).Append(":{\"name\":")
                  .Append(name != null ? Json.String(name) : "null")
                  .Append(",\"short\":")
                  .Append(shortName != null ? Json.String(shortName) : "null")
                  .Append('}');
                return true;
            });
        }

        /// <summary>
        /// Generic localized-name map over ANY static-data list the SSOT names:
        /// <c>/static-names?key=staticData.blessingsPath&amp;fields=Name,Description</c>
        /// → <c>{"&lt;id&gt;":{"_key":"LightOrbs","Name":"…",…}}</c>. The record
        /// id becomes the map key — enums by their NUMERIC value (with the enum
        /// name in <c>_key</c>), so battle-side int ids (e.g. BlessingId,
        /// setKindId) join directly. <paramref name="idFieldOverride"/> serves
        /// records whose id member is not the SSOT default (ArtifactSetInfo
        /// keys on ArtifactSetKindId); the caller sources it from the SSOT.
        /// Each requested field is a SharedLTextKey localized like the other
        /// name maps. New lists need only an SSOT entry, not a plugin change.
        /// Read-only; caller caches.
        /// </summary>
        public static string StaticNames(string key, string fields, string idFieldOverride)
        {
            if (string.IsNullOrEmpty(key) || !key.StartsWith("staticData."))
                throw new ArgumentException("key must be a staticData.* schema path");
            if (string.IsNullOrEmpty(fields))
                throw new ArgumentException("fields is required (comma list of l10n-key members)");

            object app = GameProbe.AppModel()
                ?? throw new InvalidOperationException("app model unavailable");
            object list = ReadPath(app, GameSurface.Str(key));
            if (list == null) return "{}";

            string idField = string.IsNullOrEmpty(idFieldOverride)
                ? GameSurface.Str("staticData.idField")
                : idFieldOverride;
            string[] fieldList = fields.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);

            return StaticMap(list, 1 << 14, (el, sb) =>
            {
                object idObj = Read(el, idField);
                if (idObj == null) return false;
                long id;
                string enumKey = null;
                try
                {
                    if (idObj.GetType().IsEnum) enumKey = idObj.ToString();
                    id = Convert.ToInt64(idObj);
                }
                catch { return false; }

                sb.Append(Json.String(Convert.ToString(id))).Append(":{");
                sb.Append("\"_key\":").Append(enumKey != null ? Json.String(enumKey) : "null");
                foreach (string field in fieldList)
                {
                    string text = LocalizeKey(app, Read(el, field));
                    sb.Append(',').Append(Json.String(field)).Append(':')
                      .Append(text != null ? Json.String(text) : "null");
                }
                sb.Append('}');
                return true;
            });
        }

        /// <summary>
        /// Diagnostic: reports what <c>Localizer.Localize(key, storage)</c> returns for
        /// a given l10n key across every storage, plus the storage-enum shape. Used to
        /// work out why some names don't localize. Read-only.
        /// </summary>
        public static string LocalizeDebug(string key)
        {
            object app = GameProbe.AppModel() ?? throw new InvalidOperationException("app model unavailable");
            object loc = Read(app, GameSurface.Str("staticData.localization.localizerField"));
            var sb = new StringBuilder(1024);
            sb.Append("{\"key\":").Append(Json.String(key));
            if (loc == null) { sb.Append(",\"error\":\"no localizer\"}"); return sb.ToString(); }

            MethodInfo method = null;
            Array storages = null;
            string enumName = null;
            string localizeMethod = GameSurface.Str("staticData.localization.localizeMethod");
            foreach (var m in loc.GetType().GetMethods(
                         BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic))
            {
                if (m.Name != localizeMethod || m.ReturnType != typeof(string)) continue;
                var ps = m.GetParameters();
                if (ps.Length == 2 && ps[0].ParameterType == typeof(string) && ps[1].ParameterType.IsEnum)
                {
                    method = m;
                    storages = Enum.GetValues(ps[1].ParameterType);
                    enumName = ps[1].ParameterType.FullName;
                    break;
                }
            }
            sb.Append(",\"enum\":").Append(Json.String(enumName));
            sb.Append(",\"methodFound\":").Append(method != null ? "true" : "false");
            sb.Append(",\"results\":{");
            if (method != null && storages != null)
            {
                bool first = true;
                foreach (var storage in storages)
                {
                    string val, err = null;
                    try { val = method.Invoke(loc, new[] { key, storage }) as string; }
                    catch (Exception ex) { val = null; err = ex.GetBaseException().Message; }
                    if (!first) sb.Append(',');
                    first = false;
                    sb.Append(Json.String(Convert.ToString(storage))).Append(':')
                      .Append(err != null ? Json.String("<threw: " + err + ">") : Json.String(val));
                }
            }
            sb.Append("}}");
            return sb.ToString();
        }

        // Resolved once (from the SSOT + reflection): the Localize method, the storage
        // enum values to try, and the localization field/scheme constants. Cached
        // because the static-data name maps call this in a loop.
        private static MethodInfo _localizeMethod;
        private static Array _storageValues;
        private static bool _localizeResolved;
        private static string _locKeyField, _locDefaultField, _locKeyScheme, _locLocalizerField;

        /// <summary>
        /// Resolves a <c>SharedLTextKey</c> to its localized display text via the game's
        /// localizer, trying each localization storage until one yields a real string.
        /// Falls back to the key's baked default — which for many newer champions is
        /// only a placeholder ("Skill 62501 name"), so localization is what gives real
        /// names. All field/method/scheme constants come from the SSOT. Read-only.
        /// </summary>
        private static string LocalizeKey(object app, object lKey)
        {
            if (lKey == null) return null;
            ResolveLocalizationNames();
            string fallback = Convert.ToString(Read(lKey, _locDefaultField));
            string key = Convert.ToString(Read(lKey, _locKeyField));
            if (string.IsNullOrEmpty(key)) return fallback;
            return LocalizeRaw(Read(app, _locLocalizerField), key) ?? fallback;
        }

        private static void ResolveLocalizationNames()
        {
            if (_locKeyField != null) return;
            _locKeyField = GameSurface.Str("staticData.localization.keyField");
            _locDefaultField = GameSurface.Str("staticData.localization.defaultField");
            _locKeyScheme = GameSurface.Str("staticData.localization.keyScheme");
            _locLocalizerField = GameSurface.Str("staticData.localization.localizerField");
        }

        /// <summary>
        /// A raw l10n key through the game's localizer, trying each storage until
        /// one yields real text; null when none does (the key comes back as
        /// itself, empty, or another key). Read-only.
        /// </summary>
        private static string LocalizeRaw(object localizer, string key)
        {
            if (localizer == null || string.IsNullOrEmpty(key)) return null;
            ResolveLocalizationNames();
            if (!_localizeResolved)
            {
                _localizeResolved = true;
                string method = GameSurface.Str("staticData.localization.localizeMethod");
                foreach (var m in localizer.GetType().GetMethods(
                             BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic))
                {
                    if (m.Name != method || m.ReturnType != typeof(string)) continue;
                    var ps = m.GetParameters();
                    if (ps.Length == 2 && ps[0].ParameterType == typeof(string) && ps[1].ParameterType.IsEnum)
                    {
                        _localizeMethod = m;
                        _storageValues = Enum.GetValues(ps[1].ParameterType);
                        break;
                    }
                }
            }

            if (_localizeMethod != null && _storageValues != null)
            {
                foreach (var storage in _storageValues)
                {
                    try
                    {
                        if (_localizeMethod.Invoke(localizer, new[] { key, storage }) is string s
                            && !string.IsNullOrEmpty(s) && s != key && !s.StartsWith(_locKeyScheme))
                            return s;
                    }
                    catch { /* try the next storage */ }
                }
            }
            return null;
        }

        /// <summary>
        /// Many l10n keys in ONE main-thread hop: <c>keys</c> is a newline-separated
        /// list, the answer <c>{"culture":"de-DE","texts":{key: text|null}}</c> — the
        /// client's language as the game reports it (SSOT <c>gameNames.culturePath</c>)
        /// and each key's text in it (null = the game has none). No keys = the
        /// culture alone, which is how the app notices a language change cheaply.
        /// The caller keeps a batch small: each key is one Localize call. Read-only.
        /// </summary>
        public static string LocalizeMany(string keys)
        {
            object app = GameProbe.AppModel()
                ?? throw new InvalidOperationException("app model unavailable");
            ResolveLocalizationNames();
            object culture = ReadPath(app, GameSurface.Str("gameNames.culturePath"));
            var sb = new StringBuilder(4096);
            sb.Append("{\"culture\":").Append(Json.String(culture == null ? null : Convert.ToString(culture)));
            sb.Append(",\"texts\":{");
            object localizer = Read(app, _locLocalizerField);
            bool first = true;
            foreach (string raw in (keys ?? "").Split('\n'))
            {
                string key = raw.Trim();
                if (key.Length == 0) continue;
                if (!first) sb.Append(',');
                first = false;
                sb.Append(Json.String(key)).Append(':').Append(Json.String(LocalizeRaw(localizer, key)));
            }
            sb.Append("}}");
            return sb.ToString();
        }

        /// <summary>
        /// Walks a dotted path with optional <c>#N</c> index segments from a
        /// root — the same path language the inspect/call endpoints speak,
        /// shared with the multi-arg static invoke's model-path arguments.
        /// Null on any missing hop.
        ///
        /// A step that names no member falls back to a DICTIONARY KEY, exactly
        /// as <see cref="Describe"/> has. Without it the two
        /// surfaces spoke different path languages: /appmodel-inspect resolved
        /// <c>StaticData.StageData.StagesById.2199001</c> to a Stage while the
        /// identical path in an <c>ap:</c> argument spec resolved to null, so a
        /// live object could be READ but never PASSED (found trying
        /// to hand a stage to a transition).
        /// </summary>
        internal static object WalkPath(object root, string path)
        {
            object target = root;
            foreach (string step in path.Split('.'))
            {
                if (step.Length == 0) continue;
                if (target == null) return null;
                target = step[0] == '#' && int.TryParse(step.Substring(1), out int idx)
                    ? IndexAt(target, idx)
                    : (Read(target, step) ?? DictEntryByKey(target, step));
            }
            return target;
        }

        /// <summary>Walks a dotted property path (a.b.c) from a root object, reading
        /// each segment in turn; returns null if any hop is missing.</summary>
        internal static object ReadPath(object root, string dottedPath)
        {
            object cur = root;
            foreach (var seg in dottedPath.Split('.'))
            {
                if (cur == null) return null;
                cur = Read(cur, seg);
            }
            return cur;
        }
    }
}

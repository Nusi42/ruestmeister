using System;
using System.Collections;
using System.Collections.Generic;
using System.Reflection;
using System.Runtime.InteropServices;

namespace Ruestmeister.GameBridge
{
    /// <summary>
    /// Reflection helpers for reading IL2CPP game objects and collections.
    /// Shared by the readers so property access and collection walking have
    /// one definition. Collections are walked defensively: the lazy interop
    /// enumerables don't reflect safely, so lists go through Count + the int
    /// indexer and dictionaries through Keys/Values enumerators.
    /// </summary>
    internal static class Reflect
    {
        /// <summary>
        /// Resolved properties by (type, name). Property lookup is by far the
        /// hottest reflection path in the bridge — /artifacts alone reads ~20
        /// properties on each of thousands of pieces, and Type.GetProperty
        /// re-resolves every one of them. A type's property set cannot change
        /// at runtime, so the answer (including a null "no such property") is
        /// cacheable for the process's life. Keyed by Type so two game types
        /// sharing a property name stay distinct.
        /// </summary>
        private static readonly Dictionary<(Type, string), PropertyInfo> PropertyCache =
            new Dictionary<(Type, string), PropertyInfo>();

        /// <summary>
        /// A public instance property by name, tolerant of redeclared
        /// ("new"-hidden) properties: when a type declares a property that
        /// hides a base declaration of the same name, <c>Type.GetProperty</c>
        /// throws <c>AmbiguousMatchException</c> — here the declaration on the
        /// most-derived type wins instead. The game grew such a pair
        /// (AllianceWrapper.Appearance) in a game update, which silently
        /// nulled every read through it.
        /// </summary>
        public static PropertyInfo Property(Type type, string name)
        {
            if (type == null) return null;
            var key = (type, name);
            // Every caller is already on the game's main thread (the readers
            // run inside OnMainThread), so a plain dictionary is enough.
            if (PropertyCache.TryGetValue(key, out var cached)) return cached;

            const BindingFlags flags = BindingFlags.Instance | BindingFlags.Public;
            PropertyInfo found;
            try
            {
                found = type.GetProperty(name, flags);
            }
            catch (AmbiguousMatchException)
            {
                PropertyInfo best = null;
                foreach (var p in type.GetProperties(flags))
                {
                    if (p.Name != name) continue;
                    if (best == null || best.DeclaringType.IsAssignableFrom(p.DeclaringType))
                        best = p;
                }
                found = best;
            }
            PropertyCache[key] = found;
            return found;
        }

        /// <summary>Reads a public instance property by name; null-safe throughout.</summary>
        public static object Get(object target, string property)
        {
            if (target == null) return null;
            try
            {
                return Property(target.GetType(), property)?.GetValue(target);
            }
            catch { return null; }
        }

        public static int Int(object v)
        {
            if (v == null) return 0;
            try { return Convert.ToInt32(v); }
            catch { return 0; }
        }

        public static int IntOf(object target, string property) => Int(Get(target, property));

        public static bool BoolOf(object target, string property)
            => Get(target, property) is bool b && b;

        /// <summary>
        /// A property's value as a string (enum members render as their NAME,
        /// which is what a RelicRank is wanted for), or null when absent.
        /// </summary>
        public static string StringOf(object target, string property)
        {
            object v = Get(target, property);
            return v?.ToString();
        }

        /// <summary>
        /// A <c>Nullable&lt;bool&gt;</c> property, false when absent or unset —
        /// the bool twin of <see cref="NullableInt"/>, and it exists for the
        /// same reason: il2cpp boxes a PRESENT nullable as a boxed primitive,
        /// so the wrapper's HasValue/Value accessors read garbage off it.
        /// </summary>
        public static bool NullableBool(object target, string property)
        {
            object v = Get(target, property);
            if (v == null) return false;
            if (v is bool plain) return plain;
            if (v.GetType().Name.StartsWith("Nullable"))
            {
                try
                {
                    if (v.GetType().GetProperty("Pointer")?.GetValue(v) is IntPtr ptr
                        && ptr != IntPtr.Zero)
                        return Marshal.ReadByte(ptr + Il2CppAbi.BoxedValueOffset) != 0;
                }
                catch { }
                if (Get(v, "HasValue") is bool has && !has) return false;
                return Get(v, "Value") is bool inner && inner;
            }
            return false;
        }

        /// <summary>
        /// Walks a dotted member path from a root ("Relics.RelicsData.Relics"),
        /// null as soon as a step misses. The path itself always comes from the
        /// SSOT — this only walks it.
        /// </summary>
        public static object Path(object root, string dotted)
        {
            object cur = root;
            if (string.IsNullOrEmpty(dotted)) return cur;
            foreach (string step in dotted.Split('.'))
            {
                if (cur == null) return null;
                cur = GetAny(cur, step);
            }
            return cur;
        }

        /// <summary>
        /// Reads a property that may be a <c>Nullable&lt;T&gt;</c>, yielding
        /// its value or 0. il2cpp boxes a PRESENT Nullable&lt;T&gt; as a boxed
        /// T — the interop wrapper's HasValue/Value accessors apply
        /// Nullable-layout offsets to that pointer and read garbage (the trap
        /// documented in Inspector.TryScalar; it made every artifact's
        /// AscendLevel read as 0), so the boxed primitive is read at the
        /// boxed-value offset first. Managed nullables fall through to the
        /// accessors.
        /// </summary>
        public static long NullableInt(object target, string property)
        {
            object v = Get(target, property);
            if (v == null) return 0;
            if (v.GetType().Name.StartsWith("Nullable"))
            {
                try
                {
                    if (v.GetType().GetProperty("Pointer")?.GetValue(v) is IntPtr ptr
                        && ptr != IntPtr.Zero)
                    {
                        switch (Il2CppUi.ClassName(Il2CppUi.ClassOf(ptr)))
                        {
                            case "Int32": return Marshal.ReadInt32(ptr + Il2CppAbi.BoxedValueOffset);
                            case "Int64": return Marshal.ReadInt64(ptr + Il2CppAbi.BoxedValueOffset);
                            // Enums box as their OWN class (a Nullable<BlessingId>
                            // presents "BlessingId") with the underlying Int32 at
                            // the same boxed-value offset (live find —
                            // the accessor fallback read garbage for these too).
                            default: return Marshal.ReadInt32(ptr + Il2CppAbi.BoxedValueOffset);
                        }
                    }
                }
                catch { }
                if (Get(v, "HasValue") is bool has && !has) return 0;
                v = Get(v, "Value");
            }
            return Int(v);
        }

        /// <summary>Instance property OR field by name (interop view-model
        /// members are often plain fields, e.g. a StringProperty).</summary>
        public static object GetAny(object target, string name)
        {
            if (target == null) return null;
            object viaProp = Get(target, name);
            if (viaProp != null) return viaProp;
            try
            {
                return target.GetType()
                    .GetField(name, BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic)
                    ?.GetValue(target);
            }
            catch { return null; }
        }

        /// <summary>
        /// A resolver for <c>equipment.One(int id)</c> (artifact-by-id lookup),
        /// or null when the method is unavailable. Failures per id yield null
        /// rather than throwing.
        /// </summary>
        public static Func<int, object> OneResolver(object equipment)
        {
            if (equipment == null) return null;
            var m = equipment.GetType().GetMethod(
                "One", BindingFlags.Instance | BindingFlags.Public,
                null, new[] { typeof(int) }, null);
            if (m == null) return null;
            return id =>
            {
                try { return m.Invoke(equipment, new object[] { id }); }
                catch { return null; }
            };
        }

        /// <summary>
        /// A collection's own single-argument <c>Add</c>, or null when the
        /// type has none. Shared by every DTO builder here (the seller's
        /// storage list, the equipper's bulk-activate moves and its
        /// bulk-deactivate id list), because the method is also how the
        /// ELEMENT TYPE is learned — <c>Add</c>'s parameter says what the list
        /// holds, so no SSOT name is needed for it and none can drift.
        /// </summary>
        public static MethodInfo AddMethod(Type listType)
        {
            if (listType == null) return null;
            foreach (var m in listType.GetMethods(BindingFlags.Public | BindingFlags.Instance))
                if (m.Name == "Add" && m.GetParameters().Length == 1) return m;
            return null;
        }

        /// <summary>Iterates a List/array by Count + int indexer.</summary>
        public static IEnumerable IndexList(object list)
        {
            if (list == null) yield break;
            int count = IntOf(list, "Count");
            var indexer = list.GetType().GetProperty("Item", new[] { typeof(int) });
            if (indexer == null) yield break;
            for (int i = 0; i < count; i++)
            {
                object item = null;
                try { item = indexer.GetValue(list, new object[] { i }); }
                catch { }
                if (item != null) yield return item;
            }
        }

        /// <summary>Iterates a Dictionary's Keys via its enumerator.</summary>
        public static IEnumerable DictKeys(object dict) => Enumerate(Get(dict, "Keys"));

        /// <summary>Iterates a Dictionary's Values via its enumerator.</summary>
        public static IEnumerable DictValues(object dict) => Enumerate(Get(dict, "Values"));

        /// <summary>Iterates a Dictionary's (Key, Value) entries via its enumerator.</summary>
        public static IEnumerable<(object Key, object Value)> DictEntries(object dict)
        {
            foreach (object entry in Enumerate(dict))
            {
                if (entry == null) continue;
                yield return (Get(entry, "Key"), Get(entry, "Value"));
            }
        }

        /// <summary>Reflection-driven enumeration of an interop enumerable.</summary>
        public static IEnumerable Enumerate(object source)
        {
            if (source == null) yield break;
            var getEnumerator = source.GetType().GetMethod("GetEnumerator", Type.EmptyTypes);
            if (getEnumerator == null) yield break;
            object e;
            try { e = getEnumerator.Invoke(source, null); }
            catch { yield break; }
            if (e == null) yield break;
            var moveNext = e.GetType().GetMethod("MoveNext", Type.EmptyTypes);
            var current = e.GetType().GetProperty("Current");
            if (moveNext == null || current == null) yield break;
            while (true)
            {
                object more;
                try { more = moveNext.Invoke(e, null); }
                catch { yield break; }
                if (more is not bool ok || !ok) yield break;
                object value = null;
                try { value = current.GetValue(e); }
                catch { }
                if (value != null) yield return value;
            }
        }
    }
}

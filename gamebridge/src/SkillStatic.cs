using System;
using System.Collections.Generic;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;

namespace Ruestmeister.GameBridge
{
    /// <summary>
    /// Bulk dump of skill static data (<c>StaticData.SkillData.SkillTypes</c>) for
    /// the damage engine and the reusable corpus tooling
    /// (<c>scripts/dump-skills.mjs</c> → docs/reference/data/skill-formulas.json).
    ///
    /// The dump is a GENERIC reflection tree walk: member names come from the
    /// records themselves, so this file contains no game field literals — the
    /// distiller maps the raw dump into our own schema using the SSOT's
    /// <c>staticData.skillType</c> field names. The only game-specific inputs are
    /// the SSOT list path, id field, and the fixed-point spec (Q32.32 — values
    /// render as plain JSON numbers). Read-only.
    /// </summary>
    internal static class SkillStatic
    {
        // Interop plumbing properties every Il2CppInterop wrapper exposes —
        // runtime artifacts, not game data, so a fixed skip set is fine here.
        private static readonly HashSet<string> InteropNoise = new HashSet<string>
        {
            "ObjectClass", "Pointer", "WasCollected",
        };

        private const int MaxListItems = 64;
        // 7, not 6: an applied effect's Protection (skill → effects → params →
        // ApplyStatusEffectParams → StatusEffectInfos → [i] → Protection → Mode)
        // sat one level past 6 and came out as the bare type name.
        private const int MaxDepth = 7;

        /// <summary>
        /// <c>/skill-types?ids=100,200</c> (exact ids) or
        /// <c>/skill-types?from=0&amp;count=200</c> (index window, count capped).
        /// Returns <c>{"total":N,"items":[...]}</c> — one generic record per skill.
        /// </summary>
        public static string SkillTypes(string ids, string from, string count)
            => StaticList("staticData.skillTypesPath", ids, from, count, null);

        /// <summary>
        /// <c>/static-list?key=staticData.heroTypesPath&amp;from=&amp;count=&amp;fields=A,B</c> —
        /// same generic dump over ANY static-data list the SSOT names. `key` is a
        /// game-surface.json schema path whose value is the list's model path, so
        /// new lists need only an SSOT entry, not a plugin change. `fields`
        /// (comma list of property names, values from the SSOT) LIMITS the dump
        /// to those members — required for record types with property getters
        /// that hard-crash il2cpp when walked blindly (HeroType killed the game
        /// on a full dump; access violations are uncatchable, so a
        /// whitelist is the only protection).
        /// </summary>
        public static string StaticList(string key, string ids, string from, string count, string fields)
        {
            if (string.IsNullOrEmpty(key) || !key.StartsWith("staticData."))
                throw new ArgumentException("key must be a staticData.* schema path");
            object app = GameProbe.AppModel()
                ?? throw new InvalidOperationException("app model unavailable");
            object list = Inspector.ReadPath(app, GameSurface.Str(key))
                ?? throw new InvalidOperationException("static data list unavailable");

            var t = list.GetType();
            var countProp = t.GetProperty("Count", BindingFlags.Instance | BindingFlags.Public)
                ?? throw new InvalidOperationException("unexpected list shape");
            var getItem = t.GetMethod("get_Item", new[] { typeof(int) })
                ?? throw new InvalidOperationException("unexpected list shape");
            int total = Convert.ToInt32(countProp.GetValue(list));

            HashSet<long> wanted = null;
            if (!string.IsNullOrEmpty(ids))
            {
                wanted = new HashSet<long>();
                foreach (var part in ids.Split(','))
                    if (long.TryParse(part.Trim(), out long id)) wanted.Add(id);
            }
            int fromIdx = 0, take = 200;
            if (!string.IsNullOrEmpty(from)) int.TryParse(from, out fromIdx);
            if (!string.IsNullOrEmpty(count)) int.TryParse(count, out take);
            take = Math.Min(Math.Max(take, 1), 500);

            string idField = GameSurface.Str("staticData.idField");
            var fx = FixedSpec.Load();
            string[] fieldList = string.IsNullOrEmpty(fields)
                ? null
                : fields.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);

            var sb = new StringBuilder(1 << 20);
            sb.Append("{\"total\":").Append(total).Append(",\"items\":[");
            bool first = true;
            int emitted = 0;
            for (int i = wanted != null ? 0 : fromIdx; i < total; i++)
            {
                if (wanted == null && emitted >= take) break;
                object el;
                try { el = getItem.Invoke(list, new object[] { i }); }
                catch { continue; }
                if (el == null) continue;
                if (wanted != null)
                {
                    object idObj = Inspector.Read(el, idField);
                    if (idObj == null || !wanted.Contains(Convert.ToInt64(idObj))) continue;
                }
                if (!first) sb.Append(',');
                first = false;
                if (fieldList != null) DumpProjection(sb, el, fieldList, fx);
                else DumpValue(sb, el, MaxDepth, fx);
                emitted++;
                if (wanted != null && emitted >= wanted.Count) break;
            }
            sb.Append("]}");
            return sb.ToString();
        }

        /// <summary>Only the whitelisted members of a record (shallow objects
        /// like l10n keys still render); nothing else is touched.</summary>
        private static void DumpProjection(StringBuilder sb, object el, string[] fieldList, in FixedSpec fx)
        {
            sb.Append("{\"__type\":").Append(Json.String(el.GetType().Name));
            foreach (string name in fieldList)
            {
                object value = Inspector.Read(el, name);
                sb.Append(',').Append(Json.String(name)).Append(':');
                DumpValue(sb, value, 2, fx);
            }
            sb.Append('}');
        }

        private readonly struct FixedSpec
        {
            public readonly string TypeName;
            public readonly string RawField;
            public readonly double Scale;
            private FixedSpec(string typeName, string rawField, double scale)
            {
                TypeName = typeName; RawField = rawField; Scale = scale;
            }
            public static FixedSpec Load() => new FixedSpec(
                GameSurface.Str("staticData.fixedPoint.typeName"),
                GameSurface.Str("staticData.fixedPoint.rawField"),
                Math.Pow(2, GameSurface.Int("staticData.fixedPoint.fracBits")));
        }

        /// <summary>Renders any value as JSON: scalars, fixed-point numbers,
        /// int-indexed lists, and objects (public instance props), depth-capped.</summary>
        private static void DumpValue(StringBuilder sb, object value, int depth, in FixedSpec fx)
        {
            if (value == null) { sb.Append("null"); return; }

            var type = value.GetType();

            // The game's deterministic number type → plain JSON number.
            if (type.FullName == fx.TypeName)
            {
                object raw = Inspector.Read(value, fx.RawField);
                sb.Append(raw != null
                    ? Json.Number(Convert.ToInt64(raw) / fx.Scale)
                    : "null");
                return;
            }

            if (Inspector.TryScalar(value, out string scalar))
            {
                // Nullable<Fixed> unwraps to a marker in TryScalar; re-render it here.
                if (scalar != null && scalar.StartsWith("\"<") && TryNullableFixed(value, fx, out string num))
                    sb.Append(num);
                else
                    sb.Append(scalar ?? "null");
                return;
            }
            if (TryNullableFixed(value, fx, out string fixedNum)) { sb.Append(fixedNum); return; }

            if (depth <= 0) { sb.Append(Json.String("<" + type.Name + ">")); return; }

            // Int-indexed collection → JSON array (bounded).
            var countProp = type.GetProperty("Count", BindingFlags.Instance | BindingFlags.Public);
            var getItem = type.GetMethod("get_Item", new[] { typeof(int) });
            if (countProp != null && countProp.PropertyType == typeof(int) && getItem != null)
            {
                int n;
                try { n = (int)countProp.GetValue(value); }
                catch { sb.Append(Json.String("<" + type.Name + ">")); return; }
                sb.Append('[');
                int shown = Math.Min(n, MaxListItems);
                for (int i = 0; i < shown; i++)
                {
                    if (i > 0) sb.Append(',');
                    object item = null;
                    try { item = getItem.Invoke(value, new object[] { i }); }
                    catch { }
                    DumpValue(sb, item, depth - 1, fx);
                }
                sb.Append(']');
                return;
            }

            // Plain object → its public instance properties.
            sb.Append("{\"__type\":").Append(Json.String(type.Name));
            foreach (var prop in type.GetProperties(BindingFlags.Instance | BindingFlags.Public))
            {
                if (prop.GetIndexParameters().Length > 0) continue;
                if (prop.Name.IndexOf('.') >= 0) continue;          // explicit interface impls
                if (prop.Name.StartsWith("_")) continue;             // caches / internals
                if (InteropNoise.Contains(prop.Name)) continue;
                if (prop.PropertyType == typeof(IntPtr)) continue;
                // Delegates carry huge MethodInfo/Type reflection trees. The
                // interop wrappers (Il2CppSystem.Func`2 …) do NOT derive from
                // System.Delegate, so match the BCL type names as well.
                if (typeof(Delegate).IsAssignableFrom(prop.PropertyType)) continue;
                string tn = prop.PropertyType.Name;
                if (tn.StartsWith("Func`") || tn.StartsWith("Action`") || tn == "Action") continue;

                object member;
                try { member = prop.GetValue(value); }
                catch { continue; }                                  // null Nullable<T> throws NRE

                sb.Append(',').Append(Json.String(prop.Name)).Append(':');
                DumpValue(sb, member, depth - 1, fx);
            }
            sb.Append('}');
        }

        /// <summary>
        /// Nullable&lt;Fixed&gt; → its numeric value. il2cpp BOXES a
        /// <c>Nullable&lt;T&gt;</c> as either null (empty — the interop getter
        /// then throws NRE and the member is skipped upstream) or a boxed T,
        /// so the wrapper object's <c>Pointer</c> is really a boxed
        /// <c>Fixed</c> with the payload at the boxed-value offset. The
        /// wrapper's own accessors apply Nullable-layout offsets to that
        /// boxed-T pointer and read past the object — verified live:
        /// every present chance decoded as the same pool-adjacent
        /// garbage (450.5074) through the accessors, while this read gives the
        /// real probabilities. The accessor pair stays as a fallback for a
        /// genuinely boxed nullable (class name check picks the branch).
        /// </summary>
        private static bool TryNullableFixed(object value, in FixedSpec fx, out string json)
        {
            json = null;
            var type = value.GetType();
            if (!type.Name.StartsWith("Nullable")) return false;
            try
            {
                string fixedShort = fx.TypeName.Substring(fx.TypeName.LastIndexOf('.') + 1);
                if (type.GetProperty("Pointer")?.GetValue(value) is IntPtr ptr && ptr != IntPtr.Zero
                    && Il2CppUi.ClassName(Il2CppUi.ClassOf(ptr)) == fixedShort)
                {
                    json = Json.Number(
                        Marshal.ReadInt64(ptr + Il2CppAbi.BoxedValueOffset) / fx.Scale);
                    return true;
                }

                var hasProp = type.GetProperty("hasValue") ?? type.GetProperty("HasValue");
                var valProp = type.GetProperty("value") ?? type.GetProperty("Value");
                if (hasProp == null || valProp == null) return false;
                if (hasProp.GetValue(value) is not bool has) return false;
                if (!has) { json = "null"; return true; }
                object inner = valProp.GetValue(value);
                if (inner == null || inner.GetType().FullName != fx.TypeName) return false;
                object raw = Inspector.Read(inner, fx.RawField);
                if (raw == null) return false;
                json = Json.Number(Convert.ToInt64(raw) / fx.Scale);
                return true;
            }
            catch { return false; }
        }
    }
}

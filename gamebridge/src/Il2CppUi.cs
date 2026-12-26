using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using Il2CppInterop.Runtime.InteropTypes.Arrays;
using UnityEngine;

using static Ruestmeister.GameBridge.Il2Cpp;

namespace Ruestmeister.GameBridge
{
    /// <summary>
    /// Raw IL2CPP helpers for reaching a UI dialog's MVVM context and its
    /// private fields. The managed interop proxy of a dialog component usually
    /// can't see its derived <c>Context</c> property — <c>GetType()</c> returns
    /// the base MonoBehaviour — so UI automation walks the native class
    /// metadata directly: locate <c>get_Context</c>, read a private field by
    /// offset, invoke a method on the resulting context object.
    /// </summary>
    internal static class Il2CppUi
    {

        // ECMA-335 field attributes. STATIC fields' "offset" addresses static
        // storage, NOT an instance — adding it to an instance pointer and
        // dereferencing kills the game (crash lesson #6).
        private const int FieldAttributeStatic = 0x0010;
        private const int FieldAttributeLiteral = 0x0040;

        /// <summary>Whether a field is real per-instance data (not static/const).</summary>
        private static bool IsInstanceField(IntPtr field)
        {
            try
            {
                int flags = il2cpp_field_get_flags(field);
                return (flags & FieldAttributeStatic) == 0 && (flags & FieldAttributeLiteral) == 0;
            }
            catch { return false; }
        }

        // Same SSOT list the view probe uses (ui.dialogContainers) — a dialog
        // family missing from it cannot be inspected or driven at all.
        private static readonly string[] DialogContainers = GameSurface.StrArray("ui.dialogContainers");

        /// <summary>
        /// The native context object of the open dialog named
        /// <paramref name="dialogName"/> whose context class is
        /// <paramref name="contextClassName"/>, or <c>IntPtr.Zero</c> if the
        /// dialog isn't open / the context isn't found.
        /// </summary>
        public static IntPtr DialogContext(string dialogName, string contextClassName)
            => FirstContext(dialogName, contextClassName, out _);

        /// <summary>
        /// The first non-null context on the dialog, whatever its class (for
        /// discovery when the context class name isn't known yet). Its class
        /// name is returned via <paramref name="contextClass"/>.
        /// </summary>
        public static IntPtr AnyDialogContext(string dialogName, out string contextClass)
            => FirstContext(dialogName, null, out contextClass);

        /// <summary>
        /// The context of ANY GameObject — not just one parented under a dialog
        /// container. Same raw route as <see cref="FirstContext"/> and for the
        /// same reason: a managed <c>GetProperty("Context")</c> finds nothing,
        /// because the interop wrapper's <c>GetType()</c> reports the BASE
        /// wrapper class, which has no derived <c>Context</c> property. Scene
        /// objects (clan-boss map pins, for one) are only reachable this way.
        /// <paramref name="deep"/> includes child components.
        /// </summary>
        public static IntPtr ContextOfObject(GameObject go, bool deep, out string contextClass)
        {
            contextClass = null;
            if (go == null) return IntPtr.Zero;

            var components = deep
                ? go.GetComponentsInChildren<MonoBehaviour>(true)
                : go.GetComponents<MonoBehaviour>();
            return FirstContextOf(components, null, out contextClass);
        }

        /// <summary>
        /// Walks the dialog's components for the first one exposing a
        /// <c>get_Context</c> whose result matches <paramref name="classFilter"/>
        /// (any class when the filter is null).
        /// </summary>
        private static IntPtr FirstContext(string dialogName, string classFilter, out string contextClass)
        {
            contextClass = null;
            var go = FindDialog(dialogName);
            if (go == null) return IntPtr.Zero;

            return FirstContextOf(
                go.GetComponentsInChildren<MonoBehaviour>(true), classFilter, out contextClass);
        }

        private static IntPtr FirstContextOf(
            Il2CppInterop.Runtime.InteropTypes.Arrays.Il2CppArrayBase<MonoBehaviour> components,
            string classFilter, out string contextClass)
        {
            contextClass = null;
            foreach (var mono in components)
            {
                if (mono == null) continue;
                IntPtr monoPtr = mono.Pointer;
                if (monoPtr == IntPtr.Zero) continue;

                IntPtr getCtx = FindMethod(il2cpp_object_get_class(monoPtr), "get_Context", 0);
                if (getCtx == IntPtr.Zero) continue;

                IntPtr exc = IntPtr.Zero;
                IntPtr ctx = il2cpp_runtime_invoke(getCtx, monoPtr, IntPtr.Zero, ref exc);
                if (ctx == IntPtr.Zero || exc != IntPtr.Zero) continue;

                string name = ClassName(il2cpp_object_get_class(ctx));
                if (classFilter == null || name == classFilter)
                {
                    contextClass = name;
                    return ctx;
                }
            }
            return IntPtr.Zero;
        }

        /// <summary>
        /// Dumps a context's methods (name + arity) and fields (name, offset,
        /// and the raw int32 at that offset as a value hint — a plain int field
        /// like a displayed power shows its real value; pointer fields show
        /// noise). A discovery aid for wiring UI flows without guessing.
        /// </summary>
        public static string DumpContext(IntPtr ctx) => DumpContext(ctx, false);

        /// <summary>With <paramref name="decodeCells"/>, composite value-type
        /// collection cells run the purpose-built struct decoder (BACKLOG A11)
        /// instead of rendering as an undecoded marker. Opt-in per request.</summary>
        public static string DumpContext(IntPtr ctx, bool decodeCells) => DumpContext(ctx, decodeCells, null);

        /// <summary>
        /// COMPACT lean dumps for the request being served (a line's
        /// <c>compact=1</c>; main thread only, set around one route): a field
        /// entry is its name and <c>i32</c>, its <c>i64</c> only where the
        /// eight bytes say more than the four, no offset, no type, no empty
        /// method list — the battle shadow's tries read every board, result
        /// and payload of a search, and those three made most of each reply.
        /// A reader takes the <c>i32</c> where the
        /// <c>i64</c> is left out: it is the same number.
        /// </summary>
        internal static bool Compact;

        /// <summary>
        /// With <paramref name="only"/>, a LEAN dump: no methods, and only the
        /// fields named (the same entries, the same shape). A reader that
        /// walks hundreds of objects a step (the battle results tree) wants
        /// two fields of each, and the full dump was 3 MB a step — the method
        /// lists of every action, most of it. The names are the caller's, so
        /// this stays a generic walker.
        /// </summary>
        public static string DumpContext(IntPtr ctx, bool decodeCells, HashSet<string> only)
        {
            IntPtr cls = il2cpp_object_get_class(ctx);
            var sb = new StringBuilder(only == null ? 2048 : 256);
            sb.Append("{\"context\":").Append(Json.String(ClassName(cls)));
            bool compact = Compact && only != null;

            if (!compact) sb.Append(",\"methods\":[");
            bool first = true;
            var seenM = new HashSet<string>();
            for (IntPtr k = only == null ? cls : IntPtr.Zero; k != IntPtr.Zero; k = il2cpp_class_get_parent(k))
            {
                IntPtr it = IntPtr.Zero, m;
                while ((m = il2cpp_class_get_methods(k, ref it)) != IntPtr.Zero)
                {
                    string mn = Marshal.PtrToStringAnsi(il2cpp_method_get_name(m));
                    if (mn == null) continue;
                    uint pc = il2cpp_method_get_param_count(m);
                    if (!seenM.Add(mn + "/" + pc)) continue;
                    if (!first) sb.Append(',');
                    first = false;
                    sb.Append("{\"name\":").Append(Json.String(mn)).Append(",\"args\":").Append(pc);
                    // PARAMETER TYPES — without these a caller can only guess,
                    // and invoking a method with a wrong-typed argument makes
                    // native code dereference a bogus pointer and kills the
                    // game (learned the hard way: MakeSkillCommand(BattleHero)).
                    if (pc > 0)
                    {
                        sb.Append(",\"params\":[");
                        for (uint pi = 0; pi < pc; pi++)
                        {
                            if (pi > 0) sb.Append(',');
                            string pt = "?";
                            try
                            {
                                IntPtr ptype = il2cpp_method_get_param(m, pi);
                                if (ptype != IntPtr.Zero)
                                    pt = Marshal.PtrToStringAnsi(il2cpp_type_get_name(ptype)) ?? "?";
                            }
                            catch { }
                            sb.Append(Json.String(pt));
                        }
                        sb.Append(']');
                    }
                    sb.Append('}');
                }
                if (ClassName(k) == "Object") break;
            }

            sb.Append(compact ? ",\"fields\":[" : "],\"fields\":[");
            first = true;
            var seenF = new HashSet<string>();
            for (IntPtr k = cls; k != IntPtr.Zero; k = il2cpp_class_get_parent(k))
            {
                IntPtr it = IntPtr.Zero, f;
                while ((f = il2cpp_class_get_fields(k, ref it)) != IntPtr.Zero)
                {
                    string fn = Marshal.PtrToStringAnsi(il2cpp_field_get_name(f));
                    if (fn == null || !seenF.Add(fn)) continue;
                    if (only != null && !only.Contains(fn)) continue;
                    // Static/const fields address static storage, not this
                    // instance — reading them at the object pointer is a crash
                    // (lesson #6). Their VALUES are not instance state anyway.
                    if (!IsInstanceField(f)) continue;
                    uint off = il2cpp_field_get_offset(f);
                    int i32 = 0;
                    long i64 = 0;
                    // The bytes at the field offset: i32 for ints/bools, i64 for
                    // longs and Raid `Fixed` structs (an 8-byte fixed-point value).
                    // Reference fields' bytes are a pointer — ignore as a number.
                    try { i32 = Marshal.ReadInt32(ctx + (int)off); } catch { }
                    try { i64 = Marshal.ReadInt64(ctx + (int)off); } catch { }
                    string ftype = "?";
                    try { ftype = ClassName(il2cpp_class_from_type(il2cpp_field_get_type(f))); } catch { }
                    if (!first) sb.Append(',');
                    first = false;
                    if (compact)
                    {
                        sb.Append("{\"name\":").Append(Json.String(fn)).Append(",\"i32\":").Append(i32);
                        if (i64 != i32) sb.Append(",\"i64\":").Append(i64);
                    }
                    else
                    {
                        sb.Append("{\"name\":").Append(Json.String(fn))
                          .Append(",\"offset\":").Append(off)
                          .Append(",\"type\":").Append(Json.String(ftype))
                          .Append(",\"i32\":").Append(i32)
                          .Append(",\"i64\":").Append(i64);
                    }
                    // Nullable<T> stores `hasValue` and `value` as ordinary
                    // fields of the struct — so read ITS layout rather than
                    // guessing: the payload sits at +4 for Nullable<int> and at
                    // +8 for Nullable<Fixed>, which is why a fixed +8 read gave
                    // a correct shield but a zero counter. Reading the field's
                    // own offset only ever yields the FLAG.
                    if (ftype != null && ftype.StartsWith("Nullable"))
                        AppendNullable(sb, ctx + (int)off, il2cpp_field_get_type(f));
                    sb.Append('}');
                }
                if (ClassName(k) == "Object") break;
            }
            sb.Append(']');
            AppendPrimitiveValues(sb, ctx, cls);
            AppendDictionaryEntries(sb, ctx, cls, decodeCells);
            AppendQueueItems(sb, ctx, cls, decodeCells);
            sb.Append('}');
            return sb.ToString();
        }

        /// <summary>
        /// Decodes a <c>Nullable&lt;T&gt;</c> at <paramref name="at"/> into
        /// <c>"has"</c> + <c>"value"</c>, reading the struct's OWN field layout
        /// (il2cpp reports each field's offset inside the boxed form, so the
        /// unboxed offset is that minus the object header). T's width decides
        /// the read: 4 bytes for <c>int</c>, 8 for <c>Fixed</c>/<c>long</c> —
        /// assuming one width silently zeroed the other kind.
        /// </summary>
        private static void AppendNullable(StringBuilder sb, IntPtr at, IntPtr fieldType)
        {
            bool has = false;
            long value = 0;
            try
            {
                IntPtr nk = il2cpp_class_from_type(fieldType);
                uint hasOff = FieldOffset(nk, "hasValue");
                uint valOff = FieldOffset(nk, "value");
                if (hasOff == uint.MaxValue || valOff == uint.MaxValue)
                {
                    // Unknown shape: the flag is at the struct start either way.
                    has = (Marshal.ReadByte(at) & 0xFF) != 0;
                    sb.Append(",\"has\":").Append(has ? "true" : "false")
                      .Append(",\"value\":0");
                    return;
                }
                int hasAt = (int)hasOff - Il2CppAbi.BoxedValueOffset;
                int valAt = (int)valOff - Il2CppAbi.BoxedValueOffset;
                has = (Marshal.ReadByte(at + hasAt) & 0xFF) != 0;

                string vt = "?";
                IntPtr vf = FindFieldPtr(nk, "value");
                if (vf != IntPtr.Zero)
                {
                    try { vt = ClassName(il2cpp_class_from_type(il2cpp_field_get_type(vf))); } catch { }
                }
                bool wide = vt == "Fixed" || vt == "Int64" || vt == "UInt64" || vt == "Double";
                value = wide ? Marshal.ReadInt64(at + valAt) : Marshal.ReadInt32(at + valAt);
                sb.Append(",\"has\":").Append(has ? "true" : "false")
                  .Append(",\"valueType\":").Append(Json.String(vt))
                  .Append(",\"value\":").Append(value);
                return;
            }
            catch { }
            sb.Append(",\"has\":").Append(has ? "true" : "false").Append(",\"value\":").Append(value);
        }

        /// <summary>
        /// For a <c>List&lt;int&gt;</c> / <c>int[]</c> (and 8-byte value elements
        /// like <c>Fixed</c>), appends the elements as numbers: <c>"values":[…]</c>.
        /// This is the SAFE way to read primitive collections — indexing them
        /// with <c>#N</c> would dereference inline bytes as a pointer and crash
        /// the game (see the guard in <see cref="ElementAt"/>).
        /// </summary>
        private static void AppendPrimitiveValues(StringBuilder sb, IntPtr obj, IntPtr cls)
        {
            const int MaxValues = 256;
            // STRICTLY opt-in (crash lesson #3): this walks raw element memory,
            // so it must run ONLY for objects that really are a List<T> or an
            // array. `il2cpp_class_get_element_class` answers for non-array
            // classes too, so an unchecked call happily "found" elements inside
            // an ordinary object and read past its end — killing the game.
            string cn = ClassName(cls) ?? "";
            bool isList = cn.StartsWith("List`1");
            bool isArray = cn.EndsWith("[]");
            if (!isList && !isArray) return;

            IntPtr arr = obj;
            int count;
            uint itemsOff = FieldOffset(cls, "_items");
            uint sizeOff = FieldOffset(cls, "_size");
            if (isList)
            {
                if (itemsOff == uint.MaxValue || sizeOff == uint.MaxValue) return;
                arr = ReadPointerField(obj, itemsOff);
                if (arr == IntPtr.Zero) return;
                count = Marshal.ReadInt32(obj + (int)sizeOff);
                // Never trust _size alone — clamp to the backing array's length.
                int capacity = Marshal.ReadInt32(arr + Il2CppAbi.ArrayLengthOffset);
                if (capacity < 0 || capacity > 1 << 20) return;
                if (count > capacity) count = capacity;
            }
            else
            {
                count = Marshal.ReadInt32(obj + Il2CppAbi.ArrayLengthOffset);
            }
            if (count < 0 || count > 1 << 20) return;

            IntPtr elem = ElementClassOrZero(ClassOf(arr));
            if (elem == IntPtr.Zero || il2cpp_class_is_valuetype(elem) == 0) return;
            string en = ClassName(elem);
            int stride = en == "Int32" || en == "Single" ? 4
                       : en == "Int64" || en == "Fixed" || en == "Double" ? 8
                       : 0;
            // An enum list (FoggyForestStageSlot) is a 4-byte value element too:
            // the runtime's own element size says so, whatever the enum is called.
            if (stride == 0)
            {
                int size = 0;
                try { size = il2cpp_class_array_element_size(elem); } catch { }
                if (size == 4 || size == 8) stride = size;
            }
            if (stride == 0 || count <= 0) return;

            sb.Append(",\"elementType\":").Append(Json.String(en)).Append(",\"values\":[");
            int n = count < MaxValues ? count : MaxValues;
            for (int i = 0; i < n; i++)
            {
                if (i > 0) sb.Append(',');
                try
                {
                    IntPtr at = arr + Il2CppAbi.ArrayDataOffset + i * stride;
                    sb.Append(stride == 4 ? Marshal.ReadInt32(at) : Marshal.ReadInt64(at));
                }
                catch { sb.Append('0'); }
            }
            sb.Append(']');
            if (count > n) sb.Append(",\"truncated\":").Append(count);
        }

        // ------------------------------------------------------------------
        // Dictionary`2 / Queue`1 (the storages the walker previously refused:
        // StatImpactByEffects, Challenges counters, AppliedEffectsByKindId,
        // _skillsQueue). Same discipline as the primitive-list dump: strictly
        // opt-in on the proven class shape, counts clamped, and value-type
        // bytes are never dereferenced as pointers.
        // ------------------------------------------------------------------

        // Bounded like the primitive-list dump; the battle dictionaries are small.
        private const int MaxCollectionCells = 256;

        /// <summary>Resolved raw layout of a <c>Dictionary`2</c>: the entries
        /// array and how to read one entry. Slots in <c>[0, Count)</c> include
        /// freed ones, and Remove leaves a freed slot's numbers in place (a
        /// removed Int32 key still reads as itself) — <see cref="IsFree"/> tells
        /// them apart.</summary>
        private readonly struct DictLayout
        {
            public readonly IntPtr Entries;
            public readonly int Count;
            public readonly int Stride;
            public readonly int KeyOff;
            public readonly int ValOff;
            public readonly IntPtr KeyClass;
            public readonly IntPtr ValClass;
            /// <summary>Offsets of the entry's <c>hashCode</c> and <c>next</c>
            /// Int32s; -1 where the entry has none.</summary>
            public readonly int HashOff;
            public readonly int NextOff;
            public DictLayout(IntPtr entries, int count, int stride, int keyOff, int valOff,
                              IntPtr keyClass, IntPtr valClass, int hashOff = -1, int nextOff = -1)
            {
                Entries = entries; Count = count; Stride = stride;
                KeyOff = keyOff; ValOff = valOff; KeyClass = keyClass; ValClass = valClass;
                HashOff = hashOff; NextOff = nextOff;
            }
            /// <summary>Slot <paramref name="idx"/> was removed. Unity's BCL
            /// (read live) sets a freed entry's <c>hashCode</c> to -1,
            /// where a live one is masked non-negative; newer .NET keeps the
            /// hash and threads the free list through <c>next</c> below -1.</summary>
            public bool IsFree(int idx)
            {
                IntPtr e = Entries + Il2CppAbi.ArrayDataOffset + idx * Stride;
                if (HashOff >= 0 && Marshal.ReadInt32(e + HashOff) == -1) return true;
                return NextOff >= 0 && Marshal.ReadInt32(e + NextOff) < -1;
            }
        }

        /// <summary>
        /// Resolves a <c>Dictionary`2</c>'s raw layout STRICTLY (crash lesson
        /// #3 — raw element walks only on objects proven to be the collection):
        /// the class name, the entries+count fields (corefx <c>_entries</c>/<c>_count</c>
        /// or referencesource <c>entries</c>/<c>count</c> — the BCL flavor
        /// depends on the Unity profile), a sane capacity, the Entry struct's
        /// own key/value offsets (minus the boxed header, like Nullable), and a
        /// sane stride. Any miss → false with no further memory touched.
        /// </summary>
        private static bool TryDictLayout(IntPtr obj, out DictLayout layout)
        {
            layout = default;
            if (obj == IntPtr.Zero) return false;
            IntPtr cls = ClassOf(obj);
            string cn = ClassName(cls) ?? "";
            if (!cn.StartsWith("Dictionary`2")) return false;

            uint entriesOff = FieldOffset(cls, "_entries");
            if (entriesOff == uint.MaxValue) entriesOff = FieldOffset(cls, "entries");
            uint countOff = FieldOffset(cls, "_count");
            if (countOff == uint.MaxValue) countOff = FieldOffset(cls, "count");
            if (entriesOff == uint.MaxValue || countOff == uint.MaxValue) return false;

            try
            {
                IntPtr entries = ReadPointerField(obj, entriesOff);
                // A Dictionary allocates its entries array lazily, so an
                // untouched one has a NULL backing array. Report it as the
                // empty dictionary it is — silently emitting nothing reads as
                // "the walker failed", which is exactly the wrong signal when
                // a battle-state dict is merely not populated yet.
                if (entries == IntPtr.Zero)
                {
                    layout = new DictLayout(IntPtr.Zero, 0, 0, 0, 0, IntPtr.Zero, IntPtr.Zero);
                    return true;
                }
                int count = Marshal.ReadInt32(obj + (int)countOff);
                int capacity = Marshal.ReadInt32(entries + Il2CppAbi.ArrayLengthOffset);
                if (count < 0 || capacity < 0 || capacity > 1 << 20) return false;
                if (count > capacity) count = capacity;

                IntPtr entryClass = ElementClassOrZero(ClassOf(entries));
                if (entryClass == IntPtr.Zero || il2cpp_class_is_valuetype(entryClass) == 0) return false;
                int stride = il2cpp_class_array_element_size(entryClass);
                if (stride <= 0 || stride > 1024) return false;

                uint keyOff = FieldOffset(entryClass, "key");
                uint valOff = FieldOffset(entryClass, "value");
                if (keyOff == uint.MaxValue || valOff == uint.MaxValue) return false;
                int keyAt = (int)keyOff - Il2CppAbi.BoxedValueOffset;
                int valAt = (int)valOff - Il2CppAbi.BoxedValueOffset;
                if (keyAt < 0 || valAt < 0 || keyAt >= stride || valAt >= stride) return false;

                int Int32At(string name)
                {
                    uint off = FieldOffset(entryClass, name);
                    int at = off == uint.MaxValue ? -1 : (int)off - Il2CppAbi.BoxedValueOffset;
                    return at < 0 || at + 4 > stride ? -1 : at;
                }

                layout = new DictLayout(entries, count, stride, keyAt, valAt,
                    FieldClass(entryClass, "key"), FieldClass(entryClass, "value"),
                    Int32At("hashCode"), Int32At("next"));
                return true;
            }
            catch { return false; }
        }

        /// <summary><c>Queue`1</c> raw layout: circular buffer <c>_array</c> +
        /// <c>_head</c> + <c>_size</c> (referencesource names without the
        /// underscore as fallback).</summary>
        private static bool TryQueueLayout(IntPtr obj, out IntPtr array, out int head, out int size,
                                           out IntPtr elemClass)
        {
            array = IntPtr.Zero; head = 0; size = 0; elemClass = IntPtr.Zero;
            if (obj == IntPtr.Zero) return false;
            IntPtr cls = ClassOf(obj);
            string cn = ClassName(cls) ?? "";
            if (!cn.StartsWith("Queue`1")) return false;

            uint arrOff = FieldOffset(cls, "_array");
            if (arrOff == uint.MaxValue) arrOff = FieldOffset(cls, "array");
            uint headOff = FieldOffset(cls, "_head");
            if (headOff == uint.MaxValue) headOff = FieldOffset(cls, "head");
            uint sizeOff = FieldOffset(cls, "_size");
            if (sizeOff == uint.MaxValue) sizeOff = FieldOffset(cls, "size");
            if (arrOff == uint.MaxValue || headOff == uint.MaxValue || sizeOff == uint.MaxValue) return false;

            try
            {
                array = ReadPointerField(obj, arrOff);
                if (array == IntPtr.Zero) return false;
                int capacity = Marshal.ReadInt32(array + Il2CppAbi.ArrayLengthOffset);
                head = Marshal.ReadInt32(obj + (int)headOff);
                size = Marshal.ReadInt32(obj + (int)sizeOff);
                if (capacity < 0 || capacity > 1 << 20) { array = IntPtr.Zero; return false; }
                if (size < 0 || size > capacity) { array = IntPtr.Zero; return false; }
                if (head < 0 || (capacity > 0 && head >= capacity)) { array = IntPtr.Zero; return false; }
                elemClass = ElementClassOrZero(ClassOf(array));
                return true;
            }
            catch { array = IntPtr.Zero; return false; }
        }

        /// <summary>
        /// For a <c>Dictionary`2</c>, appends
        /// <c>"dict":{keyType,valueType,count,entries:[{key,value}…]}</c>.
        /// Entry N's reference-typed key and value are addressable in walker
        /// paths as <c>@N</c> and <c>#N</c>; value-type cells are already
        /// numbers here (Fixed as raw i64 — divide by fixedScale).
        /// </summary>
        private static void AppendDictionaryEntries(StringBuilder sb, IntPtr obj, IntPtr cls, bool decodeCells)
        {
            if (!TryDictLayout(obj, out var d)) return;
            if (d.Entries == IntPtr.Zero)
            {
                // Lazily-allocated dictionary that has never held an entry.
                sb.Append(",\"dict\":{\"count\":0,\"entries\":[],\"unallocated\":true}");
                return;
            }
            // Freed slots are left out: their numbers outlive Remove. Each
            // entry names its raw `slot`, which `#N` / `@N` address.
            int live = 0;
            for (int i = 0; i < d.Count; i++) if (!d.IsFree(i)) live++;
            sb.Append(",\"dict\":{\"keyType\":").Append(Json.String(ClassName(d.KeyClass)))
              .Append(",\"valueType\":").Append(Json.String(ClassName(d.ValClass)))
              .Append(",\"count\":").Append(live)
              .Append(",\"entries\":[");
            int shown = Math.Min(d.Count, MaxCollectionCells);
            bool first = true;
            for (int i = 0; i < shown; i++)
            {
                if (d.IsFree(i)) continue;
                if (!first) sb.Append(',');
                first = false;
                IntPtr entry = d.Entries + Il2CppAbi.ArrayDataOffset + i * d.Stride;
                sb.Append("{\"slot\":").Append(i).Append(",\"key\":");
                AppendCell(sb, entry + d.KeyOff, d.KeyClass, decodeCells);
                sb.Append(",\"value\":");
                AppendCell(sb, entry + d.ValOff, d.ValClass, decodeCells);
                sb.Append('}');
            }
            sb.Append(']');
            if (d.Count > shown) sb.Append(",\"truncated\":true");
            sb.Append('}');
        }

        /// <summary>For a <c>Queue`1</c>, appends
        /// <c>"queue":{elementType,count,items:[…]}</c> in dequeue order;
        /// <c>#N</c> addresses reference items the same way.</summary>
        private static void AppendQueueItems(StringBuilder sb, IntPtr obj, IntPtr cls, bool decodeCells)
        {
            if (!TryQueueLayout(obj, out IntPtr arr, out int head, out int size, out IntPtr elemClass)) return;
            int capacity = Marshal.ReadInt32(arr + Il2CppAbi.ArrayLengthOffset);
            bool valueElems = elemClass != IntPtr.Zero && il2cpp_class_is_valuetype(elemClass) != 0;
            int stride = IntPtr.Size;
            if (valueElems)
            {
                try { stride = il2cpp_class_array_element_size(elemClass); } catch { return; }
                if (stride <= 0 || stride > 1024) return;
            }
            sb.Append(",\"queue\":{\"elementType\":").Append(Json.String(ClassName(elemClass)))
              .Append(",\"count\":").Append(size)
              .Append(",\"items\":[");
            int shown = Math.Min(size, MaxCollectionCells);
            for (int i = 0; i < shown; i++)
            {
                if (i > 0) sb.Append(',');
                int slot = capacity > 0 ? (head + i) % capacity : 0;
                AppendCell(sb, arr + Il2CppAbi.ArrayDataOffset + slot * stride, elemClass, decodeCells);
            }
            sb.Append(']');
            if (size > shown) sb.Append(",\"truncated\":true");
            sb.Append('}');
        }

        /// <summary>
        /// One inline collection cell. Value types are read at their OWN width
        /// (never wider — the cell may sit at the very end of the backing
        /// array): bool/byte 1, short 2, long/Fixed/double 8, everything else
        /// (int + int-backed enums) 4. References render as null, a leaf value
        /// (string/boxed primitive), or a <c>{"type":…}</c> marker to descend
        /// into via <c>#N</c>/<c>@N</c>.
        /// </summary>
        private static void AppendCell(StringBuilder sb, IntPtr at, IntPtr typeClass, bool decodeCells)
        {
            try
            {
                if (typeClass != IntPtr.Zero && il2cpp_class_is_valuetype(typeClass) != 0)
                {
                    string vt = ClassName(typeClass);
                    switch (vt)
                    {
                        case "Boolean":
                            sb.Append(Marshal.ReadByte(at) != 0 ? "true" : "false");
                            return;
                        case "Byte":
                        case "SByte":
                            sb.Append(Marshal.ReadByte(at));
                            return;
                        case "Int16":
                        case "UInt16":
                            sb.Append(Marshal.ReadInt16(at));
                            return;
                        case "Single":
                            sb.Append(Json.Number(BitConverter.ToSingle(
                                BitConverter.GetBytes(Marshal.ReadInt32(at)), 0)));
                            return;
                        case "Double":
                            sb.Append(Json.Number(BitConverter.ToDouble(
                                BitConverter.GetBytes(Marshal.ReadInt64(at)), 0)));
                            return;
                        case "Int64":
                        case "UInt64":
                        case "Fixed":
                            sb.Append(Marshal.ReadInt64(at));
                            return;
                    }
                    // Enum → its underlying int.
                    if (IsEnum(typeClass)) { sb.Append(Marshal.ReadInt32(at)); return; }
                    // A COMPOSITE value type (StatImpactByEffects stores a
                    // ValueTuple`3 per effect). Reading its first 4 bytes as an
                    // int would be meaningless, and walking its fields is NOT
                    // safe by default: a generic value-type instantiation
                    // reached only as a dictionary value may have uninitialized
                    // field metadata, and enumerating it killed the game three
                    // times. The opt-in decoder (decodeCells=1)
                    // forces class init FIRST and bounds-checks every read;
                    // anything short of fully-sane metadata falls back to the
                    // undecoded marker.
                    if (decodeCells && TryAppendStructCell(sb, at, typeClass, 0))
                        return;
                    sb.Append("{\"type\":").Append(Json.String(vt)).Append(",\"decoded\":false}");
                    return;
                }
                IntPtr p = Marshal.ReadIntPtr(at);
                if (p == IntPtr.Zero) { sb.Append("null"); return; }
                string leaf = ValueOf(p);
                if (leaf != null) { sb.Append(leaf); return; }
                sb.Append("{\"type\":").Append(Json.String(ClassName(ClassOf(p)))).Append('}');
            }
            catch { sb.Append("null"); }
        }

        /// <summary>
        /// Purpose-built composite-cell decoder (BACKLOG A11). A generic
        /// value-type instantiation reached only as a collection cell may never
        /// have been class-inited — enumerating its fields then reads bogus
        /// metadata and kills the game (crash lesson #6). So this FIRST forces
        /// <c>il2cpp_runtime_class_init</c>, then walks INSTANCE fields with
        /// every offset checked against the struct's own instance size before a
        /// single byte is read. Any inconsistency rejects the WHOLE cell (the
        /// caller falls back to the undecoded marker) — a partially-guessed
        /// struct is worse than an honest marker. Emits
        /// <c>{"type":…,"decoded":true,&lt;field&gt;:…}</c>; Fixed fields are raw
        /// i64 (divide by fixedScale), like every other walker number.
        /// </summary>
        private static bool TryAppendStructCell(StringBuilder sb, IntPtr at, IntPtr typeClass, int depth)
        {
            try
            {
                il2cpp_runtime_class_init(typeClass);
                int size = il2cpp_class_instance_size(typeClass) - Il2CppAbi.BoxedValueOffset;
                if (size <= 0 || size > 1024) return false;

                // Build into a scratch buffer: a mid-field rejection must not
                // leave half a JSON object in the caller's output.
                var body = new StringBuilder(160);
                body.Append("{\"type\":").Append(Json.String(ClassName(typeClass)))
                    .Append(",\"decoded\":true");
                int emitted = 0;
                IntPtr iter = IntPtr.Zero, f;
                while ((f = il2cpp_class_get_fields(typeClass, ref iter)) != IntPtr.Zero)
                {
                    if (!IsInstanceField(f)) continue;
                    string fn = Marshal.PtrToStringAnsi(il2cpp_field_get_name(f));
                    if (fn == null || ++emitted > 64) return false;
                    // Field offsets are reported for the BOXED form (like
                    // Nullable's): minus the header for the inline cell.
                    int rel = (int)il2cpp_field_get_offset(f) - Il2CppAbi.BoxedValueOffset;
                    if (rel < 0 || rel >= size) return false;
                    IntPtr fk;
                    try { fk = il2cpp_class_from_type(il2cpp_field_get_type(f)); }
                    catch { return false; }
                    if (fk == IntPtr.Zero) return false;

                    body.Append(',').Append(Json.String(fn)).Append(':');
                    if (il2cpp_class_is_valuetype(fk) != 0)
                    {
                        if (!AppendStructLeaf(body, at + rel, fk, size - rel, depth)) return false;
                    }
                    else
                    {
                        // A reference field inside a struct holds a real pointer.
                        if (rel + IntPtr.Size > size) return false;
                        IntPtr p = Marshal.ReadIntPtr(at + rel);
                        if (p == IntPtr.Zero) body.Append("null");
                        else
                        {
                            string leaf = ValueOf(p);
                            body.Append(leaf ?? "{\"type\":" + Json.String(ClassName(ClassOf(p))) + "}");
                        }
                    }
                }
                body.Append('}');
                sb.Append(body);
                return true;
            }
            catch { return false; }
        }

        /// <summary>
        /// One value-type field inside a decoded struct cell, read at its OWN
        /// width and bounds-checked against the remaining struct bytes. Nested
        /// composite structs recurse one level (ValueTuple-in-ValueTuple);
        /// deeper nesting renders as a type marker rather than risking a
        /// runaway walk.
        /// </summary>
        private static bool AppendStructLeaf(StringBuilder sb, IntPtr at, IntPtr fieldClass, int room, int depth)
        {
            string vt = ClassName(fieldClass) ?? "?";
            int width = vt == "Boolean" || vt == "Byte" || vt == "SByte" ? 1
                      : vt == "Int16" || vt == "UInt16" ? 2
                      : vt == "Int64" || vt == "UInt64" || vt == "Fixed" || vt == "Double" ? 8
                      : vt == "Int32" || vt == "UInt32" || vt == "Single" || IsEnum(fieldClass) ? 4
                      : 0;
            if (width > 0)
            {
                if (width > room) return false;
                switch (vt)
                {
                    case "Boolean": sb.Append(Marshal.ReadByte(at) != 0 ? "true" : "false"); return true;
                    case "Byte":
                    case "SByte": sb.Append(Marshal.ReadByte(at)); return true;
                    case "Int16":
                    case "UInt16": sb.Append(Marshal.ReadInt16(at)); return true;
                    case "Single":
                        sb.Append(Json.Number(BitConverter.ToSingle(
                            BitConverter.GetBytes(Marshal.ReadInt32(at)), 0)));
                        return true;
                    case "Double":
                        sb.Append(Json.Number(BitConverter.ToDouble(
                            BitConverter.GetBytes(Marshal.ReadInt64(at)), 0)));
                        return true;
                    case "Int64":
                    case "UInt64":
                    case "Fixed": sb.Append(Marshal.ReadInt64(at)); return true;
                    default: sb.Append(Marshal.ReadInt32(at)); return true; // Int32/UInt32/enum
                }
            }
            if (vt.StartsWith("Nullable"))
            {
                // Reuse the Nullable field reader — it resolves hasValue/value
                // from the class's own layout. It needs the field TYPE, so pass
                // through a dedicated bounds check instead: the nullable's
                // struct size must fit the remaining room.
                int nsize;
                try { nsize = il2cpp_class_instance_size(fieldClass) - Il2CppAbi.BoxedValueOffset; }
                catch { return false; }
                if (nsize <= 0 || nsize > room) return false;
                uint hasOff = FieldOffset(fieldClass, "hasValue");
                uint valOff = FieldOffset(fieldClass, "value");
                if (hasOff == uint.MaxValue || valOff == uint.MaxValue) return false;
                int hasAt = (int)hasOff - Il2CppAbi.BoxedValueOffset;
                int valAt = (int)valOff - Il2CppAbi.BoxedValueOffset;
                if (hasAt < 0 || valAt < 0 || hasAt >= nsize || valAt >= nsize) return false;
                bool has = Marshal.ReadByte(at + hasAt) != 0;
                string ivt = ClassName(FieldClass(fieldClass, "value")) ?? "?";
                bool wide = ivt == "Fixed" || ivt == "Int64" || ivt == "UInt64" || ivt == "Double";
                if (valAt + (wide ? 8 : 4) > nsize) return false;
                long v = wide ? Marshal.ReadInt64(at + valAt) : Marshal.ReadInt32(at + valAt);
                sb.Append("{\"has\":").Append(has ? "true" : "false")
                  .Append(",\"valueType\":").Append(Json.String(ivt))
                  .Append(",\"value\":").Append(v).Append('}');
                return true;
            }
            if (depth < 1)
                return TryAppendStructCell(sb, at, fieldClass, depth + 1);
            sb.Append("{\"type\":").Append(Json.String(vt)).Append(",\"decoded\":false}");
            return true;
        }

        /// <summary>Whether a class is an enum (its instance value field is the
        /// underlying int) — enums are value types but decode as numbers.</summary>
        private static bool IsEnum(IntPtr cls)
        {
            try
            {
                IntPtr iter = IntPtr.Zero, f;
                while ((f = il2cpp_class_get_fields(cls, ref iter)) != IntPtr.Zero)
                {
                    if (Marshal.PtrToStringAnsi(il2cpp_field_get_name(f)) == "value__") return true;
                }
            }
            catch { }
            return false;
        }

        /// <summary>Entry <paramref name="idx"/>'s KEY of a <c>Dictionary`2</c>
        /// (the <c>@N</c> path segment) — reference-typed keys only.</summary>
        private static IntPtr DictKeyAt(IntPtr obj, int idx, out string error)
        {
            error = null;
            if (!TryDictLayout(obj, out var d))
            {
                error = "'@' key indexing needs a Dictionary`2 (got "
                      + (ClassName(ClassOf(obj)) ?? "null") + ")";
                return IntPtr.Zero;
            }
            if (d.Entries == IntPtr.Zero || idx < 0 || idx >= d.Count)
            {
                error = "key index " + idx + " out of range (count " + d.Count + ")";
                return IntPtr.Zero;
            }
            if (d.KeyClass == IntPtr.Zero || il2cpp_class_is_valuetype(d.KeyClass) != 0)
            {
                error = "value-type dictionary keys (" + ClassName(d.KeyClass)
                      + ") — read them from the dump's 'dict' entries";
                return IntPtr.Zero;
            }
            IntPtr p = Marshal.ReadIntPtr(d.Entries + Il2CppAbi.ArrayDataOffset + idx * d.Stride + d.KeyOff);
            if (p == IntPtr.Zero) error = "entry " + idx + " key is null (freed slot)";
            return p;
        }

        public static IntPtr ClassOf(IntPtr obj)
            => obj == IntPtr.Zero ? IntPtr.Zero : il2cpp_object_get_class(obj);

        /// <summary>
        /// If the object is a leaf value (string or boxed primitive), returns
        /// its JSON (`{"string":…}` / `{"int":…}` / `{"long":…}` / `{"bool":…}`
        /// / `{"float":…}`); otherwise null (caller should dump its structure).
        /// Boxed value types store the value right after the object header
        /// (klass+monitor) at offset 0x10.
        /// </summary>
        public static string ValueOf(IntPtr obj)
        {
            if (obj == IntPtr.Zero) return "{\"null\":true}";
            switch (ClassName(ClassOf(obj)))
            {
                case "String":
                    return "{\"string\":" + Json.String(ReadString(obj)) + "}";
                case "Int32":
                    return "{\"int\":" + Marshal.ReadInt32(obj + Il2CppAbi.BoxedValueOffset) + "}";
                case "Int64":
                    return "{\"long\":" + Marshal.ReadInt64(obj + Il2CppAbi.BoxedValueOffset) + "}";
                case "Boolean":
                    return "{\"bool\":" + (Marshal.ReadByte(obj + Il2CppAbi.BoxedValueOffset) != 0 ? "true" : "false") + "}";
                case "Single":
                    return "{\"float\":" + BitConverter.ToSingle(BitConverter.GetBytes(Marshal.ReadInt32(obj + Il2CppAbi.BoxedValueOffset)), 0) + "}";
                default:
                    return null;
            }
        }

        /// <summary>Reads an IL2CPP System.String (length @0x10, UTF-16 chars @0x14).</summary>
        public static string ReadString(IntPtr str)
        {
            if (str == IntPtr.Zero) return null;
            int len = Marshal.ReadInt32(str + Il2CppAbi.StringLengthOffset);
            if (len <= 0) return "";
            if (len > 8192) len = 8192;
            return Marshal.PtrToStringUni(str + Il2CppAbi.StringDataOffset, len);
        }

        public static string ClassName(IntPtr klass)
            => klass == IntPtr.Zero ? null : Marshal.PtrToStringAnsi(il2cpp_class_get_name(klass));

        /// <summary>Namespace-qualified class name — the spelling the interop
        /// assemblies use for the proxy type, so a raw pointer can be re-wrapped
        /// as its real class (<see cref="StaticInvoker.CallHeld"/>).</summary>
        public static string ClassFullName(IntPtr klass)
        {
            if (klass == IntPtr.Zero) return null;
            string ns = Marshal.PtrToStringAnsi(il2cpp_class_get_namespace(klass));
            string name = Marshal.PtrToStringAnsi(il2cpp_class_get_name(klass));
            return string.IsNullOrEmpty(ns) ? name : ns + "." + name;
        }

        /// <summary>Offset of a field by name on the class or a parent, or <c>uint.MaxValue</c>.</summary>
        public static uint FieldOffset(IntPtr klass, string fieldName)
        {
            IntPtr f = FindFieldPtr(klass, fieldName);
            return f == IntPtr.Zero ? uint.MaxValue : il2cpp_field_get_offset(f);
        }

        /// <summary>The field pointer for a named field on the class or a parent, or Zero.</summary>
        private static IntPtr FindFieldPtr(IntPtr klass, string fieldName)
        {
            for (IntPtr k = klass; k != IntPtr.Zero; k = il2cpp_class_get_parent(k))
            {
                IntPtr iter = IntPtr.Zero, f;
                while ((f = il2cpp_class_get_fields(k, ref iter)) != IntPtr.Zero)
                    if (Marshal.PtrToStringAnsi(il2cpp_field_get_name(f)) == fieldName)
                        return f;
            }
            return IntPtr.Zero;
        }

        /// <summary>A Boolean, Int32 or Int64 field of <paramref name="obj"/> as
        /// its value text (<c>true</c>, <c>-1</c>); null for a field it lacks or
        /// of another type. The walker cannot descend into a value-type field,
        /// so a condition on one reads it off the object that holds it.</summary>
        public static string ScalarText(IntPtr obj, string fieldName)
        {
            if (obj == IntPtr.Zero) return null;
            IntPtr klass = ClassOf(obj);
            uint off = FieldOffset(klass, fieldName);
            if (off == uint.MaxValue) return null;
            IntPtr at = obj + (int)off;
            switch (ClassName(FieldClass(klass, fieldName)))
            {
                case "Boolean": return Marshal.ReadByte(at) != 0 ? "true" : "false";
                case "Int32": return Marshal.ReadInt32(at).ToString();
                case "Int64": return Marshal.ReadInt64(at).ToString();
                default: return null;
            }
        }

        /// <summary>The class of a named field's TYPE, or Zero.</summary>
        private static IntPtr FieldClass(IntPtr klass, string fieldName)
        {
            IntPtr f = FindFieldPtr(klass, fieldName);
            if (f == IntPtr.Zero) return IntPtr.Zero;
            try { return il2cpp_class_from_type(il2cpp_field_get_type(f)); }
            catch { return IntPtr.Zero; }
        }


        /// <summary>
        /// Whether a field holds a reference (a pointer we can safely follow),
        /// as opposed to an inline value type (bool/int/struct) whose bytes must
        /// not be read as a pointer.
        /// </summary>
        private static bool IsReferenceField(IntPtr field)
        {
            IntPtr type = il2cpp_field_get_type(field);
            if (type == IntPtr.Zero) return false;
            IntPtr klass = il2cpp_class_from_type(type);
            if (klass == IntPtr.Zero) return false;
            return il2cpp_class_is_valuetype(klass) == 0;
        }

        /// <summary>Reads a reference-typed (pointer) field at the given offset.</summary>
        public static IntPtr ReadPointerField(IntPtr instance, uint offset)
            => (instance == IntPtr.Zero || offset == uint.MaxValue)
                ? IntPtr.Zero
                : Marshal.ReadIntPtr(instance + (int)offset);

        /// <summary>
        /// A PRIMITIVE value-type field read straight off the object, by name,
        /// at its real il2cpp offset — or null when the field is missing, is not
        /// a primitive, or the object is not addressable.
        ///
        /// WHY THIS EXISTS. A field whose type is a generic parameter
        /// (<c>Dictionary&lt;int,int&gt;.Entry.key</c> / <c>.value</c>, an
        /// enum-keyed entry's key) comes back from the interop getter BOXED, and
        /// the box was rendered as its own address: every entry of
        /// StaticData.RelicData.SkillLevelByRelicLevel reported the identical
        /// number for key AND value while the plain <c>hashCode</c> beside them
        /// read correctly (BACKLOG A15). An address is not obviously wrong to a
        /// reader, which is what made this cost a relic ladder — the table had
        /// to be fetched one /call-static at a time through the game's own
        /// accessor instead.
        ///
        /// The offset is the truth here: it does not care that the field's
        /// DECLARED type is TKey, only what the instantiated class actually
        /// laid out. Primitives only, and only when the class agrees the field
        /// is a value type — following a reference field's bytes as a pointer is
        /// the crash this deliberately refuses.
        /// </summary>
        public static object ReadPrimitiveField(IntPtr instance, string fieldName,
            bool enumWidth = false)
        {
            if (instance == IntPtr.Zero || string.IsNullOrEmpty(fieldName)) return null;
            IntPtr klass = ClassOf(instance);
            if (klass == IntPtr.Zero) return null;
            IntPtr field = FindFieldPtr(klass, fieldName);
            if (field == IntPtr.Zero || IsReferenceField(field)) return null;

            uint off = il2cpp_field_get_offset(field);
            if (off == uint.MaxValue) return null;
            IntPtr at = instance + (int)off;

            IntPtr fk;
            try { fk = il2cpp_class_from_type(il2cpp_field_get_type(field)); }
            catch { return null; }
            switch (ClassName(fk))
            {
                case "Int32": return Marshal.ReadInt32(at);
                case "UInt32": return (long)(uint)Marshal.ReadInt32(at);
                case "Int64": return Marshal.ReadInt64(at);
                case "UInt64": return Marshal.ReadInt64(at);
                case "Int16": return (int)Marshal.ReadInt16(at);
                case "UInt16": return (int)(ushort)Marshal.ReadInt16(at);
                case "SByte": return (int)(sbyte)Marshal.ReadByte(at);
                case "Byte": return (int)Marshal.ReadByte(at);
                case "Boolean": return Marshal.ReadByte(at) != 0;
                case "Single":
                    return (double)BitConverter.ToSingle(
                    BitConverter.GetBytes(Marshal.ReadInt32(at)), 0);
                case "Double":
                    return BitConverter.ToDouble(
                    BitConverter.GetBytes(Marshal.ReadInt64(at)), 0);
                // Fixed is the game's own scaled integer; hand back the raw i64
                // exactly as every other Fixed path does (callers divide by the
                // SSOT fixedScale).
                case "Fixed": return Marshal.ReadInt64(at);
            }

            // An ENUM's class is named after the enum, so it matches none of the
            // cases above — but it IS stored as its underlying integer, and the
            // caller knows the managed enum type to name it with. Only a value
            // type reaches here (a reference field was refused above), and the
            // instance size says how wide it is.
            if (enumWidth)
            {
                try
                {
                    int size = il2cpp_class_instance_size(fk) - Il2CppAbi.BoxedValueOffset;
                    if (size == 8) return Marshal.ReadInt64(at);
                    if (size == 4) return Marshal.ReadInt32(at);
                    if (size == 2) return (int)Marshal.ReadInt16(at);
                    if (size == 1) return (int)Marshal.ReadByte(at);
                }
                catch { }
            }
            return null;
        }

        /// <summary>
        /// Follows a <c>/</c>-separated path from a root object. A plain segment
        /// is a field name (descend through its pointer); a <c>#N</c> segment
        /// indexes element N of a <c>List&lt;T&gt;</c> (via <c>_items</c>+<c>_size</c>),
        /// a raw IL2CPP array, a <c>Dictionary`2</c> (entry N's VALUE) or a
        /// <c>Queue`1</c> (dequeue order); an <c>@N</c> segment reads dictionary
        /// entry N's KEY. Lets the generic context tools reach nested child
        /// contexts and collection rows. Returns the final object, or
        /// <c>IntPtr.Zero</c> with a reason in <paramref name="error"/>.
        /// </summary>
        public static IntPtr FollowPath(IntPtr root, string path, out string error)
        {
            error = null;
            IntPtr cur = root;
            if (string.IsNullOrEmpty(path)) return cur;

            foreach (var raw in path.Split('/'))
            {
                string seg = raw.Trim();
                if (seg.Length == 0) continue;
                if (cur == IntPtr.Zero) { error = "null before '" + seg + "'"; return IntPtr.Zero; }

                if (seg[0] == '#')
                {
                    if (!int.TryParse(seg.Substring(1), out int idx))
                    {
                        error = "bad index '" + seg + "'";
                        return IntPtr.Zero;
                    }
                    cur = ElementAt(cur, idx, out error);
                    if (cur == IntPtr.Zero) return IntPtr.Zero;
                }
                else if (seg[0] == '@')
                {
                    if (!int.TryParse(seg.Substring(1), out int keyIdx))
                    {
                        error = "bad key index '" + seg + "'";
                        return IntPtr.Zero;
                    }
                    cur = DictKeyAt(cur, keyIdx, out error);
                    if (cur == IntPtr.Zero) return IntPtr.Zero;
                }
                else
                {
                    IntPtr field = FindFieldPtr(ClassOf(cur), seg);
                    if (field == IntPtr.Zero)
                    {
                        error = "no field '" + seg + "' on " + ClassName(ClassOf(cur));
                        return IntPtr.Zero;
                    }
                    // Only a reference field holds a pointer we can safely
                    // follow. Treating a value-type field (bool/int/struct) as a
                    // pointer and dereferencing it crashes the game (access
                    // violation, uncatchable) — so refuse instead.
                    if (!IsReferenceField(field))
                    {
                        error = "field '" + seg + "' is a value type — cannot descend into it";
                        return IntPtr.Zero;
                    }
                    cur = ReadPointerField(cur, il2cpp_field_get_offset(field));
                }
            }
            return cur;
        }

        /// <summary>
        /// How many elements <c>#N</c> can address on <paramref name="obj"/> —
        /// the same three shapes <see cref="ElementAt"/> descends into (a
        /// List's <c>_size</c> clamped to its backing array, a reference-element
        /// array's length, a dictionary's entry count), so a <c>#*</c> wildcard
        /// expands to exactly the indexes an element walk would accept. −1 when
        /// the object is none of them, or its elements are value types (inline
        /// bytes an element walk must never dereference — the same refusal
        /// ElementAt makes per index, made once for the whole list).
        /// </summary>
        public static int CountOf(IntPtr obj, out string error)
        {
            error = null;
            if (obj == IntPtr.Zero) { error = "null list"; return -1; }
            IntPtr cls = ClassOf(obj);
            uint itemsOff = FieldOffset(cls, "_items");
            uint sizeOff = FieldOffset(cls, "_size");
            if (itemsOff != uint.MaxValue && sizeOff != uint.MaxValue)
            {
                IntPtr arr = ReadPointerField(obj, itemsOff);
                if (arr == IntPtr.Zero) return 0;
                int size = Marshal.ReadInt32(obj + (int)sizeOff);
                int capacity = Marshal.ReadInt32(arr + Il2CppAbi.ArrayLengthOffset);
                if (capacity < 0 || capacity > 1 << 20) { error = "torn list capacity"; return -1; }
                IntPtr listElem = ElementClassOrZero(ClassOf(arr));
                if (listElem != IntPtr.Zero && il2cpp_class_is_valuetype(listElem) != 0)
                {
                    error = "value-type element list (" + ClassName(listElem) + ") — read it via the list's own dump 'values', not #*";
                    return -1;
                }
                return Math.Max(0, Math.Min(size, capacity));
            }
            IntPtr elem = ElementClassOrZero(cls);
            if (elem != IntPtr.Zero)
            {
                if (il2cpp_class_is_valuetype(elem) != 0)
                {
                    error = "value-type element array (" + ClassName(elem) + ") — not indexable";
                    return -1;
                }
                int len = Marshal.ReadInt32(obj + Il2CppAbi.ArrayLengthOffset);
                if (len < 0 || len > 1 << 20) { error = "torn array length"; return -1; }
                return len;
            }
            if (TryDictLayout(obj, out var dict))
            {
                if (dict.Entries == IntPtr.Zero) return 0;
                if (dict.ValClass == IntPtr.Zero || il2cpp_class_is_valuetype(dict.ValClass) != 0)
                {
                    error = "value-type dictionary values (" + ClassName(dict.ValClass) + ") — read them from the dump's 'dict' entries";
                    return -1;
                }
                return dict.Count;
            }
            error = "not a list, array or dictionary (" + ClassName(cls) + ")";
            return -1;
        }

        /// <summary>Element N of a List&lt;T&gt; (_items+_size) or a reference-element
        /// IL2CPP array (e.g. <c>List&lt;T&gt;[]</c>, <c>BattleHero[]</c>).</summary>
        private static IntPtr ElementAt(IntPtr obj, int idx, out string error)
        {
            error = null;
            IntPtr cls = ClassOf(obj);
            uint itemsOff = FieldOffset(cls, "_items");
            uint sizeOff = FieldOffset(cls, "_size");

            // Preferred: the List<T> shape (_items backing array + _size).
            if (itemsOff != uint.MaxValue && sizeOff != uint.MaxValue)
            {
                IntPtr arr = ReadPointerField(obj, itemsOff);
                int size = Marshal.ReadInt32(obj + (int)sizeOff);
                if (arr == IntPtr.Zero) { error = "null backing array"; return IntPtr.Zero; }
                if (idx < 0 || idx >= size)
                {
                    error = "index " + idx + " out of range (size " + size + ")";
                    return IntPtr.Zero;
                }
                // CRASH GUARD (learned the hard way, twice): a List<int>/
                // List<Fixed> stores its elements INLINE. Reading those bytes as
                // a pointer and descending kills the game with an uncatchable
                // access violation. Primitive lists are readable as numbers on
                // the dump itself ("values"), never by indexing.
                IntPtr listElem = ElementClassOrZero(ClassOf(arr));
                if (listElem != IntPtr.Zero && il2cpp_class_is_valuetype(listElem) != 0)
                {
                    error = "value-type element list (" + ClassName(listElem)
                          + ") — read it via the list's own dump 'values', not #N";
                    return IntPtr.Zero;
                }
                return Marshal.ReadIntPtr(arr + Il2CppAbi.ArrayDataOffset + idx * IntPtr.Size);
            }

            // Raw IL2CPP array whose element is a reference type: the elements are
            // pointers we can safely read (length @0x18, data @0x20). Refuse
            // value-type element arrays (int[]/Fixed[]) — their inline bytes are
            // not pointers and dereferencing them would crash.
            IntPtr elem = ElementClassOrZero(cls);
            if (elem != IntPtr.Zero && il2cpp_class_is_valuetype(elem) == 0)
            {
                int len = Marshal.ReadInt32(obj + Il2CppAbi.ArrayLengthOffset);
                if (idx < 0 || idx >= len)
                {
                    error = "index " + idx + " out of range (array len " + len + ")";
                    return IntPtr.Zero;
                }
                return Marshal.ReadIntPtr(obj + Il2CppAbi.ArrayDataOffset + idx * IntPtr.Size);
            }

            // Dictionary`2: #N descends into entry N's VALUE (keys via '@N').
            if (TryDictLayout(obj, out var dict))
            {
                if (dict.Entries == IntPtr.Zero || idx < 0 || idx >= dict.Count)
                {
                    error = "index " + idx + " out of range (dict count " + dict.Count + ")";
                    return IntPtr.Zero;
                }
                if (dict.ValClass == IntPtr.Zero || il2cpp_class_is_valuetype(dict.ValClass) != 0)
                {
                    error = "value-type dictionary values (" + ClassName(dict.ValClass)
                          + ") — read them from the dump's 'dict' entries";
                    return IntPtr.Zero;
                }
                IntPtr value = Marshal.ReadIntPtr(
                    dict.Entries + Il2CppAbi.ArrayDataOffset + idx * dict.Stride + dict.ValOff);
                if (value == IntPtr.Zero) error = "entry " + idx + " value is null (freed slot)";
                return value;
            }

            // Queue`1: #N is the Nth element in dequeue order.
            if (TryQueueLayout(obj, out IntPtr qArr, out int qHead, out int qSize, out IntPtr qElem))
            {
                if (idx < 0 || idx >= qSize)
                {
                    error = "index " + idx + " out of range (queue size " + qSize + ")";
                    return IntPtr.Zero;
                }
                if (qElem == IntPtr.Zero || il2cpp_class_is_valuetype(qElem) != 0)
                {
                    error = "value-type element queue (" + ClassName(qElem)
                          + ") — read it via the dump's 'queue' items";
                    return IntPtr.Zero;
                }
                int qCap = Marshal.ReadInt32(qArr + Il2CppAbi.ArrayLengthOffset);
                int slot = qCap > 0 ? (qHead + idx) % qCap : 0;
                return Marshal.ReadIntPtr(qArr + Il2CppAbi.ArrayDataOffset + slot * IntPtr.Size);
            }

            error = "cannot index " + ClassName(cls)
                  + " (not a List<T>, reference array, Dictionary`2 or Queue`1)";
            return IntPtr.Zero;
        }

        /// <summary>The array element class, or Zero if not an array / on error.</summary>
        private static IntPtr ElementClassOrZero(IntPtr cls)
        {
            try
            {
                IntPtr elem = il2cpp_class_get_element_class(cls);
                // For a non-array class, il2cpp returns the class itself; treat
                // "element == self" as "not an array".
                return elem == cls ? IntPtr.Zero : elem;
            }
            catch { return IntPtr.Zero; }
        }

        /// <summary>Finds a method by name + arity on the class or a parent.</summary>
        public static IntPtr FindMethod(IntPtr klass, string name, int paramCount)
        {
            for (IntPtr k = klass; k != IntPtr.Zero; k = il2cpp_class_get_parent(k))
            {
                IntPtr iter = IntPtr.Zero, m;
                while ((m = il2cpp_class_get_methods(k, ref iter)) != IntPtr.Zero)
                {
                    if (Marshal.PtrToStringAnsi(il2cpp_method_get_name(m)) == name &&
                        il2cpp_method_get_param_count(m) == (uint)paramCount)
                        return m;
                }
                if (ClassName(k) == "Object") break;
            }
            return IntPtr.Zero;
        }

        /// <summary>The full il2cpp type name of a method's parameter, or null.</summary>
        public static string ParamTypeName(IntPtr method, uint index)
        {
            try
            {
                IntPtr t = il2cpp_method_get_param(method, index);
                return t == IntPtr.Zero ? null : Marshal.PtrToStringAnsi(il2cpp_type_get_name(t));
            }
            catch { return null; }
        }

        /// <summary>The class of a method's parameter type, or Zero.</summary>
        public static IntPtr ParamClass(IntPtr method, uint index)
        {
            try
            {
                IntPtr t = il2cpp_method_get_param(method, index);
                return t == IntPtr.Zero ? IntPtr.Zero : il2cpp_class_from_type(t);
            }
            catch { return IntPtr.Zero; }
        }

        /// <summary>
        /// Finds a method by name whose parameter type NAMES each contain EVERY
        /// substring of the corresponding entry (arity = the outer length; the
        /// inner substrings ride out il2cpp's generic-name bracket flavor).
        /// Safety rule #1 made mechanical: array/nullable marshalling must
        /// never bind an overload of a different shape just because the arity
        /// matched.
        /// </summary>
        public static IntPtr FindMethodTyped(IntPtr klass, string name, string[][] paramTypeContains)
        {
            for (IntPtr k = klass; k != IntPtr.Zero; k = il2cpp_class_get_parent(k))
            {
                IntPtr iter = IntPtr.Zero, m;
                while ((m = il2cpp_class_get_methods(k, ref iter)) != IntPtr.Zero)
                {
                    if (Marshal.PtrToStringAnsi(il2cpp_method_get_name(m)) != name) continue;
                    if (il2cpp_method_get_param_count(m) != (uint)paramTypeContains.Length) continue;
                    bool ok = true;
                    for (int i = 0; i < paramTypeContains.Length && ok; i++)
                    {
                        string pt = ParamTypeName(m, (uint)i) ?? "";
                        foreach (string part in paramTypeContains[i])
                            if (!pt.Contains(part)) { ok = false; break; }
                    }
                    if (ok) return m;
                }
                if (ClassName(k) == "Object") break;
            }
            return IntPtr.Zero;
        }

        /// <summary>
        /// Allocates an il2cpp <c>Int32[]</c> through the INTEROP layer and
        /// fills it. Deliberately not raw: the first cut called
        /// <c>il2cpp_array_new_specific</c> + <c>il2cpp_gchandle_new</c>
        /// directly and the gchandle call killed the game every time (the raw
        /// allocation itself was fine — log bisect).
        /// <c>Il2CppStructArray&lt;int&gt;</c> allocates AND keeps the object
        /// rooted for as long as the returned wrapper is alive, so the caller
        /// just has to hold it across the invoke (<c>GC.KeepAlive</c>).
        /// </summary>
        public static Il2CppStructArray<int> NewIntArray(int[] values)
        {
            var arr = new Il2CppStructArray<int>(values.Length);
            for (int i = 0; i < values.Length; i++) arr[i] = values[i];
            return arr;
        }

        /// <summary>
        /// The raw struct bytes of a <c>Nullable&lt;Int32&gt;</c> argument, laid
        /// out per the parameter's OWN class metadata (field offsets are reported
        /// boxed-form; minus the header for the inline form — same rule the
        /// nullable READ path uses). Null (empty) = all-zero bytes. il2cpp's
        /// runtime invokers take value-type args as a pointer to the full struct,
        /// so these bytes are passed pinned as the argument slot.
        /// </summary>
        public static byte[] NullableIntBytes(IntPtr nullableClass, int? value, out string error)
        {
            error = null;
            int size = 0;
            try { size = il2cpp_class_instance_size(nullableClass) - Il2CppAbi.BoxedValueOffset; }
            catch { }
            if (size <= 0 || size > 64)
            {
                error = "bad Nullable layout (size " + size + ")";
                return null;
            }
            var bytes = new byte[size];
            if (value == null) return bytes;
            uint hasOff = FieldOffset(nullableClass, "hasValue");
            uint valOff = FieldOffset(nullableClass, "value");
            if (hasOff == uint.MaxValue || valOff == uint.MaxValue)
            {
                error = "Nullable hasValue/value fields not found";
                return null;
            }
            int hasAt = (int)hasOff - Il2CppAbi.BoxedValueOffset;
            int valAt = (int)valOff - Il2CppAbi.BoxedValueOffset;
            if (hasAt < 0 || valAt < 0 || hasAt >= size || valAt + 4 > size)
            {
                error = "Nullable offsets out of range";
                return null;
            }
            bytes[hasAt] = 1;
            BitConverter.GetBytes(value.Value).CopyTo(bytes, valAt);
            return bytes;
        }

        /// <summary>
        /// Invokes with PRE-MARSHALLED argument slots: each entry is exactly what
        /// il2cpp expects in its args array — the object pointer itself for a
        /// reference parameter, a pointer to the raw value bytes for a value-type
        /// parameter. The caller owns rooting/pinning of whatever the slots
        /// reference.
        /// </summary>
        public static IntPtr InvokeSlots(IntPtr method, IntPtr instance, IntPtr[] slots)
        {
            var pinList = GCHandle.Alloc(slots, GCHandleType.Pinned);
            try
            {
                IntPtr exc = IntPtr.Zero;
                IntPtr result = il2cpp_runtime_invoke(
                    method, instance, pinList.AddrOfPinnedObject(), ref exc);
                if (exc != IntPtr.Zero) throw new InvalidOperationException("il2cpp method threw");
                return result;
            }
            finally { pinList.Free(); }
        }

        /// <summary>
        /// Reads back a freshly built <c>Int32[]</c> — the self-check that
        /// proves array marshalling (class, length, contents) WITHOUT invoking
        /// any game code.
        /// </summary>
        public static string DescribeIntArray(IntPtr arr)
        {
            if (arr == IntPtr.Zero) return "null";
            try
            {
                int len = Marshal.ReadInt32(arr + Il2CppAbi.ArrayLengthOffset);
                if (len < 0 || len > 4096) return Json.Error("implausible length");
                var sb = new StringBuilder(64);
                sb.Append("{\"length\":").Append(len).Append(",\"values\":[");
                for (int i = 0; i < len; i++)
                {
                    if (i > 0) sb.Append(',');
                    sb.Append(Marshal.ReadInt32(arr + Il2CppAbi.ArrayDataOffset + i * 4));
                }
                sb.Append("]}");
                return sb.ToString();
            }
            catch { return Json.Error("unreadable"); }
        }

        /// <summary>
        /// Renders an invoke's return pointer: null, a leaf value, a primitive
        /// array's numbers (how <c>SelectedHeroIds()</c>-style getters reveal
        /// the id space a start method expects), or a type marker. Read-only
        /// and bounded — it reuses the same guards as the walker's dumps.
        /// </summary>
        public static string DescribeResult(IntPtr result)
        {
            if (result == IntPtr.Zero) return "null";
            try
            {
                string leaf = ValueOf(result);
                if (leaf != null) return leaf;
                IntPtr cls = ClassOf(result);
                string cn = ClassName(cls) ?? "?";
                if (cn.EndsWith("[]"))
                {
                    IntPtr elem = ElementClassOrZero(cls);
                    string en = ClassName(elem) ?? "?";
                    if (elem != IntPtr.Zero && il2cpp_class_is_valuetype(elem) != 0
                        && (en == "Int32" || en == "UInt32" || IsEnum(elem)))
                        return "{\"type\":" + Json.String(cn) + ",\"array\":" + DescribeIntArray(result) + "}";
                    return "{\"type\":" + Json.String(cn) + "}";
                }
                // A List/Dictionary/Queue return shows its CONTENTS — but only
                // those: the full DumpContext would bury a three-element list
                // under the BCL's ~80 methods.
                if (cn.StartsWith("List`1") || cn.StartsWith("Dictionary`2") || cn.StartsWith("Queue`1"))
                {
                    var sb = new StringBuilder(128);
                    sb.Append("{\"type\":").Append(Json.String(cn));
                    AppendPrimitiveValues(sb, result, cls);
                    AppendDictionaryEntries(sb, result, cls, false);
                    AppendQueueItems(sb, result, cls, false);
                    uint sizeOff = FieldOffset(cls, "_size");
                    if (sizeOff != uint.MaxValue)
                        sb.Append(",\"count\":").Append(Marshal.ReadInt32(result + (int)sizeOff));
                    sb.Append('}');
                    return sb.ToString();
                }
                return "{\"type\":" + Json.String(cn) + "}";
            }
            catch { return Json.Error("unreadable result"); }
        }

        /// <summary>Invokes a zero-arg method on a native instance, returning its
        /// result pointer (Zero for void). Throws on IL2CPP exception.</summary>
        public static IntPtr InvokeVoid(IntPtr method, IntPtr instance)
        {
            IntPtr exc = IntPtr.Zero;
            IntPtr result = il2cpp_runtime_invoke(method, instance, IntPtr.Zero, ref exc);
            if (exc != IntPtr.Zero) throw new InvalidOperationException("il2cpp method threw");
            return result;
        }

        /// <summary>
        /// Invokes a one-int-arg method. IL2CPP marshals bool exactly like a
        /// 4-byte int, so this also serves bool parameters (0/1) — which is why
        /// numeric context-call args can always take this path.
        /// </summary>
        public static void InvokeInt(IntPtr method, IntPtr instance, int value)
        {
            int[] argBuf = { value };
            var pinArg = GCHandle.Alloc(argBuf, GCHandleType.Pinned);
            try
            {
                Invoke(method, instance, pinArg.AddrOfPinnedObject());
            }
            finally { pinArg.Free(); }
        }

        /// <summary>
        /// Invokes a one-REFERENCE-arg method: il2cpp takes the argument list as
        /// pointers-to-values, and for a reference parameter the value IS the
        /// object pointer — so the arg slot holds the pointer itself.
        /// </summary>
        public static void InvokeObject(IntPtr method, IntPtr instance, IntPtr arg)
            => Invoke(method, instance, arg);

        /// <summary>Invokes a method with its argument list as il2cpp takes it;
        /// throws when the method did.</summary>
        private static void Invoke(IntPtr method, IntPtr instance, params IntPtr[] argList)
        {
            var pinList = GCHandle.Alloc(argList, GCHandleType.Pinned);
            try
            {
                IntPtr exc = IntPtr.Zero;
                il2cpp_runtime_invoke(method, instance, pinList.AddrOfPinnedObject(), ref exc);
                if (exc != IntPtr.Zero) throw new InvalidOperationException("il2cpp method threw");
            }
            finally { pinList.Free(); }
        }

        /// <summary>
        /// Invokes a two-int-arg method — e.g. the battle generator's
        /// `CreateCmdManually(Int32 skillId, Int32 targetId)`.
        /// </summary>
        public static void InvokeIntInt(IntPtr method, IntPtr instance, int a, int b)
        {
            int[] first = { a };
            int[] second = { b };
            var pinA = GCHandle.Alloc(first, GCHandleType.Pinned);
            var pinB = GCHandle.Alloc(second, GCHandleType.Pinned);
            try
            {
                Invoke(method, instance, pinA.AddrOfPinnedObject(), pinB.AddrOfPinnedObject());
            }
            finally { pinA.Free(); pinB.Free(); }
        }

        /// <summary>
        /// Invokes a two-arg method taking (int, reference) — e.g. a command
        /// factory that takes an id plus a game object.
        /// </summary>
        public static void InvokeIntObject(IntPtr method, IntPtr instance, int value, IntPtr arg)
        {
            int[] argBuf = { value };
            var pinArg = GCHandle.Alloc(argBuf, GCHandleType.Pinned);
            try
            {
                Invoke(method, instance, pinArg.AddrOfPinnedObject(), arg);
            }
            finally { pinArg.Free(); }
        }

        private static GameObject FindDialog(string name)
        {
            foreach (string container in DialogContainers)
            {
                var root = GameObject.Find(container);
                if (root == null) continue;
                var t = root.transform;
                for (int i = 0; i < t.childCount; i++)
                {
                    var child = t.GetChild(i);
                    if (child.gameObject.activeInHierarchy && child.name == name)
                        return child.gameObject;
                }
            }
            return null;
        }
    }
}

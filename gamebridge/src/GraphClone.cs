using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

using static Ruestmeister.GameBridge.Il2Cpp;

namespace Ruestmeister.GameBridge
{
    /// <summary>
    /// A deep copy of a held object's graph, made in place on the il2cpp heap
    /// — the snapshot a battle shadow is restored from instead of replaying
    /// its whole record (BACKLOG B1b; battle-engine.md "State snapshot").
    ///
    /// The caller says what is COPIED: classes whose full name starts with one
    /// of the <c>copy</c> prefixes, minus the <c>share</c> names; every array
    /// and every System.Collections.Generic collection reached from a copied
    /// object is copied too. Everything else — static game data, the setup,
    /// strings, delegates — is SHARED by reference, so no link is ever lost
    /// the way a serializer round trip loses it. Identity is kept: an object
    /// reached twice is copied once. Every reference written goes through the
    /// GC's write barrier, and every new object is pinned until the copy is
    /// held. No game type is named here — the prefixes come with the request.
    /// </summary>
    internal static class GraphClone
    {
        [DllImport("kernel32.dll")] private static extern UIntPtr VirtualQuery(IntPtr address, out MemoryInfo info, UIntPtr length);

        [StructLayout(LayoutKind.Sequential)]
        private struct MemoryInfo
        {
            public IntPtr BaseAddress, AllocationBase;
            public uint AllocationProtect;
            public IntPtr RegionSize;
            public uint State, Protect, Type;
        }

        private const uint MemCommit = 0x1000, PageGuard = 0x100, PageNoAccess = 0x01;

        /// <summary>Whether <paramref name="p"/> and the 16 bytes after it are
        /// committed, readable memory — asked in a census before following a
        /// pointer read out of a struct, so a wrong layout is reported, not a
        /// crash. A system call: asked on every such pointer it made a copy
        /// of a battle's statistics take 2.3 s, so a copy trusts the layouts a
        /// census has checked.</summary>
        private static bool Readable(IntPtr p)
        {
            if ((long)p < 0x10000 || ((long)p & 7) != 0) return false;
            if (VirtualQuery(p, out var mi, (UIntPtr)Marshal.SizeOf<MemoryInfo>()) == UIntPtr.Zero) return false;
            if (mi.State != MemCommit || (mi.Protect & (PageGuard | PageNoAccess)) != 0 || mi.Protect == 0) return false;
            return (long)p + 16 <= (long)mi.BaseAddress + (long)mi.RegionSize;
        }

        // Il2CppTypeEnum values that hold a reference, and the struct ones.
        private const int TypeString = 0x0e, TypeValueType = 0x11, TypeClass = 0x12, TypeArray = 0x14,
            TypeGenericInst = 0x15, TypeObject = 0x1c, TypeSzArray = 0x1d;
        private const int FieldStatic = 0x10;

        /// <summary>One instance field: where it sits, and whether it is a
        /// reference or a struct that may carry references.</summary>
        private struct Slot
        {
            public int Offset;
            public bool IsRef;
            public IntPtr Struct; // the struct's class, when it is one worth walking
        }

        private sealed class Run
        {
            public string[] Copy;
            public HashSet<string> Share;
            public bool Census;
            public readonly Dictionary<IntPtr, IntPtr> Memo = new Dictionary<IntPtr, IntPtr>(4096);
            /// <summary>Which classes are copied, kept across runs per
            /// copy/share list: a shadow is put back hundreds of times a turn
            /// with the same lists, and each run learned every class again.</summary>
            public Dictionary<IntPtr, bool> Decided;
            public readonly Dictionary<string, int> Copied = new Dictionary<string, int>();
            public readonly Dictionary<string, int> Shared = new Dictionary<string, int>();
            public readonly List<IntPtr> Pins = new List<IntPtr>(); // GC handles: pointer-sized in this Unity
            public readonly List<string> Bad = new List<string>();
            public string Where = "";
            public bool InStruct;
            public long Elements, Largest;
            /// <summary>Objects copied but not yet rewired: (source, copy,
            /// class). A queue, never recursion — a long chain of objects
            /// overflowed the stack and took the game with it.</summary>
            public readonly Queue<(IntPtr src, IntPtr copy, IntPtr klass)> Work =
                new Queue<(IntPtr, IntPtr, IntPtr)>();
        }

        private static readonly Dictionary<IntPtr, Slot[]> SlotsByClass = new Dictionary<IntPtr, Slot[]>();
        private static readonly Dictionary<string, Dictionary<IntPtr, bool>> DecidedByLists =
            new Dictionary<string, Dictionary<IntPtr, bool>>();
        private static readonly Dictionary<IntPtr, int> ElementSizeByClass = new Dictionary<IntPtr, int>();
        private static readonly Dictionary<IntPtr, string> NameByClass = new Dictionary<IntPtr, string>();

        /// <summary>The <c>/graph-clone</c> route: copies the graph of the
        /// object held as <paramref name="from"/> and holds the copy as
        /// <paramref name="hold"/>; with <paramref name="census"/> it only
        /// walks and counts what it would copy and what it would share.</summary>
        public static string Serve(string from, string hold, string copy, string share, bool census)
        {
            var root = Held.Get(from);
            if (root == null) return Json.Error("nothing held as '" + from + "'");
            if (string.IsNullOrEmpty(copy)) return Json.Error("copy (class-name prefixes) required");
            if (!census && string.IsNullOrEmpty(hold)) return Json.Error("hold required");
            string lists = copy + "|" + (share ?? "");
            if (!DecidedByLists.TryGetValue(lists, out var decided))
                DecidedByLists[lists] = decided = new Dictionary<IntPtr, bool>();
            var run = new Run
            {
                Copy = copy.Split(new[] { ',' }, StringSplitOptions.RemoveEmptyEntries),
                Share = new HashSet<string>((share ?? "").Split(new[] { ',' }, StringSplitOptions.RemoveEmptyEntries)),
                Census = census,
                Decided = decided,
            };
            var watch = System.Diagnostics.Stopwatch.StartNew();
            try
            {
                IntPtr result = Clone(run, root.Pointer);
                // Only the root is pinned: every copy is written into its
                // parent the moment it is made, so it is reachable from the
                // root from then on, and the one in hand is on this thread's
                // stack, which the conservative GC scans. A handle per object
                // made the copy thirty times slower than the walk.
                if (!census) run.Pins.Add(il2cpp_gchandle_new(result, false));
                while (run.Work.Count > 0)
                {
                    var (src, dup, klass) = run.Work.Dequeue();
                    // Where a census reports a bad pointer; a copy reports none.
                    if (run.Census) run.Where = NameOf(klass);
                    if (IsArray(klass)) RewireArray(run, src, dup, klass);
                    else Rewire(run, dup, dup, src, SlotsOf(klass, 0));
                }
                string heldErr = census ? null : Held.Put(hold, new Il2CppSystem.Object(result));
                if (heldErr != null) return Json.Error(heldErr);
            }
            catch (Exception ex)
            {
                return Json.Error("graph-clone: " + ex.GetBaseException().Message);
            }
            finally
            {
                foreach (IntPtr h in run.Pins) il2cpp_gchandle_free(h);
            }
            var sb = new StringBuilder(4096);
            sb.Append("{\"ok\":true,\"ms\":").Append(watch.ElapsedMilliseconds)
              .Append(",\"objects\":").Append(run.Memo.Count)
              .Append(",\"elements\":").Append(run.Elements)
              .Append(",\"largest\":").Append(run.Largest);
            Tally(sb, "copied", run.Copied);
            Tally(sb, "shared", run.Shared);
            sb.Append(",\"bad\":[");
            for (int i = 0; i < run.Bad.Count; i++) sb.Append(i > 0 ? "," : "").Append(Json.String(run.Bad[i]));
            sb.Append(']');
            if (!census) sb.Append(",\"held\":").Append(Json.String(hold));
            return sb.Append('}').ToString();
        }

        private static void Tally(StringBuilder sb, string key, Dictionary<string, int> counts)
        {
            sb.Append(",\"").Append(key).Append("\":{");
            bool first = true;
            foreach (var kv in counts)
            {
                if (!first) sb.Append(',');
                first = false;
                sb.Append(Json.String(kv.Key)).Append(':').Append(kv.Value);
            }
            sb.Append('}');
        }

        private static string NameOf(IntPtr klass)
        {
            if (NameByClass.TryGetValue(klass, out var n)) return n;
            string name = Marshal.PtrToStringAnsi(il2cpp_class_get_name(klass));
            // A nested class has no namespace of its own: take its outer one's.
            IntPtr outer = klass;
            string ns = Marshal.PtrToStringAnsi(il2cpp_class_get_namespace(klass));
            while (string.IsNullOrEmpty(ns))
            {
                IntPtr d = il2cpp_class_get_declaring_type(outer);
                if (d == IntPtr.Zero) break;
                name = Marshal.PtrToStringAnsi(il2cpp_class_get_name(d)) + "+" + name;
                ns = Marshal.PtrToStringAnsi(il2cpp_class_get_namespace(d));
                outer = d;
            }
            n = string.IsNullOrEmpty(ns) ? name : ns + "." + name;
            NameByClass[klass] = n;
            return n;
        }

        private static bool IsArray(IntPtr klass) => il2cpp_class_get_rank(klass) > 0;

        /// <summary>One element's stride: a pointer for a reference element,
        /// the struct's own size for a struct (its instance size less the
        /// boxed header) — il2cpp_class_array_element_size gave a stride that
        /// read a Dictionary's entries out of step.</summary>
        private static int ElementSize(IntPtr arrayClass)
        {
            if (ElementSizeByClass.TryGetValue(arrayClass, out int known)) return known;
            IntPtr elem = il2cpp_class_get_element_class(arrayClass);
            int size;
            if (il2cpp_class_is_valuetype(elem) == 0) size = IntPtr.Size;
            else
            {
                il2cpp_runtime_class_init(elem);
                size = il2cpp_class_instance_size(elem) - Il2CppAbi.BoxedValueOffset;
            }
            ElementSizeByClass[arrayClass] = size;
            return size;
        }

        private static bool ShouldCopy(Run run, IntPtr klass)
        {
            if (run.Decided.TryGetValue(klass, out bool yes)) return yes;
            string name = NameOf(klass);
            if (IsArray(klass)) yes = true;
            else if (run.Share.Contains(name) || name == "System.String") yes = false;
            else if (name.StartsWith("System.Collections.Generic.", StringComparison.Ordinal)) yes = true;
            else
            {
                yes = false;
                foreach (var p in run.Copy)
                    if (name.StartsWith(p, StringComparison.Ordinal)) { yes = true; break; }
            }
            run.Decided[klass] = yes;
            return yes;
        }

        private static void Count(Dictionary<string, int> d, string name)
            => d[name] = d.TryGetValue(name, out int n) ? n + 1 : 1;

        private static IntPtr Clone(Run run, IntPtr obj)
        {
            if (obj == IntPtr.Zero) return IntPtr.Zero;
            if (run.Memo.TryGetValue(obj, out IntPtr done)) return done;
            if (run.Census && run.InStruct && (!Readable(obj) || !Readable(Marshal.ReadIntPtr(obj))))
            {
                if (run.Bad.Count < 20) run.Bad.Add(run.Where + " -> 0x" + obj.ToString("x"));
                run.Memo[obj] = obj;
                return obj;
            }
            IntPtr klass = il2cpp_object_get_class(obj);
            if (!ShouldCopy(run, klass))
            {
                run.Memo[obj] = obj;
                if (run.Census) Count(run.Shared, NameOf(klass));
                return obj;
            }
            // The tallies are the census's report: a copy does not name
            // every object it makes.
            if (run.Census) Count(run.Copied, NameOf(klass));
            IntPtr copy = obj;
            if (IsArray(klass))
            {
                if (!run.Census)
                {
                    long len = Marshal.ReadInt64(obj + Il2CppAbi.ArrayLengthOffset);
                    int size = ElementSize(klass);
                    copy = il2cpp_array_new(il2cpp_class_get_element_class(klass), (ulong)len);
                    CopyBytes(obj + Il2CppAbi.ArrayDataOffset, copy + Il2CppAbi.ArrayDataOffset, (int)(len * size));
                }
            }
            else if (!run.Census)
            {
                copy = il2cpp_object_new(klass);
                int size = il2cpp_class_instance_size(klass);
                CopyBytes(obj + Il2CppAbi.BoxedValueOffset, copy + Il2CppAbi.BoxedValueOffset,
                    size - Il2CppAbi.BoxedValueOffset);
            }
            run.Memo[obj] = copy;
            run.Work.Enqueue((obj, copy, klass));
            return copy;
        }

        private static void RewireArray(Run run, IntPtr arr, IntPtr copy, IntPtr klass)
        {
            long len = Marshal.ReadInt64(arr + Il2CppAbi.ArrayLengthOffset);
            run.Elements += len;
            run.Largest = Math.Max(run.Largest, len);
            IntPtr elem = il2cpp_class_get_element_class(klass);
            int size = ElementSize(klass);
            bool valueType = il2cpp_class_is_valuetype(elem) != 0;
            IntPtr src = arr + Il2CppAbi.ArrayDataOffset, dst = copy + Il2CppAbi.ArrayDataOffset;
            if (!valueType)
            {
                for (long i = 0; i < len; i++)
                    Relink(run, copy, dst + (int)(i * size), Marshal.ReadIntPtr(src + (int)(i * size)));
            }
            else
            {
                Slot[] slots = StructSlots(elem);
                if (slots.Length > 0)
                {
                    run.InStruct = true;
                    for (long i = 0; i < len; i++)
                        Rewire(run, copy, dst + (int)(i * size), src + (int)(i * size), slots);
                    run.InStruct = false;
                }
            }
        }

        /// <summary>Rewrites every reference in one object or struct body:
        /// <paramref name="dstBase"/> inside <paramref name="owner"/>, read
        /// from <paramref name="srcBase"/>.</summary>
        private static void Rewire(Run run, IntPtr owner, IntPtr dstBase, IntPtr srcBase, Slot[] slots)
        {
            foreach (var s in slots)
            {
                if (s.IsRef)
                    Relink(run, owner, dstBase + s.Offset, Marshal.ReadIntPtr(srcBase + s.Offset));
                else
                {
                    // The path a census reports is built only in a census:
                    // a string per struct field made a copy pay for it.
                    string was = run.Where;
                    if (run.Census) run.Where = was + "/" + NameOf(s.Struct) + "@" + s.Offset;
                    bool inStruct = run.InStruct;
                    run.InStruct = true;
                    Rewire(run, owner, dstBase + s.Offset, srcBase + s.Offset, StructSlots(s.Struct));
                    run.InStruct = inStruct;
                    run.Where = was;
                }
            }
        }

        /// <summary>Points one reference of the copy at the copy of what the
        /// original points at. The raw byte copy already holds the original's
        /// pointer, so a null or a shared object needs no write: only a
        /// reference that changes goes through the write barrier — a battle's
        /// statistics hold thousands of mostly empty arrays.</summary>
        private static void Relink(Run run, IntPtr owner, IntPtr at, IntPtr value)
        {
            if (value == IntPtr.Zero) return;
            IntPtr copy = Clone(run, value);
            if (!run.Census && copy != value) il2cpp_gc_wbarrier_set_field(owner, at, copy);
        }

        [DllImport("kernel32.dll", EntryPoint = "RtlMoveMemory")]
        private static extern void MoveMemory(IntPtr to, IntPtr from, UIntPtr count);

        private static void CopyBytes(IntPtr from, IntPtr to, int count)
        {
            if (count > 0) MoveMemory(to, from, (UIntPtr)count);
        }

        /// <summary>A struct's slots as laid out inline (an array element, a
        /// field inside another object). The offsets il2cpp reports for a
        /// struct normally count the boxed header; for some generic structs
        /// (a Dictionary's Entry, a ValueTuple) they did not, and reading them
        /// less the header hit the hash and next ints. So the header comes off
        /// only when the smallest offset shows it is there.</summary>
        private static Slot[] StructSlots(IntPtr klass)
        {
            if (StructByClass.TryGetValue(klass, out var cached)) return cached;
            il2cpp_runtime_class_init(klass);
            int min = int.MaxValue;
            IntPtr iter = IntPtr.Zero;
            IntPtr f;
            while ((f = il2cpp_class_get_fields(klass, ref iter)) != IntPtr.Zero)
                if ((il2cpp_field_get_flags(f) & FieldStatic) == 0)
                    min = Math.Min(min, (int)il2cpp_field_get_offset(f));
            var slots = SlotsOf(klass, min != int.MaxValue && min >= Il2CppAbi.BoxedValueOffset ? Il2CppAbi.BoxedValueOffset : 0);
            StructByClass[klass] = slots;
            return slots;
        }

        private static readonly Dictionary<IntPtr, Slot[]> StructByClass = new Dictionary<IntPtr, Slot[]>();

        /// <summary>The instance fields of <paramref name="klass"/> and its
        /// parents that hold a reference, or a struct that may; offsets less
        /// <paramref name="headerAdjust"/> (a struct's field offsets count the
        /// boxed header it does not have inline).</summary>
        private static Slot[] SlotsOf(IntPtr klass, int headerAdjust)
        {
            IntPtr key = klass + headerAdjust; // the same class, two layouts
            if (SlotsByClass.TryGetValue(key, out var cached)) return cached;
            il2cpp_runtime_class_init(klass);
            var list = new List<Slot>();
            for (IntPtr k = klass; k != IntPtr.Zero; k = il2cpp_class_get_parent(k))
            {
                IntPtr iter = IntPtr.Zero;
                IntPtr f;
                while ((f = il2cpp_class_get_fields(k, ref iter)) != IntPtr.Zero)
                {
                    if ((il2cpp_field_get_flags(f) & FieldStatic) != 0) continue;
                    IntPtr type = il2cpp_field_get_type(f);
                    int t = il2cpp_type_get_type(type);
                    int offset = (int)il2cpp_field_get_offset(f) - headerAdjust;
                    if (t == TypeString || t == TypeClass || t == TypeObject || t == TypeSzArray || t == TypeArray)
                    {
                        list.Add(new Slot { Offset = offset, IsRef = true });
                    }
                    else if (t == TypeValueType || t == TypeGenericInst)
                    {
                        IntPtr fc = il2cpp_class_from_type(type);
                        if (fc == IntPtr.Zero) continue;
                        if (il2cpp_class_is_valuetype(fc) == 0)
                            list.Add(new Slot { Offset = offset, IsRef = true });
                        else if (il2cpp_class_is_enum(fc) == 0 && StructSlots(fc).Length > 0)
                            list.Add(new Slot { Offset = offset, Struct = fc });
                    }
                }
            }
            var slots = list.ToArray();
            SlotsByClass[key] = slots;
            return slots;
        }
    }
}

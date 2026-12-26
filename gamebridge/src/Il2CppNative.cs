using System;
using System.Runtime.InteropServices;

using static Ruestmeister.GameBridge.Il2Cpp;

namespace Ruestmeister.GameBridge
{
    /// <summary>
    /// Raw IL2CPP construction and invocation.
    ///
    /// Some game commands come out broken when constructed through managed
    /// interop reflection — the managed wrapper exists but its native side
    /// stays uninitialized, so executing them silently does nothing. This
    /// builds such commands the way the game itself does: allocate the
    /// native object, then call its constructor and Execute through
    /// il2cpp_runtime_invoke.
    /// </summary>
    internal static class Il2CppNative
    {







        /// <summary>
        /// Natively constructs <paramref name="commandType"/> with the given
        /// int arguments and runs its zero-arg Execute. Throws with a
        /// specific reason on any failure.
        /// </summary>
        public static void ConstructAndExecute(Type commandType, int[] args)
        {
            IntPtr klass = ClassPointer(commandType)
                ?? throw new InvalidOperationException("no native class for " + commandType.Name);

            IntPtr ctor = FindMethod(klass, ".ctor", args.Length);
            if (ctor == IntPtr.Zero)
                throw new InvalidOperationException(
                    "no native " + args.Length + "-arg constructor on " + commandType.Name);
            IntPtr execute = FindMethod(klass, "Execute", 0);
            if (execute == IntPtr.Zero)
                throw new InvalidOperationException("no native Execute on " + commandType.Name);

            IntPtr instance = il2cpp_object_new(klass);
            if (instance == IntPtr.Zero)
                throw new InvalidOperationException("native allocation failed for " + commandType.Name);

            Invoke(ctor, instance, args, commandType.Name + " ctor");

            // Managed wrapper keeps the native object alive through interop
            // bookkeeping during the async server round trip. Best-effort.
            object keepAlive = null;
            try { keepAlive = Activator.CreateInstance(commandType, instance); } catch { }

            Invoke(execute, instance, Array.Empty<int>(), commandType.Name + " Execute");
            GC.KeepAlive(keepAlive);
        }

        private static void Invoke(IntPtr method, IntPtr instance, int[] args, string what)
        {
            IntPtr exception = IntPtr.Zero;
            if (args.Length == 0)
            {
                il2cpp_runtime_invoke(method, instance, IntPtr.Zero, ref exception);
            }
            else
            {
                // il2cpp_runtime_invoke takes an array of pointers, one per
                // argument, each pointing at the unboxed value.
                var values = GCHandle.Alloc(args, GCHandleType.Pinned);
                try
                {
                    var pointers = new IntPtr[args.Length];
                    for (int i = 0; i < args.Length; i++)
                        pointers[i] = values.AddrOfPinnedObject() + i * sizeof(int);
                    var pointerList = GCHandle.Alloc(pointers, GCHandleType.Pinned);
                    try
                    {
                        il2cpp_runtime_invoke(
                            method, instance, pointerList.AddrOfPinnedObject(), ref exception);
                    }
                    finally { pointerList.Free(); }
                }
                finally { values.Free(); }
            }
            if (exception != IntPtr.Zero)
                throw new InvalidOperationException("native exception in " + what);
        }

        /// <summary>The IL2CPP class pointer interop tracks for a managed proxy type.</summary>
        private static IntPtr? ClassPointer(Type type)
        {
            var store = typeof(Il2CppInterop.Runtime.Il2CppClassPointerStore<>).MakeGenericType(type);
            var field = store.GetField(
                "NativeClassPtr",
                System.Reflection.BindingFlags.Public | System.Reflection.BindingFlags.Static);
            var value = field?.GetValue(null);
            if (value is IntPtr ptr && ptr != IntPtr.Zero) return ptr;
            return null;
        }

        /// <summary>Finds a method by name + arity, walking up the class hierarchy.</summary>
        private static IntPtr FindMethod(IntPtr klass, string name, int paramCount)
        {
            for (IntPtr k = klass; k != IntPtr.Zero; k = il2cpp_class_get_parent(k))
            {
                IntPtr iter = IntPtr.Zero;
                IntPtr method;
                while ((method = il2cpp_class_get_methods(k, ref iter)) != IntPtr.Zero)
                {
                    string methodName = Marshal.PtrToStringAnsi(il2cpp_method_get_name(method));
                    if (methodName == name && il2cpp_method_get_param_count(method) == paramCount)
                        return method;
                }
                string className = Marshal.PtrToStringAnsi(il2cpp_class_get_name(k)) ?? "";
                if (className == "Object" || className.Length == 0) break;
            }
            return IntPtr.Zero;
        }
    }
}

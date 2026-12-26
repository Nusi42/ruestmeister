using System;
using System.Runtime.InteropServices;

namespace Ruestmeister.GameBridge
{
    /// <summary>
    /// The il2cpp runtime API the plugin calls, declared once. Every file
    /// that talks to the native runtime reads these through
    /// <c>using static Ruestmeister.GameBridge.Il2Cpp;</c> — a signature fixed
    /// here is fixed for every caller.
    /// </summary>
    internal static class Il2Cpp
    {
        [DllImport("GameAssembly", ExactSpelling = true)] internal static extern IntPtr il2cpp_array_new(IntPtr elementClass, ulong length);
        [DllImport("GameAssembly", ExactSpelling = true)] internal static extern int il2cpp_class_array_element_size(IntPtr klass);
        [DllImport("GameAssembly", ExactSpelling = true)] internal static extern IntPtr il2cpp_class_from_type(IntPtr type);
        [DllImport("GameAssembly", ExactSpelling = true)] internal static extern IntPtr il2cpp_class_get_declaring_type(IntPtr klass);
        [DllImport("GameAssembly", ExactSpelling = true)] internal static extern IntPtr il2cpp_class_get_element_class(IntPtr klass);
        [DllImport("GameAssembly", ExactSpelling = true)] internal static extern IntPtr il2cpp_class_get_fields(IntPtr klass, ref IntPtr iter);
        [DllImport("GameAssembly", ExactSpelling = true)] internal static extern IntPtr il2cpp_class_get_methods(IntPtr klass, ref IntPtr iter);
        [DllImport("GameAssembly", ExactSpelling = true)] internal static extern IntPtr il2cpp_class_get_name(IntPtr klass);
        [DllImport("GameAssembly", ExactSpelling = true)] internal static extern IntPtr il2cpp_class_get_namespace(IntPtr klass);
        [DllImport("GameAssembly", ExactSpelling = true)] internal static extern IntPtr il2cpp_class_get_parent(IntPtr klass);
        [DllImport("GameAssembly", ExactSpelling = true)] internal static extern uint il2cpp_class_get_rank(IntPtr klass);
        [DllImport("GameAssembly", ExactSpelling = true)] internal static extern int il2cpp_class_instance_size(IntPtr klass);
        [DllImport("GameAssembly", ExactSpelling = true)] internal static extern byte il2cpp_class_is_enum(IntPtr klass);
        [DllImport("GameAssembly", ExactSpelling = true)] internal static extern byte il2cpp_class_is_valuetype(IntPtr klass);
        [DllImport("GameAssembly", ExactSpelling = true)] internal static extern int il2cpp_field_get_flags(IntPtr field);
        [DllImport("GameAssembly", ExactSpelling = true)] internal static extern IntPtr il2cpp_field_get_name(IntPtr field);
        [DllImport("GameAssembly", ExactSpelling = true)] internal static extern uint il2cpp_field_get_offset(IntPtr field);
        [DllImport("GameAssembly", ExactSpelling = true)] internal static extern IntPtr il2cpp_field_get_type(IntPtr field);
        [DllImport("GameAssembly", ExactSpelling = true)] internal static extern void il2cpp_gc_wbarrier_set_field(IntPtr obj, IntPtr targetAddress, IntPtr value);
        [DllImport("GameAssembly", ExactSpelling = true)] internal static extern void il2cpp_gchandle_free(IntPtr handle);
        [DllImport("GameAssembly", ExactSpelling = true)] internal static extern IntPtr il2cpp_gchandle_new(IntPtr obj, [MarshalAs(UnmanagedType.I1)] bool pinned);
        [DllImport("GameAssembly", ExactSpelling = true)] internal static extern IntPtr il2cpp_method_get_name(IntPtr method);
        [DllImport("GameAssembly", ExactSpelling = true)] internal static extern IntPtr il2cpp_method_get_param(IntPtr method, uint index);
        [DllImport("GameAssembly", ExactSpelling = true)] internal static extern uint il2cpp_method_get_param_count(IntPtr method);
        [DllImport("GameAssembly", ExactSpelling = true)] internal static extern IntPtr il2cpp_object_get_class(IntPtr obj);
        [DllImport("GameAssembly", ExactSpelling = true)] internal static extern IntPtr il2cpp_object_new(IntPtr klass);
        [DllImport("GameAssembly", ExactSpelling = true)] internal static extern void il2cpp_runtime_class_init(IntPtr klass);
        [DllImport("GameAssembly", ExactSpelling = true)] internal static extern IntPtr il2cpp_runtime_invoke(IntPtr method, IntPtr obj, IntPtr args, ref IntPtr exc);
        [DllImport("GameAssembly", ExactSpelling = true)] internal static extern IntPtr il2cpp_type_get_name(IntPtr type);
        [DllImport("GameAssembly", ExactSpelling = true)] internal static extern int il2cpp_type_get_type(IntPtr type);
    }
}

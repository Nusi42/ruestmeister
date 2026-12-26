// The IL2CPP-interop mscorlib shadow lacks the nullable-metadata attributes the
// C# compiler emits for reference types, causing CS0656. Declaring them here
// satisfies the compiler without pulling in the real BCL.
namespace System.Runtime.CompilerServices
{
    [AttributeUsage(AttributeTargets.All, AllowMultiple = true)]
    internal sealed class NullableAttribute : Attribute
    {
        public NullableAttribute(byte b) { }
        public NullableAttribute(byte[] b) { }
    }

    [AttributeUsage(AttributeTargets.All)]
    internal sealed class NullableContextAttribute : Attribute
    {
        public NullableContextAttribute(byte b) { }
    }
}

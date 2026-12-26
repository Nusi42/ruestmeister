namespace Ruestmeister.GameBridge
{
    /// <summary>
    /// The single source for IL2CPP runtime object-layout offsets (64-bit).
    ///
    /// These pin how the IL2CPP runtime lays out boxed values, strings and
    /// arrays in memory. They are ABI-level (tied to the IL2CPP/Unity runtime,
    /// not the game's data model), so a normal Raid content patch does not
    /// touch them — but they still live here in ONE place, reviewable field by
    /// field, so a Unity/IL2CPP engine upgrade is checked in a single spot.
    ///
    /// Game-version-specific field offsets (e.g. a battle-hero's Health offset,
    /// which a content patch CAN move) do NOT belong here — those go in the
    /// cross-language SSOT, shared/game-surface.json.
    /// </summary>
    internal static class Il2CppAbi
    {
        /// <summary>
        /// A boxed value type stores its value right after the object header
        /// (klass pointer + monitor pointer).
        /// </summary>
        public const int BoxedValueOffset = 0x10;

        /// <summary>System.String: the length (Int32) sits after the header.</summary>
        public const int StringLengthOffset = 0x10;

        /// <summary>System.String: the first UTF-16 char follows the length.</summary>
        public const int StringDataOffset = 0x14;

        /// <summary>Array header is klass, monitor, bounds, then the length here.</summary>
        public const int ArrayLengthOffset = 0x18;

        /// <summary>Array elements begin right after the length.</summary>
        public const int ArrayDataOffset = 0x20;
    }
}

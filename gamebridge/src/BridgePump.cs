using System;
using UnityEngine;

namespace Ruestmeister.GameBridge
{
    /// <summary>
    /// IL2CPP-injected component whose sole job is to drain the bridge's
    /// main-thread work queue once per frame. The IntPtr constructor is
    /// required by Il2CppInterop for injected managed types.
    /// </summary>
    public sealed class BridgePump : MonoBehaviour
    {
        public BridgePump(IntPtr handle) : base(handle) { }

        private void Update() => GameBridgePlugin.DrainMainThreadWork();
    }
}

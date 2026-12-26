using System;
using System.Diagnostics;
using UnityEngine;

namespace Ruestmeister.GameBridge
{
    /// <summary>
    /// The game's frame cap lifted for a while (<c>/frame-cap?uncapMs=N</c>):
    /// bridge work runs once per frame (<see cref="BridgePump"/>), so every
    /// request waits for the next one — at the game's 60 fps a shadow cast and
    /// its board read cost a frame each, ~17 ms, whatever the engine itself
    /// spends. While BEST searches, the cap goes (no target frame rate, no
    /// vsync) and frames come as fast as the game can draw them.
    ///
    /// A LEASE, not a switch: the cap comes back by itself when it runs out,
    /// so an app that died mid-search never leaves the game running hot.
    /// <c>uncapMs=0</c> gives it back at once. While held, the uncapped values
    /// are put back each frame should the game set its own.
    /// </summary>
    internal static class FrameCap
    {
        /// <summary>The longest lease one call may take.</summary>
        private const int MaxLeaseMs = 120_000;

        private static bool _held;
        private static int _savedFps;
        private static int _savedVsync;
        private static long _untilTicks;

        /// <summary>Main thread only.</summary>
        internal static string Lease(int ms)
        {
            if (ms <= 0)
            {
                Restore();
            }
            else
            {
                if (!_held)
                {
                    _savedFps = Application.targetFrameRate;
                    _savedVsync = QualitySettings.vSyncCount;
                    _held = true;
                }
                _untilTicks = Stopwatch.GetTimestamp()
                    + (long)(Math.Min(ms, MaxLeaseMs) / 1000.0 * Stopwatch.Frequency);
                Lift();
            }
            return "{\"uncapped\":" + (_held ? "true" : "false")
                + ",\"targetFrameRate\":" + Json.Number(Application.targetFrameRate)
                + ",\"vSyncCount\":" + Json.Number(QualitySettings.vSyncCount) + "}";
        }

        /// <summary>Every frame, from the pump: the lease kept or given back.</summary>
        internal static void Tick()
        {
            if (!_held) return;
            if (Stopwatch.GetTimestamp() >= _untilTicks) Restore();
            else Lift();
        }

        private static void Lift()
        {
            if (Application.targetFrameRate != -1) Application.targetFrameRate = -1;
            if (QualitySettings.vSyncCount != 0) QualitySettings.vSyncCount = 0;
        }

        private static void Restore()
        {
            if (!_held) return;
            Application.targetFrameRate = _savedFps;
            QualitySettings.vSyncCount = _savedVsync;
            _held = false;
        }
    }
}

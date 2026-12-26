using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using BepInEx.Unity.IL2CPP;
using BepInEx.Unity.IL2CPP.Hook;

namespace RuestmeisterLoader
{
    /// <summary>
    /// Late-injection plugin-load trigger.
    ///
    /// When BepInEx is brought up by injection *after* the game has started, its
    /// normal plugin-load trigger — a one-shot <c>il2cpp_runtime_invoke</c> detour
    /// that fires on the first <c>Internal_ActiveSceneChanged</c> — has already been
    /// missed (that scene change happened before we injected). BepInEx is otherwise
    /// fully initialized: <see cref="IL2CPPChainloader.Instance"/> is set and the
    /// interop runtime is live; only <c>Instance.Execute()</c> (which loads and
    /// instantiates plugins) never ran.
    ///
    /// This mirrors BepInEx's own mechanism but fires on the *next* invoke of any
    /// method — safe here because we inject once the game (and Unity) are fully up —
    /// so <c>Execute()</c> runs on the Unity main thread, exactly as BepInEx expects.
    /// </summary>
    public static class LateTrigger
    {
        private delegate IntPtr InvokeDel(IntPtr method, IntPtr obj, IntPtr parameters, IntPtr exc);

        private static InvokeDel _orig;
        private static InvokeDel _hookRef; // keep the delegate rooted against GC
        private static INativeDetour _detour;
        private static volatile bool _fired;

        /// <summary>Entry point invoked by the native CLR-host payload after Start().</summary>
        public static void TriggerLoad()
        {
            try
            {
                Log("TriggerLoad called");
                if (IL2CPPChainloader.Instance == null)
                {
                    Log("IL2CPPChainloader.Instance is null — Start() did not run; aborting");
                    return;
                }

                // BepInEx already holds a detour on il2cpp_runtime_invoke (its own
                // one-shot scene-change trigger). Adding a SECOND detour on the same
                // function makes the trampoline re-enter our hook → infinite recursion
                // → stack overflow. So remove BepInEx's detour first and install a
                // single clean one of our own.
                DisposeBepInExInvokeDetour();

                var gaPath = GameAssemblyPath();
                Log("GameAssembly path: " + gaPath);
                var handle = NativeLibrary.Load(gaPath);
                var export = NativeLibrary.GetExport(handle, "il2cpp_runtime_invoke");

                _hookRef = OnInvoke;
                _detour = INativeDetour.CreateAndApply(export, _hookRef, out _orig);
                Log("single clean late-trigger detour armed on il2cpp_runtime_invoke");
            }
            catch (Exception e)
            {
                Log("TriggerLoad EX: " + e);
            }
        }

        private static IntPtr OnInvoke(IntPtr method, IntPtr obj, IntPtr parameters, IntPtr exc)
        {
            if (!_fired)
            {
                _fired = true;
                try
                {
                    Log("first invoke intercepted; preloading interop + running Execute()");
                    // BepInEx's own trigger preloads all game interop assemblies
                    // before Execute(); skipping it leaves game types (e.g.
                    // Client.Model.AppModel) unloaded, so every model read fails.
                    PreloadInteropAssemblies();
                    var instance = IL2CPPChainloader.Instance;
                    var execute = instance.GetType().GetMethod(
                        "Execute",
                        BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance,
                        null, Type.EmptyTypes, null);
                    if (execute == null)
                    {
                        Log("Execute() method not found via reflection");
                    }
                    else
                    {
                        execute.Invoke(instance, null);
                        Log("Execute() completed — plugins loaded");
                    }
                }
                catch (Exception e)
                {
                    Log("Execute EX: " + e);
                }
            }

            var result = _orig(method, obj, parameters, exc);

            if (_fired && _detour != null)
            {
                try { _detour.Dispose(); } catch { }
                _detour = null;
            }
            return result;
        }

        /// <summary>
        /// Dispose BepInEx's own <c>il2cpp_runtime_invoke</c> detour (private static
        /// <c>IL2CPPChainloader.RuntimeInvokeDetour</c>) so we can install a single
        /// clean detour instead of double-hooking the function.
        /// </summary>
        private static void DisposeBepInExInvokeDetour()
        {
            try
            {
                var prop = typeof(IL2CPPChainloader).GetProperty(
                    "RuntimeInvokeDetour",
                    BindingFlags.NonPublic | BindingFlags.Static);
                if (prop?.GetValue(null) is IDisposable existing)
                {
                    existing.Dispose();
                    Log("disposed BepInEx's runtime-invoke detour");
                }
                else
                {
                    Log("BepInEx RuntimeInvokeDetour not found; continuing");
                }
            }
            catch (Exception e)
            {
                Log("DisposeBepInExInvokeDetour EX: " + e);
            }
        }

        /// <summary>
        /// Invokes BepInEx's internal <c>Il2CppInteropManager.PreloadInteropAssemblies()</c>
        /// (via reflection), which loads the game's generated interop assemblies
        /// into the AppDomain. Without this, reflection over game types fails.
        /// </summary>
        private static void PreloadInteropAssemblies()
        {
            try
            {
                var mgr = typeof(IL2CPPChainloader).Assembly.GetType(
                    "BepInEx.Unity.IL2CPP.Il2CppInteropManager");
                var m = mgr?.GetMethod(
                    "PreloadInteropAssemblies",
                    BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static);
                if (m == null)
                {
                    Log("PreloadInteropAssemblies not found");
                    return;
                }
                m.Invoke(null, null);
                Log("PreloadInteropAssemblies done");
            }
            catch (Exception e)
            {
                Log("PreloadInteropAssemblies EX: " + e);
            }
        }

        private static string GameAssemblyPath()
        {
            // The payload always sets DOORSTOP_PROCESS_PATH; the fallback derives
            // from LOCALAPPDATA rather than hardcoding a user-specific path.
            var proc = Environment.GetEnvironmentVariable("DOORSTOP_PROCESS_PATH");
            string dir;
            if (!string.IsNullOrEmpty(proc))
            {
                dir = Path.GetDirectoryName(proc);
            }
            else
            {
                var local = Environment.GetEnvironmentVariable("LOCALAPPDATA") ?? "";
                dir = Path.Combine(local, "PlariumPlay", "StandAloneApps", "raid-shadow-legends", "build");
            }
            return Path.Combine(dir, "GameAssembly.dll");
        }

        /// <summary>
        /// Shipped builds write nothing: this shim runs inside the user's game, and
        /// a shipped build must leave no trace file behind in their %TEMP%.
        /// <c>[Conditional]</c> strips the CALL SITES too, so a shipped build does
        /// not even build the strings it would have logged.
        ///
        /// The gate is RUESTMEISTER_TRACE, NOT DEBUG: this project is always compiled
        /// `-c Release` (see scripts/bridge-inject.ps1 and scripts/dev-bridge.ps1),
        /// so a DEBUG gate would strip the trace from developer builds too, and
        /// the ruestmeister-clrhost.log trace is the only evidence a failed injection
        /// leaves, since by definition the bridge never came up to report it.
        /// The dev inject scripts define it; scripts/release/release-win.ps1 does not.
        /// </summary>
        [Conditional("RUESTMEISTER_TRACE")]
        private static void Log(string msg)
        {
            try
            {
                var p = Path.Combine(Path.GetTempPath(), "ruestmeister-clrhost.log");
                File.AppendAllText(p, "[shim] " + msg + Environment.NewLine);
            }
            catch { }
        }
    }
}

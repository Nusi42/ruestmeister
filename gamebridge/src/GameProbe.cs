using System;
using System.Collections.Generic;
using System.Reflection;
using System.Text;

namespace Ruestmeister.GameBridge
{
    /// <summary>
    /// Reads game state through the IL2CPP-interop managed proxies via reflection,
    /// so the plugin needs no compile-time reference to the game assemblies — those
    /// are regenerated per game version and their shape drifts. Type/member names
    /// are resolved at runtime against whatever version is running.
    /// </summary>
    internal static class GameProbe
    {
        private static readonly string AppModelTypeName = GameSurface.Str("bootstrap.appModelType");

        private static bool _resolved;
        private static Type _appModelType;
        private static PropertyInfo _instance;

        /// <summary>True when a user session is active (login completed).</summary>
        public static bool IsLoggedIn() => UserWrapper() != null;

        /// <summary>
        /// Diagnostic: reports exactly where the session-resolution chain stands
        /// (type found → Instance readable → AppModel props → UserWrapper). Used
        /// to pinpoint why reads fail under runtime injection vs the doorstop.
        /// </summary>
        public static string DebugSession()
        {
            var sb = new StringBuilder(2048);
            sb.Append('{');

            // How many assemblies are loaded, and are the game's interop ones there?
            var asms = AppDomain.CurrentDomain.GetAssemblies();
            var interopNames = new List<string>();
            foreach (var a in asms)
            {
                var n = a.GetName().Name;
                if (n.IndexOf("Assembly-CSharp", StringComparison.OrdinalIgnoreCase) >= 0
                    || n.IndexOf("Client", StringComparison.OrdinalIgnoreCase) >= 0
                    || n.StartsWith("Il2Cpp"))
                {
                    interopNames.Add(n);
                }
            }
            sb.Append("\"loadedAssemblies\":").Append(asms.Length);
            sb.Append(",\"interopAsmCount\":").Append(interopNames.Count);
            sb.Append(",\"interopNames\":[");
            for (int i = 0; i < interopNames.Count && i < 20; i++)
            {
                if (i > 0) sb.Append(',');
                sb.Append(Json.String(interopNames[i]));
            }
            sb.Append("],");

            Type appType = FindType(AppModelTypeName);
            sb.Append("\"appModelTypeFound\":").Append(appType != null ? "true" : "false");

            object appModel = null;
            if (appType != null)
            {
                sb.Append(",\"appModelAssembly\":").Append(Json.String(appType.Assembly.GetName().Name));
                var instProp = appType.GetProperty(
                    "Instance", BindingFlags.Public | BindingFlags.Static | BindingFlags.FlattenHierarchy);
                sb.Append(",\"instancePropFound\":").Append(instProp != null ? "true" : "false");
                if (instProp != null)
                {
                    try { appModel = instProp.GetValue(null); }
                    catch (Exception ex)
                    {
                        sb.Append(",\"instanceGetThrew\":").Append(Json.String(ex.GetBaseException().Message));
                    }
                }
            }
            sb.Append(",\"appModelInstanceNull\":").Append(appModel == null ? "true" : "false");

            if (appModel != null)
            {
                sb.Append(",\"appModelProps\":[");
                bool first = true;
                foreach (var p in appType.GetProperties(
                             BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic))
                {
                    if (!first) sb.Append(',');
                    first = false;
                    bool isNull = true, threw = false;
                    try { isNull = p.GetValue(appModel) == null; }
                    catch { threw = true; }
                    sb.Append("{\"name\":").Append(Json.String(p.Name))
                      .Append(",\"type\":").Append(Json.String(p.PropertyType.Name))
                      .Append(",\"null\":").Append(isNull ? "true" : "false");
                    if (threw) sb.Append(",\"threw\":true");
                    sb.Append('}');
                }
                sb.Append(']');
            }

            sb.Append(",\"userWrapperNull\":").Append(UserWrapper() == null ? "true" : "false");
            sb.Append('}');
            return sb.ToString();
        }

        /// <summary>
        /// Account state that decides whether a task may run at all.
        /// Firing a command for a feature the account has not unlocked
        /// raises a client-side exception and shows an error dialog in
        /// game, so every task checks these first.
        /// </summary>
        public static AccountState? Account()
        {
            object session = UserWrapper();
            if (session == null) return null;

            object account = Member(session, "Account");
            object alliance = Member(session, "Alliance");
            object village = Member(session, "Village");

            return new AccountState
            {
                Level = Member(account, "Level") is int level ? level : 0,
                TotalPower = Member(account, "TotalPower") is double power ? power : 0,
                HasAlliance = Member(alliance, "HasAlliance") is bool has && has,
                PendingMineGems = Member(village, "ProducedGemsCount") is int gems ? gems : 0,
            };
        }

        internal struct AccountState
        {
            public int Level;
            public double TotalPower;
            public bool HasAlliance;
            public int PendingMineGems;
        }

        /// <summary>
        /// All account resources (energy, silver, gems, keys, tokens, …) as a
        /// name→value map. The game models every resource as a <c>double</c>
        /// property on one Resources object, so enumerating those needs no
        /// hardcoded resource list. Null when no session is active.
        /// </summary>
        public static Dictionary<string, double> Resources()
        {
            object account = Member(UserWrapper(), "Account");
            object accountData = Member(account, "AccountData") ?? Member(account, "Data");
            object resources = Member(accountData, "Resources");
            if (resources == null) return null;

            var snapshot = new Dictionary<string, double>();
            foreach (var prop in resources.GetType().GetProperties(
                         BindingFlags.Instance | BindingFlags.Public))
            {
                if (prop.PropertyType != typeof(double)) continue;
                try
                {
                    object value = prop.GetValue(resources);
                    if (value != null) snapshot[prop.Name] = Convert.ToDouble(value);
                }
                catch { /* individual resource unreadable — skip */ }
            }
            return snapshot;
        }

        /// <summary>The game's root model singleton, or null before startup completes.</summary>
        internal static object AppModel() => AppModelInstance();

        /// <summary>The user-session object; the root for game-state reads.</summary>
        internal static object UserSession() => UserWrapper();

        /// <summary>
        /// The game's user-session wrapper off <c>AppModel.Instance</c>;
        /// non-null once login has completed.
        /// </summary>
        private static object UserWrapper()
        {
            object appModel = AppModelInstance();
            if (appModel == null) return null;

            foreach (var prop in _appModelType.GetProperties(
                         BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic))
            {
                if (!prop.PropertyType.Name.Contains("UserWrapper")) continue;
                try
                {
                    object value = prop.GetValue(appModel);
                    if (value != null) return value;
                }
                catch { /* try the next candidate */ }
            }
            return null;
        }

        /// <summary>Reads a public instance property by name; null-safe on every step.</summary>
        private static object Member(object target, string property)
        {
            if (target == null) return null;
            try
            {
                return Reflect.Property(target.GetType(), property)?.GetValue(target);
            }
            catch { return null; }
        }

        private static object AppModelInstance()
        {
            if (!_resolved)
            {
                _appModelType = FindType(AppModelTypeName);
                _instance = _appModelType?.GetProperty(
                    "Instance", BindingFlags.Public | BindingFlags.Static | BindingFlags.FlattenHierarchy);
                // Only latch the cache once the type is actually present, so a probe
                // that runs before interop assemblies finish loading can retry later.
                _resolved = _appModelType != null;
            }
            return _instance?.GetValue(null);
        }

        internal static Type FindType(string fullName)
        {
            foreach (var asm in AppDomain.CurrentDomain.GetAssemblies())
            {
                try
                {
                    var t = asm.GetType(fullName);
                    if (t != null) return t;
                }
                catch { /* dynamic/partial assembly — skip */ }
            }
            return null;
        }

        private static bool _interopSwept;

        /// <summary>
        /// Type-name search across the interop assemblies:
        /// <c>/find-types?q=StatsCalculator</c> → full names + assemblies.
        /// The discovery tool for RE sessions — exact names found here go into
        /// the SSOT; nothing is guessed in code. Interop assemblies normally
        /// load on demand, so the first call sweeps the interop directory
        /// (metadata only, no game code runs). Read-only.
        /// </summary>
        public static string FindTypes(string q, string limitStr)
        {
            if (string.IsNullOrEmpty(q) || q.Length < 3)
                throw new ArgumentException("q (min 3 chars) is required");
            int limit = 50;
            if (!string.IsNullOrEmpty(limitStr)) int.TryParse(limitStr, out limit);
            limit = Math.Min(Math.Max(limit, 1), 200);

            EnsureInteropSwept();

            var sb = new StringBuilder(4096);
            sb.Append("{\"query\":").Append(Json.String(q)).Append(",\"matches\":[");
            int emitted = 0;
            bool truncated = false;
            foreach (var asm in AppDomain.CurrentDomain.GetAssemblies())
            {
                if (asm.IsDynamic) continue;
                Type[] types;
                try { types = asm.GetTypes(); }
                catch (ReflectionTypeLoadException ex) { types = ex.Types; }
                catch { continue; }
                foreach (var t in types)
                {
                    if (t?.FullName == null) continue;
                    if (t.FullName.IndexOf(q, StringComparison.OrdinalIgnoreCase) < 0) continue;
                    if (emitted >= limit) { truncated = true; break; }
                    if (emitted > 0) sb.Append(',');
                    emitted++;
                    sb.Append("{\"type\":").Append(Json.String(t.FullName))
                      .Append(",\"assembly\":").Append(Json.String(asm.GetName().Name))
                      .Append('}');
                }
                if (truncated) break;
            }
            sb.Append("],\"count\":").Append(emitted);
            if (truncated) sb.Append(",\"truncated\":true");
            sb.Append('}');
            return sb.ToString();
        }

        /// <summary>Loads every interop assembly next to an already-loaded one
        /// (they normally load lazily, which would hide unreferenced types from
        /// the search). One-time; load failures are skipped.</summary>
        private static void EnsureInteropSwept()
        {
            if (_interopSwept) return;
            _interopSwept = true;

            string dir = null;
            object appModel = AppModel();
            if (appModel != null)
            {
                try { dir = System.IO.Path.GetDirectoryName(appModel.GetType().Assembly.Location); }
                catch { }
            }
            if (string.IsNullOrEmpty(dir))
            {
                foreach (var asm in AppDomain.CurrentDomain.GetAssemblies())
                {
                    var n = asm.GetName().Name;
                    if (n == null || !n.StartsWith("Il2Cpp") || asm.IsDynamic) continue;
                    try
                    {
                        dir = System.IO.Path.GetDirectoryName(asm.Location);
                        if (!string.IsNullOrEmpty(dir)) break;
                    }
                    catch { }
                }
            }
            if (string.IsNullOrEmpty(dir)) return;

            foreach (var dll in System.IO.Directory.GetFiles(dir, "*.dll"))
            {
                try { Assembly.LoadFrom(dll); }
                catch { /* native/incompatible — skip */ }
            }
        }
    }
}

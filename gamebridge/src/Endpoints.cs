using System.Text;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace Ruestmeister.GameBridge
{
    /// <summary>Endpoint handlers. Each runs on Unity's main thread.</summary>
    internal static class Endpoints
    {
        /// <summary>Health snapshot: active scene, session state, engine version.</summary>
        public static string Status()
        {
            string scene = SceneManager.GetActiveScene().name;
            bool loggedIn = GameProbe.IsLoggedIn();

            var sb = new StringBuilder(128);
            sb.Append('{');
            sb.Append("\"bridge\":\"ruestmeister\",");
            sb.Append("\"version\":\"0.1.0\",");
            // Two games can run side by side: this is how the app knows which
            // Raid.exe it is talking to, and closes that one only.
            sb.Append("\"pid\":").Append(System.Environment.ProcessId).Append(',');
            sb.Append("\"scene\":").Append(Json.String(scene)).Append(',');
            sb.Append("\"logged_in\":").Append(loggedIn ? "true" : "false").Append(',');
            sb.Append("\"unity\":").Append(Json.String(Application.unityVersion)).Append(',');
            // The CLIENT's own version — what the app keys art it fetched
            // from the game by, so a game update fetches it again.
            sb.Append("\"game\":").Append(Json.String(Application.version));
            sb.Append('}');
            return sb.ToString();
        }

        /// <summary>Account state used to decide which tasks may run.</summary>
        public static string Account()
        {
            var account = GameProbe.Account();
            if (account == null)
                return Json.Error("account unavailable - no active session");

            var state = account.Value;
            var sb = new StringBuilder(160);
            sb.Append('{');
            sb.Append("\"level\":").Append(Json.Number(state.Level)).Append(',');
            sb.Append("\"total_power\":").Append(Json.Number(state.TotalPower)).Append(',');
            sb.Append("\"has_alliance\":").Append(state.HasAlliance ? "true" : "false").Append(',');
            sb.Append("\"pending_mine_gems\":").Append(Json.Number(state.PendingMineGems));
            sb.Append('}');
            return sb.ToString();
        }

        /// <summary>Active UI views (dialogs/overlays) with their context types.</summary>
        public static string Views()
        {
            var sb = new StringBuilder(1024);
            sb.Append("{\"views\":[");
            bool first = true;
            foreach (var view in ViewProbe.ActiveViews())
            {
                if (!first) sb.Append(',');
                first = false;
                sb.Append('{');
                sb.Append("\"container\":").Append(Json.String(view.Container)).Append(',');
                sb.Append("\"name\":").Append(Json.String(view.Name)).Append(',');
                sb.Append("\"context\":").Append(Json.String(view.ContextType));
                sb.Append('}');
            }
            sb.Append("]}");
            return sb.ToString();
        }

        /// <summary>Dispatches a game command by full type name, optionally
        /// with constructor arguments and native construction.</summary>
        /// <param name="specs">
        /// TYPED <c>;</c>-separated constructor specs (the StaticInvoker arg
        /// language), for commands whose ctor takes more than the comma-split
        /// scalars <paramref name="args"/> can express — an <c>ints:</c> hero
        /// array above all. Wins over <paramref name="args"/> when both are
        /// given.
        /// </param>
        public static string Command(string typeName, string args, string native, string specs)
        {
            string dispatched = string.IsNullOrEmpty(specs)
                ? GameCommands.Dispatch(typeName, args, native == "1")
                : GameCommands.DispatchTyped(typeName, specs);
            return "{\"dispatched\":" + Json.String(dispatched) + "}";
        }

        /// <summary>Invokes a method on the context of an active view.</summary>
        public static string Invoke(string view, string method, string arg)
        {
            string contextType = ViewProbe.InvokeOnView(view, method, arg);
            return "{\"invoked\":" + Json.String(method) + ",\"on\":" + Json.String(contextType) + "}";
        }

        /// <summary>All account resources as a flat name→number map.</summary>
        public static string Resources()
        {
            var snapshot = GameProbe.Resources();
            if (snapshot == null)
                return Json.Error("resources unavailable - no active session");

            var sb = new StringBuilder(2048);
            sb.Append('{');
            bool first = true;
            foreach (var entry in snapshot)
            {
                if (!first) sb.Append(',');
                first = false;
                sb.Append(Json.String(entry.Key)).Append(':').Append(Json.Number(entry.Value));
            }
            sb.Append('}');
            return sb.ToString();
        }
    }
}

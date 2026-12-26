using System;
using System.Reflection;
using System.Text;

namespace Ruestmeister.GameBridge
{
    /// <summary>
    /// The game's own icon identity for artifacts. One generic
    /// artifact-avatar view-model (SSOT artifacts.avatar) is constructed and
    /// re-bound per requested piece — exactly how the game's own list
    /// virtualization uses it — and its icon-url property is read back.
    /// No sprite loading here: the url IS the stable identity; consumers
    /// resolve it (CDN fetch or bundle load) once its shape is known.
    /// </summary>
    internal static class ArtifactIcons
    {
        public static string IconUrls(string idsCsv)
        {
            if (string.IsNullOrEmpty(idsCsv)) return Json.Error("ids required");
            object session = GameProbe.UserSession();
            if (session == null) return Json.Error("no active session");
            var byId = ArtifactReader.Collect(session);
            if (byId == null) return Json.Error("artifact data unreachable");

            var type = GameProbe.FindType(GameSurface.Str("artifacts.avatar.contextType"));
            if (type == null) return Json.Error("avatar context type not found");
            object ctx;
            try { ctx = Activator.CreateInstance(type); }
            catch (Exception ex)
            {
                return Json.Error("avatar ctor: " + ex.GetBaseException().Message);
            }

            // The bind method is picked by shape (one parameter), not by
            // overload index — safety rule: know the signature before calling.
            MethodInfo set = null;
            foreach (var m in type.GetMethods(BindingFlags.Instance | BindingFlags.Public))
            {
                if (m.Name == GameSurface.Str("artifacts.avatar.setMethod")
                    && m.GetParameters().Length == 1)
                {
                    set = m;
                    break;
                }
            }
            if (set == null) return Json.Error("avatar bind method not found");

            var sb = new StringBuilder(512);
            sb.Append("{\"icons\":{");
            bool first = true;
            foreach (string tok in idsCsv.Split(','))
            {
                if (!int.TryParse(tok.Trim(), out int id)) continue;
                if (!first) sb.Append(',');
                first = false;
                sb.Append(Json.String(tok.Trim())).Append(':');
                try
                {
                    if (!byId.TryGetValue(id, out object art) || art == null)
                    {
                        sb.Append("null");
                        continue;
                    }
                    set.Invoke(ctx, new[] { art });
                    object urlProp = Reflect.GetAny(ctx, GameSurface.Str("artifacts.avatar.iconUrlField"));
                    object url = Reflect.GetAny(urlProp, GameSurface.Str("artifacts.avatar.valueProp"))
                        ?? Reflect.GetAny(urlProp, GameSurface.Str("artifacts.avatar.valueField"));
                    sb.Append(url is string s && s.Length > 0 ? Json.String(s) : "null");
                }
                catch (Exception ex)
                {
                    GameBridgePlugin.Trace.LogWarning("artifact icon-url " + id + ": " + ex);
                    sb.Append("null");
                }
            }
            sb.Append("}}");
            return sb.ToString();
        }
    }
}

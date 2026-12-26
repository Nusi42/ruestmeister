using System;
using System.Reflection;
using System.Text;

namespace Ruestmeister.GameBridge
{
    /// <summary>
    /// Display names for the in-game champion tags (HeroMarker). The enum's
    /// member names are internal ("First"), never what the player sees
    /// ("Build I"), and the marker l10n key is not guessable — so the names
    /// come from the game's OWN static helper (SSOT staticData.heroMarker),
    /// which is what the tag dialog itself calls. Every member of the enum is
    /// walked, so a game update that adds a tag shows up here without a code
    /// change. Read-only; caller caches.
    /// </summary>
    internal static class MarkerNames
    {
        public static string All()
        {
            var enumType = GameProbe.FindType(GameSurface.Str("staticData.heroMarker.enumType"));
            if (enumType == null) return Json.Error("marker enum type not found");
            if (!enumType.IsEnum) return Json.Error("marker type is not an enum");

            var extType = GameProbe.FindType(GameSurface.Str("staticData.heroMarker.extensionsType"));
            if (extType == null) return Json.Error("marker extensions type not found");

            // Picked by SHAPE (static, one parameter of the enum type,
            // returns string) — safety rule: know the signature before
            // calling, never trust an overload index.
            string nameMethod = GameSurface.Str("staticData.heroMarker.nameMethod");
            MethodInfo name = null;
            foreach (var m in extType.GetMethods(BindingFlags.Static | BindingFlags.Public | BindingFlags.NonPublic))
            {
                var ps = m.GetParameters();
                if (m.Name == nameMethod && m.ReturnType == typeof(string)
                    && ps.Length == 1 && ps[0].ParameterType == enumType)
                {
                    name = m;
                    break;
                }
            }
            if (name == null) return Json.Error("marker name method not found");

            var sb = new StringBuilder(512);
            sb.Append('{');
            bool first = true;
            foreach (object member in Enum.GetValues(enumType))
            {
                long id;
                try { id = Convert.ToInt64(member); }
                catch { continue; }

                string text = null;
                try { text = name.Invoke(null, new[] { member }) as string; }
                catch (Exception ex)
                {
                    GameBridgePlugin.Trace.LogWarning("marker name " + id + ": " + ex);
                }

                if (!first) sb.Append(',');
                first = false;
                sb.Append(Json.String(Convert.ToString(id))).Append(":{\"_key\":")
                  .Append(Json.String(member.ToString())).Append(",\"name\":")
                  .Append(string.IsNullOrEmpty(text) ? "null" : Json.String(text))
                  .Append('}');
            }
            sb.Append('}');
            return sb.ToString();
        }
    }
}

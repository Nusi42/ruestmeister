using System;
using System.Reflection;
using System.Text;

namespace Ruestmeister.GameBridge
{
    /// <summary>
    /// One champion's base sheet at an ARBITRARY champion type, level and rank
    /// — computed by the game's own calculator, against a DETACHED hero.
    ///
    /// Why it exists: the stat calculators take a <c>Hero</c>, i.e. a hero the
    /// account owns, and owned heroes stop at level 60 — while a stage's
    /// champions run to 350. The scaling that turns a champion type's base
    /// stats into "what the dragon actually has" therefore had no caller, and
    /// the stage picker could only show what a stage states outright
    /// (BACKLOG F1g).
    ///
    /// A hero is immutable through its properties, so this CLONES one the
    /// account owns and writes the COPY's members. The session's own object is
    /// never touched and the clone is dropped with the response — the bridge
    /// stays read-only. Every game name (the members to graft, the calculator,
    /// the model paths) arrives from the caller, which reads them from the
    /// SSOT; this file is a generic graft-and-call, like the rest of the
    /// plugin.
    /// </summary>
    internal static class HeroStats
    {
        private const BindingFlags Members =
            BindingFlags.Instance | BindingFlags.Public | BindingFlags.NonPublic;

        /// <summary>
        /// Clones the hero at <paramref name="heroPath"/>, grafts the champion
        /// type at <paramref name="heroTypePath"/> plus the given level/rank
        /// onto the copy, and returns
        /// <c>statsType.statsMethod(copy, form)</c>.
        ///
        /// <paramref name="members"/> names the members to write, in order:
        /// the champion-type REFERENCE, the type id, the level, the rank.
        /// </summary>
        public static string BaseStats(
            string heroPath, string heroTypePath, string level, string grade,
            string form, string statsType, string statsMethod, string members)
        {
            if (string.IsNullOrEmpty(heroPath) || string.IsNullOrEmpty(heroTypePath))
                return Json.Error("hero and heroType paths are required");
            if (string.IsNullOrEmpty(statsType) || string.IsNullOrEmpty(statsMethod))
                return Json.Error("statsType and statsMethod are required");
            string[] member = (members ?? "").Split(',');
            if (member.Length != 4)
                return Json.Error("members must name 4 fields: typeRef,typeId,level,grade");

            object session = GameProbe.UserSession();
            if (session == null) return Json.Error("no active session");
            object app = GameProbe.AppModel();
            if (app == null) return Json.Error("app model unavailable");

            object template = Inspector.WalkPath(session, heroPath);
            if (template == null) return Json.Error("no hero at " + heroPath);
            object heroType = Inspector.WalkPath(app, heroTypePath);
            if (heroType == null) return Json.Error("no champion type at " + heroTypePath);

            // The COPY is what gets written. Clone() is the game's own — a
            // hand-built hero would carry uninitialized internals.
            var clone = template.GetType().GetMethod("Clone", Type.EmptyTypes);
            if (clone == null) return Json.Error("hero has no Clone()");
            object hero;
            try { hero = clone.Invoke(template, null); }
            catch (Exception ex) { return Json.Error("Clone failed: " + ex.GetBaseException().Message); }
            if (hero == null) return Json.Error("Clone returned null");

            var notes = new StringBuilder();
            if (!Write(hero, member[0], heroType, notes)) return Failed(hero, notes);
            if (!Write(hero, member[1], Reflect.IntOf(heroType, GameSurface.Str("paths.heroIdField")), notes)) return Failed(hero, notes);
            if (!Write(hero, member[2], ParseInt(level, 1), notes)) return Failed(hero, notes);
            if (!Write(hero, member[3], ParseInt(grade, 1), notes)) return Failed(hero, notes);

            var type = GameProbe.FindType(statsType);
            if (type == null) return Json.Error(statsType + " not found");
            MethodInfo calc = null;
            foreach (var m in type.GetMethods(BindingFlags.Public | BindingFlags.NonPublic
                                              | BindingFlags.Static | BindingFlags.FlattenHierarchy))
            {
                if (m.Name != statsMethod || m.GetParameters().Length != 2) continue;
                calc = m;
                break;
            }
            if (calc == null) return Json.Error("no 2-arg " + statsMethod + " on " + statsType);

            object formArg;
            try { formArg = Coerce(ParseInt(form, 0), calc.GetParameters()[1].ParameterType); }
            catch (Exception ex) { return Json.Error("form: " + ex.GetBaseException().Message); }

            object stats;
            try { stats = calc.Invoke(null, new[] { hero, formArg }); }
            catch (Exception ex) { return Json.Error(statsMethod + " threw: " + ex.GetBaseException().Message); }

            // The graft is REPORTED BACK off the copy, so a caller never has to
            // trust that a write landed where it asked.
            var sb = new StringBuilder(512);
            sb.Append("{\"ok\":true,\"grafted\":{");
            sb.Append("\"typeId\":").Append(Reflect.IntOf(hero, member[1]));
            sb.Append(",\"level\":").Append(Reflect.IntOf(hero, member[2]));
            sb.Append(",\"grade\":").Append(Reflect.IntOf(hero, member[3]));
            sb.Append("},\"stats\":").Append(StaticInvoker.RenderResult(stats)).Append('}');
            return sb.ToString();
        }

        /// <summary>
        /// Writes one member of the detached copy — the interop wrapper
        /// surfaces an il2cpp FIELD as a settable property, so that is the
        /// normal path; a read-only property falls back to its backing field.
        /// </summary>
        private static bool Write(object target, string name, object value, StringBuilder notes)
        {
            var type = target.GetType();
            var prop = Reflect.Property(type, name) ?? type.GetProperty(name, Members);
            if (prop != null && prop.CanWrite)
            {
                try
                {
                    prop.SetValue(target, Coerce(value, prop.PropertyType));
                    return true;
                }
                catch (Exception ex) { Note(notes, name, "property setter: " + ex.GetBaseException().Message); }
            }
            foreach (var field in type.GetFields(Members))
            {
                if (field.Name != name && field.Name != "<" + name + ">k__BackingField") continue;
                try
                {
                    field.SetValue(target, Coerce(value, field.FieldType));
                    return true;
                }
                catch (Exception ex) { Note(notes, name, "field: " + ex.GetBaseException().Message); }
            }
            Note(notes, name, prop == null ? "no such member" : "not writable");
            return false;
        }

        /// <summary>An int for an int/enum member, anything else as it comes.</summary>
        private static object Coerce(object value, Type wanted)
        {
            if (value == null) return null;
            if (wanted.IsEnum) return Enum.ToObject(wanted, Convert.ToInt64(value));
            if (wanted == typeof(int)) return Convert.ToInt32(value);
            if (wanted == typeof(long)) return Convert.ToInt64(value);
            return value;
        }

        private static int ParseInt(string raw, int fallback)
            => int.TryParse(raw, out int v) ? v : fallback;

        private static void Note(StringBuilder notes, string member, string why)
        {
            if (notes.Length > 0) notes.Append("; ");
            notes.Append(member).Append(": ").Append(why);
        }

        /// <summary>
        /// A failed graft answers with the copy's WRITABLE members — the next
        /// call can name the right ones without another plugin cycle.
        /// </summary>
        private static string Failed(object hero, StringBuilder notes)
        {
            var sb = new StringBuilder(512);
            sb.Append("{\"error\":").Append(Json.String("graft failed — " + notes));
            sb.Append(",\"writable\":[");
            bool first = true;
            foreach (var p in hero.GetType().GetProperties(Members))
            {
                if (!p.CanWrite || p.GetIndexParameters().Length > 0) continue;
                if (!first) sb.Append(',');
                first = false;
                sb.Append(Json.String(p.Name + ":" + p.PropertyType.Name));
            }
            sb.Append("],\"fields\":[");
            first = true;
            foreach (var f in hero.GetType().GetFields(Members))
            {
                if (!first) sb.Append(',');
                first = false;
                sb.Append(Json.String(f.Name + ":" + f.FieldType.Name));
            }
            sb.Append("]}");
            return sb.ToString();
        }
    }
}

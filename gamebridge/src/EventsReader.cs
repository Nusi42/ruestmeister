using System.Collections.Generic;
using System.Reflection;
using System.Text;

namespace Ruestmeister.GameBridge
{
    /// <summary>
    /// The running events and tournaments in one hop: per event its id, its
    /// quest prototype (the join to the player's points), its point rules and
    /// the milestones of the band that holds the account level — and the
    /// server's raw event JSON, the only place the dates live. Every member
    /// name is the SSOT's (`leveling.events`, see its `_eventsComment`); the
    /// app joins state, points, titles and dates on its side.
    /// </summary>
    internal static class EventsReader
    {
        private static string E(string key) => GameSurface.Str("leveling.events." + key);

        /// <summary>Called ON the main thread (one hop): a few dozen objects.</summary>
        public static string Events(string levelArg)
        {
            object s = GameProbe.UserSession();
            if (s == null) return Json.Error("no active session");
            int.TryParse(levelArg, out int level);
            object list = Reflect.Path(s, E("listPath"));
            string questPath = E("questPath");
            string infoField = E("infoField");

            var sb = new StringBuilder(4096);
            sb.Append("{\"events\":[");
            bool first = true;
            foreach (object ev in Reflect.IndexList(list))
            {
                if (!first) sb.Append(',');
                first = false;
                object quest = Reflect.Path(ev, questPath);
                object info = Reflect.Get(quest, infoField);
                sb.Append("{\"id\":").Append(Reflect.IntOf(ev, E("idField")));
                sb.Append(",\"prototypeId\":").Append(Reflect.IntOf(quest, E("prototypeIdField")));
                sb.Append(",\"rules\":[");
                AppendRules(sb, Reflect.Get(info, E("rulesField")));
                sb.Append("],\"milestones\":[");
                AppendMilestones(sb, info, level);
                sb.Append("]}");
            }
            sb.Append("],\"dataJson\":");
            sb.Append(Json.String(Reflect.Path(s, E("dataJsonPath")) as string));
            sb.Append('}');
            return sb.ToString();
        }

        /// <summary>Every rule as {action, points, conditions}. `conditions`
        /// holds each condition object the rule sets (its subject: a hero, a
        /// dungeon, a dropped piece, …) under the game's own member name, with
        /// every field that is set: an enum by its name, a number, a bool, a
        /// list as an array. A field left unset means "any" and is left out.
        /// Generic on purpose: a condition kind the app does not know still
        /// arrives, so the app can say it does not understand it instead of
        /// scoring past it.</summary>
        private static void AppendRules(StringBuilder sb, object rules)
        {
            string pointsField = E("rulePointsField");
            bool first = true;
            foreach (var (action, list) in Reflect.DictEntries(rules))
            {
                string name = action?.ToString();
                if (string.IsNullOrEmpty(name)) continue;
                foreach (object rule in Reflect.IndexList(list))
                {
                    if (!first) sb.Append(',');
                    first = false;
                    sb.Append("{\"action\":").Append(Json.String(name))
                      .Append(",\"points\":").Append(Reflect.IntOf(rule, pointsField))
                      .Append(",\"conditions\":{");
                    bool firstCond = true;
                    foreach (var (member, cond) in OwnMembers(rule))
                    {
                        // Points and any other plain value are the rule's own, not a condition.
                        if (cond == null || Inspector.TryScalar(cond, out _)) continue;
                        if (!firstCond) sb.Append(',');
                        firstCond = false;
                        sb.Append(Json.String(member)).Append(":{");
                        AppendSetFields(sb, cond);
                        sb.Append('}');
                    }
                    sb.Append("}}");
                }
            }
        }

        /// <summary>The public properties a type declares itself (the interop
        /// base's handles left out), with their values; a read that throws is skipped.</summary>
        private static IEnumerable<(string, object)> OwnMembers(object target)
        {
            foreach (var prop in target.GetType().GetProperties(
                         BindingFlags.Instance | BindingFlags.Public | BindingFlags.DeclaredOnly))
            {
                if (prop.GetIndexParameters().Length > 0) continue;
                object value;
                try { value = prop.GetValue(target); }
                catch { continue; }
                yield return (prop.Name, value);
            }
        }

        /// <summary>A condition object's set fields: scalars as themselves, a
        /// list of scalars as an array; null and empty lists left out.</summary>
        private static void AppendSetFields(StringBuilder sb, object cond)
        {
            bool first = true;
            foreach (var (field, value) in OwnMembers(cond))
            {
                string json;
                if (value == null) continue;
                if (Inspector.TryScalar(value, out string scalar))
                {
                    if (scalar == "null") continue;
                    json = scalar;
                }
                else if (Reflect.Get(value, "Count") != null)
                {
                    var items = new List<string>();
                    foreach (object item in Reflect.IndexList(value))
                        if (Inspector.TryScalar(item, out string s) && s != "null") items.Add(s);
                    if (items.Count == 0) continue;
                    json = "[" + string.Join(",", items) + "]";
                }
                else continue;
                if (!first) sb.Append(',');
                first = false;
                sb.Append(Json.String(field)).Append(':').Append(json);
            }
        }

        /// <summary>The milestones of the band holding `level`, or a solo
        /// event's one ladder; none when no band holds it (or the event sent
        /// none — a teaser).</summary>
        private static void AppendMilestones(StringBuilder sb, object info, int level)
        {
            object band = null;
            bool anyBand = false;
            foreach (object b in Reflect.IndexList(Reflect.Get(info, E("bracketsField"))))
            {
                anyBand = true;
                // Both bounds are Nullable<int>: the plain read misses them.
                if (Reflect.NullableInt(b, E("minLevelField")) <= level
                    && level <= Reflect.NullableInt(b, E("maxLevelField")))
                {
                    band = b;
                    break;
                }
            }
            // A solo event has no bands: its one ladder sits on the reward.
            if (!anyBand) band = Reflect.Get(info, E("rewardField"));
            if (band == null) return;
            string prizeField = E("prizeField");
            bool first = true;
            foreach (object m in Reflect.IndexList(Reflect.Get(band, E("milestonesField"))))
            {
                if (!first) sb.Append(',');
                first = false;
                sb.Append("{\"id\":").Append(Reflect.IntOf(m, E("milestoneIdField")))
                  .Append(",\"points\":").Append(Reflect.IntOf(m, E("milestonePointsField")))
                  .Append(",\"rewards\":[");
                AppendPrize(sb, Reflect.Get(m, prizeField));
                sb.Append("]}");
            }
        }

        /// <summary>A prize's items, resources and champions as {kind, id, count}, ids the
        /// game's own enum values (a champion's its type id).</summary>
        private static void AppendPrize(StringBuilder sb, object prize)
        {
            bool first = true;
            void Add(string kind, object key, double count)
            {
                if (count <= 0) return;
                if (!first) sb.Append(',');
                first = false;
                sb.Append("{\"kind\":\"").Append(kind).Append("\",\"id\":").Append(Reflect.Int(key))
                  .Append(",\"count\":").Append(Json.Number(count)).Append('}');
            }
            foreach (var (item, count) in Reflect.DictEntries(Reflect.Get(prize, E("prizeItemsField"))))
                Add("item", item, Reflect.Int(count));
            object resources = Reflect.Get(prize, E("prizeResourcesField"));
            foreach (var (id, amount) in Reflect.DictEntries(Reflect.Get(resources, GameSurface.Str("price.rawValues"))))
                Add("resource", id, amount is double d ? d : Reflect.Int(amount));
            foreach (object hero in Reflect.IndexList(Reflect.Get(prize, E("prizeHeroesField"))))
                Add("hero", Reflect.IntOf(hero, E("heroTypeIdField")), Reflect.IntOf(hero, E("heroCountField")));
        }
    }
}

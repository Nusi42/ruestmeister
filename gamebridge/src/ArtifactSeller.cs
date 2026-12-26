using System;
using System.Collections.Generic;
using System.Reflection;
using System.Text;

namespace Ruestmeister.GameBridge
{
    /// <summary>
    /// Sells vault artifacts by id. The sell command type, its request-DTO
    /// type, and the DTO's list-field names are NOT hardcoded here — they come
    /// in from the caller (sourced from the SSOT on the Rust side), so this
    /// stays a generic "build the DTO, fill its storage list, dispatch the
    /// command" primitive. Each id is validated first — it must exist in the
    /// vault, be unequipped, and be unlocked — so a bad id can't trigger a
    /// server rejection dialog; anything that fails is skipped with a reason.
    /// Selling is irreversible: callers preview + confirm before reaching here.
    /// </summary>
    internal static class ArtifactSeller
    {
        public static string Sell(
            string idsCsv, string dtoType, string cmdType, string storageField, string heroesField)
        {
            if (string.IsNullOrEmpty(dtoType) || string.IsNullOrEmpty(cmdType)
                || string.IsNullOrEmpty(storageField))
                return Json.Error("dto, cmd and storageField are required (from the SSOT)");

            var requested = ArtifactEquipper.ParseIds(idsCsv);
            if (requested.Count == 0)
                return Json.Error("ids required (comma-separated artifact ids)");

            object session = GameProbe.UserSession();
            if (session == null) return Json.Error("no active session");
            // The artifact-map field names come from the embedded SSOT, shared
            // with the equipper — one walk definition for "what is worn".
            object equipment = Reflect.Get(session, ArtifactEquipper.SessionArtifactsField);
            if (equipment == null) return Json.Error("equipment unreachable");

            var one = Reflect.OneResolver(equipment);
            var equipped = ArtifactEquipper.EquippedIds(
                Reflect.Get(equipment, ArtifactEquipper.ArtifactDataField));

            // Split requested ids into sellable vs skipped (with a reason).
            var sellable = new List<int>();
            var skipped = new List<KeyValuePair<int, string>>();
            foreach (int id in requested)
            {
                string reason = SkipReason(id, one, equipped);
                if (reason != null) skipped.Add(new KeyValuePair<int, string>(id, reason));
                else sellable.Add(id);
            }

            if (sellable.Count == 0)
                return Result(new List<int>(), skipped);

            string error = Dispatch(sellable, dtoType, cmdType, storageField, heroesField);
            if (error != null) return Json.Error(error);
            return Result(sellable, skipped);
        }

        /// <summary>Why an id can't be sold, or null if it can.</summary>
        private static string SkipReason(int id, Func<int, object> one, HashSet<int> equipped)
        {
            object art = one?.Invoke(id);
            if (art == null) return AppConsts.PIECE_GONE;
            if (equipped.Contains(id)) return "equipped";
            return ArtifactReader.LockedOf(art) ? "locked" : null;
        }

        /// <summary>
        /// Builds the ArtifactsToSellDto (ids in ArtifactsFromStorage, an empty
        /// ArtifactsOnHeroes the command may read while building the request),
        /// constructs SellArtifactsWithEquippedCmd(dto), and runs it. Returns an
        /// error string on failure, or null on success.
        /// </summary>
        private static string Dispatch(
            List<int> ids, string dtoTypeName, string cmdTypeName, string storageField, string heroesField)
        {
            Type dtoType = GameProbe.FindType(dtoTypeName);
            if (dtoType == null) return dtoTypeName + " not found";

            object dto;
            try { dto = Activator.CreateInstance(dtoType); }
            catch (Exception ex) { return "constructing DTO: " + ex.GetBaseException().Message; }

            var fromStorage = dtoType.GetProperty(storageField);
            if (fromStorage == null) return storageField + " property missing";
            try
            {
                object list = Activator.CreateInstance(fromStorage.PropertyType);
                MethodInfo add = Reflect.AddMethod(fromStorage.PropertyType);
                if (add == null) return "no Add(1) on " + fromStorage.PropertyType.FullName;
                foreach (int id in ids) add.Invoke(list, new object[] { id });
                // IL2CPP fields silently no-op on SetValue, but property setters
                // work — set through the property.
                fromStorage.SetValue(dto, list);
            }
            catch (Exception ex) { return "populating " + storageField + ": " + ex.GetBaseException().Message; }

            // Give the on-heroes collection an empty instance so the command
            // never dereferences null while assembling the request body.
            if (!string.IsNullOrEmpty(heroesField))
            {
                var onHeroes = dtoType.GetProperty(heroesField);
                if (onHeroes != null)
                {
                    try { onHeroes.SetValue(dto, Activator.CreateInstance(onHeroes.PropertyType)); }
                    catch { /* leave null if its type can't be built */ }
                }
            }

            Type cmdType = GameProbe.FindType(cmdTypeName);
            if (cmdType == null) return cmdTypeName + " not found";

            ConstructorInfo ctor = null;
            foreach (var c in cmdType.GetConstructors(BindingFlags.Public | BindingFlags.Instance))
            {
                var ps = c.GetParameters();
                if (ps.Length == 1 && ps[0].ParameterType == dtoType) { ctor = c; break; }
            }
            if (ctor == null) return cmdTypeName + "(dto) ctor not found";

            try
            {
                object cmd = ctor.Invoke(new[] { dto });
                GameCommands.Run(cmd, cmdType.Name);
            }
            catch (Exception ex) { return ex.GetBaseException().Message; }
            return null;
        }

        private static string Result(List<int> sold, List<KeyValuePair<int, string>> skipped)
        {
            var sb = new StringBuilder(256);
            sb.Append("{\"ok\":true,\"sold\":[");
            for (int i = 0; i < sold.Count; i++)
            {
                if (i > 0) sb.Append(',');
                sb.Append(sold[i]);
            }
            sb.Append("],\"skipped\":[");
            for (int i = 0; i < skipped.Count; i++)
            {
                if (i > 0) sb.Append(',');
                sb.Append("{\"id\":").Append(skipped[i].Key)
                  .Append(",\"reason\":").Append(Json.String(skipped[i].Value)).Append('}');
            }
            sb.Append("]}");
            return sb.ToString();
        }
    }
}

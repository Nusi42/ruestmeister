using System;
using System.Collections.Generic;
using System.Reflection;

namespace Ruestmeister.GameBridge
{
    /// <summary>
    /// Upgrades ONE artifact — the silver track (level 0..16), not ascension
    /// and not enchant.
    ///
    /// The game's own command takes a request DTO rather than scalars, which is
    /// why this cannot ride the generic <c>/command</c> path (that binds
    /// numbers and strings to constructor parameters, and there is no way to
    /// express "an object with three fields set"). The shape is the seller's,
    /// one for one: build the DTO through its PROPERTIES (IL2CPP fields
    /// silently no-op on SetValue), find the <c>(dto)</c> constructor, run it.
    ///
    /// Every game string arrives as a PARAMETER, from the SSOT — this class
    /// holds no game literal of its own, exactly like <see cref="ArtifactSeller"/>.
    ///
    /// <para><b>This spends silver and can fail.</b> One "level" is really N
    /// attempts, each paid for, each able to fail (the in-game screen shows an
    /// "Upgrade Chance" and the Instant Upgrade tooltip spells the rule out).
    /// A level limit therefore stops on its own when the account runs dry. The
    /// caller decides when that is acceptable; this only dispatches.</para>
    /// </summary>
    internal static class ArtifactUpgrader
    {
        /// <summary>
        /// Upgrades <paramref name="id"/>, either one level (levelLimit null or
        /// absent) or up to <paramref name="levelLimit"/> — the game's own
        /// "Upgrade to Level N".
        /// </summary>
        /// <param name="location">
        /// The artifact's location enum VALUE (1 = inventory, 2 = inbox), from
        /// the SSOT. Inbox gear is genuinely upgradable — the enum has a value
        /// for it — which is why this takes a location at all rather than
        /// assuming the vault.
        /// </param>
        public static string Upgrade(
            string idText,
            string levelLimitText,
            string locationText,
            string dtoTypeName,
            string cmdTypeName,
            string artifactField,
            string locationField,
            string levelLimitField)
        {
            if (!int.TryParse((idText ?? "").Trim(), out int id) || id <= 0)
                return Json.Error("a positive artifact id is required");
            if (string.IsNullOrEmpty(dtoTypeName) || string.IsNullOrEmpty(cmdTypeName))
                return Json.Error("dto and cmd type names are required");
            if (string.IsNullOrEmpty(artifactField) || string.IsNullOrEmpty(locationField))
                return Json.Error("artifact and location field names are required");

            // Absent level limit = "one level", the game's own default.
            int? levelLimit = null;
            if (!string.IsNullOrEmpty(levelLimitText))
            {
                if (!int.TryParse(levelLimitText.Trim(), out int limit) || limit <= 0)
                    return Json.Error("levelLimit must be a positive level");
                levelLimit = limit;
            }

            // Location defaults to the value the caller passes for the vault;
            // an unparseable one is a caller bug, not something to guess at.
            if (!int.TryParse((locationText ?? "").Trim(), out int location) || location <= 0)
                return Json.Error("a positive location value is required");

            Type dtoType = GameProbe.FindType(dtoTypeName);
            if (dtoType == null)
                return Json.Error(dtoTypeName + " not found");

            object dto;
            try { dto = Activator.CreateInstance(dtoType); }
            catch (Exception ex)
            {
                return Json.Error(
                    "constructing DTO: " + ex.GetBaseException().Message);
            }

            string fieldError = SetProperty(dtoType, dto, artifactField, id);
            if (fieldError != null) return Json.Error(fieldError);
            fieldError = SetProperty(dtoType, dto, locationField, location);
            if (fieldError != null) return Json.Error(fieldError);

            // The level limit is a NULLABLE, and two flavours reach reflection
            // wearing the same short name — a managed Nullable<T> wants a boxed
            // value, an Il2CppSystem.Nullable<T> must be CONSTRUCTED. Leaving
            // it alone entirely is the "one level" case, so nothing is built
            // when no limit was asked for.
            if (levelLimit.HasValue && !string.IsNullOrEmpty(levelLimitField))
            {
                fieldError = SetNullableInt(dtoType, dto, levelLimitField, levelLimit.Value);
                if (fieldError != null) return Json.Error(fieldError);
            }

            Type cmdType = GameProbe.FindType(cmdTypeName);
            if (cmdType == null)
                return Json.Error(cmdTypeName + " not found");

            ConstructorInfo ctor = null;
            foreach (var c in cmdType.GetConstructors(BindingFlags.Public | BindingFlags.Instance))
            {
                var ps = c.GetParameters();
                if (ps.Length == 1 && ps[0].ParameterType == dtoType) { ctor = c; break; }
            }
            if (ctor == null)
                return Json.Error(cmdTypeName + "(dto) ctor not found");

            try
            {
                object cmd = ctor.Invoke(new[] { dto });
                GameCommands.Run(cmd, cmdType.Name);
            }
            catch (Exception ex)
            {
                return Json.Error(ex.GetBaseException().Message);
            }

            // Dispatched, not awaited: the command runs through the game's own
            // pipeline and the server answers asynchronously, so the level a
            // read taken right here reports is the level BEFORE the round trip.
            // The caller re-reads the piece (`/artifacts`) once the change
            // probe moves, which is the same route every other write here
            // takes — and the vault is the ground truth either way.
            return "{\"ok\":true,\"id\":" + id
                + (levelLimit.HasValue ? ",\"levelLimit\":" + levelLimit.Value : "")
                + ",\"location\":" + location
                + "}";
        }

        /// <summary>Sets one DTO property, reporting what went wrong by name.</summary>
        private static string SetProperty(Type dtoType, object dto, string name, int value)
        {
            var prop = dtoType.GetProperty(name);
            if (prop == null) return name + " property missing on " + dtoType.Name;
            try
            {
                // An enum-typed property takes the enum value, not a raw int.
                object boxed = prop.PropertyType.IsEnum
                    ? Enum.ToObject(prop.PropertyType, value)
                    : value;
                prop.SetValue(dto, boxed);
                return null;
            }
            catch (Exception ex)
            {
                return "setting " + name + ": " + ex.GetBaseException().Message;
            }
        }

        /// <summary>
        /// Sets a <c>Nullable&lt;int&gt;</c> property to a present value.
        ///
        /// Managed nullables take the boxed int straight; an interop
        /// <c>Il2CppSystem.Nullable&lt;int&gt;</c> is a real object and must be
        /// constructed from its one-argument constructor. Which one this is
        /// cannot be told from the short name, so both are tried.
        /// </summary>
        private static string SetNullableInt(Type dtoType, object dto, string name, int value)
        {
            var prop = dtoType.GetProperty(name);
            if (prop == null) return name + " property missing on " + dtoType.Name;

            var errors = new List<string>();
            // Managed Nullable<int>: the boxed int IS the value.
            try { prop.SetValue(dto, value); return null; }
            catch (Exception ex) { errors.Add(ex.GetBaseException().Message); }

            // Interop nullable: build one around the value.
            try
            {
                var ctor = prop.PropertyType.GetConstructor(new[] { typeof(int) });
                if (ctor != null)
                {
                    prop.SetValue(dto, ctor.Invoke(new object[] { value }));
                    return null;
                }
                errors.Add("no (int) ctor on " + prop.PropertyType.Name);
            }
            catch (Exception ex) { errors.Add(ex.GetBaseException().Message); }

            return "setting " + name + ": " + string.Join(" / ", errors.ToArray());
        }
    }
}

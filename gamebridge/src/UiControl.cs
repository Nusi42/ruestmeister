using System;
using System.Reflection;

namespace Ruestmeister.GameBridge
{
    /// <summary>
    /// Generic UI-manager actions usable by any player flow (arena, clan boss,
    /// dungeon). Kept separate from game-model reads because these poke the
    /// view layer.
    /// </summary>
    internal static class UiControl
    {
        /// <summary>
        /// Closes all open overlays/dialogs via <c>AppViewModel.Overlays.CloseAll()</c>.
        /// Used to dismiss a battle-finish dialog so a fight loop can advance,
        /// and to recover if an orphaned overlay wedges further UI writes.
        /// </summary>
        public static string CloseAllOverlays()
        {
            try
            {
                var avm = GameProbe.FindType(GameSurface.Str("bootstrap.appViewModelType"));
                var overlaysProp = avm?.GetProperty(
                    "Overlays", BindingFlags.Public | BindingFlags.Static);
                object overlays = overlaysProp?.GetValue(null);
                if (overlays == null)
                    return Json.Error("AppViewModel.Overlays not resolvable");

                var closeAll = overlays.GetType().GetMethod(
                    "CloseAll",
                    BindingFlags.Public | BindingFlags.Instance | BindingFlags.FlattenHierarchy,
                    null, Type.EmptyTypes, null);
                if (closeAll == null)
                    return Json.Error("CloseAll not found on " + overlays.GetType().FullName);

                closeAll.Invoke(overlays, null);
                return "{\"ok\":true}";
            }
            catch (Exception ex)
            {
                return Json.Error(ex.GetBaseException().Message);
            }
        }
    }
}

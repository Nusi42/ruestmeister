using System;
using System.IO;
using System.Net;
using System.Security.Cryptography;
using System.Text;

namespace Ruestmeister.GameBridge
{
    /// <summary>
    /// Who may ask the bridge: a caller on this PC that sends the key only this
    /// Windows user can read (crates/gamelink/src/key.rs makes it). The port is
    /// open to every web page a browser shows, and the routes sell, equip and
    /// call into the process, so nothing is answered without it.
    /// </summary>
    internal static class BridgeKey
    {
        private const int Length = 64;
        private static volatile byte[] _key;

        private static byte[] Read()
        {
            try
            {
                var text = File.ReadAllText(Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "ruestmeister", AppConsts.BRIDGE_KEY_FILE)).Trim();
                return text.Length == Length ? Encoding.ASCII.GetBytes(text) : null;
            }
            catch (Exception) { return null; }
        }

        private static bool Same(byte[] key, string given) =>
            key != null && CryptographicOperations.FixedTimeEquals(key, Encoding.UTF8.GetBytes(given));

        internal static bool Allows(HttpListenerRequest request)
        {
            if (!IPAddress.IsLoopback(request.RemoteEndPoint.Address)) return false;
            var given = request.Headers[AppConsts.BRIDGE_KEY_HEADER];
            if (string.IsNullOrEmpty(given)) return false;
            // Read again on a mismatch: the app may have made it anew since.
            return Same(_key, given) || Same(_key = Read(), given);
        }
    }
}

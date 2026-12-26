using System;
using System.IO;
using System.Text.Json;

namespace Ruestmeister.GameBridge
{
    /// <summary>
    /// The reverse-engineered game constants — model paths, type names, field
    /// names, the localization surface, asset-bundle names — read from the ONE
    /// cross-language manifest, <c>shared/game-surface.json</c> (embedded at build).
    /// Rust reads the same file via <c>include_str!</c> and TS imports it; keeping
    /// the plugin generic (driven by these values, never hardcoded literals) means a
    /// game update is a one-file edit. See <c>scripts/check-ssot.mjs</c>, which fails
    /// the build if a game constant is hardcoded in source instead of living here.
    /// </summary>
    internal static class GameSurface
    {
        private static JsonDocument _doc;

        private static JsonElement Root()
        {
            if (_doc == null)
            {
                var asm = typeof(GameSurface).Assembly;
                using var stream = asm.GetManifestResourceStream("game-surface.json")
                    ?? throw new InvalidOperationException("embedded game-surface.json not found");
                using var reader = new StreamReader(stream);
                _doc = JsonDocument.Parse(reader.ReadToEnd());
            }
            return _doc.RootElement;
        }

        /// <summary>
        /// A string constant at a dotted schema path, e.g.
        /// <c>Str("staticData.skillTypesPath")</c>. The path segments are the
        /// manifest's own schema keys (shared with Rust's serde field names), not
        /// game constants. Throws if the key is missing so a bad/renamed manifest
        /// fails loudly.
        /// </summary>
        public static string Str(string schemaPath)
        {
            var el = Root();
            foreach (var key in schemaPath.Split('.'))
            {
                if (el.ValueKind != JsonValueKind.Object || !el.TryGetProperty(key, out el))
                    throw new InvalidOperationException(
                        "game-surface.json missing '" + schemaPath + "' (at '" + key + "')");
            }
            if (el.ValueKind != JsonValueKind.String)
                throw new InvalidOperationException("game-surface.json '" + schemaPath + "' is not a string");
            return el.GetString();
        }

        /// <summary>An integer constant at a dotted schema path (same lookup as <see cref="Str"/>).</summary>
        public static int Int(string schemaPath)
        {
            var el = Root();
            foreach (var key in schemaPath.Split('.'))
            {
                if (el.ValueKind != JsonValueKind.Object || !el.TryGetProperty(key, out el))
                    throw new InvalidOperationException(
                        "game-surface.json missing '" + schemaPath + "' (at '" + key + "')");
            }
            if (el.ValueKind != JsonValueKind.Number)
                throw new InvalidOperationException("game-surface.json '" + schemaPath + "' is not a number");
            return el.GetInt32();
        }

        /// <summary>The OBJECT at a dotted schema path — for tables the caller
        /// walks itself (a keyed map of records). Same lookup as <see cref="Str"/>.</summary>
        public static JsonElement Object(string schemaPath)
        {
            var el = Root();
            foreach (var key in schemaPath.Split('.'))
            {
                if (el.ValueKind != JsonValueKind.Object || !el.TryGetProperty(key, out el))
                    throw new InvalidOperationException(
                        "game-surface.json missing '" + schemaPath + "' (at '" + key + "')");
            }
            if (el.ValueKind != JsonValueKind.Object)
                throw new InvalidOperationException("game-surface.json '" + schemaPath + "' is not an object");
            return el;
        }

        /// <summary>A string ARRAY at a dotted schema path, e.g.
        /// <c>StrArray("ui.dialogContainers")</c> (same lookup as <see cref="Str"/>).</summary>
        public static string[] StrArray(string schemaPath)
        {
            var el = Root();
            foreach (var key in schemaPath.Split('.'))
            {
                if (el.ValueKind != JsonValueKind.Object || !el.TryGetProperty(key, out el))
                    throw new InvalidOperationException(
                        "game-surface.json missing '" + schemaPath + "' (at '" + key + "')");
            }
            if (el.ValueKind != JsonValueKind.Array)
                throw new InvalidOperationException("game-surface.json '" + schemaPath + "' is not an array");
            var items = new string[el.GetArrayLength()];
            int i = 0;
            foreach (var item in el.EnumerateArray()) items[i++] = item.GetString();
            return items;
        }
    }
}

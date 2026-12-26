using System;
using System.Text;
using Il2CppInterop.Runtime;
using Il2CppInterop.Runtime.InteropTypes.Arrays;
using UnityEngine;

namespace Ruestmeister.GameBridge
{
    /// <summary>
    /// Serves real game art (champion avatars, status-effect icons, skill icons)
    /// straight out of the running client. The plugin lives inside the game, so it
    /// can reach the Sprites/Textures Unity has already loaded and re-encode them to
    /// PNG — no game files copied to disk, always the exact in-game image. Read-only:
    /// listing and encoding textures never mutates game state.
    ///
    /// All methods here touch Unity APIs (Graphics/RenderTexture), so they must run
    /// on the main thread (callers wrap them in <c>OnMainThread</c>).
    /// </summary>
    internal static class GameAssets
    {
        /// <summary>
        /// Discovery: lists loaded objects of a Unity type (<c>Sprite</c>,
        /// <c>Texture2D</c>, ...) whose name contains <paramref name="q"/>. Used to
        /// learn how the game names its avatar/icon assets before wiring lookups.
        /// </summary>
        public static string List(string typeName, string q, string limitStr)
        {
            var t = ResolveUnityType(typeName);
            if (t == null) return Json.Error("unknown unity type '" + typeName + "'");
            int limit = int.TryParse(limitStr, out int l) && l > 0 ? l : 200;
            q = q ?? "";

            var all = Resources.FindObjectsOfTypeAll(t);
            var sb = new StringBuilder(8192);
            sb.Append("{\"type\":").Append(Json.String(typeName));
            sb.Append(",\"items\":[");
            int shown = 0, scanned = all.Length;
            bool first = true;
            for (int i = 0; i < all.Length && shown < limit; i++)
            {
                var obj = all[i];
                if (obj == null) continue;
                string name = obj.name ?? "";
                if (q.Length > 0 && name.IndexOf(q, StringComparison.OrdinalIgnoreCase) < 0) continue;
                if (!first) sb.Append(',');
                first = false;
                sb.Append(Json.String(name));
                shown++;
            }
            sb.Append("],\"shown\":").Append(shown).Append(",\"scanned\":").Append(scanned).Append('}');
            return sb.ToString();
        }

        /// <summary>
        /// Finds a loaded <c>Sprite</c> by exact name and returns it as a base64
        /// PNG: the app keeps what it gets, so a near match would stay as the
        /// wrong picture. Returns an error
        /// object when nothing matches or the texture can't be encoded.
        /// </summary>
        public static string IconByName(string name)
        {
            if (string.IsNullOrEmpty(name)) return Json.Error("name required");
            var sprite = FindSprite(name);
            if (sprite != null && string.Equals(sprite.name, name, StringComparison.OrdinalIgnoreCase))
                return EncodeSprite(sprite);
            // A champion whose portrait lives in a per-champion SPRITE ATLAS is
            // invisible to the sprite scan: the atlas is a Texture2D
            // (`sactx-…-7360_Spriteatlas-<hash>`) and the sub-sprite is never
            // registered under a name of its own. Found live chasing
            // Ronda, who draws on screen while every named route misses.
            var atlas = FindAtlasTexture(name);
            if (atlas != null) return EncodeTexture(atlas);
            return Json.Error("no sprite named '" + name + "'");
        }

        /// <summary>
        /// A loaded sprite-atlas TEXTURE belonging to <paramref name="stem"/> — the
        /// third champion-avatar convention (SSOT icons._avatarThirdConventionComment).
        /// Unity mangles the name (`sactx-0-256x256-DXT5|BC3-7360_Spriteatlas-70f32a9d`),
        /// so the stem is matched as a substring rather than compared. Callers pass
        /// the id-plus-infix (`7360_Spriteatlas`), which is specific enough that no
        /// other champion's atlas can answer for it.
        /// </summary>
        private static Texture2D FindAtlasTexture(string stem)
        {
            var all = Resources.FindObjectsOfTypeAll(Il2CppType.Of<Texture2D>());
            for (int i = 0; i < all.Length; i++)
            {
                var t = all[i]?.TryCast<Texture2D>();
                if (t == null) continue;
                string n = t.name ?? "";
                if (n.IndexOf(stem, StringComparison.OrdinalIgnoreCase) >= 0) return t;
            }
            return null;
        }

        /// <summary>Lists the names of every AssetBundle the game currently has loaded.</summary>
        public static string Bundles()
        {
            var sb = new StringBuilder(2048);
            sb.Append("{\"bundles\":[");
            bool first = true;
            foreach (var b in LoadedBundles())
            {
                if (!first) sb.Append(',');
                first = false;
                sb.Append(Json.String(b.name));
            }
            sb.Append("]}");
            return sb.ToString();
        }

        /// Collects the loaded bundles into a managed list. The Il2Cpp
        /// <c>GetAllLoadedAssetBundles</c> enumerable doesn't satisfy C#'s foreach
        /// pattern, so we enumerate loaded <c>AssetBundle</c> objects via Resources —
        /// an indexable array, like the sprite scan.
        private static System.Collections.Generic.List<AssetBundle> LoadedBundles()
        {
            var list = new System.Collections.Generic.List<AssetBundle>();
            var all = Resources.FindObjectsOfTypeAll(Il2CppType.Of<AssetBundle>());
            for (int i = 0; i < all.Length; i++)
            {
                var b = all[i]?.TryCast<AssetBundle>();
                if (b != null) list.Add(b);
            }
            return list;
        }

        /// <summary>
        /// Lists asset names inside an already-loaded bundle (filtered by
        /// <paramref name="q"/>). Reveals the naming convention for icons/avatars.
        /// </summary>
        public static string BundleAssets(string bundle, string q, string limitStr)
        {
            var b = FindBundle(bundle);
            if (b == null) return Json.Error("bundle not loaded: '" + bundle + "'");
            int limit = int.TryParse(limitStr, out int l) && l > 0 ? l : 300;
            q = q ?? "";

            var names = b.GetAllAssetNames();
            var sb = new StringBuilder(8192);
            sb.Append("{\"bundle\":").Append(Json.String(b.name)).Append(",\"assets\":[");
            int shown = 0;
            bool first = true;
            for (int i = 0; i < names.Length && shown < limit; i++)
            {
                string n = names[i];
                if (n == null) continue;
                if (q.Length > 0 && n.IndexOf(q, StringComparison.OrdinalIgnoreCase) < 0) continue;
                if (!first) sb.Append(',');
                first = false;
                sb.Append(Json.String(n));
                shown++;
            }
            sb.Append("],\"shown\":").Append(shown).Append(",\"total\":").Append(names.Length).Append('}');
            return sb.ToString();
        }

        /// <summary>
        /// Loads a sprite (or texture) by name from an already-loaded bundle and
        /// returns it as a base64 PNG. The bundle stays loaded (it's the game's), so
        /// this is read-only. Asset names come from <see cref="BundleAssets"/>.
        /// </summary>
        public static string IconFromBundle(string bundle, string name, string maxStr)
        {
            if (string.IsNullOrEmpty(name)) return Json.Error("name required");
            var b = FindBundle(bundle);
            if (b == null) return Json.Error("bundle not loaded: '" + bundle + "'");
            int max = int.TryParse(maxStr, out int m) && m > 0 ? m : 0;

            var asset = b.LoadAsset(name, Il2CppType.Of<Sprite>());
            var sprite = asset?.TryCast<Sprite>();
            if (sprite != null) return EncodeSprite(sprite, max);

            var texAsset = b.LoadAsset(name, Il2CppType.Of<Texture2D>());
            var tex = texAsset?.TryCast<Texture2D>();
            if (tex != null) return EncodeTexture(tex);

            return Json.Error("no Sprite/Texture2D named '" + name + "' in " + bundle);
        }

        /// <summary>
        /// Serves the real game icon for an entity as a base64 PNG. The game keys its
        /// art by numeric id: champion avatars are sprites named by hero type id (in a
        /// <c>HeroAvatars*</c> bundle), and skill/effect icons follow the same idea in
        /// their own bundles. We search the bundles the game currently has loaded for
        /// an asset whose basename matches <paramref name="id"/>, then encode it.
        ///
        /// Availability follows the game: a champion's avatar bundle is loaded once
        /// that champion has been shown (roster, battle), so icons for a recorded
        /// fight resolve during/after that fight. Returns an error object if the id's
        /// bundle isn't loaded yet.
        /// </summary>
        public static string Icon(string kind, string id)
        {
            if (string.IsNullOrEmpty(id)) return Json.Error("id required");
            kind = (kind ?? "").ToLowerInvariant();

            // A kind whose art lives in a known home (hero avatars, status-effect
            // icons) is restricted to it, so a same-named asset elsewhere (a
            // gear/skill icon) can never be served as the wrong image. The home
            // string is matched against the ASSET PATH *or* the BUNDLE NAME,
            // because Raid uses both conventions: avatars ship revision-wise in
            // arbitrarily named bundles while their path stays stable
            // (`HeroAvatars/7500` lives in the `FuseAvatarsLocal` bundle), but
            // status-effect icons keep a stable BUNDLE name (`StatusEffectIcons`,
            // often version-suffixed `_11.67.0`) with bare asset paths that never
            // mention it. Path-only matching here is exactly what broke effect
            // icons once — keep both.
            string requiredHome = RequiredBundlePrefix(kind);

            foreach (var b in LoadedBundles())
            {
                bool bundleMatches = requiredHome == null || BundleNameMatches(b.name, requiredHome);
                var names = b.GetAllAssetNames();
                for (int i = 0; i < names.Length; i++)
                {
                    string n = names[i];
                    if (n == null || !string.Equals(Basename(n), id, StringComparison.OrdinalIgnoreCase))
                        continue;
                    if (requiredHome != null && !bundleMatches &&
                        n.IndexOf(requiredHome, StringComparison.OrdinalIgnoreCase) < 0)
                        continue;
                    var asset = b.LoadAsset(n, Il2CppType.Of<Sprite>());
                    var sp = asset?.TryCast<Sprite>();
                    if (sp != null) return EncodeSprite(sp);
                    var ta = b.LoadAsset(n, Il2CppType.Of<Texture2D>());
                    var tx = ta?.TryCast<Texture2D>();
                    if (tx != null) return EncodeTexture(tx);
                }
            }

            // Fallback only for kinds without a dedicated home: a loaded sprite named
            // exactly for this id. Skipped for hero/effect so we never guess wrong art.
            if (requiredHome == null)
            {
                var sprite = FindSprite(id);
                if (sprite != null && string.Equals(sprite.name, id, StringComparison.OrdinalIgnoreCase))
                    return EncodeSprite(sprite);
            }

            return Json.Error("no loaded icon for kind='" + kind + "' id='" + id +
                   "' (its bundle may not be loaded yet)");
        }

        /// <summary>
        /// <see cref="Icon"/> for MANY ids of one kind, in a single main-thread
        /// pass: <c>{"icons":{"&lt;id&gt;":{"name","w","h","png"}|null}}</c>.
        ///
        /// Why this exists and not just N calls to <see cref="Icon"/>: that
        /// method walks EVERY loaded bundle's full asset-name list per id, so a
        /// view needing 60 sprites paid 60 whole-catalogue scans plus 60
        /// HTTP+main-thread hops. Here the catalogue is walked ONCE and every
        /// wanted id is matched against it, which is where the win comes from —
        /// the batch is not merely a transport convenience.
        ///
        /// Ids the game has no loaded art for map to <c>null</c> rather than
        /// failing the call: a partial answer is the normal case (bundles load
        /// lazily) and the caller retries the misses later.
        /// </summary>
        public static string IconMany(string kind, string ids)
        {
            if (string.IsNullOrEmpty(ids)) return Json.Error("ids required");
            kind = (kind ?? "").ToLowerInvariant();
            string requiredHome = RequiredBundlePrefix(kind);

            // Wanted ids, deduped case-insensitively (the sprite corpus is far
            // smaller than the piece count — many pieces share one sprite), and
            // kept in request order so the response reads like the query.
            var order = new System.Collections.Generic.List<string>();
            var found = new System.Collections.Generic.Dictionary<string, string>(
                StringComparer.OrdinalIgnoreCase);
            foreach (var raw in ids.Split(','))
            {
                string id = raw.Trim();
                if (id.Length == 0 || found.ContainsKey(id)) continue;
                order.Add(id);
                found[id] = null;
            }
            if (order.Count == 0) return Json.Error("ids required");

            // ONE catalogue walk. `remaining` lets the scan stop as soon as
            // every id is answered instead of reading bundles for nothing.
            int remaining = order.Count;
            foreach (var b in LoadedBundles())
            {
                if (remaining == 0) break;
                bool bundleMatches = requiredHome == null || BundleNameMatches(b.name, requiredHome);
                var names = b.GetAllAssetNames();
                for (int i = 0; i < names.Length && remaining > 0; i++)
                {
                    string n = names[i];
                    if (n == null) continue;
                    string bn = Basename(n);
                    string hit;
                    if (!found.TryGetValue(bn, out hit) || hit != null) continue;
                    if (requiredHome != null && !bundleMatches &&
                        n.IndexOf(requiredHome, StringComparison.OrdinalIgnoreCase) < 0)
                        continue;
                    var asset = b.LoadAsset(n, Il2CppType.Of<Sprite>());
                    var sp = asset?.TryCast<Sprite>();
                    string json = null;
                    if (sp != null) json = EncodeSprite(sp);
                    else
                    {
                        var ta = b.LoadAsset(n, Il2CppType.Of<Texture2D>());
                        var tx = ta?.TryCast<Texture2D>();
                        if (tx != null) json = EncodeTexture(tx);
                    }
                    // An encode that failed leaves the id open for a later
                    // bundle rather than burning it on an error object.
                    if (json == null || json.StartsWith("{\"error\"", StringComparison.Ordinal)) continue;
                    found[bn] = json;
                    remaining--;
                }
            }

            // Name fallback, only for kinds with no dedicated home — same rule
            // as Icon, so a batch can never serve art single lookups wouldn't.
            if (requiredHome == null && remaining > 0)
            {
                var all = Resources.FindObjectsOfTypeAll(Il2CppType.Of<Sprite>());
                for (int i = 0; i < all.Length && remaining > 0; i++)
                {
                    var s = all[i]?.TryCast<Sprite>();
                    if (s == null) continue;
                    string sn = s.name ?? "";
                    string hit;
                    if (!found.TryGetValue(sn, out hit) || hit != null) continue;
                    string json = EncodeSprite(s);
                    if (json.StartsWith("{\"error\"", StringComparison.Ordinal)) continue;
                    found[sn] = json;
                    remaining--;
                }
            }

            var sb = new StringBuilder(64 * 1024);
            sb.Append("{\"icons\":{");
            for (int i = 0; i < order.Count; i++)
            {
                if (i > 0) sb.Append(',');
                string id = order[i];
                sb.Append(Json.String(id)).Append(':').Append(found[id] ?? "null");
            }
            sb.Append("}}");
            return sb.ToString();
        }

        // --- internals ---

        // True when a loaded bundle's name is the required home, ignoring the
        // per-revision version suffix (StatusEffectIcons_11.67.0 → StatusEffectIcons).
        private static bool BundleNameMatches(string bundleName, string required)
        {
            string bn = bundleName ?? "";
            if (string.Equals(bn, required, StringComparison.OrdinalIgnoreCase)) return true;
            return bn.StartsWith(required, StringComparison.OrdinalIgnoreCase) &&
                   bn.Length > required.Length && bn[required.Length] == '_';
        }

        // The SSOT home (asset-path folder OR bundle name — see Icon) an icon kind
        // must come from, or null if the kind has no dedicated home (search all +
        // name fallback).
        private static string RequiredBundlePrefix(string kind)
        {
            switch (kind)
            {
                case AppConsts.ICON_KIND_HERO: return GameSurface.Str("icons.heroBundlePrefix");
                case AppConsts.ICON_KIND_EFFECT: return GameSurface.Str("icons.effectBundle");
                case AppConsts.ICON_KIND_MARKER: return GameSurface.Str("icons.markerPath");
                // Area key art: only its own bundle answers, so a generic
                // name ("Campaign") cannot pick up some other sprite.
                case AppConsts.ICON_KIND_ART: return GameSurface.Str("icons.artBundle");
                default: return null;
            }
        }

        // Last path segment without extension: "HeroAvatars/10370" -> "10370".
        private static string Basename(string assetPath)
        {
            int slash = assetPath.LastIndexOf('/');
            string s = slash >= 0 ? assetPath.Substring(slash + 1) : assetPath;
            int dot = s.LastIndexOf('.');
            return dot > 0 ? s.Substring(0, dot) : s;
        }

        private static AssetBundle FindBundle(string name)
        {
            if (string.IsNullOrEmpty(name)) return null;
            foreach (var b in LoadedBundles())
            {
                if (string.Equals(b.name, name, StringComparison.OrdinalIgnoreCase)) return b;
                // Bundle names carry a version suffix (AdditionalIcons_11.67.0); accept the stem too.
                string bn = b.name ?? "";
                int us = bn.IndexOf('_');
                if (us > 0 && string.Equals(bn.Substring(0, us), name, StringComparison.OrdinalIgnoreCase))
                    return b;
            }
            return null;
        }

        /// Bundles WE loaded from disk, by the path we loaded them from. Unity
        /// refuses to load the same bundle file twice, so a second request must
        /// get the instance we already hold rather than a null.
        private static readonly System.Collections.Generic.Dictionary<string, AssetBundle> _diskBundles =
            new System.Collections.Generic.Dictionary<string, AssetBundle>(StringComparer.OrdinalIgnoreCase);

        /// <summary>
        /// Loads an AssetBundle FROM DISK and keeps it loaded, so its assets can be
        /// served like any other. The game downloads its bundles into a resource
        /// cache and only mounts one when a screen needs it — champion avatars in
        /// particular load per champion as the game draws them, which is why art for
        /// a champion the account does not own (or has never scrolled past) could
        /// never be fetched at all. Pointing at the cached file sidesteps that
        /// entirely: it is the same art, read from the same install.
        ///
        /// Read-only with respect to the GAME: this mounts a copy for our own
        /// reading and never touches the client's own bundle set, its files, or any
        /// account state. Kept loaded because unloading one Unity is also using
        /// would pull assets out from under the running client.
        ///
        /// STATUS: does NOT work yet under this Il2Cpp interop, and all three
        /// doors were measured (Unity 6000.3.18, BepInEx interop):
        ///   · LoadFromFile(path) and LoadFromFile(path, crc, offset) both bind a
        ///     ReadOnlySpan overload the interop cannot marshal — "Method not
        ///     found: Il2CppSystem.ReadOnlySpan`1.GetPinnableReference".
        ///   · LoadFromMemory(Il2CppStructArray&lt;byte&gt;) dies to the il2cpp GC
        ///     while the ~0.5 MB array is filled, even held with GC.KeepAlive —
        ///     "Object was garbage collected in IL2CPP domain".
        /// A working version needs an il2cpp-level invoke with the byte array
        /// pinned (the shape Il2CppUi uses for its argument buffers), or the async
        /// LoadFromFileAsync + a frame to complete. Endpoint is kept, wired and
        /// documented so the next attempt starts from the measurements rather than
        /// from scratch; callers must treat a failure as normal. See BACKLOG D0.
        /// </summary>
        public static string LoadBundleFromDisk(string path)
        {
            if (string.IsNullOrEmpty(path)) return Json.Error("path required");
            if (_diskBundles.TryGetValue(path, out var cached))
            {
                if (cached != null)
                    return "{\"ok\":true,\"bundle\":" + Json.String(cached.name) + ",\"cached\":true}";
                // Unity tore the bundle down under us (fake-null). EVICT before
                // retrying: leaving the dead key behind poisons the path forever
                // — the retry below would fail, never reach the write, and every
                // later request would repeat the same failing load.
                _diskBundles.Remove(path);
            }
            if (!System.IO.File.Exists(path))
                return Json.Error("no such file: '" + path + "'");
            AssetBundle b;
            try
            {
                // The 3-arg LoadFromFile(path, crc, offset), chosen deliberately:
                // the 1-arg overload binds a ReadOnlySpan path this Il2Cpp interop
                // cannot marshal ("Method not found:
                // ReadOnlySpan`1.GetPinnableReference"), and the LoadFromMemory
                // route dies to the il2cpp GC while the byte array is being
                // filled. This overload takes a plain string and avoids both —
                // though see the STATUS note above: it does not yet work either.
                b = AssetBundle.LoadFromFile(path, 0u, 0ul);
            }
            catch (Exception e)
            {
                return Json.Error("load threw: " + e.Message);
            }
            if (b == null)
                return Json.Error("not a loadable AssetBundle (or already loaded): '" + path + "'");
            _diskBundles[path] = b;
            return "{\"ok\":true,\"bundle\":" + Json.String(b.name) + ",\"cached\":false}";
        }

        private static Il2CppSystem.Type ResolveUnityType(string typeName)
        {
            switch ((typeName ?? "Sprite").ToLowerInvariant())
            {
                case "sprite": return Il2CppType.Of<Sprite>();
                case "texture2d": return Il2CppType.Of<Texture2D>();
                case "texture": return Il2CppType.Of<Texture>();
                default: return null;
            }
        }

        private static Sprite FindSprite(string name)
        {
            var all = Resources.FindObjectsOfTypeAll(Il2CppType.Of<Sprite>());
            Sprite contains = null;
            for (int i = 0; i < all.Length; i++)
            {
                var s = all[i]?.TryCast<Sprite>();
                if (s == null) continue;
                string n = s.name ?? "";
                if (n == name) return s;
                if (contains == null && n.IndexOf(name, StringComparison.OrdinalIgnoreCase) >= 0)
                    contains = s;
            }
            return contains;
        }

        /// <summary>
        /// Re-encodes a sprite to PNG. Atlas textures the GPU holds aren't
        /// CPU-readable, so we blit ONLY the sprite's atlas rect (via a normalized
        /// scale+offset) into a sprite-sized RenderTexture and read that back — this
        /// can't straddle neighbouring sprites the way cropping a full-atlas readback
        /// could, and needs no manual y-flip.
        /// </summary>
        private static string EncodeSprite(Sprite sprite, int maxSize = 0)
        {
            Texture2D tex = sprite.texture;
            if (tex == null) return Json.Error("sprite has no texture");
            Rect r = sprite.textureRect; // the sprite's pixels within its (atlas) texture
            int w = Mathf.Max(1, (int)r.width);
            int h = Mathf.Max(1, (int)r.height);
            // Optional downscale (`max` query param): the blit already resamples
            // into a target of our choosing, so asking for a smaller one costs
            // nothing and is filtered by the GPU. Only ever SHRINKS — upscaling
            // a game sprite would invent detail. Aspect ratio is preserved.
            if (maxSize > 0 && (w > maxSize || h > maxSize))
            {
                float k = Mathf.Min((float)maxSize / w, (float)maxSize / h);
                w = Mathf.Max(1, Mathf.RoundToInt(w * k));
                h = Mathf.Max(1, Mathf.RoundToInt(h * k));
            }

            // Region as normalized UV of the atlas (bottom-left origin, same as
            // textureRect), so Blit samples exactly this sprite into the whole target.
            var scale = new Vector2(r.width / tex.width, r.height / tex.height);
            var offset = new Vector2(r.x / tex.width, r.y / tex.height);

            var rt = RenderTexture.GetTemporary(w, h, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
            var prevActive = RenderTexture.active;
            Texture2D readable = null;
            try
            {
                Graphics.Blit(tex, rt, scale, offset);
                RenderTexture.active = rt;
                readable = new Texture2D(w, h, TextureFormat.RGBA32, false);
                readable.ReadPixels(new Rect(0, 0, w, h), 0, 0);
                readable.Apply(false);
                var png = ImageConversion.EncodeToPNG(readable);
                if (png == null || png.Length == 0) return Json.Error("encode returned no bytes");
                var bytes = new byte[png.Length];
                for (int i = 0; i < png.Length; i++) bytes[i] = png[i];
                string b64 = Convert.ToBase64String(bytes);
                return "{\"name\":" + Json.String(sprite.name) +
                       ",\"w\":" + w + ",\"h\":" + h +
                       ",\"atlas\":[" + tex.width + "," + tex.height + "]" +
                       ",\"rect\":[" + (int)r.x + "," + (int)r.y + "," + (int)r.width + "," + (int)r.height + "]" +
                       ",\"png\":" + Json.String(b64) + "}";
            }
            finally
            {
                RenderTexture.active = prevActive;
                RenderTexture.ReleaseTemporary(rt);
                if (readable != null) UnityEngine.Object.Destroy(readable);
            }
        }

        private static string EncodeTexture(Texture2D tex)
            => Readback(tex.name, tex, new Rect(0, 0, tex.width, tex.height));

        /// <summary>
        /// Full-texture readback (for standalone Texture2D assets). Blits into a
        /// temporary RenderTexture and reads it back to CPU, then encodes PNG.
        /// </summary>
        private static string Readback(string name, Texture2D tex, Rect crop)
        {
            int w = Mathf.Max(1, (int)crop.width);
            int h = Mathf.Max(1, (int)crop.height);
            var rt = RenderTexture.GetTemporary(
                tex.width, tex.height, 0, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
            var prevActive = RenderTexture.active;
            Texture2D readable = null;
            try
            {
                Graphics.Blit(tex, rt);
                RenderTexture.active = rt;
                readable = new Texture2D(w, h, TextureFormat.RGBA32, false);
                readable.ReadPixels(new Rect(crop.x, crop.y, w, h), 0, 0);
                readable.Apply(false);
                var png = ImageConversion.EncodeToPNG(readable);
                if (png == null || png.Length == 0) return Json.Error("encode returned no bytes");

                var bytes = new byte[png.Length];
                for (int i = 0; i < png.Length; i++) bytes[i] = png[i];
                string b64 = Convert.ToBase64String(bytes);
                return "{\"name\":" + Json.String(name) +
                       ",\"w\":" + w + ",\"h\":" + h +
                       ",\"png\":" + Json.String(b64) + "}";
            }
            finally
            {
                RenderTexture.active = prevActive;
                RenderTexture.ReleaseTemporary(rt);
                if (readable != null) UnityEngine.Object.Destroy(readable);
            }
        }
    }
}

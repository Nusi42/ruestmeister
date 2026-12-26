using System;
using System.Collections.Generic;
using UnityEngine;

namespace Ruestmeister.GameBridge
{
    /// <summary>
    /// Discovers the game's active UI views and reaches their MVVM contexts.
    /// The game parents dialogs/overlays under fixed canvas containers; each
    /// view is a component exposing a <c>Context</c> property whose object
    /// carries the actual UI logic (button handlers live there as methods).
    /// </summary>
    internal static class ViewProbe
    {
        // The canvas containers the game parents dialogs under — from the SSOT
        // (ui.dialogContainers), never literals here: a family whose container
        // is missing is invisible to every view-layer read (message boxes were,
        // which made a blocking error dialog undetectable and unclosable).
        private static readonly string[] Containers = GameSurface.StrArray("ui.dialogContainers");

        internal readonly struct ViewInfo
        {
            public readonly string Container;
            public readonly string Name;
            public readonly string ContextType;

            public ViewInfo(string container, string name, string contextType)
            {
                Container = container;
                Name = name;
                ContextType = contextType;
            }
        }

        /// <summary>
        /// Scene-wide active-UI tree: every enabled <c>Canvas</c> and its active
        /// descendants down to <paramref name="depthStr"/> levels (default 2,
        /// max <see cref="MaxDepth"/>), each with its MVVM context type when it
        /// has one. Cut-off branches carry a <c>truncated</c> child count, so a
        /// deep dialog never masquerades as an empty one.
        ///
        /// <see cref="ActiveViews"/> only sees the two known dialog containers,
        /// so anything parented elsewhere is INVISIBLE to it — notably the
        /// game's error/message boxes, which then block every UI write while
        /// `/views` still reports the screen underneath (a call "succeeds" and
        /// nothing happens). This is the endpoint to reach for when the UI
        /// stops responding, or when a new dialog family has to be located.
        /// Read-only.
        /// </summary>
        public static string Tree(string depthStr)
        {
            int depth = 2;
            if (!string.IsNullOrEmpty(depthStr)) int.TryParse(depthStr, out depth);
            depth = Math.Min(Math.Max(depth, 1), MaxDepth);

            var sb = new System.Text.StringBuilder(1 << 16);
            sb.Append("{\"roots\":[");
            bool first = true;
            foreach (var root in ActiveRoots())
            {
                if (!first) sb.Append(',');
                first = false;
                sb.Append("{\"name\":").Append(Json.String(root.name))
                  .Append(",\"children\":");
                AppendChildren(sb, root.transform, depth);
                sb.Append('}');
            }
            sb.Append("]}");
            return sb.ToString();
        }

        /// <summary>
        /// Active root GameObjects across every loaded scene PLUS the
        /// DontDestroyOnLoad scene — the game's whole UI (UIManager and its
        /// canvases) is DontDestroyOnLoad, so loaded-scene roots alone find
        /// none of it.
        /// </summary>
        private static List<GameObject> ActiveRoots()
        {
            var roots = new List<GameObject>();
            var seen = new HashSet<int>();

            void AddScene(UnityEngine.SceneManagement.Scene scene)
            {
                if (!scene.isLoaded) return;
                var objects = scene.GetRootGameObjects();
                for (int i = 0; i < objects.Length; i++)
                {
                    var go = objects[i];
                    if (go != null && go.activeInHierarchy && seen.Add(go.GetInstanceID()))
                        roots.Add(go);
                }
            }

            for (int s = 0; s < UnityEngine.SceneManagement.SceneManager.sceneCount; s++)
                AddScene(UnityEngine.SceneManagement.SceneManager.GetSceneAt(s));

            // The DontDestroyOnLoad scene has no index — reach it through an
            // object known to live in it (our own bridge host qualifies).
            var host = GameObject.Find("RuestmeisterGameBridge");
            if (host != null) AddScene(host.scene);
            var uiManager = GameObject.Find("UIManager");
            if (uiManager != null && seen.Add(uiManager.GetInstanceID())) roots.Add(uiManager);

            return roots;
        }

        /// <summary>
        /// Active children as `{name, context, children}`, depth-bounded. A node
        /// whose children were NOT walked because the budget ran out is marked
        /// `"truncated":<childCount>` — without that marker a cut-off branch is
        /// indistinguishable from an empty one, which reads as "the dialog
        /// never populated" when it merely sits deeper than the limit.
        /// </summary>
        private static void AppendChildren(System.Text.StringBuilder sb, Transform parent, int depth)
        {
            sb.Append('[');
            bool first = true;
            for (int i = 0; i < parent.childCount; i++)
            {
                var child = parent.GetChild(i);
                if (!child.gameObject.activeInHierarchy) continue;
                if (!first) sb.Append(',');
                first = false;
                string context = ContextClassOf(child.gameObject);
                sb.Append("{\"name\":").Append(Json.String(child.name))
                  .Append(",\"context\":")
                  .Append(context == null ? "null" : Json.String(context));
                if (depth > 1)
                {
                    sb.Append(",\"children\":");
                    AppendChildren(sb, child, depth - 1);
                }
                else if (child.childCount > 0)
                {
                    sb.Append(",\"truncated\":").Append(child.childCount);
                }
                sb.Append('}');
            }
            sb.Append(']');
        }

        /// <summary>Depth ceiling for <see cref="Tree"/>. The UI nests deeply
        /// (a mode card sits ~10 levels under the canvas), so the old limit of
        /// 6 hid whole dialogs; the response marks anything it cuts.</summary>
        private const int MaxDepth = 14;

        private static string PathOf(Transform t)
        {
            string path = t.name;
            for (var p = t.parent; p != null; p = p.parent) path = p.name + "/" + path;
            return path;
        }

        /// <summary>
        /// Invokes a zero-arg method on the context of ANY active UI object
        /// found anywhere in the scene (not just the two dialog containers) —
        /// the escape hatch for dismissing a blocking message box whose view
        /// <see cref="ActiveViews"/> can't see. Read/UI-only.
        ///
        /// <paramref name="objectName"/> matches a bare NAME, or — when it
        /// contains a <c>/</c> — the TAIL of the object's full scene path. A
        /// bare name is ambiguous wherever the game numbers its rows: the Doom
        /// Tower map has a <c>0</c> under each of Stages, BossStages and
        /// SecretStages, and a bare <c>0</c> silently takes whichever comes
        /// first. <c>Stages/0</c> says which one, so the click that starts a
        /// fight cannot land on a different floor than the one that was read.
        ///
        /// <paramref name="probe"/> makes it a READ: the found object's context
        /// is dumped and nothing is invoked. That is what "read the row before
        /// you click it" needs — the same lookup, so what is dumped is exactly
        /// what a click would act on, with no second walk to disagree. An
        /// optional <paramref name="path"/> descends from that context first,
        /// in the same segment language <c>/context-inspect</c> takes
        /// (<c>_stage/Id</c>), because the values that say WHICH row this is sit
        /// behind property wrappers rather than in the flat dump.
        /// </summary>
        public static string InvokeAnywhere(string objectName, string methodName, bool probe = false,
            string path = null, string fields = null)
        {
            if (string.IsNullOrEmpty(objectName) || (!probe && string.IsNullOrEmpty(methodName)))
                throw new ArgumentException("object and method are required");

            // Raw il2cpp throughout: the context lives behind get_Context on the
            // real class, and its methods are equally invisible to managed
            // reflection on the interop wrapper. Scene objects that are not
            // parented under a dialog container (clan-boss map pins) are only
            // reachable here. A named object WITHOUT the method is reported
            // distinctly from no such object — "not found" and "found but has
            // no such command" call for different next steps.
            string foundOn = null;
            // "Name[n]" = the n-th active object of that name (0-based, scene
            // order): map pins that share one name — the Faction Wars crypts
            // are all FractionWarsMapItem(Clone) — are told apart this way.
            string name = objectName;
            int skip = 0;
            int open = objectName.LastIndexOf('[');
            if (open > 0 && objectName.EndsWith("]", StringComparison.Ordinal)
                && int.TryParse(objectName.Substring(open + 1, objectName.Length - open - 2), out int nth)
                && nth >= 0)
            {
                name = objectName.Substring(0, open);
                skip = nth;
            }
            foreach (var root in ActiveRoots())
            {
                var hit = FindNth(root.transform, name, ref skip);
                if (hit == null) continue;

                IntPtr ctx = Il2CppUi.ContextOfObject(hit.gameObject, true, out string ctxClass);
                if (ctx == IntPtr.Zero) continue;
                foundOn = ctxClass;

                // The READ: what a click here would act on, dumped rather than
                // acted on. Reported with the object's FULL path, so an
                // ambiguous name shows which one answered.
                if (probe)
                {
                    IntPtr target = ctx;
                    if (!string.IsNullOrEmpty(path))
                    {
                        target = Il2CppUi.FollowPath(ctx, path, out string pathErr);
                        if (target == IntPtr.Zero)
                            return "{\"error\":" + Json.String("path: " + (pathErr ?? "resolved to null"))
                                 + ",\"object\":" + Json.String(PathOf(hit)) + "}";
                    }
                    // `fields=a,b` dumps those fields alone: a full dump of a map
                    // item costs the frame ~4 ms, and a map holds hundreds.
                    string dump = Il2CppUi.ValueOf(target)
                        ?? Il2CppUi.DumpContext(target, false, ContextTools.Only(fields));
                    return "{\"ok\":true,\"path\":" + Json.String(PathOf(hit))
                         + ",\"on\":" + Json.String(ctxClass) + ",\"context\":" + dump + "}";
                }

                // A path names a context INSIDE this one to call on — the
                // Cursed City's Amius tile is the map context's `_mainBoss`,
                // with no scene object of its own that answers it.
                if (!string.IsNullOrEmpty(path))
                {
                    ctx = Il2CppUi.FollowPath(ctx, path, out string pathErr);
                    if (ctx == IntPtr.Zero)
                        return "{\"error\":" + Json.String("path: " + (pathErr ?? "resolved to null"))
                             + ",\"object\":" + Json.String(PathOf(hit)) + "}";
                    ctxClass = Il2CppUi.ClassName(Il2CppUi.ClassOf(ctx));
                }
                IntPtr method = Il2CppUi.FindMethod(Il2CppUi.ClassOf(ctx), methodName, 0);
                if (method == IntPtr.Zero) continue;

                GameBridgePlugin.Trace.LogInfo("invoke-anywhere " + PathOf(hit) + " "
                                               + ctxClass + "." + methodName);
                Il2CppUi.InvokeVoid(method, ctx);
                return "{\"ok\":true,\"on\":" + Json.String(ctxClass) +
                       ",\"path\":" + Json.String(PathOf(hit)) +
                       ",\"object\":" + Json.String(objectName) + "}";
            }
            return Json.Error(
                foundOn == null
                    ? "no active object '" + objectName + "' with a context"
                    : "'" + objectName + "' has context " + foundOn + " but no 0-arg " + methodName + "()");
        }

        /// <summary>The object itself or a descendant matching <paramref name="name"/>,
        /// passing over <paramref name="skip"/> earlier matches (counted down
        /// across calls, so the count carries from one root to the next).</summary>
        private static Transform FindNth(Transform t, string name, ref int skip)
        {
            if (Matches(t, name))
            {
                if (skip == 0) return t;
                skip--;
            }
            for (int i = 0; i < t.childCount; i++)
            {
                var child = t.GetChild(i);
                if (!child.gameObject.activeInHierarchy) continue;
                var hit = FindNth(child, name, ref skip);
                if (hit != null) return hit;
            }
            return null;
        }

        /// <summary>A bare name matches the object's own name; a query carrying
        /// a <c>/</c> matches the TAIL of its full scene path, which is what
        /// separates <c>Stages/0</c> from <c>BossStages/0</c>. Anchored on a
        /// path separator so <c>Stages/0</c> cannot match <c>BossStages/0</c>
        /// by suffix.</summary>
        private static bool Matches(Transform t, string query)
        {
            if (query.IndexOf('/') < 0) return t.name == query;
            string path = PathOf(t);
            if (path == query) return true;
            return path.Length > query.Length
                && path.EndsWith(query, StringComparison.Ordinal)
                && path[path.Length - query.Length - 1] == '/';
        }

        /// <summary>
        /// Existence report for the configured dialog containers — the
        /// game-update drift check for the container list: a renamed canvas
        /// path makes its whole dialog family invisible to <c>/views</c>
        /// while every call still reports ok. <c>GameObject.Find</c> only
        /// sees ACTIVE objects, so a miss can also mean "not active right
        /// now" — verify on a normal screen before declaring rot. Read-only.
        /// </summary>
        public static string ContainerReport()
        {
            var sb = new System.Text.StringBuilder(256);
            sb.Append("{\"containers\":[");
            bool first = true;
            foreach (string path in Containers)
            {
                if (!first) sb.Append(',');
                first = false;
                sb.Append("{\"path\":").Append(Json.String(path))
                  .Append(",\"found\":").Append(GameObject.Find(path) != null ? "true" : "false")
                  .Append('}');
            }
            sb.Append("]}");
            return sb.ToString();
        }

        /// <summary>All active views under the known containers.</summary>
        public static List<ViewInfo> ActiveViews()
        {
            var views = new List<ViewInfo>();
            foreach (string containerPath in Containers)
            {
                var container = GameObject.Find(containerPath);
                if (container == null) continue;

                string containerName = containerPath.Substring(containerPath.LastIndexOf('/') + 1);
                var root = container.transform;
                for (int i = 0; i < root.childCount; i++)
                {
                    var child = root.GetChild(i);
                    if (!child.gameObject.activeInHierarchy) continue;
                    views.Add(new ViewInfo(containerName, child.name,
                        ContextClassOf(child.gameObject)));
                }
            }
            return views;
        }

        /// <summary>
        /// Invokes a zero-arg method on the context of the named active view.
        /// Raw il2cpp, for the reason spelled out on <see cref="ContextClassOf"/>.
        /// </summary>
        public static string InvokeOnView(string viewName, string methodName, string arg)
        {
            if (string.IsNullOrEmpty(viewName) || string.IsNullOrEmpty(methodName))
                throw new ArgumentException("view and method are required");
            if (!string.IsNullOrEmpty(arg))
                throw new ArgumentException(
                    "one-arg invokes go through /context-call (typed argument binding)");

            var view = FindView(viewName)
                ?? throw new ArgumentException("no active view named " + viewName);
            IntPtr context = Il2CppUi.ContextOfObject(view, true, out string ctxClass);
            if (context == IntPtr.Zero)
                throw new InvalidOperationException("view " + viewName + " has no context");

            IntPtr method = Il2CppUi.FindMethod(Il2CppUi.ClassOf(context), methodName, 0);
            if (method == IntPtr.Zero)
                throw new ArgumentException("no 0-arg method " + methodName + " on " + ctxClass);

            GameBridgePlugin.Trace.LogInfo("invoke " + ctxClass + "." + methodName + " (view " + viewName + ")");
            Il2CppUi.InvokeVoid(method, context);
            return ctxClass;
        }

        private static GameObject FindView(string name)
        {
            foreach (string containerPath in Containers)
            {
                var container = GameObject.Find(containerPath);
                if (container == null) continue;
                var root = container.transform;
                for (int i = 0; i < root.childCount; i++)
                {
                    var child = root.GetChild(i);
                    if (child.gameObject.activeInHierarchy && child.name == name)
                        return child.gameObject;
                }
            }
            return null;
        }

        /// <summary>
        /// The view's MVVM context CLASS NAME, via the raw il2cpp route.
        /// A managed <c>GetProperty("Context")</c> is useless here: the interop
        /// wrapper's <c>GetType()</c> reports the BASE wrapper class, which
        /// carries no derived <c>Context</c> property — so the managed lookup
        /// silently returned null for EVERY view, and both `/ui-tree` context
        /// labels and `/ui-invoke` were dead as a result.
        /// </summary>
        private static string ContextClassOf(GameObject view)
        {
            try
            {
                Il2CppUi.ContextOfObject(view, false, out string className);
                return className;
            }
            catch { return null; }
        }

    }
}

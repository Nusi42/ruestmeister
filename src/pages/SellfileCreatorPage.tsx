// Sellfile Creator — SellfileCreator, embedded.
//
// SFC's app build is ONE self-contained HTML file (its `dist.app/index.html`,
// shipped as the `SellfileCreator.html` resource) with no external references
// at all, so the whole creator is a frame around a single file rather than a
// port of its UI. The app carries it; the Settings switch only decides whether
// this page is OFFERED (see `OPTIONAL_PAGES` in App.tsx). Which file gets
// framed is the backend's call (`sfc_html_path`): the bundled resource, or in
// a dev tree the newest creator the submodule holds.
//
// It keeps its OWN look deliberately: this is a second application shown
// inside ours, not a screen of ours, and re-skinning someone else's UI through
// a frame is exactly the kind of drift the next SFC release breaks.
//
// And it STAYS MOUNTED while another page shows (`hidden`).
// Unmounting the frame reloads the whole creator: its WebSocket
// drops, the gear it synced is lost, and any rule being edited goes with it.
// App.tsx keeps it alive once opened; this prop only hides it.
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import { api, listenHere, SFC_RESET_EVENT, type SfcResetReport } from "../api";
import { FILL_HEIGHT, ROUNDED } from "../components";
import { useT } from "../i18n";
import { champIconUrls } from "../icons";
import { useApp } from "../state";

// ---------------------------------------------------------------------------
// Champion portraits for the creator
//
// The creator we embed is built without champion portraits
// (`SFC_HOST_CHAMP_ICONS=1`, release-win.ps1 / dev-bridge.ps1): we ship the same
// art already, so it asks this page for ours instead of carrying a second copy.
// It posts the request once at start; we answer with every portrait as hero id →
// absolute URL. The message shapes are SFC's published contract
// (SellfileCreator/userDocs/websocket-jsonrpc.md, "Champion portraits from a host
// page"; SellfileCreator/src/lib/hostChampionIcons.ts) — spelled here as any host
// would, since the creator is a separate application we talk to, not a module.
// ---------------------------------------------------------------------------

const SFC_CHAMP_ICONS_REQUEST = "sfc.championIcons.request";
const SFC_CHAMP_ICONS_REPLY = "sfc.championIcons";

/** Answers the framed creator's portrait request. Only its own frame is answered. */
function useSfcChampIcons(frame: RefObject<HTMLIFrameElement | null>) {
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const target = frame.current?.contentWindow;
      if (!target || event.source !== target) return;
      if ((event.data as { type?: unknown } | null)?.type !== SFC_CHAMP_ICONS_REQUEST) return;
      // The creator's origin is the asset protocol's; the data is public URLs only.
      target.postMessage({ type: SFC_CHAMP_ICONS_REPLY, icons: champIconUrls() }, "*");
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [frame]);
}

// ---------------------------------------------------------------------------
// Resetting the creator
//
// The creator keeps its accounts, autosaves and its own settings in ITS OWN
// localStorage, which is a different origin from ours — neither our page nor
// our config can reach it, so the clearing itself is the backend's job
// (`src-tauri/src/sfc_reset.rs` explains why nothing simpler works).
//
// What the FRONTEND owns is the two halves the backend cannot do:
//
//  - the frame must be OPEN for there to be anything to clear, and
//  - it must be REMOUNTED afterwards, because the creator has already read
//    the storage it is now missing.
//
// That second half is the exact opposite of the rule above — the frame is
// deliberately never unmounted — so it lives here, next to the mounting it
// inverts, rather than as a flag threaded through the app's global state for
// one button's sake. Settings calls `reset()`; this module does the rest.
// ---------------------------------------------------------------------------

type SfcResetFn = () => Promise<SfcResetReport>;

const SfcResetContext = createContext<SfcResetFn | null>(null);

/** Clears the creator's own stored data and remounts its frame.
 *
 *  Only meaningful under the provider App.tsx mounts; a caller outside it
 *  gets a rejection rather than a silent no-op, since a reset that quietly
 *  did nothing is the one outcome worse than a failed one. */
export function useSfcReset(): SfcResetFn {
  const fn = use(SfcResetContext);
  return fn ?? (() => Promise.reject(new Error("useSfcReset needs an SfcResetProvider above it")));
}

/** Owns the creator's mount lifecycle for the reset: it frames the creator if
 *  Settings asked from a page away, and gives it a NEW frame afterwards.
 *
 *  The remount is not cosmetic, and it is the caller's job rather than the
 *  script's. The creator reads its launch parameters — which account, our
 *  feed's port, the name it calls us, whether to open simplified — from the
 *  URL once at boot, persists them under its own prefix, and strips them from
 *  the address bar. A reset deletes those persisted copies, so reloading the
 *  frame in place would bring the creator back against a stripped URL and an
 *  empty store, having forgotten all four. Only a new
 *  frame, on a URL `sfcFrameSrc` builds fresh, can hand them over again.
 *
 *  Tearing the frame down is an unload, and the creator flushes its in-memory
 *  state on unload — but the backend's script has already SEALED its keys
 *  against writes by the time this returns, and that seal outlives the
 *  document. So the flush runs and lands nowhere. See
 *  `src-tauri/src/sfc_reset.rs`; the seal is what makes this ordering safe. */
export function SfcResetProvider({
  open,
  children,
}: {
  /** Frames the creator, so a reset from Settings has something to clear. */
  open: () => void;
  children: (frameKey: number) => ReactNode;
}) {
  const [frameKey, setFrameKey] = useState(0);
  const reset = useCallback<SfcResetFn>(async () => {
    open();
    const report = await api.sfcReset();
    // Only a frame that was really there is worth replacing — and only then
    // has anything been sealed, so only then is a teardown safe.
    if (report.framed) setFrameKey((n) => n + 1);
    return report;
  }, [open]);
  // Reset from another window: this frame was cleared with the rest.
  useEffect(() => {
    const un = listenHere(SFC_RESET_EVENT, () => setFrameKey((n) => n + 1));
    return () => void un.then((f) => f());
  }, []);
  return <SfcResetContext value={reset}>{children(frameKey)}</SfcResetContext>;
}

export default function SellfileCreatorPage({ hidden = false }: { hidden?: boolean }) {
  const t = useT();
  // Three states, and they must stay distinct: still asking, resolved to a
  // URL, resolved to "not there". A single `string | null` would paint the
  // missing-file alert for one frame on every open.
  const [src, setSrc] = useState<{ url: string | null; account: string | null } | null>(null);
  const frameRef = useRef<HTMLIFrameElement>(null);
  useSfcChampIcons(frameRef);

  // The creator reads its account once, from its URL: another account shown
  // here is another URL in the same frame. Never a new frame: a frame taken
  // out gets no `beforeunload`, which is where the creator saves. The start names
  // no account yet, and the backend's guess is mostly the one shown next.
  const { viewAccount } = useApp();
  const framed = src?.account;
  useEffect(() => {
    if (framed !== undefined && (viewAccount == null || viewAccount === framed)) return;
    let alive = true;
    void api
      .sfcFrameSrc(viewAccount)
      .then((next) => alive && setSrc(next))
      .catch(() => alive && setSrc({ url: null, account: viewAccount }));
    return () => {
      alive = false;
    };
  }, [viewAccount, framed]);

  if (src == null) return null;
  if (src.url == null) {
    // Nothing framed, so nothing to preserve — and an alert for a page the
    // user is not looking at would be noise.
    return hidden ? null : <Alert severity="info">{t("sfc.notInstalled")}</Alert>;
  }

  return (
    // `display: none` rather than unmounting: the frame keeps running, so
    // the creator is exactly as it was left. It also takes itself out of the
    // layout entirely, so a hidden creator cannot affect the page on screen.
    <Box sx={{ ...FILL_HEIGHT, ...(hidden && { display: "none" }) }}>
      <Box
        component="iframe"
        ref={frameRef}
        src={src.url}
        title={t("nav.sellfileCreator")}
        sx={{
          width: "100%",
          height: "100%",
          border: 0,
          ...ROUNDED,
          display: "block",
        }}
      />
    </Box>
  );
}

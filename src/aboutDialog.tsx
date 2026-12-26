// The About screen: what this program is, and what changed in this version.
//
// Both texts are the SHIPPED docs, rendered rather than restated — the README
// is the same file the installer puts next to the exe, and the history is the
// same file `npm run release-notes:catchup` writes. A copy kept in the UI
// would be a second version of the truth that nobody remembers to update.

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type Ref,
  type RefObject,
} from "react";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";

// The user-facing docs, bundled at build time. userDocs/ is ALSO what the
// installer puts beside the exe (tauri.conf.json) — the same files with two
// consumers, which is the point: one text, both places.
//
// Every README the folder holds is bundled, and the one matching the chosen
// language wins at render time. A glob rather than a list of imports: adding
// README.fr.md is then a file, not a file plus an import plus a lookup entry.
const READMES = import.meta.glob("../userDocs/README*.md", {
  eager: true,
  query: "?raw",
  import: "default",
}) as Record<string, string>;
import HISTORY_MD from "../userDocs/HISTORY.md?raw";

import { APP_NAME, AppDialog, DocMarkdown, ViewTabs } from "./components";
import { HeraldScroll } from "./heraldScroll";
import { useI18n } from "./i18n";
import { CONTROLS } from "./theme";
import { GENIE_CSS, GENIE_OUT_MS, REDUCED_MOTION } from "./motion";
import { useAppVersion } from "./uiSession";
import { aboutFooter } from "./modules";

/**
 * The README to show for a language: its own, else the bare language
 * (a README.de.md would serve de-DE and any other German), else English.
 *
 * English is the last resort rather than an error — a language whose README
 * nobody has written yet still gets a readable About screen, which is the
 * same bargain the catalogs strike for the UI itself.
 */
function readmeFor(lang: string): string {
  const at = (suffix: string) => READMES[`../userDocs/README${suffix}.md`];
  return at(`.${lang}`) ?? at(`.${lang.split("-")[0]}`) ?? at("") ?? "";
}

export type AboutTab = "about" | "history";

/** The doc a tab shows, for a language — what the dialog renders and what an
 *  agent's About search reads (`app.searchAbout`), so both read one text.
 *  The history is ONE file, never a translated copy: each release writes its
 *  notes under "English:" and "Deutsch:", and a reader gets the section in
 *  their language (`historyFor`). */
export function aboutDoc(tab: AboutTab, lang: string): string {
  return tab === "about" ? readmeFor(lang) : historyFor(HISTORY_MD, lang);
}

/** The section label of a language's notes in `userDocs/HISTORY.md`. */
const HISTORY_SECTION: Record<string, string> = { de: "Deutsch:" };
const ENGLISH_SECTION = "English:";

/**
 * Each release of `md` cut to the notes in `lang`: the lines under its
 * section label, up to the next label or release. A release without that
 * section keeps its English notes, the same fallback the catalogs make.
 */
export function historyFor(md: string, lang: string): string {
  const want = HISTORY_SECTION[lang.split("-")[0]!] ?? ENGLISH_SECTION;
  const labels = new Set([ENGLISH_SECTION, ...Object.values(HISTORY_SECTION)]);
  return md
    .split(/^(?=## )/m)
    .map((release) => {
      const lines = release.split("\n");
      const at = (label: string) => lines.findIndex((l) => l.trim() === label);
      const start = at(want) >= 0 ? at(want) : at(ENGLISH_SECTION);
      if (start < 0) return release;
      let end = lines.findIndex((l, i) => i > start && labels.has(l.trim()));
      if (end < 0) end = lines.length;
      const head = lines.slice(
        0,
        lines.findIndex((l) => labels.has(l.trim())),
      );
      return [...head, ...lines.slice(start + 1, end)].join("\n").trimEnd() + "\n\n";
    })
    .join("");
}

/**
 * Where the box should fly to, as a `transform-origin`.
 *
 * The dialog fills the window (its own box is the whole viewport, centred
 * content and all), so the button's position on SCREEN is already the origin
 * in the dialog's coordinates — no scroll offset to add, because a modal's
 * layer does not scroll. Its centre rather than its corner: the name is what
 * the box comes from, and a corner would aim it at the edge of the letters.
 *
 * "center" where there is no button — the box then grows from the middle,
 * which is what every other dialog in the app does.
 */
function aimAt(home: HTMLElement | null | undefined): string {
  if (home == null) return "center";
  const box = home.getBoundingClientRect();
  // A button that has been scrolled or slid out of the window measures as a
  // zero box or lands off-screen; aiming at that would fling the dialog off
  // the edge, so the centre is the safer answer.
  if (box.width === 0 && box.height === 0) return "center";
  return `${Math.round(box.left + box.width / 2)}px ${Math.round(box.top + box.height / 2)}px`;
}

/**
 * The flight to and from the app's name — the box grows out of the corner it
 * was opened from and shrinks back into it, so "where did that go?" is
 * answered by watching it go. The same trick a window minimising to a taskbar
 * button plays, and for the same reason.
 *
 * MUI drives a dialog's entrance through a transition component, handing it an
 * `in` flag and an `onExited` it MUST call — the dialog stays mounted forever
 * otherwise. A timer rather than `transitionend` does the reporting: that
 * event fires once per animated property (two here, transform and opacity)
 * and does not fire at all when the flight is cut short or the reader has
 * asked for no motion, which would strand the dialog on screen.
 *
 * `origin` aims it, in this element's own box coordinates, measured by the
 * caller from whichever copy of the app name is actually on screen.
 */
function GenieTransition({
  in: shown = false,
  children,
  origin,
  onExited,
  onLanded,
  ref,
}: {
  in?: boolean;
  children: ReactElement;
  origin: string;
  onExited?: () => void;
  /** Told once the box has finished leaving — what lets the owner drop it
   *  from the tree after the flight rather than during it. */
  onLanded?: () => void;
  ref?: Ref<HTMLDivElement>;
}) {
  // Mounted small, then grown one frame later: a box that renders at its
  // final size has nothing to transition FROM, and the arrival would be a
  // pop. `requestAnimationFrame` is what puts the two states in different
  // frames, which is what the browser needs to tween between them.
  const [arrived, setArrived] = useState(false);
  useEffect(() => {
    if (!shown) return;
    const frame = requestAnimationFrame(() => setArrived(true));
    return () => cancelAnimationFrame(frame);
  }, [shown]);
  // The flight's end is reported on a timer its own length: `transitionend`
  // fires once per animated property and not at all under reduced motion,
  // which would strand the dialog on screen.
  //
  // The callbacks ride a ref so ONLY `shown` arms the timer: the owner hands
  // a fresh arrow every render, and an app that re-renders faster than the
  // flight (a poll) would restart it forever — the box would never report
  // landing, stay mounted closed, and the name could not open it again.
  const doneRef = useRef({ onExited, onLanded });
  useLayoutEffect(() => {
    doneRef.current = { onExited, onLanded };
  });
  useEffect(() => {
    if (shown) return;
    const done = setTimeout(() => {
      doneRef.current.onExited?.();
      doneRef.current.onLanded?.();
    }, GENIE_OUT_MS);
    return () => clearTimeout(done);
  }, [shown]);
  // What MUI hands this component is the dialog's CONTAINER — a flex box the
  // size of the window, with the paper centred inside it. Transforming the
  // container itself moves nothing a reader can see: the paper stays centred
  // in it at any scale, and scaling the container takes the backdrop with it.
  // So the flight is aimed at the PAPER through a nested selector, and the
  // wrapper is left to pass the container through untouched.
  // (Verified on screen — transforming the wrapper animated the
  // backdrop while the dialog itself sat still.)
  return (
    <Box
      ref={ref}
      sx={{
        display: "contents",
        "& .MuiPaper-root": {
          transformOrigin: origin,
          ...(shown ? (arrived ? GENIE_CSS.entered : GENIE_CSS.enter) : GENIE_CSS.exiting),
          // A reader who asked for less motion keeps the fade and loses the
          // flight: the travel is the decoration, the fade says it went.
          [REDUCED_MOTION]: { transform: "none" },
        },
      }}
    >
      {children}
    </Box>
  );
}

/**
 * About / What's new, opened from the app's name in the sidebar.
 *
 * A dialog rather than a page: it is read once in a while and then dismissed,
 * and a nav entry would cost every user attention on every screen for it.
 *
 * `openOn` is the tab it starts on. The caller picks it because the caller is
 * what knows WHY the box is open — the name in the sidebar means "about this
 * app", a first start means "here is what this is", and an update means "here
 * is what changed". Only the initial value: switching tabs is the reader's
 * from then on, whatever brought them here.
 *
 * `homeRef` is the app name this box belongs to, which it flies to and from.
 * Without one it grows from the middle, which is what a dialog opened from
 * nowhere should do.
 *
 * It is rendered while it should be OPEN and reports `onClosed` once it has
 * finished leaving, rather than taking an `open` flag: the flight out needs
 * the box on screen after the click that dismissed it, and a parent that
 * unmounts on the click would cut it off before its first frame.
 */
export function AboutDialog({
  onClosed,
  openOn = "about",
  find,
  homeRef,
}: {
  onClosed: () => void;
  openOn?: AboutTab;
  /** The search it opens on — an agent's (`app.searchAbout`). Only the
   *  initial value, like `openOn`. */
  find?: string;
  homeRef?: RefObject<HTMLButtonElement | null>;
}) {
  // Open from the moment it mounts; the click sets this false and the flight
  // out begins. The parent is told when it lands.
  const [open, setOpen] = useState(true);
  const [tab, setTab] = useState<AboutTab>(openOn);
  // The same version the masthead wears, from the same one fetch — this
  // dialog opens FROM that masthead, so the two disagreeing would be a bug
  // with a very confusing screenshot. A missing version is not worth an error
  // state: the screen's job is the text, and the caption stays quiet.
  const version = useAppVersion();
  const { lang, t } = useI18n();
  // Measured ONCE, as the box opens, BEFORE the browser paints: a plain
  // effect runs after the first frame, and the flight would start from the
  // centre and snap to the name a frame later. A ref must not be read during
  // render, so a layout effect is where this belongs. The answer cannot
  // change while the box is up — a modal backdrop freezes the nav behind it —
  // so there is nothing to keep watching.
  const [origin, setOrigin] = useState("center");
  useLayoutEffect(() => {
    setOrigin(aimAt(homeRef?.current));
  }, [homeRef]);
  const footer = aboutFooter();

  return (
    <AppDialog
      open={open}
      onClose={() => setOpen(false)}
      transition={GenieTransition}
      transitionProps={{ origin, onLanded: onClosed }}
      size="browse"
      title={
        <Stack direction="row" sx={{ alignItems: "baseline", gap: CONTROLS.gap.toolbar }}>
          <Box>{APP_NAME}</Box>
          {version != null && <Typography variant="hint">v{version}</Typography>}
        </Stack>
      }
      dividers
      // The frame never scrolls — only the text does. A dialog body is a
      // scroll container by default, so leaving it that way put a second
      // scrollbar around the tabs and the one the doc already has.
      bodySx={{ overflow: "hidden", display: "flex", flexDirection: "column" }}
      // Nothing to commit: the About box is read, not answered.
      cancel={{ label: t("common.close") }}
      footerControlFills={footer != null}
      footerControl={footer}
    >
      <ViewTabs
        value={tab}
        onChange={setTab}
        ariaLabel={t("about.tabsAria")}
        tabs={[
          { value: "about", label: t("about.about") },
          { value: "history", label: t("about.whatsNew") },
        ]}
      />
      {tab === "about" && <HeraldScroll />}
      {/* Fixed body height (the browsing-dialog rule): switching tabs must
            not resize the window under the pointer. Capped to the space the
            frame actually leaves, so a short screen shrinks the text box
            rather than pushing it past the dialog. The doc fills it and
            scrolls ITSELF, under its search bar, which never scrolls away. */}
      <Box
        sx={{
          height: CONTROLS.dialog.browseH,
          // Prefer that height, but shrink with the frame on a short screen
          // instead of overflowing it — which needs minHeight:0, or a flex
          // child refuses to go below its content.
          flex: "0 1 auto",
          minHeight: 0,
          display: "flex",
          flexDirection: "column",
          pt: CONTROLS.dialog.bodyTop,
        }}
      >
        {/* One DocMarkdown for both tabs: its search stands across them, and
              each tab keeps its own folds for as long as the box is open. */}
        <DocMarkdown source={aboutDoc(tab, lang)} find={find} openFirst={tab === "history"} />
      </Box>
    </AppDialog>
  );
}

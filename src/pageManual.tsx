/**
 * A PAGE'S MANUAL: the "?" beside the app-bar title
 * opens how the page works, in tabs of short paragraphs. The battle plan's
 * manual (`planManual.tsx`) shows the plan deciding on a live board; these
 * pages explain rules a board cannot show, so they are text. Both share the
 * "?" (`HelpButton`) and the tabbed frame (`ManualDialog`) below.
 *
 * A page declares its manual on its `NAV` entry (`App.tsx`). A paragraph that
 * names a control takes that control's own catalog key as a value, so a
 * rename reaches the manual too.
 *
 * A group can SHOW what it explains: its `shot` is the
 * real card, drawn with example data and inert (`manualShots/`). Every control
 * the group's paragraphs name is found on it by that same catalog key and
 * gets a numbered pin; the name in the text carries the number, and hovering
 * either lights both. The numbers stand beside their controls, never on what
 * the card says (`manualPins.ts`).
 *
 * Every control named beside a shot is on it: draw the state that shows it, or
 * list its key in the group's `elsewhere` (a control of another page or
 * menu). `tests/playwright/page-manuals.spec.ts` fails on one that is neither,
 * and on a group without a shot.
 */
import {
  Fragment,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactNode,
} from "react";
import HelpOutlineRounded from "@mui/icons-material/HelpOutlineRounded";
import Box from "@mui/material/Box";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { AppDialog, CountBadge, FLEX_FILL, IconLabel, ViewTabs } from "./components";
import { useT, type I18nKey, type TranslateFn } from "./i18n";
import { placeBadges, type Rect } from "./manualPins";
import { CONTROLS, MANUAL_PIN } from "./theme";

/** One paragraph: a catalog key, or a key whose placeholders are other keys
 *  (the controls it names) and, optionally, what gets no number: a control or
 *  choice named by its key, set in bold; a `quote`, a sentence of the app the
 *  manual repeats as it is; or a number the code owns, so the manual never
 *  retypes a constant. */
export type ManualLine =
  | I18nKey
  | [I18nKey, Record<string, I18nKey>]
  | [I18nKey, Record<string, I18nKey>, Record<string, I18nKey | number | { quote: I18nKey }>];

/** The real card a group explains: drawn at the width it has on its page,
 *  scaled down when the manual is narrower. */
export type ManualShot = { width: number; Shot: ComponentType };

export type ManualGroup = {
  heading?: ManualLine;
  shot?: ManualShot;
  lines: ManualLine[];
  /** Controls the text names that stand on another page or in a menu the
   *  shot does not draw: set in bold, without a number. */
  elsewhere?: I18nKey[];
};

export type PageManual = {
  title: I18nKey;
  tabs: { label: I18nKey; groups: ManualGroup[] }[];
};

/** A line's text, with each control it names kept apart: the key it came
 *  from and its name. The catalog fills the sentence; the names are cut back
 *  out at a mark no catalog string holds, so the sentence is never spliced. */
type Part = string | { key: I18nKey; name: string; bare?: boolean };
const MARK = "\u0001";
export function sayParts(t: TranslateFn, line: ManualLine): Part[] {
  if (typeof line === "string") return [t(line)];
  const [key, names, texts = {}] = line;
  const text = t(key, {
    ...Object.fromEntries(
      Object.entries(texts).map(([k, v]) => [
        k,
        typeof v === "number" ? v : typeof v === "string" ? MARK + k + MARK : t(v.quote),
      ]),
    ),
    ...Object.fromEntries(Object.keys(names).map((k) => [k, MARK + k + MARK])),
  });
  return text
    .split(MARK)
    .map((p, i) => {
      if (i % 2 === 0) return p;
      if (p in names) return { key: names[p], name: t(names[p]) };
      const key = texts[p] as I18nKey;
      return { key, name: t(key), bare: true };
    })
    .filter((p) => p !== "");
}

export function say(t: TranslateFn, line: ManualLine): string {
  return sayParts(t, line)
    .map((p) => (typeof p === "string" ? p : p.name))
    .join("");
}
export const lineKey = (line: ManualLine) => (typeof line === "string" ? line : line[0]);

/** Marks the element a manual's pin points at, where its accessible name or
 *  text is not the control's catalog name ("Play Team 1" for Play). */
export const manualMark = (key: I18nKey) => ({ "data-manual": key });

/** Drawn, and not only holding its place (a press that shows on a run). */
function shows(el: Element): boolean {
  if (!el.checkVisibility({ visibilityProperty: true })) return false;
  // Faded out inside the shot only: the dialog around it fades in itself.
  for (
    let at: Element | null = el;
    at && !at.hasAttribute("data-manual-card");
    at = at.parentElement
  )
    if (getComputedStyle(at).opacity === "0") return false;
  return true;
}

/** The control named `key` on a shot: its mark, else the element whose
 *  accessible name is `name`, else the innermost one whose text is. An
 *  element marked for another control, or `used` by one, is never it. A word
 *  is measured by its text, not its row, so the pin sits beside the word. */
function controlBox(
  root: HTMLElement,
  key: I18nKey,
  name: string,
  used: Set<Element>,
): DOMRect | null {
  const take = (el: Element, box = el.getBoundingClientRect()) => {
    if (box.width === 0) return null;
    used.add(el);
    return box;
  };
  const free = (el: Element) => shows(el) && !used.has(el) && !el.closest("[data-manual]");
  for (const el of root.querySelectorAll(`[data-manual="${CSS.escape(key)}"]`))
    if (shows(el)) return take(el);
  for (const el of root.querySelectorAll("[aria-label]"))
    if (el.getAttribute("aria-label") === name && free(el)) return take(el);
  const text = (el: Element) => el.textContent?.replace(/\s+/g, " ").trim();
  for (const el of root.querySelectorAll("*")) {
    if (text(el) !== name || [...el.children].some((c) => text(c) === name) || !free(el)) continue;
    const control = el.closest("button, [role=button]");
    if (control && root.contains(control)) {
      if (used.has(control)) continue;
      return take(control);
    }
    const range = document.createRange();
    range.selectNodeContents(el);
    return take(el, range.getBoundingClientRect());
  }
  return null;
}

/** What a shot shows that a number must not cover: its texts, pictures and
 *  fields. */
function contentBoxes(root: HTMLElement): DOMRect[] {
  const out: DOMRect[] = [];
  const texts = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  while (texts.nextNode()) {
    const node = texts.currentNode;
    if (!node.textContent?.trim() || !node.parentElement || !shows(node.parentElement)) continue;
    range.selectNodeContents(node);
    out.push(...range.getClientRects());
  }
  // A switch's own input is see-through: its track and knob are the root's.
  // A button's or tab's whole face: a number on it would read as that one's.
  // A graph's texts count on their own; its empty parts have room.
  for (const el of root.querySelectorAll(
    "svg:not([role=img]), img, input, [role=slider], .MuiSwitch-root, .MuiButton-root, .MuiTab-root",
  ))
    if (shows(el)) out.push(el.getBoundingClientRect());
  return out;
}

/** A named control and its number, both in the shot frame's drawn pixels. */
type Pin = { key: I18nKey; n: number; box: Rect; badge: Rect };
type Named = { key: I18nKey; name: string };
type Lit = { pins: Pin[]; lit: I18nKey | null; onLit: (key: I18nKey | null) => void };

/** The margin around a shot, where a number beside an edge control stands. */
const GUTTER = 26;
/** A one- or two-digit number's plate. */
const BADGE = { w: 24, h: CONTROLS.microHeight };

/** A section's shot, scaled to fit its column AND the manual's visible
 *  height, so the whole card stays in view beside the text that explains it
 *  — with a pin on every control it finds. */
function ShotFrame(
  props: Lit & {
    /** The width the card has on its page; null = a card the reader uses
     *  (`ManualSection`'s `live`): as wide as its column, never scaled. */
    width: number | null;
    card: ReactNode;
    named: Named[];
    onPins: (p: Pin[]) => void;
  },
) {
  const { width, named, onPins } = props;
  const live = width == null;
  const frameRef = useRef<HTMLDivElement | null>(null);
  const innerRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState(1);
  const [height, setHeight] = useState<number | undefined>(undefined);
  useLayoutEffect(() => {
    const f = frameRef.current;
    const i = innerRef.current;
    if (!f || !i) return;
    const view = f.closest<HTMLElement>("[data-manual-body]");
    const measure = () => {
      const room = (px: number) => Math.max(0, px - 2 * GUTTER);
      const tall = view && i.offsetHeight > 0 ? room(view.clientHeight) / i.offsetHeight : 1;
      const w = width ?? i.offsetWidth;
      const s = width == null ? 1 : Math.min(1, room(f.clientWidth) / w, tall);
      setScale(s);
      setHeight(i.offsetHeight * s);
      // Measured against the shot as it is drawn right now, whatever scale
      // that is: the scale set above may not have reached the page yet.
      const at = i.getBoundingClientRect();
      const by = (s * w) / at.width || 1;
      const px = Math.round;
      const local = (r: DOMRect): Rect => ({
        x: px((r.left - at.left) * by),
        y: px((r.top - at.top) * by),
        w: px(r.width * by),
        h: px(r.height * by),
      });
      const used = new Set<Element>();
      const found: { key: I18nKey; box: Rect }[] = [];
      for (const { key, name } of named) {
        const box = controlBox(i, key, name, used);
        if (box) found.push({ key, box: local(box) });
      }
      const badges = placeBadges(
        found.map((x) => x.box),
        BADGE,
        contentBoxes(i).map(local),
        {
          x: -GUTTER,
          y: -GUTTER,
          w: w * s + 2 * GUTTER,
          h: i.offsetHeight * s + 2 * GUTTER,
        },
      );
      const pins = found.map((x, n) => ({ ...x, n: n + 1, badge: badges[n] }));
      onPins(pins);
    };
    measure();
    // Observers coalesce into one measure per frame: each walks the shot's
    // whole tree once per named control.
    let frame = 0;
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    const watch = new ResizeObserver(later);
    watch.observe(f);
    watch.observe(i);
    if (view) watch.observe(view);
    // A card can fill in after its first paint without changing size (a
    // plan computed, a band's text set): what it SAYS changing moves pins too.
    const edits = new MutationObserver(later);
    edits.observe(i, { childList: true, subtree: true, characterData: true });
    return () => {
      cancelAnimationFrame(frame);
      watch.disconnect();
      edits.disconnect();
    };
  }, [width, named, onPins]);
  return (
    <Box ref={frameRef} aria-hidden={!live || undefined} sx={{ width: "100%", p: `${GUTTER}px` }}>
      <Box sx={{ position: "relative", height: live ? undefined : height }}>
        {/* The card is clipped to its scaled size; the pins are not, so one
            beside the card's edge stays whole. */}
        <Box sx={live ? undefined : { height, width: width * scale, overflow: "hidden" }}>
          <Box
            ref={innerRef}
            data-manual-card
            inert={!live}
            sx={
              live
                ? // Its sticky heads stay under the pins.
                  { isolation: "isolate" }
                : { width, transform: `scale(${scale})`, transformOrigin: "top left" }
            }
          >
            {props.card}
          </Box>
        </Box>
        {props.pins.map((p) => {
          const lit = props.lit === p.key;
          const hover = {
            onMouseEnter: () => props.onLit(p.key),
            onMouseLeave: () => props.onLit(null),
          };
          return (
            <Fragment key={p.key}>
              <Box
                {...hover}
                sx={{
                  position: "absolute",
                  left: p.box.x - 2,
                  top: p.box.y - 2,
                  width: p.box.w + 4,
                  height: p.box.h + 4,
                  border: CONTROLS.hairline,
                  borderRadius: CONTROLS.microRadius,
                  borderColor: lit ? MANUAL_PIN : "transparent",
                  // A card in use keeps its own clicks and hovers.
                  pointerEvents: live ? "none" : undefined,
                }}
              />
              <Box
                {...hover}
                data-testid="manual-pin"
                data-lit={lit || undefined}
                aria-hidden
                sx={{
                  position: "absolute",
                  left: p.badge.x,
                  top: p.badge.y,
                  width: p.badge.w,
                  display: "flex",
                  justifyContent: "center",
                }}
              >
                <PinBadge n={p.n} lit={lit} />
              </Box>
            </Fragment>
          );
        })}
      </Box>
    </Box>
  );
}

/** A control's number, the same on the shot and in the text. In its own
 *  colour (`MANUAL_PIN`), so it never reads as one of the card's own counts. */
function PinBadge({ n, lit }: { n: number; lit: boolean }) {
  return (
    <Box
      component="span"
      sx={{
        display: "inline-flex",
        verticalAlign: "middle",
        bgcolor: "background.paper",
        borderRadius: CONTROLS.microRadius,
        ...(lit && {
          outlineWidth: CONTROLS.hairline,
          outlineStyle: "solid",
          outlineColor: MANUAL_PIN,
        }),
      }}
    >
      <CountBadge label={n} hue={MANUAL_PIN} />
    </Box>
  );
}

/** How a manual draws its plain words: the plan manual's keywords. */
type Dress = (text: string) => ReactNode;

/** One line's text, each control it names in bold and followed by its pin's
 *  number. `elsewhere` names the controls that have none (`undefined`: no
 *  shot, so none has). The caller sets the line in its role. */
function LineParts(props: Lit & { line: ManualLine; elsewhere?: I18nKey[]; dress?: Dress }) {
  const t = useT();
  const dress = props.dress ?? ((text: string) => text);
  return (
    <>
      {sayParts(t, props.line).map((p, i) => {
        if (typeof p === "string") return <Fragment key={i}>{dress(p)}</Fragment>;
        if (p.bare) return <strong key={i}>{dress(p.name)}</strong>;
        const pin = props.pins.find((x) => x.key === p.key);
        if (!pin)
          return (
            <strong
              key={i}
              data-unpinned={
                props.elsewhere && !props.elsewhere.includes(p.key) ? p.key : undefined
              }
            >
              {dress(p.name)}
            </strong>
          );
        const lit = props.lit === p.key;
        return (
          <Box
            key={i}
            component="span"
            onMouseEnter={() => props.onLit(p.key)}
            onMouseLeave={() => props.onLit(null)}
            sx={{ color: lit ? MANUAL_PIN : undefined }}
          >
            <strong>{dress(p.name)}</strong> <PinBadge n={pin.n} lit={lit} />
          </Box>
        );
      })}
    </>
  );
}

/** Every control a section's text names, in the order it names them. */
function namedIn(t: TranslateFn, groups: ManualGroup[]): Named[] {
  const seen = new Map<I18nKey, string>();
  for (const g of groups)
    for (const line of g.heading ? [g.heading, ...g.lines] : g.lines)
      for (const p of sayParts(t, line))
        if (typeof p !== "string" && !p.bare) seen.set(p.key, p.name);
  return [...seen].map(([key, name]) => ({ key, name }));
}

/** A tab's groups, cut where the shot changes: groups that explain the same
 *  card share ONE drawing of it, numbered across all their text. */
function sectionsOf(groups: ManualGroup[]): { shot?: ManualShot; groups: ManualGroup[] }[] {
  const out: { shot?: ManualShot; groups: ManualGroup[] }[] = [];
  for (const g of groups) {
    const last = out[out.length - 1];
    if (last && g.shot && last.shot === g.shot) last.groups.push(g);
    else out.push({ shot: g.shot, groups: [g] });
  }
  return out;
}

const sameRect = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
const samePins = (a: Pin[], b: Pin[]) =>
  a.length === b.length &&
  a.every(
    (p, i) => p.key === b[i].key && sameRect(p.box, b[i].box) && sameRect(p.badge, b[i].badge),
  );

/** One card and the text that explains it, side by side: `shot`, drawn inert,
 *  or `live`, a card the reader uses right here (the plan manual's examples). */
export function ManualSection({
  shot,
  live,
  liveW,
  groups,
  dress,
}: {
  shot?: ManualShot;
  live?: ReactNode;
  /** The most room `live` takes, for a card narrower than its column. */
  liveW?: number;
  groups: ManualGroup[];
  dress?: Dress;
}) {
  const t = useT();
  const Shot = shot?.Shot;
  // One element per shot: lighting a pin re-renders the frame, never the card.
  const drawn = useMemo(() => (Shot ? <Shot /> : null), [Shot]);
  const card = live ?? drawn;
  const shown = card != null;
  const cardW = shot?.width ?? liveW;
  const [pins, setPins] = useState<Pin[]>([]);
  // A re-measure that finds the same pins keeps the old array, so it renders
  // nothing — and a render can never feed the next measure.
  const onPins = useCallback(
    (next: Pin[]) => setPins((prev) => (samePins(prev, next) ? prev : next)),
    [],
  );
  const [lit, setLit] = useState<I18nKey | null>(null);
  const named = useMemo(() => namedIn(t, groups), [t, groups]);
  const text: Lit = { pins, lit, onLit: setLit };
  const body = (
    <Stack
      spacing={CONTROLS.gap.section}
      data-no-shot={shown ? undefined : ""}
      sx={{ ...(shown && { flex: 1 }), minWidth: 0, maxWidth: CONTROLS.manual.textW }}
    >
      {groups.map((g, i) => (
        <Stack key={g.heading ? lineKey(g.heading) : i} spacing={CONTROLS.gap.wrap}>
          {g.heading && (
            <Typography variant="heading">
              <LineParts
                line={g.heading}
                elsewhere={shown ? (g.elsewhere ?? []) : undefined}
                dress={dress}
                {...text}
              />
            </Typography>
          )}
          {g.lines.map((line, n) => (
            // One sentence can stand twice, naming another control each time.
            <Typography key={`${lineKey(line)}:${n}`} variant="body">
              <LineParts
                line={line}
                elsewhere={shown ? (g.elsewhere ?? []) : undefined}
                dress={dress}
                {...text}
              />
            </Typography>
          ))}
        </Stack>
      ))}
    </Stack>
  );
  if (!shown) return body;
  // The card stands in its own column and stays put while its text scrolls
  // past, so a pin is always in view beside the sentence that names it.
  return (
    <Stack direction="row" spacing={CONTROLS.gap.section} sx={{ alignItems: "flex-start" }}>
      <Box
        sx={{
          flex: `0 0 ${CONTROLS.manual.shotShare}`,
          minWidth: 0,
          maxWidth: cardW && cardW + 2 * GUTTER,
          position: "sticky",
          top: 0,
        }}
      >
        <ShotFrame
          width={shot?.width ?? null}
          card={card}
          named={named}
          onPins={onPins}
          {...text}
        />
      </Box>
      {body}
    </Stack>
  );
}

/** The "?" that opens a manual. `detail` is the surface's own hover. */
export function HelpButton(props: { label: string; detail?: ReactNode; onClick: () => void }) {
  return (
    <IconLabel label={props.label} detail={props.detail}>
      <IconButton aria-label={props.label} onClick={props.onClick} sx={{ color: "text.secondary" }}>
        <HelpOutlineRounded sx={{ fontSize: CONTROLS.actionGlyph }} />
      </IconButton>
    </IconLabel>
  );
}

/** A manual's frame: the dialog, its tabs and the scrolling body. Without
 *  `tabs` the body stands alone (a manual with nothing to show yet). */
export function ManualDialog<Id extends string | number>(props: {
  title: string;
  onClose: () => void;
  tabs?: { id: Id; label: string }[];
  tab?: Id;
  onTab?: (id: Id) => void;
  children: ReactNode;
}) {
  const t = useT();
  const { tabs, tab, onTab } = props;
  return (
    <AppDialog
      open
      onClose={props.onClose}
      title={props.title}
      size="wide"
      tall={tabs != null}
      bodySx={{ display: "flex", flexDirection: "column" }}
      // Nothing to commit, so no filled button: Close is the way out.
      cancel={{ label: t("common.close") }}
    >
      {tabs == null || tab == null ? (
        props.children
      ) : (
        <Stack sx={FLEX_FILL}>
          <ViewTabs
            value={tab}
            onChange={(next) => onTab?.(next)}
            ariaLabel={props.title}
            tabs={tabs.map((x) => ({ value: x.id, label: x.label }))}
          />
          <Stack
            // A new tab starts at its top, not where the last one was left.
            key={tab}
            data-manual-body
            spacing={CONTROLS.gap.section}
            sx={{ flex: 1, minHeight: 0, overflowY: "auto", pt: CONTROLS.gap.toolbar }}
          >
            {props.children}
          </Stack>
        </Stack>
      )}
    </AppDialog>
  );
}

/** The "?" and the page manual it opens. `detail` is the page's own hover
 *  (its gestures), shown under the manual's name. */
export function ManualButton({ manual, detail }: { manual: PageManual; detail?: ReactNode }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const tab = manual.tabs[at] ?? manual.tabs[0];
  const sections = useMemo(() => sectionsOf(tab.groups), [tab]);
  return (
    <>
      <HelpButton label={t(manual.title)} detail={detail} onClick={() => setOpen(true)} />
      {open && (
        <ManualDialog
          title={t(manual.title)}
          onClose={() => setOpen(false)}
          tabs={manual.tabs.map((x, i) => ({ id: i, label: t(x.label) }))}
          tab={at}
          onTab={setAt}
        >
          {sections.map((x, i) => (
            <ManualSection key={`${at}:${i}`} shot={x.shot} groups={x.groups} />
          ))}
        </ManualDialog>
      )}
    </>
  );
}

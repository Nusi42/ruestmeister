// The parts every batch dialog shares — the equip walk (equipPlan.tsx) and the
// upgrade run (upgradeRun.tsx) — so a run reads the same wherever it walks.
//
//   RunStrip     the progress strip under the title: a bar, "7 of 25 done",
//                Now with what is being written, and a tally at the right
//                end. It never scrolls, so where the run is can be read
//                whatever the list below is showing.
//   useRunFollow the list follows what is being written until the user
//                scrolls; it then says whether that card is above or below
//                the view, and `show` brings it back and follows again.
//   RunNowPill   the pill that floats over the list's edge while the card in
//                flight is out of view. It overlays — it never pushes.
//   RunFooter    tools on the RESULT at the left (Tag, Save to team), the way
//                out and the phase's action at the right. A slot with nothing
//                in it closes up, so nothing is ever left floating in the
//                middle.
//
// THE LAYOUT RULE: nothing here may change size while a
// run goes. The strip has its height from the first paint (before a run it
// reads "0 of N" and Now "—"), every count is set in fixed-width digits, the
// Now line is one line that ellipses, and the pill floats.

import { useCallback, useEffect, useState, type ReactNode, type RefObject } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import LinearProgress from "@mui/material/LinearProgress";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { TruncatedText } from "./components";
import { useT } from "./i18n";
import { CONTROLS, TABULAR } from "./theme";

/**
 * The run's progress, fixed under the dialog's title.
 *
 * `now` is what is being written (faces, a piece) — null when nothing is in
 * flight, which reads "—" in the same space. `onShow` scrolls the list to it;
 * absent or with nothing in flight, the link is not drawn but its room is
 * kept. `tally` is the right end: what landed and failed, silver spent.
 */
export function RunStrip({
  done,
  total,
  now,
  onShow,
  tally,
  tone = "info",
  count,
}: {
  done: number;
  total: number;
  now: ReactNode | null;
  onShow?: () => void;
  tally?: ReactNode;
  /** The bar's colour: `success` once a run finished whole. */
  tone?: "info" | "success" | "warning";
  /** The count in other words than "7 of 25 done". */
  count?: string;
}) {
  const t = useT();
  const value = total > 0 ? Math.min(100, (done / total) * 100) : 0;
  return (
    <Box data-zone="run-strip" sx={{ height: CONTROLS.run.stripH, flex: "none" }}>
      <LinearProgress
        variant="determinate"
        value={value}
        color={tone}
        sx={{ height: CONTROLS.run.barH, borderRadius: CONTROLS.run.barH / 2 }}
      />
      <Stack
        direction="row"
        spacing={CONTROLS.gap.toolbar}
        sx={{ alignItems: "center", mt: CONTROLS.gap.wrap, minWidth: 0 }}
      >
        <Typography variant="hint" sx={{ ...TABULAR, flex: "none" }}>
          {count ?? t("run.doneCount", { done, total })}
        </Typography>
        <Typography variant="hint" sx={{ flex: "none" }}>
          {t("run.now")}
        </Typography>
        {/* Now takes the room the strip has, so a batch shows as many faces
            as fit (`FitFaceStrip whole`); Show stays put at its end. */}
        <Box
          sx={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", overflow: "hidden" }}
        >
          {now ?? <Typography variant="hint">{t("run.nowIdle")}</Typography>}
        </Box>
        <Box sx={{ flex: "none", visibility: now != null && onShow ? "visible" : "hidden" }}>
          <Button onClick={onShow} tabIndex={now != null ? 0 : -1}>
            {t("run.show")}
          </Button>
        </Box>
        <Box sx={{ ...TABULAR, flex: "none", display: "flex", alignItems: "center" }}>{tally}</Box>
      </Stack>
    </Box>
  );
}

/**
 * Where the card in flight sits against the scrolling `list`, and whether
 * the list still follows it.
 *
 * The list FOLLOWS `activeKey` (the value of `attr` on the card being
 * written) — each change scrolls it into view — until the user scrolls by
 * hand (`release`, for the list's wheel/pointer/key/touch handlers). From
 * then on `offscreen` says whether that card is above or below the view, and
 * `show` scrolls back to it and follows again. A key with no element (a
 * collapsed group, nothing in flight) reads as not offscreen.
 */
export function useRunFollow(
  listRef: RefObject<HTMLElement | null>,
  attr: string,
  activeKey: string | null,
) {
  const { following, release, resume } = useFollowState();
  const [offscreen, setOffscreen] = useState<"up" | "down" | null>(null);

  const find = useCallback(
    (key: string | null) =>
      key == null
        ? null
        : (listRef.current?.querySelector<HTMLElement>(`[${attr}="${key}"]`) ?? null),
    [listRef, attr],
  );

  const measure = useCallback(() => {
    const list = listRef.current;
    const el = find(activeKey);
    if (!list || !el) {
      setOffscreen(null);
      return;
    }
    const a = list.getBoundingClientRect();
    const b = el.getBoundingClientRect();
    setOffscreen(b.bottom < a.top ? "up" : b.top > a.bottom ? "down" : null);
  }, [listRef, find, activeKey]);

  useEffect(() => {
    if (following) find(activeKey)?.scrollIntoView({ block: "nearest" });
    // eslint-disable-next-line react-you-might-not-need-an-effect/no-derived-state -- measures the DOM after the scroll
    measure();
  }, [activeKey, following, find, measure]);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    list.addEventListener("scroll", measure, { passive: true });
    return () => list.removeEventListener("scroll", measure);
  }, [listRef, measure]);

  const show = useCallback(
    (key: string | null = activeKey) => {
      find(key)?.scrollIntoView({ block: "center" });
      resume();
    },
    [find, activeKey, resume],
  );
  return { following, offscreen, show, release };
}

/**
 * Whether a run's list still follows the card in flight: true until the
 * user scrolls by hand (`release`), true again on `resume`. The part of
 * `useRunFollow` a list that scrolls ITSELF needs — a virtualized grid finds
 * and scrolls its own rows, so the page search and scroll listener would be
 * dead work beside it.
 */
export function useFollowState() {
  const [following, setFollowing] = useState(true);
  const release = useCallback(() => setFollowing(false), []);
  const resume = useCallback(() => setFollowing(true), []);
  return { following, release, resume };
}

/**
 * The pill over the list's edge while the card in flight is out of view —
 * pointing up or down at it. It is ABSOLUTE inside the list's (relative)
 * wrapper, so it appears and goes without moving a thing.
 */
export function RunNowPill({
  dir,
  now,
  onShow,
}: {
  dir: "up" | "down" | null;
  now: ReactNode | null;
  onShow: () => void;
}) {
  const t = useT();
  if (dir == null || now == null) return null;
  return (
    <Button
      onClick={onShow}
      aria-label={t("run.showNowAria")}
      startIcon={<span aria-hidden>{dir === "up" ? "↑" : "↓"}</span>}
      sx={{
        position: "absolute",
        left: "50%",
        transform: "translateX(-50%)",
        ...(dir === "up" ? { top: CONTROLS.run.pillInset } : { bottom: CONTROLS.run.pillInset }),
        zIndex: CONTROLS.run.pillZ,
        borderRadius: CONTROLS.run.pillRadius,
        bgcolor: "background.paper",
        boxShadow: CONTROLS.run.pillShadow,
        maxWidth: CONTROLS.run.pillMaxW,
      }}
    >
      <Stack direction="row" spacing={CONTROLS.gap.wrap} sx={{ alignItems: "center", minWidth: 0 }}>
        <span>{t("run.now")}</span>
        {now}
      </Stack>
    </Button>
  );
}

/**
 * The footer every batch dialog wears: `tools` at the left edge, then the
 * way out and the phase's action at the right — whatever `children` holds,
 * so a slot the phase leaves empty simply is not there.
 *
 * THE NOTICE LINE above it: what a press can bring —
 * a run that stopped, and why — lands on ONE line that is always laid out
 * and hidden while empty, so it never grows the dialog or moves a verb. Cut
 * to one line, the whole text on hover.
 */
export function RunFooter({
  tools,
  notice,
  tone = "error",
  children,
}: {
  tools?: ReactNode;
  notice?: string | null;
  tone?: "error" | "warning";
  children: ReactNode;
}) {
  return (
    <Box sx={{ flex: "none" }}>
      <Box sx={{ display: "flex", visibility: notice ? "visible" : "hidden" }}>
        {/* A no-break space holds the line's height with no words in it. */}
        <TruncatedText
          variant="hint"
          sx={{ color: tone === "error" ? "error.main" : "warning.main" }}
          text={notice || "\u00a0"}
        />
      </Box>
      <Stack
        direction="row"
        spacing={CONTROLS.gap.toolbar}
        sx={{ alignItems: "center", minHeight: CONTROLS.run.footerH }}
      >
        {tools}
        <Box sx={{ flex: 1 }} />
        {children}
      </Stack>
    </Box>
  );
}

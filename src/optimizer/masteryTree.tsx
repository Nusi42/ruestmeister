// The game's three mastery trees — ONE drawing for every door:
// the Optimizer's mastery editor (clickable, a changed pick ringed in
// warning) and the champion row menu's "Masteries" (read-only:
// see a champion's whole page without opening the Optimizer), both
// a dialog, and the battle card's mastery icon, whose hover holds them.

import { useRef, type Ref } from "react";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import ContrastRounded from "@mui/icons-material/ContrastRounded";
import gameSurface from "../gameSurface";
import { IconLabel, ItemDetail, SectionTitle, useInPlate, AppDialog } from "../components";
import { masteryDetail, MasteryIcon } from "../champIdentity";
import { useT } from "../i18n";
import { nodeShots, shotCaption, ShotButton } from "../shotButton";
import { CONTROLS } from "../theme";
import {
  capstoneMasteriesOf,
  MASTERIES,
  MASTERY_TREES,
  masteryFillOf,
  masteryName,
  type MasteryInfo,
} from "./model";

/** One node of the mastery tree: icon-only, exactly like the game's own
 *  tree — the name and what it does float on hover (IconLabel idiom). Dimmed when not picked; a theorycraft change (pick added
 *  or removed vs the champion's real set) rings in warning. Without
 *  `onToggle` the node is read-only and shows no pointer. In a hover plate it
 *  is small and has no hover of its own (a plate holds none). */
function MasteryNode({
  m,
  picked,
  changed,
  onToggle,
}: {
  m: MasteryInfo;
  picked: boolean;
  changed: boolean;
  onToggle?: () => void;
}) {
  const t = useT();
  const inPlate = useInPlate();
  const icon = (
    <Box
      sx={{
        display: "flex",
        // The selected ring is the FOCUS-ring weight, not a hairline: at
        // 1px against the game's own busy icon art it disappeared.
        border: picked || changed ? CONTROLS.focusRing : CONTROLS.hairline,
        borderColor: changed ? "warning.main" : picked ? "primary.main" : "transparent",
        borderRadius: CONTROLS.badgeRadius,
        // Same footprint picked or not — a ring that changed width would
        // nudge its neighbours in the tree grid as you toggle.
        m: picked || changed ? 0 : `${CONTROLS.focusRing - CONTROLS.hairline}px`,
        boxShadow: picked && !changed ? 2 : 0,
      }}
    >
      <MasteryIcon mastery={m} size={inPlate ? CONTROLS.masteryInline : CONTROLS.masteryIcon} />
    </Box>
  );
  return (
    <Stack
      onClick={onToggle}
      sx={{
        gridColumn: m.column,
        gridRow: m.row,
        alignItems: "center",
        width: inPlate ? CONTROLS.masteryCellPlate : CONTROLS.masteryCell,
        cursor: onToggle ? "pointer" : "default",
        userSelect: "none",
        // A picked node must read as picked at a GLANCE across three trees
        // (opening the editor, the selection was hard
        // to see). The unpicked ones sink further back and the picked ones
        // keep full colour; hover lifts a node without ever making it look
        // picked — only the ring says that.
        opacity: picked ? 1 : CONTROLS.masteryUnpicked.opacity,
        filter: picked ? "none" : `grayscale(${CONTROLS.masteryUnpicked.grayscale})`,
        "&:hover": {
          opacity: picked ? 1 : CONTROLS.masteryUnpicked.hoverOpacity,
          filter: picked ? "none" : `grayscale(${CONTROLS.masteryUnpicked.hoverGrayscale})`,
        },
      }}
    >
      {inPlate ? (
        icon
      ) : (
        <IconLabel label={masteryName(m.id)} detail={masteryDetail(m, t)}>
          {icon}
        </IconLabel>
      )}
    </Stack>
  );
}

/** The three trees side by side. Small in a hover plate, icons alone. */
function MasteryTrees({
  ref,
  picked,
  real,
  onToggle,
}: {
  ref?: Ref<HTMLDivElement>;
  picked: readonly number[];
  real: readonly number[];
  onToggle?: (id: number) => void;
}) {
  const inPlate = useInPlate();
  const cell = inPlate ? CONTROLS.masteryCellPlate : CONTROLS.masteryCell;
  return (
    <Stack
      ref={ref}
      direction="row"
      spacing={CONTROLS.gap.section}
      sx={inPlate ? { pt: CONTROLS.gap.toolbar } : { p: CONTROLS.gap.section }}
    >
      {MASTERY_TREES.map((tree) => (
        <Stack key={tree} spacing={CONTROLS.gap.toolbar} sx={{ alignItems: "center" }}>
          <SectionTitle>{tree}</SectionTitle>
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: `repeat(4, ${cell}px)`,
              justifyItems: "center",
              rowGap: inPlate ? CONTROLS.gap.wrap : CONTROLS.gap.toolbar,
              columnGap: CONTROLS.gap.wrap,
            }}
          >
            {MASTERIES.filter((m) => (m.tree ?? "") === tree).map((m) => (
              <MasteryNode
                key={m.id}
                m={m}
                picked={picked.includes(m.id)}
                changed={picked.includes(m.id) !== real.includes(m.id)}
                onToggle={onToggle && (() => onToggle(m.id))}
              />
            ))}
          </Box>
        </Stack>
      ))}
    </Stack>
  );
}

/** ICON-ONLY, the ONE mastery mark of every row of identity icons (the
 *  Champions table, the Optimizer's card, the battle card): her top (capstone)
 *  mastery's icon when she chose one, a half circle while her trees are only
 *  partly learned, nothing otherwise. One hover for both: the top mastery's
 *  name and effect when she has one, her three trees (learned ringed, the rest
 *  dimmed) and how many she has learned. `topOnly`: no more than the top one
 *  is known of her (an opponent in PvP), so its icon and effect are the hover. */
export function MasteriesBadge({
  masteryIds,
  size = CONTROLS.masteryInline,
  topOnly = false,
}: {
  masteryIds: readonly number[];
  size?: number;
  topOnly?: boolean;
}) {
  const t = useT();
  const top = capstoneMasteriesOf(masteryIds)[0];
  if (!top && masteryFillOf(masteryIds) !== "partial") return null;
  if (top && topOnly)
    return (
      <IconLabel
        label={masteryName(top.id)}
        detail={
          <ItemDetail
            art={<MasteryIcon mastery={top} size={CONTROLS.masteryIcon} />}
            text={masteryDetail(top, t)}
          />
        }
      >
        <MasteryIcon mastery={top} size={size} />
      </IconLabel>
    );
  const name = top ? masteryName(top.id) : t("champTable.partialMasteries");
  return (
    <IconLabel
      wide
      label={name}
      detail={
        <>
          {top && masteryDetail(top, t)}
          <MasteryTrees picked={masteryIds} real={masteryIds} />
          <Typography variant="hint" sx={{ display: "block", color: "text.secondary" }}>
            {t("champTable.masteriesLearnedOf", {
              n: masteryIds.length,
              total: gameSurface.staticData.masteriesPerChampion,
            })}
          </Typography>
        </>
      }
    >
      {top ? (
        <MasteryIcon mastery={top} size={size} />
      ) : (
        <ContrastRounded
          role="img"
          aria-hidden={false}
          aria-label={name}
          sx={{ fontSize: size, color: "text.secondary", display: "block" }}
        />
      )}
    </IconLabel>
  );
}

/** The three trees, the game's own row/column layout and icons. `picked` is
 *  what is drawn as picked, `real` the champion's own set (a difference rings
 *  in warning); without `onToggle` the dialog only shows. */
export function MasteryTreeDialog({
  open,
  onClose,
  picked,
  real,
  onToggle,
  heading,
}: {
  open: boolean;
  onClose: () => void;
  /** Names the champion where the dialog opens away from her card. */
  heading?: string;
  picked: readonly number[];
  real: readonly number[];
  onToggle?: (id: number) => void;
}) {
  const t = useT();
  const treesRef = useRef<HTMLDivElement>(null);
  const part = t("scenario.masteries");
  return (
    <AppDialog
      open={open}
      onClose={onClose}
      size="picture"
      cancel={{ label: t("common.close") }}
      // The camera (`ShotButton`), the same one every other picture uses:
      // the three trees, with whose they are on the strip above.
      title={
        <Stack direction="row" spacing={CONTROLS.gap.toolbar} sx={{ alignItems: "center" }}>
          <Box sx={{ flex: 1 }}>{heading}</Box>
          <ShotButton
            label={t("mastery.shot")}
            pictures={() =>
              nodeShots(
                () => treesRef.current,
                CONTROLS.shotW.masteries,
                shotCaption(t, heading ?? part, part),
              )
            }
            stem={() => (heading ? `${heading} ${part}` : part)}
          />
        </Stack>
      }
    >
      <MasteryTrees ref={treesRef} picked={picked} real={real} onToggle={onToggle} />
    </AppDialog>
  );
}

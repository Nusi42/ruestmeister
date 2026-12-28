// The pieces every champion face uses for the app's card and menu
// — `FaceStrip`'s faces and every host's own portrait —
// apart from the provider (`champMenu.tsx`) so a host can use them without
// importing the pages the provider navigates to.
import { nameWithCopy, useCopyMarks } from "./copyMarks";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import FlagRounded from "@mui/icons-material/FlagRounded";
import {
  CardPaper,
  HoverCard,
  IconLabel,
  LEAD_HANG,
  LEAD_HANG_LOOK,
  LEAD_PLATE,
  rowMenuProps,
  SubmenuRow,
  useInPlate,
} from "./components";
import { useChampFaces, type FaceRef } from "./champFacesContext";
import { useFaceCard, type FaceSource } from "./faceCard";
import { CONTROLS } from "./theme";
import { useT } from "./i18n";
import { MenuIcon } from "./menuIcons";

/**
 * THE ONE HOVER OF A CHAMPION'S FACE: every
 * portrait the app draws is wrapped here and NAMES ITS SOURCE — whose
 * champion it is and where her numbers come from (`FaceSource`). The card is
 * resolved from that source alone (`useFaceCard`), so no host builds a card,
 * picks a fallback or writes words into one.
 *
 * `info` — words about this face where it stands (what pressing it does,
 * whose turn it is) — rides its own plate ABOVE the card, as do the source's
 * own words (`plate`) and the words of a row plate it sits in. A face inside
 * a hover plate never opens one of its own (`noCard: inPlate`). Her menu on
 * right-click for a face the account owns (case A; `menu={false}` where the
 * face sits in a thing whose own menu carries her as a submenu, case B).
 * `data-face` names the source on the DOM: the e2e sweep fails a portrait
 * that has none.
 */
export function ChampFace(props: {
  /** `id` names the account's copy; absent (or not ours) = her type only. */
  champ: FaceRef;
  /** Her name: the menu's title on the hover outline. */
  name: string;
  /** WHAT THIS FACE IS — required, no default. */
  source: FaceSource;
  menu?: boolean;
  info?: ReactNode;
  /** As `HoverCard`'s: how the face behaves as an item of a one-line row. */
  inRow?: ComponentProps<typeof HoverCard>["inRow"];
  /** As `HoverCard`'s: where the card opens ("right-start" for a card
   *  whose words arrive in parts and grow down). */
  placement?: ComponentProps<typeof HoverCard>["placement"];
  children: ReactElement;
}) {
  const inPlate = useInPlate();
  // Her copy's number, whichever name the host hands in.
  const name = nameWithCopy(props.name, props.champ, useCopyMarks());
  const source: FaceSource = inPlate ? { k: "noCard", why: "inPlate" } : props.source;
  const menu = useChampMenuProps(props.menu === false ? null : props.champ, name);
  const mark = {
    "data-face": source.k === "noCard" ? `noCard:${source.why}` : source.k,
  };
  // The anchor shrinks with its row like the child it wraps, on either path
  // (a chip in a one-line row ellipses its name rather than overflowing).
  const anchor = {
    display: "inline-flex",
    minWidth: 0,
    maxWidth: "100%",
    ...(props.inRow === "hold" && { flex: "none" }),
    ...(props.inRow === "yield" && { flexShrink: CONTROLS.plans.chip.yields }),
  } as const;
  if (source.k === "noCard")
    return (
      <Box {...mark} {...menu} sx={anchor}>
        {props.children}
      </Box>
    );
  return (
    <HoverCard
      content={<FaceBody source={source} typeId={props.champ.typeId} name={name} />}
      info={props.info}
      inRow={props.inRow}
      placement={props.placement}
      unframed
    >
      <Box {...mark} {...menu} sx={anchor}>
        {props.children}
      </Box>
    </HoverCard>
  );
}

/** The card a face's hover shows — mounted only while the hover is open, so
 *  a strip of faces resolves nothing until one is pointed at. The source's
 *  own words (`plate`) sit on a paper above the card. */
function FaceBody({ source, typeId, name }: { source: FaceSource; typeId: number; name: string }) {
  const { card, plate, level, kind } = useFaceCard(source, typeId, name);
  return (
    <Stack spacing={CONTROLS.gap.wrap} data-face-card={`${kind}:${level}`}>
      {plate != null && <CardPaper>{plate}</CardPaper>}
      {card != null && <CardPaper>{card}</CardPaper>}
    </Stack>
  );
}

/** Case A: what a face spreads so its right-click opens her champion menu.
 *  Empty for a face the account does not own. */
export function useChampMenuProps(champ: FaceRef | null, title: string) {
  const faces = useChampFaces();
  const owned = champ && faces ? faces.ownedOf(champ) : null;
  return owned && faces ? rowMenuProps(title, (at) => faces.openMenu(owned.id, at)) : {};
}

/**
 * Case B: a thing whose own menu is about a champion
 * it IS — a team's slot, a queue chip — ends its menu with this row, which
 * opens her champion menu beside it. Nothing renders outside the provider.
 */
export function ChampSubmenuRow(props: { heroId: number; onClose: () => void }) {
  const t = useT();
  const faces = useChampFaces();
  if (!faces) return null;
  return (
    <SubmenuRow icon={<MenuIcon of="champion" />} label={t("champMenu.heading")}>
      {(closeSub) =>
        faces.rows(props.heroId, () => {
          closeSub();
          props.onClose();
        })
      }
    </SubmenuRow>
  );
}

/**
 * THE LEADER'S FLAG — the mark the first fielded member of a team wears over
 * a corner of her face (the Teams page's tile, the Optimizer's team bar
 * chip). Overlaid, so it costs its host no room. `hover={false}` where the
 * face already has a hover of its own: a second plate over the same
 * portrait would be two hovers at once, so that host says the words on the
 * face's own plate instead.
 */
export function LeadFlag({
  corner = "top",
  side = "right",
  hang = false,
  hover = true,
}: {
  corner?: "top" | "bottom";
  side?: "left" | "right";
  /** Sit ON the host's edge (half outside) instead of inside its corner:
   *  for a host too small to give up a corner, like the team bar chip. */
  hang?: boolean;
  hover?: boolean;
}) {
  const t = useT();
  // Hung: centred on the host's corner, so half of it stands outside.
  const inset = hang ? -LEAD_HANG : CONTROLS.pad.tight / 2;
  const flag = (
    <Box
      // Inside a button (the team bar chip) a labelled image would join the
      // button's name, so without its own hover the flag is decoration and
      // the host's plate says "Leads the team" instead.
      {...(hover
        ? { role: "img", "aria-label": t("field.leads") }
        : { "aria-hidden": true, "data-lead-flag": "" })}
      sx={{
        position: "absolute",
        [corner]: (theme) => theme.spacing(inset),
        [side]: (theme) => theme.spacing(inset),
        zIndex: 1,
        display: "flex",
        color: "primary.main",
        // Hung, it needs no plate of its own: it sits on the page, and the
        // page colour behind it only hides the host's edge where it crosses.
        ...(hang ? LEAD_HANG_LOOK : LEAD_PLATE),
        ...(!hover && { pointerEvents: "none" }),
      }}
    >
      <FlagRounded sx={{ fontSize: CONTROLS.plans.leadMark }} />
    </Box>
  );
  return hover ? (
    <IconLabel bare label={t("field.leads")} detail={t("field.leadsTip")}>
      {flag}
    </IconLabel>
  ) : (
    flag
  );
}

// THE MARKS OF A LIVE ARENA DRAFT: a ban, a leader,
// whose step it was and why it went that way, each as one small symbol with
// its words on the hover. The draft record and the Teams page's Live Arena
// cards draw the same symbols, so "pick order" in a record points at the card
// it came from.
import type { ReactNode } from "react";
import Box from "@mui/material/Box";
import BlockRounded from "@mui/icons-material/BlockRounded";
import StarRounded from "@mui/icons-material/StarRounded";
import PersonRounded from "@mui/icons-material/PersonRounded";
import RuleRounded from "@mui/icons-material/RuleRounded";
import FormatListNumberedRounded from "@mui/icons-material/FormatListNumberedRounded";
import GroupsRounded from "@mui/icons-material/GroupsRounded";
import HourglassBottomRounded from "@mui/icons-material/HourglassBottomRounded";
import type { LiveStepBy } from "./api";
import { CONTROLS } from "./theme";
import { IconLabel } from "./components";
import { SIDE_COLOR, SwordsIcon } from "./glyphRegistry";
import { useT, type I18nKey } from "./i18n";

const STEP = {
  ban: { Icon: BlockRounded, color: "error.main", label: "book.stepBan" },
  lead: { Icon: StarRounded, color: "primary.main", label: "book.stepLead" },
} as const satisfies Record<string, { Icon: typeof BlockRounded; color: string; label: I18nKey }>;

/** Where a step of ours came from: a draft call, an order (pick, ban or
 *  leader; the step's own mark says which), the members, or the game. */
const SOURCE = {
  call: RuleRounded,
  order: FormatListNumberedRounded,
  roster: GroupsRounded,
  game: HourglassBottomRounded,
} as const satisfies Record<LiveStepBy["k"], typeof BlockRounded>;

/** A mark's words, for the hover and for whoever reads it aloud. */
function Named(props: { words: string; children: ReactNode }) {
  return (
    <IconLabel label={props.words}>
      <Box
        component="span"
        role="img"
        aria-label={props.words}
        sx={{ display: "inline-flex", alignItems: "center", gap: CONTROLS.gap.wrap }}
      >
        {props.children}
      </Box>
    </IconLabel>
  );
}

const size = { fontSize: CONTROLS.faceMark } as const;
const glyph = { fontSize: CONTROLS.actionGlyph } as const;

/** A ban or a leader: the mark under a face, and a draft step's own. */
export function StepMark(props: { kind: "ban" | "lead"; big?: boolean }) {
  const s = STEP[props.kind];
  return <s.Icon sx={{ ...(props.big ? glyph : size), color: s.color }} />;
}

/** A ban or a leader with its word on the hover. */
export function StepMarkLabeled(props: { kind: "ban" | "lead" }) {
  const t = useT();
  return (
    <Named words={t(STEP[props.kind].label)}>
      <StepMark kind={props.kind} big />
    </Named>
  );
}

/** Whose step: a person for you, crossed swords for them. */
export function SideMark(props: { ours: boolean }) {
  const t = useT();
  const Icon = props.ours ? PersonRounded : SwordsIcon;
  return (
    <Named words={t(props.ours ? "book.us" : "book.them")}>
      <Icon sx={{ ...glyph, color: props.ours ? SIDE_COLOR.ours : SIDE_COLOR.theirs }} />
    </Named>
  );
}

/** Why a step of ours went that way: the source's symbol and its number,
 *  the words on the hover. */
export function SourceMark(props: { by: LiveStepBy; words: string }) {
  const Icon = SOURCE[props.by.k];
  const n = props.by.k === "call" || props.by.k === "order" ? props.by.i + 1 : null;
  return (
    <Named words={props.words}>
      <Icon sx={{ ...glyph, color: "text.secondary" }} />
      {n != null && (
        <Box component="span" aria-hidden sx={{ typography: "hint", color: "text.secondary" }}>
          {n}
        </Box>
      )}
    </Named>
  );
}

/** A Teams card's heading with its source's symbol in front. */
export function SourceHeading(props: {
  source: "call" | "order" | "ban" | "lead";
  children: ReactNode;
}) {
  const icon =
    props.source === "ban" || props.source === "lead" ? (
      <StepMark kind={props.source} big />
    ) : (
      (() => {
        const S = SOURCE[props.source];
        return <S sx={{ ...glyph, color: "text.secondary" }} />;
      })()
    );
  return (
    <Box
      component="span"
      sx={{ display: "inline-flex", alignItems: "center", gap: CONTROLS.gap.toolbar }}
    >
      {icon}
      {/* Its own span: a manual's pin finds the words, not the icon too. */}
      <span>{props.children}</span>
    </Box>
  );
}

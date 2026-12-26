/**
 * The gear a farm run touched, as the Gear page's thumbs with its piece card
 * on hover (`docs/farm-spec.md`, "Gear handling while farming"): the pieces
 * of a line of What happened, and the overview in the Runs tab's Dropped card. A thumb wears what happened to its piece.
 */
import { useMemo } from "react";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { HeroRow, SfcPieceVerdict } from "../api";
import { grouped } from "../arenaStats";
import { CountBadge, Explainer, HoverCard, SetIcon } from "../components";
import { useT, type I18nKey } from "../i18n";
import {
  PieceCard,
  PieceThumb,
  pieceTip,
  type PieceLook,
  type SlotMark,
} from "../optimizer/gearDetail";
import { pieceIndex, setName, type AccountData, type UiPiece } from "../optimizer/model";
import { CONTROLS, TABULAR } from "../theme";
import { gearOverview, type GearLogItem } from "./gearLog";
import type { FarmLine, GearDid } from "./model";

/** What became of a piece: its word, and its thumb's mark. Kept as it
 *  dropped wears none. */
type Fate = GearDid | "kept";
const FATE: Record<Fate, { label: I18nKey; mark?: SlotMark }> = {
  dropped: { label: "farm.gearDropped" },
  kept: { label: "farm.gearKept" },
  // The frame keeps the piece's rarity; the badge alone says what happened.
  upgraded: { label: "farm.gearUpgraded", mark: { badge: "↑", tone: "info", frame: false } },
  sold: { label: "farm.gearSold", mark: { badge: "✕", tone: "bad", frame: false } },
};

/** The most thumbs a group of the overview draws, the newest; History's
 *  Show gear… opens them all. */
export const SHOWN = 60;

/** A piece's card: the whole piece and the sellfile's word on it. */
type CardOf = (id: number) => { piece: UiPiece; verdict?: SfcPieceVerdict } | undefined;

/** Where a thumb's card comes from: the run's gear log, which keeps a sold
 *  piece whole, else the account's gear now. Nothing is read. */
export function usePieceCards(
  items: readonly GearLogItem[] | null | undefined,
  data: AccountData,
): CardOf {
  return useMemo(() => {
    const logged = new Map(items?.map((i) => [i.piece.id, i]));
    const held = pieceIndex(data.pieces);
    return (id) => {
      const at = logged.get(id);
      if (!at) {
        const piece = held.get(id);
        return piece && { piece };
      }
      return {
        piece: at.piece,
        verdict: { id, keep: !at.sold, matched: true, ...(at.rule && { rule: at.rule }) },
      };
    };
  }, [items, data.pieces]);
}

/** One piece at thumb size, marked by what became of it; its card on hover.
 *  A piece with no card (a record whose gear log is gone) names itself. */
function GearThumb(props: {
  piece: PieceLook;
  fate: Fate;
  cardOf: CardOf;
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
}) {
  const t = useT();
  const { piece, fate } = props;
  const card = props.cardOf(piece.id);
  const thumb = <PieceThumb slot={piece.slot} piece={piece} mark={FATE[fate].mark} />;
  if (!card) return <Explainer tip={pieceTip(t, piece)}>{thumb}</Explainer>;
  return (
    <HoverCard
      placement="right"
      info={t(FATE[fate].label)}
      content={
        <Box data-testid="farm-piece-card">
          <PieceCard
            piece={card.piece}
            data={props.data}
            heroOf={props.heroOf}
            sfcVerdict={card.verdict}
            sfcNamesRule={card.verdict?.rule != null}
          />
        </Box>
      }
    >
      {thumb}
    </HoverCard>
  );
}

/** Thumbs in a row that wraps. The stars hang over the top of a thumb, so
 *  the row keeps room. */
export function GearThumbs(props: {
  pieces: readonly { piece: PieceLook; fate: Fate }[];
  cardOf: CardOf;
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
  testId: string;
}) {
  return (
    <Box
      data-testid={props.testId}
      sx={{
        display: "flex",
        flexWrap: "wrap",
        gap: CONTROLS.gap.wrap,
        pt: `${CONTROLS.gearMini.starPad}px`,
        minWidth: 0,
      }}
    >
      {props.pieces.map(({ piece, fate }) => (
        <GearThumb
          key={piece.id}
          piece={piece}
          fate={fate}
          cardOf={props.cardOf}
          data={props.data}
          heroOf={props.heroOf}
        />
      ))}
    </Box>
  );
}

const GROUPS = ["kept", "upgraded", "sold"] as const;

/** Every piece a run touched, grouped as kept, upgraded and sold, the
 *  newest first: the Runs tab, while the run plays and once it is
 *  over (`gearOverview`). */
export function GearOverview(props: {
  items: readonly GearLogItem[];
  lines: readonly FarmLine[];
  data: AccountData;
  heroOf: (typeId: number) => HeroRow | undefined;
  /** Said when the run has no new gear. */
  empty: string;
}) {
  const t = useT();
  const groups = useMemo(() => gearOverview(props.items, props.lines), [props.items, props.lines]);
  const cardOf = usePieceCards(props.items, props.data);
  if (!props.items.length) return <Typography variant="hint">{props.empty}</Typography>;
  return (
    <Stack spacing={CONTROLS.gap.toolbar} data-testid="farm-gear-overview">
      {GROUPS.map((g) => {
        const list = groups[g];
        if (!list.length) return null;
        return (
          <Stack key={g} spacing={0.5} data-testid={`farm-gear-${g}`}>
            <Stack direction="row" sx={{ gap: CONTROLS.gap.toolbar, alignItems: "baseline" }}>
              <Typography variant="label">{t(FATE[g].label)}</Typography>
              <Typography variant="hint" sx={TABULAR}>
                {grouped(list.length)}
              </Typography>
            </Stack>
            <GearThumbs
              pieces={list
                .slice(-SHOWN)
                .reverse()
                .map((i) => ({ piece: i.piece, fate: g }))}
              cardOf={cardOf}
              data={props.data}
              heroOf={props.heroOf}
              testId="farm-gear-thumbs"
            />
            {list.length > SHOWN && (
              // The rest by set: each set's icon and how many, on the badge's hover.
              <HoverCard
                content={
                  <RestBySet sets={list.slice(0, list.length - SHOWN).map((i) => i.piece.set)} />
                }
              >
                <Box component="span" sx={{ display: "inline-flex", alignSelf: "flex-start" }}>
                  <CountBadge label={t("farm.gearMore", { count: grouped(list.length - SHOWN) })} />
                </Box>
              </HoverCard>
            )}
          </Stack>
        );
      })}
    </Stack>
  );
}

/** The pieces past the thumbs, by set: each set's icon with its count, the
 *  most first — never a picture per piece of hundreds. */
function RestBySet(props: { sets: readonly number[] }) {
  const t = useT();
  const counts = new Map<number, number>();
  for (const s of props.sets) counts.set(s, (counts.get(s) ?? 0) + 1);
  return (
    <Stack
      direction="row"
      sx={{ flexWrap: "wrap", gap: CONTROLS.gap.toolbar, maxWidth: CONTROLS.tipWideW }}
    >
      {[...counts.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([set, n]) => (
          <SetIcon key={set} setKindId={set} label={setName(set, t)} count={n} />
        ))}
    </Stack>
  );
}

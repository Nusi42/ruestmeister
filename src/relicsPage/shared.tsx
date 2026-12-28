// What every tab of the Relics page shares: the account's relics as last
// read, the page's saved document (rules, plans, what a Grow run may use),
// the verdicts the rules give, who wears which relic, and one way to run a
// write and report it. Held by `RelicsPage`, read by the tabs through
// `useRelics`.
import { createContext, use, type ReactNode } from "react";
import Stack from "@mui/material/Stack";
import Box from "@mui/material/Box";
import ButtonBase from "@mui/material/ButtonBase";
import Typography from "@mui/material/Typography";
import PanToolRounded from "@mui/icons-material/PanToolRounded";
import RadioButtonUncheckedRounded from "@mui/icons-material/RadioButtonUncheckedRounded";
import SellRounded from "@mui/icons-material/SellRounded";
import CheckCircleRounded from "@mui/icons-material/CheckCircleRounded";
import type { OwnedRelic, RelicInventory, RelicStorageKind, RosterChamp, TickedNow } from "../api";
import { gameRichText, GemstoneIcon, RelicIcon, RelicLabel } from "../champIdentity";
import { stonesIn } from "../wornStones";
import { ItemIcon } from "../icons";
import {
  BackButton,
  Card,
  FLEX_FILL,
  ItemDetail,
  PHONE_GROWN,
  IconLabel,
  StatusMark,
  ValueRow,
} from "../components";
import {
  BASALT_RANK,
  listName,
  STONE_BY_ID,
  STONE_GROUPS,
  STONE_SHAPES,
  type StoneInfo,
} from "../relics";
import { MenuIcon } from "../menuIcons";
import {
  PLACE_KEYS,
  VERDICT_KEYS,
  type GemFilterCtx,
  type RelicFilterCtx,
} from "../filters/relicDims";
import { useT, type TranslateFn } from "../i18n";
import { relicInfo, type ChampLocation } from "../optimizer/model";
import type { GemVerdict, RelicPlan, RuleVerdict, Verdict } from "../relicPlan";
import { ChampFace } from "../champFaceParts";
import { ChampAvatar } from "../rosterPicker";
import { CONTROLS, RARITY_COLORS } from "../theme";

export type Wearer = { champ: RosterChamp; place: ChampLocation };

/** What a pick on the Relics and Gemstones tabs does in the game: nothing,
 *  shows the item in the game's relic storage, or ticks it for sale there
 *  (a second pick unticks it). One setting for both tabs. */
export type Follow = "off" | "show" | "tick";

export type RelicsState = {
  inv: RelicInventory;
  plan: RelicPlan;
  savePlan: (next: RelicPlan) => void;
  verdicts: ReadonlyMap<number, RuleVerdict<Verdict>>;
  /** What the rules alone give, every mark left out. */
  ruleVerdicts: ReadonlyMap<number, RuleVerdict<Verdict>>;
  gemVerdicts: ReadonlyMap<number, RuleVerdict<GemVerdict>>;
  wearers: ReadonlyMap<number, Wearer>;
  relicCtx: RelicFilterCtx;
  gemCtx: GemFilterCtx;
  /** Runs one write: busy while it runs, its outcome reported in the page's
   *  note line, the account read again after. */
  run: (work: () => Promise<string>) => Promise<void>;
  busy: boolean;
  /** Reads the account again (after a write made elsewhere). */
  refresh: () => void;
  selectedId: number | null;
  select: (id: number | null) => void;
  follow: Follow;
  setFollow: (f: Follow) => void;
  /** What the game's sell panel holds ticked; null before it was read. */
  ticked: TickedNow | null;
  /** Ticks (or unticks) `ids` in the game; the note says how many are ticked. */
  tick: (kind: RelicStorageKind, ids: number[], on: boolean) => Promise<void>;
  /** The game's side of a pick, as `follow` says. `noTick` is why the item
   *  cannot be ticked, when it cannot. */
  followPick: (kind: RelicStorageKind, id: number, noTick?: string) => void;
};

/** Whether the game holds item `id` of `kind` ticked for sale. */
export const isTicked = (now: TickedNow | null, kind: RelicStorageKind, id: number) =>
  now?.kind === kind && now.ids.includes(id);

/** The corner mark on a tile the game holds ticked for sale; its place is
 *  kept while it is not, so nothing moves. */
export function TickedMark({ on }: { on: boolean }) {
  const t = useT();
  return (
    <Box component="span" sx={{ display: "inline-flex", visibility: on ? "visible" : "hidden" }}>
      <StatusMark
        icon={<CheckCircleRounded />}
        color="primary"
        label={t("relics.tickedMark")}
        detail={t("relics.tickedMarkDetail")}
      />
    </Box>
  );
}

/** The one setting for what a pick does in the game: its own card at the
 *  top of the Relics and Gemstones rails, so it stands in the same place on
 *  both tabs. The card's title is the row's caption. */
export function FollowCard() {
  const t = useT();
  const { follow, setFollow } = useRelics();
  return (
    <Card title={t("relics.follow")}>
      <ValueRow<Follow>
        bare
        label={t("relics.follow")}
        value={follow}
        onChange={setFollow}
        options={[
          { value: "off", label: t("relics.followOff"), hover: t("relics.followOffDetail") },
          { value: "show", label: t("relics.followShow"), hover: t("relics.followShowDetail") },
          { value: "tick", label: t("relics.followTick"), hover: t("relics.followTickDetail") },
        ]}
      />
    </Card>
  );
}

export const RelicsContext = createContext<RelicsState | null>(null);

export function useRelics(): RelicsState {
  const s = use(RelicsContext);
  if (!s) throw new Error("useRelics needs the Relics page around it");
  return s;
}

export const nameOf = (r: OwnedRelic, t: TranslateFn) =>
  relicInfo(r.typeId)?.name ?? t("relics.unnamed");

/** A relic kind's rarity colour; none for a kind this app does not know. */
export const rarityColor = (typeId: number): string | undefined => {
  const rarity = relicInfo(typeId)?.rarity;
  return (rarity && RARITY_COLORS[rarity]) || undefined;
};

/** A relic named in a line: its art and its name in its rarity's colour,
 *  the way `StatName` names a stat. Inline: it sits in a sentence (`tNodes`). */
export function RelicName({ relic }: { relic: OwnedRelic }) {
  const t = useT();
  const info = relicInfo(relic.typeId);
  return (
    <Box
      component="span"
      sx={{
        display: "inline-flex",
        alignItems: "center",
        gap: CONTROLS.gap.wrap,
        verticalAlign: "middle",
        color: rarityColor(relic.typeId),
      }}
    >
      {info && <RelicIcon relic={info} size={CONTROLS.statusMark} />}
      {nameOf(relic, t)}
    </Box>
  );
}

/** A relic as its art alone, framed in its rarity's colour, its name on
 *  hover with the whole relic — where a row has no room for the name (what
 *  a step eats). */
export function RelicMark({ relic }: { relic: OwnedRelic }) {
  const t = useT();
  const { inv } = useRelics();
  const info = relicInfo(relic.typeId);
  if (!info) return null;
  return (
    <RelicLabel relic={info} level={relic.level} stones={stonesIn(inv, relic.id)}>
      <Box
        component="span"
        role="img"
        aria-label={nameOf(relic, t)}
        sx={{
          display: "inline-flex",
          border: CONTROLS.hairline,
          borderStyle: "solid",
          borderColor: rarityColor(relic.typeId) ?? "divider",
          borderRadius: CONTROLS.microRadius,
        }}
      >
        <RelicIcon relic={info} size={CONTROLS.statusMark} />
      </Box>
    </RelicLabel>
  );
}

const BASALT_ITEMS = [...BASALT_RANK.keys()];

/** Basalt of a rank: its art with the rank's numeral, as everywhere. */
export const BasaltIcon = ({ rank, size }: { rank: number; size: number }) => (
  <ItemIcon item={BASALT_ITEMS[rank - 1] ?? ""} size={size} />
);

/** The verdict's word, in the badge every relic wears. */
export const VERDICT_WORD = VERDICT_KEYS;

/** A tab's body beside its rail: the content fills, the rail keeps its width. */
export const RAIL_GRID_SX = {
  display: "grid",
  gridTemplateColumns: `1fr ${CONTROLS.runRail}px`,
  gap: CONTROLS.gap.section,
  ...FLEX_FILL,
  gridTemplateRows: "minmax(0, 1fr)",
} as const;

/** The page is too narrow for a rail beside
 *  its tab's body (`RelicsPage` measures it). */
export const RelicsNarrowContext = createContext(false);

/** A tab's body (`children[0]`) beside its rail (`children[1]`):
 *  the rail takes a share of the width between a floor
 *  and its old fixed width. A page too narrow for both (`RelicsNarrowContext`)
 *  shows ONE column the page scrolls: the rail above or below the body, or
 *  (`detail`) in the body's place while `follow` holds something — the
 *  list, then its detail, and back (`onClose`). */
export function RailGrid(props: {
  /** The rail in a narrow page: above the body, below it, or a sheet. */
  narrow?: "above" | "below" | "detail";
  follow?: unknown;
  onClose?: () => void;
  heading?: ReactNode;
  children: [ReactNode, ReactNode];
}) {
  const narrow = use(RelicsNarrowContext);

  if (!narrow)
    return (
      <Box
        sx={{
          ...RAIL_GRID_SX,
          gridTemplateColumns: `minmax(0, 1fr) clamp(${CONTROLS.layout.relicRailMin}px, ${CONTROLS.layout.relicRailShare}%, ${CONTROLS.runRail}px)`,
        }}
      >
        {props.children}
      </Box>
    );
  const where = props.narrow ?? "below";
  // The list, then its detail IN ITS PLACE, with the way back above it.
  if (where === "detail")
    return props.follow == null ? (
      props.children[0]
    ) : (
      <Stack spacing={CONTROLS.gap.section} sx={{ "&& > *": PHONE_GROWN }}>
        <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}>
          <BackButton onClick={() => props.onClose?.()} />
          <Typography variant="label">{props.heading}</Typography>
        </Stack>
        {props.children[1]}
      </Stack>
    );
  // One column the page scrolls: a column that scrolls beside the other
  // grows here, as the detail does above (`docs/ui-rules.md`, "One
  // vertical scrollbar in a stack").
  return (
    <Stack spacing={CONTROLS.gap.section} sx={{ "&& > *": PHONE_GROWN }}>
      {where === "above" && props.children[1]}
      {props.children[0]}
      {where === "below" && props.children[1]}
    </Stack>
  );
}

export type Note = { text: string; bad: boolean } | null;

/** An outcome line: bad in red, good in green, and laid out while empty
 *  (`idle` holds its height), so a result landing moves nothing. */
export function NoteLine({ note, idle }: { note: Note; idle: string }) {
  return note?.bad ? (
    <Typography variant="bad" role="status">
      {note.text}
    </Typography>
  ) : (
    <Typography variant="good" role="status" sx={{ visibility: note ? "visible" : "hidden" }}>
      {note?.text ?? idle}
    </Typography>
  );
}

/** The champion wearing a relic, as a portrait with her name on hover. */
export function WearerFace({ wearer, size }: { wearer: Wearer | undefined; size?: number }) {
  const t = useT();
  if (!wearer) return null;
  const place = t(PLACE_KEYS[wearer.place]);
  return (
    <ChampFace
      champ={{ id: wearer.champ.id, typeId: wearer.champ.typeId }}
      name={wearer.champ.name ?? ""}
      source={{ k: "copy", heroId: wearer.champ.id, plate: t("relics.wornBy", { place }) }}
    >
      <Box component="span" sx={{ display: "inline-flex" }}>
        <ChampAvatar champ={wearer.champ} size={size ?? CONTROLS.gearCard.avatar} copy />
      </Box>
    </ChampFace>
  );
}

const VERDICT_MARK = {
  keep: { icon: <MenuIcon of="markKeep" />, color: "success" },
  food: { icon: <MenuIcon of="markFood" />, color: "warning" },
  sell: { icon: <SellRounded />, color: "error" },
} as const;

/** A relic's or gemstone's verdict as a mark, its word in the hover; laid
 *  out always (hidden without one), so a judged card and an unjudged one are
 *  the same card. */
export function VerdictMark({
  verdict,
  byHand = false,
  onClick,
  clickHint,
}: {
  verdict: Verdict | GemVerdict | undefined;
  /** The relic's mark, set by hand, gave it. */
  byHand?: boolean;
  /** Makes the mark a button (shown even without a verdict, as an empty
   *  circle); `clickHint` says in its hover what a click does. */
  onClick?: () => void;
  clickHint?: string;
}) {
  const t = useT();
  const mark = VERDICT_MARK[verdict ?? "keep"];
  const detail = [byHand && t("relics.markedByHand"), clickHint].filter(Boolean).join(" ");
  const body = (
    <Box
      component="span"
      sx={{
        display: "inline-flex",
        position: "relative",
        visibility: verdict || onClick ? "visible" : "hidden",
      }}
    >
      {verdict || !onClick ? (
        <StatusMark
          icon={mark.icon}
          color={mark.color}
          label={t(VERDICT_WORD[verdict ?? "keep"])}
          detail={detail || undefined}
        />
      ) : (
        <StatusMark
          icon={<RadioButtonUncheckedRounded />}
          quiet
          label={t(VERDICT_WORD.none)}
          detail={detail || undefined}
        />
      )}
      {/* Marked by hand: a small hand over the mark's corner, laid over it
          so a card never moves for it. */}
      {byHand && (
        <PanToolRounded
          data-hand-mark=""
          sx={{
            position: "absolute",
            right: -CONTROLS.gap.wrap * 4,
            bottom: -CONTROLS.gap.wrap * 4,
            fontSize: CONTROLS.microFont,
            color: "text.secondary",
            pointerEvents: "none",
          }}
        />
      )}
    </Box>
  );
  if (!onClick) return body;
  // Inside a card that is itself a button: the press stays here.
  const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();
  return (
    <ButtonBase
      component="span"
      onClick={(e) => {
        stop(e);
        onClick();
      }}
      onMouseDown={stop}
      onKeyDown={stop}
      onKeyUp={stop}
      sx={{
        borderRadius: CONTROLS.microRadius,
        "& [role=img]": { cursor: "pointer" },
        "&:hover": { bgcolor: "action.hover" },
        "&:hover [role=img]": { opacity: 1 },
      }}
    >
      {body}
    </ButtonBase>
  );
}

/** The five gem slot shapes: drawn in a 24-unit box, and as the glyph that
 *  stands in for a gemstone sprite not synced yet. One table, by the game's
 *  shape key. */
const SHAPES: Record<string, { svg: ReactNode; glyph: string }> = {
  Circle: { svg: <circle cx="12" cy="12" r="8.5" />, glyph: "●" },
  Triangle: { svg: <polygon points="12,3.5 21,19.5 3,19.5" />, glyph: "▲" },
  Square: { svg: <rect x="4.5" y="4.5" width="15" height="15" rx="1" />, glyph: "■" },
  Diamond: { svg: <polygon points="12,2.5 21.5,12 12,21.5 2.5,12" />, glyph: "◆" },
  Pentagon: { svg: <polygon points="12,3 21,9.6 17.6,20 6.4,20 3,9.6" />, glyph: "⬟" },
};

/** The glyph for a gemstone of `shape`. */
export const shapeGlyph = (shape: string | null | undefined) => SHAPES[shape ?? ""]?.glyph ?? "◇";

/** An empty gem slot: its shape as an outline, so it shows which gemstones
 *  fit. An unknown shape draws as a circle. */
export function ShapeOutline({ shape, size }: { shape: string; size: number }) {
  return (
    <Box
      component="svg"
      viewBox="0 0 24 24"
      aria-hidden
      sx={{
        width: size,
        height: size,
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 2,
        strokeLinejoin: "round",
        color: "text.secondary",
      }}
    >
      {(SHAPES[shape] ?? SHAPES.Circle).svg}
    </Box>
  );
}

/** A gemstone on a hover plate, the way a relic's hover reads: what it is
 *  (rarity, shape, group), then the game's own words for what it does. */
export function stoneHover(kind: StoneInfo | undefined, shape: string): ReactNode {
  if (!kind) return shape;
  const identity = [kind.rarity, shape, kind.superGroup && listName(STONE_GROUPS, kind.superGroup)]
    .filter(Boolean)
    .join(" · ");
  return <ItemDetail facts={identity} text={kind.description && gameRichText(kind.description)} />;
}

/** A relic's gem slots: a filled one shows its gemstone, an empty one the
 *  shape that fits it. Each names itself on hover. */
export function GemSlots({ relic, size }: { relic: OwnedRelic; size: number }) {
  const t = useT();
  const { inv } = useRelics();
  return (
    <Box
      component="span"
      role="group"
      aria-label={t("relics.gemstoneSlots")}
      sx={{ display: "inline-flex", alignItems: "center", gap: CONTROLS.gap.wrap }}
    >
      {relic.sockets.map((socket, i) => {
        const shape = listName(STONE_SHAPES, socket.shape);
        const stone =
          socket.stoneId == null ? undefined : inv.stones.find((s) => s.id === socket.stoneId);
        const kind = stone ? STONE_BY_ID.get(stone.typeId) : undefined;
        const name =
          socket.stoneId == null ? t("relics.emptySlot") : kind?.name || t("relics.gemUnnamed");
        return (
          <IconLabel key={i} label={name} detail={stoneHover(kind, shape)}>
            <Box component="span" role="img" aria-label={name} sx={{ display: "inline-flex" }}>
              {stone ? (
                <GemstoneIcon
                  typeId={stone.typeId}
                  name={name}
                  size={size}
                  fallback={shapeGlyph(kind?.shape)}
                />
              ) : (
                <ShapeOutline shape={socket.shape} size={size} />
              )}
            </Box>
          </IconLabel>
        );
      })}
    </Box>
  );
}

export function Muted({ children }: { children: ReactNode }) {
  return <Typography variant="hint">{children}</Typography>;
}

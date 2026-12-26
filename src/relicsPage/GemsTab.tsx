// The Gemstones tab ("like we did for souls"): an
// accordion — the game's gemstone groups in the game's order, each gemstone
// kind folded inside — every gemstone a tile. A click picks one, as on the
// Relics tab, and does in the game what the rail card's "In the game" setting
// says (nothing, show it, or tick it); the rail also ticks what the gemstone
// rules sell in one go. A gemstone in a relic shows its relic and cannot be
// ticked, and one the rules keep is never ticked. Nothing is sold: the player
// clicks Sell in the game.
import { RARITY_ORDER } from "../heroKind";
import { useMemo, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonBase from "@mui/material/ButtonBase";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import type { OwnedStone } from "../api";
import { gameRichText, GemstoneIcon, RelicIcon } from "../champIdentity";
import {
  FLEX_FILL,
  Card,
  collectionSummary,
  Explainer,
  FilterBar,
  foldEvery,
  FoldAllButton,
  FoldBar,
  IconLabel,
  toggleFold,
  PANE_SX_CURSOR,
  useListKeys,
  SCROLL_END,
} from "../components";
import { useFilterSet } from "../filters/core";
import { useSavedFilters } from "../filters/presets";
import { GEM_CATALOG, GEM_DIMS, GEM_SECTIONS } from "../filters/relicDims";
import { useT } from "../i18n";
import { relicInfo } from "../optimizer/model";
import { manualMark } from "../pageManual";
import {
  listName,
  gameOrder,
  RELIC_STORAGE,
  STONE_BY_ID,
  STONE_GROUPS,
  stonePrices,
} from "../relics";
import { CONTROLS, RARITY_COLORS, TABULAR } from "../theme";
import { useRetainedState } from "../uiSession";
import { FollowCard, RailGrid, shapeGlyph, TickedMark, useRelics, VerdictMark } from "./shared";
import { Figure, Glyph } from "../glyphRegistry";

const G = CONTROLS.gearCard;

function GemTile(props: {
  stone: OwnedStone;
  picked: boolean;
  ticked: boolean;
  onClick: () => void;
  why: string | undefined;
}) {
  const t = useT();
  const {
    inv: { relics },
    gemVerdicts,
  } = useRelics();
  const kind = STONE_BY_ID.get(props.stone.typeId);
  const color = (kind?.rarity && RARITY_COLORS[kind.rarity]) || "divider";
  const holder = props.stone.equipped
    ? relics.find((r) => r.sockets.some((s) => s.stoneId === props.stone.id))
    : undefined;
  const holderInfo = holder ? relicInfo(holder.typeId) : undefined;
  return (
    <IconLabel label={kind?.name || t("relics.gemUnnamed")} detail={props.why}>
      <Box component="span" sx={{ display: "inline-flex" }}>
        <ButtonBase
          onClick={props.onClick}
          aria-pressed={props.picked}
          data-cursor={props.picked ? "true" : undefined}
          aria-label={kind?.name || t("relics.gemUnnamed")}
          sx={{
            position: "relative",
            width: G.iconBox,
            height: G.iconBox,
            borderRadius: G.radius,
            border: G.iconBorder,
            borderStyle: "solid",
            borderColor: props.picked ? "primary.main" : color,
            bgcolor: props.picked ? "action.selected" : undefined,
            opacity: props.stone.equipped ? CONTROLS.gearCard.sfcCompanionOpacity : undefined,
            color,
          }}
        >
          <GemstoneIcon
            typeId={props.stone.typeId}
            name={kind?.name || t("relics.gemUnnamed")}
            size={G.iconArt}
            fallback={shapeGlyph(kind?.shape)}
          />
          {holderInfo && (
            <Box
              sx={{
                position: "absolute",
                right: -G.badgeOut,
                bottom: -G.badgeOut,
                display: "inline-flex",
              }}
            >
              <RelicIcon relic={holderInfo} size={G.sourceBadge} />
            </Box>
          )}
          <Box sx={{ position: "absolute", left: 0, top: 0 }}>
            <VerdictMark
              verdict={gemVerdicts.get(props.stone.id)?.verdict === "keep" ? "keep" : undefined}
            />
          </Box>
          <Box sx={{ position: "absolute", right: 0, top: 0, display: "inline-flex" }}>
            <TickedMark on={props.ticked} />
          </Box>
        </ButtonBase>
      </Box>
    </IconLabel>
  );
}

/** The ids of the gemstones the game holds ticked (the page reads them). */
function useTickedGems(): ReadonlySet<number> {
  const { ticked } = useRelics();
  return useMemo(() => new Set(ticked?.kind === "stones" ? ticked.ids : []), [ticked]);
}

/** The gemstones as the accordion: the game's groups, each gemstone kind
 *  folded inside its group, a tile per gemstone. */
export function GemList(props: {
  stones: OwnedStone[];
  folded: ReadonlySet<string>;
  setFolded: (next: (prev: Set<string>) => Set<string>) => void;
}) {
  const t = useT();
  const { gemVerdicts, followPick } = useRelics();
  const { stones: shown, folded, setFolded } = props;
  const ticked = useTickedGems();
  // The picked gemstone, like the Relics tab's pick: its tile is ringed;
  // its kind's header already says what it does.
  const [pickedId, setPickedId] = useState<number | null>(null);

  // The game's gemstone groups in the game's order; inside one, each kind,
  // rarest first, then by name.
  const groups = useMemo(() => {
    const byKind = new Map<number, OwnedStone[]>();
    for (const s of shown) byKind.set(s.typeId, [...(byKind.get(s.typeId) ?? []), s]);
    const lines = [...byKind.entries()]
      .map(([typeId, stones]) => ({ typeId, kind: STONE_BY_ID.get(typeId), stones }))
      .sort(
        (a, b) =>
          RARITY_ORDER.indexOf(b.kind?.rarity ?? "") - RARITY_ORDER.indexOf(a.kind?.rarity ?? "") ||
          (a.kind?.name ?? "").localeCompare(b.kind?.name ?? ""),
      );
    const keys = [...new Set(lines.map((l) => l.kind?.superGroup ?? ""))].sort(
      (a, b) => gameOrder(STONE_GROUPS, a) - gameOrder(STONE_GROUPS, b),
    );
    return keys.map((key) => {
      const of = lines.filter((l) => (l.kind?.superGroup ?? "") === key);
      return {
        key,
        name: key ? listName(STONE_GROUPS, key) : t("relics.gemUnnamed"),
        count: of.reduce((n, l) => n + l.stones.length, 0),
        lines: of,
      };
    });
  }, [shown, t]);
  /** Folds one group, or — the "all of them" gesture — it and its siblings. */
  const toggle = (key: string, siblings: string[], all: boolean) =>
    setFolded((prev) => toggleFold(prev, key, siblings, all));
  const everyKey = groups.flatMap((g) => [`g:${g.key}`, ...g.lines.map((l) => `k:${l.typeId}`)]);

  /** Why a gemstone cannot be ticked now; undefined when it can. */
  const noTickWhy = (s: OwnedStone) =>
    s.equipped
      ? t("relics.gemInRelic")
      : gemVerdicts.get(s.id)?.verdict === "keep" && !ticked.has(s.id)
        ? t("relics.gemKept")
        : undefined;
  // The keys walk the tiles in sight: folded kinds are skipped.
  const inSight = groups.flatMap((g) =>
    folded.has(`g:${g.key}`)
      ? []
      : g.lines.flatMap((l) => (folded.has(`k:${l.typeId}`) ? [] : l.stones)),
  );
  const keys = useListKeys(
    inSight.map((s) => s.id),
    pickedId,
    (id) => {
      setPickedId(id);
      followPick("stones", id, noTickWhy(inSight.find((s) => s.id === id)!));
    },
  );
  return (
    <Stack {...keys} spacing={CONTROLS.gap.section} sx={PANE_SX_CURSOR}>
      {groups.length === 0 && <Typography variant="hint">{t("relics.noGems")}</Typography>}
      {groups.map((g) => {
        const groupKey = `g:${g.key}`;
        const groupOpen = !folded.has(groupKey);
        const kindKeys = g.lines.map((l) => `k:${l.typeId}`);
        return (
          <Stack key={g.key} spacing={CONTROLS.gap.wrap}>
            <FoldBar
              label={g.name}
              open={groupOpen}
              end={
                <FoldAllButton
                  allFolded={everyKey.every((k) => folded.has(k))}
                  onToggle={() => setFolded((prev) => foldEvery(prev, everyKey))}
                />
              }
              count={g.count}
              onToggle={(all) =>
                toggle(
                  groupKey,
                  groups.map((x) => `g:${x.key}`),
                  all,
                )
              }
            />
            {groupOpen && (
              <GemGrid>
                {g.lines.map((line, i) => {
                  const name = line.kind?.name || t("relics.gemUnnamed");
                  const kindOpen = !folded.has(kindKeys[i]);
                  return (
                    <Stack
                      key={line.typeId}
                      spacing={CONTROLS.gap.wrap}
                      sx={{ pb: CONTROLS.gap.section, minWidth: 0 }}
                    >
                      <FoldBar
                        depth={1}
                        label={name}
                        open={kindOpen}
                        icon={
                          <GemstoneIcon
                            typeId={line.typeId}
                            name={name}
                            size={CONTROLS.gearIcon.set}
                            fallback={shapeGlyph(line.kind?.shape)}
                          />
                        }
                        count={gemCount(
                          t("relics.gemLineCount", {
                            count: line.stones.length,
                            inRelic: line.stones.filter((s) => s.equipped).length,
                          }),
                          line.stones.length,
                          line.stones.filter((s) => s.equipped).length,
                        )}
                        onToggle={(all) => toggle(kindKeys[i], kindKeys, all)}
                        end={
                          <FoldAllButton
                            allFolded={kindKeys.every((k) => folded.has(k))}
                            onToggle={() => setFolded((prev) => foldEvery(prev, kindKeys))}
                          />
                        }
                      />
                      {kindOpen && (
                        <Stack
                          spacing={CONTROLS.gap.wrap}
                          sx={{ pl: CONTROLS.inspector.nestIndent }}
                        >
                          {line.kind?.description && (
                            <Typography variant="hint">
                              {gameRichText(line.kind.description)}
                            </Typography>
                          )}
                          <Stack
                            direction="row"
                            data-gem-line={line.typeId}
                            sx={{ flexWrap: "wrap", gap: CONTROLS.gap.toolbar }}
                          >
                            {line.stones.map((s) => {
                              return (
                                <GemTile
                                  key={s.id}
                                  stone={s}
                                  picked={s.id === pickedId}
                                  ticked={ticked.has(s.id)}
                                  why={noTickWhy(s)}
                                  onClick={() => {
                                    setPickedId(s.id === pickedId ? null : s.id);
                                    followPick("stones", s.id, noTickWhy(s));
                                  }}
                                />
                              );
                            })}
                          </Stack>
                        </Stack>
                      )}
                    </Stack>
                  );
                })}
              </GemGrid>
            )}
          </Stack>
        );
      })}
    </Stack>
  );
}

/** A group's kinds as cards in a grid. */
function GemGrid({ children }: { children: React.ReactNode }) {
  return (
    <Box
      sx={{
        display: "grid",
        gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${CONTROLS.layout.gemCardMin}px), 1fr))`,
        gap: CONTROLS.gap.section,
        alignItems: "start",
      }}
    >
      {children}
    </Box>
  );
}

/** What the game holds ticked, and the two presses that change it. */
export function TickedCard() {
  const t = useT();
  const { inv, gemVerdicts, busy, tick } = useRelics();
  const ticked = useTickedGems();
  const loose = inv.stones.filter((s) => !s.equipped);
  const toSell = loose.filter((s) => gemVerdicts.get(s.id)?.verdict === "sell");
  const sellValue = (stones: readonly OwnedStone[]) =>
    stones.reduce((sum, s) => sum + stonePrices(s.typeId).sell, 0);
  const tickedStones = inv.stones.filter((s) => ticked.has(s.id));
  return (
    <Card title={t("relics.tickedTitle")}>
      <Stack spacing={CONTROLS.gap.toolbar}>
        <Typography variant="heading" sx={TABULAR}>
          {t("relics.tickedCount", {
            count: tickedStones.length,
            value: sellValue(tickedStones),
          })}
        </Typography>
        <Typography variant="hint">{t("relics.tickedNote")}</Typography>
        <Stack direction="row" sx={{ flexWrap: "wrap", gap: CONTROLS.gap.toolbar }}>
          <Explainer
            wrap
            tip={t("relics.tickRulesDetail", {
              sell: t("relics.verdictSell"),
              keep: t("relics.verdictKeep"),
              value: sellValue(toSell),
            })}
          >
            <Button
              {...manualMark("manual.relics.tickSell")}
              disabled={toSell.length === 0 || busy}
              onClick={() =>
                void tick(
                  "stones",
                  toSell.map((s) => s.id),
                  true,
                )
              }
            >
              {t("relics.tickRules", { count: toSell.length })}
            </Button>
          </Explainer>
          <Button
            disabled={tickedStones.length === 0 || busy}
            onClick={() => void tick("stones", [...ticked], false)}
          >
            {t("relics.untickAll")}
          </Button>
        </Stack>
      </Stack>
    </Card>
  );
}

export function GemsTab() {
  const t = useT();
  const { inv, gemCtx } = useRelics();
  const filter = useFilterSet("gemstones", GEM_DIMS, GEM_SECTIONS, gemCtx, inv.stones);
  const saved = useSavedFilters(GEM_CATALOG, filter);
  const shown = useMemo(() => inv.stones.filter(filter.predicate), [inv.stones, filter.predicate]);
  // What the user folded away, kept while the page is left and come back to.
  const [folded, setFolded] = useRetainedState<Set<string>>("gemstones:folded", () => new Set());
  const loose = inv.stones.filter((s) => !s.equipped);
  const rarities = RARITY_ORDER.filter((r) =>
    inv.stones.some((s) => STONE_BY_ID.get(s.typeId)?.rarity === r),
  );

  return (
    <RailGrid narrow="below">
      <Stack spacing={CONTROLS.gap.section} sx={{ minWidth: 0, minHeight: 0 }}>
        <FilterBar
          chips={filter.chips}
          summary={collectionSummary({
            shown: shown.length,
            total: inv.stones.length,
            noun: "noun.gemstones",
            t,
          })}
          onClearAll={filter.clearAll}
          saved={saved}
        >
          {filter.renderPanel()}
        </FilterBar>
        <Stack
          spacing={CONTROLS.gap.section}
          sx={{ overflow: "auto", ...SCROLL_END, ...FLEX_FILL }}
        >
          <GemList stones={shown} folded={folded} setFolded={setFolded} />
        </Stack>
      </Stack>
      <Stack spacing={CONTROLS.gap.section} sx={{ overflow: "auto", ...SCROLL_END }}>
        <FollowCard />
        <TickedCard />
        <Card title={t("relics.byRarity")}>
          {/* As wide as its figures, packed beside the rarity —
              the card's room left over stays at the row's end. */}
          <Box
            component="table"
            sx={{
              borderCollapse: "collapse",
              width: "auto",
              alignSelf: "flex-start",
              "& th, & td": { px: CONTROLS.gap.toolbar, whiteSpace: "nowrap" },
              ...TABULAR,
            }}
          >
            <thead>
              <tr>
                <Typography component="th" variant="label" sx={{ textAlign: "left" }}>
                  {t("filter.rarity")}
                </Typography>
                <Typography component="th" variant="label">
                  {t("relics.held")}
                </Typography>
                <Typography component="th" variant="label">
                  {t("relics.loose")}
                </Typography>
                <Typography component="th" variant="label">
                  {t("relics.sellsFor")}
                </Typography>
              </tr>
            </thead>
            <tbody>
              {rarities.map((r) => {
                const of = inv.stones.filter((s) => STONE_BY_ID.get(s.typeId)?.rarity === r);
                const one = of[0];
                return (
                  <tr key={r}>
                    <Typography component="td" variant="body" sx={{ color: RARITY_COLORS[r] }}>
                      {r}
                    </Typography>
                    <Typography component="td" variant="body" sx={{ textAlign: "right" }}>
                      {of.length}
                    </Typography>
                    <Typography component="td" variant="body" sx={{ textAlign: "right" }}>
                      {of.filter((s) => !s.equipped).length}
                    </Typography>
                    <Typography component="td" variant="body" sx={{ textAlign: "right" }}>
                      {one ? stonePrices(one.typeId).sell : 0}
                    </Typography>
                  </tr>
                );
              })}
            </tbody>
          </Box>
          <Typography variant="hint">
            {t("relics.gemStorage", { used: loose.length, cap: RELIC_STORAGE.stones })}
          </Typography>
        </Card>
      </Stack>
    </RailGrid>
  );
}

/** A kind's count on its fold bar: how many, then how many sit in a relic
 *  as the relic glyph and its count. `words` ("3 owned · 1 in a relic") is
 *  the hover and the spoken name. */
function gemCount(words: string, owned: number, inRelic: number) {
  return (
    <Box
      component="span"
      sx={{ display: "inline-flex", alignItems: "center", gap: CONTROLS.gap.toolbar }}
    >
      <Figure text={String(owned)} words={words} />
      {inRelic > 0 && <Glyph of="inRelic" value={inRelic} words={words} />}
    </Box>
  );
}

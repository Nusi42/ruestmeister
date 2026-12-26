// Index — every champion of the game, as the Champions page lists the
// account's: the same table, filters and views, on the
// corpus instead of the vault. Each champion stands at level 60 with 6 stars,
// fully ascended and without gear — the one form a player compares, and the
// same for everyone, so a column sorts kinds rather than accounts.
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import { useCallback, useEffect, useMemo } from "react";
import { api, type HeroBaseStats, type HeroRow, type RosterChamp, type SoulRow } from "../api";
import { useHeroAuras, useHeroEffects } from "../champIdentity";
import { useChampFaces } from "../champFacesContext";
import { FILL_HEIGHT, FLEX_FILL, PageLoading, useElementWidth } from "../components";
import type { FaceSource } from "../faceCard";
import { ascensionOf } from "../heroKind";
import { useT } from "../i18n";
import { ModelPanel } from "../model3d/modelDialog";
import { CATALOGUE_TABLE_WIDTH } from "../optimizer/champRows";
import { ChampTable } from "../optimizer/champTable";
import {
  defaultTags,
  EMPTY_CHAMP,
  heroSheetAt,
  rosterRows,
  type AccountData,
  type UiChampion,
} from "../optimizer/model";
import { useAccount } from "../optimizer/useAccount";
import gameSurface from "../gameSurface";
import { indexOrder } from "../rosterPicker";
import { copiesByKind, soulKinds } from "../souls";
import { useApp } from "../state";
import { CONTROLS } from "../theme";
import { subjectOfEpochKey, useKeyedResult, useSessionState } from "../uiSession";

/** The form every row stands in: the most an account can raise her to. */
const LEVEL: number = gameSurface.staticData.heroType.maxLevel;
const GRADE: number = gameSurface.staticData.heroType.maxGrade;

/** The kinds an account can own, each by her base type id → her most
 *  ascended one (`HeroRow.collectible`, `topTypeId`). */
function topTypes(heroes: ReadonlyMap<number, HeroRow>): Map<number, number> {
  return new Map([...heroes.values()].filter((h) => h.collectible).map((h) => [h.id, h.topTypeId]));
}

/** One kind as a row: keyed by her base type id, standing in her top form. */
function indexChamp(base: number, typeId: number, stats: HeroBaseStats | null | undefined) {
  const sheet = stats ? heroSheetAt(stats, LEVEL, GRADE) : null;
  return {
    ...EMPTY_CHAMP,
    id: base,
    typeId,
    level: LEVEL,
    grade: GRADE,
    ascension: ascensionOf(typeId),
    base: sheet,
    totalBonus: sheet ? sheet.map(() => 0) : null,
  } satisfies UiChampion;
}

export default function IndexPage() {
  const t = useT();
  const { data, pending, heroes, heroOf } = useAccount();
  const faces = useChampFaces();
  const top = useMemo(() => (heroes ? topTypes(heroes) : null), [heroes]);
  const topIds = useMemo(() => [...(top?.values() ?? [])], [top]);
  const sheets = useHeroAuras(topIds);
  const effects = useHeroEffects(topIds);
  const account = useMemo<AccountData | null>(() => {
    if (!data || !top) return null;
    const champions = [...top].map(([base, typeId]) =>
      indexChamp(base, typeId, sheets.get(typeId)),
    );
    return { ...data, champions, pieces: [], tags: defaultTags() };
    // `sheets` is a fresh Map each render; its size is what changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, top, sheets.size]);
  // The souls the last sync read, re-read after every sync; joined to the
  // account's copies by kind for the Souls view.
  const { syncEpoch } = useApp();
  const accountId = data?.accountId ?? "";
  const soulsKey = `${accountId}|${syncEpoch}`;
  const [soulsFor, setSouls] = useKeyedResult<SoulRow[]>({ subjectOf: subjectOfEpochKey });
  useEffect(() => {
    if (!accountId) return;
    let alive = true;
    void api
      .storedSouls(accountId)
      // Unread souls are no souls: the tile stays away.
      .catch(() => [])
      .then((rows) => alive && setSouls(soulsKey, rows));
    return () => {
      alive = false;
    };
  }, [soulsKey, accountId, setSouls]);
  const soulRows = soulsFor(soulsKey);
  // The account's copies by kind: the Souls view's lines and the Copies filter.
  const copies = useMemo(
    () => copiesByKind(rosterRows(data?.champions ?? [], heroOf)),
    [data, heroOf],
  );
  const copiesOfKind = useMemo(
    () => new Map([...copies].map(([kind, list]) => [kind, list.length])),
    [copies],
  );
  const souls = useMemo(
    () => (soulRows ? soulKinds(soulRows, copies) : undefined),
    [soulRows, copies],
  );
  // The kinds she has a copy of: the keys of the same grouping.
  const ownedKinds = useMemo(() => new Set(copies.keys()), [copies]);
  // A row is a kind, never a copy: her face shows who she is.
  const sourceOf = useCallback(
    (row: RosterChamp): FaceSource => ({ k: "kind", typeId: row.typeId }),
    [],
  );
  // The champion last clicked stands in the room the widest list leaves: the
  // table's every column comes first, and a narrower window has no panel.
  const [body, width] = useElementWidth();
  const [shown, show] = useSessionState<RosterChamp | null>("index:shown", () => null);
  const spare = width - CATALOGUE_TABLE_WIDTH - CONTROLS.modelPanel.beside;
  // Aura and effect columns decide the layout: wait for the sheets (one cached
  // corpus call) rather than paint without them and re-lay.
  const sheetsIn = sheets.size >= new Set(topIds).size && effects.size >= new Set(topIds).size;
  if (!account || !sheetsIn) {
    return pending || account || (data && !top) ? (
      <PageLoading label={t("champTable.loadingRoster")} />
    ) : (
      <Alert severity="info">{t("champTable.syncFirst")}</Alert>
    );
  }
  return (
    <Stack ref={body} direction="row" spacing={CONTROLS.gap.section} sx={FILL_HEIGHT}>
      {/* No wider than the window: the table scrolls sideways in its pane. */}
      <Stack sx={{ ...FLEX_FILL, minWidth: 0 }}>
        <ChampTable
          variant="page"
          surface="champions"
          catalogue
          ownedKinds={ownedKinds}
          souls={souls}
          copiesOfKind={copiesOfKind}
          inGameOrder={indexOrder}
          sourceOf={sourceOf}
          data={account}
          heroOf={heroOf}
          selectedId={null}
          onSaveTags={() => {}}
          mode="pick"
          onActOnRow={show}
          onPick={(c) => faces?.viewKit(c.typeId)}
        />
      </Stack>
      {/* No empty panel — it opens with the first pick. */}
      {spare >= CONTROLS.modelPanel.minW && shown != null && (
        <Box sx={{ width: Math.min(spare, CONTROLS.modelPanel.maxW), flexShrink: 0 }}>
          <ModelPanel champ={shown} nameOf={(c) => heroOf(c.typeId)?.name ?? t("model.title")} />
        </Box>
      )}
    </Stack>
  );
}

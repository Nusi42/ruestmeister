/**
 * The Champions and Index pages' lists as their manuals show them
 * (`pageManual.tsx`): the real list (`ChampTable`'s `example`) over a
 * made-up handful of the game's champions.
 */
import Box from "@mui/material/Box";
import MenuList from "@mui/material/MenuList";
import Stack from "@mui/material/Stack";
import { useEffect, useState } from "react";
import type { HeroRow } from "../api";
import { Card, MenuRow } from "../components";
import gameSurface from "../gameSurface";
import { baseTypeId, rowOfKind } from "../heroKind";
import { useT } from "../i18n";
import { MenuIcon } from "../menuIcons";
import { ChampTable } from "../optimizer/champTable";
import {
  defaultTags,
  defaultTeams,
  EMPTY_CHAMP,
  rosterRows,
  type UiChampion,
} from "../optimizer/model";
import { heroCorpus } from "../optimizer/useAccount";
import type { ManualShot } from "../pageManual";
import { ModelControls } from "../model3d/modelDialog";
import { indexOrder } from "../rosterPicker";
import { copiesByKind, soulKinds } from "../souls";
import { CONTROLS } from "../theme";
import { exampleAccount, noop } from "./example";

const LEVEL: number = gameSurface.staticData.heroType.maxLevel;
const GRADE: number = gameSurface.staticData.heroType.maxGrade;
/** Made-up stats: a champion with none has no table or card to switch to. */
const SHEET = [18000, 1100, 1200, 105, 40, 20, 15, 50];

/** Champions of the game by base type id, each with a portrait. The first
 *  is a Mythical one, so the Alt forms button is there. */
const KINDS = [8220, 3560, 4420, 4750, 4630, 3670, 960, 6510, 1510, 40];

const champ = (id: number, base: number): UiChampion => ({
  ...EMPTY_CHAMP,
  id,
  typeId: base + GRADE,
  level: LEVEL,
  grade: GRADE,
  ascension: GRADE,
  base: SHEET,
  totalBonus: SHEET.map(() => 0),
  alt: base === KINDS[0] ? { base: SHEET, totalBonus: null, artifactsBonus: null } : null,
});

/** The example roster's ids are 1, 2, 3, …; the Index's are the kinds. */
const ROSTER = KINDS.map((base, i) => champ(i + 1, base));
const INDEX = KINDS.map((base) => ({ ...champ(base, base), alt: null }));

const account = (champions: UiChampion[]) =>
  exampleAccount({
    accountId: "manual",
    pieces: [],
    champions,
    tags: defaultTags(),
    teams: defaultTeams(),
  });
const ROSTER_ACCOUNT = account(ROSTER);
const INDEX_ACCOUNT = account(INDEX);

/** The game's champions, for the examples' names and colours. */
export function useHeroRows(): (typeId: number) => HeroRow | undefined {
  const [heroes, setHeroes] = useState<Map<number, HeroRow> | null>(null);
  useEffect(() => {
    let alive = true;
    heroCorpus()
      .then((map) => alive && setHeroes(map))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return (typeId) => rowOfKind(heroes, typeId);
}

// ---------------------------------------------------------------------------
// Champions
// ---------------------------------------------------------------------------

const PICKED = [2, 3, 5];
const LIST_VIEW = { key: "champions", view: "grid" } as const;
const MENU_VIEW = { key: "championsMenu", view: "grid", part: { row: PICKED[0] } } as const;
const QUEUE = { add: noop, refusalFor: () => undefined };

function Roster({ example }: { example: typeof LIST_VIEW | typeof MENU_VIEW }) {
  const heroOf = useHeroRows();
  return (
    <ChampTable
      variant="page"
      surface="champions"
      example={example}
      data={ROSTER_ACCOUNT}
      heroOf={heroOf}
      selectedId={null}
      initialSelection={PICKED}
      onSaveTags={noop}
      onSaveTeams={noop}
      onClearSettings={noop}
      onCueReserving={QUEUE}
      equipSpares
      onlyPickedRow
      onPick={noop}
    />
  );
}

/** A page's list fills the window; its picture is this tall. */
const LIST_H = 345;
const LIST_W = CONTROLS.cardGrid.sheetMaxW;

export const LIST_SHOT: ManualShot = {
  width: LIST_W,
  Shot: () => (
    <Box sx={{ height: LIST_H, display: "flex" }}>
      <Roster example={LIST_VIEW} />
    </Box>
  ),
};

function Menu() {
  const t = useT();
  return (
    <Card plain title={t("champMenu.heading")}>
      <Roster example={MENU_VIEW} />
    </Card>
  );
}

export const MENU_SHOT: ManualShot = { width: CONTROLS.runRail, Shot: Menu };

/** The lock's row and the Food mark's submenu, as the menu draws them. */
function Marks() {
  const t = useT();
  return (
    <Stack spacing={CONTROLS.gap.section}>
      <Card plain title={t("champMenu.heading")}>
        <MenuList>
          <MenuRow
            icon={<MenuIcon of="lockInGame" />}
            label={t("champMenu.lock")}
            detail={t("champMenu.lockDetail")}
          />
        </MenuList>
      </Card>
      <Card plain title={t("farm.markMenu")}>
        <MenuList>
          <MenuRow
            icon={<MenuIcon of="markFood" />}
            label={t("farm.markFood")}
            detail={t("farm.markFoodDetail", {
              team: t("farm.never.inTeam"),
              guardian: t("farm.never.guardian"),
              gear: t("farm.never.gear"),
            })}
          />
          <MenuRow
            icon={<MenuIcon of="markKeep" />}
            label={t("farm.markKeep")}
            detail={t("farm.markKeepDetail")}
          />
          <MenuRow icon={<MenuIcon of="markRules" />} label={t("farm.markRules")} selected />
        </MenuList>
      </Card>
    </Stack>
  );
}

export const MARKS_SHOT: ManualShot = { width: CONTROLS.runRail, Shot: Marks };

// ---------------------------------------------------------------------------
// Index
// ---------------------------------------------------------------------------

/** Who the example account has a copy of, by base type id. */
const OWNED = [champ(1, 3560), champ(2, 3560), champ(3, 4420), champ(4, 1510)];
const OWNED_KINDS = new Set(OWNED.map((c) => baseTypeId(c.typeId)));
const COPIES = new Map([...OWNED_KINDS].map((kind) => [kind, kind === 3560 ? 2 : 1]));

const soul = (id: number, baseTypeId: number, grade: number, count: number) => ({
  id,
  baseTypeId,
  grade,
  count,
  rarity: 0,
});
const SOULS = [
  soul(1, 3560, 6, 1),
  soul(2, 3560, 4, 2),
  soul(3, 4420, 5, 1),
  soul(4, 4750, 3, 1),
  soul(5, 1510, 2, 3),
];
const SOUL_TICKS: ReadonlyMap<number, number> = new Map([[2, 1]]);
const NO_SOULS = new Map();

const INDEX_VIEW = { key: "index", view: "grid" } as const;
const INDEX_FILTERS = { key: "index", view: "grid", part: "filters" } as const;
const SOULS_VIEW = { key: "souls", view: "grid", soulTicks: SOUL_TICKS } as const;
const SOULS_FILTERS = { ...SOULS_VIEW, part: "filters" } as const;

function Index(props: {
  example: typeof INDEX_VIEW | typeof INDEX_FILTERS | typeof SOULS_VIEW | typeof SOULS_FILTERS;
}) {
  const heroOf = useHeroRows();
  const souls = soulKinds(SOULS, copiesByKind(rosterRows(OWNED, heroOf)));
  return (
    <ChampTable
      variant="page"
      surface="champions"
      example={props.example}
      catalogue
      ownedKinds={OWNED_KINDS}
      copiesOfKind={COPIES}
      souls={props.example.key === "souls" ? souls : NO_SOULS}
      inGameOrder={indexOrder}
      data={INDEX_ACCOUNT}
      heroOf={heroOf}
      selectedId={null}
      onSaveTags={noop}
      onPick={noop}
    />
  );
}

const listOf = (example: typeof INDEX_VIEW | typeof SOULS_VIEW, height: number): ManualShot => ({
  width: LIST_W,
  Shot: () => (
    <Box sx={{ height, display: "flex" }}>
      <Index example={example} />
    </Box>
  ),
});
/** The filter panel's first rows: `height` cuts it below a section. */
const filtersOf = (
  example: typeof INDEX_FILTERS | typeof SOULS_FILTERS,
  height: number,
): ManualShot => ({
  width: CONTROLS.slots.filterPanel,
  Shot: () => (
    <Box sx={{ height, overflow: "hidden" }}>
      <Index example={example} />
    </Box>
  ),
});

export const INDEX_SHOT = listOf(INDEX_VIEW, LIST_H);
/** The menu's row and the window's controls, for a champion with two forms. */
function Model() {
  const t = useT();
  return (
    <Stack spacing={CONTROLS.gap.section}>
      <Card plain title={t("champMenu.heading")}>
        <MenuList>
          <MenuRow icon={<MenuIcon of="model" />} label={t("model.title")} />
        </MenuList>
      </Card>
      <Card plain title={t("model.title")}>
        <ModelControls
          scenery
          onScenery={noop}
          noScene={null}
          moving
          onMoving={noop}
          onMix={noop}
          onReset={noop}
          form="0"
          onForm={noop}
        />
      </Card>
    </Stack>
  );
}
export const MODEL_SHOT: ManualShot = { width: CONTROLS.runRail, Shot: Model };
export const INDEX_FILTERS_SHOT = filtersOf(INDEX_FILTERS, 375);
export const SOULS_SHOT = listOf(SOULS_VIEW, 430);
export const SOULS_FILTERS_SHOT = filtersOf(SOULS_FILTERS, 96);

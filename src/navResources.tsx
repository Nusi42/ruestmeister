// THE RAIL'S RESOURCES: the few figures a player
// checks on every page — energy, silver, gems, the arenas' tokens, the keys
// each place spends — under the pages in the nav rail, so no page needs a
// card of its own for them. WHICH ones, in which groups and order, is the
// SSOT's `railResources`; the name and picture are the game's own
// (resource-icons.json). Figures are written the battle screens' short way.
//
// A figure the player never wants is hidden from its own menu (right-click);
// the panel's menu lists every figure and shows a hidden one again. The
// hidden list is a setting (`nav.hidden_resources`),
// so an agent reaches it through settings.set like every other one.

import { useMemo, useState } from "react";
import Box from "@mui/material/Box";
import Divider from "@mui/material/Divider";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import {
  IconLabel,
  MenuRow,
  RowMenu,
  fmtResourceValue,
  resourceLabel,
  rowMenuProps,
  type MenuAt,
} from "./components";
import gameSurface from "./gameSurface";
import { useT } from "./i18n";
import { ItemIcon } from "./icons";
import { useFillingCap } from "./fillingCaps";
import { RESOURCE_ICONS } from "./resourceIcons";
import { resolveRef, type ResourceRef } from "./resourceRefs";
import { useApp } from "./state";
import { CONTROLS, NO_VALUE, TABULAR } from "./theme";
import { MenuIcon } from "./menuIcons";

type RailGroupDef = { id: string; items: ResourceRef[] };

/** One figure the rail shows: the resource ids it adds up, and the one whose
 *  name and picture stand for them. */
export type RailResource = {
  key: string;
  ids: (held: Record<string, number>) => string[];
  face: string;
  name: string;
};

/** A figure of one resource id. */
function idFigure(id: string): RailResource {
  return {
    key: id,
    ids: () => [id],
    face: id,
    // Read at each use: the rail is built once, the game's names change.
    get name() {
      return resourceLabel(id);
    },
  };
}

/** The figures one SSOT entry names: one per id, or one summing a prefix.
 *  The Routine page names a step's resource through it too. */
export function railFigures(e: ResourceRef): RailResource[] {
  const res = resolveRef(e);
  if ("ids" in res) return res.ids.map(idFigure);
  const prefix = res.prefix;
  // The family's picture and name are the same for every member (sixteen
  // crypts, one "Crypt Keys"), so the first the game lists stands for all.
  const face =
    Object.keys(RESOURCE_ICONS)
      .filter((id) => id.startsWith(prefix))
      .sort((x, z) => RESOURCE_ICONS[x].order - RESOURCE_ICONS[z].order)[0] ?? prefix;
  return [
    {
      key: prefix,
      ids: (held) => Object.keys(held).filter((id) => id.startsWith(prefix)),
      face,
      get name() {
        return resourceLabel(face);
      },
    },
  ];
}

const RAIL = (gameSurface.railResources as RailGroupDef[]).map((g) => ({
  id: g.id,
  items: g.items.flatMap(railFigures),
}));
const RAIL_ALL = RAIL.flatMap((g) => g.items);

// --------------------------------- panel ------------------------------------

type OpenMenu = { at: MenuAt; key: string | null };

export function NavResources() {
  const t = useT();
  const { resourceIds, config, saveConfig } = useApp();
  const capOf = useFillingCap();
  const hiddenKeys = config?.nav.hidden_resources;
  const hid = useMemo(() => new Set(hiddenKeys ?? []), [hiddenKeys]);
  /** Writes the hidden list: the setting, saved like any other. */
  const setHidden = (next: string[]) => {
    if (config) void saveConfig({ ...config, nav: { ...config.nav, hidden_resources: next } });
  };
  const toggleHidden = (key: string) =>
    setHidden(hid.has(key) ? [...hid].filter((k) => k !== key) : [...hid, key]);
  // Only figures the rail still has count: a key stored before the SSOT
  // dropped its figure is hidden from nothing.
  const hiddenCount = RAIL_ALL.filter((r) => hid.has(r.key)).length;
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const size = CONTROLS.nav.resourceIcon;
  const groups = RAIL.map((g) => ({
    ...g,
    items: g.items.filter((r) => !hid.has(r.key)),
  })).filter((g) => g.items.length > 0);
  const panelTitle = t("nav.resources");
  const own = menu?.key != null ? RAIL_ALL.find((r) => r.key === menu.key) : undefined;
  const art = (r: RailResource) => <ItemIcon item={r.face} size={size} />;
  return (
    // NO HOVER OUTLINE here (an exception to
    // "pointing at a thing outlines it"): a ring round the rail block or
    // round one figure looked wrong. `heading` is the switch that leaves it
    // out, on the panel and on every figure; the right-click still opens
    // the menu, and an open menu still rings what it belongs to.
    <Stack
      sx={{ minWidth: 0 }}
      {...rowMenuProps(panelTitle, (at) => setMenu({ at, key: null }), { heading: true })}
    >
      {/* A rule, not a landmark: pages own the window's separators. */}
      <Divider aria-hidden sx={{ my: CONTROLS.pad.box }} />
      {/* One block per group, a little apart: each starts a row of its own. */}
      <Stack spacing={CONTROLS.gap.toolbar}>
        {groups.map((g) => {
          // Offline (no read yet) is a dash; a resource the account never
          // held is absent from the game's dictionary: none.
          const figures = g.items.map((r) => ({
            r,
            text: resourceIds
              ? fmtResourceValue(
                  r.ids(resourceIds).reduce((sum, id) => sum + (resourceIds[id] ?? 0), 0),
                  capOf(r.key),
                  true,
                )
              : NO_VALUE,
          }));
          return (
            <Box
              key={g.id}
              sx={{
                display: "grid",
                gridTemplateColumns: `repeat(${CONTROLS.nav.resourceCols}, minmax(0, 1fr))`,
                columnGap: CONTROLS.gap.wrap,
                rowGap: CONTROLS.gap.wrap,
              }}
            >
              {figures.map(({ r, text }) => (
                <IconLabel key={r.key} label={r.name}>
                  <Stack
                    data-rail-resource={r.key}
                    direction="row"
                    spacing={CONTROLS.gap.toolbar}
                    sx={{ alignItems: "center", minWidth: 0 }}
                    {...rowMenuProps(r.name, (at) => setMenu({ at, key: r.key }), {
                      heading: true,
                    })}
                  >
                    {art(r)}
                    <Typography variant="body" sx={TABULAR}>
                      {text}
                    </Typography>
                  </Stack>
                </IconLabel>
              ))}
            </Box>
          );
        })}
        {/* Everything hidden: the panel says how to get them back. */}
        {groups.length === 0 && (
          <Typography variant="hint" sx={{ color: "text.secondary" }}>
            {t("nav.resourcesAllHidden")}
          </Typography>
        )}
      </Stack>
      <RowMenu
        at={menu?.at ?? null}
        onClose={() => setMenu(null)}
        heading={own ? own.name : panelTitle}
        change={
          own
            ? [
                <MenuRow
                  key="hide"
                  icon={<MenuIcon of="hide" />}
                  label={t("nav.resourceHide")}
                  onClick={() => {
                    setMenu(null);
                    toggleHidden(own.key);
                  }}
                />,
              ]
            : [
                <MenuRow
                  key="all"
                  icon={<MenuIcon of="show" />}
                  label={t("nav.resourcesShowAll")}
                  disabled={hiddenCount === 0}
                  detail={hiddenCount === 0 ? t("nav.resourcesNoneHidden") : undefined}
                  onClick={() => {
                    setMenu(null);
                    setHidden([]);
                  }}
                />,
                // Every figure, ticked while shown: a click hides or shows it.
                ...RAIL_ALL.map((r) => (
                  <MenuRow
                    key={r.key}
                    icon={art(r)}
                    label={r.name}
                    selected={!hid.has(r.key)}
                    onClick={() => toggleHidden(r.key)}
                  />
                )),
              ]
        }
      />
    </Stack>
  );
}

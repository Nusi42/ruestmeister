// THE champion menu, and the card every champion face shows ("for every place where we show a champ icon …").
//
// One provider at the app's root owns both, so a face anywhere — a strip in
// a routine step, a role in the Grim Forest dialog, a slot on a team — opens
// the same menu and shows the same card without its host wiring either. The
// menu holds the verbs that are about the CHAMPION and work from any screen;
// the Champions table keeps its own menu, which adds what only a table can
// do (act on its ticks, flip how it draws a row, the Optimizer's pool).
import { useCopyNumberRow } from "./copyNumberMenu";
import { setCopyMarksOn } from "./copyNumberStore";
import { sameChamp } from "./kits";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import Divider from "@mui/material/Divider";
import {
  EditTagsDialog,
  Explainer,
  MenuRow,
  RowMenu,
  SubmenuRow,
  tagMenuItems,
  tagVerbRows,
  useClearTags,
  type MenuAt,
} from "./components";
import { ChampFacesContext, teamSavedOf, type ChampFaces } from "./champFacesContext";
import { useT } from "./i18n";
import { ChampSummary } from "./optimizer/gearDetail";
import { buildsByChamp } from "./arenaStats";
import { useArenaLearn, useAuraEstimate } from "./buildCard";
import { baseTypeId } from "./heroKind";
import { useArenaLog } from "./routineRun";
import { MasteryTreeDialog } from "./optimizer/masteryTree";
import {
  champIndex,
  champDisplayName,
  EMPTY_CHAMP,
  EMPTY_TAGS,
  rosterRows,
  type UiChampion,
  withTag,
} from "./optimizer/model";
import { ChampSkillsDialog, KitSkillsDialog } from "./optimizer/skillOption";
import { useAccount } from "./optimizer/useAccount";
import { cueIntoQueue, groupRefusalFor } from "./optimizer/cue";
import { useQueueEpoch } from "./optimizer/queue";
import { presetChampionsFocus } from "./pages/championsFocus";
import { presetOptimizerChampion } from "./pages/OptimizerPage";
import type { Page } from "./pageIds";
import { useApp } from "./state";
import { useFoodMarks } from "./farm/foodMarks";
import { useHeroLock } from "./champLock";
import { MenuIcon } from "./menuIcons";
import { ModelDialog } from "./model3d/modelDialog";

export function ChampFacesProvider(props: {
  /** The page on screen: "Show on the Champions page" is not offered there. */
  page: Page;
  onNavigate: (page: Page) => void;
  children: ReactNode;
}) {
  // Re-renders on a store's tick, then reads that store directly: the
  // React Compiler would cache the read (stale paste, hold, Drive label).
  "use no memo";
  const { page, onNavigate } = props;
  const t = useT();
  // A reader: the page on screen fetches, these faces follow it.
  const { data, heroOf, saveTags } = useAccount({ fetch: false });
  const { config } = useApp();
  const tellCopies = config?.roster.tell_copies ?? true;
  useEffect(() => setCopyMarksOn(tellCopies), [tellCopies]);
  // A cue changes what the queue verb may say — re-read it when one lands.
  useQueueEpoch();
  const [menu, setMenu] = useState<{ heroId: number; at: MenuAt } | null>(null);
  const [viewing, setViewing] = useState<{ kind: "masteries" | "skills"; heroId: number } | null>(
    null,
  );
  const [viewingKit, setViewingKit] = useState<number | null>(null);
  const [viewingModel, setViewingModel] = useState<number | null>(null);
  const [editingTags, setEditingTags] = useState(false);
  const clearTagsOf = useClearTags(data?.tags ?? EMPTY_TAGS, saveTags);
  const foodMarks = useFoodMarks();
  const heroLock = useHeroLock();
  const copyNumberRow = useCopyNumberRow();

  const champById = useMemo(() => champIndex(data?.champions ?? []), [data]);

  const rows = useCallback(
    (heroId: number, close: () => void): ReactNode[] => {
      if (!data) return [];
      const cueCtx = { data, config, heroOf, t };
      const refusal = groupRefusalFor(heroId, cueCtx);
      const go = (f: () => void) => () => {
        close();
        f();
      };
      return [
        <MenuRow
          key="optimize"
          icon={<MenuIcon of="optimize" />}
          label={t("champTable.optimizeThis")}
          onClick={go(() => {
            presetOptimizerChampion(heroId);
            onNavigate("optimizer");
          })}
        />,
        <Explainer key="queue" wrap tip={refusal}>
          <MenuRow
            icon={<MenuIcon of="queue" />}
            label={t("champTable.queueAdd")}
            detail={t("champTable.queueAddDetail")}
            disabled={refusal != null}
            onClick={go(() => cueIntoQueue(heroId, cueCtx))}
          />
        </Explainer>,
        ...(page === "champions"
          ? []
          : [
              <MenuRow
                key="show"
                icon={<MenuIcon of="showChampion" />}
                label={t("champMenu.showOnChampions")}
                reads
                onClick={go(() => {
                  presetChampionsFocus(heroId);
                  onNavigate("champions");
                })}
              />,
            ]),
        <Divider key="views" />,
        <MenuRow
          key="masteries"
          icon={<MenuIcon of="masteries" />}
          label={t("champTable.masteries")}
          reads
          onClick={go(() => setViewing({ kind: "masteries", heroId }))}
        />,
        <MenuRow
          key="skills"
          icon={<MenuIcon of="skills" />}
          label={t("champTable.skills")}
          reads
          onClick={go(() => setViewing({ kind: "skills", heroId }))}
        />,
        <MenuRow
          key="model"
          icon={<MenuIcon of="model" />}
          label={t("model.title")}
          reads
          onClick={go(() => setViewingModel(champById.get(heroId)?.typeId ?? null))}
        />,
        <Divider key="tags-rule" />,
        ...heroLock.rows([heroId], close),
        ...foodMarks([heroId], close),
        <SubmenuRow key="tags" icon={<MenuIcon of="tags" />} label={t("champMenu.tags")}>
          {(closeSub) => {
            // A tag toggles in place, so several can be pressed; Clear and
            // Edit leave every level of the menu.
            const leave = (f: () => void) => () => {
              closeSub();
              close();
              f();
            };
            const tagged = data.tags.champions[String(heroId)] ?? [];
            return [
              ...tagMenuItems({
                tags: data.tags,
                isTagged: (g) => tagged.includes(g),
                onToggle: (g, add) => saveTags(withTag(data.tags, "champions", [heroId], g, add)),
              }),
              <Divider key="tags-verbs" />,
              ...tagVerbRows({
                t,
                onClear: leave(() => void clearTagsOf("champions", [heroId])),
                onEdit: leave(() => setEditingTags(true)),
              }),
            ];
          }}
        </SubmenuRow>,
        ...copyNumberRow(data.champions, heroOf, heroId, close),
      ];
    },
    [
      data,
      champById,
      config,
      heroOf,
      t,
      page,
      onNavigate,
      saveTags,
      clearTagsOf,
      foodMarks,
      heroLock,
      copyNumberRow,
    ],
  );

  // Every enemy as the arena met her: what the Optimizer's Stats tab reads.
  const [arenaLog] = useArenaLog(data?.accountId ?? null);
  const est = useAuraEstimate(arenaLog.battles);
  // Faded and cut by the arena's Learn from, as the chances read them.
  const learn = useArenaLearn();
  const metBuilds = useMemo(
    () => buildsByChamp(arenaLog.battles, false, est, learn),
    [arenaLog, est, learn],
  );

  const faces = useMemo<ChampFaces | null>(() => {
    if (!data) return null;
    return {
      metBuilds: (typeId) => metBuilds.get(baseTypeId(typeId)),
      ownedOf: (face) => {
        if (face.id == null) return null;
        const champ = champById.get(face.id);
        // Any form of her kind: a fight or a draft may name her ascended or
        // base type. The id is what says it is her copy.
        return champ && sameChamp(champ.typeId, face.typeId) ? champ : null;
      },
      card: (champ, saved) => (
        <ChampSummary champ={champ} data={data} heroOf={heroOf} saved={saved} />
      ),
      openMenu: (heroId, at) => setMenu({ heroId, at }),
      view: (kind, heroId) => setViewing({ kind, heroId }),
      viewKit: setViewingKit,
      viewModel: setViewingModel,
      teamSaved: (teamId, heroId) => teamSavedOf(data.teams.teams[teamId], heroId),
      rows,
    };
  }, [data, heroOf, champById, rows, metBuilds]);

  const shown: UiChampion | undefined = menu ? champById.get(menu.heroId) : undefined;
  const closeMenu = () => setMenu(null);
  const viewed = viewing ? champById.get(viewing.heroId) : undefined;

  return (
    <ChampFacesContext value={faces}>
      {props.children}
      {menu && shown && (
        <RowMenu
          at={menu.at}
          onClose={closeMenu}
          heading={t("champMenu.heading")}
          name={champDisplayName(shown, heroOf, t)}
          act={rows(menu.heroId, closeMenu)}
        />
      )}
      {viewing &&
        viewed &&
        data &&
        (viewing.kind === "masteries" ? (
          <MasteryTreeDialog
            open
            onClose={() => setViewing(null)}
            heading={champDisplayName(viewed, heroOf, t)}
            picked={viewed.masteryIds}
            real={viewed.masteryIds}
          />
        ) : (
          <ChampSkillsDialog
            key={viewing.heroId}
            data={data}
            heroId={viewing.heroId}
            heading={champDisplayName(viewed, heroOf, t)}
            onClose={() => setViewing(null)}
            onModel={() => {
              setViewingModel(viewed.typeId);
              setViewing(null);
            }}
          />
        ))}
      {viewingKit != null && (
        <KitSkillsDialog
          key={viewingKit}
          typeId={viewingKit}
          heading={heroOf(viewingKit)?.name ?? t("champTable.skills")}
          onClose={() => setViewingKit(null)}
          onModel={() => {
            setViewingModel(viewingKit);
            setViewingKit(null);
          }}
        />
      )}
      {viewingModel != null && (
        <ModelDialog
          key={viewingModel}
          champ={rosterRows([{ ...EMPTY_CHAMP, typeId: viewingModel }], heroOf)[0]!}
          heading={heroOf(viewingModel)?.name ?? t("model.title")}
          onClose={() => setViewingModel(null)}
        />
      )}
      {editingTags && data && (
        <EditTagsDialog
          tags={data.tags}
          onChange={saveTags}
          onClose={() => setEditingTags(false)}
        />
      )}
      {heroLock.note}
    </ChampFacesContext>
  );
}

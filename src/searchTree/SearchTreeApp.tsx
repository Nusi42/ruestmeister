// The search-tree window (dev builds, `src/searchTree/model.ts`): one
// recorded damage search at a time, as an outline — each level a tab, each
// cast a row under the cast before it, the casts under a row ordered by what
// their line is worth. The line BEST played is open and marked; a row clicked
// sets its line beside it, cast by cast, to see where the two part.
// Scrolls as a page; Ctrl + wheel zooms.

import { localNumbers, fixed } from "../i18n/locale";
import { useEffect, useMemo, useState, type WheelEvent } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import ChevronLeftRounded from "@mui/icons-material/ChevronLeftRounded";
import ChevronRightRounded from "@mui/icons-material/ChevronRightRounded";
import ExpandMoreRounded from "@mui/icons-material/ExpandMoreRounded";
import ArrowRightAltRounded from "@mui/icons-material/ArrowRightAltRounded";
import {
  api,
  SEARCH_TREE_SAVED_EVENT,
  SEARCH_TREE_SHOW_EVENT,
  type BestSetup,
  type FightDigest,
} from "../api";
import { FIGHT_PARAM } from "../appConsts";
import {
  APP_NAME,
  hoverMarks,
  IconLabel,
  PickMenu,
  StatusBadge,
  TruncatedText,
  ViewTabs,
  whenStamp,
} from "../components";
import { ChampFace } from "../champFaceParts";
import { FightDigestRow, fightLabel, type FightFaces } from "../fightArchive";
import { FaceStrip } from "../rosterPicker";
import { GameIcon } from "../icons";
import { Face } from "../moveList";
import { useT, type TranslateFn } from "../i18n";
import { CONTROLS, TABULAR } from "../theme";
import {
  betterNode,
  SEARCH_TREE_FORMAT,
  type SearchTreeDoc,
  type TreeNode,
  type TreeUnit,
} from "./model";
import { markName } from "../nameMark";

/** A node's place in its level: the child indexes from the root down. */
type Path = readonly number[];
const keyOf = (p: Path) => p.join(".");

/** The index of the best of `nodes`; -1 for none. */
function bestOf(nodes: readonly TreeNode[], byEnd: boolean): number {
  let at = -1;
  nodes.forEach((n, i) => {
    if (n.worth != null && (at < 0 || betterNode(n, nodes[at]!, byEnd) > 0)) at = i;
  });
  return at;
}

/** The line the search found best from `path` down: where each inner node's
 *  worth came from. */
function bestLine(roots: readonly TreeNode[], from: Path, byEnd: boolean): number[] {
  const out = [...from];
  let here = nodeAt(roots, from);
  while (here?.kids?.length) {
    const k = bestOf(here.kids, byEnd);
    if (k < 0) break;
    out.push(k);
    here = here.kids[k];
  }
  return out;
}

function nodeAt(roots: readonly TreeNode[], path: Path): TreeNode | undefined {
  let list: readonly TreeNode[] | undefined = roots;
  let n: TreeNode | undefined;
  for (const i of path) {
    n = list?.[i];
    list = n?.kids;
  }
  return n;
}

/** The nodes along `path`. */
const lineNodes = (roots: readonly TreeNode[], path: Path): TreeNode[] =>
  path.map((_, i) => nodeAt(roots, path.slice(0, i + 1))!).filter(Boolean);

const NUMBER = localNumbers({ maximumFractionDigits: 0 });
const big = (n: number | null | undefined) => (n == null ? "" : NUMBER.format(n));

/** How a node's line ended, in words. */
function stateText(t: TranslateFn, n: TreeNode): string {
  if (n.won === true) return t("searchTree.state.won", { turn: n.endTurn ?? 0 });
  if (n.won === false) return t("searchTree.state.lost", { turn: n.endTurn ?? 0 });
  if (n.state === "stopped")
    return STOPS.has(n.stop ?? "")
      ? t(`searchTree.stop.${n.stop as Stop}`)
      : t("searchTree.state.stopped");
  if (n.state === "inner") return "";
  return t(`searchTree.state.${n.state}`);
}

/** Why a copy stopped short of a turn of ours (`ShadowStand.stop`), in
 *  words; any other reason reads as a bare "Stopped". */
const STOP_KEYS = ["cap", "budget", "overtaken", "stopped", "error"] as const;
type Stop = (typeof STOP_KEYS)[number];
const STOPS: ReadonlySet<string> = new Set(STOP_KEYS);

type Damage = BestSetup["damage"];

const { grid: GRID, indent: INDENT, zoom: ZOOM } = CONTROLS.searchTree;
/** One empty list, so a memo over "no roots" holds still. */
const NONE: TreeNode[] = [];

/** A read that failed: said in the log (the window keeps what it shows). */
const readFailed = (e: unknown) => console.warn("[search tree]", e);

/** A fight row's faces, drawn from the art by type id: this window holds
 *  no account, and a face opens no card here. */
const treeFaces: FightFaces = (typeIds, names, own) =>
  typeIds.length ? (
    <FaceStrip
      champs={typeIds.map((typeId, i) => ({ typeId, name: names[i] ?? null }))}
      {...(!own && { count: CONTROLS.enemyFaceCount })}
      size={own ? CONTROLS.avatar.pickRow : CONTROLS.avatar.pickRowEnemy}
      sourceOf={() => ({ k: "noCard", why: "inCard" })}
      menu={false}
    />
  ) : undefined;

export default function SearchTreeApp() {
  const t = useT();
  /** Every fight with trees, the newest first; null: still reading. */
  const [fights, setFights] = useState<FightDigest[] | null>(null);
  // Opened on one fight (the Battle page's button): its key in the address.
  const [fight, setFight] = useState<string | null>(() =>
    new URLSearchParams(window.location.search).get(FIGHT_PARAM),
  );
  /** The trees of `fight`, the newest first, and which one is shown. */
  const [names, setNames] = useState<{ fight: string; list: string[] } | null>(null);
  const [name, setName] = useState<string | null>(null);
  /** Bumped by every tree written: the lists are read again. */
  const [written, setWritten] = useState(0);
  const [doc, setDoc] = useState<SearchTreeDoc | null>(null);
  /** The tree on show was written by an older build. */
  const [old, setOld] = useState(false);
  const [level, setLevel] = useState(0);
  /** The rows opened by hand, for the tree and level they were opened on;
   *  any other view opens the line played. */
  const [opened, setOpened] = useState<{ view: string; keys: Set<string> } | null>(null);
  const [picked, setPicked] = useState<Path | null>(null);
  const [zoom, setZoom] = useState(1);
  const [menuAt, setMenuAt] = useState<HTMLElement | null>(null);
  /** The clock the open list's rows are dated against. */
  const [nowMs, setNowMs] = useState(0);

  useEffect(() => {
    getCurrentWindow()
      .setTitle(t("searchTree.windowTitle", { app: APP_NAME }))
      .catch(() => {});
  }, [t]);

  // A tree written while the newest one was on show is shown in its place:
  // the window follows the battle being played, unless one was picked.
  const following = fight == null || (fight === fights?.[0]?.key && name === names?.list[0]);
  useEffect(() => {
    const un = listen<string>(SEARCH_TREE_SAVED_EVENT, (e) => {
      if (following) {
        setFight(e.payload);
        setName(null);
      }
      setWritten((n) => n + 1);
    });
    return () => void un.then((f) => f());
  }, [following]);
  // Asked to show one fight while open (the Battle page's button).
  useEffect(() => {
    const un = listen<string>(SEARCH_TREE_SHOW_EVENT, (e) => {
      setFight(e.payload);
      setName(null);
      // Read the list again: the fight asked for is checked against it.
      setWritten((n) => n + 1);
    });
    return () => void un.then((f) => f());
  }, []);

  useEffect(() => {
    let alive = true;
    void api.searchTreeFights().then((list) => {
      if (!alive) return;
      setFights(list);
      // The fight asked for where it has trees, else the newest that has.
      setFight((cur) =>
        cur != null && list.some((f) => f.key === cur) ? cur : (list[0]?.key ?? null),
      );
    }, readFailed);
    return () => {
      alive = false;
    };
  }, [written]);

  useEffect(() => {
    if (!fight) return;
    let alive = true;
    void api.searchTreeList(fight).then((list) => {
      if (!alive) return;
      setNames({ fight, list });
      setName((cur) => (cur != null && list.includes(cur) ? cur : (list[0] ?? null)));
    }, readFailed);
    return () => {
      alive = false;
    };
  }, [fight, written]);

  useEffect(() => {
    if (!fight || !name) return;
    let alive = true;
    void api.searchTreeRead(fight, name).then((d) => {
      if (!alive) return;
      const tree = d as SearchTreeDoc;
      // Written in another shape (an older build): said, never drawn.
      if (tree.format !== SEARCH_TREE_FORMAT) {
        setDoc(null);
        setOld(true);
        return;
      }
      setOld(false);
      // The level the timed search answered from, its played line open.
      const lv = Math.max(
        0,
        tree.levels.findIndex((l) => l.depth === tree.timedDepth),
      );
      setDoc(tree);
      setLevel(lv);
      setPicked(null);
    }, readFailed);
    return () => {
      alive = false;
    };
  }, [fight, name]);

  const roots = doc?.levels[level]?.roots ?? NONE;
  // A search to win ranks its lines by how they ended.
  const byEnd = doc?.search === null;
  const timedLevel = doc ? doc.levels[level]?.depth === doc.timedDepth : false;
  // The line BEST played where this is the level it answered from; else the
  // line this level found best.
  const root = timedLevel && doc?.chosen != null ? doc.chosen : bestOf(roots, byEnd);
  const played = useMemo(
    () => (root >= 0 ? bestLine(roots, [root], byEnd) : []),
    [roots, root, byEnd],
  );
  const playedKeys = useMemo(
    () => new Set(played.map((_, i) => keyOf(played.slice(0, i + 1)))),
    [played],
  );
  const lineOpen = useMemo(
    () => new Set(played.slice(0, -1).map((_, i) => keyOf(played.slice(0, i + 1)))),
    [played],
  );
  const view = `${fight}:${name}:${level}`;
  const open = opened?.view === view ? opened.keys : lineOpen;
  const setOpen = (keys: Set<string>) => setOpened({ view, keys });

  const toggle = (k: string) => {
    const n = new Set(open);
    if (!n.delete(k)) n.add(k);
    setOpen(n);
  };
  const openAll = () => {
    const all = new Set<string>();
    const walk = (nodes: readonly TreeNode[], at: number[]) =>
      nodes.forEach((n, i) => {
        if (n.kids?.length) {
          all.add(keyOf([...at, i]));
          walk(n.kids, [...at, i]);
        }
      });
    walk(roots, []);
    setOpen(all);
  };

  const onWheel = (e: WheelEvent) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    setZoom((z) =>
      Math.min(ZOOM.max, Math.max(ZOOM.min, z * (e.deltaY < 0 ? ZOOM.step : 1 / ZOOM.step))),
    );
  };

  const trees = names?.fight === fight ? names.list : null;
  const at = trees && name ? trees.indexOf(name) : -1;
  const shown = fights?.find((f) => f.key === fight) ?? null;
  const toolbar = (
    <Stack
      direction="row"
      sx={{
        alignItems: "center",
        gap: CONTROLS.gap.toolbar,
        px: CONTROLS.pad.page,
        pt: CONTROLS.pad.box,
        flexWrap: "wrap",
      }}
    >
      <Button
        disabled={!fights?.length}
        onClick={(e) => {
          setNowMs(Date.now());
          setMenuAt(e.currentTarget);
        }}
        endIcon={<ExpandMoreRounded />}
      >
        {shown ? fightLabel(t, shown) : t("searchTree.pickFight")}
      </Button>
      <PickMenu
        anchorEl={menuAt}
        open={menuAt != null}
        onClose={() => setMenuAt(null)}
        rowCount={fights?.length ?? 0}
        virtualize
      >
        {(fights ?? []).map((f) => (
          <FightDigestRow
            key={f.key}
            fight={f}
            faces={treeFaces}
            nowMs={nowMs}
            selected={f.key === fight}
            onClick={() => {
              setMenuAt(null);
              setFight(f.key);
              setName(null);
            }}
          />
        ))}
      </PickMenu>
      <IconLabel label={t("searchTree.older")}>
        <span>
          <IconButton
            aria-label={t("searchTree.older")}
            disabled={!trees || at < 0 || at >= trees.length - 1}
            onClick={() => trees && setName(trees[at + 1]!)}
          >
            <ChevronLeftRounded />
          </IconButton>
        </span>
      </IconLabel>
      <IconLabel label={t("searchTree.newer")}>
        <span>
          <IconButton
            aria-label={t("searchTree.newer")}
            disabled={!trees || at <= 0}
            onClick={() => trees && setName(trees[at - 1]!)}
          >
            <ChevronRightRounded />
          </IconButton>
        </span>
      </IconLabel>
      {doc && (
        <Typography variant="label">
          {t("searchTree.head", {
            turn: doc.turn,
            actor: doc.actor.name,
            when: whenStamp(t, doc.at),
          })}
        </Typography>
      )}
      {doc && (
        <Typography variant="hint" sx={TABULAR}>
          {doc.search
            ? t("searchTree.settings", {
                seconds: doc.budgetMs / 1000,
                min: doc.search.minDepth,
                max: doc.search.maxDepth ?? "∞",
                leaf: t(`settings.bestLeaf.${doc.search.leaf as Damage["leaf"]}`),
                leafN: doc.search.leafN,
                score: t(`settings.bestScore.${doc.search.score as Damage["score"]}`),
              })
            : t("searchTree.winSettings", { seconds: doc.budgetMs / 1000 })}
        </Typography>
      )}
    </Stack>
  );
  const rows: { node: TreeNode; path: number[] }[] = [];
  const list = (nodes: readonly TreeNode[], from: number[]) => {
    const order = nodes.map((_, i) => i).sort((a, b) => betterNode(nodes[b]!, nodes[a]!, byEnd));
    for (const i of order) {
      const path = [...from, i];
      rows.push({ node: nodes[i]!, path });
      if (open.has(keyOf(path)) && nodes[i]!.kids) list(nodes[i]!.kids!, path);
    }
  };
  list(roots, []);

  if (!doc)
    return (
      <Stack>
        {toolbar}
        <Box sx={{ p: CONTROLS.pad.page }}>
          <Typography variant="hint">
            {fights && !fights.length
              ? hoverMarks(t("searchTree.empty", { record: t("settings.searchTree") }))
              : old
                ? t("searchTree.oldFormat")
                : trees?.length === 0
                  ? t("searchTree.noneHere")
                  : t("searchTree.loading")}
          </Typography>
        </Box>
      </Stack>
    );

  const lv = doc.levels[level]!;
  return (
    <Stack sx={{ height: CONTROLS.searchTree.height, overflow: "hidden" }}>
      {toolbar}
      <Box sx={{ px: CONTROLS.pad.page }}>
        <ViewTabs<number>
          value={level}
          onChange={setLevel}
          ariaLabel={t("searchTree.levels")}
          tabs={doc.levels.map((l, i) => ({
            value: i,
            label: t("searchTree.level", { depth: l.depth }),
            mark:
              l.depth === doc.timedDepth ? (
                <StatusBadge label={t("searchTree.answered")} color="primary" />
              ) : undefined,
          }))}
          trailing={
            <Stack direction="row" sx={{ gap: CONTROLS.gap.toolbar, pb: CONTROLS.pad.tight }}>
              <Button onClick={openAll}>{t("searchTree.openAll")}</Button>
              <Button onClick={() => setOpen(new Set())}>{t("searchTree.closeAll")}</Button>
            </Stack>
          }
        />
        <Typography variant="hint" sx={TABULAR}>
          {t("searchTree.levelInfo", {
            casts: lv.casts,
            seconds: fixed(lv.ms / 1000, 1),
          })}{" "}
          {t("searchTree.zoomHint")}
        </Typography>
      </Box>
      <Stack direction="row" sx={{ flex: 1, minHeight: 0 }}>
        <Box onWheel={onWheel} sx={{ flex: 1, overflow: "auto", px: CONTROLS.pad.page }}>
          <Box sx={{ zoom, minWidth: CONTROLS.searchTree.fit }}>
            <Box
              sx={{
                display: "grid",
                gridTemplateColumns: GRID,
                columnGap: CONTROLS.gap.toolbar,
                position: "sticky",
                top: 0,
                bgcolor: "background.default",
                zIndex: 1,
                py: CONTROLS.pad.tight,
                borderBottom: CONTROLS.hairline,
                borderColor: "divider",
              }}
            >
              {(["cast", "turn", "dealt", "sum", "leaf", "worth", "end"] as const).map((c) => (
                <Typography
                  key={c}
                  variant="label"
                  sx={{ textAlign: c === "cast" || c === "end" ? "left" : "right" }}
                >
                  {t(`searchTree.col.${c}`)}
                </Typography>
              ))}
            </Box>
            {rows.map(({ node, path }) => {
              const k = keyOf(path);
              const onLine = playedKeys.has(k);
              const isPicked = picked != null && keyOf(picked) === k;
              return (
                <Box
                  key={k}
                  onClick={() => setPicked(path)}
                  sx={{
                    display: "grid",
                    gridTemplateColumns: GRID,
                    columnGap: CONTROLS.gap.toolbar,
                    alignItems: "center",
                    cursor: "pointer",
                    borderRadius: CONTROLS.badgeRadius,
                    bgcolor: isPicked ? "action.selected" : onLine ? "action.hover" : undefined,
                    "&:hover": { bgcolor: "action.focus" },
                  }}
                >
                  <Stack
                    direction="row"
                    sx={{
                      alignItems: "center",
                      pl: `${(path.length - 1) * INDENT}px`,
                      minWidth: 0,
                    }}
                  >
                    <Box sx={{ width: CONTROLS.searchTree.caretW, flex: "none" }}>
                      {node.kids?.length ? (
                        <IconButton
                          aria-label={t(open.has(k) ? "searchTree.close" : "searchTree.open")}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggle(k);
                          }}
                        >
                          {open.has(k) ? <ExpandMoreRounded /> : <ChevronRightRounded />}
                        </IconButton>
                      ) : null}
                    </Box>
                    <CastLine n={node} dim={node.state === "refused" || node.state === "cut"} />
                  </Stack>
                  <Typography variant="body" sx={{ ...TABULAR, textAlign: "right" }}>
                    {node.turn}
                  </Typography>
                  <Typography variant="body" sx={{ ...TABULAR, textAlign: "right" }}>
                    {big(node.dealt)}
                  </Typography>
                  <Typography variant="body" sx={{ ...TABULAR, textAlign: "right" }}>
                    {big(node.sum)}
                  </Typography>
                  <Typography variant="body" sx={{ ...TABULAR, textAlign: "right" }}>
                    {big(node.leaf)}
                  </Typography>
                  <Typography variant="label" sx={{ ...TABULAR, textAlign: "right" }}>
                    {big(node.worth)}
                  </Typography>
                  <TruncatedText variant="hint" text={stateText(t, node)} />
                </Box>
              );
            })}
          </Box>
        </Box>
        <LineCompare
          t={t}
          played={lineNodes(roots, played)}
          picked={picked ? lineNodes(roots, bestLine(roots, picked, byEnd)) : null}
          pickedTo={picked?.length ?? 0}
          byEnd={byEnd}
        />
      </Stack>
    </Stack>
  );
}

/** The line BEST played beside the one picked (down that row's best line),
 *  cast by cast, to see where they part and what each scored. */
function LineCompare(props: {
  t: TranslateFn;
  played: TreeNode[];
  picked: TreeNode[] | null;
  /** How many casts of `picked` were picked; the rest is its best line on. */
  pickedTo: number;
  /** A search to win: a line is told by how it ended, no depth or worth. */
  byEnd: boolean;
}) {
  const { t } = props;
  const side = (title: string, line: TreeNode[], upTo: number) => (
    <Stack sx={{ gap: CONTROLS.gap.wrap }}>
      <Typography variant="caps">{title}</Typography>
      {line.map((n, i) => (
        <Box key={i} sx={{ opacity: i < upTo ? 1 : 0.8 }}>
          <CastLine n={n} />
          <Typography variant="hint" sx={TABULAR}>
            {t("searchTree.stepInfo", { dealt: big(n.dealt), sum: big(n.sum) })}
          </Typography>
        </Box>
      ))}
      {line.length > 0 && (
        <Typography variant="label" sx={TABULAR}>
          {!props.byEnd &&
            `${t("searchTree.lineWorth", {
              leaf: big(line[line.length - 1]!.leaf ?? 0),
              worth: big(line[line.length - 1]!.worth),
            })} `}
          {stateText(t, line[line.length - 1]!)}
        </Typography>
      )}
    </Stack>
  );
  return (
    <Box
      sx={{
        width: CONTROLS.searchTree.sideW,
        flex: "none",
        overflow: "auto",
        p: CONTROLS.pad.page,
        borderLeft: CONTROLS.hairline,
        borderColor: "divider",
      }}
    >
      <Stack sx={{ gap: CONTROLS.gap.section }}>
        {side(props.t("searchTree.playedLine"), props.played, props.played.length)}
        {props.picked ? (
          side(props.t("searchTree.pickedLine"), props.picked, props.pickedTo)
        ) : (
          <Typography variant="hint">{t("searchTree.pickHint")}</Typography>
        )}
      </Stack>
    </Box>
  );
}

/** A champion's face; her short name rides its hover. */
function UnitFace({ u }: { u: TreeUnit }) {
  return (
    <IconLabel label={u.name}>
      <Box component="span" sx={{ lineHeight: 0, flex: "none" }}>
        <ChampFace
          champ={{ typeId: u.typeId }}
          name={u.name}
          source={{ k: "noCard", why: "hostPlate" }}
          menu={false}
        >
          <Face typeId={u.typeId} name={u.name} />
        </ChampFace>
      </Box>
    </IconLabel>
  );
}

/** One cast as a row draws it: her face, the skill's art and "A2: name",
 *  then whom it was aimed at — face and short name, an enemy in red. */
function CastLine({ n, dim = false }: { n: TreeNode; dim?: boolean }) {
  const t = useT();
  const slot = n.skill.slot ?? "";
  const skill = n.skill.name
    ? slot
      ? t("searchTree.skill", { slot, skill: markName(n.skill.name) })
      : markName(n.skill.name)
    : slot;
  return (
    <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.wrap, minWidth: 0 }}>
      <UnitFace u={n.actor} />
      <GameIcon kind="skill" id={n.skill.id} size={CONTROLS.moves.face} fallback={slot || "?"} />
      <TruncatedText variant={dim ? "muted" : "body"} text={skill} />
      {n.target && (
        <>
          <ArrowRightAltRounded sx={{ color: "text.secondary", flex: "none" }} />
          <UnitFace u={n.target} />
          <TruncatedText
            variant={dim ? "muted" : "body"}
            text={n.target.name}
            sx={n.target.enemy && !dim ? { color: "error.light" } : undefined}
          />
        </>
      )}
    </Stack>
  );
}

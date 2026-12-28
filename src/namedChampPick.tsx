// WHO a condition, an "is acting" check or a target NAMES — picked from the
// champions that can actually be meant, not searched
// out of the whole corpus: an ALLY is one of the team being edited, an ENEMY
// one of those it meets — the living ones on the shown board, then the
// enemies of the place the team fights at. Anyone else can still be found by
// name under the list, since an arena's enemies are nobody's to know ahead.
//
// A team member is resolved the way every other surface resolves one
// (`useChampLookup`): the owned COPY the slot names first, then the kind —
// so two Kaels in one team show as the two they are (level, stars, gear in
// the hover) and the row picked says WHICH by slot order, the one thing the
// plan model counts copies by (`nth`, see `fieldedCopies`).

import { champPickLabel } from "./planCopies";
import { use, useEffect, useMemo, useState } from "react";
import Box from "@mui/material/Box";
import MenuList from "@mui/material/MenuList";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import AddRounded from "@mui/icons-material/AddRounded";
import ManageSearchRounded from "@mui/icons-material/ManageSearchRounded";
import { type FightPlace, type RosterChamp } from "./api";
import { ChampFace } from "./champFaceParts";
import { copyName, nameWithCopy } from "./copyMarks";
import {
  PlanFaceTeamContext,
  useChampLookup,
  usePlanCopy,
  usePlanFaceSource,
  usePlanT,
} from "./champTile";
import { arenaOfPlace, type FaceSource } from "./faceCard";
import { ChoiceChip, ChoiceList, type Choice } from "./choiceChip";
import { arrayMove } from "@dnd-kit/sortable";
import {
  MenuRow,
  RemoveAllButton,
  SortableKey,
  SortableKeys,
  hoverMarks,
  useEditLock,
} from "./components";
import { placeLabel, placeStageId } from "./fightPlace";
import { CatalogueDialog } from "./catalogueDialog";
import { type I18nKey } from "./i18n";
import {
  decodePool,
  decodeStageChampions,
  loadStageChampions,
  stageEnemyRow,
  type StageEnemy,
} from "./optimizer/model";
import { useAccount } from "./optimizer/useAccount";
import { Face } from "./moveList";
import { sameChamp, type ChampRef, type EvalInput, type FieldSlot, type PoolChamp } from "./plans";
import { ChampAvatar } from "./rosterPicker";
import { fullName } from "./stats";
import { CONTROLS } from "./theme";
import { MenuIcon } from "./menuIcons";

/** The team being edited, as far as naming someone goes. */
export type NamedCast = {
  /** The fielded members, in slot order — what `nth` counts. */
  slots: readonly FieldSlot[];
  /** The members beyond the field. */
  bench: readonly PoolChamp[];
  place: FightPlace | null;
};

/** What a pick names: the kind, and which copy of it when there are several. */
export type NamedPick = { type_id: number; name: string; nth?: number };

type Row = { pick: NamedPick; choice: Choice };

/** A stage enemy, and whether it GROWS IN rather than standing there at turn
 *  one — the Hydra's pooled heads (`decodePool`). */
type PlaceEnemy = StageEnemy & { pooled: boolean };

/** The enemies of a place, each kind once, in wave order — the Hydra's pooled
 *  heads after its first four, since a rule may well name the head that rises
 *  when one falls. Loaded when the list opens — the corpus is ~1.6 MB and
 *  most chips are never opened. Null while they load. */
function useStageEnemies(place: FightPlace | null, wanted: boolean): PlaceEnemy[] | null {
  const stageId = wanted ? placeStageId(place) : null;
  const [loaded, setLoaded] = useState<{ stageId: number; enemies: PlaceEnemy[] } | null>(null);
  useEffect(() => {
    if (stageId == null) return;
    let alive = true;
    void loadStageChampions()
      .then((book) => {
        if (!alive) return;
        const entry = book[String(stageId)];
        const seen = new Set<number>();
        const enemies = [
          ...decodeStageChampions(entry)
            .sort((a, b) => a.round - b.round)
            .map((e) => ({ ...e, pooled: false })),
          ...decodePool(entry).map((e) => ({ ...e, pooled: true })),
        ].filter((e) => !seen.has(e.heroTypeId) && seen.add(e.heroTypeId));
        setLoaded({ stageId, enemies });
      })
      // A failed chunk load leaves the list at what the board shows.
      .catch(() => alive && setLoaded({ stageId, enemies: [] }));
    return () => {
      alive = false;
    };
  }, [stageId]);
  if (stageId == null) return [];
  return loaded != null && loaded.stageId === stageId ? loaded.enemies : null;
}

/** An option's icon: her face, opening her card as the plan shows her. */
const face = (row: RosterChamp, source: FaceSource) => (
  <ChampFace champ={{ typeId: row.typeId }} name={row.name ?? ""} source={source} menu={false}>
    <ChampAvatar champ={row} size={CONTROLS.plans.faceChip} />
  </ChampFace>
);

/** The popover body of a chip that names a champion. */
export function NamedChampEditor({
  side,
  cast,
  input,
  value,
  label,
  onPick,
}: {
  side: "ally" | "enemy";
  /** Absent = no team is known here; the list is the shown board's alone. */
  cast?: NamedCast;
  input: EvalInput | null;
  value: NamedPick | null;
  /** The champion dialog's heading. */
  label: string;
  onPick: (pick: NamedPick) => void;
}) {
  const t = usePlanT();
  const lookup = useChampLookup();
  // Every option's face opens the card the plan's other faces of her open.
  const sourceOf = usePlanFaceSource();
  const { data, heroOf } = useAccount();
  const planTeam = use(PlanFaceTeamContext);
  const atStage = useStageEnemies(cast?.place ?? null, side === "enemy");
  const [query, setQuery] = useState("");
  const [dialog, setDialog] = useState(false);
  // Closed once, the dialog stays closed: the popover's own row reopens it.
  const [dismissed, setDismissed] = useState(false);

  const rows: Row[] = useMemo(() => {
    /** `nth` only where the side holds several of a kind: a plain pick stays
     *  a plain name. */
    const nthAmong = (typeIds: readonly number[], at: number): number | undefined => {
      const same = typeIds.flatMap((id, i) => (sameChamp(id, typeIds[at]) ? [i] : []));
      return same.length < 2 ? undefined : same.indexOf(at) + 1;
    };
    if (side === "ally") {
      const slots = cast?.slots ?? [];
      const slotIds = slots.map((s) => s.type_id);
      const fielded = slots.map((s, i): Row => {
        const r = lookup.resolve(s);
        const nth = nthAmong(slotIds, i);
        return {
          pick: { type_id: s.type_id, name: s.name, nth },
          choice: {
            key: `slot:${i}`,
            label: nameWithCopy(r.row.name ?? s.name, r.row),
            icon: face(r.row, sourceOf({ ...s, nth }, "ally")),
          },
        };
      });
      const pool = (cast?.bench ?? [])
        .filter((b) => !slots.some((s) => sameChamp(s.type_id, b.type_id)))
        .map((b, i): Row => {
          const r = lookup.resolve(b);
          return {
            pick: { type_id: b.type_id, name: b.name },
            choice: {
              key: `pool:${i}`,
              label: r.row.name ?? b.name,
              icon: face(r.row, sourceOf(b, "ally")),
              group: t("teams.pool"),
            },
          };
        });
      return [...fielded, ...pool];
    }
    const living = input?.enemies ?? [];
    const livingIds = living.map((u) => u.type_id);
    const onBoard = living.map((u, i): Row => {
      const name = fullName(u);
      return {
        pick: { type_id: u.type_id, name, nth: nthAmong(livingIds, i) },
        choice: {
          key: `board:${i}`,
          label: name,
          icon: face(
            stageEnemyRow({ heroTypeId: u.type_id, level: 0, grade: 0 }, heroOf(u.type_id)),
            sourceOf(u, "enemy"),
          ),
          group: t("namedPick.onBoard"),
        },
      };
    });
    const place = cast?.place ?? null;
    const atPlace = (atStage ?? [])
      .filter((e) => !living.some((u) => sameChamp(u.type_id, e.heroTypeId)))
      .flatMap((e, i): Row[] => {
        const row = stageEnemyRow(e, heroOf(e.heroTypeId));
        // A stage slot the corpus cannot name is nobody a rule could name.
        if (!heroOf(e.heroTypeId)?.name || !row.name) return [];
        return [
          {
            pick: { type_id: e.heroTypeId, name: row.name },
            choice: {
              key: `place:${i}`,
              label: row.name,
              icon: face(row, sourceOf({ type_id: e.heroTypeId }, "enemy")),
              detail: e.pooled ? t("stagePick.growsIn") : t("namedPick.wave", { n: e.round }),
              group: place ? placeLabel(t, place) : undefined,
            },
          },
        ];
      });
    return [...onBoard, ...atPlace];
  }, [side, cast, input, atStage, lookup, sourceOf, heroOf, t]);

  // The row that IS the current pick: the same kind and the same copy — a
  // pick that names no copy is the first of its kind.
  const current =
    value && value.type_id
      ? (rows.find(
          (r) => sameChamp(r.pick.type_id, value.type_id) && (r.pick.nth ?? 1) === (value.nth ?? 1),
        ) ?? rows.find((r) => sameChamp(r.pick.type_id, value.type_id)))
      : undefined;
  // An enemy can always be someone the list does not know; an ally only
  // where there is no team to list.
  const searchable = side === "enemy" || rows.length === 0;
  // Nobody to list once the place's enemies are in, and the popover would
  // hold the one "Any champion…" row: the dialog opens at once.
  const showDialog = dialog || (!dismissed && rows.length === 0 && atStage !== null);
  const closeDialog = () => {
    setDialog(false);
    setDismissed(true);
  };
  return (
    <Box sx={{ minWidth: CONTROLS.plans.menu.w }}>
      {rows.length > 0 && (
        <ChoiceList
          options={rows.map((r) => r.choice)}
          value={current?.choice.key}
          query={query}
          onQuery={setQuery}
          onPick={(key) => {
            const row = rows.find((r) => r.choice.key === key);
            if (row) onPick(row.pick);
          }}
        />
      )}
      {/* Anyone else: the one champion dialog of the app, as Picks and
          bans opens it. */}
      {searchable && (
        <MenuList dense disablePadding>
          <MenuRow
            icon={<MenuIcon of="anyChampion" />}
            label={t("namedPick.anyChampion")}
            onClick={() => setDialog(true)}
          />
        </MenuList>
      )}
      {showDialog && (
        <CatalogueDialog
          heading={label}
          mode="pick"
          // Ours: the plan team's copy with its saved gear; theirs: the
          // average of the arena the team fights in — as the plan's other
          // faces of her read it (`usePlanFaceSource`).
          whose={
            side === "ally"
              ? { side: "ours", team: planTeam ? data?.teams.teams[planTeam.id] : null }
              : { side: "theirs", arena: arenaOfPlace(cast?.place) }
          }
          onDone={([c]) => {
            closeDialog();
            if (c) onPick({ type_id: c.type_id, name: c.name });
          }}
          onClose={closeDialog}
        />
      )}
    </Box>
  );
}

/**
 * WHICH champion — beside a chip that already says who, so this one is the
 * button that changes them: a glyph alone once someone is named, the words
 * while nobody is. One chip for a condition's subject and a skill priority's target.
 */
export function NamedChampChip({
  ariaLabelKey,
  side,
  cast,
  input,
  value,
  onPick,
}: {
  /** A catalog KEY: the chip is named where it renders. */
  ariaLabelKey: I18nKey;
  side: "ally" | "enemy";
  cast?: NamedCast;
  input: EvalInput | null;
  value: NamedPick;
  onPick: (pick: NamedPick) => void;
}) {
  const t = usePlanT();
  const named = value.type_id > 0;
  return (
    <ChoiceChip
      ariaLabel={t(ariaLabelKey)}
      icon={
        named ? <ManageSearchRounded sx={{ fontSize: CONTROLS.plans.condRail.glyph }} /> : undefined
      }
      label={named ? null : t("cond.subject.pickChampion")}
      compact={named}
      tip={named ? t("cond.subject.pickChampion") : undefined}
      tone={named ? "plain" : "bad"}
      editor={(close) => (
        <NamedChampEditor
          side={side}
          cast={cast}
          input={input}
          value={named ? value : null}
          label={t("cond.subject.championField")}
          onPick={(pick) => {
            onPick(pick);
            close();
          }}
        />
      )}
    />
  );
}

/**
 * Champions named first to last — each a face whose chip changes, moves or
 * takes them out, and a "+" that adds one at the end. ONE control for every
 * list of champions the app reads in order: a skill priority's named target
 * and every champion of a Live Arena draft call. Under an `EditLock` the
 * chips stand dead where they are, as every chip does.
 * `onAdd`: the "+" opens the host's own champion dialog instead, and a face
 * only moves or leaves the list.
 */
export function ChampOrderChips({
  side,
  cast,
  input,
  order,
  required,
  onAdd,
  onChange,
  hint,
  sourceOf,
}: {
  side: "ally" | "enemy";
  cast?: NamedCast;
  input: EvalInput | null;
  order: ChampRef[];
  /** What a face IS (`FaceSource`), where the host knows better than the
   *  plan (a Live Arena draft); absent = as the plan's other faces of her. */
  sourceOf?: (c: ChampRef) => FaceSource;
  /** Empty, the list names nobody it must name: the "+" says what is missing. */
  required?: boolean;
  onAdd?: () => void;
  onChange: (order: ChampRef[]) => void;
  /** What a face's hover says under its name; the skill-priority target
   *  order's own words by default. */
  hint?: string;
}) {
  const t = usePlanT();
  const { heroOf } = useAccount();
  const lockedWhy = useEditLock();
  const locked = lockedWhy != null;
  const planSource = usePlanFaceSource();
  const copyOf = usePlanCopy();
  const missing = required === true && order.length === 0;
  // The game's name where the ref carries none.
  const nameOf = (c: ChampRef) => c.name || heroOf(c.type_id)?.name || "";
  const editor = (i: number | null) => (close: () => void) => (
    <Box>
      {!onAdd && (
        <NamedChampEditor
          side={side}
          cast={cast}
          input={input}
          value={i == null ? null : order[i]}
          label={t("cond.subject.championField")}
          onPick={(pick) => {
            onChange(i == null ? [...order, pick] : order.map((c, j) => (j === i ? pick : c)));
            close();
          }}
        />
      )}
      {/* A `MenuItem` needs a MenuList around it (MUI throws without one,
          and blanks the app): the chip's editor is a Popover, not a Menu. */}
      {i != null && (
        <MenuList dense disablePadding>
          <MenuRow
            icon={<MenuIcon of="moveUp" />}
            label={t("plan.target.orderEarlier")}
            disabled={i === 0}
            onClick={() => {
              const next = [...order];
              [next[i - 1], next[i]] = [next[i], next[i - 1]];
              onChange(next);
            }}
          />
          <MenuRow
            icon={<MenuIcon of="moveDown" />}
            label={t("plan.target.orderLater")}
            disabled={i === order.length - 1}
            onClick={() => {
              const next = [...order];
              [next[i], next[i + 1]] = [next[i + 1], next[i]];
              onChange(next);
            }}
          />
          <MenuRow
            icon={<MenuIcon of="removeFromOrder" />}
            label={t("plan.target.orderRemove")}
            onClick={() => {
              onChange(order.filter((_, j) => j !== i));
              close();
            }}
          />
        </MenuList>
      )}
    </Box>
  );
  // A face is dragged to its place, each id stable
  // while it moves: a champion's kind and copy, and which time it stands.
  const seen = new Map<string, number>();
  const ids = order.map((c) => {
    const base = `${c.type_id}:${c.nth ?? 0}`;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return `${base}:${n}`;
  });
  return (
    <>
      <SortableKeys
        ids={ids}
        onMove={(from, to) => onChange(arrayMove([...order], from, to))}
        remove={{
          label: t("keyOrder.dropOut"),
          at: (i) => onChange(order.filter((_, j) => j !== i)),
        }}
      >
        {order.map((c, i) => (
          <SortableKey key={ids[i]} id={ids[i]}>
            <ChoiceChip
              ariaLabel={champPickLabel(t, { ...c, name: nameOf(c) }, side)}
              // The chip IS her face: the portrait in it opens nothing more.
              icon={
                <ChampFace
                  champ={{ typeId: c.type_id }}
                  name={nameOf(c)}
                  source={{ k: "noCard", why: "inCard" }}
                  menu={false}
                >
                  <Face
                    typeId={c.type_id}
                    name={nameOf(c)}
                    size={CONTROLS.plans.skillTile.row}
                    copy={copyOf(c, side)}
                  />
                </ChampFace>
              }
              label={null}
              compact
              face={{
                champ: { typeId: c.type_id },
                name: nameOf(c),
                source: sourceOf ? sourceOf(c) : planSource(c, side),
              }}
              tip={
                <Stack>
                  <Typography variant="heading">
                    {copyName(nameOf(c), copyOf(c, side)?.n)}
                  </Typography>
                  {!locked && (
                    <Typography variant="hint">
                      {hoverMarks(hint ?? t("plan.target.orderHint"))}
                    </Typography>
                  )}
                </Stack>
              }
              editor={editor(i)}
            />
          </SortableKey>
        ))}
      </SortableKeys>
      {/* An empty list that must name someone says so, as a lone pick did. */}
      <ChoiceChip
        ariaLabel={t("plan.target.orderAdd")}
        icon={<AddRounded sx={{ fontSize: CONTROLS.plans.condRail.glyph }} />}
        label={missing ? t("cond.subject.pickChampion") : null}
        compact={!missing}
        tone={missing ? "bad" : "plain"}
        tip={t("plan.target.orderAdd")}
        editor={onAdd ? undefined : editor(null)}
        onOpen={onAdd}
      />
      <RemoveAllButton
        count={order.length}
        ask={t("common.removeAllChampsTitle", { count: order.length })}
        detail={t("common.removeAllChampsDetail")}
        onRemove={() => onChange([])}
      />
    </>
  );
}

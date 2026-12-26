// WHAT A FIGHT IS AGAINST — the controls for it (where a
// fight is and who is fought there are the same thing), in the two forms the
// two pages need, sharing one way into the stage picker:
//
//   • `EnemyRow` — the Teams page's Purpose card. The KIND, with its name —
//     Nowhere, the three arenas, and Misc for anything the stage picker
//     lists — then Pick…, then what was picked, then the arena's power cap.
//     One line, never wrapped. It writes the team's own place (and, through
//     the card, the team's shared enemy), so the runner knows where.
//   • `StageChip` — the Optimizer's Enemy card. For the optimizer every kind
//     but a picked stage is the same thing, numbers and no line-up, so the
//     kinds are not offered there at all: the stage
//     is ONE chip beside the named numbers enemies, reading "Pick a stage…"
//     until one is picked and the place's name after — pressed while the
//     numbers are the stage's, and still naming the place when a numbers
//     enemy is pressed instead (a kind of opponent says nothing about where,
//     so the place stays).
//
// The stage picker lists places; a starred fight is a place too, so the way
// in offers the starred ones first and the full picker last — the same menu
// the Stats column's header opens.

import { useState, type ReactNode } from "react";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import BlockRounded from "@mui/icons-material/BlockRounded";
import MapRounded from "@mui/icons-material/MapRounded";
import ArrowDropDownRounded from "@mui/icons-material/ArrowDropDownRounded";
import PlaceRounded from "@mui/icons-material/PlaceRounded";
import type { HeroRow, NamedEnemy } from "./api";
import {
  ValueRow,
  PickMenu,
  PickMenuFooterRow,
  PickMenuHeading,
  PickMenuRow,
  TruncatedText,
  markName,
} from "./components";
import { hasPlace, pickOfPlace, placeLabel, placeOfPick, starredLabelParts } from "./fightPlace";
import { useT, type TranslateFn } from "./i18n";
import { ModeGlyph, ModeTile } from "./modeTile";
import {
  PLACE_KIND_LABEL,
  PLACE_KINDS,
  newPlace,
  placeKindOf,
  type FightPlace,
  type PlaceKind,
} from "./plans";
import {
  resolveNamedEnemy,
  StagePickerDialog,
  useNamedEnemies,
  type StagePick,
} from "./stagePicker";
import { CONTROLS } from "./theme";
import { MenuIcon } from "./menuIcons";

/** The row's extra choice: no place at all. Not a `PlaceKind` — it is the
 *  absence of one, and only this row spells it. */
const NOWHERE = "nowhere";

/** The kind's icon. An arena's is its mode glyph, the same one its tile
 *  draws; Misc is not a place but the door to every stage, so it gets the
 *  map rather than one stage's glyph. */
function kindGlyph(kind: PlaceKind): ReactNode {
  return kind === "misc" ? (
    <MapRounded sx={{ fontSize: CONTROLS.actionGlyph }} />
  ) : (
    <ModeGlyph place={newPlace(kind)} />
  );
}

/** What was picked, as words: the place, the champion on it, and whether
 *  the numbers have been typed over — one string, so it ellipses as one.
 *  Null for no place, or a place with no stage (an arena). */
export function pickedLabel(
  t: TranslateFn,
  place: FightPlace | null,
  champion: string | null = null,
  edited = false,
): string | null {
  if (place == null || !hasPlace(place)) return null;
  const picked = [placeLabel(t, place), champion].filter(Boolean).join(t("enemy.pickedJoin"));
  return edited ? t("enemy.editedLabel", { name: markName(picked) }) : picked;
}

/**
 * The ONE way into the stage picker, shared by the row and the chip: a menu
 * of the starred fights (when there are any) over the full picker, and the
 * dialog itself. `open` takes the anchor the menu hangs off; `elements` is
 * what the host renders beside its own controls.
 *
 * A host that SCORES against the place (`onStage`) takes the whole pick —
 * the stage, or the champion the user double-clicked, and a starred fight
 * re-read from the corpus; a host that only needs where takes the bare
 * place through `setPlace`.
 */
export function useStagePicker({
  place,
  setPlace,
  onStage,
  heroOf,
  reach,
}: {
  place: FightPlace | null;
  setPlace?: (place: FightPlace | null) => void;
  onStage?: (pick: StagePick) => void;
  heroOf: (typeId: number) => HeroRow | undefined;
  /** Which stages the picker and the starred list offer (the Farm's);
   *  undefined = all. */
  reach?: (region: string, difficulty: string) => number;
}): { open: (anchor: HTMLElement) => void; elements: ReactNode } {
  const t = useT();
  const [picking, setPicking] = useState(false);
  const [starMenu, setStarMenu] = useState<HTMLElement | null>(null);
  const { enemies } = useNamedEnemies();
  /** The starred fights — the placed named enemies the menu offers ahead of
   *  the full picker. Hidden ones stay out, as everywhere. With a `reach`,
   *  only stages it says the account can play: a place it cannot judge (a
   *  clan boss, the Proving Grounds) stays out too. */
  const canPlay = (p: FightPlace) => {
    if (!reach) return true;
    const at = pickOfPlace(p);
    if (at?.region == null || at.difficulty == null || at.stage == null) return false;
    return at.stage <= reach(at.region, at.difficulty);
  };
  const starred = enemies.filter((e) => e.place != null && !e.hidden && canPlay(e.place));
  const applyPick = (pick: StagePick) => {
    if (onStage) {
      onStage(pick);
      return;
    }
    // Every region the corpus places lands (a region the runner has no door
    // for yet is a bare `stage`); only a region the corpus itself cannot
    // place is refused, and the picker never lists one.
    const next = placeOfPick(pick);
    if (next) setPlace?.(next);
  };
  /** A starred fight: a place, and for a scoring host the champion or whole
   *  stage it was starred as, re-read from the corpus. One whose stage or
   *  slot the game no longer carries applies NOTHING rather than half a
   *  fight — the entry stays in the list, so the user can see it went stale. */
  const aimStarred = (named: NamedEnemy) => {
    setStarMenu(null);
    if (named.place == null) return;
    if (!onStage) {
      setPlace?.(named.place);
      return;
    }
    void resolveNamedEnemy(named, heroOf).then((pick) => {
      if (pick != null) onStage(pick);
    });
  };
  return {
    // Straight to the picker without a star — a menu of one entry is a
    // click for nothing.
    open: (anchor) => (starred.length > 0 ? setStarMenu(anchor) : setPicking(true)),
    elements: (
      <>
        {/* The shared pick row (components.tsx), so a starred fight lines up
            with every other list the app picks from. It used to be the saved
            label as a BARE menu row — "Dungeons · Dragon's Lair · Brutal ·
            Stage 25 · Wave 2 · Kael", uncapped and untruncated, running past
            the paper. What was starred is the row's
            name; where it is, is the line under it. */}
        <PickMenu
          anchorEl={starMenu}
          open={starMenu != null}
          onClose={() => setStarMenu(null)}
          rowCount={starred.length}
          footer={
            <PickMenuFooterRow
              icon={<MenuIcon of="pickPlace" />}
              label={t("stats.pickAStage")}
              onClick={() => {
                setStarMenu(null);
                setPicking(true);
              }}
            />
          }
        >
          <PickMenuHeading key="starred">{t("enemy.starred")}</PickMenuHeading>
          {starred.map((named) => {
            const parts = starredLabelParts(named.label, named.who);
            return (
              <PickMenuRow
                key={named.id}
                title={parts.name}
                detail={parts.place ?? undefined}
                tip={named.label}
                onClick={() => aimStarred(named)}
              />
            );
          })}
        </PickMenu>
        {picking && (
          <StagePickerDialog
            // A place the picker does not list opens it on none.
            initial={place && canPlay(place) ? pickOfPlace(place) : null}
            // A scoring host takes the STAGE — the whole of it unless a
            // champion was chosen — so the enemy follows the place in the
            // same act; a place-only host takes the bare place.
            aim={onStage ? "stage" : "place"}
            heroOf={heroOf}
            reach={reach}
            use={{
              label: onStage ? t("enemy.useThisEnemy") : t("enemy.fightHere"),
              close: () => setPicking(false),
              apply: (pick) => {
                applyPick(pick);
                setPicking(false);
              },
            }}
          />
        )}
      </>
    ),
  };
}

/** The Teams page's row — see the module note. */
export function EnemyRow({
  place,
  setPlace,
  onStage,
  heroOf,
  disabled = false,
}: {
  place: FightPlace | null;
  /** A kind was toggled, the arena cap typed, or — without `onStage` — a
   *  stage picked: the place, complete, or null for Nowhere. */
  setPlace: (place: FightPlace | null) => void;
  /** A host that scores against the place takes the PICK rather than the
   *  bare place — see `useStagePicker`. */
  onStage?: (pick: StagePick) => void;
  /** Champion identity for the stage picker's cards — without it every
   *  stage champion draws as a bare `#id`. */
  heroOf: (typeId: number) => HeroRow | undefined;
  /** True = the place is somebody else's to change. The row still SAYS where. */
  disabled?: boolean;
}) {
  const t = useT();
  const picker = useStagePicker({ place, setPlace, onStage, heroOf });
  const kind = place ? placeKindOf(place) : NOWHERE;
  const placed = place != null && hasPlace(place);
  const picked = pickedLabel(t, place);
  return (
    <>
      <Stack
        direction="row"
        // Reserved at the mode tile's height (the tallest thing the row
        // holds beside the toggles, 34 px against the button's 30): with a
        // place picked the tile arrives, and a row reserved lower grew by
        // the difference and shifted the toggles and what is under it.
        sx={{
          alignItems: "center",
          gap: CONTROLS.gap.toolbar,
          minWidth: 0,
          minHeight: CONTROLS.strip.mode,
        }}
      >
        <ValueRow
          bare
          disabled={disabled}
          label={t("enemy.kinds")}
          value={kind}
          // A stage is PICKED, never assumed (the Misc kind just opens the
          // picker) — cancelling leaves the kind where it was. Pressed again
          // while it is the kind, it opens the picker too: it is THE way to
          // another stage (the Pick… beside it did the same and went).
          onRepress={(e) => {
            if (kind === "misc") picker.open(e.currentTarget);
          }}
          onChange={(v, e) => {
            if (v === "misc") {
              picker.open(e.currentTarget);
              return;
            }
            setPlace(v === NOWHERE ? null : newPlace(v));
          }}
          options={[
            {
              value: NOWHERE,
              label: (
                <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.wrap }}>
                  <BlockRounded sx={{ fontSize: CONTROLS.actionGlyph }} />
                  {t("enemy.nowhere")}
                </Stack>
              ),
            },
            ...PLACE_KINDS.map((k) => ({
              value: k,
              label: (
                <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.wrap }}>
                  {kindGlyph(k)}
                  {t(PLACE_KIND_LABEL[k])}
                  {/* It opens a list (every press that
                      opens a list wears the ▾). */}
                  {k === "misc" && <ArrowDropDownRounded sx={{ fontSize: CONTROLS.actionGlyph }} />}
                </Stack>
              ),
            })),
          ]}
        />
        {placed && (
          <>
            <ModeTile place={place} />
            {/* The hover unrolls the ellipsis, and only when there is one. */}
            <TruncatedText
              variant="body"
              text={picked ?? ""}
              sx={{ flex: 1 }}
              data-testid="enemy-picked"
            />
          </>
        )}
        {place?.t === "arena" && (
          <TextField
            type="number"
            disabled={disabled}
            label={t("enemy.opponentCap")}
            placeholder={t("enemy.opponentAny")}
            value={place.max_team_power ?? ""}
            onChange={(e) =>
              setPlace({
                ...place,
                max_team_power: e.target.value.trim() === "" ? null : Number(e.target.value),
              })
            }
            // Wide enough for its own label — the numeric width ellipsed it.
            sx={{ width: CONTROLS.fieldW.short }}
            fullWidth={false}
          />
        )}
      </Stack>
      {picker.elements}
    </>
  );
}

/** The Optimizer's stage chip — see the module note. Sits in the same
 *  toggle row as the numbers enemies' chips; pressing it opens the way in. */
export function StageChip({
  place,
  champion,
  edited,
  selected,
  disabled = false,
  onStage,
  heroOf,
}: {
  place: FightPlace | null;
  /** The champion on the place, when one was chosen. */
  champion: string | null;
  /** True = the numbers no longer match what the pick stated. */
  edited: boolean;
  /** True = the numbers ARE the stage's (the source is the stage). */
  selected: boolean;
  disabled?: boolean;
  onStage: (pick: StagePick) => void;
  heroOf: (typeId: number) => HeroRow | undefined;
}) {
  const t = useT();
  const picker = useStagePicker({ place, onStage, heroOf });
  // An ARENA is a place the picker does not list, so `pickedLabel` says
  // nothing about it — but this chip is the only thing on the Enemy card
  // that names where the fight is (there is no kind chooser beside it, as
  // there is on the Teams row), and "Pick a stage…" over a linked team's
  // Classic Arena claimed the fight was unplaced when it was not.
  const picked =
    pickedLabel(t, place, champion, edited) ?? (place == null ? null : placeLabel(t, place));
  return (
    <>
      <ToggleButton
        value="stage"
        selected={selected}
        disabled={disabled}
        onChange={(e) => picker.open(e.currentTarget as HTMLElement)}
        data-testid="enemy-stage"
        // The place's name is the game's own text and runs long: the chip
        // takes what the card's width allows and ellipses past it (never a second line). The hover that unrolls it hangs
        // off the NAME below, which is the part that actually overflows.
        sx={{ minWidth: 0, flex: "0 1 auto" }}
      >
        {picked == null ? (
          <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.wrap }}>
            <PlaceRounded sx={{ fontSize: CONTROLS.actionGlyph }} />
            {t("stats.pickAStage")}
          </Stack>
        ) : (
          <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.wrap, minWidth: 0 }}>
            {place != null && <ModeGlyph place={place} />}
            <TruncatedText variant="body" text={picked} data-testid="enemy-picked" />
          </Stack>
        )}
      </ToggleButton>
      {picker.elements}
    </>
  );
}

// The Index page's Souls view: one line per champion
// the account holds a soul for. Each line is headed by a strip with her name
// and faction, and under it, at fixed places, every soul held (one face per
// soul, never folded) and every copy of her on the account with its stars.
import SellRounded from "@mui/icons-material/SellRounded";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { useState, type ReactNode } from "react";
import type { RosterChamp } from "./api";
import { ChampFace } from "./champFaceParts";
import { AffinityMark } from "./champIdentity";
import { useChampFaces } from "./champFacesContext";
import {
  Explainer,
  IconLabel,
  MenuRow,
  RowMenu,
  rowMenuProps,
  TruncatedText,
  type MenuAt,
  markName,
} from "./components";
import gameSurface from "./gameSurface";
import { champIcon, GameIcon } from "./icons";
import { useT } from "./i18n";
import { ChampAvatar, factionLabel, StarRow } from "./rosterPicker";
import { orderAfterClick, SOUL_MAX_GRADE, tickedFaces, type SoulKind } from "./souls";
import { CONTROLS, RARITY_COLORS, SOUL_LOOK } from "./theme";
import { MenuIcon } from "./menuIcons";
import { manualMark } from "./pageManual";

/** One soul: her face in a round frame, its grade in red stars above, the
 *  missing ones hollow. Not a portrait of a champion — a soul is no copy, so
 *  it opens no champion card; its hover names the soul. */
function SoulFace(props: {
  champ: RosterChamp;
  grade: number;
  affinity: boolean;
  /** Ticked in the game's Soul Collection: framed as a selected champion. */
  ticked: boolean;
  onMenu: (at: MenuAt) => void;
  /** Ticks this soul in the game (unticks it while ticked); absent while
   *  the game is not connected. */
  onTick?: () => void;
}) {
  const t = useT();
  const { champ, grade } = props;
  const full = grade >= SOUL_MAX_GRADE;
  const art = champIcon(champ.baseId);
  const size = CONTROLS.avatar.table;
  const detail = [
    // A marked string, not a `nameMarks` node: the join below would print
    // "[object Object]". The hover draws the marks.
    // name-mark-allow: the hover hangs on her soul's face; a second face says nothing
    t("souls.soulDetail", { name: markName(champ.name ?? "") }),
    props.ticked ? t("souls.tickedDetail") : null,
    !props.onTick
      ? t("souls.pickInGameOffline")
      : props.ticked
        ? t("souls.clickToUntick")
        : t("souls.clickToTick"),
  ];
  return (
    <IconLabel label={t("souls.soulName", { grade })} detail={detail.filter(Boolean).join(" ")}>
      <Box
        data-soul={grade}
        {...manualMark("manual.index.soulMid")}
        data-ticked={props.ticked || undefined}
        {...rowMenuProps(t("souls.soulName", { grade }), props.onMenu)}
        onClick={props.onTick}
        sx={{
          position: "relative",
          flexShrink: 0,
          cursor: props.onTick ? "pointer" : "default",
        }}
      >
        {/* The frame and tint of a selected champion (`ChampGridCell`), round
            the stars too. Out of flow: a tick moves nothing. */}
        <Box
          sx={{
            position: "absolute",
            ...SOUL_LOOK.tickedInset,
            borderRadius: CONTROLS.badgeRadius,
            border: CONTROLS.hairline,
            borderColor: props.ticked ? "primary.main" : "transparent",
            bgcolor: props.ticked ? "action.selected" : "transparent",
            pointerEvents: "none",
          }}
        />
        <Box
          sx={{
            width: size,
            height: size,
            borderRadius: SOUL_LOOK.round,
            overflow: "hidden",
            borderStyle: "solid",
            borderWidth: full ? SOUL_LOOK.maxRing : SOUL_LOOK.ring,
            borderColor: (champ.rarity && RARITY_COLORS[champ.rarity]) || "transparent",
            bgcolor: SOUL_LOOK.ground,
            boxShadow: full ? SOUL_LOOK.maxGlow : SOUL_LOOK.glow,
          }}
        >
          {art && (
            <Box
              component="img"
              src={art}
              alt=""
              draggable={false}
              sx={{
                width: "100%",
                height: "100%",
                objectFit: "cover",
                display: "block",
                filter: SOUL_LOOK.face,
                opacity: SOUL_LOOK.faceOpacity,
              }}
            />
          )}
        </Box>
        <StarRow
          count={grade}
          ascended={grade}
          awakened={grade}
          outOf={SOUL_MAX_GRADE}
          hollowColor={SOUL_LOOK.hollow}
        />
        {props.affinity && champ.affinity && (
          // Her element rides the first soul, where her portrait carried it.
          <Box sx={{ position: "absolute", left: 0, bottom: 0 }}>
            <AffinityMark affinity={champ.affinity} />
          </Box>
        )}
      </Box>
    </IconLabel>
  );
}

/** "+N" after the faces a track has room for. */
function More({ count, label }: { count: number; label: string }) {
  return (
    <IconLabel label={label}>
      <Typography variant="hint" sx={{ alignSelf: "center" }}>
        {`+${count}`}
      </Typography>
    </IconLabel>
  );
}

/** One line of the Souls view. A line is no row to select: a click does
 *  nothing. Its right-click (and a soul's) opens the souls menu — her skills
 *  and the souls to tick in the game; a copy inside opens that copy's own
 *  champion menu, and a click on a copy selects her on the Altar's Awaken
 *  tab. */
export function SoulLine(props: {
  row: RosterChamp;
  kind: SoulKind<RosterChamp>;
  /** The game is connected — ticking a soul there needs it. */
  online: boolean;
  /** Ticks one more copy of this soul (the game's soul type id) in the
   *  Soul Collection, or with `ticked: false` unticks one. */
  onTick: (soulId: number, ticked: boolean) => void;
  /** What the game's Soul Collection holds ticked: soul type id → how many. */
  ticked: ReadonlyMap<number, number>;
  /** Which of her souls the user ticked here, by place (`tickedFaces`). */
  order: readonly number[] | undefined;
  onOrder: (order: readonly number[]) => void;
  /** Selects one copy (her roster id) on the Altar's Awaken tab — a click
   *  on her face. */
  onAwaken: (heroId: number) => void;
  /** One verdict per soul of `kind.grades`: probably not worth keeping
   *  (`spareSouls`). */
  extra: readonly boolean[];
  /** The days that verdict looks back (Settings). */
  extraDays: number;
}) {
  const t = useT();
  const { row, kind } = props;
  const S = CONTROLS.souls;
  const souls = kind.grades.slice(0, S.shown);
  const copies = kind.copies.slice(0, S.copiesShown);
  const name = row.name ?? "";
  // The menu, and which soul it was opened on (null: the line itself).
  const [menu, setMenu] = useState<{ at: MenuAt; grade: number | null } | null>(null);
  const idOf = (grade: number) => kind.ids.find((s) => s.grade === grade)?.id;
  const faceTicked = tickedFaces(
    souls,
    (grade) => props.ticked.get(idOf(grade) ?? -1) ?? 0,
    props.order,
  );
  // A click on a soul toggles its tick in the game, beside every other tick —
  // the line itself still selects nothing.
  const tickOf = (i: number) => {
    const id = idOf(souls[i]!);
    if (!props.online || id == null) return undefined;
    return () => {
      props.onOrder(orderAfterClick(faceTicked, i));
      props.onTick(id, !faceTicked[i]);
    };
  };
  // The grades of the souls shown that are probably extra.
  const extraGrades = souls.filter((_, i) => props.extra[i]);
  return (
    <Box
      data-soul-line={row.baseId}
      {...rowMenuProps(name, (at) => setMenu({ at, grade: null }))}
      sx={{
        height: S.line,
        boxSizing: "border-box",
        pt: `${S.air}px`,
        borderBottom: SOUL_LOOK.rule,
      }}
    >
      {menu && (
        <SoulMenu
          at={menu.at}
          onClose={() => setMenu(null)}
          row={row}
          ids={kind.ids
            .filter((s) => menu.grade == null || s.grade === menu.grade)
            .map((s) => ({
              ...s,
              held: kind.grades.filter((g) => g === s.grade).length,
              ticked: props.ticked.get(s.id) ?? 0,
            }))}
          online={props.online}
          onTick={props.onTick}
        />
      )}
      <Stack
        direction="row"
        spacing={CONTROLS.gap.toolbar}
        sx={{
          height: S.nameStrip,
          alignItems: "center",
          px: CONTROLS.pad.box,
          bgcolor: SOUL_LOOK.strip,
          minWidth: 0,
        }}
      >
        <TruncatedText variant="label" text={name} />
        {row.faction && (
          <Typography variant="hint" sx={{ flex: "none" }}>
            {factionLabel(row.faction)}
          </Typography>
        )}
      </Stack>
      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: `${S.track}px ${S.mark}px 1fr`,
          columnGap: CONTROLS.gap.toolbar,
          px: CONTROLS.pad.box,
          // The stars overhang the faces' top edge.
          pt: `${-CONTROLS.avatar.starLift}px`,
        }}
      >
        <Stack direction="row" spacing={CONTROLS.gap.wrap} data-souls="">
          {souls.map((g, i) => (
            <Box key={i} sx={{ width: S.cell }}>
              <SoulFace
                champ={row}
                grade={g}
                affinity={i === 0}
                ticked={faceTicked[i]}
                onMenu={(at) => setMenu({ at, grade: g })}
                onTick={tickOf(i)}
              />
            </Box>
          ))}
          {kind.grades.length > souls.length && (
            <More
              count={kind.grades.length - souls.length}
              label={t("souls.moreSouls", { count: kind.grades.length - souls.length })}
            />
          )}
        </Stack>
        <Box sx={{ display: "flex", alignItems: "center", justifyContent: "center" }}>
          {extraGrades.length > 0 && (
            // One marker for the line, between her souls and her copies.
            <IconLabel
              label={t("souls.extra")}
              detail={[
                t("souls.extraDetail", { days: props.extraDays }),
                extraGrades.length < souls.length
                  ? t("souls.extraWhich", { grades: extraGrades.join(", ") })
                  : null,
              ]
                .filter(Boolean)
                .join(" ")}
            >
              <SellRounded
                data-extra={extraGrades.join(",")}
                sx={{ fontSize: S.markIcon, color: "text.secondary" }}
              />
            </IconLabel>
          )}
        </Box>
        <Stack
          direction="row"
          spacing={CONTROLS.gap.wrap}
          data-copies=""
          sx={{ borderLeft: SOUL_LOOK.rule, pl: CONTROLS.pad.box, alignItems: "flex-start" }}
        >
          {copies.length === 0 ? (
            <Typography variant="hint" sx={{ alignSelf: "center" }}>
              {t("souls.noCopy")}
            </Typography>
          ) : (
            copies.map((c) => (
              <Box
                key={c.id}
                data-awaken-copy={c.id}
                {...manualMark("manual.index.copyMid")}
                onClick={props.online ? () => props.onAwaken(c.id) : undefined}
                sx={{ width: S.cell, cursor: props.online ? "pointer" : "default" }}
              >
                <ChampFace
                  champ={c}
                  name={c.name ?? name}
                  source={{ k: "copy", heroId: c.id }}
                  info={t(props.online ? "souls.clickToAwaken" : "souls.awakenOffline")}
                >
                  <ChampAvatar champ={c} size={CONTROLS.avatar.table} stars copy />
                </ChampFace>
              </Box>
            ))
          )}
          {kind.copies.length > copies.length && (
            <More
              count={kind.copies.length - copies.length}
              label={t("souls.moreCopies", { count: kind.copies.length - copies.length })}
            />
          )}
        </Stack>
      </Box>
    </Box>
  );
}

/** The souls menu — a soul's, or the line's (every grade held). */
function SoulMenu(props: {
  at: MenuAt;
  onClose: () => void;
  row: RosterChamp;
  /** Each grade: its soul id, how many are held and how many ticked. */
  ids: { grade: number; id: number; held: number; ticked: number }[];
  online: boolean;
  onTick: (soulId: number, ticked: boolean) => void;
}) {
  const t = useT();
  const faces = useChampFaces();
  const { row, onClose } = props;
  const go = (f: () => void) => () => {
    onClose();
    f();
  };
  const act: ReactNode[] = [
    ...props.ids.flatMap((s) =>
      [
        s.ticked < s.held && { on: true, label: t("souls.pickInGame", { grade: s.grade }) },
        s.ticked > 0 && { on: false, label: t("souls.unpickInGame", { grade: s.grade }) },
      ]
        .filter((v) => v !== false)
        .map((v) => (
          <Explainer
            key={`${s.id}-${v.on}`}
            wrap
            tip={!props.online ? t("souls.pickInGameOffline") : undefined}
          >
            <MenuRow
              disabled={!props.online}
              onClick={go(() => props.onTick(s.id, v.on))}
              icon={
                <GameIcon
                  kind="item"
                  id={gameSurface.altarOfSouls.tileIcon}
                  size={CONTROLS.menuGlyph}
                  fallback={t("souls.tile")}
                />
              }
              label={v.label}
              detail={t("souls.pickInGameDetail")}
            />
          </Explainer>
        )),
    ),
    <MenuRow
      key="skills"
      icon={<MenuIcon of="skills" />}
      label={t("champTable.skills")}
      reads
      onClick={go(() => faces?.viewKit(row.typeId))}
    />,
  ];
  return (
    <RowMenu
      at={props.at}
      onClose={onClose}
      heading={t("souls.menuHeading")}
      name={row.name ?? ""}
      act={act}
    />
  );
}

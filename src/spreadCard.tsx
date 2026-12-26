// A CHAMPION AS MET over many battles, drawn as a hover: each stat's typical
// value and range, and what was worn how often. The Arena page and the
// champion catalog both show it.

import { type ReactNode } from "react";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { type UnitBuild } from "./arenaLog";
import { BlessingIcon, MasteryIcon, RelicIcon } from "./champIdentity";
import {
  blessingInfo,
  fmtStatValue,
  MASTERY_BY_ID,
  relicInfo,
  ROLE_AXIS,
  setName,
} from "./optimizer/model";
import { metSpread, type MetSpread, type Worn } from "./arenaStats";
import { SetIcon, StatGrid, StatName, useNowMs, whenDate, nameMarks } from "./components";
import { useT, type TranslateFn } from "./i18n";
import { CONTROLS, NUM } from "./theme";
import { TypeHeader } from "./typeHeader";

/** Where each stat a need or a spread can name sits on the sheet. */
export const NEED_AXIS = ROLE_AXIS as Record<string, number>;

/** The spread of `builds` as a face's hover; null (the name plate stays)
 *  where none of them kept anything. */
export function spreadHover(
  builds: readonly UnitBuild[] | undefined,
  name: string,
): ReactNode | null {
  const s = metSpread(builds ?? []);
  return s ? <SpreadCard s={s} name={name} /> : null;
}

/** How many of each kind a spread names before it stops: the most worn. */
const SPREAD_TOP = 4;

/** A champion AS MET over many battles, as a hover:
 *  each stat's typical value and range, and how often each set, blessing,
 *  relic and capstone mastery was worn — never one battle's build standing
 *  in for all of them. */
export function SpreadCard(props: {
  s: MetSpread;
  /** Her type: the card opens with the shared header,
   *  and how many battles it reads rides the plate above it
   *  (`useFaceCard`). Absent = a host that names the card itself. */
  typeId?: number;
  name?: string;
  /** Met beside these (names), and as met over all: each stat says where
   *  the group's typical value differs from theirs. With `typeId` the names
   *  ride the plate above (`useFaceCard`); without it the card names them. */
  with?: { names: string; all: MetSpread | null };
}) {
  const t = useT();
  const nowMs = useNowMs();
  const { s } = props;
  // The days it reads: the first battle behind it to the last.
  const span = s.span && {
    from: whenDate(s.span.fromMs, nowMs),
    to: whenDate(s.span.toMs, nowMs),
  };
  const value = (role: string, x: number) => fmtStatValue(NEED_AXIS[role]!, x);
  return (
    <Stack spacing={CONTROLS.gap.section}>
      {props.typeId != null ? (
        <TypeHeader typeId={props.typeId} name={props.name} />
      ) : (
        <Box>
          <Typography variant="label">{props.name}</Typography>
          <Typography variant="hint" component="div">
            {props.with
              ? // name-mark-allow: the names arrive marked from where the group is built
                nameMarks(t("arena.spreadWith", { names: props.with.names, count: s.n }))
              : t(s.ours ? "arena.spreadUsed" : "arena.spreadFrom", { count: s.n })}
          </Typography>
        </Box>
      )}
      {span && (
        <Typography variant="hint" component="div">
          {span.from === span.to
            ? t("arena.spreadDay", { day: span.from })
            : t("arena.spreadSpan", span)}
        </Typography>
      )}
      {/* Each stat: its typical value, then the range it was met in. */}
      <StatGrid
        rows={s.stats.map((st) => {
          const [lo, hi] = [value(st.role, st.lo), value(st.role, st.hi)];
          const overall = props.with?.all?.stats.find((x) => x.role === st.role);
          const differs = overall && value(st.role, overall.typical) !== value(st.role, st.typical);
          return {
            key: st.role,
            label: <StatName axis={NEED_AXIS[st.role]!} />,
            value: <Typography variant="body">{value(st.role, st.typical)}</Typography>,
            value2: (
              <Typography variant="hint">
                {props.with
                  ? differs
                    ? t("arena.spreadOverall", { value: value(st.role, overall.typical) })
                    : ""
                  : lo === hi
                    ? ""
                    : t("arena.spreadRange", { lo, hi })}
              </Typography>
            ),
          };
        })}
      />
      <WornRows
        heading={t("arena.spreadSets")}
        total={s.n}
        rows={wornRows(s.sets, (id) => setRow(id, t))}
      />
      <ExtrasWorn worn={s} total={s.n} />
    </Stack>
  );
}

/** The `Worn` tallies a lookup can name, as worn rows. */
const wornRows = (
  list: Worn[],
  look: (id: number) => { name: string; art: ReactNode } | null,
): WornRow[] =>
  list.flatMap((w) => {
    const l = look(w.id);
    return l ? [{ id: w.id, count: w.n, stars: w.stars, ...l }] : [];
  });

/** A worn thing's name and art, by kind; null for one the data lacks. */
export function wornLook(
  kind: "blessing" | "relic" | "mastery",
  id: number,
): { name: string; art: ReactNode } | null {
  const size = CONTROLS.masteryInline;
  if (kind === "blessing") {
    const b = blessingInfo(id);
    return b?.name ? { name: b.name, art: <BlessingIcon blessing={b} size={size} /> } : null;
  }
  if (kind === "relic") {
    const r = relicInfo(id);
    return r?.name ? { name: r.name, art: <RelicIcon relic={r} size={size} /> } : null;
  }
  const m = MASTERY_BY_ID.get(id);
  return m?.name ? { name: m.name, art: <MasteryIcon mastery={m} size={size} /> } : null;
}

/** The blessings, relics and capstone masteries `total` builds wore: one
 *  block, so a champion met and a team to build read them alike. */
export function ExtrasWorn(props: {
  worn: Pick<MetSpread, "blessings" | "relics" | "masteries">;
  total: number;
}) {
  const t = useT();
  const { worn, total } = props;
  return (
    <>
      <WornRows
        heading={t("arena.spreadBlessings")}
        total={total}
        rows={wornRows(worn.blessings, (id) => wornLook("blessing", id))}
      />
      <WornRows
        heading={t("arena.spreadRelics")}
        total={total}
        rows={wornRows(worn.relics, (id) => wornLook("relic", id))}
      />
      <WornRows
        heading={t("arena.spreadMasteries")}
        total={total}
        rows={wornRows(worn.masteries, (id) => wornLook("mastery", id))}
      />
    </>
  );
}

/** A set as a worn row: its icon and its name. */
export const setRow = (id: number, t: TranslateFn) => ({
  name: setName(id, t),
  art: <SetIcon setKindId={id} size={CONTROLS.masteryInline} />,
});

type WornRow = {
  id: number;
  name: string;
  art: ReactNode;
  count: number;
  stars?: [number, number];
};

/** One kind of worn thing in a hover card: art · name · how often, the most
 *  worn first, `SPREAD_TOP` of them. Nothing worn, nothing drawn. The names
 *  WRAP: this is a plate already, and a cut name would need a second. */
export function WornRows(props: { heading: string; rows: WornRow[]; total: number }) {
  const t = useT();
  if (!props.rows.length) return null;
  return (
    <Stack spacing={CONTROLS.gap.wrap}>
      <Typography variant="caps">{props.heading}</Typography>
      <Box sx={SPREAD_WORN}>
        {props.rows.slice(0, SPREAD_TOP).map((w) => (
          <Box key={w.id} sx={{ display: "contents" }}>
            {w.art}
            <Typography variant="body">
              {w.name}
              {w.stars && (
                <Typography component="span" variant="hint">
                  {" "}
                  {t("arena.spreadStars", {
                    stars:
                      w.stars[0] === w.stars[1] ? `${w.stars[0]}` : `${w.stars[0]}–${w.stars[1]}`,
                  })}
                </Typography>
              )}
            </Typography>
            <Typography variant="hint" sx={NUM}>
              {t("arena.spreadCount", { count: w.count, total: props.total })}
            </Typography>
          </Box>
        ))}
      </Box>
    </Stack>
  );
}

/** A spread's worn rows: art · name · how often. */
const SPREAD_WORN = {
  display: "grid",
  gridTemplateColumns: "max-content minmax(0, 1fr) max-content",
  columnGap: CONTROLS.gap.toolbar,
  rowGap: CONTROLS.gap.wrap,
  alignItems: "center",
} as const;

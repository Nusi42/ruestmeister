// THE MIN AND MAX FIELDS OF A STAT ROW, with their menu (F16): a number, or
// a relation to team-mates. The rule behind a relation is `relations.ts`;
// this file draws it — the field at rest (the team-mates' portraits, or the
// word for every team-mate, and the margin), its hover, and the one menu its
// right-click, Menu key and click open. The words a relation reads in are
// written HERE, once, for the field, the menu and the Results band.

import { useState, type ReactNode } from "react";
import Box from "@mui/material/Box";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import CheckBoxRounded from "@mui/icons-material/CheckBoxRounded";
import CheckBoxOutlineBlankRounded from "@mui/icons-material/CheckBoxOutlineBlankRounded";
import {
  FieldPlate,
  IconLabel,
  MenuRow,
  NumberField,
  RowMenu,
  SubmenuMark,
  SubmenuRow,
  TruncatedText,
  ValueRow,
  isMenuKey,
  menuUnder,
  rowMenuProps,
  type MenuAt,
  hoverMarks,
  markName,
  nameMarks,
  StatName,
} from "../components";
import { FaceStrip } from "../rosterPicker";
import { CONTROLS, NO_VALUE } from "../theme";
import { tNodes, useT, type I18nKey, type TParams, type TranslateFn } from "../i18n";
import type { RosterChamp } from "../api";
import {
  relationNames,
  type RelKind,
  type RelationMates,
  type StatConfig,
  type StatRelation,
  type TeamBound,
} from "./model";
import {
  fieldReading,
  fmtRelationValue,
  marginShown,
  marginStored,
  mateNow,
  relationFieldText,
  relationMarginText,
  relationTo,
  setStatLimit,
  toggledMates,
  setStatRelation,
  type FieldReading,
  type RelationView,
} from "./relations";
import { MenuIcon } from "../menuIcons";

/** A Min's or a Max's own name ("Min", "Max") — the word every line about
 *  a relation or a bound calls it by. */
function boundWord(t: TranslateFn, kind: RelKind): string {
  return t(kind === "min" ? "stats.colMin" : "stats.colMax");
}

/** Who a relation names, in words: one team-mate by name, several by
 *  count, or every team-mate. The field's menu and the Optimizer's manual
 *  (`manualShots/`) both say it this way. */
export function matesLabel(t: TranslateFn, rel: StatRelation, nameOf: (heroId: number) => string) {
  if (rel.mates === "all") return t("rel.everyMid");
  if (rel.mates.length === 1) return markName(nameOf(rel.mates[0]!));
  return t("rel.matesMid", { count: rel.mates.length });
}

/** A relation's words where it stands: the hover's title and its lines —
 *  the field's hover and the menu's reading line both say these. With
 *  several team-mates the lines name the one that sets the bound. */
function relationWords(
  t: TranslateFn,
  a: {
    kind: RelKind;
    rel: StatRelation;
    axis: number;
    stat: string;
    reading: FieldReading;
    nameOf: (heroId: number) => string;
  },
): { title: string; lines: ReactNode[] } {
  const bound = boundWord(t, a.kind);
  const margin = relationFieldText(a.kind, a.rel, a.axis);
  const fmt = (v: number) => fmtRelationValue(a.axis, v);
  const r = a.reading;
  if (r.status.k === "gone")
    return { title: t("champion.gone"), lines: [t("rel.goneDetail", { bound })] };
  const pending = t("rel.titlePending", { bound, mate: matesLabel(t, a.rel, a.nameOf), margin });
  if (r.status.k === "cycle")
    return {
      title: pending,
      lines: [
        t("rel.cycleDetail", {
          loop: r.status.loop.map(a.nameOf).join(t("rel.loopJoin")),
        }),
      ],
    };
  // In the name look: a hover's string draws the mark, `tNodes` the node.
  const mate = r.mate == null ? "" : markName(a.nameOf(r.mate));
  // A percent counts from the team-mate that sets the bound.
  const pctNote = r.count > 1 && a.rel.unit === "pct" ? [t("rel.pctFromExtreme", { bound })] : [];
  if (r.from === "now" || r.mateValue == null || r.bound == null)
    return {
      title: pending,
      lines: [
        t("rel.bothRun"),
        ...(r.mateValue != null && r.bound != null
          ? [
              tNodes(
                t,
                "rel.readNow",
                { value: fmt(r.mateValue), bound, result: fmt(r.bound) },
                { stat: <StatName axis={a.axis} name={a.stat} />, mate: nameMarks(mate) },
              ),
            ]
          : []),
        ...pctNote,
      ],
    };
  const params = { mate, value: fmt(r.mateValue), margin, count: r.count };
  const formula =
    r.count > 1
      ? t(a.kind === "min" ? "rel.formulaHigh" : "rel.formulaLow", params)
      : t("rel.formula", params);
  const source =
    r.from === "run"
      ? t("rel.fromRun", { mate })
      : r.from === "kept"
        ? t("rel.fromKept", { mate, value: fmt(r.mateValue) })
        : t("rel.fromWorn", { mate, value: fmt(r.mateValue) });
  return {
    title: t("rel.titleValue", { bound, value: fmt(r.bound) }),
    lines: [formula, source, ...pctNote],
  };
}

/** One fact of the Results band per bound a team run held this champion to
 *  (`SavedRun.teamBounds`): what it was, the team-mate that set it, and
 *  where their number came from. */
export function teamBoundFacts(
  t: TranslateFn,
  bounds: readonly TeamBound[] | undefined,
  statOf: (axis: number) => string,
  nameOf: (heroId: number) => string,
): string[] {
  return (bounds ?? []).map((b) => {
    const [key, params] = boundFact(t, b, nameOf);
    return t(key, { ...params, stat: statOf(b.axis) });
  });
}

/** A team bound's fact sentence and its words, all but `{stat}`: the band
 *  names the stat in words, a hover in its colour. */
function boundFact(
  t: TranslateFn,
  b: TeamBound,
  nameOf: (heroId: number) => string,
): [I18nKey, TParams] {
  const params = {
    bound: boundWord(t, b.kind),
    value: fmtRelationValue(b.axis, b.value),
    mate: nameOf(b.mate),
    mateValue: fmtRelationValue(b.axis, b.mateValue),
  };
  const rel = { by: b.by, unit: b.unit };
  if (b.theirs) {
    const p = { ...params, margin: relationMarginText(rel, b.axis) };
    return [
      b.from === "run"
        ? "rel.factTheirsRun"
        : b.from === "kept"
          ? "rel.factTheirsKept"
          : "rel.factTheirsWorn",
      p,
    ];
  }
  const p = { ...params, margin: relationFieldText(b.kind, rel, b.axis), count: b.among ?? 1 };
  if (b.among != null && b.among > 1) {
    const high = b.kind === "min";
    return [
      b.from === "run"
        ? high
          ? "rel.factRunHigh"
          : "rel.factRunLow"
        : b.from === "kept"
          ? high
            ? "rel.factKeptHigh"
            : "rel.factKeptLow"
          : high
            ? "rel.factWornHigh"
            : "rel.factWornLow",
      p,
    ];
  }
  return [
    b.from === "run" ? "rel.factRun" : b.from === "kept" ? "rel.factKept" : "rel.factWorn",
    p,
  ];
}

/**
 * A stat row's Min or Max: the number field, or — while it names a
 * team-mate — that team-mate's portrait and the margin, in the same frame.
 * Its right-click, its Menu key and (while it names a team-mate) its click
 * open ONE menu: "A number", "More than a champion ›" (a Max: "Less than a
 * champion ›") and, for a relation, the margin and its reading. Alone (no
 * team on screen) the relation row is dimmed with its reason.
 */
export function LimitField({
  axis,
  kind,
  cfg,
  stat,
  relations: view,
  numberField,
  onEdit,
}: {
  axis: number;
  kind: RelKind;
  cfg: StatConfig;
  /** The stat's name ("SPD"). */
  stat: string;
  relations: RelationView | null;
  /** The plain number field, as the row draws it. */
  numberField: ReactNode;
  /** Edits this stat's row. */
  onEdit: (mut: (c: StatConfig) => void) => void;
}) {
  const t = useT();
  const [at, setAt] = useState<MenuAt | null>(null);
  const close = () => setAt(null);
  const rel = kind === "min" ? cfg.minRel : cfg.maxRel;
  const bound = boundWord(t, kind);
  const title = t("rel.menuHeading", { stat, bound });
  const bind = rowMenuProps(title, setAt);
  const buffed = cfg.withBuffs;
  const fmt = (v: number) => fmtRelationValue(axis, v);

  const reading =
    rel && view
      ? fieldReading(view.owner, axis, kind, rel, view.status(axis, kind), view.world)
      : null;
  const words =
    rel && view && reading
      ? relationWords(t, { kind, rel, axis, stat, reading, nameOf: view.nameOf })
      : null;

  const setRel = (next: StatRelation | null) => onEdit((c) => setStatRelation(c, kind, next));
  // Ticking a team-mate (or every one) changes WHO the relation names, so it
  // is set again, now: a cycle drops the relation set last. The new mates
  // come from the row being edited, not from this render: two ticks land
  // before the menu draws again, and the second keeps the first.
  const setMates = (next: (mates: RelationMates | null) => RelationMates | null) =>
    onEdit((c) => {
      const cur = kind === "min" ? c.minRel : c.maxRel;
      const mates = next(cur?.mates ?? null);
      setStatRelation(c, kind, mates == null ? null : relationTo(mates, cur, axis));
    });
  // Back to a number keeps what the relation reads now, unrounded.
  const kept = reading?.status.k === "live" ? reading.bound : null;
  const backToNumber = () => onEdit((c) => setStatLimit(c, kind, kept));

  // The submenu is a list of ticks: every team-mate, then each by name. A
  // tick does not close it — several are picked in one visit.
  const mateRows = () => {
    if (!view) return null;
    const others = view.mates.map((m) => m.heroId);
    const all = rel?.mates === "all";
    const tick = (on: boolean) =>
      on ? (
        <CheckBoxRounded sx={{ fontSize: CONTROLS.actionGlyph }} />
      ) : (
        <CheckBoxOutlineBlankRounded sx={{ fontSize: CONTROLS.actionGlyph }} />
      );
    return [
      <Box key="caption" sx={{ px: CONTROLS.pad.roomy, py: CONTROLS.pad.tight }}>
        <TruncatedText
          variant="hint"
          text={t("rel.inTeam", { name: markName(view.ownerName), team: markName(view.teamName) })}
        />
      </Box>,
      <MenuRow
        key="every"
        icon={tick(all)}
        label={t("rel.everyMate")}
        detail={t(kind === "min" ? "rel.everyMinDetail" : "rel.everyMaxDetail", { stat })}
        onClick={() => setMates((mates) => (mates === "all" ? null : "all"))}
      />,
      ...view.mates.map((m) => {
        const now = mateNow(m.heroId, axis, buffed, view.world);
        const value = now.value == null ? NO_VALUE : fmt(now.value);
        const detail =
          now.from === "now"
            ? t("rel.mateRuns", { stat, value })
            : now.from === "run"
              ? t("rel.mateRan", { stat, value })
              : now.from === "kept"
                ? t("rel.mateKept", { stat, value })
                : t("rel.mateWorn", { stat, value });
        return (
          <MenuRow
            key={m.heroId}
            icon={tick(all || relationNames(rel, m.heroId))}
            label={m.name}
            detail={detail}
            trailing={<MateFaces faces={[m.face]} names={[m.name]} />}
            onClick={() => setMates((mates) => toggledMates(mates, m.heroId, others))}
          />
        );
      }),
    ];
  };

  const relLabel = t(kind === "min" ? "rel.moreThan" : "rel.lessThan");
  const rows: ReactNode[] = [];
  if (!rel) {
    rows.push(
      <MenuRow
        key="number"
        icon={<MenuIcon of="aNumber" />}
        label={t("rel.aNumber")}
        detail={t(kind === "min" ? "rel.aNumberMinDetail" : "rel.aNumberMaxDetail", { stat })}
        selected
        onClick={close}
      />,
      view && view.mates.length > 0 ? (
        // One key for the ticks' row in both shapes of the menu: the first
        // tick turns the field into a relation, and its list must stay open.
        <SubmenuRow
          key="mates"
          icon={<MenuIcon of="compareMates" />}
          label={relLabel}
          detail={t(kind === "min" ? "rel.moreThanDetail" : "rel.lessThanDetail", {
            name: markName(view.ownerName),
            stat,
          })}
        >
          {mateRows}
        </SubmenuRow>
      ) : (
        <MenuRow
          key="rel"
          icon={<MenuIcon of="compareMates" />}
          label={relLabel}
          detail={t("rel.aloneDetail")}
          disabled
          trailing={<SubmenuMark />}
        />
      ),
    );
  } else {
    rows.push(
      <MarginEditor
        key="margin"
        kind={kind}
        rel={rel}
        stat={stat}
        axis={axis}
        lines={[...(words?.lines ?? []), t("rel.auraNote", { stat })]}
        onChange={(next) => setRel({ ...rel, ...next })}
      />,
    );
    if (view && view.mates.length > 0)
      rows.push(
        <SubmenuRow
          key="mates"
          icon={<RelationFaces rel={rel} view={view} gone={false} />}
          label={t(kind === "min" ? "rel.moreThanMate" : "rel.lessThanMate", {
            mate: matesLabel(t, rel, view.nameOf),
          })}
          detail={t("rel.pickAnother")}
        >
          {mateRows}
        </SubmenuRow>,
      );
    rows.push(
      <MenuRow
        key="back"
        icon={<MenuIcon of="aNumber" />}
        label={t("rel.backToNumber")}
        detail={
          kept != null
            ? t("rel.backKeepsDetail", { value: fmt(kept), bound })
            : t("rel.backClearsDetail", { bound })
        }
        onClick={() => {
          close();
          backToNumber();
        }}
      />,
    );
  }

  const menu = (
    <RowMenu at={at} onClose={close} heading={title} name={view?.ownerName} change={rows} />
  );
  // The menu stands BESIDE the field, never inside it: a right-click in
  // the open menu would bubble to the field and open it again.
  if (!rel)
    return (
      <>
        <Box
          {...bind}
          onKeyDown={(e) => {
            if (!isMenuKey(e)) return;
            e.preventDefault();
            setAt(menuUnder(e.currentTarget));
          }}
          sx={{ display: "inline-flex" }}
        >
          {numberField}
        </Box>
        {menu}
      </>
    );
  const warn = reading?.status.k === "cycle";
  const gone = reading?.status.k === "gone" || !view;
  return (
    <>
      <IconLabel
        label={words?.title ?? t("champion.gone")}
        detail={words ? <HoverLines lines={words.lines} /> : undefined}
      >
        <FieldPlate
          width={CONTROLS.limitFieldW}
          label={words?.title ?? title}
          warn={warn}
          bind={bind}
          onOpen={setAt}
        >
          <RelationFieldBody rel={rel} kind={kind} axis={axis} view={view} gone={gone} />
        </FieldPlate>
      </IconLabel>
      {menu}
    </>
  );
}

/** Lines of a hover, each its own line — a relation field's, and a Results
 *  cell's team bounds (`boundClearance`). */
export function HoverLines({ lines }: { lines: readonly ReactNode[] }) {
  return (
    <Stack spacing={CONTROLS.gap.wrap}>
      {lines.map((l, i) => (
        // The lines are fixed for one hover: their place is their identity.
        <span key={i}>{hoverMarks(l)}</span>
      ))}
    </Stack>
  );
}

/** The team-mates' portraits where a relation names them — the field's,
 *  a menu row's: up to two, then "+N" on the last. No card of their own:
 *  the field's hover or the menu row already says who they are. An empty
 *  place is a seat with nobody in it. */
function MateFaces({ faces, names }: { faces: (RosterChamp | null)[]; names: string[] }) {
  return (
    <FaceStrip
      champs={faces.map((f, i) => (f ? { ...f, name: names[i] ?? f.name } : null))}
      count={2}
      size={CONTROLS.avatar.battleTurn}
      seats
      menu={false}
      sourceOf={() => ({ k: "noCard", why: "hostPlate" })}
    />
  );
}

/** What a relation field holds at rest: who it names and the margin. The
 *  field draws it, and so does the Optimizer's manual (`manualShots/`). */
export function RelationFieldBody({
  rel,
  kind,
  axis,
  view,
  gone,
}: {
  rel: StatRelation;
  kind: RelKind;
  axis: number;
  view: Pick<RelationView, "faceOf" | "nameOf"> | null;
  gone: boolean;
}) {
  return (
    <>
      <RelationFaces rel={rel} view={view} gone={gone} />
      <Typography variant="body" sx={{ color: gone ? "text.disabled" : undefined }}>
        {relationFieldText(kind, rel, axis)}
      </Typography>
    </>
  );
}

/** WHO A RELATION NAMES, drawn — the one rendering of it: the portraits of
 *  the team-mates it names, or the word for every team-mate. `gone` (no
 *  team-mate left, or no team on screen) is one empty seat. */
export function RelationFaces({
  rel,
  view,
  gone,
}: {
  rel: StatRelation;
  view: Pick<RelationView, "faceOf" | "nameOf"> | null;
  gone: boolean;
}) {
  const t = useT();
  if (rel.mates === "all")
    return (
      <Typography variant="body" sx={{ color: gone ? "text.disabled" : undefined }}>
        {t("rel.allShort")}
      </Typography>
    );
  const ids = gone || !view ? [] : rel.mates;
  return (
    <MateFaces
      faces={ids.length === 0 ? [null] : ids.map((id) => view?.faceOf(id) ?? null)}
      names={ids.map((id) => view?.nameOf(id) ?? "")}
    />
  );
}

/** The margin of a relation, in its menu: "More by" (a Max: "Less by"), the
 *  number, and whether it counts the stat or a percent of the team-mate's
 *  value — then the lines that read what it comes to. Keys typed here stay
 *  here: the menu's own keys would otherwise take a digit as a jump. */
export function MarginEditor({
  kind,
  rel,
  stat,
  axis,
  lines,
  onChange,
}: {
  kind: RelKind;
  rel: StatRelation;
  stat: string;
  axis: number;
  lines: ReactNode[];
  onChange: (next: Partial<StatRelation>) => void;
}) {
  const t = useT();
  // The field shows what the reader counts in (`marginShown`).
  const shown = marginShown(rel, axis);
  return (
    <Stack
      spacing={CONTROLS.gap.wrap}
      sx={{ px: CONTROLS.pad.roomy, py: CONTROLS.pad.tight, maxWidth: CONTROLS.tipMaxW }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <Stack direction="row" sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar }}>
        <TruncatedText variant="caps" text={t(kind === "min" ? "rel.moreBy" : "rel.lessBy")} />
        <NumberField
          value={Math.round(shown * 100) / 100}
          min={0}
          onChange={(raw) => {
            const n = Number(raw);
            if (raw === "" || !Number.isFinite(n)) return;
            onChange({ by: marginStored(n, rel.unit, axis) });
          }}
        />
        <ValueRow
          bare
          label={t("rel.unitLabel")}
          value={rel.unit}
          onChange={(unit) => onChange({ unit, by: marginStored(shown, unit, axis) })}
          options={[
            { value: "flat", label: stat },
            { value: "pct", label: t("rel.unitPct") },
          ]}
        />
      </Stack>
      {lines.map((l, i) => (
        // The lines are fixed for one reading: their place is their identity.
        <Typography key={i} variant="hint" sx={{ whiteSpace: "normal" }}>
          {typeof l === "string" ? nameMarks(l) : l}
        </Typography>
      ))}
    </Stack>
  );
}

/** What a build's stat cell says about the team bounds its run held this
 *  champion to (`SavedRun.teamBounds`): per bound on `axis`, how far the
 *  build clears it, then the bound and where it came from — the band's own
 *  fact. Null where the stat had no bound. A build that missed one was never
 *  offered, so a miss says nothing. */
export function boundClearance(
  t: TranslateFn,
  bounds: readonly TeamBound[] | undefined,
  axis: number,
  value: number,
  nameOf: (heroId: number) => string,
): ReactNode[] | null {
  const lines = (bounds ?? []).flatMap((b) => {
    if (b.axis !== axis) return [];
    const by = b.kind === "min" ? value - b.value : b.value - value;
    if (by < 0) return [];
    const bound = boundWord(t, b.kind);
    const clears = t(b.kind === "min" ? "rel.clearsMin" : "rel.clearsMax", {
      value: fmtRelationValue(axis, by),
      bound,
    });
    const [key, params] = boundFact(t, b, nameOf);
    const { mate, ...rest } = params;
    return [
      clears,
      tNodes(t, key, rest, {
        stat: <StatName axis={b.axis} />,
        mate: nameMarks(markName(String(mate))),
      }),
    ];
  });
  return lines.length > 0 ? lines : null;
}

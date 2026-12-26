// THE PACE GRAPH: the Turns card's second fold, and
// the same graph in a window of its own. What the fight has dealt (or
// healed) so far, turn by turn, for the team — each champion's share faint
// under the total — or for one champion; or how many turns the team takes
// per boss turn. Marks on the time axis name what happened: a Hydra head
// swallowing a champion and letting go, the champion it eats next (a hollow
// mark ahead, from the mark's counter), a round changing, a boss passive
// stepping up (SSOT `areas.bossPhases`), and at the Chimera a strip naming
// each form (its fixed order, SSOT `chimeraFormSequence`), on into the guess.
//
// The time axis counts ALL units' turns; the hover adds the boss's turn.
// Drawn in the app's chart idiom (the season chart's): theme colours, a
// hairline grid, micro labels. The numbers are `pace.ts`'s.

import { useMemo, useState, type ReactNode } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import FavoriteRounded from "@mui/icons-material/FavoriteRounded";
import LastPageRounded from "@mui/icons-material/LastPageRounded";
import LocalFireDepartmentRounded from "@mui/icons-material/LocalFireDepartmentRounded";
import OpenInNewRounded from "@mui/icons-material/OpenInNewRounded";
import SpeedRounded from "@mui/icons-material/SpeedRounded";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { type FightPlace, type HistoryEntry, type TurnMeta } from "./api";
import { ChoiceChip } from "./choiceChip";
import {
  Explainer,
  FlagTile,
  IconLabel,
  useElementWidth,
  ValueRow,
  markName,
  nameMarks,
} from "./components";
import gameSurface from "./gameSurface";
import { useT, type I18nKey } from "./i18n";
import { unitKey } from "./moveList";
import { DEFAULT_TAG_COLORS } from "./optimizer/model";
import {
  paceGuess,
  paceSeries,
  stackLabels,
  sumOf,
  turnOfBossTurn,
  turnsPerBossTurn,
  type HungerMark,
  type PaceKind,
  type PaceMark,
  type PaceSeries,
} from "./pace";
import { CHIMERA_FORM_LABEL, CHIMERA_STRETCHES, type ChimeraForm } from "./plans";
import { fmtNum } from "./stats";
import { CONTROLS, NUM, PALETTE_VAR, withAlpha } from "./theme";
import { useSessionState } from "./uiSession";

export type PaceView = "damage" | "healing" | "turns";

/** What a boss phase mark says — the kinds `areas.bossPhases` names. */
const PHASE_LABEL: Record<string, I18nKey> = {
  damageUp: "pace.phase.damageUp",
  damageUpMore: "pace.phase.damageUpMore",
  noUnkillable: "pace.phase.noUnkillable",
  statsUp: "pace.phase.statsUp",
  statsUpMore: "pace.phase.statsUpMore",
};

/** The boss passive steps of the fight at `stageId`, as [bossTurn, kind]. */
export function bossPhasesOf(stageId: number | null): [number, string][] {
  if (stageId == null) return [];
  const all = gameSurface.areas.bossPhases as unknown as Record<
    string,
    { stages: number[]; marks: [number, string][] }
  >;
  for (const k of Object.keys(all)) if (all[k]!.stages.includes(stageId)) return all[k]!.marks;
  return [];
}

/** Which place's end the guess runs to at `place` (stage `stageId`): a clan
 *  boss names its boss; the world boss is known by its stages (SSOT
 *  `areas.bossPhases`). Null = no guess there. */
export function paceKindOf(place: FightPlace | null, stageId: number | null): PaceKind | null {
  if (place?.t === "clanBoss") return place.boss;
  const all = gameSurface.areas.bossPhases as unknown as Record<string, { stages: number[] }>;
  if (stageId != null && all.worldBoss?.stages.includes(stageId)) return "worldBoss";
  return null;
}

/** A champion of ours as the graph names and colours it. */
export type PaceChamp = { key: string; name: string };

/** The series for a fight as the Turns card holds it. */
export function usePaceSeries(
  history: readonly HistoryEntry[],
  champs: readonly PaceChamp[],
  bossKey: string | null,
  timeline: readonly TurnMeta[],
  hunger: HungerMark | null = null,
  over = false,
): PaceSeries {
  return useMemo(
    () =>
      paceSeries(
        history,
        champs.map((c) => c.key),
        bossKey,
        timeline.flatMap((m) =>
          (m.devoured ?? []).map((d) => ({ turn: m.turn, key: unitKey(d.owner_id, d.id) })),
        ),
        hunger,
        over,
      ),
    [history, champs, bossKey, timeline, hunger, over],
  );
}

/** A micro label's width per letter, in its font size: a little over the
 *  font's average, so a stacked label never touches the next. */
const LABEL_EM = 0.6;
const PAD = { l: 44, r: 10, t: 10, b: 20 } as const;

export function PaceGraph({
  series,
  champs,
  stageId,
  stateKey,
  height,
  kind,
  allCap,
  onPopOut,
  played,
}: {
  series: PaceSeries;
  /** The same fight with its pre-played turns after the landed ones; its
   *  stretch past now is drawn fainter. */
  played?: PaceSeries | null;
  champs: readonly PaceChamp[];
  /** The fight's stage, for its boss phase marks. */
  stageId: number | null;
  /** Whose picks these are — the card and the window keep their own. */
  stateKey: string;
  /** The plot's height; the width follows the space it is given. */
  height: number;
  /** The place the guess runs to the end of (`paceKindOf`); null = no guess. */
  kind: PaceKind | null;
  /** The fight's own turn cap: the guess never runs past it. */
  allCap: number;
  /** Opens the same graph in its own window; absent in that window. */
  onPopOut?: () => void;
}) {
  const t = useT();
  const [view, setView] = useSessionState<PaceView>(`${stateKey}:paceView`, () => "damage");
  // null = the team; else one champion's index in `champs`.
  const [who, setWho] = useSessionState<number | null>(`${stateKey}:paceWho`, () => null);
  // The whole fight, on to where it ends with the guess and what lies
  // ahead; off, only the turns so far.
  const [whole, setWhole] = useSessionState<boolean>(`${stateKey}:paceWhole`, () => true);
  const whoNow = who != null && who < champs.length ? who : null;
  const [boxRef, width] = useElementWidth();
  const [hover, setHover] = useState<number | null>(null);

  const colourOf = (i: number) => DEFAULT_TAG_COLORS[i % DEFAULT_TAG_COLORS.length]!;
  const ink = PALETTE_VAR.textSecondary;
  const line = PALETTE_VAR.primary;
  const pts = series.points;
  const last = pts[pts.length - 1]!;
  const W = Math.max(width, 160);
  const H = height;
  const field = view === "healing" ? "healed" : "dealt";

  const tpb = useMemo(() => turnsPerBossTurn(series), [series]);
  // The champion a Hydra head eats next, where that falls inside the fight.
  const nextAll = useMemo(
    () =>
      series.marks.find(
        (m): m is Extract<PaceMark, { kind: "next" }> => m.kind === "next" && m.turn <= allCap,
      ),
    [series, allCap],
  );
  const next = whole ? nextAll : undefined;
  // The guess: damage only (healing follows the damage the team takes, and
  // the team's turns are not a total), and the axis runs on to its end. The
  // one champion asked about deals nothing once she is eaten.
  const stopKey = whoNow == null ? null : (champs[whoNow]?.key ?? null);
  // The pre-played stretch: from now on, as the pre-play ran it.
  const preAll = played?.points.filter((p) => p.turn >= last.turn) ?? [];
  // The guess goes on from where the pre-play stopped,
  // at the pace of its last turns: the turns it played are the
  // likeliest next ones, so the end is read off them as off played ones.
  const guessFrom = preAll.length > 1 && played ? played : series;
  // Drawn only with the whole fight: off, the plot is the turns so far.
  const pre = whole ? preAll : [];
  const preEnd = pre.length > 1 ? pre[pre.length - 1]!.turn : last.turn;
  // Worked out with the whole fight shown or not: the line under the graph
  // says where it ends either way; only the plot follows the tile.
  const guessAll = useMemo(
    () =>
      view === "damage"
        ? paceGuess(
            guessFrom,
            kind,
            stageId,
            "dealt",
            whoNow,
            allCap,
            nextAll && nextAll.key === stopKey ? nextAll.turn : null,
          )
        : null,
    [guessFrom, kind, stageId, view, whoNow, allCap, nextAll, stopKey],
  );
  const guess = whole ? guessAll : null;
  const readPts = pre.length > 1 ? [...pts, ...pre.slice(1)] : pts;
  const maxTurn = Math.max(1, preEnd, guess?.end ?? 0, next?.turn ?? 0);
  const x = (turn: number) => PAD.l + (turn / maxTurn) * (W - PAD.l - PAD.r);
  const top =
    view === "turns"
      ? Math.max(1, ...tpb.map((p) => p.turns))
      : Math.max(
          1,
          ...readPts.map((p) => sumOf(p[field], whoNow)),
          ...(guess?.line.map((g) => g.hi) ?? []),
        );
  const y = (v: number) => H - PAD.b - (v / top) * (H - PAD.t - PAD.b);
  const path = (vals: [number, number][]) =>
    vals.map(([a, b], i) => `${i ? "L" : "M"}${x(a).toFixed(1)} ${y(b).toFixed(1)}`).join(" ");
  const mono = { fontSize: CONTROLS.microFont, fill: ink, fontFamily: "inherit" };

  // The Chimera's forms: each stretch from the turn the boss took its first
  // turn in it — done, or placed ahead where the guess puts that boss turn.
  const forms: { form: ChimeraForm; turn: number }[] =
    kind !== "chimera"
      ? []
      : CHIMERA_STRETCHES.flatMap((s) => {
          const turn =
            s.from === 1
              ? 0
              : (turnOfBossTurn(guessFrom, s.from) ??
                guess?.line.find((g) => g.boss === s.from)?.turn ??
                null);
          return turn == null ? [] : [{ form: s.form, turn }];
        });
  const formAt = (turn: number) => [...forms].reverse().find((f) => f.turn <= turn)?.form;
  const phases = bossPhasesOf(stageId)
    .map(([b, kind]) => ({ turn: turnOfBossTurn(series, b), kind }))
    .filter((p): p is { turn: number; kind: string } => p.turn != null)
    .map((p) => ({ ...p, label: t(PHASE_LABEL[p.kind] ?? "pace.phase.damageUp") }));
  // Close marks stack their labels: in the card's width they ran together.
  const phaseAt = stackLabels(
    phases.map((p) => ({ x: x(p.turn), w: p.label.length * CONTROLS.microFont * LABEL_EM })),
    W - PAD.r,
  );

  // The hovered point: the last one at or before the pointer's turn; past
  // now, the guess's point at or after it. Before the first turn there is
  // nothing to read, so no readout.
  const ahead =
    hover != null && guess != null && hover > preEnd
      ? (guess.line.find((g) => g.turn >= hover) ?? guess.line[guess.line.length - 1]!)
      : null;
  const hovered =
    hover == null || preEnd === 0
      ? null
      : ([...readPts].reverse().find((p) => p.turn <= hover) ?? readPts[0]!);
  const plate: ReactNode =
    hovered == null ? (
      ""
    ) : ahead != null ? (
      <Stack spacing={0.25}>
        <Typography variant="hint">
          {t("pace.hoverGuess", { turn: Math.round(ahead.turn) })}
        </Typography>
        {formAt(ahead.turn) && (
          <Typography variant="hint">
            {t("pace.form", { form: CHIMERA_FORM_LABEL[formAt(ahead.turn)!] })}
          </Typography>
        )}
        <Typography variant="label" sx={NUM}>
          {t("pace.about", { v: fmtNum(ahead.v) })}
        </Typography>
        <Typography variant="hint" sx={NUM}>
          {t("pace.band", { lo: fmtNum(ahead.lo), hi: fmtNum(ahead.hi) })}
        </Typography>
      </Stack>
    ) : (
      <Stack spacing={0.25}>
        {hovered.turn > last.turn && (
          <Typography variant="hint" sx={{ color: "primary.main" }}>
            {t("pace.preplayed")}
          </Typography>
        )}
        <Typography variant="hint">
          {hovered.end
            ? t("battle.end")
            : hovered.boss > 0
              ? // name-mark-allow: a boss turn's number
                t("pace.hoverTurnBoss", { turn: hovered.turn, boss: hovered.boss })
              : t("pace.hoverTurn", { turn: hovered.turn })}
        </Typography>
        {formAt(hovered.turn) && (
          <Typography variant="hint">
            {t("pace.form", { form: CHIMERA_FORM_LABEL[formAt(hovered.turn)!] })}
          </Typography>
        )}
        {view === "turns" ? (
          <Typography variant="label" sx={NUM}>
            {t("pace.hoverTurns", {
              n: tpb.find((p) => p.boss >= Math.max(1, hovered.boss))?.turns ?? 0,
            })}
          </Typography>
        ) : (
          <>
            <Typography variant="label" sx={NUM}>
              {fmtNum(sumOf(hovered[field], whoNow))}
            </Typography>
            {whoNow == null &&
              champs.map((c, i) =>
                hovered[field][i] ? (
                  <Typography key={c.key} variant="hint" sx={NUM}>
                    <Box component="span" sx={{ color: colourOf(i) }}>
                      ●{" "}
                    </Box>
                    {c.name} {fmtNum(hovered[field][i]!)}
                  </Typography>
                ) : null,
              )}
          </>
        )}
        {series.marks
          .filter((m) => m.turn <= hovered.turn && m.kind === "swallowed")
          .filter(
            (m) =>
              !series.marks.some(
                (b) => b.kind === "back" && "key" in m && b.key === m.key && b.turn < hovered.turn,
              ),
          )
          .map((m) =>
            m.kind === "swallowed" ? (
              <Typography key={`${m.key}${m.turn}`} variant="hint">
                {nameMarks(
                  t("pace.swallowed", {
                    name: markName(champs.find((c) => c.key === m.key)?.name ?? ""),
                    turn: m.turn,
                  }),
                )}
              </Typography>
            ) : null,
          )}
        {next && (
          <Typography variant="hint">
            {nameMarks(
              t("pace.nextSwallow", {
                name: markName(champs.find((c) => c.key === next.key)?.name ?? ""),
                turn: next.turn,
              }),
            )}
          </Typography>
        )}
      </Stack>
    );

  return (
    <Stack spacing={CONTROLS.gap.wrap} sx={{ minWidth: 0 }}>
      <Stack
        direction="row"
        sx={{ alignItems: "center", gap: CONTROLS.gap.toolbar, flexWrap: "wrap" }}
      >
        <ValueRow<PaceView>
          bare
          label={t("pace.viewLabel")}
          value={view}
          onChange={setView}
          // In the card the words do not fit beside the rest: glyphs, named
          // on hover. The window has the room and keeps the words.
          options={[
            {
              value: "damage",
              label: t("pace.viewDamage"),
              icon: onPopOut && <LocalFireDepartmentRounded fontSize="small" />,
            },
            {
              value: "healing",
              label: t("pace.viewHealing"),
              icon: onPopOut && <FavoriteRounded fontSize="small" />,
            },
            {
              value: "turns",
              label: t("pace.viewTurns"),
              icon: onPopOut && <SpeedRounded fontSize="small" />,
            },
          ]}
        />
        {view !== "turns" && (
          <ChoiceChip
            ariaLabel={t("pace.whoLabel")}
            label={whoNow == null ? t("pace.team") : champs[whoNow]!.name}
            value={whoNow == null ? "team" : String(whoNow)}
            options={[
              { key: "team", label: t("pace.team") },
              ...champs.map((c, i) => ({ key: String(i), label: c.name })),
            ]}
            onPick={(k) => setWho(k === "team" ? null : Number(k))}
          />
        )}
        {kind != null && (
          <FlagTile
            label={t("pace.whole")}
            detail={t("pace.wholeDetail")}
            on={whole}
            onClick={() => setWhole((v) => !v)}
          >
            <LastPageRounded fontSize="small" />
          </FlagTile>
        )}
        {onPopOut && (
          <>
            <Box sx={{ flex: 1 }} />
            <IconLabel label={t("pace.popOut")}>
              <Button aria-label={t("pace.popOut")} onClick={onPopOut}>
                <OpenInNewRounded fontSize="small" />
              </Button>
            </IconLabel>
          </>
        )}
      </Stack>
      {/* The readout is part of the chart, as in a damage meter: a panel in
          the plot's corner away from the pointer, saying what the line says
          at the turn under it. Not a hover: it moves with nothing, covers
          nothing the pointer is on, and goes when the pointer leaves. */}
      <Box ref={boxRef} sx={{ width: "100%", minWidth: 0, position: "relative" }}>
        {hovered != null && (
          <Box
            data-testid="pace-readout"
            sx={{
              position: "absolute",
              top: 0,
              ...(hover != null && x(hover) > W / 2 ? { left: PAD.l } : { right: PAD.r }),
              pointerEvents: "none",
              bgcolor: "background.paper",
              border: CONTROLS.hairline,
              borderColor: "divider",
              borderRadius: CONTROLS.badgeRadius,
              px: CONTROLS.pad.tight,
              py: CONTROLS.gap.wrap,
              zIndex: 1,
            }}
          >
            {plate}
          </Box>
        )}
        {preEnd === 0 && (
          <Typography
            data-testid="pace-empty"
            variant="hint"
            sx={{
              position: "absolute",
              inset: 0,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              pointerEvents: "none",
            }}
          >
            {t("battle.noMovesYet")}
          </Typography>
        )}
        <Box
          component="svg"
          role="img"
          aria-label={t("pace.graphLabel")}
          viewBox={`0 0 ${W} ${H}`}
          sx={{ width: "100%", height: H, display: "block" }}
          onMouseMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const sx = ((e.clientX - r.left) / r.width) * W;
            setHover(Math.max(0, Math.round(((sx - PAD.l) / (W - PAD.l - PAD.r)) * maxTurn)));
          }}
          onMouseLeave={() => setHover(null)}
        >
          {[0, 0.5, 1].map((f) => (
            <g key={f}>
              <line
                x1={PAD.l}
                x2={W - PAD.r}
                y1={y(top * f)}
                y2={y(top * f)}
                stroke={PALETTE_VAR.divider}
                strokeWidth={CONTROLS.hairline}
              />
              <text
                x={PAD.l - 4}
                y={y(top * f)}
                textAnchor="end"
                dominantBaseline="middle"
                {...mono}
              >
                {view === "turns" ? Math.round(top * f) : fmtNum(top * f)}
              </text>
            </g>
          ))}
          {[0, 0.25, 0.5, 0.75, 1].map((f) => (
            <text key={f} x={x(maxTurn * f)} y={H - 4} textAnchor="middle" {...mono}>
              {Math.round(maxTurn * f)}
            </text>
          ))}
          {forms.map((f, i) => {
            const to = forms[i + 1]?.turn ?? maxTurn;
            return (
              <g key={`form${i}`} data-testid="pace-form">
                {i % 2 === 1 && (
                  <rect
                    x={x(f.turn)}
                    y={PAD.t}
                    width={Math.max(0, x(to) - x(f.turn))}
                    height={H - PAD.t - PAD.b}
                    fill={withAlpha(ink, 0.06)}
                  />
                )}
                {x(to) - x(f.turn) > 24 && (
                  <text x={x(f.turn) + 2} y={PAD.t + 8} {...mono}>
                    {CHIMERA_FORM_LABEL[f.form]}
                  </text>
                )}
              </g>
            );
          })}
          {phases.map((p, i) => (
            <g key={`${p.kind}${p.turn}`}>
              <line
                x1={x(p.turn)}
                x2={x(p.turn)}
                y1={PAD.t}
                y2={H - PAD.b}
                stroke={PALETTE_VAR.error}
                strokeOpacity={0.5}
                strokeDasharray="2 2"
              />
              <text
                data-testid="pace-phase"
                x={phaseAt[i]!.x}
                y={H - PAD.b - 3 - phaseAt[i]!.row * (CONTROLS.microFont + 3)}
                textAnchor={phaseAt[i]!.end ? "end" : "start"}
                {...mono}
                fill={PALETTE_VAR.errorLight}
              >
                {p.label}
              </text>
            </g>
          ))}
          {next && (
            <g data-testid="pace-next">
              <line
                x1={x(next.turn)}
                x2={x(next.turn)}
                y1={PAD.t + 8}
                y2={H - PAD.b}
                stroke={colourOf(Math.max(0, series.keys.indexOf(next.key)))}
                strokeOpacity={0.6}
                strokeDasharray="1 3"
              />
              <circle
                cx={x(next.turn)}
                cy={PAD.t + 4}
                r={4}
                fill="none"
                stroke={colourOf(Math.max(0, series.keys.indexOf(next.key)))}
                strokeWidth={1.5}
              />
            </g>
          )}
          {series.marks.map((m, i) =>
            m.kind === "next" ? null : m.kind === "round" ? (
              <line
                key={i}
                x1={x(m.turn)}
                x2={x(m.turn)}
                y1={PAD.t}
                y2={H - PAD.b}
                stroke={ink}
                strokeOpacity={0.5}
                strokeDasharray="1 2"
              />
            ) : (
              <line
                key={i}
                x1={x(m.turn)}
                x2={x(m.turn)}
                y1={PAD.t}
                y2={H - PAD.b}
                stroke={colourOf(Math.max(0, series.keys.indexOf(m.key)))}
                strokeOpacity={m.kind === "swallowed" ? 0.8 : 0.5}
                strokeDasharray={m.kind === "back" ? "3 2" : undefined}
              />
            ),
          )}
          {view === "turns" ? (
            tpb.map((p) => {
              const turn = turnOfBossTurn(series, p.boss) ?? 0;
              const prev = turnOfBossTurn(series, p.boss - 1) ?? 0;
              return (
                <rect
                  key={p.boss}
                  x={x(prev)}
                  y={y(p.turns)}
                  width={Math.max(1, x(turn) - x(prev) - 1)}
                  height={Math.max(0, H - PAD.b - y(p.turns))}
                  fill={withAlpha(line, 0.55)}
                />
              );
            })
          ) : (
            <>
              {whoNow == null &&
                champs.map((c, i) => (
                  <path
                    key={c.key}
                    d={path(pts.map((p) => [p.turn, p[field][i] ?? 0]))}
                    fill="none"
                    stroke={colourOf(i)}
                    strokeOpacity={0.45}
                    strokeWidth={1}
                  />
                ))}
              <path
                d={path(pts.map((p) => [p.turn, sumOf(p[field], whoNow)]))}
                fill="none"
                stroke={whoNow == null ? line : colourOf(whoNow)}
                strokeWidth={2}
              />
              {pre.length > 1 && (
                <path
                  data-testid="pace-played"
                  d={path(pre.map((p) => [p.turn, sumOf(p[field], whoNow)]))}
                  fill="none"
                  stroke={whoNow == null ? line : colourOf(whoNow)}
                  strokeOpacity={0.4}
                  strokeWidth={2}
                />
              )}
            </>
          )}
          {guess != null && (
            <>
              <path
                data-testid="pace-band"
                d={`${path(guess.line.map((g) => [g.turn, g.hi]))} L${[...guess.line]
                  .reverse()
                  .map((g) => `${x(g.turn).toFixed(1)} ${y(g.lo).toFixed(1)}`)
                  .join(" L")} Z`}
                fill={withAlpha(line, 0.12)}
                stroke="none"
              />
              <path
                d={path(guess.line.map((g) => [g.turn, g.v]))}
                fill="none"
                stroke={whoNow == null ? line : colourOf(whoNow)}
                strokeWidth={2}
                strokeDasharray="5 4"
              />
              <line
                x1={x(guess.end)}
                x2={x(guess.end)}
                y1={PAD.t}
                y2={H - PAD.b}
                stroke={PALETTE_VAR.warning}
                strokeOpacity={0.6}
                strokeDasharray="2 3"
              />
            </>
          )}
          {hovered != null && (
            <line
              x1={x(ahead?.turn ?? hovered.turn)}
              x2={x(ahead?.turn ?? hovered.turn)}
              y1={PAD.t}
              y2={H - PAD.b}
              stroke={ink}
              strokeOpacity={0.4}
            />
          )}
        </Box>
      </Box>
      {kind != null &&
        (() => {
          // One short line, right-aligned and as wide
          // as the widest figures, so it never moves as they change; held
          // in place while there is no guess. The turn it ends on is the
          // dotted line on the graph, and named in the hover.
          const g = guessAll?.line[guessAll.line.length - 1];
          const turn = Math.round(guessAll?.end ?? 0);
          const widest = t("pace.guessEnd", { v: "8888.8M", lo: "8888.8M", hi: "8888.8M" });
          return (
            <Box sx={{ alignSelf: "flex-end", display: "grid", justifyItems: "end" }}>
              <Typography
                variant="hint"
                aria-hidden
                sx={{ ...NUM, gridArea: "1 / 1", visibility: "hidden" }}
              >
                {widest}
              </Typography>
              <Box sx={{ gridArea: "1 / 1", visibility: g == null ? "hidden" : "visible" }}>
                <Explainer
                  wrap
                  tip={
                    guessAll?.endBoss != null
                      ? // name-mark-allow: a boss turn's number
                        t("pace.guessEndAtBoss", { turn, boss: guessAll.endBoss })
                      : t("pace.guessEndAt", { turn })
                  }
                >
                  <Typography variant="hint" sx={NUM} data-testid="pace-end">
                    {g != null &&
                      t("pace.guessEnd", { v: fmtNum(g.v), lo: fmtNum(g.lo), hi: fmtNum(g.hi) })}
                  </Typography>
                </Explainer>
              </Box>
            </Box>
          );
        })()}
    </Stack>
  );
}

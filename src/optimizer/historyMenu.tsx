// The optimizer's run history, as a control: the button beside the champion
// picker and the list behind it. Picking a row puts
// that run back — champion, settings and results — and every row can be
// removed on its own; the list as a whole can be cleared. What lands in the
// list, and how many rows it keeps, is decided in `history.ts` and the store,
// not here.
//
// A row can also be LOCKED: a pinned run outlives the
// cap, survives Clear all, and refuses its own ✕ until it is unlocked. The
// store enforces all three — this file only draws the state and offers the
// toggle, so a locked run is safe even from a caller that assembles its own
// id list.
//
// The list itself is a `PickMenu` of `PickMenuRow`s (components.tsx): this
// was the surface the shared row was drawn FROM, and it now reads it back, so
// the history, the fight seed, the archive and the config menu cannot drift
// apart again.

import { useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ArrowDropDownRounded from "@mui/icons-material/ArrowDropDownRounded";
import HistoryRounded from "@mui/icons-material/HistoryRounded";
import GroupOffRounded from "@mui/icons-material/GroupOffRounded";
import LockOpenRounded from "@mui/icons-material/LockOpenRounded";
import LockRounded from "@mui/icons-material/LockRounded";
import PauseRounded from "@mui/icons-material/PauseRounded";
import {
  PickMenu,
  PickMenuFooterRow,
  PickMenuRow,
  slotButtonSx,
  StatusMark,
  TipContent,
  UNNAMED_TEXT,
  whenLabel,
  WhenTip,
  useConfirm,
  type PickAction,
  BinIcon,
  Explainer,
  markName,
  nameMarks,
} from "../components";
import { CONTROLS } from "../theme";
import { champHit } from "../heroKind";
import { useFold, useT } from "../i18n";
import type { RosterChamp } from "../api";
import { FaceStrip } from "../rosterPicker";
import { useChampFaces } from "../champFacesContext";
import { ownSourceOf } from "../faceCard";
import { TheorycraftTag } from "./configBar";
import { type RunHistoryRow } from "./history";
import { MenuIcon } from "../menuIcons";

/* What a history row says under the name is the setup it searched for —
   `row.meta.summary`, read straight. It used to also carry the age and the
   build count, dot-joined into one four-fact line ("today, 11:40 AM · 3
   builds · eHP + Damage · 4 Savage") that ran past the row's width and read
   as machine output. Both have a COLUMN of their own
   on the shared row now, which is what makes them scannable down the list. */

export function HistoryButton({
  rows,
  champOf,
  busy,
  onPick,
  onDelete,
  onSetLocked,
  teamGone,
}: {
  /** Newest first, as the store lists them. */
  rows: RunHistoryRow[];
  /** The roster row for a champion id (null = no longer on the account). */
  champOf: (championId: number) => RosterChamp | null;
  /** Whether a stored team id no longer answers — the team was deleted
   *  since the run. The row keeps its faces (the run stored the member ids)
   *  and says so in words, the way a gone champion does; picking it still
   *  rebuilds the subject from the run. Absent = never gone. */
  teamGone?: (teamId: string) => boolean;
  /** A run is going: putting an old one back would swap the settings under
   *  it, so picking rests — removing does not. */
  busy: boolean;
  onPick: (row: RunHistoryRow) => void;
  onDelete: (ids: string[]) => void;
  /** Pin / unpin one run. The store decides what a pin protects. */
  onSetLocked: (id: string, locked: boolean) => void;
}) {
  const t = useT();
  const faces = useChampFaces();
  const [menuAt, setMenuAt] = useState<HTMLElement | null>(null);
  const [query, setQuery] = useState("");
  // The clock every row's age is measured against, taken once per opening.
  // Re-reading it per row would let a list straddling midnight call one run
  // "today" and an older one "today" as well; taken once, the whole list
  // agrees, and re-opening the menu is what refreshes it.
  const [nowMs, setNowMs] = useState(() => Date.now());
  const confirm = useConfirm();
  // Folded for the ACTIVE language: `toLowerCase()` maps Turkish I → ı, so a
  // reader typing the word printed on a row would not match the row.
  const fold = useFold();
  const q = fold(query.trim());
  const shown =
    q === ""
      ? rows
      : rows.filter((r) => {
          const name = fold(
            r.meta.team?.teamName ?? r.meta.championName ?? champOf(r.championId)?.name ?? "",
          );
          if (name.includes(q) || fold(r.meta.summary).includes(q)) return true;
          // A champion's run is found by her id too (`champHit`).
          const own = r.meta.team ? null : champOf(r.championId);
          if (
            !r.meta.team &&
            champHit(q, fold, {
              names: [own?.shortName],
              typeId: own?.typeId,
              ids: [r.championId],
            })
          )
            return true;
          // A team row is found by ANY member's name, whether or not she is
          // among the faces or the summary's own "+N"
          // — "which run had Kael in it" is the question being
          // asked, and a member the row had no ROOM to show is still a member
          // it ran. The roster is the fallback for a row stored before the
          // member names were: the id is always there.
          return (r.meta.team?.members ?? []).some((m) => {
            const c = champOf(m.heroId);
            return champHit(q, fold, {
              names: [m.name ?? c?.name, c?.shortName],
              typeId: c?.typeId,
              ids: [m.heroId],
            });
          });
        });
  const close = () => {
    setMenuAt(null);
    setQuery("");
  };
  /** One row: it is a whole run — results included — so it asks first, like
   *  every delete of a saved thing does. */
  const askRemove = async (row: RunHistoryRow, name: string) => {
    if (
      await confirm({
        title: t("history.removeRunTitle"),
        // `teamHistorySummary` is empty for a team the portraits show whole,
        // and "{name} · . Its results go with it." is not a sentence. Two
        // keys rather than a spliced separator, so a translator owns both.
        detail: row.meta.summary
          ? nameMarks(
              t("history.removeRunDetail", { name: markName(name), detail: row.meta.summary }),
            )
          : nameMarks(t("history.removeRunDetailPlain", { name: markName(name) })),
        action: t("common.remove"),
      })
    )
      onDelete([row.id]);
  };
  const clearable = rows.filter((r) => !r.locked);
  const lockedCount = rows.length - clearable.length;
  /** Clear all takes the UNLOCKED runs. The store would refuse the locked
   *  ones anyway, but the dialog has to say so up front — a count that does
   *  not match what disappears reads as a bug. With nothing but pins left
   *  there is nothing to ask about. */
  const askClear = async () => {
    const n = clearable.length;
    if (n === 0) return;
    const detail =
      lockedCount === 0
        ? t("history.clearDetail", { n })
        : t("history.clearDetailKept", { n, kept: lockedCount });
    if (
      await confirm({
        title: t("history.clearTitle"),
        detail,
        action: t("common.clear"),
      })
    )
      onDelete(clearable.map((r) => r.id));
  };

  return (
    <>
      <Explainer
        tip={
          <TipContent
            lead={
              rows.length === 0
                ? t("history.tipLeadEmpty")
                : t("history.tipLead", { n: rows.length })
            }
            points={[t("history.tipPickRow")]}
          />
        }
      >
        <Button
          aria-label={t("history.buttonLabel")}
          onClick={(e) => {
            setNowMs(Date.now());
            setMenuAt(e.currentTarget);
          }}
          endIcon={<ArrowDropDownRounded />}
          sx={{
            ...slotButtonSx(CONTROLS.slots.optimizerHistory),
            height: CONTROLS.buttonHeight,
          }}
        >
          <HistoryRounded fontSize="small" />
        </Button>
      </Explainer>

      <PickMenu
        anchorEl={menuAt}
        open={menuAt != null}
        onClose={close}
        rowCount={rows.length}
        filter={{
          value: query,
          onChange: setQuery,
          placeholder: t("history.filterPlaceholder"),
          noMatch: shown.length === 0,
          // Filtered to one row, Enter takes it — what the fingers already do.
          onEnter: () => {
            const only = shown[0];
            if (shown.length === 1 && only && !busy) {
              close();
              onPick(only);
            }
          },
        }}
        empty={{ title: t("history.noRunsYet"), detail: t("history.noRunsYetDetail") }}
        noMatch={{ title: t("history.noRunMatches"), detail: t("history.noRunMatchesDetail") }}
        footer={
          rows.length > 0 && (
            <PickMenuFooterRow
              icon={<MenuIcon of="clearHistory" />}
              destructive
              // Every run pinned: there is nothing this could take.
              disabled={clearable.length === 0}
              label={t("history.clearHistoryItem")}
              detail={
                clearable.length === 0
                  ? t("history.clearAllLocked", { n: rows.length })
                  : lockedCount > 0
                    ? t("history.clearRemovesKeeps", { n: clearable.length, kept: lockedCount })
                    : t("history.clearRemovesAll", { n: rows.length })
              }
              onClick={() => {
                close();
                void askClear();
              }}
            />
          )
        }
      >
        {shown.map((row) => {
          // A TEAM row names the team and shows its
          // members' portraits; a champion row names her and shows hers.
          const team = row.meta.team;
          const champ = team ? null : champOf(row.championId);
          // The champion left the account since. There is no NAME to show, so
          // the row says that in words — it used to print `#60`, a stored id
          // that answers no question the user has.
          // The id still travels, in the row's hover, where evidence belongs.
          const gone = !team && !champ && row.meta.championName == null;
          // The team was deleted since. Its name is still stored and is how
          // the run is remembered, so the row KEEPS it — unlike a gone
          // champion, who has no name left — and wears a mark that says the
          // team itself is gone; picking the row still rebuilds it.
          const teamIsGone = team != null && teamGone != null && teamGone(team.teamId);
          const name = team
            ? team.teamName
            : (champ?.name ?? row.meta.championName ?? t("champion.gone"));
          const when = whenLabel(t, row.finishedMs, nowMs);
          const actions: PickAction[] = [
            {
              // The pin. Locking is deliberately NOT guarded by `busy`: it
              // changes nothing about the running search, and wanting to save
              // a run you are about to replace is exactly a mid-run thought.
              icon: row.locked ? (
                <LockRounded fontSize="small" color="primary" />
              ) : (
                <LockOpenRounded fontSize="small" />
              ),
              label: row.locked
                ? t("history.unlockRunOf", { name: markName(name) })
                : t("history.lockRunOf", { name: markName(name) }),
              detail: row.locked
                ? t("history.unlockRunDetail")
                : t("history.lockRunDetail", { clear: t("history.clearHistoryItem") }),
              onClick: () => onSetLocked(row.id, !row.locked),
            },
            {
              // A locked row's bin is disabled rather than hidden, so the
              // control keeps its place and the hover can say WHY.
              icon: <BinIcon fontSize="small" />,
              label: t("history.removeNameFromHistory", { name: markName(name) }),
              destructive: true,
              detail: row.locked ? t("history.lockedMarkDetail") : undefined,
              disabled: row.locked,
              onClick: () => void askRemove(row, name),
            },
          ];
          return (
            <PickMenuRow
              key={row.id}
              disabled={busy}
              onClick={() => {
                close();
                onPick(row);
              }}
              faces={
                team ? (
                  // The team's own faces: what a team run WAS is
                  // who was in it, and the portraits say that faster than the
                  // detail line repeating their names.
                  // Known team: each face is her copy with that team's
                  // saved gear (Saved | Now).
                  <FaceStrip
                    champs={team.members.map((m) => champOf(m.heroId) ?? null)}
                    sourceOf={ownSourceOf((f) =>
                      f.id != null && faces ? faces.teamSaved(team.teamId, f.id) : null,
                    )}
                  />
                ) : champ ? (
                  <FaceStrip named champs={[champ]} sourceOf={ownSourceOf()} />
                ) : (
                  <HistoryRounded fontSize="small" />
                )
              }
              title={
                // Plain text unless the subject is GONE — a wrapper span
                // around every name would sit over the row and swallow the
                // click that picks it.
                gone ? (
                  <Box component="span" sx={UNNAMED_TEXT}>
                    {name}
                  </Box>
                ) : (
                  `${name}${champ && champ.empower > 0 ? ` +${champ.empower}` : ""}`
                )
              }
              /* No "team" badge beside the name any more: five portraits
                 already say team, and the badge was buying the name nothing
                 while costing it 44px. WHAT THE RUN
                 WAS goes in the status track, as MARKS — a glyph each with
                 the word in its hover — so two of them fit the fixed track
                 where two word badges grew into the name. */
              status={
                <>
                  {/* The states of the run, as marks rather than as three
                      more dot-separated words on the detail line.
                      Each says what the run WAS; the line below
                      says what it looked for. */}
                  {!row.meta.complete && (
                    <StatusMark
                      icon={<PauseRounded />}
                      label={t("history.partialBadge")}
                      detail={t("history.partialBadgeTip")}
                      color="warning"
                    />
                  )}
                  {/* The app's ONE theorycraft mark, not a second copy of
                      it: the config list, the pieces panel, the Scenario
                      rows and the run band all draw this, so a run reads the
                      same wherever it is shown. */}
                  {row.meta.theorycraft && <TheorycraftTag />}
                  {teamIsGone && (
                    <StatusMark
                      icon={<GroupOffRounded />}
                      label={t("history.teamGone")}
                      detail={t("history.teamGoneTip")}
                    />
                  )}
                </>
              }
              detail={row.meta.summary}
              when={when.short}
              whenTip={<WhenTip ms={row.finishedMs} />}
              count={t("history.build", { n: row.meta.builds })}
              tip={name}
              tipDetail={
                gone ? t("history.goneBadgeTip") : teamIsGone ? t("history.teamGoneTip") : undefined
              }
              actions={actions}
            />
          );
        })}
      </PickMenu>
    </>
  );
}

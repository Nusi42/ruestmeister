// The "Copy X from team…" chip — ONE scaffold for the copy surfaces (plan,
// battle goal rules, swap rules), so the source filter, the confirm
// and the tip cannot drift. Replacing non-empty content is a big removal in
// docs/ui-rules.md's sense and asks first, the same way everywhere; what gets cloned
// stays the host's business (`onCopy`). The source is picked from the app's
// one team list (`TeamPickMenu`), faces and all.

import { useState } from "react";
import type { RosterChamp } from "./api";
import { ChoiceChip } from "./choiceChip";
import { useConfirm, type PickAction } from "./components";
import { useT } from "./i18n";
import type { Teams } from "./optimizer/model";
import { TeamPickMenu } from "./optimizer/teamMode";
import type { FieldedTeam, PlansDoc } from "./plans";

/** What a copy chip picks from: every team in its fielded form, and the
 *  stored teams and roster its list draws them with. */
export type CopySources = {
  doc: PlansDoc;
  teams: Teams;
  champOf: (heroId: number) => RosterChamp | null;
};

/** The chip and its team list — the source pick every copy surface opens.
 *  Draws nothing while `from` is empty. */
export function TeamSourceChip({
  sources,
  from,
  label,
  ariaLabel,
  tip,
  onPick,
  rowExtra,
}: {
  sources: CopySources;
  /** The teams offered, each with something to copy. */
  from: FieldedTeam[];
  label: string;
  ariaLabel: string;
  tip: string;
  onPick: (src: FieldedTeam) => void;
  /** The row's hover detail and its second verbs; `close` shuts the list. */
  rowExtra?: (
    src: FieldedTeam,
    close: () => void,
  ) => { reason?: string; actions?: PickAction[] } | null;
}) {
  const [at, setAt] = useState<HTMLElement | null>(null);
  if (from.length === 0) return null;
  const byId = new Map(from.map((l) => [l.id, l]));
  const close = () => setAt(null);
  return (
    <>
      <ChoiceChip ariaLabel={ariaLabel} label={label} tip={tip} onOpen={setAt} open={at != null} />
      {at && (
        <TeamPickMenu
          anchorEl={at}
          onClose={close}
          teams={sources.teams}
          champOf={sources.champOf}
          ids={from.map((l) => l.id)}
          onPick={(id) => {
            const src = byId.get(id);
            if (src) onPick(src);
          }}
          rowExtra={
            rowExtra &&
            ((id) => {
              const src = byId.get(id);
              return src ? rowExtra(src, close) : null;
            })
          }
        />
      )}
    </>
  );
}

export function CopyFromTeamChip({
  sources,
  selfId,
  chipLabel,
  chipAria,
  confirmTitle,
  hasContent,
  detail,
  tip,
  targetNonEmpty,
  confirmText,
  onCopy,
}: {
  sources: CopySources;
  selfId: string;
  /** The chip's own text, and the confirm's, each a WHOLE sentence from the
   *  host's catalog. They used to be built here around a noun ("plan",
   *  "rules"), which a translator cannot reorder — see docs/ssot.md, SSOT #3.
   *  `chipAria` is the same name without the menu ellipsis, for the reader. */
  chipLabel: string;
  chipAria: string;
  confirmTitle: string;
  /** A team with nothing of X to offer is not a source. */
  hasContent: (l: FieldedTeam) => boolean;
  /** What the team offers (a count, a summary), in its row's hover. */
  detail?: (l: FieldedTeam) => string;
  tip: string;
  /** True = this team has X to lose, so the replace asks first. */
  targetNonEmpty: boolean;
  /** Overrides the generic confirm wording where the host has more to say
   *  (the team face names what stays behind). */
  confirmText?: (src: FieldedTeam) => { title: string; detail: string };
  onCopy: (src: FieldedTeam) => void;
}) {
  const t = useT();
  const confirm = useConfirm();
  return (
    <TeamSourceChip
      sources={sources}
      from={sources.doc.fieldedTeams.filter((l) => l.id !== selfId && hasContent(l))}
      ariaLabel={chipAria}
      label={chipLabel}
      tip={tip}
      rowExtra={detail && ((l) => ({ reason: detail(l) }))}
      onPick={(src) => {
        void (async () => {
          const text = confirmText?.(src) ?? {
            title: confirmTitle,
            detail: t("plan.copy.confirmDetail", { name: src.name }),
          };
          if (targetNonEmpty && !(await confirm({ ...text, action: t("plan.copy.confirmAction") })))
            return;
          onCopy(src);
        })();
      }}
    />
  );
}

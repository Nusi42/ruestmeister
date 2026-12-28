// Saving a line or group as a TEMPLATE (condTemplates.ts): the name dialog
// a line's menu opens. Copying one back in is the palette's Templates family.

import { useMemo, useState, type ReactNode } from "react";
import { MenuRow, NameDialog, markName } from "./components";
import { changeCondTemplates, useCondTemplates } from "./condTemplateStore";
import { newTemplate, putTemplate, renameTemplate, type CondTemplate } from "./condTemplates";
import { usePlanT } from "./champTile";
import { useT, type TranslateFn } from "./i18n";
import { MenuIcon } from "./menuIcons";
import { termLabel, type CondTerm, type NamedCond } from "./plans";
import { useApp } from "./state";

/** "Save as template…" in a menu: a line's, a group's or a whole
 *  condition's, each the same row. */
export function saveTemplateRow(t: TranslateFn, key: string, onClick: () => void): ReactNode {
  return (
    <MenuRow
      key={key}
      icon={<MenuIcon of="saveTemplate" />}
      label={t("cond.template.saveAs")}
      detail={t("cond.template.saveAsDetail", {
        add: t("cond.add.label"),
        family: t("cond.family.templates"),
      })}
      onClick={onClick}
    />
  );
}

/** A board's "Save as template…": `open` asks a name for a line, a group or
 *  a whole condition (`NamedCtx.onTemplate`), and `dialog`, rendered once
 *  by the board, is that question while it is asked. */
export function useTemplateSaver(named: readonly NamedCond[]): {
  open: (term: CondTerm) => void;
  dialog: ReactNode;
} {
  const [term, setTerm] = useState<CondTerm | null>(null);
  return {
    open: setTerm,
    dialog: term && <SaveTemplateDialog term={term} named={named} onClose={() => setTerm(null)} />,
  };
}

/** Names `term` and keeps it as a template of the viewed account. A name
 *  already taken overwrites that template, keeping its place in the list. */
export function SaveTemplateDialog({
  term,
  named,
  onClose,
}: {
  term: CondTerm;
  named: readonly NamedCond[];
  onClose: () => void;
}) {
  const t = usePlanT();
  const { viewAccount } = useApp();
  const list = useCondTemplates();
  const names = useMemo(() => list.map((x) => x.name), [list]);
  // A line opens with its own words; a group gets a suggested name.
  const initial = term.t === "group" ? "" : termLabel(t, term, named);
  // What would be kept does not hang on the name: a named line whose
  // definition is gone refuses every name alike.
  const keepable = useMemo(() => newTemplate("", term, named) != null, [term, named]);
  return (
    <NameDialog
      label={t("cond.template.name")}
      kind="condition"
      initial={initial}
      taken={names}
      action={(name) =>
        names.includes(name.trim()) ? t("cond.template.overwrite") : t("cond.template.save")
      }
      helper={() => t("cond.template.saveHelper")}
      refusal={keepable ? undefined : t("cond.template.cannotKeep")}
      failed={t("cond.template.saveFailed")}
      onSubmit={(name) => {
        const made = newTemplate(name, term, named);
        // No account to keep it for: said as failed, never closed as kept.
        if (!viewAccount || !made) return Promise.reject(new Error("nothing kept"));
        return changeCondTemplates(viewAccount, (cur) => putTemplate(cur, made));
      }}
      onClose={onClose}
    />
  );
}

/** Names a template anew. A name another template has takes its place. */
export function RenameTemplateDialog({
  template,
  onClose,
}: {
  template: CondTemplate;
  onClose: () => void;
}) {
  const t = useT();
  const { viewAccount } = useApp();
  const list = useCondTemplates();
  const others = useMemo(
    () => list.filter((x) => x.id !== template.id).map((x) => x.name),
    [list, template.id],
  );
  return (
    <NameDialog
      label={t("cond.template.name")}
      kind="condition"
      initial={template.name}
      taken={others}
      action={(name) =>
        others.includes(name.trim()) ? t("cond.template.overwrite") : t("common.rename")
      }
      helper={(name) =>
        others.includes(name.trim())
          ? t("cond.template.renameOver", { name: markName(name.trim()) })
          : undefined
      }
      failed={t("cond.template.saveFailed")}
      onSubmit={(name) => {
        if (!viewAccount) return Promise.reject(new Error("nothing kept"));
        return changeCondTemplates(viewAccount, (cur) => renameTemplate(cur, template.id, name));
      }}
      onClose={onClose}
    />
  );
}

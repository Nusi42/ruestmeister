// Condition TEMPLATES: a line or a group kept under a name, for any team of
// the account to take a COPY of (copies, never links —
// a team's lines stay its own; a link to share between lines of ONE team is
// a named condition). Stored per account, as saved filters are: a template
// may name the account's own champions.
//
// The stored document is `{ v, list }` in the `condTemplates` store family;
// `decodeCondTemplates` is its ONE loader (docs/stored-data.md).

import { uid } from "./model";
import {
  freshTermIds,
  guardCondTerm,
  inlineRef,
  mapRefs,
  refsIn,
  type CondTerm,
  type NamedCond,
} from "./plans";

/** One template: its name, and the line or group it copies. */
export type CondTemplate = { id: string; name: string; term: CondTerm };

/** The stored document's version. v1 is the first shape. */
export const TEMPLATES_VERSION = 1;
const VERSION = TEMPLATES_VERSION;

/** The stored document: every template of the account, oldest first. */
export type CondTemplates = { v: typeof VERSION; list: CondTemplate[] };

export const NO_TEMPLATES: CondTemplates = { v: VERSION, list: [] };

/** THE loader of the stored document, shape-guarded: a template whose line
 *  does not read falls away; nothing stored, or a version this build does
 *  not know, reads as none. */
export function decodeCondTemplates(raw: unknown): CondTemplates {
  const doc = raw as { v?: unknown; list?: unknown } | null;
  if (doc == null || typeof doc !== "object" || doc.v !== VERSION || !Array.isArray(doc.list))
    return NO_TEMPLATES;
  const out: CondTemplate[] = [];
  for (const x of doc.list as Partial<CondTemplate>[]) {
    if (x == null || typeof x.id !== "string" || typeof x.name !== "string") continue;
    const term = guardCondTerm(x.term);
    // A template never links: a named line in it would point at one team.
    if (term && !hasRef(term)) out.push({ id: x.id, name: x.name, term });
  }
  return { v: VERSION, list: out };
}

/** Whether a named line sits anywhere in `term`. */
function hasRef(term: CondTerm): boolean {
  return term.t === "ref" || (term.t === "group" && refsIn(term).size > 0);
}

/** A line or group as a template keeps it: named lines written out (a
 *  template is read by every team, and the name is this team's), switched-
 *  off lines kept as they are. Null where a named line's name is gone. */
export function templateTerm(term: CondTerm, named: readonly NamedCond[]): CondTerm | null {
  const kept =
    term.t === "ref"
      ? inlineRef(term, named)
      : term.t === "cond"
        ? structuredClone(term)
        : mapRefs(structuredClone(term), (r) => inlineRef(r, named) ?? r);
  return kept && !hasRef(kept) ? kept : null;
}

/** A new template named `name`; null where the line cannot be kept. */
export function newTemplate(
  name: string,
  term: CondTerm,
  named: readonly NamedCond[],
): CondTemplate | null {
  const kept = templateTerm(term, named);
  return kept ? { id: uid(), name: name.trim(), term: kept } : null;
}

/** `list` with `made` kept: a name already taken is overwritten in its
 *  place, keeping that template's id; a new name goes last. */
export function putTemplate(list: readonly CondTemplate[], made: CondTemplate): CondTemplate[] {
  const at = list.findIndex((x) => x.name === made.name);
  return at < 0 ? [...list, made] : list.map((x, i) => (i === at ? { ...made, id: x.id } : x));
}

/** `list` with template `id` named `name`. A name another template has
 *  is taken over: that one goes, as a save over it would replace it. An id
 *  no longer in the list (deleted meanwhile) changes nothing — it must not
 *  take the other template with it, and hands `list` back, so nothing is
 *  saved. */
export function renameTemplate(list: CondTemplate[], id: string, name: string): CondTemplate[] {
  const to = name.trim();
  if (!list.some((x) => x.id === id)) return list;
  return list
    .filter((x) => x.id === id || x.name !== to)
    .map((x) => (x.id === id ? { ...x, name: to } : x));
}

/** `list` without template `id`. Lines already copied from it stay. */
export function deleteTemplate(list: readonly CondTemplate[], id: string): CondTemplate[] {
  return list.filter((x) => x.id !== id);
}

/** The copy a line takes from a template: fresh ids, so one template can
 *  land in a tree twice. */
export function templateCopy(t: CondTemplate): CondTerm {
  return freshTermIds(structuredClone(t.term));
}

/**
 * Condition templates (`condTemplates.ts`): the stored document reads back
 * only what a team can take, a template never links to one team's named
 * lines, and each copy taken from one has ids of its own.
 *
 * Run: `npm run test:unit`.
 */
import {
  decodeCondTemplates,
  deleteTemplate,
  newTemplate,
  putTemplate,
  renameTemplate,
  templateCopy,
  TEMPLATES_VERSION,
  type CondTemplate,
} from "./condTemplates";
import type { Cond, CondGroup, CondRef, CondTerm, NamedCond } from "./plans";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`condTemplates: ${what}`);
};

const line = (id: string): Cond => ({
  t: "cond",
  id,
  subject: { s: "self" },
  metric: { m: "hpPct" },
  cmp: "lt",
  value: { v: "lit", n: 40 },
});
const group = (id: string, terms: CondTerm[]): CondGroup => ({ t: "group", id, op: "and", terms });
const ref = (id: string, to: string): CondRef => ({ t: "ref", id, ref: to });
const named: NamedCond[] = [{ id: "n1", name: "Low", cond: group("ng", [line("nl")]) }];

const ids = (term: CondTerm): string[] =>
  term.t === "group" ? [term.id, ...term.terms.flatMap(ids)] : [term.id];

{
  ok(decodeCondTemplates(null).list.length === 0, "nothing stored reads as none");
  ok(
    decodeCondTemplates({ v: 99, list: [{ id: "a", name: "x", term: line("c") }] }).list.length ===
      0,
    "an unknown version reads as none",
  );
  const read = decodeCondTemplates({
    v: TEMPLATES_VERSION,
    list: [
      { id: "a", name: "Line", term: line("c1") },
      { id: "b", name: "Linked", term: ref("r", "n1") },
      { id: "c", name: "Deep link", term: group("g", [line("c2"), ref("r2", "n1")]) },
      { id: "d", name: "Broken", term: { t: "cond", id: "c3" } },
      { id: 5, name: "Bad id", term: line("c4") },
      { id: "e", name: "Group", term: group("g2", [line("c5")]) },
      // A group with a term that does not read, at any depth, falls away
      // whole: one term dropped would change what the group says.
      { id: "f", name: "Null in group", term: group("g3", [line("c6"), null as never]) },
      {
        id: "g",
        name: "Broken deep",
        term: group("g4", [group("g5", [{ t: "cond", id: "c7" } as never])]),
      },
    ],
  });
  ok(
    read.list.map((x) => x.id).join() === "a,e",
    `only whole lines and groups without links read back: ${read.list.map((x) => x.id).join()}`,
  );
}

{
  const fromRef = newTemplate("  Low HP  ", ref("r", "n1"), named);
  ok(fromRef != null && fromRef.term.t === "group", "a named line is written out");
  ok(fromRef?.name === "Low HP", "the name is trimmed");
  const nested = newTemplate("Mixed", group("g", [line("c"), ref("r", "n1")]), named);
  ok(
    nested != null && nested.term.t === "group" && !nested.term.terms.some((x) => x.t === "ref"),
    "a named line inside a group is written out too",
  );
  ok(newTemplate("Gone", ref("r", "missing"), named) == null, "a gone name keeps nothing");
  ok(
    newTemplate("Gone deep", group("g", [ref("r", "missing")]), named) == null,
    "a gone name inside a group keeps nothing",
  );
}

{
  const tpl: CondTemplate = {
    id: "t",
    name: "Pair",
    term: group("g", [line("c1"), group("g2", [line("c2")])]),
  };
  const a = templateCopy(tpl);
  const b = templateCopy(tpl);
  const all = [...ids(tpl.term), ...ids(a), ...ids(b)];
  ok(new Set(all).size === all.length, "every copy has ids of its own");
  ok(
    tpl.term.t === "group" && tpl.term.terms[0].id === "c1",
    "taking a copy leaves the template as it is",
  );
}

{
  const a: CondTemplate = { id: "a", name: "Low HP", term: line("c1") };
  const b: CondTemplate = { id: "b", name: "Fast", term: line("c2") };
  const over = putTemplate([a, b], { id: "new", name: "Low HP", term: line("c3") });
  ok(
    over.length === 2 && over[0].id === "a" && over[0].term.id === "c3",
    "saving over a name keeps its place and id, with the new line",
  );
  ok(
    putTemplate([a], b)
      .map((x) => x.id)
      .join() === "a,b",
    "a new name goes last",
  );
  const moved = renameTemplate([a, b], "b", "  Quick ");
  ok(moved[1].name === "Quick" && moved[0].name === "Low HP", "a rename trims and changes one");
  const taken = renameTemplate([a, b], "b", "Low HP");
  ok(taken.length === 1 && taken[0].id === "b", "a rename onto another's name takes its place");
  const both = [a, b];
  ok(
    renameTemplate(both, "gone", "Low HP") === both,
    "renaming a template deleted meanwhile changes nothing, the namesake included",
  );
}

{
  const list: CondTemplate[] = [
    { id: "a", name: "A", term: line("c1") },
    { id: "b", name: "B", term: line("c2") },
  ];
  const left = deleteTemplate(list, "a");
  ok(left.length === 1 && left[0].id === "b", "a deleted template goes, the others stay");
  ok(deleteTemplate(list, "x").length === 2, "deleting an unknown id keeps every template");
}

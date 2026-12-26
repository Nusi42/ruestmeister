/**
 * `champHit`, the one champion search: a name (long or short) by its folded
 * text, a number by the instance id, the type id or the kind's base id.
 *
 * Run: `npm run test:unit`. Plain asserts, no framework. Ids are made up.
 */
import { champHit, HERO_DIV } from "./heroKind";

function ok(cond: unknown, what: string) {
  if (!cond) throw new Error(`heroKind: ${what}`);
}

const fold = (s: string) => s.toLocaleLowerCase();
const base = 123 * HERO_DIV;
const champ = { names: ["Long Name", "Short"], typeId: base + 6, ids: [4242] };

ok(champHit("", fold, champ), "an empty search matches everyone");
ok(champHit("long", fold, champ), "the long name");
ok(champHit("shor", fold, champ), "the short name");
ok(champHit("4242", fold, champ), "the instance id");
ok(champHit(String(base + 6), fold, champ), "the type id");
ok(champHit(String(base), fold, champ), "the kind's base id");
ok(!champHit("42", fold, champ), "a number matches a whole id, never part of one");
ok(!champHit("other", fold, champ), "a name she does not have");
ok(champHit("7", fold, { names: ["Agent 7"] }), "a number still matches a name that carries it");

/**
 * `foldForSearch`: the game's invisible and typographic characters read as
 * their plain forms; language letters stay as typed.
 *
 * Run: `npm run test:unit`.
 */
import { champHit } from "../heroKind";
import { foldForSearch } from "./index";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`foldForSearch: ${what}`);
};
const fold = (s: string) => foldForSearch(s, "en-US");

ok(fold("Arch\u00A0mage") === "arch mage", "a non-breaking space is a space");
ok(fold("Kael\u2019s") === "kael's", "a curly apostrophe is a plain one");
ok(fold("Ma\u00ADge\u200B") === "mage", "soft hyphen and zero-width vanish");
ok(fold("A\u2011B\u2013C") === "a-b-c", "dashes are a hyphen");
ok(fold("Müller Straße") === "müller straße", "umlauts and ß stay as typed");
ok(fold("ä") !== fold("a"), "ä is not a");
const c = { names: ["Arch\u00A0mage Hellmut", "Hellmut"] };
ok(champHit(fold("arch mage"), fold, c), "a typed space finds the game's non-breaking one");
ok(champHit(fold("hellm"), fold, c), "the short name matches");

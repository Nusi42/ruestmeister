/**
 * A champion's display name: the game's break marker (SSOT `breakSymbol`) becomes a plain
 * space, so a name that wraps breaks where the game's renderer would.
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import gameSurface from "./gameSurface";
import { shortName } from "./stats";

const MARK = gameSurface.staticData.localization.breakSymbol;

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`heroName: ${what}`);
};

const name = shortName({ short_name: `Miscreated${MARK}Monster`, name: "x", type_id: 1 });
ok(name === "Miscreated Monster", "the marker is a plain space, a break chance");
ok(!name.includes("\u00A0"), "no non-breaking space glues the words");

// A name stored before the marker read as a plain space (Rust's
// `clean_name` gave a non-breaking one): read back as the plain space.
ok(
  shortName({ short_name: "Catacomb\u00A0Councilor", name: "x", type_id: 1 }) ===
    "Catacomb Councilor",
  "a stored non-breaking space reads as a plain one",
);

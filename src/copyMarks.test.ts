/**
 * Copies sort by their number, not by the letters of the numeral.
 *
 * Run: `npm run test:unit`.
 */
import { compareNames, copyName, roman } from "./copyMarks";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`copyMarks: ${what}`);
};

const all = Array.from({ length: 120 }, (_, i) => copyName("Kael", i + 1));
ok(
  [...all].reverse().sort(compareNames).join() === all.join(),
  "120 copies sort by number (IX after V, XL after XXXIX)",
);
ok(roman(9) === "IX" && roman(44) === "XLIV" && roman(120) === "CXX", "numerals");
ok(copyName("Kael", null) === "Kael", "an only copy keeps her plain name");
ok(compareNames("Kael", copyName("Kael", 1)) < 0, "the plain name first");
ok(compareNames(copyName("Athel", 9), copyName("Kael", 1)) < 0, "the name before the number");
ok(compareNames("Vault X", "Vault V") > 0, "a name that only looks numbered sorts as text");

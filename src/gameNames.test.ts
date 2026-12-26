/**
 * A client stat abbreviation loses its dashes and stray dots, but keeps a
 * dot between two letters (`statShortClean`).
 *
 * Run: `npm run test:unit`.
 */
import { statShortClean } from "./gameNames";

const same = (got: string, want: string) => {
  if (got !== want) throw new Error(`${JSON.stringify(got)} !== ${JSON.stringify(want)}`);
};

same(statShortClean("K.-QT"), "KQT");
same(statShortClean("K.-DMG"), "KDMG");
same(statShortClean("K.- HEILEN"), "K HEILEN");
same(statShortClean("Lvl."), "Lvl");
same(statShortClean("C.RATE"), "C.RATE");
same(statShortClean("GSW"), "GSW");
console.log("gameNames: stat abbreviations ok");

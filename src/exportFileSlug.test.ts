/**
 * The one file-name rule every export and picture is named by
 * (`exportFileSlug` in `src/api.ts`): words stay, only what a file name
 * cannot hold goes.
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import { exportFileSlug } from "./api";

const eq = (got: string, want: string, what: string) => {
  if (got !== want) throw new Error(`exportFileSlug: ${what}: got "${got}", want "${want}"`);
};

eq(exportFileSlug("Équipe arène 2"), "Équipe arène 2", "words, spaces and accents stay");
eq(exportFileSlug('a/b\\c: d*?"<>|e'), "a_b_c_ d_e", "forbidden characters collapse to one _");
eq(exportFileSlug(" team. "), "team", "what Windows strips from the end goes");

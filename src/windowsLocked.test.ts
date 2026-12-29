/**
 * The shutdown's tick for a locked Windows has its name twice: drawn with the
 * logo and spoken with the word. Both say the same in every language.
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import { PRODUCTION_LANGUAGES, translate } from "./i18n";

for (const lang of PRODUCTION_LANGUAGES) {
  const spoken = translate(lang, "routine.shutdownEven.locked");
  const drawn = translate(lang, "routine.shutdownEven.lockedDrawn", {
    windows: translate(lang, "mark.windows"),
  });
  if (drawn !== spoken) throw new Error(`FAIL: ${lang}: drawn "${drawn}", spoken "${spoken}"`);
}

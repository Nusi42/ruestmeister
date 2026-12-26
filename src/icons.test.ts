// The picture a skill wears is the game's own statement (skill-icons.json,
// read off its skill records by scripts/sync-bundle-icons.mjs), never the kit
// order. Helicath's hero screen lists 72002 Winds of the Pit as A2 and draws
// it with 7200_s3, and 72003 Devoted Servants (A3) with 7200_s2.

import { metamorphSplit, shippedIcon, skillSpriteNames } from "./icons";
import { ITEMS } from "./resourceIcons";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`icons: ${what}`);
};

ok(skillSpriteNames(72002).join() === "7200_s3", "an A2 wears the picture the game names for it");
ok(
  metamorphSplit(86301).join() === "1,86301" && metamorphSplit(886301).join() === "2,86301",
  "a three-digit key's second body wears the digit over its five-digit id",
);
ok(
  metamorphSplit(104204).join() === "1,104204" && metamorphSplit(8104204).join() === "2,104204",
  "a four-digit key's too: over its six-digit id, not plus 800000",
);
ok(
  metamorphSplit(2214010)[0] === 1,
  "a seven-digit id leading with another digit is no second body",
);
ok(skillSpriteNames(72003).join() === "7200_s2", "and its A3 the one the game names, not s3");
ok(skillSpriteNames(72005).length === 0, "a skill the game draws no icon for gets none");
ok(shippedIcon("skill", "72002") != null, "the named picture ships");
ok(shippedIcon("skill", "500143") != null, "a mastery as a skill wears its own picture");
// The game capitalises some sprite names (7950_S1), and the disk does not
// care about case where the lookup does — the file must carry the game's own.
ok(shippedIcon("skill", "79501") != null, "a picture whose name has a capital ships under it");
// A numbered random chest wears its tier's picture, the game's chest helper's
// answer (SSOT shards._chestComment), and that picture ships.
ok(
  ITEMS.RandomChest_Silver2?.icon === "SilverRandomChest" &&
    shippedIcon("item", ITEMS.RandomChest_Silver2.icon) != null,
  "a numbered chest wears its tier's picture",
);

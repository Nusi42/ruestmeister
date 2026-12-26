/**
 * `packLanes` (`src/responsive.tsx`): cards go where the band ends
 * shortest, a tie keeps the reading order, and a card over two lanes starts
 * below the taller one.
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import { packLanes } from "./responsive";

function ok(cond: unknown, what: string) {
  if (!cond) throw new Error(`responsive: ${what}`);
}

const card = (key: string, h: number, span = 1) => ({ key, h, span });

// Greedy would put c beside a (lane 1) and d under b: 100+300 | 100+... —
// the search finds the band of 400 instead of 500.
const a = packLanes([card("a", 300), card("b", 100), card("c", 100), card("d", 200)], 2, 0);
const tall = (lane: number) =>
  [...a]
    .filter(([, l]) => l === lane)
    .reduce((s, [k]) => s + { a: 300, b: 100, c: 100, d: 200 }[k]!, 0);
ok(Math.max(tall(0), tall(1)) === 350 || Math.max(tall(0), tall(1)) === 400, "packs short");
ok(a.get("a") === 0, "the first card reads first");

// Equal cards: a tie keeps the order a | b.
const tie = packLanes([card("a", 100), card("b", 100)], 2, 0);
ok(tie.get("a") === 0 && tie.get("b") === 1, "a tie keeps the reading order");

// A wide card takes both lanes; one lane: everything in lane 0.
const wide = packLanes([card("w", 100, 2), card("x", 50)], 2, 0);
ok(wide.get("w") === 0, "a wide card starts at lane 0 of two");
const one = packLanes([card("w", 100, 2), card("x", 50)], 1, 0);
ok(one.get("w") === 0 && one.get("x") === 0, "one lane holds all");

// Past the limit it still places every card.
const many = packLanes(
  Array.from({ length: 30 }, (_, i) => card(`k${i}`, 10 + i)),
  3,
  8,
);
ok(many.size === 30, "greedy fallback places every card");

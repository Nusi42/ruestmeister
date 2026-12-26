/**
 * The search-tree window (`/?window=searchTree` in a browser; the
 * `searchTree` window label in the app, dev builds): picks a recorded fight,
 * draws its newest tree as casts with the A1..Ax slot and short names, sets a
 * clicked row's line beside the one played, and says so instead of drawing a
 * tree an older build wrote.
 */
import { expect, test } from "./fixtures";
import { mockTauri, readInvokeLog } from "./tauri-mock";

const NOW = Date.now();
const KEY = "0000000001000-stage0";

const digest = {
  key: KEY,
  startedMs: NOW,
  turns: 12,
  stageId: 0,
  engineVersion: 11700,
  allies: ["Hero One"],
  allyTypeIds: [1010],
  enemies: ["Made-up Boss"],
  enemyTypeIds: [9990],
  hasBoss: true,
  skillsCast: [],
  effectsSeen: [],
  victory: null,
};

const ally = { id: 0, ownerId: 1, typeId: 1010, name: "Hero", enemy: false };
const boss = { id: 5, ownerId: 2, typeId: 9990, name: "Boss", enemy: true };
const cast = (slot: string, name: string, over: Record<string, unknown> = {}) => ({
  actor: ally,
  skill: { id: slot === "A1" ? 101 : 102, slot, name },
  target: boss,
  turn: 4,
  dealt: 1000,
  sum: 1000,
  worth: 1000,
  state: "leaf",
  leaf: 0,
  ...over,
});

const tree = {
  format: 3,
  at: NOW,
  turn: 4,
  actor: ally,
  aim: "damage",
  budgetMs: 15000,
  search: {
    leaf: "greedy",
    leafN: 2,
    minDepth: 1,
    maxDepth: null,
    follow: 1,
    score: "expected",
    slack: null,
  },
  overridden: false,
  settings: {},
  extra: 1,
  timedDepth: 1,
  chosen: 1,
  levels: [
    {
      depth: 1,
      ms: 900,
      casts: 2,
      roots: [cast("A1", "Small Hit", { worth: 500 }), cast("A2", "Big Hit", { worth: 2000 })],
    },
  ],
};

test("a recorded fight's newest tree is drawn cast by cast", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      search_tree_fights: [digest],
      search_tree_list: ["3", "2", "1"],
      search_tree_read: JSON.stringify(tree),
    },
  });
  await page.goto("/?window=searchTree");
  await expect(page.getByText("A2: Big Hit").first()).toBeVisible();
  await expect(page.getByText("A1: Small Hit")).toBeVisible();
  // The newest tree of the newest fight is read.
  await expect
    .poll(async () =>
      (await readInvokeLog(page)).some(
        (c) => c.command === "search_tree_read" && c.args.fight === KEY && c.args.name === "3",
      ),
    )
    .toBe(true);
  // A clicked row's line stands beside the one played.
  await page.getByText("A1: Small Hit").click();
  await expect(page.getByText("Line picked")).toBeVisible();
  // The fight picker lists the fight.
  await page
    .getByRole("button", { name: /Boss|battle/ })
    .first()
    .click();
  await expect(page.getByRole("menuitem", { name: /Made-up Boss/ })).toBeVisible();
});

test("a tree written by an older build is not drawn", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      search_tree_fights: [digest],
      search_tree_list: ["1"],
      search_tree_read: JSON.stringify({ at: NOW, levels: [] }),
    },
  });
  await page.goto("/?window=searchTree");
  await expect(page.getByText(/This tree cannot be shown/)).toBeVisible();
});

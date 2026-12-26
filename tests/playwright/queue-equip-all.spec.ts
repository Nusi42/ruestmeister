/**
 * EQUIP ALL (docs/optimizer-queue.md): a gear group's header carries a
 * hanger left of its ⋯. It opens ONE equip dialog over every finished entry
 * of that group — a team's members and the singles alike — and equips them
 * in one batch. While nothing in the group has finished, or the game is not
 * connected, the press is inert and its hover says why. Solo has none.
 */
import { expect, test, type Page } from "./fixtures";
import { mockTauri, readInvokeLog } from "./tauri-mock";
import { DEMO_CHAMPIONS, DEMO_GEAR, DEMO_TEAM_IDS, demoStore, demoTeams } from "./demo-account";

const [A, B] = DEMO_TEAM_IDS as [number, number];
const C = DEMO_CHAMPIONS.map((c) => c.id).find((id) => !DEMO_TEAM_IDS.includes(id))!;
const D = DEMO_CHAMPIONS.map((c) => c.id).find((id) => id !== C && !DEMO_TEAM_IDS.includes(id))!;
const [P1, P2, P3] = DEMO_GEAR.map((g) => g.id) as [number, number, number];

const won = (piece: number) => ({
  score: 1200,
  base: 1000,
  builds: 1,
  finishedMs: 1,
  pieces: [piece],
});
const single = (id: string, group: string, heroId: number, piece: number | null) => ({
  id,
  kind: "single",
  state: piece == null ? "waiting" : "done",
  heroId,
  presetId: null,
  teamCopy: null,
  group,
  reserveTop: 1,
  outcome: piece == null ? null : won(piece),
  skipped: false,
});

function store() {
  const teams = demoTeams() as { teams: Record<string, Record<string, unknown>> };
  const cb = teams.teams["demo-cb"]!;
  cb.plan = { members: [{ heroId: A }, { heroId: B }], reserveTop: 1 };
  return {
    ...demoStore(),
    teams,
    ui: { lastChampionId: A },
    optimizerQueue: {
      groups: ["g1", "g2"],
      entries: [
        {
          id: "t",
          kind: "team",
          state: "done",
          teamId: "demo-cb",
          group: "g1",
          members: { [A]: "done", [B]: "done" },
          skippedMembers: [],
          skipped: false,
          outcomes: { [A]: won(P1), [B]: won(P2) },
        },
        single("s", "g1", C, P3),
        // Waiting: nothing of its own to put on.
        single("w", "g1", D, null),
        // The second group has run nothing yet.
        single("x", "g2", D, null),
      ],
      reserved: {},
      held: {},
    },
  };
}

const move = (heroId: number, piece: number) => ({
  heroId,
  outcome: {
    planned: true,
    route: "bulk",
    steps: [
      {
        slot: 1,
        artifactId: piece,
        displaced: 0,
        fromHero: 0,
        action: "equip",
        done: false,
        error: null,
      },
    ],
  },
  error: null,
});

async function open(page: Page, overrides: Record<string, unknown> = {}) {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await mockTauri(page, {
    overrides: {
      store_get: store(),
      preview_equip_batch: [move(A, P1), move(B, P2), move(C, P3)],
      ...overrides,
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByText("Run queue", { exact: true })).toBeVisible();
}

const group = (page: Page, n: number) => page.locator('[data-queue-group="gear"]').nth(n);
const equipAll = (page: Page, n: number) => group(page, n).locator('[data-group-slot="equip"]');

test("Equip all sits left of the ⋯ and equips every finished entry after one confirm", async ({
  page,
}) => {
  await open(page);
  const press = equipAll(page, 0);
  await expect(press).toHaveAccessibleName("Equip all");
  // Right beside the ⋯, on its left, on the same line.
  const more = group(page, 0).getByRole("button", { name: "More", exact: true }).first();
  const [p, m] = await Promise.all([press.boundingBox(), more.boundingBox()]);
  expect(p!.x + p!.width).toBeLessThanOrEqual(m!.x + 1);
  expect(m!.x - (p!.x + p!.width)).toBeLessThan(12);
  expect(Math.abs(p!.y + p!.height / 2 - (m!.y + m!.height / 2))).toBeLessThan(2);

  await press.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/Equip all — Group 1/)).toBeVisible();
  // ONE plan over every finished champion in the group — the team's two and
  // the single — and nobody from the waiting row.
  await expect
    .poll(async () =>
      (await readInvokeLog(page))
        .filter((c) => c.command === "preview_equip_batch")
        .flatMap((c) => (c.args.targets as { heroId: number }[]).map((x) => x.heroId))
        .sort(),
    )
    .toEqual([A, B, C].sort());

  await dialog.getByRole("button", { name: "Equip", exact: true }).click();
  await expect
    .poll(async () =>
      (await readInvokeLog(page))
        .filter((c) => c.command === "execute_equip")
        .map((c) => [c.args.heroId, c.args.ids]),
    )
    .toEqual([
      [A, [P1]],
      [B, [P2]],
      [C, [P3]],
    ]);
});

test("inert while nothing in the group has finished, and says why", async ({ page }) => {
  await open(page);
  const press = equipAll(page, 1);
  await press.click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await press.hover();
  await expect(
    page.getByRole("tooltip").getByText("Nothing to equip until an entry in this group finishes."),
  ).toBeVisible();
});

test("inert without the game, and says how to connect it", async ({ page }) => {
  await open(page, { bridge_health: { state: "offline", logged_in: false, scene: null } });
  const press = equipAll(page, 0);
  await press.click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await press.hover();
  await expect(page.getByRole("tooltip").getByText(/Connect the game to equip/)).toBeVisible();
});

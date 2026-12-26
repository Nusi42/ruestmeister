/**
 * A LIVE ARENA TEAM'S ROLES: a team used at Live
 * Arena shows its members in role cards and its reserves, as the Reserves
 * card draws them; "Add role" adds a card under them, a drag moves a
 * champion into a role, and the PICK ORDER says how many of each role the
 * draft takes. Read back from the mocked `store_save_teams`.
 */
import { acceptConfirm } from "./confirm";
import { expect, test } from "./fixtures";
import {
  ATHEL_DISTINCT,
  distinctHeroes,
  mockTauri,
  readInvokeLog,
  storeWithTeams,
  teamOf,
} from "./tauri-mock";

const KAEL_ID = 60;
const ATHEL_ID = 61;

type Live = {
  roles: { name: string; champs: number[] }[];
  picks: { count: number }[];
  fill: string;
};
async function lastLive(page: Parameters<typeof readInvokeLog>[0]) {
  const calls = (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams");
  const teams = calls.at(-1)?.args?.teams as {
    teams: Record<string, { order: number[]; battle: { live: Live } }>;
  };
  return teams?.teams.t1;
}

test("a Live Arena team sorts members into roles and sets its pick order", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      store_get: storeWithTeams(
        {
          t1: teamOf([KAEL_ID, ATHEL_ID], {
            name: "Live",
            battle: { place: { t: "liveArena" } },
          }),
        },
        { athelTypeId: ATHEL_DISTINCT },
      ),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  // No Team card: the members, the roles and the pick order.
  await expect(page.getByText("Picks by")).toHaveCount(0);
  await expect(page.getByText("Members", { exact: true })).toBeVisible();
  await expect(page.getByText("No roles yet.").first()).toBeVisible();

  // The first role takes the room "No roles yet." held: nothing under it
  // moves (docs/ui-rules.md, "A press never moves a control").
  const addRole = page.getByRole("button", { name: "Add role" });
  const pickTitle = page.getByText("Pick order", { exact: true });
  const draftTitle = page.getByText("Picks and bans", { exact: true });
  const boxes = async () => [
    await addRole.boundingBox(),
    await pickTitle.boundingBox(),
    await draftTitle.boundingBox(),
  ];
  const before = await boxes();
  await addRole.click();
  // A rolled name, never one "New role" after another.
  const roleName = page.getByRole("textbox", { name: "Role name" });
  await expect(roleName).toHaveValue(/\S/);
  await expect(roleName).not.toHaveValue("New role");
  expect(await boxes()).toEqual(before);
  await expect.poll(async () => (await lastLive(page))?.battle.live.roles.length).toBe(1);
  // The one name field: the die rolls another, the ✕ empties it, and a role
  // left with no name keeps the one it had.
  const rolled = await roleName.inputValue();
  const role0 = page.getByTestId("live-role").first();
  await role0.getByRole("button", { name: "Suggest another name" }).click();
  await expect(roleName).not.toHaveValue(rolled);
  await role0.getByRole("button", { name: "Clear the name" }).click();
  await expect(roleName).toHaveValue("");
  await roleName.press("Enter");
  await expect(roleName).toHaveValue(rolled);

  // Kael's tile dragged from the members onto the role's row.
  const kael = page.getByRole("button", { name: /Kael/ }).first();
  const role = page.getByTestId("live-role").first();
  const from = (await kael.boundingBox())!;
  const to = (await role.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 20, from.y + 20, { steps: 5 });
  await page.mouse.move(to.x + to.width - 60, to.y + to.height / 2, { steps: 10 });
  await page.mouse.up();
  await expect
    .poll(async () => (await lastLive(page))?.battle.live.roles[0]?.champs)
    .toEqual([KAEL_ID]);

  // The pick order: one field per role, the count stored.
  const pickOrder = page
    .getByText("Pick order", { exact: true })
    .locator("xpath=ancestor::*[contains(@class,'MuiPaper-root')][1]");
  await pickOrder.getByRole("spinbutton").fill("2");
  await expect.poll(async () => (await lastLive(page))?.battle.live.picks[0]?.count).toBe(2);
  await expect(pickOrder.getByText("2 picks for 5 places")).toBeVisible();

  // Fill: one of each first, stored with the team; the card holds still.
  const before2 = await pickOrder.boundingBox();
  await pickOrder.getByRole("button", { name: "One of each first" }).click();
  await expect.poll(async () => (await lastLive(page))?.battle.live.fill).toBe("each");
  expect(await pickOrder.boundingBox()).toEqual(before2);
});

test("a draft call's champions are dragged into a new order", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1200 });
  const line = {
    k: "theyPicked",
    not: false,
    champs: [
      { type_id: 7770, name: "First Enemy" },
      { type_id: 7780, name: "Second Enemy" },
    ],
  };
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      store_get: storeWithTeams(
        {
          t1: teamOf([KAEL_ID, ATHEL_ID], {
            name: "Live",
            battle: {
              place: { t: "liveArena" },
              live: {
                calls: [{ id: "c1", op: "and", lines: [line], then: "ban", champs: [] }],
                bans: [],
                leaderIds: [],
              },
            },
          }),
        },
        { athelTypeId: ATHEL_DISTINCT },
      ),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  const first = page.getByRole("button", { name: "First Enemy" }).first();
  const second = page.getByRole("button", { name: "Second Enemy" }).first();
  const from = (await second.boundingBox())!;
  const to = (await first.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x - 10, from.y + 2, { steps: 5 });
  await page.mouse.move(to.x + 4, to.y + to.height / 2, { steps: 10 });
  await page.mouse.up();
  await expect
    .poll(async () => {
      const calls = (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams");
      const teams = calls.at(-1)?.args?.teams as {
        teams: Record<string, { battle: { live: { calls: { lines: (typeof line)[] }[] } } }>;
      };
      return teams?.teams.t1?.battle.live.calls[0]?.lines[0]?.champs.map((c) => c.type_id);
    })
    .toEqual([7780, 7770]);
});

test("roles copied from another team keep only this team's members", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1200 });
  const live = (champs: number[]) => ({
    place: { t: "liveArena" },
    live: { roles: [{ id: "r1", name: "Damage", champs }], picks: [] },
  });
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      store_get: storeWithTeams(
        {
          t1: teamOf([KAEL_ID], { name: "Live", battle: live([]) }),
          t2: teamOf([KAEL_ID, ATHEL_ID], { name: "Other", battle: live([ATHEL_ID, KAEL_ID]) }),
        },
        { athelTypeId: ATHEL_DISTINCT },
      ),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await page.getByRole("button", { name: "Copy roles from…" }).click();
  await page.getByRole("menuitem", { name: /Other/ }).click();
  await acceptConfirm(page, "Replace");
  // Athel is no member of this team: he stays behind, and the team does not grow.
  await expect
    .poll(async () => (await lastLive(page))?.battle.live.roles[0]?.champs)
    .toEqual([KAEL_ID]);
  expect((await lastLive(page))?.order).toEqual([KAEL_ID]);
});

test("pointing at a champion in a role rings them in every role", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1200 });
  const role = (id: string, champs: number[]) => ({ id, name: id, champs });
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      store_get: storeWithTeams(
        {
          t1: teamOf([KAEL_ID, ATHEL_ID], {
            name: "Live",
            battle: {
              place: { t: "liveArena" },
              live: { roles: [role("dd1", [KAEL_ID]), role("dd2", [ATHEL_ID, KAEL_ID])] },
            },
          }),
        },
        { athelTypeId: ATHEL_DISTINCT },
      ),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  const roles = page.getByTestId("live-role");
  await expect(roles).toHaveCount(2);
  await expect(page.locator("[data-lit]")).toHaveCount(0);
  const box = (await roles.first().locator("img").first().boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  // Kael in both roles is ringed; Athel is not.
  await expect(page.locator("[data-lit]")).toHaveCount(2);
  await page.mouse.move(0, 0);
  await expect(page.locator("[data-lit]")).toHaveCount(0);
});

test("a champion dragged out of a role onto the bar leaves it", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1200 });
  const role = (id: string, champs: number[]) => ({ id, name: id, champs });
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      store_get: storeWithTeams(
        {
          t1: teamOf([KAEL_ID, ATHEL_ID], {
            name: "Live",
            battle: {
              place: { t: "liveArena" },
              live: { roles: [role("dd1", [KAEL_ID, ATHEL_ID])] },
            },
          }),
        },
        { athelTypeId: ATHEL_DISTINCT },
      ),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  const face = page.getByTestId("live-role").first().locator("img").first();
  const box = (await face.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 12, box.y + box.height / 2);
  // The bar the Members card shows, here too.
  const bin = page.getByTestId("drop-bin");
  await expect(bin).toHaveText(/Drop here to take out/);
  const at = (await bin.boundingBox())!;
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2, { steps: 8 });
  await page.mouse.move(at.x + at.width / 2 + 1, at.y + at.height / 2);
  await page.mouse.up();
  await expect
    .poll(async () => (await lastLive(page))?.battle.live.roles[0]?.champs)
    .toEqual([ATHEL_ID]);
  await expect(bin).toHaveCount(0);
});

test("a role's picker marks a champion who stands in another role, and says which", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1200 });
  const role = (id: string, champs: number[]) => ({ id, name: id, champs });
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      store_get: storeWithTeams(
        {
          t1: teamOf([KAEL_ID, ATHEL_ID], {
            name: "Live",
            battle: {
              place: { t: "liveArena" },
              live: { roles: [role("dd1", [KAEL_ID]), role("dd2", [ATHEL_ID])] },
            },
          }),
        },
        { athelTypeId: ATHEL_DISTINCT },
      ),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await page.getByTestId("live-role").nth(1).getByRole("button", { name: "Champions…" }).click();
  const dialog = page.getByRole("dialog");
  // Kael stands in dd1: marked in dd2's picker; Athel stands only in dd2.
  await expect(dialog.getByTestId("champ-note-dot")).toHaveCount(1);
  await dialog.getByText(/Kael/).first().hover();
  await expect(page.getByText("Also in dd1", { exact: true })).toBeVisible();
});

/**
 * THE TOP ROW SHOWS THE TEAM'S FIELD ORDER: the subject
 * box's faces and the team bar's chips follow `Team.order` — what the Teams
 * page shows — never the optimizer's run order (`plan.members`). Dragging a
 * chip writes `order` and leaves the plan alone; the first fielded member
 * wears the leader's flag.
 */
import { expect, test, type Page } from "./fixtures";
import { pointerDrag } from "./drag";
import { byArg, DEFAULT_RESPONSES, mockTauri, readInvokeLog } from "./tauri-mock";
import {
  DEMO_ACCOUNT_ID,
  DEMO_ACCOUNT_VIEW,
  DEMO_CHAMPIONS,
  DEMO_GEAR,
  DEMO_TEAM_IDS,
  demoHeroSearch,
  demoHeroStats,
  demoKits,
  demoStore,
} from "./demo-account";
import { subjectFrame } from "./picker";

const IDS = DEMO_TEAM_IDS as number[];
/** Field order: not the plan's (IDS) — the fourth steps up to lead. */
const FIELD = [IDS[3]!, IDS[0]!, IDS[4]!, IDS[1]!, IDS[2]!];
/** The team's champions by their place in `IDS` (the demo team's own order). */
const NAMES = ["Duchess Lilitu", "Tormin the Cold", "Arbiter", "Bad-el-Kazar", "Krisk the Ageless"];
const nameOf = (id: number) => NAMES[IDS.indexOf(id)]!;

type Written = {
  teams: Record<string, { order: number[]; plan: { members: { heroId: number }[] } }>;
};

async function boot(page: Page, locked = false) {
  const store = demoStore() as Record<string, unknown>;
  store.artifacts = { artifacts: DEMO_GEAR.filter((p) => IDS.includes(p.heroId)) };
  store.teams = {
    order: ["p1"],
    teams: {
      p1: {
        name: "Field order",
        color: "#4dd0c0",
        unnamed: false,
        group: null,
        locked,
        order: FIELD,
        entries: Object.fromEntries(IDS.map((id) => [String(id), { savedAt: 1, gear: {} }])),
        plan: { members: IDS.map((heroId) => ({ heroId })) },
      },
    },
    groups: [],
  };
  store.ui = { lastChampionId: IDS[0], lastTeamId: "p1" };
  const board = DEFAULT_RESPONSES.account_board as Record<string, unknown>;
  const sync = DEFAULT_RESPONSES.store_sync as Record<string, unknown>;
  await mockTauri(page, {
    overrides: {
      store_get: store,
      store_accounts: [
        {
          account_id: DEMO_ACCOUNT_ID,
          label: DEMO_ACCOUNT_VIEW.name,
          last_sync_ms: Date.now() - 60_000,
          artifacts: DEMO_GEAR.length,
          champions: DEMO_CHAMPIONS.length,
        },
      ],
      account_view: DEMO_ACCOUNT_VIEW,
      store_sync: { ...sync, account_id: DEMO_ACCOUNT_ID, label: DEMO_ACCOUNT_VIEW.name },
      account_board: { ...board, account: DEMO_ACCOUNT_VIEW },
      hero_search: demoHeroSearch(),
      hero_stats: demoHeroStats(),
      hero_kit: byArg("typeId", demoKits()),
    },
  });
  await page.setViewportSize({ width: 1400, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(subjectFrame(page).getByRole("img").first()).toBeVisible();
}

/** The chips left to right, by the champion each names. */
const chips = (page: Page) =>
  page
    .locator("button[aria-pressed]")
    .filter({ hasText: new RegExp(FIELD.map((id) => nameOf(id).split(" ")[0]).join("|")) });
const faces = (page: Page) => subjectFrame(page).getByRole("img");

test("faces and chips follow the field order; the first fielded member leads", async ({ page }) => {
  await boot(page);
  await expect(chips(page)).toHaveCount(5);
  const first = (n: string) => n.split(" ")[0]!;
  for (const [i, id] of FIELD.entries())
    await expect(chips(page).nth(i)).toContainText(first(nameOf(id)));
  // No running number on a chip.
  await expect(chips(page).first()).not.toContainText(/^\s*1/);
  // The strip's first face is the field's first member. The flag rides on
  // the leader's CHIP, never on the subject strip.
  await expect(faces(page).first()).toHaveAccessibleName(nameOf(FIELD[0]!));
  await expect(subjectFrame(page).getByRole("img", { name: "Leads the team" })).toHaveCount(0);
  // Decorative inside the button, so it never joins the chip's name.
  await expect(chips(page).first().locator("[data-lead-flag]")).toHaveCount(1);
  await expect(chips(page).nth(1).locator("[data-lead-flag]")).toHaveCount(0);
});

test("dragging a chip writes order, not plan.members", async ({ page }) => {
  await boot(page);
  await pointerDrag(page, chips(page).nth(4), chips(page).nth(0));
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "store_save_teams"))
    .toBe(true);
  const w = (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams").at(-1)!.args
    ?.teams as Written;
  expect(w.teams.p1!.order).toEqual([FIELD[4], FIELD[0], FIELD[1], FIELD[2], FIELD[3]]);
  expect(w.teams.p1!.plan.members.map((m) => m.heroId)).toEqual(IDS);
  await expect(chips(page).first()).toContainText(nameOf(FIELD[4]!).split(" ")[0]!);
});

test("a locked team's chips do not drag", async ({ page }) => {
  await boot(page, true);
  await pointerDrag(page, chips(page).nth(4), chips(page).nth(0));
  await page.waitForTimeout(300);
  const saves = (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams");
  expect(
    saves.every((c) => (c.args?.teams as Written).teams.p1!.order.join() === FIELD.join()),
  ).toBe(true);
});

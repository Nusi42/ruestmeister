/**
 * "Add to team…", on the wearer avatar of a build card.
 *
 * Same WHEN as "Protect this champion's gear" beside it: a proposed build
 * names a piece off someone else, her avatar is on screen, and that is the
 * moment you notice she belongs in a team. So the subject is the WEARER —
 * NOT the champion being optimized, who is the one every other verb on this
 * screen acts on.
 *
 * What these pin:
 *
 *  - The entry lists existing teams and files the wearer into the one picked.
 *  - "New team…" names one and files her into it.
 *  - The champion written is the wearer, never the run's champion.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri, readInvokeLog } from "./tauri-mock";

/** Athel (61) wears piece 9002; the run is KAEL's (60), so the avatar under
 *  that piece is another champion's — the whole point of the gesture. */
const ATHEL = 61;
const KAEL = 60;

const RUN = {
  championId: KAEL,
  builds: [
    {
      score: 0.9,
      totals: [40000, 0, 2000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.025, 0, 0.025, 0],
      piece_ids: [9002],
      sets: [],
      damage: null,
    },
  ],
  survival: false,
  complete: true,
  settings: { ehpPriority: 100 },
  finishedMs: 1,
};

/** One existing team, so the submenu has a row to pick as well as the
 *  "New team…" door. */
const TEAMS = {
  order: ["t1"],
  groups: [],
  teams: {
    t1: { name: "CB team", color: "#4dd0c0", entries: {}, plan: null },
  },
};

function capturedStore(withTeams: boolean) {
  const dump = { ...(DEFAULT_RESPONSES.store_get as Record<string, unknown>) };
  dump.runs = { [KAEL]: RUN };
  if (withTeams) dump.teams = TEAMS;
  // A piece's OWNER comes from the roster's artifact map, so Athel has to be
  // given 9002 for the wearer avatar to render at all.
  const champions = dump.champions as { champions: Record<string, unknown>[] };
  dump.champions = {
    ...champions,
    champions: champions.champions.map((c) =>
      c.id === ATHEL ? { ...c, artifacts: { "2": 9002 } } : c,
    ),
  };
  return dump;
}

async function openResults(page: Page, withTeams = true) {
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides: { store_get: capturedStore(withTeams) } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: /^Results/ }).click();
}

const wearer = (page: Page) => page.getByRole("img", { name: /Athel/ }).first();

/** The teams document the UI last wrote. */
async function lastSavedTeams(page: Page) {
  const writes = (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams");
  if (writes.length === 0) return null;
  return writes[writes.length - 1].args.teams as {
    order: string[];
    teams: Record<string, { name: string; entries: Record<string, unknown> }>;
  };
}

test("the wearer avatar files her into an existing team", async ({ page }) => {
  await openResults(page);
  await wearer(page).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Add to team" }).click();
  await page.getByRole("menuitem", { name: /CB team/ }).click();

  await expect
    .poll(async () => Object.keys((await lastSavedTeams(page))?.teams.t1.entries ?? {}))
    .toEqual([String(ATHEL)]);
});

test("New team… names one and files her into it", async ({ page }) => {
  await openResults(page);
  await wearer(page).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Add to team" }).click();
  await page.getByRole("menuitem", { name: "New team" }).click();

  const field = page.getByRole("dialog").getByLabel("Team name", { exact: true });
  // It opens named after the wearer, never the bare word "Team".
  await expect(field).not.toHaveValue("Team");
  await expect(field).not.toHaveValue("");
  await field.fill("Dragon");
  await field.press("Enter");

  await expect
    .poll(async () => {
      const saved = await lastSavedTeams(page);
      const made = saved?.order.map((id) => saved.teams[id]).find((x) => x?.name === "Dragon");
      return made && Object.keys(made.entries);
    })
    .toEqual([String(ATHEL)]);
});

/** The trap this gesture exists to avoid: every other verb on the Results
 *  screen acts on the champion being optimized, and filing HIM instead of
 *  the wearer would look almost right. */
test("it files the WEARER, never the champion being optimized", async ({ page }) => {
  await openResults(page);
  await wearer(page).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Add to team" }).click();
  await page.getByRole("menuitem", { name: /CB team/ }).click();

  await expect
    .poll(async () => (await lastSavedTeams(page))?.teams.t1.entries[String(KAEL)])
    .toBeUndefined();
});

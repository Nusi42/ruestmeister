/**
 * Sharing one team — saving it to a file, and adding somebody else's back
 * in, by the rail's Import or by dropping the file on the window.
 *
 * The behaviours worth pinning are the ones that decide whether a team file
 * means the same thing on another account:
 *
 * - What is EXPORTED carries no account-local identity. A team's members
 *   travel by KIND, never as the owned copies (hero ids), and the gear
 *   snapshots do not travel at all — a piece id from another account is
 *   meaningless or, worse, silently valid.
 * - What is IMPORTED is a NEW team: a fresh id, its members resolved to the
 *   copies THIS account owns.
 * - A DROPPED team does exactly what an imported one does, after asking.
 */
import { expect, test, type Page } from "./fixtures";
import { acceptConfirm, declineConfirm } from "./confirm";
import {
  DEFAULT_RESPONSES,
  dropFiles,
  mockTauri,
  readInvokeLog,
  storeWithTeams,
  teamOf,
} from "./tauri-mock";

const KAEL = 1001;
const KAEL_ID = 60;

/** The team as it sits on THIS account: an owned copy with saved gear. */
const STORE = storeWithTeams({
  mine: teamOf([KAEL_ID], {
    name: "My CB",
    entries: { [String(KAEL_ID)]: { savedAt: 1, gear: { "1": 9001 } } },
  }),
});

const SAVED_TO = "D:\\Shared\\My CB.team.json";
const DROPPED = "D:\\Shared\\Borrowed CB.team.json";

async function openTeams(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await expect(page.getByText("My CB").first()).toBeVisible();
}

async function savedTeams(page: Page) {
  const calls = (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams");
  const teams = calls.at(-1)?.args?.teams as {
    order: string[];
    teams: Record<string, { name: string; order: number[]; entries: Record<string, unknown> }>;
  };
  return teams;
}

test("an exported team carries no id from this account", async ({ page }) => {
  await mockTauri(page, { overrides: { store_get: STORE, pick_save_path: SAVED_TO } });
  await openTeams(page);

  await page.locator('[data-row-menu="Team"]').getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Export to file…" }).click();

  // The export works out the saved gear's stats first, so the write lands a
  // beat after the press.
  const exported = async () => (await readInvokeLog(page)).find((c) => c.command === "team_export");
  await expect.poll(exported).toBeTruthy();
  const call = await exported();
  expect(call?.args?.path).toBe(SAVED_TO);

  const sent = call?.args?.team as {
    members: { type_id: number; hero_id?: number }[];
    entries?: unknown;
    order?: unknown;
  };
  // By KIND, with the champion as she is here — and nothing of hers that
  // names this account: no roster id, no worn pieces.
  expect(sent.members).toHaveLength(1);
  expect(sent.members[0]).toMatchObject({ type_id: KAEL, name: "Kael" });
  const champ = (sent.members[0] as { champ?: Record<string, unknown> }).champ;
  expect(champ?.level).toBeGreaterThan(0);
  expect(champ).not.toHaveProperty("id");
  expect(champ).not.toHaveProperty("equipped");
  expect(sent.entries).toBeUndefined();
  expect(sent.order).toBeUndefined();
});

test("a team with no optimizer setup travels with one made from its saved gear", async ({
  page,
}) => {
  // So the other side can build a team LIKE this one:
  // every stat at least what the SAVED gear reached, as the search's own
  // re-total reads it — never what she happens to wear today.
  await mockTauri(page, {
    overrides: {
      store_get: STORE,
      pick_save_path: SAVED_TO,
      optimizer_retotal_builds: {
        builds: [{ totals: [61_234.5678, 0, 3_900, 251, 0, 0, 0.75, 1.5] }],
        currentDamage: null,
      },
    },
  });
  await openTeams(page);

  await page.locator('[data-row-menu="Team"]').getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Export to file…" }).click();

  const exported = async () => (await readInvokeLog(page)).find((c) => c.command === "team_export");
  await expect.poll(exported).toBeTruthy();

  // Asked about the pieces SAVED on the team, for the champion who wore them.
  const asked = (await readInvokeLog(page)).find((c) => c.command === "optimizer_retotal_builds");
  expect(asked?.args?.championId).toBe(KAEL_ID);
  // …in the solver's WIRE shape (`solverSettings`). The raw document is
  // refused by the real backend, and the export read that refusal as "no stat
  // capture" — every file went out without a single min,
  // which a mocked answer alone could never show.
  expect((asked?.args?.settings as { search?: { topN: number } }).search?.topN).toBeGreaterThan(0);
  expect((asked?.args?.builds as { piece_ids: number[] }[])[0]?.piece_ids).toEqual([9001]);

  const sent = (await exported())?.args?.team as {
    optimizer: { members: { member: number; settings: { stats: { min: number | null }[] } }[] };
  };
  // Named by her place in the file's member list, never by an id.
  expect(sent.optimizer.members.map((m) => m.member)).toEqual([0]);
  const mins = sent.optimizer.members[0]?.settings.stats.map((r) => r.min);
  expect(mins?.slice(0, 4)).toEqual([61_234.567, null, 3_900, 251]);
});

test("a saved piece that was sold travels as if it were still here", async ({ page }) => {
  // The file carries the build the Teams page shows,
  // so a sold piece counts by the snapshot the team kept of it.
  const SOLD = 9999;
  // The set 9001 is in: only the sold piece completes it.
  const PAIR_SET = 1;
  const store = storeWithTeams({
    mine: teamOf([KAEL_ID], {
      name: "My CB",
      entries: {
        [String(KAEL_ID)]: {
          savedAt: 1,
          gear: { "1": 9001, "2": SOLD },
          pieces: {
            [String(SOLD)]: {
              slot: 2,
              set: PAIR_SET,
              rank: 6,
              rarity: 5,
              level: 16,
              ascendLevel: 0,
              requiredFaction: 0,
              mainKey: "1:flat",
              lines: [
                { stat: 0, flat: true, value: 2000, rolls: 0, glyph: 0, myth: 0, kind: "primary" },
              ],
              anomalous: [],
              reworked: false,
            },
          },
        },
      },
    }),
  });
  await mockTauri(page, {
    overrides: {
      store_get: store,
      pick_save_path: SAVED_TO,
      optimizer_retotal_builds: {
        builds: [{ totals: [61_234.5678, 0, 3_900, 251, 0, 0, 0.75, 1.5] }],
        currentDamage: null,
      },
    },
  });
  await openTeams(page);
  await page.locator('[data-row-menu="Team"]').getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Export to file…" }).click();

  const exported = async () => (await readInvokeLog(page)).find((c) => c.command === "team_export");
  await expect.poll(exported).toBeTruthy();
  const asked = (await readInvokeLog(page)).find((c) => c.command === "optimizer_retotal_builds");
  expect((asked?.args?.builds as { piece_ids: number[] }[])[0]?.piece_ids).toEqual([9001, SOLD]);
  // Only the sold one rides along — the vault already knows the other.
  expect(asked?.args?.gone).toEqual([
    { id: SOLD, slot: 2, set: PAIR_SET, lines: [{ stat: 0, flat: true, value: 2000 }] },
  ]);
  const sent = (await exported())?.args?.team as {
    members: { champ: { wornSets: [number, number][] } }[];
  };
  expect(sent.members[0]?.champ.wornSets.some(([set]) => set === PAIR_SET)).toBe(true);
});

test("cancelling the save dialog writes nothing", async ({ page }) => {
  await mockTauri(page, { overrides: { store_get: STORE } });
  await openTeams(page);

  await page.locator('[data-row-menu="Team"]').getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Export to file…" }).click();

  const log = await readInvokeLog(page);
  expect(log.some((c) => c.command === "team_export")).toBe(false);
});

test("an imported team is added under a fresh id, its members resolved to owned copies", async ({
  page,
}) => {
  await mockTauri(page, { overrides: { store_get: STORE, pick_path: DROPPED } });
  await openTeams(page);

  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("menuitem", { name: /Import from file/i }).click();

  const teams = await savedTeams(page);
  expect(teams.order).toHaveLength(2);
  expect(teams.order[0]).toBe("mine");
  const addedId = teams.order[1];
  expect(addedId).not.toBe("mine");
  const added = teams.teams[addedId];
  expect(added.name).toBe("Borrowed CB");
  // "Kael" by kind became THIS account's Kael.
  expect(added.order).toEqual([KAEL_ID]);
  expect(Object.keys(added.entries)).toEqual([String(KAEL_ID)]);
});

const IDENTIFIES_TEAM = {
  identify: {
    ...(DEFAULT_RESPONSES.identify as Record<string, unknown>),
    path: DROPPED,
    name: "Borrowed CB.team.json",
    kind: "team",
  },
};

test("a dropped team asks first, and declining adds nothing", async ({ page }) => {
  await mockTauri(page, { overrides: { store_get: STORE, ...IDENTIFIES_TEAM } });
  await openTeams(page);

  await dropFiles(page, [DROPPED]);
  await declineConfirm(page);

  const log = await readInvokeLog(page);
  expect(log.some((c) => c.command === "identify")).toBe(true);
  expect(log.some((c) => c.command === "team_import")).toBe(false);
});

test("accepting a dropped team adds it and says so", async ({ page }) => {
  await mockTauri(page, { overrides: { store_get: STORE, ...IDENTIFIES_TEAM } });
  await openTeams(page);

  await dropFiles(page, [DROPPED]);
  await acceptConfirm(page, "Add team");

  await expect(page.getByTestId("drop-result")).toContainText("Borrowed CB");
  // The team's name in the note is marked: drawn in the name look.
  await expect(page.getByTestId("drop-result").getByText("Borrowed CB", { exact: true })).toHaveCSS(
    "font-weight",
    "600",
  );

  const teams = await savedTeams(page);
  expect(teams.order).toHaveLength(2);
  expect(teams.teams[teams.order[1]].name).toBe("Borrowed CB");
});

test("a member this account does not own keeps her place, and somebody can take it", async ({
  page,
}) => {
  // Kael is owned; type 7770 is nobody's here.
  const file = DEFAULT_RESPONSES.team_import as { team: Record<string, unknown> };
  await mockTauri(page, {
    overrides: {
      store_get: STORE,
      pick_path: DROPPED,
      team_import: {
        ...file,
        team: {
          ...file.team,
          members: [
            { type_id: KAEL, name: "Kael" },
            { type_id: 7770, name: "Arbiter" },
          ],
        },
      },
    },
  });
  await openTeams(page);
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("menuitem", { name: /Import from file/i }).click();

  // She arrives under a placeholder id, behind Kael, and the team says who.
  await expect.poll(async () => (await savedTeams(page))?.order.length).toBe(2);
  const before = await savedTeams(page);
  const id = before.order[1];
  expect(before.teams[id].order).toEqual([KAEL_ID, -2]);
  await page.getByText("Borrowed CB").first().click();
  await expect(page.getByText("Arbiter").first()).toBeVisible();
  // No problem chip for her: she IS on the team, her tile says the rest.
  await expect(page.getByText(/is not on this team/)).toHaveCount(0);
  await page.screenshot({ path: "test-results/absent-team-tab.png" });

  // The mark under her name puts one of ours in her place.
  await page.getByRole("button", { name: "Replace…" }).click();
  await page.getByRole("dialog").getByText("Athel").first().click();

  await expect.poll(async () => (await savedTeams(page)).teams[id].order).toEqual([KAEL_ID, 61]);
});

test("the Optimizer opens a member not on this account, and replaces her with her settings", async ({
  page,
}) => {
  // Stored as the import leaves her: a placeholder id, an empty entry, a name,
  // the champion her file carried — and the team's own settings for her.
  const SHEET = [20_000, 1_500, 1_200, 110, 40, 30, 0.15, 0.5];
  const store = storeWithTeams({
    lent: teamOf([KAEL_ID, -2], {
      name: "Lent CB",
      absent: {
        "-2": {
          typeId: 7770,
          name: "Arbiter",
          champ: { level: 60, grade: 6, base: SHEET, totalBonus: SHEET, artifactsBonus: SHEET },
        },
      },
      plan: {
        members: [
          { heroId: KAEL_ID, settings: null },
          { heroId: -2, settings: { stats: [{}, {}, {}, { min: 250 }], masteries: [500161] } },
        ],
      },
    }),
  });
  await mockTauri(page, { overrides: { store_get: store } });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await page.getByText("Lent CB").first().click();
  await page.getByRole("button", { name: "Optimize", exact: true }).click();

  // Her chip OPENS her, as any member's does — no dialog, and her run is dead.
  await page
    .locator("button[aria-pressed]")
    .filter({ hasText: /Arbiter/ })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.screenshot({ path: "test-results/absent-optimizer.png" });

  // The mark beside the chip asks who takes her place; the pick lands in the
  // stored team, with everything the team held for her.
  await page.getByRole("button", { name: "Replace Arbiter" }).click();
  await page.getByRole("dialog").getByText("Athel").first().click();

  await expect.poll(async () => (await savedTeams(page))?.teams.lent.order).toEqual([KAEL_ID, 61]);
  const lent = (await savedTeams(page)).teams.lent as unknown as {
    plan: {
      members: {
        heroId: number;
        settings: { stats: { min: number | null }[]; masteries: number[] };
      }[];
    };
  };
  const athel = lent.plan.members.find((m) => m.heroId === 61);
  expect(athel?.settings.stats[3]?.min).toBe(250);
  expect(athel?.settings.masteries).toEqual([500161]);
});

test("a member whose team settings ask for nothing still travels with what her gear reached", async ({
  page,
}) => {
  // The team holds a copy of her settings from the moment she is opened in
  // it; untouched, it used to go out as it stood — no min, no set
  // (two of five members arrived empty).
  const store = storeWithTeams({
    mine: teamOf([KAEL_ID], {
      name: "My CB",
      entries: { [String(KAEL_ID)]: { savedAt: 1, gear: { "1": 9001 } } },
      plan: { members: [{ heroId: KAEL_ID, settings: {} }] },
    }),
  });
  await mockTauri(page, {
    overrides: {
      store_get: store,
      pick_save_path: SAVED_TO,
      optimizer_retotal_builds: {
        builds: [{ totals: [61_234.5678, 0, 3_900, 251, 0, 0, 0.75, 1.5] }],
        currentDamage: null,
      },
    },
  });
  await openTeams(page);
  await page.locator('[data-row-menu="Team"]').getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Export to file…" }).click();

  const exported = async () => (await readInvokeLog(page)).find((c) => c.command === "team_export");
  await expect.poll(exported).toBeTruthy();
  const sent = (await exported())?.args?.team as {
    members: { champ: { wornSets: unknown[] } }[];
    optimizer: { members: { settings: { stats: { min: number | null }[] } }[] };
  };
  expect(sent.optimizer.members[0]?.settings.stats[3]?.min).toBe(251);
  // …and her sets travel beside her stats.
  expect(Array.isArray(sent.members[0]?.champ.wornSets)).toBe(true);
});

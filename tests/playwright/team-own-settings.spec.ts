/**
 * A team keeps its OWN copy of each member's optimizer setup.
 *
 * The plan used to hold only the two shared cards (`enemy` / `context`) and
 * read everything else — stats, sets, slots, glyphs, pool, masteries,
 * blessing, relic, form — live from the champion's own document at run time
 * (`resolveSettings` fell through to `settingsOf(heroId)`). So a team never
 * kept a setup at all: tune a champion from another team, or from
 * single-champion mode, and every team she sat in was silently re-tuned, and
 * reloading a team showed a setup nobody had saved into it
 * ("the team setup is quite clearly not having a separate copy").
 *
 * Four claims, one per direction the copy has to hold in:
 *
 *   1. A member's edit lands on the TEAM, not on her own document — the
 *      store write is a teams write, and no settings write follows it.
 *   2. Her own document is untouched by it: leaving the team shows what she
 *      had before, not what the team was tuned to.
 *   3. It SURVIVES a reload — the whole point of a saved team, and the half
 *      the user actually reported.
 *   4. Two teams holding the same champion hold two setups.
 *
 * `pool.level16` is the axis under test because it is squarely one of the
 * fields the team never carries for everyone (the Gear pool card is shared,
 * the Upgrades flags beside it stay the member's own), and
 * it is one switch — no debounce games, no formatting.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri, readInvokeLog } from "./tauri-mock";
import { pickOnlyChampion, pickTeamNamed } from "./picker";
import { fieldRow } from "./fieldRow";

/** Two stored teams, both fielding Kael (60); the first also fields Athel
 *  (61), so "the same champion in two teams" has somewhere to be. */
const TEAMS = {
  order: ["t1", "t2"],
  teams: {
    t1: {
      id: "t1",
      name: "CB team",
      color: null,
      entries: { "60": { heroId: 60, pieces: {} }, "61": { heroId: 61, pieces: {} } },
      plan: null,
    },
    t2: {
      id: "t2",
      name: "Dungeon team",
      color: null,
      entries: { "60": { heroId: 60, pieces: {} } },
      plan: null,
    },
  },
};

async function openOptimizer(page: Page, store?: Record<string, unknown>) {
  const dump = store ?? (structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>);
  dump.ui = { lastChampionId: 60 };
  dump.teams ??= TEAMS;
  await page.setViewportSize({ width: 1700, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();
}

/** Picks a saved team through the subject dialog's Team tab (the team
 *  picker's own button is gone; one control, three tabs). */
async function pickSubject(page: Page, name: string) {
  await pickTeamNamed(page, new RegExp(name));
}

/** SINGLE-CHAMPION MODE on Kael — the Champions tab, its footer switched to
 *  "One champion", her row clicked (the Team tab's
 *  "Single champion" row is gone, and the mode is SAID rather than counted
 *  off the ticks). The team is STORED, so narrowing away from it destroys
 *  nothing and asks nothing. */
const pickKaelAlone = (page: Page) => pickOnlyChampion(page, "Kael");

/** The Slots & Glyphs tab's "Assume level 16" switch — a field NO shared card
 *  owns, so where it lands is the whole question. */
const level16 = (page: Page) => fieldRow(page, "Assume level 16").getByRole("switch");

async function openPoolTab(page: Page) {
  await page.getByRole("tab", { name: "Slots & Glyphs" }).click();
  await expect(level16(page)).toBeVisible();
}

/** Put a member on screen via the team bar's ordered chips. */
async function pickMember(page: Page, name: "Kael" | "Athel") {
  await page.getByRole("button", { name: `${name} ${name}`, exact: true }).click();
}

const teamWrites = async (page: Page) =>
  (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams");

const settingsWrites = async (page: Page) =>
  (await readInvokeLog(page)).filter((c) => c.command === "store_save_settings");

type StoredTeams = {
  teams: Record<
    string,
    {
      plan?: {
        members?: { heroId: number; settings?: { pool?: { level16?: boolean } } }[];
      };
    }
  >;
};

/** What the last teams write says one member's copy holds for `level16`. */
async function savedMemberPool(page: Page, teamId: string, heroId: number) {
  const writes = await teamWrites(page);
  const last = writes[writes.length - 1];
  const teams = last?.args.teams as StoredTeams | undefined;
  const member = teams?.teams[teamId]?.plan?.members?.find((m) => m.heroId === heroId);
  return member?.settings?.pool?.level16;
}

test("a member's edit lands on the team, and leaves her own document alone", async ({ page }) => {
  await openOptimizer(page);
  await pickSubject(page, "CB team");
  await pickMember(page, "Kael");
  await openPoolTab(page);

  const before = (await settingsWrites(page)).length;
  await expect(level16(page)).not.toBeChecked();
  await level16(page).check();

  // It is the TEAM that took the edit…
  await expect.poll(() => savedMemberPool(page, "t1", 60)).toBe(true);
  // …and her own document was not written at all. A team edit reaching
  // `store_save_settings` is precisely the leak: it would re-tune her in
  // single-champion mode and in every other team she sits in.
  expect((await settingsWrites(page)).length).toBe(before);
});

test("leaving the team gives her back her own setup", async ({ page }) => {
  await openOptimizer(page);
  await pickSubject(page, "CB team");
  await pickMember(page, "Kael");
  await openPoolTab(page);
  await level16(page).check();
  await expect(level16(page)).toBeChecked();
  // The TEAM took the edit, so it is the team that changed…
  await expect.poll(() => savedMemberPool(page, "t1", 60)).toBe(true);

  // …and LEAVING the team gives her back her own document, which the team
  // never touched. Narrowing below two ENDS the
  // team, so the fork it makes drops the member rows it would otherwise
  // carry: a draft of two is that team continued and keeps its tuning, but
  // one champion is not a team, and "her" means the champion as her own
  // document has her.
  await pickKaelAlone(page);
  await openPoolTab(page);
  await expect(level16(page)).not.toBeChecked();
});

test("a team's setup survives a reload — the point of saving one", async ({ page }) => {
  await openOptimizer(page);
  await pickSubject(page, "CB team");
  await pickMember(page, "Kael");
  await openPoolTab(page);
  await level16(page).check();
  await expect.poll(() => savedMemberPool(page, "t1", 60)).toBe(true);

  // Come back to the account with the team exactly as the store now holds it.
  const writes = await teamWrites(page);
  const stored = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  stored.teams = writes[writes.length - 1]?.args.teams;
  await openOptimizer(page, stored);
  await pickSubject(page, "CB team");
  await pickMember(page, "Kael");
  await openPoolTab(page);
  // The reported bug: this used to come back checked, because the team held
  // no copy and the tab was rendering her own document again.
  await expect(level16(page)).toBeChecked();
});

test("the same champion holds a different setup in each team", async ({ page }) => {
  await openOptimizer(page);
  await pickSubject(page, "CB team");
  await pickMember(page, "Kael");
  await openPoolTab(page);
  await level16(page).check();
  await expect.poll(() => savedMemberPool(page, "t1", 60)).toBe(true);

  // The other team's copy of the same champion is untouched by that.
  await pickSubject(page, "Dungeon team");
  await openPoolTab(page);
  await expect(level16(page)).not.toBeChecked();

  // …and tuning her here does not reach back.
  await pickSubject(page, "CB team");
  await pickMember(page, "Kael");
  await openPoolTab(page);
  await expect(level16(page)).toBeChecked();
});

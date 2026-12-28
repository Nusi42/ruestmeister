/**
 * Every list you pick from, and every dialog frame, in one place.
 *
 * Two jobs, and the second is why the file exists:
 *
 *  1. It ASSERTS the row anatomy the rework fixed — badges never
 *     clip, the columns line up, actions are reachable, no raw id reaches the
 *     screen. Those are the regressions that are easy to make by hand.
 *  2. Run through `npm run shots:menus` (which is what sets `PICK_SHOTS=1`;
 *     no Playwright flag does it) it writes a PNG of every menu and dialog to
 *     `test-results/menus/`, so reviewing what a new surface looks like is a
 *     glance rather than a build-and-click. The
 *     screenshots are NOT compared — layout differs by a pixel across
 *     machines, and a picture that fails a build teaches people to delete
 *     pictures. They are evidence for a human.
 *
 * Against the mocked backend like the rest of the suite, so a full sweep of
 * the app's menus costs no game and no Rust build.
 */
import { addStep } from "./menus";
import { DAY_MS } from "../../src/timeUnits";
import { expect, test, type Page } from "./fixtures";
import {
  ATHEL_DISTINCT,
  byArg,
  DEFAULT_RESPONSES,
  distinctHeroes,
  heroRow,
  mockTauri,
  storeWithChampions,
  storeWithTeams,
  teamOf,
} from "./tauri-mock";
import { openSubject } from "./picker";
import { fieldRow } from "./fieldRow";
import { openPage } from "./nav";

const SHOTS = "test-results/menus";
/** Write the PNGs only when asked — an ordinary run just asserts. */
const CAPTURE = process.env.PICK_SHOTS === "1";

/** Midday today, so every relative-time assertion has twelve hours of slack
 *  either side and cannot flip across midnight mid-run. */
const NOON = (() => {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  return d.getTime();
})();

function historyRow(
  id: string,
  championId: number,
  championName: string | null,
  summary: string,
  finishedMs: number,
  extra: Record<string, unknown> = {},
) {
  return {
    id,
    championId,
    finishedMs,
    meta: { championName, summary, builds: 3, complete: true, theorycraft: false, ...extra },
    locked: false,
  };
}

function fight(
  key: string,
  startedMs: number,
  allies: string[],
  allyTypeIds: number[],
  victory: boolean | null,
  hasBoss: boolean,
  turns = 12,
) {
  return {
    key,
    startedMs,
    turns,
    stageId: 1250,
    engineVersion: 11700,
    allies,
    allyTypeIds,
    enemies: ["Hellrazor"],
    enemyTypeIds: [22066],
    hasBoss,
    skillsCast: [403],
    effectsSeen: ["Stun"],
    victory,
  };
}

async function openOptimizer(page: Page, overrides: Record<string, unknown>) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.ui = { lastChampionId: 60 };
  await mockTauri(page, { overrides: { store_get: dump, ...overrides } });
  await page.setViewportSize({ width: 1500, height: 1000 });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
}

/** A picture of one surface, for a human to look at. Never compared. */
async function shoot(page: Page, name: string, role: "menu" | "dialog" = "menu") {
  if (!CAPTURE) return;
  // Park the pointer off the list first: the actions light on hover, so a
  // picture taken with the mouse resting on row one shows a state the list
  // does not actually sit in.
  await page.mouse.move(4, 4);
  const el = page.getByRole(role).first();
  await el.screenshot({ path: `${SHOTS}/${name}.png` });
}

test("the run history row: name, setup, when, builds — and no raw id", async ({ page }) => {
  await openOptimizer(page, {
    store_history_list: [
      historyRow("a", 60, "Kael", "eHP and damage · 4 Savage", NOON - 20 * 60_000),
      historyRow("b", 61, "Athel", "ATK + C.RATE", NOON - DAY_MS, { complete: false }),
      // The champion is GONE from the roster and the row kept no name: the
      // one case that used to print `#999`.
      historyRow("c", 999, null, "no ranking", NOON - 3 * DAY_MS, { theorycraft: true }),
    ],
  });
  await page.getByRole("button", { name: "Run history" }).click();
  const menu = page.getByRole("menu");

  // The name, the setup line and the two columns are each their own thing.
  await expect(menu.getByText("Kael", { exact: true })).toBeVisible();
  await expect(menu.getByText("eHP and damage · 4 Savage")).toBeVisible();
  await expect(menu.getByText("3 builds").first()).toBeVisible();
  // Today is the clock; yesterday says so.
  await expect(menu.getByText(/^\d{1,2}:\d{2}/).first()).toBeVisible();
  await expect(menu.getByText(/yesterday/i)).toBeVisible();

  // A champion who left the account is named in WORDS, never as `#999`.
  await expect(menu.getByText("Champion no longer here")).toBeVisible();
  await expect(menu.getByText(/#\d+/)).toHaveCount(0);

  await shoot(page, "run-history");
});

test("a long name ellipses into its badges, and never over them", async ({ page }) => {
  await openOptimizer(page, {
    store_history_list: [
      // A TEAM row: its name comes from the row itself rather than the
      // roster, so a long one actually reaches the screen (a champion row
      // would resolve to the roster's short "Kael" and prove nothing).
      {
        id: "long",
        championId: 0,
        finishedMs: NOON - 20 * 60_000,
        meta: {
          championName: null,
          summary: "eHP",
          builds: 3,
          complete: false,
          theorycraft: true,
          team: {
            // An id no stored team answers for: the row wears the "team no
            // longer here" mark too, so THREE marks compete with the name.
            teamId: "gone-team",
            teamName: "A team whose name runs on far past the width this row can ever give it",
            members: [{ heroId: 60, name: "Kael" }],
          },
        },
        locked: false,
      },
    ],
  });
  await page.getByRole("button", { name: "Run history" }).click();
  const menu = page.getByRole("menu");

  // Both marks are whole and inside the paper — the thing a name squeezing
  // its neighbours out would break. A state is a
  // MARK now (a glyph carrying the word as its name), so two fit the fixed
  // status track where two word badges grew into the name.
  const partial = menu.getByRole("img", { name: "partial" });
  await expect(partial).toBeVisible();
  await expect(menu.getByRole("img", { name: "theorycraft" })).toBeVisible();
  // And the NAME still has the room the row promises it: the long name is
  // ellipsed, not squeezed to a sliver. Measured against the paper rather
  // than in CSS pixels — the boxes Playwright reports here come back scaled
  // by a constant factor, and a ratio is immune to it: the name floor is
  // 200 of a 658 menu, and three marks in the status track must not eat
  // into it.
  // Polled: the menu opens with a transition and the row's face strip fits
  // itself after landing, so one early read can catch the row mid-layout.
  const nameBox = menu.getByText(/A team whose name/);
  await expect
    .poll(async () => (await nameBox.boundingBox())!.width / (await menu.boundingBox())!.width)
    .toBeGreaterThan(0.27);
  const paper = await menu.boundingBox();
  const badge = await partial.boundingBox();
  expect(badge!.width).toBeGreaterThan(8);
  expect(badge!.x + badge!.width).toBeLessThanOrEqual(paper!.x + paper!.width + 1);

  await shoot(page, "run-history-long-name");
});

test("the past-battle rows carry outcome and boss as badges", async ({ page }) => {
  await openOptimizer(page, {
    fight_archive_list: [
      fight("f1", NOON - 30 * 60_000, ["Kael", "Athel"], [1001, 1022], false, true),
      fight("f2", NOON - 3 * 3600_000, ["Kael"], [1001], true, false, 7),
      fight("f3", NOON - DAY_MS, ["Athel", "Kael"], [1022, 1001], null, true, 0),
    ],
  });
  // The archive's rows live in the subject dialog's "Past battle" tab now
  // — the same PickMenu, laid inline behind one door.
  await openSubject(page, "Past battle");
  const menu = page.getByRole("menu");

  // Outcome and boss are both MARKS — a green tick, a red cross, a flame —
  // each carrying its word as the accessible name.
  await expect(menu.getByRole("img", { name: "Lost" })).toBeVisible();
  await expect(menu.getByRole("img", { name: "Won" })).toBeVisible();
  await expect(menu.getByRole("img", { name: "Boss" }).first()).toBeVisible();
  // Day headings group the rows, and the outcome no longer collides with the
  // detail line — "12 turns" is fully visible rather than "12 tu…".
  await expect(menu.getByText("Today")).toBeVisible();
  await expect(menu.getByText(/12 turns/)).toBeVisible();
  // The row is TITLED by its place; BOTH sides are faces, never names in the
  // title ("showing icons and names at the same time
  // often doesn't make sense", and the same for the opponents).
  await expect(menu.getByText("Stage 1250").first()).toBeVisible();
  await expect(menu.getByText("Kael · Athel")).toHaveCount(0);
  await expect(menu.getByRole("img", { name: "Kael" }).first()).toBeVisible();
  await expect(menu.getByRole("img", { name: "Hellrazor" }).first()).toBeVisible();

  await shoot(page, "past-battle");
});

test("every fight row draws its opponents as faces under the place", async ({ page }) => {
  // The opponents are PORTRAITS, on the line under the place, for every kind
  // of fight ("I want the opposing champ icons below
  // the area title, for all stages"). They were names, which ran to an
  // ellipsis on any real team and said nothing at a glance.
  const arena = {
    ...fight("arena", NOON - 30 * 60_000, ["Kael"], [1001], true, false),
    // 3019001 is Classic Arena's first stage id, from the real corpus: an
    // invented id resolves to nothing and takes the "place not recorded"
    // branch, which is a different row entirely.
    stageId: 3019001,
    enemies: ["Hellrazor", "Athel"],
    enemyTypeIds: [22066, 1022],
  };
  await openOptimizer(page, { fight_archive_list: [arena] });
  // The archive's rows live in the subject dialog's "Past battle" tab now
  // — the same PickMenu, laid inline behind one door.
  await openSubject(page, "Past battle");
  const menu = page.getByRole("menu");

  // Titled by WHERE — the arenas included, now that the opponents have a
  // place of their own to be drawn in.
  await expect(menu.getByText("Arena").first()).toBeVisible();
  await expect(menu.getByRole("img", { name: "Hellrazor" }).first()).toBeVisible();
  // Both sides are drawn, and they are different strips: the team is still
  // its own, so a row shows who fought and who was fought at once.
  await expect(menu.getByRole("img", { name: "Kael" }).first()).toBeVisible();
});

test("a champion still owned wears her rarity ring in the fight list", async ({ page }) => {
  // The rings were missing on the Battle picker's rows and present on these:
  // the seed menus joined the capture's type ids to
  // the roster and the picker did not, so the same champion drew framed in
  // one list and bare in the other. ONE resolver does the join for every list
  // now, and a champion the account still has is drawn from her roster row.
  await openOptimizer(page, {
    fight_archive_list: [fight("f1", NOON - 30 * 60_000, ["Kael"], [1001], false, false)],
  });
  // The archive's rows live in the subject dialog's "Past battle" tab now
  // — the same PickMenu, laid inline behind one door.
  await openSubject(page, "Past battle");
  const menu = page.getByRole("menu");

  // Kael is on the roster and Hellrazor never was, so the two are drawn by
  // DIFFERENT renderers: hers takes its ring from her rarity (`ChampAvatar`),
  // his is the shipped art in the theme's `divider` grey (`ArtAvatar`), all a
  // capture's type id can give. The two rings differing is the join having
  // run — before this, both sides drew as art and every ring was grey.
  //
  // Asserted as "not the art grey" rather than as a rarity colour: the mock
  // corpus spells its rarities lowercase, so `RARITY_COLORS` misses and a
  // fixture champion rings transparent. A colour assertion would pass here
  // for the wrong reason.
  const ringOf = async (name: string) =>
    await menu
      .getByRole("img", { name })
      .first()
      .evaluate((el) => {
        const box = el.closest("div");
        return box == null ? null : getComputedStyle(box).borderColor;
      });
  expect(await ringOf("Kael")).not.toBe(await ringOf("Hellrazor"));
});

test("a long enemy side stays inside the paper, as faces rather than a run-on line", async ({
  page,
}) => {
  // A real fight's enemy side runs to five named champions. As TEXT that line
  // took its width from the names while the title above it stopped at the
  // column edge, so it ran out over the row's own when-column and past the
  // paper — and even fixed, it ellipsed after two
  // names and told a reader nothing.
  //
  // Faces are the answer to both: five portraits are a
  // fixed width that no name length can push, and each still carries its name
  // on hover. What this pins is the containment the old line kept breaking.
  const enemies = [
    "Yncensa Grail-bearer",
    "Criodan the Blue",
    "Greathoof Loriaca",
    "Genzin",
    "Grand Charmaine",
  ];
  await openOptimizer(page, {
    fight_archive_list: [
      {
        ...fight("long", NOON - 30 * 60_000, ["Kael"], [1001], false, false),
        enemies,
        enemyTypeIds: [22066, 22067, 22068, 22069, 22070],
      },
    ],
  });
  // The archive's rows live in the subject dialog's "Past battle" tab now
  // — the same PickMenu, laid inline behind one door.
  await openSubject(page, "Past battle");
  const menu = page.getByRole("menu");

  const paper = (await menu.boundingBox())!;
  const title = (await menu.getByText("Stage 1250").boundingBox())!;

  // Every opponent is drawn, and the whole strip stays inside the paper —
  // the containment the text line could not hold.
  const faces = menu.getByRole("img", { name: /Yncensa|Criodan|Greathoof|Genzin|Charmaine/ });
  await expect(faces).toHaveCount(enemies.length);
  for (const box of await faces.all()) {
    const at = (await box.boundingBox())!;
    expect(at.x).toBeGreaterThanOrEqual(paper.x);
    expect(at.x + at.width).toBeLessThanOrEqual(paper.x + paper.width);
    // …and under the title, which is the layout the user asked for.
    expect(at.y).toBeGreaterThanOrEqual(title.y + title.height - 1);
  }
});

test("a fight with more champions than the strip draws ends in a +N, never a wider strip", async ({
  page,
}) => {
  // EIGHT champions in one fight — two more than the strip draws. The row
  // that reached a user had five and its portraits already ran under the
  // outcome badge, because the cell reserved 104px for a strip that spans 170.
  const extra = [2, 3, 4, 5, 6, 7].map((n) => ({
    id: 60 + n,
    typeId: 2000 + n,
    name: `Champ ${n}`,
  }));
  await openOptimizer(page, {
    store_get: storeWithChampions(extra),
    fight_archive_list: [
      fight(
        "big",
        NOON - 30 * 60_000,
        ["Kael", "Athel", ...extra.map((c) => c.name)],
        [1001, 1022, ...extra.map((c) => c.typeId)],
        false,
        true,
      ),
    ],
  });
  // The archive's rows live in the subject dialog's "Past battle" tab now
  // — the same PickMenu, laid inline behind one door.
  await openSubject(page, "Past battle");
  const menu = page.getByRole("menu");

  // Six drawn, and the other two counted rather than crammed in. Real
  // PORTRAITS (`<img>`), not the status marks beside them — those are
  // `role="img"` spans and would inflate this count. The OPPONENT's face is
  // excluded by name: the row draws both sides now,
  // and this is a claim about the TEAM strip's cap.
  await expect(menu.getByText("+2")).toBeVisible();
  const team = menu.locator('img:not([alt="Hellrazor"])');
  expect(await team.count()).toBeLessThanOrEqual(6);

  // THE CLIPPING. The strip has to end before the outcome mark starts —
  // portraits sliding under it is the whole report.
  const strip = (await menu.getByText("+2").boundingBox())!;
  const lost = (await menu.getByRole("img", { name: "Lost" }).boundingBox())!;
  expect(strip.x + strip.width).toBeLessThanOrEqual(lost.x);

  // …and the count OVERLAYS the last portrait rather than following it, so
  // a big number costs the name nothing ("+293" on a
  // team of 300 pushed the name and its detail line right). It sits over
  // the portraits, and left of where the name begins.
  const faces = await team.all();
  const last = (await faces[faces.length - 1]!.boundingBox())!;
  expect(strip.x).toBeLessThan(last.x + last.width);
  const title = (await menu.getByText("Stage 1250").boundingBox())!;
  expect(strip.x + strip.width).toBeLessThanOrEqual(title.x);

  await shoot(page, "past-battle-many");
});

test("the team picker: members are the faces, and a long name cannot widen the menu", async ({
  page,
}) => {
  // Two teams: one named after its members, the way an unnamed team is, so
  // the row carries a name far wider than any menu should grow to.
  await openOptimizer(page, {
    store_get: storeWithTeams({
      short: teamOf([60, 61], { name: "Rot #3" }),
      long: teamOf([60, 61], {
        name: "Siegfrund the Nephilim · Talenna Soulseer · Dorothy Gale · The Cowardly Lion · The Tin Woodman",
        unnamed: true,
      }),
    }),
  });
  // The stored teams are the subject dialog's "Team" tab now
  // — the same PickMenu rows, behind one door.
  await openSubject(page, "Team");
  const menu = page.getByRole("menu");
  await expect(menu.getByText("Rot #3")).toBeVisible();

  // THE WIDTH. A team's name is the game's own text and runs long; a menu
  // sized to its widest row grew past the window.
  // The pick menu is as wide as its tracks plus the name's floor, and not
  // one pixel wider for a long name.
  const paper = (await menu.boundingBox())!;
  expect(paper.width).toBeLessThanOrEqual(700);

  // THE FACES. The members are the strip — so a row
  // shows its two portraits, and the name begins where every pick row's
  // name begins: after the strip's cell.
  const row = menu.getByRole("menuitem", { name: /Rot #3/ });
  expect(await row.locator("img").count()).toBe(2);
  const name = (await menu.getByText("Rot #3").boundingBox())!;
  expect(name.x - paper.x).toBeGreaterThan(100);

  // THE UNNAMED TEAM keeps its stored name (the button and the rail show
  // the same one), ellipsed inside the name column rather than widening the
  // menu.
  // The name ellipses in ITS OWN box — the one the title's colour dot
  // leaves it — so that box is what is measured: it ends inside the paper,
  // and it holds more text than it shows.
  const line = await menu.getByText(/Siegfrund the Nephilim/).evaluate((el) => {
    const b = el.getBoundingClientRect();
    return { right: b.x + b.width, clipped: el.scrollWidth > el.clientWidth };
  });
  expect(line.right).toBeLessThanOrEqual(paper.x + paper.width);
  expect(line.clipped).toBe(true);
  // No DRAFT mark: the "Unnamed · from the Optimizer" heading above the row
  // already says it, and a mark that restates its own group says nothing.
  // The row's own line still says how to keep it.
  await expect(menu.getByRole("img", { name: "Draft" })).toHaveCount(0);
  await expect(menu.getByText(/Name it to keep it/)).toBeVisible();

  await shoot(page, "team-picker");
});

test("a confirm dialog has one filled verb and a bordered way out", async ({ page }) => {
  await openOptimizer(page, {
    store_history_list: [historyRow("a", 60, "Kael", "eHP", NOON - 20 * 60_000)],
  });
  await page.getByRole("button", { name: "Run history" }).click();
  await page.getByRole("menu").getByText("Clear history…").click();

  const dialog = page.getByRole("dialog");
  const cancel = dialog.getByRole("button", { name: "Cancel" });
  const clear = dialog.getByRole("button", { name: "Clear", exact: true });
  await expect(cancel).toBeVisible();
  await expect(clear).toBeVisible();

  // Cancel is outlined — visibly a BUTTON, not a text link
  // — while the verb is the filled one.
  const border = await cancel.evaluate((el) => getComputedStyle(el).borderTopWidth);
  expect(parseFloat(border)).toBeGreaterThan(0);
  const fill = await clear.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(fill).not.toBe("rgba(0, 0, 0, 0)");

  await shoot(page, "confirm", "dialog");
});

test("a menu wears the app's paper, not a lighter gray plate", async ({ page }) => {
  await openOptimizer(page, {
    store_history_list: [historyRow("a", 60, "Kael", "eHP", NOON - 20 * 60_000)],
  });
  await page.getByRole("button", { name: "Run history" }).click();

  // MUI's dark scheme washes every elevated Paper with white; the theme turns
  // that off, so a menu is the same navy as a panel.
  const paper = page.locator(".MuiMenu-paper").first();
  const image = await paper.evaluate((el) => getComputedStyle(el).backgroundImage);
  expect(image).toBe("none");
});

test("a team ticked in a catalogue wears its faces in the pick row's track", async ({ page }) => {
  // One row shape per gesture: a team PICKED wears
  // its faces in a fixed track before its name, and a team TICKED — the gear
  // pool's Protect teams — wears them in the same track, so the two menus
  // line up. It was a mini strip glued to the label, a third team row that
  // existed in this one popover.
  await openOptimizer(page, {
    store_get: storeWithTeams({ t1: teamOf([60, 61], { name: "Rot #3" }) }),
  });
  await page.getByRole("tab", { name: "Slots & Glyphs", exact: true }).click();
  const card = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Gear pool", { exact: true }) })
    .first();
  await fieldRow(card, "Protect teams").getByRole("button", { name: /add/i }).first().click();
  const row = page.getByRole("menuitem", { name: /Rot #3/ });
  await expect(row).toBeVisible();
  // Both members, as PORTRAITS, and the name begins after the faces track —
  // the same floor the team picker's rows keep (see the test above).
  expect(await row.locator("img").count()).toBe(2);
  const name = (await row.getByText("Rot #3").boundingBox())!;
  const at = (await row.boundingBox())!;
  expect(name.x - at.x).toBeGreaterThan(100);

  await shoot(page, "catalog-protect-teams");
});

test("a routine's team button shows the name and its arrow, and a crypt stays one line", async ({
  page,
}) => {
  // A Banner Lord team of six with a long name: the case that used to push
  // the name and the arrow out of the button.
  const extra = [62, 63, 64, 65, 66].map((id) => ({
    id,
    typeId: ATHEL_DISTINCT,
    name: "Athel",
  }));
  const name = "Banner Lords for the crypt, the long one";
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      store_get: storeWithTeams(
        {
          la: teamOf([61, 62, 63, 64, 65, 66], { name, battle: { place: { t: "liveArena" } } }),
        },
        { athelTypeId: ATHEL_DISTINCT, champions: extra },
      ),
      // A crypt takes a team of its own faction, by the game's faction key.
      hero_search: [heroRow(ATHEL_DISTINCT, "Athel", "BannerLords", "force", "rare")],
      store_load_family: byArg("family", { arenaLog: null, routines: null }),
      key_leg_saved_teams: [{ id: 9, name, position: 1, heroIds: [61, 62, 63, 64, 65, 66] }],
      key_leg_state: {
        clanBoss: null,
        factionWars: { keys: {}, best: [], hardOpen: false },
        doomTower: null,
        cursedCity: null,
        grimForest: null,
      },
    },
  });
  await page.setViewportSize({ width: 1500, height: 1000 });
  await page.goto("/");
  await openPage(page, "Routine");
  await page.getByRole("button", { name: "No routine yet" }).click();
  await page.getByRole("button", { name: "New routine" }).click();
  await addStep(page, "Faction Wars");
  const dialog = page.getByRole("dialog");
  // Whether and on which difficulty a crypt plays is ONE group.
  const played = dialog.getByRole("group", { name: "Banner Lord Crypt" });
  await expect(played.getByRole("button")).toHaveText(["Off", "Normal", "Hard"]);
  // Banner Lord is the first crypt: its team and way are the first ones.
  const button = dialog.getByRole("button", { name: "Teams" }).first();
  await button.click();
  await page.getByRole("menuitem", { name: new RegExp(name) }).click();

  await expect(button.getByText(name)).toBeVisible();
  // The arrow is inside the button, not clipped at its edge.
  const [b, arrow] = [await button.boundingBox(), await button.locator("svg").last().boundingBox()];
  expect(arrow!.x + arrow!.width).toBeLessThanOrEqual(b!.x + b!.width);
  // Two lines a crypt: the way stands beside its
  // team, and that line sits under its own crypt, above the next one.
  const way = dialog.getByRole("combobox", { name: "Battle mode" }).first();
  const next = dialog.getByRole("group", { name: "High Elf Crypt" });
  const [p, w, nx] = [
    await played.boundingBox(),
    await way.boundingBox(),
    await next.boundingBox(),
  ];
  const mid = (r: { y: number; height: number }) => r.y + r.height / 2;
  expect(Math.abs(mid(w!) - mid(b!))).toBeLessThan(12);
  expect(w!.y).toBeGreaterThan(p!.y + p!.height);
  expect(w!.y + w!.height).toBeLessThan(nx!.y);
  await shoot(page, "faction-wars-leg", "dialog");

  // The same button in the one-team legs: the name shows beside six faces.
  for (const [leg, shot] of [
    ["Demon Lord", "clan-boss-leg"],
    ["Doom Tower", "doom-tower-leg"],
    ["Live Arena", "live-arena-leg"],
  ] as const) {
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await addStep(page, leg);
    await dialog.getByRole("button", { name: "Team", exact: true }).click();
    await page.getByRole("menuitem", { name: new RegExp(name) }).click();
    await expect(
      dialog.getByRole("button", { name: "Team", exact: true }).getByText(name),
    ).toBeVisible();
    await shoot(page, shot, "dialog");
  }
});

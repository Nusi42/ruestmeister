/**
 * The gear accordion's two levels and its fold gestures.
 *
 * Artifacts group by SET, one level, as they always did. Accessories group by
 * the FACTION they lock to, and the sets nest inside that — a locked ring is
 * only ever wearable by that faction, so the faction is the coarser question.
 * A plain click folds one header; Ctrl+click or a RIGHT-click — the app's one
 * "all of them" gesture — folds or unfolds its siblings: every
 * group at both levels from a top-level header, the way the header bar's own
 * button does, and only that faction's sets from a set nested inside one.
 */
import { rightClickPick } from "./menus";
import { expect, test } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";

function artifactRow(id: number, kindId: number, setKindId: number, requiredFraction = 0) {
  return {
    id,
    kindId,
    setKindId,
    rankId: 5,
    rarityId: 4,
    level: 16,
    ascendLevel: 0,
    requiredFraction,
    readOnly: false,
    primary: { id: 1, isAbsolute: 1, statValue: 1000, glyphValue: 0, mValue: 0 },
    secondary: [],
  };
}

/**
 * Two artifacts (slots 1–2) and four accessories (slots 7–9): two locked to
 * Banner Lords across two different sets, one locked to High Elves, and one
 * unrestricted with no set at all — so every branch has a witness (both
 * levels, a faction with several sets, the "Any faction" bucket, and a set-0
 * group that has to wear the spider mark).
 */
function dump() {
  const base = DEFAULT_RESPONSES.store_get as Record<string, unknown>;
  return {
    ...base,
    artifacts: {
      artifacts: [
        artifactRow(9401, 1, 1),
        artifactRow(9402, 2, 1),
        artifactRow(9403, 7, 1, 1),
        artifactRow(9404, 8, 2, 1),
        artifactRow(9405, 9, 1, 2),
        artifactRow(9406, 7, 0, 0),
      ],
    },
  };
}

/** Opens the Gear screen on the fixture, showing the two artifacts.
 *
 *  `bothFamilies` turns the exclusive pair OFF, which the one spec that
 *  counts groups over the whole fixture needs: shipped, the family buttons
 *  SWAP families, so there is otherwise no way to have all six pieces on the
 *  board at once. */
async function gearScreen(page: import("@playwright/test").Page, { bothFamilies = false } = {}) {
  const config = DEFAULT_RESPONSES.get_config as Record<string, unknown>;
  await mockTauri(page, {
    overrides: {
      store_get: dump(),
      ...(bothFamilies ? { get_config: { ...config, gear: { family_exclusive: false } } } : {}),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Gear" }).click();
  await expect(page.getByText("2 of 6 pieces", { exact: false })).toBeVisible();
}

/** Switches the board to the four accessories, the artifacts dropping off it
 *  (the shipped default shows one family at a time).
 *
 *  Anchored on "4 of 6" rather than a bare "6 pieces": the summary is a
 *  single node reading "4 of 6 pieces in 4 groups", so the loose substring
 *  matched a filtered board just as happily as an unfiltered one and said
 *  nothing about which was on screen. */
async function showAccessories(page: import("@playwright/test").Page) {
  // One family at a time is a tab strip.
  await page.getByRole("tab", { name: "Accessories", exact: true }).click();
  await expect(page.getByText("4 of 6 pieces", { exact: false })).toBeVisible();
}

test("accessories fold by faction, with their sets nested inside", async ({ page }) => {
  await gearScreen(page);
  // Accessories are off by default — the screen opens on artifacts, which
  // stay ONE level: a set group, with no faction header above it.
  await expect(page.getByRole("button", { name: /^Life/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Banner Lords/ })).toHaveCount(0);

  await showAccessories(page);

  // The outer level: one group per faction, the unrestricted bucket leading.
  // Folded, the whole outer level fits the viewport (the grid windows its
  // slices, so an expanded High Elves sits below the fold and out of the DOM).
  const anyFaction = page.getByRole("button", { name: /Any faction/ });
  const bannerLords = page.getByRole("button", { name: /Banner Lords/ });
  await page.getByRole("button", { name: "Collapse every group" }).first().click();
  await expect(anyFaction).toBeVisible();
  await expect(bannerLords).toBeVisible();
  await expect(page.getByRole("button", { name: /High Elves/ })).toBeVisible();
  await page.getByRole("button", { name: "Expand every group" }).first().click();

  // Banner Lords holds two pieces across two SETS — Life and Offense — and
  // both of those headers nest under it. Offense is the fixture's ONLY
  // Offense piece, so it names that nested group unambiguously.
  await expect(bannerLords).toContainText("2");
  const offense = page.getByRole("button", { name: /^Offense/ });
  await expect(offense).toBeVisible();

  // Folding the faction takes its sets with it — the header itself stays,
  // still stating the two pieces it holds.
  await bannerLords.click();
  await expect(offense).toHaveCount(0);
  await expect(bannerLords).toBeVisible();
  await expect(bannerLords).toContainText("2");

  // Unfolding restores the sets it was hiding, in the state they were left.
  await bannerLords.click();
  await expect(offense).toBeVisible();

  // A nested set's glyph folds the sets of its faction and nothing else.
  const offenseBar = offense.locator("..");
  await offenseBar.getByRole("button", { name: "Collapse every group" }).click();
  await expect(offense).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("button", { name: /^Life/ }).first()).toBeVisible();
  await expect(bannerLords).toHaveAttribute("aria-expanded", "true");
  await expect(anyFaction).toHaveAttribute("aria-expanded", "true");
  await offenseBar.getByRole("button", { name: "Expand every group" }).click();
  await expect(offense).toHaveAttribute("aria-expanded", "true");
});

test("ctrl+click on a group arrow folds or unfolds every group", async ({ page }) => {
  await gearScreen(page);
  await showAccessories(page);

  const collapseAll = page.getByRole("button", { name: "Collapse every group" }).first();
  await expect(collapseAll).toBeVisible();

  // Ctrl+click an EXPANDED group: everything folds, and the header's own
  // button flips to the opposite verb — the two controls share one state.
  await page.getByRole("button", { name: /Any faction/ }).click({ modifiers: ["Control"] });
  await expect(page.getByRole("button", { name: "Expand every group" }).first()).toBeVisible();

  // While everything is folded only the top-level groups show: the artifact
  // set, and one per faction. The nested sets are gone with their factions.
  await expect(page.getByRole("button", { name: /^Offense/ })).toHaveCount(0);

  // Ctrl+click a COLLAPSED one: everything unfolds again, nested sets and all.
  await page.getByRole("button", { name: /Any faction/ }).click({ modifiers: ["Control"] });
  await expect(page.getByRole("button", { name: "Collapse every group" }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /^Offense/ })).toBeVisible();

  // A PLAIN click still folds only the one group it names — everything else
  // stays open, so the header keeps offering "Collapse every group".
  await page.getByRole("button", { name: /Any faction/ }).click();
  await expect(page.getByRole("button", { name: "Collapse every group" }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /^Offense/ })).toBeVisible();
});

test("right-click offers every group, the way Ctrl+click does", async ({ page }) => {
  await gearScreen(page);
  await showAccessories(page);

  // A right-click on a top-level header is the fold-everything gesture — and
  // the native browser menu never appears in its place.
  const bannerLords = page.getByRole("button", { name: /Banner Lords/ });
  const offense = page.getByRole("button", { name: /^Offense/ });
  await expect(offense).toBeVisible();

  await rightClickPick(page, bannerLords, "Collapse all of them");
  await expect(page.getByRole("button", { name: "Expand every group" }).first()).toBeVisible();
  await expect(offense).toHaveCount(0);
  await rightClickPick(page, bannerLords, "Expand all of them");
  await expect(page.getByRole("button", { name: "Collapse every group" }).first()).toBeVisible();
  await expect(offense).toBeVisible();
});

test("on a set inside a faction, the gesture folds that faction's sets only", async ({ page }) => {
  await gearScreen(page);
  await showAccessories(page);

  // Two nested Life headers: Banner Lords' and High Elves'. Offense is Banner
  // Lords' only. Folding Offense's siblings takes Banner Lords' Life with it
  // and leaves High Elves' alone — so the board is not "all collapsed". A
  // folded SET keeps its header (only its cards go), so the fold is read off
  // the header's expanded state.
  const life = page.getByRole("button", { name: /^Life/ });
  const lifeFolded = page.getByRole("button", { name: /^Life/, expanded: false });
  const offense = page.getByRole("button", { name: /^Offense/ });
  await expect(life).toHaveCount(2);
  await expect(lifeFolded).toHaveCount(0);

  await offense.click({ modifiers: ["Control"] });
  await expect(offense).toHaveAttribute("aria-expanded", "false");
  await expect(lifeFolded).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Collapse every group" }).first()).toBeVisible();

  // The right-click menu on the folded header opens the faction's sets again.
  await rightClickPick(page, offense, "Expand all of them");
  await expect(offense).toHaveAttribute("aria-expanded", "true");
  await expect(lifeFolded).toHaveCount(0);
});

test("the group count states the sets, and folding does not shrink it", async ({ page }) => {
  // The one spec here that needs BOTH families on the board — it counts the
  // groups the whole fixture forms, artifacts included.
  await gearScreen(page, { bothFamilies: true });
  await page.getByRole("button", { name: "Accessories", exact: true }).click();
  // Both families on the board: no "n of 6" narrowing, just the whole six.
  await expect(page.getByText(/^6 pieces/)).toBeVisible();

  // Five SET groups over the six pieces: the artifacts' Life, and the four
  // the accessories form. A faction is a fold ABOVE those, not one of them.
  await expect(page.getByText("in 5 groups", { exact: false })).toBeVisible();

  // Folding a faction hides its sets but must not appear to shrink the
  // collection — the number says how the pieces divide, not what is on screen.
  await page.getByRole("button", { name: /Banner Lords/ }).click();
  await expect(page.getByText("in 5 groups", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Collapse every group" }).first().click();
  await expect(page.getByText("in 5 groups", { exact: false })).toBeVisible();
});

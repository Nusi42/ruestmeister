/**
 * The champion portrait grid stays PAINTED while it scrolls.
 *
 * The grid is virtualized off React state, so the browser moves the pixels
 * before the cells re-render. A fast wheel outran that and left the viewport
 * visibly blank mid-scroll ("the scroll jumps up and
 * down" — a free-spinning Logitech wheel).
 */
import { expect, test } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";

/** The default account store, but with a roster big enough to virtualize. */
function rosterOf(n: number) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as {
    champions: { champions: unknown[] };
  };
  dump.champions.champions = Array.from({ length: n }, (_, i) => ({
    id: 1000 + i,
    typeId: 1001 + (i % 50),
    name: `Champ ${i}`,
    level: 60,
    grade: 6,
    ascendLevel: 5,
    empowerLevel: 0,
    blessingGrade: 0,
    marker: 0,
    inStorage: false,
    inReserve: false,
    locked: false,
    artifacts: [],
  }));
  return dump;
}

test("a fast wheel never paints a blank band", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await mockTauri(page, {
    overrides: {
      store_get: rosterOf(600),
      get_config: {
        ...(DEFAULT_RESPONSES.get_config as object),
        roster: {
          show_collection: true,
          show_vault: true,
          show_reserve: true,
          // This suite measures the PORTRAIT grid, so the Champions screen
          // has to open as one.
          view_champions: "grid",
          view_picker: "grid",
          view_teams: "card",
        },
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  // Wait for the virtualized grid itself, not a label: cells show a short
  // name that may be truncated.
  await expect
    .poll(async () =>
      page.evaluate(
        () =>
          [...document.querySelectorAll("div")].filter(
            (d) => d.scrollHeight > d.clientHeight + 50 && getComputedStyle(d).overflowY === "auto",
          ).length,
      ),
    )
    .toBeGreaterThan(0);

  // Watch EVERY frame, not just the settled state: the defect was a single
  // unpainted frame between the scroll and the re-render, which a
  // scroll-then-assert test cannot see.
  await page.evaluate(() => {
    const el = [...document.querySelectorAll("div")].find(
      (d) => d.scrollHeight > d.clientHeight + 50 && getComputedStyle(d).overflowY === "auto",
    );
    if (!el) throw new Error("no scrolling grid found");
    (window as unknown as { __worstBlank: number }).__worstBlank = 0;
    const tick = () => {
      const r = el.getBoundingClientRect();
      const cells = [...el.querySelectorAll("[class*=MuiStack-root]")].filter((c) => {
        const b = c.getBoundingClientRect();
        return b.width > 50 && b.width < 140;
      });
      let blank = r.height;
      if (cells.length) {
        const tops = cells.map((c) => c.getBoundingClientRect().top);
        const bots = cells.map((c) => c.getBoundingClientRect().bottom);
        blank = Math.max(0, Math.min(...tops) - r.top) + Math.max(0, r.bottom - Math.max(...bots));
      }
      const w = window as unknown as { __worstBlank: number };
      w.__worstBlank = Math.max(w.__worstBlank, blank);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

  await page.mouse.move(700, 500);
  for (let i = 0; i < 30; i++) await page.mouse.wheel(0, 300);
  await page.waitForTimeout(300);

  const worst = await page.evaluate(
    () => (window as unknown as { __worstBlank: number }).__worstBlank,
  );
  // The grid's own 8px padding is the floor; anything beyond it is a gap the
  // user sees. Measured ~33px before the fix, 8px after.
  expect(worst, `worst blank band during a fast wheel: ${worst}px`).toBeLessThanOrEqual(16);
});

/**
 * The scroller has SCROLL ANCHORING OFF, and its content height does not move
 * with the scroll position.
 *
 * The grid scrolled up and down on its own after the wheel had stopped (the same free-spinning
 * Logitech wheel). Scroll anchoring
 * is Chromium's default: it picks an anchor element and silently corrects
 * scrollTop when the DOM around it shifts. In a virtualized list the DOM shifts
 * BECAUSE of the scroll, so the correction fires onScroll → new window →
 * anchor unmounts → another correction, and it never converges.
 *
 * Asserted as the PROPERTY, not by reproducing the wobble: Playwright's
 * synthetic wheel delivers discrete deltas and never lands mid-momentum, so it
 * cannot drive the loop — a behavioural test here passed with the bug present
 * (verified) and would have been a false guard. The height invariant below is
 * the behavioural half that IS reachable.
 */
test("the scroller opts out of scroll anchoring", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await mockTauri(page, {
    overrides: {
      store_get: rosterOf(600),
      get_config: {
        ...(DEFAULT_RESPONSES.get_config as object),
        roster: {
          show_collection: true,
          show_vault: true,
          show_reserve: true,
          // This suite measures the PORTRAIT grid, so the Champions screen
          // has to open as one.
          view_champions: "grid",
          view_picker: "grid",
          view_teams: "card",
        },
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();

  const anchor = async () =>
    page.evaluate(
      () =>
        [...document.querySelectorAll("div")]
          .filter(
            (d) => d.scrollHeight > d.clientHeight + 50 && getComputedStyle(d).overflowY === "auto",
          )
          .map((d) => getComputedStyle(d).overflowAnchor)[0] ?? null,
    );
  // Polling the VALUE, not merely "something scrollable exists": while the
  // page is still mounting, the first scrollable div can be an outer one that
  // legitimately anchors, and a poll that stops at non-null latches onto it
  // and reads "auto". Under parallel workers that mount takes long enough to
  // lose the race (it always won when the spec ran alone).
  await expect
    .poll(anchor, { message: "the virtualized scroller must set overflow-anchor: none" })
    .toBe("none");
});

/**
 * The scrollable height is INVARIANT under scrolling. The spacers above and
 * below the mounted band are computed from a column count the component derives
 * itself; if that ever disagreed with the real layout, the content height would
 * change as the window moved — which is exactly the input scroll anchoring (and
 * the browser's own clamping) turns into a wobble.
 */
test("the grid content height does not change as it scrolls", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await mockTauri(page, {
    overrides: {
      store_get: rosterOf(1600),
      get_config: {
        ...(DEFAULT_RESPONSES.get_config as object),
        roster: {
          show_collection: true,
          show_vault: true,
          show_reserve: true,
          // This suite measures the PORTRAIT grid, so the Champions screen
          // has to open as one.
          view_champions: "grid",
          view_picker: "grid",
          view_teams: "card",
        },
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await expect
    .poll(async () =>
      page.evaluate(
        () =>
          [...document.querySelectorAll("div")].filter(
            (d) => d.scrollHeight > d.clientHeight + 50 && getComputedStyle(d).overflowY === "auto",
          ).length,
      ),
    )
    .toBeGreaterThan(0);

  await page.evaluate(() => {
    const el = [...document.querySelectorAll("div")].find(
      (d) => d.scrollHeight > d.clientHeight + 50 && getComputedStyle(d).overflowY === "auto",
    );
    if (!el) throw new Error("no scrolling grid found");
    const seen = new Set<number>();
    (window as unknown as { __heights: Set<number> }).__heights = seen;
    const tick = () => {
      seen.add(el.scrollHeight);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

  await page.mouse.move(700, 500);
  for (let i = 0; i < 30; i++) await page.mouse.wheel(0, 400);
  await page.waitForTimeout(400);

  const heights = await page.evaluate(() => [
    ...(window as unknown as { __heights: Set<number> }).__heights,
  ]);
  expect(heights, `content height moved while scrolling: ${heights.join(", ")}`).toHaveLength(1);
});

/**
 * The selection border CONTAINS the star row. The stars are absolutely
 * positioned above the avatar box, so without reserved top padding they paint
 * outside the cell and the selected outline cuts through them.
 */
test("the selection border encloses the star row", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await mockTauri(page, {
    overrides: {
      store_get: rosterOf(60),
      get_config: {
        ...(DEFAULT_RESPONSES.get_config as object),
        roster: {
          show_collection: true,
          show_vault: true,
          show_reserve: true,
          // This suite measures the PORTRAIT grid, so the Champions screen
          // has to open as one.
          view_champions: "grid",
          view_picker: "grid",
          view_teams: "card",
        },
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();

  // Located by GEOMETRY, like the blank-band test above: a cell's label is the
  // short name and may be clamped, so matching on text is unreliable. A cell
  // is the square Stack sized from CONTROLS.champGrid.cell. Measured in ONE
  // browser call so the element that is clicked is the element that is read —
  // an index handed back to a locator can point somewhere else after a
  // re-render. The cell is NOT square (`champGrid.cellW` 88 × `cell` 116):
  // width holds the portrait, height holds the portrait plus a two-line name
  // band, so it is matched on both bounds rather than on being square.
  //
  // The worst overhang over EVERY cell, not just one: `starLift` is uniform,
  // but a cell with fewer stars must not mask a regression in a full row.
  const worstOverhang = async () =>
    page.evaluate(() => {
      const cells = [...document.querySelectorAll("[class*=MuiStack-root]")].filter((e) => {
        const b = e.getBoundingClientRect();
        return b.width > 50 && b.width < 140 && b.height > b.width && b.height < 140;
      });
      const withStars = cells.filter((c) => c.querySelectorAll("svg").length > 0);
      // Positive = "not measurable yet", so the poll below keeps waiting
      // rather than comparing against null the moment the grid is empty.
      if (!withStars.length) return Number.POSITIVE_INFINITY;
      return Math.max(
        ...withStars.map((c) => {
          const top = c.getBoundingClientRect().top;
          const stars = [...c.querySelectorAll("svg")].map((s) => s.getBoundingClientRect().top);
          return top - Math.min(...stars);
        }),
      );
    });

  // Polled to the ASSERTION, not to "a starred cell exists" — the same race as
  // the anchoring spec above: cells are still being laid out when the first
  // one appears, and a single read taken then measures a row whose stars have
  // not yet settled into the cell's reserved top padding.
  await expect
    .poll(worstOverhang, { message: "star row overhang beyond the cell top (px)" })
    .toBeLessThanOrEqual(0);
});

/**
 * SCROLLING SKELETONS. Overscan keeps a flick painted,
 * but with the REAL cells — and a free-spinning wheel drags in hundreds of
 * avatars or cards at once. While a scroll is in flight, a cell that was never
 * drawn at idle is a skeleton (the same box, sketched); once the wheel stops
 * they fill in. A normal wheel notch stays inside the overscan band and never
 * sees one.
 *
 * Every frame is watched, as above: the skeletons exist only mid-flick.
 */
for (const view of ["grid", "card"] as const) {
  test(`a flick paints skeletons in the ${view} view, and they fill in when it stops`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await mockTauri(page, {
      overrides: {
        store_get: rosterOf(600),
        get_config: {
          ...(DEFAULT_RESPONSES.get_config as object),
          roster: {
            show_collection: true,
            show_vault: true,
            show_reserve: true,
            view_champions: view,
            view_picker: "grid",
            view_teams: "card",
          },
        },
      },
    });
    await page.goto("/");
    await page.getByRole("button", { name: "Champions", exact: true }).click();
    const scroller = () =>
      [...document.querySelectorAll("div")].find(
        (d) => d.scrollHeight > d.clientHeight + 50 && getComputedStyle(d).overflowY === "auto",
      );
    await expect.poll(async () => page.evaluate(`(${scroller})() != null`)).toBe(true);

    // Nothing sketched at rest.
    const skeletons = () =>
      page.evaluate(
        `(${scroller})()?.querySelectorAll(".MuiSkeleton-root").length ?? -1`,
      ) as Promise<number>;
    expect(await skeletons()).toBe(0);

    await page.evaluate(`
      (() => {
        const el = (${scroller})();
        window.__maxSkeletons = 0;
        const tick = () => {
          window.__maxSkeletons = Math.max(
            window.__maxSkeletons,
            el.querySelectorAll(".MuiSkeleton-root").length,
          );
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      })()
    `);
    await page.mouse.move(700, 500);
    // Past the overscan band in a burst: the cells it drags in were never
    // drawn, so they are the skeletons.
    for (let i = 0; i < 12; i++) await page.mouse.wheel(0, 900);
    const seen = (await page.evaluate("window.__maxSkeletons")) as number;
    expect(seen, "skeletons drawn during the flick").toBeGreaterThan(0);
    // ...and gone once it stops.
    await expect.poll(skeletons).toBe(0);
  });
}

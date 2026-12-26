/**
 * What the app runs on when the config read FAILS.
 *
 * `config` seeds the settings base every stored run and champion row is
 * decoded against, the enemy presets, and which optional pages the nav
 * offers — so it is not a cosmetic value, and "null" is not a harmless
 * answer. Two things have to hold:
 *
 *  - a failed read must not leave the surfaces WAITING on it. The Optimizer's
 *    store load waits for the config before decoding (otherwise every stored
 *    run reads as drifted), and it used to wait for a non-null `config` —
 *    which never arrives when `get_config` rejects, so the page sat on its
 *    loading state forever.
 *  - a failed read must still produce the DEFAULTS rather than nothing.
 *    `get_config` is infallible Rust-side (it clones a value already in
 *    memory), so a rejection means the IPC bridge is not answering yet;
 *    `readConfig` retries, then asks `default_config` — a second command that
 *    touches no shared state. Only if that fails too does the app fall
 *    through to the shipped fallbacks.
 *
 * The Sellfile Creator page is what proves the second: it is in the nav only
 * when the config says `sfc.embed`, so a spec whose `default_config` says so
 * and whose `get_config` rejects sees that page exactly when the fallback
 * reached the app. The enemy defaults would NOT prove it — `enemyDefaults(null)`
 * already answers with the shipped Squishy, so both paths name the same target.
 */
import { expect, test } from "./fixtures";
import { defaultConfigForTest, fails, mockTauri, slow } from "./tauri-mock";
import { enemyField } from "./enemy-card";

/** The factory defaults with the optional page turned ON — the one field
 *  whose answer is visible in the nav, so it can tell the fallback apart
 *  from the shipped fallbacks. */
function embedsSfc() {
  const base = defaultConfigForTest();
  return { ...base, sfc: { embed: true, serve: true, simple: true, autostart: false } };
}

test("a failing config read falls back to the factory defaults", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      get_config: fails("config file is locked"),
      default_config: embedsSfc(),
    },
  });
  await page.goto("/");

  // The fallback REACHED the app: the optional page is in the nav, which only
  // a config stating `sfc.embed` can put there.
  await expect(page.getByRole("button", { name: "Sellfile Creator" })).toBeVisible();
});

test("a failing config read still loads the Optimizer", async ({ page }) => {
  await mockTauri(page, { overrides: { get_config: fails("config file is locked") } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();

  // It LOADED — the store-load effect ran and cleared its loading state,
  // which is what gating on `configSettled` rather than on `config` buys.
  await expect(page.getByRole("tab", { name: /^Stats/ })).toBeVisible();
});

test("both config reads failing still loads the Optimizer", async ({ page }) => {
  // The bridge is genuinely gone. There is nothing to read and nothing to
  // fall back to, so the app runs on the shipped fallbacks — but it still
  // RUNS. Leaving every gated surface loading forever is the one outcome
  // that is never right.
  await mockTauri(page, {
    overrides: {
      get_config: fails("config file is locked"),
      default_config: fails("bridge is gone"),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();

  await expect(page.getByRole("tab", { name: /^Stats/ })).toBeVisible();
});

test("a slow config read still decodes the store against it", async ({ page }) => {
  // THE OTHER HALF of the wait, and the half that was not actually being
  // waited on. `loadStore` decodes every stored run and settings row against
  // `freshSettingsRef`, which is seeded from the config — decode before the
  // config lands and every field a stored run never stated resolves to the
  // shipped fallback while the live settings hold the CONFIGURED one, which
  // is the false "the settings changed since this run".
  //
  // Three effects call `loadStore`, and the FIRST-load one is the rarest:
  // the background account poll bumps `syncEpoch` within a second of startup,
  // so the sync effect is what usually fills `session.data`. With only the
  // first-load effect gated, the config wait guarded a path that never ran.
  //
  // A config aimed at a boss rather than the shipped Squishy is what makes
  // the difference observable: decoded too early, the Enemy card reads the
  // 140k/4500 pvp Squishy; decoded after the wait, it reads this.
  const aimed = defaultConfigForTest();
  await mockTauri(page, {
    overrides: {
      get_config: slow(
        {
          ...aimed,
          // Unaimed, so the numbers below ARE the answer rather than a cache
          // of what a named target said.
          enemy: { ...aimed.enemy, default_enemy: "", hp: 999_000, def: 1234, kind: "boss" },
        },
        700,
      ),
    },
  });
  await page.setViewportSize({ width: 1600, height: 1200 });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Scenario", exact: true }).click();

  // The configured DEF reached the Enemy card — so the decode waited for it.
  // Found by its LABEL (the shared `enemyField` helper), never by position:
  // the card's rows read in the enemy order now, and "first number" was DEF
  // only until they were reordered.
  await expect(enemyField(page, "DEF")).toHaveValue("1234");
});

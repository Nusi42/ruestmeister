/**
 * The chat window (`/?window=chat` in a browser; the `chat` window label in
 * the app): opens on its own, keeps its chats, and says plainly when this
 * machine has no WebGPU — headless Chromium runs with the GPU off, which is
 * exactly that case.
 */
import { acceptConfirm } from "./confirm";
import { expect, test } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri, readInvokeLog } from "./tauri-mock";

test("opens with a fresh chat and lists the tools for its focus", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/?window=chat");
  await expect(page.getByRole("button", { name: "New chat" })).toBeVisible();
  await expect(page.getByText("No model loaded")).toBeVisible();
  // The tool list is asked through the agent door, for the core focus.
  await expect
    .poll(async () =>
      (await readInvokeLog(page)).some(
        (c) => c.command === "agent_call" && c.args.method === "tools/list",
      ),
    )
    .toBe(true);
});

test("sending without a model opens the picker, which reports no WebGPU", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/?window=chat");
  await page.getByLabel("Message…").fill("hello");
  await page.getByRole("button", { name: "Send" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("This PC can't run a local model.")).toBeVisible();
  // The curated rows are listed, every one too big for a PC without a GPU.
  await expect(dialog.getByText("Qwen3.5-9B-q4f16_1-MLC")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Download and load" }).first()).toBeDisabled();
});

test("a chat is saved under its own id and can be deleted after asking", async ({ page }) => {
  const stored = {
    id: "aa11",
    title: "Arena defence gear",
    createdMs: 1,
    updatedMs: 2,
    model: null,
    focus: null,
    brief: "",
    messages: [{ role: "user", text: "hi", at: 1 }],
    results: {},
    nextResultId: 1,
  };
  await mockTauri(page, { overrides: { chat_list: [stored] } });
  await page.goto("/?window=chat");
  await expect(page.getByText("Arena defence gear")).toBeVisible();
  await expect(page.getByText("hi", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Chat actions", exact: true }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Delete the chat Arena defence gear?")).toBeVisible();
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect
    .poll(async () => (await readInvokeLog(page)).find((c) => c.command === "chat_delete")?.args.id)
    .toBe("aa11");
});

test("deleting another chat from its menu leaves the open one on screen", async ({ page }) => {
  const chat = (id: string, title: string, text: string, updatedMs: number) => ({
    id,
    title,
    createdMs: 1,
    updatedMs,
    model: null,
    focus: null,
    brief: "",
    messages: [{ role: "user", text, at: 1 }],
    results: {},
    nextResultId: 1,
  });
  await mockTauri(page, {
    overrides: {
      chat_list: [
        chat("aa11", "Arena defence gear", "first words", 3),
        chat("bb22", "Dungeon speed team", "second words", 2),
      ],
    },
  });
  await page.goto("/?window=chat");
  await page.getByText("Arena defence gear").click();
  await expect(page.getByText("first words", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Chat actions", exact: true }).nth(1).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await acceptConfirm(page, "Delete");
  await expect(page.getByText("Dungeon speed team")).toHaveCount(0);
  await expect(page.getByText("first words", { exact: true })).toBeVisible();
});

test("F2 on a chat opens its name for renaming", async ({ page }) => {
  const stored = {
    id: "aa11",
    title: "Arena defence gear",
    createdMs: 1,
    updatedMs: 2,
    model: null,
    focus: null,
    brief: "",
    messages: [{ role: "user", text: "hi", at: 1 }],
    results: {},
    nextResultId: 1,
  };
  await mockTauri(page, { overrides: { chat_list: [stored] } });
  await page.goto("/?window=chat");
  await page.getByText("Arena defence gear").click();
  await page.keyboard.press("F2");
  await expect(page.getByRole("textbox", { name: "Rename" })).toHaveValue("Arena defence gear");
});

test("the brain in charge last time is back on open, without the picker", async ({ page }) => {
  // The API brain was in charge when the window last closed; its settings
  // are in the config. Reopening puts it back by itself
  // — no dialog, the composer names it.
  const base = DEFAULT_RESPONSES.get_config as Record<string, unknown>;
  await mockTauri(page, {
    overrides: {
      get_config: {
        ...base,
        agent: {
          ...(base.agent as object),
          api_url: "http://localhost:11434/v1",
          api_model: "qwen2.5:3b",
          api_context: 8192,
        },
      },
    },
  });
  await page.addInitScript(() =>
    localStorage.setItem("ruestmeister.chat.lastModel", JSON.stringify({ kind: "api" })),
  );
  await page.goto("/?window=chat");
  await expect(page.getByRole("button", { name: "Model: qwen2.5:3b" })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("the model table sorts by a column header", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/?window=chat");
  await page.getByLabel("Message…").fill("hello");
  await page.getByRole("button", { name: "Send" }).click();
  const dialog = page.getByRole("dialog");
  const names = () => dialog.locator("tbody tr td:first-child");
  // Curated order first: the strong tier heads the list.
  await expect(names().first()).toContainText("Qwen3.5-9B");
  // Video memory, biggest first; a second click flips it.
  await dialog.getByRole("button", { name: "Video memory (GB)" }).click();
  await expect(names().first()).toContainText("9B");
  await dialog.getByRole("button", { name: "Video memory (GB)" }).click();
  await expect(names().first()).toContainText("SmolLM2-360M");
  // A name sorts A→Z.
  await dialog.getByRole("button", { name: "Model" }).click();
  await expect(names().first()).toContainText("gemma");
});

/** Headless Chromium has no WebGPU, so a load can never start there. This
 *  stubs the adapter the picker probes and parks every model fetch, which
 *  leaves the load in flight for as long as the spec needs it. */
async function fakeGpuWithStalledDownload(page: import("@playwright/test").Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "gpu", {
      configurable: true,
      value: {
        requestAdapter: async () => ({
          info: { vendor: "test", architecture: "test", description: "Test GPU" },
          limits: { maxBufferSize: 8 * 1024 * 1024 * 1024 },
        }),
      },
    });
  });
  // Never answered: the download stays at 0% until the page goes away.
  await page.route("https://huggingface.co/**", () => {});
  await page.route("https://raw.githubusercontent.com/**", () => {});
}

test("a download keeps running when the picker closes, and can be cancelled", async ({ page }) => {
  await mockTauri(page);
  await fakeGpuWithStalledDownload(page);
  await page.goto("/?window=chat");
  await page.getByRole("button", { name: "Pick a model" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Your GPU: Test GPU")).toBeVisible();
  await dialog.getByRole("button", { name: "Download and load" }).first().click();
  await expect(dialog.getByText(/Loading /)).toBeVisible();

  // Closing the dialog does not end it: the composer carries the same bar.
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText(/Loading /)).toBeVisible();

  // A message typed meanwhile waits rather than being refused.
  await page.getByLabel("Message…").fill("what fits my arena team");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("Sent when the model is ready.")).toBeVisible();

  // Cancel ends the download and hands the message back to the composer.
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByText(/Loading /)).toHaveCount(0);
  await expect(page.getByLabel("Message…")).toHaveValue("what fits my arena team");
});

test("the keys walk the chats, and Delete asks first", async ({ page }) => {
  const chat = (id: string, title: string, text: string, updatedMs: number) => ({
    id,
    title,
    createdMs: 1,
    updatedMs,
    model: null,
    focus: null,
    brief: "",
    messages: [{ role: "user", text, at: 1 }],
    results: {},
    nextResultId: 1,
  });
  await mockTauri(page, {
    overrides: {
      chat_list: [
        chat("aa11", "Arena defence gear", "first words", 3),
        chat("bb22", "Dungeon speed team", "second words", 2),
      ],
    },
  });
  await page.goto("/?window=chat");
  await page.getByText("Arena defence gear").click();
  await expect(page.getByText("first words", { exact: true })).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByText("second words", { exact: true })).toBeVisible();
  await page.keyboard.press("Home");
  await expect(page.getByText("first words", { exact: true })).toBeVisible();
  await page.keyboard.press("Delete");
  await acceptConfirm(page, "Delete");
  await expect
    .poll(async () => (await readInvokeLog(page)).find((c) => c.command === "chat_delete")?.args.id)
    .toBe("aa11");
});

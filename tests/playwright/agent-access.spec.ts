/**
 * Agent access: the Settings card, and the main window's side of the agent
 * door — an MCP call arrives as a backend event, the registry answers
 * through `agent_reply`. The Rust transport itself is `cargo test`'s.
 */
import { AGENT_CALL_EVENT } from "../../src/appEvents";
import { expect, test } from "./fixtures";
import { acceptConfirm, confirmDialog } from "./confirm";
import {
  DEFAULT_RESPONSES,
  emitTauriEvent,
  mockTauri,
  readInvokeLog,
  storeWithPieces,
  storeWithTeams,
  teamOf,
} from "./tauri-mock";

const TOKEN = "0123456789abcdef0123456789abcdef";

function agentConfig(patch: Record<string, unknown>) {
  const base = DEFAULT_RESPONSES.get_config as Record<string, unknown>;
  return { ...base, agent: { ...(base.agent as object), ...patch } };
}

async function openSettings(page: import("@playwright/test").Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByText("Agent access", { exact: true })).toBeVisible();
}

test("the card ships off, and switching it on asks the backend for a token", async ({ page }) => {
  await mockTauri(page);
  await openSettings(page);

  // Off: the status reads Off and the per-client setup is greyed. The
  // permission switches stay live — they gate the chat window too, which
  // needs no open port.
  const agentCard = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Agent access", { exact: true }) })
    .last();
  await expect(agentCard.getByText("Off", { exact: true })).toBeVisible();
  const main = page.getByRole("switch", { name: "Let agents drive Rüstmeister" });
  const write = page.getByRole("switch", { name: "Change my work" });
  await expect(write).toBeEnabled();
  // The setup is one pick of the client and one Copy.
  const client = agentCard.getByRole("combobox");
  await expect(client).toHaveText("Claude Code");
  await expect(client).toBeDisabled();

  await main.check();
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "agent_token"))
    .toBe(true);
  // The token the backend made is shown, and the setup buttons wake up.
  await expect(page.getByText(TOKEN)).toBeVisible();
  await expect(client).toBeEnabled();
  await expect(write).toBeEnabled();
});

test("a tools/list call from the door is answered with the core tools", async ({ page }) => {
  await mockTauri(page, {
    overrides: { get_config: agentConfig({ enabled: true, token: TOKEN }) },
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Home" })).toBeVisible();

  await emitTauriEvent(page, AGENT_CALL_EVENT, {
    id: 7,
    method: "tools/list",
    params: {},
    elicit: false,
  });
  await expect
    .poll(async () => (await readInvokeLog(page)).find((c) => c.command === "agent_reply"))
    .toBeTruthy();
  const reply = (await readInvokeLog(page)).find((c) => c.command === "agent_reply");
  const result = reply?.args.result as { tools: { name: string }[] };
  const names = result.tools.map((t) => t.name);
  expect(reply?.args.id).toBe(7);
  expect(names).toContain("app.status");
  expect(names).toContain("ruestmeister.tools");
  // Extended tools stay behind the meta tool.
  expect(names).not.toContain("teams.delete");
});

test("a read tool answers rows; a write tool is refused while writes are off", async ({ page }) => {
  await mockTauri(page, {
    overrides: { get_config: agentConfig({ enabled: true, token: TOKEN }) },
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Home" })).toBeVisible();

  await emitTauriEvent(page, AGENT_CALL_EVENT, {
    id: 1,
    method: "tools/call",
    params: { name: "champions.list", arguments: {} },
    elicit: false,
  });
  await emitTauriEvent(page, AGENT_CALL_EVENT, {
    id: 2,
    method: "tools/call",
    params: { name: "ruestmeister.call", arguments: { name: "tags.create", args: { label: "x" } } },
    elicit: false,
  });
  await expect
    .poll(async () => (await readInvokeLog(page)).filter((c) => c.command === "agent_reply").length)
    .toBe(2);
  const replies = (await readInvokeLog(page)).filter((c) => c.command === "agent_reply");
  const byId = new Map(
    replies.map((r) => [
      r.args.id,
      r.args.result as { content: { text: string }[]; isError?: boolean },
    ]),
  );
  const rows = byId.get(1)!;
  expect(rows.isError).toBeFalsy();
  expect(rows.content[0].text.split("\n")[0]).toMatch(/^id\|name\|lvl/);
  const refused = byId.get(2)!;
  expect(refused.isError).toBe(true);
  expect(refused.content[0].text).toMatch(/Change my data/);
  // Nothing was written.
  expect((await readInvokeLog(page)).some((c) => c.command === "store_save_tags")).toBe(false);
});

test("a recorded fight's moves are named by the index battle.turn takes", async ({ page }) => {
  // Two moves of ONE turn and one recorded window, after the start: the move,
  // the battle's turn and the window are three different numbers.
  const move = (index: number, snapshotIndex: number, turn: number | null) => ({
    index,
    snapshotIndex,
    turn,
    round: 1,
    actorName: "Kael",
    actorTypeId: 1,
    actorIsPlayer: true,
    actorKit: [],
    skillTypeId: 0,
    targetName: null,
    deltas: [{ damage: 5, heal: 0, procs: [[500163, 2]] }],
  });
  await mockTauri(page, {
    overrides: {
      get_config: agentConfig({ enabled: true, token: TOKEN }),
      fight_archive_open: 0,
      recorder_history: [move(0, 0, null), move(1, 1, 7), move(2, 1, 7)],
      recorder_timeline: [
        { index: 0, unix_ms: 1000 },
        { index: 1, unix_ms: 4000 },
      ],
    },
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Home" })).toBeVisible();
  await emitTauriEvent(page, AGENT_CALL_EVENT, {
    id: 1,
    method: "tools/call",
    params: { name: "ruestmeister.call", arguments: { name: "battle.replay", args: { key: "k" } } },
    elicit: false,
  });
  await expect
    .poll(async () => (await readInvokeLog(page)).find((c) => c.command === "agent_reply"))
    .toBeTruthy();
  const reply = (await readInvokeLog(page)).find((c) => c.command === "agent_reply");
  const { text } = (reply?.args.result as { content: { text: string }[] }).content[0]!;
  expect(text).toContain("0||1|0|Kael");
  expect(text).toContain("1|7|1|3|Kael");
  expect(text).toContain("2|7|1|3|Kael");
  expect(text).toContain("Giant Slayer×2");
});

test("a game tool asks in the app when the client cannot be asked", async ({ page }) => {
  await mockTauri(page, {
    overrides: { get_config: agentConfig({ enabled: true, token: TOKEN, allow_game: true }) },
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Home" })).toBeVisible();

  await emitTauriEvent(page, AGENT_CALL_EVENT, {
    id: 3,
    method: "tools/call",
    params: {
      name: "ruestmeister.call",
      arguments: { name: "game.navigate", args: { target: "arena" } },
    },
    elicit: false,
  });
  // The app's own dialog, with the agent's question as its title.
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("An agent asked for this", { exact: false })).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect
    .poll(async () => (await readInvokeLog(page)).find((c) => c.command === "agent_reply"))
    .toBeTruthy();
  const reply = (await readInvokeLog(page)).find((c) => c.command === "agent_reply");
  expect((reply?.args.result as { content: { text: string }[] }).content[0].text).toMatch(
    /Refused/,
  );
  expect((await readInvokeLog(page)).some((c) => c.command === "navigate")).toBe(false);
});

test("an agent's start and attach are for the account the window shows", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      get_config: agentConfig({ enabled: true, token: TOKEN, allow_game: true }),
      store_accounts: [
        { account_id: "acc-one", label: "One", last_sync_ms: 1, artifacts: 3, champions: 2 },
      ],
      bridge_health: { state: "offline", detail: { key: "backend.bridgeUnreachable" } },
      game_attach: { outcome: "started", seconds: 1 },
    },
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "One", exact: true })).toBeVisible();
  for (const [id, name, command] of [
    [4, "game.launch", "game_launch"],
    [5, "game.attach", "game_attach"],
  ] as const) {
    await emitTauriEvent(page, AGENT_CALL_EVENT, {
      id,
      method: "tools/call",
      params: { name: "ruestmeister.call", arguments: { name, args: {} } },
      elicit: false,
    });
    await acceptConfirm(page, "Continue");
    await expect
      .poll(async () =>
        (await readInvokeLog(page)).filter((c) => c.command === command).map((c) => c.args),
      )
      .toEqual([{ account: "acc-one" }]);
    await expect(confirmDialog(page)).toBeHidden();
  }
});

test("the corpus search, the named enemies and the fight setup answer through the door", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: { get_config: agentConfig({ enabled: true, token: TOKEN }) },
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Home" })).toBeVisible();

  const calls: [number, string, Record<string, unknown>][] = [
    [1, "champions.search", { query: "kae" }],
    [2, "enemies.list", {}],
    [3, "ruestmeister.tools", { area: "teams" }],
    [4, "champions.list", { sort: "spd" }],
    [
      5,
      "data.query",
      { table: "champions", where: [{ field: "name", op: "contains", value: "kael" }] },
    ],
    [6, "data.eval", { expression: "$count(champions)", tables: ["champions"] }],
  ];
  for (const [id, name, args] of calls) {
    await emitTauriEvent(page, AGENT_CALL_EVENT, {
      id,
      method: "tools/call",
      params: { name: "ruestmeister.call", arguments: { name, args } },
      elicit: false,
    });
  }
  await expect
    .poll(async () => (await readInvokeLog(page)).filter((c) => c.command === "agent_reply").length)
    .toBe(6);
  const byId = new Map(
    (await readInvokeLog(page))
      .filter((c) => c.command === "agent_reply")
      .map((r) => [r.args.id, r.args.result as { content: { text: string }[]; isError?: boolean }]),
  );
  // A corpus hit names the hero type, owned or not.
  const search = byId.get(1)!;
  expect(search.isError).toBeFalsy();
  expect(search.content[0].text).toMatch(/^typeId\|name\|rarity/);
  expect(search.content[0].text).toContain("1001|Kael|");
  // The built-in enemies are listed even when the user stored none.
  const enemies = byId.get(2)!;
  expect(enemies.isError).toBeFalsy();
  expect(enemies.content[0].text).toMatch(/^id\|label\|hidden/);
  expect(enemies.content[0].text).toContain("sturdy|");
  // The fight setup tools are reachable through the meta tool.
  expect(byId.get(3)!.content[0].text).toContain("teams.setBattle");
  // A stat sort adds the stat columns, so "fastest" is one call.
  const fastest = byId.get(4)!;
  expect(fastest.isError).toBeFalsy();
  expect(fastest.content[0].text.split("\n")[0]).toMatch(/\|tags\|HP\|ATK\|DEF\|SPD\|/);
  // A structured query filters the champions table by a folded word.
  const query = byId.get(5)!;
  expect(query.isError).toBeFalsy();
  expect(query.content[0].text).toMatch(/^id\|typeId\|name\|/);
  expect(query.content[0].text).toContain("|Kael|");
  expect(query.content[0].text).not.toContain("|Athel|");
  // A JSONata expression computes over the same rows.
  const count = byId.get(6)!;
  expect(count.isError).toBeFalsy();
  expect(count.content[0].text).toMatch(/^\d+$/);
});

test("places.find finds a place and places.lineup reads it", async ({ page }) => {
  await mockTauri(page, {
    overrides: { get_config: agentConfig({ enabled: true, token: TOKEN }) },
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Home" })).toBeVisible();
  const call = async (id: number, name: string, args: Record<string, unknown>) => {
    await emitTauriEvent(page, AGENT_CALL_EVENT, {
      id,
      method: "tools/call",
      params: { name: "ruestmeister.call", arguments: { name, args } },
      elicit: false,
    });
    await expect
      .poll(async () =>
        (await readInvokeLog(page)).some((c) => c.command === "agent_reply" && c.args.id === id),
      )
      .toBe(true);
    const reply = (await readInvokeLog(page)).find(
      (c) => c.command === "agent_reply" && c.args.id === id,
    )!.args.result as { content: { text: string }[]; isError?: boolean };
    expect(reply.isError).toBeFalsy();
    return reply.content[0].text;
  };
  const found = await call(1, "places.find", { query: "kaerok" });
  expect(found).toMatch(/^stageId\|place\|fields/);
  expect(found).toContain("Kaerok Castle");
  const stageId = Number(found.split("\n")[1].split("|")[0]);
  const lineup = await call(2, "places.lineup", { stageId });
  expect(lineup.split("\n")[0]).toMatch(/^wave\|slot\|champion\|level\|grade\|boss\|HP\|/);
  // The whole-stage fold leads, then a row per champion card.
  expect(lineup.split("\n")[1]).toMatch(/^\|\|Highest on this stage\|/);
  expect(lineup.split("\n").length).toBeGreaterThan(2);
});

test("no agent tool sells, ticks, lists or upgrades a piece the app keeps", async ({ page }) => {
  const NEVER = 0;
  await mockTauri(page, {
    overrides: {
      get_config: agentConfig({ enabled: true, token: TOKEN, allow_game: true }),
      store_get: {
        ...storeWithPieces([{ id: 9003 }, { id: 9004, readOnly: true }]),
        teams: storeWithTeams({
          t1: teamOf([60], { entries: { "60": { savedAt: 1, gear: { "1": 9002 } } } }),
        }).teams,
        tags: {
          list: [{ id: NEVER, label: "Mine", color: "#3b82f6", hidden: false }],
          champs: {},
          gear: { "9001": [NEVER] },
          autoTag: { topN: 0, tag: null },
          vetoes: { sell: [NEVER], upgrade: [NEVER] },
        },
      },
      optimizer_sell_candidates: {
        configs: 1,
        candidates: [9001, 9002, 9003, 9004],
        neverSell: [],
      },
    },
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Home" })).toBeVisible();
  const call = async (
    id: number,
    name: string,
    args: Record<string, unknown>,
    question?: string,
  ) => {
    await emitTauriEvent(page, AGENT_CALL_EVENT, {
      id,
      method: "tools/call",
      params: { name: "ruestmeister.call", arguments: { name, args } },
      elicit: false,
    });
    if (question) {
      await expect(confirmDialog(page)).toContainText(question);
      await acceptConfirm(page, "Continue");
    }
    const reply = async () =>
      (await readInvokeLog(page)).find((c) => c.command === "agent_reply" && c.args.id === id)?.args
        .result as { content: { text: string }[]; isError?: boolean } | undefined;
    await expect.poll(reply).toBeTruthy();
    return (await reply())!;
  };
  const sent = async (command: string) =>
    (await readInvokeLog(page)).filter((c) => c.command === command).map((c) => c.args.ids);

  const list = await call(1, "gear.sellCandidates", {});
  expect(list.isError).toBeFalsy();
  expect(list.content[0].text).toContain("9003");
  expect(list.content[0].text).not.toMatch(/9001|9002|9004/);

  const pieceIds = [9001, 9002, 9003, 9004];
  const sold = await call(2, "game.sell", { pieceIds }, "Sell 1 piece");
  expect(sold.content[0].text).toBe(
    "sold 1; kept 9001 (Tagged never sell), 9002 (In a team's saved gear), 9004 (Has an in-game lock)",
  );
  expect(await sent("execute_sell")).toEqual([[9003]]);

  const ticked = await call(
    3,
    "game.sellStage",
    { family: "artifacts", pieceIds },
    "Tick 1 artifact",
  );
  expect(ticked.isError).toBeFalsy();
  expect(await sent("sell_stage")).toEqual([[9003]]);

  // Nothing left to sell: refused, and the game is not asked.
  const none = await call(4, "game.sell", { pieceIds: [9001] });
  expect(none.isError).toBe(true);
  const untick = await call(5, "game.sellStage", { family: "artifacts", pieceIds: [9002] });
  expect(untick.isError).toBe(true);
  expect(await sent("execute_sell")).toHaveLength(1);
  expect(await sent("sell_stage")).toHaveLength(1);

  // A kept piece the user let go (keptIds) is ticked, and the question says
  // how many of the ticked ones the app would keep.
  const anyway = await call(
    7,
    "game.sellStage",
    { family: "artifacts", pieceIds, keptIds: [9002] },
    "The app would keep 1 of them.",
  );
  expect(anyway.isError).toBeFalsy();
  expect((await sent("sell_stage"))[1]).toEqual([9002, 9003]);

  // The same tag protects from upgrades here: refused before it asks.
  const up = await call(6, "game.upgrade", { pieceId: 9001, target: 4 });
  expect(up.isError).toBe(true);
  expect(up.content[0].text).toContain("never upgrade tag");
});

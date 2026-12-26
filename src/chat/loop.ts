/**
 * The chat's turn: the model reads the transcript and answers with ONE JSON
 * object — `{ say }` to speak, `{ call }` to name a tool — under a schema
 * the runtime enforces (constrained decoding), so even a 1B model's answer
 * parses by construction. A named tool gets a SECOND constrained pass for
 * its arguments, under the tool's own input schema — the same schema an MCP
 * client sees. Then the tool runs, its result joins the transcript, and the
 * model goes again, up to `MAX_STEPS` per turn.
 *
 * A model trained for tool calls (`native`: WebLLM's function-calling ids,
 * or an API server that takes `tools`) skips both passes: the tools ride on
 * the request in OpenAI's shape and the answer carries `tool_calls` with
 * the arguments already. Same transcript, same results, one request per
 * step instead of two. A server that refuses `tools` drops back to schema
 * mode for good.
 *
 * Small windows are the design point (`docs/agent-access.md` §7): the tool
 * list is the focus's few, old results are sent as one-line stubs (the full
 * text stays in `Chat.results`, `ruestmeister.recall` brings one back), the
 * brief stands in for turns that no longer fit, and the prompt is trimmed
 * to the model's window before every request.
 *
 * Text here is model-facing English, not user copy.
 */
import type { ToolListing } from "../agentTools";
import type { Chat, ChatMessage } from "./store";

export type PromptMessage = { role: "system" | "user" | "assistant"; content: string };

/** One request to whatever model is loaded: the messages, and the JSON
 *  schema the answer must match (null = free text). Answers with the text. */
export type Completion = (messages: PromptMessage[], schema: object | null) => Promise<string>;

/** A model's own tool call: the name and the arguments it wrote. */
export type NativeCall = { name: string; args: Record<string, unknown> };
/** One request with the tools attached in OpenAI's shape. Answers with the
 *  words, and the first tool call when the model made one. Null means this
 *  provider cannot take tools — the loop uses schema mode from then on. */
export type NativeCompletion = (
  messages: PromptMessage[],
  tools: ToolListing[],
) => Promise<{ say: string; call: NativeCall | null } | null>;

/** Runs one tool by name — the chat's side of the agent door. */
export type ToolRunner = (
  name: string,
  args: Record<string, unknown>,
) => Promise<{ text: string; isError: boolean; image?: string }>;

/** Tool calls one turn may make before the loop stops and says so. */
export const MAX_STEPS = 6;
/** Tokens kept free for the answer itself. */
const ANSWER_RESERVE = 512;
/** Tool results older than this many are sent as stubs. */
const FULL_RESULTS_KEPT = 2;
/** A stub's length — one line. */
const STUB_CHARS = 120;
/** When the transcript passes this share of the window, the model writes
 *  a brief and the turns it covers are dropped (§7.5). */
const BRIEF_AT = 0.6;
/** How many of the latest messages survive a brief. */
const BRIEF_KEEPS = 4;
/** How the transcript shows a result: capped, the full text is in
 *  `results`. */
const SHOWN_CHARS = 1500;

/** Tokens, estimated: four characters each, the usual rule for English and
 *  table-shaped text. The meter and the trim both use it. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

const SYSTEM_LEAD = [
  "You are the assistant inside Rüstmeister, a desktop companion for Raid: Shadow Legends.",
  "You can read the player's account and, when allowed, change their data or act in the game, through tools.",
];
const SYSTEM_RULES = [
  "Prefer a tool over a guess. Results are rows like id|name|…; read ids from them and pass ids to the next tool.",
  "A result says 'page=1 of 3' when there is more — ask for the next page rather than assuming.",
  "Keep answers short. Never invent numbers; quote them from a result.",
  // A small model narrates the tool it is about to use and stops there —
  // the turn ends on that sentence and nothing runs. Speech is the LAST
  // step, never the announcement of a step.
  "Never say what you are about to do — do it. Announcing a tool ends your turn without running it.",
  "Speak only to give the finished answer or to ask the player something a tool cannot answer.",
];
const SYSTEM = [
  ...SYSTEM_LEAD,
  'Answer with ONE JSON object: {"say": "…"} to talk to the player, or {"call": "tool.name"} to use a tool.',
  ...SYSTEM_RULES,
].join("\n");
/** For a model that calls tools itself: no JSON contract, and the tools
 *  travel on the request rather than in the prompt. */
const SYSTEM_NATIVE = [
  ...SYSTEM_LEAD,
  "Call one tool at a time and wait for its result.",
  ...SYSTEM_RULES,
].join("\n");

/** `ruestmeister.recall` as a listing, so a native model sees it beside the
 *  focus's tools. */
const RECALL_LISTING: ToolListing = {
  name: "ruestmeister.recall",
  description: "A past tool result in full, by its #id.",
  inputSchema: {
    type: "object",
    properties: { id: { type: "integer" }, page: { type: "integer" } },
    required: ["id"],
  },
  annotations: { readOnlyHint: true, destructiveHint: false },
};

/** The tools in OpenAI's `tools` shape, recall included — what a native
 *  request carries. */
export function nativeTools(tools: ToolListing[]) {
  return [...tools, RECALL_LISTING].map((t) => ({
    type: "function" as const,
    function: { name: t.name, description: t.description, parameters: t.inputSchema },
  }));
}

/** The tools as one compact block: name, then the arguments' names. */
function toolBlock(tools: ToolListing[]): string {
  return tools
    .map((t) => {
      const props = Object.keys(t.inputSchema.properties ?? {});
      return `- ${t.name}(${props.join(", ")}): ${t.description}`;
    })
    .join("\n");
}

function stub(m: ChatMessage): string {
  const first = m.text.split("\n").find((l) => l.trim()) ?? "";
  return `${first.slice(0, STUB_CHARS)} … (full result: ruestmeister.recall id=${m.tool?.resultId})`;
}

/** The transcript as the model sees it: the brief, then the messages with
 *  old tool results stubbed, trimmed from the oldest end to the window. */
export function buildPrompt(
  chat: Chat,
  messages: ChatMessage[],
  tools: ToolListing[],
  contextTokens: number,
  native = false,
): PromptMessage[] {
  const system: PromptMessage = {
    role: "system",
    content: [
      native ? SYSTEM_NATIVE : SYSTEM,
      chat.brief ? `So far: ${chat.brief}` : "",
      chat.focus ? `Focus: ${chat.focus}.` : "",
      ...(native
        ? []
        : ["Tools:", toolBlock(tools), "- ruestmeister.recall(id, page): a past result in full."]),
    ]
      .filter(Boolean)
      .join("\n"),
  };
  // Which tool results still travel in full — the last few.
  const fullIds = new Set(
    messages
      .filter((m) => m.role === "tool")
      .slice(-FULL_RESULTS_KEPT)
      .map((m) => m.tool?.resultId),
  );
  const body: PromptMessage[] = messages.map((m) => {
    if (m.role === "tool") {
      const shown = fullIds.has(m.tool?.resultId) ? m.text : stub(m);
      return { role: "user", content: `[tool ${m.tool?.name} #${m.tool?.resultId}]\n${shown}` };
    }
    return { role: m.role, content: m.text };
  });
  const budget = contextTokens - ANSWER_RESERVE - estimateTokens(system.content);
  let used = body.reduce((n, m) => n + estimateTokens(m.content), 0);
  let from = 0;
  // Drop from the oldest end until it fits, never the last user message.
  while (used > budget && from < body.length - 1) {
    used -= estimateTokens(body[from].content);
    from += 1;
  }
  return [system, ...body.slice(from)];
}

/** The answer schema: speak, or name a tool. Both optional in the schema
 *  (a runtime that cannot express one-of still enforces the shape); the
 *  loop reads `call` first. */
export function answerSchema(tools: ToolListing[]): object {
  return {
    type: "object",
    properties: {
      say: { type: "string" },
      call: { type: "string", enum: [...tools.map((t) => t.name), "ruestmeister.recall"] },
    },
  };
}

const BRIEF_SCHEMA = {
  type: "object",
  properties: { brief: { type: "string" } },
  required: ["brief"],
};

/** Folds the older part of a long transcript into `chat.brief`: the model
 *  writes six lines (account, what was asked, what was found, ids in
 *  play), and only the last few messages stay. The full results stay in
 *  `chat.results`, so `ruestmeister.recall` still reaches them. Nothing happens
 *  while the transcript fits. */
export async function maybeBrief(
  chat: Chat,
  contextTokens: number,
  complete: Completion,
): Promise<Chat> {
  const size = chat.messages.reduce((n, m) => n + estimateTokens(m.text), 0);
  if (size < contextTokens * BRIEF_AT || chat.messages.length <= BRIEF_KEEPS) return chat;
  const covered = chat.messages.slice(0, -BRIEF_KEEPS);
  const prompt: PromptMessage[] = [
    {
      role: "system",
      content:
        "Write a brief of this chat so far, at most six short lines: the player's goal, what was found (with ids), what was decided. Answer as JSON.",
    },
    ...(chat.brief ? [{ role: "user" as const, content: `Earlier brief: ${chat.brief}` }] : []),
    ...covered.map((m) => ({
      role: m.role === "assistant" ? ("assistant" as const) : ("user" as const),
      content:
        m.role === "tool" ? `[tool ${m.tool?.name} #${m.tool?.resultId}]\n${stub(m)}` : m.text,
    })),
  ];
  const answer = parseObject(await complete(prompt, BRIEF_SCHEMA));
  const brief = typeof answer.brief === "string" ? answer.brief.trim() : "";
  if (!brief) return chat;
  return { ...chat, brief, messages: chat.messages.slice(-BRIEF_KEEPS) };
}

const RECALL_SCHEMA = RECALL_LISTING.inputSchema;

function parseObject(text: string): Record<string, unknown> {
  try {
    const v = JSON.parse(text);
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  } catch {
    // A model that could not be constrained (free text) is treated as
    // speech — the words are still worth showing.
    return { say: text.trim() };
  }
}

/** A past result, paged the way the tools page: forty lines. */
function recall(chat: Chat, args: Record<string, unknown>): string {
  const id = Number(args.id);
  const text = chat.results[String(id)];
  if (!text) return `no result #${id}`;
  const page = Math.max(1, Number(args.page) || 1);
  const lines = text.split("\n");
  const per = 40;
  const slice = lines.slice((page - 1) * per, page * per);
  const pages = Math.max(1, Math.ceil(lines.length / per));
  return [...slice, pages > 1 ? `… page=${page} of ${pages}` : ""].filter(Boolean).join("\n");
}

/** Words a model uses when it narrates a tool instead of calling one:
 *  "Let me check…", "I'll look that up", "I need to check your account
 *  first". The turn would end on that sentence with nothing run, so the
 *  loop nudges once (`runTurn`) rather than hand the player a promise.
 *
 *  ANCHORED to the reply's opening on purpose: an announcement is how a
 *  stalled turn STARTS. The same words trailing a finished answer are an
 *  offer — "You have 42 champions. I'll get you the list if you like." — and
 *  matching those threw a correct answer away to re-prompt for a worse one. */
const ANNOUNCING =
  /^\W*(let me|i'?ll|i will|i'?m going to|i am going to|i need to|first,? i|let'?s)\b[^.!?]*\b(check|look|use|call|fetch|get|find|search|read|list|query|start|see|examine|inspect|retrieve|pull)\b/i;

/** True when `say` promises work rather than reporting it. */
export function announcesWork(say: string): boolean {
  return ANNOUNCING.test(say.trim());
}

/** The one-shot correction a stalled turn gets. Never a transcript message:
 *  it rides the NEXT prompt only, so the player never sees a line they did
 *  not type and the chat store never keeps one. */
const NUDGE = "You described a tool instead of calling one. Call it now, or answer without it.";
/** The correction for a call the model just made, verbatim. Running it
 *  again would only burn a step on the same rows (the 'fastest champion'
 *  turn ran one list six times and never spoke). */
const REPEAT = (id: number) =>
  `You already ran exactly that call — its result is #${id} above. Answer the player from it now, or call something different.`;
/** The last resort at the cap: speech only, from what the turn gathered. */
const ANSWER_NOW =
  "You have used every tool call this turn. Answer the player now from the results above, in a few lines. If they are not enough, say what is missing.";
const SAY_SCHEMA = {
  type: "object",
  properties: { say: { type: "string" } },
  required: ["say"],
};

export type TurnOutcome = {
  chat: Chat;
  /** The turn hit `MAX_STEPS` without the model speaking. */
  stopped: boolean;
};

/** One turn: the player's words in, the model's speech (and every tool call
 *  on the way) appended to the chat. `onMessage` sees each message as it
 *  lands, so the transcript grows live. Returns the chat with the turn on it. */
export async function runTurn(opts: {
  chat: Chat;
  input: string;
  tools: ToolListing[];
  contextTokens: number;
  complete: Completion;
  /** Set for a model that calls tools itself; schema mode otherwise. */
  completeNative?: NativeCompletion;
  runTool: ToolRunner;
  onMessage: (message: ChatMessage) => void;
}): Promise<TurnOutcome> {
  const { tools, contextTokens, complete, runTool, onMessage } = opts;
  let native = opts.completeNative;
  const briefed = await maybeBrief(opts.chat, contextTokens, complete);
  const chat: Chat = {
    ...briefed,
    results: { ...briefed.results },
    messages: [...briefed.messages],
  };
  const push = (m: ChatMessage) => {
    chat.messages.push(m);
    chat.updatedMs = m.at;
    onMessage(m);
  };
  push({ role: "user", text: opts.input, at: Date.now() });
  const byName = new Map(tools.map((t) => [t.name, t]));
  // One nudge per turn: a model that announces twice is answering, not stalling.
  let nudged = false;
  // Set for the NEXT prompt only, then cleared — never pushed to the chat.
  let correction: string | null = null;
  // The previous step's call, so an exact repeat is caught before it runs.
  let last: { key: string; resultId: number } | null = null;

  for (let step = 0; step < MAX_STEPS; step += 1) {
    const prompt = buildPrompt(chat, chat.messages, tools, contextTokens, native != null);
    if (correction) {
      prompt.push({ role: "user", content: correction });
      correction = null;
    }
    let call: string | null = null;
    let say = "";
    let args: Record<string, unknown> = {};
    let haveArgs = false;
    if (native) {
      const got = await native(prompt, tools);
      if (got) {
        say = got.say;
        call = got.call?.name ?? null;
        args = got.call?.args ?? {};
        haveArgs = true;
      } else native = undefined; // This provider cannot take tools: schema mode from here.
    }
    if (!haveArgs) {
      const answer = parseObject(await complete(prompt, answerSchema(tools)));
      call = typeof answer.call === "string" ? answer.call : null;
      say = typeof answer.say === "string" ? answer.say : "";
    }
    if (!call) {
      // The model announced a tool instead of calling one. Correct it once on
      // the next prompt and let it go again. Neither the announcement nor the
      // correction reaches the player: the correction is not something the
      // player typed, and storing it as a "user" message put it in their own
      // bubble and persisted it to disk.
      if (!nudged && announcesWork(say) && tools.length > 0) {
        nudged = true;
        correction = NUDGE;
        continue;
      }
      push({ role: "assistant", text: say, at: Date.now() });
      return { chat, stopped: false };
    }
    // Second pass: the arguments, under the tool's own schema.
    const tool = byName.get(call);
    const schema = call === "ruestmeister.recall" ? RECALL_SCHEMA : tool?.inputSchema;
    if (
      !haveArgs &&
      schema &&
      Object.keys((schema as { properties?: object }).properties ?? {}).length > 0
    ) {
      const ask = [
        ...prompt,
        { role: "assistant" as const, content: JSON.stringify({ call }) },
        {
          role: "user" as const,
          content: `Give the arguments for ${call} as a JSON object.`,
        },
      ];
      args = parseObject(await complete(ask, schema));
      if ("say" in args && Object.keys(args).length === 1) args = {};
    }
    const key = `${call} ${JSON.stringify(args)}`;
    if (last && last.key === key) {
      correction = REPEAT(last.resultId);
      last = null; // One warning; a second repeat runs, so a loop still ends at the cap.
      continue;
    }
    const resultId = chat.nextResultId;
    chat.nextResultId += 1;
    last = { key, resultId };
    const result =
      call === "ruestmeister.recall"
        ? { text: recall(chat, args), isError: false }
        : await runTool(call, args);
    chat.results[String(resultId)] = result.text;
    push({
      role: "tool",
      text:
        result.text.length > SHOWN_CHARS ? `${result.text.slice(0, SHOWN_CHARS)}…` : result.text,
      at: Date.now(),
      tool: {
        name: call,
        args,
        resultId,
        isError: result.isError,
        ...(result.image ? { image: result.image } : {}),
      },
    });
  }
  // The cap is reached with results in hand and no words: ask for the words
  // alone, so the player gets an answer rather than a silent stop.
  const prompt = buildPrompt(chat, chat.messages, tools, contextTokens, false);
  prompt.push({ role: "user", content: ANSWER_NOW });
  const answer = parseObject(await complete(prompt, SAY_SCHEMA));
  const say = typeof answer.say === "string" ? answer.say.trim() : "";
  if (say) push({ role: "assistant", text: say, at: Date.now() });
  return { chat, stopped: true };
}

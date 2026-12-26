/**
 * Chats on disk: one JSON file per chat under the work folder's `chats/`
 * (Rust `chat_*`), frontend-shaped. Not in the profile bundle.
 * `decodeChat` is THE loader — the one place an older shape of
 * a stored chat is ever met (docs/stored-data.md, "Legacy is resolved where data is
 * READ"); past it the app knows exactly one shape.
 */
import { api, type ChatDoc } from "../api";
import type { ToolArea } from "../agentTools";
import type { TranslateFn } from "../i18n";
import { num, str } from "../decode";

export type ChatRole = "user" | "assistant" | "tool";

export type ChatToolCall = {
  name: string;
  args: Record<string, unknown>;
  /** Which entry of `Chat.results` holds the full result. */
  resultId: number;
  isError: boolean;
  /** A picture the tool returned (a data URL) — the screenshot tool. */
  image?: string;
};

export type ChatMessage = {
  role: ChatRole;
  /** The words — or, for a tool, the result as the transcript shows it. */
  text: string;
  at: number;
  tool?: ChatToolCall;
};

export type Chat = {
  id: string;
  /** The chat's NAME, always the user's own words — never a placeholder.
   *  Empty until it has one; what an empty title READS as is the catalog's
   *  (`chat.untitled`), supplied where it is drawn. */
  title: string;
  /** Whether the title above is a real name. False = still unnamed, so the
   *  first message names it.
   *
   *  A FLAG rather than comparing the title to the placeholder word: that
   *  comparison stored the rendered English, so a chat made before a
   *  language switch stopped matching and never auto-titled again — and a
   *  chat a user deliberately named "New chat" was overwritten by its own
   *  first message (docs/ssot.md, SSOT #3: never branch on user-facing text). */
  titled: boolean;
  createdMs: number;
  updatedMs: number;
  /** The model this chat last ran on (a WebLLM model id); null = none yet. */
  model: string | null;
  /** The area the tool list is narrowed to; null = the core list. */
  focus: ToolArea | null;
  /** The running brief the model keeps of the chat so far (§7.5) — what
   *  replaces old turns once they no longer fit. */
  brief: string;
  messages: ChatMessage[];
  /** Every tool result in full, by id — the transcript sends a stub for the
   *  old ones and `ruestmeister.recall` brings one back. */
  results: Record<string, string>;
  nextResultId: number;
};

export function newChat(id: string, title = ""): Chat {
  const now = Date.now();
  return {
    id,
    title,
    titled: title !== "",
    createdMs: now,
    updatedMs: now,
    model: null,
    focus: null,
    brief: "",
    messages: [],
    results: {},
    nextResultId: 1,
  };
}

/** The one placeholder a stored title may hold, frozen: chats written by
 *  older builds kept the PLACEHOLDER as their title, and only ever in English —
 *  the bug was that the app then compared the stored word against the live
 *  catalog. A migration step is the one place a retired spelling belongs, and
 *  it is a frozen record, so this literal never tracks the catalog again.
 *  // ssot-allow: a retired stored spelling, matched only by the loader. */
const PLACEHOLDER_TITLE_UNTIL_2026_09_14 = "New chat";

/** THE loader — the one place an older shape is ever met.
 *
 *  Step 1: a chat says whether it is NAMED. Before this, an
 *  unnamed chat stored the rendered placeholder as its title and the app
 *  asked `title === t("chat.untitled")` to decide whether to name it from
 *  the first message. So: a stored placeholder becomes an EMPTY title that
 *  is not yet titled, and every other title is a real name. */
export function decodeChat(raw: ChatDoc): Chat {
  const messages: ChatMessage[] = Array.isArray(raw.messages)
    ? raw.messages.flatMap((m: unknown) => {
        if (!m || typeof m !== "object") return [];
        const r = m as Record<string, unknown>;
        const role = r.role;
        if (role !== "user" && role !== "assistant" && role !== "tool") return [];
        const tool =
          r.tool && typeof r.tool === "object"
            ? (() => {
                const t = r.tool as Record<string, unknown>;
                return {
                  name: str(t.name),
                  args:
                    t.args && typeof t.args === "object" ? (t.args as Record<string, unknown>) : {},
                  resultId: num(t.resultId),
                  isError: t.isError === true,
                  ...(typeof t.image === "string" ? { image: t.image } : {}),
                } satisfies ChatToolCall;
              })()
            : undefined;
        return [{ role, text: str(r.text), at: num(r.at), ...(tool ? { tool } : {}) }];
      })
    : [];
  const results: Record<string, string> = {};
  if (raw.results && typeof raw.results === "object") {
    for (const [k, v] of Object.entries(raw.results as Record<string, unknown>)) {
      if (typeof v === "string") results[k] = v;
    }
  }
  const stored = str(raw.title);
  const named =
    typeof raw.titled === "boolean"
      ? raw.titled
      : stored !== "" && stored !== PLACEHOLDER_TITLE_UNTIL_2026_09_14;
  return {
    id: raw.id,
    title: named ? stored : "",
    titled: named,
    createdMs: num(raw.createdMs, Date.now()),
    updatedMs: num(raw.updatedMs, Date.now()),
    model: typeof raw.model === "string" ? raw.model : null,
    focus: typeof raw.focus === "string" ? (raw.focus as ToolArea) : null,
    brief: str(raw.brief),
    messages,
    results,
    nextResultId: Math.max(
      num(raw.nextResultId, 1),
      ...Object.keys(results).map((k) => Number(k) + 1),
    ),
  };
}

const newestFirst = (a: Chat, b: Chat) => b.updatedMs - a.updatedMs;

/** Every chat, newest first. Reads every chat file whole, so it is for the
 *  window's first look; a save updates the list with `withChat` instead. */
export async function listChats(): Promise<Chat[]> {
  const docs = await api.chatList();
  return docs.map(decodeChat).sort(newestFirst);
}

/** `list` with `chat` in it as just saved — replacing its old copy, in the
 *  order `listChats` gives — so a save does not re-read every chat file. */
export function withChat(list: Chat[], chat: Chat): Chat[] {
  return [chat, ...list.filter((c) => c.id !== chat.id)].sort(newestFirst);
}

/** The chat under a new name, stamped now — a module function, so the
 *  clock stays out of the component's render. A named chat stays named:
 *  nothing renames it from a message again. */
export function retitled(chat: Chat, title: string): Chat {
  return { ...chat, title, titled: true, updatedMs: Date.now() };
}

export function saveChat(chat: Chat): Promise<void> {
  return api.chatSave(chat.id, chat);
}

export function deleteChat(id: string): Promise<void> {
  return api.chatDelete(id);
}

/** A copy under a new id — `title` is the caller's (see `copyName` in
 *  `nameGen.ts`). */
export async function cloneChat(chat: Chat, title: string): Promise<Chat> {
  const id = await api.chatNewId();
  const now = Date.now();
  const copy: Chat = { ...chat, id, title, titled: true, createdMs: now, updatedMs: now };
  await saveChat(copy);
  return copy;
}

/** A new chat, unnamed: its first message names it. */
export async function makeChat(): Promise<Chat> {
  return newChat(await api.chatNewId());
}

/** What a chat is CALLED on screen — its own name, or the catalog's word for
 *  one that has none. The one namer, so a list, a dialog and a copy cannot
 *  disagree; nothing compares this back against a title. */
export function chatName(t: TranslateFn, chat: Chat): string {
  return chat.titled && chat.title !== "" ? chat.title : t("chat.untitled");
}

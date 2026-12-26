/**
 * The chat window — a second Tauri window off the same bundle (`main.tsx`
 * mounts this when the window is `chat`). It hosts the local model
 * (`webllm.ts`, in a worker of THIS webview, so the main window never waits
 * on the GPU) — or speaks to an OpenAI-shaped API through Rust
 * (`apiProvider.ts`) — and drives the app through the agent door
 * (`api.agentCall`), the same tools an MCP client gets — never a second
 * implementation.
 *
 * Left: the chats (new, search, rename, duplicate, delete). Middle: the
 * transcript, tool calls as cards. Bottom: model, focus, the token meter,
 * the composer. The model picker is a dialog: the GPU, the curated list
 * with a fit badge per row, download/load/remove, and the API alternative.
 * A download does NOT belong to that dialog: it is started there but runs in
 * the window, so closing the picker leaves it going, the composer shows its
 * progress and its cancel, and a message typed meanwhile waits for the model
 * rather than being refused.
 *
 * It also answers the OpenAI-shaped door (`AGENT_CHAT_EVENT`): an external
 * program asking `/v1/chat/completions` gets the loaded LOCAL model.
 */
import { fixed } from "../i18n/locale";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import LinearProgress from "@mui/material/LinearProgress";
import List from "@mui/material/List";
import ListItemButton from "@mui/material/ListItemButton";
import MenuItem from "@mui/material/MenuItem";
import Select from "@mui/material/Select";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import TableSortLabel from "@mui/material/TableSortLabel";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import MoreVertRounded from "@mui/icons-material/MoreVertRounded";
import type { ChatCompletionRequest } from "@mlc-ai/web-llm";
import { AGENT_CHAT_EVENT, api, uiMsgFromError } from "../api";
import { TOOL_AREAS, type ToolArea, type ToolCallResult, type ToolListing } from "../agentTools";
import {
  APP_NAME,
  AppDialog,
  ConfirmProvider,
  EDGE_BOTTOM,
  EDGE_RIGHT,
  FieldRow,
  IconLabel,
  ListRowText,
  MenuRow,
  VerbMenu,
  NumberField,
  ROUNDED,
  SectionTitle,
  StatusBadge,
  TableScroller,
  Toolbar,
  type BadgeColor,
  useConfirm,
  useRenameKey,
  WhenText,
  useNowMs,
  useListKeys,
  PANE_SX_CURSOR,
  markName,
} from "../components";
import { useFold, useT, type I18nKey, type TranslateFn } from "../i18n";
import { copyName } from "../nameGen";
import { CONTROLS } from "../theme";
import { apiCompletion, apiNativeCompletion, apiSettings, toolCallOf } from "./apiProvider";
import {
  buildPrompt,
  estimateTokens,
  nativeTools,
  runTurn,
  type Completion,
  type NativeCompletion,
  type ToolRunner,
} from "./loop";
import {
  curatedModels,
  fitOf,
  modelChoice,
  otherModels,
  type Fit,
  type ModelChoice,
} from "./models";
import {
  chatName,
  cloneChat,
  deleteChat,
  listChats,
  makeChat,
  retitled,
  saveChat,
  withChat,
  type Chat,
  type ChatMessage,
} from "./store";
import {
  isDownloaded,
  LOAD_CANCELLED,
  LocalModel,
  probeGpu,
  removeDownload,
  type GpuInfo,
  type LoadProgress,
} from "./webllm";
import { localValue } from "../storage";
import { MenuIcon } from "../menuIcons";

/** Where the user's "my GPU has … GB" is kept: this PC's fact, per browser
 *  profile — not a setting, since it describes the machine, not a wish. */
const storedVram = localValue("machine", "ruestmeister.chat.vramGB");
/** The model in charge when the window last closed, so the next open puts
 *  it back without a trip through the picker. A
 *  local one is reloaded only from the cache — never downloaded unasked. */
const storedLastModel = localValue("machine", "ruestmeister.chat.lastModel");
type LastModel = { kind: "local"; id: string; contextWindow: number } | { kind: "api" };

const readLastModel = (): LastModel | null => {
  try {
    const raw = storedLastModel.get();
    return raw ? (JSON.parse(raw) as LastModel) : null;
  } catch {
    return null;
  }
};
const writeLastModel = (m: LastModel | null) => storedLastModel.set(m ? JSON.stringify(m) : null);

/** The API brain as a provider, from the saved settings; null without a URL. */
async function apiProvider(): Promise<Provider | null> {
  const saved = await apiSettings();
  if (!saved) return null;
  return {
    kind: "api",
    id: saved.model || saved.url,
    contextWindow: saved.contextWindow,
    complete: apiCompletion(saved.model),
    completeNative: apiNativeCompletion(saved.model),
  };
}
/** The context windows a model may be loaded with — the KV cache is what
 *  grows, so a smaller window fits a smaller card. */
const CONTEXT_CHOICES = [1024, 2048, 4096, 8192];
/** How many characters of a first message name an untitled chat. */
const TITLE_CHARS = 40;
/** How close to the end the reader must be for the transcript to follow new messages. */
const STICK_PX = 48;
/** The model's answer budget per request: a tool call or a short reply. */
const ANSWER_TOKENS = 400;
/** What a base URL looks like — Ollama's, the one most people have. A
 *  URL, not prose, so it lives here rather than in the catalog. */
const API_URL_EXAMPLE = "http://localhost:11434/v1";

/** What answers the chat: the local model in this window, or an API
 *  through Rust. One `complete` either way — the loop never knows which. */
type Provider =
  | { kind: "local"; id: string; contextWindow: number; model: LocalModel }
  | {
      kind: "api";
      id: string;
      contextWindow: number;
      complete: Completion;
      completeNative: NativeCompletion;
    };

/** A local model on its way in: which one, how far, and the way to stop it.
 *  Owned by the window, not the picker — see the file header. */
type Loading = {
  id: string;
  progress: LoadProgress | null;
  cancel: () => void;
};

const AREA_KEYS: Record<ToolArea, I18nKey> = {
  app: "chat.area.app",
  account: "chat.area.account",
  champions: "chat.area.champions",
  gear: "chat.area.gear",
  teams: "chat.area.teams",
  tags: "chat.area.tags",
  optimizer: "chat.area.optimizer",
  game: "chat.area.game",
  bridge: "chat.area.bridge",
  settings: "chat.area.settings",
};

const FIT_KEYS: Record<Fit, I18nKey> = {
  fits: "chat.fitFits",
  tight: "chat.fitTight",
  tooBig: "chat.fitTooBig",
  unknown: "chat.fitUnknown",
};
const FIT_COLORS: Record<Fit, BadgeColor> = {
  fits: "success",
  tight: "warning",
  tooBig: "error",
  unknown: "default",
};

/** The picker's sortable columns. No key = the curated order (tier, then
 *  strongest first), which is a recommendation and not a sort. */
type ModelSortKey = "model" | "vram" | "context" | "fit" | "tools";
/** Fit, best first, for the sort. */
const FIT_RANK: Record<Fit, number> = { fits: 0, tight: 1, unknown: 2, tooBig: 3 };
/** How a column sorts on its FIRST click — the way it reads best first: a
 *  name A→Z, the fit and tool columns best first, the sizes biggest first. */
const FIRST_ASC: Record<ModelSortKey, boolean> = {
  model: true,
  vram: false,
  context: false,
  fit: true,
  tools: true,
};

const readVram = (): number | null => {
  const v = storedVram.get();
  return v ? Number(v) || null : null;
};

export default function ChatApp() {
  return (
    <ConfirmProvider>
      <ChatShell />
    </ConfirmProvider>
  );
}

function ChatShell() {
  const t = useT();
  const fold = useFold();
  const confirm = useConfirm();
  const [chats, setChats] = useState<Chat[]>([]);
  const [current, setCurrent] = useState<Chat | null>(null);
  const [search, setSearch] = useState("");
  const [provider, setProvider] = useState<Provider | null>(null);
  const localRef = useRef<LocalModel | null>(null);
  const [tools, setTools] = useState<ToolListing[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  // A download/load in flight. It lives HERE, not in the picker, so closing
  // that dialog does not end it — the composer keeps showing it and the
  // cancel stays reachable.
  const [loading, setLoading] = useState<Loading | null>(null);
  // A message typed while a model is still loading. It is not refused and
  // not sent to nothing: it waits here and goes as soon as the model is in
  // charge. One slot — a second message overwrites it, the way a composer
  // that had not been sent yet would. The ref is what the load's callback
  // reads: that callback was made renders ago and the state it captured is
  // whatever had been typed then.
  const [queued, setQueued] = useState<string | null>(null);
  const queuedRef = useRef<string | null>(null);
  const queue = (text: string | null) => {
    queuedRef.current = text;
    setQueued(text);
  };
  // The mount-time auto-load below runs before any render's `adopt` exists,
  // so it reaches the latest one through a ref kept current every render.
  const adoptRef = useRef<(next: Provider | null) => void>(() => {});

  // The window names itself in the user's language (Rust gave it the
  // product name only). A browser has no window to name — ignored there.
  useEffect(() => {
    getCurrentWindow()
      .setTitle(t("chat.windowTitle", { app: APP_NAME }))
      .catch(() => {});
  }, [t]);

  // The chat files are read once, when the window opens. After that this
  // window is the only writer, so every save and delete updates the list it
  // already holds rather than re-reading every chat whole.
  useEffect(() => {
    void (async () => {
      const list = await listChats();
      setChats(list);
      setCurrent(list[0] ?? (await makeChat()));
    })();
  }, []);

  // The model that was in charge last time comes back by itself: a local
  // one from the cache (a load, not a download), the API from its settings.
  useEffect(() => {
    let live = true;
    void (async () => {
      const last = readLastModel();
      if (!last) return;
      if (last.kind === "api") {
        const next = await apiProvider();
        if (live && next) adoptRef.current(next);
        return;
      }
      if (!(await isDownloaded(last.id))) return;
      if (!live) return;
      setNote(t("chat.loading", { model: last.id }));
      try {
        const model = await LocalModel.load(last.id, last.contextWindow, () => {}).promise;
        if (!live) {
          void model.unload();
          return;
        }
        adoptRef.current({ kind: "local", id: last.id, contextWindow: last.contextWindow, model });
        setNote(null);
      } catch (e) {
        if (live)
          setNote(t("chat.autoLoadFailed", { model: last.id, error: uiMsgFromError(t, e) }));
      }
    })();
    return () => {
      live = false;
    };
    // Once, at mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The tools for the chat's focus, re-read when it changes.
  const focus = current?.focus ?? null;
  useEffect(() => {
    let live = true;
    api
      .agentCall("tools/list", { area: focus })
      .then((r) => {
        if (live) setTools((r as { tools: ToolListing[] }).tools);
      })
      .catch(() => {
        if (live) setTools([]);
      });
    return () => {
      live = false;
    };
  }, [focus]);

  // The OpenAI-shaped door: a program outside asking this window's model.
  useEffect(() => {
    const un = listen<{ id: number; request: ChatCompletionRequest }>(
      AGENT_CHAT_EVENT,
      // Tauri does not wait on a listener; this one answers the call itself.
      // eslint-disable-next-line @typescript-eslint/no-misused-promises -- see above
      async (event) => {
        const { id, request } = event.payload;
        const m = localRef.current;
        if (!m) {
          await api.agentReply(id, null, "no model loaded");
          return;
        }
        try {
          if (request.stream) {
            for await (const chunk of m.stream(request)) await api.agentReplyChunk(id, chunk);
            await api.agentReply(id, null, null);
          } else {
            await api.agentReply(id, await m.complete(request), null);
          }
        } catch (e) {
          await api.agentReply(id, null, uiMsgFromError(t, e));
        }
      },
    );
    const bye = () => void api.agentSetModel(null);
    window.addEventListener("beforeunload", bye);
    return () => {
      void un.then((f) => f());
      window.removeEventListener("beforeunload", bye);
    };
  }, [t]);

  /** Puts a provider in charge. A local model that was loaded is unloaded
   *  when something else takes over; the door only ever serves the local one. */
  const adopt = (next: Provider | null) => {
    const wasLocal = localRef.current;
    if (wasLocal && (next?.kind !== "local" || next.model !== wasLocal)) void wasLocal.unload();
    localRef.current = next?.kind === "local" ? next.model : null;
    setProvider(next);
    writeLastModel(
      next?.kind === "local"
        ? { kind: "local", id: next.id, contextWindow: next.contextWindow }
        : next
          ? { kind: "api" }
          : null,
    );
    void api.agentSetModel(next?.kind === "local" ? next.id : null);
    // The updater form, not the captured `current`: `adopt` is also reached
    // from the mount-time auto-load, which resolves long after the render
    // that handed the ref over — writing that render's copy back would undo
    // whatever landed in between (the first chat arriving, a turn's messages).
    if (next)
      setCurrent((prev) => (prev && prev.model !== next.id ? { ...prev, model: next.id } : prev));
  };
  useEffect(() => {
    adoptRef.current = adopt;
  });

  /** Starts a download/load and hands the window the handle. The picker
   *  calls this and may close straight after: the load carries on, and
   *  whatever was typed meanwhile goes when the model lands. */
  const startLoad = (choice: ModelChoice, contextWindow: number) => {
    setNote(null);
    const run = LocalModel.load(choice.id, contextWindow, (progress) =>
      setLoading((prev) => (prev?.id === choice.id ? { ...prev, progress } : prev)),
    );
    // The updater form ends whatever was loading before: a second pick while
    // the first is still fetching must not leave two workers downloading.
    setLoading((prev) => {
      prev?.cancel();
      return { id: choice.id, progress: null, cancel: run.cancel };
    });
    void run.promise.then(
      (model) => {
        setLoading(null);
        adopt({ kind: "local", id: choice.id, contextWindow, model });
        // Whatever was typed while this was downloading goes now.
        const waiting = queuedRef.current;
        queue(null);
        if (waiting) void send(waiting);
      },
      (e: unknown) => {
        setLoading(null);
        // A cancel is the user's own doing, not a failure to report — and
        // `cancelLoad` has already put the screen back.
        if (e instanceof Error && e.message === LOAD_CANCELLED) return;
        setNote(t("chat.loadFailed", { model: choice.id, error: uiMsgFromError(t, e) }));
      },
    );
  };

  /** Ends the load in flight. Terminating the worker does not always make
   *  MLC's pending promise settle (a shard fetch that never answers leaves
   *  it waiting on a message that will not come), so the screen is put back
   *  HERE rather than in the rejection handler: the bar goes and the message
   *  that was waiting returns to the composer, for another model. */
  const cancelLoad = () => {
    setLoading((prev) => {
      prev?.cancel();
      return null;
    });
    const waiting = queuedRef.current;
    queue(null);
    if (waiting) setInput((now) => now || waiting);
  };

  const persist = async (chat: Chat) => {
    await saveChat(chat);
    setChats((list) => withChat(list, chat));
  };

  const startChat = async () => {
    setCurrent(await makeChat());
    setNote(null);
  };

  const rename = async (chat: Chat, title: string) => {
    const next = retitled(chat, title);
    if (current?.id === chat.id) setCurrent(next);
    await persist(next);
  };

  const duplicate = async (chat: Chat) => {
    // A copy is NAMED, even off an unnamed chat: it copies what the row says.
    const copy = await cloneChat(
      chat,
      copyName(
        t,
        chatName(t, chat),
        chats.map((c) => chatName(t, c)),
      ),
    );
    setChats((list) => withChat(list, copy));
    setCurrent(copy);
  };

  const remove = async (chat: Chat) => {
    const ok = await confirm({
      title: t("chat.deleteTitle", { name: markName(chatName(t, chat)) }),
      action: t("common.delete"),
    });
    if (!ok) return;
    await deleteChat(chat.id);
    const rest = chats.filter((c) => c.id !== chat.id);
    setChats((list) => list.filter((c) => c.id !== chat.id));
    if (current?.id === chat.id) setCurrent(rest[0] ?? (await makeChat()));
  };

  /** The focus is the chat's own, so it is SAVED with it — a chat narrowed
   *  to Gear and left alone came back as "all tools" until it was written. */
  const setFocus = (area: ToolArea | null) => {
    if (!current) return;
    const next = { ...current, focus: area };
    setCurrent(next);
    void persist(next);
  };

  const complete: Completion = async (messages, schema) => {
    if (!provider) throw new Error(t("chat.noModel"));
    if (provider.kind === "api") return provider.complete(messages, schema);
    const res = await provider.model.complete({
      messages,
      max_tokens: ANSWER_TOKENS,
      temperature: 0.2,
      ...(schema
        ? {
            response_format: {
              type: "json_object",
              schema: JSON.stringify(schema),
            },
          }
        : {}),
    });
    return res.choices[0]?.message.content ?? "";
  };
  /** Native tool calls: the API brain always tries (and settles on schema
   *  mode when refused); a local model only when MLC lists it as one that
   *  can, since the engine throws `tools` at any other. */
  const completeNative: NativeCompletion | undefined =
    provider?.kind === "api"
      ? provider.completeNative
      : provider && modelChoice(provider.id)?.toolUse === "native"
        ? async (messages, focusTools) => {
            // WebLLM writes the tool-calling system prompt itself and refuses
            // a custom one beside `tools` (Hermes: CustomSystemPromptError),
            // so ours — the brief, the focus, the house rules — travels as
            // the first user turn instead.
            const system = messages.filter((m) => m.role === "system");
            const rest = messages.filter((m) => m.role !== "system");
            const folded =
              system.length > 0
                ? [
                    {
                      role: "user" as const,
                      content: system.map((m) => m.content).join("\n"),
                    },
                    ...rest,
                  ]
                : rest;
            try {
              const res = await provider.model.complete({
                messages: folded,
                max_tokens: ANSWER_TOKENS,
                temperature: 0.2,
                tools: nativeTools(focusTools),
                tool_choice: "auto",
              });
              const m = res.choices[0]?.message;
              return { say: m?.content ?? "", call: m ? toolCallOf(m) : null };
            } catch {
              // A model MLC lists as tool-calling that still refuses `tools`:
              // schema mode from here, the way the API brain settles too.
              return null;
            }
          }
        : undefined;

  const runTool: ToolRunner = async (name, args) => {
    const r = (await api.agentCall("tools/call", {
      name,
      arguments: args,
    })) as ToolCallResult;
    const image = r.content.find((c) => c.type === "image");
    return {
      text: r.content
        .filter((c) => c.type === "text")
        .map((c) => c.text)
        .join("\n"),
      isError: r.isError === true,
      ...(image ? { image: `data:${image.mimeType};base64,${image.data}` } : {}),
    };
  };

  const send = async (queuedText?: string) => {
    const text = queuedText ?? input.trim();
    if (!text || !current || busy) return;
    if (!provider) {
      // A model is on its way: hold the message rather than refuse it or
      // send it into nothing. `startLoad` sends it when the model lands.
      if (loading) {
        queue(text);
        setInput("");
        return;
      }
      setPickerOpen(true);
      return;
    }
    if (!queuedText) setInput("");
    setBusy(true);
    setNote(null);
    // The turn belongs to the chat that started it. Nothing stops the user
    // picking another one from the rail while a tool runs, so every write
    // below is guarded by the id — otherwise the live messages land in the
    // chat now on screen and the finished turn is saved under the old id.
    const turnId = current.id;
    try {
      const { chat, stopped } = await runTurn({
        chat: current,
        input: text,
        tools,
        contextTokens: provider.contextWindow,
        complete,
        completeNative,
        runTool,
        onMessage: (m: ChatMessage) =>
          setCurrent((prev) =>
            prev && prev.id === turnId ? { ...prev, messages: [...prev.messages, m] } : prev,
          ),
      });
      // The FLAG, never the word: comparing the title against the catalog's
      // placeholder meant a chat made in another language never auto-titled,
      // and one a user named "New chat" was overwritten by its own first
      // message (docs/ssot.md, SSOT #3).
      const titled = chat.titled
        ? chat
        : { ...chat, title: text.slice(0, TITLE_CHARS), titled: true };
      setCurrent((prev) => (prev && prev.id === turnId ? titled : prev));
      await persist(titled);
      if (stopped) setNote(t("chat.stopped"));
    } catch (e) {
      setNote(
        t("chat.turnFailed", {
          error: uiMsgFromError(t, e),
        }),
      );
    } finally {
      setBusy(false);
    }
  };

  // Enter sends; Shift+Enter is the newline.
  const onComposerKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void send();
    }
  };

  // The transcript follows new messages only while the reader is at the
  // bottom; scrolled up to read, it stays put. Opening a chat lands at the
  // end.
  const listRef = useRef<HTMLDivElement | null>(null);
  const stickRef = useRef(true);
  const onListScroll = () => {
    const el = listRef.current;
    if (el) stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_PX;
  };
  useEffect(() => {
    stickRef.current = true;
  }, [current?.id]);
  useEffect(() => {
    const el = listRef.current;
    if (el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [current?.id, current?.messages.length, busy, note]);

  const used =
    current && provider
      ? buildPrompt(current, current.messages, tools, Number.MAX_SAFE_INTEGER).reduce(
          (n, m) => n + estimateTokens(m.content),
          0,
        )
      : 0;
  // Folded for the ACTIVE language: a chat title is the user's own words, and
  // `toLowerCase()` maps Turkish I → ı.
  const shown = chats.filter((c) => fold(chatName(t, c)).includes(fold(search)));
  // The chats walk by key; Delete asks as the row's menu does.
  const byChatId = (id: string) => chats.find((c) => c.id === id);
  const chatKeys = useListKeys<string, HTMLUListElement>(
    shown.map((c) => c.id),
    current?.id ?? null,
    (id) => {
      const chat = byChatId(id);
      if (!chat) return;
      setCurrent(chat);
      setNote(null);
    },
    (id) => {
      const chat = byChatId(id);
      if (chat) void remove(chat);
    },
  );

  return (
    <Stack direction="row" sx={{ height: "100%" }}>
      <Stack
        sx={{
          width: CONTROLS.nav.width,
          flexShrink: 0,
          p: CONTROLS.pad.box,
          gap: CONTROLS.gap.toolbar,
          ...EDGE_RIGHT,
        }}
      >
        <Button onClick={() => void startChat()}>{t("chat.newChat")}</Button>
        <TextField
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t("chat.search")}
          slotProps={{ htmlInput: { "aria-label": t("chat.search") } }}
        />
        <List {...chatKeys} dense sx={{ flex: 1, overflow: "auto", ...PANE_SX_CURSOR }}>
          {shown.map((chat) => (
            <ChatRow
              key={chat.id}
              chat={chat}
              selected={current?.id === chat.id}
              t={t}
              onSelect={() => {
                setCurrent(chat);
                setNote(null);
              }}
              onRename={(title) => void rename(chat, title)}
              onDuplicate={() => void duplicate(chat)}
              onDelete={() => void remove(chat)}
            />
          ))}
        </List>
      </Stack>
      <Stack sx={{ flex: 1, minWidth: 0 }}>
        <Stack
          ref={listRef}
          onScroll={onListScroll}
          sx={{
            flex: 1,
            overflow: "auto",
            p: CONTROLS.pad.page,
            gap: CONTROLS.gap.toolbar,
          }}
        >
          {current?.messages.map((m, i) => (
            <Message key={i} message={m} t={t} />
          ))}
          {busy && (
            <Typography variant="hint" sx={{ color: "text.secondary" }}>
              {t("chat.thinking")}
            </Typography>
          )}
          {note && (
            <Typography variant="hint" sx={{ color: "warning.main" }}>
              {note}
            </Typography>
          )}
        </Stack>
        <Stack
          sx={{
            p: CONTROLS.pad.box,
            gap: CONTROLS.gap.toolbar,
            ...EDGE_BOTTOM,
          }}
        >
          {loading && <LoadingBar loading={loading} t={t} onCancel={cancelLoad} />}
          {queued && (
            <Typography variant="hint" sx={{ color: "text.secondary" }}>
              {t("chat.queued")}
            </Typography>
          )}
          <Toolbar>
            <Button onClick={() => setPickerOpen(true)}>
              {provider ? t("chat.modelNamed", { model: provider.id }) : t("chat.pickModel")}
            </Button>
            <Select
              value={focus ?? "all"}
              onChange={(e) =>
                setFocus(e.target.value === "all" ? null : (e.target.value as ToolArea))
              }
              inputProps={{ "aria-label": t("chat.focus") }}
            >
              <MenuItem value="all">{t("chat.focusAll")}</MenuItem>
              {TOOL_AREAS.map((area) => (
                <MenuItem key={area} value={area}>
                  {t(AREA_KEYS[area])}
                </MenuItem>
              ))}
            </Select>
            <Box sx={{ flex: 1 }} />
            <Typography variant="hint" sx={{ color: "text.secondary" }}>
              {provider
                ? t("chat.tokens", { used, window: provider.contextWindow })
                : t("chat.noModel")}
            </Typography>
          </Toolbar>
          <TextField
            multiline
            minRows={2}
            maxRows={6}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={onComposerKey}
            placeholder={t("chat.placeholder")}
            slotProps={{ htmlInput: { "aria-label": t("chat.placeholder") } }}
          />
          <Toolbar>
            <Box sx={{ flex: 1 }} />
            <Button variant="primary" disabled={busy || !input.trim()} onClick={() => void send()}>
              {t("chat.send")}
            </Button>
          </Toolbar>
        </Stack>
      </Stack>
      {pickerOpen && (
        <ModelPicker
          provider={provider}
          loading={loading}
          onClose={() => setPickerOpen(false)}
          onLoad={startLoad}
          onCancelLoad={cancelLoad}
          onPick={(next) => {
            adopt(next);
            setPickerOpen(false);
          }}
          onUnload={() => adopt(null)}
        />
      )}
    </Stack>
  );
}

function ChatRow({
  chat,
  selected,
  t,
  onSelect,
  onRename,
  onDuplicate,
  onDelete,
}: {
  chat: Chat;
  selected: boolean;
  t: TranslateFn;
  onSelect: () => void;
  onRename: (title: string) => void;
  onDuplicate: () => void;
  onDelete: () => void;
}) {
  const [menuAt, setMenuAt] = useState<HTMLElement | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const nowMs = useNowMs();
  const name = chatName(t, chat);
  const commit = () => {
    if (editing != null && editing.trim() && editing !== name) onRename(editing.trim());
    setEditing(null);
  };
  const rowRef = useRef<HTMLDivElement | null>(null);
  useRenameKey(rowRef, () => setEditing(name));
  return (
    <>
      <ListItemButton
        ref={rowRef}
        selected={selected}
        data-cursor={selected ? "true" : undefined}
        onClick={onSelect}
        sx={{ ...ROUNDED }}
      >
        {editing != null ? (
          <TextField
            autoFocus
            value={editing}
            onChange={(e) => setEditing(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") commit();
              if (e.key === "Escape") setEditing(null);
            }}
            onClick={(e) => e.stopPropagation()}
            slotProps={{ htmlInput: { "aria-label": t("common.rename") } }}
          />
        ) : (
          <ListRowText title={name} detail={<WhenText ms={chat.updatedMs} nowMs={nowMs} />} />
        )}
        <IconLabel label={t("chat.chatMenu")}>
          <IconButton
            aria-label={t("chat.chatMenu")}
            onClick={(e) => {
              e.stopPropagation();
              setMenuAt(e.currentTarget);
            }}
          >
            <MoreVertRounded fontSize="small" />
          </IconButton>
        </IconLabel>
      </ListItemButton>
      {/* BESIDE the row, never inside it: a click in a menu that is a React
          child of the row would also open the chat, and Delete then left
          the deleted chat on screen. */}
      <VerbMenu anchorEl={menuAt} onClose={() => setMenuAt(null)}>
        <MenuRow
          icon={<MenuIcon of="rename" />}
          label={t("common.rename")}
          onClick={() => {
            setMenuAt(null);
            setEditing(name);
          }}
        />
        <MenuRow
          icon={<MenuIcon of="duplicate" />}
          label={t("common.duplicate")}
          onClick={() => {
            setMenuAt(null);
            onDuplicate();
          }}
        />
        <MenuRow
          icon={<MenuIcon of="delete" />}
          label={t("common.delete")}
          destructive
          onClick={() => {
            setMenuAt(null);
            onDelete();
          }}
        />
      </VerbMenu>
    </>
  );
}

function Message({ message, t }: { message: ChatMessage; t: TranslateFn }) {
  if (message.role === "tool") {
    const call = message.tool;
    return (
      <Stack
        sx={{
          p: CONTROLS.pad.box,
          gap: CONTROLS.gap.wrap,
          bgcolor: "background.paper",
          ...ROUNDED,
        }}
      >
        <Toolbar>
          <StatusBadge label={call?.name ?? ""} color={call?.isError ? "error" : "primary"} />
          <Typography variant="mono" sx={{ color: "text.secondary" }}>
            {JSON.stringify(call?.args ?? {})}
          </Typography>
          <Box sx={{ flex: 1 }} />
          <Typography variant="hint" sx={{ color: "text.secondary" }}>
            {t("chat.resultId", { n: call?.resultId ?? 0 })}
          </Typography>
        </Toolbar>
        {call?.image && (
          <Box component="img" src={call.image} alt={call.name} sx={{ ...ROUNDED }} />
        )}
        <Typography variant="mono" component="pre" sx={{ whiteSpace: "pre-wrap", m: 0 }}>
          {message.text}
        </Typography>
      </Stack>
    );
  }
  const mine = message.role === "user";
  return (
    <Box
      sx={{
        alignSelf: mine ? "flex-end" : "flex-start",
        p: CONTROLS.pad.box,
        bgcolor: mine ? "action.selected" : "background.paper",
        ...ROUNDED,
      }}
    >
      <Typography sx={{ whiteSpace: "pre-wrap" }}>{message.text}</Typography>
    </Box>
  );
}

/** What a download/load looks like while it runs: how far, what MLC is
 *  doing, and the way out. The composer and the picker show the SAME one —
 *  it is the window's load, and closing the dialog does not end it. */
function LoadingBar({
  loading,
  t,
  onCancel,
}: {
  loading: Loading;
  t: TranslateFn;
  onCancel: () => void;
}) {
  const progress = loading.progress;
  return (
    <Stack spacing={CONTROLS.gap.wrap}>
      <Toolbar>
        <LinearProgress
          variant={progress ? "determinate" : "indeterminate"}
          value={(progress?.progress ?? 0) * 100}
          sx={{ flex: 1 }}
        />
        <Button onClick={onCancel}>{t("common.cancel")}</Button>
      </Toolbar>
      <Typography variant="hint" sx={{ color: "text.secondary" }}>
        {t("chat.loading", { model: modelChoice(loading.id)?.id ?? loading.id })}
        {progress?.text ? ` — ${progress.text}` : ""}
      </Typography>
    </Stack>
  );
}

function ModelPicker({
  provider,
  loading,
  onClose,
  onLoad,
  onCancelLoad,
  onPick,
  onUnload,
}: {
  provider: Provider | null;
  loading: Loading | null;
  onClose: () => void;
  onLoad: (choice: ModelChoice, contextWindow: number) => void;
  onCancelLoad: () => void;
  onPick: (next: Provider) => void;
  onUnload: () => void;
}) {
  const t = useT();
  const confirm = useConfirm();
  const [gpu, setGpu] = useState<GpuInfo | null | undefined>(undefined);
  const [vramGB, setVramGB] = useState<number | null>(readVram);
  const [context, setContext] = useState<number>(provider?.contextWindow ?? 4096);
  const [showAll, setShowAll] = useState(false);
  const [sort, setSort] = useState<{ key: ModelSortKey; asc: boolean } | null>(null);
  const [cached, setCached] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  // The API alternative, as saved — edited here, written on "Use".
  const [apiUrl, setApiUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [apiModel, setApiModel] = useState("");
  const [apiContext, setApiContext] = useState<number | null>(null);

  useEffect(() => {
    let live = true;
    void probeGpu().then((g) => {
      if (live) setGpu(g);
    });
    void api.getConfig().then((c) => {
      if (!live) return;
      setApiUrl(c.agent.api_url);
      setApiKey(c.agent.api_key);
      setApiModel(c.agent.api_model);
      setApiContext(c.agent.api_context);
    });
    return () => {
      live = false;
    };
  }, []);

  const models = showAll ? [...curatedModels(), ...otherModels()] : curatedModels();
  useEffect(() => {
    let live = true;
    void Promise.all(models.map(async (m) => [m.id, await isDownloaded(m.id)] as const)).then(
      (pairs) => {
        if (live) setCached(Object.fromEntries(pairs));
      },
    );
    return () => {
      live = false;
    };
    // The list changes with `showAll` alone.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showAll]);

  // A click on the active column flips it; on another column sorts by it
  // the way that column reads best first.
  const onSort = (key: ModelSortKey) =>
    setSort((prev) => (prev?.key === key ? { key, asc: !prev.asc } : { key, asc: FIRST_ASC[key] }));
  const shown = (() => {
    if (!sort) return models;
    const fitRank = (m: ModelChoice) => FIT_RANK[fitOf(m, gpu ?? null, vramGB)];
    // Every comparator is ASCENDING; `asc` says which way it is read.
    const by: Record<ModelSortKey, (a: ModelChoice, b: ModelChoice) => number> = {
      model: (a, b) => a.id.localeCompare(b.id),
      vram: (a, b) => a.vramMB - b.vramMB,
      context: (a, b) => a.contextWindow - b.contextWindow,
      fit: (a, b) => fitRank(a) - fitRank(b),
      tools: (a, b) => Number(a.toolUse !== "native") - Number(b.toolUse !== "native"),
    };
    const cmp = by[sort.key];
    return [...models].sort((a, b) => (sort.asc ? cmp(a, b) : -cmp(a, b)));
  })();
  const header = (key: ModelSortKey, label: string) => (
    <TableCell>
      <TableSortLabel
        active={sort?.key === key}
        // An inactive column shows the direction its first click sorts in.
        direction={(sort?.key === key ? sort.asc : FIRST_ASC[key]) ? "asc" : "desc"}
        onClick={() => onSort(key)}
      >
        {label}
      </TableSortLabel>
    </TableCell>
  );
  const loadedLocal = provider?.kind === "local" ? provider.model : null;

  const setVram = (raw: string) => {
    const n = Number(raw) || null;
    setVramGB(n);
    storedVram.set(n ? String(n) : null);
  };

  const remove = async (choice: ModelChoice) => {
    const ok = await confirm({
      title: t("chat.removeTitle", { model: choice.id }),
      detail: t("chat.removeDetail"),
      action: t("common.remove"),
    });
    if (!ok) return;
    if (loadedLocal?.id === choice.id) onUnload();
    await removeDownload(choice.id);
    setCached((c) => ({ ...c, [choice.id]: false }));
  };

  /** Saves the API fields to the config and puts the API in charge. */
  const applyApi = async () => {
    setError(null);
    try {
      const c = await api.getConfig();
      await api.saveConfig({
        ...c,
        agent: {
          ...c.agent,
          api_url: apiUrl.trim(),
          api_key: apiKey.trim(),
          api_model: apiModel.trim(),
          api_context: apiContext ?? c.agent.api_context,
        },
      });
      const next = await apiProvider();
      if (!next) throw new Error(t("chat.apiNeedsUrl"));
      onPick(next);
    } catch (e) {
      setError(uiMsgFromError(t, e));
    }
  };

  const gpuLine =
    gpu === undefined
      ? t("chat.gpuProbing")
      : gpu
        ? t("chat.gpuLine", {
            gpu: gpu.description || gpu.vendor || gpu.architecture,
          })
        : t("chat.noWebGpu");

  return (
    <AppDialog
      open
      onClose={onClose}
      size="browse"
      title={t("chat.pickModel")}
      // Nothing to commit from the FOOTER: each provider in the body carries
      // its own "use this" button, because picking one IS the act. Unload is
      // the quiet counterpart, offered only once something is loaded.
      cancel={{ label: t("common.close") }}
      secondaryActions={
        provider ? <Button onClick={onUnload}>{t("chat.unload")}</Button> : undefined
      }
    >
      <Stack spacing={CONTROLS.gap.toolbar}>
        <SectionTitle>{t("chat.localSection")}</SectionTitle>
        <Typography>{gpuLine}</Typography>
        {gpu === null && (
          <Typography variant="hint" sx={{ color: "text.secondary" }}>
            {t("chat.noWebGpuDetail")}
          </Typography>
        )}
        <FieldRow label={t("chat.vramLabel")} tip={t("chat.vramTip")}>
          <NumberField
            value={vramGB}
            onChange={setVram}
            unit={t("chat.vramUnit")}
            placeholder={t("chat.vramUnknown")}
          />
        </FieldRow>
        <FieldRow label={t("chat.context")} tip={t("chat.contextTip")}>
          <Select
            value={context}
            onChange={(e) => setContext(Number(e.target.value))}
            inputProps={{ "aria-label": t("chat.context") }}
          >
            {CONTEXT_CHOICES.map((n) => (
              <MenuItem key={n} value={n}>
                {n}
              </MenuItem>
            ))}
          </Select>
        </FieldRow>
        <FieldRow label={t("chat.showAll")}>
          <Switch checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
        </FieldRow>
        {/* The model's name stays in view. */}
        <TableScroller stickyFirstCol>
          <Table>
            <TableHead>
              <TableRow>
                {header("model", t("chat.colModel"))}
                {header("vram", t("chat.colVram"))}
                {header("context", t("chat.colContext"))}
                {header("fit", t("chat.colFit"))}
                {header("tools", t("chat.colTools"))}
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {shown.map((m) => {
                const fit = fitOf(m, gpu ?? null, vramGB);
                const loaded = loadedLocal?.id === m.id;
                const has = cached[m.id] === true;
                return (
                  <TableRow key={m.id} selected={loaded}>
                    <TableCell>
                      <Stack>
                        <Typography variant="label">{m.id}</Typography>
                        <Typography variant="hint" sx={{ color: "text.secondary" }}>
                          {t(m.forKey)}
                        </Typography>
                      </Stack>
                    </TableCell>
                    <TableCell>{fixed(m.vramMB / 1024, 1)}</TableCell>
                    <TableCell>{m.contextWindow}</TableCell>
                    <TableCell>
                      <StatusBadge label={t(FIT_KEYS[fit])} color={FIT_COLORS[fit]} />
                    </TableCell>
                    <TableCell>
                      {t(m.toolUse === "native" ? "chat.toolNative" : "chat.toolSchema")}
                    </TableCell>
                    <TableCell>
                      <Toolbar>
                        <Button
                          disabled={loading != null || gpu == null || loaded}
                          onClick={() => onLoad(m, context)}
                        >
                          {loaded
                            ? t("chat.loaded")
                            : has
                              ? t("chat.load")
                              : t("chat.downloadLoad")}
                        </Button>
                        {has && (
                          <Button
                            color="error"
                            disabled={loading != null}
                            onClick={() => void remove(m)}
                          >
                            {t("common.remove")}
                          </Button>
                        )}
                      </Toolbar>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableScroller>
        {loading && <LoadingBar loading={loading} t={t} onCancel={onCancelLoad} />}
        <SectionTitle>{t("chat.apiSection")}</SectionTitle>
        <Typography variant="hint" sx={{ color: "text.secondary" }}>
          {t("chat.apiLead")}
        </Typography>
        <FieldRow label={t("chat.apiUrl")} tip={t("chat.apiUrlTip")}>
          <TextField
            value={apiUrl}
            onChange={(e) => setApiUrl(e.target.value)}
            placeholder={API_URL_EXAMPLE}
            slotProps={{ htmlInput: { "aria-label": t("chat.apiUrl") } }}
          />
        </FieldRow>
        <FieldRow label={t("chat.apiKey")} tip={t("chat.apiKeyTip")}>
          <TextField
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            slotProps={{ htmlInput: { "aria-label": t("chat.apiKey") } }}
          />
        </FieldRow>
        <FieldRow label={t("chat.apiModel")} tip={t("chat.apiModelTip")}>
          <TextField
            value={apiModel}
            onChange={(e) => setApiModel(e.target.value)}
            slotProps={{ htmlInput: { "aria-label": t("chat.apiModel") } }}
          />
        </FieldRow>
        <FieldRow label={t("chat.context")} tip={t("chat.apiContextTip")}>
          <NumberField
            wide
            value={apiContext}
            onChange={(raw) => setApiContext(Number(raw) || null)}
          />
        </FieldRow>
        <Toolbar>
          <Button disabled={!apiUrl.trim() || !apiModel.trim()} onClick={() => void applyApi()}>
            {provider?.kind === "api" ? t("chat.apiInUse") : t("chat.apiUse")}
          </Button>
        </Toolbar>
        {error && (
          <Typography variant="hint" sx={{ color: "error.main" }}>
            {error}
          </Typography>
        )}
      </Stack>
    </AppDialog>
  );
}

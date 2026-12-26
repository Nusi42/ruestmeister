/**
 * The check `decodeChat`'s migration earns: a stored chat says whether it is
 * NAMED, and the answer may not depend on the language the app is in.
 *
 * Run: `npm run test:unit` — this and its siblings, through vite. Plain
 * asserts, no framework (the same shape as src/nameGen.test.ts).
 */
import { chatName, decodeChat, newChat, retitled } from "./store";
import type { TranslateFn } from "../i18n";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`chat/store: ${what}`);
};

const en = ((key: string) => (key === "chat.untitled" ? "New chat" : key)) as TranslateFn;
const de = ((key: string) => (key === "chat.untitled" ? "Neuer Chat" : key)) as TranslateFn;

// ── The migration: an OLD doc wearing the placeholder is not named ──────────
const old = decodeChat({ id: "a", title: "New chat" });
ok(!old.titled, "a stored placeholder decodes as not yet named");
ok(old.title === "", "…and its title is emptied, so nothing renders the old word");

// An old doc the user actually named keeps its name.
const named = decodeChat({ id: "b", title: "Arena defence gear" });
ok(named.titled, "a real stored name decodes as named");
ok(named.title === "Arena defence gear", "…and is kept verbatim");

// THE BUG THIS EXISTS FOR: a user who named a chat exactly "New chat" in a
// German build. The old code compared against the live catalog word, so this
// chat read as unnamed and its first message overwrote the name.
const germanPlaceholder = decodeChat({ id: "c", title: "Neuer Chat" });
ok(germanPlaceholder.titled, "a German word is a NAME, never a placeholder to match");

// A new doc round-trips its own flag rather than being re-derived.
ok(decodeChat({ id: "d", title: "", titled: false }).titled === false, "an unnamed doc stays so");
ok(decodeChat({ id: "e", title: "Kept", titled: true }).titled, "a named doc stays named");

// ── The flag drives the rename, and a named chat stays named ───────────────
const fresh = newChat("f");
ok(!fresh.titled && fresh.title === "", "a fresh chat is unnamed and has no title");
ok(retitled(fresh, "Dragon farm").titled, "naming a chat marks it named");
// Even when renamed BACK to the placeholder word: it is the user's choice now.
ok(retitled(fresh, "New chat").titled, "a chat named 'New chat' on purpose stays named");

// ── What it READS as is the catalog's, per language, and never stored ──────
ok(chatName(en, fresh) === "New chat", "an unnamed chat reads as the English placeholder");
ok(chatName(de, fresh) === "Neuer Chat", "…and as the German one in German");
ok(chatName(de, named) === "Arena defence gear", "a named chat reads as its own name");

console.log("chat/store: ok");

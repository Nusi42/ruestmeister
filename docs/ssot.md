# Single sources of truth

Three kinds of string or number live in exactly one file: what the game owns,
what Rust and TypeScript must agree on, and what a user reads.

## SSOT #1: never hardcode reverse-engineered game constants

Every game-specific string — model/property paths, game type names, field names,
localization keys, asset-bundle names — lives **once** in `shared/game-surface.json`
and nowhere else. This is a hard rule, enforced by a check, not a guideline.

- **Rust** reads it via `gamelink::surface::surface()` (`include_str!` + serde) — reference `surface().battle.dialog`, never the literal.
- **TypeScript** imports it (`src/gameSurface`).
- **C#** (the `gamebridge` plugin) reads the *same* file, embedded at build, via `GameSurface.Str("staticData.skillTypesPath")`. The plugin is a **generic reflection walker** — it takes game paths/fields as values (from the SSOT or an HTTP query param), it does not contain game-string literals.

When the game updates and something stops resolving, the fix is **one file** (`game-surface.json`), not a code hunt.

### Annotations (`_key`) never ship; data (`__key`) always does

Document the manifests freely — what a path is for, what a live probe found,
what NOT to touch. The convention is exact:

- **`_foo`** — an annotation. **Stripped before embedding**, debug and release
  alike, by every toolchain: `crates/gamelink/build.rs` and `src-tauri/build.rs`
  for Rust (via `shared/strip_annotations.rs`), a vite plugin for TS, a
  pre-build `Exec` for C# (the last two via `scripts/strip-json-comments.mjs`).
- **`__foo`** — data, and it survives. `artifact-sets.json` carries `__type` on
  42 set skill bonuses; a blanket underscore rule would delete them.

So write those notes for the next maintainer, not for the binary — and even
there, state the game's behaviour, never an account's data
(`CLAUDE.md`, "No account data in the sources").

Every JSON compiled into a shipped artifact is listed in
**`shared/embedded-manifests.json`** — add one there and the toolchains pick it
up. `npm run check:manifests` fails the build if shipping Rust code
`include_str!`s a manifest directly instead of from `OUT_DIR`, or if the vite
plugin is unwired; the release build additionally greps the finished binaries
for annotation keys ("Ship check").

### The guard

`scripts/check-ssot.mjs` (also `npm run check:ssot`, and it gates `npm run build`)
scans C#/Rust/TS for hardcoded game constants — dotted game type paths, `l10n:`
keys, and reflection field-literals (`Read(x, "Foo")`). It fails the build if it
finds one. Run it after touching any source that talks to the game.

Genuine exceptions must be **visible**, never silent:
- one line: `// ssot-allow: <reason>` (e.g. a walker-bootstrap root type).
- a whole legacy file: `// ssot-allow-file: <reason>` (tracked debt; the guard still prints it).

If you're about to write a game string literal in code: stop, add it to
`game-surface.json`, and read it from there instead.

### Game names: the game's words in the game's language

Every name the game owns — champions, skills and their texts, effects, gear
sets and their texts, relics, blessings, masteries, factions, places,
difficulties, stats and the few catalog entries that are game words — is
shown in the language of the GAME CLIENT, because that is what the player
reads in the game. The app's own language (the catalogs below) never
changes them. The embedded corpora are English and are only the fallback.

- **The store** is `game-names.json` in the app data folder
  (`src-tauri/src/game_names.rs`, one loader, versioned): one entry per
  client culture (`de-DE`, `fr-FR`, …), so switching the game back is
  instant. The active entry is installed into `gamelink::names`, which every
  Rust surface asks first (`hero_search`, `hero_kit`, `skill_texts`,
  `faction_labels`, the roster, the battle board's effect labels); the UI
  gets its keyed texts through `src/gameNames.ts`.
- **When it reads**: once per game session the bridge's `/localize-many`
  (no keys) answers the culture. A culture with no entry, or one read under
  another game version or for another set of keys (an app update that reads
  more), is read whole, out of a fight, in small batches;
  Settings › **Read names again** and the `settings.gameNames` agent tool
  read at once. The battle board's own name caches are dropped on every
  change and whenever the game goes away.
- **What it reads** is declared in `game-surface.json` `gameNames`: key
  templates per family (`{id}` the record id), the stat keys, `labels` (an
  English label the SSOT carries, by its dotted path) and `catalogWords` (a
  catalog entry that is a game word). Nothing in it is language-specific; a
  new language needs no change. A corpus that carries its records' own keys
  is read by them too: the stage corpus's `nameKey` per area and region, and
  the resource corpus's `nameKey` per resource (the client's
  `ResourceTypeIdExtensions.ItemNames`, SSOT `resourceIds.nameKeysMember`,
  recorded by `scripts/dump-resource-icons.mjs`). A changed set of keys
  changes the stored language's keys mark, so the next game session reads it
  again.
- **A name the client does not have is the app's word.** Some places have
  no text in the client at all: the World Boss's `area/name` and
  `region/name` are its raw id, the four Grim Forest zones are all named
  "Grim Forest". Their names are catalog entries, keyed in SSOT
  `areas.appLabels`, and follow the APP's language, like every other app
  word; the difficulty beside them stays the game's word in the game's
  language. A client text, once found, goes into `areaLabels`/`regionLabels`
  with its key in `gameNames.labels`, which win over `appLabels`, and the
  catalog row goes. A unit the client names only with a placeholder
  (`Hero {id} name`, the Faction Wars boss-wave adds) or with English in
  every language (the client's own gap) is shown as the client has it.
- **The corpora stay English**: the dump scripts refuse a client that does
  not show English (`requireEnglishClient`, `scripts/bridge-port.mjs`).
- **A game text is read in either language**: the effect and stat
  vocabularies that mark up a game text (`gameTextMarks`) and find an effect
  named in brackets hold the game's names and the English ones. Plan text
  keeps its English identifiers: a stored plan never changes with a language.

## SSOT #2: cross-language constants are generated, never typed twice

`game-surface.json` covers constants the GAME owns. A second kind is ours: a
value both the Rust backend and the TypeScript UI must spell identically.
**Tauri event names** are the case that bites — rename a command and the build
breaks, but rename an event and nothing does. The emitter fires into the void,
the listener waits forever, and a screen just quietly stops updating.

So they live once in **`shared/app-events.json`** and
`scripts/gen-app-events.mjs` emits both sides from it:

- `src/appEvents.ts` — re-exported from `src/api.ts`, so call sites keep one import.
- `src-tauri/src/app_events.rs` — `mod app_events;`, imported where each event is emitted.

Both generated files carry a DO-NOT-EDIT banner and are **committed**, so a
checkout builds without a codegen step. The doc comment lives in the spec's
`_doc` and is emitted into both languages — one explanation, not two that drift.

`npm run gen:events` rewrites them; `npm run check:events` (gates
`npm run build`) fails if they are stale **or** if any source file spells an
event name as a literal instead of importing the constant.

Adding an event = one entry in `shared/app-events.json`, then `npm run gen:events`.

**Plain values** (the shipped port defaults) follow the same rule through
**`shared/app-consts.json`**: the same script emits `src/appConsts.ts`
(re-exported from `src/api.ts`), `crates/appconfig/src/app_consts.rs` and
`gamebridge/src/AppConsts.g.cs`; `scripts/bridge-port.{mjs,ps1}` read the JSON
at run time. Every `*_WINDOW` const also lands in the `windows` line of
`src-tauri/capabilities/default.json` (the rest of that file is hand-edited),
so a new window gets its permissions by being declared. A number that Rust and TS must agree on is never typed in both.

## SSOT #3: user-visible text comes from a catalog, and one file says how it is worded

Every word a user reads lives in `src/i18n/catalogs/`, never in a component.
**English (`en-US.ts`) defines the KEYS** — it is the type every other catalog
is checked against. A translation is a *partial* merged over English, so a key
nobody has translated yet renders in English rather than as a hole or a raw
key name; a half-done language still ships.

- **React** reads `const t = useT()` and calls `t("area.thing")`.
- **A helper outside the tree** takes `t: TranslateFn` as a parameter — it
  cannot call a hook, and a `string` parameter would lose key checking.
  `selectionMenuItems` in `components.tsx` is the pattern.
- **Module-level tables** (the `NAV` list) hold catalog KEYS typed `I18nKey`,
  translated where they render — a page is still named once.
- **Never splice a sentence from fragments, never do word surgery on a
  finished one** (`.toLowerCase()`, `.replace(/s$/, "")` — English-only rules
  written as code), and **never branch on user-facing text**:
  `exportNote.startsWith("Saved")` once chose a note's colour, and the first
  German build would have painted every success red. Branch on a stable kind
  or flag.
- **The BACKEND returns keys, never sentences.** A backend that returns
  finished English has already chosen the language, so it returns a key plus
  values (`appconfig::UiMsg`) rendered with `uiMsg(t, msg)`. Add one to
  `shared/app-messages.json`, run `npm run gen:messages`, add the catalog
  entry; `npm run check:messages` gates it. A machine reason (an io error, a
  refusal) rides INSIDE a message as a value and stays untranslated — it is
  evidence, not prose. A Rust test asserts the message KEY, never its English.
- Names are not text: the app's own name (`APP_NAME`), product names and the
  game's own strings (SSOT #1) are never translated.

**How the words are chosen is `docs/wording.md` — the ONE rule file.** The
reader it is written for, the glossary (one word per concept, with the words
that must never appear instead), the banned marketing and software
vocabulary, the length limits, what stays upper-case, what a hover may say
and when a string is deleted instead. Nothing else states a wording rule; a
comment that disagrees with that file is wrong, and a rule that is not in it
does not exist. `npm run check:wording` (gates `build:app`) parses the
file's tables and fails on a violation in the catalog or in
`userDocs/README.md`; `scripts/wording-hook.mjs` (PostToolUse) runs it the
moment the catalog, `docs/user-guide.md` or the rule file is edited. An exception is
visible, never silent: `// wording-allow: <reason>` above the key.

The user docs follow the same file. The English guide, `userDocs/README.md`,
is GENERATED (`npm run gen:guide`, gated by `check:guide`): the handwritten
chapters of `docs/user-guide.md`, and for each page its in-app manual
(`src/manuals/`, catalog keys under `manual.`). A finding in a page chapter is
fixed in the catalog, then the guide is generated again. They are localized by FILE
(`userDocs/README.<lang>.md`; the About dialog picks the closest match and the
installer ships each one), a control's name is written in bold exactly as the
catalog spells it and bold is used for nothing else, and they name no file of
this repository.

**Measure with the `empty` language, not with the check.** `check-i18n.mjs`
is the build GATE: it fails on a translation key English does not have and
on any hardcoded string it finds. It matches two shapes only, so its residue is mostly false
positives. The honest measure is the dev-only `empty` catalog, which renders
every catalog string blank: anything still legible never went through `t()`.
It needs a DEV server — a release build refuses `empty` on purpose.

# Wording — the one rule file for everything a user reads

Every word a user reads — the English catalog (`src/i18n/catalogs/en-US.ts`),
the user docs (`userDocs/README.md` and its translations) and the release
notes (`userDocs/HISTORY.md`, written by the release-notes prompts in
`docs/`) — follows this file. Nothing else states a wording rule; when a rule
here and a comment somewhere else disagree, this file wins and the comment
is wrong.

`npm run check:wording` (`scripts/check-wording.mjs`) reads THIS file — the
tables below are its input — and fails the build when the catalog or the
English docs break a rule marked **checked**. A rule marked **reviewed** has
no machine check; a reviewer holds it. A PostToolUse hook runs the same
check the moment the catalog, `docs/user-guide.md` or this file is edited.

## The reader

A sixteen-year-old who plays Raid: Shadow Legends. Every string reads for
that person: everyday words, short sentences, contractions welcome. Game
lingo is fine (eHP, DEF, crit, proc, theorycraft, A1). Words a player never
meets outside software are not.

English may not be the reader's first language. No
idioms, and no phrasal verbs whose meaning is not the sum of their words:
"sit out", "go on", "kick in" become "wait", "continue", "start".

Plain and straight beats short. A string that
explains a rule says what the app does, in order, in whole sentences, so
the reader can predict what happens next. Fragments that only remind
someone who already knows ("Secret rooms, the boss, its farm") explain
nothing and fail this rule, however short they are.

## Rules

1. **One word per concept** — the glossary below. A concept has one name,
   and that name means nothing else. The **Never** column lists the words
   that must not appear instead. *Checked.*
2. **Names we do not own are spelled as their owner spells them** — the
   game's words (see the list after the glossary), product names, the app's
   own name — and are never translated. A thing that belongs to the game is
   said with "the game's" or "in-game" whenever the app has a thing of the
   same name (in-game lock, in-game tag, the game's champion picker). *Reviewed.*
3. **A control is named once.** Its catalog string is its name. The docs
   write that name in **bold**, exactly as the catalog spells it, and bold
   is used for nothing else — no emphasis, no product names. A change that renames a control renames every bold
   mention of it in the docs in the same change. *Checked:
   every bold phrase in `userDocs/README.md` is a catalog string or the app
   name.*
4. **Short, never cryptic.** The limits table says how short. A hover
   that names a thing is a phrase; a hover that explains a rule is up to
   three whole sentences. A dialog body says what happens and what the way out is; a doc
   paragraph makes one point. A page manual (the "?" beside a page's name,
   catalog keys under `manual.`) is opened to be read, so one string is a
   paragraph: more sentences, and longer ones, within the limits table.
   *Checked.*
5. **Plain.** No marketing — the app never says how good it is. No word a
   player meets only in software. The table of banned words is the list.
   *Checked.*
6. **Sentence case.** Labels, buttons, badges, menu details, messages,
   dialogs and hovers start with a capital and go lowercase from there.
   Only text that continues a sentence starts lowercase: a fragment spliced
   into another string, a gesture legend's action, a unit after a number,
   a filter chip, a value summary ("none"). Its key says so. May start
   lowercase: a key whose name ends in Mid, Chip, Unit or Empty; a key in
   the areas cond, condText, plan.target, gesture, noun, liveDraft.cmp or
   fieldedTeam.preCond. Upper-case words are the abbreviations in the table
   below and nothing else. *Checked: a catalog string whose first word is
   all lowercase fails unless its key is one of these, and upper-case is
   checked against the table.*
7. **A champion is "they".** Never she, her, he or him — the app has no
   gender for a champion. *Checked.*
8. **One key per counted noun, in its plural form** —
   `"{count} {count|one:piece|other:pieces} would move"` reads "1 piece
   would move" and "3 pieces would move". The forms are named by the
   language's plural rule (`Intl.PluralRules`: one, few, many, other), so
   a language with more forms writes them all; `other` stands in for a
   missing one. A form holds words only, no `{placeholder}`; a verb that
   agrees with the count goes into the form too (`{count|one:piece is|other:pieces are}`),
   or takes a form of its own (`{count|one:is|other:are}`). No One/Many key
   pairs. A count that tells the user nothing is dropped. A different fact
   is a different key, not a plural. *Checked for One/Many pairs, and for
   `{count}`, `{n}`, `{total}` or a placeholder named for its noun
   (`{points} points`) before a plural noun without the form.*
9. **Placeholders travel whole.** A sentence is one key with `{placeholders}`
   named for what they hold, so a translator can reorder it. Never a
   sentence spliced from fragments in code, never word surgery on a
   finished string (`.toLowerCase()`, `.replace(/s$/, "")`), never a branch
   on a string's text. *Reviewed.*
10. **Explain nothing a player already knows, and explain everything
    else.** A hover exists where the label cannot say it all: a switch
    named as a verb gets no hover that restates it, a card gets no lead that
    restates its title, a number field's unit is its explanation, and
    nothing explains what every app does (a search box finds, a checkbox
    ticks, Cancel cancels). A hover that explains a rule — what the app
    does, and when — says it in whole sentences, within the limits table:
    which thing, what happens to it, in what order. No math walkthroughs, no worked
    examples, no "On: … / Off: …" pairs that repeat the switch. When a
    reader could wonder what a control does, it gets a hover that explains
    it: a hover that leaves the reader guessing is
    worse than a longer one. A hover that only repeats the label goes.
    A hover is structured text, never one run-on line:
    each point starts its own line (`\n` in the catalog) —
    what it is, then what happens or when, then what to do — and the
    sentences that make one point share a line. A short pair that reads as
    one thought ("A safeguard keeps it. It is among the best of its kind.")
    stays one line.
    One exception: a menu row whose result
    works by rules the row cannot show (a skill priority's **Add IF** and **Add IN …
    IF**) carries a hover card of those rules, one short sentence pair each.
    *Checked for length (keys ending in Tip,
    Hint, Lead, Note, Detail or Point…); reviewed for redundancy.*
11. **The docs name no file of this repository.** They ship with the app.
    *Checked.*
12. **The app is described in its own terms.** No framing against other
    tools ("like X, but…"); naming a partner it works with (RSL Helper, the
    Sellfile Creator) is fine. *Reviewed.*
13. **Identifiers use the glossary word** (`FightPlace`, `NamedEnemy`,
    `FieldedTeam`), so a reader fixing one thing never searches for two
    names. A word the glossary retired never comes back into code. *Checked
    for the dead words listed at the end; reviewed otherwise.*
14. **Two clauses at most per sentence.** A sentence may join two clauses
    with if, when, then, because, until, so or but:
    "When the climb stops, the keys farm the boss." "The keys wait, then
    they farm the boss." A comma otherwise separates the items of a list
    ("Ring, Amulet and Banner") and nothing else. Never three clauses. A dash joins a state to
    its action or a label to its value ("Paused — click to resume",
    "{slot} — allowed main stats"), never two clauses. No semicolons. Two
    thoughts are two sentences, or one of them goes. *Checked.*
15. **Say the thing, once.** "Loads the creator at startup so it opens at
    once" says one fact twice. "Keeps the settings, not the results" explains
    what does not happen. Say what happens and stop. A reason is added only
    when the reader would not have it; a "not Y" only when X would be read
    as Y. Words that add nothing go: "at once", "right away", "here" when
    the place is plain. *Checked for the joining words; reviewed otherwise.*
16. **Start with the thing.** A text that explains a rule starts with the
    thing the reader knows ("Silver keys …"), then says what happens to it,
    in order. A list of nouns without a verb ("Secret rooms, the boss, its
    farm") explains nothing. *Reviewed.*
17. **You, the app, the game.** The reader is "you", the app is "the app",
    the game is "the game". Every sentence says who acts: "The app plays …",
    "You pick …". A thing may act when that is what it does in the app: an
    entry keeps pieces, a skill priority fires, a step plays.
    A place or a setting never plays anything: never "a boss
    floor plays the team", say "the app uses the team you set for that
    floor". In a page manual a control may be the subject ("{next} picks
    the hardest stage first"). Never "the user". *Checked for "the user"; reviewed
    otherwise.*
18. **Labels.** A label is at most four words and uses the glossary word.
    A button is a verb ("Save", "Play"). A setting's label names what it
    decides ("Battle mode"), never a question or a sentence. *Reviewed.*
19. **Manuals explain, hovers remind.** The page manual explains the whole
    rule, with an example where it helps. It is the user guide's chapter too,
    where no picture stands beside it, so each sentence makes sense alone. The hover says the one thing
    needed at the control. The two never contradict each other, and both
    use the glossary words. *Reviewed.*
20. **Read it aloud.** If a native speaker would not say it that way, it is
    rewritten, even when every rule passes. The
    rules make a text checkable; they do not make it natural. *Reviewed.*
21. **A control's name looks like one.** A text that names another control
    spells it exactly as the control shows it and marks it, so the reader
    sees it is a control (the page manuals already do; hovers follow).
    Words that only resemble a control's name are rephrased so they cannot
    be taken for one. How it is marked: a page manual and the user guide
    set it in bold; a hover, a label or a message puts it in curly quotes
    (“Learn from”). A NAME (a champion, a skill, a team, a boss, an enemy or
    one of the user's own saved things) is the other mark and never takes
    quotes: its name style (`markName`) replaces them. A hover never TYPES the name: it
    writes `“{slot}”` and the code fills the slot from that control's own
    catalog label, so a rename reaches the hover; the hover plate draws a
    quoted name in the app's blue. A message the backend sends names a
    control the same way: its spec in `shared/app-messages.json` lists the
    slot under `labels`, and the app fills it. *Checked: curly quotes that
    hold anything but one placeholder, in every catalog string but a page
    manual's. A hover key (see rule 10) gets the hover length limits too;
    an explanation key (ending in Off, Unavailable, Help or Reason) that
    says why a control is dead or helps with a line is held to neither
    those nor the sentence limit. Quoted text a component draws by hand must pass through
    `hoverMarks`, so the blue shows (`check:ui`). Checked for unmarked
    names in the same strings: a control's label written as plain words.
    In the user guide a label that holds a quoted slot is bolded with the
    name filled in (**When you click “Stop”**). A control's label is a catalog
    string the sources hand to a component as its name (`label`, `title`
    or `heading`, a `Button`, `Tab`, `MenuItem` or `ToggleButton` text,
    or the keys a `label` function returns, through the small helpers it
    calls), every key a ternary there can pick, every key of a family a
    template names (`` t(`teamFight.${way}`) ``), and every key a page
    manual sets in bold or lists as named elsewhere, read from the code
    itself so the list cannot drift. The check matches a label as
    whole words in its own capitals, mid-sentence, in every catalog string,
    a page manual's too (there it asks for a bold slot). In a hover, an
    explanation or a manual it also matches a label of two words or more
    at a sentence's start ("Losses in a row ends the farm"). A lowercase
    "pick order" is ordinary prose, a one-word label at a sentence's start
    says nothing, and so does a label, chip or log line that opens with a
    label's words. A page named in plain words ("the Teams page") and a
    string that is the label itself (a manual's heading) never count. A name in capitals joined by a slash ("ATK/DEF") counts
    at a sentence's start too, and the stats it is made of do not mask it.
    A label that holds a skipped word ("Food & brews") still counts. In a
    hover or explanation key, a slot the code fills with a control's label
    must stand in curly quotes.
    The names the game owns, its game words and the table **Not a control
    name** never count. The check fails on every finding; the
    only exception is the check's own allow comment with a reason. Also checked: a quote around a
    name slot (`{name}`, `{team}`, `{preset}` …) is refused. Reviewed for a
    lowercase name.*
22. **Log lines.** A line the app writes while a step runs is whole
    sentences: what happened and where, then what the app does next when
    it does something next ("Lost floor 12. The climb stops here."). *Reviewed.*
23. **Show it with an example**. A rule about
    counts, order or overlap is shown with a case the reader can picture,
    instead of or beside the abstract sentence. "A champion in two roles
    fills one place" leaves the reader guessing. Instead: "Primary and
    Secondary Damage Dealer both list one champion first. The app picks
    them for Primary, then the next one on the list for Secondary." Short
    bookkeeping phrases such as "counts for one", "fills one place" or
    "gets its own" state a result without the case behind it: write the
    case. A hover holds one short example within its limits; the user
    guide and the page manual give the full one. *Reviewed.*
24. **Times read one way**. A time of day or a date
    is the user's own regional format, through `whenLabel` and its
    siblings. Its hover (`WhenTip`) gives the moment in full, the same in
    UTC where that differs, and how long ago. A span reads "4m 9s",
    "2h 5m", "55s" (`spanLabel`). A span that runs on screen keeps its
    width: "04m 09s", "1h 02m 05s" (`clockLabel`). It never reads "4:09",
    which looks like a time of day. An estimate wears "≈", never "about"
    or "~". *Reviewed.*
25. **The docs never explain an ordinary control**.
    A search box, a fold, a scroll bar, Enter and Esc work the way they
    work everywhere, so the user guide and the page manuals do not walk
    through them. They explain what is the app's own: a rule, a count, a
    choice. *Reviewed.*
26. **No text tells the app's own history**. It says
    what the app does now, never since when, nor that something saved
    earlier lacks it. Where a value is missing, say that it is missing. The
    release notes are the one place for what changed. *Checked in part:
    the dead phrases are under "Words that never appear".*
27. **Whole sentences end with a full stop**. A string of two
    or more sentences ends with ".", "?" or "…" — a message the backend
    sends too ("Port 8080 is taken. Pick another one in Settings."). A
    label, a chip or a one-sentence message may end without one. A string
    that ends in a placeholder the code fills with a sentence ("{detail}"),
    or in a colon before a list, is exempt. *Checked.*

28. **A glyph's word is a name.** A glyph in a row or a cell
    (`docs/ui-rules.md`, "A glyph before a word") keeps the catalog key its
    word stood in: the word becomes the glyph's hover and its spoken name, in
    the label voice, from the glossary (rule 1), translated like any other.
    A key whose words still repeat on a row says why it stays text with
    `// glyph-allow: <reason>` on the line above it. A glyph never replaces a
    sentence. *Reviewed; the survey's gate R lists repeats.*

## Limits

In the docs a bold control name counts as one word.

| Limit | Value |
| --- | --- |
| Words per sentence | 16 |
| Words per sentence in the docs | 20 |
| Sentences per catalog string | 3 |
| Words per sentence in a manual | 20 |
| Sentences per manual string | 6 |
| Words per hover | 40 |
| Sentences per hover | 3 |
| Sentences per hover line | 2 |

## Abbreviations that stay upper-case

Anything else written in capitals fails the check.

| Abbreviation | Means |
| --- | --- |
| HP, DEF, ATK, SPD, RES, ACC, C.RATE, C.DMG | the game's stats |
| TM | turn meter |
| DD | damage dealer — the players' own word, a starting Grim Forest role |
| PvP, PvE, DNG | the game's damage kinds |
| A1 | a skill by its kit position |
| IF, THEN, ELSE, CAST, AUTO, BEST, GIVE UP, AND, OR, NOT | the battle plan's keywords (BEST plays the move that leaves the most winnable board; AUTO lets the game's Auto play the turn; GIVE UP gives the battle up); IF is the ONE word for "this must be true" (a block, a skill priority's own line, a goal rule), AND / OR name how a condition's lines bind, NOT negates a group of them |
| END | the end of a round, in a battle video |
| IN | a skill priority's own condition for one phase: IN a phase, IF something is true |
| PC, PCs, GB, MB, CPU, GPU, AI, API, URL | everyday computer words |
| MLC, SFC, RSL, VS, LM | product abbreviations (VS Code, LM Studio) |
| RRGGBB | the colour placeholder |
| OK | |
| XP | the game's experience points, as in XP Boost |
| DL, FW, DT, CC, GF, LA, IT, CA, TTA | a routine step's place in up to three letters, on its chip in the Today card |
| W, L, G, PCT, STRK, L10, W-L, KO | a record book's columns and results, printed the way American sports keep records |

## Words that never appear

Marketing, and vocabulary a player meets only in software.

| Never | Say instead |
| --- | --- |
| powerful, seamless, seamlessly, smart, intelligent, intelligently, effortless, effortlessly, robust, advanced, elegant, blazing, cutting-edge, best-in-class, state-of-the-art, simply, easily, instantly, leverage | nothing — say what it does |
| codec, cache, cached, thread, threads, async, mutex, invalidate, invalidated, invalidation, race condition, socket, endpoint, runtime, backend, frontend, engine, solver, algorithm, heuristic, database, schema, native, localhost, webview, parse, parsed, legacy, corpus, JSON, MCP, UI, ID, VRAM | the plain thing: "the file", "the game's own total", "video memory" |
| bridge, plugin, inject, injected, injection, doorstop | game connection ("Doorstop" survives only as the dev-only start choice) |
| capture, captured, captures, capturing | "stats", "recorded" |
| store, stored, stores, storing, persist, persisted | save, saved |
| snapshot, snapshots | backup, or "saved gear" |
| online, offline | connected, not connected |
| launch, launches, launched | start (the launcher itself keeps its name) |
| she, her, hers, herself, he, him, his, himself | they, them, their |
| what-if, hypothetical, simulate, simulated, simulation | theorycraft |
| predict, predicts, predicted, prediction, predictions, forecast, forecasts | pre-played — the game itself plays the turns ahead, so what it shows holds unless a different move is made |
| play ahead, plays ahead, played ahead, playing ahead | pre-play, pre-played: one word, whether the copy plays a number of turns or the whole battle |
| assistant, bot | model (in the chat), agent (a tool driving the app) |
| tooltip, hint, hints, tip, tips | hover |
| popup, modal, prompt | dialog |
| toggle, toggles, toggled, enable, enabled, disable, disabled, activate, activated, uncheck, switch on, switch off, switched on, switched off | tick / untick a box; turn on / turn off a switch |
| choose, chose, chosen, choice | pick |
| fold, folds, folded, unfold, unfolds | expand, collapse |
| display, displayed | show, shown |
| discard, discards, discarded, erase, purge, wipe | delete |
| refresh, reload, reading from game, read from the game, reads from the game | sync |
| task, tasks, chore, chores, job, jobs, batch, execution | entry (in the queue), run, play |
| /\b(the\|a\|an\|its\|their\|this\|that\|running\|full\|optimizer) search\b(?!\s+box)/, /\bsearch (is\|was\|stops\|stopped\|ends\|ended\|never)\b/ | run ("search" stays a verb; "the search box" is the text field) |
| park, parked, parks, parking | pause, paused |
| gets its own, get its own, gets their own, get their own | say what happens: "the app picks someone else for the other" |
| abort, halt, cancelled, canceled | stop, stopped ("Cancel" stays a dialog's way out) |
| /\bpress(es\|ed\|ing)?\b(?!\s+(Enter\|Esc\|Escape\|Space\|Ctrl\|Shift\|Tab\|Delete\|Alt\|F\d\b\|a key\|the key))/ | click (press is for a key) |
| tap, taps | click |
| option, options, preferences, configuration, setup, setups | settings; alternative (on the Sets tab) |
| /\bdrafts?\b(?!\s+calls?\b)/, ad-hoc, ad hoc, scratch | unnamed team ("draft call" is a Live Arena team\'s IF … THEN pick, ban or lead) |
| lineup, lineups, squad, party, crew | team |
| team-mate, team-mates | member |
| fallen | dead (a unit with no HP left) |
| shred, shreds, shredded | lower: "DEF lowered by Cruelty" |
| /\b(it\|they\|rule\|filter\|hover\|button\|line\|list\|row\|wheel\|plan\|bar\|team\|menu) names\b/, /\bnames (the\|a\|an\|who\|what\|them\|its\|their\|up to\|every\|other\|that)\b/, /\bname (a\|the) team-mates?\b/ | shows, lists, matches, means — "names" as a verb reads unnatural; "named" for a thing with a name stays |
| bench | reserves (the champions a team brings beyond the ones it fights with) |
| section, sections, folder (for teams), category, categories | group (a folder on disk stays a folder) |
| stamp, stamped, marker, markers, label, labels, flagged | tag; mark (a glyph in a row's status track) |
| sell locked, upgrade locked, veto | never sell, never upgrade |
| /\b(the\|its\|an\|your\|my\|this\|that) aim\b/, battle rules, fight rules, the rules | goal |
| quit, quits, abandon, abandons, surrender, end the battle, ends the battle | give up |
| decision board, decision tree, strategy, script | battle plan |
| replay, replays, recording, recordings, log, logs | recorded battle; "what happened" |
| opponent, opponents, foe, foes | enemy |
| hero, heroes, character, characters, toon, toons | champion |
| item, items, equipment, loadout, loadouts | gear, piece |
| spare, unworn | unequipped |
| your vault, whole vault, no vault, vault read, vault space, the vault holds, vault holds | your gear ("vault" is the game's champion storage) |
| Pick a stage, pick a stage, Use this stage, use this stage | pick a place, use this place |
| location, locations, /(?<!\bbattle )\bmodes?\b/ | place; kind of place ("battle mode" is a step's setting) |
| type, types, class, classes | role (a champion's), kind (anything else) |
| favorite, favorites, favourite, favourites | starred |
| try-fit, try fit, try fitting, rack, hang | try on (the game's own screen is the Fitting Room) |
| stage for sale, staged, staging, unstage, unstaged | tick for sale, untick |
| /\bappl(y\|ies\|ied\|ying)\b(?!\s+selection\|\s*$)/ | equip (gear), drive (a plan) — a bare "Apply" stays a dialog's confirm |
| in sync, synced folder | as saved (a member's gear); shared folder |
| reservation, reservations, /\bthe reserve\b(?!\s+(vault\|top))/ | held pieces, what the entry holds ("the Reserve Vault" is the game's) |
| skipped (for a queue entry), pinned (for a run) | set aside; locked |
| reserving, reserve entry, reserves gear, reserved gear, free entry, free entries, free run, runs free, run free, run this free, free team, free single, free champion, loose entry, calculator | Solo, gear group, "keeps its gear" (Optimizer rework: "reserving" and "free" leave every user-facing text for queue entries) |
| frozen | locked |
| side nav, nav, rail | sidebar |
| Champions screen, Gear screen, Teams screen, Optimizer screen, Battle screen, Home screen, Settings screen | the … page ("screen" is for the game's own screens) |
| result row, result rows | build row |
| my data, your data, the data, profile, profiles | your work |
| A run is playing, run is playing, ends the run | a team is playing; stops playing |
| dashboard, overview, start page | Home |
| pop-up, popover | menu |
| situation | scenario |
| Fight archive, fight archive | Archive |
| /(?<!\bto \|\bcan \|\bwill \|\bmust \|\bnever \|\bthey \|\byou \|\bwe )\bfight\b(?!\s+(here\|it\|them\|once\|again\|nowhere\|where\|at\|in\|on\|with\|for\|there\|back\|through))/, /(?<!\bteam \|\bit \|\bteam's \|\bchampion \|\bthey \|\bwho \|\bthat \|\bwhere it \|\bwhere the team )\bfights\b/ | battle ("fight" stays a verb: fight here, the team fights nowhere) |
| older build, earlier build, older version of the app, /from before/, /before (this\|the) \w+ existed/, /before the app (kept\|recorded\|saved\|had\|could)/ | nothing — say what the app does now |
| Clear all history, purge history | Clear history |
| /(?<!(?:^\|[.?!]\s+)(?:If\|When\|Without\|After\|Before\|Once\|Until\|With\|While\|For\|On\|In)\b[^.,?!]*), (and\|or\|which\|though\|since\|while\|unless\|where\|as\|yet\|nor\|whether\|who\|whose\|after\|before\|once\|just\|either\|plus\|it\|they\|you\|nothing\|nobody\|everyone)\b/ | a second sentence — a comma lists things, closes an opening phrase ("Without one, it uses …") or joins a second clause with if, when, then, because, until, so or but |
| /[—–] (it\|its\|they\|their\|you\|your\|the\|a\|an\|this\|that\|these\|those\|nothing\|nobody\|everyone\|each\|every\|one\|so\|and\|but\|or\|which\|then\|there)\b/, /;/ | a second sentence — a dash joins a state to its action or a label to its value |
| /\bso that\b/, which means, meaning, in other words, this way, that way | a full stop — the effect was already said |
| the user, the user's | you, your |
| eaten, sacrificed, sacrifice, fodder | used up (a champion or chicken a rank-up takes); food |
| /, not\b/, /[—–] not\b/, rather than, /\bnot (a\|an\|the\|what\|how\|where\|which\|just\|only)\b[^.]*\bbut\b/ | nothing — say what happens, not what does not |

## Glossary

One word per concept. **Say** is the word; **For** is what it means; a
language column (**de-DE**) is the word that language uses for it, and
`npm run check:i18n` holds that catalog to it ("Translations" below).

| Say | For | de-DE |
| --- | --- | --- |
| champion | one member of your roster | Champion |
| copy | a champion's duplicate: the roster can hold two copies of one champion (also the Copy command, and the battle copy pre-play plays on) | Exemplar (Kopieren, Kopie) |
| copy number | which of several copies of one champion one is, in Roman numerals after the name (Kael II) | Exemplar-Nummer |
| roster | every champion on the account | Championliste |
| unit | anyone on the battle board — a champion or an enemy — when the sentence covers both sides; nowhere else | Einheit |
| role | which of the game's four kinds a champion is: Attack, Defense, HP or Support | Rolle |
| kind | which sort of enemy, place or battle something is | Art |
| gear | all the pieces together | Ausrüstung |
| piece | one item of gear | Teil |
| artifacts, accessories | the game's two families of gear: the six armor slots; ring, amulet and banner | Artefakte, Schmuckstücke |
| unequipped | a piece nobody wears | nicht ausgerüstet |
| build | a full set of pieces for one champion: what a run proposes, or what they wear | Build |
| result | what one run produced: its builds and their scores | Ergebnis |
| enemy | who a build is scored against, and the other side of a battle | Gegner |
| target | what a skill is aimed at, and nothing else | Ziel |
| named enemy | an enemy the user can pick by name: a kind stated as numbers ("Squishy"), or a starred place | benannter Gegner |
| place | where a battle happens: a stage, a boss tier, an arena. A team has one place; the Optimizer's Enemy card shows and edits that same place | Ort |
| stage, floor, round, difficulty, rotation, node | the game's own words for one rung of a place | Stufe, Ebene, Runde, Schwierigkeit, Rotation, Knoten |
| battle | one combat — the noun. "Fight" is only ever a verb | Kampf |
| recorded battle | a battle the app wrote down turn by turn | aufgezeichneter Kampf |
| archive | every recorded battle the app keeps | Archiv |
| turn | one unit's go in a battle: who acts and what they cast. The Turns card lists them. "Battle turn" is the game's counter of them | Zug |
| play | (verb) run a team through its battles: open its place, field it, start, drive by its plan. What is going on is "playing"; there is no noun | spielen |
| drive | (verb) make the game cast by the battle plan, turn by turn | steuern |
| times | how many battles one Play runs | Anzahl |
| run | one Optimizer search for one champion; the actor is "the Optimizer" | Lauf |
| farm run, routine run | one go of a farm or a routine from its start to its stop; the Farm page's **Runs** tab lists them. Always with farm or routine in front where the page is not plain | Farm-Lauf, Routine-Lauf |
| queue | the Optimizer's run queue, worked top to bottom | Warteschlange |
| entry | one row of the queue: a champion or a team | Eintrag |
| routine | battles in a queue: steps played one after another, saved under a name | Routine |
| step | one row of a routine: a team at its place, a number of times, or a Classic or Tag Team Arena that picks its own enemies (was "leg") | Schritt |
| battle mode | how a team plays a battle. The options are nouns: Quick battle, Auto battle, Best move, Battle plan, Background. Pre-play is not one: it is a setting beside it, Off · On · Find better skill casts A Play button stays a verb with its own string | Kampfmodus |
| background | the battle mode where the game plays the battles itself (Multi-Battle; in the Doom Tower its Auto-climb) and shows none of them; the app sees only the results. The option is **Background** everywhere. Nothing else is "background" | Hintergrund |
| retries | how many more tries a step makes after a lost battle before it gives up on that battle | Wiederholungen |
| match | a Tag Team Arena match: three battles against one enemy, and two wins take it | Match |
| avoided | an arena enemy a step stops picking because you lost to them; it is forgotten after a set number of days | gemieden |
| game day, today | the game's day, from 00:00 UTC; "today" is since then, not since your midnight | Spieltag, heute |
| used at | a team used at a place plays there whenever a step reaches that place; the team's setting is **Used at** | eingesetzt bei |
| team picker | the game's screen before a battle where champions go on the team; the app's own dialog stays the champion picker | Teamauswahl |
| position | a champion's spot on a team; the first one is the leader's | Position |
| leader | the champion in the first position; their aura counts for the whole team. In Live Arena, "lead" is picking who that is | Anführer |
| ban | Live Arena only: the game's ban of an enemy champion | bannen |
| draft, draft call | Live Arena's picking stage, where both sides pick, ban and choose a leader; a draft call is an IF … THEN pick, ban or lead | Draft, Draft-Regel |
| portrait | a champion's small picture in a row | Porträt |
| Solo | the queue's one group whose entries use all your gear and keep nothing, whatever anything else keeps. Always shown, never numbered. It is the queue's own word and has nothing to do with the Teams page's "Ungrouped" | Solo |
| Gear group | a group of the queue where no piece is shared and the entry on top picks first. While there is one it is named "Gear group"; from the second on, by place: "Group 1", "Group 2". Each group uses all your gear, whatever the other groups take. Not the Teams page's "group" (a heading teams are filed under) | Ausrüstungsgruppe |
| Flatten, flat | a gear group's one numbered order across its teams, each champion once at her highest place; pressing it again is "Back to team by team". Gear groups only: Solo has none | Zusammenführen, zusammengeführt |
| keep, kept | what an entry in a gear group keeps back once it has run: the pieces of its kept builds (was "hold") | behalten |
| set aside | an entry that is unticked: it sits out the next run and keeps what it holds | zurückgestellt |
| built above | a champion in an entry of a gear group whose build an earlier entry of the same group makes: they keep that build and sit this entry's run out | weiter oben gebaut |
| pause, resume | the running run, or every read of the game | anhalten, fortsetzen |
| stop, finish | end a run: Stop drops it, Finish keeps the best build so far | stoppen, abschließen |
| settings | the values you set — on a panel, on a card, or on the Settings page | Einstellungen |
| config | a champion's whole optimizer settings, saved under a name | Konfiguration |
| preset | one panel's settings, saved under a name | Vorlage |
| alternative | another set of set rules in the same run; every alternative runs and the results rank together | Alternative |
| panel | one Optimizer tab's whole content: Stats, Scenario, Sets, Slots & Glyphs | Bereich |
| card | a boxed group of controls on a page: the Enemy card, the Gear pool card, the Run card | Karte |
| tab | | Reiter |
| page | one entry of the sidebar | Seite |
| sidebar | the list of pages on the left | Seitenleiste |
| dialog | a window that asks something and waits | Dialog |
| menu | a list that opens from a control | Menü |
| hover | the text that appears when the pointer rests on a control | Hinweis |
| click | any mouse action on screen: click, double-click, right-click, Ctrl-click | klicken |
| press | a key on the keyboard | drücken |
| tick, untick | a checkbox | Haken setzen, Haken entfernen |
| turn on, turn off | a switch | einschalten, ausschalten |
| pick | choose one thing from a list or a menu | wählen |
| select | mark rows in a table for one action on all of them | auswählen |
| go there | bring the GAME to a place and field the champions there — the one gesture that reaches out of the app, so it is never used for anything that only changes what is on screen | dorthin wechseln |
| expand, collapse | open or close a group of rows | ausklappen, einklappen |
| show, hide | | anzeigen, ausblenden |
| save | keep something under a name, or keep what is on screen | speichern |
| record | (verb) the app writes a battle down as it happens | aufzeichnen |
| delete | a saved thing is gone for good; it asks first | löschen |
| remove | take one thing out of a list, a team or the queue; the thing itself survives | entfernen |
| clear | empty a whole list, or every value on a card | leeren |
| reset | put settings back to their defaults | zurücksetzen |
| forget | take a synced account off this PC | vergessen |
| import, export | read a thing from a file; write it to one | importieren, exportieren |
| restore | put your work back from a backup | wiederherstellen |
| team | champions, their place, their battle plan, their goal and the gear they wear | Team |
| member | a champion in a team | Mitglied |
| group | a heading teams are filed under; teams under none are "Ungrouped" | Gruppe |
| unnamed team | a team the Optimizer stored to run without a name; naming it keeps it | unbenanntes Team |
| locked | an everyday word: a thing that cannot change, or cannot be entered yet. Always names the thing (a locked team, a locked run, a locked floor). A locked team's champions, gear, plan and settings cannot change, but it can still play, equip and queue; a locked run stays past the history limit. The padlock is drawn for a team and a run only, and, while a rerun press is pointed at, on a queue row whose build stays | gesperrt |
| in-game lock, in-game tag | the game's own padlock and markers — never bare "lock" or "tag" | Sperre im Spiel, Markierung im Spiel |
| tag | the app's own mark on a champion or a piece | Markierung |
| auto-tag | the tag a finished run puts on its best builds' pieces | Auto-Markierung |
| never sell, never upgrade | the tags that keep the app from selling or upgrading a piece | nie verkaufen, nie verbessern |
| saved gear | what a team remembers each member wearing | gespeicherte Ausrüstung |
| drifted, as saved, pieces gone | a member's gear state: not wearing the saved gear; wearing exactly it; a saved piece left the account | abgewichen, wie gespeichert, Teile fehlen |
| equip | put a build or saved gear on a champion in the game | ausrüsten |
| try on | put a build in the game's Fitting Room without equipping it | anprobieren |
| tick for sale | tick pieces in the game's sell screen; selling stays the game's own button | zum Verkauf anhaken |
| Mirror | the Gear page switch that makes the game's sell screen and the page follow each other's pick | Spiegeln |
| upgrade | level pieces up in the game; it spends silver | verbessern |
| sync | read the account from the game | abgleichen |
| game connection | the app's link to the running game | Spielverbindung |
| connected, not connected | the connection's state | verbunden, nicht verbunden |
| start, attach | the two ways to reach the game: start it, or attach to one already running | starten, verbinden |
| account | the game account the app reads | Konto |
| your work | what you made in the app: teams, configs, presets, tags, settings, history and recorded battles | deine Arbeit |
| backup | a copy of your work in the backup folder | Sicherung |
| backup folder | where your work is kept; a shared folder (OneDrive, Dropbox, a network share) reaches another PC | Sicherungsordner |
| history | the Optimizer's past runs | Verlauf |
| battle plan | which champion casts what, and when; a tree of skill priorities. Its card is **Skill priorities**. Plain "plan" only where the team is already named | Kampfplan |
| by plan | the team casts what its battle plan says, turn by turn, instead of Auto battle | nach Plan |
| condition | a group of condition lines that is true or false right now; a skill priority with one fires only while it is true | Bedingung |
| condition line | one test inside a condition, like "Boss HP below 30%". A row of a battle plan is a skill priority, never a line | Bedingungszeile |
| fire | a skill priority fires when its condition is true and its skill is ready; the champion then casts it | greifen |
| phase | a stretch of a battle that an IN line names with a condition, like round 1 or the Chimera's second form; the app's word, not the game's | Phase |
| dead | a unit with no HP left, until it is revived. Never "fallen" | tot |
| form | one of the Chimera's shapes, and a champion's alt form | Form |
| skill cast | one skill used on one target. Each turn the app picks one for the champion whose turn it is | Fähigkeitseinsatz |
| best skill | the skill cast that leaves the battle easiest to win, after the app plays the next turns ahead (the plan's BEST) | beste Fähigkeit |
| Best move | the battle mode, and the Battle page's button, where the app plays the best skill every turn of yours, no battle plan needed; always with a capital B, never "BEST" outside the battle plan's own keyword | Bester Zug |
| battle state | everything in a battle at one moment: every champion's and enemy's HP, turn meter, buffs, debuffs and cooldowns | Kampfzustand |
| pre-play, pre-played | the app plays a battle on in a copy, through the game's own battle logic; nothing is played for real. On the Battle page it is the coming turns, as many as picked. As a battle mode it is the whole battle before it starts, and a battle that would miss the goal restarts at once (one word for both; "preview" and a separate verb for the coming turns were tried and dropped) | Vorausspielen, vorausspielen |
| preview | only **Preview the live battle**: the battle plan shown on the running battle. Never the pre-played turns | Vorschau |
| skill priority | one row of a battle plan: an IF, CAST, A1, BEST, AUTO or GIVE UP skill priority. Each turn the first one that can fire does. Never "step" | Fähigkeitspriorität |
| CAST skill priority | the skill priority that has one champion cast one skill. Never "a cast" | CAST-Fähigkeitspriorität |
| skill | a champion's ability, A1 to A4. What a CAST skill priority casts, and what has a cooldown | Fähigkeit |
| cast | (verb) use a skill in a battle. "A cast" is one use of a skill in a battle, never a skill priority | einsetzen |
| named condition | a group of condition lines given a name on a team, used anywhere in its plan and goal as one line | benannte Bedingung |
| goal | the team's end rules: when to give up, retry, accept or stop. Named **Battle goal** where it is a title, a tab or a card, so it never reads as the skills' goal beside **Skill priorities**. On a farm it is always "leveling goal" | Ziel |
| leveling goal | on a farm: a champion at a rank and level, or a number of food at a rank. A farm with leveling goals ends when all are met | Levelziel |
| give up | end a battle before it ends — the game's own button. A give-up's result is still answered on the result screen | aufgeben |
| try | one go at a battle, ending on a result screen; a retry starts the next try. Never an upgrade's go | Versuch |
| attempt | one go at upgrading a piece; it costs silver whether it works or not | Verbesserungsversuch |
| retry, accept | the answers a result screen gets: fight the same battle again; the game counts the result and the Play goes on | wiederholen, annehmen |
| stop, don't accept | the third answer: the result stays on screen uncounted, nothing is spent, and the Play ends | stoppen, nicht annehmen |
| otherwise | the answer for a result no result-screen rule matched | sonst |
| scenario | the battle a score assumes: the champion's state, the enemy, the allies | Szenario |
| theorycraft | scoring with gear, glyphs or picks the champion does not have | Theorycraft |
| protect | a Gear pool rule that keeps the gear of champions with a tag, or in a team, out of a run. A PROTECTED buff or debuff is the game's own word for another thing (Names the game owns); the sentence always names the buff or debuff, so the two never meet | schützen |
| exclude | keep a thing out of a run, and always name it: exclude gear, champions, teams or sets. On the Gear pool card it keeps a named champion's gear out | ausschließen |
| reserves | a team's champions beyond the ones it fights with | Reserve |
| pool | the battle plan palette's list of champions to drag into a plan. Anywhere else "pool" is the gear pool, written in full | Pool |
| Optimizer | the page that finds the best gear for a champion; always with a capital O | Optimizer |
| score | the number a run ranks builds by; higher is better | Wertung |
| weight | how much one thing counts toward a score | Gewichtung |
| learned | a value the app worked out from your recorded battles; it is used until you type your own | gelernt |
| eHP | effective HP: how much damage a champion can take before dying, with DEF counted in | eHP |
| win chance | the app's estimate of winning, always written in full; a bare "chance" is the game's skill chance | Siegchance |
| ally | a champion on your side of a battle, other than the one being built | Verbündeter |
| kit | a champion's skills as the game gives them: A1 to A4 plus passives | Kit |
| booked | a skill with all its skill books in it; **Max booked** scores every skill as fully booked | alle Bücher |
| glyphed | a piece with a glyph on at least one stat | mit Glyphe |
| gear set | a set, in a sentence; a bare "Set" only as a column or filter title | Set |
| slot | one of the gear places: Weapon, Helmet, Shield, Gauntlets, Chestplate, Boots, Ring, Amulet, Banner. Never a team position | Slot |
| reworked | a gear filter: a piece whose substats were rerolled | umgearbeitet |
| area | the part of the game a place belongs to, like Arena or Doom Tower; it decides the area bonuses. The exact battle is its place | Gebiet |
| tier | an effect's strength, like a 30% or a 60% DEF down; a boss and a Chimera trial have a difficulty, never a tier | Stärke |
| tokens | arena tokens; the chat counts text, never tokens | Marken |
| refill | an item that gives back arena tokens: a held one you own, a bought one costs gems | Nachfüllung |
| gear pool | the pieces a run may use | Ausrüstungspool |
| candidates | what a run did with each piece of its pool | Kandidaten |
| Rüstmeister | the app's name, always with its ü and never translated; `ruestmeister` only where a path or an id needs plain letters | Rüstmeister |
| creator | the Sellfile Creator, in short | Creator |
| sellfile | the creator's rules file; its verdict on a piece is keep, sell, safeguarded or unmatched | Sellfile |
| safeguard | a sellfile rule that keeps the best pieces of their kind; German takes the creator's own word. A piece it keeps is safeguarded (geschützt) | Schutzregel |
| feed | the gear the app sends the creator | Übergabe |
| chat window | the app's second window with a model that drives the app | Chatfenster |
| model | what answers in the chat window: one on this PC, or an API | Modell |
| agent | an AI tool on this PC that drives the app | Agent |
| farm | a place, a team and stop rules saved on the Farm page; the app plays it until its first stop rule is met. In the Doom Tower, "farm" stays the game's word for playing a boss floor again | Farm |
| farmer | a champion on a farm's team: they play every battle of that farm and are never food | Farmer |
| food | a champion a farm may level and use up in a rank-up; the Food tab says who | Futter |
| energy flask | an Inbox item, or one bought with gems, that gives as much energy as the account's limit | Energieflasche |
| energy pack | an Inbox item with a fixed, big amount of energy | Energiepaket |
| chicken | the game's rank-up material for ★2 to ★5, counted per rank; it takes no roster place | Hühnchen |
| used up | a champion or chicken a rank-up takes; the game cannot undo it | verbraucht |
| stop rule | one rule that ends a farm: battles, energy spent, time, losses in a row, silver, an event milestone, every leveling goal met. The first one met ends the farm | Stoppregel |
| milestone | one step of an event's or a tournament's points, with the game's rewards for it | Meilenstein |
| champion picker | the app's dialog for picking champions; the game's own is "the game's champion picker" | Champion-Auswahl |
| filter, saved filter | | Filter, gespeicherter Filter |

## Names the game owns

Spelled as the game spells them, never translated, never replaced: Raid:
Shadow Legends, Plarium Play, Vault, Reserve Vault, Fitting Room, Inbox,
Great Hall, Doom Tower, Grim Forest, Clan Boss, Demon Lord, Hydra, Chimera,
World Boss, Iron Twins Fortress, Arena, Classic Arena, Tag Team Arena, Live Arena, Siege, Win Streak, Faction Wars, Cursed City, Secret room,
Quick battle, Auto battle, Auto, Easy, Normal, Hard, Super Raid, Auto-climb, Multi-Battle, chaos ore,
Mercy, summon, Mystery Shard, Ancient Shard, Void Shard, Sacred Shard, Primal Shard, Prism Crystals, Cursed Remnants,
glyph, mastery, blessing, relic, gemstone, Starstones, Basalt, soul, Altar of Souls, Soul Collection, awakening, empowerment, ascension, affinity,
faction, rarity, stars, set, main stat, substat, roll, anomalous, silver,
energy, gems, keys, skill books, buff, debuff, protected (a buff or debuff
the other side cannot take off, drawn with a yellow border) and unprotected,
every effect's name, the
stats and their abbreviations, turn meter, round, turn, boss, wave, PvP, PvE,
power. Product names beside the game: Sellfile Creator, RSL Helper, OneDrive,
Dropbox, Claude Code, Cursor, VS Code, Codex, MLC, OpenAI, OpenRouter,
Ollama, LM Studio.

What the game's words mean, for a reader who does not know them yet:

| Game word | Means |
| --- | --- |
| set | gear pieces that give a bonus when a champion wears enough of them |
| stats | a champion's numbers: HP, ATK, DEF, SPD, C.RATE, C.DMG, RES and ACC |
| keys | Doom Tower: gold keys climb new floors, silver keys open secret rooms and farm bosses. Clan Boss keys start a Clan Boss battle |
| silver | the game's money for upgrading gear |
| gems | the game's paid currency |
| gemstone | a stone set in a relic, in a slot of its own shape; it adds an effect. Never "gem": gems are the currency |
| Starstones | what levelling a relic costs |
| Basalt | stands in for one relic of its rank when a relic ranks up |
| energy | what campaign and dungeon battles cost |
| Distorted Energy | what the Grim Forest costs |
| Auto battle | the game picks every skill. "Auto" always means this |
| Quick battle | the result comes at once and the battle is not shown |
| climb | beat the next Doom Tower floor with a gold key |
| boss floor | a Doom Tower floor with a boss, every tenth floor |
| farm | play a beaten boss floor again with silver keys, for its loot |
| secret room | a Doom Tower side room: it opens as you climb, costs a silver key and gives rewards |
| crypt | one faction's stages in Faction Wars |
| zone | one part of the Grim Forest map; "Grim Forest zone" the first time a text names it |
| mastery | one point of a champion's mastery tree, bought with scrolls |
| aura | the leader's bonus to the whole team |
| Mercy | the game's raised chance for a rarity after many summons from one kind of shard without it; the Shard Tracker counts those summons |
| summon | one champion from one shard |
| devoured | a champion swallowed by an enemy skill; they cannot act until it ends |
| Multi-Battle | the game's feature that repeats a battle on its own |
| Super Raid | a Multi-Battle setting: each battle costs double and gives double loot |
| trial | one of the Chimera's in-battle challenges. The Ram, Lion and Viper forms each have 3 ("Trial #1" to "#3"); each goes Easy → Normal → Hard and upgrades in place. The Ultimate form has none |

**Clan Boss** never names one boss: players use it for the Demon Lord, and
the Hydra and the Chimera are clan bosses too. Text that means one says
which.

## Retiring

Words the glossary replaced (user review). They still stand
in the catalog and the docs until the rewrite pass replaces them; then each
moves to the **Never** table above, where the check enforces it. Identifiers
in code keep the old word until they are renamed on purpose.

| Retiring | Say instead |
| --- | --- |
| leg | step |
| how, way (a step's setting) | battle mode |
| move | skill cast |
| board | battle state |
| plays at, placed (a team at a place) | used at |
| field, fielded | pick; the team on the team picker |
| face (a champion's picture) | portrait |
| chip | nothing: say what the row shows ("the row shows 3 retries") |
| series | match |
| budget | retries |
| line (a row of a battle plan) | skill priority |
| rule, alone | say which rule: goal rule, swap rule, result-screen rule |
| ban (outside Live Arena) | exclude, with the thing named |
| chance (the app's estimate) | win chance |
| pool, alone (outside the battle plan palette) | gear pool; reserves |
| set, alone in a sentence | gear set |
| slot (a team position) | position |
| try (an upgrade) | attempt |
| tokens (the chat) | text |
| background (anything but the game's background battles) | say what happens |
| energy (the Grim Forest) | Distorted Energy |
| picker, alone (the game's screen) | team picker |
| chain, trial chain (a Chimera trial) | trial |
| hold, held (a queue entry's pieces) | keep, kept |
| inbox (lowercase) | Inbox, the game's word |
| Play at its place | Go there and play |

## Not a control name

Words that read like a control's label but name something else, so rule
21's check skips them. The names the game owns and the game words above
are skipped as well; add a row here only for what neither list holds.

| Not a control name | Why |
| --- | --- |
| Ignore DEF | the stat: how much of the target's DEF a hit ignores |
| Damage Dealer | part of a role's name a player writes ("Primary Damage Dealer") |
| Solo, Gear group | the queue's two kinds of group: a heading over rows, not a control |
| Optimizer, Optimizer run, Champions page, Settings | a page, and the Optimizer's run: a text names a page in plain words ("in Settings") |
| Food | the relics' own food: what a relic levels on. The Farm page's Food tab is marked where a text points at it |
| Best move | the battle mode, a glossary word; a text that points at its button or card marks it |
| Classic, Tag Team | the arenas, as the game names them: a text names the arena, not its tab on the Arena page |
| Potion Keep, Event Dungeon, Amius | the game's places and a boss, which hold the words of the **Keep**, **Event** and **Amius** controls |
| Remove Buffs, Remove Debuffs, Steal Buffs, Transfer Debuffs, Block Damage, Destroy Max HP, Decrease Skill Cooldown, Increase Skill Cooldown | the game's effect names, which hold the words of the **Buffs**, **Debuffs**, **Damage**, **Max** and **Skill** controls |
| Sell in the game, Sell button | the game's own button on its sell screen; a text that points at the app's **Sell** marks it |

## Translations

A translation is a partial catalog beside English (`src/i18n/catalogs/<lang>.ts`);
a key it lacks shows in English. It follows every rule above in its own
language, and the words of its glossary column. Each language adds here: a
style section, a **Never (lang)** table, an **Abbreviation (lang)** table, a
**Game name (lang)** table, a **Same as English (lang)** table and a
**Limit (lang)** table. `npm run check:i18n` (`scripts/check-translation.mjs`)
holds every translated key to its English key:

- the same `{placeholders}`, the same `“{slot}”` control marks, the same
  straight `"…"` around a typed name, the same number of `\n` lines. *Checked.*
- the blue mark intact: as many `“…”` marks as English, balanced, no „ ‚ » «
  anywhere, and where English quotes a control's label as typed (“Exact”)
  the mark holds that key's label in this language (“Genau”). *Checked.*
- a translated guide (`userDocs/README.<lang>.md`) bolds only catalog
  strings of its language, and bolds every name the English guide bolds,
  section by section, as the same key's translation (a filled quoted slot,
  **When you click “Stop”**, as that key's translated template). *Checked.*
- no word of its **Never** table, no upper-case word outside both
  abbreviation tables, the English limits on words and sentences. *Checked.*
- the address rules of its style section. *Checked.*
- the glossary word where English uses the glossary's: a warning, as is a
  symbol (· — … ≈ ★ →) that went missing, a string longer than its **Limit**
  ratio, a value left the same as English that its **Same as English**
  table does not list, and a she/he pronoun right after a champion's slot.
- `node scripts/check-translation.mjs --mid` lists every `…Mid` fragment
  with the lines that splice it, so a reviewer reads both together.

A new language copies the German tables with its code and its own words.

### German (de-DE)

**The reader** is the English one: a sixteen-year-old Raid player, here a
Realschüler. Everyday German, short main clauses, no Amtsdeutsch, no
Übersetzungsdeutsch. Read it aloud (rule 20).

**Address:** du, lowercase (du, dein, dich); never Sie, never "man" (say who
acts: "du kannst", "die App"), never "bitte", no "!".

**Sentences:** one statement each, main clause first, at most one
subordinate clause. Aim for 14 words; the English limits are the hard ones.
No genitive chains, no passive where someone acts, the verb early. Split
rather than join. Standard German commas (before dass, weil, wenn, a
relative clause) are allowed; the English comma rule does not apply.

**Buttons and menu rows:** infinitive, verb last ("Speichern", "Neues Team",
"Dorthin wechseln"). Never an imperative on a button. An instruction inside
a sentence is a du imperative: "Wähle zuerst einen Champion."
**Labels:** a noun phrase of at most four words; a compound where German has
one ("Kampfmodus"), a hyphen where a part is English, an abbreviation or a
number ("Live-Arena", "A1-Fähigkeit"). No compound of more than three parts.
**Status chips:** a participle or adjective ("Abgewichen", "Gesperrt").
**Hovers:** a control's hover starts with its verb in the third person ("Hält
… heraus."); a rule's hover is whole sentences. Keep the `\n` lines exactly.

**Control names** keep the English marks byte for byte: `“{slot}”` with
U+201C and U+201D, never „…“ or »…«, or the blue mark breaks. The slot is
filled with the German label uninflected, so the sentence takes it as a
name: "Klicke auf “{stop}”", "die Einstellung “{time}”". A name is never in quotes: its name style marks it (`{name}`).

**Placeholders:** all of them, anywhere in the sentence. Never inflect next
to one: no article or adjective ending that depends on what is filled in,
no "{champion}s" ("{slot} von {champion}"). A predicative adjective is safe
("{name} ist gesperrt"). Numbers: "{count} Teile", "{n}-mal", "Stufe {n}",
"Ebene {floor}", "Rang {rank}". One key per counted noun, in its plural
form as in English (rule 8): `{count} {count|one:Teil|other:Teile}`. The
form carries every word that changes with the count — adjective, article,
verb: `{count|one:neues Teil ist|other:neue Teile sind}`.
**Fragments** (`…Mid` keys, `cond`, `condText`, `plan.target`, `gesture`,
`noun`) are translated with the string that splices them (`--mid`), in the
case that string needs; a noun fragment starts with its capital. Where no
one form fits every receiver, the receiver becomes one whole key (rule 9).

**Symbols** stay as English writes them: · — … ≈ ★ → × ≤ ≥ and `{pct}%`
without a space. A span keeps the English letters but days: "{d}T {h}h
{m}m {s}s"; ages "{n}T", "{n}W", "{n}Mo", "{n}J". Keys: Strg, Alt,
Umschalt, Entf, Esc, Eingabe, Leertaste. The battle plan's keywords (IF,
THEN, CAST, BEST …) stay English.

**A champion** is "der Champion": er/sein refers to the word and is
grammar. Never sie for a female champion or er for a male one; after a
`{name}` slot repeat the slot or say "der Champion" (English rule 7).

**Anglicisms** a German Raid player says stay (Champion, Build, Team, Set,
Slot, Buff, Debuff, Boss, Farm, farmen, Level, Theorycraft, Draft, Pick,
Optimizer, Sellfile, eHP, Proc, Krit, Meta). Everything else is German;
the game's own German word always wins. "Equip team" is "Team ausrüsten"
(never "anlegen": it reads as "create"). A button "Pick champions" is
"Champions wählen"; the sentence "Pick a champion." is "Wähle einen
Champion." Champion names come from the game in its language.

**Game words** are the German client's, from its own l10n table: the
**Game name (de-DE)** table below, then the client, never an invented
German word. A name the app reads live comes from the game.

**Words that need care.** goal is "Ziel", and **Battle goal** "Kampfziel".
target is "Ziel" only in the target picker; anywhere else the sentence names
the unit ("auf den Boss"). Best move aims for something: "Bester Zug zielt
auf den meisten Schaden". A skill is a "Fähigkeit", cast is "einsetzen" and
a skill book a "Fähigkeitenbuch" (short: "Buch"), as the client writes them (**Max booked**: "Alle
Bücher"). Play is "spielen", the battle mode **Best move** "Bester Zug". The
record book's columns are S, N, Sp, Quote, Serie, Letzte 10, S-N and K.o.
The Farm page's easter egg **Fart** is "Darm".
"Right now" for a state is "aktuell", the written word ("aktuell {points}
Punkte", "Aktuell läuft kein Ereignis", "was es aktuell trägt"). An action in
progress keeps "gerade" ("Andere Champions kämpfen gerade", "Sucht gerade").

| Never (de-DE) | Say instead (de-DE) |
| --- | --- |
| abspielen, abgespielt | spielen |
| Gear, Gear-Gruppe, Gear-Pool | Ausrüstung, Ausrüstungsgruppe, Ausrüstungspool |
| Skill, Skills, Skillbuch, Skillbücher | Fähigkeit, Bücher |
| wirken, wirkt, gewirkt | einsetzen (eine Fähigkeit) |
| Merkmal, Merkmale | Markierung |
| Ablauf, Abläufe | Routine |
| Tooltip, Hinweis beim Darüberfahren | Hinweis |
| anlegen, angelegt, aufwerten, Aufwertung | ausrüsten, verbessern |
| Accessoires, Nebenwert, Nebenwerte | Schmuckstücke, Unterwert |
| Etage, Etagen | Ebene |
| Male, voll gebucht, Zufuhr, anhängen | Anzahl, alle Bücher, Übergabe, verbinden |
| Auto des Spiels | Auto-Modus (it reads as the game's car; a button or option stays Auto) |
| bitte, /\bman (kann\|muss\|sollte\|darf\|sieht\|wählt)\b/ | nothing; say who acts |

| Abbreviation (de-DE) | Means |
| --- | --- |
| II, III | Roman numerals: the number of a champion's copy (Kael II) |
| LP, ANG, GSW, WID, GEN, KQT, KDMG, EP | the game's German stats (DEF stays; the client's K.-QT and K.-DMG without dot and dash) and experience points. A stat is named short everywhere, in prose too |
| S, N, Sp, S-N, K.o. | the record book's columns: Siege, Niederlagen, Spiele, Siege minus Niederlagen, K.o.; Quote, Serie and Letzte 10 are words |
| Strg, Entf | keys |
| UTC, KI | the time zone the game day starts in; künstliche Intelligenz (English AI) |

| Game name (de-DE) | Client |
| --- | --- |
| Doom Tower, Grim Forest, Cursed City, Faction Wars, Iron Twins Fortress | Turm des Verderbens, Finsterwald, Verfluchte Stadt, Fraktionskriege, Eiserne Zwillingsfestung |
| Clan Boss, Demon Lord, Hydra, Chimera, Abyss Devourer, Siege | Clan-Boss, Dämonenlord, Hydra, Chimäre, Kluftverschlinger, Belagerung |
| Classic Arena, Tag Team Arena, Live Arena, Campaign, Dungeons | Klassik-Arena, Tag-Team-Arena, Live-Arena, Kampagne, Dungeons |
| Proving Grounds, Potion Keeps, Talent Tree, Forge, Great Hall | Champion-Testgelände, Trank-Bergfriede, Talentbaum, Schmiede, Großer Saal |
| Vault, Reserve Vault, Fitting Room, Inbox, Index | Haupthöhle, Reservehöhle, Ankleide, Posteingang, Index |
| Altar of Souls, Soul Collection, summon, Secret room | Altar der Seelen, Seelensammlung, Beschwörung, Geheimer Raum |
| Quick battle, Auto battle, Multi-Battle, Super Raid, Auto-climb, trial, Ultimate form | Schnell-Kampf, Auto, Multi-Schlacht, Super-Raid, Autoaufstieg, Probe, Ultimative Form |
| energy, silver, gems, gemstone, XP Barrel, brews, chicken, Basalt | Energie, Silber, Juwelen, Edelstein, EP-Fass, Gebräu, Hühnchen, Basalt |
| keys, gold keys, silver keys, tokens, Distorted Energy, crypt, crypt key, Demon Lord keys | Schlüssel, Goldschlüssel, Silberschlüssel, Marken, Verzerrte Energie, Gruft (pl. Gruften), Gruftschlüssel, Dämonenlord-Schlüssel |
| Mystery Shard, Ancient Shard, Void Shard, Sacred Shard, Primal Shard, Primal Quartz | Mysteriöser Splitter, Antiker Splitter, Leerensplitter, Heiliger Splitter, Elementarsplitter, Elementarquarz |
| Prism Crystals, Cursed Remnants, Mercy | Prisma-Kristalle, Verfl. Überreste (the client's only form), Gnadensystem |
| Starstones, chaos ore, Chaos Dust, Chaos Powder, reworked, skill book, Feast | Sternjuwel (pl. Sternjuwelen), Chaoserz, Chaos-Staub, Chaos-Pulver, umgearbeitet, Fähigkeitenbuch, Festmahl |
| Win Streak, Win Streak ticket, quest, Gold Bars | Siegesserie, Siegesserienticket, Mission, Goldbarren |
| Grim Charms, Redraw Token, trait card, Golden Goblin | Finsterhexe, Zweitzugmarke, Merkmalkarte, Phrygius Truhenheld |
| Cobblemarket, Deadrise, Plagueholme, Soulcross | Pflastermarkt, Todeshöhe, Pestholm, Seelenkreuz |
| Weapon, Helmet, Shield, Gloves, Chest, Boots, Ring, Amulet, Banner | Waffe, Helm, Schild, Handschuhe, Brustpanzer, Stiefel, Ring, Amulett, Banner |
| main stat, substat, glyph, relic, mastery, blessing, rarity | Hauptwert, Unterwert, Glyphe, Relikt, Fertigkeit, Segen, Seltenheit |
| rank, ascension, awakening, empowerment, affinity, faction | Rang, Aufstieg, Erweckung, Ermutigung, Element, Fraktion |
| Magic, Force, Spirit, Void, Arcane, Normal, Hard | Magie, Kraft, Seele, Leere, Arkan, Normal, Schwer |
| turn meter, buff, debuff, wave, round, turn, team power, stats | Zug-Meter, Buff, Debuff, Welle, Runde, Zug, Teamstärke, Werte |
| Extra Turn, Unkillable, HP Burn, Poison Sensitivity, Fear, True Fear, Ally Protection, Ally Attack, Block Damage, Destroy MAX HP | Zusatzzug, Unsterblich, LP-Verbrennung, Gift-Empfindlichkeit, Angst, Wahre Angst, Verbündeten-Schutz, Verbündeten-Angriff, Blocke Schaden, Max. LP vernichten |
| devour counter, Ram form, Lion form, Viper form | Zeichen der Hydra, Widder-Form, Löwen-Form, Vipern-Form |
| tournament, milestone, event, dungeon, floor | Wettbewerb, Meilenstein, Ereignis, Dungeon, Ebene |

| Same as English (de-DE) |
| --- |
| OK, Optimizer, Sellfile Creator, Sellfile, Creator, Chat, Index, Hydra, Arena, Basalt, Team, Teams, Filter, Champion, Champions, Build, Builds, Set, Sets, Farm, Routine, Auto, Normal, Median, Name, Level, Slot, Slots, Buff, Buffs, Debuff, Debuffs, Debuffer, Boss, Dungeon, Aura, Plarium Play, Port, Theorycraft, Status, Pool, Solo, Live, Graph, Rotation, Alternative, Plan, Amius, Deck, Decks, Pick, Picks, Kills |

| Limit (de-DE) | Value |
| --- | --- |
| Length ratio for a label | 1.4 |
| Length ratio otherwise | 1.6 |
| Shortest English counted for a ratio | 12 |

## Marking an exception

A genuine exception is visible, never silent:

- In the catalog: `// wording-allow: <reason>` on the line right above the
  key.
- In a doc: `<!-- wording-allow: <reason> -->` at the end of the line.

The check skips that one line and counts the exceptions in its summary.

## Dead words

Words retired from the code as well as the text. The check fails on any of
them in an identifier under `src/`, `src-tauri/src/` or `crates/`.

| Dead | Say |
| --- | --- |
| lineup | team |
| whatif | theorycraft |

## How the check reads this file

`scripts/check-wording.mjs` parses the tables above by their header cells:
a **Never** column is the banned list (comma-separated; an entry wrapped in
`/…/` is a regular expression, matched case-insensitively; a literal pipe is
written `\|`); an **Abbreviation** column is the upper-case allowlist; a
**Limit** column names a number; a **Dead** column is scanned in source
identifiers; a **Not a control name** column, a **Game word** column and the
list under "Names the game owns" are skipped by rule 21's name check. A header with a language code in brackets (**Never (de-DE)**, **Abbreviation (de-DE)**, **Limit (de-DE)**, **Game name (de-DE)**, **Same as English (de-DE)**) and a glossary language column are read by `scripts/check-translation.mjs` for that language only. Placeholders (`{name}`) are stripped before a string is judged.
Add a row and the check knows it; there is no second list anywhere.

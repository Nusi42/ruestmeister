# UI rules

What every screen, menu, dialog, button and hover obeys. `npm run check:ui`
holds what a check can see; review holds the rest. Words are
`docs/wording.md`; a menu verb's icon is `src/menuIcons.tsx`.

- UI copy speaks the user's language: no codec/implementation trivia.
- **The skin owns the typeface, the size and the look** — `fontFamily` may only
  name a `FONTS` token (`FONTS.ui` / `FONTS.mono` in `theme.ts`); sizes are text
  ROLES (`variant="hint"`, …), never raw values. Digits of one width are
  `TABULAR` — any figure, a table column included; `NUM` (the mono face)
  only where units and letters must line up too ("999.9M", "12%"). Both
  stacks are the PLATFORM'S own faces (Segoe UI Variable / Cascadia Mono on Windows, SF Pro /
  SF Mono on macOS) — no webfont ships, so the app looks native and downloads
  nothing. `npm run check:ui` fails the build on any call-site override —
  including in `champCard.tsx`/`videoStage.tsx`, which are exempt from the
  geometry count but not from this.
- **A colour belongs to a THEME, never to a screen.** The app has four themes,
  ONE table (`THEMES`, `theme.ts`: Navy as always, Dusk, Parchment, Mist), each
  a MUI colour scheme plus CSS variables under `data-mui-color-scheme` on
  `<html>`; the colour-blind palette (`COLOR_BLIND`) overrides good, warning
  and error in each, with its own variant per ground. A call site names a
  palette colour (`"primary.main"`), a variable (`PALETTE_VAR`, `withAlpha`,
  `GOLD_LIT`) or an ink (`STAT_COLORS`, `RARITY_COLORS`, `EHP_COLOR`, … are
  `var(--ink-…)`, with a darker step on the light themes). Never a hex
  literal, never `theme.palette.x` read in JS (that is Navy's value in every
  theme), and never `alpha()` of a variable (`withAlpha`). A new ink goes
  through `ink()` and into `themeContrast.test.ts`, which holds every theme in
  every colour-blind mode to 4.5 for text and 3 for marks. The video and card
  pictures are drawn on the Navy stage by design.
- **A list you PICK FROM is one row, and a dialog is one frame** — run
  history, past battles, the fight archive, saved configs and panel presets,
  teams, starred enemies, saved filters all answer "which saved thing?", so
  they are `PickMenu` + `PickMenuRow` (`components.tsx`) and never a
  hand-built `ListItemText`. The row's tracks are fixed
  (`CONTROLS.pickRow`): faces | name + at most two badges over ONE plain
  detail line | status (ONE word badge + ONE `StatusMark`, a glyph with the
  word in its hover) | when over count | actions, dimmed at rest and lit on
  hover or focus. The name is the only part that shrinks, so a long name
  ellipses INTO its badges rather than squeezing them away; the menu is as
  wide as the tracks plus the name's floor. The faces (`FaceStrip`) ARE the
  row's identity — six portraits, a "+N" for the rest, every name on hover,
  a ghost slot for a champion no longer here — so the title never repeats
  them: a fight is titled by its place, a team by its name. The "+N"'s
  hover is the WHOLE team in team order: up to 24 members each face with
  its name, a bigger team its first 40 faces, how many more, and the team
  by rarity (`CONTROLS.teamPlate`), never a face per member of 300. A
  dialog is an `AppDialog`: a title, a body, and a footer whose ONE committing action is
  filled (`variant="primary"`, or `destructive` where it destroys) beside an
  outlined way out — every button still looks like a button.
- **A glyph before a word, a word only with a reason**: a word or short
  phrase that comes back in one view — three times or more, or on every row
  of a list (a state, a unit, a place, a side, a count, an outcome) — is drawn
  as its glyph or a picture, never spelled out. Pictures the app already has
  come first: faces (`FaceStrip`), the outcome marks (`OutcomeMark`), dots
  (`DayDots`), bars, the side colours (`SIDE_COLOR`), a count in figures
  ("×7", "3/5": `Figure`). Text stays only for a reason review can name: the
  content is free (a name, a note, a rule's sentence); it appears once in the
  view; it is a table's or a card's HEAD, which says a word once so the cells
  under it are bare; it is the game's own short lingo (HP, A1, eHP); it is a
  choice whose words are its options (`ValueRow`); or a glyph would need a
  legend nobody learns (one per faction). A cell never repeats its head's
  word ("Met 25 times" under "Met"). Every glyph has its word on hover and as
  its accessible name (`Glyph`, `StatusMark`, `IconLabel`, with
  `role="img"` and an `aria-label`), never a bare icon; on a phone a tap
  shows the same plate. ONE glyph per meaning, app-wide: a meaning's glyph is
  in `MEANING_GLYPHS` (`src/glyphRegistry.tsx`) with the catalog key of its
  word, a verb's in `MENU_ICONS`; a surface draws `<Glyph of="against" />`
  and never imports the icon itself. A verb and the state it leaves may share
  one ("Leave this battle out", "Left out"); two meanings never do —
  `src/glyphRegistry.test.ts` holds it. The survey's gate R
  (`npm run ux:survey`) lists a catalog phrase seen six times or more in one
  view; it reports, it does not fail. A glyph's word is a catalog word like
  any other (`docs/wording.md`).
- **A routine step's place on a Today card chip** is the one exception to the
  glyph rule: its up-to-three-letter abbreviation ("DL", "CA", "TTA"), its
  name on hover — nine places sit side by side and their glyphs read too alike.
- **A label over several rows of options belongs to the first row, and a line
  says how far it reaches** — a `FieldRow` or a filter
  panel `FilterRow` sits its label at the TOP of its options, never centred
  against a block, or "Never food" reads as the heading of the row beside it.
  When the options take more than one row, a thin divider-colour line
  (`bracketSx`, `components.tsx`) runs down their left edge, first row to
  last; one row shows none. It is pure CSS, so nothing jumps after paint.
  Groups under one label are spaced by `CONTROLS.gap.group`, a little more
  than the rows inside one group.
- **A name is words; an id is evidence** — never `#{id}` on screen. Find
  the name first, with every lookup there is (the account, the corpus, the
  game's own lists); gear has no name, so a piece is its set, slot, rank and
  level. Only where nothing names the thing does it read as a catalog phrase
  ("Champion no longer here"), and then the id goes with it — in the row's
  hover, or in brackets after the phrase where there is no hover (a
  question) — so what was meant can still be traced.
  Every time goes through `whenLabel` / `whenStamp`, so one
  instant never reads four ways across four lists. Numbers and dates are
  written in the APP's language, never the OS's: `appLocale()`, `fixed()`,
  `upTo()` and `grouped()` (`src/i18n/locale.ts`) instead of `toFixed`, a
  `toLocaleString` or `Intl.*(undefined)`; a fraction handed to `t()`
  gets the language's decimal mark by itself.
  A menu row that is a VERB ("Save as…", "Move left") is a `MenuRow` —
  icon, verb, and a line saying what it costs or why it is dead — with
  `SubmenuMark` where it opens another list and `MenuEmptyRow` where the
  menu has nothing. The nav rail is `NavRow`; a `Select` whose options need
  more than a line is `SelectOptionText`.
  `npm run check:ui` hard-fails on `ListItemText`/`ListItemIcon`/`ListSubheader`,
  `Tabs`/`Tab` (a tab strip is `ViewTabs`) or the `Dialog*` family imported
  outside `components.tsx` — no allowlist,
  no exceptions — and fails a raw `Menu`/`Popover`/`Dialog` outside it: a
  list of verbs is a `VerbMenu`, a nested one a `SubmenuRow`, a panel hung
  under a control (the aura editor, the status-effect catalog) an
  `AnchoredPanel`. Only a dialog dims the page behind it; a panel or a
  menu hung under a control never does. A dialog that is genuinely none of them says why in the
  comment right above it: `// pick-surface-allow: <reason>` (the equip plan's
  reserved verb slots, a body the page manual draws without its frame).
  `npm run check:i18n` fails a raw id or a hand-formatted date the same way.
- **A popout's filter sits in its head**: a menu, pick list or panel that
  opens with a filter field holds it in `PopoutSearch` (`components.tsx`) —
  the popout's own padding (`CONTROLS.pad.box`) on all four sides, so the
  field stands as far from the top as from the sides and the first row. The
  head is pinned (sticky, on the paper's solid background) while the rows
  scroll under it. Never zero the padding above the field to stop a sticky
  drift: the drift comes from padding OUTSIDE the sticky box (the list's
  own), not inside it. `tests/playwright/pick-filter-sticky.spec.ts`.
- **One row, one menu**: a right-click ALWAYS opens
  a menu — the menu of the innermost thing under the pointer — and never
  does anything unseen. Every kind of thing (step, line, condition, rule,
  team, routine, leg, enemy) has ONE menu, defined once, that its right-click,
  its ⋯ (`MoreButton`) and the Menu key all open, wherever it is listed. The
  thing spreads `rowMenuProps(title, open)`; the menu is a `RowMenu`, whose
  header names the thing, rings it while open, and whose sections run in one
  order — add · change · arrange · clipboard (Cut, Copy, Paste above, Paste
  below, Duplicate) · on/off · Delete · the menu of the thing around it. A
  verb that cannot act now is dimmed with its reason. Pointing at a thing
  outlines what a right-click would hit (the `MuiCssBaseline` rule on
  `ROW_MENU_ATTR`). `check:ui` fails a hand-written `onContextMenu=`; one that must stay says
  why in `// context-menu-allow: <reason>` above it.
- **One entry is not a menu**: a menu that can only ever hold one row is
  a visible button instead — a glyph beside the control it belongs to, its
  name and what it does in the hover (Upgrade's Gear statistics, the turn
  filter's Show every turn). A right-click never opens a menu of one row,
  and a menu row never repeats a control that already stands visible (a
  slot's Search / Empty). A menu whose other rows are hidden by state may
  come down to one; it says why with `oneRow` (`RowMenu`, `VerbMenu`,
  `useControlMenus().bind`). The e2e crash guard (`tests/playwright/fixtures.ts`)
  fails a spec that opens a menu of one row without one.
- **A toggle in a wall is a glyph at the item, and a row of its menu**: in
  a dense list or wall of items (the Sets tab's set tiles, Arena stats'
  Matchups), a verb that turns a thing on and off for one item is a glyph
  at that item — revealed when the item is pointed at or holds the focus
  (`REVEALS_ON_ROW`, the NOT pill's way in `condChips.tsx`), always shown in
  its state colour while it is on — and the same verb is also a row of the
  item's right-click menu. A lit
  item's click returns it to neutral; its value (a set's piece count) is a
  press on its state line, never a second trip through a picker. The Arena
  leave-out glyph on a matchup row follows it: its verb is a row of that
  row's right-click menu too.
- **The ⋯ ends its row**: a row's, a card header's or a toolbar's ⋯ is its
  last item, pinned to its right edge — after the row's figures, after a
  toolbar's main press (Play) — never right behind the content with blank
  room after it. The survey's gate W (`tests/playwright/ux-survey.spec.ts`)
  checks it.
- **One question, one control**: ask what a control
  answers, then draw that. "Which part am I looking at?" is `ViewTabs` (an
  underline, never a box; `sub` for a second level). "Which one of these
  values?" is a `ValueRow` — always captioned, in the `label` voice of the settings
  around it (gold caps head a group), up to five short words, else a chip
  with a pick list. "Does this change what the app does from now
  on?" is a `SettingSwitch` (a switch with its words; what it does sits
  behind an ⓘ beside them, as on every labelled row, never in a plate over
  the whole switch). "Does this only
  change what I see?" is a `FlagTile` (no frame, lit while on). "Which of
  these items?" is checkboxes, never a setting. "Which of these to show?"
  is the `FilterBar`. `check:ui` fails on a raw `ToggleButtonGroup` outside
  `components.tsx`; a tile row that is none of these questions (the
  FilterBar's own) says so in `// toggle-group-allow: <reason>` above it.
- **Three idioms narrow a set of options, and a fourth is the smell**:
  a **sheet** (one row per subject,
  one column per facet: Stats, Glyph floors, Slots & Ascension), an **icon
  tile grid** (Sets), and **Add & chips** (`PickRow`/`PickChip`: Effects,
  Aura, Protect tags). Up to two picks show as chips with their WHOLE
  names, the second on its own line where both do not fit; more fold into
  "{n} picked". A panel that feels foreign usually invented a
  fourth; reach for the matching idiom first. A COLLECTION (champion
  table, preset members, Gear screen, piece inspector) narrows through the
  `FilterBar` over ONE registry, `src/filters/`: a dimension is a
  descriptor (default, predicate, chip, control) in `champDims.tsx` /
  `gearDims.tsx`, and a surface only lists which it mounts
  (`useFilterSet`). A new filter is one descriptor, no surface change.
- **A name inside a sentence looks like a name**:
  a team's, a champion's or an enemy's name that a sentence
  carries goes through `markName`, and is drawn semibold at full contrast
  wherever the sentence lands: `TruncatedText`, a hover (`hoverMarks`), a
  menu row, a dialog title and a card title (`SectionTitle`). Text set
  anywhere else (a `Typography`, a button, a snackbar) passes through
  `nameMarks` where it is drawn; an attribute (an aria label) takes
  `plainName`. In a list of names each name wears its mark. A phrase
  standing in for a name ("All teams") and a game place stay plain, and so
  does text the app stores or builds a name from ("<name> (copy)"). A
  control's name is the other mark: curly quotes, in blue
  (`docs/wording.md`, rule 21).
- **A name is shown, not just said — wherever it stands**: the name of a
  champion, a skill, a team, a boss or an enemy, or of one of the user's own
  saved things (a preset, a config, a template), in a hover, a toast, a dialog
  title, a menu, a note, the routine log, anywhere, comes with its ICON where
  the UI there has room for one — a champion's portrait (`ChampName`, a
  `teamPlate.face` portrait that opens nothing inside the plate), a skill's
  icon, a team's faces (`TeamPlate`) — filled into the catalog sentence as
  markup (`tNodes(t, key, params, { name: <ChampName face={…} /> })`) so it
  stays one key a translator can reorder. EXCEPT where the very same icon is
  already right there (a hover on that very face, a row beside the team's
  faces, a dialog whose rows are the members): then no duplicate. A name is marked by
  its style, never ALSO by quotes (quotes are only for a control's name). A name that
  is shown as TEXT is always marked (`markName`, which `nameMarks` draws in the
  name look; `plainName` strips it for an aria label), so a team called like a
  place ("Live Arena") never reads as part of the sentence. A `.ts` helper that
  returns a string marks the name it puts in. Review spots a name in the
  sentence's own weight, or a champion's name with no face in a hover;
  `npm run check:names` (in `check:static`) fails, in every `.ts` and `.tsx`
  file, a `t()` / `tNodes()` whose sentence has a name slot (`{name}`,
  `{names}`, `{team}`, `{who}`, `{champion}`, `{mate}`, `{enemy}`, `{skill}`,
  `{boss}`, `{preset}`, `{subject}`, `{target}`, `{member}`) filled with plain
  text, and, in a hover, a champion's name without her face. UI words and
  numbers in a slot, aria labels and a `x.label` of a local literal pass.
  An exception says why above the call: `// name-mark-allow: <reason>` (a file
  name, a place, a gear piece, a relic or effect name, text stored as typed).
  It reads one file at a time: a sentence built in another module and handed
  in is review's to catch.
  A record that names a champion carries her TYPE with her name (the Turns
  card's `MovedUnit`), so every list of them shows each face: a unit that
  joined, was devoured or came back has no damage row to borrow it from.
- **Two looks for a button, chosen by what a click does**.
  GO — `variant="primary"`, filled — starts something that
  keeps running (Play, Drive, Play ahead, Optimize, a routine, an upgrade or
  equip run) or commits a dialog; one per card, and while it runs its slot
  holds a `variant="destructive"` Stop. A press that is armed and WAITS to start again on its own (play ahead after each turn, waiting for the next turn) is an `ArmedTile` — lit like a toggle that is on, breathing — and turns red only while the work runs. DO — the default outline — happens
  once (open, add, copy, save); a glyph-only one keeps its frame in a
  toolbar, and only inside a row is a glyph bare. A view or a setting that
  is on is never filled, and nothing with an on and an off is a button. A
  verb is found by its icon before its word: Optimize wears `OptimizeMark`,
  queueing `ReserveMark`, everywhere they appear.
- **One gesture for "all of them"** (right-click
  moved into a menu): on any control that has siblings of its own
  kind — a fold header, a run-queue tick, a checkbox in a list, an option in
  a picker — Ctrl/⌘-click gives EVERY sibling this one's new state, and the
  hover's detail line says so (`t("gesture.doAll")`). Its right-click opens
  the control's menu with **This one** and **All of them** (`useAllMenu`,
  `allRows`, `foldRows`). Siblings means the group it sits in: a set nested
  inside a faction reaches that faction's sets, not the whole board. A
  control's second verb (ban, NOT, clear) is a row of that menu too
  (`useControlMenus`), never a bare right-click.
- **F2 renames what is selected, and nothing else**:
  the focused element or the nearest one around it that has a rename; a
  field being typed in or an open overlay keeps the key. A surface with a
  rename declares it with `useRenameKey` (`components.tsx`) — never a
  keydown listener of its own.
- **Every list you select in walks by key**: ↑ ↓
  move the selection one row, PageUp PageDown a page, Home End to either
  end; a list where several can be selected takes Ctrl+A for all of them.
  Delete removes what is selected where it has a remove, through the same
  question its bin or menu asks.
  The PANE holds the focus and the selected row wears its ring
  (`PANE_SX_CURSOR`, `data-cursor`); a click on a row lands the focus there,
  so the keys work straight after the mouse. A single-pick list steps with
  `listStepKey` (`components.tsx`); the champion table and the gear grid
  carry their own multi-select keys.
- **A page is named ONCE**: the app-bar title (from `NAV` in `App.tsx`) is it.
  A full-page collection passes no `title` to `CollectionHeader`; only an
  embedded one (dialog, card panel) names itself. Counts live in the filter
  row's summary via `collectionSummary`, never in a heading.
- **Cut text can always be read** ("once and
  forever"): anything the app ellipses — `noWrap`, `textOverflow:
  "ellipsis"`, a line clamp — shows the whole text on hover, as our tooltip:
  `TruncatedText`, or `MeasuredHover` around markup with its own shape (both
  arm only while the text is really cut). Never two hovers at once: where
  the unroll would land on or inside an element that already has a hover,
  the two STACK into one plate — the whole text on
  top, the existing hover under it (`useCutText`; `RailValue` and
  `PickMenuRow` do it). A shown time's hover (`WhenTip`) stacks the same
  way into a row's own plate. Nothing inside a hover has a hover of its
  own: a part drawn on a page and in a hover asks `useInPlate`, and in the
  hover writes its name out. `check:ui` fails every clamp without
  a hover.
- **Hovers are ours, never the browser's** — no native `title=` attribute,
  not even to unroll ellipsed text. Anything that explains a
  control uses `IconLabel` (icon-only surfaces), `MaybeIconLabel` (optional
  label, and the way to explain a *disabled* control — its anchor span
  receives the hover the button itself swallows), `HoverCard` (rich previews)
  or a plain MUI `Tooltip`. `GameIcon`/`SetIcon` deliberately take no `title`:
  pass names as `alt`/`aria-label` and wrap for the hover.
- **Relics, Basalt and Starstones wear their own colour where a text weighs
  them**: a hover, question or line that says what
  something costs, uses or can be replaced with colours each item's words
  (`itemText` with `itemWords`, `src/relicsPage/itemWords.tsx`; the colours
  are `RELIC_ITEM_COLORS`). The sentence holds a slot per item, never a
  search for the word. A control's name wins: “Relics first” is all in the
  control's blue. A text that only mentions a relic stays plain, and so does
  a warning or an error, whose colour already says "problem".
- **A hover's title is a NAME, never a sentence**.
  A control with no words of its own gets `IconLabel`: its
  name as the plate's title, any sentence in `detail` under it. A control
  that shows its own words gets `Explainer` — plain text, no title. The
  title is the app's ordinary `label` voice, never the gold small caps:
  gold caps head a GROUP on a page. **Every hover has one text size and two
  voices**: a name or heading at full strength, what it says quiet. The theme's
  `MuiTooltip` holds a page part drawn in a hover to it. Gold in a hover is
  the level in play (`LEVEL_MARK`), nothing else. A game thing (relic,
  gemstone, blessing, skill) fills its hover with `ItemDetail`, its levels
  with `LevelTable`; a relic, a blessing and a top mastery lead with their
  picture (`art`), and a relic's or blessing's rarity stands behind its name in
  its colour (`grantTitle`). A relic's hover is one hover on every screen
  (`RelicLabel`): the relic, and beside it the gemstones it holds. Why a
  control is dead is always plain: `detail` on an icon, else
  `<Explainer wrap>` (the same anchor span, so swapping never moves it).
  `check:ui` fails on a catalog sentence in a `label`; a reason built at
  run time is held by review.
- **Big removals ask first, the same way everywhere** — deleting a saved
  thing (config, team, run, plan, task, a routine's step, the run queue), clearing a list, or
  resetting a panel / every setting goes through `useConfirm()` (the one
  `ConfirmProvider` dialog in `components.tsx`; `PanelReset` already asks).
  What one click too many would cost dearly (a farm nothing limits) also
  takes a typed word: `typeWord` in the same dialog.
  Taking one item out of a list being edited in place (a bench champion, a
  swap rule, a queue entry, a filter chip) does NOT ask. Specs answer it via
  `tests/playwright/confirm.ts`. A trigger that asks is red (`color="error"`,
  a menu row `destructive`, a row action `destructive`), and a removal shows
  the bin (`BinIcon`); a reset keeps its reset icon, red.
- **What the app reads from the game follows the game until changed** — a
  part of the champion a theorycraft can change (masteries, blessing, relic,
  the relic's gemstones) shows the game's state by default and follows each
  sync. It is always editable; there is no separate theorycraft switch. A
  change that differs from the game is a theorycraft: `TheorycraftTag` marks
  it, and `RestoreEquipped` (⟲, "Restore equipped …", greyed while there is
  nothing to take back) clears it, so the part follows the game again.
  Editing back to what the champion has clears the change rather than pinning
  an identical copy, and a stored change that matches the game is no
  theorycraft (`stonesCrafted`). The mark is the tag alone: a changed item
  (a gemstone chip, a mastery, the relic) gets no colour or border of its
  own.
- **A champion in a fight is a SLOT, never a type id.** A team can field two
  of one champion, either side, so anything per champion of a battle — gear,
  setup, build, stats, a face's hover — is a list parallel to the board's
  type ids (`FightDigest.allyGear[i]`, `allySetup[i]`, `enemySetup[i]`), and
  a join from faces to builds goes through `buildsInOrder` (`arenaLog.ts`).
  A `Record` keyed by type id, or `.find(b => b.typeId === …)` over one
  battle's champions, answers the first twin twice.
- **What spawns in a fight never makes a list grow without end.** A Hydra head
  that grows back and a summoned add are new units each time. A list of who
  STANDS drops the dead ones (`useStandingFilter`); a list over the fight's
  turns shows one entry per type and side (`useSpawnedRule`), since the turns
  of the fallen are still there. Both in `src/spentUnits.ts`. Fielded
  champions stay one entry each.
- **Copies of one champion are told apart by ONE mark**: a fixed number in
  Roman numerals, everywhere she is named or drawn ("Kael II"). In text it is
  part of her name (`nameWithCopy`, `champDisplayName`, `champPickLabel`);
  on a portrait it stands in the bottom-right corner (`copyBadge.tsx`), and
  ONLY where no name stands beside the face: a host that draws the name
  leaves `ChampAvatar`'s `copy` off or passes `named` to `FaceStrip`. Nothing
  else takes that corner of a face without a name (a strip's "+N" stands in
  the one above it). The number belongs to the
  copy, not to her strength or her place in a team, so a battle plan shows it
  too, never "1st" or "2nd" (its texts use `usePlanT` / `teamT`). Enemies are
  nobody's copies: two of one kind are numbered by place, in the same look.
  A past battle's face wears it where the battle names the copy that fought
  (`artFaces`' `heroIdOf`), and none where it does not: never a guess.
  Lists sort copies by the number (`compareNames`), never by its letters. The
  in-game tag is no part of it, and copies in the reserve vault have none.
- **One vertical scrollbar in a stack**: a box that scrolls never sits in
  another box that scrolls, the page body included. Side by side, each part
  may scroll on its own (a column beside a rail, the Battle board's two
  teams); one above the other, only one of them does. Which box scrolls is
  the layout's choice, per page and per size class (`useWindowShape`,
  `src/responsive.tsx`), never the content or the subject on screen; a short
  window shows less of the same layout. Two layouts:
  - *A board* (Battle, Farm and Routine on a wide window, Teams on every
    window but a phone, the Optimizer's Candidates and Results, Arena
    stats and Settings on every window but a phone): the page fills the
    height (`height: 100%`), its head stays put, and parts scroll — a
    column of cards beside a rail (`SCROLL_COLUMN`, `components.tsx`), a
    card's own list (`FitScroll`, `Card fill`). `FitScroll` fits a list to
    the room left, or lets it grow when its card stands across the page
    with other cards above or below it, or in a part marked
    `data-scroll-flow`; a list that starts at
    the fold (less than `CONTROLS.fitScrollFloor` left) grows too, since
    the box around it scrolls to reach it anyway. So whether cards stand
    side by side is the class's choice too (`useWindowShape`), never how
    many lanes happen to fit; a list that starts at the fold in a short
    window of its class makes its part a flow at every size. The layout
    survey (`npm run ux:survey`, gate Z) counts an owner that flips between
    two sizes of one class. A spec pins a board the way `tests/playwright/farm.spec.ts`
    does: `pageOverflow` (`tests/playwright/settle.ts`) reads 0 on the
    page's scroll area.
  - *A flow* (Home, Routine in a narrow window, the Shard Tracker; every
    page on a phone): the page body scrolls once its cards do not fit, and
    nothing in it scrolls up and down. Settings is a board: its columns
    scroll on their own, and one lane scrolls as one in its own box under
    the tab strip. A tab of a
    board laid out as a flow (Arena stats' Head to head and its Record in a
    narrow window: `data-scroll-flow`) scrolls the same way in the tab's
    own box under the tab strips, never the page. A
    card on a flow page grows to its content. On a phone a box that scrolls
    on a wider window grows instead (`PHONE_GROWS`); a table wider than the
    phone scrolls sideways in its own box, never the page.
  - *Each column scrolls on its own*: a page or tab with more than one
    column never scrolls as a whole. Every column — a lane of the cards, a
    rail, a pane — is its own scroller and scrolls only where its cards do
    not fit; the wheel moves the column under the pointer and nothing else.
    A column of ONE card scrolls inside that card (next point). A column of
    several scrolls as a whole: its cards' titles scroll with it, each
    card's head pinned while its card is in view ("The head stays"). A
    column of several keeps its scrollbar's gutter (`scrollbar-gutter:
    stable`) IN THE GAP to its right, the last column's in the page's
    padding, so a card never moves sideways when its column starts to
    scroll, every card of a board is as wide as its track (a lone card
    too), and the gaps between cards stay equal; its bar shows in that
    gap. A column of one card keeps no gutter: the card's bar is inside
    its frame, and nothing stands empty beside it. A column
    shorter than the window shows no bar, and its cards keep their content
    height: nothing stretches to fill it. The head band (tab strip,
    toolbar, a rail's bar) stands above the columns. One lane (a narrow
    window, a phone) is one column: it scrolls as a whole, and no card in it
    scrolls itself. Tab walks down a column, then on to the next. Every
    column's scroll comes back after a tab switch, kept by name for the
    session (`useKeptScroll`; the Optimizer's tab box keeps its own the same
    way). One primitive builds a column (`ScrollColumn`, `components.tsx`):
    a `CardGrid` given `columns` lays each lane in one (the Farm tab, the
    Optimizer's Scenario and Slots & Glyphs, Settings), and a page that
    lays its own columns puts them in a `ColumnsRow` (the Optimizer's Team,
    Farm's Food & brews; Arena stats' Head to head fills its tab's box with
    its own row). The box above the row
    that would scroll carries `COLUMNS_HOST`: with the row inside it hands
    its height down, and without (one lane) it scrolls as one. A column
    counts its cards: it is handed the
    cards, never one fragment, and a box a page wraps a lone card in shrinks
    with the card. A card that spans the board or a
    section heading shown puts the board back to one scroll for all its
    lanes (Home's Resources, the Teams tab's Used at). The Shard Tracker is
    the one page this rule leaves out: its tiles stand in rows of equal
    height that share the window, each altar shrinking to fit, and only when
    even the smallest do not fit does the page scroll, as one, so that a row
    stays a row. `tests/playwright/column-scroll.spec.ts` pins it: a wheel over
    one column leaves the others where they were, a lone card's title keeps
    its place, `pageOverflow` reads 0, and the scroll comes back after a
    tab switch. `tests/playwright/column-scroll-pages.spec.ts` walks every
    page and every tab at 1920×1080 and fails on a box shared by
    columns that scrolls when one of them grows; a page it leaves out names
    its reason there.
  - *A list keeps its place while it changes on its own*: rows that arrive
    or leave without the user asking (a farm run's drops and sales, a sync)
    leave the scroll where it is. Only a change the user makes to what is
    shown (a filter, the sort) starts the list at the top. A virtualized
    list is told what the user asked to see (`GearAccordionGrid`'s
    `viewKey`, a filter's `key`).
  - *A card alone in its column* — alone on its tab, or the only card of
    one column of a board — takes the column's height where its content
    needs it and scrolls its BODY inside the card, its head pinned and its
    scrollbar inside its frame; the column and the page around it do not
    scroll, and the column keeps no gutter of its own beside the card (the Farm tab's lone cards, Farm Runs' Dropped and What
    happened, Arena stats' Avoided enemies, and its Splits beside the
    season from the medium class up). In a `ScrollColumn` the column tells
    its one card, and `Card` scrolls its body; elsewhere `Card fill` with a
    scrolling body, or a `FitScroll` list (it fits when no other card
    shares its scroll box); in a Farm Runs column `WHOLE_CARD` does it by
    `:only-child`. Under or over another card it keeps its whole height and
    the column scrolls, so a card scrollbar and a page scrollbar never show
    together. Not on a phone, whose page scrolls. The survey's gate Z
    counts a lone card whose column or page scrolls it, and one that stands
    alone in its column beside other columns and runs past the box they
    share.
  - *The head band stands still on a board*: a board's tab strips are not
    pinned in a box that scrolls — the bar of what scrolls starts under
    them, never beside them (`HeadBand off`, the tab in a `SCROLL_COLUMN`).
    Gate Z counts a box that scrolls under a pinned tab strip, but on a
    phone or a page marked `data-page-flow`.
  - *The wheel scrolls what is under it*: no `overscroll-behavior:
    contain` on a box that may have nothing to scroll — Chromium honours it
    there and the wheel over it moves nothing. `SCROLL_COLUMN` carries none.
    `tests/playwright/farm.spec.ts` wheels over a lone card.
  - *A height set by script is read in the layout's fractions*: rows lay
    out in fractions of a pixel at every scaling, while `clientHeight`,
    `scrollHeight` and `offsetHeight` round to whole ones. A ceiling built
    from them can stop a hair under the rows — a scrollbar over nothing to
    scroll, which `scrollHeight > clientHeight` never sees. A ceiling comes
    from `getBoundingClientRect` and is never rounded (`FitScroll`); a
    whole-pixel figure only says a box scrolls, never that it fits. The
    survey's gate Z counts a fitted list with a scrollbar over nothing.
- **The head stays, the content moves**: what is above the content — the
  page's subject picker (on a phone too), its tab strip, every tab strip
  below it — is pinned at the top of the box that scrolls. A page whose body
  scrolls wraps that head in `HeadBand` (it publishes its height as
  `--rm-band-h`, and every sticky part below sits under it); a tab strip
  (`ViewTabs`) is sticky by itself, under the band. A card's head is one
  sticky block: its title row with its actions, the controls for the whole
  card (`Card`'s `head`: a search field, the filters, Reset all), and a table's header
  row (`stickyHeader`, which sits under the card's head). A box that scrolls
  starts a new band (`SCROLL_OWN`), so nothing inside it pins to the page's.
  A pinned head is fully opaque (the card's own ground, never a
  half-transparent one) and paints its padding: `CONTROLS.pad.box` above
  the title and the card's row gap under the head, so nothing that
  scrolls shows around it. The rest of the card's top gap stays outside
  the head: at rest the title stands where the card's padding puts it,
  and while the card scrolls that gap scrolls away and the head pins flush
  at the top of the box that scrolls (`CARD_HEAD_STICKY`). Nothing ever
  shows above a pinned head: a box that scrolls card heads has no top
  padding of its own (a first child's margin gives the room instead), and
  the page's top padding stays painted while it scrolls, under a head band
  or not. The survey's gate Z counts a see-through head;
  `column-scroll-pages.spec.ts` pins every card head on every page and tab
  and fails on rows showing above it.
- **A card's head, one layout**: a card's buttons — whatever acts on the
  whole card (Clear the list…, Reset, Equip, its ⋯) — sit at the right end
  of its title row (`Card`'s `badge`). A second line under the title (`Card`'s
  `head`) holds only a search field, the filters or Reset all, and it is
  pinned with the title row. A button that acts on one row or one field
  stays with it in the body. One exception: the Optimizer's Results card
  stands its build buttons (Save to team, Equip, Try on, Tag) in a column at
  its right edge, their top at the top of the 3×3 pieces field beside them
  — they act on the build that field shows, not on the whole card. The
  field is always 3×3, never folded into fewer columns: too narrow for it,
  it scrolls sideways in its own box, as the table above it does.
- **A scroll box never fades**: its scrollbar and a row cut at its edge are
  the hint there is more, never a mask at its foot or its top. It ends with
  the page's gap ("A page's gaps").
- **A page's gaps**: a page keeps the same gap under it as above it, the
  page's padding (`CONTROLS.pad.page`; a phone keeps its own: close under
  the header, and down to its bottom bar). A card, a pane or a column that
  takes the height left ends one gap above the window's edge. A scroll box
  at the page's foot keeps its bar down to the edge and, while it scrolls,
  ends its content with the same gap inside, seen only once scrolled to the
  end; the gap never makes anything scroll — content that fits the window
  but not the room above the gap lets the gap give way. Done once in the
  shared pieces: the page body (`App.tsx`), `SCROLL_END` (so every
  `SCROLL_COLUMN` and `SCROLL_PANE`), `FILL_COLUMN_END` for a scrolling
  column whose last card takes what is left. Every scroll area ends
  with the gap it starts with, inside it and seen only at the end, and a
  card whose body scrolls is one: its scroll box at the card's foot keeps
  its bar down to the card's frame and ends with the card's bottom padding
  inside (`cardScrollEnd`, on every `Card fill` and the moves card;
  `FitScroll` does the same for a fitted list), and the card itself keeps
  the page's gap under it. A scroll box with more of its card below it, in
  a card that sizes to its content, a framed host (a table's frame) or
  another scroll box ends with its holder (`--rm-end` is 0 there), and so
  does a box that clips what it holds, which sets it to 0 itself (the
  Optimizer's Candidates and Results tabs, whose panes are cards). So does a
  column with something below its scroll box (the Teams list over New, the
  Relics tabs over the note), or the rows would show through it
  (`column-scroll-pages.spec.ts`). A box that clips scroll boxes of the page reaches into the gap for
  them instead, and they keep only the gap inside (the Battle board's two
  teams; the moves card beside them keeps the gap as its margin). A page
  whose own body scrolls ends with the gap too, and a box that spills past
  it carries `PAGE_END` (the Shard Tracker's cards). Content that shrinks
  back to fitting stops scrolling at once (`watchPageEnds`, installed by
  `App.tsx`). `tests/playwright/page-gaps.spec.ts` measures every page and
  tab at three window sizes (the scroll boxes inside cards among them), and
  content that shrinks and grows again.
- **A screen is laid out before it is painted**: data that comes later never
  moves what is already shown. A page whose layout depends on a read waits for
  it (`PageLoading`; a read of the live game
  through `useLaidOut`, which ends the wait) or paints the last answer it had
  (`useKeyedResult` with `keep`, `useStoredFamily`); a size the layout needs is
  measured before the first paint (a ref callback or `useLayoutEffect`, the
  first read urgent, never in a transition); a text that will be replaced
  holds the room of its longer form. `tests/playwright/layout-jumps.spec.ts`
  pins it per page; `LAYOUT_JUMPS=1` prints what still moves.
- **Stats stand in the game's own order, everywhere**: HP, ATK, DEF, SPD,
  C.RATE, C.DMG, RES, ACC, as on its champion sheet. A list, a table, a
  picker or a hover walks `STAT_ORDER` or `inStatOrder` (`src/optimizer/model.ts`),
  never the axis index: that is the solver's and the stored settings' own.
  Only the enemy's numbers differ (HP, DEF, ATK first): the pair that decides
  gear stands together.
- **The Battle page's board is two equal halves**: our team left, the enemies
  right, one champion a row, so row faces row at every line-up (an enemy wave
  has 1 to 6, `stage-lineups.json`; summons add more). Each team scrolls on
  its own under its pinned name; the numbers keep their room when an enemy's
  stats are hidden, so both teams' cards are one height.
  Never split the columns by head count, never let one team flow into the
  other's column. The turns keep a column of their own beside the board, full
  height; the Run rail holds Run and Record only. From
  `CONTROLS.battle.wideBoardW` a card is wide (`ChampRow`'s `wide`): name,
  HP and effects across the card, the numbers beside the skills. Nothing a
  battle does changes a card's height: buffs and debuffs stay on one line in
  the game's order, their icons closing up to `effectMinPitch` (the turns
  badge stays readable), then a "+N" chip whose hover lists the rest; a stat's
  arrow has its room. A kit is drawn
  whole, a tile stepped like an effect (a champion has at most five per
  form); a line too short overlaps them, each by at most a third, before a
  boss's long kit takes another line. What she was
  granted (a relic, blessing or mastery skill only with a cooldown, or with a
  counter) sits under it. A card has ONE icon size: a skill tile is as big as
  an effect's frame (`effectIcon` + its ring). The turns she has taken stand
  under her name, beside the portrait, in its height. A skill's COUNTER is a "6/9" plate straddling its own
  icon's lower edge (a second hangs under the icon, so two never hide the
  art), filled gold when due (full, or one before where the skill acts at its
  end), so the cue is not the colour alone; a counter whose skill has no icon
  on the card joins the granted skills; a count a hidden helper keeps stands
  on the visible skill that reads it, never on an unnamed tile. Every cell of a card's numbers is two lines, the label over the value, and
  the line's height is always kept, so nothing shifts: a stat's change (its
  arrow, or a DESTROYED stat's "−25%" in place of the arrow) stands to the right
  of the value on the value's line, in the buff or debuff colour. Dealt, healed
  and taken are a row of their own; the eight stats go four across, two across
  where the numbers box is under 230 px. Nothing is ever cut or meets another; an enemy with hidden stats shows the stats that
  lost a part, in room kept for them. A stat her own counters RAISED is a
  "+10%" in the buff green in the same place, its hover the destroyed one's
  shape: the total, then each of her skills that raises it — slot (or the
  gemstone's name), its count of its limit, the most it adds. Whatever lies on game art (a cooldown,
  a counter, the chip) has its own dark ground from `ON_ART`, never the card's
  colours, and a skill that waits is darkened in its art's shape, never faded,
  its cooldown a big outlined mono number in the middle, whose 1 has a foot.
  The others are in the hovers of the relic, blessing and mastery icons in the
  name row, in that order, a relic's gemstones in the relic's hover; a skill whose icon
  is not there stays on the card. The mastery mark is ONE mark with ONE hover on every row of identity icons
  (the Champions table's mastery column, the Optimizer's champion card, the
  battle card): her top (capstone) mastery's icon when she chose one — a
  champion has at most one, only on a full build of 15 — else a half circle
  while she has learned 1 to 14, else nothing. The hover: the top mastery's name and
  effect when she has one, then her three small trees (learned ringed, the rest
  dimmed, icons alone: a name without its effect says nothing) and "n of 15
  learned". It holds
  with an enemy's stats shown or hidden, in English and German. Pinned by `tests/playwright/battle-board-rows.spec.ts`.
- **The window's width picks the frame** (`WIDTH`,
  `useWindowShape` in `src/responsive.tsx`): phone under 600 px, compact
  under 640 (the window's own least width, `tauri.conf.json`), medium under 1200, expanded under 1600, large above. Under
  1280 the sidebar is an icon rail that carries no resources (Home shows
  them all; the Mirror folds into an `IconPopover`). On a phone the pages
  are a bar at the bottom: four pages and a **More** that lists the rest,
  and the app bar's status folds behind one press. A tab strip with more
  tabs than room keeps the picked one and folds the rest under its "Other
  tabs" (`ViewTabs`).
- **Cards stand in lanes, grouped in sections**: a page of cards is a
  `CardGrid`, laid in lanes of 430–600 px by its own width (`CardBoard`,
  `packLanes`); the placement holds from the first press so a growing card
  pushes only its own lane. Given `columns`, each lane is a column of its
  own ("Each column scrolls on its own"). A page with many cards groups them under
  section headings (`sections`, as Settings does: App, Features, Battle AI,
  Lists & views); with one lane, one section shows at a time under a `sub`
  strip.
- **A side rail turns into a bar** (`RailOrBar`, `components.tsx`) when the
  content beside it would get fewer than two lanes: the bar holds the one
  press and a key figure or two, and "Details" opens the whole rail in a
  `Sheet`. On a phone the bar sits at the bottom above the nav bar and is
  always in view — the Battle page's Run bar keeps Play and Stop in reach
  on every scroll; the board and the turns there are two tabs.
- **A field's label takes a third of its row**, wider only where a label
  needs it (`FieldRow`, `CONTROLS.fieldRow`): the rows of one card share
  ONE label width, the widest need among them, capped at 45% (`labelMaxPct`),
  so the labels stay aligned and a short label never leaves half the row
  empty.
- **A battle and a log line share one row grid** (`battleRowGrid`,
  `ArenaPage.tsx`): Arena stats' Battles and the Routine page's log end
  every row in the same columns — how long it ran, the result, the clock,
  the ⋯ — and what differs (a line's faces and words, our team and theirs,
  the points, the chance) stands in the lead and middle before them. A
  narrower box moves the length under the middle, a narrow one the lead
  onto its own line; the right edge never moves. A step's log line is a
  `LogLine` on that grid.
- **A wide table scrolls sideways in its own box**, never the page: every
  column stays in the one table, never split into column pages, and its
  first column (the champion) is pinned at the left on an opaque
  background; it drops to the portrait alone only where that brings one
  more whole column into view (`useColumnPages`, `responsive.tsx`; a table
  drawn as a CSS grid uses `usePinnedEdge`). A row stays one line: its cells
  never stack under each other. The survey's gates X (a tab strip that
  splits one table's columns) and Y (a row whose cells stack) check it.
  Lists that are not tables (a battle log, a build card) keep their own
  phone form.
- One card renderer (`src/champCard.tsx`) for board AND video; layout must never shift (fixed/reserved heights, absolute overlays).
- **Switching the subject keeps the layout**: moving between champions,
  teams, battles or accounts on one screen changes the values, not the
  layout. Columns, row heights, row forms and card sizes are set by what
  ANY subject the screen can show needs (the union of their columns, the
  longest form of a row), not by the one on screen — the Optimizer's
  results table decides its one-line rows over the whole queue. Where a
  subject genuinely needs a part the others lack and no reserve is sensible,
  the change is said in a comment at the place that makes it.
- **No card repeats what another shows**: a card whose data is already in a
  list or table on the same screen goes; the list marks the notable values
  (the best, the worst) in place with a glyph or a colour, its meaning on
  the column header's hover — Arena stats → Champions marks each column's
  best instead of a Leaders card.
- **A press never moves a control**: pressing a
  button — or the state it starts (a run, a busy spell, a result landing) —
  never moves that button or any control around it. Whatever a state adds
  is laid out in every state and hidden while it does not apply
  (`visibility: hidden`, never unmounted); a control that does not apply
  now is dimmed or hidden in place, never removed from the flow; a line
  that sometimes holds a portrait reserves the portrait's height. A spec
  pins it the way `tests/playwright/optimizer-rail-holds-still.spec.ts`
  does: read the boxes before the press, while its work runs and after,
  and expect them equal.
- **A locked team's dead controls say so, and a click on one shows why**:
  every control a team's lock makes dead — a
  disabled or read-only control, a drag grip — shows the "not allowed"
  cursor, never the pointer, text or grab cursor of the live control, and a
  press on one makes the lock glyph pulse in place (a transform, so nothing
  moves; a dim under reduced motion). ONE mechanism, at the root: the part
  of a page the lock holds is a `LockZone` (`EditLock` is one; the Optimizer
  wraps its locked parts in one), the cursor is the `LOCK_ZONE_ATTR` rule in
  `theme.ts`, a grip wears `DRAG_HANDLE_CLASS`, and a lock glyph takes part
  by wearing `lockMarkRef` (`motion.ts`). A spec pins it the way
  `tests/playwright/team-lock-feedback.spec.ts` does.

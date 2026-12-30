// English — the source of truth for catalog KEYS.
//
// This file defines the type every other catalog is checked against: a key
// that is not here does not exist, and `scripts/check-i18n.mjs` fails a
// translation that invents one or drops one.
//
// HOW A STRING IS WORDED is not decided here. `docs/wording.md` is the one
// rule file — the reader, the glossary (one word per concept, and the words
// that never appear instead), the banned vocabulary, the length limits, what
// a hover may say and when a string is deleted instead. `npm run
// check:wording` parses that file and fails this one on a violation; a
// genuine exception is `// wording-allow: <reason>` on the line above the key.
//
// KEYS:
//  - `area.thing`, named for what the string SAYS, not where it sits.
//    `common.*` is text that genuinely repeats; a word that merely coincides
//    today gets its own key so a translation can split it later.
//  - Suffixes name a string's job: `…Tip`, `…Lead`, `…Hint`, `…Note`,
//    `…Point…` and `…Detail` (a dialog's, an option's or a menu row's second
//    line) are hovers (the check holds them to the hover limits); `…Aria` is spoken
//    only; `…Mid` is the mid-sentence voice of another key and stays
//    lowercase, as do gesture legends, value summaries ("none — …") and chips
//    that form a sentence together (cond.*, plan.target.*). Everything else
//    is sentence case.
//  - One key per counted noun; the noun takes its plural form,
//    `{count} {count|one:piece|other:pieces}`. A placeholder travels whole
//    and is named for what it holds.
//  - A comment above a key says why the string reads as it does when that is
//    not obvious — the reader is the next maintainer, never the user.

const enUS = {
  // ── Shared verbs and labels ──────────────────────────────────────────────
  "common.add": "Add",
  "common.unitPercent": "%",
  "common.secondsUnit": "seconds",
  "common.apply": "Apply",
  "common.goThere": "Go there",
  "common.cancel": "Cancel",
  "common.ok": "OK",
  // The whole stage folded to one target: each stat at its highest across
  // every champion and round of it. One name wherever that target shows.
  "common.stageHighest": "Highest on this stage",
  // Its short name, under its glyph where the table hides the names.
  "common.stageHighestShort": "Top",
  "common.stageHighestLead":
    "Each stat at its highest among every champion and round of this stage.",
  "common.new": "New",
  "common.update": "Update",
  "common.clear": "Clear",
  "common.clearAll": "Clear all",
  "common.close": "Close",
  "common.copy": "Copy",
  "common.copyName": "{name} (copy)",
  "common.copyNameN": "{name} (copy {n})",
  "common.duplicate": "Duplicate",
  "common.more": "More",
  "common.moreDetail": "A right-click on the row opens it too.",
  "common.cut": "Cut",
  "common.dropDelete": "Drop here to delete",
  "keyOrder.dropOut": "Drop here to take out",
  "common.delete": "Delete",
  "common.done": "Done",
  "common.edit": "Edit",
  "common.filter": "Filter",
  "common.noMatch": "Nothing matches",
  "common.continue": "Continue",
  "common.moveUp": "Move up",
  "common.moveUpKey": "Alt+↑",
  "common.moveUpFirst": "Nothing above it.",
  "common.moveDown": "Move down",
  "common.moveDownKey": "Alt+↓",
  "common.moveDownLast": "Nothing below it.",
  "common.remove": "Remove",
  "common.removeAll": "Remove all",
  "common.removeAllChampsTitle": "Remove all {count} {count|one:champion|other:champions}?",
  "common.removeAllChampsDetail": "Only this list changes. The champions stay on your account.",
  "common.rename": "Rename",
  "common.reset": "Reset",
  "common.save": "Save",
  "common.paste": "Paste",
  "common.selectAll": "Select all",
  // Selected only: a view toggle beside Select all.
  "select.onlySelected": "Selected only",
  "select.onlySelectedDetail":
    "Shows only what is selected.\nAn unticked row stays for a moment, so you can tick it again.",
  "select.onlySelectedDead": "Select something first.",
  "select.leaving": "Leaves soon. Point at it to wait.",
  "common.clearSelection": "Clear selection",
  "common.deselectThese": "Deselect these",
  "common.invertSelection": "Invert selection",
  "common.clearTheSearch": "Clear the search box",
  "common.comingLater": "Coming later.",
  "common.colorPlaceholder": "#RRGGBB",
  // wording-allow: the button's own label, not a sentence naming it
  "common.addPick": "+ Add",
  "common.thisRowMid": "this row",

  // ── The one confirmation dialog (`ConfirmProvider`, components.tsx) ──────
  /** A piece a guard held back, and why. ONE key for every surface that
   *  asks it (a sell round, an upgrade run): a user who has answered one of
   *  those questions reads the other the same way. The id is evidence, so it
   *  rides as a value; the reason is its own catalog phrase. */
  "confirm.heldPiece": "{piece}: {why}",

  // ── When something happened (`whenLabel`, components.tsx) ────────────────
  // The ONE voice for a time in a list you pick from: today is the clock,
  // yesterday says so, anything older is a date. The exact stamp rides the
  // row's hover, so these stay short enough for a column.
  "when.neverMid": "never",
  "when.yesterdayMid": "yesterday",
  "when.ageTodayMid": "today",
  "when.ageDays": "{n}d",
  "when.ageWeeks": "{n}w",
  "when.ageMonths": "{n}mo",
  "when.ageYears": "{n}y",
  // The hover of a shown time (`WhenTip`): how long ago, exact.
  "when.spanDaysHoursMinsSecs": "{d}d {h}h {m}m {s}s",
  "when.agoLine": "{span} ago",
  "when.inLine": "In {span}",
  // The Last used mark, filter and sort ("Last used",
  // the word SFC's filter uses). Only fights the app recorded or played
  // count, and the hover
  // says so where it matters: on a piece or champion never seen in one.
  "usage.lastUsed": "Last used",
  "usage.hoverNever": "Not in any battle the app recorded or played.\nOther battles do not count.",
  "usage.hoverCount": "{count} {count|one:battle|other:battles}",
  "usage.chip": "Last used: {buckets}",
  // The champion effect filter: what her skills do,
  // as the game's own champion filter asks it. The Other Effects are named
  // as the game names them.
  "filter.champ.effectsSection": "Effects",
  "filter.champ.effects": "Buffs and debuffs",
  "filter.champ.effectsTip": "Champions whose skills place every picked effect.",
  "filter.champ.effectsEmpty": "Any",
  "filter.champ.effectsChip": "Does: {effects}",
  "filter.champ.otherEffects": "Other effects",
  "filter.champ.positive": "Positive",
  "filter.champ.negative": "Negative",
  // wording-allow: the game's own name for this effect, as its champion filter shows it
  "champEffect.activateHeal": "Activate Continuous Heal",
  // wording-allow: the game's own name for this effect, as its champion filter shows it
  "champEffect.activateBurn": "Activate HP Burn",
  // wording-allow: the game's own name for this effect, as its champion filter shows it
  "champEffect.activatePoison": "Activate Poison",
  "champEffect.allyAttack": "Ally Attack",
  "champEffect.decreaseDebuffDuration": "Decrease Debuff Duration",
  "champEffect.decreaseCooldown": "Decrease Skill Cooldown",
  "champEffect.fillTurnMeter": "Fill Turn Meter",
  "champEffect.extraTurn": "Grant Extra Turn",
  "champEffect.heal": "Heal",
  "champEffect.increaseBuffDuration": "Increase Buff Duration",
  "champEffect.allyProtection": "Passive Ally Protection",
  "champEffect.passiveCounterattack": "Passive Counterattack",
  "champEffect.removeDebuffs": "Remove Debuffs",
  "champEffect.revive": "Revive",
  "champEffect.debuffSpread": "Debuff Spread",
  "champEffect.decreaseBombTimer": "Decrease Bomb Timer",
  "champEffect.decreaseBuffDuration": "Decrease Buff Duration",
  "champEffect.decreaseTurnMeter": "Decrease Turn Meter",
  // wording-allow: the game's own name for this effect, as its champion filter shows it
  "champEffect.destroyMaxHp": "Destroy MAX HP",
  "champEffect.equalizeTurnMeter": "Equalize Turn Meter",
  "champEffect.increaseDebuffDuration": "Increase Debuff Duration",
  "champEffect.increaseCooldown": "Increase Skill Cooldown",
  "champEffect.removeBuffs": "Remove Buffs",
  "champEffect.stealBuffs": "Steal Buffs",
  "champEffect.transferDebuffs": "Transfer Debuffs",
  "champEffect.buffSpread": "Buff Spread",
  "champEffect.equalizeHp": "Equalize HP",
  "champEffect.summon": "Summon",
  "champEffect.debuffImmunity": "Debuff Immunity",
  "champEffect.exchangeHp": "Exchange HP",
  "champEffect.ignoreDef": "Ignore DEF",
  "champEffect.ignoreShields": "Ignore Shield and Unkillable",
  "champEffect.sureCrit": "Sure Critical Hit",
  "usage.never": "Never",
  "usage.neverTip": "Not in any battle the app recorded or played.",
  "usage.week": "Up to {to} {to|one:day|other:days}",
  "usage.weekTip": "Used in the past {to} {to|one:day|other:days}.",
  "usage.month": "{from} to {to} {to|one:day|other:days}",
  "usage.monthTip": "Used {from} to {to} {to|one:day|other:days} ago.",
  "usage.quarter": "{from} to {to} {to|one:day|other:days}",
  "usage.quarterTip": "Used {from} to {to} {to|one:day|other:days} ago.",
  "usage.older": "Older than {from} {from|one:day|other:days}",
  "usage.olderTip": "Used more than {from} {from|one:day|other:days} ago.",
  // The same two days as a HEADING over a group of rows, which is the other
  // half of the one voice: a grouped list says the day once above the group
  // and the clock on each row. Sentence case, because a heading starts a line.
  "when.dayToday": "Today",
  "when.dayYesterday": "Yesterday",

  // ── Picking a saved thing (`PickMenu`, components.tsx) ───────────────────
  "pickMenu.noMatch": "Nothing matches",
  "pickMenu.filterPlaceholder": "Find…",

  // The things a collection counts. Always plural — call sites pass the
  // plural noun whatever the count.
  "noun.champions": "champions",
  "noun.souls": "souls",
  "noun.pieces": "pieces",
  "noun.rows": "rows",
  "noun.relics": "relics",
  "noun.gemstones": "gemstones",
  "noun.champion": "champion",
  "noun.soul": "soul",
  "noun.piece": "piece",
  "noun.records": "records",
  "noun.record": "record",
  "noun.row": "row",
  "noun.relic": "relic",
  "noun.gemstone": "gemstone",

  "select.allDetail": "Ctrl+A · selects all {nouns} shown",
  "select.invertDetail": "Ctrl+I · inverts the selection",
  "select.clearDetail": "Esc",
  "select.clearHiddenDetail":
    "Esc. Also takes off the {count} {count|one:tick|other:ticks} the filter hides.",
  "select.deselectThese": "Deselect {label}",
  "select.clearRow": "Clear {row}",
  "select.clearRowDetail": "Removes every pick from {row}",
  "select.pickedCount": "{count} picked",
  "name.suggest": "Suggest another name",
  "name.clear": "Clear the name",

  // ── Application shell ────────────────────────────────────────────────────
  "nav.home": "Home",
  "nav.battle": "Battle",
  "nav.champions": "Champions",
  "nav.gear": "Gear",
  "nav.optimizer": "Optimizer",
  "nav.places": "Places",
  "nav.index": "Index",
  "nav.relics": "Relics",
  "nav.teams": "Teams",
  "nav.settings": "Settings",
  // A product name, not a description — it reads the same in every language.
  "nav.sellfileCreator": "Sellfile Creator",
  "nav.chat": "Chat",
  "nav.chatTip": "A model that drives the app.",
  // The rail resources (NavResources, src/navResources.tsx).
  "nav.resources": "Resources",
  "nav.resourceHide": "Hide",
  "nav.resourcesShowAll": "Show all",
  "nav.resourcesNoneHidden": "Nothing is hidden.",
  "nav.resourcesAllHidden": "Every resource is hidden. Right-click here to show them.",

  // Status pills in the masthead. Lowercase on purpose — they label a light,
  // not an action, and it keeps them apart from the nav buttons of the same
  // name for screen readers and tests.
  "status.bridge": "Game",
  "status.creator": "Creator",
  "status.routine": "Routine",
  "status.routineAria": "Routine run",
  "status.farm": "Farm",
  "status.reading": "Reading your account",
  "status.readingGear": "Gear: {done} of {total}",
  "status.readingStats": "Champion stats: {done} of {total}",
  "status.farmAria": "Farm run",
  "status.optimizer": "Optimizer",
  "status.optimizerAria": "Optimizer run",

  // ── Agent access ─────────────────────────────────────────────────────────
  "agent.askedByAgent": "An agent asked for this.",

  // ── Chat window ──────────────────────────────────────────────────────────
  "chat.windowTitle": "{app} — Chat",
  "chat.newChat": "New chat",
  "chat.search": "Search chats",
  "chat.untitled": "New chat",
  "chat.chatMenu": "Chat actions",
  "chat.deleteTitle": "Delete the chat {name}?",
  "chat.pickModel": "Pick a model",
  "chat.modelNamed": "Model: {model}",
  "chat.noModel": "No model loaded",
  "chat.loading": "Loading {model}",
  "chat.autoLoadFailed": "Could not load {model} again: {error}",
  "chat.loadFailed": "Could not load {model}: {error}",
  "chat.queued": "Sent when the model is ready.",
  "chat.loaded": "Loaded",
  "chat.load": "Load",
  "chat.downloadLoad": "Download and load",
  "chat.unload": "Unload",
  "chat.removeTitle": "Remove the download of {model}?",
  "chat.removeDetail": "The next load downloads it again.",
  "chat.showAll": "Show every MLC model",
  "chat.gpuProbing": "Checking the GPU…",
  "chat.gpuLine": "Your GPU: {gpu}",
  "chat.noWebGpu": "This PC can't run a local model.",
  "chat.noWebGpuDetail": "No WebGPU in this window.\nTry a newer graphics driver.",
  "chat.vramLabel": "My GPU has",
  "chat.vramTip": "The app uses this to see which models fit.",
  "chat.vramUnit": "GB",
  "chat.vramUnknown": "Unknown",
  "chat.context": "Text limit",
  "chat.contextTip": "How much text the model reads at once.\nMore needs more video memory.",
  "chat.colModel": "Model",
  "chat.colVram": "Video memory (GB)",
  "chat.colContext": "Text limit",
  "chat.colFit": "Fit",
  "chat.colTools": "Tool calls",
  "chat.fitFits": "Fits",
  "chat.fitTight": "Tight",
  "chat.fitTooBig": "Too big",
  "chat.fitUnknown": "Unknown",
  "chat.toolNative": "Built in",
  "chat.toolSchema": "Guided",
  "chat.forBalanced": "Balanced: most dedicated GPUs.",
  "chat.forLight": "Light: integrated graphics and small cards.",
  "chat.forStrong": "Strong: 8 GB cards and up.",
  "chat.forTiny": "Tiny: picks tools.",
  "chat.forOther": "From MLC's full list.",
  "chat.focus": "Focus",
  "chat.focusAll": "All tools",
  "chat.area.app": "App",
  "chat.area.account": "Account",
  "chat.area.champions": "Champions",
  "chat.area.gear": "Gear",
  "chat.area.teams": "Teams",
  "chat.area.tags": "Tags",
  "chat.area.optimizer": "Optimizer",
  "chat.area.game": "Game",
  "chat.area.bridge": "Game connection",
  "chat.area.settings": "Settings",
  "chat.tokens": "Text used: {used} / {window}",
  "chat.placeholder": "Message…",
  "chat.send": "Send",
  "chat.thinking": "Thinking…",
  "chat.stopped": "Stopped without an answer. Ask a narrower question.",
  "chat.turnFailed": "The model could not answer: {error}",
  "chat.resultId": "Result {n}",
  "chat.localSection": "A model on this PC",
  "chat.apiSection": "Or an API",
  "chat.apiLead": "Any chat API that works like OpenAI's.",
  "chat.apiUrl": "Base URL",
  "chat.apiUrlTip": "The address up to and including /v1.",
  "chat.apiKey": "API key",
  "chat.apiKeyTip": "Leave empty for a local server.",
  "chat.apiModel": "Model name",
  "chat.apiModelTip": "The name the API uses, for example gpt-4.1-mini.",
  "chat.apiContextTip": "Text the chat may send per request.",
  "chat.apiUse": "Use this API",
  "chat.apiInUse": "In use — save changes",
  "chat.apiNeedsUrl": "The base URL is required.",

  // The header's sync pill.
  "account.notSynced": "Not synced yet",
  "account.syncName": "Sync from game",
  "account.syncTip":
    "{champions} {champions|one:champion|other:champions} and {pieces} {pieces|one:piece|other:pieces}, synced {time}.\nClick to read everything from the game again.",
  "account.syncTipEmpty": "Click to read gear, champions and stats from the game.",
  "account.syncNeedsGame": "Start the game first",
  "account.syncOtherAccount": "The game is logged in to another account",
  "account.forget": "Forget {account}",

  // What each status light means.
  "status.creatorChecking": "Checking the gear feed…",
  "status.creatorOff": "The gear feed is off in “{page}”.",
  "status.creatorFeeding": "Feeding on {endpoint} — click to pause",
  "status.creatorPortTaken": "Port {port} is taken — pick another in “{page}”.",
  // Pressing a pill parks what it reports, so each says what the press does
  // as well as what it currently reads.
  "status.bridgeConnected": "Connected · {scene} — click to pause",
  "status.bridgeInGameMid": "in game",
  "status.bridgeOffline": "Not connected — click to stop looking",
  "status.bridgeProbing": "Looking for the game — click to stop",
  "status.bridgePaused": "Paused — click to resume",
  "status.creatorPaused": "Paused — click to resume",

  // ── Gesture legends ──────────────────────────────────────────────────────
  // The left column is the key or gesture; the right column is a lowercase
  // verb phrase saying what it does.
  "gesture.click": "Click",
  "gesture.clickSelectsOne": "selects one",
  "gesture.ctrlShift": "Ctrl · Shift",
  "gesture.ctrlShiftExtends": "extends the selection",
  "gesture.doubleClick": "Double-click",
  "gesture.doubleClickOptimizes": "optimizes that champion",
  "gesture.rightClick": "Right-click",
  "gesture.rightClickTagMenu": "opens the tag menu",
  "gesture.arrows": "↑ ↓ ← → · Home · End · PgUp · PgDn",
  "gesture.arrowsMoveCursor": "move the cursor",
  "gesture.space": "Space · Ctrl+Space",
  "gesture.spaceSelectsRow": "selects · adds or removes the cursor row",
  "gesture.spaceSelectsCard": "selects · adds or removes the cursor card",
  "gesture.selectionKeys": "Ctrl+A · Ctrl+I · Esc",
  "gesture.selectionKeysDo": "all shown · invert · clear",
  // The app's ONE "all of them" gesture (right-click
  // moved into the menu): on any control with siblings of its
  // own kind — a fold, a tick, a checkbox in a list, an option in a picker —
  // Ctrl/⌘-click gives every sibling this one's new state, and a right-click
  // opens a menu offering This one and All of them. The hover says so.
  "gesture.doAll": "Ctrl-click: all of them",
  "gesture.thisOne": "This one",
  "gesture.allOfThem": "All of them",
  "gesture.ctrlClick": "Ctrl-click",
  // A fold's right-click menu: this one, or every fold of its kind.
  "fold.expandThis": "Expand this one",
  "fold.expandAll": "Expand all of them",
  "fold.collapseThis": "Collapse this one",
  "fold.collapseAll": "Collapse all of them",
  // The page's one fold-everything glyph (FoldAllButton).
  "fold.expandEvery": "Expand every group",
  "fold.collapseEvery": "Collapse every group",
  "fold.everyGesture": "Ctrl-clicking a group header does the same.",

  // ── About ────────────────────────────────────────────────────────────────
  "about.about": "About",
  "about.whatsNew": "What's new",
  "about.tabsAria": "About views",
  // The herald's scroll (src/herald.ts): titles, in a herald's voice.
  "about.nameMeaning": "German: the master of the armory ·  rüst · mei · ster",
  "about.herald.gear": "Keeper of the Hoard",
  // wording-allow: a herald's title, no control or sentence of the app
  "about.herald.builds": "Smith of a Thousand Builds",
  "about.herald.substats": "Judge of Every Substat",
  // wording-allow: a herald's title, no control or sentence of the app
  "about.herald.turnOrder": "Oracle of the Turn Order",
  // wording-allow: a herald's title, no control or sentence of the app
  "about.herald.battles": "Chronicler of Every Battle",
  "about.herald.sell": "Scourge of Unsold Junk",
  "about.herald.farm": "Farmer for the Weary",
  "about.herald.shards": "Counter of Shards",
  // wording-allow: a herald's title, no control or sentence of the app
  "about.herald.relics": "Warden of the Relics",
  "about.herald.routines": "Master of Routines",
  "about.herald.languages": "Speaker of Two Tongues",
  "about.herald.accountFile": "Courier of Whole Accounts",
  "about.herald.accounts": "Commander of Many Accounts",
  "about.herald.updates": "Envoy of Things to Come",
  "about.herald.agents": "Friend of the Machines",
  // wording-allow: a herald's title, no control or sentence of the app
  "about.herald.spreadsheets": "Sworn Enemy of Spreadsheets",
  // wording-allow: a herald's title, no control or sentence of the app
  "about.herald.andSoOn": "and so on, and so forth.",
  // The search bar over a shipped doc (About, What's new).
  "docFind.placeholder": "Search this text…",
  "docFind.count": "{n} of {total}",
  "docFind.none": "Nothing found",
  "docFind.previous": "Previous",
  "docFind.previousDetail": "Or press Shift+Enter.",
  "docFind.next": "Next",
  "docFind.nextDetail": "Or press Enter.",

  // ── Tags ───────────────────────────────────────────────────────────────
  "tags.title": "Tags",
  "tags.add": "Add tag",
  "tags.deleteThis": "Delete this tag",
  "tags.markStays": "The app keeps this tag for food marks. You can hide it but never delete it.",
  "tags.all": "Every tag on this account.",
  "tags.show": "Show in the menus and filters",
  "tags.hide": "Hide from the menus and filters",
  "tags.carriedChampions": "{count} {count|one:champion|other:champions}",
  "tags.carriedPieces": "{count} {count|one:piece|other:pieces}",
  "tags.comesOff": "The app removes it from {carried}.",
  "tags.carriedJoin": " and ",
  "tags.nothingCarries": "No champion or piece has it.",
  "tags.wasAutoTag": "Deleting the auto-tag turns auto-tagging off.",
  "tags.deleteTitle": "Delete the tag {label}?",
  // A fresh tag is named for its position until the user names it.
  "tags.nameField": "Tag name",

  // ── Optimizer: Champion tab ──────────────────────────────────────────────
  // A pick's provenance names WHAT was picked mid-sentence, so the noun is a
  // key of its own and the sentences take it as `{label}`.
  /** The group a blessing or relic the game files under nothing lands in. */
  "grant.otherGroup": "Other",
  /** A stored run may name a variant the settings no longer author: its own
   *  number stands in, which is honest where a wrong blessing's name is not. */
  "grant.variantN": "Variant {n}",
  "grant.equippedBlessing": "Equipped blessing",
  "grant.noBlessing": "No blessing",
  "grant.equippedRelic": "Equipped relic",
  "grant.noRelic": "No relic",
  "grant.variantPair": "{blessing} · {relic}",
  "grant.blessingMid": "blessing",
  "grant.relicMid": "relic",
  "grant.gemstoneMid": "gemstone",
  "grant.gemstonesMid": "gemstones",
  "grant.relicAtLevel": "Level {level}",
  "grant.masteriesMid": "masteries",
  "provenance.restoreEquipped": "Restore equipped {label}",
  "provenance.alreadyEquipped": "Already the equipped {label}.",
  "provenance.edit": "Edit…",
  "grant.scoredAsNone": "No {label} — scored as none",
  /** The two halves of a variant's name, joined. */
  "grant.noneEquipped": "No {label} equipped",
  "grant.insteadOf": "Scored instead of {name}.",
  "grant.althoughNoneEquipped": "Scored with no {label} equipped.",
  "grant.searchPlaceholder": "Search {label}…",
  "grant.scoreWithNone": "Score with no {label}",
  "grant.relicLevel": "Relic level",
  "grant.awakeningRank": "Awakening rank",
  "grant.blessingReranked": "Scored at awakening rank {rank}.",
  "grant.relicSkillLevel": "Effect at skill level {level}",
  "grant.awakeningRankN": "Awakening rank {rank}",
  // A potential read PER UNIT of a counter the Scenario does not set.
  "effects.whatPerUnit": "{what} per {units}",
  "effects.debuffUnit": "debuff",
  "effects.buffUnit": "buff",
  "effects.killUnit": "kill",
  "effects.skillUseUnit": "use of the skill",
  "effects.hitOnTargetUnit": "hit landed on the target",
  "effects.hitTakenUnit": "hit taken",
  "effects.allyUnit": "ally alive",
  "effects.deadAllyUnit": "dead ally",
  "effects.enemyUnit": "enemy alive",
  "effects.cooldownTurnUnit": "turn of cooldown left on enemy skills",
  "effects.stackUnit": "stack",
  "effects.tokenUnit": "unit of {token}",
  "grant.relicRelevelled": "Scored at relic level {level}.",

  "mastery.nonePicked": "No masteries picked",
  "mastery.picks": "{count} {count|one:pick|other:picks}",
  "mastery.scoredInstead": "Scored with these picks.",

  // ── Optimizer: tie breakers ──────────────────────────────────────────────
  "tieBreak.title": "Tie breakers",
  "tieBreak.lead": "The first key decides a tie.",
  "tieBreak.pointReorder": "Click a gray key to add it.",
  "tieBreak.pointPromoted": "With nothing weighted, the first key is the goal.",
  "tieBreak.pointBound": "Keys here rank the builds that pass “{min}” and “{max}”.",
  "tieBreak.pointTolerance": "Builds within the tolerance count as tied.",
  "tieBreak.note": "The scored stat can't break its own ties.",
  "tieBreak.none": "None — ties rank arbitrarily",
  "tieBreak.tolerance": "Tolerance",
  "tieBreak.toleranceValue": "{n}%",
  "tieBreak.toleranceHint": "Builds within {n}% of the best count as tied.",
  "tieBreak.toleranceExact": "0% — only exact ties.",
  "tieBreak.toleranceNeedsKeys": "Add a key first.",
  "tieBreak.blockedClickToRemove": "{reason} — click to remove",
  "tieBreak.promotedFirst": "Nothing weighted — {key} is the goal",
  "tieBreak.soleEhp": "eHP is the score itself",
  "tieBreak.soleDamage": "Damage is the score itself",
  "tieBreak.soleStat": "{stat} is the score itself",
  "tieBreak.damageUnscoreable": "Pick a skill on the “{damage}” row",

  // ── Optimizer: Scenario tab ──────────────────────────────────────────────
  "scenario.ownChampion": "Own champion",
  "scenario.maxBooked": "Max booked",
  "scenario.maxBookedTip": "Off: each skill counts at the books it has now.",
  "scenario.maxBookedTheorycraft": "Not all skills are fully booked.",
  "scenario.maxAscended": "Level and ascension",
  "scenario.maxAscendedTip":
    "The level, rank and ascension the app scores the champion at. An empty field means the top.",
  "scenario.ascendedLevel": "Level",
  "scenario.ascendedLevelTip": "The level to score at, 1 to {max}.",
  "scenario.ascendedRank": "Rank",
  "scenario.ascendedRankTip": "The rank to score at, {min} to {max}.",
  // wording-allow: a field label short enough for its row; the hover spells it out
  "scenario.ascendedAscension": "Asc",
  "scenario.ascendedAscensionTip": "The ascension to score at, 0 to {max}.",
  "scenario.raiseReset": "Reset",
  "scenario.raiseResetTip": "Back to max level, rank and ascension.",
  "scenario.raiseResetDead": "Already at max level, rank and ascension.",
  "scenario.maxAscendedTheorycraft": "Not at max level, rank and ascension yet.",
  "scenario.ownLead": "These settings describe the champion when the skill is cast.",
  "scenario.ownPointHp": "Some skills and masteries read “{hp}”.",
  "scenario.ownPointShield": "Set “{shield}” as a % of max HP or a flat size.",
  "scenario.ownPointPct": "“{pct}” scales with the champion.",
  "scenario.ownPointFlat": "“{flat}” is a fixed size.",
  "scenario.ownPointEffects": "The app counts buffs and debuffs on the champion in the hit.",
  "scenario.ownPointCounts": "Counted bonuses use the allies and the battle so far.",
  "scenario.ownPointBooked": "“{booked}”: every skill at its top level.",
  "scenario.ownPointAscended": "“{level}”: scored at the level, rank and ascension set.",
  "scenario.hpAtCast": "HP at cast",
  "scenario.ownHpTip":
    "The champion's HP as a share of max HP.\nSome skills and masteries scale with it.",
  "scenario.shieldAtCast": "Shield at cast",
  "scenario.setShields": "Count shields",
  "scenario.setShieldsLead": "Shields from worn sets count in eHP.",
  "scenario.setShieldsPointSum": "Shield, Bolster and Divine sets add into one shield.",
  "scenario.setShieldsPointOff": "Off by default: the shield lasts a few turns.",
  "scenario.shieldAtCastLead": "A shield on the champion when the skill is cast.",
  "scenario.shieldAtCastPointSkills": "Skills that scale on shields read it.",
  "scenario.shieldAtCastPointEhp": "As % of max HP it also counts in eHP.",
  "scenario.pctOfMaxHp": "% of max HP",
  "scenario.flat": "Flat",
  "scenario.carrying": "Carrying",
  "scenario.ownCarryingTip": "Left empty, the app uses the picked effects above.",
  "scenario.buffs": "Buffs",
  "scenario.debuffs": "Debuffs",
  "scenario.allies": "Allies",
  "scenario.alliesTip": "Left empty, the app uses a full team of 5.",
  "scenario.alive": "Alive",
  "scenario.dead": "Dead",
  "scenario.battleSoFar": "Battle so far",
  "scenario.battleSoFarTip": "Left empty, the app uses the first turn.",
  "scenario.kills": "Kills",
  "scenario.skillUses": "Uses of this skill",
  "scenario.rotation": "Skill rotation",
  "scenario.rotationTip": "The app scores every skill by how often it is cast.",
  "scenario.rotationTipBaseForm":
    "The app scores every skill by how often it is cast in the base form.",
  "scenario.rotationTipAltForm":
    "The app scores every skill by how often it is cast in the alt form.",
  "scenario.rotationBaseForm": "Skill rotation · base form",
  "scenario.rotationAltForm": "Skill rotation · alt form",
  "scenario.rotationBothForms": "Skill rotation · both forms",
  "scenario.rotationFormBothTip": "The champion spends half the turns in each form.",
  "scenario.rotationEvery": "Every {n} {n|one:turn|other:turns}",
  "scenario.rotationRest": "The turns left over",
  "scenario.rotationNoDamage": "No damage",
  "scenario.rotationShare": "{pct}%",
  "scenario.rotationReset": "Back to cooldowns",
  "scenario.rotationLead": "Damage counts each skill by its share of turns.",
  "scenario.rotationPointDefault": "Default: each skill is cast whenever its cooldown allows.",
  "scenario.rotationPointRest": "A1 takes the turns left over.",
  "scenario.rotationPointNoDamage": "A skill without damage still uses its turns.",
  "scenario.rotationPointSlider":
    "Sliders are weights, like “{priority}” on the “{stats}” tab.\nThe % is the share.",

  "scenario.masteries": "Masteries",
  "scenario.masteriesLead": "The app lists the masteries that change damage or eHP.",
  "scenario.masteriesPointStats": "Stat masteries sit in the sheet.\nThey always count.",
  "scenario.masteriesPointRows": "Combat masteries are rows below, each set on its own.",
  "scenario.effectNever": "“{never}”: it adds nothing to the score.",
  "scenario.effectAlways": "“{always}”: it counts on every hit, dealt or taken.",
  "scenario.effectShare": "“{share}”: the share of hits it counts on.",
  "scenario.effectWhen": "A row with a battle condition starts at “{never}”.\nSet how often.",
  "scenario.effectUnscored": "Turn meter, heals and buffs it places are not scored.",
  "scenario.masteriesPointConstant":
    "A row marked constant raises every build alike.\nIt doesn't change which gear wins.",
  "scenario.pickChampionFirst": "Pick a champion first.",
  "scenario.inThisFight": "In this battle",
  "scenario.noMasteryPicks": "No picks change damage or eHP.",

  "scenario.blessingHeading": "Blessing",
  "scenario.blessingLead": "Its combat effect counts like a mastery row.",
  "scenario.blessingPointRank": "Its numbers follow the awakening rank.",
  "scenario.blessingPointSwap": "Pick another blessing or rank to theorycraft it.",
  "scenario.relicHeading": "Relic",
  "scenario.relicLead": "Its stats always count.\nIts effect counts like a mastery.",
  "scenario.relicPointSwap": "Pick another relic or level to theorycraft it.",
  "scenario.relicPointStats": "Its stat lines follow its level.",
  "scenario.grantNoCombatEffect": "Doesn't change damage or eHP.",
  "scenario.relicPointGemstones":
    "Gemstones in the relic add their effects. Each counts like a mastery.",
  "scenario.gemstones": "Gemstones",
  "scenario.gemstonesScoredInstead": "Scored with these gemstones instead of the worn ones.",
  "scenario.gemstonesTheorycraftTip":
    "Scores the gemstones you put in the slots below. Nothing changes in the game.",
  "scenario.gemstoneSlotTip": "Click to pick another gemstone for this slot.",
  "scenario.gemstonesNotRead": "No gemstones read yet. Sync with the game running.",
  "scenario.gemstoneNoSlots": "This relic has no gemstone slots.",
  "scenario.gemstoneSlotsUnknown":
    "The gemstone slots of this relic are not known yet. A sync reads them once a champion on your roster wears one.",
  "scenario.gemstoneLiveArenaOnly": "Counts only in Live Arena.",

  // ── Optimizer: Stats tab ─────────────────────────────────────────────────
  "stats.cardTitle": "Stats",
  "stats.colStat": "Stat",
  "stats.colPriority": "Priority",
  "stats.priorityLead": "Only the ratio between weights matters.",
  "stats.priorityPointDamage":
    "“{damage}” scores the skill pick against the enemy on the “{scenario}” tab.",
  "stats.priorityPointOwned": "Covered stats are grayed.",
  "stats.colMin": "Min",
  // Damage and eHP always count the champion's picked buffs; a stat's box
  // decides whether its Min, Max and Cap do too.
  "stats.minLead": "The lowest this stat may be.",
  "stats.minPointCast": "“{damage}” and “{ehp}” always count the buffs picked under “{effects}”.",
  "stats.minPointBox": "Tick a stat's box and its limits use the value with buffs.",
  "stats.withBuffs": "{stat} with buffs",
  "stats.withBuffsOn": "“{min}”, “{max}” and “{cap}” read this stat with the picked buffs.",
  "stats.withBuffsOff": "“{min}”, “{max}” and “{cap}” read this stat without buffs.",
  "stats.withoutBuffs": "Without buffs: {value}",
  "stats.colMax": "Max",
  // A Min or Max that names a team-mate (F16): the field's menu, its hover
  // and the Results band's facts.
  "rel.menuHeading": "{stat} {bound}",
  "rel.aNumber": "A number",
  "rel.aNumberMinDetail": "Enter the lowest {stat}",
  "rel.aNumberMaxDetail": "Enter the highest {stat}",
  "rel.moreThan": "More than a champion",
  "rel.lessThan": "Less than a champion",
  "rel.moreThanDetail": "{name} keeps more {stat} than the members you tick",
  "rel.lessThanDetail": "{name} keeps less {stat} than the members you tick",
  "rel.everyMate": "All members",
  "rel.everyMinDetail": "Most {stat} in the team, whoever joins later too",
  "rel.everyMaxDetail": "Least {stat} in the team, whoever joins later too",
  "rel.everyMid": "all members",
  "rel.matesMid": "{count} {count|one:member|other:members}",
  "rel.allShort": "All",
  "rel.aloneDetail": "Only in a team. Put the champion in a team to compare with a member.",
  "rel.inTeam": "In the team of {name} · {team}",
  "rel.mateRuns": "Built in this run · {stat} now {value}",
  "rel.mateRan": "Built in this run · {stat} {value}",
  "rel.mateKept": "Kept build · {stat} {value}",
  "rel.mateWorn": "Current gear · {stat} {value}",
  "rel.moreThanMate": "More than {mate}",
  "rel.lessThanMate": "Less than {mate}",
  "rel.pickAnother": "Tick the members it compares with",
  "rel.backToNumber": "Back to a number",
  "rel.backKeepsDetail": "Keeps {value} as the “{bound}”",
  "rel.backClearsDetail": "Leaves the “{bound}” empty",
  "rel.moreBy": "More by",
  "rel.lessBy": "Less by",
  "rel.unitLabel": "Margin counted in",
  "rel.unitPct": "%",
  "rel.titlePending": "{bound}: {mate} {margin}",
  "rel.titleValue": "{bound} {value}",
  "rel.formula": "{mate} {value} {margin}.",
  "rel.formulaHigh": "{mate} {value} {margin}, the highest of {count}.",
  "rel.formulaLow": "{mate} {value} {margin}, the lowest of {count}.",
  "rel.pctFromExtreme": "The percent counts from the member that sets the {bound}.",
  "rel.bothRun":
    "Both run in this team run. The one who runs second must fit the first one's new build.",
  "rel.readNow": "With the {stat} of {mate} now ({value}): {bound} {result}.",
  "rel.fromRun": "From the build of {mate} in this run.",
  "rel.fromKept":
    "{mate} is not searched in this run, so this reads the build kept for them: {value}.",
  "rel.fromWorn": "{mate} is not searched in this run, so this reads their current gear: {value}.",
  "rel.auraNote":
    "Leader auras and blessings that change {stat} at battle start are not counted. The margin is your buffer for them.",
  "rel.cycleDetail": "{loop} can never hold. This relation was set last, so the run ignores it.",
  "rel.loopJoin": " > ",
  "rel.goneDetail": "The {bound} counts as unset until somebody takes this place in the team.",
  "rel.clearsMin": "{value} more than the {bound}",
  "rel.clearsMax": "{value} less than the {bound}",
  "rel.factRun": "{stat} {bound} {value}: {mate} {mateValue} {margin} from this run",
  "rel.factKept": "{stat} {bound} {value}: {mate} {mateValue} {margin} from the kept build",
  "rel.factWorn": "{stat} {bound} {value}: {mate} {mateValue} {margin} from current gear",
  "rel.factRunHigh":
    "{stat} {bound} {value}: {mate} {mateValue} {margin} from this run, the highest of {count}",
  "rel.factRunLow":
    "{stat} {bound} {value}: {mate} {mateValue} {margin} from this run, the lowest of {count}",
  "rel.factKeptHigh":
    "{stat} {bound} {value}: {mate} {mateValue} {margin} from the kept build, the highest of {count}",
  "rel.factKeptLow":
    "{stat} {bound} {value}: {mate} {mateValue} {margin} from the kept build, the lowest of {count}",
  "rel.factWornHigh":
    "{stat} {bound} {value}: {mate} {mateValue} {margin} from current gear, the highest of {count}",
  "rel.factWornLow":
    "{stat} {bound} {value}: {mate} {mateValue} {margin} from current gear, the lowest of {count}",
  "rel.factTheirsRun": "{stat} {bound} {value}: {margin} from {mate} {mateValue} in this run",
  "rel.factTheirsKept":
    "{stat} {bound} {value}: {margin} from {mate} {mateValue} in the kept build",
  "rel.factTheirsWorn": "{stat} {bound} {value}: {margin} from {mate} {mateValue} in current gear",
  "stats.colReachable": "Reachable",
  "stats.reachableTip": "The best value the gear pool can reach.",
  "stats.colCurrent": "Current",
  "stats.colArena": "Arena",
  "stats.arenaInfo":
    "This champion as met in arena battles. Each stat shows its typical value over its range.",
  "stats.arenaNotMet": "Never met in an arena battle.",
  "stats.arenaPointWeight":
    "“{fade}” and “{from}” in Settings decide which battles count and how much.",
  "stats.arenaPointHover": "Hover the name for the sets, blessings and relics they wore.",
  "stats.hideSheet": "Hide the sheet columns",
  "stats.unfoldSheet": "Show where “{current}” comes from:",
  "stats.sheetColumns": "Sheet columns",
  "stats.colBase": "Base",
  "stats.colGearSets": "Gear + sets",
  "stats.colOther": "Other",
  "stats.colCap": "Cap",
  "stats.otherLabel": "Not base stats or gear:",
  "stats.otherGreatHall": "Great Hall",
  "stats.otherArena": "Arena",
  "stats.otherMasteries": "Masteries",
  "stats.otherGuardians": "Faction guardians",
  "stats.otherBlessing": "Blessing",
  "stats.otherRelic": "Relic",
  "stats.otherEmpowerment": "Empowerment",
  "stats.otherAuraArea": "Leader aura and area bonuses",
  "stats.otherScenarioEffects": "Buffs and debuffs picked on the “{scenario}” tab",
  "stats.rowEhp": "eHP",
  // The corpus knows the skill but the language pack never named it — rare,
  // and the row still has to say WHICH skill it is offering.
  "stats.skillUnnamed": "Unnamed skill",
  "stats.ehpBlocked": "eHP already covers HP and DEF.\nSet their priority to 0 first.",
  // The priority slider is disabled because something else already weighs
  // this stat. Each says what owns it and how to get the slider back.
  "stats.priorityOwnedByEhp": "Covered by eHP.",
  "stats.priorityOwnedByDamage": "Covered by “{damage}”.",
  "stats.prioritySaturated": "“{min}” has reached “{cap}”, so the app ignores this priority.",

  // The Enemy column's header names the enemy and leads to the Enemy card.
  "stats.enemyChange": "{enemy} — click for the “{card}” card",
  "stats.enemyChangeTeam":
    "{enemy} — linked to the team: click for the “{card}” card on the “{tab}” tab",
  "stats.thisFight": "This battle",
  "stats.thisFightMid": "this battle",
  // The Enemy card was filled from an archived battle's own opponents.
  "stats.lastBattle": "Last battle",
  "stats.customEnemy": "Custom enemy",
  "stats.tuningUnknownLead": "{stage} tunes its champions at battle start.",
  "stats.tuningUnknownPointFight": "Fight it once for the real numbers.",
  "stats.stageEnemyLeadBoss": "The boss's stats on {stage}.",
  "stats.stageEnemyLeadChampion": "This champion's stats on {stage}.",
  "stats.stageEnemyPointReal": "A plain number is the base stat plus the tuning.",
  "stats.stageEnemyPointCard": "The pick fills the “{enemy}” card.",
  "stats.stageEnemyPointShift":
    "A stat with a + or - sign shows only the tuning, because its base is unknown.",
  "stats.stageEnemyPointDash": "A dash means the stage gives no value.",
  "stats.wholeStagePointOne": "Or pick one champion.",
  "stats.handSetLead": "Entered by hand on the “{scenario}” tab.",
  "stats.handSetPointStates": "A stat left at 0 shows a dash.",

  // The Damage pseudo-stat row.
  "stats.rowDamage": "Damage",
  "stats.damagePartial": "A lower limit.\nSome damage depends on the battle.",
  "stats.damageBlocked": "Damage covers {stats}.\nSet their priority to 0 first.",
  "stats.damageLoadingSkills": "Loading this champion's skills…",
  "stats.damageNoSkill": "No damaging skill to score",
  "stats.damageSkillLoading": "…",
  "stats.damageNoDamagingSkill": "No damaging skill",
  "stats.skillUnscorable": "The Optimizer can't score this skill.",
  // The game's own level list under a skill, and the level the number reads at.
  "stats.skillBookLine": "Level {level}: {what}",
  "stats.skillLevelScored": "Scored at skill level {level} of {max}.",
  "stats.skillLevelScoredNotBooked": "Scored at level {level} of {max}, booked to {booked}.",
  "stats.skillFloor": "The damage shown is a lower limit.",
  // The picker lists the champion's WHOLE kit — both forms of a Mythical,
  // passives included — so the rows that can't be scored say which kind they
  // are rather than going missing.
  "stats.skillPassive": "This skill is passive.",
  "stats.skillNoDamage": "This skill deals no damage.",
  "stats.skillNoAltCapture": "No alt-form stats yet.\nSync with the game running.",
  // A damaging cast whose damage can't be ranked across builds.
  "stats.skillUnresolved": "None of this skill's damage can be computed yet.",
  "stats.skillSinks": "The Optimizer can't rank damage that falls as a stat grows.",
  "stats.skillNonlinear": "The Optimizer can't yet rank how this skill's damage grows with stats.",
  "stats.skillZero": "This skill's damage reads as zero against this enemy.",
  "stats.skillFixed": "No gear changes this skill's damage, so every build deals the same.",
  /** A row of the form NOT on screen says what taking it does. Two whole
   *  sentences rather than one with a {form} placeholder: the rows are never
   *  labelled "alt"/"base" anywhere else (a player knows her own second form
   *  by its skills), so there is no word to slot in. */
  // The crit reading: an ASSUMPTION the run makes about the picked skill,
  // never an edit to the stats on screen. Each button's hover says what the
  // Optimizer then does, in one parallel shape (say
  // the result, not the maths). Always also fills an empty C.RATE Min with
  // 100% — the user sees that land in the row, so the hover leaves it out.
  "stats.damageSkill": "Skill",
  "stats.damageSkillTip":
    "The app computes this skill's damage against the enemy.\n“{rotation}” counts every skill by how often it is cast.",
  "stats.damageSkillNone": "None",
  "stats.damageUnused":
    "This run doesn't use damage yet.\nPick a skill to score it at full priority.",
  "stats.damageUnusedRefused":
    "Skills that scale with {stats} can't be picked while those stats have a priority.",
  "stats.critLabel": "Critical hit",
  "stats.critTip": "How often the app assumes this skill crits.",
  "stats.critNeverTip": "The app assumes this skill never crits.",
  "stats.critAvgTip": "The app assumes this skill crits at the build's {stat}.",
  "stats.critAlwaysTip": "The app assumes this skill always crits, whatever the {stat}.",

  "stats.pickAStage": "Pick a place…",

  // ── Optimizer: Enemy card ────────────────────────────────────────────────
  // The card's title names the Teams page's card too: where a fight is and
  // who is fought there are one thing.
  "enemy.kind.boss": "Boss",
  "enemy.kind.wave": "Wave enemy",
  "enemy.kind.pvp": "PvP champion",
  "enemy.title": "Enemy",
  // The Teams page's card of the same row: what the team is FOR.
  // ── Teams: where a team plays ──────────────────
  "playsAt.title": "Used at",
  "enemy.lead": "Where the battle is and who is fought there.",
  "enemy.pointPlace": "A place means the whole stage and sets the “{area}”.",
  "enemy.pointTeam": "Changing the place here changes the team's place.",
  "enemy.pointEdit": "Click a named enemy in the row to fill in the numbers below.",
  // The one Enemy row (src/enemyRow.tsx) — the Teams page hosts it too.
  "enemy.nowhere": "Nowhere",
  "enemy.kinds": "Kind of place",
  "enemy.starred": "Starred places",
  // Joins the place and the champion on it into the row's second line.
  "enemy.pickedJoin": " · ",
  "enemy.fightHere": "Fight here",
  "enemy.useThisEnemy": "Use this enemy",
  "enemy.opponentCap": "Power cap",
  "enemy.opponentAny": "Any",
  // WHO the numbers describe: chips on the row, the pressed one being what
  // filled the card. A hand edit keeps the chip pressed and marks it.
  "enemy.aChampion": "A champion…",
  "enemy.editedLabel": "{name} (edited)",
  "enemy.def": "DEF",
  "enemy.defTip": "{stat} before any debuffs.",
  "enemy.defDestroyed": "DEF destroyed",
  "enemy.defDestroyedLead": "Enemy DEF destroyed at cast.",
  "enemy.defDestroyedPointShare": "Most skills destroy 15% per cast.",
  "enemy.defDestroyedPointAdds": "Stacks with Decrease DEF and Cruelty.",
  "enemy.cruelty": "Cruelty DEF loss",
  "enemy.crueltyLead": "DEF lowered by Cruelty at cast.",
  "enemy.crueltyPointPerHit": "Each Cruelty hit lowers DEF by ≈4%.",
  "enemy.crueltyPointCap": "Caps at {pct}% on {target}.",
  "enemy.crueltyOnBossMid": "a boss",
  "enemy.crueltyOnThisMid": "this enemy",
  "enemy.hp": "HP",
  "enemy.hpAtCast": "HP at cast",
  "enemy.hpAtCastTip": "Enemy HP when the skill lands.",
  "enemy.level": "Level",
  "enemy.atk": "ATK",
  "enemy.atkTip": "For skills that scale with enemy {stat}.",
  "enemy.spd": "SPD",
  "enemy.spdTip": "The “{stats}” tab shows what beats it.",
  "enemy.res": "RES",
  "enemy.resTip": "The “{stats}” tab shows the {stat} you need.",
  "enemy.acc": "ACC",
  "enemy.accTip": "The “{stats}” tab shows the {stat} you need.",
  "enemy.ignoreDef": "Ignore DEF",
  "enemy.ignoreDefLead": "The share of your DEF the enemy ignores.",
  "enemy.ignoreDefPointSets": "Use 0 for an attacker without Savage-style sets.",
  "enemy.ignoreDefPointLowers": "Lowers every eHP for this battle.",
  "enemy.kind": "Enemy kind",
  "enemy.kindTip": "Decides which bonuses count.",
  "enemy.maxHpCap": "Caps max-HP damage at",
  "enemy.maxHpCapLead": "Bosses cap max-HP damage per hit.",
  "enemy.maxHpCapPointPct": "“{pct}” — usually 10% or 5%.",
  "enemy.maxHpCapPointFlat": "“{flat}” is a number of HP. The Demon Lord caps at 75,000.",
  "enemy.maxHpCapPointOnly": "Only max-HP skills are capped.",
  "enemy.maxHpCapPointZero": "Left empty, there is no cap.",
  "enemy.pctOfMaxHp": "% of max HP",
  "enemy.flatHp": "Flat HP",
  "enemy.foughtIn": "Fought in",
  "enemy.foughtInTip": "Counts dungeon accessory bonuses too.",
  "enemy.dungeon": "Dungeon",
  "enemy.dungeonFollowsPlace": "Set by the place above.",
  "enemy.hits": "Its hits",
  "enemy.hitsTip": "Stalwart, Defiant and Blastproof cut hits on the whole team.",
  "enemy.hitsSingle": "One target",
  "enemy.hitsAoe": "Whole team",
  "enemy.carrying": "Carrying",
  "enemy.carryingTip": "Left empty, the app uses the picked effects above.",
  "enemy.buffs": "Buffs",
  "enemy.debuffs": "Debuffs",
  "enemy.enemiesAlive": "Enemies alive",
  "enemy.enemiesAliveTip": "Left empty, the app uses 5.\nSet 1 for a lone boss.",
  "enemy.hitsSoFar": "Hits so far",
  "enemy.hitsSoFarTip": "Left empty, no hits have landed yet.",
  "enemy.hitsLanded": "Landed on it",
  "enemy.hitsTaken": "Taken from it",
  "enemy.builtInSquishy": "Squishy",
  "enemy.builtInSturdy": "Sturdy",
  "enemy.builtInTanky": "Tanky",

  // ── Optimizer: Sets tab ──────────────────────────────────────────────────
  "sets.procScored": "Counts if you optimize for damage",
  "sets.procUnscored": "Only the stats count",
  "sets.gestureRequireMid": "require · on a lit set: clear",
  "sets.gestureBanMid": "exclude",
  "sets.gestureMenuMid": "its menu: piece count, exclude",
  "sets.gestureRequireLongMid":
    "require this set · on a lit set: clear it. A set with several piece counts asks how many. The line under its icon changes the count.",
  "sets.gestureBanLongMid": "in a set's corner when you point at it: exclude it from the gear pool",
  "sets.gestureMenuLongMid": "its menu: every piece count, clear, exclude",
  "sets.requireOne": "Require this set",
  "sets.changePieces": "Change the piece count",
  "sets.banOne": "Exclude this set",
  "sets.unbanOne": "Stop excluding this set",
  "sets.requiredFits": "{required} of {slots} searched {slots|one:slot|other:slots} required",
  "sets.requiredDoesNotFit":
    "{required} of {slots} searched {slots|one:slot|other:slots} required — doesn't fit",
  "sets.banAll": "Exclude all sets",
  "sets.stateBanned": "✕ excluded",
  "sets.stateRequired": "✓ required",
  "sets.stateRequiredPieces": "✓ {count} {count|one:piece|other:pieces}",
  "sets.notRequired": "Not required",
  "sets.piecesCount": "{count} {count|one:piece|other:pieces}",
  "sets.wearsNow": "Wears now",
  "sets.noCompleteSet": "No complete set",
  "sets.metShare": "{pct}%",
  "arena.metInArena": "Met in arena",
  "arena.metWornDetail": "{pct}% of the builds met in the arena wore it.",
  "sets.metComboInfo": "{pct}% of the builds met in the arena wore these sets.",
  "sets.metComboMenu": "Sets met in arena",
  "sets.useInFirst": "Require in “{alt}”",
  "sets.useInFirstDetail": "Replaces the sets “{alt}” requires.",
  "sets.addAsAlternativeDetail": "Searches these sets as one more alternative.",
  "sets.remove": "Remove",
  "sets.searchPlaceholder": "Search sets…",
  "sets.noMatch": "No set matches",
  "sets.matches": "{count} {count|one:set matches|other:sets match}",
  "sets.addAlternative": "Add alternative",

  // ── Optimizer: Slots tab ─────────────────────────────────────────────────
  "pick.all": "All",
  "pick.none": "None",
  "slots.facetAllMid": "all",
  "slots.facetAnyMid": "any",
  "slots.facetCurrentMid": "current",
  "slots.facetNoneMid": "none",
  "slots.ascendNone": "No ascension",
  "slots.ascendNoneTip": "Scores the pieces as if never ascended.",
  // The shortened facet value — the full list is on the hover plate.
  "slots.facetCount": "{n} of {total}",
  // A tile's facet names, over the value each one sets. Sentence case like
  // every other field label; short, because a tile is small.
  "slots.facetMain": "Main stat",
  "slots.facetAscend": "Ascension",
  "slots.title": "Slots & Ascension",
  "slots.pointModes": "Pick for each slot: search, keep the worn piece or leave it empty.",
  "slots.pointAscend": "For ascension, the app counts the best ticked stat of each piece.",
  // A locked accessory names whichever requirement binds.
  "slots.unlocksAtBoth": "Unlocks at {rank}★ + ascension {ascension}",
  "slots.unlocksAtRank": "Unlocks at {rank}★",
  "slots.unlocksAtAscension": "Unlocks at ascension {ascension}",
  "slots.modeSearch": "Search",
  "slots.modeKeepWorn": "Keep worn",
  "slots.modeEmpty": "Empty",
  // The mode icons are icon-only, so each carries its name and what it does.
  "slots.mainsTitle": "{slot} — allowed main stats",
  "slots.mainsTip": "“{slot}” allows every main stat the game permits.",
  "slots.ascendTitle": "{slot} — ascension stats to try",
  "slots.ascendLead": "The app uses the best ticked stat of each piece.",
  "slots.ascendPointNone": "With none ticked, the app uses the real ascension.",

  // ── Optimizer: Gear pool card ────────────────────────────────────────────
  "pool.title": "Gear pool",
  "pool.lead": "Which pieces this run may put on the champion.",
  "pool.note": "The gear the champion wears is always in the gear pool.",
  "pool.pointUnequipped": "Unequipped gear is always in the gear pool.",
  "pool.pointCannotWear": "Pieces the champion cannot wear are never in the gear pool.",
  // How the queue's held pieces reach this card's pool — every case, one
  // line each. The rules live in `ledgerFor`.
  "pool.queueLabel": "In the queue:",
  "pool.queueOrder":
    "The app runs the entries from top to bottom.\nA higher entry gets its pieces first.",
  "pool.queueReserving":
    "In a gear group, the app leaves out pieces the group's other entries keep.",
  "pool.queueBelow": "An entry lower in the queue keeps no pieces until the app runs it.",
  "pool.queueAside":
    "An entry set aside still keeps its pieces, so higher entries cannot use them.",
  "pool.queueFree": "An entry in Solo can use any piece, even a kept one.",
  "pool.queueTeam": "Members of one team never share a piece, in Solo or in a gear group.",
  "pool.queueHeld": "An entry keeps the pieces of its top builds or of the builds you picked.",
  "pool.queueRerun": "When you run an entry again, the app first releases the pieces it kept.",
  "pool.queueWorn": "A queued champion's worn gear stays theirs only after their entry keeps it.",
  "pool.othersGear": "Other champions' gear",
  "pool.othersGearLead": "The gear pool includes the pieces other champions wear.",
  "pool.othersGearPointEquip":
    "When you equip the build, the app takes those pieces off the champions who wear them.",
  "pool.othersGearPointNarrow": "Use the rows below to leave some champions' gear out.",
  "pool.excludedChampions": "Excluded champions",
  "pool.excludedChampionsEmpty": "none",
  "pool.protectTags": "Protect tags",
  "pool.protectTagsLead": "The app leaves out the gear of champions with these tags.",
  "pool.protectTagsDisabled": "Turn on “{othersGear}” first.",
  "pool.protectTagsEmpty": "none",
  "pool.protect": "Protect",
  "pool.protectTeams": "Protect teams",
  "pool.protectTeamsLead": "The app leaves out the gear these teams have saved.",
  "pool.protectTeamsEmpty": "none",
  "pool.onlyTaggedGear": "Only use tagged gear",
  "pool.onlyTaggedEmpty": "off",
  "pool.useOnly": "Use only",
  "pool.neverTaggedGear": "Never use tagged gear",
  "pool.neverTaggedEmpty": "none",
  "pool.neverUse": "Never use",
  "pool.inboxGear": "Unclaimed Inbox gear",
  "pool.inboxLead": "{count} unclaimed {count|one:piece|other:pieces} in your Inbox.",
  "pool.inboxPointOn": "Inbox pieces are in the gear pool too.\nClaim a piece before you equip it.",
  "pool.excludeSelected": "Exclude champions",

  // ── Optimizer: Upgrades card ─────────────────────────────────────────────
  "upgrades.title": "Upgrades",
  "upgrades.level16": "Assume level 16",
  "upgrades.level16Tip": "The score takes main stats at level 16.",
  "upgrades.maxAscension": "Assume max ascension",
  "upgrades.maxAscensionTip":
    "The score takes each piece's ascension stat at the top its rank allows.",

  // ── Optimizer: Pieces tab ────────────────────────────────────────────────
  "pieces.title": "Pieces for this run",
  "pieces.theorycraftTip": "“{glyphs}” and ascension picks count here.",
  "pieces.pointBeaten":
    "Another piece is at least as good on every relevant stat.\nRelevant stats are the ones that count for this champion's score.",
  "pieces.needCapture": "No stats yet. Sync with the game running.",

  // ── Optimizer: combat-effect rows ────────────────────────────────────────
  "effects.needs": "Needs: {what}",
  "effects.needEnemyKindMid": "pick the enemy kind (“{card}” card)",
  "effects.needSkillMid": "pick the skill to score",
  "effects.needHpAtCastMid": "set HP at cast",
  "effects.unreadableCounter": "Reads a battle counter the app can't see yet",
  "effects.nothingInScenario": "No effect on damage or eHP.",
  "effects.whatIgnoresDef": "Ignores {pct}% of the enemy's DEF",
  "effects.whatDamageMult": "+{pct}% damage",
  "effects.whatRider": "+{amount} bonus damage",
  "effects.whatTakenLess": "Takes {pct}% less damage (eHP)",
  "effects.whatJoin": " · ",
  "effects.whatTakenMore": "Takes {pct}% more damage (eHP)",
  "effects.whatIgnoreCut": "Enemy Ignore DEF {pct}% weaker (eHP)",
  "effects.whatStat": "+{amount} {stat}",
  "effects.whatStatShare": "+{share} of {stat}",
  "effects.whatStatShareOf": "+{share} of {from} as {stat}",
  "effects.whatRiderShare": "Bonus damage of {share} {stat}",
  "effects.whatGateAbove": "{what} while {stat} is above {amount}",
  "effects.whatGateBelow": "{what} while {stat} is below {amount}",
  "effects.whatGateAtLeast": "{what} while {stat} is at least {amount}",
  "effects.whatGateAtMost": "{what} while {stat} is at most {amount}",
  "effects.whatFullStacks": "{what} · at full stacks",
  "effects.lineAlways": "Every hit: {what}",
  "effects.lineShare": "{pct}% of hits: {what}",
  "effects.lineNever": "Not counted. It would add {what}.",
  "effects.ex.colShare": "On a share of hits",
  "effects.ex.conditionWhat": "+8% damage to targets under 40% HP",
  "effects.ex.conditionAlways": "Every hit deals 8% more.",
  "effects.ex.conditionShare": "40% of hits deal 8% more.",
  "effects.ex.chanceWhat": "50% chance to ignore 25% DEF",
  "effects.ex.chanceAlways": "Every hit ignores 25% DEF.",
  "effects.ex.chanceShare": "50% of hits ignore 25% DEF.",
  "effects.ex.takenWhat": "5% less damage from AoE hits",
  "effects.ex.takenAlways": "Every hit taken is 5% weaker.",
  "effects.ex.takenShare": "30% of hits taken are 5% weaker.",
  "effects.ex.stacksWhat": "+5% per debuff placed, up to 30%",
  "effects.ex.stacksAlways": "Every hit deals 30% more.",
  "effects.ex.stacksShare": "20% of hits deal 30% more.",
  "effects.ex.countWhat": "+5% damage per dead ally, counted in “{own}”",
  "effects.ex.countAlways": "Every hit deals 5% more per dead ally.",
  "effects.ex.countShare": "50% of hits deal 5% more per dead ally.",
  "effects.modeNever": "Never",
  "effects.modeAlways": "Always",
  "effects.modeShare": "%",
  "effects.constantUnchanged": "Constant — ranking unchanged",

  // The effect picker.
  "effects.kindBuffMid": "buff",
  "effects.kindDebuffMid": "debuff",
  "effects.detailPending": "Carried as a {kind}.\nThe app has not read its effect yet.",
  "effects.detailCountedOnly": "Carried as a {kind} only.",
  "effects.detailNeutral": "Carried. Neither a buff nor a debuff.",
  "effects.detailEhpTaken": "Counts in eHP.",
  "effects.detailDamageTaken": "Counts in damage.",
  "effects.detailCrit": "Counts toward crit.",
  "effects.detailOwnDef": "Counts in damage and eHP.",
  "effects.detailOwnStat": "Counts in damage.",
  "effects.detailEnemyStat": "Counts in damage.",

  "effects.rowLabel": "Effects",
  "effects.leadOwn": "The buffs and debuffs the champion has when they cast.",
  "effects.leadEnemy": "The buffs and debuffs the enemy has when the champion casts.",
  "effects.pointStrength": "Click an effect to set its strength.",
  "effects.pointCounts": "Every effect you pick counts as carried.",
  "effects.ownEmpty": "none",
  "effects.enemyEmpty": "none",
  "effects.changeStrength": "Click to change its strength.",
  "effects.buffs": "Buffs",
  "effects.debuffs": "Debuffs",
  "effects.other": "Other",
  "effects.noMatch": "No effect matches.",
  "effects.carried": "{name} carried",
  "effects.nameWithNote": "{name} ({note})",

  // ── Optimizer: Aura & area card ──────────────────────────────────────────
  "aura.cardTitle": "Aura & area",
  "aura.cardLead": "The leader's aura and your account's area bonuses add to the champion's stats.",
  "aura.cardPointAura": "“{aura}” lists your leader's bonuses.",
  "aura.cardPointArea": "“{area}” sets which account bonuses count.",
  "aura.rowLabel": "Aura",
  "aura.rowLead": "The leader's aura in % of base stats. ACC and RES are flat points.",
  "aura.rowEmpty": "none",
  "aura.changeStrength": "Click to change its strength.",
  "aura.removeLineMid": "the {stat} aura",
  "aura.pickerTitle": "Aura",
  "aura.noneValue": "None",

  // ── A champion's OWN aura (roster column + hover plate) ──────────────────
  "aura.ownLabel": "Aura",
  "aura.scope": "({scope})",
  "aura.colTip": "This champion's own aura.",
  "aura.fromLeader": "From a leader",
  "aura.pickLeader": "Pick a leader",
  "aura.fromTeamLeader": "From {name}, the leader",
  "aura.teamLeaderLead": "Fill from the aura of this team's leader.",
  "aura.leaderLead": "Fill from a champion's aura.",
  "aura.leaderPointScope": "The app fills only lines that reach this champion.",
  "aura.leaderPointReplace": "The new lines replace the current ones.",
  "aura.leaderNoneApply": "{name}'s aura doesn't reach this champion.",
  "aura.leaderHasNone": "{name} has no aura.",
  "aura.filledFrom": "Filled from {name}.",
  "aura.filledFromPartly": "Filled from {name}. Flat lines are left out.",
  "aura.leaderFlatOnly": "Flat auras can't be used here.",
  "area.label": "Area",
  "area.pointStageSets": "Picking a place sets this.",
  "area.notSet": "Not set",
  "area.followsPlace": "Comes from the place on the “{card}” card.",
  "area.bonuses": "Area bonuses",
  "area.bonusesLead": "Your account's bonuses in this area.",
  "area.bonusesPointGreyed": "Gray numbers came from the game.",
  "area.bonusesPointTyped": "Enter a new number to change it.",
  "area.pickAreaFirst": "Pick the area above first.",
  "area.useReadValues": "Use the numbers from the game",
  // The second stat column on a champion card: the same champion with this
  // place's area bonuses added.
  "area.withBonusHere": "With {area} bonuses",
  // The hover on a card's second-column eHP: who that number is against.
  "area.hereTip":
    "The app scores this against the enemies on this stage, with the area bonuses added.",

  // ── Optimizer: Glyph floors ──────────────────────────────────────────────
  "glyphs.title": "Glyph floors",
  "glyphs.allFloorsTip": "Every stat is a floor.",
  "glyphs.allExactTip": "Every stat is exact.\nAn empty box means no glyphs.",
  "glyphs.allFloors": "All floors",
  "glyphs.allExact": "All exact",
  "glyphs.pointEmpty": "An empty box uses the real glyphs.",
  "glyphs.pointValue": "With a value, every piece counts as glyphed to at least that value.",
  "glyphs.pointExact": "“{exact}” uses exactly this value.\nWith an empty box it means no glyphs.",
  "glyphs.note": "Crit substats take no glyphs.\nShaded values need a rarer glyph.",
  "glyphs.bandTip": "Above {normal} needs a rarer glyph.",
  "glyphs.exact": "Exact",
  "glyphs.clearFloor": "Clear this stat's floor",
  "glyphs.resetFloor": "Reset floor",

  // ── Optimizer: run status band ───────────────────────────────────────────
  "run.staleGear": "Gear or champion stats changed since this run. Run again to match.",
  "run.staleSettings": "Settings changed since this run. Run again to match.",
  "run.staleBoth": "Gear, stats and settings changed since this run. Run again to match.",
  "run.ranAt": "Ran {when}",
  "run.poolPieces": "{count} {count|one:piece|other:pieces} searched",
  "run.factJoin": " · ",
  // The share of the combinations a stopped run proved — a footnote fact; the
  // caveat it implies is the line's hover.
  "run.settledShare": "Settled {share}",
  "run.settledCaveat": "A better build may exist that the run did not search.",
  "run.factCancelled": "Stopped before it finished",
  "run.searchingFirst": "Searching…",
  "run.noResultsYet": "No results yet. The current gear is shown.",
  "run.stillSearching": "Still searching — best builds so far.",
  "run.cancelled": "Stopped — best builds so far.",
  "run.converged": "Finished — no better build was found.",
  "run.finished": "Finished — all combinations searched.",
  // Both endings, when the top build does not beat the gear already worn:
  // the reference row outranks the table, so the line says that instead of
  // claiming a result. The complete one is a real answer — the current gear
  // IS the best this pool can do — the settled one only means it stopped
  // early, so it says "yet".
  "run.noneBeatWorn": "Finished. The current gear is still the best.",
  "run.noneBeatWornComplete": "Finished. The current gear is the best build.",

  // ── Optimizer: Results tab ───────────────────────────────────────────────
  "results.pickChampion": "Pick a champion.",
  "results.buildsTitle": "Builds",
  "results.alternativesRanked":
    "{count} {count|one:alternative|other:alternatives}, ranked together",
  "results.groupByAlternative": "Group by alternative",
  "results.colFrom": "From",
  "results.colScore": "Score",
  "results.scoreEhpTip": "eHP relative to the best build.",
  "results.scoreDamageTip": "Damage relative to the best build.",
  "results.colSets": "Sets",
  "results.colEhp": "eHP",
  "results.anomTaken": "Anomalous substats lower the damage taken in this battle:",
  "results.anomDealt": "Anomalous substats raise the damage dealt in this battle:",
  "results.colIgnoreDef": "Ignore DEF",
  "results.colDamage": "Damage",
  "results.damageTip":
    "The picked skill's damage against the enemy.\nWithout a damage priority, against the enemy in Settings.",

  // THE HELD BUILD and the contested-gear marks. The
  // queue runs in order and each entry picks over what the ones above it
  // left, so a build can name gear the queue has already promised elsewhere.
  // The mark says who, the hold says "this one is hers".
  "results.colHold": "Keep",
  "results.holdThis": "Keep its gear from the rest of the queue.",
  "results.holdThisOther": "Keep this build too.",
  "results.holdRelease": "Kept — click to release",
  "results.holdInert": "Only an entry in a gear group keeps pieces back from the others.",
  "results.holdNothing": "No gear to keep.",
  "results.holdNoEntry": "Not in the queue.",
  "results.heldEarlier": "Gear kept by {name} earlier in the queue",
  "results.heldLater": "Gear kept by {name} later in the queue",
  "results.heldEarlierMany": "Gear kept by earlier entries",
  "results.heldLaterMany": "Gear kept by later entries",
  // A SET-ASIDE holder binds wherever it sits: it is
  // not going to run, so what it holds is off the table for everyone.
  "results.heldAside": "Gear kept by {name} (set aside)",
  // A TEAM-MATE's hold: her place is in the team's order, not the queue's.
  "results.heldMateEarlier": "Gear kept by {name} before them in the team",
  "results.heldMateLater": "Gear kept by {name} after them in the team",
  "results.heldAsideMany": "Gear kept by set-aside entries",

  // ── Optimizer: build detail ──────────────────────────────────────────────
  "build.tagChampion": "Tag champion",
  "build.tagChampionNone": "No champion to tag.",
  "build.tagGear": "Tag gear",
  "build.tagGearNoneWorn": "No gear to tag.",
  "build.tagGearNoneBuild": "No pieces to tag.",
  "build.tag": "Tag",
  "results.wornBuild": "Current gear",
  "results.wornBuildDetail": "The champion wears this build now.",
  // The team's saved gear as it stood before it was first saved over while
  // the champion is in the run queue: by a run (Save each best build as
  // saved gear) or by the user.
  "results.colSavedBefore": "Saved before",
  "results.savedBeforeGear": "Saved gear of {team} before it changed",
  "results.savedBeforeDetail":
    "The team's saved gear changed while this champion was in the run queue. This is the gear saved before.",
  // The press that hides a reference row beside the ranking.
  "results.hideRow": "Hide this row",
  "results.hideWornDetail": "It comes back when this champion's gear changes.",
  "results.hideSavedBeforeDetail":
    "The gear saved before is let go. The next change in the run queue shows the gear saved until then.",
  // A saved piece was sold since: its last known stats stand in for it.
  "results.savedGone":
    "{count} of these pieces are no longer on the account. The numbers still count them.",
  // The Pieces card's own "Save to team" — it records the BUILD, which may
  // not be on her yet, so it does not say "what just went on" the way the
  // equip dialog's press does.
  "build.saveToTeamTip": "This build becomes {name}'s saved gear.",
  "build.equipOnChampion": "Equip",
  "build.tryFittingOnChampion": "Try on",
  "build.imaginedAscension":
    "{count} {count|one:piece is|other:pieces are} scored with an ascension they don't have.",
  "build.hanging": "Putting {count} {count|one:piece|other:pieces} in {name}’s Fitting Room…",
  // The game's own screen is the Fitting Room, so that is the only name for
  // it here — "the rack" was ours and a player never meets it.
  "build.rackAll":
    "{count|one:The|other:All} {count} {count|one:piece is|other:pieces are} in the Fitting Room.",
  "build.rackSomeKept":
    "{staged} new {staged|one:piece|other:pieces} in the Fitting Room, {kept} already worn.",
  "build.rackPartial":
    "{staged} of {wanted} {wanted|one:piece|other:pieces} {staged|one:is|other:are} in the Fitting Room.",
  // No `#{id}` on screen (docs/ui-rules.md: a name is words, an id is evidence).
  // The game hands back a reason and nothing else, so the line says what
  // happened and lets the reason speak.
  "build.skippedPiece": "One piece stayed off: {reason}",
  // wording-allow: Equip is the game's own button in its Fitting Room.
  "build.nothingEquipped":
    "Nothing is equipped yet. To equip this build, click Equip in the game's Fitting Room.",
  "build.close": "Close",
  "build.thisChampionMid": "this champion",

  // ── Settings: install paths ──────────────────────────────────────────────
  "path.notFound": "Not found",
  "path.autoDetect": "Auto-detect",
  "path.browse": "Browse…",
  "path.checking": "Checking…",
  "path.foundExplicit": "Found.",
  "path.foundAuto": "Found automatically: {resolved}",
  "path.looksIn": "Looks in: {where}",

  // ── Settings: Game & launch ──────────────────────────────────────────────
  "settings.everySetting": "Every setting",
  "settings.everySettingMid": "every setting",
  "settings.gameLaunch": "Game & start",
  "settings.launchMode": "How the game starts",
  "settings.launchInject": "Normal (default)",
  // wording-allow: the dev-only start choice keeps its real name
  "settings.launchDoorstop": "Doorstop (dev only)",
  "settings.gameFolder": "Game folder",
  "settings.gameFolderTip": "The folder with Raid.exe.\nWhen it is empty, the app finds it.",
  "settings.plariumPlay": "Plarium Play",
  "settings.plariumPlayTip":
    "The Plarium Play launcher.\nWhen it is empty, the app uses the usual install.",
  "settings.runtimeBundle": "Connection files",
  "settings.updates": "Updates",
  "settings.updatesAuto": "Look for new versions",
  "settings.updatesAutoLead":
    "The app looks when it starts and every 6 hours.\nIt sends nothing about you or your account.",
  "settings.updatesNow": "Check now",
  "settings.updatesChecking": "Checking …",
  "settings.updatesNone": "You have the newest version.",
  "settings.updatesNever": "Not checked yet.",
  "settings.updatesOut": "Version {version} is out.",
  // A newer version of the app: Home's card, the header's button.
  "update.title": "{app} {version} is out",
  "update.install": "Install and restart",
  "update.installing": "Installing … The app closes and starts again.",
  "update.loading": "Loading the new version … {pct}%",
  "update.waits": "The new version is ready. It installs when nothing is running any more.",
  "update.restartsNote": "The app closes, installs the new version and starts again.",
  "update.later": "Later",
  "update.skip": "Skip this version",
  "update.pill": "Update",
  "update.pillTip": "Version {version} is out. A click shows it on {home}.",
  "settings.launchAuto": "Start the game with the app",
  "settings.launchAutoNote": "If the game already runs, the app attaches to it.",

  // ── Settings: Game connection ────────────────────────────────────────────
  "settings.gameConnection": "Game connection",
  "settings.gameConnectionTip": "A change works after you restart the app.",
  "settings.gameNames": "Game names",
  "settings.gameNamesTip":
    "The game names champions, skills, gear sets, effects and places in its own language.\nThe app reads those names once per language and again after a game update. Until then it shows English names.",
  "settings.gameNamesShown": "Names in {language}, read {when}",
  "settings.gameNamesNone": "English names until the app reads the game",
  "settings.gameNamesReading": "Reading names: {done} of {total}",
  "settings.gameNamesRead": "Read names again",
  "settings.bridgePort": "Connection port",

  // ── Settings: Sellfile Creator ───────────────────────────────────────────
  "settings.creator": "Sellfile Creator",
  "settings.creatorTip": "The creator builds sellfiles from your gear.",
  "settings.creatorShow": "Show in the sidebar",
  "settings.creatorSimple": "Open it simplified",
  "settings.creatorSimpleNote": "It takes effect the next time the creator opens.",
  "settings.creatorAuto": "Load it at startup",
  "settings.creatorAutoLead": "The creator is ready when you first open it.",
  "settings.creatorAutoNeedsShow": "Turn on the sidebar entry first.",
  "settings.agent": "Agent access",
  "settings.agentTip": "Lets an AI agent drive the app.",
  "settings.agentEnable": "Let agents drive {app}",
  "settings.agentEnableLead": "Works with Claude Code, Cursor, VS Code, Codex and the chat window.",
  "settings.agentEnableNote": "Agents can only read until you allow more below.",
  "settings.agentListening": "Listening on {url}",
  "settings.agentOff": "Off",
  "settings.agentPort": "Port",
  "settings.agentPortTip": "No restart needed.",
  "settings.agentToken": "Password",
  "settings.agentTokenTip": "Every agent sends this password when it connects.",
  "settings.agentRegenerate": "Make a new one",
  "settings.agentRegenerateTitle": "Make a new password?",
  "settings.agentRegenerateDetail":
    "Agents using the old one stop working.\nGive them the new one.",
  "settings.agentCopied": "Copied",
  "settings.agentSetup": "Copy settings for",
  "settings.agentSetupTip": "Copies everything that agent needs, including the password.",
  "settings.agentSetupWhere": "Goes in {where}",
  "settings.agentWrite": "Change my work",
  "settings.agentWriteLead": "Agents may change configs, teams, tags and settings.",
  "settings.agentWriteNote": "The app asks you before it deletes anything.",
  "settings.agentGame": "Act in the game",
  "settings.agentGameLead": "Agents may sell, equip, open game screens and start battles.",
  "settings.agentGameNote": "The app asks you before each action.",
  "settings.agentInspect": "Read the game directly",
  "settings.agentInspectLead": "Agents may read inside the running game.",
  "settings.agentChat": "Chat window",
  "settings.agentChatLead": "A model that drives the app.",
  "settings.agentChatNote": "The switches above decide what it may do.",
  "settings.agentNeedsOn": "Turn on agent access first.",
  "settings.creatorFeed": "Feed the creator",
  "settings.creatorFeedLead": "The app sends your gear to the creator from startup.",
  "settings.creatorFeedNote": "No restart needed.",
  // ── The creator's own page ───────────────────────────────────────────────
  "sfc.notInstalled": "Not installed with this build.",

  "settings.creatorReset": "Reset the creator",
  "settings.creatorResetAction": "Reset",
  "settings.creatorResetTitle": "Reset the creator?",
  "settings.creatorResetDetail": "The app deletes its accounts, saved work and settings.",
  "settings.creatorResetDone": "The creator was reset.",
  "settings.creatorResetEmpty": "The creator had nothing saved.",
  "settings.creatorResetFailed": "The creator could not be reset.",

  "settings.feedOutside": "Allow a creator opened in a browser",
  "settings.feedOutsideDetail":
    "For a Sellfile Creator you open yourself as a file.\nWhile this is on, a web page in your browser could connect too. It could read your gear and replace your sellfile.",
  "settings.feedPort": "Feed port",
  "settings.feedPortTip": "No restart needed.",
  "settings.feedOtherPort": "The feed is on another port",

  // ── Settings: Champion stats ─────────────────────────────────────────────
  "settings.championStats": "Champion stats",
  "settings.championStatsTip": "How champion stats show outside the “{page}” page.",
  "settings.ehpAgainst": "Show eHP against",
  "settings.ehpAgainstLead": "The Ignore DEF of the attacker that eHP assumes.",
  "settings.accuracyFor": "ACC shown for",
  "settings.accuracyForLead": "Pick the hit chance the app works out the shown ACC for.",
  "settings.resistanceFor": "RES shown for",
  "settings.resistanceForLead": "Pick the resist chance the app works out the shown RES for.",

  // ── Settings: Champion lists ─────────────────────────────────────────────
  "settings.arena": "Arena",
  "settings.arenaTip": "How arena steps work out their win chances from your past battles.",
  "settings.arenaFade": "Old battles count less",
  "settings.arenaFadeLead":
    "Each battle counts half as much after this many days. This weighs the win chances and an enemy's typical stats.",
  "settings.arenaFadeNever": "Never",
  "settings.arenaDays": "{n} {n|one:day|other:days}",
  "settings.arenaFrom": "Learn from",
  "settings.arenaFromLead":
    "Older battles stop counting.\nChampion card averages and the Optimizer's stats read only these battles.\nThe “{page}” page still shows them, by its own period.",
  "settings.arenaFromAll": "All battles",
  "settings.arenaRegear": "New gear at",
  "settings.arenaRegearUnit": "% power change",
  "settings.arenaRegearLead":
    "When an enemy's power changed this much since you met them, the app assumes new gear.",
  "settings.arenaRegearPointAvoid": "An enemy you avoid after a loss is tried again at once.",
  "settings.arenaRegearPointWin": "A win against them is no longer remembered.",
  "settings.arenaMeta": "Meta changed on",
  "settings.arenaMetaLead":
    "Battles from before the day the arena meta changed count less.\nSo do the wins, enemy gear and Live Arena bans they taught.\nLeave it empty to count every battle in full.",
  "settings.arenaMetaShare": "Older battles count",
  "settings.arenaMetaShareUnit": "% of their weight",
  "settings.arenaMetaShareLead":
    "A battle from before the meta changed counts this share of its weight. At 0% it stops counting.",
  "settings.search": "Search settings…",
  "settings.battleModel": "Best move",
  "settings.battleModelTip": "Best move pre-plays every skill cast on a copy of the battle.",
  "settings.battleModelPointWin":
    "Best move casts the skill that wins fastest.\nWithout a win, it casts the skill that leaves the most winnable battle state.",
  "settings.battleModelPointTime":
    "The weights count only when the app stops trying before the battle has ended.",
  "settings.battleModelPointBoard":
    "The app multiplies each weight by its value in the battle state and adds them up.",
  "settings.battleModelPointLearn":
    "The weights start from built-in values.\nYour battles reshape them.",
  "settings.bestBudget": "Time per turn",
  "settings.bestBudgetPve": "Time per turn in PvE",
  "settings.bestBudgetLead":
    "How long Best move tries skill casts each PvE turn. From {min} to {max} {max|one:second|other:seconds}.\nWhen it plays for the most damage, this limit does not count.",
  "settings.bestBudgetDamageLead":
    "How long Best move tries skill casts each turn when it aims for the most damage. From {min} to {max} {max|one:second|other:seconds}.",
  "settings.bestBudgetCoop":
    "At the Abyss Devourer it aims for the most damage. It stops {margin} {margin|one:second|other:seconds} before the turn clock runs out. Least depth does not hold there.",
  "settings.bestSecondsUnit": "s",
  "settings.bestMinDepth": "Least depth",
  "settings.bestMinDepthLead":
    "Best move tries every skill cast of yours this many turns ahead, even past “{time}”.\nEach turn more takes about four times as long.",
  "settings.bestMaxDepth": "Most depth",
  "settings.bestMaxDepthLead":
    "Best move looks no further than this many turns of yours, even with time left.\nWhen the field is empty, it looks as far as “{time}” allows.\nA lower number makes each turn faster.",
  "settings.bestMaxDepthEmpty": "As time allows",
  "settings.bestDepthUnit": "turns",
  "settings.bestLeaf": "Look further with",
  "settings.bestLeafLead":
    "After the last turn it looks at, the app plays a few more turns.\nTheir damage counts too, so a buff or debuff that pays off later still counts.\nEach turn more leaves less time to look deep.",
  "settings.bestLeaf.none": "Nothing",
  "settings.bestLeaf.greedy": "Best skill",
  "settings.bestLeaf.ai": "Auto battle",
  "settings.bestLeafN": "Look further by",
  "settings.bestLeafNLead":
    "With “{best}”, the app plays this many of your turns with the most damaging skill cast.\nWith “{auto}”, the game's Auto plays this many battle turns for every unit.",
  "settings.bestLeafNTurnsUnit": "turns",
  "settings.bestLeafNBattleUnit": "battle turns",
  "settings.bestScore": "Rank by",
  "settings.bestScoreLead":
    "“{dealt}” counts the damage your champions deal in the turns looked at.\n“{end}” adds what that pace would deal until the battle's turn limit.\n“{pace}” counts the damage beyond the team's own pace in the same battle time.",
  "settings.bestScore.dealt": "Damage dealt",
  "settings.bestScore.expected": "Damage by the end",
  "settings.bestScore.pace": "Damage over the team's pace",
  "settings.bestFollow": "Casts per search",
  "settings.bestFollowLead":
    "Best move plays this many skill casts of what it found, then looks again. Higher numbers make turns faster but less careful.\nWith “{fromEnd}” it plays all but that many, at least 1.",
  "settings.bestCastsUnit": "skill casts",
  "settings.bestFollowFromEndUnit": "from the end",
  "settings.bestCut": "Skip hopeless casts",
  "settings.bestCutLead":
    "Best move drops skill casts that can't catch the best one found so far.\nIt can drop a buff or debuff that pays off late. A higher number drops fewer of them.",
  "settings.bestCutEmpty": "Off",
  "settings.bestCutOnlyDealt": "Only with “{dealt}”.",
  "settings.bestDamageOnly":
    "The settings below count only when “{best}” aims for the most damage.",
  "settings.bestPlaysBy": "Best move plays by",
  "settings.bestPlaysByLead":
    "“{brain}” looks for damage by the one picked here. Its menu picks one too.",
  "settings.bestSetupAdd": "Add a copy",
  "settings.bestSetupAddDetail": "A copy of the one in use, to change",
  "settings.bestSetupName": "Name",
  "settings.bestSetupInUseTab": "{name} · in use",
  "settings.bestSetupFixed":
    "These come with the app and can't be edited. “{add}” makes one you can change.",
  "settings.bestSetupInMenu": "In the menu",
  "settings.bestSetupInMenuTip": "When off, the menu of “{brain}” leaves it out.",
  "settings.bestSetupRemove": "Remove",
  "bestSetup.quick": "Quick",
  "bestSetup.deep": "Deep",
  "settings.searchTree": "Record Best move trees",
  "settings.searchTreeDetail":
    "Keeps how Best move picked each turn with its battle.\nOpen them from that battle on the “{page}” page.",
  "settings.searchTreeOpen": "Open the tree",
  "settings.searchTreeDeeper": "Look deeper for trees",
  "settings.searchTreeDeeperDetail":
    "Turns take much longer.\nEach look for damage runs again without the time limit, one level deeper.\nThe tree shows what the time cut off.",
  "searchTree.windowTitle": "{app} — Search tree",
  "searchTree.empty":
    "No search recorded yet. Turn on “{record}” in Settings and let Best move play a turn.",
  "searchTree.loading": "Reading…",
  "searchTree.noneHere": "Best move kept no trees for this battle.",
  "searchTree.oldFormat": "This tree cannot be shown. The next Best move turn records a new one.",
  "searchTree.pickFight": "Pick a battle",
  "searchTree.older": "Older search",
  "searchTree.newer": "Newer search",
  "searchTree.head": "Turn {turn}: {actor}, {when}",
  "searchTree.settings":
    "{seconds} s a turn · least depth {min} · most {max} · past the depth {leaf} {leafN} · rank by {score}",
  "searchTree.winSettings": "{seconds} s a turn · played to the end to win",
  "searchTree.levels": "Depths",
  "searchTree.level": "Depth {depth}",
  "searchTree.answered": "Played",
  "searchTree.levelInfo": "{casts} skill {casts|one:cast|other:casts} tried in {seconds} s.",
  "searchTree.zoomHint": "Ctrl + wheel zooms.",
  "searchTree.openAll": "Open all",
  "searchTree.closeAll": "Close all",
  "searchTree.open": "Open",
  "searchTree.close": "Close",
  "searchTree.skill": "{slot}: {skill}",
  "searchTree.col.cast": "Skill cast",
  "searchTree.col.turn": "Turn",
  "searchTree.col.dealt": "Dealt",
  "searchTree.col.sum": "Line so far",
  "searchTree.col.leaf": "Past the depth",
  "searchTree.col.worth": "Worth",
  "searchTree.col.end": "End",
  "searchTree.state.won": "Won on turn {turn}",
  "searchTree.state.lost": "Lost on turn {turn}",
  "searchTree.state.stopped": "Stopped",
  "searchTree.stop.cap": "Turn limit reached",
  "searchTree.stop.budget": "Move limit reached",
  "searchTree.stop.overtaken": "Another look took over",
  "searchTree.stop.stopped": "Could not play on",
  "searchTree.stop.error": "Failed",
  "searchTree.state.leaf": "Depth reached",
  "searchTree.state.end": "Battle over",
  "searchTree.state.cut": "Skipped",
  "searchTree.state.refused": "Not taken",
  "searchTree.state.time": "Out of time",
  "searchTree.state.inner": "",
  "searchTree.playedLine": "Line played",
  "searchTree.pickedLine": "Line picked",
  "searchTree.pickHint": "Click a row to set its line beside the one played.",
  "searchTree.stepInfo": "Dealt {dealt}, line {sum}",
  "searchTree.lineWorth": "Past the depth {leaf}, worth {worth}.",
  "settings.boardOnlyWin": "The settings below count when “{best}” aims for the fastest win.",
  "settings.boardFade": "Old battles count less",
  "settings.boardFadeLead": "Each battle counts half as much after this many days.",
  "settings.boardFadeNever": "Never",
  "settings.boardDays": "{n} {n|one:day|other:days}",
  "settings.boardFrom": "Learn from",
  "settings.boardFromLead": "Older battles stop counting.",
  "settings.boardFromAll": "All battles",
  "settings.boardKinds": "Weights by kind of battle",
  "settings.boardKind.pve": "PvE",
  "settings.boardLearned.pve":
    "Learned from {count} recorded PvE battles.\nA number you enter replaces the learned one.",
  "settings.boardLearning": "Learning from the recorded battles…",
  "settings.board.ours.alive": "Your champions standing",
  "settings.board.ours.hp": "Your HP left",
  "settings.board.ours.tm": "Your turn meter",
  "settings.board.ours.buffs": "Your buffs",
  "settings.board.ours.debuffs": "Your debuffs",
  "settings.board.ours.cc": "Your champions under crowd control",
  "settings.board.ours.ready": "Your skills ready",
  "settings.board.theirs.alive": "Enemies standing",
  "settings.board.theirs.hp": "Enemy HP left",
  "settings.board.theirs.tm": "Enemy turn meter",
  "settings.board.theirs.buffs": "Enemy buffs",
  "settings.board.theirs.debuffs": "Enemy debuffs",
  "settings.board.theirs.cc": "Enemies under crowd control",
  "settings.board.theirs.ready": "Enemy skills ready",
  "settings.board.waves": "Waves cleared",
  "settings.board.ours.aliveLead": "The share of your team still standing.",
  "settings.board.ours.hpLead": "Average HP left per champion.\nA dead one counts zero.",
  "settings.board.ours.tmLead": "Average turn meter per champion.\nA full bar counts one.",
  "settings.board.ours.buffsLead": "The average number of buffs per champion on your team.",
  "settings.board.ours.debuffsLead": "The average number of debuffs per champion on your team.",
  "settings.board.ours.ccLead": "The share of your team losing turns to crowd control.",
  "settings.board.ours.readyLead":
    "The average number of skills past A1 that are off cooldown, per champion standing.",
  "settings.board.theirs.aliveLead": "The share of enemies still standing.",
  "settings.board.theirs.hpLead": "Average HP left per enemy.\nA dead one counts zero.",
  "settings.board.theirs.tmLead": "Average turn meter per enemy.\nA full bar counts one.",
  "settings.board.theirs.buffsLead": "The average number of buffs per enemy.",
  "settings.board.theirs.debuffsLead": "The average number of debuffs per enemy.",
  "settings.board.theirs.ccLead": "The share of enemies losing turns to crowd control.",
  "settings.board.theirs.readyLead":
    "The average number of enemy skills past A1 that are off cooldown, per enemy standing.",
  "settings.board.wavesLead": "The share of the stage's waves already beaten.",
  "settings.boardStrongFor": "Strongly for you",
  "settings.boardFor": "For you",
  "settings.boardHardly": "Hardly matters",
  "settings.boardAgainst": "Against you",
  "settings.boardStrongAgainst": "Strongly against you",
  "settings.boardByHand": "Set by hand",
  "settings.boardUseLearned": "Use the learned weight",
  "settings.boardEveryWeight": "Every weight set by hand",
  "settings.boardEveryWeightMid": "every weight set by hand",
  "settings.championLists": "Champion lists",
  "settings.tellCopies": "Tell copies apart",
  "settings.tellCopiesLead":
    "Copies of one champion get a number: Kael I, Kael II. A portrait with no name beside it shows the number.\nCopies in the Reserve Vault get none.",
  "settings.tellCopiesReset": "Reset",
  "settings.tellCopiesResetTitle": "Number all copies again?",
  "settings.tellCopiesResetDetail":
    "Copies in a team come first, then the last used, then the strongest. A champion can get another number.\nNumbers you changed yourself are lost.",
  "settings.showByDefault": "Show by default",
  "settings.placeCollection": "Collection",
  "settings.placeVault": "Vault",
  "settings.placeReserve": "Reserve Vault",
  "settings.openAsChampions": "Champions page",
  "settings.openAsPicker": "Champion picker",
  "settings.openAsTeams": "Teams page",
  "settings.openAsGrid": "Grid",
  "settings.openAsTable": "Table",
  "settings.openAsCard": "Card",

  // ── Settings: Common enemies — the Defaults column ───────────────────────
  // The defaults were their own card once; they are the pinned
  // first column of the Common enemies table now, so the rows below label
  // that column rather than a card of their own.
  "settings.startsAt": "Starts at",
  "settings.startsAtTip": "Fills the “{defaults}” column with the numbers of an enemy.",
  "settings.enemyNone": "None",
  "settings.enemyCustom": "Custom",
  "settings.defaultsDef": "DEF",
  "settings.defaultsHp": "HP",
  "settings.defaultsAtk": "ATK",
  "settings.defaultsAtkTip": "0 means not stated.",
  "settings.defaultsSpd": "SPD",
  "settings.defaultsRes": "RES",
  "settings.defaultsAcc": "ACC",
  "settings.enemySpdTip": "0 means not stated.",
  "settings.enemyResTip": "0 means not stated.",
  "settings.enemyAccTip": "0 means not stated.",
  "settings.defaultsLevel": "Level",
  "settings.defaultsLevelTip": "For skills that scale with enemy level.",
  "settings.defaultsEnemyKind": "Enemy kind",
  "settings.defaultsEnemyKindTip": "The kind decides whether bonuses against bosses count.",
  "settings.defaultsIgnoreDef": "Ignore DEF",
  "settings.defaultsIgnoreDefTip": "The Ignore DEF this enemy has when it attacks.",
  // ── Settings: Common enemies ─────────────────────────────────────────────
  "settings.enemies": "Enemies",
  "settings.enemiesLead": "These are the enemies the “{page}” page offers.",
  "settings.enemyRow": "Enemy",
  // The pinned first column of the Common enemies table: the fight a new
  // champion's card starts at, and the fallback for anything a named enemy
  // leaves unstated. Not a target — it cannot be renamed, hidden or removed.
  "settings.defaultsColumn": "Defaults",
  "settings.defaultsColumnTip": "What a new “{enemy}” card starts with.",
  "settings.enemyKind": "Enemy kind",
  // "Show", not "Offered": the row is a switch, and a
  // switch reads as a verb you are turning on — "offered" describes a state
  // the app is in rather than the thing this control does.
  "settings.enemyShow": "Show",
  "settings.enemyShowTip": "When off, the enemy is hidden but not deleted.",
  "settings.enemyRemove": "Remove",
  "settings.enemyAdd": "Add an enemy",
  "settings.enemyFixed": "Enemies that come with the app can't be edited.",
  "settings.capShare": "Caps max-HP damage",
  "settings.capShareTip": "The cap per hit in percent of max HP.",
  "settings.capFlat": "…or in HP",
  "settings.capFlatTip": "The same cap in HP. Filling one field clears the other.",

  // ── Settings: Optimizer search ───────────────────────────────────────────
  "settings.optimizerSearch": "Optimizer runs",
  "settings.optimizerSearchTip": "These settings count for every run.",
  "settings.keepTop": "Keep top",
  "settings.autoFinish": "Auto-finish after",
  "settings.autoFinishLead": "A run finishes after this many seconds without a better build.",
  "settings.cores": "Processor cores",
  "settings.coresNote": "Cores change only the speed.",
  "settings.keepHistory": "Keep history",

  // ── Settings: Tags card ────────────────────────────────────────────────
  "settings.tags": "Tags",
  "settings.tagsTip": "When the app tags things by itself.",
  "settings.thisAccount": "Only {account}",
  "settings.thisAccountTip":
    "This card is kept for each account. Every other card is the whole app's.",
  "settings.autoTag": "Auto-tag",
  "settings.autoTagLead": "A finished run tags its best builds' pieces.",
  "settings.autoTagAria": "Auto-tag builds",
  "settings.sellLocked": "Never sell",
  "settings.sellLockedEmpty": "No tag blocks selling.",
  "settings.sellLockedPick": "Never sell",
  "settings.upgradeLocked": "Never upgrade",
  "settings.upgradeLockedEmpty": "No tag blocks upgrading.",
  "settings.upgradeLockedPick": "Never upgrade",
  "settings.vetoNoTags": "Make or show a tag first",
  "settings.tagsManage": "Manage",
  "settings.tagsEdit": "Edit tags…",
  "settings.accountLoading": "Loading the account…",
  "settings.accountNone": "Sync an account first",

  // ── Settings: Gear lists ─────────────────────────────────────────────────
  "settings.gearLists": "Gear lists",
  "settings.gearFamilies": "Artifacts / Accessories",
  "settings.gearFamiliesLead": "How the “{artifacts}” and “{accessories}” buttons work together.",
  "settings.gearTogether": "Together",
  "settings.gearOneAtATime": "One at a time",
  // What the sellfile says about each piece, on the Gear screen from the
  // start. Only the Gear screen: the Optimizer asks a different question
  // about the same pieces.
  "settings.gearVerdict": "Sellfile rule",
  "settings.gearVerdictLead": "Shows which sellfile rule gave each verdict.",
  "settings.gearGuardTeams": "Protect saved gear",
  "settings.gearGuardTeamsLead":
    "The app asks before it ticks a piece from a team's saved gear for sale.\n“{mirror}” and a farm run never sell such a piece.",
  "settings.partial": "Partial",
  "settings.launchInjectTip": "Nothing is written to the game folder.",
  "settings.launchDoorstopTip": "Dev only.",
  "settings.feedPortTaken": "Port {wanted} is in use. The feed uses {bound} instead.",
  "settings.ehpPointZero": "0% means an attacker without Ignore DEF.",
  "settings.ehpPointLethal": "25% is about right for a Lethal set.",
  "settings.ehpPointDisplayOnly": "This changes only the eHP you see.",
  "settings.accuracyPointBand": "Kept within {min}–{max}%.",
  "settings.enemiesPointRest": "A number you leave unstated uses the “{defaults}” value.",
  "settings.enemyNameField": "Enemy name",
  "settings.keepTopUnit": "builds",
  "settings.selectionGrace": "Selected only keeps unticked",
  "settings.selectionGraceLead":
    "With “{selectedOnly}” on, an unticked row stays this long.\n0 removes it at once. At most 10.",
  "settings.battles": "Battles",
  "settings.battleGap": "Time between battles",
  "settings.battleGapLead":
    "From one battle's start to the next one's. Farms, routines, the Battle page and retries all wait.\n0 means no wait, up to {max}.",
  "settings.coresUnit": "cores",
  "settings.keepHistoryUnit": "runs",
  "settings.keepUnnamedTeams": "Keep unnamed teams",
  "settings.keepUnnamedTeamsPointUsed": "Teams in use are always kept.",
  "settings.keepUnnamedTeamsPointDropped": "0 keeps none.",
  "settings.keepUnnamedTeamsUnit": "teams",
  "settings.autoTagPointZero": "0 turns it off.",
  "settings.autoTagPointTeam": "Runs for a team use it too, besides the team's own tag.",
  "settings.autoTagOff": "Off",
  "settings.autoTagTop": "Top {n}",
  "settings.ehpUnit": "% Ignore DEF",
  "settings.accuracyUnit": "% to land",
  "settings.resistanceUnit": "% to resist",
  "settings.extraSoulDays": "Extra souls after",
  "settings.extraSoulDaysLead":
    "The “{souls}” view marks a soul as extra when no copy in use needs it.\nA copy wears an equal or higher soul already or a better soul is kept.",
  "settings.extraSoulDaysPointOthers":
    "A copy is in use when it fought within this many days. Each copy in use keeps the best soul that lifts it.",
  "settings.extraSoulDaysPointZero": "With 0, no battle keeps a soul.",
  "settings.extraSoulDaysUnit": "days",

  // ── The Team tab (the field, where it fights) ─────────────────────────────
  "plans.noRecentFights": "No recent battles.",
  // The drop targets on a sentence board: the gap between two rows, and the
  // dashed tail past the last one.
  "plans.dropHere": "Drop here",
  "plans.dropAtTheEnd": "…or at the end",
  // The label and its text are one key — a colon is English punctuation, not
  // a joint every language keeps.

  // ── Team tab: the team board ────────────────────────────────────────
  "field.title": "Team",

  // Team problems, one whole sentence per case.
  "field.problemBound": "A skill priority names another {name}, but the team has only {copies}.",
  "field.problemTooManyPool": "{count} {count|one:reserve|other:reserves}, {max} at most here.",

  // ── Team tab: roster pane ───────────────────────────────────────────

  // ── Team tab: slot tile ─────────────────────────────────────────────
  // The first fielded champion leads: the mark on the tile, its hover, and
  // the menu row that puts somebody there.
  "field.leads": "Leads the team",
  "field.leadsTip": "The team gets their aura.",
  "field.moveFirst": "Move first",
  "field.moveLeft": "Move left",
  "field.moveRight": "Move right",
  "field.removeFromTeam": "Remove from team",
  "field.planSkillPrioritiesFor": "Skill priorities for {name}",
  "field.emptySlot": "Empty",

  // ── Team tab: a Live Arena team's draft ───────────────────────────
  "liveDraft.title": "Picks and bans",
  "liveDraft.titleTip":
    "“{calls}” come first in every phase, ahead of every order.\nWithout a match, picks go by the “{pickOrder}”, then by the “{members}”.\nBans go by the “{bans}”, the leader by the “{leaders}”.",
  "liveDraft.bansTip":
    "Their champions the app wants banned, the most wanted first.\nIt bans the first one they picked. Without one, it bans whoever beat you most.",
  "liveDraft.leadersTip":
    "Who leads, in order. The first one still in play leads.\nOnly an aura that works in Live Arena counts.",
  "liveDraft.calls": "Draft calls",
  "liveDraft.callTitle": "Draft call {n}",
  "liveDraft.dragCall": "Drag to move this draft call",
  "liveDraft.addCallBelow": "Add draft call below",
  "liveDraft.deleteCall": "Delete draft call",
  "liveDraft.pasteNoCall": "Copy a draft call first.",
  "liveDraft.pickChampions": "Champions",
  "liveDraft.pickApply": "Use these",
  "liveDraft.pickMember": "Who to pick or lead",
  "liveDraft.teamScope": "This team",
  "liveDraft.banChamps": "Champions…",
  "liveDraft.banApply": "Ban these",
  "liveDraft.callsLead":
    "They come first, ahead of the “{pickOrder}” and the “{members}”.\nWithout a match, a pick goes by the “{pickOrder}”, then by the “{members}”.",
  "liveDraft.addCall": "Add draft call",
  "liveDraft.addLine": "Add line",
  "liveDraft.removeLine": "Remove line",
  "liveDraft.joined": "Lines that must be true",
  "liveDraft.all": "All",
  "liveDraft.any": "Any",
  "liveDraft.and": "AND",
  "liveDraft.or": "OR",
  "liveDraft.not": "NOT",
  "liveDraft.lineKind": "What the line asks",
  "liveDraft.theyPicked": "They picked",
  "liveDraft.wePicked": "We picked",
  "liveDraft.theyBanned": "They banned",
  "liveDraft.weFirst": "We pick first",
  "liveDraft.theirPoints": "Their points",
  "liveDraft.pickNo": "Our pick number",
  "liveDraft.compare": "Compared",
  "liveDraft.cmp.gt": "over",
  "liveDraft.cmp.lt": "under",
  "liveDraft.cmp.eq": "is",
  "liveDraft.thenDoes": "What THEN does",
  "liveDraft.then.pick": "Pick",
  "liveDraft.then.ban": "Ban",
  "liveDraft.then.lead": "Lead",
  "liveDraft.bans": "Ban order",
  "liveDraft.orderHintAny":
    "The line is true when any one of these is in.\nDrag the portrait to move it. Click it to move or remove it.",
  "liveDraft.orderHintNone":
    "With “{not}”, the line is true when none of these is in.\nDrag the portrait to move it. Click it to move or remove it.",
  "liveDraft.orderHintFirst":
    "The app uses the first of these that can be.\nDrag the portrait to move it. Click it to move or remove it.",
  // A Live Arena team's roles (src/liveRolesCard.tsx, src/teamFace.tsx).
  "liveRoles.champs": "Champions…",
  "liveRoles.pickMembers": "Champions of {role}",
  // The hover on a champion in a role's picker who already stands in other
  // roles of the team: those roles' names.
  "liveRoles.alsoIn": "Also in {roles}",
  "liveRoles.addRole": "Add role",
  "liveRoles.roleMenu": "Role {n}",
  "liveRoles.title": "Roles",
  "liveRoles.roleName": "Role name",
  "liveRoles.noRoles": "No roles yet.",
  "liveRoles.members": "Members",
  "liveRoles.dropHere": "Drop a member here",
  "liveRoles.tip":
    "Roles sort the “{members}” by what they do in a battle, for the “{pickOrder}”.\nA champion can stand in several roles, such as Primary Damage Dealer and Secondary Damage Dealer.\nThe first champion of a role is its most wanted.",
  "liveRoles.pickOrderTip":
    "The app picks this many champions of each role, the top role first.\n“{fill}” can give every role one first.\nThe “{members}” fill the places left, in their order.",
  "pickFill.label": "Fill",
  "pickFill.tip":
    "For example: Damage Dealer 2, Debuffer 2, Reviver 1 and only 3 places.\n“{top}” picks 2 damage dealers and 1 debuffer.\n“{each}” picks one damage dealer, one debuffer and one reviver.",
  "pickFill.top": "Top role first",
  "pickFill.topHover": "The top role gets its whole count before the next role gets one.",
  "pickFill.each": "One of each first",
  "pickFill.eachHover": "Every role gets one before any role gets a second.",
  "liveRoles.sumOverEach": "More picks than places: the last round gets fewer.",
  "liveRoles.deleteRole": "Delete role",
  "liveRoles.deleteTitle": "Delete the role {name}?",
  "liveRoles.removeAllDetail": "They stay members of the team.",
  "liveRoles.deleteDetail":
    "Its {count} {count|one:champion stays a member|other:champions stay members} of the team.",
  "liveRoles.copyFrom": "Copy roles from…",
  "liveRoles.copyForest": "Grim Forest roles",
  "liveRoles.copyCount": "{count} {count|one:role|other:roles}",
  "liveRoles.copyNone": "No other team has roles",
  "liveRoles.copyAskTitle": "Replace the roles of {team}?",
  "liveRoles.copyAskDetail":
    "Its {count} {count|one:role is|other:roles are} replaced. Only its members come along.",
  "liveRoles.copyAction": "Replace",
  "liveRoles.pickOrder": "Pick order",
  "liveRoles.pickOrderEmpty": "No roles yet.",
  "liveRoles.sum":
    "{count} {count|one:pick|other:picks} for {places} {places|one:place|other:places}",
  "liveRoles.sumOver": "More picks than places: the roles lower down get fewer.",
  "liveRoles.sumUnder":
    "{count} {count|one:place|other:places} left for the members, in their order.",
  "liveDraft.bansEmpty": "No ban yet",
  "liveDraft.leaders": "Leader order",
  "liveDraft.leadersEmpty": "No champions in the team yet",
  "liveDraft.leaderAura": "Aura in Live Arena",
  "liveDraft.leaderStronger": "They have more of this stat than an earlier leader.\nMove them up.",
  // Ban in Live Arena from an enemy face or a Live Arena battle (`useLiveBanMenu`).
  "liveBan.ban": "Ban in Live Arena",
  "liveBan.banFor": "Ban in {team}",
  "liveBan.banChamp": "Ban {name}",
  "liveBan.already": "Already in its ban order.",
  "liveBan.noTeam": "No team plays Live Arena.",
  // The champion dialog over every champion of the game (`CatalogueDialog`).
  "catalogue.metScope": "Met in PvP",

  // ── Team tab: the Wears card ────────────────────────────────────────
  // `who` is a list of champion names and `drifted` is already counted, so a
  // translator can order the two freely.

  // ── Team tab: the bench ─────────────────────────────────────────────

  // ── Team tab: swap rules ────────────────────────────────────────────

  // ── Team tab: opponent conditions ───────────────────────────────────

  // ── Champion table ───────────────────────────────────────────────────────
  "champTable.loadingRoster": "Loading the roster…",
  "champTable.syncFirst": "Sync from the game once (sync button, top right).",
  "champTable.clickAddsOrRemovesMid": "adds or removes one",
  "champTable.rightClickRowMenuMid": "opens the row menu",
  "champTable.enter": "Enter",
  "champTable.enterOptimizesMid": "optimizes the cursor row",
  "champTable.spaceTogglesRowMid": "adds or removes the cursor row",
  "champTable.applyTakesSelection": "{apply} takes the selection.",
  "champTable.applySelection": "Apply selection",
  "champTable.selected": "{count} selected",
  // The Index page's Souls view: one line per champion you hold a soul for.
  // The Relics page: the account's relics, levelled and ranked up here.
  "relics.verdictKeep": "Keep",
  "relics.verdictFood": "Food",
  "relics.verdictSell": "Sell",
  "relics.verdictNone": "No rule",
  "relics.wornBy": "Wears it, in the {place}.",
  "relics.pageTabs": "Relics page",
  "relics.tabRelics": "Relics",
  "relics.tabGemstones": "Gemstones",
  "relics.tabRules": "Rules",
  "relics.tabLedger": "Ledger",
  "relics.storageValue": "{used} / {cap}",
  "relics.whyFood": "Suggested: “{way}”. It keeps your {basalt} for ranks where no {relic} drops.",
  "relics.whyMix":
    "Suggested: “{way}”. Your {relics} alone fall short, so {basalt} makes up the rest.",
  "relics.whyBasalt": "Suggested: “{way}”. Only it reaches this rank.",
  "relics.noWay": "Nothing this run may use reaches this rank and level.",
  "relics.growTo": "Grow to rank",
  "relics.rankOption": "Rank {rank}",
  "relics.goalLevel": "Level",
  "relics.levelUpTo": "Level up to {level}",
  "relics.changeFood": "Change food…",
  "relics.changeFoodPicked": "Food picked by hand…",
  "relics.planPick": "Use the plan's pick",
  "relics.mayUse": "The run may use",
  "relics.useFood": "Food relics",
  "relics.useSpare": "Free relics",
  "relics.useBasalt": "Basalt rank {rank}",
  "relics.mayUseNever":
    "“{keep}” relics, equipped ones, other plans' relics and relics holding gemstones are never used.",
  "relics.payWith": "How to pay",
  "relics.payWithLead":
    "Three ways to pay each rank up. When one runs out, the others pay the rest.",
  "relics.planSaveBasaltTip":
    "“{way}”: a {relic} of that rank, else one ranked up from lower ones. {basalt} comes last.",
  "relics.planBalancedTip":
    "“{way}”: a {relic} of that rank, then {basalt}. Only then a {relic} ranked up from lower ones.",
  "relics.planSaveRelicsTip":
    "“{way}”: {basalt}, then a {relic} of that rank. Only then one ranked up from lower ones.",
  "relics.payWithNote": "Hover a way for what it costs. The run pays the way that is lit.",
  "relics.planBalanced": "Relics and Basalt",
  "relics.planSaveBasalt": "Relics first",
  "relics.planSaveRelics": "Basalt first",
  "relics.planFigures": "Reaches rank {rank}. {starstones}, {basalt}, {relics} used up.",
  "relics.ofHave": "{cost} / {have}",
  "relics.timesCount": "×{count}",
  "relics.rankTimes": "★{rank} ×{count}",
  "relics.copiesCount": "{count}×",
  "relics.usedUpName": "Relics used up",
  "relics.stepLevelChange": "+{from} → +{to}",
  "relics.stepRankChange": "★{from} → ★{to}",
  "relics.reaches": "Reaches rank {rank}.",
  "relics.runCosts": "The run costs",
  "relics.stopsAt": "Stops at rank {rank}, level {level}.",
  "relics.lackGoal": "Still needed for rank {rank}, level {level}:",
  "relics.lackLead": "Still needed to reach rank {rank} with {way}:",
  "relics.relicsOfRank": "Relics, rank {rank}",
  "relics.relicWordMid": "relic",
  "relics.relicsWordMid": "relics",
  "relics.basaltWord": "Basalt",
  "relics.relicOfRankMid": "rank {rank} relic",
  "relics.relicsOfRankMid": "rank {rank} relics",
  "relics.basaltOfRankMid": "rank {rank} Basalt",
  "relics.relicsCountWord": "{count} {count|one:relic|other:relics}",
  "relics.basaltCountWord": "{count} Basalt",
  "relics.starstonesWord": "{count} {count|one:Starstone|other:Starstones}",
  "relics.useInstead": "You can use {item} instead.",
  "relics.belowLead": "To make {count} {relics}:",
  "relics.belowLevel": "Level {count} {relics} from 0 to {level} for {starstones}.",
  "relics.belowRankUp": "Rank them up with {count} more {relics} or {basalt}.",
  "relics.lackNewLead": "The same as new {relics} of one rarity:",
  "relics.noSteps": "Nothing to do.",
  "relics.stepLevel":
    "Level {name} from {from} to {to} · {cost} {cost|one:Starstone|other:Starstones}",
  "relics.stepRank": "Rank {name} up from {from} to {to} · uses {uses}",
  "relics.usesBoth": "{relics} and {basalt} Basalt",
  "relics.usesBasalt": "{basalt} Basalt",
  "relics.stop": "Stop",
  "relics.grow": "Grow",
  "relics.growToRank": "Grow to rank {rank}, level {level}",
  "relics.growStuckDetail": "You hold too little for the first step.",
  "relics.growDetail": "Runs every step in order. Each step is checked before it is sent.",
  "relics.confirmGrow": "Grow {name} to rank {rank}?",
  "relics.confirmGrowSteps":
    "It takes {steps} {steps|one:step|other:steps} and costs {starstones}.",
  "relics.growDone": "Done: {done} {done|one:step|other:steps}.",
  "relics.growStopped": "Stopped after {done} {done|one:step|other:steps}: {error}",
  "relics.plan": "Keep as plan",
  "relics.unplan": "Remove the plan",
  "relics.gemUnnamed": "A gemstone this app does not know yet",
  "relics.tickedInGame": "{count} ticked in the game's relic storage. Nothing was sold.",
  "relics.noGems": "No gemstone matches.",
  "relics.gemLineCount": "{count} owned · {inRelic} in a relic",
  "relics.gemInRelic": "In a relic. The game sells only loose gemstones.",
  "relics.gemKept": "A rule keeps it. It is never ticked.",
  "relics.tickedMark": "Ticked",
  "relics.tickedMarkDetail": "Ticked for sale in the game's relic storage.",
  "relics.follow": "In the game",
  "relics.followOff": "Off",
  "relics.followOffDetail":
    "A pick stays in this app.\nSwitching to this clears the ticks in the game.",
  "relics.followShow": "Show",
  "relics.followShowDetail":
    "A pick shows it in the game's relic storage.\nSwitching to this clears the ticks in the game.",
  "relics.followTick": "Tick",
  "relics.followTickDetail":
    "A pick ticks it for sale in the game's relic storage. A second pick unticks it.\nNothing is sold.",
  "relics.tickedTitle": "Ticked in the game",
  "relics.tickedCount": "{count} ticked · sells for {value}",
  "relics.tickedNote": "Nothing is sold here. You sell them in the game.",
  "relics.tickRules": "Tick the {count} your rules sell",
  "relics.tickRulesDetail":
    "Ticks every loose gemstone a “{sell}” rule matches. Together they sell for {value}.\n“{keep}” gemstones are never ticked.",
  "relics.untickAll": "Untick all",
  "relics.byRarity": "By rarity",
  "relics.held": "Owned",
  "relics.loose": "Loose",
  "relics.sellsFor": "Sells for",
  "relics.gemStorage": "Gem storage: {used} of {cap}.",
  "relics.conditions": "Which ones",
  "relics.conditionsMatch": "{count} match now.",
  "relics.verdict": "Verdict",
  "relics.howMany": "How many",
  "relics.countAll": "All",
  "relics.countBestEach": "The best N of each",
  "relics.countAllButBestEach": "All but the best N of each",
  "relics.ofMid": "of",
  "relics.everythingMid": "every one",
  "relics.countAllDetail": "Every one its filter matches that no rule above took.",
  "relics.countWorn": "Count worn ones too",
  "relics.countWornRelicDetail":
    "The number counts only relics nobody wears. Worn ones this rule matches are kept on top of it.\nTicked, worn ones use up the number too.",
  "relics.countWornGemDetail":
    "The number counts only gemstones outside a worn relic. Worn ones this rule matches are kept on top of it.\nTicked, worn ones use up the number too.",
  "relics.countBestEachRelicDetail":
    "Of each relic, the N with the highest rank, then level, among the ones nobody wears. The rest go on to the next rule.",
  "relics.countAllButBestEachRelicDetail":
    "Of each relic, all but the N with the highest rank, then level.\nOnly relics nobody wears count. Those N go on to the next rule.",
  "relics.countBestEachGemDetail":
    "Of each gemstone, the N oldest, among the ones not in a worn relic. The rest go on to the next rule.",
  "relics.countAllButBestEachGemDetail":
    "Of each gemstone, all but the N oldest, among the ones not in a worn relic. Those N go on to the next rule.",
  "relics.claimsKeep": "Keeps {count}",
  "relics.claimsFood": "{count} as food",
  "relics.claimsSell": "Sells {count}",
  "relics.deleteRule": "Delete rule",
  "relics.handRule": "Marked by hand",
  "relics.markKeep": "Mark Keep",
  "relics.markFood": "Mark Food",
  "relics.markFoodWorn": "A relic a champion wears is never food.",
  "relics.markClear": "Clear the mark",
  "relics.markNone": "This relic has no mark.",
  "relics.markedByHand": "Marked by hand.",
  "relics.clickKeep": "Click to mark “{keep}”.",
  "relics.clickFood": "Click to mark “{food}”.",
  "relics.clickClear": "Click to clear the mark.",
  "relics.handRuleDetail":
    "Right-click a relic to mark it by hand. Drag this row to say which rules come first.",
  "relics.handCounts": "Keeps {keep} · {food} as food",
  "relics.confirmDropMarks": "Delete the marks of {count} {count|one:relic|other:relics}?",
  "relics.confirmDropMarksDetail":
    "Without this rule nothing decides them, so their marks go with it.",
  "relics.resetDropsMarks":
    "Your rules go back to the ones you start with. The “{hand}” rule goes too, so the marks of {count} {count|one:relic is|other:relics are} deleted.",
  "relics.searchName": "Search name…",
  "relics.keepAsFood": "Keep as food",
  "relics.keepAsFoodTip":
    "A relic that grows outranks the others, so your rules would keep it. If you tick this, the relic is marked “{food}” by hand afterwards.",
  "relics.moveRule": "Move rule",
  "relics.addRule": "Add a rule",
  "relics.relicRules": "Relic rules",
  "relics.relicRulesLead":
    "From the top, the first rule that takes a relic decides it. Equipped relics are never used up or sold.\nA “{keep}” rule's number counts only relics nobody wears.",
  "relics.gemRules": "Gemstone rules",
  "relics.gemRulesLead":
    "From the top, the first rule that takes a gemstone decides it. A gemstone in a relic is never ticked.\nA “{keep}” rule's number counts only gemstones outside a worn relic.",
  "relics.verdictsTitle": "Verdicts",
  "relics.verdictsMeaning":
    "“{keep}”: used up or sold only when you pick it by hand. “{food}”: what rank ups use first. “{sell}”: what to tick for sale in the game.",
  "relics.plans": "Plans",
  "relics.plansLead": "A plan grows a relic to a rank. Plans higher up take the food first.",
  "relics.noPlans": "No plans yet. Click a relic on the “{relics}” tab, then “{plan}”.",
  "relics.relic": "Relic",
  "relics.now": "Now",
  "relics.target": "Target",
  "relics.itemsOfRank": "Rank {rank}",
  "relics.getsTo": "Gets to",
  "relics.rankShort": "R{rank} · {level}",
  "relics.planGone": "No longer in the game",
  "relics.planDone": "Done",
  "relics.planStops": "Stops at rank {rank}",
  "relics.perRank": "Per rank",
  "relics.perRankLead":
    "“{free}”: no rule, unequipped, level 0, no gemstones. “{left}” counts “{basalt}” and “{food}”.",
  "relics.basaltColumn": "Basalt",
  "relics.spare": "Free",
  "relics.plansNeed": "Plans need",
  "relics.leftOver": "Left over",
  "relics.sayings": "What the ledger says",
  "relics.sayShort": "Rank {rank} holds you back. Plans need {need}. You have {held}.",
  "relics.sayTopRank":
    "Rank-{rank} food never drops. Only its Basalt or a relic ranked up to {rank} pays it.",
  "relics.saySurplus":
    "Rank {rank} has {count} more than plans need. “{grow}” ranks them up into rank-{next} food.",
  "relics.sayStarstones": "Plans need {starstones}. You have {have}.",
  "relics.growEvery": "Grow every plan",
  "relics.growEveryLead": "One run for every plan, in order, each as far as the pool allows.",
  "relics.growEveryDetail":
    "Runs the steps of every plan in order. Each step is checked before it is sent.",
  "relics.growEveryGo": "Grow every plan · {cost} {cost|one:Starstone|other:Starstones}",
  "relics.confirmGrowAll": "Grow {plans} {plans|one:plan|other:plans}?",
  "relics.offline": "Connect the game to see your relics.",
  "relics.loading": "Reading your relics…",
  "relics.empty": "This account holds no relics.",
  "relics.readFailed": "Your relics could not be read: {error}",
  "relics.starstones": "Starstones",
  "relics.starstonesDetail": "What leveling a relic costs.",
  "relics.basalt": "Basalt, rank {rank}",
  "relics.basaltAll": "Basalt of every rank",
  "relics.basaltDetail": "Stands in for one {relic} in a rank up.",
  "relics.storage": "Relic storage",
  "relics.storageDetail":
    "{used} of {cap} {cap|one:relic|other:relics} in storage. Equipped relics do not count.",
  "relics.gemStorageName": "Gemstone storage",
  "relics.gemStorageDetail":
    "{used} of {cap} {cap|one:gemstone|other:gemstones} in storage. Gemstones in a relic do not count.",
  "relics.groupCount": "{count} owned",
  "relics.unnamed": "A relic this app does not know yet",
  "relics.rankLevel": "Rank {rank} · level {level} of {top}",
  "relics.gemstoneSlots": "Gemstones",
  "relics.emptySlot": "No gemstone",
  "relics.pickOne": "Pick a relic to level it or rank it up.",
  "relics.panel": "Relic",
  "relics.atLevel": "Level {level} · skill level {skill}",
  "relics.confirmLevel": "Level {name} up to {level}?",
  "relics.confirmLevelDetail": "It costs {starstones}.",
  "relics.atTopRank": "This relic is at the top rank.",
  "relics.picked": "{got} of {need} picked",
  "relics.basaltToUse": "Basalt to use",
  "relics.noFood": "No unequipped relic of this rank to use.",
  "relics.holdsGemstones": "Holds gemstones. They are lost with it.",
  "relics.foodLevel": "Level {level}",
  "relics.confirmRankRelics": "These {relics} are used up:",
  "relics.confirmRankGemstones": "Their gemstones are lost with them.",
  "relics.equippedNoSale": "An equipped relic cannot be sold.",
  "souls.tile": "Souls",
  "souls.tileDetail": "Lists the champions you hold souls for, with your copies of each.",
  "souls.viewsDimmed": "Turn “{souls}” off to change the view.",
  "souls.soulName": "{grade}★ soul",
  "souls.soulDetail": "A soul of {name}.",
  "souls.noCopy": "No copy",
  "souls.tickedDetail": "The game's Soul Collection has it ticked.",
  "souls.clickToTick": "Click to tick it in the game.",
  "souls.clickToUntick": "Click to untick it in the game.",
  "souls.menuHeading": "Souls",
  "souls.pickInGame": "Tick the {grade}★ soul in the game",
  "souls.pickInGameDetail": "Opens the Altar of Souls on its Soul Collection. Nothing is sold.",
  "souls.pickInGameOffline": "Connect the game to tick a soul there.",
  "souls.picked": "The game's Soul Collection has it ticked.",
  "souls.unpicked": "Unticked in the game's Soul Collection.",
  "souls.ticksSet": "Ticks set in the game's Soul Collection.",
  "souls.clickToAwaken": "Click to pick this copy on the Awaken tab of the Altar of Souls.",
  "souls.awakenOffline": "Connect the game to pick a copy on the Awaken tab.",
  "souls.awakenPicked": "Picked on the Awaken tab of the Altar of Souls.",
  "souls.unpickInGame": "Untick the {grade}★ soul in the game",
  "souls.extra": "Probably extra",
  "souls.extraDetail":
    "No copy that fought in the last {days} {days|one:day|other:days} needs it.\nEither a copy is already awakened that far or a better soul is kept.",
  "souls.extraWhich": "Extra: the {grades}★ soul.",
  "souls.moreSouls": "{count} more {count|one:soul|other:souls}",
  "souls.moreCopies": "{count} more {count|one:copy|other:copies}",
  "champTable.selectByTeamOrTag": "Select by team or tag",
  "champTable.selectByDetail": "Each team or tag you tick adds its champions to the selection.",
  "champTable.portraitsOnly": "Portraits only",
  "champTable.tableWithStats": "Table with stats",
  "champTable.fullCards": "Full cards",
  "champTable.searchName": "Search name…",
  "champTable.sortLikeRoster": "Sort like the in-game roster:",
  "champTable.sortRarity": "Rarity",
  "champTable.sortEmpowerment": "Empowerment",
  "champTable.sortBlessing": "Blessing",
  "champTable.sortAffinity": "Affinity",
  "champTable.sortTieBreakers": "…and the roster's remaining tie-breakers.",
  "champTable.inGameOrder": "In-game order",
  "champTable.sortBy": "Sort by",
  "champTable.scopeLead": "Show only {scope}.",
  "champTable.altLead": "Shows mythical champions with their alt-form stats.",
  "champTable.altNote": "Needs a sync.",
  "champTable.altFlipsOneMid": "on a row, flips that one champion between base and alt form",
  "champTable.altForms": "Alt forms",

  "champTable.colChampion": "Champion",
  "champTable.colLevel": "Lv",
  "champTable.colEhp": "eHP",
  "champTable.colEhpAssumed": "eHP*",
  "champTable.ehpAssumedTip":
    "Counted against {ignoreDef} Ignore DEF.\nChange it under “{card}” on the “{page}” page.",
  "champTable.colIgnoreDef": "Ignore DEF",
  "champTable.colDamage": "Damage",
  "champTable.colGear": "Gear",
  "champTable.colRelic": "Relic",
  "champTable.colBlessing": "Blessing",
  "champTable.colMastery": "Mastery",
  "champTable.partialMasteries": "Partial masteries",
  "champTable.masteriesLearnedOf": "{n} of {total} learned",
  "champTable.colTags": "Tags",
  "champTable.colRole": "Role",

  // ── A champion's role (`RoleMark`, champIdentity.tsx) ─────────────────────
  // The game's own four words. Its enum says "Health" where every screen of
  // the game says "HP", so the word lives here rather than being the enum.
  "role.attack": "Attack",
  "role.defense": "Defense",
  "role.health": "HP",
  "role.support": "Support",

  "champTable.optimizeThis": "Optimize this champion",
  // The same press with SEVERAL ticked: they go to the Optimizer as one
  // unnamed team. A whole sentence per case, never
  // one with a word swapped in — the count changes what the press does.
  "champTable.optimizeThese": "Optimize these champions as a team",
  "champTable.queueAdd": "Add to the queue",
  "champTable.queueAddDetail": "It uses all your gear",
  "champTable.queueAddDetailMany":
    "{count} {count|one:champion|other:champions}, each in its own entry",
  "champTable.showBaseForm": "Show base form",
  "champTable.showAltForm": "Show alt form",
  "champTable.poolUseAgain": "Use their gear again",
  "champTable.poolExclude": "Exclude their gear",
  "tags.clear": "Clear tags",
  // Asks first: tags are placed by hand, and a Settings veto hangs off them.
  "tags.clearChampionsTitle": "Clear tags from {count} {count|one:champion|other:champions}?",
  "tags.clearPiecesTitle": "Clear tags from {count} {count|one:piece|other:pieces}?",
  "tags.clearDetail": "Every tag is removed from them.",
  "tags.clearAction": "Clear",
  "tags.edit": "Edit tags…",
  // Puts a champion's whole optimizer setup back to the factory defaults —
  // every panel at once, which is the point: the alternative is eight
  // per-panel Resets, per champion.
  "champTable.clearSettings": "Clear Optimizer settings",
  "champTable.clearSettingsTitle":
    "Clear Optimizer settings for {count} {count|one:champion|other:champions}?",
  "champTable.clearSettingsDetail": "Every panel goes back to defaults.",
  "champTable.clearSettingsAction": "Clear",
  // "Add to team", not "Save gear to team": the verb
  // is joining a team — the champions become members and join its optimizer
  // plan. Freezing what they wear right now is what saving a member MEANS,
  // not a second thing the entry does, and naming the gear made a membership
  // edit read like a snapshot tool.
  "champTable.addToTeam": "Add to team",
  "champTable.equipOffline": "Connect the game to equip (account menu, top right).",
  "champTable.fillEmptySlots": "Fill empty slots with unequipped gear",
  "champTable.masteries": "Masteries",
  "champTable.skills": "Skills",
  "champTable.skillsNone": "No skills known for this champion.",
  "model.title": "3D model",
  "model.form": "Form",
  "model.form1": "First",
  "model.form2": "Second",
  "model.background": "Background",
  "model.backgroundTip": "The place the game shows this champion in",
  "model.noBackground":
    "The app can't show this background. Open the champion in the game once, then try again.",
  "model.motion": "Motion",
  "model.motionTip": "The champion breathes and moves as in the game",
  "model.mix": "Random background and move",
  "model.mixTip": "The champion shows a move from battle, in front of a random background",
  "model.reset": "Reset the view",
  "model.resetTip": "Also brings back the champion's own background",
  "model.loading": "Reading the 3D model…",
  "model.canvas": "3D model of {name}",
  "model.pickOne": "Select a champion to see them here",
  "model.mouseHint": "Drag to turn, Shift-drag to move. Scroll to zoom.",
  "model.shot": "Copy a picture of the 3D model",
  "model.noGraphics": "This PC's graphics can't show 3D models",
  "champTable.skillCooldown": "Cooldown {n} {n|one:turn|other:turns}",
  "champTable.teamAlreadyIn": "{size} · {already} in",
  "champTable.newTeam": "New team…",
  "champTable.teamName": "Team name",
  "champTable.defaultTeamName": "Team",
  "champTable.defaultTeamPlus": "{name} +{rest}",
  "champTable.cancel": "Cancel",
  "champTable.addToTeamAction": "Add",
  "champTable.addedToTeam": "Added {count} {count|one:champion|other:champions} to {team}",
  "champTable.nothingReserve": "Reserve Vault champions carry no gear.",
  "champTable.nothingSpare": "No empty slot fits an unequipped piece.",
  "champTable.fillTitle": "Fill empty slots",
  "champTable.sixArmorSlots": "The six armor slots",
  "champTable.artifacts": "Artifacts",
  "champTable.accessories": "Ring, Amulet and Banner",
  "champTable.accessoriesLabel": "Accessories",
  "champTable.noSpareFits": "No unequipped piece fits the ticked slots.",
  "champTable.reserveLeftOut": "{count} in the Reserve Vault are left out. They have no gear.",
  "champTable.view": "View",
  "champTable.selectChampionFirst": "Select a champion first",
  "champTable.select": "Select",

  // ── Panel reset ──────────────────────────────────────────────────────────
  // Each is a whole sentence taking `{name}` — never a fragment capitalised
  // in code.
  "panelReset.action": "Reset",
  "panelReset.tip": "Reset {name} to defaults",
  "panelReset.title": "Reset {name}?",
  "panelReset.detail": "{name} goes back to defaults.",
  "panelReset.thisPanel": "This panel",
  "panelReset.thisPanelMid": "this panel",
  "panelReset.namedPanel": "The {panel} panel",
  "panelReset.namedPanelMid": "the {panel} panel",

  // ── Optimizer: config & panel-preset bar ─────────────────────────────────
  "config.hideThemAgain": "Hide them again",
  "config.showHidden": "Show hidden ({count})",
  "config.backToShortList": "Back to the short list",
  "config.putAway": "{count} hidden",
  "config.alreadyFirst": "Already first",
  "config.alreadyLast": "Already last",
  "config.showInList": "Show in the list",
  "config.hideFromList": "Hide from the list",
  "config.hideKeepsAll": "Off the list but still saved.",
  "config.show": "Show",
  "config.hide": "Hide",
  "config.hiddenTag": "Hidden",
  "config.hiddenTagTip": "Hidden but still saved.",
  "config.theorycraftTag": "Theorycraft",
  "config.theorycraftTagTip": "Scores assume theorycrafted gear.",
  "config.savedBuilds": "{count} saved {count|one:build|other:builds}",
  "config.settingsOnly": "Settings only",
  "config.detailJoin": " · ",

  "config.loadedDirty": "Loaded {name}, edited since.",
  "config.loadedClean": "Loaded {name}.",
  "config.noneLoaded": "No saved config loaded.",
  "config.pointKeeps": "A config keeps every panel's settings.",
  "config.pointResults": "With results: the run's builds too.",
  "config.noConfig": "No config",
  "config.saveNamed": "Save {name}",
  "config.save": "Save",
  "config.nothingLoaded": "Nothing loaded — use “{saveAs}”",
  "config.overwriteWithResults": "Overwrite with the results on screen",
  "config.overwrite": "Overwrite",
  "config.noChanges": "No changes to save",
  "config.saveAs": "Save as…",
  "config.everyConfigHidden": "Every config is hidden",
  "config.noConfigsYet": "No saved configs yet",
  "config.showThemBelow": "Show them below or in “{manage}”",
  "config.saveAsKeepsSettings": "Saves under a new name",
  "config.importFromFile": "Import from file…",
  "config.exportAll": "Export all configs…",
  "config.manage": "Manage…",
  "config.manageDetail": "Rename, reorder, hide, delete, export",
  "config.managePanelDetail": "Rename, reorder, hide, delete",

  "config.panelNoneLoaded": "No saved {panel} preset loaded.",
  "config.panelPointHolds": "A {panel} preset covers this panel only.",
  "config.panelPointAccount": "Presets load onto any champion.",
  "config.noPreset": "No preset",
  "config.panelOverwrite": "Overwrite · {panel} only",
  "config.panelOnly": "{panel} only",
  "config.copy": "Copy",
  "config.copyFrom": "Copy from champion…",
  "config.copyFromNone": "No other champion has settings yet",
  "config.copyFromDetail": "Replaces the cards you tick with theirs",
  "config.copyTo": "Copy to champions…",
  "config.copyToNone": "Nobody to copy to",
  "config.copyToDetail": "Ticked cards go to the champions you pick",
  "config.everyPanelHidden": "Every {panel} preset is hidden",
  "config.noPanelPresetsYet": "No saved {panel} presets yet",
  "config.saveAsKeepsPanel": "Saves this panel under a new name",
  "config.savePanelPreset": "Save {panel} preset",
  "config.savedPanelPresets": "Saved {panel} presets",
  "config.panelHoldsOnly": "Covers {panel} only.",
  "config.deletePanelDetail": "Panels that loaded it keep their values.",

  "config.name": "Name",
  "config.overwritesExisting": "Overwrites the existing {name}.",
  "config.cancel": "Cancel",
  "config.overwriteAction": "Overwrite",
  "config.deleteThisPreset": "Delete this preset",
  "config.delete": "Delete",
  "config.deleteNamed": "Delete {name}?",
  "config.noPresetsLeft": "No saved presets left.",
  "config.renameHint": "Click a name to rename it.",
  "config.close": "Close",

  "config.saveConfig": "Save config",
  "config.keepResults": "Keep the results with it",
  "config.keepResultsNone": "No results to keep yet.",
  "config.savedConfigs": "Saved configs",
  "config.deleteManyConfigs": "Delete {count} {count|one:config|other:configs}?",
  "config.deleteWithRuns": "{count} carry saved results that go with them.",
  "config.deleteNoRuns": "Live settings stay.",
  "config.export": "Export",
  "config.noConfigsLeft": "No saved configs left.",
  "config.exportCount": "Export ({count})",
  "config.deleteCount": "Delete ({count})",

  // ── Settings: Backup & sync ──────────────────────────────────────────────
  "backup.neverMid": "never",
  "backup.items": "{count} saved {count|one:thing|other:things}",

  // The restore summary. Each reading is a whole sentence.
  "backup.restoredNothing": "This PC was already up to date.",
  "backup.restoredNothingFrom": "Already up to date with {machine}.",
  "backup.restoredNothingGone": "Nothing new. Removed {gone} deleted there.",
  "backup.restoredNothingGoneFrom": "Nothing new from {machine}. Removed {gone} deleted there.",
  "backup.restored": "Restored {items}, saved {when}.",
  "backup.restoredFrom": "Restored {items} from {machine}, saved {when}.",
  "backup.restoredGone": "Restored {items}, saved {when}. Removed {gone} deleted there.",
  "backup.restoredGoneFrom":
    "Restored {items} from {machine}, saved {when}. Removed {gone} deleted there.",
  "backup.restoreConfigFailed": "{summary} Your settings could not be written ({error}).",

  // The restore dialog.
  "backup.restoreTitle": "Restore",
  "backup.restoreLead": "The app backs up your current work first.",
  "backup.sourceLatestMid": "the latest work in the folder",
  "backup.sourceLatestPrimary": "Latest work in the folder",
  "backup.savedWhen": "Saved {when}",
  "backup.savedWhenBy": "Saved {when} by {machine}",
  "backup.earlierBackups": "Earlier backups",
  "backup.keptForGood": "Kept for good",
  "backup.fromAFile": "From a file…",
  "backup.fromAFileDetail": "A backup file from anywhere",
  "backup.cancel": "Cancel",
  "backup.restoreAction": "Restore",
  "backup.sourceBackupFromMid": "the backup from {when}",
  "backup.sourcePickedFileMid": "the file you picked",
  "backup.savedWorkFilter": "Saved work",

  // Moving the folder, and dropping battles.
  "backup.moveTitle": "Move your work to the new folder?",
  "backup.moveDetail":
    "“{move}” copies {count} {count|one:file|other:files} ({size}) to the new folder.\nIf you decline, the new folder starts empty.",
  "backup.moveAction": "Move",
  "backup.movePartial": "Copied {moved} of {total}. Try again.",
  "backup.moveNothingToDo": "The new folder already had everything.",
  "backup.moved": "Moved {count} {count|one:file|other:files} ({size}).",
  "backup.dropFightsTitle": "Delete the battles already saved?",
  "backup.dropFightsDetail":
    "The folder holds {count} {count|one:battle|other:battles} ({size}).\nYou can keep or delete them.",
  "backup.dropFightsAction": "Delete them",
  "backup.deletedFights": "Deleted {count} {count|one:battle|other:battles}.",
  "backup.restoreConfirmTitle": "Restore this backup?",
  "backup.restoreConfirmDetail": "The app backs up your current work first.",

  // The card itself.
  "backup.badgeUnreachable": "Unreachable",
  "backup.badgeWorkWaiting": "Work waiting",
  "backup.badgeReady": "Ready",
  "backup.title": "Backup",
  "backup.lead": "The app keeps your work in one folder.",
  "backup.pointTravels": "Your backup has teams, configs, tags, settings, history and battles.",
  "backup.pointNotTravels": "Champions and gear stay with the game.",
  "backup.groupWhere": "Where it goes",
  "backup.folder": "Backup folder",
  "backup.folderPointSynced": "A shared folder (OneDrive, Dropbox) reaches your other PC.",
  "backup.folderPointMove": "When you change it, the app offers to move your work.",
  "backup.folderNote": "When it is empty, the app uses its own folder.",
  "backup.ownFolder": "The app's own folder",
  "backup.browse": "Browse…",
  "backup.checking": "Checking…",
  "backup.folderUnusable": "This folder can't be used.",
  "backup.currentCopySaved": "Current copy saved {when}.",
  "backup.currentCopySavedBy": "Current copy saved {when} by {machine}.",
  "backup.thisPcOnly": "This PC only.",
  "backup.noWorkYet": "No work saved here yet.",
  "backup.backupsKept": "{count} {count|one:backup|other:backups} kept, newest {when}.",
  "backup.noBackupsYet": "No backups yet.",
  "backup.savedNote": "Saved.",
  "backup.saving": "Saving…",
  "backup.backUpNow": "Back up now",
  "backup.restoring": "Restoring…",
  "backup.restoreOpen": "Restore…",
  "backup.groupTravels": "What travels",
  "backup.saveMyWork": "Save my work there",
  "backup.whenNewer": "Newer work waiting",
  "backup.whenNewerPointAsk": "The app asks which one to keep.",
  "backup.whenNewerPointAuto": "The app backs up your current work, then loads the newer one.",
  "backup.whenNewerPointIgnore": "The app never loads it.",
  "backup.modePrompt": "Ask me",
  "backup.modeSilent": "Load it automatically",
  "backup.modeNever": "Ignore it",
  "backup.groupFights": "Recorded battles",
  "backup.keepFights": "Keep them",
  "backup.keepFightsNote": "These battles take more room than anything else the app saves.",
  "backup.keepLast": "Keep the last",
  "backup.keepLastTip": "The app deletes older battles.\nIt counts arena battles separately.",
  "backup.keepLastUnit": "battles",
  "backup.keepLastArenaTip": "Counts battles in the Arena, Tag Team Arena, Live Arena and Siege.",
  "backup.keepLastArenaUnit": "arena battles",
  "backup.usageKeep": "Forget what is gone after",
  "backup.usageKeepTip":
    "For a piece or champion the game no longer has, the last use stays this long.",
  "backup.usageKeepUnit": "days",
  "backup.routineLogKeep": "Keep what routines did for",
  "backup.routineLogKeepTip": "What each step of a routine said. Older days are deleted.",
  "backup.farmHistoryKeep": "Keep farm runs for",
  "backup.farmHistoryKeepTip": "What each farm run did, with its new gear. Older runs are deleted.",
  "backup.usingAtMost": "Using at most",
  "backup.usingAtMostTip": "The app deletes the oldest first.\n0 means no limit.",
  "backup.untilClosed": "The app deletes them when you close it.",
  "backup.fightsSaved": "{count} saved, {size} in the folder above.",
  "backup.noFightsYet": "No battles saved yet.",

  // ── Dropped files ────────────────────────────────────────────────────────
  "drop.openDropped": "Drop a file to open it",
  "drop.restoreTitle": "Restore this saved work?",
  "drop.restoreDetail": "The app saves a backup of your current work first.",
  "drop.restoreAction": "Restore",
  "drop.unrecognised": "{name} is not a file this app can open.",
  "drop.teamTitle": "Add this team?",
  "drop.teamDetail": "Adds the team in {name} to your teams.",
  "drop.teamAction": "Add team",

  // ── Filters: the framework ───────────────────────────────────────────────
  "filter.clearSection": "Clear {section}",
  "filter.count": "{count} {noun}",
  // Section headings and dimension row labels. A descriptor is a module
  // constant and cannot call a hook, so it names its key and the panel
  // translates it (see `FilterDim.label`).
  "filter.affinity": "Affinity",
  "filter.role": "Role",
  "filter.relic": "Relic",
  "filter.anomalous": "Anomalous",
  "filter.ascension": "Ascension",
  "filter.ascensionStat": "Ascension stat",
  "filter.aura": "Aura",
  "filter.auraArea": "Counts in",
  "filter.auraStat": "Aura stat",
  "filter.auraUnity": "Unity aura",
  "filter.awakening": "Awakening",
  "filter.blessing": "Blessing",
  "filter.champion": "Champion",
  "filter.candidates": "Candidates",
  "filter.compare": "Compare",
  "filter.empowerment": "Empowerment",
  "filter.faction": "Faction",
  "filter.gearWorn": "Gear worn",
  "filter.glyphs": "Glyphs",
  "filter.glyphsAndBonuses": "Glyphs & bonuses",
  "filter.inGameLock": "In-game lock",
  "filter.roster": "Roster",
  "filter.copies": "Copies",
  "filter.food": "Food",
  "filter.guardian": "Faction guardian",
  "filter.souls": "Souls",
  "filter.soulGrade": "Soul grade",
  "filter.soulAwakened": "Awakened",
  "filter.soulExtra": "Extra souls",
  "filter.champ.hasExtraSoul": "Has an extra soul",
  "filter.champ.noExtraSoul": "No extra soul",
  "filter.inGameTags": "In-game tags",
  "filter.level": "Level",
  "filter.mainStat": "Main stat",
  "filter.masteries": "Masteries",
  "filter.ownership": "Ownership",
  "filter.piece": "Piece",
  "filter.place": "Place",
  "filter.rank": "Rank",
  "filter.rarity": "Rarity",
  // The Relics page's filters (relics and gemstones), and what a rule's
  // "of these" says.
  "filter.relic.relic": "Relic",
  "filter.relic.where": "Where it is",
  "filter.relic.rules": "Rules and plans",
  "filter.relic.group": "Group",
  "filter.relic.kind": "Relic",
  "filter.relic.equipped": "Equipped",
  "filter.relic.equippedYes": "Equipped",
  "filter.relic.equippedNo": "Unequipped",
  "filter.relic.wornIn": "Champion in",
  "filter.relic.collection": "Collection",
  "filter.relic.vault": "Vault",
  "filter.relic.reserve": "Reserve Vault",
  "filter.relic.gemstones": "Gemstones",
  "filter.relic.gemstonesYes": "Holds gemstones",
  "filter.relic.gemstonesNo": "No gemstones",
  "filter.relic.ready": "Ready to rank up",
  "filter.relic.readyYes": "Ready",
  "filter.relic.readyNo": "Not ready",
  "filter.relic.planned": "In a plan",
  "filter.relic.plannedYes": "In a plan",
  "filter.relic.plannedNo": "In no plan",
  "filter.relic.marked": "Mark",
  "filter.relic.markedYes": "Marked by hand",
  "filter.relic.markedNo": "Not marked",
  "filter.relic.verdict": "Verdict",
  "filter.relic.gem": "Gemstone",
  "filter.relic.shape": "Shape",
  "filter.relic.inRelic": "In a relic",
  "filter.relic.inRelicYes": "In a relic",
  "filter.relic.inRelicNo": "Loose",
  "filter.relic.gemWorn": "Its relic",
  "filter.relic.gemWornYes": "Worn",
  "filter.relic.gemWornNo": "Not worn",
  "filter.reworked": "Reworked",
  "filter.rolls": "Rolls",
  "filter.sellfile": "Sellfile",
  "filter.sets": "Sets",
  "filter.slot": "Slot",
  "filter.tags": "Tags",
  // The toggle that finds what nobody has marked, and how it reads once
  // picked — the chip says it mid-sentence beside the tag names.
  "filter.tags.none": "No tag",
  "filter.tags.noneTip": "Carries no tag",
  "filter.tags.noneChip": "no tag",
  "filter.tagsAndInGameTags": "Tags & in-game tags",
  "filter.stars": "Stars",
  "filter.stats": "Stats",
  "filter.substats": "Substats",
  "filter.verdict": "Verdict",
  "filter.whereEquipped": "Where & how equipped",
  "filter.whereItIs": "Where it is",
  "filter.wornBy": "Worn by",
  // The Gear filter's wearer row: champions, or teams' members.
  // {names} is the picks' own names, joined.
  "filter.wearer": "Wearer",
  "filter.wearer.empty": "anyone",
  "filter.wearer.dialogTitle": "Who wears it",
  "filter.wearer.mode": "Pieces",
  "filter.wearer.worn": "Worn by them",
  "filter.wearer.notWorn": "Not worn by them",
  "filter.wearer.chip": "worn by {names}",
  "filter.wearer.notChip": "not worn by {names}",
  "filter.wearer.unnamed": "Unnamed champion",
  "filter.wearer.gone": "No longer here",
  // A picked team (Gear) or a team's members (Teams page): what they wear
  // now, or the gear saved for the team.
  "filter.teamGear": "Team gear",
  "filter.teamGear.worn": "Worn now",
  "filter.teamGear.saved": "Saved gear",
  "filter.teamGear.savedChip": "in saved gear",
  // The champion filter's tags on the gear she wears. {tags} is tag names.
  "filter.gearTags": "Gear tags",
  "filter.gearTags.scope": "On",
  "filter.gearTags.anyPiece": "Any piece",
  "filter.gearTags.everyPiece": "Every piece",
  "filter.gearTags.anyPieceTip": "One of their pieces carries one of these tags.",
  "filter.gearTags.everyPieceTip": "All their pieces carry one of these tags.",
  "filter.gearTags.anyChip": "gear: {tags}",
  "filter.gearTags.everyChip": "only {tags} gear",
  "filter.gearTags.noneChip": "no {tags} gear",

  // ── Teams ────────────────────────────────────────────────────────────────
  // A member's gear state, one vocabulary: the filter and the card's hover
  // both read from here.
  "teams.stateDrifted": "Drifted",
  "teams.stateEmpty": "Slots empty",
  "teams.stateGone": "Pieces gone",
  "teams.colGearState": "State",
  "teams.stateInSync": "As saved",
  "teams.stateDriftedMid": "drifted",
  "teams.stateEmptyMid": "slots empty",
  "teams.stateGoneMid": "pieces gone",
  "teams.stateInSyncMid": "as saved",
  "teams.stateDriftedTip": "Not wearing the saved gear",
  "teams.stateEmptyTip": "The saved gear leaves a slot empty",
  "teams.stateGoneTip": "A saved piece is no longer on the account",
  "teams.stateInSyncTip": "Wearing exactly the saved gear",
  "teams.sectionGear": "Gear vs. team",

  // In-game tag names come from the game (SSOT #1); this one is ours, as is
  // `filter.champ.noInGameTag` (`useMarkerLabel`).
  "teams.inGameTagNumber": "In-game tag {n}",

  "teams.gonePieces": "{count} {count|one:piece|other:pieces} gone",
  "teams.driftedSlots": "{count} {count|one:slot|other:slots} drifted",
  "teams.emptySlots": "{count} {count|one:slot|other:slots} empty",
  "teams.emptySlotsTip": "The saved gear leaves {slots} empty. Equipping cannot fill them.",
  "teams.markEmpty": "{slot}: nothing saved here",
  "teams.applyNothingToEquip": "Nothing to equip. The saved gear leaves slots empty.",

  // The mini-map's slot marks and the pieces under them.
  "teams.markApplyFrom": "{slot}: equipping takes the saved piece from {holder}",
  "teams.markGone": "{slot}: the saved piece is no longer on the account",
  "teams.theVaultMid": "your unequipped gear",
  "teams.vaultHolder": "Unequipped",
  "teams.vaultHolderTip": "These pieces are unequipped",
  "teams.pieceGoneInSlot": "{slot} · no longer on the account",
  "teams.unknownPiece": "Unknown piece",
  // The heading of one gear piece's menu; its set, slot, rank and level beside it.
  "gear.pieceMenu": "Piece",

  // A champion with no name to show, said in words — her id is evidence and
  // rides the hover. Gone: the account no longer has her. Unknown kind: she
  // is here (or her file named her kind), but the corpus has no such
  // champion yet.
  "champion.gone": "Champion no longer here",
  "champion.unknownKind": "Unknown champion",
  "champion.goneId": "Champion no longer here ({id})",
  // A thing the game's files name by id only (the corpus has no name for
  // it yet): said in words, its id after them, so it can still be traced.
  "champion.unnamed": "Champion {id}",
  "skill.unnamed": "Skill {id}",
  "blessing.unnamed": "Blessing {id}",
  "mastery.unnamed": "Mastery {id}",
  "relic.unnamed": "Relic {id}",
  "stat.unnamed": "Stat {id}",
  "rarity.unnamed": "Rarity {id}",
  "inGameTag.unnamed": "In-game tag {id}",
  // A tag of ours with no label, or one deleted since a filter chose it: its
  // place in the list, from 1.
  "tag.unnamed": "Tag {n}",

  // Member card: identity line, stats, the three actions.
  "teams.memberLevel": "Lv {level}",
  "teams.memberLevelFaction": "Lv {level} · {faction}",
  "teams.memberLeft": "No longer on the account",
  "teams.memberAbsent": "Not on this account",
  // The heading of a team member's menu (a tile on the Team tab, a chip on
  // the Optimizer's subject bar); her name stands beside it.
  "teams.memberMenu": "Team member",
  "teams.replace": "Replace…",
  // The glyph's hover name: a name, so no ellipsis.
  "teams.replaceName": "Replace",
  "teams.replaceTip": "Another champion takes this position and keeps its settings.",
  "teams.replaceTitle": "Replace {name}",
  "optimizer.replaceNamed": "Replace {name}",
  "optimizer.blockerAbsent": "This champion is not on this account.",
  "teams.ehp": "eHP",
  "teams.colNow": "Now",
  "teams.colSaved": "Saved",
  "champCard.savedGearOf": "Saved gear of {team}",
  // A face's plate, above her card (docs/face-cards.md): the card shows her
  // as she is now where the spot around it shows something else.
  "face.now": "Gear and stats now",
  // Our Defence: the log keeps who defended, not how, so her card is today's.
  "face.defenceToday": "Today's gear and stats. The game keeps no record of your defence team.",
  "champMenu.heading": "Champion",
  "champMenu.headingMany": "{count} {count|one:champion|other:champions}",
  "champMenu.tags": "Tags",
  "champMenu.copyNumber": "Copy number",
  "champMenu.copyNumberSwap": "The two swap numbers.",
  "champMenu.showOnChampions": "Show on the Champions page",
  "champMenu.lock": "Lock in the game",
  "champMenu.lockDetail": "The game keeps them safe from selling, food and fusions.",
  "champMenu.unlock": "Unlock in the game",
  "champMenu.unlockDetail": "The game may then use them up.",
  "champMenu.lockMissed": "Champions whose lock did not change: {count}",
  "champMenu.lockFailed": "The lock did not change: {error}",
  "teams.damage": "Damage",
  "teams.noSavedDamage": "Equip the team to see damage.",
  "teams.savedOn": "Saved {date}",
  "teams.equip": "Equip",
  "teams.update": "Update",
  "teams.applyOffline": "Connect the game to equip (account menu, top right).",
  "teams.applyNothingMovable": "The missing pieces left the account.",
  "teams.applyInSync": "Already wearing the saved gear.",
  "teams.applyNoGear": "No saved gear yet. The stats shown came with the imported team.",
  "teams.applyAllInSync": "Everything already wears its saved gear.",
  "teams.updateGone": "No longer on the account.",
  "teams.updateInSync": "Already wearing the saved gear.",

  // The account-store gate — the page works offline once a sync has landed.
  "teams.loadingRoster": "Loading the roster…",
  "teams.needSync": "Sync once from the game (sync button, top right).",

  // The rail.
  "teams.filterTeams": "Filter teams or champions…",
  "teams.noTeamsYet": "No teams yet.",
  "teams.noTeamMatches": "No team matches.",
  "teams.unnamedGroup": "Unnamed · from the Optimizer",
  "teams.unnamedRailHint": "The app saves these teams and keeps them while they are in use.",
  "teams.nameTeam": "Name…",
  "teams.deleteUnnamed": "Delete all {count}",
  "teams.deleteUnnamedTitle": "Delete {count} unnamed {count|one:team|other:teams}?",
  "teams.deleteUnnamedDetail": "Their runs stay in the history.",
  // The rail's ONE count cell. A team is usually all drifted or none of it,
  // so the count itself carries the verdict — amber for drifted, plain for
  // as saved — and only the mixed team spends a second number.
  //
  // `{state}` is the gear-state vocabulary (`teams.state*Mid`) travelling
  // whole, so the rail cannot drift from the words the filter and the card's
  // hover use. A team the account can no longer judge — every champion sold —
  // states that instead of a verdict it does not have.
  "teams.railMembers": "{count} {count|one:member|other:members} · {state}",
  "teams.railAllDrifted": "All {count} {count|one:member|other:members} {state}",
  "teams.railSomeDrifted": "{count} of {total} {total|one:member|other:members} {state}",
  "teams.railMixedCount": "{count} ({total})",
  "teams.railNoneHere": "{count} {count|one:member|other:members} · none of them on the account",
  "teams.railSomeNotHere":
    "{count} of {total} {total|one:member|other:members} {count|one:is|other:are} no longer on the account",
  "teams.newTeam": "New team",
  "teams.fromBattle": "From a battle",
  // The squad standing in the game's own picker right now — the sub-line under
  // that row, saying WHY it is offered above the fights that already happened.
  "teams.seedInGame": "Picked in the game right now",

  // Groups — the headings teams are filed under. An account with none sees
  // no headings at all, so none of this shows until one is made.
  "teams.ungroupedGroup": "Ungrouped",
  "teams.newGroup": "New group",
  "teams.groupName": "Group name",
  // The group picker under a new team's name (`TeamNameDialog`).
  "teams.groupField": "Group",
  "teams.noGroup": "No group",
  "teams.renameGroup": "Rename group…",
  "teams.deleteGroup": "Delete group",
  "teams.deleteGroupTitle": "Delete {name}?",
  "teams.deleteGroupDetail": "Its teams move to “{ungrouped}”.",
  "teams.groupEmpty": "Drag a team here.",

  // The detail header.
  "teams.optimize": "Optimize",
  "teams.optimizeHint": "Opens it in the {slot}.",
  "teams.queue": "Queue",
  // The team menu's two Optimizer rows, worded like a champion's menu. A team
  // is queued into the LAST gear group (`defaultGroupFor`), a champion into
  // Solo ("It uses all your gear").
  "teams.optimizeThis": "Optimize this team",
  "teams.queueAddDetail": "It picks gear after the entries above it",
  "teams.queueHint": "Adds it to the Optimizer's queue. You stay on this page.",
  "teams.queued": "Queued",
  "teams.equipTeam": "Equip team",
  "teams.resaveAll": "Update all",
  "teams.searchName": "Search name…",
  "teams.foldWhileSearching": "Clear the search box to collapse or expand groups.",
  "teams.summaryDrifted": "{summary} · {count} drifted",
  "teams.summaryGone": "{summary} · {count} {count|one:piece|other:pieces} gone",
  "teams.summaryDriftedGone":
    "{summary} · {drifted} drifted · {gone} {gone|one:piece|other:pieces} gone",

  "teams.queueNoTeam": "No team picked.",
  "teams.queueAlready": "Already in the Optimizer's queue.",

  // Contested pieces — two champions saved wearing the same one.
  "teams.contestedPiece": "{label} ({holders})",
  "teams.contestedWarning": "Two champions were saved with the same piece: {what}.",
  "teams.contestedTitle": "Who keeps the {count} contested {count|one:piece|other:pieces}?",
  "teams.contestedDetail": "Each piece stays in one champion's saved gear. The others lose it.",
  "teams.contestedAction": "Resolve",
  "teams.contestedKeeper": "Who keeps it",

  // The team lock — a settled team nothing may change. Worded about the
  // TEAM throughout, never about gear: the app's other two locks (the
  // queue's gear lock, the game's own padlock) are about pieces, and a
  // string that said only "locked" would read as one of those.
  "teams.lock": "Lock team",
  "teams.unlock": "Unlock team",
  "teams.lockTip":
    "Its champions, saved gear, battle plan and settings can no longer change. It can still play, equip and queue.",
  "teams.locked": "Locked",
  "teams.lockedBanner": "This team is locked.",
  // The one refusal, on every press the lock disables. It names the way
  // out, because the button it sits on cannot.
  "teams.lockedBlocked": "The team is locked. Unlock it to change this.",

  "teams.emptyTeam": "This team is empty.",
  "teams.addChampions": "Add champions…",
  "teams.noTeamPicked": "Pick a team on the left.",

  // The ⋯ menu and the asks behind it.
  "teams.renameMenu": "Rename…",
  "teams.renameKey": "F2",
  // The team's note: words of the user's own, on the Team tab and in the
  // team's hover. The menu row opens the note card's editor.
  "teams.noteMenu": "Edit note…",
  "teams.noteLabel": "Note",
  "teams.noteAdd": "Add a note",
  "teams.noteEdit": "Edit the note",
  "teams.noteKeys": "Ctrl+Enter saves. Esc cancels.",
  // An unnamed team is cleared away with whatever it holds.
  "teams.noteNameFirst": "Name the team first.",
  // The team's and a group's menus (`RowMenu`): what their header says.
  "teams.menuTitle": "Team",
  "teams.groupTitle": "Group",
  "teams.moveToGroup": "Move to group",
  "teams.deleteMenu": "Delete team",
  "teams.resaveTitle": "Update the saved gear of every champion in {name}?",
  "teams.resaveDetail": "Their saved gear becomes what they wear now.",
  "teams.resaveAction": "Update",
  "teams.deleteTitle": "Delete {name}?",
  "teams.deleteDetail":
    "Its saved gear for {count} {count|one:champion|other:champions} is forgotten.",
  "teams.updateMemberTitle": "Update {name}'s saved gear?",
  "teams.updateMemberDetail": "Their saved gear becomes what they wear now.",
  "teams.removeMemberTitle": "Remove {name} from {team}?",
  "teams.removeReserveTitle": "Remove all {count} {count|one:reserve|other:reserves} from {team}?",
  "teams.removeMemberDetail": "Their saved gear is forgotten.",
  "teams.theTeamMid": "the team",

  // New team / rename dialogs.
  "teams.teamName": "Team name",
  "teams.create": "Create",

  // Adding members through the shared champion picker.
  "teams.addDialogTitle": "Add champions to the team",
  "teams.addDialogApply": "Add to team",

  // ── Teams: the fight half (teams merged into teams) ─────────
  "teams.tabs": "Team tabs",
  // The rail: what a team carries beyond its members, and the bar that
  // sizes the list or folds it away.
  "teams.railHasPlan": "Has a battle plan",
  "teams.railHasSetup": "Has Optimizer settings",
  "teams.railUnfold": "Show the team list",
  "teams.railResize": "Drag to resize the team list",
  "teams.tabTeam": "Team",
  "teams.tabPlan": "Battle plan",
  // The Battle plan tab's own switch: the skill priorities or the battle goal, beside the moves.
  "teams.planSides": "Skill priorities or battle goal",
  "teams.aheadNoBattle": "No battle in progress.",
  "teams.aheadStale": "The plan has changed since then.",
  "teams.aheadEmpty": "Nothing pre-played yet.",
  "teams.aheadBoard": "Turn {turn}, pre-played",
  "teams.landedBoard": "Turn {turn}, played",
  "teams.aheadRowBest":
    "Best move tried {count} skill {count|one:cast|other:casts}.\nThe next best is {skill} on {target}.",
  "teams.aheadRowBestOnly": "Best move tried {count} skill {count|one:cast|other:casts}.",
  "teams.aheadRowShows":
    "Click to see that turn's skill priority.\nThe plan reads the pre-played battle state.",
  "teams.aheadRowBack": "Click to leave this battle state.",
  "teams.aheadEndShows": "Click to see the battle state it ended on.\nThe goal reads it.",
  "teams.aheadEndGivenUp": "Given up · result screen: {action}",
  "teams.aheadEndPlayedOut": "Battle over · result screen: {action}",
  "teams.aheadEndBoard": "Turn {turn}, the end",
  "teams.aheadRowNotKept":
    "Click to see that turn's skill priority.\nThe app does not keep its battle state.",
  "teams.tabGear": "Gear",
  "teams.tabGearDrifted": "Gear · {count} drifted",
  "teams.tabGearEmpty": "Gear · {count} {count|one:slot|other:slots} empty",
  "teams.tabGearGone": "Gear · {count} {count|one:piece|other:pieces} gone",
  "teams.play": "Play",
  "teams.playTip": "Puts the team on the team picker and starts the battle.",
  "teams.playNoChampions": "No champions in this team yet",
  "teams.playBusy": "Another team is playing",
  "teams.playJoinTip": "Plays the battle in progress by this team's plan.",
  "teams.playOtherBattle": "Other champions are fighting a battle right now",
  "teams.cloneMenu": "Clone",
  "teams.exportMenu": "Export to file…",
  "teams.exported": "Saved {name}.",
  "teams.import": "Import from file…",
  "teams.imported": "Added {name}.",
  "teams.fileKind": "Team",
  "teams.clearBattleMenu": "Clear battle settings…",
  "teams.clearBattleTitle": "Clear the battle settings of {name}?",
  "teams.clearBattleDetail": "Place, battle plan, goal and swap rules go back to empty.",
  "teams.clearOptimizerMenu": "Clear Optimizer settings…",
  "teams.clearOptimizerTitle": "Clear the Optimizer settings of {name}?",
  "teams.clearOptimizerDetail":
    "Every member's “{page}” settings and the shared cards go back to defaults.",
  "teams.clearAction": "Clear",
  "teams.battleGoal": "Battle goal",
  "teams.battleGoalRule": "{cond} → {action}",
  "teams.battleGoalMore": "+{count} more",
  "teams.battleGoalEmpty": "No goal yet.",
  "teams.battleGoalRetry": "Retries at most {n} {n|one:time|other:times} · then {then}",
  "teams.battleGoalRetryUnlimited": "Retries until it wins",
  "teams.pool": "Reserves",
  "teams.playNoPlace": "This team has no place yet",

  // The equip-plan dialog this page opens.
  "teams.equipPlanTitle": "Equip team — {name}",
  "teams.goneNote": "{name}'s {slot}",
  "teams.goneAlert":
    "{count} {count|one:piece|other:pieces} left the account and {count|one:is|other:are} skipped: {list}",

  // ── Filters: the gear catalog ────────────────────────────────────────────
  // Option labels, hovers and chips of `src/filters/gearDims.tsx`. A
  // descriptor is a module constant, so its callbacks translate through the
  // `t` on the filter context rather than a hook.
  "filter.gear.artifacts": "Artifacts",
  "filter.gear.artifactsTip": "The six armor slots",
  "filter.gear.accessories": "Accessories",
  "filter.gear.accessoriesTip": "Ring, amulet and banner",

  "filter.gear.levelPrefix": "Lv",

  // Ascension reads as a state at 0 and a count above it.
  "filter.gear.notAscendedChip": "not ascended",
  "filter.gear.ascendedChip": "ascended {n}",
  "filter.gear.notAscendedTip": "Not ascended",
  "filter.gear.ascendedTip": "Ascended {n}",

  // Chip prefixes: the dimension names itself in the resting bar.
  "filter.gear.mainChip": "main {stats}",
  "filter.gear.ascensionChip": "ascension {stats}",
  "filter.gear.subsChip": "subs {demand}",
  "filter.gear.anomalousChip": "anomalous {demand}",
  "filter.gear.rollsChip": "rolls {demand}",

  // Where a piece is — a key per voice, never a `.toLowerCase()` in code.
  "filter.gear.unequipped": "Unequipped",
  "filter.gear.unequippedMid": "unequipped",
  "filter.gear.unequippedTip": "Not on any champion",
  "filter.gear.wornIn": "Worn · {place}",
  "filter.gear.wornInMid": "worn · {place}",
  "filter.gear.wornCollectionTip": "Worn by a champion in your collection",
  "filter.gear.wornVaultTip": "Worn by a champion in the vault",

  "filter.gear.owned": "Owned",
  "filter.gear.ownedTip": "Gear on your account",
  "filter.gear.inbox": "Inbox",
  "filter.gear.inboxTip": "Unclaimed rewards",
  "filter.gear.inboxOnlyChip": "Inbox only",
  "filter.gear.inboxInclChip": "with Inbox",

  "filter.gear.glyphed": "Glyphed",
  "filter.gear.glyphedMid": "glyphed",
  "filter.gear.glyphedTip": "A substat carries a glyph",
  "filter.gear.enhancedGlyph": "Enhanced glyph",
  "filter.gear.enhancedGlyphMid": "enhanced glyph",
  "filter.gear.enhancedGlyphTip": "A rare, epic or legendary glyph",
  "filter.gear.noGlyph": "No glyph",
  "filter.gear.noGlyphMid": "no glyph",
  "filter.gear.noGlyphTip": "No substat carries a glyph",

  "filter.gear.anomalous": "Anomalous",
  "filter.gear.anomalousMid": "anomalous",
  "filter.gear.anomalousTip": "An accessory with anomalous lines",
  "filter.gear.notAnomalous": "Not anomalous",
  "filter.gear.notAnomalousMid": "not anomalous",
  "filter.gear.notAnomalousTip": "Only classic stat lines",

  // Chaos ore — the game's rework of a piece's substats. "Reworked", never
  // "rerolled": a reroll in this app is the optimizer re-rolling an
  // ascension stat, which is a different thing (see the glossary).
  "filter.gear.reworked": "Reworked",
  "filter.gear.reworkedMid": "reworked",
  "filter.gear.reworkedTip": "Reworked with chaos ore",
  "filter.gear.notReworked": "Untouched",
  "filter.gear.notReworkedMid": "untouched",
  "filter.gear.notReworkedTip": "Never reworked",

  // The sellfile toggles show before a sellfile exists, disabled, saying why.
  "filter.gear.sfcUnavailable": "Export a sellfile on the “{page}” page first.",
  // Beside the section title: when the judging sellfile arrived, so the user
  // can tell whether what they see is current. The rule count used to lead
  // this line and was dropped — it describes the last
  // EVALUATION, not the received file, so it moved with the gear while the
  // receipt time deliberately did not.
  "filter.gear.sfcReceived": "Received {when}",
  "filter.gear.sfcKeep": "SFC keep",
  "filter.gear.sfcKeepTip": "The sellfile keeps this piece",
  "filter.gear.sfcSell": "SFC sell",
  "filter.gear.sfcSellTip": "The sellfile sells this piece",
  // The third verdict, and only a .sfc can answer it: a safeguard decided to
  // keep the piece, as the creator's own preview shows it. Worth its own
  // toggle because no rule of the sellfile would keep these pieces.
  "filter.gear.sfcSafeguarded": "SFC safeguarded",
  "filter.gear.sfcSafeguardedTip": "A safeguard keeps it. It is among the best of its kind.",
  "filter.gear.scope": "Scope",
  "filter.gear.scopeTip": "Shows each sold piece next to the pieces that could replace it.",
  "filter.gear.scopeChip": "comparing",
  // The sellfile engine's improvement chance. Reading it costs the engine
  // several times a verdict, so the page asks only while one of these is on.
  "filter.gear.improve": "Safeguard chance",
  "filter.gear.improveInfo":
    "How likely a safeguard rule keeps the piece once it reaches +16. The Sellfile Creator works it out.",
  "filter.gear.improveInfoWho":
    "Only safeguard rules that pick substats count. The piece must fit the rule's slot, set, rank and main stat.",
  "filter.gear.improveInfoRolls":
    "It plays out every upgrade left up to +16. Each one raises a substat or adds a new one, all equally likely.",
  "filter.gear.improveInfoSize":
    "A roll is sized from the piece's own rolls so far. From +12 on it comes out low or high.",
  "filter.gear.improveInfoScore":
    "Each outcome is scored on the rule's substats and weights. An average glyph is added. It must still meet the rule's substat match.",
  "filter.gear.improveInfoCut":
    "The piece is kept if fewer pieces beat it than the rule's count. The others count at their expected +16 score.",
  "filter.gear.improveInfoShare":
    "The figure is the share of outcomes that keep it. With several rules, the best one counts. A piece at +16 shows 100% or 0%.",
  "filter.gear.improveInfoNote":
    "The rule keeps the best pieces as they are now. So a piece kept today can show 0%.",
  "filter.gear.improveLow": "Under 25%",
  "filter.gear.improveLowTip": "Less than 25% likely to be kept at +16.",
  "filter.gear.improveMid": "25 to 50%",
  "filter.gear.improveMidTip": "25% up to 50% likely to be kept at +16.",
  "filter.gear.improveHigh": "50 to 75%",
  "filter.gear.improveHighTip": "50% up to 75% likely to be kept at +16.",
  "filter.gear.improveTop": "75% and up",
  "filter.gear.improveTopTip": "At least 75% likely to be kept at +16.",
  "filter.gear.improveView": "Safeguard chance view",
  "filter.gear.improveShow": "Show safeguard chance",
  "filter.gear.improveShowTip": "Writes each piece's safeguard chance on its card.",
  "filter.gear.improveSort": "Highest safeguard chance first",
  "filter.gear.improveSortTip": "Orders the pieces of each group by safeguard chance.",
  "gearCard.improveChance": "{pct}%",
  "gearCard.improveChanceTip": "{pct}% likely to be kept at +16.",

  // ── Filters: the champion catalog ────────────────────────────────────────
  "filter.champ.fullyEquipped": "Fully equipped",
  "filter.champ.fullyEquippedMid": "fully equipped",
  "filter.champ.fullyEquippedTip": "Every unlocked slot is filled",
  "filter.champ.partiallyEquipped": "Partially equipped",
  "filter.champ.partiallyEquippedMid": "partially equipped",
  "filter.champ.partiallyEquippedTip": "An unlocked slot is empty",
  "filter.champ.noGear": "No gear",
  "filter.champ.noGearMid": "no gear",
  "filter.champ.noGearTip": "Wearing nothing",

  // The star-rank buckets: 6/5/4/3 read as themselves, 2 collects everything
  // at or below it.
  "filter.champ.starsAtMost": "≤{n}★",
  "filter.champ.stars": "{n}★",

  "filter.champ.levelPrefix": "Lv",

  "filter.champ.notAscendedChip": "not ascended",
  "filter.champ.ascendedChip": "ascended {n}",
  "filter.champ.notAscendedTip": "Not ascended",
  "filter.champ.ascendedTimesTip": "Ascended {n} {n|one:time|other:times}",

  "filter.champ.notEmpoweredChip": "not empowered",
  "filter.champ.empoweredChip": "+{n}",
  "filter.champ.notEmpowered": "0",
  "filter.champ.empowered": "+{n}",
  "filter.champ.notEmpoweredTip": "Not empowered",
  "filter.champ.empoweredTip": "Empowered +{n}",

  "filter.champ.notAwakenedChip": "not awakened",
  "filter.champ.awakenedChip": "awakened {n}",
  "filter.champ.notAwakenedTip": "Not awakened",
  "filter.champ.awakenedTip": "Awakening rank {n}",

  // The place toggles say what the click will do — one whole key each.
  "filter.champ.hidePlace": "Hide champions in your {place}",
  "filter.champ.showPlace": "Show champions in your {place}",

  "filter.champ.locked": "Locked in the game",
  "filter.champ.unlocked": "Not locked in the game",
  "filter.champ.owned": "On your roster",
  "filter.champ.oneCopy": "One copy",
  "filter.champ.twoOrMore": "Two or more",
  "filter.champ.noCopyAwakened": "No copy awakened",
  "filter.champ.someCopies": "Some copies",
  "filter.champ.everyCopy": "Every copy",
  "filter.champ.missing": "Not on your roster",
  "filter.champ.food": "Food",
  "filter.champ.notFood": "Not food",
  "filter.champ.guardian": "Faction guardian",
  "filter.champ.notGuardian": "Not a faction guardian",

  // A faction the SSOT places in no alliance still gets a row of its own.
  "filter.champ.otherFactions": "Other",

  "filter.champ.noneGroup": "None",
  "filter.champ.noBlessingChip": "no blessing",
  "filter.champ.noBlessingTip": "No blessing",
  "filter.champ.noRelicChip": "no relic",
  "filter.champ.noRelicTip": "No relic",
  "filter.champ.noSetsChip": "no sets",
  "filter.champ.noSetsTip": "No complete set",
  "filter.champ.noCapstoneChip": "no capstone",
  "filter.champ.noCapstoneTip": "No bottom-row mastery",
  "filter.champ.masteriesLearned": "Learned",
  "filter.champ.fullMasteries": "Full",
  "filter.champ.fullMasteriesMid": "full masteries",
  "filter.champ.fullMasteriesTip": "Every mastery a champion can learn",
  "filter.champ.partialMasteries": "Partial",
  "filter.champ.partialMasteriesMid": "partial masteries",
  "filter.champ.partialMasteriesTip": "Some masteries, room for more",
  "filter.champ.noMasteries": "None",
  "filter.champ.noMasteriesMid": "no masteries",
  "filter.champ.noMasteriesTip": "No masteries learned",
  "filter.champ.noInGameTag": "No in-game tag",

  // The leader aura a champion GIVES. A champion may carry two (the game's
  // "lord" champions and the like), so the toggles ask "does any of hers
  // match", and the count filter is how you find the two-aura leaders.
  "filter.champ.noAura": "No aura",
  "filter.champ.noAuraChip": "no aura",
  "filter.champ.noAuraTip": "The champion has no aura.",
  "filter.champ.auraStatTip": "The aura raises {stat}.",
  "filter.champ.auraAnywhere": "Anywhere",
  "filter.champ.auraAnywhereChip": "aura anywhere",
  "filter.champ.auraAnywhereTip": "The aura counts in every battle.",
  "filter.champ.auraAreaTip": "The aura only counts in {area}.",
  "filter.champ.auraAffinityTip": "The aura only reaches {affinity} allies.",
  // A Unity aura is the game's own name for the shape where a champion gives
  // one aura to everybody and a second, extra one to her own faction.
  "filter.champ.auraUnity": "Unity aura",
  "filter.champ.auraUnityChip": "unity aura",
  "filter.champ.auraUnityTip": "A second aura for their own faction",
  "filter.champ.auraNoUnity": "Plain",
  "filter.champ.auraNoUnityChip": "plain aura",
  "filter.champ.auraNoUnityTip": "One aura for everyone",

  // ── Anomalous substats, set groups, champion places ──────────────────────
  // These live in module tables (`optimizer/model.ts`), which cannot call a
  // hook — the tables hold catalog keys and each render site translates.
  "anom.pveDealt": "PvE ⚔",
  "anom.pvpDealt": "PvP ⚔",
  "anom.bossDealt": "Boss ⚔",
  "anom.dngDealt": "DNG ⚔",
  "anom.pveTaken": "PvE 🛡",
  "anom.pvpTaken": "PvP 🛡",
  "anom.bossTaken": "Boss 🛡",
  "anom.dngTaken": "DNG 🛡",
  "anom.pveDealtTip": "Increases damage dealt in PvE.",
  "anom.pvpDealtTip": "Increases damage dealt in PvP.",
  "anom.bossDealtTip": "Increases damage dealt against bosses.",
  "anom.dngDealtTip": "Increases damage dealt in dungeons.",
  "anom.pveTakenTip": "Decreases damage taken in PvE.",
  "anom.pvpTakenTip": "Decreases damage taken in PvP.",
  "anom.bossTakenTip": "Decreases damage taken against bosses.",
  "anom.dngTakenTip": "Decreases damage taken in dungeons.",
  "anom.note": "Anomalous substat, accessories only.",
  "anom.hover": "{tip} {note}",

  "setGroup.fixed": "Sets",
  "setGroup.variable": "Scaling sets",
  "setGroup.accessory": "Accessory sets",

  // A champion's place, in both voices.
  "place.collection": "Collection",
  "place.vault": "Vault",
  "place.reserve": "Reserve Vault",
  "place.collectionMid": "collection",
  "place.vaultMid": "vault",
  "place.reserveMid": "reserve vault",
  "place.worldBoss": "World Boss",
  "place.grimForestEasyZone": "Easy zone",
  "place.grimForestMediumZone": "Medium zone",
  "place.grimForestHardZone": "Hard zone",
  "place.grimForestNightmareZone": "Nightmare zone",

  // ── The condition sentence (src/condChips.tsx) ───────────────────────────
  // A condition reads as a sentence of chips — "[subject] [metric] [when]
  // [cmp] [value]". Chip labels are lowercase on purpose: together they form
  // one sentence. Menu group headers stay sentence case.

  // The effect chooser and its hover.
  "cond.effect.buff": "Buff",
  "cond.effect.debuff": "Debuff",
  "cond.effect.status": "Status",
  "cond.effect.statusUnknown": "Status (not in the catalog)",
  "cond.effect.whatTier": "{what} · {pct}% tier",
  "cond.effect.whatAnyTier": "{what} · any tier",
  "cond.effect.anyTier": "any tier",
  "cond.effect.anyTierOf": "{name} any tier",
  "cond.effect.setBonus": "set bonus",
  "cond.effect.groupSeen": "Seen in this battle",
  "cond.effect.groupDebuffs": "Debuffs",
  "cond.effect.groupBuffs": "Buffs",
  "cond.effect.groupOther": "Other",
  "cond.effect.chip": "Effect",
  "cond.effect.pick": "pick an effect",
  "cond.effect.tip": "The buff or debuff the unit has.",

  // "Which copy?" — two Kaels told apart by slot order.
  "cond.copy.aria": "Which copy",
  "cond.copy.any": "any copy",
  "cond.copy.anyDetail": "the first one found",
  "cond.copy.tip": "Which copy of this champion you mean.",

  // Subjects — who the condition is about.
  "cond.subject.ariaNamed": "Subject: {name}",
  "cond.subject.everyAlly": "every ally",
  "cond.subject.rankedAlly": "the ally with the…",
  "cond.subject.namedAlly": "an ally, by name…",
  "cond.subject.everyEnemy": "every enemy",
  "cond.subject.rankedEnemy": "the enemy with the…",
  "cond.subject.atLeastAllies": "any ally · at least …",
  "cond.subject.atLeastEnemies": "any enemy · at least …",
  "cond.count.aria": "How many",
  "cond.count.tip": "The line is true when at least this many of them meet it.",
  // A group that counts: its head says how many and whom, its lines are all
  // asked about the same one.
  "cond.count.whoAria": "Whom to count",
  "cond.count.enemies": "{n|one:enemy|other:enemies}",
  "cond.count.allies": "{n|one:ally|other:allies}",
  "cond.count.groupTip":
    "The group is true when at least this many match it.\nAll its lines are checked on the same one.",
  "cond.count.start": "Count how many match",
  "cond.count.startDetail": "All its lines are then checked on the same enemy or ally.",
  "cond.count.startLineDetail":
    "This line becomes a group.\nClick its + to check more on the same enemy or ally.",
  "cond.count.stop": "Stop counting",
  "cond.count.stopDetail": "Each line is then checked on its own.",
  "cond.count.stopInsideDetail":
    "Its lines are then checked on the one the group around it is counting.",
  "cond.count.matched": "{n} of {all} match.",
  "cond.subject.countedLead": "each one this group counts, one at a time",
  "cond.subject.namedEnemy": "an enemy, by name…",
  "cond.subject.self": "acting champion",
  "cond.subject.theFight": "the battle",
  "cond.subject.myTeam": "my team",
  "cond.subject.theEnemies": "the enemy team",
  "cond.subject.groupMe": "This turn",
  "cond.subject.groupAllies": "Allies",
  "cond.subject.groupEnemies": "Enemies",
  "cond.subject.groupFight": "Battle",
  "cond.subject.groupSides": "Teams",
  "cond.subject.selfLead": "whose turn it is",
  "cond.subject.itLead": "each enemy this skill could aim at, one at a time",
  "cond.subject.myTeamLead": "counted or added up over your champions",
  "cond.subject.theEnemiesLead": "counted or added up over the enemies",
  "cond.subject.theFightLead": "the whole battle, both sides",
  "cond.subject.atLeastAlliesLead": "true when enough of your champions match",
  "cond.subject.everyAllyLead": "true when all your living champions match",
  "cond.subject.rankedAllyLead": "your champion with the lowest or highest of something",
  "cond.subject.namedAllyLead": "one of your champions, by name",
  "cond.subject.atLeastEnemiesLead": "true when enough enemies match",
  "cond.subject.everyEnemyLead": "true when all living enemies match",
  "cond.subject.rankedEnemyLead": "the enemy with the lowest or highest of something",
  "cond.subject.namedEnemyLead": "one enemy, by name",
  "cond.family.stats": "Stats & shield",
  "cond.family.effects": "Effects",
  "cond.family.skills": "Skills",
  "cond.family.time": "Turns & time",
  "cond.family.life": "Alive & dead",
  "cond.family.templates": "Templates",
  // Search words per family: what a player may type that the rows do not
  // say. Never shown; lowercase, space-separated.
  "cond.syn.place": "chimera form trial tier boss",
  "cond.syn.stats":
    "atk def spd speed attack defense crit damage resistance accuracy health life heal shield ehp",
  "cond.syn.effects":
    "buff debuff effect poison hex bomb burn stun freeze sleep provoke fear block stack protected",
  "cond.syn.skills": "skill cooldown ready locked cast kill a1 a2 a3 a4 a5",
  "cond.syn.time": "turn round time seconds clock turn meter tm",
  "cond.syn.templates": "template saved kept mine own",
  // wording-allow: search words, not shown — a player may type the banned word
  "cond.syn.life": "dead alive revive fallen damage dealt taken affinity outcome won lost win",
  "cond.palette.find": "Find: HP, poison, form…",
  "cond.palette.aria": "Pick what to check",
  "cond.palette.familiesAria": "Kinds of check",
  "cond.palette.readingsAria": "What to check",
  "cond.palette.whomAria": "On whom",
  "cond.palette.hits": "{n} found",
  "cond.palette.noMatch": "Nothing matches. Try another word.",
  "cond.palette.settingsAria": "Line settings",
  "cond.palette.add": "Add",
  "cond.palette.apply": "Change",
  "cond.subject.sideAlly": "ally",
  "cond.subject.sideEnemy": "enemy",
  "cond.subject.namedLabel": "{side} · {who}",
  "cond.subject.pickShort": "pick…",
  "cond.subject.pickChampion": "pick a champion",
  "cond.subject.namedChampAria": "Named champion",
  "cond.subject.championField": "champion",
  // The list a chip that names a champion opens: the enemies on the shown
  // board, then the enemies of the place the team fights at, by wave.
  "namedPick.onBoard": "In the battle",
  "namedPick.anyChampion": "Any champion…",
  "namedPick.wave": "Wave {n}",

  // The subject hover, with a preview loaded.
  "cond.subject.boundTo": "Bound to {who}",
  "cond.subject.nobodyMatched": "Nobody matched",
  "cond.subject.wholeSide": "The whole side",
  "cond.subject.fightWide": "Battle-wide",
  "cond.subject.candidates": "{label} · {n} {n|one:candidate|other:candidates}",
  "cond.subject.dropHere": "Drop a champion here.",
  "cond.subject.dragHint": "Drag a champion from the preview here.",

  // Metrics — what is read off the subject.
  "cond.metric.ariaNamed": "Metric: {name}",
  "cond.metric.hpPct": "HP %",
  "cond.metric.hp": "HP",
  "cond.metric.hpDetail": "in points",
  "cond.metric.ehp": "eHP",
  "cond.metric.maxHp": "max HP",
  "cond.metric.maxHpDetail": "as the game shows it",
  // A stat by its name on screen, never the engine's field name.
  "cond.stat.maxHp": "full max HP",
  "cond.stat.maxHpDetail": "before Destroy Max HP",
  "cond.stat.critHeal": "crit heal",
  "cond.stat.ignoreDefence": "ignore DEF",
  "cond.metric.ehpDetail": "HP × DEF",
  "cond.metric.maxHpPct": "max HP %",
  "cond.metric.maxHpPctDetail": "left after Destroy Max HP",
  "cond.metric.shield": "shield",
  "cond.metric.shieldPct": "shield %",
  "cond.metric.shieldPctDetail": "share of the max HP",
  "cond.notShownInPvp":
    "The game does not show this about an enemy in PvP. There the condition reads as unknown.",
  "cond.metric.tmPct": "turn meter %",
  "cond.metric.hasEffect": "has an effect or not",
  "cond.metric.nowOrEver": "now or ever",
  "cond.metric.effectCount": "number of an effect",
  "cond.metric.effectCountDetail": "poisons and bombs stack",
  "cond.metric.effectCountSideDetail": "across the whole side",
  "cond.metric.effectTurns": "turns left on an effect",
  "cond.turnsHow.aria": "How turns are counted",
  "cond.turnsHow.longest": "the longest",
  "cond.turnsHow.sum": "all added up",
  "cond.estHow.aria": "Which end of the estimate",
  "cond.estHow.lowest": "lowest",
  "cond.estHow.highest": "highest",
  "cond.metric.effectTurnsDetail": "the longest one",
  "cond.metric.effectTurnsSum": "turns left on an effect, added up",
  "cond.metric.effectTurnsSumDetail": "every copy counted",
  "cond.metric.buffCount": "number of buffs",
  "cond.metric.debuffCount": "number of debuffs",
  "cond.metric.countDetail": "how many a champion carries",
  "cond.metric.groupEffects": "Effects",
  "cond.metric.dead": "alive or dead",
  "cond.metric.damageTaken": "damage taken",
  "cond.metric.groupFight": "Battle",
  "cond.metric.skillReady": "skill ready or not",
  "cond.metric.skillCooldown": "cooldown",
  "cond.metric.skillLocked": "skill locked or not",
  "cond.metric.casts": "times cast",
  "cond.metric.castsDetail": "cast by the plan · 0 means none yet",
  "cond.metric.estMin": "damage estimate",
  "cond.metric.estMax": "damage estimate, highest",
  "cond.metric.groupActorSkills": "The actor's skills",
  "cond.metric.groupKitSkills": "Kit skills",
  "cond.metric.acting": "acting champion is…",
  "cond.metric.actingDetail": "which champion is acting",
  "cond.metric.groupMe": "Me",
  "cond.metric.groupStats": "Stats",
  "cond.metric.groupSide": "Side",
  "cond.metric.deadSideDetail": "how many, now or ever",
  "cond.metric.revivable": "can be revived or not",
  "cond.metric.revivableDetail": "dead without Block Revive",
  "cond.metric.revivableSideDetail": "how many dead can be revived",
  "cond.metric.effectSideDetail": "how many units",
  "cond.metric.damageDealt": "damage dealt",
  "cond.metric.turn": "turns taken",
  "cond.metric.battleTurn": "battle turn",
  "cond.metric.round": "round",
  "cond.metric.wallclock": "seconds since the start",
  "cond.metric.alliesAlive": "allies alive",
  "cond.metric.enemiesAlive": "enemies alive",
  "cond.metric.trialsDone": "trials done",
  "cond.metric.trialChain": "trial",
  "cond.metric.trialChainDetail":
    "Test one trial: its current difficulty, its progress or if it is done.",
  "cond.metric.chimeraForm": "Chimera form",
  "cond.metric.chimeraFormPick": "Chimera form…",
  "cond.metric.chimeraFormDetail":
    "Test the Chimera's form.\nYou can also pick the time it takes that form and its turn in it.",
  "cond.metric.groupChimera": "Chimera",
  "cond.metric.outcome": "outcome",
  "cond.metric.outcomeDetail": "won / lost",
  "cond.metric.groupResult": "Result",
  "cond.metric.affinity": "affinity against",
  "cond.metric.affinityDetail": "+1 ahead · 0 even · −1 behind",

  // A group's rail: the operator pill at its top, the "+" at its foot, and a
  // term row under it.
  "cond.not.label": "NOT",
  "cond.not.turnOn": "Add NOT to this group",
  "cond.not.turnOnDetail": "It then counts when it is false.",
  "cond.not.turnOff": "Remove NOT from this group",
  "cond.not.isOn": "NOT: this group counts when it is false.",
  "cond.not.lineOff": "Remove NOT from this line",
  "cond.not.lineOn": "Add NOT to this line",
  "cond.not.lineIsOn": "NOT: this line counts when it is false.",
  "cond.not.negate": "Add NOT",
  "cond.not.stop": "Remove NOT",
  "cond.not.key": "N",
  "cond.op.and": "AND",
  "cond.op.or": "OR",
  "cond.op.andTip": "Every line in this group must be true.",
  "cond.op.orTip": "Any one line in this group is enough.",
  "cond.add.label": "Add a line",
  "cond.add.detail": "Alt+→ joins it to the line above.",
  "cond.add.outside": "Add a line outside",
  "cond.add.outsideAnd": "It joins all of these by “{and}”.",
  "cond.add.outsideOr": "It joins all of these by “{or}”.",
  // The term menu's moves: one whole line per case, so no sentence is
  // spliced from a verb and an operator.
  "cond.move.in": "Move in",
  "cond.move.inKey": "Alt+→",
  "cond.move.inTop": "Nothing above it to join.",
  "cond.move.inGroup": "It becomes the last line of the group above.",
  "cond.move.inGroupGoesAnd":
    "It becomes the last line of the group above.\nThat “{and}” is then removed.",
  "cond.move.inGroupGoesOr":
    "It becomes the last line of the group above.\nThat “{or}” is then removed.",
  "cond.move.pairAnd":
    "These two lines are the whole group, so moving one changes nothing.\nTo change “{and}” to “{or}”, click it.",
  "cond.move.pairOr":
    "These two lines are the whole group, so moving one changes nothing.\nTo change “{or}” to “{and}”, click it.",
  "cond.move.inNewAnd": "It joins the line above in a new “{and}” group.",
  "cond.move.inNewOr": "It joins the line above in a new “{or}” group.",
  "cond.move.out": "Move out",
  "cond.move.outKey": "Alt+←",
  "cond.move.outOnly": "It is the only line.",
  "cond.move.outAfter": "It goes right after its group.",
  "cond.move.outAfterGoesAnd": "It goes right after its group.\nThat “{and}” is then removed.",
  "cond.move.outAfterGoesOr": "It goes right after its group.\nThat “{or}” is then removed.",
  "cond.move.outRestAnd": "The other lines become one group.\nBoth groups join by “{and}”.",
  "cond.move.outRestOr": "The other lines become one group.\nBoth groups join by “{or}”.",
  "cond.apart": "Ungroup",
  "cond.apartAnd": "Its lines join the “{and}” around it.",
  "cond.apartOr": "Its lines join the “{or}” around it.",
  "cond.apartNot": "Remove its “{not}” first.",
  "cond.apartCount": "Stop its counting first.",
  "cond.term.aria": "Condition",
  "cond.term.drag": "Drag condition",
  "cond.group.aria": "nested condition group",
  "cond.group.drag": "Drag group",
  "cond.emptyRail": "Click + to add a condition.",
  "cond.switchOff": "Turn this condition off",
  "cond.switchOn": "Turn this condition on",
  "cond.switchOffDetail": "It stays here and no longer counts.",
  "cond.group.switchOff": "Turn this group off",
  "cond.group.switchOn": "Turn this group on",
  "cond.clip.pasteNoCond": "Copy a condition first.",
  "cond.fit.notHere": "{line} cannot be checked here.",
  // A line becomes a group of its own; its "+" adds the next line to it.
  "cond.groupOne": "Make a group",
  "cond.groupOneAnd": "This line becomes a group.\nClick its + to add the next line by “{and}”.",
  "cond.groupOneOr": "This line becomes a group.\nClick its + to add the next line by “{or}”.",
  // A condition's menu (`RowMenu`): its header says which kind of line.
  "cond.template.saveAs": "Save as template…",
  "cond.template.cannotKeep":
    "A named condition in it has lost its definition. Name it again, then save.",
  "cond.template.saveFailed":
    "The templates could not be read or saved. Nothing was kept. Try again.",
  "cond.template.saveAsDetail": "Any team can then add a copy: “{add}”, then “{family}”.",
  "cond.template.name": "Template name",
  "cond.template.save": "Save",
  "cond.template.overwrite": "Overwrite",
  "cond.template.ownWhom":
    "A template brings its own lines. Each line already says on whom it checks.",
  "cond.template.delete": "Delete template",
  "cond.template.rename": "Rename template",
  "cond.template.renameOver": "The template {name} is replaced by this one.",
  "cond.template.pick": "Pick a template. Each of its lines already says on whom it checks.",
  "cond.template.deleteTitle": "Delete the template {name}?",
  "cond.template.deleteDetail": "Lines already copied from it stay as they are.",
  "cond.template.saveHelper":
    "A copy of this line is kept. Changing the line later leaves the template as it is.",
  "cond.menu.term": "Condition",
  "cond.menu.named": "Named condition",
  "cond.menu.group": "Group",
  "cond.delete": "Delete condition",
  "cond.deleteGroup": "Delete group",
  // Named conditions: a group given a name once, used anywhere in the team.
  "named.title": "Named conditions",
  "named.gone": "Named condition no longer here",
  "named.about": "{name} · {who}",
  "named.chipAria": "Named condition {name}",
  "named.tileTip": "Drag it into a condition or onto a skill priority.",
  "named.tileClick": "Click to edit it.",
  "named.new": "Name a condition",
  "named.newDetail": "Write it once. Use it anywhere in this team.",
  "named.nameGroup": "Name this group…",
  "named.nameGroupDetail": "It becomes one line. Use it anywhere in this team.",
  "named.nameWhole": "Name this condition…",
  "named.inline": "Copy here instead",
  "named.inlineDetail": "Its lines take the place of this one.",
  "named.edit": "Edit the named condition",
  "named.whoAria": "About whom",
  "named.whoActing": "Whoever acts",
  "named.whoActingDetail": "Asks about the champion whose turn it is.",
  "named.whoChampDetail": "Asks about this champion on every turn.",
  "named.whoTip": "Which champion this condition asks about.",
  "named.dialogTitle": "Named condition",
  "named.nameField": "Name",
  "named.uses": "Lines using it: {n}",
  "named.editsAll": "A change here changes every line that uses it.",
  "named.delete": "Delete",
  "named.deleteTitle": "Delete this named condition?",
  "named.deleteDetail": "The named condition's lines replace it in each line that used it.",
  "named.copy.confirmTitle": "Copy that team's named conditions?",
  "named.copy.confirmDetail":
    "If both teams have a condition with one name, this team takes the other team's lines.",
  "named.copy.count": "{n} named",
  "named.copy.only": "Only its named conditions",

  // The yes/no chips: one whole phrase per state.
  "cond.bool.deadAria": "Dead or alive",
  "cond.bool.revivableAria": "Can be revived or not",
  "cond.bool.isRevivable": "can be revived",
  "cond.bool.isNotRevivable": "cannot be revived",
  "cond.bool.isDead": "is dead",
  "cond.bool.isAlive": "is alive",
  "cond.bool.effectAria": "Has it or not",
  "cond.bool.present": "has",
  "cond.bool.absent": "does not have",
  "cond.bool.readyAria": "Ready or not",
  "cond.bool.isReady": "is ready",
  "cond.bool.isNotReady": "is not ready",
  "cond.bool.lockedAria": "Locked or unlocked",
  "cond.bool.isLocked": "is locked",
  "cond.bool.isUnlocked": "is unlocked",
  "cond.bool.outcomeAria": "Outcome",
  "cond.bool.isWon": "is won",
  "cond.bool.isLost": "is lost",
  "cond.bool.doneAria": "Done or not",
  "cond.bool.isDone": "is done",
  "cond.bool.isNotDone": "is not done",

  // The comparison and the right-hand side.
  "cond.cmp.aria": "Comparison",
  "cond.cmp.lt": "below",
  "cond.cmp.lte": "at most",
  "cond.cmp.gt": "above",
  "cond.cmp.gte": "at least",
  "cond.cmp.eq": "exactly",
  "cond.cmp.neq": "not",
  // A line said whole, one sentence per reading (its hover). {cmp} is a
  // cond.cmp.* word, {value} the number with its unit.
  "cond.read.hpPct": "The HP of {who} is {cmp} {value}.",
  "cond.read.hp": "The HP of {who}, in points, is {cmp} {value}.",
  "cond.read.maxHp": "The max HP of {who} is {cmp} {value}.",
  "cond.read.ehp": "The eHP of {who} is {cmp} {value}.",
  "cond.read.maxHpPct": "The share of the max HP {who} has left is {cmp} {value}.",
  "cond.read.shield": "The shield of {who} is {cmp} {value}.",
  "cond.read.shieldPct": "The shield of {who} is {cmp} {value} of the max HP.",
  "cond.read.tmPct": "The turn meter of {who} is {cmp} {value}.",
  "cond.read.stat": "The {stat} of {who} is {cmp} {value}.",
  "cond.read.countOn": "The number of {what} on {who} is {cmp} {value}.",
  "cond.read.effectSide": "The number of champions of {who} with {effect} is {cmp} {value}.",
  "cond.read.effectTurns": "The turns left on the longest {effect} of {who} are {cmp} {value}.",
  "cond.read.effectTurnsSum":
    "The turns left on every {effect} of {who}, added up, are {cmp} {value}.",
  "cond.read.skillCooldown": "The cooldown of {skill} of {who} is {cmp} {value}.",
  "cond.read.casts": "The number of times {who} cast {skill} is {cmp} {value}.",
  "cond.read.estMin": "The lowest damage {skill} would deal to {who} is {cmp} {value}.",
  "cond.read.estMax": "The highest damage {skill} would deal to {who} is {cmp} {value}.",
  "cond.read.turn": "The number of turns {who} has taken is {cmp} {value}.",
  "cond.read.battleTurn": "The battle turn is {cmp} {value}.",
  "cond.read.round": "The round is {cmp} {value}.",
  "cond.read.wallclock": "The seconds since the battle started are {cmp} {value}.",
  "cond.read.alliesAlive": "The number of allies alive is {cmp} {value}.",
  "cond.read.enemiesAlive": "The number of enemies alive is {cmp} {value}.",
  "cond.read.deadSide": "The number of dead champions of {who} is {cmp} {value}.",
  "cond.read.revivableSide":
    "The number of champions of {who} who can be revived is {cmp} {value}.",
  "cond.read.damageDealt": "The damage {who} has dealt is {cmp} {value}.",
  "cond.read.damageTaken": "The damage {who} has taken is {cmp} {value}.",
  "cond.read.trialsDone": "The number of trials done is {cmp} {value}.",
  "cond.tier.aria": "Difficulty",
  "cond.tier.easyDetail": "nothing done yet",
  "cond.tier.normalDetail": "Easy done",
  "cond.tier.hardDetail": "Normal done",
  "cond.tier.allDoneDetail": "Hard done",
  "cond.value.aria": "Value",
  "cond.value.numberField": "number",
  "cond.value.pct": "{n} %",
  "cond.value.range": "From {min} to {max}.",
  "cond.value.rangeOpen": "{min} or more.",
  "cond.value.leastChip": "least",
  "cond.value.mostChip": "most",
  "cond.value.picksAria": "Usual values",
  "cond.against.aria": "Compared against",
  "cond.against.number": "a number",
  "cond.against.numberDetail": "absolute",
  "cond.against.thisUnit": "this unit",
  "cond.against.thisUnitDetail": "the subject's own value",
  "cond.against.tip": "A fixed number or the same value of another unit.",
  "cond.against.metricAria": "Compared metric",

  // The value hover: what the evaluator read, and what it decided.
  "cond.verdict.true": "true",
  "cond.verdict.false": "false",
  "cond.verdict.unknown": "unknown",
  "cond.verdict.line": "{lhs} {cmp} {rhs} → {verdict}",
  "cond.verdict.of": "{metric} of {who}",
  "cond.verdict.ofDeciding": "{metric} of {who} (the deciding one of {n})",
  "cond.verdict.unknownWhy": "The game hasn't shown this value yet.",
  "cond.value.missing": "?",

  // Metric parameters: when, the acting champion, the trial chain, the skill.
  "cond.when.aria": "When",
  "cond.when.now": "now",
  "cond.when.nowDetail": "this turn",
  "cond.when.ever": "ever",
  "cond.when.everDetail": "at any point so far",
  "cond.acting.aria": "Acting champion",
  "cond.trial.chainAria": "Trial",
  "cond.trial.chainLabel": "{form} trial {n}",
  "cond.trial.chainTip":
    "The Ram, Lion and Viper forms each have 3 trials.\nEach trial goes from Easy to Normal to Hard.\nThe Ultimate form has none.",
  "cond.trial.questionAria": "Trial question",
  "cond.trial.currentTier": "current difficulty",
  "cond.trial.done": "done",
  "cond.trial.progress": "progress %",
  "cond.chimera.formAria": "Which form",
  "cond.chimera.timeAria": "Which time",
  "cond.chimera.everyTime": "every time",
  "cond.chimera.nthTime": "{ordinal} time",
  "cond.chimera.atStart": "at the start",
  "cond.chimera.afterForm": "after {form} {n}",
  "cond.chimera.turnAria": "Which Chimera turn",
  "cond.chimera.turnTip": "Counted in the Chimera's own turns.",
  "cond.chimera.whole": "all its turns",
  "cond.chimera.after": "+{n}",
  "cond.chimera.afterDetail": "its turn {n}",
  "cond.chimera.before": "−{n}",
  "cond.chimera.beforeDetail": "{n} {n|one:turn|other:turns} before it",
  "cond.chimera.formNth": "{form} ({time})",
  "cond.skill.aria": "Which skill",
  "cond.skill.kitSlot": "{slot} — by kit position",
  "cond.skill.tip": "A skill by its kit position.",
  "cond.casts.sinceAria": "Count from",
  "cond.casts.sinceTip": "Only casts from this point onward count.",
  "cond.casts.wholeFight": "this battle",
  "cond.casts.sinceRound": "since round",
  "cond.casts.sinceBattleTurn": "since battle turn",
  "cond.casts.sinceEnemyTurn": "since enemy turn",
  "cond.casts.fromAria": "From",

  // The group hover on an IF row (a plan's or a battle goal rule's).
  "cond.groupTip.allOf": "All of",
  "cond.groupTip.anyOf": "Any of",
  "cond.groupTip.notAllOf": "Not all of",
  "cond.groupTip.noneOf": "None of",
  "cond.groupTip.nested": "(group)",
  "cond.groupTip.line": "{label} → {verdict}",
  "cond.groupTip.lineWithValues": "{label}: {lhs} vs {rhs} → {verdict}",
  "cond.groupTip.condLabel": "{subject} {metric} {cmp}",

  // ── The decision board (src/planBoard.tsx) ───────────────────────────────
  // The team's one battle plan, edited as a tree of skill priorities.

  // The preview tile beside Drive.
  "plan.preview.label": "Preview the live battle",
  "plan.preview.detail": "Shows the plan's skill priorities on the battle as it runs.",
  "plan.preview.boardDetail": "Click to leave this preview.",

  // Apply — driving the running battle by this tree.
  "plan.apply.once": "Drive one turn",
  "plan.apply.onceTip": "The plan picks the skill for the next allied turn.",
  "plan.apply.run": "Drive until you click “{stop}”",
  "plan.apply.runTip": "The plan picks the skill for every allied turn until the battle ends.",
  "plan.apply.runToEnemy": "Drive until an enemy's turn",
  "plan.apply.runToBattleTurn": "Drive until battle turn {n}",
  "plan.apply.runToEnemyTurn": "Drive until enemy turn {n}",
  "plan.apply.runHint": "The arrow beside it changes where it stops.",
  "plan.apply.faceNeverMid": "until you click “{stop}”",
  "plan.apply.faceEnemyMid": "to an enemy's turn",
  "plan.apply.faceBattleTurnMid": "to battle turn {n}",
  "plan.apply.faceEnemyTurnMid": "to enemy turn {n}",
  "plan.apply.enemyTip": "You play the allied turn after it.",
  "plan.apply.battleTurnTip": "You play battle turn {n} yourself.",
  "plan.apply.enemyTurnTip": "You play the allied turn after enemy turn {n}.",
  "plan.apply.pick": "Where driving stops",
  "plan.apply.pickTip": "“{drive}” shows the stop it drives to.",
  "plan.apply.stopsHeading": "Driving stops",
  "plan.apply.stopsNever": "When you click “{stop}”",
  "plan.apply.stopsEnemy": "After an enemy's turn",
  "plan.apply.stopsBattleTurn": "At battle turn",
  "plan.apply.stopsEnemyTurn": "After enemy turn",
  "plan.apply.runningBadge": "Running",
  "plan.apply.runningToEnemy": "Running · to an enemy's turn",
  "plan.apply.runningToBattleTurn": "Running · to battle turn {n}",
  "plan.apply.runningToEnemyTurn": "Running · to enemy turn {n}",
  "plan.apply.stop": "Stop",
  "plan.apply.logArmedOnce": "Armed. The app acts on the next allied turn.",
  "plan.apply.logArmedRun": "Armed. The app drives until you click “{stop}”.",
  "plan.apply.logArmedEnemy": "Armed. The app drives until an enemy's turn.",
  "plan.apply.logArmedBattleTurn": "Armed. The app drives until battle turn {n}.",
  "plan.apply.logArmedEnemyTurn": "Armed. The app drives until enemy turn {n}.",
  "plan.apply.logReached": "The app stopped where you asked. This turn is yours.",
  "plan.apply.logDone": "Done. The app drove one turn.",
  "plan.apply.logNoBattle": "No battle is running. The app stopped.",
  "plan.apply.logStarted": "The app is starting the battle. It pauses at the first turn.",
  "plan.apply.noGround": "This team fights nowhere. Open the game's team picker first.",
  "plan.apply.startsTip":
    "Starts the battle here or at the team's place.\nIt pauses at the first turn.",
  "plan.apply.replaceTitle": "Replace the champions on the team picker?",
  "plan.apply.replaceDetail":
    "The game's team picker has other champions.\nThe app puts this team there instead.",
  "plan.apply.replace": "Replace them",
  "plan.apply.logLine": "{time} · {message}",

  // Copying a whole plan in from another team. The chip's own three
  // sentences are spelled out per copy surface rather than built around a
  // noun — a translator reorders "Copy the plan from team…" freely, and
  // could not have with the noun handed in separately.
  // The ellipsis says "a menu opens" to a reader who SEES it; a screen
  // reader announcing "ellipsis" gains nothing, so the spoken name drops it.
  "plan.copy.chip": "Copy from team…",
  "plan.copy.chipAria": "Copy from team",
  "plan.copy.wholePlan": "The whole plan",
  "plan.copy.confirmTitle": "Replace this team's plan?",
  // Same wording whichever surface copies, so it is said once.
  "plan.copy.confirmDetail": "Undo brings back what this team has now.",
  "plan.copy.confirmAction": "Replace",
  "plan.copy.skillPriorityCount": "{n} skill {n|one:priority|other:priorities}",
  "plan.copy.tip": "Copies another team's whole plan or only its named conditions.",
  // The seed: a plan to EDIT, never one to trust. The wording says what it
  // writes ("the big skills"), not how good it is — every word claiming
  // quality would be a promise the phases cannot keep.
  "plan.seed.button": "Write a first plan",
  "plan.seed.tip":
    "The app writes “{cast}” skill priorities for the big skills of each phase.\nYou can edit them afterwards.",

  // The verdict line above the tree: one whole sentence per case.
  "plan.verdict.castOn": "On this turn {who} would cast {what} on {target}",
  "plan.verdict.castGameTargeting":
    "On this turn {who} would cast {what} with the game's targeting",
  "plan.verdict.theirA1Mid": "their A1",
  "plan.verdict.wouldGiveUp": "On this turn {who} would give up",
  "plan.verdict.autoPlays": "On this turn the game's Auto plays {who}",
  "plan.verdict.bestPlays": "On this turn BEST plays the best skill for {who}",
  "plan.verdict.nothingFires": "Nothing fires this turn. The game's Auto plays {who}.",

  // The skill priorities card.
  "plan.skillPriorities.title": "Skill priorities",
  // ── Battle plan: by champion ─────────────────────
  "plan.if.notePlaceholder": "Add a note",
  "plan.if.noteAria": "Note on this skill priority",
  "rules.row.noteAria": "Note on this goal rule",
  "plan.row.switchOff": "Turn this skill priority off",
  "plan.row.switchOn": "Turn this skill priority on",
  "plan.row.switchOffDetail": "It stays here and the plan skips it.",
  "plan.skillPriorities.condAcross": "Show conditions side by side",
  "plan.skillPriorities.condDown": "Show conditions one under another",
  "plan.skillPriorities.emptyNested": "Drag a skill or a skill priority here.",
  "plan.skillPriorities.folded": "{n} skill {n|one:priority|other:priorities} hidden",
  "plan.skillPriorities.foldedDetail":
    "Their champions are hidden on the left.\nClick here to show them.",
  "plan.skillPriorities.emptyRoot":
    "Drop a skill priority here. You can also click one on the left.",

  // The kit rail down the left: faces, skill icons, the other skill priorities.
  "plan.palette.teamKits": "The team's kits",
  "plan.palette.bench": "Pool",
  "plan.palette.absent": "Not on this account",
  "plan.palette.absentHint":
    "This champion is not on your account.\nA skill priority for them never casts.",
  "plan.palette.other": "Other",
  "plan.palette.enemyIfMid": "enemy IF",
  "plan.palette.allyIfMid": "ally IF",
  "plan.palette.targetTip": "Drop it on the target of a skill.",
  "plan.palette.firstForm": "First form",
  "plan.palette.secondForm": "Second form",
  "plan.palette.noKit": "No kit in the skill library",
  "plan.palette.hint": "Drag it into the battle plan.\nClick it to add it at the end.",
  "plan.palette.ifTip":
    "An “{if}” branch.\nDrop it on a skill priority to give that skill priority an “{if}”.",
  "plan.palette.in": "IN … IF",
  "plan.palette.inTip":
    "An “{in}” condition for one phase.\nDrop it on a skill priority to give that one an “{in}”.",
  "plan.palette.add": "Add {what}",
  "plan.palette.showSkillPriorities": "Show {name}'s skill priorities",
  "plan.palette.hideSkillPriorities": "Hide {name}'s skill priorities",
  "plan.palette.oneOn": "Show one champion at a time",
  "plan.palette.oneOff": "Show every champion",
  "plan.palette.oneDetail":
    "Click a portrait to show only that champion.\nClick the shown champion to move to the next one.",

  // A rail face: its turn meter ring, and what a press or a drag does.
  "plan.rail.enemies": "Enemies",
  "plan.rail.tm": "TM {tm}%",
  "plan.rail.tmActing": "TM {tm}% · acting now",
  "plan.rail.tmNext": "TM {tm}% · acts next",
  "plan.rail.nextMark": "Acts next",
  "plan.rail.pressHides":
    "Click to hide or show their skill priorities.\nTheir skills dim but still work.",
  "plan.rail.dragReorders": "Drag a portrait between two others to change the order of the team.",

  // A skill's hover: which side it may be cast on.
  "plan.skill.targetsAlly": "Targets an ally",
  "plan.skill.targetsDeadAlly": "Revives a dead ally",
  "plan.skill.targetsAnyAlly": "Targets an ally, living or dead",
  "plan.skill.selfcast": "Casts on self",
  "plan.skill.targetsEnemy": "Targets an enemy",
  "plan.skill.sideUnknown": "Target side unknown",
  "plan.skill.heading": "{name} · {skill}",
  "plan.skill.cooldown": "On cooldown · {n} {n|one:turn|other:turns} left",
  "plan.skill.readyThisTurn": "Ready this turn",
  "plan.skill.cooldownBlocked":
    "On cooldown · {n} {n|one:turn|other:turns} left · blocked by the game",
  "plan.skill.readyThisTurnBlocked": "Ready this turn · blocked by the game",

  // Undo / redo on the Battle plan tab (`planHistory.ts`). The button's hover
  // names the edit it takes back, as the user did it. {keyword} is the
  // plan's own IF / CAST / A1 / AUTO / GIVE UP, {n} the number in the skill priority's grip.
  "planHistory.undo": "Undo",
  "planHistory.redo": "Redo",
  "planHistory.undoKeys": "Ctrl+Z",
  "planHistory.redoKeys": "Ctrl+Y · Ctrl+Shift+Z",
  "planHistory.nothingToUndo": "Nothing to undo",
  "planHistory.nothingToRedo": "Nothing to redo",
  "planHistory.addSkillPriority": "Add {keyword} skill priority {n}",
  "planHistory.removeSkillPriority": "Remove {keyword} skill priority {n}",
  "planHistory.moveSkillPriority": "Move {keyword} skill priority {n}",
  "planHistory.editSkillPriority": "Change {keyword} skill priority {n}",
  "planHistory.editSkillPriorities": "Change {count} skill {count|one:priority|other:priorities}",
  "planHistory.addRule": "Add a goal rule",
  "planHistory.removeRule": "Remove a goal rule",
  "planHistory.moveRule": "Move a goal rule",
  "planHistory.editRule": "Change a goal rule",
  "planHistory.editRules": "Change {count} goal {count|one:rule|other:rules}",
  "planHistory.editRetry": "Change the retries",
  "planHistory.addNamed": "Add named condition {name}",
  "planHistory.removeNamed": "Remove named condition {name}",
  "planHistory.editNamed": "Change named condition {name}",
  "planHistory.editNamedCount": "Change {count} named {count|one:condition|other:conditions}",
  "planHistory.editPlan": "Change the battle plan",

  // A skill priority row: its handle, its status dot and its bin.
  "plan.row.dragSkillPriority": "Drag {keyword} skill priority",
  "plan.row.groupSkillPriority": "{keyword} skill priority",
  "plan.row.a1Group": "A1 skill priority",
  "plan.row.castGroup": "CAST skill priority",
  "plan.row.ifGroup": "IF skill priority",
  // A skill priority's menu (`RowMenu`): its header names the skill priority by keyword and
  // number, as the Skill priorities card numbers it. {keyword} is the plan's own word.
  // The Skill priorities and Battle goal cards' head: a toggle for each row's own buttons,
  // and its right-click menu for how each one shows.
  "plan.rowButtons.show": "Show the row buttons",
  "plan.rowButtons.hide": "Hide the row buttons",
  "plan.rowButtons.menuHint": "Right-click to pick when each button shows.",
  "plan.rowButtons.title": "Row buttons",
  "plan.rowButtons.switch": "Switch",
  "plan.rowButtons.not": "NOT",
  "plan.rowButtons.bin": "Bin",
  "plan.rowButtons.hover": "When pointed at",
  "plan.rowButtons.always": "Always",
  "plan.menu.title": "{keyword} skill priority {n}",
  "plan.menu.titleBare": "{keyword} skill priority",
  "plan.menu.inKey": "Tab",
  "plan.menu.inDetail": "It moves to the end of the “{if}” above it.",
  "plan.menu.inOff": "Only right under an “{if}” skill priority.",
  "plan.menu.outKey": "Shift+Tab",
  "plan.menu.outDetail": "It moves out and goes right after its “{if}”.",
  "plan.menu.outOff": "It is not inside an “{if}”.",
  "plan.menu.pasteNoSkillPriority": "Copy a skill priority first.",
  "plan.menu.delete": "Delete skill priority",
  "plan.row.fires": "Fires",
  "plan.row.skipped": "Skipped · {why}",
  "plan.row.notReached": "Not reached",
  "plan.row.deleteBranch": "Delete this branch?",
  "plan.row.deleteBranchDetail": "{n} nested {n|one:branch goes|other:branches go} with it.",

  // The A1 row and the CAST row.
  "plan.a1.lead": "The acting champion uses their first skill.",
  "plan.cast.ownerAria": "Who casts this",
  "plan.cast.anyCopy": "Any {name}",
  "plan.cast.anyCopyDetail": "Either copy",
  "plan.cast.copiesTip":
    "A skill priority for any copy fires for either one.\nA bound one fires for that copy only.",
  "plan.cast.singleTip": "Fires on {name}'s turn.",
  "plan.cast.skillAria": "Skill: {name}",
  "plan.cast.arrow": "Cast on this target",
  "plan.cast.unknownSkill": "Skill no longer here",
  "plan.cast.unknownSkillTip": "Not in this champion's kit. Pick another skill.",
  "plan.cast.tipHeading": "{who} · {skill}",
  "plan.cast.tipTarget": "{target} → {resolved} ({why})",
  "plan.cast.tipGameTargetMid": "the game's own target",
  "plan.cast.tipNobodyMid": "nobody",

  // The IF row's two lanes.
  "plan.lane.then": "THEN",
  "plan.lane.otherwise": "ELSE",
  "plan.lane.addOtherwise": "Else",
  "plan.lane.elseIf": "ELSE IF",
  "plan.lane.addElseIf": "Else if",
  "plan.lane.toElseIf": "Make the ELSE an ELSE IF",
  "plan.lane.toElseIfDetail": "Its skill priorities go under a new condition.",
  "plan.lane.toElseIfOff": "Only an “{if}” with a plain “{else}”.",
  "plan.lane.removeElse": "Remove this ELSE",

  // IF is the one word for "this must be true" — the IF block, a skill priority's own
  // line (IF, and IN … IF) and a goal rule all say it.
  "plan.if": "IF",
  "plan.line.in": "IN",
  "plan.line.never": "Never",
  "plan.line.neverTip": "In this phase the skill priority never fires.",
  "plan.line.aria": "Condition of this skill priority",
  "plan.line.noteAria": "Note on this line",
  "plan.line.addNote": "Add a note",
  "plan.line.editNote": "Edit the note",
  "plan.line.pasteIf": "Paste the IF line",
  "plan.line.pasteIn": "Paste the IN … IF line",
  "plan.line.pasteDetail": "It goes under this skill priority's other lines.",
  "plan.line.pasteNoLine": "Copy an “{if}” or “{inIf}” line first.",
  "plan.line.addIf": "Add IF",
  "plan.line.addIfDetail":
    "The skill priority fires only while this is true.\nOtherwise the next skill priority gets its chance.",
  "plan.line.addIn": "Add IN … IF",
  "plan.line.addInDetail":
    "Inside the phase the skill priority also needs the “{if}”.\nOutside it nothing changes.",
  // How a skill priority's own lines decide whether it fires: the hover of Add IF and
  // Add IN … IF.
  "plan.lineHelp.noLine":
    "A skill priority with no line fires whenever it can.\nA “{cast}” skill priority needs its champion's turn and a ready skill.",
  "plan.lineHelp.skip":
    "A skill priority that cannot fire is skipped.\nThe next skill priority gets its chance.",
  "plan.lineHelp.if":
    "The skill priority fires only while the condition is true.\nIt works like an “{if}” block around this one skill priority.",
  "plan.lineHelp.in":
    "Inside the phase the skill priority also needs the “{if}”.\nOutside the phase the line changes nothing.",
  "plan.lineHelp.every":
    "With several lines, a skill priority fires only when all of them are true.\nTo need only one, put them in one condition with “{or}”.",
  "plan.lineHelp.unread": "A line the plan cannot read yet stops the skill priority from firing.",
  "plan.lineHelp.empty":
    "An “{if}” with no line turned on never lets the skill priority fire.\nThis is also true for the “{if}” of an “{in}” line.",
  "plan.lineHelp.exampleHeading": "A skill priority with IF A and IN B IF C",
  "plan.lineHelp.outside": "Outside B",
  "plan.lineHelp.outsideFires": "Fires while A is true.",
  "plan.lineHelp.inside": "Inside B",
  "plan.lineHelp.insideFires": "Fires while A and C are both true.",
  // The manual behind the "?" on the Skill priorities card, in the plainest words the
  // app has: each tab says a few paragraphs (`manual.plan.*`, held to the
  // manual limits) and shows examples on the real board.
  "plan.manual.title": "How the skill priorities work",
  "plan.clear.label": "Clear the skill priorities",
  "plan.clear.empty": "There are no skill priorities to clear.",
  "plan.clear.confirmTitle": "Clear the skill priorities?",
  "plan.clear.confirmDetail": "Every skill priority of this team is deleted. “{named}” stay.",
  "plan.manual.noChampions": "Add a champion to the team to see the examples.",
  "plan.manual.tryIt": "Change anything below to try it. Nothing here is saved.",
  "plan.manual.boardAria": "Pick a battle to read the example in",
  "plan.manual.tab.skillPriorities": "Skill priorities",
  "plan.manual.tab.build": "Build a plan",
  "plan.manual.tab.others": "A1, BEST, AUTO and GIVE UP",
  "plan.manual.tab.if": "IF",
  "plan.manual.tab.lines": "IF on a cast",
  "plan.manual.tab.target": "Target",
  "plan.manual.tab.battleGoal": "Battle goal",
  "manual.plan.skillPriorities.order":
    "Your plan is a list of skill priorities. On each of your turns the plan reads the list from the top. The first skill priority that can fire does. Only one skill priority fires per turn.",
  "manual.plan.skillPriorities.cast":
    "A CAST skill priority needs its skill to be ready. While the skill is on cooldown, the plan moves on to the next skill priority.",
  "manual.plan.skillPriorities.none":
    "When no skill priority can fire, the game's Auto plays the turn.",
  "manual.plan.skillPriorities.why":
    "{preview} above the plan shows all this on the running battle. The skill priority that fires lights up. Each one the plan skipped says why.",
  "manual.plan.skillPriorities.whose":
    "A CAST skill priority waits for its own champion's turn. On every other turn the plan skips it.",
  "manual.plan.skillPriorities.copies":
    "A team can hold two copies of one champion. A CAST skill priority is then for any copy or for one of them, such as Kael II. Click its portrait to pick. It stays with that copy when you move champions in the team.",
  "manual.plan.build.kits":
    "{kits} lists your champions with their skills. Drag a skill into the plan. Click a skill to add it at the end.",
  "manual.plan.build.other":
    "{other} holds everything that is no skill of one champion. Drop {if} between two skill priorities to add an IF. Drop it onto a skill priority to give only that one an IF.",
  "manual.plan.build.in":
    "{in} goes onto a skill priority. It is an IF for one phase of the battle.",
  "manual.plan.build.target":
    "{enemyIf} and {allyIf} go onto the target of a skill. The skill then hits only someone who fits.",
  "manual.plan.build.named":
    "{named} are conditions you use more than once. {add} makes one. Drag it into any condition or onto a skill priority. A change to it reaches every place that uses it.",
  "manual.plan.build.namedWho":
    "A named condition can ask about {acting}. That is the champion whose turn it is. Click it on the line to pick one champion instead.",
  "manual.plan.build.namedDelete":
    "You can delete a named condition without changing the plan. Its lines then stand in every place that used it.",
  "manual.plan.build.hide":
    "Click a portrait to hide that champion's skill priorities. The plan still uses them.",
  "manual.plan.build.off":
    "Right-click a skill priority for its menu. {off} keeps it in its place, but the plan skips it.",
  "manual.plan.build.ctrl": "Hold Ctrl while you drag a skill priority or a line to drop a copy.",
  "manual.plan.build.copy":
    "{copy} above the plan replaces your plan with another team's. {only} in its list brings just the named conditions. If both teams have one with the same name, yours takes the other team's lines. {copyGoal} replaces the battle goal.",
  "manual.plan.others.a1":
    "An A1 skill priority uses the first skill of whoever acts. One A1 at the end of the plan covers every champion.",
  "manual.plan.others.best":
    "BEST tries every skill cast your champion can make now on a copy of the battle. It plays on in that copy. Then it casts the skill that came out best.",
  "manual.plan.others.bestAim":
    "The list on its row says what counts as best. {goal} reads your battle goal first. A goal that counts damage or Chimera trials makes BEST aim for that. With no such goal the place decides.",
  "manual.plan.others.bestPick":
    "{win}, {damage} and {trials} in that list set it yourself, whatever the goal and the place. {trials} is for the Chimera.",
  "manual.plan.others.bestPlace":
    "At the clan bosses, the World Boss, the Proving Grounds and the Golden Goblin, BEST aims for the most damage. Everywhere else it aims for the fastest win.",
  "manual.plan.others.bestLive":
    "BEST looks for no skill cast against another player. In the arenas and in Siege the game's Auto plays that turn.",
  "manual.plan.others.bestTime":
    "Settings say how long BEST tries on each turn. With more time it looks further ahead.",
  "manual.plan.others.turn":
    "AUTO hands over to the game's Auto. With {rest} the Auto plays until the battle ends. The app does nothing more in that battle.",
  "manual.plan.others.turnOne":
    "With {turn} the Auto plays one turn. The plan decides the next one.",
  "manual.plan.others.end":
    "GIVE UP gives the battle up for the whole team. Your battle goal then decides what happens to the result.",
  "manual.plan.others.endIf":
    "GIVE UP cannot carry an IF of its own, so put it inside one. A GIVE UP outside every IF gives up whenever the plan reaches it.",
  "manual.plan.if.what":
    "An IF asks a yes or no question about the battle. Yes sends the plan into {then}. No sends it into {else}.",
  "manual.plan.if.below":
    "Inside {then} or {else} the plan reads the skill priorities just as it does at the top. When nothing there can fire, the plan continues with the skill priorities below the IF.",
  "manual.plan.if.empty": "An IF with nothing in it always answers no.",
  "manual.plan.if.unread":
    "Some things cannot be read on every turn. The plan then takes neither {then} nor {else}. It continues below the IF.",
  "manual.plan.if.pvp":
    "In PvP the plan reads of an enemy only what the game shows. HP and shields count as a share. Stats, points and cooldowns cannot be read there. Point at a line to see whether that is so.",
  "manual.plan.if.elseIf":
    "{elseIf} asks the next question when the first answer was no. The last ELSE is for when every answer was no.",
  "manual.plan.if.addElse":
    "{add} beside THEN adds an ELSE IF. The button shows while the IF has no ELSE.",
  "manual.plan.if.or":
    "An IF can hold several lines. With {or} one true line is enough. With AND every line must be true. Click the word to switch it.",
  "manual.plan.if.groups":
    "To use AND and OR together, click {outside} under the lines. The lines so far become one group. The new line joins them by the other word. Example: one of two debuffs is on the enemy AND your skill is ready.",
  "manual.plan.if.not":
    "{negate} in a line's menu puts NOT on it. The line then counts when it is false.",
  "manual.plan.if.count":
    "Two lines about “at least 2 enemies” can each find a different two. {count} in a group's menu checks all its lines on the same enemy. Example: at least 2 enemies have neither Poison nor Hex. Pick the number and enemies or allies beside AND.",
  "manual.plan.if.palette":
    "{add} opens the checks in three columns: the kind, what to read and on whom. Below them the line reads as one sentence. Its settings follow on the right, then {addBtn} to write it.",
  "manual.plan.if.find":
    "Typing above the columns searches every kind at once. Poison finds the effect checks, speed the stats.",
  "manual.plan.if.change":
    "A line shows what it reads first, then on whom, then its settings. Click either of the first two to change them in the same columns. {apply} keeps the new check.",
  "manual.plan.if.value":
    "Click the number to change it. Its buttons offer the least, the usual and the most the check can reach. A share of a bar shows its % sign.",
  "manual.plan.if.templates":
    "{save} in a menu keeps a line, a group, a whole condition or a battle goal rule under a name. After {add}, every team finds it under {family}. A team takes a copy of its own. {rename} and {delete} below the columns change the picked template.",
  "manual.plan.if.readOut": "Point at a line's check to read the whole line as one sentence.",
  "manual.plan.if.compare":
    "Each line compares by a sign and its word, such as ≤ at most. The number's list also offers another unit's value instead. Example: your SPD is higher than the enemy's.",
  "manual.plan.if.chimera":
    "{form} asks which form the Chimera is in. You can also pick one of its own turns. +1 is its first turn in that form. −1 is its last turn before it. The Ultimate form goes by the form before it: “after Ram 2” follows the second Ram form.",
  "manual.plan.target.named":
    "{champ} and {ally} in the target's list take champions by name. The skill hits the first one on your list it can hit. It never hits anyone you left out.",
  "manual.plan.target.killable":
    "{killable} goes by the app's damage estimate. With no such enemy the plan skips the skill priority. The app estimates no damage in PvP, so it finds nobody there.",
  "manual.plan.lines.who":
    "CAST, A1, BEST and AUTO skill priorities can carry one. GIVE UP cannot.",
  "manual.plan.lines.both":
    "A skill priority with several lines fires only when every line lets it. To need only one of them, put both into one IF with OR. A line the plan cannot read yet stops the skill priority too.",
  "manual.plan.lines.emptyIf":
    "An empty IF is never true. On a skill priority it blocks that skill priority for the whole battle.",
  "manual.plan.target.what":
    "{target} says whom the skill hits. An enemy or an ally means one living unit of that side. Taunt and Veil count as they do in the game. The plan passes over an enemy the skill may not target. The game's own pick, self and a dead ally are targets too.",
  "manual.plan.target.by":
    "{by} chooses when several fit. It takes the lowest or the highest of a number, such as HP % or turn meter. {order} goes by your own order instead. Champions you left out of it come last.",
  "manual.plan.target.if":
    "A target can carry its own IF. It asks about each possible target. Only those who fit can be hit. When nobody fits, the plan skips the skill priority. Unlike every other IF, an empty one here lets everyone through.",
  "manual.plan.lines.own":
    "A skill priority can carry its own IF. It then fires only while that IF is true. It works just like an IF block around that one skill priority.",
  "manual.plan.lines.in":
    "An {in} line is an IF for one phase of the battle. Outside that phase the line changes nothing. Inside it the skill priority fires only while its IF is true.",
  "manual.plan.lines.empty":
    "Inside an {in} line an empty IF blocks the skill priority during that phase only. An {in} line with an empty phase changes nothing.",
  "manual.plan.battleGoal.what":
    "The goal says what becomes of each battle. It has two lists of goal rules. The app reads each list from the top. The first true goal rule acts.",
  "manual.plan.battleGoal.during":
    "The app reads {during} after every turn. A true goal rule there gives the battle up. The same is true with {ahead}. A new goal rule there is empty. It does nothing until you add a condition.",
  "manual.plan.battleGoal.atEnd":
    "Every battle then gets its answer from {atEnd}, a given-up one too.",
  "manual.plan.battleGoal.cost":
    "At the Hydra and the Chimera only {accept} spends the key. At the Demon Lord every battle that ends costs a key, retried or not.",
  "manual.plan.battleGoal.otherwise":
    "{otherwise} is the answer when no goal rule is true. Example: one goal rule answers a big result with {stop}. With {otherwise} on {retry}, every smaller result is played again.",
  "manual.plan.battleGoal.wonOnly":
    "With no goal rule in this list, the app accepts a won battle and retries a lost one.",
  "manual.plan.battleGoal.ahead":
    "With {ahead}, {search} can look for a way to meet the goal before a battle restarts. It is off until you set it beside the battle modes. {noSearch} in a goal rule's menu leaves it out for that goal rule.",
  "manual.plan.battleGoal.answers":
    "{accept} counts the result. {retry} plays the same battle again. {stop} leaves the result on screen and stops playing.",
  "manual.plan.battleGoal.budget":
    "The retries stand under the two lists. {retries} is how often a battle is played again. {then} says what happens when none are left. The note beside it says what a retry costs at the team's place.",
  "plan.manual.ex.cooldown": "A CAST skill priority waits for its skill",
  "plan.manual.ex.whose": "A CAST skill priority waits for its champion's turn",
  "plan.manual.railTitle": "Everything a plan is built from",
  "plan.manual.retriesTitle": "How often a battle is played again",
  "plan.manual.namedExample": "Low HP",
  "plan.manual.ex.a1": "A1 works for every champion",
  "plan.manual.ex.best": "BEST finds the skill itself",
  "plan.manual.ex.turn": "AUTO hands over to the game's Auto",
  "plan.manual.ex.end": "GIVE UP gives the battle up",
  "plan.manual.ex.elseIf": "{elseIf} asks a second question",
  "plan.manual.ex.or": "OR needs one true line",
  "plan.manual.ex.named": "A named target hits nobody else",
  "plan.manual.ex.branch": "An IF picks {then} or {else}",
  "plan.manual.ex.ownIf": "A CAST skill priority with its own IF",
  "plan.manual.ex.emptyIn": "An IN line with an empty IF never fires in that phase",
  "plan.manual.ex.inIf": "An IN line only counts in its phase",
  "plan.manual.ex.aimIf": "If nobody fits a target's IF, the skill priority is skipped",
  "plan.manual.ex.during": "Give up when a champion dies",
  "plan.manual.ex.atEnd": "Play a lost battle again",
  "plan.manual.ex.keepBig": "Keep a big result and retry the rest",
  "plan.manual.sit.bigReady": "Skill ready",
  "plan.manual.sit.bigCooldown": "Skill on cooldown",
  "plan.manual.sit.turnOf": "{name}'s turn",
  "plan.manual.sit.hpHigh": "HP {pct}%",
  "plan.manual.sit.hpLow": "HP {pct}%",
  "plan.manual.sit.hpLowCooldown": "HP {pct}% and skill on cooldown",
  "plan.manual.sit.turn": "Turn {turn}",
  "plan.manual.sit.turnHp": "Turn {turn} and HP {pct}%",
  "plan.manual.sit.foeIs": "The enemy is {name}",
  "plan.manual.sit.foeOther": "Another enemy",
  "plan.manual.sit.foeHp": "Enemy HP {foe}%",
  "plan.manual.sit.allUp": "Everyone alive",
  "plan.manual.sit.down": "{name} is dead",
  "plan.manual.sit.won": "Won",
  "plan.manual.sit.lost": "Lost",
  "plan.manual.sit.damage": "Damage dealt {damage}",
  // wording-allow: {n} numbers the priority ("Skill priority 2"); "fires" is its verb, no counted noun.
  "plan.manual.result.fires": "Skill priority {n} fires.",
  "plan.manual.result.noneFires": "No skill priority fires. The game's Auto plays the turn.",
  "plan.manual.result.giveUp": "Goal rule {n} is true. The team gives up.",
  "plan.manual.result.retry": "Goal rule {n} is true. The app plays the battle again.",
  "plan.manual.result.accept": "Goal rule {n} is true. The app accepts the result.",
  "plan.manual.result.stop":
    "Goal rule {n} is true. The result stays on screen. The app keeps the key and stops playing.",
  "plan.manual.result.goesOn": "No goal rule is true. The battle goes on.",
  "plan.manual.result.noneAccept": "No goal rule is true. The otherwise answer accepts the result.",
  "plan.manual.result.noneRetry":
    "No goal rule is true. The otherwise answer plays the battle again.",
  "plan.manual.result.noneStop":
    "No goal rule is true. The otherwise answer keeps the result on screen and stops playing.",
  // ── Page manuals: the "?" beside the app-bar title (src/pageManuals.ts) ──
  // One string is one paragraph (docs/wording.md, rule 4). A {placeholder}
  // is a control's own name, filled from its catalog key.
  "manual.opt.title": "How the Optimizer works",
  "manual.opt.tab.relations": "Member limits",
  "manual.opt.champ.size":
    "On the {card} card, {limits} counts the limits you set. {candidates} are the pieces the run may use. {combos} are the builds those pieces can make.",
  "manual.opt.champ.keep":
    "{keep} puts the team or champion on screen into the run queue. {into} picks the group it goes to. {play} on the queue starts the run.",
  "manual.opt.champ.then": "The builds show up on the {results} tab. Equip one there.",
  "manual.opt.champ.form":
    "A Mythical champion has a button that shows {base} or {alt}. Click it to score the other form.",
  "manual.opt.team.run":
    "The order in which they pick gear is a separate one. You set it in the run queue. A member never gets a piece that an earlier member won. In an unnamed team the bar sets this order.",
  "manual.opt.team.click":
    "Click a member to see and change their own tabs. Double-click opens their results.",
  "manual.opt.team.change":
    "A named team keeps its champions when you tick others or use {remove}. You then work on a new unnamed team. Change a named team on the Teams page.",
  "manual.opt.team.unnamed":
    "Running an unnamed team saves it. {name} keeps it for good. The app deletes old unnamed teams that are not in use. {keep} in the Settings says how many stay, {n} at first.",
  "manual.opt.team.sharedHeading": "What the members share",
  "manual.opt.team.unlink":
    "A member's own tabs show the same three cards, collapsed. Each says it uses the team's settings. Click the {link} to give that member their own. It starts with the team's values. The same button links it again.",
  "manual.opt.save.heading": "Saving and copying settings",
  "manual.opt.save.config":
    "{saveAs} at the top of the page saves the settings of every tab as a config. Load it later on any champion. {results} saves the builds with it.",
  "manual.opt.save.preset":
    "Each settings tab also has presets. A preset holds the settings of that one tab.",
  "manual.opt.save.copy":
    "{copy} moves settings between champions without saving them. {to} and {from} let you tick the cards to copy. The copied cards replace the old ones.",
  "manual.opt.save.team":
    "A member's settings belong to the team. The same champion can have other settings alone or in another team.",
  "manual.opt.queue.draft":
    "The team or champion on screen waits in the queue with a dashed border. {play} runs it too. It goes when you pick another one. {keep}, a tick or a drag makes it stay. When you remove the row on screen, the row below it takes the screen, else the row above. With no row left, the screen is empty.",
  "manual.opt.queue.idle":
    "A member with no weights and no tie breakers does not run. They keep the gear they wear. The others cannot use it.",
  "manual.opt.queue.liveHeading": "While it runs",
  "manual.opt.queue.stages":
    "A run has three stages: {one}, {two} and {three}. Good builds show up early. The last stage goes through everything that is left. That can take long.",
  "manual.opt.queue.finish":
    "{finish} keeps the best build so far and goes on to the next champion. It turns green once the run has stopped improving. That is a good time to click it.",
  "manual.opt.queue.stop":
    "{pause} pauses the run. {stop} ends it without a result. That champion then runs first at the next start.",
  "manual.opt.queue.groups":
    "Each group uses all your gear, whatever the other groups take. Two groups can win the same piece.",
  "manual.opt.queue.flatHeading": "One order across teams",
  "manual.opt.queue.flatTwice":
    "A champion in two teams shows once, at their highest place, with a +1 badge. They are built once, for both teams.",
  "manual.opt.queue.flatBack":
    "{back} gives each team its own order again. The flat order is kept for next time.",
  "manual.opt.queue.aim":
    "Point at either one first. Each row then shows who keeps their build and who runs again.",
  "manual.opt.queue.restart":
    "{restart} runs every ticked entry again. Each one gives up the gear it kept before it runs.",
  "manual.opt.queue.equip":
    "{equip} puts on the winning build of a finished entry. You confirm the changes first.",
  "manual.opt.queue.equipAll":
    "{all} in a gear group's header does it for every finished entry in that group. One dialog shows every change.",
  "manual.opt.queue.stays":
    "A finished entry stays in the queue until you remove it. Removing it gives up the gear it kept. {clear} in the card's menu removes only the finished entries in {solo}.",
  "manual.opt.score.reach":
    "{reachable} is the best your gear pool can reach for that one stat. {current} is what the champion has now.",
  "manual.opt.score.rotation":
    "It starts as {rotation}. That scores every skill by how often the champion casts it. Pick one skill to score only that one.",
  "manual.opt.score.aimHeading": "Numbers to aim for",
  "manual.opt.score.enemy":
    "The column beside {current} shows the enemy's stats. Click their SPD to set the minimum that outruns them. The number in brackets beside their RES is the ACC you need. The one beside their ACC is the RES you need. Click either to set that minimum.",
  "manual.opt.score.cap":
    "The arrow {sheet} shows where your current stats come from. It also shows the {cap}. Above its {cap} a stat adds nothing more to the score.",
  "manual.opt.score.tolerance":
    "{tolerance} treats nearly equal scores as a tie too. At 2%, all builds within 2% of the best are ranked by the first tie breaker.",
  "manual.opt.score.goal": "With nothing weighted, the first tie breaker is the goal of the run.",
  "manual.opt.rel.orderHeading": "Who runs first decides",
  "manual.opt.rel.example":
    "Example: Arbiter should have at least 10 SPD more than Lilitu. Arbiter runs first and reaches 362, so Lilitu gets a {max} of 352. Or Lilitu runs first and reaches 241, so Arbiter gets a {min} of 251.",
  "manual.opt.rel.marginHeading": "The margin and its limits",
  "manual.opt.rel.margin":
    "{by} is the gap to keep, in points or in percent. Click a field that names members to change it.",
  "manual.opt.scen.shields":
    "{shields} adds the shields of worn gear sets to eHP. It is off at first because such a shield lasts only a few turns.",
  "manual.opt.scen.counts":
    "{carrying}, {allies} and {battle} feed bonuses that count something. A bonus per dead ally needs the number of dead allies.",
  "manual.opt.scen.rotation":
    "{rotation} shows each skill's share of turns. The damage counts all skills. Move a slider if the champion casts one more or less often.",
  "manual.opt.scen.examplesHeading": "Examples of each kind",
  "manual.opt.scen.swapHeading": "Trying another blessing or relic",
  "manual.opt.scen.aura":
    "{aura} holds what your leader adds in this battle. {area} picks whose area bonuses count. Both raise the stats of every build.",
  "manual.opt.scen.auraFill":
    "You can fill the aura from a champion instead of typing it. Only the lines that reach this champion are filled in.",
  "manual.opt.enemy.mineRows":
    "Masteries, the blessing and the relic count as their rows on the {scenario} tab say. A row with a condition starts at {never}, so set its share.",
  "manual.opt.enemy.defaultsHeading": "New champions and teams",
  "manual.opt.sets.require":
    "Click a gear set to require it. Every build then has it complete. A set that works with several piece counts asks how many. Click the count under its icon to change it. Click a required or excluded set again to clear it.",
  "manual.opt.sets.exclude":
    "To exclude a set, point at it and click the mark in its corner. The run then leaves its pieces out. An excluded set keeps the mark in red. Right-click a set for all of this in one menu.",
  "manual.opt.sets.all":
    "{all} helps when only a few sets will do. Click those afterwards to allow them again.",
  "manual.opt.sets.fit":
    "The text beside that button counts the slots your required sets take. It turns red when they do not fit.",
  "manual.opt.sets.worn": "{worn} shows the sets the champion has on.",
  "manual.opt.sets.altHeading": "Comparing gear sets",
  "manual.opt.sets.alt":
    "{add} adds a second group of set rules. The app searches each group on its own and ranks all builds together. Use it when you are not sure which set is better.",
  "manual.opt.sets.altMore":
    "{remove} takes a group out again. A group that repeats another one is skipped.",
  "manual.opt.sets.met":
    "{met} shows the gear sets that arena enemies wore most often on this champion. Click one to require those sets or to add them as an alternative.",
  "manual.opt.slots.modes":
    "Each slot has three choices. {search} tries your pieces. {worn} keeps the piece the champion has on. {empty} leaves the slot out.",
  "manual.opt.slots.facets":
    "{main} limits which main stats the slot may have. {ascend} tries other ascension stats. Click the value under either to pick.",
  "manual.opt.slots.pickHeading": "Picking stats for a slot",
  "manual.opt.slots.mains":
    "The run uses only pieces with a ticked main stat. Every one is ticked at first.",
  "manual.opt.slots.ascend":
    "With ascension stats ticked, each piece counts with the best of them, whatever it really has. With none ticked its real ascension counts.",
  "manual.opt.slots.ascendNone": "{none} scores the pieces as if they were never ascended.",
  "manual.opt.slots.upgradeHeading": "Upgrades you have not made yet",
  "manual.opt.slots.upgrades":
    "{level} scores every piece with its main stat at level 16. {ascension} does the same for ascension stats.",
  "manual.opt.slots.glyphs":
    "{glyphs} score every piece as glyphed to at least a value. An empty box uses the real glyphs. {exact} counts exactly that value, even where a piece has more.",
  "manual.opt.slots.theory": "Such a build needs the upgrades first. It scores lower without them.",
  "manual.opt.slots.theoryOff":
    "While any theorycraft is on, the red {button} button stands left of the camera. These upgrades count. So does each marked setting on {scenario}: masteries, blessing, relic, gemstones, level and ascension, {booked}. Its hover lists them. A click turns them all off.",
  "manual.opt.pool.what":
    "This card says which pieces the run may use. Gear nobody wears and the champion's own gear are in it unless a row below takes them out.",
  "manual.opt.pool.others":
    "{others} adds what other champions wear. Equipping the build takes it off them. {excluded} keeps the gear of the ones you pick out of it.",
  "manual.opt.pool.protect":
    "{tags} does the same for every champion with a tag. {teams} keeps the saved gear of a team out, worn or not.",
  "manual.opt.pool.tagged":
    "{only} and {never} go by tags on the pieces. They show up once a piece has a tag.",
  "manual.opt.pool.inbox":
    "{inbox} adds pieces you have not claimed yet. Claim them before you equip the build.",
  "manual.opt.cand.what":
    "This tab shows what the run makes of each piece you own. Look here when a piece you expected is missing from the builds.",
  "manual.opt.cand.worth":
    "{worth} means that the run tries this piece. The tab shows only these at first. Use the filter to see the others.",
  "manual.opt.cand.beaten":
    "{beaten} means that another piece is at least as good on every stat that counts. The run skips it. The line under it says which piece and by how much.",
  "manual.opt.cand.filtered":
    "{filtered} means that one of your settings keeps the piece out. The line under it says which.",
  "manual.opt.res.table":
    "The table lists the best builds, the highest {score} first. Click a row to see its pieces under the table, with its buttons beside them. Only the table scrolls. It always keeps room for five builds and the rows for comparison, so the pieces never move. In a low window the pieces get smaller if that makes them fit, or else the card scrolls. In a narrow window the pieces stay three by three and scroll sideways.",
  "manual.opt.res.refs":
    "The rows above the line are for comparison. {current} is the gear the champion wears now. {saved} is the gear saved for them in the team.",
  "manual.opt.res.before":
    "{before} is the saved gear from before its first change in the run queue, for example by {save}. It stays when the champion runs again and goes when they leave the run queue. It shows only while it differs from {saved}.",
  "manual.opt.res.hide":
    "{hide} on the {current} or {before} row takes it away. {current} comes back when the champion's gear changes. {before} is let go. The next change to the saved gear keeps a new one.",
  "manual.opt.res.same":
    "A build that is the same gear gets that row's sign beside its number. The row then goes away. Several builds can be the same gear. An upgraded copy of a piece is not the same gear.",
  "manual.opt.res.gone":
    "A red sign on {saved} means that a saved piece is no longer on the account. The numbers still count it.",
  "manual.opt.res.change":
    "The green or red number beside a stat is the change from the gear they wear. When the table is too narrow for every change beside its stat, it stands under the stat. Stats are rounded as in the game: C.RATE always down, so 99% can still fail to crit. Hover SPD to see its decimals. Scroll right for eHP, Ignore DEF and the damage.",
  "manual.opt.res.anom":
    "A ⚔ after the damage or a 🛡 after the eHP means that anomalous substats raise that number in this battle. Hover it to see which ones.",
  "manual.opt.res.from":
    "After a run with alternatives, {from} says which one found the build. {group} lists them one after another.",
  "manual.opt.res.hold":
    "Click {hold} on a build to keep its gear from the rest of its gear group. You can mark several builds. You can mark the gear they wear too.",
  "manual.opt.res.marks":
    "A small mark beside the score means that someone else in the queue keeps some of these pieces. An arrow up is an earlier entry. A hand is one set aside. An arrow down is a later entry. It loses part of its build if you take the gear. Hover the mark to see who.",
  "manual.opt.res.old":
    "The line beside {builds} says how the run ended. It warns you when your gear or settings changed since the run. Run it again then.",
  "manual.opt.res.buildHeading": "Using a build",
  "manual.opt.res.equip":
    "{equip} puts the build on after you confirm the changes. {tryOn} only shows it in the game's Fitting Room and moves no gear.",
  "manual.opt.res.keeps": "Either one also marks the build as kept for a champion in a gear group.",
  "manual.opt.res.save":
    "{save} saves the build as the champion's gear in their team. {tag} marks the champion or the pieces.",
  "manual.opt.hist.heading": "Earlier runs",
  "manual.opt.hist.what":
    "{history} at the top of the page lists finished runs. Pick one to bring back its builds and its settings. They replace the settings the champion has now.",
  "manual.opt.hist.keep":
    "A new run with the same champion and settings takes the place of the old one. {keep} in the Settings says how many runs stay. The oldest go first. A locked run always stays, even after {clear}.",
  "manual.shot.team2": "Dungeon team",
  "manual.opt.tab.subject": "Champion or team",
  "manual.opt.tab.score": "Scoring",
  "manual.opt.champ.heading": "What a run does",
  "manual.opt.champ.pick":
    "{subject} at the top of the page opens your champions and teams. Tick one champion to work on them. Tick several to make a team. {battle} makes a team from the champions who fought a recorded battle.",
  "manual.opt.champ.runs":
    "On {battle}, battles in a row with the same team at the same place share one row. Each time a farm plays, its battles are one row too, even when it changed champions between them. A click on such a row takes its newest battle. The arrow at the end of the row lists each team and build it used.",
  "manual.opt.champ.what":
    "A run tries your gear on one champion and keeps the builds that score highest. It needs a goal first. Weight at least one stat on the {stats} tab.",
  "manual.opt.team.heading": "A team",
  "manual.opt.team.order":
    "The bar above the tabs shows the members in the order of the Teams page. The flag marks the leader. Drag a member to change the order.",
  "manual.opt.team.reserve":
    "{reserve} sets how many of each member's top builds the later members cannot use. A higher number leaves later members less to pick from.",
  "manual.opt.team.after":
    "{equip}, {tag} and {save} act on each member as soon as they finish. Equipping needs the game connected.",
  "manual.opt.team.shared":
    "The team shares one {aura}, {pool} and {enemy} card. Stats, gear sets and slots always belong to each member.",
  "manual.opt.team.ownHeading": "A card of their own",
  "manual.opt.team.linkMid": "link button",
  "manual.opt.queue.all":
    "Every run goes through the queue. {play} runs the ticked entries from top to bottom.",
  "manual.opt.queue.team":
    "A team is one entry. Its members run from top to bottom. Drag a member by their name to change that order.",
  "manual.opt.queue.kindsHeading": "Solo and gear groups",
  "manual.opt.queue.reserving":
    "Inside a gear group no piece is shared. The top entry picks first and keeps its winning gear. Every champion in the group can then wear their build at the same time.",
  "manual.opt.queue.free":
    "{solo} uses all your gear and keeps nothing. It shows the best build one champion could reach on their own. Members of a team there still never share a piece.",
  "manual.opt.queue.hold":
    "A finished entry keeps the builds marked {hold} on the {results} tab. Without marks, a champion keeps their best build. For a team entry, {reserve} says how many builds each member keeps.",
  "manual.opt.queue.worn":
    "A kept piece stays out of every other run in its group. That counts even for the champion who wears it now. Only a slot on {keepWorn} still uses it.",
  "manual.opt.queue.move":
    "An entry you move into a gear group loses its result and the gear it kept. It has to run again. An entry you move into {solo} keeps its result but gives up the gear.",
  "manual.opt.queue.which":
    "A lone champion starts in {solo} and a team in the last gear group. {fresh} under {into} adds another gear group. Drag an entry onto another group to move it. An empty {solo} shows up while you drag.",
  // One champion in several entries.
  "manual.opt.queue.shared":
    "Two teams of one gear group can share a champion. The upper team builds them. The lower one uses that build and runs its other members. Move the lower team up and it builds them instead. A lone champion is not let into a group that already builds them.",
  "manual.opt.queue.flatten":
    "{flatten} puts the teams of a gear group into one numbered order. Drag a champion to any place in it, past the members of other teams.",
  "manual.opt.queue.againHeading": "Running again",
  "manual.opt.queue.aside":
    "Untick an entry with its {tick} to set it aside. It does not run next time. One that has run keeps its result and its pieces. One that has not keeps the gear they wear.",
  "manual.opt.queue.tickMid": "tick",
  "manual.opt.queue.rerun":
    "{only} runs one champion again and nothing else. {here} also runs the members after them and every ticked entry below in the group.",
  "manual.opt.score.priority":
    "A stat's {priority} is its weight. Only the ratio between the weights matters. Weights of 2 and 4 score the same as 1 and 2.",
  "manual.opt.score.fair":
    "Each stat counts against the best your gear pool can reach for it. That keeps a big stat like HP and a small one like C.RATE fair.",
  "manual.opt.score.limits":
    "{min} and {max} are hard limits. A build outside them is dropped whatever it scores.",
  "manual.opt.rel.what":
    "For a team, a {min} or {max} can name members. Right-click the field, pick {more} or {less} and tick them. A {min} keeps the champion above each one ticked, a {max} below each.",
  "manual.opt.rel.order":
    "The member who runs first is searched freely. The one who runs second must fit the first one's new build.",
  "manual.opt.rel.easier":
    "A {min} can be out of reach when the first one took the gear it needs. A slower build always meets a {max}. So let the champion who needs more of the stat run first.",
  "manual.opt.rel.every":
    "{every} means the whole team, a member who joins later too. Use it with +1 on SPD for the fastest champion of the team.",
  "manual.opt.rel.several":
    "With several members, a minimum stays above the highest of them and a maximum below the lowest. A percent counts from that one.",
  "manual.opt.rel.tighter":
    "A champion can have their own limit and a member's. The tighter one wins.",
  "manual.opt.rel.source":
    "A member who does not run this time counts with their kept build, else with the gear they wear.",
  "manual.opt.rel.results":
    "The status line on the {results} tab says what each limit came to. A build's stat hover says how far it clears it.",
  "manual.opt.rel.slot":
    "The limit belongs to the place in the team. A champion who takes the place takes it over. {back} turns it into the number it came to.",
  "manual.opt.rel.loop":
    "Limits in a loop can never all hold, like Arbiter above Lilitu while Lilitu is above Arbiter. The run ignores the one set last. Its field wears the {warn}.",
  "manual.opt.rel.warnMid": "warning mark",
  "manual.opt.rel.aura":
    "Leader auras and blessings that change a stat at battle start are not counted. The margin is your buffer for them.",
  "manual.opt.rel.alone": "A champion optimized alone has no members, so the row is dimmed.",
  "manual.opt.score.arena":
    "{arena} shows the typical stats of this champion as met in arena battles. A build should keep up with them.",
  "manual.opt.score.ehp":
    "{ehp} is how much damage your champion survives. It counts HP and DEF together, so weighting it dims both. With HP or DEF weighted, {ehp} is dimmed instead.",
  "manual.opt.score.ehpDef":
    "DEF protects less when the enemy ignores part of it. Set how much on the {enemy} card.",
  "manual.opt.score.damage":
    "{damage} scores your hits against the enemy on the {scenario} tab. Stats the skills use are dimmed because {damage} already counts them. With one of them weighted, {damage} is dimmed instead.",
  "manual.opt.score.damageOff":
    "Without a priority or a place in {ties}, the run leaves {damage} out. {skill} then reads {none}. {results} then scores the damage against the enemy in Settings. Pick a skill there to score {damage} at full priority.",
  "manual.opt.score.crit":
    "{crit} sets how often a skill crits. {never} leaves C.RATE out. % counts the build's C.RATE. {always} fills an empty C.RATE {min} with the C.RATE a sure crit needs. The skill's own crit chance counts toward it.",
  "manual.opt.score.floor":
    "A few bonuses are left out of the count. The real damage is at least this much.",
  "manual.opt.score.tie":
    "{tie} decide the order of builds that score the same. The first one counts first. The next one settles what is still equal.",
  "manual.opt.enemy.why":
    "{damage} and {ehp} both depend on the enemy. A wrong enemy picks the wrong gear.",
  "manual.opt.enemy.place":
    "{pick} fills the card from a stage. {highest} takes each stat at its highest over all champions there. You can pick one champion instead. The stage also sets the area bonus. Pick the stage you really play.",
  "manual.opt.enemy.star":
    "The search box there also finds a place by a champion who fights there. A star saves a champion or a whole stage as an enemy you can pick again.",
  "manual.opt.enemy.team":
    "For a team, this is the place of the team. Change it here and the Teams page has the new one too.",
  "manual.opt.enemy.def":
    "The enemy's DEF blocks part of your damage. {destroyed} and {cruelty} lower it.",
  "manual.opt.enemy.level":
    "{level} counts for skills that scale with enemy level. {kind} decides which bonuses and skill parts count. Every enemy is scored as neutral affinity.",
  "manual.opt.enemy.ignoreHeading": "Ignore DEF on both sides",
  "manual.opt.enemy.mine":
    "Your own Ignore DEF has no field. It adds up from gear sets, skills, masteries, blessing, relic and area. It raises only your damage.",
  "manual.opt.enemy.theirs":
    "The card's {ignore} belongs to the enemy. It ignores part of your DEF and lowers only your {ehp}. Set 0 for enemies without Savage-style gear sets.",
  "manual.opt.enemy.defaults": "{settings} decides which enemy a new champion or team starts with.",
  "manual.opt.scen.what":
    "These cards say what the score assumes about the battle. Every run and every number on the page reads them.",
  "manual.opt.scen.own":
    "{hp} and {shield} describe the champion at the moment they hit. Some skills read them.",
  "manual.opt.scen.max":
    "{booked} scores every skill at its top level. {ascended} sets the level, rank and ascension to score at. An empty field means the top and shows it in gray.",
  "manual.opt.scen.effectsHeading": "How masteries, blessings and relics count",
  "manual.opt.scen.stats":
    "Stat lines always count, like gear: stat masteries, the relic's stats and the awakening ranks. Nothing needs setting for them.",
  "manual.opt.scen.combat":
    "A combat effect changes a hit: more damage, a higher stat, ignored DEF or less damage taken. Each one is a row you set.",
  "manual.opt.scen.modes":
    "{never} leaves the effect out. {always} counts it on every hit. A % counts it on that share of hits. 20% of a +30% bonus adds 6% on average.",
  "manual.opt.scen.stacks":
    "A bonus that builds up counts at its full stacks. A +1% per stack bonus that stops at 30% counts +30%. Having fewer stacks is the same as a lower %.",
  "manual.opt.scen.when":
    "A row with a battle condition starts at {never}. The app cannot know how often the condition holds. The share is yours to set.",
  "manual.opt.scen.counted":
    "A bonus per ally, buff or debuff reads the counts in {own}. With the count at zero the row shows what one is worth.",
  "manual.opt.scen.perBuild":
    "An effect that grows with the champion's own stats counts for each build. So does one that needs a stat above or below the enemy's.",
  "manual.opt.scen.constant":
    "A bonus on every hit raises the score of every build alike. It changes which gear wins only when other goals share the score.",
  "manual.opt.scen.unscored":
    "Turn meter, heals, extra turns and the buffs an effect places are not scored.",
  "manual.opt.scen.swap":
    "{blessing} and {relic} show what the champion wears. Pick another one there to see what it would do. Nothing changes in the game.",
  "manual.opt.scen.gemstones":
    "{relic} also lists the gemstones in the relic the champion wears, slot by slot. They count in the score. Two of one gemstone add up. Click a slot to score any gemstone of its shape instead. Nothing changes in the game. A Live Arena gemstone counts only when the enemy's place is Live Arena.",
  "manual.opt.scen.gemstonesFollow":
    "Until you change a slot, the slots show the game's gemstones and follow each sync. A gemstone you pick stays until you change it again. Picks that differ from the worn gemstones are a theorycraft and are marked. The round arrow beside {gemstones} brings back the worn gemstones. Then the slots follow the game again.",
  "manual.opt.scen.gemstonesPicked":
    "A relic you pick instead brings its own slots. They start empty. Each slot is a pick from the start. Its slots are known once a champion on your roster wears one. A gemstone counts in the score like the relic itself. A gemstone for other kinds of hits only, such as reflected hits or bombs, adds nothing.",
  "manual.opt.scen.met":
    "{met} shows what arena enemies used most often on this champion, with the share of each. It stands on the cards of the masteries, the blessing and the relic. It shows once you have met the champion in the arena.",
  "manual.shot.team": "My team",
  "manual.shot.tag": "Main team",
  "manual.battle.title": "How the Battle page works",
  "manual.battle.tab.playing": "While it plays",
  "manual.battle.tab.ahead": "Turns ahead",
  "manual.battle.tab.numbers": "Stats and graph",
  "manual.battle.run.gameTeam":
    "While the game's team picker is open, the list also offers {gameTeam}. It plays the champions standing there, with the game's own battle modes. {save} in that row keeps them as a team.",
  "manual.battle.run.equip":
    "{equip} shows while champions of the team wear other gear than the team saved. It puts the saved gear back on.",
  "manual.battle.run.swap":
    "{swap} shows while the game's team picker holds other champions. It puts your team there and starts nothing.",
  "manual.battle.run.misses":
    "{misses} stops after that many missed goals in a row. With no goal, a loss is a miss. 0 never stops. Each time the app starts, {times} is {n} and {misses} is {m}.",
  "manual.battle.run.superRaid":
    "{superRaid} shows where the game offers it. Each battle then costs double and gives double loot.",
  "manual.battle.goal.retries":
    "{retries} shows where the team plays and how often one battle may be retried.",
  "manual.battle.where.heading": "Where it starts",
  "manual.battle.where.play":
    "With the game's team picker open, {play} starts there. Otherwise it first opens the team's place in the game.",
  "manual.battle.where.menu":
    "{arrow} lists both: {here} uses the team picker the game has open. {atPlace} always goes to the team's place.",
  "manual.battle.fight.pick":
    "{arrow} also lists the battle modes of this place. A pick starts nothing. {play} then carries its name. The pick counts for this team on every page until the app closes.",
  "manual.battle.fight.default":
    "Without a pick, a team with a battle plan plays {plan}. At the Hydra and the Chimera it also uses {prePlay}: {search} where the battle plan's {tab} are set, else {on}. A team without a battle plan plays {auto}.",
  "manual.battle.fight.game":
    "With {auto} or {quick} the game plays. Neither uses the battle plan. {quick} shows the result at once and records nothing.",
  "manual.battle.fight.savedTeam":
    "{auto} and {quick} keep the skill instructions of a saved team picked in the game's team picker. It must have the same champions and the same leader. The battle then starts in the saved team's order.",
  "manual.battle.fight.best":
    "{best} needs no battle plan. Each turn the app tries every skill cast on a copy of the battle and plays the best one. It is not there for battles against another player.",
  "manual.battle.fight.bestAim":
    "The team's goal decides what is best. Without one it is the fastest win. A place scored by damage gets the most damage instead.",
  "manual.battle.pre.heading": "Pre-play before the battle",
  "manual.battle.pre.what":
    "{prePlay} stands under the battle modes: {off}, {on} or {search}. With {on}, the app first plays a copy of the battle to its end. A battle that would miss the goal restarts at once.",
  "manual.battle.pre.on":
    "It works with {auto}, {best} and {plan}. It is dimmed where it cannot work. Its hover says why. That is {quick}, a battle you play yourself, a background run and every battle against another player.",
  "manual.battle.pre.auto":
    "With {auto}, the battle starts with the game's Auto off. After the copy, the app turns Auto on.",
  "manual.battle.pre.cost":
    "Each restart uses up one retry of the goal and costs the same as any retry. It is free at the Hydra and the Chimera. In a dungeon it costs the energy again. At the Demon Lord it costs a key.",
  "manual.battle.search.what":
    "{find} helps when the battle would miss the goal. The app changes skill casts before the miss: each skill on each target it can take. It plays each change to the end. The first battle that meets the goal is played for real. When there is none, the battle restarts.",
  "manual.battle.search.where":
    "It works only with {plan}. Its settings are part of the team's battle plan, on the {tab} tab of the Teams page.",
  "manual.battle.search.miss":
    "The miss is where the battle goal asks for a retry. That is a goal rule in {early} or the end of the battle. Goal rules that retry early help, because each trial or damage mark there is a place to start from.",
  "manual.battle.search.range":
    "{howFar} says how many of your turns before the miss the app may change. More turns find more but take longer. Under {advanced}, {from} leaves the turns nearest the miss as they are. From 5 with 8 back, the app tries your turns 8 to 5 back.",
  "manual.battle.search.notBefore":
    "{notBefore} restarts the battle at once when the miss comes before that turn. 0 looks at every miss.",
  "manual.battle.search.firstMet":
    "Once a change meets the goal, the app still tries the other skill casts of that turn. It plays the one that deals the most damage. Under {advanced}, {firstMet} plays the first change that meets the goal instead. The battle starts sooner, maybe with less damage.",
  "manual.battle.search.skills":
    "Under {advanced}, each champion of the team shows their skills. The app tries only the skills that are lit, each on every target it can take. A champion with every skill dimmed plays by the battle plan alone.",
  "manual.battle.search.steps":
    "In a routine, the step for the Demon Lord always looks. It plays the skill casts that deal the most damage. Steps with their own retries look when the battle would be lost.",
  "manual.battle.play.pause":
    "{pause} pauses before your next turn. Enemy turns before it still happen.",
  "manual.battle.play.finish":
    "{finish} plays this battle out without retries. It accepts only a result that meets the goal. Then it stops.",
  "manual.battle.play.stop":
    "{stop} gives the battle up now and accepts nothing. Its hover says what that costs.",
  "manual.battle.play.cost":
    "You keep a key the game takes only for a win or an accepted result. The energy taken at the start is spent.",
  "manual.battle.play.demon":
    "At the Demon Lord every battle that ends takes its key. {stop} asks there to close the game, because that keeps the key. The app then starts the game again.",
  "manual.battle.paused.heading": "After a pause",
  "manual.battle.paused.resume": "{resume} plays the turn that is waiting.",
  "manual.battle.paused.auto":
    "In a battle on Auto, a pause turns the game's Auto off. {resume} turns it back on. A quick battle continues.",
  "manual.battle.hand.heading": "A battle you play yourself",
  "manual.battle.hand.join":
    "During a battle you play yourself, the {card} card is about that battle. Its first button joins with your team and its battle plan. It is dimmed while other champions are fighting.",
  "manual.battle.hand.pause": "{pause} turns the game's Auto off, so your next turn waits for you.",
  "manual.battle.hand.giveUp": "{giveUp} is in the list of {arrow}. It counts as a loss.",
  "manual.battle.record.what": "{record} counts what happened since you started the team.",
  "manual.battle.record.tries":
    "For a team that retries, {tries} shows all tries, the ones given up early and the ones played out. The rows below show the lowest, middle and highest value.",
  "manual.battle.record.list":
    "{list} shows every try, newest first. The numbers of a gray row come from the pre-played turns, because the app gave that battle up. A magnifier means that the app looked for better skill casts. Hover a mark in a row to read what decided it.",
  "manual.battle.record.best":
    "While the app looks for better skill casts, {best} compares them with your battle plan. It turns green once they deal more damage.",
  "manual.battle.record.tried": "{tried} counts your turns it has looked at.",
  "manual.battle.record.playBest":
    "{playBest} stops looking and plays the best skill casts found. They may still miss the goal.",
  "manual.battle.live.heading": "Which battle is shown",
  "manual.battle.turns.decided":
    "A turn that went as planned has no text. Text under a turn says what the battle plan or goal did instead.",
  "manual.battle.turns.auto": "A turn the battle plan left to Auto has an A on its portrait.",
  "manual.battle.ahead.what":
    "{start} plays the battle on in a copy of the game, up to its end. Nothing is cast in the game itself.",
  "manual.battle.ahead.rows":
    "The turns that would follow stand below in a lighter tone. Click one to see the battle as it would be then. Click {end} to see how it would end. {back} returns to the live battle.",
  "manual.battle.ahead.endMid": "the last row",
  "manual.battle.ahead.who":
    "Dashes divide them from the turns already played. Hover the dashes to read who plays your side. {plan} is the battle plan of the team on the {card} card. {auto} is the game's Auto.",
  "manual.battle.ahead.likely":
    "These turns are only likely. If a turn goes differently, they turn italic until the app has pre-played again.",
  "manual.battle.ahead.again":
    "{again} starts over from the current turn. {clear} removes the turns ahead.",
  "manual.battle.each.heading": "After every turn",
  "manual.battle.each.what":
    "After one click on {start} the app also pre-plays after every turn. The button is then {stop}. After a stop, {goOn} starts again where it stopped.",
  "manual.battle.each.live": "With another battle on screen, the button first goes back to {live}.",
  "manual.battle.each.run":
    "A team started with {prePlay} pre-plays its battles itself. The button is dimmed meanwhile. It is also dimmed while the team on the {card} card is not the one fighting.",
  "manual.battle.best.stop": "{stop} gives the turns back to you. The end of the battle does too.",
  "manual.battle.best.aim":
    "Right-click the button to pick what Best move aims for. {place} aims for the most damage at places scored by damage. Elsewhere it aims for the fastest win. The same menu picks how it looks for damage. A pick also starts Best move.",
  "manual.battle.best.ahead":
    "Pre-play waits while Best move plays. The turns ahead then show what Best move expects. They do so too when a battle plan or a routine plays with Best move. Their dashes read {best}.",
  "manual.battle.stats.heading": "The stats",
  "manual.battle.stats.what":
    "{show} opens damage, healing and turn meter for each champion. {meter} counts the turns a champion gave the rest of the team. A full bar is one turn. Click a champion to see each skill.",
  "manual.battle.stats.boss":
    "At the Chimera the stats also list the trials and the turn each one was done. At the Hydra they list who was devoured and when.",
  "manual.battle.stats.views": "{soFar} counts the turns played. {ahead} adds the turns ahead.",
  "manual.battle.graph.who":
    "{who} picks the team or one champion. The third view always counts the whole team.",
  "manual.battle.graph.marks":
    "Marks show a boss growing stronger, a new round or a champion swallowed by the Hydra. A ring shows who is swallowed next. At the Chimera a strip names each form.",
  "manual.battle.graph.whole":
    "The turns ahead show as a fainter line. With {whole} off, the graph shows only the turns so far.",
  "manual.battle.damage.game":
    "In the live battle the game itself works the numbers out. That needs the game's Auto off and no team playing.",
  "manual.battle.damage.leaves":
    "An estimate leaves out the enemy's damage reduction, debuffs such as Weaken and what builds up in battle. A ≈ marks a minimum: part of the skill could not be counted.",
  "manual.battle.run.what":
    "The {card} card plays a team. Click the row under {team} to pick which one.",
  "manual.battle.run.where":
    "In a narrower window, the card is a bar above the battle. Where the board and the turns do not fit side by side, {board} and {turns} are two tabs under it. On a phone the bar stays in view too.",
  "manual.battle.run.times":
    "{times} counts finished battles. A retry is no new battle. 0 plays until you stop.",
  "manual.battle.fight.off": "With {off} you cast the skills. The app only records the battle.",
  "manual.battle.fight.plan":
    "{plan} plays every turn by the battle plan. When no skill priority fires, the game's Auto plays that turn.",
  "manual.battle.battleGoal":
    "The goal says which results count and which are retried. You set it on the team's {plan} tab on the {teams} page.",
  "manual.battle.live.what":
    "{live} shows the battle being played now. With no battle running it shows the game's team picker.",
  "manual.battle.live.pvp":
    "Against another player the board shows no more of an enemy than the game does. Only the turn order looks further ahead. HP and shields are a share of the max HP. The relic, the blessing and the main mastery show. Stats, gear and cooldowns are missing. A day after the battle they show in the past battle.",
  "manual.battle.live.leave":
    "{older} and {newer} go one battle back or forward. {past} lists every recorded battle.",
  "manual.battle.live.runs":
    "In {past}, battles in a row with the same team at the same place share one row. Each time a farm plays, its battles are one row too, even when it changed champions between them. The arrow at the end of such a row lists its battles. {pick} lists them the same way on its {tab} tab.",
  "manual.battle.live.play":
    "Starting a team does not change the battle you look at. Clicking a turn leaves {live} too. Click {live} to follow along again.",
  "manual.battle.cards.heading": "Counters, destroyed and raised stats",
  "manual.battle.cards.counters":
    "Some skills count something, like hits taken or uses. They act when the count reaches its end. The count stands on the icon of the skill that uses it, like 6/9. It turns gold when it is full. A count that acts at its end turns gold one step before. A count kept by a relic, a blessing or another champion's skill stands beside the granted skills.",
  "manual.battle.cards.destroyed":
    "A destroyed stat shows its loss beside its value, like DEF −25%. It is one total for all sources. It comes back when the round ends. Each source stops adding at its own limit, so a stronger source can still add more. The hover lists every skill in this battle that can destroy the stat, with its limit for this champion. A Decrease debuff of the same stat is separate.",
  "manual.battle.cards.grown":
    "Some skills and gemstones raise a stat with each count, like HP +5% for each hit taken. The raise shows beside the stat's value, like HP +10%. It stays until the battle ends. The hover lists each skill that raises the stat, with its count and its limit.",
  "manual.battle.cards.effects": "A card also shows its buffs and debuffs.",
  // wording-allow: a heading cannot hold a slot; it names the trees the section explains
  "manual.battle.keep.heading": "Videos, files and Best move trees",
  "manual.battle.keep.video":
    "{video} at the top of the page makes a video of the battle on screen. {pace} sets how fast the turns go by.",
  "manual.battle.keep.file":
    "{save} saves the battle as a file. {load} opens such a file again. Videos and files go into the folder Rüstmeister in your Downloads.",
  "manual.battle.keep.trees":
    "{trees} shows how Best move picked each turn. A battle has them only when {record} in the Settings was on while it was played.",
  "manual.battle.turns.list":
    "{turns} lists every turn of the battle. Click one to see the battle as that turn began. The turn being played has a row too. Its skill and result fill in when it is done. The last row is how the battle ended.",
  "manual.battle.turns.marks":
    "Hover a turn to see who took what. An exclamation mark after the damage means a critical hit. A mastery icon means that mastery triggered. Its number says how often.",
  "manual.battle.turns.bestHeading": "Best move plays the rest",
  "manual.battle.turns.best":
    "{start} hands every turn of yours to Best move, from the next one. It needs no team and ignores any battle plan. While a team plays, it works only with {off}.",
  "manual.battle.turns.bestTime":
    "Settings say how long it tries each turn, with a time of its own for damage. At the Abyss Devourer, the turn clock cuts it short.",
  "manual.battle.turns.bestOpen":
    "{undecided} means it found no win in its time and could not try everything. You can still win. {lost} means it tried other moves on every turn and none won.",
  "manual.battle.turns.graphHeading": "The graph",
  "manual.battle.turns.graph":
    "{show} draws the battle turn by turn. Pick {damage}, {healing} or {turns}. Hover the graph for the numbers at a turn.",
  "manual.battle.turns.graphGuess":
    "The dashed line guesses the damage up to the battle's end, at the pace of the last turns. It shows at the Demon Lord, Hydra, Chimera and World Boss. The wider the band around it, the less sure the guess.",
  "manual.battle.turns.graphWindow":
    "{window} shows the same graph larger. You can copy a picture of it there.",
  "manual.battle.turns.numbersHeading": "Damage on an enemy",
  "manual.battle.turns.numbers":
    "Hover a portrait in the battle. You see what each skill of the champion whose turn it is would do there.",
  "manual.battle.turns.estimate":
    "Elsewhere the list shows an {estimate} of the damage on an enemy. It goes from a hit without a critical hit to a critical one.",
  // The Teams page's "?": the team's own rules. The skill priorities and the battle goal have
  // their own manual (`plan.manual.title`); this one points there.
  "manual.teams.title": "How the Teams page works",
  "manual.teams.shot.damage": "Damage dealers",
  "manual.teams.shot.support": "Support",
  "manual.teams.head.heading": "The buttons and the team list",
  "manual.teams.head.play":
    "{play} opens the team's place, puts the team on the team picker and starts the battle. Its button shows the battle mode it will use.",
  "manual.teams.head.optimize":
    "{optimize} opens the team in the Optimizer. {queue} adds it to the Optimizer's queue.",
  "manual.teams.list.battle":
    "{new} under the team list makes a team. {battle} takes the champions of a recorded battle or of the game's team picker. A recorded battle also gives the team its place and the gear they wore.",
  "manual.teams.list.runs":
    "In {battle}, battles in a row with the same team at the same place share one row. Each time a farm plays, its battles are one row too, even when it changed champions between them. A click on such a row takes its newest battle. The arrow at the end of the row lists each team and build it used.",
  "manual.teams.list.file":
    "{export} in the team's menu saves the team to a file. {import} under {new} adds it, on another account too. The file brings the battle plan, the goal and each member's stats. It brings no saved gear. Champions you do not own stay in the team until you replace them.",
  "manual.teams.list.unnamed":
    "Teams the Optimizer saved without a name stand at the end of the list. The app deletes the oldest ones that nothing uses. {keep} in Settings says how many stay. To keep a team for good, click {name} at its top.",
  "manual.teams.tab.gear": "Saved gear",
  "manual.teams.gear.what":
    "Each member keeps the gear the team was saved with. Their card shows that gear. A champion in several teams has saved gear in each of them.",
  "manual.teams.gear.equip":
    "{equip} puts a member's saved gear on. {equipTeam} at the top does it for every member after you confirm the changes. Both need the game. {play} changes no gear, so equip the team first.",
  "manual.teams.gear.background":
    "Champions in a {background} battle cannot change gear until it ends. Equipping leaves them out. It also leaves out a member who needs a piece those champions wear.",
  "manual.teams.gear.update":
    "{update} does the reverse. The member's saved gear becomes what they wear now. {updateAll} does that for every member.",
  "manual.teams.gear.columns":
    "{saved} shows the stats with the saved gear. {now} shows the stats with what they wear. The higher value is green and the lower one red. Equal values are gray.",
  "manual.teams.gear.damage": "{damage} is known only for the gear they wear now.",
  "manual.teams.gear.remove": "A member you remove from the team loses the saved gear.",
  "manual.teams.state.heading": "Does the gear still match?",
  "manual.teams.state.where":
    "The mark at a member's top right compares the saved gear with what they wear. The filter on this tab lists the same four marks.",
  "manual.teams.state.same":
    "{asSaved} means they wear exactly the saved gear. {drifted} means they wear something else in some slot.",
  "manual.teams.state.empty":
    "{empty} means the saved gear has nothing for a slot they can use. Equipping cannot fill it. Fill the slot in the game. {update} on the member's card then saves it.",
  "manual.teams.state.gone":
    "{gone} means a saved piece is no longer on your account. Equipping leaves that slot out. {update} on the member's card saves what they wear instead.",
  "manual.teams.gear.resolve":
    "Two members can be saved with the same piece. A warning then shows it. {resolve} asks who keeps the piece. The others lose it.",
  "manual.teams.gear.lock":
    "{lock} keeps the team as it is. You cannot delete it or change its champions, saved gear, plan or settings. It can still play, equip and queue. The pointer shows which controls the lock holds. A click on one makes the lock pulse. The Optimizer has the same lock button next to the team.",
  "manual.teams.note.what":
    "{add} keeps a note with the team, in your own words. Enter starts a new line, Ctrl+Enter saves and Esc cancels. A note saved empty is removed. {edit} in the {more} menu opens it too.",
  "manual.teams.note.unnamed": "An unnamed team takes a note once it has a name.",
  "manual.teams.list.filter":
    "{filter} finds a team by its name, its note, its group or a champion in it.",
  "manual.teams.place.what":
    "{playsAt} is the team's place. The team plays there, from this page and in a routine. The Optimizer builds it for that place too.",
  "manual.teams.place.lead":
    "The first champion under {team} leads. {leads} marks them. The whole team gets their aura.",
  "manual.teams.place.drag":
    "Drop a champion on another one to swap the two. Drop them between two others to move them in there.",
  "manual.teams.place.pool":
    "Every battle lets in only so many champions. The first ones in the team play. The rest are the {pool}.",
  "manual.teams.place.removeAll":
    "{removeAll} beside the {pool} takes every reserve off the team. It asks first and says how many go. Their saved gear is forgotten. A locked team refuses it.",
  "manual.teams.place.two":
    "Two teams can have the same place. A routine then plays the one higher in the list.",
  "manual.teams.place.nowhere":
    "A team can also have no place. It then plays wherever the game's team picker is open. It still has a battle plan.",
  "manual.teams.roles.what":
    "{roles} sort your members by what they do in a battle. A champion can stand in several. The first one in a role is the one you want most.",
  "manual.teams.roles.fill":
    "{champs} fills a role. You can also drop a member's portrait on it. {addRole} makes a new one.",
  "manual.teams.roles.removeAll":
    "{removeAll} beside {champs} takes every champion off that role. They stay members of the team.",
  "manual.teams.roles.copy":
    "{copy} takes the roles of another Live Arena team or of the Grim Forest. Only champions who are members here come along.",
  "manual.teams.roles.order":
    "{pickOrder} says how many of each role the app picks, the top role first. A role at 0 gets nobody. A champion a draft call picked counts for their role too.",
  "manual.teams.roles.twice":
    "Example: two roles list the same champion first. The app picks them for the upper role. For the lower role it picks the next champion on that list.",
  "manual.teams.roles.short":
    "{fill} decides when there are more picks than places. {top} gives the top role its whole number first. {each} gives every role one before any role gets a second.",
  "manual.teams.roles.shortExample":
    "Example: you want 2 damage dealers, 2 healers and 1 reviver, but only 3 places are left. {top} picks 2 damage dealers and 1 healer. {each} picks one of each.",
  "manual.teams.roles.rest": "Places the roles leave free go to the {members}, in their order.",
  "manual.teams.draft.calls":
    "{calls} are your own rules for picks and bans. Each one has an IF and a THEN. THEN picks, bans or leads. {add} makes one. Example: IF they picked a champion you fear, THEN pick the one who beats them.",
  "manual.teams.draft.lines":
    "The IF can ask about their picks, their ban and their points. It can also ask about your picks, your pick number and the first pick. {line} adds another question. A draft call without one does nothing.",
  "manual.teams.draft.any":
    "A line can list several champions. {they} is true when they picked any one of them. With {not} it is true when they picked none of them.",
  "manual.teams.draft.when":
    "{banned} asks which of your champions they banned. The app knows that only after the ban, so use it with {lead}. {pickNo} works only with {pick}.",
  "manual.teams.draft.removeAll":
    "Every list of champions in a call has {removeAll} beside its plus. It asks first and empties only that list.",
  "manual.teams.draft.first":
    "THEN takes the first champion on its list that is still free. {calls} come before every other order. When none is true, the orders decide.",
  "manual.teams.draft.bans":
    "{bans} lists their champions, the most wanted ban first. The app bans the first one they picked. {champs} adds some. If they picked none of them, the app bans the one that beat you most.",
  "manual.teams.draft.leaders":
    "{leaders} says who leads. The first one who was picked and not banned does. Two copies of one champion each have a place in it. A dashed mark means that a later aura is stronger than an earlier one.",
  "manual.teams.fight.pick":
    "{arrow} is the arrow beside {play}. It lists the battle modes the team's place allows. Picking one starts nothing.",
  "manual.teams.fight.keep":
    "The {title} you pick counts for that team on every page until the app closes.",
  "manual.teams.fight.run":
    "{thisRun} holds for every team you play. {times} is how many battles to play. {misses} ends it sooner when too many battles miss the goal.",
  "manual.teams.fight.more":
    "{manual}, the question mark on the Battle page, explains each battle mode.",
  "manual.teams.plan.sides":
    "{skillPriorities} says what your champions cast. {battleGoal} says what the app does with the result.",
  "manual.teams.plan.search":
    "{search} holds how far back the app looks when a start picks {find}. It also holds which skills of each champion the app may try. Every start of this team reads it.",
  "manual.teams.plan.manual":
    "{manual} is the question mark on both cards. It explains them with examples you can try.",
  "manual.teams.plan.preview":
    "{preview} shows your plan on the battle that runs now. The skill priority that would fire lights up. It changes nothing in the game.",
  "manual.teams.plan.once":
    "The steering wheels let the plan play in the game. {once} plays your next turn and then stops.",
  "manual.teams.plan.driveMid": "the wide wheel",
  "manual.teams.plan.drive":
    "Click {drive} to let the plan play on until the stop on the button. {pick} changes that stop, for example to an enemy's turn or a battle turn.",
  "manual.teams.plan.start":
    "With no battle running, both wheels start one. If the game's team picker is open, it starts there. Otherwise the app goes to the team's place. With {once} the battle then pauses at your first turn.",
  "manual.teams.plan.paused":
    "While the team is paused, the wheels play the turn that is waiting. {resume} lets the team continue by itself.",
  "manual.teams.fight.default":
    "Until you pick, a team with a battle plan plays {plan}. A team without one plays {auto}.",
  "manual.teams.fight.ahead":
    "{ahead} plays the battle ahead to its end before it starts. A battle that would miss the goal starts over at once. With a battle plan, it is on at the Hydra and the Chimera until you turn it off. A retry there keeps the key.",
  "manual.teams.battleGoal.where":
    "{battleGoal} sums up what the app does with each result. Click it to change it. Arena teams have no goal, because they play to win.",
  "manual.teams.ahead.heading": "Pre-play on the plan",
  "manual.teams.ahead.what":
    "{turns} stands beside the plan and lists the battle's turns. {start} plays the running battle ahead by the plan as it is now. Nothing is cast in the game.",
  "manual.teams.ahead.rows":
    "Point at one of your turns ahead to highlight the skill priorities that picked it. Click it to see that battle state in the plan.",
  "manual.teams.ahead.end":
    "The last row shows how the battle would end and what the goal would answer. Click it for the battle state the goal reads.",
  "manual.teams.ahead.stale":
    "After you change the plan, the list says that the plan changed. {start} then plays the new plan.",
  "manual.gear.title": "How the Gear page works",
  "manual.gear.tab.sell": "Selling",
  "manual.gear.ruleExample": "Fast gear",
  "manual.gear.eventExample": "Gear event",
  "manual.gear.sf.what":
    "A sellfile is a list of sell rules. You make one on the {creator} page. Once you export it there, it judges every piece here.",
  "manual.gear.sf.colour":
    "A card's color shows the answer. Green is kept and red is sold. Yellow means a safeguard keeps the piece, because it is among the best of its kind.",
  "manual.gear.sf.rule":
    "Under the card stands the rule that decided. {unmatched} means that no rule fits the piece, so it is kept.",
  "manual.gear.sf.filter":
    "In the filter, {keep}, {sell} and {safeguarded} show only those pieces. {scope} shows each sold piece beside the ones that could replace it.",
  "manual.gear.sf.chance":
    "{chance} is how likely a safeguard keeps the piece once it is at +{max}. Pick a range to filter by it. {show} writes it on each card. {sort} also puts the likeliest pieces of each group at the front.",
  "manual.gear.mirror.both":
    "Click a piece here and the game opens it. Open a piece in the game and this page selects it.",
  "manual.gear.mirror.hidden":
    "A filter hides pieces but does not unselect them. They stay ticked in the game. “{clear}” takes them off too.",
  "manual.gear.mirror.creator":
    "Pieces you select on the {creator} page arrive here too. When the creator is set to sell, they start selling in the game.",
  "manual.gear.tick.artifacts": "Tick artifacts",
  "manual.gear.tick.accessories": "Tick accessories",
  "manual.gear.tick.others":
    "Pieces already ticked there are unticked when you did not select them here.",
  "manual.gear.tick.keptHeading": "Pieces the app would keep",
  "manual.gear.tick.kept":
    "The app asks before it ticks a piece you may want to keep. Such a piece has a {neverSell} tag or an in-game lock. The sellfile or a safeguard can also keep a piece. So can a build an agent saved and locked. With {guard} on in Settings, the saved gear of your teams counts too.",
  "manual.gear.tick.keptPick":
    "The question sorts those pieces into groups by what keeps them. Each safeguard, rule, team and tag has its own group, by name. Tick a whole group to sell its pieces. Open a group to see its pieces, then click the ones you want. Shift and click picks every piece in between. Nothing kept is ticked until you pick it.",
  "manual.gear.tick.inbox":
    "Gear in the Inbox is never ticked. It sells from the game's Inbox screen.",
  "manual.gear.up.which":
    "It takes the selected pieces you see. With nothing selected, it takes every piece shown. If the filter hides everything you selected, {open} is dimmed.",
  "manual.gear.up.event":
    "While an event pays points for upgrades, {stopAt} ends the upgrading at that many points. Each milestone in it shows its reward. The list starts on the points you picked on the {farm} page.",
  "manual.gear.up.stopMid": "the points list",
  "manual.gear.up.runHeading": "While it upgrades",
  "manual.sfc.title": "How the Sellfile Creator works",
  "manual.sfc.what":
    "The Sellfile Creator makes sell rules from your gear. Export your rules there as a sellfile. The app then uses it.",
  "manual.sfc.gear": "The {gear} page colors every piece by it.",
  "manual.sfc.farm":
    "The {farm} page can upgrade new gear the sellfile keeps and sell new gear it sells.",
  "manual.sfc.mirrorHeading": "Selecting gear in the creator",
  "manual.sfc.select":
    "Pieces you select in the creator are selected on the {gear} page too. {mirror} in the sidebar also passes them on to the game.",
  "manual.sfc.view":
    "When the creator is set to view, the game shows the piece you click. That ends selling in the game.",
  "manual.sfc.sell":
    "When it is set to sell, the game opens its sell screen with your pieces ticked. You click Sell in the game yourself. Pieces the app would keep are not ticked.",
  "manual.sfc.counts": "The lines under {mirror} count the selected artifacts and accessories.",
  "manual.sfc.held":
    "A warning beside {mirror} means some selected pieces are not ticked, because the app would keep them. Click it to pick the ones that may go.",
  "manual.sfc.feedHeading": "Your gear in the creator",
  "manual.sfc.feed":
    "{creator} in the top bar is green while the app sends your gear to the creator.",
  "manual.sfc.pause":
    "Click {creator} to pause. The app then ignores what you select in the creator.",
  "upgradeRun.ticksHidden": "The filter hides every piece you selected.",
  "manual.gear.tab.upgrade": "Upgrade",
  "manual.gear.mirror.what":
    "{mirror} makes the game and this page follow each other. You then select one piece at a time.",
  "manual.gear.mirror.sellHeading": "Selling with {mirror}",
  "manual.gear.mirror.sell":
    "Click Sell in the game to start. The game then ticks what is selected here and follows every change. With nothing selected here, the page takes the game's ticks.",
  "manual.gear.mirror.family":
    "The game sells artifacts and accessories on separate tabs. Select a piece of the other kind and the first kind is unselected. Changing the tab in the game does the same. So do “{artifacts}” and “{accessories}” here. The game then turns to that tab.",
  "manual.gear.mirror.kept":
    "Pieces the app would keep are not ticked. The tick buttons are dimmed meanwhile. A warning beside {mirror} then says how many are left out. Click it to pick the ones that may go. They stay ticked until you switch {mirror} off.",
  "manual.gear.mirror.away": "It goes on while you are on another page.",
  "manual.gear.mirror.end":
    "Selling or cancelling in the game goes back to one piece at a time. A red {mirror} means the game cannot be reached. Hover it to see why.",
  "manual.gear.tick.what":
    "Select pieces, then click {artifacts} or {accessories}. The game opens its sell screen with those pieces ticked. You click Sell in the game yourself.",
  "manual.gear.tick.untick": "{untick} takes every tick off again.",
  "manual.gear.up.open": "{open} shows a plan first. Nothing is spent until you click {start}.",
  "manual.gear.up.target":
    "Set {target} to any level up to {max}. A piece can ascend from level {ascend}.",
  "manual.gear.up.silver":
    "Every attempt costs silver, a failed one too. If a piece does not reach its level, everything stops. Your silver may have run out.",
  "manual.gear.up.strip":
    "The bar counts the pieces done and adds up the silver. With {sell} it counts one level at a time, and only the pieces still left for it. {show} scrolls to the piece being upgraded.",
  "manual.gear.up.held":
    "Pieces with a {neverUpgrade} tag are left out. {start} asks whether to take them along. If you say no, the others are upgraded. Worn gear is upgraded too.",
  "manual.gear.up.sell":
    "Pick {modeSell} under {mode} to sell in the same run. The button then reads {sell} too. The sellfile is asked at +0, +{first}, +{second}, +{third} and at the level. The pieces go up in the panel's order, all to one level before any goes past it. What it sells is sold at once, so its silver pays for the next levels. Without a sellfile {modeSell} is dimmed.",
  "manual.gear.up.sellCards":
    "The cards show what the run does to each piece. A piece the sellfile sells now is sold first, ahead of any level. A piece it has not judged yet stays as it is. {sell} asks once before it starts.",
  "manual.gear.up.sellKept":
    "The app never sells worn gear, Inbox gear or a piece with a {neverSell} tag or an in-game lock. A piece of a locked build is not sold either. With {guard} on in Settings, the saved gear of your teams counts too. Such a piece stays at its level. The run counts it as kept back at the end.",
  "manual.gear.up.stop":
    "{stop} waits until the current piece is done. With points to stop at, it waits only for the current step.",
  "manual.gear.up.stats":
    "{stats}, beside {open}, shows what the app's own upgrades cost and where the rolls landed. Its filter narrows both to a slot, rank, rarity or set.",
  "manual.gear.tab.find": "Use and tags",
  "manual.gear.used":
    "The clock on a card shows when the piece was last in a battle the app recorded or played. Green is within {recent} {recent|one:day|other:days} and amber is more than {old} {old|one:day|other:days} ago. Hover it for the champion who wore it and the place.",
  "manual.gear.usedFilter":
    "{used} in the filter finds pieces you have not used for a long time. Battles the app did not record or play do not count.",
  "manual.gear.tags":
    "Right-click a piece to put a tag on it or take one off. {by} then selects every piece with that tag. {neverSell} and {neverUpgrade} in Settings say which tags protect a piece.",
  "manual.arena.title": "How Arena stats works",
  "manual.arena.shot.team": "Team {n}",
  "manual.arena.shot.enemy": "Enemy {n}",
  "manual.arena.usesMid": "line above the battles",
  "manual.arena.chanceMid": "win chance",
  "manual.arena.weightMid": "how much it weighs now",
  "manual.arena.teamHeadMid": "team's name",
  "manual.arena.pick.heading": "What the page shows",
  "manual.arena.pick.from":
    "The page keeps the arena battles your steps play. It adds Classic and Tag Team battles you play by hand and attacks on your defence. Open it now and then while the game runs, because the game lists only the last ones. Live Arena and Siege battles you play by hand come from the battles the app recorded. Those recorded before December 2026 name no enemy.",
  "manual.arena.pick.views":
    "{live}, {siege} and {all} have fewer views. {summary}, {matchups}, {defence}, {avoided} and {chances} are only there for Classic and Tag Team.",
  "manual.arena.pick.period":
    "{period} sets how far back the views look. Only the list of avoided enemies ignores it.",
  "manual.arena.pick.season":
    "{season} reads the battles since the arena's season started. Classic and Tag Team start a new one each Monday with the game's weekly reset. A Live Arena season lasts four weeks, then two weeks pass without one. A Siege season is its 48-hour battle, every two weeks. Between two seasons it reads the last one. {all} has no season of its own.",
  "manual.arena.old.tests":
    "Before a Siege starts, you can test the defence of your clan. {count} decides whether these test battles teach the win chance. A single one is switched in its menu.",
  "manual.arena.pick.cut":
    "{cut} deletes one arena's old battles for good. The win chance then loses them too. The avoided list stays.",
  "manual.arena.season.form":
    "{chart} has two lines. The top one adds up your arena points. The bottom one is how often you won the last ten battles.",
  "manual.arena.season.expected":
    "{expected} is the record your damage would usually earn. A better real record means you win close battles.",
  "manual.arena.season.noFight":
    "{noFight} counts Live Arena battles that ended while you still picked champions. They count in your record, but not for a team or champion.",
  "manual.arena.season.gems": "{gems} counts gems paid for new enemy lists and for tokens.",
  "manual.arena.season.rounds": "In Tag Team each of the three rounds counts as one battle here.",
  "manual.arena.standings":
    "{pct} is the share of battles won. 1.000 means all of them and .500 means half.",
  "manual.arena.standings.damage":
    "{damage} is your damage minus theirs. With a plus, that team usually deals more than it takes.",
  "manual.arena.splits.what":
    "This card shows when you win more. Each group holds the same battles, sorted another way.",
  "manual.arena.splits.example":
    "{after} compares the battle after a win with the battle after a loss. {hour} counts from 00:00 UTC. The game's day starts then.",
  "manual.arena.splits.live": "Classic and Tag Team show only those two groups.",
  "manual.arena.champs.ours":
    "{side} switches between your champions and the enemy's. {per} switches between an average battle and all battles added up.",
  "manual.arena.champs.best":
    "{best}: the mark beside a figure says it is the best of its column. Only champions with three battles or more count.",
  "manual.arena.champs.theirs.heading": "The enemy's champions",
  "manual.arena.champs.answer":
    "{answer} is your champion who won most often against that enemy champion. It needs three battles against them.",
  "manual.arena.champs.weWon": "{record} is your own wins and losses against them.",
  "manual.arena.champs.ban.heading": "Ban one in Live Arena",
  "manual.arena.champs.ban":
    "Right-click the portrait of an enemy champion for {ban}. They join the end of that team's ban order.",
  "manual.arena.champs.banTeams": "With several Live Arena teams, the menu lists one row for each.",
  "manual.arena.duos.what":
    "The grid crosses your eight most played champions. Each number is the share of battles you won with both in the team.",
  "manual.arena.duos.colour":
    "The color compares it with your usual share. Blue is better and orange is worse. A stronger color is further from the usual.",
  "manual.arena.duos.days": "{days} uses the same colors for one day each.",
  "manual.arena.met.heading": "Teams and enemies",
  "manual.arena.met.teams":
    "{teams} lists the champions who fought together. In Live Arena that is the four left after the bans.",
  "manual.arena.met.again":
    "{again} lists every enemy you fought more than once. Their portraits are the champions they used most.",
  "manual.arena.battles.list":
    "{result} shows only the battles you won or lost. The {uses} says how many of them the win chance uses.",
  "manual.arena.battles.find":
    "{findIn} picks where the search box looks. {theirs} looks at the enemy and their champions. {ours} looks at your teams and your champions. For example, search for a champion and pick {theirs} to see the teams enemies built with them. With both on or both off it looks at both teams.",
  "manual.arena.battles.findTag":
    "In Tag Team the round with the match comes first in the row, for both teams.",
  "manual.arena.battles.out": "{out} marks a battle the win chance does not use.",
  "manual.arena.battles.tries":
    "A battle's hover counts the tries at one defence. That is the same enemy and team at the exact same power, in one season or Siege. A win starts the count again. Live Arena counts none.",
  "manual.arena.detail.head":
    "The {chance} is what the app expected before the battle. A battle you played by hand has none. Point at the glyph beside it to see why the app picked the battle.",
  "manual.arena.detail.gear":
    "{gear}, SPD, RES and ACC are what each champion had at the start. Click a champion for their skills.",
  "manual.arena.detail.clan":
    "The enemy's clan tag stands beside their name. A Live Arena enemy's clan name follows it when there is room. A battle you played by hand takes the tag from the enemy list. Without one it takes it from an earlier battle with that enemy.",
  "manual.arena.detail.idle":
    "Each team shows every champion who fought, also one who never took a turn.",
  "manual.arena.detail.quick": "A Quick battle keeps only damage, damage taken and healing.",
  "manual.arena.totals.gems":
    "{gems} counts new enemy lists and token refills. The app keeps about a month of it.",
  "manual.arena.totals.avoided":
    "{avoided} counts everyone on the avoided list. Some of them may be ready for another try.",
  "manual.arena.comps.best":
    "Under it is your team with the highest win rate against them. One win in one battle beats nine wins in ten, so read the count too.",
  "manual.arena.strong.number":
    "A higher number means a stronger enemy. The app lowers it for champions you met only a few times.",
  "manual.arena.build.swap":
    "It can also swap one champion for another you own with a similar build. A swap shows only if it beats the group it came from.",
  "manual.arena.build.hover": "Point at a portrait for the gear that champion won in.",
  "manual.arena.match.cell":
    "Each row is an enemy champion and each column is one of your teams. A cell says how often that team won when the champion was there.",
  "manual.arena.match.colour":
    "The color compares it with that team's usual win rate. Blue is better than usual and orange is worse.",
  "manual.arena.match.few": "A cell without color has fewer than five battles.",
  "manual.arena.match.build":
    "{build} is the coat hanger. It adds a row for each build that champion wore, so you see which gear makes them hard for you.",
  "manual.arena.match.side": "Click a {team} to list the champions that team finds hardest.",
  "manual.arena.defence.what":
    "This list shows who attacked you and whether your defence held. The win chance learns from these battles too.",
  "manual.arena.defence.read":
    "The app reads them from the game. The game lists only the last ones, so open this page now and then while it runs.",
  "manual.arena.defence.team": "Your side is the defence you had when the app read the battle.",
  "manual.arena.avoid.step": "A step skips them only while {avoid} is on in that step.",
  "manual.arena.avoid.now":
    "The app sees a changed team only while that enemy is on the arena's list.",
  "manual.arena.avoid.clear": "{clear} takes everyone off and asks first.",
  "manual.arena.avoid.hand.heading": "Change the list yourself",
  "manual.arena.avoid.handLive":
    "Live Arena has no list to skip enemies on, so its battles do not offer this.",
  "manual.arena.chance.gear":
    "It also compares your gear with the enemy's. Classic compares team power too.",
  "manual.arena.chance.unknown":
    "In Classic, the app assumes the SPD, RES and ACC the enemy's champions usually have. It does not use what this enemy wore against you.",
  "manual.arena.chance.again":
    "It remembers when the same two teams met before. Once their power moved by the share {regear} in the Settings sets, it forgets that meeting.",
  "manual.arena.out.live": "A Live Arena battle offers only the first.",
  "manual.arena.out.back":
    "Everything stays listed. The same menu puts it back. A champion left out keeps that button lit in their row: click it to count them again.",
  "manual.arena.tab.chance": "Win chance",
  "manual.arena.chance.from":
    "The win chance learns from your battles in all three arenas together. Attacks on your defence count too.",
  "manual.arena.chance.what":
    "It learns how strong each champion is on either side. Pairs of champions and whole teams count once you met them often.",
  "manual.arena.chance.see": "A battle's details say {weight}. A new battle weighs 100%.",
  "manual.arena.old.heading": "Old battles",
  "manual.arena.old.fade":
    "{fade} in Settings sets after how many days a battle weighs half. With 21 days, a battle from 42 days ago weighs a quarter.",
  "manual.arena.old.from": "Battles older than {from} stop counting. This page still lists them.",
  "manual.arena.old.meta":
    "{meta} is the day the meta last changed, for example with a game update. Battles before it count only the share {share} sets, {pct}% at first. At 0% they stop counting. It starts at 2026-12-09, the day a game update changed the meta. Only you move it.",
  "manual.arena.old.metaWhat":
    "Nothing starts over. Wins you remember, enemy gear and Live Arena bans count the same way.",
  "manual.arena.out.heading": "Leaving something out",
  "manual.arena.out.battle":
    "Right-click a battle for {battle}. {enemy} does it for every battle with that enemy in all three arenas.",
  "manual.arena.out.champ":
    "On {matchups}, point at an enemy champion and click {out} at the end of their name. A right-click on them offers it too. It helps when the game changed that champion. Their battles still count for everyone else.",
  "manual.arena.avoid.lost":
    "An enemy you lost to in an arena step comes onto this list. A win in a step takes them off again.",
  "manual.arena.avoid.again":
    "That happens when their team changed. It also happens when their power moved by the share {regear} in the Settings sets. A loss old enough counts too. The line above the enemies says how much and how old.",
  "manual.arena.avoid.status":
    "{avoided} means the step skips them now. {again} means it would play them again.",
  "manual.arena.avoid.hand":
    "Right-click an enemy here or on {battles}. {avoid} puts them on the list and {again} takes them off.",
  "manual.arena.totals":
    "{chance} compares what the app expected with what happened. For example, an average win chance of 62% should win about 62 of 100 battles.",
  "manual.arena.chart":
    "{chart} follows your three most played teams. With the period at {all} it shows the last 12 weeks.",
  "manual.arena.lists.heading": "Enemy teams and your teams",
  "manual.arena.comps":
    "{comps} lists the enemy teams you met most. The percentage is how often you won against them.",
  "manual.arena.teams":
    "{teams} shows how often each team won. A team with few battles reads not sure yet. A team is the champions who fought. Its place in the game's team list does not count. Another copy of a champion makes another team.",
  "manual.arena.strong.what":
    "These enemy champions beat you more often than enemies usually do. Only those you met at least five times are listed.",
  "manual.arena.strong.read":
    "{one} lists single champions. The other tabs list two to four champions who stood together.",
  "manual.arena.build.which":
    "This list ranks groups of four of your champions by win chance. It holds groups that fought together at least three times.",
  "manual.arena.build.pct":
    "The percentage comes from your attacks in all three arenas. It knows neither the enemy nor your gear now.",
  "manual.arena.build.marks": "{saved} marks a team that played in the period you picked.",
  "manual.relics.title": "How the Relics page works",
  "manual.relics.card":
    "A card is one relic: its rank, level, stats, gemstones and the champion wearing it. Click it to grow it in its panel.",
  "manual.relics.verdict":
    "{mark} is the mark at the bottom right of a card. It shows what your rules say: {keep}, {food} or {sell}.",
  "manual.relics.marksMenu": "{keep} and {food} are also in the menu when you right-click a card.",
  "manual.relics.follow":
    "This setting says what a click on a relic also does in the game. {off} does nothing there. {show} shows the relic in the game's relic storage.",
  "manual.relics.followFilter":
    "To show an equipped relic, the app turns on the game's filter for them. During a battle or a Live Arena match, a click does nothing in the game.",
  "manual.relics.sellNot": "An equipped relic cannot be ticked. A relic your rules keep can.",
  "manual.relics.untick": "Going back to {off} or {show} clears every tick in the game.",
  "manual.relics.tabGrow": "Grow a relic",
  "manual.relics.goalHead": "The goal",
  "manual.relics.growOwn":
    "Pick the rank it already has to level it only. For a higher rank, the run levels it and ranks it up as often as needed.",
  "manual.relics.payHead": "What a rank up uses",
  "manual.relics.rankUp":
    "A rank up uses up other relics or Basalt, all of the relic's own rank. It takes as many as that rank. So rank 3 to rank 4 takes three.",
  "manual.relics.mayUse":
    "{may} sets what a run can use up. {food} are the relics your rules mark as food or {sell}. {spare} are the ones no rule decides, at level 0 and without gemstones.",
  "manual.relics.mayUseStart": "At first, {spare} are off. So is Basalt of rank 4 and rank 5.",
  "manual.relics.never":
    "A run never uses up a {keep} relic, an equipped one, one with gemstones or one with its own plan.",
  "manual.relics.runHead": "The run",
  "manual.relics.run":
    "The steps show in order, each with what it costs. {go} asks once, then runs them all.",
  "manual.relics.search":
    "Use the search box next to {filter} to find relics by name. {clear} leaves the text in the box.",
  "manual.relics.gemWorn":
    "{worn} in the {filter} splits gemstones by whether a champion wears their relic.",
  "manual.relics.reset":
    "{reset} puts the relic rules back to the ones you start with. It asks first. Those rules mark no relic by hand, so your marks are deleted. The question says how many.",
  "manual.relics.gemReset":
    "{reset} puts the gemstone rules back to the ones you start with. It asks first.",
  "manual.relics.keepAsFood":
    "A relic marked {food} that grows ranks higher than the others, so your rules would keep it. {keep} marks it {food} by hand again after the run. It shows only for a {food} relic. It starts ticked.",
  "manual.relics.made":
    "When food of a rank is missing, the run makes it first. It levels and ranks up lower relics.",
  "manual.relics.lack":
    "If you hold too little for the goal, the run goes as far as it can. The panel lists what is still missing. Hover an entry to see how to make it from the rank below.",
  "manual.relics.stop":
    "While it runs, the button is {stop}. The step in progress still finishes. Picking another relic or opening another tab stops it the same way.",
  "manual.relics.plan":
    "{plan} saves the relic and its goal rank in the {ledger}. The level is not saved.",
  "manual.relics.gems":
    "Your gemstones are in the game's groups too, with one header for each kind. Each tile is one gemstone. A small relic on a tile is the relic that holds it.",
  "manual.relics.gemNot":
    "A gemstone in a relic cannot be ticked for sale. One your rules mark {keep} cannot either.",
  "manual.relics.gemSellHead": "Tick gemstones for sale",
  "manual.relics.tickSell": "Tick the ones your rules sell",
  "manual.relics.gemUntick":
    "{untick} clears the ticks. Nothing is sold until you click Sell in the game.",
  "manual.relics.ruleCounts":
    "{which} opens the filter that says which relics a rule is about. {all} takes every one of them. {best} takes the best few of each kind of relic. {rest} takes the others.",
  "manual.relics.ruleBest":
    "The best relics are those with the highest rank. At the same rank, the higher level is better.",
  "manual.relics.ruleOrder":
    "Rules run from the top. The first rule that takes a relic decides it. What it does not take goes on to the next rule.",
  "manual.relics.ruleExample":
    "Example: keep the best 2 of each Rare relic, then use all Rare relics as food. Your best 2 of each stay. The rest become food.",
  "manual.relics.hand":
    "{hand} stands for every relic you marked on the “{relics}” tab. It starts at the top, so your marks win. Drag it down to let other rules come first. If you delete it, your marks go too. The app asks first.",
  "manual.relics.ruleEdit":
    "Drag a rule by its left edge to move it. Drop it on the bin to delete it. {add} puts a new one at the end.",
  "manual.relics.gemRule":
    "{gems} work the same way, with {keep} and {sell} only. The best of each gemstone are the ones you have had the longest. A gemstone counts as worn only when a champion wears the relic it sits in.",
  "manual.relics.gemDefaults":
    "At first your list keeps every Mythical gemstone. It also keeps the best 12 of each Legendary, Epic and Rare. It keeps every gemstone that sits in a relic. It sells the rest.",
  "manual.relics.getsTo":
    "{gets} is the rank a plan reaches with what you hold. Hover one that stops short to see what is missing.",
  "manual.relics.perRank":
    "{need} is what all plans use up of that rank. {left} is your Basalt and food of that rank, less what the plans need. A red number means you hold too little.",
  "manual.relics.perRankAll":
    "The table counts all your Basalt and every {food} relic, even what “{may}” leaves out. It does not count {sell} relics.",
  "manual.relics.every":
    "{go} asks once, then runs every plan, the top one first. Each gets as far as what you hold allows.",
  "manual.relics.everyPays":
    "It always pays with “{mix}”: a relic of that rank first, then Basalt. It uses only what “{may}” allows.",
  "manual.relics.list":
    "Your relics come from the game, in the game's own groups. Each kind of relic has its own header with what it does. Click a header to collapse it.",
  "manual.relics.grow":
    "Click a relic to open its panel. {to} and {level} say how far it should grow. The stats it will have then show below.",
  "manual.relics.ways":
    "{pay} sets what goes first: {food}, {mix} or {basalt}. When one runs out, the others pay the rest. The line below says which one the app suggests and why.",
  "manual.relics.pick":
    "{change} picks the food of a rank up by hand, even a {keep} relic. A relic you pick can hold gemstones. They are lost with it. The app says so before the run starts.",
  "manual.relics.sell":
    "{tick} ticks the relic for sale in the game. A second click unticks it. {ticked} shows at the top right of its card. Nothing is sold until you click Sell in the game.",
  "manual.relics.gemTick":
    "A click on a gemstone follows {follow}. It is the same setting as on the “{relics}” tab.",
  "manual.relics.gemRules":
    "{tick} ticks every loose gemstone a {sell} rule takes, all at once. Without such a rule the button does nothing. Relics have no such button.",
  "manual.relics.rules":
    "A rule says what your relics are for. No run uses up a {keep} relic on its own. {food} ones are what rank ups use first. {sell} ones are for you to sell in the game.",
  "manual.relics.rulesWorn":
    "A relic a champion wears is never food and never sold. The number at the right of a rule is how many relics it takes.",
  "manual.relics.countWorn":
    "The number of a {keep} rule counts only relics nobody wears. A worn relic the rule matches is kept as well, on top of the number. So “the best 12” means 12 more, besides the ones worn. Tick {worn} to let worn ones use up the number too.",
  "manual.relics.marks":
    "Click the mark to decide by hand. It steps from {keep} to {food}, then back to your rules. It skips what your rules say anyway. A small hand on the mark shows that you set it.",
  "manual.relics.defaults":
    "At first your list keeps every Mythical and Legendary relic. It also keeps the best 12 of each Epic and the best 6 of each Rare. Every other relic is food.",
  "manual.relics.ledger":
    "A plan higher up takes the food first. {up} and {down} change the order. {bin} takes a plan off the list. The relic stays.",
  "manual.champions.title": "How the Champions page works",
  "manual.champions.tab.list": "The list",
  "manual.champions.tab.menu": "Right-click menu",
  "manual.champions.tab.marks": "Lock and food",
  "manual.champions.selectHeading": "Select several champions",
  "manual.champions.select":
    "Click a champion to select them. Ctrl-click adds one more. Shift-click adds everyone in between.",
  "manual.champions.card":
    "In a narrow window, a click opens the champion's card over the page. Where there is room, their 3D model stands beside or under the card. Ctrl-click and Shift-click still select.",
  "manual.champions.by":
    "{by} selects every champion of a team or with a tag. If you tick two teams, both are selected. Teams stand under their groups, the same way the Teams page shows them. The filter at the top finds a team by its name, its group or one of its champions. Ctrl-click a team and every team of its group gets its tick. The same goes for tags.",
  "manual.champions.only":
    "{only} hides everyone else. A champion you deselect stays for a moment, so you can select them again.",
  "manual.champions.viewsHeading": "Three views",
  "manual.champions.views":
    "{portraits} helps you find a champion by their picture. {table} has a column per stat. Click a column to sort by it. {cards} shows each champion with gear and stats.",
  "manual.champions.alt":
    "A Mythical champion has two forms, each with its own stats. {alt} shows all of them in their second form.",
  "manual.champions.tab.find": "Filter",
  "manual.champions.findHeading": "Find champions",
  "manual.champions.masteries":
    "{filter} finds champions by their masteries. Under {masteries}, the row {learned} has three buttons. {full} shows champions with every mastery they can learn. {partial} shows those with only some and {none} those without any. In the table, a half circle in the {column} column also means only some.",
  "manual.champions.effects":
    "Under {effects} you find champions by what their skills do. If you pick two effects, you see only champions who have both.",
  "manual.champions.used":
    "{used} is when a champion was last in a battle the app recorded or played. Green is within {recent} {recent|one:day|other:days} and amber is more than {old} {old|one:day|other:days} ago. Other battles do not count.",
  "manual.champions.copies":
    "{copies} splits the list into champions you have one copy of and those with two or more. So you find the copies you could use as food.",
  "manual.champions.copyNumbers":
    "Copies of one champion have a number: Kael I, Kael II. A portrait without a name shows it in its corner. The number stays with the copy when you level it. Right-click a champion and open {number} to swap two. {setting} in Settings turns the numbers off.",
  "manual.champions.foodFilter":
    "{food} shows who a farm run could use up now. It follows the food settings on the {farm} page and your food marks. Connect the game first. Without it, champions kept for a fusion or as faction guardians can show as food.",
  "manual.champions.guardian":
    "{guardian} shows champions placed in a faction guardian slot the game has not finished. It is there only with the game connected.",
  "manual.champions.saved":
    "Right-click {filter} for your saved filters. {saveAs} saves all filters that are on under one name. {pin} adds a button for it beside {filter}. Click a saved filter again to turn it off.",
  "manual.champions.savedWhere":
    "Filters you save here are also on the Teams and Index pages. The Gear and Relics pages keep theirs apart. Each account has a separate list.",
  "manual.champions.optimizeHeading": "To the Optimizer",
  "manual.champions.menu":
    "When you right-click a selected champion, the menu is for the whole selection. When you right-click another champion, it is for them alone.",
  "manual.champions.one":
    "To find gear for one champion, double-click them. The Optimizer opens with that champion.",
  "manual.champions.several":
    "{these} opens the Optimizer with everyone you selected. They are a team without a name there.",
  "manual.champions.queue":
    "{queue} puts each selected champion into the Optimizer's queue. You stay on this page. They go into the {solo} group. Each one can use all your gear there.",
  "manual.champions.clear":
    "{clear} sets a champion's Optimizer settings back to the defaults. The settings they have in a team stay.",
  "manual.champions.gearHeading": "Teams, gear and tags",
  "manual.champions.team":
    "{team} adds the selection to a team. The gear they wear now becomes their saved gear. It also replaces the saved gear of a champion already in that team.",
  "manual.champions.fill":
    "{fill} makes room in your artifact storage. It puts your weakest unequipped pieces on champions with empty slots. Pieces the Optimizer tagged for its best builds come last. You see the pieces and confirm first. The game must be connected.",
  "manual.champions.tags":
    "You make tags yourself, for example one for your arena champions. Click a tag under {tags} in the menu to put it on the selection or take it off. {edit} there makes new ones. The filter and {by} then find the champions by tag.",
  "manual.champions.lookHeading": "Look at a champion",
  "manual.champions.look":
    "{masteries} and {skills} open for the champion you right-clicked, even when several are selected. The camera at the top copies a picture.",
  "manual.champions.elsewhere":
    "The other pages show your champions too. Hover a portrait there for the champion's gear and stats. Right-click it for a shorter version of this menu. {show} brings you back here.",
  "manual.champions.lock":
    "{lock} sets the game's own padlock. The game keeps the champion safe. So does a farm run until you untick {lockTick}. With several selected, it locks them all. If all of them are locked already, it is {unlock}. The game must be connected with this account.",
  "manual.champions.mark":
    "A farm run can use up champions as food for others. {mark} decides for a single champion.",
  "manual.champions.food":
    "{food} allows it, even for a champion the Farm page's food settings would keep. Some champions are still safe. Those are champions with a relic, your farm's team and champions with a leveling goal.",
  "manual.champions.foodNever":
    "The food settings {team}, {guardian} and {gear} count for a marked champion too. While one is ticked, it keeps the champions it is about.",
  "manual.champions.keep": "{keep} never allows it. {rules} takes the mark off again.",
  "manual.index.title": "How the Index page works",
  "manual.index.filterHeading": "Filter",
  "manual.index.have":
    "{roster} shows the champions you have or the ones you miss. {copies} shows those with one copy or with two or more.",
  "manual.index.soulLine":
    "On the left of a line is every soul, with its grade in red stars. On the right are your copies of the champion. So you see who you can awaken.",
  "manual.index.soulGameHeading": "Use them in the game",
  "manual.index.soulMid": "a soul",
  "manual.index.copyMid": "a copy",
  "manual.index.soulTick":
    "Click {soul} to tick it in the game's Soul Collection. Click it again to untick it. A ticked soul has the same frame as a selected champion. The game must be connected. Nothing is sold.",
  "manual.index.soulKept":
    "Souls you ticked before stay ticked. A tick you make in the game shows here too.",
  "manual.index.soulAwaken":
    "Click {copy} to pick it on the Awaken tab of the game's Altar of Souls. You awaken it in the game yourself.",
  "manual.index.soulFiltersHeading": "Filter by soul",
  "manual.index.soulExample":
    "For example, pick grade 5 and 6 and no copy awakened under {awakened}. The list then shows your best souls still to use.",
  "manual.index.list":
    "Every champion an account can own, also the ones you do not have. Each one is at level 60 with 6 stars, fully ascended and without gear. So their stats compare fairly.",
  "manual.index.filter":
    "The filter has what a champion is, for example affinity, faction, aura and what the skills do. Level, gear and tags are only on the Champions page.",
  "manual.index.skills":
    "Double-click a champion to read their aura and skills. The right-click menu has {skills} too.",
  "manual.index.modelHeading": "See the whole champion",
  "manual.index.model":
    "Pick {model} in the right-click menu to see the whole champion. They stand where the game shows them. The window with their skills has {model} too. In a wide window, the champion you select stands beside the list.",
  "manual.index.modelLook":
    "Drag to turn the champion and scroll to zoom. Drag with Shift held to move them. {reset} puts everything back.",
  "manual.index.modelForm":
    "A Mythical champion with two forms has a {form} switch. {background} and {motion} switch the place and the movement off.",
  "manual.index.modelMix":
    "{mix} puts the champion in another place and plays one of their moves from battle. Click it again for the next one. {reset} brings back their own place.",
  "manual.index.modelFiles":
    "The model comes from the game's files on this PC. The game downloads some champions only when you look at them there. Until then you see the portrait.",
  "manual.index.soulFilters":
    "While the souls are shown, the filter has three more rows. {grade} is the grade of the soul. {awakened} is how many of your copies are awakened. {extra} finds the champions with a soul you can do without.",
  "manual.index.soulExtra":
    "A line with a soul that is probably extra shows the sell icon between its souls and its copies. Its hover says why. Each copy in a recorded battle lately keeps the best soul that lifts it. A soul left over is extra when a copy wears as much or a better soul is kept. Set how many days that is under {stats} in the Settings.",
  "manual.index.souls":
    "{souls} shows one line per champion you hold souls for. The button appears once a sync has found a soul. While it is on, the view buttons are dimmed.",
  "manual.index.soulSelect":
    "{all}, {invert} and {clear} tick and untick the souls of all lines shown, also in the game.",
  "manual.places.title": "How the Places page works",
  "manual.places.tab.find": "Find a place",
  "manual.places.tab.fight": "Stage and champions",
  "manual.places.tab.more": "Bosses and Grim Forest",
  "manual.places.search":
    "{search} finds a place by its name or by a champion who fights there. When you search for a champion and click a place, it opens where they first stand.",
  "manual.places.gameHeading": "Together with the game",
  "manual.places.goDead":
    "{go} is dimmed while the game is not connected or a team plays. A few places cannot be opened by the app yet.",
  "manual.places.stats":
    "The table shows each champion's skills and the stats they have on this stage. The stage's own bonus and the leader's aura are in them.",
  "manual.places.needHeading": "What you need against them",
  "manual.places.needAccMid": "number under RES",
  "manual.places.needResMid": "number under ACC",
  "manual.places.needAcc":
    "The {acc} is the ACC your champion needs to land debuffs on this enemy.",
  "manual.places.needRes":
    "The {res} is the RES your champion needs to resist this enemy's debuffs.",
  "manual.places.needSet":
    "With that number it works most of the time. You set how often in the Settings, under {land} and {resist}.",
  "manual.places.starHeading": "Save an enemy",
  "manual.places.starStage":
    "{stage} is in the row {highest}. It saves the highest stats of the whole stage as one enemy.",
  "manual.places.affinity":
    "Some places have one thing more to pick. The Demon Lord and the Iron Twins Fortress have an {affinity}, with another boss for each.",
  "manual.places.rotation":
    "Hydra and Chimera have a {rotation}. Each has other champions, so pick the one the game has now.",
  "manual.places.node":
    "Grim Forest has no stage numbers. Pick the kind of {node}, for example a side boss. {which} then goes through all of that kind.",
  "manual.places.find":
    "The list on the left holds the game's areas. Click an area to see its places. Siege is not in it, because you fight other players' teams there.",
  "manual.places.inGame":
    "When a stage's team selection is open in the game, {inGame} opens that stage in the app.",
  "manual.places.go":
    "{go} is the other way round. It opens the team selection of the stage you look at in the game. It starts no battle. Every place picker in the app has both buttons.",
  "manual.places.show":
    "Pick the {difficulty} and the {stage}. The {round} tabs show who fights when, so you see where the boss is.",
  "manual.places.highest":
    "{highest} is no champion. It has the highest value of each stat over all rounds. A stage with a single champion does not have it.",
  "manual.places.star":
    "{star} saves a champion as an enemy. The Optimizer can then score your champion against it.",

  "plan.line.title": "IF line",
  "plan.line.titleIn": "IN … IF line",
  "plan.line.delete": "Delete line",
  "plan.line.drag": "Drag line",
  "plan.line.switchOff": "Turn this line off",
  "plan.line.switchOn": "Turn this line on",
  "plan.line.moveOnto": "Move onto its skill priority",
  "plan.line.moveOntoDetail": "The “{if}” goes.\nIts one skill priority keeps the condition.",
  "plan.line.moveOntoOff": "Only an “{if}” with one skill priority and no “{else}”.",
  "plan.line.wrap": "Wrap in IF",
  "plan.line.wrapLineDetail": "This line becomes an “{if}” around its skill priority.",
  "plan.line.wrapOff": "Only a skill priority with at most one “{if}” line.",

  // The target chip.
  "plan.target.aria": "Target",
  "plan.target.championAria": "Target champion",
  "plan.target.gameDefault": "the game picks",
  "plan.target.killable": "an enemy this skill can kill",
  "plan.target.killableDetail": "by the damage estimate",
  "plan.target.killableInPvp":
    "The damage estimate needs the enemy's stats. The game does not show them in PvP, so this finds nobody there.",
  "plan.target.enemyOption": "enemy",
  "plan.target.allyOption": "ally",
  "plan.target.sideDetail": "picked by any stat or in your order",
  "plan.target.enemyWhereOption": "an enemy who…",
  "plan.target.enemyWhereDetail": "for example no Hex and no shield",
  "plan.target.allyWhereOption": "an ally who…",
  "plan.target.allyWhereDetail": "for example one under Poison, to cleanse",
  "plan.target.namedChampion": "a named champion…",
  "plan.target.namedAlly": "an ally, by name…",
  "plan.target.self": "self",
  "plan.target.firstFallen": "first dead ally",
  "plan.target.firstFallenDetail": "whoever went down first",
  "plan.target.strongestFallen": "strongest dead ally",
  "plan.target.strongestFallenDetail": "by max HP",
  "plan.target.namedFallen": "a named dead ally…",
  "plan.target.allyInOrder": "named ally, in this order",
  "plan.target.enemyInOrder": "named enemy, in this order",
  "plan.target.fallenInOrder": "dead ally, in this order",
  "plan.target.groupAny": "Any",
  "plan.target.groupEnemies": "Enemies",
  "plan.target.groupAllies": "Allies",
  "plan.target.groupFallen": "Dead allies",
  "plan.target.whyAlly": "Targets allies.",
  "plan.target.whyDeadAlly": "Targets dead allies.",
  "plan.target.whyAnyAlly": "Targets allies, living or dead.",
  "plan.target.whyExcludesSelf": "Can't target its own caster.",
  "plan.target.whySelfcast": "Self-cast only.",
  "plan.target.whyEnemy": "Targets enemies.",
  "plan.target.illegal": "Not an allowed target",
  "plan.target.illegalWhy": "{why}",
  "plan.target.gameOwn": "The game's own target",
  "plan.target.noTarget": "No target this turn",
  "plan.target.labelWhy": "{target} · {why}",
  "plan.target.dropHere": "Drop a champion here.",

  // The drag ghost.
  "plan.drag.copy": "+ copy",
  "plan.drag.delete": "Delete",
  "plan.drag.becomesTarget": "Becomes the target",
  "plan.drag.becomesTargetIf": "Becomes the target's IF",

  // ── The battle-rules board (src/rulesBoard.tsx) ──────────────────────────
  // Two fixed lanes: DURING the battle a satisfied rule gives up; ON THE
  // RESULT SCREEN it answers: retry, accept, or stop without accepting. The
  // second is named by WHERE it is read, so the give-up line can point at it.
  "rules.lane.duringTitle": "Give up early",
  "rules.lane.duringHint":
    "The app checks after every turn.\nThe first goal rule that is true acts.",
  "rules.lane.atEndTitle": "On the result screen",
  "rules.lane.atEndHint":
    "Every battle ends here, a give-up too.\nThe first goal rule that is true acts.",
  // What the result-screen lane does with a battle none of its rules matched —
  // said on the card, because it decides as much as any rule on it.
  "rules.lane.otherwise": "Otherwise",
  "rules.lane.otherwiseAria": "Answer when no goal rule matched",
  "rules.lane.otherwiseHint": "No goal rule matched",
  "rules.lane.otherwiseWon": "No goal rule → accept when won",
  "rules.lane.otherwiseWonHint": "Add a goal rule to say what you want instead.",
  "rules.lane.addDuring": "Add a goal rule during the battle",
  "rules.lane.addAtEnd": "Add a goal rule for the result screen",
  "rules.lane.addRule": "+ goal rule",

  // The preview strip.
  "rules.copy.chip": "Copy the goal from team…",
  "rules.copy.chipAria": "Copy the goal from team",
  "rules.copy.confirmTitle": "Replace this team's goal?",
  "rules.copy.tip": "Replaces this goal with that team's.",
  "rules.clear.label": "Clear the battle goal",
  "rules.clear.empty": "The battle goal has no rules to clear.",
  "rules.clear.confirmTitle": "Clear the battle goal?",
  "rules.clear.confirmDetail":
    "Every rule of this team's battle goal goes, in both lanes. “{otherwise}” and the retries stay.",

  // The verdict line. The rule's own condition text comes from the model.
  "rules.verdict.givenUpRule": "Given up on this turn · result screen: {action} — {cond}",
  "rules.verdict.givenUpOtherwise":
    "Given up on this turn · result screen: {action} — no goal rule matched",
  "rules.verdict.atEnd": "If the battle ended on this turn: {action} — {cond}",

  // The rules card and its retry budget.
  "rules.drop.notDuring": "{metric} cannot be checked during the battle.",
  "rules.drop.notAtEnd": "{metric} cannot be checked at the end.",
  "rules.card.title": "Battle goal",
  "rules.retry.lead": "Retry at most",
  "rules.retry.aria": "Retries",
  "rules.retry.afterMid": "times · then",
  "rules.retry.thenAria": "After the last retry",
  "rules.retry.acceptMid": "accept",
  "rules.retry.stopQueueMid": "stop, don't accept",
  "rules.retry.noteStart": "Every try costs the place's price.",
  "rules.retry.noteWin": "Only a win costs, so a retry after a loss is free.",
  "rules.retry.noteWinSpent": "A loss keeps the key, but every try costs its energy.",
  "rules.retry.noteAccept": "Accept spends the key, but retry and stop keep it.",
  "prePlay.label": "Pre-play",
  "prePlay.about":
    "The app plays the battle ahead to its end before it starts.\nA battle that would miss the goal restarts.",
  "prePlay.aimMost":
    "The app looks for the most damage at every turn it may change.\nThen it plays the best skill casts it found.",
  // PRE-PLAY, A SETTING OF EVERY START: one
  // three-way control beside the battle mode, dead with its reason where it
  // cannot apply. The search numbers live on the battle plan's own tab.
  "prePlay.off": "Off",
  "prePlay.on": "On",
  "prePlay.search": "Find better skill casts",
  "prePlay.searchFromHelp": "The app uses the settings on the team's “{tab}” tab.",
  "prePlay.deadQuickReason": "The game shows the result at once. There is no battle to pre-play.",
  "prePlay.deadByHandReason": "You play this battle yourself.",
  "prePlay.deadBackgroundReason": "The game plays this battle in the background.",
  "prePlay.deadTagTeamReason": "Tag Team Arena plays three battles on one screen.",
  "prePlay.deadLiveReason": "Live Arena gives each turn a clock. A pre-play does not fit in it.",
  "prePlay.deadPvpReason": "The app plays no battle against another player ahead.",
  "prePlay.searchBestReason": "“{best}” already looks for the best skill cast every turn.",
  "prePlay.searchAutoReason": "With “{auto}” the game picks every skill cast.",
  "prePlay.searchNoPlanReason": "The team has no battle plan to look in.",
  "prePlay.deadNoTeamReason": "No team is set for this row yet.",
  "prePlay.deadRowOffReason": "Tick this row first. Only ticked rows play.",
  "prePlay.deadGameOnlyReason": "The app only plays a team of yours ahead.",
  "prePlay.searchZeroReason": "Set the turns on the team's “{tab}” tab.",
  "prePlay.chipOn": "Pre-play",
  "prePlay.chipSearch": "Pre-play + better casts",
  "prePlay.chipOff": "Pre-play: Off",
  "prePlay.chipDead": "Pre-play: —",
  "prePlay.farmTip":
    "At a dungeon every restart costs the energy again.\nPre-play saves time there. It saves no energy.",
  "plan.search.tab": "Better skill casts",
  "plan.search.title": "Better skill casts",
  "plan.search.note":
    "Pre-play with “{search}” uses these settings. They belong to this battle plan.",
  "aheadSearch.label": "Find better skill casts",
  "aheadSearch.notBefore": "Not before turn",
  "aheadSearch.notBeforeHint":
    "A battle that would miss the goal before this turn restarts at once. The app does not look for better skill casts there.\n0 looks at every miss.",
  "aheadSearch.firstMet": "Stop once the goal is met",
  "aheadSearch.firstMetHint":
    "The first changed skill cast that meets the goal starts the battle.\nThat can save a minute or more, but a cast tried later may deal more damage.\nLeave it off where every bit of damage counts.",
  "aheadSearch.switch": "Look for better skill casts",
  "aheadSearch.howFar": "How far back",
  "aheadSearch.howFarUnit": "of your turns before the miss",
  "aheadSearch.howFarHint":
    "The app changes only your turns in this range. More turns find more but take longer.",
  "aheadSearch.advanced": "More settings",
  "aheadSearch.from": "From",
  "aheadSearch.fromHint":
    "The nearest of your turns back the app tries. 1 tries every turn up to the farthest.",
  "aheadSearch.skillsHint":
    "The app tries only the skills that are lit, each on every target it can take.\nA champion with every skill dimmed plays by the battle plan alone.",
  "aheadSearch.skillOnHint": "The app may try this skill. Click to leave it to the battle plan.",
  "aheadSearch.skillOffHint":
    "The app leaves this skill to the battle plan. Click to let it try the skill.",
  "battleRun.searchSkippedRule":
    "{said} This goal rule asks for no search. The app restarts without looking for better skill casts.",
  "rules.row.noSearch": "No search for this rule",
  "rules.row.noSearchDetail":
    "A battle that misses the goal through this rule restarts at once. The app does not look for better skill casts.",
  "rules.row.search": "Search for this rule",
  "rules.row.searchDetail": "The app looks for better skill casts again before it restarts.",
  "rules.row.noSearchDead": "This goal rule neither gives up nor retries.",
  "rules.row.noSearchMark": "No search",
  "battleRun.searchSkippedEarly":
    "{said} The goal is missed on turn {turn}. That is before turn {notBefore}, so the app does not look for better skill casts.",
  // A team row's battle mode and pre-play while the team is not ticked:
  // it does not play, so there is nothing to set.
  "arenaLeg.wayUnticked": "Tick the team first. Only ticked teams play.",
  "aheadSearch.turnsUnit": "turns back",
  "aheadSearch.hint":
    "The app looks only when the battle plan alone misses the goal. It tries other skills and other targets.\nFor a retry early in “{giveUpEarly}”, each trial or damage mark there is a start.",
  "rules.retry.noteFinish": "Every battle that ends costs a key, retried or not.",

  // A rule row.
  "rules.row.duringGroup": "During goal rule",
  "rules.row.atEndGroup": "At end goal rule",
  "rules.row.dragRule": "Drag goal rule",
  "rules.row.arrow": "→",
  "rules.row.actionAria": "Goal rule action",
  "rules.row.giveUpThen": "· its result is then answered on the result screen below",
  "rules.row.deleteRule": "Delete goal rule",
  "rules.row.switchOff": "Turn this goal rule off",
  "rules.row.switchOn": "Turn this goal rule on",
  "rules.row.wouldGiveUp": "Would give up now",
  "rules.row.wouldActAtEnd": "Would act if the battle ended here",
  "rules.row.trueLater": "True · an earlier goal rule acts first",
  "rules.menu.rule": "Goal rule",
  "rules.row.pasteNoRule": "Copy a goal rule first.",
  "rules.row.crossLane": "A goal rule from “{lane}” pastes only there.",
  "rules.drag.ghost": "IF …",

  // The Chimera trial strip.
  "rules.trials.chainLabel": "{form} · trial {n}",
  "rules.trials.progress": "{tier} · {n}%",
  "rules.trials.completed": "{n} of 27 done",

  // ── Optimizer: the page, its header and its run rail ─────────────────────
  // Champion and form
  "optimizer.pickAChampion": "Pick a champion",
  // The subject button's own name, for a reader who cannot see that the
  // champion and the team are drawn in one control.
  "optimizer.subject": "Champion or team",
  // THE SUBJECT DIALOG — three ways to answer one question, so the frame
  // asks it once and the tabs name the three lists.
  "subject.title": "Champions and teams",
  "battleSubject.title": "What to play",
  "battleSubject.pick": "Pick",
  "battleSubject.pickDead": "Pick a team or some champions first.",
  "battleSubject.pickGone": "None of this battle's champions are on the account.",
  "battleSubject.view": "View",
  "battleSubject.viewTip": "Shows this battle.\nWhat the app plays does not change.",
  "battleSubject.viewDead": "Pick a battle to view it.",
  "battleSubject.goThereTip":
    "Brings the game to {place} and puts these champions on the team picker.",
  "battleSubject.goThereDead": "This team fights nowhere the app can open.",
  "subject.tabChampion": "Champions",
  "subject.tabTeam": "Team",
  "subject.tabBattle": "Past battle",
  "subject.tabsAria": "Where to pick from",
  // Each tab keeps its filter and its own empty state, so a tab with
  // nothing in it says which nothing it has.
  "subject.filterTeams": "Filter teams or champions",
  "subject.noTeamMatches": "No teams match",
  "subject.noTeamMatchesDetail": "Try part of a team's name.",
  "subject.noTeams": "No teams yet.",
  "subject.noTeamsDetail": "Tick champions on the “{page}” page to make one.",
  "subject.noBattles": "No battles yet.",
  "subject.noBattlesDetail": "Once a team plays, the battle appears here.",
  "optimizer.levelPrefix": "Lv",
  "optimizer.anotherChampionMid": "another champion",
  "optimizer.altForm": "Alt form",
  "optimizer.baseForm": "Base form",
  "optimizer.altFormTip": "Alt form — click for the base form.",
  "optimizer.baseFormTip": "Base form — click for the alt form.",
  "optimizer.noAltCaptureAlert": "No alt-form stats yet. Sync while the game is running.",
  "optimizer.noCaptureAlert": "No stats yet. Sync while the game is running.",

  // The page's empty state: no store loaded yet.
  "optimizer.loadingStore": "Loading the account…",
  "optimizer.syncFromGame": "Sync from game",
  "optimizer.syncPrompt": "Sync from the game once.",
  "optimizer.syncPromptOffline": "Start the game and sync once.",

  // Tabs
  "optimizer.tabTeam": "Team",
  "optimizer.tabTeamDead": "Pick a second champion to set up a team.",
  "optimizer.tabsAria": "Optimizer views",
  "optimizer.tabStats": "Stats",
  "optimizer.tabScenario": "Scenario",
  "optimizer.tabSets": "Sets",
  "optimizer.tabSlots": "Slots & Glyphs",
  "optimizer.tabCandidates": "Candidates",
  "optimizer.tabResults": "Results",
  "optimizer.tabResultsCount": "Results ({n})",

  // The champion / card-copy dialogs
  // The committing verb NAMES WHAT IT MAKES, and the count says how many it
  // is about to commit. A named team's membership edit forks, so that press
  // says "New team" rather than describing the copy in a parenthesis nobody
  // asked about; an unnamed team takes the edit itself, so it says nothing
  // at all. The reason rides beside the press, not inside its label.
  // ONE champion: the press names her, the way the run press does.
  // The switch beside it: is this dialog about ONE champion or a TEAM?
  // Stated, never guessed from how many happen to be ticked.
  "optimizer.oneChampion": "One champion",
  "optimizer.oneOrTeam": "One champion or a team",
  "optimizer.oneChampionTip": "Pick one and the app works on them.",
  "optimizer.aTeam": "A team",
  "optimizer.aTeamTip": "Tick several and they run as a team.",
  "optimizer.copyFromWhom": "Copy from which champion?",
  "optimizer.copyToWhom": "Copy to which champions?",
  // The footer's "which cards" menu. The button NAMES what is ticked
  // — a bare count says how much moves but never what, and
  // the whole question the dialog asks is which cards. Past a few names it
  // would stop being a button, so the tail becomes a count.
  "optimizer.copyCardsNames": "{names}",
  "optimizer.copyCardsMore": "{names} +{rest} more",
  "optimizer.copyCardsNone": "No cards",
  "optimizer.copyCardsJoin": ", ",
  "optimizer.cardLinked": "The team's — edit on the “{tab}” tab",
  // The last ticked card cannot come off: a copy of nothing would close the
  // dialog as if it had worked.
  "optimizer.cardKeepOne": "At least one card has to move",
  "optimizer.thisTeamScope": "This team",
  "optimizer.thisQueueScope": "This queue",
  "optimizer.copyToThem": "Copy to them",

  // The team subject
  "optimizer.saveAsTeam": "Save as team…",
  "optimizer.nameTeam": "Name this team",
  "optimizer.nameTeamTip": "Give this team a name to keep it.\nThe app deletes old unnamed teams.",
  "optimizer.nameTeamAction": "Name",
  "optimizer.saveTeam": "Save team",
  "optimizer.teamNameLabel": "Team name",
  "optimizer.discard": "Delete",
  "optimizer.replace": "Replace",
  "optimizer.discardAdHocTitle": "Delete the unnamed team?",
  "optimizer.narrowToOneDetail": "Its {had} {had|one:champion is|other:champions are} replaced.",
  "optimizer.narrowToNoneDetail": "Its {had} {had|one:champion is|other:champions are} removed.",
  "optimizer.replaceTeamChampionsTitle": "Replace this team's champions?",
  "optimizer.replaceTeamChampionsDetail":
    "The {had} {had|one:champion is|other:champions are} replaced by the {n} who fought {label}.",

  // The member chip's right-click menu
  "optimizer.moveLeft": "Move left",
  "optimizer.moveRight": "Move right",
  "optimizer.alreadyFirst": "Already in the first position",
  "optimizer.alreadyLast": "Already in the last position",
  "optimizer.picksGearEarlier": "One position earlier in the team",
  "optimizer.picksGearLater": "One position later in the team",
  "optimizer.thisTeamsSettings": "This team's settings",
  "optimizer.thisTeamsSettingsDetail": "The tabs as this team has them",
  "optimizer.savedForChampion": "Saved for {name}",
  "optimizer.herOwnSavedConfig": "Their own saved config",
  "optimizer.takeOutOfTeam": "Remove from the team",
  "optimizer.takeOutLastTwo":
    "Only two are left. The page then shows the remaining champion alone.",
  "optimizer.takeOutKeepsSettings": "They keep their own settings",

  // Reset every panel
  "optimizer.resetAllTip": "Reset every panel to defaults",
  "optimizer.resetAllRow": "Reset every tab…",
  "optimizer.resetTeamRow": "Reset the team…",
  "optimizer.resetAllTitle": "Reset every panel for {name}?",
  "optimizer.resetAllTitleUnnamed": "Reset every panel for this champion?",
  "optimizer.resetAllDetail": "Every panel goes back to defaults.",
  "optimizer.resetTeamTip": "Reset the “{team}” tab and every member",
  "optimizer.resetTeamTitle": "Reset the team settings of {name}?",
  "optimizer.resetTeamTitleUnnamed": "Reset this team's settings?",
  "optimizer.resetTeamDetail": "The “{team}” tab and every member's panels go back to defaults.",

  // The shared-card links
  "optimizer.auraAndArea": "Aura & area",
  "optimizer.enemy": "Enemy",
  "optimizer.gearPool": "Gear pool",
  // States the READ-ONLY fact, because the card it labels is greyed out and
  // nothing else on screen says why. It used to
  // promise the opposite — "editing it changes it for every linked member" —
  // which was how a panel Reset came to wipe the whole team's fight.
  "optimizer.tcName": "The theorycraft settings",
  "optimizer.tcNameMid": "the theorycraft settings",
  "optimizer.tcTip": "Turns theorycraft off. On now:",
  "optimizer.tcSlots": "{setting}: {slots}",
  "optimizer.usesTeams": "Uses the team's settings",
  "optimizer.scenarioLinkedTip": "Linked to the team's {what}. Click to unlink.",
  "optimizer.scenarioUnlinkedTip": "Own {what}. Click to use the team's.",
  "optimizer.unlinkFromTeam": "Unlink {what} from the team",
  "optimizer.linkToTeam": "Link {what} to the team",

  // Saved configs and panel presets — the notes beside the config bar.
  "optimizer.savedConfig": "Saved {name}.",
  "optimizer.savedConfigWithBuilds": "Saved {name} with {n} {n|one:build|other:builds}.",
  "optimizer.loadedConfig": "Loaded {name}.",
  "optimizer.loadedConfigWithResults": "Loaded {name} with its saved results.",
  "optimizer.loadedConfigForeignResults": "Loaded {name}. Its results belong to {champion}.",
  "optimizer.hidConfig": "Hid {name}.",
  "optimizer.unhidConfig": "{name} is back in the list.",
  "optimizer.deletedConfigs": "Deleted {n} {n|one:config|other:configs}.",
  "optimizer.importedConfigs": "Imported {n} {n|one:config|other:configs}.",
  "optimizer.exportedTo": "Exported to {path}",
  "optimizer.savedPreset": "Saved {name}.",
  "optimizer.loadedPreset": "Loaded {name}.",
  "optimizer.deletedPresets": "Deleted {n} {n|one:preset|other:presets}.",

  // …and the failures. Each is a whole sentence — never a verb phrase spliced
  // in front of "failed:".
  "optimizer.saveConfigFailed": "Saving the config failed: {error}",
  "optimizer.renameConfigFailed": "Renaming the config failed: {error}",
  "optimizer.hideConfigFailed": "Hiding the config failed: {error}",
  "optimizer.restoreConfigFailed": "Restoring the config failed: {error}",
  "optimizer.reorderConfigsFailed": "Reordering the configs failed: {error}",
  "optimizer.importConfigFailed": "Importing a config failed: {error}",
  "optimizer.deleteConfigFailed": "Deleting a config failed: {error}",
  "optimizer.savePresetFailed": "Saving the preset failed: {error}",
  "optimizer.renamePresetFailed": "Renaming the preset failed: {error}",
  "optimizer.hidePresetFailed": "Hiding the preset failed: {error}",
  "optimizer.restorePresetFailed": "Restoring the preset failed: {error}",
  "optimizer.reorderPresetsFailed": "Reordering the presets failed: {error}",
  "optimizer.deletePresetFailed": "Deleting a preset failed: {error}",
  "optimizer.exportFailed": "Export failed: {error}",
  "optimizer.importFailed": "Import failed: {error}",
  "optimizer.importNoConfigs": "That file holds no Optimizer configs.",

  // Restoring a run from the history
  "optimizer.readRunFailed": "Reading the run failed: {error}",
  "optimizer.runUnreadable": "That run couldn't be read.",
  "optimizer.removeHistoryFailed": "Removing from the history failed: {error}",
  "optimizer.lockRunFailed": "Locking the run failed: {error}",
  "optimizer.unlockRunFailed": "Unlocking the run failed: {error}",
  "optimizer.championGone": "{champion} is no longer on this account.",
  "optimizer.championGoneUnnamed": "That champion is no longer on this account.",
  "optimizer.teamChampionsGone": "None of {team}'s champions are on this account.",
  "optimizer.restoredRun": "Restored the run from {when}.",
  "optimizer.restoredTeam": "Restored {team} from {when}.",
  "optimizer.restoredTeamRecrewed": "Restored {team} as of {when}. The team has changed since.",
  "optimizer.restoredTeamGone": "Restored {team} as of {when}. The team is gone.",

  // The RUN card
  "optimizer.runCardTitle": "Run",
  "optimizer.runCardTip": "Keep the team or champion on screen in the queue.",
  "optimizer.paused": "Paused",
  // The live block's subject: who is being searched, and her place in the
  // team. The QUEUE ROW below says neither — one of them had to, and the
  // block is the readout you watch.
  "optimizer.memberNthOf": "{name} · {nth} of {total}",
  "optimizer.percent": "{n}%",
  "optimizer.ratePerSecond": "{rate}/s",

  // Durations and rates, as the rail spells them.
  "optimizer.millions": "{n} M",
  "optimizer.thousands": "{n} k",

  // The search stages, named by the PHASES table (which holds these keys).
  "optimizer.phasePreparing": "Preparing",
  "optimizer.phaseFindingBuilds": "Finding builds",
  "optimizer.phaseFullSearch": "Full sweep",
  "optimizer.stageTipPrepare": "1 · Preparing — what each stat could reach",
  "optimizer.stageTipSeed": "2 · Finding builds — strongest pieces first",
  "optimizer.stageTipExhaustive": "3 · Full sweep — everything else",
  "optimizer.stageTipConverge": "Finish turns green once the run stops improving.",
  "optimizer.stageTipNote": "Last gain: when the best build last improved.",

  // The pre-flight cost rows
  "optimizer.constraintsLabel": "Constraints",
  "optimizer.candidatesLabel": "Candidates",
  "optimizer.combinationsLabel": "Combinations",

  // The run card's one press, and what refuses it
  "optimizer.into": "Into",
  "optimizer.intoTip": "Where the entry goes: Solo, a gear group or a new group.",
  "optimizer.intoAria": "Into {group}",
  "optimizer.intoNew": "New group",
  "optimizer.intoNewDetail": "An empty gear group",
  "optimizer.keep": "Keep in queue",
  "optimizer.kept": "Kept in queue",
  "optimizer.keepDetail": "Adds it to the queue without running it. “{play}” runs the queue.",
  "optimizer.keptDetail": "Already in the queue. Edits change that entry.",
  "optimizer.beforeThisCanRun": "Before this can run:",
  "optimizer.blockerNoVault": "No gear synced yet",
  "optimizer.blockerNoChampion": "Pick a champion first",
  "optimizer.noSubject": "Pick a champion or a team to work on.",
  "optimizer.blockerNoAltCapture": "No alt-form stats — sync while the game is running",
  "optimizer.blockerNoCapture": "Champion has no stats — sync while the game is running",
  "optimizer.blockerEmptyPool": "The gear pool is empty",
  "optimizer.blockerNothingToScore": "Nothing to score — weight a stat first",

  // ── Optimizer: the run queue's card ──────────────────────────────────────
  "queue.cardTitle": "Run queue",
  // GROUPS (Optimizer rework): Solo and gear groups. A gear group's name is
  // its place, never stored.
  "queue.groupSolo": "Solo",
  "queue.groupGear": "Gear group",
  "queue.groupN": "Group {n}",
  "queue.groupSoloDetail":
    "Uses all your gear, whatever anything else keeps. The members of a team still never share a piece.",
  "queue.groupGearDetail":
    "Its champions never share a piece. The top of the list picks first.\nEach group uses all your gear, whatever the other groups take.",
  "queue.groupCount": "{count} in this group",
  "queue.groupEmpty": "empty · drop a team or champion here",
  "queue.groupEmptyDetail": "Empty",
  "queue.groupNewZone": "New gear group",
  "queue.groupNewZoneHint": "Drop an entry here to start it",
  "queue.groupMenuTitle": "Group",
  "queue.groupRemove": "Remove group",
  "queue.groupClear": "Remove all",
  "queue.groupClearGroup": "Clear group",
  "queue.groupRemoveTitle": "Remove {name}?",
  "queue.groupClearTitle": "Remove everything in {name}?",
  "queue.groupRemoveDetail":
    "Its {count} {count|one:entry is|other:entries are} removed and the pieces {count|one:it|other:they} kept are released.",
  "queue.groupRemoveRunning":
    "The run in it stops. Its {count} {count|one:entry is|other:entries are} removed and the pieces {count|one:it|other:they} kept are released.",
  // FLATTEN (Optimizer rework): a gear group's one numbered order across its
  // teams. The glyph's name flips with the state; a press that cannot act now
  // says why in its detail.
  "queue.flatten": "Flatten",
  "queue.flattenDetail": "One order across teams, each champion once",
  "queue.flattenBack": "Back to team by team",
  "queue.flattenBackDetail": "Each team keeps its own order again",
  "queue.flattenInert": "The group is running.",
  "queue.flatCopies": "+{count}",
  "queue.flatCopiesTip": "Also in {names}. This copy builds the gear.",
  "queue.cardTip":
    "Solo uses all your gear. In a gear group the entries run top to bottom and earlier ones pick first.",
  "queue.doneOfTotal": "{done} of {total} done",
  "queue.idleRuns": "Runs {first}",
  "queue.idleRunsTwo": "Runs {first}, then {second}",
  "queue.idleRunsMore": "Runs {first} and {count} more",
  "queue.deletedTeam": "(deleted team)",
  "queue.reorder": "Reorder",

  // An entry's, a member's or the live search's STATE — one mark, one word,
  // wherever a state is shown.
  "queue.markLive": "Searching now",
  "queue.markPaused": "Paused — “{resume}” continues it",
  "queue.markStopped": "Stopped — “{play}” resumes it",
  "queue.markWaiting": "Waiting its turn",
  "queue.markDone": "Done",
  "queue.markNotRun": "Joined the team after this run",
  "queue.markFailed": "Failed — can be run again",
  // A champion an earlier entry of the group builds: this entry passes them over.
  "queue.markBuiltAbove": "Built above — keeps the build from {holder}",
  "queue.allBuiltAbove": "All built above",
  "queue.markBuiltAboveDetail": "Until that entry has run, they keep the gear they wear.",
  "queue.markAside": "Set aside — does not run next time",
  // Set aside where it KEEPS gear — a team member, or an entry in a gear group;
  // the detail under `queue.markAside`. A Solo entry
  // keeps nothing and has none.
  "queue.markAsideKeeps": "Keeps the builds you marked, else the gear they wear.",
  // A team member with no stat weighted.
  "queue.markKeepsWorn": "Keeps the gear they wear",
  "queue.markKeepsWornDetail":
    "No stat is weighted.\nThe other members leave it alone. Weight a stat to search for them.",

  // THE FACTS LINE beside the state mark: what the
  // mark does not say, ·-joined — each part a whole reading of its own. The
  // state itself is the mark, never a word here.
  // What the row holds from the rest of the queue.
  "queue.held": "{n} kept",
  "queue.notRunCount": "{count} not run yet",

  // THE TICK — in or out of the next run, on every entry and every member.
  "queue.runsNext": "Runs next time",
  "queue.tickOn": "Untick to set aside",
  // wording-allow: the queue's own state word, which this tick sets
  "queue.tickOff": "Set aside — tick to run it",

  // EQUIP — the row's one commit.
  "queue.equip": "Equip",
  "queue.equipTeam": "Equip team",
  "queue.equipHint": "Equip the winning build",
  "queue.equipTeamHint": "Equip every member's winning build",
  "queue.equipInert": "Nothing to equip until the run finishes.",
  "queue.equipChampionTitle": "Equip {name}",
  // EQUIP ALL — a gear group's header: every finished entry's Equip at once.
  "queue.equipGroup": "Equip all",
  "queue.equipGroupHint": "Equip every finished entry's winning build in this group",
  "queue.equipGroupInert": "Nothing to equip until an entry in this group finishes.",
  "queue.equipGroupTitle": "Equip all — {name}",

  // The transport — four presses, always on screen; a press whose moment has
  // not come says so in its hover instead of greying.
  "queue.play": "Play",
  "queue.playHint": "Run the queue",
  "queue.playDetailEmpty": "Nothing queued yet.",
  "queue.playDetailBusy": "Waits for the other run to end.",
  "queue.playDetailSettled": "Everything has run — use “{restart}”.",
  "queue.playDetailResume": "Continues where it stopped.",
  "queue.pause": "Pause",
  "queue.pauseHint": "Pause the queue",
  "queue.pauseDetail": "The current run pauses too.",
  "queue.resume": "Resume",
  "queue.resumeHint": "Resume the queue",
  "queue.resumeDetail": "The run is paused.",
  "queue.stop": "Stop",
  "queue.stopHint": "Stop the run",
  "queue.stopDetail": "“{play}” resumes it.",
  "queue.stopInert": "Nothing is running.",
  "queue.finish": "Finish",
  "queue.finishHint": "Finish now",
  "queue.finishDetail": "Keeps the best build so far.",
  "queue.finishDetailConverged": "It has stopped improving.",
  "queue.restart": "Restart",
  "queue.restartHint": "Restart the queue",
  "queue.restartDetail": "Every ticked entry runs again and releases its kept gear.",
  "queue.restartInert": "Nothing queued.",
  "queue.restartTitle": "Restart the queue?",
  "queue.restartConfirmDetail":
    "{n} finished {n|one:entry runs|other:entries run} again and {n|one:releases|other:release} {held} kept {held|one:piece|other:pieces}.",

  // The live block — what is being searched, and how far along it is.
  "queue.npSetup": "{what} · {nth} of {total}",
  "queue.npStage": "{n}/{all} · {label}",
  "queue.npStopped": "Stopped",
  "queue.npEvaluated": "{n} evaluated",
  "queue.npGain": "Gain · {ago}",
  "queue.npStoppedHint": "“{play}” resumes {name} · “{restart}” starts over",

  // The card's ⋯ menu
  "queue.moreActions": "More",
  "queue.clearFinished": "Clear finished",
  "queue.clearQueue": "Clear queue",
  "queue.notEquipped": "{n} not equipped · gear still kept",
  // One per champion in the hover of queue.notEquipped.
  "queue.equipFailed": "{champion} — {error}",
  "queue.equipNotConnected": "{champion} — game not connected",
  "queue.clearTitle": "Clear the queue?",
  "queue.clearDetail": "Its {n} {n|one:entry is|other:entries are} removed.",
  "queue.clearDetailHeld":
    "Its {n} {n|one:entry is|other:entries are} removed and {held} kept {held|one:piece|other:pieces} released.",

  // One entry's row menu: its verbs and what refuses them
  "queue.rerunHere": "Run again from here",
  "queue.rerunHereHint": "Runs this and everything below again.",
  "queue.rerunHereInert": "Hasn't run yet.",
  // RUN ONLY THIS ONE: the fine-tune after a full run.
  "queue.rerunAlone": "Run only this one",
  "queue.rerunAloneHint": "Runs only this champion again.",
  "queue.rerunAloneInert": "The queue is running.",
  // What the two rerun presses say about who runs and whose gear stays.
  "queue.runsNames": "Runs again: {names}.",
  "queue.runsNamesMore": "Runs again: {names} and {more} more.",
  "queue.keepsOne": "{name} keeps their build. Their pieces stay out of this run.",
  "queue.keepsNames": "{names} keep their builds. Their pieces stay out of this run.",
  "queue.keepsNamesMore":
    "{names} and {more} more keep their builds. Their pieces stay out of this run.",
  "queue.keepsNobody": "All your gear is open to them.",
  "queue.piecesToSearch": "Pieces to search: {n}.",
  // The marks a row wears while the pointer is on either press.
  "queue.markKeepsBuild": "Build kept",
  "queue.markKeepsBuildDetail": "The run searches around its pieces.",
  "queue.markRunsAgain": "Runs again",
  "queue.markRunsAgainDetail": "The run looks for a new build.",
  "queue.showMembers": "Show members",
  "queue.hideMembers": "Hide members",
  "queue.showMembersHint": "Show members · Ctrl-click for every team",
  "queue.hideMembersHint": "Hide members · Ctrl-click for every team",
  "queue.removeFrees": "Remove — frees {n} {n|one:piece|other:pieces}",
  "queue.removeRunningTitle": "Remove the running entry?",
  "queue.removeRunningDetail": "Its run stops and what it found is dropped.",

  // ── Optimizer: the run history menu ──────────────────────────────────────
  "history.buttonLabel": "Run history",
  "history.filterPlaceholder": "Champion or team name…",
  "history.noRanking": "No ranking",
  "history.banned": "{count} gear {count|one:set|other:sets} excluded",
  // Only shown when alternatives exist, so always 2 or more.
  "history.setupsMany": "{count} {count|one:alternative|other:alternatives}",
  "history.build": "{n} {n|one:build|other:builds}",
  // A team too large for the row's portraits to show whole.
  "history.nChampions": "{n} {n|one:champion|other:champions}",
  "history.tipLeadEmpty": "Run history — empty",
  // wording-allow: the lead of the Run history button's own hover
  "history.tipLead": "Run history — {n} {n|one:run|other:runs}.",
  "history.tipPickRow": "Pick a run to bring it back.",
  "history.noRunsYet": "No runs yet",
  "history.noRunsYetDetail": "Finished runs appear here",
  "history.noRunMatches": "No run matches",
  "history.noRunMatchesDetail": "Try a champion name or a stat",
  // The team this run belonged to was deleted since. The row keeps the
  // members' faces (the run stored their ids) and the stored name rides the
  // hover; picking the row still rebuilds the team from the run.
  "history.teamGone": "Team no longer here",
  "history.teamGoneTip": "The team was deleted. Picking rebuilds it.",
  // The run's states are MARKS in the row's status track — a glyph with the
  // word in its hover — so two of them fit beside a name.
  "history.partialBadge": "Partial",
  "history.partialBadgeTip": "Stopped before it finished.",
  "history.goneBadgeTip": "No longer on the account.",
  // A face strip's hovers: a champion's name with their empower level (two
  // copies of one champion differ by it), and the "+N" chip's hover: the
  // whole team, titled by its size; past the faces it draws, how many more,
  // then the team by rarity ("12 Legendary · 80 Epic").
  "faceStrip.nameEmpowered": "{name} +{empower}",
  "faceStrip.teamCount": "{count} {count|one:champion|other:champions}",
  "faceStrip.andMore": "{count} more",
  "faceStrip.rarityCount": "{count} {rarity}",
  "history.lockRunDetail": "“{clear}” keeps it.\nIt also stays past the history limit.",
  "history.unlockRunDetail": "It can be removed again.",
  "history.lockRunOf": "Lock {name}'s run",
  "history.unlockRunOf": "Unlock {name}'s run",
  "history.lockedMarkDetail": "Unlock it to remove it.",
  "history.removeNameFromHistory": "Remove {name} from history",
  "history.removeRunTitle": "Remove this run from the history?",
  "history.removeRunDetail": "{name} · {detail}. Its results go with it.",
  // A team that fits its portraits has no summary line at all, so the run is
  // named on its own rather than against a separator with nothing after it.
  "history.removeRunDetailPlain": "{name}. Its results go with it.",
  "history.clearTitle": "Clear the run history?",
  "history.clearDetail":
    "{n} {n|one:run and its results are|other:runs and their results are} removed.",
  "history.clearDetailKept":
    "{n} {n|one:run is|other:runs are} removed, {kept} locked {kept|one:run stays|other:runs stay}.",
  "history.clearHistoryItem": "Clear history…",
  "history.clearAllLocked": "All {n} locked",
  "history.clearRemovesKeeps": "Removes {n}, keeps {kept} locked",
  "history.clearRemovesAll": "Removes all {n}",

  // ── Optimizer queue: reserve clashes and the rail's note ────────────────
  "reserve.aTeamMid": "a team",
  "reserve.anotherEntryMid": "another entry of that group",
  "reserve.who": "{count} {count|one:champion|other:champions} — {names}",
  "reserve.alreadyReserving": "{who} is already in that gear group.",
  "reserve.sharesWith": "{holder} already has {who} in that gear group.",
  "reserve.refusal": "Not queued. {holder} already has this champion in that gear group.",
  "reserve.alreadyQueued": "Already in that gear group.",
  "reserve.alreadyQueuedSolo": "Already in Solo.",
  "reserve.refusalTeamName": "{name}",
  // BUILT ABOVE: a team put into a gear group whose
  // team shares champions with entries already in it. Those champions
  // keep the build the earlier entry gives them and sit this run out.
  "reserve.builtAbove": "{who} keeps the build from {holder} above.",
  "reserve.builtAboveSeveral": "{who} keep their builds from {holder} above.",
  "reserve.builtAboveMany":
    "{count} {count|one:champion keeps|other:champions keep} their builds from entries above.",

  // The rail's one-line note. Stored as a key plus values and translated
  // where it renders, so a note written during a run doesn't freeze its
  // language.
  "queueNote.otherSearch": "Waiting for another run to end.",
  "queueNote.noBuildHeld": "No build for {champion} — {holders} keep the pieces.",
  "queueNote.noBuildDry": "No build for {champion}. The gear pool ran out.",
  "queueNote.nothingToScore": "No build for {champion}: no stat is weighted. Weight one first.",
  "queueNote.runFailed": "Run failed: {error}",

  // ── Battle page ──────────────────────────────────────────────────────────
  "battle.turnOrder": "Turn order",
  "battle.moves": "Turns",
  "battle.movesFilter": "Filter the turns",
  "battle.movesShowAll": "Show every turn",
  "battle.movesFilterAll": "All turns",
  "battle.movesFilterNone": "No turn matches the filter.",
  "battle.giveUp": "Give up",
  "battle.giveUpTitle": "Give up this battle?",
  "battle.giveUpDetail": "Gives up for the whole team.",
  "battle.gaveUp": "The app gave up the battle",
  "battle.noFight": "No battle is running.",
  "battleRun.giveUp": "Give up the battle",
  "battleRun.giveUpDetail": "Counts as a loss.",
  // The pair beside Live walks the BATTLES; the moves card steps the turns
  // inside one (arrow keys included).
  "battle.prevFight": "Older battle",
  "battle.nextFight": "Newer battle",
  "battle.pastFights": "Past battles",
  "battle.movesKeys": "Turns (arrow keys)",
  "battle.more": "More",
  "battle.aim": "Battle goal",
  "battle.noMovesYet": "No turns yet.",
  "battle.setup": "Place",
  // The state badges under the portrait. {flag} is the game's own name for
  // the control (Stun, Freeze, …) and is not ours to translate.
  "card.masterySetBonuses": "+{pct} set bonuses",
  "card.stateCrowdControlled": "Crowd-controlled ({flag})",
  "card.statePlanNext": "Plan: {skill} next",
  "card.statePlanSkillNMid": "skill {n}",
  "card.effectPlacedBy": "Placed by {who}",
  // "Protected" is the game's own word for the yellow border.
  "card.effectProtectedFromEnemies": "Protected: enemies cannot take it off",
  "card.effectProtectedFully": "Protected: no skill can take it off",
  "card.effectProtectedChance": "Holds {pct}% of the time",
  "card.effectPlacedBySkill": "Placed by {who}, {skill}",
  "card.skillBlocked": "Blocked",
  "card.cooldownLeft": "{n} {n|one:turn|other:turns} of cooldown left (of {of})",
  "card.readyCooldown": "Ready · cooldown {of}",
  "card.ready": "Ready",
  // A kit read OUTSIDE a battle (the stage picker's hover): no fight is
  // running, so "ready" would state a battle fact there is no battle for —
  // the cooldown is the skill's own and is all there is to say.
  "card.cooldownOf": "Cooldown {of}",
  "card.grantMastery": "Mastery",
  "card.grantRelic": "Relic skill",
  "card.grantGemstone": "Gemstone",
  "card.grantOther": "Granted skill",
  "card.grantSet": "Gear set",
  "card.hiddenCounter": "Hidden counter",
  "card.grantBlessing": "Blessing",
  "card.dealt": "Dealt",
  "card.healed": "Healed",
  "card.taken": "Taken",
  "card.turns": "Turns",
  "card.turnsTip": "Turns this unit has taken in this battle.",
  "card.dealtTip": "Enemy HP lost on this unit's turns.",
  "card.healedTip": "HP restored to allies on this unit's turns.",
  "card.takenTip": "Damage taken this battle.",
  "move.round": "Round {n}",
  "move.rowTitle": "Turn {turn}",
  "move.turnMeter": "{n}%",
  "battle.movesWide": "Show the full turn list",
  "battle.movesNewestFirst": "Newest turn at the top",
  "battle.movesOldestFirst": "Oldest turn at the top",
  "battle.movesNarrow": "Shrink the turn list",
  "move.skipped": "Turn skipped",
  "move.enemyTurn": "Their turn {n}",
  "move.allyTurn": "Own turn {n}",
  "move.noCast": "Nothing was cast",
  "move.inProgressTip":
    "Turn {turn} is being played. The skill and result fill in when it is done.",
  "move.allMid": "all",
  // After the arrow in the hover's title: the cast reached several units,
  // but not every one of a side.
  "move.multiple": "(multiple)",
  // After a unit's name in the hover's table: it fell this turn.
  "move.deadMark": "†",
  "move.nothingMoved": "Nothing changed in the battle.",
  "battle.actsNow": "Acts now · turn meter {tm}%",
  "battle.acting": "Taking its turn now",
  "battle.actingMark": "Now",
  // English builds ordinals by suffix; the first three are whole readings.
  "battle.firstToAct": "1st to act",
  "battle.secondToAct": "2nd to act",
  "battle.thirdToAct": "3rd to act",
  "battle.nthToAct": "{n}th to act",
  "battle.fight": "Battle",
  "battle.live": "Live",
  "battle.exportJson": "Export to file…",
  "battle.searchTrees": "Best move trees",
  "battle.video": "Make a video…",
  // The picture button: one click, and what it shoots follows the screen —
  // both teams during a battle, the cards on screen otherwise.
  "battle.shotTeams": "Copy a picture of both teams",
  "battle.shotCards": "Copy a picture of these cards",
  "battle.shotNothing": "There is nothing on screen to copy.",
  // The button wears a tick for a moment instead of saying so in a line.
  "battle.shotCopied": "Copied",
  "battle.shotFailed": "Couldn't copy the picture",
  // Every camera (`ShotButton`): Shift-click saves instead of copying.
  "shot.shiftSaves": "Shift-click saves it to Downloads › Rüstmeister instead.",
  "shot.saved": "Saved",
  // The strip above a picture: what it is, which part, when.
  "shot.caption": "{what} · {part} · {when}",
  "teams.gearShot": "Copy a picture of the team's gear",
  "plan.shot": "Copy pictures of both plan cards",
  "optimizer.shot": "Copy a picture of this tab",
  "optimizer.shotTeam": "Copy a picture of this tab for every member",
  "mastery.shot": "Copy a picture of the mastery trees",
  "skills.shot": "Copy a picture of the skills",
  "routine.logShot": "Copy a picture of this day's list",
  "arena.battleShot": "Copy a picture of this battle",
  "battle.import": "Import from file…",
  // ── The turn strip under a battle (fightHistory.tsx) ─────────────────────
  "battle.turnHistory": "History",
  // The capture recorded a champion but kept no name for her.
  "battle.turnActorUnnamed": "Champion not named",
  "battle.turnNoCast": "No cast recorded",
  "battle.turnNoSkill": "—",
  // The corpus has a hero with no name for this language — vanishingly rare,
  // but a picked champion must still have something to be called.

  // ── The pinned saved-filter icon picker (glyphs.tsx) ─────────────────────
  "glyph.icon": "Icon",
  "glyph.iconDetail": "What the pinned button shows",
  "glyph.iconFor": "Icon for {name}",
  "glyph.iconNamed": "Icon {glyph}",
  "glyph.clickAgain": "Click again for the letter.",
  "glyph.noIcon": "No icon. The app shows the letter {letter}.",
  // An index that has not answered yet is not an empty one — saying so is
  // what stops a populated archive claiming to be empty for a moment.
  // A capture that kept no names for one side.
  "archive.unknownEnemies": "Enemies not recorded",
  // Consecutive battles a list cannot tell apart are folded into one row (ten
  // farm runs with one team on one stage seed exactly one thing). The row then
  // reports what the hidden ones still had to say: how many, over what stretch,
  // how they went, and the spread of their turn counts.
  // A history row that stands for one farm run: its battles may have had
  // different teams, so the farm is what the row is named by.
  "archive.farmRun": "Farm: {place}",
  "archive.runSpan": "{count}×",
  "archive.runSpanTip": "{count} {count|one:battle|other:battles}, from {from} to {to}.",
  "archive.runTally": "{won} won, {lost} lost",
  // A folded run that went both ways: neither a win nor a loss is true of it,
  // so the mark is neutral and the counts are its hover.
  "archive.mixedOutcome": "Mixed",
  "archive.turnRange": "{lo}–{hi} {hi|one:turn|other:turns}",
  // The machine reason rides INSIDE the sentence and stays untranslated: it
  // is evidence, not prose.
  "battle.exportSaved": "Saved: {path}",
  "battle.exportNotYet":
    "A battle against another player can be exported a day after it began. The file holds the enemy's stats and gear.",
  "battle.exportFailed": "Export failed: {error}",
  "battle.yourTeam": "Your team",
  "battle.opponent": "Enemies",
  "battle.offline": "Not connected — start the game from the “{page}” page.",
  "battle.noLiveBattle": "No battle running.",
  "battle.foughtWith": "Fought with",
  "battle.lastPicked": "Last picked in the game",
  /** The cards' heading where the place buffs them: `what` is the heading
   *  itself ("Fought with"), `area` the place whose bonuses the second stat
   *  column shows. One key, so a translator can put the bonus clause first. */
  "battle.cardsWithBonus": "{what} · With {area} bonuses",
  "battle.nothingRecorded": "No battle running and nothing recorded yet.",
  // The video export dialog.
  "battle.exportVideo": "Export video",
  "battle.videoTurns": "{n} {n|one:turn|other:turns} · saved to Downloads\\Rüstmeister",
  "battle.pace": "Pace",
  "battle.paceStudy": "0.5 turns/sec (study)",
  "battle.pace075": "0.75 turns/sec",
  "battle.pace1": "1 turn/sec",
  "battle.paceSkim": "2 turns/sec (skim)",
  "battle.phase": "{phase}…",
  "battle.videoSaved": "Saved: {path}",
  "battle.rendering": "Making the video… {percent}%",
  "battle.render": "Make the video",
  "battle.unnamedFight": "Battle {n}",
  // The per-skill damage chip hover: one line per fact.
  "battle.dmgSkillFrom": "{skill} from {attacker}",
  "battle.dmgEstimate": "Estimate",
  "battle.dmgSituational": "Only when {condition}: {range}",
  "battle.dmgSituationalUnresolved": "Only when {condition}: not known yet",
  "battle.dmgUnknownCondition": "?",
  "battle.dmgRange": "{min} – {max}",
  "battle.exactAnswer": "The game's own answer.",
  "battle.exactDies": "Dies.",
  "battle.exactHpLeft": "{hp} HP left.",
  "battle.exactLanded": "{name} landed ×{n}.",
  "battle.exactMissed": "{name} missed ×{n}.",
  "battle.exactMixed": "{name}: {landed} landed, {missed} missed.",
  "battle.exactTotal": "{total} in total.",
  "battle.exactWith": "With {names}.",
  "battle.exactTurnMeter": "TM {tm}.",
  "battle.exactExtraTurn": "Extra turn.",
  "battle.exactHealed": "Heals {hp}.",
  "battle.autoHeading": "If left to Auto",
  "battle.planHeading": "By the plan",
  "battle.bestHeading": "By Best move",
  "battle.battleGoalOnCourse": "On course",
  "battle.battleGoalMissed": "Would not meet the goal",
  "battle.battleGoalOpen": "Open",
  "battle.aheadNoRule": "Pre-played: no goal rule acts at the end, turn {turn}. Accepted.",
  "battle.aheadNoRuleRetry": "Pre-played: no goal rule acts at the end, turn {turn}. Retried.",
  "battle.aheadNoRuleStop":
    "Pre-played: no goal rule acts at the end, turn {turn}. Stopped with nothing accepted.",
  "battle.aheadWon": "Pre-played: won on turn {turn}.",
  "battle.aheadLost": "Pre-played: lost on turn {turn}.",
  "battle.aheadGivenUpMet": "Pre-played: given up on turn {turn}. The goal is met.",
  "battle.aheadRule": "Pre-played: {rule} on turn {turn}.",
  "battle.aheadPlanGivesUp": "Pre-played: the battle plan gives up on turn {turn}.",
  "battle.aheadOpen": "Pre-played to turn {turn}. The battle is still going.",
  "battle.end": "The end",
  "battle.endShows": "Click to see the battle state it ended on.",
  "battle.endWon": "Won on turn {turn}.",
  "battle.endLost": "Lost on turn {turn}.",
  "battle.tryGiveUp": "The plan gives up after {n} {n|one:turn|other:turns}.",
  "battle.tryFailed": "The game gave no answer.",
  "battle.tryOpen": "Still going after {n} {n|one:turn|other:turns}.",
  "battle.tryStopped": "Ended early after {n} {n|one:turn|other:turns}.",
  "battle.tryStoppedByYou": "Stopped after {n} {n|one:turn|other:turns}.",
  "battle.endWordWon": "Won",
  "battle.endWordLost": "Lost",
  "battle.endWordUndecided": "Undecided",
  "battle.bestOpen": "No win found yet.",
  "battle.bestOpenLoses": "No win found yet. These moves lose on turn {turn}.",
  "battle.endWordOpen": "Continuing",
  "battle.endWordStopped": "Stopped",
  "battle.endWordGiveUp": "Gives up",
  "battle.endWordBrokeOff": "Ended early",
  "battle.endWordNoAnswer": "No answer",
  "battle.previewStart": "Pre-play",
  "battle.previewStartTip": "Pre-plays now and again after every turn.",
  "battle.previewEachOn": "Pre-plays again after every turn.",
  "battle.previewStopPress": "Stop pre-playing",
  "battle.previewClear": "Clear the pre-played turns",
  "battle.aheadOutdated": "These no longer hold. A different skill cast landed.",
  "battle.previewBackToLive": "Goes back to the live battle and pre-plays from there.",
  "battle.aheadByRun": "The team that is playing pre-plays itself.",
  "battle.bestStart": "Let Best move play the rest",
  "battle.bestStartDetail":
    "From your next turn, the app plays every champion of yours, aiming for this: {aim}.\nIt looks for damage by {preset} and ignores any battle plan.\nRight-click picks what it aims for.",
  "battle.bestStop": "Play the turns yourself",
  "battle.bestOnDetail":
    "Best move plays every turn of yours, aiming for this: {aim}.\nIt looks for damage by {preset}.\nClick to play them yourself again.",
  "battle.bestPresetDetail": "{seconds} s a turn · at least {depth} deep",
  "battle.bestPresetsEdit": "Change them in Settings…",
  "battle.bestByRun": "The team that is playing plays every turn itself.",
  "battle.bestByDrive": "A battle plan drives this battle. Click “{stop}” first.",
  "battle.bestAimPlace": "Follow the place",
  "battle.bestAimByPlace": "{aim} at this place",
  "battle.bestAimPlaceDetail":
    "“{damage}” at the Demon Lord, the Hydra, the Chimera and the World Boss.\nAlso at the Proving Grounds and the Golden Goblin. “{win}” elsewhere.",
  "battle.aheadNotFighting":
    "The team picked on the “{card}” card is not the one fighting.\nPick the team in the game. A team with these champions pre-plays too.",
  "battle.aheadByBest": "Best move plays this battle. Click “{stop}” to pre-play.",
  "battle.previewAgain": "Pre-play again from the start",
  "battle.previewContinue": "Continue pre-playing",
  "battle.statsShow": "Show the battle's stats",
  "battle.statsHide": "Hide the battle's stats",
  "battle.graphShow": "Show the graph",
  "battle.graphHide": "Hide the graph",
  // The pace graph (`src/paceGraph.tsx`).
  "pace.graphLabel": "The battle so far, turn by turn",
  "pace.windowTitle": "Graph – {app}",
  "pace.waiting": "Waiting for a battle to show",
  "pace.shot": "Copy a picture of the graph",
  "pace.popOut": "Open the graph in its own window",
  "pace.viewLabel": "What the graph shows",
  "pace.viewDamage": "Damage",
  "pace.viewHealing": "Healing",
  "pace.viewTurns": "Team turns per boss turn",
  "pace.whoLabel": "Whose",
  "pace.team": "Team",
  "pace.whole": "To the battle's end",
  "pace.preplayed": "Pre-played",
  "pace.wholeDetail": "Unticked, the view shows only the turns so far.",
  "pace.hoverTurn": "Turn {turn}",
  "pace.hoverTurnBoss": "Turn {turn} · boss turn {boss}",
  "pace.hoverTurns": "{n} team {n|one:turn|other:turns}",
  "pace.swallowed": "{name} swallowed on turn {turn}",
  "pace.nextSwallow": "{name} swallowed next, about turn {turn}",
  "pace.form": "Chimera as {form}",
  "pace.hoverGuess": "Turn {turn} · at this pace",
  "pace.about": "≈ {v}",
  "pace.band": "{lo} – {hi}",
  "pace.guessEnd": "≈ {v} ({lo} – {hi})",
  "pace.guessEndAt": "By turn {turn}",
  "pace.guessEndAtBoss": "By turn {turn}, boss turn {boss}",
  "pace.phase.damageUp": "Damage up",
  "pace.phase.damageUpMore": "Damage up more",
  "pace.phase.noUnkillable": "No Unkillable",
  "pace.phase.statsUp": "Stats up",
  "pace.phase.statsUpMore": "Stats up more",
  "battle.statsDealt": "Damage",
  "battle.statsHealed": "Heal",
  "battle.statsTurnMeter": "Turn meter",
  "battle.statsTurnMeterTip":
    "Turn meter given to the rest of the team, in turns. A full bar is one turn.",
  "battle.statsTotal": "Total",
  "battle.statsDeaths": "† {n}",
  "battle.statsTrialCol": "Trial {n}",
  "battle.statsTrialCell": "{form}, trial {n}",
  "battle.statsTierDone": "{tier}: done.",
  "battle.statsTierDoneAt": "{tier}: done on their turn {turn}.",
  "battle.statsTierWould": "{tier}: the pre-played turns would reach it.",
  "battle.statsTierWouldAt": "{tier}: would land on their turn {turn}.",
  "battle.statsTierAt": "{tier}: {n}% of the way.",
  "battle.statsTierLocked": "{tier}: still locked.",
  "battle.statsTrialsWould": "{n} after the pre-played turns",
  "battle.statsViews": "Which turns the stats count",
  "battle.statsSoFar": "So far",
  "battle.statsAhead": "Pre-played",
  "battle.statsSoFarNone": "Nothing has landed yet.",
  "battle.statsAheadNone": "Nothing is pre-played yet.",
  "battle.statsCasts": "×{n}",
  "battle.statsEach": "×{n} · {each} each",
  "battle.statsOther": "Passives and effects",
  "battle.statsAltForm": "Alt form",
  "battle.statsLanded": "{n}%",
  "battle.statsLandedTip": "Landed {n}% of its debuffs",
  "battle.statsResisted": "Resisted {n} {n|one:debuff|other:debuffs}",
  "battle.statsColCasts": "×",
  "battle.statsColEach": "Each",
  "battle.statsColLanded": "Landed",
  "battle.aheadBoardBadge": "Pre-played",
  "battle.aheadBoardTitle": "Turn {turn}, round {round}",
  "battle.aheadBoardWhere": "{n} {n|one:turn|other:turns} after now · {name} is up",
  "battle.aheadBoardPrev": "Earlier pre-played battle state",
  "battle.aheadBoardNext": "Later pre-played battle state",
  "battle.aheadBoardBack": "Back to now",
  "battle.aheadRowShows": "Click to see the battle state of this turn.",
  "battle.aheadRowNext": "Click to see the battle state at turn {turn}.",
  "battle.aheadRowAddsUp":
    "Click to see the battle state at your team's last turn before this one.",
  "battle.aheadMenuName": "{name} {slot}",
  "battle.aheadMenuShow": "Show this battle state",
  "battle.aheadMenuShowDetail": "As {name}'s turn starts",
  "battle.aheadMenuNext": "Show the next battle state",
  "battle.aheadMenuNextDetail": "Turn {turn}.\nNo battle state is kept for enemy turns.",
  "battle.aheadMenuNoneAfter": "None of your champions acts after it",
  "battle.aheadMenuNoPlan": "Kept only when a team pre-plays",
  "battle.aheadMenuBackDetail": "The live battle",
  "move.trialDone": "Trial landed: {names}",
  "move.trialName": "{form} {n} · {tier}",
  "move.trialUnnamedMid": "a trial",
  "move.deaths": "Dead: {names}",
  "move.kills": "Dead enemies: {names}",
  "move.filter.group": "What happened",
  "move.filter.devoured": "Devoured",
  "move.filter.trial": "Trial landed",
  "move.filter.deaths": "One of yours died",
  "move.filter.kills": "An enemy died",
  "move.filter.revived": "Back in the battle",
  "move.filter.arrived": "Joined the battle",
  "move.devouredMarkMid": "devoured",
  "move.devoured": "Devoured: {names}",
  "move.revivedMarkMid": "revived",
  "move.revived": "Back in the battle: {names}",
  "move.arrivedMarkMid": "joined",
  "move.arrived": "Joined the battle: {names}",
  "battle.statsDevoured": "Devoured",
  "battle.statsDevouredAt": "{name} · turn {turn}, round {round}",
  "battle.previewBusy": "Pre-playing. {n} {n|one:turn|other:turns} so far, ≈ {span} to go.",

  // ── Home page ────────────────────────────────────────────────────────────
  "home.bridgeAlreadyConnected": "Already connected.",
  "home.bridgeAttached": "Attached to the running game ({seconds}s).",
  "home.bridgeStarted": "Game started and connected ({seconds}s).",
  "home.otherResources": "Other",
  "home.bridgeUpdateTitle": "Update the game connection now?",
  "home.bridgeUpdateDetail":
    "Every open game closes to install it.\nIf you decline, the update waits for the next start.",
  "home.bridgeUpdateAction": "Close game and update",
  "home.bridgeCheckFailed": "Couldn't check the game connection: {error}",
  "home.game": "Game",
  "home.offline": "Not connected",
  "home.gameNotRunning": "Game not running or not connected.",
  "home.probingBridge": "Looking for the game…",
  "home.startGame": "Start game",
  "home.startAfterUpdate":
    "The game starts once you have answered the update, at the latest in a minute.",
  "home.startingGame": "Starting game…",
  "home.attachToGame": "Attach to running game",
  "home.attaching": "Attaching…",
  "home.connected": "Connected",
  "home.restartGame": "Restart game",
  "home.restartingGame": "Restarting game…",
  "home.restartTitle": "Restart the game?",
  "home.restartDetail":
    "The game closes and starts again, connected.\nA battle being fought ends unfinished.",
  "home.restartAction": "Restart",
  "home.account": "Account",
  "home.accountName": "Name",
  "home.accountNameUnknown": "—",
  "home.accountNameTagged": "[{tag}] {name}",
  "home.accountLevel": "Level",
  "home.accountPower": "Power",
  "home.resources": "Resources",
  // The Home board's resource groups, by the SSOT's group id.
  "home.resourceGroup.shards": "Shards",
  "home.resourceGroup.leveling": "Leveling",
  "home.resourceGroup.core": "Core",
  "home.resourceGroup.arena": "Arena",
  "home.resourceGroup.clanBoss": "Clan Boss",
  "home.resourceGroup.abyssDevourer": "Abyss Devourer",
  "home.resourceGroup.dungeons": "Dungeons & events",
  "home.resourceGroup.potions": "Ascension potions",
  "home.resourceGroup.souls": "Souls",
  "home.resourceGroup.talentTree": "Talent Tree",
  "home.resourceGroup.forge": "Forge",
  "home.resourceGroup.gearAscension": "Gear ascension",
  "home.resourceGroup.relics": "Relic materials",
  "home.resourceGroup.siege": "Siege",
  "home.resourceGroup.shop": "Shop & points",
  // A row inside a big resource group, by the SSOT's row id (rowOf).
  "home.resourceRow.magic": "Magic",
  "home.resourceRow.force": "Force",
  "home.resourceRow.spirit": "Spirit",
  "home.resourceRow.void": "Void",
  "home.resourceRow.arcane": "Arcane",
  "home.resourceRow.doomTower": "Doom Tower",
  "home.resourceRow.cursedCity": "Cursed City",
  "home.resourceRow.grimForest": "Grim Forest",
  "home.resourceRow.provingGrounds": "Proving Grounds",
  // Which of two same-named resources (the game gives Normal and Hard one name).
  "home.resourceDifficulty.normal": "Normal",
  "home.resourceDifficulty.hard": "Hard",

  // The optimizer's five panels, named once. A module table cannot call a
  // hook, so it holds keys and each render site translates.
  "panel.stats": "Stats",
  "panel.scenario": "Scenario",
  "panel.sets": "Sets",
  "panel.slots": "Slots & Glyphs",

  // ── Plans: the battle a team is aimed at ─────────────────────────────────
  // The kind toggles sit six in a row; the short forms keep them on ONE line
  // (the place's full name is `fightPlace.arena3x3` & co. below).
  "fightPlace.kind.arena": "Arena",
  "fightPlace.kind.liveArena": "Live Arena",
  // Everything the stage picker places — dungeons, clan bosses, the tower.
  "fightPlace.kind.misc": "Other",
  "fightPlace.kind.dungeon": "Dungeon",
  "fightPlace.kind.clanBoss": "Clan Boss",
  "fightPlace.kind.doomTower": "Doom Tower",
  "fightPlace.kind.grimForest": "Grim Forest",
  "fightPlace.arena": "Arena",
  "fightPlace.arena3x3": "Tag Team Arena",
  "fightPlace.liveArena": "Live Arena",
  // The region and the boss are the game's own names — only the frame is ours.
  // ONE namer (`placeLabel`) composes these, so a place reads the same on the
  // Where card, the Enemy card, the Stats column and the picker's summary.
  // `place` is the name so far; the step, the node kind and the tier are
  // added in that order, each only where the region has one.
  // wording-allow: "Stage 12" is how the game names a stage, not the stage picker's field
  "fightPlace.stage": "{place} · Stage {stage}",
  "fightPlace.floor": "{place} · Floor {floor}",
  "fightPlace.node": "{place} · {node}",
  "fightPlace.tiered": "{place} · {difficulty}",
  "fightPlace.clanBoss": "{boss} {difficulty}",

  // ── Plans: the fight half of a team ──────────────────────────────────────
  // HOW IT FIGHTS — the ways in every Play press's caret and every team
  // leg. A way's name is the press's own words, so it reads as what a click
  // will do; each row carries the line that says what it costs.
  "teamFight.title": "Battle mode",
  "teamFight.off": "Play by hand",
  "teamFight.offCost": "You play. The app records the battle.",
  "teamFight.quick": "Quick battle",
  "teamFight.quickCost": "The game shows the result at once.\nThe app records nothing.",
  "teamFight.auto": "Auto battle",
  "teamFight.autoCost": "The game picks every skill.\nThe app does not use the battle plan.",
  "teamFight.plan": "Battle plan",
  "teamFight.planCost":
    "The app drives every turn by the battle plan.\nThe goal decides what happens at the end.",
  "teamFight.best": "Best move",
  "teamFight.bestCost":
    "Each turn the app tries every skill cast on a copy of the battle.\nIt plays for the fastest win or the most damage. No battle plan needed.",
  "teamFight.superRaid": "Super Raid",
  "teamFight.superRaidCost": "Each battle costs double and gives double loot.",
  "teamFight.autoLocked": "This team has no battle plan yet.",
  "teamFight.nowhere": "Set a place for this team first.",

  // A swap rule's opponent condition. `…Bare` drops the "opponent" the chip's
  // own label already carries.
  "fieldedTeam.preCond.hasChamp": "enemy has {name}",
  "fieldedTeam.preCond.hasChampBare": "has {name}",
  "fieldedTeam.preCond.power": "enemy power {cmp} {value}",
  "fieldedTeam.preCond.powerBare": "power {cmp} {value}",
  "fieldedTeam.preCond.hasBlessing": "enemy blessing {label}",
  "fieldedTeam.preCond.hasBlessingBare": "blessing {label}",

  // ── Ordinals ─────────────────────────────────────────────────────────────
  // English builds ordinals by suffix; the first three are entries of their own.
  "ordinal.first": "1st",
  "ordinal.second": "2nd",
  "ordinal.third": "3rd",
  "ordinal.nth": "{n}th",

  // ── Plans: the decision board ────────────────────────────────────────────
  // A generic kit slot: a plan's skill index is actor-relative, so no captured
  // kit can name the skill it stands for.
  "plan.skillSlot": "A{n}",
  "plan.kind.ifMid": "condition",
  "plan.kind.castMid": "cast a skill",
  "plan.kind.a1Mid": "use A1 — whoever is acting",
  "plan.kind.a1Detail": "The acting champion uses their first skill",
  "plan.kind.bestMid": "play the best skill",
  "plan.kind.bestDetail": "Pre-plays each skill cast and picks the best one",
  "plan.best.aimAria": "What Best move aims for",
  "plan.best.aim.place": "Follow the goal",
  "plan.best.aim.placeDetail":
    "Aims for what the battle goal counts, trials or damage.\nWith no such goal, the place decides. That is damage at the clan bosses, World Boss, Proving Grounds and Golden Goblin.",
  "plan.best.aim.win": "Win fastest",
  "plan.best.aim.winDetail": "Picks the skill cast that wins soonest.",
  "plan.best.aim.damage": "Most damage",
  "plan.best.aim.damageDetail": "Picks the skill cast that deals the most damage soon.",
  "plan.best.aim.trials": "Most trials",
  "plan.best.aim.trialsDetail":
    "Chimera only.\nPicks the skill cast that completes the most trials.",
  "plan.kind.autoMid": "let the game play this turn",
  "plan.kind.autoDetail": "The game's auto plays this turn",
  "plan.kind.autoRestDetail": "The game's auto plays the rest of the battle",
  "plan.auto.spanAria": "How long the game's Auto plays",
  "plan.auto.span.turn": "This turn",
  "plan.auto.span.turnDetail": "The game's Auto plays this turn. The plan decides the next one.",
  "plan.auto.span.rest": "Rest of the battle",
  "plan.auto.span.restDetail":
    "The game's Auto plays every turn until the battle ends. The app does nothing more in it.",
  "plan.kind.giveUpMid": "give up",
  "plan.kind.giveUpDetail": "For the whole team",

  // Where a cast aims, as the chip reads it. A whole key per side.
  "plan.target.champFallen": "{who} (dead)",
  "plan.target.enemy": "enemy",
  "plan.target.ally": "ally",
  "plan.target.enemyWhere": "enemy that fits",
  "plan.target.allyWhere": "ally that fits",
  // The line under a skill priority whose target fits an IF, and the chip beside the
  // target that picks among the ones that fit.
  "plan.target.whereLine": "The target is one that fits this “{if}”.",
  "plan.target.byAria": "Which one first",
  "plan.target.byMetricAria": "Ranked by",
  "plan.target.lowestWord": "lowest",
  "plan.target.highestWord": "highest",
  "plan.target.lowest": "lowest {metric}",
  "plan.target.highest": "highest {metric}",
  "plan.target.everyone": "everyone",
  "plan.target.everyoneTip": "No line is on. Anyone fits.",
  "plan.target.byOrder": "champions in an order…",
  "plan.target.byOrderLabel": "in this order",
  "plan.target.byOrderDetail": "the first one that fits goes first",
  "plan.target.byTip": "Among the ones that fit: {by}",
  "plan.target.orderAdd": "Add a champion",
  "plan.target.orderEarlier": "Move earlier",
  "plan.target.orderLater": "Move later",
  "plan.target.orderRemove": "Remove from the order",
  "plan.target.orderHint": "Anyone not in the order comes last, lowest HP % first.",

  // Why a skill priority was skipped. The evaluator is pure and holds no translator, so
  // it names these keys and `reasonText` spells them where one is rendered.
  "plan.why.noKillable": "No enemy this skill can kill",
  "plan.why.nobodyWhere": "No target fits its IF",
  "plan.why.guarded": "Taunt or Veil protects its target",
  "plan.why.noEstimates": "Estimates unavailable",
  "plan.why.notShownInPvp": "Not shown in PvP",
  "plan.why.notTheirTurn": "Not {name}'s turn",
  "plan.why.skillExcludesSelf": "Skill can't target its caster",
  "plan.why.noNthCopy": "{name} is not on the team",
  "plan.why.notInThisForm": "Skill not in this form",
  "plan.why.skillNotInKit": "Skill not in kit",
  "plan.why.onCooldown": "Skill on cooldown ({turns})",
  "plan.why.blockedByGame": "Skill blocked by the game",
  "plan.why.switchedOff": "Turned off",
  "plan.why.ifFalse": "Its IF is false",
  "plan.why.ifUnknown": "Its IF can't be read yet",
  "plan.why.inUnknown": "Its IN phase can't be read yet",
  "plan.why.inIfFalse": "In this phase its IF is false",
  "plan.why.inIfUnknown": "In this phase its IF can't be read yet",
  "plan.why.noReadableKit": "No readable kit",

  // ── Plans: battle rules ──────────────────────────────────────────────────
  "rules.action.giveUpMid": "give up",
  "rules.action.retryMid": "retry",
  "rules.action.acceptMid": "accept",
  "rules.action.stopQueueMid": "stop, don't accept",
  "rules.summaryIf": "IF {cond} → {action}",
  "rules.summaryEmpty": "none",

  // ── Plans: a condition as words ──────────────────────────────────────────
  // `condText.*` is the rendered label; `cond.metric.*` beside it is the
  // chooser row that picks it. They coincide in English on a few rows and are
  // not the same string.
  "cond.groupPlaceholder": "(group)",
  "cond.countNested": "({cond})",
  "condText.countEnemies": "at least {n} {n|one:enemy|other:enemies} where {cond}",
  "condText.countAllies": "at least {n} {n|one:ally|other:allies} where {cond}",
  "condText.not": "not ({cond})",
  "cond.joinAnd": " and ",
  "cond.joinOr": " or ",
  "cond.someone": "…",
  "cond.pick.all": "all",
  "cond.pick.lowest": "lowest {metric}",
  "cond.pick.highest": "highest {metric}",
  "cond.pick.atLeast": "at least {n}",
  "cond.pick.any": "any",
  "cond.subject.allyPick": "ally · {pick}",
  "cond.subject.enemyPick": "enemy · {pick}",
  "cond.subject.anyAlly": "any ally",
  "cond.subject.anyEnemy": "any enemy",
  "cond.subject.team": "my team",
  "cond.subject.enemies": "the enemy team",
  "cond.subject.fight": "battle",
  "cond.subject.thisUnit": "this unit",
  "cond.subject.it": "the target",
  "cond.subject.counted": "each of them",

  "condText.tmPct": "TM %",
  "condText.effectTurns": "{effect} {effect|one:turn|other:turns}",
  "condText.effectCount": "{effect} count",
  "condText.effectTurnsBare": "turns left of",
  "condText.effectTurnsSum": "{effect} {effect|one:turn|other:turns} in total",
  "condText.effectCountBare": "how many",
  "condText.actingBare": "is",
  "condText.actingIs": "is {who}",
  "condText.skillReady": "{skill} ready",
  "condText.skillCooldown": "{skill} cooldown",
  "condText.skillLocked": "{skill} locked",
  "condText.casts": "{skill} {skill|one:time|other:times} cast",
  "condText.castsSinceRound": "{skill} {skill|one:time|other:times} cast since round {n}",
  "condText.castsSinceBattleTurn":
    "{skill} {skill|one:time|other:times} cast since battle turn {n}",
  "condText.castsSinceEnemyTurn": "{skill} {skill|one:time|other:times} cast since enemy turn {n}",
  "cond.skillUnlocked": "{skill} unlocked",
  "condText.estMin": "estimated damage {skill} (min)",
  "condText.estMax": "estimated damage {skill} (max)",
  "condText.turn": "turns taken",
  "condText.battleTurn": "battle turn",
  "condText.round": "round",
  "condText.deadEver": "dead · ever",
  "condText.hasEffectBare": "effect",
  "condText.hasEffect": "has {effect}",
  "condText.hasEffectEver": "has had {effect} at any point",
  "condText.anEffect": "effect",
  "cond.prot.aria": "Protection",
  "cond.prot.any": "protected or not",
  "cond.prot.anyDetail": "Every effect counts.",
  "cond.prot.open": "unprotected",
  "cond.prot.openDetail": "Only effects that can be taken off.",
  "cond.prot.protected": "protected",
  "cond.prot.protectedDetail": "Only effects that cannot be taken off.",
  "cond.kinds.aria": "Count",
  "cond.kinds.copies": "every copy",
  "cond.kinds.copiesDetail": "Two Poisons count as two.",
  "cond.kinds.kinds": "different kinds",
  "cond.kinds.kindsDetail": "Two Poisons count as one.",
  // The game's own word for an effect the other side cannot take off.
  // "Unprotected" = ours to take off: not protected against our side.
  "condText.effectOpen": "unprotected {effect}",
  "condText.effectProtected": "protected {effect}",
  "condText.buffsOpen": "unprotected buffs",
  "condText.buffsProtected": "protected buffs",
  "condText.debuffsOpen": "unprotected debuffs",
  "condText.debuffsProtected": "protected debuffs",
  "condText.kindsOf": "{what}, different kinds",
  "condText.trialChainBare": "trial",
  "condText.trialChainQ": "{chain} · {question}",

  // Chimera's trial tiers. The first three are the game's own difficulty
  // words; the fourth is ours — the chain is finished.
  "trial.tier.easy": "Easy",
  "trial.tier.normal": "Normal",
  "trial.tier.hard": "Hard",
  "trial.tier.allDone": "All done",

  // One condition as one line. Each reading is whole.
  "cond.refValue": "{subject} {metric}",
  "cond.skillNotReady": "{skill} not ready",
  "cond.selfIs": "acting champion is {who}",
  "cond.selfIsNot": "acting champion is not {who}",
  "cond.chimeraIs": "Chimera is {form}",
  "cond.chimeraTurnOf": "Chimera's turn {n} as {form}",
  "cond.chimeraBefore": "{n} Chimera turns before {form}",
  "cond.outcomeWon": "won",
  "cond.outcomeLost": "lost",
  "cond.subjectIsDead": "{subject} is dead",
  "cond.subjectIsOrWasDead": "{subject} is or was dead",
  "cond.subjectIsAlive": "{subject} is alive",
  "cond.subjectIsRevivable": "{subject} can be revived",
  "cond.subjectIsNotRevivable": "{subject} cannot be revived",
  "cond.subjectHas": "{subject} has {effect}",
  "cond.subjectHasOrHad": "{subject} has or had {effect}",
  "cond.subjectLacks": "{subject} lacks {effect}",
  "cond.metricCmpValue": "{metric} {cmp} {value}",
  "cond.subjectMetricCmpValue": "{subject} · {metric} {cmp} {value}",

  // ── Status effects: what one DOES ────────────────────────────────────────
  // The game carries no localized effect text, so this is app copy. Keyed by
  // the effect family the SSOT lists; `effectDescriptions.ts` holds the keys.
  // "Unit" on purpose: effects sit on champions and bosses alike. Magnitudes
  // come from the SSOT's tiers, never from here.
  "effectDesc.stun": "Skips turns.",
  "effectDesc.freeze": "Skips turns, takes less damage.",
  "effectDesc.sleep": "Skips turns until hit.",
  "effectDesc.provoke": "Default attack only, on whoever placed this.",
  "effectDesc.counterattack": "Strikes back when hit.",
  "effectDesc.blockDamage": "Takes no damage.",
  "effectDesc.blockHeal100p": "Healing is reduced.",
  "effectDesc.continuousDamage5p": "Poison: loses max HP each turn.",
  "effectDesc.continuousHeal075p": "Heals max HP each turn.",
  "effectDesc.blockDebuff": "No debuffs can be placed.",
  "effectDesc.blockBuffs": "No buffs can be placed.",
  "effectDesc.increaseAttack25": "Raises ATK.",
  "effectDesc.decreaseAttack25": "Lowers ATK.",
  "effectDesc.increaseDefence30": "Raises DEF.",
  "effectDesc.decreaseDefence30": "Lowers DEF.",
  "effectDesc.increaseSpeed15": "Raises SPD.",
  "effectDesc.decreaseSpeed15": "Lowers SPD.",
  "effectDesc.increaseAccuracy25": "Raises ACC.",
  "effectDesc.decreaseAccuracy25": "Lowers ACC.",
  "effectDesc.increaseCriticalChance15": "Raises C.RATE.",
  "effectDesc.decreaseCriticalChance15": "Lowers C.RATE.",
  "effectDesc.increaseCriticalDamage15": "Raises C.DMG.",
  "effectDesc.decreaseCriticalDamage15p": "Lowers C.DMG.",
  "effectDesc.increaseResistance25": "Raises RES.",
  "effectDesc.decreaseResistance25": "Lowers RES.",
  "effectDesc.shield": "Absorbs damage before HP.",
  "effectDesc.artifactSet_Shield": "Set shield: absorbs damage first.",
  "effectDesc.magmaShield": "Relic shield: absorbs damage first.",
  "effectDesc.blockActiveSkills": "Default attack only.",
  "effectDesc.reviveOnDeath": "Revives at once if it dies.",
  "effectDesc.shareDamage50": "Ally Protection: part of the damage goes to the placer.",
  "effectDesc.unkillable": "HP can't drop below 1.",
  "effectDesc.timeBomb": "Bomb: deals damage when it expires.",
  "effectDesc.increaseDamageTaken25": "Weaken: takes more damage.",
  "effectDesc.reduceDamageTaken15": "Strengthen: takes less damage.",
  "effectDesc.blockRevive": "Can't be revived.",
  "effectDesc.reflectDamage15": "Reflects part of the damage taken.",
  "effectDesc.lifeDrainOnDamage10p": "Leech: attackers heal for part of their damage.",
  "effectDesc.burn": "HP Burn: loses max HP each turn, spreads to allies.",
  "effectDesc.invisible1": "Can't be targeted by single-target attacks.",
  "effectDesc.fear1": "Fear: skills may fail.\nTrue Fear: they always fail.",
  "effectDesc.increasePoisoning25": "Poison Sensitivity: Poison deals more damage.",
  "effectDesc.simpleStoneSkin":
    "Stone Skin: immune to debuffs, less damage, breaks on the first hit.",
  "effectDesc.petrification": "Skips turns and takes less damage.",
  "effectDesc.blockPassiveSkills": "Passive skills don't work.",
  "effectDesc.critShield25": "Absorbs a number of critical hits.",
  "effectDesc.boneShield20": "Absorbs a number of hits.",
  "effectDesc.hitCounterShield": "Absorbs a number of hits.",
  "effectDesc.polymorph": "Sheep: default attack only, lowered stats.",
  "effectDesc.taunt": "Enemies must target the unit.",
  "effectDesc.enfeeble": "Skills are weakened.",
  "effectDesc.rage": "Attacks on its own, ignoring the plan.",
  "effectDesc.huntersMark": "Marked: takes extra damage.",
  "effectDesc.inspiration": "Buffs last longer.",
  "effectDesc.markOfDeath": "Marked: takes extra damage from whoever placed it.",
  "effectDesc.ensnare50": "Turn meter is held back.",
  "effectDesc.fatigue": "Turn meter fills more slowly.",
  "effectDesc.fortify15": "Takes less damage.",
  "effectDesc.brutality075": "Deals more damage.",
  "effectDesc.nullifier": "Buffs have no effect.",
  "effectDesc.chrono": "Cooldowns tick faster.",
  "effectDesc.entangle": "Can't act.",
  "effectDesc.syphon": "Healing is stolen by whoever placed this.",
  "effectDesc.infest": "Damage over time, spreads when hit.",
  "effectDesc.onGuard": "Blocks the next few hits.",
  "effectDesc.affinityShield": "Absorbs damage up to its value.\nIt is bound to one affinity.",
  "effectDesc.blind": "Attacks and effects can fail to land.",
  "effectDesc.goldenArmor": "Layers that take the hits.\nEach one hurts the wearer as it breaks.",
  "effectDesc.eclipse": "Can't be targeted.",
  "effectDesc.negator": "Debuffs placed on it are negated.",
  "effectDesc.thunder": "Hits strike extra targets.",
  "effectDesc.necrosis": "Chimera (Viper): loses max HP each turn, per stack.",
  "effectDesc.necrosisSource": "Chimera (Viper): each death adds a Necrosis stack to survivors.",
  "effectDesc.duelTargetMark": "Chimera (Ram): locked in a duel with the boss.",
  "effectDesc.duelProducerMark": "Chimera (Ram): the boss duels the marked unit.",
  "effectDesc.electricMark": "Marked: extra lightning damage.",
  "effectDesc.fireMark": "Marked: extra fire damage.",
  "effectDesc.enrage": "Faster. Hits through Unkillable, Block Damage and Shield.",
  "effectDesc.lightOrbs": "Stacks that empower the carrier's skills.",
  "effectDesc.cocoon": "A Hydra head's buff. Cannot be removed or stolen.",
  "effectDesc.poisonCloud": "Poisons units that hit the carrier.",
  "effectDesc.crabShell": "Takes less damage until the shell breaks.",
  "effectDesc.mirrorDamage": "Damage taken is mirrored onto allies.",
  "effectDesc.bloodRage": "Deals more damage the lower its HP.",
  "effectDesc.minotaurIncreaseDamage": "The Minotaur deals more damage.",
  "effectDesc.minotaurIncreaseDamageTaken":
    "Takes far more damage.\nWorn by a Dazed Minotaur or an Exposed Neck.",
  "effectDesc.newbieDefence": "A new Hydra head takes far less damage until its first turn.",
  "effectDesc.damageCounter": "Counts damage taken for a boss mechanic.",
  "effectDesc.delayedDamage": "Damage that lands when this expires.",
  "effectDesc.chewing": "Hydra: being digested by a head.",
  "effectDesc.lesserSeal": "Seal: some skills can't be used.",

  // ── Stage picker: which battle, in the game's own terms ──────────────────
  "stagePick.title": "Pick a place",
  "stagePick.pickAPlace": "Pick a place on the left.",
  "stagePick.nothingPicked": "Nothing picked yet.",
  "stagePick.difficulty": "Difficulty",
  "stagePick.round": "Round",
  "stagePick.noChampionsListed": "No champions listed for this stage.",

  // The second axis: which of a tier's several battles this is.
  "stagePick.axisAffinity": "Affinity",
  "stagePick.axisRotation": "Rotation",
  "stagePick.axisAffinityTip": "One boss per affinity.",
  "stagePick.axisRotationTip": "Each rotation has different champions.",

  // The roguelike axis — a Grim Forest node rather than a rung on a ladder.
  "stagePick.node": "Node",
  "stagePick.nodeTip": "Ambush, side boss, mimic and other kinds.",
  "stagePick.whichOne": "Which one",
  "stagePick.whichOneTip": "Nodes of one kind have different champions.",
  "stagePick.nOfMany": "{n} of {total}",

  // Where on the ladder. A tower counts floors and everywhere else counts
  // stages, so each is a whole key.
  "stagePick.floor": "Floor",
  "stagePick.stage": "Stage",
  "stagePick.floorN": "Floor {n}",
  "stagePick.stageN": "Stage {n}",
  // wording-allow: a stage chip's own text: its number and the boss badge's word.
  "stagePick.stageNumberBoss": "{n} · Boss",
  "stagePick.secretRoom": "Secret room",
  "stagePick.secretRoomN": "Secret room {n}",
  "stagePick.secretRoomTip": "Listed after the last floor.",

  // One stage champion's card. Champion, faction and difficulty names are the
  // game's own (SSOT #1); these are the words around them.
  "stagePick.level": "Lv {level}",
  "stagePick.growsIn": "Grows in",
  // A boss SPAWNS this one mid-fight — it is not on the board at the start.
  "stagePick.spawned": "Spawned",
  "stagePick.unnamedChampion": "Champion {id}",
  "stagePick.tuningUnknownTip": "Fight it once to see the numbers.",

  // The starred-fight star. A whole reading per star and per state.
  "stagePick.starTip": "Star it to use as an enemy.",
  "stagePick.starredTip": "Starred — click to unstar.",
  "stagePick.saveFavoriteAria": "Star",
  "stagePick.removeFavoriteAria": "Unstar",
  "stagePick.stageStarTip": "Star the whole stage.",
  "stagePick.stageStarredTip": "Stage starred — click to unstar.",
  "stagePick.saveStageFavoriteAria": "Star the whole stage",
  "stagePick.removeStageFavoriteAria": "Unstar the whole stage",

  // What you need against this enemy's RES or ACC.
  "stagePick.debuffNeedAcc": "{stat} {need} lands a debuff on this champion {pct}% of the time.",
  "stagePick.debuffNeedRes": "{stat} {need} resists this champion's debuffs {pct}% of the time.",
  "stagePick.debuffNeedMet": "{need} “{ours}” already clears it.",
  "stagePick.debuffNeedAim": "{need} Click to set it as this row's “{min}”.",

  // The footer's two buttons.
  "stagePick.roundN": "Round {n}",
  "stagePick.searchPlaceholder": "Search places and champions",
  "stagePick.inGame": "Show the game's stage",
  "stagePick.inGameTip": "Goes to the stage whose team selection is open in the game.",
  "stagePick.inGameNone": "Open a stage's team selection in the game first.",
  "stagePick.goTip": "Brings the game to {place}. Starts no battle.",
  "stagePick.goNothing": "Pick a place first.",
  "stagePick.goOffline": "Connect the game to go there.",
  "stagePick.goNoDoor": "The app cannot open this place yet.",
  "stagePick.inGameNot": "{place} is not in this list.",
  "stagePick.menuPick": "Pick",
  "stagePick.menuStar": "Star",
  "stagePick.menuUnstar": "Remove the star",
  "stagePick.readingStageChampions": "Loading this stage's champions…",
  "stagePick.pickAChampionFirst": "Pick a champion of this stage first.",
  "stagePick.readingChampionStats": "Loading this champion's own stats…",

  // ── Sets tab: setups ─────────────────────────────────────────────────────
  "setups.explain": "Another group of gear set rules.\nAll alternatives rank together.",
  "setups.runs": "{count} {count|one:run|other:runs}, ranked together.",
  "setups.skipped": "{summary} {count} {count|one:duplicate|other:duplicates} skipped.",
  "setups.label": "Alternative {n}",
  /** The SPD cell's hover on the Enemy card: what it takes to move first.
   *  A tie loses, so beating a speed means one point above it. */
  "optimizer.spdAim": "Beating {spd} {stat} takes {need} — click to set as “{min}”.",
  /** The two pseudo-stats, named where a score is picked or shown. */
  "optimizer.ehp": "eHP",
  "optimizer.damage": "Damage",
  /** A config read from a shared file that carried no name of its own. */
  "optimizer.importedConfig": "Imported config",
  /** A run that settled without a team to name — the stored row needs a
   *  noun. NOT `history.teamGone`, which asserts the team was deleted; this
   *  one only means the lookup came back empty. */
  "history.aTeam": "Team",
  /** The damage column's hover: which skill the number came from. A champion
   *  is never gendered here — the app has no gender for them. */
  "roster.noDamageReading": "No damage number yet.\nSync with the game running.",
  "roster.damageColumnTip":
    "The damage of their best damaging skill with the gear they wear.\nIt is scored against the enemy in Settings.",
  "roster.damageFrom":
    "The damage of their best damaging skill ({skill}), scored against the enemy in Settings.",
  "roster.damageFromHere":
    "The damage of their best damaging skill ({skill}), scored against the enemies on this stage.",
  "roster.damageFromFloor": "At least this much for {skill}.",
  // A set's own fallback name, for an id the corpus does not name.
  "sets.unnamed": "Set {id}",
  // How much of a set is worn, in the unit that set is counted in.
  "sets.completeSets": "{count} complete {count|one:set|other:sets}",

  // The "no set" pseudo-entry. Its name and description are ours — the game
  // has no such set to have named one.
  "sets.noSetName": "No set",
  "sets.noSetDescription": "No set bonus.",
  "sets.procEffect": "Proc effect",
  "results.noScoreYet": "Scores appear after a run.",

  // ── Seeding a team from a past battle (optimizer/fightSeed.tsx) ──────────
  // The corpus does not know this stage — newer content, usually. The id is
  // the only handle the user has on which fight it was, so it is shown, but
  // as words rather than a bare number.
  "fightSeed.bareStage": "Stage {id}",
  // A capture with no setup: the row is titled by its place, and this one
  // has none to name.
  "fightSeed.noPlace": "Place not recorded",
  // The live squad row, under its "Picked in the game right now" title.
  "fightSeed.liveDetail": "{n} {n|one:champion|other:champions} · no battle behind it",
  // One row stands for a run of battles at one place. Where the gear changed
  // partway, each build is its own thing to restore, so the row keeps a
  // chevron that opens them. The row itself still takes the newest.
  "fightSeed.pickBuild": "Pick a build",
  "fightSeed.pickBuildDetail": "{count} {count|one:build was|other:builds were} worn here.",
  "fightSeed.pickFight": "Pick a battle",
  "fightSeed.pickFightDetail": "{count} {count|one:battle|other:battles} in a row here.",
  "fightSeed.saveAsTeamDetail": "Keep these champions, their gear and this place.",
  "fightSeed.saveAsTeamTooFew": "A team needs at least {n} {n|one:champion|other:champions}.",
  // Each build is named by WHEN it was worn — the place and the team are the
  // row's answer and the same for every build under it.
  "fightSeed.newestBuild": "Newest",
  "fightSeed.newestBuildTip": "Clicking the row itself uses this build.",
  "fightSeed.buildTip": "Start the team in this gear.",
  // The dot under a face: this champion wore something else in the newest
  // build. The count rides the row's hover.
  "fightSeed.changedDot": "Different gear",
  "fightSeed.buildChanged": "{count} {count|one:champion|other:champions} wore different gear.",
  // The outcome rides the row's status track as a badge; the boss is a MARK
  // beside it (a glyph, the word in its hover).
  "fightSeed.bossBadge": "Boss",
  // The outcome marks — a tick and a cross, the word in the hover.
  // A fight memory holds that the archive has not taken yet — still being
  // fought, or just ended. There is no outcome to show, so the row says why.
  "fightSeed.unfinishedBadge": "Not over",
  "fightSeed.unfinishedBadgeTip": "Not in the archive yet.",
  // A battle whose capture kept no names.
  "fightSeed.nChampions": "{n} {n|one:champion|other:champions}",
  "fightSeed.turns": "{turns} {turns|one:turn|other:turns}",
  "fightSeed.moreFought": "{count} more fought it and are no longer in your roster.",
  // The filter box the list grows past eight rows, and what an empty result
  // says. "Battles" is the glossary word: a battle is the noun, fighting is
  // the verb.
  "fightSeed.filterPlaceholder": "Filter battles",
  "fightSeed.noMatches": "No battles match",
  // One team's own list (the Battle plan tab): recent battles exist, but
  // none was fought by this team's champions.
  "fightSeed.noneOfTeam": "No battle of this team",
  "fightSeed.noMatchesDetail": "Try a champion's name or a place.",

  // ── Optimizer: Team setup (optimizer/teamMode.tsx) ───────────────────────
  "teamMode.adHocTeam": "Unnamed team",
  "teamMode.adHocTeamDetail": "Not saved yet",
  // The team picker's rows: the members are the faces, the title is the
  // name, and the line below says where it fights and how many stand on the
  // field — and, for a draft the Optimizer stored to run, how to keep it.
  "teamMode.unnamedDetail": "Name it to keep it",
  "teamMode.memberCount": "{count} {count|one:member|other:members}",
  "teamMode.fielded": "{fielded} on the team",
  "teamMode.fieldedPool": "{fielded} on the team and {pool} in reserves",
  // The states a team can wear, as marks in the row's status track.
  "teamMode.noPlanMark": "No battle plan yet",
  "teamMode.lockedMark": "Locked",
  "teamMode.lockedMarkTip":
    "A locked team's champions, gear, battle plan and settings cannot change.\nIt can still play, equip and queue.",
  "teamMode.otherTeams": "Other teams",
  "teamMode.noSavedTeams": "No saved teams yet.",
  "teamMode.saveAsTeam": "Save as team…",
  "teamMode.saveAsTeamDetail": "Keep this team under a name",
  "teamMode.fromPastBattle": "From a past battle…",
  "teamMode.fromPastBattleNone": "No past battle to make a team from",
  // The battle row's outcome mark.
  "teamMode.won": "Won",
  "teamMode.lost": "Lost",

  // The reservation card. The number field sits inside the sentence.
  // ONE card: reserving a winner's pieces and equipping
  // or tagging them are all "what happens when a member finishes", and two
  // cards asking that made the run's behaviour read as two subjects.
  "teamMode.afterFinishTitle": "When a member finishes",
  "teamMode.afterFinishTip": "Equipping needs the game connected.",
  // "Lock top builds", not a sentence split around a number:
  // the row is a label and a count, and the prose around it said
  // what the card's own tip already says.
  "teamMode.reserveTopBuilds": "Reserve top builds",
  "teamMode.reserveHint": "The app keeps their pieces from the members after them.",
  "teamMode.equipBest": "Equip the best build",
  "teamMode.equipBestHint": "Only with a game connection",
  "teamMode.tagPieces": "Tag its pieces",
  "teamMode.pickATag": "Pick a tag",
  // Plain and direct: it saves the winning gear onto
  // that champion's entry in this team. "Save each winner to the team's gear"
  // named neither the gear nor the champion plainly.
  "teamMode.saveWinnerSnapshot": "Save each best build as saved gear",

  // ── Optimizer: the piece inspector (optimizer/poolInspector.tsx) ─────────
  // The three verdicts, each named once: the flyout option, the resting chip
  // and the card's own band all read the same key.
  "pool.worthSearching": "Worth searching",
  "pool.worthSearchingDetail":
    "Every other piece is worse on at least one relevant stat.\nRelevant stats are the ones that count for this champion's score.",
  "pool.beaten": "Beaten",
  "pool.beatenDetail":
    "Another piece is at least as good on every relevant stat.\nRelevant stats are the ones that count for this champion's score.",
  "pool.filteredOut": "Filtered out",
  "pool.filteredOutDetail": "Your settings exclude it by slot, gear set, faction or wearer.",
  "pool.lastGroupStays": "At least one group of candidates must stay shown.",
  // The beaten band. Slot, level and set are the game's own vocabulary.
  "pool.beatenBy": "Beaten by {slot} +{level}",
  "pool.beatenByWithSet": "Beaten by {slot} +{level} · {set}",
  "pool.loses": "Loses {stats}",
  "pool.equalOnEveryStat": "Equal on every counted stat",
  // Why a piece never entered the pool. One key per drop reason.
  "pool.reasonSlotDisabled": "Slot not searched",
  "pool.reasonAscensionLocked": "Slot locked (ascension)",
  "pool.reasonFactionLocked": "Locked by faction",
  "pool.reasonSetExcluded": "Gear set excluded",
  "pool.reasonSetNotRequired": "This slot must hold a required gear set",
  "pool.reasonOwnerExcluded": "Wearer excluded",
  "pool.reasonTagProtected": "Left out by “{protectTags}”",
  "pool.reasonPieceProtected": "Kept for a team or an entry",
  "pool.reasonTagFiltered": "Left out by “{filter}”",
  "pool.reasonMainNotAllowed": "Main stat not usable",
  "pool.reasonMainNarrowed": "Main stat filtered out",
  "pool.reasonInboxExcluded": "Still in the Inbox",
  "pool.keptSlot": "Kept slot (in every build)",
  // The slot option's hover plate, and the header's live selection count.
  "pool.slotDetail": "{pool} in the gear pool · {worth} worth searching",
  "pool.selected": "{count} selected",

  // ── The gear grid (optimizer/gearGrid.tsx) ───────────────────────────────
  // A faction's own name is the game's (SSOT #1) — only "any" and "no set"
  // are ours.
  // The Gear screen's waiting states — before the account, and before the
  // sellfile's verdicts, are in hand.
  "gearPage.loading": "Loading your gear…",
  "gearPage.syncFirst": "Sync from the game once (sync button, top right).",
  "gearGrid.anyFaction": "Any faction",
  "gearGrid.noSet": "No set",
  "gearGrid.selectByTag": "Select by tag",
  "gearGrid.selectByTagDetail": "Each tag you tick adds its pieces to the selection.",
  "gearGrid.tags": "Tags",
  "gearGrid.noTagsYet": "No tags on these pieces yet",

  // ── Capability gates (src/capabilities.ts) ───────────────────────────────
  // Every designed-but-not-yet-working feature explains itself in plain
  // language: what it needs, never a backlog id.
  "capability.optimizerStatDamage": "Ranks builds by the picked skill's damage.",
  "capability.optimizerMasteries": "Masteries count in every score.",
  "capability.optimizerAura": "The leader's aura counts in the score.",
  "capability.optimizerBattleRotation": "One skill scores.\nRotations are not available yet.",
  "capability.optimizerGlyphsTheorycraft": "Score pieces as glyphed to a minimum per stat.",
  "capability.optimizerPoolTransforms": "Score gear as if fully upgraded or ascended.",
  "capability.optimizerTheorycraftBlessing": "Score with another blessing.",
  "capability.optimizerTheorycraftRelic": "Score with another relic or at another level.",
  "capability.optimizerTheorycraftCompare":
    "Comparing alternatives in one run is not available yet.",
  "capability.optimizerScopeTeam": "Optimize a whole team, members in order.",
  "capability.optimizerApplyLoadout": "Equip a build after you confirm which pieces move.",
  "capability.optimizerApplyTryFitting": "Try a build on in the game's Fitting Room.",
  "capability.gearSellStage": "Tick the selected pieces in the game's sell screen.",
  "sellStage.mirror": "Mirror",
  "sellStage.mirrorSingle": "One at a time while “{mirror}” follows the game",
  /** A piece and why it is held back / was skipped. The id is evidence, so it
   *  rides as a value; the reason is its own catalog phrase. */
  "sellStage.mirrorSelling": "The game follows your selection.",
  "sellStage.mirrorFollowing": "Click the game's Sell button to tick your selection.",
  "sellStage.keptTitle": "Sell {kept} {kept|one:piece|other:pieces} the app would keep?",
  "sellStage.keptLead":
    "{ready} of the {total} {family} you selected are ready to tick. The app would keep the other {kept} for the reasons below.\nTick the ones you want to sell.",
  "sellStage.keptAll": "Sell all {count} anyway",
  "sellStage.keptOf": "{picked} of {count}",
  "sellStage.keptSafeguard": "Kept by the safeguard “{rule}”",
  "sellStage.keptRule": "Kept by the rule “{rule}”",
  "sellStage.keptTeam": "Saved for the team {team}",
  "sellStage.keptTag": "Tagged {tag} (never sell)",
  "sellStage.keptTip.lead":
    "Some of the selected pieces are ones the app would keep. None of them is ticked until you pick it.",
  "sellStage.keptTip.rows":
    "Each row is one reason: a safeguard, a rule, a team or a tag, by name.",
  "sellStage.keptTip.both":
    "A piece kept for two reasons is in both rows. Pick it in one and it is picked in both.",
  "sellStage.keptTip.open":
    "Tick a row to take all its pieces. The arrow opens the row to show its pieces.",
  "sellStage.keptTip.cards":
    "Click a piece to pick it. Shift and click picks every piece in between.",
  "sellStage.keptTip.sold": "Nothing is sold here. You still click Sell in the game.",
  "sellStage.mirrorHeld": "{count} kept {count|one:piece|other:pieces} not ticked",
  "sellStage.mirrorHeldTip":
    "“{mirror}” leaves pieces the app would keep unticked.\nClick to pick the ones that may go.",
  "sellStage.keptRiding": "The app would otherwise keep {kept} of these.",
  "sellStage.pickKeptFirst": "Nothing else is ready. Pick the kept pieces you want ticked.",
  "sellStage.showPieces": "Show the pieces",
  "sellStage.hidePieces": "Hide the pieces",
  "sellStage.equippedFilterOn": "The game's Equipped filter is on. Some of these are worn.",
  "sellStage.skippedPiece": "{piece}: {why}",
  "sellStage.nothingSoldYet": "Click Sell in the game to finish.",
  "sellStage.everyTickOff": "Every piece is unticked in the game.",
  "sellStage.unstageAll": "Untick them all",
  "sellStage.stageFamily": "Tick {count} {family} in the game",
  "sellStage.stageFamilyTip": "You click Sell in the game.",
  "sellStage.stageShort": "Tick {count}",
  "sellStage.family.artifactsMid": "artifacts",
  "sellStage.family.accessoriesMid": "accessories",
  "sellStage.navSelected": "{count} {family} selected",
  "sellStage.inboxOnly": "Inbox gear sells from the game's Inbox screen.",
  "sellStage.pickSomeFirst": "Pick some {family} first.",
  "sellStage.dialogTitle": "Tick {family} for sale",
  "sellStage.ticking": "Ticking {count} {count|one:piece|other:pieces} in the game…",
  "sellStage.tickedAll": "All {count} {count|one:piece|other:pieces} ticked, {silver} silver.",
  "sellStage.tickedSome":
    "{staged} of {count} {count|one:piece|other:pieces} ticked, {silver} silver.",
  "sellStage.tickedAllPlusOthers":
    "All {count} {count|one:piece|other:pieces} ticked, {total} in total, {silver} silver.",
  "sellStage.tickedSomePlusOthers":
    "{staged} of {count} {count|one:piece|other:pieces} ticked, {total} in total, {silver} silver.",
  "sellStage.untickedOthers":
    "{count} {count|one:piece|other:pieces} not picked here {count|one:was|other:were} unticked.",
  "sellStage.hold.inbox": "Still in the Inbox",
  "sellStage.hold.tag": "Tagged never sell",
  "sellStage.hold.locked": "Has an in-game lock",
  "sellStage.hold.team": "In a team's saved gear",
  "sellStage.hold.build": "In a build an agent locked",
  "sellStage.hold.sellfile": "Kept by the sellfile",
  "sellStage.hold.safeguard": "Kept by a safeguard",
  "capability.gearSellMirror": "The game's sell screen and the page follow each other's pick.",
  "capability.gearUpgradeRun": "Upgrade the selected gear to a level, one piece at a time.",
  "capability.teamsApply": "Restore a team's saved gear after you confirm which pieces move.",
  "capability.rosterEquipSpares": "Put unequipped gear on champions to make room.",
  "capability.stagePickerReadStages":
    "Reading a stage's numbers from the game is not available yet.",
  "capability.optimizerSlotsAscension": "Pick an ascension stat per slot.",

  // ── Gear cards and the champion summary (optimizer/gearDetail.tsx) ───────
  // The faction's name is the game's own word.
  "gearDetail.levelAndFaction": "Lv {level} · {faction}",
  // Derived stat rows. eHP wears a star when it assumed an attacker.
  "gearDetail.ehp": "eHP",
  // The Gear cell's empty-slot mark: how many slots hold nothing, and which.
  "gearDetail.emptySlots": "{count} empty {count|one:slot|other:slots}: {slots}",
  "gearDetail.ehpAssumed": "eHP*",
  "gearDetail.ignoreDef": "Ignore DEF",
  "gearDetail.damage": "Damage",
  // The wearer avatar's right-click menu.
  "gearDetail.protectGear": "Protect this champion's gear",
  // Trailing note on the row above while she IS protected — the row is a
  // plain verb, so this is what says the toggle is already on.
  "gearDetail.protectedNote": "Protected",
  "gearDetail.protectTip": "Keeps their gear out of runs.",
  "gearDetail.protectNeedsOthersGear": "Turn on “{othersGear}” first.",
  // The piece icon's hover: one whole key per shape. `note` is the
  // theorycraft clause below, empty on an untouched piece.
  "gearDetail.iconTip": "{slot} · +{level}{note}",
  "gearDetail.iconTipSet": "{slot} · {set} · +{level}{note}",
  "gearDetail.iconTipRarity": "{slot} · +{level}{note} · {rarity}",
  "gearDetail.iconTipSetRarity": "{slot} · {set} · +{level}{note} · {rarity}",
  // The top-right badge on a piece chaos ore has reworked. No count: the
  // game only ever reworks a piece once, so there is no number to name.
  "gearDetail.reworkedBadge": "Reworked",
  // The theorycrafted level, in the icon hover.
  "gearDetail.levelReal": " (real: +{level})",
  "gearDetail.levelRealMax": " max (real: +{level})",
  // A crafted line's real value, on its own hover.
  "gearDetail.realValue": "Real: {value}",
  "gearDetail.realMaxValue": "Max — real: {value}",
  "gearDetail.mythical": "Mythical: +{value}",
  // The sellfile verdict under a card, when no rule named itself.
  "gearDetail.sfcKeep": "Keep",
  "gearDetail.sfcSell": "Sell",
  "gearDetail.sfcUnmatched": "Unmatched",
  // A safeguard decided to keep the piece — no rule of the sellfile would.
  "gearDetail.sfcSafeguarded": "Safeguarded",

  // ── Replay → video export (src/video.ts) ─────────────────────────────────
  // The phases the export announces while it works; `battle.phase` frames it.
  "video.yourTeam": "Your team",
  "video.opponent": "Enemies",
  "video.roundTurn": "Round {round} · turn {turn} · {index}/{total}",
  "video.roundEnd": "Round {round} · END · {index}/{total}",
  "video.phase.readingTurns": "Reading the recorded turns",
  "video.phase.loadingArt": "Loading champion art",
  "video.phase.renderingFrames": "Drawing the frames",
  "video.phase.saving": "Saving",
  // What an export can fail with.
  "video.nothingRecorded": "Nothing is recorded for this battle",
  "video.noSnapshots": "No turns are recorded in this battle",
  "video.noCanvas": "The app can't draw the video on this PC",
  "video.muxProducedNothing": "The video came out empty",

  // ── The champion table, the rest (optimizer/champTable.tsx) ──────────────
  "champTable.altForm": "Alt form",
  "champTable.noSets": "No sets",
  "champTable.headingTeams": "Teams",
  "champTable.headingTags": "Tags",
  "champTable.noTeamsOrTags": "No teams or tags yet",

  // ── App shell: the runner and optimizer status slots (src/App.tsx) ───────
  // The app's own name is never translated, so it rides in as {app}.
  "about.openAria": "About {app}",
  "about.openAriaVersion": "About {app}, version {version}",

  // The optimizer slot: the dot carries the state, the hover says what it is.
  "optimizerSlot.parked": "Paused — click to resume",
  "optimizerSlot.searching": "Searching — click to pause it",
  "optimizerSlot.idle": "No run going",

  // The routine slot: the dot carries the state, the hover names the routine.
  "routineSlot.running": "{name} — click to pause",
  "routineSlot.paused": "{name} paused — click to resume",
  "routineSlot.idle": "{name} — click to play",
  "farmSlot.running": "{name} — click to pause",
  "farmSlot.paused": "{name} paused — click to resume",

  // The account slot and its menu.
  "account.none": "No account yet",
  "account.unnamed": "Unnamed account",
  "account.viewingLive": "Viewing the account in game",
  "account.viewingStored": "Viewing a saved account",
  "account.readOneToStart": "Sync an account to start",
  "account.inGame": "In game",
  "account.inGameElsewhere": "In game, in another window",
  "account.showGame": "Show this account's game",
  "account.showGameOwn": "While something runs here, it opens in its own window.",
  "account.ownWindow": "Open {account} in its own window",
  "account.ownWindowDetail": "Both windows play and search at the same time.",
  "account.ownWindowFront": "Another window shows this account. Click to bring it to the front.",
  "account.ownWindowHere": "This window shows it already.",
  "account.start": "Start {account}",
  "account.startDetail": "Its game opens beside the ones that run.",
  "account.startAnother": "Start another account",
  "account.startAnotherDetail": "Pick it in Plarium Play. Open games go on.",
  "account.startBusy": "A game is being started already.",
  "account.startingRow": "Starting…",
  "account.startAskTitle": "Start another game?",
  "account.startAskDetail":
    "Plarium Play closes and opens again. Open games go on.\nThe app asks this only once.",
  "account.startAskAction": "Start",
  "account.startingTitle": "Starting {account}",
  "account.startingAny": "Starting another account",
  "account.startLauncher": "Plarium Play closes and opens again.",
  "account.startPick":
    "Pick {account} in Plarium Play and start the game there. The app does it for you next time.",
  "account.startPickAny": "Pick the account in Plarium Play and start the game there.",
  "account.startGame": "The game is starting. This can take two minutes.",
  "account.startLogin": "The game is open. The account is signing in.",
  "account.startHide": "Hide",
  "account.startStop": "Stop the start",
  "account.startNoLoginTitle": "No account yet",
  "account.startNoLogin":
    "The game is open, but no account has logged in yet. Look at the game's window.",
  "account.startFailedTitle": "The game did not start",
  "account.startOtherTitle": "Another account started",
  "account.startOtherDetail": "Plarium Play started {account}. The app shows that account now.",
  "account.windowTitle": "{account} – {app}",
  "account.syncedAt": "Synced {when}",
  "account.forgetThisOne": "Forget this account",
  "account.cannotForgetLiveWhy": "The next sync would bring it back.",
  "account.forgetTitle": "Forget {account}?",
  "account.forgetDetail":
    "The app removes its gear, champions, teams, configs and runs from this PC.",
  "account.forgetAction": "Forget",

  // ── An account as one file (accountFile.tsx) ─────────────────────────────
  "account.importedAt": "Imported {when}",
  "accountFile.kind": "Account file",
  "accountFile.exportTitle": "Export {account}",
  "accountFile.exportMenuDetail": "One zip file with this account",
  "accountFile.importMenu": "Import an account…",
  "accountFile.importMenuDetail": "From a zip file someone sent you",
  "accountFile.showFiles": "Show the files of {account}",
  "accountFile.showFilesDetail": "The battles and texts that came with it",
  "accountFile.exportLead": "Saves one zip file you can send to someone who helps you.",
  "accountFile.inFile": "In the file",
  "accountFile.account": "Account",
  "accountFile.accountDetail": "Champions, gear, teams, configs, tags and optimizer runs",
  "accountFile.settings": "App settings",
  "accountFile.settingsDetail": "With the app version and the name of your CPU",
  "accountFile.arena": "Arena record",
  "accountFile.arenaDetail": "Includes the names of your enemies",
  "accountFile.logs": "What happened",
  "accountFile.logsDetail": "What the app did and when, for the last days",
  "accountFile.battles": "Recorded battles",
  "accountFile.battlesDetail":
    "{count} {count|one:battle|other:battles}, for a problem in a battle",
  "accountFile.battlesCount": "{count} {count|one:battle|other:battles}",
  "accountFile.neverInFile": "Never in the file",
  "accountFile.neverDetail": "Access keys, chats, folder paths and your other accounts.",
  "accountFile.note": "Note",
  "accountFile.notePlaceholder": "What is wrong? With which champion?",
  "accountFile.export": "Export",
  "accountFile.exporting": "Exporting…",
  "accountFile.doneTitle": "Account exported",
  "accountFile.doneLead": "Send this file only to someone you trust.",
  "accountFile.doneWhere": "{size} in Downloads\\Rüstmeister",
  "accountFile.showInFolder": "Show in folder",
  "accountFile.close": "Close",
  "accountFile.importTitle": "Import an account",
  "accountFile.importLead": "Adds it beside your own accounts. Yours stay as they are.",
  "accountFile.againTitle": "Replace this account?",
  "accountFile.againLead": "You imported this account before. This file replaces it.",
  "accountFile.importAction": "Import",
  "accountFile.importing": "Importing…",
  "accountFile.replace": "Replace",
  "accountFile.nameHere": "Name here",
  "accountFile.inGameName": "In-game name",
  "accountFile.exported": "Exported",
  "accountFile.exportedWhen": "{when}, version {version}",
  "accountFile.counts":
    "{champions} {champions|one:champion|other:champions}, {pieces} {pieces|one:piece|other:pieces}, {teams} {teams|one:team|other:teams}",
  "accountFile.optimizer": "Their Optimizer",
  "accountFile.optimizerFinish": "Auto-finish after {seconds} s, {cores} of {all} CPU cores",
  "accountFile.optimizerNoFinish": "No auto-finish, {cores} of {all} CPU cores",
  "accountFile.cpu": "Their CPU",
  "accountFile.also": "Also",
  "accountFile.theirNote": "Their note",
  "accountFile.importNote": "Your app settings do not change.",

  // ── The equip preview → confirm dialog (equipPlan.tsx) ───────────────────
  // A header alert names at most a handful of members before folding.
  "equipPlan.andMore": "{names} and {rest} more",
  // Where a piece comes from, when it is nobody's.
  "equipPlan.theVaultMid": "your unequipped gear",
  // The 3×3 map's per-slot hover. The slot name is the game's own word.
  "equipPlan.markEquipped": "{slot}: equipped from {owner}",
  "equipPlan.markEquippedFrees": "{slot}: equipped from {owner} · frees the piece worn before",
  "equipPlan.markTakes": "{slot}: takes a piece from {owner}",
  "equipPlan.markTakesFrees": "{slot}: takes a piece from {owner} · frees the piece worn now",
  "equipPlan.markRefused": "{slot}: {reason}",
  "equipPlan.markNotReached": "{slot}: not reached",
  "equipPlan.cantBeEquipped": "Can't be equipped",
  // One member's row: the sub-line under their name.
  "equipPlan.checkingRow": "Checking…",
  "equipPlan.rowMoved": "{landed} of {total} moved",
  "equipPlan.rowRefused": "{count} {count|one:piece|other:pieces} can't be equipped",
  "equipPlan.rowCouldntCheck": "Couldn't be checked",
  "equipPlan.rowNothingToEquip": "Nothing to equip",
  "equipPlan.rowAlreadyEquipped": "Already equipped",
  "equipPlan.rowEquipping": "Equipping…",
  "equipPlan.rowMoves": "{count} {count|one:piece moves|other:pieces move}",
  // The game answered nothing at all for a member.
  "equipPlan.noPlanCameBack": "The game didn't answer",
  // Where the batch stopped.
  "equipPlan.gearMid": "gear",
  "equipPlan.pieceMid": "piece",
  "equipPlan.stoppedAtSlot": "Stopped at {champion}'s {slot}: {error}",
  "equipPlan.stoppedAt": "Stopped at {champion}: {error}.",
  // The headline, per phase.
  "equipPlan.checkingHeadline": "Checking what would move…",
  "equipPlan.equipping": "Equipping — {done} of {total} {total|one:piece|other:pieces} moved…",
  "equipPlan.moved": "{done} of {total} {total|one:piece|other:pieces} moved",
  "equipPlan.wouldMove": "{pieces} {pieces|one:piece|other:pieces} would move",
  "equipPlan.wouldMoveAcross":
    "{pieces} {pieces|one:piece|other:pieces} would move across {champions} {champions|one:champion|other:champions}",
  // The header alerts.
  // One line per distinct reason: a full vault fails every member the same
  // way, and naming the reason once per champion buried the dialog.
  "equipPlan.couldntCheck":
    "{count} {count|one:champion|other:champions} couldn't be checked: {error}",
  // Kept as its own key: a slot that failed on its own reads differently from
  // one named with its champion in a batch.
  "equipPlan.slotError": "{slot} — {error}",
  "equipPlan.whoseSlotError": "{champion}'s {slot} — {error}",
  "equipPlan.refused": "{count} {count|one:piece|other:pieces} can't be equipped: {names}",
  "equipPlan.dupes":
    "{count} {count|one:piece|other:pieces} named twice {count|one:goes|other:go} to the first champion.",
  "equipPlan.nothingMovesMulti": "Everyone already wears these pieces.",
  "equipPlan.nothingMovesSingle": "This gear is already equipped.",
  // How far down the member list a walk is, under the headline's count of
  // pieces.
  // A batch run's progress strip (equip walk, upgrade run): how far, what is
  // being written NOW, and the link back to it once the list scrolled away.
  "run.doneCount": "{done} of {total} done",
  "run.now": "Now",
  // Nothing in flight: before the run starts, between pieces, once it ended.
  "run.nowIdle": "—",
  "run.show": "Show",
  "run.showNowAria": "Scroll to what is being changed now",
  "run.landed": "✓ {count}",
  "run.failed": "· {count} failed",
  "run.settledShareNoneMid": "none",
  "run.settledShareUnderMid": "under 0.01%",
  "run.settledShareAlmostAllMid": "almost all",
  // The verbs.
  "equipPlan.checking": "Checking…",
  "equipPlan.equippingAction": "Equipping…",
  "equipPlan.equip": "Equip",
  // A batch's Equip button becomes this while the walk writes. It ends the
  // walk between batch calls (8 champions each): the call in flight is
  // already moving in game and cannot be recalled.
  "equipPlan.stop": "Stop",
  "equipPlan.stopping": "Stopping…",
  "equipPlan.recheckResume": "Check and resume",
  // The offer beside the verbs: put the gear on AND record it as what the
  // team wears. Off unless asked for — equipping to try something is not the
  // same as settling it. Short, because it shares the footer with the verbs.
  "equipPlan.alsoSaveToTeam": "Save to team",
  // Before the walk this records the gear the dialog is proposing; after one,
  // what actually went on. One sentence for both, because from the user's
  // side it is the same act: the gear on screen becomes the team's.
  "equipPlan.alsoSaveToTeamTip": "Becomes {name}'s saved gear.",
  // Pressed. The press stays so the fact is on screen, and says it is done.
  "equipPlan.savedToTeam": "Saved",
  "equipPlan.savedToTeamTip": "{name} now remembers this gear.",

  // ── Filter controls (src/filters/controls.tsx) ───────────────────────────
  "filterCtl.anyMid": "any",
  "filterCtl.anyStat": "Any stat",
  "filterCtl.lastOneStays": "At least one has to stay shown",

  // A range chip, one whole key per shape. {what} is the dimension's own
  // prefix ("Lv"), already translated by the caller.
  "filterCtl.rangeExact": "{what} {n}",
  "filterCtl.rangeAtMost": "{what} ≤ {n}",
  "filterCtl.rangeAtLeast": "{what} ≥ {n}",
  "filterCtl.rangeBetween": "{what} {from}–{to}",

  // The stat-demand toggles. The gesture line teaches an invisible
  // right-click, so it says the whole thing.
  "filterCtl.statExcluded": "Excluded · right-click to allow it again",
  "filterCtl.statRequired": "Required · click again to drop",
  "filterCtl.statGesture": "Click: must have · right-click: must not have",
  // A stat's right-click menu.
  "filterCtl.mustHave": "Must have",
  "filterCtl.mustNotHave": "Must not have",
  "filterCtl.allStatsTip": "All required stats",
  "filterCtl.anyStatTip": "Any required stat",
  "filterCtl.allOfThem": "All of them",
  "filterCtl.combine": "Which required stats a piece needs",
  "filterCtl.anyOfThem": "Any of them",

  // How a demand chip is put together. The stat names are the game's own
  // (SSOT #1); every joint between them is ours.
  "filterCtl.joinAnd": " + ",
  "filterCtl.joinOr": " or ",
  "filterCtl.joinList": ", ",
  "filterCtl.joinParts": " · ",
  "filterCtl.notTheseMid": "not {stats}",

  // Roll counts.
  "filterCtl.neverRolled": "Never rolled",
  "filterCtl.rolls": "{n} {n|one:roll|other:rolls}",
  "filterCtl.anyStatRollsMid": "any stat {counts}",
  "filterCtl.statRolls": "{stat} {counts}",

  // ── Saved filters (src/filters/presets.tsx) ──────────────────────────────
  // A filter kept under a name, put back on with one click.
  "savedFilter.deleteTitle": "Delete this saved filter?",
  "savedFilter.deleteDetail": "The filter on screen stays.",
  "savedFilter.named": "Saved filter {name}",
  "savedFilter.onTakeItBackOff": "On — click to turn it off",
  "savedFilter.adds": "Adds {n} {n|one:filter|other:filters}",
  "savedFilter.saveAs": "Save as…",
  "savedFilter.nothingFiltered": "Nothing is filtered right now",
  "savedFilter.keeps": "Saves the {n} {n|one:filter|other:filters} that {n|one:is|other:are} on",
  "savedFilter.noneYet": "No saved filters yet",
  "savedFilter.noneYetHint": "Narrow a list, then save it under a name",
  "savedFilter.notApplicable": "Nothing in it fits this list",
  // The saved-filter row's own line. The TAG used to be spliced onto the end
  // of each of these; it has its own column on the shared row now, so the
  // line says what the filter IS and nothing else.
  "savedFilter.on": "On — click to turn it off",
  "savedFilter.count": "{n} {n|one:filter|other:filters}",
  "savedFilter.manage": "Manage…",
  "savedFilter.manageWhat": "Rename, pin, reorder, delete",

  // Naming what is being saved.
  "savedFilter.nameLabel": "Name",
  "savedFilter.overwritesExisting": "Overwrites the existing {name}.",
  "savedFilter.holds": "Saves the {n} {n|one:filter|other:filters} that {n|one:is|other:are} on.",
  "savedFilter.overwrite": "Overwrite",

  // The rare work: rename, pin, reorder, delete.
  "savedFilter.manageTitle": "Saved filters",
  "savedFilter.unpin": "Unpin",
  "savedFilter.pinToBar": "Pin to the filter bar",
  "savedFilter.pinWhy": "One click to turn it on or off",
  "savedFilter.unpinNamed": "Unpin {name}",
  "savedFilter.pinNamed": "Pin {name}",
  "savedFilter.moveUpNamed": "Move {name} up",
  "savedFilter.moveDownNamed": "Move {name} down",
  "savedFilter.deleteNamed": "Delete {name}",

  // ── App state: what the shell reports while it works (src/state.tsx) ─────
  "appState.syncFailed": "Sync failed: {error}",

  // A team's run — its progress line: what was fielded, then turn by turn.
  "battleRun.starting": "Starting…",
  "battleRun.joinedInProgress": "Playing the battle already running",
  "battleRun.fightingAgain": "Fighting again",
  "battleRun.fighting": "Fighting with {n} {n|one:champion|other:champions}",
  "battleRun.fightingMissing":
    "Fighting with {n} {n|one:champion|other:champions} (no copy of {missing})",
  "battleRun.missingJoin": ", ",
  "battleRun.waitingToStart": "Waiting for the battle to start…",
  "battleRun.waitingForGame": "The game is playing this one…",
  "battleRun.opened": "{detail} · team picked",
  "battleRun.won": "Won",
  "battleRun.lost": "Lost",
  "battleRun.retrying": "{result} · retry by the goal · try {n}",
  "battleRun.aheadBattleGoal": "Pre-played: this battle would be retried. The app gives up now.",
  "battleRun.aheadNoVerdict": "The battle could not be pre-played. No turn was played.",
  "battleRun.logPlanGiveUp": "{name}: the battle plan gives up. The app gave up the battle.",
  "battleRun.logPlanGiveUpMissed": "{name}: the battle plan gives up. Giving up failed. {detail}",
  "battleRun.logPlanGiveUpRefused":
    "{name}: the battle plan gives up, but the game refused a give-up before. The battle goes on.",
  "battleRun.logGiveUpMissed":
    "The give-up did not work. The game's Auto plays this one turn instead.",
  "battleRun.logPlayedAhead": "{name}: the turn is played as it was pre-played.",
  "battleRun.logCast": "{name} casts {skill} on {target}. {detail}",
  "battleRun.logCastRefused":
    "The game does not allow {skill} on {target} now. Best move looks for another move.",
  "battleRun.logCastMissed": "The cast did not work. The game's Auto plays this one turn instead.",
  "battleRun.logAuto": "{name}: the game's Auto plays this turn. {detail}",
  "battleRun.logAutoRest": "{name}: the game's Auto plays the rest of the battle.",
  "battleRun.logNotInPlan": "{name} is not in the battle plan. The game plays this turn. {detail}",
  "battleRun.logBestFailed":
    "{name}: Best move could not try the skills. The game's Auto plays this turn.",
  // `moves` is each skill tried, its target and its score, as data.
  "battleRun.logBestTried": "{name}: Best move tried {moves}",
  "battleRun.logIllegalTarget": "{name}: {target} cannot be a target of this skill.",
  // A move's second line: what the plan or the battle goal said on that turn.
  // `detail` is the game's own account of the write and stays as it came.
  "decision.cast": "Planned: {skill}. Another skill was cast instead.",
  "decision.castAt": "Planned: {skill} on {target}. Another skill was cast instead.",
  "decision.planGiveUp": "Plan: give up",
  "decision.nothingFired": "No skill priority could fire this turn. The app uses Auto for it.",
  "decision.notInPlan": "This champion is not in the plan. The app uses Auto for their turn.",
  "decision.battleGoalGiveUp": "The goal rule {rule} was met. The app gives up.",
  "decision.battleGoalGiveUpMissed": "The goal rule {rule} was met. Giving up failed. {detail}",
  "decision.aheadGiveUp": "Pre-played, the goal would not be met. The app gives up.",
  "decision.aheadGiveUpMissed": "Pre-played, the goal would not be met. Giving up failed. {detail}",
  // What re-entering the place did — or why it could not, in which case the
  // run falls back to opening the place and waiting for the picker. `detail`
  // is the backend's own account of the write path and stays untranslated:
  // it is evidence, not prose.
  "battleRun.reentered": "Entered again: {detail}",
  "battleRun.budgetSpent": "{result} · retries used up ({n})",
  "battleRun.stopped": "{result} · the goal says stop",
  "battleRun.stoppedMisses": "Stopped — {n} missed {n|one:goal|other:goals} in a row",
  "battleRun.outOf": "Stopped: {have} of {need} {resource}",
  "battleRun.stoppedByYou": "Stopped after this one",
  "battleRun.nextBattle": "{result} · battle {n} of {total} next",
  "battleRun.nextBattleOpen": "{result} · battle {n} next",
  "battleRun.fightOver": "The battle is over",
  "battleRun.neverStarted": "No battle started",
  "battleRun.gameSilent":
    "Stopped: the game did not answer for {seconds} {seconds|one:second|other:seconds}",
  "battleRun.stalled":
    "Stopped: the battle the game played showed no progress for {minutes} {minutes|one:minute|other:minutes}",
  "battleRun.stillOn": "The battle is still on · playing on",
  "battleRun.noPicker": "Open the team picker in the game first",
  "battleRun.noPlace": "Nothing to enter again · the team has no place",
  "battleRun.tooMany":
    "This stage takes {room} {room|one:champion|other:champions}. The team has {n}.",
  "battleRun.noteWith": "{fielded} · {message}",
  // THE BATTLE SCREEN'S RUN PARTS (option A): the team subject in the top
  // bar, the ◆ Run card on the right (label · value rows and one split
  // press), and the ◆ Record card under it while a run plays and after.
  // ── The Record card's Now mark, tries and what happened (`runStepWords`) ──────────
  // One line per step — what the mark's glyph says in its hover.
  "runStep.pausedLine": "Paused at your turn",
  "runStep.openingLine": "Opening the place in the game",
  "runStep.reenteringLine": "Opening the place again (try {n})",
  "runStep.gapLine": "Waiting out the time between battles",
  "runStep.startingLine": "Starting with {n} {n|one:champion|other:champions}",
  "runStep.waitingStartLine": "Waiting for the battle to start",
  "runStep.aheadLine": "Playing the battle ahead to its end",
  "runStep.searchingLine": "Looking for better skill casts",
  "runStep.aheadMoves": "{n} {n|one:turn|other:turns} so far",
  "runStep.aheadEta": "{n} {n|one:turn|other:turns} so far. ≈ {span} to go.",
  "runStep.playingLine": "Playing turn {turn} by the plan",
  "runStep.gamePlaysLine": "The game is playing this one",
  "runStep.waitingResultLine": "Waiting for the result",
  "runStep.acceptingLine": "Accepting the result",
  "runStep.autoTurnLine": "The game's Auto is playing turn {turn}",
  "runTry.label": "Tries",
  // The hovers of the try rows' glyphs: what each number counts.
  "runTry.all": "Tries so far",
  "runTry.gaveUpTurn": "Given up on turn",
  "runTry.trials": "Trials done",
  "runTry.listTitle": "Last tries",
  "runTry.dotAsked": "The goal asks: {asked}. This try: {reached}.",
  "runTry.dotFree": "The goal does not ask for it. This try: {reached}.",
  "runTry.dotTier": "{tier} done",
  "runTry.dotWhole": "The whole chain",
  "runTry.dotProgress": "{n}% progress",
  "runTry.dotNone": "Nothing done",
  "runTry.colWhen": "When",
  "runTry.colDamage": "Damage",
  "runTry.colPerTurn": "Per turn",
  "runTry.colTrials": "Trials",
  "runTry.colTurn": "Turn",
  "runTry.colAnswer": "Battle goal",
  // A try's battle goal: the marks in its row, and the hover card of each.
  "runTry.shortSkillPriority": "S{n}",
  "runTry.earlyPlan": "Battle plan",
  "runTry.earlyPlanTip": "A give up step of the battle plan ended the battle.",
  "runTry.unreadTip": "The result was not read, so the app retried.",
  "runTry.cardNot": "None of these:",
  "runTry.cardAction": "→ {action}",
  "runTry.predictedTip": "Pre-played: what pre-play found for this battle.",
  "runTry.found": "Found skill casts",
  "runTry.foundTip": "Better than the battle plan's own.",
  "runTry.notFound": "Nothing better found",
  "runTry.betterMissed": "Better skill casts, goal missed",
  "runTry.gain": "+{pct}%",
  "runTry.gainTimes": "×{x}",
  "runTry.gainLabel": "Gain over your battle plan",
  "runTry.searching": "Searching",
  "runTry.playing": "Playing",
  "runTry.prePlaying": "Pre-playing",
  "runTry.searchingAt":
    "Trying skill casts on turn {turn}, {back} of {reach} {reach|one:turn|other:turns} back.",
  "runTry.searchingBack": "{back}/{reach}",
  "runTry.searchChanged":
    "{n} skill {n|one:cast|other:casts} changed before {at}, turns {from} to {to}.",
  "runTry.searchChangedEnd":
    "{n} skill {n|one:cast|other:casts} changed before the result screen, turns {from} to {to}.",
  "runTry.searchOverruled": "They overruled: {what}.",
  "runTry.searchFurthest": "Furthest change: {back} of {reach} {reach|one:turn|other:turns} back.",
  "runTry.searchAtLimit": "That is the limit. More turns back may find more.",
  "runTry.searchNothing": "Nothing better within {reach} {reach|one:turn|other:turns} back.",
  "runTry.damage": "Damage dealt",
  // What decided the tries most often: a skill priority by its number on the Skill priorities
  // card, a rule by its number on the Battle goal card.
  "runTry.mostBy": "Most often by",
  "runTry.gaveUpBy": "Given up most by",
  "runTry.atEndBy": "At the end, most by",
  "runTry.byTimes": "{what} · {n}×",
  "runTry.bySkillPriority": "Skill priority {n}",
  "runTry.byRule": "Goal rule {n}",
  "runTry.byNone": "No goal rule",
  "runTry.byUnread": "Result not read",
  "runTry.byGone": "No longer there",
  "stat.lowest": "Lowest",
  "stat.median": "Median",
  "stat.highest": "Highest",
  "runTry.gaveUp": "Given up early",
  "runTry.gaveUpWhy": "Given up · {why}",
  "runTry.gaveUpOn": "Given up on turn {turn} · {why}",
  "runTry.retried": "Played out, retried · {why}",
  "runTry.playedOut": "Played out",
  "runTry.playedOutLast": "Played out",
  "runTry.playedOutTurns": "Played out · {n} {n|one:turn|other:turns}",
  "runEnd.metOnTry": "Goal met on try {n}",
  "runEnd.accepted": "The game counted the result.",
  "runEnd.notAccepted":
    "The last result is still on the game's screen. The app did not accept it, so its key is not spent.",
  "runEnd.byYou": "Stopped by you",
  "runEnd.byLimit": "Ended by a limit",
  "runEnd.battleGoalStop": "The goal said stop",
  "runEnd.retriesUsed": "Retries used up ({n})",
  "runEnd.misses": "{n} missed {n|one:goal|other:goals} in a row",
  "runEnd.outOf": "{have} of {need} {resource}",
  "battleRun.console": "Run",
  "battleRun.cardTip": "Plays the team this many times.",
  "battleRun.record": "Record",
  "battleRun.pickTeam": "Pick a team",
  "battleRun.pickTeamFirst": "Pick a team first",
  "battleRun.teamSubject": "Team: {team}",
  "battleRun.team": "Team",
  "battleRun.playsWho": "{team} · {where}",
  "battleRun.pickerDiffers": "The game's team picker has other champions.",
  "battleRun.fieldHere": "Put this team on the team picker",
  // Equip team beside the Team row: shown only while some champion Play
  // fields wears other gear than the team saved, so the hover says what it
  // fixes rather than counting them.
  "battleRun.equipDrifted":
    "Some of these champions wear other gear. This puts the team's saved gear back on.",
  "battleRun.equipInBattle": "Not during a battle.",
  "battleRun.placeElsewhere": "{place} is used at {here}",
  "battleRun.gameTeamStays": "The team in the game stays on the team picker it is on.",
  "battleRun.busy": "A team is playing",
  "battleRun.hereMark": "Saved for this place",
  "battleRun.hereMarkTip": "Plays at the place where the game's team picker is open.",
  "battleRun.cannotFight": "The team needs a place and members. Set them on the “{page}” page.",
  "battleRun.gameTeam": "Team in the game",
  "battleRun.saveAsTeamDetail": "Saves these champions and this place as a team",
  "battleRun.saveAsTeamNoPlace": "These champions have no place to fight yet",
  "battleRun.noTeamsDetail": "Make one on the “{page}” page.",
  "battleRun.place": "Place",
  "battleRun.placeRetriesLabel": "Place · retries",
  "battleRun.placeRetries": "{place} · {retries}",
  "battleRun.play": "Play",
  "battleRun.playHere": "Play here",
  "battleRun.playHereDetail": "The team picker the game has open",
  "battleRun.playAtPlace": "Go there and play",
  "battleRun.playAtPlaceDetail": "Opens {place} in the game first",
  "battleRun.otherWays": "Other ways to play",
  "battleRun.thisRun": "This run",
  "battleRun.joinWith": "Join with {team}",
  "battleRun.joinNotFighting": "Its champions are not the ones fighting",
  "battleRun.playedByHand": "Played by hand",
  "battleRun.autoOffDetail": "Turns the game's Auto off.\nYour next turn waits for you.",
  "battleRun.joinDetail": "The team's battle plan takes over the battle that is running",
  "battleRun.useHereNoPicker": "Open the game's champion picker first",
  "battleRun.leavePickerTitle": "Leave the team picker you opened?",
  "battleRun.leavePickerDetail": "The game moves to {place}.",
  "battleRun.times": "Times",
  "battleRun.retries": "Retries",
  "battleRun.timesUntilStopped": "0 = until you stop it",
  "battleRun.costAmount": "{n} {resource}",
  "battleRun.costJoin": " + ",
  "battleRun.costPerBattle": "One battle: {cost}",
  "battleRun.costLaterWin": "Won before: {cost}",
  "battleRun.costLaterFree": "Won before: free",
  "battleRun.costFree": "One battle: free",
  "battleRun.costUnread": "The game's team picker shows the price",
  "battleRun.finish": "Finish",
  "battleRun.finishTip": "Plays this battle to its end without retries, then stops.",
  "battleRun.finishCostStart": "Its {cost} is already spent",
  "battleRun.finishCostWin": "A win takes {cost}",
  "battleRun.finishCostWinSpent": "A win takes {cost}. Its {spent} is already spent.",
  "battleRun.finishCostAccept": "A met goal is accepted and spends {cost}",
  "battleRun.finishCostFinish": "The game takes {cost} when it ends",
  "battleRun.stop": "Stop",
  "battleRun.stopTip": "Gives up now and accepts nothing",
  "battleRun.stopKeptWin": "Gives up now. A give-up is no win: {cost} kept.",
  "battleRun.stopKeptWinSpent":
    "Gives up now.\nA give-up is no win: {cost} kept. Its {spent} was spent at the start.",
  "battleRun.stopKeptAccept": "Gives up now and accepts nothing: {cost} kept",
  "battleRun.stopSpent": "Gives up now. Its {cost} was spent at the start.",
  "battleRun.stopCloseGame": "Closes the game before the battle ends: {cost} kept",
  "battleRun.stopFailed": "Stop did not finish: {detail}",
  "battleRun.closeGame": "Close the game",
  "battleRun.closeGameTitle": "Close the game to keep the key?",
  "battleRun.closeGameDetail":
    "A Demon Lord battle that ends takes its key, win or lose.\nClosing the game now keeps it and starts the game again.",
  "battleRun.costAtStart": "Taken when a battle starts, retries too",
  "battleRun.costOnWin": "Taken only for a victory",
  "battleRun.costOnWinSpent": "{spent} is taken for every battle.\nThe rest only for a victory.",
  "battleRun.costOnAccept": "Taken only when the result is accepted.\nA retry or a stop keeps it.",
  "battleRun.costAtFinish": "Taken when a battle ends, retries too.\nThe result cannot be refused.",
  "battleRun.costSuperRaid": "Super Raid doubles it",
  "battleRun.costHave": "You have {n} {resource}",
  "battleRun.stopAfterMisses": "Stop after misses",
  "battleRun.stopAfterNever": "A miss is an unmet goal. Without a goal, it is a loss.\n0 = never.",
  "battleRun.progress": "{done} of {total}",
  "battleRun.progressOpen": "{done} so far",
  "battleRun.pause": "Pause",
  "battleRun.pauseDetail": "The app does nothing more in the game until “{resume}”",
  "battleRun.resume": "Resume",
  "battleRun.resumeDetail": "Plays the turn that is waiting",
  "battleRun.tallyLabel": "Won · lost",
  "battleRun.tally": "{won} won · {lost} lost",
  "battleRun.tallyUnknown": "{won} won · {lost} lost · {unknown} not seen",
  "battleRun.turnsPerBattle": "Turns per battle",
  "battleRun.turnsN": "{n} {n|one:turn|other:turns}",
  "battleRun.timePerBattle": "Time per battle",
  "battleRun.timeSoFar": "Time so far",
  "battleRun.searchBestPlan": "Best {best} · plan {plan}",
  "battleRun.searchPlaces": "{n} of {all} {all|one:turn|other:turns} tried",
  "battleRun.searchBest": "Best so far",
  "battleRun.searchBestOfPlan": "{best} · plan {plan}",
  "battleRun.searchTried": "Turns tried",
  "battleRun.searchTriedValue": "{n} of {all} · {reach} {reach|one:turn|other:turns} back",
  "battleRun.searchTriedRange":
    "{n} of {all} · {near} to {reach} {reach|one:turn|other:turns} back",
  // The ⓘ of "Turns tried": what the search does, then what each number counts.
  "battleRun.searchTip":
    "Your battle plan misses the goal, so the app plays this battle again.\nAt your last turns before the miss, each skill cast plays to the end. The best one is kept.",
  "battleRun.searchTipCount":
    "The first number counts the turns done. The second counts all turns to try. It changes when a better line is found.",
  "battleRun.searchTipBack":
    "Turns back: which of your turns before the miss it tries. Set in “{setting}”. More finds more, but takes longer.",
  "battleRun.searchTipRow":
    "“{searching}” in “{tries}” shows the best damage so far. Its turn is the one tried now.",
  "battleRun.searchNow": "Now trying",
  "battleRun.searchNowTurn": "Turn {turn}",
  "battleRun.searchNowCast": "{i} of {of}",
  "battleRun.searchNowValue": "{champion} · turn {turn} · {i} of {of}",
  "battleRun.searchNowAtValue": "{champion} · turn {turn} · {i} of {of} · at turn {at}",
  "battleRun.searchStill": "Nothing new from the game for {span}.",
  "battleRun.searchReady": "Getting ready",
  "battleRun.searchChecking": "Pre-playing the best",
  "battleRun.searchPlays": "Battles played",
  "battleRun.searchPlayed": "{n} · {found} better",
  "battleRun.searchPlayedWhen": "{n} · {found} better · last {when}",
  "battleRun.searchAbout": "≈ {span}",
  "battleRun.playBest": "Play the best so far",
  "battleRun.playBestDetail":
    "Stops looking and plays the best skill casts found so far.\nThey may still miss the battle goal.",
  "battleRun.playBestAsked":
    "The app stops searching for skill casts. The best casts found are played next.",
  "battleRun.timeLeft": "Time left",
  "battleRun.spanSecs": "{n}s",
  "battleRun.spanMinsSecs": "{m}m {s}s",
  "battleRun.spanMins": "{m}m",
  "battleRun.spanHoursMins": "{h}h {m}m",
  // A clock that TICKS on screen (`clockLabel`): minutes and seconds always
  // two digits ({m} and {s} arrive padded), so its width holds until an hour
  // is added. Under an hour it reads `spanMinsSecs` with padded values.
  // `ageLabel` (a shown time's hover) reads it too, unpadded, past an hour.
  "battleRun.clockHoursMinsSecs": "{h}h {m}m {s}s",
  // The same clock as digits (`clockOfLabel`, prototype): {m} and {s} padded.
  "battleRun.clockDigits": "{m}:{s}",
  "battleRun.clockDigitsHours": "{h}:{m}:{s}",

  // ── Battle preview (src/fightPreview.tsx) ────────────────────────────────
  // The opponent, effect kinds and champion names are the game's own strings
  // (SSOT #1); every frame around them is ours.
  "preview.noLiveBattle": "No live battle.",
  "preview.noBattleBest": "No live battle. Best move picks its skill casts once the battle starts.",
  "preview.nobodyAlive": "Nobody on your side is alive.",
  "preview.championNotInBattle": "{champion} is not in this battle.",
  "preview.theChampion": "The champion",
  "preview.loading": "Loading the preview…",

  // A unit's hover card.
  "preview.dead": "Dead",
  "preview.dragToBind": "Drag onto a subject or target.",

  "gearDetail.rollGained": "Rolled: {was} → {now}.",

  // ── Gear statistics (src/gearStatsPanel.tsx) ─────────────────────────────
  "gearStats.title": "Gear statistics",
  "gearStats.open": "Gear statistics…",
  "gearStats.openDetail": "What the app's own upgrades cost and where the rolls landed.",
  "gearStats.empty": "Nothing yet. Only the app's own upgrades count.",
  "gearStats.silver": "Silver spent",
  "gearStats.upgrades": "Levels gained",
  "gearStats.failures": "Upgrades that gained nothing",
  "gearStats.whatLevelsCost": "What a level costs",
  "gearStats.levelRow": "+{level}",
  "gearStats.whereRollsLand": "Where the rolls land",
  "gearStats.allMilestones": "Every level",
  "gearStats.count": "Rolls",
  "gearStats.perLevel": "Silver per level, on average",
  "gearStats.reach": "From +0 to +{level}",
  "gearStats.reachGap": "Not every level on the way has been reached yet.",
  "gearStats.barTip": "Average: {silver} silver\nReached: {count}",
  "gearStats.notReached": "Not reached yet.",
  "gearStats.noRolls":
    "No rolls recorded yet. They are counted when the app takes a piece to +4, +8, +12 or +16.",
  "gearStats.cell": "{slot}, {stat}",
  "gearStats.cellTip": "{count} of {total} {total|one:roll|other:rolls} ({share})",
  "gearStats.rowsNote":
    "Each row adds up to 100%: the share of that slot's rolls each stat got. An upgrade past several of these levels at once counts only under “{all}”.",

  // ── The upgrade run (src/upgradeRun.tsx) ─────────────────────────────────
  "upgradeRun.open": "Upgrade…",
  "upgradeRun.title": "Upgrade run",
  "upgradeRun.target": "Upgrade to level",
  "upgradeRun.targetAria": "Level to reach",
  "upgradeRun.tally": "{run} in run · {done} already there · {held} kept back",
  "upgradeRun.tallySell":
    "{run} in run · {sold} sold first · {done} already there · {held} kept back",
  "upgradeRun.mode": "Run",
  "upgradeRun.modeKeep": "Upgrade only",
  "upgradeRun.modeKeepTip": "Every piece goes up to the level. Nothing is sold.",
  "upgradeRun.stopAt": "{event}: stop at",
  "upgradeRun.stopNow": "{points} {points|one:point|other:points} right now",
  "upgradeRun.stopAtAria": "Stop at points in {event}",
  "upgradeRun.stopNever": "No stop",
  "upgradeRun.stopPoints": "{points} {points|one:point|other:points}",
  "upgradeRun.stopNoEvent": "No event pays points for upgrades now.",
  "upgradeRun.reached": "Stopped: {event} reached {points} {points|one:point|other:points}.",
  "upgradeRun.start": "Upgrade",
  "upgradeRun.stop": "Stop",
  "upgradeRun.bandRunning": "Upgrading…",
  // The strip's Now: the slot of the piece being upgraded and the levels it
  // crosses ("4 → 12").
  "upgradeRun.nowPiece": "{slot} · {levels}",
  "upgradeRun.spent": "{silver} silver spent · {levels} {levels|one:level|other:levels} gained",
  "upgradeRun.spentSold":
    "{silver} silver spent · {levels} {levels|one:level|other:levels} gained · {sold} {sold|one:piece|other:pieces} sold",
  "upgradeRun.round": "To +{level}: {done} of {total} done",
  "upgradeRun.stalled": "The last attempt failed. Do you have silver left?",
  "upgradeRun.bandPlanned": "{from} → {to}",
  "upgradeRun.bandDone": "Already there",
  "upgradeRun.bandTag": "Never upgrade",
  "upgradeRun.bandSold": "Sold",
  "upgradeRun.bandSellFirst": "Sold first",
  "upgradeRun.bandKeptBack": "Kept back",
  "upgradeRun.bandUnjudged": "Not judged yet",
  "upgradeRun.heldTitle": "Upgrade {count} kept {count|one:piece|other:pieces}?",
  "upgradeRun.heldLead": "The app would leave these alone.",
  "upgradeRun.upgradeAnyway": "Upgrade them anyway",
  "upgradeRun.sell": "Sell and upgrade",
  "upgradeRun.sellTip":
    "The sellfile is asked at +0, +{first}, +{second} and +{third} on the way. What it sells there is sold.\nThe other pieces go up to the level.",
  "upgradeRun.sellTitle": "Sell and upgrade?",
  "upgradeRun.sellDetail":
    "Each time the sellfile is asked, the pieces it sells are sold. A sale cannot be undone.",
  "upgradeRun.sellReport":
    "{sold} {sold|one:piece|other:pieces} sold for {silver} silver. {held} {held|one:piece|other:pieces} kept back.",

  // ── The champion card (src/champCard.tsx) ────────────────────────────────
  // The board's and the video's one renderer. Champion names, effect names
  // and stat abbreviations are the game's own (SSOT #1).
  "card.stacksLeft": "{n} left",
  "card.stacksOfLeft": "{n}/{of} left",
  "card.shieldAmount": "{shield} shield",
  "card.hpShare": "HP {hp}",
  "card.hpOf": "HP {hp} / {max}",
  "card.maxHpDestroyed": "−{n} max HP destroyed",
  "card.shieldPart": "+{n} {what}",
  "card.shieldPartTurns": "+{n} {what} ({turns})",
  "card.empower": " +{n}",
  "card.level": "Lv{n}",
  "card.effectiveHp": "Effective HP",
  "card.effectiveHpShields": "Effective HP (with shields)",
  "card.turnMeter": "Turn meter",
  "card.counterFires": "Counter: {n} of {of}. At {of}, the skill does what its text says.",
  "card.counterStops": "Counter: {n} of {of}. It stops counting at {of}.",
  "card.counterOn": "This counter belongs to a skill of {who}.",
  "card.destroyedTitle": "{stat} destroyed",
  "card.destroyedShare": "{pct} of the base {stat} ({base}) is destroyed until the round ends.",
  "card.destroyedPoints": "{n} {stat} is destroyed until the round ends.",
  "card.destroyedBy": "Skills in this battle that can destroy {stat}, each up to its own limit:",
  "card.destroyedUpTo": "Up to {at}",
  "card.destroyedNotDebuff": "{effect} is not part of this. It counts on its own.",
  "card.statDebuff": "A debuff that decreases {stat}",
  "card.grownTitle": "{stat} raised",
  "card.grownShare": "{pct} of the base {stat} ({base}) is added until the battle ends.",
  "card.grownPoints": "{n} {stat} is added until the battle ends.",
  "card.grownBy":
    "Skills of this champion that raise {stat} with each count, each up to its own limit:",
  "card.grownCount": "{n} of {of}",
  "card.moreEffects": "{count} more {count|one:effect|other:effects}",

  // ── The filter bar (src/components.tsx) ──────────────────────────────────
  "filterBar.everyOption": "Every filter for this list",
  "filterBar.everyOptionSaved": "All filters · right-click for saved filters",
  "filterBar.everyOptionSavedCount": "All filters · right-click for saved filters ({n})",
  // Sits among the active-filter chips, not on a toolbar — a separate key
  // from `common.clearAll`.
  "filterBar.clearAll": "Clear all",
  "filterBar.clear": "Clear filter",

  // The selection menu's hints.
  "select.hiddenMembers": "{hidden} of the {n} are filtered out. A tick selects them too.",
  "select.pickedOf": "{picked}/{n}",
  "select.headingCount": "{heading} · {n}",
  "select.filterSets": "Filter by name or champion",
  "select.clearRowTitle": "Clear {row}?",
  "select.clearRowConfirmDetail": "Every pick comes off this row.",

  // What the tags panel explains about itself.
  "tags.eyeHides": "The eye hides a tag from menus.",
  "tags.showNamed": "Show tag {label}",
  "tags.hideNamed": "Hide tag {label}",
  "tags.deleteNamed": "Delete tag {label}",

  // A pick chip's remove control. {label} is the pick's own name.
  "pick.remove": "Remove {label}",

  // The clipboard rows of a thing's menu (`RowMenu`).
  "clip.pasteAbove": "Paste above",
  "clip.pasteBelow": "Paste below",

  // Every thing's menu (`RowMenu`): the header's second line names what
  // holds the thing, and the last row opens that thing's menu instead.
  // {name} is the holder's own menu title ("IF skill priority 2").
  "menu.within": "In {name}",
  "menu.parent": "Menu of {name}",
  // Under a thing's own on/off: its siblings take the same state.
  "menu.offAll": "Turn all of them off",
  "menu.onAll": "Turn all of them on",
  // The keys beside a menu's clipboard and Delete rows.
  "menu.key.cut": "Ctrl+X",
  "menu.key.copy": "Ctrl+C",
  "menu.key.paste": "Ctrl+V",
  "menu.key.delete": "Del",

  // A share bar's segment hover — the stat label is the game's own.
  "shareBar.segment": "{label} — {percent}%",

  // Where a hover carries two thoughts, the joint between them is a key too.
  "filterCtl.detailAndCount": "{detail} · {count}",
  "filterCtl.detailAndGesture": "{detail} · {gesture}",

  // A collection's count line. The noun arrives plural whatever the count.
  "collection.all": "{total} {noun}",
  "collection.some": "{shown} of {total} {noun}",
  "collection.grouped": "{head} in {groups} {groups|one:group|other:groups}",

  "backend.dropIsFolder": "That's a folder.",
  "backend.dropUnknownKind": "This file doesn't say what it is.",
  "backend.dropUnsupported": "This app can't open this kind of file.",
  "backend.profileNoStorage": "Nowhere to save your work on this PC.",
  "backend.archiveNone": "Nowhere to keep recorded battles on this PC.",
  "backend.archiveBattleGone": "That battle is no longer in the archive.",
  "backend.profileNoFolderSet": "No backup folder yet. Pick one in Settings.",
  "backend.profileAccountEmpty": "The sync returned no account data.",
  "backend.profileTagsWriteFailed": "Couldn't save the cleaned tags: {error}",

  // ── Messages the Rust backend produces ───────────────────────────────────
  // The backend cannot call this layer, so it returns a KEY plus its values
  // (shared/app-messages.json) and `uiMsg()` renders it here. `npm run
  // check:messages` fails the build if a key is missing or its placeholders
  // drifted from the spec's.
  "backend.profileCannotWrite": "Can't save here: {error}",
  "backend.takeOverOldRuns": "The old app is still open. Close it, then try again.",
  "backend.takeOverBusy": "Everything is already being copied",
  "backend.takeOverDiskFull":
    "Not enough free disk space for the copy. Free some up, then try again.",
  "backend.takeOverFailed": "The copy failed. The old app is unchanged. {error}",
  "backend.takeOverNothing": "The old app left nothing on this PC",
  "takeOver.title": "{app} found {old} on this PC",
  "takeOver.body":
    "{old} is now called {app}. Your settings, teams, battles and everything else can come along.",
  "takeOver.removeOld": "Then remove the old {old} and its files",
  "takeOver.take": "Take it over",
  "takeOver.fresh": "Start fresh",
  "takeOver.retry": "Try again",
  "takeOver.copying": "Copying… {pct}%",
  "takeOver.restarts": "The app restarts by itself when this is done.",
  "agentAsk.app.installUpdate":
    "Install version {version} of the app? It closes and starts again once nothing is running.",
  "agentAsk.app.takeOver": "Bring everything over from {old} and restart the app?",
  "agentAsk.app.takeOverRemove":
    "Bring everything over from {old}, restart the app and remove {old} from this PC?",
  "backend.teamNoneOnAccount": "None of this team's champions are on the account: {names}",
  "backend.fileUnreadable": "Couldn't read {path}: {error}",
  "backend.fileNotBackup": "This isn't a backup file: {error}",
  "backend.fileNotTeam": "This isn't a team file: {error}",
  "backend.fileNotAccount": "This isn't an account file: {error}",
  "backend.accountFileDamaged": "This account file is damaged. Ask for a new one.",
  "backend.accountAlreadyHere": "This account is already in your app. A file can't replace it.",
  "backend.accountFilesGone": "These files are no longer there.",
  "backend.fileTooNew":
    "A newer version of the app wrote this file. Update the app on this PC first.",
  // wording-allow: the dev-only start choice keeps its real name
  "backend.attachNeedsNormalStart":
    "Attaching works only with the Normal start. Doorstop loads when the game starts.",
  "backend.updateCheckFailed": "Couldn't ask for a newer version. Does this PC have internet?",
  "backend.updateDownloadFailed": "Couldn't load the new version. Try again.",
  "backend.updateInstallFailed": "Couldn't install the new version. Try again.",
  "backend.updateGone": "There is no new version to install. Check again.",
  "backend.pathNoGameExe": "No {exe} in this folder",
  "backend.summonsGameCounts": "The game keeps this count itself",
  "backend.pathNoGameInstall": "Couldn't find the game under {where}",
  "backend.pathNoLauncher": "{exe} is not here",
  "backend.bridgePortTaken": "Port {port} is taken. Pick another one in Settings.",
  "backend.agentPortTaken": "Port {port} is taken. Pick another one in Settings.",
  "backend.agentNoWindow": "The app's own window didn't answer. Is it open?",
  "backend.equipNoRoomArtifacts":
    "There is no room for unequipped artifacts. Free {free} {free|one:slot|other:slots}.",
  "backend.equipNoRoomAccessories":
    "There is no room for unequipped accessories. Free {free} {free|one:slot|other:slots}.",
  "backend.resultNotAccepted": "A battle result is waiting in the game. Accept it first.",
  "backend.openArena": "Opened the Arena. Pick an enemy in the game.",
  "backend.openDungeonPickStage": "Opened {region}. Pick stage {stage} in the game.",
  "backend.openDungeonReady": "Opened {region} stage {stage}. Pick the team.",
  "backend.openDungeonNoRow":
    "Opened {region}. Stage {stage} isn't on its list. Pick it in the game.",
  "backend.openBossPickTier": "Opened {boss}. Pick {difficulty} in the game.",
  "backend.openBossOtherScreen":
    "Another boss's screen is open. Close it and open {boss} {difficulty}.",
  "backend.openBossNoRow": "Opened {boss}. {difficulty} isn't on its screen. Pick it in the game.",
  "backend.openTierReady": "Opened {place} {difficulty}. Pick the team.",
  "backend.openAreaNoStage": "Opened nothing. {region} needs a stage.",
  "backend.openAreaPickStage": "Opened {region} {difficulty}. Pick the stage in the game.",
  "backend.openAreaNoScreen":
    "Opened {region} {difficulty}. Its screen didn't come up. Pick the stage in the game.",
  "backend.openTowerReady": "Opened Doom Tower {difficulty} floor {floor}. Pick the team.",
  "backend.openTowerDifficulty":
    "The tower map shows another difficulty. Set {difficulty} for floor {floor} in the game.",
  "backend.openTowerNoFloor":
    "Doom Tower {difficulty} floor {floor} is not on the map. Pick it in the game.",
  "backend.openAreaNoRow": "Opened {region} on another difficulty. Pick the stage in the game.",
  "backend.openCityDifficulty":
    "The Cursed City map shows another difficulty. Set {difficulty} in the game.",
  "backend.openCityNoStage": "{region} {stage} is not on the Cursed City map. Pick it in the game.",
  "backend.openForestReady": "Opened Grim Forest {difficulty}",
  "backend.openForestDifficulty":
    "The Grim Forest map shows another difficulty. Set {difficulty} in the game.",
  "backend.openForestPopup": "The Grim Forest shows {view}. Close it in the game.",
  "backend.openForestDecks":
    "The Grim Forest needs its {difficulty} teams filled. Fill them in the game.",
  "backend.openForestNoSlot": "This Grim Forest stage is not on the map. Pick it in the game.",
  "backend.openForestLocked": "The final boss on Grim Forest {difficulty} needs every Grim Crown",
  "backend.restartFromResult": "Fighting again from the result screen",
  "backend.restartPressFailed": "Fight again on the result screen didn't work",
  "backend.restartOpeningPlace":
    "The result screen has no button to play again. The app opens the place instead.",
  "backend.restartReentered": "Re-entered {region} stage {stage}",
  "backend.restartNoStageId": "Can't find {region} stage {stage} to open it again",
  "backend.restartNotInList": "Stage {stage} isn't on {region}'s list",
  "backend.energyCapUnread": "The app could not read how much energy a flask gives",
  "backend.energyUnread": "The app could not read your energy. Nothing was bought.",
  "backend.energyItemGone": "The energy is no longer in the Inbox",
  "backend.energyWindowClosed": "The game's energy window did not open",
  "backend.energyRefillAsked":
    "The game opened its energy window instead of a battle. Close it in the game. Nothing was spent.",
  "backend.energyPriceUnread":
    "The app could not read the game's energy price. Nothing was bought.",
  "backend.energyNotSold": "The game sells no energy now",
  "backend.energyTooDear":
    "Energy costs {price} {price|one:gem|other:gems}. The run may spend {max}.",
  "backend.energyBuyNothingCame": "The purchase gave no energy. Look at the game.",
  "backend.inboxClaimNothingCame": "The Inbox claim gave nothing. Look at the game.",
  "backend.inboxResourceUnreadable":
    "The app could not read the account's {resource}. Nothing was claimed.",
  // wording-allow: Stop is the game's own button for a background battle.
  "backend.backgroundStopUnconfirmed":
    "The game never asked to confirm Stop. The run may still be going.",
  // wording-allow: Stop is the game's own button for a background battle.
  "backend.backgroundStopStillAsking": "The game kept asking to confirm Stop. Look at the game.",
  "backend.clanBossScreenNotOpen": "The Demon Lord screen did not open. Nothing was collected.",
  "backend.clanBossClaimNotReady": "A chest could not be claimed. Look at the game.",
  "backend.clanBossChestNotOpen": "The chest did not open. Look at the game.",
  "backend.clanBossChestStayed": "The chest window stayed open. Look at the game.",
  "backend.optNoAccount": "No account is synced yet. Sync with the game running.",
  "backend.optNoVault": "This account has no gear synced yet. Sync first.",
  "backend.optNotInRoster": "This champion is not in the synced roster. Sync first.",
  "backend.optNoCapture": "This champion has no stats synced yet. Start the game, then sync.",
  "backend.optNoAltCapture":
    "There are no stats for the other form yet. Sync with the game running.",
  "backend.optRunActive": "An Optimizer run is already going",
  "backend.damageSkillGone":
    "Damage: the skill you picked is no longer in this champion's kit. Pick again.",
  "backend.damageNoSkill": "Damage: this champion has no damaging skill",
  "backend.damageUnranked":
    "Damage: this skill can't be scored. Its row in the skill menu says why.",
  "backend.damageNoRotationSkill": "Damage: no skill in the rotation can be scored yet",
  "backend.damageFlatShieldEhp":
    "Damage: a flat shield can't be scored together with an eHP priority. Use the % of max HP shield instead.",
  "backend.equipNoChampions": "No champions to equip",
  "backend.equipNoPieces": "No gear to equip",
  "backend.equipInBackground":
    "This champion or the gear for this champion is in a background battle",
  "backend.otherAccount": "The game is not logged in to the account shown here",
  "backend.optSettingsUnreadable": "The Optimizer settings could not be read: {error}",
  "backend.optNoDamageScenario": "No damage scenario is set",
  "backend.optRunCrashed": "The Optimizer run stopped on an internal error: {error}",
  "backend.gameRefused": "The game refused this: {error}",
  "backend.gameOddAnswer": "The game sent an answer this app can't read: {error}",
  "backend.appInternal": "Something went wrong inside the app: {error}",
  "backend.shutdownLocked": "Windows is locked and refused the shutdown",
  "backend.gameNotRunning": "The game is not running",
  "backend.gameNoWindow": "The game has no window to show",
  "backend.modelNotHere":
    "This champion's 3D model isn't on this PC yet. Open the champion in the game once, then try again.",
  "backend.modelUnknown": "The app doesn't know this champion's 3D model yet",
  "backend.modelNoForm": "This champion has no second form",
  "backend.modelUnreadable": "The app can't read this champion's 3D model",
  "backend.gameFolderUnset": "No game folder found. Set it in Settings.",
  "backend.launcherMissing": "The game's launcher is not at {path}",
  "backend.launcherFailed": "The game's launcher would not start: {error}",
  "backend.connectionTimeout":
    "The game connection did not answer within {seconds} {seconds|one:second|other:seconds}",
  "backend.gameWindowTimeout":
    "The game window did not appear within {seconds} {seconds|one:second|other:seconds}",
  "backend.gameNotStarted": "The game is not running. Click “{start}” first.",
  "backend.gameUnclear":
    "Several games are open. The app cannot tell which one is meant. Close the others first.",
  "backend.accountNotInGame": "This account's game is not open. Start it first.",
  "backend.noFreePort":
    "The ports {from} to {to} are all taken. Pick another connection port in Settings.",
  "backend.startRunning": "Another game is being started. Wait until it is open.",
  "backend.startStopped": "The start was stopped",
  "backend.connectionStuck":
    "The game connection is loaded but not answering. Restart the game with “{start}”.",
  "backend.connectionLoadFailed": "The game connection could not be loaded: {error}",
  "backend.connectionFilesBroken": "The game connection files could not be set up: {error}",
  "backend.pickerNotOpen": "The game's champion picker is not open",
  "backend.pickerDidNotOpen": "The game's champion picker did not open",
  "backend.sellNothing": "No gear to sell",
  "backend.bundleMissing": "A file the app ships with is missing: {file} ({error})",
  "backend.sellfileEngineMissing":
    "The part of the app that reads sellfiles is missing. Reinstall the app.",
  "backend.sfcMissing": "The Sellfile Creator is not installed",
  "backend.sfcResetFailed": "Couldn't reach the Sellfile Creator to reset it: {error}",
  "backend.battleNotKept": "That battle is no longer among the recent ones",
  "backend.recordedBattleGone": "That recorded battle is gone",
  "backend.recordedBattleUnreadable": "That recorded battle can't be read: {error}",
  "backend.playAheadStale": "The battle moved on before this was pre-played",
  "backend.shadowNoKeptSetup": "No battle is kept to copy. Start the battle once first.",
  "backend.playAheadNoTurn": "Nobody is acting in this battle right now",
  "backend.playAheadNotActing": "Only the champion whose turn it is can be pre-played",
  "backend.playAheadNoTarget": "That target is not in this battle",
  "backend.agentCannotAsk": "This agent can't be asked a question",
  "backend.agentGone": "The agent went away",
  "backend.agentNoAnswer": "The agent did not answer",
  "backend.agentGameReadsOff": "“{reads}” is off in Settings",
  "backend.agentNoModel": "No model is set up. Add one in the chat's model menu.",
  "backend.screenshotWindowsOnly": "Screenshots work on Windows only",
  "backend.screenshotFailed": "The game window could not be read",
  "backend.chatBadId": "That is not a chat",
  "backend.gameNotLoggedIn": "The game is still at its sign-in screen. Sign in and sync.",
  "backend.altarDidNotOpen": "The game's Altar of Souls did not open",
  "backend.soulNotInCollection": "The game's Soul Collection does not hold this soul",
  "backend.champNotInAwaken": "The game's Awaken list does not hold this champion",
  "backend.relicGone": "Relic {id} is no longer in the game",
  "backend.relicLevelOutOfRange":
    "This relic goes from level {from} up to {top}. Level {target} is out of reach.",
  "backend.relicShortOfStarstones":
    "This costs {need} {need|one:Starstone|other:Starstones} and the account holds {have}",
  "backend.relicNotAtTopLevel": "A relic ranks up at level {top}. This one is at {level}.",
  "backend.relicAtTopRank": "This relic is already at the top rank",
  "backend.relicWrongItemCount":
    "This rank up takes {need} {need|one:relic|other:relics} or Basalt. It got {got}.",
  "backend.relicFoodUnfit": "Relic {id} cannot be used: it is {reason}",
  "backend.rankUpHeroGone": "Champion {id} is not on the account",
  "backend.rankUpAtTop": "This champion is already at rank 6",
  "backend.rankUpNotNext": "This champion is at rank {grade}, so the rank up goes to {next}",
  "backend.rankUpNotAtMaxLevel": "This champion is at level {level} and needs level {top} first",
  "backend.rankUpWrongCount":
    "This rank up takes {need} {need|one:champion|other:champions} or chickens. It got {got}.",
  "backend.rankUpMaterialUnfit": "Champion {id} cannot be used: it is {reason}",
  "backend.brewHeroGone": "Champion {id} is no longer in the account",
  "backend.brewAtTop": "This champion is already at level {top}, the top level of the rank",
  "backend.brewTooMany":
    "{count} {count|one:brew is|other:brews are} too many: {need} reach the rank's top level",
  "backend.brewShort": "This takes {need} {affinity} brews and the account holds {have}",
  "backend.barrelShort": "This takes {need} XP Barrels and the account holds {have}",
  "backend.brewDidNotChange": "The game did not take the brews",
  "backend.feedWasted":
    "{count} {count|one:champion is|other:champions are} too many: fewer reach the rank's top level",
  "backend.feedSilverShort":
    "Feeding these champions costs {need} silver and the account holds {have}",
  "backend.feedDidNotChange": "The game did not take the food champions",
  "backend.ascendNotNext": "This champion stands at ascension {now}: the next step is {next}",
  "backend.ascendRankLow": "Ascension {next} needs rank {rank} or more",
  "backend.ascendAtTop": "This champion cannot ascend any further",
  "backend.ascendShort": "The account holds too few potions for this ascension",
  "backend.ascendNotDriven": "The app cannot ascend champions in the game yet",
  "backend.ascendDidNotChange": "The game did not ascend the champion",
  "backend.rankUpChickensShort":
    "This rank up takes {need} ★{rank} chickens and the account holds {have}",
  "backend.rankUpSilverShort": "This rank up costs {need} silver and the account holds {have}",
  "backend.rankUpGearStayed": "The gear did not come off a champion to be used up",
  "backend.rankUpDidNotChange": "The game did not take the rank up",
  "backend.relicShortOfBasalt":
    "This needs {need} Basalt of rank {rank} and the account holds {have}",
  "backend.relicDidNotChange": "The game did not take it",
  "backend.relicStorageDidNotOpen": "The game's relic storage did not open",
  "backend.bgSettingsDidNotOpen": "The Multi-Battle settings did not open",
  "backend.bgDidNotStart": "The background run did not start",
  "backend.bgAlreadyRunning": "A background run is already going",
  "backend.bgStatusDidNotOpen": "The background battle's status did not open",
  "backend.clanBossUnknown": "No clan boss named {boss}",
  "backend.liveArenaDidNotOpen":
    "The Live Arena screen did not open. Close any open dialog and try again.",
  "backend.arenaDidNotOpen": "The arena screen did not open. Close any open dialog and try again.",
  "backend.arenaListPriceUnread":
    "The app couldn't read what a new enemy list costs. Nothing was bought.",
  "backend.arenaListTooDear":
    "A new enemy list costs more than {max} {max|one:gem|other:gems} ({price}). Nothing was bought.",
  "backend.arenaTokensUnread": "The app couldn't read the tokens. No refill was used.",
  "backend.arenaTokensLeft": "You still have tokens. No refill was used.",
  "backend.battleOnScreen": "A battle or a Live Arena match is on. The app does not leave it.",
  "backend.arenaNoTokenCounter": "The token counter is not on the arena screen",
  "backend.arenaRefillDidNotOpen": "The refill window did not open",
  "backend.arenaRefillKept":
    "The refill you have lasts {hours} more {hours|one:hour|other:hours}. The app kept it for later.",
  "backend.arenaRefillKeptUnread":
    "The app could not read when the refill you have runs out. It kept it for later.",
  "backend.arenaRefillNoneHeld": "You have no refill. None was bought.",
  "backend.arenaRefillTooDear":
    "A refill costs more than {max} {max|one:gem|other:gems} ({price}). Nothing was bought.",
  "backend.arenaRefillNotSold":
    "The game sells no refill now. Its daily limit may be used up. Nothing was bought.",
  "backend.arenaRefillPriceUnread":
    "The app couldn't read what a refill costs. Nothing was bought.",
  "backend.arenaRefillNoTokens": "The refill added no tokens. Look at the game.",
  "backend.arenaEnemyGone": "That enemy is no longer on the list",
  "backend.autoStayedOff": "Auto stayed off. The game is not playing the battle.",
  "backend.autoStayedOn": "Auto stayed on. The battle is playing itself.",
  "backend.championNotInGameList":
    "That champion is not in the game's champion list. Pick them in the game and try again.",
  "backend.championWouldNotSwitch": "The game would not switch to that champion",
  "backend.gearPanelDidNotOpen": "The champion's gear panel did not open. Is a champion picked?",
  "backend.fittingRoomLocked": "This account can't use the Fitting Room yet",
  "backend.fittingRoomDidNotOpen": "The Fitting Room would not open",
  "backend.fittingRoomDidNotClose": "The Fitting Room would not close",
  "backend.tryOnNothing": "No gear to try on",
  "backend.championScreenDidNotOpen": "The game would not open the champion screen",
  "backend.championScreenEmpty": "The champion screen showed no champion",
  "backend.presetManagerOpen":
    "The preset manager is still open in the game. Close it and try again.",
  "backend.dungeonDidNotOpen": "The {region} dungeon screen did not open",
  "backend.teamNotFilled":
    "The app couldn't fill the team in the game. Only {count} {count|one:champion|other:champions} got picked.",
  "backend.battleNoFinish": "The battle did not reach its end screen in time",
  "backend.resultAcceptFailed": "The result screen did not confirm",
  "backend.editTeamNoPicker": "Edit team on the result screen did not open the game's team picker",
  "backend.giveUpFailed": "Giving up did not stop the battle",
  "backend.giveUpNoHud": "No battle is running",
  "backend.giveUpStillUp":
    "The battle still ran {seconds} {seconds|one:second|other:seconds} later",
  "backend.resultOnScreen": "A quick battle's result is still on screen. Look at the game.",
  "backend.noChampionsToField": "No champions to put on the team",
  "backend.tagTeamCantPick":
    "The game doesn't let you pick {count} of these champions, so the battle wasn't started. Without them the others would end up in the wrong team.",
  "backend.hydraChampionsUsed": "{count} of these champions already fought the Hydra this rotation",
  "backend.startRefusedRelogged":
    "The game refused the start and signed in again. Start again once it's back.",
  "backend.startRefused":
    "The game refused the start: {title} {text}. Answer it in the game and start again.",
  "backend.messageBoxNone": "No message box is open in the game",
  "backend.messageBoxForbidden": "This app never clicks {label} in the game",
  "backend.gearTabWouldNotSwitch": "The game would not switch the gear tab",
  "backend.sellButtonDead": "The game's Sell button can't be clicked here",
  "backend.sellModeWouldNotStart": "The game's sell screen would not open",
  "backend.sellModeWouldNotEnd": "The game's sell screen would not close",
  "backend.sellShowEquipped": "The game would not show equipped gear",
  "backend.sellShowStorage": "The game would not show storage gear beside equipped gear",
  "backend.sellModeOn": "The game's sell screen is open. A click there ticks the piece.",
  "backend.pieceNotInTab": "That piece is not in this list. Inbox gear shows on the Inbox screen.",
  "backend.pieceDidNotOpen": "The game did not open the piece",
  "backend.pieceGone": "That piece is no longer in your gear",
  "backend.agentApiFailed": "The model's API did not answer: {error}",
  "backend.sellNotTicked": "The game did not tick it",
  "backend.tryOnNotPlaced": "The game did not put it in the Fitting Room",
  "backend.bridgeUnreachable": "The game isn't answering. Is it running?",
  "backend.placeNoDriver": "The app can't open this place yet. Start the battle in the game.",
  "backend.bridgeInstalled": "Game connection installed ({version}).",
  "backend.bridgeUpdated": "Updated the game connection ({version}).",
  "backend.bridgeNewerKnown":
    "Another copy of the app installed a newer game connection ({version}). Starting the game puts this app's in place.",
  "backend.bridgeNewerUnknown":
    "Another copy of the app installed a newer game connection. Starting the game puts this app's in place.",
  "backend.bridgeNoPlugin": "This build can't read the game: {error}",
  "backend.bridgeDeferred": "The update is installed the next time the game starts.",

  // ── Settings ─────────────────────────────────────────────────────────────
  "settings.appearance": "Language & appearance",
  "settings.navResources": "Show resources in the sidebar",
  "settings.theme": "Theme",
  "settings.themeLead":
    "The colors of the app's surfaces and text. Navy is the usual dark look, Dusk a softer dark, Parchment and Mist two light ones.",
  "settings.themeNavy": "Navy",
  "settings.themeDusk": "Dusk",
  "settings.themeParchment": "Parchment",
  "settings.themeMist": "Mist",
  "settings.colorBlind": "Color-blind colors",
  "settings.colorBlindLead":
    "These colors tell better from worse and a warning from an error. Pick a set your eyes tell apart.",
  "settings.colorBlindNormal": "Usual",
  "settings.colorBlindRedGreen": "Red-green",
  "settings.colorBlindBlueYellow": "Blue-yellow",
  "settings.appearanceTip": "These settings stay on this PC.",
  "settings.clock": "Clock",
  "settings.clockLead":
    "How times and dates are written. 12-hour writes the month first, 24-hour the day first.",
  "settings.clock12": "12-hour",
  "settings.clock24": "24-hour",
  "settings.numbers": "Numbers",
  "settings.numbersLead": "How numbers are written: the thousands mark and the decimal mark.",
  "settings.formatAsLanguage": "As the language",

  "settings.navAutohide": "Hide the sidebar",
  "settings.navAutohideLead": "Move the pointer to the app name to show the sidebar again.",
  "settings.navAutohideNever": "Never",
  "settings.navAutohideCreator": "Creator",
  "settings.navAutohideAlways": "Every page",

  // ── Language ─────────────────────────────────────────────────────────────
  "language.label": "Language",
  "language.tip": "This does not change the game's own text.",

  // ── Routine: battles in a queue (src/pages/RoutinePage.tsx) ──────────────
  "nav.routine": "Routine",
  "nav.arena": "Arena stats",
  "nav.summons": "Shard Tracker",
  "nav.farm": "Farm",
  // An easter egg: the Farm row's name for 30 s, now and then.
  "nav.fart": "Fart",
  // The Farm page (`docs/farm-spec.md`): the farm, food, history.
  "farm.tabsAria": "Farm views",
  "farm.tab.farms": "Farm",
  "farm.tab.events": "Events",
  "farm.tab.food": "Food & brews",
  "farm.tab.history": "Runs",
  "farm.historyEmptyDetail": "No run yet. Each run of the farm adds a row here.",
  "farm.historyToFarm": "Open the farm",
  "farm.historyDetail": "{battles} {battles|one:battle|other:battles} · {energy} energy",
  "farm.histRemoveLive": "A run that plays cannot be removed. Stop it first.",
  "farm.histRemoveDetail": "{name} · {when}. Its list of new gear goes with it.",
  "farm.histDid": "Played",
  "farm.histDidValue": "{battles} {battles|one:battle|other:battles}, {won} won",
  "farm.histEnded": "Ended",
  "farm.histMissing": "Missing",
  "farm.histMissingFood": "{count} food at ★{grade}",
  "farm.histNothing": "Nothing",
  "farm.histByRank": "{count} at ★{grade}",
  "farm.histThen": "★{grade}, level {level}",
  "farm.histRankUps": "Rank-ups",
  "farm.histFed": "Fed for XP",
  "farm.histDropped": "Dropped",
  "farm.histDroppedTip":
    "What you got during the run: potions, shards, champions, mastery scrolls and gear. Each piece shows at its last level.\nThe silver counts from the start of the run to its end.",
  "farm.histUsed": "Used",
  "farm.scroll.basic": "Basic Scroll",
  // wording-allow: the game's own name for this scroll
  "farm.scroll.advanced": "Advanced Scroll",
  "farm.scroll.divine": "Divine Scroll",
  "farm.histSilver": "Silver",
  "farm.histSilverUnread": "The game's silver could not be read.",
  "farm.silver.battles": "Battles and all else",
  "farm.silver.sold": "Gear sold",
  "farm.silver.upgrades": "Gear upgrades",
  "farm.silver.rankUps": "Rank-ups",
  "farm.silver.fed": "XP food",
  "farm.silver.brews": "Brews and XP Barrels",
  "farm.silver.total": "Change",
  "farm.silver.held": "Held at the end",
  "farm.gearLevel": "Level",
  "farm.gearKept": "Kept",
  "farm.gearSold": "Sold",
  "farm.gearFate": "Kept or sold",
  "farm.gearShow": "Show gear…",
  "farm.gearLogTitle": "New gear of this run",
  "farm.histSpent": "Spent",
  "farm.histSpentValue": "{energy} energy",
  // The run, as the Playing tab shows it (`src/farm/RunView.tsx`).
  "farm.progressTip":
    "The farm playing now and its battles so far.\nThe ≈ numbers come from this run's battles alone: their time, energy and stop rule gains.\nThey show after the first battle.",
  "farm.paceBattle": "Battle {n}",
  "farm.paceBattleOf": "Battle {n} of ≈{total}",
  "farm.paceLeft": "≈{span} left",
  "farm.paceFirst": "The time left shows after the first battle.",
  "farm.spentOfAbout": "{now} of ≈{target}",
  "farm.champsTitle": "Champions",
  "farm.champsNone": "The team is not picked yet.",
  "farm.gearDropped": "Dropped",
  "farm.gearUpgraded": "Upgraded",
  "farm.gearMore": "+{count} more",
  "farm.stripSold": "{count} sold",
  "farm.nowPaused": "Paused. The app clicks nothing in the game until you resume.",
  "farm.nowLooking": "The app reads the champions and picks the team.",
  "farm.rulesTitle": "Stop rules",
  "farm.ruleNow": "{now} of {target}",
  "farm.happenedTitle": "What happened",
  "farm.histHappenedTip":
    "What the run did, the newest first. A champion who has left the account keeps their name and portrait here.",
  "farm.spentOf": "{now} of {target}",
  "farm.stripStarting": "Starting",
  "farm.ending.done": "Farm done",
  "farm.ending.you": "Stopped by you",
  "farm.ending.limit": "Limit reached",
  "farm.ending.failed": "Failed",
  "farm.why.energy": "The run's energy is spent.",
  "farm.why.outOf": "The game has too little for the next battle.",
  "farm.why.lossStreak": "A farm lost too many battles in a row.",
  "farm.why.noPoints": "Too many battles in a row brought no event points.",
  "farm.why.gameError": "A battle could not be played.",
  "farm.why.noEvents": "The event points could not be read.",
  "farm.short.noFood": "Nobody is left to level.",
  "farm.short.allMastered": "Nobody is left who still needs masteries.",
  "farm.short.rankUpWaiting": "A rank-up comes next and could not be made.",
  "farm.short.ascendWaiting": "An ascension comes next and could not be made.",
  "farm.short.noTables": "The app cannot read the game's XP tables.",
  "farm.farmEnd.rule": "Stop rule met: {rule}",
  "farm.farmEnd.short": "Short of food.",
  "farm.farmEnd.run": "The run ended while it played.",
  "farm.farmEnd.notReached": "The run ended before it.",
  // What happened: one line per kind.
  "farm.line.started": "The run started.",
  "farm.line.farmStarted": "{farm} started.",
  "farm.line.swap": "Team change: {out} out, {in} in.",
  "farm.line.stage": "The battles play at {stage} now.",
  "farm.line.brewed": "{name} used {count} {affinity} brews.",
  "farm.line.barreled": "{name} used an XP Barrel.",
  "farm.line.brewWaiting": "{name} used no brews: {detail}",
  "farm.line.fed": "{name} used up {count} {count|one:champion|other:champions} for XP.",
  "farm.line.feedWaiting": "{name} used up no XP food: {detail}",
  "farm.line.rankedUp": "{name} ranked up to ★{grade}.",
  "farm.line.rankUpWaiting": "{name} is ready for ★{grade} but did not rank up: {detail}",
  "farm.line.ascended": "{name} ascended to ascension {ascension}.",
  "farm.line.ascendWaiting":
    "{name} is ready for ascension {ascension} but did not ascend: {detail}",
  "farm.line.flask": "A flask from the Inbox gave {count} energy.",
  "farm.line.pack": "A pack from the Inbox gave {count} energy.",
  "farm.line.bought": "Bought {count} energy for {gems} {gems|one:gem|other:gems}.",
  "farm.line.energyWaiting": "The run takes no more energy: {detail}",
  "farm.line.gear": "New gear: {upgraded} upgraded, {sold} sold.",
  "farm.line.gearDropped": "Dropped {count}",
  "farm.line.gearUpgraded": "Upgraded {count}",
  "farm.line.gearSold": "Sold {count}",
  "farm.line.gearJoin": " · ",
  "farm.line.gearWaiting": "New gear was left as it is: {detail}",
  "farm.line.farmEnded": "{farm} is done. {rule}.",
  "farm.line.farmShort": "{farm} ended. {why}",
  "farm.line.battleFailed": "A battle failed: {detail}",
  "farm.line.battleOutOf": "The next battle did not start: {detail}",
  "farm.line.ended": "The run ended: {ending}",
  "farm.line.shutdownRefused": "The PC did not shut down: {detail}",
  "farm.startBusy": "A farm run is already playing.",
  "farm.startBattleBusy": "A battle or a routine is playing. Start the farm when it is over.",
  "farm.startNoFarms": "Pick the farm's place first.",
  "farm.eventClosed": "This place is open only during an event.",
  "farm.eventWaiting": "{event} has not started yet. The farm stops in it, so it waits.",
  "farm.eventWaitingLine": "Waits for {event}.",
  "farm.startEventWaiting": "The farm stops in an event that has not started yet.",
  // A farm row's detail line: what ends it, by its first stop rule.
  "farm.stopSum.none": "Plays until the run's energy is spent",
  "farm.stopSum.eventPoints": "Ends at event milestone {milestone}",
  "farm.stopSum.eventTarget": "Ends at {points} event {points|one:point|other:points}",
  "farm.stopSum.goalsMet": "Ends when every leveling goal is met",
  "farm.stopSum.battles": "Ends after {count} {count|one:battle|other:battles}",
  "farm.stopSum.brewsOnly": "Only uses brews, no battles",
  "farm.stopSum.minutes": "Ends after {span}",
  "farm.stopSum.lossesInRow": "Ends after {count} {count|one:loss|other:losses} in a row",
  "farm.stopSum.noPointsInRow":
    "Ends after {count} {count|one:battle|other:battles} in a row without event points",
  "farm.stopSum.silverGained": "Ends once it has gained {silver} silver",
  "farm.stopSum.potionsGained": "Ends once it has gained its drops",
  "farm.stopSum.allMaxLevel": "Ends when nobody needs levels or masteries",
  "farm.none": "Pick a place here. You can also open a stage's team selection in the game.",
  "farm.runTitle": "Run settings",
  "farm.runTip": "How far the run goes and when the farm stops.",
  "farm.energy": "Energy for the run",
  "farm.energyTip":
    "The most energy the run spends on battles (empty: no limit).\nYour own energy goes first, then flasks and packs from the Inbox. Gems come last.",
  "farm.energyUnit": "energy",
  "farm.energyNone": "No limit",
  "farm.flasks": "Energy flasks",
  "farm.flasksTip":
    "The most flasks the run takes from the Inbox (empty: no limit).\nIt takes one when your energy is too low for a battle. What runs out within {days} {days|one:day|other:days} goes first.",
  "farm.packs": "Energy packs",
  "farm.packsTip":
    "The run may open the Inbox's big energy packs. It opens one before the flasks only when the farm needs all of it.",
  "farm.newFood": "New champions may become food",
  "farm.newFoodTip":
    "Only the champions the start dialog showed are used up.\nTurned on, a new champion is used up too, if the food filters allow it.",
  "farm.confirmNewFood": "New champions too, if the food filters allow them",
  "farm.shutdownOn": "Shut down the PC when the farm ends",
  "farm.shutdownOnTip":
    "“{stop}” and “{finish}” never shut it down.\nThe app asks before the shutdown. No answer after {end} {end|one:second|other:seconds} counts as yes.",
  "farm.shutdownFailed": "Even when the farm failed",
  "farm.shutdownFailedTip":
    "The farm failed: too many losses in a row, a broken battle, unread event points.\nTicked: the PC still shuts down. Unticked: the PC stays on, so you can see what happened.",
  "farm.shutdownEndDetail": "The farm has ended. “{cancel}” keeps the PC on.",
  "farm.confirmPcLabel": "PC",
  "farm.confirmShutdown": "Shuts down when the farm ends",
  "farm.stepDown": "Cheaper stage when it does the same",
  "farm.stepDownTip":
    "A battle may play a lower stage of this place that costs less energy.\nIt does so only when every stop rule counts the same, XP included.",
  "farm.gems": "Gems for the run",
  "farm.gemsTip":
    "The most gems the run spends on energy (empty: no limit).\nIt buys when your energy is too low for a battle. The energy it may take from the Inbox goes first.",
  "farm.tookEnergy": "Energy taken",
  "farm.tookEnergyValue": "{energy} (flasks {flasks}, packs {packs}, gems {gems})",
  "farm.startTip": "Asks first and says what the run uses up.",
  "farm.start": "Start farm…",
  "farm.gearTitle": "Gear handling while farming",
  "farm.gearTip":
    "The sellfile keeps or sells only gear that drops during the run.\nWorn, locked and never sell pieces are never sold. With “{guard}” on, saved gear is not sold either.",
  "farm.gearUnread": "Your gear could not be read.",
  "farm.gearNoSellfile": "SellfileCreator has sent no sellfile for this account.",
  "farm.upgradeNew": "Upgrade new gear",
  "farm.upgradeNew.off": "Off",
  "farm.upgradeNewTip":
    "After each battle, new gear is upgraded to this level for silver.\nWith “{check}” on, a piece can stop before it.\nPieces with a tag under “{tag}” in Settings are not upgraded.",
  "farm.bySellfile": "By sellfile",
  "farm.bySellfileTip":
    "Only pieces the sellfile keeps are upgraded. It is asked at +0, +{first}, +{second} and +{third}.\nTurned off, every new piece goes to the level.",
  "farm.upgradeTo.level": "+{level}",
  "farm.sellNew": "Sell new gear",
  "farm.sellNewTip":
    "After each battle, the farm sells only the new gear the sellfile sells.\n“{check}” does not change this: it only picks what is upgraded.\nThe game cannot undo a sale.",
  "farm.sellOrder": "Order",
  "farm.sellOrderTip":
    "With “{sellFirst}”, what the sellfile sells at once is not upgraded.\nA piece it sells only after an upgrade is sold in both cases.\nThe order counts only when “{upgrade}” has a level and “{sell}” is on.",
  "farm.sellOrder.upgradeFirst": "Upgrade and sell",
  "farm.sellOrder.sellFirst": "Sell and upgrade",
  "farm.eventsTitle": "Events / Tournaments",
  "farm.eventsTip":
    "The game's events and tournaments that pay points.\nPick a milestone: the farm stops when it is reached, if it scores in the event. Click it again to drop it.",
  "farm.milestone": "Milestone {n}",
  "farm.milestoneReached": "Reached",
  "farm.eventPoints": "{points} {points|one:point|other:points}",
  "farm.eventPointsEnds": "{points} {points|one:point|other:points} · ends in {span}",
  "farm.milestoneGap": "+{points}",
  "farm.eventsNone": "No event or tournament to show. The game may be closed.",
  "farm.eventsReread": "Read the game again",
  "farm.eventsFold": "Collapse",
  "farm.eventsOthers": "Past and coming events",
  "farm.eventsOthersTip":
    "Shows the events that ended or are announced. A farm scores only in a running one.",
  "farm.eventsNoneRunning": "No event or tournament is running now.",
  "farm.eventStarts": "Starts",
  "farm.eventStarted": "Started",
  "farm.eventEnds": "Ends",
  "farm.eventEnded": "Ended",
  "farm.eventsUnfold": "Show to scale",
  "farm.runStopsAt": "Stops at",
  "farm.runStopsAtTip":
    "The milestones picked under “{events}”. The farm stops when one is reached, if it scores in the event.",
  "farm.runStopsAtLine": "{event}: {points} {points|one:point|other:points}",
  "farm.runStopsAtNone": "No target picked",
  "farm.runDropPick": "Drop this target",
  "farm.eventTarget": "Stop at",
  "farm.eventTargetTip": "The farm stops at these points, if it scores in this event.",
  "farm.eventTargetTipMilestones":
    "The farm stops at these points, if it scores in this event. Click a milestone to take its points. Any other number works too.",
  "farm.eventTargetNone": "No target",
  "farm.eventTargetUnit": "points",
  "farm.milestoneBattles": "≈{count} {count|one:battle|other:battles}",
  "farm.eventsCountedFor": "Battles counted for {name}",
  "farm.stopEventMilestone": "Milestone {n}: {points} {points|one:point|other:points}",
  "farm.stopEventProgress": "{points} of {target} {target|one:point|other:points}",
  "farm.stopEventReach": "Reaches it after ≈{count} {count|one:battle|other:battles}",
  "farm.stopEventNone": "This farm scores no points in this event.",
  "farm.stopEventShort":
    "This farm's plan earns {points} {points|one:point|other:points}. That is not enough.",
  "farm.stopAfterEnd": "The run ends before that.",
  "farm.stopEventAfterFirst":
    "This event pays by turns. The battles are counted after the first one.",
  "farm.confirmAfterFirst": "{event}: pays by turns, counted after the first battle",
  "farm.confirmMilestone": "{event}: milestone {n} after ≈{count} {count|one:battle|other:battles}",
  "farm.confirmMilestoneNone": "{event}: this farm does not reach milestone {n}",
  "farm.confirmTarget":
    "{event}: {points} {points|one:point|other:points} after ≈{count} {count|one:battle|other:battles}",
  "farm.confirmTargetNone":
    "{event}: this farm does not reach {points} {points|one:point|other:points}",
  // The confirm dialog: exactly what the run may use up.
  "farm.confirmTitle": "Start the farm?",
  "farm.confirmUnbounded":
    "Nothing limits this run.\nIt uses up every flask, energy pack and gem it may, until you stop it.",
  "farm.confirmEndlessTitle": "Start without a limit?",
  "farm.confirmEndless":
    "The run may use up all your energy, flasks, energy packs and gems. The game cannot undo that.",
  "farm.confirmLead": "Up to {energy} energy.",
  "farm.confirmLeadNoLimit": "No energy limit: the stop rules end it.",
  "farm.confirmNeeds": "Needs",
  "farm.confirmUpTo": "Up to",
  "farm.takesFrom": "Energy from",
  "farm.paysFor":
    "The energy the run may take pays for ≈{count} {count|one:battle|other:battles}. Then the run ends.",
  "farm.confirmUncapped":
    "The run has no energy limit. With bad drops or lost battles it takes more than this.",
  "farm.confirmGemsLabel": "Gems",
  "farm.confirmUncounted":
    "The app cannot count this farm now. It needs the game running and a place with stages. So this farm uses up nobody.",
  "farm.confirmFed": "XP food. The run uses no more of it than is needed:",
  "farm.confirmLeveled": "Leveled only, never used up:",
  "farm.confirmMissing": "A missing champion",
  "farm.confirmRankUpMid": "to ★{grade}",
  "farm.confirmUsesUp": "Food used",
  "farm.confirmBrews": "Before the first battle:",
  "farm.confirmGearLabel": "Gear",
  "farm.confirmUpgrade": "New pieces the sellfile keeps are upgraded",
  "farm.confirmUpgradeAll": "New pieces are upgraded to +{level}",
  "farm.confirmSell": "New pieces the sellfile sells are sold",
  "farm.confirmNoUndo": "The game cannot undo what the run uses up or sells.",
  "farm.confirmAction": "Use them up and start",
  "farm.confirmActionPlain": "Start",
  "farm.confirmCount":
    "At most {champions} {champions|one:champion|other:champions} and {chickens} {chickens|one:chicken|other:chickens}",
  "farm.confirmGemsNoLimit": "Every gem you hold",
  // One farm, opened in place.
  "farm.placeTitle": "Place and team",
  "farm.fromGame": "Use the stage and team open in the game",
  "farm.fromGameTip":
    "The farm plays the stage and team of the team selection open in the game.\nIt keeps both from its start on. The place and team set up here stay saved.",
  "farm.gameClosed": "Open a stage's team selection in the game.",
  "farm.gameNotHere": "No farm can play {place}.",
  "farm.gameEmpty": "Put champions on the team in the game.",
  "farm.gameTeam": "Team in the game",
  "farm.gameStays": "Staying: {count}. Click a champion to change it.",
  "farm.gameScrollsUnread": "Reading the team's mastery scrolls…",
  "farm.gameNobodyStays": "Click the champions who stay.",
  "farm.builtFor": "Built for {place}",
  "farm.builtForHere": "Built for this place",
  "farm.farmThere": "Farm there",
  "farm.farmThereTip": "The farm plays the place this team is built for.",
  "farm.farmThereNot":
    "No farm can play there. A farm needs a campaign or dungeon stage you can play.",
  "farm.wayTip":
    "“{auto}” lets the game pick every skill.\n“{best}” lets the app pick them. That can take longer per battle.",
  "farm.superRaidTip":
    "Each battle costs double energy and gives double loot and XP. It takes the time of one battle.\nWhere one normal battle is enough, the farm plays a normal one.",
  "farm.teamTip": "These champions play every battle of this farm. They are never food.",
  "farm.savedTeam": "Saved team: {name}",
  "farm.pickedTeam": "Picked by hand",
  "farm.useTeam": "Use a saved team",
  "farm.pickMembers": "Pick champions",
  "farm.pickMembersTitle": "Champions on this farm",
  "farm.fill": "Swap in",
  "farm.fillRowTip":
    "What takes the free slots of your team in each battle.\n“{none}” leaves them empty. Hover the others for what they swap in.",
  "farm.fill.food": "Food",
  "farm.fill.goalFood": "Food for goals",
  "farm.fill.goalFoodTip":
    "Each free slot takes only food that the rank-ups of your goals need.\nNo other food levels or ranks up.",
  "farm.fill.goalFoodNoGoal": "Add a leveling goal first.",
  "farm.fill.masteries": "Masteries",
  "farm.fill.masteriesTip":
    "Each free slot takes a champion from your list who still lacks mastery scrolls. The top one goes first.\nThe Minotaur's scrolls go to the champions who play.",
  "farm.fill.none": "Nobody",
  "farm.fillTip":
    "Each free slot takes food that still needs levels.\nA champion leaves the slot at their target level. The next one takes it.",
  "farm.fillScrollsOnly": "The Minotaur is farmed for mastery scrolls only.",
  "farm.fillFull": "Your team has no free slot. Nobody is swapped in.",
  "farm.fillFullGoals":
    "Your team has no free position. No food is swapped in.\nThe champions of your goals take the positions of your last champions.",
  "farm.goalsTitle": "Leveling",
  "farm.goalsTip":
    "Each goal champion plays until they reach the goal, whatever “{fill}” says.\nWithout a free position, your last champions step out for them. Your first champion always plays.",
  "farm.goalsNone": "No leveling goal.",
  "farm.scrollsTip":
    "The champions the farm swaps in for mastery scrolls, the top one first. Champions of your team who lack scrolls are there too.\n“{stop}” is always on, so the farm ends once they all have every scroll.",
  "farm.scrollsNone": "No champions picked.",
  "farm.scrollsMenuTitle": "Champion for scrolls",
  "farm.scrollsWins": "≈{count} {count|one:win|other:wins}",
  "farm.scrollsAll": "Has every scroll",
  "farm.scrollsInTeamMid": "in the team",
  "farm.scrollsAddAll": "Add all who lack masteries",
  "farm.goalMenuTitle": "Leveling goal",
  "farm.goalStock": "Food stock",
  "farm.goalStockTip":
    "The farm makes food of this rank until you hold this many.\nIt keeps them ready and never uses them up itself.",
  "farm.goalRank": "Rank",
  "farm.goalLevel": "Level",
  "farm.goalAscension": "Ascension",
  "farm.goalAscensionEmpty": "none",
  "farm.goalAscensionTip":
    "The app ascends the champion to this ascension with potions once their rank allows it. This cannot be undone.\nEmpty: no ascension.",
  "farm.ascendHeld": "({held} held)",
  "farm.ascendShortNote":
    "The potions held do not cover every step. The app ascends as far as they reach.",
  "farm.ascendUnavailable": "The potions it takes could not be read.",
  "farm.goalCount": "Count",
  "farm.addChampGoal": "Add champions",
  "farm.pickGoalsApply": "Add {count} as goals",
  "farm.addStockGoal": "Add food stock",
  "farm.removeAllGoalsTitle": "Remove all {count} leveling {count|one:goal|other:goals}?",
  "farm.removeAllGoalsDetail": "Only this list changes.\nThe stop rule for the goals goes too.",
  "farm.pickGoalTitle": "Champion to level",
  "farm.pickScrollsTitle": "Champions who need scrolls",
  "farm.pickScrollsApply": "Add {count} {count|one:champion|other:champions}",
  "farm.removeAllScrollsTitle": "Remove all {count} {count|one:champion|other:champions}?",
  "farm.removeAllScrollsDetail": "Only this list changes.",
  "farm.stopTitle": "Stop when",
  "farm.stopTip": "The first stop rule met ends the farm.",
  "farm.stopOff": "No limit",
  "farm.stop.eventPoints": "Event milestone",
  "farm.stop.eventTarget": "Event points",
  "farm.stop.goalsMet": "All leveling goals met",
  "farm.stop.goalsMetTip": "The farm ends once every leveling goal is met.",
  "farm.stop.eventPointsTip": "The farm ends once you reach this milestone of the event.",
  "farm.stop.battles": "Battles",
  "farm.stop.battlesTip":
    "The farm ends after this many battles, won or lost. A Super Raid counts as one.\nWith 0 it only uses brews.",
  "farm.stop.minutes": "Time",
  "farm.stop.minutesTip":
    "The farm ends once it has played this many minutes.\nA battle that is on then is played to its end.",
  "farm.stop.lossesInRow": "Losses in a row",
  "farm.stop.lossesInRowTip":
    "The farm ends after this many lost battles in a row. A win starts the count again.\nThe farm then counts as failed.",
  "farm.stop.noPointsInRow": "No event points",
  "farm.stop.noPointsInRowTip":
    "Ends a farm that stops at event points after this many battles without a point.\nBattles don't count while the farm scores by leveling champions.",
  "farm.stop.silverGained": "Silver gained",
  "farm.stop.silverGainedTip":
    "The farm ends once you hold this much more silver than at its start.\nSold gear adds to it. Upgrades and rank-ups take from it.",
  "farm.stop.potionsGained": "Drops gained",
  "farm.stop.potionsGainedTip":
    "The farm ends once it has gained every drop with a number. It lists what this stage can drop of potions, oils, extracts, Chaos Dust and Chaos Powder.",
  "farm.potionNone": "None",
  "farm.potionWins": "≈{count} {count|one:win|other:wins}",
  "farm.stop.allMaxLevel": "Nobody left to level",
  "farm.stop.allMaxLevelNobody":
    "Off while the farm levels nobody. It has no leveling goal and no free position for food.",
  "farm.stop.allMaxLevelTip":
    "The farm ends once nobody it levels can gain levels in battle, rank up or ascend.\nThat counts the goal champions and the food. A goal short of rank-up food or potions ends it too.",
  // The same rule on a farm whose empty slots take Masteries.
  "farm.stop.allMastered": "Nobody lacks masteries",
  "farm.stop.allMasteredTip":
    "The farm ends once nobody who plays still lacks mastery scrolls.\nIt is always on at the Minotaur.",
  "farm.battlesUnit": "battles",
  "farm.minutesUnit": "minutes",
  "farm.lossesUnit": "losses",
  "farm.silverUnit": "silver",
  "farm.pickApply": "Use",
  "farm.qualify": "{count} {count|one:champion is|other:champions are} food now",
  "farm.billTitle": "What the run needs",
  "farm.billTip":
    "What the goals, the food and the drops you want need, counted before the first battle. The list shows everyone the run may use up.\nWith “{masteries}” swapped in, it counts until nobody lacks scrolls.",
  "farm.billBattles": "Battles",
  "farm.billFed": "{count} {count|one:champion|other:champions}, {energy} energy saved",
  "farm.billEnergy": "Energy",
  "farm.billBrews": "Brews",
  "farm.brewsOnly": "No battles and no energy: the run only uses these brews.",
  "farm.brewsOnlyNone": "No battles. There is nothing to brew now.",
  "farm.billSilver": "Silver",
  "farm.billLacking": "{scroll}: still missing",
  "farm.billBrings": "Brings",
  "farm.billSale": "If you sell the gear that drops",
  "farm.billHeld": "With the energy you hold now:",
  "farm.billHeldInbox": "With the energy you hold and the Inbox energy the run may take:",
  "farm.billHeldGems": "With your energy, the Inbox and your gems:",
  "farm.billUncounted":
    "{event}, {points} {points|one:point|other:points}: the battles this takes are not known. The numbers below are what the energy you hold now pays. The target does not set them.",
  "farm.billUncountedFirst":
    "{event}, {points} {points|one:point|other:points}: this event pays by turns, so the battles are counted after the first one. The numbers below are what the energy you hold now pays.",
  "farm.billUncountedNone":
    "{event}, {points} {points|one:point|other:points}: this farm scores no points in this event, so the target does not stop it. The numbers below are what the energy you hold now pays.",
  "farm.about": "≈{count}",
  "farm.billNoScrolls": "This stage does not give all the scrolls they lack.",
  "farm.billUsedUp": "Used up",
  "farm.usedUpCount": "{champions} {champions|one:champion|other:champions}",
  "farm.billDone": "Every leveling goal is met.",
  "farm.billBrewsReach": "Brews alone reach every leveling goal. No battle is counted for them.",
  "farm.billNoBattle": "“{energy}” pays for no battle here. One costs {cost} energy.",
  "farm.billCapEnergy":
    "“{energy}” stops the run after {count} {count|one:battle|other:battles}. This card counts only those.",
  "farm.billCapBattles":
    "The “{battles}” stop rule stops the run after {count} {count|one:battle|other:battles}. This card counts only those.",
  "farm.rankCol": "Rank",
  "farm.neededCol": "Needed",
  "farm.heldCol": "Held",
  "farm.chickensCol": "Chickens",
  "farm.madeCol": "Made",
  "farm.missingCol": "Missing",
  "farm.rankCell": "★{grade}",
  // The Food tab.
  "farm.whoTitle": "Who may be food",
  "farm.whoTip":
    "You set this once for the account.\nThe farm uses it while it fills slots with food.",
  "farm.rarities": "Rarities",
  "farm.lastCopy": "Keep the last copy",
  "farm.topNeverFood": "Champions of this rarity are food only when you mark them “{food}”.",
  "farm.topKeepsLast": "This rarity always keeps its last copy.",
  "farm.lastCopyTip":
    "Of a champion of a ticked rarity, the best copy is never food. Other copies may be.",
  "farm.never": "Never food",
  "farm.never.locked": "In-game lock",
  "farm.never.inTeam": "In a team",
  "farm.never.guardian": "Faction guardian",
  "farm.never.gear": "Wears gear",
  "farm.never.masteries": "Has masteries",
  "farm.never.ascended": "Ascended",
  "farm.never.collection": "In the Collection",
  "farm.never.vault": "In the Vault",
  "farm.never.reserve": "In the Reserve Vault",
  "farm.never.bookedSkills": "Has booked skills",
  "farm.never.empowered": "Empowered",
  "farm.never.fusion": "Needed for a fusion",
  "farm.fusions": "Fusions",
  "farm.fusionsTip":
    "A ticked fusion keeps the champions it needs, the best copies first. Other copies may be food.\nUntick a fusion you will not do.",
  "farm.fusionName": "{name} ★{rank}",
  "farm.fusionsKept": "Keeps champions for {kept} of {count} {count|one:fusion|other:fusions}",
  "farm.fusionsChoose": "Pick fusions…",
  "farm.fusionsTitle": "Fusions",
  "farm.fusionsLead": "A ticked fusion keeps the champions it needs. They are never food.",
  "farm.fusionFrom": "Needs",
  "farm.foodNow": "Food now",
  "farm.foodNowTip":
    "Who these settings make food, “{rankUp}” and “{xp}” alike. Never a farm's own or goal champions.",
  "farm.brewsTitle": "Brews",
  "farm.brewsTip":
    "The brews and XP Barrels a farm's brew plan may use.\nThis many of each always stay, all when empty.",
  "farm.itemHeld": "You have {count}",
  // Column heads over the food rows: said once, the rows carry the figures.
  "farm.heldHead": "You have",
  "farm.keepHead": "To keep",
  "farm.itemTimes": "× {count}",
  "farm.brew": "Brew",
  // Beside Brew once the plan has nothing left for this champion.
  "farm.brewForcedTip":
    "“{brew}” still takes this champion to the level the plan needs at this rank.\nThe last brew may lose part of its XP.\nIt may also use brews kept in “{tab}”.",
  // The step after: none of her own affinity are left.
  "farm.brewOtherTip":
    "None of this champion's own affinity are left.\n“{brew}” now uses brews of another affinity: they give less XP.\nIt may use brews kept in “{tab}”.",
  "farm.brewsSave": "Saves ≈{energy} energy for {silver} silver",
  "farm.brewUse": "Brews",
  "farm.brewUseTip":
    "“{off}” uses none. Otherwise the run uses brews and XP Barrels whenever they save energy, also after a rank-up.\nThe “{tab}” tab sets how many always stay.",
  "farm.brewUse.off": "Off",
  "farm.brewUse.own": "Own affinity",
  "farm.brewUse.ownTip": "Only brews of the champion's own affinity. They give the most XP.",
  "farm.brewUse.any": "Any affinity",
  "farm.brewUse.anyTip":
    "Brews of the champion's own affinity first. Then any other brew where XP is still needed.",
  "farm.brewKeepTip": "This many always stay. An empty field keeps them all.",
  "farm.barrelFrom": "Use XP Barrels to reach level",
  "farm.barrelFromUnit": "or higher",
  "farm.barrelFromTip":
    "An XP Barrel takes a champion to the top level of their rank at once.\nIt is used only where that top level is this high. 60 keeps barrels for ★6.",
  "farm.chickensTitle": "Chickens",
  "farm.chickensTip":
    "Chickens are the game's rank-up material for ★2 to ★5. A farm never uses Feast.\nThis many always stay after a run, all when empty.",
  "farm.rankStars": "★{rank}",
  "farm.chickensAll": "All",
  "farm.chickensOrder": "Chickens go",
  "farm.chickensOrder.first": "Before food",
  "farm.chickensOrder.last": "Only to fill a gap",
  "farm.chickensOrderTip":
    "“{first}”: a rank-up takes chickens first, down to the counts above.\n“{last}”: food champions go first. Chickens go when the food runs out.",
  "farm.byRankTitle": "What food is for, by rank",
  "farm.byRankTip":
    "Food the app ranks up goes to max level first.\nOther food stops at the level set here. An empty level leaves it unleveled.",
  "farm.useAs": "Use as",
  "farm.useAs.rankUp": "Rank-up food",
  "farm.useAs.xp": "XP food",
  "farm.useAs.xpTip":
    "The run feeds it to the champions it levels. Brews and battles come after.\nThe goals come first.",
  "farm.useAsTip":
    "“{rankUp}”: used up when a champion of the same rank ranks up.\n“{xp}”: fed whole to a champion that needs XP.\n“{none}”: a farm never uses it up.",
  "farm.useAs.none": "Not food",
  "farm.useAs.rankUpNone6": "There is no rank above ★6.",
  "farm.levelTo": "Level it to",
  "farm.levelToTip":
    "Food levels in battle to this level first. Then a rank-up or a feed uses it up.\nWith an empty field, “{xp}” is fed as it is.",
  "farm.xpWasteMax": "XP food and brews waste at most",
  "farm.xpWasteMaxTip":
    "XP past a champion's max level is lost. A feed or a last brew that wastes more is not planned.\n★1 food is free to waste.",
  "farm.levelToNone": "–",
  "farm.autoRankUp": "Rank up",
  "farm.autoRankUpTip":
    "A full group of this rank's food ranks one up, at max level first.\nChickens fill in. The new champion can rank up again at the next rank.",
  "farm.autoRankUpRank": "Rank up ★{rank} food",
  "farm.autoRankUpOff": "Only “{rankUp}” ranks up.",
  "farm.keepFood": "Always keep",
  "farm.levelsTitle": "Your food now",
  "farm.levelsUntouched": "Level 1",
  "farm.levelsPartWay": "Part way",
  "farm.levelsAtLevel": "At level",
  "farm.levelsMax": "Max level",
  "farm.levelsMaxOf": "{now} of {need}",
  "farm.levelsPlus": "{now} +{made}",
  "farm.levelsTip":
    "“{partWay}” is food short of the level set above.\n+N is new food the plan's rank-ups make. “{max}” adds how many it maxes for them.",
  "farm.keepFoodTip":
    "This many food champions of the rank always stay. Nothing uses them up or ranks them up.",
  "farm.levelToUnit": "of {max}",
  // The champion menu's marks (`farm/foodMarks.tsx`); the tag names are the
  // first names of the two tags, which the user may rename.
  "farm.foodTagName": "Food",
  "farm.keepTagName": "Keep",
  "farm.markMenu": "Food mark",
  "farm.markFood": "Food",
  "farm.markFoodDetail":
    "Food, even with an in-game lock. Never with a relic.\n“{team}”, “{guardian}” and “{gear}” still keep them while ticked.",
  "farm.markKeep": "Keep",
  "farm.markKeepDetail": "Never food.",
  "farm.markRules": "Food settings decide",
  "manual.farm.title": "How the Farm page works",
  "manual.farm.example.event": "Champion Training",
  "manual.farm.way":
    "{way} picks how each battle is played. {auto} lets the game pick the skills. {best} lets the app pick them. That can take longer per battle. A new farm plays {auto}.",
  "manual.farm.prePlay":
    "{prePlay} {on} plays a copy of each battle first. A battle that would be lost restarts at once. That saves time. It saves no energy. A farm has no battle plan, so {search} stays dimmed.",
  "manual.farm.superRaidNot":
    "The farm plays a normal battle where one is enough, for example for the last level. It also does so when you have too little energy for a Super Raid. On a stage you have not won, it plays normal battles until the win.",
  "manual.farm.fill":
    "{fill} says who takes the slots of your team that are free. {food} puts food there that still needs levels. The Minotaur always takes {masteries}. It puts the champions you picked there until they have every scroll. {none} swaps in only the champions of your goals. A full team takes no food either.",
  "manual.farm.masteries":
    "The Minotaur's scrolls go to the champions who play. It is farmed for {masteries} only. {champs} picks ★6 champions who still lack scrolls. {all} takes everyone. The app takes nobody from the Vault or the Reserve Vault.",
  "manual.farm.scrollList":
    "The top champion goes first. Right-click a row to move it. Champions of your own team stand there too while they lack scrolls. A champion leaves once they have every scroll. You learn the masteries in the game.",
  "manual.farm.goalsMet":
    "The champions of your goals play in every battle until they reach their goal, whatever {fill} says. With {fill} on {food}, the farm also ranks up food for them and uses food up. With {none}, a rank-up takes chickens only. The farm ends when every goal is met.",
  "manual.farm.goalFood":
    "With {fill} on {goalFood}, only food that the rank-ups of your goals need takes the free slots. A champion ranked up for a goal levels to the top of their rank. Food below the level set on the {tab} tab levels to it before it is used up. No other food levels and nothing ranks up on its own. The first goal on {none} switches to it.",
  "manual.farm.levelFood":
    "With {fill} on {food}, food also levels to the level set on the {tab} tab. The goals come first.",
  "manual.farm.ranks":
    "The table shows the food needed at each rank. {held} is food you have. {made} is food the farm ranks up itself. {missing} is food you do not have yet.",
  "manual.farm.start":
    "{start} asks first. The dialog says how many champions and chickens the run uses up. {bill} lists them.",
  "manual.farm.energyHead": "Energy and brews",
  "manual.farm.refill":
    "The run can take more energy when it cannot pay for the next battle. {flasks} is how many flasks it may take from the Inbox. An empty field is no limit. One flask gives as much energy as your account's limit. {packs} lets it open the Inbox's energy packs. At first the run takes nothing and ends when your energy is gone.",
  "manual.farm.refillOrder":
    "What runs out within {days} {days|one:day|other:days} goes first. Then comes the biggest pack the farm uses up whole. Then comes a flask, then the smallest pack. For example, a farm short of 300 energy takes a flask before a pack of 500. The reason is that your energy refills by itself only below your account's limit.",
  "manual.farm.gems":
    "{gems} is the most gems the run spends on energy. An empty field is no limit. It buys energy once the Inbox has no more that it may take. With {packs} off, packs stay in the Inbox and the run buys with gems.",
  "manual.farm.shutdown":
    "{shutdown} turns the PC off when the farm ends by its stop rules or its energy. {stop} and {finish} never turn it off. {failed} turns it off after a failed farm too. The start dialog says so when it is on. The app asks before the shutdown and waits {end} {end|one:second|other:seconds}. No answer counts as yes.",
  "manual.farm.newFood":
    "{newFood} lets the run use up champions that were not on the account at the start. After each battle the app checks each new champion against the food filters. Off, only those the start dialog showed are used. The start dialog says so when it is on. {history} lists them like the others.",
  "manual.farm.stepDown":
    "{stepDown} lets a battle play a lower stage or difficulty of the same place when it costs less energy. It steps down only when the smaller XP still levels each champion as far. A rule on event points, silver or drops needs as much per battle. Else that battle must meet the rule. A battle that levels nobody and meets no such rule plays the farm's own stage. {happened} says each change of stage.",
  "manual.farm.stepDownForecast":
    "Before the start, the app plays the farm run ahead one battle at a time, stepping down the same way. Its battles, energy, silver, drops and event points count at the stage each battle plays. Every stop rule's ≈ battles and energy come from these battles. Where the run ends before a rule is met, the rule says so.",
  "manual.farm.brewUse":
    "{use} sets whether the run uses brews and XP Barrels. {own} takes only brews of the champion's own affinity. {any} also takes others where XP is still needed. The {tab} tab says how many always stay. At first all of them stay, so the run uses none.",
  "manual.farm.stopAll":
    "{goals} is there while the farm has leveling goals. {nobody} ends the farm once nobody it levels can gain levels in battle, rank up or ascend. The first goal turns it on. Turned off, a farm without goals plays on with its own champions. It is off while the farm levels nobody: no goals and {fill} on {none}. With {masteries} it is called {mastered} and is always on.",
  "manual.farm.silver":
    "{silver} counts from the silver you hold when the farm starts. Silver the run spends on brews, rank-ups and upgrades counts against it.",
  "manual.farm.stopsAt":
    "{stopsAt} lists the points you picked on the {events} tab. The ✕ drops them.",
  "manual.farm.reset":
    "{reset} at the top right of the {run} card asks first, then puts the whole card back to defaults. The run then has no energy limit and takes no flasks, packs or gems. {raid} is on and {brews} is {off}. The points you picked on the {events} tab are dropped too. The stop rules are those of a new farm. The {gear} card has its own {reset}.",
  "manual.farm.resetMore":
    "{place}, {leveling}, {eventsCard} and each card of {foodTab} have a {reset} too. It puts back only that card.",
  "manual.farm.gearUpgrade":
    "{upgrade} levels up new gear to the level you pick, for silver. With {check} on, only pieces the sellfile keeps go up. It is asked at +0, +{first}, +{second} and +{third}. A piece it sells goes no further. With {check} off, every new piece goes to the level.",
  "manual.farm.gearSell":
    "{sell} sells what the sellfile sells and is on by default. All other gear stays. {check} does not change this. It only picks what is upgraded. With upgrades and sales both on, {order} says what comes first. Upgrades and sales happen after every battle, but not after {stop}.",
  "manual.farm.gearSafe":
    "The app never sells a piece that is worn, has an in-game lock or has a {neverSell} tag. With {guard} on in Settings, it also keeps the saved gear of your teams. It does not upgrade pieces with a {neverUpgrade} tag. The game cannot undo a sale.",
  "manual.farm.gearEvent":
    "With a level under {upgrade}, the farm can also stop at an event that pays for upgrades. It then upgrades new gear until it has the points you picked.",
  "manual.farm.playTab": "Start and run",
  "manual.farm.list":
    "Under the numbers stands each champion who ranks up, with the stars they get. Right of the arrow stand the champions and chickens that go for it. Below them stand the champions fed for XP. The app never uses up anyone else, for example a champion you get during the run.",
  "manual.farm.listFirst":
    "The list also shows ≈ the battles to the event points you picked and the brews used first.",
  "manual.farm.listEnergy":
    "The dialog also says ≈ the battles and the energy the farm needs. It shows where that energy comes from: what you hold, flasks, energy packs or gems. It also says when that is not enough. {bill} shows the same numbers. Without an energy limit, the dialog warns that the run may take more. When nothing limits the run, it warns in red: the run takes every flask, energy pack and gem it may.",
  "manual.farm.confirm":
    "{confirm} starts the run. The game cannot undo a rank-up. When nobody is used up, the button is called {plain}. When nothing limits the run, you must also enter {yes}.",
  "manual.farm.playHead": "While the farm plays",
  "manual.farm.between":
    "After each battle the app reads the champions again. Ready rank-ups come first, then XP food, then brews. A food champion at their level leaves the team. The next one takes the slot.",
  "manual.farm.short":
    "A rank-up the game refuses waits. {happened} says why. The farm ends when it can level nobody else. It also ends when no energy is left for a battle.",
  "manual.farm.foodTab": "Food",
  "manual.farm.food.always":
    "A champion with a relic is never food. The farmer and the champions in leveling goals are not food either.",
  "manual.farm.food.locked":
    "{locked} keeps the champions with the game's padlock. Without the tick, the run unlocks such a champion right before it uses them up.",
  "manual.farm.food.gear":
    "With {gear} not ticked, champions with gear may be food. Their gear goes back to your storage before they are used up.",
  "manual.farm.food.guardian":
    "{guardian} keeps the champions you placed in a faction guardian slot the game has not finished.",
  "manual.farm.food.lastCopy":
    "{lastCopy} keeps the best copy of each champion of the ticked rarities. Other copies may be food. At first Rare and up are ticked. So your only copy of a Common or Uncommon champion may be used up.",
  "manual.farm.food.now":
    "The {now} panel lists who is food with these settings. It follows every change you make.",
  "manual.farm.food.nowFind":
    "Search and {filter} narrow the list as on the Champions page. {sort} orders it by {game} (the default), by {rank} or by {rarity}. Each portrait shows the champion's rank and ascension stars.",
  "manual.farm.food.nowSelect":
    "Click a champion to select them. Ctrl-click adds one more. Shift-click adds everyone in between. Ctrl+A selects all shown, Esc clears. Right-click one of several selected to lock them all in the game or give them all a {mark}.",
  "manual.farm.food.marksNot":
    "A {food} mark beats {locked} like every other rule below. It does not beat a relic. It does not beat {team}, {guardian} or {gear} either while they are ticked.",
  "manual.farm.ranksTab": "Ranks and brews",
  "manual.farm.food.level":
    "{level} is the level food gets in battle before it is used up. Food that ranks up itself goes to its top level first.",
  "manual.farm.food.autoRankUp":
    "With {rankUp} ticked, a full group of the rank's food makes one champion of the next rank. One of the group goes to the top level and uses up the others. Chickens can stand in for food. The new champion can rank up again. All this needs {fill} on {food}. {keep} is how many food champions of the rank always stay.",
  "manual.farm.food.levels":
    "{now} counts your food of each rank by level. In {first}, “3 +2” means that you have 3 and the plan makes 2 more.",
  "manual.farm.food.waste":
    "XP past a champion's top level is lost. {waste} limits that. A feed that would waste more takes lower-rank food instead. One last brew may pass the top level if it wastes no more. XP Barrels fill a rank to its top and are not limited. ★1 food may always waste XP.",
  "manual.farm.eventsPick":
    "Click a milestone to pick it. A second click drops it. {target} takes any other number of points. The farm stops there if it scores in the event. A milestone you reached cannot be picked. Your pick counts for every run until its points are reached.",
  "manual.farm.eventsPay":
    "An event can pay for level-ups, rank-ups, battles at a place, gear drops, gear upgrades or turns. A farm that does none of what it pays for scores nothing. Your pick then does not stop it. When the farm scores and the event ends first, the farm ends too.",
  "manual.farm.eventsXp":
    "Near the points you picked, the run uses only the brews and XP food they still need. It uses an XP Barrel only when the event needs every level it gives. A rank-up or the last brew can still bring a few points more.",
  "manual.farm.eventsOthers":
    "{others} adds events that ended or are announced. They are only there to look at.",
  "manual.farm.eventsScale":
    "{scale} shows the milestones along a line. The gaps on it are as wide as the points between them.",
  "manual.farm.eventsBattles":
    "In this view each milestone also shows the points between it and the one before. Under that stand ≈ the battles your farm needs. {fold} goes back to the short view.",
  "manual.farm.eventsCount":
    "Before the start, the app plays the farm run battle by battle to count it. Each battle adds the event's points at the stage it plays and the levels its food gains. It is missing where the farm ends before the milestone. Points for drops and gear upgrades are counted from what the stage drops on average. Every new piece counts as upgraded. Once the run has won a battle, the points it brought count instead.",
  "manual.farm.eventsTurns":
    "Points for turns come only from earlier battles with the very same team and gear at the same stage. The team is known before the start only when nobody fills its empty slots. Without such a battle the card says the battles are counted after the first one. The run then counts them from its own battles.",
  "manual.farm.historyFarm":
    "{played} and {ended} say what the farm did and why it ended. If “{missing}” shows, it is food the leveling goals still need. {took} is what came from the Inbox or for gems. {champs} under it shows who played, with their rank and level.",
  "manual.farm.historyFarmed":
    "{dropped} counts what you got during the run, for example potions, oils, shards, champions and gear. After the Minotaur it shows which champion won which scrolls.",
  "manual.farm.historySpent":
    "{silver} in {dropped} shows where the silver came from and where it went. {used} counts what the run took from your stock. It also shows who was used up and who got them. Each used-up champion shows the stars and level it had when used. A run that used nothing has no {used}.",
  "manual.farm.historyHappened":
    "{happened} lists what the run did, the newest first, with the portraits of the champions in each line. A champion used up since is still named there. A piece sold since still shows. Where the app has no portraits for a run, its lines show none.",
  "manual.farm.historyGear":
    "{dropped} counts the new pieces by level, kept and sold. Under that stand the pieces kept, upgraded and sold. Each group shows its newest {shown}. {show} opens them all with the filters of the Gear page, artifacts and accessories together. Under a piece stands the sellfile rule that decided.",
  "manual.farm.what":
    "The farm plays one place over and over. It ends at its first stop rule. {place} picks the stage and who plays. The stage list has the stages you won and the next one. A farm plays in the campaign and the dungeons. The Event Dungeon is in the list only while its event runs.",
  "manual.farm.superRaid":
    "With {superRaid} on, a battle costs double energy and gives double loot, XP and event points. It takes the time of one battle. A new farm has it on.",
  "manual.farm.events":
    "The tab shows the events and tournaments that run now. Each has your points, its end and its milestones. The game must run.",
  "manual.farm.team":
    "{saved} takes one of your teams. Teams built for the farm's place stand at the top. {pick} takes champions by hand. They play every battle and are never food.",
  "manual.farm.farmThere":
    "A saved team can be built for another place. The farm still plays its own place. {there} changes the farm's place to the team's.",
  "manual.farm.equip":
    "{equip} shows while champions of a saved team wear other gear than the team saved. It puts the saved gear back on. A farm run changes no gear, so equip the team before you start. Food is not checked.",
  "manual.farm.gameHead": "The stage open in the game",
  "manual.farm.game":
    "With {game} on, the farm plays what the game has open. Open a stage in the game and put your team together there. The card shows the stage and the team. The place and team you set up in the app stay saved. A saved team picked in the game's team picker keeps its skill instructions for every battle with its champions.",
  "manual.farm.gameStays":
    "With {fill} on {food} or {masteries}, others take the slots of champions who do not stay. A pin marks who stays. Click a champion to set or take off the pin. Level 60 champions have it at first.",
  "manual.farm.gameStaysMinotaur":
    "At the Minotaur, a pin goes to level 60 champions who need no more scrolls. The others of the team play first. Each leaves once they have every scroll. Someone has to fight. If all of them need scrolls, the app pins the strongest, by level and then by masteries. Pin another champion if that one cannot win alone.",
  "manual.farm.gameScrollsWait": "{start} stays off until the app has read the team's scrolls.",
  "manual.farm.gameStart":
    "The farm keeps the stage and the team it starts with. What you open in the game later changes nothing. When you have no farm yet, opening a stage's team selection in the game makes one.",
  "manual.farm.goals":
    "A leveling goal is a champion at a rank and level, for example ★5 at level 50. {champs} adds champions below level 60. Each starts one rank up, at that rank's top level. {stock} adds a number of food at one rank. A farm also works without leveling goals.",
  "manual.farm.goalAscension":
    "{ascension} sets the ascension the champion of a goal reaches. By default the field is empty: no ascension. Once their rank allows the next step, the app ascends them in the game with the potions of that step. An ascension is never above the rank, so a ★3 goal ascends to 3 at most. Under the goal, the app lists the potions it still takes and how many you hold. An ascension cannot be undone.",
  "manual.farm.ascendShort":
    "A step whose potions you hold is made before any stop rule can end the farm. When the potions of a step are short, the app skips it and plays on. The run's history says which champion waits and why. A goal counts as met only once its ascension is reached too. Without the potions it is never met: the farm ends once it can level nobody else.",
  "manual.farm.goalsFirst":
    "The free slots take the champions of your goals first. Food takes the slots left, so it still levels. The goals are reached before the farm ends where they can be. With a ★4 goal and three ★1 food on two free slots, the goal plays every battle. The food takes turns in the other slot. Bases ranked up as material for a goal also count as the goal's.",
  "manual.farm.goalsStepOut":
    "A goal champion takes a free position first. Without one, your last champions step out for the goals. Only as many step out as the goals need. Your first champion always plays, because someone must win the battle. Nobody steps out for food.",
  "manual.farm.removeAll":
    "{removeAll} beside the plus buttons empties the list of picked champions, of leveling goals or of champions for scrolls. It asks first and says how many go. It is off while the list is empty.",
  "manual.farm.stop":
    "The first stop rule met ends the farm. An empty field is no limit. A new farm ends after {n} {losses}. A farm that stops at event points also ends after {m} {m|one:battle|other:battles} in a row without a point ({noPoints}). {battles} counts a Super Raid as one battle.",
  "manual.farm.brewsOnly":
    "With 0 in {battles} the farm plays no battle and takes no energy. It uses the brews and XP Barrels its plan has now, then ends. It uses up no food. {brews} must not be {off}. The {tab} tab must let the farm use some. The start dialog shows how many go and the silver they cost.",
  "manual.farm.potions":
    "{potions} is there at a Potion Keep, the Sand Devil and the Phantom Shogun. It has a field for each potion, oil or extract the stage drops. Stage 25 also has Chaos Dust or Chaos Powder. The farm ends once it has gained them all. What you had before the start does not count.",
  "manual.farm.dropsEnergy":
    "Beside a number stand ≈ the wins it takes. {bill} shows ≈ the energy for each drop. The same wins bring them all, so the farm needs only the highest of these numbers.",
  "manual.farm.potionsOnly":
    "When you play only for drops, set {fill} to {none} and add no leveling goal. Otherwise {nobody} can end the farm before it has them.",
  "manual.farm.bill":
    "{bill} counts the battles and the energy to level the goals and the food. It also counts the silver for the rank-ups. {usedUp} counts who goes for them. The game must run, because the app reads its XP tables. The brews the run uses at each rank come off first. When brews alone reach every goal, it says so.",
  "manual.farm.billShort":
    "When a rank-up lacks food or chickens, the run ends before it. The card then counts only the battles and silver up to that rank-up. The table under it shows what is missing.",
  "manual.farm.billCap":
    "When {energy} or the {battles} stop rule stops the run early, the card counts only the battles it gets to. The champions, chickens, brews and silver are then what those battles use. A line under the totals says which limit it is.",
  "manual.farm.billBrings":
    "{brings} shows ≈ the silver, shards and other drops of these battles if you win them all. {sale} shows the silver for every piece they drop, on top of that. When no stop rule can be counted, the card counts the energy you hold now. An event stop it cannot count is named above those numbers. They are what the held energy pays. When the farm scores nothing in that event, the card says the target stops nothing.",
  "manual.farm.billScrolls":
    "With {fill} on {masteries}, {bill} counts ≈ the battles and the energy until nobody in the list lacks scrolls. It also shows the scrolls still missing. It goes by the scrolls each champion lacks and what a win at the stage gives on average. The list shows the wins and the energy of each champion. Only Minotaur stages from 11 up give every kind of scroll. If nobody lacks any, the farm cannot start.",
  "manual.farm.brews":
    "The line under a champion shows the brews and XP Barrels that save the most energy. There is no line when nothing is left to brew. Without a team selection open in the game, there is none either. {brew} uses them now and costs the silver shown there. The run uses them by itself when {use} in the {run} card is not {off}.",
  "manual.farm.brewPlan":
    "Brews of the champion's own affinity go first, because they give the most XP. No brew goes past a rank's top level, because that XP would be lost. An XP Barrel can wait for a later rank where it saves more. The app never plans more silver than you have.",
  "manual.farm.brewSpread":
    "While a running event pays for levels or rank-ups, the brews go where they score the most points. Low levels take little XP, so the brews spread over many champions. One you want at max level can then take longer. A rank-up the brews can reach may go first. Without such an event, the champion who needs the most XP goes first.",
  "manual.farm.energy": "{energy} is the most the run spends. An empty field is no limit.",
  "manual.farm.running":
    "A run opens {runs} with its row on top, picked. Its cards are the cards of every run. The farm's card shows the battle, the energy, ≈ the time left and how far each of the {rules} is. {champs} shows each champion's rank and level. {dropped}, {used} and {happened} fill up as the run plays.",
  "manual.farm.runningGear":
    "{happened} has one line per battle for its gear. It counts the pieces that dropped, were upgraded and were sold. Each piece stands in the line. An arrow marks a piece that was upgraded, a cross one that was sold. Point at a piece to see its stats as the Gear page shows them. A sold piece shows them too.",
  "manual.farm.pace":
    "The ≈ numbers come from this run alone: its battles, their time and energy, what each stop rule gained. They show after the first battle and change with each one. The nearest stop counts: a stop rule or the energy for the run.",
  "manual.farm.runTab":
    "Look at the other tabs while it plays, then click {runs} to come back. The run's row says it plays. Once it ends, it is a row like any other.",
  "manual.farm.stripHead": "Beside the tabs",
  "manual.farm.strip":
    "While the run plays, a line beside the tabs shows the farm, its battle, ≈ the time left and the sales. Click it to open {runs}. {pause}, {finish} and {stop} are there.",
  "manual.farm.waiting":
    "A farm that stops in an event which has not started waits for it. {bill} says when the event starts. {start} stays off until then.",
  "manual.farm.presses":
    "{pause} pauses the run. {finish} plays the battle out, then the run stops. {stop} stops the run now. Click {farm} in the top bar to pause it from any page.",
  "manual.farm.gear":
    "The app touches only gear that drops during the run. The sellfile says what to keep and what to sell. Without a sellfile these settings do nothing.",
  "manual.farm.food.who":
    "{rarities} says which champions may be food. You can tick all but Mythical. Each tick under {never} keeps the champions of that case. At first all are ticked but {reserve}.",
  "manual.farm.food.marks":
    "Right-click a champion to mark them. A champion marked {food} is food even where most settings keep them. {keep} is never food. {rules} takes the mark off.",
  "manual.farm.food.fusions":
    "{fusion} keeps as many copies as the game's fusions need. {pick} lists the fusions and their champions. Untick one you will not do, so its champions may be food.",
  "manual.farm.food.chickens":
    "The number beside each chicken always stays after a run. An empty field keeps them all. {order} says whether chickens go before food or only where food is missing.",
  "manual.farm.food.brews":
    "The number beside each brew and the XP Barrel always stays. An empty field keeps them all. At first every field is empty, so enter a number to let the app use some. With 0 it may use them all.",
  "manual.farm.food.barrels":
    "An XP Barrel takes a champion to the top level of their rank. With {from} at 60, only ★6 champions get one.",
  "manual.farm.food.byRank":
    "{use} sets what food of a rank is for. {rankUp} is used up when a champion of the same rank ranks up. {xp} is fed to the champions the run levels, the goals first. {none} is never used up. There is no rank above ★6, so ★6 cannot be {rankUp}.",
  "manual.farm.history":
    "Each run adds a row with its battles, its energy and how it ended. The run that plays stands on top. Click a row to see more below. The bin removes the run. The Settings say how long runs stay: {keep}.",
  // The Shard Tracker page (src/pages/SummonsPage.tsx). Mercy, the shard names and
  // the rarities are the game's own words.
  "summons.watchHint":
    "The app counts each summon while the game runs. Set the counts by hand for summons made while the app was closed.",
  "summons.eventsTitle": "Summon events / Tournaments",
  "summons.eventsTip":
    "The game's events and tournaments that pay points for summons, with your points now. A summon raises them.",
  "summons.eventPoints": "{points} {points|one:point|other:points}",
  "summons.eventNext": "Next milestone at {points}",
  "summons.eventsDone": "Every milestone reached",
  "summons.noRules":
    "Start the game once. The app then reads the game's summon chances and starts counting.",
  "summons.cardTip":
    "Each count is the summons since the last champion of that rarity from here.\nOnly a summon of that rarity resets its count. A Legendary leaves the Epic count running.",
  "summons.sinceHead": "Since the last",
  "summons.countHead": "Summons",
  "summons.next": "Next summon",
  "summons.nextMany": "Next {count}",
  "summons.allHead": "All {count}",
  "summons.allHeadBare": "All",
  "summons.allRange": "{low}–{high}",
  "summons.nextTip": "{chance} chance that the next summon is a {rarity}.",
  "summons.nextMercyTip":
    "{chance} chance that the next summon is a {rarity}.\nMercy raised it from {base}.",
  "summons.nextManyTip":
    "If you summon {count} more: {chance} chance of at least one {rarity}. About {mean} on average.",
  "summons.nextManyRangeTip":
    "If you summon {count} more: {range} {rarity} in {share} of 10 cases. About {mean} on average.",
  "summons.nextManyRangeSureTip":
    "If you summon {count} more: {range} {rarity} in {share} of 10 cases. About {mean} on average.\nMercy makes {sure} certain.",
  "summons.allTip":
    "If you summon all {count}: {chance} chance of at least one {rarity}. About {mean} on average.",
  "summons.allRangeTip":
    "If you summon all {count}: {range} {rarity} in {share} of 10 cases. About {mean} on average.",
  "summons.allRangeSureTip":
    "If you summon all {count}: {range} {rarity} in {share} of 10 cases. About {mean} on average.\nMercy makes {sure} certain.",
  "summons.allNoneTip": "You hold none to summon with.",
  "summons.allUnreadTip": "What you hold is read while the game runs.",
  "summons.allClosedTip":
    "Nothing to summon with now. Prism Crystals summon only during their event.",
  "summons.mercyHead": "Mercy",
  "summons.lastHead": "Last",
  "summons.lastTip": "{name} came after {count} {count|one:summon|other:summons}.",
  "summons.lastTipBare": "{name} was the last one. The app counted no summons before it.",
  "summons.lastNone": "No {rarity} seen yet",
  "summons.youHead": "You",
  "summons.youTip": "{hits} of your {count} {count|one:summon|other:summons} the app saw",
  "summons.youNone": "–",
  "summons.setCountName": "Set the {rarity} count",
  "summons.setCountTip": "Click to enter the summons since your last {rarity}.",
  "summons.gameCountLabel": "Kept by the game",
  "summons.seenLabel": "Summons seen",
  "summons.seenTip": "Every summon the app saw from this shard.",
  "summons.mercyInName": "Mercy to come",
  "summons.mercyInTip":
    "Mercy starts after {count} more {count|one:summon|other:summons} without a {rarity}. Until then the chance stays at {chance}.",
  "summons.certainInName": "Mercy on",
  "summons.certainInTip":
    "Mercy is on: each summon without a {rarity} adds {step}. One is certain within {count} {count|one:summon|other:summons}.",
  "summons.noMercy": "No Mercy",
  "summons.noMercyTip": "Its chance never rises. The count still says how long you have waited.",
  "summons.recentEmpty": "No summons seen yet.",
  "summons.gameCounts": "The game keeps these counts",
  "summons.setFailed": "The count did not change: {error}",
  "summons.event": "Event",
  "summons.eventTip": "{name}\nThe event's chances count until {when}.",
  "manual.summons.title": "How the Shard Tracker works",
  "manual.summons.countsHead": "The counts",
  "manual.summons.count":
    "A number under {count} is the summons since your last champion of that rarity. Only that rarity sets it back to 0. So a Legendary leaves the Epic count running.",
  "manual.summons.recent": "The portraits",
  "manual.summons.faces":
    "{recent} are your last {n} {n|one:summon|other:summons} from that shard, the newest at the right.",
  "manual.summons.oddsHead": "Your chances",
  "manual.summons.manyHead": "The column beside it",
  "manual.summons.haul":
    "Once one is all but sure, both columns show how many you get instead. They show a number or a range, such as 31–41. It holds in {share} of 10 cases.",
  "manual.summons.dash":
    "A dash under {all} means there is nothing to count. You hold none, the app has not read it yet or the event is over. Hover it to see which.",
  "manual.summons.ringsNoMercy":
    "A rarity without Mercy has no tick and no brighter stretch. Its ring is full after the summons one takes on average. One is still not certain then.",
  "manual.summons.tabSpecial": "Events and Remnants",
  "manual.summons.eventHead": "During a summon event",
  "manual.summons.gameHead": "Cursed Remnants and Prism Crystals",
  "manual.summons.prism":
    "Prism Crystals summon only during their event. Between events, their card keeps the chances the app read last.",
  "manual.summons.what":
    "The game raises your chance for a rarity after many summons without it. That is Mercy. Each shard has a card that keeps count for you. Cursed Remnants and Prism Crystals have one too.",
  "manual.summons.watch":
    "While the game runs, the app sees each summon you make. A champion from a reward or a quest never counts.",
  "manual.summons.tabCard": "The card",
  "manual.summons.tabRings": "The rings",
  "manual.summons.odds":
    "{next} is the chance that your next summon is that rarity, Mercy included. {beside} is the chance of at least one in the next {many}.",
  "manual.summons.all":
    "{all} is the chance of at least one if you summon everything you hold. The number beside it is how many that is.",
  "manual.summons.last":
    "{last} is the last champion of that rarity the app saw. Its number is how many summons it took.",
  "manual.summons.you":
    "{you} is your own rate: how often that rarity came out of the summons the app saw. {seen} at the top right is how many it saw.",
  "manual.summons.mercy":
    "An hourglass is {wait}: so many summons are left until Mercy starts. A rising arrow is {on}: so many are left until one is certain. A dash is {none}: Mercy never raises the chance for that rarity.",
  "manual.summons.set":
    "Summoned while the app was closed? Click the number and enter the right one. The app counts on from there.",
  "manual.summons.ringsWhat":
    "Each ring is one rarity, the rarest outside. A full ring is the whole way from your last champion of that rarity to a certain one.",
  "manual.summons.ringsParts":
    "{count} sits at the end of your count. It starts at the top and runs clockwise as you summon. {tick} marks where Mercy starts. {stretch} runs from the tick to the end. There each summon adds to the chance.",
  "manual.summons.ringsNot":
    "The brighter stretch is not your count. A ring can look mostly full while your count still sits at the top.",
  "manual.summons.ringsGlow": "Once Mercy adds, the ring glows and a light runs along your count.",
  "manual.summons.ringCount": "The spark",
  "manual.summons.ringTick": "The tick",
  "manual.summons.ringStretch": "The brighter stretch",
  "manual.summons.event":
    "A card shows {event} while a summon event runs for its shard. Its chances are then the event's. Hover it to see when the event ends.",
  "manual.summons.eventsHead": "Event points",
  "manual.summons.events":
    "While a summon event or a champion chase runs, a card at the top shows your points in it. It also shows the next milestone and its rewards. Each summon the app sees reads them again.",
  "manual.summons.example.event": "Champion Chase",
  "manual.summons.game":
    "The game keeps the count for Cursed Remnants itself. The app reads it, so you cannot set it by hand.",
  "routine.new": "New routine",
  // The page's "?" (`ROUTINE_MANUAL`, src/pageManuals.ts).
  "manual.routine.title": "How the Routine page works",
  "manual.routine.tab.fight": "Battle modes",
  "manual.routine.tab.run": "Playing",
  "manual.routine.shot.routine": "Daily battles",
  "manual.routine.shot.teamB": "Fast team",
  "manual.routine.shot.teamC": "Tanky team",
  "manual.routine.shot.teamD": "Reserve team",
  "manual.routine.shot.enemyA": "Enemy one",
  "manual.routine.shot.enemyB": "Enemy two",
  "manual.routine.shot.enemyC": "Enemy three",
  "manual.routine.legs.kinds":
    "{team} plays one of your teams at the place it is used at. Every other step picks its own battles at its place.",
  "manual.routine.legs.heading": "Changing steps",
  "manual.routine.legs.aside":
    "{aside} turns a step off. The routine leaves it out until you turn it on again.",
  "manual.routine.legs.locked": "Steps cannot change while the routine plays.",
  "manual.routine.legs.more":
    "You can have several routines. The button at the top left shows the one you picked. Click it to pick another one. {add} makes a new one. Right-click it to rename or delete the routine.",
  "manual.routine.log.heading": "What the steps did",
  "manual.routine.log.days":
    "{before} and {pick} show the days before. {keep} on the Settings page says when the app deletes old days. Arena battles stay longer.",
  "manual.routine.log.step":
    "Click a step in {steps} to see only its own rows. Click it again to see every step.",
  "manual.routine.log.battle":
    "Click an arena battle in this list to open it. Its win chance opens {chances} on {arena}. There you see its enemy list and why the battle was picked.",
  "manual.routine.log.now":
    "While the routine plays, the head of {log} says what it does now. That is the battle and its try or what it waits for. Beside it, the battle's time runs against the step's limit.",
  "manual.routine.log.picture":
    "{copy} in a battle's menu opens the battle and copies a picture of it. Paste it into a post to share a win or a loss.",
  "manual.routine.log.run":
    "After the routine, the head of {steps} says when it played and what it won. Each step has its own wins, losses and points. Both stay for the rest of the day.",
  "manual.routine.run.background":
    "None of the three ends the game's background battles. Stop those in the game.",
  "manual.routine.run.demonLord":
    "At the Demon Lord, {stop} asks first. It closes the game to keep the key.",
  "manual.routine.run.yours":
    "A routine never takes the game away from a battle you play yourself. That includes picking in Live Arena. The step waits and continues a few seconds after your battle.",
  "manual.routine.cantStart.keys":
    "A key step without keys counts as done. The next step plays, even with {stop}.",
  "manual.routine.shutdownEven":
    "When a step could not start or failed, the PC stays on. {cantStart} and {failed} turn it off all the same.",
  "manual.routine.shutdownWindows": "The PC stays on while another window plays or searches.",
  "manual.routine.shutdownLocked":
    "Windows can refuse to shut down while it is locked. {locked} then closes every open program and shuts down. Unsaved work is lost.",
  "manual.routine.gear.heading": "Saved gear",
  "manual.routine.gearTeam":
    "Cursed City and Grim Forest have {gearTeam} instead. Each champion of that team who fights gets their saved gear. Everyone else keeps what they wear.",
  "manual.routine.gearWhen":
    "An arena or key step checks the gear before each battle. A team step equips once before its first battle. Live Arena equips the whole team once before it looks for an enemy.",
  "manual.routine.besideSteps":
    "Meanwhile the steps at Cursed City, Grim Forest and the arenas play. The other steps wait until the background battles end.",
  "manual.routine.besideHeld":
    "A step may still need a champion or piece from those battles. Then Classic Arena waits until they end. Cursed City and Grim Forest skip that stage and play it afterwards. In Tag Team Arena, the champions keep the gear they wear.",
  "manual.routine.fight.where":
    "In most steps, this is a card of its own. In arena steps, Faction Wars and Iron Twins, each team's row has its own battle mode.",
  "manual.routine.fight.limitHeading": "Retries and the time limit",
  "manual.routine.fight.limit":
    "{maxMinutes} gives up a battle that takes too long. It counts as a loss. Quick battles and background battles have no limit. Paused time does not count.",
  "manual.routine.fight.newGear":
    "{newGear} handles the gear a step's battles drop like a farm does: {upgrade} and {sell}, both by your sellfile. It is off until you turn it on. A team step does it after each battle. The Cursed City and the Grim Forest do it between stages. Each step does it once more at its end.",
  "manual.routine.arena.enemiesHeading": "Which enemies it plays",
  "manual.routine.arena.limits":
    "{team} and {account} skip enemies that are too strong. Leave a box empty for no limit.",
  "manual.routine.arena.chance":
    "{minChance} skips enemies the app expects to lose to. A team with fewer than {n} recorded {n|one:battle|other:battles} plays anyway, because its win chance is not sure yet.",
  "manual.routine.arena.avoid":
    "{avoid} skips an enemy after a loss. They are played again when their team changes, their power falls or the loss is old enough.",
  "manual.routine.arena.teamsHeading": "Which teams play",
  "manual.routine.arena.pickTeam":
    "{best} compares the ticked teams for each enemy. {order} always uses the first one.",
  "manual.routine.arena.pickWon":
    "With {best}, a team that beat this same enemy team last time plays again, whatever the chances say. {minChance} does not skip it. Each retry after a loss plays that team again. A loss past the last retry ends it. A change of gear on either side ends it too.",
  "manual.routine.arena.rows":
    "Each row has its own battle mode and {prePlay}. An unticked team's row is dimmed. With {gear} on, an orange gear sign marks a team with no saved gear to equip.",
  "manual.routine.arena.record":
    "Beside each team stands its record in this arena. It counts only the battles its champions played in the gear this row brings. With {gear} on, that is the team's saved gear. With it off, it is the gear they wear now. The win chance reads the same gear. Two teams with the same champions in other gear each show their own record.",
  "manual.routine.arena.hide":
    "The search box finds a team by its name or by a champion's name. {hide} takes a team out of this step's list. The eye beside the search box shows the hidden teams again. A ticked team always stays in the list.",
  "manual.routine.arena.tagHeading": "Three teams in Tag Team Arena",
  "manual.routine.arena.tag":
    "Tick at least three teams that share no champion. With saved gear on, they cannot share a saved piece either. A red warning sign marks a team that fits in no battle. An orange one, beside its number of battles, marks a team that some ticked team never plays with. When no three can play together, the step cannot start. {order} picks which three play and who meets whom.",
  "manual.routine.arena.tagQuick":
    "A match is one {quick} only when all three teams are set to it. Otherwise the battles play one at a time. A team on {quick} then plays {auto}.",
  "manual.routine.arena.timesHeading": "Number of battles",
  "manual.routine.arena.times":
    "{tokens} plays as long as you have tokens. {day} also counts the battles you played yourself today.",
  "manual.routine.arena.within":
    "{within} keeps refills that last longer. With 24, the step uses only those that run out within a day.",
  "manual.routine.arena.lostRefill":
    "In Tag Team Arena, the step always uses a refill that runs out before 00:00 UTC. In Live Arena, it always uses one that runs out before the arena opens again.",
  "manual.routine.arena.listHeading": "A new enemy list",
  "manual.routine.arena.listEarly":
    "{early} counts those enemies as unplayable too. Without it, the step ends when only they are left.",
  "manual.routine.arena.listBuy":
    "{buy}: the step does not wait for the free list. {gems} limits its gems a day.",
  "manual.routine.arena.listWait":
    "While a step waits for its free list, the next steps play. It continues when the step that plays ends. In Cursed City and Grim Forest, it continues between two battles.",
  "manual.routine.arena.watchHeading": "The enemy list",
  "manual.routine.arena.avoidNow":
    "Right-click an enemy there to avoid them or to play them again.",
  "manual.routine.arena.why":
    "{why} shows how a win chance adds up. Each line adds to the chance or takes from it.",
  "manual.arena.chances.pick":
    "First it explains the battle the list plays next. Click an enemy on the list to see why they would play.",
  "manual.routine.la.rewardsHeading": "Rewards and tokens",
  "manual.routine.la.tokens": "{tokensOut} works as in the other arenas.",
  "manual.routine.la.handsHeading": "Stopping and taking over",
  "manual.routine.run.liveFound":
    "If an enemy is found first, {finish} plays that battle to its end. {stop} does nothing until you click it again.",
  "manual.routine.cb.heading": "Which difficulties get keys",
  "manual.routine.cb.cannot": "A difficulty that cannot win its top chest today gets no keys.",
  "manual.routine.cb.kept":
    "A key marked “{reserve}” is kept for the next day. Keys marked “{spare}” wait until every {every} difficulty has been played once today.",
  "manual.routine.cb.moreHeading": "Chests and more keys",
  "manual.routine.cb.chests": "{collect} collects them before the first battle.",
  "manual.routine.cb.inbox":
    "{inbox} claims keys when you have none left and a chest can still be won. {within} leaves keys that last longer in the Inbox.",
  "manual.routine.fw.heading": "Setting the crypts",
  "manual.routine.fw.row":
    "{stage} on “{highest}” plays the highest stage you won. The button beside the battle mode picks the team. “{game}” is the one the game remembers for that crypt.",
  "manual.routine.fw.background":
    "{background} lets the game repeat the stage with all the crypt's keys. When a battle is lost, the game continues only if {retries} is above 0.",
  "manual.routine.fw.dayHeading": "Each day",
  "manual.routine.fw.push":
    "{push} tries one stage higher before the keys are spent. It works only with the stage on “{highest}”.",
  "manual.routine.fw.retries":
    "A lost battle keeps its key. {retries} says how many times in a row the app tries again.",
  "manual.routine.fw.tagKey":
    "{claim} claims one more crypt key. When a later Tag Team Arena step must earn that key first, the Faction Wars step waits for it.",
  "manual.routine.it.heading": "Setting the affinities",
  "manual.routine.it.refill":
    "{refill} buys the day's one refill when the keys run out. It must fit into the gems a day under {settings}. When the gems left today do not cover the price, the app buys nothing.",
  "manual.routine.it.background":
    "{background} plays the stage until the keys are spent. The app first turns off the game's own setting that buys keys with gems. Only {refill} buys keys then.",
  "manual.routine.it.retries":
    "A lost battle keeps its key but costs energy. {retries} says how many times in a row the app tries again.",
  "manual.routine.dt.heading": "The climb",
  "manual.routine.dt.lost": "The climb stops when a floor is lost after all {retries}.",
  "manual.routine.dt.auto": "{autoClimb} lets the game climb until the next boss floor.",
  "manual.routine.dt.bossHeading": "Boss floors",
  "manual.routine.dt.bosses": "With {bosses} off, the climb stops at the next boss floor.",
  "manual.routine.dt.bossTeam":
    "A boss floor is played by your team used at that floor. Without one, the game's team plays.",
  "manual.routine.dt.bossHow":
    "After a background climb, {bossHow} says how boss floors and secret rooms are played. Otherwise they use the battle mode of the climb.",
  "manual.routine.dt.silverHeading": "Silver keys",
  "manual.routine.dt.silverMode": "{mode}: {detail}",
  "manual.routine.dt.farm":
    "{farm} is the boss that the remaining silver keys play. If you have not beaten that boss in this rotation, the app plays the highest boss you won.",
  "manual.routine.cc.orderHeading": "Which stage is next",
  "manual.routine.cc.teamHeading": "Teams and battle plans",
  "manual.routine.cc.plan":
    "Your own team plays its own battle plan, even with {best} picked. {how} counts for the game's teams and for a team of yours without a battle plan. {plan} borrows the skill priorities of the team beside it.",
  "manual.routine.cc.gear":
    "{gearTeam} equips the champions on the game's teams. A team used at a stage wears its own saved gear. With “{none}”, nobody changes gear.",
  "manual.routine.lost.heading": "After a lost stage",
  "manual.routine.lost.retries":
    "{retries} says how many times the app tries a lost stage again. Then it plays the next one.",
  "manual.routine.lost.today":
    "A stage lost after all its retries is skipped until 00:00 UTC. A later routine that day skips it too.",
  "manual.routine.lost.gaveUp":
    "A battle that is not won is lost. A battle you give up yourself in the game is lost too.",
  "manual.routine.lost.notOpen":
    "A stage that does not open is skipped. After two in a row, the next difficulty plays.",
  "manual.routine.gf.walkHeading": "How it walks the map",
  "manual.routine.gf.walk":
    "The step plays one zone at a time, the easy zone first. In a zone, it plays the stages, chests and altars before the bosses.",
  "manual.routine.gf.walkEmpty":
    "When nothing is in reach, it opens empty steps that show more of the map. After that, it walks empty steps to find an ambush, a chest or a charm. It looks for ambushes until {stages} {stages|one:stage is|other:stages are} won. Empty steps cost Distorted Energy too. When nothing is left, the next difficulty plays.",
  "manual.routine.gf.crowns":
    "The final boss opens only with all {crowns} Grim Crowns of its difficulty. Until then, the step leaves it out and plays the rest.",
  "manual.routine.gf.first": "{first} picks the difficulty that gets the Distorted Energy first.",
  "manual.routine.gf.rolesHeading": "Roles",
  "manual.routine.gf.champs":
    "{champs} picks a role's champions. Put the champion you want most first. Drag a portrait to move it.",
  "manual.routine.gf.removeAll":
    "{removeAll} beside it takes every champion off the role after asking first.",
  "manual.routine.gf.copyRoles":
    "{copy} replaces your roles with those of a Live Arena team. Only champions in a Grim Forest deck come along. Every count in the step's pick order goes back to 0.",
  "manual.routine.gf.picksHeading": "Who plays",
  "manual.routine.gf.picksNone":
    "When none of them is drawn, the app uses the order of the deck team. The app makes this team from your deck in the game. You can change its order on the Teams page.",
  "manual.routine.gf.fill": "{fill} says which role comes first when there is not room for all.",
  "manual.routine.gf.tries":
    "Each retry can have a pick order of its own. {same} removes it again.",
  "manual.routine.gf.bossHeading": "Bosses",
  "manual.routine.gf.own":
    "{own} gives these bosses their own pick order and leader aura. {edit} changes which bosses the row is for.",
  "manual.routine.gf.traitsHeading": "Trait cards",
  "manual.routine.gf.traits":
    "Now and then, the game offers trait cards. The app takes the one with the stat that stands first. Drag a stat to move it.",
  "manual.routine.gf.limitsHeading": "Retries and redraws",
  "manual.routine.gf.retries":
    "{retries} says how often a lost stage is tried again. A stage lost after that is skipped until 00:00 UTC.",
  "manual.routine.gf.redraws":
    "{redraws} limits the redraw tokens the step spends. It redraws when the draw holds fewer champions of a pinned role than its count.",
  "manual.routine.gf.redrawAfter":
    "{after} also redraws after losses. With 2, the first two tries use the same draw. Every later try gets a new one.",
  "manual.routine.tab.arena": "Arena steps",
  "manual.routine.legs.what":
    "A routine plays its steps one after another, from the top down. {add} lists every kind of step.",
  "manual.routine.legs.edit":
    "Double-click a step to edit it. Drag it up or down to change the order. Drag it onto the delete bar to remove it.",
  "manual.routine.legs.now":
    "A step's card says what the step spends and how much of it you have, such as tokens or keys. While an arena step plays, its card says where the game is. {chances} on an arena step opens its enemy list on {arena}. While the step plays, the button has the next battle's win chance.",
  "manual.routine.legs.today":
    "{log} lists every battle and note of today, newest first. The mark on a row stands for the place its step plays, such as a shield for the Demon Lord. Point at it to see the place. A team's step has the first letters of the team instead. While a step plays a battle, that battle stands on top with a turning mark and its time so far. When it ends, the battle's own row replaces it.",
  "manual.routine.log.fold":
    "The same battle played again in a row collapses into one row, with the gear notes between. It shows how many of its battles were won and how many lost. Click it to expand each one. Ctrl-click expands or collapses all of them.",
  "manual.routine.run.heading": "Playing and stopping",
  "manual.routine.run.play":
    "{play} starts the routine at its first step. A step ends when its battles are played or its keys or tokens run out. Then the next step starts.",
  "manual.routine.run.playAt":
    "Right-click {play} or click its arrow. {playAt} starts the routine once, at a time of day or after a wait. The line beside it says when and counts down. The same menu takes it back. The app forgets that time when it closes.",
  "manual.routine.run.stop":
    "{pause} pauses before the next turn and the next battle. {finish} plays this battle to its end and then ends the routine. {stop} ends it now and gives the battle up.",
  "manual.routine.run.live":
    "{stop} during a battle loses it. While the step looks for an enemy, {stop} and {finish} ask the game to stop looking.",
  "manual.routine.run.livePause":
    "{pause} hands the game to you. You pick, ban, set the leader and play the battle yourself. {resume} gives it back to the routine. The app continues from your picks. It plays a battle in the step's battle mode.",
  "manual.routine.cantStart.what":
    "{cantStart} picks between {skip} and {stop}. A step cannot start when its place is closed or no team can play. An arena step without tokens cannot start either.",
  "manual.routine.cantStart.failed":
    "A step that fails ends the routine. Its line in the list says why. A step that plays beside background battles does not end the routine when it fails.",
  "manual.routine.gems":
    "{gems} limits what all steps together spend on enemy lists and refills. Beside it stand the gems used today. An arena step also has its own limit. The lower one counts.",
  "manual.routine.gearEach":
    "With {gear} on, a step first equips the saved gear of your team with exactly the same champions. In an arena, that gear comes only from a team built for that arena and still in the step's list. In Tag Team with two such teams, the battle takes the one sharing no gear with its other teams. Only the champions who play the battle get gear, never the rest of the team. Outside the arenas, a team step equips every champion of a bigger team. When the game refuses one, the next one plays.",
  "manual.routine.gearFailed":
    "A champion battles without a saved piece that is gone from your account. When the gear of one battle does not fit in your storage, no gear moves. When a piece cannot be equipped, the step is skipped and its list says why. Champions get back the gear they wore at the start. The step then counts as one that cannot start. If it played a battle before, its mark says {partial}.",
  "manual.routine.shutdown":
    "{shutdown} turns the PC off after the last step. {stop} and {finish} never turn it off. The app asks before the start and waits {start} {start|one:second|other:seconds}. It asks again before the shutdown and waits {end} {end|one:second|other:seconds}. No answer counts as yes.",
  "manual.routine.run.onlyStep":
    "Right-click a step and pick {only} to play that step alone. {restore} still runs when it ends. When the routine shuts down the PC, the app asks first. The PC stays on unless you pick {shutDown}.",
  "manual.routine.restoreGear":
    "{restore} gives champions their old gear back when the routine ends. It does not matter how it ends: finished, stopped by you or by an error. A slot that was empty before keeps its new piece. While background battles still run, the gear stays as it is.",
  "manual.routine.beside.heading": "Background battles",
  "manual.routine.besideGear":
    "Champions in background battles cannot change gear. The app equips the later steps that play beside them first.",
  "manual.routine.beside":
    "{background} in Faction Wars and Iron Twins lets the game play on its own. In the Doom Tower, {autoClimb} does the same.",
  "manual.routine.fight.who":
    "{how} says who plays the turns. With {auto}, the game plays them. With {best}, the app looks for the best skill at every turn. With {plan}, it follows a battle plan.",
  "manual.routine.fight.borrow":
    "A team saved in the game has no battle plan. It uses the plan of your team with the same champions. Without such a team, {plan} cannot be picked in its row.",
  "manual.routine.fight.lost":
    "When a battle plan is gone later, the team plays {auto}. A warning mark on its row says so.",
  "manual.routine.fight.teamHeading": "Team steps",
  "manual.routine.fight.team":
    "{times} and {misses} work as on the Battle page. So does the team's battle goal. {how} counts for this step alone.",
  "manual.routine.fight.superRaid":
    "{superRaid} is there where the team's place has it, grayed out elsewhere. Each battle then costs double energy and gives double loot. With 0 battles, the step plays until your energy runs out. It never starts a battle your energy cannot pay for. The last battle is a normal one when your energy is short for a Super Raid.",
  "manual.routine.fight.ahead":
    "{prePlay} plays each battle ahead to its end before it starts. A battle that would miss the goal restarts at once. Each team row has its own. A step with it on shows a chip that says so. Live Arena and Tag Team Arena do not have it.",
  "manual.routine.fight.demonLord":
    "At the Demon Lord, {quick} works only where the game offers it. The other difficulties then play {auto}. {prePlay} has no goal to meet there, so it offers only {search}. It looks for the most damage, then plays the best skill casts it found.",
  "manual.routine.fight.retry":
    "Arena and key steps have their own {retries}. A team's rules for the result screen are not used there.",
  "manual.routine.arena.pick":
    "The step picks its enemies from the game's list. It skips enemies you already beat on this list.",
  "manual.routine.arena.teams":
    "{who} lists the game's saved teams and your own teams used at the arena. Tick those that may play.",
  "manual.routine.arena.loss":
    "{afterLoss} sets how often the step tries the same enemy again. Each retry costs a token. {next} changes the team for the retry.",
  "manual.routine.arena.tokens":
    "{tokensOut} says what happens without tokens. {end} spends nothing more. {held} never costs gems. {buy} costs gems once no refill is left.",
  "manual.routine.arena.late":
    "In Tag Team Arena, {minSession} buys nothing shortly before your tokens refill at 00:00 UTC. With 5, the last purchase is at 23:55 UTC. In Live Arena, the minutes count until it closes. With less time left, the step also keeps the refills that last longer.",
  "manual.routine.arena.list":
    "The game gives a free list every 15 minutes. {free} takes it when no enemy on the list can be played.",
  "manual.routine.arena.watch":
    "{enemies} is the enemy list as a routine's arena step sees it. The line under an enemy says which team plays them or why they are skipped.",
  "manual.arena.chances.teams":
    "Each enemy shows the chance of every arena team in your routines, best first. While a step plays, the enemy it plays next shows the team that plays. An enemy it skips says why. Each team counts in the gear its step puts on. A team from a routine you have not picked on the Routine page shows that routine's name. A click on an enemy explains your best team against them and a click on another team explains that one.",
  "manual.arena.chances.enemy":
    "Beside an enemy's name stand their clan and account power when the line has room. An enemy on {list} shows {mark}.",
  "manual.arena.chances.play":
    "{play} plays the battle it explains one time: that team against that enemy. The team wears its step's gear and plays its way. Its menu picks another way for this battle. A battle uses a token.",
  "manual.arena.chances.open":
    "Before any list was read, a button opens Classic Arena or Tag Team Arena in the game. It is dimmed while a battle or a routine plays.",
  "manual.arena.chances.when":
    "While a step plays, it is the list in the game now. When you open Classic Arena or Tag Team Arena in the game yourself, the app reads that list. It reads it again when the screen opens anew or shows a new list. The app only reads this screen and never opens it. Otherwise it is the last list read, with its time and where it came from. Without an arena step, the chances use all your saved teams in the game.",
  "manual.routine.la.team":
    "{team} picks one of your teams used at Live Arena. Without a pick, the first one plays. Its draft calls, roles, bans and leader order decide the picks.",
  "manual.routine.la.more":
    "The step collects quest rewards as they come ready. {season} also collects the milestones and the chest.",
  "manual.routine.la.signUp":
    "Between seasons, the game asks for a Win Streak sign-up before it finds an enemy. {signUp} does it and costs one ticket. Without it, the step ends there.",
  "manual.routine.cb.days":
    "Set each difficulty under {difficulties}. {every} gets keys first, until its top chest is won. {spare} gets the keys that are left over.",
  "manual.routine.cb.plan":
    "{plan} shows where each key goes. It also says how soon to play again. If you play later, a new key is lost.",
  "manual.routine.cb.planHeading": "Where each key goes",
  "manual.routine.arena.whyHeading": "Why it picked them",
  "manual.routine.fw":
    "Set each crypt once under {crypts}. The app then plays those open on the day.",
  "manual.routine.it":
    "Set each affinity once under {affinities}. The game opens one affinity a day. The app plays that one.",
  "manual.routine.dt":
    "{first} picks the difficulty that climbs first. {team} plays every normal floor. Without a pick, the app uses the team the game remembers for each floor.",
  "manual.routine.dt.silver": "Each rotation has its own setting.",
  "manual.routine.cc":
    "A stage is played by your team used at that stage. Without one, the game's team plays.",
  "manual.routine.cc.order":
    "{first} picks the difficulty to start with. {next} starts with the hardest or the easiest stage. {amius} plays Amius early or after everything else.",
  "manual.routine.gf.roles":
    "A role is a list of champions who do the same thing, such as reviving. Every Grim Forest step uses the same roles. {add} makes a new one. The champion filters on every page can show a role or a deck.",
  "manual.routine.gf.picks":
    "{picks} says how many champions of each role to take from the draw. With 1 damage dealer and 1 reviver, two champions play, even if more would fit.",
  "manual.routine.gf.must":
    "A line is a requirement only while its pin {must} beside the count is pinned. Then the app draws again when a draw holds fewer champions of that role. An unpinned line only takes up to its count and plays on with fewer. The boss waits for a later draw when it is still short after the redraws.",
  "manual.routine.gf.aura":
    "{aura} decides who leads. Of the picked champions, the one whose aura stands first in this order leads. If two have that aura, the bigger one counts. {skillStat} is the stat that most of them hit with. Only auras that work in every battle count. Without one, the first champion of the pick order leads.",
  "manual.routine.gf.gear":
    "Each difficulty has its own {gearTeam}. A new step uses the deck team, so the saved gear of that team is equipped. With “{none}”, nobody changes gear.",
  "manual.routine.gf.bosses":
    "{addBosses} makes a row for one or more bosses. The button beside their names picks how they are played. On “{none}”, they are played like the rest of the difficulty.",
  "manual.routine.gf.copyBoss":
    "The {copy} on a row copies it to the other difficulty. That difficulty must be ticked. A row there with one of these bosses is replaced.",
  "manual.routine.gf.copyWho":
    "The {copy} copies the pick order, the leader aura and the gear team. They replace those of the other difficulty.",
  "manual.routine.copyMid": "copy button",
  "manual.routine.gf.goblin":
    "A Golden Goblin counts as won when one battle reaches its highest damage reward. With {best} or {plan}, the app gives up the battle there. The game then shows it as lost. A battle that falls short is retried like any loss. Once a reward is won, another try costs no Distorted Energy.",
  "manual.relics.lackHead": "Too little for the goal",
  "manual.relics.runSix":
    "In the picture, a rank 3 relic aims at rank 6, level 18. First the run makes a rank 3 food relic from a rank 2 one. Each rank up then uses food relics of other rarities and Basalt.",
  "manual.relics.lackSix":
    "Here the same relic has the same goal, but Basalt of rank 4 and 5 is not ticked under {may}. The run gets to rank 4 and levels it to 12. The panel lists the Basalt still missing.",
  "manual.arena.detail.draft":
    "{picks} lists them in the order made. A red ⊘ marks a ban, a blue ★ the leader. A person marks your step, crossed swords theirs. After your step a symbol says why: a draft call, an order, the members or the game. Its hover says which.",
  "routine.renameTitle": "Rename routine",
  "routine.delete": "Delete routine",
  "routine.deleteConfirm": "Delete {name}?",
  "routine.deleteConfirmDetail": "Its steps are gone for good.",
  "routine.none": "No routine yet",
  "routine.legs": "Steps",
  "routine.legsCount": "{count} {count|one:step|other:steps}",
  "routine.tokensLeft": "{count} {count|one:token|other:tokens}",
  "routine.empty": "No steps yet. Add one below.",
  "routine.addStep": "Add step",
  "routine.addTeam": "Play a team",
  "routine.addClassic": "Classic Arena",
  "routine.addTagTeam": "Tag Team Arena",
  "routine.classicShort": "CA",
  "routine.tagTeamShort": "TTA",
  "routine.noTeams": "No team has a place yet",
  "routine.play": "Play",
  "routine.playDead": "Connect to the game first.",
  "routine.playMenu": "Routine menu",
  "routine.startAtMenu": "Play later…",
  "routine.startAtDetail": "Plays this routine once, at a time you pick or after a wait.",
  "routine.startAtTitle": "Play {name} later",
  "routine.startAtAction": "Set",
  "routine.startAtField": "Time",
  "routine.startBy": "Start",
  "routine.startByTime": "At a time",
  "routine.startByWait": "After a wait",
  "routine.startWaitHours": "Hours",
  "routine.startWaitMinutes": "Minutes",
  "routine.startWaitSeconds": "Seconds",
  "routine.startWaitToday": "Today at {time}",
  "routine.startWaitTomorrow": "Tomorrow at {time}",
  "routine.startWaitRange": "Pick more than 0 seconds and less than 24 hours.",
  "routine.startsLeft": "{span} left",
  "routine.startAtToday": "Today",
  "routine.startAtTomorrow": "Tomorrow",
  "routine.startsAt": "Waiting to play {name} at {time}",
  "routine.startsTomorrow": "Waiting to play {name} tomorrow at {time}",
  "routine.dontStartAt": "Don't play {name} at {time}",
  "routine.callingOff": "Waiting for the game to stop looking for an enemy",
  "routine.callOffTooLate":
    "An enemy was found before the game stopped looking. Click “{stop}” again to give up the battle.",
  "routine.progress": "Playing step {n} of {count}",
  "routine.progressPaused": "Paused at step {n} of {count}",
  "routine.ended": "Played {n} of {count} {count|one:step|other:steps}",
  "routine.playing": "Playing against {enemy}",
  "routine.opening": "Opening {enemy}",
  "routine.puttingOnGear": "Equipping saved gear",
  "routine.puttingGearBack": "Equipping the old gear again",
  "routine.gearFailed": "Saved gear of {team} could not be equipped: {why}. The step is skipped.",
  "routine.gearBackFailed": "Old gear could not be equipped again: {why}",
  "routine.gearShared":
    "Saved gear of {team} gives one piece to two champions ({names}). Save the team's gear again. The step is skipped.",
  "routine.gearHeld":
    "These champions or their saved gear are in the background battles. This step plays after them.",
  "routine.gearHeldStage":
    "These champions or their saved gear are in the background battles. The app skips this stage.",
  "routine.gearPutOn": "Saved gear of {team} equipped on {names}",
  "routine.gearGone": "A saved piece of {names} is gone. They fight without it.",
  "routine.gearHeldFights":
    "These champions or their saved gear are in the background battles, so their gear cannot change. They fight in what they wear.",
  "routine.gearBackNoGame":
    "The game did not come back after its error. Champions keep the gear they wear now.",
  "routine.gearBackHeld": "The background battles still run, so gear stays as it is.",
  "routine.outOfTokens": "Out of tokens",
  "routine.outOfTokensWhy": "Out of tokens: {why}",
  "routine.readingList": "Reading the enemy list",
  "routine.refillUsed": "Used a refill you have",
  "routine.refillBought": "Bought a refill for {gems} {gems|one:gem|other:gems}",
  "routine.refillLate": "Less than {n} {n|one:minute|other:minutes} left: no refill bought",
  "routine.timeUp": "The app gave up after {minutes} {minutes|one:minute|other:minutes}.",
  // The live card (`NowPlaying`, src/pages/routineCards.tsx).
  "routine.startingStep": "Starting the next step",
  "routine.liveBattle": "Battle {n} of this step · try {tryN} against this enemy",
  "routine.liveTeamBattle": "Battle {n} of {count}",
  "routine.liveTeamBattleOpen": "Battle {n}",
  "routine.vs": "Against",
  // A glyph's name: its hover and its spoken name (`MEANING_GLYPHS`, src/glyphRegistry.tsx).
  "mark.winChance": "Win chance",
  "mark.battleTime": "Time per battle",
  "mark.inRelic": "In a relic",
  "mark.windows": "Windows",
  // A glyph's value beside it: minutes, a floor.
  "mark.minutes": "{n} min",
  "mark.atLeast": "≥ {value}",
  "routine.tryWon": "Won",
  "routine.tryLost": "Lost",
  "routine.clockLabel": "Battle time",
  "routine.clockOfShort": "{elapsed} / {limit}",
  "routine.givenUpAt": "Given up at {limit}",
  // Caption of the trail of game screens a battle walks through.
  "routine.phaseLabel": "In the game",
  "routine.phaseList": "Enemy list",
  "routine.phaseOpening": "Team picker",
  "routine.phaseLoading": "Saved teams",
  "routine.phasePlaying": "Battle",
  "routine.phaseResult": "Result",
  "routine.factTokens": "Tokens",
  // A leg card (`LegCard`): what it is set to do, and its teams.
  "routine.todayDots": "Today: {won} won · {lost} lost",
  "routine.chipAuto": "Auto battle",
  "routine.chipPlan": "Battle plan",
  "routine.chipBest": "Best move",
  "routine.chipQuick": "Quick battle",
  "routine.chipRefillHeld": "Refills you have",
  "routine.chipRefillWithin": "Refills running out within {n} h",
  "routine.chipRefillBuy": "Refills, bought too",
  "routine.chipMinutes": "{n} min a battle",
  "routine.chipMinutesTag": "{n} min a match",
  "routine.chipRetries": "Retries: {n}",
  "routine.chipMinChance": "Win chance {pct}% or better",
  "routine.chipAvoid": "Avoids losses",
  "routine.chipGear": "Saved gear",
  "routine.chipFixed": "Fixed order",
  "routine.waitingSkip": "{what}: {count}",
  "routine.waitingWakes":
    "The app checks the list every 30 seconds. It uses a new list from the game as soon as it comes.",
  "routine.legToday": "Step {n} · {name} · today",
  "routine.logToday": "Today, every step",
  "routine.logDay": "{day}, every step",
  "routine.legDay": "Step {n} · {name} · {day}",
  "routine.logDayBefore": "Day before",
  "routine.logDayAfter": "Day after",
  "routine.logPickDay": "Pick a day",
  "routine.logLength": "Turns and time",
  "routine.logFold": "{battles} {battles|one:battle|other:battles}, {won} won",
  "routine.logPlayingDetail":
    "The app is still playing this battle. When it ends, its row with won or lost replaces this line.",
  "calendar.monthBefore": "Month before",
  "calendar.monthAfter": "Month after",
  "routine.logDayCounts":
    "{battles} {battles|one:battle|other:battles} · {notes} {notes|one:note|other:notes}",
  "routine.logAll": "Every step",
  "routine.logNone": "Nothing played today. Every step's battles and notes appear here.",
  "routine.logNoneDay": "Nothing played that day.",
  "routine.logNoMatch": "Nothing that day matches the filter.",
  // The day list's filter (`routineLogDims`).
  "filter.log.section": "Rows",
  "filter.log.step": "Step",
  "filter.log.outcome": "Kind",
  "filter.log.won": "Won",
  "filter.log.lost": "Lost",
  "filter.log.note": "Notes",
  "routine.settingsTitle": "When it runs",
  // Why a battle (`WhyCard`, src/pages/RoutinePage.tsx), on Arena stats' Chances.
  "routine.whyNone": "No battle is picked yet.",
  "routine.whyAgain": "When it played, the chance was {pct}%.",
  "routine.whyAgainNone": "When it played, no chance was kept.",
  "routine.whyEstimated": "Worked out again",
  "routine.whyEstimatedDetail":
    "No reasons were saved for this battle. They are filled in again from what the app knows now.",
  "routine.teamUse": "{count} {count|one:battle|other:battles} · {won} won",
  "routine.nobodyLeft": "No enemy left to play",
  "routine.waitingFreeList": "Waiting for the free new list ({when})",
  "routine.waitingBattleEnd": "Waiting for the battle or Live Arena match to end",
  "routine.newListFree": "New enemy list, free",
  "routine.newListBought": "New enemy list for {gems} {gems|one:gem|other:gems}",
  "routine.noTeam": "This team has no place",
  "routine.placeLocked": "Opens at account level {level}",
  "routine.placeLockedClan": "Needs a clan",
  "routine.stateWaiting": "Waiting",
  "routine.stateLive": "Playing",
  "routine.stateDone": "Done",
  "routine.stateCantStart": "Could not start",
  "routine.statePartial": "Partly played",
  "routine.stateFailed": "Failed",
  "routine.stateSetAside": "Set aside",
  "routine.wonLost": "{won} won · {lost} lost",
  "routine.points": "{points} {points|one:point|other:points}",
  "routine.stepTally": "{won} won · {lost} lost · {points} {points|one:point|other:points}",
  "routine.runTally":
    "{from} – {to} · {won} won · {lost} lost · {points} {points|one:point|other:points}",
  "routine.times": "{count} {count|one:time|other:times}",
  "routine.untilStopped": "Until stopped",
  "routine.battlesADay": "{count} {count|one:battle|other:battles} a day",
  "routine.seriesADay": "{count} {count|one:match|other:matches} a day",
  "routine.dayPlayed": "{played} of {count} played today",
  "routine.untilTokens": "Until tokens run out",
  "routine.battlesCount": "{count} {count|one:battle|other:battles}",
  "routine.seriesCount": "{count} {count|one:match|other:matches}",
  "routine.noTeamsTicked": "No saved team ticked",
  "routine.tickedGone": "None of the ticked teams is saved any more. Tick another team.",
  "routine.tooFewTicked": "Fewer than three of the ticked teams are saved. Tick more teams.",
  "routine.noTrio":
    "No three of the ticked teams can play together: they share champions. Tick more teams.",
  "routine.noTrioGear":
    "No three of the ticked teams can play together: they share champions or saved gear. Tick more teams or turn off saved gear.",
  "routine.cantStart": "When a step cannot start",
  "routine.cantStartSkip": "Play the next one",
  "routine.cantStartStop": "Stop the routine",
  "routine.gemsPerDay": "Most gems a day for all steps together",
  "routine.gemsUsedToday": "{spent} used today",
  "routine.restoreGear": "Equip the old gear again at the end",
  "routine.shutdownOn": "Shut down the PC when the routine ends",
  "routine.shutdownOnDetail":
    "“{stop}” and “{finish}” never shut it down.\nThe app asks before the start and before the shutdown.\nNo answer counts as yes: after {start} {start|one:second|other:seconds}, then {end}.",
  "routine.shutdownEven.cantStart": "Even when a step could not start",
  "routine.shutdownEven.cantStartTip":
    "A step could not start: no energy, tokens or team, a place closed.\nTicked: the PC still shuts down. Unticked: the PC stays on.",
  "routine.shutdownEven.failed": "Even when a step failed",
  "routine.shutdownEven.failedTip":
    "A step failed: a message box, the game connection lost, a start the game refused.\nTicked: the PC still shuts down. Unticked: the PC stays on, so you can see what happened.",
  "routine.shutdownEven.locked": "Even when Windows is locked",
  "routine.shutdownEven.lockedDrawn": "Even when {windows} is locked",
  "routine.shutdownEven.lockedTip":
    "Windows can refuse to shut down while it is locked.\nTicked: the PC still shuts down without saving open work. Unticked: the PC stays on.",
  "routine.farmPlaying": "A farm is playing",
  "routine.farmPlayingDetail": "Start the routine when the farm is over.",
  "routine.shutdownStartTitle": "Start the routine?",
  "routine.shutdownStartDetail": "This routine shuts down the PC when it ends.",
  "routine.shutdownStart": "Start",
  "routine.shutdownEndTitle": "Shut down the PC?",
  "routine.shutdownEndDetail": "The routine has ended. “{cancel}” keeps the PC on.",
  "routine.shutdownNow": "Shut down",
  "routine.playOnlyStep": "Play only this step",
  "routine.playOnlyStepOff": "A routine is playing.",
  "routine.onlyStepTitle": "Shut down the PC after this step?",
  "routine.onlyStepDetail":
    "This routine shuts down the PC when it ends. Played alone, the step keeps the PC on.",
  "routine.onlyStepKeepOn": "Keep the PC on",
  "routine.onlyStepShutDown": "Shut down too",
  "routine.restoreGearDetail":
    "When the routine ends, champions a step equipped get their old gear back.\nIt does not matter how it ends: finished, stopped by you or by an error.\nA slot that was empty before keeps its new piece.",
  "routine.edit": "Edit",
  "routine.setAside": "Set aside",
  "routine.putBack": "Put back",
  "routine.teamLegTitle": "Play a team",
  "routine.teamLabel": "Team",
  "routine.timesLabel": "Times",
  "routine.timesUnit": "battles (0 = until stopped)",
  "routine.superRaidTip":
    "Each battle costs double energy and gives double loot.\nWith 0 battles, the step plays until your energy runs out. The last battle is a normal one when your energy is short for a Super Raid.",
  "routine.superRaidNone": "The team's place has no Super Raid.",
  "routine.stopAfterMisses": "Stop after missed goals in a row",
  "routine.missesUnit": "0 = never",
  "routine.enemiesNow": "Enemies now",
  "routine.freeListIn": "Free new list in {when}",
  "routine.freeListReady": "A free new list is ready",
  "routine.skipWon": "Beaten already",
  "routine.skipTeamPower": "Team power over the limit",
  "routine.skipAccountPower": "Account power over the limit",
  "routine.skipAvoided": "Avoided",
  "routine.skipNotPicked": "Not this battle",
  "routine.skipLowChance": "Win chance too low",
  "routine.skipNoTeam": "No ticked team can play",
  "routine.nextPick": "Next · {team}",
  "routine.laterPick": "Later · {team}",
  "routine.avoidThis": "Avoid this enemy",
  // The routine's and a leg's menus (`RowMenu`): what their header says.
  "routine.menuTitle": "Routine",
  "routine.legTitle": "Step {n}",
  "routine.removeLeg": "Remove step",
  "routine.newGearTitle": "New gear",
  "routine.newGearLead":
    "Only gear that drops during this step. Worn, locked and never sell pieces are never sold.\nWith “{guard}” on, saved gear is not sold either.",
  "routine.untilNoEnergy": "Until the energy runs out",
  "routine.untilNoEnergyDetail":
    "Plays until a battle costs more energy than you have. It never uses flasks, gems or energy packs.",
  "routine.gearDid": "New gear: {upgraded} upgraded, {sold} sold.",
  "routine.removeLegTitle": "Remove {name} from the routine?",
  "routine.removeLegDetail": "Its settings are gone for good.",
  "routine.why": "Why this battle",
  "routine.whyUsual": "{team}, against anyone",
  "routine.whyChamp": "{champ} on their team ({count} {count|one:battle|other:battles})",
  "routine.whyChampAll":
    "{champ} on their team ({count} {count|one:battle|other:battles} of all your teams)",
  "routine.whyTry": "Played little so far. It gets a turn.",
  "routine.whyBeaten": "Won against this same team last time.\nIt plays again.",
  "routine.whyPower": "Your power against theirs ×{ratio}",
  // Their whole team, and two of their champions together, as met before.
  "routine.whyTeam": "Their whole team ({count} {count|one:battle|other:battles})",
  "routine.whyMatchup": "{team} against this exact team ({count} {count|one:battle|other:battles})",
  "routine.whyPair": "{a} with {b} on their team ({count} {count|one:battle|other:battles})",
  // Gear compared: ours against theirs, in stat points.
  // {stat}, {ours}, {theirs}: a stat's name, drawn in its colour.
  "routine.whySpd": "Your fastest {stat} against theirs ({diff})",
  "routine.whyAccRes": "Your {ours} against their {theirs} ({diff})",
  "routine.whyResAcc": "Your {ours} against their {theirs} ({diff})",
  // A side's blessings, relics, capstone masteries and sets, as one line.
  "routine.whyBuildsOurs": "Your blessings, relics, masteries and sets",
  "routine.whyBuildsTheirs": "Their blessings, relics, masteries and sets",
  "routine.whyTotal": "Win chance against {enemy}",
  "routine.whySure":
    "The estimate is accurate to ±{pm}.\nIt rests on {count} {count|one:battle|other:battles}.",

  // ── The key legs: Demon Lord, Faction Wars, Doom Tower (src/keyLegDialogs.tsx)
  "keyLeg.clanBoss": "Demon Lord",
  "keyLeg.factionWars": "Faction Wars",
  "keyLeg.doomTower": "Doom Tower",
  "keyLeg.cursedCity": "Cursed City",
  "keyLeg.grimForest": "Grim Forest",
  "keyLeg.liveArena": "Live Arena",
  "keyLeg.ironTwins": "Iron Twins Fortress",
  "keyLeg.clanBossShort": "DL",
  "keyLeg.factionWarsShort": "FW",
  "keyLeg.doomTowerShort": "DT",
  "keyLeg.cursedCityShort": "CC",
  "keyLeg.grimForestShort": "GF",
  "keyLeg.liveArenaShort": "LA",
  "keyLeg.ironTwinsShort": "IT",
  "keyLeg.itAffinities": "Affinities",
  "keyLeg.itAffinitiesLead":
    "Set each affinity once. The app then plays the one open on the day.\nA lost battle keeps its key.",
  "keyLeg.itOpenOn": "Open {days}",
  "keyLeg.itOpenToday": "Open today",
  "keyLeg.itKeys": "{keys} of {max} {max|one:key|other:keys}",
  "keyLeg.itRefill": "Buy the key refill",
  "keyLeg.itRefillTip":
    "With no key left on this affinity's day, the app buys the day's one refill.\nIt pays the game's price, inside the routine's gems a day.",
  "keyLeg.itRefillOverCap":
    "The refill costs {price} {price|one:gem|other:gems}. The routine spends at most {gems} {gems|one:gem|other:gems} a day, so it is never bought.",
  "keyLeg.itOn": "On",
  "keyLeg.pickerTeam": "The game's team",
  "keyLeg.itGameTeams": "The game's team on each affinity's picker",
  "keyLeg.noGameTeam": "The game's team picker is empty. Pick a team in the step.",
  "keyLeg.fwGameTeams": "The game's team on each crypt's picker",
  "keyLeg.keptKeyRetriesLead":
    "A lost battle keeps its key.\nThe app then tries again up to this many times in a row.",
  "keyLeg.itUnread": "Could not sync the Iron Twins Fortress.",
  "keyLeg.itNoneTicked": "No affinity is ticked.",
  "keyLeg.itClosed": "No ticked affinity is open today.",
  "keyLeg.itNothing": "No ticked affinity can play today.",
  "keyLeg.itNoGemsLeft": "No key is left. The routine's gems left today do not cover the refill.",
  "keyLeg.itRefilled":
    "Bought the key refill for {gems} {gems|one:gem|other:gems}. Now {keys} {keys|one:key|other:keys}.",
  "keyLeg.chipAffinities": "{count} {count|one:affinity|other:affinities}",
  "keyLeg.chipItRefill": "Buys the key refill",
  "keyLeg.laNoTeam": "No team is used at Live Arena. Set one on the “{page}” page.",
  "keyLeg.laClaimed": "Quest rewards collected: {count}",
  "keyLeg.laClosed": "Live Arena is closed now",
  "keyLeg.laSearching": "Looking for an enemy",
  "keyLeg.laNoOpponent": "No enemy found",
  "keyLeg.laWalkedOut": "Stopped. The battle was given up and counts as a loss.",
  "keyLeg.laDrafting": "Picking champions, the ban and the leader",
  "keyLeg.laBattle": "Auto battle",
  "keyLeg.laBattlePlan": "Battle by the team's battle plan",
  "keyLeg.laUnread": "The battle ended, but its result did not show.",
  "keyLeg.laWon": "Won: {points} {points|one:point|other:points}",
  "keyLeg.laPool": "Picks from {count} {count|one:champion|other:champions}",
  "keyLeg.laPoolRoles": "Picks by roles from {count} {count|one:champion|other:champions}",
  "keyLeg.laTeam": "Team",
  "keyLeg.laFirstTeam": "The first team used at Live Arena",
  "keyLeg.laTeamLead": "The team's draft calls decide its picks, bans and leader.",
  "keyLeg.laRewards": "Rewards",
  "keyLeg.chipSeasonRewards": "Season rewards",
  "keyLeg.chipPlanAt": "{difficulty}: {plan}",
  "keyLeg.laSeasonRewards": "Also collect the season's milestone rewards and chest",
  "keyLeg.laWinStreakSignUp": "Sign up for Win Streak when the game asks",
  "keyLeg.laWinStreakSignUpDetail":
    "Between seasons the game asks for this before it finds an enemy. It costs one Win Streak ticket.",
  "keyLeg.laSignUpNeeded":
    "The game asks you to sign up for Win Streak before it finds an enemy. Sign up in the game. “{signUp}” in this step can do it too.",
  "keyLeg.laSignUpFailed":
    "The game still asks for the Win Streak sign-up. Do you have a Win Streak ticket?",
  "keyLeg.laHeldDetail": "The game gives you one refill after five battles in a day.",
  "keyLeg.laQuestsLead": "The app collects quest rewards when they are ready.",
  "keyLeg.laLost": "Lost: {points} {points|one:point|other:points}",
  "keyLeg.ourTeam": "A team from the app.\nThe game plays it on Auto battle.",
  "keyLeg.gameTeam": "A saved team in the game",
  "keyLeg.noTeam": "No team",
  // THE GEAR TEAM of a city or forest step: one
  // source of gear, apart from the battle mode.
  "keyLeg.gearTeam": "Gear team",
  "keyLeg.gearNone": "No gear change",
  "keyLeg.gearTeamLead":
    "The team's saved gear goes on each of its champions who play. Everyone else keeps what they wear.",
  "keyLeg.now": "Now",
  "keyLeg.howBackground": "Background",
  "keyLeg.howBackgroundDetail":
    "While a “{mode}” battle runs, only Cursed City, Grim Forest and arena steps can play.",
  "keyLeg.planDetail": "The app plays every turn by the team's battle plan.",
  "keyLeg.cbDifficulties": "Difficulties",
  "keyLeg.cbDifficultiesLead":
    "“{every}” gets keys first.\nThe other difficulties use left-over keys.",
  "keyLeg.cbFinish": "Every day",
  "keyLeg.cbSpare": "Left-over keys",
  "keyLeg.cbOff": "Off",
  "keyLeg.cbWon": "Top chest won today",
  "keyLeg.cbCannot": "Not today",
  "keyLeg.cbKeysLeft": "Keys needed: {count}",
  "keyLeg.cbDamageOf": "{dealt} of {top}",
  "keyLeg.cbPlan": "Keys until the reset",
  "keyLeg.cbPlanUnread": "The app syncs when the step plays.",
  "keyLeg.cbKept": "Kept",
  "keyLeg.cbReserve": "After the reset",
  "keyLeg.cbCannotLine":
    "The keys left today cannot win the top chest on {difficulty}. It gets no keys, so they go to the other difficulties.",
  "keyLeg.cbKeptLine": "{count} {count|one:key has|other:keys have} nothing to win today.",
  "keyLeg.cbAllUsed": "Every key today has a chest to win.",
  "keyLeg.cbTeamsNone": "No team of yours is used here.",
  "keyLeg.cbCollectRewards": "Collect every Demon Lord chest still waiting",
  "keyLeg.cbKeysOut": "When keys run out",
  "keyLeg.cbInboxKeys": "Claim keys from the Inbox",
  "keyLeg.cbInboxWithin": "Only keys running out within",
  "keyLeg.cbInboxWithinTip":
    "Keys that last longer stay in the Inbox.\nLeave it empty to claim any.",
  "keyLeg.fwCrypts": "Crypts",
  "keyLeg.fwCryptsLead": "Set each crypt once.\nThe app then plays the crypts open on the day.",
  "keyLeg.fwKeys": "{keys} {keys|one:key|other:keys}",
  "keyLeg.off": "Off",
  "keyLeg.stage": "Stage",
  "keyLeg.highest": "Highest won",
  "keyLeg.highestOf": "Highest won ({stage})",
  "keyLeg.stageN": "Stage {stage}",
  "keyLeg.fwFirst": "Before the first battle",
  "keyLeg.fwClaimTagKey": "Claim the crypt key for 5 Tag Team Arena battles",
  "keyLeg.fwEachDay": "Each day",
  "keyLeg.fwPush": "Try the next stage once a day",
  "keyLeg.dtDifficulties": "Difficulties",
  "keyLeg.dtFloor": "Floor {floor}",
  "keyLeg.dtOrder": "Climb first",
  "keyLeg.dtHardFirst": "Hard",
  "keyLeg.dtNormalFirst": "Normal",
  "keyLeg.dtClimb": "Climb · gold keys",
  "keyLeg.dtClimbTeam": "Team",
  "keyLeg.dtAutoClimb": "Background auto-climb",
  "keyLeg.dtBosses": "Boss floors",
  "keyLeg.dtBossesOn": "Play boss floors",
  "keyLeg.dtBossHow": "Bosses and secret rooms",
  "keyLeg.dtBossHowDead": "Only with “{mode}”. Otherwise they play the battle mode above.",
  "keyLeg.dtBossesLead":
    "For a boss floor, the app uses the team you set for it.\nWithout one, the app uses the game's team.",
  "keyLeg.dtSilver": "Silver keys",
  "keyLeg.dtSilverUse": "Around every boss",
  "keyLeg.dtSilverUseDetail":
    "Before each boss battle, the app plays the secret rooms with silver keys.\nAfter the win, all remaining silver keys farm the picked boss.",
  "keyLeg.dtSilverEnd": "Saved for the end",
  "keyLeg.dtSilverEndDetail":
    "The app keeps the silver keys until the climb stops. Then it farms the picked boss with all of them.\nIf the climb reached the top of the tower, the app plays the secret rooms first.",
  "keyLeg.dtRetry": "Lost floor {floor}. Starting retry {n} of {max}.",
  "keyLeg.dtRetries": "Retries",
  "keyLeg.dtRetriesLead": "After a lost battle, the app tries again up to this many times.",
  "keyLeg.dtRetriesUnit": "tries",
  "keyLeg.dtSilverBoss": "Just the boss",
  "keyLeg.dtSilverBossDetail":
    "After each boss battle, all silver keys farm the picked boss.\nThe app never plays secret rooms.",
  "keyLeg.chipSilverMixed": "Silver keys differ by rotation",
  "keyLeg.dtSilverNever": "Never",
  "keyLeg.dtSilverNeverDetail": "The app never uses silver keys.\nYou spend them yourself.",
  "keyLeg.chipEveryDay": "Every day: {list}",
  "keyLeg.chipSpare": "Left-over keys: {list}",
  "keyLeg.chipCrypts": "{count} {count|one:crypt|other:crypts}",
  "keyLeg.chipPush": "Tries the next stage",
  "keyLeg.chipTagKey": "Claims the Tag Team Arena key",
  "keyLeg.chipCollectRewards": "Collects waiting chests",
  "keyLeg.chipInboxKeys": "Inbox keys",
  "keyLeg.chipInboxWithin": "Inbox keys running out within {n} h",
  "keyLeg.chipBosses": "Boss floors",
  "keyLeg.chipSilverNever": "Keeps silver keys",
  "keyLeg.noTeamHere": "No ticked team is here",
  "keyLeg.syncFailed": "Could not sync the keys: {why}",
  "keyLeg.noClanBoss": "No clan boss here. Is the account in a clan?",
  "keyLeg.noKeyNow": "No key now",
  "keyLeg.cbNotRecorded":
    "The game did not count the last battle. The app stopped before it spent a second key on it.",
  "keyLeg.cbNothingToWin": "Nothing to win with a key now",
  "keyLeg.cbHeldForReset": "Keys kept for “{every}” after the reset",
  "keyLeg.cbPlaying": "Playing {difficulty}",
  "keyLeg.cbQuick": "Quick battle at {difficulty}",
  "keyLeg.cbInboxClaimed": "Claimed {count} {count|one:key|other:keys} from the Inbox",
  "keyLeg.cbRewardsCollected":
    "Collected the chests of {count} {count|one:difficulty|other:difficulties}",
  "keyLeg.fwClaimed": "Claimed the Tag Team Arena crypt key",
  "keyLeg.fwWaitTagKey": "Waiting for the Tag Team Arena crypt key",
  "keyLeg.fwSkipClosed": "{region}: closed today",
  "keyLeg.fwSkipNoKeys": "{region}: no keys",
  "keyLeg.fwSkipHardLocked": "{region}: Hard is not open yet",
  "keyLeg.fwSkipNoStage": "{region}: no stage to play",
  "keyLeg.fwNothing": "No ticked crypt can play today",
  "keyLeg.fwNoneTicked": "No crypt is ticked",
  "keyLeg.stageOf": "{region} · stage {stage}",
  "keyLeg.floorOf": "{difficulty} · floor {floor}",
  "keyLeg.dtTop": "Doom Tower rotation finished.",
  "keyLeg.ccStageOf": "{difficulty} · {region} {stage}",
  "keyLeg.ccBossOf": "{difficulty} · {boss}",
  "keyLeg.ccRetry": "Lost {stage}. Starting retry {n} of {max}.",
  "keyLeg.ccLost": "Lost {stage}. The app tries the next stage.",
  "keyLeg.lostToday": "Stages lost earlier today: {n}. The app skips them until 00:00 UTC.",
  "keyLeg.ccNotFit": "Your team cannot enter {stage}. The app uses the game's team there.",
  "keyLeg.ccNoneFit":
    "None of your {n} {n|one:team|other:teams} for {stage} can enter it. The app uses the game's team there.",
  "keyLeg.ccTeamOf":
    "{n} of your teams play {stage}. The app uses {team}, the first whose champions can all enter.",
  "keyLeg.ccNoTeam": "The game has no team on {stage}. The app skips it.",
  "keyLeg.heldWaiting": "Waiting for the background battles to end",
  "keyLeg.heldAgain": "The background battles ended. The app plays the skipped stages again.",
  "keyLeg.ccAwaken": "{stage} needs awakening {need}. The team has {have}, so the app skips it.",
  "keyLeg.ccDone": "Nothing left to win on {difficulty}.",
  "keyLeg.ccGameTeams": "The app uses the game's team on every stage.",
  "keyLeg.chipRetries": "{n} {n|one:retry|other:retries}",
  "keyLeg.ccWon": "{won} of {of} won",
  "keyLeg.ccOrder": "Play first",
  "keyLeg.ccNext": "Next stage",
  "keyLeg.ccHardest": "Hardest first",
  "keyLeg.ccHardestDetail": "The app starts with the hardest stage it can play and works down.",
  "keyLeg.ccEasiest": "Easiest first",
  "keyLeg.ccEasiestDetail":
    "The app starts with the easy stages of Cobblemarket and works up to Soulcross.",
  "keyLeg.ccAmius": "Amius",
  "keyLeg.ccAmiusFirst": "First",
  "keyLeg.ccAmiusFirstDetail":
    "The app plays the stages with keys and then Amius.\nAfter that, the app plays every other stage.",
  "keyLeg.ccAmiusLast": "Last",
  "keyLeg.ccAmiusLastDetail": "The app plays every other stage first.\nIt plays Amius last.",
  "keyLeg.chipAmiusLast": "Amius last",
  "keyLeg.ccRetriesLead":
    "After a lost battle, the app tries the stage again up to this many times.\nThen it plays the next stage.",
  "keyLeg.gfStageOf": "{difficulty} · {slot} · {kind}",
  "keyLeg.gfOpened": "Opened {stage}",
  "keyLeg.gfGoblinTiers": "{stage}: {reached} of {of} damage rewards won",
  "keyLeg.gfNoEnergy": "No Distorted Energy left to spend",
  "keyLeg.gfDone": "Nothing left in reach on {difficulty}",
  "keyLeg.noMap": "The map did not answer twice. The step ends here.",
  "keyLeg.gfShort":
    "{passed} of {goal} {goal|one:stage|other:stages} passed on {difficulty}. No empty step is left for a new ambush.",
  "keyLeg.gfWhyToward": "The app walks through empty steps to {stage}.",
  "keyLeg.gfWhyExplore":
    "No battle or chest is in reach on {difficulty}. The app explores the {zone}.",
  "keyLeg.gfWhySpawn":
    "Nothing is left to explore on {difficulty}. The app takes empty steps in the {zone} for a new ambush, chest or charm.",
  "keyLeg.gfBelowMinimum": "{stage} is left for a later draw: a role pinned “{must}” is short",
  "keyLeg.gfNoBossLeft":
    "No boss left on {difficulty} can be fought with its roles pinned “{must}”",
  "keyLeg.gfNoTeam": "No champion drawn for {stage}",
  "keyLeg.gfCardTaken": "Took a trait card: {stats}",
  "keyLeg.gfCardUnknown":
    "The game offered a trait card the app does not know. Pick one in the game.",
  "keyLeg.gfCardsWaiting":
    "Trait cards are waiting, but the game does not show them. Restart the game to pick one.",
  "keyLeg.gfCardsUnread": "The app could not read the trait cards. Pick one in the game.",
  "keyLeg.gfCardNotTaken": "The app could not take the trait card. Pick one in the game.",
  "keyLeg.gfOrderLead":
    "The app plays each zone's stages before its bosses.\nIt starts with the easy zone.",
  "keyLeg.gfEnergyLead":
    "{n} Distorted Energy today.\nThe app plays each zone's stages before its bosses.",
  "keyLeg.gfDeckTeam": "Grim Forest {difficulty}",
  "keyLeg.gfNoDeck": "No deck is set in the game yet.",
  "keyLeg.gfRemove": "Remove",
  "keyLeg.gfBosses": "Bosses",
  "keyLeg.gfBossesLead": "For a boss not in the list, the app uses “{plan}” and the “{picks}”.",
  "keyLeg.gfAddBoss": "Add bosses…",
  "keyLeg.gfBossPlan": "Battle plan",
  "keyLeg.gfBossPlanDifficulty": "This difficulty's plan",
  "keyLeg.gfBossPrePlayDead": "This boss uses the difficulty's pre-play.",
  "keyLeg.bestRow": "The app plays Best move here. No battle plan needed.",
  "keyLeg.whoFielded": "Who is on the team",
  "keyLeg.planLost": "Plays on Auto battle",
  "keyLeg.planLostDetail":
    "None of your teams with these champions has a battle plan now.\nPick the battle mode again.",
  "keyLeg.planNone": "None of your teams with these champions has a battle plan",
  "keyLeg.planFromOurs": "From your team {team}",
  "keyLeg.planFrom": "Plan from",
  "keyLeg.planFromLead": "The app uses its skill priorities for the champions on the team.",
  "keyLeg.ccFieldedLead":
    "On each stage, the app uses the team you set for it.\nWithout one, the app uses the game's team.",
  "keyLeg.ccPlacedPlan":
    "The app plays a team you set for a stage by its own battle plan.\nWithout one, that team plays this battle mode.",
  "keyLeg.ccPlacedGear": "A team you set for a stage wears its own saved gear instead.",
  "keyLeg.gfDeck": "Deck",
  "keyLeg.gfFirstTry": "First try",
  "keyLeg.gfRetryN": "Retry {n}",
  "keyLeg.gfTrySame": "Same as before",
  "keyLeg.gfAddPicked": "Add {count} {count|one:boss|other:bosses}",
  "keyLeg.gfSetPicked": "Use these {count} {count|one:boss|other:bosses}",
  "keyLeg.gfEditBosses": "Change bosses",
  "keyLeg.planNoTeams": "No team has a battle plan yet",
  "keyLeg.gfRoles": "Roles",
  "keyLeg.gfRolesLead": "Every Grim Forest step shares these roles.",
  "keyLeg.gfRoleName": "Role name",
  "keyLeg.gfAddRole": "Add role",
  "keyLeg.gfCopyNone": "No Live Arena team has roles",
  "keyLeg.gfCopyAskTitle": "Replace the roles for Grim Forest?",
  "keyLeg.gfCopyAskDetail":
    "The {count} {count|one:role is|other:roles are} replaced, for every Grim Forest step.\nOnly champions in a Grim Forest deck come along.",
  "keyLeg.gfRoleChamps": "Champions…",
  // The role picker's narrowing to the champions of the Grim Forest decks.
  "keyLeg.gfDeckScope": "Decks",
  "keyLeg.gfCopyBossDetail": "Replaces the row on {difficulty} that has one of these bosses.",
  "keyLeg.gfCopyBossOff": "Tick {difficulty} first.",
  // The copy icon says "copy"; the hover says what is copied.
  "keyLeg.gfCopyWho": "To {difficulty}",
  "keyLeg.gfCopyWhoDetail": "“{picks}”, “{aura}” and “{gear}” replace those on {difficulty}.",
  "keyLeg.gfCopyBossNone": "None of these bosses is on the {difficulty} map.",
  // Why the boss buttons are dimmed until the stage line-ups have loaded.
  "keyLeg.gfBookLoading": "Loading the bosses of each map…",
  "keyLeg.gfRoleDeleteTitle": "Delete the role {name}?",
  "keyLeg.gfRoleDeleteDetail":
    "Its {count} {count|one:champion leaves|other:champions leave} it.\nEvery Grim Forest step loses it.",
  "keyLeg.gfPicks": "Pick order",
  "keyLeg.gfPicksEmpty":
    "No roles are listed. The app picks the champions in the deck team's order.",
  "keyLeg.gfPicksTip":
    "The app goes from the top. It picks up to the set number of drawn champions of each role.\nIf none of them is drawn, the app uses the deck team's order.",
  "keyLeg.gfBossPicks": "Own pick order",
  "keyLeg.gfMust": "Must have",
  "keyLeg.gfMustTip":
    "Pinned: the draw must hold {count} {role} at least.\nThe app draws again when it does not. The boss waits for a later draw when it is still short.",
  "keyLeg.gfMustOffTip":
    "Not pinned: the app takes up to {count} {role} and plays on with fewer.\nPin it to make {count} a requirement.",
  "keyLeg.gfAura": "Leader aura",
  "keyLeg.gfAuraSkillStat": "ATK/DEF/HP",
  "keyLeg.gfAuraTip":
    "Of the champions on the team, the one whose aura comes first here leads.\n“{skillStat}” is the stat that most of them hit with.\nOnly auras that count in every battle work here.",
  // The Grim Forest roles an account starts with (`DEFAULT_FOREST_ROLES`).
  "filter.grimForest": "Grim Forest",
  "filter.champ.forestDeck": "In the deck",
  "filter.champ.forestRole": "Roles",
  "forestRole.dd": "DD",
  "forestRole.debuffer": "Debuffer",
  "forestRole.reviver": "Reviver",
  "keyLeg.gfBossForest": "The forest's own",
  "keyLeg.gfBossChampion": "Champions as bosses",
  "keyLeg.gfTraits": "Traits",
  "keyLeg.gfIgnoreDef": "Ignore DEF",
  "keyLeg.gfLimits": "Limits",
  "keyLeg.gfLimitsLead": "A loss costs nothing. A redraw costs a token.",
  "keyLeg.gfRedrawAfter": "Redraw after",
  "keyLeg.gfLossesUnit": "losses",
  "keyLeg.gfRedraws": "Redraws a run",
  "keyLeg.gfTokensUnit": "tokens",
  "keyLeg.gfRedrew": "Redrew. {left} {left|one:redraw|other:redraws} left this run.",
  "keyLeg.gfFacts":
    "{charms} {charms|one:charm|other:charms} · {redraws} redraw {redraws|one:token|other:tokens} · {cards} trait {cards|one:card|other:cards} you have",
  "keyLeg.gfRetriesLead": "After a lost battle, the app tries it again this many times.",
  "battleGate.runTitle": "A background battle is running",
  "battleGate.runDetail":
    "This battle cannot start while it runs.\nStop it after its current battle?",
  "battleGate.runStop": "Stop after this battle",
  "battleGate.runStillGoing":
    "The background battle did not end in {minutes} {minutes|one:minute|other:minutes}",
  "battleGate.runUnread":
    "The game has not answered about the background battle for {seconds} {seconds|one:second|other:seconds}",
  "battleGate.liveTitle": "Another battle is on screen",
  "battleGate.liveDetail": "Give it up and start this one?",
  "battleGate.giveUp": "Give up",
  "battleGate.notLeft": "The battle on screen would not end",
  "battleGate.notStarted": "Not started. Another battle is running.",
  "confirm.typeWord": "Enter “{word}” to go on",
  "confirm.yesWord": "Yes",
  "confirm.timeLeft": "No answer in {span} counts as “{cancel}”.",
  "confirm.timeLeftYes": "No answer in {span} counts as “{action}”.",
  "keyLeg.dtBossesOff": "Floor {floor} is a boss floor. Boss floors are excluded.",
  "keyLeg.dtNoGameTeam": "The game has no team on floor {floor}.",
  "keyLeg.dtNoFarm": "No boss to farm yet. You have not won a boss floor.",
  "keyLeg.dtFarm": "Boss to farm",
  "keyLeg.dtFarmHighest": "Highest won",
  "keyLeg.dtFarmLead":
    "The app farms the picked boss on the highest floor where you beat it. It checks Hard first.\nWithout a win this rotation, it farms the highest boss you won.",
  "keyLeg.dtLost": "Lost floor {floor}. The climb stops here.",
  "keyLeg.cbPlayWithin": "Play again within {hours} h. Then no key is lost.",
  "keyLeg.cbLosingNow": "Keys are at the limit. No new key comes until one is played.",
  "keyLeg.cbUnsure": "Left-over keys wait until {difficulty} has been played today.",
  "keyLeg.bgStarted": "Background battles started",
  "keyLeg.bgRunning": "Background battles: {battles}, {won} won",
  "keyLeg.bgStillRunning": "Stopped. The game's background battles continue.",

  // ── An arena leg's dialog (src/arenaLegDialog.tsx) ───────────────────────
  "arenaLeg.times": "Times",
  "arenaLeg.untilTokens": "Until tokens run out",
  "arenaLeg.countOf": "Count",
  "arenaLeg.perDay": "A day",
  "arenaLeg.perDayDetail":
    "The count includes every battle today, also those you play by hand.\nIt resets at 00:00 UTC.",
  "arenaLeg.battlesUnit": "battles",
  "arenaLeg.seriesUnit": "series",
  "arenaLeg.tagTokensNote": "Tokens refill once a day, at 00:00 UTC.",
  "arenaLeg.how": "Battle mode",
  "arenaLeg.howAuto": "Auto battle",
  "arenaLeg.howPlan": "Battle plan",
  "arenaLeg.howQuick": "Quick battle",
  "arenaLeg.tagWaysLead":
    "Each team plays its own battle mode, one battle at a time.\nThree teams on “{quick}” make the match one quick battle. Otherwise “{quick}” plays “{best}”.",
  "arenaLeg.enemies": "Enemies",
  "arenaLeg.maxTeamPower": "Enemy team power at most",
  "arenaLeg.maxTeamPowerTag": "Power of their three teams at most",
  "arenaLeg.maxAccountPower": "Enemy account power at most",
  // An empty field that means "no limit" shows the glyph, never words: a
  // word was cut in a short field.
  "field.noLimit": "∞",
  "arenaLeg.minChance": "Start only at a win chance of at least",
  "arenaLeg.minChanceTip":
    "No battle or retry starts below this win chance.\nA team with fewer than {n} recorded {n|one:battle|other:battles} still plays. Its win chance is not sure yet.",
  "arenaLeg.percentUnit": "%",
  "arenaLeg.avoid": "Avoid enemies you lost to",
  "arenaLeg.avoidTip":
    "The app avoids them while their team stays the same.\nSee the “{page}” page.",
  "arenaLeg.forget": "Forget a loss after",
  "arenaLeg.daysUnit": "days",
  "arenaLeg.teams": "Teams",
  "arenaLeg.teamsTicked": "{ticked} of {count} ticked",
  "arenaLeg.findTeam": "Name or champion…",
  "arenaLeg.showHidden": "Show hidden ({count})",
  "arenaLeg.hideHidden": "Hide them again",
  "arenaLeg.hideTeam": "Hide from this step",
  "arenaLeg.unhideTeam": "Show in this step",
  "arenaLeg.hideNamed": "Hide {team}",
  "arenaLeg.unhideNamed": "Show {team}",
  "arenaLeg.hideTicked": "Untick the team first. A ticked team stays in the list.",
  "arenaLeg.teamsNone": "No team yet. Set this arena as a team's place on the “{page}” page.",
  "arenaLeg.teamMatch": "Same champions as {team}",
  "arenaLeg.teamNoMatch": "No team with these champions",
  "arenaLeg.teamRecord": "{count} {count|one:battle|other:battles} · won {pct}%",
  "arenaLeg.teamNotPlayed": "Not played",
  "arenaLeg.sharesChampion": "Shares a champion",
  "arenaLeg.sharesGear": "Shares saved gear",
  "arenaLeg.playsWith": "Plays with",
  "arenaLeg.fitsNoBattle": "In no battle",
  "arenaLeg.fitsFew": "Not with every team",
  "arenaLeg.trios": "Battles of three it can play in: {count}",
  "arenaLeg.fitsBeside":
    "Fits beside it, but in no battle: these share a champion or gear with each other",
  "arenaLeg.inGame": "Saved in the game",
  "arenaLeg.noSavedGear": "No saved gear",
  "arenaLeg.noSavedGearWhy":
    "No team of yours at the arena has these champions. They play in the gear they wear.",
  "arenaLeg.pickBest": "The ticked team with the best win chance",
  "arenaLeg.pickOrder": "The first ticked team, top down",
  "arenaLeg.order": "Which three, in which order",
  "arenaLeg.orderMatched": "Matched per enemy",
  "arenaLeg.orderMatchedDetail":
    "Your first team meets their first team.\nThe app orders yours for two wins.",
  "arenaLeg.orderFixed": "Always the first three ticked",
  "arenaLeg.afterLoss": "After a loss",
  "arenaLeg.retries": "Retries against the same enemy",
  "arenaLeg.retriesTag": "Retries after a lost match",
  "arenaLeg.retryNext": "With the next best team",
  "arenaLeg.retrySame": "With the same team",
  "arenaLeg.retryNextTag": "In another order or with other teams",
  "arenaLeg.retrySameTag": "With the same three in the same order",
  "arenaLeg.retryCost": "Each retry costs a token.",
  "arenaLeg.tokensOut": "When tokens run out",
  "arenaLeg.tokensEnd": "End the step",
  "arenaLeg.tokensHeld": "Use refills you have",
  "arenaLeg.tokensHeldDetail": "Only when no token is left.\nA Classic Arena refill gives 5.",
  "arenaLeg.tokensRefill": "Use refills you have and buy more with gems",
  "arenaLeg.tokensRefillDetail": "Bought ones cost more with each one that day.",
  "arenaLeg.refillWithin": "Use a refill you have only if it runs out within",
  "arenaLeg.refillWithinTip": "The app keeps refills that last longer.\nLeave it empty to use any.",
  "arenaLeg.refillWithinTipSession":
    "The app keeps refills that last longer. It uses one that would run out before the arena opens again.\nLeave it empty to use any.",
  "arenaLeg.minSession": "Buy only with at least",
  "arenaLeg.minSessionUnit": "minutes left",
  "arenaLeg.minSessionTipLive":
    "Counts the minutes until Live Arena closes.\nWith less time left, the app buys nothing. It keeps refills that last until it opens again.",
  "arenaLeg.minSessionTipTag":
    "Counts the minutes until your tokens refill at 00:00 UTC.\nWith less time left, the app buys nothing. It keeps refills that last into the next day.",
  "arenaLeg.hoursUnit": "hours",
  "arenaLeg.maxMinutes": "Give up a battle after",
  "arenaLeg.maxMinutesTag": "Give up a match after",
  "arenaLeg.maxMinutesTip":
    "The app gives up a battle that runs longer than this. Paused time does not count.\nQuick battles and an empty box have no limit.",
  "arenaLeg.minutesUnit": "minutes",
  "arenaLeg.newList": "New enemy list",
  "arenaLeg.newListLead": "A new list is free every 15 minutes.\nGems buy one without waiting.",
  "arenaLeg.listFree": "Take the free list when it is ready",
  "arenaLeg.listEarly": "Also when every enemy left is below your minimum win chance",
  "arenaLeg.listBuy": "Buy a list with gems instead of waiting",
  "arenaLeg.gemsPerDay": "This step spends at most",
  "arenaLeg.gemsPerDayTip": "On new lists and refills together.",
  "arenaLeg.gemsUnit": "gems a day",
  "arenaLeg.gearOn": "Equip the saved gear of the team with the same champions",
  "arenaLeg.gearTip": "Only the teams in this list count.",
  "arenaLeg.whoTip":
    "The controller marks a team saved in the game.\nAn orange gear marks one with no saved gear to equip.",
  "arenaLeg.whoTipTag":
    "The controller marks a team saved in the game, an orange gear one without saved gear.\nA red warning sign: in no battle of three.\nAn orange one, with its battle count: some ticked team never plays with it.",
  "arenaLeg.gearTag":
    "Teams whose saved gear shares a piece never play together in one match. With the same champions saved twice, a match takes the copy sharing no piece.",
  "arenaLeg.save": "Save step",
  "arenaLeg.tokensHeldDetailTag": "Only when no token is left.",

  // ── The Arena page (src/pages/ArenaPage.tsx) ─────────────────────────────
  "arena.tabOverview": "Summary",
  "arena.totals": "Totals",
  "arena.tabBattles": "Battles",
  "arena.tabMatchups": "Matchups",
  "arena.tabDefence": "Defence",
  // The Defence tab: battles other players started against your defence.
  "arena.defenceTitle": "Battles against your defence",
  "arena.defenceEmpty": "None yet. Open this page while the game runs.",
  "arena.kpiAvoided": "Avoided now",
  "arena.pointsWon": "+{n}",
  "arena.pointsLost": "−{n}",
  "arena.battle": "Battle",
  "arena.resultLabel": "Result",
  "arena.resultWon": "Won",
  "arena.resultLost": "Lost",
  "arena.compBestOf": "Best: {team}",
  "arena.allTeams": "All teams",
  "arena.weakTitle": "{team}: hardest champions",
  "arena.weakBuildsTitle": "{team}: hardest builds",
  // Summary: their champions and groups that beat you most.
  "arena.strongTitle": "Strongest champions",
  "arena.totalsChartTip": "The chart: each team's win rate by day or week.",
  "arena.compsBestTip":
    "Best: your team with the highest win rate against them, even from one battle.",
  "arena.teamsPctTip": "The bar and percentage: how often that team won.",
  "arena.teamsSureTip":
    "Not sure yet: fewer than {count} {count|one:battle|other:battles}, too few to trust.",
  "arena.strongTip": "Their champions who beat you more often than usual.",
  "arena.buildOrderTip":
    "Groups of four that fought together at least {count} {count|one:time|other:times}.\nA group with one champion swapped shows only if it beats the original.",
  "arena.togetherTabs": "How many together",
  "arena.together1": "One",
  "arena.together2": "Two",
  "arena.together3": "Three",
  "arena.together4": "Four",
  "arena.togetherNone": "None met together often enough yet.",
  // Summary: teams to build from owned champions, each face's gear needs.
  "arena.buildTitle": "Teams to build",
  "arena.buildSaved": "Saved",
  "arena.buildTogether": "Won {won} of {count} together",
  "arena.buildNever": "Never on one team",
  "arena.buildSwap": "{in} in for {out}, built alike",
  // What a champion is usually built for, read off the builds the log kept.
  "arena.builtFor": "Usually built for {axes}, from {count} {count|one:build|other:builds}",
  "arena.builtEven": "Usually built evenly, from {count} {count|one:build|other:builds}",
  "arena.axisSpeed": "SPD",
  "arena.axisAccuracy": "ACC",
  "arena.axisResistance": "RES",
  "arena.axisBulk": "HP and DEF",
  "arena.axisCrit": "C.DMG",
  "arena.buildWonOf": "Won {won} of {count}",
  "arena.buildGroupsLead": "Each group's record together and the win chance it gives.",
  "arena.needsFrom":
    "Gear worn in {wins} {wins|one:win|other:wins} ({losses} {losses|one:loss|other:losses})",
  "arena.needAtLeast": "{value} or more",
  "arena.needLosses": "Losses {value}",
  "arena.needsNone": "Too few recorded wins with gear data",
  // A face that stands for every time a champion was met: what those builds
  // were — each stat's typical value and range, and what was worn how often.
  "arena.spreadFrom": "As met in {count} {count|one:battle|other:battles}",
  "arena.spreadUsed": "As used in {count} {count|one:battle|other:battles}",
  "arena.spreadWith": "With {names}, in {count} {count|one:battle|other:battles}",
  "arena.spreadOverall": "Usually {value}",
  "arena.spreadRange": "{lo}–{hi}",
  "arena.spreadSpan": "Battles from {from} to {to}",
  "arena.spreadDay": "Battles on {day}",
  "arena.spreadCount": "{count} of {total}",
  "arena.spreadStars": "{stars}★",
  "arena.spreadSets": "Sets",
  "arena.spreadBlessings": "Blessings",
  "arena.spreadRelics": "Relics",
  "arena.spreadMasteries": "Masteries",
  "arena.weakLead": "Click a team's column to read it here.",
  "arena.weakNone": "No battles of this team yet.",
  "arena.sortLabel": "Sort",
  "arena.sortHard": "Hardest first",
  "arena.sortMet": "Met most",
  "arena.sortName": "Name",
  "arena.findChamp": "Find a champion",
  "arena.findBattle": "Find an enemy, team or champion",
  "arena.findIn": "Search in",
  "arena.findNone": "Nothing matches.",
  "arena.champTitle": "Enemy champion",
  "arena.leaveOut": "Leave out of win chance",
  "arena.leaveOutDetail": "Their battles stay listed.",
  "arena.countAgain": "Count in win chance again",
  "arena.countAgainDetail": "They count as met again.",
  "arena.leftOut": "Left out",
  "arena.leaveOutEnemy": "Leave this enemy out of the win chance",
  "arena.leaveOutEnemyDetail":
    "Every battle with them in all three arenas leaves the win chance.\nThey stay listed.",
  "arena.countEnemyAgain": "Count this enemy again",
  "arena.countEnemyAgainDetail":
    "Every battle with them in all three arenas counts for the win chance again.",
  "arena.leaveOutBattle": "Leave this battle out",
  "arena.leaveOutBattleDetail": "It leaves the win chance and stays listed.",
  "arena.countBattleAgain": "Count this battle again",
  "arena.countBattleAgainDetail": "Its age decides how much it weighs.",
  "arena.tooOld": "Too old",
  "arena.testBattle": "Test battle",
  "settings.arenaTests": "Count test battles",
  "settings.arenaTestsTip":
    "Before the Siege starts, you can test the defence of your clan.\nOff, these test battles stay out of the win chance. On the “{page}” page, a battle's menu counts one again.",
  "arena.noEnemyName": "Enemy not recorded",
  "arena.learnedSummary": "The win chance uses {n} of {count} {count|one:battle|other:battles}.",
  "arena.learnedLeftOut": "{count} left out",
  "arena.learnedOld": "{count} older than “{from}”",
  "arena.learnedCounts": "Weighs {pct}% in the win chance",
  "arena.learnedOutBattle": "Left out of the win chance",
  "arena.learnedOutEnemy": "Left out of the win chance with this enemy",
  "arena.learnedTooOld": "Older than “{from}”: not in the win chance",
  "arena.learnedNoResult": "No result: not in the win chance",
  "arena.learnedNoFight": "Ended before the battle: not in the win chance",
  "arena.quickNote":
    "A Quick battle gives only the game's result screen.\nIt shows no debuffs and no skills.",
  "arena.teamTotal": "Team total",
  "arena.skillsOf": "Skills of {name}",
  "arena.cut": "Delete battles…",
  "arena.cutTitle": "Delete old battles",
  "arena.cutLead": "This arena only.",
  "arena.cutOlder": "Older than",
  "arena.daysN": "{n} {n|one:day|other:days}",
  "arena.cutAction": "Delete {count} {count|one:battle|other:battles}",
  "arena.cutNone": "No battle is that old.",
  "arena.tabAvoided": "Avoided enemies",
  "arena.classic": "Classic",
  "arena.tagTeam": "Tag Team",
  "arena.days7": "7 days",
  "arena.days30": "30 days",
  "arena.season": "This season",
  "arena.seasonTip": "The battles since this arena's season started, on {when}.",
  "arena.seasonNoneTip": "Each arena has its own season. Pick one arena to see it.",
  "arena.all": "All",
  "arena.live": "Live Arena",
  "arena.siege": "Siege",
  "arena.allKinds": "All",
  "arena.tabChampions": "Champions",
  "arena.tabHeadToHead": "Head to head",
  "book.chart": "Points and recent wins",
  "book.chartHint": "Top: points so far.\nBottom: wins in the last ten.",
  "book.chartPoint": "Battle {n}: {points} {points|one:point|other:points}, last ten {pct}",
  "book.colTurns": "Turns",
  "book.colKills": "KO",
  "book.colDied": "Died",
  "book.colBuffs": "Buffs",
  "book.colChamp": "Champion",
  "book.colChamps": "Champions",
  "book.colDrafted": "Picked",
  "book.colPickNo": "Pick number",
  "book.colTheyBanned": "Banned",
  "book.colPickRate": "Pick rate",
  "book.colFirstPick": "First pick",
  "book.colWeBanned": "You banned",
  "book.colAfterBan": "After your ban",
  "book.colPlusMinus": "Points",
  "book.colLed": "Led",
  "book.colLedPct": "PCT when leading",
  "book.colDealt": "Damage",
  "book.colHealed": "Healed",
  "book.colTaken": "Taken",
  "book.colTop": "Top damage",
  "book.bestOfColumn": "Best of this column",
  "book.colMet": "Met",
  "book.colWeWon": "Your record",
  "book.colTheirDealt": "Their damage",
  "book.colTheyLed": "They led",
  "book.colAnswer": "Best answer",
  "book.colAnswerPct": "Answer PCT",
  "book.colAnswerG": "Answer G",
  "book.colLast": "Last",
  "book.colEnemy": "Enemy",
  "book.colSeries": "Record",
  "book.colTheirPicks": "Their champions",
  "book.answerNone": "Not enough battles yet",
  "book.side": "Whose",
  "book.ours": "Yours",
  "book.pickers": "Whose numbers",
  "book.theirs": "Theirs",
  "book.per": "Numbers",
  "book.perOne": "A battle",
  "book.perAll": "Totals",
  "book.ourChamps": "Your champions",
  "book.theirChamps": "Champions you meet",
  "book.teamsPlayed": "Teams that played",
  "book.duos": "Two together",
  "book.duosHint": "Share of battles won with both in the team.",
  "book.duoTip": "{a} with {b}: {pct} of {n}",
  "book.records": "Records",
  "book.recLongestWin": "Longest win streak",
  "book.recFastestWin": "Fastest win",
  "book.recLongestBattle": "Longest battle",
  "book.recMostDealt": "Most damage, one champion",
  "book.recMostHealed": "Most healed, one champion",
  "book.recBestDay": "Best day",
  "book.recMostPointsDay": "Most points in a day",
  "book.headToHead": "Enemies met again",
  "book.metOnce": "No enemy met twice yet.",
  "book.everyDay": "Every day",
  "book.everyDayHint": "One square per game day.\nA stronger color means further from the usual.",
  "book.ourPoints": "Your points",
  "book.theirPoints": "Their points",
  "book.theirSeason": "Their season points",
  "book.theirLevel": "Their level",
  "book.theirPower": "Their power",
  "book.theirRecord": "Their Live Arena record",
  "book.theirRecordValue": "{w}-{l} · this season {sw}-{sl}",
  "book.teamPower": "Team power",
  "book.accountPower": "Account power",
  "book.clanLabel": "Clan",
  "book.clanTag": "[{tag}]",
  "arena.tryPoints": "Try {n} · {points} {points|one:point|other:points}",
  "book.theirClan": "Their clan",
  "book.clan": "[{tag}] {name} · level {level} · {power} · #{rank}",
  "book.firstPlaces": "First places",
  "book.firstPlacesValue": "{all} · {season} this season",
  "book.picks": "Picks, bans and leaders",
  // A Live Arena battle row's hover: one line each.
  "book.rowLead": "Your leader {name}",
  "book.rowTheirBan": "Their ban {name}",
  "book.rowTheirLead": "Their leader {name}",
  "book.rowBan": "Your ban {name}",
  "book.stepBan": "Ban",
  "book.stepLead": "Lead",
  "book.us": "You",
  "book.them": "Them",
  "book.byTheGame": "The game picked",
  "book.byRoster": "The roster's order",
  "book.byCall": "Draft call {n}",
  "book.byPickOrder": "Pick order {n}",
  "book.byBanOrder": "Ban order {n}",
  "book.byLeadOrder": "Leader order {n}",
  "arena.tabRecord": "Record",
  "book.season": "Season so far",
  "book.outW": "W",
  "book.outL": "L",
  "book.wl": "{w}-{l}",
  "book.streak": "{out}{n}",
  "book.longest": "Longest {streak}",
  "book.longestTime": "Longest {time}",
  "book.perBattle": "{n} a battle",
  "book.byGame": "{n} picked by the game",
  "book.tileRecord": "Record",
  "book.tileStreak": "Streak",
  "book.tileLast10": "Last 10",
  "book.tilePoints": "Points",
  "book.tileExpected": "Record by damage",
  "book.tileLength": "Battle length",
  "book.tileDraft": "Your pick time",
  "book.tileGems": "Gems",
  "book.tileDamage": "Damage per battle",
  "book.tileNoFight": "Ended before the battle",
  "book.standings": "Standings",
  "book.splits": "Splits",
  "book.colTeam": "Team",
  "book.colG": "G",
  "book.colW": "W",
  "book.colL": "L",
  "book.colPct": "PCT",
  "book.colStreak": "STRK",
  "book.colLast10": "L10",
  "book.colFirst": "Picked first",
  "book.colSecond": "Picked second",
  "book.colPoints": "Points",
  "book.colDamage": "Damage per battle",
  "book.colLength": "Length",
  "book.colSplit": "Split",
  "book.colRecord": "W-L",
  "book.colPerBattle": "Points a battle",
  // A record-book header's hover: what its column counts.
  "book.colGTip": "Battles played.",
  "book.colWTip": "Battles won.",
  "book.colLTip": "Battles lost.",
  "book.colPctTip": "Share of battles won.",
  "book.colStreakTip": "The streak now. W3 is three wins in a row.",
  "book.colLast10Tip": "Record in the last 10 battles.",
  "book.colFirstTip": "Record when you made the first pick.",
  "book.colSecondTip": "Record when they made the first pick.",
  "book.colPointsTip": "Points won and lost.",
  "book.colDamageTip": "Your damage minus their damage in an average battle.",
  "book.colLengthTip": "Average battle length.",
  "book.colRecordTip": "Wins and losses.",
  "book.colPerBattleTip": "Points won or lost in an average battle.",
  "book.colDraftedTip": "Battles where you picked them.",
  "book.colPickNoTip": "Their average position in your picks.\n1 is first.",
  "book.colTheyBannedTip": "Battles where the enemy banned them.",
  "book.colPickRateTip": "How often the enemy picked them.",
  "book.colFirstPickTip": "Battles where the enemy picked them first.",
  "book.colWeBannedTip": "Battles where you banned them.",
  "book.colAfterBanTip": "Your “{pct}” in battles where you banned them.",
  "book.colPlusMinusTip": "Points won and lost in their battles.",
  "book.colLedTip": "Battles where they led your team.",
  "book.colLedPctTip": "Your “{pct}” when they led.",
  "book.colDealtTip": "Damage they dealt.",
  "book.colHealedTip": "HP they restored.",
  "book.colTakenTip": "Damage they took.",
  "book.colTurnsTip": "Turns they took.",
  "book.colKillsTip": "Enemies they defeated.",
  "book.colDiedTip": "How often they died.",
  "book.colTopTip": "Battles where they dealt the most damage in your team.",
  "book.colMetTip": "Battles against them.",
  "book.colWeWonTip": "Your wins and losses against them.",
  "book.colTheirDealtTip": "Damage they dealt to you.",
  "book.colTheyLedTip": "Battles where they led the enemy team.",
  "book.colAnswerTip": "Your champion with the best “{pct}” against them.",
  "book.colAnswerPctTip": "Your best answer's “{pct}” against them.",
  "book.colAnswerGTip": "Battles your best answer fought against them.",
  "book.colLastTip": "When this team last played.",
  "book.colMetEnemyTip": "Battles against this enemy.",
  "book.colSeriesTip": "Your wins and losses against this enemy.",
  "book.colLastResultTip": "The last battle's result and when.",
  "book.colTheirPicksTip": "The champions they played most.",
  // A battle's team table: the header hovers.
  "arena.statDealtTip": "The damage they dealt in this battle.",
  "arena.statTakenTip": "Damage taken in this battle.",
  "arena.statHealedTip": "HP restored in this battle.",
  "arena.statLandedTip": "Debuffs that landed, of those tried.",
  "arena.statResistedTip": "Enemy debuffs resisted.",
  "arena.statTurnsTip": "Turns taken in this battle.",
  "arena.statKillsTip": "Enemies defeated.",
  "arena.statDiedTip": "Counts 1 if they died in the battle.",
  "arena.statBuffsTip": "Buffs placed on their own team.",
  "book.splitDraft": "Picks",
  "book.splitHour": "Hour of the game day",
  "book.splitPoints": "Enemy points",
  "book.splitLeader": "Your leader",
  "book.splitLength": "Battle length",
  "book.splitAfter": "After",
  "book.weFirst": "You picked first",
  "book.weSecond": "You picked second",
  "book.hours": "{from}–{to}",
  "book.theyMore": "More points than you",
  "book.theyFewer": "Fewer points than you",
  "book.short": "Under 2 minutes",
  "book.mid": "2 to 10 minutes",
  "book.long": "Over 10 minutes",
  "book.afterLoss": "After a loss",
  "book.afterWin": "After a win",
  "arena.empty": "No arena battles yet. Arena steps and battles you play in the game appear here.",
  "arena.toRoutine": "Open the routine",
  "arena.kpiBattles": "Battles",
  "arena.kpiWon": "Won",
  "arena.kpiPoints": "Arena points",
  "arena.kpiGems": "Gems spent",
  "arena.kpiPredicted": "Win chance came true",
  // wording-allow: an arena win chance is a real forecast, not a battle pre-played
  "arena.kpiPredictedDetail": "Win chance {predicted}%, won {won}%",
  "arena.byWeek": "Win rate by week",
  "arena.byDay": "Win rate by day",
  "arena.teams": "Your teams",
  "arena.teamDetail": "{count} {count|one:battle|other:battles}",
  "arena.notSure": "{count} {count|one:battle|other:battles} · not sure yet",
  "arena.heatmap": "Your teams against enemy champions",
  "arena.heatmapLead": "Win rate when the champion is on their team.",
  // Matchups split each champion's row by the sets they wore.
  "arena.byBuild": "By build",
  "arena.byBuildTip": "One row per build each champion wore.",
  // A build row's typical numbers; its hover spreads them in full.
  "arena.buildStats": "{spdName} {spd} · {resName} {res} · {accName} {acc}",
  "arena.noEffectSet": "No effect set",
  // An older battle: only sets with a skill could be seen.
  "arena.buildSeen": "Only the gear sets its skills showed",
  "arena.usually": "Usually {pct}%",
  "arena.cellTip": "{team} against {champ}: won {won} of {count}",
  "arena.met": "Met {count} {count|one:time|other:times}",
  // The same count in figures; "arena.met" is its hover.
  "arena.metShort": "×{count}",
  // "3 of 5" in figures; the words stay in its hover.
  "common.ofShort": "{n}/{total}",
  "arena.comps": "Enemy teams you meet most",
  "arena.compNoBest": "No team won one yet",
  "arena.battles": "Recorded battles",
  // A battle row's hover: one fact per line.
  "arena.tipTeamPower": "Team power {power}",
  "arena.tipAccountPower": "Account power {power}",
  "arena.tipTry": "Try {n}",
  "arena.tipPoints": "{points} {points|one:point|other:points}",
  // A battle played by hand in the game: its log row has no power.
  "arena.playedByHand": "Played by hand",
  // Our team in a battle played by hand that was not one of the game's saved teams.
  "arena.notSaved": "Not a saved team",
  // wording-allow: an arena win chance is a real forecast, not a battle pre-played
  "arena.predicted": "Win chance {pct}%",
  // An opened battle (`BattleDetail`): both teams, and how each champion ended.
  "arena.round": "Round {n}",
  "arena.turns": "{n} {n|one:turn|other:turns}",
  "arena.notPlayed": "Not played: the match was decided before it.",
  "arena.statTaken": "Taken",
  // A battle's team tables: the champion's sets as the battle began, and SPD.
  "arena.statGear": "Gear",
  "arena.statLanded": "Debuffs landed",
  "arena.statResisted": "Resisted",
  "arena.landedOf": "{landed} of {tried}",
  "arena.yourTeam": "Your team",
  "arena.theirTeam": "Their team",
  "arena.champGone": "Unknown champion",
  // The Arena page's strip: its two tabs, and the captions of what they read.
  "arena.tabs": "Arena views",
  "arena.tabChances": "Chances",
  "arena.chancesLive": "The list the routine plays now",
  "arena.chancesScreen": "The list open in the game now",
  "arena.chancesLastScreen": "The list last open in the game, {when}",
  "arena.chancesLast": "The last list a routine read, {when}",
  "arena.chancesNone":
    "No enemy list yet. Open Classic Arena or Tag Team Arena in the game. A routine's arena step reads it too.",
  "arena.openInGame": "Open {arena}",
  "arena.openOffline": "The game is not connected.",
  "arena.playBusy": "A battle or a routine is playing. Play this battle when it ends.",
  "arena.playTip":
    "Plays one battle against {enemy}. Uses a token.\nThe team wears the gear of its step and plays its way.",
  "arena.playOneName": "{arena}, one battle",
  "arena.openBusy": "A battle or a routine is playing. Open the arena when it ends.",
  "arena.chanceWhyNone": "No reasons were kept for this battle.",
  "arena.teamChance": "{team} · {pct}%",
  "arena.teamChanceFrom": "{team} ({routine}) · {pct}%",
  "arena.kindLabel": "Arena",
  "arena.pickers": "Arena and period",
  "teams.planVerbs": "Preview, drive and copy",
  "teams.gearVerbs": "Picture, view and update",
  "arena.periodLabel": "Period",
  "arena.avoidedIntro":
    "Steps skip enemies you lost to until their team changes. To play one again, open its ⋯ menu.",
  "arena.clearList": "Clear the list…",
  "arena.clearConfirm": "Clear the avoided enemies?",
  "arena.clearConfirmDetail": "Every enemy on it can be played again.",
  "arena.lostCount": "Lost {count}",
  "arena.byHand": "By hand",
  "arena.avoidDetail": "Team power {power} when you lost",
  "arena.avoidDetailNow": "Team power {power} when you lost, now {now}",
  "arena.statusAvoided": "Avoided",
  "arena.statusTryAgain": "Try again",
  "arena.whyNewTeam": "New champions on their team",
  "arena.whyWeaker": "{pct}% weaker than when you lost",
  "arena.whyStronger": "{pct}% stronger than when you lost",
  "arena.whyForgotten": "The loss is older than the step keeps",
  // Whose rules the Avoided tab judges "try again" by (`legFor`).
  "arena.rulesOfLeg":
    "As {routine} plays them: tried again {pct}% weaker or stronger and after {days} {days|one:day|other:days}",
  "arena.rulesOfLegNever": "As {routine} plays them: tried again {pct}% weaker or stronger",
  "arena.rulesUsual":
    "No routine plays this arena: tried again {pct}% weaker or stronger and after {days} {days|one:day|other:days}",
  // An enemy's menu (`useEnemyMenu`), the same wherever they are listed.
  "arena.enemyTitle": "Enemy",
  "arena.playAgain": "Play them again",
  "arena.playAgainDetail": "Takes them off the avoided list.",
  "arena.avoidDetailMenu": "Steps skip them until their team changes.",
  "arena.avoidedEmpty": "Nobody is avoided.",
  "agentAsk.champ": "{name} (level {level})",
  "agentAsk.more": "{names} and {count} more",
  "agentAsk.open": "Open {place} in the game?",
  "agentAsk.teams.delete": "Delete the team {team}?",
  "agentAsk.tags.delete": "Delete the tag {tag} everywhere it is used?",
  "agentAsk.copies.reset":
    "Number all copies of champions again? Numbers changed by hand are lost.",
  "agentAsk.game.lockChampions": "Lock {names} in the game?",
  "agentAsk.game.unlockChampions": "Unlock {names} in the game?",
  "agentAsk.game.openTeamPlace": "Open {place} in the game for {team}?",
  "agentAsk.game.tryFitting":
    "Put {count} {count|one:piece|other:pieces} in {name}’s Fitting Room?",
  "agentAsk.game.equip": "Equip {count} {count|one:piece|other:pieces} on {name} in the game?",
  "agentAsk.game.equipMany":
    "Equip gear on {count} {count|one:champion|other:champions} in the game?",
  "agentAsk.gear.mirrorOn": "Turn “{mirror}” on, so the game follows the Gear page?",
  "agentAsk.gear.mirrorOff": "Turn “{mirror}” off?",
  "agentAsk.gear.mirrorLetGo":
    "Let “{mirror}” tick {count} kept {count|one:piece|other:pieces} in the game's sell screen?",
  "agentAsk.game.sellUnstage": "Untick everything on the game's sell screen?",
  "agentAsk.souls.tick": "Open the game's Soul Collection and tick {soul}?",
  "agentAsk.souls.untick": "Open the game's Soul Collection and untick {soul}?",
  "agentAsk.souls.setTicked":
    "Open the game's Soul Collection and set the ticks of {count} {count|one:soul|other:souls}?",
  "agentAsk.souls.awakenPick": "Open the game's Awaken tab and select {name}?",
  "agentAsk.relics.levelUp": "Level {relic} up to {level}? It costs Starstones.",
  "agentAsk.relics.rankUp":
    "Rank {relic} up? It uses up {count} {count|one:relic|other:relics} and {basalt} Basalt.",
  "agentAsk.relics.tick": "Open the game's relic storage and tick {count} {noun} for sale?",
  "agentAsk.relics.untick": "Open the game's relic storage and untick {count} {noun}?",
  "agentAsk.relics.leaveSellMode": "Leave the game's relic sell screen? Its ticks go with it.",
  "agentAsk.relics.show": "Show {name} in the game's relic storage?",
  "agentAsk.relics.grow":
    "Grow {relic} to rank {rank}? It spends Starstones and uses relics and Basalt up.",
  "agentAsk.relics.tickGemsByRules":
    "Tick every gemstone your rules sell in the game's relic storage?",
  "agentAsk.champions.rankUp":
    "Rank {name} up to {grade}★? It uses up {food} and {chickens} {chickens|one:chicken|other:chickens}.",
  "agentAsk.champions.rankUpChickens":
    "Rank {name} up to {grade}★? It uses up {chickens} {chickens|one:chicken|other:chickens}.",
  "agentAsk.champions.ascend":
    "Ascend {name} to ascension {to}? It uses up potions and cannot be undone.",
  "agentAsk.champions.barrels": "Use up {count} XP Barrels on {name}?",
  "agentAsk.champions.brew": "Use up {count} {affinity} brews on {name}?",
  "agentAsk.champions.feed": "Feed {food} to {name} for XP? This cannot be undone.",
  "agentAsk.game.launch": "Start the game?",
  "agentAsk.account.start": "Start the game of {account}? Plarium Play closes and opens again.",
  "agentAsk.game.restart": "Close the game and start it again?",
  "agentAsk.game.attach": "Attach to the running game?",
  "agentAsk.game.dailyCollect": "Collect today's rewards in the game?",
  "agentAsk.game.play": "Play {team} at {place}?",
  "agentAsk.game.stop": "Stop the battle run and give the battle up?",
  "agentAsk.game.stopCloseGame":
    "Close the game to keep the Demon Lord key? The battle is lost and the game starts again.",
  "agentAsk.game.drive": "Play the running battle by the plan of {team}?",
  "agentAsk.game.driveStart":
    "Start a battle on the open team picker and play it by the plan of {team}?",
  "agentAsk.game.driveBest":
    "Let BEST play each of your turns in the running battle, from the next one?",
  "agentAsk.game.screenshot":
    "Take a screenshot of the game? It brings the game's window to the front.",
  "agentAsk.arena.refresh":
    "Get a new enemy list in {arena}, paying up to {gems} {gems|one:gem|other:gems}?",
  "agentAsk.arena.refreshFree": "Get a new enemy list in {arena}, only if it is free?",
  "agentAsk.arena.refill":
    "Refill your tokens for {arena}, paying up to {gems} {gems|one:gem|other:gems}?",
  "agentAsk.arena.refillHeld": "Refill your tokens for {arena} with a refill you have?",
  "agentAsk.arena.open": "Open {arena} in the game?",
  "agentAsk.arena.openEnemy": "Open the team picker against {enemy}?",
  "agentAsk.pickerPresets": "Load the game's saved teams {names} on the team picker?",
  "agentAsk.arena.selectHeroes": "Pick {names} on the team picker?",
  "agentAsk.arena.finish": "Read the arena result and leave its screens?",
  "agentAsk.arena.avoidedClear": "Clear every avoided enemy in {arena}?",
  "agentAsk.arena.deleteBefore": "Delete every battle in {arena} before {date}?",
  "agentAsk.liveArena.claim": "Collect the Live Arena quest rewards that are ready?",
  "agentAsk.ironTwins.refill":
    "Buy the Iron Twins Fortress key refill, paying up to {gems} {gems|one:gem|other:gems}?",
  "agentAsk.liveArena.find": "Search for a Live Arena enemy? It spends a token.",
  "agentAsk.liveArena.findSignUp":
    "Search for a Live Arena enemy? It spends a token. If the game asks for the sign-up, it spends a Win Streak ticket too.",
  "agentAsk.liveArena.cancelSearch": "Call off the Live Arena search?",
  "agentAsk.liveArena.hold": "Take over the Live Arena picks and bans yourself?",
  "agentAsk.liveArena.release": "Give the picks and bans back to the plan?",
  "agentAsk.liveArena.draft": "Play the open Live Arena picks and bans?",
  "agentAsk.liveArena.finish": "Watch the Live Arena battle and close its result?",
  "agentAsk.farm.start":
    "Start the farm? It may use up to {count} {count|one:champion|other:champions}.",
  "agentAsk.farm.startEndless":
    "Start the farm and let it use up to {count} {count|one:champion|other:champions}? Nothing limits this run. It uses up every flask, energy pack and gem it may, until you stop it.",
  "agentAsk.energy.claim": "Claim an energy flask or pack from the Inbox?",
  "agentAsk.energy.buy": "Buy energy for up to {gems} {gems|one:gem|other:gems}?",
  "agentAsk.farm.removeRun": "Remove this run from the farm history?",
  "agentAsk.farm.control": "Click “{press}” on the farm run?",
  "agentAsk.routine.claimTagTeamKey": "Claim the Tag Team Arena quest's crypt key?",
  "agentAsk.routine.collectClanBossRewards": "Collect every Demon Lord chest still waiting?",
  "agentAsk.routine.claimInboxClanBossKeys": "Claim Clan Boss keys from the Inbox?",
  "agentAsk.routine.backgroundClimb":
    "Start the Doom Tower's background climb on the open team picker?",
  "agentAsk.routine.backgroundRepeat":
    "Start background battles of the stage on the open team picker?",
  "agentAsk.routine.backgroundStop": "Stop the background battles after the one under way?",
  "agentAsk.routine.backgroundSeeResults": "See the ended background battle's results in the game?",
  "agentAsk.arena.playOne": "Play one arena battle against {enemy}?",
  "agentAsk.routine.grimForestDraw": "Draw a card in the Grim Forest?",
  "agentAsk.routine.grimForestRedraw": "Draw other cards in the Grim Forest? This uses up a token.",
  "agentAsk.routine.grimForestTakeCard": "Take this card in the Grim Forest?",
  "agentAsk.routine.grimForestOpen":
    "Open a place in the Grim Forest? This uses up Distorted Energy.",
  "agentAsk.routine.play": "Play the routine {name}?",
  "agentAsk.routine.playStep": "Play only step {n} of {name}?",
  "agentAsk.routine.playAt": "Play the routine {name} once at {time}?",
  "agentAsk.routine.playAfter": "Play the routine {name} once in {time}?",
  "agentAsk.routine.dontPlayAt": "No longer play the routine {name} at the time set?",
  "agentAsk.routine.playStepShutDown": "Play only step {n} of {name}, then shut the PC down?",
  "agentAsk.routine.control": "Click “{press}” on the routine?",
  "agentAsk.presets.delete": "Delete the config {name}?",
  "agentAsk.builds.delete": "Delete the build {name}?",
  "agentAsk.profile.restore": "Restore your work from {path}, replacing what is here now?",
  "agentAsk.profile.restoreShared":
    "Restore your work from the shared folder, replacing what is here now?",
  "agentAsk.game.sell":
    "Sell {count} {count|one:piece|other:pieces} in the game? This cannot be undone.",
  "agentAsk.game.upgrade": "Upgrade {piece} to +{level} in the game? It spends silver.",
  "agentAsk.game.sellAndUpgrade":
    "Upgrade {count} {count|one:piece|other:pieces} to +{level} in the game, selling what the sellfile sells on the way? This spends silver and cannot be undone.",
  "agentAsk.optimizer.equipGroup": "Equip the winning builds of gear group {group} in the game?",
  "agentAsk.optimizer.historyDelete":
    "Delete {count} past {count|one:run|other:runs} from the history?",
  "agentAsk.account.forget":
    "Forget the account {account} on this PC, with its configs, builds and history?",
  "agentAsk.account.export": "Save {account} as a file you can send to someone?",
  "agentAsk.account.import": "Import the account in {name}?",
  "agentAsk.profile.dropFights": "Delete every archived battle?",
  "agentAsk.battle.giveUp": "Give the running battle up? It ends as a loss.",
  "agentAsk.battle.autoOff": "Turn the game's Auto off in the running battle?",
  "agentAsk.battle.autoOn": "Turn the game's Auto on in the running battle?",
  "agentAsk.battle.stop": "Stop the running battle and give it up?",
  "agentAsk.game.pickerSelect": "Put {names} on the team picker open in the game?",
  "agentAsk.game.sellShow": "Show {piece} in the game?",
  "agentAsk.teams.seed": "Write a starting battle plan for {team}?",
  "agentAsk.teams.seedReplace": "Replace the battle plan of {team}?",
  "agentAsk.conditionTemplates.delete": "Delete the condition template {name}?",
  "agentAsk.enemies.delete": "Delete the enemy {name}?",
  "agentAsk.filters.delete": "Delete the saved filter {name}?",
  "agentAsk.settings.reset": "Reset the {section} settings to their defaults?",
  "agentAsk.game.sellStageArtifacts":
    "Tick {count} {count|one:artifact|other:artifacts} for selling in the game?",
  "agentAsk.game.sellStageAccessories":
    "Tick {count} {count|one:accessory|other:accessories} for selling in the game?",
  "agentAsk.game.sellStageArtifactsKept":
    "Tick {count} {count|one:artifact|other:artifacts} for selling in the game? The app would keep {kept} of them.",
  "agentAsk.game.sellStageAccessoriesKept":
    "Tick {count} {count|one:accessory|other:accessories} for selling in the game? The app would keep {kept} of them.",
  "agentAsk.game.sellAdoptArtifacts": "Open the game's sell screen for artifacts?",
  "agentAsk.game.sellAdoptAccessories": "Open the game's sell screen for accessories?",
  "agentAsk.champUnknownMid": "a champion not on this account ({id})",
  "agentAsk.relicUnknownMid": "a relic not in the inventory ({id})",
  "agentAsk.gemUnknownMid": "a gemstone not in the inventory ({id})",
  "gear.pieceNamed": "{name} (rank {rank}, level {level})",
  "agentAsk.pieceUnknownMid": "a piece not on this account ({id})",
  "agentAsk.soulMid": "the soul of {name}",
  "agentAsk.soulUnknownMid": "a soul not on this account ({id})",
  "agentAsk.accountUnknownMid": "without a name ({id})",
  "agentAsk.enemyUnknownMid": "an enemy not on the list ({id})",
  "agentAsk.savedTeamUnknownMid": "a saved team not found ({id})",
  "agentAsk.tags.deleteUnknown": "Delete a tag that was not found ({id}) everywhere it is used?",
  "rarity.common": "Common",
  "rarity.uncommon": "Uncommon",
  "rarity.rare": "Rare",
  "rarity.epic": "Epic",
  "rarity.legendary": "Legendary",
  "rarity.mythical": "Mythical",
  // The responsive layout (src/responsive.tsx): sheets, bars, folded strips.
  "common.back": "Back",
  "common.rowMenu": "More for this row",
  "battle.turnsPast": "+{count}",
  "common.details": "Details",
  "common.moreTabs": "Other tabs",
  "gearPage.familyAria": "Artifacts or accessories",
  "gearPage.actions": "Select, sell and upgrade",
  "status.label": "Status",
  "nav.mirror": "Mirror",
  "settings.bestBoard": "Best move: fastest win",
  "battle.board": "Board",
  "battle.turns": "Turns",
  "plan.kits": "The team's kits",
  "battle.boardTurnsAria": "Board or turns",
  "settings.sectionApp": "App",
  "settings.sectionBattleAi": "Battle AI",
  "settings.sectionLists": "Lists & views",
  "settings.sectionFeatures": "Features",
  "settings.sectionsAria": "Settings groups",
  "battleRun.more": "Run settings and record",
  "queue.npStageIdle": "Stage {n}",
  "queue.npTimeIdle": "Search time {time}",
  "stagePick.allPlaces": "All places",
  "champTable.viewPick": "View: faces, table or cards",
} as const;

export default enUS;

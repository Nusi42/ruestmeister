# Surviving a game update

Everything Rüstmeister knows about the game's internals is tied to a game
revision. A patch can rename a type, move a property, or change an unlock
level — and without a check, that shows up later as a task that silently
stops working or, worse, pops an error dialog in game.

Two things keep that manageable: assumptions are **recorded in one place**
(`shared/game-surface.json`, the SSOT), and they are **executable** — the
verifier derives its check list from that file, so an SSOT entry without
diagnostics coverage fails the check rather than passing quietly.

**The procedure lives in [`reference/game-update.md`](reference/game-update.md)** —
what to run after a patch, in order, and how to read each result. This page
is only the why.

## The two halves, and why both are needed

A type probe and a path probe fail differently, and only one of them is
loud:

- **Types and commands** (`SellArtifactsWithEquippedCmd`, a DTO, an enum)
  are probed by name. A renamed one comes back "type no longer exists" —
  unmissable.
- **View-context paths** (`_inventoryContext/_sellArtifacts/_sellArtifactPriceSilver`)
  are private fields on the game's own UI contexts. Reflection reads a
  renamed one back as **null, not an error** — so the flow reads a zero
  price, stages nothing, and reports success. Nothing goes red.

So `npm run game:verify` proves the game still has the types we call. It
cannot prove our flows still drive them, because those paths only exist
while their screen is up — and after an update the client sits on Village,
where every gear check reports SKIPPED.

That is what `cargo run -p autopilot --example gear_rehearsal` is for: it
walks the screens read-only so the gated checks actually run. Verify and
rehearse are one procedure, not two — the runbook orders them.

## What no probe can confirm

Some assumptions are game *balance*, not code, and have no runtime witness:

- **Mode unlock levels** (`crates/autopilot/src`) — from the in-game mode
  browser, which prints each locked mode's required level. Re-check that
  screen after a major patch.
- **Enum VALUES used to start a fight** — each clan boss has its own
  difficulty enum and they disagree (see the SSOT's `_difficultyComment`).
  The verifier checks the enum types exist; that the numbers still mean the
  same tier is a live-fire question, so treat a renumbering as a hazard.

## When the plugin itself must be rebuilt

The plugin reaches the game purely by runtime reflection and holds no
compile-time reference to game assemblies, so a game update does **not**
normally require rebuilding it. BepInEx regenerates its interop layer
automatically on the first launch after a game patch (that launch is slow;
this is expected).

Rebuild and redeploy only when adding a new bridge primitive — and then use
`npm run bridge:inject`, which builds, syncs the runtime bundle, cold-starts
a stock client and injects in one step. Keeping that rare is a design goal:
the plugin is a *generic gateway* (`/inspect`, `/probe`, `/call`,
`/command`, `/invoke`), so new game knowledge belongs in the SSOT and in
Rust, which reload without touching the game.

## Game changes between releases

The corpora (`hero-affinities.json`, `skill-formulas.json`) are embedded,
so a patch would otherwise reach the app only with the next release that
re-dumps them. `src-tauri/src/learned.rs` closes that gap at run time,
through the read-only routes the dump scripts use, distilled into the
corpora's own row shapes:

- **Every game session**, the first time the client answers out of a fight:
  every champion type (~1.5 s), compared with the embedded corpus on what
  the game states (affinity, faction, rarity, role, kit, boss, stats, aura —
  never the names, which are in the account's language). A new champion, a
  new or swapped kit skill, changed stats: the row is kept. A kit skill
  nobody has read is read at once, by id.
- **Once per installed game build** (the launcher manifest's build id,
  `appconfig::game_build_id`): the skill records of every champion the
  account owns or has met in battle, 25 per call with a pause between, and
  waiting while a fight is on. A skill whose mechanics differ from the
  embedded one is kept — that is what catches a rework that changes a
  skill's numbers, not its kit. The dumps stamp the build they read
  (`gameBuild`); while the embedded corpus carries the installed build,
  nothing learned can be newer and nothing is re-checked.

Newest wins: a kept row overrides the embedded one (a hero row keeps the
fields learning does not read — `forms`, `avatar`), and only rows that
DIFFER are kept, so a release that caught up empties the file by itself.
The file is `%APPDATA%\ruestmeister\learned-game-data.json`; every corpus
accessor reads through `learned::Cached`, which rebuilds when a pass
changes something. The UI lays the learned skill slots and effect families
over its own tables before the first render (`src/learnedData.ts`). A plan
step naming a skill a rework replaced still finds the skill in its slot
(`planSkillIndex` reads the merged slots).

`npm run game:refresh` still owns what learning does not read: extra boss
bodies, portraits drawn under another id, icons, stages, the formula-grammar
test over the whole corpus — and a rework shipped as server data without a
new client build, beyond what the per-session champion read sees.

## Rediscovering something that drifted

The bridge exposes a reflection browser over the live game, so a moved
field can be found without guesswork:

```bash
curl "http://localhost:42790/inspect"           # what the session holds
curl "http://localhost:42790/inspect?path=Account"
curl "http://localhost:42790/appmodel-inspect?path=StaticData.RelicData"
```

Find the new location, fix the one line in `shared/game-surface.json`, and
re-run the verifier.

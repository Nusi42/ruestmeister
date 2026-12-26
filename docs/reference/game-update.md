# Game-update runbook

What to run after Raid ships a new version, in order. Every step is
re-runnable and read-only. First executed on a past update; the
drift classes listed at the bottom are what that update actually broke.

## Procedure

1. **`npm run bridge:inject`** — rebuild the plugin and cold-start + inject
   the new game build. The bridge must come up (`logged_in=true`); if the
   injection itself fails, the game's loader/runtime changed and that is the
   real update problem, not the SSOT.
2. **`npm run game:verify`** — the SSOT truth check
   (`autopilot::truth::verify`, ~220 checks: every section of
   `shared/game-surface.json` against the live client). Fix drift in
   `shared/game-surface.json` (or, for generic walker weaknesses, in the
   bridge) and re-run until **0 drifting**. `-- all` shows passing checks,
   `-- <prefix>` filters one section.
   - Screen-gated checks (battle, arena, dungeon picker) report `SKIPPED`
     with instructions; verify them when the screen is next up — they do not
     block the refresh.
   - `icons.effectBundle` can fail on a freshly launched client: bundles
     load lazily. It is the ONE icon entry checked against the loaded-bundle
     list (the rest report `info:` and are verified by icon fetches), so it
     is the only one that can go red for this reason. To settle it without
     opening a battle, fetch an icon from a bundle that IS loaded — e.g.
     `/icon?kind=element&id=force` (the param is `id`, not `name`). A real
     PNG back means the icon pipeline and its SSOT paths resolve, and the red
     is lazy-load, not drift.
   - Sections reported as `SSOT section has NO verifier` are OUR coverage
     debt, not game drift — an SSOT section was added without a handler in
     `truth.rs`. Confirm with
     `git log -S '"<section>":' -- shared/game-surface.json`: if it was added
     after the last game-update pass, the game did not break it.
3. **`cargo run -p autopilot --example gear_rehearsal`** — the gear flows,
   rehearsed read-only. Step 2 leaves every gear check `SKIPPED`, because
   after an update the client sits on Village and those surfaces only exist
   while their screen is up. This navigates to the champion screen, opens
   the gear panel, and drives each flow's READ-ONLY entry points
   (`checkroom::selected_hero`/`staged_ids`, `sell_stage::status`/`listing`,
   `heroes_selection::selected_ids`), then re-prints the gear truth checks —
   which now actually run (~35 context paths across `checkroom` and
   `sellScreen`).

   It CHANGES NOTHING: no Sell, no `OnSellClick`/`SelectAll` (the SSOT's
   `sellScreen._forbidden`), no equip. It cancels sell mode via `Hide` so the
   game is left as found. Expect **0 failing**; a failed READ is the drift
   class step 2 structurally cannot see — a renamed private field reads back
   null rather than erroring, so the flow would otherwise stage nothing and
   report success.

   Upgrading is not rehearsed because it is not driven through a screen:
   `upgrade::to_level` dispatches one command from anywhere and watches the
   silver. Its whole surface (commands, DTO fields, the location enum) is
   type-checked in step 2, which is the complete check for it.
4. **`npm run game:refresh`** — the corpus re-dumps in one command:
   `dump-skills` (skill formulas + descriptions → damage engine),
   `dump-heroes` (affinity/faction/rarity corpus), `gen-skill-slots`
   (a new skill's slot — `build:app` fails on a stale one), `dump-meta`
   (blessings, artifact sets, mastery tree), then `cargo test -p combat`,
   which re-parses every dumped formula — grammar/vocabulary drift fails
   there first.
5. **Art** — new champions ship portraits AND kit icons, and existing
   champions can gain a skill. Run all three; each covers what the others
   cannot reach:

   ```bash
   npm run art:sync                                                    # every family, from the game's files
   node scripts/dump-heroes.mjs --icons --refresh                      # portraits, live client
   node scripts/sync-champ-icons.mjs                                   # SFC asset pack gap fill, backfill only
   node scripts/sync-champ-icons.mjs --to-sfc                          # and the reverse: new portraits into the SFC pack
   ```

   `sync-bundle-icons.mjs` reads the launcher's cached BUNDLE FILES, so it
   does not depend on what the client has drawn and reaches the whole roster
   — including champions the account does not own and forms the game
   practically never renders. It is the one that picks up a new champion's
   kit and a new 4th skill on an old champion. It is incremental; `--force`
   re-pulls (its extraction is deterministic, so a forced run that changes
   nothing proves the art was not redrawn).

   It names every picture the game's files here do not hold yet. A new gear
   set with an art name of its own wants a line in the SSOT
   (`icons.artifactArt.setStems`); `npm run check:seticons` fails without it.
   `find-skill-icons.mjs` is a DISCOVERY tool for an unknown sprite-naming
   convention, not a sync; the convention is in the SSOT, so there is
   nothing to run after a normal patch.

   `--refresh` is the point: the plain `--icons` pull is GAP-FILL, so with the
   whole set already on disk a rerun reports "N already present, 0 exported"
   and refreshes nothing — stale art would ship forever. `--refresh` re-pulls
   what is there, and only ever replaces a portrait the client actually
   served, so champions the client cannot draw keep the art they have.

   Avatar bundles load LAZILY, so one pass reaches only what the client has
   drawn (a first run typically leaves several hundred "not loaded"). Scroll
   the champion Index in game and rerun to grow coverage; the SFC fill then
   backfills whatever the live client can never serve. Expect
   `0 in neither` — anything else is a champion with no art from either
   source.

   To tell a redrawn portrait from re-encode noise, compare pixels rather
   than bytes: WebP is not byte-deterministic, so most changed files differ
   by a handful of bytes and nothing visible.
6. **Diff the dumps** (`git diff docs/reference/data/`) —
   `skill-formula-analysis.md` is regenerated for exactly this: new formula
   families or vocabulary tokens show up as table diffs.
   - Its tables are count-sorted, so a content update reshuffles hundreds of
     rows and reading the diff by eye is hopeless. Set-diff the token NAMES
     instead — that is the check that matters, and it takes a second:

     ```bash
     tok() { grep -oE '^\| `[^`]+`' | sed 's/^| //' | sort -u; }
     git show HEAD:docs/reference/data/skill-formula-analysis.md | tok > /tmp/old
     tok < docs/reference/data/skill-formula-analysis.md > /tmp/new
     comm -23 /tmp/old /tmp/new   # removed
     comm -13 /tmp/old /tmp/new   # added
     ```

     Then repeat it over the `## Tokens the vocabulary does NOT cover`
     section alone (pipe through
     `awk '/^## Tokens the vocabulary does NOT cover/,0'` first). A new token
     merely JOINING that bucket is harmless — it is 500+ runtime-only
     battle-state tokens by design. A token FALLING OUT of the resolved set
     into it is real drift.
   - A hero-corpus content bump is normal; the enum DOMAINS must not move.
     Compare the distinct `affinity` / `rarity` / `faction` value sets across
     the two revisions of `hero-affinities.json` — a value disappearing means
     an enum was renumbered or renamed.
7. **`npm run check:ssot`** if any source changed, and a normal
   `cargo build` — then commit the SSOT + corpus changes together, naming
   the game version.

## Drift classes seen in the wild

- **Type moved namespaces**, members unchanged: `SharedModel.ItemRarity` →
  `SharedModel.Meta.ItemRarity`. Fix: one SSOT line. The truth check
  verifies enum name AND value tables, so a silent member renumbering would
  also be caught.
- **Root object reshaped**: the session `UserWrapper` stopped exposing
  `StaticData`; it only exists on `AppModel`. Reads that root at the wrong
  object fail with "no property X on UserWrapper". `/probe`(-many) takes
  `root=app` for AppModel-rooted chains since this update.
- **Property redeclared** (`new`-hidden): `AllianceWrapper.Appearance`
  gained a second declaration (`…WrapperReadOnly`), which makes
  `Type.GetProperty` throw `AmbiguousMatchException` — reflection reads
  through such a property SILENTLY return null (they masked as the known
  "alliance tag is lazy-loaded" null). The walker now resolves the
  most-derived declaration (`Reflect.Property`); if a read regresses to
  null after an update, suspect this class of change first.

## Cautions

- **The truth check can catch the transient startup BattleHUD** (the client
  briefly instantiates a battle state during boot). Useful — it verifies
  the battle surface without a fight — but if battle checks fail on a
  freshly started client, confirm against a REAL battle before editing the
  SSOT.
- `/ui-tree` is suspect on the current version: the client exited while
  serving it (unconfirmed cause). The truth check uses
  `/view-containers` (existence-only) instead. Treat `/ui-tree` as a new
  dump path per the battle-engine safety rules until it has run clean.
- Verifier coverage is structural: every SSOT section (and every
  `staticData` subsection) MUST have a handler in `autopilot::truth`, and
  an unknown one fails as "no verifier" — extend `truth.rs` when adding
  SSOT sections, or the check itself turns red.
- **A green check is not a working flow.** What the verifier proves is that
  the game still HAS what the SSOT names: types, DTO fields, enum types,
  and (screen permitting) that a context path resolves. It does not prove
  the flow still does the right thing with them — that a click still
  stages, that a price still reads. Step 3 closes most of that gap for
  gear; for anything driven end to end, the smoke examples are the witness
  (`sell_stage_smoke`, `dungeon_smoke`).
- **Not every SSOT path is dialog-rooted.** Some are RELATIVE to an object
  the flow walks to — a rack cell's `_checkroomArtifact`, a group's
  `InventoryItems/_list`. The verifier reports these as `relative paths`
  (info, not drift) rather than guessing at a root, because resolving them
  from the dialog would report a correct SSOT as broken. They are verified
  by the rehearsal, which actually walks there.
- Some SSOT `*Field` names belong to rows INSIDE a collection (a
  Dictionary's values — `staticData.doubleAscend`'s `Grade`). A member dump
  of the holder cannot see them; they are read, and so verified, by the
  corpus dumpers on every `game:refresh`.

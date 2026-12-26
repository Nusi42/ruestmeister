# Release Notes Prompt

Update `userDocs/HISTORY.md` with the entry for `v$TARGET_VERSION`. This is a non-interactive automation run; do not ask for confirmation. If something is ambiguous, state your assumption in one line and proceed.

The script that invokes you is `scripts/release/run-release-notes-catchup.ps1`. It calls you in one of two modes:
- **Single-pass** — one Claude run handles a release whose changed-line total fits the budget. `BULLETS_DIR` is empty; you read commits directly.
- **Reducer** — workers have already distilled the commits into bullet files. `BULLETS_DIR` points at them; you skip git and consolidate.

## Inputs (env vars)

| Variable | Meaning |
| --- | --- |
| `TARGET_VERSION` | Version without leading `v` (e.g. `0.2.0`). |
| `RELEASE_DATE` | ISO date for the heading (`yyyy-mm-dd`). |
| `COMMIT_RANGE` | Git range or single hash to inspect. |
| `RELEASE_STATUS` | `new-entry` (insert a fresh section), `unreleased-extend` (amend the existing `v$TARGET_VERSION` block), or `released-verify` (review only — change nothing unless inaccurate). |
| `BULLETS_DIR` | Empty in single-pass mode. In reducer mode, the directory holding `chunk-*.bullets.md` files. |
| `CHECKLIST_FILE` | Empty in reducer mode (workers already populated it). In single-pass, the file you APPEND maintainer-facing review items to. |

The script also prints a "Context for this run" block with the current values so you do not need `printenv` for the common ones.

If an **"Additional instruction from the maintainer for this run"** section follows the context block, treat it as steering for this run only — emphasis, ordering, length, or which changes matter most. It never overrides the rules below: no developer-only features, plain language, and the bilingual structure still apply.

## Workflow

### 1. Re-read baseline docs
- `CLAUDE.md` and the top of `userDocs/HISTORY.md` so your tone, structure, and ordering match prior releases.

### 2. Gather the changes
- **Single-pass mode** (`BULLETS_DIR` empty): run `git log --reverse --stat "$COMMIT_RANGE"` to get the overview, then `git show <hash>` on every commit that might affect what users experience. Treat commit messages as introductory — open the diff. Some commits run thousands of lines; budget your reading. Skip large binary diffs, `docs/reference/data/*.json` corpora regenerations, and icon syncs unless they change shipping behavior.
- **Reducer mode** (`BULLETS_DIR` set): read every `*.bullets.md` file in that directory. Each bullet ends with a short hash in parens for dedupe. Do not re-run `git show` — workers already inspected those commits. Only fall back to git if a bullet is too vague to convert into a user-facing note.

### 3. Compose the entry in `userDocs/HISTORY.md`

The file is user-facing and ships with the app — it must name no file, script or internal of this repository. Ordered newest → oldest, under the header block. Honor `RELEASE_STATUS`:
- `new-entry`: insert a new section directly above the newest existing `## vX.Y.Z`.
- `unreleased-extend`: amend the existing `v$TARGET_VERSION` block — add new bullets, revise wording, do not duplicate the heading.
- `released-verify`: read the existing entry against the commit history. Only edit if you find a factual error; otherwise leave it alone and say so in the report.

Section structure:

```markdown
## v$TARGET_VERSION — $RELEASE_DATE
English:
- Concrete user-facing change in plain language. Raid: Shadow Legends terms welcome. The words are
  the glossary in `docs/wording.md` — one word per concept, never a synonym.
- Another distinct change. "Bug fixes" alone is never acceptable — name the fix.

Deutsch:
- Gleiche Punkte auf Deutsch, in Alltagssprache.
- Weitere Änderung.
```

Each language block may end with a line starting with `🎬 ` (a movie quote). A later step of the script writes and replaces it: leave an existing one where it is, last in its block, and never write one yourself.

### 4. Append maintainer items to `$CHECKLIST_FILE` (single-pass only; skip if empty)

A checklist item is a **concrete action the maintainer still has to take** — not a reminder to look at something that already shipped. The default is to add **nothing**. Before flagging anything, confirm a later commit in the range hasn't already resolved it. Bullets only; no headings — the script wraps them in a per-version section afterward.

Add an item ONLY when it is actionable and still open, e.g.:
- Unfinished cleanup gated on a condition ("drop the fallback once the bridge reports X").
- A change to something PERSISTED (`%APPDATA%\ruestmeister\`: config, profile bundles, saved plans/presets/teams) whose backward compatibility you could not confirm from the diff.
- A regression you genuinely suspect but cannot confirm — say why.
- Tests skipped or `.fixme`'d in the window with no removal date.
- Docs that drifted out of sync with the change (especially `CLAUDE.md`, `docs/releasing.md`, `docs/BACKLOG.md`).
- A game constant that moved and might need a `shared/game-surface.json` update after the next game patch.

Do NOT add:
- "Verify `<feature>` works" notes for changes that shipped with passing e2e tests.
- Restatements that tests or fixtures were updated when the diff already shows they were.
- "No follow-up needed" notes — if there is no action, write nothing.
- Generic "test on another machine" reminders without a specific, identified risk.

Each item must name the action and its trigger/condition. When in doubt, leave it out — an empty checklist is the expected, healthy outcome.

If you find no concerns, leave `$CHECKLIST_FILE` untouched.

## Rules

- **Never** stage, commit, or amend git. The maintainer handles commits.
- Keep tone factual and user-focused. **The words are `docs/wording.md`** — the one wording rule file: its glossary, its banned marketing and software vocabulary, its reader. Nothing here adds a rule of its own.
- **Bug fixes: describe the symptom, not the mechanism.** Say what the user saw go wrong and what now happens instead. If context genuinely helps, name the improvement that caused it, in plain words.
- **Only mention changes that meaningfully affect users.** Skip minor UI polish, cosmetic tweaks, and internal-only improvements unless there are no other changes for the release — in that case they may be included.
- **Do not mention developer-only machinery.** The SSOT guards (`check:ssot`, `check:ui`, `check:version`, `check:manifests`), the event codegen, the reflection walker's internals, probe scripts, `docs/reference/` captures, test harnesses and the bridge's wire protocol are all internal. Only what someone USING the app notices belongs here.
- **Never name a real account, player name, or anything from a live probe.** Those appear in reference notes and commit messages; they must not reach a shipped file.
- **Be aware of what is new vs. already released.** Before writing a bullet, check whether the feature it describes already existed in a previous release entry. Do not write "Fixed: …" for a bug that was introduced *and* fixed within the same window — it never affected users.
- Drop features added and removed within the same release window.
- Drop fixes for features added in the same release window.
- One bullet per distinct change. Do not collapse unrelated improvements into a single line. Break long sentences instead of writing paragraphs.

## Quality check before reporting back

- English and German bullets cover the same points, in roughly the same order.
- No account names, probe notes, or internal tooling leaked through.
- Blank line between the English and German blocks, and between releases.
- The entry is the newest version section in the file (or the amended one, for `unreleased-extend`), and the file's header block is still on top.

## Report

In your final message, summarize:
- Which bullets you wrote (one line each is fine).
- Anything you flagged in the checklist.
- Anything that needs manual verification (commits you could not interpret, tone calls you were unsure about).

When the maintainer reruns the script, follow the same process and update the existing entry rather than duplicating it.

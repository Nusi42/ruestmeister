# Release Notes Quote Prompt

Close the `v$TARGET_VERSION` entry of `userDocs/HISTORY.md` with one movie quote per language — a small thank-you for whoever read the whole entry. This is a non-interactive automation run; do not ask for confirmation.

The script that invokes you is `scripts/release/run-release-notes-catchup.ps1`. It runs you after the entry itself is written, so the bullets are final: read them, do not change them.

## Inputs (env vars)

| Variable | Meaning |
| --- | --- |
| `TARGET_VERSION` | Version without leading `v` (e.g. `0.2.0`). |

## What to write

1. Read the `## v$TARGET_VERSION` section of `userDocs/HISTORY.md`. It has one block per language, each opened by a label line (`English:`, `Deutsch:`, any other that appears).
2. Find the release's theme in its bullets: what it is mostly about (a new battle mode, a search that looks further ahead, faster loading, many fixes…).
3. Pick ONE real film line that fits that theme — a wink at the changes, not a summary of them. Use the same film for every language.
4. Put it as the LAST line of every language block, after a blank line below the last bullet:

```markdown
English:
- …last bullet.

🎬 "I love it when a plan comes together." — The A-Team (2010)

Deutsch:
- …letzter Punkt.

🎬 „Ich liebe es, wenn ein Plan funktioniert.“ — Das A-Team – Der Film (2010)
```

The example shows the format only — do not reuse its film. Look at the earlier entries in the file too and do not repeat a film used there.

## Rules

- **Only a line you are sure is genuine and attributed right.** No invented, paraphrased or misattributed quotes. If no line on theme is one you are certain of, take a well-known line you ARE certain of that fits loosely.
- **Short:** one or two sentences, at most 20 words. Never a passage.
- **Each language in its own language.** German uses the line as the German dub says it when you know it, otherwise a faithful translation, with German quotation marks („…“) and the German release title where the film has one. Any other language follows the same rule with its own conventions.
- **Plain text only:** the line starts with `🎬 `, then the quote in quotation marks, ` — `, the film title and the year in parentheses. No `>`, no italics, no link: the app renders the file itself, and anything else shows as raw characters.
- **Nothing from a live game account,** no file, script or internal of this repository — the file ships with the app.
- **Idempotent:** if a block already ends with a `🎬 ` line, replace it (keep it if it still fits and was correct). There is exactly one `🎬 ` line per language block, never two.
- Change nothing else in the file: no bullet, heading, blank-line layout or other release.
- **Never** stage, commit, or amend git.

## Report

In your final message, give the quote and film you chose and, in one line, why it fits this release.

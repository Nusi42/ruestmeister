# Gear actions — what the app does TO a piece

The Gear screen's selection is one thing; what a verb does with it is not. This
doc covers the two verbs and the guard they share.

`sfc-integration.md` covers where sellfile VERDICTS come from. This is about the
acting.

## The asymmetry that shapes everything

| | Sell | Upgrade |
| --- | --- | --- |
| Game's own model | sell mode holds many ticks at once | one piece per interaction |
| The selection is | a screen STATE, synced 1:1 | a PLAN — N sequential operations |
| Reversible? | yes, ticking changes no account state | no, each step spends silver |
| Who commits | the player, in game (Sell button) | the run, step by step |

`sell_stage::sync` is *internally* a serial per-piece loop (the game's tick is a
toggle, so each piece is read then clicked) — but it is free and reversible, and
it ends with the player pressing Sell themselves. An upgrade run cannot borrow
that shape: it spends on the user's behalf, so it gets a plan you approve, a
target you set, and a stop that works between pieces.

That is the whole reason Upgrade is a run panel and not a second button beside
Stage. Two controls of identical visual weight on a shared selection, where one
ticks boxes and the other spends millions of silver, is the design mistake this
avoids. The `Upgrade…` ellipsis is load-bearing: it OPENS the plan.

## The tag vetoes

Two per-account lists in Settings ▸ Tags: gear carrying a **Never sell** tag
is sold only after the Gear page asked, gear carrying a **Never upgrade** tag
is upgraded only after it asked. What cannot ask (Mirror, a farm run, the
agent's tools) leaves such a piece alone.

**Two lists, not one**, because the intents are opposite — fodder is safe to
sell and pointless to upgrade, a keeper is the reverse. One combined list would
make the user give up whichever meaning they needed less.

**They live on the account's `Tags`, not in `AppConfig`.** A veto names tag
ids and tags are per account, so an app-wide config field would point one
account's veto at another account's tag. Same home and same save path as
`autoTag`, which is why the Tags card is already the odd one out on that
screen.

`deleteTag` clears the id from both lists **in the same write**. A veto naming
a tag that no longer exists silently protects nothing — worse than the
auto-tag's dangling pointer, which merely does nothing.

`vetoedByTag(tags, kind, pieceId)` is THE predicate. It asks only what the
piece CARRIES — deliberately blind to level, inbox and sellfile verdict, which
are separate holds with separate wording.

## The two guards are not the same guard

The sell guard is `guardHold` (`src/sellStage.tsx`): one order of reasons for
the Gear page, Mirror, a farm run and the agent's sell tools. The sellfile's
two holds come after it, and only where a sellfile judges the piece.

| Piece | Sell | Upgrade | Why |
| --- | --- | --- | --- |
| Carries a veto tag | held (`tag`) | held (`tag`) | independent lists |
| In the inbox | held — can't be ticked | **allowed** | unclaimed gear can't be sold but CAN be levelled |
| Sellfile says sell | — | — | the user's call — upgrading is how you find out what a piece is worth |
| Sellfile says keep | held (`sellfile`, or `safeguard` when a safeguard saved it) | — | not asked of the agent's tools: an agent names its pieces one by one |
| In a team's saved gear | held (`team`) | — | a setting, on by default (`gear.guard_team_gear`); the Gear page asks, Mirror and a farm run leave it |
| In a build an agent locked | held (`build`) | — | `optimizerSellCandidates`, its `neverSell` |
| Read-only | held (`locked`) | — | the bridge refuses to sell it |
| Already at target | — | filtered, shown greyed | nothing to do |

**There is no player-facing gear lock in this game.** `UiPiece.locked` is the
bridge's `readOnly` flag, not a lock a player sets — the sell guard holds such a
piece because selling it would fail, which is not a reason an upgrade needs to
care about. Nothing here is waiting on a probe.

## The plan is a goal

The target level is a GOAL, not a floor: every selected piece **under** it is
taken **to** it. Pieces already at or above it are filtered out of the run — but
they stay on screen, greyed, saying "already there". Nine of thirty-eight
quietly vanishing is how a user stops trusting a count.

`planUpgrade` produces the plan and `planTally` counts it; the panel renders
those and the (future) walk consumes them, so neither can hold its own opinion
about what a target means. The slider snaps to the game's own milestones
(0/4/8/12/16), derived from `MAX_LEVEL` rather than spelled out.

## What a card's band says

The run reuses the gear grid's cards and fills the cell's already-reserved
`footer` slot — the same slot the pool inspector's verdict band uses. No new
card: `PieceCard` also already renders a level chip in a "crafted" accent when a
shown piece differs from the real one, which is what `4 → 12` rides on.

**Footers are all-or-nothing per grid** (`hasFooters` feeds the slice-height
math), which is why "already there" is written out rather than left blank — a
blank band would be a layout hole.

The band carries **outcome, and nothing else**. Deliberately absent: stat
deltas, roll counts, efficiency scores, elapsed time, attempt counters. A grid
of forty cards each carrying five figures is unreadable at exactly the moment
the user needs to spot the one that went wrong.

**Silver is not shown yet, and that is a gap, not a decision.** The bridge's
`price` field never reaches `UiPiece`, so the app cannot compute a run's cost.
Until it is plumbed through, a planned piece states its levels — which it does
know — rather than a number it would have to invent.

## Which substat took the roll

An upgrade grants a substat roll every fourth level, and **the game picks which
substat at random**. So a before/after cannot be predicted — only observed.

The gear card already receives the real piece beside the shown one (that is how
theorycraft marks a crafted line), so `RollBadge` takes a `was` count and marks
the line whose roll count went up, naming the move on hover. Classic lines are
matched by stat identity and anomalous ones by axis; **neither may be matched by
position**, because the game reorders substats and a positional read credits the
wrong line.

## The account's gear record

`gearStats.ts` keeps what this app's own upgrade runs did: total silver, the
upgrade and failure counts, and — keyed `slot | milestone | statKey` — where
each milestone roll landed. Reached by right-clicking `Upgrade…`, because a
statistic about upgrading belongs to that verb rather than to a nav entry.

**Counters, not a log, and that is the whole design.** A row per upgrade would
be tens of thousands of rows to parse out of the store on every account load —
and the dump is read on every page mount. Counters are O(1) per upgrade and a
fixed few kB however long the account has been played, which is what lets the
record ride along in the dump for free. The cost is that individual upgrades
cannot be replayed; a statistics screen asks aggregate questions by definition.

Adding a dimension multiplies the buckets, so anything beyond slot × milestone ×
stat (rank? rarity? set?) should be asked for before it is added.

**Only the app's own runs are recorded.** An upgrade done by hand in the game is
invisible here, deliberately: attributing it would mean diffing every sync's
vault against the last, which is exactly the per-sync work the speed constraint
forbids. The empty state says so, rather than showing a table of zeroes.

`gearStats.ts` imports **nothing** from `model.ts`, though it wants both
`MAX_LEVEL` and `variantKeyOf`. `model.ts` imports it back (to decode the record
into `AccountData`), and the cycle is not a lint nit — the app failed to boot
with `Cannot access 'ec' before initialization`. The ceiling and the stat keys
arrive as arguments instead. Keep that arrow one-way.

## How the run actually works

`Start` walks the plan one piece at a time, and it is **live** — the
`gear.upgrade.run` capability is no longer gated.

Per piece, the backend (`autopilot::upgrade`) dispatches the game's INSTANT
upgrade command with the target as its level limit — one call, no screen
opened — and measures the walk on both sides:

```
read chance band  →  StartInstant  →  poll the vault for the level
                                   →  read silver again
```

`silver` is therefore the whole level's cost including every failed attempt
inside it, which is the honest number and the one the record stores. Each level
comes back on `UPGRADE_RUN_EVENT` as it lands.

Rules the loop keeps:

- **Serial, always.** The game has ONE upgrade overlay, so two pieces at once
  would fight over it.
- **Stop takes effect between pieces.** A level in flight is already paid for
  and cannot be recalled; pretending otherwise would be a lie.
- **A level that does not land ends the run.** That is what running out of
  silver looks like from here, and the next piece would hit the same wall. The
  panel says so rather than looking finished.
- **The record is written once, at the end.** A store write per level would be
  dozens of round trips for a number nobody reads until the screen is opened.
- **Cancel becomes Close once anything has been spent** — nothing can be taken
  back, so offering "cancel" would misrepresent it.

The card of the piece being worked wears the app's "this, now" colour, the same
mark the queue's running row uses.

What is still open lives in BACKLOG F9.

## Reuse, and why it is load-bearing

Four things here already existed, and a second copy of any of them would drift:

| Thing | The one definition |
| --- | --- |
| The multi-tag pick row | `PickListRow` (`components.tsx`) — lifted off the optimizer's settings object so Settings could use it; `PoolPickRow` now wraps it |
| Tags + their gear counts | `tagPickOptions` (`model.ts`) — the pool tab and both vetoes offer one list with one set of counts |
| "Is this piece held back, and why" | `vetoedByTag` for the veto half; the sell guard's own `splitSelection` keeps the rest |
| The gear card + its footer band | `GearCell.footer`, already used by the pool inspector's verdict band |

The batch equip dialog's per-member card follows the same rule: it draws
`ChampIdentityRow`, extracted from `ChampSummary` so the roster's champion card
and the dialog read one definition. The full champion card is 312×378 and
carries a stat column an equip walk has no use for — twelve of those is four
screens of scrolling in a dialog — so the dialog takes the identity half only.
Its offscreen paint guard (`contentVisibility` + a reserved intrinsic height) is
kept: hundreds of 3×3 gear maps froze that dialog once already.

# The Optimizer queue: groups, and one champion in several entries

How the run queue answers "this champion is already in the queue". The code
is `src/optimizer/queue.ts` (admission, the runner, the loader) and
`src/optimizer/cue.ts` (the presses' shared door). The user-facing words
are the Optimizer's page manual (`manual.opt.queue.*`).

## Groups: Solo and gear groups

The queue is groups. **Solo** is exactly one, unnumbered, and hidden while
empty (the page's draft counts as something in it); while an entry is dragged
an empty Solo shows as a drop zone, in its place on top, so an entry can always
be moved into it (`QueueCard`'s `dragging`). Once it holds something it shows as
any group does: every entry in it, a champion or a team, uses all your gear
whatever anything else keeps, and keeps nothing from anyone. The members of a
Solo team still never share a piece with each other (the internal lock
`ledgerFor` reads, in every group). **Gear groups** are at least one, always
shown, even empty. Inside a gear group no piece is shared and the entry on top
picks first. Each group uses all your gear, whatever the other groups take
(nothing is held between groups): `holdsAgainst(holder, subject)`
is the one question, true for a team's own members and for entries of the same
gear group, false for everything else.

A gear group's name is its place, never stored: "Gear group" while there is
one, "Group 1", "Group 2" from the second on (`groupName`), so a name renumbers
when a group is removed or moved.

An entry carries its `group` (`SOLO` or a gear group's id); the queue carries
`groups`, the gear group ids in order. `entries` is always in RUN ORDER:
Solo first, then each gear group in `groups` order, an entry's own place
inside its group (`normalizeOrder`, run by every edit and by the loader). The
runner, the rail and "below" all read that one list.

Words: "reserving" and "free" are not words a user reads for queue entries.
In code `reservesGear(e)` is "in a gear group", and the calculator mark is
gone: the group is the statement.

### Where an entry goes

The Run card's **Into** names the group the subject joins when kept: a lone
champion defaults to Solo, a team to the LAST gear group, where it joins at the
end (`defaultGroupFor`; the Teams page's Queue and the Optimizer's draft and Keep
alike), and a subject
that already has an entry defaults to the group of that entry, so a kept
subject stays lit. A pick belongs to one subject. **New group** adds an empty
gear group at once and picks it. The Champions roster's add puts a champion
into Solo and the Teams page's Queue puts a team into its default group.

The **Into** list is one `PickMenuRow` per choice: a glyph for its kind (a person
for Solo, a plus for New group, layers for a gear group; `compactIcon`, level
with the name line), the name, the champions it holds in run order as small faces (`FaceStrip`, "+N"
for the rest) and a check on the current pick.

A gear group's ⋯ menu moves it up or down and removes it; the ONLY gear group
offers **Clear group** instead (`clearGroup`, asks first, stops a run inside
it) and stays, empty. Solo's menu offers **Remove all**.

**Equip all**, left of a gear group's ⋯, opens ONE equip dialog over every
finished entry's Equip in that group (`groupEquipTargets`): run order, a
champion once, their first entry answering (a later one keeps that build). The
entry whose search runs is left out, as its own Equip is inert. Solo has none:
its entries keep nothing from each other, so two of them may want one piece.

The queue card's live block, idle or settled, draws the running readout's own
lines with their labels and "—" for every value, so nothing moves when a run
starts; the idle sentence ("Runs …") sits in the subject line only when it fits.

Dragging an entry onto a row or a header of another group moves it
(`moveEntry`), and Solo and the gear groups are always valid drops. What an
entry decided against its old group is replaced: into a gear group it goes
back to waiting and releases what it held (its build was searched against
other pieces); into Solo it keeps its result and releases what it held. A live
entry does not move. A single is refused where another entry of the target
gear group contains her (`moveRefusal`); a team never is.

Duplicates are allowed: the same champion or team in several groups, or twice
in one. Pressing the SAME subject again in the group it already sits in runs
that entry again in place (`entryOfKindFor`) rather than adding a copy.

### Flatten: one order across a group's teams

A gear group's header carries **Flatten** (`setFlat`), a toggle that is inert
for Solo (which has none) and while the group runs (`groupRuns`: the order a
run walks never changes under it). `OptimizerQueue.flat` lists the flat gear
groups; `flatOrder` keeps each group's order, written when it is flattened and
on every drag (`moveFlat`), and kept while the group is back to team by team,
so the next Flatten finds it as it was left.

Flat, the group is a list of **slots**, one per champion of each entry
(`FlatSlot` = entry + champion; a single is her own entry). `flatSlots` is the
order read against the queue: what is gone dropped, what is new appended in
team-by-team order. `flatRows` shows each champion ONCE, at her highest slot;
her other slots are hidden copies, named in the "+N" badge's hover. Who BUILDS a
champion in a flat group is her first slot, not her first entry:
`reservingChampions` reads it, so built above, the ledger and every mark follow
without a second rule. Dragging a row moves her hidden copies with her, so she
stays the builder. Toggling re-settles built above in the same edit.

The runner walks a flat group once, at its first entry (`nextFlatSubject`):
the first waiting slot, across teams, passing over set-aside members and hidden
copies. A team settles (and its history row lands) as soon as its own members
are all accounted for. "Run again from here" in a flat group is the slots from
hers on in the flat order (`flatRuns`); a set-aside entry or member after her
is frozen, as everywhere. Holds stay per finisher (`ledgerFor` never read
position). Team entries keep their own order and duplicates underneath: going
back restores them untouched.

### Stored shape

MIGRATION (Flatten), in `decodeQueue`: a doc written before has no
`flat` and no `flatOrder`; it reads back with nothing flat and nothing to
remember, and the loader writes the live shape back. A stored flat group or
order the queue has no group for is dropped. Fixture of the old shape:
`tests/fixtures/optimizer-queue-before-flatten.json`, run by
`src/optimizer/queueFlatten.test.ts`.

MIGRATION (queue groups), in `decodeQueue`, the queue's one loader:
a doc written before has an `reserves` flag on every entry and no `groups`.
Every reserving entry reads back in the Gear group (id `gear`) in its order;
every free entry in Solo. The loader writes the live shape back. Fixture of
the old shape: `tests/fixtures/optimizer-queue-before-groups.json`, run by
`src/optimizer/queueGroups.test.ts`.

## Sharing a champion inside a gear group

Everything below is scoped to ONE gear group: "the entries above" means above
in the same group.

Solo entries share a champion freely: they take nothing off the table, so a
second one costs nothing and is a different question ("Kael alone" is not
"Kael in Siege A").

Entries of a gear group share by order: the first one builds her. The queue's
promise is that every champion of a group can wear her build at the same
time, so a champion has exactly one build per group. Of the entries of the
group that contain her, the FIRST (top to bottom) is her **builder**: it runs
her and holds her build. In every later entry of that group she is **built
above**:

- she sits out that entry's run, the way a set-aside member does;
- her team-mates run around her build: the builder holds its pieces, and
  an entry of a gear group already leaves held pieces alone (`ledgerFor`);
- the rail dims her and marks her; the hover names the builder.

Built above is a READING of the group's order, never stored. A champion in two
gear groups is built in each, and nothing is shared between them.

### When the order changes

Moving an entry, moving it into another group, removing it, and editing a
cued team's members can all change who builds a champion. The queue
re-settles in the same edit (`settleBuiltAbove`):

- a champion who BECOMES built above in an entry loses that entry's result
  and holds for her: they were chosen while she was its builder, and a
  hold left behind would promise her gear twice. A search running for her
  is stopped and the queue goes on;
- a champion who STOPS being built above has no result in that entry. In a
  finished team she reads "joined after this run", exactly like a member
  added to the team after it ran; in a waiting entry she simply runs.

### Singles in a gear group

A single champion's entry is one subject with nothing around it, so built
above leaves it nothing to run:

- **Adding** her to a gear group while another entry of that group contains
  her is refused, naming that entry. Her OWN entry in the group is not a
  refusal: the press runs it again in place.
- **Moving** her into such a group is refused the same way.
- If moving entries makes her built above anyway, her entry is passed over
  by the runner and marked; moving it back above makes it run again.

A team is never refused for an overlap: its other members still have
something to run. A team whose every member is built above runs nothing,
settles as done and writes no history row.

## The draft: the screen's subject waits at the bottom

The Optimizer's own subject (the team or champion on its screen, however it
was picked: the page, its subject picker, the queue rows, an agent tool) is a
**draft**: a waiting row the rail draws last in its group, as a normal entry
with only a dashed border (full opacity), members unfolded and numbered. Its group is the Run card's **Into**. Picking another subject replaces it; browsing never
adds entries. Other screens (Teams, Champions) keep their explicit buttons
and never make one.

The draft is **derived, never stored**: `OptimizerPage` builds it from the
subject and the queue on every render (`draftEntry`) and hands it to
`QueueCard` as a prop. It is not in `queueSession.queue`, so the runner,
the ledger and the stored queue never see it, and a reload cannot bring a
stale one back. No stored shape changed, so no loader step exists.

It joins the queue only through `keepSubject`: **Keep in queue** on the Run
card, or the ▶ press, which calls `QueueCtx.keepDraft` before `startQueue`
(the agent tool for it does the same), so ▶ runs the queue with the draft and
running keeps it. So does every press that acts on the draft: its tick, a
member's tick, a re-run (↻, ↻⤓) on it or on a member, and a member drag on the
unsaved scratch team (`kept()` in `EntryRowBody`; `QueueCtx.keepDraft` answers
the new entry's id, the last of its group). The draft's Equip is inert ("nothing
to equip until it runs"). Its grip is live: a drop anywhere (another place, another group, Solo, the New
gear group zone) keeps it first, then moves the kept entry, so the drop's place
wins over "the end of the last group"; a cancelled drag keeps nothing. Its bin,
and a drop on the bin, take it off the screen as removing the subject's row
does (below). A re-run press's hover (and the marks on other rows) says what
WILL happen once it is kept: `rerunScope(..., draft)` reads the queue as if the
draft stood at the end of its group (`queueWithDraft`). Nothing moves between
draft and kept: the dashed border turns into the normal one. A subject that already
has an entry in the group **Into** names has no draft: that entry is lit and
the card's press reads **Kept in queue**, inert. The same subject picked into
another group makes a draft again. A lone champion with run blockers has none
either (the press's hover names them), and neither has one another entry of
the target gear group already contains (the press says who holds her). The unsaved scratch team has no stored id to draw: its press
stores it as a team, and it makes no draft.

**Removing the subject's row** (the draft, or the lit kept entry; its bin, a
drop on the bin, or the agent's `optimizer.dequeue`) moves the page on: the row
below it in the rail's drawn order, groups crossed, takes the screen, else the
row above. All three go through `QueueCtx.removeRow`, which the page sets
(`subjectAfterRemove` picks the row). With no row left the page has NO
SUBJECT: no champion, no team, no draft, and the tabs give way to "Pick a
champion or a team". The unsaved scratch is kept but not shown; picking No team
brings it back. Empty is remembered: the UI memory's `subjectEmpty` is set, so
neither a re-decode (a sync, a tag write) nor a restart fills the page, and any
subject picked clears it.

A team waiting in the queue is unfolded when it first appears; a fold the
user makes stays.

## Running one champion again

Every champion row has two presses. **Run only this one** (`rerunAlone`)
resets her and nothing else; everyone else keeps what they hold and is
searched around. **Run again from here** on a team member
(`rerunMemberFrom` / `requeueMemberFrom`) resets her, every member after her
in her team's plan and every entry below her entry in the same group,
releases their holds in one edit, and runs in order. Earlier members and entries are untouched. A
member built above runs where she is built, so both presses are redirected
to her builder. A set-aside member after her, and a set-aside entry below,
are frozen: they keep result, holds and reserve and are searched around.
A single's or a team header's **Run again from here** is `rerunFrom`.

`rerunScope` names who runs again and who keeps a build for a press, from
the same selections the reset uses. The rail marks every row it names
(padlock: keeps its build, ↻: runs again) while the pointer or focus is on
a press, in a slot each row reserves, and the press's hover lists up to three
champions then "and N more", counted by champion. Both presses are inert
while the queue runs.

## A member who does not search still has a build

A team member sits a run out for three reasons, and all three end the same
way: she does not search, she keeps a build, and her team-mates may not use
its pieces (`keptByMates`, read into the run's ledger in `drive`).

| Why she sits out | What she keeps |
|---|---|
| Scores nothing (`scoresNothing`: no weight, no eHP, no damage, no tie breaker) | What she wears. Her turn records it as her result and her reserve (`keepWorn`); no run is saved. |
| Set aside (the member, or her whole team) | Her holds; with none, what she wears — written at the tick so the marks show it, re-read when the queue starts (`wornClaimant`, `refreshWornClaims`). Entries of a gear group only: a Solo team claims nothing from the queue. |
| Built above | Her builder's result in the same group; until the builder has one, what she wears. Equip puts the builder's build on her (`equipPiecesOf` with `teams`). |

The worn gear of a member who has not been reserved yet is read at run time,
so a member LATER in the plan is protected from the ones before her.

Unticking means that one thing for every subject: a member, a whole team
(each of its members) and a single in a gear group all keep their holds, else
what they wear (`wornClaimant`). A member built above claims nothing of
her own: her builder holds her build.

A worn-gear claim is marked as one (`OptimizerQueue.wornClaims`), so
ticking the subject back in drops it and nothing else — a finished member's
result, held or not, stays.

## A Min or Max relative to a team-mate (F16)

A member's stat row can name team-mates instead of a number
(`StatConfig.minRel` / `maxRel`, a `StatRelation` whose `mates` is a list of
roster ids or `"all"`): a Min "above each of them by +N or +x%", so above
the highest; a Max "below each", so below the lowest. `"all"` is spelled
out as every other member of the plan when it is read (`teamRelations`), so
a member who joins later counts too. The rule is
`src/optimizer/relations.ts`; the queue applies it in `drive`. A relation
stored before lists named one team-mate as `mate`; the loader
(`decodeStatRelation`) reads it as a list of one.

**Members are searched one after another**, in the plan's order, and the
solver sees one champion per call. So a relation is never a constraint
inside the solver: before each member's run the queue turns every relation
touching her into a plain Min or Max (`teamBoundsFor`) and lays it over her
settings (`withTeamBounds`, the tighter of a typed value and a bound wins).
The solver honours that like any typed limit.

**Whoever runs second is bound.** The team-mates already decided give the
owner's bound — the extreme of them plus or minus the margin; a percent
counts from that one. A team-mate still to be searched in this run is left
out; when they run, they carry the relation's other side against the
owner's fresh build, per member: "Arbiter at least 10 above Lilitu" with
Arbiter done at 362 is "Lilitu at most 352" (`mateBound`; a percent
divides). "Above every team-mate" is exactly "each team-mate at most the
owner minus the margin", so the per-member side loses nothing. This keeps the plan's order — the gear
priority the user set — and needs no reordering. A topological order
(build the named team-mate first) was the other way; it was not taken
because it silently overrides that priority and is the less feasible
direction: the team-mate built first may take the very gear the owner needs
to stay above them, where a cap on the second member can always be met by
a slower build.

**Where the team-mate's number comes from** is one function, `mateState`:
their build from this run once it is done; built above or set aside after a
run, their kept build (a build held by hand is the one read); else their
current gear (`wornReading`: the Stats tab's Current, scenario in, buffs
out). Changing that to "refuse" is a change there alone.

**Cycles** are broken in `relationStatuses`: a relation is one link of
"above" per team-mate it names (`"all"`: per member). Per stat, relations
are taken in the order they were set (`at`, renewed when the list changes),
and one whose link closes a loop of "above" is ignored whole — the same
relation whatever order the members run in. A listed member no longer in
the team is passed over, and a relation with none left is unset, never
deleted; a replacement rewrites the list (`withPlanMemberReplaced`), so it
follows the place.

**What a run used** is stored on the run (`SavedRun.teamBounds`): the Results
band reads it, and the run's input digest is asked again with it
(`inputDigestSettings`), so a bound does not read as a moved input. The
bounds are also saved with the queue before the search starts
(`OptimizerQueue.liveBounds`): a search outlives a webview reload while the
drive loop does not, and the page's `adoptResult` takes them from there
(`takeLiveBounds`). A build's stat cell on the Results tab says how far it
clears each bound (`boundClearance`). A
queue outcome keeps its winner's totals (`QueueOutcome.totals`) for the
next member to read.

Not modelled: leader SPD auras and start-of-battle blessings. The margin is
the user's buffer for them.

## Nothing leaves the queue unless the user removes it

No press, team edit or reload takes an entry out to make room for another.
The rules this replaced — a team press evicting the entries that
held its champions, refusing one that would break a team up, a team edit
removing the later entry, the loader demoting or dropping duplicates —
are gone; built above answers all of them without losing anything.

## The gear saved before belongs to an entry

The Results tab's "Saved before" row is a copy of a team's saved gear for a
champion, taken the first time that gear is saved over while she is in the
queue — by the user or by "Save each best build as saved gear"
(`keepSavedBefore`, called by the one teams write path `saveTeamsToStore`,
which is handed the teams it replaces). The first entry holding her then owns
it (`OptimizerQueue.savedBefore`): a re-run of that entry, with any
settings, keeps it; the entry leaving the queue drops it (`normalizeOrder`).
Hiding the row deletes it, and the next overwrite takes a fresh one. A run
no longer carries its own copy: `normalizeSavedRun` drops a stored
`savedAtStart`, which was taken at a different moment (the run's start).

## What a press says before it is pressed

- A team put into a gear group whose team shares champions with earlier
  entries of that group: "Kael wears the build from “Siege A” above."
  (several: counted).
- A press that runs its own entry again: "Runs it again in place." and,
  when entries below it reset too, how many.
- A single refused by a gear group: names the entry that contains her.

## Unchanged

The internal lock inside a team (members keep pieces from each other, in Solo
too), holds and set aside, `requeueFrom`'s reset of the suffix (now of its own
group) work as before. A finished entry stays, Solo included; the card's
**Clear finished** sweeps the finished Solo rows.

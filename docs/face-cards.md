# Champion face cards

Every champion portrait the app draws opens one card on hover, and every
portrait says **what it is** — whose champion and where her numbers come
from. This file is the contract and the rules behind it.
The code: `src/faceCard.tsx` (the source type and the one
resolver), `src/champFaceParts.tsx` (`ChampFace`), `src/typeHeader.tsx` (the
shared header and the identity card), `src/components.tsx` (the plate stack).

## The contract

A portrait is drawn inside `<ChampFace champ name source>`; `source` is a
`FaceSource` and has no default. `FaceStrip` takes `sourceOf` the same way.
The resolver (`useFaceCard`) is the only code that turns a source into a
card and the only code that knows the fallbacks.

| Source | What the card shows | Falls to |
|---|---|---|
| `copy` | Our champion now: gear, stats, masteries, blessing, relic. With `saved`: Saved \| Now from that team. | identity |
| `fought` | One recorded battle's build, either side (battle first). | its `else` |
| `fight` | A running or viewed fight: the slot as it began; with `live`, the battle's current stats. | its `else` |
| `met` | An average over battles: the dates of the first and last battle it reads, typical value and range per stat, most-worn sets, relics, blessings, masteries. | its `else`, else identity |
| `place` | A place's champion as the place tunes her. | — |
| `kind` | The identity card: portrait, affinity, role, name, faction. | — |
| `noCard` | No card, on purpose, with the reason: `seat`, `inCard`, `hostPlate`, `silent`, `inPlate`. | — |

`noNumbers(typeId, side, { arena, place })` is the fallback of a battle that
kept no numbers on her: in arena her average, at a known place the place's
card, else identity — never her account copy. `ownSource` / `ownSourceOf` give
a face of ours: `copy` (with a team's saved gear) where a copy stands behind
it, `kind` where none does; `memberSource(team, face)` is the same for a
member of a known team, with that team's saved gear. `arenaOf(kind)` maps a
battle's kind to the averages it reads.

## The card

- One card, three levels, decided by the data alone: **full** (pieces),
  **stats**, **identity**. Every level opens with the same header.
- **Missing data is never written.** No "never met", "not recorded", "no
  numbers" — the card shows what exists and closes up. No plate only to say
  something is missing.
- **Gear column:** pieces → the map; sets logged without pieces → the map
  with empty slots and the sets under it; neither → no column, and the card
  is only as wide as its name line or its stats. A logged piece has a
  negative id (`battleGear`), so "any piece" is `!== 0`.
- **Words about the card ride plates stacked above it, never inside it**,
  and only when they add something the hovered spot does not already say:
  a team's saved gear where the screen does not name the team, the current
  state inside a card that shows the saved one, an average's scope, a Defence
  face. The host's own hints (`info`) and the words of a row plate the face
  sits in join the same stack.
- **A window too short for both shows them side by side** (`PlatePair`): a
  hover cannot be scrolled, so a stack taller than the window lost the card's
  foot. The Battle page's what-if list says short names, one line a unit.
- **One stack, never two plates.** A face inside a row with its own plate
  takes the row's words onto its stack and the row's plate stays shut
  (`PlateHostContext`). A face inside a hover plate opens nothing
  (`noCard: inPlate`, automatic).
- Averages list every set worn, stat sets included.

## The rules a source follows

| Rule | Decision |
|---|---|
| Battle first | A face tied to one real battle (running or recorded, either side) shows that battle's data. Her copy, an average and a place's card are fallbacks only where the log holds nothing on her. |
| A recorded battle | Pieces → full; sets only → empty slots with the sets; stats only → stats; nothing → `noNumbers`. |
| Running battle | The board shows each champion as the fight began; the turn rail shows her live (the battle's current stats), both sides. In PvP an opponent's face shows her average (`FightView.numbers`); a day after the battle, the battle's own data. |
| A mate's champion | In a co-op battle (the Abyss Devourer) the mates' champions stand on our side. One is ours only where the account holds the copy the battle names (`inventory_hero_id`), as the same champion; any other shows the battle's own build of her, never our copy's gear (`foughtByMate`). |
| Pre-played board | Stats and gear at the pre-played state where the play-ahead has them; otherwise identity, never the start's or the account's numbers. |
| Known team | Wherever a face belongs to a team we know (a step, a subject, a queue entry, a plan, a pick list), Saved \| Now from that team. No team in play: her current state. |
| The gear she fights in | A routine face (a leg's tile, the day's log) shows the gear the step fights in: the team's saved gear (Saved \| Now) where the step equips it, her current state where it keeps what she wears. A key leg's team is the first of ours that fields exactly its champions, as its run equips it. A line of the day's log keeps the team whose gear it put on (`LegLine.gearTeamId`: a Cursed City stage's own team, a forest difficulty's): its faces hover that team's saved gear, as the team has it now. |
| Saved = Now | A Saved \| Now card whose saved gear is exactly what she wears now (every slot) is her current state: one column, no saved plate. |
| Battle still to come | Our champion in a plan: Saved \| Now from the plan's team. |
| Enemy in a plan | The plan's place → the place's card; a Live Arena plan → her Live Arena average; any other arena plan → her arena average; else identity. |
| Same screen, same card | A champion who appears twice on one screen opens the same card in both places. |
| Live Arena | Live Arena faces read Live Arena battles only. |
| Scope | An average reads the narrowest group the face sits in: a team's battles (matched by id, else by a side holding all its champions), never one opponent's (`ArenaScout.scope`: her type's average stands in), a duo's battles, one build of hers (`scope.build`). |
| A group | A face in a group of champions (Strongest champions, Two and up) reads the group's battles; its plate names the others, and each stat that differs says her usual value (the same scope without the group). |
| Window | A page with its own Period picker (Arena stats) uses that period for every hover on it; everywhere else Settings › Arena › Learn from (Old battles count less). |
| Our Defence | The defence log keeps type ids only, so her current state with a plate saying the numbers are today's. Attackers: the average. |
| A saved battle | An archived fight that kept no numbers on her reads `noNumbers` with its arena, told by its stage id (`placeOfStageId`). |
| Opponent on a list | In arena, the average for her kind over the window. A battle's enemy builds join every average a day after it (`restedLog`). |
| Full card view on Teams | The portrait inside a card that shows the saved state hovers the current state. |
| Catalogue | Adding an opponent: Live Arena average for a Live Arena team, else all arena; adding our own: Known team. |
| No card | Place line-up row (`inCard`), battle stats rows (`hostPlate`), Devoured and the Farm page's The run card's list (`silent`; its food names itself, `hostPlate`), faces inside a plate (`inPlate`), seats (`seat`). Move list rows keep their row plate. |

## How it stays this way

- `ChampFace.source` and `FaceStrip.sourceOf` are required by the type.
- `npm run check:ui` fails on a portrait primitive (`ChampAvatar`,
  `ArtAvatar`, `Face`, `GameIcon kind="hero"`) outside a
  `<ChampFace>`, except inside a primitive's own definition. There is no
  excuse comment.
- Every face carries `data-face` (its source), every opened card
  `data-face-card` (`kind:level`). The e2e specs read those.

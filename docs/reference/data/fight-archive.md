# The fight archive — every fight, kept and searchable

Understanding a skill interaction takes a **dozen real examples**, not one. A
passive that only fires on a boss, a cap that binds at a particular HP, a
mastery whose condition static data states but never explains — none of these
are settled by watching a single fight, and the in-memory recorder threw a
session's evidence away the moment the app closed.

So every finished fight is written to disk as it ends. The archive is where a
question like *"show me the fights where Coldheart hit a boss"* gets answered,
by a maintainer or by a coding agent reading the files directly.

## Where it lives

```
<backup folder>\fight-archive\           (Settings → Backup & sync names the folder)
  index.json                              the table of contents — every fight's digest
  <key>.json.zst                          one fight's FULL capture (replayable), zstd-packed
  <key>.digest.json                       that fight's index row: the RECOVERY copy
```

`index.json` is replaced atomically — written to a temp file beside it
(`index.json.<pid>.<n>.tmp`), then renamed over it — and is compact JSON. A
crash, a full disk or a sync client reading mid-write therefore never sees
half an index. A temp file older than ten minutes is a crash's leftover and is
deleted on the next load.

A capture is zstd-packed JSON (level 3). Every turn restates both teams, and
those repeats sit megabytes apart — beyond gzip's 32 KB window (10–17x) but
inside zstd's, which packs a capture 40–90x: a 3.7 MB capture becomes 66 KB,
a 206 MB one 2.2 MB. Packing and unpacking each take a few milliseconds where
parsing the JSON takes tens (77 ms to unpack the 206 MB one, 2.6 s to parse
it). Nothing that runs all the time opens a capture — lists, filters and
outcomes read the index — so the app is as fast as with plain files, at a
fiftieth of the size.

Older captures are plain `<key>.json` (older builds wrote them). The app reads
both shapes, and packs the plain ones in the background on every start and every
re-point (`fightarchive::compress_old`), newest first. A close or a crash at
any point loses nothing: the packed copy is unpacked again and compared with
the original JSON, written atomically, and only then is the old file
removed — so a crash leaves the old file (and a stale temp file the next
load sweeps), or both files, which the next pass finishes. A version of the
app from before reads plain captures only: on a folder shared between two
PCs, update both.

`<key>.digest.json` is the same row the index holds for that fight, written
beside the capture so the index can be rebuilt from the disk: on the first
load of an archive in a session, every capture whose row is missing from
the index but whose `<key>.digest.json` exists is re-indexed from that digest
(through the same migration steps as an index row) and the index is written
once. A capture with no digest beside it is not listed — nothing in it says
who fought without opening it.

`<key>` is `<startedMs padded to 13>-stage<stageId>`, so the directory sorts
chronologically without opening anything.

The **backup folder** is `profile.dir`, and an empty setting resolves to
`%APPDATA%\ruestmeister` — the app's own data folder, which is where the archive
lived before it moved in with everything else. Fights
therefore travel with presets and builds rather than on a channel of their own,
and changing the folder offers to move them along with the rest.

Switching **Keep them** off in Settings re-points the archive at a temp folder
(`%TEMP%\ruestmeister-fights-temp`) that is deleted when the app closes and again
when it next starts — a crash never gets to run the first sweep. Recording
never stops, so the Battle page can still replay the session's own fights;
they simply leave nothing behind. Re-pointing takes effect IMMEDIATELY, not at
the next start: `FightArchive` is a `Mutex`, and every reader takes the
current value at the moment it acts. A re-point also drops the held index
(next section), so the new folder is read from disk.

## One held index

The app parses `index.json` once and holds it, one copy per folder, behind a
single lock that every list, every archived fight and every prune goes
through (`fightarchive::CACHE`). That lock is what keeps a fight archived
while the list is open from losing its row: without it, whichever of the two
wrote second wrote back the copy it read before the other's change. A list is
answered from the held copy and opens no file; one `metadata()` per access
compares the file's length and write time with what the app last read or
wrote, and only a difference (another PC writing through a synced folder, a
hand edit) reads it again.

## Memory vs disk

Two caps, deliberately different:

| | holds | why |
|---|---|---|
| **Memory** (`fightarchive::MEMORY_FIGHTS` = 10) | the recent fights | the Battle page's scrubber polls at 400 ms and must never touch disk |
| **Disk** (`recorder.max_fights` and `recorder.max_arena_fights`, default **1 000** each, and `recorder.max_archive_mb`, default **10 240**) | the archive | the long tail — the evidence |

The disk side has **three** caps and whichever binds first drops the oldest
fights. The two counts are separate pools: arena battles (SSOT
`areas.pvpAreas` — Classic, Tag Team, Live Arena, Siege, told by stage id)
count only against `max_arena_fights`, everything else against `max_fights`;
the byte budget covers both. A count alone does not bound size — a long fight is megabytes and a
short one kilobytes — so 1 000 of them is an unknown number of gigabytes.
`max_archive_mb = 0` means count-only.

A fight older than the memory window is opened from the Battle page's subject
dialog (**Past battle** → **View**), which loads its file back into the
recorder; a fight still in the recorder's memory is answered from there
without touching the disk. Every past-battle list holds the whole archive:
`fight_archive_list` answers a page (`offset` / `limit`, newest first), the
lists read it a page at a time into one shared copy (`useFightSources`), and
draw only the rows on screen.

### When retention is enforced

At exactly two moments: **when a fight is archived**, and **when the archive
list is opened**. Those are the only times the result is observable. Writing
a fight enforces everything — the count cap, the byte cap and the farm-run
thinning; opening the list only applies the count cap, and only when it
binds (the cap was lowered since the last write), because a read cannot grow
the archive.

The byte cap sums each row's `bytes` — the packed capture's and the digest's
length, counted from the bytes as they are written — so it states no file. A
row from before `bytes` existed is measured once by the loader and written
back; after packing old captures, `compress_old` measures every row again.

It is deliberately NOT enforced while the Settings number is edited — that
field autosaves per keystroke, so typing "500" passes through `5` and `50` on
the way, and pruning there would delete an archive nobody meant to shrink.
This is the same rule the in-memory cap already followed.

## What a digest carries

The digest exists so that scanning a hundred fights never opens a hundred
captures. `index.json` is simply every digest concatenated, so **listing and
filtering read one file**.

| field | what it answers |
|---|---|
| `allies` / `enemies` | who fought |
| `enemyTypeIds` | the join into the hero corpus (affinity, boss flag, max-HP cap) |
| `hasBoss` | resolved from the corpus `BossData`, not from a stage slot flag (which reads false even for the dungeon dragon) |
| `stageId`, `engineVersion` | where, and under which rulebook — so a surprising interaction can be told apart from a patch that changed it |
| `skillsCast` | **the** filter: every skill type id cast by anyone, all turns |
| `effectsSeen` | every status-effect **kind** ("Stun") that was on the board at any point — the name a user types, not the icon sprite ("StatusStun"); a capture whose kind never resolved falls back to the sprite |
| `victory` | won = **every enemy dead**, the same question `runner::infer_outcome` asks (`hp <= 0` OR the engine's `IsDead` flag). Not "an ally survived", which calls a timed-out fight a win. `null` when there are no turns — or no enemies — to judge by, never a guessed loss |
| `turns` | how much capture there is |
| `bytes` | what the fight's two files take on disk — what the byte cap sums |

`stageId`, `engineVersion` and the rosters are read from the first turn that
actually **carried** them, not simply the first turn: the setup read is
best-effort per snapshot, and one transient miss on the opener would otherwise
file the whole fight under stage 0 with no champions — invisible to the very
filters the archive exists for.

## Filtering

`FightFilter` fields **AND** together and every one is optional, so the plain
list and a targeted search are one code path (`fightarchive::FightFilter`):

- `champion` — substring over names on either side, case-insensitive
- `skillId` — fights where that skill was cast
- `stageId` — fights on that stage
- `hasBoss` — tri-state; "either" is a real answer, not the absence of one
- `effect` — fights where that status-effect kind appeared

## Reading the archive outside the app

The files are self-contained JSON (a capture carries its own units, stats and
effects — that is what makes an imported fight replayable on another PC). The
index and the digests are plain JSON; a capture is zstd-packed. To collect evidence for
an interaction:

1. Read `index.json`.
2. Filter the digests for the skill, champion or effect in question.
3. Open only the matching captures — `<key>.json.zst`, or `<key>.json` for
   one the background pass has not reached yet.

Unpacking a capture, by tool:

| tool | how |
|---|---|
| Python 3.14+ | `from compression import zstd; json.loads(zstd.decompress(open(p, 'rb').read()))` |
| Python before 3.14 | `pip install zstandard`, then `zstandard.ZstdDecompressor().stream_reader(open(p, 'rb'))` |
| Node 22.15+ | `JSON.parse(zlib.zstdDecompressSync(fs.readFileSync(p)))` |
| shell, with the `zstd` tool (`brew` / `apt install zstd`) | `zstd -dc <key>.json.zst \| jq '.turns \| length'` |

Git Bash and PowerShell on Windows have no zstd of their own: use Python.

Never unpack one in place inside the archive: a plain `<key>.json` beside the
packed one is taken for an old capture and repacked over it. Unpack to another
folder, or to stdout.

A capture is exactly the `Fight` the recorder held: `turns[]`, each with a
`snapshot` (both teams, full stat blocks, effects) and the `actions` executed
since the previous turn (the engine's own `_record.Commands` — exact casts,
including A1s).

## Failure is never a fight's problem

An unwritable archive logs and is forgotten, exactly like the icon index. A
corrupt `index.json` costs nothing that matters: the first load re-indexes
every fight from its digest file, and the next write rebuilds the file. **Cloning** the finished fight and serializing it both happen off the
polling loop (`spawn_blocking`), which must be back at the engine within 400 ms.

The recorder addresses its fight by **start time**, never by position in the
store: importing a replay or opening an archived fight pushes onto the same
vector, so the last entry mid-battle can belong to somebody else. Archiving a
fight also never prunes the fight it just wrote, however old that fight's
timestamp is — reporting success for a capture deleted microseconds later is
the one outcome worth designing out.

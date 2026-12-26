# Sync performance — where the time goes, and what did NOT help

All measured in-app, never reasoned. Three optimisations in here were built,
timed, and bought nothing; they are recorded so nobody pays for them twice.

## The shape of a sync

Measured (`store sync phases` log line) on a large live account,
quiet re-sync:

**bulk reads 4.1 s · league 5 ms · sweeps 4 µs · capture 14 ms (all
reused) · db write 0.4 s.**

So the stat oracle is no longer the problem (incremental capture),
and a `/call-static-many` batch endpoint would buy nothing for a re-sync —
drop that idea unless the COLD first sync proves slow (headless baseline:
~19 ms a champion).

What remains is `ArtifactReader.All` walking every artifact by reflection on
the game's main thread.

## The conditional vault read is the whole story

`store.rs`'s `vault_same` compares the three artifact counters; when they have
not moved the stored pieces are reused and `/artifacts` is never called. A sync
forced past the expiry gate with unchanged counters: **1.7 s**, against 8.6 s
for the same sync with a changed counter (and ~5 s before). Verified in BOTH
directions — poisoning the stored counter brings the vault read back, so the
skip is conditional, not always-on.

The gear CHANGE probe (`UpdatedArtifacts._version`, verified live over three
upgrades) is what makes that cheap: 27 ms vs 3.2 s, so an unchanged vault is
never read and the poll runs at 3 s.

## Measured and did NOT help — do not re-derive these

- **The `PropertyInfo` cache bought NOTHING.** `/artifacts` timed
  3099/3229/3200 ms with the cache deployed against 3234 ms before it, and
  bulk reads stayed ~4.0 s across the deploy. The ~165k `Type.GetProperty`
  calls were never the bottleneck: the cost is the IL2CPP interop of each
  property ACCESS, which caching `PropertyInfo` does not touch. Harmless, so
  it stays — but do not expect it to pay.
- **`RawFixed` per-type accessor cache: no measurable win**, exactly as the
  above predicted. `/artifacts` timed 3926/4150/4125 ms after it against
  ~4.0 s before. Kept because it is strictly less work; do NOT cite it as an
  optimisation.
- **Batching removes the freeze without making the read faster** — the point
  is main-thread availability, not wall clock. Client timeouts sit at
  `gamelink::BULK_READ_TIMEOUT` (60 s) because a sliced read is long.

## A gear change patches rows, it does not re-read the vault

The game keeps `UpdatedArtifacts` (SSOT `artifacts.updatedField`), a map
keyed by artifact id of every piece the client changed since login. Its
`_version` IS the change probe's `version`, so every change the probe sees
is a write to a key the bridge can list. `/artifact-index` (one hop to
collect, then the fingerprints below in time slices) returns all ids, the
inbox ids and the changed keys; the sync re-reads only the changed, new and
re-claimed rows through `/artifact-rows` and drops the ids that are gone
(`store.rs` `plan_vault_patch`), and falls back to the full read if any row
asked for does not come back. Measured on a vault of thousands
of pieces: an upgrade's sync read 1 row, bulk reads 0.8-1.5 s (the roster),
one frame over 50 ms; the patched vault matched a full read row for row.

The patch runs only while the list is complete (`vault_patchable`). A clear,
a new map or a removal drops `version` or `count` (a relog emptied it, both
read 0), and that, or a reader upgrade, sends the sync to the full read. So
does a patch that would read as many rows as the account holds pieces: a row
costs the same either way, so below that the patch always wins and at it
the full read is the same work. Long id lists go to the bridge in chunks
cut by URL length (`gamelink` `joined_chunks`), because `HttpListener`
refuses a request line over 16 KB. `LastArtifactRevisionId` is NOT a reset
signal: it rose by one per sale while the map kept every entry (live).

The list never forgets a piece within a login, so it is not handed out
whole each time. Every index answer carries a `ticket`; the bridge keeps a
fingerprint of each listed piece as of the latest ticket (level, ascension,
rerolls, lock, each bonus's kind, rolls, value and glyph —
`ArtifactReader.Fingerprint`). The sync passes its last STORED ticket as
`since`, and `updated` then names only the listed pieces that are new to
the list or whose fingerprint moved. Any other ticket (none, older, another
login or game run) gets the whole list: always right, only slower. The
fingerprints are read in time slices like rows. A change to a field the
fingerprint does not cover is missed until the Sync button's full read;
`npm run check:fingerprint` keeps the row and the fingerprint in step.

A sync someone asked for (the Sync button, the app's first sync of an
account) and the first gear change after a relog still take the full read. A relog matters because of phones: the player alternates
devices, the PC client logs in again, and a change made on the phone is in no
list on the PC — the counters may even read 0/0 both before and after. So
`/artifact-index` names the login (`session`: a per-game-run id and the
list's generation — the bridge holds the list it last saw, so a new list
can never reuse its address and pass for the old one) and a patch runs only
within the login that was last read whole. Checked live: a piece upgraded on the phone while the PC
was thrown out showed after the PC's relog (full read, stored = live). The
Sync button is the way to repair anything else the list might miss. Checked live, stored vault against a full
read after each round: upgrades, glyphs, sells, a sale right after a glyph
(falls back: the sold piece leaves the map, `count` drops), market gear,
inbox claims and opened inbox chests (new ids), relogs. With the ticket
(same day): repeated upgrades of one piece and of different pieces,
glyphs, rerolls and ascension each read only the pieces they touched, and
the stored vault matched a full read. Gear cannot be locked in the game.

## Slices are cut by TIME, never by count

A vault row costs ~1 ms of reflection, so the old
fixed batch of 100 rows was a ~100 ms hop: measured with the game window up,
every vault read gave **88 frames over 50 ms, worst 110-230 ms**, for 6-8 s
(~10 fps on the developer PC; worse on a weaker one, and once per upgrade
click). `GameBridgePlugin.WalkInSlices` stops each hop after the pump's frame
budget instead, so every machine pays the same frame time and a slow one
just takes longer: **0-14 frames over 50 ms, worst 27-96 ms**, read 11-14 s.
The spikes left are single rows (a GC pause is the suspect), not the slicing.

Measure with `/pump-stats` — `worstGapMs` and `slowFrames` are the game's own
frame gaps, whatever caused them, so they are the lag a player feels.
`cargo run -p autopilot --example upgrade_burst` produces the load (it
spends silver).

## What that leaves

Making `/artifacts` cheaper means **fewer interop crossings, not faster
lookups**: emit only the fields the app consumes, or find a bulk/native path
off the Artifact objects. Verify any attempt with the same timing before
believing it.

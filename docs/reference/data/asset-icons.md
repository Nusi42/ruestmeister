# Asset icons

## Bundles are REVISION-delivered — match asset PATH *or* bundle-name stem

Raid ships assets per revision: a client downloads only what's new for its
version and the game merges old + new bundles. So the bundle a given asset
lands in is NOT stable. Verified live: champion avatars for Taras
(7490) and Marichka (7500) are assets `HeroAvatars/7490` / `HeroAvatars/7500`
inside a bundle called **`FuseAvatarsLocal`**, while other champions' avatars
sit in `HeroAvatars_1 … _29`. Our icon lookup filtered on the BUNDLE NAME
starting with `HeroAvatars`, so those two champions silently had no icon.

Fix (`GameAssets.Icon`): the kind's SSOT "home"
(`icons.heroBundlePrefix`, `icons.effectBundle`, `icons.markerPath`) is
matched against the **asset path OR the owning bundle's name** (stem before
the `_version` suffix) — every loaded bundle is scanned, and an asset
qualifies when its basename equals the id AND either match holds. Both rules
are needed: avatar paths are stable inside revision-named bundles, while
`StatusEffectIcons` is a stable BUNDLE name whose asset paths never contain
it (the path-only version of this fix silently killed every effect icon).
Keeps the "never serve the wrong art" guarantee while surviving bundle
renaming.

Diagnostics: `/bundles` lists loaded bundles, `/bundle-assets?bundle=&q=`
lists an individual bundle's asset paths. `/assets?q=` only sees sprites
already instantiated in memory, so a miss there does NOT mean the asset is
absent — check the bundles.

## Status-effect icons are named by effect KIND / FAMILY

`StatusEffectIcons` holds 127 assets named after `EffectKindId` values and
family variants (`Shield`, `Shield2`, `BoneShield`, `MagmaShield`, `Freeze`,
…) — no numeric ids. The icon key we use is the effect's
`StatusEffectFamily` from `/effect-names`, falling back to `KindId` when the
family is missing or resolves to a numeric enum hash (the static corpus dump
shows numeric families, so the guard matters). Live verification of the
family path is BACKLOG D1. OPEN probe from the original capture: the
relic-granted shield (effect type 880, kind `Shield`, applied
by relic skill 3000019 of relic id 20) is drawn by the game as **Magma
Shield**, so the icon is chosen from the APPLIER, not the effect kind. The
relic's own name is only a localization key (`l10n:relic/name?id=20#static`;
`DefaultValue` is the placeholder "Relic 20 name"), and its `RelicType` has no
icon field — but it does carry `SuperGroup`/`Group` enums (both 1 here), which
are the most likely source of the `MagmaShield` sprite name. Next probe:
resolve those enum NAMES (managed reflection like `/effect-names` does) and
check whether `RelicGroup` == `MagmaShield`. — real in-game art via injection

_Captured on game 11.67.0 / Unity 6000.3.18f1._

How the app serves **real** champion/skill/effect art without copying any game
files: the injected plugin reaches the Sprites/Textures the running client has
loaded (or the bundles it has open) and re-encodes them to PNG. Fully read-only.

## Where the art lives

The client's art is standard Unity `UnityFS` AssetBundles under
`…/raid-shadow-legends/build/Raid_Data/StreamingAssets/AssetBundles/<Bundle>/<ver>/<n>/WindowsPlayer/<Bundle>_<ver>.unity3d`
(LZ4-compressed, not encrypted). Bundles load on demand and stay resident, so the
plugin can list the loaded set and pull assets from them.

Bundles seen loaded in Village (a subset — more load per screen/battle):
`AdditionalIcons, Icons, LeaderSkillIcons, ResourceIcons, HeroElements,
HeroAvatarsLocal, HeroAvatars_29, BattleHUD, BattleModes, …`

### Naming conventions (the key finding)

- **Champion avatars** are sprites named by **hero type id**, one per champion,
  split across `HeroAvatars*` bundles:
  - `HeroAvatarsLocal` — a small local/default set (asset paths `HeroAvatarsLocal…`, ids like `140, 150, 1000`).
  - `HeroAvatars_<N>` — downloaded sets; asset path is `HeroAvatars/<typeId>` (e.g. `HeroAvatars/10370`).
  - A champion's avatar bundle is loaded once that champion has been shown
    (roster / battle), so avatars for a recorded fight resolve during/after it.
  - Avatar sprite is ~140×182.
- **Element icons**: `HeroElements` → `force, magic, spirit, void` (+ `_big`).
- **Leader-skill stat icons**: `LeaderSkillIcons` → `Attack, Defence, Speed, …`.
- Many UI icons are packed in a `SpriteAtlas` (e.g. `AdditionalIconsAtlas`); the
  individual sprites appear via `Resources.FindObjectsOfTypeAll<Sprite>()` once
  the atlas is loaded, not always as separate bundle assets.
- **Status-effect (buff/debuff) icons** and **skill icons**: their bundles are
  **not** loaded in Village — they come in with the battle UI. Naming still needs
  a live-fight capture (see TODO below).

## Encoding a sprite to PNG

Textures the GPU holds aren't CPU-readable, so the plugin blits into a temporary
`RenderTexture` and `ReadPixels` the sprite's atlas rect back out (handles both
standalone and atlased sprites), then `ImageConversion.EncodeToPNG`. The atlas
`textureRect` is y-flipped (RenderTexture origin is bottom-left) so the crop is
upright. See `gamebridge/src/GameAssets.cs`.

## SHIPPED art is WebP at the game's own resolution

Every art family of the local pack (`scripts/lib/local-pack.mjs`; `art/{champs,relics,blessings,
blessings-small,masteries,elements,gear}`) stores the sprite the game draws, at the
size the game draws it, encoded WebP by `scripts/webp.mjs` (`cwebp -q 10 -m 6`
— SFC's own settings, since 225 champion portraits come from that library and a
set assembled from two sources must not look like two sources).

These used to be PNGs resampled to a 64px ceiling, on the reasoning that no
surface drew an avatar above 34px. Both halves aged badly and the correction is
worth remembering:

- **The ceiling was sized against the call sites of the day.** The champion
  GRID later drew portraits at 72px (`CONTROLS.champGrid.avatar`) from a
  49px-wide source, and nothing failed — art quietly upscaled, on the one
  surface whose whole job is showing the champion being chosen.
- **The format, not the resolution, was the cost.** Measured over
  the full champion set: 49x64 PNG = 7.7 MB, native 140x182 WebP = 2.1 MB.
  Full quality came out **3.6x smaller** than the downscale defending against
  it.

So no sync sends `max=` any more, and a sprite ceiling should not be
reintroduced: it buys nothing and silently caps every future call site.

`sync-champ-icons.mjs` gap-fills from SFC's asset pack, which already stores
native-resolution WebP — so both sources agree without conversion.

## GEAR-PIECE art ships; the game names it, we do not derive it

The picture the game draws for a real artifact (a Stoneskin gauntlet, a
Supersonic amulet) lives in the single `Artifacts` bundle and is now committed
as `art/gear/<setKindId>_<slotId>_<factionId>.webp` — the three ids a
`UiPiece` already carries, so a call site needs no game string at all
(`shippedGearArt` in `src/icons.tsx`). Before this the app drew a set emblem
and a slot glyph side by side, because the runtime path could only resolve art
the client had already mounted — so a fresh client with no game up showed
fallbacks for every piece.

**Accessories are keyed by FACTION, main gear by SET.** A ring/amulet/banner is
drawn from the piece's faction, except for the ~18 sets under
`UI/Accessories/ForAllFractions/` that own accessory art. Main gear ignores
faction entirely and is filed under faction 0, so one image serves every
faction-locked copy.

**Faction 0 is not a faction, and its accessory art is deliberately NOT
shipped.** The game does own `UI/Accessories/Unknown_Ring` and friends, but
filing one as `0_<slot>_0` puts set 0 and faction 0 — the same absent value —
into one key: `shippedGearArt` asks set-then-faction, so `0_7_0` would answer
the SET half for every set-less ring and hide its real faction picture. The
sync skips faction 0, and the lookup skips the set probe for a set-0
piece, so neither half alone can bring the bug back.

**The stem is the set's name, its key, or neither.** Main gear and emblem share
it (`UI/Artifacts/<stem>_<slot word>`, `UI/Sets/<stem>`): the display name
without spaces, else the corpus key. Eight sets follow neither (Crit Damage
draws `Berserker`, Provoke `Taunting`, Regeneration `Healing`), and one faction
is drawn as `Samurai`: SSOT `icons.artifactArt.setStems` / `factionStems`, found
by matching every shipped picture against the sprites on disk. A new set that
draws nothing after `npm run art:sync` wants a line there; the client's own
answer for an owned piece is `/artifact-icon-urls?ids=…`.

**A set that exists only as accessories has no emblem.** It wears its banner
(`UI/Accessories/ForAllFractions/<stem>_Banner`), unless a picture is there
already.

## Bridge endpoints (all read-only)

- `GET /icon?kind=hero|skill|effect&id=<n>` → `{name,w,h,png}` (base64 PNG).
  Searches loaded bundles for an asset whose basename == id (hero → `HeroAvatars*`
  first), else a loaded sprite named for the id.
- `GET /icons?kind=<k>&ids=<a,b,c>` → `{icons:{id:{name,w,h,png}|null}}` — the
  same lookup for MANY ids in ONE main-thread pass. `/icon` walks every loaded
  bundle's asset list per call, so N ids cost N whole-catalogue scans; this
  walks the catalogue once and stops as soon as every id is answered. Ids whose
  bundle isn't loaded come back `null` (a partial answer is the normal case).
- `GET /bundles` → names of every loaded AssetBundle.
- `GET /bundle-assets?bundle=<name>&q=<substr>` → asset paths inside a loaded bundle.
- `GET /icon-from-bundle?bundle=&name=` → encode a specific bundle asset (debug).
- `GET /assets?type=Sprite|Texture2D&q=<substr>` → loaded objects of a type (debug).
- `GET /marker-names` → `{"<markerId>":{"_key","name"}}` — champion-TAG display
  names (see below).

Consumed by `gamelink::GameLink::icon` → the `icon` Tauri command (caches the
data-URI per `kind:id`) → the `GameIcon` React component in the battle board.

### Cost model — why art is served in batches, and warmed at boot

Two things make an icon expensive, and BOTH are per-call rather than per-image:
the bridge scans its whole asset catalogue for each `/icon`, and the backend
paces bridge traffic through one app-wide gate (`ICON_BRIDGE_GAP`, 150 ms) so a
warmup sweep can never flood the client's main thread. A view needing 60
sprites therefore paid 60 catalogue scans and ~9 s of pure gate sleep.

So a surface that knows its icons up front asks for them together:

- **`/icons` + the `icons` Tauri command + `fetchIcons` (TS)** — one catalogue
  walk, one gate acquisition per chunk (`ICON_BATCH_MAX`). Gear art rides this:
  `fetchArtifactIconNames` resolves the id→sprite-name map and then the sprites
  themselves, so a whole grid costs two calls no matter how many pieces it
  shows. Sprite names dedupe hard — the game draws one image per set+slot, so
  hundreds of pieces share a few dozen sprites.
- **Boot warm** (`IconCache::warm_from_disk`) — the persisted index is read into
  memory in one pass for `ICON_WARM_KINDS`, so cached art never touches the
  paced path again. `hero` is excluded on purpose: avatars are ~70 MB of the
  ~86 MB index and have none of this problem (a row shows one avatar, memoised
  once), so warming them would buy nothing for most of the memory. The warm
  works out its key list first and takes the cache locks only to publish, never
  across the reads: it is hundreds of file reads plus a base64 encode apiece,
  and holding `mem` for that would block every icon lookup in the app — on the
  exact path the warm exists to speed up.

The index directory is keyed by a LOSSY filename (`file_for` maps every
non-alphanumeric to `_`), so the keys it holds are recorded in a `keys.tsv`
sidecar. Indexes predating the sidecar are recovered by scanning the directory
and keeping only filenames that reproduce exactly — never guessing, since a
wrong guess would serve one sprite's art under another's name.

### Gear art needs a NAME map, not just the PNGs

Champion avatars are keyed by hero id — something our own data already carries
— so `icon("hero", id)` is a disk hit and renders instantly with no bridge.
Gear is not: a piece is an id, but its art is keyed by SPRITE NAME (one sprite
per set+slot), and only the game knows which name belongs to which piece.

So the id→name map is persisted too, in an `artifact-names.tsv` sidecar
(`<id>\t<name>`, empty name = the game has no art for that piece), read at boot
by `IconCache::load_artifact_names` and appended to whenever the bridge answers.
Without it the artifact PNGs already in the index are unreachable offline — the
art is on disk and nothing can name it — which is why gear rendered blank with
no bridge up while champion avatars appeared at once.

Two consequences worth keeping straight when touching this path:

- `artifact_icon_names` only errors when the cache answered NOTHING. A bridge
  miss with some ids known is a partial success, not a failure.
- An id ABSENT from the reply is unresolved; an id present with a `null` name
  is a real answer ("the game has no art"). `fetchArtifactIconNames` settles
  only the ids actually answered — writing null for the absent ones would
  retire those pieces permanently, blank even after the game came up.

## Champion tag (marker) NAMES — SOLVED

Marker sprites resolve by id (`icons.markerPath`), but the **display names**
are a separate axis and are NOT derivable from the enum:
`SharedModel.Meta.Heroes.HeroMarker` member names are internal — `First` is
shown as **"Build I"**, `Defence` as **"Defense Build"**.

The l10n key is **not guessable**: every shape tried
(`l10n:hero/marker?id=First#label`, `…/marker#First`, `…/marker/first#label`,
`hero/tag/…`, `heroMarker…`) echoed back unresolved from `/localize-debug`.
Nor can it be found by scanning: `StaticData.ClientLocalization` holds 10,659
entries in a 12,143-slot array and the generic walker caps dictionary dumps at
`MaxCollectionItems` (1000), so the key is simply not in reach that way.

What works — the game's own helper, which the tag dialog itself calls:

    Client.ViewModel.Contextes.HeroesInfoDialog.HeroMarkerExtensions
      static string Name(HeroMarker)          ← display text
      static string IconUrl / SmallIconUrl / DefaultIconUrl(HeroMarker)
      static int    Order(HeroMarker)         ← the dialog's row order

`/marker-names` (SSOT `staticData.heroMarker`) enumerates the enum and calls
`Name` per member, picking the method **by shape** (static, one param of the
enum type, returns string) — so a game update that adds a tag needs no code
change. Live values:

| id | enum key | display |
|----|----------|---------|
| 0 | None | None |
| 1 | Favorite | Favorite |
| 100 / 101 / 102 | First / Second / Third | Build I / II / III |
| 200 / 201 / 202 / 203 | Attack / Defence / Support / Speed | Attack / Defense / Support / Speed Build |
| 300 / 301 | ArenaFirst / ArenaSecond | Arena Build I / II |

Note `HeroData.PresetInfoByType` is a **dead end** for this — that is the
arena AI preset table (`HeroesAiPresetInfo`: MaxHeroesCount / SequencesCount),
unrelated to tags despite the 13-entry count coincidence.

Marker sprites are also **not square** (crossed swords are wide, the speed
boot tall) — `GameIcon` renders `kind="marker"` with `objectFit: contain`;
`cover` (right for avatars) crops their ends off.

## Skill icons — SOLVED (Alaz showcase capture)

Two conventions, both wired into the `icon` command:

- **Mastery sprites** are id-named assets (`MasteryIcons` bundle observed
  loaded) — the generic basename==id scan resolves them. The same was long
  claimed of BLESSING sprites (`BlessingsSkills` / `Skills/6000/600110`) and
  it is **WRONG**: no `600xxx` sprite exists in any bundle, which is why every
  blessing icon silently showed initials. Blessings are keyed
  by their enum KEY — see "Blessings have two arts" below.
- **Champion KIT skills** are entries of a per-champion SpriteAtlas
  (`SkillIcons_7490`; 127×127 crops out of a 512×256 DXT5 atlas — the bridge's
  `/icon-by-name` crops and serves them live). **Which sprite a skill wears is
  the game's own statement**, one record per skill at `Skills/<folder>/<id>`
  (field paths in SSOT `icons.bundleCache.skills.records`): Helicath's record
  for 72002 names `UI/SkillIcons/7200_s3`. The sync reads every record into
  `skill-icons.json` (skill id → sprite name, `""` = the game draws none),
  and the `icon` Tauri command and `skillSpriteNames` (TS) both read it.
- **Do not derive the picture from the kit order.** "The Nth visible kit skill
  draws `{hero}_s{N}`" is how most atlases are authored, and it was our rule
  once. Swept over all 5,069 records it drew the wrong picture for
  39 champions: Helicath's hero screen lists 72002 Winds of the Pit as A2 and
  draws it with `7200_s3`, and 72003 Devoted Servants (A3) with `7200_s2`
  (read live off the screen's own skill rows). The kit order IS the A-number
  (`skill-slots.json`), just not the picture. The slot-derived name shapes in
  `icons.skillSprite` survive only as the guess for a skill newer than the
  last sync.
- **A record's path is exact, folder included.** 24 records point outside
  `UI/SkillIcons/` because the game misspells its own folder
  (`UI/SkilIcons/4350_s1`, `UI/SKillIcons/5070_s1`, `UI/3450_s1`), and the
  sprite sits at exactly that path. Sprite names are globally unique across
  every bundle, so pictures ship under the game's own names.

The atlas rides INSIDE the champion's model bundle and a metamorph has one
bundle PER FORM (see "Offline extraction" below), so live the atlas is
resident only while the game is drawing that champion in that form. That is
why the whole family now ships with the app; the live route is the fallback
for a champion newer than the last sync.

## Blessings have TWO arts, and the difference is framing

Same bundle (`BlessingIcon*`), same enum key, two sprites:

- `UI/BlessingIcons/<key>` — the **pure emblem**, bare. What the blessing
  screen and any picker that names a blessing in the abstract should show.
- `UI/SmallBlessingIcons/<key>` — the **portrait badge**, with the game's own
  frame/backing, drawn to read at ~16 px. What belongs on a champion.

They are NOT the same image at two sizes, so CSS cannot substitute for one.
Shipping only the emblem and shrinking it is exactly what made our portrait
badges look unlike the game's. `npm run art:sync` takes both (`art/blessings/` and `art/blessings-small/`); `BlessingIcon`
takes a `badge` prop and the champion-facing surfaces set it. There is also a
`UI/BlessingMainAtlas`, unused.

## Affinity (element) icons — `HeroElements`

One sprite per element, named LOWERCASE (`force`, `magic`, `spirit`, `void`),
each with a `_big` companion. The bundle is **resident in Village**, so unlike
the grant icons it needs no particular screen open to resolve.

The corpus spells affinities capitalised (`Magic`…, `statOracle.elements`), so
callers lowercase before lookup. SSOT: `icons.elementIconBundle` /
`elementIconBigSuffix`; taken by `npm run art:sync` into
`art/elements/`. Until those files exist the UI falls back to the
coloured dot it drew before (`AFFINITY_COLORS`), which was always our own
invention rather than anything the game shows.

## Champion portraits ship as assets

`dump-heroes.mjs --icons` writes `art/champs/<baseId>.png` and those
files are COMMITTED, like gear-set, relic and blessing art. The runtime
`/icon` route can only serve art the client has already loaded, and avatar
bundles load per champion as the game draws them — so a champion the account
does not own and the player never scrolled past (the 9xx campaign-boss
twins, for one) was never fetchable and showed initials forever. That was never a
mapping bug; the art had simply never been asked for at a moment the game
could answer. A committed file needs no client at all. The live lookup stays
as the fallback for anything not yet synced.

**A champion's sprite is NAMED in static data, and it is not always her id**
(found chasing Bystophus, 980 — the one champion neither source
had). The roster row's `HeroAvatarContext._avatarUrl` read `HeroAvatars/21110`,
a campaign-boss id with no arithmetic relation to 980; the static source is
`HeroType.DefaultForm.VisualInfosBySkinId[skin]` → `HeroVisualInfo {
AvatarName, ModelName, ShowcaseSceneName }` (SSOT `heroType._visualComment`).
`/static-list` cannot decode that dictionary (entries come back null), so
`dump-heroes.mjs` reads entry #0 per champion through `/appmodel-inspect` by
LIST INDEX (`StaticData.HeroData.HeroTypes.#<i>.DefaultForm.VisualInfosBySkinId._entries.#0.value`
— dotted path, `#n` indexes; on the dictionary itself `#0` would mean KEY 0,
which is the skin id for only a few champions) and records it as the corpus
`avatar` where it differs from the id. The export cuts the portrait from that asset (the file is
still `980.webp` — the app keys by hero id) and the `icon` command's hero
fallback asks for it before any id arithmetic. Two ids in the 26xxx range that
LOOKED like 26000 + champion id (26930 = "Tainted Protector", 26980 = Phrygius)
were not; always read the name, never derive it.

## Offline extraction — art straight from the bundle FILES

The launcher keeps the client's whole downloaded bundle set on disk, one
directory per bundle and version:

    %LOCALAPPDATA%\PlariumPlay\StandAloneApps\raid-shadow-legends\resources\<Bundle>_<version>\<hash>\__data

`__data` is a plain LZ4 UnityFS (4,472 directories / 12 GB on the dev machine,
1,155 champion model bundles among them — champions the account has never
seen included), and the build's base set sits under
`build\Raid_Data\StreamingAssets\AssetBundles\<Bundle>\<ver>\<n>\WindowsPlayer\`.
The bridge cannot MOUNT these (Il2Cpp interop, BACKLOG D0b) — but nothing says
the game has to read them. `scripts/sync-bundle-icons.mjs` opens the files
itself through `scripts/extract-bundle-icons.py` (UnityPy — `pip install
UnityPy`, Python 3.14 verified; it owns the container, per-version object
layouts, DXT5 decode and atlas crop, none of which is worth maintaining
ourselves) and encodes at the shared settings (`webp.mjs`):

    npm run art:sync                       # all families, incremental
    npm run art:sync -- --family skills    # one family
    npm run art:sync -- --force            # re-encode all

| family | read from | keyed by | ships as |
|---|---|---|---|
| skills | every bundle holding a skill record (`Skills/…`); the sprites extracted are exactly the ones the records name | the game's sprite name `7490_s1`, `200000_immunity` | `art/skills/<name>.webp` + `skill-icons.json` |
| champs | every `HeroAvatars*` bundle (36 downloaded sets + `HeroAvatarsLocal` in the base set) | corpus `avatar` (usually the hero id; `21110` for Bystophus) → written as the HERO ID | `art/champs/<heroId>.webp` |
| effects | `StatusEffectIcons` | effect family | `art/effects/<family>.webp` |
| markers | `Icons`, `UI/Icons/Markers/Default/` | marker id | `art/markers/<id>.webp` |
| resources | `ResourceIcons`, `UI/ResourceIcons/` | sprite name | `art/resources/<name>.webp` |
| shards | the base-set `Shards` bundle, `UI/Shards/` | sprite name `shard_<ShardTypeId number>` | `art/shards/<name>.webp` |
| items | every bundle, `UI/Icons/Bmi/` | black-market item id name (`HeroSummonToken` = Prism Crystals) | `art/items/<name>.webp` |
| gear | `Artifacts`, `ArtifactsLocal` (starter sets) | set or faction, and slot | `art/gear/<set>_<slot>_<faction>.webp` |
| sets | the base-set `ArtifactSets`, `UI/Sets/`; else the banner | set stem | `art/sets/<set>.webp` |
| relics, gemstones | `RelicIcons_<n>`, `RelicStones` | type id | `art/relics/<id>.webp`, `gemstones/<id>.webp` |
| masteries | `MasteryIcons` | mastery id | `art/masteries/<id>.webp` |
| blessings, blessings-small | `BlessingIcon` | blessing enum key → written as its id | `art/blessings/<id>.webp`, `blessings-small/<id>.webp` |
| elements | the base-set `HeroElements` | element, lower-case, and `_big` | `art/elements/<name>.webp` |

The launcher downloads some bundles only when the game first shows them, so a
run names the pictures it could not have.

Which files a family reads is SSOT (`icons.bundleCache`): shared bundles by
STEM, highest version across both roots; the per-champion bundles by a
directory-name pattern, since they share no stem. The Python side is handed
every name and pattern as a value and spells none of them. The install path
lives in `scripts/game-install.mjs` (`RUESTMEISTER_GAME_ROOT` overrides), which
`dump-heroes.mjs` shares.

What the files taught that the running client never could:

- **A champion's skill atlas rides INSIDE her model bundle** (SpriteAtlas
  `SkillIcons_7490`, 512×256 DXT5, 127×127 entries) — not in any icon bundle.
  Live, it is resident only while the game draws HER.
- **A metamorph has one bundle PER FORM, each with its own atlas**:
  `SkillIcons_8630_f1` in `…Metamorph_1_id8630`, `SkillIcons_8630_f2` in
  `…metamorph2_id8630`; sprites `8630_f1_s1…` / `8630_f2_s1…`. The form-2
  bundle loads mid-transformation and about never otherwise — which is why
  second-form icons were "barely ever" seen. Plain champions carry no form
  segment (`7490_s1…s5`).
- The extraction is pixel-identical to the bridge's `/icon-by-name` crop
  (7490_s1 compared both ways).
- The `resources` cache is PER MACHINE — it holds what that client has
  downloaded. Run the sync on a client that has browsed the champion index; a
  champion missing from the cache still resolves live, exactly as before.

`GameIcon` asks `shippedIcon(kind, id)` FIRST (`src/icons.tsx`): a shipped
sprite costs no bridge call, no memo slot, no retry, and is final for the
session. The live route (`icon` command → `/icon`, `/icon-by-name`) is the
fallback for whatever a game update added after the last sync; art the game
REDRAWS under an existing name reaches the app on the next ordinary sync, not
live — by design, since asking the game about thousands of shipped sprites
"in case" would put back the per-icon main-thread cost that made icons flaky.

**Newer bundles win, and a redraw is never missed.** The launcher files a
bundle as `<Name>_<version>/<content hash>/__data`; an update leaves the old
version folder behind, emptied (Helicath: `…id7200_11.67.0` empty beside
`…id7200_11.75.0`). The sync reads the highest version and its newest content
folder, and `art/bundle-sources.json` records which bundle each shipped
picture was decoded from. A picture is decoded again whenever its bundle is a
different one, so no `--force` is needed after an update. The skills folder is
also pruned to exactly what the records name, so a picture no skill wears any
more cannot answer a lookup.

Measured: skills 3,750 sprites / 7.8 MB (2.0 KB each, the same as
a portrait — alpha is not a cost) for 1,057 hero ids, both forms of every
metamorph in the cache; effects 126 / 226 KB; markers 11 / 36 KB; resources
26 / 136 KB. 146 corpus champions had no atlas on this machine — their
directories exist but carry an NPC twin's atlas (`0114_elf_combined_10` holds
`21314_s*`, not Vergis's `10_s*`), i.e. the client never downloaded the
champion's own bundle; they resolve live exactly as before. A full skills run
reads all 1,295 bundle files (~12 GB) in about 11 minutes; a rerun skips every
sprite already shipped before decoding it (79 s).

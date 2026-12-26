# Champion models in 3D

The Index and a champion's skills window open a champion as a whole 3D model
in the scene the game shows them in. Nothing of it is shipped: the app reads
the installed client's own files at the moment a player looks. The game does
not have to run, and the bridge is not used (the running client marks nearly
all meshes as unreadable).

Reading the files, drawing a pack and exporting a pose are plaCast's, a
submodule with its own repository (MIT): `plaCast/crates/gameart` and
`plaCast/viewer`, explained in `plaCast/docs/models.md`, every game word they
go by in `plaCast/crates/gameart/showcase.json`. A change there is made and
checked in plaCast, then the submodule moves on. plaCast must never commit a
champion's name: `npm run game:refresh` writes every name of the hero corpus
to plaCast's commit guard (`scripts/write-placast-names.mjs`), so a game update
brings new names along. What follows is Rüstmeister's own part.

How the viewer draws is tested in plaCast (`npm run test:view` there, on its
made-up packs in `plaCast/tests/packs.ts`); `tests/playwright/champion-model.spec.ts`
here tests only what Rüstmeister adds around it, on the same packs.

## The way of one champion

1. **Which model.** plaCast reads it off the game data the client keeps on
   this PC (`gameart::looks`): per hero type, the model name of each form and
   the scene of the few champions who have their own. So a champion the game
   adds has their model at once; Rüstmeister carries no list. `model3d.rs` holds
   the answer and reads again for a champion it lacks. Everyone else stands
   in the scene of their faction: `showcase.sceneByFaction` in `shared/game-surface.json`.
2. **The read.** `src-tauri/src/model3d.rs` keeps plaCast's list of the
   game's files and hands the page the pack of a form or a scene. A champion
   that is not found is looked for once more in a fresh list.
3. **The window.** `src/model3d/modelDialog.tsx` is the window around
   plaCast's `Stage` and the panel beside the Index's list (one viewer, two
   frames). `picture.ts` draws one still picture for the agent tool
   `champions.model`. The random button plays one of the moves of a fight
   after every round of standing, blended over a quarter of a second, in
   front of another faction's scene (`mix.ts`).

## What differs between PCs

The client downloads most champions the first time a player sees them, so one
PC has files another lacks. A missing file is `MODEL_NOT_HERE`, and the window
keeps the portrait. A missing scene only leaves the background out. Never
guess a replacement model.

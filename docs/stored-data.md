# Stored data and its old shapes

- **Legacy is resolved where data is READ, never where it is used** (the app
  shipped). Every stored document — the SQLite families
  in `store.rs`, `AppConfig`, per-champion settings, backups, portable team
  files — may sit on a user's disk in every shape it ever had. Each document
  has ONE loader, and that loader is the only code that ever sees an old
  shape: it takes the raw value, runs the migration steps in order (each
  named by what changed and dated, kept for good, tested against a checked-in
  fixture of the old shape), hands out the LIVE shape, and writes the live
  shape back so the next read has nothing to do. Past the loader the app
  knows exactly one shape: no `#[serde(alias)]` on a live struct, no retired
  field tolerated in a decode helper, no "legacy" branch in the solver, the
  runner or a component. The wire spelling IS the live identifier — a rename
  renames the stored key on read; nothing keeps an old key alive. A change
  to a stored shape lands in the SAME commit as its migration step. When two
  stored copies of one fact merge into one, the commit says which copy wins.
  Fields the model never knew still fall away on save; a field it USED to
  know migrates.

## The app's old name

The app was called rslpLAy, so its data lay in other folders. `takeover.rs`
brings it along: the first start asks (`takeOver.tsx`), a copy is made beside
the new folders, the next start renames it into place before anything opens a
file, and only a start that worked on it removes the old app. It deletes
nothing it did not copy, move or know how to rebuild.

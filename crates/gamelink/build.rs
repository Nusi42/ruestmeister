//! Strips annotation keys out of the game-surface SSOT before it is embedded.
//!
//! See `shared/embedded-manifests.json` for the full list of manifests that get
//! compiled into a shipped artifact, and `docs/ssot.md` for the convention:
//! `_foo` is an annotation and never ships, `__foo` is data and always does.
//! Reimplemented here rather than shelled out to `scripts/strip-json-comments.mjs`,
//! because a `cargo build` must not depend on node.

include!("../../shared/strip_annotations.rs");

fn main() {
    println!("cargo:rerun-if-changed=../../shared/strip_annotations.rs");
    strip_manifest("../../shared/game-surface.json", "game-surface.json");
    // The stage corpus — what a place (`place.rs`) resolves against.
    strip_manifest("../../docs/reference/data/stages.json", "stages.json");
}

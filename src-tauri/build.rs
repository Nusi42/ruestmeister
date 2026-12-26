//! Tauri's own build step, plus the manifest strip.
//!
//! The three reference corpora below are compiled into the exe. They are
//! embedded stripped, same rule as everywhere else (`docs/ssot.md`): `_foo` is an
//! annotation and never ships, `__foo` is data and always does. The full list of
//! embedded manifests lives in `shared/embedded-manifests.json`, and
//! `npm run check:manifests` holds this file to it.

include!("../shared/strip_annotations.rs");

fn main() {
    println!("cargo:rerun-if-changed=../shared/strip_annotations.rs");
    strip_manifest("../docs/reference/data/skill-formulas.json", "skill-formulas.json");
    strip_manifest("../docs/reference/data/hero-affinities.json", "hero-affinities.json");
    strip_manifest("../docs/reference/data/skill-slots.json", "skill-slots.json");
    strip_manifest("../docs/reference/data/skill-icons.json", "skill-icons.json");
    strip_manifest("../docs/reference/data/stage-tuning.json", "stage-tuning.json");
    strip_manifest("../docs/reference/data/artifact-sets.json", "artifact-sets.json");
    strip_manifest("../docs/reference/data/mastery-tree.json", "mastery-tree.json");
    strip_manifest("../docs/reference/data/blessings.json", "blessings.json");
    strip_manifest("../docs/reference/data/relics.json", "relics.json");
    strip_manifest("../docs/reference/data/artifact-stat-ranges.json", "artifact-stat-ranges.json");
    strip_manifest("../docs/reference/data/hero-stat-scale.json", "hero-stat-scale.json");
    strip_manifest("../docs/reference/data/picture-files.json", "picture-files.json");
    strip_manifest("../docs/reference/data/resource-icons.json", "resource-icons.json");

    tauri_build::build()
}

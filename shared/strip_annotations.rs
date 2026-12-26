// Build-script helper, `include!`d by every `build.rs` that embeds a manifest
// (`crates/gamelink`, `src-tauri`). Textually included rather than made a
// module, so the build scripts cannot drift apart — which is also why the
// comments here are `//` and not `//!`: an inner doc comment is only legal at
// the top of a file.
//
// The convention (also in `docs/ssot.md`, also implemented by
// `scripts/strip-json-comments.mjs` for TS and C#):
//
//   `_foo`   annotation — stripped before embedding, debug and release alike.
//   `__foo`  DATA — survives. `artifact-sets.json` carries `__type` on 42 set
//            skill bonuses; a blanket underscore rule would delete them.

/// Reads `src` (relative to the crate's manifest dir), drops its annotation
/// keys, and writes the result to `OUT_DIR/<name>` for `include_str!`.
///
/// Declares `rerun-if-changed` on the source, so editing a manifest rebuilds
/// what embeds it — in `cargo build`, `npm run tauri dev`, everywhere.
fn strip_manifest(src: &str, name: &str) {
    let src = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(src);
    println!("cargo:rerun-if-changed={}", src.display());

    let raw = std::fs::read_to_string(&src)
        .unwrap_or_else(|e| panic!("reading {}: {e}", src.display()));
    let mut value: serde_json::Value = serde_json::from_str(&raw)
        .unwrap_or_else(|e| panic!("{} is not valid JSON: {e}", src.display()));
    strip_annotations(&mut value);

    let out = std::path::PathBuf::from(std::env::var("OUT_DIR").unwrap()).join(name);
    std::fs::write(&out, serde_json::to_string(&value).expect("re-serializing a manifest"))
        .unwrap_or_else(|e| panic!("writing {}: {e}", out.display()));
}

/// Recursively drops keys with exactly one leading underscore.
fn strip_annotations(value: &mut serde_json::Value) {
    match value {
        serde_json::Value::Object(map) => {
            map.retain(|k, _| !(k.starts_with('_') && !k.starts_with("__")));
            for v in map.values_mut() {
                strip_annotations(v);
            }
        }
        serde_json::Value::Array(items) => items.iter_mut().for_each(strip_annotations),
        _ => {}
    }
}

//! Identifying a file the user dropped on the window, before anything tries
//! to interpret it.
//!
//! # Why identification is its own step
//!
//! Drag-and-drop is offered on EVERY screen, so the file that lands is not
//! implied by where it landed: a profile bundle dropped on the Champions page
//! is still a profile bundle. Something therefore has to answer "what is
//! this?" before any reader is chosen — and the answer must not come from the
//! file's extension (which the user can rename) or from sniffing for
//! familiar-looking fields (which guesses, and guesses wrong on a file that
//! merely resembles ours).
//!
//! So every file this app WRITES carries an envelope naming itself:
//!
//! ```json
//! { "kind": "profile-bundle", "format": 1, "app_version": "0.1.0", ... }
//! ```
//!
//! [`identify`] reads only that envelope — never the body — and returns what
//! the file claims to be. The caller then hands it to the one reader for that
//! kind. Adding a droppable file type is a `kind` constant plus an arm in the
//! frontend's dispatch, and no existing reader changes.
//!
//! # What the envelope buys later
//!
//! `format` is per-KIND and independent of the app version: it says which
//! SHAPE the body has, so a future build can read an old file deliberately
//! rather than by luck, and refuse a newer one with a sentence the user can
//! act on instead of a parse error. `app_version` is diagnostic — it dates a
//! file in a bug report without being something the code branches on, since
//! shape is what a reader actually needs to know.
//!
//! Files predating the envelope stay readable: an absent `kind` on something
//! that otherwise parses as a known shape defaults to that kind (see
//! `profile::Bundle::kind`).

use appconfig::{app_messages, UiMsg};
use serde::{Deserialize, Serialize};
use std::path::Path;

/// The most a dropped file is read for before it has been identified.
///
/// The envelope is the first few short fields of the JSON, while the body may
/// be tens of megabytes — reading the whole file only to discover it is not
/// ours would stall the drop on exactly the files we do not want. This is
/// generous enough for any envelope and small enough to be free.
const SNIFF_BYTES: usize = 8 * 1024;

/// A file's own claim about what it is. Every field is optional on the wire:
/// this parses ANY json, including files that are not ours, and says so
/// rather than failing.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Envelope {
    /// The discriminator — `profile::KIND` and so on. Absent on a file this
    /// app did not write, and on ones written before the envelope existed.
    #[serde(default)]
    pub kind: Option<String>,
    /// Which shape the BODY has, for this kind. Per-kind and independent of
    /// the app version.
    #[serde(default)]
    pub format: Option<u32>,
    /// The app version that wrote it — diagnostic only, never branched on.
    #[serde(default)]
    pub app_version: Option<String>,
}

/// What a dropped file turned out to be — the loader's whole answer.
#[derive(Debug, Clone, Serialize)]
pub struct DroppedFile {
    /// Where it came from, so the reader that handles it can open it again.
    pub path: String,
    /// The file's own name, for anything the user is shown.
    pub name: String,
    /// Bytes on disk. The UI uses it to warn before a long read.
    pub size: u64,
    /// What it claims to be, or `None` when nothing recognisable was found —
    /// an image, a text file, a JSON document that is not ours.
    pub kind: Option<String>,
    pub format: Option<u32>,
    pub app_version: Option<String>,
    /// Why it could not be identified — a message KEY plus its values, never
    /// a finished sentence (see `appconfig::UiMsg`). `None` when
    /// [`Self::kind`] is set.
    pub detail: Option<UiMsg>,
}

/// Reads a dropped file's envelope and reports what it is.
///
/// Never fails on an unrecognised file: "this is not something I can open" is
/// an answer the user needs phrased, not an error. The only `Err` is a file
/// that could not be read at all.
#[tauri::command]
pub fn identify(path: String) -> Result<DroppedFile, String> {
    identify_path(Path::new(&path))
}

/// [`identify`]'s body, off the tauri command layer so tests can drive it.
pub fn identify_path(path: &Path) -> Result<DroppedFile, String> {
    let meta = std::fs::metadata(path).map_err(|e| crate::profile::unreadable(path, e))?;
    let mut out = DroppedFile {
        path: path.display().to_string(),
        name: path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
        size: meta.len(),
        kind: None,
        format: None,
        app_version: None,
        detail: None,
    };

    if meta.is_dir() {
        out.detail = Some(UiMsg::new(app_messages::DROP_IS_FOLDER));
        return Ok(out);
    }

    match read_envelope(path) {
        Some(env) if env.kind.is_some() => {
            out.kind = env.kind;
            out.format = env.format;
            out.app_version = env.app_version;
        }
        // Parsed as json but named no kind: someone else's file, or one of
        // ours from before the envelope. Either way this layer does not guess
        // — the caller decides whether any reader wants to try.
        Some(_) => out.detail = Some(UiMsg::new(app_messages::DROP_UNKNOWN_KIND)),
        None => out.detail = Some(UiMsg::new(app_messages::DROP_UNSUPPORTED)),
    }
    Ok(out)
}

/// The envelope at the head of a json file, or `None` when the file is not
/// json at all.
///
/// Reads at most [`SNIFF_BYTES`], then parses that prefix — so a 100 MB file
/// that is not ours costs one small read. A prefix of a large file is not
/// valid json on its own, so the fields are pulled with a streaming-tolerant
/// scan rather than a whole-document parse.
fn read_envelope(path: &Path) -> Option<Envelope> {
    use std::io::Read;

    // Read UP TO the sniff limit, looping: a single `read` may legally return
    // fewer bytes than asked for without being at the end of the file (a
    // OneDrive-backed path and a network share both do it routinely), and
    // treating that short read as "this is the whole document" would refuse an
    // ordinary bundle for having been read in two pieces.
    let f = std::fs::File::open(path).ok()?;
    let mut buf = Vec::with_capacity(SNIFF_BYTES);
    f.take(SNIFF_BYTES as u64).read_to_end(&mut buf).ok()?;
    // A packed file (`zpack`, a bundle or a capture) is sniffed on its unpacked
    // head — the same SNIFF_BYTES of JSON, so everything below holds.
    if crate::zpack::is_packed(&buf) {
        let unpacked = zstd::stream::read::Decoder::new(std::fs::File::open(path).ok()?).ok()?;
        buf.clear();
        unpacked.take(SNIFF_BYTES as u64).read_to_end(&mut buf).ok()?;
    }
    // An account file is a zip: its manifest is the envelope.
    if buf.starts_with(b"PK\x03\x04") {
        return crate::accountfile::envelope(path);
    }
    let n = buf.len();
    // A hard byte cut lands wherever it lands, which on a long file may be
    // in the MIDDLE of a multi-byte character. That is a truncation artefact,
    // not "this file is not text": decoding lossily keeps the prefix — which
    // is all the envelope needs — where a strict decode would refuse an
    // ordinary bundle for having an umlaut near the 8 KiB mark.
    let text = String::from_utf8_lossy(&buf).into_owned();

    // A file small enough to have been read whole parses outright, and its
    // verdict is FINAL either way: this is the whole document, so a parse
    // failure means it is not json, and falling through to the prefix scan
    // below would only re-examine bytes a real parser has already rejected.
    if n < SNIFF_BYTES {
        return serde_json::from_str::<Envelope>(&text).ok();
    }

    // Otherwise it is a prefix of a longer document. It must still LOOK like a
    // json object — a binary file or a csv is rejected here rather than being
    // scanned for strings that happen to match.
    if !text.trim_start().starts_with('{') {
        return None;
    }
    let fields = scan_top_level(&text);
    Some(Envelope {
        kind: fields.get("kind").and_then(|v| as_string(v)),
        format: fields.get("format").and_then(|v| v.parse().ok()),
        app_version: fields.get("app_version").and_then(|v| as_string(v)),
    })
}

/// A scanned value as a string, or `None` when the file spelled it as
/// something else (a number, `null`, an object).
fn as_string(raw: &str) -> Option<String> {
    let inner = raw.strip_prefix('"')?.strip_suffix('"')?;
    Some(inner.to_string())
}

/// The **top-level** `"key": value` pairs of a json object prefix, as raw
/// value text (a string keeps its quotes).
///
/// Depth-aware on purpose, and this is the whole point of the module: a
/// foreign file that happens to contain a nested `"kind"` — inside an array,
/// a sub-object, or a string that merely looks like one — must NOT be read as
/// that file's claim about itself. A bare `find` over the prefix did exactly
/// the "sniffing for familiar-looking fields" this module exists to avoid.
///
/// Not a json parser: the input is a PREFIX of a longer document and so is
/// invalid json by construction, which is why serde cannot do this. It tracks
/// only what is needed to know whether it is standing at the top level —
/// nesting depth, and whether it is inside a string — and stops at the first
/// value it cannot follow. Anything unread reads as absent, which costs an
/// identification, never a wrong one.
fn scan_top_level(text: &str) -> std::collections::HashMap<String, String> {
    let mut out = std::collections::HashMap::new();
    let b = text.as_bytes();
    // Past the opening brace; from here depth 0 IS the top level.
    let Some(mut i) = text.find('{').map(|at| at + 1) else {
        return out;
    };
    let mut depth = 0usize;

    while i < b.len() {
        match b[i] {
            c if c.is_ascii_whitespace() || c == b',' || c == b':' => i += 1,
            b'{' | b'[' => {
                depth += 1;
                i += 1;
            }
            b'}' | b']' => {
                // The object we are scanning has closed: nothing after it is
                // top-level any more.
                if depth == 0 {
                    return out;
                }
                depth -= 1;
                i += 1;
            }
            b'"' => {
                let Some((text_of, next)) = read_string(b, i) else {
                    return out;
                };
                // A string at depth 0 is a KEY only if a colon follows it;
                // otherwise it is some value we have already stepped past.
                if depth > 0 {
                    i = next;
                    continue;
                }
                let after = skip_ws(b, next);
                if after >= b.len() || b[after] != b':' {
                    i = next;
                    continue;
                }
                let value_at = skip_ws(b, after + 1);
                let Some((raw, after_value)) = read_value(b, value_at) else {
                    return out;
                };
                // An empty `raw` is the "value is an object or array" answer:
                // not a field any envelope carries, so it is not recorded and
                // the loop walks into it counting depth as usual.
                if !raw.is_empty() {
                    out.insert(text_of, raw);
                }
                i = after_value;
            }
            // Any other value at depth 0 (a bare number, `true`, `null`)
            // belongs to a key already recorded; step over it.
            _ => i += 1,
        }
    }
    out
}

fn skip_ws(b: &[u8], mut i: usize) -> usize {
    while i < b.len() && b[i].is_ascii_whitespace() {
        i += 1;
    }
    i
}

/// The contents of the json string starting at `i` (which must be its opening
/// quote), plus the index just past its closing quote. `None` when the string
/// is cut off by the prefix boundary.
fn read_string(b: &[u8], i: usize) -> Option<(String, usize)> {
    let mut j = i + 1;
    // Collected as BYTES and decoded once at the end. Pushing `byte as char`
    // instead would map each UTF-8 continuation byte to its own Latin-1
    // character, so a machine named `Büro-PC` would read back as `Büro-PC`.
    let mut raw: Vec<u8> = Vec::new();
    while j < b.len() {
        match b[j] {
            // Escapes are stepped over rather than decoded: the envelope's own
            // fields never carry one, and a value we cannot render exactly is
            // better reported as absent than as a wrong string.
            b'\\' => {
                raw.push(b'\\');
                j += 2;
            }
            b'"' => return Some((String::from_utf8_lossy(&raw).into_owned(), j + 1)),
            c => {
                raw.push(c);
                j += 1;
            }
        }
    }
    None
}

/// The raw text of one json value starting at `i`, plus the index just past
/// it. Only scalars are returned — an object or array value is skipped whole,
/// since no envelope field is one.
fn read_value(b: &[u8], i: usize) -> Option<(String, usize)> {
    if i >= b.len() {
        return None;
    }
    if b[i] == b'"' {
        let (s, next) = read_string(b, i)?;
        return Some((format!("\"{s}\""), next));
    }
    if b[i] == b'{' || b[i] == b'[' {
        // Not a field we read; hand back the position so the outer loop can
        // walk into it and back out counting depth.
        return Some((String::new(), i));
    }
    let mut j = i;
    while j < b.len() && !b[j].is_ascii_whitespace() && b[j] != b',' && b[j] != b'}' && b[j] != b']'
    {
        j += 1;
    }
    // A scalar running to the very end of the prefix was cut mid-value.
    if j >= b.len() {
        return None;
    }
    Some((String::from_utf8_lossy(&b[i..j]).into_owned(), j))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(tag: &str) -> std::path::PathBuf {
        let dir =
            std::env::temp_dir().join(format!("ruestmeister-drop-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    /// The whole point: a file names itself, and the loader repeats the claim
    /// without opening the body.
    #[test]
    fn a_bundle_identifies_itself() {
        let dir = scratch("kind");
        let path = dir.join("profile.json");
        std::fs::write(
            &path,
            r#"{"kind":"profile-bundle","format":1,"app_version":"0.1.0","accounts":{}}"#,
        )
        .unwrap();

        let got = identify_path(&path).unwrap();
        assert_eq!(got.kind.as_deref(), Some(crate::profile::KIND));
        assert_eq!(got.format, Some(1));
        assert_eq!(got.app_version.as_deref(), Some("0.1.0"));
        assert_eq!(got.name, "profile.json");
        assert!(got.detail.is_none());

        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Someone else's json is identified as "not ours" rather than guessed at
    /// — the case that makes dropping anything on the window safe.
    #[test]
    fn a_foreign_file_is_named_as_unreadable_not_guessed() {
        let dir = scratch("foreign");

        let json = dir.join("other.json");
        std::fs::write(&json, r#"{"hello":"world"}"#).unwrap();
        let got = identify_path(&json).unwrap();
        assert!(got.kind.is_none());
        assert!(got.detail.is_some(), "and it says why");

        let binary = dir.join("thing.png");
        std::fs::write(&binary, [0x89u8, 0x50, 0x4e, 0x47, 0x0d, 0x0a]).unwrap();
        assert!(identify_path(&binary).unwrap().kind.is_none());

        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A bundle bigger than one sniff still identifies, and still without
    /// reading the body — the envelope is at the head for exactly this.
    #[test]
    fn a_large_bundle_identifies_from_its_head_alone() {
        let dir = scratch("large");
        let path = dir.join("big.json");
        let filler = "x".repeat(SNIFF_BYTES * 4);
        std::fs::write(
            &path,
            format!(
                r#"{{"kind":"profile-bundle","format":1,"app_version":"9.9.9","blob":"{filler}"}}"#
            ),
        )
        .unwrap();

        let got = identify_path(&path).unwrap();
        assert_eq!(got.kind.as_deref(), Some(crate::profile::KIND));
        assert_eq!(got.format, Some(1));
        assert_eq!(got.app_version.as_deref(), Some("9.9.9"));
        assert!(got.size > SNIFF_BYTES as u64, "the body was never read");

        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A packed bundle (every backup since packing began) identifies the same
    /// way, from its unpacked head.
    #[test]
    fn a_packed_bundle_identifies_from_its_head() {
        let dir = scratch("packed");
        let path = dir.join("big.json.zst");
        let filler = "x".repeat(SNIFF_BYTES * 4);
        let json = format!(
            r#"{{"kind":"profile-bundle","format":1,"app_version":"9.9.9","blob":"{filler}"}}"#
        );
        std::fs::write(&path, crate::zpack::pack(json.as_bytes()).unwrap()).unwrap();

        let got = identify_path(&path).unwrap();
        assert_eq!(got.kind.as_deref(), Some(crate::profile::KIND));
        assert_eq!(got.app_version.as_deref(), Some("9.9.9"));

        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A foreign file big enough to be scanned rather than parsed, carrying a
    /// `"kind"` somewhere down in its body. The claim a file makes is the one
    /// at its TOP level; a nested one is somebody else's field that happens to
    /// share a name, and reading it would be the guessing this module refuses
    /// to do.
    #[test]
    fn a_nested_kind_is_not_the_files_claim() {
        let dir = scratch("nested");
        let path = dir.join("foreign.json");
        let filler = "x".repeat(SNIFF_BYTES * 2);
        std::fs::write(
            &path,
            format!(r#"{{"records":[{{"kind":"profile-bundle","format":1}}],"blob":"{filler}"}}"#),
        )
        .unwrap();

        let got = identify_path(&path).unwrap();
        assert!(got.kind.is_none(), "a nested kind is not a claim");
        assert!(got.format.is_none());
        assert!(got.detail.is_some(), "and it says why");

        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A bundle whose body carries non-ASCII across the sniff boundary. The
    /// cut lands mid-character, which is a truncation artefact and not a
    /// reason to call an ordinary bundle unreadable.
    #[test]
    fn a_multibyte_body_still_identifies() {
        let dir = scratch("utf8");
        let path = dir.join("umlauts.json");
        // "ä" is two bytes, so some repetition of it is guaranteed to be
        // split by a cut at any fixed byte offset.
        let filler = "ä".repeat(SNIFF_BYTES);
        std::fs::write(
            &path,
            format!(r#"{{"kind":"profile-bundle","format":1,"blob":"{filler}"}}"#),
        )
        .unwrap();

        let got = identify_path(&path).unwrap();
        assert_eq!(got.kind.as_deref(), Some(crate::profile::KIND));
        assert_eq!(got.format, Some(1));

        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A folder is a thing users drop by accident; it gets a sentence, not a
    /// stack trace.
    #[test]
    fn a_folder_is_refused_in_words() {
        let dir = scratch("folder");
        let got = identify_path(&dir).unwrap();
        assert!(got.kind.is_none());
        assert_eq!(got.detail.map(|d| d.key), Some(app_messages::DROP_IS_FOLDER.to_string()));
        let _ = std::fs::remove_dir_all(&dir);
    }
}

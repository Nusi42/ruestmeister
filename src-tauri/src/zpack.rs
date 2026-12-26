//! zstd-packed JSON — the one shape every big file we store is kept in (the
//! fight captures, the profile bundles). One level, one magic, one
//! pack-and-verify, so the two stores cannot drift apart.

/// A packed file's extension.
pub(crate) const PACKED_EXT: &str = ".json.zst";
/// The extension of the same file before it was packed (the shape before packing).
pub(crate) const PLAIN_EXT: &str = ".json";

/// zstd's level. 3 is its default: a 200 MB capture
/// packs ~90x and a 60 MB bundle ~15x, each in well under a second; 19 packs
/// about twice as small but costs seconds per big file.
const LEVEL: i32 = 3;

/// What every zstd frame starts with — how a reader tells packed bytes from
/// plain ones without trusting a file's name.
const MAGIC: [u8; 4] = [0x28, 0xB5, 0x2F, 0xFD];

/// Packs `raw` at [`LEVEL`].
pub(crate) fn pack(raw: &[u8]) -> std::io::Result<Vec<u8>> {
    zstd::bulk::compress(raw, LEVEL)
}

/// [`pack`], then unpacked again and compared with `raw` — what a migration
/// that removes the plain original runs, so it never removes the only copy
/// of something the packed one does not hold.
pub(crate) fn pack_verified(raw: &[u8]) -> std::io::Result<Vec<u8>> {
    let packed = pack(raw)?;
    if zstd::bulk::decompress(&packed, raw.len())? != raw {
        return Err(std::io::Error::other("the packed copy does not read back the same"));
    }
    Ok(packed)
}

/// True when `head` starts a zstd frame.
pub(crate) fn is_packed(head: &[u8]) -> bool {
    head.starts_with(&MAGIC)
}

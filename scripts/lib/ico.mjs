// A Windows .ico: a 6-byte head, 16 bytes per picture, then the pictures.
const HEAD = 6;
const ENTRY = 16;

/** The pictures of an .ico: their width (0 is written for 256), the entry as
 *  it stands and the bytes. */
export function icoEntries(ico) {
  return Array.from({ length: ico.readUInt16LE(4) }, (_, i) => {
    const entry = ico.subarray(HEAD + i * ENTRY, HEAD + (i + 1) * ENTRY);
    const [size, at] = [entry.readUInt32LE(8), entry.readUInt32LE(12)];
    return { width: entry[0] || 256, entry, data: ico.subarray(at, at + size) };
  });
}

/** One .ico: the pictures up to `most` px of `small`, the others of `large`. */
export function mergeIco(small, large, most) {
  const kept = [
    ...icoEntries(small).filter((e) => e.width <= most),
    ...icoEntries(large).filter((e) => e.width > most),
  ];
  const head = Buffer.from(large.subarray(0, HEAD));
  head.writeUInt16LE(kept.length, 4);
  let at = HEAD + kept.length * ENTRY;
  const entries = kept.map(({ entry, data }) => {
    const moved = Buffer.from(entry);
    moved.writeUInt32LE(at, 12);
    at += data.length;
    return moved;
  });
  return Buffer.concat([head, ...entries, ...kept.map((e) => e.data)]);
}

/** A PNG's width, off its first chunk. */
export const pngWidth = (png) => png.readUInt32BE(16);

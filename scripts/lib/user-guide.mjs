// How the user guide is put together (scripts/gen-user-guide.mjs): a manual as
// Markdown, and the source with its manuals filled in. Pure, so
// scripts/test/user-guide.test.mjs can hold it.

const WIDTH = 78;

/** A word that would start a new block if a wrapped line began with it: the
 *  About dialog's reader and GitHub both read "- ", "2. " or "|" there as one. */
const OPENS_BLOCK = /^(?:[-*+]|\d+[.)]|#+|\|.*|>.*|-{3,}|={3,})$/;

/**
 * @param {string} text
 * @param {string} first what the first line starts with
 * @param {string} rest what the others start with
 */
export function wrap(text, first, rest) {
  const lines = [];
  let line = first;
  let empty = true;
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (!empty && line.length + 1 + word.length > WIDTH && !OPENS_BLOCK.test(word)) {
      lines.push(line);
      line = rest;
      empty = true;
    }
    line += empty ? word : ` ${word}`;
    empty = false;
  }
  return [...lines, line].join("\n");
}

/**
 * @param {{ label: unknown, groups: { heading?: unknown, lines: unknown[] }[] }[]} tabs
 * @param {(line: any, bold: boolean) => string} say a line's words, its
 *   controls' names in bold or not
 */
export function manualMarkdown(tabs, say) {
  const blocks = [];
  for (const tab of tabs) {
    blocks.push(`### ${say(tab.label, false)}`);
    for (const group of tab.groups) {
      if (group.heading) blocks.push(`#### ${say(group.heading, false)}`);
      blocks.push(group.lines.map((line) => wrap(say(line, true), "- ", "  ")).join("\n"));
    }
  }
  return blocks.join("\n\n");
}

/**
 * @param {string} source
 * @param {Record<string, string>} manuals
 */
export function fillGuide(source, manuals) {
  const placed = new Set();
  const guide = source
    // The source's own note to whoever edits it stays out of the guide.
    .replace(/^<!-- source:[\s\S]*?-->\n+/, "")
    .replace(/^<!-- manual: (\w+) -->$/gm, (_, name) => {
      if (!(name in manuals)) throw new Error(`docs/user-guide.md: no manual "${name}".`);
      if (placed.has(name)) throw new Error(`docs/user-guide.md: manual "${name}" stands twice.`);
      placed.add(name);
      return manuals[name];
    });
  const left = Object.keys(manuals).filter((name) => !placed.has(name));
  if (left.length > 0)
    throw new Error(`docs/user-guide.md: no place for the manual of ${left.join(", ")}.`);
  return guide;
}

/**
 * A guide source's skeleton: its heading levels and manual markers in order,
 * without their words. A translation keeps the English skeleton, so a
 * section added to one is added to the other in the same change.
 * @param {string} source
 */
export function skeleton(source) {
  const out = [];
  let fence = false;
  for (const line of source.split("\n")) {
    if (/^\s*```/.test(line)) fence = !fence;
    if (fence) continue;
    const heading = line.match(/^(#{1,6})\s/);
    if (heading) out.push(heading[1]);
    const manual = line.match(/^<!-- manual: (\w+) -->$/);
    if (manual) out.push(`manual:${manual[1]}`);
  }
  return out;
}

/** Where two skeletons part, as a sentence, or null when they match. */
export function skeletonDiff(english, other) {
  const n = Math.max(english.length, other.length);
  for (let i = 0; i < n; i++)
    if (english[i] !== other[i])
      return `item ${i + 1}: English has ${english[i] ?? "nothing"}, the translation ${other[i] ?? "nothing"}`;
  return null;
}

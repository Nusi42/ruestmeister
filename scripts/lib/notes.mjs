// The notes (docs/BACKLOG.md and MEMORY.md) carry no session data and no
// tool bookkeeping. Claude Code writes three keys into the front matter of
// a memory note it saves, at the top level or indented under `metadata`:
// originSessionId (ties the note to a private session), modified (a time
// stamp) and node_type. The post-edit hook removes all three
// (scripts/lib/after-edit.mjs); scripts/check-notes.mjs refuses a session
// line anywhere in a note. Tests: scripts/test/notes.test.mjs.

/** The notes, relative to the checkout (`/` separators). */
export const NOTE_FILES = ["docs/BACKLOG.md", "MEMORY.md"];

/** The key that names the session a note came from. */
export const SESSION_KEY = "originSessionId";

/** The keys Claude Code adds to a note's front matter and the notes do without. */
export const TOOL_KEYS = [SESSION_KEY, "modified", "node_type"];

/** The leading `---` block of a note, its closing line included. */
const FRONT_MATTER = /^---\r?\n[\s\S]*?^---[ \t]*(?:\r?\n|$)/m;

/**
 * A line that sets one of `keys`, at any indentation.
 *
 * @param {readonly string[]} keys
 */
const keyLine = (keys) => new RegExp(`^[ \\t]*(?:${keys.join("|")})[ \\t]*:[^\\n]*(?:\\n|$)`, "gm");

/**
 * The front matter of `text` (empty when it has none).
 *
 * @param {string} text
 * @returns {string}
 */
function frontMatter(text) {
  const match = FRONT_MATTER.exec(text);
  return match?.index === 0 ? match[0] : "";
}

/**
 * The 1-based numbers of the lines of `text` that set the session key.
 *
 * @param {string} text
 * @returns {number[]}
 */
export function sessionLines(text) {
  const own = new RegExp(`^[ \\t]*${SESSION_KEY}[ \\t]*:`);
  return text.split(/\r?\n/).flatMap((line, i) => (own.test(line) ? [i + 1] : []));
}

/**
 * Whether the front matter of `text` sets any of {@link TOOL_KEYS}.
 *
 * @param {string} text
 * @returns {boolean}
 */
export function hasToolKeys(text) {
  return keyLine(TOOL_KEYS).test(frontMatter(text));
}

/**
 * `text` without the {@link TOOL_KEYS} lines of its front matter; the body
 * stays as it is.
 *
 * @param {string} text
 * @returns {string}
 */
export function withoutToolKeys(text) {
  const head = frontMatter(text);
  if (head === "") return text;
  return head.replace(keyLine(TOOL_KEYS), "") + text.slice(head.length);
}

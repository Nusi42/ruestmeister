// The name marks: the one place that writes them. `components.tsx` draws them
// (`nameMarks`) and re-exports these; a module with no React in it imports them here.

/** FIRST STRONG ISOLATE / POP DIRECTIONAL ISOLATE — escaped, never typed:
 *  an invisible character in the source reads as nothing at all. */
export const NAME_OPEN = "\u2068";
export const NAME_CLOSE = "\u2069";
/** A NAME inside a sentence the app wrote — a team's, a champion's — set
 *  apart, so a team called like a place ("Live Arena") never reads as part
 *  of the sentence. The marks are Unicode's own
 *  isolates for inserted text (FSI…PDI): invisible in plain text, so a
 *  stored log line, a hover or a screen reader reads just the name.
 *  `TruncatedText` draws them (`nameMarks`). */
export const markName = (name: string) => `${NAME_OPEN}${name}${NAME_CLOSE}`;

/** `text` without its name marks, for an attribute (an aria label), where
 *  nothing draws them and they would only stand in the way of the words. */
export const plainName = <T>(text: T): T =>
  (typeof text === "string" ? text.replace(/[\u2068\u2069]/g, "") : text) as T;

// Shared gate widgets for not-yet-working features (src/capabilities.ts).
// ONE not-yet vocabulary: a gated control renders at
// its final size and position, disabled, with the small TodoGlyph BESIDE it
// — no per-state badges or explanation copy (planned vs needs-data stays a
// registry distinction; the backlog carries the why). Flipping the
// capability to "live" wakes the control in place.

import type { ReactNode } from "react";
import { isLive, type CapabilityId } from "./capabilities";
import { TodoFrame, TodoGlyph } from "./components";

/**
 * Wraps a control (or a whole preview section): live renders children
 * untouched; gated renders them inert with the glyph alongside
 * (`TodoFrame` — normal flow, never an overlay, scrollbar-safe).
 */
export function Gated({
  id,
  block,
  children,
}: {
  id: CapabilityId;
  /** Set when the gated content is a whole ROW (a FieldRow, or a Stack of
   *  them): the frame then stretches to the card instead of shrinking to its
   *  content, so a gated row's label column matches its ungated neighbours'.
   *  Leave it off for a single inline control (a Button, a Select). */
  block?: boolean;
  children: ReactNode;
}) {
  if (isLive(id)) return <>{children}</>;
  return <TodoFrame block={block}>{children}</TodoFrame>;
}

/**
 * Standalone annotation glyph — only for explanatory rows where there is no
 * control to overlay (never place it beside a control; use Gated there).
 */
export function GateChip({ id }: { id: CapabilityId }) {
  if (isLive(id)) return null;
  return <TodoGlyph />;
}

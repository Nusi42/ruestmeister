// A PAGE of cards searched in place (the Settings
// page): every card whose text does not hold the search dims, and the words
// that matched are marked where they stand. Both without touching the cards'
// own code or layout — the dim is a data attribute the theme styles
// (`PAGE_SEARCH_MISS`), the mark the browser's CSS Custom Highlight API
// (`::highlight(PAGE_SEARCH_HIGHLIGHT)`), which paints text ranges without
// wrapping them in anything. A card re-rendering while a search stands is
// searched again (a MutationObserver), so the marks follow what is on screen.
import { useEffect, useState } from "react";
import { foldInPlace, useFold } from "./i18n";

/** The attribute a card that does not match wears. */
export const PAGE_SEARCH_MISS = "data-search-miss";
/** The attribute a field whose VALUE matched wears — a field's text is not
 *  in the page's text, so it is marked as a whole
 *  ("should also find values"). */
export const PAGE_SEARCH_FIELD = "data-search-field";
/** The highlight's registered name, styled by the theme. */
export const PAGE_SEARCH_HIGHLIGHT = "page-search";

/** Every word of the query, in the active language's casefold (`useFold`);
 *  empty = no search. */
function wordsOf(query: string, fold: (text: string) => string): string[] {
  return fold(query).split(/\s+/).filter(Boolean);
}

/**
 * Searches the cards under the element the returned ref lands on —
 * `cards(root)` names them — for `query`: a card holds it when its text holds
 * every word. It marks the DOM and takes the marks off again when the query
 * empties or the host unmounts. A callback ref, so a host that mounts after
 * an early return is still found.
 */
export function usePageSearch(
  query: string,
  cards: (root: HTMLElement) => HTMLElement[],
): (el: HTMLElement | null) => void {
  const [host, setHost] = useState<HTMLElement | null>(null);
  const fold = useFold();
  useEffect(() => {
    if (!host) return;
    const words = wordsOf(query, fold);
    const registry = typeof CSS !== "undefined" && "highlights" in CSS ? CSS.highlights : null;
    const apply = () => {
      const ranges: Range[] = [];
      for (const el of host.querySelectorAll(`[${PAGE_SEARCH_FIELD}]`))
        el.removeAttribute(PAGE_SEARCH_FIELD);
      for (const card of cards(host)) {
        // What a card holds is its text AND its fields' values.
        const fields = [...card.querySelectorAll("input, textarea")] as (
          HTMLInputElement | HTMLTextAreaElement
        )[];
        const values = fields.map((f) => fold(f.value));
        const text = [fold(card.textContent ?? ""), ...values].join("\n");
        const hit = words.every((w) => text.includes(w));
        if (words.length && hit)
          fields.forEach((f, i) => {
            if (words.some((w) => values[i].includes(w)))
              (f.closest(".MuiInputBase-root") ?? f).setAttribute(PAGE_SEARCH_FIELD, "");
          });
        if (words.length && !hit) card.setAttribute(PAGE_SEARCH_MISS, "");
        else card.removeAttribute(PAGE_SEARCH_MISS);
        if (!words.length || !hit || !registry) continue;
        const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          // Offsets in the folded text must be offsets in the node's own.
          const s = foldInPlace(n.textContent ?? "", fold);
          for (const w of words) {
            for (let at = s.indexOf(w); at >= 0; at = s.indexOf(w, at + w.length)) {
              const r = new Range();
              r.setStart(n, at);
              r.setEnd(n, at + w.length);
              ranges.push(r);
            }
          }
        }
      }
      if (!registry) return;
      if (ranges.length) registry.set(PAGE_SEARCH_HIGHLIGHT, new Highlight(...ranges));
      else registry.delete(PAGE_SEARCH_HIGHLIGHT);
    };
    // eslint-disable-next-line react-you-might-not-need-an-effect/no-pass-live-state-to-parent -- `cards` only READS the DOM under the host; nothing is handed back up
    apply();
    // Text and children only: the miss attribute this sets must not wake it.
    const watch = new MutationObserver(apply);
    watch.observe(host, { childList: true, subtree: true, characterData: true });
    // A typed value changes no DOM node, only the field's own property.
    host.addEventListener("input", apply);
    return () => {
      watch.disconnect();
      host.removeEventListener("input", apply);
      for (const el of host.querySelectorAll(`[${PAGE_SEARCH_FIELD}]`))
        el.removeAttribute(PAGE_SEARCH_FIELD);
      for (const card of cards(host)) card.removeAttribute(PAGE_SEARCH_MISS);
      registry?.delete(PAGE_SEARCH_HIGHLIGHT);
    };
  }, [host, query, cards, fold]);
  return setHost;
}

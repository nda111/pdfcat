/**
 * Selects text from where a drag started to the letter nearest a point. The browser's own selecting stops, or jumps about,
 * between a page's pieces of text: they're laid over it one by one, with nothing in between.
 */
export function selectTo(anchor: CaretPosition, x: number, y: number, within: HTMLElement) {
  const away = (r: DOMRect) => ({ dx: Math.max(r.left - x, 0, x - r.right), dy: Math.max(r.top - y, 0, y - r.bottom) })
  const nearest = (elements: Iterable<Element>) => {
    let best: Element | null = null, least = Infinity
    for (const element of elements) {
      if (element.matches('span') && !element.textContent) continue
      const r = element.getBoundingClientRect(), { dx, dy } = away(r)
      // (another line is further than the end of this one; text on its side has its lines side by side)
      const down = element.matches('span') && element.textContent!.length > 1 && r.height > r.width * 1.2
      const far = down ? dx * 4 + dy : dy * 4 + dx
      if (far < least) [best, least] = [element, far]
    }
    return best
  }
  const layer = nearest(within.querySelectorAll('[data-text]:has(span)'))
  const piece = layer && nearest(layer.querySelectorAll('span:not(.markedContent)'))
  if (!piece) return
  const r = piece.getBoundingClientRect(), inside = (v: number, from: number, to: number) => Math.max(from + 0.5, Math.min(to - 0.5, v))
  const to = document.caretPositionFromPoint(inside(x, r.left, r.right), inside(y, r.top, r.bottom))
  if (to && piece.contains(to.offsetNode)) getSelection()?.setBaseAndExtent(anchor.offsetNode, anchor.offset, to.offsetNode, to.offset)
}

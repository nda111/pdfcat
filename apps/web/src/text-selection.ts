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

type Box = { left: number; top: number; width: number; height: number }
/** What's selected, page by page: its lines, in parts of the page as it's shown, and which way they go on on the page itself (in quarters of a turn) */
export function selectedIn(): { pageId: string; lines: Box[]; text: string; turn: number }[] {
  const selection = getSelection()
  if (!selection?.rangeCount || selection.isCollapsed) return []
  const range = selection.getRangeAt(0), found: ReturnType<typeof selectedIn> = []
  for (const item of document.querySelectorAll<HTMLElement>('[data-preview]')) {
    if (!range.intersectsNode(item)) continue
    const whole = item.querySelector('[data-whole]')!.getBoundingClientRect(), pieces: { box: DOMRect; text: string; down: boolean; turn: number }[] = []
    for (const span of item.querySelectorAll<HTMLElement>('[data-text] span:not(.markedContent)')) {
      const text = span.firstChild
      if (!text || text.nodeType !== Node.TEXT_NODE || !range.intersectsNode(text)) continue
      const part = document.createRange()
      part.selectNodeContents(text)
      if (text === range.startContainer) part.setStart(text, range.startOffset)
      if (text === range.endContainer) part.setEnd(text, range.endOffset)
      const box = part.getBoundingClientRect(), said = part.toString()
      if (!said.trim() || box.width < 0.5 || box.height < 0.5) continue
      const turned = Math.round((parseFloat(span.style.getPropertyValue('--rotate')) || 0) / 90)
      pieces.push({ box, text: said, down: box.height > box.width && said.length > 1, turn: ((turned % 4) + 4) % 4 })
    }
    if (!pieces.length) continue
    // (pieces of one line are one, with the gaps between them)
    const lines: { l: number; t: number; r: number; b: number; down: boolean }[] = []
    for (const { box, down } of pieces) {
      const last = lines.at(-1), shared = last && (down ? Math.min(last.r, box.right) - Math.max(last.l, box.left) : Math.min(last.b, box.bottom) - Math.max(last.t, box.top))
      const gap = last && (down ? Math.max(box.top - last.b, last.t - box.bottom) : Math.max(box.left - last.r, last.l - box.right)), high = down ? box.width : box.height
      if (last && last.down === down && shared! > 0.5 * high && gap! < 2.5 * high) Object.assign(last, { l: Math.min(last.l, box.left), t: Math.min(last.t, box.top), r: Math.max(last.r, box.right), b: Math.max(last.b, box.bottom) })
      else lines.push({ l: box.left, t: box.top, r: box.right, b: box.bottom, down })
    }
    found.push({
      pageId: item.dataset.preview!, text: pieces.map((p) => p.text).join(' '), turn: pieces[0]!.turn,
      lines: lines.map(({ l, t, r, b }) => ({ left: (l - whole.left) / whole.width, top: (t - whole.top) / whole.height, width: (r - l) / whole.width, height: (b - t) / whole.height })),
    })
  }
  return found
}

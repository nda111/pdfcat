// Pages an answer of askcat's names ("p. 7", "pages 3–5", "7쪽", "3~5페이지"), to be gone to with a click. The answer is drawn by
// corecat's Markdown, whose links are only http(s) and mailto: the words aren't changed in it (React draws them again as the answer's
// written), they're marked over it instead (the browser's CSS highlights), and a click on them is found by where it is in the text.
// For the keyboard, and where the browser has no highlights: the pages named, as buttons under the answer (AskPanel.tsx).
import { useEffect, useRef, type RefObject } from 'react'

export type Named = { start: number; end: number; page: number }

const EN = /\b(?:pp?\.|pages?|Pages?|P\.)\s*(\d{1,4})(?:\s*[–—-]\s*(\d{1,4}))?/g
const KO = /(\d{1,4})(?:\s*[–—~-]\s*(\d{1,4}))?\s*(?:쪽|페이지)/g

/** Where pages are named in a text, and the first page of each (only those there are: 1 to `most`) */
export function pagesNamed(text: string, most: number): Named[] {
  const found: Named[] = []
  for (const re of [EN, KO]) {
    re.lastIndex = 0
    for (let m; (m = re.exec(text)); ) {
      const page = Number(m[1])
      if (page >= 1 && page <= most && !found.some((f) => m!.index < f.end && m!.index + m![0].length > f.start)) found.push({ start: m.index, end: m.index + m[0].length, page })
    }
  }
  return found.sort((a, b) => a.start - b.start)
}

/** The pages named, each once, in their order */
export const pagesIn = (text: string, most: number) => [...new Set(pagesNamed(text, most).map((n) => n.page))].sort((a, b) => a - b)

type Hit = { node: Text; start: number; end: number; page: number }
const marked = new Map<Element, Range[]>()
const NAME = 'pdfcat-page'
function show() {
  if (typeof CSS === 'undefined' || !('highlights' in CSS)) return
  const ranges = [...marked.values()].flat()
  if (ranges.length) CSS.highlights.set(NAME, new Highlight(...ranges))
  else CSS.highlights.delete(NAME)
}

/** The pages named in what's drawn within `box`, marked, and gone to when clicked */
export function usePageLinks(box: RefObject<HTMLElement | null>, most: number, onPage: (page: number) => void) {
  const go = useRef(onPage)
  useEffect(() => { go.current = onPage })
  useEffect(() => {
    const el = box.current
    if (!el) return
    let hits: Hit[] = [], frame = 0
    const find = () => {
      frame = 0
      hits = []
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        // (not in what's typed, nor in code)
        if ((n.parentElement?.closest('textarea, input, code, pre, button'))) continue
        for (const f of pagesNamed(n.nodeValue ?? '', most)) hits.push({ node: n as Text, ...f })
      }
      marked.set(el, hits.map((h) => { const r = new Range(); r.setStart(h.node, h.start); r.setEnd(h.node, h.end); return r }))
      show()
    }
    const later = () => { if (!frame) frame = requestAnimationFrame(find) }
    const seen = new MutationObserver(later)
    seen.observe(el, { subtree: true, childList: true, characterData: true })
    find()
    const at = (e: MouseEvent): Hit | undefined => {
      const doc = document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null }
      const c = doc.caretPositionFromPoint?.(e.clientX, e.clientY), r = c ? null : document.caretRangeFromPoint?.(e.clientX, e.clientY)
      const node = c?.offsetNode ?? r?.startContainer, offset = c?.offset ?? r?.startOffset ?? -1
      // (the place between two letters nearest the pointer: the word under it is either side of that)
      return hits.find((h) => h.node === node && offset >= h.start && offset <= h.end && h.node.isConnected)
    }
    const click = (e: MouseEvent) => {
      if (e.button !== 0 || getSelection()?.toString()) return
      const hit = at(e)
      if (hit) { e.preventDefault(); go.current(hit.page) }
    }
    const move = (e: MouseEvent) => { el.style.cursor = at(e) ? 'pointer' : '' }
    el.addEventListener('click', click)
    el.addEventListener('mousemove', move)
    return () => {
      cancelAnimationFrame(frame)
      seen.disconnect()
      el.removeEventListener('click', click)
      el.removeEventListener('mousemove', move)
      marked.delete(el)
      show()
    }
  }, [box, most])
}

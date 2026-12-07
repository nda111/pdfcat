// Links as they're read: with "Fig. 4", where LaTeX makes a link of the 4 alone, the word before it belongs to the link. Only
// the number is in colour, also where the file has both in the link.
import { pageLinks, pageText, type PageLink, type Source, type TextPiece } from './source'

type Part = PageLink['parts'][number]
/** `ink`: the parts whose writing is in colour; `cut`: where in a part (0 to 1, about) that starts, between two words */
export type SeenLink = PageLink & { ink: (Part & { cut?: number })[] }

const WORD = String.raw`(?:figures?|figs?\.?|tables?|tabs?\.?|equations?|eqs?n?s?\.?|algorithms?|algs?\.?|그림|표|수식|식)`
const BEFORE = new RegExp(String.raw`(?:^|[^\p{L}])(${WORD}[\s~]*\(?)$`, 'iu'), WHOLE = new RegExp(String.raw`^\s*(${WORD}[\s~]*)(?=[\(\dA-Z])`, 'iu')

const known = new WeakMap<Source, Map<number, Promise<SeenLink[]>>>()
export function seenLinks(source: Source, index: number): Promise<SeenLink[]> {
  let pages = known.get(source)
  if (!pages) known.set(source, (pages = new Map()))
  if (!pages.has(index)) {
    const found = find(source, index)
    pages.set(index, found)
    found.catch(() => pages.delete(index))
  }
  return pages.get(index)!
}

let pen: CanvasRenderingContext2D | undefined
/** How far along a piece of text a letter of it starts (0 to 1), about: its own font isn't at hand */
function along({ text }: TextPiece, at: number) {
  pen ??= document.createElement('canvas').getContext('2d')!
  pen.font = '20px "Times New Roman", serif'
  return pen.measureText(text.slice(0, at)).width / (pen.measureText(text).width || 1)
}

async function find(source: Source, index: number): Promise<SeenLink[]> {
  const links = await pageLinks(source, index)
  if (!links.some((l) => !l.url)) return links.map((l) => ({ ...l, ink: l.parts }))
  const pieces = (await pageText(source, index)).filter((p) => p.text && Math.abs(p.angle) < 1), { width, height } = source.sizes[index]!
  const boxOf = (p: TextPiece, from: number, to: number): Part => {
    const x0 = p.x + p.width * along(p, from), x1 = p.x + p.width * along(p, to)
    return { left: x0 / width, width: (x1 - x0) / width, top: (p.y - p.size * 0.8) / height, height: p.size / height }
  }
  return links.map((link) => {
    const first = link.parts[0]!
    if (link.url) return { ...link, ink: link.parts }
    const left = first.left * width, middle = (first.top + first.height / 2) * height
    // The piece it starts in, and where in that
    const at = pieces.findIndex((p) => middle > p.y - p.size && middle < p.y + p.size * 0.3 && left >= p.x - 1.5 && left < p.x + p.width - 0.5 && p.text.trim())
    if (at < 0) return { ...link, ink: link.parts }
    const piece = pieces[at]!, starts = Array.from({ length: piece.text.length }, (_, i) => Math.abs(piece.x + piece.width * along(piece, i) - left))
    let start = starts.indexOf(Math.min(...starts))
    while (piece.text[start] === ' ') start++
    const whole = WHOLE.exec(piece.text.slice(start) + (pieces[at + 1]?.text ?? ''))
    if (whole) {
      // (the number in the same piece or the next, on the same line: else all that's in the first part is the word)
      const x = start + whole[1]!.length < piece.text.length ? piece.x + piece.width * along(piece, start + whole[1]!.length) : (pieces[at + 1]?.x ?? 0), cut = (x - left) / (first.width * width)
      if (cut > 0.05 && cut < 0.97) return { ...link, ink: [{ ...first, cut }, ...link.parts.slice(1)] }
      return { ...link, ink: link.parts.length > 1 ? link.parts.slice(1) : link.parts }
    }
    // The word before it: in the same piece, or in those right before (the line above too)
    let text = piece.text.slice(0, start), from = at
    const ends = [{ i: at, length: text.length }]
    while (from > 0 && text.replace(/\s/g, '').length < 14) {
      const before = pieces[from - 1]!, next = pieces[from]!, sameLine = Math.abs(before.y - next.y) < next.size * 0.4
      if (sameLine ? next.x - before.x - before.width > next.size * 1.2 || next.x < before.x : next.y - before.y > next.size * 2.2 || next.y < before.y) break
      from--
      const gap = sameLine && next.x - before.x - before.width < next.size * 0.12 ? '' : ' '
      text = before.text + gap + text
      ends.unshift({ i: from, length: before.text.length + gap.length })
    }
    const word = BEFORE.exec(text)
    if (!word) return { ...link, ink: link.parts }
    let left0 = text.length - word[1]!.length, reach: Part[] = []
    for (const { i, length } of ends) {
      const p = pieces[i]!, end = i === at ? start : p.text.trimEnd().length
      if (left0 < length && end > left0) reach.push(boxOf(p, Math.max(0, left0), end))
      left0 -= length
    }
    // (with those on its own line it's one)
    const line = reach.filter((r) => Math.abs(r.top + r.height / 2 - first.top - first.height / 2) < first.height * 0.7)
    reach = reach.filter((r) => !line.includes(r))
    const x0 = Math.min(first.left, ...line.map((r) => r.left))
    return { ...link, parts: [...reach, { ...first, left: x0, width: first.left + first.width - x0 }, ...link.parts.slice(1)], ink: link.parts }
  })
}

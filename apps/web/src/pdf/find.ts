// Finding text in documents, whole: page by page as it's read, also in what OCR read
import type { Page } from '../documents'
import { getSource, pageText, type Source, type TextPiece } from './source'

export type Part = { left: number; top: number; width: number; height: number }
/** `s`: a page's text as it's looked through (small letters, ligatures undone, any space one space, divided words whole); `at`: which letter of which piece each is, or none */
export type Read = { s: string; exact: string; at: ([number, number] | null)[]; pieces: TextPiece[]; width: number; height: number }
export type Match = { pageId: string; /** where, in parts of the page as it is in its file */ parts: Part[]; key: string }
export type FindOptions = { exact: boolean; words: boolean }

const known = new WeakMap<Source, Map<number, Promise<Read>>>()
export function readText(source: Source, index: number): Promise<Read> {
  let pages = known.get(source)
  if (!pages) known.set(source, (pages = new Map()))
  if (!pages.has(index)) {
    const reading = pageText(source, index, 0, false).then((pieces) => flat(pieces, source.sizes[index]!))
    pages.set(index, reading)
    reading.catch(() => pages.delete(index))
  }
  return pages.get(index)!
}

function flat(pieces: TextPiece[], { width, height }: { width: number; height: number }): Read {
  let exact = ''
  const at: Read['at'] = []
  const add = (text: string, from: [number, number] | null) => {
    for (const c of text) {
      if (/\s/.test(c)) {
        if (exact && !exact.endsWith(' ')) { exact += ' '; at.push(from) }
      } else for (const unit of c.split('')) { exact += unit; at.push(from) }
    }
  }
  let before: TextPiece | undefined // (the last with something in it: one that only ends a line may be anywhere)
  pieces.forEach((p, i) => {
    if (before && p.text) {
      // (as its line goes: on a page that's on its side, that's down)
      const a = (before.angle * Math.PI) / 180, [dx, dy] = [p.x - before.x, p.y - before.y], on = dx * Math.cos(a) + dy * Math.sin(a), across = dy * Math.cos(a) - dx * Math.sin(a)
      const same = Math.abs(across) < p.size * 0.5 && Math.abs(p.angle - before.angle) < 1, apart = same ? on - before.width > p.size * 0.15 : true
      // (a word divided at the line's end is one)
      if (!same && /[a-z]-$/.test(exact) && /^[a-z]/.test(p.text)) { exact = exact.slice(0, -1); at.pop() } else if (apart) add(' ', null)
    }
    for (let k = 0; k < p.text.length; k++) add(p.text[k]!.normalize('NFKC'), [i, k])
    if (p.text) before = p
  })
  return { exact, s: lower(exact), at, pieces, width, height }
}
/** (letter by letter: each stays at its place) */
const lower = (text: string) => [...text].map((c) => { const l = c.toLowerCase(); return l.length === c.length ? l : c }).join('')

let pen: CanvasRenderingContext2D | undefined
const along = (text: string, to: number) => {
  pen ??= document.createElement('canvas').getContext('2d')!
  pen.font = '20px "Times New Roman", serif'
  return pen.measureText(text.slice(0, to)).width / (pen.measureText(text).width || 1)
}
export function partsOf({ at, pieces, width, height }: Read, from: number, to: number): Part[] {
  const spans = new Map<number, [number, number]>()
  for (let i = from; i < to; i++) {
    const where = at[i]
    if (!where) continue
    const span = spans.get(where[0])
    if (span) span[1] = where[1] + 1
    else spans.set(where[0], [where[1], where[1] + 1])
  }
  const parts: Part[] = []
  for (const [i, [a, b]] of spans) {
    const p = pieces[i]!, x0 = along(p.text, a) * p.width, x1 = along(p.text, b) * p.width, turn = (p.angle * Math.PI) / 180, cos = Math.cos(turn), sin = Math.sin(turn)
    const corners = [[x0, -0.82], [x1, -0.82], [x0, 0.24], [x1, 0.24]].map(([on, down]) => [p.x + on! * cos - down! * p.size * sin, p.y + on! * sin + down! * p.size * cos] as const), xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1])
    const part = { left: Math.min(...xs) / width, top: Math.min(...ys) / height, width: (Math.max(...xs) - Math.min(...xs)) / width, height: (Math.max(...ys) - Math.min(...ys)) / height }, last = parts.at(-1)
    // (next to each other on a line, they're one)
    if (last && Math.abs(last.top - part.top) < part.height * 0.5 && part.left - last.left - last.width < (p.size * 0.6) / width && part.left >= last.left) {
      const top = Math.min(last.top, part.top)
      Object.assign(last, { width: part.left + part.width - last.left, height: Math.max(last.top + last.height, part.top + part.height) - top, top })
    } else parts.push(part)
  }
  return parts
}

const LETTER = /[\p{L}\p{N}_]/u
/** Looks through pages, one after another; `found` is told of each page's. Gives how many had no text at all. */
export async function find(pages: Page[], sought: string, { exact, words }: FindOptions, found: (matches: Match[]) => void, signal: AbortSignal): Promise<number> {
  const plain = sought.normalize('NFKC').replace(/\s+/g, ' ').trim(), query = exact ? plain : lower(plain)
  let bare = 0
  if (!query) return 0
  for (const page of pages) {
    const texts: Read[] = [], matches: Match[] = []
    for (const { sourceId, index } of [page, ...(page.over ? [page.over] : [])]) {
      const source = getSource(sourceId)
      if (source) texts.push(await readText(source, index))
      if (signal.aborted) return bare
    }
    if (!texts.some((r) => r.s.trim())) bare++
    for (const [n, r] of texts.entries()) {
      const s = exact ? r.exact : r.s
      for (let i = s.indexOf(query); i >= 0; i = s.indexOf(query, i + query.length)) {
        if (words && (LETTER.test(s[i - 1] ?? '') || LETTER.test(s[i + query.length] ?? ''))) continue
        const parts = partsOf(r, i, i + query.length), { left, top, width, height } = page.crop ?? { left: 0, top: 0, width: 1, height: 1 }
        // (cropped off, it isn't there)
        if (parts.some((p) => p.left + p.width / 2 > left && p.left + p.width / 2 < left + width && p.top + p.height / 2 > top && p.top + p.height / 2 < top + height)) matches.push({ pageId: page.id, parts, key: `${page.id} ${n} ${i}` })
      }
    }
    matches.sort((a, b) => Number(a.key.split(' ')[2]) - Number(b.key.split(' ')[2]))
    if (matches.length) found(matches)
  }
  return bare
}

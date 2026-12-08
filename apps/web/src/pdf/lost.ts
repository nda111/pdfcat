// Where a link within a file leads, also where the file doesn't say any more: some programs (pypdf, when pages are put together) keep only
// the page. Then it's found by what the place is called (LaTeX: cite.koh2021wilds, table.caption.3, subsection.A.4) and what's written in
// the links to it.
import { linesOf, type Line } from './layout'
import { body, entriesOf, LABEL, textOf } from './references'
import { destination, pageLinks, pageText, type Source, type TextPiece } from './source'

type To = NonNullable<Awaited<ReturnType<typeof destination>>>
/** `found`: it's been found here, rather than told by the file */
export type Place = To & { found?: boolean }

const KIND = /^(cite|bib|(?:sub)*section|chapter|appendix|(?:sub)?figure|(?:sub)?table|algorithm|algocf|ALG@line|equation|align|gather|AMS|Hfootnote|footnote|theorem|lemma|definition|proposition|corollary|remark|assumption)\b[.:@*]?(.*)$/i

const known = new WeakMap<Source, Map<string, Promise<Place | null>>>()
export function whereTo(source: Source, dest: unknown): Promise<Place | null> {
  let places = known.get(source)
  if (!places) known.set(source, (places = new Map()))
  const key = JSON.stringify(dest) ?? ''
  if (!places.has(key)) places.set(key, find(source, dest))
  return places.get(key)!
}

async function find(source: Source, dest: unknown): Promise<Place | null> {
  const to = await destination(source, dest), kind = typeof dest === 'string' ? KIND.exec(dest) : null
  // (a place right at the page's top, or none)
  if (!to || !kind || to.down > 0.002) return to
  const name = kind[1]!.toLowerCase(), rest = kind[2]!, texts = (await linkTexts(source)).get(dest as string) ?? []
  // (where the page is another than it's said to be, too)
  const pages = [to.index, ...source.sizes.map((_, i) => i).filter((i) => i !== to.index)].slice(0, 80)
  for (const index of pages) {
    const pieces = await pageText(source, index), { height } = source.sizes[index]!, at = /^(cite|bib)$/.test(name) ? entry(rest, texts, pieces, height, index === to.index, source.sizes[index + 1] ? { pieces: await pageText(source, index + 1), height: source.sizes[index + 1]!.height } : null) : on(name, rest, texts, pieces, height, index === to.index)
    if (at) return { index, down: Math.max(0, Math.min(1, (at.y - at.size * 1.2) / height)), x: at.x, found: true }
  }
  return to
}

/** What's written in the links to each place, in all of the file */
const written = new WeakMap<Source, Promise<Map<string, string[]>>>()
function linkTexts(source: Source) {
  if (!written.has(source)) written.set(source, (async () => {
    const all = new Map<string, string[]>()
    for (const [index, { width, height }] of source.sizes.entries()) {
      const links = (await pageLinks(source, index)).filter((l) => typeof l.dest === 'string')
      if (!links.length) continue
      const pieces = await pageText(source, index)
      for (const { dest, parts } of links) {
        const text = parts.map((p) => under(pieces, { x0: p.left * width, x1: (p.left + p.width) * width, y: (p.top + p.height / 2) * height })).join(' ').replace(/(\p{L})- (\p{Ll})/gu, '$1$2').trim()
        if (text) all.set(dest as string, [...(all.get(dest as string) ?? []), text])
      }
    }
    return all
  })())
  return written.get(source)!
}
let pen: CanvasRenderingContext2D | undefined
function under(pieces: TextPiece[], { x0, x1, y }: { x0: number; x1: number; y: number }): string {
  pen ??= document.createElement('canvas').getContext('2d')!
  pen.font = '20px "Times New Roman", serif'
  return pieces.filter((p) => y > p.y - p.size && y < p.y + p.size * 0.3 && p.x < x1 && p.x + p.width > x0).map((p) => {
    const whole = pen!.measureText(p.text).width || 1, ends = [...p.text].map((_, i, all) => p.x + (pen!.measureText(all.slice(0, i + 1).join('')).width / whole) * p.width)
    return [...p.text].filter((_, i) => { const from = i ? ends[i - 1]! : p.x; return (from + ends[i]!) / 2 > x0 - 0.5 && (from + ends[i]!) / 2 < x1 + 0.5 }).join('')
  }).join('')
}

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const most = (list: string[]) => [...new Set(list)].sort((a, b) => list.filter((x) => x === b).length - list.filter((x) => x === a).length)
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Its first line on a page, if it's there. `here`: that's the page the file says */
function on(name: string, rest: string, texts: string[], pieces: TextPiece[], height: number, here: boolean): { x: number; y: number; size: number } | null {
  // (papers for review have their lines numbered: a number before it isn't part of it)
  const lines = linesOf(pieces).map((l) => ({ ...l, text: l.text.replace(/^\s*\d{3}\s+(?=\S)/, '') })), numbers = most(texts.flatMap((s) => /(?:[A-Z]\.?)?\d+(?:\.\d+)*|\b[A-Z]\b/.exec(s)?.[0] ?? [])), own = /(?:[A-Z]|\d+)(?:\.\d+)*$/.exec(rest)?.[0]
  const first = (test: (label: string) => (l: Line) => boolean, labels: (string | undefined)[]) => { for (const label of labels) { const line = label && lines.find(test(escaped(label))); if (line) return line } return null }
  if (/section|chapter|appendix/.test(name)) return first((n) => { const heading = new RegExp(`^\\s*(?:(?:chapter|appendix|section)\\s+)?${n}[.:]?\\s+(?=[\\p{Lu}가-힣\\d])`, 'iu'); return (l) => heading.test(l.text) && l.text.length < 120 }, [own, ...numbers])
  if (/footnote/.test(name)) return first((n) => (l) => l.y > height * 0.5 && new RegExp(`^\\s*${n}\\s?[\\p{L}(“"]`, 'u').test(l.text), [own])
  if (/equation|align|gather|ams/.test(name)) return first((n) => (l) => new RegExp(`\\(${n}\\)\\s*$`).test(l.text), [...numbers, own])
  // A caption, by its number; if that can't be read, the only one there is
  const word = /fig/.test(name) ? '(?:figure|fig\\.?|그림)' : /tab/.test(name) ? '(?:table|tab\\.?|표)' : /^al/.test(name) ? '(?:algorithm|alg\\.?|알고리즘)' : name, counted = /caption/.test(rest) ? [] : [own], caption = (n: string) => new RegExp(`^\\s*${word}\\s*${n}(?![\\d.]\\d|\\d)`, 'i')
  const there = first((n) => (l) => caption(n).test(l.text), [...numbers, ...counted]), all = lines.filter((l) => new RegExp(`^\\s*${word}\\s*(?:[A-Z]\\.?)?\\d+\\s*[.:(|]`, 'i').test(l.text))
  return there ?? (here && all.length === 1 ? all[0]! : null)
}

/** An entry of the list of references: by who wrote it and when, as the links say; by its number; by what it's called in the file */
function entry(key: string, texts: string[], pieces: TextPiece[], height: number, here: boolean, next: { pieces: TextPiece[]; height: number } | null) {
  const said = texts.join(' '), year = most(said.match(/(?:19|20)\d\d[a-z]?/g) ?? [])[0] ?? '', number = most(texts.flatMap((s) => /^\W*(\d{1,3})\W*$/.exec(s)?.[1] ?? []))[0]
  const names = most(texts.flatMap((s) => /^[\s(]*((?:(?:van|von|de|der|den|di|da|la|le)\s+)*\p{Lu}[\p{L}'’-]+)/iu.exec(s)?.[1] ?? [])).map(plain), word = plain(key), called = /^([a-z]+)/.exec(word)?.[1] ?? '', after = word.replace(/^[a-z_-]*?\d{4}/, '').replace(/[^a-z]/g, '')
  let best: { x: number; y: number; size: number } | null = null, most_ = here ? 3 : 4
  const entries = entriesOf(body(pieces, height)), more = next && entriesOf(body(next.pieces, next.height))[0]
  for (const { lines, starts } of entries) {
    // (the last one may go on on the next page, with its title and year there)
    const text = textOf(more && !more.starts && lines === entries.at(-1)!.lines ? [...lines, ...more.lines] : lines), read = plain(text.replace(LABEL, '')), label = /\d+/.exec(LABEL.exec(text)?.[0] ?? '')?.[0], who = /^\s*[\p{L}'’ -]+/u.exec(read)?.[0]?.trim() ?? ''
    if (!starts || !lines[0]) continue
    let score = number && label === number ? 6 : 0
    if (names.some((n) => who.startsWith(n) || read.slice(0, 60).includes(n))) score += names.some((n) => who.startsWith(n)) ? 3 : 1.5
    else if (called.length > 2 && read.slice(0, 60).includes(called)) score += 2
    if (year && new RegExp(`${year}(?![a-z\\d])`).test(read)) score += 2
    else if (year && read.includes(year.slice(0, 4))) score += 0.5
    if (after.length > 2 && read.replace(/[^a-z]/g, '').includes(after)) score += 2
    if (score > most_) [best, most_] = [lines[0], score]
  }
  return best
}

// Links as they're read: with "Fig. 4", where LaTeX makes a link of the 4 alone, the word before it belongs to the link,
// and is in its colour with it.
import { byNameIn } from './by-name'
import { CITED, kindOf, NAMED, placesIn, type MadeDest } from './made-links'
import { pageLinks, pageText, type PageLink, type Source, type TextPiece } from './source'

type Part = PageLink['parts'][number]
/** `ink`: the parts whose writing is in colour */
export type SeenLink = PageLink & { ink: Part[] }

const WORD = String.raw`(?:figures?|figs?\.?|tables?|tabs?\.?|equations?|eqs?n?s?\.?|algorithms?|algs?\.?|sections?|secs?\.?|subsections?|§{1,2}|appendix|appendices|apps?\.|chapters?|chaps?\.|theorems?|thms?\.|lemmas?|definitions?|defs?\.|propositions?|props?\.|corollar(?:y|ies)|listings?|그림|표|수식|식|알고리즘|부록)`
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

// Addresses written on the page without a link: those too are followed, in the colour they have
const ADDRESS = /(?:https?:\/\/|www\.|(?:dx\.)?doi\.org\/|doi:\s?(?=10\.))[^\s<>"“”]+/gi
const addressOf = (text: string) => (/^https?:/i.test(text) ? text : /^doi:/i.test(text) ? `https://doi.org/${text.replace(/^doi:\s?/i, '')}` : `https://${text}`)
/** Without what ends the sentence it's in, or the brackets it's in */
function trimmed(text: string) {
  let end = text.replace(/[.,;:!?'’”"*]+$/, '')
  for (const [open, close] of ['()', '[]', '{}']) while (end.endsWith(close!) && end.split(open!).length < end.split(close!).length) end = end.slice(0, -1).replace(/[.,;:]+$/, '')
  return end
}
async function written(source: Source, index: number, links: PageLink[], pieces: TextPiece[]): Promise<SeenLink[]> {
  const { width, height } = source.sizes[index]!, lines: TextPiece[][] = []
  for (const p of pieces) {
    const line = lines.at(-1), last = line?.at(-1)
    if (last && Math.abs(last.y - p.y) < p.size * 0.35 && p.x - last.x - last.width < p.size * 1.5 && p.x > last.x - 1) line!.push(p)
    else lines.push([p])
  }
  const read = lines.map((line) => {
    let text = ''
    const at = line.map((p, i) => {
      const before = line[i - 1]
      if (before && p.x - before.x - before.width > p.size * 0.12 && !/\s$/.test(text)) text += ' '
      text += p.text
      return text.length - p.text.length
    })
    return { line, text, at }
  })
  const partsOf = ({ line, at }: (typeof read)[number], from: number, to: number): Part[] => {
    const some = line.flatMap((p, i) => { const a = Math.max(0, from - at[i]!), b = Math.min(p.text.length, to - at[i]!); return b > a ? [{ p, x0: p.x + p.width * along(p, a), x1: p.x + p.width * along(p, b) }] : [] })
    if (!some.length) return []
    const x0 = Math.min(...some.map((s) => s.x0)), x1 = Math.max(...some.map((s) => s.x1)), { y, size } = some[0]!.p
    return [{ left: x0 / width, width: (x1 - x0) / width, top: (y - size * 0.8) / height, height: size / height }]
  }
  const taken = (p: Part) => links.some((l) => l.parts.some((o) => Math.min(o.left + o.width, p.left + p.width) - Math.max(o.left, p.left) > 0.2 * Math.min(p.width, o.width) && Math.abs(o.top + o.height / 2 - p.top - p.height / 2) < p.height * 0.7))
  const addresses = read.flatMap((line, i) => [...line.text.matchAll(ADDRESS)].flatMap((found): SeenLink[] => {
    let text = found[0], parts = partsOf(line, found.index, found.index + text.length)
    // (broken at the line's end, it goes on in the next one: where what it ends with can't be its end)
    const next = read[i + 1], more = next && found.index + text.length >= line.text.trimEnd().length && /[/\-_=?&%.]$/.test(text) && next.line[0]!.y > line.line[0]!.y && next.line[0]!.y - line.line[0]!.y < 2 * line.line[0]!.size ? /^\s*([^\s<>"“”]+)/.exec(next.text) : null
    if (more && /[\d/_\-=]|\.\w/.test(more[1]!)) {
      const rest = trimmed(more[1]!)
      parts = [...parts, ...partsOf(next!, more[0].length - more[1]!.length, more[0].length - more[1]!.length + rest.length)]
      text += rest
    } else {
      text = trimmed(text)
      parts = partsOf(line, found.index, found.index + text.length)
    }
    const url = addressOf(text)
    return parts.length && !parts.some(taken) && URL.canParse(url) && /\.\w/.test(new URL(url).hostname) ? [{ url, parts, ink: [] }] : []
  }))
  // Citations and figures, tables, sections and formulas named in the writing, where the paper has no link for them: to where they are
  // (see made-links.ts). Not those of the places themselves ("Figure 3:" over its own caption).
  // (only where there's something to make them of, and where the page has no links within the paper: one that has, has them all, as LaTeX
  // makes them. All of it is read for where they lead, once)
  const mentions = (text: string) => new RegExp(CITED.source).test(text) || new RegExp(NAMED.source, 'iu').test(text) || byNameIn(text).length > 0
  if (links.some((l) => !l.url) || !read.some((line) => mentions(line.text))) return addresses
  const places = await placesIn(source).catch((e) => { console.error(e); return null })
  if (!places?.size) return addresses
  const made: SeenLink[] = []
  const link = (key: string, line: (typeof read)[number], from: number, to: number) => {
    const place = places.get(key), parts = place ? partsOf(line, from, to) : []
    if (!place || !parts.length || parts.some(taken) || (place.index === index && Math.abs(place.down - parts[0]!.top) < 0.03)) return
    made.push({ dest: { made: place } satisfies MadeDest, parts, ink: [] })
  }
  for (const line of read) {
    for (const cited of line.text.matchAll(CITED)) {
      const inside = cited[1]!, start = cited.index + 1
      for (const n of inside.matchAll(/\d+/g)) link(`cite ${n[0]}`, line, start + n.index, start + n.index + n[0].length)
    }
    for (const { from, to, key } of byNameIn(line.text)) link(key, line, from, to)
    for (const named of line.text.matchAll(NAMED)) {
      const kind = kindOf(named[1]!)
      if (kind) link(`${kind} ${named[2]}`, line, named.index, named.index + named[0].length)
    }
  }
  return [...addresses, ...made]
}

async function find(source: Source, index: number): Promise<SeenLink[]> {
  const links = await pageLinks(source, index)
  // (once for both, and without what its fonts are called: that would have all the page's pictures unpacked, for every page that's scrolled to)
  const pieces = (await pageText(source, index, 0, false)).filter((p) => p.text && Math.abs(p.angle) < 1)
  return [...(await withWords(source, index, links, pieces)), ...(await written(source, index, links, pieces).catch((e) => { console.error(e); return [] }))]
}

async function withWords(source: Source, index: number, links: PageLink[], pieces: TextPiece[]): Promise<SeenLink[]> {
  if (!links.some((l) => !l.url)) return links.map((l) => ({ ...l, ink: l.parts }))
  const { width, height } = source.sizes[index]!
  const boxOf = (p: TextPiece, from: number, to: number): Part => {
    const x0 = p.x + p.width * along(p, from), x1 = p.x + p.width * along(p, to)
    return { left: x0 / width, width: (x1 - x0) / width, top: (p.y - p.size * 0.8) / height, height: p.size / height }
  }
  return links.map((link) => {
    const seen = withWord(link)
    return link.url ? seen : closed(seen)
  })
  /** ("Eqn. (1": the bracket after it belongs to it, if it opens one) */
  function closed(link: SeenLink): SeenLink {
    const last = link.parts.at(-1)!, right = (last.left + last.width) * width, middle = (last.top + last.height / 2) * height, on = pieces.filter((p) => p.text.trim() && middle > p.y - p.size && middle < p.y + p.size * 0.3)
    const letters = on.flatMap((p) => [...p.text].map((c, i) => ({ c, p, i, x0: p.x + p.width * along(p, i), x1: p.x + p.width * along(p, i + 1) }))).filter((l) => l.c.trim()).sort((a, b) => a.x0 - b.x0)
    const inside = letters.filter((l) => (l.x0 + l.x1) / 2 > last.left * width && (l.x0 + l.x1) / 2 < right), next = letters.find((l) => (l.x0 + l.x1) / 2 >= right), open = inside.filter((l) => l.c === '(').length > inside.filter((l) => l.c === ')').length
    if (!open || next?.c !== ')' || next.x0 - right > next.p.size * 0.4) return link
    const wider = { ...last, width: next.x1 / width - last.left + 0.3 / width }, swap = (parts: Part[]) => parts.map((p) => (p === last ? wider : p))
    return { ...link, parts: swap(link.parts), ink: swap(link.ink) }
  }
  function withWord(link: PageLink): SeenLink {
    const first = link.parts[0]!
    if (link.url) return { ...link, ink: link.parts }
    const left = first.left * width, middle = (first.top + first.height / 2) * height
    // The piece it starts in, and where in that
    const at = pieces.findIndex((p) => middle > p.y - p.size && middle < p.y + p.size * 0.3 && left >= p.x - 1.5 && left < p.x + p.width - 0.5 && p.text.trim())
    if (at < 0) return { ...link, ink: link.parts }
    const piece = pieces[at]!, starts = Array.from({ length: piece.text.length }, (_, i) => Math.abs(piece.x + piece.width * along(piece, i) - left))
    let start = starts.indexOf(Math.min(...starts))
    while (piece.text[start] === ' ') start++
    // (with the word in it already, that's all)
    if (WHOLE.test(piece.text.slice(start) + (pieces[at + 1]?.text ?? ''))) return { ...link, ink: link.parts }
    // The word before it: in the same piece, or in those right before (the line above too)
    let text = piece.text.slice(0, start), from = at
    const ends = [{ i: at, length: text.length }]
    while (from > 0 && text.replace(/\s/g, '').length < 14) {
      const before = pieces[from - 1]!, next = pieces[from]!, sameLine = Math.abs(before.y - next.y) < next.size * 0.4
      if (sameLine ? next.x - before.x - before.width > next.size * 1.2 || next.x < before.x : next.y - before.y > next.size * 2.2 || next.y < before.y) break
      from--
      // (a word divided at the line's end is one: "Tab-" and "le 5")
      const divided = !sameLine && /\p{L}[-\u00ad\u2010]\s*$/u.test(before.text) && /^\p{Ll}/u.test(text), gap = divided || (sameLine && next.x - before.x - before.width < next.size * 0.12) ? '' : ' '
      const said = divided ? before.text.trimEnd().slice(0, -1) : before.text
      text = said + gap + text
      ends.unshift({ i: from, length: said.length + gap.length })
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
    const parts = [...reach, { ...first, left: x0, width: first.left + first.width - x0 }, ...link.parts.slice(1)]
    return { ...link, parts, ink: parts }
  }
}

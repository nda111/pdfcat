// Two documents compared by their words, whole: text that has only moved on to the next page is the same text. And by what else is on their pages
// (see looks.ts), and how words that are the same are set.
import type { Page } from '../documents'
import { t } from '../i18n'
import { isWrittenOn } from '../marks'
import { partsOf, readText, type Part, type Read } from './find'
import { othersOf, seenOn, type Seen } from './looks'
import { closeSource, getSource, openSource, pageText, type Source, type TextPiece } from './source'

type Word = { text: string; page: number; read: Read; from: number; to: number }
export type Side = { text: string; /** what a picture or a drawing looks like */ picture?: string; /** how its words are set, where that's the difference */ set?: string; /** by pages' places in the document */ at: { page: number; parts: Part[] }[] }
/** Words that are in one of them, the other, or other ones in each */
export type Change = { key: string; /** not its words: a picture or a drawing, or how they're set */ look?: 'picture' | 'set'; before: Side | null; after: Side | null; /** where in the later one it is, or was: after that word (`start`: before it) */ spot: { page: number; part: Part; start: boolean } | null }
export type Row = { before: number | null; after: number | null }
export type Compared = { changes: Change[]; /** which page is beside which */ rows: Row[]; /** pages of the first with hardly a word that's in the other */ gone: number[]; /** pages without text */ bare: number }

async function wordsOf(pages: Page[], done: () => void, signal: AbortSignal): Promise<{ words: Word[]; bare: number }> {
  const words: Word[] = []
  let bare = 0
  for (const [n, page] of pages.entries()) {
    const before = words.length, crop = page.crop ?? { left: 0, top: 0, width: 1, height: 1 }
    for (const { sourceId, index } of [page, ...(page.over ? [page.over] : [])]) {
      const source = getSource(sourceId)
      if (!source) continue
      const read = await readText(source, index)
      signal.throwIfAborted()
      for (const m of read.exact.matchAll(/\S+/g)) {
        const at = read.at[m.index], piece = at && read.pieces[at[0]]
        if (piece) {
          const turn = (piece.angle * Math.PI) / 180, x = (piece.x + (Math.cos(turn) * piece.width) / 2) / read.width, y = (piece.y + (Math.sin(turn) * piece.width) / 2) / read.height
          // (cropped off; or the page's number, which is another wherever the text goes)
          if (x < crop.left || x > crop.left + crop.width || y < crop.top || y > crop.top + crop.height || ((Math.min(x, y) < 0.08 || Math.max(x, y) > 0.92) && /^[-–—(]?(\d{1,4}|[ivxl]{1,6})[-–—)]?$/.test(piece.text.trim()))) continue
        }
        words.push({ text: m[0], page: n, read, from: m.index, to: m.index + m[0].length })
      }
    }
    if (words.length === before) bare++
    done()
  }
  return { words, bare }
}

/** Which of the one are which of the other, in order: as many as there can be, or nearly */
export function matched(a: readonly number[], b: readonly number[]): [number, number][] {
  const pairs: [number, number][] = [], todo: [number, number, number, number][] = [[0, a.length, 0, b.length]]
  while (todo.length) {
    let [a0, a1, b0, b1] = todo.pop()!
    while (a0 < a1 && b0 < b1 && a[a0] === b[b0]) pairs.push([a0++, b0++])
    while (a0 < a1 && b0 < b1 && a[a1 - 1] === b[b1 - 1]) pairs.push([--a1, --b1])
    const n = a1 - a0, m = b1 - b0
    if (!n || !m) continue
    if (n * m > 400_000) {
      // Long ones are cut where three words in a row, or one, are there just once in each
      const anchors = [3, 1].map((long) => anchorsIn(a, b, a0, a1, b0, b1, long)).find((all) => all.length)
      if (anchors) {
        let [x, y] = [a0, b0]
        for (const [i, j] of anchors) { todo.push([x, i, y, j]); pairs.push([i, j]); [x, y] = [i + 1, j + 1] }
        todo.push([x, a1, y, b1])
        continue
      }
      if (n * m > 30_000_000) continue // (nothing alike, and too much to look at each: all of it is another)
    }
    const wide = m + 1, table = new Uint16Array((n + 1) * wide)
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) table[i * wide + j] = a[a0 + i] === b[b0 + j] ? table[(i + 1) * wide + j + 1]! + 1 : Math.max(table[(i + 1) * wide + j]!, table[i * wide + j + 1]!)
    for (let i = 0, j = 0; i < n && j < m; ) {
      if (a[a0 + i] === b[b0 + j]) pairs.push([a0 + i++, b0 + j++])
      else if (table[(i + 1) * wide + j]! >= table[i * wide + j + 1]!) i++
      else j++
    }
  }
  return pairs.sort((p, q) => p[0] - q[0])
}
function anchorsIn(a: readonly number[], b: readonly number[], a0: number, a1: number, b0: number, b1: number, long: number): [number, number][] {
  const once = (all: readonly number[], from: number, to: number) => {
    const at = new Map<string, number>()
    for (let i = from; i + long <= to; i++) { const key = all.slice(i, i + long).join(); at.set(key, at.has(key) ? -1 : i) }
    return at
  }
  const there = once(b, b0, b1), both = [...once(a, a0, a1)].flatMap(([key, i]): [number, number][] => { const j = there.get(key) ?? -1; return i >= 0 && j >= 0 ? [[i, j]] : [] })
  // (the most of them that are in the same order)
  const ends: number[] = [], before: number[] = []
  both.forEach(([, j], k) => {
    let lo = 0, hi = ends.length
    while (lo < hi) { const mid = (lo + hi) >> 1; if (both[ends[mid]!]![1] < j) lo = mid + 1; else hi = mid }
    before[k] = lo ? ends[lo - 1]! : -1
    ends[lo] = k
  })
  const out: [number, number][] = []
  for (let k = ends.at(-1) ?? -1; k >= 0; k = before[k]!) out.push(both[k]!)
  return out.reverse()
}

/** Which page is beside which: those that have the most words in common, in order */
function rowsOf(before: number, after: number, common: Map<string, number>): Row[] {
  const best = Array.from({ length: before + 1 }, () => new Float64Array(after + 1))
  // (alike or not, pages beside each other are better than one after another)
  const worth = (i: number, j: number) => (common.get(`${i} ${j}`) ?? 0) + 0.5
  for (let i = before - 1; i >= 0; i--) for (let j = after - 1; j >= 0; j--) best[i]![j] = Math.max(best[i + 1]![j]!, best[i]![j + 1]!, best[i + 1]![j + 1]! + worth(i, j))
  const rows: Row[] = []
  let i = 0, j = 0
  while (i < before && j < after) {
    if (best[i]![j] === best[i + 1]![j + 1]! + worth(i, j)) rows.push({ before: i++, after: j++ })
    else if (best[i]![j] === best[i + 1]![j]) rows.push({ before: i++, after: null })
    else rows.push({ before: null, after: j++ })
  }
  while (i < before) rows.push({ before: i++, after: null })
  while (j < after) rows.push({ before: null, after: j++ })
  return rows
}

export async function compare(before: Page[], after: Page[], progress: (done: number) => void, signal: AbortSignal): Promise<Compared> {
  let read = 0
  const done = () => progress(++read / (before.length + after.length) / 4), a = await wordsOf(before, done, signal), b = await wordsOf(after, done, signal)
  const ids = new Map<string, number>(), idsOf = (words: Word[]) => words.map((w) => { const text = w.text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"'); if (!ids.has(text)) ids.set(text, ids.size); return ids.get(text)! })
  const pairs = matched(idsOf(a.words), idsOf(b.words)), common = new Map<string, number>()
  for (const [i, j] of pairs) { const key = `${a.words[i]!.page} ${b.words[j]!.page}`; common.set(key, (common.get(key) ?? 0) + 1) }

  // What's between those that are the same. A word or two alike amid others is chance: they're part of the change.
  const gaps: { a: [number, number]; b: [number, number] }[] = []
  let [x, y] = [0, 0]
  for (const [i, j] of [...pairs, [a.words.length, b.words.length] as [number, number]]) {
    if (i > x || j > y) {
      const last = gaps.at(-1), alike = last ? a.words.slice(last.a[1], x) : []
      if (last && alike.length <= 2 && alike.reduce((n, w) => n + w.text.length, 0) <= 8 && last.a[1] - last.a[0] + last.b[1] - last.b[0] > 1 && i - x + j - y > 1) { last.a[1] = i; last.b[1] = j } else gaps.push({ a: [x, i], b: [y, j] })
    }
    ;[x, y] = [i + 1, j + 1]
  }
  const side = (words: Word[]): Side | null => {
    if (!words.length) return null
    const at = new Map<Read, { page: number; from: number; to: number }>()
    for (const w of words) { const there = at.get(w.read); if (there && there.page === w.page) there.to = w.to; else at.set(w.read, { page: w.page, from: w.from, to: w.to }) }
    return { text: words.map((w) => w.text).join(' '), at: [...at].map(([read, { page, from, to }]) => ({ page, parts: partsOf(read, from, to) })) }
  }
  const spot = ([from, to]: [number, number]): Change['spot'] => {
    const word = b.words[to > from || !from ? from : from - 1], parts = word && partsOf(word.read, word.from, word.to)
    return word && parts?.length ? { page: word.page, part: (to > from || !from ? parts[0] : parts.at(-1))!, start: to > from || !from } : null
  }
  const on = before.map(() => 0), same = before.map(() => 0)
  for (const w of a.words) on[w.page]!++
  for (const [i] of pairs) same[a.words[i]!.page]!++
  const rows = rowsOf(before.length, after.length, common), words = gaps.map((g, i): Change => ({ key: String(i), before: side(a.words.slice(...g.a)), after: side(b.words.slice(...g.b)), spot: spot(g.b) }))

  // Words that are the same, set otherwise: bolder, aslant, bigger
  const sets = new Map<Read, Promise<TextPiece[]>>(), set = async (w: Word, pages: Page[]) => {
    const page = pages[w.page]!, own = [page, ...(page.over ? [page.over] : [])]
    if (!sets.has(w.read)) sets.set(w.read, (async () => { for (const { sourceId, index } of own) { const source = getSource(sourceId); if (source && (await readText(source, index)) === w.read) return pageText(source, index) } return [] })())
    const all = await sets.get(w.read)!, at = w.read.at[w.from]
    return at && all.length === w.read.pieces.length ? all[at[0]] : undefined
  }
  const tell = (p: TextPiece, o: TextPiece) => [p.bold !== o.bold && t(p.bold ? 'compareBold' : 'compareLight'), p.italic !== o.italic && t(p.italic ? 'compareItalic' : 'compareUpright'), bigger(p, o) && `${Math.round(p.size * 10) / 10} pt`].filter(Boolean).join(', ')
  const runs: { a: Word[]; b: Word[]; how: [string, string]; i: number; j: number }[] = []
  for (const [i, j] of pairs) {
    const [x, y] = [a.words[i]!, b.words[j]!], [p, o] = [await set(x, before), await set(y, after)]
    if (!p || !o || (p.bold === o.bold && p.italic === o.italic && !bigger(p, o))) continue
    const how: [string, string] = [tell(p, o), tell(o, p)], last = runs.at(-1)
    if (last && last.i === i - 1 && last.j === j - 1 && last.how.join() === how.join()) { last.a.push(x); last.b.push(y); last.i = i; last.j = j } else runs.push({ a: [x], b: [y], how, i, j })
  }
  signal.throwIfAborted()
  const restyled = runs.map((r): Change => ({ key: '', look: 'set', before: { ...side(r.a)!, set: r.how[0] }, after: { ...side(r.b)!, set: r.how[1] }, spot: null }))

  // And all that isn't text
  let drawn = 0
  const drew = () => progress(0.25 + (0.75 * ++drawn) / (before.length + after.length)), [one, other] = [await looksOf(before, a.words, drew, signal), await looksOf(after, b.words, drew, signal)], to = new Map(rows.map((r) => [r.before, r.after]))
  const alone = (which: 'before' | 'after', page: number, bare: ReadonlySet<number>) => !bare.has(page) && rows.some((r) => r[which] === page && r[which === 'before' ? 'after' : 'before'] === null)
  // (of a page that's only in one of them, its text tells that)
  const seen = othersOf(one.seen, other.seen, (p) => to.get(p) ?? -1).filter((o) => (o.before && o.after) || (o.before ? !alone('before', o.before.page, one.bare) : !alone('after', o.after!.page, other.bare)))
  const pictured = seen.map((o): Change => {
    const as = (s: typeof o.before): Side | null => s && { text: '', picture: s.picture, at: [{ page: s.page, parts: s.parts }] }, at = o.after ?? (o.before && typeof to.get(o.before.page) === 'number' ? { page: to.get(o.before.page)!, parts: o.before.parts } : null), first = at?.parts[0]
    return { key: '', look: 'picture', before: as(o.before), after: as(o.after), spot: at && first ? { page: at.page, part: { ...first, height: Math.min(first.height, 0.02) }, start: true } : null }
  })
  // Each before the first of the words' that comes after it
  const rowOf = (c: Change) => rows.findIndex((r) => (c.after ? r.after === c.after.at[0]?.page : r.before === c.before?.at[0]?.page)), downOf = (c: Change) => (c.after ?? c.before)!.at[0]?.parts[0]?.top ?? 0, changes = [...words]
  for (const c of [...restyled, ...pictured]) {
    const at = changes.findIndex((o) => rowOf(o) > rowOf(c) || (rowOf(o) === rowOf(c) && o.look && downOf(o) > downOf(c)))
    changes.splice(at < 0 ? changes.length : at, 0, c)
  }
  return {
    changes: changes.map((c, i) => ({ ...c, key: String(i) })),
    gone: before.flatMap((_, i) => (on[i]! && same[i]! / on[i]! < 0.2 ? i : [])), rows, bare: a.bare + b.bare,
  }
}
const bigger = (p: TextPiece, o: TextPiece) => Math.abs(p.size - o.size) > 0.06 * Math.max(p.size, o.size)

/** What's on a document's pages but text; `bare`: those without any */
async function looksOf(pages: Page[], words: Word[], done: () => void, signal: AbortSignal): Promise<{ seen: Seen[]; bare: ReadonlySet<number> }> {
  const seen: Seen[] = [], texts = new Set(words.map((w) => w.page))
  // (what's been marked or written on them here is there too: in a file made for that)
  let made: Source | null = null
  if (pages.some(isWrittenOn)) made = await openSource(await (await import('./save')).build({ pages: pages.map((p) => ({ ...p, rotation: 0, crop: undefined })), original: null, baseId: pages[0]!.sourceId, mergedFrom: null, name: '' }))
  try {
    for (const [n, page] of pages.entries()) {
      const source = made ?? getSource(page.sourceId)
      if (source) seen.push(...(await seenOn(source, made ? n : page.index, n, page.crop ?? { left: 0, top: 0, width: 1, height: 1 }, signal)))
      done()
    }
  } finally {
    if (made) closeSource(made.id)
  }
  return { seen, bare: new Set(pages.flatMap((_, i) => (texts.has(i) ? [] : i))) }
}

/** The same the other way round, as far as it's shown (what's gone is elsewhere then) */
export const mirrored = ({ changes, rows, ...rest }: Compared): Compared => ({ ...rest, gone: [], changes: changes.map((c) => ({ ...c, before: c.after, after: c.before })), rows: rows.map((r) => ({ before: r.after, after: r.before })) })

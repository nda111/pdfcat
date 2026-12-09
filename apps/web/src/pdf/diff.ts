// What's different between two documents, in one PDF: the later one as it is, with what was added marked on it, and what's gone written
// beside each page, with a line to where it was. Pages that are gone as a whole are in it too, where they were.
import type { OpenDocument, Page } from '../documents'
import { tIn, type Lang } from '../i18n'
import { loadFor, shownSizeOf, textWidth, type Extra } from '../marks'
import { quarters, turnedOn, wrapped, type Markup } from '../markup'
import { shapeIn } from '../shapes'
import type { Compared, Change } from './compare'
import type { Part } from './find'
import { build } from './save'
import { getSource } from './source'

const ADDED = '#8fe3a8', GONE = '#ffb1a8', RED = '#c3170f', DIM = '#6b645d', FRAME = '#2f62e0', PAPER = '#f7f5f2', LINE = '#d6d0c8'
const SIDE = 176, PAD = 12, LEADING = 1.35, GAP = 7
type Of = Pick<OpenDocument, 'name' | 'pages' | 'baseId'>
type Entry = { change: Change; text: string; x: number; y: number; high: number }

const marked = (parts: Part[], color: string, text: string): Markup => ({ id: crypto.randomUUID(), kind: 'highlight', color, opacity: 1, time: Date.now(), lines: parts, turn: 0, text })

/** Where part of a page is on it as it's shown (pt) */
function shownAt(page: Page, part: Part) {
  const size = shownSizeOf(page, getSource(page.sourceId)!), crop = turnedOn(page.crop ?? { left: 0, top: 0, width: 1, height: 1 }, page.rotation), b = turnedOn(part, page.rotation)
  const x = (v: number) => ((v - crop.left) / crop.width) * size.width, y = (v: number) => ((v - crop.top) / crop.height) * size.height
  return { left: x(b.left), top: y(b.top), right: x(b.left + b.width), bottom: y(b.top + b.height) }
}

export async function diffPdf(before: Of, after: Of, { changes, rows, gone }: Compared, lang: Lang): Promise<Blob> {
  const t = (key: Parameters<typeof tIn>[1], vars?: Record<string, string>) => tIn(lang, key, vars), pages: Page[] = [], extras: Extra[] = [], whole = new Set(gone)
  await Promise.all([loadFor('A', false), loadFor('가', false), loadFor('A', true), loadFor('가', true)])
  for (const row of rows) {
    if (row.after === null) {
      if (row.before === null || !whole.has(row.before)) continue
      const page = before.pages[row.before]!, size = shownSizeOf(page, getSource(page.sourceId)!), parts = changes.flatMap((c) => c.before?.at.flatMap((a) => (a.page === row.before ? a.parts : [])) ?? []), said = t('diffPageGone', { n: String(row.before + 1) })
      pages.push({ ...page, markups: [...(page.markups ?? []), marked(parts, GONE, '')] })
      extras.push({ margin: SIDE, rules: [paper(size)], lines: wrapped(said, SIDE - 2 * PAD, (s) => textWidth(s, 9, true)).map((text, i) => ({ ...plain, text, x: size.width + PAD, y: 24 + i * 9 * LEADING, size: 9, color: RED, bold: true })) })
      continue
    }
    const page = after.pages[row.after]!, size = shownSizeOf(page, getSource(page.sourceId)!), lines: Extra['lines'] = [], rules: Extra['rules'] = [paper(size)], markups: Markup[] = []
    const added = changes.flatMap((c) => (c.look ? [] : (c.after?.at.flatMap((a) => (a.page === row.after ? a.parts : [])) ?? []))), file = getSource(page.sourceId)!.sizes[page.index]!
    // (what looks otherwise has a frame around it)
    for (const c of changes) if (c.look) for (const part of c.after?.at.flatMap((a) => (a.page === row.after ? a.parts : [])) ?? []) markups.push({ id: crypto.randomUUID(), kind: 'shape', shape: 'rect', color: FRAME, opacity: 1, time: Date.now(), width: 1, contours: shapeIn('rect', part, file.width / file.height) })
    if (added.length) markups.push(marked(added, ADDED, ''))
    // What each page begins with beside it: what the colours are (and whose they are, on the first)
    let top = 20
    const tell = (text: string, color: string, spot?: string) => {
      const some = wrapped(text, SIDE - 2 * PAD - (spot ? 11 : 0), (s) => textWidth(s, 7))
      if (spot) rules.push({ x0: size.width + PAD, y0: top, x1: size.width + PAD + 7, y1: top, width: 7, color: spot })
      for (const [i, text] of some.entries()) lines.push({ ...plain, text, x: size.width + PAD + (spot ? 11 : 0), y: top + i * 7 * LEADING, size: 7, color })
      top += some.length * 7 * LEADING + 3
    }
    if (!extras.some((e) => e.lines.length)) {
      tell(`${before.name} → ${after.name}`, DIM)
      tell(t('diffAdded'), DIM, ADDED)
      tell(t('diffGone'), DIM, GONE)
      if (changes.some((c) => c.look)) tell(t('diffLook'), DIM, FRAME)
      top += 6
    }
    const entries = changes.flatMap((change): Entry[] => {
      const set = change.look === 'set' ? change.after?.at[0] : undefined
      if (set?.page === row.after && set!.parts[0]) { const at = shownAt(page, set!.parts[0]); return [{ change, text: `${change.before!.set} → ${change.after!.set}`, x: at.left, y: (at.top + at.bottom) / 2, high: at.bottom - at.top }] }
      if (!change.before || change.spot?.page !== row.after || change.before.at.every((a) => whole.has(a.page))) return []
      const at = shownAt(page, change.spot.part), text = change.look ? t(change.after ? 'diffLookOther' : 'diffLookGone') : change.before.text
      // (right after what's before it, or at the start of what came instead)
      return [{ change, text, x: change.after || change.spot.start ? at.left : at.right, y: (at.top + at.bottom) / 2, high: at.bottom - at.top }]
    }).sort((a, b) => a.y - b.y || a.x - b.x)
    // As big as there's room for; if that's too little still, each is cut short, and all of it's in a note where it was
    const room = size.height - top - 14, setIn = (big: number, most: number) => entries.map((e) => {
      const all = wrapped(e.text, SIDE - 2 * PAD, (s) => textWidth(s, big))
      return all.length > most ? { lines: [...all.slice(0, most - 1), `${all[most - 1]!.slice(0, -2).trimEnd()} …`], cut: true } : { lines: all, cut: false }
    })
    let big = 8, most = Infinity, sets = setIn(big, most)
    const total = () => sets.reduce((sum, s) => sum + s.lines.length * big * LEADING + GAP, 0)
    while (total() > room && big > 6) sets = setIn((big -= 0.5), most)
    for (most = 40; total() > room && most > 1; most--) sets = setIn(big, most)
    // Each beside where it was, or as near to that as the others let it
    const highs = sets.map((s) => s.lines.length * big * LEADING), ys: number[] = []
    entries.forEach((e, i) => ys.push(Math.max(i ? ys[i - 1]! + highs[i - 1]! + GAP : top, e.y - (big * LEADING) / 2)))
    for (let i = ys.length - 1, end = size.height - 14; i >= 0; i--) { ys[i] = Math.max(top, Math.min(ys[i]!, end - highs[i]!)); end = ys[i]! - GAP }
    entries.forEach((e, i) => {
      const y = ys[i]!, x = size.width + PAD
      sets[i]!.lines.forEach((text, k) => {
        const at = y + (k + 0.5) * big * LEADING
        lines.push({ ...plain, text, x, y: at, size: big, color: e.change.look ? FRAME : RED })
        if (!e.change.look) rules.push({ x0: x, y0: at, x1: x + textWidth(text.trimEnd(), big), y1: at, width: 0.5, color: RED })
      })
      // (a stroke where it was, and a line from there)
      const low = e.y + e.high / 2
      rules.push({ x0: e.x, y0: e.y - e.high / 2, x1: e.x, y1: low, width: 1.2, color: RED }, { x0: e.x, y0: low, x1: size.width, y1: low, width: 0.35, color: RED }, { x0: size.width, y0: low, x1: x - 3, y1: y + (big * LEADING) / 2, width: 0.35, color: RED })
      if (sets[i]!.cut) markups.push({ id: crypto.randomUUID(), kind: 'note', color: '#e5574a', opacity: 1, time: Date.now(), at: [e.change.spot!.part.left, e.change.spot!.part.top], text: `${t('diffGone')}: ${e.text}` })
    })
    pages.push({ ...page, markups: [...(page.markups ?? []), ...markups.map((m) => (m.kind === 'highlight' ? { ...m, turn: quarters(page.rotation) } : m))] })
    extras.push({ margin: SIDE, rules, lines })
  }
  return build({ pages, original: null, baseId: after.baseId, mergedFrom: null, name: after.name, info: { title: t('diffTitle', { before: before.name, after: after.name }) } }, { extras, all: [after.pages, before.pages] })
}
const plain = { anchor: 'start' as const, turn: 0, opacity: 1, under: false, bold: false }
/** (what's beside the page: another paper, with a line between) */
const paper = ({ width, height }: { width: number; height: number }) => ({ x0: width + SIDE / 2, y0: 0, x1: width + SIDE / 2, y1: height, width: SIDE, color: PAPER, edge: LINE })

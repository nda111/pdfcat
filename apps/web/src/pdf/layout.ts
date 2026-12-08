// What a page's text is, worked out from where its pieces are and how big: lines, columns, paragraphs, headings. A PDF
// itself knows none of these. It's for pages of writing: tables and figures are found elsewhere (regions.ts), and given their
// places among the rest here; without that, tables come out as lines, and figures not at all.
import type { Region } from './regions'
import type { TextPiece } from './source'

/** How text looks, where that's to be kept (`key`: the same for what looks the same) */
export type Look = { key: string; font: string; size: number; color: string; underline: boolean; link?: string }
type Seen = TextPiece & { look?: Look }

/** `shift`: set higher (1) or lower (-1), and smaller */
export type Run = { text: string; bold: boolean; italic: boolean; shift?: 1 | -1; look?: Look }
export type Line = { runs: Run[]; text: string; x: number; y: number; right: number; size: number; bold: boolean; /** it isn't one, but stands for that */ region?: Region }
export type Block = { runs: Run[]; lines: Line[] } & ({ kind: 'heading'; level: number } | { kind: 'item'; ordered: boolean; /** what it starts with */ mark: string } | { kind: 'region'; region: Region } | { kind: 'text' })

const textOf = (runs: Run[]) => runs.map((r) => r.text).join('')
const median = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0

const alike = (a: Run, b: Run) => a.bold === b.bold && a.italic === b.italic && a.shift === b.shift && a.look?.key === b.look?.key

/** Small pieces close to bigger ones, a little above or below them, put on the same baseline: as what's set high or low in that line */
function level(pieces: Seen[]): (Seen & { shift?: 1 | -1 })[] {
  type Piece = Seen & { shift?: 1 | -1 }
  const big = pieces.filter((p) => p.text.trim()), set = new Map<TextPiece, Piece>()
  for (const p of [...big].sort((a, b) => a.x - b.x)) {
    if (p.text.trim().length > 14) continue
    // (one more of those set high or low already)
    const before = [...set.keys()].findLast((q) => Math.abs(q.y - p.y) < 1 && Math.abs(q.size - p.size) < 0.6 && p.x - q.x - q.width < 1.2 * p.size && p.x > q.x)
    if (before) {
      const { y, size, shift } = set.get(before)!
      set.set(p, { ...p, y, size, shift })
      continue
    }
    const beside = big.filter((q) => q !== p && p.size < q.size * 0.82 && Math.abs(q.y - p.y) < q.size * 0.75 && p.x - (q.x + q.width) < q.size * 0.9 && q.x - (p.x + p.width) < q.size * 0.3)
      .sort((a, b) => Math.abs(p.x - a.x - a.width) - Math.abs(p.x - b.x - b.width))[0]
    if (!beside) continue
    const off = beside.y - p.y, on = set.get(beside) // (which may be set high or low itself)
    set.set(p, { ...p, y: (on ?? beside).y, size: (on ?? beside).size, shift: on?.shift ?? (off > beside.size * 0.12 ? 1 : off < -beside.size * 0.08 ? -1 : undefined) })
  }
  return pieces.map((p) => set.get(p) ?? p)
}

/** Pieces on one baseline, close by, as a line; those far apart (`apart` times as far as letters are high: two columns, a table's cells) are lines of their own */
export function linesOf(pieces: Seen[], apart = 1.3): Line[] {
  const lines: Line[] = []
  for (const p of level(pieces.filter((p) => Math.abs(p.angle) < 5 && p.text)).sort((a, b) => (Math.abs(a.y - b.y) < 1 ? a.x - b.x : a.y - b.y))) {
    const blank = !p.text.trim(), run: Run = { text: p.text, bold: p.bold, italic: p.italic, shift: p.shift, look: p.look }
    const line = lines.findLast((l) => Math.abs(l.y - p.y) < 0.35 * Math.max(l.size, blank ? 0 : p.size) && p.x - l.right < apart * Math.max(l.size, blank ? 0 : p.size) && p.x >= l.x - 1)
    if (blank && line && p.width > apart * line.size) continue // (a space as wide as a gap is one)
    if (!line) {
      if (!blank) lines.push({ runs: [run], text: p.text, x: p.x, y: p.y, right: p.x + p.width, size: p.size, bold: p.bold })
      continue
    }
    const spaced = p.x - line.right > 0.16 * p.size && !/\s$/.test(line.text) && !/^\s/.test(p.text)
    const last = line.runs.at(-1)!, text = (spaced ? ' ' : '') + p.text
    if (blank || alike(last, run)) last.text += text
    else line.runs.push({ ...run, text })
    line.text += text
    line.right = Math.max(line.right, p.x + p.width)
    if (!blank) {
      line.size = Math.max(line.size, p.size)
      line.bold &&= p.bold
    }
  }
  return lines
}

/** Words read in a scan, each as high as its letters happen to be: those in a line are as big as they're wide (`widthOf`: a text's, where it's 1 high), and lines about as big as most are, just that */
export function evened<T extends TextPiece>(pieces: T[], widthOf: (text: string) => number): T[] {
  const words = pieces.filter((p) => Math.abs(p.angle) < 5 && p.text.trim()), usual = median(words.map((p) => p.size)), lines: T[][] = []
  for (const p of [...words].sort((a, b) => a.x - b.x)) {
    const line = lines.find((l) => { const last = l.at(-1)!; return Math.abs(last.y - p.y) < 0.35 * usual && p.x - last.x - last.width < 2 * usual && p.x > last.x })
    if (line) line.push(p)
    else lines.push([p])
  }
  const sizes = new Map(lines.map((l) => {
    const sure = l.filter((p) => p.text.trim().length > 2)
    return [l, { size: median((sure.length ? sure : l).map((p) => p.width / (widthOf(p.text.trim()) || 1))), letters: sure.reduce((n, p) => n + p.text.trim().length, 0) }]
  }))
  const most = median([...sizes.values()].filter((s) => s.letters > 20).flatMap((s) => Array(s.letters).fill(s.size) as number[])) || usual, set = new Map<T, T>()
  for (const [l, { size, letters }] of sizes) {
    const same = Math.abs(size - most) < (letters > 8 ? 0.12 : 0.5) * most, y = median(l.map((p) => p.y))
    for (const p of l) set.set(p, { ...p, size: same ? most : size, y })
  }
  return pieces.map((p) => set.get(p) ?? p)
}

/** Where the page is divided into two columns: a place in the middle part that few lines cross, with plenty on both sides */
export function gutterOf(lines: Line[]): number | null {
  if (lines.length < 6) return null
  const left = Math.min(...lines.map((l) => l.x)), right = Math.max(...lines.map((l) => l.right))
  // (a figure is as much as the lines it's as high as: a column may be nothing else)
  const much = (some: Line[]) => some.reduce((n, l) => n + (l.region ? Math.max(1, (l.region.box.y1 - l.region.box.y0) / 12) : 1), 0)
  let gutter: number | null = null, least = 0.2
  for (let x = left + (right - left) * 0.25; x < left + (right - left) * 0.75; x += 3) {
    const crossing = lines.filter((l) => l.x < x - 3 && l.right > x + 3).length / lines.length
    const before = lines.filter((l) => l.right <= x + 3), after = lines.filter((l) => l.x >= x - 3), both = much([...before, ...after]), enough = (side: Line[]) => side.length / lines.length > 0.25 || (much(side) / both > 0.25 && crossing < 0.1)
    if (crossing < least && enough(before) && enough(after)) [gutter, least] = [x, crossing]
  }
  return gutter
}

/** Lines whose words were spread so far to fill them that they came apart, as one again: they start and end where others do */
function joined(lines: Line[]): Line[] {
  const often = (at: number, of: (l: Line) => number) => lines.filter((l) => !l.region && Math.abs(of(l) - at) < 2 && l.right - l.x > 12 * l.size).length > 3
  const out: Line[] = []
  for (const l of [...lines].sort((a, b) => a.x - b.x)) {
    const before = l.region ? undefined : out.find((o) => !o.region && Math.abs(o.y - l.y) < 1 && Math.abs(o.size - l.size) < 1 && l.x - o.right > 0 && l.x - o.right < 2.8 * l.size)
    if (before && often(l.right, (o) => o.right) && !often(l.x, (o) => o.x) && before.right - before.x + l.right - l.x > 12 * l.size) {
      out[out.indexOf(before)] = { ...before, text: `${before.text.trimEnd()} ${l.text}`, right: l.right, bold: before.bold && l.bold, runs: [...before.runs, { ...l.runs[0]!, text: ` ${l.runs[0]!.text}` }, ...l.runs.slice(1)] }
    } else out.push(l)
  }
  return out
}

/** Lines in the order they're read: column by column, between lines that run across them */
export function inOrder(lines: Line[]): Line[] {
  const down = [...lines].sort((a, b) => a.y - b.y || a.x - b.x), gutter = gutterOf(lines)
  if (gutter === null) return down
  const out: Line[] = []
  let first: Line[] = [], second: Line[] = []
  const flush = () => {
    // (a place that doesn't divide them, as with dots and bits read in a figure: there it ends)
    for (const side of [first, second]) out.push(...(side.length < lines.length ? inOrder(side) : side))
    first = []
    second = []
  }
  for (const l of down) {
    if (l.x < gutter - 3 && l.right > gutter + 3) {
      flush()
      out.push(l)
    } else if (l.right <= gutter + 3) first.push(l)
    else second.push(l)
  }
  flush()
  return out
}

/** Lines that stand side by side, as rows */
export function rowsOf(lines: Line[]): Line[][] {
  const rows: Line[][] = []
  for (const l of [...lines].sort((a, b) => a.y - b.y)) {
    const row = rows.at(-1)
    if (row && Math.abs(row[0]!.y - l.y) < 0.5 * Math.max(l.size, row[0]!.size)) row.push(l)
    else rows.push([l])
  }
  for (const row of rows) row.sort((a, b) => a.x - b.x)
  return rows
}

export type Column = { x: number; right: number }
const overlap = (a: Column, b: Column) => a.x < b.right - 1 && a.right > b.x + 1
/** The columns of a table: where its pieces lie, those that overlap being one (but for one that goes over several in another row) */
export function columnsOf(rows: Line[][]): Column[] {
  const spans = (l: Line, row: Line[]) => rows.filter((other) => other !== row && other.filter((o) => overlap(l, o)).length > 1).length >= Math.min(2, rows.length * 0.2)
  const single = rows.flatMap((row) => row.filter((l) => !spans(l, row))), columns: Column[] = []
  for (const { x, right } of (single.length ? single : rows.flat()).sort((a, b) => a.x - b.x)) {
    const last = columns.at(-1)
    if (last && x < last.right - 1) last.right = Math.max(last.right, right)
    else columns.push({ x, right })
  }
  return columns
}
/** Which of them a piece is in, and how many it goes over */
export function spanOf(l: Column, columns: Column[]): { at: number; span: number } {
  const under = columns.flatMap((c, i) => (overlap(l, c) ? [i] : []))
  if (under.length) return { at: under[0]!, span: under.at(-1)! - under[0]! + 1 }
  const middle = (l.x + l.right) / 2, far = columns.map((c) => Math.abs((c.x + c.right) / 2 - middle))
  return { at: far.indexOf(Math.min(...far)), span: 1 }
}

export type Align = 'left' | 'center' | 'right' | 'justify'
/** How a paragraph's lines lie: at the left, at the right, both (but for the last), or neither but in the middle; `column`: what it's in, which a single line is told by */
export function alignOf(lines: Line[], column?: Column): Align {
  const first = lines[0]!, even = (of: (l: Line) => number, list = lines) => Math.max(...list.map(of)) - Math.min(...list.map(of)) < first.size * 0.35
  if (lines.length > 1) {
    if (even((l) => l.x, lines.slice(1))) return lines.length > 2 && even((l) => l.right, lines.slice(0, -1)) ? 'justify' : 'left'
    return even((l) => (l.x + l.right) / 2) ? 'center' : even((l) => l.right) ? 'right' : 'left'
  }
  if (!column || first.x - column.x < first.size) return 'left'
  if (Math.abs((first.x + first.right) / 2 - (column.x + column.right) / 2) < first.size * 0.6) return 'center'
  return column.right - first.right < first.size * 0.4 && first.x > (column.x + column.right) / 2 ? 'right' : 'left'
}

/** What's at the top and bottom of page after page: a title there, and whether pages are numbered there */
export function runningOf(pages: { lines: Line[]; height: number }[]) {
  const kept = new Set(withoutRunning(pages).flat()), gone = pages.flatMap(({ lines, height }) => lines.filter((l) => !kept.has(l)).map((l) => ({ l, top: l.y < height / 2 })))
  const at = (top: boolean) => {
    const there = gone.filter((g) => g.top === top).map((g) => g.l), counts = new Map<string, Line[]>()
    for (const l of there) if (!/^[-–\s]*\d+[-–\s]*$/.test(l.text)) counts.set(l.text.trim(), [...(counts.get(l.text.trim()) ?? []), l])
    return { title: [...counts.values()].sort((a, b) => b.length - a.length)[0]?.[0], number: there.find((l) => /^[-–\s]*\d+[-–\s]*$/.test(l.text)) }
  }
  return { top: at(true), bottom: at(false) }
}

/** Takes out what's at the top or bottom of page after page: running titles, page numbers */
function withoutRunning(pages: { lines: Line[]; height: number }[]): Line[][] {
  const plain = (l: Line) => l.text.trim().replace(/\d+/g, '#')
  const edge = (l: Line, height: number) => l.y < height * 0.08 || l.y > height * 0.93
  const seen = new Map<string, number>()
  for (const { lines, height } of pages) for (const text of new Set(lines.filter((l) => edge(l, height)).map(plain))) seen.set(text, (seen.get(text) ?? 0) + 1)
  const often = Math.max(2, pages.length / 3)
  // (right where that is on the others, it's that: what it's read as may be something else)
  const usual = pages.flatMap(({ lines, height }) => lines.filter((l) => !l.region && edge(l, height) && (seen.get(plain(l)) ?? 0) >= often)), there = (l: Line) => usual.some((u) => Math.abs(u.y - l.y) < 1.5 && Math.abs(u.size - l.size) < 0.4)
  return pages.map(({ lines, height }) => lines.filter((l) => l.region || !edge(l, height) || (!/^[-–\s]*#[-–\s]*$/.test(plain(l)) && (seen.get(plain(l)) ?? 0) < often && !there(l))))
}

export const CAPTION = /^\s*(figure|fig\.|table|algorithm|그림|표|사진)\s*[\dIVX]+\s*[.:]/i
const ITEM = /^\s*(?:([•◦▪‣●○■□·∙*]|[-–—](?=\s))|(\(?\d{1,3}[.)]|\(?[a-z][.)])(?=\s))\s*/

/** A region as a line, to be given its place among them */
export const standIn = (region: Region): Line => ({ runs: [{ text: '\ufffc', bold: false, italic: false }], text: '\ufffc', x: region.box.x0, right: region.box.x1, y: region.box.y1, size: 10, bold: false, region })

/** `all`: with running titles and page numbers; `marks`: items keep what they start with */
export function blocksOf(pages: { pieces: Seen[]; height: number; regions?: Region[] }[], { all: everything = false, marks = false } = {}): Block[][] {
  const read = pages.map(({ pieces, height, regions = [] }) => ({ lines: [...joined(linesOf(pieces)), ...regions.map(standIn)], height }))
  const all = everything ? read.map((p) => p.lines) : withoutRunning(read)
  // The size most is written in is the body's; bigger ones are headings, the biggest first
  const weight = new Map<number, number>()
  for (const l of all.flat().filter((l) => !l.region)) weight.set(Math.round(l.size * 2) / 2, (weight.get(Math.round(l.size * 2) / 2) ?? 0) + l.text.length)
  const body = [...weight].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 10
  const bigger = [...weight.keys()].filter((s) => s > body * 1.12).sort((a, b) => b - a).slice(0, 5)
  const level = (l: Line) => {
    const at = bigger.findIndex((s) => l.size >= s - 0.3)
    if (at >= 0 && l.text.trim().length < 200) return at + 1
    return l.bold && l.text.trim().length < 90 && l.size >= body - 0.3 && !/[.,;:]$/.test(l.text.trim()) ? Math.min(6, bigger.length + 1) : 0
  }

  return all.map((lines) => {
    const ordered = inOrder(lines), blocks: Block[] = []
    const leading = median(ordered.slice(1).map((l, i) => (l.region ? 0 : l.y - ordered[i]!.y)).filter((d) => d > 0 && d < body * 2.5)) || body * 1.2
    // (a list of references, not a line of text that happens to start with one: the one before or after it is there too)
    const label = (l: Line) => Number(/^\s*\[(\d{1,3})\]\s/.exec(l.text)?.[1] ?? NaN), labels = new Set(ordered.map(label).filter((n) => !isNaN(n)))
    // What goes all across the page's columns, and what's in one of them, are never one paragraph. (The last line of what goes across may be short: there's nothing beside it then.)
    const gutter = gutterOf(lines), across = new Set<Line>()
    if (gutter !== null) ordered.forEach((l, i) => {
      const before = ordered[i - 1]
      if ((l.x < gutter - 3 && l.right > gutter + 3) || (before && across.has(before) && !l.region && !before.region && l.right <= gutter + 3 && Math.abs(l.size - before.size) < 0.12 * l.size && l.y > before.y && l.y - before.y < leading * 1.4
        && !lines.some((o) => o.x >= gutter - 3 && Math.abs(o.y - l.y) < 0.7 * l.size))) across.add(l)
    })
    let last: Line | null = null, headOf = 0, from = { x: 0, right: 0 }
    const startsOver = (l: Line, next?: Line) => !!next && !next.region && next.y > l.y && next.y - l.y < leading * 1.4 && Math.abs(next.x - from.x) < 1.5
    for (const [at, l] of ordered.entries()) {
      if (l.region) {
        blocks.push({ kind: 'region', region: l.region, runs: l.runs, lines: [l] })
        last = null
        continue
      }
      const runs = l.runs.map((r) => ({ ...r })), block = blocks.at(-1)
      const gap = last ? l.y - last.y : Infinity
      // (a sentence in bold that goes on over some lines is no heading, though one of them is all bold)
      const within = !!last && block?.kind === 'text' && l.size < body * 1.12 && last.runs.at(-1)!.bold && gap > 0 && gap < leading * 1.25 && Math.abs(l.x - from.x) < 1.5 && !/[.!?:]\s*$/.test(last.text)
      const head = within ? 0 : level(l), caption = block?.kind === 'text' && CAPTION.test(block.lines[0]!.text) && !!last && (Math.abs(l.size - last.size) > 0.4 || (block.lines.length > 1 && gap > 1.2 * (block.lines[1]!.y - block.lines[0]!.y)))
      let item = head ? null : ITEM.exec(l.text)
      // (a number that only happens to be where the line starts)
      if (item?.[2] && !/^\(?[1a][.)]/.test(item[2]) && last && block?.kind === 'text' && gap > 0 && gap < leading * 1.2 && Math.abs(l.x - from.x) < 1.5) item = null
      const entry = labels.has(label(l) - 1) || labels.has(label(l) + 1) || (l.runs[0]!.shift === 1 && /^\s*[\d*†‡]{1,3}\s*$/.test(l.runs[0]!.text) && l.size < body * 0.95) || (CAPTION.test(l.text) && !(gap > 0 && gap < leading * 1.15 && block?.kind === 'text' && !CAPTION.test(block.lines[0]!.text) && Math.abs(l.size - last!.size) < 0.3)) // (of a list of references; a footnote; what's written under a figure)
      const over = last && Math.min(last.right, l.right) > Math.max(last.x, l.x) // (one under the other, at least in part)
      // (a few words in bold after the end of a sentence: what the next paragraph is about)
      const named = last && l.runs[0]!.bold && l.runs[0]!.text.trim().length > 3 && l.runs.some((r) => !r.bold && r.text.trim()) && !last.runs.at(-1)!.bold && /[.!?][)\]”"’\d]*\s*$/.test(last.text)
      const goesOn = last && block && over && !named && across.has(last) === across.has(l) && !item && !entry && gap > 0.5 * l.size && gap < leading * 1.4 * Math.max(1, l.size / body) && Math.abs(l.size - last.size) < 0.12 * l.size && !caption && (within || headOf === head)
        // (a line that ends early ends its paragraph, if the next is set in)
        && !(block.kind === 'text' && last.right < from.right - 4 * l.size && l.x > from.x + 0.8 * l.size)
        // (so does one that's as long as the others, at the end of a sentence, if only the next is set in)
        && !(block.kind === 'text' && /[.!?:][)\]”"’\d]*\s*$/.test(last.text) && l.x > from.x + 0.8 * l.size && l.x < from.x + 3.5 * l.size && last.x - from.x < 1.5 && (startsOver(l, ordered[at + 1]) || Math.abs(block.lines[0]!.x - l.x) < 1.5))
      if (goesOn) {
        const end = block.runs.at(-1)!
        // a word divided at the line's end is one again
        if (/[a-z]-$/.test(end.text) && /^[a-z]/.test(l.text)) end.text = end.text.slice(0, -1)
        else if (!/\s$/.test(end.text)) {
          if (end.shift) block.runs.push({ ...runs[0]!, text: ' ', shift: undefined })
          else end.text += ' '
        }
        for (const run of runs) {
          const at = block.runs.at(-1)!
          if (alike(at, run)) at.text += run.text
          else block.runs.push(run)
        }
        block.lines.push(l)
        from = { x: Math.min(from.x, l.x), right: Math.max(from.right, l.right) }
      } else {
        if (item && !marks) runs[0]!.text = runs[0]!.text.replace(ITEM, '')
        const lines = [l]
        blocks.push(head ? { kind: 'heading', level: head, runs, lines } : item ? { kind: 'item', ordered: !item[1], mark: item[0].trim(), runs, lines } : { kind: 'text', runs, lines })
        from = { x: l.x, right: l.right }
      }
      last = l
      headOf = head
    }
    return blocks.filter((b) => textOf(b.runs).trim())
  })
}

// ---- written out

export function toText(pages: Block[][]): string {
  return `${pages.map((blocks) => blocks.map((b) => (b.kind === 'item' ? '- ' : '') + textOf(b.runs).trim()).join('\n\n')).join('\n\n')}\n`
}

/** Runs with their bold and italic marked, spaces left outside of the marks */
const raised = (text: string, { shift }: Run) => (shift ? `<${shift > 0 ? 'sup' : 'sub'}>${text}</${shift > 0 ? 'sup' : 'sub'}>` : text)

function marked(runs: Run[], escape: (text: string) => string, mark: (text: string, run: Run) => string, around: (text: string, run: Run) => string) {
  return runs.map((run) => {
    const [, before = '', text = '', after = ''] = /^(\s*)([\s\S]*?)(\s*)$/.exec(run.text)!
    return before + (text && around(mark(escape(text), run), run)) + after
  }).join('').trim()
}

export function toMarkdown(pages: Block[][]): string {
  const escape = (text: string) => text.replace(/([\\`*_[\]<>])/g, '\\$1')
  const out: string[] = []
  for (const b of pages.flat()) {
    // (a heading is bold by itself)
    const text = marked(b.runs, escape, (s, { bold, italic }) => (b.kind === 'heading' ? s : `${bold ? '**' : ''}${italic ? '*' : ''}${s}${italic ? '*' : ''}${bold ? '**' : ''}`), raised)
    if (b.kind === 'heading') out.push(`\n${'#'.repeat(b.level)} ${text}\n`)
    else if (b.kind === 'item') out.push(`${b.ordered ? '1.' : '-'} ${text}`)
    else out.push(`\n${text.replace(/^(#{1,6}\s|[-+]\s|\d+[.)]\s)/, '\\$1')}\n`)
  }
  return `${out.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`
}

export function toHtml(pages: Block[][], title: string): string {
  const escape = (text: string) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
  const out: string[] = []
  let list: 'ul' | 'ol' | null = null
  const end = (next: typeof list) => {
    if (list === next) return
    if (list) out.push(`</${list}>`)
    if (next) out.push(`<${next}>`)
    list = next
  }
  for (const b of pages.flat()) {
    const text = marked(b.runs, escape, (s, { bold, italic }) => {
      const tilted = italic ? `<em>${s}</em>` : s
      return bold && b.kind !== 'heading' ? `<strong>${tilted}</strong>` : tilted
    }, raised)
    end(b.kind === 'item' ? (b.ordered ? 'ol' : 'ul') : null)
    out.push(b.kind === 'heading' ? `<h${b.level}>${text}</h${b.level}>` : b.kind === 'item' ? `<li>${text}</li>` : `<p>${text}</p>`)
  }
  end(null)
  return `<!doctype html>\n<html>\n<head>\n<meta charset="utf-8">\n<title>${escape(title)}</title>\n<style>body { max-width: 44rem; margin: 2rem auto; padding: 0 1rem; font: 1rem/1.6 system-ui, sans-serif; }</style>\n</head>\n<body>\n${out.join('\n')}\n</body>\n</html>\n`
}

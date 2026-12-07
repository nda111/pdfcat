// What a page's text is, worked out from where its pieces are and how big: lines, columns, paragraphs, headings. A PDF
// itself knows none of these. It's for pages of writing: tables come out as lines, and figures not at all.
import type { TextPiece } from './source'

/** `shift`: set higher (1) or lower (-1), and smaller */
export type Run = { text: string; bold: boolean; italic: boolean; shift?: 1 | -1 }
export type Line = { runs: Run[]; text: string; x: number; y: number; right: number; size: number; bold: boolean }
export type Block = { runs: Run[]; lines: Line[] } & ({ kind: 'heading'; level: number } | { kind: 'item'; ordered: boolean } | { kind: 'text' })

const textOf = (runs: Run[]) => runs.map((r) => r.text).join('')
const median = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0

const alike = (a: Run, b: Run) => a.bold === b.bold && a.italic === b.italic && a.shift === b.shift

/** Small pieces close to bigger ones, a little above or below them, put on the same baseline: as what's set high or low in that line */
function level(pieces: TextPiece[]): (TextPiece & { shift?: 1 | -1 })[] {
  type Piece = TextPiece & { shift?: 1 | -1 }
  const big = pieces.filter((p) => p.text.trim()), set = new Map<TextPiece, Piece>()
  for (const p of [...big].sort((a, b) => a.x - b.x)) {
    if (p.text.trim().length > 14) continue
    // (one more of those set high or low already)
    const before = [...set.keys()].findLast((q) => Math.abs(q.y - p.y) < 1 && Math.abs(q.size - p.size) < 0.6 && p.x - q.x - q.width < 0.5 * p.size && p.x > q.x)
    if (before) {
      const { y, size, shift } = set.get(before)!
      set.set(p, { ...p, y, size, shift })
      continue
    }
    const beside = big.filter((q) => q !== p && p.size < q.size * 0.82 && Math.abs(q.y - p.y) < q.size * 0.75 && p.x - (q.x + q.width) < q.size * 0.9 && q.x - (p.x + p.width) < q.size * 0.3)
      .sort((a, b) => Math.abs(p.x - a.x - a.width) - Math.abs(p.x - b.x - b.width))[0]
    if (!beside) continue
    const off = beside.y - p.y
    set.set(p, { ...p, y: beside.y, size: beside.size, shift: off > beside.size * 0.12 ? 1 : off < -beside.size * 0.08 ? -1 : undefined })
  }
  return pieces.map((p) => set.get(p) ?? p)
}

/** Pieces on one baseline, close by, as a line; those far apart (`apart` times as far as letters are high: two columns, a table's cells) are lines of their own */
export function linesOf(pieces: TextPiece[], apart = 1.3): Line[] {
  const lines: Line[] = []
  for (const p of level(pieces.filter((p) => Math.abs(p.angle) < 5 && p.text)).sort((a, b) => (Math.abs(a.y - b.y) < 1 ? a.x - b.x : a.y - b.y))) {
    const blank = !p.text.trim(), run: Run = { text: p.text, bold: p.bold, italic: p.italic, shift: p.shift }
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

/** Lines in the order they're read: column by column, between lines that run across them */
export function inOrder(lines: Line[]): Line[] {
  const down = [...lines].sort((a, b) => a.y - b.y || a.x - b.x)
  if (lines.length < 6) return down
  const left = Math.min(...lines.map((l) => l.x)), right = Math.max(...lines.map((l) => l.right))
  // the gutter: a place in the middle part that few lines cross, with plenty on both sides
  let gutter: number | null = null, least = 0.2
  for (let x = left + (right - left) * 0.25; x < left + (right - left) * 0.75; x += 3) {
    const crossing = lines.filter((l) => l.x < x - 3 && l.right > x + 3).length / lines.length
    const before = lines.filter((l) => l.right <= x + 3).length / lines.length, after = lines.filter((l) => l.x >= x - 3).length / lines.length
    if (crossing < least && before > 0.25 && after > 0.25) [gutter, least] = [x, crossing]
  }
  if (gutter === null) return down
  const out: Line[] = []
  let first: Line[] = [], second: Line[] = []
  const flush = () => {
    out.push(...inOrder(first), ...inOrder(second))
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

/** Takes out what's at the top or bottom of page after page: running titles, page numbers */
function withoutRunning(pages: { lines: Line[]; height: number }[]): Line[][] {
  const plain = (l: Line) => l.text.trim().replace(/\d+/g, '#')
  const edge = (l: Line, height: number) => l.y < height * 0.08 || l.y > height * 0.93
  const seen = new Map<string, number>()
  for (const { lines, height } of pages) for (const text of new Set(lines.filter((l) => edge(l, height)).map(plain))) seen.set(text, (seen.get(text) ?? 0) + 1)
  const often = Math.max(2, pages.length / 3)
  return pages.map(({ lines, height }) => lines.filter((l) => !edge(l, height) || (!/^[-–\s]*#[-–\s]*$/.test(plain(l)) && (seen.get(plain(l)) ?? 0) < often)))
}

const ITEM = /^\s*(?:([•◦▪‣●○■□·∙*]|[-–—](?=\s))|(\(?\d{1,3}[.)]|\(?[a-z][.)])(?=\s))\s*/

/** `all`: with running titles and page numbers; `marks`: items keep what they start with */
export function blocksOf(pages: { pieces: TextPiece[]; height: number }[], { all: everything = false, marks = false } = {}): Block[][] {
  const read = pages.map(({ pieces, height }) => ({ lines: linesOf(pieces), height }))
  const all = everything ? read.map((p) => p.lines) : withoutRunning(read)
  // The size most is written in is the body's; bigger ones are headings, the biggest first
  const weight = new Map<number, number>()
  for (const l of all.flat()) weight.set(Math.round(l.size * 2) / 2, (weight.get(Math.round(l.size * 2) / 2) ?? 0) + l.text.length)
  const body = [...weight].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 10
  const bigger = [...weight.keys()].filter((s) => s > body * 1.12).sort((a, b) => b - a).slice(0, 5)
  const level = (l: Line) => {
    const at = bigger.findIndex((s) => l.size >= s - 0.3)
    if (at >= 0 && l.text.trim().length < 200) return at + 1
    return l.bold && l.text.trim().length < 90 && l.size >= body - 0.3 && !/[.,;:]$/.test(l.text.trim()) ? Math.min(6, bigger.length + 1) : 0
  }

  return all.map((lines) => {
    const ordered = inOrder(lines), blocks: Block[] = []
    const leading = median(ordered.slice(1).map((l, i) => l.y - ordered[i]!.y).filter((d) => d > 0 && d < body * 2.5)) || body * 1.2
    let last: Line | null = null, from = { x: 0, right: 0 }
    for (const l of ordered) {
      const runs = l.runs.map((r) => ({ ...r })), head = level(l), item = head ? null : ITEM.exec(l.text), block = blocks.at(-1)
      const gap = last ? l.y - last.y : Infinity
      const entry = /^\s*\[\d{1,3}\]\s/.test(l.text) // (of a list of references)
      const over = last && Math.min(last.right, l.right) > Math.max(last.x, l.x) // (one under the other, at least in part)
      const goesOn = last && block && over && !item && !entry && gap > 0.5 * l.size && gap < leading * 1.4 * Math.max(1, l.size / body) && Math.abs(l.size - last.size) < 0.12 * l.size && level(last) === head
        // (a line that ends early ends its paragraph, if the next is set in)
        && !(block.kind === 'text' && last.right < from.right - 4 * l.size && l.x > from.x + 0.8 * l.size)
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
        blocks.push(head ? { kind: 'heading', level: head, runs, lines } : item ? { kind: 'item', ordered: !item[1], runs, lines } : { kind: 'text', runs, lines })
        from = { x: l.x, right: l.right }
      }
      last = l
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

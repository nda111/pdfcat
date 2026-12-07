// What's on a page besides its running text: tables, figures, formulas, rules. Worked out from its lines and shapes, its
// pictures, and where its text stands.
import { CAPTION, columnsOf, linesOf, rowsOf, spanOf, type Line } from './layout'
import type { Box, Shape } from './shapes'
import type { TextPiece } from './source'

export type Cell = { lines: Line[]; span: number; fill?: string; top: boolean; bottom: boolean; left: boolean; right: boolean }
export type Region = { box: Box } & ({ kind: 'picture' } | { kind: 'rule' } | { kind: 'table'; widths: number[]; rows: { cells: Cell[]; height: number }[] })

type Rule = { from: number; to: number; at: number }
const within = (x: number, y: number, b: Box, slack = 0) => x >= b.x0 - slack && x <= b.x1 + slack && y >= b.y0 - slack && y <= b.y1 + slack
const boxOf = (l: { x: number; y: number; right: number; size: number }): Box => ({ x0: l.x, x1: l.right, y0: l.y - l.size * 0.8, y1: l.y + l.size * 0.25 })
/** (turned as it is) */
export function pieceBox(p: TextPiece): Box {
  if (Math.abs(p.angle) < 5) return boxOf({ ...p, right: p.x + p.width })
  const a = (p.angle * Math.PI) / 180, on = [Math.cos(a) * p.width, Math.sin(a) * p.width] as const, up = [Math.sin(a) * p.size, -Math.cos(a) * p.size] as const
  const xs = [0, 1].flatMap((i) => [0.8, -0.25].map((j) => p.x + i * on[0] + j * up[0])), ys = [0, 1].flatMap((i) => [0.8, -0.25].map((j) => p.y + i * on[1] + j * up[1]))
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }
}
const join = (a: Box, b: Box): Box => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) })
const near = (a: Box, b: Box, by = 0) => a.x0 - by < b.x1 && b.x0 - by < a.x1 && a.y0 - by < b.y1 && b.y0 - by < a.y1
const middle = (b: Box) => [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2] as const

/** Lines across and down, areas filled, and everything else that's drawn */
function sorted(shapes: Shape[]) {
  const across: Rule[] = [], down: Rule[] = [], fills: { box: Box; color: string }[] = [], art: Box[] = []
  for (const { steps, box, fill, stroke } of shapes) {
    const w = box.x1 - box.x0, h = box.y1 - box.y0
    if (fill === '#ffffff' && !stroke) continue // (paper)
    if (h <= 2.5 && w >= 12) across.push({ from: box.x0, to: box.x1, at: (box.y0 + box.y1) / 2 })
    else if (w <= 2.5 && h >= 6) down.push({ from: box.y0, to: box.y1, at: (box.x0 + box.x1) / 2 })
    else {
      const sides: [number, number, number, number][] = []
      let start: [number, number] = [0, 0], last = start, straight = true
      for (const s of steps) {
        const to = s.closes ? start : s.to!
        if (s.starts) start = to
        else if (s.curve || (Math.abs(to[0] - last[0]) > 0.6 && Math.abs(to[1] - last[1]) > 0.6)) straight = false
        else if (to !== last) sides.push([last[0], last[1], to[0], to[1]])
        last = to
      }
      if (!straight) {
        art.push(box)
        continue
      }
      if (fill && fill !== '#ffffff') fills.push({ box, color: fill })
      if (stroke) for (const [x0, y0, x1, y1] of sides) {
        if (Math.abs(x1 - x0) > 6) across.push({ from: Math.min(x0, x1), to: Math.max(x0, x1), at: y0 })
        else if (Math.abs(y1 - y0) > 6) down.push({ from: Math.min(y0, y1), to: Math.max(y0, y1), at: x0 })
      }
    }
  }
  return { across: whole(across), down: whole(down), fills, art }
}

/** Rules drawn bit by bit (cell by cell), as one */
function whole(rules: Rule[]): Rule[] {
  const out: Rule[] = []
  for (const r of [...rules].sort((a, b) => a.at - b.at || a.from - b.from)) {
    const before = out.findLast((o) => Math.abs(o.at - r.at) < 0.8 && r.from <= o.to + 1.5 && r.to >= o.from - 1.5)
    if (before) Object.assign(before, { from: Math.min(before.from, r.from), to: Math.max(before.to, r.to) })
    else out.push({ ...r })
  }
  return out
}

/** Rows of cells: several pieces in each, none of them running on over most of it */
const tabular = (rows: Line[][], width: number) => rows.filter((row) => row.length > 1 && row.every((l) => l.right - l.x < width * 0.62)).length

const BRACKETS = /cmex|mtex|txex|pxex/i // (big ones, put together from bits)

function tableIn(box: Box, pieces: TextPiece[], { across, down, fills }: ReturnType<typeof sorted>, least = 2): Region | null {
  const inside = pieces.filter((p) => within(p.x + p.width / 2, p.y - p.size * 0.3, box, 1)), lines = linesOf(inside, 0.5) // (narrow columns may be this close)
  const rules = across.filter((r) => r.at > box.y0 - 2 && r.at < box.y1 + 2 && r.to > box.x0 && r.from < box.x1), posts = down.filter((r) => r.at > box.x0 - 2 && r.at < box.x1 + 2 && r.to > box.y0 && r.from < box.y1)
  const full = rules.filter((r) => r.to - r.from > (box.x1 - box.x0) * 0.9).map((r) => r.at).sort((a, b) => a - b)
  if (inside.filter((p) => BRACKETS.test(p.font)).length > 2) return { kind: 'picture', box: { x0: box.x0 - 1, y0: box.y0 - 1, x1: box.x1 + 1, y1: box.y1 + 1 } } // (formulas in its cells)
  let rows = rowsOf(lines), bands: [number, number][] = []
  // (boxed in, a row is what's between two rules, however many lines that has; else each line is one)
  const between = full.slice(1).map((y, i): [number, number] => [full[i]!, y]).filter(([a, b]) => b - a > 4)
  const lists = between.some(([a, b]) => { const there = rows.filter((r) => r[0]!.y > a && r[0]!.y <= b + 1); return there.length > 1 && there.every((r) => r.length > 1) })
  const boxed = posts.length > 1 && full.length > 2 && !lists
  if (boxed) {
    bands = between
    rows = bands.map(([a, b]) => lines.filter((l) => l.y > a && l.y <= b + 1).sort((p, q) => p.y - q.y || p.x - q.x))
  } else bands = rows.map((row, i): [number, number] => {
    const top = Math.min(...row.map((l) => l.y - l.size)), next = rows[i + 1]
    return [i ? top : box.y0, next ? Math.min(...next.map((l) => l.y - l.size)) : box.y1]
  })
  if (rows.length < least) return null
  let columns = boxed ? [] : columnsOf(rows)
  if (boxed) {
    const xs = [...new Set([box.x0, ...posts.map((p) => p.at).sort((a, b) => a - b), box.x1])].filter((x, i, list) => !i || x - list[i - 1]! > 4)
    columns = xs.slice(1).map((right, i) => ({ x: xs[i]!, right }))
  }
  if (columns.length < 2) return null
  // the columns' edges: halfway between one's text and the next's
  const edges = boxed ? [columns[0]!.x, ...columns.map((c) => c.right)] : [box.x0, ...columns.slice(1).map((c, i) => (columns[i]!.right + c.x) / 2), box.x1]
  const has = (list: Rule[], at: number, from: number, to: number) => list.some((r) => Math.abs(r.at - at) < 3.5 && r.from < from + (to - from) * 0.3 && r.to > to - (to - from) * 0.3)
  const made = rows.map((row, i) => {
    const [top, bottom] = bands[i]!, cells: Cell[] = []
    for (let c = 0; c < columns.length; ) {
      const mine = row.filter((l) => spanOf(l, columns).at === c)
      let span = Math.max(1, ...mine.map((l) => spanOf(l, columns).span))
      while (c + span > columns.length) span--
      const from = edges[c]!, to = edges[c + span]!, x = (from + to) / 2, y = (top + bottom) / 2
      const fill = fills.findLast((f) => within(x, y, f.box))?.color
      const line = (edge: number, next: boolean) => rules.some((r) => r.from < from + (to - from) * 0.4 && r.to > to - (to - from) * 0.4 && (boxed ? Math.abs(r.at - edge) < 2 : next ? r.at > (row[0]?.y ?? y) && r.at < (rows[i + 1]?.[0] ? rows[i + 1]![0]!.y - rows[i + 1]![0]!.size * 0.5 : box.y1 + 3) : i === 0 && r.at < (row[0]?.y ?? y)))
      cells.push({ lines: mine, span, fill, top: line(top, false), bottom: line(bottom, true), left: has(posts, from, top, bottom), right: has(posts, to, top, bottom) })
      c += span
    }
    return { cells, height: bottom - top }
  })
  return { kind: 'table', box, widths: edges.slice(1).map((e, i) => e - edges[i]!), rows: made }
}

const MATH = /cmmi|cmsy|cmex|msam|msbm|eufm|stix.*(math|ital)|mathematicalpi|mtmi|mtsy|cambriamath|xits|rsfs|txsy|pxsy|txmi|txex/i

/** A page's lines, and which of them are its running text: paragraphs about as wide as their column, headings and other lines that start where those do, captions */
function writing(pieces: TextPiece[], size: { width: number }) {
  const lines = linesOf(pieces, 1), weight = new Map<number, number>(), round = (v: number) => Math.round(v * 2) / 2
  const long = lines.filter((l) => l.text.trim().length > 35 && / /.test(l.text.trim()) && l.right - l.x > 120)
  for (const l of long) weight.set(round(l.size), (weight.get(round(l.size)) ?? 0) + l.text.length)
  const body = [...weight].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 10
  const set = long.filter((l) => l.size > body - 1.3), column = [...set].map((l) => l.right - l.x).sort((a, b) => a - b)[Math.floor(set.length / 2)] ?? size.width
  const edges = set.filter((l) => l.right - l.x > column * 0.75), running = new Set(lines.filter((l) => CAPTION.test(l.text)))
  for (const l of edges) if (edges.filter((o) => Math.abs(o.x - l.x) < 1.5).length > 1) running.add(l)
  for (const l of lines) if (l.size > body - 0.4 && l.text.trim().length > 9 && edges.filter((o) => Math.abs(o.x - l.x) < 1.5).length > 2) running.add(l)
  // (and what goes on from those, or comes right before them, set as they are)
  for (let more = true; more; ) {
    more = false
    for (const l of lines) {
      if (running.has(l) || ![...running].some((o) => Math.abs(o.size - l.size) < 1.2 && Math.abs(o.y - l.y) < 1.5 * l.size && Math.abs(o.y - l.y) > 0.5 * l.size && Math.abs(o.x - l.x) < 1.5)) continue
      running.add(l)
      more = true
    }
  }
  return { lines, running, body, column }
}

/** The regions of a page, and the pieces of text that are in none (`bits`: small things that belong to a drawing only if they're by one) */
export function regionsOf(pieces: TextPiece[], shapes: Shape[], images: Box[], size: { width: number; height: number }, others: Box[] = [], bits: Box[] = []): { regions: Region[]; rest: TextPiece[] } {
  const parts = sorted(shapes), regions: Region[] = []
  // (rules are seldom among the others, backgrounds often)
  const onPage = [...writing(pieces, size).running].map(boxOf)
  const framed = (b: Box, lines: number) => onPage.filter((t) => within(...middle(t), b)).length >= lines
  parts.art = [...parts.art.filter((b) => !framed(b, 3)), ...others.filter((b) => !framed(b, 1))]
  let rest = pieces
  const take = (region: Region) => {
    regions.push(region)
    rest = rest.filter((p) => !within(...middle(pieceBox(p)), region.box, 0.5))
  }
  const used = (b: Box) => regions.some((r) => within(...middle(b), r.box, 2))

  // (where a lot is drawn close together: rules among that are part of it)
  let busy: { box: Box; count: number }[] = []
  for (const box of [...parts.art, ...images]) {
    const close = busy.filter((g) => near(g.box, box, 9))
    busy = [...busy.filter((g) => !close.includes(g)), close.reduce((a, b) => ({ box: join(a.box, b.box), count: a.count + b.count }), { box, count: 1 })]
  }

  /** Whether it's under or within something that's drawn: no table is */
  const behind = (b: Box) => [...parts.art, ...images].reduce((sum, a) => sum + Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0)), 0) > 0.3 * (b.x1 - b.x0) * (b.y1 - b.y0)

  // ---- tables: between rules of the same length, one under another
  const left = new Set(parts.across.filter((r) => r.to - r.from > 40))
  for (const first of [...left].sort((a, b) => a.at - b.at)) {
    if (!left.has(first)) continue
    const same = [...left].filter((r) => Math.abs(r.from - first.from) < 4 && Math.abs(r.to - first.to) < 4 && r.at >= first.at).sort((a, b) => a.at - b.at), width = first.to - first.from
    let end: Rule | null = null, rows = 0
    for (let i = 1; i < same.length; i++) {
      const [a, b] = [same[i - 1]!, same[i]!], band = pieces.filter((p) => p.y > a.at && p.y < b.at + 1 && p.x + p.width / 2 > first.from && p.x + p.width / 2 < first.to)
      const lines = rowsOf(linesOf(band, 0.75)), cells = tabular(lines, width), boxed = parts.down.some((d) => d.at > first.from + 8 && d.at < first.to - 8 && d.from < (a.at + b.at) / 2 && d.to > (a.at + b.at) / 2)
      if (!lines.length && b.at - a.at > 6) break // (the rule under the page's title, far above)
      if (lines.length && !boxed && cells < Math.max(1, lines.length * 0.45) && !(lines.length === 1 && end)) break
      rows += lines.length
      if (cells || boxed) end = b
    }
    if (!end || rows < 2) continue
    const box = { x0: first.from, x1: first.to, y0: first.at, y1: end.at }
    // (the lines behind a chart are like that too: with bars and curves among them)
    if (behind(box) || busy.some((g) => g.count > 4 && near(g.box, box, -2)) || parts.art.filter((a) => within(...middle(a), box)).length > 2 || images.some((i) => within(...middle(i), box) && i.x1 - i.x0 > width * 0.4)) continue
    if (parts.fills.filter((f) => within(...middle(f.box), box) && !pieces.some((p) => p.text.trim() && near(pieceBox(p), f.box))).length > 2) continue
    const table = tableIn(box, pieces, parts)
    if (!table) continue
    take(table)
    for (const r of left) if (r.at > box.y0 - 1 && r.at < box.y1 + 1 && r.from > box.x0 - 5 && r.to < box.x1 + 5) left.delete(r)
  }

  // ---- figures: what's drawn close together, with the words in it and beside it
  const big = (b: Box) => b.x1 - b.x0 > size.width * 0.85 && b.y1 - b.y0 > size.height * 0.85 // (the page's background)
  const writtenOn = (b: Box) => rest.filter((p) => p.text.trim().length > 1 && within(p.x + p.width / 2, p.y - p.size * 0.3, b)).reduce((n, p) => n + p.width * p.size, 0) / ((b.x1 - b.x0) * (b.y1 - b.y0))
  const drawn = [
    ...images.filter((b) => !big(b) && (b.x1 - b.x0 > 8 || b.y1 - b.y0 > 8)).map((box) => ({ box, weight: 9 })), ...parts.art.filter((b) => !big(b)).map((box) => ({ box, weight: 2 })),
    // (a filled area with writing all over it is only its background)
    ...parts.fills.filter((f) => !big(f.box) && writtenOn(f.box) < 0.25).map(({ box }) => ({ box, weight: 1 })),
    ...parts.down.map((r) => ({ box: { x0: r.at, x1: r.at, y0: r.from, y1: r.to }, weight: 1 })), ...parts.across.map((r) => ({ box: { x0: r.from, x1: r.to, y0: r.at, y1: r.at }, weight: 0 })),
    ...bits.map((box) => ({ box, weight: 0 })),
  ].filter((d) => !used(d.box))
  let groups: { box: Box; weight: number }[] = []
  for (const d of drawn) {
    const close = groups.filter((g) => near(g.box, d.box, 7))
    groups = [...groups.filter((g) => !close.includes(g)), close.reduce((a, b) => ({ box: join(a.box, b.box), weight: a.weight + b.weight }), d)]
  }
  for (let merged = true; merged; ) {
    merged = false
    for (const a of groups) {
      // (side by side they're one figure; not so across the gap between the page's columns, where writing goes on above or below)
      const b = groups.find((g) => {
        if (g === a || g.weight < 2 || a.weight < 2) return false
        if (near(a.box, g.box, 7)) return true
        const shared = Math.min(a.box.y1, g.box.y1) - Math.max(a.box.y0, g.box.y0), gap = Math.max(a.box.x0, g.box.x0) - Math.min(a.box.x1, g.box.x1)
        return shared > 0.5 * Math.min(a.box.y1 - a.box.y0, g.box.y1 - g.box.y0) && gap < 60 && !(Math.min(a.box.x1, g.box.x1) < size.width / 2 + 4 && Math.max(a.box.x0, g.box.x0) > size.width / 2 - 4 && Math.max(a.box.x1, g.box.x1) - Math.min(a.box.x0, g.box.x0) > size.width * 0.6 && gap > 10 && rest.filter((p) => p.x < size.width / 2 - 10 && p.x + p.width > size.width / 2 + 10).length < 3)
      })
      if (!b) continue
      groups = [...groups.filter((g) => g !== a && g !== b), { box: join(a.box, b.box), weight: a.weight + b.weight }]
      merged = true
      break
    }
  }
  // Its words are in it, all of them, not among the writing: what stands on it, at its edges and between it and its caption. What
  // runs on over the page is never one of them.
  const { lines, running, body: usual, column } = writing(rest, size), sideways = rest.filter((p) => Math.abs(p.angle) >= 5 && p.text.trim()).map((p) => ({ p, box: pieceBox(p) }))
  const wide = (b: Box) => b.x1 - b.x0, high = (b: Box) => b.y1 - b.y0, over = (a: Box, b: Box) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)
  const labels = lines.filter((l) => !running.has(l)).map((line) => ({ line, box: boxOf(line) })), text = [...running].map(boxOf), captions = lines.filter((l) => CAPTION.test(l.text)).map(boxOf)
  /** Whether they could be one, without taking in writing that neither has */
  const free = (a: Box, b: Box) => { const both = join(a, b); return !text.some((t) => within(...middle(t), both) && !within(...middle(t), a) && !within(...middle(t), b)) }
  // (in a scan, a drawing's straight lines and unread words are by themselves)
  const strays = bits.length ? groups.filter((g) => g.weight < 2 && !text.some((t) => near(t, g.box)) && !used(g.box)).map((g) => g.box) : []
  const holds = (a: Box, b: Box) => within(b.x0, b.y0, a) && within(b.x1, b.y1, a)
  function withWords(first: Box): Box {
    let box = first
    const small = Math.max(wide(first), high(first)) < 40 // (a sign within the writing, say)
    for (let before: Box | null = null; before !== box; ) {
      before = box
      const caption = captions.filter((c) => c.y0 > box.y1 - 4 && c.y0 < box.y1 + 90 && over(c, box) > 0).sort((a, b) => a.y0 - b.y0)[0]
      const below = caption && !small && free(box, { ...box, y1: caption.y0 - 1 }) ? caption.y0 : 0
      for (const { line: l, box: b } of labels) {
        if (holds(box, b)) continue
        const inside = within(...middle(b), box), edge = l.y < size.height * 0.08 || l.y > size.height * 0.93
        // (as big as the writing, it has to be closer, unless it's short, or right over or under the middle)
        const by = small ? 0 : Math.abs(l.size - usual) < 0.4 && wide(b) > 0.3 * column && Math.abs(middle(b)[0] - middle(box)[0]) > 6 ? 5 : Math.max(12, l.size + 2)
        if (inside || (!edge && !small && free(box, b) && ((b.y0 > box.y1 - 4 && b.y1 < below + 2 && over(b, box) > 0.5 * wide(b)) || (near(box, b, by) && l.size < Math.max(usual * 1.15, 11) && wide(b) < 1.1 * Math.max(60, wide(first)) && l.text.trim().length < 90)))) box = join(box, b)
      }
      for (const b of strays) if (!holds(box, b) && !small && free(box, b) && near(box, b, b.y0 > box.y0 - 12 && b.y1 < box.y1 + 12 ? 32 : 12)) box = join(box, b)
      for (const { p, box: b } of sideways) if (!holds(box, b) && near(box, b, small ? 0 : p.size * 1.5 + 2) && high(b) < Math.max(40, 1.6 * high(first)) && free(box, b)) box = join(box, b)
    }
    return box
  }
  // (a frame around paragraphs is none)
  const frame = (b: Box) => framed(b, 3) && ![...parts.art, ...images].some((a) => within(...middle(a), b))
  let figures = groups.filter(({ box: b, weight }) => weight >= 2 && wide(b) >= 10 && high(b) >= 8 && !used(b) && !frame(b)).map((g) => withWords(g.box))
  // (words in rows between two of them, which looked like a table; in a scan, boxes with words in them do that beside one too)
  for (const t of regions.filter((r) => r.kind === 'table')) {
    const by = figures.filter((f) => over(f, t.box) > 0.5 * wide(t.box)), above = by.find((f) => Math.abs(t.box.y0 - f.y1) < 8), below = by.find((f) => Math.abs(f.y0 - t.box.y1) < 8)
    const beside = bits.length && !lines.some((l) => /^\s*(table|표)\s*\d/i.test(l.text) && near(boxOf(l), t.box, 24)) ? figures.find((f) => t.box.y0 > f.y0 - 12 && t.box.y1 < f.y1 + 12 && near(f, t.box, 32) && free(f, t.box)) : undefined
    const parts = above && below ? [above, below] : beside ? [beside] : []
    if (!parts.length) continue
    regions.splice(regions.indexOf(t), 1)
    figures = [...figures.filter((f) => !parts.includes(f)), withWords(parts.reduce(join, t.box))]
  }
  // (what they have come to share, or only words stand between, is one)
  for (let merged = true; merged; ) {
    merged = false
    for (const a of figures) {
      const b = figures.find((f) => f !== a && (near(a, f, 2) || (over(a, f) > 0.5 * Math.min(wide(a), wide(f)) && Math.min(high(a), high(f)) > 14 && near(a, f, 16) && free(a, f))))
      if (!b) continue
      figures = [...figures.filter((f) => f !== a && f !== b), withWords(join(a, b))]
      merged = true
      break
    }
  }
  for (let box of figures) {
    // (what looked like a table in it is part of it)
    for (const t of regions.filter((r) => r.kind === 'table' && over(r.box, box) > 0 && over(r.box, box) * (Math.min(r.box.y1, box.y1) - Math.max(r.box.y0, box.y0)) > 0.6 * wide(r.box) * high(r.box))) {
      regions.splice(regions.indexOf(t), 1)
      box = join(box, t.box)
    }
    take({ kind: 'picture', box: { x0: Math.max(0, box.x0 - 2), y0: Math.max(0, box.y0 - 2), x1: Math.min(size.width, box.x1 + 2), y1: Math.min(size.height, box.y1 + 2) } })
  }

  // ---- formulas on lines of their own: letters in an order only their places tell
  const body = linesOf(rest), starts = new Map<number, number>()
  for (const l of body) if (l.right - l.x > 120) starts.set(Math.round(l.x), (starts.get(Math.round(l.x)) ?? 0) + 1)
  const edges = [...starts].filter(([, n]) => n > 3).map(([x]) => x)
  const loose = new Map<Line, boolean>()
  const formula = body.filter((l) => {
    const mine = rest.filter((p) => p.text.trim() && Math.abs(p.y - l.y) < l.size * 0.9 && p.x >= l.x - 1 && p.x + p.width <= l.right + 1), letters = mine.reduce((n, p) => n + p.text.trim().length, 0)
    const math = mine.filter((p) => MATH.test(p.font)).reduce((n, p) => n + p.text.trim().length, 0), words = (mine.filter((p) => !MATH.test(p.font)).map((p) => p.text).join(' ').match(/[A-Za-z가-힣]{3,}/g) ?? []).length
    // (not if writing goes on beside it: a line of that, with a wide gap in it)
    const goesOn = body.some((o) => o !== l && Math.abs(o.y - l.y) < 0.9 * Math.max(o.size, l.size) && /[a-z가-힣]{2,} .*[a-z가-힣]{2,}/i.test(o.text) && Math.max(o.x - l.right, l.x - o.right) > -3 && Math.max(o.x - l.right, l.x - o.right) < 4 * Math.max(o.size, l.size))
    loose.set(l, letters > 0 && words < 5 && !goesOn && !edges.some((x) => Math.abs(x - l.x) < 4))
    return loose.get(l)! && math / letters > 0.3
  })
  // (and those right above or below, though they're mostly names)
  for (let more = true; more; ) {
    const next = body.filter((l) => loose.get(l) && !formula.includes(l) && /=/.test(l.text) && formula.some((f) => Math.abs(f.y - l.y) < 2.2 * l.size))
    formula.push(...next)
    more = next.length > 0
  }
  let sums: Box[] = []
  for (const l of formula) {
    let box = boxOf(l)
    const close = sums.filter((s) => near(s, { ...box, x0: box.x0 - 60, x1: box.x1 + 60 }, l.size * 0.45))
    box = close.reduce(join, box)
    sums = [...sums.filter((s) => !close.includes(s)), box]
  }
  const grown: Box[] = []
  for (let box of sums) {
    // (with what stands above and below in it, and its number at the side)
    const column = body.filter((l) => l.right - l.x > 120 && l.x < box.x1 && l.right > box.x0), to = Math.max(box.x1, ...column.map((l) => l.right)), from = Math.min(box.x0, ...column.map((l) => l.x))
    for (let round = 0; round < 2; round++) for (const p of rest) {
      const b = pieceBox(p)
      if (p.text.trim() && p.width < 60 && b.x0 > from - 1 && b.x1 < to + 2 && b.y0 < box.y1 - 1 && b.y1 > box.y0 + 1) box = join(box, b)
    }
    // (what it shares with another, they're one)
    for (let i = grown.length - 1; i >= 0; i--) if (near(grown[i]!, box, 1)) box = join(box, grown.splice(i, 1)[0]!)
    grown.push(box)
  }
  for (const box of grown) if (box.x1 - box.x0 > 14) take({ kind: 'picture', box: { x0: box.x0 - 1.5, x1: box.x1 + 1.5, y0: box.y0 - 2, y1: box.y1 + 2 } })

  // ---- things side by side without rules (the names over a paper, say): a table all the same
  let group: Line[][] = []
  const end = () => {
    if (group.length) {
      const box = group.flat().map(boxOf).reduce(join), table = behind(box) ? null : tableIn(box, rest, { ...parts, across: [], down: [] }, 1)
      if (table) take(table)
    }
    group = []
  }
  for (const row of rowsOf(linesOf(rest))) {
    const apart = row.length > 2 && row.every((l) => l.right - l.x < size.width * 0.28)
    if (!apart || (group.length && row[0]!.y - group.at(-1)![0]!.y > 2.5 * row[0]!.size)) end()
    if (apart) group.push(row)
  }
  end()

  // ---- rules by themselves (not those under words, nor those under the page's running title)
  for (const r of left) {
    const box = { x0: r.from, x1: r.to, y0: r.at - 0.5, y1: r.at + 0.5 }
    if (r.to - r.from > 60 && r.at > size.height * 0.08 && r.at < size.height * 0.94 && !used(box) && !underlined(rest, r)) regions.push({ kind: 'rule', box })
  }
  return { regions, rest }
}

const underlined = (pieces: TextPiece[], r: Rule) => pieces.some((p) => p.text.trim() && r.at > p.y && r.at - p.y < p.size * 0.35 && p.x < r.to && p.x + p.width > r.from)
/** Those with a rule right under them */
export function underlinedOf(pieces: TextPiece[], shapes: Shape[]): Set<TextPiece> {
  const { across } = sorted(shapes)
  return new Set(pieces.filter((p) => p.text.trim() && across.some((r) => r.at > p.y && r.at - p.y < p.size * 0.3 && r.from < p.x + p.width * 0.1 && r.to > p.x + p.width * 0.9 && r.to - r.from < 4 * p.width + 200)))
}

/** Numbers beside the lines (as manuscripts to be reviewed have): in a column at the page's edge, one after another */
export function lineNumbers(pieces: TextPiece[], size: { width: number }): { numbers: Set<TextPiece>; first: number; step: number } | null {
  const numbers = new Set<TextPiece>()
  let first = Infinity, step = 1
  const single = pieces.filter((p) => /^\s*\d{1,4}\s*$/.test(p.text) && (p.x + p.width < size.width * 0.16 || p.x > size.width * 0.84))
  for (const side of [single.filter((p) => p.x < size.width / 2), single.filter((p) => p.x > size.width / 2)]) {
    const down = side.sort((a, b) => a.y - b.y), steps = down.slice(1).map((p, i) => Number(p.text) - Number(down[i]!.text)), usual = [...steps].sort((a, b) => a - b)[Math.floor(steps.length / 2)]
    if (down.length < 6 || !usual || usual < 1 || usual > 10 || steps.filter((s) => s === usual).length < steps.length * 0.8) continue
    for (const p of down) numbers.add(p)
    first = Math.min(first, Number(down[0]!.text))
    step = usual
  }
  return numbers.size ? { numbers, first, step } : null
}

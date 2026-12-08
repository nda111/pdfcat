// What a link within a document leads to, to be shown without going there: a figure or table with its caption, a formula, or
// the writing at that place
import { CAPTION, gutterOf, linesOf, type Line } from './layout'
import { regionsOf } from './regions'
import { shapesOf, type Box } from './shapes'
import { whereTo } from './lost'
import { getPage, pageText, type Source } from './source'

/** A part of a page (0 to 1) */
export type Place = { index: number; left: number; top: number; width: number; height: number }

const known = new WeakMap<Source, Map<string, Promise<Place | null>>>()
export function placeOf(source: Source, dest: unknown): Promise<Place | null> {
  let places = known.get(source)
  if (!places) known.set(source, (places = new Map()))
  const key = JSON.stringify(dest) ?? ''
  if (!places.has(key)) places.set(key, find(source, dest))
  return places.get(key)!
}

const boxOf = (l: Line): Box => ({ x0: l.x, x1: l.right, y0: l.y - l.size, y1: l.y + l.size * 0.3 })
const join = (a: Box, b: Box): Box => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) })
const beside = (a: Box, b: Box) => Math.min(a.x1, b.x1) > Math.max(a.x0, b.x0)
const across = (a: Box, b: Box) => Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0)

async function find(source: Source, dest: unknown): Promise<Place | null> {
  const to = await whereTo(source, dest)
  if (!to) return null
  const { index } = to, size = source.sizes[index]!, pieces = await pageText(source, index)
  const { shapes, images, others } = await shapesOf(await getPage(source, index), 0)
  const { regions } = regionsOf(pieces, shapes, images, size, others), solid = regions.filter((r) => r.kind !== 'rule').map((r) => r.box)
  const lines = linesOf(pieces), y = to.down * size.height, name = typeof dest === 'string' ? dest : ''
  // (columns, unless much of the writing goes on across the gap)
  const between = gutterOf(lines), long = lines.filter((l) => l.right - l.x > size.width * 0.25)
  const gutter = between && long.filter((l) => l.x < between - 5 && l.right > between + 5).length < long.length * 0.3 ? between : null
  const half = (b: Box): Box => {
    const right = gutter && b.x0 > gutter - 12
    return { x0: right ? gutter : 0, x1: gutter && !right && b.x1 < gutter + 12 ? gutter : size.width, y0: 0, y1: size.height }
  }
  // (a place at the page's left edge may be for either)
  const told = to.x !== null && to.x > size.width * 0.03, page: Box = { x0: 0, x1: size.width, y0: 0, y1: size.height }
  const column = told ? half({ ...page, x0: to.x!, x1: to.x! }) : page

  const box = /^(section|subsection|subsubsection|chapter|appendix|page|Hfootnote|footnote)/i.test(name) ? null
    : /^(equation|align|gather|eq|AMS)/i.test(name) ? formula() : (float() ?? (name ? null : formula()))
  return part(box ?? writing())

  /** A caption, and what it's for: at that place, or the next one below it */
  function float(): Box | null {
    const captions = lines.filter((l) => CAPTION.test(l.text) && beside(boxOf(l), column))
    const number = /^(?:sub)?(figure|table|algorithm)\.(?:caption\.)?(\d+)$/i.exec(name)
    const said = number && !/caption/.test(name) ? captions.find((l) => new RegExp(`^\\s*${number[1]!.slice(0, 3)}\\w*\\.?\\s*${number[2]}\\b`, 'i').test(l.text)) : undefined
    const first = said ?? captions.filter((l) => l.y > y - 12).sort((a, b) => a.y - b.y)[0]
    if (!first || (!number && !/^(sub)?(fig|tab|alg)/i.test(name) && Math.abs(first.y - y) > 40 && !solid.some((b) => b.y0 > y - 15 && b.y0 < y + 25 && b.y1 < first.y + 5))) return null
    // (the caption's other lines)
    let caption = boxOf(first)
    for (const l of lines.filter((l) => l.y > first.y && Math.abs(l.size - first.size) < 0.6).sort((a, b) => a.y - b.y)) {
      if (!beside(boxOf(l), caption)) continue
      if (l.y - l.size > caption.y1 + 0.7 * l.size || caption.y1 - caption.y0 > 11 * l.size || CAPTION.test(l.text) || solid.some((b) => l.y > b.y0 && l.y < b.y1 + 2 && beside(b, boxOf(l)))) break
      caption = join(caption, boxOf(l))
    }
    const gap = (b: Box) => Math.max(caption.y0 - b.y1, b.y0 - caption.y1)
    // (captions are over what they're for, or under it, all of a kind alike)
    const start = first.text.trim().slice(0, 3).toLowerCase(), alike = lines.filter((l) => CAPTION.test(l.text) && l.text.trim().toLowerCase().startsWith(start)).map(boxOf)
    const over = (c: Box) => solid.some((b) => beside(b, c) && c.y0 - b.y1 > -6 && c.y0 - b.y1 < 30), under = (c: Box) => solid.some((b) => beside(b, c) && b.y0 - c.y1 > -6 && b.y0 - c.y1 < 60)
    const above = alike.filter(over).length >= alike.filter(under).length
    const mine = solid.filter((b) => beside(b, caption) && gap(b) < 45 && b.y1 - b.y0 > 12).sort((a, b) => {
      // (from where the link leads, down to the caption: that's it, rather than what comes after)
      const held = (c: Box) => Number(!(c.y0 > y - 20 && c.y1 < caption.y0 + 6 && caption.y0 - y > 20))
      const side = (c: Box) => Number(c.y0 < caption.y0 !== above)
      return held(a) - held(b) || side(a) - side(b) || gap(a) - gap(b)
    })[0]
    if (!mine) return null
    // (a figure in several parts beside each other)
    return solid.filter((b) => b !== mine && across(b, mine) > 0.5 * Math.min(b.y1 - b.y0, mine.y1 - mine.y0) && beside(b, caption)).reduce(join, join(mine, caption))
  }
  function formula(): Box | null {
    const near = solid.filter((b) => beside(b, column) && b.y1 > y - 2 && b.y0 < y + 45 && b.y1 - b.y0 < 160).sort((a, b) => Math.abs(a.y0 - y) - Math.abs(b.y0 - y))[0]
    if (!near) return null
    const row = told ? column : half(near)
    // (with its number)
    return lines.filter((l) => /^\s*\(?[A-Z]?[\d.]+[a-z]?\)?\s*$/.test(l.text)).map(boxOf).filter((b) => beside(b, row) && across(b, near) > 0.4 * (b.y1 - b.y0)).reduce(join, near)
  }
  function writing(): Box {
    const all = lines.map(boxOf).filter((b) => b.y1 > y + 2 && b.y0 < y + 150 && beside(b, column))
    const first = [...all].sort((a, b) => Math.abs(a.y0 - y) - Math.abs(b.y0 - y))[0], mine = told || !first ? column : half(first)
    const there = all.filter((b) => b.x0 > mine.x0 - 12 && b.x1 < mine.x1 + 12)
    return there.length ? there.reduce(join) : { x0: column.x0, x1: column.x1, y0: y, y1: y + 150 }
  }
  function part(b: Box): Place {
    // (a little room around it: up and down only as far as the next lines)
    const room = 8, near = lines.map(boxOf).filter((l) => beside(l, b)), x0 = Math.max(0, b.x0 - room), x1 = Math.min(size.width, b.x1 + room)
    const y0 = Math.max(0, b.y0 - room, ...near.filter((l) => l.y1 <= b.y0 + 3 && l.y0 < b.y0 - 2).map((l) => Math.min(b.y0, l.y1)))
    const y1 = Math.min(size.height, b.y1 + room, ...near.filter((l) => l.y0 >= b.y1 - 3 && l.y1 > b.y1 + 2).map((l) => Math.max(b.y1, l.y0 + 1)))
    return { index, left: x0 / size.width, top: y0 / size.height, width: Math.max(40, x1 - x0) / size.width, height: Math.max(16, y1 - y0) / size.height }
  }
}

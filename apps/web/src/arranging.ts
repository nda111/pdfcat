// Marks put in line with each other, over or under each other, and held by what's near while they're dragged
import { around, boundsOf, canMove, moved, pointFrom, turnedOn, type Box, type Markup, type Point } from './markup'

type Size = { width: number; height: number }
type WidthOf = (text: string, size: number) => number
export const ALIGNING = ['left', 'center', 'right', 'top', 'middle', 'bottom', 'across', 'down'] as const
export type Aligning = (typeof ALIGNING)[number]
export const STACKING = ['front', 'forward', 'backward', 'back'] as const
export type Stacking = (typeof STACKING)[number]

/** What it takes up, in parts of the page */
export const boxIn = (m: Markup, page: Size, widthOf: WidthOf): Box => { const b = boundsOf(m, page, widthOf); return { left: b.x / page.width, top: b.y / page.height, width: b.w / page.width, height: b.h / page.height } }
const aroundAll = (boxes: Box[]) => around(boxes.flatMap((b): Point[] => [[b.left, b.top], [b.left + b.width, b.top + b.height]]))

/** In line as the page is seen: with each other, or one by itself with the page; `across`, `down`: as much room between each and the next */
export function aligned(marks: Markup[], how: Aligning, page: Size, rotation: number, widthOf: WidthOf): Markup[] {
  const all = marks.filter(canMove).map((m) => ({ m, box: turnedOn(boxIn(m, page, widthOf), rotation) })), to = all.length > 1 ? aroundAll(all.map((a) => a.box)) : { left: 0, top: 0, width: 1, height: 1 }
  /** (by so much as it's seen) */
  const by = (m: Markup, dx: number, dy: number) => { const [x0, y0] = pointFrom([0, 0], rotation), [x, y] = pointFrom([dx, dy], rotation); return moved(m, x - x0, y - y0) }
  if (how === 'across' || how === 'down') {
    const [start, size] = how === 'across' ? (['left', 'width'] as const) : (['top', 'height'] as const), sorted = [...all].sort((a, b) => a.box[start] + a.box[size] / 2 - b.box[start] - b.box[size] / 2)
    if (sorted.length < 3) return []
    const gap = (to[size] - sorted.reduce((sum, a) => sum + a.box[size], 0)) / (sorted.length - 1)
    let at = to[start]
    return sorted.map(({ m, box }) => { const d = at - box[start]; at += box[size] + gap; return how === 'across' ? by(m, d, 0) : by(m, 0, d) })
  }
  return all.map(({ m, box }) => {
    const part = { left: 0, top: 0, center: 0.5, middle: 0.5, right: 1, bottom: 1 }[how]
    return how === 'left' || how === 'center' || how === 'right' ? by(m, to.left + to.width * part - box.left - box.width * part, 0) : by(m, 0, to.top + to.height * part - box.top - box.height * part)
  })
}

/** The same, the last ones over the others, with these further up or down */
export function stacked<T extends { id: string }>(all: T[], ids: ReadonlySet<string>, how: Stacking): T[] {
  const those = all.filter((m) => ids.has(m.id)), others = all.filter((m) => !ids.has(m.id))
  if (how === 'front') return [...others, ...those]
  if (how === 'back') return [...those, ...others]
  const out = [...all], up = how === 'forward', order = out.map((_, i) => i)
  for (const i of up ? order.reverse() : order) {
    const next = i + (up ? 1 : -1), m = out[i]!, o = out[next]
    if (ids.has(m.id) && o && !ids.has(o.id)) [out[i], out[next]] = [o, m]
  }
  return out
}

/** What marks are held by, in parts of the page: the sides and middles of others, and of the page */
export type Lines = { x: number[]; y: number[] }
export function linesOf(others: Markup[], page: Size, widthOf: WidthOf): Lines {
  const boxes = others.filter((m) => m.kind !== 'other').map((m) => boxIn(m, page, widthOf))
  return { x: [0, 0.5, 1, ...boxes.flatMap((b) => [b.left, b.left + b.width / 2, b.left + b.width])], y: [0, 0.5, 1, ...boxes.flatMap((b) => [b.top, b.top + b.height / 2, b.top + b.height])] }
}
/** Where it's held, to be shown */
export type Guides = { x?: number; y?: number }
const nearest = (places: number[], lines: number[], near: number) => {
  let best: { by: number; at: number } | undefined
  for (const p of places) for (const at of lines) if (Math.abs(at - p) < near && (!best || Math.abs(at - p) < Math.abs(best.by) - 1e-9)) best = { by: at - p, at }
  return best
}
/** How much further a box is to go to be in line with what's near, and with what */
export function held(box: Box, lines: Lines, near: { x: number; y: number }): { dx: number; dy: number; guides: Guides } {
  const x = nearest([box.left, box.left + box.width / 2, box.left + box.width], lines.x, near.x), y = nearest([box.top, box.top + box.height / 2, box.top + box.height], lines.y, near.y)
  return { dx: x?.by ?? 0, dy: y?.by ?? 0, guides: { x: x?.at, y: y?.at } }
}
export function heldPoint([px, py]: Point, lines: Lines, near: { x: number; y: number }): { at: Point; guides: Guides } {
  const x = nearest([px], lines.x, near.x), y = nearest([py], lines.y, near.y)
  return { at: [px + (x?.by ?? 0), py + (y?.by ?? 0)], guides: { x: x?.at, y: y?.at } }
}

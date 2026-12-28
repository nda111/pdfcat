// Shapes: closed lines through points with handles (Bézier curves), as drawing programs have them. All in parts of the page, or of
// whatever they're on.
import type { Box, Point } from './markup'

/** `in`, `out`: where the curves before and after it are drawn towards (none: straight); `smooth`: one is moved with the other */
export type Node = { at: Point; in?: Point; out?: Point; smooth?: boolean }
export type Contour = { nodes: Node[]; closed: boolean }
export const SHAPES = ['rect', 'round', 'ellipse', 'triangle', 'diamond', 'pentagon', 'hexagon', 'star', 'plus', 'block', 'bubble', 'heart', 'check'] as const
export type ShapeName = (typeof SHAPES)[number]
export type Segment = [Point, Point, Point, Point]

const K = 0.5523 // (how far a quarter of a circle's handles are)
const around = (count: number, inner?: number): Point[] => {
  const points = Array.from({ length: inner ? count * 2 : count }, (_, i): Point => {
    const a = (i * 2 * Math.PI) / (inner ? count * 2 : count) - Math.PI / 2, r = inner && i % 2 ? inner : 1
    return [Math.cos(a) * r, Math.sin(a) * r]
  })
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]), [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  return points.map(([x, y]) => [(x - x0) / (x1 - x0), (y - y0) / (y1 - y0)])
}
// Those with straight sides, by their corners, in a square of 1
const STRAIGHT: Partial<Record<ShapeName, Point[]>> = {
  rect: [[0, 0], [1, 0], [1, 1], [0, 1]], triangle: [[0.5, 0], [1, 1], [0, 1]], diamond: [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]], pentagon: around(5), star: around(5, 0.42) /* (STAR.first) */,
  hexagon: [[0.25, 0], [0.75, 0], [1, 0.5], [0.75, 1], [0.25, 1], [0, 0.5]], plus: [[0.33, 0], [0.67, 0], [0.67, 0.33], [1, 0.33], [1, 0.67], [0.67, 0.67], [0.67, 1], [0.33, 1], [0.33, 0.67], [0, 0.67], [0, 0.33], [0.33, 0.33]],
}

/** A rectangle's corners, round by that much across and down; `more`: what's on its lower side, from the right */
function rounded(x: number, y: number, w: number, h: number, rx: number, ry: number, more: Point[] = []): Node[] {
  const r = x + w, b = y + h, kx = rx * (1 - K), ky = ry * (1 - K)
  return [
    { at: [x + rx, y], in: [x + kx, y] }, { at: [r - rx, y], out: [r - kx, y] }, { at: [r, y + ry], in: [r, y + ky] }, { at: [r, b - ry], out: [r, b - ky] }, { at: [r - rx, b], in: [r - kx, b] },
    ...more.map((at) => ({ at })), { at: [x + rx, b], out: [x + kx, b] }, { at: [x, b - ry], in: [x, b - ky] }, { at: [x, y + ry], out: [x, y + ky] },
  ]
}

/** A bubble's tail as it's first drawn: where its end is across, and how high the body is */
export const BUBBLE: Point = [0.22, 0.78]
/** How far a star's inner points are out, at least and at most (beyond that, the box would be another) */
export const STAR = { least: 0.15, most: 0.8, first: 0.42 }

/** Those that aren't just stretched with their box: their corners stay as round, an arrow's head as pointed */
export const KEEPS: readonly string[] = ['round', 'bubble', 'block']
/** One that fills a box; `ratio`: how wide what it's in parts of is, for its height (round corners are as round across as down) */
export function shapeIn(name: ShapeName, box: Box, ratio: number, /** its corners, for its shorter side */ round = 0.2, /** what's been changed in it, in parts of its box: a triangle's top, across; a star's inner points, how far out; a bubble's tail, across and how high its body is */ knob?: Point): Contour[] {
  const { left, top, width: w, height: h } = box, at = ([x, y]: Point): Point => [left + x * w, top + y * h]
  const corners = knob && name === 'triangle' ? ([[knob[0], 0], [1, 1], [0, 1]] as Point[]) : knob && name === 'star' ? around(5, knob[0]) : STRAIGHT[name]
  if (corners) return [{ closed: true, nodes: corners.map((p) => ({ at: at(p) })) }]
  if (name === 'round' || name === 'bubble') {
    const [tip, body] = knob ?? BUBBLE, high = name === 'bubble' ? h * body : h, r = Math.min(w * ratio, high) * (name === 'round' ? round : 0.2)
    // (where the tail leaves the body: towards its end, between the round corners)
    const corner = w > 1e-9 ? r / ratio / w : 0, c = Math.max(corner + 0.11, Math.min(1 - corner - 0.11, 0.5 + (tip - 0.5) * 0.4))
    return [{ closed: true, nodes: rounded(left, top, w, high, r / ratio, r, name === 'bubble' ? [at([c + 0.11, body]), at([tip, 1]), at([c - 0.11, body])] : []) }]
  }
  if (name === 'block') {
    // (its head is as big as it's high: longer, only its body is)
    const x = 1 - Math.min(0.75, (0.6 * h) / Math.max(1e-9, w * ratio))
    return [{ closed: true, nodes: ([[0, 0.28], [x, 0.28], [x, 0], [1, 0.5], [x, 1], [x, 0.72], [0, 0.72]] as Point[]).map((p) => ({ at: at(p) })) }]
  }
  // (a check mark: a line, not a closed shape, drawn as ✓ is; never filled)
  if (name === 'check') return [{ closed: false, nodes: ([[0, 0.55], [0.36, 0.92], [1, 0.08]] as Point[]).map((p) => ({ at: at(p) })) }]
  if (name === 'heart') {
    const node = (p: Point, i?: Point, o?: Point, smooth = false): Node => ({ at: at(p), ...(i && { in: at(i) }), ...(o && { out: at(o) }), ...(smooth && { smooth }) })
    return [{ closed: true, nodes: [node([0.5, 0.25], [0.45, 0.09], [0.55, 0.09]), node([0.75, 0], [0.63, 0], [0.89, 0], true), node([1, 0.28], [1, 0.12], [1, 0.58], true), node([0.5, 1], [0.66, 0.84], [0.34, 0.84]), node([0, 0.28], [0, 0.58], [0, 0.12], true), node([0.25, 0], [0.11, 0], [0.37, 0], true)] }]
  }
  const k = K / 2, smooth = true
  return [{ closed: true, nodes: [
    { at: at([1, 0.5]), in: at([1, 0.5 - k]), out: at([1, 0.5 + k]), smooth }, { at: at([0.5, 1]), in: at([0.5 + k, 1]), out: at([0.5 - k, 1]), smooth },
    { at: at([0, 0.5]), in: at([0, 0.5 + k]), out: at([0, 0.5 - k]), smooth }, { at: at([0.5, 0]), in: at([0.5 - k, 0]), out: at([0.5 + k, 0]), smooth },
  ] }]
}

/** The curves from point to point (straight ones too) */
export const segmentsOf = ({ nodes, closed }: Contour): Segment[] => nodes.flatMap((a, i): Segment[] => {
  const b = nodes[i + 1] ?? (closed ? nodes[0] : undefined)
  return b ? [[a.at, a.out ?? a.at, b.in ?? b.at, b.at]] : []
})
const isStraight = (a: Node, b: Node) => !a.out && !b.in
export const isCurved = (contours: Contour[]) => contours.some((c) => c.nodes.some((n) => n.in || n.out))

const on = (a: number, b: number, c: number, d: number, t: number) => { const s = 1 - t; return s * s * s * a + 3 * s * s * t * b + 3 * s * t * t * c + t * t * t * d }
export const pointOn = ([a, b, c, d]: Segment, t: number): Point => [on(a[0], b[0], c[0], d[0], t), on(a[1], b[1], c[1], d[1], t)]

/** The box around them, as far as their curves go */
export function outlineOf(contours: Contour[]): Box {
  const xs: number[] = [], ys: number[] = []
  for (const s of contours.flatMap(segmentsOf)) for (const [axis, list] of [[0, xs], [1, ys]] as const) {
    const [p0, p1, p2, p3] = s.map((p) => p[axis]) as [number, number, number, number], a = -p0 + 3 * p1 - 3 * p2 + p3, b = 2 * (p0 - 2 * p1 + p2), c = p1 - p0
    // (where it turns back)
    const root = Math.sqrt(Math.max(0, b * b - 4 * a * c)), turns = Math.abs(a) < 1e-9 ? (Math.abs(b) < 1e-9 ? [] : [-c / b]) : b * b < 4 * a * c ? [] : [(-b + root) / (2 * a), (-b - root) / (2 * a)]
    list.push(p0, p3, ...turns.filter((t) => t > 0 && t < 1).map((t) => on(p0, p1, p2, p3, t)))
  }
  if (!xs.length) for (const n of contours.flatMap((c) => c.nodes)) { xs.push(n.at[0]); ys.push(n.at[1]) }
  const left = Math.min(...xs), top = Math.min(...ys)
  return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top }
}

/** As steps for a path, each place as `to` gives it: `m` to start at, `l` a line, `c` a curve, `h` closed */
export function stepsOf(contours: Contour[], to: (p: Point) => string, names = { m: 'M', l: 'L', c: 'C', h: 'Z' }, after = false): string {
  const step = (name: string, ...points: Point[]) => (after ? `${points.map(to).join(' ')} ${name}` : `${name}${points.map(to).join(' ')}`)
  return contours.filter((c) => c.nodes.length).map(({ nodes, closed }) => [
    step(names.m, nodes[0]!.at),
    ...nodes.flatMap((a, i) => {
      const b = nodes[i + 1] ?? (closed ? nodes[0] : undefined)
      if (!b || (i === nodes.length - 1 && isStraight(a, b))) return []
      return [isStraight(a, b) ? step(names.l, b.at) : step(names.c, a.out ?? a.at, b.in ?? b.at, b.at)]
    }), ...(closed ? [names.h] : []),
  ].join(' ')).join(' ')
}

/** Through points close enough together to look the same, for programs that know straight lines only */
export const straightened = (contour: Contour): Point[] => [contour.nodes[0]!.at, ...segmentsOf(contour).flatMap((s, i) => {
  const a = contour.nodes[i]!, b = contour.nodes[(i + 1) % contour.nodes.length]!
  return isStraight(a, b) ? [s[3]] : Array.from({ length: 12 }, (_, k) => pointOn(s, (k + 1) / 12))
})].slice(0, contour.closed ? -1 : undefined)

/** Turned about its middle, clockwise, by so many degrees, on something that big */
export function turnedBy(contours: Contour[], degrees: number | undefined, size: { width: number; height: number }): Contour[] {
  if (!degrees) return contours
  const b = outlineOf(contours), to = turner([b.left + b.width / 2, b.top + b.height / 2], degrees, size)
  return contours.map((c) => ({ ...c, nodes: c.nodes.map((n) => ({ ...n, at: to(n.at), ...(n.in && { in: to(n.in) }), ...(n.out && { out: to(n.out) }) })) }))
}
export const turner = ([cx, cy]: Point, degrees: number, size: { width: number; height: number }) => {
  const a = (degrees * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a)
  return ([x, y]: Point): Point => {
    const dx = (x - cx) * size.width, dy = (y - cy) * size.height
    return [cx + (dx * cos - dy * sin) / size.width, cy + (dx * sin + dy * cos) / size.height]
  }
}

// ---- changed point by point
const part = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]

/** One more point, where a place is closest to the line (as `far` measures); the line stays as it is. Tells which it is. */
export function withNode(contours: Contour[], place: Point, far: (a: Point, b: Point) => number): { contours: Contour[]; c: number; i: number } | null {
  let best = { far: Infinity, c: 0, s: 0, t: 0 }
  contours.forEach((contour, c) => segmentsOf(contour).forEach((segment, s) => {
    for (let k = 1; k < 40; k++) { const d = far(pointOn(segment, k / 40), place); if (d < best.far) best = { far: d, c, s, t: k / 40 } }
  }))
  const { c, s, t } = best, contour = contours[c], segment = contour && segmentsOf(contour)[s]
  if (!segment) return null
  const nodes = [...contour.nodes], next = (s + 1) % nodes.length, a = nodes[s]!, b = nodes[next]!
  if (isStraight(a, b)) nodes.splice(s + 1, 0, { at: part(a.at, b.at, t) })
  else {
    const [p0, p1, p2, p3] = segment, q0 = part(p0, p1, t), q1 = part(p1, p2, t), q2 = part(p2, p3, t), r0 = part(q0, q1, t), r1 = part(q1, q2, t)
    nodes[s] = { ...a, out: q0 }
    nodes[next] = { ...b, in: q2 }
    nodes.splice(s + 1, 0, { at: part(r0, r1, t), in: r0, out: r1, smooth: true })
  }
  return { contours: contours.map((each, k) => (k === c ? { ...each, nodes } : each)), c, i: s + 1 }
}
/** One less; a line that's too short then goes with it */
export const withoutNode = (contours: Contour[], c: number, i: number) => contours.map((each, k) => (k === c ? { ...each, nodes: each.nodes.filter((_, n) => n !== i) } : each)).filter((each) => each.nodes.length > (each.closed ? 2 : 1))

export type NodeKind = 'corner' | 'smooth' | 'free'
export const kindOf = (n: Node): NodeKind => (!n.in && !n.out ? 'corner' : n.smooth ? 'smooth' : 'free')
/** corner: without handles; smooth: with two that stay opposite each other; free: each by itself. `ratio` as above. */
export function withKind(contours: Contour[], c: number, i: number, kind: NodeKind, ratio: number): Contour[] {
  return contours.map((each, k) => {
    if (k !== c) return each
    const { nodes } = each, n = nodes[i]!, before = nodes[(i - 1 + nodes.length) % nodes.length]!.at, after = nodes[(i + 1) % nodes.length]!.at
    let next: Node
    if (kind === 'corner') next = { at: n.at }
    else {
      // (along the way from the point before to the one after)
      const far = (a: Point, b: Point) => Math.hypot((a[0] - b[0]) * ratio, a[1] - b[1]), whole = far(before, after) || 1, way: Point = [(after[0] - before[0]) / whole, (after[1] - before[1]) / whole]
      const a = (n.in ? far(n.in, n.at) : 0) || far(n.at, before) / 3, b = (n.out ? far(n.out, n.at) : 0) || far(n.at, after) / 3
      next = kind === 'free' && (n.in || n.out) ? { at: n.at, in: n.in, out: n.out } : { at: n.at, in: [n.at[0] - way[0] * a, n.at[1] - way[1] * a], out: [n.at[0] + way[0] * b, n.at[1] + way[1] * b], ...(kind === 'smooth' && { smooth: true }) }
    }
    return { ...each, nodes: nodes.map((o, j) => (j === i ? next : o)) }
  })
}
/** A point, or one of its handles, somewhere else. `apart`: that handle alone; `alike`: the other one just opposite it. */
export function withPlace(contours: Contour[], c: number, i: number, which: 'at' | 'in' | 'out', to: Point, ratio: number, how?: 'apart' | 'alike'): Contour[] {
  const change = (n: Node): Node => {
    if (which === 'at') {
      const by = (p?: Point): Point | undefined => p && [p[0] + to[0] - n.at[0], p[1] + to[1] - n.at[1]]
      return { ...n, at: to, ...(n.in && { in: by(n.in) }), ...(n.out && { out: by(n.out) }) }
    }
    const other = which === 'in' ? 'out' : 'in', there = n[other]
    if (how === 'alike') return { ...n, [which]: to, [other]: [2 * n.at[0] - to[0], 2 * n.at[1] - to[1]], smooth: true }
    if (!n.smooth || how === 'apart' || !there) return { ...n, [which]: to, smooth: false }
    const far = (a: Point) => Math.hypot((a[0] - n.at[0]) * ratio, a[1] - n.at[1]), by = far(there) / (far(to) || 1)
    return { ...n, [which]: to, [other]: [n.at[0] - (to[0] - n.at[0]) * by, n.at[1] - (to[1] - n.at[1]) * by] }
  }
  return contours.map((each, k) => (k === c ? { ...each, nodes: each.nodes.map((n, j) => (j === i ? change(n) : n)) } : each))
}

// ---- made one of several (what drawing programs call the pathfinder)
export type Joining = 'unite' | 'subtract' | 'intersect' | 'exclude'
/** Whether a place is within them */
export function isWithin(contours: Contour[], [x, y]: Point) {
  let within = false
  for (const c of contours) {
    const line = straightened(c)
    line.forEach(([ax, ay], i) => {
      const [bx, by] = line[(i + 1) % line.length]!
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) within = !within
    })
  }
  return within
}
/** A place within them, away from their edges as far as that's easily told */
export function placeWithin(contours: Contour[]): Point | null {
  const b = outlineOf(contours)
  for (let n = 2; n < 40; n += 3) for (let i = 1; i < n; i++) for (let j = 1; j < n; j++) { const p: Point = [b.left + (b.width * i) / n, b.top + (b.height * j) / n]; if (isWithin(contours, p)) return p }
  return null
}
/** Shapes as one (the first with, or without, the others), or in the pieces they cut each other into. Worked out `size` big. None: nothing is left. */
export async function joined(shapes: Contour[][], how: Joining | 'divide', size: { width: number; height: number }): Promise<Contour[][]> {
  const { PathBoolean, PathBooleanOperation: Op, FillRule, pathFromPathData, pathToCommands } = await import('path-bool')
  const text = (p: Point) => `${p[0] * size.width} ${p[1] * size.height}`
  const made = new PathBoolean(shapes.map((s) => ({ path: pathFromPathData(stepsOf(s.map((c) => ({ ...c, closed: true })), text)), fillRule: FillRule.EvenOdd }))).get({ unite: Op.Union, subtract: Op.Difference, intersect: Op.Intersection, exclude: Op.Exclusion, divide: Op.Fracture }[how])
  const back = (p: readonly number[]): Point => [p[0]! / size.width, p[1]! / size.height], same = (a: Point, b: Point) => Math.abs(a[0] - b[0]) * size.width < 0.01 && Math.abs(a[1] - b[1]) * size.height < 0.01
  const read = (paths: typeof made): Contour[] => {
  const out: Contour[] = []
  for (const path of paths) for (const [name, ...rest] of pathToCommands(path) as Iterable<[string, ...(readonly number[])[]]>) {
    const nodes = out.at(-1)?.nodes
    if (name === 'M') out.push({ closed: true, nodes: [{ at: back(rest[0]!) }] })
    else if (name === 'L') nodes!.push({ at: back(rest[0]!) })
    else if (name === 'C') {
      nodes!.at(-1)!.out = back(rest[0]!)
      nodes!.push({ in: back(rest[1]!), at: back(rest[2]!) })
    }
  }
  for (const { nodes } of out) {
    const first = nodes[0]!, last = nodes.at(-1)!
    if (nodes.length > 2 && same(first.at, last.at)) {
      if (last.in) first.in = last.in
      nodes.pop()
    }
    // (where a curve goes on straight, it's one that stays smooth)
    for (const n of nodes) if (n.in && n.out) {
      const [ax, ay, bx, by] = [(n.at[0] - n.in[0]) * size.width, (n.at[1] - n.in[1]) * size.height, (n.out[0] - n.at[0]) * size.width, (n.out[1] - n.at[1]) * size.height]
      if (ax * bx + ay * by > 0.999 * Math.hypot(ax, ay) * Math.hypot(bx, by)) n.smooth = true
    }
  }
  return out.filter((c) => c.nodes.length > 1)
  }
  return (how === 'divide' ? made.map((path) => read([path])) : [read(made)]).filter((c) => c.length)
}

// What's marked up on a page: kept with it, in parts of it as it is in its file (0 to 1 across and down), and saved as annotations,
// which other programs can change too. Those a file has already are read as the same (pdf/annotations.ts), and can be changed here.
// (The worker that writes files uses this too: nothing of the window in it.)
import { outlineOf, turnedBy, turner, type Contour, type ShapeName } from './shapes'
import { fromShown, toShown } from './turns'
import type { PictureEdit } from './picture-edit'

export { quarters } from './turns'

export type Point = [number, number]
export type Box = { left: number; top: number; width: number; height: number }
export type Size = { width: number; height: number }
export type Align = `${'top' | 'middle' | 'bottom'} ${'left' | 'center' | 'right'}`
export const ALIGNS: Align[] = ['top left', 'top center', 'top right', 'middle left', 'middle center', 'middle right', 'bottom left', 'bottom center', 'bottom right']
type Common = { id: string; color: string; opacity: number; /** when it was made or changed last */ time: number; /** the annotation in its page's file it is, or was made from */ annot?: string }
export type Markup = Common & (
  | { kind: 'highlight' | 'underline' | 'strike'; /** the lines of text it's on */ lines: Box[]; /** which way they go on, in quarters of a turn */ turn: number; text: string }
  | { kind: 'shape'; /** path: none of those any more */ shape: ShapeName | 'path'; contours: Contour[]; /** a rounded rectangle: how round, for its shorter side (0 to 0.5) */ round?: number; /** a triangle's top, a star's points or a bubble's tail, as changed (see shapeIn) */ knob?: Point; width: number; fill?: string; /** turned about its middle, clockwise, in degrees: its points are as before that */ turned?: number; /** how far the page was turned when it was drawn, in quarters: which way up it is */ way?: number; /** open, a line: with a head at its end, or at both */ heads?: 'end' | 'both' }
  | { kind: 'line' | 'arrow'; from: Point; to: Point; width: number; /** a head at each end */ both?: boolean }
  | { kind: 'ink'; strokes: Point[][]; width: number }
  | { kind: 'note'; at: Point; text: string; /** its file doesn't say how it's drawn: it's never in the page's drawing */ bare?: boolean }
  | { kind: 'text'; /** as high as it is at least: it grows with its lines */ box: Box; text: string; /** pt */ size: number; /** upright when the page is turned that far, in quarters */ turn: number; align: Align; /** its box is as big as its text, rather than the text broken to fit it */ hugs?: boolean; fill?: string; /** its edge's, in its text's colour */ width?: number; /** turned about its box's middle, clockwise, in degrees */ turned?: number }
  /** a signature, say: upright when the page is turned that far, in quarters, and `turned` besides */
  | { kind: 'picture'; box: Box; picture: { blob: Blob; width: number; height: number; name: string }; way: number; turned?: number; /** its colours changed, cropped, cut to a shape: the picture's as it was (picture-edit.ts) */ edit?: PictureEdit }
  /** a form's field: for text, or of another `type`. `was`: what it's called in its file; `value`: what it has there; `size`: 0: as big as fits; `way`: as a picture's; its colour is its text's */
  | { kind: 'field'; type?: FieldType; /** a button's value when it's on (those of a group have the same name, and each its own) */ on?: string; /** what there is to choose from, and whether several may be */ options?: string[]; several?: boolean; box: Box; name: string; was?: string; value: string; /** what it has until something's entered: shown faintly */ initial?: string; /** what it's for, shown if there's none */ hint?: string; size: number; multiline?: boolean; align: 'left' | 'center' | 'right'; fill?: string; edge: string; width: number; way: number }
  /** one of a kind that's only in files (a stamp, say): it can be taken away. `form`: a field of another kind */
  | { kind: 'other'; box: Box; form?: boolean }
)
export const FIELD_TYPES = ['check', 'radio', 'choice', 'list', 'sign'] as const
export type FieldType = (typeof FIELD_TYPES)[number]
export type MarkupKind = Markup['kind']
export type TextBox = Extract<Markup, { kind: 'text' }>
export type Shaped = Extract<Markup, { kind: 'shape' }>
export type FieldMarkup = Extract<Markup, { kind: 'field' }>
/** Whether it belongs to the form, rather than being a mark */
export const isForm = (m: Markup) => m.kind === 'field' || (m.kind === 'other' && !!m.form)
export type TextMarkup = Extract<Markup, { kind: 'highlight' | 'underline' | 'strike' }>
export const isOnText = (kind: string): kind is TextMarkup['kind'] => kind === 'highlight' || kind === 'underline' || kind === 'strike'

/** A place on a page as it's shown, turned, in parts of it as it is in its file; and the other way round */
export const pointFrom = ([x, y]: Point, rotation: number): Point => {
  const b = turnedBack({ left: x, top: y, width: 0, height: 0 }, rotation)
  return [b.left, b.top]
}
export const turnedBack = (b: Box, rotation: number): Box => fromShown(b, rotation) ?? b
export const turnedOn = (b: Box, rotation: number): Box => toShown(b, rotation)

/** Around points */
export const around = (points: Point[]): Box => {
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]), left = Math.min(...xs), top = Math.min(...ys)
  return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top }
}
const corners = (b: Box): Point[] => [[b.left, b.top], [b.left + b.width, b.top + b.height]]
export const boxBetween = (a: Point, b: Point) => around([a, b])

/** With each of its places somewhere else */
export function mapped(m: Markup, to: (p: Point) => Point): Markup {
  const box = (b: Box) => around(corners(b).map(to))
  switch (m.kind) {
    case 'shape': return { ...m, contours: m.contours.map((c) => ({ ...c, nodes: c.nodes.map((n) => ({ ...n, at: to(n.at), ...(n.in && { in: to(n.in) }), ...(n.out && { out: to(n.out) }) })) })) }
    case 'line': case 'arrow': return { ...m, from: to(m.from), to: to(m.to) }
    case 'ink': return { ...m, strokes: m.strokes.map((s) => s.map(to)) }
    case 'note': return { ...m, at: to(m.at) }
    case 'text': case 'picture': case 'field': case 'other': return { ...m, box: box(m.box) }
    default: return { ...m, lines: m.lines.map(box) }
  }
}
/** A shape with its points where they're seen to be */
export const unturned = (m: Shaped, page: Size): Shaped => (m.turned ? { ...m, shape: 'path', contours: turnedBy(m.contours, m.turned, page), turned: undefined } : m)
/** Whether it can be put somewhere else (what's on text stays there) */
export const canMove = (m: Markup) => !isOnText(m.kind) && m.kind !== 'other'
export const moved = (m: Markup, dx: number, dy: number): Markup => (canMove(m) ? mapped(m, ([x, y]) => [x + dx, y + dy]) : m)

/** What's stretched by its corners and sides (a line by its ends); null: nothing is */
export const frameOf = (m: Markup): Box | null => (m.kind === 'shape' ? outlineOf(m.contours) : m.kind === 'ink' ? around(m.strokes.flat()) : m.kind === 'text' || m.kind === 'picture' || m.kind === 'field' ? m.box : null)
/** Stretched from one frame to another */
export const stretched = (m: Markup, a: Box, b: Box): Markup => {
  const part = (v: number, from: number, size: number, to: number, wide: number) => to + (size > 1e-9 ? (v - from) / size : 0) * wide
  return mapped(m, ([x, y]) => [part(x, a.left, a.width, b.left, b.width), part(y, a.top, a.height, b.top, b.height)])
}

export const LEADING = 1.25
export const PAD = 3 // (pt, within a text box)
export const NOTE = 20 // (pt)
type WidthOf = (text: string, size: number) => number

/** Text in lines no wider than that: broken after spaces and hyphens, and within a word only where that alone is too wide. (As the browser breaks it while it's written.) */
export function wrapped(text: string, room: number, widthOf: (text: string) => number): string[] {
  return text.split('\n').flatMap((paragraph) => {
    const lines: string[] = [], fits = (s: string) => widthOf(s.trimEnd()) <= room + 0.01
    let line = ''
    for (let word of paragraph.split(/(?<=\s)(?=\S)|(?<=[^\s-]-)(?=[^\s-])/)) {
      if (fits(line + word)) {
        line += word
        continue
      }
      if (line) lines.push(line)
      while (!fits(word) && [...word].length > 1) {
        const letters = [...word]
        let n = 1
        while (n < letters.length && fits(letters.slice(0, n + 1).join(''))) n++
        lines.push(letters.slice(0, n).join(''))
        word = letters.slice(n).join('')
      }
      line = word
    }
    return [...lines, line].map((l) => l.trimEnd())
  })
}

/** A text box as it's read: its top left corner then (pt on the page), how wide and high it is, and its lines */
export function layoutOf(m: TextBox, page: Size, widthOf: WidthOf, given?: string[]) {
  const x = m.box.left * page.width, y = m.box.top * page.height, w = m.box.width * page.width, h = m.box.height * page.height, side = m.turn % 2 !== 0
  const [v, across] = m.align.split(' ') as ['top' | 'middle' | 'bottom', 'left' | 'center' | 'right'], [given_w, given_h] = side ? [h, w] : [w, h], corner = ([[x, y], [x, y + h], [x + w, y + h], [x + w, y]] as Point[])[m.turn]!
  // (as big as its text, no wider than there's page for that)
  const left = [page.width - corner[0], corner[1], corner[0], page.height - corner[1]][m.turn]!, room = !m.hugs ? given_w : across === 'left' ? Math.max(m.size * 4, left) : side ? page.height : page.width
  const lines = given ?? wrapped(m.text, room - 2 * PAD, (t) => widthOf(t, m.size)), high = lines.length * m.size * LEADING
  const width = m.hugs ? Math.max(m.size * 0.6, ...lines.map((l) => widthOf(l, m.size))) + 2 * PAD : given_w, height = m.hugs ? high + 2 * PAD : Math.max(given_h, high + 2 * PAD)
  // (and where its text is in the box it was given, if that's another size: it grows from there)
  const on = m.hugs ? (given_w - width) * { left: 0, center: 0.5, right: 1 }[across] : 0, down = m.hugs ? (given_h - height) * { top: 0, middle: 0.5, bottom: 1 }[v] : 0, a = (-90 * m.turn * Math.PI) / 180
  const origin: Point = [corner[0] + on * Math.cos(a) - down * Math.sin(a), corner[1] + on * Math.sin(a) + down * Math.cos(a)]
  return {
    origin, width, height, lines, across,
    /** how far in the lines start, or have their middle or end; and how far down the first is */
    x: across === 'left' ? PAD : across === 'right' ? width - PAD : width / 2, top: v === 'top' ? PAD : v === 'bottom' ? height - PAD - high : (height - high) / 2,
  }
}

/** A text box with its box as big as it's seen to be */
export function settled(m: TextBox, page: Size, widthOf: WidthOf): TextBox {
  const b = boundsOf(m, page, widthOf), box = { left: b.x / page.width, top: b.y / page.height, width: b.w / page.width, height: b.h / page.height }
  if (!m.turned) return { ...m, box }
  // (turned about another middle then, it's moved to be seen where it was)
  const was = turner(middleOf(m.box), m.turned, page)([0, 0]), is = turner(middleOf(box), m.turned, page)([0, 0])
  return { ...m, box: { ...box, left: box.left + was[0] - is[0], top: box.top + was[1] - is[1] } }
}
export const middleOf = (b: Box): Point => [b.left + b.width / 2, b.top + b.height / 2]
export const isOpen = (m: Markup) => m.kind === 'shape' && m.contours.every((c) => !c.closed)

/** A line through points with its heads (pt), and where the line itself ends under those */
export function headed(m: Shaped, page: Size): { contours: Contour[]; heads: { tip: Point; barbs: [Point, Point] }[] } {
  const contours = turnedBy(m.contours, m.turned, page), first = contours[0]
  if (!m.heads || !first || first.closed || first.nodes.length < 2) return { contours, heads: [] }
  const pt = (p: Point): Point => [p[0] * page.width, p[1] * page.height], nodes = [...first.nodes], heads: { tip: Point; barbs: [Point, Point] }[] = []
  const at = (i: number, from: Point) => {
    const tip = pt(nodes[i]!.at), { barbs, end } = headOf(pt(from), tip, m.width)
    heads.push({ tip, barbs })
    nodes[i] = { ...nodes[i]!, at: [end[0] / page.width, end[1] / page.height] }
  }
  const last = nodes.length - 1
  at(last, nodes[last]!.in ?? nodes[last - 1]!.out ?? nodes[last - 1]!.at)
  if (m.heads === 'both') at(0, first.nodes[0]!.out ?? first.nodes[1]!.in ?? first.nodes[1]!.at)
  return { contours: [{ ...first, nodes }, ...contours.slice(1)], heads }
}

/** What it takes up on a page that big (pt, from the top left) */
export function boundsOf(m: Markup, page: Size, widthOf: WidthOf, lines?: string[]): { x: number; y: number; w: number; h: number } {
  const within = (b: Box, by = 0) => ({ x: b.left * page.width - by, y: b.top * page.height - by, w: b.width * page.width + 2 * by, h: b.height * page.height + 2 * by })
  switch (m.kind) {
    case 'shape': return within(outlineOf(turnedBy(m.contours, m.turned, page)), m.heads ? m.width * 4 + 4 : m.width / 2)
    case 'line': return within(around([m.from, m.to]), m.width)
    case 'arrow': return within(around([m.from, m.to]), m.width * 4 + 4)
    case 'ink': return within(around(m.strokes.flat()), m.width)
    case 'note': return { x: m.at[0] * page.width, y: m.at[1] * page.height, w: NOTE, h: NOTE }
    case 'text': {
      const { origin: [x, y], width: w, height: h } = layoutOf(m, page, widthOf, lines)
      // (from its corner, to where its lines go and where they follow each other)
      return [{ x, y, w, h }, { x, y: y - w, w: h, h: w }, { x: x - w, y: y - h, w, h }, { x: x - h, y, w: h, h: w }][m.turn]!
    }
    case 'picture': case 'field': case 'other': return within(m.box)
    default: return within(around(m.lines.flatMap(corners)), 1)
  }
}

/** A line through points drawn by hand, smooth: as steps for a path (pt; `c`: a curve by its two handles) */
export function smooth(points: Point[], page: Size): { start: Point; curves: [Point, Point, Point][] } {
  const at = points.map(([x, y]): Point => [x * page.width, y * page.height]), curves: [Point, Point, Point][] = []
  for (let i = 0; i + 1 < at.length; i++) {
    const [a, b, c, d] = [at[i - 1] ?? at[i]!, at[i]!, at[i + 1]!, at[i + 2] ?? at[i + 1]!]
    curves.push([[b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6], [c[0] - (d[0] - b[0]) / 6, c[1] - (d[1] - b[1]) / 6], c])
  }
  if (!curves.length && at[0]) curves.push([at[0], [at[0][0] + 0.1, at[0][1]], [at[0][0] + 0.1, at[0][1]]]) // (a dot)
  return { start: at[0]!, curves }
}

/** An arrow's head: its tip and the two ends of its barbs; and where its line ends */
export function headOf(from: Point, to: Point, width: number) {
  const a = Math.atan2(to[1] - from[1], to[0] - from[0]), long = Math.min(Math.hypot(to[0] - from[0], to[1] - from[1]), 5 + width * 3.2), at = (by: number): Point => [to[0] - long * Math.cos(a + by), to[1] - long * Math.sin(a + by)]
  return { barbs: [at(0.45), at(-0.45)] as [Point, Point], end: [to[0] - long * 0.75 * Math.cos(a), to[1] - long * 0.75 * Math.sin(a)] as Point }
}

/** A note's sign, on a square of 20 */
export const NOTE_PATH = 'M4 2h12a2.5 2.5 0 0 1 2.5 2.5v7A2.5 2.5 0 0 1 16 14h-5l-4.5 4v-4H4a2.5 2.5 0 0 1-2.5-2.5v-7A2.5 2.5 0 0 1 4 2z'

/** Points closer together than can be seen left out */
export function thinned(points: Point[], least: number): Point[] {
  const out: Point[] = []
  for (const [i, p] of points.entries()) {
    const last = out.at(-1)
    if (!last || i === points.length - 1 || Math.hypot(p[0] - last[0], p[1] - last[1]) > least) out.push(p)
  }
  return out
}

/** Where the lines of an underline or a line through text are: under it, or in its middle, as it goes on */
export function lineEnds(m: Extract<Markup, { lines: unknown }>, size: Size): { from: Point; to: Point; width: number }[] {
  const low = m.kind === 'underline' ? 0.94 : 0.56
  return m.lines.map((b) => {
    const x0 = b.left * size.width, y0 = b.top * size.height, x1 = x0 + b.width * size.width, y1 = y0 + b.height * size.height, high = m.turn % 2 ? x1 - x0 : y1 - y0, width = Math.max(0.6, high * 0.07)
    if (m.turn === 1) return { from: [x1 - high * low, y0], to: [x1 - high * low, y1], width }
    if (m.turn === 3) return { from: [x0 + high * low, y0], to: [x0 + high * low, y1], width }
    const y = m.turn === 2 ? y1 - high * low : y0 + high * low
    return { from: [x0, y], to: [x1, y], width }
  })
}

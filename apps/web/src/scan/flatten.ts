// A photo of a sheet of paper as if it had been scanned: the sheet is found, its edges followed, curved as they may be, and it's laid flat; then the
// light that fell on it is evened out, so that paper is white. (For a worker: nothing of the window in it.)

export type Point = [number, number]
/** Each edge from corner to corner, in five points, in parts of the photo: the top and bottom from the left, the left and right from the top */
export type Edges = { top: Point[]; right: Point[]; bottom: Point[]; left: Point[] }
export type Tone = 'color' | 'gray' | 'photo'
export type Pixels = { data: Uint8ClampedArray; width: number; height: number }

const mix = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
const line = (a: Point, b: Point): Point[] => [0, 0.25, 0.5, 0.75, 1].map((t) => mix(a, b, t))
export const straight = (tl: Point, tr: Point, br: Point, bl: Point): Edges => ({ top: line(tl, tr), right: line(tr, br), bottom: line(bl, br), left: line(tl, bl) })
export const WHOLE = straight([0, 0], [1, 0], [1, 1], [0, 1])

// ---- finding the sheet, in a small copy of the photo
/** Null: there's none to be told from what's around it */
export function findSheet({ data, width: w, height: h }: Pixels): Edges | null {
  const n = w * h, r = Math.max(2, Math.round(Math.max(w, h) / 90)), gray = new Float32Array(n), light = new Float32Array(n)
  // (how light it is, less how colourful: paper is light and has no colour)
  for (let i = 0; i < n; i++) { const [a, b, c] = [data[4 * i]!, data[4 * i + 1]!, data[4 * i + 2]!]; light[i] = 0.3 * a + 0.59 * b + 0.11 * c; gray[i] = light[i]! - 0.6 * (Math.max(a, b, c) - Math.min(a, b, c)) }
  // Without its writing: each place as light as the lightest near it, then the other way round
  const smooth = over(over(over(gray, w, h, r, 'max'), w, h, r, 'min'), w, h, 1, 'mean')
  const many = new Float64Array(256)
  for (const v of smooth) many[Math.max(0, Math.min(255, v | 0))]!++
  let best: { score: number; mask: Uint8Array } | null = null
  // (the one value that divides it best, and some around it: what's in shadow may be on the wrong side)
  const cut = divide(many)
  const masks = [cut, cut - 14, cut + 14, cut - 28, cut + 28].map((at) => around(smooth, w, h, at))
  // And by its edge: as far as it goes without a step, however light or dark it becomes on the way
  const even = over(over(over(light, w, h, r, 'max'), w, h, r, 'min'), w, h, 1, 'mean').map((v) => Math.log(Math.max(8, v))), step = new Float32Array(n)
  for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) { const i = y * w + x; step[i] = Math.hypot(even[i + 2]! - even[i - 2]!, even[i + 2 * w]! - even[i - 2 * w]!) }
  for (const most of [0.05, 0.08, 0.12, 0.18]) masks.push(reached(step, w, h, most))
  for (const mask of masks) {
    if (!mask) continue
    let area = 0, edge = 0
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x]) { area++; if (!x || !y || x === w - 1 || y === h - 1) edge++ }
    const quad = corners(mask, w, h)
    if (!quad || area < n * 0.12) continue
    const full = Math.abs(quad.reduce((sum, p, i) => { const q = quad[(i + 1) % 4]!; return sum + p[0] * q[1] - q[0] * p[1] }, 0)) / 2, fits = Math.min(area, full) / Math.max(area, full), score = fits - 0.6 * (edge / (2 * (w + h)))
    if (!best || score > best.score) best = { score, mask }
  }
  if (!best || best.score < 0.72) return null
  // (a little within it: nothing of what it lies on)
  const { mask } = best, quad = corners(mask, w, h)!, inside = ([x, y]: Point) => { const i = Math.round(y) * w + Math.round(x); return x >= 0 && y >= 0 && x < w && y < h && !!mask[i] }
  const follow = (a: Point, b: Point): Point[] => {
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]), nx = (b[1] - a[1]) / long, ny = -(b[0] - a[0]) / long, middle: Point = [quad.reduce((s, p) => s + p[0], 0) / 4, quad.reduce((s, p) => s + p[1], 0) / 4], out = (middle[0] - a[0]) * nx + (middle[1] - a[1]) * ny > 0 ? -1 : 1
    // (how far out it goes at each place; what's odd there, a finger say, is evened out by what's beside it)
    const far = (t: number) => { const p = mix(a, b, t), most = long * 0.16; for (let d = most; d > -most; d -= 0.5) if (inside([p[0] + nx * out * d, p[1] + ny * out * d])) return d; return 0 }
    const all = Array.from({ length: 41 }, (_, i) => far(i / 40)), even = all.map((_, i) => { const some = all.slice(Math.max(0, i - 3), i + 4).sort((p, q) => p - q); return some[some.length >> 1]! })
    return [0, 10, 20, 30, 40].map((i) => { const p = mix(a, b, i / 40), d = i && i < 40 && Math.abs(even[i]!) > 1.2 ? even[i]! : 0; const q: Point = [p[0] + nx * out * d, p[1] + ny * out * d]; return [(q[0] + (middle[0] - q[0]) * 0.008) / w, (q[1] + (middle[1] - q[1]) * 0.008) / h] })
  }
  const [tl, tr, br, bl] = quad as [Point, Point, Point, Point]
  return { top: follow(tl, tr), right: follow(tr, br), bottom: follow(bl, br), left: follow(tl, bl) }
}

/** Each place by those up to `r` from it */
export function over(from: Float32Array, w: number, h: number, r: number, how: 'max' | 'min' | 'mean') {
  const pass = (src: Float32Array, across: boolean) => {
    const out = new Float32Array(src.length), step = across ? 1 : w, long = across ? w : h
    for (let k = 0; k < (across ? h : w); k++) for (let i = 0; i < long; i++) {
      const base = across ? k * w : k
      let v = how === 'max' ? -1e9 : how === 'min' ? 1e9 : 0, n = 0
      for (let j = Math.max(0, i - r); j <= Math.min(long - 1, i + r); j++) { const o = src[base + j * step]!; v = how === 'max' ? Math.max(v, o) : how === 'min' ? Math.min(v, o) : v + o; n++ }
      out[base + i * step] = how === 'mean' ? v / n : v
    }
    return out
  }
  return pass(pass(from, true), false)
}
/** The value that has those on either side of it most alike (Otsu) */
function divide(many: Float64Array) {
  const all = many.reduce((a, b) => a + b, 0), sum = many.reduce((s, v, i) => s + v * i, 0)
  let under = 0, low = 0, best = -1, at = 128
  many.forEach((v, i) => { under += v; low += v * i; const rest = all - under; if (!under || !rest) return; const d = low / under - (sum - low) / rest, score = under * rest * d * d; if (score > best) [best, at] = [score, i] })
  return at
}
/** The biggest patch without a step that big in it, and up to that step */
function reached(step: Float32Array, w: number, h: number, most: number): Uint8Array | null {
  const open = step.map((v) => (v > most ? 0 : 1)), all = around(over(open, w, h, 1, 'min'), w, h, 0.5)
  return all && Uint8Array.from(over(Float32Array.from(all), w, h, 2, 'max'))
}
/** The biggest light patch, without holes */
function around(v: Float32Array, w: number, h: number, at: number): Uint8Array | null {
  const label = new Int32Array(w * h), sizes = [0], fill = (start: number, id: number, inside: (i: number) => boolean) => {
    const next = [start]
    let size = 0
    label[start] = id
    while (next.length) {
      const i = next.pop()!, x = i % w
      size++
      for (const [o, ok] of [[i - 1, x > 0], [i + 1, x < w - 1], [i - w, i >= w], [i + w, i < w * (h - 1)]] as const) if (ok && !label[o] && inside(o)) { label[o] = id; next.push(o) }
    }
    return size
  }
  for (let i = 0; i < v.length; i++) if (!label[i] && v[i]! > at) sizes.push(fill(i, sizes.length, (o) => v[o]! > at))
  const most = sizes.indexOf(Math.max(...sizes))
  if (!most) return null
  const mask = Uint8Array.from(label, (l) => (l === most ? 1 : 0))
  // (what isn't reached from the photo's edges is within it)
  label.fill(0)
  for (let i = 0; i < mask.length; i++) { const x = i % w, y = (i / w) | 0; if ((!x || !y || x === w - 1 || y === h - 1) && !mask[i] && !label[i]) fill(i, 1, (o) => !mask[o]) }
  return mask.map((m, i) => (m || !label[i] ? 1 : 0))
}
/** Its four corners, from the top left on round: of what's around it, the four that leave out least */
function corners(mask: Uint8Array, w: number, h: number): Point[] | null {
  const points: Point[] = []
  for (let y = 0; y < h; y++) { let a = -1, b = -1; for (let x = 0; x < w; x++) if (mask[y * w + x]) { if (a < 0) a = x; b = x } if (a >= 0) points.push([a, y], [b, y]) }
  if (points.length < 8) return null
  points.sort((p, q) => p[0] - q[0] || p[1] - q[1])
  const turn = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), half = (all: Point[]) => { const out: Point[] = []; for (const p of all) { while (out.length > 1 && turn(out.at(-2)!, out.at(-1)!, p) <= 0) out.pop(); out.push(p) } out.pop(); return out }
  const hull = [...half(points), ...half([...points].reverse())]
  // (one after another, the one that matters least goes)
  while (hull.length > 4) {
    let least = Infinity, at = 0
    hull.forEach((p, i) => { const a = Math.abs(turn(hull[(i + hull.length - 1) % hull.length]!, p, hull[(i + 1) % hull.length]!)); if (a < least) [least, at] = [a, i] })
    hull.splice(at, 1)
  }
  if (hull.length < 4) return null
  const start = hull.reduce((b, p, i) => (p[0] / w + p[1] / h < hull[b]![0] / w + hull[b]![1] / h ? i : b), 0), round = [0, 1, 2, 3].map((i) => hull[(start + i) % 4]!)
  return turn(round[0]!, round[1]!, round[2]!) > 0 ? round : [round[0]!, round[3]!, round[2]!, round[1]!]
}

// ---- laying it flat
/** From a square to four corners, as it's seen from aside (how far away each corner is, is in it) */
function seen([a, b, c, d]: [Point, Point, Point, Point]) {
  const dx1 = b[0] - c[0], dx2 = d[0] - c[0], dy1 = b[1] - c[1], dy2 = d[1] - c[1], sx = a[0] - b[0] + c[0] - d[0], sy = a[1] - b[1] + c[1] - d[1], det = dx1 * dy2 - dx2 * dy1, g = (sx * dy2 - dx2 * sy) / det, k = (dx1 * sy - sx * dy1) / det
  const m = [b[0] - a[0] + g * b[0], d[0] - a[0] + k * d[0], a[0], b[1] - a[1] + g * b[1], d[1] - a[1] + k * d[1], a[1], g, k, 1] as const
  const to = (u: number, v: number): Point => { const s = m[6] * u + m[7] * v + 1; return [(m[0] * u + m[1] * v + m[2]) / s, (m[3] * u + m[4] * v + m[5]) / s] }
  const i = [m[4] - m[5] * m[7], m[2] * m[7] - m[1], m[1] * m[5] - m[2] * m[4], m[5] * m[6] - m[3], m[0] - m[2] * m[6], m[2] * m[3] - m[0] * m[5], m[3] * m[7] - m[4] * m[6], m[1] * m[6] - m[0] * m[7], m[0] * m[4] - m[1] * m[3]] as const
  const from = ([x, y]: Point): Point => { const s = i[6] * x + i[7] * y + i[8]; return [(i[0] * x + i[1] * y + i[2]) / s, (i[3] * x + i[4] * y + i[5]) / s] }
  return { to, from }
}
/** A smooth curve through five values at 0, ¼, ½, ¾ and 1 */
function curve(at: number[], v: number[]) {
  const slope = at.map((_, i) => (i === 0 ? (v[1]! - v[0]!) / (at[1]! - at[0]!) : i === at.length - 1 ? (v[i]! - v[i - 1]!) / (at[i]! - at[i - 1]!) : (v[i + 1]! - v[i - 1]!) / (at[i + 1]! - at[i - 1]!)))
  return (t: number) => {
    let i = 0
    while (i < at.length - 2 && t > at[i + 1]!) i++
    const d = at[i + 1]! - at[i]!, s = (t - at[i]!) / d, a = s * s * (3 - 2 * s), b = s * (1 - s) * (1 - s), c = -s * s * (1 - s)
    return v[i]! * (1 - a) + v[i + 1]! * a + d * (slope[i]! * b + slope[i + 1]! * c)
  }
}
/** Where in the photo (px) each place of the sheet laid flat is */
export function unroll(edges: Edges, width: number, height: number) {
  const px = (p: Point): Point => [p[0] * width, p[1] * height], own = { top: edges.top.map(px), right: edges.right.map(px), bottom: edges.bottom.map(px), left: edges.left.map(px) }
  const view = seen([own.top[0]!, own.top[4]!, own.bottom[4]!, own.bottom[0]!])
  // How far each edge is from straight, once that's undone; between them, as much of each as it's near
  const off = (points: Point[], side: 'h' | 'v', base: number) => { const all = points.map(view.from), at = all.map((p) => (side === 'h' ? p[0] : p[1])), d = all.map((p) => (side === 'h' ? p[1] : p[0]) - base); d[0] = d[4] = 0; at[0] = 0; at[4] = 1; return at.every((v, i) => !i || v > at[i - 1]! + 0.02) ? curve(at, d) : () => 0 }
  const top = off(own.top, 'h', 0), bottom = off(own.bottom, 'h', 1), left = off(own.left, 'v', 0), right = off(own.right, 'v', 1)
  const to = (u: number, v: number) => view.to(u + (1 - u) * left(v) + u * right(v), v + (1 - v) * top(u) + v * bottom(u)), length = (p: Point[]) => p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i]![0], q[1] - p[i]![1]), 0)
  // How high it is for its width, as far as how it's seen tells: lines that run together are farther away
  const [a, b, c, d] = [own.top[0]!, own.top[4]!, own.bottom[4]!, own.bottom[0]!].map((p) => [p[0] - width / 2, p[1] - height / 2, 1]) as [number[], number[], number[], number[]]
  const cross = (p: number[], q: number[]) => [p[1]! * q[2]! - p[2]! * q[1]!, p[2]! * q[0]! - p[0]! * q[2]!, p[0]! * q[1]! - p[1]! * q[0]!], dot = (p: number[], q: number[]) => p[0]! * q[0]! + p[1]! * q[1]! + p[2]! * q[2]!
  const k2 = dot(cross(a, c), d) / dot(cross(b, c), d), k3 = dot(cross(a, c), b) / dot(cross(d, c), b), n2 = b.map((v, i) => k2 * v - a[i]!), n3 = d.map((v, i) => k3 * v - a[i]!), focal = -(n2[0]! * n3[0]! + n2[1]! * n3[1]!) / (n2[2]! * n3[2]!), long = Math.max(width, height)
  const size = (n: number[]) => Math.sqrt((n[0]! ** 2 + n[1]! ** 2) / focal + n[2]! ** 2), ratio = size(n3) / size(n2), told = focal > (0.4 * long) ** 2 && focal < (6 * long) ** 2 && Number.isFinite(ratio)
  return { to, ratio: told ? ratio : null, wide: Math.max(length(own.top), length(own.bottom)), high: Math.max(length(own.left), length(own.right)) }
}

/** `most`: how long its longer side may be (px) */
export function flatten(photo: Pixels, edges: Edges, most: number): Pixels {
  const { to, wide, high, ratio: told } = unroll(edges, photo.width, photo.height)
  let ratio = told && told / (high / wide) < 2 && told / (high / wide) > 0.5 ? told : high / wide
  // (nearly as paper is, it's that: seen from aside its sides can't be told exactly)
  for (const known of [297 / 210, 210 / 297, 11 / 8.5, 8.5 / 11]) if (Math.abs(ratio / known - 1) < 0.045) { ratio = known; break }
  const by = Math.min(1, most / Math.max(wide, wide * ratio)), width = Math.max(8, Math.round(wide * by)), height = Math.max(8, Math.round(wide * ratio * by)), data = new Uint8ClampedArray(width * height * 4), { data: src, width: w, height: h } = photo
  const N = 96, mesh = Array.from({ length: N + 1 }, (_, j) => Array.from({ length: N + 1 }, (_, i) => to(i / N, j / N)))
  for (let y = 0, o = 0; y < height; y++) {
    const v = ((y + 0.5) / height) * N, j = Math.min(N - 1, v | 0), fv = v - j
    for (let x = 0; x < width; x++, o += 4) {
      const u = ((x + 0.5) / width) * N, i = Math.min(N - 1, u | 0), fu = u - i, a = mesh[j]![i]!, b = mesh[j]![i + 1]!, c = mesh[j + 1]![i]!, d = mesh[j + 1]![i + 1]!
      const sx = Math.max(0, Math.min(w - 1.001, (a[0] * (1 - fu) + b[0] * fu) * (1 - fv) + (c[0] * (1 - fu) + d[0] * fu) * fv - 0.5)), sy = Math.max(0, Math.min(h - 1.001, (a[1] * (1 - fu) + b[1] * fu) * (1 - fv) + (c[1] * (1 - fu) + d[1] * fu) * fv - 0.5))
      const ix = sx | 0, iy = sy | 0, fx = sx - ix, fy = sy - iy, p = (iy * w + ix) * 4
      for (let k = 0; k < 3; k++) data[o + k] = (src[p + k]! * (1 - fx) + src[p + 4 + k]! * fx) * (1 - fy) + (src[p + 4 * w + k]! * (1 - fx) + src[p + 4 * w + 4 + k]! * fx) * fy
      data[o + 3] = 255
    }
  }
  return { data, width, height }
}

// ---- the light
/** How light the paper is, by colours, at each place */
export function lightOn(page: Pixels) {
  const { data, width, height } = page, cell = Math.max(4, Math.round(Math.max(width, height) / 70)), w = Math.ceil(width / cell), h = Math.ceil(height / cell), light = [0, 1, 2].map(() => new Float32Array(w * h))
  // The paper in each square: nearly the lightest there is
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const some: [number, number][] = []
    for (let j = y * cell; j < Math.min(height, (y + 1) * cell); j += 2) for (let i = x * cell; i < Math.min(width, (x + 1) * cell); i += 2) { const p = (j * width + i) * 4; some.push([data[p]! * 0.3 + data[p + 1]! * 0.59 + data[p + 2]! * 0.11, p]) }
    some.sort((a, b) => b[0] - a[0])
    const top = some.slice(Math.floor(some.length * 0.05), Math.max(1, Math.ceil(some.length * 0.25)))
    for (let c = 0; c < 3; c++) light[c]![y * w + x] = top.reduce((s, [, p]) => s + data[p + c]!, 0) / Math.max(1, top.length)
  }
  // (a dark picture isn't paper in the dark: it's lit as what's around it)
  const lit = light.map((l) => over(over(over(l, w, h, 3, 'max'), w, h, 3, 'min'), w, h, 2, 'mean')), all = Float32Array.from(lit[1]!).sort(), usual = all[Math.floor(all.length * 0.7)]!
  const at = (l: Float32Array, x: number, y: number) => { const fx = Math.max(0, Math.min(w - 1.001, x / cell - 0.5)), fy = Math.max(0, Math.min(h - 1.001, y / cell - 0.5)), i = fx | 0, j = fy | 0, a = fx - i, b = fy - j, i1 = Math.min(w - 1, i + 1), j1 = Math.min(h - 1, j + 1); return Math.max(usual * 0.35, (l[j * w + i]! * (1 - a) + l[j * w + i1]! * a) * (1 - b) + (l[j1 * w + i]! * (1 - a) + l[j1 * w + i1]! * a) * b) }
  return { lit, at }
}
/** Paper white wherever light or a shadow fell on it, ink dark; pictures on it keep their colours */
export function evened(page: Pixels, tone: Tone): Pixels {
  if (tone === 'photo') return page
  const { data, width, height } = page, { lit, at } = lightOn(page)
  const out = new Uint8ClampedArray(data.length), step = 4
  for (let y = 0; y < height; y += step) for (let x = 0; x < width; x += step) {
    const paper = lit.map((l) => at(l, x + step / 2, y + step / 2))
    for (let j = y; j < Math.min(height, y + step); j++) for (let i = x; i < Math.min(width, x + step); i++) {
      const p = (j * width + i) * 4, v = [0, 1, 2].map((c) => ((data[p + c]! / paper[c]! - 0.16) / (0.93 - 0.16)) * 255)
      const g = v[0]! * 0.3 + v[1]! * 0.59 + v[2]! * 0.11
      for (let c = 0; c < 3; c++) out[p + c] = tone === 'gray' ? g : v[c]!
      out[p + 3] = 255
    }
  }
  return { data: out, width, height }
}

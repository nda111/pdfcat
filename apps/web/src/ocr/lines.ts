// Finding lines of text in a picture, and reading them, with two small networks (PP-OCR): the first tells how likely each place is text, the second reads a line.
// (Nothing of the window in it: it's for a worker, and can be tried without a browser.)

export type Pixels = { data: Uint8ClampedArray | Uint8Array; width: number; height: number }
export type Point = [number, number]
/** A line's corners, from where its text starts: the top there, the top and the bottom of its end, the bottom there */
export type Quad = [Point, Point, Point, Point]
export type Tensor = { data: Float32Array; dims: readonly number[] }
export type Run = (input: Float32Array, dims: number[]) => Promise<Tensor>

const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1])

/** A picture as a network takes it: its colours one after another (blue first), each less what's usual */
function planes({ data, width, height }: Pixels, usual: number[], spread: number[]) {
  const out = new Float32Array(3 * width * height), all = width * height
  for (let c = 0; c < 3; c++) for (let i = 0; i < all; i++) out[c * all + i] = (data[4 * i + 2 - c]! / 255 - usual[c]!) / spread[c]!
  return out
}

/** Smaller: each of its dots is all of those there were */
export function shrunk({ data, width: w, height: h }: Pixels, width: number, height: number): Pixels {
  const out = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    const y0 = (y * h) / height, y1 = ((y + 1) * h) / height
    for (let x = 0; x < width; x++) {
      const x0 = (x * w) / width, x1 = ((x + 1) * w) / width
      let r = 0, g = 0, b = 0, all = 0
      for (let j = y0 | 0; j < Math.min(h, Math.ceil(y1)); j++) for (let i = x0 | 0; i < Math.min(w, Math.ceil(x1)); i++) {
        const part = (Math.min(j + 1, y1) - Math.max(j, y0)) * (Math.min(i + 1, x1) - Math.max(i, x0)), p = (j * w + i) * 4
        r += data[p]! * part; g += data[p + 1]! * part; b += data[p + 2]! * part; all += part
      }
      const o = (y * width + x) * 4
      out[o] = r / all; out[o + 1] = g / all; out[o + 2] = b / all; out[o + 3] = 255
    }
  }
  return { data: out, width, height }
}

// ---- finding them
/** The smallest rectangle around points, however it's turned */
function tightest(points: Point[]): Quad | null {
  points.sort((p, q) => p[0] - q[0] || p[1] - q[1])
  const turn = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const half = (all: Point[]) => { const out: Point[] = []; for (const p of all) { while (out.length > 1 && turn(out.at(-2)!, out.at(-1)!, p) <= 0) out.pop(); out.push(p) } out.pop(); return out }
  const hull = [...half(points), ...half([...points].reverse())]
  if (hull.length < 3) return null
  let best: { area: number; quad: Quad } | null = null
  hull.forEach((p, i) => {
    const q = hull[(i + 1) % hull.length]!, long = distance(p, q), ux = (q[0] - p[0]) / long, uy = (q[1] - p[1]) / long
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity
    for (const [x, y] of hull) { const a = x * ux + y * uy, b = y * ux - x * uy; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b) }
    const area = (a1 - a0) * (b1 - b0), at = (a: number, b: number): Point => [a * ux - b * uy, a * uy + b * ux]
    if (!best || area < best.area) best = { area, quad: [at(a0, b0), at(a1, b0), at(a1, b1), at(a0, b1)] }
  })
  return best && (best as { quad: Quad }).quad
}
/** From its top left corner on round */
function ordered(q: Quad): Quad {
  const start = q.reduce((b, p, i) => (p[0] + p[1] < q[b]![0] + q[b]![1] ? i : b), 0), round = [0, 1, 2, 3].map((i) => q[(start + i) % 4]!) as Quad
  return (round[1][0] - round[0][0]) * (round[3][1] - round[0][1]) - (round[1][1] - round[0][1]) * (round[3][0] - round[0][0]) > 0 ? round : [round[0], round[3], round[2], round[1]]
}

const SURE = 0.2, USUAL = 0.45, ROOM = 1.4
/** Where there are lines of text. `long`: how big it's looked at (px of its longer side) */
export async function findLines(picture: Pixels, run: Run, long: number): Promise<{ quad: Quad; sure: number }[]> {
  const by = Math.min(1, long / Math.max(picture.width, picture.height)), width = Math.max(32, Math.round((picture.width * by) / 32) * 32), height = Math.max(32, Math.round((picture.height * by) / 32) * 32)
  const { data } = await run(planes(shrunk(picture, width, height), [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]), [1, 3, height, width])
  const found: { quad: Quad; sure: number }[] = [], [kx, ky] = [picture.width / width, picture.height / height], all = Int32Array.from({ length: width * height }, (_, i) => i)
  /** Patches of what's surer than that, among those places */
  const look = (places: Int32Array, least: number) => {
    const open = new Uint8Array(width * height)
    for (const i of places) if (data[i]! > least) open[i] = 1
    for (const start of places) {
      if (!open[start]) continue
      const patch = [start], edge: Point[] = []
      let sum = 0
      open[start] = 0
      for (let k = 0; k < patch.length; k++) {
        const at = patch[k]!, x = at % width, y = (at / width) | 0
        sum += data[at]!
        let inner = 0
        for (let j = Math.max(0, y - 1); j <= Math.min(height - 1, y + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(width - 1, x + 1); i++) {
          const o = j * width + i
          if (data[o]! > least) inner++
          if (open[o]) { open[o] = 0; patch.push(o) }
        }
        if (inner < 9) edge.push([x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1])
      }
      if (patch.length < 12 || sum / patch.length < USUAL) continue
      const tight = tightest(edge)
      if (!tight) continue
      const q = ordered(tight), w = distance(q[0], q[1]), h = distance(q[0], q[3])
      if (Math.min(w, h) < 2) continue
      // (several lines that hang together, by a stamp over them say, leave much of it empty: they come apart where it's less sure)
      if (patch.length < w * h * 0.6 && patch.length > 60 && least < 0.85) { look(Int32Array.from(patch), least + 0.15); continue }
      // (what it finds is a line's middle: as much around that as is usual)
      const out = (w * h * ROOM) / (2 * (w + h)) + (least - SURE) * 0.12 * Math.min(w, h), ux = [(q[1][0] - q[0][0]) / w, (q[1][1] - q[0][1]) / w], uy = [(q[3][0] - q[0][0]) / h, (q[3][1] - q[0][1]) / h]
      found.push({ quad: q.map(([x, y], i) => { const sx = i === 0 || i === 3 ? -out : out, sy = i < 2 ? -out : out; return [(x + ux[0]! * sx + uy[0]! * sy) * kx, (y + ux[1]! * sx + uy[1]! * sy) * ky] }) as Quad, sure: sum / patch.length })
    }
  }
  look(all, SURE)
  return found
}

// ---- reading one
const HIGH = 48
/** A letter or more, and from where to where in its line they are (0 to 1) */
export type Letter = { text: string; from: number; to: number; sure: number; /** what else it might be, and how likely */ alts?: [string, number][] }
export type ReadLine = { letters: Letter[]; sure: number }

/** The line, level, as high as the network takes it */
export function laidOut({ data, width: w, height: h }: Pixels, q: Quad): Pixels {
  const long = (distance(q[0], q[1]) + distance(q[3], q[2])) / 2, high = (distance(q[0], q[3]) + distance(q[1], q[2])) / 2, width = Math.max(16, Math.min(3200, Math.round((long / high) * HIGH))), out = new Uint8ClampedArray(width * HIGH * 4)
  // (as many looks at each dot as it's made smaller by)
  const many = Math.max(1, Math.min(4, Math.round(high / HIGH)))
  for (let y = 0, o = 0; y < HIGH; y++) for (let x = 0; x < width; x++, o += 4) {
    let r = 0, g = 0, b = 0
    for (let j = 0; j < many; j++) for (let i = 0; i < many; i++) {
      const u = (x + (i + 0.5) / many) / width, v = (y + (j + 0.5) / many) / HIGH
      const sx = Math.max(0, Math.min(w - 1.001, (q[0][0] * (1 - u) + q[1][0] * u) * (1 - v) + (q[3][0] * (1 - u) + q[2][0] * u) * v - 0.5)), sy = Math.max(0, Math.min(h - 1.001, (q[0][1] * (1 - u) + q[1][1] * u) * (1 - v) + (q[3][1] * (1 - u) + q[2][1] * u) * v - 0.5))
      const ix = sx | 0, iy = sy | 0, fx = sx - ix, fy = sy - iy, p = (iy * w + ix) * 4, at = (c: number) => (data[p + c]! * (1 - fx) + data[p + 4 + c]! * fx) * (1 - fy) + (data[p + 4 * w + c]! * (1 - fx) + data[p + 4 * w + 4 + c]! * fx) * fy
      r += at(0); g += at(1); b += at(2)
    }
    out[o] = r / many ** 2; out[o + 1] = g / many ** 2; out[o + 2] = b / many ** 2; out[o + 3] = 255
  }
  return { data: out, width, height: HIGH }
}

/** `letters`: those the network knows, the first being none */
export async function readLine(line: Pixels, run: Run, letters: string[]): Promise<ReadLine> {
  const { data, dims } = await run(planes(line, [0.5, 0.5, 0.5], [0.5, 0.5, 0.5]), [1, 3, HIGH, line.width]), steps = dims[1]!, many = dims[2]!, found: Letter[] = []
  let before = 0
  for (let s = 0; s < steps; s++) {
    // (the likeliest four: what it's read as, and what else it might be)
    const top: [number, number][] = [[0, -1], [0, -1], [0, -1], [0, -1]]
    for (let i = 0, o = s * many; i < many; i++, o++) {
      const p = data[o]!
      if (p <= top[3]![1]) continue
      let k = 3
      while (k > 0 && p > top[k - 1]![1]) { top[k] = top[k - 1]!; k-- }
      top[k] = [i, p]
    }
    const [best, sure] = top[0]!, alts = (): [string, number][] => top.slice(1).filter(([i, p]) => i && i !== best && p >= 0.02 && letters[i] !== ' ').map(([i, p]) => [letters[i] ?? '', Math.round(p * 100) / 100])
    if (best && best === before) { const last = found.at(-1)!; last.to = (s + 1) / steps; if (sure > last.sure) { last.sure = sure; last.alts = alts() } }
    else if (best) found.push({ text: letters[best] ?? '', from: s / steps, to: (s + 1) / steps, sure, alts: alts() })
    before = best
  }
  return { letters: found, sure: found.length ? found.reduce((sum, l) => sum + l.sure, 0) / found.length : 0 }
}

/** Where in a line there's ink: each stretch of it across, from the top one to the lowest (0 to 1) */
export function inked({ data, width, height }: Pixels) {
  const many = new Uint32Array(256), light = new Uint8Array(width * height)
  for (let i = 0; i < light.length; i++) { light[i] = data[4 * i]! * 0.3 + data[4 * i + 1]! * 0.59 + data[4 * i + 2]! * 0.11; many[light[i]!]!++ }
  const at = (part: number) => { let sum = 0; return many.findIndex((n) => (sum += n) >= light.length * part) }, paper = at(0.5), dark = at(0.03), pale = at(0.97)
  // (light on dark, it's the other way round)
  const over = pale - paper > paper - dark, mark = over ? (paper + pale) / 2 : (paper + dark) / 2, ink = (i: number) => (over ? light[i]! > mark : light[i]! < mark)
  const across: [number, number][] = [], rows = new Uint32Array(height)
  for (let x = 0; x < width; x++) {
    let some = false
    for (let y = 2; y < height - 2; y++) if (ink(y * width + x)) { some = true; rows[y]!++ }
    if (!some) continue
    const last = across.at(-1)
    if (last && last[1] * width > x - 1.5) last[1] = (x + 1) / width
    else across.push([x / width, (x + 1) / width])
  }
  const least = Math.max(1, rows.reduce((a, b) => Math.max(a, b)) * 0.06), top = rows.findIndex((n) => n >= least), bottom = rows.findLastIndex((n) => n >= least)
  return { across, top: Math.max(0, top) / height, bottom: (bottom < 0 ? height : bottom + 1) / height }
}

/** Letters one under another, upright, put side by side; null: it isn't those */
export function stacked(page: Pixels, q: Quad): Pixels | null {
  const wide = Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]), high = Math.hypot(q[3][0] - q[0][0], q[3][1] - q[0][1]), W = HIGH, H = Math.round((high / wide) * W)
  if (H > W * 40) return null
  // (laid on its side to look for the gaps, which are across it then)
  const side = laidOut(page, [q[3], q[0], q[1], q[2]]), { across } = inked({ ...side }), cells: [number, number][] = []
  // From its top: what's far less high than it's wide belongs to the next
  for (const [a, b] of across.map(([a, b]) => [(1 - b) * H, (1 - a) * H] as [number, number]).reverse()) {
    const last = cells.at(-1)
    if (last && b - last[0] < W * 0.95) last[1] = b
    else cells.push([a, b])
  }
  if (cells.length < 2 || cells.some(([a, b]) => b - a > W * 1.35)) return null
  const at = (v: number): [Point, Point] => [[q[0][0] + (q[3][0] - q[0][0]) * v, q[0][1] + (q[3][1] - q[0][1]) * v], [q[1][0] + (q[2][0] - q[1][0]) * v, q[1][1] + (q[2][1] - q[1][1]) * v]]
  const width = cells.length * HIGH, data = new Uint8ClampedArray(width * HIGH * 4).fill(255)
  cells.forEach(([a, b], i) => {
    const middle = (a + b) / 2, [p0, p1] = at((middle - W / 2) / H), [p3, p2] = at((middle + W / 2) / H), one = laidOut(page, [p0, p1, p2, p3])
    for (let y = 0; y < HIGH; y++) for (let x = 0; x < Math.min(HIGH, one.width); x++) for (let c = 0; c < 3; c++) data[(y * width + i * HIGH + x) * 4 + c] = one.data[(y * one.width + x) * 4 + c]!
  })
  return { data, width, height: HIGH }
}

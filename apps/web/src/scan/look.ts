// What a scanned page needs: how its paper is lit, how dark its ink is, how far its lines are from level, and whether they run up and down.
// (For a worker: nothing of the window in it.)
import { lightOn, type Pixels } from './flatten'

export type Look = {
  /** how light its paper is, place by place (0 to 255 of each colour) */
  light: { data: Uint8ClampedArray<ArrayBuffer>; width: number; height: number }
  /** how dark its ink is, of its paper (0: black) */
  ink: number
  /** its paper isn't white, or not everywhere */
  dim: boolean
  /** its lines go down to the right by that (degrees); 0 if it can't be told */
  slant: number
  /** they run up or down the page */
  sideways: boolean
}
const FINE = 280 // (px: bigger than it has to be, for programs that don't smooth it)
const MOST = 45, rad = Math.PI / 180

export function lookAt(page: Pixels): Look {
  const { data, width: w, height: h } = page, { lit, at } = lightOn(page), by = FINE / Math.max(w, h), width = Math.max(2, Math.round(w * by)), height = Math.max(2, Math.round(h * by)), light = new Uint8ClampedArray(width * height * 4)
  for (let y = 0, o = 0; y < height; y++) for (let x = 0; x < width; x++, o += 4) { for (let c = 0; c < 3; c++) light[o + c] = at(lit[c]!, (x + 0.5) / by, (y + 0.5) / by); light[o + 3] = 255 }
  // Its ink: what's much darker than the paper there. (Not at its edges, where a scanner's lid is seen, nor what's dark all over.)
  const dark: number[] = [], xs: number[] = [], ys: number[] = [], edge = Math.round(Math.min(w, h) * 0.03), part = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = (y * w + x) * 4, l = (Math.min(height - 1, (y * by) | 0) * width + Math.min(width - 1, (x * by) | 0)) * 4; part[y * w + x] = (data[p]! * 0.3 + data[p + 1]! * 0.59 + data[p + 2]! * 0.11) / Math.max(1, light[l]! * 0.3 + light[l + 1]! * 0.59 + light[l + 2]! * 0.11) }
  for (let y = edge; y < h - edge; y++) for (let x = edge; x < w - edge; x++) {
    const i = y * w + x
    if (part[i]! > 0.62) continue
    dark.push(part[i]!)
    // (within a dark patch there's nothing to tell by)
    if (part[i - 4]! < 0.62 && part[i + 4]! < 0.62 && part[i - 4 * w]! < 0.62 && part[i + 4 * w]! < 0.62) continue
    xs.push(x - w / 2)
    ys.push(y - h / 2)
  }
  dark.sort((a, b) => a - b)
  const paper = Float32Array.from({ length: width * height }, (_, i) => Math.min(light[4 * i]!, light[4 * i + 1]!, light[4 * i + 2]!)).sort()
  const every = Math.max(1, Math.floor(xs.length / 60_000)), px = Float32Array.from(xs.filter((_, i) => !(i % every))), py = Float32Array.from(ys.filter((_, i) => !(i % every)))
  const level = px.length > 400 ? slantOf(px, py) : null, upright = px.length > 400 ? slantOf(Float32Array.from(py, (v) => -v), px) : null, sideways = !!level && !!upright && upright.sure && upright.gaps > level.gaps + 0.08, told = sideways ? upright : level
  return { light: { data: light, width, height }, ink: dark.length > 50 ? dark[Math.floor(dark.length * 0.25)]! : 0, dim: paper[Math.floor(paper.length * 0.15)]! < 236, slant: told?.sure && Math.abs(told.angle) >= 0.1 ? told.angle : 0, sideways }
}

/** Seen along its lines there's ink, then none, then ink: at that angle it changes most from one to the next */
function slantOf(xs: Float32Array, ys: Float32Array) {
  const far = xs.reduce((m, x, i) => Math.max(m, Math.hypot(x, ys[i]!)), 0) + 2, many = new Float32Array(Math.ceil(far * 2) + 2)
  const score = (angle: number) => {
    const c = Math.cos(angle * rad), s = Math.sin(angle * rad)
    many.fill(0)
    for (let i = 0; i < xs.length; i++) { const v = ys[i]! * c - xs[i]! * s + far, k = v | 0, f = v - k; many[k]! += 1 - f; many[k + 1]! += f }
    let sum = 0
    for (let i = 2; i < many.length; i++) sum += (many[i]! - many[i - 2]!) ** 2
    return sum
  }
  const coarse: { angle: number; score: number }[] = []
  for (let a = -MOST; a <= MOST; a += 0.5) coarse.push({ angle: a, score: score(a) })
  let best = coarse.reduce((m, o) => (o.score > m.score ? o : m))
  const usual = coarse.map((o) => o.score).sort((a, b) => a - b)[coarse.length >> 1]!
  for (const step of [0.2, 0.05]) for (const a of [-2, -1, 1, 2].map((k) => best.angle + k * step)) { const s = score(a); if (s > best.score) best = { angle: a, score: s } }
  // How much of it is between lines: along them there's nothing there, across them there nearly always is something
  score(best.angle)
  const all = xs.length, ends = [0.03, 0.97].map((part) => { let sum = 0; return many.findIndex((v) => (sum += v) > all * part) }) as [number, number], within = many.slice(ends[0], ends[1] + 1), high = within.toSorted()[Math.floor(within.length * 0.9)]!
  return { ...best, gaps: within.filter((v) => v < high * 0.12).length / within.length, sure: best.score > usual * (Math.abs(best.angle) > 15 ? 2 : 1.5) }
}

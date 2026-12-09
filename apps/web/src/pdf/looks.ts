// What pictures, drawings and lines there are on pages, apart from their text, and which of one document are which of another: by how they look, wherever they are
import type { Part } from './find'
import { drawPage, type Source } from './source'

const WIDE = 800, CELL = 4, APART = 3, EDGE = 2
/** One thing on a page: where (px of its drawing, which is that big), and what it looks like, with a little of what's around it */
export type Seen = { page: number; box: Box; sheet: { width: number; height: number }; image: ImageData }
type Box = { x: number; y: number; w: number; h: number }
/** (by places on the page) `parts`: where they're different, or all of it */
export type Other = { before: { page: number; parts: Part[]; picture: string } | null; after: { page: number; parts: Part[]; picture: string } | null }

/** All on a page; what's within a few points of each other is one thing. `crop`: only what's seen of it */
export async function seenOn(source: Source, index: number, page: number, crop: Part, signal: AbortSignal): Promise<Seen[]> {
  const canvas = await drawPage(source, index, WIDE, signal, 0, 'text', [], 'near')
  signal.throwIfAborted()
  if (!canvas) return []
  const { width, height } = canvas, pen = canvas.getContext('2d', { willReadFrequently: true })!, image = pen.getImageData(0, 0, width, height), { data } = image
  // The paper: the colour there's most of
  const many = new Map<number, number>()
  for (let i = 0; i < data.length; i += 4 * 37) { const c = ((data[i]! >> 3) << 10) | ((data[i + 1]! >> 3) << 5) | (data[i + 2]! >> 3); many.set(c, (many.get(c) ?? 0) + 1) }
  const most = [...many].reduce((a, b) => (b[1] > a[1] ? b : a))[0], paper = [most >> 10, (most >> 5) & 31, most & 31].map((v) => Math.min(255, v * 8 + (v === 31 ? 7 : 4)))
  const cols = Math.ceil(width / CELL), rows = Math.ceil(height / CELL), ink = new Uint8Array(cols * rows), in_ = { x0: crop.left * width, x1: (crop.left + crop.width) * width, y0: crop.top * height, y1: (crop.top + crop.height) * height }
  for (let y = Math.ceil(in_.y0); y < Math.min(height, in_.y1); y++) for (let x = Math.ceil(in_.x0); x < Math.min(width, in_.x1); x++) {
    const i = (y * width + x) * 4
    if (Math.abs(data[i]! - paper[0]!) + Math.abs(data[i + 1]! - paper[1]!) + Math.abs(data[i + 2]! - paper[2]!) > 36) ink[((y / CELL) | 0) * cols + ((x / CELL) | 0)] = 1
  }
  const taken = new Uint8Array(cols * rows), found: Seen[] = []
  for (let start = 0; start < ink.length; start++) {
    if (!ink[start] || taken[start]) continue
    let [x0, y0, x1, y1] = [cols, rows, 0, 0]
    const next = [start]
    taken[start] = 1
    while (next.length) {
      const at = next.pop()!, x = at % cols, y = (at / cols) | 0
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y)
      for (let dy = -APART; dy <= APART; dy++) for (let dx = -APART; dx <= APART; dx++) {
        const nx = x + dx, ny = y + dy, n = ny * cols + nx
        if (nx >= 0 && ny >= 0 && nx < cols && ny < rows && ink[n] && !taken[n]) { taken[n] = 1; next.push(n) }
      }
    }
    const box = trimmed({ x: x0 * CELL, y: y0 * CELL, w: Math.min(width, (x1 + 1) * CELL) - x0 * CELL, h: Math.min(height, (y1 + 1) * CELL) - y0 * CELL }, image, paper)
    if (Math.max(box.w, box.h) >= 6) found.push({ page, box, sheet: { width, height }, image: pen.getImageData(box.x - EDGE, box.y - EDGE, box.w + 2 * EDGE, box.h + 2 * EDGE) })
  }
  return found
}
/** (as close as it gets: what's the same is as big wherever it is) */
function trimmed({ x, y, w, h }: Box, { data, width }: ImageData, paper: number[]): Box {
  const inked = (px: number, py: number) => { const i = (py * width + px) * 4; return Math.abs(data[i]! - paper[0]!) + Math.abs(data[i + 1]! - paper[1]!) + Math.abs(data[i + 2]! - paper[2]!) > 36 }
  const row = (py: number) => { for (let i = x; i < x + w; i++) if (inked(i, py)) return true; return false }, column = (px: number) => { for (let i = y; i < y + h; i++) if (inked(px, i)) return true; return false }
  while (h > 1 && !row(y)) { y++; h-- }
  while (h > 1 && !row(y + h - 1)) h--
  while (w > 1 && !column(x)) { x++; w-- }
  while (w > 1 && !column(x + w - 1)) w--
  return { x, y, w, h }
}

const alike = (a: Box, b: Box) => Math.abs(a.w - b.w) <= Math.max(2, a.w * 0.02) && Math.abs(a.h - b.h) <= Math.max(2, a.h * 0.02)
/** Where two as big as each other differ: cells of the first */
function differing(a: Seen, b: Seen): { x: number; y: number }[] {
  const cols = Math.ceil(a.box.w / CELL), rows = Math.ceil(a.box.h / CELL)
  let best: { x: number; y: number }[] | null = null
  const mean = ({ image: { data, width, height } }: Seen, x0: number, y0: number, c: number) => { let sum = 0, n = 0; for (let y = y0; y < y0 + CELL; y++) for (let x = x0; x < x0 + CELL; x++) if (x >= 0 && y >= 0 && x < width && y < height) { sum += data[(y * width + x) * 4 + c]!; n++ } return n ? sum / n : 255 }
  // (drawn between two pixels, it may be one off)
  for (const [sx, sy] of [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, -1]] as const) {
    const cells: { x: number; y: number }[] = []
    for (let y = 0; y < rows && (!best || cells.length < best.length); y++) for (let x = 0; x < cols; x++) {
      const at = [x * CELL, y * CELL] as const
      if ([0, 1, 2].some((c) => Math.abs(mean(a, EDGE + at[0], EDGE + at[1], c) - mean(b, EDGE + at[0] + sx, EDGE + at[1] + sy, c)) > 46)) cells.push({ x, y })
    }
    if (!best || cells.length < best.length) best = cells
    if (!best.length) break
  }
  return best!
}
const enough = (cells: unknown[], { w, h }: Box) => cells.length > Math.max(1, (w * h) / CELL / CELL / 400)

const part = ({ sheet: { width, height } }: Seen, b: Box): Part => ({ left: b.x / width, top: b.y / height, width: b.w / width, height: b.h / height })
function picture({ image, box }: Seen) {
  const by = Math.min(1, 220 / box.w, 90 / box.h), small = document.createElement('canvas'), whole = document.createElement('canvas')
  whole.width = image.width
  whole.height = image.height
  whole.getContext('2d')!.putImageData(image, 0, 0)
  small.width = Math.max(1, Math.round(box.w * by))
  small.height = Math.max(1, Math.round(box.h * by))
  const pen = small.getContext('2d')!
  pen.imageSmoothingQuality = 'high'
  pen.drawImage(whole, EDGE, EDGE, box.w, box.h, 0, 0, small.width, small.height)
  return small.toDataURL()
}
const side = (s: Seen, boxes: Box[] = [s.box]) => ({ page: s.page, parts: boxes.map((b) => part(s, b)), picture: picture(s) })

/** Cells near each other as one box each */
function together(cells: { x: number; y: number }[], { x, y, w, h }: Box): Box[] {
  const boxes: { x0: number; y0: number; x1: number; y1: number }[] = []
  for (const c of cells) {
    let now = { x0: c.x, y0: c.y, x1: c.x, y1: c.y }
    for (let i = boxes.length - 1; i >= 0; i--) { const b = boxes[i]!; if (now.x0 <= b.x1 + 4 && now.x1 >= b.x0 - 4 && now.y0 <= b.y1 + 4 && now.y1 >= b.y0 - 4) { now = { x0: Math.min(now.x0, b.x0), y0: Math.min(now.y0, b.y0), x1: Math.max(now.x1, b.x1), y1: Math.max(now.y1, b.y1) }; boxes.splice(i, 1) } }
    boxes.push(now)
  }
  if (boxes.length > 12) return [{ x, y, w, h }]
  return boxes.map((b) => ({ x: x + b.x0 * CELL, y: y + b.y0 * CELL, w: Math.min(w - b.x0 * CELL, (b.x1 - b.x0 + 1) * CELL), h: Math.min(h - b.y0 * CELL, (b.y1 - b.y0 + 1) * CELL) }))
}

/** What isn't in both, or looks otherwise. `beside`: the page of the later one that's beside one of the first (-1: none) */
export function othersOf(a: Seen[], b: Seen[], beside: (page: number) => number): Other[] {
  const free = new Set(b), left: Seen[] = [], out: Other[] = [], far = (x: Seen, y: Seen) => { const to = beside(x.page); return (to < 0 ? 50 : Math.abs(to - y.page) * 10) + Math.hypot(x.box.x - y.box.x, x.box.y - y.box.y) / WIDE }
  for (const one of a) {
    const same = [...free].filter((o) => alike(one.box, o.box)).sort((x, y) => far(one, x) - far(one, y)).slice(0, 40).find((o) => !enough(differing(one, o), one.box))
    if (same) free.delete(same)
    else left.push(one)
  }
  for (const one of left) {
    // (the one it has become: as big as it was, or where it was)
    const on = [...free].filter((o) => o.page === beside(one.page)), over = (o: Seen) => { const w = Math.min(one.box.x + one.box.w, o.box.x + o.box.w) - Math.max(one.box.x, o.box.x), h = Math.min(one.box.y + one.box.h, o.box.y + o.box.h) - Math.max(one.box.y, o.box.y), both = w > 0 && h > 0 ? w * h : 0; return both / (one.box.w * one.box.h + o.box.w * o.box.h - both) }
    const now = on.filter((o) => alike(one.box, o.box)).sort((x, y) => far(one, x) - far(one, y))[0] ?? on.filter((o) => over(o) > 0.25).sort((x, y) => over(y) - over(x))[0]
    if (!now) { out.push({ before: side(one), after: null }); continue }
    free.delete(now)
    const boxes = alike(one.box, now.box) ? together(differing(one, now), { ...one.box, x: 0, y: 0 }) : null
    out.push({ before: side(one, boxes?.map((b) => ({ ...b, x: b.x + one.box.x, y: b.y + one.box.y }))), after: side(now, boxes?.map((b) => ({ ...b, x: b.x + now.box.x, y: b.y + now.box.y }))) })
  }
  return [...out, ...[...free].map((o): Other => ({ before: null, after: side(o) }))]
}

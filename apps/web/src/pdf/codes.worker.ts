// Reading QR codes and barcodes in a page's drawing (by ZXing, which is fetched only when a page looks as if it had one)
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader'
import wasmUrl from 'zxing-wasm/reader/zxing_reader.wasm?url'

prepareZXingModule({ overrides: { locateFile: () => wasmUrl } })
export type Read = { text: string; format: string; /** its corners (px) */ corners: [number, number][] }
type Corners = Read['corners']
const centre = (c: Corners) => [c.reduce((n, p) => n + p[0], 0) / c.length, c.reduce((n, p) => n + p[1], 0) / c.length] as const
/** A part of it, bigger or smaller, and turned: what its corners are there, as they are in all of it */
function cut(image: ImageBitmap, { x, y, w, h }: Area, by: number, side: boolean) {
  const wide = Math.max(1, Math.round((side ? h : w) * by)), high = Math.max(1, Math.round((side ? w : h) * by)), pen = new OffscreenCanvas(wide, high).getContext('2d', { willReadFrequently: true })!
  pen.imageSmoothingQuality = 'high'
  pen.fillStyle = '#fff'
  pen.fillRect(0, 0, wide, high)
  if (side) pen.setTransform(0, 1, -1, 0, wide, 0) // (what's on the left is at the top)
  pen.drawImage(image, x, y, w, h, 0, 0, (side ? high : wide), (side ? wide : high))
  return { image: pen.getImageData(0, 0, wide, high), back: ([px, py]: [number, number]): [number, number] => (side ? [x + py / by, y + (wide - px) / by] : [x + px / by, y + py / by]) }
}
/** With its edges steeper, for bars that have run into each other (a few of its pixels wide, as `far` tells) */
function sharper({ data, width, height }: ImageData, far: number) {
  const out = new ImageData(width, height), to = out.data, at = (i: number) => (data[i]! + 2 * data[i + 1]! + data[i + 2]!) / 4
  for (let y = 0; y < height; y++) {
    let sum = 0, many = 0
    for (let x = 0; x < Math.min(far, width); x++) { sum += at((y * width + x) * 4); many++ }
    for (let x = 0; x < width; x++) {
      if (x + far < width) { sum += at((y * width + x + far) * 4); many++ }
      if (x - far - 1 >= 0) { sum -= at((y * width + x - far - 1) * 4); many-- }
      const i = (y * width + x) * 4, v = at(i)
      to[i] = to[i + 1] = to[i + 2] = v + 2 * (v - sum / many)
      to[i + 3] = 255
    }
  }
  return out
}
const FLAT = /qr|matrix|aztec|417|maxi|dxfilm/i // (those that aren't bars alone)
/** Bars are told by a line through them, or a few: their corners, as far up and down as they're the same */
function asTall({ data, width, height }: ImageData, { format, corners, ...read }: Read): Read {
  const [a, b, c, d] = corners as [[number, number], [number, number], [number, number], [number, number]]
  if (FLAT.test(format)) return { format, corners, ...read }
  const from = [(a[0] + d[0]) / 2, (a[1] + d[1]) / 2] as const, to = [(b[0] + c[0]) / 2, (b[1] + c[1]) / 2] as const, long = Math.hypot(to[0] - from[0], to[1] - from[1]), many = Math.min(600, Math.round(long))
  if (many < 20) return { format, corners, ...read }
  const along = [(to[0] - from[0]) / long, (to[1] - from[1]) / long] as const, down = [-along[1], along[0]] as const
  const line = (off: number) => {
    const all = new Float32Array(many)
    let sum = 0, power = 0
    for (let k = 0; k < many; k++) {
      const x = Math.round(from[0] + along[0] * (k / many) * long + down[0] * off), y = Math.round(from[1] + along[1] * (k / many) * long + down[1] * off), i = (y * width + x) * 4
      sum += all[k] = x < 0 || y < 0 || x >= width || y >= height ? 255 : (data[i]! + 2 * data[i + 1]! + data[i + 2]!) / 4
    }
    for (let k = 0; k < many; k++) power += (all[k]! -= sum / many) ** 2
    return { all, power }
  }
  const is = line(0), alike = (off: number) => { const now = line(off); let sum = 0; for (let k = 0; k < many; k++) sum += now.all[k]! * is.all[k]!; return now.power > is.power * 0.1 && sum / Math.sqrt(now.power * is.power || 1) > 0.6 }
  // (over something that lies across them, too)
  const reach = (way: 1 | -1) => { let far = 0; for (let off = 2; off - far < 8 + long * 0.03 && off < long * 3; off += 2) if (alike(off * way)) far = off; return far }
  const before = Math.max(reach(-1), -((a[0] - from[0]) * down[0] + (a[1] - from[1]) * down[1])), after = Math.max(reach(1), (d[0] - from[0]) * down[0] + (d[1] - from[1]) * down[1]), at = (p: readonly [number, number], off: number): [number, number] => [p[0] + down[0] * off, p[1] + down[1] * off]
  return { ...read, format, corners: [at(from, -before), at(to, -before), at(to, after), at(from, after)] }
}
/** Where one may be (px) */
export type Area = { x: number; y: number; w: number; h: number }
const look = async (image: ImageData): Promise<Read[]> => (await readBarcodes(image, { tryHarder: true, tryRotate: true, tryInvert: false, maxNumberOfSymbols: 24 })).filter((f) => f.isValid && f.text.trim()).map(({ text, format, position: p }) => ({ text, format: String(format), corners: [p.topLeft, p.topRight, p.bottomRight, p.bottomLeft].map(({ x, y }): [number, number] => [x, y]) }))

self.onmessage = async ({ data: { id, image, areas } }: MessageEvent<{ id: number; image: ImageData; areas: Area[] }>) => {
  try {
    const all = await createImageBitmap(image), found = await look(image)
    // Thin bars are read at one size and not at another: where there seems to be one that wasn't, it's looked at by itself, at several
    for (const area of areas) {
      const within = (c: Corners) => { const [x, y] = centre(c); return x > area.x && x < area.x + area.w && y > area.y && y < area.y + area.h }
      for (const [by, side, sharp] of [[1, false, false], [1, true, false], [1.5, false, false], [0.6, false, false], [1.35, false, true], [1.35, true, true], [1, false, true]] as const) {
        if (found.some((f) => within(f.corners))) break
        if (area.w * area.h * by * by > 30e6) continue
        const { image: part, back } = cut(all, area, by, side)
        found.push(...(await look(sharp ? sharper(part, Math.round(4 * by)) : part)).map((f) => ({ ...f, corners: f.corners.map(back) })))
      }
    }
    all.close()
    self.postMessage({ id, found: found.map((f) => asTall(image, f)) })
  } catch (e) {
    self.postMessage({ id, error: String(e) })
  }
}

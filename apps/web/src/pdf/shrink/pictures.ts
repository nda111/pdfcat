// Pictures with as many pixels as they need. (In a worker: the browser itself reads and writes JPEG.)
import { PDFArray, PDFHexString, PDFName, PDFNumber, PDFStream, PDFString, type PDFObject } from '@cantoo/pdf-lib'
import { zlibSync } from 'fflate'
import { hasBars } from '../coded'

/** How fine they stay (pixels to an inch, as big as they're drawn), and how closely JPEG keeps to them (0 to 1) */
export type Level = { dpi: number; quality: number }
type Kind = 'gray' | 'rgb' | 'indexed'
export type Pixels = { raw: Uint8Array; kind: Kind; bits: number; table?: Uint8Array }
type Flat = { data: Uint8Array; bits: number; channels: 1 | 3; table?: Uint8Array; predicted: boolean }
export type Made = { width: number; height: number; jpeg?: Uint8Array; flat?: Flat }

/** What a picture's numbers mean; none: not something that can be changed here (ink colours, say) */
export function colours(space: PDFObject | undefined, get: (o: PDFObject | undefined) => PDFObject | undefined, opened: (s: PDFStream) => Uint8Array | null): { kind?: Kind; table?: Uint8Array } {
  const name = String(space instanceof PDFArray ? get(space.get(0)) : space)
  if (name === '/DeviceGray' || name === '/CalGray') return { kind: 'gray' }
  if (name === '/DeviceRGB' || name === '/CalRGB') return { kind: 'rgb' }
  if (!(space instanceof PDFArray)) return {}
  if (name === '/ICCBased') { const about = get(space.get(1)), n = about instanceof PDFStream ? get(about.dict.get(PDFName.of('N'))) : undefined, many = n instanceof PDFNumber ? n.asNumber() : 0; return many === 1 ? { kind: 'gray' } : many === 3 ? { kind: 'rgb' } : {} }
  if (name === '/Indexed') {
    const base = colours(get(space.get(1)), get, opened).kind, t = get(space.get(3)), table = t instanceof PDFStream ? opened(t) : t instanceof PDFString || t instanceof PDFHexString ? t.asBytes() : null
    if (!table || (base !== 'rgb' && base !== 'gray')) return {}
    return { kind: 'indexed', table: base === 'rgb' ? table : Uint8Array.from([...table].flatMap((v) => [v, v, v])) }
  }
  return {}
}

const canvasOf = (width: number, height: number) => { const c = new OffscreenCanvas(width, height), pen = c.getContext('2d', { willReadFrequently: true })!; pen.imageSmoothingQuality = 'high'; return { c, pen } }

function painted({ raw, kind, bits, table }: Pixels, width: number, height: number) {
  const channels = kind === 'rgb' ? 3 : 1, row = Math.ceil((width * channels * bits) / 8)
  if (![1, 2, 4, 8].includes(bits) || raw.length < row * height) return null
  const image = new ImageData(width, height), out = image.data, most = (1 << bits) - 1
  for (let y = 0, o = 0; y < height; y++) for (let x = 0; x < width; x++, o += 4) {
    const at = (c: number) => { const i = x * channels + c; return bits === 8 ? raw[y * row + i]! : (raw[y * row + ((i * bits) >> 3)]! >> (8 - bits - ((i * bits) & 7))) & most }
    if (kind === 'indexed') { const i = at(0) * 3; out[o] = table![i] ?? 0; out[o + 1] = table![i + 1] ?? 0; out[o + 2] = table![i + 2] ?? 0 }
    else if (kind === 'gray') out[o] = out[o + 1] = out[o + 2] = (at(0) * 255) / most
    else { out[o] = (at(0) * 255) / most; out[o + 1] = (at(1) * 255) / most; out[o + 2] = (at(2) * 255) / most }
    out[o + 3] = 255
  }
  return image
}

/** Without loss: by a table if there are few colours, else each row by how it differs from the one above or what's before */
function flat({ data, width, height }: ImageData, gray: boolean): Flat {
  const table = new Map<number, number>(), many = width * height
  if (!gray) for (let i = 0; i < many * 4 && table.size <= 256; i += 4) { const c = (data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!; if (!table.has(c)) table.set(c, table.size) }
  if (!gray && table.size <= 256) {
    const bits = table.size <= 2 ? 1 : table.size <= 4 ? 2 : table.size <= 16 ? 4 : 8, row = Math.ceil((width * bits) / 8), out = new Uint8Array(row * height)
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) { const i = (y * width + x) * 4; out[y * row + ((x * bits) >> 3)]! |= table.get((data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!)! << (8 - bits - ((x * bits) & 7)) }
    return { data: out, bits, channels: 1, table: Uint8Array.from([...table.keys()].flatMap((c) => [c >> 16, (c >> 8) & 255, c & 255])), predicted: false }
  }
  const channels = gray ? 1 : 3, row = width * channels, plain = new Uint8Array(row * height), out = new Uint8Array((row + 1) * height)
  for (let i = 0; i < many; i++) for (let c = 0; c < channels; c++) plain[i * channels + c] = data[i * 4 + c]!
  for (let y = 0; y < height; y++) {
    let best = Infinity, how = 0
    const value = (kind: number, x: number) => { const v = plain[y * row + x]!, left = x >= channels ? plain[y * row + x - channels]! : 0, up = y ? plain[(y - 1) * row + x]! : 0; if (!kind) return v; if (kind === 1) return (v - left) & 255; if (kind === 2) return (v - up) & 255; const corner = y && x >= channels ? plain[(y - 1) * row + x - channels]! : 0, p = left + up - corner, a = Math.abs(p - left), b = Math.abs(p - up), c = Math.abs(p - corner); return (v - (a <= b && a <= c ? left : b <= c ? up : corner)) & 255 }
    for (const kind of [0, 1, 2, 4]) { let sum = 0; for (let x = 0; x < row && sum < best; x++) { const v = value(kind, x); sum += v < 128 ? v : 256 - v } if (sum < best) [best, how] = [sum, kind] }
    out[y * (row + 1)] = how
    for (let x = 0; x < row; x++) out[y * (row + 1) + 1 + x] = value(how, x)
  }
  return { data: out, bits: 8, channels, predicted: true }
}

/** `points`: how wide it's drawn at most (not known: it keeps its pixels). Null: it's as it should be. */
const FOR_BARS = 300 // (pixels to an inch)
export async function recode(from: Pixels | { jpeg: Uint8Array }, about: { width: number; height: number; points?: number; mask: boolean; gray: boolean }, level: Level): Promise<Made | null> {
  const { width, height, points, mask, gray } = about, { dpi, quality } = level
  const lossy = 'jpeg' in from, need = points ? (points / 72) * dpi : width
  if (lossy && components(from.jpeg) === 4) return null
  // (a little more than it needs isn't worth what's lost by it)
  const by = need < width * 0.85 ? Math.max(need / width, 8 / width, 8 / height) : 1, w = Math.max(1, Math.round(width * Math.min(1, by))), h = Math.max(1, Math.round(height * Math.min(1, by)))
  const full = lossy ? null : painted(from, width, height)
  if (!lossy && !full) return null
  const start = await createImageBitmap(lossy ? new Blob([from.jpeg as Uint8Array<ArrayBuffer>], { type: 'image/jpeg' }) : full!, { colorSpaceConversion: 'none', premultiplyAlpha: 'none', ...(w < width ? { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' as const } : {}), ...(lossy ? { imageOrientation: 'none' as const } : {}) } as ImageBitmapOptions)
  const { c, pen } = canvasOf(w, h)
  pen.drawImage(start, 0, 0)
  start.close()
  // (a barcode keeps the pixels that tell its bars apart)
  if (w < width && points && dpi < FOR_BARS && hasBars(pen.getImageData(0, 0, w, h), points)) return recode(from, about, { dpi: FOR_BARS, quality: Math.max(quality, 0.8) })
  const jpeg = mask ? null : new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality })).arrayBuffer())
  if (lossy && !mask) return { width: w, height: h, jpeg: jpeg! }
  const without = flat(w === width && full ? full : pen.getImageData(0, 0, w, h), mask || gray)
  // (drawings and pictures of a screen are kept without loss where that takes about as little)
  return jpeg && jpeg.length < zlibSync(without.data, { level: 9 }).length * 0.7 ? { width: w, height: h, jpeg } : { width: w, height: h, flat: without }
}

/** How many colours a JPEG has */
function components(data: Uint8Array) {
  for (let i = 2; i + 9 < data.length;) {
    if (data[i] !== 0xff) { i++; continue }
    const m = data[i + 1]!
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return data[i + 9]!
    i += m === 0xff ? 1 : m >= 0xd0 && m <= 0xd9 ? 2 : 2 + (data[i + 2]! << 8) + data[i + 3]!
  }
  return 0
}

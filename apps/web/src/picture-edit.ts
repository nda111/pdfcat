// How a picture placed in Markup is changed: its colours (brightness, contrast, hue, gamma, a tone curve), the part of it that's
// shown (a crop, in parts of it as it's upright) and the shape it's cut to. The picture itself is kept as it was: these are only
// said, so any of them can be changed again, or taken back. On the page they're shown by the browser's own filters, at once however
// big the picture is; saved, the picture is made anew with them, at its full size, so that other programs show it so too.
// (The same numbers make both: the colours by one table for each of red, green and blue, and the hue's matrix the browser uses.)
import type { Box, Point } from './markup'
import { shapeIn, stepsOf, type ShapeName } from './shapes'

/** The shapes a picture can be cut to */
export const CLIPS = ['rect', 'round', 'ellipse', 'triangle', 'diamond', 'pentagon', 'hexagon', 'star', 'heart'] as const satisfies readonly ShapeName[]
export type Clip = (typeof CLIPS)[number]

export type PictureEdit = {
  /** -100 to 100 */
  brightness?: number
  /** -100 to 100 */
  contrast?: number
  /** turned round the colour wheel, -180 to 180 degrees */
  hue?: number
  /** 0.2 to 5: more than 1 lightens what's between dark and light, less darkens it */
  gamma?: number
  /** how light each lightness comes out, 0 to 1 either way, by points from the darkest to the lightest (both ends among them) */
  curve?: Point[]
  /** the part of it shown, of it upright (0 to 1) */
  crop?: Box
  /** cut to that shape (a rectangle: not cut) */
  clip?: Clip
}

export const WHOLE: Box = { left: 0, top: 0, width: 1, height: 1 }
export const STRAIGHT: Point[] = [[0, 0], [1, 1]]
export const LIMITS = { brightness: [-100, 100], contrast: [-100, 100], hue: [-180, 180], gamma: [0.2, 5] } as const

/** Whether its colours are changed at all */
export const recoloured = (e: PictureEdit | undefined) =>
  !!e && (!!e.brightness || !!e.contrast || !!e.hue || (e.gamma !== undefined && Math.abs(e.gamma - 1) > 1e-3) || (!!e.curve && !isStraight(e.curve)))
const isStraight = (curve: Point[]) => curve.length === 2 && curve[0]![0] === 0 && curve[0]![1] === 0 && curve[1]![0] === 1 && curve[1]![1] === 1
const isWhole = (b: Box | undefined) => !b || (b.left <= 1e-6 && b.top <= 1e-6 && b.width >= 1 - 1e-6 && b.height >= 1 - 1e-6)
/** Whether it's changed in any way */
export const isEdited = (e: PictureEdit | undefined) => recoloured(e) || !isWhole(e?.crop) || (!!e?.clip && e.clip !== 'rect')
/** Without what's as it would be anyway; undefined: nothing's changed */
export function tidied(e: PictureEdit): PictureEdit | undefined {
  const out: PictureEdit = {}
  if (e.brightness) out.brightness = e.brightness
  if (e.contrast) out.contrast = e.contrast
  if (e.hue) out.hue = e.hue
  if (e.gamma !== undefined && Math.abs(e.gamma - 1) > 1e-3) out.gamma = e.gamma
  if (e.curve && !isStraight(e.curve)) out.curve = e.curve
  if (!isWhole(e.crop)) out.crop = e.crop
  if (e.clip && e.clip !== 'rect') out.clip = e.clip
  return Object.keys(out).length ? out : undefined
}

/** The tone curve through its points, smoothly and never turning back (monotone cubic, Fritsch and Carlson) */
export function curveOf(points: Point[]): (x: number) => number {
  const p = [...points].sort((a, b) => a[0] - b[0])
  const n = p.length
  if (n < 2) return (x) => x
  const d = p.slice(1).map((b, i) => (b[1] - p[i]![1]) / Math.max(1e-6, b[0] - p[i]![0]))
  const m = p.map((_, i) => (i === 0 ? d[0]! : i === n - 1 ? d[n - 2]! : d[i - 1]! * d[i]! <= 0 ? 0 : (d[i - 1]! + d[i]!) / 2))
  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(d[i]!) < 1e-9) { m[i] = m[i + 1] = 0; continue }
    const a = m[i]! / d[i]!, b = m[i + 1]! / d[i]!, s = a * a + b * b
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]!; m[i + 1] = t * b * d[i]! }
  }
  return (x) => {
    if (x <= p[0]![0]) return p[0]![1]
    if (x >= p[n - 1]![0]) return p[n - 1]![1]
    let i = 0
    while (x > p[i + 1]![0]) i++
    const [x0, y0] = p[i]!, [x1, y1] = p[i + 1]!, h = x1 - x0, t = (x - x0) / h, t2 = t * t, t3 = t2 * t
    return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * m[i]! + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * h * m[i + 1]!
  }
}

/** How light each of 256 lightnesses comes out (0 to 1): brightness, then contrast, then gamma, then the curve */
export function tableOf(e: PictureEdit): number[] {
  const curve = e.curve ? curveOf(e.curve) : null, gamma = e.gamma ?? 1, lift = (e.brightness ?? 0) / 200
  const c = Math.max(-99, Math.min(99, e.contrast ?? 0)) / 100, steep = Math.tan(((c + 1) * Math.PI) / 4)
  return Array.from({ length: 256 }, (_, v) => {
    let x = v / 255 + lift
    x = (x - 0.5) * steep + 0.5
    x = Math.max(0, Math.min(1, x)) ** (1 / gamma)
    if (curve) x = curve(x)
    return Math.max(0, Math.min(1, x))
  })
}

/** The hue turned, as the browser's own filter does it (feColorMatrix's hueRotate): a 3 × 3 matrix by rows */
export function hueMatrix(degrees: number): number[] {
  const a = Math.cos((degrees * Math.PI) / 180), b = Math.sin((degrees * Math.PI) / 180)
  return [
    0.213 + a * 0.787 - b * 0.213, 0.715 - a * 0.715 - b * 0.715, 0.072 - a * 0.072 + b * 0.928,
    0.213 - a * 0.213 + b * 0.143, 0.715 + a * 0.285 + b * 0.14, 0.072 - a * 0.072 - b * 0.283,
    0.213 - a * 0.213 - b * 0.787, 0.715 - a * 0.715 + b * 0.715, 0.072 + a * 0.928 + b * 0.072,
  ]
}

/** The outline it's cut to, in a box that wide and high, as an SVG path; null: a rectangle */
export function clipPathOf(clip: Clip | undefined, width: number, height: number): string | null {
  if (!clip || clip === 'rect') return null
  return stepsOf(shapeIn(clip, { left: 0, top: 0, width, height }, width / height), (p) => `${p[0]} ${p[1]}`)
}

/** What the picture's colours are changed by, as the browser's filter: put into an SVG's <filter> (hue first, then each colour's table) */
export function filterParts(e: PictureEdit): { hue: string | null; table: string | null } {
  return {
    hue: e.hue ? String(e.hue) : null,
    table: e.brightness || e.contrast || (e.gamma !== undefined && Math.abs(e.gamma - 1) > 1e-3) || (e.curve && !isStraight(e.curve)) ? tableOf(e).map((v) => v.toFixed(4)).join(' ') : null,
  }
}

/** A short name for what it's changed by: the same, the same filter or cut */
export const editKey = (e: PictureEdit) => JSON.stringify([e.brightness, e.contrast, e.hue, e.gamma, e.curve, e.crop, e.clip])

/**
 * The picture made anew as it's changed, at its full size (of what's shown of it): what's saved into the PDF. As a PNG where it's cut
 * to a shape, or was a PNG (it may be see-through), else a JPEG again. The same picture changed the same way is made once.
 */
const made = new WeakMap<Blob, Map<string, Promise<Blob>>>()
export function edited(picture: { blob: Blob; width: number; height: number }, e: PictureEdit | undefined): Promise<Blob> {
  if (!isEdited(e)) return Promise.resolve(picture.blob)
  const key = editKey(e!), known = made.get(picture.blob) ?? new Map<string, Promise<Blob>>()
  made.set(picture.blob, known)
  if (!known.has(key)) known.set(key, makeEdited(picture.blob, e!))
  return known.get(key)!
}

async function makeEdited(blob: Blob, e: PictureEdit): Promise<Blob> {
  const image = await createImageBitmap(blob), crop = e.crop ?? WHOLE
  const sx = Math.round(crop.left * image.width), sy = Math.round(crop.top * image.height)
  const w = Math.max(1, Math.round(crop.width * image.width)), h = Math.max(1, Math.round(crop.height * image.height))
  const canvas = new OffscreenCanvas(w, h), pen = canvas.getContext('2d')!
  pen.drawImage(image, sx, sy, w, h, 0, 0, w, h)
  image.close()
  if (recoloured(e)) {
    const all = pen.getImageData(0, 0, w, h), px = all.data, table = tableOf(e).map((v) => Math.round(v * 255)), turn = e.hue ? hueMatrix(e.hue) : null
    for (let i = 0; i < px.length; i += 4) {
      let r = px[i]!, g = px[i + 1]!, b = px[i + 2]!
      if (turn) {
        const nr = turn[0]! * r + turn[1]! * g + turn[2]! * b, ng = turn[3]! * r + turn[4]! * g + turn[5]! * b, nb = turn[6]! * r + turn[7]! * g + turn[8]! * b
        r = Math.max(0, Math.min(255, Math.round(nr)))
        g = Math.max(0, Math.min(255, Math.round(ng)))
        b = Math.max(0, Math.min(255, Math.round(nb)))
      }
      px[i] = table[r]!
      px[i + 1] = table[g]!
      px[i + 2] = table[b]!
    }
    pen.putImageData(all, 0, 0)
  }
  const outline = clipPathOf(e.clip, w, h)
  if (outline) {
    pen.globalCompositeOperation = 'destination-in'
    pen.fill(new Path2D(outline))
  }
  return canvas.convertToBlob(!outline && blob.type === 'image/jpeg' ? { type: 'image/jpeg', quality: 0.95 } : { type: 'image/png' })
}

/**
 * Where its box is, cropped anew: what's shown of it stays where it is on the page and as big, the rest of it as it'd be around
 * that (the box grows or shrinks to the part shown). `size`: the page's, as the marks are drawn on it; `way` and `turned` as the mark's.
 */
export function boxCropped(box: Box, from: Box, to: Box, size: { width: number; height: number }, way: number, turned = 0): Box {
  const [bw, bh] = [box.width * size.width, box.height * size.height], [wide, high] = way % 2 ? [bh, bw] : [bw, bh]
  const W = wide / from.width, H = high / from.height
  // (the middle of the new part from the old one's, the picture upright; then turned as it's shown: by its way and its angle)
  const u = (to.left + to.width / 2 - (from.left + from.width / 2)) * W, v = (to.top + to.height / 2 - (from.top + from.height / 2)) * H
  const angle = ((turned - 90 * way) * Math.PI) / 180, dx = u * Math.cos(angle) - v * Math.sin(angle), dy = u * Math.sin(angle) + v * Math.cos(angle)
  const nw = to.width * W, nh = to.height * H, [pw, ph] = way % 2 ? [nh, nw] : [nw, nh]
  const cx = box.left * size.width + bw / 2 + dx, cy = box.top * size.height + bh / 2 + dy
  return { left: (cx - pw / 2) / size.width, top: (cy - ph / 2) / size.height, width: pw / size.width, height: ph / size.height }
}

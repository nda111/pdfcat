// The pictures in a document, to be taken out of it on their own:
// - on a page, what's drawn as one picture: an image, or a figure of lines, shapes and words (as the other tools find them: regions.ts),
//   with the image it is when it's only that, to be taken at its own size;
// - every image in it, as it's in the file (its pixels, not the page's drawing of them), for a ZIP.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { zip } from '../zip'
import { regionsOf } from './regions'
import { shapesOf, type Box } from './shapes'
import { getPage, pageText, type Source } from './source'

/** On a page (pt, from its top left, as it is in its file). `image`: it's one image and nothing more, by pdf.js's name for it */
export type Figure = { box: Box; image?: string }

const SMALLEST = 28 // (pt: a figure smaller than this either way is a sign, a logo or a rule, not one to take)
const LEAST_PIXELS = 24 // (an image smaller than this either way is a dot, a line or a pattern)
const area = (b: Box) => Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0)
const overlap = (a: Box, b: Box) => area({ x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) })
const big = (b: Box) => b.x1 - b.x0 >= SMALLEST && b.y1 - b.y0 >= SMALLEST

const known = new WeakMap<Source, Map<number, Promise<Figure[]>>>()
/** The figures on a page, found once */
export function figuresOn(source: Source, index: number): Promise<Figure[]> {
  let pages = known.get(source)
  if (!pages) known.set(source, (pages = new Map()))
  if (!pages.has(index)) pages.set(index, find(source, index).catch((e) => { pages!.delete(index); throw e }))
  return pages.get(index)!
}

async function find(source: Source, index: number): Promise<Figure[]> {
  const size = source.sizes[index]!, page = { width: size.width, height: size.height }
  const [pieces, { shapes, images, others, pictures }] = await Promise.all([pageText(source, index), getPage(source, index).then((p) => shapesOf(p, 0))])
  const whole = area({ x0: 0, y0: 0, x1: page.width, y1: page.height })
  const found: Figure[] = regionsOf(pieces, shapes, images, page, others).regions
    .filter((r) => r.kind === 'picture' && big(r.box) && area(r.box) < whole * 0.97).map((r) => ({ box: r.box }))
  // (an image that's no part of one found: a page that's all one scan, say, is still a picture to take)
  for (const p of pictures) if (big(p.box) && !found.some((f) => overlap(p.box, f.box) > area(p.box) * 0.5)) found.push({ box: p.box })
  for (const f of found) {
    const within = pictures.filter((p) => overlap(p.box, f.box) > area(p.box) * 0.5)
    if (within.length === 1 && area(within[0]!.box) >= area(f.box) * 0.85) f.image = within[0]!.id
  }
  // (the smaller first: one within another is pointed at before what's around it)
  return found.sort((a, b) => area(a.box) - area(b.box))
}

/** An image of a page as pdf.js has it (it may have let it go: it's read again then) */
async function imageOf(page: PDFPageProxy, id: string): Promise<{ width: number; height: number; kind?: number; data?: Uint8ClampedArray; bitmap?: ImageBitmap } | null> {
  const objs = id.startsWith('g_') ? page.commonObjs : page.objs
  if (!objs.has(id)) await page.getOperatorList()
  if (!objs.has(id)) return null
  return objs.get(id) as never
}

/** Its pixels on a canvas, as they are in the file */
function pixels(image: NonNullable<Awaited<ReturnType<typeof imageOf>>>): OffscreenCanvas | null {
  const { width, height } = image
  if (!width || !height) return null
  const canvas = new OffscreenCanvas(width, height), pen = canvas.getContext('2d')!
  if (image.bitmap) {
    pen.drawImage(image.bitmap, 0, 0)
    return canvas
  }
  const from = image.data
  if (!from) return null
  const out = pen.createImageData(width, height), to = out.data
  if (image.kind === pdfjs.ImageKind.RGBA_32BPP) to.set(from.subarray(0, to.length))
  else if (image.kind === pdfjs.ImageKind.RGB_24BPP) for (let i = 0, j = 0; j < to.length; i += 3, j += 4) [to[j], to[j + 1], to[j + 2], to[j + 3]] = [from[i]!, from[i + 1]!, from[i + 2]!, 255]
  else if (image.kind === pdfjs.ImageKind.GRAYSCALE_1BPP) {
    // (a bit for each, its rows begun at a new byte; 1 is white)
    const row = (width + 7) >> 3
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const v = from[y * row + (x >> 3)]! & (128 >> (x & 7)) ? 255 : 0, j = (y * width + x) * 4
      to[j] = to[j + 1] = to[j + 2] = v
      to[j + 3] = 255
    }
  } else return null
  pen.putImageData(out, 0, 0)
  return canvas
}

const MOST_SIDE = 8000, MOST_PIXELS = 40e6, ROOM = 4 // (pt) // (as big as a canvas may well be)

/** A figure as a picture: the image it is, at its own size; else the page's drawing of that part, fine enough to print (about 300 dpi) */
export async function figurePicture(source: Source, index: number, figure: Figure): Promise<OffscreenCanvas> {
  const page = await getPage(source, index)
  if (figure.image) {
    const image = await imageOf(page, figure.image).catch(() => null), canvas = image && pixels(image)
    if (canvas) return canvas
  }
  // (a little room around it: its outer lines are on its edge)
  const size = { width: page.view[2]! - page.view[0]!, height: page.view[3]! - page.view[1]! }, turned = page.rotate % 180 !== 0, most = turned ? { x: size.height, y: size.width } : { x: size.width, y: size.height }
  const box = { x0: Math.max(0, figure.box.x0 - ROOM), y0: Math.max(0, figure.box.y0 - ROOM), x1: Math.min(most.x, figure.box.x1 + ROOM), y1: Math.min(most.y, figure.box.y1 + ROOM) }, w = box.x1 - box.x0, h = box.y1 - box.y0
  const scale = Math.max(1, Math.min(300 / 72, MOST_SIDE / Math.max(w, h), Math.sqrt(MOST_PIXELS / (w * h))))
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)))
  const viewport = page.getViewport({ scale, offsetX: -box.x0 * scale, offsetY: -box.y0 * scale })
  const pen = canvas.getContext('2d')!
  pen.fillStyle = '#fff'
  pen.fillRect(0, 0, canvas.width, canvas.height)
  await page.render({ canvas: canvas as unknown as HTMLCanvasElement, canvasContext: pen as unknown as CanvasRenderingContext2D, viewport }).promise
  return canvas
}

/** Every image in a document (each once, however often it's shown), as PNG files in a ZIP; null if there are none */
export async function imagesZip(source: Source, stem: string, progress: (done: number) => void, signal: AbortSignal): Promise<{ zip: Blob; count: number } | null> {
  const parts: Blob[] = [], pack = zip((part) => { parts.push(part) }), seen = new Set<string>(), pages = source.sizes.length, digits = String(pages).length
  let count = 0
  for (let index = 0; index < pages; index++) {
    signal.throwIfAborted()
    const page = await getPage(source, index), { pictures } = await shapesOf(page, 0)
    let n = 0
    for (const { id } of pictures) {
      const image = await imageOf(page, id).catch(() => null)
      if (!image || image.width < LEAST_PIXELS || image.height < LEAST_PIXELS) continue
      const canvas = pixels(image)
      if (!canvas) continue
      const png = await canvas.convertToBlob({ type: 'image/png' })
      // (the same image on many pages, a logo say: once)
      const key = await crypto.subtle.digest('SHA-256', await png.arrayBuffer()).then((d) => btoa(String.fromCharCode(...new Uint8Array(d))))
      if (seen.has(key)) continue
      seen.add(key)
      await pack.add(`${stem}-p${String(index + 1).padStart(digits, '0')}-${++n}.png`, png)
      count++
    }
    progress((index + 1) / pages)
  }
  if (!count) return null
  await pack.end()
  return { zip: new Blob(parts, { type: 'application/zip' }), count }
}

// QR codes and barcodes on pages: found in what's drawn of a page that's read, once for each
import { useSyncExternalStore } from 'react'
import type { Area, Read } from './codes.worker'
import { codedAreas } from './coded'
import { drawPage, type Source } from './source'

/** `part`: where it is, in parts of the page */
export type Code = { text: string; /** "QRCode", "EAN-13" and the like */ format: string; part: { left: number; top: number; width: number; height: number } }
const known = new WeakMap<Source, Map<number, Code[]>>(), listeners = new Set<() => void>(), NONE: Code[] = []

let worker: Worker | undefined, asked = 0, resting = 0
const waiting = new Map<number, (found: Read[]) => void>()
function read(image: ImageData, areas: Area[]): Promise<Read[]> {
  if (!worker) {
    worker = new Worker(new URL('./codes.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = ({ data }: MessageEvent<{ id: number; found?: Read[]; error?: string }>) => {
      if (data.error) console.error(data.error)
      waiting.get(data.id)?.(data.found ?? [])
      waiting.delete(data.id)
    }
  }
  const id = ++asked
  clearTimeout(resting)
  return new Promise<Read[]>((done) => {
    waiting.set(id, done)
    worker!.postMessage({ id, image, areas }, [image.data.buffer])
  }).finally(() => {
    // (it goes when there's been nothing to read for a while)
    if (waiting.size) return
    clearTimeout(resting)
    resting = window.setTimeout(() => { worker?.terminate(); worker = undefined }, 20_000)
  })
}

const FINE = [400, 300, 600, 230] // (pixels to an inch)
/** Looks for them in a page's drawing (that's as it was: nothing of it is kept) */
export async function lookForCodes(source: Source, index: number, canvas: HTMLCanvasElement) {
  const pages = known.get(source) ?? new Map<number, Code[]>()
  known.set(source, pages)
  if (pages.has(index) || canvas.width < 240) return // (it's looked at finer below: this tells only where)
  pages.set(index, NONE)
  // (whether there's one is told by a small copy: it's looked for on every page that's read)
  const wide = Math.min(900, canvas.width), small = new OffscreenCanvas(wide, Math.max(1, Math.round((canvas.height * wide) / canvas.width))), pen = small.getContext('2d', { willReadFrequently: true })!
  pen.drawImage(canvas, 0, 0, small.width, small.height)
  const page = source.sizes[index]!, areas = codedAreas(pen.getImageData(0, 0, small.width, small.height), page.width)
  if (!areas.length) return
  // Read at one size, thin bars may be told apart that aren't at another (a small picture of them, made bigger, has some thicker than others): as long as there's
  // a place that seems to have one and nothing's been found in it, it's drawn at the next
  const found: Code[] = [], inside = (c: Code['part'], a: Code['part']) => { const x = c.left + c.width / 2, y = c.top + c.height / 2; return x > a.left && x < a.left + a.width && y > a.top && y < a.top + a.height }
  for (const dpi of FINE) {
    const left = areas.filter((a) => !found.some((f) => inside(f.part, a)))
    if (!left.length) break
    const finer = await drawPage(source, index, Math.min(5000, (page.width / 72) * dpi), new AbortController().signal, 0, undefined, [], 'near')
    if (!finer) return void pages.delete(index)
    const { width, height } = finer, image = finer.getContext('2d')!.getImageData(0, 0, width, height)
    finer.width = finer.height = 0
    for (const { text, format, corners } of await read(image, left.map((a) => ({ x: a.left * width, y: a.top * height, w: Math.min(1 - a.left, a.width) * width, h: Math.min(1 - a.top, a.height) * height })))) {
      // (with some room around it. A barcode may be told by no more than a line through it: that's as high as a finger.)
      const xs = corners.map((c) => (c[0] / width) * page.width), ys = corners.map((c) => (c[1] / height) * page.height), [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
      const room = (size: number, other: number) => Math.max(7, Math.min(14, other * 0.08), (24 - size) / 2), dx = room(x1 - x0, y1 - y0), dy = room(y1 - y0, x1 - x0), x = Math.max(0, x0 - dx), y = Math.max(0, y0 - dy)
      const part = { left: x / page.width, top: y / page.height, width: (Math.min(page.width, x1 + dx) - x) / page.width, height: (Math.min(page.height, y1 + dy) - y) / page.height }
      if (!found.some((f) => f.text === text && inside(part, f.part))) found.push({ text, format, part })
    }
  }
  if (!found.length) return
  pages.set(index, found)
  listeners.forEach((tell) => tell())
}
export const useCodes = (source: Source, index: number) => useSyncExternalStore((tell) => { listeners.add(tell); return () => void listeners.delete(tell) }, () => known.get(source)?.get(index) ?? NONE)

/** The address in one, if it's the web's */
export const addressIn = (text: string) => { const t = text.trim(); return /^https?:\/\/\S+$/i.test(t) && URL.canParse(t) ? new URL(t).href : /^www\.\S+\.\S+$/i.test(t) ? `https://${t}` : null }
/** What it's called, for who sees it */
export const isQr = (format: string) => /qr/i.test(format)

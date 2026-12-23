// The PDF files opened: their bytes (for saving) and pdf.js's view of them (for drawing).
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import { mayOpen } from '../address'
import { VIEWING } from '../windows'
import { unseenToo } from './frames'
import { pdfiumDraw, pdfiumForget } from './pdfium'
import type { LockInfo } from './protect'
import type { Signature } from './signs'
import type { TextPage } from './unseen-text'
import { isMade } from './made-links'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl
pdfjs.GlobalWorkerOptions.rendererSrc = new URL('pdfjs/renderer.mjs', document.baseURI).href // (pages are drawn in a worker too: drawing one here would hold up scrolling. See vite.config.ts.)
const asset = (dir: string) => new URL(`pdfjs/${dir}/`, document.baseURI).href

export type FileHandle = FileSystemFileHandle

export type Source = {
  id: string
  /** where it was opened from, if the browser told: saving starts there */
  handle?: FileHandle
  blob: Blob
  /** each page's size in points, as it's shown (its own rotation applied) */
  sizes: { width: number; height: number }[]
  /** what its lock was, before it was taken off to be opened */
  lock?: LockInfo
  /** the signatures it had as it was opened */
  signatures?: Signature[]
}

/** It's encrypted. `needs` its password, or (it opens without) leave to change it, which it doesn't give. */
export class LockedError extends Error {
  constructor(readonly needs: 'password' | 'leave') { super('locked') }
}

const sources = new Map<string, Source>()
export const getSource = (id: string) => sources.get(id)
export const sourceIds = () => [...sources.keys()]
/** One kept from the last visit, or opened in another tab */
export const addSource = (source: Source) => void sources.set(source.id, source)

// pdf.js's view of each, made when it's drawn: many may be open, few looked at. Those last used are kept.
const parsed = new Map<string, Promise<pdfjs.PDFDocumentProxy>>()
const drawing = new Map<string, number>() // how many pages of each are being drawn
const KEEP = 2 // (each holds its file's pictures as unpacked, its fonts...: another one looked at again is opened again, in a moment)
// (pictures are unpacked by pdf.js, not by the browser, which is a little faster at first but keeps up to half a gigabyte of them)
const parse = (data: ArrayBuffer) => pdfjs.getDocument({
  data, isImageDecoderSupported: false, fontExtraProperties: true, // (what its fonts are called: bold, italic and the like are told by that)
  cMapUrl: asset('cmaps'), standardFontDataUrl: asset('standard_fonts'), wasmUrl: asset('wasm'), iccUrl: asset('iccs'),
})
function pdfOf(source: Source) {
  let pdf = parsed.get(source.id)
  pdf ??= source.blob.arrayBuffer().then((data) => parse(data).promise)
  parsed.delete(source.id)
  parsed.set(source.id, pdf) // (last: the one last used)
  for (const id of [...parsed.keys()].slice(0, -KEEP)) if (!drawing.get(id)) forget(id)
  return pdf
}

/** Opens a file. Throws LockedError for one encrypted (a password, or editing restricted), others if it's no PDF. */
export async function openSource(file: Blob, handle?: FileHandle, progress: (done: number) => void = () => {}, signal?: AbortSignal): Promise<Source> {
  // (kept in memory, not as the File: one changed on disk, as by saving over it, can't be read any more)
  const data = await file.arrayBuffer()
  const blob = new Blob([data], { type: 'application/pdf' })
  const task = parse(data)
  try {
    const pdf = await task.promise
    progress(0.2)
    let measured = 0
    const { info } = await pdf.getMetadata()
    if ((info as { EncryptFilterName?: string | null }).EncryptFilterName) throw new LockedError('leave')
    const sizes = await Promise.all(
      Array.from({ length: pdf.numPages }, async (_, i) => {
        const { width, height } = (await pdf.getPage(i + 1)).getViewport({ scale: 1 })
        signal?.throwIfAborted()
        if (++measured % Math.max(1, Math.round(pdf.numPages / 50)) === 0) progress(0.2 + (0.8 * measured) / pdf.numPages) // (a step a fiftieth at most: the ring eases between them)
        return { width, height }
      }),
    )
    const source: Source = { id: crypto.randomUUID(), handle, blob, sizes }
    sources.set(source.id, source)
    parsed.set(source.id, Promise.resolve(pdf))
    return source
  } catch (e) {
    void task.destroy()
    throw e instanceof Error && e.name === 'PasswordException' ? new LockedError('password') : e
  }
}

// What pdf.js keeps of a page it has read (its pictures above all, as big as they are unpacked) goes soon after it's been used last, and what it keeps of
// the whole file once nothing is read of it for a while. Read again, it takes a moment. Who looks at a page's parts by itself has some time for that.
const uses = new Map<string, { until: number; timer: number; running: number }>(), resting = new Map<string, number>()
const SOON = 250, LOOKED_AT = 10_000, REST = 2500
function use(source: Source, index: number, page: pdfjs.PDFPageProxy, time = SOON) {
  const key = `${source.id} ${index}`, now = uses.get(key) ?? { until: 0, timer: 0, running: 0 }
  uses.set(key, now)
  now.running++
  clearTimeout(now.timer)
  clearTimeout(resting.get(source.id))
  /** (used: to be called once) */
  return () => {
    now.running--
    now.until = Math.max(now.until, performance.now() + time)
    if (now.running) return
    clearTimeout(now.timer)
    now.timer = window.setTimeout(() => {
      uses.delete(key)
      page.cleanup()
      if ([...uses.keys()].some((k) => k.startsWith(source.id))) return
      clearTimeout(resting.get(source.id))
      resting.set(source.id, window.setTimeout(() => {
        resting.delete(source.id)
        void parsed.get(source.id)?.then((pdf) => pdf.cleanup(true)).catch(() => {}) // (being drawn just then: the next time)
      }, REST))
    }, now.until - performance.now())
  }
}

function forget(id: string) {
  parsed.get(id)?.then((pdf) => pdf.loadingTask.destroy(), () => {})
  parsed.delete(id)
}

export function closeSource(id: string) {
  forget(id)
  pdfiumForget(id)
  sources.delete(id)
}

// Drawing: two pages at a time, the rest waiting their turn (those scrolled away meanwhile are skipped): first those in sight, then those next to them, and
// small ones last, in the viewer one by one (for each, all that's on the page is unpacked; in the editor they're what one works with)
export type Rank = 'seen' | 'near' | 'small'
let running = 0, big = 0
const waiting: Record<Rank, (() => void)[]> = { seen: [], near: [], small: [] }, quiet: (() => void)[] = []
const may = (rank: Rank) => (rank === 'seen' ? running < 2 : !big && (rank === 'near' || !VIEWING ? running < 2 : !running))

async function turn(rank: Rank) {
  if (rank === 'seen') big++
  if (may(rank)) running++
  else await new Promise<void>((go) => waiting[rank].push(go))
}
function next(rank: Rank) {
  running--
  if (rank === 'seen') read()
  go()
}
function go() {
  for (const rank of ['seen', 'near', 'small'] as const) while (waiting[rank].length && may(rank)) {
    running++
    waiting[rank].shift()!()
  }
}
function read() {
  if (--big) return
  quiet.splice(0).forEach((l) => l())
  go()
}
/** What's read is on its way to the screen, until this is done: small ones, and what reads much of the file, wait for that */
export async function beforeOthers<T>(work: () => Promise<T>): Promise<T> {
  big++
  try {
    return await work()
  } finally {
    read()
  }
}
/** Once the pages that are read are drawn: for what reads much of a file, which would hold that up (both are done by the same worker) */
export async function drawnFirst() {
  await new Promise((go) => setTimeout(go, 50)) // (those just opened ask for it a moment later)
  if (big) await new Promise<void>((go) => quiet.push(go))
}

const { OPS } = pdfjs
const SHOWS_TEXT = new Set<number>([OPS.showText, OPS.showSpacedText, OPS.nextLineShowText, OPS.nextLineSetSpacingShowText])

/** Draws a page `width` device pixels wide before it's turned (by `rotation`, if it's to be); null if it was called off. `without`: its text, and the steps given of those it's drawn in. `hidden`: annotations left out. `rank`: which go first. */
export async function drawPage(source: Source, index: number, width: number, signal: AbortSignal, rotation = 0, without?: 'text' | ReadonlySet<number>, hidden: readonly string[] = [], rank: Rank = 'seen', /** px: as high as that exactly (what it's shown in may be a pixel more or less than its proportions give) */ high?: number, /** it's to be seen: drawn by PDFium, if it can (see pdfium.ts) */ screen = false) {
  await turn(rank)
  let used: (() => void) | undefined
  drawing.set(source.id, (drawing.get(source.id) ?? 0) + 1)
  try {
    if (signal.aborted || !sources.has(source.id)) return null // (closed: its pages are fading out)
    if (screen && !rotation && !without && !hidden.length) {
      const size = source.sizes[index]!, w = Math.max(1, Math.round(width)), h = Math.max(1, Math.round(high ?? (width * size.height) / size.width)), drawn = await pdfiumDraw(source, index, w, h).catch((e) => { console.warn('PDFium:', e); return null })
      if (signal.aborted) { drawn?.close(); return null }
      if (drawn) {
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        canvas.getContext('2d', { willReadFrequently: true })!.drawImage(drawn, 0, 0) // (looked at again, for links and codes)
        drawn.close()
        return canvas
      }
    }
    const pdf = await pdfOf(source), page = await pdf.getPage(index + 1)
    if (signal.aborted) return null
    used = use(source, index, page)
    const viewport = page.getViewport({ scale: width / source.sizes[index]!.width, rotation: page.rotate + rotation })
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(viewport.width))
    canvas.height = Math.max(1, Math.round(high ?? viewport.height))
    const stretch = canvas.height / viewport.height
    // (told by what's noted for the whole file, read as the drawing starts)
    for (const id of hidden) pdf.annotationStorage.setValue(id, { noView: true } as never)
    const task = page.render({ canvas, viewport, ...(Math.abs(stretch - 1) > 1e-6 && { transform: [1, 0, 0, stretch, 0, 0] }), ...(hidden.length ? { annotationMode: pdfjs.AnnotationMode.ENABLE_STORAGE } : {}), ...(without ? { operationsFilter: (i: number, list: { fnArray: number[] }) => !SHOWS_TEXT.has(list.fnArray[i]!) && (without === 'text' || !without.has(i)) } : {}) } as Parameters<typeof page.render>[0])
    for (const id of hidden) pdf.annotationStorage.remove(id)
    const rendered = unseenToo(() => task.promise), stop = () => task.cancel()
    signal.addEventListener('abort', stop)
    try {
      await rendered
    } finally {
      signal.removeEventListener('abort', stop)
    }
    return canvas
  } catch (e) {
    if (signal.aborted || !sources.has(source.id)) return null
    throw e
  } finally {
    used?.()
    drawing.set(source.id, drawing.get(source.id)! - 1)
    next(rank)
  }
}

export const getMetadata = async (source: Source) => (await pdfOf(source)).getMetadata()
export const getOutline = async (source: Source) => (await pdfOf(source)).getOutline()
export const getPage = async (source: Source, index: number) => {
  const page = await (await pdfOf(source)).getPage(index + 1)
  use(source, index, page, LOOKED_AT)()
  return page
}

/** Lays a page's text over its sheet, unseen, to be selected; it follows `--total-scale-factor` (px to a point) */
export async function layText(source: Source, index: number, container: HTMLElement, signal: AbortSignal) {
  const page = await (await pdfOf(source)).getPage(index + 1)
  if (signal.aborted) return
  const used = use(source, index, page)
  const layer = new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container, viewport: page.getViewport({ scale: 1 }) })
  signal.addEventListener('abort', () => layer.cancel())
  await layer.render().finally(used)
}

type Part = { left: number; top: number; width: number; height: number }
/** A link on a page: to another site, or a place in the same file. Where it is, in parts of the page (0 to 1): in several if it goes on in the next line. */
export type PageLink = { url?: string; dest?: unknown; parts: Part[] }

export async function pageLinks(source: Source, index: number): Promise<PageLink[]> {
  const page = await (await pdfOf(source)).getPage(index + 1)
  const viewport = page.getViewport({ scale: 1 })
  const found = (await page.getAnnotations()) as { subtype: string; rect: number[]; url?: string; dest?: unknown }[]
  const links: PageLink[] = []
  for (const { subtype, rect, url: to, dest } of found) {
    // (PDF.js leaves out javascript: and the like, but not ftp: or tel:)
    const url = to && mayOpen(to) ? to : undefined
    if (subtype !== 'Link' || !(url || dest)) continue
    const [x1, y1] = viewport.convertToViewportPoint(rect[0]!, rect[1]!) as [number, number]
    const [x2, y2] = viewport.convertToViewportPoint(rect[2]!, rect[3]!) as [number, number]
    const { width, height } = viewport
    const part = { left: Math.min(x1, x2) / width, top: Math.min(y1, y2) / height, width: Math.abs(x2 - x1) / width, height: Math.abs(y2 - y1) / height }
    // LaTeX makes a link of each bit (a name, then the year; each line of it): those to the same place, next to each other, are one
    const before = links.at(-1), last = before?.parts.at(-1)
    if (!before || !last || before.url !== url || JSON.stringify(before.dest) !== JSON.stringify(dest)) {
      links.push({ url, dest, parts: [part] })
      continue
    }
    const high = Math.max(last.height, part.height), down = part.top + part.height - last.top - last.height, gap = (part.left - last.left - last.width) * width
    if (Math.abs(down) < high * 0.5 && gap > -2 && gap < 1.5 * high * height) {
      const top = Math.min(last.top, part.top), bottom = Math.max(last.top + last.height, part.top + part.height)
      Object.assign(last, { top, height: bottom - top, width: part.left + part.width - last.left })
    } else if (down > 0 && down < high * 2.2 && part.left < last.left) before.parts.push(part)
    else links.push({ url, dest, parts: [part] })
  }
  return links
}

/** Where a link in the file leads: which page of it, and how far down that (0 to 1) */
export async function destination(source: Source, dest: unknown): Promise<{ index: number; down: number; x: number | null } | null> {
  if (isMade(dest)) return dest.made // (one made from how the paper's written, not the file's own: see made-links.ts)
  const pdf = await pdfOf(source)
  const place = (typeof dest === 'string' ? await pdf.getDestination(dest) : dest) as [object | number, { name: string }, ...(number | null)[]] | null
  if (!Array.isArray(place)) return null
  const [to, { name }, ...at] = place
  const index = typeof to === 'number' ? to : await pdf.getPageIndex(to as Parameters<typeof pdf.getPageIndex>[0])
  const y = name === 'XYZ' ? at[1] : name === 'FitH' || name === 'FitBH' ? at[0] : name === 'FitR' ? at[3] : null
  if (typeof y !== 'number') return { index, down: 0, x: null }
  const viewport = (await pdf.getPage(index + 1)).getViewport({ scale: 1 })
  const across = name === 'XYZ' && typeof at[0] === 'number' ? at[0] : null
  const [x, down] = viewport.convertToViewportPoint(across ?? 0, y) as [number, number]
  return { index, down: Math.max(0, Math.min(1, down / viewport.height)), x: across === null ? null : x }
}

/** Where a page is in its own units: its box, how it's turned, and its corners as it's shown (turned by `rotation`) */
export async function pagePlace(source: Source, index: number, rotation = 0): Promise<Omit<TextPage, 'words'>> {
  const page = await (await pdfOf(source)).getPage(index + 1)
  const viewport = page.getViewport({ scale: 1, rotation: page.rotate + rotation }), { width, height } = viewport
  const at = (x: number, y: number) => viewport.convertToPdfPoint(x, y) as [number, number]
  return { box: page.view as TextPage['box'], rotate: page.rotate, place: { corner: at(0, 0), right: at(width, 0), bottom: at(0, height) } }
}

/** A piece of text on a page as it's shown: where its baseline starts and how big it is (pt, from the top left) */
export type TextPiece = { text: string; x: number; y: number; width: number; size: number; /** clockwise, in degrees */ angle: number; font: string; bold: boolean; italic: boolean; endsLine: boolean }

// Fonts of signs, whose letters stand for them
const SIGNS: [RegExp, Record<string, string>][] = [[/bbding/i, { '!': '✓', '"': '✔', '#': '✕', '$': '✖', '%': '✗', '&': '✘' }], [/marvosym/i, { B: '✉' }], [/dingbats|pzdr/i, { '3': '✓', '4': '✔', '5': '✕', '6': '✖', '7': '✗', '8': '✘' }]]

/** (`rotation`: as it's turned besides) */
export async function pageText(source: Source, index: number, rotation = 0, withFonts = true): Promise<TextPiece[]> {
  const page = await (await pdfOf(source)).getPage(index + 1)
  const used = use(source, index, page)
  try {
  const viewport = page.getViewport({ scale: 1, rotation: page.rotate + rotation }), content = await page.getTextContent()
  if (withFonts) await page.getOperatorList() // (what the fonts are called comes with this)
  const fonts = new Map<string, string>()
  return content.items.flatMap((item) => {
    if (!('str' in item) || (!item.str && !item.hasEOL)) return []
    const [a, b, , , e, f] = pdfjs.Util.transform(viewport.transform, item.transform) as number[]
    if (item.str && (e! < -item.width - 1 || e! > viewport.width + 1 || f! < -1 || f! > viewport.height + Math.abs(item.height) + 1)) return [] // (outside of what's shown of the page)
    if (!fonts.has(item.fontName)) fonts.set(item.fontName, page.commonObjs.has(item.fontName) ? ((page.commonObjs.get(item.fontName) as { name?: string }).name ?? '') : '')
    const font = fonts.get(item.fontName)!, signs = SIGNS.find(([name]) => name.test(font))?.[1]
    return [{
      text: signs ? [...item.str].map((c) => signs[c] ?? c).join('') : item.str, x: e!, y: f!, width: item.width, size: item.height || Math.hypot(a!, b!), angle: (Math.atan2(b!, a!) * 180) / Math.PI,
      font, bold: /bold|black|heavy|-bd|medi(?!um)|cmbx|cmssbx/i.test(font), italic: /ital|oblique|-it\b|cmti|cmmi|cmsl/i.test(font), endsLine: item.hasEOL,
    }]
  })
  } finally {
    used()
  }
}

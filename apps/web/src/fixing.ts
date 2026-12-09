// Pages that were scanned askew, or dim: what they need is found out, and done to a copy of their file (see pdf/fix.ts), which they're of from then on.
import type { Fixed, OpenDocument, Page } from './documents'
import { inTurn } from './jobs'
import { mapped, type Markup, type Point } from './markup'
import { encode } from './pdf/encode'
import type { PageFix } from './pdf/fix'
import { openTeller } from './pdf/ocr'
import { shapesOf } from './pdf/shapes'
import { closeSource, drawPage, getPage, getSource, openSource, pagePlace, pageText, type Source } from './pdf/source'
import { write } from './pdf/write'
import type { Look } from './scan/look'
import { lookedAt } from './scan/scan'

export type Tone = NonNullable<Fixed['tone']>
type Size = { width: number; height: number }
/** What's to be done to a page. `turn`: so far further, clockwise, in quarters of 90° */
export type Plan = { turn: number; angle: number; fits?: Fixed['fits']; tone?: Tone }
/** The page as it was before anything was done to it */
export const unfixed = (p: Page): Page => (p.fixed ? { ...p, sourceId: p.fixed.from } : p)

const LONG = 1100 // (px, to be looked at)
const looks = new WeakMap<Source, Map<number, Promise<Look>>>()
/** What a page needs, as it is in its file */
export function lookOf(page: Page, signal: AbortSignal): Promise<Look> {
  const source = getSource(unfixed(page).sourceId)!
  let known = looks.get(source)
  if (!known) looks.set(source, (known = new Map()))
  const there = known.get(page.index)
  if (there) return there
  const mine = drawnOf(source, page.index, LONG, signal).then((canvas) => lookedAt(canvas, signal))
  known.set(page.index, mine)
  mine.catch(() => known.delete(page.index))
  return mine
}
export async function drawnOf(source: Source, index: number, long: number, signal: AbortSignal, rotation = 0) {
  const { width, height } = source.sizes[index]!, canvas = await drawPage(source, index, (width * long) / Math.max(width, height), signal, rotation)
  signal.throwIfAborted()
  if (!canvas) throw new Error('the file was closed')
  return canvas
}

/** Whether it's a picture of a page, rather than one */
export async function isScan(page: Page) {
  const source = getSource(unfixed(page).sourceId)!, { width, height } = source.sizes[page.index]!, { images } = await shapesOf(await getPage(source, page.index), 0)
  return images.some((b) => (Math.min(width, b.x1) - Math.max(0, b.x0)) * (Math.min(height, b.y1) - Math.max(0, b.y0)) > width * height * 0.6)
}

/** How bright paper becomes of what it is, and black of that */
const levels = (look: Look, { bright, contrast }: Tone) => {
  const white = 0.95 - (bright > 0 ? (bright / 50) * 0.25 : (bright / 50) * 0.05), low = Math.max(0, Math.min(0.75, Math.max(0.04, Math.min(0.45, look.ink * 0.85)) + (contrast / 50) * 0.3))
  return { white, black: Math.min(0.85, low / white) }
}
/** What's missing to white, as a drawing; and how dark black is */
export function toneOf(look: Look, tone: Tone) {
  const { white, black } = levels(look, tone), { data, width, height } = look.light, canvas = document.createElement('canvas'), missing = new ImageData(width, height)
  for (let i = 0; i < data.length; i++) missing.data[i] = i % 4 === 3 ? 255 : 255 - data[i]! * white
  canvas.width = width
  canvas.height = height
  canvas.getContext('2d')!.putImageData(missing, 0, 0)
  return { missing: canvas, black }
}

/** A page's drawing with that done to it */
export function toned(drawn: HTMLCanvasElement, look: Look, tone: Tone) {
  const canvas = document.createElement('canvas'), pen = canvas.getContext('2d')!, { width: w, height: h } = drawn, { missing, black } = toneOf(look, tone), g = Math.round(255 * (1 - black))
  canvas.width = w
  canvas.height = h
  pen.fillStyle = '#fff'
  pen.fillRect(0, 0, w, h)
  pen.drawImage(drawn, 0, 0)
  pen.globalCompositeOperation = 'color-dodge'
  pen.imageSmoothingQuality = 'high'
  pen.drawImage(missing, -w * 0.004, -h * 0.004, w * 1.008, h * 1.008)
  pen.globalCompositeOperation = 'color-burn'
  pen.fillStyle = `rgb(${g} ${g} ${g})`
  pen.fillRect(0, 0, w, h)
  return canvas
}

const spin = (angle: number) => { const a = ((angle % 360) + 360) % 360; return a > 180 ? a - 360 : a }
/** Any angle as quarters of a turn, and what's left (45° is as much as there may be) */
export const partsOf = (angle: number) => { const turn = Math.sign(angle) * Math.ceil((Math.abs(angle) - 45) / 90) * 90; return { turn: turn || 0, angle: Math.round((angle - turn) * 100) / 100 } }
/** How big a page is then: as it was; big enough for all of it; or as big as it can be with nothing empty in it */
export function sheetOf({ width: w, height: h }: Size, angle: number, fits: Fixed['fits']): Size {
  const c = Math.abs(Math.cos((angle * Math.PI) / 180)), s = Math.abs(Math.sin((angle * Math.PI) / 180))
  if (!fits || !s) return { width: w, height: h }
  if (fits === 'grows') return { width: w * c + h * s, height: w * s + h * c }
  const long = Math.max(w, h), short = Math.min(w, h)
  // (a long one is touched at the middles of its long sides, others at all four)
  if (short <= 2 * s * c * long || Math.abs(s - c) < 1e-9) return w >= h ? { width: short / 2 / s, height: short / 2 / c } : { width: short / 2 / c, height: short / 2 / s }
  const d = c * c - s * s
  return { width: (w * c - h * s) / d, height: (h * c - w * s) / d }
}

type Teller = ReturnType<typeof openTeller>
/** How far it has to be turned to be upright, as it is in its file; null: that can't be told */
async function uprightOf(page: Page, look: Look, teller: () => Teller, signal: AbortSignal): Promise<number | null> {
  const source = getSource(unfixed(page).sourceId)!, sums = new Map<number, number>()
  for (const p of await pageText(source, page.index, 0, false)) { const way = (Math.round(-p.angle / 90) * 90 + 360) % 360, many = p.text.trim().length; sums.set(way, (sums.get(way) ?? 0) + many) }
  const all = [...sums.values()].reduce((a, b) => a + b, 0), most = Math.max(0, ...sums.values())
  if (all > 40 && most > all * 0.8) return [...sums].find(([, v]) => v === most)![0]
  // Each way it may be, the part with most on it, level: first those its lines seem to run along, then the others
  const drawn = await drawnOf(source, page.index, 1900, signal), part = (from: HTMLCanvasElement, x: number, y: number, w: number, h: number, over: boolean) => { const c = document.createElement('canvas'), pen = c.getContext('2d')!; c.width = w; c.height = h; if (over) { pen.translate(w, h); pen.rotate(Math.PI) } pen.drawImage(from, -x, -y); return c }
  for (const way of look.sideways ? [90, 0] : [0, 90]) {
    const all = level(drawn, way - look.slant, way === 90), w = Math.min(all.width, 1300), h = Math.min(all.height, 560), at = fullest(all, w, h)
    if (!at) return null
    const told = await teller().tell([false, true].map((over) => part(all, ...at, w, h, over)))
    if (told !== null) return way + told * 180
  }
  return null
}
function level(drawn: HTMLCanvasElement, angle: number, aside: boolean) {
  const canvas = document.createElement('canvas'), pen = canvas.getContext('2d', { willReadFrequently: true })!
  canvas.width = aside ? drawn.height : drawn.width
  canvas.height = aside ? drawn.width : drawn.height
  pen.fillStyle = '#fff'
  pen.fillRect(0, 0, canvas.width, canvas.height)
  pen.translate(canvas.width / 2, canvas.height / 2)
  pen.rotate((angle * Math.PI) / 180)
  pen.drawImage(drawn, -drawn.width / 2, -drawn.height / 2)
  return canvas
}
/** Where a part that big has most on it; null: there's next to nothing */
function fullest(canvas: HTMLCanvasElement, w: number, h: number): Point | null {
  const { width, height } = canvas, { data } = canvas.getContext('2d')!.getImageData(0, 0, width, height), STEP = 70, columns = Math.ceil(width / STEP), rows = Math.ceil(height / STEP), cells = new Float32Array(rows * columns)
  for (let y = 2; y < height; y += 3) for (let x = 2; x < width; x += 3) { const i = (y * width + x) * 4; if (Math.abs(data[i]! - data[i - 8]!) > 35) cells[((y / STEP) | 0) * columns + ((x / STEP) | 0)]!++ }
  let best = { at: [0, 0] as Point, many: 150 }, found = false
  for (let y = 0; y <= height - h; y += STEP) for (let x = 0; x <= width - w; x += STEP) {
    let many = 0
    for (let j = y / STEP; j < Math.min(rows, (y + h) / STEP); j++) for (let i = x / STEP; i < Math.min(columns, (x + w) / STEP); i++) many += cells[j * columns + i]!
    if (many > best.many) { best = { at: [x, y], many }; found = true }
  }
  return found ? best.at : null
}

/** What scanned pages need. `tone`: their light evened out; `straight`: laid level and upright */
export async function plansFor(pages: Page[], { tone, straight, set }: { tone?: Tone; straight: boolean; /** set by hand */ set?: ReadonlyMap<string, { turn: number; angle: number }> }, progress: (done: number) => void, signal: AbortSignal) {
  const plans = new Map<string, Plan>()
  let opened: Teller | undefined
  const work = async () => {
    for (const page of pages) {
      signal.throwIfAborted()
      const look = await lookOf(page, signal), was = page.fixed, upright = straight && !set?.has(page.id) ? await uprightOf(page, look, () => (opened ??= openTeller(signal)), signal) : null
      // (that far askew, and it can't be read either way: it's something else that's slanted)
      const slant = upright === null && Math.abs(look.slant) > 15 ? 0 : look.slant, by = set?.get(page.id)
      plans.set(page.id, { ...(by ?? { turn: upright === null ? 0 : spin(upright - page.rotation), angle: straight ? Math.round(-slant * 100) / 100 : was?.angle ?? 0 }), fits: was?.fits, tone: tone ?? was?.tone })
      progress(plans.size / pages.length)
    }
  }
  try {
    await (straight ? inTurn(work, signal) : work())
  } finally {
    opened?.close()
  }
  return plans
}

/** Where a place on the page is after it's been turned on, and become bigger or smaller, about its middle */
const turner = (by: number, was: Size, now: Size) => { const c = Math.cos((by * Math.PI) / 180), s = Math.sin((by * Math.PI) / 180); return ([x, y]: Point): Point => { const dx = (x - 0.5) * was.width, dy = (y - 0.5) * was.height; return [0.5 + (dx * c - dy * s) / now.width, 0.5 + (dx * s + dy * c) / now.height] } }
/** Marks go along with what they're on. (Those on text, and fields, stay level.) */
function turnedWith(m: Markup, by: number, was: Size, now: Size): Markup {
  const to = turner(by, was, now), kx = was.width / now.width, ky = was.height / now.height
  const whole = (b: { left: number; top: number; width: number; height: number }) => (p: Point): Point => { const cx = b.left + b.width / 2, cy = b.top + b.height / 2, [x, y] = to([cx, cy]); return [x + (p[0] - cx) * kx, y + (p[1] - cy) * ky] }
  if (m.kind === 'line' || m.kind === 'arrow' || m.kind === 'ink' || m.kind === 'note') return mapped(m, to)
  if (m.kind === 'shape') { const all = m.contours.flatMap((c) => c.nodes.map((n) => n.at)), xs = all.map((p) => p[0]), ys = all.map((p) => p[1]), left = Math.min(...xs), top = Math.min(...ys); return { ...(mapped(m, whole({ left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top })) as typeof m), turned: (m.turned ?? 0) + by } }
  if (m.kind === 'text' || m.kind === 'picture') return { ...(mapped(m, whole(m.box)) as typeof m), turned: (m.turned ?? 0) + by }
  if (m.kind === 'field' || m.kind === 'other') return mapped(m, whole(m.box))
  if (!('lines' in m)) return m
  return { ...m, lines: m.lines.map((b) => { const p = whole(b), [left, top] = p([b.left, b.top]); return { left, top, width: b.width * kx, height: b.height * ky } }) }
}

/** A document's pages with that done to them, and the files made for it */
export async function fix(doc: Pick<OpenDocument, 'pages'>, plans: ReadonlyMap<string, Plan>, signal: AbortSignal): Promise<{ pages: Map<string, Page>; made: Source[] }> {
  const made: Source[] = [], pages = new Map<string, Page>(), over = new Map<string, { page: Page; fix: PageFix }[]>()
  const open = async (blob: Blob) => { const source = await openSource(blob, undefined, undefined, signal); made.push(source); return source }
  try {
    for (const root of new Set(doc.pages.filter((p) => plans.has(p.id)).map((p) => unfixed(p).sourceId))) {
      const source = getSource(root)!, of = doc.pages.filter((p) => unfixed(p).sourceId === root), wanted = new Map<number, Omit<Fixed, 'from'>>()
      // (a page that's there twice is the same in both places)
      for (const p of of) if (p.fixed) wanted.set(p.index, p.fixed)
      for (const p of of) { const plan = plans.get(p.id); if (plan) wanted.set(p.index, { angle: plan.angle, fits: plan.angle ? plan.fits : undefined, tone: plan.tone }) }
      const sizeFor = (index: number, f?: Omit<Fixed, 'from'>) => (f ? sheetOf(source.sizes[index]!, f.angle, f.fits) : source.sizes[index]!)
      const fixes: PageFix[] = []
      for (const [index, f] of wanted) {
        if (!f.angle && !f.tone) continue
        signal.throwIfAborted()
        const tone = f.tone && toneOf(await lookOf(of.find((p) => p.index === index)!, signal), f.tone)
        fixes.push({ index, angle: f.angle, ...(f.fits && { size: sizeFor(index, f) }), ...(tone && { tone: { missing: await encode(tone.missing, 'image/jpeg', 0.95), place: (await pagePlace(source, index)).place, black: tone.black } }) })
      }
      const to = fixes.length ? await open(await write({ blobs: [source.blob], fix: fixes })) : source
      for (const p of of) {
        const f = wanted.get(p.index), by = (f?.angle ?? 0) - (p.fixed?.angle ?? 0), was = sizeFor(p.index, p.fixed), now = sizeFor(p.index, f), same = Math.abs(was.width - now.width) + Math.abs(was.height - now.height) < 0.01
        const next: Page = { ...p, sourceId: to.id, rotation: p.rotation + (plans.get(p.id)?.turn ?? 0), fixed: to === source ? undefined : { from: root, angle: f?.angle ?? 0, fits: f?.fits, tone: f?.tone } }
        if (!next.fixed) delete next.fixed
        if (by || !same) {
          if (p.markups) next.markups = p.markups.map((m) => turnedWith(m, by, was, now))
          if (!same) delete next.crop
          if (p.over) over.set(p.over.sourceId, [...(over.get(p.over.sourceId) ?? []), { page: next, fix: { index: p.over.index, angle: by, ...(!same && { size: now }) } }])
        }
        pages.set(p.id, next)
      }
    }
    // What was read on them goes along
    for (const [id, all] of over) {
      const turned = await open(await write({ blobs: [getSource(id)!.blob], fix: all.filter(({ fix }, i) => all.findIndex((o) => o.fix.index === fix.index) === i).map(({ fix }) => fix) }))
      for (const { page } of all) page.over = { sourceId: turned.id, index: page.over!.index }
    }
    return { pages, made }
  } catch (e) {
    made.forEach((s) => closeSource(s.id))
    throw e
  }
}

/** Whether a document just opened is of scans that aren't straight, or dim: its first pages tell */
export async function needsFixing(doc: OpenDocument, signal: AbortSignal) {
  for (const page of doc.pages.slice(0, 3)) {
    if (!(await isScan(page))) return false
    const look = await lookOf(page, signal)
    if (Math.abs(look.slant) > 0.4 || look.sideways || look.dim) return true
  }
  return false
}

// Watermarks and page numbers: what's written on pages, over or under what's there. A page has only how it's to look; what its
// number is follows from where the page is in its document, whenever that changes.
import { rgbOf } from '@corecat/ui/lib/color'
import { sizeOf } from './crop'
import type { OpenDocument, Page } from './documents'
import { layoutOf, type Markup } from './markup'
import { fieldsOn } from './pdf/fields'
import { fetchFont, fileOf, subset, readFont, bare, type FamilyId } from './pdf/fonts'
import { getSource, type Source } from './pdf/source'

/** An image as it's put into the file, PNG or JPEG */
export type Picture = { blob: Blob; width: number; height: number; name: string; /** how light the darkest of it is (0 to 1) */ dark?: number }
export type Watermark = { text: string; /** instead of the text */ picture?: Picture; /** how wide it is, of the page's width or (aslant) its diagonal's */ size: number; /** counterclockwise, in degrees */ angle: number; opacity: number; color: string; /** under what's on the page, rather than over it */ under: boolean; /** again and again all over the page */ tiled: boolean; /** where its middle is, in parts of the page as it's shown (if not in the page's) */ x?: number; y?: number; /** a picture's shades in that colour, instead of its own */ tint?: string }
export const FORMATS = ['n', 'n / N', '- n -', 'Page n', 'Page n of N', 'n쪽'] as const
export type Numbering = { at: `${'top' | 'bottom'} ${'left' | 'center' | 'right'}`; format: (typeof FORMATS)[number]; /** the first one's */ start: number; /** pt */ size: number; color: string; /** pt, from the page's edge */ margin?: number }
export type Marks = { watermark?: Watermark; numbering?: Numbering; markups?: Markup[] }

export const WATERMARK: Watermark = { text: '', size: 0.7, angle: 45, opacity: 0.18, color: '#e60000', under: false, tiled: false }
export const NUMBERING: Numbering = { at: 'bottom center', format: 'n', start: 1, size: 10, color: '#333333', margin: 28 }

/** Which number a page has, and the last one's */
export type Counted = { n: number; of: number }
export const labelOf = (format: Numbering['format'], { n, of }: Counted) => format.replace(/\bN\b/, String(of)).replace(/(?<![A-Za-z])n(?![a-z])/, String(n))

/** A line of text on a page as it's shown: its middle (pt, from the top left), turned clockwise */
export type Line = { text: string; x: number; y: number; anchor: 'start' | 'middle' | 'end'; size: number; turn: number; color: string; opacity: number; under: boolean; bold: boolean; /** which of several it is */ key?: string }

/** A straight line on a page as it's shown (thick, it's a box) */
export type Rule = { x0: number; y0: number; x1: number; y1: number; width: number; color: string }
/** What else is written on a page when it's saved, and beside it: `margin`: how much wider it is for that, at its right */
export type Extra = { lines: Line[]; rules: Rule[]; margin: number }

/** A picture on a page as it's shown: its middle, turned clockwise */
export type Placed = { picture: Picture; tint?: string; x: number; y: number; width: number; height: number; turn: number; opacity: number; under: boolean; key?: string }

// ---- letters: the same fonts on the screen and in the file
const KOREAN = /[ᄀ-ᇿ㄰-㆏가-힣　-鿿＀-￯]/
export const familyFor = (text: string): FamilyId => (KOREAN.test(text) ? 'korean' : 'arimo')
export const cssFamily = (text: string) => (familyFor(text) === 'korean' ? 'pdfcat Korean' : 'pdfcat Sans')
let pen: CanvasRenderingContext2D | undefined
export const textWidth = (text: string, size: number, bold = false) => measured(text, bold) * size
const measured = (text: string, bold: boolean) => {
  pen ??= document.createElement('canvas').getContext('2d')!
  pen.font = `${bold ? 700 : 400} 100px "${cssFamily(text)}", Arial, sans-serif`
  return pen.measureText(text).width / 100
}
const loaded = new Map<string, Promise<void>>()
/** Has the fonts for a text there for the screen; resolves once they are */
export function loadFor(text: string, bold: boolean): Promise<void> {
  const name = fileOf(familyFor(text), bold, false)
  if (!loaded.has(name)) {
    const coming = fetchFont(name).then(async ({ bytes }) => {
      document.fonts.add(await new FontFace(cssFamily(text), bytes as Uint8Array<ArrayBuffer>, { weight: bold ? '700' : '400' }).load())
    })
    loaded.set(name, coming)
    coming.catch(() => loaded.delete(name))
  }
  return loaded.get(name)!
}

/** Letters there are none of in the fonts: they can't be written */
export async function missingIn(text: string, bold: boolean) {
  const { letters } = await fetchFont(fileOf(familyFor(text), bold, false))
  return [...new Set(text.trim())].filter((c) => !letters.glyphs.has(c.codePointAt(0)!)).join(' ')
}

/** The numbers of a document's pages: counted on from the first that has one */
export function numbersOf(pages: Page[]): Map<string, Counted> {
  const first = pages.findIndex((p) => p.numbering), start = pages[first]?.numbering?.start ?? 1
  return new Map(first < 0 ? [] : pages.flatMap((p, i) => (p.numbering ? [[p.id, { n: start + i - first, of: start + pages.length - 1 - first }] as const] : [])))
}

/** How long a watermark is (pt): a part of the line across the page it's on, aslant; repeated, a third of that */
function spanOf({ angle, size: part, tiled }: Watermark, size: { width: number; height: number }) {
  const a = (angle * Math.PI) / 180
  return (Math.min(size.width / Math.max(0.01, Math.abs(Math.cos(a))), size.height / Math.max(0.01, Math.abs(Math.sin(a)))) * part) / (tiled ? 3 : 1)
}
/** Where it is: in the middle, or again and again, `dx` and `dy` apart */
function placesOf({ angle, tiled, x: across = 0.5, y: down = 0.5 }: Watermark, size: { width: number; height: number }, width: number, height: number, dx: number, dy: number): { x: number; y: number; key?: string }[] {
  const cx = across * size.width, cy = down * size.height
  if (!tiled) return [{ x: cx, y: cy }]
  const a = (angle * Math.PI) / 180, reach = Math.hypot(width, height) / 2, far = Math.hypot(size.width, size.height) * (0.5 + Math.hypot(across - 0.5, down - 0.5)) + reach, out: { x: number; y: number; key: string }[] = []
  for (let j = -Math.ceil(far / dy); j <= Math.ceil(far / dy); j++) for (let i = -Math.ceil(far / dx); i <= Math.ceil(far / dx); i++) {
    const u = (i + (j % 2 ? 0.5 : 0)) * dx, v = j * dy, x = cx + u * Math.cos(a) + v * Math.sin(a), y = cy - u * Math.sin(a) + v * Math.cos(a)
    if (x > -reach && x < size.width + reach && y > -reach && y < size.height + reach) out.push({ x, y, key: `${i} ${j}` })
  }
  return out
}

/** The pictures on a page as it's shown */
export function picturesOn({ watermark }: Marks, size: { width: number; height: number }): Placed[] {
  if (!watermark?.picture) return []
  const { picture, tint, angle, opacity, under } = watermark, width = Math.min(spanOf(watermark, size), (size.height * 0.9 * picture.width) / picture.height), height = (width * picture.height) / picture.width
  return placesOf(watermark, size, width, height, width * 1.35, height * 1.5 + 12).map((at) => ({ picture, tint, width, height, turn: -angle, opacity, under, ...at }))
}

const PIXELS = 2400
/** An image file as it can be put into a PDF: JPEG and PNG as they are, others (SVG too) drawn, finely */
export async function pictureFrom(file: File): Promise<Picture> {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await new Promise((loaded, failed) => {
      image.onload = loaded
      image.onerror = () => failed(new Error('no image'))
    })
    const vector = file.type === 'image/svg+xml', wide = image.naturalWidth || 300, high = image.naturalHeight || 150, scale = Math.min(vector ? Infinity : 1, PIXELS / Math.max(wide, high))
    const small = new OffscreenCanvas(64, 64).getContext('2d')!
    small.drawImage(image, 0, 0, 64, 64)
    const { data } = small.getImageData(0, 0, 64, 64)
    let dark = 1
    for (let i = 0; i < data.length; i += 4) if (data[i + 3]! > 200) dark = Math.min(dark, (LIGHT[0] * data[i]! + LIGHT[1] * data[i + 1]! + LIGHT[2] * data[i + 2]!) / 255)
    if (file.type === 'image/png' && scale === 1) return { blob: file, width: wide, height: high, name: file.name, dark }
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(wide * scale)), Math.max(1, Math.round(high * scale))) // (a JPEG the right way up, as cameras only note that)
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
    return { blob: await canvas.convertToBlob(file.type === 'image/jpeg' ? { type: 'image/jpeg', quality: 0.95 } : { type: 'image/png' }), width: wide, height: high, name: file.name, dark }
  } finally {
    URL.revokeObjectURL(url)
  }
}
// A tint: the darkest of a picture in that colour, white as it is, and what's between accordingly; as a matrix for its red, green and blue
const LIGHT = [0.2126, 0.7152, 0.0722] as const
export const PLAIN = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0]
export function tintOf(color: string | undefined, dark = 0): number[] {
  if (!color) return PLAIN
  const by = dark > 0.95 ? 0 : 1 / (1 - dark) // (all of it white: all in that colour)
  return [...rgbOf(color).flatMap((c) => [...LIGHT.map((l) => l * by * (1 - c)), 0, c - by * dark * (1 - c)]), 0, 0, 0, 1, 0]
}
const tinted = new WeakMap<Blob, Map<string, Promise<Blob>>>()
/** A picture as a file, in that colour */
function inTint({ blob, dark }: Picture, color?: string): Promise<Blob> | Blob {
  if (!color) return blob
  const known = tinted.get(blob) ?? new Map<string, Promise<Blob>>()
  tinted.set(blob, known)
  if (!known.has(color)) known.set(color, (async () => {
    const image = await createImageBitmap(blob), canvas = new OffscreenCanvas(image.width, image.height), pen = canvas.getContext('2d')!, m = tintOf(color, dark)
    pen.drawImage(image, 0, 0)
    const all = pen.getImageData(0, 0, canvas.width, canvas.height), { data } = all
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!]
      for (let c = 0; c < 3; c++) data[i + c] = m[c * 5]! * r + m[c * 5 + 1]! * g + m[c * 5 + 2]! * b + m[c * 5 + 4]! * 255
    }
    pen.putImageData(all, 0, 0)
    return canvas.convertToBlob(blob.type === 'image/jpeg' ? { type: 'image/jpeg', quality: 0.95 } : { type: 'image/png' })
  })())
  return known.get(color)!
}

/** The same picture's address, however often it's shown */
const urls = new WeakMap<Blob, string>()
export function urlOf({ blob }: Pick<Picture, 'blob'>) {
  if (!urls.has(blob)) urls.set(blob, URL.createObjectURL(blob))
  return urls.get(blob)!
}

/** What's written on a page as it's shown, turned and cropped as it is */
export function linesOn({ watermark, numbering }: Marks, size: { width: number; height: number }, number?: Counted): Line[] {
  const lines: Line[] = []
  if (watermark?.text.trim() && !watermark.picture) {
    const text = watermark.text.trim(), { angle, opacity, color, under } = watermark, wide = measured(text, true)
    const px = Math.min(spanOf(watermark, size) / wide, size.height * 0.5)
    for (const at of placesOf(watermark, size, px * wide, px, px * wide * 1.35, px * 3.2)) lines.push({ text, anchor: 'middle', size: px, turn: -angle, color, opacity, under, bold: true, ...at })
  }
  if (numbering && number) {
    const { margin = NUMBERING.margin! } = numbering, [edge, side] = numbering.at.split(' ') as ['top' | 'bottom', 'left' | 'center' | 'right']
    lines.push({
      text: labelOf(numbering.format, number), size: numbering.size, turn: 0, color: numbering.color, opacity: 1, under: false, bold: false, y: edge === 'top' ? margin : size.height - margin,
      ...(side === 'left' ? { x: margin * 1.4, anchor: 'start' } : side === 'right' ? { x: size.width - margin * 1.4, anchor: 'end' } : { x: size.width / 2, anchor: 'middle' }),
    })
  }
  return lines
}

export const shownSizeOf = (page: Page, source: Source) => {
  const { width, height } = sizeOf(page, source)
  return page.rotation % 180 ? { width: height, height: width } : { width, height }
}

/** A font for the file: only the letters needed of it */
export type MarkFont = { name: string; bytes: Uint8Array; widths: Float64Array; ascent: number; descent: number; box: [number, number, number, number]; glyphs: Map<number, number> }
/** Each page's lines (by its place), and the fonts they're in */
export type Written = { rules?: Rule[][]; lines: (Line & { font: number })[][]; fonts: MarkFont[]; pictures: (Omit<Placed, 'picture' | 'tint'> & { image: number })[][]; images: Blob[]; /** for what's marked up as text: each one's font and lines, by its id */ boxes: Record<string, { font: number; /** the font for what its own doesn't have (✓, say), if it's needed */ also?: number; lines: string[] }>; /** for what's filled into forms: each text's font */ said: Record<string, number>; /** for pictures among the markups: which of the images each is, by its id */ stamps: Record<string, number> }

/** Whether a page has something that isn't in its file */
export const isWrittenOn = (p: Page) => !!(p.watermark || p.numbering || p.markups?.length || p.without?.length || (p.fields && Object.keys(p.fields).length))

/** What's to be written on a document's pages when it's saved; null: nothing */
export async function writtenOn(doc: Pick<OpenDocument, 'pages'>, all: Page[][], extras?: Extra[]): Promise<Written | null> {
  const numbers = new Map(all.flatMap((pages) => [...numbersOf(pages)]))
  if (!extras && !doc.pages.some(isWrittenOn)) return null
  for (const p of doc.pages) if (p.watermark?.text) await loadFor(p.watermark.text, true) // (measured with that)
  const perPage = doc.pages.map((p, i) => [...linesOn(p, shownSizeOf(p, getSource(p.sourceId)!), numbers.get(p.id)), ...(extras?.[i]?.lines ?? [])])
  const characters = new Map<string, Set<number>>(), nameOf = (l: Line) => fileOf(familyFor(l.text), l.bold, false)
  const note = (name: string, text: string) => {
    const set = characters.get(name) ?? new Set<number>()
    for (const c of text) set.add(c.codePointAt(0)!)
    characters.set(name, set)
  }
  for (const l of perPage.flat()) note(nameOf(l), l.text)
  const boxes = doc.pages.flatMap((p) => (p.markups ?? []).flatMap((m) => (m.kind === 'text' ? [{ m, size: getSource(p.sourceId)!.sizes[p.index]! }] : []))), boxFont = (text: string) => fileOf(familyFor(text), false, false)
  // (what a box's font doesn't have, ✓ or ★ say, from the font of symbols, if it has them: else it's left out, as before)
  const SYMBOLS = fileOf('symbols', false, false), coverage = new Map<string, Promise<Map<number, number>>>()
  const covers = (name: string) => { let c = coverage.get(name); if (!c) coverage.set(name, (c = fetchFont(name).then((f) => readFont(f.bytes).glyphs))); return c }
  const helped = new Set<string>()
  for (const { m } of boxes) {
    await loadFor(m.text, false)
    const own = boxFont(m.text), has = await covers(own), extra: string[] = []
    for (const c of m.text) if (!/\s/.test(c) && !has.has(c.codePointAt(0)!)) extra.push(c)
    const symbols = extra.length ? await covers(SYMBOLS) : null, there = extra.filter((c) => symbols!.has(c.codePointAt(0)!))
    note(own, m.text)
    if (there.length) { note(SYMBOLS, there.join('')); helped.add(m.id) }
  }
  // (a choice may be shown by another text than its value)
  const said = new Set<string>()
  for (const p of doc.pages) if (p.fields) for (const f of await fieldsOn(getSource(p.sourceId)!, p.index)) {
    const value = p.fields[f.name]
    if (value === undefined || f.kind === 'check' || f.kind === 'radio' || f.kind === 'sign') continue
    said.add((f.kind === 'list' ? f.options.map((o) => o.value) : [value].flat()).map((v) => ('options' in f ? (f.options.find((o) => o.value === v)?.label ?? v) : v)).join('\n'))
  }
  for (const p of doc.pages) for (const m of p.markups ?? []) if (m.kind === 'field' && !/^(check|radio|sign)$/.test(m.type ?? '')) said.add((m.type === 'list' ? (m.options ?? []) : [p.fields?.[m.name] ?? m.value].flat()).join('\n'))
  for (const text of said) if (text) note(boxFont(text), text)
  const names = [...characters.keys()], fonts: MarkFont[] = []
  for (const name of names) {
    const cut = await subset((await fetchFont(name)).bytes, characters.get(name)!), { glyphs, widths, ascent, descent, box } = readFont(cut)
    fonts.push({ name, bytes: bare(cut), widths, ascent, descent, box, glyphs })
  }
  const placed = await Promise.all(doc.pages.map((p) => Promise.all(picturesOn(p, shownSizeOf(p, getSource(p.sourceId)!)).map(async ({ picture, tint, ...at }) => ({ ...at, blob: await inTint(picture, tint) }))))), stamped = doc.pages.flatMap((p) => (p.markups ?? []).flatMap((m) => (m.kind === 'picture' ? [m] : []))), images = [...new Set([...placed.flat().map((p) => p.blob), ...stamped.map((m) => m.picture.blob)])]
  return { rules: extras?.map((e) => e.rules), fonts, images, stamps: Object.fromEntries(stamped.map((m) => [m.id, images.indexOf(m.picture.blob)])), said: Object.fromEntries([...said].filter(Boolean).map((text) => [text, names.indexOf(boxFont(text))])), boxes: Object.fromEntries(boxes.map(({ m, size }) => [m.id, { font: names.indexOf(boxFont(m.text)), ...(helped.has(m.id) && { also: names.indexOf(SYMBOLS) }), lines: layoutOf(m, size, textWidth).lines }])), pictures: placed.map((some) => some.map(({ blob, ...at }) => ({ ...at, image: images.indexOf(blob) }))), lines: perPage.map((lines) => lines.map((l) => ({ ...l, font: names.indexOf(nameOf(l)) }))) }
}

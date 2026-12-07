// Watermarks and page numbers: what's written on pages, over or under what's there. A page has only how it's to look; what its
// number is follows from where the page is in its document, whenever that changes.
import { sizeOf } from './crop'
import type { OpenDocument, Page } from './documents'
import { fetchFont, fileOf, subset, readFont, bare, type FamilyId } from './pdf/fonts'
import { getSource, type Source } from './pdf/source'

export type Watermark = { text: string; /** how wide it is, of the page's width or (aslant) its diagonal's */ size: number; /** counterclockwise, in degrees */ angle: number; opacity: number; color: string; /** under what's on the page, rather than over it */ under: boolean; /** again and again all over the page */ tiled: boolean }
export const FORMATS = ['n', 'n / N', '- n -', 'Page n', 'Page n of N', 'n쪽'] as const
export type Numbering = { at: `${'top' | 'bottom'} ${'left' | 'center' | 'right'}`; format: (typeof FORMATS)[number]; /** the first one's */ start: number; /** pt */ size: number; color: string }
export type Marks = { watermark?: Watermark; numbering?: Numbering }

export const WATERMARK: Watermark = { text: '', size: 0.7, angle: 45, opacity: 0.18, color: '#c0322b', under: false, tiled: false }
export const NUMBERING: Numbering = { at: 'bottom center', format: 'n', start: 1, size: 10, color: '#333333' }
const EDGE = 28 // (pt from the page's edge to a number)

/** Which number a page has, and the last one's */
export type Counted = { n: number; of: number }
export const labelOf = (format: Numbering['format'], { n, of }: Counted) => format.replace(/\bN\b/, String(of)).replace(/(?<![A-Za-z])n(?![a-z])/, String(n))

/** A line of text on a page as it's shown: its middle (pt, from the top left), turned clockwise */
export type Line = { text: string; x: number; y: number; anchor: 'start' | 'middle' | 'end'; size: number; turn: number; color: string; opacity: number; under: boolean; bold: boolean }

// ---- letters: the same fonts on the screen and in the file
const KOREAN = /[ᄀ-ᇿ㄰-㆏가-힣　-鿿＀-￯]/
export const familyFor = (text: string): FamilyId => (KOREAN.test(text) ? 'korean' : 'arimo')
export const cssFamily = (text: string) => (familyFor(text) === 'korean' ? 'pdfcat Korean' : 'pdfcat Sans')
let pen: CanvasRenderingContext2D | undefined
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

/** What's written on a page as it's shown, turned and cropped as it is */
export function linesOn({ watermark, numbering }: Marks, size: { width: number; height: number }, number?: Counted): Line[] {
  const lines: Line[] = []
  if (watermark?.text.trim()) {
    const text = watermark.text.trim(), { angle, opacity, color, under, tiled } = watermark, a = (angle * Math.PI) / 180, wide = measured(text, true)
    // (as long as that line across the page is, aslant; and never so high that it's cut off)
    const span = Math.min(size.width / Math.max(0.01, Math.abs(Math.cos(a))), size.height / Math.max(0.01, Math.abs(Math.sin(a))))
    const px = Math.min((span * watermark.size) / wide / (tiled ? 3 : 1), size.height * 0.5), line = { text, anchor: 'middle' as const, size: px, turn: -angle, color, opacity, under, bold: true }
    if (!tiled) lines.push({ ...line, x: size.width / 2, y: size.height / 2 })
    else {
      const dx = px * wide * 1.35, dy = px * 3.2, far = Math.hypot(size.width, size.height) / 2 + dx
      for (let j = -Math.ceil(far / dy); j <= Math.ceil(far / dy); j++) for (let i = -Math.ceil(far / dx); i <= Math.ceil(far / dx); i++) {
        const u = (i + (j % 2 ? 0.5 : 0)) * dx, v = j * dy, x = size.width / 2 + u * Math.cos(a) + v * Math.sin(a), y = size.height / 2 - u * Math.sin(a) + v * Math.cos(a)
        if (x > -dx / 2 && x < size.width + dx / 2 && y > -dx / 2 && y < size.height + dx / 2) lines.push({ ...line, x, y })
      }
    }
  }
  if (numbering && number) {
    const [edge, side] = numbering.at.split(' ') as ['top' | 'bottom', 'left' | 'center' | 'right']
    lines.push({
      text: labelOf(numbering.format, number), size: numbering.size, turn: 0, color: numbering.color, opacity: 1, under: false, bold: false, y: edge === 'top' ? EDGE : size.height - EDGE,
      ...(side === 'left' ? { x: EDGE * 1.4, anchor: 'start' } : side === 'right' ? { x: size.width - EDGE * 1.4, anchor: 'end' } : { x: size.width / 2, anchor: 'middle' }),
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
export type Written = { lines: (Line & { font: number })[][]; fonts: MarkFont[] }

/** What's to be written on a document's pages when it's saved; null: nothing */
export async function writtenOn(doc: Pick<OpenDocument, 'pages'>, all: Page[][]): Promise<Written | null> {
  const numbers = new Map(all.flatMap((pages) => [...numbersOf(pages)]))
  if (!doc.pages.some((p) => p.watermark || p.numbering)) return null
  for (const p of doc.pages) if (p.watermark) await loadFor(p.watermark.text, true) // (measured with that)
  const perPage = doc.pages.map((p) => linesOn(p, shownSizeOf(p, getSource(p.sourceId)!), numbers.get(p.id)))
  const characters = new Map<string, Set<number>>(), nameOf = (l: Line) => fileOf(familyFor(l.text), l.bold, false)
  for (const l of perPage.flat()) {
    const set = characters.get(nameOf(l)) ?? new Set<number>()
    for (const c of l.text) set.add(c.codePointAt(0)!)
    characters.set(nameOf(l), set)
  }
  const names = [...characters.keys()], fonts: MarkFont[] = []
  for (const name of names) {
    const cut = await subset((await fetchFont(name)).bytes, characters.get(name)!), { glyphs, widths, ascent, descent, box } = readFont(cut)
    fonts.push({ name, bytes: bare(cut), widths, ascent, descent, box, glyphs })
  }
  return { fonts, lines: perPage.map((lines) => lines.map((l) => ({ ...l, font: names.indexOf(nameOf(l)) }))) }
}

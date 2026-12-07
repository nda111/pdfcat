// Text laid over a page, unseen, where the same text is seen in an image: to be selected, searched and copied.
import { degrees, PDFDocument, PDFString, type PDFPage, type PDFRef } from '@cantoo/pdf-lib'
import type { Word } from './ocr'

type Point = [number, number]
/** Where an image is on a page (in the page's own units): its top left corner, and from there its other two */
export type Place = { corner: Point; right: Point; bottom: Point }

// A font without letters (nothing is drawn with it): each character is its own code, half as wide as it's high
const TO_UNICODE = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /Adobe-Identity-UCS def /CMapType 2 def
1 begincodespacerange <0000> <FFFF> endcodespacerange
1 beginbfrange <0000> <FFFF> <0000> endbfrange
endcmap CMapName currentdict /CMap defineresource pop end end`

export function unseenFont({ context }: PDFDocument): PDFRef {
  const BaseFont = 'GlyphLessFont'
  const letters = context.obj({
    Type: 'Font', Subtype: 'CIDFontType2', BaseFont, CIDToGIDMap: 'Identity', DW: 500,
    CIDSystemInfo: { Registry: PDFString.of('Adobe'), Ordering: PDFString.of('Identity'), Supplement: 0 },
    FontDescriptor: context.register(context.obj({
      Type: 'FontDescriptor', FontName: BaseFont, Flags: 5, FontBBox: [0, 0, 500, 1000], ItalicAngle: 0, Ascent: 1000, Descent: -1, CapHeight: 1000, StemV: 80,
    })),
  })
  return context.register(context.obj({
    Type: 'Font', Subtype: 'Type0', BaseFont, Encoding: 'Identity-H', DescendantFonts: [context.register(letters)],
    ToUnicode: context.register(context.flateStream(TO_UNICODE)),
  }))
}

/** Lays words over a page, each where it is in the image at `place` */
export function layWords(page: PDFPage, font: PDFRef, words: Word[], { corner, right, bottom }: Place) {
  if (!words.length) return
  const across: Point = [right[0] - corner[0], right[1] - corner[1]], down: Point = [bottom[0] - corner[0], bottom[1] - corner[1]]
  const wide = Math.hypot(...across), high = Math.hypot(...down)
  const unit = ([x, y]: Point, by: number): Point => [x / by, y / by], back = ([x, y]: Point): Point => [-x, -y]
  const U = unit(across, wide), V = unit(down, high)
  const n = (v: number) => String(Math.round(v * 1000) / 1000)
  const name = page.node.newFontDictionary('Unseen', font).asString()
  const parts = [`q BT 3 Tr ${name} 1 Tf`]
  for (const word of words) {
    const text = word.text.normalize('NFC')
    // (which way the letters go on, and which way is up for them)
    const [on, up] = word.turn === 90 ? [V, U] : word.turn === 270 ? [back(V), back(U)] : [U, back(V)]
    const length = word.width * (word.turn ? high : wide), size = word.size * (word.turn ? wide : high)
    const stretch = length / (0.5 * text.length)
    const x = corner[0] + word.x * across[0] + word.y * down[0], y = corner[1] + word.x * across[1] + word.y * down[1]
    const codes = [...`${text}${word.space ? ' ' : ''}`].flatMap((c) => c.split('')).map((c) => c.charCodeAt(0).toString(16).padStart(4, '0')).join('')
    parts.push(`${n(on[0] * stretch)} ${n(on[1] * stretch)} ${n(up[0] * size)} ${n(up[1] * size)} ${n(x)} ${n(y)} Tm <${codes}> Tj`)
  }
  parts.push('ET Q')
  const { context } = page.doc
  page.node.normalize()
  page.node.addContentStream(context.register(context.flateStream(parts.join('\n'))))
}

/** For pages there are, their text alone: each page as big as the one it goes over, and turned as it is */
export type TextPage = { box: [number, number, number, number]; rotate: number; words: Word[]; place: Place }

export async function textPages(pages: TextPage[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create(), font = unseenFont(doc)
  for (const { box: [x1, y1, x2, y2], rotate, words, place } of pages) {
    const page = doc.addPage([x2 - x1, y2 - y1])
    page.setMediaBox(x1, y1, x2 - x1, y2 - y1)
    page.setRotation(degrees(rotate))
    layWords(page, font, words, place)
  }
  return doc.save()
}

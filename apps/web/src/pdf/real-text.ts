// Text in a PDF, drawn letter by letter where each is to be, in fonts put into the file
import { PDFString, type PDFDocument, type PDFPage, type PDFRef } from '@cantoo/pdf-lib'
import type { Run } from './letters'

/** A font's file, and what's told by it (see fonts.ts) */
export type TextFont = { name: string; bytes: Uint8Array; widths: Float64Array; ascent: number; descent: number; box: [number, number, number, number] }

const n = (v: number) => String(Math.round(v * 10000) / 10000)
const hex = (v: number) => v.toString(16).padStart(4, '0')
const utf16 = (text: string) => text.split('').map((c) => hex(c.charCodeAt(0))).join('')

export function textWriter(doc: PDFDocument, fonts: TextFont[]) {
  const { context } = doc
  // Each letter there is has a code of its own, which tells how it's drawn and what it is: the same shape may be two characters
  const used = fonts.map(() => ({ ref: undefined as PDFRef | undefined, codes: new Map<string, number>(), letters: [] as { glyph: number; text: string }[] }))
  const codeOf = (face: number, glyph: number, text: string) => {
    const { codes, letters } = used[face]!, key = `${glyph} ${text}`
    if (!codes.has(key)) codes.set(key, letters.push({ glyph, text }))
    return codes.get(key)!
  }
  type Names = { font: (ref: PDFRef) => string; shade: (alpha: number) => string }
  return {
    /** Draws text on a page; the runs are in points from its top left */
    write(page: PDFPage, runs: Run[], height: number) {
      const code = this.code(runs, height, {
        font: (ref) => page.node.newFontDictionary('Text', ref).asString(), shade: (ca) => page.node.newExtGState('Shade', context.obj({ Type: 'ExtGState', ca })).asString(),
      })
      if (!code) return
      page.node.normalize()
      page.node.addContentStream(context.register(context.flateStream(`q\n${code}\nQ`)))
    },
    /** What draws it; `names` gives fonts and how much is seen through a name on the page */
    code(runs: Run[], height: number, name: Names): string {
      const out: string[] = [], names = new Map<number, string>(), shades = new Map<number, string>()
      let color = '', alpha = 1
      for (const run of runs) {
        const font = used[run.face]!
        font.ref ??= context.nextRef()
        if (!names.has(run.face)) names.set(run.face, name.font(font.ref))
        if (run.clip) out.push(`q ${n(run.clip.x)} ${n(height - run.clip.y - run.clip.h)} ${n(run.clip.w)} ${n(run.clip.h)} re W n`)
        const fill = `${run.color.map((v) => n(v)).join(' ')} rg`
        if (fill !== color) out.push((color = fill))
        if (run.alpha !== alpha) {
          alpha = run.alpha
          if (!shades.has(alpha)) shades.set(alpha, name.shade(alpha))
          out.push(`${shades.get(alpha)} gs`)
        }
        const [a, b, c, d, e, f] = run.matrix, size = Math.hypot(c, d) || 1
        let codes = '', pen = 0, up = 0
        const parts: string[] = [], shown: string[] = []
        // (a letter laid out higher or lower than the line, a mark over another say: the line's shown so far, then raised for it)
        const flush = () => { if (codes) parts.push(`<${codes}>`); codes = ''; if (parts.length) shown.push(`[${parts.join(' ')}] TJ`); parts.length = 0 }
        for (const { glyph, text, at, rise = 0 } of run.glyphs) {
          if (rise !== up) { flush(); shown.push(`${n(rise * size)} Ts`); up = rise }
          const off = Math.round((pen - at) * 1000)
          if (off) {
            if (codes) parts.push(`<${codes}>`)
            parts.push(String(off))
            codes = ''
            pen = at
          }
          codes += hex(codeOf(run.face, glyph, text))
          pen += Math.round(fonts[run.face]!.widths[glyph]! * 1000) / 1000
        }
        flush()
        if (up) shown.push('0 Ts')
        const text = `BT ${names.get(run.face)} ${n(size)} Tf ${n(a / size)} ${n(-b / size)} ${n(c / size)} ${n(-d / size)} ${n(e)} ${n(height - f)} Tm ${shown.join(' ')} ET`
        out.push(run.actual ? `/Span << /ActualText <FEFF${utf16(run.actual)}> >> BDC ${text} EMC` : text)
        if (run.clip) {
          out.push('Q')
          color = ''
          alpha = NaN
        }
      }
      return out.join('\n')
    },
    /** Puts in the fonts, once all is written */
    end() {
      fonts.forEach((font, i) => {
        const { ref, letters } = used[i]!
        if (!ref) return
        const BaseFont = `${'ABCDEFGHIJ'[Math.floor(i / 10) % 10]}${'KLMNOPQRST'[i % 10]}PCAT+${font.name}`, thousand = (v: number) => Math.round(v * 1000)
        const map = new Uint8Array(2 * (letters.length + 1)), unicode: string[] = []
        letters.forEach(({ glyph }, j) => map.set([glyph >> 8, glyph & 255], 2 * (j + 1)))
        for (let j = 0; j < letters.length; j += 100) {
          const some = letters.slice(j, j + 100)
          // (a letter that's part of another's character, laid out as several: none, the text's found with the first)
          const told = some.flatMap(({ text }, k) => (text ? [`<${hex(j + k + 1)}> <${utf16(text)}>`] : []))
          if (told.length) unicode.push(`${told.length} beginbfchar\n${told.join('\n')}\nendbfchar`)
        }
        const descendant = context.obj({
          Type: 'Font', Subtype: 'CIDFontType2', BaseFont, CIDSystemInfo: { Registry: PDFString.of('Adobe'), Ordering: PDFString.of('Identity'), Supplement: 0 },
          DW: 1000, W: [1, letters.map(({ glyph }) => thousand(font.widths[glyph]!))], CIDToGIDMap: context.register(context.flateStream(map)),
          FontDescriptor: context.register(context.obj({
            Type: 'FontDescriptor', FontName: BaseFont, Flags: 4 | (/Italic/.test(font.name) ? 64 : 0) | (/Tinos|Caladea|Myeongjo/.test(font.name) ? 2 : 0), FontBBox: font.box.map(thousand), ItalicAngle: /Italic/.test(font.name) ? -12 : 0,
            Ascent: thousand(font.ascent), Descent: -thousand(font.descent), CapHeight: 700, StemV: /Bold/.test(font.name) ? 140 : 80, FontFile2: context.register(context.flateStream(font.bytes, { Length1: font.bytes.length })),
          })),
        })
        context.assign(ref, context.obj({
          Type: 'Font', Subtype: 'Type0', BaseFont, Encoding: 'Identity-H', DescendantFonts: [context.register(descendant)],
          ToUnicode: context.register(context.flateStream(`/CIDInit /ProcSet findresource begin 12 dict begin begincmap
/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def
/CMapName /Adobe-Identity-UCS def /CMapType 2 def
1 begincodespacerange <0000> <FFFF> endcodespacerange
${unicode.join('\n')}
endcmap CMapName currentdict /CMap defineresource pop end end`)),
        }))
      })
    },
  }
}

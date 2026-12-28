// A line of text as it's written into a PDF, in pieces: each in the font that has its letters (the text's own; else, by its script,
// one of the Noto fonts, Japanese and Chinese among them; else those of symbols and maths), laid out with HarfBuzz where the
// script's letters join or change by those beside them (Arabic, the scripts of India, Thai…), in the order it's read in, right to
// left too; and what no font here has, an emoji above all, as a picture of it as the browser draws it. Nothing is left out.
//
// Which font each letter is in is chosen once, on the page, as the fonts are gathered (plan, marks.ts): each font is cut down to
// the letters that are its. Where the PDF is written (a worker), the line's pieces are found again from those (lineOf), each
// letter in the first of its fonts that has it, as it was chosen.
import { FAMILIES, fileOf, type FamilyId } from './fonts'

/** A font as it's written with: its letters by their characters, how wide each is; `layout`: the font with its rules, to lay out by */
export type PieceFont = { glyphs: Map<number, number>; widths: Float64Array; layout?: Uint8Array }
/** What a letter no font has is drawn as: which of the images, and how wide (in parts of the size) */
export type Drawn = Record<string, { image: number; width: number }>
/** How a picture of a letter is drawn: px for its size, as high as `high` of it, its line `up` from its top */
export const DRAWN = { px: 96, high: 1.25, up: 0.95 }
export type Glyph = { glyph: number; text: string; at: number; /** how far up, in parts of the size */ rise?: number }
export type Piece = ({ face: number; glyphs: Glyph[]; /** what it says, if it's laid out by HarfBuzz */ actual?: string } | { image: number }) & { /** where it starts and ends along the line, in parts of the size */ start: number; end: number }

const graphemes = (text: string) => [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)].map((s) => s.segment)
/** Its characters that are to be in a font (not those that only join others, or tell how they're shown) */
const needed = (g: string) => [...g].map((c) => c.codePointAt(0)!).filter((c) => c !== 0x200d && c !== 0x200c && (c < 0xfe00 || c > 0xfe0f) && (c < 0xe0100 || c > 0xe01ef))
/** An emoji as such (in colour), not a symbol in a font: drawn as the browser draws it */
export const isEmoji = (g: string) => /\p{Regional_Indicator}|\u20e3|\ufe0f/u.test(g) || /\p{Emoji_Presentation}/u.test(g) || (/\p{Extended_Pictographic}/u.test(g) && g.includes('\u200d'))

const SCRIPTS: [RegExp, FamilyId][] = [
  [/[\p{Script=Hiragana}\p{Script=Katakana}]/u, 'japanese'], [/\p{Script=Arabic}/u, 'arabic'], [/\p{Script=Hebrew}/u, 'hebrew'], [/\p{Script=Thaana}/u, 'thaana'],
  [/\p{Script=Thai}/u, 'thai'], [/\p{Script=Lao}/u, 'lao'], [/\p{Script=Khmer}/u, 'khmer'], [/\p{Script=Myanmar}/u, 'myanmar'], [/\p{Script=Devanagari}/u, 'devanagari'],
  [/\p{Script=Bengali}/u, 'bengali'], [/\p{Script=Gurmukhi}/u, 'gurmukhi'], [/\p{Script=Gujarati}/u, 'gujarati'], [/\p{Script=Oriya}/u, 'oriya'], [/\p{Script=Tamil}/u, 'tamil'],
  [/\p{Script=Telugu}/u, 'telugu'], [/\p{Script=Kannada}/u, 'kannada'], [/\p{Script=Malayalam}/u, 'malayalam'], [/\p{Script=Sinhala}/u, 'sinhala'],
  [/\p{Script=Mongolian}/u, 'mongolian'], [/\p{Script=Georgian}/u, 'georgian'], [/\p{Script=Armenian}/u, 'armenian'], [/\p{Script=Ethiopic}/u, 'ethiopic'],
]
const HAN = /[\p{Script=Han}\u3000-\u303f\uff00-\uffef]/u, KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u
const AFTER: FamilyId[] = ['symbols', 'symbolsMore', 'math']

/** The fonts a letter may be in, in the order they're tried: the text's own, its script's, those of symbols, any of East Asia's */
function familiesFor(g: string, own: FamilyId, text: string): FamilyId[] {
  const first = SCRIPTS.find(([re]) => re.test(g))?.[1]
  const han: FamilyId[] = HAN.test(g) ? (KANA.test(text) ? ['japanese', 'chinese', 'chineseTraditional', 'chineseHongKong'] : ['chinese', 'chineseTraditional', 'chineseHongKong', 'japanese']) : []
  return [...new Set<FamilyId>([own, ...(first ? [first] : []), ...han, ...AFTER, 'korean', 'chinese', 'japanese', 'chineseTraditional'])]
}

export type Plan = {
  /** each font's file, and the characters that are to be in it */
  fonts: Map<string, Set<number>>
  /** the order its fonts are tried in, by their files (the text's own first) */
  order: string[]
  /** what's drawn as a picture */
  drawn: Set<string>
}
/** Which font each of a text's letters is in (`covers`: what a font's file has), and what's drawn instead */
export async function plan(text: string, own: FamilyId, bold: boolean, covers: (file: string) => Promise<Map<number, number>>): Promise<Plan> {
  // (East Asian text without Hangul: Japanese if it has kana, else Chinese; the Korean font would draw its Han characters the Korean way)
  if (own === 'korean' && !/\p{Script=Hangul}/u.test(text)) own = KANA.test(text) ? 'japanese' : HAN.test(text) ? 'chinese' : own
  const fonts = new Map<string, Set<number>>(), drawn = new Set<string>(), order: string[] = [], ownFile = fileOf(own, bold, false)
  const add = (file: string, codes: number[]) => { if (!order.includes(file)) order.push(file); const set = fonts.get(file) ?? new Set<number>(); codes.forEach((c) => set.add(c)); fonts.set(file, set) }
  add(ownFile, [])
  for (const g of new Set(graphemes(text))) {
    const codes = needed(g)
    if (!codes.length || /^\s+$/u.test(g)) { add(ownFile, codes); continue }
    if (isEmoji(g)) { drawn.add(g); continue }
    let found = false
    for (const family of familiesFor(g, own, text)) {
      const file = fileOf(family, bold && FAMILIES[family].bold, false), has = await covers(file).catch(() => null)
      if (has && codes.every((c) => has.has(c))) { add(file, codes); found = true; break }
    }
    if (!found) drawn.add(g)
  }
  // (the order a letter's fonts are tried in later: the text's own, then the others as they first came)
  return { fonts, order, drawn }
}
/** Whether that file's font is laid out with HarfBuzz */
export const isShaped = (file: string) => Object.values(FAMILIES).some((f) => 'shaped' in f && f.shaped && file.startsWith(`${f.file}-`))

// ---- where it's written

type Shaper = typeof import('harfbuzzjs')
let shaper: Shaper | null = null
const shapers = new Map<Uint8Array, { font: InstanceType<Shaper['Font']>; upem: number; runs: Map<string, { glyphs: Glyph[]; end: number }> }>()
/** Has HarfBuzz there to lay out with, if any of these fonts is to be */
export async function readyToShape(fonts: PieceFont[]) {
  if (!shaper && fonts.some((f) => f.layout)) shaper = await import('harfbuzzjs')
}

const RTL = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Thaana}\p{Script=Syriac}\p{Script=Nko}]/u, LTR = /[\p{L}\p{N}]/u
/** A line in its pieces, as they're seen from left to right; `faces`: its fonts in the order they're tried */
export function lineOf(text: string, faces: number[], fonts: PieceFont[], drawn: Drawn = {}): { pieces: Piece[]; end: number } {
  // Each letter's font (or picture), and which way it's read
  type Bit = { g: string; face: number | null; image: number | null; rtl: boolean | null }
  const bits: Bit[] = []
  for (const g of graphemes(text)) {
    const codes = needed(g), face = codes.length ? faces.find((f) => fonts[f] && codes.every((c) => fonts[f]!.glyphs.has(c))) : faces[0]
    const picture = face === undefined ? drawn[g] : undefined
    if (face === undefined && !picture) continue
    bits.push({ g, face: face ?? null, image: picture?.image ?? null, rtl: RTL.test(g) ? true : LTR.test(g) ? false : null })
  }
  // (the line goes left to right, as the page shows it (its text has no way of its own there); what's read right to left in it,
  //  that way; what has no way goes that of those around it, if they go the same way)
  const base = false
  bits.forEach((b, i) => {
    if (b.rtl !== null) return
    const before = bits.slice(0, i).reverse().find((x) => x.rtl !== null)?.rtl, after = bits.slice(i + 1).find((x) => x.rtl !== null)?.rtl
    b.rtl = before !== undefined && before === after ? before : base
  })
  const level = (b: Bit) => (b.rtl ? 1 : base ? 2 : 0)
  // In runs of one font (or one picture) and one way
  type Out = { level: number; face: number | null; image: number | null; text: string }
  const runs: Out[] = []
  for (const b of bits) {
    const last = runs.at(-1)
    if (last && last.level === level(b) && last.face === b.face && b.image === null && last.image === null) last.text += b.g
    else runs.push({ level: level(b), face: b.face, image: b.image, text: b.g })
  }
  // (as they're seen: those of each level and up turned round, the highest first)
  const top = Math.max(0, ...runs.map((r) => r.level)), seen = [...runs]
  for (let k = top; k >= 1; k--) {
    for (let i = 0; i < seen.length; ) {
      if (seen[i]!.level < k) { i++; continue }
      let j = i
      while (j < seen.length && seen[j]!.level >= k) j++
      seen.splice(i, j - i, ...seen.slice(i, j).reverse())
      i = j
    }
  }
  const pieces: Piece[] = []
  let x = 0
  for (const r of seen) {
    const rtl = r.level % 2 === 1
    if (r.image !== null) {
      const width = Object.values(drawn).find((d) => d.image === r.image)?.width ?? 1
      pieces.push({ image: r.image, start: x, end: x + width })
      x += width
      continue
    }
    const font = fonts[r.face!]!, glyphs: Glyph[] = [], start = x
    if (font.layout && shaper) {
      glyphs.push(...shaped(font, r.text, rtl))
      x += shapedEnd(font, r.text, rtl)
    } else {
      // (a letter at a time; those read right to left, from their last)
      const letters = rtl ? graphemes(r.text).reverse() : graphemes(r.text)
      for (const g of letters) for (const c of needed(g).length ? needed(g) : [g.codePointAt(0)!]) {
        const glyph = font.glyphs.get(c)
        if (!glyph) continue
        glyphs.push({ glyph, text: String.fromCodePoint(c), at: x - start })
        x += font.widths[glyph] ?? 0
      }
    }
    if (glyphs.length) pieces.push({ face: r.face!, glyphs, start, end: x, ...(font.layout && shaper && !rtl && { actual: r.text }) /* (right to left, its letters tell it better: readers turn what's told round themselves) */ })
  }
  return { pieces, end: x }
}

function hbOf(font: PieceFont) {
  let made = shapers.get(font.layout!)
  if (!made) {
    const face = new shaper!.Face(new shaper!.Blob(font.layout!), 0)
    made = { font: new shaper!.Font(face), upem: face.upem, runs: new Map() }
    shapers.set(font.layout!, made)
  }
  return made
}
/** A run laid out by HarfBuzz: its letters as they're seen, left to right, and where each is (in parts of the size); kept for the
 *  font, as the same words come again and again (measured as lines are broken, then written) */
function shapeRun(font: PieceFont, text: string, rtl: boolean): { glyphs: Glyph[]; end: number } {
  const made = hbOf(font), key = `${rtl ? 'r' : 'l'}${text}`, known = made.runs.get(key)
  if (known) return known
  const buffer = new shaper!.Buffer()
  buffer.addText(text)
  buffer.guessSegmentProperties()
  buffer.setDirection(rtl ? shaper!.Direction.RTL : shaper!.Direction.LTR)
  shaper!.shape(made.font, buffer)
  const all = buffer.getGlyphInfosAndPositions(), starts = [...new Set(all.map((g) => g.cluster))].sort((a, b) => a - b)
  // (each cluster's text with its first letter; the others of it, none: one character drawn as several letters is found once)
  const textOf = (cluster: number) => { const i = starts.indexOf(cluster), next = starts[i + 1] ?? text.length; return text.slice(cluster, next) }
  const told = new Set<number>(), glyphs: Glyph[] = []
  let pen = 0
  for (const g of all) {
    const first = !told.has(g.cluster)
    told.add(g.cluster)
    glyphs.push({ glyph: g.codepoint, text: first ? textOf(g.cluster) : '', at: (pen + (g.xOffset ?? 0)) / made.upem, ...(g.yOffset ? { rise: g.yOffset / made.upem } : {}) })
    pen += g.xAdvance ?? 0
  }
  const run = { glyphs, end: pen / made.upem }
  if (made.runs.size > 2000) made.runs.clear()
  made.runs.set(key, run)
  return run
}
const shaped = (font: PieceFont, text: string, rtl: boolean) => shapeRun(font, text, rtl).glyphs
const shapedEnd = (font: PieceFont, text: string, rtl: boolean) => shapeRun(font, text, rtl).end

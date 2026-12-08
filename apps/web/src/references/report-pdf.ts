// The report set on A4 pages: its letters in the app's own fonts, its tables' heads on each page they go on to, its pages numbered
import { PDFDocument, PDFString, rgb, type PDFPage } from '@cantoo/pdf-lib'
import { bare, fetchFont, fileOf, readFont, subset, type Letters } from '../pdf/fonts'
import type { Run } from '../pdf/letters'
import { textWriter } from '../pdf/real-text'
import { aside, COLORS, placeIn, type ReportData, type Row } from './report'

const WIDTH = 595.28, HEIGHT = 841.89, SIDE = 48, TOP = 52, BOTTOM = 54, ROOM = WIDTH - 2 * SIDE
const INK = '#24211e', DIM = '#6b645d', LINE = '#d6d0c8', SHADE = '#f4f2ef', URL = '#1a5fb4'
type Bit = { text: string; bold?: boolean; color?: string; size?: number; url?: string; strike?: boolean }
type Placed = Bit & { x: number; width: number }
type Set_ = { lines: Placed[][]; height: number; leading: number; size: number }

export async function toPdf({ t, ...d }: ReportData): Promise<Blob> {
  // Latin letters from one font, all others from the Korean one, each as a whole first: what's used of them is known at the end
  const names = [fileOf('arimo', false, false), fileOf('arimo', true, false), fileOf('korean', false, false), fileOf('korean', true, false)], whole = await Promise.all(names.map((n) => fetchFont(n)))
  const used = names.map(() => new Set<number>())
  const faceOf = (c: number, bold = false) => { const order = bold ? [1, 3, 0, 2] : [0, 2, 1, 3]; return order.find((f) => whole[f]!.letters.glyphs.has(c)) ?? -1 }
  const widthOf = (text: string, size: number, bold = false) => [...text].reduce((w, ch) => { const c = ch.codePointAt(0)!, f = faceOf(c, bold); return f < 0 ? w : w + whole[f]!.letters.widths[whole[f]!.letters.glyphs.get(c)!]! }, 0) * size

  /** Broken into lines no wider than that: after spaces, between Korean words only there, and within what's longer than a line */
  function set(bits: Bit[], room: number, size = 9.5, leading = 1.5): Set_ {
    const lines: Placed[][] = [[]]
    let x = 0
    const put = (bit: Bit, text: string, width: number) => {
      const line = lines.at(-1)!, before = line.at(-1)
      if (before && before.bold === bit.bold && before.color === bit.color && before.size === bit.size && before.url === bit.url && before.strike === bit.strike) { before.text += text; before.width += width } else line.push({ ...bit, text, x, width })
      x += width
    }
    for (const bit of bits) for (const [i, part] of bit.text.split('\n').entries()) {
      if (i) { lines.push([]); x = 0 }
      for (let word of part.split(/(?<=\s)(?=\S)|(?<=[/-])(?=[^\s/-])/)) {
        const measure = (s: string) => widthOf(s, bit.size ?? size, bit.bold)
        if (x + measure(word.trimEnd()) > room && x > 0) { lines.push([]); x = 0 }
        while (measure(word.trimEnd()) > room) {
          const all = [...word]
          let n = 1
          while (measure(all.slice(0, n + 1).join('')) <= room) n++
          put(bit, all.slice(0, n).join(''), measure(all.slice(0, n).join('')))
          lines.push([])
          x = 0
          word = all.slice(n).join('')
        }
        put(bit, word, measure(word))
      }
    }
    return { lines, leading, size, height: lines.length * size * leading }
  }

  // What's on each page: drawn once all of it is placed, as the fonts are cut down to it then
  type Draw = { runs: { bit: Placed; x: number; y: number; size: number }[]; boxes: { x: number; y: number; w: number; h: number; color: string }[] }
  const pages: Draw[] = []
  let page: Draw, y = 0, head: (() => void) | null = null
  const next = () => {
    pages.push((page = { runs: [], boxes: [] }))
    y = TOP
    head?.()
  }
  next()
  const need = (height: number) => { if (y + height > HEIGHT - BOTTOM && y > TOP + 40) next() }
  const box = (x: number, top: number, w: number, h: number, color: string) => page.boxes.push({ x, y: top, w, h, color })
  const write = (s: Set_, x: number, top: number) => s.lines.forEach((line, i) => { for (const bit of line) page.runs.push({ bit, x: x + bit.x, y: top + (i + 0.5) * s.size * s.leading + s.size * 0.35, size: bit.size ?? s.size }) })
  const paragraph = (bits: Bit[], { size = 9.5, after = 6, inset = 0, keep = 0, bar = '' } = {}) => {
    const s = set(bits, ROOM - inset, size)
    need(s.height + keep)
    if (bar) box(SIDE, y, 2.2, s.height, bar)
    write(s, SIDE + inset, y)
    y += s.height + after
  }
  const heading = (text: string) => {
    y += pages.length > 1 && y < TOP + 5 ? 0 : 16
    paragraph([{ text, bold: true }], { size: 14, after: 8, keep: 70 })
  }
  function table(widths: number[], heads: string[], rows: { cells: Bit[][] }[], size = 8.8) {
    const put = (cells: Bit[][], isHead = false) => {
      const sets = cells.map((c, i) => set(c, widths[i]! - 10, size)), height = Math.max(...sets.map((s) => s.height)) + 8
      if (!isHead) need(height)
      if (isHead) box(SIDE, y, ROOM, height, SHADE)
      let x = SIDE
      sets.forEach((s, i) => { write(s, x + 5, y + 4); x += widths[i]! })
      y += height
      box(SIDE, y - (isHead ? 0.8 : 0.4), ROOM, isHead ? 0.8 : 0.4, isHead ? INK : LINE)
    }
    const titles = () => put(heads.map((text) => [{ text, bold: true }]), true)
    need(70)
    titles()
    head = titles
    for (const row of rows) put(row.cells)
    head = null
    y += 8
  }
  const verdict = (r: Row): Bit[] => [{ text: t(`ref_${r.verdict}`), bold: true, color: COLORS[r.verdict] }, ...(r.byHand ? [{ text: ` (${t('refByHand')})`, color: DIM }] : [])], at = (r: Row): Bit[] => (r.found?.url ? [{ text: r.found.doi || r.found.url, color: URL, url: r.found.url }] : [])

  paragraph([{ text: d.title, bold: true }], { size: 21, after: 2 })
  paragraph([{ text: d.name, color: DIM }], { size: 11.5, after: 6 })
  paragraph([{ text: `${d.when}  ·  ${d.sources}  ·  pdfcat ${d.version}`, color: DIM }], { size: 8.5, after: 16 })
  // ---- counts: a bar of them, and what each is
  let x = SIDE
  for (const c of d.counts) if (c.n) { const w = (ROOM * c.n) / d.all.length; box(x, y, w - 1, 7, COLORS[c.verdict]); x += w }
  y += 16
  const each = ROOM / (d.counts.length + 1)
  ;[{ n: d.all.length, label: t('refTotal'), color: INK }, ...d.counts.map((c) => ({ n: c.n, label: t(`ref_${c.verdict}`), color: COLORS[c.verdict] }))].forEach((c, i) => {
    write(set([{ text: String(c.n), bold: true, color: c.color }], each, 18), SIDE + i * each, y)
    write(set([{ text: c.label, color: DIM }], each - 6, 8.2), SIDE + i * each, y + 27)
  })
  y += 54
  if (d.attention.length) {
    heading(t('refAttention'))
    for (const r of d.attention) {
      paragraph([{ text: `[${r.n}]  `, bold: true }, ...verdict(r), { text: `   ${r.kind}`, color: DIM, size: 8.5 }], { size: 10.5, after: 3, keep: 60 })
      paragraph([{ text: r.text }], { inset: 10, after: 5, bar: COLORS[r.verdict] })
      for (const m of r.remarks) paragraph([{ text: m, color: COLORS[r.verdict], bold: true }], { after: 4 })
      if (r.differences.length) table([62, (ROOM - 62) / 2, (ROOM - 62) / 2], ['', t('refCitedAs'), t('refFoundAs')], r.differences.map((f) => ({ cells: [[{ text: f.label, bold: true }], [{ text: f.cited, color: COLORS.retracted, strike: true }], [{ text: f.found, color: COLORS.confirmed }]] })))
      if (r.found) paragraph([{ text: `${t('refFoundAs')}: `, bold: true }, { text: `${r.found.title}. ${placeIn(r.found).join('. ')}. ` }, ...at(r)], { size: 9, after: 4 })
      if (r.note) paragraph([{ text: `${t('refNote')}: `, bold: true }, { text: r.note }], { size: 9, after: 4 })
      paragraph([{ text: `${t('refAsked')}: ${r.sources}`, color: DIM }], { size: 8, after: 14 })
    }
  }
  heading(t('refAll'))
  const w = [34, 84, 58]
  table([...w, ROOM - w.reduce((a, b) => a + b)], [t('refNumber'), t('refVerdict'), t('refKind'), t('reference')], d.all.map((r) => ({ cells: [[{ text: r.n }], verdict(r), [{ text: r.kind }], [{ text: r.text }, ...(at(r).length ? [{ text: '\n' }, ...at(r)] : []), ...aside(r, t).map((a) => ({ text: `\n${a}`, color: DIM, size: 7.8 }))]] })))
  heading(t('refLimits'))
  for (const l of d.limits) paragraph([{ text: `•  ${l}` }], { after: 3 })
  pages.forEach((p, i) => {
    page = p
    const s = set([{ text: `${i + 1} / ${pages.length}`, color: DIM }], 100, 8.5), wide = s.lines[0]!.reduce((n, b) => n + b.width, 0)
    write(s, (WIDTH - wide) / 2, HEIGHT - 34)
    if (i) write(set([{ text: `${d.title}  ·  ${d.name}`, color: DIM }], ROOM, 8), SIDE, 26)
  })

  // ---- drawn
  for (const { runs } of pages) for (const { bit } of runs) for (const ch of bit.text) { const c = ch.codePointAt(0)!, f = faceOf(c, bit.bold); if (f >= 0) used[f]!.add(c) }
  const cut: { name: string; bytes: Uint8Array; letters: Letters; at: number }[] = []
  for (const [i, name] of names.entries()) if (used[i]!.size) { const made = await subset(whole[i]!.bytes, used[i]!); cut.push({ name, bytes: bare(made), letters: readFont(made), at: i }) }
  const doc = await PDFDocument.create(), writer = textWriter(doc, cut.map((c) => ({ name: c.name, bytes: c.bytes, ...c.letters })))
  doc.setTitle(`${d.title}: ${d.name}`, { showInWindowTitleBar: true })
  doc.setLanguage(d.lang)
  doc.setCreator('pdfcat')
  const color = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]
  for (const { runs, boxes } of pages) {
    const sheet: PDFPage = doc.addPage([WIDTH, HEIGHT]), letters: Run[] = []
    for (const b of boxes) sheet.drawRectangle({ x: b.x, y: HEIGHT - b.y - b.h, width: b.w, height: b.h, color: rgb(...color(b.color)) })
    for (const { bit, x: from, y: down, size } of runs) {
      let along = 0, run: Run | undefined
      for (const ch of bit.text) {
        const c = ch.codePointAt(0)!, f = cut.findIndex((k) => k.at === faceOf(c, bit.bold))
        if (f < 0) continue
        const { glyphs, widths } = cut[f]!.letters, glyph = glyphs.get(c)!
        if (run?.face !== f) letters.push((run = { face: f, glyphs: [], end: 0, matrix: [size, 0, 0, -size, from + along * size, down], color: color(bit.color ?? INK), alpha: 1, space: false }))
        run.glyphs.push({ glyph, text: ch, at: run.end })
        run.end += widths[glyph]!
        along += widths[glyph]!
      }
      if (bit.strike) sheet.drawLine({ start: { x: from, y: HEIGHT - down + size * 0.3 }, end: { x: from + bit.width, y: HEIGHT - down + size * 0.3 }, thickness: 0.6, color: rgb(...color(bit.color ?? INK)) })
      if (bit.url && /^https?:/.test(bit.url)) sheet.node.addAnnot(doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Border: [0, 0, 0], Rect: [from, HEIGHT - down - 2, from + bit.width, HEIGHT - down + size], A: { Type: 'Action', S: 'URI', URI: PDFString.of(bit.url) } })))
    }
    writer.write(sheet, letters, HEIGHT)
  }
  writer.end()
  return new Blob([(await doc.save()) as Uint8Array<ArrayBuffer>], { type: 'application/pdf' })
}

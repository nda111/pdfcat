// Fills in a file's form fields: their values, and how they're drawn, in fonts put into the file
import { PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFRef, PDFString, type PDFDocument, type PDFObject } from '@cantoo/pdf-lib'
import { PAD, ROUND, setIn, type FieldValue } from '../form'
import type { Written } from '../marks'
import { LEADING } from '../markup'
import { OURS, rounded, stateText } from './form-fields'
import type { Run } from './letters'
import { lineOf } from './pieces'
import { textWriter } from './real-text'

const N = (name: string) => PDFName.of(name)
const n = (v: number) => String(Math.round(v * 1000) / 1000)

export function fillIn(doc: PDFDocument, values: Record<string, FieldValue>, written: Written) {
  const { context, catalog } = doc, form = catalog.lookup(N('AcroForm'))
  if (!(form instanceof PDFDict)) return
  const writer = textWriter(doc, written.fonts), text = (o?: PDFObject) => (o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : ''), num = (o: PDFObject | undefined, other: number) => (o instanceof PDFNumber ? o.asNumber() : other)
  /** What a field has, or those it's under */
  const given = (d: PDFDict, key: string): PDFObject | undefined => { for (let at: PDFObject | undefined = d, i = 0; at instanceof PDFDict && i < 20; at = at.lookup(N('Parent')), i++) { const v = at.lookup(N(key)); if (v) return v } return form.lookup(N(key)) }
  const seen = new Set<PDFObject>()
  const visit = (ref: PDFObject, above: string) => {
    const d = context.lookup(ref)
    if (!(d instanceof PDFDict) || seen.has(d)) return
    seen.add(d)
    const own = text(d.lookup(N('T'))), name = own ? (above ? `${above}.${own}` : own) : above, kids = d.lookup(N('Kids')), under = kids instanceof PDFArray ? kids.asArray() : [], isField = under.some((k) => { const kid = context.lookup(k); return kid instanceof PDFDict && kid.has(N('T')) })
    if (isField) return under.forEach((k) => visit(k, name))
    if (!(name in values)) return
    const value = values[name]!, kind = given(d, 'FT'), widgets = (under.length ? under : [ref]).map((k) => context.lookup(k)).filter((k): k is PDFDict => k instanceof PDFDict)
    if (kind === N('Btn')) {
      // (each has a state for when it's on; what that's called may be its value, or only which of the values it is)
      const opt = given(d, 'Opt'), states = widgets.map((w, i) => {
        const looks = w.lookup(N('AP')), normal = looks instanceof PDFDict ? looks.lookup(N('N')) : undefined, on = normal instanceof PDFDict ? normal.keys().find((k) => k !== N('Off')) : undefined
        return on && (stateText(on) === value || (opt instanceof PDFArray && text(opt.lookup(i)) === value)) ? on : N('Off')
      })
      d.set(N('V'), states.find((state) => state !== N('Off')) ?? N('Off'))
      widgets.forEach((w, i) => w.set(N('AS'), states[i]!))
      return
    }
    const flags = num(given(d, 'Ff'), 0), choice = kind === N('Ch'), list = [value].flat()
    d.set(N('V'), list.length === 1 || !choice ? PDFHexString.fromText(list.join('\n')) : context.obj(list.map((v) => PDFHexString.fromText(v)) as never))
    for (const key of ['RV', 'I']) d.delete(N(key))
    // (what's shown for a choice may be another text than its value)
    const options = given(d, 'Opt'), shownFor = (v: string) => {
      if (options instanceof PDFArray) for (let i = 0; i < options.size(); i++) { const o = options.lookup(i); if (o instanceof PDFArray && text(o.lookup(0)) === v) return text(o.lookup(1)) }
      return v
    }
    // (a list has all of them, those chosen marked)
    const all = choice && !(flags & 131072) && options instanceof PDFArray ? options.asArray().map((_, i) => { const o = options.lookup(i); return o instanceof PDFArray ? text(o.lookup(0)) : text(o) }) : null
    const said = (all ?? list).map((v) => (choice ? shownFor(v) : v)).join('\n'), marked = new Set(all?.flatMap((v, i) => (list.includes(v) ? [i] : [])))
    for (const w of widgets) draw(w, said, { multiline: (!choice && !!(flags & 4096)) || (choice && !(flags & 131072)), comb: !choice && !!(flags & 16777216), maxLen: num(given(d, 'MaxLen'), 0) }, marked)
  }
  const draw = (w: PDFDict, said: string, how: { multiline: boolean; comb: boolean; maxLen: number }, marked: ReadonlySet<number>) => {
    const box = w.lookup(N('Rect'))
    if (!(box instanceof PDFArray)) return
    const [x0, y0, x1, y1] = [0, 1, 2, 3].map((i) => num(box.lookup(i), 0)) as [number, number, number, number], wide = Math.abs(x1 - x0), high = Math.abs(y1 - y0), about = w.lookup(N('MK')), mk = (key: string) => (about instanceof PDFDict ? about.lookup(N(key)) : undefined)
    const turn = ((num(mk('R'), 0) % 360) + 360) % 360, [width, height] = turn % 180 ? [high, wide] : [wide, high], matrix = { 0: [1, 0, 0, 1, 0, 0], 90: [0, 1, -1, 0, wide, 0], 180: [-1, 0, 0, -1, wide, high], 270: [0, -1, 1, 0, 0, high] }[turn] ?? [1, 0, 0, 1, 0, 0]
    const da = text(given(w, 'DA')), rgb = /((?:[\d.]+\s+){3})rg/.exec(da)?.[1]?.trim().split(/\s+/).map(Number), gray = Number(/([\d.]+)\s+g\b/.exec(da)?.[1] ?? 0), color = (rgb ?? [gray, gray, gray]) as [number, number, number]
    // (in the fonts that have its letters, pieces.ts; what none has is left out here, a field's look being only text)
    const face = written.said[said] ?? 0, font = written.fonts[face], faces = written.saidFaces?.[said] ?? [face], widthOf = (t: string, size: number) => (font ? lineOf(t, faces, written.fonts).end * size : 0)
    const paint = (key: string, op: 'rg' | 'RG') => { const c = mk(key), v = c instanceof PDFArray ? c.asArray().map((_, i) => num(c.lookup(i), 0)) : []; return v.length === 1 ? `${v[0]} ${v[0]} ${v[0]} ${op}` : v.length === 3 ? `${v.join(' ')} ${op}` : v.length === 4 ? `${v.join(' ')} ${op === 'rg' ? 'k' : 'K'}` : '' }
    const border = w.lookup(N('BS')), edge = border instanceof PDFDict ? num(border.lookup(N('W')), 1) : 1, behind = paint('BG', 'rg'), around = paint('BC', 'RG')
    const corner = w.has(N(OURS)) ? ROUND : 0
    let code = `${behind ? `${behind} ${rounded(0, 0, width, height, corner)} f` : ''} ${around && edge ? `${around} ${n(edge)} w ${rounded(edge / 2, edge / 2, width - edge, height - edge, corner)} S` : ''}`
    const fonts: Record<string, PDFRef> = {}
    if (said && font) {
      const { size, lines } = setIn(said, { size: Number(/([\d.]+)\s+Tf/.exec(da)?.[1] ?? 0), ...how }, width, height, widthOf), across = num(given(w, 'Q'), 0), total = lines.length * size * LEADING
      const runs = lines.flatMap((line, i): Run[] => {
        const down = how.multiline ? PAD + (i + 0.5) * size * LEADING + size * 0.35 : height / 2 - total / 2 + (i + 0.5) * size * LEADING + size * 0.35
        const at = (x: number, face: number, glyphs: Run['glyphs'], end: number, actual?: string): Run => ({ face, glyphs, end, actual, matrix: [size, 0, 0, -size, x, down], color, alpha: 1, space: false })
        if (how.comb && how.maxLen) {
          // (each letter in the middle of a place of its own, in the first of its fonts that has it)
          return [...line].flatMap((c, k) => {
            const f = faces.find((x) => written.fonts[x]?.glyphs.has(c.codePointAt(0)!)), glyph = f === undefined ? undefined : written.fonts[f]!.glyphs.get(c.codePointAt(0)!)
            if (f === undefined || !glyph) return []
            const own = written.fonts[f]!.widths[glyph]!
            return [at(0, f, [{ glyph, text: c, at: ((k + 0.5) * width) / how.maxLen / size - own / 2 }], 0)]
          })
        }
        const { pieces, end } = lineOf(line, faces, written.fonts), x = across === 1 ? (width - end * size) / 2 : across === 2 ? width - PAD - end * size : PAD
        return pieces.flatMap((p) => ('face' in p ? [at(x + p.start * size, p.face, p.glyphs, p.end - p.start, p.actual)] : []))
      })
      for (const i of marked) code += ` 0.984 0.878 0.871 rg ${n(edge)} ${n(height - PAD - (i + 1) * size * LEADING)} ${n(width - 2 * edge)} ${n(size * LEADING)} re f`
      code += ` /Tx BMC q 1 1 ${n(width - 2)} ${n(height - 2)} re W n ${writer.code(runs, height, { font: (r) => { const name = `F${Object.keys(fonts).length}`; fonts[name] = r; return `/${name}` }, shade: () => '/GS' })} Q EMC`
    }
    const look = context.register(context.flateStream(code, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, width, height], Matrix: matrix, Resources: { Font: fonts } as never } as never))
    w.set(N('AP'), context.obj({ N: look }))
    w.delete(N('AS'))
  }
  const fields = form.lookup(N('Fields'))
  if (fields instanceof PDFArray) for (const ref of fields.asArray()) visit(ref, '')
  form.delete(N('NeedAppearances'))
  form.delete(N('XFA')) // (the same form once more, as Adobe has it: it would be another by now)
  writer.end()
}

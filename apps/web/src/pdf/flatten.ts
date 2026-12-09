// What lies over the pages becomes part of them: filled-in fields and marks are drawn as they look, and aren't fields and marks any more
import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRef, PDFStream, PDFString, type PDFObject } from '@cantoo/pdf-lib'
import type { FieldValue } from '../form'

const N = (name: string) => PDFName.of(name), n = (v: number) => String(Math.round(v * 1e5) / 1e5)
// (what does something, or has more to it than is seen: a note's words aren't on the page)
const STAYS = new Set(['Link', 'Text', 'FileAttachment', 'Sound', 'Movie', 'Screen', '3D', 'RichMedia', 'TrapNet', 'PrinterMark'])
export type Flattened = { /** how many were drawn in; and those left as they were */ fields: number; marks: number; signatures: number; notes: number; left: number; /** fields that have something entered, which nothing draws: to be filled in first */ bare: Record<string, FieldValue> }

const text = (o?: PDFObject) => (o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : '')
const numbers = (o: PDFObject | undefined, many: number) => { const all = o instanceof PDFArray && o.size() >= many ? Array.from({ length: many }, (_, i) => o.lookup(i)) : []; return all.length && all.every((v) => v instanceof PDFNumber) ? all.map((v) => (v as PDFNumber).asNumber()) : null }

export async function flatten(file: ArrayBuffer): Promise<Flattened & { bytes: Uint8Array }> {
  const doc = await PDFDocument.load(file, { updateMetadata: false }), { context, catalog } = doc, form = catalog.lookup(N('AcroForm')), told: Flattened = { fields: 0, marks: 0, signatures: 0, notes: 0, left: 0, bare: {} }
  const unsure = form instanceof PDFDict && String(form.lookup(N('NeedAppearances'))) === 'true'
  const above = (d: PDFDict, key: string) => { for (let at: PDFObject | undefined = d, i = 0; at instanceof PDFDict && i < 20; at = at.lookup(N('Parent')), i++) { const v = at.lookup(N(key)); if (v) return v } return undefined }
  const nameOf = (d: PDFDict) => { const all: string[] = []; for (let at: PDFObject | undefined = d, i = 0; at instanceof PDFDict && i < 20; at = at.lookup(N('Parent')), i++) { const t = text(at.lookup(N('T'))); if (t) all.unshift(t) } return all.join('.') }
  /** How it looks now: it may have a look for each state */
  const lookOf = (d: PDFDict): PDFObject | undefined => {
    const looks = d.lookup(N('AP')), normal = looks instanceof PDFDict ? looks.get(N('N')) : undefined, it = normal && context.lookup(normal)
    if (it instanceof PDFStream) return normal
    const state = d.lookup(N('AS'))
    return it instanceof PDFDict && state instanceof PDFName ? it.get(state) : undefined
  }
  for (const { node } of doc.getPages()) {
    const annots = node.lookup(N('Annots'))
    if (!(annots instanceof PDFArray)) continue
    const kept: PDFObject[] = [], drawn: { ref: PDFRef; code: string }[] = []
    for (const given of annots.asArray()) {
      const d = context.lookup(given)
      if (!(d instanceof PDFDict)) continue
      const kind = String(d.lookup(N('Subtype'))).slice(1), flags = d.lookup(N('F')), hidden = flags instanceof PDFNumber && !!(flags.asNumber() & (2 | 32)), field = kind === 'Widget' && String(above(d, 'FT')).slice(1)
      if (STAYS.has(kind)) { if (kind === 'Text') told.notes++; kept.push(given); continue }
      if (kind === 'Popup') { const of = d.lookup(N('Parent')); if (of instanceof PDFDict && STAYS.has(String(of.lookup(N('Subtype'))).slice(1))) kept.push(given); continue }
      if (hidden) continue
      const value = field ? above(d, 'V') : undefined, look = lookOf(d), stream = look && context.lookup(look)
      if ((field === 'Tx' || field === 'Ch') && value && (unsure || !(stream instanceof PDFStream))) {
        const said = value instanceof PDFArray ? value.asArray().map((v) => text(context.lookup(v))) : text(value), name = nameOf(d)
        if (name && said.length) told.bare[name] = said
      }
      if (!(stream instanceof PDFStream)) {
        // (a field nothing's entered in has no look, and needs none; a mark without one is drawn by who shows it: it stays)
        if (!field) { kept.push(given); told.left++ }
        continue
      }
      const rect = numbers(d.lookup(N('Rect')), 4), box = numbers(stream.dict.lookup(N('BBox')), 4), m = numbers(stream.dict.lookup(N('Matrix')), 6) ?? [1, 0, 0, 1, 0, 0]
      if (!rect || !box) { kept.push(given); told.left++; continue }
      if (field === 'Sig') told.signatures += value ? 1 : 0
      else if (field) told.fields++
      else told.marks++
      // Its box, as its own matrix has it, is put where the annotation is
      const xs = [box[0]!, box[2]!].flatMap((x) => [box[1]!, box[3]!].map((y) => m[0]! * x + m[2]! * y + m[4]!)), ys = [box[0]!, box[2]!].flatMap((x) => [box[1]!, box[3]!].map((y) => m[1]! * x + m[3]! * y + m[5]!))
      const [x0, y0, wide, high] = [Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)], [left, low] = [Math.min(rect[0]!, rect[2]!), Math.min(rect[1]!, rect[3]!)]
      if (!wide || !high) continue
      const sx = Math.abs(rect[2]! - rect[0]!) / wide, sy = Math.abs(rect[3]! - rect[1]!) / high
      stream.dict.set(N('Type'), N('XObject'))
      stream.dict.set(N('Subtype'), N('Form')) // (some leave that out)
      const ref = look instanceof PDFRef ? look : context.register(stream)
      drawn.push({ ref, code: `${n(sx)} 0 0 ${n(sy)} ${n(left - x0 * sx)} ${n(low - y0 * sy)} cm` })
    }
    if (kept.length) node.set(N('Annots'), context.obj(kept))
    else node.delete(N('Annots'))
    if (!drawn.length) continue
    // (other pages may have the same resources: these are this one's)
    const own = (d: PDFObject | undefined) => { const made = context.obj({}) as PDFDict; if (d instanceof PDFDict) for (const [k, v] of d.entries()) made.set(k, v); return made }
    const resources = own(node.Resources()), things = own(resources.lookup(N('XObject')))
    let code = '\nQ\n'
    drawn.forEach(({ ref, code: to }, i) => {
      let name = `PdfcatFlat${i}`
      while (things.has(N(name))) name += '_'
      things.set(N(name), ref)
      code += `q ${to} /${name} Do Q\n`
    })
    resources.set(N('XObject'), things)
    node.set(N('Resources'), resources)
    const before = node.get(N('Contents')), streams = before && context.lookup(before), add = (c: string) => context.register(context.flateStream(c))
    node.set(N('Contents'), context.obj([add('q\n'), ...(streams instanceof PDFArray ? streams.asArray() : before ? [before] : []), add(code)]))
  }
  if (form) catalog.delete(N('AcroForm'))
  catalog.delete(N('Perms')) // (what a signature allowed)
  return { ...told, bytes: await doc.save({ addDefaultPage: false, updateFieldAppearances: false }) }
}

// A form's fields as they are in a file: what they have, and those put there, changed and taken away here
import { PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFRef, PDFString, type PDFContext, type PDFObject } from '@cantoo/pdf-lib'
import type { FieldMarkup } from '../markup'

const N = (name: string) => PDFName.of(name)
const said = (o?: PDFObject) => (o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : '')
const upFrom = function* (d: PDFDict) { for (let at: PDFObject | undefined = d, i = 0; at instanceof PDFDict && i < 20; at = at.lookup(N('Parent')), i++) yield at }

/** What a field has, or those it's under */
export const inherited = (d: PDFDict, key: string) => { for (const at of upFrom(d)) { const v = at.lookup(N(key)); if (v) return v } }
export const fullName = (d: PDFDict) => [...upFrom(d)].map((at) => said(at.lookup(N('T')))).filter(Boolean).reverse().join('.')

/** The form, which is made if there's none */
function formOf(context: PDFContext, catalog: PDFDict): PDFDict {
  const there = catalog.lookup(N('AcroForm')), form = there instanceof PDFDict ? there : (context.obj({}) as unknown as PDFDict)
  if (!(there instanceof PDFDict)) catalog.set(N('AcroForm'), context.register(form))
  if (!(form.lookup(N('Fields')) instanceof PDFArray)) form.set(N('Fields'), context.obj([]))
  if (!form.has(N('DA'))) form.set(N('DA'), PDFString.of('/Helv 0 Tf 0 g'))
  // (what other programs write in it with)
  const kept = form.lookup(N('DR')), resources = kept instanceof PDFDict ? kept : (context.obj({}) as unknown as PDFDict), fonts = resources.lookup(N('Font')), list = fonts instanceof PDFDict ? fonts : (context.obj({}) as unknown as PDFDict)
  if (!list.has(N('Helv'))) list.set(N('Helv'), context.register(context.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding' })))
  resources.set(N('Font'), list)
  form.set(N('DR'), resources)
  return form
}
function namesIn(context: PDFContext, form: PDFDict): Set<string> {
  const names = new Set<string>(), seen = new Set<PDFObject>(), visit = (o: PDFObject) => {
    const d = context.lookup(o)
    if (!(d instanceof PDFDict) || seen.has(d)) return
    seen.add(d)
    names.add(fullName(d))
    const kids = d.lookup(N('Kids'))
    if (kids instanceof PDFArray) kids.asArray().forEach(visit)
  }
  ;(form.lookup(N('Fields')) as PDFArray).asArray().forEach(visit)
  return names
}

/** A field as it's to be: a new one, or the one it was (`there`). Gives where it is, and what it's called. How it's drawn comes with what's in it (see fill.ts). */
export function putField(context: PDFContext, catalog: PDFDict, m: FieldMarkup, { rect, page, rotate, there }: { rect: number[]; page: PDFRef; rotate: number; there?: PDFRef }): { ref: PDFRef; name: string } {
  const form = formOf(context, catalog), old = there && context.lookup(there), own = old instanceof PDFDict ? old : null, d = own ?? (context.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Tx', F: 4 }) as unknown as PDFDict), ref = there && own ? there : context.register(d)
  let name = m.name
  if (!own || fullName(d) !== m.name) {
    // (by itself then, with all it had from those it was under)
    const taken = namesIn(context, form), plain = m.name.replace(/\./g, '_')
    name = plain
    for (let i = 2; taken.has(name); i++) name = `${plain} ${i}`
    if (own) {
      for (const key of ['FT', 'Ff', 'V', 'DV', 'DA', 'Q', 'MaxLen']) { const v = inherited(d, key); if (v && !d.has(N(key))) d.set(N(key), v) }
      dropWidgets(context, catalog, new Set([ref]))
      d.delete(N('Parent'))
    }
    d.set(N('T'), PDFHexString.fromText(name))
    ;(form.lookup(N('Fields')) as PDFArray).push(ref)
  }
  const flags = inherited(d, 'Ff'), was = flags instanceof PDFNumber ? flags.asNumber() : 0, color = (hex: string) => [1, 3, 5].map((i) => Math.round((parseInt(hex.slice(i, i + 2), 16) / 255) * 1000) / 1000), font = /\/\S+(?=\s+[\d.]+\s+Tf)/.exec(said(inherited(d, 'DA')))?.[0] ?? '/Helv'
  d.set(N('Rect'), context.obj(rect.map((v) => Math.round(v * 1000) / 1000)))
  d.set(N('P'), page)
  if (m.initial) d.set(N('DV'), PDFHexString.fromText(m.initial))
  else if (inherited(d, 'DV')) d.set(N('DV'), PDFString.of(''))
  d.set(N('DA'), PDFString.of(`${font} ${m.size} Tf ${color(m.color).join(' ')} rg`))
  d.set(N('Ff'), PDFNumber.of(m.multiline ? was | 4096 : was & ~4096))
  d.set(N('Q'), PDFNumber.of({ left: 0, center: 1, right: 2 }[m.align]))
  d.set(N('BS'), context.obj({ W: m.width, S: 'S' }))
  d.set(N('MK'), context.obj({ ...(m.fill && { BG: color(m.fill) }), ...(m.width && { BC: color(m.edge) }), R: (((rotate + 90 * m.way) % 360) + 360) % 360 } as never))
  return { ref, name }
}

/** Takes these fields' places out of the form, and the fields that have none then */
export function dropWidgets(context: PDFContext, catalog: PDFDict, widgets: Set<PDFRef>) {
  const form = catalog.lookup(N('AcroForm'))
  if (!(form instanceof PDFDict)) return
  const seen = new Set<PDFRef>()
  const prune = (holder: PDFDict, key: string): number => {
    const fields = holder.lookup(N(key))
    if (!(fields instanceof PDFArray)) return 0
    const left = fields.asArray().filter((ref) => {
      if (!(ref instanceof PDFRef)) return true
      if (widgets.has(ref)) return false
      if (seen.has(ref)) return true
      seen.add(ref)
      const field = context.lookup(ref)
      if (!(field instanceof PDFDict)) return false
      const had = field.lookup(N('Kids'))
      const stays = !(had instanceof PDFArray && had.size()) || prune(field, 'Kids') > 0
      if (!stays) widgets.add(ref)
      return stays
    })
    holder.set(N(key), context.obj(left))
    return left.length
  }
  prune(form, 'Fields')
  // (the order fields are calculated in)
  const order = form.lookup(N('CO'))
  if (order instanceof PDFArray) form.set(N('CO'), context.obj(order.asArray().filter((r): r is PDFRef => r instanceof PDFRef && !widgets.has(r) && seen.has(r))))
}

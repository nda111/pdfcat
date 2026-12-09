// A form's fields as they are in a file: what they have, and those put there, changed and taken away here
import { PDFArray, PDFBool, PDFDict, PDFHexString, PDFName, PDFNumber, PDFRef, PDFString, type PDFContext, type PDFObject } from '@cantoo/pdf-lib'
import { asBytes, fromBytes, ROUND } from '../form'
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

const KINDS = { text: 'Tx', check: 'Btn', radio: 'Btn', choice: 'Ch', list: 'Ch', sign: 'Sig' } as const
const RADIO = 32768, NO_OFF = 16384, COMBO = 131072, SEVERAL = 2097152
/** A button's value as a name, and back */
const stateName = (text: string) => N([...asBytes(text)].map((c) => (/[A-Za-z0-9_-]/.test(c) ? c : `#${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`)).join(''))
export const stateText = (name: PDFName) => fromBytes(String.fromCharCode(...name.asBytes()))

const v = (a: number) => String(Math.round(a * 1000) / 1000)
/** A box with round corners */
export const rounded = (x: number, y: number, w: number, h: number, r: number) => {
  const round = Math.max(0, Math.min(r, w / 2, h / 2)), k = round * 0.4477, p = (a: number, b: number) => `${v(x + a)} ${v(y + b)}`
  return `${p(round, 0)} m ${p(w - round, 0)} l ${p(w - k, 0)} ${p(w, k)} ${p(w, round)} c ${p(w, h - round)} l ${p(w, h - k)} ${p(w - k, h)} ${p(w - round, h)} c ${p(round, h)} l ${p(k, h)} ${p(0, h - k)} ${p(0, h - round)} c ${p(0, round)} l ${p(0, k)} ${p(k, 0)} ${p(round, 0)} c h`
}
/** (said of those made here, for how they're drawn when they're filled in) */
export const OURS = 'PdfcatLook'

/** How a button looks, off and on, or a place to sign, which is only a box */
function drawBox(context: PDFContext, d: PDFDict, m: FieldMarkup, [x0, y0, x1, y1]: number[], turn: number, color: (hex: string) => number[]) {
  const wide = x1! - x0!, high = y1! - y0!, [w, h] = turn % 180 ? [high, wide] : [wide, high], round = m.type === 'radio', side = Math.min(w, h)
  const matrix = { 0: [1, 0, 0, 1, 0, 0], 90: [0, 1, -1, 0, wide, 0], 180: [-1, 0, 0, -1, wide, high], 270: [0, -1, 1, 0, 0, high] }[turn] ?? [1, 0, 0, 1, 0, 0]
  const circle = (r: number) => { const k = r * 0.5523, [x, y] = [w / 2, h / 2], p = (a: number, b: number) => `${v(x + a)} ${v(y + b)}`; return `${p(r, 0)} m ${p(r, k)} ${p(k, r)} ${p(0, r)} c ${p(-k, r)} ${p(-r, k)} ${p(-r, 0)} c ${p(-r, -k)} ${p(-k, -r)} ${p(0, -r)} c ${p(k, -r)} ${p(r, -k)} ${p(r, 0)} c h` }
  const inside = m.width / 2, outline = round ? circle(side / 2 - inside) : rounded(inside, inside, w - m.width, h - m.width, m.type === 'sign' ? ROUND : Math.min(ROUND, side / 4))
  const box = `${m.fill ? `${color(m.fill).join(' ')} rg ${outline} f ` : ''}${m.width ? `${color(m.edge).join(' ')} RG ${v(m.width)} w ${outline} S ` : ''}`
  const tick = (x: number, y: number) => `${v(w / 2 + (x - 0.5) * side)} ${v(h / 2 + (0.5 - y) * side)}`, ink = color(m.color).join(' ')
  const full = round ? circle(side / 2) : rounded(0, 0, w, h, Math.min(ROUND, side / 4)), mark = `${ink} rg ${full} f ` + (round ? `1 g ${circle(side * 0.19)} f` : `1 G ${v(side * 0.12)} w 1 J 1 j ${tick(0.2, 0.525)} m ${tick(0.4, 0.735)} l ${tick(0.8, 0.265)} l S`)
  const look = (code: string) => context.register(context.flateStream(code, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, w, h], Matrix: matrix } as never))
  if (m.type === 'sign') return d.set(N('AP'), context.obj({ N: look(box) }))
  const states = context.obj({}) as unknown as PDFDict
  states.set(N('Off'), look(box))
  states.set(stateName(m.on || 'Yes'), look(mark))
  d.set(N('AP'), context.obj({ N: states } as never))
  if (!d.has(N('AS'))) d.set(N('AS'), N('Off'))
}

/** The group of buttons that's called that, of which one can be on; made if there's none */
function groupOf(context: PDFContext, form: PDFDict, name: string): { ref: PDFRef; group: PDFDict } {
  const fields = form.lookup(N('Fields')) as PDFArray
  for (const ref of fields.asArray()) {
    const d = context.lookup(ref)
    if (ref instanceof PDFRef && d instanceof PDFDict && said(d.lookup(N('T'))) === name && d.lookup(N('Kids')) instanceof PDFArray && d.lookup(N('FT')) === N('Btn')) return { ref, group: d }
  }
  const group = context.obj({ FT: 'Btn', Ff: RADIO | NO_OFF, Kids: [], V: 'Off' } as never) as unknown as PDFDict, ref = context.register(group)
  group.set(N('T'), PDFHexString.fromText(name))
  fields.push(ref)
  return { ref, group }
}

/** A field as it's to be: a new one, or the one it was (`there`). Gives where it is, and what it's called. How it's drawn comes with what's in it (see fill.ts). */
export function putField(context: PDFContext, catalog: PDFDict, m: FieldMarkup, { rect, page, rotate, there }: { rect: number[]; page: PDFRef; rotate: number; there?: PDFRef }): { ref: PDFRef; name: string } {
  const form = formOf(context, catalog), old = there && context.lookup(there), own = old instanceof PDFDict ? old : null, d = own ?? (context.obj({ Type: 'Annot', Subtype: 'Widget', ...(m.type !== 'radio' && { FT: KINDS[m.type ?? 'text'] }), F: 4 } as never) as unknown as PDFDict), ref = there && own ? there : context.register(d)
  let name = m.name
  if (!own || fullName(d) !== m.name) {
    // (by itself then, with all it had from those it was under)
    const taken = namesIn(context, form), plain = m.name.replace(/\./g, '_'), radio = m.type === 'radio'
    name = plain
    if (!radio) for (let i = 2; taken.has(name); i++) name = `${plain} ${i}`
    if (own) {
      if (!radio) for (const key of ['FT', 'Ff', 'V', 'DV', 'DA', 'Q', 'MaxLen', 'Opt']) { const v = inherited(d, key); if (v && !d.has(N(key))) d.set(N(key), v) }
      dropWidgets(context, catalog, new Set([ref]))
      d.delete(N('Parent'))
    }
    if (radio) {
      const { ref: above, group } = groupOf(context, form, name)
      ;(group.lookup(N('Kids')) as PDFArray).push(ref)
      for (const key of ['T', 'FT', 'Ff', 'V']) d.delete(N(key))
      d.set(N('Parent'), above)
    } else {
      d.set(N('T'), PDFHexString.fromText(name))
      ;(form.lookup(N('Fields')) as PDFArray).push(ref)
    }
  }
  const flags = inherited(d, 'Ff'), was = flags instanceof PDFNumber ? flags.asNumber() : 0, color = (hex: string) => [1, 3, 5].map((i) => Math.round((parseInt(hex.slice(i, i + 2), 16) / 255) * 1000) / 1000), font = /\/\S+(?=\s+[\d.]+\s+Tf)/.exec(said(inherited(d, 'DA')))?.[0] ?? '/Helv'
  d.set(N('Rect'), context.obj(rect.map((v) => Math.round(v * 1000) / 1000)))
  d.set(N('P'), page)
  const turn = (((rotate + 90 * m.way) % 360) + 360) % 360
  d.set(N(OURS), PDFBool.True)
  d.set(N('BS'), context.obj({ W: m.width, S: 'S' }))
  d.set(N('MK'), context.obj({ ...(m.fill && { BG: color(m.fill) }), ...(m.width && { BC: color(m.edge) }), ...(m.type === 'check' && { CA: PDFString.of('4') }), ...(m.type === 'radio' && { CA: PDFString.of('l') }), R: turn } as never))
  if (m.type === 'check' || m.type === 'radio' || m.type === 'sign') {
    drawBox(context, d, m, rect, turn, color)
    return { ref, name }
  }
  if (m.initial) d.set(N('DV'), PDFHexString.fromText(m.initial))
  else if (inherited(d, 'DV')) d.set(N('DV'), PDFString.of(''))
  d.set(N('DA'), PDFString.of(`${font} ${m.size} Tf ${color(m.color).join(' ')} rg`))
  if (m.type) {
    const before = inherited(d, 'Opt'), values = new Map((before instanceof PDFArray ? before.asArray().map((_, i) => before.lookup(i)) : []).flatMap((o) => (o instanceof PDFArray ? [[said(o.lookup(1)), o] as const] : [])))
    // (one shown by another text than its value still is)
    d.set(N('Opt'), context.obj((m.options ?? []).map((o) => values.get(o) ?? PDFHexString.fromText(o)) as never))
    d.delete(N('I'))
    d.set(N('Ff'), PDFNumber.of(m.type === 'choice' ? (was | COMBO) & ~SEVERAL : m.several ? (was | SEVERAL) & ~COMBO : was & ~(SEVERAL | COMBO)))
  } else d.set(N('Ff'), PDFNumber.of(m.multiline ? was | 4096 : was & ~4096))
  d.set(N('Q'), PDFNumber.of({ left: 0, center: 1, right: 2 }[m.align]))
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

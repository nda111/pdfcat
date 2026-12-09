// The form fields on a page, as they can be filled in
import { useEffect, useState } from 'react'
import { fromBytes } from '../form'
import type { FieldMarkup } from '../markup'
import { getPage, type Source } from './source'

type Part = { left: number; top: number; width: number; height: number }
export type Field = {
  id: string; name: string; part: Part; value: string | string[]; /** what it's to have if nothing's entered, or what it's for */ hint: string; readOnly: boolean; required: boolean
  /** pt */
  width: number; height: number
  /** its box: what's behind it, and its edge (pt) */
  behind?: string; edge?: string; edgeWidth: number
  /** it's not in the page's drawing: put there, or changed, here. `way`: upright when the page is turned that far, in quarters */
  made?: boolean; way?: number
} & (
  | { kind: 'text'; multiline: boolean; maxLen: number; comb: boolean; size: number; color: string; align: 'left' | 'center' | 'right' }
  | { kind: 'check' | 'radio'; /** its value when it's ticked */ on: string; color?: string }
  | { /** a place for a signature */ kind: 'sign' }
  | { kind: 'choice' | 'list'; several: boolean; options: { value: string; label: string }[]; size: number; color: string }
)
type Found = {
  subtype: string; id: string; rect: number[]; fieldType?: string; fieldName?: string; fieldValue?: unknown; defaultFieldValue?: unknown; hasAppearance?: boolean; alternativeText?: string; readOnly?: boolean; required?: boolean; hidden?: boolean; multiLine?: boolean; maxLen?: number; comb?: boolean; textAlignment?: number | null
  checkBox?: boolean; radioButton?: boolean; exportValue?: string; buttonValue?: string; options?: { exportValue: string; displayValue: string }[]; combo?: boolean; multiSelect?: boolean; defaultAppearanceData?: { fontSize: number; fontColor?: ArrayLike<number> }; backgroundColor?: ArrayLike<number> | null; borderColor?: ArrayLike<number> | null; borderStyle?: { width: number }
}

const known = new WeakMap<Source, Map<number, Promise<Field[]>>>()
export function fieldsOn(source: Source, index: number): Promise<Field[]> {
  let pages = known.get(source)
  if (!pages) known.set(source, (pages = new Map()))
  if (!pages.has(index)) {
    const reading = read(source, index)
    pages.set(index, reading)
    reading.catch(() => pages.delete(index))
  }
  return pages.get(index)!
}
async function read(source: Source, index: number): Promise<Field[]> {
  const page = await getPage(source, index), viewport = page.getViewport({ scale: 1 })
  return ((await page.getAnnotations()) as Found[]).flatMap((a): Field[] => {
    if (a.subtype !== 'Widget' || !a.fieldName || a.hidden) return []
    const [x0, y0] = viewport.convertToViewportPoint(a.rect[0]!, a.rect[1]!) as [number, number], [x1, y1] = viewport.convertToViewportPoint(a.rect[2]!, a.rect[3]!) as [number, number], width = Math.abs(x1 - x0), height = Math.abs(y1 - y0)
    const said = (v: unknown) => (Array.isArray(v) ? v.map(String) : typeof v === 'string' ? v : ''), c = a.defaultAppearanceData?.fontColor, color = `#${[0, 1, 2].map((i) => (c?.[i] ?? 0).toString(16).padStart(2, '0')).join('')}`, size = a.defaultAppearanceData?.fontSize ?? 0
    const hex = (v?: ArrayLike<number> | null) => (v ? `#${[0, 1, 2].map((i) => (v[i] ?? 0).toString(16).padStart(2, '0')).join('')}` : undefined)
    const base = { behind: hex(a.backgroundColor), edge: hex(a.borderColor), edgeWidth: a.borderStyle?.width ?? 1, id: a.id, name: a.fieldName, part: { left: Math.min(x0, x1) / viewport.width, top: Math.min(y0, y1) / viewport.height, width: width / viewport.width, height: height / viewport.height }, value: said(a.fieldValue), hint: [said(a.defaultFieldValue)].flat().join(', ') || (a.alternativeText && a.alternativeText !== a.fieldName ? a.alternativeText : ''), readOnly: !!a.readOnly, required: !!a.required, width, height }
    // (one with nothing entered is said to have its default, though that isn't on the page)
    if (a.fieldType === 'Tx') return [{ ...base, value: !a.hasAppearance && a.fieldValue === a.defaultFieldValue ? '' : base.value, kind: 'text', multiline: !!a.multiLine, maxLen: a.maxLen ?? 0, comb: !!a.comb, size, color, align: (['left', 'center', 'right'] as const)[a.textAlignment ?? 0] ?? 'left' }]
    if (a.fieldType === 'Btn' && (a.checkBox || a.radioButton)) return [{ ...base, value: fromBytes(String(a.fieldValue ?? 'Off')), kind: a.checkBox ? 'check' : 'radio', on: fromBytes((a.checkBox ? a.exportValue : a.buttonValue) ?? 'Yes') }]
    if (a.fieldType === 'Sig') return a.fieldValue ? [] : [{ ...base, value: '', kind: 'sign' }]
    if (a.fieldType === 'Ch') return [{ ...base, value: a.combo ? ([said(a.fieldValue)].flat()[0] ?? '') : [said(a.fieldValue)].flat(), kind: a.combo ? 'choice' : 'list', several: !!a.multiSelect, options: (a.options ?? []).map((o) => ({ value: o.exportValue, label: o.displayValue })), size, color }]
    return []
  })
}
const NONE: Field[] = []
/** Those of a page while it's in sight; none if it isn't to be `on` */
export function useFields(source: Source, index: number, on: boolean): Field[] {
  const [found, setFound] = useState(NONE)
  useEffect(() => {
    if (!on) return setFound(NONE)
    let gone = false
    fieldsOn(source, index).then((f) => { if (!gone) setFound(f.length ? f : NONE) }, console.error)
    return () => { gone = true }
  }, [source, index, on])
  return found
}

/** One put on a page, or changed, here */
export const asField = (m: FieldMarkup, page: { width: number; height: number }): Field => {
  const base = { id: m.id, name: m.name, part: m.box, value: m.value, hint: m.initial || m.hint || '', readOnly: false, required: false, width: m.box.width * page.width, height: m.box.height * page.height, behind: m.fill, edge: m.edge, edgeWidth: m.width, made: true, way: m.way }
  if (m.type === 'sign') return { ...base, kind: m.type }
  if (m.type === 'check' || m.type === 'radio') return { ...base, kind: m.type, on: m.on || 'Yes', color: m.color }
  if (m.type) return { ...base, kind: m.type, several: !!m.several, options: (m.options ?? []).map((o) => ({ value: o, label: o })), size: m.size, color: m.color }
  return { ...base, kind: 'text', multiline: !!m.multiline, maxLen: 0, comb: false, size: m.size, color: m.color, align: m.align }
}

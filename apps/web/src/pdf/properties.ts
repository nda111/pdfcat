// What's told about a document: by its file, and by its pages as they are now
import { sizeOf } from '../crop'
import type { OpenDocument, Page } from '../documents'
import { currentLang } from '../i18n'
import { formatRanges } from '../ranges'
import { getMetadata, getSource } from './source'

export type Told = { title: string; author: string; subject: string; keywords: string; creator: string; producer: string; created: Date | null; modified: Date | null; version: string; linear: boolean }

/** D:20151211011345Z, or with how far from that: +09'00' */
function dateOf(text: unknown): Date | null {
  const m = typeof text === 'string' ? /^(?:D:)?(\d{4})(\d\d)?(\d\d)?(\d\d)?(\d\d)?(\d\d)?(?:([+-])(\d\d)'?(\d\d)?|Z)?/.exec(text) : null
  if (!m) return null
  const [year, month, day, hour, minute, second] = m.slice(1, 7).map((v, i) => (v === undefined ? (i === 1 || i === 2 ? 1 : 0) : Number(v))) as [number, number, number, number, number, number]
  const off = m[7] ? (m[7] === '+' ? 1 : -1) * (Number(m[8]) * 60 + Number(m[9] ?? 0)) : 0, date = new Date(Date.UTC(year, month - 1, day, hour, minute - off, second))
  return Number.isNaN(date.getTime()) || month > 12 || day > 31 ? null : date
}

/** What the document has, with what was changed since it was opened. Made of several, it has only what's its own. */
export async function toldAbout(doc: OpenDocument): Promise<Told> {
  const source = getSource(doc.baseId)!, { info, metadata } = await getMetadata(source), from = info as Record<string, unknown>
  // (PDF 2.0 goes by the XMP; where that has nothing, or there's none, by the older list)
  const text = (key: string, xmp: string) => { const told = metadata?.get(xmp) as unknown, said = Array.isArray(told) ? told.join('; ') : told; return String(said || from[key] || '').trim() }
  const file: Told = {
    title: text('Title', 'dc:title'), author: text('Author', 'dc:creator'), subject: text('Subject', 'dc:description'), keywords: text('Keywords', 'pdf:keywords'), creator: text('Creator', 'xmp:creatortool'), producer: text('Producer', 'pdf:producer'),
    created: dateOf(from.CreationDate), modified: dateOf(from.ModDate), version: String(from.PDFFormatVersion ?? ''), linear: !!from.IsLinearized,
  }
  const { bare, ...changed } = doc.info ?? {}, none = { creator: '', producer: '', created: null, modified: null }
  return { ...file, ...(doc.mergedFrom && { title: doc.name.replace(/\.pdf$/i, ''), author: '', subject: '', keywords: '', ...none }), ...(bare && none), ...Object.fromEntries(Object.entries(changed).filter(([, v]) => v !== undefined)), linear: file.linear && doc.pages === doc.original && !doc.info }
}

/** The DOI and the arXiv number its file tells of itself, as they're told, one a line (arXiv's own files have both, most publishers' a DOI) */
export async function numbersTold(doc: OpenDocument): Promise<string> {
  if (doc.mergedFrom || doc.info?.bare) return ''
  const { info, metadata } = await getMetadata(getSource(doc.baseId)!), from = info as Record<string, unknown>, more = from.Custom
  const custom = more instanceof Map ? [...more] as [string, unknown][] : Object.entries((more ?? {}) as Record<string, unknown>)
  const told = [...custom.filter(([key]) => /^(?:wps-)?(?:article)?doi$|^arxiv(?:id)?$/i.test(key)).map(([, v]) => v), ...['prism:doi', 'pdfx:doi', 'crossmark:doi', 'dc:identifier'].map((key) => metadata?.get(key) as unknown), from.Subject]
  return told.filter((v): v is string => typeof v === 'string').join('\n')
}

const PAPERS: [string, number, number, 'mm' | 'in'][] = [['A3', 297, 420, 'mm'], ['A4', 210, 297, 'mm'], ['A5', 148, 210, 'mm'], ['B4', 257, 364, 'mm'], ['B5', 182, 257, 'mm'], ['Letter', 8.5, 11, 'in'], ['Legal', 8.5, 14, 'in'], ['Tabloid', 11, 17, 'in']]
export type Sheet = { width: number; height: number; unit: 'mm' | 'in'; name?: string; wide: boolean; pages: string; count: number }
/** The sizes its pages have, turned and cropped as they are; the one most have first */
export function sheetsOf(pages: Page[]): Sheet[] {
  const found = new Map<string, { width: number; height: number; numbers: number[] }>()
  pages.forEach((p, i) => {
    const s = sizeOf(p, getSource(p.sourceId)!), [width, height] = p.rotation % 180 ? [s.height, s.width] : [s.width, s.height], key = [...found.keys()].find((k) => { const f = found.get(k)!; return Math.abs(f.width - width) < 2 && Math.abs(f.height - height) < 2 }) ?? `${width} ${height}`
    const there = found.get(key) ?? { width, height, numbers: [] }
    there.numbers.push(i + 1)
    found.set(key, there)
  })
  return [...found.values()].sort((a, b) => b.numbers.length - a.numbers.length).map(({ width, height, numbers }) => {
    const per = { mm: 72 / 25.4, in: 72 }, paper = PAPERS.find(([, w, h, u]) => Math.abs(Math.min(width, height) - w * per[u]) < 2 && Math.abs(Math.max(width, height) - h * per[u]) < 2), unit = paper?.[3] ?? 'mm', round = (v: number) => (unit === 'in' ? Math.round((v / per.in) * 100) / 100 : Math.round(v / per.mm))
    return { width: round(width), height: round(height), unit, name: paper?.[0], wide: width > height, pages: formatRanges(numbers), count: numbers.length }
  })
}

export const sayBytes = (n: number) => (n < 1000 ? `${n} B` : n < 999_500 ? `${(n / 1000).toPrecision(3).replace(/\.0+$/, '')} KB` : `${(n / 1e6).toFixed(2)} MB`)
export const sayDate = (d: Date | null) => d?.toLocaleString(currentLang(), { dateStyle: 'long', timeStyle: 'short' }) ?? ''

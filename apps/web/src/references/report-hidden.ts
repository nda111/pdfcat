// What was found hidden in a document, as a report: written like that of its references
import type { OpenDocument } from '../documents'
import { tIn, type Lang, type TextKey } from '../i18n'
import { rank, type Hidden } from '../pdf/hidden'
import type { Verdict } from './check'
import { writeData, type ReportData, type ReportFormat, type Row } from './report'

// (what's said of references, said of these)
const VERDICT = ['retracted', 'differs', 'unsure'] as const satisfies Verdict[]
const INSTEAD: Partial<Record<TextKey, TextKey>> = {
  ref_retracted: 'hiddenAsks', ref_differs: 'hiddenOnly', ref_unsure: 'hiddenSeen', refReport: 'hiddenReport', refAll: 'hiddenAll', reference: 'hiddenText', refAsked: 'hiddenHow', refKind: 'hiddenWhere', refVerdict: 'hiddenGrade',
}

export function writeHiddenReport(doc: OpenDocument, { found, bare }: { found: Hidden[]; bare: number }, as: ReportFormat, lang: Lang): Promise<Blob> {
  if (as === 'bib') throw new Error('not a report of references')
  const t: ReportData['t'] = (key, vars) => tIn(lang, INSTEAD[key] ?? key, vars)
  const all = found.map((h, i): Row => ({
    n: String(i + 1), verdict: VERDICT[rank(h)]!, byHand: false, text: h.text, title: '', authors: '', year: '', doi: '', differences: [], remarks: [], note: '',
    kind: h.where === 'info' ? `${t('properties')}${h.field ? ` (${t(`prop_${h.field}`)})` : ''}` : `${t('hiddenPage', { n: String(h.number) })}${h.where === 'note' ? ` (${t('markup_note')})` : ''}`,
    sources: h.why.map((w) => t(`hidden_${w}`)).join(', ') || t(h.where === 'page' ? 'hiddenInSight' : 'hiddenElsewhere'),
  }))
  return writeData({
    short: true, lang, t, title: t('hiddenReport'), name: doc.name, version: __VERSION__, all, sources: t('hiddenBy'), when: new Date().toLocaleString(lang === 'ko' ? 'ko-KR' : 'en-US', { dateStyle: 'long', timeStyle: 'short' }),
    counts: VERDICT.map((verdict) => ({ verdict, n: all.filter((x) => x.verdict === verdict).length })), attention: all.filter((x) => x.verdict !== 'unsure'), limits: [t('hiddenLimits'), ...(bare ? [t('hiddenBare', { n: String(bare) })] : [])],
  }, as)
}

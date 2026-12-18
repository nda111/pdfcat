// What a report says, in the language it's to be in; how it looks is each format's own (report-*.ts)
import { LANGS, tIn, type Lang, type TextKey } from '../i18n'
import { bibOf, namesIn, workOf, type Work } from './bibtex'
import { authorsOf, outIn } from './compare'
import { VERDICTS, type Checked, type Verdict } from './check'
import { SOURCES, sourceNames } from './lookup'
import { verdictOf, type Item, type Review } from './store'

export type Row = {
  n: string; verdict: Verdict; /** a person's, not the app's */ byHand: boolean; kind: string
  /** as it's written */
  text: string; title: string; authors: string; year: string; doi: string
  found?: { title: string; authors: string; year: string; venue: string; doi: string; url: string }
  differences: { label: string; cited: string; found: string }[]
  /** what else there is to say, in sentences */
  remarks: string[]
  sources: string; note: string
}
/** (`short`: there's nothing to tell of each but what it is, where, and why) */
export type ReportData = { short?: boolean; lang: Lang; title: string; name: string; when: string; sources: string; version: string; counts: { verdict: Verdict; n: number }[]; attention: Row[]; all: Row[]; limits: string[]; t: (key: TextKey, vars?: Record<string, string>) => string }

/** What's remarkable about one, besides its verdict */
export function remarksOn(r: Checked, t: ReportData['t']): string[] {
  const out: string[] = []
  if (r.wrongId) out.push(r.wrongId.title ? t('refWrongId', { id: r.wrongId.id, title: r.wrongId.title }) : t('refNoId', { id: r.wrongId.id }))
  if (r.verdict === 'retracted') out.push(t(r.found?.updates.some((u) => /concern/.test(u.type)) && !r.found.updates.some((u) => /retract|withdraw|remov/.test(u.type)) ? 'refConcern' : 'refRetracted'))
  if (r.edition) out.push(t('refEdition', { year: String(r.edition) }))
  if (r.published) out.push(t('refPublished', { venue: r.published }))
  if (r.corrected && r.verdict !== 'retracted') out.push(t('refCorrected'))
  if (r.why) out.push(t(r.why === 'failed' ? 'refWhyFailed' : r.why === 'web' ? 'refWhyWeb' : r.why === 'language' ? 'refWhyLanguage' : r.why === 'untitled' ? 'refWhyUntitled' : 'refWhyKind', { names: r.asked.filter((a) => a.answer === 'failed').map((a) => SOURCES[a.source].name).join(', ') }))
  return out
}
/** In the list of all: what's told of each besides, in short */
export const aside = (r: Row, t: ReportData['t']) => [...r.differences.map((d) => `${d.label}: ${d.cited} → ${d.found}`), ...r.remarks, ...(r.note ? [`${t('refNote')}: ${r.note}`] : []), r.sources]
export const placeIn = (f: NonNullable<Row['found']>) => [f.authors, outIn(f)].filter(Boolean)
export const COLORS: Record<Verdict, string> = { retracted: '#b42318', differs: '#b45f06', missing: '#6941c6', unsure: '#5f6368', confirmed: '#1e7b45' }

export function reportOf(review: Review, lang: Lang): ReportData {
  const t: ReportData['t'] = (key, vars) => tIn(lang, key, vars), done = review.items.filter((i): i is Item & { result: Checked } => !!i.result && i.on)
  const all = done.map((i, at): Row => {
    const { ref, result: r } = i, verdict = verdictOf(i)!
    return {
      n: ref.label || String(at + 1), verdict, byHand: !!i.own, kind: t(`refKind_${r.kind}`), text: ref.text.replace(/^\s*(\[[^\]]*\]|\(?\d{1,3}[.)])\s*/, ''), title: ref.title, authors: ref.authors, year: ref.year, doi: ref.doi || (ref.arxiv && `arXiv:${ref.arxiv}`),
      found: r.found && { title: r.found.title, authors: authorsOf(r.found), year: String(r.found.year ?? ''), venue: r.found.venue, doi: r.found.doi, url: r.found.url },
      differences: r.differences.map((d) => ({ label: t(`refField_${d.field}`), cited: d.cited, found: d.found || '–' })), remarks: remarksOn(r, t), sources: r.asked.map((a) => `${SOURCES[a.source].name} (${t(`refAnswer_${a.answer}`)})`).join(', ') || '–', note: i.note ?? '',
    }
  })
  return {
    lang, t, title: t('refReport'), name: review.name, version: __VERSION__, all, sources: sourceNames(), when: new Date(review.when ?? Date.now()).toLocaleString(lang === 'ko' ? 'ko-KR' : 'en-US', { dateStyle: 'long', timeStyle: 'short' }),
    counts: VERDICTS.map((verdict) => ({ verdict, n: all.filter((r) => r.verdict === verdict).length })), attention: VERDICTS.filter((v) => v !== 'confirmed').flatMap((v) => all.filter((r) => r.verdict === v)), limits: [t('refLimitMissing'), t('refLimitCited'), t('refLimitDate')],
  }
}

export const FORMATS = {
  docx: { ending: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', name: 'Word' },
  xlsx: { ending: 'xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', name: 'Excel' },
  pdf: { ending: 'pdf', mime: 'application/pdf', name: 'PDF' },
  html: { ending: 'html', mime: 'text/html', name: 'HTML' },
  markdown: { ending: 'md', mime: 'text/markdown', name: 'Markdown' },
  bib: { ending: 'bib', mime: 'application/x-bibtex', name: 'BibTeX' },
}
export type ReportFormat = keyof typeof FORMATS
export async function writeReport(review: Review, as: ReportFormat, lang: Lang): Promise<Blob> {
  if (as === 'bib') return bibFile(review, review.items.filter((i) => i.result))
  return writeData(reportOf(review, lang), as)
}
/** The references as BibTeX (`items`: those; all of them, but for those that say nothing it can be made of): each as it was found where it's
 * looked up, if it was found to be it, else as it's written */
export function bibFile(review: Review, items = review.items) {
  return new Blob([bibOf(worksOf(items))], { type: 'application/x-bibtex;charset=utf-8' })
}
/** Each as it was found where it's looked up, if it was found to be it, else as it's written (those that say nothing, left out) */
export function worksOf(items: Item[]) {
  return items.flatMap((i): Work[] => {
    const found = i.result?.found, verdict = i.own ?? i.result?.verdict
    const { ref } = i
    // (Semantic Scholar has a paper's venue with its preprint's year: near the one cited, that's left as it is)
    const near = found?.source === 'semantic' && !!found.year && !!ref.year && Math.abs(found.year - Number(ref.year)) < 3
    if (found && verdict !== 'missing') return [{ ...workOf(found, ref.arxiv), ...(near && { year: ref.year }) }]
    return ref.title ? [{ kind: ref.kind, title: ref.title, authors: namesIn(ref.authors), year: ref.year, venue: ref.venue, doi: ref.doi, arxiv: ref.arxiv }] : []
  })
}
export async function writeData(data: ReportData, as: Exclude<ReportFormat, 'bib'>): Promise<Blob> {
  if (as === 'docx') return (await import('./report-docx')).toDocx(data)
  if (as === 'xlsx') return (await import('./report-xlsx')).toXlsx(data)
  if (as === 'pdf') return (await import('./report-pdf')).toPdf(data)
  const { toHtml, toMarkdown } = await import('./report-text')
  return new Blob([as === 'html' ? toHtml(data) : toMarkdown(data)], { type: `${FORMATS[as].mime};charset=utf-8` })
}
export const langName = (lang: Lang) => LANGS.find((l) => l.value === lang)!.label

// One reference looked up, and what came of it
import { differences, fits, isGood, isIt, letters, score, script, takenBack, type Difference, type Fit, type Found, type SourceId } from './compare'
import type { Kind, Reference } from './list'
import { bySearch, byDoi, Unanswered } from './lookup'

/** In the order they're to be looked at */
export const VERDICTS = ['retracted', 'differs', 'missing', 'unsure', 'confirmed'] as const
/**
 * confirmed: it's there, as it's cited; differs: it's there, something isn't as cited; retracted: it's there, and was taken back or is
 * doubted; missing: none of those asked has it (which doesn't mean there's none); unsure: they didn't answer, or seldom have its kind
 */
export type Verdict = (typeof VERDICTS)[number]
export type Checked = {
  verdict: Verdict
  found?: Found
  differences: Difference[]
  /** its DOI (or arXiv number) is another work's, or nobody's there */
  wrongId?: { id: string; title?: string; url?: string }
  /** why it can't be told */
  why?: 'failed' | 'kind' | /** its title couldn't be read */ 'untitled' | /** its DOI's work is called something in another language only */ 'language'
  /** there's a correction to it */
  corrected?: boolean
  /** a book whose edition it's cited in isn't there: the one that is */
  edition?: number
  /** who had an answer, and who didn't give one */
  asked: { source: SourceId; answer: 'found' | 'none' | 'failed' }[]
  kind: Kind
}

// Those looked up since the page was opened, one by one or in a list
const known = new Map<string, Checked>(), keyOf = (text: string) => letters(text.replace(/^\s*(\[[^\]]*\]|\(?\d{1,3}[.)])\s*/, '')).slice(0, 120)
export const recall = (text: string) => known.get(keyOf(text))
export const remember = (text: string, result: Checked) => { if (result.why !== 'failed') known.set(keyOf(text), result) }

const SELDOM: Kind[] = ['web', 'software', 'thesis', 'report'] // (what's in none of them as a rule)
const FROM_DATACITE = /^10\.(?:48550|5281|6084|17605|5061|7910)\//

export async function check(ref: Reference, signal: AbortSignal): Promise<Checked> {
  const asked = new Map<SourceId, 'found' | 'none' | 'failed'>(), could: { found: Found; fit: Fit }[] = []
  let wrongId: Checked['wrongId'], other: Found | undefined
  const rank = { none: 0, failed: 1, found: 2 }
  const note = (source: SourceId, answer: 'found' | 'none' | 'failed') => { if (rank[answer] >= rank[asked.get(source) ?? 'none']) asked.set(source, answer) }
  /** Those that are it, of what one of them gives; whether one fits in all */
  const take = (source: SourceId, some: Found[]) => {
    const mine = some.map((found) => ({ found, fit: fits(ref, found) })).filter(({ fit }) => isIt(fit, ref))
    could.push(...mine)
    note(source, mine.length ? 'found' : 'none')
    return mine
  }
  const from = async <T>(source: SourceId, work: () => Promise<T>): Promise<T | undefined> => {
    try {
      return await work()
    } catch (e) {
      signal.throwIfAborted()
      if (!(e instanceof Unanswered)) console.error(e) // (an answer that isn't as it should be)
      note(source, 'failed')
      return undefined
    }
  }
  const good = () => could.some((c) => isGood(c.fit))

  // By its number, if it has one: what that's of has to be it
  const id = ref.doi || (ref.arxiv && `10.48550/arXiv.${ref.arxiv}`)
  if (id) {
    const order = FROM_DATACITE.test(id) ? (['datacite'] as const) : (['crossref', 'datacite'] as const)
    let there: Found | null | undefined, sure = true
    for (const source of order) {
      there = await from(source, () => byDoi[source](id, signal))
      if (there === undefined) sure = false
      if (there) {
        // (the same people's, of the same year: it was called something else when it was cited)
        const fit = fits(ref, there)
        if (!isIt(fit, ref) && fit.first && fit.authors && fit.year) {
          could.push({ found: there, fit: { ...fit, title: 'near' } })
          note(source, 'found')
        } else if (ref.title && there.title && script(ref.title) !== script(there.title) && fit.year !== false) {
          note(source, 'found')
          other = there
        } else if (!take(source, [there]).length) wrongId = { id: ref.doi || `arXiv:${ref.arxiv}`, title: there.title, url: there.url }
        break
      }
    }
    if (!there && sure) wrongId = { id: ref.doi || `arXiv:${ref.arxiv}` }
  }
  // By its title (never by the whole entry: more than that isn't sent)
  const { title } = ref, name = (ref.authors.split(/,|;|&|\band\b|\bet al/)[0] ?? '').trim()
  if (letters(title).length > 3) for (const source of ['crossref', 'datacite', 'semantic'] as const) {
    if (source === 'semantic' && (ref.kind === 'web' || ref.kind === 'software')) break // (it has none, and takes its time)
    if (good() || could.some((c) => c.fit.title === 'near' && id && c.fit.by < 0.72)) break
    // (who has most of what comes out, then who has arXiv, then who has proceedings without DOIs)
    const some = await from(source, () => bySearch[source]({ title, name, broken: ref.broken }, signal))
    if (some) take(source, some)
  }

  const best = could.sort((a, b) => score(b.fit) - score(a.fit))[0], list = () => [...asked].map(([source, answer]) => ({ source, answer }))
  if (!best && other) return { verdict: takenBack(other) ? 'retracted' : 'unsure', why: 'language', found: other, differences: [], asked: list(), kind: ref.kind }
  if (!best) {
    const failed = list().some((a) => a.answer === 'failed'), seldom = SELDOM.includes(ref.kind)
    return { verdict: failed || seldom || !title ? 'unsure' : 'missing', ...(failed ? { why: 'failed' } : seldom ? { why: 'kind' } : title ? {} : { why: 'untitled' }), wrongId, differences: idWrong(ref, wrongId), asked: list(), kind: ref.kind }
  }
  let { found } = best
  // (what's become of it is known at Crossref; another version of it that's there may have been taken back)
  if (found.source !== 'crossref' && found.doi && !FROM_DATACITE.test(found.doi)) {
    const same = await from('crossref', () => byDoi.crossref(found.doi, signal))
    if (same && isIt(fits(ref, same), ref)) found = { ...found, updates: same.updates, title: takenBack(same) ? same.title : found.title }
  }
  const gone = takenBack(found) ?? could.filter((c) => isGood(c.fit)).map((c) => takenBack(c.found)).find(Boolean)
  // (years and names may be another version's of the same work)
  const fit: Fit = { ...best.fit, year: could.some((c) => c.fit.title === 'same' && c.fit.first !== false && c.fit.year) ? true : best.fit.year, authors: could.some((c) => c.fit.title === 'same' && c.fit.authors) ? true : best.fit.authors }
  const different = [...differences(ref, found, fit), ...idWrong(ref, wrongId, found)]
  return {
    verdict: gone ? 'retracted' : different.length ? 'differs' : 'confirmed', found, differences: different, wrongId, corrected: found.updates.some((u) => /correct|errat|corrig/i.test(u.type)), asked: list(), kind: ref.kind === 'other' ? found.kind : ref.kind,
    ...(fit.year === null && found.year && ref.year && Number(ref.year) > found.year + 1 ? { edition: found.year } : {}),
  }
}

const idWrong = (ref: Reference, wrong: Checked['wrongId'], found?: Found): Difference[] => (wrong ? [{ field: 'doi', cited: ref.doi || wrong.id, found: found?.doi ?? '' }] : [])

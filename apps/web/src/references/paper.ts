// What paper a PDF is, as BibTeX: what's written in it (its DOI or arXiv number, its title and who wrote it), and, when that's asked for,
// what's kept of it where such things are (see lookup.ts): only the DOI, the arXiv number, or the title and the first author's name leave
// the browser, as when references are checked.
import type { OpenDocument } from '../documents'
import { numbersTold, toldAbout } from '../pdf/properties'
import { textOfPage } from '../pdf/save'
import { namesIn, workOf, type Work } from './bibtex'
import { fits, isIt, score, type Found } from './compare'
import { arxivIn, doiIn } from './list'
import { byArxiv, byDoi, bySearch } from './lookup'
import { biggestOn, toldTitle } from './title'

/** What it says of itself */
export type Seen = Work & { /** what it's called is a guess: the biggest letters on its first page */ guessed: boolean }

/** (whoever's computer it was made on, not who wrote it) */
const NOBODY = /^(?:user|admin(?:istrator)?|author|owner|unknown|anonymous|\S*\\\S*)$/i
/** arXiv's stamp, up the margin of a first page: the paper's own number, not one it cites */
const STAMP = /arxiv:\s*(\d{4}\.\d{4,5}|[a-z-]+(?:\.[a-z]{2})?\/\d{7})(?:v\d+)?\s*\[[\w.-]+\]/i
const OWN = /10\.48550\/arxiv\.(\S+?)(?:v\d+)?$/i

export async function seenIn(doc: OpenDocument): Promise<Seen> {
  const [told, numbers, ...pieces] = await Promise.all([toldAbout(doc).catch(() => null), numbersTold(doc).catch(() => ''), ...doc.pages.slice(0, 2).map((p) => textOfPage(p).catch(() => []))])
  const [page = '', next = ''] = pieces.map((some) => some.map((p) => p.text + (p.endsLine ? '\n' : ' ')).join(''))
  // (its numbers: as its file tells them; else as they're written on its first page, or the one after a cover with hardly a word on it)
  const text = page.trim().length < 200 ? `${page}\n${next}` : page
  const doi = doiIn(numbers) || doiIn(text), arxiv = arxivIn(numbers) || (OWN.exec(doi)?.[1] ?? '') || (STAMP.exec(text)?.[1] ?? '') || arxivIn(text)
  // (its title: as it's told of itself, if that's one; else what's written biggest on its first page)
  const own = toldTitle(told?.title ?? '', page), title = own || biggestOn(pieces[0] ?? [])
  return { kind: arxiv ? 'arxiv' : 'other', title, authors: namesIn(told?.author ?? '').filter((name) => !NOBODY.test(name)), year: '', venue: '', doi, arxiv, guessed: !own && !!title }
}

/** As it's kept where such things are, if it's found to be it; null: it isn't anywhere (or nothing's known to look for) */
export async function foundFor(seen: Seen, signal: AbortSignal): Promise<Work | null> {
  const as = (found: Found | null) => (found ? workOf(found, seen.arxiv || '') : null)
  if (seen.doi) {
    const found = (await byDoi.crossref(seen.doi, signal).catch(() => null)) ?? (await byDoi.datacite(seen.doi, signal).catch(() => null))
    if (found) return as(found)
  }
  if (seen.arxiv) {
    const found = await byArxiv(seen.arxiv, signal).catch(() => null)
    if (found) return { ...as(found)!, arxiv: seen.arxiv }
  }
  if (!seen.title) return null
  // (by its title, and who wrote it first if that's known: the one that's most like it, if it's like enough)
  const name = seen.authors[0]?.split(',')[0]?.split(/\s+/).at(-1) ?? '', cited = { title: seen.title, authors: seen.authors.join(', '), year: '', venue: '', doi: '', arxiv: '', text: seen.title, kind: seen.kind }
  const all = [...(await bySearch.crossref({ title: seen.title, name, broken: [] }, signal).catch(() => [])), ...(await bySearch.semantic({ title: seen.title, name, broken: [] }, signal).catch(() => []))]
  const best = all.map((f) => ({ f, fit: fits(cited, f) })).filter(({ fit }) => fit.title === 'same' || (fit.title === 'near' && isIt(fit, cited))).sort((a, b) => score(b.fit) - score(a.fit))[0]
  return as(best?.f ?? null)
}

// What paper a PDF is, as BibTeX: what's written in it (its DOI or arXiv number, its title and who wrote it), and, when that's asked for,
// what's kept of it where such things are (see lookup.ts): only the DOI, the arXiv number, or the title and the first author's name leave
// the browser, as when references are checked.
import type { OpenDocument } from '../documents'
import { toldAbout } from '../pdf/properties'
import { textOfPage } from '../pdf/save'
import { namesIn, workOf, type Work } from './bibtex'
import { fits, isIt, score, type Found } from './compare'
import { arxivIn, doiIn } from './list'
import { byArxiv, byDoi, bySearch } from './lookup'

/** What it says of itself */
export type Seen = Work & { /** what it's called is a guess: the biggest letters on its first page */ guessed: boolean }

/** (a title a program left there, not the paper's) */
const MADE = /^(?:microsoft\s+word\s*-|untitled|document\d*|\S+\.(?:docx?|tex|pdf|dvi))|^\s*$/i

export async function seenIn(doc: OpenDocument): Promise<Seen> {
  const told = await toldAbout(doc).catch(() => null), first = doc.pages.slice(0, 2), pieces = await Promise.all(first.map((p) => textOfPage(p).catch(() => [])))
  const text = pieces.flat().map((p) => p.text + (p.endsLine ? '\n' : ' ')).join('')
  const doi = doiIn(text), arxiv = arxivIn(text)
  // (its title: as it's told of itself, if that's one; else the biggest letters near the top of its first page)
  let title = told && !MADE.test(told.title) && told.title.length > 8 ? told.title.trim() : '', guessed = false
  if (!title && pieces[0]?.length) {
    const top = pieces[0].filter((p) => p.text.trim() && p.text.trim().length > 1), most = Math.max(...top.map((p) => p.size))
    title = top.filter((p) => p.size >= most * 0.92).map((p) => p.text).join(' ').replace(/\s+/g, ' ').trim().slice(0, 300)
    guessed = !!title
  }
  return { kind: arxiv ? 'arxiv' : 'other', title, authors: told?.author ? namesIn(told.author) : [], year: '', venue: '', doi, arxiv, guessed }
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

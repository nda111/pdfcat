// Asking for a work where such things are kept, right from the browser: only what's in the address asked for leaves it (a DOI, or a
// title and a name), without who asks or from where.
import type { Found, SourceId } from './compare'
import type { Kind } from './list'
import { familyOf } from './names'
import { bookOf } from './series'
import { venueAlone } from './venues'
import { hub } from '@corecat/client'
import { state } from '../hub'

export const SOURCES: Record<SourceId, { name: string; site: string; /** ms from one question to the next */ every: number; tries: number }> = {
  crossref: { name: 'Crossref', site: 'https://api.crossref.org', every: 1050, tries: 3 }, // (one at a time, one a second: as it says itself)
  datacite: { name: 'DataCite', site: 'https://api.datacite.org', every: 350, tries: 3 },
  semantic: { name: 'Semantic Scholar', site: 'https://api.semanticscholar.org', every: 1100, tries: 4 }, // (everyone without a key shares one limit: it says no often)
  // (asked through one's own server, connected only: it answers only its own site's pages; the server keeps to its limit)
  openreview: { name: 'OpenReview', site: '/api/pdfcat', every: 0, tries: 2 },
}
/** Whether OpenReview can be asked here: through one's server, signed in */
export const openReviewHere = () => !!state().hub.server && !!state().hub.user
/** The names of those asked here (OpenReview: connected only) */
export const sourceNames = () => Object.entries(SOURCES).filter(([id]) => id !== 'openreview' || openReviewHere()).map(([, s]) => s.name).join(', ')
/** It didn't answer: nothing is known of what was asked */
export class Unanswered extends Error {}

const wait = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  signal.throwIfAborted()
  const timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve() }, ms), stop = () => { clearTimeout(timer); reject(signal.reason) }
  signal.addEventListener('abort', stop, { once: true })
})

// Each is asked one thing after another, no faster than it allows
const turns: Record<SourceId, Promise<unknown>> = { crossref: Promise.resolve(), datacite: Promise.resolve(), semantic: Promise.resolve(), openreview: Promise.resolve() }
const last: Record<SourceId, number> = { crossref: 0, datacite: 0, semantic: 0, openreview: 0 }
/** (for tests: how many times as fast) */
let speed = 1
export const hurry = (times: number) => { speed = times }

const answers = new Map<string, unknown>() // (for as long as the page is open; null: there's none)

/** What's at an address; null: it has none */
async function ask<T>(source: SourceId, path: string, signal: AbortSignal): Promise<T | null> {
  const { site, every, tries } = SOURCES[source], url = site + path
  if (answers.has(url)) return answers.get(url) as T | null
  const mine = turns[source].catch(() => {}).then(async () => {
    if (answers.has(url)) return answers.get(url) as T | null
    for (let n = 1; ; n++) {
      await wait(Math.max(0, last[source] + every / speed - performance.now()), signal)
      last[source] = performance.now()
      let again = 1500 * Math.min(4, n)
      try {
        const answer = source === 'openreview' ? await throughServer(url, signal) : await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]), credentials: 'omit', referrerPolicy: 'no-referrer' })
        if (answer.ok || answer.status === 404) {
          const said = answer.ok ? ((await answer.json()) as T) : null
          answers.set(url, said)
          return said
        }
        if (answer.status !== 429 && answer.status < 500) throw new Unanswered(`${answer.status}`)
        again = Math.min(15, Number(answer.headers.get('retry-after')) || 0) * 1000 || again
      } catch (e) {
        signal.throwIfAborted()
        if (e instanceof Unanswered) throw e // (Semantic Scholar's "too many" can't be read here, only that it failed)
      }
      if (n >= tries || !navigator.onLine) throw new Unanswered(source)
      await wait(again / speed, signal)
    }
  })
  turns[source] = mine
  return mine
}

/** One's own server asked (through the hub), answered as fetch would be: its status, its body. Told to wait for its turn, it does */
async function throughServer(path: string, signal: AbortSignal): Promise<Response> {
  for (let n = 1; ; n++) {
    signal.throwIfAborted()
    let r
    try { r = await hub.api('GET', path) } catch { throw new Unanswered('openreview') } // (not connected, or the hub didn't answer)
    const seconds = r.status === 429 && (r.body as { detail?: { wait?: number } } | null)?.detail?.wait
    if (seconds && n < 6) { await wait((Math.min(61, seconds) * 1000) / speed, signal); continue }
    return r.status < 300 ? new Response(JSON.stringify(r.body), { status: 200 }) : new Response(null, { status: r.status === 502 ? 503 : r.status })
  }
}

// ---- OpenReview (its notes, as the server passes them on)
type Note = { id: string; title: string; authors: string[]; year: number | null; venue: string; venueid: string; doi: string }
function fromOpenReview(n: Note): Found {
  const where = `${n.venue} ${n.venueid}`, doi = n.doi ?? ''
  const kind: Kind = /corr|arxiv/i.test(where) ? 'arxiv' : /submitted to|withdrawn|rejected/i.test(n.venue) ? 'preprint' : /journal|transactions|tmlr|jmlr/i.test(where) ? 'journal' : /conf|workshop|iclr|neurips|nips|icml|cvpr|iccv|eccv|aaai|ijcai|acl|emnlp|naacl|colt|aistats|uai|corl|midl|kdd/i.test(where) ? 'conference' : 'other'
  return {
    source: 'openreview', title: n.title, year: n.year, venue: venueAlone(n.venue), kind, doi, url: `https://openreview.net/forum?id=${encodeURIComponent(n.id)}`, updates: [],
    authors: n.authors.map((name) => ({ name, family: familyOf(name) })),
  }
}

// ---- Crossref
type Work = { DOI: string; title?: string[]; subtitle?: string[]; author?: { family?: string; given?: string; name?: string }[]; issued?: { 'date-parts'?: (number | null)[][] }; 'published-print'?: Work['issued']; 'published-online'?: Work['issued']; 'container-title'?: string[]; type?: string; 'updated-by'?: { type: string; DOI: string }[] }
const SELECT = 'DOI,title,subtitle,author,issued,published-print,published-online,container-title,type,updated-by'
const TYPES: Record<string, Kind> = { 'journal-article': 'journal', 'proceedings-article': 'conference', proceedings: 'conference', 'posted-content': 'preprint', dissertation: 'thesis', report: 'report', 'report-component': 'report', dataset: 'data' }
const kindOf = (type = ''): Kind => TYPES[type] ?? (/book|monograph|reference|edited/.test(type) ? 'book' : 'other')
const yearOf = (d: Work['issued']) => d?.['date-parts']?.[0]?.[0] ?? null
function fromCrossref(w: Work): Found {
  const venue = bookOf(w['container-title'], w.type)
  return {
    source: 'crossref', title: w.title?.[0] ?? '', subtitle: w.subtitle?.[0], authors: (w.author ?? []).map((a) => ({ family: a.family ?? a.name ?? '', name: [a.given, a.family ?? a.name].filter(Boolean).join(' ') })), year: yearOf(w.issued),
    years: [yearOf(w['published-print']), yearOf(w['published-online'])].filter((y): y is number => !!y), venue, kind: w.type === 'book-chapter' && /proceedings|conference|workshop|lecture notes/i.test(w['container-title']?.join(' ') ?? '') ? 'conference' : kindOf(w.type),
    doi: w.DOI, url: `https://doi.org/${w.DOI}`, updates: (w['updated-by'] ?? []).map((u) => ({ type: u.type, doi: u.DOI })),
  }
}

// ---- DataCite
type Data = { attributes: { doi: string; titles?: { title: string; titleType?: string | null }[]; creators?: { name?: string; familyName?: string; givenName?: string }[]; publicationYear?: number; publisher?: string | { name: string }; types?: { resourceTypeGeneral?: string }; container?: { title?: string } } }
const GENERAL: Record<string, Kind> = { Preprint: 'preprint', JournalArticle: 'journal', ConferencePaper: 'conference', ConferenceProceeding: 'conference', Book: 'book', BookChapter: 'book', Dissertation: 'thesis', Report: 'report', Dataset: 'data', Software: 'software' }
function fromDataCite({ attributes: a }: Data): Found {
  const publisher = typeof a.publisher === 'string' ? a.publisher : (a.publisher?.name ?? ''), arxiv = /^10\.48550\/arxiv/i.test(a.doi)
  return {
    source: 'datacite', title: (a.titles?.find((t) => !t.titleType) ?? a.titles?.[0])?.title ?? '', year: a.publicationYear ?? null, venue: a.container?.title || publisher, kind: arxiv ? 'arxiv' : (GENERAL[a.types?.resourceTypeGeneral ?? ''] ?? 'other'), doi: a.doi,
    authors: (a.creators ?? []).map(({ name = '', ...c }) => { const [family = '', given = ''] = name.split(/,\s*/); return { family: c.familyName ?? (given ? family : familyOf(name)), name: c.givenName ? `${c.givenName} ${c.familyName}` : given ? `${given} ${family}` : name } }),
    url: arxiv ? `https://arxiv.org/abs/${a.doi.replace(/^10\.48550\/arxiv\./i, '')}` : `https://doi.org/${a.doi}`, updates: [],
  }
}

// ---- Semantic Scholar
type Paper = { paperId: string; title: string; year?: number; venue?: string; externalIds?: { DOI?: string; ArXiv?: string }; authors?: { name: string }[]; publicationTypes?: string[] | null; publicationVenue?: { type?: string } | null; journal?: { name?: string } | null }
function fromSemantic(p: Paper): Found {
  const doi = p.externalIds?.DOI ?? '', arxiv = p.externalIds?.ArXiv, venue = p.venue || p.journal?.name || '', types = p.publicationTypes ?? []
  const kind: Kind = /^arxiv|^corr$/i.test(venue) || (!venue && arxiv) ? 'arxiv' : p.publicationVenue?.type === 'conference' || types.includes('Conference') ? 'conference' : types.includes('Book') ? 'book' : p.publicationVenue?.type === 'journal' || types.includes('JournalArticle') ? 'journal' : 'other'
  return {
    source: 'semantic', title: p.title, year: p.year ?? null, venue, kind, doi, url: doi ? `https://doi.org/${doi}` : arxiv ? `https://arxiv.org/abs/${arxiv}` : `https://www.semanticscholar.org/paper/${p.paperId}`, updates: [],
    authors: (p.authors ?? []).map(({ name }) => ({ name, family: familyOf(name) })),
  }
}

const doiPath = (doi: string) => encodeURIComponent(doi)
/** The work a DOI is of; null: that source has none such */
export const byDoi = {
  crossref: async (doi: string, signal: AbortSignal) => { const a = await ask<{ message: Work }>('crossref', `/works/${doiPath(doi)}`, signal); return a && fromCrossref(a.message) },
  datacite: async (doi: string, signal: AbortSignal) => { const a = await ask<{ data: Data }>('datacite', `/dois/${doiPath(doi)}`, signal); return a && fromDataCite(a.data) },
}
// (parts of words that mostly have a hyphen after them)
const HYPHENED = /^(?:self|multi|pre|non|semi|co|cross|end|fine|low|high|long|short|large|small|data|state|real|well|one|two|three|zero|few|near|anti|inter|intra|meta|class|time|word|object|domain|task|attention|context|memory|human|computer|machine)$/i
/** A title to look for, and the first one's surname; `broken` as in Reference */
export type Sought = { title: string; name: string; /** (told one's own server only) */ year?: string; broken: [string, string][] }
const asWritten = ({ title, broken }: Sought) => broken.reduce((t, [a, b]) => (HYPHENED.test(a) ? t.replace(a + b, `${a}-${b}`) : t), title)
/** A word broken at a line's end, with the hyphen that the title found has in it */
export const mendedBy = <T extends { title: string; broken: [string, string][] }>(ref: T, found?: Found): T => {
  const there = found?.title.toLowerCase() ?? '', title = ref.broken.reduce((t, [a, b]) => (there.includes(`${a}-${b}`.toLowerCase()) ? t.replace(a + b, `${a}-${b}`) : t), ref.title)
  return title === ref.title ? ref : { ...ref, title }
}
/** Works that may be it */
export const bySearch: Record<SourceId, (sought: Sought, signal: AbortSignal) => Promise<Found[]>> = {
  crossref: async (sought, signal) => ((await ask<{ message: { items: Work[] } }>('crossref', `/works?query.bibliographic=${encodeURIComponent(`${asWritten(sought)} ${sought.name}`.trim())}&rows=8&select=${SELECT}`, signal))?.message.items ?? []).map(fromCrossref),
  // (all its longer words, but for those it isn't sure how they're written; with who wrote it first, and if there's nothing then without)
  datacite: async (sought, signal) => {
    const unsure = new Set(sought.broken.map((b) => b.join(''))), words = sought.title.normalize('NFC').split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !unsure.has(w)).slice(0, 12), who = sought.name.match(/\p{L}{2,}/gu) ?? []
    const all = (some: string[], how: string) => `(${some.map((w) => `"${w}"`).join(` ${how} `)})`
    const look = async (more: string) => ((await ask<{ data: Data[] }>('datacite', `/dois?query=${encodeURIComponent(`titles.title:${all(words, 'AND')}${more}`)}&page%5Bsize%5D=8`, signal))?.data ?? []).map(fromDataCite)
    if (!words.length) return []
    const theirs = who.length ? await look(` AND creators.name:${all(who, 'OR')}`) : []
    return theirs.length || words.length < 4 ? theirs : look('')
  },
  // (by the title alone, through one's server: OpenReview's search; only the title goes there)
  openreview: async (sought, signal) => ((await ask<{ works: Note[] }>('openreview', `/openreview?title=${encodeURIComponent(asWritten(sought))}&year=${parseInt(sought.year ?? '') || 0}`, signal))?.works ?? []).map(fromOpenReview),
  // (its best match by the title alone; another's of the same title (a short one, as “Deep learning”), then a search with the name too)
  semantic: async (sought, signal) => {
    const fields = 'fields=title,year,venue,externalIds,authors,publicationTypes,publicationVenue,journal', words = asWritten(sought).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
    const best = ((await ask<{ data: Paper[] }>('semantic', `/graph/v1/paper/search/match?query=${encodeURIComponent(words)}&${fields}`, signal))?.data ?? []).map(fromSemantic)
    const family = (sought.name.match(/\p{L}{2,}/gu) ?? []).map((w) => w.toLowerCase())
    if (!family.length || best.some((f) => f.authors.some((a) => family.includes(a.family.toLowerCase().split(/[^\p{L}]+/u).at(-1)!)))) return best
    return [...best, ...((await ask<{ data: Paper[] }>('semantic', `/graph/v1/paper/search?query=${encodeURIComponent(`${words} ${sought.name}`)}&limit=5&${fields}`, signal))?.data ?? []).map(fromSemantic)]
  },
}

/** The work an arXiv number is of (as Semantic Scholar has it: arXiv's own can't be asked from here); null: none */
export const byArxiv = async (id: string, signal: AbortSignal) => {
  const a = await ask<Paper>('semantic', `/graph/v1/paper/arXiv:${encodeURIComponent(id.replace(/v\d+$/, ''))}?fields=title,year,venue,externalIds,authors,publicationTypes,publicationVenue,journal`, signal)
  return a && fromSemantic(a)
}

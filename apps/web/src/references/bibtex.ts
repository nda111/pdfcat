// BibTeX, for a work: what it's called, who wrote it, where and when, as BibTeX has it. What it's made from is what was found of it where
// such things are kept (see lookup.ts) or else what's written in the PDF; nothing is made up, and what isn't known is left out.
import type { Found } from './compare'
import type { Kind } from './list'
import { familyOf } from './names'

/** What an entry is made of: as found, or as written (authors as they're written there, "Family, Given" or "Given Family") */
export type Work = { kind: Kind; title: string; authors: string[]; year: string; venue: string; doi: string; arxiv: string; url?: string; publisher?: string; /** its title is only what's written biggest on its first page */ guessed?: boolean }

const TYPES: Record<Kind, string> = { journal: 'article', conference: 'inproceedings', book: 'book', thesis: 'phdthesis', report: 'techreport', arxiv: 'misc', preprint: 'misc', data: 'misc', software: 'software', web: 'misc', other: 'misc' }
/** (where each kind's venue goes) */
const VENUE: Partial<Record<Kind, string>> = { journal: 'journal', conference: 'booktitle', book: 'publisher', thesis: 'school', report: 'institution', preprint: 'howpublished', data: 'publisher', software: 'publisher', web: 'howpublished', other: 'howpublished' }

/** What BibTeX would take for something else, kept as it is; the rest (letters of any language, as biber and most styles take them) as they are */
const escape = (text: string) => text.replace(/\s+/g, ' ').trim().replace(/([\\{}])/g, '\\$1').replace(/([&%$#_])/g, '\\$1').replace(/~/g, '\\textasciitilde{}').replace(/\^/g, '\\textasciicircum{}')
/** A title's capitals kept (a style would make them small): each word with a capital after its first letter, or all capitals, in braces */
const titled = (text: string) => escape(text).replace(/\b(\p{Lu}[\p{L}\p{N}]*\p{Lu}[\p{L}\p{N}]*|\p{L}*\p{N}+\p{L}*\p{Lu}\p{L}*)\b/gu, '{$1}')

/** Names out of a list as it's written: "A. Smith, B. Jones and C. Lee", "Smith, A., Jones, B.", "김철수, 이영희" */
export function namesIn(written: string): string[] {
  const text = written.replace(/\s+et\s+al\.?$/i, '').replace(/\s*(?:,\s*)?(?:\band\b|&|및|와|과)\s+/g, ', ').trim()
  if (!text) return []
  // ("Family, Given; Family, Given": what's between the semicolons is one name)
  if (text.includes(';')) return text.split(/\s*;[\s,]*/).filter(Boolean)
  const parts = text.split(/\s*[,;]\s*/).filter(Boolean)
  // ("Family, G." pairs: every other one is initials)
  const initials = (p: string) => /^(?:\p{Lu}\.?\s*-?\s*)+$/u.test(p)
  if (parts.length > 1 && parts.filter((p, i) => i % 2 === 1).every(initials)) return parts.flatMap((p, i) => (i % 2 ? [] : [`${p}, ${parts[i + 1]}`]))
  return parts
}

/** As it was found where such things are kept */
export function workOf(found: Found, arxiv = ''): Work {
  return {
    kind: found.kind, title: [found.title, found.subtitle].filter(Boolean).join(': '), authors: found.authors.map((a) => (a.family && a.name && a.name !== a.family ? `${a.family}, ${a.name.replace(new RegExp(`\\s*${a.family.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`), '')}` : a.name || a.family)),
    year: found.year ? String(found.year) : '', venue: found.venue, doi: found.doi, arxiv, url: found.url,
  }
}

const ascii = (text: string) => text.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^A-Za-z0-9]/g, '')
const SMALL = /^(?:a|an|the|on|of|in|for|and|to|with|from|by|at|via|towards?)$/i
/** Its key: the first author's family name, the year, the first word of the title that says something (as letters BibTeX takes) */
export function keyOf(work: Work) {
  const first = work.authors[0] ?? '', family = first.includes(',') ? first.split(',')[0]! : familyOf(first)
  const word = work.title.split(/[^\p{L}\p{N}]+/u).find((w) => w.length > 2 && !SMALL.test(w)) ?? ''
  return `${ascii(family).toLowerCase() || 'anon'}${work.year}${ascii(word).toLowerCase()}` || 'ref'
}

/** One entry. `key`: as it's to be (keyOf, or one made apart from the others') */
export function entryOf(work: Work, key = keyOf(work)) {
  const fields: [string, string][] = [], add = (name: string, value: string | undefined, as = escape) => { if (value?.trim()) fields.push([name, as(value)]) }
  add('title', work.title, titled)
  if (work.authors.length) fields.push(['author', work.authors.map(escape).join(' and ')])
  add('year', work.year)
  const venue = VENUE[work.kind]
  if (venue) add(venue, work.kind === 'book' ? work.publisher || work.venue : work.venue)
  else if (work.kind !== 'arxiv') add('howpublished', work.venue)
  add('doi', work.doi.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, ''))
  if (work.arxiv) {
    fields.push(['eprint', escape(work.arxiv)], ['archiveprefix', 'arXiv'])
    if (work.kind === 'arxiv') add('howpublished', `arXiv:${work.arxiv}`)
  }
  if (!work.doi && work.url) add('url', work.url, (u) => u.trim())
  const type = work.kind === 'thesis' && /master|석사/i.test(work.venue) ? 'mastersthesis' : TYPES[work.kind]
  return `@${type}{${key},\n${fields.map(([name, value]) => `  ${name} = {${value}}`).join(',\n')}\n}`
}

/** Several, each with a key of its own (the same one twice: a, b, … after it) */
export function bibOf(works: Work[]) {
  const used = new Map<string, number>()
  return works.map((w) => {
    const key = keyOf(w), n = used.get(key) ?? 0
    used.set(key, n + 1)
    return entryOf(w, n ? `${key}${String.fromCharCode(96 + n)}` : key)
  }).join('\n\n') + '\n'
}

/** Saved as a .bib file: where the user says (where the browser asks), or downloaded. False: they changed their mind */
export async function saveBib(text: string, name: string, from?: import('../documents').OpenDocument): Promise<boolean> {
  const { askForFile, download, putInto } = await import('../pdf/save')
  const file = `${name.replace(/\.(pdf|bib)$/i, '').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_') || 'references'}.bib`, blob = new Blob([text], { type: 'application/x-bibtex;charset=utf-8' })
  const handle = await askForFile(from, file, [{ description: 'BibTeX', accept: { 'application/x-bibtex': ['.bib'] } }])
  if (handle === null) return false
  if (handle) await putInto(handle, blob)
  else download(blob, file)
  return true
}

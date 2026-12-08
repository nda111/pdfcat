// What a link in a document refers to, if that's an entry in its list of references
import { entryAt, referenceAround, referenceAt } from './references'
import { whereTo } from './lost'
import { pageText, type Source } from './source'

// (for each file, what was found for each place: a paper cites the same ones again and again)
const found = new WeakMap<Source, { links: Map<string, Promise<string | null>>; pages: Map<number, ReturnType<typeof pageText>> }>()

/** The reference as it's written there; null: it's a link to something else */
export function referenceOf(source: Source, dest: unknown): Promise<string | null> {
  let known = found.get(source)
  if (!known) found.set(source, (known = { links: new Map(), pages: new Map() }))
  const { links, pages } = known, key = JSON.stringify(dest) ?? ''
  const look = async (index: number) => {
    if (!source.sizes[index]) return null
    if (!pages.has(index)) pages.set(index, pageText(source, index).catch(() => []))
    return { pieces: await pages.get(index)!, height: source.sizes[index].height }
  }
  const find = async () => {
    const to = await whereTo(source, dest).catch(() => null)
    if (!to) return null
    const [there, next] = await Promise.all([look(to.index), look(to.index + 1)])
    // (LaTeX calls such places cite.something; else it's told by what's written)
    return (there && referenceAt(there, next, to.x, to.down * there.height, typeof dest === 'string' && /^(cite|bib)[.:]/i.test(dest))) || null
  }
  if (!links.has(key)) links.set(key, find())
  return links.get(key)!
}

/** The DOI an address leads to, or that of an arXiv paper */
export const doiOf = (url: string) => {
  const doi = /^https?:\/\/(?:dx\.)?doi\.org\/(10\.\d{4,9}\/.+)$/i.exec(url)?.[1], arxiv = /^https?:\/\/(?:www\.)?arxiv\.org\/(?:abs|pdf)\/(\d{4}\.\d{4,5})/i.exec(url)?.[1]
  return doi ? decodeURIComponent(doi) : arxiv ? `10.48550/arXiv.${arxiv}` : null
}
/** The reference a link is in, where that's in the list of them */
export async function referenceWith(source: Source, index: number, part: { left: number; top: number; width: number; height: number }) {
  const { width, height } = source.sizes[index]!
  return referenceAround({ pieces: await pageText(source, index), height }, (part.left + part.width / 2) * width, (part.top + part.height / 2) * height)
}

/** Where the entry is that starts by a place (how far down a page, and across it if that's known), line by line */
export async function entryParts(source: Source, index: number, down: number, x: number | null = null) {
  const { width, height } = source.sizes[index]!, { best } = entryAt({ pieces: await pageText(source, index), height }, x, down * height)
  return (best?.lines ?? []).map((l) => ({ left: (l.x - 2) / width, top: (l.y - l.size * 0.95) / height, width: (l.right - l.x + 4) / width, height: (l.size * 1.3) / height }))
}

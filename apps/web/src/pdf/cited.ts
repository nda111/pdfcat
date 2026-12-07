// What a link in a document refers to, if that's an entry in its list of references
import { referenceAt } from './references'
import { destination, pageText, type Source } from './source'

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
    const to = await destination(source, dest).catch(() => null)
    if (!to) return null
    const [there, next] = await Promise.all([look(to.index), look(to.index + 1)])
    // (LaTeX calls such places cite.something; else it's told by what's written)
    return (there && referenceAt(there, next, to.x, to.down * there.height, typeof dest === 'string' && /^(cite|bib)[.:]/i.test(dest))) || null
  }
  if (!links.has(key)) links.set(key, find())
  return links.get(key)!
}

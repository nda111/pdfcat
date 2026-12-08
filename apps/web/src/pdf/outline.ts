// A document's sections: as its file lists them, or else as its headings tell
import { blocksOf } from './layout'
import { whereTo } from './lost'
import { lineNumbers } from './regions'
import { drawnFirst, getOutline, pageText, type Source } from './source'

export type Section = { title: string; /** which page of its file, and how far down (0 to 1); null: it leads nowhere */ at: { index: number; down: number } | null; inside: Section[] }

const known = new WeakMap<Source, Promise<Section[]>>()
export function outlineOf(source: Source): Promise<Section[]> {
  if (!known.has(source)) {
    const reading = read(source)
    known.set(source, reading)
    reading.catch(() => known.delete(source))
  }
  return known.get(source)!
}

type Given = { title: string; dest: unknown; items: Given[] }
async function read(source: Source): Promise<Section[]> {
  const listed = async (items: Given[]): Promise<Section[]> => Promise.all(items.map(async ({ title, dest, items }) => {
    const to = dest ? await whereTo(source, dest).catch(() => null) : null
    return { title: title.replace(/\s+/g, ' ').trim() || '–', at: to && { index: to.index, down: to.down }, inside: await listed(items ?? []) }
  }))
  const given = (await getOutline(source)) as Given[] | null
  if (given?.length) return listed(given)
  return source.sizes.length <= 200 ? guess(source) : []
}

// "3", "3.1", "A.2": how deep it is, is how many numbers it has
const NUMBERED = /^(?:(?:chapter|section|appendix)\s+)?((?:\d{1,2}|[A-Z]|[IVX]{1,5})(?:\.\d{1,2}){0,3})[.:)]?\s+(?=[\p{Lu}가-힣“"(])/iu, NAMED = /^(abstract|introduction|related works?|background|methods?|experiments?|results|discussion|conclusions?|acknowledge?ments?|references|bibliography|appendix|appendices|impact statement|초록|요약|서론|본론|결론|참고\s*문헌|부록|제\s*\d+\s*[장절])/i
async function guess(source: Source): Promise<Section[]> {
  const pages = []
  await drawnFirst()
  for (const [index, size] of source.sizes.entries()) {
    const pieces = await pageText(source, index), numbers = lineNumbers(pieces, size)
    pages.push({ pieces: numbers ? pieces.filter((p) => !numbers.numbers.has(p)) : pieces, height: size.height })
  }
  const found = blocksOf(pages).flatMap((blocks, index) => blocks.flatMap((b) => {
    if (b.kind !== 'heading') return []
    const title = b.lines.map((l) => l.text.trim()).join(' ').replace(/\s+/g, ' ').trim(), number = NUMBERED.exec(title)?.[1], first = b.lines[0]!
    if ((!number && !NAMED.test(title)) || title.length > 140) return []
    return [{ title, number, size: first.size, level: number ? number.split('.').length : 1, at: { index, down: Math.max(0, (first.y - first.size * 1.2) / source.sizes[index]!.height) } }]
  }))
  // Words in a table or a figure may look like headings: what's numbered has to go on from the one before, and what isn't has to be as big as those
  const next = new Map<string, string>(), main = found.filter((f) => f.number && f.level === 1).map((f) => f.size).sort((a, b) => a - b), usual = main[Math.floor(main.length / 2)]
  const after = (n: string) => (/^\d+$/.test(n) ? String(Number(n) + 1) : String.fromCharCode(n.charCodeAt(0) + 1))
  const real = found.filter(({ title, number, size }) => {
    if (!number) return (!usual || size > usual - 1.2) && found.filter((f) => f.title === title).length === 1 // (a table's head is there again and again)
    const parts = number.split('.'), last = parts.pop()!, above = `${parts.join('.')} ${/^\d+$/.test(last) ? 'n' : 'a'}`, due = next.get(above) ?? (/^\d+$/.test(last) ? (parts.length ? '1' : '0') : 'A')
    // (one that couldn't be read may be missing)
    const ok = /^\d+$/.test(last) ? Number(last) >= Number(due) && Number(last) <= Number(due) + 1 : last >= due && last <= after(due)
    if (ok) next.set(above, after(last))
    return ok
  })
  if (real.length < 3) return []
  const sections: Section[] = [], open: { level: number; inside: Section[] }[] = [{ level: 0, inside: sections }]
  for (const { title, level, at } of real) {
    while (open.at(-1)!.level >= level) open.pop()
    const section: Section = { title, at, inside: [] }
    open.at(-1)!.inside.push(section)
    open.push({ level, inside: section.inside })
  }
  return sections
}

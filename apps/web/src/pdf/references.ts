// A paper's list of references: which entry a citation leads to, and what's what in it
import { inOrder, linesOf, type Line } from './layout'
import type { TextPiece } from './source'

export const LABEL = /^\s*(\[[^\]]{1,24}\]|\(?\d{1,3}[.)](?=\s))/
const median = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0

export type Entry = { lines: Line[]; /** it starts here: it isn't the end of one before */ starts: boolean }

/** Lines that stand side by side on one baseline (a label, and what it's for) as one */
function joined(lines: Line[]): Line[] {
  const out: Line[] = []
  for (const l of lines) {
    const last = out.at(-1)
    // (or two parts of a line whose words were spread to fill it: not where a column starts)
    const label = last && LABEL.test(last.text) && last.text.trim().length < 28 && l.x - last.right < 40
    if (last && Math.abs(last.y - l.y) < 2 && l.x > last.x && (label || (l.x - last.right < 3.5 * l.size && lines.filter((m) => Math.abs(m.x - l.x) < 3).length < 4))) Object.assign(last, { text: `${last.text.trim()} ${l.text}`, right: l.right })
    else out.push({ ...l })
  }
  return out
}

/** The list on a page, entry by entry. What's before its first entry (the end of one from the page before, if it starts with the list) is an entry too. */
export function entriesOf(lines: Line[]): Entry[] {
  const size = median(lines.map((l) => l.size))
  // (columns: where lines of text start, with what's set in from there)
  const lefts = new Map<Line, number>()
  for (const l of lines) lefts.set(l, Math.min(...lines.filter((m) => Math.abs(m.x - l.x) < 45 && Math.abs(m.size - size) < 1.5).map((m) => m.x), l.x))
  const out = (l: Line) => l.x - lefts.get(l)! < 2.5
  const labelled = lines.filter((l) => LABEL.test(l.text)).length >= 3
  const hanging = !labelled && lines.filter((l) => !out(l)).length >= lines.length * 0.25
  const leading = median(lines.slice(1).map((l, i) => l.y - lines[i]!.y).filter((d) => d > 0 && d < 3 * size)) || size * 1.2
  const starts = (l: Line, before: Line | undefined) => labelled ? LABEL.test(l.text)
    : hanging ? out(l)
    // (neither labels nor lines set in: a little more room, or a new name after an end)
    : !before || l.y < before.y || l.y - before.y > leading * 1.18 || (/[.\d]\s*$/.test(before.text) && before.right < Math.max(...lines.map((m) => (Math.abs(m.x - l.x) < 45 ? m.right : 0))) - 3 * size)
  const entries: Entry[] = []
  lines.forEach((l, i) => {
    // (something else after the list: in another size, or far below)
    const before = lines[i - 1], apart = before && (Math.abs(l.size - before.size) > 1 || l.y - before.y > leading * 2.5)
    if (!entries.length || apart || starts(l, before)) entries.push({ lines: [l], starts: !!apart || starts(l, before) })
    else entries.at(-1)!.lines.push(l)
  })
  return entries
}

/** The lines of a page that could be references: not its running title, page number or notes at the edge */
export const body = (pieces: TextPiece[], height: number) => {
  const all = linesOf(pieces).filter((l) => l.y > height * 0.05 && l.y < height * 0.95), size = median(all.map((l) => l.size))
  const lines = all.filter((l) => l.y > height * 0.085 || Math.abs(l.size - size) < 0.6) // (nor a running title a little lower, in letters of its own)
  return joined(inOrder(lines.filter((l) => !/^\s*\d{1,4}\s*$/.test(l.text))))
}

const ACCENTS: Record<string, string> = { '´': '\u0301', '`': '\u0300', '¨': '\u0308', 'ˆ': '\u0302', '˜': '\u0303', 'ˇ': '\u030c' }
/** A document's words with a hyphen in them ("mobile-friendly", each two that one joins) and those without: which a word broken at a line's end is */
export type Written = { hyphened: ReadonlySet<string>; whole: ReadonlySet<string> }
export function writtenIn(pages: { pieces: TextPiece[] }[]): Written {
  const hyphened = new Set<string>(), whole = new Set<string>()
  for (const { pieces } of pages) for (const { text } of linesOf(pieces)) for (const [word] of text.toLowerCase().matchAll(/\p{L}+(?:-\p{L}+)*(?!\p{L}|-\s*$)/gu)) {
    const parts = word.split('-')
    parts.forEach((p, i) => { whole.add(p); if (i) hyphened.add(`${parts[i - 1]}-${p}`) })
  }
  return { hyphened, whole }
}
/** Words broken at a line's end put together: with the hyphen where the document has the word so elsewhere, or where it has another one ("one-step-" "ahead") and isn't known without */
const mended = (text: string, written?: () => Written) => text.replace(/([\p{L}-]*\p{Ll})- (?!(?:and|or)\s)(?=(\p{Ll}[\p{L}-]*))/gu, (_, before: string, after: string) => {
  const a = before.split('-').at(-1)!.toLowerCase(), b = after.split('-')[0]!.toLowerCase(), known = written?.()
  return known?.hyphened.has(`${a}-${b}`) || (!known?.whole.has(a + b) && /-/.test(before + after)) ? `${before}-` : before
}).replace(/(\p{Ll})- (?=\p{Lu}\p{L})/gu, '$1-')
/** `written`: the words of the document it's in, asked for only where one is broken */
export const textOf = (lines: Line[], written?: () => Written) => mended(lines.map((l) => l.text.trim()).join(' ')
  // (an accent written before its letter, as LaTeX's older fonts have it)
  .replace(/([´`¨ˆ˜ˇ])\s?(\p{L})/gu, (_, accent: string, letter: string) => (letter + ACCENTS[accent]).normalize('NFC')).replace(/(\p{Ll}) (?=[áàäâãčéèëêíìïîñóòöôõúùüûšž]\p{Ll})/gu, '$1')
  , written).replace(/\s+/g, ' ').replace(/\s+([.,;:)])/g, '$1').trim()

/** The entry a place is in (pt from the top left), if that's in a list of them */
export function referenceAround(page: { pieces: TextPiece[]; height: number }, x: number, y: number): string | null {
  const entry = entriesOf(body(page.pieces, page.height)).find((e) => e.lines.some((l) => y > l.y - l.size * 1.1 && y < l.y + l.size * 0.4 && x > l.x - 3 && x < l.right + 3)), text = entry && textOf(entry.lines, () => writtenIn([page]))
  return text && text.length < 900 && LABEL.test(text) && /\b(19|20)\d\d\b/.test(text) ? text : null
}

/** The entry that starts by a place on a page (pt from the top left), and all there are */
export function entryAt(page: { pieces: TextPiece[]; height: number }, x: number | null, y: number): { best: Entry | null; entries: Entry[] } {
  const lines = body(page.pieces, page.height)
  // (from the list's heading on, if that's on this page: what's before it is no list)
  const heading = lines.findLastIndex((l) => /^\s*(\d+\.?\s*)?(references|bibliography|참고\s*문헌|참고문헌)\s*$/i.test(l.text))
  const entries = entriesOf(heading >= 0 && lines.length - heading > 3 ? lines.slice(heading + 1) : lines)
  // The place a link leads to is a line's height above its entry's first line (LaTeX), or at it: it's the entry that starts
  // nearest to just below. That's never the line before, though that's nearer.
  let best: Entry | null = null, least = Infinity
  for (const entry of entries) {
    const first = entry.lines[0]!, below = first.y - y
    if (below < -first.size * 0.5 || below > first.size * 4 || (x !== null && Math.abs(first.x - x) > 60)) continue
    const off = Math.abs(below - first.size * 0.95)
    if (off < least) [best, least] = [entry, off]
  }
  return { best, entries }
}

/**
 * The entry a place on a page leads to (pt from the top left), as it's written there; `next`: the page after it, where the last
 * one may go on. `sure`: the link says it's a citation; else null if what's there doesn't look like a reference.
 */
export function referenceAt(page: { pieces: TextPiece[]; height: number }, next: { pieces: TextPiece[]; height: number } | null, x: number | null, y: number, sure: boolean): string | null {
  const { best, entries } = entryAt(page, x, y)
  if (!best) return null
  const written = () => writtenIn(next ? [page, next] : [page])
  let text = textOf(best.lines, written)
  if (best === entries.at(-1) && next && !/[.\d/)]$/.test(text)) {
    const { size } = best.lines.at(-1)!, rest = entriesOf(body(next.pieces, next.height))[0]
    if (rest && !LABEL.test(rest.lines[0]!.text) && rest.lines.slice(0, 4).every((l) => Math.abs(l.size - size) < 0.8)) text = textOf([...best.lines, ...rest.lines.slice(0, 4)], written)
  }
  text = text.slice(0, 900)
  return sure || (LABEL.test(text) && /\b(19|20)\d\d\b/.test(text)) ? text : null
}

// ---- what's what in an entry

export type Citation = { title: string; authors: string; venue: string; year: string }

/** Venues by what they're known as */
const VENUES: [RegExp, string][] = [
  [/arxiv|\bcorr\b/i, 'arXiv'], [/computer vision and pattern recognition|\bcvpr/i, 'CVPR'], [/international conference on computer vision|\biccv\b/i, 'ICCV'],
  [/european conference on computer vision|\beccv\b/i, 'ECCV'], [/neural information processing|\bn(eur)?ips\b/i, 'NeurIPS'], [/learning representations|\biclr\b/i, 'ICLR'],
  [/north american chapter|\bnaacl\b/i, 'NAACL'], [/european chapter of the association|\beacl\b/i, 'EACL'], [/empirical methods in natural|\bemnlp\b/i, 'EMNLP'], [/transactions of the association for computational|\btacl\b/i, 'TACL'],
  [/association for computational linguistics|\bacl\b/i, 'ACL'], [/conference on computational linguistics|\bcoling\b/i, 'COLING'], [/conference on machine learning|\bicml\b/i, 'ICML'], [/artificial intelligence and statistics|\baistats\b/i, 'AISTATS'],
  [/\baaai\b/i, 'AAAI'], [/\bijcai\b/i, 'IJCAI'], [/\bwacv\b|winter conference on applications/i, 'WACV'], [/british machine vision|\bbmvc\b/i, 'BMVC'], [/\binterspeech\b/i, 'Interspeech'], [/acoustics, speech|\bicassp\b/i, 'ICASSP'],
  [/robotics and automation|\bicra\b/i, 'ICRA'], [/intelligent robots and systems|\biros\b/i, 'IROS'], [/pattern analysis and machine|\bt?pami\b/i, 'TPAMI'], [/journal of computer vision|\bijcv\b/i, 'IJCV'],
  [/journal of machine learning research|\bjmlr\b/i, 'JMLR'], [/knowledge discovery|\bkdd\b/i, 'KDD'], [/\bsiggraph\b/i, 'SIGGRAPH'], [/medical image computing|\bmiccai\b/i, 'MICCAI'],
]

/** Where sentences end: not after a name's initial, or what's short for something */
function sentences(text: string): string[] {
  const parts: string[] = []
  let from = 0
  for (const { index } of text.matchAll(/[.?!]["”’]?\s+(?=[\p{Lu}\p{Ll}\p{N}“"([가-힣])/gu)) {
    const before = text.slice(from, index)
    // (a title may start small, "k-means++: …": only right after the names, a list of them ending in a surname or "et al.")
    if (/^\p{Ll}/u.test(text.slice(index).replace(/^[.?!]["”’]?\s+/, '')) && !(from === 0 && (/\bet al$/.test(before) || (/,|\band\b|&/.test(before) && /\p{Lu}[\p{Ll}'’-]{2,}$/u.test(before))))) continue
    const named = from === 0 && /\bet al$/.test(before) // ("and others": the names end here)
    if (!named && text[index] === '.' && /(^|[\s.\-(,])(\p{Lu}|[A-Z][a-z]?\.-?[A-Z]|al|Jr|Sr|St|vs|eds?|Eds?|Proc|Conf|Int|Trans|J|Vol|No|pp|Univ|Dept|Adv|Symp|Comput|Neural Inf|Mach|Learn)$/u.test(before)) {
      // (an initial: the end of the names only if what follows isn't another name)
      const initial = /(^|[\s.\-(,])\p{Lu}$/u.test(before), after = text.slice(index).replace(/^[.?!]["”’]?\s+/, '')
      if (!initial || !/,|\band\b|&/.test(before) || !/^(?!(?:Van|Von|De|Del|Della|Der|Den|Di|Da|Dos|La|Le)\s+(?:\p{Ll}+\s+)?\p{Lu})\p{Lu}[\p{L}-]+:?\s+[\p{Ll}(]/u.test(after) || /^\p{Lu}[\p{L}'-]+(,|\s+and\s|\s+et\s)/u.test(after)) continue
    }
    parts.push(text.slice(from, index + 1).trim())
    from = index + text.slice(index).search(/\s/) + 1
  }
  parts.push(text.slice(from).trim())
  return parts.filter(Boolean)
}

/** First author, and how many others: "He et al." */
function shortAuthors(text: string): string {
  const all = text.replace(/\s*\(?eds?\.?\)?\s*$/i, '').replace(/[.,\s]+$/, '')
  const many = /\bet\.?\s*al/i.test(all)
  const list = all.replace(/,?\s*\bet\.?\s*al\.?/i, '')
  // "He, K., Zhang, X." or "He, Kaiming" : the surname comes first
  const turned = /^\p{Lu}[\p{L}'’\- ]+,\s*(?:\p{Lu}\.[\s-]*)+(?:,|;|&|and\b|$)/u.test(list)
  const names = turned ? [...`${list}.`.matchAll(/(\p{Lu}[\p{L}'’\- ]+),\s*(?:\p{Lu}\.[\s-]*)+/gu)].map((m) => m[1]!.trim()) : list.split(/\s*[,;]\s*(?:and\s+|&\s*)?|\s+and\s+|\s*&\s*/).map((n) => n.trim()).filter((n) => n && !/^(jr|sr|ii+)\.?$/i.test(n))
  const surname = (n: string) => (turned || /[가-힣]/.test(n) ? n : (/((?:(?<!\p{L})(?:van|von|de|der|den|di|da|la|le|al|el|ter)\s+)*(?<!\p{L})[\p{L}'’-]+)$/iu.exec(n)?.[1] ?? n))
  if (!names.length) return all.slice(0, 40)
  if (many || names.length > 2) return `${surname(names[0]!)} et al.`
  return names.map(surname).join(' and ')
}

// Names with the surname first, all of them: "Koh, P. W., Finn, C., and Liang, P." What comes after is the title, whatever that starts with.
const SURNAME = String.raw`(?:(?:van|von|de|der|den|di|da|dos|la|le|al|el|ter|del|della)\s+)*\p{Lu}[\p{L}'’-]+(?:\s+(?:(?:van|von|de|der|den|di|da|la|le)\s+)?\p{Lu}[\p{L}'’-]+){0,2}`, INITIALS = String.raw`(?:\p{Lu}\p{Ll}?\.(?:\s*-?\s*(?=\p{Lu}\p{Ll}?\.))?){1,5}`
const NAMES = new RegExp(String.raw`^(?:${SURNAME},\s*${INITIALS}(?:,?\s*Jr\.)?)(?:(?:\s*,\s*(?:and\s+|&\s*)?|\s+and\s+|\s*&\s*)${SURNAME},\s*${INITIALS}(?:,?\s*Jr\.)?)*(?:,?\s*(?:and\s+)?(?:et\s+al\.?|others\.?))?(?=\s+[^\s(,&\d])`, 'u')

/** An entry's parts as they're written; null if they can't be told apart */
export function partsOf(entry: string): { title: string; authors: string; rest: string; year: string } | null {
  const text = entry.replace(LABEL, '').replace(/https?:\S+( \S+\/\S*)?|\bdoi:?\s*\S+|\bURL\b/gi, '')
    .replace(/([.?!]) (arxiv|preprint|corr)\b/gi, '$1 In $2').replace(/\s+/g, ' ').trim()
  const years = [...text.matchAll(/(?<![\d.:/-])(?:19|20)\d\d(?![\d:/]|\.\d)/g)]
  let authors = '', title = '', rest = ''
  const quoted = /[“"]([^”"]{6,})[”"]/.exec(text)
  const dated = /^(.{3,}?)[.,]?\s*\(?((?:19|20)\d\d)[a-z]?\)?[.,:]\s+(.+)$/.exec(text) // (names, the year, and then the title)
  const names = NAMES.exec(text)?.[0], untitled = names && dated && dated[1]!.length > names.length + 8 // (a year after the title, not before it)
  if (quoted) [authors, title, rest] = [text.slice(0, quoted.index), quoted[1]!, text.slice(quoted.index + quoted[0].length)]
  else if (dated && !untitled && sentences(dated[1]!).length === 1 && /,|\band\b|&|^\S+( \S+){1,3}$/.test(dated[1]!)) {
    const [first = '', ...more] = sentences(dated[3]!)
    ;[authors, title, rest] = [dated[1]!, first, more.join(' ')]
  } else if (names && !/^\s*(and|in)\b/.test(text.slice(names.length))) {
    const [first = '', ...more] = sentences(text.slice(names.length).trim())
    ;[authors, title, rest] = [names, first, more.join(' ')]
  } else {
    const [first = '', second = '', ...more] = sentences(text)
    ;[authors, title, rest] = [first, second, more.join(' ')]
  }
  title = title.replace(/[.,\s]*(,\s*(19|20)\d\d[a-z]?)?[.,\s]*$/, '').trim()
  if (title.length < 6 || title.length > 300) return null
  return { title, authors, rest, year: (dated && authors === dated[1] ? dated[2] : years.at(-1)?.[0]) ?? '' }
}

/** Where it came out, as that's known */
export function venueOf(rest: string, year: string): string {
  const known = VENUES.find(([pattern]) => pattern.test(rest))?.[1]
  // (a workshop there is another venue than the conference)
  const venue = known ? (known !== 'arXiv' && /\bworkshops?\b|\b(?:cvpr|iccv|eccv|wacv)w\b/i.test(rest) ? `${known} Workshop` : known) : rest.replace(/^\s*[.,]*\s*(?:in\s*:?\s+)?(?:(?:the\s+)?proc(?:eedings|\.)?\s+(?:of\s+)?(?:the\s+)?)?/i, '').split(/[,.(]|\s\d/)[0]!.trim().replace(/^\d+$/, '')
  return venue === year ? '' : venue
}

/** Who wrote what, and where it came out, in short; null if it can't be told apart */
export function parseReference(entry: string): Citation | null {
  const parts = partsOf(entry)
  if (!parts) return null
  const venue = venueOf(parts.rest, parts.year)
  return { title: parts.title, authors: shortAuthors(parts.authors), venue: venue.length > 42 ? `${venue.slice(0, 40).trimEnd()}…` : venue, year: parts.year }
}

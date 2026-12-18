// A document's whole list of references, and what each entry says
import { body, entriesOf, LABEL, partsOf, textOf, venueOf, writtenIn, type Written } from '../pdf/references'
import type { Line } from '../pdf/layout'
import type { TextPiece } from '../pdf/source'

export const KINDS = ['arxiv', 'preprint', 'conference', 'journal', 'book', 'thesis', 'report', 'data', 'software', 'web', 'other'] as const
export type Kind = (typeof KINDS)[number]

/** What an entry says; it can be corrected before it's looked up */
export type Cited = { title: string; authors: string; year: string; venue: string; doi: string; arxiv: string }
export type Reference = Cited & {
  id: string
  /** as it's numbered in the list, if it is */
  label: string
  /** as it's written there */
  text: string
  kind: Kind
  /** words that were broken at a line's end, each as its two parts: whether with a hyphen isn't known */
  broken: [string, string][]
  /** which page it's on (its place among those given), and how far down (0 to 1) */
  at: { page: number; down: number }
}

const HEADING = /^\s*(?:(?:\d+|[IVX]+|[A-Z])[.)]?\s*)?(?:references(?:\s+and\s+notes)?|references?\s+cited|bibliography|literature\s+cited|works\s+cited|cited\s+literature|참\s*고\s*문\s*헌|인\s*용\s*문\s*헌)\s*[:.]?\s*$/i
const AFTER = /^\s*(?:(?:\d+|[A-Z]|[IVX]+)[.)]?\s+)?(?:appendi(?:x|ces)|supplement\w*|acknowledge?ments?|author\s+contributions?|biograph\w*|부\s*록|감사의\s*글|저\s*자\s*소\s*개)\b/i
const DATED = /(?:19|20)\d\d|\b10\.\d{4,9}\/|arxiv|https?:|in press|to appear|forthcoming/i

/** Which pages could have one isn't known before: those given are gone through from the first heading on. Empty: there's none. */
export function referencesIn(pages: { pieces: TextPiece[]; height: number }[]): Reference[] {
  const found: { lines: Line[]; page: number; down: number }[] = []
  let on = false, misses = 0, words: Written | undefined
  const written = () => (words ??= writtenIn(pages))
  pages.forEach(({ pieces, height }, page) => {
    let lines = body(pieces, height)
    const heading = lines.findIndex((l) => HEADING.test(l.text))
    if (heading >= 0) {
      lines = lines.slice(heading + 1)
      on = true
      misses = 0
    }
    if (!on) return
    const entries = entriesOf(lines), usual = found.at(-1)?.lines[0]?.size
    for (const [i, entry] of entries.entries()) {
      const first = entry.lines[0]!, text = textOf(entry.lines), before = found.at(-1)
      // (what comes after the list: called so, or set in other letters than it)
      const size = usual ?? found[0]?.lines[0]?.size
      if (AFTER.test(first.text) || (size && Math.abs(first.size - size) > 1.3 && !/(19|20)\d\d/.test(text))) {
        on = false
        break
      }
      const goesOn = before && (i === 0 || !entry.starts) && !(entry.starts && (LABEL.test(first.text) || ends(textOf(before.lines)))) && before.page >= page - 1
      if (goesOn && !LABEL.test(first.text)) {
        before.lines.push(...entry.lines)
        continue
      }
      // (a few that say nothing a reference does: it's over)
      misses = DATED.test(text) ? 0 : misses + 1
      if (misses > 3) {
        on = false
        found.splice(-3)
        break
      }
      found.push({ lines: [...entry.lines], page, down: Math.max(0, (first.y - first.size * 1.3) / height) })
    }
  })
  return found.flatMap(({ lines, page, down }) => {
    const text = textOf(lines, written)
    return text.length > 15 && text.length < 1500 && (DATED.test(text) || LABEL.test(text)) ? [readReference(text, { page, down }, brokenIn(lines))] : []
  })
}
const brokenIn = (lines: Line[]) => lines.slice(1).flatMap((l, i): [string, string][] => { const a = /(\p{L}+)-\s*$/u.exec(lines[i]!.text)?.[1], b = /^\s*(\p{Ll}+)/u.exec(l.text)?.[1]; return a && b ? [[a, b]] : [] })
const ends = (text: string) => /(?:(?:19|20)\d\d[a-z]?\)?|\d)[.\s]*$|[.)]\s*$/.test(text)

/** The DOI in a text, though it may have been broken at a line's end */
export function doiIn(text: string) {
  const found = /\b10\.\d{4,9}\/\s?([^\s"<>]+(?:(?<=[/._-]) [^\s"<>]*\d[^\s"<>]*)?)/.exec(text)
  return found ? found[0].replace(/\s/g, '').replace(/[.,;:]+$/, '').replace(/\)$/, (c, at, all: string) => (all.includes('(') ? c : '')) : ''
}
export const arxivIn = (text: string) => /(?:arxiv\s*[:.]?\s*(?:preprint\s*)?(?:arxiv\s*[:.]?\s*)?|arxiv\.org\/(?:abs|pdf)\/|abs\/)\s*(\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/\d{7})/i.exec(text)?.[1] ?? ''

export function kindIn(text: string, rest: string, arxiv: string): Kind {
  const has = (pattern: RegExp) => pattern.test(rest)
  if (/ph\.?\s?d|m\.?sc|\bthesis\b|dissertation|학위\s*논문|박사|석사/i.test(rest)) return 'thesis'
  if (has(/technical report|tech\.? rep|working paper|white paper|보고서/i)) return 'report'
  if (has(/\bproc\b|proceedings|conference|workshop|symposium|\b(?:cvpr|iccv|eccv|nips|neurips|iclr|icml|acl|emnlp|naacl|eacl|aaai|ijcai|bmvc|wacv|aistats|coling|kdd|sigir|chi|interspeech|icassp|semeval|conll|lrec)\b|학술\s*대회|학술\s*발표|컨퍼런스/i) || /^[.,\s]*in:?\s+(?!arxiv|press|preprint|corr)/i.test(rest)) return 'conference'
  if (arxiv || has(/arxiv|\bcorr\b/i)) return 'arxiv'
  if (has(/preprint|biorxiv|medrxiv|ssrn/i)) return 'preprint'
  if (has(/journal|transactions|\bt?pami\b|\bijcv\b|\bjmlr\b|\btacl\b|neural computation|\b\d+\s*\(\d+(?:[-–]\d+)?\)|\bvol\b|\d+:\d+|학회지|논문지|학보|저널|제\s*\d+\s*권/i)) return 'journal'
  if (has(/\bpress\b|springer|\bsiam\b|wiley|elsevier|publish|edition|\bisbn\b|o.reilly|출판|도서/i)) return 'book'
  if (/github\.com|gitlab|\bsoftware\b|\btoolkit\b/i.test(text)) return 'software'
  if (/https?:|www\.|accessed|available (?:at|online)|접속|검색일/i.test(text)) return 'web'
  return has(/\d+[,:]\s*(?:pp?\.?\s*)?\d+\s*[-–]\s*\d+/) ? 'journal' : 'other'
}

export function readReference(text: string, at: Reference['at'] = { page: 0, down: 0 }, broken: Reference['broken'] = []): Reference {
  const label = LABEL.exec(text)?.[1] ?? '', parts = partsOf(text), doi = doiIn(text), arxiv = arxivIn(text) || /10\.48550\/arxiv\.(\S+)/i.exec(doi)?.[1] || '', rest = parts?.rest ?? text
  return {
    id: crypto.randomUUID(), label: label.replace(/^[[(]|[\]).]$/g, ''), text, at, broken, kind: kindIn(text, rest, arxiv), doi, arxiv,
    title: parts?.title ?? '', authors: (parts?.authors ?? '').replace(/[.,;\s]+$/, ''), year: parts?.year || (/(?<![\d./-])(?:19|20)\d\d(?![\d/])/.exec(text)?.[0] ?? ''), venue: parts ? venueOf(parts.rest, parts.year) : '',
  }
}

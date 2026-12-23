// Links a paper ought to have, where it has none: "[12]" to the twelfth reference, "Figure 3" to its caption, "Table 2", "Section 4.1"
// to its heading, "Eq. (5)" to the formula numbered so. Made from how it's written (once a document, read all through), and only where
// there's no link of its own already; they lead where its own would, and are followed and shown in the same way (see named.ts).
import { referencesIn } from '../references/list'
import { keysOf } from './by-name'
import { pageText, type Source, type TextPiece } from './source'

/** Where one leads: a page, how far down it (0 to 1) */
export type Made = { index: number; down: number; x: null }
/** A link's dest that's made here, not the file's */
export type MadeDest = { made: Made }
export const isMade = (dest: unknown): dest is MadeDest => !!dest && typeof dest === 'object' && 'made' in dest

type Line = { text: string; y: number; x: number; size: number; bold: boolean; pieces: TextPiece[] }
/** A page's text in lines, as it's read */
export function linesIn(pieces: TextPiece[]): Line[] {
  const lines: TextPiece[][] = []
  for (const p of pieces) {
    const line = lines.at(-1), last = line?.at(-1)
    if (last && Math.abs(last.y - p.y) < p.size * 0.35 && p.x - last.x - last.width < p.size * 1.5 && p.x > last.x - 1) line!.push(p)
    else lines.push([p])
  }
  return lines.map((line) => {
    let text = ''
    for (const [i, p] of line.entries()) {
      const before = line[i - 1]
      if (before && p.x - before.x - before.width > p.size * 0.12 && !/\s$/.test(text)) text += ' '
      text += p.text
    }
    return { text: text.trim(), y: line[0]!.y, x: line[0]!.x, size: Math.max(...line.map((p) => p.size)), bold: line.every((p) => p.bold || !p.text.trim()), pieces: line }
  })
}

const KIND: Record<string, string> = { figure: 'figure', figures: 'figure', fig: 'figure', figs: 'figure', table: 'table', tables: 'table', tab: 'table', section: 'section', sections: 'section', sec: 'section', secs: 'section', '§': 'section', equation: 'equation', equations: 'equation', eq: 'equation', eqs: 'equation', eqn: 'equation', algorithm: 'algorithm', alg: 'algorithm', '그림': 'figure', '표': 'table', '식': 'equation', '수식': 'equation' }
/** Named in the writing: "Figure 3", "Fig. 3", "Tab. 2", "Section 4.1", "Sec. 4", "§4", "Eq. (5)", "Equation 5", "그림 3" */
export const NAMED = /(?<![\p{L}\d])(figures?|figs?\.?|tables?|tab\.?|sections?|secs?\.?|§|equations?|eqs?\.?|eqn\.?|algorithm|alg\.|그림|표|수식|식)[\s~]*\(?(\d+(?:\.\d+){0,2})\)?(?![\d.]*\d)/giu
export const kindOf = (word: string) => KIND[word.toLowerCase().replace(/\.$/, '')] ?? null
/** Citations by number: "[12]", "[4, 17, 27]", "[3–5]" (each number its own) */
export const CITED = /\[(\s*\d{1,3}(?:\s*[,;–—-]\s*\d{1,3})*\s*)\]/g

const known = new WeakMap<Source, Promise<Map<string, Made>>>()
/** What a document's places are called: 'cite 12', 'figure 3', 'table 2', 'section 4.1', 'equation 5', 'algorithm 1' */
export function placesIn(source: Source): Promise<Map<string, Made>> {
  let found = known.get(source)
  if (!found) {
    found = find(source)
    known.set(source, found)
    found.catch(() => known.delete(source))
  }
  return found
}

async function find(source: Source): Promise<Map<string, Made>> {
  const places = new Map<string, Made>(), at = (key: string, made: Made) => { if (!places.has(key)) places.set(key, made) }
  const pages = await Promise.all(source.sizes.map(async (size, index) => ({ index, size, pieces: (await pageText(source, index, 0, false)).filter((p) => p.text && Math.abs(p.angle) < 1) })))
  // The references, by their numbers
  for (const ref of referencesIn(pages.map((p) => ({ pieces: p.pieces, height: p.size.height })))) {
    if (/^\d+$/.test(ref.label)) at(`cite ${ref.label}`, { index: ref.at.page, down: ref.at.down, x: null })
    // (and by its first author and year: "(Marrow et al., 2019)", see by-name.ts)
    for (const key of keysOf(ref)) at(key, { index: ref.at.page, down: ref.at.down, x: null })
  }
  // Captions, headings, formulas' numbers
  const sizes = pages.flatMap((p) => p.pieces.map((q) => q.size)).sort((a, b) => a - b), body = sizes[Math.floor(sizes.length / 2)] ?? 10
  for (const { index, size, pieces } of pages) {
    const lines = linesIn(pieces), down = (l: Line) => Math.max(0, (l.y - l.size * 1.2) / size.height)
    for (const l of lines) {
      const caption = /^(figure|fig\.?|table|tab\.?|algorithm|그림|표)\s*(\d+)\s*[:.|]/iu.exec(l.text)
      if (caption) { at(`${kindOf(caption[1]!)} ${caption[2]}`, { index, down: down(l), x: null }); continue }
      // (a heading: numbered, short, bigger or bold, and not a sentence)
      const heading = /^(\d+(?:\.\d+){0,2})\.?\s+\p{Lu}[^.!?]{1,80}$/u.exec(l.text)
      if (heading && (l.bold || l.size > body * 1.08) && l.text.length < 90) { at(`section ${heading[1]}`, { index, down: down(l), x: null }); continue }
      // (a formula's number: by itself at the end of its line, well apart from what's before it)
      const last = l.pieces.at(-1)!, number = /^\((\d+)\)$/.exec(last.text.trim()), before = l.pieces.at(-2)
      if (number && before && last.x - before.x - before.width > last.size * 2) at(`equation ${number[1]}`, { index, down: down(l), x: null })
    }
  }
  return places
}

// What a word read in doubt may have been: of the letters the reader saw at each place (its first choice and the others it nearly took), the ways of putting
// them together that are most like the words people write. Nothing is made up: only what was seen is chosen from.
import type { ReadWord } from '../pdf/ocr-words'

type Stats = { words: Map<string, number>; pairs: Map<string, number>; ones: Map<string, number>; all: number }
let known: Promise<Stats> | null = null

/** How often words are written, Korean and English (see models/README.md): each word, and each two letters that come one after the other */
export function statsFrom(list: Blob): Promise<Stats> {
  known ??= list.text().then((text) => {
    const words = new Map<string, number>(), pairs = new Map<string, number>(), ones = new Map<string, number>()
    let all = 0
    for (const line of text.split('\n')) {
      const [word, n] = line.split(' '), many = Number(n)
      if (!word || !many) continue
      const w = word.toLowerCase(), weight = Math.log1p(many)
      words.set(w, (words.get(w) ?? 0) + many)
      const marked = `^${w}$`
      for (let i = 0; i < marked.length; i++) {
        ones.set(marked[i]!, (ones.get(marked[i]!) ?? 0) + weight)
        all += weight
        if (i) pairs.set(marked.slice(i - 1, i + 1), (pairs.get(marked.slice(i - 1, i + 1)) ?? 0) + weight)
      }
    }
    return { words, pairs, ones, all }
  })
  return known
}

/** How like a word that's written it is (a log of how likely) */
function likeness({ words, pairs, ones, all }: Stats, text: string) {
  const bare = text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
  if (!bare) return 0
  const whole = words.get(bare)
  let sum = whole ? Math.log(whole) : 0
  const marked = `^${bare}$`
  for (let i = 1; i < marked.length; i++) {
    const a = marked[i - 1]!, b = marked[i]!, one = ones.get(b) ?? 0
    // (two that are never together: as often as the second is by itself, much less)
    sum += Math.log(((pairs.get(a + b) ?? 0) + 0.05 * (one / all) * 50 + 1e-4) / ((ones.get(a) ?? 0) + 50))
  }
  return sum / Math.sqrt(marked.length)
}

const MOST = 6, WAYS = 3
const same = (text: string) => text.replace(/[‐‑‒–—−]/g, '-').replace(/[·•ㆍ∙]/g, '·').replace(/[×✕]/g, 'x').replace(/[∗＊]/g, '*').replace(/[“”]/g, '"').replace(/[‘’]/g, "'")
/** Up to three it may have been instead, the likeliest first */
export function suggestions(stats: Stats, { text, alts }: Pick<ReadWord, 'text' | 'alts'>): string[] {
  if (!alts?.length || alts.length !== [...text].length) return []
  // (where it's least sure, what else there was; elsewhere, what it read)
  const places = alts.map((options, i) => ({ i, options: options.slice(0, WAYS), doubt: 1 - (options[0]?.[1] ?? 1) })), open = new Set(places.filter((p) => p.options.length > 1).sort((a, b) => b.doubt - a.doubt).slice(0, MOST).map((p) => p.i))
  let ways: { text: string; seen: number }[] = [{ text: '', seen: 0 }]
  for (const { i, options } of places) {
    const here = open.has(i) ? options : options.slice(0, 1)
    ways = ways.flatMap((w) => here.map(([c, p]) => ({ text: w.text + c, seen: w.seen + Math.log(Math.max(p, 1e-3)) })))
  }
  const scored = ways.map((w) => ({ text: w.text, score: w.seen + likeness(stats, w.text) })).sort((a, b) => b.score - a.score)
  // (in the order they're likely in: which it is, the one who looks tells. Not one that only has another dash or dot, which looks the same.)
  return scored.filter((w) => same(w.text) !== same(text)).map((w) => w.text).filter((w, k, all) => all.findIndex((o) => same(o) === same(w)) === k).slice(0, 3)
}

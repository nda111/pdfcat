// Reading the text in images: lines are found and read by two small networks (see ocr/lines.ts), in workers; their files come from this site (see vite.config.ts)
import { ocrFiles } from '../ocr/files'
import type { Found, OcrJob, Read, Way } from '../ocr/ocr.worker'
import type { Pixels, Point } from '../ocr/lines'
import { inOrder, type Line } from './layout'

/**
 * A word in an image: where its baseline starts and how big it is, in parts of the image's width and height, and how it's
 * turned (clockwise: 0, or 90 and 270 for text on its side). `line` tells the words of one line from the next; `space`:
 * there's one after it.
 */
export type Word = { text: string; x: number; y: number; width: number; size: number; turn: 0 | 90 | 270; line: number; space: boolean; /** how sure the engine is of its least sure letter (0 to 1) */ sure?: number; /** for one in doubt: each of its letters, how likely it is, and what else it might be */ alts?: [string, number][][] }
/** Less sure than that, it's pointed out to be looked at */
export const DOUBT = 0.8

type Answer = { id: number; error?: string; found?: Found[]; read?: Read[] }
const AT_ONCE = Math.max(1, Math.min(4, Math.floor((navigator.hardwareConcurrency || 2) / 2))), SOME = 4 // (lines given to one of them at a time)

/** The engine: so many workers as are of use, opened as they're needed. Called off, it's gone at once. */
function openEngine(signal: AbortSignal) {
  signal.throwIfAborted()
  type Asked = { resolve: (a: Answer) => void; reject: (e: unknown) => void }
  const all: { worker: Worker; asked: Map<number, Asked> }[] = []
  let last = 0
  const given = ocrFiles(signal)
  given.catch(() => {}) // (told where it's asked for)
  const ask = async (i: number, job: OcrJob extends infer J ? (J extends OcrJob ? Omit<J, 'id'> : never) : never, transfer: Transferable[] = []) => { const files = await given; return new Promise<Answer>((resolve, reject) => {
    signal.throwIfAborted()
    if (!all[i]) {
      const worker = new Worker(new URL('../ocr/ocr.worker.ts', import.meta.url), { type: 'module' }), asked = new Map<number, Asked>()
      worker.onmessage = ({ data }: MessageEvent<Answer>) => { const mine = asked.get(data.id); asked.delete(data.id); if (data.error) mine?.reject(new Error(data.error)); else mine?.resolve(data) }
      worker.onerror = (e) => { for (const { reject } of asked.values()) reject(new Error(e.message)); asked.clear() }
      all[i] = { worker, asked }
      worker.postMessage({ id: -1, files } satisfies OcrJob)
    }
    const id = ++last
    all[i]!.asked.set(id, { resolve, reject })
    all[i]!.worker.postMessage({ ...job, id }, transfer)
  }) }
  const end = () => { for (const { worker, asked } of all) { worker.terminate(); for (const { reject } of asked.values()) reject(signal.reason ?? new Error('closed')) } all.length = 0 }
  signal.addEventListener('abort', end)
  return {
    async find(picture: CanvasImageSource & ImageBitmapSource) { const bitmap = await createImageBitmap(picture); return (await ask(0, { find: bitmap }, [bitmap])).found! },
    async read(lines: Pixels[], progress: (done: number) => void = () => {}) {
      const out: Read[] = []
      // (long ones first: none is waited for at the end)
      const order = lines.map((_, i) => i).sort((a, b) => lines[b]!.width - lines[a]!.width)
      let done = 0
      await Promise.all(Array.from({ length: Math.min(AT_ONCE, Math.ceil(lines.length / 12)) }, async (_, k) => {
        while (order.length) {
          const mine = order.splice(0, SOME), { read } = await ask(k, { read: mine.map((i) => lines[i]!) })
          mine.forEach((i, n) => { out[i] = read![n]! })
          progress((done += mine.length) / lines.length)
        }
      }))
      return out
    },
    close() { signal.removeEventListener('abort', end); end() },
  }
}

/** Tells which of some drawings is the right way up: the one that can be read. Null: none clearly is. */
export function openTeller(signal: AbortSignal) {
  const engine = openEngine(signal)
  return {
    async tell(ways: HTMLCanvasElement[]): Promise<number | null> {
      const scores: number[] = []
      for (const way of ways) {
        // (some of its lines, the longest)
        const lines = (await engine.find(way)).flatMap((f) => (f.ways[0]!.way === 0 ? [f.ways[0]!.picture] : [])).sort((a, b) => b.width - a.width).slice(0, 10), read = await engine.read(lines)
        scores.push(read.reduce((sum, r) => sum + r.letters.reduce((n, l) => n + (/[\p{L}\p{N}]/u.test(l.text) && l.sure > 0.5 ? Math.max(0, r.sure - 0.6) : 0), 0), 0))
      }
      const best = Math.max(...scores), next = Math.max(0, ...scores.toSpliced(scores.indexOf(best), 1))
      return best > 2 && best > next * 1.6 ? scores.indexOf(best) : null
    },
    close: engine.close,
  }
}

/** Opens the engine, for as many images as there are: `read` each, then `close` it. Korean and English. */
export function openReader(signal: AbortSignal) {
  const engine = openEngine(signal)
  return {
    async read(image: Blob, progress: (done: number) => void): Promise<Word[]> {
      const bitmap = await createImageBitmap(image), by = Math.min(1, 4000 / Math.max(bitmap.width, bitmap.height)), width = Math.max(1, Math.round(bitmap.width * by)), height = Math.max(1, Math.round(bitmap.height * by))
      const canvas = new OffscreenCanvas(width, height), pen = canvas.getContext('2d')!
      pen.fillStyle = '#fff' // (what's see-through is paper)
      pen.fillRect(0, 0, width, height)
      pen.drawImage(bitmap, 0, 0, width, height)
      bitmap.close()
      const found = await engine.find(canvas), ways = found.flatMap((f) => f.ways.map((w) => ({ ...w, of: f })))
      progress(0.15)
      const read = await engine.read(ways.map((w) => w.picture), (done) => progress(0.15 + 0.85 * done)), words: Word[] = []
      found.forEach((f, line) => {
        // Each way it may be turned, the surest (upright, unless another is surer by far)
        const mine = ways.flatMap((w, i) => (w.of === f && read[i]!.letters.some((l) => l.text.trim()) ? [{ way: w, read: read[i]!, score: read[i]!.sure + (w.way === 0 ? 0.1 : 0) + Math.min(4, read[i]!.letters.length) * 0.02 }] : [])), best = mine.sort((a, b) => b.score - a.score)[0]
        if (best && best.read.sure >= (best.read.letters.length > 1 && !best.way.way ? 0.5 : 0.6)) words.push(...wordsOf(f, best.way, best.read, line, width, height))
      })
      progress(1)
      return arranged(words, width / height)
    },
    close: engine.close,
  }
}

const median = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0

/** A line's words: parted where a space was read, or is seen, and each from its first ink to its last */
function wordsOf({ quad: q }: Found, { way }: Way, { letters, ink }: Read, line: number, width: number, height: number): Word[] {
  const corner = ({ 0: 0, 90: 1, 270: 3, down: 0 } as const)[way], at = [0, 1, 2, 3].map((k) => q[(corner + k) % 4]!) as [Point, Point, Point, Point]
  if (way === 'down') {
    // (it's unseen: laid as if it were on its side, it's one piece of text that goes down)
    const x0 = Math.min(q[0][0], q[3][0]), x1 = Math.max(q[1][0], q[2][0]), y0 = Math.min(q[0][1], q[1][1]), y1 = Math.max(q[2][1], q[3][1])
    return [{ text: letters.map((l) => l.text).join('').replace(/\s+/g, ''), sure: Math.min(1, ...letters.map((l) => l.sure)), x: x0 / width, y: y0 / height, width: (y1 - y0) / height, size: (x1 - x0) / width, turn: 90, line, space: false }]
  }
  const long = Math.hypot(at[1][0] - at[0][0], at[1][1] - at[0][1]), high = Math.hypot(at[3][0] - at[0][0], at[3][1] - at[0][1]), shape = long / high
  // Where one letter ends and the next begins: the widest gap between their middles
  type Part = { text: string; from: number; to: number; sure: number; alts: [string, number][][] }
  const parts: Part[] = [], middle = (l: Read['letters'][number]) => (l.from + l.to) / 2, shown = letters.filter((l) => l.text.trim())
  const gaps = ink.across.slice(1).map((s, k) => [ink.across[k]![1], s[0]] as const)
  let now: Part = { text: '', from: 0, to: 1, sure: 1, alts: [] }
  shown.forEach((l, i) => {
    now.text += l.text
    now.sure = Math.min(now.sure, l.sure)
    for (const c of [...l.text]) now.alts.push([[c, Math.round(l.sure * 100) / 100], ...(l.alts ?? [])])
    const next = shown[i + 1]
    if (!next) return
    const a = middle(l), b = middle(next), between = letters.slice(letters.indexOf(l) + 1, letters.indexOf(next)), read = between.length > 0, at = read ? middle(between[0]!) : (a + b) / 2
    // (where the letters are is told only roughly: the gap near there that's widest for how near it is)
    const near = gaps.filter(([x, y]) => (y > a && x < b) || Math.abs((x + y) / 2 - at) * shape < 0.5).map((g) => ({ g, good: g[1] - g[0] - 0.6 * Math.abs((g[0] + g[1]) / 2 - at) })).sort((p, r) => r.good - p.good)[0], gap = near?.g
    if (!read && !(gap && (gap[1] - gap[0]) * shape > 0.6 && gap[0] < b && gap[1] > a && (gap[0] + gap[1]) / 2 > a && (gap[0] + gap[1]) / 2 < b && /[가-힣]/.test(l.text + next.text))) return
    now.to = gap ? gap[0] : (a + b) / 2
    parts.push(now)
    now = { text: '', from: gap ? gap[1] : (a + b) / 2, to: 1, sure: 1, alts: [] }
  })
  if (now.text) parts.push(now)
  const top = ink.top, bottom = ink.bottom, low = bottom - (bottom - top) * (/[gjpqy,;()[\]{}|]/.test(shown.map((l) => l.text).join('')) ? 0.2 : /[가-힣]/.test(shown.map((l) => l.text).join('')) ? 0.08 : 0)
  return parts.map((p, i) => {
    const inside = ink.across.filter(([a, b]) => b > p.from + 1e-4 && a < p.to - 1e-4), from = inside.length ? Math.max(p.from, inside[0]![0]) : p.from, to = inside.length ? Math.min(p.to, inside.at(-1)![1]) : p.to
    const x = at[0][0] + (at[1][0] - at[0][0]) * from + (at[3][0] - at[0][0]) * low, y = at[0][1] + (at[1][1] - at[0][1]) * from + (at[3][1] - at[0][1]) * low, size = high * (bottom - top), wide = Math.max(1, (to - from) * long)
    return { text: p.text, x: x / width, y: y / height, width: wide / (way ? height : width), size: size / (way ? width : height), turn: way, line, space: i < parts.length - 1, sure: p.sure, ...(p.sure < DOUBT && { alts: p.alts }) }
  })
}

/**
 * Words in the order they're read. The engine takes short columns side by side for lines that run across: such a line is
 * divided where it has a wide gap, and the pieces are put in order by their columns.
 */
function arranged(words: Word[], shape: number): Word[] {
  // (in units of the image's height, so that sizes and widths can be compared)
  const lines: (Line & { words: Word[] })[] = []
  for (const word of words.filter((w) => !w.turn)) {
    const x = word.x * shape, right = x + word.width * shape, last = lines.at(-1), before = last?.words.at(-1)
    const gap = last ? x - last.right : Infinity
    if (last && before!.line === word.line && gap < 2.2 * Math.max(word.size, last.size) && gap > -word.size) {
      before!.space = true
      last.words.push(word)
      last.right = right
      last.text += word.text
      last.size = Math.max(last.size, word.size)
    } else lines.push({ words: [word], runs: [], text: word.text, x, y: word.y, right, size: word.size, bold: false })
  }
  const unit = 1000 // (inOrder looks in steps of a few points)
  // (a page that's a little askew is put in order as if it were level; what's side by side is in a row, however its letters sit)
  const slopes = lines.flatMap((l) => { const [a, b] = [l.words[0]!, l.words.at(-1)!], far = (b.x - a.x) * shape; return far > 4 * l.size ? [(b.y - a.y) / far] : [] }), slope = slopes.length > 4 ? median(slopes) : 0, level = new Map(lines.map((l) => [l, l.y - slope * l.x])), rows = new Map<Line, number>()
  let row: { y: number; size: number } | null = null
  for (const l of [...lines].sort((a, b) => level.get(a)! - level.get(b)!)) {
    const y = level.get(l)!
    if (!row || y - row.y > 0.5 * Math.min(row.size, l.size)) row = { y, size: l.size }
    rows.set(l, row.y)
  }
  const placed = new Map(lines.map((l) => [{ ...l, x: l.x * unit, right: l.right * unit, y: rows.get(l)! * unit, size: l.size * unit }, l]))
  const sideways = words.filter((w) => w.turn)
  sideways.forEach((w, i) => { w.space = sideways[i + 1]?.line === w.line })
  const upright = inOrder([...placed.keys()]).flatMap((l, line) => placed.get(l as never)!.words.map((w) => ({ ...w, line })))
  return [...upright, ...sideways.map((w) => ({ ...w, line: w.line + lines.length }))]
}


// Reading the text in images (Tesseract, in a worker of its own; its files come from this site: see vite.config.ts)
import type { Worker as Tesseract } from 'tesseract.js'
import { encode } from './encode'
import { inOrder, type Line } from './layout'

/**
 * A word in an image: where its baseline starts and how big it is, in parts of the image's width and height, and how it's
 * turned (clockwise: 0, or 90 and 270 for text on its side). `line` tells the words of one line from the next; `space`:
 * there's one after it.
 */
export type Word = { text: string; x: number; y: number; width: number; size: number; turn: 0 | 90 | 270; line: number; space: boolean }

/** Opens the engine, for as many images as there are: `read` each, then `close` it. Korean and English. */
export async function openReader(signal: AbortSignal) {
  const { createWorker, OEM, PSM } = await import('tesseract.js')
  const asset = new URL('ocr/', document.baseURI).href
  let tell: (part: number) => void = () => {}
  const options = {
    workerPath: `${asset}worker.min.js`, workerBlobURL: false, corePath: asset, langPath: asset.replace(/\/$/, ''), gzip: true, cacheMethod: 'none' as const,
    logger: ({ status, progress }: { status: string; progress: number }) => { if (status === 'recognizing text') tell(progress) },
  }
  const worker = await createWorker(['kor', 'eng'], OEM.LSTM_ONLY, options)
  let downwards: Promise<Tesseract> | undefined // (for Korean written downwards: opened only if there's some)
  const end = () => Promise.all([worker.terminate(), downwards?.then((w) => w.terminate())])
  // (called off: a moment later, as the engine fails at an image it's just being given. Nothing new is asked of it.)
  const stop = () => void setTimeout(() => void end().catch(console.error), 500)
  signal.addEventListener('abort', stop)
  const aborted = new Promise<never>((_, reject) => {
    if (signal.aborted) reject(signal.reason)
    signal.addEventListener('abort', () => reject(signal.reason))
  })
  aborted.catch(() => {})

  /** One look at the image, with how the page is taken to be laid out */
  async function look(canvas: OffscreenCanvas, mode: string, least: number) {
    signal.throwIfAborted()
    await worker.setParameters({ tessedit_pageseg_mode: mode as never, user_defined_dpi: '300' })
    const image = await encode(canvas, 'image/png')
    signal.throwIfAborted()
    const { data } = await worker.recognize(image, {}, { blocks: true, text: false })
    const lines = (data.blocks ?? []).flatMap((b) => b.paragraphs).flatMap((p) => p.lines)
    return lines.map((l) => l.words.filter((w) => w.confidence >= least && w.text.trim()).map((w) => ({ ...w, baseline: l.baseline }))).filter((l) => l.length)
  }

  /**
   * The words in an image, read in a few looks, what was read being painted over each time: the page as it's laid out; then
   * those on their side, one way and the other; Korean written downwards; then words here and there (in figures).
   */
  async function read(image: Blob, progress: (done: number) => void): Promise<Word[]> {
    const bitmap = await createImageBitmap(image)
    const scale = Math.min(1, 4000 / Math.max(bitmap.width, bitmap.height))
    const width = Math.max(1, Math.round(bitmap.width * scale)), height = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = new OffscreenCanvas(width, height), context = canvas.getContext('2d', { willReadFrequently: true })!
    context.fillStyle = '#fff' // (what's see-through is paper)
    context.fillRect(0, 0, width, height)
    context.drawImage(bitmap, 0, 0, width, height)
    bitmap.close()

    const words: Word[] = []
    let line = 0
    type Read = Awaited<ReturnType<typeof look>>
    /** Keeps what was read; `turn`: the image was turned back by that for it */
    const take = (lines: Read, turn: Word['turn']) => {
      for (const l of lines) {
        line++
        for (const { text, bbox: b, baseline } of l) {
          const size = b.y1 - b.y0, along = baseline.x1 === baseline.x0 ? 0 : (baseline.y1 - baseline.y0) / (baseline.x1 - baseline.x0)
          const base = Math.min(b.y1, Math.max(b.y0 + size / 2, baseline.y0 + along * (b.x0 - baseline.x0)))
          // (from the turned image's places to the image's own)
          const [x, y] = turn === 90 ? [width - base, b.x0] : turn === 270 ? [base, height - b.x0] : [b.x0, base]
          const long = turn ? height : width, high = turn ? width : height
          words.push({ text, x: x / width, y: y / height, width: (b.x1 - b.x0) / long, size: size / high, turn, line, space: false })
          const [left, top, w, h] = turn === 90 ? [width - b.y1, b.x0, size, b.x1 - b.x0] : turn === 270 ? [b.y0, height - b.x1, size, b.x1 - b.x0] : [b.x0, b.y0, b.x1 - b.x0, size]
          context.fillRect(left - 2, top - 2, w + 4, h + 4)
        }
      }
    }
    /** How much of it is still dark, of 1 */
    const left = () => {
      const { data } = context.getImageData(0, 0, width, height)
      let dark = 0
      for (let i = 0; i < data.length; i += 16) if (data[i]! + data[i + 1]! + data[i + 2]! < 330) dark++
      return (dark * 16) / data.length
    }
    const pass = (from: number, to: number) => { tell = (part) => progress(from + (to - from) * part) }

    /** The box around a line */
    const around = (l: Read[number]) => ({
      x0: Math.min(...l.map((w) => w.bbox.x0)), y0: Math.min(...l.map((w) => w.bbox.y0)), x1: Math.max(...l.map((w) => w.bbox.x1)), y1: Math.max(...l.map((w) => w.bbox.y1)),
    })
    const letters = (l: Read[number]) => l.reduce((n, w) => n + w.text.trim().length, 0)
    // (the engine reads text on its side too, now and then, but says nothing of its side: a line higher than it's long is that)
    const upright = (l: Read[number]) => {
      const { x0, y0, x1, y1 } = around(l)
      return letters(l) < 2 || (y1 - y0 < 1.3 * (x1 - x0) && l.every((w) => w.text.trim().length < 3 || w.bbox.y1 - w.bbox.y0 < 1.3 * (w.bbox.x1 - w.bbox.x0)))
    }
    // (a letter or two by themselves are more often a piece of something else, of text on its side say: left till last, and
    // taken only if it's sure)
    const solid = (lines: Read, least: number) => lines.filter((l) => upright(l) && (letters(l) > 2 || l.every((w) => w.confidence >= least)))

    pass(0, 0.5)
    take(solid(await look(canvas, PSM.AUTO, 30), Infinity), 0)
    if (left() > 0.0004) {
      // Turned back one way and the other: upside down, text reads as something too, but less surely
      const found: { turn: 90 | 270; line: Read[number]; box: ReturnType<typeof around>; sure: number }[] = []
      for (const turn of [270, 90] as const) {
        pass(turn === 270 ? 0.5 : 0.65, turn === 270 ? 0.65 : 0.8)
        const turned = new OffscreenCanvas(height, width), c = turned.getContext('2d')!
        c.setTransform(...(turn === 90 ? [0, -1, 1, 0, 0, width] : [0, 1, -1, 0, height, 0]) as [number, number, number, number, number, number])
        c.drawImage(canvas, 0, 0)
        for (const l of (await look(turned, PSM.SPARSE_TEXT, 40)).filter(upright)) {
          const { x0, y0, x1, y1 } = around(l), n = letters(l), sure = l.reduce((sum, w) => sum + w.confidence * w.text.trim().length, 0) / n
          if (n < 3 || sure < 70) continue
          found.push({ turn, line: l, sure: sure + Math.min(10, n), box: turn === 90 ? { x0: width - y1, x1: width - y0, y0: x0, y1: x1 } : { x0: y0, x1: y1, y0: height - x1, y1: height - x0 } })
        }
      }
      const overlap = (a: typeof found[number]['box'], b: typeof a) => Math.min(a.x1, b.x1) > Math.max(a.x0, b.x0) && Math.min(a.y1, b.y1) > Math.max(a.y0, b.y0)
      const best = found.filter((f) => !found.some((g) => g.turn !== f.turn && g.sure > f.sure && overlap(f.box, g.box)))
      for (const turn of [270, 90] as const) take(best.filter((f) => f.turn === turn).map((f) => f.line), turn)
    }
    if (left() > 0.0004) {
      // Letters one under another, upright: Korean written downwards
      const usual = median(words.filter((w) => !w.turn).map((w) => w.size * height)) || height / 40
      for (const box of columns(context.getImageData(0, 0, width, height), usual)) {
        const pad = Math.round(usual / 3), w = box.x1 - box.x0 + 2 * pad, h = box.y1 - box.y0 + 2 * pad
        const strip = new OffscreenCanvas(w, h), c = strip.getContext('2d')!
        c.fillStyle = '#fff'
        c.fillRect(0, 0, w, h)
        c.drawImage(canvas, pad - box.x0, pad - box.y0)
        const reader = await (downwards ??= createWorker('kor_vert', OEM.LSTM_ONLY, options))
        signal.throwIfAborted()
        await reader.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK_VERT_TEXT, user_defined_dpi: '300' })
        const image = await encode(strip, 'image/png')
        signal.throwIfAborted()
        const { data } = await reader.recognize(image, {}, { text: true })
        const text = data.text.replace(/\s+/g, '')
        if (data.confidence < 55 || text.length < 3) continue
        // (it's unseen: laid as if it were on its side, it's one piece of text that goes down)
        words.push({ text, x: box.x0 / width, y: box.y0 / height, width: (box.y1 - box.y0) / height, size: (box.x1 - box.x0) / width, turn: 90, line: ++line, space: false })
        context.fillRect(box.x0 - 2, box.y0 - 2, box.x1 - box.x0 + 4, box.y1 - box.y0 + 4)
      }
    }
    if (left() > 0.0004) {
      pass(0.8, 1)
      take(solid(await look(canvas, PSM.SPARSE_TEXT, 60), 85), 0)
    }
    progress(1)
    return arranged(words, width / height)
  }

  return {
    read: (image: Blob, progress: (done: number) => void) => Promise.race([read(image, progress), aborted]),
    async close() {
      if (signal.aborted) return stop()
      signal.removeEventListener('abort', stop)
      await end()
    },
  }
}

/**
 * Words in the order they're read. The engine takes short columns side by side for lines that run across: such a line is
 * divided where it has a wide gap, and the pieces are put in order by their columns. And it parts Korean words from their
 * endings: there's a space only where one is seen.
 */
function arranged(words: Word[], shape: number): Word[] {
  // (in units of the image's height, so that sizes and widths can be compared)
  const lines: (Line & { words: Word[] })[] = []
  for (const word of words.filter((w) => !w.turn)) {
    const x = word.x * shape, right = x + word.width * shape, last = lines.at(-1), before = last?.words.at(-1)
    const gap = last ? x - last.right : Infinity
    if (last && before!.line === word.line && gap < 2.2 * Math.max(word.size, last.size) && gap > -word.size) {
      before!.space = gap > 0.14 * Math.max(word.size, last.size) || !/[가-힣]$/.test(before!.text)
      last.words.push(word)
      last.right = right
      last.text += word.text
      last.size = Math.max(last.size, word.size)
    } else lines.push({ words: [word], runs: [], text: word.text, x, y: word.y, right, size: word.size, bold: false })
  }
  const unit = 1000 // (inOrder looks in steps of a few points)
  const placed = new Map(lines.map((l) => [{ ...l, x: l.x * unit, right: l.right * unit, y: l.y * unit, size: l.size * unit }, l]))
  const sideways = words.filter((w) => w.turn)
  sideways.forEach((w, i) => { w.space = sideways[i + 1]?.line === w.line })
  const upright = inOrder([...placed.keys()]).flatMap((l, line) => placed.get(l as never)!.words.map((w) => ({ ...w, line })))
  return [...upright, ...sideways.map((w) => ({ ...w, line: w.line + lines.length }))]
}

const median = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0
type Box = { x0: number; y0: number; x1: number; y1: number }

/** Where dark spots about as big as letters (`letter`: how high those are, in px) stand one under another, at least three of them */
function columns({ data, width, height }: ImageData, letter: number): Box[] {
  // The spots, found in a coarser picture: an eighth of a letter to each of its dots, so a letter's strokes hang together
  const dot = Math.max(1, Math.round(letter / 8)), w = Math.ceil(width / dot), h = Math.ceil(height / dot)
  const dark = new Uint8Array(w * h)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4
    if (data[i]! + data[i + 1]! + data[i + 2]! < 400) dark[Math.floor(y / dot) * w + Math.floor(x / dot)] = 1
  }
  const spots: Box[] = []
  for (let start = 0; start < dark.length; start++) {
    if (!dark[start]) continue
    const box = { x0: w, y0: h, x1: 0, y1: 0 }, todo = [start]
    dark[start] = 0
    for (let at = todo.pop(); at !== undefined; at = todo.pop()) {
      const x = at % w, y = Math.floor(at / w)
      box.x0 = Math.min(box.x0, x)
      box.x1 = Math.max(box.x1, x + 1)
      box.y0 = Math.min(box.y0, y)
      box.y1 = Math.max(box.y1, y + 1)
      for (let ny = Math.max(0, y - 1); ny <= Math.min(h - 1, y + 1); ny++) for (let nx = Math.max(0, x - 2); nx <= Math.min(w - 1, x + 2); nx++) {
        if (!dark[ny * w + nx]) continue
        dark[ny * w + nx] = 0
        todo.push(ny * w + nx)
      }
    }
    spots.push({ x0: box.x0 * dot, y0: box.y0 * dot, x1: Math.min(width, box.x1 * dot), y1: Math.min(height, box.y1 * dot) })
  }
  const found: Box[] = []
  for (const s of spots.filter((s) => s.x1 - s.x0 < 2 * letter && s.x1 - s.x0 > 0.15 * letter).sort((a, b) => a.y0 - b.y0)) {
    const above = found.find((c) => Math.min(c.x1, s.x1) - Math.max(c.x0, s.x0) > 0.5 * Math.min(c.x1 - c.x0, s.x1 - s.x0) && s.y0 - c.y1 < letter && Math.max(c.x1, s.x1) - Math.min(c.x0, s.x0) < 2 * letter)
    if (above) Object.assign(above, { x0: Math.min(above.x0, s.x0), x1: Math.max(above.x1, s.x1), y1: Math.max(above.y1, s.y1) })
    else found.push({ ...s })
  }
  return found.filter((c) => c.y1 - c.y0 > 2.6 * (c.x1 - c.x0) && c.x1 - c.x0 > 0.5 * letter).slice(0, 40)
}

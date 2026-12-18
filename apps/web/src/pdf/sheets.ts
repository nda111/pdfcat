// Pages of writing (Word, PowerPoint, Excel, Markdown, HTML) as a PDF: laid out by the browser in a frame out of sight and divided
// into sheets of paper. Their text is written into the PDF letter by letter, in fonts that can be put there (see dress.ts). The
// rest is drawn finely, as a picture behind it; so is text no font of ours can write, with the same text over it, unseen.
import { encode as fileOf } from './encode'
import type { Sheet, SheetLink } from './images'
import { dress, type Dressed } from './dress'
import { typesetter, type Rect, type Run } from './letters'
import type { Word } from './ocr'
import { write } from './write'

/** What's on paper: an element as it is on one sheet, or one that runs on over as many as it takes (within the margins) */
export type Leaf = { element: HTMLElement; /** px */ width: number; height: number; /** top, right, bottom, left */ margins?: [number, number, number, number] }

/** Has the page's text written in fonts that can go into the PDF (`kerned`: letters that fit into each other are closer) */
export type Wear = (kerned?: boolean) => Promise<Dressed>

const FINE = 3 // (px drawn for one laid out: 288 to the inch)
const XHTML = 'http://www.w3.org/1999/xhtml'

const PAPER = `body { margin: 0; font: 11pt/1.6 system-ui, "Noto Sans KR", sans-serif; color: #222; overflow-wrap: anywhere }
pre, code { font-family: ui-monospace, monospace; font-size: .9em; white-space: pre-wrap } pre { background: #f5f5f5; padding: 1em; border-radius: 6px }
table { border-collapse: collapse } th, td { border: 1px solid #bbb; padding: .3em .6em } blockquote { margin-left: 0; padding-left: 1em; border-left: 3px solid #ccc; color: #555 }
img { max-width: 100% } h1, h2, h3 { line-height: 1.3 } body > :first-child { margin-top: 0 }`
export const A4 = { width: 794, height: 1123 } as const // (px, 96 to the inch)
const EDGE = 68 // (18 mm)

/** Nothing in the file is run, and nothing it refers to elsewhere is fetched */
const SEALED = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data: blob:">`

/** Markdown as a page. Emphasis as Korean is written, as askcat reads it too: CommonMark takes no mark for its end between a sign and a letter, and particles
 *  come with no space (**'안정감'**을 stayed as it was typed) */
async function markdown(text: string) {
  const [{ Marked }, { default: cjk }] = await Promise.all([import('marked'), import('marked-cjk-friendly')])
  return new Marked(cjk()).parse(text)
}

export async function fileToPdf(file: File, progress: (done: number) => void, signal: AbortSignal): Promise<Blob> {
  const frame = document.createElement('iframe')
  frame.setAttribute('sandbox', 'allow-same-origin') // (no scripts)
  frame.dataset.sheets = ''
  frame.tabIndex = -1
  frame.ariaHidden = 'true'
  const office = /\.(docx|pptx|xlsx)$/i.exec(file.name)?.[1]!?.toLowerCase()
  // (a web page is as wide as it was in its window, then made as small as the paper)
  const own = !office && (/\.html?$/i.test(file.name) || file.type === 'text/html') ? Number(/<meta name="pdfcat-page" content="(\d+)"/.exec(await file.slice(0, 2_000_000).text())?.[1] ?? 0) : 0, edge = own ? 38 : EDGE, inner = own || A4.width - 2 * EDGE
  frame.style.cssText = `position: fixed; right: 100%; top: 0; width: ${office ? 1600 : inner}px; height: ${office ? 1200 : A4.height - 2 * EDGE}px; border: 0; visibility: hidden`
  if (office) frame.srcdoc = `<!doctype html><meta charset="utf-8">${SEALED}<body>`
  else {
    const text = await file.text()
    frame.srcdoc = /\.html?$/i.test(file.name) || file.type === 'text/html'
      ? `<!doctype html>${SEALED}${text}` : `<!doctype html><meta charset="utf-8">${SEALED}<style>${PAPER}</style>${await markdown(text)}`
  }
  try {
    await new Promise((loaded) => {
      frame.onload = loaded
      document.body.append(frame)
    })
    signal.throwIfAborted()
    const page = frame.contentDocument!
    // (each is dressed once it's all there, before anything is measured)
    let leaves: Leaf[], dressed: Dressed | undefined
    const wear: Wear = async (kerned = false) => (dressed = await dress(page, kerned))
    if (office === 'docx') leaves = await (await import('./office')).drawDocx(file, page, wear)
    else if (office === 'pptx') leaves = await (await import('./office')).drawPptx(file, page, wear)
    else if (office === 'xlsx') leaves = await (await import('./xlsx')).drawXlsx(file, page, wear)
    else {
      await wear(true)
      leaves = [{ element: page.body, ...A4, margins: [edge, edge, edge, edge] }]
    }
    await page.fonts.ready
    await Promise.all([...page.images].map((image) => there(image).catch(() => {}))) // (one that's missing is left out)
    const sheets: Sheet[] = []
    for (const [i, leaf] of leaves.entries()) {
      signal.throwIfAborted()
      await draw(page, leaf, dressed!, sheets, signal, (part) => progress((0.9 * (i + part)) / leaves.length))
    }
    if (!sheets.length) throw new Error('nothing in it')
    return await write({ blobs: [], sheets, fonts: dressed!.faces.map(({ name, bytes, letters: { widths, ascent, descent, box } }) => ({ name, bytes, widths, ascent, descent, box })) })
  } finally {
    frame.remove()
  }
}

async function draw(page: Document, { element, width, height, margins = [0, 0, 0, 0] }: Leaf, dressed: Dressed, sheets: Sheet[], signal: AbortSignal, progress: (done: number) => void) {
  const whole = element === page.body, box = (whole ? page.documentElement : element).getBoundingClientRect()
  const [top, right, bottom, left] = margins, inner = { width: width - left - right, height: height - top - bottom }
  // (wider than the paper, it's made smaller: as printing does)
  const wide = Math.max(1, Math.ceil(whole ? Math.max(box.width, page.documentElement.scrollWidth) : Math.max(box.width, margins.some(Boolean) ? element.scrollWidth : 0)))
  const high = Math.max(1, Math.ceil(whole ? Math.max(box.height, page.documentElement.scrollHeight > page.documentElement.clientHeight ? page.documentElement.scrollHeight : 0) : Math.max(box.height, margins.some(Boolean) ? element.scrollHeight : 0)))
  const shrink = Math.min(1, inner.width / wide), room = inner.height / shrink
  const cuts = margins.some(Boolean) || high > height * 1.03 ? breaks(page, element, box, high, room) : [0, height]
  const { words, links } = textOf(page, element, box, dressed)
  const picture = await pictureOf(page, element, wide, high), without = await pictureOf(page, element, wide, high, words.filter((w) => w.runs))
  for (let i = 0; i + 1 < cuts.length; i++) {
    signal.throwIfAborted()
    const from = cuts[i]!, to = cuts[i + 1]!, tall = Math.min(to, high) - from
    const drawn = (what: HTMLImageElement, fine: number) => {
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(width * fine)
      canvas.height = Math.round(height * fine)
      const context = canvas.getContext('2d', { willReadFrequently: true })!
      context.fillStyle = '#fff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.scale(fine, fine)
      if (tall > 0) context.drawImage(what, 0, from, wide, tall, left, top, wide * shrink, tall * shrink)
      return canvas
    }
    const put = (r: Rect) => ({ x: left + r.x * shrink, y: top + (r.y - from) * shrink, w: r.w * shrink, h: r.h * shrink })
    const on = (r: Rect) => r.y + r.h / 2 >= from && r.y + r.h / 2 < to
    // Text that makes no difference isn't seen (something lies over it, or it's as white as the paper): it isn't drawn then
    const here = words.filter((w) => on(w.at)), seen = here.some((w) => w.runs) ? differs(drawn(picture, 1), drawn(without, 1)) : () => false
    const text = here.filter((w) => w.runs && seen(put(w.at), w.runs[0]!.color)), unseen = here.filter((w) => !text.includes(w))
    sheets.push({
      image: await cropped(drawn(without, FINE)), width: width * 0.75, height: height * 0.75, text: joined(text.flatMap((w) => w.runs!), { by: 0.75 * shrink, x: 0.75 * left, y: 0.75 * (top - from * shrink) }, dressed),
      words: unseen.flatMap(({ at, text, turn, space }, line): Word[] => {
        const { x, y, w, h } = put(at)
        if (turn === null) return []
        // (where letters stand in their line: a fifth of it is below them)
        return [turn === 90 ? { text, turn, space, line, x: (x + w * 0.2) / width, y: y / height, width: h / height, size: (w * 0.85) / width }
          : turn === 270 ? { text, turn, space, line, x: (x + w * 0.8) / width, y: (y + h) / height, width: h / height, size: (w * 0.85) / width }
            : { text, turn, space, line, x: x / width, y: (y + h * 0.8) / height, width: w / width, size: (h * 0.85) / height }]
      }),
      links: links.filter((l) => on(l.at)).map(({ at, url }): SheetLink => {
        const { x, y, w, h } = put(at)
        return { url, x: x * 0.75, y: y * 0.75, width: w * 0.75, height: h * 0.75 }
      }),
    })
    progress((i + 1) / (cuts.length - 1))
  }
}

const pixels = (canvas: HTMLCanvasElement) => canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data

/** Tells whether something of a colour is on a sheet as drawn but not on it as drawn without text */
function differs(a: HTMLCanvasElement, b: HTMLCanvasElement) {
  const [text, bare] = [pixels(a), pixels(b)], { width, height } = a
  return ({ x, y, w, h }: Rect, color: Run['color']) => {
    const right = Math.min(width, Math.ceil(x + w))
    let found = 0
    for (let row = Math.max(0, Math.floor(y)); row < Math.min(height, y + h); row++) for (let i = 4 * (row * width + Math.max(0, Math.floor(x))), end = 4 * (row * width + right); i < end; i += 4) {
      // (a pixel goes from what's behind towards the colour, as far as a letter covers it: other text over it would be of another)
      let along = 0, way = 0, off = 0
      for (let k = 0; k < 3; k++) {
        const change = text[i + k]! - bare[i + k]!, to = 255 * color[k]! - bare[i + k]!
        along += change * to
        way += to * to
      }
      if (along <= 0.12 * way || way < 12) continue
      for (let k = 0; k < 3; k++) off = Math.max(off, Math.abs(text[i + k]! - bare[i + k]! - (along / way) * (255 * color[k]! - bare[i + k]!)))
      if (off < 24 && ++found > 1) return true
    }
    return false
  }
}

/** What's on a sheet that isn't white, and where; nothing if it's all white */
async function cropped(canvas: HTMLCanvasElement): Promise<Sheet['image']> {
  const { width, height } = canvas, all = new Uint32Array(pixels(canvas).buffer), white = (i: number) => all[i] === 0xffffffff
  const blank = (row: number) => {
    for (let i = row * width; i < (row + 1) * width; i++) if (!white(i)) return false
    return true
  }
  let top = 0, bottom = height, left = width, right = 0
  while (top < bottom && blank(top)) top++
  while (bottom > top && blank(bottom - 1)) bottom--
  if (top === bottom) return undefined
  for (let row = top; row < bottom; row++) {
    for (let x = 0; x < left; x++) if (!white(row * width + x)) left = x
    for (let x = width - 1; x >= right; x--) if (!white(row * width + x)) right = x + 1
  }
  const part = document.createElement('canvas')
  part.width = right - left
  part.height = bottom - top
  part.getContext('2d')!.drawImage(canvas, -left, -top)
  const pt = 0.75 / FINE
  return { file: await encode(part), x: left * pt, y: top * pt, width: part.width * pt, height: part.height * pt }
}

/** The runs as they are on a sheet (pt), those that go on in the same line as one, with the spaces between them */
function joined(runs: Run[], { by, x, y }: { by: number; x: number; y: number }, { faces }: Dressed): Run[] {
  const out: Run[] = []
  runs.forEach((run, i) => {
    const next = runs[i + 1], [a, b, c, d, e, f] = run.matrix, size = Math.hypot(a, b), along = (r: Run) => ((r.matrix[4] - e) * a + (r.matrix[5] - f) * b) / (size * size), aside = (r: Run) => ((r.matrix[4] - e) * b - (r.matrix[5] - f) * a) / (size * size)
    const space = run.space === 'open' ? !next || Math.abs(aside(next)) > 0.6 || Math.abs(along(next) - run.end) > 0.12 : run.space
    const glyphs = [...run.glyphs], blank = faces[run.face]!.letters.glyphs.get(32)
    let end = run.end
    if (space && blank !== undefined) {
      glyphs.push({ glyph: blank, text: ' ', at: end })
      end += faces[run.face]!.letters.widths[blank]!
    }
    const last = out.at(-1), same = (p: number, q: number) => Math.abs(p - q) < 1e-4
    const mine: Run = { ...run, glyphs, end, space: false, matrix: [a * by, b * by, c * by, d * by, x + e * by, y + f * by], clip: run.clip && { x: x + run.clip.x * by, y: y + run.clip.y * by, w: run.clip.w * by, h: run.clip.h * by } }
    if (last && !last.clip && !run.clip && last.face === run.face && last.alpha === run.alpha && last.color.every((v, k) => v === run.color[k]) && [0, 1, 2, 3].every((k) => same(last.matrix[k]!, mine.matrix[k]!))) {
      const [la, lb, , , le, lf] = last.matrix, long = la * la + lb * lb, on = ((mine.matrix[4] - le) * la + (mine.matrix[5] - lf) * lb) / long, off = ((mine.matrix[4] - le) * lb - (mine.matrix[5] - lf) * la) / long
      if (Math.abs(off) < 0.002 && on > last.end - 0.4 && on < last.end + 1.5) {
        for (const g of mine.glyphs) last.glyphs.push({ ...g, at: g.at + on })
        last.end = on + mine.end
        return
      }
    }
    out.push(mine)
  })
  return out
}

/** PNG is best for letters, but too big for photographs */
async function encode(canvas: HTMLCanvasElement): Promise<Blob> {
  const as = (type: string, quality?: number) => fileOf(canvas, type, quality)
  const png = await as('image/png')
  if (png.size < 1.2e6) return png
  const jpeg = await as('image/jpeg', 0.92)
  return jpeg.size < png.size * 0.6 ? jpeg : png
}

/** Where the sheets end: never through a line, a picture or a table's row, nor right after a heading */
function breaks(page: Document, element: HTMLElement, box: DOMRect, high: number, room: number): number[] {
  const view = page.defaultView!, solid: [number, number][] = [], forced: number[] = []
  const add = (from: number, to: number) => { if (to > from && to - from < room * 0.9) solid.push([from - box.top, to - box.top]) }
  const walk = page.createTreeWalker(element, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT), range = page.createRange()
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    if (node.nodeType === Node.TEXT_NODE) {
      if (!node.nodeValue!.trim()) continue
      range.selectNodeContents(node)
      for (const r of range.getClientRects()) add(r.top, r.bottom)
      continue
    }
    const e = node as HTMLElement
    if (/^(style|script|head)$/i.test(e.tagName)) continue
    const look = view.getComputedStyle(e), r = e.getBoundingClientRect()
    if (/^(page|always|left|right)$/.test(look.breakBefore)) forced.push(r.top - box.top)
    if (/^(page|always|left|right)$/.test(look.breakAfter)) forced.push(r.bottom - box.top)
    if (/^(tr|pre)$/i.test(e.tagName) || look.breakInside.startsWith('avoid')) add(r.top, r.bottom)
    else if (/^(img|svg|canvas|video)$/i.test(e.tagName)) add(r.top - 1, r.bottom + 1) // (with all of its edge)
    if (/^h[1-6]$/i.test(e.tagName) || look.breakAfter === 'avoid') add(r.top, r.bottom + 48)
  }
  const cuts = [0]
  while (cuts.at(-1)! < high - 2) {
    const from = cuts.at(-1)!, next = forced.filter((y) => y > from + 2 && y < high - 2 && y <= from + room).sort((a, b) => a - b)[0]
    if (next !== undefined) {
      cuts.push(next)
      continue
    }
    let to = from + room
    if (to < high) {
      const crossing = solid.filter(([a, b]) => b > from && a < to)
      for (let moved = true; moved; ) {
        moved = false
        for (const [a, b] of crossing) if (a < to - 0.5 && b > to + 0.5) {
          to = a
          moved = true
        }
      }
      if (to < from + room * 0.1) to = from + room
    }
    cuts.push(Math.min(to, Math.max(high, from + 1)))
  }
  return cuts.length > 1 ? cuts : [0, high]
}

/** The element as an image of lines and letters, which is drawn sharp at any size; `without` some of its text */
async function pictureOf(page: Document, element: HTMLElement, width: number, height: number, without: { node: Text; from: number; to: number }[] = []): Promise<HTMLImageElement> {
  const copy = element.cloneNode(true) as HTMLElement
  if (without.length) {
    const gone = new Map<Node, { from: number; to: number }[]>()
    for (const w of without) gone.set(w.node, [...(gone.get(w.node) ?? []), w])
    const walks = [element, copy].map((root) => page.createTreeWalker(root, NodeFilter.SHOW_TEXT)), twins: [Text, { from: number; to: number }[]][] = []
    for (let node = walks[0]!.nextNode(), twin = walks[1]!.nextNode(); node && twin; node = walks[0]!.nextNode(), twin = walks[1]!.nextNode()) if (gone.has(node)) twins.push([twin as Text, gone.get(node)!])
    for (const [twin, parts] of twins) {
      const holder = twin.parentElement!, text = twin.data
      if (holder.namespaceURI === 'http://www.w3.org/2000/svg') {
        holder.style.setProperty('fill-opacity', '0', 'important')
        continue
      }
      // (what's between two words that go may go with them)
      const ranges: [number, number][] = []
      for (const { from, to } of [...parts].sort((a, b) => a.from - b.from)) {
        const last = ranges.at(-1)
        if (last && !text.slice(last[1], from).trim()) last[1] = to
        else ranges.push([from, to])
      }
      let rest = twin
      for (const [from, to] of ranges.reverse()) {
        rest.splitText(to)
        const part = rest.splitText(from), clear = page.createElement('pdfcat-clear')
        clear.style.cssText = 'all: unset; -webkit-text-fill-color: transparent'
        part.replaceWith(clear)
        clear.append(part)
      }
    }
  }
  // (links aren't links in an image: they'd lose their colour and line)
  const links = element.querySelectorAll<HTMLElement>('a[href]'), copies = copy.querySelectorAll<HTMLElement>('a[href]')
  links.forEach((a, i) => {
    const { color, textDecoration } = page.defaultView!.getComputedStyle(a)
    Object.assign(copies[i]!.style, { color, textDecoration })
  })
  // what isn't written in the element itself: canvases' drawings, and files of this page
  const canvases = element.querySelectorAll('canvas')
  copy.querySelectorAll('canvas').forEach((c, i) => {
    const image = page.createElement('img')
    image.src = canvases[i]!.toDataURL()
    image.style.cssText = c.style.cssText
    c.replaceWith(image)
  })
  for (const gone of copy.querySelectorAll('script, iframe, object, embed, link, meta, noscript')) gone.remove()
  // the element alone, within what it's within (its styles may tell by that)
  let root = copy
  for (let up = element.parentElement; up; up = up.parentElement) {
    const around = up.cloneNode(false) as HTMLElement
    if (up === page.documentElement) {
      const styles = around.appendChild(page.createElement('head')).appendChild(page.createElement('style'))
      styles.textContent = [...page.querySelectorAll('style')].filter((s) => element === page.body || !element.contains(s)).map((s) => s.textContent).join('\n')
    }
    around.append(root)
    root = around
  }
  if (element === page.body) for (const style of copy.querySelectorAll('style')) style.remove() // (in the head by now)
  root.setAttribute('xmlns', XHTML)
  root.style.overflow = 'hidden'
  let text = new XMLSerializer().serializeToString(root).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, '')
  for (const url of new Set(text.match(/blob:[^"')\s&]+/g))) text = text.replaceAll(url, await dataUrl(url))
  const image = new Image()
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject x="0" y="0" width="${width}" height="${height}">${text}</foreignObject></svg>`)}`
  await there(image)
  return image
}

/** Once a picture can be drawn. (Not decode(): in a window that isn't seen, that takes its time.) */
const there = (image: HTMLImageElement) => new Promise<void>((resolve, reject) => {
  if (image.complete) return image.naturalWidth ? resolve() : reject(new Error('no picture'))
  image.addEventListener('load', () => resolve())
  image.addEventListener('error', () => reject(new Error('no picture')))
})

async function dataUrl(url: string): Promise<string> {
  const blob = await fetch(url).then((r) => r.blob()).catch(() => null)
  if (!blob) return 'data:,'
  return new Promise((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.readAsDataURL(blob)
  })
}

/** The words in an element and its links, from its top left */
function textOf(page: Document, element: HTMLElement, box: DOMRect, dressed: Dressed) {
  const view = page.defaultView!, words: { text: string; at: Rect; /** null: aslant */ turn: Word['turn'] | null; space: boolean; node: Text; from: number; to: number; /** its letters, if they can be drawn as such */ runs: Run[] | null }[] = [], place = typesetter(page, element, box, dressed)
  const at = (r: DOMRect): Rect => ({ x: r.left - box.left, y: r.top - box.top, w: r.width, h: r.height })
  /** How an element lies on the sheet; null: aslant */
  const turns = new Map<Element, Word['turn'] | null>()
  const turnOf = (e: Element): Word['turn'] | null => {
    if (turns.has(e)) return turns.get(e)!
    let angle = view.getComputedStyle(e).writingMode.startsWith('vertical') ? 90 : 0
    for (let up: Element | null = e; up && up !== element; up = up.parentElement) {
      const { transform, rotate } = view.getComputedStyle(up)
      if (transform !== 'none') {
        const m = new DOMMatrix(transform)
        angle += (Math.atan2(m.b, m.a) * 180) / Math.PI
      }
      if (rotate !== 'none') angle += parseFloat(rotate) || 0
    }
    const near = (((Math.round(angle / 90) * 90) % 360) + 360) % 360
    const turn = Math.abs(angle - Math.round(angle / 90) * 90) > 8 || near === 180 ? null : (near as Word['turn'])
    turns.set(e, turn)
    return turn
  }
  const walk = page.createTreeWalker(element, NodeFilter.SHOW_TEXT), range = page.createRange()
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const text = node.nodeValue!, holder = node.parentElement!
    if (!text.trim() || holder.closest('style, script, title')) continue
    const turn = turnOf(holder)
    const rectOf = (from: number, to: number) => {
      range.setStart(node!, from)
      range.setEnd(node!, to)
      return [...range.getClientRects()].filter((r) => r.width > 0.1 && r.height > 0.1)
    }
    for (const found of text.matchAll(/\S+/g)) {
      const start = found.index, end = start + found[0].length, rects = rectOf(start, end)
      if (!rects.length) continue
      // (a word may go on in the next line: Korean ones often do)
      const parts: { from: number; to: number; r: DOMRect }[] = []
      if (rects.length === 1) parts.push({ from: start, to: end, r: rects[0]! })
      else for (let i = start; i < end; i++) {
        const [r] = rectOf(i, i + 1), last = parts.at(-1)
        if (!r) continue
        if (last && Math.abs(turn ? r.left - last.r.left : r.top - last.r.top) < 2) {
          last.to = i + 1
          last.r = new DOMRect(Math.min(last.r.left, r.left), Math.min(last.r.top, r.top), Math.max(last.r.right, r.right) - Math.min(last.r.left, r.left), Math.max(last.r.bottom, r.bottom) - Math.min(last.r.top, r.top))
        } else parts.push({ from: i, to: i + 1, r })
      }
      for (const p of parts) {
        const runs = place(node as Text, p.from, p.to, p.r), last = runs?.at(-1)
        if (last) last.space = p.to === end ? (end < text.length ? /\s/.test(text[end]!) : 'open') : false
        words.push({ text: text.slice(p.from, p.to), at: at(p.r), turn, space: p.to === end && /\s/.test(text[end] ?? ' '), node: node as Text, from: p.from, to: p.to, runs })
      }
    }
  }
  const links = [...element.querySelectorAll<HTMLAnchorElement>('a[href]')].flatMap((a) => (/^(https?|mailto):/i.test(a.href) && !a.getAttribute('href')!.startsWith('#') ? [...a.getClientRects()].map((r) => ({ url: a.href, at: at(r) })) : []))
  return { words, links }
}

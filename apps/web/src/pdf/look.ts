// How text looks: in another program's fonts, and in which colour; and what's drawn besides it, seen in a picture of the page
import type { Box } from './shapes'

/** A font there is on most computers that's like the page's own (which is only the letters it needs, if it's there at all) */
export function fontFor(name: string, text = ''): string {
  const serif = /times|roman|nimbusrom|serif(?!-?sans)|cmr|cmb|cmti|cmcsc|cmmi|cmsy|cmex|cmbx|msbm|msam|eufm|rsfs|lmroman|garamond|georgia|palatino|minion|batang|myeongjo|myungjo|song|ming/i.test(name) && !/sans/i.test(name)
  if (/[가-힣]/.test(text)) return serif ? '바탕' : '맑은 고딕'
  if (/mono|nimbusmon|courier|consol|cmtt|typewriter|code/i.test(name)) return 'Courier New'
  return /calibri/i.test(name) ? 'Calibri' : serif ? 'Times New Roman' : 'Arial'
}

/** Tells what colour text is, from the page drawn with it and without: where they differ most; null if they don't (it isn't seen) */
export function inks(whole: HTMLCanvasElement, bare: HTMLCanvasElement, scale: number) {
  const { width, height } = whole, [a, b] = [whole, bare].map((c) => c.getContext('2d')!.getImageData(0, 0, width, height).data) as [Uint8ClampedArray, Uint8ClampedArray]
  return (box: { x: number; y: number; w: number; h: number }): string | null => {
    const x0 = Math.max(0, Math.floor(box.x * scale)), y0 = Math.max(0, Math.floor(box.y * scale)), x1 = Math.min(width, Math.ceil((box.x + Math.min(box.w, 300)) * scale)), y1 = Math.min(height, Math.ceil((box.y + Math.min(box.h, 60)) * scale))
    let most = 0, at = -1
    for (let y = y0; y < y1; y++) for (let i = (y * width + x0) * 4, end = (y * width + x1) * 4; i < end; i += 4) {
      const differs = Math.abs(a[i]! - b[i]!) + Math.abs(a[i + 1]! - b[i + 1]!) + Math.abs(a[i + 2]! - b[i + 2]!)
      if (differs > most) [most, at] = [differs, i]
    }
    return most < 60 ? null : [a[at]!, a[at + 1]!, a[at + 2]!].map((v) => v.toString(16).padStart(2, '0')).join('')
  }
}

let ruler: CanvasRenderingContext2D | undefined
/** How wide text is in one of those fonts (in what `size` is in), as far as this computer has it */
export function widthIn(font: string, size: number, text: string, { bold = false, italic = false } = {}) {
  ruler ??= Object.assign(document.createElement('canvas').getContext('2d')!, { fontKerning: 'none', textRendering: 'optimizeSpeed' }) // (letter by letter, as Office sets them: no pairs closer together, none drawn as one)
  ruler.font = `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}100px "${font}", ${font === '바탕' || font.startsWith('Times') ? 'serif' : font.startsWith('Courier') ? 'monospace' : 'sans-serif'}`
  return (ruler.measureText(text).width * size) / 100
}

/** How light what's drawn at a place is, 0 to 255 */
const lightness = (data: Uint8ClampedArray, i: number) => 0.3 * data[i]! + 0.59 * data[i + 1]! + 0.11 * data[i + 2]!

/** What there is of something in a picture of the page: without the empty paper around it (part of a drawing that isn't seen, say); null: nothing */
export function seenOf(canvas: HTMLCanvasElement, scale: number) {
  const { width, height } = canvas, { data } = canvas.getContext('2d')!.getImageData(0, 0, width, height)
  return (b: Box): Box | null => {
    const x0 = Math.max(0, Math.floor(b.x0 * scale)), y0 = Math.max(0, Math.floor(b.y0 * scale)), x1 = Math.min(width, Math.ceil(b.x1 * scale)), y1 = Math.min(height, Math.ceil(b.y1 * scale))
    const row = (y: number, from: number, to: number) => { for (let x = from; x < to; x++) if (lightness(data, (y * width + x) * 4) < 252) return true; return false }
    const column = (x: number, from: number, to: number) => { for (let y = from; y < to; y++) if (lightness(data, (y * width + x) * 4) < 252) return true; return false }
    let [left, top, right, bottom] = [x0, y0, x1, y1]
    while (top < bottom && !row(top, x0, x1)) top++
    if (top >= bottom) return null
    while (!row(bottom - 1, x0, x1)) bottom--
    while (!column(left, top, bottom)) left++
    while (!column(right - 1, top, bottom)) right--
    return { x0: Math.max(b.x0, left / scale), y0: Math.max(b.y0, top / scale), x1: Math.min(b.x1, right / scale), y1: Math.min(b.y1, bottom / scale) }
  }
}

/** What's drawn on a page that's one picture (a scan), besides the words read in it: straight lines, what's bigger than letters, and small bits: parts of a drawing, if they're by one (pt) */
export function drawnOn(canvas: HTMLCanvasElement, scale: number, words: Box[]): { rules: Box[]; art: Box[]; bits: Box[] } {
  // (on a grid of points: lines a little aslant, or with gaps, hang together)
  const { width, height } = canvas, { data } = canvas.getContext('2d')!.getImageData(0, 0, width, height), w = Math.ceil(width / scale), h = Math.ceil(height / scale)
  const light: number[] = []
  for (let i = 0; i < data.length; i += 4 * 997) light.push(lightness(data, i))
  const ink = light.sort((a, b) => a - b)[light.length >> 1]! - 60, dark = new Uint8Array(w * h)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (lightness(data, (y * width + x) * 4) < ink) dark[Math.floor(y / scale) * w + Math.floor(x / scale)] = 1
  for (const b of words) for (let y = Math.max(0, Math.floor(b.y0 - 1.5)); y < Math.min(h, b.y1 + 1.5); y++) for (let x = Math.max(0, Math.floor(b.x0 - 1.5)); x < Math.min(w, b.x1 + 1.5); x++) dark[y * w + x] = 0

  const rules: Box[] = [], art: Box[] = [], bits: Box[] = []
  /** Lines along one way (`on`: to the next dot along it, `off`: to the one beside it), taken out of the picture */
  const lines = (along: number, beside: number, on: number, off: number, least: number, put: (from: number, to: number, at: number) => Box) => {
    const taken: number[] = []
    for (let n = 3; n < beside - 3; n++) for (let from = 0; from < along; from++) {
      const at = (i: number, by = 0) => dark[(n + by) * off + i * on]
      if (!at(from)) continue
      let to = from
      while (to < along && (at(to) || at(to + 1))) to++
      let thick = 0
      for (let i = from; i < to; i++) if (at(i, -3) && at(i, 3)) thick++
      if (to - from >= least && thick < 0.2 * (to - from)) {
        rules.push(put(from, to, n))
        for (let i = from; i < to; i++) taken.push(n * off + i * on)
      }
      from = to
    }
    for (const i of taken) dark[i] = 0
  }
  lines(w, h, 1, w, 40, (from, to, at) => ({ x0: from, x1: to, y0: at + 0.25, y1: at + 0.75 }))
  lines(h, w, w, 1, 24, (from, to, at) => ({ x0: at + 0.25, x1: at + 0.75, y0: from, y1: to }))

  for (let start = 0; start < dark.length; start++) {
    if (!dark[start]) continue
    const b: Box = { x0: w, y0: h, x1: 0, y1: 0 }, todo = [start]
    dark[start] = 0
    for (let at = todo.pop(); at !== undefined; at = todo.pop()) {
      const x = at % w, y = Math.floor(at / w)
      Object.assign(b, { x0: Math.min(b.x0, x), x1: Math.max(b.x1, x + 1), y0: Math.min(b.y0, y), y1: Math.max(b.y1, y + 1) })
      for (let ny = Math.max(0, y - 2); ny <= Math.min(h - 1, y + 2); ny++) for (let nx = Math.max(0, x - 2); nx <= Math.min(w - 1, x + 2); nx++) if (dark[ny * w + nx]) {
        dark[ny * w + nx] = 0
        todo.push(ny * w + nx)
      }
    }
    // (letters not read are small; what's narrow along the page's edge is the scanner's shadow)
    const wide = b.x1 - b.x0, high = b.y1 - b.y0, shadow = (b.x0 < 3 || b.y0 < 3 || b.x1 > w - 3 || b.y1 > h - 3) && Math.min(wide, high) < 20
    if (shadow) continue
    if ((wide >= 16 && high >= 16) || (Math.max(wide, high) >= 30 && Math.min(wide, high) >= 5)) art.push(b)
    else if (Math.max(wide, high) >= 3 && bits.length < 4000) bits.push(b)
  }
  return { rules, art, bits }
}

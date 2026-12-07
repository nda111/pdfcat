// Pages as PowerPoint slides that can be worked on: paragraphs in text boxes, lines and shapes as shapes, and only what's
// neither (photographs, shadings) as a picture behind them. Or each page as one picture, just as it looks.
import type { Page } from '../documents'
import { blocksOf, type Line } from './layout'
import { drawPage, getPage, getSource, pageText, type TextPiece } from './source'
import { shapesOf, type Shape } from './shapes'

const DPI = 150

export async function toPptx(pages: Page[], editable: boolean, progress: (done: number) => void, signal: AbortSignal): Promise<Blob> {
  const { default: PptxGenJS } = await import('pptxgenjs')
  const deck = new PptxGenJS()
  const shown = (page: Page) => {
    const { width, height } = getSource(page.sourceId)!.sizes[page.index]!
    return page.rotation % 180 ? { width: height, height: width } : { width, height }
  }
  // (all slides are one size: the first page's; others are fitted into it)
  const first = shown(pages[0]!), shrink = Math.min(1, (56 * 72) / Math.max(first.width, first.height))
  const slideWidth = (first.width * shrink) / 72, slideHeight = (first.height * shrink) / 72
  deck.defineLayout({ name: 'page', width: slideWidth, height: slideHeight })
  deck.layout = 'page'

  for (const [i, page] of pages.entries()) {
    signal.throwIfAborted()
    const source = getSource(page.sourceId)!, size = shown(page), own = source.sizes[page.index]!
    const fit = Math.min(slideWidth / size.width, slideHeight / size.height) // (inches for a point)
    const left = (slideWidth - size.width * fit) / 2, top = (slideHeight - size.height * fit) / 2
    const place = (x: number, y: number, w: number, h: number) => ({ x: left + x * fit, y: top + y * fit, w: w * fit, h: h * fit })
    const scale = Math.min(DPI / 72, 4096 / Math.max(own.width, own.height))
    const draw = (without?: 'text' | ReadonlySet<number>) => drawPage(source, page.index, own.width * scale, signal, page.rotation, without)
    const slide = deck.addSlide()

    const pieces = editable ? await pageText(source, page.index, page.rotation) : []
    const { shapes, steps, rest } = editable ? await shapesOf(await getPage(source, page.index), page.rotation) : { shapes: [], steps: new Set<number>(), rest: true }
    if (rest || !editable) slide.addImage({ data: (await draw(editable ? steps : undefined))!.toDataURL('image/png'), ...place(0, 0, size.width, size.height) })
    const drawn = new Set(shapes), boxes: { box: TextBox; ink: string }[] = []
    if (pieces.some((p) => p.text.trim())) {
      const [whole, bare] = [(await draw())!, (await draw('text'))!].map((c) => c.getContext('2d')!) as [CanvasRenderingContext2D, CanvasRenderingContext2D]
      for (const box of textBoxes(pieces, size, shapes)) {
        let ink = inkOf(whole, bare, box.tight, scale)
        if (ink === null) {
          // Text that isn't seen: what is, is its letters drawn as shapes (as drawing programs do), which it takes the place of; or
          // an image, whose text was read: that stays as it is
          const high = box.lines[0]!.size, edge = high * 0.15, { x, y, w, h } = box.tight
          const letters = shapes.filter(({ box: b, fill, stroke }) => fill && !stroke && b.x0 >= x - edge && b.x1 <= x + w + edge && b.y0 >= y - edge && b.y1 <= y + h + edge && Math.min(b.y1 - b.y0, b.x1 - b.x0) < high * 1.3)
          if (!letters.length) continue
          ink = letters[0]!.fill!.slice(1)
          for (const letter of letters) drawn.delete(letter)
        }
        boxes.push({ box, ink })
      }
    }
    for (const shape of drawn) addShape(slide, shape, place, fit)
    for (const { box, ink } of boxes) {
      const { lines, align, turn } = box, line = lines[0]!
      const leading = lines.length > 1 ? (lines.at(-1)!.y - line.y) / (lines.length - 1) : 0
      slide.addText(box.runs.map((r) => ({ text: r.text, options: { bold: r.bold, italic: r.italic, superscript: r.shift === 1, subscript: r.shift === -1 } })), {
        // (turned, a box is put where it would be unturned about its middle)
        ...(turn ? place(box.x + box.w / 2 - box.h / 2, box.y + box.h / 2 - box.w / 2, box.h, box.w) : place(box.x, box.y, box.w, box.h)), rotate: turn ? (turn + 360) % 360 : 0,
        fontFace: fontFor(box.font, lines.map((l) => l.text).join('')), fontSize: Math.max(1, Math.round(line.size * fit * 72 * 10) / 10), color: ink,
        align, valign: lines.length > 1 ? 'top' : 'middle', margin: 0, wrap: lines.length > 1, ...(leading ? { lineSpacing: Math.round(leading * fit * 72 * 10) / 10 } : {}),
      })
    }
    progress((i + 1) / pages.length)
  }
  return (await deck.write({ outputType: 'blob' })) as Blob
}

type Slide = ReturnType<InstanceType<typeof import('pptxgenjs').default>['addSlide']>
type Place = (x: number, y: number, w: number, h: number) => { x: number; y: number; w: number; h: number }

function addShape(slide: Slide, { steps, box, fill, fillAlpha, stroke, strokeAlpha, lineWidth, dashed }: Shape, place: Place, fit: number) {
  const w = Math.max(0.01, box.x1 - box.x0), h = Math.max(0.01, box.y1 - box.y0)
  const X = (x: number) => (x - box.x0) * fit, Y = (y: number) => (y - box.y0) * fit
  const points = steps.map(({ to, curve, starts, closes }) => closes ? { close: true as const } : {
    x: X(to![0]), y: Y(to![1]), ...(starts ? { moveTo: true } : {}),
    ...(curve ? { curve: { type: 'cubic' as const, x1: X(curve[0]), y1: Y(curve[1]), x2: X(curve[2]), y2: Y(curve[3]) } } : {}),
  })
  slide.addShape('custGeom' as never, {
    ...place(box.x0, box.y0, w, h), points: points as never,
    ...(fill ? { fill: { color: fill.slice(1), transparency: Math.round((1 - fillAlpha) * 100) } } : {}),
    ...(stroke ? { line: { color: stroke.slice(1), width: Math.max(0.25, Math.round(lineWidth * fit * 72 * 100) / 100), transparency: Math.round((1 - strokeAlpha) * 100), dashType: dashed ? 'dash' : 'solid' } } : {}),
  })
}

type TextBox = { x: number; y: number; w: number; h: number; lines: Line[]; runs: Line['runs']; align: 'left' | 'center' | 'right' | 'justify'; turn: number; font: string; /** just around the letters */ tight: { x: number; y: number; w: number; h: number } }

/** The text of a page in boxes: a paragraph in each, set as its lines are; a word in a shape in the middle of that; text on its side turned */
function textBoxes(pieces: TextPiece[], size: { width: number; height: number }, shapes: Shape[]): TextBox[] {
  const boxes: TextBox[] = []
  // (each way text lies, as if the page were turned so that it's upright)
  for (const turn of [0, -90, 90]) {
    const lies = pieces.filter((p) => Math.abs(p.angle - turn) < 5)
    if (!lies.some((p) => p.text.trim())) continue
    const upright = lies.map((p) => (turn === -90 ? { ...p, angle: 0, x: size.height - p.y, y: p.x } : turn === 90 ? { ...p, angle: 0, x: p.y, y: size.width - p.x } : p))
    const font = (l: Line) => upright.find((p) => Math.abs(p.y - l.y) < 1 && p.x >= l.x - 1 && p.text.trim())?.font ?? ''
    for (const block of blocksOf([{ pieces: upright, height: turn ? size.width : size.height }], { all: true, marks: true })[0]!) {
      const { lines } = block, first = lines[0]!, last = lines.at(-1)!
      const x = Math.min(...lines.map((l) => l.x)), right = Math.max(...lines.map((l) => l.right)), y = first.y - first.size * 0.95, h = last.y - first.y + first.size * 1.25
      let box = { x, y, w: right - x, h }
      // how its lines lie: at the left, at the right, both (but for the last), or neither but in the middle
      const even = (of: (l: Line) => number, list = lines) => Math.max(...list.map(of)) - Math.min(...list.map(of)) < first.size * 0.35
      let align: TextBox['align'] = 'left'
      if (lines.length > 1) {
        if (even((l) => l.x, lines.slice(1))) align = lines.length > 2 && even((l) => l.right, lines.slice(0, -1)) ? 'justify' : 'left'
        else if (even((l) => (l.x + l.right) / 2)) align = 'center'
        else if (even((l) => l.right)) align = 'right'
      }
      // in the middle of a shape that goes around it: centred there, and so it stays when it's changed
      const holder = turn ? undefined : shapes.filter(({ box: b }) => b.x0 <= x + 1 && b.x1 >= right - 1 && b.y0 <= y + first.size * 0.4 && b.y1 >= y + h - first.size * 0.4 && b.x1 - b.x0 < size.width * 0.6 && Math.abs((b.x0 + b.x1) / 2 - (x + right) / 2) < first.size * 0.4)
        .sort((a, b) => (a.box.x1 - a.box.x0) - (b.box.x1 - b.box.x0))[0]
      if (holder && align !== 'justify') {
        align = 'center'
        box = { x: holder.box.x0, y, w: holder.box.x1 - holder.box.x0, h }
      } else if (align === 'center') box = { x: x - first.size, y, w: right - x + 2 * first.size, h }
      else if (align !== 'right') box.w = box.w * 1.015 + (lines.length > 1 ? 1 : first.size) // (another font's letters may be a little wider)
      const back = (b: typeof box) => (turn === -90 ? { x: b.y, y: size.height - b.x - b.w, w: b.h, h: b.w } : turn === 90 ? { x: size.width - b.y - b.h, y: b.x, w: b.h, h: b.w } : b)
      boxes.push({ ...back(box), tight: back({ x, y, w: right - x, h }), lines, runs: block.runs, align, turn, font: font(first) })
    }
  }
  return boxes
}

/** A font there is on most computers that's like the page's own (which is only the letters it needs, if it's there at all) */
export function fontFor(name: string, text = ''): string {
  const serif = /times|roman|nimbusrom|serif(?!-?sans)|cmr|cmb|cmti|lmroman|garamond|georgia|palatino|minion|batang|myeongjo|myungjo|song|ming/i.test(name) && !/sans/i.test(name)
  if (/[가-힣]/.test(text)) return serif ? '바탕' : '맑은 고딕'
  if (/mono|courier|consol|cmtt|typewriter|code/i.test(name)) return 'Courier New'
  return /calibri/i.test(name) ? 'Calibri' : serif ? 'Times New Roman' : 'Arial'
}

/** What colour text is: where the page drawn with it differs most from the page without; null if it doesn't: it isn't seen */
function inkOf(whole: CanvasRenderingContext2D, bare: CanvasRenderingContext2D, box: { x: number; y: number; w: number; h: number }, scale: number): string | null {
  const area = [Math.max(0, Math.floor(box.x * scale)), Math.max(0, Math.floor(box.y * scale)), Math.max(1, Math.ceil(Math.min(box.w, 300) * scale)), Math.max(1, Math.ceil(Math.min(box.h, 60) * scale))] as const
  const a = whole.getImageData(...area).data, b = bare.getImageData(...area).data
  let most = 0, at = -1
  for (let i = 0; i < a.length; i += 4) {
    const differs = Math.abs(a[i]! - b[i]!) + Math.abs(a[i + 1]! - b[i + 1]!) + Math.abs(a[i + 2]! - b[i + 2]!)
    if (differs > most) [most, at] = [differs, i]
  }
  return most < 60 ? null : [a[at]!, a[at + 1]!, a[at + 2]!].map((v) => v.toString(16).padStart(2, '0')).join('')
}

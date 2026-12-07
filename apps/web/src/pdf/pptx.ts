// Pages as PowerPoint slides that can be worked on: paragraphs in text boxes, lines and shapes as shapes, and only what's
// neither (photographs, shadings) as a picture behind them. Or each page as one picture, just as it looks.
import type { Page } from '../documents'
import { alignOf, blocksOf, type Align, type Line, type Run } from './layout'
import { fontFor, inks, widthIn } from './look'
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
      const inkOf = inks((await draw())!, (await draw('text'))!, scale)
      for (const box of textBoxes(pieces, size, shapes)) {
        let ink = inkOf(box.tight)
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
      const size = line.size * fit * 72, face = fontFor(box.font, lines.map((l) => l.text).join('')), runs = fitted(lines, face, align === 'left')
      slide.addText(runs.map(({ run, breaks, spacing }) => ({
        text: run.text, options: { bold: run.bold, italic: run.italic, superscript: run.shift === 1, subscript: run.shift === -1, softBreakBefore: breaks, charSpacing: Math.round(spacing * fit * 72 * 100) / 100 },
      })), {
        // (turned, a box is put where it would be unturned about its middle)
        ...(turn ? place(box.x + box.w / 2 - box.h / 2, box.y + box.h / 2 - box.w / 2, box.h, box.w) : place(box.x, box.y, box.w, box.h)), rotate: turn ? (turn + 360) % 360 : 0,
        fontFace: face, fontSize: Math.max(1, Math.round(size * 10) / 10), color: ink,
        align, valign: 'top', margin: 0, wrap: false, lineSpacing: Math.max(1, Math.round(box.leading * fit * 72 * 10) / 10),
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

type TextBox = { x: number; y: number; w: number; h: number; lines: Line[]; /** from one baseline to the next */ leading: number; align: Align; turn: number; font: string; /** just around the letters */ tight: { x: number; y: number; w: number; h: number } }

/** The text of a page in boxes: a paragraph in each, set as its lines are; a word in a shape in the middle of that; text on its side turned */
function textBoxes(pieces: TextPiece[], size: { width: number; height: number }, shapes: Shape[]): TextBox[] {
  const boxes: TextBox[] = []
  // (each way text lies, as if the page were turned so that it's upright)
  for (const turn of [0, -90, 90]) {
    const lies = pieces.filter((p) => Math.abs(p.angle - turn) < 5)
    if (!lies.some((p) => p.text.trim())) continue
    const upright = lies.map((p) => (turn === -90 ? { ...p, angle: 0, x: size.height - p.y, y: p.x } : turn === 90 ? { ...p, angle: 0, x: p.y, y: size.width - p.x } : p))
    const font = (l: Line) => upright.find((p) => Math.abs(p.y - l.y) < 1 && p.x >= l.x - 1 && p.text.trim())?.font ?? ''
    for (const lines of blocksOf([{ pieces: upright, height: turn ? size.width : size.height }], { all: true, marks: true })[0]!.flatMap((b) => evenly(b.lines))) {
      const first = lines[0]!, last = lines.at(-1)!
      const x = Math.min(...lines.map((l) => l.x)), right = Math.max(...lines.map((l) => l.right)), leading = lines.length > 1 ? (last.y - first.y) / (lines.length - 1) : first.size * 1.2
      // (a line set so high has its baseline a fifth of its letters' size above its end)
      const y = first.y - leading + first.size * 0.22, h = last.y - first.y + leading
      let box = { x, y, w: right - x, h }
      // (both ways even: each of its lines is made as long as it was)
      let align = alignOf(lines)
      if (align === 'justify') align = 'left'
      // in the middle of a shape that goes around it: centred there, and so it stays when it's changed
      const holder = turn ? undefined : shapes.filter(({ box: b }) => b.x0 <= x + 1 && b.x1 >= right - 1 && b.y0 <= first.y - first.size * 0.4 && b.y1 >= last.y - first.size * 0.1 && b.x1 - b.x0 < size.width * 0.6 && Math.abs((b.x0 + b.x1) / 2 - (x + right) / 2) < first.size * 0.4)
        .sort((a, b) => (a.box.x1 - a.box.x0) - (b.box.x1 - b.box.x0))[0]
      if (holder && alignOf(lines) !== 'justify') {
        align = 'center'
        box = { x: holder.box.x0, y, w: holder.box.x1 - holder.box.x0, h }
      } else if (align === 'center') box = { x: x - first.size, y, w: right - x + 2 * first.size, h }
      const back = (b: typeof box) => (turn === -90 ? { x: b.y, y: size.height - b.x - b.w, w: b.h, h: b.w } : turn === 90 ? { x: size.width - b.y - b.h, y: b.x, w: b.h, h: b.w } : b)
      boxes.push({ ...back(box), tight: back({ x, y: first.y - first.size * 0.95, w: right - x, h: last.y - first.y + first.size * 1.25 }), lines, leading, align, turn, font: font(first) })
    }
  }
  return boxes
}

/** A table's column, whose rows are further apart where there's a rule: in parts with even lines, as a box has only one distance for all. (A paragraph stays one.) */
function evenly(lines: Line[]): Line[][] {
  if (lines.length < 3 || lines.some((l) => l.right - l.x > 12 * l.size)) return [lines]
  const parts: Line[][] = []
  for (const l of lines) {
    const part = parts.at(-1), [first, second] = part ?? []
    if (part && (!second || Math.abs(l.y - first!.y - part.length * (second.y - first!.y)) < 0.12 * l.size)) part.push(l)
    else parts.push([l])
  }
  return parts
}

/**
 * A paragraph's text line by line, each ending where it did and made as long as it was by the space between its letters:
 * in another font it would be a little longer or shorter, lines would break elsewhere, and there might be one more
 */
function fitted(lines: Line[], font: string, indents: boolean): { run: Run; breaks: boolean; spacing: number }[] {
  const left = Math.min(...lines.map((l) => l.x))
  return lines.flatMap((line) => {
    const runs = line.runs.map((r) => ({ ...r })), last = runs.at(-1)!
    last.text = last.text.trimEnd()
    runs[0]!.text = runs[0]!.text.trimStart()
    // (set in: by spaces that don't break)
    const spaces = indents ? Math.round((line.x - left) / widthIn(font, line.size, '\u00a0')) : 0
    if (spaces > 0) runs.unshift({ text: '\u00a0'.repeat(spaces), bold: false, italic: false })
    const letters = runs.reduce((n, r) => n + [...r.text].length, 0)
    const wide = runs.reduce((n, r) => n + widthIn(font, line.size * (r.shift ? 0.66 : 1), r.text, r), 0)
    const spacing = letters > 1 ? Math.max(-0.09 * line.size, Math.min(0.25 * line.size, (line.right - (indents ? left : line.x) - wide) / (letters - 1))) : 0
    return runs.filter((r) => r.text).map((run, i) => ({ run, breaks: !i && line !== lines[0], spacing }))
  })
}

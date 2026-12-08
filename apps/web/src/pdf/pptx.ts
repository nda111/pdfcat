// Pages as PowerPoint slides that can be worked on: paragraphs in text boxes, lines and shapes as shapes, and only what's
// neither (photographs, shadings) as a picture behind them; tables as tables, or pictures. Or each page as one picture, just as it looks.
import type { Page } from '../documents'
import { alignOf, blocksOf, type Align, type Line, type Run } from './layout'
import { fontFor, inks, widthIn } from './look'
import { pieceBox, regionsOf, underscored, waysIn, type Bracketed, type Cell, type Edge, type Table } from './regions'
import { drawPage, getPage, getSource, pageText, type TextPiece } from './source'
import { shapesOf, type Box, type Shape } from './shapes'

const DPI = 150

/** `tables`: they're tables, not pictures of them */
export async function toPptx(pages: Page[], editable: boolean, tables: boolean, progress: (done: number) => void, signal: AbortSignal): Promise<Blob> {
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
    const { shapes: all, steps, rest, long, images, others } = editable ? await shapesOf(await getPage(source, page.index), page.rotation) : { shapes: [], steps: new Set<number>(), rest: true, long: [], images: [], others: [] }
    // (what's in a table goes there, or into its picture)
    const found = editable ? regionsOf(underscored(pieces, long).map((p) => { const font = fontFor(p.font, p.text); return { ...p, look: { key: font, font, size: p.size, color: '', underline: false } } }), long, images, size, others).regions.filter((r): r is Table => r.kind === 'table' && !r.plain) : []
    const inTable = (b: Box) => found.some(({ box }) => (b.x0 + b.x1) / 2 > box.x0 - 2 && (b.x0 + b.x1) / 2 < box.x1 + 2 && (b.y0 + b.y1) / 2 > box.y0 - 2 && (b.y0 + b.y1) / 2 < box.y1 + 3)
    const shapes = all.filter((s) => !inTable(s.box)), free = pieces.filter((p) => !inTable(pieceBox(p)))
    if (rest || !editable) slide.addImage({ data: (await draw(editable ? steps : undefined))!.toDataURL('image/png'), ...place(0, 0, size.width, size.height) })
    const drawn = new Set(shapes), boxes: { box: TextBox; ink: string }[] = []
    if (pieces.some((p) => p.text.trim())) {
      const whole = (await draw())!, inkOf = inks(whole, (await draw('text'))!, scale)
      for (const table of found) {
        if (tables) addTable(slide, table, place, fit, inkOf)
        else {
          const x = table.box.x0 - 1, y = table.box.y0 - 1, w = table.box.x1 - x + 1, h = table.box.y1 - y + 1, canvas = document.createElement('canvas')
          canvas.width = Math.ceil(w * scale)
          canvas.height = Math.ceil(h * scale)
          canvas.getContext('2d')!.drawImage(whole, -x * scale, -y * scale)
          slide.addImage({ data: canvas.toDataURL('image/png'), ...place(x, y, canvas.width / scale, canvas.height / scale) })
        }
      }
      for (const box of textBoxes(free, size, shapes)) {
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

function addTable(slide: Slide, table: Table, place: Place, fit: number, inkOf: ReturnType<typeof inks>) {
  const pt = (v: number) => Math.round(v * fit * 72 * 10) / 10, setAs = waysIn(table), { box } = table
  const edge = (e?: Edge) => (e ? { type: 'solid' as const, pt: Math.max(0.25, Math.round(e.width * fit * 72 * 100) / 100), color: e.color.slice(1) } : { type: 'none' as const })
  const cellOf = (c: Cell, at: number, x: number) => {
    const { way, left, right } = setAs(c, at, x), room = table.widths.slice(at, at + c.span).reduce((a, b) => a + b, 0), lines = c.math ? drawnLines(c.math) : c.lines
    const runs = lines.flatMap((l, i) => {
      const faceOf = (r?: Run) => r?.look?.font ?? 'Times New Roman', face = faceOf(l.runs.find((r) => r.look)), ink = inkOf({ x: l.x, y: l.y - l.size * 0.8, w: l.right - l.x, h: l.size }) ?? '000000', size = l.size * Math.min(1, (room - 1) / Math.max(1, widthIn(face, l.size, l.text, l)))
      return l.runs.map((r, j) => ({ text: r.text, options: { bold: r.bold, italic: r.italic, superscript: r.shift === 1, subscript: r.shift === -1, softBreakBefore: i > 0 && !j, fontFace: r.look ? faceOf(r) : face, fontSize: Math.max(1, Math.floor(pt(size) * 2) / 2), color: ink } }))
    })
    return {
      text: runs.length ? runs : '', options: {
        colspan: c.span, rowspan: c.down, align: way, valign: 'middle' as const, border: [edge(c.top), edge(c.right), edge(c.bottom), edge(c.left)] as never, ...(c.fill ? { fill: { color: c.fill.slice(1) } } : {}),
        margin: [0, way === 'right' ? Math.max(0, right * fit) : 0, 0, way === 'left' ? Math.max(0, left * fit) : 0] as [number, number, number, number], fontSize: Math.max(1, pt(lines[0]?.size ?? 5)), lineSpacing: Math.max(1, pt(Math.max(4, ...lines.map((l) => l.size)) * 1.1)),
      },
    }
  }
  slide.addTable(table.rows.map(({ cells }) => {
    let at = 0, x = box.x0
    return cells.flatMap((c) => {
      const made = c.merged ? [] : [cellOf(c, at, x)]
      for (let i = 0; i < c.span; i++) x += table.widths[at++]!
      return made
    })
  }), { ...place(box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0), colW: table.widths.map((w) => w * fit), rowH: table.rows.map((r) => r.height * fit) })
}

const SIDES: Record<string, string> = { '(': '⎛⎜⎝', ')': '⎞⎟⎠', '[': '⎡⎢⎣', ']': '⎤⎥⎦', '{': '⎧⎨⎩', '}': '⎫⎬⎭', '|': '│││' }
/** Lines in big brackets as lines that have a bit of each; all as wide, so that they stay under each other */
function drawnLines(parts: Bracketed[]): Line[] {
  const high = Math.max(...parts.map((p) => ('line' in p ? 1 : p.lines.length))), first = parts.flatMap((p) => ('line' in p ? p.line : p.lines))[0]!, space = widthIn('Times New Roman', 1, '\u00a0')
  const wide = (runs: Run[]) => runs.reduce((n, r) => n + widthIn('Times New Roman', 1, r.text, r), 0), gap = (by: number): Run => ({ text: '\u00a0'.repeat(Math.max(0, Math.round(by / space))), bold: false, italic: false })
  const rows: Run[][] = Array.from({ length: high }, () => [])
  for (const p of parts) {
    const lines = 'line' in p ? [p.line] : p.lines, from = Math.floor((high - lines.length + 1) / 2), most = Math.max(...lines.map((l) => wide(l.runs)))
    rows.forEach((row, i) => {
      const runs = lines[i - from]?.runs ?? [], by = most - wide(runs), bit = (which: string): Run => ({ text: SIDES[which]?.[i === from ? 0 : i === from + lines.length - 1 ? 2 : 1] ?? which, bold: false, italic: false })
      const set = [gap(by / 2), ...runs, gap(by / 2)]
      row.push(...('line' in p ? set : i >= from && i < from + lines.length ? [bit(p.open), ...set, bit(p.close)] : [gap(most + 2 * wide([bit(p.open)]))]))
    })
  }
  return rows.map((runs) => ({ ...first, runs: runs.filter((r) => r.text), text: runs.map((r) => r.text).join('') }))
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

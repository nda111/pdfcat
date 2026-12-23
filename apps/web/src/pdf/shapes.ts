// A page's lines and shapes as paths, taken from what pdf.js draws it with: to be shapes in a presentation, not a picture
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'

export type Box = { x0: number; y0: number; x1: number; y1: number }
type Matrix = [number, number, number, number, number, number]
/** [x, y]: a line to there (or, the first of a part, where that starts); with four more before them, a curve */
export type Step = { to?: [number, number]; curve?: [number, number, number, number]; starts?: boolean; closes?: boolean }
export type Shape = { steps: Step[]; box: Box; fill: string | null; fillAlpha: number; stroke: string | null; strokeAlpha: number; lineWidth: number; dashed: boolean }

const { OPS, Util } = pdfjs
const FILLS = new Set<number>([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke])
const STROKES = new Set<number>([OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke])
const IMAGES = new Set<number>([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject, OPS.paintImageXObjectRepeat, OPS.paintImageMaskXObjectRepeat, OPS.paintImageMaskXObjectGroup, OPS.paintInlineImageXObjectGroup, OPS.paintSolidColorImageMask])
const MOST = 2500 // (shapes on a page: more would only make the presentation slow, and no one would change them)

const meet = (a: Box, b: Box): Box => ({ x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) })
const touch = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1

/**
 * The shapes on a page (pt, from its top left, turned by `rotation`), and which of the steps it's drawn in they are; `rest`:
 * there's more than these and text, which stays in a picture behind them. (So a shape with a picture over it stays there too.)
 */
export async function shapesOf(page: PDFPageProxy, rotation: number): Promise<{ shapes: Shape[]; steps: Set<number>; rest: boolean; /** where its pictures are */ images: Box[]; /** and those of them that are images of their own (paintImageXObject), by pdf.js's name for each */ pictures: { box: Box; id: string }[]; /** and what else isn't among the shapes: shaded, cut, seen through */ others: Box[]; /** the shapes that tell how the page is laid out: long lines and big areas, even if there are too many to give */ long: Shape[] }> {
  const { fnArray, argsArray } = await page.getOperatorList()
  const viewport = page.getViewport({ scale: 1, rotation: page.rotate + rotation })
  const whole: Box = { x0: 0, y0: 0, x1: viewport.width, y1: viewport.height }
  type State = { matrix: Matrix; fill: string | null; stroke: string | null; fillAlpha: number; strokeAlpha: number; lineWidth: number; dashed: boolean; clip: Box; masked: boolean }
  let now: State = { matrix: viewport.transform as Matrix, fill: '#000000', stroke: '#000000', fillAlpha: 1, strokeAlpha: 1, lineWidth: 1, dashed: false, clip: whole, masked: false }
  const saved: State[] = [], found: { shape: Shape; step: number }[] = [], others: { box: Box; step: number }[] = [], images: Box[] = [], pictures: { box: Box; id: string }[] = []
  let clips = false
  const at = (x: number, y: number): [number, number] => {
    const [a, b, c, d, e, f] = now.matrix
    return [a * x + c * y + e, b * x + d * y + f]
  }
  const around = (points: [number, number][]): Box => ({
    x0: Math.min(...points.map((p) => p[0])), y0: Math.min(...points.map((p) => p[1])), x1: Math.max(...points.map((p) => p[0])), y1: Math.max(...points.map((p) => p[1])),
  })

  fnArray.forEach((op, step) => {
    const args = argsArray[step]
    if (op === OPS.save || op === OPS.beginGroup) saved.push({ ...now })
    else if (op === OPS.restore || op === OPS.endGroup || op === OPS.paintFormXObjectEnd) now = saved.pop() ?? now
    else if (op === OPS.transform) now.matrix = Util.transform(now.matrix, args) as Matrix
    else if (op === OPS.paintFormXObjectBegin) {
      saved.push({ ...now })
      if (args[0]) now.matrix = Util.transform(now.matrix, args[0]) as Matrix
      if (args[1]) {
        const [x0, y0, x1, y1] = args[1]
        now.clip = meet(now.clip, around([at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)]))
      }
    } else if (op === OPS.setFillRGBColor) now.fill = args[0]
    else if (op === OPS.setStrokeRGBColor) now.stroke = args[0]
    else if (op === OPS.setFillColorN) now.fill = null // (a pattern)
    else if (op === OPS.setStrokeColorN) now.stroke = null
    else if (op === OPS.setLineWidth) now.lineWidth = args[0]
    else if (op === OPS.setDash) now.dashed = args[0].length > 0
    else if (op === OPS.setGState) {
      for (const [key, value] of args[0]) {
        if (key === 'LW') now.lineWidth = value
        else if (key === 'D') now.dashed = value[0].length > 0
        else if (key === 'ca') now.fillAlpha = value
        else if (key === 'CA') now.strokeAlpha = value
        else if (key === 'SMask') now.masked = !!value
        else if (key === 'BM') now.masked ||= value !== 'source-over' && value !== 'Normal'
      }
    } else if (op === OPS.clip || op === OPS.eoClip) clips = true
    else if (op === OPS.shadingFill) others.push({ box: now.clip, step })
    else if (IMAGES.has(op)) {
      const box = op === OPS.paintImageXObject || op === OPS.paintInlineImageXObject || op === OPS.paintImageMaskXObject ? meet(now.clip, around([at(0, 0), at(1, 0), at(1, 1), at(0, 1)])) : now.clip
      others.push({ box, step })
      images.push(box)
      if (op === OPS.paintImageXObject && typeof args[0] === 'string') pictures.push({ box, id: args[0] })
    }
    else if (op === OPS.constructPath) {
      const [paint, data] = args as [number, (Float32Array | null)[]], path = data?.[0]
      if (!path || !('length' in path)) {
        clips = false
        return
      }
      const steps: Step[] = [], points: [number, number][] = []
      let last: [number, number] = [0, 0]
      for (let i = 0; i < path.length; ) {
        const kind = path[i++]!
        if (kind === 4) {
          steps.push({ closes: true })
          continue
        }
        if (kind === 3) {
          // (a curve with one handle, as one with two)
          const c = at(path[i]!, path[i + 1]!), to = at(path[i + 2]!, path[i + 3]!)
          i += 4
          steps.push({ curve: [last[0] + (2 / 3) * (c[0] - last[0]), last[1] + (2 / 3) * (c[1] - last[1]), to[0] + (2 / 3) * (c[0] - to[0]), to[1] + (2 / 3) * (c[1] - to[1])], to })
          points.push(to)
          last = to
          continue
        }
        const curve = kind === 2 ? [...at(path[i]!, path[i + 1]!), ...at(path[i + 2]!, path[i + 3]!)] as Step['curve'] : undefined
        if (curve) {
          i += 4
          points.push([curve[0], curve[1]], [curve[2], curve[3]])
        }
        const to = at(path[i]!, path[i + 1]!)
        i += 2
        steps.push({ to, curve, starts: kind === 0 })
        points.push(to)
        last = to
      }
      const box = points.length ? around(points) : { x0: 0, y0: 0, x1: 0, y1: 0 }
      if (clips) {
        now.clip = meet(now.clip, box)
        clips = false
      }
      const fills = FILLS.has(paint), strokes = STROKES.has(paint)
      if ((!fills && !strokes) || !points.length) return
      const { clip } = now, slack = 1.5
      const cut = box.x0 < clip.x0 - slack || box.y0 < clip.y0 - slack || box.x1 > clip.x1 + slack || box.y1 > clip.y1 + slack
      if (!touch({ ...box, x1: box.x1 + 0.1, y1: box.y1 + 0.1 }, { x0: clip.x0 - 0.1, y0: clip.y0 - 0.1, x1: clip.x1, y1: clip.y1 })) return // (not seen)
      const [a, b, c, d] = now.matrix
      if (now.masked || (fills && now.fill === null) || (strokes && now.stroke === null) || cut) others.push({ box: meet(box, clip), step })
      else found.push({ step, shape: {
        steps: paint === OPS.closeStroke || paint === OPS.closeFillStroke || paint === OPS.closeEOFillStroke ? [...steps, { closes: true }] : steps, box,
        fill: fills ? now.fill : null, fillAlpha: now.fillAlpha, stroke: strokes ? now.stroke : null, strokeAlpha: now.strokeAlpha, lineWidth: now.lineWidth * Math.sqrt(Math.abs(a * d - b * c)), dashed: now.dashed,
      } })
    }
  })
  if (found.length > MOST) {
    const all = found.map((f) => f.shape), isLong = ({ box: b }: Shape) => b.x1 - b.x0 >= 40 || b.y1 - b.y0 >= 40
    // (a drawing of thousands of dots is where they are, in squares of 12)
    const squares = new Map<string, Box>()
    for (const box of [...all.filter((s) => !isLong(s) && s.fill !== '#ffffff').map((s) => s.box), ...others.map((o) => o.box).filter((b) => !images.includes(b))]) {
      const key = `${Math.floor(box.x0 / 12)} ${Math.floor(box.y0 / 12)}`, there = squares.get(key)
      squares.set(key, there ? { x0: Math.min(there.x0, box.x0), y0: Math.min(there.y0, box.y0), x1: Math.max(there.x1, box.x1), y1: Math.max(there.y1, box.y1) } : box)
    }
    return { shapes: [], steps: new Set(), rest: true, images, pictures, others: [...squares.values()], long: all.filter(isLong) }
  }
  // (what's drawn over by something that stays behind has to stay behind as well)
  const free = found.filter((f) => !others.some((o) => o.step > f.step && touch(o.box, f.shape.box)))
  const shapes = free.map((f) => f.shape)
  return { shapes, long: shapes, steps: new Set(free.map((f) => f.step)), rest: others.length > 0 || free.length < found.length, images, pictures, others: [...others.map((o) => o.box).filter((b) => !images.includes(b)), ...found.filter((f) => !free.includes(f)).map((f) => f.shape.box)].filter((b) => b.x1 - b.x0 > 2.5 && b.y1 - b.y0 > 2.5) }
}

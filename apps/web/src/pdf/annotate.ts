// What's marked up, as annotations: each tells what it is, for other programs to change, and how it's drawn, for those that don't know its kind
import { PDFArray, PDFDict, PDFHexString, PDFName, PDFRef, PDFString, type PDFContext, type PDFObject } from '@cantoo/pdf-lib'
import type { Written } from '../marks'
import { boundsOf, headed, headOf, isOpen, layoutOf, LEADING, lineEnds, middleOf, NOTE, NOTE_PATH, smooth, type Box, type Markup, type Point } from '../markup'
import { stepsOf, straightened, turnedBy, turner } from '../shapes'
import { dropWidgets, putField } from './form-fields'
import type { Run } from './letters'
import { DRAWN, lineOf } from './pieces'
import type { textWriter } from './real-text'

const N = (name: string) => PDFName.of(name)
const n = (v: number) => String(Math.round(v * 1000) / 1000)

/** `at`: from a page's place (in parts, as it was shown in its file) to its own units; `size`: how big it's shown, in pt */
export type OnPage = { at: (x: number, y: number) => readonly [number, number]; size: { width: number; height: number }; rotate: number; ref: PDFRef }

/** What each annotation is called while a file is worked on (as pdf.js names them), for it to be found again wherever it is then */
const IS = 'PdfcatIs'
export const nameOf = (ref: PDFRef) => `${ref.objectNumber}R${ref.generationNumber || ''}`
export function nameAnnotations(context: PDFContext, page: PDFDict, wanted: ReadonlySet<string>) {
  const list = page.lookup(N('Annots'))
  if (list instanceof PDFArray) for (const ref of list.asArray()) {
    const annot = ref instanceof PDFRef && wanted.has(nameOf(ref)) && context.lookup(ref)
    if (annot instanceof PDFDict) annot.set(N(IS), PDFString.of(nameOf(ref as PDFRef)))
  }
}
export function forgetNames(context: PDFContext) {
  for (const [, object] of context.enumerateIndirectObjects()) if (object instanceof PDFDict && object.has(N(IS))) object.delete(N(IS))
}

/** What's written for this app alone, to have a mark as it was: what it was, and where (other programs may have changed it since) */
export const OWN = 'PdfcatMark'
export type Own = { mark: Markup; /** what its date was */ date: string; /** where the page's corner, and those to its right and below, were */ place: (readonly [number, number])[]; rotate: number }

/** A picture's own, before its colours were changed or it was cut: an image of it, for it to be changed again from that */
export const ORIGINAL = 'PdfcatPicture'

const STALE = [ORIGINAL, 'RC', 'DS', 'BE', 'LE', 'IC', 'RD', 'QuadPoints', 'Vertices', 'Path', 'L', 'InkList', 'Border', 'BS', 'Rotate', 'AS', 'Q', 'C', OWN]

/** Gives the form's fields among them, and what they're called. `without`: annotations it has that are changed (they're among the markups) or taken away */
export function annotate(context: PDFContext, catalog: PDFDict, page: PDFDict, markups: Markup[], without: readonly string[], { at, size, rotate, ref }: OnPage, written: Written, writer: ReturnType<typeof textWriter>, images: PDFRef[]) {
  /** A text box's line in its pieces (pieces.ts): each in the font that has its letters, or a picture of what none has */
  const lineIn = (m: Markup, text: string) => lineOf(text, written.boxes[m.id]?.faces ?? [], written.fonts, { ...written.drawn?.[''], ...written.drawn?.[m.color] })
  const widthOf = (m: Markup) => (text: string, big: number) => lineIn(m, text).end * big
  const full = (p: Point): Point => [p[0] * size.width, p[1] * size.height], rgbOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)

  // Those there: the ones taken away go, with the answers to them and their windows
  const listed = page.lookup(N('Annots')), there = listed instanceof PDFArray ? listed.asArray() : [], dictOf = (o: PDFObject | undefined) => { const d = o && context.lookup(o); return d instanceof PDFDict ? d : undefined }
  const named = new Map(there.flatMap((o) => { const is = dictOf(o)?.lookup(N(IS)); return is instanceof PDFString ? [[is.asString(), o] as const] : [] }))
  const gone = new Set(without.filter((id) => !markups.some((m) => m.annot === id)).flatMap((id) => named.get(id) ?? []))
  for (let before = -1; before !== gone.size; ) {
    before = gone.size
    for (const o of there) if (['IRT', 'Parent'].some((key) => gone.has(dictOf(o)?.get(N(key)) as PDFObject)) && dictOf(o)?.lookup(N('Subtype')) !== N('Widget')) gone.add(o)
  }

  const dropped = new Set([...gone].filter((o): o is PDFRef => o instanceof PDFRef && dictOf(o)?.lookup(N('Subtype')) === N('Widget')))
  if (dropped.size) dropWidgets(context, catalog, dropped)
  const fields = markups.flatMap((m) => {
    if (m.kind !== 'field') return []
    const { left: l, top: t, width: w, height: h } = m.box, ends = [at(l, t), at(l + w, t + h)], was = m.annot ? named.get(m.annot) : undefined
    return [{ field: m, ...putField(context, catalog, m, { rect: [0, 1].flatMap((i) => [0, 1].map((k) => Math[i ? 'max' : 'min'](ends[0]![k]!, ends[1]![k]!))), page: ref, rotate, there: was instanceof PDFRef ? was : undefined }) }]
  })
  const redone = new Set<PDFObject>() // (those changed come in their order among the new ones: they may be over or under others by now)
  const made = markups.filter((m) => m.kind !== 'other' && m.kind !== 'field').flatMap((m): PDFObject[] => {
    // From pt as it's shown; text that's turned has all its places turned
    const spin = (m.kind === 'text' || m.kind === 'picture') && m.turned ? turner(middleOf(m.box), m.turned, size) : null
    const pt = (p: Point) => { const part: Point = [p[0] / size.width, p[1] / size.height]; return at(...(spin ? spin(part) : part)) }, xy = (p: Point) => pt(p).map(n).join(' ')
    const color = rgbOf(m.color), rgb = color.map(n).join(' '), inBox = written.boxes[m.id]?.lines
    const b = boundsOf(m, size, widthOf(m), inBox), corners = ([[b.x - 1, b.y - 1], [b.x + b.w + 1, b.y - 1], [b.x + b.w + 1, b.y + b.h + 1], [b.x - 1, b.y + b.h + 1]] as Point[]).map(pt), xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1]), rect = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
    const fields: Record<string, unknown> = { C: color }, resources: Record<string, unknown> = {}
    const path = (points: Point[]) => {
      const { start, curves } = smooth(points, size)
      return `${xy(start)} m ${curves.map((c) => `${c.map(xy).join(' ')} c`).join(' ')}`
    }
    const set = (width: number) => `${rgb} RG ${n(width)} w 1 J 1 j`
    let code = '', subtype = '', own = false
    if ('lines' in m) {
      subtype = { highlight: 'Highlight', underline: 'Underline', strike: 'StrikeOut' }[m.kind]
      fields.QuadPoints = m.lines.flatMap((l) => quad(l, m.turn).flatMap((p) => [...at(...p)]))
      if (m.kind === 'highlight') code = `${rgb} rg ${m.lines.map((l) => `${quad(l, 0).map(([x, y]) => at(x, y).map(n).join(' ')).map((p, i, all) => `${all[[0, 1, 3, 2][i]!]} ${i ? 'l' : 'm'}`).join(' ')} h f`).join(' ')}`
      else code = lineEnds(m, size).map(({ from, to, width }) => `${rgb} RG ${n(width)} w ${xy(from)} m ${xy(to)} l S`).join(' ')
    } else if (m.kind === 'shape') {
      // (those two kinds of annotation can't be turned)
      const open = isOpen(m), { contours, heads } = headed(m, size), fill = open ? undefined : m.fill
      subtype = open ? 'PolyLine' : m.turned ? 'Polygon' : m.shape === 'rect' ? 'Square' : m.shape === 'ellipse' ? 'Circle' : 'Polygon'
      fields.BS = { W: m.width }
      if (fill) fields.IC = rgbOf(fill)
      if (open && m.heads) {
        fields.LE = [N(m.heads === 'both' ? 'ClosedArrow' : 'None'), N('ClosedArrow')]
        fields.IC = color
      }
      if (subtype === 'Polygon' || open) {
        const [first] = [...turnedBy(m.contours, m.turned, size)].sort((a, b) => b.nodes.length - a.nodes.length)
        fields.Vertices = straightened(first!).flatMap((p) => [...at(...p)])
        own = true
      } else fields.RD = [1, 1, 1, 1].map((v) => v + m.width / 2)
      const line = stepsOf(contours, (p) => at(...p).map(n).join(' '), { m: 'm', l: 'l', c: 'c', h: 'h' }, true)
      code = `${set(m.width)} ${m.shape === 'rect' ? '0 j' : ''} ${fill ? `${rgbOf(fill).map(n).join(' ')} rg` : ''} ${line} ${fill ? (m.width ? 'B*' : 'f*') : m.width ? 'S' : 'n'} ${heads.map(({ tip, barbs }) => `${rgb} rg ${xy(tip)} m ${xy(barbs[0])} l ${xy(barbs[1])} l h f`).join(' ')}`
    } else if (m.kind === 'line' || m.kind === 'arrow') {
      subtype = 'Line'
      const from = full(m.from), to = full(m.to)
      fields.L = [...pt(from), ...pt(to)]
      fields.BS = { W: m.width }
      if (m.kind === 'arrow') {
        fields.LE = [N(m.both ? 'ClosedArrow' : 'None'), N('ClosedArrow')]
        fields.IC = color
        const heads = [headOf(from, to, m.width), ...(m.both ? [headOf(to, from, m.width)] : [])], tips = [to, from]
        code = `${set(m.width)} ${xy(heads[1]?.end ?? from)} m ${xy(heads[0]!.end)} l S ${rgb} rg ${heads.map(({ barbs }, i) => `${xy(tips[i]!)} m ${xy(barbs[0])} l ${xy(barbs[1])} l h f`).join(' ')}`
      } else code = `${set(m.width)} ${xy(from)} m ${xy(to)} l S`
    } else if (m.kind === 'ink') {
      subtype = 'Ink'
      fields.InkList = m.strokes.map((s) => s.flatMap((p) => [...at(...p)]))
      fields.BS = { W: m.width }
      code = `${set(m.width)} ${m.strokes.map(path).join(' ')} S`
    } else if (m.kind === 'note') {
      subtype = 'Text'
      fields.Contents = PDFHexString.fromText(m.text)
      fields.Name = N('Comment')
    } else if (m.kind === 'text') {
      subtype = 'FreeText'
      own = true
      fields.Contents = PDFHexString.fromText(m.text)
      fields.DA = PDFString.of(`/Helv ${n(m.size)} Tf ${rgb} rg`)
      fields.BS = { W: m.width ?? 0 }
      // (its colour is what's behind its text)
      if (m.fill) fields.C = rgbOf(m.fill)
      else delete fields.C
      const high = size.height, { origin: [x, y], top, x: across, ...box } = layoutOf(m, size, widthOf(m), inBox), a = (-90 * m.turn * Math.PI) / 180, [cos, sin] = [Math.cos(a), Math.sin(a)]
      fields.Q = { left: 0, center: 1, right: 2 }[box.across]
      // (each line in its pieces: in the fonts that have its letters, and pictures of what none has)
      const runs: Run[] = [], seen: string[] = [], pictured: Record<string, PDFRef> = {}
      box.lines.forEach((line, i) => {
        const { pieces, end } = lineIn(m, line)
        const right = across - (box.across === 'left' ? 0 : box.across === 'right' ? 1 : 0.5) * end * m.size, down = top + ((i + 0.5) * LEADING + 0.35) * m.size
        for (const p of pieces) {
          const from = right + p.start * m.size, ox = x + from * cos - down * sin, oy = y + from * sin + down * cos
          if ('face' in p) { runs.push({ face: p.face, glyphs: p.glyphs, actual: p.actual, end: p.end - p.start, matrix: [cos * m.size, sin * m.size, sin * m.size, -cos * m.size, ox, oy], color: color as [number, number, number], alpha: 1, space: false }); continue }
          // (a picture: from the line's foot below it, the way the text goes; in the writer's room, up from the bottom)
          const name = `D${p.image}`, w = (p.end - p.start) * m.size, h = DRAWN.high * m.size, foot = (DRAWN.high - DRAWN.up) * m.size
          pictured[name] = images[p.image]!
          const X = [cos, -sin], Y = [sin, cos], at = [ox - foot * Y[0]!, high - oy - foot * Y[1]!]
          seen.push(`q ${[w * X[0]!, w * X[1]!, h * Y[0]!, h * Y[1]!, at[0]!, at[1]!].map(n).join(' ')} cm /${name} Do Q`)
        }
      })
      const fonts: Record<string, PDFRef> = {}
      const drawn = `${writer.code(runs, high, { font: (r) => { const name = `F${Object.keys(fonts).length}`; fonts[name] = r; return `/${name}` }, shade: () => '/GS' })}\n${seen.join('\n')}`
      if (seen.length) resources.XObject = pictured
      const [ox, oy] = pt([0, high]), [ex, ey] = pt([1, high]), [ux, uy] = pt([0, high - 1]), around = `${([[b.x, b.y], [b.x + b.w, b.y], [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]] as Point[]).map((p, i) => `${xy(p)} ${i ? 'l' : 'm'}`).join(' ')} h`
      const behind = m.fill || m.width ? `${m.fill ? `${rgbOf(m.fill).map(n).join(' ')} rg` : ''} ${m.width ? `${rgb} RG ${n(m.width)} w` : ''} ${around} ${m.fill ? (m.width ? 'B' : 'f') : 'S'}` : ''
      code = `${behind} ${[ex - ox, ey - oy, ux - ox, uy - oy, ox, oy].map(n).join(' ')} cm ${drawn}`
      resources.Font = fonts
    }
    if (m.kind === 'picture') {
      subtype = 'Stamp'
      delete fields.C
      fields.Name = N('pdfcat')
      // (its corners, the way it's up: lower left, lower right, upper left)
      const [x, y, w, h] = [m.box.left * size.width, m.box.top * size.height, m.box.width * size.width, m.box.height * size.height], corners: Point[] = [[x, y + h], [x + w, y + h], [x + w, y], [x, y]], [o, e, , u] = [0, 1, 2, 3].map((i) => pt(corners[(i + m.way) % 4]!)) as [readonly [number, number], readonly [number, number], unknown, readonly [number, number]]
      code = `${[e[0] - o[0], e[1] - o[1], u[0] - o[0], u[1] - o[1], o[0], o[1]].map(n).join(' ')} cm /Im Do`
      resources.XObject = { Im: images[written.stamps[m.id]!]! }
      // (and what it was made from, with how: for it to be changed again as it was here, not from what was made of it)
      fields[ORIGINAL] = images[written.originals[m.id] ?? written.stamps[m.id]!]!
      own = true
    }
    if (m.kind === 'note') {
      // (its sign is as big whichever way the page is turned)
      const step = NOTE_PATH.replace(/([a-zA-Z])/g, ' $1 ').trim()
      code = `${rgb} rg 0.35 G 0.8 w ${signOf(step)} B 1 G 1.4 w 1 J 5 14 m 15 14 l S 5 10.5 m 12 10.5 l S`
    }
    const frame = m.kind === 'note' ? [0, 0, NOTE, NOTE] : rect
    const look = context.register(context.flateStream(`/GS gs ${code}`, {
      Type: 'XObject', Subtype: 'Form', BBox: frame, Resources: { ...resources, ExtGState: { GS: { Type: 'ExtGState', CA: m.opacity, ca: m.opacity, ...(m.kind === 'highlight' ? { BM: 'Multiply' } : {}) } } } as never, ...(m.kind === 'highlight' ? { Group: { S: 'Transparency' } } : {}),
    } as never))
    const place = m.kind === 'note' ? noteRect(pt([b.x + b.w / 2, b.y + b.h / 2])) : rect, date = PDFString.fromDate(new Date(m.time))
    if (own) fields[OWN] = PDFHexString.fromText(JSON.stringify({ mark: { ...m, annot: undefined, ...(m.kind === 'picture' && { picture: { ...m.picture, blob: undefined } }) } as Markup, date: date.asString(), place: [at(0, 0), at(1, 0), at(0, 1)], rotate } satisfies Own))
    const all = context.obj({
      Type: 'Annot', Subtype: subtype, Rect: place.map((v) => Math.round(v * 1000) / 1000), CA: m.opacity, F: m.kind === 'note' ? 28 : 4, P: ref, M: date, AP: { N: look }, ...(m.kind === 'text' ? { Rotate: (((rotate + 90 * m.turn) % 360) + 360) % 360 } : {}), ...fields,
    } as never) as unknown as PDFDict
    // One that was there stays the same annotation, with its author, its answers and what else belongs to it
    const was = m.annot ? named.get(m.annot) : undefined, dict = dictOf(was)
    if (dict) {
      for (const key of STALE) dict.delete(N(key))
      for (const [key, value] of all.entries()) dict.set(key, value)
      redone.add(was!)
      return [was!]
    }
    for (const [key, value] of Object.entries({ NM: PDFString.of(m.id), CreationDate: date, T: PDFHexString.fromText('pdfcat') })) all.set(N(key), value)
    return [context.register(all)]
  })
  page.set(N('Annots'), context.obj([...there.filter((o) => !gone.has(o) && !redone.has(o)), ...made, ...fields.flatMap((f) => (there.includes(f.ref) ? [] : f.ref))]))
  return fields
}

const noteRect = ([x, y]: readonly [number, number]) => [x - NOTE / 2, y - NOTE / 2, x + NOTE / 2, y + NOTE / 2]

/** A line's corners as it's read: top left, top right, bottom left, bottom right */
function quad({ left: l, top: t, width: w, height: h }: Box, turn: number): Point[] {
  const corners: Point[] = [[l, t], [l + w, t], [l + w, t + h], [l, t + h]], at = (i: number) => corners[(i + turn) % 4]!
  return [at(0), at(1), at(3), at(2)]
}

/** The note's sign, which is written for the screen, as a PDF has it: upwards, its round corners as curves */
function signOf(path: string): string {
  const parts = path.split(/\s+(?=[a-zA-Z])/), out: string[] = []
  let x = 0, y = 0
  const to = (nx: number, ny: number) => { [x, y] = [nx, ny]; return `${n(x)} ${n(NOTE - y)}` }
  for (const part of parts) {
    const [kind, ...rest] = part.trim().split(/[\s,]+|(?=-)/), v = rest.filter(Boolean).map(Number)
    if (kind === 'M') out.push(`${to(v[0]!, v[1]!)} m`)
    else if (kind === 'H') out.push(`${to(v[0]!, y)} l`)
    else if (kind === 'h') out.push(`${to(x + v[0]!, y)} l`)
    else if (kind === 'v') out.push(`${to(x, y + v[0]!)} l`)
    else if (kind === 'l') out.push(`${to(x + v[0]!, y + v[1]!)} l`)
    else if (kind === 'a' || kind === 'A') {
      const [dx, dy] = kind === 'a' ? [v[5]!, v[6]!] : [v[5]! - x, v[6]! - y], k = 0.5523
      // (a quarter of a circle, clockwise)
      const first: Point = dx * dy > 0 ? [x + dx * k, y] : [x, y + dy * k], second: Point = dx * dy > 0 ? [x + dx, y + dy * (1 - k)] : [x + dx * (1 - k), y + dy]
      out.push(`${n(first[0])} ${n(NOTE - first[1])} ${n(second[0])} ${n(NOTE - second[1])} ${to(x + dx, y + dy)} c`)
    } else if (kind === 'z') out.push('h')
  }
  return out.join(' ')
}

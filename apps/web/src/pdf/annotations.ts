// The annotations a file has, as what's marked up here: to be moved, changed and taken away like those made here. What this app can't
// draw as it is (a stamp, a cloud) can only be taken away. A form's fields are among them too, those for text to be changed; links aren't.
import { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFString, type PDFObject } from '@cantoo/pdf-lib'
import { around, mapped, NOTE, type Box, type Markup, type Point } from '../markup'
import { shapeIn, type Contour } from '../shapes'
import { nameOf, ORIGINAL, OWN, type Own } from './annotate'
import { fullName, inherited, stateText } from './form-fields'
import { placeOn } from './arrange'

const N = (name: string) => PDFName.of(name)
const KINDS = ['Highlight', 'Underline', 'StrikeOut', 'Square', 'Circle', 'Polygon', 'PolyLine', 'Line', 'Ink', 'Text', 'FreeText', 'Stamp', 'Squiggly', 'Caret']
/** Whether one could be among them */
export const isMark = (subtype: string) => KINDS.includes(subtype)

const hex = (v: number[]) => `#${v.map((c) => Math.round(Math.max(0, Math.min(1, c)) * 255).toString(16).padStart(2, '0')).join('')}`

/** Each page's, by its index */
export async function readAnnotations(file: ArrayBuffer): Promise<Map<number, Markup[]>> {
  const doc = await PDFDocument.load(file, { updateMetadata: false }), found = new Map<number, Markup[]>(), pictures: Promise<void>[] = []
  doc.getPages().forEach(({ node }, index) => {
    const list = node.lookup(N('Annots'))
    if (!(list instanceof PDFArray)) return
    for (const name of ['MediaBox', 'CropBox', 'Rotate']) { const value = node.getInheritableAttribute(N(name)); if (value) node.set(N(name), value) }
    const turned = node.lookup(N('Rotate')), rotate = turned instanceof PDFNumber ? turned.asNumber() : 0, { at, size } = placeOn(node, rotate)
    const [o, r, d] = [at(0, 0), at(1, 0), at(0, 1)], [ax, ay, bx, by] = [r[0] - o[0], r[1] - o[1], d[0] - o[0], d[1] - o[1]], det = ax * by - ay * bx
    /** From the page's own units to parts of it as it's shown */
    const part = (x: number, y: number): Point => [((x - o[0]) * by - (y - o[1]) * bx) / det, ((y - o[1]) * ax - (x - o[0]) * ay) / det]
    const marks: Markup[] = []
    for (const ref of list.asArray()) {
      const a = ref instanceof PDFRef && doc.context.lookup(ref)
      if (!(a instanceof PDFDict)) continue
      try {
        const mark = read(a, nameOf(ref as PDFRef), part, size, rotate)
        if (!mark) continue
        marks.push(mark)
        // (a picture's image is read as it is in the file, after the rest)
        if (mark.kind === 'picture') pictures.push(pictureIn(a).then((made) => {
          if (made) mark.picture = { ...mark.picture, ...made }
          else marks.splice(marks.indexOf(mark), 1, { id: mark.id, annot: mark.annot, kind: 'other', box: mark.box, color: '#000000', opacity: mark.opacity, time: mark.time })
        }))
      } catch { /* not as it should be: it's left alone */ }
    }
    if (marks.length) found.set(index, marks)
  })
  await Promise.all(pictures)
  return found
}

/** A picture this app put on a page: what it was made from if that's there, else the image it is (as a file the browser shows) */
async function pictureIn(a: PDFDict): Promise<{ blob: Blob; width: number; height: number } | null> {
  const original = a.lookup(N(ORIGINAL)), ap = a.lookup(N('AP')), look = ap instanceof PDFDict ? ap.lookup(N('N')) : undefined
  const resources = look instanceof PDFRawStream ? look.dict.lookup(N('Resources')) : undefined, xobjects = resources instanceof PDFDict ? resources.lookup(N('XObject')) : undefined
  for (const image of [original, xobjects instanceof PDFDict ? xobjects.lookup(N('Im')) : undefined]) {
    const made = image instanceof PDFRawStream ? await fileOf(image).catch(() => null) : null
    if (made) return made
  }
  return null
}

/** An image of a file as a file again: a JPEG as it is, one of RGB or grey (with what shows through, or not) as a PNG */
async function fileOf(image: PDFRawStream): Promise<{ blob: Blob; width: number; height: number } | null> {
  const get = (key: string, from = image.dict) => from.lookup(N(key)), num = (o?: PDFObject) => (o instanceof PDFNumber ? o.asNumber() : 0)
  const filter = get('Filter'), filters = filter instanceof PDFArray ? filter.asArray().map((_, i) => filter.lookup(i)) : filter ? [filter] : [], width = num(get('Width')), height = num(get('Height'))
  const names = filters.map((f) => (f instanceof PDFName ? f.decodeText() : '')), mask = get('SMask')
  if (!width || !height || get('Subtype') !== N('Image')) return null
  if (names.length === 1 && names[0] === 'DCTDecode' && !mask) return { blob: new Blob([image.contents.slice()], { type: 'image/jpeg' }), width, height }
  const channels = (stream: PDFRawStream) => {
    const space = get('ColorSpace', stream.dict), count = space === N('DeviceRGB') ? 3 : space === N('DeviceGray') ? 1 : 0, parms = get('DecodeParms', stream.dict)
    if (!count || num(get('BitsPerComponent', stream.dict)) !== 8 || parms || num(get('Width', stream.dict)) !== width || num(get('Height', stream.dict)) !== height) return null
    const v = (get('Filter', stream.dict) ? decodePDFRawStream(stream).decode() : stream.contents)
    return v.length >= width * height * count ? { v, count } : null
  }
  if (!names.every((f) => f === 'FlateDecode') || names.length > 1) return null
  const colour = channels(image), alpha = mask instanceof PDFRawStream ? channels(mask) : null
  if (!colour || (mask && alpha?.count !== 1)) return null
  const pixels = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    const c = colour.v, k = colour.count
    pixels[i * 4] = c[i * k]!
    pixels[i * 4 + 1] = c[i * k + (k > 1 ? 1 : 0)]!
    pixels[i * 4 + 2] = c[i * k + (k > 1 ? 2 : 0)]!
    pixels[i * 4 + 3] = alpha ? alpha.v[i]! : 255
  }
  const canvas = new OffscreenCanvas(width, height)
  canvas.getContext('2d')!.putImageData(new ImageData(pixels, width, height), 0, 0)
  return { blob: await canvas.convertToBlob({ type: 'image/png' }), width, height }
}

function read(a: PDFDict, annot: string, part: (x: number, y: number) => Point, size: { width: number; height: number }, rotate: number): Markup | null {
  const get = (key: string, from = a) => from.lookup(N(key)), name = (o?: PDFObject) => (o instanceof PDFName ? o.decodeText() : '')
  const num = (o: PDFObject | undefined, other: number) => (o instanceof PDFNumber ? o.asNumber() : other), text = (o?: PDFObject) => (o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : '')
  const nums = (o?: PDFObject) => (o instanceof PDFArray ? o.asArray().map((_, i) => num(o.lookup(i), 0)) : [])
  const points = (v: number[]): Point[] => Array.from({ length: v.length >> 1 }, (_, i) => part(v[2 * i]!, v[2 * i + 1]!))
  const colorOf = (o?: PDFObject) => { const v = nums(o); return v.length === 1 ? hex([v[0]!, v[0]!, v[0]!]) : v.length === 3 ? hex(v) : v.length === 4 ? hex(v.slice(0, 3).map((c) => (1 - c) * (1 - v[3]!))) : undefined }
  const subtype = name(get('Subtype')), flags = num(get('F'), 0)
  if (subtype === 'Widget') {
    const rect = points(nums(get('Rect'))), kind = name(inherited(a, 'FT'))
    if (flags & 2 || rect.length !== 2 || !['Tx', 'Btn', 'Ch', 'Sig'].includes(kind)) return null
    const box = around(rect), mk = get('MK'), about = (key: string) => (mk instanceof PDFDict ? mk.lookup(N(key)) : undefined), border = get('BS'), look = `${text(inherited(a, 'DA'))} `, named = fullName(a), base = { id: annot, annot, color: '#000000', opacity: 1, time: 0 }
    if (!named || box.width * size.width < 1 || box.height * size.height < 1) return null
    const ff = num(inherited(a, 'Ff'), 0), other: Markup = { ...base, kind: 'other', box, form: true }, ap = get('AP'), looks = ap instanceof PDFDict ? ap.lookup(N('N')) : undefined, on = looks instanceof PDFDict ? looks.keys().find((k) => k !== N('Off')) : undefined, value = inherited(a, 'V')
    // (a button that does something, one that's signed, or buttons told apart in another way: they can only be taken away)
    if ((kind === 'Sig' && value) || (kind === 'Btn' && (ff & 65536 || !on || inherited(a, 'Opt')))) return other
    const type = kind === 'Tx' ? undefined : kind === 'Sig' ? 'sign' : kind === 'Btn' ? (ff & 32768 ? 'radio' : 'check') : ff & 131072 ? 'choice' : 'list', options = inherited(a, 'Opt'), shown = (o?: PDFObject) => (o instanceof PDFArray ? text(o.lookup(1)) : text(o))
    const rgb = /((?:[\d.]+\s+){3})rg/.exec(look)?.[1]?.trim().split(/\s+/).map(Number), gray = Number(/([\d.]+)\s+g\s/.exec(look)?.[1] ?? 0)
    return {
      ...base, color: hex(rgb ?? [gray, gray, gray]), kind: 'field', box, ...(type && { type }), ...(on && kind === 'Btn' && { on: stateText(on) }), ...(kind === 'Ch' && { options: options instanceof PDFArray ? options.asArray().map((_, i) => shown(options.lookup(i))) : [], several: !!(ff & 2097152) || undefined }), name: named, was: named, value: kind === 'Btn' ? (value instanceof PDFName ? stateText(value) : 'Off') : value instanceof PDFArray ? text(value.lookup(0)) : text(value), initial: text(inherited(a, 'DV')) || undefined, hint: text(get('TU')) || undefined, size: Number(/([\d.]+)\s+Tf/.exec(look)?.[1] ?? 0), multiline: !!(num(inherited(a, 'Ff'), 0) & 4096) || undefined,
      align: (['left', 'center', 'right'] as const)[num(inherited(a, 'Q'), 0)] ?? 'left', fill: colorOf(about('BG')), edge: colorOf(about('BC')) ?? '#8a8a8a', width: about('BC') ? (border instanceof PDFDict ? num(get('W', border), 1) : 1) : 0, way: ((((num(about('R'), 0) - rotate) / 90) % 4) + 4) % 4,
    }
  }
  // (hidden, locked, or an answer to another, which goes where that goes)
  if (!isMark(subtype) || flags & (2 | 32 | 64 | 128) || a.has(N('IRT'))) return null
  const corners = points(nums(get('Rect')))
  if (corners.length !== 2) return null
  const box = around(corners), border = get('BS'), old = nums(get('Border')), date = text(get('M'))
  const when = get('M'), time = when instanceof PDFString || when instanceof PDFHexString ? (() => { try { return when.decodeDate().getTime() } catch { return 0 } })() : 0
  const common = { id: annot, annot, color: colorOf(get('C')) ?? '#000000', opacity: num(get('CA'), 1), time }
  const width = border instanceof PDFDict ? num(get('W', border), 1) : (old[2] ?? 1), fill = colorOf(get('IC')), other: Markup = { ...common, kind: 'other', box }
  const dashed = (border instanceof PDFDict && name(get('S', border)) === 'D') || get('BE') instanceof PDFDict // (or a cloud)

  const mine = text(a.lookup(N(OWN)))
  if (mine) {
    const own = JSON.parse(mine) as Own, turns = (((((rotate - own.rotate) / 90) % 4) + 4) % 4)
    if (own.date === date || text(get('M')) === own.date) {
      const [o, r, d] = own.place as [[number, number], [number, number], [number, number]], to = ([x, y]: Point) => part(o[0] + x * (r[0] - o[0]) + y * (d[0] - o[0]), o[1] + x * (r[1] - o[1]) + y * (d[1] - o[1])), mark = { ...mapped(own.mark, to), id: annot, annot }
      // (its page may have been turned as it was saved: it's upright when that's turned back)
      return mark.kind === 'text' ? { ...mark, turn: (((mark.turn - turns) % 4) + 4) % 4 } : mark.kind === 'picture' ? { ...mark, way: (((mark.way - turns) % 4) + 4) % 4 } : mark
    }
  }
  if (subtype === 'Highlight' || subtype === 'Underline' || subtype === 'StrikeOut') {
    const all = points(nums(get('QuadPoints'))), lines: Box[] = []
    let turn = 0
    for (let i = 0; i + 3 < all.length; i += 4) {
      const four = all.slice(i, i + 4), b = around(four), on = [(four[1]![0] - four[0]![0]) * size.width, (four[1]![1] - four[0]![1]) * size.height] as const
      if (Math.min(Math.abs(on[0]), Math.abs(on[1])) > 0.12 * Math.max(Math.abs(on[0]), Math.abs(on[1]))) return other // (aslant)
      if (!i) turn = Math.abs(on[0]) >= Math.abs(on[1]) ? (on[0] >= 0 ? 0 : 2) : on[1] > 0 ? 1 : 3
      lines.push(b)
    }
    return lines.length ? { ...common, kind: ({ Highlight: 'highlight', Underline: 'underline', StrikeOut: 'strike' } as const)[subtype], lines, turn, text: text(get('Contents')) } : other
  }
  if (subtype === 'Square' || subtype === 'Circle') {
    if (dashed) return other
    // (its line is within its box, unless that says how far in)
    const rd = nums(get('RD')), [x0, y0, x1, y1] = nums(get('Rect')) as [number, number, number, number], inset = rd.length === 4 ? rd : [width / 2, width / 2, width / 2, width / 2]
    const b = around([part(Math.min(x0, x1) + inset[0]!, Math.min(y0, y1) + inset[1]!), part(Math.max(x0, x1) - inset[2]!, Math.max(y0, y1) - inset[3]!)]), shape = subtype === 'Square' ? 'rect' : 'ellipse'
    return { ...common, kind: 'shape', shape, contours: shapeIn(shape, b, size.width / size.height), width, fill }
  }
  if (subtype === 'Polygon' || subtype === 'PolyLine') {
    const nodes = points(nums(get('Vertices'))).map((at) => ({ at })), le = get('LE'), ends = subtype === 'PolyLine' && le instanceof PDFArray ? [0, 1].map((i) => name(le.lookup(i)) || 'None') : ['None', 'None'], head = ends.map((e) => /^(Open|Closed)Arrow$/.test(e))
    if (dashed || nodes.length < 2 || ends.some((e, i) => e !== 'None' && !head[i])) return other
    if (head[0] && !head[1]) nodes.reverse()
    return { ...common, kind: 'shape', shape: 'path', contours: [{ nodes, closed: subtype === 'Polygon' }] satisfies Contour[], width, fill: subtype === 'Polygon' ? fill : undefined, ...(head[0] || head[1] ? { heads: head[0] && head[1] ? 'both' : 'end' } : {}) }
  }
  if (subtype === 'Line') {
    const [from, to] = points(nums(get('L'))), le = get('LE'), ends = le instanceof PDFArray ? [0, 1].map((i) => name(le.lookup(i)) || 'None') : ['None', 'None'], head = ends.map((e) => /^(Open|Closed)Arrow$/.test(e))
    if (!from || !to || dashed || a.has(N('LL')) || ends.some((e, i) => e !== 'None' && !head[i])) return other
    if (!head[0] && !head[1]) return { ...common, kind: 'line', from, to, width }
    return { ...common, kind: 'arrow', width, ...(head[1] ? { from, to } : { from: to, to: from }), ...(head[0] && head[1] ? { both: true } : {}) }
  }
  if (subtype === 'Ink') {
    const list = get('InkList'), strokes = list instanceof PDFArray ? list.asArray().map((_, i) => points(nums(list.lookup(i)))).filter((s) => s.length) : []
    return strokes.length && !dashed ? { ...common, kind: 'ink', strokes, width } : other
  }
  if (subtype === 'Stamp' && name(get('Name')) === 'pdfcat') return stampOf(a, common, part, size) ?? other
  if (subtype === 'Text') return { ...common, kind: 'note', color: colorOf(get('C')) ?? '#ffd83b', text: text(get('Contents')).replace(/\r\n?/g, '\n'), bare: !a.has(N('AP')), at: [box.left + box.width / 2 - NOTE / 2 / size.width, box.top + box.height / 2 - NOTE / 2 / size.height] }
  if (subtype === 'FreeText') {
    const said = text(get('Contents')).replace(/\r\n?/g, '\n')
    if (a.has(N('CL')) || !said || dashed) return other // (with a line that points somewhere)
    const look = `${text(get('DA'))} `, style = text(get('DS')), numbers = (s: string) => s.trim().split(/\s+/).map(Number)
    const rgb = /((?:[\d.]+\s+){3})rg/.exec(look)?.[1], gray = /([\d.]+)\s+g\s/.exec(look)?.[1], css = /(?:^|;)\s*color:\s*(#[\da-f]{6})/i.exec(style)?.[1]
    const color = css?.toLowerCase() ?? (rgb ? hex(numbers(rgb)) : gray ? hex([Number(gray), Number(gray), Number(gray)]) : '#000000'), behind = colorOf(get('C'))
    return {
      ...common, kind: 'text', color, box, text: said, size: Number(/([\d.]+)\s+Tf/.exec(look)?.[1]) || Number(/([\d.]+)pt/.exec(style)?.[1]) || 12, turn: ((((num(get('Rotate'), 0) - rotate) / 90) % 4) + 4) % 4, align: `top ${(['left', 'center', 'right'] as const)[num(get('Q'), 0)] ?? 'left'}`,
      fill: behind === color ? undefined : behind, width: border instanceof PDFDict || old.length ? width : 0,
    }
  }
  return other
}

/** A picture put on a page by this app before it said what it was (or changed elsewhere since): where it is, from how it's drawn */
function stampOf(a: PDFDict, common: { id: string; annot: string; color: string; opacity: number; time: number }, part: (x: number, y: number) => Point, size: { width: number; height: number }): Markup | null {
  const ap = a.lookup(N('AP')), look = ap instanceof PDFDict ? ap.lookup(N('N')) : undefined
  if (!(look instanceof PDFRawStream)) return null
  const code = new TextDecoder().decode(look.dict.has(N('Filter')) ? decodePDFRawStream(look).decode() : look.contents), matrix = /((?:-?[\d.]+\s+){6})cm\s*\/Im\s+Do/.exec(code)?.[1]?.trim().split(/\s+/).map(Number)
  if (!matrix || matrix.length !== 6 || matrix.some((v) => !Number.isFinite(v))) return null
  // (its corners as it's shown, in pt: where it starts, and those to its right and above it, as it's up)
  const [ma, mb, mc, md, me, mf] = matrix as [number, number, number, number, number, number], shown = (x: number, y: number) => { const [px, py] = part(x, y); return [px * size.width, py * size.height] as const }
  const o = shown(me, mf), e = shown(me + ma, mf + mb), u = shown(me + mc, mf + md), across = [e[0] - o[0], e[1] - o[1]] as const, up = [u[0] - o[0], u[1] - o[1]] as const
  const long = Math.hypot(...across), high = Math.hypot(...up), angle = (Math.atan2(across[1], across[0]) * 180) / Math.PI
  if (long < 0.5 || high < 0.5) return null
  // (turned a quarter at a time, and by what's left, clockwise)
  const way = (((Math.round(-angle / 90) % 4) + 4) % 4), rest = ((((angle + 90 * way) % 360) + 540) % 360) - 180, [w, h] = way % 2 ? [high, long] : [long, high], middle = [(e[0] + u[0]) / 2, (e[1] + u[1]) / 2]
  const box = { left: (middle[0]! - w / 2) / size.width, top: (middle[1]! - h / 2) / size.height, width: w / size.width, height: h / size.height }
  return { ...common, kind: 'picture', box, way, ...(Math.abs(rest) > 0.01 && { turned: rest }), picture: { blob: new Blob(), width: 1, height: 1, name: 'picture' } }
}

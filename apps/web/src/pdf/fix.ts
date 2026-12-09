// Pages of a file turned by any angle, and their light evened out. Nothing in them is drawn anew: what there is is turned as it is, and over it lies what
// makes paper white (each place divided by how light it is there) and ink black. Links and marks on them go along.
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRef, PDFStream, type PDFObject } from '@cantoo/pdf-lib'

type Point = [number, number]
export type PageFix = {
  index: number
  /** clockwise, in degrees, about its middle */
  angle: number
  /** as big as it's to be then, as it's shown (pt) */
  size?: { width: number; height: number }
  /** a picture of what's missing to white, and its corners (pt); how dark black is, of what's white then */
  tone?: { missing: Blob; place: { corner: Point; right: Point; bottom: Point }; black: number }
}
type Matrix = [number, number, number, number, number, number]
const N = (name: string) => PDFName.of(name), n = (v: number) => String(Math.round(v * 1e5) / 1e5)
const after = (a: Matrix, b: Matrix): Matrix => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]]
const to = (m: Matrix, x: number, y: number): Point => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
const around = (points: Point[]) => { const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]); return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as const }
const cornersOf = ([a, b, c, d]: readonly [number, number, number, number]): Point[] => [[a, b], [c, b], [c, d], [a, d]]
const numbers = (o: PDFObject | undefined) => (o instanceof PDFArray ? Array.from({ length: o.size() }, (_, i) => { const v = o.lookup(i); return v instanceof PDFNumber ? v.asNumber() : 0 }) : [])

export async function fixPages(file: ArrayBuffer, fixes: PageFix[]): Promise<Uint8Array> {
  const doc = await PDFDocument.load(file, { updateMetadata: false }), { context } = doc, pages = doc.getPages()
  const own = (d: PDFObject | undefined) => { const made = context.obj({}) as PDFDict; if (d instanceof PDFDict) for (const [k, v] of d.entries()) made.set(k, v); return made }
  for (const { index, angle, size, tone } of fixes) {
    const page = pages[index]!, { node } = page, media = page.getMediaBox(), crop = page.getCropBox()
    const left = Math.max(media.x, crop.x), low = Math.max(media.y, crop.y), right = Math.min(media.x + media.width, crop.x + crop.width), top = Math.min(media.y + media.height, crop.y + crop.height), cx = (left + right) / 2, cy = (low + top) / 2
    const c = Math.cos((angle * Math.PI) / 180), s = Math.sin((angle * Math.PI) / 180), turn: Matrix = [c, -s, s, c, cx - c * cx - s * cy, cy + s * cx - c * cy]
    let box = [left, low, right, top] as const
    if (size) {
      const aside = page.getRotation().angle % 180 !== 0, [w, h] = aside ? [size.height, size.width] : [size.width, size.height]
      box = [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2]
      for (const name of ['MediaBox', 'CropBox']) node.set(N(name), context.obj([...box]))
      for (const name of ['BleedBox', 'TrimBox', 'ArtBox']) node.delete(N(name))
    }
    // (other pages may have the same resources: these are this one's)
    const resources = own(node.Resources()), rect = `${n(box[0] - 2)} ${n(box[1] - 2)} ${n(box[2] - box[0] + 4)} ${n(box[3] - box[1] + 4)} re` /* (all of it, also where a pixel is only half on it) */
    const named = (kind: string, name: string, thing: PDFObject) => { const all = own(resources.lookup(N(kind))); while (all.has(N(name))) name += '_'; all.set(N(name), thing); resources.set(N(kind), all); return name }
    let white = '', light = '', black = ''
    if (tone) {
      // (on white: where there's nothing at all, what's laid over it would be seen itself)
      white = `q 1 g ${rect} f Q\n`
      const image = await doc.embedJpg(await tone.missing.arrayBuffer())
      await image.embed()
      ;(context.lookup(image.ref) as PDFStream).dict.set(N('Interpolate'), context.obj(true))
      const { corner, right: r, bottom: b } = tone.place, over = (mode: string) => named('ExtGState', `Pdfcat${mode}`, context.obj({ Type: 'ExtGState', BM: mode, ca: 1 }))
      // (a little beyond its edges: half covered there, they'd be seen as a line)
      const bit = 0.004, across: Point = [r[0] - corner[0], r[1] - corner[1]], up: Point = [corner[0] - b[0], corner[1] - b[1]], wider = 1 + 2 * bit
      light = `q ${angle ? `${turn.map(n).join(' ')} cm ` : ''}/${over('ColorDodge')} gs ${[across[0] * wider, across[1] * wider, up[0] * wider, up[1] * wider, b[0] - (across[0] + up[0]) * bit, b[1] - (across[1] + up[1]) * bit].map(n).join(' ')} cm /${named('XObject', 'PdfcatLight', image.ref)} Do Q\n`
      black = `q /${over('ColorBurn')} gs ${n(1 - tone.black)} g ${rect} f Q\n`
      node.set(N('Group'), context.obj({ Type: 'Group', S: 'Transparency', CS: 'DeviceRGB' }))
    }
    // (what was cut off before doesn't come back into sight)
    const before = `${white}${angle ? `q ${turn.map(n).join(' ')} cm ${n(left)} ${n(low)} ${n(right - left)} ${n(top - low)} re W n\n` : ''}q\n`, behind = `\nQ\n${angle ? 'Q\n' : ''}${light}${black}`
    node.set(N('Resources'), resources)
    const had = node.get(N('Contents')), streams = had && context.lookup(had), add = (code: string) => context.register(context.flateStream(code))
    node.set(N('Contents'), context.obj([add(before), ...(streams instanceof PDFArray ? streams.asArray() : had ? [had] : []), add(behind)]))
    if (!angle) continue

    const annots = node.lookup(N('Annots'))
    for (const given of annots instanceof PDFArray ? annots.asArray() : []) {
      const d = context.lookup(given)
      if (!(d instanceof PDFDict)) continue
      const was = numbers(d.lookup(N('Rect')))
      if (was.length < 4) continue
      const at = around([[was[0]!, was[1]!], [was[2]!, was[3]!]]), kind = String(d.lookup(N('Subtype'))).slice(1)
      // (a field, and a note's sign, stay upright, where their middle comes to be)
      if (kind === 'Widget' || kind === 'Text' || kind === 'Popup') {
        const [x, y] = to(turn, (at[0] + at[2]) / 2, (at[1] + at[3]) / 2), w = (at[2] - at[0]) / 2, h = (at[3] - at[1]) / 2
        d.set(N('Rect'), context.obj([x - w, y - h, x + w, y + h]))
        continue
      }
      let now = around(cornersOf(at).map((p) => to(turn, ...p)))
      const pairs = (o: PDFObject | undefined) => { const v = numbers(o); return context.obj(v.flatMap((x, i) => (i % 2 ? [] : to(turn, x, v[i + 1] ?? 0)))) }
      for (const key of ['QuadPoints', 'Vertices', 'L', 'CL']) if (d.has(N(key))) d.set(N(key), pairs(d.lookup(N(key))))
      const ink = d.lookup(N('InkList'))
      if (ink instanceof PDFArray) d.set(N('InkList'), context.obj(Array.from({ length: ink.size() }, (_, i) => pairs(ink.lookup(i)))))
      // Its look: put where it was by its own box, then turned (as a copy: others may have the same)
      const looks = d.lookup(N('AP')), look = looks instanceof PDFDict ? looks.lookup(N('N')) : undefined
      if (look instanceof PDFStream) {
        const bounds = numbers(look.dict.lookup(N('BBox'))), m = numbers(look.dict.lookup(N('Matrix'))), own_ = (m.length === 6 ? m : [1, 0, 0, 1, 0, 0]) as Matrix
        if (bounds.length === 4) {
          const all = cornersOf(bounds as [number, number, number, number]), b = around(all.map((p) => to(own_, ...p))), sx = b[2] > b[0] ? (at[2] - at[0]) / (b[2] - b[0]) : 1, sy = b[3] > b[1] ? (at[3] - at[1]) / (b[3] - b[1]) : 1
          const made = after(after(own_, [sx, 0, 0, sy, at[0] - b[0] * sx, at[1] - b[1] * sy]), turn), copy = look.clone(context)
          copy.dict.set(N('Matrix'), context.obj([...made]))
          d.set(N('AP'), context.obj({ N: context.register(copy) as PDFRef }))
          now = around(all.map((p) => to(made, ...p)))
        }
      }
      d.set(N('Rect'), context.obj([...now]))
    }
  }
  return doc.save({ addDefaultPage: false, updateFieldAppearances: false })
}

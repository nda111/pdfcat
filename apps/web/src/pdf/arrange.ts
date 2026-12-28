// Writes a PDF of pages from one or more others: reordered, turned, some left out, some twice.
//
// One of the files (the base) is changed, rather than its pages copied to a new one, so what belongs to the whole
// document stays: bookmarks, links between pages, form fields, attachments, its title. The other files' pages are
// brought into it, with their bookmarks and form fields. What belonged to pages left out goes: anything no longer
// reachable is dropped, so nothing of a deleted page is left in the file.
import {
  PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNull, PDFNumber, PDFRawStream, PDFRef, PDFStream, PDFString,
  type PDFContext, type PDFObject,
} from '@cantoo/pdf-lib'
import type { Info } from '../documents'
import type { FieldValue } from '../form'
import type { Rule, Written } from '../marks'
import type { Markup } from '../markup'
import { annotate, forgetNames, nameAnnotations } from './annotate'
import { fillIn } from './fill'
import { dropWidgets } from './form-fields'
import type { Run } from './letters'
import { DRAWN, lineOf, readyToShape } from './pieces'
import { textWriter } from './real-text'

/** A page of the result: of which file, which one it was, and how far it's turned from how it was (clockwise, in 90° steps) */
export type ArrangedPage = { source: number; index: number; rotation: number; /** what's left of it, in parts of it as it was shown before that turn */ crop?: { left: number; top: number; width: number; height: number }; /** in the same parts */ markups?: Markup[]; /** annotations it has that are among those, or taken away */ without?: string[]; /** what's filled into its file's form */ fields?: Record<string, FieldValue>; /** a page of another of the files laid over it, the same size */ over?: { source: number; index: number }; /** how much wider it is than it was, at its right as it's shown (pt) */ margin?: number }
export type Arrangement = {
  pages: ArrangedPage[]
  base: number
  /** a document made of others' pages, rather than one opened: the base's attachments and the like aren't its own */
  derived: boolean
  /** its title, if not the base's */
  title?: string
  /** what's told about it, where that's another */
  info?: Info
  /** what's to be written on each of the pages */
  written?: Written | null
}

const N = (name: string) => PDFName.of(name)

export async function arrange(files: ArrayBuffer[], { pages, base, derived, title, info, written }: Arrangement): Promise<Uint8Array> {
  if (written) await readyToShape(written.fonts) // (HarfBuzz, for a script whose letters join: pieces.ts)
  const load = (file: number) => PDFDocument.load(files[file]!, { updateMetadata: false })
  const used = (file: number) => new Set(pages.filter((p) => p.source === file).map((p) => p.index))
  const doc = await load(base)
  const { context, catalog } = doc
  const count = doc.getPageCount()
  // (page labels, "i, ii, 1, 2", are given by position)
  if (pages.length !== count || pages.some((p, i) => p.source !== base || p.index !== i)) catalog.delete(N('PageLabels'))

  // (by what they're called in their own file: they're numbered anew, or copied, later)
  const name = (from: PDFDocument, file: number) => {
    for (const p of pages) if (p.source === file && p.without?.length) nameAnnotations(from.context, from.getPage(p.index).node, new Set(pages.flatMap((o) => (o.source === file && o.index === p.index ? (o.without ?? []) : []))))
  }
  const fill = (from: PDFDocument, file: number) => {
    const values = Object.assign({}, ...pages.flatMap((p) => (p.source === file && p.fields ? [p.fields] : []))) as Record<string, FieldValue>
    if (Object.keys(values).length && written) fillIn(from, values, written)
  }
  name(doc, base)
  fill(doc, base)

  const overlays = new Map<string, PDFRef>()
  for (const { over } of pages) {
    const key = over && `${over.source} ${over.index}`
    if (!over || overlays.has(key!)) continue
    const page = (await load(over.source)).getPage(over.index)
    const embedded = await doc.embedPage(page)
    await embedded.embed()
    overlays.set(key!, embedded.ref)
  }

  const refs = new Map([[base, tidy(doc, used(base))]])
  for (const file of new Set(pages.map((p) => p.source))) {
    if (file === base) continue
    const other = await load(file)
    name(other, file)
    fill(other, file)
    refs.set(file, graft(doc, other, tidy(other, used(file))))
  }

  const root = catalog.get(N('Pages')) as PDFRef
  const placed = new Map<PDFRef, { was: number; own: [string, PDFObject | undefined][] }>() // the pages in, how they were turned in their file, and what else of them is changed here
  const writer = written && textWriter(doc, written.fonts)
  const images = await Promise.all((written?.images ?? []).map(async (blob) => { const bytes = await blob.arrayBuffer(), made = await (blob.type === 'image/jpeg' ? doc.embedJpg(bytes) : doc.embedPng(bytes)); await made.embed(); return made.ref }))
  const marking: (() => void)[] = [], entered: Record<string, FieldValue> = {} // (what's in fields put there or changed)
  const kids = pages.map(({ source, index, rotation, crop, markups, without, fields, over, margin }, at) => {
    let ref = refs.get(source)!.get(index)!
    const page = context.lookup(ref, PDFDict)
    const before = page.lookup(N('Rotate'))
    const first = placed.get(ref) ?? { was: before instanceof PDFNumber ? before.asNumber() : 0, own: ['CropBox', 'Contents', 'Resources'].map((key): [string, PDFObject | undefined] => [key, page.get(N(key))]) }, { was } = first
    if (placed.has(ref)) ref = again(context, page)
    else placed.set(ref, first)
    const now = context.lookup(ref, PDFDict)
    now.set(N('Rotate'), PDFNumber.of((((was + rotation) % 360) + 360) % 360))
    now.set(N('Parent'), root)
    for (const [key, value] of first.own) if (value) now.set(N(key), value); else now.delete(N(key))
    if (over) layOver(context, now, overlays.get(`${over.source} ${over.index}`)!)
    const place = placeOn(now, was)
    if (crop) cropTo(context, now, place.at, crop)
    const lines = written?.lines[at] ?? [], pictures = written?.pictures[at] ?? []
    if (lines.length || pictures.length || written?.rules?.[at]?.length) writeOn(context, now, lines, written!.fonts, writer!, pictures, images, written!.rules?.[at], written!.drawn)
    if (margin) widen(context, now, margin)
    // (once all pages are there: one that's in twice is copied without them)
    if (markups?.length || without?.length) marking.push(() => {
      const made = annotate(context, catalog, now, markups ?? [], without ?? [], { ...place, rotate: was, ref }, written!, writer!, images)
      // (the buttons of a group have one value: which of them is on)
      for (const { name, field } of made) if (field.type !== 'sign' && !(field.type === 'radio' && name in entered && entered[name] !== 'Off')) entered[name] = fields?.[field.name] ?? field.value
    })
    return ref
  })
  for (const mark of marking) mark()
  if (Object.keys(entered).length) fillIn(doc, entered, written!)
  if (pages.some((p) => p.without?.length)) forgetNames(context)
  writer?.end()
  const tree = context.lookup(root, PDFDict)
  tree.set(N('Kids'), context.obj(kids))
  tree.set(N('Count'), PDFNumber.of(kids.length))

  if (derived) {
    for (const key of ['OpenAction', 'AA', 'AF']) catalog.delete(N(key))
    const names = catalog.lookup(N('Names'))
    if (names instanceof PDFDict) for (const key of ['EmbeddedFiles', 'JavaScript']) names.delete(N(key))
  }
  if (title !== undefined) {
    catalog.delete(N('Metadata'))
    context.trailerInfo.Info = undefined
    doc.setTitle(title)
  }
  if (info) {
    // (the same is told in the XMP too, where there's one: that goes, or the two would differ)
    catalog.delete(N('Metadata'))
    const there = context.trailerInfo.Info && context.lookup(context.trailerInfo.Info), told = there instanceof PDFDict && !info.bare ? there : context.obj({})
    const say = (key: string, text?: string) => { if (text) told.set(N(key), PDFHexString.fromText(text)); else if (text === '') told.delete(N(key)) }
    if (info.bare && there instanceof PDFDict) for (const key of ['Title', 'Author', 'Subject', 'Keywords']) { const value = there.get(N(key)); if (value) told.set(N(key), value) }
    say('Title', info.title)
    say('Author', info.author)
    say('Subject', info.subject)
    say('Keywords', info.keywords)
    if (!info.bare) told.set(N('ModDate'), PDFString.fromDate(new Date()))
    context.trailerInfo.Info = told.keys().length ? context.register(told) : undefined
  }
  sweep(context)
  return doc.save({ addDefaultPage: false, updateFieldAppearances: false })
}

/** Has only part of a page shown: what's drawn elsewhere stays in the file, as with any other editor's cropping */
function cropTo(context: PDFContext, page: PDFDict, at: ReturnType<typeof placeOn>['at'], { left, top, width, height }: NonNullable<ArrangedPage['crop']>) {
  const [ax, ay] = at(left, top), [bx, by] = at(left + width, top + height), round = (n: number) => Math.round(n * 1000) / 1000
  page.set(N('CropBox'), context.obj([Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)].map(round)))
}

/** Where things are on a page: from parts of it as it's shown, turned by `rotate`, to its own units; and how big that is */
export function placeOn(page: PDFDict, rotate: number) {
  const read = (key: string) => {
    const box = page.lookup(N(key))
    if (!(box instanceof PDFArray) || box.size() !== 4) return null
    const [a, b, c, d] = [0, 1, 2, 3].map((i) => box.lookup(i, PDFNumber).asNumber()) as [number, number, number, number]
    return [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)] as const
  }
  const media = read('MediaBox') ?? [0, 0, 612, 792], own = read('CropBox') ?? media
  // (what's shown of it now: a crop box may reach beyond the page)
  const both = [Math.max(media[0], own[0]), Math.max(media[1], own[1]), Math.min(media[2], own[2]), Math.min(media[3], own[3])] as const
  const [x0, y0, x1, y1] = both[2] > both[0] && both[3] > both[1] ? both : media
  // A place on the page as it's shown, in its own units
  const at = (u: number, v: number) => {
    const [x, y] = ({ 0: [u, 1 - v], 90: [v, u], 180: [1 - u, v], 270: [1 - v, 1 - u] } as Record<number, [number, number]>)[((rotate % 360) + 360) % 360]!
    return [x0 + x * (x1 - x0), y0 + y * (y1 - y0)] as const
  }
  const unit = page.lookup(N('UserUnit')), by = unit instanceof PDFNumber ? unit.asNumber() : 1, side = rotate % 180 !== 0
  return { at, size: { width: (side ? y1 - y0 : x1 - x0) * by, height: (side ? x1 - x0 : y1 - y0) * by } }
}

/** Writes lines on a page: over what's there, or under it. They're upright as the page is shown, whichever way it's turned. */
function writeOn(context: PDFContext, page: PDFDict, lines: Written['lines'][number], fonts: Written['fonts'], writer: ReturnType<typeof textWriter>, pictures: Written['pictures'][number], images: PDFRef[], rules: Rule[] = [], drawnIn: Written['drawn'] = {}) {
  const resources = page.lookup(N('Resources'))
  // (its own lists of what's used, not those shared with other pages)
  const own = PDFDict.fromMapWithContext(new Map(resources instanceof PDFDict ? resources.entries() : []), context)
  const list = (key: string) => {
    const there = own.lookup(N(key)), mine = PDFDict.fromMapWithContext(new Map(there instanceof PDFDict ? there.entries() : []), context)
    own.set(N(key), mine)
    return (start: string, value: PDFObject) => {
      let n = 1
      while (mine.has(N(`${start}${n}`))) n++
      mine.set(N(`${start}${n}`), value)
      return `/${start}${n}`
    }
  }
  const fontName = list('Font'), shadeName = list('ExtGState'), imageName = list('XObject'), shades = new Map<number, string>(), names = new Map<number, string>()
  page.set(N('Resources'), own)
  const box = [0, 1, 2, 3].map((i) => ((page.lookup(N('CropBox')) ?? page.lookup(N('MediaBox'))) as PDFArray).lookup(i, PDFNumber).asNumber())
  const [x0, y0, x1, y1] = [Math.min(box[0]!, box[2]!), Math.min(box[1]!, box[3]!), Math.max(box[0]!, box[2]!), Math.max(box[1]!, box[3]!)]
  const turned = page.lookup(N('Rotate'), PDFNumber).asNumber(), side = turned % 180 !== 0, height = side ? x1 - x0 : y1 - y0
  // From the page as it's shown (from its bottom left, upwards) to its own units
  const matrix = ({ 0: [1, 0, 0, 1, x0, y0], 90: [0, 1, -1, 0, x1, y0], 180: [-1, 0, 0, -1, x1, y1], 270: [0, -1, 1, 0, x0, y1] } as Record<number, number[]>)[turned]!
  // (each line in its pieces, pieces.ts: in the fonts that have its letters, and pictures of what none has)
  const runs: { under: boolean; run: Run }[] = [], letterPictures: { under: boolean; opacity: number; image: number; matrix: number[] }[] = []
  for (const l of lines) {
    const { pieces, end } = lineOf(l.text, l.faces ?? [l.font], fonts, { ...drawnIn[''], ...drawnIn[l.color] })
    const a = (l.turn * Math.PI) / 180, [cos, sin] = [Math.cos(a) * l.size, Math.sin(a) * l.size], back = l.anchor === 'middle' ? end / 2 : l.anchor === 'end' ? end : 0, down = 0.35 // (its middle, not its baseline, is at that place)
    const color = [1, 3, 5].map((i) => parseInt(l.color.slice(i, i + 2), 16) / 255) as [number, number, number]
    for (const p of pieces) {
      const along = p.start - back, ox = l.x + along * cos - down * sin, oy = l.y + along * sin + down * cos
      if ('face' in p) runs.push({ under: l.under, run: { face: p.face, glyphs: p.glyphs, actual: p.actual, end: p.end - p.start, matrix: [cos, sin, sin, -cos, ox, oy], color, alpha: l.opacity, space: false } })
      else {
        const w = p.end - p.start, foot = DRAWN.high - DRAWN.up
        letterPictures.push({ under: l.under, opacity: l.opacity, image: p.image, matrix: [w * cos, -w * sin, DRAWN.high * sin, DRAWN.high * cos, ox - foot * sin, height - oy - foot * cos] })
      }
    }
  }
  const add = (code: string) => context.register(context.flateStream(code))
  const drawn = (under: boolean) => {
    const some = runs.filter((r) => r.under === under).map((r) => r.run), n = (v: number) => String(Math.round(v * 10000) / 10000)
    const drawnPictures = pictures.filter((p) => p.under === under).map((p) => {
      if (!shades.has(p.opacity)) shades.set(p.opacity, shadeName('PdfcatShade', context.obj({ Type: 'ExtGState', ca: p.opacity })))
      if (!names.has(p.image)) names.set(p.image, imageName('PdfcatImage', images[p.image]!))
      // (from its middle, turned; upwards)
      const a = (-p.turn * Math.PI) / 180, [cos, sin] = [Math.cos(a), Math.sin(a)], x = p.x, y = height - p.y
      return `q ${shades.get(p.opacity)} gs ${[cos * p.width, sin * p.width, -sin * p.height, cos * p.height, x - (cos * p.width - sin * p.height) / 2, y - (sin * p.width + cos * p.height) / 2].map(n).join(' ')} cm ${names.get(p.image)} Do Q`
    }).join('\n')
    const drawnLetters = letterPictures.filter((p) => p.under === under).map((p) => {
      if (!shades.has(p.opacity)) shades.set(p.opacity, shadeName('PdfcatShade', context.obj({ Type: 'ExtGState', ca: p.opacity })))
      if (!names.has(p.image)) names.set(p.image, imageName('PdfcatImage', images[p.image]!))
      return `q ${shades.get(p.opacity)} gs ${p.matrix.map(n).join(' ')} cm ${names.get(p.image)} Do Q`
    }).join('\n')
    const drawnRules = under ? '' : rules.map((l) => `${[1, 3, 5].map((i) => n(parseInt(l.color.slice(i, i + 2), 16) / 255)).join(' ')} RG ${n(l.width)} w ${n(l.x0)} ${n(height - l.y0)} m ${n(l.x1)} ${n(height - l.y1)} l S`).join('\n')
    if (!some.length && !drawnPictures && !drawnRules && !drawnLetters) return []
    const code = writer.code(some, height, { font: (ref) => fontName('PdfcatFont', ref), shade: (ca) => shadeName('PdfcatShade', context.obj({ Type: 'ExtGState', ca })) })
    return [add(`/Artifact BMC q ${matrix.join(' ')} cm\n${drawnPictures}\n${drawnRules}\n${code}\n${drawnLetters}\nQ EMC\n`)]
  }
  const there = page.lookup(N('Contents')), raw = page.get(N('Contents')), before = there instanceof PDFArray ? there.asArray() : raw ? [raw] : []
  page.set(N('Contents'), context.obj([...drawn(true), add('q\n'), ...before, add('\nQ\n'), ...drawn(false)]))
}

/** Makes a page wider, at its right as it's shown */
function widen(context: PDFContext, page: PDFDict, by: number) {
  const unit = page.lookup(N('UserUnit')), more = by / (unit instanceof PDFNumber ? unit.asNumber() : 1), turned = page.lookup(N('Rotate'), PDFNumber).asNumber()
  const of = (key: string) => { const box = page.lookup(N(key)); if (!(box instanceof PDFArray)) return null; const [a, b, c, d] = [0, 1, 2, 3].map((i) => box.lookup(i, PDFNumber).asNumber()) as [number, number, number, number]; return [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)] as [number, number, number, number] }
  const media = of('MediaBox') ?? [0, 0, 612, 792], box = of('CropBox') ?? [...media], side = ({ 0: 2, 90: 3, 180: 0, 270: 1 } as Record<number, number>)[turned]!
  box[side]! += side > 1 ? more : -more
  media[side] = side > 1 ? Math.max(media[side]!, box[side]!) : Math.min(media[side]!, box[side]!)
  page.set(N('MediaBox'), context.obj(media))
  page.set(N('CropBox'), context.obj(box))
  for (const key of ['BleedBox', 'TrimBox', 'ArtBox']) page.delete(N(key))
}

/** Draws another page over this one, as a whole. (What it shares with others, its list of resources say, is copied first.) */
function layOver(context: PDFContext, page: PDFDict, overlay: PDFRef) {
  const own = (holder: PDFDict, key: string) => {
    const there = holder.lookup(N(key))
    const copy = PDFDict.fromMapWithContext(new Map(there instanceof PDFDict ? there.entries() : []), context)
    holder.set(N(key), copy)
    return copy
  }
  own(own(page, 'Resources'), 'XObject').set(N('PdfcatOver'), overlay)
  const box = page.lookup(N('CropBox')) ?? page.lookup(N('MediaBox'))
  const [x, y] = box instanceof PDFArray ? [0, 1].map((i) => box.lookup(i, PDFNumber).asNumber()) : [0, 0]
  const drawn = page.get(N('Contents')), streams = page.lookup(N('Contents'))
  const add = (code: string) => context.register(context.flateStream(code))
  page.set(N('Contents'), context.obj([add('q\n'), ...(streams instanceof PDFArray ? streams.asArray() : drawn ? [drawn] : []), add(`\nQ q 1 0 0 1 ${x} ${y} cm /PdfcatOver Do Q\n`)]))
}

/** Leaves only some pages in a file, and nothing that was the others'; gives where each is */
function tidy(doc: PDFDocument, kept: Set<number>): Map<number, PDFRef> {
  const { context, catalog } = doc
  const old = doc.getPages()
  const inherited = ['Resources', 'MediaBox', 'CropBox', 'Rotate']
  // What pages take from the tree above them, written on each: the tree is made flat
  for (const { node } of old) {
    for (const name of inherited) {
      const value = node.getInheritableAttribute(N(name))
      if (value) node.set(N(name), value)
    }
  }
  const root = catalog.get(N('Pages')) as PDFRef
  const tree = context.lookup(root, PDFDict)
  for (const name of [...inherited, 'Parent']) tree.delete(N(name))
  tree.set(N('Kids'), context.obj([]))
  for (const { node } of old) node.set(N('Parent'), root)

  const gone = new Set(old.filter((_, i) => !kept.has(i)).map((p) => p.ref))
  if (gone.size) {
    dropFields(context, catalog, gone)
    dropBookmarks(context, catalog, gone)
    // (the tags for screen readers may spell out the deleted pages' text)
    for (const key of ['StructTreeRoot', 'MarkInfo', 'OpenAction']) catalog.delete(N(key))
    for (const ref of gone) context.delete(ref) // (links to them lead nowhere now)
  }
  return new Map([...kept].map((i) => [i, old[i]!.ref]))
}

/** A page once more: what's drawn is shared; its notes and links are copied, its form fields left out (a field is one) */
function again(context: PDFContext, page: PDFDict): PDFRef {
  const copy = PDFDict.fromMapWithContext(new Map(page.entries()), context)
  const ref = context.register(copy)
  copy.delete(N('StructParents'))
  const annots = page.lookup(N('Annots'))
  if (annots instanceof PDFArray) {
    copy.set(N('Annots'), context.obj(annots.asArray().flatMap((_, i) => {
      const annot = annots.lookup(i)
      if (!(annot instanceof PDFDict) || [N('Widget'), N('Popup')].includes(annot.lookup(N('Subtype')) as PDFName)) return []
      const own = PDFDict.fromMapWithContext(new Map(annot.entries()), context)
      for (const key of ['Popup', 'IRT', 'StructParent']) own.delete(N(key))
      own.set(N('P'), ref)
      return [context.register(own)]
    })))
  }
  return ref
}

/** Brings another file's pages into a document, with their bookmarks, form fields and layers; gives where each is now */
function graft(into: PDFDocument, from: PDFDocument, pages: Map<number, PDFRef>): Map<number, PDFRef> {
  const { context, catalog } = into
  spellOutDestinations(from)

  const refs = new Map<PDFRef, PDFRef>([[from.catalog.get(N('Pages')) as PDFRef, catalog.get(N('Pages')) as PDFRef]])
  const todo: [PDFRef, PDFRef][] = []
  const copy = (o: PDFObject): PDFObject => {
    if (o instanceof PDFRef) {
      let ref = refs.get(o)
      if (!ref) {
        refs.set(o, (ref = context.nextRef()))
        todo.push([o, ref]) // (not followed here: a long chain of them would go too deep)
      }
      return ref
    }
    if (o instanceof PDFRawStream) return PDFRawStream.of(copy(o.dict) as PDFDict, o.getContents())
    if (o instanceof PDFArray) return context.obj(o.asArray().map(copy))
    if (o instanceof PDFDict) {
      // (their places in the tags for screen readers, which stay behind)
      const entries = o.entries().filter(([key]) => key !== N('StructParents') && key !== N('StructParent'))
      return PDFDict.fromMapWithContext(new Map(entries.map(([key, value]) => [key, copy(value)])), context)
    }
    return o
  }
  const settle = () => {
    for (let next = todo.pop(); next; next = todo.pop()) {
      const object = from.context.lookup(next[0])
      context.assign(next[1], object ? copy(object) : PDFNull)
    }
  }

  // Bookmarks: after those there
  const theirs = from.catalog.lookup(N('Outlines')), theirRef = from.catalog.get(N('Outlines'))
  const first = theirs instanceof PDFDict && theirs.get(N('First')), last = theirs instanceof PDFDict && theirs.get(N('Last'))
  if (theirRef instanceof PDFRef && first instanceof PDFRef && last instanceof PDFRef) {
    if (!(catalog.lookup(N('Outlines')) instanceof PDFDict)) catalog.set(N('Outlines'), context.register(context.obj({ Type: 'Outlines' })))
    const oursRef = catalog.get(N('Outlines'))
    const ours = catalog.lookup(N('Outlines'), PDFDict)
    if (oursRef instanceof PDFRef) {
      refs.set(theirRef, oursRef)
      const newFirst = copy(first) as PDFRef, newLast = copy(last) as PDFRef
      settle()
      const end = ours.get(N('Last'))
      if (end instanceof PDFRef) {
        context.lookup(end, PDFDict).set(N('Next'), newFirst)
        context.lookup(newFirst, PDFDict).set(N('Prev'), end)
      } else ours.set(N('First'), newFirst)
      ours.set(N('Last'), newLast)
      const lines = [ours, theirs as PDFDict].map((o) => o.lookup(N('Count'))).map((n) => (n instanceof PDFNumber ? Math.abs(n.asNumber()) : 0))
      ours.set(N('Count'), PDFNumber.of(lines[0]! + lines[1]!))
    }
  }

  // Form fields: one named as another there would be taken for the same field, so it's renamed
  const form = from.catalog.lookup(N('AcroForm'))
  if (form instanceof PDFDict && refsIn(form.lookup(N('Fields'))).length) {
    const there = catalog.lookup(N('AcroForm'))
    if (!(there instanceof PDFDict)) {
      catalog.set(N('AcroForm'), copy(form))
      settle()
    } else {
      const text = (o: PDFObject | undefined) => (o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : '')
      const ours = refsIn(there.lookup(N('Fields')))
      const names = new Set(ours.map((ref) => context.lookup(ref)).map((f) => (f instanceof PDFDict ? text(f.lookup(N('T'))) : '')))
      const added = refsIn(form.lookup(N('Fields'))).map((ref) => copy(ref) as PDFRef)
      settle()
      for (const ref of added) {
        const field = context.lookup(ref)
        if (!(field instanceof PDFDict)) continue
        const name = text(field.lookup(N('T')))
        let free = name
        for (let n = 2; names.has(free); n++) free = `${name} (${n})`
        if (free !== name) field.set(N('T'), PDFHexString.fromText(free))
        names.add(free)
      }
      there.set(N('Fields'), context.obj([...ours, ...added]))
      mergeFonts(context, there, form, copy)
      settle()
    }
  }

  // Layers: without the list of them, those switched off would show
  const layers = from.catalog.lookup(N('OCProperties'))
  if (layers instanceof PDFDict) {
    const there = catalog.lookup(N('OCProperties'))
    if (!(there instanceof PDFDict)) catalog.set(N('OCProperties'), copy(layers))
    else {
      const join = (a: PDFDict, b: PDFDict, key: string) => {
        const [x, y] = [a.lookup(N(key)), b.lookup(N(key))]
        if (y instanceof PDFArray) a.set(N(key), context.obj([...(x instanceof PDFArray ? x.asArray() : []), ...y.asArray().map(copy)]))
      }
      join(there, layers, 'OCGs')
      const [a, b] = [there.lookup(N('D')), layers.lookup(N('D'))]
      if (a instanceof PDFDict && b instanceof PDFDict) for (const key of ['ON', 'OFF', 'Order']) join(a, b, key)
    }
  }

  const there = new Map([...pages].map(([index, ref]) => [index, copy(ref) as PDFRef]))
  settle()
  return there
}

/** The fonts a form's fields are written in, brought along (those named alike are taken to be alike) */
function mergeFonts(context: PDFContext, into: PDFDict, from: PDFDict, copy: (o: PDFObject) => PDFObject) {
  const theirs = from.lookup(N('DR'))
  if (!(theirs instanceof PDFDict)) return
  const ours = into.lookup(N('DR'))
  if (!(ours instanceof PDFDict)) return into.set(N('DR'), copy(theirs))
  const [a, b] = [ours.lookup(N('Font')), theirs.lookup(N('Font'))]
  if (!(b instanceof PDFDict)) return
  if (!(a instanceof PDFDict)) return ours.set(N('Font'), copy(b))
  for (const [name, font] of b.entries()) if (!a.has(name)) a.set(name, copy(font))
}

/** Writes where links and bookmarks lead on each, in place of a name looked up in the file's own list */
function spellOutDestinations(doc: PDFDocument) {
  const named = namedDestinations(doc.catalog)
  if (!named.size) return
  const seen = new Set<PDFObject>()
  const visit = (o: PDFObject | undefined) => {
    if (o instanceof PDFArray) o.asArray().forEach(visit)
    if (!(o instanceof PDFDict) || seen.has(o)) return
    seen.add(o)
    for (const key of ['Dest', 'D']) {
      const name = o.lookup(N(key))
      if (key === 'D' && o.lookup(N('S')) !== N('GoTo')) continue
      if (!(name instanceof PDFName || name instanceof PDFString || name instanceof PDFHexString)) continue
      let to = named.get(name.decodeText())
      if (to instanceof PDFDict) to = to.lookup(N('D'))
      if (to) o.set(N(key), to)
    }
    o.values().forEach(visit)
  }
  for (const [, object] of doc.context.enumerateIndirectObjects()) visit(object)
}

const refsIn = (array: PDFObject | undefined) =>
  array instanceof PDFArray ? array.asArray().filter((o): o is PDFRef => o instanceof PDFRef) : []

/** Takes out the form fields that were on deleted pages only */
function dropFields(context: PDFContext, catalog: PDFDict, gone: Set<PDFRef>) {
  const widgets = new Set<PDFRef>()
  for (const ref of gone) for (const a of refsIn(context.lookup(ref, PDFDict).lookup(N('Annots')))) widgets.add(a)
  dropWidgets(context, catalog, widgets)
}

/** Takes out the bookmarks to deleted pages (one with others under it that stay is kept, leading nowhere) */
function dropBookmarks(context: PDFContext, catalog: PDFDict, gone: Set<PDFRef>) {
  const outlines = catalog.lookup(N('Outlines'))
  if (!(outlines instanceof PDFDict)) return
  const named = namedDestinations(catalog)

  const leadsToGone = (item: PDFDict) => {
    const action = item.lookup(N('A'))
    let dest = item.lookup(N('Dest')) ?? (action instanceof PDFDict ? action.lookup(N('D')) : undefined)
    if (dest instanceof PDFName || dest instanceof PDFString || dest instanceof PDFHexString) dest = named.get(dest.decodeText())
    if (dest instanceof PDFDict) dest = dest.lookup(N('D'))
    const page = dest instanceof PDFArray ? dest.get(0) : undefined
    return page instanceof PDFRef && gone.has(page)
  }

  const seen = new Set<PDFRef>()
  const prune = (parent: PDFDict): { count: number; shown: number; open: boolean } => {
    const left: { ref: PDFRef; item: PDFDict }[] = []
    let shown = 0 // how many lines it takes up, unfolded ones' children too
    for (let ref = parent.get(N('First')); ref instanceof PDFRef && !seen.has(ref); ) {
      seen.add(ref)
      const item = context.lookup(ref)
      if (!(item instanceof PDFDict)) break
      const under = prune(item)
      const dead = leadsToGone(item)
      if (dead) for (const key of ['Dest', 'A']) item.delete(N(key))
      if (!dead || under.count) {
        left.push({ ref, item })
        shown += 1 + (under.open ? under.shown : 0)
      }
      ref = item.get(N('Next'))
    }
    const count = parent.lookup(N('Count'))
    const open = parent === outlines || (count instanceof PDFNumber && count.asNumber() > 0)
    for (const key of ['First', 'Last', 'Count']) parent.delete(N(key))
    left.forEach(({ ref, item }, i) => {
      const prev = left[i - 1], next = left[i + 1]
      if (prev) item.set(N('Prev'), prev.ref)
      else {
        item.delete(N('Prev'))
        parent.set(N('First'), ref)
      }
      if (next) item.set(N('Next'), next.ref)
      else {
        item.delete(N('Next'))
        parent.set(N('Last'), ref)
      }
    })
    if (left.length) parent.set(N('Count'), PDFNumber.of(open ? shown : -shown))
    return { count: left.length, shown, open }
  }
  if (!prune(outlines).count) catalog.delete(N('Outlines'))
}

function namedDestinations(catalog: PDFDict) {
  const found = new Map<string, PDFObject | undefined>()
  const dests = catalog.lookup(N('Dests'))
  if (dests instanceof PDFDict) for (const key of dests.keys()) found.set(key.decodeText(), dests.lookup(key))
  const seen = new Set<PDFDict>()
  const walk = (node: PDFObject | undefined) => {
    if (!(node instanceof PDFDict) || seen.has(node)) return
    seen.add(node)
    const names = node.lookup(N('Names'))
    if (names instanceof PDFArray) {
      for (let i = 0; i + 1 < names.size(); i += 2) {
        const name = names.lookup(i)
        if (name instanceof PDFString || name instanceof PDFHexString) found.set(name.decodeText(), names.lookup(i + 1))
      }
    }
    const kids = node.lookup(N('Kids'))
    if (kids instanceof PDFArray) for (let i = 0; i < kids.size(); i++) walk(kids.lookup(i))
  }
  const names = catalog.lookup(N('Names'))
  if (names instanceof PDFDict) walk(names.lookup(N('Dests')))
  return found
}

/** Drops every object the document no longer leads to */
function sweep(context: PDFContext) {
  const { Root, Info, ID } = context.trailerInfo
  const reached = new Set<PDFObject>()
  const todo: (PDFObject | undefined)[] = [Root, Info, ID]
  while (todo.length) {
    const o = todo.pop()
    if (!o || reached.has(o)) continue
    if (o instanceof PDFRef) {
      reached.add(o)
      todo.push(context.lookup(o))
    } else if (o instanceof PDFDict) {
      reached.add(o)
      for (const value of o.values()) todo.push(value)
    } else if (o instanceof PDFArray) {
      reached.add(o)
      for (const value of o.asArray()) todo.push(value)
    } else if (o instanceof PDFStream) {
      reached.add(o)
      todo.push(o.dict)
    }
  }
  for (const [ref] of context.enumerateIndirectObjects()) if (!reached.has(ref)) context.delete(ref)
}

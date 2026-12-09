// A PDF made smaller, what it's made of staying as it is: pictures get the pixels they need for how big they're drawn, fonts only what's used of
// them, the steps pages are drawn with fewer digits; what's there twice is there once, and what nothing leads to is gone.
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef, PDFHexString, PDFStream, type PDFObject } from '@cantoo/pdf-lib'
import { unzlibSync, zlibSync } from 'fflate'
import { bytesOf, ONE, shorter, times, tokens, walk, type Matrix, type Token } from './content'
import { colours, recode, type Level, type Pixels } from './pictures'
import { smallerTrueType } from './truetype'
import { type1ToCff } from './type1'

const N = (name: string) => PDFName.of(name)
const latin = (data: Uint8Array) => { const parts: string[] = []; for (let i = 0; i < data.length; i += 8192) parts.push(String.fromCharCode(...data.subarray(i, i + 8192))); return parts.join('') }
const bytes = (text: string) => { const out = new Uint8Array(text.length); for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i); return out }

export async function shrink(data: ArrayBuffer, level: Level, progress: (done: number) => void): Promise<Uint8Array> {
  const doc = await PDFDocument.load(data, { updateMetadata: false }), { context, catalog } = doc
  const get = (o: PDFObject | undefined) => (o instanceof PDFRef ? context.lookup(o) : o)
  const dict = (o: PDFObject | undefined) => { const it = get(o); return it instanceof PDFDict ? it : it instanceof PDFStream ? it.dict : undefined }
  const num = (d: PDFDict, key: string, or = 0) => { const v = get(d.get(N(key))); return v instanceof PDFNumber ? v.asNumber() : or }
  const filters = (d: PDFDict) => { const f = get(d.get(N('Filter'))); return f instanceof PDFArray ? f.asArray().map((x) => String(get(x))) : f ? [String(f)] : [] }
  /** A stream's bytes as they are before the last `left` filters (Flate alone is undone) */
  const opened = (s: PDFStream, left = 0): Uint8Array | null => {
    if (!(s instanceof PDFRawStream)) return null
    const all = filters(s.dict), parms = get(s.dict.get(N('DecodeParms')))
    let out = s.getContents()
    for (const [i, f] of all.slice(0, all.length - left).entries()) {
      if (f !== '/FlateDecode') return null
      try { out = unzlibSync(out) } catch { return null }
      const p = dict(parms instanceof PDFArray ? parms.get(i) : parms)
      const undone = p && num(p, 'Predictor', 1) > 1 ? unpredicted(out, num(p, 'Predictor'), num(p, 'Colors', 1), num(p, 'BitsPerComponent', 8), num(p, 'Columns', 1)) : out
      if (!undone) return null
      out = undone
    }
    return out
  }
  const packed = (d: PDFDict, content: Uint8Array, extra: Record<string, PDFObject> = {}, done = false) => {
    const now = d.clone(context)
    for (const key of ['Filter', 'DecodeParms', 'Length', 'DL']) now.delete(N(key))
    if (!done) now.set(N('Filter'), N('FlateDecode'))
    for (const [k, v] of Object.entries(extra)) now.set(N(k), v)
    return PDFRawStream.of(now, done ? content : zlibSync(content, { level: 9 }))
  }

  // ---- through all that's drawn: how big each picture is, and which letters of each font are there
  const placed = new Map<PDFStream, number>(), letters = new Map<PDFDict, Set<number>>(), unsure = new Set<PDFDict>(), drawn = new Map<PDFStream, { scale: number; read: Token[] | null }>()
  const pagesContent: { page: PDFDict; parts: PDFRef[]; read: Token[] | null }[] = []
  const go = (read: Token[], res: PDFDict | undefined, at: Matrix, deep: number) => {
    const inside = (kind: string, name: string) => get(dict(res?.get(N(kind)))?.get(N(name.slice(1))))
    walk(read, at, {
      use: (name, m) => {
        const it = inside('XObject', name)
        if (!(it instanceof PDFStream)) return
        if (it.dict.get(N('Subtype')) === N('Image')) {
          placed.set(it, Math.max(placed.get(it) ?? 0, Math.hypot(m[0], m[1]), Math.hypot(m[2], m[3]) * (num(it.dict, 'Width', 1) / Math.max(1, num(it.dict, 'Height', 1)))))
          return
        }
        form(it, m, res, deep)
      },
      show: (name, strings) => {
        const font = inside('Font', name)
        if (!(font instanceof PDFDict)) return
        const wide = font.get(N('Subtype')) === N('Type0'), set = letters.get(font) ?? new Set<number>()
        letters.set(font, set)
        for (const s of strings) { const all = bytesOf(s); if (wide) for (let i = 0; i + 1 < all.length; i += 2) set.add(all[i]! * 256 + all[i + 1]!); else for (const b of all) set.add(b) }
      },
    })
  }
  const unread = (res: PDFDict | undefined) => dict(res?.get(N('Font')))?.values().forEach((f) => { const it = dict(f); if (it) unsure.add(it) })
  function form(it: PDFStream, m: Matrix, above: PDFDict | undefined, deep: number) {
    if (deep > 12) return
    const own = get(it.dict.get(N('Matrix'))), res = dict(it.dict.get(N('Resources'))) ?? above
    const at = own instanceof PDFArray && own.size() === 6 ? times(own.asArray().map((v) => Number(String(get(v)))) as Matrix, m) : m, scale = Math.max(Math.hypot(at[0], at[1]), Math.hypot(at[2], at[3]))
    const before = drawn.get(it)
    if (before && before.scale >= scale) return // (as big as that it was looked at already)
    const content = before ? null : opened(it), read = before ? before.read : content && tokens(latin(content))
    drawn.set(it, { scale, read })
    if (read) go(read, res, at, deep + 1)
    else unread(res)
  }
  for (const page of doc.getPages()) {
    const node = page.node, raw = node.get(N('Contents')), whole = get(raw), refs = whole instanceof PDFArray ? whole.asArray().filter((r): r is PDFRef => r instanceof PDFRef) : raw instanceof PDFRef ? [raw] : []
    const res = node.Resources(), texts = refs.map((r) => { const s = get(r); const c = s instanceof PDFStream ? opened(s) : null; return c && latin(c) }), read = texts.length && texts.every((x) => x !== null) ? tokens(texts.join('\n')) : null
    if (read) go(read, res, ONE, 0)
    else if (refs.length) unread(res)
    pagesContent.push({ page: node, parts: refs, read })
  }
  // (what notes and fields look like, patterns and letters made of drawings: their text is there too, and as big as it may be)
  for (const [, o] of context.enumerateIndirectObjects()) {
    if (o instanceof PDFStream && !drawn.has(o) && (o.dict.get(N('Subtype')) === N('Form') || o.dict.has(N('PatternType')))) { drawn.set(o, { scale: 0, read: null }); unread(dict(o.dict.get(N('Resources')))) }
    if (o instanceof PDFDict && o.get(N('Subtype')) === N('Type3')) unread(dict(o.get(N('Resources'))))
  }
  unread(dict(dict(catalog.get(N('AcroForm')))?.get(N('DR'))))

  // ---- what pages are drawn with
  const shared = new Map<string, number>()
  for (const { parts } of pagesContent) for (const p of parts) shared.set(String(p), (shared.get(String(p)) ?? 0) + 1)
  for (const { page, parts, read } of pagesContent) {
    if (!read || !parts.length || parts.some((p) => shared.get(String(p))! > 1)) continue
    const now = packed(context.obj({}), bytes(shorter(read, ONE))), was = parts.reduce((n, p) => n + (get(p) as PDFRawStream).getContentsSize(), 0)
    if (now.getContentsSize() < was) page.set(N('Contents'), context.register(now))
  }
  const refs = new Map<PDFObject, PDFRef>(context.enumerateIndirectObjects().map(([ref, o]) => [o, ref]))
  for (const [it, { scale, read }] of drawn) {
    const ref = refs.get(it)
    if (!read || !ref || !scale) continue
    const now = packed(it.dict, bytes(shorter(read, [scale, 0, 0, scale, 0, 0])))
    if (now.getContentsSize() < (it as PDFRawStream).getContentsSize()) context.assign(ref, now)
  }

  // ---- fonts
  const programs = new Map<string, { ref: PDFRef; about: PDFDict[]; key: string; used: Set<number> | null; plain: boolean; name: string }>()
  for (const [, o] of context.enumerateIndirectObjects()) {
    if (!(o instanceof PDFDict) || o.get(N('Type')) !== N('Font') || o.get(N('Subtype')) === N('Type3')) continue
    const under = o.get(N('Subtype')) === N('Type0') ? dict((get(o.get(N('DescendantFonts'))) as PDFArray | undefined)?.get(0)) : o
    const about = dict(under?.get(N('FontDescriptor')))
    if (!under || !about || (under !== o && !letters.has(o) && !unsure.has(o) && ![...letters.keys()].length)) continue
    const key = ['FontFile', 'FontFile2'].find((k) => about.get(N(k)) instanceof PDFRef)
    if (!key) continue
    const ref = about.get(N(key)) as PDFRef, sure = !unsure.has(o) && !unsure.has(under), codes = letters.get(o) ?? new Set<number>()
    if (under === o && String(o.get(N('Subtype'))).startsWith('/CIDFont')) continue // (looked at with the one it belongs to)
    const encoding = get(o.get(N('Encoding'))), map = get(under.get(N('CIDToGIDMap'))), straight = under !== o && encoding === N('Identity-H')
    let used: Set<number> | null = null
    if (key === 'FontFile2' && straight && sure) {
      if (map instanceof PDFStream) { const table = opened(map); if (table) used = new Set([...codes].map((c) => (table[2 * c]! << 8) | table[2 * c + 1]!).filter((g) => g >= 0)) }
      else used = codes
    }
    const before = programs.get(String(ref))
    if (before) {
      before.about.push(about)
      before.used = before.used && used && new Set([...before.used, ...used])
      before.plain &&= under !== o
    } else programs.set(String(ref), { ref, about: [about], key, used, plain: under !== o, name: String(under.get(N('BaseFont')) ?? '/F').slice(1) })
  }
  for (const { ref, about, key, used, plain, name } of programs.values()) {
    const file = get(ref), content = file instanceof PDFRawStream ? opened(file) : null
    if (!content) continue
    const now = key === 'FontFile' ? type1ToCff(content, name) : smallerTrueType(content, used, plain)
    if (!now) continue
    const made = packed(context.obj({}), now, key === 'FontFile' ? { Subtype: N('Type1C') } : { Length1: PDFNumber.of(now.length) })
    if (made.getContentsSize() >= (file as PDFRawStream).getContentsSize()) continue
    if (key === 'FontFile2') { context.assign(ref, made); continue }
    const to = context.register(made)
    for (const d of about) { d.delete(N('FontFile')); d.delete(N('CharSet')); d.set(N('FontFile3'), to) }
  }

  // ---- pictures
  const pictures = context.enumerateIndirectObjects().filter((o): o is [PDFRef, PDFRawStream] => o[1] instanceof PDFRawStream && o[1].dict.get(N('Subtype')) === N('Image')), masks = new Map<PDFObject, number>()
  for (const [it, size] of placed) { const mask = get(it.dict.get(N('SMask'))); if (mask) masks.set(mask, Math.max(masks.get(mask) ?? 0, size)) }
  for (const [i, [ref, it]] of pictures.entries()) {
    progress(i / pictures.length)
    const d = it.dict, width = num(d, 'Width'), height = num(d, 'Height'), size = placed.get(it) ?? masks.get(it), all = filters(d), mask = get(d.get(N('Mask')))
    if (!width || !height || d.has(N('ImageMask')) || d.has(N('Decode')) || d.has(N('Matte')) || d.has(N('Alternates')) || mask instanceof PDFArray || width * height > 80e6) continue
    const { kind, table } = colours(get(d.get(N('ColorSpace'))), get, (s) => opened(s)), isMask = masks.has(it) && !placed.has(it), bits = num(d, 'BitsPerComponent', 8)
    if (!kind || (isMask && kind !== 'gray')) continue
    let from: Pixels | { jpeg: Uint8Array } | null = null
    if (all.at(-1) === '/DCTDecode') { const jpeg = opened(it, 1); if (jpeg && kind !== 'indexed') from = { jpeg } }
    else if (!all.length || all.every((f) => f === '/FlateDecode')) { const raw = opened(it); if (raw) from = { raw, kind, bits, table } }
    if (!from) continue
    const made = await recode(from, { width, height, points: size, mask: isMask, gray: kind === 'gray' }, level).catch(() => null)
    if (!made) continue
    const now = made.jpeg
      ? packed(d, made.jpeg, { Filter: N('DCTDecode'), Width: PDFNumber.of(made.width), Height: PDFNumber.of(made.height), BitsPerComponent: PDFNumber.of(8), ColorSpace: kind === 'rgb' ? d.get(N('ColorSpace'))! : N('DeviceRGB') }, true)
      : packed(d, made.flat!.data, {
          Width: PDFNumber.of(made.width), Height: PDFNumber.of(made.height), BitsPerComponent: PDFNumber.of(made.flat!.bits),
          ColorSpace: made.flat!.table ? context.obj([N('Indexed'), N('DeviceRGB'), made.flat!.table.length / 3 - 1, PDFHexString.of([...made.flat!.table].map((b) => b.toString(16).padStart(2, '0')).join(''))]) : made.flat!.channels === 1 ? (kind === 'gray' ? d.get(N('ColorSpace'))! : N('DeviceGray')) : kind === 'rgb' ? d.get(N('ColorSpace'))! : N('DeviceRGB'),
          ...(made.flat!.predicted ? { DecodeParms: context.obj({ Predictor: 15, Colors: made.flat!.channels, BitsPerComponent: made.flat!.bits, Columns: made.width }) } : {}),
        })
    if (now.getContentsSize() < it.getContentsSize() * 0.92) context.assign(ref, now)
  }

  // ---- what inks and colours look like exactly, for those who print: big, and most programs go by the plain ones anyway
  if (level.dpi < 200) {
    const plain = (o: PDFObject): PDFName | null => {
      if (!(o instanceof PDFArray) || get(o.get(0)) !== N('ICCBased')) return null
      const about = get(o.get(1))
      return about instanceof PDFRawStream && about.getContentsSize() > 20_000 ? N(({ 1: 'DeviceGray', 3: 'DeviceRGB', 4: 'DeviceCMYK' } as Record<number, string>)[num(about.dict, 'N')] ?? 'DeviceRGB') : null
    }
    const change = (o: PDFObject): void => {
      if (o instanceof PDFStream) return change(o.dict)
      if (o instanceof PDFDict) for (const [k, v] of o.entries()) { const to = plain(v); if (to) o.set(k, to); else if (!(v instanceof PDFRef)) change(v) }
      else if (o instanceof PDFArray) o.asArray().forEach((v, i) => { const to = plain(v); if (to) o.set(i, to); else if (!(v instanceof PDFRef)) change(v) })
    }
    for (const [ref, o] of context.enumerateIndirectObjects()) { const to = plain(o); if (to) context.assign(ref, to); else change(o) }
  }

  // ---- the rest: what programs keep for themselves, what's packed badly, what's there twice
  for (const [ref, o] of context.enumerateIndirectObjects()) {
    const d = o instanceof PDFStream ? o.dict : o
    if (d instanceof PDFDict) { d.delete(N('PieceInfo')); if (d.get(N('Type')) === N('Page')) d.delete(N('Thumb')) }
    if (!(o instanceof PDFRawStream) || d === undefined) continue
    const all = filters(o.dict)
    if (all.length > 1 || (all.length === 1 && all[0] !== '/FlateDecode') || o.dict.has(N('DecodeParms')) || (o.dict.get(N('Type')) === N('Metadata') && !all.length && o.getContentsSize() < 4096)) continue
    const content = opened(o)
    if (!content) continue
    const now = packed(o.dict, content)
    if (now.getContentsSize() < o.getContentsSize()) context.assign(ref, now)
  }
  for (let round = 0; round < 4 && same(); round++);
  function same() {
    const seen = new Map<string, PDFRef>(), other = new Map<string, PDFRef>()
    for (const [ref, o] of context.enumerateIndirectObjects()) {
      const plain = o instanceof PDFDict && /^\/(Font|FontDescriptor|ExtGState|Encoding)$/.test(String(o.get(N('Type'))))
      if (!(o instanceof PDFRawStream && !o.dict.has(N('StructParent')) && !o.dict.has(N('StructParents'))) && !plain) continue
      const key = o instanceof PDFRawStream ? `${[...o.dict.entries()].filter(([k]) => k !== N('Length')).map(String).sort().join()} ${hash(o.getContents())}` : String(o), first = seen.get(key)
      if (first) other.set(String(ref), first)
      else seen.set(key, ref)
    }
    if (!other.size) return false
    const swap = (o: PDFObject): void => {
      if (o instanceof PDFStream) return swap(o.dict)
      if (o instanceof PDFDict) for (const [k, v] of o.entries()) { if (v instanceof PDFRef) { const to = other.get(String(v)); if (to) o.set(k, to) } else swap(v) }
      else if (o instanceof PDFArray) o.asArray().forEach((v, i) => { if (v instanceof PDFRef) { const to = other.get(String(v)); if (to) o.set(i, to) } else swap(v) })
    }
    for (const [ref, o] of context.enumerateIndirectObjects()) { if (other.has(String(ref))) context.delete(ref); else swap(o) }
    return true
  }
  const reached = new Set<string>(), ahead: (PDFObject | undefined)[] = [context.trailerInfo.Root, context.trailerInfo.Info]
  while (ahead.length) {
    const o = ahead.pop()
    if (o instanceof PDFRef) { if (!reached.has(String(o))) { reached.add(String(o)); ahead.push(context.lookup(o)) } }
    else if (o instanceof PDFStream) ahead.push(o.dict)
    else if (o instanceof PDFDict) ahead.push(...o.values())
    else if (o instanceof PDFArray) ahead.push(...o.asArray())
  }
  for (const [ref] of context.enumerateIndirectObjects()) if (!reached.has(String(ref))) context.delete(ref)
  return doc.save({ useObjectStreams: true, updateFieldAppearances: false })
}

/** Two different numbers of what's in it, and how long it is: no two that aren't the same have all of them */
function hash(data: Uint8Array) {
  let a = 0x811c9dc5, b = 5381
  for (const v of data) { a = Math.imul(a ^ v, 16777619); b = (Math.imul(b, 33) + v) | 0 }
  return `${data.length} ${a >>> 0} ${b >>> 0}`
}

/** Rows told by how they differ from what's beside them, as they are */
export function unpredicted(data: Uint8Array, kind: number, channels: number, bits: number, columns: number): Uint8Array | null {
  const row = Math.ceil((columns * channels * bits) / 8), step = Math.max(1, (channels * bits) >> 3)
  if (kind === 2) {
    if (bits !== 8) return null
    const out = data.slice()
    for (let y = 0; y + row <= out.length; y += row) for (let x = step; x < row; x++) out[y + x] = (out[y + x]! + out[y + x - step]!) & 255
    return out
  }
  const rows = Math.floor(data.length / (row + 1)), out = new Uint8Array(rows * row)
  for (let y = 0; y < rows; y++) {
    const how = data[y * (row + 1)]!, from = y * (row + 1) + 1, to = y * row
    for (let x = 0; x < row; x++) {
      const left = x >= step ? out[to + x - step]! : 0, up = y ? out[to + x - row]! : 0, corner = y && x >= step ? out[to + x - row - step]! : 0
      let add = 0
      if (how === 1) add = left
      else if (how === 2) add = up
      else if (how === 3) add = (left + up) >> 1
      else if (how === 4) { const p = left + up - corner, a = Math.abs(p - left), b = Math.abs(p - up), c = Math.abs(p - corner); add = a <= b && a <= c ? left : b <= c ? up : corner }
      out[to + x] = (data[from + x]! + add) & 255
    }
  }
  return out
}

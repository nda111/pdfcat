// The fonts files are laid out with when they're made into PDFs (see dress.ts): ones that may be given away, kept with the app, as
// wide as those the files ask for. Only what's needed of those needed is fetched and put into the PDF.
import subsetUrl from 'harfbuzzjs/dist/harfbuzz-subset.wasm?url'

type Family = { /** as its files are called */ file: string; italics: boolean; bold: boolean; /** laid out with HarfBuzz: its letters join, or change by those beside them */ shaped?: boolean; /** (for a font that stands in for one of other heights, or spaces its lines too far apart) */ heights?: [number, number, number] }
export const FAMILIES = {
  carlito: { file: 'Carlito', italics: true, bold: true }, // (as Calibri)
  caladea: { file: 'Caladea', italics: true, bold: true }, // (as Cambria)
  arimo: { file: 'Arimo', italics: true, bold: true }, // (as Arial)
  tinos: { file: 'Tinos', italics: true, bold: true }, // (as Times New Roman)
  cousine: { file: 'Cousine', italics: true, bold: true }, // (as Courier New)
  korean: { file: 'NotoSansKR', italics: false, bold: true, heights: [1.088, 0.242, 0] }, // (as Malgun Gothic)
  myeongjo: { file: 'NanumMyeongjo', italics: false, bold: true, heights: [0.859, 0.141, 0.148] }, // (as Batang)
  symbols: { file: 'NotoSansSymbols2', italics: false, bold: false, heights: [0.9, 0.22, 0] },
  // (for what the fonts above haven't: by its script, see pieces.ts; those `shaped` have letters that join, or change with those
  //  beside them, and are laid out with HarfBuzz)
  japanese: { file: 'NotoSansJP', italics: false, bold: true }, chinese: { file: 'NotoSansSC', italics: false, bold: true },
  chineseTraditional: { file: 'NotoSansTC', italics: false, bold: true }, chineseHongKong: { file: 'NotoSansHK', italics: false, bold: true },
  arabic: { file: 'NotoSansArabic', italics: false, bold: true, shaped: true }, hebrew: { file: 'NotoSansHebrew', italics: false, bold: true, shaped: true },
  thaana: { file: 'NotoSansThaana', italics: false, bold: true, shaped: true }, thai: { file: 'NotoSansThai', italics: false, bold: true, shaped: true },
  lao: { file: 'NotoSansLao', italics: false, bold: true, shaped: true }, khmer: { file: 'NotoSansKhmer', italics: false, bold: true, shaped: true },
  myanmar: { file: 'NotoSansMyanmar', italics: false, bold: true, shaped: true }, devanagari: { file: 'NotoSansDevanagari', italics: false, bold: true, shaped: true },
  bengali: { file: 'NotoSansBengali', italics: false, bold: true, shaped: true }, gurmukhi: { file: 'NotoSansGurmukhi', italics: false, bold: true, shaped: true },
  gujarati: { file: 'NotoSansGujarati', italics: false, bold: true, shaped: true }, oriya: { file: 'NotoSansOriya', italics: false, bold: true, shaped: true },
  tamil: { file: 'NotoSansTamil', italics: false, bold: true, shaped: true }, telugu: { file: 'NotoSansTelugu', italics: false, bold: true, shaped: true },
  kannada: { file: 'NotoSansKannada', italics: false, bold: true, shaped: true }, malayalam: { file: 'NotoSansMalayalam', italics: false, bold: true, shaped: true },
  sinhala: { file: 'NotoSansSinhala', italics: false, bold: true, shaped: true }, mongolian: { file: 'NotoSansMongolian', italics: false, bold: false, shaped: true },
  georgian: { file: 'NotoSansGeorgian', italics: false, bold: true }, armenian: { file: 'NotoSansArmenian', italics: false, bold: true },
  ethiopic: { file: 'NotoSansEthiopic', italics: false, bold: true }, symbolsMore: { file: 'NotoSansSymbols', italics: false, bold: true },
  math: { file: 'NotoSansMath', italics: false, bold: false },
} satisfies Record<string, Family>
export type FamilyId = keyof typeof FAMILIES

/** What's told by a font's file: its letters by their characters, how wide each is, and its heights (in parts of its size) */
export type Letters = { glyphs: Map<number, number>; widths: Float64Array; ascent: number; descent: number; gap: number; /** how far below the top of its square a letter stands, in lines downwards */ stand: number; box: [number, number, number, number]; truetype: boolean }

const tag = (view: DataView, at: number) => String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3))
function tablesOf(view: DataView) {
  const tables = new Map<string, { at: number; length: number }>()
  for (let i = 0, n = view.getUint16(4); i < n; i++) tables.set(tag(view, 12 + 16 * i), { at: view.getUint32(12 + 16 * i + 8), length: view.getUint32(12 + 16 * i + 12) })
  return tables
}

export function readFont(bytes: Uint8Array): Letters {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), tables = tablesOf(view)
  const at = (name: string) => {
    const table = tables.get(name)
    if (!table) throw new Error(`a font without ${name}`)
    return table.at
  }
  const head = at('head'), hhea = at('hhea'), hmtx = at('hmtx'), em = view.getUint16(head + 18), measured = view.getUint16(hhea + 34), count = view.getUint16(at('maxp') + 4)
  const widths = Float64Array.from({ length: count }, (_, i) => view.getUint16(hmtx + 4 * Math.min(i, measured - 1)) / em)
  const glyphs = new Map<number, number>(), cmap = at('cmap')
  const maps = Array.from({ length: view.getUint16(cmap + 2) }, (_, i) => ({ kind: view.getUint16(cmap + 4 + 8 * i) * 100 + view.getUint16(cmap + 6 + 8 * i), from: cmap + view.getUint32(cmap + 8 + 8 * i) }))
  const best = [310, 4, 6, 301, 3, 2, 1, 0].flatMap((kind) => maps.filter((m) => m.kind === kind && [4, 12].includes(view.getUint16(m.from))))[0]
  if (best && view.getUint16(best.from) === 12) {
    for (let i = 0, n = view.getUint32(best.from + 12); i < n; i++) {
      const [first, last, glyph] = [0, 4, 8].map((o) => view.getUint32(best.from + 16 + 12 * i + o)) as [number, number, number]
      for (let c = first; c <= last; c++) if (glyph + c - first) glyphs.set(c, glyph + c - first)
    }
  } else if (best) {
    const n = view.getUint16(best.from + 6), ends = best.from + 14, starts = ends + n + 2, deltas = starts + n, offsets = deltas + n
    for (let i = 0; i < n; i += 2) {
      const offset = view.getUint16(offsets + i), delta = view.getUint16(deltas + i)
      for (let c = view.getUint16(starts + i), last = view.getUint16(ends + i); c <= last && c < 0xffff; c++) {
        const raw = offset ? view.getUint16(offsets + i + offset + 2 * (c - view.getUint16(starts + i))) : c, glyph = raw || !offset ? (raw + delta) & 0xffff : 0
        if (glyph) glyphs.set(c, glyph)
      }
    }
  }
  return {
    glyphs, widths, truetype: tables.has('glyf'), ascent: view.getInt16(hhea + 4) / em, descent: -view.getInt16(hhea + 6) / em, gap: view.getInt16(hhea + 8) / em,
    stand: tables.has('OS/2') ? view.getInt16(at('OS/2') + 68) / em : 0.88,
    box: [36, 38, 40, 42].map((o) => view.getInt16(head + o) / em) as Letters['box'],
  }
}

/** A font with only what drawing its letters takes: what's put into a PDF */
export function bare(bytes: Uint8Array): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), kept = [...tablesOf(view)].filter(([name]) => /^(head|hhea|hmtx|maxp|loca|glyf|cvt |fpgm|prep)$/.test(name)).sort(([a], [b]) => (a < b ? -1 : 1))
  const start = 12 + 16 * kept.length, out = new Uint8Array(kept.reduce((n, [, { length }]) => n + Math.ceil(length / 4) * 4, start)), to = new DataView(out.buffer)
  const power = Math.floor(Math.log2(kept.length))
  to.setUint32(0, 0x00010000)
  ;[kept.length, 16 * 2 ** power, power, 16 * (kept.length - 2 ** power)].forEach((v, i) => to.setUint16(4 + 2 * i, v))
  let next = start
  kept.forEach(([name, { at, length }], i) => {
    out.set(bytes.subarray(at, at + length), next)
    let sum = 0
    for (let o = next; o < next + length; o += 4) sum = (sum + to.getUint32(o)) >>> 0
    ;[...name].forEach((c, j) => to.setUint8(12 + 16 * i + j, c.charCodeAt(0)))
    ;[sum, next, length].forEach((v, j) => to.setUint32(12 + 16 * i + 4 + 4 * j, v))
    next += Math.ceil(length / 4) * 4
  })
  return out
}

const fetched = new Map<string, Promise<{ bytes: Uint8Array; letters: Letters }>>()
export const fileOf = (family: FamilyId, bold: boolean, italic: boolean) => {
  const { file, italics, bold: bolds } = FAMILIES[family] as Family
  return `${file}-${bold && bolds ? 'Bold' : ''}${italic && italics ? 'Italic' : ''}`.replace(/-$/, '-Regular')
}
/** One of the app's fonts, whole (kept packed with the app, as they're big) */
export function fetchFont(name: string) {
  let font = fetched.get(name)
  if (!font) {
    font = (async () => {
      const answer = await fetch(new URL(`fonts/${name}.ttf.gz`, document.baseURI))
      if (!answer.ok) throw new Error(`no font: ${name}`)
      let bytes = new Uint8Array(await answer.arrayBuffer())
      // (some servers unpack it on the way)
      if (bytes[0] === 0x1f && bytes[1] === 0x8b) bytes = new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
      return { bytes, letters: readFont(bytes) }
    })()
    fetched.set(name, font)
    font.catch(() => fetched.delete(name)) // (tried again the next time)
  }
  return font
}

type Harfbuzz = { memory: WebAssembly.Memory; _initialize?: () => void } & Record<string, (...args: number[]) => number>
let harfbuzz: Promise<Harfbuzz> | undefined

/** The font with those characters alone, and without its rules for putting others in their place: a letter is a letter. `shaped`:
 *  with those rules, and the letters they put in (for a script whose letters join, or change by those beside them) */
export async function subset(font: Uint8Array, characters: Iterable<number>, shaped = false): Promise<Uint8Array> {
  harfbuzz ??= (async () => {
    const { instance } = await WebAssembly.instantiate(await (await fetch(subsetUrl)).arrayBuffer(), {}), made = instance.exports as unknown as Harfbuzz
    made._initialize?.()
    return made
  })()
  const hb = await harfbuzz, data = hb.malloc!(font.length)
  new Uint8Array(hb.memory.buffer).set(font, data)
  const blob = hb.hb_blob_create!(data, font.length, 2, 0, 0), face = hb.hb_face_create!(blob, 0), input = hb.hb_subset_input_create_or_fail!()
  try {
    const wanted = hb.hb_subset_input_unicode_set!(input), dropped = hb.hb_subset_input_set!(input, 3)
    for (const c of characters) hb.hb_set_add!(wanted, c)
    if (!shaped) for (const name of ['GSUB', 'morx', 'mort']) hb.hb_set_add!(dropped, [...name].reduce((n, c) => n * 256 + c.charCodeAt(0), 0))
    hb.hb_subset_input_set_flags!(input, 1) // (without hints for coarse screens)
    const made = hb.hb_subset_or_fail!(face, input)
    if (!made) throw new Error('the font could not be cut down')
    const result = hb.hb_face_reference_blob!(made), from = hb.hb_blob_get_data!(result, 0), length = hb.hb_blob_get_length!(result)
    const bytes = new Uint8Array(hb.memory.buffer, from, length).slice()
    hb.hb_blob_destroy!(result)
    hb.hb_face_destroy!(made)
    return bytes
  } finally {
    hb.hb_subset_input_destroy!(input)
    hb.hb_face_destroy!(face)
    hb.hb_blob_destroy!(blob)
    hb.free!(data)
  }
}

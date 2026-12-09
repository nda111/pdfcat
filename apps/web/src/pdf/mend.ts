// A damaged file made whole again, as far as what's left of it goes: its objects are read one after another, wherever they are, and the pages
// found among them are put into a new tree. (A file cut off, as by a download that stopped, has lost what tells where things are, which is at its end.)
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFParser, PDFRef, PDFStream, PDFWriter, type PDFObject } from '@cantoo/pdf-lib'

const N = (name: string) => PDFName.of(name)
/** What a page may have from those above it in the tree */
const FROM_ABOVE = ['Resources', 'MediaBox', 'CropBox', 'Rotate']

/** Null if there are no pages left to be found */
export async function mend(data: ArrayBuffer): Promise<{ bytes: Uint8Array; pages: number } | null> {
  let bytes = new Uint8Array(data)
  // (how it starts may be lost too)
  if (!new TextDecoder('latin1').decode(bytes.subarray(0, 1024)).includes('%PDF-')) {
    const start = new TextEncoder().encode('%PDF-1.7\n'), all = new Uint8Array(start.length + bytes.length)
    all.set(start)
    all.set(bytes, start.length)
    bytes = all
  }
  const found = await PDFParser.forBytesWithOptions(bytes, Infinity, false).parseDocument().catch(() => null)
  if (!found || found.trailerInfo.Encrypt) return null
  const dict = (o: PDFObject | undefined) => { const it = o instanceof PDFRef ? found.lookup(o) : o; return it instanceof PDFDict ? it : undefined }
  const typed = (type: string) => found.enumerateIndirectObjects().filter((o): o is [PDFRef, PDFDict] => o[1] instanceof PDFDict && o[1].get(N('Type')) === N(type))
  const pages = new Map(typed('Page').map(([ref, page]) => [ref.toString(), { ref, page }]))
  if (!pages.size) return null

  // In the order the tree has them, as far as that's there; then the others, as they come in the file
  const order: PDFRef[] = [], seen = new Set<string>()
  const walk = (ref: PDFObject) => {
    if (!(ref instanceof PDFRef) || seen.has(ref.toString())) return
    seen.add(ref.toString())
    if (pages.has(ref.toString())) return void order.push(ref)
    const kids = dict(ref)?.lookup(N('Kids'))
    if (kids instanceof PDFArray) kids.asArray().forEach(walk)
  }
  const trees = typed('Pages'), inside = new Set(trees.flatMap(([, tree]) => { const kids = tree.lookup(N('Kids')); return kids instanceof PDFArray ? kids.asArray().map(String) : [] }))
  trees.filter(([ref]) => !inside.has(ref.toString())).forEach(([ref]) => walk(ref))
  trees.forEach(([ref]) => walk(ref))
  for (const { ref } of pages.values()) walk(ref)

  // (what's lost is still pointed to: nothing new may have its number)
  for (const [, o] of found.enumerateIndirectObjects()) for (const [, n] of String(o instanceof PDFStream ? o.dict : o).matchAll(/(\d+) \d+ R\b/g)) found.largestObjectNumber = Math.max(found.largestObjectNumber, Math.min(Number(n), 8_000_000))
  const tree = found.nextRef(), kept = order.filter((ref) => {
    const { page } = pages.get(ref.toString())!
    for (const key of FROM_ABOVE) {
      let above = dict(page.get(N('Parent')))
      for (let i = 0; above && !page.has(N(key)) && i < 40; i++, above = dict(above.get(N('Parent')))) if (above.has(N(key))) page.set(N(key), above.get(N(key))!)
    }
    if (!(page.lookup(N('MediaBox')) instanceof PDFArray)) page.set(N('MediaBox'), found.obj([0, 0, 612, 792]))
    page.set(N('Parent'), tree)
    const notes = page.lookup(N('Annots'))
    if (notes instanceof PDFArray) page.set(N('Annots'), found.obj(notes.asArray().filter((a) => { const it = dict(a); return it?.has(N('Subtype')) && (it.get(N('Subtype')) !== N('Widget') || it.has(N('T')) || dict(it.get(N('Parent')))) })))
    // (one whose content is lost would be an empty sheet)
    const content = page.lookup(N('Contents'))
    return content instanceof PDFStream || (content instanceof PDFArray && content.asArray().some((c) => c instanceof PDFRef && found.lookup(c) instanceof PDFStream))
  })
  if (!kept.length) return null
  found.assign(tree, found.obj({ Type: 'Pages', Kids: kept, Count: PDFNumber.of(kept.length) }))
  const was = dict(found.trailerInfo.Root) ?? typed('Catalog').at(-1)?.[1], catalog = found.obj({ Type: 'Catalog', Pages: tree })
  for (const key of ['Outlines', 'Names', 'Dests', 'Lang', 'AcroForm', 'PageLabels']) if (was?.has(N(key))) catalog.set(N(key), was.get(N(key))!)
  const form = dict(catalog.get(N('AcroForm'))), fields = form?.lookup(N('Fields'))
  if (form && fields instanceof PDFArray) form.set(N('Fields'), found.obj(fields.asArray().filter((a) => dict(a))))
  found.trailerInfo.Root = found.register(catalog)
  found.trailerInfo.ID = undefined
  return { bytes: await (await PDFDocument.load(await PDFWriter.forContext(found, 50).serializeToBuffer(), { updateMetadata: false })).save({ useObjectStreams: true }), pages: kept.length }
}

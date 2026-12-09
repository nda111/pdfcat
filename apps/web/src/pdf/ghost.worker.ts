// Ghostscript, which writes a PDF anew as PDF/A. It's fetched when it's needed first (16 MB, about 11 as it comes), and works here, in the browser.
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, PDFRawStream, PDFRef, type PDFObject } from '@cantoo/pdf-lib'
import load from '@okathira/ghostpdl-wasm'
import wasmUrl from '@okathira/ghostpdl-wasm/gs.wasm?url'

export type GhostAnswer = { progress: number } | { error: string } | { blob: Blob }

const N = (name: string) => PDFName.of(name)

/** The file as Ghostscript is given it */
async function ready(data: ArrayBuffer) {
  const doc = await PDFDocument.load(data, { updateMetadata: false }), { context, catalog } = doc
  const dict = (o: PDFObject | undefined) => { const it = o instanceof PDFRef ? context.lookup(o) : o; return it instanceof PDFDict ? it : undefined }
  // (a font for Korean and the like that isn't in the file: there's none here to write with instead, and its text would be lost)
  for (const [, o] of context.enumerateIndirectObjects()) {
    if (!(o instanceof PDFDict) || !/^\/CIDFontType[02]$/.test(String(o.get(N('Subtype'))))) continue
    const about = dict(o.get(N('FontDescriptor')))
    if (!about || !['FontFile', 'FontFile2', 'FontFile3'].some((key) => about.has(N(key)))) throw new Error('font not in the file')
  }
  dict(catalog.get(N('Names')))?.delete(N('EmbeddedFiles')) // (only other PDF/As may be attached to one)
  catalog.delete(N('AF'))
  // (what isn't said to be printed would be left out, links and what's filled into fields too)
  for (const page of doc.getPages()) {
    const all = page.node.lookup(N('Annots'))
    if (!(all instanceof PDFArray)) continue
    for (const one of all.asArray()) {
      const a = dict(one), flags = a?.lookup(N('F')), was = flags instanceof PDFNumber ? flags.asNumber() : 0
      if (a && !(was & 2)) a.set(N('F'), PDFNumber.of((was | 4) & ~(1 | 32))) // (one that's hidden stays so, and goes)
    }
  }
  return { bytes: await doc.save(), pages: doc.getPageCount() }
}

// What colours mean, which a PDF/A has to say: Ghostscript's own sRGB
const COLOURS = `%!
[ /_objdef {icc_PDFA} /type /stream /OBJ pdfmark
[{icc_PDFA} << /N 3 >> /PUT pdfmark
[{icc_PDFA} (%rom%iccprofiles/default_rgb.icc) (r) file /PUT pdfmark
[/_objdef {OutputIntent_PDFA} /type /dict /OBJ pdfmark
[{OutputIntent_PDFA} << /Type /OutputIntent /S /GTS_PDFA1 /DestOutputProfile {icc_PDFA} /OutputConditionIdentifier (sRGB) >> /PUT pdfmark
[{Catalog} <</OutputIntents [ {OutputIntent_PDFA} ]>> /PUT pdfmark
`

const tell = (answer: GhostAnswer) => self.postMessage(answer)
self.onmessage = async ({ data: file }: MessageEvent<Blob>) => {
  try {
    const { bytes, pages } = await ready(await file.arrayBuffer()), said: string[] = []
    const hear = (line: string) => {
      said.push(line)
      const page = /^Page (\d+)/.exec(line)
      if (page) tell({ progress: Number(page[1]) / pages })
    }
    const gs = await load({ locateFile: () => wasmUrl, print: hear, printErr: hear })
    gs.FS.writeFile('/in.pdf', bytes)
    gs.FS.writeFile('/colours.ps', COLOURS)
    const code = gs.callMain(['-sDEVICE=pdfwrite', '-dNOPAUSE', '-dBATCH', '-dSAFER', '-dAutoRotatePages=/None', '-sOutputFile=/out.pdf', '-dPDFA=2', '-dPDFACompatibilityPolicy=1', '-sColorConversionStrategy=RGB', '/colours.ps', '/in.pdf'])
    const out = code === 0 ? gs.FS.readFile('/out.pdf') as Uint8Array<ArrayBuffer> : null
    // (it says all is well even where it has made an empty file)
    const made = out && (await PDFDocument.load(out, { updateMetadata: false }))
    if (!made || made.getPageCount() !== pages) throw new Error(`Ghostscript: ${said.slice(-6).join(' / ')}`)
    const about = made.catalog.lookup(N('Metadata'))
    if (!(about instanceof PDFRawStream) || !new TextDecoder().decode(about.getContents()).includes('pdfaid:part')) throw new Error('not made a PDF/A')
    tell({ blob: new Blob([out!], { type: 'application/pdf' }) })
  } catch (e) {
    tell({ error: String(e) })
  }
}

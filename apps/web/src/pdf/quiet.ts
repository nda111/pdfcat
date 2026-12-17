// A PDF for the browser's own viewer, where it's printed from: that one runs the document's JavaScript (an alert of its own, over pdfcat's
// page). None of it is needed to print; what's saved keeps it, as the file is the user's.
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFStream, type PDFObject } from '@cantoo/pdf-lib'

const N = PDFName.of
/** Without what its document does by itself; null: it does nothing, it's fine as it is */
export async function quiet(file: ArrayBuffer): Promise<Uint8Array | null> {
  const doc = await PDFDocument.load(file, { updateMetadata: false })
  let gone = 0
  const left: (PDFObject | undefined)[] = doc.context.enumerateIndirectObjects().map(([, o]) => o)
  for (let o = left.pop(); o || left.length; o = left.pop()) {
    if (o instanceof PDFArray) for (const each of o.asArray()) left.push(each)
    const dict = o instanceof PDFStream ? o.dict : o instanceof PDFDict ? o : null
    if (!dict) continue
    // (as the file opens, or a page or a field is come to; and an action itself, wherever one leads to it)
    for (const key of ['OpenAction', 'AA', 'JS', 'JavaScript']) if (dict.has(N(key)) && !(key === 'OpenAction' && doc.context.lookup(dict.get(N(key))) instanceof PDFArray)) { dict.delete(N(key)); gone++ }
    for (const each of dict.values()) left.push(each)
  }
  return gone ? doc.save({ addDefaultPage: false, updateFieldAppearances: false }) : null
}

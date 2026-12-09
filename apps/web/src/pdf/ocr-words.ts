// The words read on a page (see unseen-text.ts: each where it is, one after another), as they're written there; and the same with some of them written anew,
// as they're told to be by who looked. (For the worker that writes files: nothing of the window in it.)
import { decodePDFRawStream, PDFArray, PDFDocument, PDFName, PDFRawStream, PDFStream, type PDFObject } from '@cantoo/pdf-lib'
import { DOUBTED } from './unseen-text'

/** One of them: where it starts on its baseline, which way its letters go on (as long as it is) and up (as high), in the page's own units; whether it's in doubt */
export type ReadWord = { text: string; at: [number, number]; along: [number, number]; up: [number, number]; doubt: boolean; /** each letter, how likely, and what else it might be */ alts?: [string, number][][] }
const LINE = /^(?:(\/\w+) (?:<<\/Alt <([0-9a-fA-F]*)>>> BDC|BMC) )?(\S+) (\S+) (\S+) (\S+) (\S+) (\S+) Tm <([0-9a-fA-F]*)> Tj( EMC)?$/
const textOf = (hex: string) => String.fromCharCode(...(hex.match(/.{4}/g) ?? []).map((h) => parseInt(h, 16)))
const hexOf = (text: string) => [...text].flatMap((c) => c.split('')).map((c) => c.charCodeAt(0).toString(16).padStart(4, '0')).join('')

function codeOf(doc: PDFDocument, index: number) {
  const all = doc.getPages()[index]!.node.Contents()
  const streams: PDFObject[] = all instanceof PDFArray ? all.asArray().map((o) => doc.context.lookup(o)!) : all ? [all] : []
  return streams.map((s) => (s instanceof PDFRawStream ? new TextDecoder('latin1').decode(decodePDFRawStream(s).decode()) : s instanceof PDFStream ? new TextDecoder('latin1').decode(s.getContents()) : ''))
}

export async function readWords(file: ArrayBuffer, index: number): Promise<ReadWord[]> {
  const doc = await PDFDocument.load(file, { updateMetadata: false }), words: ReadWord[] = []
  for (const code of codeOf(doc, index)) for (const line of code.split('\n')) {
    const m = LINE.exec(line)
    if (!m) continue
    const [a, b, c, d, x, y] = m.slice(3, 9).map(Number) as [number, number, number, number, number, number], text = textOf(m[9]!), letters = text.replace(/ $/, '').length
    let alts: ReadWord['alts']
    try { if (m[2]) alts = JSON.parse(textOf(m[2])) } catch { /* (not ours) */ }
    words.push({ text: text.replace(/ $/, ''), at: [x, y], along: [a * 0.5 * letters, b * 0.5 * letters], up: [c, d], doubt: m[1] === DOUBTED, alts })
  }
  return words
}

/** `told`: what each is (by its place among them), looked at: no longer in doubt, whether it's another now or not */
export async function fixWords(file: ArrayBuffer, index: number, told: Record<number, string>): Promise<Uint8Array> {
  const doc = await PDFDocument.load(file, { updateMetadata: false }), node = doc.getPages()[index]!.node
  let k = 0
  const code = codeOf(doc, index).join('\n').split('\n').map((line) => {
    const m = LINE.exec(line)
    if (!m) return line
    const mine = k++
    if (!(mine in told)) return line
    const [a, b, c, d, x, y] = m.slice(3, 9), was = textOf(m[9]!), space = was.endsWith(' '), before = was.replace(/ $/, '').length, now = told[mine]!.normalize('NFC').trim() || '·', by = before / [...now].flatMap((ch) => ch.split('')).length
    // (as long as it was: the letters of the new are as much wider or narrower)
    return `${Number(a) * by} ${Number(b) * by} ${c} ${d} ${x} ${y} Tm <${hexOf(now + (space ? ' ' : ''))}> Tj`
  }).join('\n')
  node.set(PDFName.of('Contents'), doc.context.register(doc.context.flateStream(code)))
  return doc.save()
}

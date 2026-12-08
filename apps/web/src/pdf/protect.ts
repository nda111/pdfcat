// A copy of a document with a lock (a password), a certificate's signature, or both: locked first, then signed, as signing covers the
// file's very bytes. Passwords and keys are used here and kept nowhere.
import { PDFArray, PDFCatalog, PDFDict, PDFDocument, PDFHexString, PDFInvalidObject, PDFName, PDFPageLeaf, PDFPageTree, PDFStream, PDFString, type PDFContext, type PDFObject, type PDFRef } from '@cantoo/pdf-lib'
import { read, signWith } from './certificate'
import { isWrapped, unwrap, wrap } from './wrapped'

export type Lock = { algorithm: 'AES-256' | 'AES-128' | 'ML-KEM'; open: string; /** lifts what isn't allowed ('': all is) */ owner: string; may: { printing: boolean; copying: boolean; changing: boolean } }
export type Signing = { file: Blob; password: string; reason: string }
/** What a file's lock is: by which algorithm, and whether it takes a password to open it */
export type LockInfo = { algorithm: string; opens: boolean }
/** (what went wrong, told by its message) */
export const BAD_CERTIFICATE = 'certificate password', NO_KEY = 'certificate without a key that can be used', BAD_PASSWORD = 'password incorrect'

const N = (name: string) => PDFName.of(name), HOLD = 16384 // (hex digits kept free for the signature)

/** `cover`: the page other programs show instead, if they can't open it (a PNG) */
export async function protect(file: ArrayBuffer, lock: Lock | null, signing: Signing | null, cover: ArrayBuffer | null): Promise<Uint8Array> {
  const post = lock?.algorithm === 'ML-KEM', doc = await PDFDocument.load(file, { updateMetadata: false }), { context } = doc
  const certificate = signing && read(new Uint8Array(await signing.file.arrayBuffer()), signing.password)
  if (signing && certificate) place(doc, certificate.name, signing.reason)
  if (lock && !post) {
    doc.encrypt({
      algorithm: lock.algorithm as 'AES-256', userPassword: lock.open, ownerPassword: lock.owner || lock.open,
      permissions: { printing: lock.may.printing ? 'highResolution' : false, copying: lock.may.copying, modifying: lock.may.changing, annotating: lock.may.changing, fillingForms: lock.may.changing, documentAssembly: lock.may.changing, contentAccessibility: true },
    })
    lockStrings(context)
  }
  let bytes: Uint8Array = await doc.save({ addDefaultPage: false, updateFieldAppearances: false })
  if (certificate) bytes = seal(bytes, certificate)
  return post ? wrap(bytes, lock.open, cover!) : bytes
}

/** A field for the signature, which isn't seen on any page, with room for it */
function place(doc: PDFDocument, name: string, reason: string) {
  const { context, catalog } = doc, page = doc.getPage(0)
  const signature = context.register(context.obj({
    Type: 'Sig', Filter: 'Adobe.PPKLite', SubFilter: 'adbe.pkcs7.detached', ByteRange: [0, 9999999999, 9999999999, 9999999999], Contents: PDFHexString.of('0'.repeat(HOLD)),
    Name: PDFHexString.fromText(name), M: PDFString.fromDate(new Date()), ...(reason ? { Reason: PDFHexString.fromText(reason) } : {}),
  } as never))
  const there = catalog.lookup(N('AcroForm')), form = there instanceof PDFDict ? there : (context.obj({}) as PDFDict), fields = form.lookup(N('Fields')), list = fields instanceof PDFArray ? fields.asArray() : []
  const widget = context.register(context.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Sig', T: PDFString.of(`Signature ${crypto.randomUUID().slice(0, 8)}`), V: signature, F: 132, Rect: [0, 0, 0, 0], P: page.ref } as never))
  const annots = page.node.lookup(N('Annots'))
  page.node.set(N('Annots'), context.obj([...(annots instanceof PDFArray ? annots.asArray() : []), widget]))
  form.set(N('Fields'), context.obj([...list, widget]))
  form.set(N('SigFlags'), context.obj(3))
  if (!(there instanceof PDFDict)) catalog.set(N('AcroForm'), context.register(form))
}

/** The strings the library leaves as they are: in what isn't packed together with others when it's written (and so locked as a whole) */
function lockStrings(context: PDFContext) {
  const { security } = context
  if (!security) return
  for (const [ref, object] of context.enumerateIndirectObjects()) {
    const apart = object instanceof PDFStream || object instanceof PDFCatalog || object instanceof PDFPageTree || object instanceof PDFPageLeaf || ref.generationNumber !== 0 || (object instanceof PDFDict && object.lookup(N('Type')) === N('Sig'))
    if (!apart || ref === (context.trailerInfo.Encrypt as PDFRef | undefined)) continue
    const lock = security.getEncryptFn(ref.objectNumber, ref.generationNumber)
    const locked = (o: PDFObject): PDFObject => {
      if (o instanceof PDFString || o instanceof PDFHexString) return PDFHexString.of([...lock(o.asBytes())].map((b) => b.toString(16).padStart(2, '0')).join(''))
      if (o instanceof PDFArray) o.asArray().forEach((each, i) => o.set(i, locked(each)))
      // (the signature itself is never locked)
      if (o instanceof PDFDict) for (const [key, value] of o.entries()) if (!(key === N('Contents') && o.lookup(N('Type')) === N('Sig'))) o.set(key, locked(value))
      return o
    }
    locked(object instanceof PDFStream ? object.dict : object)
  }
}

/** Signs all of the file but the place the signature goes */
function seal(bytes: Uint8Array, certificate: ReturnType<typeof read>): Uint8Array {
  const text = (s: string) => new TextEncoder().encode(s), find = (what: Uint8Array, from = 0) => { outer: for (let i = from; i <= bytes.length - what.length; i++) { for (let j = 0; j < what.length; j++) if (bytes[i + j] !== what[j]) continue outer; return i } return -1 }
  const start = find(text(`<${'0'.repeat(400)}`)), end = find(text('>'), start) + 1, range = find(text('/ByteRange')), open = find(text('['), range), close = find(text(']'), range) + 1
  if (start < 0 || range < 0) throw new Error('no place for the signature')
  bytes.set(text(`[0 ${start} ${end} ${bytes.length - end}]`.padEnd(close - open, ' ')), open)
  const signed = new Uint8Array(bytes.length - (end - start))
  signed.set(bytes.subarray(0, start))
  signed.set(bytes.subarray(end), start)
  const hex = signWith(certificate, signed)
  if (hex.length > end - start - 2) throw new Error('the signature is too long')
  bytes.set(text(hex.padEnd(end - start - 2, '0')), start + 1)
  return bytes
}

/** A locked file without its lock, and what that was */
export async function unlock(file: ArrayBuffer, password: string): Promise<{ bytes: Uint8Array; lock: LockInfo }> {
  const all = new Uint8Array(file)
  if (isWrapped(all)) return { bytes: await unwrap(all, password), lock: { algorithm: 'ML-KEM-1024 + AES-256', opens: true } }
  const lock = { algorithm: algorithmOf(all), opens: !!password }, doc = await PDFDocument.load(file, { updateMetadata: false, password })
  // (the library leaves in it how it was locked, and its old tables, unread, which say that it still is)
  for (const [ref, object] of doc.context.enumerateIndirectObjects()) {
    if (object instanceof PDFInvalidObject) {
      const bytes = new Uint8Array(object.sizeInBytes())
      object.copyBytesInto(bytes, 0)
      if (/\/Type\s*\/XRef\b/.test(new TextDecoder('latin1').decode(bytes))) doc.context.delete(ref)
    } else if (object instanceof PDFStream ? [N('XRef'), N('ObjStm')].includes(object.dict.get(N('Type')) as PDFName) : object instanceof PDFDict && object.get(N('Filter')) === N('Standard') && object.has(N('O')) && object.has(N('U'))) doc.context.delete(ref)
  }
  return { bytes: await doc.save({ addDefaultPage: false, updateFieldAppearances: false }), lock }
}
/** By what its list of how it's locked says, which isn't locked itself */
function algorithmOf(bytes: Uint8Array): string {
  const text = new TextDecoder('latin1').decode(bytes), v = [...text.matchAll(/\/Filter\s*\/Standard\b/g)].map((m) => text.slice(Math.max(0, m.index - 1500), m.index + 1500)).map((near) => ({ v: Number(/\/V\s+(\d)/.exec(near)?.[1] ?? 0), method: /\/CFM\s*\/(\w+)/.exec(near)?.[1], length: Number(/\/Length\s+(\d+)/.exec(near)?.[1] ?? 0) })).find((l) => l.v)
  return !v ? '?' : v.method === 'AESV3' || v.v === 5 ? 'AES-256' : v.method === 'AESV2' ? 'AES-128' : `RC4-${v.v === 1 ? 40 : v.length >= 40 ? v.length : 128}`
}

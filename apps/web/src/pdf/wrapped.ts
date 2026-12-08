// A document locked by ML-KEM as well as AES. PDF itself knows no such lock, so it's done as PDF 2.0 provides for others' (an unencrypted
// wrapper, ISO 32000-2, 7.6.7): the locked document is an attachment of one that says what to open it with.
//
// A password is no key that's exchanged, which is what ML-KEM is for; with it alone it's no safer than AES-256, and it's never less safe: what's
// locked takes the password, stretched, and the ML-KEM secret, both. (The key to that is locked by the password too.)
import { hkdf } from '@noble/hashes/hkdf.js'
import { scryptAsync } from '@noble/hashes/scrypt.js'
import { sha256 } from '@noble/hashes/sha2.js'
import { ml_kem1024 } from '@noble/post-quantum/ml-kem.js'
import { AFRelationship, PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFStream, PDFString, decodePDFRawStream, type PDFObject } from '@cantoo/pdf-lib'
import { BAD_PASSWORD } from './protect'

const NAME = 'pdfcat-ML-KEM', MARK = 'pdfcat-ml-kem-1\n', N = (name: string) => PDFName.of(name)
const base64 = (bytes: Uint8Array) => { let s = ''; for (const b of bytes) s += String.fromCharCode(b); return btoa(s) }, from64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n)), utf8 = (text: string) => new TextEncoder().encode(text), joined = (...parts: Uint8Array[]) => { const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { all.set(p, at); at += p.length } return all }

type Head = { kem: 'ML-KEM-1024'; cipher: 'AES-256-GCM'; kdf: 'scrypt'; n: number; r: number; p: number; salt: string; /** the key to the secret, locked by the password */ key: string; keyIv: string; /** the secret, locked by ML-KEM */ secret: string; iv: string }
const aes = async (how: 'encrypt' | 'decrypt', key: Uint8Array, iv: Uint8Array, data: Uint8Array, about: Uint8Array) =>
  new Uint8Array(await crypto.subtle[how]({ name: 'AES-GCM', iv: iv as BufferSource, additionalData: about as BufferSource }, await crypto.subtle.importKey('raw', key as BufferSource, 'AES-GCM', false, [how]), data as BufferSource))
/** Two keys from a password: one for the key to the secret, one for the document */
async function keysOf(password: string, { n, r, p, salt }: Pick<Head, 'n' | 'r' | 'p' | 'salt'>) {
  if (!(n <= 2 ** 20 && r <= 16 && p <= 4)) throw new Error('not as it should be') // (a file made to take all there is)
  const long = await scryptAsync(utf8(password.normalize('NFKC')), from64(salt), { N: n, r, p, dkLen: 64, maxmem: 2 ** 31 })
  return [long.slice(0, 32), long.slice(32)] as const
}

export async function wrap(file: Uint8Array, password: string, cover: ArrayBuffer): Promise<Uint8Array> {
  const how = { n: 2 ** 17, r: 8, p: 1, salt: base64(random(16)) }, [own, half] = await keysOf(password, how), { publicKey, secretKey } = ml_kem1024.keygen(), { cipherText, sharedSecret } = ml_kem1024.encapsulate(publicKey), keyIv = random(12), iv = random(12)
  const head: Head = { kem: 'ML-KEM-1024', cipher: 'AES-256-GCM', kdf: 'scrypt', ...how, key: base64(await aes('encrypt', own, keyIv, secretKey, utf8(MARK))), keyIv: base64(keyIv), secret: base64(cipherText), iv: base64(iv) }, said = utf8(JSON.stringify(head))
  const locked = await aes('encrypt', hkdf(sha256, joined(sharedSecret, half), from64(how.salt), utf8(NAME), 32), iv, file, said), length = new Uint8Array(4)
  new DataView(length.buffer).setUint32(0, said.length)

  const doc = await PDFDocument.create({ updateMetadata: false }), { context, catalog } = doc, page = doc.addPage([595, 842])
  await doc.attach(joined(utf8(MARK), length, said, locked), 'locked.pdfcat', { mimeType: 'application/octet-stream', description: NAME, afRelationship: AFRelationship.EncryptedPayload })
  page.drawImage(await doc.embedPng(cover), { x: 0, y: 0, width: 595, height: 842 })
  await doc.flush()
  // (told as PDF 2.0 wants it)
  for (const [, o] of context.enumerateIndirectObjects()) if (o instanceof PDFDict && o.lookup(N('Type')) === N('Filespec')) o.set(N('EP'), context.obj({ Type: 'EncryptedPayload', Subtype: NAME, Version: PDFString.of('1') } as never))
  catalog.set(N('Collection'), context.obj({ Type: 'Collection', View: 'H' }))
  return doc.save({ useObjectStreams: false })
}

const holds = (bytes: Uint8Array, text: string) => { const what = utf8(text); outer: for (let i = bytes.indexOf(what[0]!); i >= 0; i = bytes.indexOf(what[0]!, i + 1)) { for (let j = 1; j < what.length; j++) if (bytes[i + j] !== what[j]) continue outer; return true } return false }
export const isWrapped = (bytes: Uint8Array) => holds(bytes, `/${NAME}`) && holds(bytes, 'EncryptedPayload')

export async function unwrap(file: Uint8Array, password: string): Promise<Uint8Array> {
  const doc = await PDFDocument.load(file, { updateMetadata: false }), payload = [...doc.context.enumerateIndirectObjects()].map(([, o]) => o).find((o): o is PDFDict => o instanceof PDFDict && o.lookup(N('Type')) === N('Filespec') && o.has(N('EP'))), files = payload?.lookup(N('EF'))
  const stream: PDFObject | undefined = files instanceof PDFDict ? (files.lookup(N('F')) ?? files.lookup(N('UF'))) : undefined
  if (!(stream instanceof PDFStream)) throw new Error('not as it should be')
  const all = stream instanceof PDFRawStream && stream.dict.lookup(N('Filter')) && !(stream.dict.lookup(N('Filter')) instanceof PDFArray && !(stream.dict.lookup(N('Filter')) as PDFArray).size()) ? decodePDFRawStream(stream).decode() : stream.getContents(), at = MARK.length, length = new DataView(all.buffer, all.byteOffset + at, 4).getUint32(0), said = all.subarray(at + 4, at + 4 + length), head = JSON.parse(new TextDecoder().decode(said)) as Head
  const [own, half] = await keysOf(password, head)
  let secretKey: Uint8Array
  try {
    secretKey = await aes('decrypt', own, from64(head.keyIv), from64(head.key), utf8(MARK))
  } catch {
    throw new Error(BAD_PASSWORD)
  }
  return aes('decrypt', hkdf(sha256, joined(ml_kem1024.decapsulate(from64(head.secret), secretKey), half), from64(head.salt), utf8(NAME), 32), from64(head.iv), all.subarray(at + 4 + length), said)
}

// The signatures in a file: who made them, as their certificates say, and whether what they cover is as it was then. Whether someone really
// is who a certificate says isn't told: that takes lists of who may make them, and asking whether they're still good.
import forge from 'node-forge'
import { nameIn } from './certificate'

export type Signature = {
  name: string; issuer: string; /** it's vouched for by itself only */ self: boolean; time: number | null; /** its certificate was good then */ inTime: boolean | null
  /** what it covers is as it was signed; null: it can't be told (an algorithm that isn't known here) */
  intact: boolean | null
  /** all of the file; or there's more after it (another signature, or a change saved behind it) */
  whole: boolean
}
type Asn1 = { tagClass: number; type: number; value: string | Asn1[] }
const { asn1 } = forge, kids = (a: Asn1 | undefined) => (Array.isArray(a?.value) ? a.value : []), oid = (a: Asn1 | undefined) => (a && typeof a.value === 'string' ? asn1.derToOid(a.value as never) : ''), der = (a: Asn1) => Uint8Array.from(asn1.toDer(a as never).getBytes(), (c) => c.charCodeAt(0)), raw = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0))
const HASHES: Record<string, string> = { '1.3.14.3.2.26': 'SHA-1', '2.16.840.1.101.3.4.2.1': 'SHA-256', '2.16.840.1.101.3.4.2.2': 'SHA-384', '2.16.840.1.101.3.4.2.3': 'SHA-512' }
const CURVES: Record<string, [string, number]> = { '1.2.840.10045.3.1.7': ['P-256', 32], '1.3.132.0.34': ['P-384', 48], '1.3.132.0.35': ['P-521', 66] }

export async function signaturesIn(file: ArrayBuffer): Promise<Signature[]> {
  const bytes = new Uint8Array(file), text = new TextDecoder('latin1').decode(bytes), found: (Signature & { end: number })[] = []
  for (const [, a, b, c, d] of text.matchAll(/\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/g)) {
    const [from, long, next, rest] = [a, b, c, d].map(Number) as [number, number, number, number], gap = text.slice(from + long, next), hex = /^\s*<([\da-fA-F\s]+)>\s*$/.exec(gap)?.[1]?.replace(/\s/g, '')
    if (from !== 0 || !hex || next + rest > bytes.length || found.some((f) => f.end === next + rest)) continue
    const covered = new Uint8Array(long + rest)
    covered.set(bytes.subarray(0, long))
    covered.set(bytes.subarray(next, next + rest), long)
    try {
      found.push({ ...(await look(forge.util.hexToBytes(hex), covered)), whole: !text.slice(next + rest).trim(), end: next + rest })
    } catch (e) {
      console.error(e)
      found.push({ name: '', issuer: '', self: false, time: null, inTime: null, intact: null, whole: false, end: next + rest })
    }
  }
  return found.sort((x, y) => x.end - y.end).map(({ end: _, ...s }) => s)
}

async function look(contents: string, covered: Uint8Array): Promise<Omit<Signature, 'whole'>> {
  // ContentInfo { signedData { version, digests, content, [0] certificates, [1] lists, signers } }
  const data = kids(kids(kids(asn1.fromDer(forge.util.createBuffer(contents), { strict: true, parseAllBytes: false } as never) as unknown as Asn1)[1])[0]), certificates = kids(data.find((x) => x.tagClass === asn1.Class.CONTEXT_SPECIFIC && x.type === 0)), signer = kids(kids(data.at(-1))[0])
  const [, who, digest] = signer, attributes = signer.find((x) => x.tagClass === asn1.Class.CONTEXT_SPECIFIC && x.type === 0), after = signer.slice(signer.indexOf(attributes ?? digest!) + 1), [method, signature] = after, serial = kids(who)[1]?.value
  // Certificate { TBS { [0] version, serial, algorithm, issuer, validity, subject, key }, … }
  const partsOf = (c: Asn1) => { const t = kids(kids(c)[0]); return t[0]?.tagClass === asn1.Class.CONTEXT_SPECIFIC ? t.slice(1) : t }, own = certificates.find((c) => partsOf(c)[0]?.value === serial) ?? certificates[0]!, [, , issuer, validity, subject, key] = partsOf(own)
  const named = (x: Asn1 | undefined) => nameIn({ getField: (short) => { const want = { CN: '2.5.4.3', O: '2.5.4.10' }[short]; for (const set of kids(x)) for (const pair of kids(set)) if (oid(kids(pair)[0]) === want) return { value: kids(pair)[1]?.value }; return null } })
  const when = (x: Asn1 | undefined) => (x && typeof x.value === 'string' ? (x.type === asn1.Type.UTCTIME ? asn1.utcTimeToDate(x.value) : asn1.generalizedTimeToDate(x.value)).getTime() : null)
  const attribute = (id: string) => kids(kids(kids(attributes).find((x) => oid(kids(x)[0]) === id))[1])[0], time = when(attribute('1.2.840.113549.1.9.5')), [starts, ends] = kids(validity).map(when), base = { name: named(subject), issuer: named(issuer), self: !!issuer && !!subject && forge.util.bytesToHex(asn1.toDer(issuer as never).getBytes()) === forge.util.bytesToHex(asn1.toDer(subject as never).getBytes()), time, inTime: time && starts && ends ? time >= starts && time <= ends : null }
  const hash = HASHES[oid(kids(digest)[0])]
  if (!hash || !key || !signature || typeof signature.value !== 'string') return { ...base, intact: null }
  const told = attribute('1.2.840.113549.1.9.4')?.value, is = new Uint8Array(await crypto.subtle.digest(hash, covered as BufferSource))
  if (attributes && (typeof told !== 'string' || raw(told).join() !== is.join())) return { ...base, intact: false }
  const signed = attributes ? der({ ...attributes, tagClass: asn1.Class.UNIVERSAL, type: asn1.Type.SET }) : covered, about = kids(kids(key)[0]), kind = oid(about[0]), how = oid(kids(method)[0])
  let rule: RsaHashedImportParams | EcKeyImportParams, by: AlgorithmIdentifier | RsaPssParams | EcdsaParams, mark = raw(signature.value)
  if (kind === '1.2.840.113549.1.1.1' && how === '1.2.840.113549.1.1.10') {
    const given = kids(kids(method)[1]), part = (n: number) => kids(given.find((x) => x.type === n))[0], salt = part(2)
    rule = { name: 'RSA-PSS', hash: HASHES[oid(kids(part(0))[0])] ?? 'SHA-1' }
    by = { name: 'RSA-PSS', saltLength: salt && typeof salt.value === 'string' ? raw(salt.value).reduce((n, b) => n * 256 + b, 0) : 20 }
  } else if (kind === '1.2.840.113549.1.1.1') {
    rule = { name: 'RSASSA-PKCS1-v1_5', hash }
    by = { name: 'RSASSA-PKCS1-v1_5' }
  } else if (CURVES[oid(about[1])]) {
    const [namedCurve, size] = CURVES[oid(about[1])]!, two = kids(asn1.fromDer(signature.value) as unknown as Asn1).map((x) => { const v = raw(x.value as string), out = new Uint8Array(size), bare = v.subarray(Math.max(0, v.length - size)); out.set(bare, size - bare.length); return out })
    rule = { name: 'ECDSA', namedCurve }
    by = { name: 'ECDSA', hash }
    mark = new Uint8Array([...two[0]!, ...two[1]!])
  } else return { ...base, intact: null }
  return { ...base, intact: await crypto.subtle.verify(by, await crypto.subtle.importKey('spki', der(key) as BufferSource, rule, false, ['verify']), mark as BufferSource, signed as BufferSource) }
}

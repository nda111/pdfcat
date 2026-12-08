// A certificate with its key, from a file (.p12, .pfx), and a signature made with it
import forge from 'node-forge'
import { BAD_CERTIFICATE, NO_KEY } from './protect'

type Certificate = { name: string; issuer: string; until: Date; from: Date; key: forge.pki.rsa.PrivateKey; own: forge.pki.Certificate; all: forge.pki.Certificate[] }
const binary = (bytes: Uint8Array) => { let s = ''; for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768)); return s }
/** (its strings are UTF-8, taken letter by letter) */
const utf8 = (text: string) => { try { return forge.util.decodeUtf8(text) } catch { return text } }
export const nameIn = (of: { getField: (name: string) => { value?: unknown } | null }) => utf8(String(of.getField('CN')?.value ?? of.getField('O')?.value ?? ''))

export function read(file: Uint8Array, password: string): Certificate {
  let p12: forge.pkcs12.Pkcs12Pfx
  try {
    p12 = forge.pkcs12.pkcs12FromAsn1(forge.asn1.fromDer(forge.util.createBuffer(binary(file))), password)
  } catch (e) {
    throw new Error(/password|MAC|decrypt/i.test(String(e)) ? BAD_CERTIFICATE : NO_KEY, { cause: e })
  }
  const bags = (type: string) => p12.getBags({ bagType: type })[type] ?? [], key = [...bags(forge.pki.oids.pkcs8ShroudedKeyBag!), ...bags(forge.pki.oids.keyBag!)].map((b) => b.key).find(Boolean) as forge.pki.rsa.PrivateKey | undefined
  const all = bags(forge.pki.oids.certBag!).flatMap((b) => b.cert ?? []), own = key && all.find((c) => (c.publicKey as forge.pki.rsa.PublicKey).n?.equals(key.n))
  if (!key || !own) throw new Error(NO_KEY)
  return { name: nameIn(own.subject), issuer: nameIn(own.issuer), from: own.validity.notBefore, until: own.validity.notAfter, key, own, all }
}

/** In hex: detached, with the time and what's signed told in it */
export function signWith({ key, own, all }: Certificate, content: Uint8Array): string {
  const signed = forge.pkcs7.createSignedData(), { oids } = forge.pki
  signed.content = forge.util.createBuffer(binary(content))
  for (const c of all) signed.addCertificate(c)
  signed.addSigner({ key, certificate: own, digestAlgorithm: oids.sha256!, authenticatedAttributes: [{ type: oids.contentType!, value: oids.data! }, { type: oids.messageDigest! }, { type: oids.signingTime!, value: new Date() as never }] })
  signed.sign({ detached: true })
  return forge.util.bytesToHex(forge.asn1.toDer(signed.toAsn1()).getBytes())
}

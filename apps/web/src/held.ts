// Bookshelf documents with changes not saved when the account was signed out: held in this browser under that account (its server and
// id), as corecat's sync holds changes not sent yet, and saved to the bookshelf when that same account is signed in again, never to
// another. Those of a locked file are held locked (vault.ts), as the vault was open then: nothing of them is kept here in the clear.
/** `node`: a file of the drive's (2.1: `shelf` is its node), and what saving it later takes (drive.ts) */
export type Held = { key: string; shelf: string; name: string; pages: number; locked: boolean; blob: Blob; node?: { base?: string; locked: boolean; sealedName?: string } }

const DB = 'pdfcat-held', STORE = 'held'
let opening: Promise<IDBDatabase> | null = null
const db = () => (opening ??= new Promise((done, fail) => {
  const r = indexedDB.open(DB, 1)
  r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: ['key', 'shelf'] })
  r.onsuccess = () => done(r.result)
  r.onerror = () => fail(r.error)
}))
const asked = <T>(req: IDBRequest<T>) => new Promise<T>((done, fail) => { req.onsuccess = () => done(req.result); req.onerror = () => fail(req.error) })

export async function hold(h: Held) { await asked((await db()).transaction(STORE, 'readwrite').objectStore(STORE).put(h)) }
/** Those held for this account (`key`: its server and id) */
export async function heldFor(key: string): Promise<Held[]> {
  const all = await asked((await db()).transaction(STORE).objectStore(STORE).getAll() as IDBRequest<Held[]>)
  return all.filter((h) => h.key === key)
}
export async function letGo(h: Pick<Held, 'key' | 'shelf'>) { await asked((await db()).transaction(STORE, 'readwrite').objectStore(STORE).delete([h.key, h.shelf])) }

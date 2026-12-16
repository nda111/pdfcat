// What's open, kept in this browser (IndexedDB) and there again on the next visit: the documents with their history, and
// a copy of each file. (A copy, not the file's place on disk: the browser would ask leave to read each one again.)
import { asNow } from './earlier'
import { allDocs, initialState, usedSources, type State } from './documents'
import { addSource, type Source } from './pdf/source'
import { SPACE } from './windows'

let db: IDBDatabase | null = null

const done = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => {
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
})
const read = <T>(store: 'sources' | 'session', key: string) => done(db!.transaction(store).objectStore(store).get(key) as IDBRequest<T | undefined>)
/** One change, resolved once it's on disk */
const write = (store: 'sources' | 'session', act: (s: IDBObjectStore) => void) => new Promise<void>((resolve, reject) => {
  if (!db) return resolve()
  const tx = db.transaction(store, 'readwrite')
  act(tx.objectStore(store))
  tx.oncomplete = () => resolve()
  tx.onabort = tx.onerror = () => reject(tx.error)
})

/** `kept`: whether the browser lets anything be kept */
export type Loaded = { kept: boolean; state: State | null; clock: number }

/** Opens it, and (`take`) takes up what's there; not when another tab has told what's open */
export async function loadSession(take: boolean): Promise<Loaded> {
  try {
    const request = indexedDB.open(SPACE, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('sources', { keyPath: 'id' })
      request.result.createObjectStore('session')
    }
    db = await done(request)
    const found = take ? await read<State>('session', 'state') : undefined
    if (!take) return { kept: true, state: null, clock: 0 }
    const state = found && { ...initialState, ...asNow(found), closed: [], reopened: [] } // (closing can be undone on the same visit only: the files go then)
    const used = state ? usedSources(allDocs(state)) : new Set<string>()
    const there = new Set<string>()
    for (const id of (await done(db.transaction('sources').objectStore('sources').getAllKeys())) as string[]) {
      if (!used.has(id)) {
        await write('sources', (s) => s.delete(id)) // (left by a tab closed at a bad moment)
        continue
      }
      try {
        const source = (await read<Source>('sources', id))!
        await source.blob.slice(0, 1).arrayBuffer() // (the browser may have lost the file, not the note of it)
        addSource(source)
        there.add(id)
      } catch { /* missing */ }
    }
    if (!state) return { kept: true, state: null, clock: 0 }
    const docs = state.docs.map((d) => ({ ...d, missing: [...usedSources([d])].some((id) => !there.has(id)) }))
    const unmade = state.unmade.filter((u) => [...usedSources(u.docs)].every((id) => there.has(id)))
    return { kept: true, state: { ...state, docs, unmade }, clock: (await read<number>('session', 'clock')) ?? 0 }
  } catch (e) {
    console.error(e)
    db = null
    return { kept: false, state: null, clock: 0 }
  }
}

export const keepState = (state: State, clock: number) => write('session', (s) => {
  s.put(state, 'state')
  s.put(clock, 'clock')
})
/** The files of the user's server among what's open (drive.ts), kept with it: one is saved back there after a reload, or from another tab */
export const keepBeside = (key: 'drive', value: unknown) => write('session', (s) => s.put(value, key))
export const readBeside = <T>(key: 'drive') => (db ? read<T>('session', key) : Promise.resolve(undefined))
export const dropSource = (id: string) => write('sources', (s) => s.delete(id))
export async function keepSource(source: Source) {
  void navigator.storage?.persist?.() // (asks that it isn't cleared when the disk runs low)
  await write('sources', (s) => s.put(source))
  // from now on the copy on disk is used, and the one in memory let go
  const copy = db && (await read<Source>('sources', source.id))
  if (copy) source.blob = copy.blob
}

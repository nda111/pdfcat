// What the text reader needs, fetched from this site the first time it's used, and kept by the browser from then on. What has come is kept as it comes: called
// off, or the window closed, the next time goes on from there. A file is used only once all of it is there, and is what it should be.
export type OcrFiles = { engine: Blob; find: Blob; read: Blob; letters: Blob; /** how often words are written (see suggest.ts) */ words: Blob }
type Name = keyof OcrFiles
/** (told by the build: as big as each is, packed, and what it's recognised by) */
declare const __OCR__: Record<Name, { size: number; hash: string }>
const NAMES = Object.keys(__OCR__) as Name[], STORE = 'ocr-files', PIECE = 1 << 20 // (not called pdfcat-…: those go with each new version, see offline.js)
export const OCR_SIZE = NAMES.reduce((sum, n) => sum + __OCR__[n].size, 0)

// ---- what's told about it meanwhile
export type Coming = { /** bytes */ done: number; /** it's still to be said whether to: `again` is yes */ asked?: boolean; failed?: boolean; cancel: () => void; again: () => void }
let coming: Coming | null = null
const listeners = new Set<() => void>(), set = (to: Coming | null) => { coming = to; listeners.forEach((l) => l()) }
export const comingStore = { get: () => coming, subscribe: (l: () => void) => { listeners.add(l); return () => void listeners.delete(l) } }
const stay = (e: BeforeUnloadEvent) => e.preventDefault()

const key = (name: Name, piece?: number) => new URL(`ocr/${name}.${__OCR__[name].hash.slice(0, 16)}${piece === undefined ? '' : `.${piece}`}`, document.baseURI).href
const hashOf = async (blob: Blob) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()))].map((b) => b.toString(16).padStart(2, '0')).join('')
const unpacked = async (blob: Blob) => new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).blob()

/** (a browser that keeps nothing, as in a private window, may have none) */
const openStore = async () => { try { return await caches.open(STORE) } catch { return null } }
/** The pieces there are of one, from its start on */
async function partOf(store: Cache | null, name: Name) {
  const some: Blob[] = []
  for (let i = 0; store; i++) { const there = await store.match(key(name, i)); if (!there) break; some.push(await there.blob()) }
  return some
}
async function dropParts(store: Cache | null, name?: Name) {
  if (!store) return
  // (also those of a version that's gone)
  const now = NAMES.map((n) => key(n))
  for (const { url } of await store.keys()) if (name ? url.startsWith(`${key(name)}.`) : !now.some((k) => url === k || url.startsWith(`${k}.`))) await store.delete(url)
}

/** One, packed; `progress`: how much of it there is */
async function fetchOne(store: Cache | null, name: Name, progress: (done: number) => void, signal: AbortSignal, afresh = false): Promise<Blob> {
  const { size, hash } = __OCR__[name]
  if (afresh) await dropParts(store, name)
  const parts = afresh ? [] : await partOf(store, name)
  let have = parts.reduce((sum, p) => sum + p.size, 0)
  progress(have)
  if (have < size) {
    const answer = await fetch(new URL(`ocr/${name}.bin?${hash.slice(0, 8)}`, document.baseURI), { headers: { Range: `bytes=${have}-` }, cache: 'no-store', signal })
    if (!answer.ok || !answer.body) throw new Error(`${name}: ${answer.status}`)
    // (a server that can't go on from there sends all of it)
    if (answer.status !== 206 && have) { await dropParts(store, name); parts.length = have = 0 }
    let piece: Uint8Array<ArrayBuffer>[] = [], long = 0
    const keep = async () => {
      if (!long) return
      const blob = new Blob(piece)
      await store?.put(key(name, parts.length), new Response(blob)).catch(() => {}) // (no room: it's fetched again the next time)
      parts.push(blob)
      piece = []
      long = 0
    }
    const reader = answer.body.getReader()
    try {
      for (let next = await reader.read(); !next.done; next = await reader.read()) {
        piece.push(next.value)
        long += next.value.length
        have += next.value.length
        progress(Math.min(size, have))
        if (long >= PIECE) await keep()
      }
    } finally {
      await keep()
    }
  }
  const all = new Blob(parts)
  if (all.size !== size || (await hashOf(all)) !== hash) {
    if (afresh) throw new Error(`${name}: not what it should be`)
    return fetchOne(store, name, progress, signal, true)
  }
  await store?.put(key(name), new Response(all)).then(() => dropParts(store, name)).catch(() => {})
  return all
}

let files: Promise<OcrFiles> | null = null
/** All of them: kept from before, or fetched now, which is told about */
export function ocrFiles(signal: AbortSignal): Promise<OcrFiles> {
  files ??= load().catch((e) => { files = null; throw e })
  return Promise.race([files, new Promise<never>((_, reject) => { if (signal.aborted) reject(signal.reason); signal.addEventListener('abort', () => reject(signal.reason)) })])
}
async function load(): Promise<OcrFiles> {
  const store = await openStore(), packed = {} as Record<Name, Blob>
  const kept = async () => { for (const name of NAMES) { const there = packed[name] ?? (await (await store?.match(key(name)))?.blob()); if (there?.size === __OCR__[name].size) packed[name] = there } return NAMES.every((n) => packed[n]) }
  if (!(await kept())) await fetching(store, packed, kept)
  return Object.fromEntries(await Promise.all(NAMES.map(async (n) => [n, await unpacked(packed[n])]))) as OcrFiles
}
async function fetching(store: Cache | null, packed: Record<Name, Blob>, kept: () => Promise<boolean>) {
  const stop = new AbortController(), cancel = () => stop.abort()
  void navigator.storage?.persist?.().catch(() => {}) // (so that the browser doesn't clear it away when it's short of room)
  try {
    // (what's kept already of it is told: it goes on from there)
    const some = await Promise.all(NAMES.map(async (n) => packed[n]?.size ?? (await partOf(store, n)).reduce((sum, p) => sum + p.size, 0)))
    await new Promise<void>((yes, no) => { stop.signal.addEventListener('abort', () => no(stop.signal.reason), { once: true }); set({ done: some.reduce((a, b) => a + b, 0), asked: true, cancel, again: yes }) })
    set({ done: coming?.done ?? 0, cancel, again: () => {} })
    for (;;) {
      try {
        // (by one window at a time: the others find it there then)
        window.addEventListener('beforeunload', stay)
        await navigator.locks.request(STORE, { signal: stop.signal }, async () => {
          if (await kept()) return
          await dropParts(store)
          for (const name of NAMES) {
            if (packed[name]) continue
            const before = NAMES.filter((n) => packed[n]).reduce((sum, n) => sum + __OCR__[n].size, 0)
            packed[name] = await fetchOne(store, name, (done) => set({ done: before + done, cancel, again: () => {} }), stop.signal)
          }
        })
        return
      } catch (e) {
        if (stop.signal.aborted) throw stop.signal.reason
        console.error(e)
        // It's said that it didn't work; asked to, it goes on from where it was
        await new Promise<void>((again, reject) => { stop.signal.addEventListener('abort', () => reject(stop.signal.reason), { once: true }); set({ done: coming?.done ?? 0, failed: true, cancel, again }) })
        set({ done: coming?.done ?? 0, cancel, again: () => {} })
      }
    }
  } finally {
    window.removeEventListener('beforeunload', stay)
    set(null)
  }
}

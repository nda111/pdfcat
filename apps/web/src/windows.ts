// The editor, and the viewer: the same app, told apart by the address for as long as the page is there. The editor has many documents, the same ones in
// every tab of it. A viewer is opened with one file, in a window of its own with all that belongs to it (others opened there are tabs of it): what's kept for it is under its own name, so nothing that's
// read is in the editor. From one to the other only a file goes, when that's asked for, as it is at that moment.
import { NO_EXTENSIONS } from './compact'
import type { LockInfo } from './pdf/protect'
import type { Signature } from './pdf/signs'
import type { FileHandle } from './pdf/source'

const [, which, given] = /^#(view|edit)(?:\/([\w-]+))?$/.exec(location.hash) ?? []
/** This is a viewer (`?read`: how the installed app opens files) */
export const VIEWING = which === 'view' || new URLSearchParams(location.search).has('read')
const own = VIEWING ? (given ?? crypto.randomUUID()) : ''
/** What's kept, and told to other tabs, is under this name */
const VIEWERS = 'pdfcat-view-'
export const SPACE = VIEWING ? VIEWERS + own : 'pdfcat'
// (its name stays in the address: loaded again, or opened again once closed, it's the same)
const empty = VIEWING && !given && !location.search
if (VIEWING && (!given || location.search)) history.replaceState({ empty }, '', `${location.pathname}#view/${own}`)
window.addEventListener('hashchange', () => { if (VIEWING ? location.hash !== `#view/${own}` : location.hash.startsWith('#view')) location.reload() })
if (!VIEWING) window.name = 'pdfcat-editor' // (for a viewer opened from it to find it again)

/** It's shown in place of the browser's own viewer, within the PDF's page (the extension does that): the browser lets such a one ask for no files and places */
export const FRAMED = window.top !== window
/** A file is on its way here: it was opened for one (with nothing in it, it's the user who opens one) */
export const EXPECTING = VIEWING && (FRAMED || !(empty || (history.state as { empty?: boolean } | null)?.empty))

// ---- a file handed to another window: that asks for it once it's there
export type Handed = { blob: Blob; name: string; handle?: FileHandle; /** it's as it is on disk */ saved: boolean; lock?: LockInfo; signatures?: Signature[]
  /** which of the person's files on their server it is, as another app says (bibcat, a reference's PDF): drive.ts's `linked` */ node?: string
  /** the same, from a window of pdfcat's own: the file as it was when opened or last saved there */ of?: import('./drive').Node }
type Message = { type: 'want'; id: string } | { type: 'coming'; id: string } | { type: 'given'; id: string; file: Handed } | { type: 'failed'; id: string }
const hands = new BroadcastChannel('pdfcat-hands'), held = new Map<string, Promise<Handed>>()
// (one within another site's page is apart from the others, and only the window it opened can reach it: that asks it directly, too)
const listenFor = (listen: (data: Message, say: (m: Message) => void) => void) => {
  const channel = (e: MessageEvent<Message>) => listen(e.data, (m) => hands.postMessage(m)), direct = (e: MessageEvent<Message>) => { if (e.origin === location.origin && e.source && ['want', 'coming', 'given', 'failed'].includes(e.data?.type)) listen(e.data, (m) => (e.source as Window).postMessage(m, location.origin)) }
  // (another site's page that opened this one (bibcat, with a reference's PDF): only its answers, to what this one asked it, about its file)
  const opener = (e: MessageEvent<Message>) => { if (e.origin !== location.origin && e.source && e.source === window.opener && ['coming', 'given', 'failed'].includes(e.data?.type)) listen(e.data.type === 'given' ? { ...e.data, file: { ...e.data.file, of: undefined } } : e.data, () => {}) } // (`of` is only pdfcat's own to say)
  hands.addEventListener('message', channel)
  window.addEventListener('message', direct)
  window.addEventListener('message', opener)
  return () => { hands.removeEventListener('message', channel); window.removeEventListener('message', direct); window.removeEventListener('message', opener) }
}
listenFor((data, say) => {
  const file = data.type === 'want' && held.get(data.id)
  if (!file) return
  say({ type: 'coming', id: data.id })
  file.then((file) => say({ type: 'given', id: data.id, file }), () => say({ type: 'failed', id: data.id }))
  setTimeout(() => held.delete(data.id), 60_000)
})
// On a phone or a tablet, tabs are a bother: the viewer or the editor comes in this one's place instead (Back is the way back), and the
// file waits for it in the browser meanwhile, as this page that holds it is gone
const HAND = 'pdfcat-hand'
const handsDb = () => new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open(HAND, 1)
  request.onupgradeneeded = () => request.result.createObjectStore('files')
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
})
async function leaveHere(id: string, file: Handed) {
  const db = await handsDb()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('files', 'readwrite')
    tx.objectStore('files').put(file, id)
    tx.oncomplete = () => resolve()
    tx.onerror = tx.onabort = () => reject(tx.error)
  })
  db.close()
}
async function takeLeft(id: string): Promise<Handed | null> {
  try {
    const db = await handsDb()
    const file = await new Promise<Handed | null>((resolve, reject) => {
      const tx = db.transaction('files', 'readwrite'), store = tx.objectStore('files'), got = store.get(id)
      got.onsuccess = () => { store.delete(id); resolve((got.result as Handed | undefined) ?? null) }
      tx.onerror = tx.onabort = () => reject(tx.error)
    })
    db.close()
    return file
  } catch {
    return null
  }
}
export const IN_PLACE = NO_EXTENSIONS && !FRAMED

/** Opens a window with a file in it (right after a click: the browser lets no others be opened). False: it didn't let it. (`IN_PLACE`: this one becomes it) */
export function openWindow(mode: 'view' | 'edit', make: () => Promise<Handed>): boolean {
  const id = crypto.randomUUID(), url = `${location.pathname}#${mode}/${id}`
  if (IN_PLACE) {
    void make().then((file) => leaveHere(id, file)).then(() => location.assign(url), console.error)
    return true
  }
  // (from the installed app, the browser opens it in a window of the app; from a tab, in a tab: see README)
  const opened = window.open(url, mode === 'edit' ? 'pdfcat-editor' : '_blank')
  if (!opened) return false
  const file = make()
  file.catch(console.error)
  held.set(id, file)
  opened.focus()
  return true
}
/** The file this window was opened with; null: there's none, or no more */
async function take(id: string): Promise<Handed | null> {
  const left = await takeLeft(id)
  if (left) return left
  return new Promise((resolve) => {
    let timer = 0
    const done = (file: Handed | null) => { clearTimeout(timer); stop(); resolve(file) }
    const stop = listenFor((data) => {
      if (data.type === 'want' || data.id !== id) return
      clearTimeout(timer)
      if (data.type === 'given') done(data.file)
      if (data.type === 'failed') done(null)
    })
    timer = window.setTimeout(() => done(null), 1500)
    hands.postMessage({ type: 'want', id } satisfies Message)
    ;(window.opener as Window | null)?.postMessage({ type: 'want', id } satisfies Message, location.origin)
    // (opened by another site's page: asked there too; what's asked is only this id, which that page made up)
    try { if (window.opener && (window.opener as Window).origin !== location.origin) (window.opener as Window).postMessage({ type: 'want', id } satisfies Message, '*') } catch { (window.opener as Window | null)?.postMessage({ type: 'want', id } satisfies Message, '*') }
  })
}
/** Tells of each file handed to this window: the one it was opened with (`none`: there's none), and in the editor those that come later */
export function onHanded(tell: (file: Handed) => void, none: () => void) {
  const look = async () => {
    const [, mode, id] = /^#(view|edit)\/([\w-]+)$/.exec(location.hash) ?? []
    if (!id || (mode === 'view') !== VIEWING) return
    if (!VIEWING) history.replaceState(null, '', `${location.pathname}#edit`)
    const file = await take(id)
    if (file) tell(file)
    else none()
  }
  void look()
  if (VIEWING) return () => {}
  window.addEventListener('hashchange', look)
  return () => window.removeEventListener('hashchange', look)
}

// ---- viewers that are gone: what was kept for them goes a day later (they may be opened again until then), with changes not saved a week
const KEY = 'pdfcat:viewers', DAY = 86_400_000
const all = (): Record<string, [number, 0 | 1]> => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') } catch { return {} } }
export function noteViewer(unsaved: boolean) {
  if (VIEWING) try { localStorage.setItem(KEY, JSON.stringify({ ...all(), [own]: [Date.now(), unsaved ? 1 : 0] })) } catch { /* not allowed */ }
}
export async function clearViewers() {
  const open = new Set((await navigator.locks.query()).held?.map((l) => l.name)), kept = all()
  for (const { name } of (await indexedDB.databases?.()) ?? []) {
    if (!name?.startsWith(VIEWERS) || name === SPACE || open.has(`${name}-open`)) continue
    const id = name.slice(VIEWERS.length), [time, unsaved] = kept[id] ?? [0, 0]
    if (Date.now() - time < (unsaved ? 7 : 1) * DAY) continue
    indexedDB.deleteDatabase(name)
    delete kept[id]
  }
  const now = all()
  try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(Object.entries(now).filter(([id]) => id in kept)))) } catch { /* not allowed */ }
}

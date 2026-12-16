// (Only with a server from before 2.1, or without the storage: with it, the files are My files', and drive.ts's.)
// The bookshelf: PDFs the user chose to keep on their CSW Studio server, to open in any of their browsers. The list is the account's
// (account.ts: each file's id, size, pages, whether it's locked, when it changed); the files themselves are the plugin's
// (/api/pdfcat/files/<id>), sent and fetched through the hub with their progress, and what's said of each (its name and a small picture
// of its first page) beside it (/api/pdfcat/files/<id>/about), written over as it changes: never in the synced list's history.
//
// A file may be locked with the vault (vault.ts), as the signatures may: then its bytes, its name and its picture are locked in this
// browser before they go, and the server can read none of them. Deleting one needs no key. Each file's id is the browser's (16 random
// bytes): what it's locked with is bound to it ("file <id>", "name <id>", "thumb <id>").
import { useSyncExternalStore } from 'react'
import { hub } from '@corecat/client'
import { accountDoc, change, onAccount, type ShelfItem } from './account'
import { isSealedFile, openFile, openText, sealFile, sealText, VaultError, type Sealed, type VaultKey } from '@corecat/client/vault'
import { blurredOf } from './blur'

export type { ShelfItem }
export const idOf = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')
const path = (id: string) => `/api/pdfcat/files/${id}`

/** A file on its way: up (sent) or down (fetched), how far */
export type Moving = { way: 'up' | 'down'; loaded: number; total: number }
const moving = new Map<string, Moving>()
let version = 0
const listeners = new Set<() => void>()
const tell = () => { version++; listeners.forEach((l) => l()) }
export const progress = (id: string, way: Moving['way']) => (loaded: number, total: number) => { moving.set(id, { way, loaded, total }); tell() }
export const done = (id: string) => { moving.delete(id); tell() }
/** How far one is (none: not moving now) */
export const movingOf = (id: string) => moving.get(id)

/** What's said of a file, on the server: its name (in the clear, locked or not: the user's choice, 69_shelf_feedback.md), and its
 *  picture as it is, or (a locked file's) locked (about `thumb <id>`) with a mosaic of it in the clear to show (`mosaic`). (`sealedName`:
 *  from before names were left in the clear) */
type About = { name?: string; thumb?: string; mosaic?: string; sealedName?: Sealed; sealedThumb?: Sealed }

const abouts = new Map<string, About>()
/** The keys of locked files open in pdfcat now, each until its document is closed: it's saved locked again with it, without the
 *  password asked again (69_shelf_feedback.md); nothing else keeps a key */
export const docKeys = new Map<string, VaultKey>()
let fetching: Promise<void> | null = null, stale = true
/** Whether the bookshelf is what the server has (drive.ts knows): only then is what's said of its files asked for. With My files it's never
 *  shown, and all their pictures would come at every opening */
let used = false
export function askAbouts(on: boolean) {
  if (on === used) return
  used = on
  if (on) refresh(); else abouts.clear()
}
/** What's said of each file, fetched again (as the list changes: another browser may have renamed one) */
async function fetchAbouts() {
  if (!accountDoc()) return
  try {
    const r = await hub.api('GET', '/api/pdfcat/files')
    if (r.status >= 300 || !used) return
    abouts.clear()
    for (const f of (r.body as { files: { id: string; about: About | null }[] }).files) if (f.about) abouts.set(f.id, f.about)
    tell()
  } catch { /* the server not reached: as it was */ }
}
const refresh = () => { if (fetching) { stale = true; return } stale = false; fetching = fetchAbouts().finally(() => { fetching = null; if (stale) refresh() }) }
let seen = ''
onAccount(() => { const now = JSON.stringify(accountDoc()?.shelf ?? null); if (now !== seen) { seen = now; if (used) refresh() } tell() })

/** Those on their way up for the first time: shown at once, see-through, with their progress, until the account's list has them */
const coming = new Map<string, { name: string; thumb?: string; bytes: number; locked: boolean }>()

/** One on the shelf as it's shown: its name and picture (null: locked, the vault not open here); `coming`: still on its way up */
export type Shown = ShelfItem & { shownName: string | null; shownThumb: string | null; coming?: boolean }
export function shelf(): Shown[] {
  const listed = shelfListed(), there = new Set(listed.map((i) => i.id))
  return [...[...coming].filter(([id]) => !there.has(id)).map(([id, c]): Shown => ({ id, bytes: c.bytes, locked: c.locked, changed: Date.now(), shownName: c.name, shownThumb: c.thumb ?? null, coming: true })), ...listed]
}
function shelfListed(): Shown[] {
  const doc = accountDoc(), order = doc?.shelfOrder ?? [], at = (id: string) => order.indexOf(id)
  return (doc?.shelf ?? []).map((i) => { const a = abouts.get(i.id); return { ...i, shownName: a?.name ?? null, shownThumb: i.locked ? a?.mosaic ?? null : a?.thumb ?? null } })
    // (in the order put by hand; those never put, newest first, before them)
    .sort((a, b) => (at(a.id) < 0 && at(b.id) < 0 ? b.changed - a.changed : at(a.id) < 0 ? -1 : at(b.id) < 0 ? 1 : at(a.id) - at(b.id)))
}
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
/** For a component: drawn again as the shelf, the vault or a file's progress change */
export function useShelf() { useSyncExternalStore(subscribe, () => version); return shelf() }
export const itemOf = (id: string) => accountDoc()?.shelf.find((i) => i.id === id)

/** A PDF put on the shelf (`thumb`: a small picture of its first page, a data address); its id */
export async function put(blob: Blob, { name, pages, thumb, key, id = idOf() }: { name: string; pages: number; thumb?: string; /** given: locked with it */ key?: VaultKey; /** (given: the document it's of marked with it before it's up, to show it syncing) */ id?: string }): Promise<string> {
  const locked = !!key
  coming.set(id, { name, thumb, bytes: blob.size, locked }); tell()
  try {
    await send(id, blob, key)
    await say(id, { name, thumb, key })
    change({ o: 'shelf+', item: { id, locked, bytes: blob.size, pages, changed: Date.now() } })
  } finally { coming.delete(id); tell() }
  return id
}

/** What's said of one, beside it on the server, in place of what was: its name and picture as they are, or locked */
async function say(id: string, { name, thumb, key }: { name: string; thumb?: string; key?: VaultKey }) {
  // (a locked one's picture, blurred, in the clear: its look, not what's on it)
  const mosaic = key && thumb ? await blurredOf(thumb, { width: 120, radius: 2.5 }) : undefined
  const about: About = key ? { name, ...(mosaic && { mosaic }), ...(thumb && { sealedThumb: await sealText(key, thumb, `thumb ${id}`) }) } : { name, ...(thumb && { thumb }) }
  const r = await hub.api('PUT', `${path(id)}/about`, about)
  if (r.status >= 300) throw new Error(`the server said ${r.status}`)
  abouts.set(id, about)
  tell()
}

/** Its bytes to the server, locked first with the key, if one's given */
async function send(id: string, blob: Blob, key?: VaultKey) {
  const body = key ? await sealFile(key, new Uint8Array(await blob.arrayBuffer()), `file ${id}`) : blob
  try {
    const r = await hub.upload(path(id), body, { type: 'application/octet-stream', onProgress: progress(id, 'up') })
    if (r.status >= 300) throw new Error(`the server said ${r.status}`)
  } finally { done(id) }
}

/** A file on the shelf, fetched (and opened with the key, if it's locked) */
export async function fetchPdf(id: string, key?: VaultKey): Promise<Blob> {
  const item = itemOf(id)
  if (!item) throw new Error('not on the shelf')
  try {
    const r = await hub.download(path(id), { onProgress: progress(id, 'down') })
    if (r.status >= 300 || !(r.body instanceof Blob)) throw new Error(`the server said ${r.status}`)
    const bytes = new Uint8Array(await r.body.arrayBuffer())
    if (!item.locked) return new Blob([bytes], { type: 'application/pdf' })
    if (!isSealedFile(bytes) || !key) throw new VaultError('not a locked file, or no key')
    return new Blob([(await openFile(key, bytes, `file ${id}`)) as Uint8Array<ArrayBuffer>], { type: 'application/pdf' })
  } finally { done(id) }
}

/** Saved again from pdfcat: the file in its place (locked as it was), and how big it is now */
export async function saveBack(id: string, blob: Blob, pages: number) {
  const item = itemOf(id)
  if (!item) throw new Error('not on the shelf')
  const key = item.locked ? docKeys.get(id) : undefined
  if (item.locked && !key) throw new VaultError('no key: open it again')
  await send(id, blob, key)
  change({ o: 'shelf~', id, patch: { bytes: blob.size, pages, changed: Date.now() } })
}

/** Held while signed out (held.ts), saved now: its bytes as they were held (locked already, if the file is) */
export async function saveHeld(id: string, blob: Blob, pages: number) {
  const item = itemOf(id)
  if (!item) return false
  try {
    const r = await hub.upload(path(id), blob, { type: 'application/octet-stream', onProgress: progress(id, 'up') })
    if (r.status >= 300) throw new Error(`the server said ${r.status}`)
  } finally { done(id) }
  change({ o: 'shelf~', id, patch: { bytes: blob.size, pages, changed: Date.now() } })
  return true
}

/** Called another name (a locked one's, locked again) */
export async function rename(id: string, name: string) {
  if (!itemOf(id)) return
  // (only its name: the rest said of it as it was, a locked picture still locked: no key needed)
  const about: About = { ...abouts.get(id), name }
  delete about.sealedName
  const r = await hub.api('PUT', `${path(id)}/about`, about)
  if (r.status >= 300) throw new Error(`the server said ${r.status}`)
  abouts.set(id, about); tell()
  change({ o: 'shelf~', id, patch: { changed: Date.now() } }) // (other browsers told: they fetch what's said of it again)
}

/** Locked, or no longer: the file fetched, and sent again the other way (with the vault's key, either way) */
export async function setLocked(id: string, locked: boolean, key: VaultKey) {
  const item = itemOf(id)
  if (!item || item.locked === locked) return
  const blob = await fetchPdf(id, key), shown = shelf().find((i) => i.id === id)!, a = abouts.get(id)
  // (its picture as it is: a locked one's opened with the key, its mosaic being no picture of it)
  const thumb = !item.locked ? a?.thumb : a?.sealedThumb ? await openText(key, a.sealedThumb, `thumb ${id}`).catch(() => undefined) : undefined
  await send(id, blob, locked ? key : undefined)
  // (what's said of it, the other way, in place of what was: no copy of its picture in the clear left on the server)
  await say(id, { name: shown.shownName ?? '', thumb, key: locked ? key : undefined })
  change({ o: 'shelf~', id, patch: { locked, changed: Date.now() } })
}

/** Deleted from the server (no key needed: what's deleted needn't be read) */
export async function remove(id: string) {
  const r = await hub.api('DELETE', path(id))
  if (r.status >= 300 && r.status !== 404) throw new Error(`the server said ${r.status}`)
  abouts.delete(id); docKeys.delete(id)
  change({ o: 'shelf-', id })
}

/** Put in this order by hand (the ids as they're to be: the account's, the same in every browser) */
export const order = (ids: string[]) => change({ o: 'shelfOrder', ids })

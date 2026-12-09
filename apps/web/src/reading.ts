// What's the viewer's alone: how pages are shown, what's in sight, and where reading has come to, which is remembered by what's in a file, in this browser.
import { useSyncExternalStore } from 'react'
import type { Source } from './pdf/source'

/** one under another; two beside each other; the same with the first by itself, as a cover */
export type Spread = 'one' | 'two' | 'cover'
export type Paper = 'light' | 'sepia' | 'dark'

// ---- what's in sight: told by the page view as it's scrolled, without all of the app being drawn again
/** `pageId`: the page that's being read; `top`: the one at the top, and how far down that is (0 to 1) */
export type Sight = { pageId: string; top: { pageId: string; down: number } }
let sight: Sight | null = null
const looking = new Set<() => void>()
export const sightNow = () => sight
export function setSight(to: Sight | null) {
  if (sight?.pageId === to?.pageId && sight?.top.pageId === to?.top.pageId && sight?.top.down === to?.top.down) return
  sight = to
  looking.forEach((l) => l())
}
export const onSight = (l: () => void) => { looking.add(l); return () => void looking.delete(l) }
export const usePageInSight = () => useSyncExternalStore(onSight, () => sight?.pageId ?? null)
/** (how far down it only roughly: enough to tell the section) */
export const usePlaceInSight = () => useSyncExternalStore(onSight, () => (sight ? `${sight.top.pageId} ${Math.round(sight.top.down * 50) / 50}` : ''))

// ---- where reading has come to, file by file
export type Place = { /** which of the document's pages */ page: number; down: number }
const KEY = 'pdfcat:places', MOST = 200
type Kept = Record<string, [number, number, number]> // (by what's in the file: the page, how far down, when)
const all = (): Kept => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') } catch { return {} } }

const names = new WeakMap<Source, Promise<string>>()
/** What tells a file from others: its size, how it starts and how it ends */
export async function fileId(blob: Blob) {
  const part = 65_536, bytes = await new Blob([String(blob.size), blob.slice(0, part), blob.slice(Math.max(0, blob.size - part))]).arrayBuffer()
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)).slice(0, 12)].map((b) => b.toString(16).padStart(2, '0')).join('')
}
function nameOf(source: Source) {
  if (!names.has(source)) names.set(source, fileId(source.blob))
  return names.get(source)!
}
export async function recallPlace(source: Source): Promise<Place | null> {
  const [page, down] = all()[await nameOf(source)] ?? []
  return page === undefined ? null : { page, down: down ?? 0 }
}
/** (of a file that's open, or will be) */
export async function keepPlace(source: Source | Blob, { page, down }: Place) {
  const name = await (source instanceof Blob ? fileId(source) : nameOf(source)), kept = all()
  if (page || down > 0.02) kept[name] = [page, Math.round(down * 1000) / 1000, Date.now()]
  else delete kept[name]
  const last = Object.entries(kept).sort((a, b) => b[1][2] - a[1][2]).slice(0, MOST)
  try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(last))) } catch { /* not allowed, or full: it isn't kept */ }
}

// The signatures kept for reuse (Signing.tsx). Not connected: this browser's own, as 1.x kept them (localStorage, PNG data addresses).
// Connected: the account's (account.ts), each as the person chose when keeping it: as it is, or locked with the vault (vault.ts) before
// it goes, so the server never sees it. A locked one shows only a mosaic of itself; using it asks the vault's password each time
// (69_shelf_feedback.md, 8 and 9). This browser's own go to the account as they are at the first connect, as the person chooses then
// (account.ts, FirstConnect.tsx); they stay this browser's own here, shown again once it's no longer connected.
import { useMemo, useSyncExternalStore } from 'react'
import { accountDoc, change, onAccount } from './account'
import { blurredOf } from './blur'
import { openText, sealText, type VaultKey } from '@corecat/client/vault'

const KEY = 'pdfcat:signatures'
/** One to show: its picture (a locked one's: its mosaic), and whether it's locked */
export type Signature = { id: string; url: string; locked: boolean }
export type Kept = { list: Signature[] }

const browserOwn = (): string[] => { try { const all: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(all) ? all.filter((s): s is string => typeof s === 'string' && s.startsWith('data:image/png;')) : [] } catch { return [] } }
const keepOwn = (all: string[]) => { try { if (all.length) localStorage.setItem(KEY, JSON.stringify(all)); else localStorage.removeItem(KEY); return true } catch { return false } }
const idOf = () => [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('')

let changed = 0
const listeners = new Set<() => void>()
const tell = () => { changed++; listeners.forEach((l) => l()) }
onAccount(tell)

function now(): Kept {
  const doc = accountDoc()
  if (!doc) return { list: browserOwn().map((url, i) => ({ id: `own ${i}`, url, locked: false })) }
  return { list: doc.signatures.flatMap((s): Signature[] => (s.url ? [{ id: s.id, url: s.url, locked: false }] : s.sealed ? [{ id: s.id, url: s.mosaic ?? '', locked: true }] : [])) }
}

/** For a component: what's kept now, again as it changes */
export function useSignatures(): Kept {
  const version = useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l) } }, () => changed)
  return useMemo(now, [version])
}

/** Whether keeping one goes to the account (connected): it may be locked then */
export const onAccountNow = () => !!accountDoc()

/** One more kept: locked with the key if one's given, else as it is (false: it couldn't be: the browser's storage full) */
export async function add(url: string, key?: VaultKey): Promise<boolean> {
  const doc = accountDoc()
  if (!doc) return keepOwn([url, ...browserOwn()])
  const id = idOf()
  if (!key) change({ o: 'sign+', s: { id, url } })
  else change({ o: 'sign+', s: { id, sealed: await sealText(key, url, `signature ${id}`), mosaic: await blurredOf(url, { width: 260, radius: 6, type: 'image/png' }) } })
  tell()
  return true
}

/** A locked one's picture, opened with the key (VaultError: not the vault's key, or it was changed) */
export async function opened(id: string, key: VaultKey): Promise<string> {
  const s = accountDoc()?.signatures.find((x) => x.id === id)
  if (!s?.sealed) throw new Error('no such locked signature')
  return openText(key, s.sealed, `signature ${id}`)
}

export function remove(id: string) {
  if (!accountDoc()) { const own = browserOwn(); const at = Number(id.slice(4)); keepOwn(own.filter((_, i) => i !== at)); return tell() }
  change({ o: 'sign-', id }); tell()
}

export function removeAll() {
  const doc = accountDoc()
  if (!doc) { keepOwn([]); return tell() }
  for (const s of doc.signatures) change({ o: 'sign-', id: s.id })
  tell()
}

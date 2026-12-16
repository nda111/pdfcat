// The account's pdfcat data, on the user's CSW Studio server (its plugin's sync=True: /api/pdfcat/sync/...), kept the same in each of its
// browsers by corecat's engine (@corecat/client/sync): the pipelines, the signatures kept for reuse (locked with the vault: corecat's
// @corecat/client/vault, whose setup is the account's, on the server's core), and the bookshelf's list (shelf.ts). Connected, pdfcat reads and writes these; not connected, what this browser
// keeps of its own (localStorage, as 1.x had it), which the account's data never touches.
//
// The first connect: an account with nothing yet starts with this browser's pipelines and signatures (as they are); one that has some,
// the person is asked what to do with this browser's (FirstConnect.tsx: import, keep, merge, replace). Signed out (the hub let go), the
// account's data leaves this browser (corecat's rule: `clear`), what wasn't sent yet kept for that account; the vault is locked.
import { useSyncExternalStore } from 'react'
import { hub } from '@corecat/client'
import { createSync, LATER, type Kept, type SyncStatus } from '@corecat/client/sync'
import { askFirst, type FirstChoice } from '@corecat/ui/first-connect'
import { toast } from 'sonner'
import { accountKey } from './hub'
import { t } from './i18n'
import type { Pipeline } from './pipeline'
import type { Sealed } from '@corecat/client/vault'

/** A signature kept for reuse: locked with the vault (`sealed`, about `signature <id>`, with a mosaic of it to show), or as it is (`url`),
 *  as the person chose */
export type SealedSignature = { id: string; sealed?: Sealed; mosaic?: string; url?: string }
/** A file on the bookshelf, as the synced list has it. Its name and picture aren't here: they're beside the file on the server (shelf.ts,
 *  /api/pdfcat/files/<id>/about), written over, so that once it's locked no history of them in the clear is kept */
export type ShelfItem = { id: string; bytes: number; pages?: number; locked: boolean; changed: number }
export type AccountDoc = { v: 1; pipelines: Pipeline[]; signatures: SealedSignature[]; shelf: ShelfItem[]; /** the bookshelf's order, as put by hand (ids; those not in it: newest first, before them) */ shelfOrder?: string[] }
export type Change =
  | { o: 'pipelines'; all: Pipeline[] }
  | { o: 'pipelines+'; some: Pipeline[] }
  | { o: 'sign+'; s: SealedSignature }
  | { o: 'sign-'; id: string }
  | { o: 'signatures'; all: SealedSignature[] }
  | { o: 'shelf+'; item: ShelfItem }
  | { o: 'shelf~'; id: string; patch: { [K in keyof ShelfItem]?: ShelfItem[K] | null } }
  | { o: 'shelf-'; id: string }
  | { o: 'shelfOrder'; ids: string[] }

const DOC = 'pdfcat:account', KEPT = 'pdfcat:account-sync', PIPELINES = 'pdfcat:workflows'
const signedOut = new Set<() => void>(), beforeSignedOut = new Set<() => unknown>()
/** Asked (and waited for) as the account is signed out, before its data leaves this browser and the vault is locked */
export const onSigningOut = (fn: () => unknown) => { beforeSignedOut.add(fn); return () => { beforeSignedOut.delete(fn) } }
/** Told as the account's data leaves this browser (signed out): what's the account's elsewhere in the page goes too */
export const onSignedOut = (fn: () => void) => { signedOut.add(fn); return () => { signedOut.delete(fn) } }
const EMPTY: AccountDoc = { v: 1, pipelines: [], signatures: [], shelf: [] }
const read = <T>(key: string): T | undefined => { try { const s = localStorage.getItem(key); return s ? JSON.parse(s) as T : undefined } catch { return undefined } }
const write0 = (key: string, value: string) => { try { if (localStorage.getItem(key) !== value) localStorage.setItem(key, value) } catch { /* not allowed */ } }
const write = (key: string, value: unknown) => { try { if (value === undefined) localStorage.removeItem(key); else localStorage.setItem(key, JSON.stringify(value)) } catch { /* full, or not allowed */ } }

/** The pipelines this browser keeps of its own (not connected; and what the account starts with) */
const browserPipelines = (): Pipeline[] => read<Pipeline[]>(PIPELINES) ?? []
/** The signatures this browser keeps of its own, as they are (each named by what it is, so the same one is known again) */
const browserSignatures = (): SealedSignature[] => (read<unknown[]>('pdfcat:signatures') ?? []).filter((u): u is string => typeof u === 'string' && u.startsWith('data:image/png;')).map((url) => ({ id: `b${hashOf(url)}`, url }))
const hashOf = (text: string) => { let h = 2166136261; for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619); return (h >>> 0).toString(16) }
/** This browser's own, as the account's data would have it */
const browsers = (): AccountDoc => ({ ...EMPTY, pipelines: browserPipelines(), signatures: browserSignatures() })

// ---- the first connect: this browser's own meeting an account that has data already (corecat's askFirst, in FirstConnect.tsx's host)
export type { FirstChoice }
/** What each choice does, as changes over the account's */
const SAID = { import: 'firstDoneImport', merge: 'firstDoneMerge', replace: 'firstDoneReplace', keep: 'firstDoneKeep' } as const
export function firstChanges(how: FirstChoice | null, mine: AccountDoc, theirs: AccountDoc): Change[] {
  if (how === 'import') return [{ o: 'pipelines+', some: mine.pipelines }, ...mine.signatures.filter((s) => !theirs.signatures.some((t) => t.id === s.id)).map((s): Change => ({ o: 'sign+', s }))]
  if (how === 'merge') {
    // (a pipeline of the same name, or the same one, is one; a signature already there isn't added again)
    const named = new Set(theirs.pipelines.map((p) => p.name))
    return [{ o: 'pipelines+', some: mine.pipelines.filter((p) => !named.has(p.name)) }, ...mine.signatures.filter((s) => !theirs.signatures.some((t) => t.id === s.id || (t.url && t.url === s.url))).map((s): Change => ({ o: 'sign+', s }))]
  }
  if (how === 'replace') return [{ o: 'pipelines', all: mine.pipelines }, { o: 'signatures', all: mine.signatures }]
  return [] // (kept as it is: this browser's own stays here, its own, as it was before it was connected)
}

let doc: AccountDoc | null = read<AccountDoc>(DOC) ?? null
let status: SyncStatus = 'off'
const listeners = new Set<() => void>()
const tell = () => listeners.forEach((l) => l())
function put(next: AccountDoc | null) { doc = next; write(DOC, next ?? undefined); tell() }

export function step(d: AccountDoc, c: Change): AccountDoc {
  switch (c.o) {
    case 'pipelines': return { ...d, pipelines: c.all }
    case 'pipelines+': return { ...d, pipelines: [...d.pipelines, ...c.some.filter((p) => !d.pipelines.some((q) => q.id === p.id))] }
    case 'sign+': return { ...d, signatures: [...d.signatures.filter((s) => s.id !== c.s.id), c.s] }
    case 'sign-': return { ...d, signatures: d.signatures.filter((s) => s.id !== c.id) }
    case 'signatures': return { ...d, signatures: c.all }
    case 'shelf+': return { ...d, shelf: [...d.shelf.filter((i) => i.id !== c.item.id), c.item] }
    // (a field set to null is taken away: a name in the clear, once the file's locked, is gone everywhere)
    case 'shelf~': return { ...d, shelf: d.shelf.map((i) => (i.id === c.id ? Object.fromEntries(Object.entries({ ...i, ...c.patch, id: i.id }).filter(([, v]) => v !== null && v !== undefined)) as ShelfItem : i)) }
    case 'shelf-': return { ...d, shelf: d.shelf.filter((i) => i.id !== c.id), shelfOrder: d.shelfOrder?.filter((x) => x !== c.id) }
    case 'shelfOrder': return { ...d, shelfOrder: c.ids }
  }
}

const engine = createSync<AccountDoc, Change>({
  app: 'pdfcat',
  local: {
    // (before the account's data is here: this browser's pipelines, which an account with none starts with)
    // (an account with nothing yet starts with it, without its data being put here: it's this browser's own made the account's)
    copy: () => { if (!doc) put(browsers()); return doc! },
    replace: (copy) => put(copy ? { ...EMPTY, ...copy } : { ...EMPTY }),
    apply: (changes) => put(changes.reduce(step, doc ?? { ...EMPTY })),
    empty: () => !doc && !browserPipelines().length && !browserSignatures().length,
    // (signed out: the account's data out of this browser; its key forgotten)
    clear: async () => {
      // (what's the account's elsewhere in the page and not sent yet, held for it first, while the vault's still open: held.ts)
      for (const f of [...beforeSignedOut]) await Promise.resolve(f()).catch((e) => console.error(e))
      put(null); signedOut.forEach((f) => f())
    },
  },
  keep: { load: async () => read<Kept<Change>>(KEPT), save: async (k) => write(KEPT, k) },
  // (an account that has data meeting this browser's: the person asked what to do with this browser's (FirstConnect.tsx))
  onFirst: async (mine) => {
    // (asked once the account's data is here: it's what's shown now)
    const theirs = doc ?? { ...EMPTY }
    const how = await askFirst<AccountDoc>({ mine, theirs, server: (() => { try { return new URL(hub.state.server ?? '').host } catch { return '' } })() })
    // (put off: asked again from the account's dialog, "Choose now", or on the next page; meanwhile nothing of this browser's goes)
    if (!how) return LATER
    toast.success(t(SAID[how]))
    return firstChanges(how, mine, theirs)
  },
})
// Whose the account's data here is: noted as it's in step with that account. (accountKey() is whoever's signed in now: switched, the page is
// loaded again as the next account before the one before's data is cleared: what's put aside for it then must go by this.)
const WHOSE = 'pdfcat:whose'
export const dataKey = () => { try { return localStorage.getItem(WHOSE) || accountKey() } catch { return accountKey() } }
engine.on((s) => { if (s === 'synced' && accountKey()) write0(WHOSE, accountKey()); status = s; if (s === 'off' && doc) { /* (still the account's until the hub says signed out: corecat clears it then) */ } tell() })

let started = false
/** Once the hub's there (hub.ts startHub): the engine follows the connection from then on */
export function startAccount() {
  if (started) return
  started = true
  void engine.start().catch((e) => console.warn('the account’s data could not be synced:', e))
}

/** The account's data, when connected and come (null: not connected, or not here yet: the browser's own is used) */
export const accountDoc = () => (status === 'off' ? null : doc)
export const onAccount = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } }
export const useAccount = () => useSyncExternalStore(onAccount, accountDoc)
export const syncStatus = () => status
export const useSyncStatus = () => useSyncExternalStore(onAccount, syncStatus)
/** The first-connect question, put off, asked again */
export const askAgain = () => engine.askAgain()

/** A change to the account's data: made here at once, and sent */
export function change(c: Change) {
  if (!doc) return
  put(step(doc, c))
  engine.change(c)
}

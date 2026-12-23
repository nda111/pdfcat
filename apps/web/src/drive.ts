// The person's files on their CSW Studio server (My files: dbcat's, one drive for every app), as pdfcat uses them (the user's 85): opened
// from it, saved back as a new version of the same file (whoever else has it, a paper of bibcat's, has that too), or put in it, in a
// folder picked. pdfcat keeps nothing of them but which is open: a file's name and folder are always its own, as dbcat has them now.
// What's deleted, renamed or locked is so in dbcat; nothing here ever puts a file in the trash.
//
// A document of it has the file's node in `shelf` (documents.ts), as one of the older bookshelf has its id there: `nodeAt` tells which. A
// server without it (pdfcat's plugin before 2.1, or no storage): the bookshelf as it was (shelf.ts).
//
// Locked files: locked in this browser, block by block, with the vault, the same in every app. One open here keeps its key till it's
// closed (docKeys), to be saved locked again.
import { useSyncExternalStore } from 'react'
import { createFiles, DRIVE, FilesError, openBlocks, openName, sealName, type Node } from '@corecat/client/files'
import { askVault } from '@corecat/ui/components/vault-dialog'
import { isSealedFile, openFile, VaultError, type VaultKey } from '@corecat/client/vault'
import { accountDoc, onAccount } from './account'
import { accountKey, state as connection } from './hub'
import { keepBeside, readBeside } from './session'
import { askAbouts, docKeys, done, progress } from './shelf'

export type { Node }
const its = createFiles('pdfcat'), renamed = new Set<(id: string, name: string) => void>()
/** One open here was given another name, in corecat's window */
export const onRenamed = (fn: (id: string, name: string) => void) => { renamed.add(fn); return () => { renamed.delete(fn) } }
export const files: typeof its = { ...its, byHand: { ...its.byHand, rename: async (id, name, sealed) => {
  const n = await its.byHand.rename(id, name, sealed), was = known.get(id), called = n.name_locked ? names.get(n.name) : n.name
  folders.clear() // (a folder's, maybe)
  if (was) { remember({ ...was, name: n.name, name_locked: n.name_locked }); if (called) renamed.forEach((fn) => fn(id, called)) }
  return n
} } }
/** A locked one's new name, locked with the vault (its key here already, as it's open, or the vault opened for it) */
export async function sealedAs(n: Node, name: string) {
  const key = docKeys.get(n.id) ?? (await askVault())
  if (!key) throw new VaultError('no key')
  const sealed = await sealName(key, name)
  names.set(sealed, name)
  return sealed
}

// ---- whether the server has it (null: not known yet)
let there: boolean | null = null, asking: Promise<boolean | null> | null = null, whose: string | null = null, last: string | null = null
// (the files open here, each as it was when it was opened, or last saved: `object` is the version it's of; and the locked names opened
// here, for as long as the page is)
const known = new Map<string, Node>(), names = new Map<string, string>()
const listeners = new Set<() => void>()
const tell = () => listeners.forEach((l) => l())
/** Asked once for each account connected; not reached, again the next time it's wanted */
export function hasDrive(): Promise<boolean | null> {
  if (there !== null) return Promise.resolve(there)
  if (!accountDoc()) return Promise.resolve(null)
  return (asking ??= files.spaces().then((all) => all.some((s) => s.space === 'files'), (e) => (e instanceof FilesError && e.status >= 400 && e.status < 500 ? false : null))
    .then((now) => { asking = null; there = now; askAbouts(now === false); tell(); return now }))
}
onAccount(() => {
  const now = accountDoc() ? accountKey() : null
  if (now === whose) return
  whose = now; there = null; asking = null; askAbouts(false)
  if (now && now !== last) { last = now; known.clear(); names.clear(); folders.clear() } // (another account's: nothing of the one before)
  tell()
  if (now) { void hasDrive(); void remembered() }
})
export const driveNow = () => there === true
/** The server has said it hasn't it: the bookshelf is what there is, and what's spoken of */
export const shelfOnly = () => there === false
export const useDrive = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l) } }, () => there)

// ---- the files open here
// Kept with what's open (session.ts: there again after a reload, and the same in the editor's other tabs), under the account they're of
type Kept = { whose: string; nodes: Node[] }
let reading: Promise<void> = Promise.resolve()
/** Those kept, taken up: to be waited for before anything's saved */
export const remembered = () => (reading = reading.then(async () => {
  const kept = await readBeside<Kept>('drive')
  if (kept && kept.whose === last) for (const n of kept.nodes) known.set(n.id, n)
}).catch((e) => console.error(e)))
/** Whether the account's data is here, to say where a document of it is saved to: waited for a while (the page only just loaded, and the
 *  server or the hub slow to answer), but not where it's known not to come (not reached, or nobody signed in) */
export async function accountCame(wait = 10_000) {
  for (const until = Date.now() + wait; !accountDoc(); await new Promise((r) => setTimeout(r, 100))) {
    const { loaded, hub } = connection()
    if (Date.now() > until || (loaded && (!hub.hub || !hub.server || hub.problem))) return false
  }
  await remembered()
  return true
}
/** Which of these are files of dbcat's, the account's data not here (the others are the older bookshelf's) */
export const keptNodes = async (ids: string[]) => { const kept = await readBeside<Kept>('drive').catch(() => undefined); return ids.filter((id) => known.has(id) || kept?.nodes.some((n) => n.id === id)) }
const remember = (n: Node) => {
  known.set(n.id, n)
  if (last) void keepBeside('drive', { whose: last, nodes: [...known.values()].slice(-200) } satisfies Kept).catch((e) => console.error(e))
}
export const nodeAt = (id: string | undefined) => (id ? known.get(id) : undefined)
export const nameOf = (n: Node) => names.get(n.name)
const plainName = async (n: Node, key?: VaultKey) => {
  if (!n.name_locked) return n.name
  if (!names.has(n.name) && key) names.set(n.name, await openName(key, n.name, n.about))
  return names.get(n.name) ?? 'document.pdf'
}

/** What the folder it's in is called, for the Save button to say (null: My files' top, or not to be had) */
const folders = new Map<string, Promise<string | null>>()
export function folderOf(n: Node | undefined): Promise<string | null> {
  if (!n?.parent) return Promise.resolve(null)
  if (!folders.has(n.parent)) folders.set(n.parent, files.get(n.parent).then((f) => (f.parent ? f.name_locked ? nameOf(f) ?? null : f.name : null), () => null))
  return folders.get(n.parent)!
}

/** One picked, to be opened: pdfcat may read it and save to it from now on. Its name (a locked one's, opened with the key) */
export async function taken(n: Node, key?: VaultKey): Promise<{ node: Node; name: string }> {
  const node = await files.pick(n.id, 'write')
  return { node, name: await plainName(node, key) }
}

/** A file another app handed over here, said to be this one of the person's (bibcat, a reference's PDF): pdfcat may save to it from now on,
 *  as a new version. Waits for the account (a window opened just now hasn't it yet). null: it can't be (someone else's, gone, not signed
 *  in, or a server without the storage), and it's a file on its own. If what was handed isn't what's there now (kept by that app from
 *  before), saving it asks first, as with any changed elsewhere. */
export async function linked(id: string, blob: Blob): Promise<Node | null> {
  for (const until = Date.now() + 30_000; !(await hasDrive()); ) {
    if (there === false || Date.now() > until) return null
    await new Promise((r) => setTimeout(r, 300))
  }
  try {
    const node = await files.pick(id, 'write')
    const sum = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())), (x) => x.toString(16).padStart(2, '0')).join('')
    const now = node.sha256 === sum ? node : { ...node, object: 'another' }
    remember(now)
    return now
  } catch (e) { if (!(e instanceof FilesError)) console.error(e); return null }
}

/** Its content now, opened if it's locked (by any of the apps, or whole by pdfcat 2.0) */
export async function fetched(node: Node, key?: VaultKey): Promise<Blob> {
  try {
    const got = await files.read(node.id, { version: node.object, onProgress: progress(node.id, 'down') })
    remember(node)
    if (!node.locked) return new Blob([got], { type: 'application/pdf' })
    if (!key) throw new VaultError('no key')
    const whole = isSealedFile(new Uint8Array(await got.slice(0, 64).arrayBuffer()))
    // (what it was locked as is kept with it; else one of those there have been)
    for (const about of new Set([node.about, DRIVE, 'dbcat'])) {
      if (about === undefined) continue
      try {
        const plain = whole ? (await openFile(key, new Uint8Array(await got.arrayBuffer()), about)) as Uint8Array<ArrayBuffer> : await openBlocks(key, about, got.stream())
        return new Blob([plain], { type: 'application/pdf' })
      } catch { /* (locked as another) */ }
    }
    throw new VaultError('not opened with this key')
  } finally { done(node.id) }
}

/** Why it couldn't be saved in its place: another version was saved meanwhile (here, or from another app), or it's not there any more
 *  (in the trash, or deleted) */
export class NotInPlace extends Error { constructor(public why: 'changed' | 'gone') { super(why) } }

/** Saved: a new version of the file it's of, locked as it was. `over`: though another was saved meanwhile (that one stays among its
 *  earlier versions) */
/** Being saved from here now (a new version that's this page's own, not one from elsewhere) */
const saving = new Set<string>()
export const beingSaved = (id: string) => saving.has(id)
export async function saveNode(id: string, blob: Blob, over = false) {
  const n = known.get(id), key = docKeys.get(id)
  if (!n) throw new Error('not a file of the drive open here')
  if (n.locked && !key) throw new VaultError('no key: open it again')
  saving.add(id)
  try {
    // (a locked one's name is locked again with it, as it is now: renamed meanwhile, here or in dbcat, it isn't called as before again)
    const name = n.locked ? await plainName(await files.get(id).catch(() => n), key) : undefined
    const now = await files.upload(blob, {
      replace: id, base: over ? undefined : n.object, type: 'application/pdf', onProgress: (stage, d, all) => { if (stage === 'send') progress(id, 'up')(d, all) },
      // (its name is the file's own, as it is there; locked again with its content)
      ...(n.locked ? { lock: { key: key! }, name } : {}),
    })
    if (name && now.name_locked) names.set(now.name, name)
    remember(now)
  } catch (e) {
    if (e instanceof FilesError && e.status === 409) throw new NotInPlace('changed')
    if (e instanceof FilesError && (e.status === 404 || e.status === 403 || e.status === 410)) throw new NotInPlace('gone')
    throw e
  } finally { done(id); saving.delete(id) }
}

/** Put in it, where it was said (pickFolder's `upload`): a new file there, or a new version of the one of that name. `key`: locked */
export async function putIn(to: { parent?: string; name?: string; replace?: string; base?: string }, blob: Blob, name: string, { key, under }: { key?: VaultKey; /** its progress is shown as this one's (a document's id) */ under?: string } = {}): Promise<Node> {
  try {
    const n = await files.upload(blob, {
      ...to, name: to.name ?? name, type: 'application/pdf', ...(key && { lock: { key } }),
      onProgress: (stage, d, all) => { if (stage === 'send' && under) progress(under, 'up')(d, all) },
    })
    if (key && n.name_locked) names.set(n.name, to.name ?? name)
    return n
  } finally { if (under) done(under) }
}
/** A document of pdfcat's is this file from now on (put in just now), and its key kept if it's locked */
export function nowOf(n: Node, key?: VaultKey) { remember(n); if (key) docKeys.set(n.id, key) }

/** Held while signed out (held.ts), saved now: a new version of its file; or, if that changed meanwhile or is gone, a file of its own
 *  beside it (AppData/pdfcat if not), so nothing is lost. `blob`: locked already, if the file is */
export async function saveHeldNode(id: string, blob: Blob, name: string, held: { base?: string; locked: boolean; sealedName?: string }): Promise<'saved' | 'beside'> {
  // (locked whole as it was held: sent as it is, its name locked as it was)
  const as = held.locked ? { seal: async (b: Uint8Array) => b, ...(held.sealedName && { sealedName: held.sealedName }) } : {}
  const n = await files.get(id).catch((e) => { if (e instanceof FilesError && e.status >= 400 && e.status < 500) return null; throw e })
  if (n && !n.in_trash) {
    try { await files.upload(blob, { ...as, replace: id, base: held.base, type: 'application/pdf' }); return 'saved' }
    catch (e) { if (!(e instanceof FilesError && e.status >= 400 && e.status < 500 && e.status !== 429)) throw e }
  }
  const beside = { ...as, name: held.sealedName ? undefined : name, type: 'application/pdf' }
  try { await files.upload(blob, { ...beside, parent: n && !n.in_trash ? n.parent ?? undefined : undefined }) }
  catch (e) { if (!(e instanceof FilesError && (e.status === 403 || e.status === 404))) throw e; await files.upload(blob, beside) } // (that folder isn't pdfcat's to put in)
  return 'beside'
}
/** For held.ts: what saving each later takes, of those open here that are this account's (`whose`: dataKey(), maybe not who's signed in now) */
export async function heldAs(whose: string) {
  const kept = await readBeside<Kept>('drive').catch(() => undefined), all = new Map(whose === last ? known : [])
  if (kept?.whose === whose) for (const n of kept.nodes) if (!all.has(n.id)) all.set(n.id, n)
  return (id: string) => { const n = all.get(id); return n ? { base: n.object, locked: !!n.locked, sealedName: n.name_locked ? n.name : undefined } : null }
}

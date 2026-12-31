// askcat's changes to a file open here (the user, 2026-12-31): made in the document open in the workspace, as the person's own edit
// would be (with what they changed and haven't saved), one step back with Undo, unsaved, saved only when the person saves it. Only a
// file that isn't open where the person can see it is saved as a new version in dbcat (page-tools.ts, plugin.py). askcat's own Undo
// of such a step comes back here ('open' changes, undoOpen): undone only while it's still the last thing done to that document.
//
// Which window: the server asks the account's newest pdfcat page, which may not be the one the person is looking at (a viewer window
// and the editor, another tab behind). So the page asked asks this browser's pdfcat windows (`where`) and the one that has the file
// open, is seen and was used last (within two minutes) makes the change; none: none does, and a new version is saved,
// which the window in front takes in (AskChanges.tsx).
import { newDocument, redoStep, undoStep, type OpenDocument, type Page } from './documents'
import { nodeAt } from './drive'
import { openSource } from './pdf/source'
import { keepSource } from './session'
import { store } from './store'

/** A step askcat made here, as askcat's Undo hands it back (`tab`: the window that made it): pages of an open document changed
 *  ('open'), documents made from open ones in the workspace ('made': extract, split, merge of an open one, a pipeline's), the
 *  pipelines kept ('pipelines': made, changed or deleted) */
export type OpenChange = { kind: 'open'; file: string; id: string; tab: string } | { kind: 'made'; file: string; step: number; tab: string } | { kind: 'pipelines'; file: string; id: string; tab: string }

let keeping = false
/** Whether files opened here are kept on this device (Settings): what askcat's change makes is kept so too */
export const keepMade = (k: boolean) => { keeping = k }

// (each step made here: its document and its pages before and after, while this page is open)
const made = new Map<string, { docId: string; before: Page[]; after: Page[] }>()

/** An open document's handle for askcat's tools, whatever it came from (dbcat, a file of the device, a link): "open:<its id here>"
 *  (the user, 2026-12-31: one not in dbcat is changed in place too). Its id is the same in every tab of the editor */
export const handleOf = (doc: OpenDocument) => `open:${doc.id}`
export const isHandle = (file: string) => file.startsWith('open:')

/** The document open here of that file (the one shown first; that version of it, if one's said), or of that handle; or null */
export function openHere(file: string, object?: string | null): OpenDocument | null {
  const s = store.get()
  if (isHandle(file)) return s.docs.find((d) => !d.missing && d.id === file.slice(5)) ?? null
  const of = s.docs.filter((d) => !d.missing && nodeAt(d.shelf)?.id === file && (!object || nodeAt(d.shelf)?.object === object))
  return of.find((d) => s.shown.has(d.id)) ?? of[0] ?? null
}

/** Its pages as askcat's change makes them, as one step (unsaved): what askcat's Undo hands back */
export function changeOpen(doc: OpenDocument, pages: Page[]): OpenChange {
  const now = store.get().docs.find((d) => d.id === doc.id)
  if (!now) throw new Error('It was closed meanwhile.')
  store.dispatch({ type: 'pages', id: doc.id, pages })
  const after = store.get().docs.find((d) => d.id === doc.id)!.pages, id = crypto.randomUUID()
  made.set(id, { docId: doc.id, before: now.pages, after })
  return { kind: 'open', file: nodeAt(doc.shelf)?.id ?? '', id, tab: TAB }
}

/** Documents made of open ones (extract, split, merge, a pipeline's), put in the workspace under the first, not shown, unsaved:
 *  one step, as the page's own Extract does it */
export function madeOpen(docs: OpenDocument[], from: OpenDocument[], show = false): OpenChange {
  store.dispatch({ type: 'derive', docs, from: from.map((d) => d.id), show })
  return { kind: 'made', file: from[0] ? handleOf(from[0]) : '', step: store.get().step, tab: TAB }
}

// (the pipelines as they were and are, by each change made here)
const piped = new Map<string, { before: unknown; after: unknown; put: (all: unknown) => void; now: () => unknown }>()
/** The pipelines kept changed (`put`), as one step askcat's Undo puts back while they're still as it left them */
export function pipelinesChanged<T>(before: T, after: T, put: (all: T) => void, now: () => T): OpenChange {
  put(after)
  const id = crypto.randomUUID()
  piped.set(id, { before, after, put: put as (all: unknown) => void, now })
  return { kind: 'pipelines', file: '', id, tab: TAB }
}

/** A PDF made here (a pipeline's), as a document of its own, not saved yet (as Run's Open here opens it) */
export async function docOfMade(blob: Blob, name: string): Promise<OpenDocument> {
  const source = await openSource(blob)
  if (keeping) await keepSource(source).catch((e) => console.error(e))
  return newDocument(name, source.id, source.sizes.length, false)
}

/** A PDF made of it (compressed, say) as its pages: to be the open document's */
export async function pagesOf(blob: Blob, name: string): Promise<Page[]> {
  const source = await openSource(blob)
  if (keeping) await keepSource(source).catch((e) => console.error(e))
  return newDocument(name, source.id, source.sizes.length).pages
}

/** askcat's Undo (or done again) of steps made here: each only while it's the last done (or undone) of its document, and of what's shown */
function undoHere(changes: Partial<OpenChange>[], direction: 'undo' | 'redo'): Undone {
  let done = 0
  const skipped: Undone['skipped'] = []
  for (const c of changes) {
    const file = String(c?.file ?? '')
    if (c?.kind === 'made') {
      // (documents made: taken away again, while that's the last thing done here; done again, once)
      const s = store.get(), step = Number((c as { step?: number }).step)
      if (direction === 'undo' ? undoStep(s) === step && s.made.some((m) => m.step === step) : redoStep(s) === step && s.unmade.some((u) => u.step === step)) { store.dispatch({ type: direction }); done++ }
      else skipped.push({ id: file, why: 'something else was done in pdfcat after it: undo that there first' })
      continue
    }
    if (c?.kind === 'pipelines') {
      const p = typeof c.id === 'string' ? piped.get(c.id) : undefined
      if (!p) { skipped.push({ id: 'pipelines', why: 'pdfcat was reloaded since' }); continue }
      const [now, to] = direction === 'undo' ? [p.after, p.before] : [p.before, p.after]
      if (JSON.stringify(p.now()) !== JSON.stringify(now)) { skipped.push({ id: 'pipelines', why: 'the pipelines were changed since' }); continue }
      p.put(to); done++
      continue
    }
    const m = c && c.kind === 'open' && typeof c.id === 'string' ? made.get(c.id) : undefined
    if (!m) { skipped.push({ id: file, why: 'pdfcat was reloaded or closed since: the change is undone there with Undo (Ctrl+Z), if it is still there' }); continue }
    const d = store.get().docs.find((x) => x.id === m.docId)
    if (!d) { skipped.push({ id: file, why: 'the document was closed in pdfcat since' }); continue }
    const [now, to] = direction === 'undo' ? [m.after, m.before] : [m.before, m.after], next = direction === 'undo' ? d.past.at(-1) : d.future[0]
    if (d.pages !== now || next?.pages !== to) { skipped.push({ id: file, why: 'it was changed in pdfcat since' }); continue }
    if (!store.get().shown.has(d.id)) store.dispatch({ type: 'show', id: d.id, mode: 'only' })
    const s = store.get()
    if ((direction === 'undo' ? undoStep(s) : redoStep(s)) !== next.step) { skipped.push({ id: file, why: 'something else was done in pdfcat after it: undo that there first' }); continue }
    store.dispatch({ type: direction })
    done++
  }
  return { done, skipped }
}
type Undone = { done: number; skipped: { id: string; why: string }[] }

// ---- this browser's pdfcat windows: which one the person sees the file in, and asking it to do something
const TAB = crypto.randomUUID()
const bus = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('pdfcat-ask-open')
let used = 0 // (when the person last pressed or typed in this window: the one askcat was asked in, and its card allowed, is the last)
for (const kind of ['pointerdown', 'keydown', 'focus'] as const) window.addEventListener(kind, () => { used = Date.now() }, true)
type Seen = { tab: string; focused: boolean; used: number }
// (seen and in use: shown, and pressed or typed in within the last two minutes, as the window askcat was asked in is, its card allowed
// there. Focus isn't asked: a browser may say every window has it. One left open on another device isn't in use: the server may ask
// it, being the newest page, and the change would be made where nobody sees it)
const USED_LATELY = 120_000
// (a handle's document is in this browser's windows only: any of them that has it will do, the one used last first)
const seenHere = (file: string, object: string | null): Seen | null =>
  openHere(file, object) && (isHandle(file) || (document.visibilityState === 'visible' && Date.now() - used < USED_LATELY)) ? { tab: TAB, focused: document.hasFocus(), used } : null
type Ask = { q: 'who'; rid: string; file: string; object: string | null } | { q: 'do'; rid: string; to: string; what: string; body: Record<string, unknown> }
type Answer = { a: 'here'; rid: string; seen: Seen } | { a: 'done'; rid: string; result?: unknown; error?: { code: string; message: string } }
const waiting = new Map<string, (a: Answer) => void>()
const handlers = new Map<string, (body: Record<string, unknown>) => Promise<unknown>>()
/** What another window may ask this one to do (page-tools.ts: the change, a page tool's run, an undo) */
export const onAsked = (what: string, fn: (body: Record<string, unknown>) => Promise<unknown>) => { handlers.set(what, fn) }
bus?.addEventListener('message', ({ data }: MessageEvent<Ask | Answer>) => {
  if ('a' in data) return void waiting.get(data.rid)?.(data)
  if (data.q === 'who') {
    const seen = seenHere(data.file, data.object)
    if (seen) bus.postMessage({ a: 'here', rid: data.rid, seen } satisfies Answer)
  } else if (data.to === TAB) {
    const fn = handlers.get(data.what)
    void (async () => {
      try { bus.postMessage({ a: 'done', rid: data.rid, result: fn ? await fn(data.body) : null } satisfies Answer) }
      catch (e) { bus.postMessage({ a: 'done', rid: data.rid, error: { code: (e as { code?: string }).code ?? 'failed', message: e instanceof Error ? e.message : String(e) } } satisfies Answer) }
    })()
  }
})

/** The window (of this browser's pdfcat) where the person sees that file open and used last (within two minutes); null: none */
export async function where(file: string, object?: string | null): Promise<{ tab: string; here: boolean } | null> {
  const all: Seen[] = [], mine = seenHere(file, object ?? null)
  if (mine) all.push(mine)
  if (bus) {
    const rid = crypto.randomUUID()
    waiting.set(rid, (a) => { if (a.a === 'here') all.push(a.seen) })
    bus.postMessage({ q: 'who', rid, file, object: object ?? null } satisfies Ask)
    await new Promise((done) => setTimeout(done, 250))
    waiting.delete(rid)
  }
  const best = all.sort((a, b) => b.used - a.used)[0]
  return best ? { tab: best.tab, here: best.tab === TAB } : null
}

/** Asked of that window (onAsked there); its error thrown here as it was there */
export function askWindow(tab: string, what: string, body: Record<string, unknown>, ms = 590_000): Promise<unknown> {
  if (!bus) return Promise.reject(new Error('No other window can be asked.'))
  const rid = crypto.randomUUID()
  return new Promise((done, fail) => {
    const timer = setTimeout(() => { waiting.delete(rid); fail(Object.assign(new Error('The pdfcat window with the file did not answer.'), { code: 'timeout' })) }, ms)
    waiting.set(rid, (a) => {
      if (a.a !== 'done') return
      clearTimeout(timer); waiting.delete(rid)
      if (a.error) fail(Object.assign(new Error(a.error.message), { code: a.error.code }))
      else done(a.result)
    })
    bus.postMessage({ q: 'do', rid, to: tab, what, body } satisfies Ask)
  })
}

/** askcat's Undo of steps made in this browser's pdfcat windows: each in the window that made it */
export async function undoOpen(changes: unknown[], direction: 'undo' | 'redo'): Promise<Undone> {
  const out: Undone = { done: 0, skipped: [] }, by = new Map<string, Partial<OpenChange>[]>()
  for (const c of changes as Partial<OpenChange>[]) by.set(String(c?.tab ?? TAB), [...(by.get(String(c?.tab ?? TAB)) ?? []), c])
  for (const [tab, these] of by) {
    let got: Undone
    try { got = tab === TAB ? undoHere(these, direction) : ((await askWindow(tab, 'undo', { changes: these, direction }, 15_000)) as Undone) }
    catch { got = { done: 0, skipped: these.map((c) => ({ id: String(c.file ?? ''), why: 'the pdfcat window it was made in is closed: undo it there with Undo (Ctrl+Z), if it is still open' })) } }
    out.done += got.done; out.skipped.push(...got.skipped)
  }
  return out
}
onAsked('undo', async (b) => undoHere((b.changes ?? []) as Partial<OpenChange>[], b.direction === 'redo' ? 'redo' : 'undo'))

// askcat's changes to a file open here (the user, 2026-12-31): made in the document open in the workspace, as the person's own edit
// would be (with what they changed and haven't saved), one step back with Undo, unsaved, saved only when the person saves it. Only a
// file that isn't open here is saved as a new version in dbcat (page-tools.ts, plugin.py). askcat's own Undo of such a step comes back
// here ('open' changes, undoOpen): undone only while it's still the last thing done to that document.
import { newDocument, redoStep, undoStep, type OpenDocument, type Page } from './documents'
import { nodeAt } from './drive'
import { openSource } from './pdf/source'
import { keepSource } from './session'
import { store } from './store'

/** A step askcat made here, as askcat's Undo hands it back */
export type OpenChange = { kind: 'open'; file: string; id: string }

let keeping = false
/** Whether files opened here are kept on this device (Settings): what askcat's change makes is kept so too */
export const keepMade = (k: boolean) => { keeping = k }

// (each step made here: its document and its pages before and after, while this page is open)
const made = new Map<string, { docId: string; before: Page[]; after: Page[] }>()

/** The document open here of that file (the one shown first; that version of it, if one's said), or null */
export function openHere(file: string, object?: string | null): OpenDocument | null {
  const s = store.get(), of = s.docs.filter((d) => !d.missing && nodeAt(d.shelf)?.id === file && (!object || nodeAt(d.shelf)?.object === object))
  return of.find((d) => s.shown.has(d.id)) ?? of[0] ?? null
}

/** Its pages as askcat's change makes them, as one step (unsaved): what askcat's Undo hands back */
export function changeOpen(doc: OpenDocument, pages: Page[]): OpenChange {
  const now = store.get().docs.find((d) => d.id === doc.id)
  if (!now) throw new Error('It was closed meanwhile.')
  store.dispatch({ type: 'pages', id: doc.id, pages })
  const after = store.get().docs.find((d) => d.id === doc.id)!.pages, id = crypto.randomUUID()
  made.set(id, { docId: doc.id, before: now.pages, after })
  return { kind: 'open', file: nodeAt(doc.shelf)?.id ?? '', id }
}

/** A PDF made of it (compressed, say) as its pages: to be the open document's */
export async function pagesOf(blob: Blob, name: string): Promise<Page[]> {
  const source = await openSource(blob)
  if (keeping) await keepSource(source).catch((e) => console.error(e))
  return newDocument(name, source.id, source.sizes.length).pages
}

/** askcat's Undo (or done again) of steps made here: each only while it's the last done (or undone) of its document, and of what's shown */
export function undoOpen(changes: unknown[], direction: 'undo' | 'redo'): { done: number; skipped: { id: string; why: string }[] } {
  let done = 0
  const skipped: { id: string; why: string }[] = []
  for (const c of changes as Partial<OpenChange>[]) {
    const m = c && c.kind === 'open' && typeof c.id === 'string' ? made.get(c.id) : undefined, file = String(c?.file ?? '')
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

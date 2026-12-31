// Changes by askcat to a file open here are made in its open document (ask-open.ts, since 2026-12-31). Those saved elsewhere meanwhile:
// Changes by askcat, followed by the open document (task 109, 9): askcat's change tools (annotate, rotate, delete_pages, reorder) save a
// new version of the file in My files once the person allowed their card in one of askcat's boxes here. The document open here then
// takes it in: at once if nothing here is unsaved (what was shown before is a step back, with Undo), else it asks, and nothing of the
// person's is ever lost (taken in, their changes are a step back too; kept, saving them asks whether to save over askcat's, as with any
// file changed elsewhere).
//
// How it's known: the box's run is watched (ask-watch.ts: the card allowed, the run past it, the run done), and while a change was
// allowed lately, the server's live 'files' event (a change in the account's storage) too, as the tool may save after the run's moved on.
// Each time, the open files of My files are asked for their version now. A file changed elsewhere with nothing allowed here is left to
// Save's own question (the clash dialog), as before.
import type { AskPart } from '@corecat/client'
import { Button } from '@corecat/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@corecat/ui/components/dialog'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { keepMade } from './ask-open'
import { allowedLately, onAskChange } from './ask-watch'
import { isDirty, undoStep, type OpenDocument } from './documents'
import { beingSaved, fetched, files, nodeAt, type Node } from './drive'
import { hub } from './hub'
import { t } from './i18n'
import { closeSource, openSource, type Source } from './pdf/source'
import { keepSource } from './session'
import { store } from './store'

/** The open document's file, for askcat's context: so it knows which PDF it's asked about, and its tools act on that one. Only one of
 *  My files that isn't locked (askcat's tools see only those); null otherwise */
export function fileContext(doc: OpenDocument | undefined, pages?: number[]): Extract<AskPart, { kind: 'file' }> | null {
  const n = nodeAt(doc?.shelf)
  if (!doc || !n || n.locked) return null
  return { kind: 'file', node: n.id, label: doc.name, ...(pages?.length && { pages }) }
}
/** Why askcat can't change it (null: it can) */
export const whyNotChanged = (doc: OpenDocument | undefined) => (!doc ? null : nodeAt(doc.shelf)?.locked ? 'askLocked' : null) // (one not in dbcat is changed here by its handle: ask-open.ts)

type Offer = { docId: string; node: Node; name: string }

/** Follows askcat's changes to the documents open here; what it draws: the question, when something here isn't saved */
export function useAskChanges({ kept, notKept }: { kept: boolean; notKept: (e: unknown) => void }) {
  const [offers, setOffers] = useState<Offer[]>([]), keeping = useRef(kept)
  keeping.current = kept
  keepMade(kept)
  // (each file's version seen and offered already, not offered again)
  const seen = useRef(new Map<string, string>())

  async function takeIn(docId: string, node: Node) {
    const doc = store.get().docs.find((d) => d.id === docId)
    if (!doc || doc.shelf !== node.id) return
    let source: Source | null = null
    try {
      source = await openSource(await fetched(node))
      if (keeping.current) await keepSource(source).catch(notKept)
      const now = store.get().docs.find((d) => d.id === docId)
      if (!now || now.shelf !== node.id) return void closeSource(source.id)
      store.dispatch({ type: 'retake', id: docId, sourceId: source.id, pageCount: source.sizes.length })
      const step = store.get().step
      toast.success(t('askTookIn', { name: doc.name }), {
        id: `retake ${docId}`, duration: 8000,
        ...(undoStep(store.get()) === step && { action: { label: t('undo'), onClick: () => { if (undoStep(store.get()) === step) store.dispatch({ type: 'undo' }) } } }),
      })
    } catch (e) {
      console.error(e)
      if (source) closeSource(source.id)
      toast.error(t('askTakeFailed', { name: doc.name }))
    }
  }

  useEffect(() => {
    let timer = 0, checking = false, again = false
    async function check() {
      if (checking) return void (again = true)
      checking = true
      try {
        for (const doc of store.get().docs) {
          const was = nodeAt(doc.shelf)
          if (!was || was.locked || doc.missing) continue
          if (beingSaved(was.id)) { again = true; continue } // (this page's own new version, on its way)
          const now = await files.get(was.id).catch(() => null)
          if (!now?.object || now.locked || now.trashed || now.in_trash || now.object === nodeAt(doc.shelf)?.object || seen.current.get(was.id) === now.object) continue
          if (beingSaved(was.id)) { again = true; continue }
          seen.current.set(was.id, now.object)
          const there = store.get().docs.find((d) => d.id === doc.id)
          if (!there) continue
          if (isDirty(there)) setOffers((all) => [...all.filter((o) => o.docId !== there.id), { docId: there.id, node: now, name: there.name }])
          else await takeIn(there.id, now)
        }
      } finally {
        checking = false
        if (again) { again = false; look(1500) }
      }
    }
    const look = (after = 400) => { clearTimeout(timer); timer = window.setTimeout(() => void check(), after) }
    const offAsk = onAskChange((what) => { look(); if (what === 'done') window.setTimeout(() => look(), 2500) })
    // (a change in the account's storage, not only a file read: while one was allowed lately)
    const offHub = hub.on('server', (kind, data) => { if (kind === 'files' && (data as { seq?: unknown } | null)?.seq && allowedLately()) look() })
    return () => { clearTimeout(timer); offAsk(); offHub() }
  }, [])

  const offer = offers[0] ?? null, [last, setLast] = useState(offer), shown = offer ?? last
  if (offer && offer !== last) setLast(offer)
  const next = () => setOffers((all) => all.slice(1))
  return (
    <Dialog open={!!offer} onOpenChange={(open) => { if (!open) next() }}>
      <DialogContent id="ask-changed" showCloseButton={false} className="corecat-ask sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('askChanged', { name: shown?.name ?? '' })}</DialogTitle>
          <DialogDescription>{t('askChangedText')}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button id="ask-changed-mine" variant="outline" onClick={next}>{t('askChangedMine')}</Button>
          <Button id="ask-changed-take" onClick={() => { if (offer) void takeIn(offer.docId, offer.node); next() }}>{t('askChangedTake')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

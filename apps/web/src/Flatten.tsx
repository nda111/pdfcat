import { NO_EXTENSIONS } from './compact'
import { Button } from '@corecat/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@corecat/ui/components/dialog'
import { Resizes } from '@corecat/ui/components/resizes'
import { Spinner } from '@corecat/ui/components/spinner'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { OpenDocument } from './documents'
import { t } from './i18n'
import { build, flat, saveCopy } from './pdf/save'

/** Saving a copy whose fields and marks are part of its pages: what that does to this one is told before */
export function FlattenDialog({ doc, onClose }: { doc: OpenDocument | null; onClose: () => void }) {
  const [last, setLast] = useState(doc), which = doc ?? last
  if (doc && doc !== last) setLast(doc)
  return (
    <Dialog open={!!doc} onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent showCloseButton={false} className="sm:max-w-md">
        <DialogHeader><DialogTitle className="leading-snug">{t('flatten')}</DialogTitle><DialogDescription className="leading-relaxed break-keep max-sm:sr-only">{t('flattenText')}</DialogDescription></DialogHeader>
        {which && <Form key={which.id} doc={which} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

function Form({ doc, onClose }: { doc: OpenDocument; onClose: () => void }) {
  const [made, setMade] = useState<Awaited<ReturnType<typeof flat>> | null>(null), [failed, setFailed] = useState(false), [busy, setBusy] = useState(false), first = useRef(doc)
  useEffect(() => {
    let gone = false
    build(first.current).then(flat).then((it) => { if (!gone) setMade(it) }, (e) => { console.error(e); if (!gone) setFailed(true) })
    return () => { gone = true }
  }, [])
  const it = made?.flat, some = !!it && it.fields + it.marks + it.signatures > 0, n = String
  const said = it && [some ? t('flattenDraws', { fields: n(it.fields + it.signatures), marks: n(it.marks) }) : t('flattenNothing'), it.signatures ? t('flattenSigned', { n: n(it.signatures) }) : '', it.notes ? t('flattenNotes', { n: n(it.notes) }) : '', it.left ? t('flattenLeft', { n: n(it.left) }) : ''].filter(Boolean)
  async function save() {
    setBusy(true)
    try {
      const name = await saveCopy(doc, made!.blob, t('flattenedName'))
      if (!name) return
      if (!NO_EXTENSIONS) toast.success(t('saved', { name })) // (a phone's browser tells of the download itself)
      onClose()
    } catch (e) {
      console.error(e)
      toast.error(t('saveFailed', { name: doc.name }))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="flex min-w-0 flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (some && !busy) void save() }}>
      <Resizes>
        {failed ? <p role="alert" className="text-destructive text-sm">{t('flattenFailed')}</p> : !said ? <Spinner className="size-5" /> : (
          <ul data-flat className="animate-in fade-in bg-muted/60 flex flex-col gap-1.5 rounded-lg px-4 py-3 text-sm break-keep duration-300">{said.map((s) => <li key={s}>{s}</li>)}</ul>
        )}
      </Resizes>
      <DialogFooter><Button type="button" variant="outline" onClick={onClose}>{t('cancel')}</Button><Button disabled={!some || busy}>{t('flattenSave')}</Button></DialogFooter>
    </form>
  )
}

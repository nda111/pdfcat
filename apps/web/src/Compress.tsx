import { NO_EXTENSIONS } from './compact'
import { Button } from '@corecat/ui/components/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@corecat/ui/components/dialog'
import { Grows } from '@corecat/ui/components/grows'
import { Radio } from '@corecat/ui/components/radio'
import { Spinner } from '@corecat/ui/components/spinner'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { OpenDocument } from './documents'
import { t, type TextKey } from './i18n'
import { isAbort } from './jobs'
import { build, saveCopy } from './pdf/save'
import { LEVELS, smaller as makeSmaller, type LevelName } from './pdf/smaller'

const CHOICES: { level: LevelName; name: TextKey; text: TextKey }[] = [{ level: 'fine', name: 'smallFine', text: 'smallFineText' }, { level: 'usual', name: 'smallUsual', text: 'smallUsualText' }, { level: 'most', name: 'smallMost', text: 'smallMostText' }]
const size = (bytes: number) => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} KB` : `${(bytes / 1e6).toFixed(bytes < 1e8 ? 1 : 0)} MB`)

/** Saving a smaller copy of a document: how big each would be is told before */
export function CompressDialog({ doc, onClose }: { doc: OpenDocument | null; onClose: () => void }) {
  const [last, setLast] = useState(doc), which = doc ?? last
  if (doc && doc !== last) setLast(doc)
  return (
    <Dialog open={!!doc} onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent showCloseButton={false} aria-describedby={undefined} className="sm:max-w-md">
        <DialogHeader><DialogTitle className="leading-snug">{t('compress')}</DialogTitle></DialogHeader>
        {which && <Form key={which.id} doc={which} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

function Form({ doc, onClose }: { doc: OpenDocument; onClose: () => void }) {
  const [level, setLevel] = useState<LevelName>('usual'), [now, setNow] = useState<Blob | null>(null), [made, setMade] = useState<Partial<Record<LevelName, Blob>>>({}), [failed, setFailed] = useState<TextKey | null>(null), [busy, setBusy] = useState(false)
  const first = useRef(doc)
  // (one after another, the usual one first: each takes the processor all to itself)
  useEffect(() => {
    const stop = new AbortController()
    void (async () => {
      const file = await build(first.current)
      if (stop.signal.aborted) return
      setNow(file)
      for (const each of ['usual', 'most', 'fine'] as const) {
        const one = await makeSmaller(file, LEVELS[each], stop.signal)
        setMade((all) => ({ ...all, [each]: one }))
      }
    })().catch((e) => {
      if (isAbort(e) || stop.signal.aborted) return
      console.error(e)
      setFailed('compressFailed')
    })
    return () => stop.abort()
  }, [])
  const chosen = made[level], smaller = !!chosen && !!now && chosen.size < now.size * 0.98
  async function save() {
    setBusy(true)
    try {
      const name = await saveCopy(doc, chosen!, t('compressedName'))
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
    <form className="flex min-w-0 flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (smaller && !busy) void save() }}>
      <p className="text-muted-foreground flex justify-between gap-3 text-sm"><span className="truncate">{doc.name}</span> <span data-size-now className="shrink-0 tabular-nums">{now && size(now.size)}</span></p>
      <div role="radiogroup" aria-label={t('compress')} className="flex flex-col gap-2">
        {CHOICES.map((each) => {
          const one = made[each.level], less = one && now ? Math.round((1 - one.size / now.size) * 100) : 0
          return (
            <Radio key={each.level} name="level" checked={level === each.level} onChange={() => setLevel(each.level)} className="has-checked:border-primary has-checked:bg-selected hover:border-primary/50 gap-3 rounded-lg border px-4 py-3 transition-colors">
              <span className="flex min-w-0 flex-1 flex-col gap-0.5"><span className="text-sm font-medium">{t(each.name)}</span><span className="text-muted-foreground text-xs break-keep">{t(each.text)}</span></span>
              <span data-made={each.level} className="grid shrink-0 justify-items-end text-sm tabular-nums">
                {one ? <><span className="animate-in fade-in font-medium duration-200">{size(one.size)}</span><span className="text-muted-foreground animate-in fade-in text-xs duration-200">{less > 1 ? `−${less}%` : t('compressSame')}</span></> : !failed && <Spinner className="size-4" />}
              </span>
            </Radio>
          )
        })}
      </div>
      <div>
        <Grows when={!!failed}><p role="alert" className="text-destructive text-sm break-keep">{failed && t(failed)}</p></Grows>
        <Grows when={!!chosen && !smaller}><p className="text-muted-foreground text-sm break-keep">{t('compressNothing')}</p></Grows>
      </div>
      <DialogFooter><Button type="button" variant="outline" onClick={onClose}>{t('cancel')}</Button><Button disabled={!smaller || busy}>{t('compressSave')}</Button></DialogFooter>
    </form>
  )
}

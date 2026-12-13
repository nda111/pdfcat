import { Button } from '@corecat/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@corecat/ui/components/dialog'
import { ScrollArea } from '@corecat/ui/components/scroll-area'
import { fade } from '@corecat/ui/motion'
import { cn } from 'cn'
import { CircleCheck, EyeOff, MessageSquareWarning, OctagonAlert } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'
import type { OpenDocument } from './documents'
import { t } from './i18n'
import { ReportMenu } from './references/ReportMenu'
import { findHidden, rank, type Hidden } from './pdf/hidden'

const LOOKS = [
  { icon: OctagonAlert, label: 'hiddenAsks', color: 'text-[light-dark(#b3261e,#ff8a7f)] bg-[light-dark(#fdecea,#3a1f1d)]' },
  { icon: EyeOff, label: 'hiddenOnly', color: 'text-[light-dark(#a35405,#f5b458)] bg-[light-dark(#fdf0dc,#3a2c14)]' },
  { icon: MessageSquareWarning, label: 'hiddenSeen', color: 'text-muted-foreground bg-muted' },
] as const

type Props = { /** null: it's closed */ doc: OpenDocument | null; onClose: () => void; /** it's shown where it is, with a frame around it */ onShow: (found: Hidden) => void; /** a report written as a PDF, to be looked at here */ onOpen: (file: File) => void }

/** Text in a document that isn't for who reads it: hidden, or telling an AI what to do */
export function HiddenDialog({ doc, ...props }: Props) {
  const [last, setLast] = useState(doc), which = doc ?? last
  if (doc && doc !== last) setLast(doc)
  return (
    <Dialog open={!!doc} onOpenChange={(open) => { if (!open) props.onClose() }}>
      <DialogContent showCloseButton={false} className="sm:max-w-xl">
        <DialogHeader><DialogTitle>{t('hidden')}</DialogTitle><DialogDescription className="truncate">{which?.name}</DialogDescription></DialogHeader>
        {which && <Results key={which.id} doc={which} {...props} />}
      </DialogContent>
    </Dialog>
  )
}

// (looked at again, it's there at once, as long as the pages are the same)
const known = new WeakMap<OpenDocument['pages'], Awaited<ReturnType<typeof findHidden>>>()

function Results({ doc, onClose, onShow, onOpen }: { doc: OpenDocument } & Omit<Props, 'doc'>) {
  const [result, setResult] = useState(() => known.get(doc.pages) ?? null), [done, setDone] = useState(0), [failed, setFailed] = useState(false)
  useEffect(() => {
    if (result) return
    const stop = new AbortController()
    findHidden(doc, setDone, stop.signal).then((r) => {
      if (stop.signal.aborted) return
      known.set(doc.pages, r)
      setResult(r)
    }, (e) => {
      if (stop.signal.aborted) return
      console.error(e)
      setFailed(true)
    })
    return () => stop.abort()
  }, [doc.pages])
  return (
    <>
      <AnimatePresence mode="wait" initial={false}>
        {!result ? (
          <motion.div key="looking" variants={fade} initial="hidden" animate="shown" exit="gone" className="flex flex-col gap-2 py-2 text-sm">
            {failed ? <p role="alert" className="text-destructive">{t('hiddenFailed')}</p> : (
              <>
                <p className="text-muted-foreground">{t('hiddenLooking', { n: String(Math.round(done * doc.pages.length)), all: String(doc.pages.length) })}</p>
                <span role="progressbar" aria-label={t('hidden')} aria-valuenow={Math.round(done * 100)} className="bg-muted h-1.5 overflow-hidden rounded-full"><span className="bg-primary ease-out-soft block h-full rounded-full transition-[width] duration-200" style={{ width: `${done * 100}%` }} /></span>
              </>
            )}
          </motion.div>
        ) : (
          <motion.div key="found" data-hidden-found={result.found.length} variants={fade} initial="hidden" animate="shown" className="flex min-w-0 flex-col gap-3 text-sm">
            {!result.found.length ? <p className="flex items-center gap-2.5 font-medium"><CircleCheck className="size-5 text-[light-dark(#1e7b45,#6fce95)]" /> {t('hiddenNone')}</p> : (
              <ScrollArea className="max-h-[min(56vh,520px)]">
                <ul className="flex flex-col gap-2">
                  {result.found.map((h) => {
                    const { icon: Icon, label, color } = LOOKS[rank(h)]!
                    return (
                      <li key={h.id}>
                        <button
                          type="button" data-hidden={rank(h)} onClick={() => onShow(h)}
                          className="focus-visible:ring-ring/50 hover:border-primary/50 flex w-full min-w-0 flex-col items-start gap-1.5 rounded-lg border p-3 text-left transition-colors duration-200 outline-none focus-visible:ring-3"
                        >
                          <span className="flex w-full flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                            <span className={cn('flex items-center gap-1 rounded-full px-2 py-0.5 font-medium', color)}><Icon className="size-3.5" /> {t(label)}</span>
                            {h.why.map((w) => <span key={w} className="text-muted-foreground">{t(`hidden_${w}`)}</span>)}
                            <span className="text-muted-foreground ml-auto">{h.where === 'info' ? t('properties') : `${t('hiddenPage', { n: String(h.number) })}${h.where === 'note' ? ` · ${t('markup_note')}` : ''}`}</span>
                          </span>
                          <span className="line-clamp-4 leading-relaxed [overflow-wrap:anywhere]">{h.text}</span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </ScrollArea>
            )}
            <p className="text-muted-foreground text-xs leading-relaxed break-keep">{t('hiddenLimits')}{result.bare > 0 && ` ${t('hiddenBare', { n: String(result.bare) })}`}</p>
          </motion.div>
        )}
      </AnimatePresence>
      <DialogFooter>
        <Button autoFocus variant="outline" onClick={onClose}>{t(result || failed ? 'refClose' : 'cancel')}</Button>
        <ReportMenu title={t('hiddenReport')} name={doc.name} from={doc} disabled={!result} write={async (as, lang) => (await import('./references/report-hidden')).writeHiddenReport(doc, result!, as, lang)} onOpen={onOpen} />
      </DialogFooter>
    </>
  )
}

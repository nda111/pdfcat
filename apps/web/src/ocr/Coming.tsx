import { cn } from 'cn'
import { Button } from '@corecat/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@corecat/ui/components/dialog'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { t } from '../i18n'
import { comingStore, OCR_SIZE, type Coming } from './files'

const mb = (bytes: number) => (bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)

/** What the text reader needs is on its way, the first time it's used. It stays until that's there, or it's called off. */
export function OcrComing() {
  const now = useSyncExternalStore(comingStore.subscribe, comingStore.get), [last, setLast] = useState<Coming | null>(null), [seen, setSeen] = useState(false), there = !!now
  if (now && now !== last) setLast(now)
  // (there in no time, nothing's said)
  useEffect(() => {
    if (!there) return setSeen(false)
    const timer = setTimeout(() => setSeen(true), 250)
    return () => clearTimeout(timer)
  }, [there])
  const it = now ?? last, percent = it ? Math.round((it.done / OCR_SIZE) * 100) : 0, stays = (e: Event) => e.preventDefault()
  return (
    <Dialog open={there && (seen || !!now?.failed || !!now?.asked)}>
      <DialogContent data-ocr-coming showCloseButton={false} onEscapeKeyDown={stays} onPointerDownOutside={stays} onInteractOutside={stays} className="sm:max-w-md">
        <DialogHeader><DialogTitle className="leading-snug">{t(it?.asked ? 'ocrAsk' : 'ocrComing')}</DialogTitle><DialogDescription className="leading-relaxed break-keep">{t('ocrComingText', { size: String(Math.round(OCR_SIZE / 1e6)) })}</DialogDescription></DialogHeader>
        <div className={cn('flex flex-col gap-2 transition-opacity duration-200', it?.asked && !it.done && 'hidden')}>
          <div role="progressbar" aria-label={t('ocrComing')} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100} className="bg-secondary h-2 overflow-hidden rounded-full"><div className="bg-primary h-full rounded-full transition-[width] duration-200" style={{ width: `${percent}%` }} /></div>
          <p className="text-muted-foreground flex justify-between text-xs tabular-nums"><span>{mb(it?.done ?? 0)} / {mb(OCR_SIZE)} MB</span><span>{percent}%</span></p>
          {it?.failed && <p role="alert" className="text-destructive text-sm break-keep">{t('ocrComingFailed')}</p>}
        </div>
        <DialogFooter><Button type="button" variant="outline" onClick={() => it?.cancel()}>{t('cancel')}</Button>{(it?.failed || it?.asked) && <Button type="button" onClick={() => it.again()}>{it.asked ? t('ocrAskGo', { size: String(Math.round((OCR_SIZE - it.done) / 1e6)) }) : t('ocrComingAgain')}</Button>}</DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

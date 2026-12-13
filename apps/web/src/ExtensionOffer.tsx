import { Button } from '@corecat/ui/components/button'
import { Checkbox } from '@corecat/ui/components/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@corecat/ui/components/dialog'
import { useEffect, useRef, useState } from 'react'
import { EXTENSION_PAGE, useExtensionVersion } from './extension'
import { t } from './i18n'
import { FRAMED } from './windows'
import { NO_EXTENSIONS } from './compact'

const KEY = 'pdfcat:extension-asked', WAIT = 2500 // (the extension tells of itself a moment after the page is there)
const asked = () => { try { return localStorage.getItem(KEY) === '1' } catch { return true } }

/** Without the extension, what it does is told once a visit, with a way there; until the user has said not to again (kept in this browser) */
export function ExtensionOffer({ ready }: { ready: boolean }) {
  const there = !!useExtensionVersion(), [open, setOpen] = useState(false), [never, setNever] = useState(false), go = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!ready || there || FRAMED || NO_EXTENSIONS || asked()) return
    const timer = setTimeout(() => setOpen(true), WAIT)
    return () => clearTimeout(timer)
  }, [ready, there])
  useEffect(() => { if (there) setOpen(false) }, [there])
  const close = () => {
    if (never) try { localStorage.setItem(KEY, '1') } catch { /* not allowed */ }
    setOpen(false)
  }
  return (
    <Dialog open={open} onOpenChange={(now) => { if (!now) close() }}>
      <DialogContent data-extension-offer showCloseButton={false} className="sm:max-w-md" onOpenAutoFocus={(e) => { e.preventDefault(); go.current?.focus() }}>
        <DialogHeader><DialogTitle className="leading-snug">{t('extOfferTitle')}</DialogTitle><DialogDescription className="leading-relaxed break-keep">{t('extOfferText')}</DialogDescription></DialogHeader>
        <ul className="text-muted-foreground flex list-disc flex-col gap-1 pl-5 text-sm break-keep">
          <li>{t('extOfferOne')}</li><li>{t('extOfferTwo')}</li><li>{t('extOfferThree')}</li>
        </ul>
        <DialogFooter className="items-center sm:justify-between">
          <label className="flex cursor-pointer items-center gap-2 text-sm"><Checkbox checked={never} onCheckedChange={(on) => setNever(on === true)} /> {t('extOfferNever')}</label>
          <span className="flex gap-2">
            <Button type="button" variant="outline" onClick={close}>{t('closeIt')}</Button>
            <Button ref={go} type="button" onClick={() => { window.open(EXTENSION_PAGE, '_blank', 'noopener'); close() }}>{t('extOfferGo')}</Button>
          </span>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

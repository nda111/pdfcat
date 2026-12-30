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
// (shown once in a while, not in each tab: the viewer opens in another, and that's still the same visit)
const SHOWN = 'pdfcat:extension-offered', AGAIN = 12 * 3600_000
const shownLately = () => { try { return Date.now() - Number(localStorage.getItem(SHOWN) ?? 0) < AGAIN } catch { return true } }
const nowShown = () => { try { localStorage.setItem(SHOWN, String(Date.now())) } catch { /* not allowed */ } }
const AFTER = 600 // (once another window has closed: a moment's rest before this one)
// (one that's there but put away, as the phone's closed drawer, inert or unseen, isn't open)
const another = () => [...document.querySelectorAll<HTMLElement>('[role=dialog], [role=alertdialog]')]
  .some((d) => !d.closest('[inert]') && (d.checkVisibility?.() ?? true))

/** `then` once no other window (What's new, a menu's dialog, a drawer) is open, a moment after the last has closed */
function whenAlone(then: () => void) {
  let timer = 0
  const look = () => {
    clearTimeout(timer)
    if (!another()) timer = window.setTimeout(() => { if (!another()) { seen.disconnect(); then() } }, AFTER)
  }
  const seen = new MutationObserver(look)
  seen.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['role', 'inert', 'hidden', 'style', 'class', 'data-state'] })
  if (another()) look()
  else { seen.disconnect(); then() }
  return () => { seen.disconnect(); clearTimeout(timer) }
}

/** Without the extension, what it does is told once a visit, with a way there; until the user has said not to again (kept in this browser) */
export function ExtensionOffer({ ready }: { ready: boolean }) {
  const there = !!useExtensionVersion(), [open, setOpen] = useState(false), [never, setNever] = useState(false), go = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!ready || there || FRAMED || NO_EXTENSIONS || asked() || shownLately()) return
    // (and while another window is open, this one waits till it has closed; and while the person is doing something, till they've
    // rested a while: one that came as they reached for a button would take that click, only to close)
    let stop = () => {}, timer = 0, last = performance.now(), down = false
    const busy = (e: Event) => { last = performance.now(); if (e.type === 'pointerdown') down = true; else if (e.type !== 'keydown') down = false }
    const rested = () => !down && performance.now() - last >= WAIT
    const later = () => {
      clearTimeout(timer)
      if (!rested()) { timer = window.setTimeout(later, Math.max(100, WAIT - (performance.now() - last))); return }
      stop = whenAlone(() => {
        if (!rested()) return later()
        if (shownLately()) return // (another tab showed it meanwhile)
        nowShown()
        setOpen(true)
      })
    }
    const kinds = ['pointerdown', 'pointerup', 'pointercancel', 'keydown'] as const
    kinds.forEach((k) => window.addEventListener(k, busy, true))
    timer = window.setTimeout(later, WAIT)
    return () => { clearTimeout(timer); stop(); kinds.forEach((k) => window.removeEventListener(k, busy, true)) }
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

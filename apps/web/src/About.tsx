import { Button } from '@corecat/ui/components/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@corecat/ui/components/dialog'
import { useExtensionVersion } from './extension'
import { useEffect, useState, type ReactNode } from 'react'
import { forget, forgetAll, keptNow, roomTaken, type Kept } from './stored'
import { currentLang, t } from './i18n'
import { install, useInstallable } from './install'
import { Logo } from './icons'

const CODE = 'github.com/nda111/pdfcat'

/** What this is, how new it is, and where more about it is */
export function AboutDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const installable = useInstallable(), extension = useExtensionVersion(), link = (to: string, text: string) => <a href={to} target="_blank" rel="noopener noreferrer" className="text-primary focus-visible:ring-ring/50 rounded-xs fades-underline outline-none focus-visible:ring-3">{text}</a>
  const rows = [
    [t('aboutEditor'), `${__VERSION__} · ${t('aboutUpdated', { date: new Date(__BUILT__).toLocaleDateString(currentLang(), { dateStyle: 'long' }) })}`],
    [t('aboutExtension'), extension ?? t('aboutNoExtension')],
    ...(installable ? [[t('aboutApp'), <Button key="app" size="xs" variant="outline" className="mt-0.5" onClick={() => void install()}>{t('install')}</Button>] as const] : []),
    [t('aboutCode'), link(`https://${CODE}`, CODE)],
    [t('aboutPrivacy'), link('privacy.html', 'pdfcat.ghyeok.com/privacy')],
    [t('aboutIssues'), link(`https://${CODE}/issues`, `${CODE}/issues`)],
    [t('aboutOthers'), link('licenses.txt', t('aboutOthersText'))],
  ] as (readonly [string, ReactNode])[]
  return (
    <Dialog open={open} onOpenChange={(now) => { if (!now) onClose() }}>
      <DialogContent showCloseButton={false} aria-describedby={undefined} className="sm:max-w-md">
        <DialogHeader><DialogTitle className="flex items-center gap-2.5"><Logo className="text-primary size-8" /> {t('about')}</DialogTitle></DialogHeader>
        <dl className="flex flex-col gap-3 text-sm">
          {rows.map(([name, value]) => <div key={name}><dt className="text-muted-foreground text-xs">{name}</dt><dd className="mt-0.5 break-words select-text">{value}</dd></div>)}
        </dl>
        <KeptHere open={open} />
        <p className="text-muted-foreground text-xs leading-relaxed break-keep">{t('disclaimer')}</p>
        <DialogFooter className="items-center sm:justify-between"><span className="text-muted-foreground text-xs">© 2026 Yu Geunhyeok · {link(`https://${CODE}/blob/main/LICENSE`, 'AGPL-3.0')}</span><Button autoFocus onClick={onClose}>{t('refClose')}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** What's kept in this browser, each kind let go of by itself (a signature may be what's least to be left there); or all of it */
function KeptHere({ open }: { open: boolean }) {
  const [now, setNow] = useState<Record<Kept, number> | null>(null), [room, setRoom] = useState<number | null>(null), [sure, setSure] = useState(false)
  const look = () => { void keptNow().then(setNow); void roomTaken().then(setRoom) }
  useEffect(() => { if (open) { setSure(false); look() } }, [open])
  if (!now) return null
  const kinds: [Kept, string][] = [['signatures', t('keptSignatures', { n: String(now.signatures) })], ['places', t('keptPlaces', { n: String(now.places) })], ['pipelines', t('keptPipelines', { n: String(now.pipelines) })], ['ocr', t('keptOcr')]]
  return (
    <section data-kept className="flex flex-col gap-1.5 border-t pt-3 text-sm">
      <h3 className="text-muted-foreground flex justify-between text-xs"><span>{t('keptTitle')}</span>{room !== null && <span className="tabular-nums">{t('keptRoom', { size: `${Math.max(0.1, Math.round(room / 1e5) / 10)} MB` })}</span>}</h3>
      {kinds.map(([kind, label]) => (
        <div key={kind} className="flex items-center justify-between gap-3">
          <span className={now[kind] ? '' : 'text-muted-foreground'}>{label}</span>
          <Button size="xs" variant="ghost" disabled={!now[kind]} onClick={() => void forget(kind).then(look)}>{t('keptForget')}</Button>
        </div>
      ))}
      <Button size="sm" variant={sure ? 'destructive' : 'outline'} className="mt-1" onClick={() => { if (!sure) return setSure(true); void forgetAll().then(() => location.reload()) }}>{t(sure ? 'keptAllSure' : 'keptAll')}</Button>
      <p className="text-muted-foreground text-xs break-keep">{t('keptAllText')}</p>
    </section>
  )
}

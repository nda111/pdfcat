import { NO_EXTENSIONS } from './compact'
import { Button } from '@corecat/ui/components/button'
import { Checkbox } from '@corecat/ui/components/checkbox'
import { ChoiceMenu } from '@corecat/ui/components/choice-menu'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@corecat/ui/components/dialog'
import { Grows } from '@corecat/ui/components/grows'
import { Input } from '@corecat/ui/components/input'
import { PasswordInput } from '@corecat/ui/components/password-input'
import { Widest } from '@corecat/ui/components/widest'
import { BadgeCheck, ChevronDown, FileKey2, TriangleAlert } from 'lucide-react'
import { motion } from 'motion/react'
import { useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { toast } from 'sonner'
import type { OpenDocument } from './documents'
import { chooseOne } from './files'
import { t } from './i18n'
import { QIcon } from './icons'
import type { Lock } from './pdf/protect'
import { saveProtected } from './pdf/save'

/** A file with a lock: its password (null: never mind), or that one may change it ('') */
export type Locked = { name: string; needs: 'password' | 'leave'; wrong: boolean; answer: (password: string | null) => void }

const Password = ({ label, ...props }: { label: string } & Omit<ComponentProps<typeof PasswordInput>, 'text'>) => (
  <label className="flex flex-col gap-1.5 text-sm"><span className="text-muted-foreground">{label}</span><PasswordInput text={{ show: t('passwordShow'), hide: t('passwordHide') }} aria-label={label} {...props} /></label>
)
const Alert = ({ when, children }: { when: boolean; children: ReactNode }) => <Grows when={when}><p role="alert" className="text-destructive pt-1 text-sm">{children}</p></Grows>

export function UnlockDialog({ locked, onEnd }: { locked: Locked | null; onEnd: () => void }) {
  const [last, setLast] = useState(locked), [password, setPassword] = useState(''), [busy, setBusy] = useState(false), which = locked ?? last
  if (locked && locked !== last) {
    setLast(locked)
    setBusy(false)
    if (!locked.wrong) setPassword('')
  }
  const asks = which?.needs !== 'leave'
  const cancel = () => {
    which?.answer(null)
    onEnd()
  }
  return (
    <Dialog open={!!locked} onOpenChange={(open) => { if (!open) cancel() }}>
      <DialogContent showCloseButton={false} className="data-[state=open]:duration-[420ms] data-[state=open]:ease-[cubic-bezier(.35,.1,.15,1)] sm:max-w-md">
        <DialogHeader><DialogTitle className="leading-snug break-all">{t(asks ? 'unlockTitle' : 'limitsTitle', { name: which?.name ?? '' })}</DialogTitle><DialogDescription className="break-keep">{t(asks ? 'unlockText' : 'limitsText')}</DialogDescription></DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            setBusy(true)
            which?.answer(asks ? password : '')
          }}
        >
          {asks && (
            <motion.div key={which?.wrong && !busy ? 'wrong' : 'asks'} initial={false} animate={which?.wrong && !busy ? { x: [0, -7, 6, -4, 2, 0] } : { x: 0 }} transition={{ duration: 0.36 }}>
              <Password label={t('password')} autoFocus value={password} aria-invalid={!!which?.wrong && !busy} onChange={(e) => setPassword(e.target.value)} />
              <Alert when={!!which?.wrong && !busy}>{t('passwordWrong')}</Alert>
            </motion.div>
          )}
          <DialogFooter><Button type="button" variant="outline" onClick={cancel}>{t('cancel')}</Button><Button disabled={busy || (asks && !password)} autoFocus={!asks}>{t(asks ? 'unlockOpen' : 'limitsOpen')}</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** A copy of a document with a lock, a certificate's signature, or both. What's entered is used here and kept nowhere. */
export function ProtectDialog({ doc, onClose }: { doc: OpenDocument | null; onClose: () => void }) {
  const [last, setLast] = useState(doc), which = doc ?? last
  if (doc && doc !== last) setLast(doc)
  return (
    <Dialog open={!!doc} onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent showCloseButton={false} aria-describedby={undefined} className="max-h-[94vh] overflow-y-auto [scrollbar-width:none] sm:max-w-md">
        <DialogHeader><DialogTitle>{t('protect')}</DialogTitle></DialogHeader>
        {which && <ProtectForm key={which.id} doc={which} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

const LIMITS = ['printing', 'copying', 'changing'] as const
const ALGORITHMS: { value: Lock['algorithm']; label: string }[] = [{ value: 'AES-256', label: 'AES-256' }, { value: 'AES-128', label: 'AES-128' }, { value: 'ML-KEM', label: 'ML-KEM-1024 + AES-256' }]
const About = () => (
  <div className="flex flex-col gap-2.5 leading-relaxed break-keep">
    <h3 className="flex items-center gap-1.5 font-semibold"><QIcon className="text-primary size-4" /> {t('qrc')}</h3>
    <p className="text-muted-foreground text-xs">{t('qrcText')}</p>
    <dl className="flex flex-col gap-2 text-xs">{(['kem', 'dsa', 'slh', 'kpqc'] as const).map((k) => <div key={k}><dt className="font-medium">{t(`qrc_${k}`)}</dt><dd className="text-muted-foreground">{t(`qrc_${k}Text`)}</dd></div>)}</dl>
    <p className="bg-muted rounded-md p-2.5 text-xs">{t('qrcHonest')}</p>
  </div>
)

function ProtectForm({ doc, onClose }: { doc: OpenDocument; onClose: () => void }) {
  const [locks, setLocks] = useState(true), [algorithm, setAlgorithm] = useState<Lock['algorithm']>('AES-256'), [open, setOpen] = useState(''), [again, setAgain] = useState(''), [may, setMay] = useState({ printing: true, copying: true, changing: true }), [owner, setOwner] = useState('')
  const [signs, setSigns] = useState(false), [file, setFile] = useState<File | null>(null), [password, setPassword] = useState(''), [reason, setReason] = useState(''), [wrong, setWrong] = useState<'password' | 'key' | null>(null)
  const [busy, setBusy] = useState(false), [warned, setWarned] = useState(false), picker = useRef<HTMLInputElement>(null)
  const post = algorithm === 'ML-KEM', limited = !post && LIMITS.some((l) => !may[l]), differs = !!again && again !== open, odd = algorithm === 'AES-128' && /[^\x20-\x7e]/.test(open + (limited ? owner : '')) // (that takes no others in a password)
  const lockReady = (open ? again === open : limited) && (!limited || (!!owner && owner !== open)) && !odd, ready = (locks || signs) && (!locks || lockReady) && (!signs || !!file)
  async function save() {
    setWarned(false)
    setBusy(true)
    try {
      const name = await saveProtected(doc, locks ? { algorithm, open, owner: limited ? owner : '', may } : null, signs && file ? { file, password, reason: reason.trim() } : null)
      if (!name) return
      if (!NO_EXTENSIONS) toast.success(t('saved', { name })) // (a phone's browser tells of the download itself)
      onClose()
    } catch (e) {
      const about = /certificate password/.test(String(e)) ? 'password' : /certificate without/.test(String(e)) ? 'key' : null
      setWrong(about)
      if (about) return
      console.error(e)
      toast.error(t('saveFailed', { name: doc.name }))
    } finally {
      setBusy(false)
    }
  }
  const section = (on: boolean, set: (on: boolean) => void, name: string, children: ReactNode) => (
    <section className="rounded-lg border px-4 py-3">
      <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium"><Checkbox checked={on} onCheckedChange={(to) => set(to === true)} /> {name}</label>
      <Grows when={on}><div className="flex flex-col gap-4 pt-3 pb-1">{children}</div></Grows>
    </section>
  )
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (!ready || busy) return
        if (locks && post && !warned) setWarned(true)
        else void save()
      }}
    >
      {section(locks, setLocks, t('protectLock'), (
        <>
          <div className="flex items-center justify-between gap-3 text-sm">
            <span className="text-muted-foreground">{t('lockAlgorithm')}</span>
            <ChoiceMenu label={t('lockAlgorithm')} value={algorithm} onChange={setAlgorithm} options={ALGORITHMS.map((a) => (a.value === 'ML-KEM' ? { ...a, aside: { icon: QIcon, label: t('qrc'), content: <About /> } } : a))}>
              <Button type="button" variant="outline" size="sm" aria-label={`${t('lockAlgorithm')}: ${algorithm}`}><Widest text={ALGORITHMS.find((a) => a.value === algorithm)!.label} of={ALGORITHMS.map((a) => a.label)} /> <ChevronDown /></Button>
            </ChoiceMenu>
          </div>
          <div><Password label={t('lockOpen')} autoFocus value={open} aria-invalid={odd} onChange={(e) => setOpen(e.target.value)} /><Alert when={odd}>{t('lockPlain')}</Alert></div>
          <div><Password label={t('lockAgain')} value={again} aria-invalid={differs} disabled={!open} onChange={(e) => setAgain(e.target.value)} /><Alert when={differs}>{t('lockDiffers')}</Alert></div>
          <Grows when={!post} gap={16}>
            <fieldset className="flex flex-col gap-2 text-sm">
              <legend className="text-muted-foreground mb-2">{t('lockMay')}</legend>
              {LIMITS.map((l) => <label key={l} className="flex cursor-pointer items-center gap-2"><Checkbox checked={may[l]} onCheckedChange={(on) => setMay({ ...may, [l]: on === true })} /> {t(`lock_${l}`)}</label>)}
            </fieldset>
            <Grows when={limited}><div className="flex flex-col gap-2 pt-3"><Password label={t('lockOwner')} value={owner} onChange={(e) => setOwner(e.target.value)} /><p className="text-muted-foreground text-xs break-keep">{t(owner && owner === open ? 'lockSame' : 'lockOwnerText')}</p></div></Grows>
          </Grows>
        </>
      ))}
      {section(signs, setSigns, t('protectSign'), (
        <>
          <input ref={picker} type="file" hidden data-certificate accept=".p12,.pfx" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setWrong(null); e.target.value = '' }} />
          <Button type="button" variant="outline" className="justify-start" onClick={() => void chooseOne('certificate', picker.current!).then((f) => { if (f) { setFile(f); setWrong(null) } })}>{file ? <BadgeCheck className="text-primary" /> : <FileKey2 />} <span className="truncate">{file?.name ?? t('signChoose')}</span></Button>
          <div><Password label={t('signPassword')} value={password} aria-invalid={wrong === 'password'} onChange={(e) => { setPassword(e.target.value); setWrong(null) }} /><Alert when={!!wrong}>{t(wrong === 'key' ? 'signNoKey' : 'signWrong')}</Alert></div>
          <label className="flex flex-col gap-1.5 text-sm"><span className="text-muted-foreground">{t('signReason')}</span><Input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} /></label>
          <p className="text-muted-foreground text-xs break-keep">{t('signText')}</p>
        </>
      ))}
      <Grows when={warned} gap={12}><p role="alert" className="flex items-start gap-2 rounded-md bg-[light-dark(#fdf0dc,#3a2c14)] p-3 text-sm break-keep"><TriangleAlert className="mt-0.5 size-4 shrink-0 text-[light-dark(#a35405,#f5b458)]" /> {t('qrcWarning')}</p></Grows>
      <DialogFooter><Button type="button" variant="outline" onClick={onClose}>{t('cancel')}</Button><Button disabled={!ready || busy}>{t(warned ? 'qrcSave' : 'protectSave')}</Button></DialogFooter>
    </form>
  )
}

/** Before a document with signatures is saved changed: they're void then */
export function BreaksDialog({ docs, onCancel, onSave }: { docs: OpenDocument[] | null; onCancel: () => void; onSave: (docs: OpenDocument[]) => void }) {
  const [last, setLast] = useState(docs), which = docs ?? last
  if (docs && docs !== last) setLast(docs)
  return (
    <Dialog open={!!docs} onOpenChange={(open) => { if (!open) onCancel() }}>
      <DialogContent showCloseButton={false} className="sm:max-w-md">
        <DialogHeader><DialogTitle className="leading-snug">{t('breaksTitle')}</DialogTitle><DialogDescription className="break-keep">{t('breaksText', { name: which?.map((d) => d.name).join(', ') ?? '' })}</DialogDescription></DialogHeader>
        <DialogFooter><Button variant="outline" autoFocus onClick={onCancel}>{t('cancel')}</Button><Button onClick={() => which && onSave(which)}>{t('breaksSave')}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

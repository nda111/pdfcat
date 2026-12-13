import { Button } from '@corecat/ui/components/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@corecat/ui/components/dialog'
import { cn } from 'cn'
import { BadgeCheck, BadgeHelp, BadgeX, Copy, Eraser } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { isDirty, type Info, type OpenDocument } from './documents'
import { t } from './i18n'
import { sayBytes, sayDate, sheetsOf, toldAbout, type Told } from './pdf/properties'
import { getSource } from './pdf/source'

const FIELDS = ['title', 'author', 'subject', 'keywords'] as const
type Fields = Record<(typeof FIELDS)[number], string>

/** What's told about a document; what's written by people can be changed, and all of it taken out */
export function PropertiesDialog({ doc, point, onClose, onChange }: { doc: OpenDocument | null; /** pointed out, and ready to be changed */ point?: (typeof FIELDS)[number]; onClose: () => void; onChange: (info: Info) => void }) {
  const [last, setLast] = useState(doc), which = doc ?? last
  if (doc && doc !== last) setLast(doc)
  if (!which) return null
  return (
    <Dialog open={!!doc} onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent showCloseButton={false} aria-describedby={undefined} className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><DialogTitle>{t('properties')}</DialogTitle></DialogHeader>
        <Form key={which.id} point={point} doc={which} onClose={onClose} onChange={onChange} />
      </DialogContent>
    </Dialog>
  )
}

function Form({ doc, point, onClose, onChange }: { doc: OpenDocument; point?: (typeof FIELDS)[number]; onClose: () => void; onChange: (info: Info) => void }) {
  const [told, setTold] = useState<Told | null>(null), [fields, setFields] = useState<Fields | null>(null), [bare, setBare] = useState(false)
  useEffect(() => {
    let gone = false
    toldAbout(doc).then((all) => {
      if (gone) return
      setTold(all)
      setFields({ title: all.title, author: all.author, subject: all.subject, keywords: all.keywords })
    }, console.error)
    return () => { gone = true }
  }, [doc])
  const pointed = useRef<HTMLTextAreaElement>(null), ready = !!fields
  useEffect(() => { if (ready) pointed.current?.focus() }, [ready, point])
  const sheets = sheetsOf(doc.pages), [sheet, ...others] = sheets
  const size = (s: (typeof sheets)[number]) => `${s.width} × ${s.height} ${s.unit} (${[s.name, t(s.wide ? 'landscape' : 'portrait')].filter(Boolean).join(', ')})`
  const { lock, signatures: had = [] } = getSource(doc.baseId) ?? {}, signatures = doc.original ? had : [] // (one made of others has none)
  const bytes = doc.savedSize ?? (doc.original && doc.saved ? getSource(doc.baseId)!.blob.size : null)
  const changed = told && fields ? FIELDS.filter((f) => fields[f].trim() !== told[f]) : [], gone = bare && told && (told.creator || told.producer || told.created || told.modified)
  const programs = told && !bare ? told : null, empty = !fields || (!FIELDS.some((f) => fields[f]) && !programs?.creator && !programs?.producer && !programs?.created && !programs?.modified)
  const row = (label: string, value: string, more?: { note?: string; title?: string; /** if that's not all of it */ copied?: string }) => (
    <Row key={label} label={label} copied={more?.copied ?? value}>
      <span className={cn('block min-w-0 flex-1 px-2 py-1 break-words select-text', !value && 'text-muted-foreground')} title={more?.title}>{value || '-'}{more?.note && <span className="text-muted-foreground"> · {more.note}</span>}</span>
    </Row>
  )
  return (
    <form
      className="flex min-w-0 flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (fields && (changed.length || gone)) onChange({ ...doc.info, ...Object.fromEntries(changed.map((f) => [f, fields[f].trim()])), ...(gone && { bare: true }) })
        onClose()
      }}
    >
      <dl className="flex flex-col gap-3 text-sm">
        <div>
          {row(t('propName'), doc.name)}
          {row(t('propSize'), bytes === null ? '' : sayBytes(bytes), { note: bytes === null ? t('propNoFile') : isDirty(doc) ? t('propWillChange') : undefined })}
        </div>
        <div className="border-t pt-3">
          {FIELDS.map((f) => (
            <Row key={f} label={t(`prop_${f}`)} copied={fields?.[f] ?? ''}>
              {/* (as high as what's in it) */}
              <textarea
                ref={f === point ? pointed : undefined} data-pointed={f === point || undefined} rows={1} aria-label={t(`prop_${f}`)} value={fields?.[f] ?? ''} placeholder="-" spellCheck={false} disabled={!fields} onChange={(e) => setFields({ ...fields!, [f]: e.target.value.replace(/\n/g, ' ') })}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form!.requestSubmit() } }}
                className="data-pointed:border-primary/70 data-pointed:bg-primary/10 hover:border-input focus-visible:border-ring focus-visible:ring-ring/40 placeholder:text-muted-foreground field-sizing-content min-w-0 flex-1 resize-none rounded-md border border-transparent bg-transparent px-[7px] py-[3px] transition-[border-color,box-shadow] duration-200 outline-none focus-visible:ring-3"
              />
            </Row>
          ))}
          {row(t('propCreated'), sayDate(programs?.created ?? null))}
          {row(t('propModified'), sayDate(programs?.modified ?? null))}
        </div>
        <div className="border-t pt-3">
          {row(t('propCreator'), programs?.creator ?? '')}
          {row(t('propProducer'), programs?.producer ?? '')}
          {row(t('propVersion'), told?.version ?? '')}
          {row(t('propPages'), String(doc.pages.length))}
          {row(t('propPageSize'), sheet ? size(sheet) : '', others.length ? { note: t('propOthers', { n: String(others.length) }), title: sheets.map((s) => `${size(s)}: ${s.pages}`).join('\n') } : undefined)}
          {row(t('propWeb'), told ? t(told.linear ? 'yes' : 'no') : '')}
          {row(t('propLock'), lock ? t(lock.opens ? 'propLockWas' : 'propLockLimits', { algorithm: lock.algorithm }) : t('propLockNone'), { copied: lock?.algorithm })}
        </div>
        {signatures.length > 0 && (
          <div data-signatures className="flex flex-col gap-2 border-t pt-3">
            <dt className="text-muted-foreground">{t('propSigned')}</dt>
            {signatures.map((x, i) => {
              const Icon = x.intact ? BadgeCheck : x.intact === false ? BadgeX : BadgeHelp
              return (
                <dd key={i} data-intact={String(x.intact)} className="bg-muted flex items-start gap-2.5 rounded-md p-3">
                  <Icon className={cn('mt-0.5 size-4 shrink-0', x.intact ? 'text-[light-dark(#1e7b45,#6fce95)]' : x.intact === false ? 'text-destructive' : 'text-muted-foreground')} />
                  <div className="min-w-0 leading-relaxed select-text">
                    <p className="font-medium break-words">{x.name || '-'} <span className="text-muted-foreground font-normal">({x.self ? t('signSelf') : t('signBy', { name: x.issuer || '-' })})</span></p>
                    <p className={cn('text-xs', x.intact === false ? 'text-destructive font-medium' : 'text-muted-foreground')}>{[t(x.intact ? 'signIntact' : x.intact === false ? 'signChanged' : 'signUnknown'), x.time && sayDate(new Date(x.time))].filter(Boolean).join(' · ')}</p>
                    {!x.whole && i === signatures.length - 1 && <p className="text-xs">{t('signMore')}</p>}
                  </div>
                </dd>
              )
            })}
            <dd className="text-muted-foreground text-xs leading-relaxed break-keep">{(doc.pages !== doc.original || doc.info) && <span className="text-foreground">{t('signVoid')} </span>}{t('signNotWho')}</dd>
          </div>
        )}
      </dl>
      <DialogFooter>
        <Button
          type="button" variant="ghost" className="text-muted-foreground mr-auto" title={t('propClearText')} disabled={empty}
          onClick={() => {
            setFields({ title: '', author: '', subject: '', keywords: '' })
            setBare(true)
          }}
        >
          <Eraser /> {t('propClear')}
        </Button>
        <Button type="button" variant="outline" onClick={onClose}>{t(changed.length || gone ? 'cancel' : 'refClose')}</Button>
        <Button disabled={!changed.length && !gone}>{t('cropApply')}</Button>
      </DialogFooter>
    </form>
  )
}

function Row({ label, copied, children }: { label: string; copied: string; children: ReactNode }) {
  return (
    <div className="group/row grid grid-cols-[8.5rem_1fr] items-start gap-x-2">
      <dt className="text-muted-foreground py-1">{label}</dt>
      <dd className="flex min-w-0 items-start">
        {children}
        <Button
          type="button" variant="ghost" size="icon-xs" tabIndex={-1} aria-label={`${t('propCopy')}: ${label}`} title={t('propCopy')} className={cn('text-muted-foreground mt-0.5 opacity-0 transition-opacity duration-200 group-hover/row:opacity-100', !copied && 'invisible')}
          onClick={() => void navigator.clipboard.writeText(copied).then(() => toast.success(t('copied')), () => toast.error(t('copyFailed')))}
        >
          <Copy />
        </Button>
      </dd>
    </div>
  )
}

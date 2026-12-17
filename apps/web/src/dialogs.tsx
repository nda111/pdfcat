import { Button } from '@corecat/ui/components/button'
import { Checkbox } from '@corecat/ui/components/checkbox'
import { CopyBox } from '@corecat/ui/components/copy-box'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@corecat/ui/components/dialog'
import { Grows } from '@corecat/ui/components/grows'
import { Input } from '@corecat/ui/components/input'
import { Radio } from '@corecat/ui/components/radio'
import { Spinner } from '@corecat/ui/components/spinner'
import { Ordered } from './Ordered'
import { cn } from 'cn'
import { Archive, FileImage, FileText, ImagePlus, Images, Plus, Spline, X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { toast } from 'sonner'
import type { OpenDocument } from './documents'
import type { SaveHow } from './SaveButton'
import { openAddress } from './address'
import { t } from './i18n'
import { isQr, type Code } from './pdf/codes'
import type { ImageLayout } from './pdf/images'
import { DocxIcon, HtmlIcon, MarkdownIcon, PptxIcon, XlsxIcon } from './icons'
import type { Export, ImageType, Picked } from './pdf/save'
import { formatRanges, parseRanges } from './ranges'
import type { Edges, Tone } from './scan/flatten'
import { ScanEditor, ScanThumb } from './scan/ScanEditor'

type FrameProps = { open: boolean; title: string; text?: string; /** as wide as what's in it (long names, say), from a third to two thirds of the window */ stretches?: boolean; onClose: () => void; children: ReactNode }

function Frame({ open, title, text, stretches, onClose, children }: FrameProps) {
  return (
    <Dialog open={open} onOpenChange={(now) => { if (!now) onClose() }}>
      <DialogContent showCloseButton={false} className={cn(stretches && 'w-fit min-w-[92vw] grid-cols-[minmax(0,1fr)] sm:max-w-[64vw] sm:min-w-[60vw] lg:min-w-[36vw]')} {...(text ? {} : { 'aria-describedby': undefined })}>
        <DialogHeader>
          <DialogTitle className="leading-snug break-all">{title}</DialogTitle>
          {text && <DialogDescription>{text}</DialogDescription>}
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  )
}

/** Keeps the last one there was: a dialog fading out still says what it said */
function useLast<T>(value: T | null) {
  const [last, setLast] = useState(value)
  if (value && value !== last) setLast(value)
  return value ?? last
}

type CloseProps = { docs: OpenDocument[] | null; saving: boolean; onCancel: () => void; onDiscard: (docs: OpenDocument[]) => void; /** dbcat's there, for some that aren't in it yet */ toDrive: boolean; onSave: (docs: OpenDocument[], how: SaveHow) => void }

/** Closing documents with changes not saved */
export function CloseDialog({ docs, saving, onCancel, onDiscard, toDrive, onSave }: CloseProps) {
  const which = useLast(docs)
  if (!which?.length) return null
  const title = which.length > 1 ? t('closeManyTitle', { n: String(which.length) }) : t('closeTitle', { name: which[0]!.name })
  return (
    <Frame open={!!docs} title={title} text={t('closeText')} onClose={onCancel}>
      {which.length > 1 && <ul className="text-muted-foreground max-h-40 list-inside list-disc overflow-y-auto text-sm">{which.map((d) => <li key={d.id} className="truncate">{d.name}</li>)}</ul>}
      <DialogFooter>
        <Button variant="outline" onClick={onCancel}>{t('cancel')}</Button>
        <Button variant="outline" onClick={() => onDiscard(which)}>{t('discard')}</Button>
        {toDrive && <Button variant="outline" disabled={saving} onClick={() => onSave(which, 'drive')}>{t('driveSave')}</Button>}
        <Button disabled={saving} onClick={() => onSave(which, 'place')}>{saving && <Spinner className="size-4 text-current" />}{t('save')}</Button>
      </DialogFooter>
    </Frame>
  )
}

const MOST = 200 // (parts: more would only bury the list)

/** Splitting a document: into parts of so many pages, before each page selected, or as typed */
export function SplitDialog({ doc, picked, onClose, onSplit }: { doc: OpenDocument | null; picked: ReadonlySet<string>; onClose: () => void; onSplit: (doc: OpenDocument, parts: number[][]) => void }) {
  const which = useLast(doc)
  if (!which) return null
  return (
    <Frame open={!!doc} title={t('splitTitle', { name: which.name })} text={t('splitText')} onClose={onClose}>
      <SplitForm doc={which} picked={picked} onClose={onClose} onSplit={(parts) => onSplit(which, parts)} />
    </Frame>
  )
}

function SplitForm({ doc, picked, onClose, onSplit }: { doc: OpenDocument; picked: ReadonlySet<string>; onClose: () => void; onSplit: (parts: number[][]) => void }) {
  const count = doc.pages.length
  const starts = doc.pages.flatMap((p, i) => (i > 0 && picked.has(p.id) ? [i] : []))
  const [way, setWay] = useState<'every' | 'selected' | 'ranges'>(starts.length ? 'selected' : 'every')
  const [every, setEvery] = useState('1')
  const [ranges, setRanges] = useState(`1-${Math.ceil(count / 2)}, ${Math.ceil(count / 2) + 1}-`)

  const cut = (at: number[]) => [0, ...at].map((from, i) => Array.from({ length: (at[i] ?? count) - from }, (_, n) => from + n + 1))
  const size = /^\d+$/.test(every.trim()) ? Number(every) : 0
  const parts = way === 'selected' ? cut(starts)
    : way === 'ranges' ? parseRanges(ranges, count)
    : size > 0 && size < count ? cut(Array.from({ length: Math.ceil(count / size) - 1 }, (_, i) => (i + 1) * size)) : null
  const tooMany = !!parts && parts.length > MOST

  const option = (value: typeof way, label: string, field?: ReactNode, disabled = false) => (
    <div className="flex h-9 items-center gap-3">
      <Radio name="way" checked={way === value} disabled={disabled} onChange={() => setWay(value)}>{label}</Radio>
      {field}
    </div>
  )
  return (
    <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (parts && !tooMany) onSplit(parts) }}>
      <div className="flex flex-col gap-1">
        {option('every', t('splitEvery'), <Input aria-label={t('splitEvery')} inputMode="numeric" value={every} onFocus={() => setWay('every')} onChange={(e) => setEvery(e.target.value)} className="w-20" />)}
        {option('selected', t('splitSelected'), undefined, !starts.length)}
        {option('ranges', t('splitRanges'), <Input aria-label={t('splitRanges')} value={ranges} placeholder="1-3, 4-" onFocus={() => setWay('ranges')} onChange={(e) => setRanges(e.target.value)} className="flex-1" />)}
      </div>
      <p aria-live="polite" className="text-muted-foreground line-clamp-3 min-h-10 text-sm">
        {!parts ? t('splitWrong', { n: String(count) }) : tooMany ? t('splitTooMany', { n: String(MOST) })
          : `${t('splitInto', { n: String(parts.length) })}: ${parts.map(formatRanges).join(' / ')}`}
      </p>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>{t('cancel')}</Button>
        <Button disabled={!parts || tooMany}>{t('split')}</Button>
      </DialogFooter>
    </form>
  )
}

type MergeProps = { open: boolean; docs: OpenDocument[]; shown: ReadonlySet<string>; onClose: () => void; onMerge: (docs: OpenDocument[], name: string) => void }

/** Merging documents into a new one: which, and in what order */
export function MergeDialog({ open, docs, shown, onClose, onMerge }: MergeProps) {
  return (
    <Frame open={open} stretches title={t('merge')} text={t('mergeText')} onClose={onClose}>
      <MergeForm docs={docs} shown={shown} onClose={onClose} onMerge={onMerge} />
    </Frame>
  )
}

function MergeForm({ docs, shown, onClose, onMerge }: Omit<MergeProps, 'open'>) {
  const [order, setOrder] = useState(docs)
  // (several shown together are the ones meant; else all those opened, not the parts made of them)
  const [chosen, setChosen] = useState(() => {
    const together = docs.filter((d) => shown.has(d.id))
    return new Set((together.length > 1 ? together : docs.filter((d) => !d.parentId)).map((d) => d.id))
  })
  const [name, setName] = useState(t('merged'))
  const merging = order.filter((d) => chosen.has(d.id))
  return (
    <form className="flex min-w-0 flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (merging.length > 1 && name.trim()) onMerge(merging, name.trim()) }}>
      <Ordered items={order} keyOf={(doc) => doc.id} onChange={setOrder} label={t('merge')} className="max-h-72">
        {(doc) => (
          <span title={t('reorder', { name: doc.name })} className="flex min-w-0 flex-1 items-center gap-2 py-1">
            <Checkbox
              aria-label={doc.name} checked={chosen.has(doc.id)}
              onCheckedChange={(on) => setChosen(new Set(on ? [...chosen, doc.id] : [...chosen].filter((id) => id !== doc.id)))}
            />
            <span className={cn('truncate transition-opacity duration-200', !chosen.has(doc.id) && 'opacity-50')}>{doc.name}</span>
            <span className="text-muted-foreground ml-auto shrink-0 text-xs">{t('pageCount', { n: String(doc.pages.length) })}</span>
          </span>
        )}
      </Ordered>
      <label className="flex items-center gap-3">
        <span className="shrink-0">{t('name')}</span>
        <Input value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>{t('cancel')}</Button>
        <Button disabled={merging.length < 2 || !name.trim()}>{t('mergeDo', { n: String(merging.length) })}</Button>
      </DialogFooter>
    </form>
  )
}

/** A choice of one of a few, in words */
function Choice<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string; disabled?: boolean }[]; onChange: (value: T) => void }) {
  return (
    <fieldset className="flex items-center gap-4">
      <legend className="float-left w-24 shrink-0">{label}</legend>
      {options.map((o) => (
        <Radio key={o.value} name={label} checked={o.value === value} disabled={o.disabled} onChange={() => onChange(o.value)}>{o.label}</Radio>
      ))}
    </fieldset>
  )
}

export type PickedImage = { id: string; file: File; /** a photo of a sheet: where that is, set by hand */ edges?: Edges }

type ImagesProps = {
  images: PickedImage[] | null
  /** images are being dragged over the page: dropped, they're added */
  over: boolean
  onChange: (images: PickedImage[]) => void
  onAdd: () => void
  onClose: () => void
  onMake: (images: PickedImage[], layout: ImageLayout, ocr: boolean, /** they're photos of sheets, to be laid flat */ scan: Tone | null) => void
}

/** Making a PDF of images: in what order, and on what pages */
export function ImagesDialog({ images, over, onChange, onAdd, onClose, onMake }: ImagesProps) {
  const which = useLast(images)
  const [layout, setLayout] = useState<ImageLayout>({ paper: 'image', margin: 0 })
  const [ocr, setOcr] = useState(false), [scan, setScan] = useState(false), [tone, setTone] = useState<Tone>('color'), [adjusting, setAdjusting] = useState<string | null>(null), now = which?.find((i) => i.id === adjusting)
  if (!which) return null
  if (now) return (
    <Frame open={!!images} stretches title={t('scanAdjust')} onClose={() => setAdjusting(null)}>
      <ScanEditor file={now.file} edges={now.edges} tone={tone} onBack={() => setAdjusting(null)} onDone={(edges) => { onChange(which.map((i) => (i.id === now.id ? { ...i, edges } : i))); setAdjusting(null) }} />
    </Frame>
  )
  return (
    <Frame open={!!images} stretches title={t('imagesToPdf')} text={t('imagesText')} onClose={onClose}>
      <form className="flex min-w-0 flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (which.length) onMake(which, layout, ocr, scan ? tone : null) }}>
        <div className="relative">
        {which.length > 0 && (
          <Ordered items={which} keyOf={(i) => i.id} onChange={onChange} label={t('imagesToPdf')} className="max-h-80">
            {({ id, file, edges }) => (
              <>
                {scan ? <ScanThumb file={file} edges={edges} tone={tone} /> : <Thumb file={file} />}
                <span className="min-w-0 flex-1 truncate">{file.name}</span>
                {scan && <Button type="button" variant="ghost" size="xs" aria-label={`${t('scanAdjustShort')}: ${file.name}`} onClick={() => setAdjusting(id)}><Spline /> {t('scanAdjustShort')}</Button>}
                <Button type="button" variant="ghost" size="icon-xs" className="text-muted-foreground hover:bg-primary/15 hover:text-primary dark:hover:bg-primary/25" aria-label={t('removeItem', { name: file.name })} onClick={() => onChange(which.filter((i) => i.id !== id))}><X /></Button>
              </>
            )}
          </Ordered>
        )}
        {!which.length && <div className="h-24" />}
        <AnimatePresence>
          {over && (
            <motion.div
              data-drop-images initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="border-primary bg-background/85 text-primary absolute inset-0 z-10 grid place-items-center rounded-md border-2 border-dashed"
            >
              <motion.span initial={{ scale: 0.9 }} animate={{ scale: 1 }} className="flex items-center gap-2 font-medium"><ImagePlus className="size-5" /> {t('dropImages')}</motion.span>
            </motion.div>
          )}
        </AnimatePresence>
        </div>
        <Button type="button" variant="outline" size="sm" className="self-start" onClick={onAdd}><Plus /> {t('addImages')}</Button>
        <div>
          <label className="flex cursor-pointer items-center gap-2 leading-4"><Checkbox checked={scan} onCheckedChange={(on) => setScan(on === true)} /> <span>{t('scan')}</span></label>
          <Grows when={scan}><div className="flex flex-col gap-2 pt-3 pl-6"><p className="text-muted-foreground text-xs break-keep">{t('scanText')}</p><Choice label={t('scanTone')} value={tone} onChange={setTone} options={[{ value: 'color', label: t('scanColor') }, { value: 'gray', label: t('scanGray') }, { value: 'photo', label: t('scanPhoto') }]} /></div></Grows>
        </div>
        <Choice label={t('paper')} value={layout.paper} onChange={(paper) => setLayout({ ...layout, paper })} options={[{ value: 'image', label: t('paperImage') }, { value: 'a4', label: t('paperA4') }]} />
        <Choice label={t('margin')} value={layout.margin} onChange={(margin) => setLayout({ ...layout, margin })} options={[{ value: 0, label: t('marginNone') }, { value: 10, label: t('marginSmall') }, { value: 20, label: t('marginBig') }]} />
        <label className="flex cursor-pointer items-center gap-2 leading-4">
          <Checkbox checked={ocr} onCheckedChange={(on) => setOcr(on === true)} /> <span>{t('ocr')}</span>
        </label>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>{t('cancel')}</Button>
          <Button disabled={!which.length}>{t('imagesDo', { n: String(which.length) })}</Button>
        </DialogFooter>
      </form>
    </Frame>
  )
}

function Thumb({ file }: { file: File }) {
  const image = useRef<HTMLImageElement>(null)
  useEffect(() => {
    const url = URL.createObjectURL(file)
    image.current!.src = url
    return () => URL.revokeObjectURL(url)
  }, [file])
  return <img ref={image} alt="" draggable={false} className="my-1 size-10 shrink-0 rounded-sm bg-white object-contain ring-1 ring-black/10" />
}

type Tile<T extends string> = { value: T; label: string; icon: ComponentType<{ className?: string }> }

/** Formats to choose from, with their own marks */
function Tiles<T extends string>({ label, tiles, value, onChoose }: { label: string; tiles: Tile<T>[]; value?: T; onChoose: (value: T) => void }) {
  return (
    <div role="group" aria-label={label} className="grid grid-cols-3 gap-2">
      {tiles.map(({ value: each, label: name, icon: Icon }) => (
        <button
          key={each} type="button" aria-pressed={value === undefined ? undefined : value === each} onClick={() => onChoose(each)}
          className={cn(
            'ease-out-soft flex flex-col items-center gap-2 rounded-lg border px-3 py-4 transition-[color,background-color,border-color,box-shadow] duration-200 outline-none',
            value === each ? 'border-primary bg-selected text-primary' : 'bg-card text-muted-foreground hover:border-primary/50 hover:text-foreground',
          )}
        >
          <Icon className="size-6" /> <span className="text-xs font-medium">{name}</span>
        </button>
      ))}
    </div>
  )
}

type ExportProps = {
  /** the documents shown, and the pages picked of them */
  docs: OpenDocument[] | null
  picked: ReadonlySet<string>
  onClose: () => void
  onExport: (what: Export) => void
}

/** Exporting pages: which, as what, and how */
export function ExportDialog({ docs, picked, onClose, onExport }: ExportProps) {
  const which = useLast(docs)
  if (!which) return null
  return (
    <Frame open={!!docs} title={t('exportAs')} onClose={onClose}>
      <ExportForm docs={which} picked={picked} onClose={onClose} onExport={onExport} />
    </Frame>
  )
}

function ExportForm({ docs, picked, onClose, onExport }: Omit<ExportProps, 'docs'> & { docs: OpenDocument[] }) {
  const [only, setOnly] = useState<'all' | 'picked'>(picked.size ? 'picked' : 'all')
  const [as, setAs] = useState<Export['as']>('image/png')
  const [dpi, setDpi] = useState(150)
  const [editable, setEditable] = useState(true), [tables, setTables] = useState(true)
  const image = as === 'image/png' || as === 'image/jpeg'
  const from: Picked = docs
    .map((doc) => ({ doc, pages: doc.pages.map((page, i) => ({ page, number: i + 1 })).filter(({ page }) => only === 'all' || picked.has(page.id)) }))
    .filter((f) => f.pages.length)
  const all = docs.reduce((sum, d) => sum + d.pages.length, 0)
  const submit = () => {
    if (!from.length) return
    onExport(image ? { as: as as ImageType, dpi, from } : as === 'pptx' ? { as, editable, tables, from } : as === 'docx' ? { as, tables, from } : { as: as as Exclude<Export['as'], ImageType | 'pptx' | 'docx'>, from })
  }
  // (with whole pages as pictures, tables are too)
  const without = as === 'pptx' && !editable
  const tableChoice = (
    <label className={cn('flex cursor-pointer items-center gap-2 leading-4 transition-opacity duration-200', without && 'pointer-events-none opacity-50')}>
      <Checkbox checked={!tables || without} disabled={without} onCheckedChange={(on) => setTables(on !== true)} /> <span>{t('exportTables')}</span>
    </label>
  )
  return (
    <form className="flex min-w-0 flex-col gap-4" onSubmit={(e) => { e.preventDefault(); submit() }}>
      <Tiles
        label={t('format')} value={as} onChoose={setAs}
        tiles={[
          { value: 'image/png', label: 'PNG', icon: FileImage }, { value: 'image/jpeg', label: 'JPG', icon: FileImage }, { value: 'text', label: t('formatText'), icon: FileText },
          { value: 'docx', label: 'Word', icon: DocxIcon }, { value: 'pptx', label: 'PowerPoint', icon: PptxIcon }, { value: 'xlsx', label: 'Excel', icon: XlsxIcon },
          { value: 'markdown', label: 'Markdown', icon: MarkdownIcon }, { value: 'html', label: 'HTML', icon: HtmlIcon }, { value: 'pdfa', label: 'PDF/A', icon: Archive },
        ]}
      />
      <Choice label={t('choosePages')} value={only} onChange={setOnly} options={[{ value: 'all', label: t('allPages', { n: String(all) }) }, { value: 'picked', label: t('selectedPages', { n: String(picked.size) }), disabled: !picked.size }]} />
      <div className="flex min-h-14 flex-col gap-2">
        {image ? (
          <>
            <Choice label={t('resolution')} value={dpi} onChange={setDpi} options={[72, 150, 300].map((value) => ({ value, label: t('dpi', { n: String(value) }) }))} />
            <p className="text-muted-foreground text-xs">{t('exportText')}</p>
          </>
        ) : as === 'pptx' ? (
          <>
            <label className="flex cursor-pointer items-center gap-2 leading-4"><Checkbox checked={editable} onCheckedChange={(on) => setEditable(on === true)} /> <span>{t('editable')}</span></label>
            {tableChoice}
            <p className="text-muted-foreground text-xs">{t('editableText')}</p>
          </>
        ) : as === 'docx' ? (
          <>
            {tableChoice}
            <p className="text-muted-foreground text-xs">{t('exportWord')}</p>
          </>
        ) : <p className="text-muted-foreground text-xs">{t(as === 'xlsx' ? 'exportCells' : as === 'pdfa' ? 'exportArchive' : 'exportLayout')}</p>}
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>{t('cancel')}</Button>
        <Button disabled={!from.length}>{t('exportDo')}</Button>
      </DialogFooter>
    </form>
  )
}

/** What's in a QR code or a barcode, to be copied (an address is followed as a link is: see LinkDialog) */
export function CodeDialog({ code, onClose }: { code: Code | null; onClose: () => void }) {
  const which = useLast(code)
  if (!which) return null
  return (
    <Frame open={!!code} title={t(isQr(which.format) ? 'codeQr' : 'codeBars')} text={isQr(which.format) ? undefined : which.format} onClose={onClose}>
      <CopyBox text={which.text} label={t('codeCopy')} done={t('copied')} onFailed={() => toast.error(t('copyFailed'))} />
      <DialogFooter><Button autoFocus onClick={onClose}>{t('closeIt')}</Button></DialogFooter>
    </Frame>
  )
}

/** Before a link in a document is followed to another site: it says where to, whatever the page says */
export function LinkDialog({ url, onClose }: { url: string | null; onClose: () => void }) {
  const which = useLast(url)
  const [followed, setFollowed] = useState<string | null>(null)
  if (!which || (!url && followed === which)) return null
  return (
    <Frame open={!!url} title={t('linkTitle')} onClose={onClose}>
      <CopyBox text={which} label={t('copyLink')} done={t('copied')} onFailed={() => toast.error(t('copyFailed'))} />
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>{t('cancel')}</Button>
        <Button autoFocus onClick={() => {
          // (gone, not fading, before the other page is in front: this one stands still from then on)
          flushSync(() => {
            setFollowed(which)
            onClose()
          })
          openAddress(which)
        }}>{t('linkOpen')}</Button>
      </DialogFooter>
    </Frame>
  )
}

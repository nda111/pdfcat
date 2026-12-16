import { ActionMenu, type MenuItem } from '@corecat/ui/components/action-menu'
import { Button } from '@corecat/ui/components/button'
import { Checkbox } from '@corecat/ui/components/checkbox'
import { Dialog, DialogContent, DialogTitle } from '@corecat/ui/components/dialog'
import { Input } from '@corecat/ui/components/input'
import { Radio } from '@corecat/ui/components/radio'
import { ScrollArea } from '@corecat/ui/components/scroll-area'
import { cn } from 'cn'
import { transitions } from '@corecat/ui/motion'
import { Copy, Download, FilePlus2, PencilLine, Play, Plus, Redo2, SquareFunction, Trash2, Undo2, Upload, X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { createDrag } from '@corecat/ui/lib/drag'
import { useList } from '@corecat/ui/lib/list'
import { useSettled } from '@corecat/ui/lib/marquee'
import { createSelection, keysOf } from '@corecat/ui/lib/selection'
import { useEffect, useRef, useState, type DragEvent } from 'react'
import { toast } from 'sonner'
import { Blocks } from './Blocks'
import type { OpenDocument } from './documents'
import { chooseFiles, isPdf } from './files'
import { t } from './i18n'
import { doing, asText, check, fromText, keepPipelines, keptPipelines, type Pipeline } from './pipeline'
import { download } from './pdf/save'
import { closeSource, LockedError, openSource } from './pdf/source'
import { useToolSteps, useUndoKeys } from './tool-steps'

// The saved pipelines' list, as every list is (corecat's useList: 52_v2_lists_rule.md): a click opens one, Ctrl and Shift pick, a box on
// its empty space picks, the keys too; dragged (or Alt+arrow), it's put in order
const lined = createSelection('pipelines'), carried = createDrag<{ ids: string[] }>()

/** `files`: those that aren't open here; `makes`: how many files come of it */
export type Run = { pipeline: Pipeline; all: Pipeline[]; documents: OpenDocument[]; files: File[]; to: 'files' | 'editor'; makes: number }
type Props = { docs: OpenDocument[] | null; shown: ReadonlySet<string>; onClose: () => void; onRun: (run: Run) => void }

/** Things to be done to documents one after another, as functions are written: put together of blocks, kept, and called with documents or files */
export function PipelineDialog({ docs, ...props }: Props) {
  const [last, setLast] = useState({ docs, n: 0 }), which = docs ?? last.docs
  if (docs && docs !== last.docs) setLast({ docs, n: last.docs && docs.length === last.docs.length ? last.n : last.n + 1 })
  return (
    <Dialog open={!!docs} onOpenChange={(open) => { if (!open) props.onClose() }}>
      <DialogContent showCloseButton={false} aria-describedby={undefined} className="flex h-[90vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(1280px,96vw)]" onPointerDownOutside={(e) => e.preventDefault()}>
        {which && <Form key={last.n} docs={which} {...props} />}
      </DialogContent>
    </Dialog>
  )
}

const n = String
type Given = { id: string; file: File; pages: number }
const fresh = (all: Pipeline[], steps: Pipeline['steps'] = []): Pipeline => { let i = all.length + 1; while (all.some((p) => p.name === t('pipelineName', { n: n(i) }))) i++; return { id: crypto.randomUUID(), name: t('pipelineName', { n: n(i) }), steps } }

function Form({ docs, shown, onClose, onRun }: Props & { docs: OpenDocument[] }) {
  const [all, setAll] = useState(() => { const kept = keptPipelines(); return kept.length ? kept : [fresh([])] }), [id, setId] = useState(all[0]!.id), now = all.find((p) => p.id === id) ?? all[0]!
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set(docs.filter((d) => shown.has(d.id)).map((d) => d.id))), [files, setFiles] = useState<Given[]>([]), [to, setTo] = useState<Run['to']>('files'), some = docs.filter((d) => chosen.has(d.id)), [over, setOver] = useState(false)
  // (each change is a step; a word typed, or a slider dragged, is one)
  const keeps = (next: Pipeline[]) => { setAll(next); keepPipelines(next) }, steps = useToolSteps(true, { all, id }, (to) => { keeps(to.all); setId(to.all.some((p) => p.id === to.id) ? to.id : to.all[0]!.id); setPicked([]) })
  const put = (next: Pipeline[], what = '') => { steps.note(what); keeps(next) }, change = (to: Partial<Pipeline>, what = '') => put(all.map((p) => (p.id === now.id ? { ...p, ...to } : p)), what && `${now.id} ${what}`)
  // (what hangs on how many are picked stays as it was while a box is drawn)
  const picked = lined.use(), settled = useSettled(picked), those = all.filter((p) => settled.has(p.id)), setPicked = (ids: Iterable<string>) => lined.set(ids)
  useEffect(() => () => lined.clear(), [])
  const order = all.map((p) => p.id)
  // (opened: where a Shift-click's range is from, as in a list of files)
  const open = (to: string) => { setId(to); lined.set(lined.get(), to) }
  // Put in order by hand (dragged, or Alt+arrow): one step each
  const list = useList({
    drag: carried, pick: lined, id: 'pipelines', keys: order, click: 'open', onOpen: open, controls: '[role=checkbox]', scroller: () => nav.current?.querySelector<HTMLElement>('[data-slot=scroll-area-viewport]') ?? null,
    payload: (ids) => ({ ids }),
    onMove: ({ ids }, to) => { const rest = all.filter((p) => !ids.includes(p.id)); put(rest.toSpliced(to.index, 0, ...ids.map((i) => all.find((p) => p.id === i)!))) },
  })
  const nav = useRef<HTMLElement>(null)
  const twinOf = (p: Pipeline) => { const twin = fromText(asText([p], [p])); if (twin) { put(all.toSpliced(all.indexOf(p) + 1, 0, { ...twin[0]!, name: `${p.name} 2`.slice(0, 60) })); setId(twin[0]!.id) } }, title = useRef<HTMLInputElement>(null)
  const menuFor = (p: Pipeline): MenuItem[][] => {
    const some = picked.has(p.id) && those.length > 1 ? those : [p], several = some.length > 1
    return [
      several ? [] : [{ label: t('rename'), icon: PencilLine, focuses: true, run: () => { setId(p.id); requestAnimationFrame(() => title.current?.select()) } }, { label: t('pipeCopy'), icon: Copy, run: () => twinOf(p) }],
      [{ label: t(several ? 'pipeExportPicked' : 'pipeExport'), icon: Download, run: () => give(some) }],
      [{ label: t(several ? 'pipeDeletePicked' : 'pipelineDelete'), icon: Trash2, shortcut: 'Delete', key: { key: 'delete' }, destructive: true, run: () => drop(some) }],
    ]
  }
  useUndoKeys(true, (which) => steps[which]() || true)
  const add = (p: Pipeline) => { put([...all, p]); setId(p.id) }, pdfs = useRef<HTMLInputElement>(null), given = useRef<HTMLInputElement>(null)
  const drop = (some: Pipeline[]) => { const left = all.filter((p) => !some.includes(p)), next = left.length ? left : [fresh([])]; put(next); if (!next.some((p) => p.id === now.id)) setId(next[0]!.id); setPicked(new Set()); toast.success(t('pipeDeleted', { n: n(some.length) })) }
  const give = (some: Pipeline[]) => download(new Blob([asText(some, all)], { type: 'application/json' }), `${some.length > 1 ? 'pdfcat' : (some[0]!.name || 'pipeline').replace(/[\\/:*?"<>|]/g, '_')}.${some.length > 1 ? 'pipelines' : 'pipeline'}.json`)

  const latest = useRef({ all, put })
  useEffect(() => { latest.current = { all, put } })
  async function take(some: File[]) {
    for (const file of some) {
      if (/\.json$/i.test(file.name)) {
        const found = fromText(await file.text())
        if (!found) { toast.error(t('pipeNotOne', { name: file.name })); continue }
        const there = latest.current.all
        latest.current.put([...there.filter((p) => p.steps.length || there.length > 1), ...found])
        setId(found[0]!.id)
        toast.success(t('pipeImported', { n: n(found.length) }))
      } else if (isPdf(file)) {
        // (only looked at now: it's opened again when it's its turn)
        try {
          const source = await openSource(file), pages = source.sizes.length
          closeSource(source.id)
          setFiles((all) => [...all, { id: crypto.randomUUID(), file, pages }])
        } catch (e) {
          if (!(e instanceof LockedError)) console.error(e)
          toast.error(t(e instanceof LockedError ? 'pipeLocked' : 'openFailed', { name: file.name }))
        }
      } else toast.error(t('notPdf', { name: file.name }))
    }
  }
  const dropped = (e: DragEvent) => { e.preventDefault(); e.stopPropagation(); setOver(false); void take([...e.dataTransfer.files]) }

  // As it would be with what's chosen: what's wrong is told here, not once it's running
  const going = [...some.map((d) => ({ name: d.name, pages: d.pages.length })), ...files.map((f) => ({ name: f.file.name, pages: f.pages }))], { at, gives, pages, errors } = check(now, going, all), ready = doing(now.steps).length > 0 && going.length > 0 && !errors
  const said = !doing(now.steps).length ? t('pipeNoSteps') : !going.length ? t('pipeNoDocuments') : errors ? t('pipeWrong', { n: n(errors) }) : t('pipeMakes', { from: n(going.length), n: n(gives), pages: n(pages) })
  const row = 'flex min-w-0 cursor-pointer items-center gap-2 px-2 py-1.5 text-sm'
  return (
    <div data-pipeline className="flex min-h-0 flex-1 flex-col" onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); e.stopPropagation(); setOver(true) } }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false) }} onDrop={dropped}>
      <header className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
        <DialogTitle className="text-base">{t('pipeline')}</DialogTitle>
        <Input ref={title} aria-label={t('name')} value={now.name} maxLength={60} className="ml-4 h-8 max-w-72" onChange={(e) => change({ name: e.target.value }, 'name')} />
        <Button variant="ghost" size="icon-sm" aria-label={t('pipeCopy')} title={t('pipeCopy')} onClick={() => twinOf(now)}><Copy /></Button>
        <Button variant="ghost" size="icon-sm" aria-label={t('pipeExport')} title={t('pipeExport')} onClick={() => give([now])}><Download /></Button>
        <Button variant="ghost" size="icon-sm" aria-label={t('pipelineDelete')} title={t('pipelineDelete')} onClick={() => drop([now])}><Trash2 /></Button>
        <span className="ml-auto flex">
          <Button variant="ghost" size="icon-sm" aria-label={t('undo')} title={`${t('undo')} (Ctrl+Z)`} disabled={!steps.count()} onClick={() => steps.undo()}><Undo2 /></Button>
          <Button variant="ghost" size="icon-sm" aria-label={t('redo')} title={`${t('redo')} (Ctrl+Shift+Z)`} disabled={!steps.ahead()} onClick={() => steps.redo()}><Redo2 /></Button>
        </span>
        <Button variant="ghost" size="icon-sm" aria-label={t('closeIt')} title={t('closeIt')} onClick={onClose}><X /></Button>
      </header>
      <div className="flex min-h-0 flex-1">
        <nav ref={nav} aria-label={t('pipelineOthers')} className="bg-muted/50 flex w-44 shrink-0 flex-col border-r">
          <ScrollArea slim className="flex-1">
            <div {...list.props} aria-label={t('pipelineOthers')} className="flex flex-col gap-0.5 p-2 outline-none" onKeyDown={(e) => {
              // (Delete: those picked, or the one the keys are at)
              if (e.key === 'Delete') { const at = lined.cursor(), some = those.length ? those : all.filter((p) => p.id === at); if (some.length) { e.preventDefault(); drop(some) } return }
              list.props.onKeyDown(e)
            }}>
              <AnimatePresence initial={false}>
                {all.map((p) => (
                  <ActionMenu key={p.id} groups={menuFor(p)}>
                  <motion.div
                    {...list.item(p.id)} data-pipeline-row={p.name} aria-current={p.id === now.id} title={t('pipeRowKeys')}
                    initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={transitions.base}
                    className={cn('group/row relative flex min-w-0 shrink-0 cursor-default items-center overflow-hidden rounded-md transition-colors duration-200 select-none', p.id === now.id ? 'text-primary font-medium' : 'hover:bg-accent', p.id === now.id && !picked.has(p.id) && 'bg-selected')}
                  >
                    {/* (its sign, or a box to pick several by, once the pointer's there or one is) */}
                    <span className="relative ml-2.5 grid size-4 shrink-0 place-items-center">
                      <SquareFunction aria-hidden className={cn('size-4 transition-opacity duration-150 group-hover/row:opacity-0', settled.size > 0 && 'opacity-0')} />
                      <Checkbox aria-label={t('pipePick', { name: p.name })} checked={picked.has(p.id)} onClick={(e) => { e.preventDefault(); if (e.shiftKey) lined.click(p.id, { ...keysOf(e), ctrl: true }, order); else lined.toggle(p.id) }} className={cn('bg-card absolute inset-0 transition-opacity duration-150 group-hover/row:opacity-100 focus-visible:opacity-100', !settled.size && 'opacity-0')} />
                    </span>
                    <span className="min-w-0 flex-1 truncate px-2 py-2 text-left text-sm">{p.name || '–'}</span>
                  </motion.div>
                  </ActionMenu>
                ))}
              </AnimatePresence>
            </div>
          </ScrollArea>
          <AnimatePresence initial={false}>
            {those.length > 0 && (
              <motion.div key="picked" data-picked-pipelines initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={transitions.base} className="shrink-0 overflow-hidden border-t">
                <div className="flex items-center gap-0.5 p-2 text-xs">
                  <label className="flex cursor-pointer items-center gap-2 pl-0.5"><Checkbox aria-label={t('selectAll')} checked={those.length === all.length ? true : 'indeterminate'} onCheckedChange={() => setPicked(those.length === all.length ? [] : order)} /> {t('pipePicked', { n: n(those.length) })}</label>
                  <Button variant="ghost" size="icon-sm" className="ml-auto" aria-label={t('pipeExportPicked')} title={t('pipeExportPicked')} onClick={() => give(those)}><Download /></Button>
                  <Button variant="ghost" size="icon-sm" aria-label={t('pipeDeletePicked')} title={t('pipeDeletePicked')} onClick={() => drop(those)}><Trash2 /></Button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
          <div className="flex flex-col gap-0.5 border-t p-2">
            <Button variant="ghost" size="sm" className="justify-start" onClick={() => add(fresh(all))}><Plus /> {t('pipelineNew')}</Button>
            <Button variant="ghost" size="sm" className="justify-start" onClick={() => given.current!.click()}><Upload /> {t('pipeImport')}</Button>
          </div>
        </nav>
        <Blocks pipeline={now} all={all} at={at} onChange={(steps, what) => change({ steps }, what)} />
        <form aria-label={t('pipelineRun')} className={cn('flex w-72 shrink-0 flex-col gap-4 border-l p-4 transition-colors duration-200', over && 'bg-selected')} onSubmit={(e) => { e.preventDefault(); if (ready) onRun({ pipeline: now, all, documents: some, files: files.map((f) => f.file), to, makes: gives }) }}>
          <fieldset className="flex min-h-0 min-w-0 flex-col">
            <legend className="mb-2 text-sm font-medium">{t('pipeInput')}</legend>
            <ScrollArea className="max-h-[38vh] rounded-md border"><div className="flex flex-col p-1">
              {docs.map((d) => <label key={d.id} className={row}><Checkbox aria-label={d.name} checked={chosen.has(d.id)} onCheckedChange={(on) => setChosen(new Set(on === true ? [...chosen, d.id] : [...chosen].filter((o) => o !== d.id)))} /> <span className="truncate">{d.name}</span><span className="text-muted-foreground ml-auto shrink-0 text-xs">{t('pipePages', { n: n(d.pages.length) })}</span></label>)}
              {files.map((f) => <div key={f.id} data-given={f.file.name} className={cn(row, 'cursor-default')}><FilePlus2 className="text-muted-foreground size-4 shrink-0" /> <span className="truncate">{f.file.name}</span><span className="text-muted-foreground ml-auto shrink-0 text-xs">{t('pipePages', { n: n(f.pages) })}</span><Button type="button" variant="ghost" size="icon-xs" aria-label={t('removeItem', { name: f.file.name })} onClick={() => setFiles(files.filter((o) => o.id !== f.id))}><X /></Button></div>)}
              {!docs.length && !files.length && <p className="text-muted-foreground px-2 py-3 text-center text-xs break-keep">{t('pipeDropHere')}</p>}
            </div></ScrollArea>
            <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => void chooseFiles('pdf', pdfs.current!).then((f) => take(f.map((o) => o.file)))}><FilePlus2 /> {t('pipeAddFiles')}</Button>
          </fieldset>
          <fieldset className="flex flex-col gap-2 text-sm">
            <legend className="mb-2 font-medium">{t('pipelineTo')}</legend>
            <Radio name="to" checked={to === 'files'} onChange={() => setTo('files')}>{t('pipelineFiles')}</Radio><Radio name="to" checked={to === 'editor'} onChange={() => setTo('editor')}>{t('pipelineEditor')}</Radio>
          </fieldset>
          <p role="status" data-result className={cn('mt-auto text-sm break-keep transition-colors duration-200', errors ? 'text-destructive' : 'text-muted-foreground')}><span key={said} className="animate-in fade-in duration-300">{said}</span></p>
          <Button disabled={!ready}><Play /> {t('pipelineRun')}</Button>
        </form>
      </div>
      <input ref={pdfs} type="file" hidden multiple data-pipeline-files onChange={(e) => { void take([...(e.target.files ?? [])]); e.target.value = '' }} />
      <input ref={given} type="file" hidden multiple accept=".json,application/json" data-pipeline-import onChange={(e) => { void take([...(e.target.files ?? [])]); e.target.value = '' }} />
    </div>
  )
}

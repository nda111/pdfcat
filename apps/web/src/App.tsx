import { Button } from '@pdfcat/ui/components/button'
import { Segmented } from '@pdfcat/ui/components/segmented'
import { Toaster } from '@pdfcat/ui/components/toaster'
import { Tooltips } from '@pdfcat/ui/components/tooltips'
import { ChangingText } from '@pdfcat/ui/components/changing-text'
import { ZoomControl } from '@pdfcat/ui/components/zoom-control'
import { isTyping, keyOf } from '@pdfcat/ui/lib/keys'
import { onFolding, roomToCome } from '@pdfcat/ui/lib/folding'
import { fade, transitions } from '@pdfcat/ui/motion'
import { BookOpen, Columns2, FileUp, LayoutGrid, Undo2 } from 'lucide-react'
import { AnimatePresence, motion, type Variants } from 'motion/react'
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { commandFor, type Actions } from './commands'
import { Controls, type Level } from './Controls'
import { CloseDialog, ExportDialog, ImagesDialog, LinkDialog, MakeDialog, MergeDialog, SplitDialog, type PickedImage } from './dialogs'
import { DocumentList } from './DocumentList'
import { allDocs, isDirty, merge, newDocument, partOf, shownDocs, usedSources, type OpenDocument } from './documents'
import { DropTarget, useFileDrop } from './DropTarget'
import { takeFromExtension } from './extension'
import { chooseFiles, isImage, isPdf, isWriting, type Opened } from './files'
import { t, useLang } from './i18n'
import { inTurn, isAbort, job } from './jobs'
import { Jobs } from './Jobs'
import { useKept } from './kept'
import type { MarkKind } from './Marking'
import type { ImageLayout } from './pdf/images'
import { openReader } from './pdf/ocr'
import { askForExport, exportAs, NoTextError, pageImage, pictureOf, print, saveDocuments, savePages, type Export } from './pdf/save'
import { closeSource, getSource, LockedError, openSource, pagePlace, sourceIds } from './pdf/source'
import { unreadOn } from './pdf/unread'
import type { TextPage } from './pdf/unseen-text'
import { write } from './pdf/write'
import { PreviewPanel, type Reveal } from './PreviewPanel'
import { dropSource, keepSource } from './session'
import { start, store, writing } from './store'
import { ToolPanel } from './ToolPanel'
import { Workspace, ZOOM } from './Workspace'

const { dispatch } = store

/** In from a side, and back out to it */
const from = (x: number): Variants => ({
  hidden: { opacity: 0, x }, shown: { opacity: 1, x: 0, transition: transitions.base }, gone: { opacity: 0, x, transition: transitions.fast },
})
const grow: Variants = {
  hidden: { opacity: 0, scale: 0.97 }, shown: { opacity: 1, scale: 1, transition: transitions.base }, gone: { opacity: 0, scale: 0.97, transition: transitions.fast },
}

type Asking = { what: 'close'; ids: string[] } | { what: 'split'; id: string; picked: ReadonlySet<string> } | { what: 'merge' } | { what: 'make' } | { what: 'link'; url: string } | { what: 'export'; picked: ReadonlySet<string> }

export function App() {
  useLang()
  const state = useSyncExternalStore(store.subscribe, store.get)
  const [ready, setReady] = useState(false)
  const [kept, setKept] = useState(false) // what's done is there again on the next visit
  const [zoom, setZoom] = useKept<number>('zoom', 100)
  const [reveal, setReveal] = useState<Reveal | null>(null)
  const [saving, setSaving] = useState(false)
  const [asking, setAsking] = useState<Asking | null>(null)
  const [tool, setTool] = useState<'crop' | MarkKind | null>(null) // what's being done in the page view
  const [images, setImages] = useState<PickedImage[] | null>(null) // to be made into a PDF
  const picker = useRef<HTMLInputElement>(null)
  const opening = useRef(0) // files on their way in

  const { docs } = state
  const shown = shownDocs(state)
  const active = shown.find((d) => d.id === state.activeId) ?? shown[0]
  if (tool && !active) setTool(null)
  const selectedCount = shown.reduce((n, d) => n + d.selected.size, 0)
  const unsaved = docs.some((d) => isDirty(d) && !d.missing)
  const toClose = asking?.what === 'close' ? docs.filter((d) => asking.ids.includes(d.id)) : null
  const toSplit = (asking?.what === 'split' && docs.find((d) => d.id === asking.id)) || null

  const notKept = (e: unknown) => {
    console.error(e)
    setKept(false)
    toast.warning(t('notKept'), { duration: 10_000 })
  }
  // What's open in another tab, or was on the last visit (see store.ts)
  useEffect(() => {
    let gone = false
    void start(notKept).then((keeps) => {
      if (gone) return
      if (!keeps) toast.warning(t('notKept'), { duration: 10_000 })
      setKept(keeps)
      setReady(true)
    })
    return () => { gone = true }
  }, [])

  // Files no document needs any more, as it is or could be again, are let go of (here and on disk) a moment later
  useEffect(() => {
    if (!ready) return
    const timer = setTimeout(() => {
      if (opening.current) return
      const used = usedSources(allDocs(store.get()))
      for (const id of sourceIds()) {
        if (used.has(id)) continue
        closeSource(id)
        dropSource(id).catch(console.error)
      }
    }, 1000)
    return () => clearTimeout(timer)
  }, [state, ready])

  // Leaving the page with changes neither saved nor kept: the browser asks first
  useEffect(() => {
    if (!unsaved) return
    const ask = (e: BeforeUnloadEvent) => { if (!kept || writing) e.preventDefault() }
    window.addEventListener('beforeunload', ask)
    return () => window.removeEventListener('beforeunload', ask)
  }, [unsaved, kept])

  /** Opens a PDF there is (or was made just now: then it isn't saved yet) */
  async function openPdf(blob: Blob, name: string, { handle, saved = true, quietly, progress, signal }: { handle?: Opened['handle']; saved?: boolean; quietly?: boolean; progress?: (done: number) => void; signal?: AbortSignal } = {}) {
    const source = await openSource(blob, handle, progress, signal)
    if (kept) await keepSource(source).catch(notKept)
    const doc = newDocument(name, source.id, source.sizes.length, saved)
    const others = store.get().docs.length > 0
    dispatch({ type: 'open', doc, quietly })
    if (quietly && others) toast.success(t('made', { name }), { duration: 10_000, action: { label: t('look'), onClick: () => dispatch({ type: 'show', id: doc.id, mode: 'only' }) } })
  }

  const choose = (what: Parameters<typeof chooseFiles>[0]) => void chooseFiles(what, picker.current!).then(openFiles)

  async function openFiles(files: Opened[]) {
    const pictures = files.filter(({ file }) => isImage(file))
    if (pictures.length) setImages((now) => [...(now ?? []), ...pictures.map(({ file }) => ({ id: crypto.randomUUID(), file }))])
    const writing = files.filter(({ file }) => !isImage(file) && isWriting(file))
    // (all in the list from the start, one opened after another)
    let before: Promise<unknown> = Promise.resolve()
    await Promise.all(files.filter((f) => !pictures.includes(f)).map(async ({ file, handle }) => {
      const name = file.name
      const written = writing.includes(files.find((f) => f.file === file)!)
      if (!isPdf(file) && !written) return void toast.error(t('notPdf', { name }))
      opening.current++
      try {
        await job(written ? 'make' : 'open', name, (progress, signal) => {
          const mine = before.then(async () => {
            signal.throwIfAborted()
            if (written) return openPdf(await (await import('./pdf/sheets')).fileToPdf(file, progress, signal), `${name.replace(/\.\w+$/, '')}.pdf`, { saved: false, signal })
            return openPdf(file, name, { handle, progress, signal })
          })
          before = mine.catch(() => {})
          return mine
        })
      } catch (e) {
        if (isAbort(e)) return
        if (!(e instanceof LockedError)) console.error(e)
        toast.error(t(e instanceof LockedError ? 'locked' : written ? 'convertFailed' : 'openFailed', { name }))
      } finally {
        opening.current--
      }
    }))
  }

  /** Makes a PDF of images, their text read if asked to, while one goes on working */
  async function makePdf(which: PickedImage[], layout: ImageLayout, ocr: boolean) {
    setImages(null)
    opening.current++
    const first = which[0]!.file.name.replace(/\.\w+$/, ''), files = which.map((i) => i.file)
    const name = `${which.length > 1 ? t('imagesName', { name: first, n: String(which.length - 1) }) : first}.pdf`
    try {
      await job(ocr ? 'ocr' : 'make', name, async (progress, signal) => {
        const words = ocr ? await inTurn(() => read(files, progress, signal)) : undefined
        const blob = await write({ blobs: files, layout, words })
        signal.throwIfAborted()
        await openPdf(blob, name, { saved: false, quietly: ocr }) // (read in the background: it doesn't come between)
      })
    } catch (e) {
      if (isAbort(e)) return
      console.error(e)
      toast.error(t('imagesFailed'))
    } finally {
      opening.current--
    }
  }

  /** The words in images, or in what gives one when its turn comes */
  async function read(images: (Blob | (() => Promise<Blob>))[], progress: (done: number) => void, signal: AbortSignal) {
    signal.throwIfAborted()
    const reader = await openReader(signal)
    try {
      const words = []
      for (const [i, image] of images.entries()) words.push(await reader.read(typeof image === 'function' ? await image() : image, (part) => progress((i + part) / images.length)))
      return words
    } finally {
      await reader.close()
    }
  }

  /** Reads the text on pages that have none (scans), or in the pictures of those that have, and lays it over them. Pages picked are read again, if they were before. */
  async function ocrPages(picked: ReadonlySet<string>) {
    const pages = shown.flatMap((d) => d.pages.filter((p) => !picked.size || picked.has(p.id)))
    const from = shown.filter((d) => d.pages.some((p) => pages.includes(p)))
    opening.current++
    try {
      await job('ocr', from.map((d) => d.name).join(', '), async (progress, signal) => {
        const bare: typeof pages = [], written = new Set<(typeof pages)[number]>()
        for (const p of pages) {
          signal.throwIfAborted()
          const unread = picked.size || !p.over ? await unreadOn(getSource(p.sourceId)!, p.index) : null
          if (unread) bare.push(p)
          if (unread === 'pictures') written.add(p) // (read without the text it has: that would be there twice)
        }
        if (!bare.length) return void toast.info(t('ocrNone'))
        const words = await inTurn(() => read(bare.map((p) => () => pageImage({ ...p, crop: undefined }, 'image/png', 300, signal, written.has(p) ? 'text' : undefined)), progress, signal))
        const over: TextPage[] = []
        for (const [i, p] of bare.entries()) over.push({ ...(await pagePlace(getSource(p.sourceId)!, p.index, p.rotation)), words: words[i]! })
        const source = await openSource(await write({ blobs: [], textPages: over }))
        signal.throwIfAborted()
        if (kept) await keepSource(source).catch(notKept)
        dispatch({ type: 'lay', over: new Map(bare.map((p, index) => [p.id, { sourceId: source.id, index }])) })
        toast.success(t('ocrDone', { n: String(bare.length) }))
      })
    } catch (e) {
      if (isAbort(e)) return
      console.error(e)
      toast.error(t('ocrFailed'))
    } finally {
      opening.current--
    }
  }

  async function exportPages(what: Export) {
    try {
      const to = await askForExport(what)
      if (!to) return
      setAsking(null)
      opening.current++ // (a file may be made for it on the way)
      await job('export', to.name, (progress, signal) => exportAs(what, to, progress, signal)).finally(() => opening.current--)
      toast.success(t('saved', { name: to.name }))
    } catch (e) {
      if (isAbort(e)) return
      if (!(e instanceof NoTextError)) console.error(e)
      toast.error(e instanceof NoTextError ? t('exportNoText') : t('saveFailed', { name: '' }))
    }
  }

  async function save(which: OpenDocument[]) {
    if (saving || !which.length) return false
    setSaving(true)
    let saved = 0
    try {
      const finished = await saveDocuments(which, (doc) => {
        saved++
        dispatch({ type: 'saved', id: doc.id, pages: doc.pages })
      })
      if (finished) toast.success(which.length > 1 ? t('savedMany', { n: String(saved) }) : t('saved', { name: which[0]!.name }))
      return finished
    } catch (e) {
      console.error(e)
      toast.error(t('saveFailed', { name: which[saved]?.name ?? '' }))
      return false
    } finally {
      setSaving(false)
    }
  }

  function close(which: OpenDocument[]) {
    setAsking(null)
    dispatch({ type: 'close', ids: new Set(which.map((d) => d.id)) })
  }
  function askToClose(which: OpenDocument[]) {
    const asks = (d: OpenDocument) => isDirty(d) && !d.missing
    const clean = which.filter((d) => !asks(d)), dirty = which.filter(asks)
    if (clean.length) close(clean)
    if (dirty.length) setAsking({ what: 'close', ids: dirty.map((d) => d.id) })
  }

  async function copyImage(picked: ReadonlySet<string>) {
    const all = shown.find((d) => d.pages.some((p) => picked.has(p.id)))!.pages, page = all.find((p) => picked.has(p.id))!
    try {
      // (given as a promise: the browser allows it only right after the click)
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': pictureOf(page, all, 'image/png') })])
      toast.success(t('copiedImage'))
    } catch (e) {
      console.error(e)
      toast.error(t('copyFailed'))
    }
  }
  async function saveAsFile(picked: ReadonlySet<string>) {
    try {
      const name = await savePages(shown, picked)
      if (name) toast.success(t('saved', { name }))
    } catch (e) {
      console.error(e)
      toast.error(t('saveFailed', { name: '' }))
    }
  }
  async function printDocs(which: OpenDocument[]) {
    try {
      await print(which)
    } catch (e) {
      console.error(e)
      toast.error(t('printFailed'))
    }
  }
  function extract(picked: ReadonlySet<string>) {
    const parts = shown.filter((d) => d.pages.some((p) => picked.has(p.id))).map((d) => partOf(d, d.pages.flatMap((p, i) => (picked.has(p.id) ? [i + 1] : []))))
    dispatch({ type: 'derive', docs: parts, from: parts.map((d) => d.parentId!), show: true })
    toast.success(t('extracted', { name: parts.map((d) => d.name).join(', ') }))
  }

  /** What can be done, to some pages (those selected, or the one a menu is open for) and besides */
  function actionsFor(picked: ReadonlySet<string>): Actions {
    const actions: Actions = { makePdf: () => setAsking({ what: 'make' }) }
    if (picked.size) {
      actions.rotateLeft = () => dispatch({ type: 'rotate', ids: picked, by: -90 })
      actions.rotateRight = () => dispatch({ type: 'rotate', ids: picked, by: 90 })
      actions.extract = () => extract(picked)
      actions.saveAsFile = () => void saveAsFile(picked)
      if (picked.size === 1) actions.copyImage = () => void copyImage(picked)
      actions.remove = () => {
        if (shown.some((d) => d.pages.every((p) => picked.has(p.id)))) toast.error(t('keepOne'))
        else dispatch({ type: 'remove', ids: picked })
      }
    }
    if (active) {
      // (those in the page view: the ones selected, or all. For another, that's selected instead.)
      const start = (which: 'crop' | MarkKind) => () => {
        if (picked.size !== selectedCount || shown.some((d) => [...d.selected].some((id) => !picked.has(id)))) dispatch({ type: 'selectThese', ids: picked })
        showView()
        setTool(which)
        ;(document.activeElement as HTMLElement | null)?.blur() // (the keys are for that now)
      }
      actions.crop = start('crop')
      actions.watermark = start('watermark')
      actions.numbering = start('numbering')
      actions.selectAll = () => dispatch({ type: 'selectAll' })
      actions.print = () => void printDocs(shown)
      actions.ocr = () => void ocrPages(picked)
      actions.exportAs = () => setAsking({ what: 'export', picked })
    }
    const toSplit = shown.find((d) => d.id === active?.id && (!picked.size || d.pages.some((p) => picked.has(p.id)))) ?? shown.find((d) => d.pages.some((p) => picked.has(p.id)))
    if (toSplit && toSplit.pages.length > 1) actions.split = () => setAsking({ what: 'split', id: toSplit.id, picked })
    if (docs.filter((d) => !d.missing).length > 1) actions.merge = () => setAsking({ what: 'merge' })
    return actions
  }
  const showInPreview = (pageId: string, down = 0) => {
    showView()
    setReveal({ pageId, down, time: performance.now() })
  }
  /** A link was followed to a page (which may not be in the preview, where only those selected are: then it's selected too) */
  function goTo(pageId: string | null, down: number) {
    if (!pageId) return void toast.error(t('linkGone'))
    if (selectedCount && !shown.some((d) => d.selected.has(pageId))) dispatch({ type: 'select', pageId, mode: 'add' })
    showInPreview(pageId, down)
  }

  // (with a dialog open, only what it takes can be dropped)
  const over = useFileDrop(!ready || asking ? null : images ? 'images' : 'any', (files, folders) => {
    if (folders) toast.error(t('dropFolder'))
    void openFiles(files)
  })

  // PDFs the extension hands over
  const latestOpen = useRef(openFiles)
  useEffect(() => { latestOpen.current = openFiles })
  useEffect(() => {
    if (!ready) return
    return takeFromExtension((message) => {
      if (message.type === 'file') void latestOpen.current([{ file: message.file }])
      else toast.error(t(({ failed: 'extFailed', notPdf: 'extNotPdf', fileAccess: 'extFileAccess' } as const)[message.trouble], { name: message.name }), { duration: message.trouble === 'fileAccess' ? 20_000 : 6000 })
    })
  }, [ready])

  const actions = actionsFor(new Set(shown.flatMap((d) => [...d.selected])))

  // Shortcuts (the keys that go from page to page are in Workspace)
  const onKey = (e: KeyboardEvent) => {
    const target = e.target as Element
    if (asking || images || e.defaultPrevented || target.closest?.('[role=menu]') || (isTyping(target) && !target.matches('[type=range]'))) return
    const key = keyOf(e)
    const done = (act: () => void) => {
      e.preventDefault()
      act()
    }
    if (key === 'c' && getSelection()?.toString()) return // (text selected in the preview: that's copied)
    const command = commandFor(e)
    const run = command && actions[command]
    if (run) return done(run)
    if (e.ctrlKey || e.metaKey) {
      if (key === 'o') done(() => choose('any'))
      else if (key === 's') done(() => void save(shown))
      else if (key === 'y' || (key === 'z' && e.shiftKey)) done(() => dispatch({ type: 'redo' }))
      else if (key === 'z') done(() => dispatch({ type: 'undo' }))
    } else if (key === 'escape' && selectedCount) done(() => dispatch({ type: 'selectThese', ids: new Set() }))
  }
  const latestKey = useRef(onKey)
  useEffect(() => { latestKey.current = onKey })
  useEffect(() => {
    const listen = (e: KeyboardEvent) => latestKey.current(e)
    window.addEventListener('keydown', listen)
    return () => window.removeEventListener('keydown', listen)
  }, [])

  // The room the workspace and the preview have between them
  const work = useRef<HTMLDivElement>(null), side = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState(0)
  // What's in it: the workspace, the page view or both (until it's chosen: both, if they fit)
  const [keptLayout, setKeptLayout] = useKept<'auto' | 'workspace' | 'both' | 'view'>('layout', 'auto')
  const layout = keptLayout !== 'auto' ? keptLayout : room >= 760 ? 'both' : 'workspace'
  function showView() { if (layout === 'workspace') setKeptLayout(room >= 540 ? 'both' : 'view') }
  const working = ready && docs.length > 0
  useLayoutEffect(() => {
    if (!working) return
    // (as it'll be, with a panel on its way: but for those within, which share it)
    const measure = () => setRoom(Math.round(work.current!.getBoundingClientRect().width - side.current!.getBoundingClientRect().width + roomToCome() - roomToCome(work.current)))
    const resized = new ResizeObserver(measure)
    resized.observe(work.current!)
    resized.observe(side.current!)
    measure()
    const stop = onFolding(measure)
    return () => {
      stop()
      resized.disconnect()
    }
  }, [working])

  const closed = state.closed.at(-1)
  const controls = (level: Level) => <Controls state={state} level={level} saving={saving} dispatch={dispatch} onSave={() => void save(shown)} />
  const layoutChoice = (
    <Segmented
      label={t('layout')} value={layout} onChange={setKeptLayout}
      options={[{ value: 'workspace', label: t('layoutWorkspace'), icon: LayoutGrid }, { value: 'both', label: t('layoutBoth'), icon: Columns2 }, { value: 'view', label: t('layoutView'), icon: BookOpen }]}
    />
  )
  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <input
        ref={picker} type="file" multiple hidden disabled={!ready}
        onChange={(e) => {
          void openFiles([...(e.target.files ?? [])].map((file) => ({ file })))
          e.target.value = '' // (so the same file can be chosen again)
        }}
      />
      <div className="flex min-h-0 flex-1">
        <ToolPanel actions={actions} />
        {/* With the first document opened the panels slide in from their sides, and with the last one closed back out; */}
        {/* what's there before and after lie over each other meanwhile, so neither is squeezed. (Not on a visit's start.) */}
        <div className="relative min-w-0 flex-1 overflow-hidden">
          {ready && (
            <AnimatePresence initial={false}>
              {docs.length > 0 ? (
                <motion.div key="work" ref={work} initial="hidden" animate="shown" exit="gone" className="absolute inset-0 flex">
                  <motion.div ref={side} variants={from(-40)} className="flex">
                    <DocumentList
                      state={state} head={layoutChoice} dispatch={dispatch} onOpen={() => choose('any')} onClose={askToClose}
                      onSave={(which) => void save(which)} onMerge={() => setAsking({ what: 'merge' })}
                      onSplit={(doc) => setAsking({ what: 'split', id: doc.id, picked: doc.selected })} onPrint={(which) => void printDocs(which)}
                    />
                  </motion.div>
                  <motion.main variants={fade} inert={layout === 'view'} className="flex min-w-0 flex-1 flex-col overflow-hidden">
                    <Workspace
                      state={state} hidden={layout === 'view'} zoom={zoom} actionsFor={actionsFor} controls={controls} dispatch={dispatch} onClose={(d) => askToClose([d])} onZoom={setZoom}
                      onReveal={showInPreview} onWouldEmpty={() => toast.error(t('wouldEmpty'))}
                    />
                    {layout !== 'view' && <Jobs />}
                    <footer className="bg-card text-muted-foreground flex h-9 shrink-0 items-center gap-4 border-t px-4 text-xs whitespace-nowrap">
                      <ChangingText keeps="digits" text={t('pageCount', { n: String(shown.reduce((n, d) => n + d.pages.length, 0)) })} />
                      <AnimatePresence initial={false}>
                        {selectedCount > 0 && (
                          <motion.span key="selected" variants={fade} initial="hidden" animate="shown" exit="gone" className="text-primary font-medium">
                            <ChangingText keeps="digits" text={t('selectedCount', { n: String(selectedCount) })} />
                          </motion.span>
                        )}
                      </AnimatePresence>
                      <ZoomControl zoom={zoom} {...ZOOM} label={t('size')} text={{ zoom: t('zoom'), reset: t('zoomReset') }} className="ml-auto" onChange={setZoom} />
                    </footer>
                  </motion.main>
                  <motion.div variants={from(40)} className="flex">
                    {room > 0 && <PreviewPanel layout={layout} controls={controls} actionsFor={actionsFor} docs={shown} room={room} reveal={reveal} tool={tool} onCrop={(crops) => dispatch({ type: 'crop', crops })} onMark={(ids, marks) => dispatch({ type: 'mark', ids, marks })} onToolEnd={() => setTool(null)} onGo={goTo} onLink={(url) => setAsking({ what: 'link', url })} />}
                  </motion.div>
                </motion.div>
              ) : (
                <motion.main key="empty" variants={grow} initial="hidden" animate="shown" exit="gone" className="absolute inset-0 flex flex-col">
                  <div className="m-auto flex max-w-md flex-col items-center gap-3 p-8 text-center">
                    <h1 className="text-xl font-semibold">{t('emptyTitle')}</h1>
                    <p className="text-muted-foreground text-balance break-keep">{t('emptyText')}</p>
                    <Button size="lg" className="mt-3" onClick={() => choose('any')}><FileUp /> {t('open')}</Button>
                    {closed && <Button variant="ghost" size="sm" title="Ctrl+Z" className="text-muted-foreground max-w-full" onClick={() => dispatch({ type: 'undo' })}><Undo2 /> <span className="truncate">{t('reopen', { name: closed.docs.map((d) => d.name).join(', ') })}</span></Button>}
                  </div>
                  <Jobs />
                </motion.main>
              )}
            </AnimatePresence>
          )}
        </div>
      </div>

      <CloseDialog
        docs={toClose?.length ? toClose : null} saving={saving} onCancel={() => setAsking(null)} onDiscard={close}
        onSave={async (which) => { if (await save(which)) close(which) }}
      />
      <SplitDialog
        doc={toSplit} picked={asking?.what === 'split' ? asking.picked : new Set()} onClose={() => setAsking(null)}
        onSplit={(which, parts) => {
          setAsking(null)
          dispatch({ type: 'derive', docs: parts.map((numbers) => partOf(which, numbers)), from: [which.id], show: false })
          toast.success(t('splitDone', { n: String(parts.length) }))
        }}
      />
      <MergeDialog
        open={asking?.what === 'merge'} docs={docs.filter((d) => !d.missing)} shown={state.shown} onClose={() => setAsking(null)}
        onMerge={(which, name) => {
          setAsking(null)
          dispatch({ type: 'derive', docs: [merge(which, name)], from: which.map((d) => d.id), show: true })
        }}
      />
      <MakeDialog
        open={asking?.what === 'make'} onClose={() => setAsking(null)}
        onChoose={(from) => {
          setAsking(null)
          choose(from)
        }}
      />
      <ImagesDialog images={images} over={over === 'usable'} onChange={setImages} onAdd={() => choose('images')} onMake={(...how) => void makePdf(...how)} onClose={() => setImages(null)} />
      <LinkDialog url={asking?.what === 'link' ? asking.url : null} onClose={() => setAsking(null)} />
      <ExportDialog
        docs={asking?.what === 'export' ? shown : null} picked={asking?.what === 'export' ? asking.picked : new Set()} onExport={(what) => void exportPages(what)} onClose={() => setAsking(null)}
      />
      {/* (with the images' dialog open, that shows it) */}
      <DropTarget over={images ? null : over} />
      <Toaster />
      <Tooltips />
    </div>
  )
}

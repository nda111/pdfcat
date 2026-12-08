import { Button } from '@pdfcat/ui/components/button'
import { Segmented } from '@pdfcat/ui/components/segmented'
import { Toaster } from '@pdfcat/ui/components/toaster'
import { Tooltips } from '@pdfcat/ui/components/tooltips'
import { ChangingText } from '@pdfcat/ui/components/changing-text'
import { ZoomControl } from '@pdfcat/ui/components/zoom-control'
import { isTyping, keyOf } from '@pdfcat/ui/lib/keys'
import { draggedPanel, onFolding, roomToCome } from '@pdfcat/ui/lib/folding'
import { Spinner } from '@pdfcat/ui/components/spinner'
import { changeSmoothly } from '@pdfcat/ui/lib/smoothly'
import { fade, transitions } from '@pdfcat/ui/motion'
import { Columns2, FileUp, LayoutGrid, MonitorDown, Undo2 } from 'lucide-react'
import { AnimatePresence, motion, type Variants } from 'motion/react'
import { startTransition, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { commandFor, FOR_READING, type Actions, type CommandId } from './commands'
import { CompareDialog } from './CompareView'
import { Controls, type Level } from './Controls'
import { CloseDialog, ExportDialog, ImagesDialog, LinkDialog, MergeDialog, SplitDialog, type PickedImage } from './dialogs'
import { DocumentList } from './DocumentList'
import { allDocs, isDirty, merge, newDocument, partOf, shownDocs, undoStep, usedSources, type OpenDocument } from './documents'
import { DropTarget, useFileDrop } from './DropTarget'
import { install, useInstallable } from './install'
import { isDefault, setUpDefault, takeFromExtension, useExtensionVersion } from './extension'
import { chooseFiles, isImage, isPdf, isWriting, type Opened } from './files'
import { HiddenDialog } from './HiddenDialog'
import { OutlinePanel } from './OutlinePanel'
import { t, useLang } from './i18n'
import { PagesIcon } from './icons'
import { inTurn, isAbort, job, jobStore } from './jobs'
import { Jobs } from './Jobs'
import { useKept } from './kept'
import type { MarkKind } from './Marking'
import type { ImageLayout } from './pdf/images'
import { openReader } from './pdf/ocr'
import { build as fileOf, fileName, askForExport, exportAs, NoTextError, pageImage, pictureOf, print, saveDocuments, savePages, type Export } from './pdf/save'
import { closeSource, getSource, LockedError, openSource, pagePlace, sourceIds } from './pdf/source'
import { unreadOn } from './pdf/unread'
import type { TextPage } from './pdf/unseen-text'
import type { LockInfo } from './pdf/protect'
import type { Signature } from './pdf/signs'
import type { Hidden } from './pdf/hidden'
import { isWrapped, signaturesIn, unlocked, write } from './pdf/write'
import { keepPlace, onSight, recallPlace, sightNow, type Paper, type Place, type Spread } from './reading'
import { PageNumber, ReadingFoot, ReadingHead } from './ReadingBars'
import { ReferencesDialog } from './references/ReferencesDialog'
import { clearViewers, noteViewer, onHanded, openWindow, EXPECTING, FRAMED, VIEWING, type Handed } from './windows'
import { BreaksDialog, ProtectDialog, UnlockDialog, type Locked } from './Locks'
import { PropertiesDialog } from './Properties'
import { turnedOn } from './markup'
import { entryParts } from './pdf/cited'
import { PreviewPanel, type Reveal } from './PreviewPanel'
import type { Spot } from './page-layers'
import { dropSource, keepSource } from './session'
import { start, store, writing } from './store'
import { ToolPanel } from './ToolPanel'
import { Workspace, ZOOM } from './Workspace'

const { dispatch } = store

/** In from a side, and back out to it */
const from = (x: number, delay = 0): Variants => ({
  hidden: { opacity: 0, x }, shown: { opacity: 1, x: 0, transition: { ...transitions.base, duration: 0.42, delay } }, gone: { opacity: 0, x, transition: transitions.fast },
})
const rises: Variants = { hidden: { opacity: 0, y: 14 }, shown: { opacity: 1, y: 0, transition: { ...transitions.base, duration: 0.42, delay: 0.1 } }, gone: { opacity: 0, transition: transitions.fast } }
const grow: Variants = {
  hidden: { opacity: 0, scale: 0.97 }, shown: { opacity: 1, scale: 1, transition: transitions.base }, gone: { opacity: 0, scale: 0.97, transition: transitions.fast },
}

const asked = (key: string) => { try { return !!localStorage.getItem(key) } catch { return true } }

type Asking = { what: 'close' | 'breaks'; ids: string[] } | { what: 'split'; id: string; picked: ReadonlySet<string> } | { what: 'merge' } | { what: 'properties' | 'protect' | 'hidden'; id: string; /** what's to be pointed out in it */ point?: Hidden['field'] } | { what: 'compare'; ids: readonly [string, string] } | { what: 'link'; url: string } | { what: 'references'; id: string } | { what: 'export'; picked: ReadonlySet<string>; /** those alone, rather than the ones shown */ ids?: string[] }

export function App() {
  useLang()
  const state = useSyncExternalStore(store.subscribe, store.get)
  const [ready, setReady] = useState(false)
  const [kept, setKept] = useState(false) // what's done is there again on the next visit
  const [zoom, setZoom] = useKept<number>('zoom', 100)
  const [reveal, setReveal] = useState<Reveal | null>(null), [spots, setSpots] = useState<Spot[]>([])
  const [saving, setSaving] = useState(false)
  const [asking, setAsking] = useState<Asking | null>(null)
  const [tool, setTool] = useState<'crop' | 'markup' | MarkKind | null>(null) // what's being done in the page view
  const [images, setImages] = useState<PickedImage[] | null>(null) // to be made into a PDF
  const [signing, setSigning] = useState(0)
  const [locked, setLocked] = useState<Locked | null>(null) // a file to be opened that has a lock
  const leaveTool = useRef<() => boolean>(undefined) // (has what's been changed with it done: told by the page view)
  const [level, setLevel] = useState<Level>(0)
  // The viewer (see windows.ts): how the pages are shown there is kept; how far they're turned is only for now
  const viewing = VIEWING
  const [spread, setSpread] = useKept<Spread>('spread', 'one'), [paper, setPaper] = useKept<Paper>('paper', 'light'), [turned, setTurned] = useState<Record<string, number>>({})
  const picker = useRef<HTMLInputElement>(null)
  const opening = useRef(0) // files on their way in
  // In a viewer opened for a file, that's waited for: until it's there, or it's plain that none comes
  const [expecting, setExpecting] = useState(EXPECTING), comes = useSyncExternalStore(jobStore.subscribe, () => VIEWING && jobStore.get().some((j) => j.kind === 'open')), loading = VIEWING && (expecting || comes)
  const other = useRef<OpenDocument | null>(null) // (in the viewer: what it's compared with, which isn't one of its documents)

  const { docs } = state
  const shown = shownDocs(state)
  const active = shown.find((d) => d.id === state.activeId) ?? shown[0]
  if (tool && !active) setTool(null)
  // (what's read: the one document, all of it, turned as it's wanted)
  const turn = (active && turned[active.id]) || 0, toRead = useMemo(() => (viewing && active ? { ...active, selected: new Set<string>(), pages: turn ? active.pages.map((p) => ({ ...p, rotation: p.rotation + turn })) : active.pages } : null), [viewing, active, turn])
  // (with what's drawn: one paper fades into the next)
  useLayoutEffect(() => {
    if (viewing) document.documentElement.dataset.paper = paper
    else delete document.documentElement.dataset.paper
    document.title = viewing && active ? active.name : 'pdfcat'
  }, [viewing, paper, active?.name])
  const selectedCount = viewing ? 0 : shown.reduce((n, d) => n + d.selected.size, 0)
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
      void clearViewers().catch(console.error)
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
        if (used.has(id) || id === other.current?.baseId) continue
        closeSource(id)
        dropSource(id).catch(console.error)
      }
    }, 1000)
    return () => clearTimeout(timer)
  }, [state, ready])

  // Leaving the page with changes neither saved nor kept: the browser asks first
  useEffect(() => {
    if (!unsaved) return
    const ask = (e: BeforeUnloadEvent) => { if (VIEWING || !kept || writing) e.preventDefault() } // (a viewer closed is its file closed)
    window.addEventListener('beforeunload', ask)
    return () => window.removeEventListener('beforeunload', ask)
  }, [unsaved, kept])

  /** Opens a PDF there is (or was made just now: then it isn't saved yet) */
  async function openPdf(blob: Blob, name: string, { lock, from = blob, signatures: known, handle, saved = true, quietly, progress, signal }: { /** (told already) */ signatures?: Signature[]; /** what its lock was, taken off now */ lock?: LockInfo; /** the file as it was with that */ from?: Blob; handle?: Opened['handle']; saved?: boolean; quietly?: boolean; progress?: (done: number) => void; signal?: AbortSignal } = {}) {
    const source = await openSource(blob, handle, progress, signal), signatures = known ?? (saved ? await signaturesIn(from).catch((e) => { console.error(e); return [] }) : [])
    if (lock) source.lock = lock
    if (signatures.length) source.signatures = signatures
    if (kept) await keepSource(source).catch(notKept)
    const doc = newDocument(name, source.id, source.sizes.length, saved)
    const others = store.get().docs.length > 0
    dispatch({ type: 'open', doc, quietly })
    if (signatures.length) toast.info(t('signedOpen', { name: signatures.map((x) => x.name).filter(Boolean).join(', ') || String(signatures.length) }), { duration: 8000, action: { label: t('look'), onClick: () => setAsking({ what: 'properties', id: doc.id }) } })
    if (quietly && others) toast.success(t('made', { name }), { duration: 10_000, action: { label: t('look'), onClick: () => dispatch({ type: 'show', id: doc.id, mode: 'only' }) } })
  }

  const choose = (what: Parameters<typeof chooseFiles>[0]) => void chooseFiles(what, picker.current!).then(openFiles)

  /** A locked file without its lock, once its password is given (or that one may change it); it's only ever used for this */
  async function unlock(file: Blob, name: string, needs: 'password' | 'leave', signal: AbortSignal) {
    for (let wrong = false; ; wrong = true) {
      const password = await new Promise<string | null>((answer) => setLocked({ name, needs, wrong, answer }))
      signal.throwIfAborted()
      if (password === null) throw new DOMException('', 'AbortError')
      try {
        const open = await unlocked(file, password)
        setLocked(null)
        return open
      } catch (e) {
        if (!/password/i.test(String(e))) {
          setLocked(null)
          throw e
        }
      }
    }
  }

  async function openFiles(files: Opened[]) {
    if (VIEWING) {
      const pdfs = files.filter(({ file }) => isPdf(file))
      if (pdfs.length < files.length) toast.error(t('viewOnlyPdf'))
      // (one file here: the others have windows of their own)
      const here = store.get().docs.length || opening.current ? [] : pdfs.slice(0, 1), others = pdfs.filter((f) => !here.includes(f))
      if (others.length) openViewers(others)
      files = here
    }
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
            const unlocking = async (needs: 'password' | 'leave') => {
              const { blob, lock } = await unlock(file, name, needs, signal)
              return openPdf(blob, name, { lock, from: lock.algorithm.startsWith('ML-KEM') ? blob : file, handle, progress, signal })
            }
            if (await isWrapped(file)) return unlocking('password')
            return openPdf(file, name, { handle, progress, signal }).catch((e) => {
              if (!(e instanceof LockedError)) throw e
              return unlocking(e.needs)
            })
          })
          before = mine.catch(() => {})
          return mine
        })
      } catch (e) {
        if (isAbort(e)) return
        console.error(e)
        toast.error(t(written ? 'convertFailed' : 'openFailed', { name }))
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

  async function save(which: OpenDocument[], anyway = false) {
    if (saving || !which.length) return false
    // (their signatures cover the files as they were)
    const breaks = anyway ? [] : which.filter((d) => getSource(d.baseId)?.signatures?.length && (d.pages !== d.original || d.info) && isDirty(d) && d.original)
    if (breaks.length) {
      setAsking({ what: 'breaks', ids: which.map((d) => d.id) })
      return false
    }
    setSaving(true)
    let saved = 0
    try {
      const finished = await saveDocuments(which, (doc, size) => {
        saved++
        dispatch({ type: 'saved', id: doc.id, pages: doc.pages, info: doc.info, size })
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

  /** Gone from one tool to another: what was changed with it is done, quietly; it can be undone as ever */
  function leave() {
    if (!tool || !leaveTool.current?.()) return
    const { step } = store.get()
    toast.success(t('toolApplied', { tool: t(tool) }), { action: { label: t('undo'), onClick: () => { if (undoStep(store.get()) === step) dispatch({ type: 'undo' }) } } })
  }

  /** A document as it is now, for another window */
  const handed = async (doc: OpenDocument): Promise<Handed> => {
    const source = getSource(doc.baseId), asInFile = doc.pages === doc.original && !doc.info, blob = await fileOf(doc)
    return { blob, name: fileName(doc.name), handle: source?.handle, saved: VIEWING ? !isDirty(doc) : true, ...(asInFile && { lock: source?.lock, signatures: source?.signatures }) }
  }
  /** One of them, to be read: in a window of its own. Or what's read here, to be changed: among the editor's documents. */
  const openElsewhere = (to: 'view' | 'edit', doc: OpenDocument) => { if (!openWindow(to, () => handed(doc))) toast.error(t('windowBlocked')) }
  /** Files for viewers, each with its window: the browser may let only one be opened at a click, and asks for another for the next */
  function openViewers(files: Opened[]) {
    const left = files.filter(({ file, handle }, i) => i > 0 || !openWindow('view', async () => ({ blob: file, name: file.name, handle, saved: true })))
    if (left.length) toast(t('openNext', { name: left[0]!.file.name }), { duration: 20_000, action: { label: t('open'), onClick: () => openViewers(left) } })
  }
  // In the viewer, a document is gone on with where it was left: on this visit, or on an earlier one
  const changed = useRef<{ id: string | null; time: number }>({ id: null, time: 0 }), places = useRef(new Map<string, Place>()), reading = viewing && ready && active && !active.missing ? active : null
  useEffect(() => {
    if (!reading || changed.current.id === reading.id) return
    changed.current = { id: reading.id, time: performance.now() }
    let gone = false
    const go = ({ page, down }: Place) => requestAnimationFrame(() => requestAnimationFrame(() => { const to = reading.pages[Math.min(page, reading.pages.length - 1)]; if (!gone && to) setReveal({ pageId: to.id, down, still: true, time: performance.now() }) }))
    const before = places.current.get(reading.id)
    if (before) go(before)
    else void recallPlace(getSource(reading.baseId)!).then((place) => {
      if (gone) return
      go(place ?? { page: 0, down: 0 })
      if (place?.page) toast.info(t('readOn', { n: String(place.page + 1) }), { action: { label: t('readFromStart'), onClick: () => setReveal({ pageId: reading.pages[0]!.id, down: 0, time: performance.now() }) } })
    }).catch(console.error)
    return () => { gone = true }
  }, [reading?.id])
  useEffect(() => {
    if (!reading) return
    const base = getSource(reading.baseId)!
    let timer = 0, last: Place | null = null
    const keep = () => {
      clearTimeout(timer)
      if (last) void keepPlace(base, last).catch(console.error)
      last = null
    }
    const note = () => {
      const top = sightNow()?.top, page = reading.pages.findIndex((p) => p.id === top?.pageId)
      if (page < 0) return
      clearTimeout(timer)
      const early = 700 - (performance.now() - changed.current.time)
      if (early > 0) return void (timer = window.setTimeout(note, early)) // (it may not be there yet itself: looked at again then)
      last = { page, down: top!.down }
      places.current.set(reading.id, last)
      timer = window.setTimeout(keep, 500)
    }
    const stop = onSight(note)
    // (gone to another, or away: at once)
    window.addEventListener('pagehide', keep)
    return () => {
      stop()
      window.removeEventListener('pagehide', keep)
      keep()
    }
  }, [reading?.id, reading?.pages])
  async function chooseOther() {
    const [given] = await chooseFiles('pdf', otherPicker.current!)
    if (given) await compareWith(given.file)
  }
  async function compareWith(file: File) {
    const stop = new AbortController()
    opening.current++
    try {
      const source = await openSource(file, undefined, undefined, stop.signal).catch(async (e) => {
        if (!(e instanceof LockedError)) throw e
        return openSource((await unlock(file, file.name, e.needs, stop.signal)).blob, undefined, undefined, stop.signal)
      })
      other.current = newDocument(file.name, source.id, source.sizes.length)
      if (active) setAsking({ what: 'compare', ids: [other.current.id, active.id] })
    } catch (e) {
      if (isAbort(e)) return
      console.error(e)
      toast.error(t('openFailed', { name: file.name }))
    } finally {
      opening.current--
    }
  }
  const otherPicker = useRef<HTMLInputElement>(null)
  const goToPage = (number: number) => { const page = active?.pages[number - 1]; if (page) setReveal({ pageId: page.id, down: 0, time: performance.now() }) }

  /** What can be done, to some pages (those selected, or the one a menu is open for) and besides */
  function actionsFor(picked: ReadonlySet<string>): Actions {
    const actions: Actions = { makePdf: () => choose('make'), ...(viewing ? { ...(active && { toEdit: () => openElsewhere('edit', active) }) } : active && !active.missing && { toView: () => openElsewhere('view', active) }) }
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
      const start = (which: 'crop' | 'markup' | MarkKind) => () => {
        if (tool === which) return
        leave()
        if (!viewing && (picked.size !== selectedCount || shown.some((d) => [...d.selected].some((id) => !picked.has(id))))) dispatch({ type: 'selectThese', ids: picked })
        showView('tool')
        setTool(which)
        ;(document.activeElement as HTMLElement | null)?.blur() // (the keys are for that now)
      }
      actions.crop = start('crop')
      actions.markup = start('markup')
      actions.sign = () => {
        start('markup')()
        setSigning((n) => n + 1)
      }
      actions.watermark = start('watermark')
      actions.numbering = start('numbering')
      actions.selectAll = () => dispatch({ type: 'selectAll' })
      actions.print = () => void printDocs(shown)
      actions.ocr = () => void ocrPages(picked)
      actions.hidden = () => setAsking({ what: 'hidden', id: active.id })
      actions.references = () => setAsking({ what: 'references', id: active.id })
      actions.protect = () => setAsking({ what: 'protect', id: active.id })
      actions.exportAs = () => setAsking({ what: 'export', picked })
    }
    const toSplit = shown.find((d) => d.id === active?.id && (!picked.size || d.pages.some((p) => picked.has(p.id)))) ?? shown.find((d) => d.pages.some((p) => picked.has(p.id)))
    if (toSplit && toSplit.pages.length > 1) actions.split = () => setAsking({ what: 'split', id: toSplit.id, picked })
    if (docs.filter((d) => !d.missing).length > 1) {
      actions.merge = () => setAsking({ what: 'merge' })
      actions.compare = () => {
        // (those two shown; or the one that is, and the next there is)
        const there = docs.filter((d) => !d.missing), two = there.filter((d) => state.shown.has(d.id)).slice(0, 2), [a, b] = two.length > 1 ? two : [...two, ...there.filter((d) => !two.includes(d))]
        if (a && b) setAsking({ what: 'compare', ids: there.indexOf(a) < there.indexOf(b) ? [a.id, b.id] : [b.id, a.id] })
      }
    }
    // (with one document here, the other is asked for)
    if (viewing && active) actions.compare = () => void chooseOther()
    if (viewing) for (const id of Object.keys(actions) as CommandId[]) if (!FOR_READING.has(id)) delete actions[id]
    return actions
  }
  const showInPreview = (pageId: string, down = 0, within = false, flash?: Spot['parts']) => {
    showView('page')
    setReveal({ pageId, down, within, flash, time: performance.now() })
  }
  /** A link was followed to a page (which may not be in the preview, where only those selected are: then it's selected too) */
  function goTo(pageId: string | null, down: number, within = false, flash?: Spot['parts']) {
    if (!pageId) return void toast.error(t('linkGone'))
    if (selectedCount && !shown.some((d) => d.selected.has(pageId))) dispatch({ type: 'select', pageId, mode: 'add' })
    showInPreview(pageId, down, within, flash)
  }

  // (with a dialog open, only what it takes can be dropped)
  const over = useFileDrop(!ready || asking ? null : images ? 'images' : VIEWING ? 'pdf' : 'any', (files, folders) => {
    if (folders) toast.error(t('dropFolder'))
    void openFiles(files)
  })

  // PDFs the extension hands over
  const latestOpen = useRef(openFiles)
  useEffect(() => { latestOpen.current = openFiles })
  useEffect(() => {
    if (!ready) return
    return takeFromExtension((message) => {
      if (message.type === 'file') {
        // (a page that was loaded again: as it's there now, unless there's something here that isn't saved)
        const { docs } = store.get()
        if (VIEWING && docs.some(isDirty)) return
        if (VIEWING && docs.length) dispatch({ type: 'close', ids: new Set(docs.map((d) => d.id)) })
        void latestOpen.current([{ file: message.file }]).finally(() => setExpecting(false))
      }
      else setExpecting(false), toast.error(t(({ failed: 'extFailed', notPdf: 'extNotPdf', fileAccess: 'extFileAccess' } as const)[message.trouble], { name: message.name }), { duration: message.trouble === 'fileAccess' ? 20_000 : 6000 })
    })
  }, [ready])

  // A file from another of pdfcat's windows: the one a viewer is opened with, or one read there to be changed here
  const latestTake = useRef<(file: Handed) => void>(undefined)
  useEffect(() => {
    latestTake.current = ({ blob, name, ...file }) => {
      if (VIEWING && store.get().docs.length) return // (loaded again: it's there)
      opening.current++
      void openPdf(blob, name, file).catch(async (e) => {
        if (e instanceof LockedError || isAbort(e)) return openFiles([{ file: new File([blob], name, { type: 'application/pdf' }), handle: file.handle }])
        console.error(e)
        toast.error(t('openFailed', { name }))
      }).finally(() => {
        opening.current--
        setExpecting(false)
      })
    }
  })
  useEffect(() => {
    if (!ready) return
    // (none from pdfcat's own windows: one by the extension, or the system, comes soon, or not at all. In a PDF's page it comes, however long that takes.)
    let timer = 0
    const stop = onHanded((file) => latestTake.current!(file), () => { if (!FRAMED) timer = window.setTimeout(() => setExpecting(false), 4000) })
    return () => { stop(); clearTimeout(timer) }
  }, [ready])
  useEffect(() => { if (ready && docs.length) noteViewer(unsaved) }, [ready, docs.length > 0, unsaved])

  // In the viewer it's offered, once, to have PDFs come here: all of the browser's, which the extension does; without that, those on this computer, as an app
  const withExtension = !!useExtensionVersion(), installable = useInstallable()
  const installApp = async () => { if (await install().catch(() => false)) toast.success(t('installed'), { duration: 15_000 }) }
  useEffect(() => {
    const what = withExtension ? 'default' : 'install', key = `pdfcat:${what}-asked`
    if (!ready || !reading || (!withExtension && !installable) || asked(key)) return
    let gone = false
    const noted = () => { try { localStorage.setItem(key, '1') } catch { /* not allowed */ } }, offer = (text: string, label: string, act: () => void) => toast(text, { id: 'offer', duration: Infinity, onDismiss: noted, action: { label, onClick: () => { noted(); act() } }, cancel: { label: t('defaultNo'), onClick: noted } })
    const timer = setTimeout(() => {
      if (!withExtension) offer(t('installAsk'), t('install'), () => void installApp())
      else void isDefault().then((on) => { if (!gone && !on) offer(t('defaultAsk'), t('defaultSet'), setUpDefault) })
    }, withExtension ? 1500 : 4000) // (the extension may tell of itself yet)
    return () => { gone = true; clearTimeout(timer) }
  }, [ready, !!reading, withExtension, installable])

  // Files opened with the installed app (see public/app.webmanifest): to be read
  useEffect(() => {
    const queue = (window as { launchQueue?: { setConsumer: (take: (params: { files?: NonNullable<Opened['handle']>[] }) => void) => void } }).launchQueue
    if (!ready || !queue) return
    queue.setConsumer(({ files }) => {
      if (!files?.length) return
      void Promise.all(files.map(async (handle) => ({ file: await handle.getFile(), handle }))).then((all) => latestOpen.current(all)).catch((e) => { console.error(e); toast.error(t('extFailed', { name: files[0]!.name })) }).finally(() => setExpecting(false))
    })
  }, [ready])

  const actions = actionsFor(viewing ? new Set() : new Set(shown.flatMap((d) => [...d.selected])))

  // Shortcuts (the keys that go from page to page are in Workspace)
  const onKey = (e: KeyboardEvent) => {
    const target = e.target as Element
    // (from within a form: what's being written is done first)
    if ((e.ctrlKey || e.metaKey) && keyOf(e) === 's' && !e.shiftKey && target.closest?.('[data-fields]')) {
      e.preventDefault()
      ;(target as HTMLElement).blur()
      return void setTimeout(() => void save(shownDocs(store.get())))
    }
    if (asking || images || locked || e.defaultPrevented || target.closest?.('[role=menu]') || (isTyping(target) && !target.matches('[type=range]'))) return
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
      if (key === 'o') done(() => choose(VIEWING ? 'pdf' : 'any'))
      else if (key === 's') done(() => void save(shown))
      else if (key === 'y' || (key === 'z' && e.shiftKey)) done(() => dispatch({ type: 'redo' }))
      else if (key === 'z') done(() => dispatch({ type: 'undo' }))
    } else if (viewing && active && (key === 'arrowleft' || key === 'arrowright') && !e.shiftKey && !e.altKey && !tool && !target.closest?.('[role=radiogroup], [role=separator], [type=range], [data-own-keys]')) {
      const now = active.pages.findIndex((p) => p.id === sightNow()?.pageId) + 1, step = spread === 'one' ? 1 : 2
      done(() => goToPage(Math.max(1, Math.min(active.pages.length, now + (key === 'arrowleft' ? -step : step)))))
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
  const chosenLayout = keptLayout !== 'auto' ? keptLayout : room >= 760 ? 'both' : 'workspace'
  // (the page view needed for something, though only the workspace was chosen: it's there until another is chosen, or the tool is done. What was chosen stays, for the next visit.)
  const [needed, setNeeded] = useState<'tool' | 'page' | null>(null)
  const layout = viewing ? 'view' : chosenLayout === 'workspace' && needed ? (room >= 540 ? 'both' : 'view') : chosenLayout
  const showView = (why: 'tool' | 'page') => { if (chosenLayout === 'workspace') setNeeded((now) => now === 'page' ? now : why) }
  const setLayout = (to: typeof layout) => {
    setNeeded(null)
    if (to === 'workspace') {
      leave()
      setTool(null)
    }
    setKeptLayout(to)
  }
  const endTool = () => {
    setTool(null)
    setNeeded((now) => (now === 'tool' ? null : now))
  }
  const working = ready && docs.length > 0, latestLayout = useRef(layout)
  useLayoutEffect(() => { latestLayout.current = layout })
  useLayoutEffect(() => {
    if (!working) return
    // (as it'll be, with a panel on its way: but for those within, which share it)
    // (after the first time in its own time: a panel dragged wider has it change at every step, and all the pages fitted to it)
    // (the list dragged wider beside both: the workspace takes that up, and the page view follows once it's let go of)
    const measure = (first?: unknown) => draggedPanel() === 'documents' && latestLayout.current === 'both' ? undefined : (first === true ? (set: () => void) => set() : startTransition)(() => setRoom(Math.round(work.current!.getBoundingClientRect().width - side.current!.getBoundingClientRect().width + roomToCome() - roomToCome(work.current))))
    const resized = new ResizeObserver(measure)
    resized.observe(work.current!)
    resized.observe(side.current!)
    measure(true)
    const stop = onFolding(measure)
    return () => {
      stop()
      resized.disconnect()
    }
  }, [working])

  const closed = state.closed.at(-1)
  const controls = (level: Level) => <Controls state={state} level={level} saving={saving} dispatch={dispatch} onSave={() => void save(shown)} elsewhere={VIEWING ? actions.toEdit : actions.toView} />
  const layoutChoice = (
    <Segmented
      label={t('layout')} value={layout} onChange={setLayout}
      options={[{ value: 'workspace', label: t('layoutWorkspace'), icon: LayoutGrid }, { value: 'both', label: t('layoutBoth'), icon: Columns2 }, { value: 'view', label: t('layoutView'), icon: PagesIcon }]}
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
      {VIEWING && <input ref={otherPicker} type="file" data-other hidden onChange={(e) => { const [file] = e.target.files ?? []; e.target.value = ''; if (file) void compareWith(file) }} />}
      <div className="flex min-h-0 flex-1">
        <ToolPanel actions={actions} />
        {/* With the first document opened the panels slide in from their sides, and with the last one closed back out; */}
        {/* what's there before and after lie over each other meanwhile, so neither is squeezed. (Not on a visit's start.) */}
        <div className="relative min-w-0 flex-1 overflow-hidden">
          {(ready || EXPECTING) && (
            <AnimatePresence>
              {ready && docs.length > 0 ? (
                <motion.div key="work" ref={work} initial="hidden" animate="shown" exit="gone" className="absolute inset-0 flex">
                  <motion.div ref={side} variants={from(-40, 0.05)} className="flex">
                    {toRead ? <OutlinePanel doc={toRead} onGo={(pageId, down) => setReveal({ pageId, down, time: performance.now() })} /> : (
                    <DocumentList
                      state={state} head={layoutChoice} dispatch={dispatch} onOpen={() => choose('any')} onClose={askToClose}
                      onSave={(which) => void save(which)} onMerge={() => setAsking({ what: 'merge' })} onView={(doc) => openElsewhere('view', doc)} onCompare={(a, b) => setAsking({ what: 'compare', ids: [a.id, b.id] })} onProperties={(doc) => setAsking({ what: 'properties', id: doc.id })} onLock={(doc) => setAsking({ what: 'protect', id: doc.id })} onExport={(which) => setAsking({ what: 'export', picked: new Set(), ids: which.map((d) => d.id) })}
                      onSplit={(doc) => setAsking({ what: 'split', id: doc.id, picked: doc.selected })} onPrint={(which) => void printDocs(which)}
                    />
                    )}
                  </motion.div>
                  <motion.main variants={rises} inert={layout === 'view'} className="flex min-w-0 flex-1 flex-col overflow-hidden">
                    <Workspace
                      state={state} hidden={layout === 'view'} zoom={zoom} actionsFor={actionsFor} onLevel={setLevel} dispatch={dispatch} onClose={(d) => askToClose([d])} onZoom={setZoom}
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
                  <motion.div variants={from(40, 0.14)} className="flex">
                    {room > 0 && <PreviewPanel layout={layout} level={level} leave={leaveTool} controls={controls} actionsFor={actionsFor} docs={toRead ? [toRead] : shown} room={room}
                      reading={toRead ? {
                        spread, about: `${toRead.id} ${turn}`, head: <ReadingHead doc={toRead} />,
                        middle: <PageNumber doc={toRead} spread={spread} onGo={goToPage} />,
                        foot: <ReadingFoot spread={spread} onSpread={setSpread} paper={paper} onPaper={(to) => changeSmoothly(() => setPaper(to), false)} onTurn={(by) => setTurned((all) => ({ ...all, [toRead.id]: (all[toRead.id] ?? 0) + by }))} />,
                      } : undefined} reveal={reveal} spots={spots} onSpotGone={(id) => setSpots((all) => all.filter((p) => p.id !== id))} tool={tool} onCrop={(crops) => dispatch({ type: 'crop', crops })} onMark={(ids, marks) => dispatch({ type: 'mark', ids, marks })} onProperties={(doc) => setAsking({ what: 'properties', id: doc.id })} onFill={(pageId, name, value) => dispatch({ type: 'fill', pageId, name, value })} signing={signing} onNeeded={() => showView('page')} onClearMarks={(without) => dispatch({ type: 'clearMarks', without })} onMarkup={(pageId, markups, without) => dispatch({ type: 'markup', pageId, markups, without })} onToolEnd={endTool} onGo={goTo} onLink={(url) => setAsking({ what: 'link', url })} />}
                  </motion.div>
                </motion.div>
              ) : loading ? (
                <motion.main key="loading" aria-busy variants={fade} initial="hidden" animate="shown" exit="gone" className="absolute inset-0 flex flex-col">
                  <p role="status" className="text-muted-foreground animate-in fade-in fill-mode-both m-auto flex flex-col items-center gap-4 p-8 text-sm delay-200 duration-300"><Spinner className="size-8" /> {t('opening')}</p>
                </motion.main>
              ) : (
                <motion.main key="empty" variants={grow} initial="hidden" animate="shown" exit="gone" className="absolute inset-0 flex flex-col">
                  <div className="m-auto flex max-w-md flex-col items-center gap-3 p-8 text-center">
                    <h1 className="text-xl font-semibold">{t(viewing ? 'emptyView' : 'emptyTitle')}</h1>
                    <p className="text-muted-foreground text-balance break-keep">{t(viewing ? 'emptyViewText' : 'emptyText')}</p>
                    <Button size="lg" className="mt-3" onClick={() => choose(VIEWING ? 'pdf' : 'any')}><FileUp /> {t('open')}</Button>
                    {/* (how else files get here: by the system, with the app; from the web, with the extension) */}
                    {viewing && installable && <Button variant="outline" size="sm" onClick={() => void installApp()}><MonitorDown /> {t('install')}</Button>}
                    {viewing && <p className="text-muted-foreground mt-4 text-xs leading-relaxed text-balance break-keep">{installable && `${t('installText')} `}{!withExtension && t('emptyViewWeb')}</p>}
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
      <ImagesDialog images={images} over={over === 'usable'} onChange={setImages} onAdd={() => choose('images')} onMake={(...how) => void makePdf(...how)} onClose={() => setImages(null)} />
      <HiddenDialog
        doc={(asking?.what === 'hidden' && docs.find((d) => d.id === asking.id)) || null} onClose={() => setAsking(null)}
        onOpen={(file) => { setAsking(null); void openFiles([{ file }]) }}
        onShow={(found) => {
          // (in what's told about the document: there, where it can be changed too)
          if (found.field && asking?.what === 'hidden') return setAsking({ what: 'properties', id: asking.id, point: found.field })
          setAsking(null)
          const page = docs.flatMap((d) => d.pages).find((p) => p.id === found.pageId), part = found.parts[0], crop = page && turnedOn(page.crop ?? { left: 0, top: 0, width: 1, height: 1 }, page.rotation), at = page && part && turnedOn(part, page.rotation)
          setSpots((all) => [...all.filter((p) => p.id !== found.id), { id: found.id, pageId: found.pageId!, parts: found.parts, whole: found.why.includes('outside') }])
          goTo(found.pageId, at && crop ? Math.max(0, Math.min(1, (at.top - crop.top) / crop.height)) : 0, true)
        }}
      />
      <CompareDialog onOpen={(file) => { setAsking(null); void openFiles([{ file }]) }} docs={[...(other.current ? [other.current] : []), ...docs.filter((d) => !d.missing)]} first={asking?.what === 'compare' ? asking.ids : null} onClose={() => setAsking(null)} />
      <ReferencesDialog doc={(asking?.what === 'references' && docs.find((d) => d.id === asking.id)) || null} onClose={() => setAsking(null)} onShow={async (pageId, down) => {
        const page = docs.flatMap((d) => d.pages).find((p) => p.id === pageId), source = page && getSource(page.sourceId)
        goTo(pageId || null, down, false, page && source ? await entryParts(source, page.index, down).catch(() => []) : undefined)
      }} onOpen={(file) => { setAsking(null); void openFiles([{ file }]) }} />
      <PropertiesDialog point={asking?.what === 'properties' ? asking.point : undefined} doc={(asking?.what === 'properties' && docs.find((d) => d.id === asking.id)) || null} onClose={() => setAsking(null)} onChange={(info) => { if (asking?.what === 'properties') dispatch({ type: 'describe', id: asking.id, info }) }} />
      <UnlockDialog locked={locked} onEnd={() => setLocked(null)} />
      <BreaksDialog docs={asking?.what === 'breaks' ? docs.filter((d) => asking.ids.includes(d.id)) : null} onCancel={() => setAsking(null)} onSave={(which) => { setAsking(null); void save(which, true) }} />
      <ProtectDialog doc={(asking?.what === 'protect' && docs.find((d) => d.id === asking.id)) || null} onClose={() => setAsking(null)} />
      <LinkDialog url={asking?.what === 'link' ? asking.url : null} onClose={() => setAsking(null)} />
      <ExportDialog
        docs={asking?.what === 'export' ? (asking.ids ? docs.filter((d) => asking.ids!.includes(d.id)) : shown) : null} picked={asking?.what === 'export' ? asking.picked : new Set()} onExport={(what) => void exportPages(what)} onClose={() => setAsking(null)}
      />
      {/* (with the images' dialog open, that shows it) */}
      <DropTarget over={images ? null : over} />
      <Toaster />
      <Tooltips />
    </div>
  )
}

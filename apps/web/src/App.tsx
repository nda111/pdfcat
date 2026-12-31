import { cn } from 'cn'
import type { MenuItem } from '@corecat/ui/components/action-menu'
import { Button } from '@corecat/ui/components/button'
import { Segmented } from '@corecat/ui/components/segmented'
import { Toaster } from '@corecat/ui/components/toaster'
import { Tooltips } from '@corecat/ui/components/tooltips'
import { ChangingText } from '@corecat/ui/components/changing-text'
import { ZoomControl } from '@corecat/ui/components/zoom-control'
import { isTyping, keyOf } from '@corecat/ui/lib/keys'
import { draggedPanel, onFolding, roomToCome } from '@corecat/ui/lib/folding'
import { Loading } from '@corecat/ui/components/loading'
import { changeSmoothly } from '@corecat/ui/lib/smoothly'
import { fade, transitions } from '@corecat/ui/motion'
import { AppWindow, ScrollText, LibraryBig, ArrowRightToLine, Columns2, CopyX, FileUp, HardDrive, Info, LayoutGrid, Link2, Menu, PencilRuler, Undo2, X } from 'lucide-react'
import { AnimatePresence, motion, type Variants } from 'motion/react'
import { startTransition, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { toast } from 'sonner'
import { allText } from './all-text'
import { COMMANDS, commandFor, FOR_READING, sub, usable, type Actions, type CommandId } from './commands'
import { CompareDialog } from './CompareView'
import { Controls, type Level } from './Controls'
import { saveRoom, SaveRoom, type SaveHow } from './SaveButton'
import { CloseDialog, CodeDialog, ExportDialog, ImagesDialog, LinkDialog, MergeDialog, SplitDialog, type PickedImage } from './dialogs'
import { DocumentList } from './DocumentList'
import { Drawer } from './Drawer'
import { NO_EXTENSIONS, useCompact, useHeld, usePhone } from './compact'
import { allDocs, isDirty, merge, newDocument, partOf, shownDocs, undoStep, usedSources, type OpenDocument } from './documents'
import { DropTarget, useFileDrop } from './DropTarget'
import { type Moved, moveOn, readPdf, readWeb, isDefault, setUpDefault, takeFromExtension, useExtensionVersion } from './extension'
import { chooseFiles, isImage, isPdf, isWriting, type Opened } from './files'
import { HiddenDialog } from './HiddenDialog'
import { OutlinePanel } from './OutlinePanel'
import { addViewTools, setControls } from './view-control'
import { Command } from './Command'
import { closeCommand, openCommand } from '@corecat/ui/ask'
import { currentLang, t, useLang } from './i18n'
import { PagesIcon } from './icons'
import { inTurn, isAbort, job, jobStore } from './jobs'
import { Jobs } from './Jobs'
import { useKept } from './kept'
import type { MarkKind } from './Marking'
import type { ImageLayout } from './pdf/images'
import { readImages, readPages } from './pdf/read-pages'
import { build as fileOf, fileName, askForExport, askForPlace, exportAs, hasFile, download, NoTextError, pictureOf, print, saveDocuments, savePages, type Export } from './pdf/save'
import { closeSource, drawnFirst, getSource, LockedError, openSource, sourceIds } from './pdf/source'
import type { LockInfo } from './pdf/protect'
import type { Signature } from './pdf/signs'
import type { Hidden } from './pdf/hidden'
import { isWhole, isWrapped, mended, signaturesIn, unlocked, write } from './pdf/write'
import { fileId, keepPlace, onSight, recallPlace, sightNow, type Paper, type Place, type Spread } from './reading'
import { PageNumber, ReadingFoot, ReadingHead } from './ReadingBars'
import { ReferencesDialog } from './references/ReferencesDialog'
import { BibcatPlace } from './BibcatPlace'
import { BibDialog } from './BibDialog'
import { paperToBibcat, relatedInBibcat } from './bibcat'
import { whenInMyFiles } from './paper-pdf'
import { family } from '@corecat/client'
import { accountKey, startHub } from './hub'
import { accountDoc, dataKey, onSignedOut, onSigningOut, startAccount, useAccount } from './account'
import { onLeaving } from './Account'
import { askVault, VaultDialog } from '@corecat/ui/components/vault-dialog'
import { confirm, ConfirmHost } from '@corecat/ui/components/confirm'
import { vaultWords, VaultForgotDialog } from './VaultForgot'
import { ShelfDeleteDialog, ShelfDialog } from './ShelfDialog'
import { FirstConnectHost } from './FirstConnect'
import { DriveHost, pickFolder } from '@corecat/ui/drive'
import { DRIVE, FilesError } from '@corecat/client/files'
import { ClashDialog, DriveDialog, lastPlace, wentTo, type Clash } from './DriveDialog'
import { accountCame, driveNow, fetched, files as driveFiles, keptNodes, folderOf, onRenamed, sealedAs, hasDrive, heldAs, linked, nameOf, nodeAt, remembered, NotInPlace, nowOf, putIn, saveHeldNode, saveNode, taken, useDrive, type Node } from './drive'
import { docKeys, fetchPdf, idOf, itemOf, put, remove as removeFromShelf, saveBack, saveHeld, shelf } from './shelf'
import { heldFor, hold, letGo } from './held'
import { sealFile } from '@corecat/client/vault'
import { clearViewers, noteViewer, onHanded, openWindow, EXPECTING, FRAMED, IN_PLACE, VIEWING, type Handed } from './windows'
import { BreaksDialog, ProtectDialog, UnlockDialog, type Locked } from './Locks'
import type { Tone } from './scan/flatten'
import { scanned } from './scan/scan'
import { runPipeline } from './pipeline'
import { servePdfcatTools } from './page-tools'
import { PipelineDialog, type Run } from './PipelineDialog'
import { WebDialog } from './WebDialog'
import { CompressDialog } from './Compress'
import { FixDialog, type Fixing } from './Fixing'
import { OcrComing } from './ocr/Coming'
import { ExtensionOffer } from './ExtensionOffer'
import { fix, needsFixing, plansFor } from './fixing'
import { FlattenDialog } from './Flatten'
import type { Code } from './pdf/codes'
import { FontMissingError } from './pdf/ghost'
import { PropertiesDialog } from './Properties'
import { turnedOn } from './markup'
import { entryParts } from './pdf/cited'
import { PreviewPanel, type Reveal } from './PreviewPanel'
import { useAskChanges } from './AskChanges'
import type { Spot } from './page-layers'
import { dropSource, keepSource } from './session'
import { start, store, writing } from './store'
import { ToolPanel } from './ToolPanel'
import { ViewerTabs } from './ViewerTabs'
import { columnsAt, columnsNear, Workspace, ZOOM, zoomForColumns } from './Workspace'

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

/** The server has no room left for it (the account's quota, or its disk) */
const isFull = (e: unknown) => e instanceof FilesError && e.status === 507
type Asking = { what: 'fix'; how: 'scan' | 'tilt'; id: string; picked: ReadonlySet<string>; at?: string } | { what: 'close'; ids: string[] } | { what: 'breaks'; ids: string[]; how: SaveHow } | { what: 'split'; id: string; picked: ReadonlySet<string> } | { what: 'merge' | 'pipeline' | 'web' | 'address' | 'shelf' | 'drive' } | { what: 'properties' | 'protect' | 'compress' | 'flatten' | 'hidden'; id: string; /** what's to be pointed out in it */ point?: Hidden['field'] } | { what: 'compare'; ids: readonly [string, string] } | { what: 'link'; url: string } | { what: 'code'; code: Code } | { what: 'references' | 'bibtex'; id: string } | { what: 'export'; picked: ReadonlySet<string>; /** those alone, rather than the ones shown */ ids?: string[] }


// (this page answers askcat's page tools while it's open: page-tools.ts)
servePdfcatTools()

export function App() {
  useLang()
  const state = useSyncExternalStore(store.subscribe, store.get)
  const [ready, setReady] = useState(false)
  const [kept, setKept] = useState(false) // what's done is there again on the next visit
  const [zoom, setZoom] = useKept<number>('zoom', 100)
  const [reveal, setReveal] = useState<Reveal | null>(null), [spots, setSpots] = useState<Spot[]>([])
  const [saving, showSaving] = useState(false), busy = useRef(false)
  /** (`busy`: at once, for a second press that comes before it's drawn) */
  const setSaving = (on: boolean) => { busy.current = on; showSaving(on) }
  const [asking, setAsking] = useState<Asking | null>(null)
  const account = useAccount(), drive = useDrive(), [clashes, setClashes] = useState<Clash[]>([]), [offShelfAsk, setOffShelfAsk] = useState<string[] | null>(null)
  const [tool, setTool] = useState<'crop' | 'markup' | 'ocrReview' | 'images' | 'ask' | MarkKind | null>(null) // what's being done in the page view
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
  const together = useRef<OpenDocument[] | null>(null), waitsFor = useRef(0) // (those opened now are shown together, once all are there)
  const [tabsPicked, setPickedTabs] = useState<ReadonlySet<string>>(new Set()), pickedTabs = useMemo(() => new Set(state.docs.filter((d) => tabsPicked.has(d.id)).map((d) => d.id)), [state.docs, tabsPicked])
  const leaving = useRef(false), notMoved = useRef<() => void>(undefined)
  // In a viewer opened for a file, that's waited for: until it's there, or it's plain that none comes
  const [expecting, setExpecting] = useState(EXPECTING), comes = useSyncExternalStore(jobStore.subscribe, () => (VIEWING ? jobStore.get().find((j) => j.kind === 'open')?.progress : undefined)), loading = VIEWING && (expecting || comes !== undefined)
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
  const fixes = asking?.what === 'fix' ? asking : null, fixed = fixes && docs.find((d) => d.id === fixes.id), toFix = fixes && fixed ? { how: fixes.how, doc: fixed, picked: fixes.picked, at: fixes.at } : null
  const toSplit = (asking?.what === 'split' && docs.find((d) => d.id === asking.id)) || null

  const notKept = (e: unknown) => {
    console.error(e)
    setKept(false)
    toast.warning(t('notKept'), { duration: 10_000 })
  }
  // (askcat's changes to a file open here, followed: AskChanges.tsx)
  const askChanged = useAskChanges({ kept, notKept })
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
    const ask = (e: BeforeUnloadEvent) => { if (!leaving.current && (VIEWING || !kept || writing)) e.preventDefault() } // (a viewer closed is its file closed)
    window.addEventListener('beforeunload', ask)
    return () => window.removeEventListener('beforeunload', ask)
  }, [unsaved, kept])

  /** Opens a PDF there is (or was made just now: then it isn't saved yet) */
  async function openPdf(blob: Blob, name: string, { lock, from = blob, signatures: known, handle, saved = true, quietly, progress, signal, shelf }: { /** the bookshelf's file it is (shelf.ts) */ shelf?: string; /** (told already) */ signatures?: Signature[]; /** what its lock was, taken off now */ lock?: LockInfo; /** the file as it was with that */ from?: Blob; handle?: Opened['handle']; saved?: boolean; quietly?: boolean; progress?: (done: number) => void; signal?: AbortSignal } = {}) {
    const source = await openSource(blob, handle, progress && ((done) => progress(done * 0.95)), signal), signatures = known ?? (saved ? await signaturesIn(from).catch((e) => { console.error(e); return [] }) : [])
    if (lock) source.lock = lock
    if (signatures.length) source.signatures = signatures
    if (kept) await keepSource(source).catch(notKept)
    const doc: OpenDocument = { ...newDocument(name, source.id, source.sizes.length, saved), ...(shelf && { shelf }) }
    const others = store.get().docs.length > 0
    // (where it was read is known before it's seen)
    if (VIEWING && !earlier.current.has(doc.id)) earlier.current.set(doc.id, (await recallPlace(source).catch(() => null)) ?? { page: 0, down: 0 })
    if (together.current) together.current.push(doc)
    else dispatch({ type: 'open', doc, quietly })
    if (doc.pages.length) void drawnFirst().then(() => offerFixing(doc))
    if (signatures.length) toast.info(t('signedOpen', { name: signatures.map((x) => x.name).filter(Boolean).join(', ') || String(signatures.length) }), { duration: 8000, action: { label: t('look'), onClick: () => setAsking({ what: 'properties', id: doc.id }) } })
    if (quietly && others) toast.success(t('made', { name }), { duration: 10_000, action: { label: t('look'), onClick: () => dispatch({ type: 'show', id: doc.id, mode: 'only' }) } })
  }

  /** What's behind the viewer's + */
  const more = { file: () => choose('pdf'), address: () => setAsking({ what: 'address' }), ...(account && { shelf: () => void showServerFiles() }) }
  /** A PDF on the web, read by the extension (a page may not) */
  async function openAddress(url: string) {
    setAsking(null)
    toast.loading(t('addressReading'), { id: 'address', duration: 60_000 })
    if (!(await readPdf(url))) toast.error(t('extOld'), { id: 'address', duration: 12_000 })
  }
  const choose = (what: Parameters<typeof chooseFiles>[0]) => void chooseFiles(what, picker.current!).then(openFiles)
  // The other CSW Studio apps asking pdfcat to open a PDF at an address (through the user's server, or another tab here): read by the
  // extension, as the address one gives here is (a page may not fetch another site's file). The hub put in first, as this page has it
  // (hub.ts); the plugin on the server says pdfcat answers `open`
  useEffect(() => {
    void startHub().then(startAccount)
    family.answer('open', async (body) => {
      const url = String((body as { url?: unknown } | null)?.url ?? '')
      try { if (!/^https?:$/.test(new URL(url).protocol)) return { ok: false, reason: 'address' } } catch { return { ok: false, reason: 'address' } }
      toast.loading(t('addressReading'), { id: 'address', duration: 60_000 })
      if (await readPdf(url)) return { ok: true }
      toast.dismiss('address')
      return { ok: false, reason: 'extension' }
    })
  }, [])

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
      // (each a tab. In a PDF's own page there's only that: the others have windows of their own.)
      const here = !FRAMED ? pdfs : store.get().docs.length || opening.current ? [] : pdfs.slice(0, 1), others = pdfs.filter((f) => !here.includes(f))
      // (there that address is of the one: with more, the tab goes on at pdfcat's own)
      if (others.length && FRAMED && store.get().docs.length) {
        toast.loading(t('viewerMoves'), { id: 'moves', duration: Infinity })
        // (whatever comes between, they're opened: in windows of their own then)
        const instead = (why: 'viewerNotMoved' | 'extOld') => { notMoved.current = undefined; leaving.current = false; toast.dismiss('moves'); toast.error(t(why), { duration: 12_000 }); openViewers(others) }
        notMoved.current = () => instead('viewerNotMoved')
        try {
          const now = sightNow()?.top, there = await Promise.all(store.get().docs.map(async (d) => { const { blob, name, saved } = await handed(d), page = d.pages.findIndex((p) => p.id === now?.pageId); return { blob, name, moved: { unsaved: !saved, ...(page >= 0 && { place: { page, down: now!.down } }) } } }))
          leaving.current = true // (what isn't saved goes along)
          if (!(await moveOn([...there, ...others.map(({ file }) => ({ blob: file, name: file.name, moved: {} }))]))) instead('extOld')
          else setTimeout(() => notMoved.current?.(), 20_000) // (this page is long gone by then)
        } catch (e) {
          console.error(e)
          instead('viewerNotMoved')
        }
      } else if (others.length) openViewers(others)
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
            // A damaged one is opened as what can be made of it: not saved yet, and never over the file itself
            const mending = async () => {
              const blob = await mended(file).catch((e) => { console.error(e); return null })
              if (!blob) return false
              signal.throwIfAborted()
              await openPdf(blob, name, { saved: VIEWING, progress, signal })
              toast.warning(t('mended', { name }), { duration: 12_000 })
              return true
            }
            if (!(await isWhole(file)) && (await mending())) return
            return openPdf(file, name, { handle, progress, signal }).catch(async (e) => {
              if (e instanceof LockedError) return unlocking(e.needs)
              if (isAbort(e) || !(await mending())) throw e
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
  async function makePdf(which: PickedImage[], layout: ImageLayout, ocr: boolean, scan: Tone | null) {
    setImages(null)
    opening.current++
    const first = which[0]!.file.name.replace(/\.\w+$/, ''), given = which.map((i) => i.file)
    const name = `${which.length > 1 ? t('imagesName', { name: first, n: String(which.length - 1) }) : first}.pdf`
    try {
      await job(ocr ? 'ocr' : 'make', name, async (progress, signal) => {
        const files: Blob[] = scan ? [] : given
        if (scan) for (const [i, { file, edges }] of which.entries()) { files.push(await scanned(file, edges ?? null, scan, 2600, signal)); progress(((i + 1) / which.length) * (ocr ? 0.3 : 0.9)) }
        const words = ocr ? await inTurn(() => readImages(files, (done) => progress(scan ? 0.3 + 0.7 * done : done), signal), signal) : undefined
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

  /** Reads the text on pages that have none (scans), or in the pictures of those that have, and lays it over them. Pages picked are read again, if they were before. */
  const beingRead = useRef(new Set<string>()) // (asked for once more meanwhile, they're not read twice)
  async function ocrPages(picked: ReadonlySet<string>) {
    const pages = shown.flatMap((d) => d.pages.filter((p) => (!picked.size || picked.has(p.id)) && !beingRead.current.has(p.id)))
    if (!pages.length) return void toast.info(t('ocrAlready'))
    pages.forEach((p) => beingRead.current.add(p.id))
    const from = shown.filter((d) => d.pages.some((p) => pages.includes(p)))
    opening.current++
    try {
      await job('ocr', from.map((d) => d.name).join(', '), async (progress, signal) => {
        const read = await readPages(pages, picked.size > 0, progress, signal)
        if (!read) return void toast.info(t('ocrNone'))
        if (kept) await keepSource(read.source).catch(notKept)
        dispatch({ type: 'lay', over: read.over })
        toast.success(read.doubtful ? t('ocrDoneDoubt', { n: String(read.over.size), m: String(read.doubtful) }) : t('ocrDone', { n: String(read.over.size) }), read.doubtful ? { duration: 10_000, action: { label: t('ocrReviewShort'), onClick: () => { showView('tool'); setTool('ocrReview') } } } : undefined)
      })
    } catch (e) {
      if (isAbort(e)) return
      console.error(e)
      toast.error(t('ocrFailed'))
    } finally {
      pages.forEach((p) => beingRead.current.delete(p.id))
      opening.current--
    }
  }

  /** Straightens pages, and evens out their light: what each needs is found out first, if that isn't told */
  async function fixPages(what: Fixing) {
    const ids = new Set(what.pages.map((p) => p.id)), of = () => store.get().docs.filter((d) => d.pages.some((p) => ids.has(p.id)))
    opening.current++
    try {
      await job('fix', of().map((d) => d.name).join(', '), async (progress, signal) => {
        const plans = 'plan' in what ? new Map(what.pages.map((p) => [p.id, what.plan])) : await plansFor(what.pages, what, (done) => progress(done * 0.8), signal)
        // (as they are by now: one goes on working meanwhile)
        for (const doc of of()) {
          const { pages, made } = await fix(doc, plans, signal)
          if (kept) for (const source of made) await keepSource(source).catch(notKept)
          dispatch({ type: 'replace', pages })
        }
        toast.success(t('fixDone', { n: String(plans.size) }), { action: { label: t('undo'), onClick: () => dispatch({ type: 'undo' }) } })
      })
    } catch (e) {
      if (isAbort(e)) return
      console.error(e)
      toast.error(t('fixFailed'))
    } finally {
      opening.current--
    }
  }
  /** One of scans that could be better is told about: nothing's done to it unasked */
  const offerFixing = (doc: OpenDocument) => void needsFixing(doc, new AbortController().signal).then((needs) => {
    if (needs && store.get().docs.some((d) => d.id === doc.id)) toast(t('fixOffer', { name: doc.name }), { id: `fix ${doc.id}`, duration: 15_000, action: { label: t('scanFix'), onClick: () => setAsking({ what: 'fix', how: 'scan', id: doc.id, picked: new Set() }) } })
  }).catch(console.error)

  /** Does all of a pipeline's steps to copies of documents, and to files that aren't opened here: into files, or opened here as not saved yet */
  async function runSteps({ pipeline, all, documents, files: given, to, makes }: Run) {
    const opened: string[] = []
    try {
      // (asked for right after the click: the browser allows it only then)
      const place = to === 'files' ? await askForPlace(documents[0] ?? given[0]!.name, pipeline.name, makes === 1) : undefined
      if (place === null) return
      setAsking(null)
      opening.current++
      await job('pipeline', pipeline.name, async (progress, signal) => {
        const docs = [...documents]
        for (const file of given) { const source = await openSource(file, undefined, undefined, signal); opened.push(source.id); docs.push(newDocument(file.name, source.id, source.sizes.length)) }
        const files = await runPipeline(pipeline, all, docs, t('merged'), progress, signal)
        if (place) await place.put(files)
        else for (const { name, blob } of files) await openPdf(blob, name, { saved: false, signal })
        toast.success(t('pipelineDone', { name: pipeline.name, n: String(files.length) }))
      }).finally(() => { opened.forEach(closeSource); opening.current-- })
    } catch (e) {
      if (isAbort(e)) return
      const font = e instanceof FontMissingError
      if (!font) console.error(e)
      toast.error(t(font ? 'ghostFont' : 'pipelineFailed'))
    }
  }

  async function exportPages(what: Export) {
    try {
      const to = await askForExport(what)
      if (!to) return
      setAsking(null)
      opening.current++ // (a file may be made for it on the way)
      await job('export', to.name, (progress, signal) => exportAs(what, to, progress, signal)).finally(() => opening.current--)
      if (!NO_EXTENSIONS) toast.success(t('saved', { name: to.name })) // (a phone's browser tells of the download itself)
    } catch (e) {
      if (isAbort(e)) return
      const font = e instanceof FontMissingError
      if (!(e instanceof NoTextError) && !font) console.error(e)
      toast.error(font ? t('ghostFont') : e instanceof NoTextError ? t('exportNoText') : t('saveFailed', { name: '' }))
    }
  }

  /** Whether it's a file on the user's server (My files, or an older server's bookshelf), to be saved there */
  const onServer = (d: OpenDocument) => !!d.shelf && !!(nodeAt(d.shelf) ?? itemOf(d.shelf))
  const broken = (which: OpenDocument[]) => which.filter((d) => getSource(d.baseId)?.signatures?.length && (d.pages !== d.original || d.info) && isDirty(d) && d.original)
  /** dbcat's there to save to (until the server has said it isn't) */
  const toDrive = !!account && drive !== false
  /** Saved the way chosen, at the button, in a document's menu or in the question as it's closed. True: all of them are */
  async function saveAs(how: SaveHow, which: OpenDocument[], anyway = false): Promise<boolean> {
    if (busy.current || !which.length) return false
    if (how === 'place' || how === 'download') return save(which, anyway, false, how === 'download')
    if (how === 'copy') return putInDrive(which.filter((d) => d.shelf), { copy: true })
    if (!anyway && broken(which).length) { setAsking({ what: 'breaks', ids: which.map((d) => d.id), how }); return false }
    // (where, asked first for those not there yet: called off, nothing's saved)
    const into = which.filter((d) => !d.missing && !d.shelf), rest = which.filter((d) => !into.includes(d))
    if (into.length && !(await putInDrive(into))) return false
    return !rest.length || save(rest, true)
  }
  async function save(which: OpenDocument[], anyway = false, /** (My files) though another version was saved meanwhile */ over = false, /** to files, those with a place too: one of dbcat's is only copied so, its changes still to be saved there */ anew = false) {
    if (busy.current || !which.length) return false
    // (their signatures cover the files as they were)
    const breaks = anyway ? [] : broken(which)
    if (breaks.length) {
      setAsking({ what: 'breaks', ids: which.map((d) => d.id), how: anew ? 'download' : 'place' })
      return false
    }
    setSaving(true)
    let saved = 0, at = which[0]
    // (told of each way: nothing else tells of a save to dbcat; a phone's browser tells of a download itself)
    const told = (some: OpenDocument[], one: 'drivePut' | 'saved', many: 'drivePutMany' | 'savedMany') => { if (some.length) toast.success(some.length > 1 ? t(many, { n: String(some.length) }) : t(one, { name: some[0]!.name })) }
    const kept: OpenDocument[] = [], tellKept = () => (driveNow() || kept.some((d) => nodeAt(d.shelf)) ? told(kept, 'drivePut', 'drivePutMany') : told(kept, 'saved', 'savedMany'))
    try {
      const there = (d: OpenDocument) => !anew && onServer(d)
      if (!anew && which.some((d) => d.shelf)) await remembered()
      const toFiles = (files: OpenDocument[]) => saveDocuments(files, (doc, size) => {
        saved++
        if (!anew || !doc.shelf) dispatch({ type: 'saved', id: doc.id, pages: doc.pages, info: doc.info, size })
      }, anew)
      // (the account's data isn't here yet, so neither is where they go: waited for, the rest saved first (a file is only asked for right
      // after the press). Not come: downloaded, so there's a copy, and still to be saved in their place)
      let first = true
      if (!anew && !accountDoc() && which.some((d) => d.shelf && !onServer(d))) {
        const own = which.filter((d) => !d.shelf), waiting = new Set(which.filter((d) => d.shelf).map((d) => d.id))
        if (own.length) { at = own[0]; first = await toFiles(own); if (first && !NO_EXTENSIONS) told(own, 'saved', 'savedMany') }
        const came = await accountCame()
        which = store.get().docs.filter((d) => waiting.has(d.id)) // (as they are by now; none that was closed meanwhile)
        if (!came) {
          for (const doc of which) { at = doc; download(await fileOf(doc), fileName(doc.name)) }
          const nodes = new Set(await keptNodes(which.map((d) => d.shelf!))), names = (some: OpenDocument[]) => some.map((d) => d.name).join(', ')
          const inDrive = which.filter((d) => nodes.has(d.shelf!)), onShelf = which.filter((d) => !nodes.has(d.shelf!))
          if (inDrive.length) toast.warning(t('driveNotYet', { name: names(inDrive) }), { duration: 15_000 })
          if (onShelf.length) toast.warning(t('shelfNotYet', { name: names(onShelf) }), { duration: 15_000 })
          return false
        }
      }
      // (those from the bookshelf: back there, in their place; the rest to files)
      const clashes: Clash[] = []
      // (a locked one whose key isn't here any more (the page loaded again): the vault opened again for it)
      const shut = which.filter((d) => there(d) && (nodeAt(d.shelf) ?? itemOf(d.shelf!))?.locked && !docKeys.has(d.shelf!))
      if (shut.length) {
        const key = await askVault()
        if (!key) return false
        for (const d of shut) docKeys.set(d.shelf!, key)
      }
      for (const doc of which.filter(there)) {
        at = doc
        const blob = await fileOf(doc)
        if (nodeAt(doc.shelf)) {
          try { await saveNode(doc.shelf!, blob, over) } catch (e) { if (!(e instanceof NotInPlace)) throw e; clashes.push({ doc, why: e.why }); continue }
        } else await saveBack(doc.shelf!, blob, doc.pages.length)
        kept.push(doc)
        dispatch({ type: 'saved', id: doc.id, pages: doc.pages, info: doc.info, size: blob.size })
      }
      tellKept()
      const files = which.filter((d) => !there(d))
      at = files[0] ?? at
      const finished = (!files.length || await toFiles(files)) && first
      if (clashes.length) {
        setClashes(clashes)
        return false
      }
      if (finished && !NO_EXTENSIONS) told(files, 'saved', 'savedMany')
      return finished
    } catch (e) {
      console.error(e)
      toast.error(isFull(e) ? t('driveFull') : t('saveFailed', { name: (saved ? which.filter((d) => !d.shelf)[saved] : at)?.name ?? '' }))
      return false
    } finally {
      setSaving(false)
    }
  }

  function close(which: OpenDocument[]) {
    setAsking(null)
    dispatch({ type: 'close', ids: new Set(which.map((d) => d.id)) })
    // (it can be had back for a moment; the button does nothing once something else was done since)
    const closing = store.get().closed.at(-1)
    if (!closing?.docs.some((d) => which.includes(d))) return
    toast(t('closedSome', { name: which.length > 1 ? t('closedMany', { n: String(which.length) }) : which[0]!.name }), { id: 'closed', duration: 6000, action: { label: t('reopenIt'), onClick: () => { const now = store.get(); if (now.closed.at(-1) === closing && now.step === closing.step) dispatch({ type: 'undo' }) } } })
  }
  // ---- My files, on the user's server (drive.ts; dbcat's), or an older server's bookshelf (shelf.ts)
  async function showServerFiles() {
    const has = await hasDrive()
    if (has === null) return void toast.error(t('driveAway'))
    setAsking({ what: has ? 'drive' : 'shelf' })
  }
  // (one open here renamed in the window: its tab's called that too)
  // (its PDF put in My files as it was added to bibcat: it's that file from now on. Not if it was saved or put elsewhere meanwhile, or
  // another open here is that file already)
  useEffect(() => whenInMyFiles((was, node) => {
    const all = store.get().docs, doc = all.find((d) => d.id === was.id)
    if (!doc || doc.shelf !== was.shelf || doc.saved !== was.saved || doc.savedInfo !== was.savedInfo || all.some((d) => d.id !== doc.id && d.shelf === node.id)) return
    nowOf(node)
    dispatch({ type: 'shelve', id: doc.id, shelf: node.id })
    if (fileName(doc.name) !== node.name) dispatch({ type: 'rename', id: doc.id, name: node.name })
  }), [])
  useEffect(() => onRenamed((id, name) => { for (const d of store.get().docs) if (d.shelf === id && d.name !== name) dispatch({ type: 'rename', id: d.id, name }) }), [])
  /** Opened from My files (the vault opened first for those locked), each among the documents, saved back there */
  async function openNodes(nodes: Node[]) {
    const closed = nodes.filter((n) => n.locked && !docKeys.has(n.id)), key = closed.length ? await askVault() : null
    if (closed.length && !key) return
    for (const n of nodes) {
      const there = store.get().docs.find((d) => d.shelf === n.id)
      if (there) { dispatch({ type: 'show', id: there.id, mode: 'only' }); continue }
      let called = n.name_locked ? t('driveLocked') : n.name
      try {
        const mine = n.locked || n.name_locked ? docKeys.get(n.id) ?? key ?? undefined : undefined
        const { node, name } = await taken(n, mine)
        called = name
        // (opening: files no document needs yet aren't let go of meanwhile, the one being opened among them, as for any other opening)
        opening.current++
        try { await job('open', name, async () => openPdf(await fetched(node, mine), name, { shelf: node.id })) } finally { opening.current-- }
        if (node.locked && mine) docKeys.set(node.id, mine)
      } catch (e) { if (!isAbort(e)) { console.error(e); toast.error(t('driveOpenFailed', { name: called })) } }
    }
  }
  /** Found by what it's about (MeaningSearch): its PDF opened, at that page */
  async function openAt(file: string, page: number, name: string) {
    const n = await driveFiles.get(file).catch(() => null)
    if (!n) return void toast.error(t('driveOpenFailed', { name }))
    await openNodes([n])
    const to = store.get().docs.find((d) => d.shelf === n.id)?.pages[page - 1]
    if (to) requestAnimationFrame(() => showInPreview(to.id))
  }
  /** Put in My files, in the folder picked, as they are now (locked with the vault, if that's picked there), and that's where they're saved from then
   *  on; or (`copy`) only a copy of it as it is now, the document itself left as it was */
  async function putInDrive(which: OpenDocument[], { copy = false } = {}): Promise<boolean> {
    const some = which.filter((d) => !d.missing && (copy || !d.shelf)), one = some.length === 1 ? some[0]! : null
    if (!some.length) return false
    // (the server not reached: told, what's chosen otherwise (Download) still there to be)
    const has = await hasDrive()
    if (!has) { toast.error(t(has === false ? 'driveNone' : 'driveAway')); return false }
    await remembered()
    const now = one && copy ? nodeAt(one.shelf) : undefined
    // (locked already: its copy is too, never put there in the clear; else asked in the popup)
    const kept = some.flatMap((d) => (copy && nodeAt(d.shelf)?.locked ? [d.shelf!] : [])), lockedToo = new Set(kept)
    const to = await pickFolder({ ...(!kept.length && { lock: true }), title: t(copy ? 'driveCopy' : 'driveSaveTo'), name: one ? (copy ? t('driveCopyName', { name: one.name.replace(/\.pdf$/i, '') }) : fileName(one.name)) : undefined, start: now?.parent ?? lastPlace() })
    if (!to) return false
    wentTo(to.folder.id)
    const locked = !!to.locked, key = locked || kept.some((id) => !docKeys.has(id)) ? await askVault() : undefined
    if (key === null) return false
    let n = 0
    setSaving(true)
    for (const doc of some) {
      const name = one ? fileName(to.name) : fileName(doc.name)
      try {
        const blob = await fileOf(doc), mine = locked ? key : lockedToo.has(doc.shelf ?? '') ? docKeys.get(doc.shelf!) ?? key : undefined
        const node = await putIn({ ...to.upload, ...(one && !to.replace && { name }) }, blob, name, { key: mine, under: doc.id })
        n++
        if (copy) continue
        // (a new version of one that's open here already: that one isn't it any more, as what it has is an earlier one)
        for (const d of store.get().docs) if (d.id !== doc.id && d.shelf === node.id) dispatch({ type: 'shelve', id: d.id, shelf: null })
        nowOf(node, mine)
        dispatch({ type: 'shelve', id: doc.id, shelf: node.id })
        if (fileName(doc.name) !== name) dispatch({ type: 'rename', id: doc.id, name })
        const saved = store.get().docs.find((d) => d.id === doc.id)
        if (saved) dispatch({ type: 'saved', id: doc.id, pages: doc.pages, info: saved.info, size: blob.size })
      } catch (e) { console.error(e); toast.error(isFull(e) ? t('driveFull') : t('drivePutFailed', { name: doc.name })); if (isFull(e)) break }
    }
    setSaving(false)
    if (n) toast.success(n > 1 ? t('drivePutMany', { n: String(n) }) : t('drivePut', { name: one ? fileName(to.name) : fileName(some[0]!.name) }))
    return n === some.length
  }
  /** Opened from it: fetched (the vault opened first for those locked), each among the documents, marked as the shelf's */
  async function openFromShelf(ids: string[]) {
    const items = ids.flatMap((id) => shelf().find((i) => i.id === id) ?? [])
    // (the vault's password asked, once for those locked: its key kept for each while it's open, to be saved locked again)
    const key = items.some((i) => i.locked && !docKeys.has(i.id)) ? await askVault() : null
    if (items.some((i) => i.locked && !docKeys.has(i.id)) && !key) return
    for (const item of items) {
      const there = store.get().docs.find((d) => d.shelf === item.id)
      if (there) { dispatch({ type: 'show', id: there.id, mode: 'only' }); continue }
      const name = shelf().find((i) => i.id === item.id)?.shownName || 'document.pdf'
      try {
        const mine = item.locked ? docKeys.get(item.id) ?? key! : undefined
        await job('open', name, async () => openPdf(await fetchPdf(item.id, mine), name, { shelf: item.id }))
        if (mine) docKeys.set(item.id, mine)
      } catch (e) { if (!isAbort(e)) { console.error(e); toast.error(t('shelfOpenFailed', { name })) } }
    }
  }
  /** Put on it, as they are now (locked with the vault, if asked), and marked as the shelf's from then on */
  async function putOnShelf(which: OpenDocument[], locked: boolean) {
    const key = locked ? await askVault() : null
    if (locked && !key) return
    for (const doc of which.filter((d) => !d.shelf && !d.missing)) {
      try {
        const blob = await fileOf(doc), first = doc.pages[0]
        const thumb = first ? await pictureOf(first, doc.pages, 'image/jpeg', 30).then((b) => new Promise<string>((done) => { const r = new FileReader(); r.onload = () => done(String(r.result)); r.readAsDataURL(b) })).catch(() => undefined) : undefined
        // (marked first, so its row shows it syncing as it goes up; unmarked again if it doesn't get there)
        const id = idOf()
        dispatch({ type: 'shelve', id: doc.id, shelf: id })
        try { await put(blob, { name: fileName(doc.name), pages: doc.pages.length, thumb, key: key ?? undefined, id }) } catch (e) { dispatch({ type: 'shelve', id: doc.id, shelf: null }); throw e }
        if (key) docKeys.set(id, key) // (open here: saved locked again without the password asked)
        dispatch({ type: 'saved', id: doc.id, pages: doc.pages, info: doc.info, size: blob.size })
        toast.success(t('shelfPut', { name: doc.name }))
      } catch (e) { console.error(e); toast.error(t('shelfPutFailed', { name: doc.name })) }
    }
  }
  /** Taken off it (the server's file deleted: no key needed), and those open of it are this browser's own from now on */
  async function offShelf(ids: string[]) {
    for (const id of ids) {
      try {
        await removeFromShelf(id)
        for (const d of store.get().docs.filter((x) => x.shelf === id)) dispatch({ type: 'shelve', id: d.id, shelf: null })
      } catch (e) { console.error(e); toast.error(t('shelfRemoveFailed')) }
    }
  }
  // (signed out: the account's documents out of this browser, as all its data (corecat's rule); those with changes not saved put aside for
  // that account first (held.ts: locked as their file is), and saved when it's signed in again, never to another)
  const setAside = async (ask: boolean) => {
    const key = dataKey(), asNode = await heldAs(key), there = new Set((await heldFor(key)).map((h) => h.shelf)), lost: string[] = []
    let vault: Awaited<ReturnType<typeof askVault>> | undefined
    for (const doc of store.get().docs.filter((d) => d.shelf && isDirty(d) && !d.missing)) {
      const id = doc.shelf!, node = asNode(id), item = node ?? itemOf(id)
      if (!item) continue
      // (a locked one's is put aside locked: its key, or the vault opened for it while the person's there to; not there any more (the page
      // loaded again), and not put aside before: told)
      let docKey = docKeys.get(id)
      if (item.locked && !docKey && ask) { vault ??= await askVault(); docKey = vault ?? undefined }
      if (item.locked && !docKey) { if (!there.has(id)) lost.push(doc.name); continue }
      const blob = await fileOf(doc)
      await hold({
        key, shelf: id, name: fileName(doc.name), pages: doc.pages.length, locked: item.locked, ...(node && { node }),
        blob: item.locked ? await sealFile(docKey!, new Uint8Array(await blob.arrayBuffer()), node ? DRIVE : `file ${id}`) : blob,
      })
    }
    return lost
  }
  useEffect(() => onSigningOut(async () => { const lost = await setAside(false); if (lost.length) toast.error(t('driveLost', { name: lost.join(', ') }), { duration: 30_000 }) }), [])
  // (about to be signed out from here (the account's dialog): put aside while this page still has their keys)
  useEffect(() => onLeaving(async () => {
    const lost = await setAside(true)
    // (the vault not opened: forgotten, maybe. Signed out all the same, if the person says so)
    return !lost.length || confirm({ title: t('driveLeave'), text: t('driveLeaveText', { name: lost.join(', ') }), ok: t('driveLeaveGo'), cancel: t('cancel'), danger: true })
  }), [])
  useEffect(() => onSignedOut(() => {
    docKeys.clear()
    const theirs = store.get().docs.filter((d) => d.shelf)
    if (theirs.length) { dispatch({ type: 'close', ids: new Set(theirs.map((d) => d.id)) }); toast.info(t('shelfSignedOut', { n: String(theirs.length) })) }
  }), [])
  // (a locked document's key kept only while it's open here)
  useEffect(() => { for (const id of [...docKeys.keys()]) if (!docs.some((d) => d.shelf === id)) docKeys.delete(id) }, [docs])
  // (signed in again as the account whose documents were held: saved to its bookshelf now)
  useEffect(() => {
    const key = accountKey()
    if (!account || !key) return
    void heldFor(key).then(async (held) => {
      let n = 0
      const beside: string[] = []
      for (const h of held) {
        // (still open here with those changes: not signed out after all)
        if (store.get().docs.some((d) => d.shelf === h.shelf && isDirty(d))) { await letGo(h); continue }
        try {
          if (h.node) { if (await saveHeldNode(h.shelf, h.blob, h.name, h.node) === 'beside') beside.push(h.name); else n++ } else if (await saveHeld(h.shelf, h.blob, h.pages)) n++
          await letGo(h)
        } catch (e) { console.error(e) }
      }
      if (n) toast.success(t('shelfHeldSaved', { n: String(n) }))
      if (beside.length) toast.info(t('driveHeldBeside', { name: beside.join(', ') }), { duration: 15_000 })
    }, console.error)
  }, [!!account])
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
      if (name && !NO_EXTENSIONS) toast.success(t('saved', { name })) // (a phone's browser tells of the download itself)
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
    return { blob, name: fileName(doc.name), of: nodeAt(doc.shelf), handle: source?.handle, saved: VIEWING ? !isDirty(doc) : true, ...(asInFile && { lock: source?.lock, signatures: source?.signatures }) }
  }
  /** One of them, to be read: in a window of its own. Or what's read here, to be changed: among the editor's documents. */
  const openElsewhere = (to: 'view' | 'edit', doc: OpenDocument) => {
    if (IN_PLACE) leaving.current = true // (this page goes, and what's in it is kept: Back brings it again)
    if (!openWindow(to, () => handed(doc))) toast.error(t('windowBlocked'))
  }
  /** Files for viewers, each with its window: the browser may let only one be opened at a click, and asks for another for the next */
  function openViewers(files: Opened[]) {
    const left = files.filter(({ file, handle }, i) => i > 0 || !openWindow('view', async () => ({ blob: file, name: file.name, handle, saved: true })))
    if (left.length) toast(t('openNext', { name: left[0]!.file.name }), { duration: 20_000, action: { label: t('open'), onClick: () => openViewers(left) } })
  }
  // In the viewer, a document is gone on with where it was left: on this visit, or on an earlier one
  const changed = useRef<{ id: string | null; time: number }>({ id: null, time: 0 }), places = useRef(new Map<string, Place>()), earlier = useRef(new Map<string, Place>()), reading = viewing && ready && active && !active.missing ? active : null
  // (known before it's turned to)
  useEffect(() => {
    if (viewing && ready) for (const d of docs) if (!earlier.current.has(d.id) && getSource(d.baseId)) void recallPlace(getSource(d.baseId)!).then((place) => { earlier.current.set(d.id, place ?? { page: 0, down: 0 }) }).catch(() => {})
  }, [viewing, ready, docs.length])
  // (turned to, it's there before anything else of it is seen)
  useLayoutEffect(() => {
    const place = reading && changed.current.id !== reading.id && (places.current.get(reading.id) ?? earlier.current.get(reading.id)), to = place && reading.pages[Math.min(place.page, reading.pages.length - 1)]
    if (to) setReveal({ pageId: to.id, down: place.down, still: true, time: performance.now() })
  }, [reading?.id])
  useEffect(() => {
    if (!reading || changed.current.id === reading.id) return
    changed.current = { id: reading.id, time: performance.now() }
    let gone = false
    const go = ({ page, down }: Place) => requestAnimationFrame(() => requestAnimationFrame(() => { const to = reading.pages[Math.min(page, reading.pages.length - 1)]; if (!gone && to) setReveal((now) => (now && now.time > changed.current.time ? now : { pageId: to.id, down, still: true, time: performance.now() })) })) // (gone somewhere meanwhile, it stays there)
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
  // (lent to askcat's view tools, view-control.ts: a place shown, a document in front, the layout, the outline; and the tools, while it's here)
  const viewing_ = useRef({ toRead: null as OpenDocument | null, compact: false })
  useEffect(() => setControls({
    reveal: (pageId, down, flash) => { showView('page'); setReveal({ pageId, down, within: down > 0, ...(flash?.length && { flash }), time: performance.now() }) },
    show: (id) => dispatch({ type: 'show', id, mode: 'only' }),
    layout: (to) => { setNeeded(null); setKeptLayout(to) },
    outline: () => { if (!viewing_.current.toRead) return false; if (viewing_.current.compact) { setDrawer('side'); setDrawerTab('side') } return true },
  }), [])
  useEffect(() => addViewTools(), [])

  /** What can be done, to some pages (those selected, or the one a menu is open for) and besides */
  function actionsFor(picked: ReadonlySet<string>): Actions {
    const actions: Actions = { makePdf: () => choose('make'), ...(!viewing && { pipeline: () => setAsking({ what: 'pipeline' }) }), ...(!viewing && { web: () => setAsking({ what: 'web' }) }), ...(viewing ? { ...(active && { toEdit: () => openElsewhere('edit', active) }) } : active && !active.missing && { toView: () => openElsewhere('view', active) }) }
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
      const start = (which: 'crop' | 'markup' | 'ocrReview' | 'images' | 'ask' | MarkKind) => () => {
        // (its button once more: it's put away, and what's only been chosen in it isn't done)
        if (tool === which) {
          if (which === 'markup') leave()
          return endTool()
        }
        leave()
        if (!viewing && (picked.size !== selectedCount || shown.some((d) => [...d.selected].some((id) => !picked.has(id))))) dispatch({ type: 'selectThese', ids: picked })
        showView('tool')
        setTool(which)
        ;(document.activeElement as HTMLElement | null)?.blur() // (the keys are for that now)
      }
      actions.crop = start('crop')
      actions.images = start('images')
      actions.ask = start('ask')
      actions.markup = start('markup')
      actions.sign = () => {
        if (tool !== 'markup') start('markup')()
        setSigning((n) => n + 1)
      }
      actions.watermark = start('watermark')
      actions.numbering = start('numbering')
      actions.selectAll = () => dispatch({ type: 'selectAll' })
      actions.print = () => void printDocs(shown)
      actions.ocr = () => void ocrPages(picked)
      if (shown.some((d) => d.pages.some((p) => p.over))) actions.ocrReview = start('ocrReview')
      actions.hidden = () => setAsking({ what: 'hidden', id: active.id })
      actions.references = () => setAsking({ what: 'references', id: active.id })
      actions.bibtex = () => setAsking({ what: 'bibtex', id: active.id })
      actions.bibcat = () => void paperToBibcat(active)
      actions.related = () => void relatedInBibcat(active)
      actions.protect = () => setAsking({ what: 'protect', id: active.id })
      actions.compress = () => setAsking({ what: 'compress', id: active.id })
      actions.scan = () => setAsking({ what: 'fix', how: 'scan', id: active.id, picked, at: sightNow()?.pageId })
      actions.tilt = () => setAsking({ what: 'fix', how: 'tilt', id: active.id, picked, at: sightNow()?.pageId })
      actions.flatten = () => setAsking({ what: 'flatten', id: active.id })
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
    if (viewing && active && docs.length < 2) actions.compare = () => void chooseOther()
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
  const latestOpen = useRef(openFiles), gathered = useRef<{ file: File; moved: Moved }[]>([]), taking = useRef<Promise<unknown>>(Promise.resolve())
  useEffect(() => { latestOpen.current = openFiles })
  useEffect(() => {
    if (!ready) return
    return takeFromExtension((message) => {
      if (message.type === 'file' || (message.type === 'trouble' && message.trouble === 'web')) toast.dismiss('web')
      if (message.type === 'file' || message.type === 'trouble') toast.dismiss('address')
      if (message.type === 'coming') {
        // (however long it takes; if nothing comes of it after all, that's seen in the end)
        clearTimeout(waitsFor.current)
        waitsFor.current = window.setTimeout(() => setExpecting(false), 60_000)
      } else if (message.type === 'file' && message.moved?.of) {
        // Those of a viewer that goes on here: opened once all are there, and only the last of them is shown
        gathered.current.push({ file: message.file, moved: message.moved })
        if (gathered.current.length < message.moved.of) return
        const all = gathered.current.splice(0)
        void (async () => {
          const opened: OpenDocument[] = (together.current = [])
          opening.current++
          try {
            for (const { file, moved } of all) {
              const before = opened.length
              if (moved.unsaved) await openPdf(file, file.name, { saved: false }).catch((e) => { console.error(e); toast.error(t('openFailed', { name: file.name })) })
              else await latestOpen.current([{ file }])
              if (moved.place && opened[before]) places.current.set(opened[before].id, moved.place)
            }
          } finally {
            together.current = null
            opening.current--
            for (const doc of opened) dispatch({ type: 'open', doc })
            setExpecting(false)
          }
        })()
      } else if (message.type === 'file') {
        // (pictures another site didn't give)
        if (message.file.type === 'text/html') void message.file.slice(0, 2_000_000).text().then((text) => { const n = Number(/<meta name="pdfcat-missing" content="(\d+)"/.exec(text)?.[1] ?? 0); if (n) toast.info(t('webMissing', { n: String(n) }), { duration: 10_000 }) })
        // (one after another: the last is the one that's read)
        const { file, moved } = message
        taking.current = taking.current.then(async () => {
          const { docs } = store.get(), only = docs.length === 1 ? docs[0]! : null
          if (moved) {
            if (moved.place) await keepPlace(file, moved.place).catch(() => {})
            if (moved.unsaved) return void (await openPdf(file, file.name, { saved: false }))
          } else if (VIEWING && only) {
            // (a page that was loaded again: it's there already. Another by now, it's that, unless there's something here that isn't saved.)
            const source = getSource(only.baseId)
            if (isDirty(only) || (source && (await fileId(source.blob)) === (await fileId(file)))) return
            dispatch({ type: 'close', ids: new Set([only.id]) })
          }
          await latestOpen.current([{ file }])
        }).catch(console.error).finally(() => setExpecting(false))
      } else if (message.type === 'not moved') notMoved.current?.()
      else setExpecting(false), toast.error(t(({ failed: 'extFailed', notPdf: 'extNotPdf', fileAccess: 'extFileAccess', web: 'webFailed' } as const)[message.trouble], { name: message.name }), { duration: message.trouble === 'fileAccess' ? 20_000 : 6000 })
    })
  }, [ready])

  // A file from another of pdfcat's windows: the one a viewer is opened with, or one read there to be changed here
  const latestTake = useRef<(file: Handed) => void>(undefined)
  useEffect(() => {
    latestTake.current = ({ blob, name, node, of, ...file }) => {
      if (VIEWING && store.get().docs.length) return // (loaded again: it's there)
      opening.current++
      // (one of the person's files on the server: saved back there. Only one open here is that file: they'd be saved over each other)
      const before = new Set(store.get().docs.map((d) => d.id))
      void openPdf(blob, name, file).then(async () => {
        const doc = store.get().docs.find((d) => !before.has(d.id)), id = of?.id ?? (typeof node === 'string' ? node : undefined)
        if (!doc || !id) return
        if (of) nowOf(of)
        else if (!(await linked(id, blob)) || !store.get().docs.some((d) => d.id === doc.id)) return
        for (const d of store.get().docs) if (d.id !== doc.id && d.shelf === id) dispatch({ type: 'shelve', id: d.id, shelf: null })
        dispatch({ type: 'shelve', id: doc.id, shelf: id })
      }).catch(async (e) => {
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
    const stop = onHanded((file) => latestTake.current!(file), () => { if (!FRAMED && !waitsFor.current) waitsFor.current = window.setTimeout(() => setExpecting(false), 4000) })
    return () => { stop(); clearTimeout(waitsFor.current); waitsFor.current = 0 }
  }, [ready])
  useEffect(() => { if (ready && docs.length) noteViewer(unsaved) }, [ready, docs.length > 0, unsaved])

  // In the viewer it's offered, once, to have all of the browser's PDFs come here, where the extension is (without it, the extension is: see ExtensionOffer.tsx)
  const withExtension = !!useExtensionVersion()
  useEffect(() => {
    const key = 'pdfcat:default-asked'
    if (!ready || !reading || !withExtension || asked(key)) return
    let gone = false
    const noted = () => { try { localStorage.setItem(key, '1') } catch { /* not allowed */ } }, offer = (text: string, label: string, act: () => void) => toast(text, { id: 'offer', duration: Infinity, onDismiss: noted, action: { label, onClick: () => { noted(); act() } }, cancel: { label: t('defaultNo'), onClick: noted } })
    const timer = setTimeout(() => void isDefault().then((on) => { if (!gone && !on) offer(t('defaultAsk'), t('defaultSet'), setUpDefault) }), 1500)
    return () => { gone = true; clearTimeout(timer) }
  }, [ready, !!reading, withExtension])

  // Files opened with the installed app (see public/app.webmanifest): to be read
  useEffect(() => {
    const queue = (window as { launchQueue?: { setConsumer: (take: (params: { files?: NonNullable<Opened['handle']>[] }) => void) => void } }).launchQueue
    if (!ready || !queue) return
    queue.setConsumer(({ files }) => {
      if (!files?.length) return
      void Promise.all(files.map(async (handle) => ({ file: await handle.getFile(), handle }))).then((all) => latestOpen.current(all)).catch((e) => { console.error(e); toast.error(t('extFailed', { name: files[0]!.name })) }).finally(() => setExpecting(false))
    })
  }, [ready])

  const there = useMemo(() => docs.filter((d) => !d.missing), [docs])
  const actions = actionsFor(viewing ? new Set() : new Set(shown.flatMap((d) => [...d.selected])))

  // Shortcuts (the keys that go from page to page are in Workspace)
  const onKey = (e: KeyboardEvent) => {
    const target = e.target as Element
    // (Ctrl+S again, over the ▾'s menu: not the browser's own)
    if ((e.ctrlKey || e.metaKey) && keyOf(e) === 's' && target.closest?.('[role=menu]')) return e.preventDefault()
    // (from within a form: what's being written is done first)
    if ((e.ctrlKey || e.metaKey) && keyOf(e) === 's' && !e.shiftKey && target.closest?.('[data-fields]')) {
      e.preventDefault()
      ;(target as HTMLElement).blur()
      return void setTimeout(() => void save(shownDocs(store.get())))
    }
    if (viewing && active && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && keyOf(e) === 'w' && !asking && !locked && !images && !target.closest?.('[role=menu]')) {
      e.preventDefault()
      return askToClose(pickedTabs.size > 1 ? docs.filter((d) => pickedTabs.has(d.id)) : [active])
    }
    if (asking || images || locked || e.defaultPrevented || target.closest?.('[role=menu]') || (isTyping(target) && !target.matches('[type=range]'))) return
    const key = keyOf(e)
    const done = (act: () => void) => {
      e.preventDefault()
      act()
    }
    if (key === 'c' && (getSelection()?.toString() || allText())) return // (text selected in the preview: that's copied)
    const command = commandFor(e)
    const run = command && actions[command]
    if (run) return done(run)
    if (e.ctrlKey || e.metaKey) {
      if (key === 'o') done(() => { if (e.shiftKey && account) void showServerFiles(); else choose(VIEWING ? 'pdf' : 'any') })
      else if (key === 's') done(() => void save(shown))
      else if (key === 'y' || (key === 'z' && e.shiftKey)) done(() => dispatch({ type: 'redo' }))
      else if (key === 'z') done(() => dispatch({ type: 'undo' }))
    } else if (viewing && active && docs.length > 1 && e.shiftKey && !e.altKey && (key === 'arrowleft' || key === 'arrowright') && !tool) done(() => showTab(docs[(docs.indexOf(active) + (key === 'arrowleft' ? -1 : 1) + docs.length) % docs.length]!.id))
    else if (viewing && active && (key === 'arrowleft' || key === 'arrowright') && !e.shiftKey && !e.altKey && !tool && !target.closest?.('[role=radiogroup], [role=separator], [type=range], [data-own-keys]')) {
      const now = active.pages.findIndex((p) => p.id === sightNow()?.pageId) + 1, step = spread === 'one' ? 1 : 2
      done(() => goToPage(Math.max(1, Math.min(active.pages.length, now + (key === 'arrowleft' ? -step : step)))))
    } else if (key === 'escape' && selectedCount) done(() => dispatch({ type: 'selectThese', ids: new Set() }))
  }
  /** What can be done with one of the viewer's tabs, or all those picked if it's among them */
  function tabMenu(doc: OpenDocument): MenuItem[][] {
    const some = pickedTabs.has(doc.id) && pickedTabs.size > 1 ? docs.filter((d) => pickedTabs.has(d.id)) : [doc], others = docs.filter((d) => !some.includes(d)), after = docs.slice(docs.findLastIndex((d) => some.includes(d)) + 1), one = some.length === 1 && !doc.missing
    // (csw-studio task 07: open / view; the paper's own in Paper ▸; closing last, Close itself at the end)
    return usable([
      [
        { label: t('tabWindow'), icon: AppWindow, run: one ? () => openElsewhere('view', doc) : undefined },
        { label: t('toEdit'), icon: PencilRuler, run: one ? () => openElsewhere('edit', doc) : undefined },
        { label: t('properties'), icon: Info, focuses: true, run: one ? () => setAsking({ what: 'properties', id: doc.id }) : undefined },
      ],
      [sub('menuPaper', ScrollText, [
        { ...COMMANDS.references, label: t('references'), run: one ? () => setAsking({ what: 'references', id: doc.id }) : undefined },
        { ...COMMANDS.bibtex, label: t('bibtex'), run: one ? () => setAsking({ what: 'bibtex', id: doc.id }) : undefined },
        { ...COMMANDS.bibcat, label: t('bibcatAdd'), run: one ? () => void paperToBibcat(doc) : undefined },
        { ...COMMANDS.related, label: t('bibcatRelated'), run: one ? () => void relatedInBibcat(doc) : undefined },
      ])],
      [
        { label: t('tabsCloseAfter'), icon: ArrowRightToLine, run: after.length ? () => askToClose(after) : undefined },
        { label: t('tabsCloseOthers'), icon: CopyX, run: others.length ? () => askToClose(others) : undefined },
        { label: some.length > 1 ? t('tabsClose', { n: String(some.length) }) : t('closeIt'), icon: X, shortcut: 'Alt+W', key: { key: 'w', alt: true }, run: () => askToClose(some) },
      ],
    ])
  }
  /** Another of the viewer's files (a tool in hand is put away: it was for that one) */
  function showTab(id: string) {
    leave()
    setTool(null)
    dispatch({ type: 'show', id, mode: 'only' })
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
  // (on a small screen there's no room for both side by side: one or the other)
  const compact = useCompact(), phone = usePhone(), mostPerRow = phone ? 3 : 5, [drawer, setDrawer] = useState<'tools' | 'side' | null>(null), [drawerTab, setDrawerTab] = useState<'tools' | 'side'>('tools')
  // (askcat's window, Command.tsx: the cat's speech bubble in the viewer too (no side panel since 2026-12-31). Not on a small
  //  screen, where there's no room beside them: there it's the sheet it is everywhere)
  // (whether it's open now: not kept for the next visit, as the bubble isn't opened by itself)
  const [askPanel, setAskPanel] = useState<'open' | 'shut'>('shut')
  if (viewing && active && !compact) actions.askPanel = () => (askPanel === 'open' ? closeCommand() : openCommand())
  const chosenLayout = compact && keptLayout === 'both' ? 'view' : keptLayout !== 'auto' ? keptLayout : room >= 760 && !compact ? 'both' : 'workspace'
  viewing_.current = { toRead, compact }
  // (the page view needed for something, though only the workspace was chosen: it's there until another is chosen, or the tool is done. What was chosen stays, for the next visit.)
  const [needed, setNeeded] = useState<'tool' | 'page' | null>(null)
  const layout = viewing ? 'view' : chosenLayout === 'workspace' && needed ? (room >= 540 && !compact ? 'both' : 'view') : chosenLayout
  const showView = (why: 'tool' | 'page') => { if (chosenLayout === 'workspace') setNeeded((now) => now === 'page' ? now : why) }
  // (the page view gone to on this visit, and from what: Back goes there again)
  const [cameFrom, setCameFrom] = useState<'workspace' | 'both' | null>(null)
  const setLayout = (to: typeof layout) => {
    setNeeded(null)
    if (to !== 'view') setCameFrom(null)
    else if (layout !== 'view') setCameFrom(layout)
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

  // The editor on a phone: it's all there, but it's said once where it's easier
  useEffect(() => {
    if (!phone || VIEWING || !working) return
    try {
      if (sessionStorage.getItem('pdfcat:big-screen')) return
      sessionStorage.setItem('pdfcat:big-screen', '1')
    } catch { /* not kept: said each time */ }
    toast(t('bigScreen'), { duration: 8000 })
  }, [phone, working])
  // (another document chosen to be shown: what it was chosen in is done with. Not one closed, with others left in the list to go on with)
  const counted = useRef(docs.length)
  useEffect(() => {
    const closing = docs.length < counted.current
    if (compact && !(closing && docs.length)) setDrawer(null)
  }, [state.activeId])
  useEffect(() => { counted.current = docs.length }) // (after that: how many there were before)
  // The system's Back, on a phone or a tablet: what's held here, the latest first (a tool's changes are done, as when another tool is taken)
  useHeld(working && !viewing && layout === 'view' && (!!cameFrom || needed === 'page'), () => setLayout(cameFrom ?? 'workspace'))
  useHeld(selectedCount > 0, () => dispatch({ type: 'selectThese', ids: new Set() }))
  useHeld(viewing && pickedTabs.size > 0, () => setPickedTabs(new Set()))
  useHeld(!!tool, () => { leave(); endTool() })
  useHeld(!!drawer, () => setDrawer(null))
  /** Beside the pages: the sections of what's read, or the documents (`full`: as wide as that, in the drawer) */
  const besides = (full?: number) => (
                    toRead ? <OutlinePanel doc={toRead} full={full} onGo={(pageId, down) => { setReveal({ pageId, down, time: performance.now() }); if (full) setDrawer(null) }} /> : (
                    <DocumentList full={full}
                      state={state} head={layoutChoice} dispatch={dispatch} onOpen={() => choose('any')} onClose={askToClose}
                      onSave={(which, how) => void saveAs(how, which)} toDrive={toDrive} onMerge={() => setAsking({ what: 'merge' })} onView={(doc) => openElsewhere('view', doc)} onCompare={(a, b) => setAsking({ what: 'compare', ids: [a.id, b.id] })} onProperties={(doc) => setAsking({ what: 'properties', id: doc.id })} onLock={(doc) => setAsking({ what: 'protect', id: doc.id })} onExport={(which) => setAsking({ what: 'export', picked: new Set(), ids: which.map((d) => d.id) })}
                      onSplit={(doc) => setAsking({ what: 'split', id: doc.id, picked: doc.selected })} onPrint={(which) => void printDocs(which)} onReferences={(doc) => setAsking({ what: 'references', id: doc.id })} onBibtex={(doc) => setAsking({ what: 'bibtex', id: doc.id })} onBibcat={(doc) => void paperToBibcat(doc)}
                      onShelf={() => void showServerFiles()} onPutOnShelf={(which, locked) => void putOnShelf(which, locked)} onOffShelf={(ids) => setOffShelfAsk(ids)}
                    />
                    )
  )
  const closed = state.closed.at(-1)
  // (which of its two places one goes to is said, so neither is taken for the other; what its folder's called, once that's known)
  const alone = shown.length === 1 ? shown[0]! : null, node = nodeAt(alone?.shelf), [folder, setFolder] = useState<string | null>(null)
  useEffect(() => {
    let off = false
    setFolder(null)
    if (node) void folderOf(node).then((name) => { if (!off) setFolder(name) })
    return () => { off = true }
  }, [node?.id, node?.parent])
  const where = !toDrive ? undefined : alone?.shelf && folder ? t('saveInDrive', { folder }) : shown.every((d) => d.shelf) ? t('driveSaveTo') : shown.some((d) => d.shelf) ? t('saveEach') : t(shown.every(hasFile) ? 'saveInFile' : 'download')
  const controls = (level: Level) => <Controls state={state} level={level} saving={saving} dispatch={dispatch} drive={toDrive} where={where} onSave={(how) => void saveAs(how, shown)} elsewhere={VIEWING ? actions.toEdit : actions.toView} />
  const layoutChoice = (
    <Segmented
      label={t('layout')} value={layout} onChange={setLayout}
      options={[{ value: 'workspace' as const, label: t('layoutWorkspace'), icon: LayoutGrid }, ...(compact ? [] : [{ value: 'both' as const, label: t('layoutBoth'), icon: Columns2 }]), { value: 'view' as const, label: t('layoutView'), icon: PagesIcon }]}
    />
  )
  return (
    <SaveRoom.Provider value={saveRoom(toDrive)}>
    <div data-compact={compact ? (working && (tool || !viewing) ? 'two' : 'one') : undefined} className="flex h-dvh flex-col overflow-hidden transition-[padding] duration-200"
      >
      {ready && <Command docs={shown} open={docs} active={active} reading={viewing && !compact && toRead ? toRead : undefined} onPage={goToPage} startOpen={askPanel === 'open'}
        onOpen={(open) => setAskPanel(open ? 'open' : 'shut')} onSave={toRead && toDrive ? () => void saveAs('drive', [toRead]) : undefined} />}
      <input
        ref={picker} type="file" multiple hidden disabled={!ready}
        onChange={(e) => {
          void openFiles([...(e.target.files ?? [])].map((file) => ({ file })))
          e.target.value = '' // (so the same file can be chosen again)
        }}
      />
      {VIEWING && <input ref={otherPicker} type="file" data-other hidden onChange={(e) => { const [file] = e.target.files ?? []; e.target.value = ''; if (file) void compareWith(file) }} />}
      <AnimatePresence initial={false}>{viewing && docs.length > 1 && active && <ViewerTabs key="tabs" docs={docs} active={active.id} onShow={showTab} onClose={askToClose} more={more} picked={pickedTabs} onPick={setPickedTabs} onOrder={(ids) => dispatch({ type: 'orderDocs', ids })} menuFor={tabMenu} />}</AnimatePresence>
      <div className="flex min-h-0 flex-1">
        {!compact && <ToolPanel actions={actions} on={tool} />}
        {/* With the first document opened the panels slide in from their sides, and with the last one closed back out; */}
        {/* what's there before and after lie over each other meanwhile, so neither is squeezed. (Not on a visit's start.) */}
        <div className="relative min-w-0 flex-1 overflow-hidden">
          {(ready || EXPECTING) && (
            <AnimatePresence>
              {ready && docs.length > 0 ? (
                <motion.div key="work" ref={work} initial="hidden" animate="shown" exit="gone" className="absolute inset-0 flex">
                  <motion.div ref={side} variants={from(-40, 0.05)} className="flex">
                    {!compact && besides()}
                  </motion.div>
                  <motion.main variants={rises} inert={layout === 'view'} className="flex min-w-0 flex-1 flex-col overflow-hidden">
                    <Workspace
                      state={state} hidden={layout === 'view'} zoom={zoom} actionsFor={actionsFor} onLevel={setLevel} dispatch={dispatch} onClose={(d) => askToClose([d])} onZoom={compact ? (to) => setZoom(zoomForColumns(columnsNear(to, room, mostPerRow), room)) : setZoom}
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
                      {compact ? (
                        // (on a small screen, how many pages there are in a row, rather than a zoom)
                        <div role="radiogroup" aria-label={t('perRow')} className="ml-auto flex items-center gap-1">
                          <span className="mr-1">{t('perRow')}</span>
                          {Array.from({ length: mostPerRow }, (_, i) => i + 1).map((n) => (
                            <button key={n} type="button" role="radio" aria-checked={columnsAt(zoom, room) === n} onClick={() => setZoom(zoomForColumns(n, room))} className={cn('size-5 rounded-full text-[11px] font-medium tabular-nums transition-colors', columnsAt(zoom, room) === n ? 'bg-primary text-primary-foreground' : 'hover:bg-muted')}>{n}</button>
                          ))}
                        </div>
                      ) : <ZoomControl zoom={zoom} {...ZOOM} label={t('size')} text={{ zoom: t('zoom'), reset: t('zoomReset') }} className="ml-auto" onChange={setZoom} />}
                    </footer>
                  </motion.main>
                  {/* (in the viewer, what's over its heads is at its own end: the askcat panel may be beside it) */}
                  <motion.div variants={from(40, 0.14)} className={cn('flex', toRead && 'relative')}>
                    {room > 0 && <PreviewPanel layout={layout} level={level} leave={leaveTool} controls={controls} actionsFor={actionsFor} docs={toRead ? [toRead] : shown} room={room}
                      reading={toRead ? {
                        spread, about: `${toRead.id} ${turn}`, head: <ReadingHead doc={toRead} more={docs.length < 2 ? more : undefined} />,
                        middle: <PageNumber doc={toRead} spread={spread} onGo={goToPage} />,
                        foot: <ReadingFoot spread={spread} onSpread={setSpread} paper={paper} onPaper={(to) => changeSmoothly(() => setPaper(to), false)} onTurn={(by) => setTurned((all) => ({ ...all, [toRead.id]: (all[toRead.id] ?? 0) + by }))} />,
                      } : undefined} reveal={reveal} spots={spots} onSpotGone={(id) => setSpots((all) => all.filter((p) => p.id !== id))} tool={tool} onLay={(pageId, over, made) => { if (kept) void keepSource(made).catch(notKept); dispatch({ type: 'lay', over: new Map([[pageId, over]]) }) }} onCrop={(crops) => dispatch({ type: 'crop', crops })} onMark={(ids, marks) => dispatch({ type: 'mark', ids, marks })} onProperties={(doc) => setAsking({ what: 'properties', id: doc.id })} onFill={(pageId, name, value) => dispatch({ type: 'fill', pageId, name, value })} signing={signing} onNeeded={() => showView('page')} onClearMarks={(without) => dispatch({ type: 'clearMarks', without })} onMarkup={(pageId, markups, without) => dispatch({ type: 'markup', pageId, markups, without })} onToolEnd={endTool} onGo={goTo} onLink={(url) => setAsking({ what: 'link', url })} onCode={(code) => setAsking({ what: 'code', code })} />}
                  </motion.div>
                </motion.div>
              ) : loading ? (
                // (corecat's loading look: the circle with pdfcat's logo; it takes over from index.html's own without a blink. While the file's on its
                // way (the extension says nothing of how far), it turns; once it's here and being read, how far that is, filling a ring)
                <motion.main key="loading" aria-busy exit={{ opacity: 0 }} className="absolute inset-0 flex flex-col">
                  <Loading label={t('opening')} progress={comes} name="pdfcat" />
                </motion.main>
              ) : (
                <motion.main key="empty" variants={grow} initial="hidden" animate="shown" exit="gone" className="absolute inset-0 flex flex-col">
                  <div className="m-auto flex w-full max-w-md min-w-0 flex-col items-center gap-3 p-8 text-center">
                    <h1 className="text-xl font-semibold">{t(viewing ? 'emptyView' : 'emptyTitle')}</h1>
                    <p className="text-muted-foreground text-balance break-keep">{t(viewing ? 'emptyViewText' : 'emptyText')}</p>
                    <Button size="lg" className="mt-3" onClick={() => choose(VIEWING ? 'pdf' : 'any')}><FileUp /> {t('open')}</Button>
                    {viewing && withExtension && <Button variant="outline" size="sm" onClick={more.address}><Link2 /> {t('address')}</Button>}
                    {/* (the bookshelf, connected: what's on the user's server, to open from) */}
                    {account && <Button id="shelf-empty" variant="outline" size="sm" onClick={() => void showServerFiles()}>{drive === false ? <><LibraryBig /> {t('shelf')}</> : <><HardDrive /> {t('driveOpenFrom')}</>}</Button>}
                    {/* (how else files get here: by the system, with the app; from the web, with the extension) */}
                    {viewing && !NO_EXTENSIONS && <p className="text-muted-foreground mt-4 text-xs leading-relaxed text-balance break-keep">{!withExtension && t('emptyViewWeb')}</p>}
                    {closed && <Button variant="ghost" size="sm" title="Ctrl+Z" className="text-muted-foreground max-w-full" onClick={() => dispatch({ type: 'undo' })}><Undo2 /> <span className="truncate">{t('reopen', { name: closed.docs.map((d) => d.name).join(', ') })}</span></Button>}
                  </div>
                  <Jobs />
                  {/* (who made it, at the foot of the page while it has room for that) */}
                  <footer className="text-muted-foreground/80 shrink-0 pb-3 text-center text-[11px]">© 2026 Yu Geunhyeok · <a href="privacy.html" target="_blank" rel="noopener" className="hover:text-foreground underline-offset-2 hover:underline">{t('aboutPrivacy')}</a> · <a href="https://github.com/nda111/pdfcat" target="_blank" rel="noopener noreferrer" className="hover:text-foreground underline-offset-2 hover:underline">GitHub</a></footer>
                </motion.main>
              )}
            </AnimatePresence>
          )}
        </div>
      </div>

      {compact && (
        <>
          {/* (where the heads begin, which leave room for it) */}
          <Button variant="ghost" size="icon" aria-label={t('menu')} title={t('menu')} aria-expanded={!!drawer} className="bg-background/90 fixed top-1.5 left-1.5 z-30" onClick={() => setDrawer(drawerTab)}><Menu /></Button>
          {/* beside it: the tool in hand put away; or, in the editor, the pages small or one by one */}
          {working && (tool ? (
            <Button variant="ghost" size="icon" aria-label={t('toolOff')} title={t('toolOff')} className="bg-background/90 text-primary fixed top-1.5 left-11 z-30" onClick={() => actions[tool]?.()}><X /></Button>
          ) : !viewing && (
            <Button
              variant="ghost" size="icon" aria-label={t(layout === 'workspace' ? 'layoutView' : 'layoutWorkspace')} title={t(layout === 'workspace' ? 'layoutView' : 'layoutWorkspace')} className="bg-background/90 fixed top-1.5 left-11 z-30"
              onClick={() => setLayout(layout === 'workspace' ? 'view' : 'workspace')}
            >
              {layout === 'workspace' ? <PagesIcon /> : <LayoutGrid />}
            </Button>
          ))}
          <Drawer
            open={!!drawer} onOpen={() => setDrawer(drawerTab)} onClose={() => setDrawer(null)} tab={drawer ?? drawerTab} onTab={(to) => { setDrawer(to); setDrawerTab(to) }}
            tabs={[{ value: 'tools', label: t('tools') }, ...(working ? [{ value: 'side' as const, label: t(toRead ? 'outline' : 'documents') }] : [])]}
          >
            {(width) => (drawer ?? drawerTab) === 'side' && working ? besides(width) : <ToolPanel actions={actions} on={tool} drawer={() => setDrawer(null)} />}
          </Drawer>
        </>
      )}
      <CloseDialog
        docs={toClose?.length ? toClose : null} saving={saving} onCancel={() => setAsking(null)} onDiscard={close}
        toDrive={toDrive && !!toClose?.some((d) => !d.shelf)}
        onSave={async (which, how) => { if (await saveAs(how, which)) close(which) }}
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
      <BibDialog doc={(asking?.what === 'bibtex' && docs.find((d) => d.id === asking.id)) || null} onClose={() => setAsking(null)} />
      <BibcatPlace />
      <ReferencesDialog doc={(asking?.what === 'references' && docs.find((d) => d.id === asking.id)) || null} onClose={() => setAsking(null)} onShow={async (pageId, down) => {
        const page = docs.flatMap((d) => d.pages).find((p) => p.id === pageId), source = page && getSource(page.sourceId)
        goTo(pageId || null, down, false, page && source ? await entryParts(source, page.index, down).catch(() => []) : undefined)
      }} onOpen={(file) => { setAsking(null); void openFiles([{ file }]) }} />
      <PropertiesDialog point={asking?.what === 'properties' ? asking.point : undefined} doc={(asking?.what === 'properties' && docs.find((d) => d.id === asking.id)) || null} onClose={() => setAsking(null)} onChange={(info) => { if (asking?.what === 'properties') dispatch({ type: 'describe', id: asking.id, info }) }} />
      <UnlockDialog locked={locked} onEnd={() => setLocked(null)} />
      <BreaksDialog docs={asking?.what === 'breaks' ? docs.filter((d) => asking.ids.includes(d.id)) : null} onCancel={() => setAsking(null)} onSave={(which) => { const how = asking?.what === 'breaks' ? asking.how : 'place'; setAsking(null); void saveAs(how, which, true) }} />
      <ProtectDialog doc={(asking?.what === 'protect' && docs.find((d) => d.id === asking.id)) || null} onClose={() => setAsking(null)} />
      <OcrComing />
      <ExtensionOffer ready={ready} />
      <FixDialog asked={toFix} onClose={() => setAsking(null)} onDo={(what) => void fixPages(what)} />
      <FlattenDialog doc={(asking?.what === 'flatten' && docs.find((d) => d.id === asking.id)) || null} onClose={() => setAsking(null)} />
      <CompressDialog doc={(asking?.what === 'compress' && docs.find((d) => d.id === asking.id)) || null} onClose={() => setAsking(null)} />
      <PipelineDialog docs={asking?.what === 'pipeline' ? there : null} shown={state.shown} onClose={() => setAsking(null)} onRun={(run) => void runSteps(run)} />
      <WebDialog pdf open={asking?.what === 'address'} onClose={() => setAsking(null)} onRead={(url) => void openAddress(url)} />
      <WebDialog open={asking?.what === 'web'} onClose={() => setAsking(null)} onRead={(url) => { setAsking(null); toast.loading(t('webReading'), { id: 'web', duration: 90_000 }); readWeb(url) }} />
      <CodeDialog code={asking?.what === 'code' ? asking.code : null} onClose={() => setAsking(null)} />
      <LinkDialog url={asking?.what === 'link' ? asking.url : null} onClose={() => setAsking(null)} />
      <ExportDialog
        docs={asking?.what === 'export' ? (asking.ids ? docs.filter((d) => asking.ids!.includes(d.id)) : shown) : null} picked={asking?.what === 'export' ? asking.picked : new Set()} onExport={(what) => void exportPages(what)} onClose={() => setAsking(null)}
      />
      {/* (with the images' dialog open, that shows it) */}
      <DropTarget over={images ? null : over} />
      <Toaster />
      <VaultDialog lang={currentLang()} words={vaultWords(currentLang())} />
      <VaultForgotDialog onDeleteShelf={offShelf} />
      {/* (corecat's questions asked once more: disconnecting, say) */}
      <ConfirmHost lang={currentLang() === 'ko' ? 'ko' : 'en'} />
      <FirstConnectHost />
      <ShelfDeleteDialog ids={offShelfAsk} onCancel={() => setOffShelfAsk(null)} onDelete={() => { const ids = offShelfAsk ?? []; setOffShelfAsk(null); void offShelf(ids) }} />
      {askChanged}
      <DriveDialog open={asking?.what === 'drive'} onClose={() => setAsking(null)} onOpen={(nodes) => void openNodes(nodes)} onOpenAt={(file, page, name) => void openAt(file, page, name)} />
      <ClashDialog
        clash={clashes[0] ?? null} onCancel={() => setClashes((all) => all.slice(1))}
        onOver={(doc) => { setClashes((all) => all.slice(1)); void save([store.get().docs.find((d) => d.id === doc.id) ?? doc], true, true) }}
        onCopy={(doc) => { setClashes((all) => all.slice(1)); void putInDrive([store.get().docs.find((d) => d.id === doc.id) ?? doc], { copy: true }) }}
      />
      {/* (corecat's popup for a file or a folder of My files, the same in every app) */}
      {drive && <DriveHost files={driveFiles} lang={currentLang() === 'ko' ? 'ko' : 'en'} nameOf={nameOf} sealName={sealedAs} />}
      <ShelfDialog open={asking?.what === 'shelf'} onClose={() => setAsking(null)} onOpen={(ids) => void openFromShelf(ids)} onDelete={offShelf} />
      <Tooltips />
    </div>
    </SaveRoom.Provider>
  )
}

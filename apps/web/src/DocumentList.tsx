import { ActionMenu, type MenuItem } from '@corecat/ui/components/action-menu'
import { Button } from '@corecat/ui/components/button'
import { Checkbox } from '@corecat/ui/components/checkbox'
import { EditableText } from '@corecat/ui/components/editable-text'
import { ScrollArea, type ScrollAreaHandle } from '@corecat/ui/components/scroll-area'
import { SidePanel } from '@corecat/ui/components/side-panel'
import { COMMANDS, everyRow, sub, usable } from './commands'
import { relatedInBibcat } from './bibcat'
import { isKey, isTyping } from '@corecat/ui/lib/keys'
import { createDrag } from '@corecat/ui/lib/drag'
import { useList, type ListTo } from '@corecat/ui/lib/list'
import { boxing, useBoxing } from '@corecat/ui/lib/marquee'
import { createSelection } from '@corecat/ui/lib/selection'
import { fade, transitions } from '@corecat/ui/motion'
import { cn } from 'cn'
import { Fading } from './Fading'
import { BookOpenText, ChevronRight, Cloud, CloudOff, CloudUpload, Combine, LibraryBig, LockKeyhole, RefreshCw, Copy, CornerLeftUp, GitCompareArrows, FileText, FileX, Info, ListX, PencilLine, Plus, Printer, Save, SaveAll, Scissors, ScrollText, Share, ShieldCheck, X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState, type Dispatch, type KeyboardEvent, type ReactNode } from 'react'
import { isDirty, treeRows, type Action, type OpenDocument, type State } from './documents'
import { t } from './i18n'
import { useAccount } from './account'
import { DbcatLogo } from '@corecat/ui/drive'
import { saveItems, type SaveHow } from './SaveButton'
import { useDrive } from './drive'
import { movingOf, useShelf } from './shelf'
import { Progress } from './ShelfDialog'

/** A small sign over the document's icon, its inside filled in the panel's colour (the document's lines don't show through it), its outline
 *  alone over the icon: the cloud filled; the syncing arrows over a round of the panel's colour inside them */
/** (`on`: the document's shown, red as its icon is; else grey, as its icon is too) */
function Haloed({ icon: Icon, label, spin, on }: { icon: typeof Cloud; label: string; spin?: boolean; on: boolean }) {
  return (
    <span role="img" aria-label={label} className="relative block size-full">
      {spin && <svg aria-hidden viewBox="0 0 24 24" className="fill-card absolute inset-0 size-full"><circle cx="12" cy="12" r="8" /></svg>}
      <Icon aria-hidden className={cn('absolute inset-0 size-full transition-colors duration-200 [stroke-width:2.6]', on ? 'text-primary' : 'text-muted-foreground', spin ? 'animate-spin [animation-duration:1.6s]' : 'fill-card')} />
    </span>
  )
}

const INDENT = 18, LEAST = 4 // (px a level is set in: less, the more there are)
// The list, as every list is (corecat's useList: 52_v2_lists_rule.md): a click shows one, Ctrl and Shift several, a box on its empty space
// too, and the keys; what's picked is what's shown (the app's `shown`, kept in step both ways). Dragged (or Alt+arrow), the documents
// themselves are carried, see-through
const picking = createSelection('documents'), carrying = createDrag<{ ids: string[] }>()

type Props = { state: State; /** at the end of its head */ head: ReactNode; dispatch: Dispatch<Action>; onClose: (docs: OpenDocument[]) => void; onSave: (docs: OpenDocument[], how: SaveHow) => void; /** dbcat's there to save to */ toDrive: boolean; onMerge: () => void; onCompare: (before: OpenDocument, after: OpenDocument) => void; onView: (doc: OpenDocument) => void; onExport: (docs: OpenDocument[]) => void; onProperties: (doc: OpenDocument) => void; onLock: (doc: OpenDocument) => void; onSplit: (doc: OpenDocument) => void; onPrint: (docs: OpenDocument[]) => void; onOpen: () => void; /** its references checked; itself to cite, as BibTeX */ onReferences: (doc: OpenDocument) => void; onBibtex: (doc: OpenDocument) => void; onBibcat: (doc: OpenDocument) => void; /** the bookshelf (on the user's server): opened; documents put on it (locked or not); taken off it */ onShelf: () => void; onPutOnShelf: (docs: OpenDocument[], locked: boolean) => void; onOffShelf: (ids: string[]) => void; /** (those in My files) a copy of each put elsewhere in it */ /** all the room there is (in a drawer) */ full?: number }

/**
 * The open documents as a tree: those split or extracted from one are under it. Clicked to show one, with Shift or Ctrl
 * several; dragged into order among those under the same one, or out from under it (dropped anywhere else, it stands by itself).
 * (Pages dragged here from the workspace: see there.)
 */
export function DocumentList({ state: { docs, shown, activeId }, head, dispatch, onClose, onSave, toDrive, onMerge, onCompare, onView, onExport, onProperties, onLock, onSplit, onPrint, onOpen, onReferences, onBibtex, onBibcat, onShelf, onPutOnShelf, onOffShelf, full }: Props) {
  const account = useAccount()
  const drive = useDrive()
  useShelf() // (drawn again as a file's progress changes)
  const [renaming, setRenaming] = useState<string | null>(null)
  const area = useRef<ScrollAreaHandle>(null)
  const list = useRef<HTMLUListElement>(null)
  const indentNow = useRef((depth: number) => depth * INDENT)
  const rows = treeRows(docs), tree = rows.some((r) => r.children), several = shown.size > 1, order = rows.map((r) => r.doc.id)
  // (what's shown, picked here; and picked here, shown: each told only when it differs)
  useEffect(() => {
    const now = picking.get()
    if (now.size !== shown.size || [...shown].some((id) => !now.has(id))) picking.set(shown, activeId)
  }, [shown, activeId])
  // (not while a box is drawn: the rows alone show what it covers, and the workspace goes there once, as it's let go of)
  const before = useRef({ shown, activeId })
  useEffect(() => { before.current = { shown, activeId } })
  useEffect(() => {
    const show = () => {
      const now = picking.get()
      if (now.size && !boxing.get()) dispatch({ type: 'showSet', ids: [...now], active: picking.cursor() })
    }
    const stops = [picking.subscribe(show), boxing.subscribe((how) => {
      const now = picking.get(), was = before.current
      if (how === 'drawing' || (now.size === was.shown.size && [...was.shown].every((id) => now.has(id)))) return
      if (now.size) show()
      else picking.set(was.shown, was.activeId) // (it covered none: those shown stay)
    })]
    return () => stops.forEach((stop) => stop())
  }, [dispatch])
  const drawing = useBoxing(), over = picking.use(), lit = drawing && over.size ? over : shown
  const moving = useList({
    back: false, // (what's picked is what's shown, and there's always one: nothing for Back to let go of)
    drag: carrying, pick: picking, id: 'documents', keys: order, scroller: () => area.current?.element ?? null,
    // (those beside each other only: under one, or standing by themselves)
    payload: (ids) => { const under = new Set(ids.map((id) => docs.find((d) => d.id === id)?.parentId ?? null)); return under.size === 1 ? { ids } : null },
    onMove: ({ ids }, to) => moveTo(ids, to),
  })
  /** Dropped before `to.before` (none: at the end): among those beside them, if that's one of them; else standing by itself */
  function moveTo(ids: string[], to: ListTo) {
    const first = docs.find((d) => d.id === ids[0])!, at = to.before ? docs.find((d) => d.id === to.before) : null
    const root = (d: OpenDocument): OpenDocument => (d.parentId ? root(docs.find((x) => x.id === d.parentId)!) : d)
    const parentId = at && at.parentId === first.parentId ? first.parentId : null, beside = docs.filter((d) => d.parentId === parentId && !ids.includes(d.id))
    const before = !at ? null : parentId === first.parentId && at.parentId === parentId ? at : root(at)
    const index = before ? Math.max(0, beside.findIndex((d) => d.id === before.id)) : beside.length
    dispatch({ type: 'moveDocs', ids: new Set(ids), parentId, to: index < 0 ? beside.length : index })
  }

  // F2: the name of the one with the focus, or last used; in the workspace, when this list is folded
  const rename = (e: globalThis.KeyboardEvent) => {
    const target = e.target as Element
    if (e.key !== 'F2' || e.defaultPrevented || isTyping(target) || target.closest('[role=dialog], [role=menu]')) return
    e.preventDefault()
    const doc = docs.find((d) => d.id === (target.closest<HTMLElement>('[data-tab]')?.dataset.tab ?? activeId))
    if (!doc || doc.missing) return
    if (list.current?.querySelector(`[data-tab="${doc.id}"]`)) setRenaming(doc.id)
    else document.querySelector<HTMLElement>(`[data-section="${doc.id}"] header input`)?.focus()
  }
  const latestRename = useRef(rename)
  useEffect(() => { latestRename.current = rename })
  useEffect(() => {
    const listen = (e: globalThis.KeyboardEvent) => latestRename.current(e)
    window.addEventListener('keydown', listen)
    return () => window.removeEventListener('keydown', listen)
  }, [])

  const beside = (doc: OpenDocument) => docs.filter((d) => d.parentId === doc.parentId)
  /** Those that move with one: all those shown beside it, if it's among them */
  const group = (doc: OpenDocument) => new Set(shown.has(doc.id) ? beside(doc).filter((d) => shown.has(d.id)).map((d) => d.id) : [doc.id])

  /** To stand by itself, right after the one it was under */
  function detach(which: OpenDocument[]) {
    const root = (d: OpenDocument): OpenDocument => (d.parentId ? root(docs.find((x) => x.id === d.parentId)!) : d)
    const to = docs.filter((d) => !d.parentId).indexOf(root(which[0]!)) + 1
    dispatch({ type: 'moveDocs', parentId: null, ids: new Set(which.map((d) => d.id)), to })
  }

  /** For the document clicked; for all those shown, if it's one of several */
  function menuFor(doc: OpenDocument): MenuItem[][] {
    const which = shown.has(doc.id) ? docs.filter((d) => shown.has(d.id)) : [doc]
    const there = which.filter((d) => !d.missing), under = which.filter((d) => d.parentId), others = docs.filter((d) => !which.includes(d))
    const n = String(which.length), several = which.length > 1
    const gone = doc.missing
    // (csw-studio task 07: open / view; make / change, with the paper's own in Paper ▸; save / send, other ways in Save as ▸; arrange,
    // and closing last)
    return [
      [
        ...(several ? [] : [{ label: t('toView'), icon: BookOpenText, run: gone ? undefined : () => onView(doc) }]),
        { label: t('properties'), icon: Info, shortcut: 'I', key: { key: 'i' }, run: gone ? undefined : () => onProperties(doc) },
      ],
      [
        ...(several ? [] : [{ label: t('rename'), icon: PencilLine, shortcut: 'F2', key: { key: 'f2' }, focuses: true, run: gone ? undefined : () => setRenaming(doc.id) }]),
        ...(several ? [] : [{ label: t('splitDoc'), icon: Scissors, shortcut: 'S', key: { key: 's' }, run: !gone && doc.pages.length > 1 ? () => onSplit(doc) : undefined }]),
        ...(there.length > 1 ? [{ label: t('mergeThese', { n: String(there.length) }), icon: Combine, shortcut: 'M', key: { key: 'm' }, run: onMerge }] : []),
        ...(there.length === 2 ? [{ label: t('compare'), icon: GitCompareArrows, shortcut: 'B', key: { key: 'b' }, run: () => onCompare(there[0]!, there[1]!) }] : []),
        ...(several ? [] : [sub('menuPaper', ScrollText, [
          { ...COMMANDS.references, label: t('references'), run: gone ? undefined : () => onReferences(doc) },
          { ...COMMANDS.bibtex, label: t('bibtex'), run: gone ? undefined : () => onBibtex(doc) },
          { ...COMMANDS.bibcat, label: t('bibcatAdd'), run: gone ? undefined : () => onBibcat(doc) },
          { ...COMMANDS.related, label: t('bibcatRelated'), run: gone ? undefined : () => void relatedInBibcat(doc) },
        ])]),
      ],
      [
        { label: several ? t('saveMany', { n: String(there.length) }) : t('save'), icon: Save, ...(shown.has(doc.id) && { shortcut: 'Ctrl+S', key: { key: 's', ctrl: true } }), run: there.length ? () => onSave(there, 'place') : undefined },
        sub('menuSaveAs', SaveAll, [
          // (with dbcat there: what the ▾ beside Save has; and copies of those in it, which are only made from here)
          ...(toDrive && there.length ? saveItems(false, (how) => onSave(there, how)).slice(there.every((d) => d.shelf) ? 1 : 0) : []),
          ...(toDrive && there.some((d) => d.shelf) ? [{ label: t('driveCopyTo'), icon: Copy, focuses: true, run: () => onSave(there, 'copy') }] : []),
          ...(several ? [] : [{ label: t('protect'), icon: ShieldCheck, shortcut: 'K', key: { key: 'k' }, run: gone ? undefined : () => onLock(doc) }]),
          // (an older server: put on its bookshelf. With dbcat, it's among the ways to save, above)
          ...(account && drive === false && there.some((d) => !d.shelf) ? [{ label: t('shelfPutOn'), icon: CloudUpload, run: () => onPutOnShelf(there.filter((d) => !d.shelf), false) }, { label: t('shelfPutOnLocked'), icon: LockKeyhole, run: () => onPutOnShelf(there.filter((d) => !d.shelf), true) }] : []),
        ]),
        { label: t('print'), icon: Printer, shortcut: 'Ctrl+P', key: { key: 'p', ctrl: true }, run: there.length ? () => onPrint(there) : undefined },
        { label: t('exportAs'), icon: Share, shortcut: 'P', key: { key: 'p' }, run: there.length ? () => onExport(there) : undefined },
      ],
      [
        ...(under.length ? [{ label: t('detach'), icon: CornerLeftUp, shortcut: 'U', key: { key: 'u' }, run: () => detach(under) }] : []),
        ...(others.length ? [{ label: t('closeOthers'), icon: ListX, shortcut: 'Shift+D', key: { key: 'd', shift: true }, run: () => onClose(others) }] : []),
        // (those on the bookshelf: only out of this list; the server's file stays)
        { label: which.every((d) => d.shelf) ? t('shelfLeave') : several ? t('closeMany', { n }) : t('closeOne'), icon: X, shortcut: 'D', key: { key: 'd' }, destructive: !which.every((d) => d.shelf), run: () => onClose(which) },
        ...(account && drive === false && which.some((d) => d.shelf) ? [{ label: t('shelfDelete'), icon: CloudOff, destructive: true, run: () => onOffShelf(which.flatMap((d) => d.shelf ?? [])) }] : []),
      ],
    ]
  }

  /** The list's own keys (corecat's: arrows, Shift, Space, Ctrl+A, Alt+arrows), and these for the one the keys are at: the menu's
   *  keys without the menu, and ← → folding what's under it */
  function keys(e: KeyboardEvent<HTMLElement>) {
    const doc = docs.find((d) => d.id === (picking.cursor() ?? activeId))
    if (doc && !(e.target as Element).closest('input, textarea')) {
      const item = everyRow(menuFor(doc)).find((i) => i.run && i.key && isKey(e.nativeEvent, i.key))
      if (item) { e.preventDefault(); return item.run!() }
      const children = rows.find((r) => r.doc.id === doc.id)?.children ?? 0
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.altKey) {
        e.preventDefault()
        if (children && doc.folded === (e.key === 'ArrowRight')) dispatch({ type: 'fold', id: doc.id })
        return
      }
    }
    moving.props.onKeyDown(e)
  }

  return (
    <SidePanel
      id="documents" side="left" full={full} title={t('documents')} width={{ initial: 240, min: 160, max: 480 }} className="bg-card"
      text={{ resize: t('resize') }} actions={() => head}
    >
      {(width) => {
        // However deep the tree is, most of the panel is for the names: the levels move together, and from some depth on the outer ones aren't drawn
        const room = width * 0.25, deepest = Math.max(1, ...rows.map((r) => r.guides.length))
        const indent = Math.max(LEAST, Math.min(INDENT, Math.floor(room / deepest))), most = Math.max(1, Math.floor(room / indent))
        indentNow.current = (depth) => Math.min(depth, most) * indent
        return (
        <ScrollArea ref={area} className="flex-1">
          <ul {...moving.props} ref={(el) => { list.current = el; moving.props.ref(el) }} onKeyDown={keys} role="tree" aria-label={t('documents')} data-own-keys="arrows" className="relative flex flex-col px-2 pt-1 outline-none">
            <AnimatePresence initial={false} mode="popLayout">
              {rows.map(({ doc, guides, children }) => {
                const on = lit.has(doc.id)
                const Icon = doc.missing ? FileX : doc.mergedFrom ? Combine : FileText
                const about = doc.missing ? t('missing') : doc.mergedFrom && t('mergedFrom', { names: doc.mergedFrom.join(', ') })
                return (
                  <motion.li
                    key={doc.id} {...moving.item(doc.id)} role="treeitem" aria-level={guides.length + 1} data-tab={doc.id} layout="position" variants={fade} initial="hidden" animate="shown" exit="gone" transition={{ layout: transitions.move }}
                    // (the row shows what's picked, rounded, its colour easing in and out: not corecat's square under the whole line, guides and all)
                    className="group/row relative flex shrink-0 items-stretch outline-none select-none data-[picked]:bg-transparent!"
                  >
                    {/* the tree's lines: past this one to those below it, and into this one */}
                    {guides.slice(-most).map((goesOn, i, seen) => {
                      const last = i === seen.length - 1, at = Math.min(11, indent * 0.6)
                      return (
                        <span key={i} aria-hidden className="relative shrink-0" style={{ width: indent }}>
                          {(goesOn || last) && <span className={cn('bg-input absolute top-0 w-px', goesOn ? 'h-full' : 'h-1/2')} style={{ left: at }} />}
                          {last && <span className="bg-input absolute top-1/2 right-0 h-px" style={{ left: at }} />}
                        </span>
                      )
                    })}
                    <ActionMenu groups={() => usable(menuFor(doc))}>
                      <div
                        data-row data-on={on}
                        className={cn(
                          'ease-out-soft my-px flex min-h-9 min-w-0 flex-1 items-center rounded-md pr-1.5 transition-[color,background-color,box-shadow] duration-300 hover:duration-100 data-drop:bg-selected data-drop:inset-ring-2 data-drop:inset-ring-primary data-drop-into:bg-selected data-drop-into:inset-ring-2 data-drop-into:inset-ring-primary',
                          on ? 'bg-selected' : 'hover:bg-accent', doc.missing ? 'text-muted-foreground opacity-60' : !on && 'text-foreground/75 hover:text-foreground',
                        )}
                      >
                        {children > 0 ? (
                          <Button
                            variant="ghost" size="icon-xs" className="-mr-1 size-6 hover:bg-transparent" aria-expanded={!doc.folded}
                            aria-label={`${doc.name}: ${t(doc.folded ? 'expand' : 'collapse')}`} onClick={() => dispatch({ type: 'fold', id: doc.id })}
                          >
                            <ChevronRight className={cn('ease-out-soft transition-transform duration-200', !doc.folded && 'rotate-90')} />
                          </Button>
                        ) : <span className={cn('shrink-0', tree ? 'w-5' : 'w-2')} />}
                        {/* what it is; with the pointer here, or several shown, a box to show it along with the others */}
                        <span className="ml-1 grid size-4 shrink-0 place-items-center *:[grid-area:1/1]">
                          {/* (on the bookshelf: a cloud on the icon, or while it's on its way, syncing; each easing in and out, as it's put on or taken off) */}
                          <AnimatePresence initial={false}>
                            {(doc.shelf || movingOf(doc.id)) && (movingOf(doc.shelf ?? doc.id)
                              ? <motion.span key="sync" data-syncing initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={transitions.base} className="relative z-1 size-[11px] translate-x-px translate-y-[3px] self-end justify-self-end"><Haloed icon={RefreshCw} label={t(drive === false ? 'shelfSyncing' : 'driveSyncing')} spin on={on && !doc.missing} /></motion.span>
                              : <motion.span key="cloud" data-on-shelf initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={transitions.base} className="relative z-1 size-[11px] translate-x-px translate-y-[3px] self-end justify-self-end"><Haloed icon={Cloud} label={t(drive === false ? 'shelfOnServer' : 'driveHere')} on={on && !doc.missing} /></motion.span>)}
                          </AnimatePresence>
                          <Icon
                            aria-hidden
                            className={cn('size-4 transition-[color,opacity] duration-200 ease-out group-hover/row:duration-75', on && !doc.missing ? 'text-primary' : 'text-muted-foreground', several ? 'opacity-0' : docs.length > 1 && 'group-hover/row:opacity-0')}
                          />
                          {docs.length > 1 && (
                            <Checkbox
                              tabIndex={-1} checked={on} aria-label={t('showToo', { name: doc.name })} title={`${t('showTogether')} (Ctrl+Click)`} onCheckedChange={() => picking.toggle(doc.id)}
                              // (easier to hit than it's big)
                              className={cn('relative transition-opacity duration-200 ease-out group-hover/row:duration-75 after:absolute after:-inset-2', !several && 'opacity-0 group-hover/row:opacity-100')}
                            />
                          )}
                        </span>
                        {renaming === doc.id ? (
                          <div className="flex min-w-0 flex-1 items-center py-1 pl-2">
                            {/* (the text just where it was, so only the frame comes; and gone once that has faded out) */}
                            <EditableText
                              autoFocus value={doc.name} label={t('rename')} className="-my-1 -ml-[7px] min-w-0 flex-1"
                              onCommit={(name) => dispatch({ type: 'rename', id: doc.id, name })} onDone={() => setTimeout(() => setRenaming((now) => (now === doc.id ? null : now)), 200)}
                            />
                          </div>
                        ) : (
                        <span
                          data-name title={about ? `${doc.name}\n${about}` : doc.name} aria-current={on}
                          className="flex min-w-0 flex-1 cursor-default items-center gap-2 self-stretch rounded-md py-1 pl-2 text-left"
                        >
                          <span className="min-w-0 flex-1">
                            <Fading>{doc.name}</Fading>
                            {about && <span className="text-muted-foreground block truncate text-[11px] leading-tight">{about}</span>}
                          </span>
                          {isDirty(doc) && !doc.missing && <span role="img" aria-label={t('unsaved')} title={t('unsaved')} className="bg-primary size-1.5 shrink-0 rounded-full" />}
                        </span>
                        )}
                        {/* (the count gives its place to the button; it's over it, though not seen, so it lets the pointer through) */}
                        <span className="ml-1 grid size-6 shrink-0 place-items-center *:[grid-area:1/1]">
                          <span aria-hidden data-count className="text-muted-foreground pointer-events-none text-[11px] tabular-nums transition-opacity duration-200 ease-out group-focus-within/row:opacity-0 group-hover/row:opacity-0 group-hover/row:duration-75">{doc.pages.length}</span>
                          <Button
                            variant="ghost" size="icon-xs" data-closes aria-label={t('close', { name: doc.name })} onClick={() => onClose([doc])}
                            className={cn(
                              'opacity-0 transition-[opacity,color,background-color] duration-200 ease-out group-hover/row:duration-75 group-focus-within/row:opacity-100 group-hover/row:opacity-100',
                              on ? 'hover:bg-primary/20 hover:text-primary dark:hover:bg-primary/30' : 'hover:bg-foreground/10 dark:hover:bg-foreground/15',
                            )}
                          >
                            <X />
                          </Button>
                        </span>
                      </div>
                    </ActionMenu>
                    {(doc.shelf || movingOf(doc.id)) && <Progress id={doc.shelf ?? doc.id} />}
                  </motion.li>
                )
              })}
            </AnimatePresence>
          </ul>
          <motion.div layout="position" transition={{ layout: transitions.move }} className="px-2 py-1">
            {/* (one row: this computer's files, and, connected, its right end cut off inside by a line for dbcat's (an older server's: its bookshelf)) */}
            <div className="relative flex items-stretch pointer-coarse:min-h-11">
              <Button variant="ghost" size="sm" className={cn('text-muted-foreground h-auto min-h-8 min-w-0 flex-1 justify-start gap-2 px-3!', account && 'rounded-r-none')} title={`${t('open')} (Ctrl+O)`} onClick={onOpen}><Plus /> <span className="truncate">{t('open')}</span></Button>
              {account && (
                <Button id="shelf-open" variant="ghost" size="sm" aria-label={t(drive === false ? 'shelf' : 'driveOpenFrom')} title={`${t(drive === false ? 'shelf' : 'driveOpenFrom')} (Ctrl+Shift+O)`} onClick={onShelf}
                  className="text-muted-foreground before:bg-border relative h-auto min-h-8 shrink-0 gap-1.5 rounded-l-none px-2.5! before:absolute before:inset-y-1.5 before:left-0 before:w-px">
                  {drive === false ? <LibraryBig /> : <span className="grid" style={{ color: 'light-dark(#1d5fbf, #7aa9ee)' /* (dbcat's own blue) */ }}><DbcatLogo className="size-4" /></span>}
                  {width >= 190 && t(drive === false ? 'shelf' : 'drive')}
                  {drive === false && account.shelf.length > 0 && <span className="text-[11px] tabular-nums">{account.shelf.length}</span>}
                </Button>
              )}
            </div>
          </motion.div>
        </ScrollArea>
        )
      }}
    </SidePanel>
  )
}


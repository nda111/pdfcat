import { ActionMenu, type MenuItem } from '@pdfcat/ui/components/action-menu'
import { Button } from '@pdfcat/ui/components/button'
import { Checkbox } from '@pdfcat/ui/components/checkbox'
import { EditableText } from '@pdfcat/ui/components/editable-text'
import { ScrollArea, type ScrollAreaHandle } from '@pdfcat/ui/components/scroll-area'
import { SidePanel } from '@pdfcat/ui/components/side-panel'
import { COMMANDS } from './commands'
import { isKey, isTyping } from '@pdfcat/ui/lib/keys'
import { dropLine } from '@pdfcat/ui/lib/drop-line'
import { press } from '@pdfcat/ui/lib/press'
import { fade, transitions } from '@pdfcat/ui/motion'
import { cn } from 'cn'
import { BookOpenText, ChevronRight, Combine, CornerLeftUp, GitCompareArrows, FileText, FileX, Info, ListX, PencilLine, Plus, Printer, Save, Scissors, Share, ShieldCheck, X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState, type Dispatch, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { isDirty, treeRows, type Action, type OpenDocument, type State } from './documents'
import { t } from './i18n'

const INDENT = 18, LEAST = 4 // (px a level is set in: less, the more there are)

type Props = { state: State; /** at the end of its head */ head: ReactNode; dispatch: Dispatch<Action>; onClose: (docs: OpenDocument[]) => void; onSave: (docs: OpenDocument[]) => void; onMerge: () => void; onCompare: (before: OpenDocument, after: OpenDocument) => void; onView: (doc: OpenDocument) => void; onExport: (docs: OpenDocument[]) => void; onProperties: (doc: OpenDocument) => void; onLock: (doc: OpenDocument) => void; onSplit: (doc: OpenDocument) => void; onPrint: (docs: OpenDocument[]) => void; onOpen: () => void; /** its references checked; itself to cite, as BibTeX */ onReferences: (doc: OpenDocument) => void; onBibtex: (doc: OpenDocument) => void; onBibcat: (doc: OpenDocument) => void; /** all the room there is (in a drawer) */ full?: number }

/**
 * The open documents as a tree: those split or extracted from one are under it. Clicked to show one, with Shift or Ctrl
 * several; dragged into order among those under the same one, or out from under it. (Pages dragged here from the workspace: see there.)
 */
export function DocumentList({ state: { docs, shown, activeId }, head, dispatch, onClose, onSave, onMerge, onCompare, onView, onExport, onProperties, onLock, onSplit, onPrint, onOpen, onReferences, onBibtex, onBibcat, full }: Props) {
  const [renaming, setRenaming] = useState<string | null>(null)
  const area = useRef<ScrollAreaHandle>(null)
  const list = useRef<HTMLUListElement>(null)
  const line = useRef(dropLine('bg-primary/60 right-2 h-[3px] rounded-full'))
  const indentNow = useRef((depth: number) => depth * INDENT)
  const endPress = useRef<() => void>(undefined)
  useEffect(() => () => endPress.current?.(), [])
  const rows = treeRows(docs), tree = rows.some((r) => r.children), several = shown.size > 1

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

  function down(e: PointerEvent, doc: OpenDocument) {
    if (e.button !== 0) return
    endPress.current?.()
    const mode = e.shiftKey ? 'range' : e.ctrlKey || e.metaKey ? 'toggle' : 'only'
    let target: { parentId: string | null; to: number } | null = null
    /** The edges between those under one parent, each with what's under it, and after the last (px, in the list) */
    const edgesUnder = (parentId: string | null) => {
      const item = (id: string) => list.current!.querySelector<HTMLElement>(`[data-tab="${id}"]`)!
      const here = docs.filter((d) => d.parentId === parentId)
      const from = rows.findIndex((r) => r.doc.id === here.at(-1)!.id), depth = rows[from]!.guides.length
      const after = rows.findIndex((r, i) => i > from && r.guides.length <= depth)
      const last = item(rows[(after < 0 ? rows.length : after) - 1]!.doc.id)
      return { depth, edges: [...here.map((d) => item(d.id).offsetTop), last.offsetTop + last.offsetHeight] }
    }
    endPress.current = press(e, {
      scroller: area.current!.element,
      start: () => list.current!.classList.add('pointer-events-none'), // (what passes under the pointer doesn't answer to it)
      click: () => dispatch({ type: 'show', id: doc.id, mode }),
      move: ({ y }) => {
        const at = y - list.current!.getBoundingClientRect().top
        // dragged clear of those beside it, it comes out from under their parent, to stand by itself
        let parentId = doc.parentId, { depth, edges } = edgesUnder(parentId)
        if (parentId !== null && (at < edges[0]! - 24 || at > edges.at(-1)! + 12)) ({ depth, edges } = edgesUnder(parentId = null))
        const to = edges.reduce((best, edge, i) => (Math.abs(edge - at) < Math.abs(edges[best]! - at) ? i : best), 0)
        target = { parentId, to }
        line.current.show(list.current!, `${parentId} ${to}`, { top: edges[to]! - 1.5, left: 8 + indentNow.current(depth) })
      },
      drop: () => { if (target) dispatch({ type: 'moveDocs', ids: group(doc), ...target }) },
      end: () => {
        line.current.hide()
        list.current?.classList.remove('pointer-events-none')
      },
    })
  }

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
    return [
      [
        { label: several ? t('saveMany', { n: String(there.length) }) : t('save'), icon: Save, ...(shown.has(doc.id) && { shortcut: 'Ctrl+S', key: { key: 's', ctrl: true } }), run: there.length ? () => onSave(there) : undefined },
        { label: t('print'), icon: Printer, shortcut: 'Ctrl+P', key: { key: 'p', ctrl: true }, run: there.length ? () => onPrint(there) : undefined },
        { label: t('exportAs'), icon: Share, shortcut: 'P', key: { key: 'p' }, run: there.length ? () => onExport(there) : undefined },
        ...(several ? [] : [{ label: t('toView'), icon: BookOpenText, run: doc.missing ? undefined : () => onView(doc) }]),
        ...(several ? [] : [{ label: t('rename'), icon: PencilLine, shortcut: 'F2', key: { key: 'f2' }, focuses: true, run: doc.missing ? undefined : () => setRenaming(doc.id) }]),
        ...(several ? [] : [{ label: t('protect'), icon: ShieldCheck, shortcut: 'K', key: { key: 'k' }, run: doc.missing ? undefined : () => onLock(doc) }]),
        { label: t('properties'), icon: Info, shortcut: 'I', key: { key: 'i' }, run: doc.missing ? undefined : () => onProperties(doc) },
      ],
      several ? [] : [
        { ...COMMANDS.references, label: t('references'), run: doc.missing ? undefined : () => onReferences(doc) },
        { ...COMMANDS.bibtex, label: t('bibtex'), run: doc.missing ? undefined : () => onBibtex(doc) },
        { ...COMMANDS.bibcat, label: t('bibcatAdd'), run: doc.missing ? undefined : () => onBibcat(doc) },
      ],
      [
        ...(several ? [] : [{ label: t('splitDoc'), icon: Scissors, shortcut: 'S', key: { key: 's' }, run: !doc.missing && doc.pages.length > 1 ? () => onSplit(doc) : undefined }]),
        ...(there.length > 1 ? [{ label: t('mergeThese', { n: String(there.length) }), icon: Combine, shortcut: 'M', key: { key: 'm' }, run: onMerge }] : []),
        ...(there.length === 2 ? [{ label: t('compare'), icon: GitCompareArrows, shortcut: 'B', key: { key: 'b' }, run: () => onCompare(there[0]!, there[1]!) }] : []),
        ...(under.length ? [{ label: t('detach'), icon: CornerLeftUp, shortcut: 'U', key: { key: 'u' }, run: () => detach(under) }] : []),
      ],
      [
        ...(others.length ? [{ label: t('closeOthers'), icon: ListX, shortcut: 'Shift+D', key: { key: 'd', shift: true }, run: () => onClose(others) }] : []),
        { label: several ? t('closeMany', { n }) : t('closeOne'), icon: X, shortcut: 'D', key: { key: 'd' }, destructive: true, run: () => onClose(which) },
      ],
    ]
  }

  function keys(e: KeyboardEvent, doc: OpenDocument, children: number) {
    // (the menu's keys, without the menu)
    const item = menuFor(doc).flat().find((i) => i.run && i.key && isKey(e.nativeEvent, i.key))
    if (item) {
      e.preventDefault()
      return item.run!()
    }
    if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.altKey) {
      e.preventDefault()
      if (children && doc.folded === (e.key === 'ArrowRight')) dispatch({ type: 'fold', id: doc.id })
      return
    }
    const way = { ArrowUp: -1, ArrowDown: 1 }[e.key]
    if (!way) return
    e.preventDefault()
    if (e.altKey) {
      const ids = group(doc), places = beside(doc).flatMap((d, i) => (ids.has(d.id) ? [i] : []))
      const to = way < 0 ? places[0]! - 1 : places.at(-1)! + 2
      return dispatch({ type: 'moveDocs', parentId: doc.parentId, ids, to: Math.max(0, Math.min(beside(doc).length, to)) })
    }
    const next = rows[rows.findIndex((r) => r.doc.id === doc.id) + way]?.doc
    if (!next) return area.current!.feel.bounce(way < 0 ? -1 : 1)
    dispatch({ type: 'show', id: next.id, mode: e.shiftKey ? 'range' : 'only' })
    list.current!.querySelector<HTMLElement>(`[data-tab="${next.id}"] [data-name]`)?.focus()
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
          <ul ref={list} data-own-keys="arrows" className="relative flex flex-col px-2 pt-1">
            <AnimatePresence initial={false} mode="popLayout">
              {rows.map(({ doc, guides, children }) => {
                const on = shown.has(doc.id)
                const Icon = doc.missing ? FileX : doc.mergedFrom ? Combine : FileText
                const about = doc.missing ? t('missing') : doc.mergedFrom && t('mergedFrom', { names: doc.mergedFrom.join(', ') })
                return (
                  <motion.li
                    key={doc.id} data-tab={doc.id} layout="position" variants={fade} initial="hidden" animate="shown" exit="gone" transition={{ layout: transitions.move }}
                    className="group/row flex shrink-0 items-stretch select-none"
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
                    <ActionMenu groups={menuFor(doc)}>
                      <div
                        data-row data-on={on}
                        className={cn(
                          'ease-out-soft my-px flex min-h-9 min-w-0 flex-1 items-center rounded-md pr-1.5 transition-[color,background-color,box-shadow] duration-300 hover:duration-100 data-drop:bg-selected data-drop:inset-ring-2 data-drop:inset-ring-primary',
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
                          <Icon
                            aria-hidden
                            className={cn('size-4 transition-[color,opacity] duration-200 ease-out group-hover/row:duration-75', on && !doc.missing ? 'text-primary' : 'text-muted-foreground', several ? 'opacity-0' : docs.length > 1 && 'group-hover/row:opacity-0')}
                          />
                          {docs.length > 1 && (
                            <Checkbox
                              tabIndex={-1} checked={on} aria-label={t('showToo', { name: doc.name })} title={`${t('showTogether')} (Ctrl+Click)`} onCheckedChange={() => dispatch({ type: 'show', id: doc.id, mode: 'toggle' })}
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
                        <button
                          type="button" data-name title={about ? `${doc.name}\n${about}` : doc.name} aria-current={on}
                          onPointerDown={(e) => down(e, doc)} onKeyDown={(e) => keys(e, doc, children)}
                          // (the pointer's clicks are handled above; this one is the keyboard's)
                          onClick={(e) => { if (e.detail === 0) dispatch({ type: 'show', id: doc.id, mode: 'only' }) }}
                          className="focus-visible:ring-ring flex min-w-0 flex-1 items-center gap-2 self-stretch rounded-md py-1 pl-2 text-left outline-none focus-visible:ring-2"
                        >
                          <span className="min-w-0 flex-1">
                            <Name>{doc.name}</Name>
                            {about && <span className="text-muted-foreground block truncate text-[11px] leading-tight">{about}</span>}
                          </span>
                          {isDirty(doc) && !doc.missing && <span role="img" aria-label={t('unsaved')} title={t('unsaved')} className="bg-primary size-1.5 shrink-0 rounded-full" />}
                        </button>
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
                  </motion.li>
                )
              })}
            </AnimatePresence>
          </ul>
          <motion.div layout="position" transition={{ layout: transitions.move }} className="px-2 py-1">
            <Button variant="ghost" size="sm" className="text-muted-foreground w-full justify-start gap-2 px-3!" onClick={onOpen}><Plus /> {t('open')}</Button>
          </motion.div>
        </ScrollArea>
        )
      }}
    </SidePanel>
  )
}

/** A name cut in its middle where there's no room: how it ends (which pages, which version) tells it from others */
function Name({ children: name }: { children: string }) {
  if (name.length <= 16) return <span className="block truncate">{name}</span>
  return (
    <span className="block">
      <span className="flex overflow-hidden whitespace-pre"><span className="truncate">{name.slice(0, -10)}</span><span className="shrink-0">{name.slice(-10)}</span></span>
    </span>
  )
}

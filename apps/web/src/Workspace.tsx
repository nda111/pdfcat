import { ActionMenu } from '@pdfcat/ui/components/action-menu'
import { Button } from '@pdfcat/ui/components/button'
import { ChangingText } from '@pdfcat/ui/components/changing-text'
import { EditableText } from '@pdfcat/ui/components/editable-text'
import { GlideList, type GlideListHandle } from '@pdfcat/ui/components/glide-list'
import { ScrollArea, type ScrollAreaHandle } from '@pdfcat/ui/components/scroll-area'
import { isTyping } from '@pdfcat/ui/lib/keys'
import { dropLine } from '@pdfcat/ui/lib/drop-line'
import { press } from '@pdfcat/ui/lib/press'
import { useWheelZoom } from '@pdfcat/ui/lib/wheel-zoom'
import { onFolding, roomToCome } from '@pdfcat/ui/lib/folding'
import { fade, slide, transitions } from '@pdfcat/ui/motion'
import { cn } from 'cn'
import { AnimatePresence, motion } from 'motion/react'
import { FileX } from 'lucide-react'
import { startTransition, useEffect, useLayoutEffect, useRef, useState, type Dispatch, type MouseEvent, type PointerEvent, type ReactNode, type Ref } from 'react'
import { commandItems, type Actions, type CommandId } from './commands'
import { controlsWidth, levelFor, widthOf, type Level } from './Controls'
import { copyPages, shownDocs, type Action, type OpenDocument, type State } from './documents'
import { HoverPreview } from './HoverPreview'
import { t } from './i18n'
import { numbersOf } from './marks'
import { LABEL, PageThumb } from './PageThumb'
import { getSource } from './pdf/source'
import { askUnread, mayBeUnread, useUnread } from './pdf/unread'
import { useTurnAgain } from './TurnAgain'

const GAP = 8, TOP = 8, BOTTOM = 24
const SIDE = 2 * GAP // (at least: never less than twice the gap between pages)
const HEADER = 48 // (a document's name, which stays in sight at the top)
const PAGE_SIZE = 200 // (px, at 100%)
export const ZOOM = { min: 50, max: 500 }

/**
 * Where the pages of a document go: in rows of cells, all the same size. With plenty of room they're as big as the zoom says,
 * and what's left over is at the sides. The less room, the more they may give (up to a fifth, either way) to fill it instead.
 */
function gridLayout(count: number, size: number, width: number) {
  const give = 0.2 * Math.max(0, Math.min(1, (1100 - width) / 250))
  const room = Math.max(40, width - 2 * SIDE)
  const columns = Math.max(1, Math.floor((room + GAP) / (size * (1 - give) + GAP)))
  const cell = Math.min(size * (1 + give), (room + GAP) / columns - GAP)
  const stepX = cell + GAP, stepY = cell + LABEL + GAP
  const left = Math.max(0, (width - (columns * stepX - GAP)) / 2)
  return { cell, columns, stepX, stepY, left, height: TOP + Math.ceil(count / columns) * stepY - GAP + BOTTOM }
}

/** On a phone, how many pages there are in a row is chosen rather than a zoom: the zoom that has so many in `width`, and the most there can be */
export function zoomForColumns(columns: number, width: number) {
  const give = 0.2 * Math.max(0, Math.min(1, (1100 - width) / 250)), room = Math.max(40, width - 2 * SIDE)
  return Math.max(10, Math.min(ZOOM.max, Math.floor((((room + GAP) / columns - GAP) / (1 - give) - 0.5) / PAGE_SIZE * 100)))
}
/** (the nearest to as many as a zoom has) */
export function columnsNear(zoom: number, width: number, most: number) {
  const give = 0.2 * Math.max(0, Math.min(1, (1100 - width) / 250)), room = Math.max(40, width - 2 * SIDE)
  return Math.max(1, Math.min(most, Math.round((room + GAP) / ((PAGE_SIZE * zoom) / 100 * (1 - give) + GAP))))
}
export const columnsAt = (zoom: number, width: number) => gridLayout(0, (PAGE_SIZE * zoom) / 100, width).columns

type Props = {
  state: State
  /** only the page view is seen */
  hidden: boolean
  zoom: number
  /** what can be done to some pages */
  actionsFor: (picked: ReadonlySet<string>) => Actions
  /** how much there's room for beside the documents' names (see Controls: they lie over the top right) */
  onLevel: (level: Level) => void
  dispatch: Dispatch<Action>
  /** a page asked to be shown in the preview */
  onReveal: (pageId: string) => void
  /** pages dragged away that would leave a document with none */
  onWouldEmpty: () => void
  onClose: (doc: OpenDocument) => void
  onZoom: (zoom: number) => void
}

/** The pages of the documents shown, each document a section under its name */
export function Workspace({ state, hidden, zoom, actionsFor, onLevel, dispatch, onReveal, onWouldEmpty, onClose, onZoom }: Props) {
  const area = useRef<ScrollAreaHandle>(null)
  const content = useRef<HTMLDivElement>(null)
  const line = useRef(dropLine('bg-primary/60 w-[3px] rounded-full'))
  const badge = useRef<HTMLDivElement>(null)
  const band = useRef<HTMLDivElement>(null)
  const endPress = useRef<() => void>(undefined)
  const latest = useRef(state)
  useEffect(() => { latest.current = state })
  useEffect(() => () => endPress.current?.(), [])

  const sections = state.docs.filter((d) => state.shown.has(d.id))
  const docs = shownDocs(state)

  // Other documents shown: they come from where they are in the list, seen from those before. Added to some (which stay), they'd
  // often be out of sight: it's gone on to where the first starts.
  const ids = sections.map((d) => d.id), shownBefore = useRef(ids), way = useRef(1)
  if (ids.join() !== shownBefore.current.join()) {
    const place = (id: string | undefined) => state.docs.findIndex((d) => d.id === id)
    const stay = ids.some((id) => shownBefore.current.includes(id))
    way.current = stay || place(ids[0]) >= place(shownBefore.current[0]) ? 1 : -1
  }
  useLayoutEffect(() => {
    const before = shownBefore.current
    shownBefore.current = ids
    const added = ids.find((id) => !before.includes(id))
    if (!added || !ids.some((id) => before.includes(id))) return
    const { element } = area.current!, top = content.current!.querySelector<HTMLElement>(`[data-section="${added}"]`)!.offsetTop
    const at = top - element.scrollTop, high = element.clientHeight
    if (at >= 0 && at < high * 0.6) return
    element.scrollTo({ top: at < 0 ? top : top - high * 0.3, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
  }, [ids.join()])
  const pages = docs.flatMap((d) => d.pages)
  const focusable = pages.some((p) => p.id === state.cursor) ? state.cursor : pages[0]?.id

  const size = (PAGE_SIZE * zoom) / 100
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const measure = (first?: unknown) => {
      const to = Math.round(content.current!.getBoundingClientRect().width + roomToCome()) // (as it'll be, with a panel on its way)
      if (to > 120) (first === true ? (set: () => void) => set() : startTransition)(() => setWidth(to)) // (pushed out of sight by the page view: it stays as it is meanwhile)
    }
    const resized = new ResizeObserver(measure)
    resized.observe(content.current!)
    measure(true)
    const stop = onFolding(measure)
    return () => {
      stop()
      resized.disconnect()
    }
  }, [])

  // The line at the top: with less room, less is in it
  const nameWidth = (d: OpenDocument) => Math.min(160, widthOf(d.name, '600 16px') + 14)
  const counted = Math.max(0, ...docs.map((d) => widthOf(t('pageCount', { n: String(d.pages.length) }), '12px') + 12))
  const level = width ? levelFor(width, docs.length, Math.max(0, ...docs.map(nameWidth)), counted, 24 + 24 + 16) : 0
  useLayoutEffect(() => onLevel(level), [level])

  /** A document's grid, and where it is on the screen now */
  function gridOf(docId: string) {
    const box = content.current!.querySelector(`[data-doc="${docId}"]`)!.getBoundingClientRect()
    const g = gridLayout(0, size, width)
    return { columns: g.columns, left: box.left + g.left, top: box.top + TOP, width: g.stepX, height: g.stepY }
  }

  // Zoomed with the wheel, the page under the pointer stays there (up and down: it may be in another column)
  const frame = useRef<HTMLDivElement>(null)
  const spot = useRef<{ docId: string; index: number; down: number; y: number; tops: Map<string, number> } | null>(null)
  const lists = useRef(new Map<string, GlideListHandle>())
  const topsOfLists = () => new Map([...lists.current.keys()].map((id) => [id, content.current!.querySelector(`[data-doc="${id}"]`)?.getBoundingClientRect().top ?? 0]))
  useWheelZoom(frame, {
    ...ZOOM, zoom, onChange: onZoom,
    before: (x, y, _toX, toY = y) => {
      const doc = docAt(y)
      if (!doc) return
      const g = gridOf(doc.id), row = Math.max(0, Math.floor((y - g.top) / g.height))
      const column = Math.max(0, Math.min(g.columns - 1, Math.floor((x - g.left) / g.width)))
      const index = Math.min(doc.pages.length - 1, row * g.columns + column)
      spot.current = { docId: doc.id, index, down: (y - g.top) / g.height - Math.floor(index / g.columns), y: toY, tops: topsOfLists() }
    },
  })
  useLayoutEffect(() => {
    const s = spot.current
    spot.current = null
    if (!s) return
    const g = gridOf(s.docId)
    area.current!.element.scrollBy({ top: g.top + (Math.floor(s.index / g.columns) + s.down) * g.height - s.y, behavior: 'instant' })
    // (the pages glide from where they were on the screen, though the lists they're in have moved)
    for (const [id, top] of topsOfLists()) lists.current.get(id)!.shift((s.tops.get(id) ?? top) - top)
  }, [zoom])

  /** The document whose section a height on the screen is in (above all: the first) */
  function docAt(y: number) {
    const visible = shownDocs(latest.current)
    return visible.findLast((d) => y >= (content.current!.querySelector(`[data-section="${d.id}"]`)?.getBoundingClientRect().top ?? Infinity)) ?? visible[0]
  }

  /**
   * Dragging pages, those selected or one that isn't by itself (what's selected stays so): a line where they'd go, in any document shown, or the document's line lit up in the list. With Ctrl
   * they're copied. (The line and the badge are moved directly: rendering at every movement is slow.)
   */
  /** `undo`: what was done as it was pressed, called off once it's dragged */
  function dragPages(e: PointerEvent, pageId: string, click: () => void, undo?: () => void) {
    const selected = new Set(shownDocs(latest.current).flatMap((d) => [...d.selected]))
    const ids = selected.has(pageId) ? selected : new Set([pageId])
    let target: { docId: string; to: number } | null = null
    let lit: HTMLElement | null = null
    /** Whether they're there already: next to each other, and going right before, between or after them */
    const stays = ({ docId, to }: { docId: string; to: number }) => {
      const places = latest.current.docs.find((d) => d.id === docId)!.pages.flatMap((p, i) => (ids.has(p.id) ? [i] : []))
      return places.length === ids.size && places.at(-1)! - places[0]! === places.length - 1 && to >= places[0]! && to <= places.at(-1)! + 1
    }
    const light = (row: HTMLElement | null) => {
      if (row === lit) return
      delete lit?.dataset.drop
      lit = row
      if (lit) lit.dataset.drop = ''
    }
    endPress.current = press(e, {
      scroller: area.current!.element, click,
      start: () => { undo?.(); content.current!.classList.add('pointer-events-none') }, // (the pages passing under the pointer don't answer to it)
      move: ({ x, y, ctrl }) => {
        const tab = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-tab]')
        const there = tab && latest.current.docs.find((d) => d.id === tab.dataset.tab && !d.missing)
        light(there ? tab.querySelector<HTMLElement>('[data-row]') : null)
        if (there) {
          target = { docId: there.id, to: there.pages.length }
          line.current.hide()
        } else {
          const doc = docAt(y)!
          const g = gridOf(doc.id), count = doc.pages.length
          const row = Math.max(0, Math.min(Math.floor((count - 1) / g.columns), Math.floor((y - g.top) / g.height)))
          const inRow = Math.min(g.columns, count - row * g.columns)
          const column = Math.max(0, Math.min(inRow, Math.round((x - g.left) / g.width)))
          target = { docId: doc.id, to: row * g.columns + column }
          const box = content.current!.getBoundingClientRect()
          line.current.show(content.current!, `${doc.id} ${row} ${column}`, {
            left: g.left - box.left + column * g.width - GAP / 2 - 1.5, top: g.top - box.top + row * g.height, height: g.height - GAP,
          })
        }
        if (!ctrl && stays(target)) {
          // (they'd stay where they are: nothing to show, and nothing to do)
          target = null
          line.current.hide()
          badge.current!.style.removeProperty('display')
          return
        }
        Object.assign(badge.current!.style, { display: 'block', left: `${x + 14}px`, top: `${y + 14}px` })
        badge.current!.textContent = `${ctrl ? '+ ' : ''}${t('pageCount', { n: String(ids.size) })}`
      },
      drop: ({ ctrl }) => {
        if (!target) return
        const { docId } = target, visible = shownDocs(latest.current)
        if (!ctrl && visible.some((d) => d.id !== docId && d.pages.every((p) => ids.has(p.id)))) return onWouldEmpty()
        const copies = ctrl ? copyPages(visible.flatMap((d) => d.pages.filter((p) => ids.has(p.id)))) : undefined
        dispatch({ type: 'send', ids, ...target, copies })
      },
      end: () => {
        light(null)
        content.current?.classList.remove('pointer-events-none')
        line.current.hide()
        badge.current?.style.removeProperty('display')
      },
    })
  }

  /** Where a point is among all the pages, in reading order: 2.5 is halfway across the third */
  function placeAt(x: number, y: number) {
    const all = shownDocs(latest.current), last = all.at(-1)
    let before = 0
    for (const doc of all) {
      const g = gridOf(doc.id), count = doc.pages.length
      // (above its first row or below its last, it's as in those: where it is across still tells)
      const rows = Math.ceil(count / g.columns), row = Math.max(0, Math.floor((y - g.top) / g.height))
      if (row < rows || doc === last || y < g.top + rows * g.height + BOTTOM) {
        return before + Math.min(count, Math.min(rows - 1, row) * g.columns + Math.max(0, Math.min(g.columns, (x - g.left) / g.width)))
      }
      before += count
    }
    return before
  }

  /** Dragging from beside a page: selects every page from where it starts to where it is, as with text, besides those selected */
  function dragRange(e: PointerEvent, click: () => void) {
    const from = content.current!.getBoundingClientRect()
    const startX = e.clientX - from.left, startY = e.clientY - from.top, start = placeAt(e.clientX, e.clientY)
    const all = shownDocs(latest.current).flatMap((d) => d.pages)
    const before = shownDocs(latest.current).flatMap((d) => [...d.selected])
    let range = '', dropped = false
    endPress.current = press(e, {
      scroller: area.current!.element, click,
      move: ({ x, y }) => {
        const box = content.current!.getBoundingClientRect()
        const nowX = Math.max(0, Math.min(box.width, x - box.left)), nowY = Math.max(0, Math.min(box.height, y - box.top))
        Object.assign(band.current!.style, {
          display: 'block', left: `${Math.min(startX, nowX)}px`, top: `${Math.min(startY, nowY)}px`,
          width: `${Math.abs(nowX - startX)}px`, height: `${Math.abs(nowY - startY)}px`,
        })
        const end = placeAt(x, y), first = Math.floor(Math.min(start, end)), last = Math.ceil(Math.max(start, end))
        if (range === `${first}-${last}`) return
        range = `${first}-${last}`
        dispatch({ type: 'selectThese', ids: new Set([...before, ...all.slice(first, last).map((p) => p.id)]) })
      },
      drop: () => { dropped = true },
      end: () => {
        band.current?.style.removeProperty('display')
        if (range && !dropped) dispatch({ type: 'selectThese', ids: new Set(before) }) // (called off)
      },
    })
  }

  function down(e: PointerEvent) {
    const target = e.target as Element
    // (React tells of presses in the menu too, which is elsewhere in the page)
    if (e.button !== 0 || !e.currentTarget.contains(target) || target.closest('button, input')) return
    endPress.current?.()
    const pageId = target.closest<HTMLElement>('[data-page]')?.dataset.page
    const ctrl = e.ctrlKey || e.metaKey
    // (those selected stay so; with Ctrl it's never let go of, and the page view goes to it: just that, if none is selected)
    const mode = e.shiftKey ? 'extend' : ctrl ? 'add' : 'toggle'
    const click = () => {
      if (pageId && mode === 'add' && !shownDocs(latest.current).some((d) => d.selected.size)) return onReveal(pageId)
      dispatch(pageId ? { type: 'select', pageId, mode } : { type: 'selectThese', ids: new Set() })
      if (pageId && mode === 'add') onReveal(pageId)
    }
    // (with a mouse it's selected as soon as it's pressed; dragged then, to another place, that's taken back, and what was selected goes)
    if (pageId && target.closest('[data-sheet]') && e.pointerType === 'mouse') {
      const before = new Set(shownDocs(latest.current).flatMap((d) => [...d.selected]))
      dragPages(e, pageId, () => {}, () => dispatch({ type: 'selectThese', ids: before }))
      click()
    } else if (pageId && target.closest('[data-sheet]')) dragPages(e, pageId, click)
    else dragRange(e, click)
  }

  /** The menu is for the pages selected, or one that isn't by itself: marked while the menu is there, not selected */
  const [pointed, setPointed] = useState<string | null>(null)
  const { turns, buttons } = useTurnAgain()
  function menu(e: MouseEvent) {
    const target = e.target as Element
    if (isTyping(target)) return e.stopPropagation() // (the browser's own, to paste a name)
    const pageId = target.closest<HTMLElement>('[data-page]')?.dataset.page
    askUnread(pageId ? pages.filter((p) => p.id === pageId || docs.some((d) => d.selected.has(pageId) && d.selected.has(p.id))) : pages)
    setPointed(pageId && !docs.some((d) => d.selected.has(pageId)) ? pageId : null)
  }
  const picked = new Set(pointed ? [pointed] : docs.flatMap((d) => [...d.selected]))
  const actions = turns(actionsFor(picked))
  useUnread()
  const pickedPages = picked.size ? pages.filter((p) => picked.has(p.id)) : pages
  if (!mayBeUnread(pickedPages)) delete actions.ocr // (in the menu only: the tool is always there)

  // The keys that go from page to page. At an end, going on bounces off it.
  const onKey = (e: KeyboardEvent) => {
    const target = e.target as Element
    if (hidden || e.defaultPrevented || e.ctrlKey || e.metaKey || isTyping(target) || target.closest('[role=dialog], [role=menu], [role=separator]')) return
    const own = target.closest<HTMLElement>('[data-own-keys]')?.dataset.ownKeys // (a list with the focus has keys of its own, all or just those)
    if (own !== undefined && (own !== 'arrows' || /^Arrow| /.test(e.key))) return
    const doc = docs.find((d) => d.pages.some((p) => p.id === state.cursor)) ?? docs[0]
    if (!doc || !area.current) return
    const { element, feel } = area.current
    const now = pages.findIndex((p) => p.id === state.cursor)
    const g = gridOf(doc.id), rows = Math.max(1, Math.floor(element.clientHeight / g.height))
    const by = {
      ArrowLeft: -1, ArrowRight: 1, ArrowUp: -g.columns, ArrowDown: g.columns,
      PageUp: -g.columns * rows, PageDown: g.columns * rows, Home: -Infinity, End: Infinity,
    }[e.key]
    if (!by) return
    e.preventDefault()
    const end = by < 0 ? -1 : 1
    if (e.altKey) {
      // Alt and an arrow: the selected pages move
      const places = doc.pages.flatMap((p, i) => (doc.selected.has(p.id) ? [i] : []))
      if (!places.length) return
      const to = by < 0 ? places[0]! + by : places.at(-1)! + 1 + by
      return dispatch({ type: 'move', docId: doc.id, to: Math.max(0, Math.min(doc.pages.length, to)) })
    }
    if (now === (end < 0 ? 0 : pages.length - 1)) {
      const there = end < 0 ? element.scrollTop <= 0 : element.scrollTop >= element.scrollHeight - element.clientHeight - 1
      return there ? feel.bounce(end) : feel.toEnd(end)
    }
    // (nowhere yet: the first page, or with End the last)
    const far = Math.abs(by) > g.columns
    let next = now < 0 ? (by === Infinity ? pages.length - 1 : 0) : now + by
    if (next < 0 || next >= pages.length) {
      // up or down from the first or last row: no further, unless the last row is short and there's one below
      const shortRow = e.key === 'ArrowDown' && Math.floor(now / g.columns) < Math.floor((pages.length - 1) / g.columns)
      if (!far && !shortRow) return feel.bounce(end)
      next = end < 0 ? 0 : pages.length - 1
    }
    const page = pages[next]!
    dispatch({ type: 'select', pageId: page.id, mode: e.shiftKey ? 'range' : 'only' })
    focusNext.current = true // (it may not be in the page yet: see below)
    if (far && (next === 0 || next === pages.length - 1)) return feel.toEnd(end)
    const into = docs.find((d) => d.pages.includes(page))!, at = gridOf(into.id)
    const top = at.top + Math.floor(into.pages.indexOf(page) / at.columns) * at.height, view = element.getBoundingClientRect(), room = 16
    const over = Math.min(0, top - view.top - HEADER - room) || Math.max(0, top + at.height - view.bottom + room)
    const still = e.repeat || matchMedia('(prefers-reduced-motion: reduce)').matches
    if (over) element.scrollBy({ top: over, behavior: still ? 'instant' : 'smooth' })
  }
  const focusNext = useRef(false)
  useEffect(() => {
    if (!focusNext.current) return
    focusNext.current = false
    content.current!.querySelector<HTMLElement>(`[data-page="${state.cursor}"]`)?.focus({ preventScroll: true })
  }, [state.cursor])
  const latestKey = useRef(onKey)
  useEffect(() => { latestKey.current = onKey })
  useEffect(() => {
    const listen = (e: KeyboardEvent) => latestKey.current(e)
    window.addEventListener('keydown', listen)
    return () => window.removeEventListener('keydown', listen)
  }, [])

  return (
    <div ref={frame} className="relative min-h-0 flex-1" onPointerDown={down}>
      <ActionMenu groups={[['rotateLeft', 'rotateRight', 'tilt'], ['markup', 'crop', 'watermark', 'numbering'], ['copyImage', 'saveAsFile', 'exportAs'], ['ocr', 'scan'], ['references', 'bibtex', 'bibcat'], ['extract', 'split'], ['selectAll'], ['remove']].map((ids) => commandItems(ids as CommandId[], actions, ['copyImage', 'ocr']))} onOpenChange={(open) => { if (!open) setPointed(null) }}>
        <div className="h-full" onContextMenuCapture={menu} onPointerOver={(e) => { const id = (e.target as Element).closest<HTMLElement>('[data-page]')?.dataset.page; if (id && !e.buttons) askUnread(pages.filter((p) => p.id === id)) }}>
          <ScrollArea ref={area} under={HEADER} settle={sections.map((d) => `${d.id} ${d.pages.length}`).join()} className="h-full">
            <div ref={content} className="relative flex-1">
              <AnimatePresence initial={false} mode="popLayout" custom={way.current}>
                {sections.map((doc, i) => (
                  <motion.section
                    key={doc.id} data-section={doc.id} aria-label={doc.name} variants={fade} initial="hidden" animate="shown" exit="gone"
                    // (glides when those above it come, go or change, not at every change of zoom)
                    layout="position" layoutDependency={sections.slice(0, i).map((d) => `${d.id} ${d.pages.length}`).join()} transition={{ layout: transitions.move }}
                    className="relative"
                  >
                    {i > 0 && <hr className="border-input absolute inset-x-6 top-0 z-[6] border-t" />}
                    <motion.div variants={slide} custom={way.current}>
                    {doc.missing ? <Missing doc={doc} onClose={() => onClose(doc)} /> : (
                      <>
                        {/* (kept at the top while its pages are in sight; the next document's pushes it out) */}
                        <header data-stays data-head className="bg-background sticky top-0 z-[5] flex items-center gap-3 overflow-hidden pl-3" style={{ height: HEADER, paddingRight: controlsWidth(level, docs.length) + 28 }}>
                          <EditableText
                            value={doc.name} label={t('rename')} onCommit={(name) => dispatch({ type: 'rename', id: doc.id, name })}
                            className={cn('-ml-[7px] min-w-0 text-base font-semibold', level === 5 && 'invisible opacity-0')}
                          />
                          <AnimatePresence initial={false}>
                            {level === 0 && (
                              <motion.span key="count" variants={fade} initial="hidden" animate="shown" exit="gone" className="text-muted-foreground shrink-0 text-xs whitespace-nowrap">
                                <ChangingText keeps="digits" text={t('pageCount', { n: String(doc.pages.length) })} />
                              </motion.span>
                            )}
                          </AnimatePresence>
                        </header>
                        <Pages
                          doc={doc} size={size} width={width} focusable={focusable} pointed={pointed} ref={(list) => { if (list) lists.current.set(doc.id, list); else lists.current.delete(doc.id) }} />
                      </>
                    )}
                    </motion.div>
                  </motion.section>
                ))}
              </AnimatePresence>
              <div ref={band} data-band className="border-primary/70 bg-primary/10 pointer-events-none absolute z-10 hidden rounded-sm border" />
            </div>
          </ScrollArea>
        </div>
      </ActionMenu>
      {/* (on the pages, which go under the names) */}
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 z-[4] shadow-[0_5px_10px_-5px_rgb(0_0_0/.22)]" style={{ height: HEADER }} />
      <div ref={badge} className="bg-primary text-primary-foreground pointer-events-none fixed z-50 hidden rounded-md px-2 py-1 text-xs font-medium shadow-lg" />
      <HoverPreview docs={docs} area={area} thumbSize={gridLayout(0, size, width).cell} />
      {buttons}
    </div>
  )
}

type PagesProps = {
  ref: Ref<GlideListHandle>
  doc: OpenDocument
  size: number
  width: number
  focusable: string | null | undefined
  pointed: string | null
}

function Pages({ ref, doc, size, width, focusable, pointed }: PagesProps) {
  const g = gridLayout(doc.pages.length, size, width)
  const items = width ? doc.pages.map((page, i) => ({
    key: page.id, page, x: g.left + (i % g.columns) * g.stepX, y: TOP + Math.floor(i / g.columns) * g.stepY, width: g.cell, height: g.cell + LABEL,
  })) : []
  const numbers = numbersOf(doc.pages)
  return (
    <GlideList
      ref={ref} items={items} width="100%" height={g.height} always={focusable}
      list={{ role: 'listbox', 'aria-multiselectable': true, 'aria-label': `${doc.name}: ${t('pages')}`, 'data-doc': doc.id, 'data-zooms': '' }}
      item={({ page }, i) => ({
        role: 'option', 'aria-selected': doc.selected.has(page.id), 'aria-label': t('page', { n: String(i + 1) }),
        'aria-setsize': doc.pages.length, 'aria-posinset': i + 1, 'data-page': page.id, tabIndex: page.id === focusable ? 0 : -1,
        className: 'group cursor-default outline-none select-none',
      })}
    >
      {({ page }, i) => (
        <PageThumb page={page} number={i + 1} {...numbers.get(page.id)} source={getSource(page.sourceId)!} size={g.cell} selected={doc.selected.has(page.id)} pointed={page.id === pointed} />
      )}
    </GlideList>
  )
}

/** In place of the pages of a document whose file is gone */
function Missing({ doc, onClose }: { doc: OpenDocument; onClose: () => void }) {
  return (
    <div className="text-muted-foreground flex flex-col items-center gap-2 px-6 py-20 text-center">
      <FileX className="mb-2 size-10" strokeWidth={1.25} />
      <h2 className="text-foreground text-base font-semibold break-all">{doc.name}</h2>
      <p className="font-medium">{t('missing')}</p>
      <p className="max-w-sm text-balance break-keep">{t('missingText')}</p>
      <Button variant="outline" size="sm" className="mt-3" onClick={onClose}>{t('removeFromList')}</Button>
    </div>
  )
}

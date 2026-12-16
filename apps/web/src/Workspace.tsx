import { ActionMenu } from '@corecat/ui/components/action-menu'
import { Button } from '@corecat/ui/components/button'
import { ChangingText } from '@corecat/ui/components/changing-text'
import { EditableText } from '@corecat/ui/components/editable-text'
import { GlideList, type GlideListHandle } from '@corecat/ui/components/glide-list'
import { ScrollArea, type ScrollAreaHandle } from '@corecat/ui/components/scroll-area'
import { isTyping } from '@corecat/ui/lib/keys'
import { createDrag, type Point } from '@corecat/ui/lib/drag'
import { useList, type DropKeys, type ListTo } from '@corecat/ui/lib/list'
import { createSelection } from '@corecat/ui/lib/selection'
import { startBoxing } from '@corecat/ui/lib/marquee'
import { press } from '@corecat/ui/lib/press'
import { useWheelZoom } from '@corecat/ui/lib/wheel-zoom'
import { onFolding, roomToCome } from '@corecat/ui/lib/folding'
import { fade, slide, transitions } from '@corecat/ui/motion'
import { cn } from 'cn'
import { AnimatePresence, motion } from 'motion/react'
import { FileX } from 'lucide-react'
import { startTransition, useContext, useEffect, useLayoutEffect, useRef, useState, type Dispatch, type MouseEvent, type PointerEvent, type ReactNode, type Ref } from 'react'
import { commandItems, type Actions, type CommandId } from './commands'
import { controlsWidth, levelFor, widthOf, type Level } from './Controls'
import { SaveRoom } from './SaveButton'
import { copyPages, shownDocs, type Action, type OpenDocument, type State } from './documents'
import { HoverPreview } from './HoverPreview'
import { t } from './i18n'
import { numbersOf } from './marks'
import { LABEL, PageThumb } from './PageThumb'
import { getSource } from './pdf/source'
import { askUnread, mayBeUnread, useUnread } from './pdf/unread'
import { useTurnAgain } from './TurnAgain'

// Pages are moved as every list's things are (corecat's useList, 52_v2_lists_rule.md; corecat 1.1.0, 72): the pages themselves carried,
// see-through, the others making room, to any document shown or onto one in the document list; Ctrl held as they're dropped, they're
// copied. Picking stays pdfcat's own (63, the user's choice): a click turns a page on or off, Shift and Ctrl as below; a drag from
// beside the pages picks a range in reading order; the keys are below. The selection is the documents' (documents.ts): useList is told
// what a drag carries (`carried`: dragged by itself, one not picked is carried alone, as in 1.x); corecat's own stays empty.
const pagePick = createSelection('pages'), pageDrag = createDrag<{ ids: string[] }>()
type PageMove = (p: { ids: string[] }, to: ListTo, keys: DropKeys) => void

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
  const saveRoom = useContext(SaveRoom)
  const level = width ? levelFor(width, docs.length, Math.max(0, ...docs.map(nameWidth)), counted, 24 + 24 + 16, saveRoom) : 0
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

  // What's picked (the documents'), in reading order
  const pickedNow = () => shownDocs(latest.current).flatMap((d) => d.pages.filter((p) => d.selected.has(p.id)).map((p) => p.id))
  // (a page pressed with a mouse is picked at once, as in 1.x; what a drag from it carries is what was picked before the press)
  const pressed = useRef<{ before: string[]; mouse: boolean } | null>(null)
  /** What a drag from a page carries: those picked before it was pressed, if it was one of them; else it alone */
  const carriedFrom = (key: string) => { const before = pressed.current?.before ?? pickedNow(); return before.includes(key) ? before : [key] }

  /** Dropped in a document's list (or onto one in the document list: at its end) */
  const moved: PageMove = ({ ids: carried }, to, { ctrl }) => {
    const ids = new Set(carried), visible = shownDocs(latest.current), doc = latest.current.docs.find((d) => d.id === to.list)
    if (!doc) return
    if (!ctrl && visible.some((d) => d.id !== doc.id && d.pages.length && d.pages.every((p) => ids.has(p.id)))) return onWouldEmpty()
    // (before `before`, among all its pages: those carried, there too, are taken out first)
    const at = to.before ? doc.pages.findIndex((p) => p.id === to.before) : doc.pages.length
    const copies = ctrl ? copyPages(latest.current.docs.flatMap((d) => d.pages.filter((p) => ids.has(p.id)))) : undefined
    dispatch({ type: 'send', ids, docId: doc.id, to: Math.max(0, at), copies })
  }
  // (a document in the document list takes them, at its end; lit while they're over it)
  useEffect(() => pageDrag.addResolver((p, at: Point, under) => {
    // (the document list's rows don't answer the pointer while something's carried (app.css): found by where they are)
    const inList = under.closest('[data-tab], [data-list="documents"]')
    const tab = inList && [...document.querySelectorAll<HTMLElement>('[data-tab]')].find((el) => { const r = el.getBoundingClientRect(); return at.x >= r.left && at.x < r.right && at.y >= r.top && at.y < r.bottom })
    const there = tab && latest.current.docs.find((d) => d.id === tab.dataset.tab && !d.missing)
    if (!there) return null
    return { key: `doc ${there.id} ${at.ctrl}`, into: tab.querySelector('[data-row]') ?? tab, copy: at.ctrl, run: () => moved(p, { list: there.id, index: there.pages.length, before: null }, { ctrl: at.ctrl, shift: false, alt: false }) }
  }), [])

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

  // While it's drawn, the pages it covers show it, here alone: they're selected, once, as it's let go of. (Selected as it went, what hangs on
  // whether any is (the page view showing just those, the tools, the count below) came and went as the pointer wandered)
  const [covered, setCovered] = useState<ReadonlySet<string> | null>(null)

  /** Dragging from beside a page: selects every page from where it starts to where it is, as with text, besides those selected */
  function dragRange(e: PointerEvent, click: () => void) {
    const from = content.current!.getBoundingClientRect()
    const startX = e.clientX - from.left, startY = e.clientY - from.top, start = placeAt(e.clientX, e.clientY)
    const all = shownDocs(latest.current).flatMap((d) => d.pages)
    const before = shownDocs(latest.current).flatMap((d) => [...d.selected])
    const { pointerId, pointerType } = e
    let range = '', dropped = false, chosen: ReadonlySet<string> | null = null, drawn: ReturnType<typeof startBoxing> | undefined
    endPress.current = press(e, {
      scroller: area.current!.element, click,
      start: () => { drawn = startBoxing(pointerType === 'mouse' ? pointerId : undefined) },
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
        setCovered(chosen = new Set([...before, ...all.slice(first, last).map((p) => p.id)]))
      },
      drop: () => { dropped = true },
      end: () => {
        band.current?.style.removeProperty('display')
        if (dropped && chosen) dispatch({ type: 'selectThese', ids: new Set(chosen) }) // (called off: as it was)
        setCovered(null)
        drawn?.(!dropped)
      },
    })
  }

  /** What a click on a page does (pdfcat's own rule: see above) */
  function clicked(pageId: string | undefined, { ctrl, shift }: { ctrl: boolean; shift: boolean }) {
    // (those selected stay so; with Ctrl it's never let go of, and the page view goes to it: just that, if none is selected)
    const mode = shift ? 'extend' : ctrl ? 'add' : 'toggle'
    if (pageId && mode === 'add' && !shownDocs(latest.current).some((d) => d.selected.size)) return onReveal(pageId)
    dispatch(pageId ? { type: 'select', pageId, mode } : { type: 'selectThese', ids: new Set() })
    if (pageId && mode === 'add') onReveal(pageId)
  }

  /** A page's sheet pressed (its list carries it, if it's dragged): with a mouse it's picked (or not) at once, and dragged, that's
   *  taken back, what was picked before going; else it's picked when it's let go of, as a click */
  function pressPage(e: PointerEvent, pageId: string) {
    if (e.button !== 0) return
    const mouse = e.pointerType === 'mouse'
    const mine = { before: pickedNow(), mouse }
    pressed.current = mine
    // (after the click it may be, which is told on the same pointerup; not over the next press, which may come first)
    window.addEventListener('pointerup', () => setTimeout(() => { if (pressed.current === mine) pressed.current = null }), { once: true, capture: true })
    if (mouse) clicked(pageId, { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey })
  }
  /** Carried: what the press did taken back */
  const carrying = () => {
    const was = pressed.current
    if (was?.mouse) dispatch({ type: 'selectThese', ids: new Set(was.before) })
  }
  /** Let go of without being dragged */
  const clickedPage = (pageId: string, keys: { ctrl: boolean; shift: boolean }) => { if (!pressed.current?.mouse) clicked(pageId, keys) }

  function down(e: PointerEvent) {
    const target = e.target as Element
    // (React tells of presses in the menu too, which is elsewhere in the page; a page's sheet is its list's, to be carried)
    if (e.button !== 0 || !e.currentTarget.contains(target) || target.closest('button, input') || target.closest('[data-page] [data-sheet]')) return
    endPress.current?.()
    const pageId = target.closest<HTMLElement>('[data-page]')?.dataset.page
    dragRange(e, () => clicked(pageId, { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey }))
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
                        <header data-stays data-head className="bg-background sticky top-0 z-[5] flex items-center gap-3 overflow-hidden pl-3" style={{ height: HEADER, paddingRight: controlsWidth(level, docs.length, saveRoom) + 28 }}>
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
                          doc={doc} size={size} width={width} focusable={focusable} pointed={pointed} covered={covered} onMove={moved} carried={carriedFrom} onClick={clickedPage} onPress={pressPage} onCarry={carrying} area={() => content.current} scroller={() => area.current?.element ?? null} ref={(list) => { if (list) lists.current.set(doc.id, list); else lists.current.delete(doc.id) }} />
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
  /** a box is being drawn: the pages that would be selected */
  covered: ReadonlySet<string> | null
  onMove: PageMove
  onClick: (pageId: string, keys: { ctrl: boolean; shift: boolean }) => void
  carried: (pageId: string) => string[]
  onPress: (e: PointerEvent, pageId: string) => void
  onCarry: () => void
  area: () => Element | null
  scroller: () => HTMLElement | null
}

function Pages({ ref, doc, size, width, focusable, pointed, covered, onMove, carried, onClick, onPress, onCarry, area, scroller }: PagesProps) {
  const g = gridLayout(doc.pages.length, size, width)
  const items = width ? doc.pages.map((page, i) => ({
    key: page.id, page, x: g.left + (i % g.columns) * g.stepX, y: TOP + Math.floor(i / g.columns) * g.stepY, width: g.cell, height: g.cell + LABEL,
  })) : []
  const numbers = numbersOf(doc.pages), selected = covered ?? doc.selected
  const list = useList({
    back: false, // (the pages selected are the app's: it sees to Back)
    drag: pageDrag, pick: pagePick, id: doc.id, keys: doc.pages.map((p) => p.id), axis: 'grid', box: false, copy: true,
    payload: (ids) => { onCarry(); return { ids } }, onMove, carried, click: (key, keys) => onClick(key, keys), places: () => items, area, scroller,
    label: (ids) => t('pageCount', { n: String(ids.length) }),
  })
  // (its keys are the workspace's own, as its focus is: see onKey)
  const { onKeyDown: _keys, ...listProps } = list.props
  return (
    <GlideList
      ref={ref} items={items} width="100%" height={g.height} always={focusable}
      list={{ ...listProps, tabIndex: -1, 'aria-multiselectable': true, 'aria-label': `${doc.name}: ${t('pages')}`, 'data-doc': doc.id, 'data-zooms': '' }}
      item={({ page }, i) => ({
        ...list.item(page.id),
        // (carried by its sheet; a press beside it picks a range, the workspace's)
        onPointerDown: (e) => { if ((e.target as Element).closest('[data-sheet]')) { onPress(e, page.id); list.item(page.id).onPointerDown(e) } },
        role: 'option', 'aria-selected': selected.has(page.id), 'aria-label': t('page', { n: String(i + 1) }),
        'aria-setsize': doc.pages.length, 'aria-posinset': i + 1, 'data-page': page.id, tabIndex: page.id === focusable ? 0 : -1,
        className: 'group cursor-default outline-none select-none',
      })}
    >
      {({ page }, i) => (
        <PageThumb page={page} number={i + 1} {...numbers.get(page.id)} source={getSource(page.sourceId)!} size={g.cell} selected={selected.has(page.id)} pointed={page.id === pointed} />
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

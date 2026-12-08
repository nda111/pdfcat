import { Button } from '@pdfcat/ui/components/button'
import { Checkbox } from '@pdfcat/ui/components/checkbox'
import { Input } from '@pdfcat/ui/components/input'
import { Segmented, type Kinds } from '@pdfcat/ui/components/segmented'
import { Slider } from '@pdfcat/ui/components/slider'
import { Widest } from '@pdfcat/ui/components/widest'
import { tryColor } from '@pdfcat/ui/lib/color'
import { isTyping, keyOf } from '@pdfcat/ui/lib/keys'
import { press } from '@pdfcat/ui/lib/press'
import { fade } from '@pdfcat/ui/motion'
import { cn } from 'cn'
import { Eraser, Highlighter, MessageSquare, Minus, MousePointer2, MoveDiagonal, MoveHorizontal, MoveUpRight, PaintBucket, PenTool, Pencil, Signature, Spline, SquareSplitHorizontal, SquaresExclude, SquaresIntersect, SquaresSubtract, SquaresUnite, Strikethrough, TextCursorInput, Trash2, Type, Underline, Waypoints, WrapText } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState, type ComponentProps, type ComponentType, type PointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { toast } from 'sonner'
import { commandFor } from './commands'
import { undoStep, type Page } from './documents'
import { t } from './i18n'
import { useKept } from './kept'
import { Colors } from './Marking'
import type { Grip } from './MarkupLayer'
import { textWidth, type Picture } from './marks'
import { SignDialog } from './Signing'
import { ALIGNS, boundsOf, boxBetween, canMove, frameOf, isForm, isOnText, isOpen, moved, pointFrom, quarters, settled, stretched, thinned, turnedBack, unturned, type Align, type Box, type FieldMarkup, type Markup, type Point, type Shaped, type TextBox } from './markup'
import type { PageView } from './PageView'
import { marksInFile, readMarks, useMarksInFiles } from './pdf/marked'
import { getSource } from './pdf/source'
import { isWithin, joined, KEEPS, kindOf, placeWithin, shapeIn, SHAPES, stepsOf, turner, withKind, withNode, withoutNode, withPlace, type Joining, type NodeKind, type ShapeName } from './shapes'
import { store } from './store'
import { selectedIn } from './text-selection'
import { useToolSteps, useUndoKeys } from './tool-steps'
import { NoteWriter, TextWriter } from './Writers'

export type MarkupTool = 'select' | 'highlight' | 'underline' | 'strike' | 'ink' | 'note' | 'text' | 'line' | 'arrow' | 'shape' | 'picture' | 'field'
type Icon = ComponentType<{ className?: string }>
const TOOLS: { value: MarkupTool; icon: Icon; key: string }[] = [
  { value: 'select', icon: MousePointer2, key: 'V' }, { value: 'highlight', icon: Highlighter, key: 'H' }, { value: 'underline', icon: Underline, key: 'U' }, { value: 'strike', icon: Strikethrough, key: 'S' }, { value: 'ink', icon: Pencil, key: 'P' },
  { value: 'note', icon: MessageSquare, key: 'N' }, { value: 'text', icon: Type, key: 'T' }, { value: 'line', icon: Minus, key: 'L' }, { value: 'arrow', icon: MoveUpRight, key: 'A' }, { value: 'shape', icon: Pencil, key: 'R' }, { value: 'picture', icon: Signature, key: 'G' }, { value: 'field', icon: TextCursorInput, key: 'F' },
]
const JOININGS: { how: Joining | 'divide'; icon: Icon }[] = [{ how: 'unite', icon: SquaresUnite }, { how: 'subtract', icon: SquaresSubtract }, { how: 'intersect', icon: SquaresIntersect }, { how: 'exclude', icon: SquaresExclude }, { how: 'divide', icon: SquareSplitHorizontal }]

/** Lines: drawn from end to end, or bent, point by point */
const sign = (d: string) => function Sign({ className }: { className?: string }) { return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}><path d={d} /></svg> }
const LINES = { straight: sign('M4 20 20 4'), bent: sign('M3 19 9 7l6 9 6-12') }, ARROWS = { straight: MoveUpRight, both: MoveDiagonal, bent: sign('M3 19 9 8l5 8 7-11M15 4.5l6 .5-.5 6') }

/** A shape's sign: the shape itself */
const iconOf = Object.fromEntries(SHAPES.map((name) => [name, function ShapeIcon({ className }: { className?: string }) {
  const low = name === 'block' || name === 'rect' || name === 'round' ? 5 : 3
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" aria-hidden className={className}><path d={stepsOf(shapeIn(name, { left: 3, top: low, width: 18, height: 24 - 2 * low }, 1), (p) => p.join(' '))} /></svg>
}])) as Record<ShapeName, Icon>

// What each tool has in hand, kept in this browser
type Style = { color: string; opacity: number; width: number; size: number; align: Align; fill: string | null }
const INK = '#e60000', FIRST: Partial<Record<MarkupTool, Partial<Style>>> = { highlight: { color: '#ffd83b', opacity: 0.55 }, note: { color: '#f79a3b' }, text: { width: 0 }, field: { color: '#111111', width: 1, size: 0 } }
const firstOf = (tool: MarkupTool): Style => ({ color: INK, opacity: 1, width: 2, size: 14, align: 'top left', fill: null, ...FIRST[tool] })
const KEY = 'pdfcat:markup-styles'
const keptStyles = (): Partial<Record<MarkupTool, Partial<Style>>> => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}')
  } catch { return {} }
}
const toolOf = (m: Markup): MarkupTool => (m.kind === 'other' ? 'select' : m.kind === 'shape' && isOpen(m) ? (m.heads ? 'arrow' : 'line') : m.kind)

type Props = { on: boolean; /** a signature is asked for (each time another number) */ signing: number; pages: Page[]; /** those in sight */ here: Page[]; onChange: (pageId: string, markups: Markup[], without: string[]) => void; /** takes all of them off those pages (`without`: the files' own, by page) */ onClear: (without: ReadonlyMap<string, string[]>) => void; onEnd: () => void }
type Picked = { pageId: string; ids: ReadonlySet<string> }
/** A note, or text on the page, being written; `n` tells one time from the next */
type Writing = { n: number; pageId: string; markup: Extract<Markup, { kind: 'note' | 'text' }>; isNew: boolean; place: { x: number; y: number } }

/** Marking up in the page view: each mark is done to the page as it's made, and can be undone by itself */
export function useMarkingUp({ on, signing, pages, here, onChange, onClear, onEnd }: Props) {
  useMarksInFiles()
  const [tool, setTool] = useKept<MarkupTool>('markup-tool', 'highlight'), [shape, setShape] = useKept<ShapeName>('markup-shape', 'rect'), [lineKind, setLineKind] = useKept<keyof typeof LINES>('markup-line', 'straight'), [arrowKind, setArrowKind] = useKept<keyof typeof ARROWS>('markup-arrow', 'straight')
  const [styles, setStyles] = useState(keptStyles)
  const [picked, setPicked] = useState<Picked | null>(null)
  const [path, setPath] = useState<{ id: string; point: { c: number; i: number } | null } | null>(null) // (the one picked is changed point by point)
  const [draft, setDraft] = useState<{ pageId: string; markups: Markup[] } | null>(null) // (being drawn, moved or changed)
  const [writing, setWriting] = useState<Writing | null>(null), counted = useRef(0)
  const [bending, setBending] = useState<{ pageId: string; points: Point[]; /** where the pointer is */ to: Point | null; markup: Shaped } | null>(null) // (a line, point by point)
  const [stamp, setStamp] = useState<Picture | null>(null), [making, setMaking] = useState(false), [asked, setAsked] = useState(signing) // (the picture in hand, to be put somewhere)
  if (asked !== signing) {
    setAsked(signing)
    setMaking(true)
  }
  const [band, setBand] = useState<{ left: number; top: number; width: number; height: number } | null>(null) // (dragged around those to be picked, on the screen)
  const stop = useRef<() => void>(undefined), clicked = useRef({ id: '', time: 0 })
  useEffect(() => () => stop.current?.(), [])
  const [was, setWas] = useState(on)
  if (was !== on) {
    setWas(on)
    setPicked(null)
    setPath(null)
    setDraft(null)
    setWriting(null)
    setBending(null)
    setStamp(null)
  }
  const pageOf = (id: string) => pages.find((p) => p.id === id), sizeOf = (page: Page) => getSource(page.sourceId)!.sizes[page.index]!
  // Its file's own marks, but those changed since, and those made here: all alike
  const inFile = useRef(new WeakMap<Markup, Map<string, Markup>>())
  const ownOf = (page: Page) => marksInFile(page).filter((m) => !page.without?.includes(m.annot!)).map((m) => {
    const known = inFile.current.get(m) ?? new Map<string, Markup>()
    inFile.current.set(m, known)
    if (!known.has(page.id)) known.set(page.id, { ...m, id: `${page.id} ${m.annot}` })
    return known.get(page.id)!
  })
  const marksOn = (page: Page) => [...ownOf(page), ...(page.markups ?? [])]

  /** Puts them on a page (those there already as they are now), takes others away */
  const put = (page: Page, markups: Markup[], gone: ReadonlySet<string> = new Set()) => {
    const time = Date.now(), fresh = new Map(markups.map((m) => [m.id, { ...m, time }])), there = page.markups ?? [], own = ownOf(page)
    const without = own.filter((m) => fresh.has(m.id) || gone.has(m.id)).map((m) => m.annot!), next = there.filter((m) => !gone.has(m.id)).map((m) => fresh.get(m.id) ?? m)
    for (const m of there) fresh.delete(m.id)
    onChange(page.id, [...next, ...fresh.values()], [...(page.without ?? []), ...without])
  }
  const remove = (page: Page, ids: ReadonlySet<string>) => {
    // (one of the file's that was changed stays away)
    put(page, [], ids)
    setPicked(null)
    setPath(null)
  }

  // Changed bit by bit (by a slider, or the arrow keys): one step, once that stops
  const waiting = useRef<{ timer: number; page: string; markups: Markup[] } | null>(null)
  const settle = () => {
    const w = waiting.current, page = w && pageOf(w.page)
    waiting.current = null
    if (!w) return
    clearTimeout(w.timer)
    setDraft(null)
    if (page) put(page, w.markups)
  }
  const bitByBit = (page: Page, markups: Markup[]) => {
    if (waiting.current) clearTimeout(waiting.current.timer)
    waiting.current = { page: page.id, markups, timer: window.setTimeout(() => latest.current.settle(), 400) }
    setDraft({ pageId: page.id, markups })
  }

  const pagePicked = picked ? pageOf(picked.pageId) : undefined, now = pagePicked && draft?.pageId === pagePicked.id ? draft.markups : []
  const chosen = pagePicked ? marksOn(pagePicked).filter((m) => picked!.ids.has(m.id)).map((m) => now.find((d) => d.id === m.id) ?? m) : []
  const written = writing?.markup.kind === 'text' ? writing.markup : undefined, subject = written ?? chosen[0]
  const styleOf = (which: MarkupTool): Style => ({ ...firstOf(which), ...styles[which] })
  const current: MarkupTool = subject ? toolOf(subject) : tool
  const style: Style = { ...styleOf(current), ...(subject && { color: subject.color, opacity: subject.opacity, ...('width' in subject && { width: subject.width ?? 0 }), ...((subject.kind === 'shape' || subject.kind === 'text' || subject.kind === 'field') && { fill: subject.fill ?? null }), ...(subject.kind === 'field' && { size: subject.size }), ...(subject.kind === 'text' && { size: subject.size, align: subject.align }) }) }
  // What's set with nothing picked isn't on any page: that's undone by itself, as long as nothing was done to one since
  const steps = useToolSteps(on, { styles, at: undoStep(store.get()) }, (to) => setStyles(to.styles)), since = useRef<(number | null)[]>([])
  useUndoKeys(on, (which) => {
    const at = undoStep(store.get())
    if (which === 'redo') return steps.redo() && !!since.current.push(at)
    if (waiting.current || !steps.count() || since.current.at(-1) !== at) return false
    since.current.pop()
    return steps.undo()
  })
  /** What's picked, or being written, looks like that from now on, and so does the next one made */
  function restyle(change: Partial<Style>, slowly = false) {
    if (!chosen.length && !written) {
      const before = steps.count()
      steps.note(`${current} ${Object.keys(change).join()}`)
      if (steps.count() > before) since.current.push(undoStep(store.get()))
    }
    const next = { ...styles, [current]: { ...styles[current], ...change } }
    setStyles(next)
    try {
      localStorage.setItem(KEY, JSON.stringify(next))
    } catch { /* not allowed: it isn't kept */ }
    const changed = <M extends Markup>(m: M): M => {
      const { fill, color, opacity, width, size, align } = change, out = { ...m, ...(color && { color }), ...(opacity !== undefined && { opacity }) } as Markup
      if (width !== undefined && 'width' in out && out.kind !== 'text') out.width = width
      if (fill !== undefined && (out.kind === 'shape' || out.kind === 'text' || out.kind === 'field')) out.fill = fill ?? undefined
      if (out.kind === 'text') Object.assign(out, size && { size }, align && { align })
      if (out.kind === 'field' && size !== undefined) out.size = size
      return out as M
    }
    if (writing && written) return setWriting({ ...writing, markup: changed(written) })
    const some = chosen.filter((m) => m.kind !== 'other').map(changed)
    if (!pagePicked || !some.length) return
    if (slowly) bitByBit(pagePicked, some)
    else {
      settle()
      put(pagePicked, some)
    }
  }
  /** The box as big as the text, or the text broken to fit the box as it's seen now */
  function refit(hugs: boolean) {
    const change = (m: TextBox, page: Page): TextBox => (hugs ? { ...m, hugs } : { ...settled(m, sizeOf(page), textWidth), hugs: undefined })
    if (writing && written) return setWriting({ ...writing, markup: change(written, pageOf(writing.pageId)!) })
    settle()
    if (pagePicked) put(pagePicked, chosen.flatMap((m) => (m.kind === 'text' ? [change(m, pagePicked)] : [])))
  }
  const common = (which: MarkupTool) => ({ id: crypto.randomUUID(), color: styleOf(which).color, opacity: styleOf(which).opacity, time: Date.now() })

  function choose(to: MarkupTool) {
    finish()
    endBending()
    settle()
    if (to === 'picture') return setMaking(true)
    setTool(to)
    setPicked(null)
    setPath(null)
  }
  /** Made just now: it can be changed at once */
  const pick = (page: Page, ...ids: string[]) => {
    setTool('select')
    setPicked({ pageId: page.id, ids: new Set(ids) })
    setPath(null)
  }

  const bentBy = ({ markup, points }: NonNullable<typeof bending>): Shaped => ({ ...markup, contours: [{ closed: false, nodes: points.map((at) => ({ at })) }] })
  /** The line is done, with the points it has (one alone is none) */
  function endBending() {
    const b = bending, page = b && pageOf(b.pageId)
    setBending(null)
    if (!b || !page || b.points.length < 2) return
    const made = bentBy(b)
    put(page, [made])
    pick(page, made.id)
  }
  // (to the pointer, until that's clicked)
  const whereNow = useRef<(e: globalThis.PointerEvent) => void>(undefined)
  useEffect(() => {
    whereNow.current = (e) => {
      const page = bending && pageOf(bending.pageId), whole = document.querySelector(`[data-preview="${bending?.pageId}"] [data-whole]`)
      if (!page || !whole) return
      const at = placeIn(whole.getBoundingClientRect(), page)(e.clientX, e.clientY)
      setBending({ ...bending, to: e.shiftKey ? even(bending.points.at(-1)!, at, page, true) : at })
    }
  })
  const isBending = !!bending
  useEffect(() => {
    if (!isBending) return
    const listen = (e: globalThis.PointerEvent) => whereNow.current?.(e)
    window.addEventListener('pointermove', listen)
    return () => window.removeEventListener('pointermove', listen)
  }, [isBending])

  /** What's selected on the pages, marked; each page's part by itself */
  const onSelection = (kind: 'highlight' | 'underline' | 'strike') => {
    for (const { pageId, lines, text, turn } of selectedIn()) {
      const page = pageOf(pageId)
      if (page) put(page, [{ ...common(kind), kind, lines: lines.map((b) => turnedBack(b, page.rotation)), turn, text }])
    }
    getSelection()?.empty()
  }
  useEffect(() => {
    if (!on || !isOnText(tool)) return
    const up = () => setTimeout(() => { if (getSelection()?.toString().trim()) latest.current.onSelection(tool) }) // (once the selection has its end)
    window.addEventListener('pointerup', up)
    return () => window.removeEventListener('pointerup', up)
  }, [on, tool])

  /** Writing in a note, or text on the page: one that's there, or a new one */
  function write(page: Page, markup: Writing['markup'], place = { x: 0, y: 0 }, isNew = false) {
    settle()
    setWriting({ n: ++counted.current, pageId: page.id, markup, isNew, place })
  }
  /** What's written is kept, whichever way it's left; empty, it goes */
  function finish(text?: string) {
    const w = writing, page = w && pageOf(w.pageId)
    setWriting(null)
    if (!w || !page) return
    const said = (text ?? w.markup.text).trimEnd(), before = marksOn(page).find((m) => m.id === w.markup.id)
    if (!said.trim()) return before ? remove(page, new Set([before.id])) : undefined
    const bare = { ...w.markup, text: said }, next = bare.kind === 'text' && bare.hugs ? settled(bare, sizeOf(page), textWidth) : bare, same = before && JSON.stringify({ ...before, time: 0 }) === JSON.stringify({ ...next, time: 0 })
    if (!same) put(page, [next])
    if (on && w.isNew) pick(page, next.id)
  }

  /** The shapes picked, made one */
  async function join(how: Joining | 'divide') {
    const some = chosen.filter((m): m is Shaped => m.kind === 'shape' && m.contours.every((c) => c.closed)).map((m) => unturned(m, pagePicked ? sizeOf(pagePicked) : { width: 1, height: 1 })), page = pagePicked, [first] = some
    if (!page || !first || some.length < 2) return
    try {
      const pieces = await joined(some.map((m) => m.contours), how, sizeOf(page))
      if (!pieces.length) return void toast.info(t('joinNothing'))
      // (made one, as the first looks; in pieces, each as the one that's in front there)
      const made = pieces.map((contours): Shaped => {
        const at = how === 'divide' ? placeWithin(contours) : null, { annot: _, ...rest } = (at && some.findLast((m) => isWithin(m.contours, at))) || first
        return { ...rest, id: crypto.randomUUID(), shape: 'path', contours, turned: undefined }
      })
      put(page, made, new Set(some.map((m) => m.id)))
      pick(page, ...made.map((m) => m.id))
    } catch (e) {
      console.error(e)
      toast.error(t('joinFailed'))
    }
  }

  /** All there are on the pages in sight, the files' own too */
  async function clear() {
    finish()
    settle()
    await Promise.all([...new Set(here.map((p) => p.sourceId))].map((id) => readMarks(getSource(id)!))).catch(console.error)
    const own = new Map(here.map((p) => [p.id, ownOf(p).flatMap((m) => (isForm(m) ? [] : m.annot!))])), n = here.reduce((sum, p) => sum + (p.markups?.filter((m) => !isForm(m)).length ?? 0) + own.get(p.id)!.length, 0)
    if (!n) return void toast.info(t('markupNone'))
    onClear(own)
    setPicked(null)
    setPath(null)
    toast.success(t('markupCleared', { n: String(n) }))
  }

  // ---- by the points of a shape
  const pathed = path ? chosen.find((m): m is Shaped => m.kind === 'shape' && m.id === path.id) : undefined, point = path?.point && pathed?.contours[path.point.c]?.nodes[path.point.i] ? path.point : null
  const reshape = (contours: Shaped['contours'], to: typeof point = point) => {
    if (!pathed || !pagePicked) return
    if (!contours.length) return remove(pagePicked, new Set([pathed.id]))
    put(pagePicked, [{ ...pathed, shape: 'path', contours }])
    setPath({ id: pathed.id, point: to })
  }
  const ratioOf = (page: Page) => sizeOf(page).width / sizeOf(page).height
  const removePoint = () => { if (pathed && point) reshape(withoutNode(pathed.contours, point.c, point.i), null) }
  const setKind = (kind: NodeKind) => { if (pathed && point) reshape(withKind(pathed.contours, point.c, point.i, kind, ratioOf(pagePicked!))) }
  const editPath = (m: Markup | undefined, page = pagePicked) => {
    settle()
    if (m?.kind !== 'shape' || !page) return
    if (m.turned) put(page, [unturned(m, sizeOf(page))]) // (its points are where they're seen from then on)
    setPath({ id: m.id, point: null })
  }

  const keys = (e: KeyboardEvent) => {
    const target = e.target as Element
    if (e.defaultPrevented || (isTyping(target) && !target.matches('[type=range]')) || target.closest?.('[role=dialog], [role=menu]')) return
    const key = keyOf(e), done = (act?: () => void) => {
      e.preventDefault()
      e.stopPropagation()
      act?.()
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return key === 'z' || key === 'y' || key === 's' ? settle() : undefined
    if (bending && (key === 'enter' || key === 'escape')) return done(endBending)
    if (bending && key === 'delete') return done(() => setBending(bending.points.length > 1 ? { ...bending, points: bending.points.slice(0, -1) } : null))
    if (key === 'escape') return done(() => (path ? (point ? setPath({ ...path, point: null }) : setPath(null)) : chosen.length ? (settle(), setPicked(null)) : onEnd()))
    if (key === 'delete') return done(() => (point ? removePoint() : pagePicked && chosen.length ? remove(pagePicked, new Set(chosen.map((m) => m.id))) : undefined)) // (with none picked, no page either)
    if (key === 'enter' && chosen.length === 1 && !target.closest('button, a')) {
      const m = chosen[0]!
      if (m.kind === 'text') return done(() => write(pagePicked!, m))
      if (m.kind === 'note') return done(() => write(pagePicked!, m, placeOf(m.id)))
      if (m.kind === 'shape') return done(() => (path ? setPath(null) : editPath(m)))
    }
    const way = ({ arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] } as Record<string, [number, number]>)[key]
    if (way && pagePicked && chosen.some(canMove) && !target.matches('[type=range], [role=radio], [role=slider]')) {
      const { width, height } = sizeOf(pagePicked), by = e.shiftKey ? 10 : 1, [dx, dy] = [0, 0].map((_, i) => way[i]!) as [number, number]
      const a = pointFrom([0, 0], pagePicked.rotation), b = pointFrom([dx, dy], pagePicked.rotation)
      return done(() => bitByBit(pagePicked, chosen.filter(canMove).map((m) => moved(m, (Math.sign(b[0] - a[0]) * by) / width, (Math.sign(b[1] - a[1]) * by) / height))))
    }
    // The tools' own keys; what's on the same ones elsewhere, or on others, isn't for now
    const mine = TOOLS.find((o) => o.key.toLowerCase() === key)
    if (mine) return done(() => {
      const after = <T,>(all: readonly T[], now: T) => all[(all.indexOf(now) + 1) % all.length]!
      if (e.shiftKey && mine.value === 'shape') setShape(after(SHAPES, shape))
      if (e.shiftKey && mine.value === 'line') setLineKind(after(Object.keys(LINES) as (keyof typeof LINES)[], lineKind))
      if (e.shiftKey && mine.value === 'arrow') setArrowKind(after(Object.keys(ARROWS) as (keyof typeof ARROWS)[], arrowKind))
      choose(mine.value)
    })
    if (commandFor(e)) done()
  }
  const latest = useRef({ keys, onSelection, settle, finish })
  useEffect(() => { latest.current = { keys, onSelection, settle, finish } })
  useEffect(() => {
    if (!on) return
    const listen = (e: KeyboardEvent) => latest.current.keys(e)
    window.addEventListener('keydown', listen, { capture: true })
    return () => {
      window.removeEventListener('keydown', listen, { capture: true })
      latest.current.settle()
    }
  }, [on])

  /** The place under the pointer, in parts of the page */
  const placeIn = (box: DOMRect, page: Page) => (x: number, y: number): Point => pointFrom([Math.max(0, Math.min(1, (x - box.left) / box.width)), Math.max(0, Math.min(1, (y - box.top) / box.height))], page.rotation)
  const wholeOf = (e: PointerEvent) => (e.currentTarget as Element).closest('[data-preview]')!.querySelector('[data-whole]')!
  const placeOf = (id: string) => { const r = document.querySelector(`[data-preview] [data-held="${CSS.escape(id)}"]`)?.getBoundingClientRect(); return { x: r?.left ?? 100, y: (r?.bottom ?? 100) + 4 } }
  /** With Shift: as wide as high, or straight across, down or halfway between */
  const even = (from: Point, to: Point, page: Page, line: boolean): Point => {
    const { width, height } = sizeOf(page), dx = (to[0] - from[0]) * width, dy = (to[1] - from[1]) * height
    if (!line) { const by = Math.max(Math.abs(dx), Math.abs(dy)); return [from[0] + ((Math.sign(dx) || 1) * by) / width, from[1] + ((Math.sign(dy) || 1) * by) / height] }
    const a = (Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI) / 4, far = Math.hypot(dx, dy)
    return [from[0] + (far * Math.cos(a)) / width, from[1] + (far * Math.sin(a)) / height]
  }
  /** A shape as it's read on the page turned as it is */
  const shapeFor = (name: ShapeName, box: Box, page: Page, rotation = page.rotation): Shaped['contours'] => {
    const { width, height } = sizeOf(page), side = rotation % 180 !== 0, turned = (p: Point) => pointFrom(p, rotation), over = boxBetween(...([[box.left, box.top], [box.left + box.width, box.top + box.height]].map((p) => pointFrom(p as Point, -rotation)) as [Point, Point]))
    return shapeIn(name, over, side ? height / width : width / height).map((c) => ({ ...c, nodes: c.nodes.map((n) => ({ ...n, at: turned(n.at), ...(n.in && { in: turned(n.in) }), ...(n.out && { out: turned(n.out) }) })) }))
  }

  /** Drawing on a page */
  function down(e: PointerEvent, page: Page) {
    if (e.button !== 0 || !on || tool === 'select' || isOnText(tool)) return
    e.preventDefault()
    e.stopPropagation()
    if (writing) return finish()
    const whole = wholeOf(e), place = (x: number, y: number) => placeIn(whole.getBoundingClientRect(), page)(x, y), from = place(e.clientX, e.clientY), sheet = sizeOf(page), base = common(tool), { width, size, align, fill } = styleOf(tool)
    if (tool === 'picture') {
      if (!stamp) return setMaking(true)
      // (clicked, it's as wide as a signature is, its middle there; dragged, from there to there)
      const turn = quarters(page.rotation), shown = turn % 2 ? { width: sheet.height, height: sheet.width } : sheet, start = pointFrom(from, -page.rotation), ratio = stamp.height / stamp.width
      const put_ = (wide: number, middle: Point): Markup => { const w = wide / shown.width, h = (wide * ratio) / shown.height; return { ...base, opacity: 1, kind: 'picture', picture: stamp, way: turn, box: turnedBack({ left: middle[0] - w / 2, top: middle[1] - h / 2, width: w, height: h }, page.rotation) } }
      let made = put_(Math.min(150, shown.width * 0.5, 130 / ratio), start)
      stop.current?.()
      stop.current = press(e, {
        slack: 6, scroller: whole.closest<HTMLElement>('[data-scroller]'),
        click: () => { put(page, [made]); pick(page, made.id) },
        move: ({ x, y }) => { const to = pointFrom(place(x, y), -page.rotation), wide = Math.max(16, Math.abs(to[0] - start[0]) * shown.width), way = to[1] < start[1] ? -1 : 1; made = put_(wide, [(start[0] + to[0]) / 2, start[1] + (way * wide * ratio) / shown.height / 2]); setDraft({ pageId: page.id, markups: [made] }) },
        drop: () => { put(pageOf(page.id) ?? page, [made]); pick(page, made.id) },
        end: () => setDraft(null),
      })
      return
    }
    if (tool === 'field') {
      // (clicked, as big as a line takes, from there; dragged, from there to there)
      const turn = quarters(page.rotation), shown = turn % 2 ? { width: sheet.height, height: sheet.width } : sheet, [x, y] = pointFrom(from, -page.rotation), names = new Set(pages.flatMap((p) => marksOn(p).flatMap((m) => (m.kind === 'field' ? m.name : []))))
      let n = 1
      while (names.has(t('fieldName', { n: String(n) }))) n++
      let made: Markup = { ...base, opacity: 1, kind: 'field', name: t('fieldName', { n: String(n) }), value: '', size, align: 'left', edge: '#8a8a8a', width, way: turn, ...(fill && { fill }), box: turnedBack({ left: Math.min(x, 1 - 160 / shown.width), top: Math.min(y, 1 - 22 / shown.height), width: 160 / shown.width, height: 22 / shown.height }, page.rotation) }
      const done = () => { put(pageOf(page.id) ?? page, [made]); pick(page, made.id) }
      stop.current?.()
      stop.current = press(e, {
        slack: 6, scroller: whole.closest<HTMLElement>('[data-scroller]'), click: done, end: () => setDraft(null),
        move: ({ x, y }) => {
          const box = boxBetween(from, place(x, y)), high = (turn % 2 ? box.width * sheet.width : box.height * sheet.height)
          made = { ...made, box, multiline: high > 44 || undefined } as Markup
          setDraft({ pageId: page.id, markups: [made] })
        },
        drop: () => { const b = (made as FieldMarkup).box; if (b.width * sheet.width > 6 && b.height * sheet.height > 6) done() },
      })
      return
    }
    if (tool === 'note') return write(page, { ...base, kind: 'note', at: from, text: '' }, { x: e.clientX, y: e.clientY }, true)
    if ((tool === 'line' && lineKind === 'bent') || (tool === 'arrow' && arrowKind === 'bent')) {
      const b = bending?.pageId === page.id ? bending : null, last = b?.points.at(-1), at = last && e.shiftKey ? even(last, from, page, true) : from
      if (!b) {
        endBending()
        return setBending({ pageId: page.id, points: [from], to: null, markup: { ...base, kind: 'shape', shape: 'path', contours: [], width, ...(tool === 'arrow' && { heads: 'end' as const }) } })
      }
      // (clicked twice, it ends there)
      if (Math.hypot((at[0] - last![0]) * sheet.width, (at[1] - last![1]) * sheet.height) < 3) return endBending()
      return setBending({ ...b, points: [...b.points, at], to: null })
    }
    const points: Point[] = [from], turn = quarters(page.rotation)
    let made: Markup | null = null
    stop.current?.()
    stop.current = press(e, {
      slack: tool === 'text' ? 6 : 2, scroller: whole.closest<HTMLElement>('[data-scroller]'),
      // (text: clicked, a box that grows with it; dragged, one it's broken to fit)
      click: () => {
        if (tool !== 'text') return
        const shown = turn % 2 ? { width: sheet.height, height: sheet.width } : sheet, [x, y] = pointFrom(from, -page.rotation), wide = 4 / shown.width
        write(page, { ...base, kind: 'text', box: turnedBack({ left: x, top: y, width: wide, height: 0 }, page.rotation), text: '', size, align, turn, hugs: true, ...(fill && { fill }) }, undefined, true)
      },
      move: ({ x, y, shift }) => {
        let to = place(x, y)
        if (shift && tool !== 'ink') to = even(from, to, page, tool === 'line' || tool === 'arrow')
        if (tool === 'ink') {
          const last = points.at(-1)!
          if (to[0] !== last[0] || to[1] !== last[1]) points.push(to)
          made = { ...base, kind: 'ink', strokes: [[...points]], width }
        } else if (tool === 'line' || tool === 'arrow') made = { ...base, kind: tool, from, to, width, ...(tool === 'arrow' && arrowKind === 'both' && { both: true }) }
        else if (tool === 'text') made = { ...base, kind: 'text', box: boxBetween(from, to), text: '', size, align, turn, ...(fill && { fill }) }
        else if (tool === 'shape') made = { ...base, kind: 'shape', shape, contours: shapeFor(shape, boxBetween(from, to), page), width, ...(turn && { way: turn }), ...(fill && { fill }) }
        if (made) setDraft({ pageId: page.id, markups: [made] })
      },
      drop: () => {
        const there = pageOf(page.id) ?? page
        if (!made) return
        if (made.kind === 'text') return write(there, made, undefined, true)
        put(there, [made.kind === 'ink' ? { ...made, strokes: made.strokes.map((s) => thinned(s, 0.6 / sheet.width)) } : made])
        if (made.kind !== 'ink') pick(there, made.id)
      },
      end: () => setDraft(null),
    })
  }

  /** One that's there: picked, moved, or changed by what it has for that; twice, written in or changed point by point */
  function hold(e: PointerEvent, page: Page, m: Markup, grip?: Grip) {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    if (writing) return finish()
    settle()
    const twice = !grip && clicked.current.id === m.id && performance.now() - clicked.current.time < 450
    const whole = wholeOf(e), place = (x: number, y: number) => placeIn(whole.getBoundingClientRect(), page)(x, y), from = place(e.clientX, e.clientY), { width: w, height: h } = sizeOf(page), ratio = w / h, same = picked?.pageId === page.id ? picked.ids : new Set<string>()
    const ids = e.shiftKey && !grip ? new Set(same.has(m.id) ? [...same].filter((id) => id !== m.id) : [...same, m.id]) : same.has(m.id) ? same : new Set([m.id])
    if (!grip || path?.id !== m.id) setPath(null)
    setPicked(ids.size ? { pageId: page.id, ids } : null)
    const group = marksOn(page).filter((o) => ids.has(o.id) && canMove(o)), about = { x: e.clientX, y: e.clientY }
    let subject = m, next: Markup[] = [], at: { c: number; i: number; which: 'at' | 'in' | 'out' } | null = grip && typeof grip === 'object' && 'c' in grip ? grip : null
    if (grip === 'line' && m.kind === 'shape') {
      // (one more point there, dragged on at once)
      const more = withNode(m.contours, from, (a, b) => Math.hypot((a[0] - b[0]) * w, (a[1] - b[1]) * h))
      if (!more) return
      subject = { ...m, shape: 'path', contours: more.contours }
      at = { c: more.c, i: more.i, which: 'at' }
      put(page, [subject])
    }
    if (at) setPath({ id: m.id, point: { c: at.c, i: at.i } })
    const frame = frameOf(m), middle: Point = frame ? [frame.left + frame.width / 2, frame.top + frame.height / 2] : [0, 0], angle = m.kind === 'shape' || m.kind === 'text' || m.kind === 'picture' ? (m.turned ?? 0) : 0, pt = { width: w, height: h }
    const toward = ([x, y]: Point) => (Math.atan2((y - middle[1]) * h, (x - middle[0]) * w) * 180) / Math.PI, freely = (x: number, y: number) => { const r = whole.getBoundingClientRect(); return pointFrom([(x - r.left) / r.width, (y - r.top) / r.height], page.rotation) }
    stop.current?.()
    stop.current = press(e, {
      slack: 3, scroller: whole.closest<HTMLElement>('[data-scroller]'),
      click: () => {
        clicked.current = { id: twice ? '' : m.id, time: performance.now() }
        if (at?.which === 'at' && e.altKey && subject.kind === 'shape') reshapeAt(page, subject, at)
        if (!twice || e.shiftKey) return
        if (m.kind === 'text' || m.kind === 'note') write(page, m, about)
        else if (m.kind === 'shape') editPath(m, page)
      },
      move: ({ x, y, shift, alt, ctrl }) => {
        let to = place(x, y)
        if (at && subject.kind === 'shape') {
          // (a point pulled with Alt has handles pulled out of it, both alike; a handle with Alt takes the other along, with Ctrl it goes alone; with Shift, straight or halfway)
          const node = subject.contours[at.c]!.nodes[at.i]!, pulls = at.which === 'at' && e.altKey
          if (shift) to = even(node.at, to, page, true)
          next = [{ ...subject, shape: 'path', contours: withPlace(subject.contours, at.c, at.i, pulls ? 'out' : at.which, to, ratio, pulls || alt ? 'alike' : ctrl ? 'apart' : undefined) }]
        } else if (grip === 'turn' && (m.kind === 'shape' || m.kind === 'text' || m.kind === 'picture')) next = [{ ...m, turned: turnOf(angle + toward(freely(x, y)) - toward(freely(e.clientX, e.clientY)), shift) }]
        else if (!grip) next = group.map((o) => moved(o, to[0] - from[0], to[1] - from[1]))
        else if (typeof grip === 'object' && 'end' in grip && (m.kind === 'line' || m.kind === 'arrow')) {
          if (shift) to = even(m[grip.end === 'to' ? 'from' : 'to'], to, page, true)
          next = [{ ...m, [grip.end]: to }]
        } else if (typeof grip === 'object' && 'side' in grip && frame) {
          if (angle) to = turner(middle, -angle, pt)(to) // (as if it weren't turned)
          const [sx, sy] = grip.side, grown = m.kind === 'text' ? boundsOf(m, { width: w, height: h }, textWidth) : null
          const b = grown ? { left: grown.x / w, top: grown.y / h, width: grown.w / w, height: grown.h / h } : frame, fixed: Point = [sx > 0 ? b.left : b.left + b.width, sy > 0 ? b.top : b.top + b.height]
          // (a picture stays in proportion, unless it's not to)
          if (sx && sy && m.kind !== 'text' && (m.kind === 'picture' ? !shift : shift)) {
            const by = Math.max((Math.abs(to[0] - fixed[0]) || 0) / (b.width || 1), (Math.abs(to[1] - fixed[1]) || 0) / (b.height || 1))
            to = [fixed[0] + (Math.sign(to[0] - fixed[0]) || sx) * by * b.width, fixed[1] + (Math.sign(to[1] - fixed[1]) || sy) * by * b.height]
          }
          const over = boxBetween([sx ? fixed[0] : b.left, sy ? fixed[1] : b.top], [sx ? to[0] : b.left + b.width, sy ? to[1] : b.top + b.height])
          next = [m.kind === 'text' ? { ...m, hugs: undefined, box: atLeast(over, m, w, h, [sx, sy]) } : m.kind === 'shape' && KEEPS.includes(m.shape) ? { ...m, contours: shapeFor(m.shape as ShapeName, over, page, (m.way ?? 0) * 90) } : stretched(m, frame, over)]
          if (angle) {
            const over = frameOf(next[0]!)!
            // (and what isn't dragged stays where it's seen, though its middle is another now)
            const at: Point = [sx ? fixed[0] : b.left + b.width / 2, sy ? fixed[1] : b.top + b.height / 2], was = turner(middle, angle, pt)(at), is = turner([over.left + over.width / 2, over.top + over.height / 2], angle, pt)(at)
            next = next.map((o) => moved(o, was[0] - is[0], was[1] - is[1]))
          }
        }
        if (next.length) setDraft({ pageId: page.id, markups: next })
      },
      drop: () => { if (next.length) put(pageOf(page.id) ?? page, next) },
      end: () => setDraft(null),
    })
  }
  /** (a point clicked with Alt: round, or a corner again) */
  const reshapeAt = (page: Page, m: Shaped, { c, i }: { c: number; i: number }) => {
    const n = m.contours[c]!.nodes[i]!
    put(page, [{ ...m, shape: 'path', contours: withKind(m.contours, c, i, kindOf(n) === 'corner' ? 'smooth' : 'corner', ratioOf(page)) }])
  }

  const label = (o: (typeof TOOLS)[number]) => t(o.value === 'shape' ? `shape_${shape}` : o.value === 'line' ? `line_${lineKind}` : o.value === 'arrow' ? `arrow_${arrowKind}` : `markup_${o.value}`)
  const iconFor = (o: (typeof TOOLS)[number]) => (o.value === 'shape' ? (iconOf[shape] ?? iconOf.rect) : o.value === 'line' ? LINES[lineKind] : o.value === 'arrow' ? ARROWS[arrowKind] : o.icon)
  const kindsOf = (which: MarkupTool): Kinds | undefined => {
    const list = <T extends string>(all: readonly T[], value: T, name: (v: T) => string, icon: (v: T) => Icon, across: number, set: (v: T) => void): Kinds => ({ label: t('kinds'), across, value, options: all.map((v) => ({ value: v, label: name(v), icon: icon(v) })), onChoose: (v) => { set(v as T); choose(which) } })
    return which === 'shape' ? list(SHAPES, shape, (v) => t(`shape_${v}`), (v) => iconOf[v], 4, setShape)
      : which === 'line' ? list(Object.keys(LINES) as (keyof typeof LINES)[], lineKind, (v) => t(`line_${v}`), (v) => LINES[v], 1, setLineKind)
      : which === 'arrow' ? list(Object.keys(ARROWS) as (keyof typeof ARROWS)[], arrowKind, (v) => t(`arrow_${v}`), (v) => ARROWS[v], 1, setArrowKind) : undefined
  }
  /** A field's name, or with a number after it if another one is called that (they'd be one field) */
  const freeName = (name: string, id: string) => {
    const names = new Set(pages.flatMap((p) => marksOn(p).flatMap((m) => (m.kind === 'field' && m.id !== id ? m.name : []))))
    let free = name
    for (let i = 2; names.has(free); i++) free = `${name} ${i}`
    return free
  }
  /** In the select tool, dragged from where there's none: those it reaches are picked (on the page it starts on; with Shift, besides those that are) */
  function bandFrom(e: PointerEvent): boolean {
    const item = (e.target as Element).closest<HTMLElement>('[data-preview]'), pageId = item?.dataset.preview
    if (!on || tool !== 'select' || writing || e.button !== 0) return false
    const before = e.shiftKey && picked?.pageId === pageId ? picked!.ids : new Set<string>()
    e.preventDefault()
    getSelection()?.empty()
    settle()
    setPath(null)
    if (!e.shiftKey) setPicked(null)
    if (!item || !pageId) return true
    const page = pageOf(pageId), forms = new Set(page ? marksOn(page).flatMap((m) => (isForm(m) ? m.id : [])) : [])
    const scroller = item.closest<HTMLElement>('[data-scroller]')!, from = { x: e.clientX, y: e.clientY, scrolled: scroller.scrollTop }
    stop.current?.()
    stop.current = press(e, {
      slack: 4, scroller,
      move: ({ x, y }) => {
        const top = from.y - (scroller.scrollTop - from.scrolled), r = { left: Math.min(from.x, x), top: Math.min(top, y), width: Math.abs(x - from.x), height: Math.abs(y - top) }, ids = new Set(before)
        setBand(r)
        for (const held of item.querySelectorAll<SVGGraphicsElement>('[data-held]')) {
          const b = held.getBoundingClientRect()
          if (b.left < r.left + r.width && b.right > r.left && b.top < r.top + r.height && b.bottom > r.top) ids.add(held.dataset.held!)
        }
        // (the form's fields only where there are no marks: they're not to be taken away along with those)
        if ([...ids].some((id) => !forms.has(id))) for (const id of forms) if (!before.has(id)) ids.delete(id)
        setPicked((now) => (now?.pageId === pageId && now.ids.size === ids.size && [...ids].every((id) => now.ids.has(id)) ? now : ids.size ? { pageId, ids } : null))
      },
      end: () => setBand(null),
    })
    return true
  }
  const lines = current === 'ink' || current === 'line' || current === 'arrow' || current === 'shape', letters = current === 'text', fills = current === 'shape' || current === 'text' || current === 'field', isField = current === 'field', one = chosen.length === 1 && chosen[0]!.kind === 'field' ? chosen[0] : null
  const live = (part: 'ink' | 'fill') => (color: string | null) => { if (picked) for (const id of picked.ids) tryColor(`[data-preview] [data-mark="${CSS.escape(id)}"] [data-${part}]`, color) }
  const joinable = chosen.length > 1 && chosen.every((m) => m.kind === 'shape' && m.contours.every((c) => c.closed))
  const field = (name: string, label: string, control: ReactNode) => (
    <motion.div key={name} variants={fade} initial="hidden" animate="shown" exit="gone" className="flex items-center gap-2"><span className="text-muted-foreground whitespace-nowrap">{label}</span>{control}</motion.div>
  )
  return {
    onSelection,
    /** gone to another tool: what's being written is kept (all else is done as it's made) */
    leave: () => {
      finish()
      endBending()
      settle()
      return false
    },
    /** how the layer on a page is worked with */
    layer: (page: Page): NonNullable<ComponentProps<typeof PageView>['markup']> => {
      const own = ownOf(page), there = [...own, ...(page.markups ?? [])], mine = draft?.pageId === page.id ? draft.markups : bending?.pageId === page.id ? [bentBy({ ...bending, points: bending.to ? [...bending.points, bending.to] : bending.points })].filter((m) => m.contours[0]!.nodes.length > 1) : [], here = writing?.pageId === page.id ? writing : null
      const changed = there.map((m) => mine.find((d) => d.id === m.id) ?? m).concat(mine.filter((d) => !there.some((m) => m.id === d.id)))
      return {
        markups: here?.markup.kind === 'text' ? changed.filter((m) => m.id !== here.markup.id) : changed, own: new Set(own),
        apart: on ? own.flatMap((m) => (m.kind === 'other' ? [] : m.annot!)) : undefined,
        events: on && tool === 'select' ? { picked: picked?.pageId === page.id ? picked.ids : new Set(), path: path && { ...path, point }, onDown: (e, m, grip) => hold(e, page, m, grip) } : undefined,
        onNote: on && tool !== 'select' ? undefined : (m, at) => { if (m.kind === 'note') write(page, m, { x: at.left, y: at.bottom + 4 }) },
        marking: on,
        writing: here?.markup.kind === 'text' && <TextWriter key={here.n} markup={here.markup} page={sizeOf(page)} onChange={(text) => setWriting({ ...here, markup: { ...(here.markup as TextBox), text } })} onDone={() => latest.current.finish()} />,
      }
    },
    /** what's drawn on, over a page */
    surface: (page: Page) => on && !isOnText(tool) && tool !== 'select' && writing?.markup.kind !== 'text' && (
      <motion.div key="surface" data-surface variants={fade} initial="hidden" animate="shown" exit="gone" onPointerDown={(e) => down(e, page)} className={tool === 'text' ? 'absolute inset-0 cursor-text touch-none' : 'absolute inset-0 cursor-crosshair touch-none'} />
    ),
    /** (dragged from where there's no mark; whether it's for this) */
    bandFrom,
    /** (with nothing under the pointer, none is picked) */
    unpick: () => {
      settle()
      setPicked(null)
      setPath(null)
    },
    /** where a signature's made */
    signing: <SignDialog open={making} onClose={() => setMaking(false)} onUse={(picture) => { setMaking(false); setStamp(picture); setPicked(null); setPath(null); setTool('picture') }} />,
    writing: createPortal(<>{band && <div data-mark-band className="border-primary/70 bg-primary/10 pointer-events-none fixed z-40 rounded-sm border" style={band} />}<AnimatePresence>{writing?.markup.kind === 'note' && <NoteWriter key={writing.n} text={writing.markup.text} color={writing.markup.color} isNew={writing.isNew} place={writing.place} onDone={(text) => latest.current.finish(text)} />}</AnimatePresence></>, document.body),
    bar: on && (
      <div
        key="markup" data-markup-bar role="group" aria-label={t('markup')}
        className="bg-card @container shrink-0 overflow-hidden border-y"
      >
        {/* (as high whichever tool it is, so the page under it stays where it is: what goes with one has a line of its own where there's less room) */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-1.5 text-xs @7xl:flex-nowrap">
          <div className="flex min-w-0 flex-1 items-center @7xl:flex-none">
            <Segmented
              label={t('markupTool')} value={tool} className="h-auto shrink flex-wrap rounded-2xl @max-2xl:[&_[role=radio]]:w-7" onChange={choose}
              options={TOOLS.map((o) => ({ value: o.value, icon: iconFor(o), label: label(o), title: `${label(o)} (${o.key})${kindsOf(o.value) ? `\n${t('kindsText', { key: o.key })}` : ''}`, kinds: kindsOf(o.value) }))}
            />
          </div>
          <div className="relative order-3 flex h-9 min-w-0 basis-full items-center gap-x-3 overflow-x-auto overflow-y-hidden px-1 [scrollbar-width:none] *:shrink-0 @7xl:order-none @7xl:flex-1 @7xl:basis-0">
          <AnimatePresence initial={false} mode="popLayout">
            {pathed ? (
              <motion.div key="points" variants={fade} initial="hidden" animate="shown" exit="gone" className="flex items-center gap-1.5">
                <Segmented
                  label={t('pointKind')} value={point ? kindOf(pathed.contours[point.c]!.nodes[point.i]!) : ('none' as NodeKind)} onChange={setKind} className={cn('transition-opacity duration-200', !point && 'pointer-events-none opacity-40')}
                  options={[{ value: 'corner', label: t('pointCorner'), icon: Waypoints }, { value: 'smooth', label: t('pointSmooth'), icon: Spline }, { value: 'free', label: t('pointFree'), icon: PenTool }]}
                />
                <Button variant="ghost" size="icon-sm" aria-label={t('pointRemove')} title={`${t('pointRemove')} (Delete)`} disabled={!point} onClick={removePoint}><Trash2 /></Button>
                <Button variant="secondary" size="sm" onClick={() => setPath(null)}>{t('pathDone')}</Button>
              </motion.div>
            ) : [
              current !== 'select' && current !== 'picture' && (
                <motion.div key="colors" variants={fade} initial="hidden" animate="shown" exit="gone" className="flex items-center gap-1.5">
                  <Colors value={style.color} preset={{ color: firstOf(current).color, label: t('colorDefault') }} onChange={(color) => restyle({ color })} onLive={live('ink')} />
                  {fills && <Colors value={style.fill} label={t('markupFill')} icon={PaintBucket} preset={{ color: null, label: t('markupNoFill') }} onChange={(fill) => restyle({ fill })} onLive={live('fill')} />}
                </motion.div>
              ),
              lines && field('width', t('markupWidth'), <Slider label={t('markupWidth')} min={current === 'shape' ? 0 : 0.5} max={12} step={0.5} value={style.width} onChange={(width) => restyle({ width }, true)} className="w-20" />),
              one && field('name', t('fieldCalled'), <FieldName key={`${one.id} ${one.name}`} label={t('fieldCalled')} value={one.name} onChange={(name) => put(pagePicked!, [{ ...one, name: freeName(name, one.id) }])} />),
              one && field('initial', t('fieldInitial'), <FieldName key={`${one.id} ${one.initial ?? ''}`} label={t('fieldInitial')} title={t('fieldInitialText')} empty value={one.initial ?? ''} onChange={(initial) => put(pagePicked!, [{ ...one, initial: initial || undefined }])} />),
              isField && field('field-size', t('markSize'), <><Slider label={t('markSize')} min={0} max={36} value={style.size} onChange={(size) => restyle({ size }, true)} className="w-20" /><Widest text={style.size ? String(style.size) : t('fieldAuto')} of={['36', t('fieldAuto')]} /></>),
              isField && field('edge', t('fieldEdge'), <Slider label={t('fieldEdge')} min={0} max={4} step={0.5} value={style.width} onChange={(width) => restyle({ width }, true)} className="w-16" />),
              one && field('lines', t('fieldLines'), <Checkbox aria-label={t('fieldLines')} checked={!!one.multiline} onCheckedChange={(on) => put(pagePicked!, [{ ...one, multiline: on === true || undefined }])} />),
              letters && field('size', t('markSize'), <Slider label={t('markSize')} min={6} max={72} value={style.size} onChange={(size) => restyle({ size }, true)} className="w-20" />),
              letters && subject?.kind === 'text' && (
                <motion.div key="fit" variants={fade} initial="hidden" animate="shown" exit="gone">
                  <Segmented
                    label={t('textFit')} value={subject.hugs ? 'text' : 'box'} onChange={(to) => refit(to === 'text')}
                    options={[{ value: 'text', label: t('fitText'), icon: MoveHorizontal }, { value: 'box', label: t('fitBox'), icon: WrapText }]}
                  />
                </motion.div>
              ),
              letters && <motion.div key="align" variants={fade} initial="hidden" animate="shown" exit="gone"><Aligns value={style.align} onChange={(align) => restyle({ align })} /></motion.div>,
              current !== 'select' && current !== 'note' && !isField && field('opacity', t('markOpacity'), <Slider label={t('markOpacity')} min={5} max={100} step={5} value={Math.round(style.opacity * 100)} onChange={(v) => restyle({ opacity: v / 100 }, true)} className="w-16" />),
              (subject?.kind === 'shape' || subject?.kind === 'text' || subject?.kind === 'picture') && field('angle', t('markAngle'), (
                <Slider
                  label={t('markAngle')} min={-180} max={180} value={subject.turned ?? 0} className="w-20"
                  onChange={(a) => {
                    if (writing && written) setWriting({ ...writing, markup: { ...written, turned: a || undefined } })
                    else if (pagePicked) bitByBit(pagePicked, chosen.flatMap((m) => (m.kind === 'shape' || m.kind === 'text' || m.kind === 'picture' ? [{ ...m, turned: a || undefined }] : [])))
                  }}
                />
              )),
              joinable && (
                <motion.div key="join" role="group" aria-label={t('join')} variants={fade} initial="hidden" animate="shown" exit="gone" className="flex">
                  {JOININGS.map(({ how, icon: JoinIcon }) => <Button key={how} variant="ghost" size="icon-sm" aria-label={t(`join_${how}`)} title={t(`join_${how}`)} onClick={() => void join(how)}><JoinIcon /></Button>)}
                </motion.div>
              ),
              chosen.length > 0 && (
                <motion.div key="picked" variants={fade} initial="hidden" animate="shown" exit="gone" className="flex">
                  {chosen.length === 1 && chosen[0]!.kind === 'shape' && <Button variant="ghost" size="icon-sm" aria-label={t('pathEdit')} title={`${t('pathEdit')} (Enter)\n${t('pathEditText')}`} onClick={() => editPath(chosen[0])}><Spline /></Button>}
                  <Button variant="ghost" size="icon-sm" aria-label={t('markupDelete')} title={`${t('markupDelete')} (Delete)`} onClick={() => remove(pagePicked!, new Set(chosen.map((m) => m.id)))}><Trash2 /></Button>
                </motion.div>
              ),
            ]}
          </AnimatePresence>
          </div>
          <Button variant="ghost" size="icon-sm" className="ml-auto" aria-label={t('markupClear')} title={t('markupClear')} onClick={() => void clear()}><Eraser /></Button>
          <Button
            size="sm"
            onClick={() => {
              finish()
              endBending()
              onEnd()
            }}
          >
            {t('cropApply')}
          </Button>
        </div>
      </div>
    ),
  }
}

/** Degrees, from -180 to 180; by steps, or held where it's straight */
const turnOf = (degrees: number, steps = false) => {
  const a = Math.round((((degrees % 360) + 540) % 360) - 180), near = Math.round(a / 90) * 90
  return (steps ? Math.round(a / 15) * 15 : Math.abs(a - near) < 3 ? near : a) || undefined
}

/** A text box made smaller or bigger: no narrower than a letter or two (its side that isn't dragged stays) */
function atLeast(box: Box, m: TextBox, w: number, h: number, [sx, sy]: readonly [number, number]): Box {
  const least = m.size * 1.5 + 6, wide = m.turn % 2 ? 0 : least / w, high = m.turn % 2 ? least / h : 0, width = Math.max(wide, box.width), height = Math.max(high, box.height)
  return { left: sx < 0 ? box.left + box.width - width : box.left, top: sy < 0 ? box.top + box.height - height : box.top, width, height }
}

/** What a field's called, or has to begin with: done when it's left, or with Enter */
function FieldName({ label, title, value, empty, onChange }: { label: string; title?: string; value: string; /** there may be none */ empty?: boolean; onChange: (value: string) => void }) {
  const [text, setText] = useState(value), left = useRef(false)
  return (
    <Input
      aria-label={label} title={title} value={text} spellCheck={false} className="h-7 w-28 text-xs" onChange={(e) => setText(e.target.value)}
      onBlur={() => { const said = text.trim(); if (!left.current && (said || empty) && said !== value) onChange(said); else setText(value); left.current = false }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return
        e.stopPropagation()
        left.current = e.key === 'Escape'
        e.currentTarget.blur()
      }}
    />
  )
}

/** Where text is in its box: a small box, with a spot at each place */
function Aligns({ value, onChange }: { value: Align; onChange: (value: Align) => void }) {
  return (
    <div role="radiogroup" aria-label={t('align')} className="bg-background grid size-8 grid-cols-3 rounded-sm border p-0.5">
      {ALIGNS.map((at) => (
        <button key={at} type="button" role="radio" aria-checked={value === at} aria-label={t(`align ${at}`)} title={t(`align ${at}`)} onClick={() => onChange(at)} className="group/spot focus-visible:ring-ring/60 grid place-items-center rounded-xs outline-none focus-visible:ring-2">
          <span className={cn('ease-out-soft rounded-full transition-all duration-200', value === at ? 'bg-primary h-1.5 w-2' : 'bg-muted-foreground/40 group-hover/spot:bg-primary/70 size-1')} />
        </button>
      ))}
    </div>
  )
}

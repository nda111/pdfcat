import type { ScrollAreaHandle } from '@corecat/ui/components/scroll-area'
import { press } from '@corecat/ui/lib/press'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type RefObject } from 'react'
import { FittedPage, scaled, type Fitted } from './PageView'
import { getSource } from './pdf/source'
import type { Page } from './documents'
import type { Counted } from './marks'

export const MINIMAP = 76
const SIDE = 8
const STEP = 100

type Item = { key: string; page?: Page; counted?: Counted; fitted?: Fitted; x: number; y: number; width: number; height: number }
type Props = { /** what's found, how far down all of it */ found: { key: string; at: number }[]; area: RefObject<ScrollAreaHandle | null>; items: Item[]; /** of what's scrolled */ width: number; height: number; viewHeight: number }

/**
 * The preview's scrollbar when there's room: the pages themselves, small, with lines where what's in sight starts and
 * ends. Text selected lights up the rows it's on. Clicked it goes there; held and dragged, it scrolls.
 */
export function Minimap({ area, found, items, width, height, viewHeight }: Props) {
  const inner = useRef<HTMLDivElement>(null)
  const marker = useRef<HTMLDivElement>(null)
  const endPress = useRef<() => void>(undefined)
  const [from, setFrom] = useState(0) // which part of it is in sight (px, every so often)
  const [rows, setRows] = useState<{ top: number; height: number }[]>([])
  const scale = (MINIMAP - 2 * SIDE) / width
  const mapHeight = height * scale

  /** How far the map itself is scrolled: longer than the panel, it goes along in proportion */
  const offset = () => {
    const { element } = area.current!
    const room = element.scrollHeight - element.clientHeight
    return room > 0 ? Math.max(0, mapHeight - viewHeight) * Math.min(1, element.scrollTop / room) : 0
  }
  const place = () => {
    if (!area.current || !inner.current) return
    const at = offset()
    inner.current.style.transform = `translateY(${-at}px)`
    marker.current!.style.transform = `translateY(${area.current.element.scrollTop * scale}px)`
    marker.current!.style.height = `${Math.min(mapHeight, viewHeight * scale)}px`
    setFrom(Math.floor(at / STEP) * STEP)
  }
  const latest = useRef(place)
  useLayoutEffect(() => {
    latest.current = place
    place()
  })
  useEffect(() => {
    const { element } = area.current!, listen = () => latest.current()
    element.addEventListener('scroll', listen, { passive: true })
    return () => {
      element.removeEventListener('scroll', listen)
      endPress.current?.()
    }
  }, [area])

  // The rows text is selected on (as far as its pages are there)
  useEffect(() => {
    let frame = 0
    const look = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const selection = getSelection(), element = area.current?.element
        if (!element || !selection || selection.isCollapsed || !element.contains(selection.anchorNode)) return setRows((now) => (now.length ? [] : now))
        const { top } = element.getBoundingClientRect()
        const merged: { top: number; height: number }[] = []
        // (of the pieces of text in it: a range's own rectangles are whole pages too)
        const range = selection.getRangeAt(0)
        const pieces = [...element.querySelectorAll('[data-text] span:not(.markedContent)')].filter((piece) => range.intersectsNode(piece))
        for (const r of pieces.map((piece) => piece.getBoundingClientRect()).filter((r) => r.width > 1).sort((a, b) => a.top - b.top)) {
          const at = r.top - top + element.scrollTop, last = merged.at(-1)
          if (last && at <= last.top + last.height + 4) last.height = Math.max(last.height, at + r.height - last.top)
          else merged.push({ top: at, height: r.height })
        }
        setRows(merged)
      })
    }
    document.addEventListener('selectionchange', look)
    return () => {
      document.removeEventListener('selectionchange', look)
      cancelAnimationFrame(frame)
    }
  }, [area])

  function down(e: PointerEvent) {
    e.preventDefault()
    e.stopPropagation()
    const { element } = area.current!, room = element.scrollHeight - element.clientHeight, box = e.currentTarget.getBoundingClientRect()
    const held = Math.min(mapHeight, viewHeight * scale), track = Math.max(1, Math.min(mapHeight, viewHeight) - held)
    const at = (e.clientY - box.top + offset()) / scale
    const inside = at >= element.scrollTop && at <= element.scrollTop + viewHeight
    // (pressed outside of what's in sight: there first)
    if (!inside) element.scrollTo({ top: at - viewHeight / 2, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
    let start = element.scrollTop
    endPress.current?.()
    endPress.current = press(e, {
      slack: 3, start: () => { start = element.scrollTop },
      move: ({ y }) => element.scrollTo({ top: start + ((y - e.clientY) * room) / track, behavior: 'instant' }),
    })
  }

  return (
    <div data-minimap aria-hidden onPointerDown={down} className="bg-muted relative h-full shrink-0 cursor-default overflow-hidden border-l select-none" style={{ width: MINIMAP }}>
      <div ref={inner} className="absolute inset-x-0 top-0" style={{ height: mapHeight }}>
        {items.map(({ key, page, counted, fitted, x, y }) => {
          const source = page && getSource(page.sourceId)
          if (!page || !fitted || !source || (y + fitted.box.height) * scale < from - STEP || y * scale > from + viewHeight + 2 * STEP) return null
          return (
            <div key={key} className="absolute" style={{ left: SIDE + x * scale, top: y * scale }}>
              <FittedPage page={page} source={source} counted={counted} fitted={scaled(fitted, scale)} className="shadow-none" />
            </div>
          )
        })}
        {rows.map((row, i) => <div key={i} data-selected-row className="bg-primary/30 animate-in fade-in absolute inset-x-0 duration-200" style={{ top: row.top * scale, height: Math.max(2, row.height * scale) }} />)}
        <AnimatePresence>{found.length > 0 && <motion.div key="found" exit={{ opacity: 0, transition: { duration: 0.28 } }}>{found.map((f) => <div key={f.key} data-found-at className="absolute inset-x-0 h-[3px] bg-[#ff9a3c]" style={{ top: f.at * scale - 1.5 }} />)}</motion.div>}</AnimatePresence>
        <div ref={marker} data-marker className="border-primary bg-primary/8 hover:bg-primary/14 absolute inset-x-0 top-0 border-y transition-colors duration-200" />
      </div>
    </div>
  )
}

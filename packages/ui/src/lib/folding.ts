import { useLayoutEffect, useRef, useState, useTransition, type RefObject } from 'react'

// Panels on their way to another width. What's beside them is laid out once, for the room there'll be, rather than anew at
// every step of the way: a page full of pages takes longer for that than a frame lasts.
const panels = new Map<HTMLElement, number>() // what each is to be wide

// Those that lay something out for the room beside panels: told as soon as one is about to go
const measurers = new Set<() => void>()
export function onFolding(measure: () => void) {
  measurers.add(measure)
  return () => void measurers.delete(measure)
}

/**
 * For a panel that folds: first everything beside it is laid out for how wide it'll be, without holding up the page, and only then
 * does it start on its way. (Done at the same time, the first frames of that would be missed.)
 */
export function useFold(panel: RefObject<HTMLElement | null>, go: (open: boolean) => void) {
  const [preparing, prepare] = useTransition()
  const [next, setNext] = useState<boolean | null>(null)
  const latest = useRef(go)
  useLayoutEffect(() => { latest.current = go })
  useLayoutEffect(() => {
    if (next === null || preparing) return
    // (in the next frame: laying out all that takes one, which isn't to count)
    const frame = requestAnimationFrame(() => {
      setNext(null)
      latest.current(next)
    })
    return () => cancelAnimationFrame(frame)
  }, [next, preparing])
  return (open: boolean, width: number) => {
    panels.set(panel.current!, width)
    setNext(open)
    prepare(() => measurers.forEach((measure) => measure()))
  }
}

/** A panel that's gliding to `width`; null: it isn't */
export function useFolding(panel: RefObject<HTMLElement | null>, width: number | null) {
  useLayoutEffect(() => {
    const element = panel.current
    if (!element || width === null) return
    panels.set(element, width)
    return () => void panels.delete(element)
  }, [panel, width])
}

/** How much more room there'll be beside the panels once they're there (less: below 0); `inside`: those in that only */
export function roomToCome(inside?: Element | null) {
  let room = 0
  for (const [element, width] of panels) if (!inside || inside.contains(element)) room += element.getBoundingClientRect().width - width
  return room
}
export const isFolding = () => panels.size > 0

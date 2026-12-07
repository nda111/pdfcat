import { useEffect, useRef, type RefObject } from 'react'

/**
 * Ctrl and the wheel (or a pinch on a trackpad, which is told the same way) over an element zoom what's in it, not the
 * browser's page. `before` is told where the pointer is, just before each change.
 */
export function useWheelZoom(element: RefObject<HTMLElement | null>, { zoom, min, max, onChange, before }: {
  zoom: number; min: number; max: number; onChange: (zoom: number) => void; before: (x: number, y: number) => void
}) {
  const exact = useRef(zoom) // (a pinch comes in steps of less than a percent)
  const latest = useRef({ zoom, min, max, onChange, before })
  useEffect(() => { latest.current = { zoom, min, max, onChange, before } })
  useEffect(() => {
    const el = element.current!
    const turn = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return
      e.preventDefault()
      const now = latest.current
      if (Math.round(exact.current) !== now.zoom) exact.current = now.zoom
      const dy = e.deltaY * (e.deltaMode === 1 ? 16 : 1)
      exact.current = Math.max(now.min, Math.min(now.max, exact.current * Math.exp(-Math.max(-60, Math.min(60, dy)) * 0.004)))
      const next = Math.round(exact.current)
      if (next === now.zoom) return
      now.before(e.clientX, e.clientY)
      now.onChange(next)
    }
    el.addEventListener('wheel', turn, { passive: false, capture: true })
    return () => el.removeEventListener('wheel', turn, { capture: true })
  }, [element])
}

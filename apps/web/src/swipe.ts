import { atEdge, still } from '@corecat/ui/lib/press'
import { useEffect, useRef, type RefObject } from 'react'

/**
 * The drawer, swept open from the left or shut to it: it goes along with the finger, and once that's lifted, opens or shuts by how fast it
 * went, or else by whether it's more than half out. (Moved by hand here, not laid out anew with each step.) Scrolling comes first: not if
 * the browser scrolls with the finger, if what it's on can scroll that way itself, if it's on what a finger draws on, or if it was held
 * a moment before it moved (then it's what's under it that's dragged). Nor from the screen's very edge, where the system's Back is swiped in;
 * and a touch the system takes over (touchcancel), or that a second finger joins, puts the drawer back as it was.
 */
export function useDrawerSwipe({ on, open, box, shade, width, onOpen, onClose }: {
  on: boolean; open: boolean; box: RefObject<HTMLElement | null>; shade: RefObject<HTMLElement | null>; width: number; onOpen: () => void; onClose: () => void
}) {
  const latest = useRef({ open, width, onOpen, onClose })
  useEffect(() => { latest.current = { open, width, onOpen, onClose } })
  useEffect(() => {
    if (!on) return
    type Gesture = { x: number; y: number; t: number; target: EventTarget | null; first?: number; owned: boolean; was: boolean; out: number; v: number; at: number; last: number }
    let g: Gesture | null = null
    // (something under it that would scroll with this finger: rightward, what's scrolled from its left)
    const scrolls = (target: EventTarget | null, way: number) => {
      for (let e = target instanceof Element ? target : null; e; e = e.parentElement) {
        if (e.scrollWidth <= e.clientWidth + 1 || !/auto|scroll/.test(getComputedStyle(e).overflowX)) continue
        if (way > 0 ? e.scrollLeft > 0 : e.scrollLeft + e.clientWidth < e.scrollWidth - 1) return true
      }
      return false
    }
    const show = (out: number, along: boolean) => {
      const w = latest.current.width, b = box.current, s = shade.current
      if (!b || !s) return
      if (!along) {
        // (as it's laid out again, from where it is: its own transition takes it the rest of the way)
        b.style.transition = s.style.transition = ''
        b.style.transform = out ? 'none' : 'translateX(-105%)'
        s.style.opacity = ''
        return
      }
      b.style.transition = s.style.transition = 'none'
      b.style.transform = `translateX(${out - w}px)`
      s.style.opacity = String(out / w)
    }
    const down = (e: TouchEvent) => {
      const { open } = latest.current
      g = null
      if (e.touches.length !== 1 || document.querySelector('[role=dialog][data-state=open], [role=menu]')) return
      // (not what a finger drags by itself: a slider, a field's text)
      if ((!open && still(e.target)) || (e.target as Element).closest?.('[data-slider], input, textarea, select')) return
      const x = e.touches[0]!.clientX, y = e.touches[0]!.clientY, now = performance.now()
      if (atEdge(x)) return
      g = { x, y, t: now, target: e.target, owned: false, was: open, out: open ? latest.current.width : 0, v: 0, at: x, last: now }
    }
    const moved = (e: TouchEvent) => {
      if (!g) return
      if (e.touches.length !== 1) return off()
      const x = e.touches[0]!.clientX, y = e.touches[0]!.clientY, dx = x - g.x, dy = Math.abs(y - g.y), w = latest.current.width
      if (!g.owned) {
        if (!e.cancelable) return void (g = null) // (the browser's scrolling)
        if (g.first === undefined && Math.max(Math.abs(dx), dy) > 8) g.first = performance.now()
        if (g.first !== undefined && g.first - g.t > 250) return void (g = null)
        if (dy > 10 && dy > Math.abs(dx)) return void (g = null) // (up or down)
        const way = g.was ? -1 : 1
        if (dx * way < 12 || Math.abs(dx) < dy * 1.5) return
        if (scrolls(g.target, way)) return void (g = null)
        g.owned = true
      }
      e.preventDefault()
      const now = performance.now(), dt = Math.max(1, now - g.last)
      g.v = 0.6 * g.v + 0.4 * ((x - g.at) / dt)
      g.at = x
      g.last = now
      g.out = Math.max(0, Math.min(w, (g.was ? w : 0) + dx))
      show(g.out, true)
    }
    /** Called off: back as it was */
    const off = () => {
      if (g?.owned) show(g.was ? latest.current.width : 0, false)
      g = null
    }
    const up = () => {
      const was = g
      g = null
      if (!was?.owned) return
      const w = latest.current.width, fresh = performance.now() - was.last < 80
      const opens = fresh && Math.abs(was.v) > 0.35 ? was.v > 0 : was.out > w / 2
      show(opens ? w : 0, false)
      if (opens !== latest.current.open) (opens ? latest.current.onOpen : latest.current.onClose)()
    }
    window.addEventListener('touchstart', down, { passive: true, capture: true })
    window.addEventListener('touchmove', moved, { passive: false, capture: true })
    window.addEventListener('touchend', up, { passive: true, capture: true })
    window.addEventListener('touchcancel', off, { passive: true, capture: true })
    return () => {
      window.removeEventListener('touchstart', down, { capture: true })
      window.removeEventListener('touchmove', moved, { capture: true })
      window.removeEventListener('touchend', up, { capture: true })
      window.removeEventListener('touchcancel', off, { capture: true })
    }
  }, [on])
}

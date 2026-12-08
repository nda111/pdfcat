// A press of the pointer that may become a drag: what dragging pages, tabs, a selection or a panel's edge have in
// common. Moved a little, it's a drag; let go before that, a click. Escape calls a drag off; held near the top or
// bottom edge of `scroller`, that scrolls.
/** `ctrl`, `shift`, `alt`: what's held with it (ctrl: or Command) */
type Point = { x: number; y: number; ctrl: boolean; shift: boolean; alt: boolean }

type Handlers = {
  scroller?: HTMLElement | null
  /** how far it moves before it's a drag (px) */
  slack?: number
  click?: () => void
  start?: () => void
  /** at every frame of the drag */
  move?: (at: Point) => void
  drop?: (at: Point) => void
  /** however the press ended, last of all; also called off from outside (the function returned) */
  end?: () => void
}

type Down = { button: number; clientX: number; clientY: number; pointerType: string }

/** Call on pointerdown. Returns what calls it off. */
export function press(down: Down, { scroller, slack = 6, click, start, move, drop, end }: Handlers): () => void {
  if (down.button !== 0) return () => {}
  const listening = new AbortController()
  const on = { signal: listening.signal }
  const at = { x: down.clientX, y: down.clientY, ctrl: false, shift: false, alt: false }
  let dragging = false
  let frame = 0

  function finish() {
    if (listening.signal.aborted) return
    listening.abort()
    cancelAnimationFrame(frame)
    end?.()
  }
  function tick() {
    if (scroller) {
      const box = scroller.getBoundingClientRect()
      const over = Math.min(0, at.y - box.top - 48) + Math.max(0, at.y - box.bottom + 48)
      if (over) scroller.scrollTop += Math.max(-20, Math.min(20, over / 3))
    }
    move?.(at)
    frame = requestAnimationFrame(tick)
  }
  const follow = (e: PointerEvent) => {
    at.x = e.clientX
    at.y = e.clientY
    at.ctrl = e.ctrlKey || e.metaKey
    at.shift = e.shiftKey
    at.alt = e.altKey
  }
  window.addEventListener('pointermove', (e) => {
    follow(e)
    // (a finger scrolls)
    if (dragging || down.pointerType === 'touch' || Math.hypot(at.x - down.clientX, at.y - down.clientY) < slack) return
    dragging = true
    start?.()
    frame = requestAnimationFrame(tick)
  }, on)
  window.addEventListener('pointerup', (e) => {
    follow(e)
    if (!dragging) click?.()
    else {
      move?.(at) // (where it was let go, though no frame came since)
      drop?.(at)
    }
    finish()
  }, on)
  window.addEventListener('pointercancel', finish, on)
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !dragging) return
    e.preventDefault()
    e.stopPropagation()
    finish()
  }, { ...on, capture: true })
  return finish
}

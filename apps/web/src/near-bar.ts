// The page view's scrollbar, by how near the pointer is to it: from a little way off the right edge it slides out bit by bit, wider and
// less see-through, and opens all the way as soon as the pointer reaches where the opened bar's left edge will be (not only at the very
// edge of the view); going back, it goes in again, as gradually. The nearer, the faster (eased), and it follows the pointer smoothly
// rather than step by step; once the pointer is over where it will be, it opens quickly. While scrolling, or held, it's all there, as
// corecat's ScrollArea has it. A mouse's or a pen's only: a finger has no "near".
import type { ScrollAreaHandle } from '@corecat/ui/components/scroll-area'

const FROM = 96 // (px from the right edge where it starts to come)
const OPEN = 6 // (px: the opened bar's width)
const AWAKE = 900 // (ms it stays after a scroll)
const ease = (t: number) => t * t * (3 - 2 * t) // (slow at both ends: it eases out of nothing and into all of it)

/** On the ScrollArea's scrollbar; what it gives back puts it back as it was */
export function nearBar(area: ScrollAreaHandle): () => void {
  const el = area.element, box = el.parentElement!, thumb = box.querySelector<HTMLElement>(':scope > [data-scroll-thumb]'), bar = thumb?.firstElementChild as HTMLElement | null
  if (!thumb || !bar) return () => {}
  let goal = 0, now = 0, frame = 0, last = 0, awake = 0
  const show = () => {
    thumb.style.opacity = String(now)
    thumb.style.pointerEvents = now > 0.6 ? 'auto' : 'none'
    bar.style.width = `${2 + (OPEN - 2) * now}px`
    bar.style.transform = `translateX(${(1 - now) * 4}px)`
  }
  const step = (t: number) => {
    const want = Math.max(goal, performance.now() < awake || thumb.dataset.held ? 1 : 0)
    // (a part of the way each frame, as much in the same time at any frame rate)
    // (quicker when opening over the bar itself, so it opens as the pointer gets there)
    now += (want - now) * (1 - Math.pow(want === 1 && want > now ? 0.6 : 0.78, Math.min(4, (t - (last || t - 16)) / 16.7)))
    if (Math.abs(want - now) < 0.004) now = want
    last = t
    show()
    frame = now !== want || performance.now() < awake || thumb.dataset.held ? requestAnimationFrame(step) : 0
    if (!frame) last = 0
  }
  const go = () => { if (!frame) frame = requestAnimationFrame(step) }
  const stop = new AbortController(), on = { signal: stop.signal, passive: true }
  thumb.style.transition = 'none'
  bar.style.transition = 'background-color .2s ease-out'
  show()
  window.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return
    const r = box.getBoundingClientRect(), inside = e.clientY >= r.top && e.clientY <= r.bottom && e.clientX >= r.left && e.clientX <= r.right + 4
    // (all there from the x of the opened bar's left edge: the thumb's right, less its padding and the opened bar's width)
    const all = r.right - (thumb.getBoundingClientRect().right - parseFloat(getComputedStyle(thumb).paddingRight) - OPEN)
    goal = inside && !thumb.hidden ? ease(Math.min(1, Math.max(0, (FROM - (r.right - e.clientX)) / (FROM - all)))) : 0
    go()
  }, on)
  document.documentElement.addEventListener('pointerleave', () => { goal = 0; go() }, on)
  el.addEventListener('scroll', () => { awake = performance.now() + AWAKE; go() }, on)
  thumb.addEventListener('pointerdown', go, on)
  return () => {
    stop.abort()
    cancelAnimationFrame(frame)
    for (const s of [thumb.style, bar.style]) for (const k of ['opacity', 'pointerEvents', 'transition', 'width', 'transform'] as const) s[k] = ''
  }
}

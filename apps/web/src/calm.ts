// Pages that only fly past needn't be drawn or read: what's asked for while something is scrolled fast waits until it slows down
const FAST = 4, AFTER = 90 // (px a ms, about four windows a second; ms)
const seen = new WeakMap<EventTarget, { top: number; time: number; fast: number }>()
let until = 0

document.addEventListener('scroll', ({ target }) => {
  if (!(target instanceof Element)) return
  const time = performance.now(), top = target.scrollTop, last = seen.get(target)
  if (last && time - last.time < 8) return
  // (one that's gone to at once isn't scrolled: only several steps after another are)
  const fast = last && time - last.time < 200 && Math.abs(top - last.top) / (time - last.time) > FAST ? last.fast + 1 : 0
  seen.set(target, { top, time, fast })
  if (fast > 1) until = time + AFTER
}, { capture: true, passive: true })

export async function calm() {
  for (let left; (left = until - performance.now()) > 0;) await new Promise((go) => setTimeout(go, left))
}

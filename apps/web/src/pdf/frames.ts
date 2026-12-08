// pdf.js draws a page a bit at each of the screen's frames, and for a window that's hidden or covered there are none: what was being
// made would stand still until it's looked at again. While something is drawn, the next bit doesn't wait for a frame that won't come.
const real = window.requestAnimationFrame.bind(window), cancel = window.cancelAnimationFrame.bind(window)
const waiting = new Map<number, () => void>()
let drawing = 0

const channel = new MessageChannel() // (timers are held back too, in a window that isn't seen; messages aren't)
channel.port1.onmessage = ({ data }: MessageEvent<number>) => waiting.get(data)?.()

window.requestAnimationFrame = (run) => {
  if (!drawing) return real(run)
  const go = (time = performance.now()) => {
    if (!waiting.delete(id)) return
    cancel(id)
    clearTimeout(timer)
    run(time)
  }
  const id = real(go), timer = setTimeout(go, 200)
  waiting.set(id, () => go())
  if (document.hidden) channel.port2.postMessage(id)
  return id
}
window.cancelAnimationFrame = (id) => {
  waiting.delete(id)
  cancel(id)
}
document.addEventListener('visibilitychange', () => { if (document.hidden) for (const id of waiting.keys()) channel.port2.postMessage(id) })

/** Goes on with something that draws, whether the window is seen or not */
export async function unseenToo<T>(work: () => Promise<T>): Promise<T> {
  drawing++
  try {
    return await work()
  } finally {
    drawing--
  }
}

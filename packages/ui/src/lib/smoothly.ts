import { flushSync } from 'react-dom'

/** Makes a change to much of the page at once, what there was fading into what there is (styled in styles.css) */
export function changeSmoothly(change: () => void) {
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return change()
  const root = document.documentElement.classList
  root.add('changes-smoothly')
  const done = () => root.remove('changes-smoothly')
  const going = document.startViewTransition(() => flushSync(change))
  going.ready.catch(() => {}) // (not shown, in a window that isn't seen: the change is made all the same)
  going.finished.then(done, done)
}

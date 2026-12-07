// The app's motion, in one place: use these rather than durations and curves of one's own.
// (Wrap an app in <MotionConfig reducedMotion="user" transition={transitions.base}>.)
import type { Transition, Variants } from 'motion/react'

/** tabcat's curve: quick off the mark, a long soft landing (--ease-out-soft in styles.css) */
export const easeOutSoft = [0.22, 1, 0.36, 1] as const

export const transitions = {
  /** hovers, presses, things going away */
  fast: { duration: 0.16, ease: 'easeOut' },
  /** things coming in */
  base: { duration: 0.32, ease: easeOutSoft },
  /** things changing places (pages, tabs) */
  move: { type: 'spring', stiffness: 520, damping: 42 },
} satisfies Record<string, Transition>

/** Comes and goes where it is (one document's pages giving way to another's) */
export const fade: Variants = {
  hidden: { opacity: 0 },
  shown: { opacity: 1, transition: transitions.base },
  gone: { opacity: 0, transition: transitions.fast },
}

/** An item of a list (a page, a tab): grows in, shrinks away */
export const pop: Variants = {
  hidden: { opacity: 0, scale: 0.9 },
  shown: { opacity: 1, scale: 1, transition: transitions.base },
  gone: { opacity: 0, scale: 0.9, transition: transitions.fast },
}

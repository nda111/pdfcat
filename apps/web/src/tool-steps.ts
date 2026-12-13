import { keyOf } from '@corecat/ui/lib/keys'
import { useEffect, useRef } from 'react'

type Step<T> = { value: T; what: string; time: number }
const SAME = 700 // (ms: the same thing changed again within that is one step: a slider dragged, a word typed)

/**
 * Undo and Redo within a tool, for what's chosen there and not done to the pages yet; gone once the tool is. `what` tells what was
 * changed, so that going on with that is the same step ('': it's one by itself).
 */
export function useToolSteps<T>(on: boolean, now: T, go: (to: T) => void) {
  const past = useRef<Step<T>[]>([]), future = useRef<Step<T>[]>([]), was = useRef(on)
  if (was.current !== on) {
    was.current = on
    past.current = []
    future.current = []
  }
  const note = (what: string) => {
    const last = past.current.at(-1), time = performance.now()
    if (what && last?.what === what && time - last.time < SAME && !future.current.length) last.time = time
    else past.current.push({ value: now, what, time })
    future.current = []
  }
  const move = (from: Step<T>[], to: Step<T>[]) => {
    const step = from.pop()
    if (!step) return false
    to.push({ value: now, what: '', time: 0 })
    go(step.value)
    return true
  }
  return { /** call right before a change */ note, undo: () => move(past.current, future.current), redo: () => move(future.current, past.current), count: () => past.current.length, ahead: () => future.current.length }
}
/** Ctrl+Z and the like, for a tool; `act` tells whether it was for that */
export function useUndoKeys(on: boolean, act: (which: 'undo' | 'redo') => boolean) {
  const latest = useRef(act)
  useEffect(() => { latest.current = act })
  useEffect(() => {
    if (!on) return
    const listen = (e: KeyboardEvent) => {
      const key = keyOf(e), which = !(e.ctrlKey || e.metaKey) || e.altKey ? null : key === 'y' || (key === 'z' && e.shiftKey) ? 'redo' : key === 'z' ? 'undo' : null
      if (!which || (e.target as Element).closest?.('[data-writer]') || !latest.current(which)) return
      e.preventDefault()
      e.stopPropagation()
    }
    window.addEventListener('keydown', listen, { capture: true })
    return () => window.removeEventListener('keydown', listen, { capture: true })
  }, [on])
}
/** What's different between two, as one word */
export const changedIn = (a: object, b: object) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => (a as Record<string, unknown>)[k] !== (b as Record<string, unknown>)[k]).join()

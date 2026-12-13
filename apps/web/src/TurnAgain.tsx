import { Button } from '@corecat/ui/components/button'
import { pop } from '@corecat/ui/motion'
import { RotateCcw, RotateCw } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Actions } from './commands'
import { t } from './i18n'

const BUTTON = 28, GAP = 2, EDGE = 4, NEAR = 72 // (px; NEAR: how far the pointer may go from it)

type Turning = { by: 90 | -90; x: number; y: number; time: number; right: () => void; left: () => void }

/**
 * Pages turned from a menu can be turned on without it: two buttons come up where the pointer is, the one for the same way
 * right under it. They go after a while, or once the pointer is somewhere else. `turns` has the menu's actions do that;
 * `buttons` is to be put in the page.
 */
export function useTurnAgain() {
  const [turning, setTurning] = useState<Turning | null>(null)
  const pointer = useRef({ x: 0, y: 0 })
  useEffect(() => {
    const note = (e: PointerEvent) => { pointer.current = { x: e.clientX, y: e.clientY } }
    for (const type of ['pointermove', 'pointerdown'] as const) window.addEventListener(type, note, { capture: true, passive: true })
    return () => { for (const type of ['pointermove', 'pointerdown'] as const) window.removeEventListener(type, note, { capture: true }) }
  }, [])
  const turns = (actions: Actions): Actions => {
    const { rotateLeft: left, rotateRight: right } = actions
    if (!left || !right) return actions
    const then = (by: 90 | -90) => () => {
      (by > 0 ? right : left)()
      setTurning({ by, ...pointer.current, time: performance.now(), right, left })
    }
    return { ...actions, rotateLeft: then(-90), rotateRight: then(90) }
  }
  const buttons = createPortal(
    <AnimatePresence>
      {turning && (
        <Buttons
          key={`${turning.x} ${turning.y}`} {...turning} onGone={() => setTurning(null)}
          onTurn={(by) => {
            turning[by > 0 ? 'right' : 'left']()
            setTurning({ ...turning, time: performance.now() })
          }}
        />
      )}
    </AnimatePresence>, document.body)
  return { turns, buttons }
}

function Buttons({ by, x, y, time, onTurn, onGone }: Turning & { onTurn: (by: 90 | -90) => void; onGone: () => void }) {
  const box = useRef<HTMLDivElement>(null), gone = useRef(onGone)
  useEffect(() => { gone.current = onGone })
  useEffect(() => {
    const timer = setTimeout(() => gone.current(), 5000) // (from the last turn)
    const listening = new AbortController(), on = { signal: listening.signal, capture: true, passive: true }
    const outside = (e: Event) => { if (!box.current?.contains(e.target as Node)) gone.current() }
    window.addEventListener('pointermove', (e) => {
      const b = box.current?.getBoundingClientRect()
      if (b && (e.clientX < b.left - NEAR || e.clientX > b.right + NEAR || e.clientY < b.top - NEAR || e.clientY > b.bottom + NEAR)) gone.current()
    }, on)
    for (const type of ['pointerdown', 'wheel', 'keydown']) window.addEventListener(type, outside, on)
    return () => {
      clearTimeout(timer)
      listening.abort()
    }
  }, [time])
  // (left of right, as they turn: the one used has its middle at the pointer)
  const width = 2 * BUTTON + GAP + 2 * EDGE, height = BUTTON + 2 * EDGE
  const left = x - EDGE - BUTTON / 2 - (by > 0 ? BUTTON + GAP : 0), top = y - height / 2
  return (
    <motion.div
      ref={box} data-turn-again variants={pop} initial="hidden" animate="shown" exit="gone"
      className="bg-popover fixed z-50 flex items-center rounded-full border shadow-lg" style={{ width, height, gap: GAP, padding: EDGE - 1, left, top }}
      onPointerDown={(e) => e.stopPropagation()} onContextMenu={(e) => e.preventDefault()}
    >
      <Button variant="ghost" className="shrink-0 rounded-full p-0!" style={{ width: BUTTON, height: BUTTON }} aria-label={t('rotateLeft')} onClick={() => onTurn(-90)}><RotateCcw /></Button>
      <Button variant="ghost" className="shrink-0 rounded-full p-0!" style={{ width: BUTTON, height: BUTTON }} aria-label={t('rotateRight')} onClick={() => onTurn(90)}><RotateCw /></Button>
    </motion.div>
  )
}

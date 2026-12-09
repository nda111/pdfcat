import { animate, AnimatePresence, motion, useMotionValue, type HTMLMotionProps, type Transition } from 'motion/react'
import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import { transitions } from '../motion'
import { useScroller } from './scroll-area'

export type Placed = { key: string; x: number; y: number; width: number; height: number }

const MARGIN = 600 // how far out of sight there still are items (px)
const STEP = 200 // (looked at again only every so far)

export type GlideListHandle = {
  /** Moves every item by this much at once, wherever it is on its way, to glide on from there: for when the list itself has moved */
  shift(by: number): void
  /** The scroller was put somewhere else just now: what's in sight there is in the page before that's seen */
  look(): void
}
type Shift = (by: number) => void

type Props<T extends Placed> = {
  ref?: Ref<GlideListHandle>
  items: T[]
  width: number | string
  height: number
  /** when this changes, items are at once where they belong, and as big, instead of gliding there */
  jump?: string
  /** how they glide this time, if what's in them changes along with that */
  glide?: Transition
  /** one to have even out of sight (the keyboard is on it) */
  always?: string | null
  /** the list's own attributes, and each item's */
  list?: React.ComponentProps<'ul'> & { [data: `data-${string}`]: string | undefined }
  item?: (item: T, index: number) => HTMLMotionProps<'li'> & { [data: `data-${string}`]: string | undefined }
  children: (item: T, index: number) => ReactNode
}

/**
 * A list in a ScrollArea whose items are put at places worked out beforehand, gliding there when those change; one that's
 * new fades in, one taken out fades away. Only those in sight, or nearly, are in the page: thousands are as quick as ten.
 */
export function GlideList<T extends Placed>({ ref, items, width, height, jump = '', glide, always, list, item, children }: Props<T>) {
  const box = useRef<HTMLUListElement>(null)
  const scroller = useScroller()
  const [range, setRange] = useState({ from: -MARGIN, to: 1600 })
  const before = useRef<{ keys: Set<string>; jump: string } | null>(null)
  const shifts = useRef(new Set<Shift>())
  const keys = new Set(items.map((i) => i.key))

  const look = () => {
    if (!scroller.current || !box.current) return
    const view = scroller.current.getBoundingClientRect(), { top } = box.current.getBoundingClientRect()
    const from = Math.floor((view.top - top - MARGIN) / STEP) * STEP, to = Math.ceil((view.bottom - top + MARGIN) / STEP) * STEP
    setRange((now) => (now.from === from && now.to === to ? now : { from, to }))
  }
  useImperativeHandle(ref, () => ({ shift: (by) => shifts.current.forEach((shift) => shift(by)), look }), [])
  useLayoutEffect(() => {
    before.current = { keys, jump }
    look()
  })
  useEffect(() => {
    const el = scroller.current!
    const resized = new ResizeObserver(look)
    resized.observe(el)
    el.addEventListener('scroll', look, { passive: true })
    return () => {
      resized.disconnect()
      el.removeEventListener('scroll', look)
    }
  }, [])

  const known = before.current
  return (
    <ul
      ref={box} {...list}
      // (clipped, or one on its way from further down would make the list longer for a moment, and the scrollbar shorter)
      style={{ position: 'relative', width, height, overflow: 'clip', ...list?.style }}
    >
      <AnimatePresence initial={false} custom={keys}>
        {items.map((it, i) => {
          if (it.key !== always && (it.y + it.height < range.from || it.y > range.to)) return null
          return (
            <Item key={it.key} placed={it} fresh={!!known && !known.keys.has(it.key)} atOnce={!!known && known.jump !== jump} glide={glide} shifts={shifts.current} {...item?.(it, i)}>
              {children(it, i)}
            </Item>
          )
        })}
      </AnimatePresence>
    </ul>
  )
}

type ItemProps = HTMLMotionProps<'li'> & { placed: Placed; fresh: boolean; atOnce: boolean; glide?: Transition; shifts: Set<Shift> }

function Item({ placed: { key, x, y, width, height }, fresh, atOnce, glide = transitions.move, shifts, style, children, ...rest }: ItemProps) {
  const values = { x: useMotionValue(x), y: useMotionValue(y), width: useMotionValue(width), height: useMotionValue(height) }
  const target = useRef({ x, y, width, height })
  const latest = useRef(values)

  // To where it belongs, from wherever it is: on from there when that changes on the way
  const how = useRef(glide)
  const go = (instantly: boolean) => {
    for (const name of ['x', 'y', 'width', 'height'] as const) {
      const value = latest.current[name], to = target.current[name]
      value.stop()
      if (value.get() === to) continue
      if (instantly || matchMedia('(prefers-reduced-motion: reduce)').matches) value.set(to)
      else animate(value, to, how.current as typeof transitions.move)
    }
  }
  useLayoutEffect(() => {
    target.current = { x, y, width, height }
    how.current = glide
    go(atOnce)
  }, [x, y, width, height])
  useLayoutEffect(() => {
    const shift: Shift = (by) => {
      const { y: value } = latest.current
      value.stop()
      value.set(value.get() + by)
      go(false)
    }
    shifts.add(shift)
    return () => void shifts.delete(shift)
  }, [shifts])

  return (
    <motion.li
      initial={fresh ? { opacity: 0, scale: 0.92 } : { opacity: 1, scale: 1 }} animate={{ opacity: 1, scale: 1 }} transition={transitions.base}
      // (told which are still in the list: one of those has only been scrolled out of sight, and goes at once)
      variants={{ gone: (keys: Set<string>) => ({ opacity: 0, scale: 0.92, transition: keys.has(key) ? { duration: 0 } : transitions.fast }) }}
      exit="gone" {...rest} style={{ position: 'absolute', top: 0, left: 0, ...style, ...values }}
    >
      {children}
    </motion.li>
  )
}

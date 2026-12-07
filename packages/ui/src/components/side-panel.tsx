import { cn } from 'cn'
import { PanelLeft, PanelRight } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { isFolding, useFolding } from '../lib/folding'
import { press } from '../lib/press'
import { transitions } from '../motion'
import { Button } from './button'

const RAIL = 44

type Props = {
  /** what its width and whether it's open are kept under, in this browser */
  id: string
  side: 'left' | 'right'
  /** what it is */
  title: string
  /** what its head says, if more than that */
  heading?: string
  /** that, as it's shown there */
  head?: ReactNode
  /** (`initial` may change with the room there is: the panel follows it until it's resized by hand) */
  width: { initial: number; min: number; max: number }
  /** whether it's open until folded or unfolded by hand */
  initiallyOpen?: boolean
  /** (without words for folding, it doesn't fold) */
  text: { collapse?: string; expand?: string; resize: string }
  /** at the end of its head */
  actions?: (width: number) => ReactNode
  /** opens it when this changes (to something) */
  openFor?: unknown
  className?: string
  /** given the width there is */
  children: (width: number) => ReactNode
}

/** A panel beside the main part: folded to a rail by its button, its inner edge dragged to resize it (double click: as it was) */
export function SidePanel({ id, side, title, heading = title, head = heading, width: { initial, min, max }, initiallyOpen = true, text, actions, openFor, className, children }: Props) {
  const key = `pdfcat:side:${id}`
  const clamp = (w: number) => Math.round(Math.max(min, Math.min(max, w)))
  // (only what was set by hand: null is as it is by itself)
  const [chosen, set] = useState<{ width: number | null; open: boolean | null }>(() => {
    try {
      const kept = JSON.parse(localStorage.getItem(key) ?? '{}')
      return { width: Number(kept.width) || null, open: typeof kept.open === 'boolean' ? kept.open : null }
    } catch {
      return { width: null, open: null }
    }
  })
  const width = clamp(chosen.width ?? initial), open = !text.collapse || (chosen.open ?? initiallyOpen)
  const [resizing, setResizing] = useState(false)
  const [moving, setMoving] = useState(false) // folding, unfolding or going back: it glides; else it's at once as wide as it's to be
  const [held, setHeld] = useState<number | null>(null) // as wide as it was, until the one it goes along with starts (see useFold)
  const last = useRef({ open, width })
  if (last.current.open !== open || last.current.width !== width) {
    // (another panel folding gives it more room or less: along with that)
    const along = last.current.open === open && open && isFolding(), glides = last.current.open !== open || along
    if (along && !moving) setHeld(last.current.width)
    last.current = { open, width }
    if (glides && !moving) setMoving(true)
  }
  useLayoutEffect(() => {
    if (held === null) return
    const frame = requestAnimationFrame(() => setHeld(null))
    return () => cancelAnimationFrame(frame)
  }, [held])
  const panel = useRef<HTMLElement>(null)
  useFolding(panel, moving && !resizing ? (open ? width : RAIL) : null)
  const stop = useRef<() => void>(undefined)
  useEffect(() => () => stop.current?.(), [])
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(chosen))
    } catch { /* not allowed: it isn't kept */ }
  }, [key, chosen])

  useEffect(() => { if (openFor) set((now) => ({ ...now, open: true })) }, [openFor])

  const resize = (to: number) => set((now) => (now.width === clamp(to) ? now : { ...now, width: clamp(to) }))
  const outward = side === 'right' ? -1 : 1
  const Icon = side === 'right' ? PanelRight : PanelLeft

  return (
    <motion.aside
      ref={panel} aria-label={title} initial={false} animate={{ width: held ?? (open ? width : RAIL) }} transition={moving && !resizing ? transitions.base : { duration: 0 }}
      onAnimationComplete={() => { if (held === null) setMoving(false) }}
      className={cn('relative flex shrink-0 flex-col', side === 'right' ? 'border-l' : 'border-r', className)}
    >
      <div className={cn('flex h-11 shrink-0 items-center gap-2 overflow-hidden px-1.5', side === 'left' && 'flex-row-reverse', open && actions && 'pr-4')}>
        {text.collapse && (
          <Button
            variant="ghost" size="icon-sm" className="text-muted-foreground" aria-expanded={open}
            aria-label={`${title}: ${open ? text.collapse : text.expand}`} title={open ? text.collapse : text.expand}
            onClick={() => set({ ...chosen, open: !open })}
          >
            <Icon />
          </Button>
        )}
        {open && <h2 title={heading} className="text-muted-foreground flex-1 truncate px-1.5 text-xs font-medium">{head}</h2>}
        {open && actions?.(width - 1)}
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="content" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: transitions.fast }}
            className="min-h-0 flex-1 overflow-hidden"
          >
            {/* (at its full width while the panel folds, rather than squeezed) */}
            <div className="flex h-full flex-col" style={{ width: width - 1 }}>{children(width - 1)}</div>
          </motion.div>
        )}
      </AnimatePresence>
      {open && (
        <div
          role="separator" aria-orientation="vertical" aria-label={`${title}: ${text.resize}`} title={text.resize} tabIndex={0}
          aria-valuenow={width} aria-valuemin={min} aria-valuemax={max}
          className={cn(
            'hover:bg-primary/40 focus-visible:bg-primary/60 absolute inset-y-0 z-20 w-1.5 cursor-col-resize touch-none transition-colors duration-200 outline-none',
            side === 'right' ? '-left-[3px]' : '-right-[3px]', resizing && 'bg-primary/60',
          )}
          onDoubleClick={() => {
            setMoving(true)
            set({ ...chosen, width: null })
          }}
          onKeyDown={(e) => {
            const way = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
            if (!way) return
            e.preventDefault()
            resize(width + way * outward * 20)
          }}
          onPointerDown={(e) => {
            e.preventDefault()
            const from = e.clientX
            stop.current = press(e, {
              slack: 1,
              start: () => setResizing(true),
              move: ({ x }) => resize(width + (x - from) * outward),
              end: () => setResizing(false),
            })
          }}
        />
      )}
    </motion.aside>
  )
}

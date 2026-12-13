import { ActionMenu, type MenuItem } from '@corecat/ui/components/action-menu'
import { press } from '@corecat/ui/lib/press'
import { transitions } from '@corecat/ui/motion'
import { cn } from 'cn'
import { FileText, X } from 'lucide-react'
import { flushSync } from 'react-dom'
import { animate, AnimatePresence, motion } from 'motion/react'
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react'
import { isDirty, type OpenDocument } from './documents'
import { t } from './i18n'
import { OpenMore, type More } from './ReadingBars'

type Props = {
  docs: OpenDocument[]; active: string; onShow: (id: string) => void; onClose: (docs: OpenDocument[]) => void; more: More
  /** several, to be closed together; the one that's read isn't among them by itself */
  picked: ReadonlySet<string>; onPick: (ids: ReadonlySet<string>) => void
  /** they've changed places */
  onOrder: (ids: string[]) => void
  /** what a right click on one offers */
  menuFor: (doc: OpenDocument) => MenuItem[][]
}

const WIDEST = 200, NARROWEST = 96, GAP = 2, OPENS = 36 // (px: a tab with what's between it and the next, and the button after them)
/** Those on their way: in which order they are now, and where the first of them is */
type Drag = { id: string; block: string[]; order: string[]; left: number }

/** Over the viewer, once it has several files: one of them is read */
export function ViewerTabs({ docs, active, onShow, onClose, more, picked, onPick, onOrder, menuFor }: Props) {
  const list = useRef<HTMLDivElement>(null), row = useRef<HTMLDivElement>(null), from = useRef(active), [room, setRoom] = useState(0), [drag, setDrag] = useState<Drag | null>(null), dragged = useRef<() => void>(undefined)
  const ids = docs.map((d) => d.id), order = drag?.order ?? ids
  // All as wide as each other: less, the more there are, as far as their names can still be told; then they're scrolled
  const wide = room ? Math.max(NARROWEST, Math.min(WIDEST, Math.floor(room / docs.length))) : WIDEST
  useLayoutEffect(() => {
    const look = () => { const style = getComputedStyle(row.current!); setRoom(row.current!.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - OPENS) }, resized = new ResizeObserver(look)
    look()
    resized.observe(row.current!)
    return () => resized.disconnect()
  }, [])
  useEffect(() => () => dragged.current?.(), [])
  useEffect(() => {
    from.current = active
    const el = list.current!, left = ids.indexOf(active) * wide, to = Math.min(left, Math.max(el.scrollLeft, left + wide - el.clientWidth))
    if (!drag && to !== el.scrollLeft) el.scrollTo({ left: to, behavior: 'smooth' })
  }, [active, docs.length])
  // The wheel goes along them: there's nothing further down
  useEffect(() => {
    const row = list.current!
    let to = 0, going: ReturnType<typeof animate> | undefined
    const wheel = (e: WheelEvent) => {
      const by = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * (e.deltaMode === 1 ? 32 : 1), most = row.scrollWidth - row.clientWidth
      if (e.ctrlKey || most <= 0 || !by) return
      e.preventDefault()
      const moving = going?.state === 'running'
      to = Math.max(0, Math.min(most, (moving ? to : row.scrollLeft) + by))
      going?.stop()
      // (a wheel goes by steps, which are slid; a touchpad gives the sliding itself)
      if (Math.abs(by) < 40 || matchMedia('(prefers-reduced-motion: reduce)').matches) row.scrollLeft = to
      else going = animate(row.scrollLeft, to, { duration: 0.22, ease: 'easeOut', onUpdate: (x) => { row.scrollLeft = x } })
    }
    row.addEventListener('wheel', wheel, { passive: false })
    return () => { row.removeEventListener('wheel', wheel); going?.stop() }
  }, [])
  // Pressed anywhere else, they're not picked any more (a menu is about them)
  const some = picked.size > 0
  useEffect(() => {
    if (!some) return
    const away = (e: globalThis.PointerEvent) => { if (!(e.target as Element).closest?.('[data-viewer-tab], [role=menu]')) onPick(new Set()) }
    window.addEventListener('pointerdown', away, true)
    return () => window.removeEventListener('pointerdown', away, true)
  }, [some])
  // With Shift all from the last one to this, with Ctrl this one too
  const click = (e: MouseEvent, id: string) => {
    if (e.shiftKey) {
      const [a, b] = [ids.indexOf(from.current), ids.indexOf(id)], first = a < 0 ? b : a
      return onPick(new Set(ids.slice(Math.min(first, b), Math.max(first, b) + 1)))
    }
    if (e.ctrlKey || e.metaKey) {
      const next = new Set(picked.size ? picked : [active])
      if (!next.delete(id)) next.add(id)
      from.current = id
      return onPick(next)
    }
    if (!e.detail || (e.nativeEvent as globalThis.PointerEvent).pointerType === 'touch') show(id) // (by the keyboard, or a finger, which may have scrolled; the mouse has shown it already)
    from.current = id
    onPick(new Set())
  }
  // It looks chosen at once; its pages, which take a moment, come right after that's been seen
  const [next, setNext] = useState<string | null>(null), on = next && ids.includes(next) ? next : active
  useEffect(() => setNext(null), [active])
  const show = (id: string) => {
    if (id === active) return
    flushSync(() => setNext(id))
    requestAnimationFrame(() => setTimeout(() => latest.current(id)))
  }
  const latest = useRef(onShow)
  useEffect(() => { latest.current = onShow })
  // Shown as soon as it's pressed; dragged on, it goes along, and with it the others picked, if it's one of them
  const hold = (e: PointerEvent, id: string) => {
    if (e.button !== 0 || e.pointerType === 'touch' || e.shiftKey || e.ctrlKey || e.metaKey) return
    const el = list.current!, block = picked.has(id) ? ids.filter((i) => picked.has(i)) : [id], others = ids.filter((i) => !block.includes(i)), k = block.indexOf(id)
    const within = e.clientX - el.getBoundingClientRect().left + el.scrollLeft - ids.indexOf(id) * wide
    let now = ids
    show(id)
    dragged.current?.()
    dragged.current = press(e, {
      move: ({ x }) => {
        const box = el.getBoundingClientRect(), over = Math.min(0, x - box.left - 32) + Math.max(0, x - box.right + 32)
        if (over) el.scrollLeft += Math.max(-14, Math.min(14, over / 3))
        const left = Math.max(0, Math.min(others.length * wide, x - box.left + el.scrollLeft - within - k * wide))
        now = others.toSpliced(Math.round(left / wide), 0, ...block)
        setDrag({ id, block, order: now, left })
      },
      drop: () => { if (now.some((i, n) => i !== ids[n])) onOrder(now) },
      end: () => {
        setDrag(null)
        // (the click this ends with isn't one)
        const stop = (c: Event) => { c.stopPropagation(); c.preventDefault() }
        if (now !== ids) { el.addEventListener('click', stop, { capture: true, once: true }); setTimeout(() => el.removeEventListener('click', stop, true)) }
      },
    })
  }
  return (
    <motion.div data-viewer-tabs data-head initial={{ height: 0 }} animate={{ height: 40 }} exit={{ height: 0 }} transition={transitions.base} className="bg-muted shrink-0 overflow-hidden border-b">
      <div ref={row} className="flex h-10 items-end gap-1 px-2 pt-1">
        <div ref={list} role="tablist" aria-label={t('viewerTabs')} aria-multiselectable className="min-w-0 overflow-x-auto overflow-y-hidden [scrollbar-width:none]">
          <motion.div initial={false} animate={{ width: docs.length * wide }} transition={transitions.base} className="relative h-9 overflow-hidden">
            <AnimatePresence initial={false}>
              {docs.map((d, i) => {
                const k = drag ? drag.block.indexOf(d.id) : -1, x = k < 0 ? order.indexOf(d.id) * wide : drag!.left + k * wide
                return (
                  <motion.div
                    key={d.id} data-viewer-tab={d.name} data-dragged={k >= 0 || undefined} initial={{ opacity: 0, width: 0, x }} animate={{ opacity: 1, width: wide, x }} exit={{ opacity: 0, width: 0 }}
                    transition={{ ...transitions.base, x: drag?.id === d.id ? { duration: 0 } : drag ? transitions.move : transitions.base }} style={{ zIndex: drag?.id === d.id ? 2 : k >= 0 ? 1 : 0 }} className="absolute inset-y-0 left-0 overflow-hidden"
                  >
                    <ActionMenu groups={menuFor(d)}>
                      <div
                        data-picked={picked.has(d.id) || undefined} style={{ marginRight: GAP }}
                        className={cn('group/tab relative flex h-9 items-center overflow-hidden rounded-t-lg border border-b-0', d.id === on ? 'bg-card border-border' : 'bg-muted hover:bg-accent border-transparent', picked.has(d.id) && 'bg-selected hover:bg-selected border-primary/35')}
                        // (with the middle button, as the browser's are)
                        onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); onClose([d]) } }}
                      >
                        <button
                          type="button" role="tab" aria-selected={d.id === active} tabIndex={d.id === active ? 0 : -1} title={d.name} onPointerDown={(e) => hold(e, d.id)} onClick={(e) => click(e, d.id)}
                          onKeyDown={(e) => {
                            const way = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
                            if (e.altKey && way) {
                              e.preventDefault()
                              e.stopPropagation()
                              if (docs[i + way]) onOrder(ids.toSpliced(i, 1).toSpliced(i + way, 0, d.id))
                              return
                            }
                            const to = docs[i + (way ?? NaN)]
                            if (e.key === 'Delete') { e.preventDefault(); e.stopPropagation(); onClose(picked.has(d.id) ? docs.filter((o) => picked.has(o.id)) : [d]) }
                            if (e.key === 'Escape' && picked.size) { e.preventDefault(); e.stopPropagation(); onPick(new Set()) }
                            if (!to) return
                            e.preventDefault()
                            e.stopPropagation()
                            onPick(new Set())
                            onShow(to.id)
                            list.current?.querySelectorAll<HTMLElement>('[role=tab]')[docs.indexOf(to)]?.focus()
                          }}
                          className="focus-visible:ring-ring/60 flex h-full min-w-0 flex-1 items-center gap-2 rounded-t-lg pl-3 text-left text-sm outline-none select-none focus-visible:ring-2 focus-visible:ring-inset"
                        >
                          <FileText className={cn('size-3.5 shrink-0', d.id === on ? 'text-primary' : 'text-muted-foreground')} />
                          {/* (one too long for it fades away at its end) */}
                          <span className={cn('min-w-0 flex-1 overflow-hidden mask-r-from-[calc(100%-28px)] whitespace-nowrap', d.id === on ? 'font-medium' : 'text-muted-foreground')}>{d.name}</span>
                          {isDirty(d) && <span role="img" aria-label={t('unsaved')} title={t('unsaved')} className="bg-primary size-1.5 shrink-0 rounded-full" />}
                        </button>
                        <button type="button" data-closes aria-label={t('viewerTabClose', { name: d.name })} title={`${t('closeIt')} (Alt+W)`} onClick={() => onClose([d])} className={cn('text-muted-foreground hover:bg-foreground/10 hover:text-foreground focus-visible:ring-ring/60 mx-1 grid size-5 shrink-0 place-items-center rounded-sm transition-opacity duration-150 outline-none focus-visible:opacity-100 focus-visible:ring-2', d.id !== active && 'opacity-0 group-hover/tab:opacity-100')}><X className="size-3.5" /></button>
                      </div>
                    </ActionMenu>
                  </motion.div>
                )
              })}
            </AnimatePresence>
          </motion.div>
        </div>
        <OpenMore more={more} size="icon-sm" className="mb-0.5 shrink-0" />
      </div>
    </motion.div>
  )
}

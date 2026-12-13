import type { ScrollAreaHandle } from '@corecat/ui/components/scroll-area'
import { transitions } from '@corecat/ui/motion'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState, type RefObject } from 'react'
import type { OpenDocument } from './documents'
import { t } from './i18n'
import { numbersOf } from './marks'
import { fit, FittedPage } from './PageView'
import { getSource } from './pdf/source'

const MARGIN = 12, PADDING = 8, HINT = 24

type Props = { docs: OpenDocument[]; area: RefObject<ScrollAreaHandle | null>; thumbSize: number }

/**
 * The page under the pointer, bigger, beside it. There's one panel: it fades in and out, and gone to another page before
 * it's out, it slides over there, the one page fading into the other. (The pointer goes through it, fading or not.)
 */
export function HoverPreview({ docs, area, thumbSize }: Props) {
  const [over, setOver] = useState<{ pageId: string; cell: DOMRect } | null>(null)

  useEffect(() => {
    const element = area.current!.element
    const listening = new AbortController()
    const on = { signal: listening.signal, passive: true }
    let current: string | undefined
    const hide = () => setOver(null)
    element.addEventListener('pointerover', (e) => {
      if (e.pointerType === 'touch') return
      const item = (e.target as Element).closest<HTMLElement>('[data-page]')
      const pageId = item?.dataset.page
      if (pageId === current) return
      current = pageId
      setOver(item && pageId && !e.buttons ? { pageId, cell: item.getBoundingClientRect() } : null)
    }, on)
    element.addEventListener('pointerleave', () => {
      current = undefined
      hide()
    }, on)
    element.addEventListener('scroll', hide, on)
    window.addEventListener('pointerdown', hide, { ...on, capture: true })
    window.addEventListener('keydown', (e) => { if (e.key !== 'Control' && e.key !== 'Meta') hide() }, { ...on, capture: true })
    return () => listening.abort()
  }, [area])

  return <AnimatePresence>{over && panel(over, docs, thumbSize)}</AnimatePresence>
}

function panel({ pageId, cell }: { pageId: string; cell: DOMRect }, docs: OpenDocument[], thumbSize: number) {
  const page = docs.flatMap((d) => d.pages).find((p) => p.id === pageId)
  const source = page && getSource(page.sourceId)
  if (!page || !source) return null
  const right = innerWidth - cell.right - 2 * MARGIN, left = cell.left - 2 * MARGIN
  const fitted = fit(page, source, Math.min(400, Math.max(left, right)) - 2 * PADDING, Math.min(560, innerHeight - 2 * MARGIN) - 2 * PADDING - HINT)
  const { box } = fitted
  if (Math.max(box.width, box.height) <= (thumbSize - 24) * 1.2) return null // (the page is about as big already)
  const width = Math.max(box.width, 250) + 2 * PADDING, height = box.height + 2 * PADDING + HINT
  const x = right >= width || right >= left ? cell.right + MARGIN : cell.left - MARGIN - width
  const y = Math.max(MARGIN, Math.min(innerHeight - MARGIN - height, cell.top + cell.height / 2 - height / 2))
  const place = { x, y, width, height }
  return (
    <motion.div
      key="panel" role="tooltip" data-hover-preview
      initial={{ opacity: 0, ...place }} animate={{ opacity: 1, ...place }} exit={{ opacity: 0, transition: { duration: 0.22, ease: 'easeOut' } }}
      transition={{ default: transitions.move, opacity: transitions.fast }}
      className="bg-popover pointer-events-none fixed top-0 left-0 z-40 overflow-hidden rounded-lg border shadow-xl"
    >
      <AnimatePresence initial={false}>
        <motion.div
          key={page.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={transitions.fast}
          className="absolute inset-x-0 grid place-items-center" style={{ top: PADDING, bottom: HINT + PADDING }}
        >
          <FittedPage page={page} source={source} fitted={fitted} counted={numbersOf(docs.find((d) => d.pages.includes(page))!.pages).get(page.id)} />
        </motion.div>
      </AnimatePresence>
      <p className="text-muted-foreground absolute inset-x-0 bottom-1.5 truncate px-2 text-center text-[11px]">{t('ctrlClick')}</p>
    </motion.div>
  )
}

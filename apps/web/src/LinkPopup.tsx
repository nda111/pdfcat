import { Button } from '@pdfcat/ui/components/button'
import { fade, pop } from '@pdfcat/ui/motion'
import { ExternalLink, ListTree, Search } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef } from 'react'
import { t } from './i18n'
import { PageCanvas } from './PageView'
import type { Place } from './pdf/place'
import { parseReference } from './pdf/references'
import type { Source } from './pdf/source'

/** What a link in the text leads to: an entry of the list of references as it's written there, or a place (a figure, a formula) */
export type Target = { at: DOMRect; /** the page view's pages: it stays within them */ within: DOMRect; go: () => void } & ({ text: string } | { source: Source; place: Place })

const GAP = 8, EDGE = 12, PAD = 8
const REAL = 96 / 72 // (px for a point: as big as on paper)

/**
 * What a link leads to, by that link: while the pointer is on it. An entry stays once it's clicked (`open`), with what can be done with it; to a place, it's gone. It's
 * looked up elsewhere only when asked to: nothing of the document is sent anywhere to show this.
 */
export function LinkPopup({ target, open, onClose }: { target: Target | null; open: boolean; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  useEffect(() => { close.current = onClose })
  useEffect(() => {
    if (!target) return
    const listening = new AbortController(), on = { signal: listening.signal, capture: true }
    const outside = (e: Event) => { if (!open ? e.type === 'wheel' : !box.current?.contains(e.target as Node)) close.current() }
    for (const type of ['pointerdown', 'wheel']) window.addEventListener(type, outside, { ...on, passive: true })
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      close.current()
    }, on)
    return () => listening.abort()
  }, [target, open])

  /** By the link, where there's room for something as big */
  const placed = (width: number, height: number) => {
    const { at } = target!, below = at.bottom + height + GAP + EDGE < innerHeight || at.top < innerHeight - at.bottom
    return {
      width, left: Math.max(EDGE, Math.min(innerWidth - width - EDGE, at.left + at.width / 2 - width / 2)),
      ...(below ? { top: Math.min(at.bottom + GAP, innerHeight - height - EDGE) } : { bottom: Math.min(innerHeight - at.top + GAP, innerHeight - height - EDGE) }),
    }
  }
  return (
    <AnimatePresence>
      {target && ('text' in target ? (open ? reference(target) : (
        <motion.div
          key={`peek ${target.text}`} role="tooltip" data-peek variants={fade} initial="hidden" animate="shown" exit="gone" style={placed(Math.min(340, innerWidth - 2 * EDGE), 90)}
          className="bg-popover pointer-events-none fixed z-40 rounded-[7px] border px-2.5 py-2 text-xs leading-relaxed break-words shadow-[0_4px_14px_rgb(0_0_0/.14)]"
        >
          {bare(target.text)}
        </motion.div>
      )) : place(target))}
    </AnimatePresence>
  )

  /** As big as on paper; smaller only if the page view isn't that big */
  function place({ source, place: { index, left, top, width, height }, at, within }: Extract<Target, { place: Place }>) {
    const page = source.sizes[index]!, w = width * page.width, h = height * page.height, frame = 2 * PAD + 2
    const scale = Math.min(REAL, (within.width - 2 * GAP - frame) / w, (within.height - 2 * GAP - frame) / h)
    const view = { width: w * scale, height: h * scale }, box = { width: view.width + frame, height: view.height + frame }
    const clamp = (n: number, from: number, to: number) => Math.max(from, Math.min(to, n))
    // (below the link or above it; where neither has the room, on the side that has more, over the link if need be)
    const below = at.bottom + GAP + box.height <= within.bottom - GAP || within.bottom - at.bottom > at.top - within.top && at.top - GAP - box.height < within.top + GAP
    return (
      <motion.div
        key={`place ${index} ${left} ${top}`} role="tooltip" aria-label={t('linkTarget')} data-peek variants={pop} initial="hidden" animate="shown" exit="gone"
        className="bg-popover pointer-events-none fixed z-40 overflow-hidden rounded-lg border shadow-lg"
        style={{
          ...box, padding: PAD, left: clamp(at.left + at.width / 2 - box.width / 2, within.left + GAP, within.right - GAP - box.width),
          top: clamp(below ? at.bottom + GAP : at.top - GAP - box.height, within.top + GAP, within.bottom - GAP - box.height),
        }}
      >
        {/* (on paper, in a dark window too) */}
        <div className="relative overflow-hidden rounded-sm bg-white" style={view}>
          <div className="absolute" style={{ width: page.width * scale, height: page.height * scale, left: -left * page.width * scale, top: -top * page.height * scale }}>
            <PageCanvas source={source} index={index} width={page.width * scale} reading />
          </div>
        </div>
      </motion.div>
    )
  }

  function reference({ text, go }: Extract<Target, { text: string }>) {
    const doi = /\b10\.\d{4,9}\/[^\s"<>]+[^\s"<>.,;)]/.exec(text)?.[0], cited = parseReference(text)
    const plain = bare(text).replace(/https?:\S+|\bdoi:?\s*\S+/gi, '').trim().slice(0, 240)
    const sought = cited ? `"${cited.title}" ${cited.authors.replace(/ et al\.$/, '')}` : plain
    const visit = (url: string) => {
      onClose()
      window.open(url, '_blank', 'noopener,noreferrer')
    }
    return (
      <motion.div
        key={text} ref={box} role="dialog" aria-label={t('reference')} data-reference variants={pop} initial="hidden" animate="shown" exit="gone"
        className="bg-popover fixed z-40 flex flex-col gap-3 rounded-lg border p-4 shadow-xl" style={placed(Math.min(400, innerWidth - 2 * EDGE), 230)}
      >
        {cited ? (
          <div className="flex flex-col gap-1 select-text">
            <p className="leading-snug font-semibold text-balance break-words">{cited.title}</p>
            <p className="text-primary text-xs font-medium">{[cited.authors, [cited.venue, cited.year].filter(Boolean).join(' ')].filter(Boolean).join(' · ')}</p>
            <p className="text-muted-foreground mt-1 max-h-24 overflow-y-auto text-xs leading-relaxed break-words">{text}</p>
          </div>
        ) : <p className="max-h-40 overflow-y-auto text-sm leading-relaxed break-words select-text">{text}</p>}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => visit(`https://scholar.google.com/scholar?q=${encodeURIComponent(sought)}`)}><Search /> {t('scholar')}</Button>
          {doi && <Button size="sm" variant="outline" onClick={() => visit(`https://doi.org/${doi}`)}><ExternalLink /> DOI</Button>}
          <Button size="sm" variant="ghost" onClick={() => { onClose(); go() }}><ListTree /> {t('toList')}</Button>
        </div>
      </motion.div>
    )
  }
}

/** Without its label in the list */
const bare = (text: string) => text.replace(/^\s*(\[[^\]]*\]|\(?\d{1,3}[.)])\s*/, '').trim()

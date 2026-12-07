import { Button } from '@pdfcat/ui/components/button'
import { pop } from '@pdfcat/ui/motion'
import { ExternalLink, ListTree, Search } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef } from 'react'
import { t } from './i18n'
import { parseReference } from './pdf/references'

/** What a citation in the text refers to, as written in the document's own list */
export type Reference = { text: string; at: DOMRect; go: () => void }

/**
 * A reference, by the citation that was clicked. It's looked up elsewhere only when asked to: nothing of the document is
 * sent anywhere to show this.
 */
export function ReferencePopup({ reference, onClose }: { reference: Reference | null; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  useEffect(() => { close.current = onClose })
  useEffect(() => {
    if (!reference) return
    const listening = new AbortController(), on = { signal: listening.signal, capture: true }
    const outside = (e: Event) => { if (!box.current?.contains(e.target as Node)) close.current() }
    for (const type of ['pointerdown', 'wheel']) window.addEventListener(type, outside, { ...on, passive: true })
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      close.current()
    }, on)
    return () => listening.abort()
  }, [reference])

  const doi = reference && /\b10\.\d{4,9}\/[^\s"<>]+[^\s"<>.,;)]/.exec(reference.text)?.[0]
  const cited = reference && parseReference(reference.text)
  const plain = reference?.text.replace(/^\s*(\[[^\]]*\]|\(?\d{1,3}[.)])\s*/, '').replace(/https?:\S+|\bdoi:?\s*\S+/gi, '').trim().slice(0, 240)
  const sought = cited ? `"${cited.title}" ${cited.authors.replace(/ et al\.$/, '')}` : plain
  const open = (url: string) => {
    onClose()
    window.open(url, '_blank', 'noopener,noreferrer')
  }
  const width = Math.min(400, innerWidth - 24), below = reference && reference.at.bottom + 230 < innerHeight
  return (
    <AnimatePresence>
      {reference && (
        <motion.div
          key={reference.text} ref={box} role="dialog" aria-label={t('reference')} data-reference variants={pop} initial="hidden" animate="shown" exit="gone"
          className="bg-popover fixed z-40 flex flex-col gap-3 rounded-lg border p-4 shadow-xl"
          style={{
            width, left: Math.max(12, Math.min(innerWidth - width - 12, reference.at.left + reference.at.width / 2 - width / 2)),
            ...(below ? { top: reference.at.bottom + 8 } : { bottom: innerHeight - reference.at.top + 8 }),
          }}
        >
          {cited ? (
            <div className="flex flex-col gap-1 select-text">
              <p className="leading-snug font-semibold text-balance break-words">{cited.title}</p>
              <p className="text-primary text-xs font-medium">{[cited.authors, [cited.venue, cited.year].filter(Boolean).join(' ')].filter(Boolean).join(' · ')}</p>
              <p className="text-muted-foreground mt-1 max-h-24 overflow-y-auto text-xs leading-relaxed break-words">{reference.text}</p>
            </div>
          ) : <p className="max-h-40 overflow-y-auto text-sm leading-relaxed break-words select-text">{reference.text}</p>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => open(`https://scholar.google.com/scholar?q=${encodeURIComponent(sought!)}`)}><Search /> {t('scholar')}</Button>
            {doi && <Button size="sm" variant="outline" onClick={() => open(`https://doi.org/${doi}`)}><ExternalLink /> DOI</Button>}
            <Button size="sm" variant="ghost" onClick={() => { onClose(); reference.go() }}><ListTree /> {t('toList')}</Button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

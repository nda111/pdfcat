// What lies over a page's drawing in the preview. Each layer fills the sheet, and turns and grows with it: places on it are
// given in parts of the page. (Marks, crop frames and the like will be layers too: see PageView's children.)
import { fade } from '@corecat/ui/motion'
import { cn } from 'cn'
import { X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { calm } from './calm'
import { t } from './i18n'
import { isQr, useCodes, type Code } from './pdf/codes'
import { seenLinks } from './pdf/named'
import { layText, type PageLink, type Source } from './pdf/source'

type LayerProps = { source: Source; index: number }

/** The page's text, unseen, to be selected (styled in app.css): laid out once, and only scaled after */
export function TextLayer({ source, index, width }: LayerProps & { width: number }) {
  const layer = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const stop = new AbortController(), element = layer.current!
    // (not for pages only scrolled past)
    const timer = setTimeout(async () => {
      await calm()
      if (!stop.signal.aborted) layText(source, index, element, stop.signal).catch((e) => { if (!stop.signal.aborted) console.error(e) })
    }, 120)
    return () => {
      clearTimeout(timer)
      stop.abort()
      element.replaceChildren()
    }
  }, [source, index])
  // (at the page's own size, and scaled as a whole: its thousands of pieces needn't be laid out again whenever that changes)
  const page = source.sizes[index]!
  return (
    <div className="absolute top-0 left-0 origin-top-left [contain:strict]" style={{ width: page.width, height: page.height, transform: `scale(${width / page.width})` }}>
      <div ref={layer} data-text className="text-layer" style={{ '--total-scale-factor': 1 } as CSSProperties} />
    </div>
  )
}

/** The page's links. (A drag that starts on one is a drag: it isn't followed.) `onPeek`: the pointer is on one, or no longer */
export function LinkLayer({ source, index, onFollow, onPeek }: LayerProps & { onFollow: (link: PageLink, at: DOMRect) => void; onPeek: (link: PageLink | null, at?: DOMRect) => void }) {
  const [links, setLinks] = useState<PageLink[]>([])
  const [over, setOver] = useState<PageLink | null>(null)
  const down = useRef({ x: 0, y: 0 })
  useEffect(() => {
    let gone = false
    const timer = setTimeout(async () => {
      try {
        await calm()
        if (gone) return
        const found = await seenLinks(source, index)
        if (!gone) setLinks(found)
      } catch (e) {
        if (!gone) console.error(e)
      }
    }, 120)
    return () => {
      gone = true
      clearTimeout(timer)
    }
  }, [source, index])
  const part = (n: number) => `${n * 100}%`
  return links.flatMap((link, i) => link.parts.map((p, j) => {
    const name = link.url ?? t('linkInside')
    return (
      <button
        key={`${i} ${j}`} type="button" data-link data-url={link.url} title={link.url} aria-label={name} tabIndex={j ? -1 : 0}
        onPointerEnter={(e) => {
          setOver(link)
          if (!link.url && !e.buttons && e.pointerType !== 'touch') onPeek(link, e.currentTarget.getBoundingClientRect())
        }}
        onPointerLeave={() => {
          setOver(null)
          onPeek(null)
        }}
        onPointerDown={(e) => { down.current = { x: e.clientX, y: e.clientY } }}
        onClick={(e) => { if (e.detail === 0 || Math.hypot(e.clientX - down.current.x, e.clientY - down.current.y) < 4) onFollow(link, e.currentTarget.getBoundingClientRect()) }}
        className={cn('focus-visible:ring-ring absolute cursor-pointer rounded-[2px] ring-1 transition-[background-color,box-shadow] duration-200 outline-none focus-visible:ring-2', over === link ? 'bg-primary/12 ring-primary/40' : 'ring-transparent')}
        style={{ left: part(p.left), top: part(p.top), width: part(p.width), height: part(p.height) }}
      />
    )
  }))
}

/** A place pointed out, until that's taken off; `whole`: the page itself */
export type Spot = { id: string; pageId: string; parts: { left: number; top: number; width: number; height: number }[]; whole?: boolean }
export function SpotLayer({ spots, onRemove }: { spots: Spot[]; onRemove: (id: string) => void }) {
  return (
    <AnimatePresence>
      {spots.map(({ id, parts, whole }) => (
        <motion.div key={id} data-spot={id} variants={fade} initial="hidden" animate="shown" exit="gone" className="pointer-events-none absolute inset-0">
          {parts.map((p, i) => (
            <span key={i} className={cn('border-primary absolute box-content', whole ? 'inset-0 border-2 border-dashed' : 'bg-primary/15 -translate-x-[3px] -translate-y-[3px] rounded-[3px] border-[1.5px] p-[1.5px]')} style={whole ? undefined : { left: `${p.left * 100}%`, top: `${p.top * 100}%`, width: `${p.width * 100}%`, height: `${p.height * 100}%` }}>
              {!i && (
                <button
                  type="button" data-link aria-label={t('spotRemove')} title={t('spotRemove')} onPointerDown={(e) => e.stopPropagation()} onClick={() => onRemove(id)}
                  className={cn('bg-primary text-primary-foreground ease-out-soft focus-visible:ring-ring pointer-events-auto absolute grid size-[18px] place-items-center rounded-full shadow-sm transition-transform duration-200 outline-none hover:scale-115 focus-visible:ring-2', whole ? 'top-1.5 right-1.5' : '-top-[11px] -right-[11px]')}
                >
                  <X className="size-3" />
                </button>
              )}
            </span>
          ))}
        </motion.div>
      ))}
    </AnimatePresence>
  )
}

/** Where a link has led, or something else that's been asked for: marked for a moment */
export const FlashLayer = ({ parts, time }: { parts?: Spot['parts']; time?: number }) => !!parts?.length && (
  <motion.div key={time} data-flash aria-hidden initial={{ opacity: 0 }} animate={{ opacity: [0, 1, 1, 0] }} transition={{ duration: 2.6, times: [0, 0.18, 0.68, 1], ease: 'easeInOut' }} className="pointer-events-none absolute inset-0 mix-blend-multiply">
    {parts.map((p, i) => <span key={i} className="absolute rounded-[3px] bg-[#ffec9e]" style={{ left: `${p.left * 100}%`, top: `${p.top * 100}%`, width: `${p.width * 100}%`, height: `${p.height * 100}%` }} />)}
  </motion.div>
)

/** The codes on a page (QR, bars), as links are: what's in one is told, and opened or copied once it's clicked */
export function CodeLayer({ source, index, onOpen }: LayerProps & { onOpen: (code: Code) => void }) {
  const down = useRef({ x: 0, y: 0 }), part = (n: number) => `${n * 100}%`
  return useCodes(source, index).map((c, i) => (
    <button
      key={i} type="button" data-link data-code={c.format} aria-label={`${t(isQr(c.format) ? 'codeQr' : 'codeBars')}: ${c.text}`} title={`${t(isQr(c.format) ? 'codeQr' : 'codeBars')}\n${c.text.length > 300 ? `${c.text.slice(0, 300)}…` : c.text}`}
      onPointerDown={(e) => { down.current = { x: e.clientX, y: e.clientY } }} onClick={(e) => { if (e.detail === 0 || Math.hypot(e.clientX - down.current.x, e.clientY - down.current.y) < 4) onOpen(c) }}
      className="focus-visible:ring-ring hover:bg-primary/12 hover:ring-primary/50 animate-in fade-in absolute cursor-pointer rounded-[3px] ring-1 ring-transparent transition-[background-color,box-shadow] duration-200 outline-none focus-visible:ring-2"
      style={{ left: part(c.part.left), top: part(c.part.top), width: part(c.part.width), height: part(c.part.height) }}
    />
  ))
}

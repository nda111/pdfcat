// What lies over a page's drawing in the preview. Each layer fills the sheet, and turns and grows with it: places on it are
// given in parts of the page. (Marks, crop frames and the like will be layers too: see PageView's children.)
import { cn } from 'cn'
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { t } from './i18n'
import { seenLinks } from './pdf/named'
import { layText, type PageLink, type Source } from './pdf/source'

type LayerProps = { source: Source; index: number }

/** The page's text, unseen, to be selected (styled in app.css): laid out once, and only scaled after */
export function TextLayer({ source, index, width }: LayerProps & { width: number }) {
  const layer = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const stop = new AbortController()
    // (not for pages only scrolled past)
    const timer = setTimeout(() => {
      layText(source, index, layer.current!, stop.signal).catch((e) => { if (!stop.signal.aborted) console.error(e) })
    }, 120)
    const element = layer.current!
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

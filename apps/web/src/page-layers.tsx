// What lies over a page's drawing in the preview. Each layer fills the sheet, and turns and grows with it: places on it are
// given in parts of the page. (Marks, crop frames and the like will be layers too: see PageView's children.)
import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { t } from './i18n'
import { layText, pageLinks, type PageLink, type Source } from './pdf/source'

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

/** The page's links. (A drag that starts on one is a drag: it isn't followed.) */
export function LinkLayer({ source, index, onFollow }: LayerProps & { onFollow: (link: PageLink, at: DOMRect) => void }) {
  const [links, setLinks] = useState<PageLink[]>([])
  const down = useRef({ x: 0, y: 0 })
  useEffect(() => {
    let gone = false
    const timer = setTimeout(() => {
      pageLinks(source, index).then((found) => { if (!gone) setLinks(found) }, (e) => { if (!gone) console.error(e) })
    }, 120)
    return () => {
      gone = true
      clearTimeout(timer)
    }
  }, [source, index])
  const part = (n: number) => `${n * 100}%`
  return links.map((link, i) => (
    <button
      key={i} type="button" data-link data-url={link.url} title={link.url ?? t('linkInside')} aria-label={link.url ?? t('linkInside')}
      onPointerDown={(e) => { down.current = { x: e.clientX, y: e.clientY } }}
      onClick={(e) => { if (e.detail === 0 || Math.hypot(e.clientX - down.current.x, e.clientY - down.current.y) < 4) onFollow(link, e.currentTarget.getBoundingClientRect()) }}
      className="hover:bg-primary/12 hover:ring-primary/40 focus-visible:ring-ring absolute cursor-pointer rounded-[2px] ring-1 ring-transparent transition-[background-color,box-shadow] duration-200 outline-none focus-visible:ring-2"
      style={{ left: part(link.left), top: part(link.top), width: part(link.width), height: part(link.height) }}
    />
  ))
}

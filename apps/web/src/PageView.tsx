import { Spinner } from '@pdfcat/ui/components/spinner'
import { easeOutSoft } from '@pdfcat/ui/motion'
import { cn } from 'cn'
import { motion } from 'motion/react'
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { sizeOf, WHOLE } from './crop'
import type { Page } from './documents'
import { drawPage, type Source } from './pdf/source'
import { tintLinks } from './pdf/tint'

type Props = {
  page: Page
  source: Source
  /** how wide it is (as much of it as is left, before it's turned), in CSS pixels */
  width: number
  /** shows that it's on its way, until it's drawn */
  spinner?: boolean
  /** it's there to be read: its links are in the theme's colour */
  reading?: boolean
  /** what lies over it, turning and growing with it (see page-layers.tsx) */
  children?: ReactNode
  className?: string
  style?: CSSProperties
}

/** A page as a sheet of paper, turned as it is: the same in the workspace, the preview panel and the hover preview */
export function PageView({ page, source, width, spinner, reading, children, className, style }: Props) {
  const { left, top, width: w, height: h } = page.crop ?? WHOLE
  return (
    <motion.div
      data-sheet initial={false} animate={{ rotate: page.rotation }} style={style}
      className={cn('relative shrink-0 bg-card overflow-hidden shadow-md ring-1 ring-black/10', className)}
    >
      {/* (the whole page, of which the sheet shows what's left) */}
      <div className="absolute" style={{ left: `${(-left / w) * 100}%`, top: `${(-top / h) * 100}%`, width: `${100 / w}%`, height: `${100 / h}%` }}>
        <PageCanvas source={source} index={page.index} width={width / w} spinner={spinner} reading={reading} />
        {children}
      </div>
    </motion.div>
  )
}

/** The size a page takes up, turned as it is, and its sheet's before turning, when it's to be at most this big (or this many px to a point) */
export function fit(page: Page, source: Source, maxWidth: number, maxHeight = Infinity, most = Infinity) {
  const { width, height } = sizeOf(page, source)
  const onSide = page.rotation % 180 !== 0
  const scale = Math.min(most, maxWidth / (onSide ? height : width), maxHeight / (onSide ? width : height))
  const sheet = { width: width * scale, height: height * scale }
  return { sheet, box: onSide ? { width: sheet.height, height: sheet.width } : sheet }
}

export type Fitted = ReturnType<typeof fit>
export const scaled = ({ sheet, box }: Fitted, by: number): Fitted =>
  ({ sheet: { width: sheet.width * by, height: sheet.height * by }, box: { width: box.width * by, height: box.height * by } })

/** A page in the box `fit` gives for it (its sheet, longer than the box before it's turned, is centred by hand) */
export function FittedPage({ fitted: { sheet, box }, className, ...page }: Omit<Props, 'width' | 'style'> & { fitted: Fitted }) {
  // (turned or cropped, its size may change with that, fitted as it is: gliding, then)
  const { rotation, crop } = page.page
  const [turned, setTurned] = useState({ rotation, crop, now: false })
  if (turned.rotation !== rotation || turned.crop !== crop) setTurned({ rotation, crop, now: true })
  useEffect(() => {
    if (!turned.now) return
    const timer = setTimeout(() => setTurned((t) => ({ ...t, now: false })), 400)
    return () => clearTimeout(timer)
  }, [turned])
  const smooth = turned.now && 'ease-out-soft duration-[320ms]'
  return (
    <div className={cn('relative shrink-0', smooth, smooth && 'transition-[width,height]')} style={box}>
      <PageView
        {...page} width={sheet.width} className={cn('absolute', smooth, smooth && 'transition-[width,height,left,top]', className)}
        style={{ ...sheet, left: (box.width - sheet.width) / 2, top: (box.height - sheet.height) / 2 }}
      />
    </div>
  )
}

// The last drawing of each page, while it's still somewhere on the screen: shown at once where the page appears next,
// until it's drawn there at its own size
const drawn = new Map<string, WeakRef<HTMLCanvasElement>>()

/** A page's drawing, filling what it's in */
export function PageCanvas({ source, index, width, spinner, reading }: { source: Source; index: number; width: number; spinner?: boolean; reading?: boolean }) {
  const holder = useRef<HTMLDivElement>(null)
  const [empty, setEmpty] = useState(true)
  useEffect(() => {
    const stop = new AbortController()
    const key = `${source.id} ${index}`
    const before = drawn.get(key)?.deref()
    const fresh = !holder.current!.firstChild
    const put = (canvas: HTMLCanvasElement) => {
      canvas.className = 'absolute inset-0 size-full'
      holder.current!.append(canvas)
      setEmpty(false)
    }
    if (fresh && before?.width) {
      const copy = document.createElement('canvas')
      copy.width = before.width
      copy.height = before.height
      copy.getContext('2d')!.drawImage(before, 0, 0)
      put(copy)
    }
    // (its size changing, as the slider is dragged: the drawing there is stretched until it stops)
    const timer = setTimeout(async () => {
      const pixels = Math.min(4096, Math.ceil(width * devicePixelRatio))
      const canvas = await drawPage(source, index, pixels, stop.signal).catch((e) => {
        console.error(e)
        return null
      })
      if (canvas && reading && !stop.signal.aborted) await tintLinks(canvas, source, index).catch(console.error)
      if (!canvas || stop.signal.aborted || !holder.current) return
      // It fades in: the first as the page comes up, the next over the coarser one before it
      const old = [...holder.current.children]
      put(canvas)
      if ((drawn.get(key)?.deref()?.width ?? 0) <= canvas.width || !drawn.get(key)?.deref()?.isConnected) drawn.set(key, new WeakRef(canvas)) // (the finest there is)
      const still = matchMedia('(prefers-reduced-motion: reduce)').matches
      const from = old.length ? { opacity: 0 } : { opacity: 0, transform: 'scale(.94)' }
      const coming = canvas.animate([from, { opacity: 1, transform: 'none' }], { duration: still ? 0 : old.length ? 180 : 320, easing: `cubic-bezier(${easeOutSoft})` })
      const clear = () => old.forEach((o) => o.remove())
      coming.finished.then(clear, clear)
    }, fresh ? 0 : 150)
    return () => {
      clearTimeout(timer)
      stop.abort()
    }
  }, [source, index, width])
  return (
    <>
      <div ref={holder} className="relative size-full" />
      {spinner && empty && <div className="absolute inset-0 grid place-items-center"><Spinner /></div>}
    </>
  )
}

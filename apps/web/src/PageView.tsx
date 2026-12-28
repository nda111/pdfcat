import { NO_EXTENSIONS } from './compact'
import { Spinner } from '@corecat/ui/components/spinner'
import { usePixels } from '@corecat/ui/lib/pixels'
import { easeOutSoft, transitions } from '@corecat/ui/motion'
import { cn } from 'cn'
import { animate, motion, type MotionStyle } from 'motion/react'
import { useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { FieldLayer } from './FieldLayer'
import type { FieldValue } from './form'
import { MarkupLayer } from './MarkupLayer'
import { MarksLayer } from './MarksLayer'
import type { Counted } from './marks'
import { sizeOf, WHOLE } from './crop'
import type { Crop, Page } from './documents'
import { asField, fieldsOn, useFields, type Field } from './pdf/fields'
import { calm } from './calm'
import { beforeOthers, drawPage, type Source } from './pdf/source'
import { lookForCodes } from './pdf/codes'
import { tintLinks } from './pdf/tint'

type Props = {
  page: Page
  source: Source
  /** how wide it is (as much of it as is left, before it's turned), in CSS pixels */
  width: number
  /** shows that it's on its way, until it's drawn */
  spinner?: boolean
  /** it's what's read: drawn as finely as the screen allows, however small it is (not as a small one beside the others) */
  main?: boolean
  /** it's there to be read: its links are in the theme's colour */
  reading?: boolean
  /** its number, if it has one */
  counted?: Counted
  /** what's marked up on it, and how that can be worked with; `apart`: its file's own marks aren't in its drawing, but over it like those made here */
  markup?: Omit<ComponentProps<typeof MarkupLayer>, 'page' | 'source' | 'unit' | 'drawn'> & { apart?: string[] }
  /** its form can be filled in */
  onFill?: (name: string, value: FieldValue) => void; onSign?: (field: Field) => void
  /** what lies over it, turning and growing with it (see page-layers.tsx) */
  children?: ReactNode
  className?: string
  style?: MotionStyle
  /** the sheet's size with that much of the page on it: on its way from one crop to the next (`done` of it, 0 to 1) */
  sizeFor?: (crop: Crop, done: number, starts: boolean) => { width: string; height: string }
}

/** How a page goes from one crop to the next, and what's around it along with it (off gently, and a moment later: the pages are drawn anew just then) */
export const CROPS = { ...transitions.panel, duration: 0.4, delay: 0.05 }

/** A page as a sheet of paper, turned as it is: the same in the workspace, the preview panel and the hover preview */
export function PageView({ page, source, width, spinner, main, reading, counted, markup: { apart, ...markup } = {}, onFill, onSign, children, className, style, sizeFor }: Props) {
  const comingUp = useRef<Animation>(undefined) // (the page's drawing, with all that's on it)
  const [off, setOff] = useState<readonly string[] | null>(null), fields = useFields(source, page.index, !!onFill || !!page.fields), hidden = [...new Set([...(page.without ?? []), ...(apart ?? []), ...(page.fields ? fields.flatMap((f) => (f.name in page.fields! ? f.id : [])) : [])])]
  // (those of the file that are as they are in it, and those put there or changed since)
  const made = (markup.markups ?? page.markups ?? []).flatMap((m) => (m.kind === 'field' && !(markup.own?.has(m) && (!off?.includes(m.annot!) || (!markup.marking && m.name in (page.fields ?? {})))) ? [{ ...asField(m, source.sizes[page.index]!), annot: m.annot }] : [])), all = [...fields.filter((f) => !page.without?.includes(f.id) && !apart?.includes(f.id) && !made.some((m) => m.annot === f.id)), ...made]
  const crop = page.crop ?? WHOLE, { width: w } = crop
  // Cropped, it's as if it were gone closer to: what's left grows until it fills the sheet (and back, when that's undone)
  const sheet = useRef<HTMLDivElement>(null), whole = useRef<HTMLDivElement>(null), now = useRef(crop), latest = useRef(sizeFor), again = useRef<() => void>(undefined)
  useLayoutEffect(() => { latest.current = sizeFor })
  useLayoutEffect(() => {
    const from = now.current
    const step = (done: number, starts = false) => {
      again.current = done < 1 ? () => step(done) : undefined
      const part = (key: keyof Crop) => from[key] + (crop[key] - from[key]) * done
      now.current = { left: part('left'), top: part('top'), width: part('width'), height: part('height') }
      Object.assign(whole.current!.style, placeOf(now.current))
      Object.assign(sheet.current!.style, latest.current?.(now.current, done, starts))
    }
    if (from.left === crop.left && from.top === crop.top && from.width === crop.width && from.height === crop.height) return
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return void (now.current = crop)
    step(0, true)
    const going = animate(0, 1, { ...CROPS, onUpdate: (done) => step(done) })
    return () => going.stop()
  }, [crop.left, crop.top, crop.width, crop.height])
  // (fitted anew on the way, its size was set to the last one's: it goes on from where it is)
  useLayoutEffect(() => again.current?.())
  return (
    <motion.div
      ref={sheet} data-sheet initial={false} animate={{ rotate: page.rotation }} style={style}
      className={cn('relative shrink-0 bg-card overflow-hidden shadow-md ring-1 ring-black/10', className)}
    >
      {/* (the whole page, of which the sheet shows what's left) */}
      <div ref={whole} data-whole className="absolute" style={placeOf(crop)}>
        <PageCanvas source={source} index={page.index} width={width / w} spinner={spinner} main={main} reading={reading} hidden={hidden} onDrawn={setOff} fades={(frames, how) => (comingUp.current = whole.current?.animate(frames, how))} along={onFill || page.fields ? () => fieldsOn(source, page.index) : undefined} />
        {children}
        {/* (what's on it comes with its drawing, not before) */}
        {off && <FieldLayer page={page} source={source} fields={all} onFill={onFill} onSign={onSign} />}
        {/* (one that's still in the drawing isn't drawn over it too) */}
        {off && <MarkupLayer page={page} source={source} unit={(source.sizes[page.index]!.width * w) / width} drawn={(id) => !off.includes(id)} {...markup} />}
      </div>
      {off && <MarksLayer page={page} source={source} counted={counted} coming={() => comingUp.current} />}
    </motion.div>
  )
}

/** Where a whole page is, for its sheet to show that part of it */
const placeOf = ({ left, top, width, height }: Crop) => ({ left: `${(-left / width) * 100}%`, top: `${(-top / height) * 100}%`, width: `${100 / width}%`, height: `${100 / height}%` })

/** The size a page takes up, turned as it is, and its sheet's before turning, when it's to be at most this big (or this many px to a point) */
export function fit(page: Page, source: Source, maxWidth: number, maxHeight = Infinity, most = Infinity) {
  const { width, height } = sizeOf(page, source)
  const onSide = page.rotation % 180 !== 0
  const scale = Math.min(most, maxWidth / (onSide ? height : width), maxHeight / (onSide ? width : height))
  const sheet = { width: width * scale, height: height * scale }
  return { sheet, box: onSide ? { width: sheet.height, height: sheet.width } : sheet }
}

export type Fitted = ReturnType<typeof fit>
/** On the screen's pixels: drawn as big as it's shown, it isn't stretched by a part of one (which blurs it) */
export const crisp = ({ sheet, box }: Fitted): Fitted => { const on = (v: number) => Math.max(1, Math.round(v * devicePixelRatio)) / devicePixelRatio, s = { width: on(sheet.width), height: on(sheet.height) }; return { sheet: s, box: box.width === sheet.width ? s : { width: s.height, height: s.width } } }
export const scaled = ({ sheet, box }: Fitted, by: number): Fitted =>
  ({ sheet: { width: sheet.width * by, height: sheet.height * by }, box: { width: box.width * by, height: box.height * by } })

/** A page in the box `fit` gives for it (its sheet, longer than the box before it's turned, is centred) */
export function FittedPage({ fitted: { sheet, box }, className, glides, ...page }: Omit<Props, 'width' | 'style' | 'sizeFor'> & { fitted: Fitted; /** fitted to another size, it goes there as panels do */ glides?: boolean }) {
  // (turned, its size may change with that, fitted as it is: gliding, then)
  const { rotation } = page.page
  const [turned, setTurned] = useState({ rotation, now: false })
  if (turned.rotation !== rotation) setTurned({ rotation, now: true })
  useEffect(() => {
    if (!turned.now) return
    const timer = setTimeout(() => setTurned((t) => ({ ...t, now: false })), 400)
    return () => clearTimeout(timer)
  }, [turned])
  // (cropped, it goes from as wide as it was, always in proportion)
  const last = useRef(sheet.width), from = useRef(sheet.width), room = useRef<HTMLDivElement>(null), size = page.source.sizes[page.page.index]!
  const sizeFor = (crop: Crop, done: number, starts: boolean) => {
    if (starts) from.current = last.current
    const width = from.current + (sheet.width - from.current) * done
    const now = { width: `${width}px`, height: `${(width * size.height * crop.height) / (size.width * crop.width)}px` }
    // (what it's in goes along: it's in the middle of that)
    if (room.current) Object.assign(room.current.style, rotation % 180 ? { width: now.height, height: now.width } : now)
    return now
  }
  useEffect(() => { last.current = sheet.width })
  const smooth = turned.now ? 'ease-out-soft duration-[320ms]' : glides && 'ease-[cubic-bezier(.35,.1,.15,1)] duration-[340ms]'
  return (
    <div ref={room} className={cn('relative shrink-0', smooth, smooth && 'transition-[width,height]')} style={box}>
      <PageView
        {...page} width={sheet.width} className={cn('absolute', smooth, smooth && 'transition-[width,height]', className)} sizeFor={sizeFor}
        // (in its middle, on the screen's pixels: moved by half of one, as by -50% of an odd width, it would be blurred all over)
        style={{ ...sheet, left: Math.round(((box.width - sheet.width) / 2) * devicePixelRatio) / devicePixelRatio, top: Math.round(((box.height - sheet.height) / 2) * devicePixelRatio) / devicePixelRatio }}
      />
    </div>
  )
}

// The last drawing of each page, while it's still somewhere on the screen: shown at once where the page appears next,
// until it's drawn there at its own size
const drawn = new Map<string, WeakRef<HTMLCanvasElement>>()

// Those that were being read when another file was turned to: held on to, so that coming back they're there at once
const held: HTMLCanvasElement[] = [], MOST_HELD = 6, MOST_PIXELS = 12e6 // (a screenful or so, on a fine screen)
function hold(canvas: HTMLCanvasElement) {
  held.unshift(canvas)
  for (let pixels = 0, i = 0; i < held.length; i++) if ((pixels += held[i]!.width * held[i]!.height) > MOST_PIXELS || i >= MOST_HELD) held.length = i
}

/**
 * How many pixels wide one is drawn: more than the screen has for it, which it's then made smaller to. On a screen with few that has letters sharper, and
 * as sharp wherever between two pixels they come to be. Small ones (beside the page view) needn't, and none is bigger than the browser can well hold.
 */
const SMALL = 260
/** How many of the screen's pixels there are to a CSS pixel, as pages are drawn: on a phone or a tablet, two at most (see finely) */
const drawRatio = () => (NO_EXTENSIONS ? Math.min(2, devicePixelRatio) : devicePixelRatio)
const finely = (width: number, page: { width: number; height: number }, main = false) => {
  // (on a phone or a tablet, a fraction of that: zoomed far in, a few pages that big would take more memory than it has to spare, and
  // drawing them would hold up the fingers; past that, it's shown a little soft)
  // (nor more than twice the pixels of its size there: a phone's three times as many take as long again to draw, for little to be seen)
  const most = NO_EXTENSIONS ? Math.min(4096, Math.sqrt((8e6 * page.width) / page.height)) : Math.min(8192, Math.sqrt((40e6 * page.width) / page.height)), screen = width * drawRatio()
  // (what's read is drawn as many pixels as the screen has for it: made smaller from more, its letters would be soft)
  return Math.ceil(Math.min(most, width < SMALL || main ? screen : Math.max(screen, Math.min(screen * 2, width * 3))))
}

/** As many pixels as the screen has for it, kept instead of the four times as many it was drawn with (the browser has each canvas several times over) */
function madeSmaller(big: HTMLCanvasElement, width: number) {
  if (big.width <= width * 1.05) return big
  const small = document.createElement('canvas'), pen = (small.width = width, small.height = Math.max(1, Math.round((big.height * width) / big.width)), small.getContext('2d')!)
  pen.imageSmoothingQuality = 'high'
  pen.drawImage(big, 0, 0, small.width, small.height)
  big.width = big.height = 0
  return small
}

const inSight = (e: Element) => { const at = e.getBoundingClientRect(); return at.bottom > 0 && at.top < innerHeight }

/** A page's drawing, filling what it's in */
export function PageCanvas({ source, index, width, spinner, main, reading, hidden = [], onDrawn, along, fades }: { source: Source; index: number; width: number; spinner?: boolean; main?: boolean; reading?: boolean; /** annotations left out of it */ hidden?: readonly string[]; /** it's there, without those */ onDrawn?: (hidden: readonly string[]) => void; /** what's to be there when it is */ along?: () => Promise<unknown>; /** how it first comes up, given to what's around it to come up with it all at once (what's on it too) */ fades?: (keyframes: Keyframe[], options: KeyframeAnimationOptions) => Animation | undefined }) {
  const holder = useRef<HTMLDivElement>(null)
  const pixelRatio = usePixels(), [empty, setEmpty] = useState(true), off = hidden.join(), last = useRef({ width, source, index }), seeded = useRef(false)
  const put = (canvas: HTMLCanvasElement) => {
    canvas.className = 'absolute inset-0 size-full'
    holder.current!.append(canvas)
    setEmpty(false)
    onDrawn?.(hidden)
  }
  // Come into sight (scrolled to, or a zoom's step), its last drawing is there at once, before it's painted: put there after, there'd be
  // a frame of it blank first
  useLayoutEffect(() => {
    const before = drawn.get(`${source.id} ${index} ${off}`)?.deref()
    if (holder.current!.firstChild || !before?.width) return
    seeded.current = true
    if (!before.isConnected) return put(before) // (held on to, and nowhere else)
    const copy = document.createElement('canvas')
    copy.width = before.width
    copy.height = before.height
    copy.getContext('2d')!.drawImage(before, 0, 0)
    put(copy)
  }, [source, index, off])
  useEffect(() => {
    const stop = new AbortController()
    const key = `${source.id} ${index} ${off}`, resized = last.current.width !== width
    last.current = { width, source, index }
    // (new here, whether or not its last drawing was put there meanwhile)
    const fresh = !holder.current!.firstChild || seeded.current
    seeded.current = false
    // (its size changing, as the slider is dragged: the drawing there is stretched until it stops)
    const timer = setTimeout(async () => {
      await calm()
      if (stop.signal.aborted || !holder.current) return
      const pixels = finely(width, source.sizes[index]!, main)
      const rank = width < SMALL && !main ? 'small' : inSight(holder.current!) ? 'seen' : 'near'
      const draw = async () => {
        // (just as many pixels as it's shown with, down too: one more would have all of it a little blurred)
        const tall = main ? parseFloat(getComputedStyle(holder.current!).height) * drawRatio() : NaN
        const big = await drawPage(source, index, pixels, stop.signal, 0, undefined, hidden, rank, Number.isFinite(tall) && tall > 0 ? Math.round(tall) : undefined, true).catch((e) => {
          console.error(e)
          return null
        })
        if (big && reading && !stop.signal.aborted && !hidden.length) void lookForCodes(source, index, big).catch(console.error)
        if (big && reading && !stop.signal.aborted) await tintLinks(big, source, index).catch(console.error)
        return big
      }
      const big = await (rank === 'seen' ? beforeOthers(draw) : draw())
      const canvas = big && madeSmaller(big, Math.ceil(width * drawRatio()))
      if (fresh) await along?.().catch(() => {}) // (failed, that's told where it's used)
      if (!canvas || stop.signal.aborted || !holder.current) return
      // It fades in: the first as the page comes up, the next over the coarser one before it
      const old = [...holder.current.children]
      put(canvas)
      if ((drawn.get(key)?.deref()?.width ?? 0) <= canvas.width || !drawn.get(key)?.deref()?.isConnected) drawn.set(key, new WeakRef(canvas)) // (the finest there is)
      const still = matchMedia('(prefers-reduced-motion: reduce)').matches
      const from = old.length ? { opacity: 0 } : { opacity: 0, transform: 'scale(.94)' }
      const frames = [from, { opacity: 1, transform: 'none' }], how = { duration: still ? 0 : old.length ? 180 : 320, easing: `cubic-bezier(${easeOutSoft})` }
      const coming = (!old.length && fades?.(frames, how)) || canvas.animate(frames, how)
      const clear = () => old.forEach((o) => o.remove())
      coming.finished.then(clear, clear)
    }, !fresh && resized ? 150 : width < SMALL && !main ? 20 : 0) // (small ones ask after the others)
    return () => {
      clearTimeout(timer)
      stop.abort()
    }
  }, [source, index, width, off, pixelRatio])
  useLayoutEffect(() => {
    const here = holder.current!
    return () => { const canvas = here.lastChild as HTMLCanvasElement | null; if (reading && canvas?.width && inSight(here)) hold(canvas) }
  }, [source, index])
  return (
    <>
      <div ref={holder} className="relative size-full" />
      {spinner && empty && <div className="absolute inset-0 grid place-items-center"><Spinner /></div>}
    </>
  )
}

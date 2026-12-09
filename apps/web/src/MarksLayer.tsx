import { cn } from 'cn'
import { animate, AnimatePresence, motion } from 'motion/react'
import { useEffect, useId, useRef, useState } from 'react'
import type { Page } from './documents'
import { cssFamily, linesOn, loadFor, picturesOn, shownSizeOf, tintOf, urlOf, type Counted } from './marks'
import type { Source } from './pdf/source'

/** A page's watermark and number, on its sheet: upright, however that's turned */
/** One there while the page is coming up comes up with it, as far on as it is */
const along = new WeakSet<Element>()
export const joins = (coming: () => Animation | undefined) => (el: Element | null) => {
  const a = coming()
  if (!el || along.has(el) || a?.playState !== 'running') return
  along.add(el)
  const timing = a.effect!.getTiming(), mine = el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: timing.duration, easing: timing.easing, fill: 'backwards' })
  mine.currentTime = a.currentTime
}

export function MarksLayer({ page, source, counted, coming }: { page: Page; source: Source; counted?: Counted; /** the page's drawing coming up, if it is */ coming?: () => Animation | undefined }) {
  const size = shownSizeOf(page, source), watermark = linesOn({ watermark: page.watermark }, size), pictures = picturesOn(page, size), number = linesOn({ numbering: page.numbering }, size, counted), lines = [...watermark, ...number], needed = [...new Set(lines.map((l) => `${l.bold} ${cssFamily(l.text)}`))].join()
  const [, setLoaded] = useState('')
  useEffect(() => {
    let gone = false
    void Promise.all(lines.map((l) => loadFor(l.text, l.bold))).then(() => { if (!gone) setLoaded(needed) }, console.error) // (measured anew with them)
    return () => { gone = true }
  }, [needed])
  const filter = useId(), side = page.rotation % 180 !== 0, ratio = size.width / size.height
  // (each by itself, to come and go by itself; what's under the page is seen through its paper)
  const layers = [{ key: 'watermark', is: `${!!page.watermark?.tiled} ${!!page.watermark?.picture}`, lines: watermark, pictures, under: !!page.watermark?.under }, { key: 'numbering', is: '', lines: number, pictures: [], under: false }].filter((l) => l.lines.length || l.pictures.length)
  return <AnimatePresence initial={false}>{layers.map(({ key, is, lines, pictures, under }) => (
    <motion.svg
      key={`${key} ${is}`} ref={coming && joins(coming)} data-marks={key} aria-hidden viewBox={`0 0 ${size.width} ${size.height}`} preserveAspectRatio="none" initial={{ rotate: -page.rotation, opacity: 0 }} animate={{ rotate: -page.rotation, opacity: 1 }} exit={{ opacity: 0 }}
      // (turned on its side, it's as wide as the sheet is high)
      className={cn('pointer-events-none absolute top-1/2 left-1/2 select-none', under && 'mix-blend-multiply')} style={{ x: '-50%', y: '-50%', width: side ? `${ratio * 100}%` : '100%', height: side ? `${100 / ratio}%` : '100%' }}
    >
      {pictures[0] && <Tint id={filter} color={pictures[0].tint} dark={pictures[0].picture.dark} />}
      <g data-moves={`${size.width} ${size.height}`}>
      {/* (put where they are, turned and as big as they are by their style: changed, they go from the one to the other) */}
      {pictures.map((p, i) => (
        <image
          key={p.key ?? i} filter={`url(#${CSS.escape(filter)})`} href={urlOf(p.picture)} x={-50} y={(-50 * p.height) / p.width} width={100} height={(100 * p.height) / p.width} preserveAspectRatio="none"
          className="morphs" style={{ opacity: p.opacity, transform: `translate(${p.x}px, ${p.y}px) rotate(${p.turn}deg) scale(${p.width / 100})` }}
        />
      ))}
      {lines.map((l, i) => (
        <text
          key={l.key ?? i} y={35} textAnchor={l.anchor} fontSize={100} fill="currentColor" data-inked className="morphs" fontWeight={l.bold ? 700 : 400} fontFamily={`"${cssFamily(l.text)}", Arial, sans-serif`}
          style={{ color: l.color, opacity: l.opacity, transform: `translate(${l.x}px, ${l.y}px) rotate(${l.turn}deg) scale(${l.size / 100})`, fontKerning: 'none', fontVariantLigatures: 'none', whiteSpace: 'pre' }}
        >
          {l.text}
        </text>
      ))}
      </g>
    </motion.svg>
  ))}</AnimatePresence>
}

/** A picture's colours as its tint has them; another one glides in */
function Tint({ id, color, dark }: { id: string; color?: string; dark?: number }) {
  const matrix = useRef<SVGFEColorMatrixElement>(null), to = tintOf(color, dark).join(' ')
  useEffect(() => {
    const from = matrix.current!.getAttribute('values')!.split(' ').map(Number), end = to.split(' ').map(Number)
    if (from.join(' ') === to) return
    const going = animate(0, 1, { duration: 0.2, onUpdate: (part) => matrix.current?.setAttribute('values', from.map((v, i) => v + (end[i]! - v) * part).join(' ')) })
    return () => going.stop()
  }, [to])
  const [first] = useState(to)
  return <filter id={id} colorInterpolationFilters="sRGB" x="0" y="0" width="1" height="1"><feColorMatrix ref={matrix} data-tint={dark ?? 0} type="matrix" values={first} /></filter>
}

/** Pictures take on a tint at once while it's being chosen (see tryColor) */
export function tryTint(which: string, color: string | null) {
  if (color) for (const e of document.querySelectorAll(`${which} [data-tint]`)) e.setAttribute('values', tintOf(color, Number(e.getAttribute('data-tint'))).join(' '))
}

import { cn } from 'cn'
import { motion } from 'motion/react'
import { useEffect, useState } from 'react'
import type { Page } from './documents'
import { cssFamily, linesOn, loadFor, shownSizeOf, type Counted } from './marks'
import type { Source } from './pdf/source'

/** A page's watermark and number, on its sheet: upright, however that's turned */
export function MarksLayer({ page, source, counted }: { page: Page; source: Source; counted?: Counted }) {
  const size = shownSizeOf(page, source), lines = linesOn(page, size, counted), needed = [...new Set(lines.map((l) => `${l.bold} ${cssFamily(l.text)}`))].join()
  const [, setLoaded] = useState('')
  useEffect(() => {
    let gone = false
    void Promise.all(lines.map((l) => loadFor(l.text, l.bold))).then(() => { if (!gone) setLoaded(needed) }, console.error) // (measured anew with them)
    return () => { gone = true }
  }, [needed])
  if (!lines.length) return null
  const side = page.rotation % 180 !== 0, ratio = size.width / size.height
  // (what's under the page is seen through its paper)
  return [true, false].map((under) => lines.some((l) => l.under === under) && (
    <motion.svg
      key={String(under)} data-marks aria-hidden viewBox={`0 0 ${size.width} ${size.height}`} preserveAspectRatio="none" initial={false} animate={{ rotate: -page.rotation }}
      // (turned on its side, it's as wide as the sheet is high)
      className={cn('pointer-events-none absolute top-1/2 left-1/2 select-none', under && 'mix-blend-multiply')} style={{ x: '-50%', y: '-50%', width: side ? `${ratio * 100}%` : '100%', height: side ? `${100 / ratio}%` : '100%' }}
    >
      {lines.filter((l) => l.under === under).map((l, i) => (
        <text
          key={i} transform={`translate(${l.x} ${l.y}) rotate(${l.turn})`} y={l.size * 0.35} textAnchor={l.anchor} fontSize={l.size} fill={l.color} fillOpacity={l.opacity}
          fontWeight={l.bold ? 700 : 400} fontFamily={`"${cssFamily(l.text)}", Arial, sans-serif`} style={{ fontKerning: 'none', fontVariantLigatures: 'none', whiteSpace: 'pre' }}
        >
          {l.text}
        </text>
      ))}
    </motion.svg>
  ))
}

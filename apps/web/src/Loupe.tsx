import { pop } from '@corecat/ui/motion'
import { motion } from 'motion/react'
import { createPortal } from 'react-dom'
import type { Crop, Page } from './documents'
import { fit, FittedPage } from './PageView'
import type { Source } from './pdf/source'

const SIZE = 148, TIMES = 3, OFF = 24, EDGE = 8

/** `at`: where on the page (0 to 1), and on the screen; `width`: how wide the page is there */
export type Looked = { at: { x: number; y: number }; pointer: { x: number; y: number }; width: number }

/** The spot that's being worked on, bigger, by the pointer; with the frame around what's chosen */
export function Loupe({ page, source, frame, at, pointer, width }: Looked & { page: Page; source: Source; frame: Crop }) {
  const fitted = fit(page, source, width * TIMES), { box } = fitted
  const x = pointer.x + OFF + SIZE > innerWidth - EDGE ? pointer.x - OFF - SIZE : pointer.x + OFF
  const y = pointer.y - OFF - SIZE < EDGE ? pointer.y + OFF : pointer.y - OFF - SIZE
  return createPortal(
    <motion.div
      data-loupe aria-hidden variants={pop} initial="hidden" animate="shown" exit="gone"
      className="bg-muted border-card pointer-events-none fixed top-0 left-0 z-50 overflow-hidden rounded-full border-3 shadow-xl ring-1 ring-black/20" style={{ x, y, width: SIZE, height: SIZE }}
    >
      <div className="absolute" style={{ ...box, left: SIZE / 2 - 3 - at.x * box.width, top: SIZE / 2 - 3 - at.y * box.height }}>
        <FittedPage page={page} source={source} fitted={fitted} />
        <div className="border-primary absolute border-[1.5px] shadow-[0_0_0_100vmax_rgb(0_0_0/.35)]" style={{ left: frame.left * box.width, top: frame.top * box.height, width: frame.width * box.width, height: frame.height * box.height }} />
      </div>
    </motion.div>,
    document.body,
  )
}

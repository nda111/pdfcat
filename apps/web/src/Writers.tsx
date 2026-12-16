import { Button } from '@corecat/ui/components/button'
import { easeOutSoft, fade, pop } from '@corecat/ui/motion'
import { motion } from 'motion/react'
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { useHeld } from './compact'
import { t } from './i18n'
import { cssFamily, textWidth } from './marks'
import { layoutOf, LEADING, middleOf, PAD, type Size, type TextBox } from './markup'

// (what changes how it looks is pressed while it's written)
const ASIDE = '[data-markup-bar], [data-palette], [role=menu], [role=dialog]'

/** It's done once something else is pressed. (Not by the rest of a double click that opened it.) */
function useLeft(box: RefObject<HTMLElement | null>, onLeft: () => void, aside = '') {
  const latest = useRef(onLeft)
  useEffect(() => { latest.current = onLeft })
  useEffect(() => {
    const from = performance.now()
    const outside = (e: Event) => {
      const target = e.target as Element
      if (performance.now() - from > 250 && !box.current?.contains(target) && !(aside && target.closest?.(aside))) latest.current()
    }
    window.addEventListener('pointerdown', outside, { capture: true })
    return () => window.removeEventListener('pointerdown', outside, { capture: true })
  }, [])
}

/** Keys that end it: what's written stays either way, and can be undone */
const ends = (done: () => void) => (e: React.KeyboardEvent) => {
  if (e.nativeEvent.isComposing || !(e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey)))) return
  e.preventDefault()
  e.stopPropagation()
  done()
}

/** Text written right on the page, in its box, which grows with it; set as it'll be. In a layer as big as the page (its letters are in parts of that). */
export function TextWriter({ markup: m, page, onChange, onDone }: { markup: TextBox; page: Size; onChange: (text: string) => void; onDone: () => void }) {
  const box = useRef<HTMLDivElement>(null), field = useRef<HTMLTextAreaElement>(null), { origin: [x, y], width, height, across } = layoutOf(m, page, textWidth), pt = (n: number) => `${(n / page.width) * 100}cqw`
  // (about its box's middle, as seen from its own corner)
  const [cx, cy] = middleOf(m.box), dx = cx * page.width - x, dy = cy * page.height - y, spin = `translate(${pt(dx)}, ${pt(dy)}) rotate(${m.turned ?? 0}deg) translate(${pt(-dx)}, ${pt(-dy)})`
  useLeft(box, onDone, ASIDE)
  // Put somewhere else in its box, it goes there (as far as its widest line does)
  const now = layoutOf(m, page, textWidth), wide = Math.max(...now.lines.map((l) => textWidth(l, m.size))), at = { align: m.align, x: now.x - { left: 0, center: 0.5, right: 1 }[across] * wide, y: now.top }, before = useRef(at)
  useLayoutEffect(() => {
    const was = before.current
    before.current = at
    if (was.align === at.align || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const px = box.current!.offsetWidth / width
    field.current!.animate([{ transform: `translate(${(was.x - at.x) * px}px, ${(was.y - at.y) * px}px)` }, { transform: 'none' }], { duration: 220, easing: `cubic-bezier(${easeOutSoft})` })
  })
  useLayoutEffect(() => {
    field.current!.focus({ preventScroll: true })
    field.current!.select()
  }, [])
  return (
    <div
      ref={box} data-writer className="pointer-events-auto absolute flex origin-top-left cursor-text flex-col" onPointerDown={(e) => { e.stopPropagation(); if (e.target === box.current) { e.preventDefault(); field.current!.focus() } }} onContextMenuCapture={(e) => e.stopPropagation()}
      style={{
        left: pt(x), top: pt(y), width: pt(width), minHeight: pt(height), transform: `${m.turned ? spin : ''} rotate(${-90 * m.turn}deg)`, background: m.fill ?? 'rgb(255 255 255 / .6)', outline: '1.5px solid var(--primary)',
        justifyContent: { top: 'flex-start', middle: 'center', bottom: 'flex-end' }[m.align.split(' ')[0]!],
      }}
    >
      <textarea
        ref={field} value={m.text} aria-label={t('markup_text')} spellCheck={false} rows={1} onChange={(e) => onChange(e.target.value)} onKeyDown={ends(onDone)}
        className="block w-full resize-none overflow-hidden bg-transparent break-keep [field-sizing:content] [font-kerning:none] [overflow-wrap:anywhere] outline-none select-text"
        style={{ whiteSpace: m.hugs && now.lines.length === m.text.split('\n').length ? 'pre' : 'pre-wrap', color: m.color, opacity: m.opacity, padding: pt(PAD), fontSize: pt(m.size), lineHeight: LEADING, textAlign: across, fontFamily: `"${cssFamily(m.text)}", Arial, sans-serif`, fontVariantLigatures: 'none' }}
      />
    </div>
  )
}

/** Where a note is written, by it */
export function NoteWriter({ text: first, color, isNew, place, onDone }: { text: string; color: string; isNew: boolean; place: { x: number; y: number }; onDone: (text: string) => void }) {
  const [text, setText] = useState(first), box = useRef<HTMLDivElement>(null), width = 260
  useLeft(box, () => onDone(text))
  useHeld(true, () => onDone(text))
  // (it stays where it is on the screen: scrolled away from, it's done)
  const latest = useRef(() => {})
  useEffect(() => { latest.current = () => onDone(text) })
  useEffect(() => {
    const scrolled = (e: Event) => { if (!box.current?.contains(e.target as Node)) latest.current() }
    window.addEventListener('wheel', scrolled, { capture: true, passive: true })
    return () => window.removeEventListener('wheel', scrolled, { capture: true })
  }, [])
  return (
    <motion.div
      ref={box} data-writer role="dialog" aria-label={t('markup_note')} variants={pop} initial="hidden" animate="shown" exit="gone" className="bg-popover fixed z-50 flex flex-col gap-2 rounded-lg border p-2.5 shadow-xl"
      style={{ width, left: Math.max(8, Math.min(innerWidth - width - 8, place.x)), top: Math.max(8, Math.min(innerHeight - 180, place.y)), borderTop: `3px solid ${color}` }}
    >
      <textarea
        autoFocus value={text} aria-label={t('markup_note')} spellCheck={false} placeholder={t('markupNotePlaceholder')} onChange={(e) => setText(e.target.value)} onKeyDown={ends(() => onDone(text))}
        onFocus={(e) => e.target.setSelectionRange(first.length, first.length)} className="max-h-60 min-h-20 resize-none bg-transparent text-sm leading-relaxed outline-none field-sizing-content"
      />
      <motion.div variants={fade} className="flex justify-end gap-2">
        {!isNew && <Button size="xs" variant="ghost" onClick={() => onDone('')}>{t('markupDelete')}</Button>}
        <Button size="xs" onClick={() => onDone(text)}>{t('done')}</Button>
      </motion.div>
    </motion.div>
  )
}

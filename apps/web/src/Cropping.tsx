import { Button } from '@corecat/ui/components/button'
import { Segmented } from '@corecat/ui/components/segmented'
import { SelectionFrame } from '@corecat/ui/components/selection-frame'
import { isTyping } from '@corecat/ui/lib/keys'
import { boxing } from '@corecat/ui/lib/marquee'
import { Files, Frame, Maximize, Proportions, Ruler, Shrink, StickyNote } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { alike, contentOf, fromShown, isWhole, leastOf, shownSize, together, toShown, WHOLE, type Basis } from './crop'
import type { Crop, Page } from './documents'
import { t } from './i18n'
import { isAbort } from './jobs'
import { Loupe, type Looked } from './Loupe'
import { useToolSteps, useUndoKeys } from './tool-steps'
import { getSource } from './pdf/source'

type Props = {
  /** whether pages are being cropped */
  on: boolean
  /** those in the page view */
  pages: Page[]
  onApply: (crops: ReadonlyMap<string, Crop | null>) => void
  onEnd: () => void
}

/**
 * Cropping in the page view: a frame on each page, and the line of choices over them. Nothing is done to the pages until it's
 * applied; then in one step.
 */
export function useCropping({ on, pages, onApply, onEnd }: Props) {
  const [draft, setDraft] = useState<ReadonlyMap<string, Crop | null>>(new Map()) // (pages' ids: as kept, see crop.ts)
  const [scope, setScope] = useState<'all' | 'each'>('all')
  const [basis, setBasis] = useState<Basis>('edges')
  const [skipped, setSkipped] = useState(0)
  const [last, setLast] = useState<string | null>(null) // the page whose frame was changed last
  const [looking, setLooking] = useState<AbortController | null>(null)
  const [looked, setLooked] = useState<(Looked & { page: Page }) | null>(null) // the spot being dragged
  // Frames changed by a button glide to where they're to be; those that follow one that's dragged are there at once
  const [gliding, setGliding] = useState(0)
  useEffect(() => {
    if (!gliding) return
    const timer = setTimeout(() => setGliding(0), 500)
    return () => clearTimeout(timer)
  }, [gliding])
  const [was, setWas] = useState(on)
  if (was !== on) {
    setWas(on)
    setDraft(new Map())
    setSkipped(0)
    setLast(null)
  }
  useEffect(() => { if (!on) looking?.abort() }, [on, looking])

  const steps = useToolSteps(on, { draft, scope, basis, skipped, last }, (to) => {
    setGliding((n) => n + 1)
    setDraft(to.draft)
    setScope(to.scope)
    setBasis(to.basis)
    setSkipped(to.skipped)
    setLast(to.last)
  })
  useUndoKeys(on, (which) => (steps[which](), true))

  const sized = pages.flatMap((page) => {
    const source = getSource(page.sourceId)
    return source ? [{ page, size: shownSize(page, source) }] : []
  })
  const different = sized.some(({ size }) => Math.abs(size.width - sized[0]!.size.width) > 1 || Math.abs(size.height - sized[0]!.size.height) > 1)
  const frameOf = (page: Page) => toShown(draft.has(page.id) ? draft.get(page.id) : page.crop, page.rotation)

  function change(on: Page, frame: Crop, to = scope, by = basis) {
    const from = sized.find(({ page }) => page.id === on.id)?.size
    if (!from) return
    const next = new Map(draft).set(on.id, fromShown(frame, on.rotation))
    let small = 0
    if (to === 'all') for (const { page, size } of sized) {
      if (page.id === on.id) continue
      const there = alike(frame, from, size, by)
      if (there) next.set(page.id, fromShown(there, page.rotation))
      else {
        next.delete(page.id) // (as it is)
        small++
      }
    }
    setDraft(next)
    setSkipped(small)
    setLast(on.id)
  }
  /** Chosen anew, how the others follow: from the page last changed */
  const again = (to: typeof scope, by: Basis) => {
    const page = pages.find((p) => p.id === last)
    if (!page || to !== 'all') return
    setGliding((n) => n + 1)
    change(page, frameOf(page), to, by)
  }

  /** Around what's on the pages: on each, or with the margins all of them have */
  async function trim() {
    const stop = new AbortController()
    setLooking(stop)
    try {
      const found: { page: Page; size: { width: number; height: number }; frame: Crop }[] = []
      for (const { page, size } of sized) {
        const frame = await contentOf(page, getSource(page.sourceId)!, stop.signal)
        if (frame) found.push({ page, size, frame })
      }
      if (!found.length) return
      steps.note('')
      setGliding((n) => n + 1)
      if (scope === 'all') {
        const { size } = found[0]!, frame = together(found, size)
        setDraft(new Map(sized.flatMap(({ page, size: to }) => {
          const there = alike(frame, size, to, 'edges')
          return there ? [[page.id, fromShown(there, page.rotation)] as const] : []
        })))
        setBasis('edges')
        setLast(found[0]!.page.id)
      } else setDraft(new Map([...draft, ...found.map(({ page, frame }) => [page.id, fromShown(frame, page.rotation)] as const)]))
      setSkipped(0)
    } catch (e) {
      if (isAbort(e)) return
      console.error(e)
      toast.error(t('cropFailed'))
    } finally {
      setLooking((now) => (now === stop ? null : now))
    }
  }

  const same = (a?: Crop | null, b?: Crop | null) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
  const changed = new Map([...draft].filter(([id, crop]) => pages.some((p) => p.id === id && !same(p.crop, crop))))
  const apply = () => {
    if (changed.size) onApply(changed)
    onEnd()
  }
  const keys = (e: KeyboardEvent) => {
    const target = e.target as Element
    if (e.defaultPrevented || isTyping(target) || target.closest('[role=dialog], [role=menu]')) return
    if (e.key === 'Enter' && target.closest('button:enabled:focus-visible')) return // (gone to by keyboard: it's pressed)
    const act = { Escape: onEnd, Enter: apply }[e.key]
    if (!act) return
    e.preventDefault()
    e.stopPropagation()
    act()
  }
  const latest = useRef(keys)
  useEffect(() => { latest.current = keys })
  useEffect(() => {
    if (!on) return
    const listen = (e: KeyboardEvent) => { if (!boxing.get()) latest.current(e) } // (while a box is drawn, Escape is the box's)
    window.addEventListener('keydown', listen, { capture: true })
    return () => window.removeEventListener('keydown', listen, { capture: true })
  }, [on])

  // (as it was while the frame is dragged: a line that comes or goes would move the page under the pointer)
  const before = useRef(0), told = looked ? before.current : skipped
  useEffect(() => { if (!looked) before.current = skipped }, [looked, skipped])

  return {
    /** gone to another tool: what's been changed is done, if anything was */
    leave: () => {
      if (!on || !changed.size) return false
      onApply(changed)
      return true
    },
    /** over a page, in a box as big as it's shown */
    frame: (page: Page) => {
      const source = getSource(page.sourceId)
      if (!on || !source) return null
      // (the page itself: it's shown whole here, whatever is cropped off it)
      const own = pages.find((p) => p.id === page.id) ?? page, size = shownSize(page, source), frame = frameOf(own), mm = (pt: number) => String(Math.round((pt / 72) * 25.4))
      const note = t('mm', { w: mm(frame.width * size.width), h: mm(frame.height * size.height) })
      // (slower than other things come in: it's thin lines, over a page that's drawn anew just then)
      return <motion.div key="frame" initial={{ opacity: 0 }} animate={{ opacity: 1, transition: { duration: 0.5, delay: 0.1, ease: 'easeInOut' } }} exit={{ opacity: 0, transition: { duration: 0.22 } }} className="absolute inset-0"><SelectionFrame value={frame} min={leastOf(size)} label={t('cropFrame', { size: note })} note={note} glides={gliding > 0} onDrag={(spot) => setLooked(spot && { ...spot, page })} onChange={(to) => { steps.note(`frame ${own.id}`); change(own, to) }} /></motion.div>
    },
    loupe: <AnimatePresence>{on && looked && <Loupe key="loupe" {...looked} source={getSource(looked.page.sourceId)!} frame={frameOf(looked.page)} />}</AnimatePresence>,
    bar: on && (
      <div
        key="crop" data-crop-bar role="group" aria-label={t('crop')}
        className="bg-card shrink-0 overflow-hidden border-y"
      >
        <div className="flex flex-wrap items-center gap-2 px-3 py-2">
          <Segmented
            label={t('cropTo')} value={scope} options={[{ value: 'all', label: t('cropTogether'), icon: Files }, { value: 'each', label: t('cropEach'), icon: StickyNote }]}
            onChange={(to) => {
              steps.note('')
              setScope(to)
              again(to, basis)
            }}
          />
          {different && scope === 'all' && (
            <Segmented
              label={t('cropBasis')} value={basis} options={[{ value: 'edges', label: t('cropEdges'), icon: Frame }, { value: 'size', label: t('cropSize'), icon: Ruler }, { value: 'parts', label: t('cropParts'), icon: Proportions }]}
              onChange={(by) => {
                steps.note('')
                setBasis(by)
                again(scope, by)
              }}
            />
          )}
          <div className="flex">
            <Button variant="ghost" size="icon-sm" aria-label={t('cropTrim')} title={t('cropTrim')} disabled={!!looking} onClick={() => void trim()}><Shrink /></Button>
            <Button
              variant="ghost" size="icon-sm" aria-label={t('cropWhole')} title={t('cropWhole')} disabled={pages.every((p) => isWhole(frameOf(p)))}
              onClick={() => {
                steps.note('')
                setGliding((n) => n + 1)
                const page = pages.find((p) => p.id === last)
                if (scope === 'each' && page) return change(page, WHOLE)
                setDraft(new Map(pages.map((p) => [p.id, null])))
                setSkipped(0)
              }}
            >
              <Maximize />
            </Button>
          </div>
          <div className="ml-auto flex gap-2">
            <Button variant="outline" size="sm" onClick={onEnd}>{t('cancel')}</Button>
            <Button size="sm" disabled={!changed.size || !!looking} onClick={apply}>{t('cropApply')}</Button>
          </div>
          {told > 0 && <p aria-live="polite" className="text-muted-foreground w-full text-xs break-keep">{t('cropSkipped', { n: String(told) })}</p>}
        </div>
      </div>
    ),
  }
}

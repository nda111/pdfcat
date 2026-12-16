import { Button } from '@corecat/ui/components/button'
import { Select } from '@corecat/ui/components/select'
import { ColorPicker } from '@corecat/ui/components/color-picker'
import { Input } from '@corecat/ui/components/input'
import { NumberInput } from '@corecat/ui/components/number-input'
import { Segmented } from '@corecat/ui/components/segmented'
import { Slider } from '@corecat/ui/components/slider'
import { tryColor } from '@corecat/ui/lib/color'
import { press } from '@corecat/ui/lib/press'
import { fade } from '@corecat/ui/motion'
import { boxing } from '@corecat/ui/lib/marquee'
import { cn } from 'cn'
import { ChevronDown, Grid3x3, ImageUp, Image as ImageIcon, Layers2, ListRestart, Trash2, Type } from 'lucide-react'
import { motion } from 'motion/react'
import { toast } from 'sonner'
import { useEffect, useRef, useState, type ComponentProps, type ComponentType, type PointerEvent, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import type { Page } from './documents'
import { t } from './i18n'
import { FORMATS, labelOf, linesOn, missingIn, NUMBERING, pictureFrom, picturesOn, shownSizeOf, textWidth, urlOf, WATERMARK, type Marks, type Numbering, type Watermark } from './marks'

import { tryTint } from './MarksLayer'
import { getSource } from './pdf/source'

import { changedIn, useToolSteps, useUndoKeys } from './tool-steps'
import { FOCUS_FIELDS } from './compact'

export type MarkKind = 'watermark' | 'numbering'
type Props = { /** what's being put on pages, if anything */ kind: MarkKind | null; /** those in the page view */ pages: Page[]; onApply: (ids: ReadonlySet<string>, marks: Marks) => void; onEnd: () => void }

/** Watermarks and page numbers in the page view: what's chosen is seen on the pages at once, and done to them, in one step, when it's applied */
export function useMarking({ kind, pages, onApply, onEnd }: Props) {
  const [was, setWas] = useState<MarkKind | null>(null), [touched, setTouched] = useState(false)
  const [watermark, setWatermark] = useState<Watermark>(WATERMARK), [numbering, setNumbering] = useState<Numbering>(NUMBERING)
  if (was !== kind) {
    // (as it is on them already, to be changed)
    setWas(kind)
    setTouched(false)
    if (kind === 'watermark') setWatermark(pages.find((p) => p.watermark)?.watermark ?? { ...watermark, text: watermark.text || t('watermarkText') })
    if (kind === 'numbering') setNumbering(pages.find((p) => p.numbering)?.numbering ?? numbering)
  }
  const draft: Marks = kind === 'watermark' ? { watermark: isSomething(watermark) ? watermark : undefined } : kind ? { numbering } : {}
  const ids = new Set(pages.map((p) => p.id)), there = !!kind && pages.some((p) => p[kind])
  const isSame = (marks: Marks) => pages.every((p) => told(p[kind!]) === told(marks[kind!]))
  const apply = (marks = draft) => {
    if (!isSame(marks)) onApply(ids, marks)
    onEnd()
  }
  // (what's chosen can be undone by itself, as long as the tool is there)
  const steps = useToolSteps(!!kind, { watermark, numbering }, (to) => {
    setWatermark(to.watermark)
    setNumbering(to.numbering)
  })
  useUndoKeys(!!kind, (which) => (steps[which](), true))
  const changeWatermark = (to: Watermark) => {
    steps.note(changedIn(watermark, to))
    setTouched(true)
    setWatermark(to)
  }
  useEffect(() => {
    if (!kind) return
    const listen = (e: KeyboardEvent) => {
      // (while a box is drawn, Escape is the box's)
      if (e.key !== 'Escape' || e.defaultPrevented || boxing.get() || (e.target as Element).closest('[role=dialog], [role=menu]')) return
      e.preventDefault()
      e.stopPropagation()
      onEnd()
    }
    window.addEventListener('keydown', listen, { capture: true })
    return () => window.removeEventListener('keydown', listen, { capture: true })
  })
  const stop = useRef<() => void>(undefined)
  useEffect(() => () => stop.current?.(), [])
  /** The watermark dragged: on all the pages at once, only moved until it's let go (repeated, there's more of it to come from the edges) */
  function drag(e: PointerEvent<SVGElement>) {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    const sheet = e.currentTarget.ownerSVGElement!, box = sheet.getBoundingClientRect(), { x: fromX = 0.5, y: fromY = 0.5, tiled } = watermark
    let to = { x: fromX, y: fromY }
    const held = () => document.querySelectorAll<SVGElement>('[data-preview] [data-marks=watermark] [data-moves], [data-watermark-hold] [data-moves]')
    const moves = (dx: number, dy: number) => {
      for (const g of held()) {
        const [w, h] = g.dataset.moves!.split(' ').map(Number)
        g.style.transform = dx || dy ? `translate(${dx * w!}px, ${dy * h!}px)` : ''
      }
    }
    stop.current?.()
    stop.current = press(e, {
      slack: 2,
      start: () => {
        steps.note('')
        setTouched(true)
        for (const g of held()) g.dataset.still = '' // (where the pointer is, at once)
      },
      move: ({ x, y }) => {
        // (close to the middle, in it)
        const near = (part: number, by: number) => { const at = Math.max(0, Math.min(1, part)); return Math.abs(at - 0.5) * by < 7 ? 0.5 : at }
        to = { x: near(fromX + (x - e.clientX) / box.width, box.width), y: near(fromY + (y - e.clientY) / box.height, box.height) }
        sheet.dataset.snap = `${to.x === 0.5 ? 'x' : ''}${to.y === 0.5 ? 'y' : ''}`
        if (tiled) setWatermark((w) => ({ ...w, ...to }))
        else moves(to.x - fromX, to.y - fromY)
      },
      drop: () => {
        flushSync(() => setWatermark((w) => ({ ...w, ...to })))
        moves(0, 0)
      },
      end: () => {
        delete sheet.dataset.snap
        moves(0, 0)
        requestAnimationFrame(() => held().forEach((g) => delete g.dataset.still))
      },
    })
  }
  return {
    /** gone to another tool: what's been chosen is done, if anything was (not what it only started with) */
    leave: () => {
      if (!kind || !touched || (kind === 'watermark' && !isSomething(watermark)) || isSame(draft)) return false
      onApply(ids, draft)
      return true
    },
    /** over a page: what its watermark is dragged by */
    surface: (page: Page) => {
      const source = getSource(page.sourceId)
      if (kind !== 'watermark' || !source || !ids.has(page.id) || !isSomething(watermark)) return null
      const size = shownSizeOf(page, source), line = { stroke: 'var(--primary)', strokeWidth: 1, vectorEffect: 'non-scaling-stroke' as const, className: 'opacity-0 transition-opacity duration-150' }
      const held = watermark.picture ? picturesOn({ watermark }, size) : linesOn({ watermark }, size).map((l) => ({ x: l.x, y: l.y, turn: l.turn, width: textWidth(l.text, l.size, true), height: l.size * 1.1, key: l.key }))
      return (
        <motion.svg key={`watermark ${watermark.tiled}`} data-watermark-hold variants={fade} initial="hidden" animate="shown" exit="gone" viewBox={`0 0 ${size.width} ${size.height}`} className="group/hold pointer-events-none absolute inset-0 size-full">
          <g className="group-data-[snap*=x]/hold:*:opacity-100"><path d={`M${size.width / 2} 0V${size.height}`} {...line} /></g>
          <g className="group-data-[snap*=y]/hold:*:opacity-100"><path d={`M0 ${size.height / 2}H${size.width}`} {...line} /></g>
          <g data-moves={`${size.width} ${size.height}`}>
            {held.map((h, i) => (
              <rect
                key={h.key ?? i} data-hold rx={3} onPointerDown={drag}
                style={{ x: -h.width / 2 - 4, y: -h.height / 2 - 4, width: h.width + 8, height: h.height + 8, transform: `translate(${h.x}px, ${h.y}px) rotate(${h.turn}deg)` }}
                fill="transparent" stroke="var(--primary)" strokeWidth={1} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" className="pointer-events-auto cursor-move morphs touch-none [stroke-opacity:0.35] hover:[stroke-opacity:1]"
              />
            ))}
          </g>
        </motion.svg>
      )
    },
    /** a page as it would be */
    marked: (page: Page): Page => (kind && ids.has(page.id) ? { ...page, ...draft } : page),
    bar: kind && (
      <form
        key={kind} data-mark-bar aria-label={t(kind)}
        className="bg-card shrink-0 overflow-hidden border-y"
        onSubmit={(e) => {
          e.preventDefault()
          apply()
        }}
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2 text-xs">
          {kind === 'watermark' ? <WatermarkFields value={watermark} onChange={changeWatermark} /> : <NumberingFields value={numbering} onChange={(to) => { steps.note(changedIn(numbering, to)); setTouched(true); setNumbering(to) }} />}
          <div className="ml-auto flex gap-2">
            {there && <Button type="button" variant="ghost" size="icon-sm" aria-label={t('markRemove')} title={t('markRemove')} onClick={() => apply({ [kind]: undefined })}><Trash2 /></Button>}
            <Button type="button" variant="outline" size="sm" onClick={onEnd}>{t('cancel')}</Button>
            <Button size="sm" disabled={kind === 'watermark' && !isSomething(watermark)}>{t('cropApply')}</Button>
          </div>
        </div>
      </form>
    ),
  }
}

/** (a picture is told by its address) */
const told = (mark: unknown) => JSON.stringify(mark, (_, v) => (v && typeof v === 'object' && 'blob' in v ? { ...v, blob: urlOf(v) } : v))
const isSomething = (w: Watermark) => !!(w.picture || w.text.trim())

const Field = ({ label, children }: { label: string; children: ReactNode }) => <div className="flex items-center gap-2"><span className="text-muted-foreground whitespace-nowrap">{label}</span>{children}</div>

/** The colour picker, in the app's words */
export const Colors = <T extends string | null>({ label = t('markColor'), ...props }: Omit<ComponentProps<typeof ColorPicker<T>>, 'label' | 'text'> & { label?: string }) => (
  <ColorPicker<T> {...props} label={label} text={{ custom: t('markCustom'), back: t('colorBack'), hue: t('colorHue'), saturation: t('colorSaturation'), brightness: t('colorBrightness') }} />
)

function Toggle({ label, on, icon: Icon, onChange }: { label: string; on: boolean; icon: ComponentType<{ className?: string }>; onChange: (on: boolean) => void }) {
  return <Button type="button" variant="ghost" size="icon-sm" aria-pressed={on} aria-label={label} title={label} className={cn(on && 'bg-selected text-primary hover:bg-selected hover:text-primary')} onClick={() => onChange(!on)}><Icon /></Button>
}

/** (`plain`: text only) */
export function WatermarkFields({ value, plain, onChange }: { plain?: boolean; value: Watermark; onChange: (value: Watermark) => void }) {
  const [missing, setMissing] = useState('')
  useEffect(() => {
    let gone = false
    missingIn(value.text, true).then((m) => { if (!gone) setMissing(m) }, console.error)
    return () => { gone = true }
  }, [value.text])
  const number = (key: 'size' | 'opacity' | 'angle', label: string, min: number, max: number, step: number, times: number) => (
    <Field label={label}><Slider label={label} min={min} max={max} step={step} value={Math.round(value[key] * times)} onChange={(v) => onChange({ ...value, [key]: v / times })} className="w-20" /></Field>
  )
  const file = useRef<HTMLInputElement>(null), [image, setImage] = useState(!!value.picture)
  const choose = async (chosen: File | undefined) => {
    if (!chosen) return
    try {
      onChange({ ...value, picture: await pictureFrom(chosen) })
    } catch (e) {
      console.error(e)
      toast.error(t('watermarkImageFailed', { name: chosen.name }))
    }
  }
  return (
    <>
      {!plain && <Segmented
        label={t('watermark')} value={image ? 'image' : 'text'} options={[{ value: 'text', label: t('watermarkAsText'), icon: Type }, { value: 'image', label: t('watermarkAsImage'), icon: ImageIcon }]}
        onChange={(to) => {
          setImage(to === 'image')
          if (to === 'text') onChange({ ...value, picture: undefined })
          else file.current!.click()
        }}
      />}
      <input
        ref={file} type="file" hidden data-watermark-file accept="image/png,image/jpeg,image/svg+xml,image/webp,image/gif,image/bmp,image/avif"
        onChange={(e) => {
          void choose(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      {image ? (
        <Button type="button" variant="outline" size="sm" className="max-w-56 min-w-32 flex-1 justify-start" onClick={() => file.current!.click()}>
          {value.picture ? <img src={urlOf(value.picture)} alt="" className="size-5 object-contain" /> : <ImageUp />} <span className="truncate">{value.picture?.name ?? t('watermarkChoose')}</span>
        </Button>
      ) : (
      <Input autoFocus={FOCUS_FIELDS} aria-label={t('watermark')} value={value.text} maxLength={120} onFocus={(e) => e.target.select()} onChange={(e) => onChange({ ...value, text: e.target.value })} className="h-8 min-w-40 flex-1" />
      )}
      {image
        ? <Colors key="tint" value={value.tint ?? null} preset={{ color: null, label: t('colorOriginal') }} onChange={(tint) => onChange({ ...value, tint: tint ?? undefined })} onLive={(color) => tryTint(MARK, color)} />
        : <Colors key="color" value={value.color} preset={{ color: WATERMARK.color, label: t('colorDefault') }} onChange={(color) => onChange({ ...value, color })} onLive={(color) => tryColor(`${MARK} [data-inked]`, color)} />}
      {number('size', t('markSize'), 10, 100, 5, 100)}
      {number('opacity', t('markOpacity'), 5, 100, 5, 100)}
      {number('angle', t('markAngle'), -90, 90, 15, 1)}
      <div className="flex">
        <Toggle label={t('markTiled')} on={value.tiled} icon={Grid3x3} onChange={(tiled) => onChange({ ...value, tiled })} />
        <Toggle label={t('markUnder')} on={value.under} icon={Layers2} onChange={(under) => onChange({ ...value, under })} />
        <Button type="button" variant="ghost" size="icon-sm" aria-label={t('markReset')} title={t('markReset')} disabled={(Object.keys(PLACE) as (keyof typeof PLACE)[]).every((key) => (value[key] ?? 0.5) === PLACE[key])} onClick={() => onChange({ ...value, ...PLACE })}><ListRestart /></Button>
      </div>
      {missing && !image && <p role="alert" className="text-destructive w-full">{t('markMissing', { letters: missing })}</p>}
    </>
  )
}

// (how it is to begin with, whatever it says and whichever colour it has)
const PLACE = { size: WATERMARK.size, opacity: WATERMARK.opacity, angle: WATERMARK.angle, x: 0.5, y: 0.5 }
const MARK = '[data-preview] [data-marks=watermark]'

const PLACES = ['top left', 'top center', 'top right', 'bottom left', 'bottom center', 'bottom right'] as const

export function NumberingFields({ value, onChange }: { value: Numbering; onChange: (value: Numbering) => void }) {
  return (
    <>
      {/* a small page, with a spot at each place there is */}
      <div role="radiogroup" aria-label={t('numberPlace')} className="bg-background grid h-11 w-16 shrink-0 grid-cols-3 content-between rounded-sm border p-1">
        {PLACES.map((at) => (
          <button
            key={at} type="button" role="radio" aria-checked={value.at === at} aria-label={t(at)} title={t(at)} onClick={() => onChange({ ...value, at })}
            className="group/spot grid h-4 place-items-center rounded-xs outline-none"
          >
            <span className={cn('h-1 w-2.5 rounded-full transition-colors duration-200', value.at === at ? 'bg-primary' : 'bg-muted-foreground/35 group-hover/spot:bg-primary/60')} />
          </button>
        ))}
      </div>
      <Select label={t('format')} value={value.format} options={FORMATS.map((f) => ({ value: f, label: labelOf(f, { n: 1, of: 12 }) }))} onChange={(format) => onChange({ ...value, format })} className="h-8 text-sm" />
      <Field label={t('numberStart')}>
        <NumberInput label={t('numberStart')} min={0} max={99999} value={value.start} className="h-8 w-20" onChange={(start) => { if (Number.isInteger(start)) onChange({ ...value, start }) }} />
      </Field>
      <Field label={t('markSize')}><Slider label={t('markSize')} min={6} max={24} value={value.size} onChange={(size) => onChange({ ...value, size })} className="w-20" /></Field>
      <Field label={t('numberMargin')}><Slider label={t('numberMargin')} min={10} max={100} value={value.margin ?? NUMBERING.margin!} onChange={(margin) => onChange({ ...value, margin })} className="w-20" /></Field>
      <Colors value={value.color} preset={{ color: NUMBERING.color, label: t('colorDefault') }} onChange={(color) => onChange({ ...value, color })} onLive={(color) => tryColor('[data-preview] [data-marks=numbering] [data-inked]', color)} />
      <Button type="button" variant="ghost" size="icon-sm" aria-label={t('markReset')} title={t('markReset')} disabled={!changedIn({ ...NUMBERING, ...value }, NUMBERING)} onClick={() => onChange(NUMBERING)}><ListRestart /></Button>
    </>
  )
}

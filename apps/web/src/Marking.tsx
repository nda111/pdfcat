import { Button } from '@pdfcat/ui/components/button'
import { ChoiceMenu } from '@pdfcat/ui/components/choice-menu'
import { Input } from '@pdfcat/ui/components/input'
import { Slider } from '@pdfcat/ui/components/slider'
import { transitions } from '@pdfcat/ui/motion'
import { cn } from 'cn'
import { ChevronDown, Grid3x3, Layers2, Trash2 } from 'lucide-react'
import { motion } from 'motion/react'
import { useEffect, useState, type ComponentType, type ReactNode } from 'react'
import type { Page } from './documents'
import { t } from './i18n'
import { FORMATS, labelOf, missingIn, NUMBERING, WATERMARK, type Marks, type Numbering, type Watermark } from './marks'

export type MarkKind = 'watermark' | 'numbering'
type Props = { /** what's being put on pages, if anything */ kind: MarkKind | null; /** those in the page view */ pages: Page[]; onApply: (ids: ReadonlySet<string>, marks: Marks) => void; onEnd: () => void }

/** Watermarks and page numbers in the page view: what's chosen is seen on the pages at once, and done to them, in one step, when it's applied */
export function useMarking({ kind, pages, onApply, onEnd }: Props) {
  const [was, setWas] = useState<MarkKind | null>(null)
  const [watermark, setWatermark] = useState<Watermark>(WATERMARK), [numbering, setNumbering] = useState<Numbering>(NUMBERING)
  if (was !== kind) {
    // (as it is on them already, to be changed)
    setWas(kind)
    if (kind === 'watermark') setWatermark(pages.find((p) => p.watermark)?.watermark ?? { ...watermark, text: watermark.text || t('watermarkText') })
    if (kind === 'numbering') setNumbering(pages.find((p) => p.numbering)?.numbering ?? numbering)
  }
  const draft: Marks = kind === 'watermark' ? { watermark: watermark.text.trim() ? watermark : undefined } : kind ? { numbering } : {}
  const ids = new Set(pages.map((p) => p.id)), there = !!kind && pages.some((p) => p[kind])
  const apply = (marks = draft) => {
    const same = pages.every((p) => JSON.stringify(p[kind!]) === JSON.stringify(marks[kind!]))
    if (!same) onApply(ids, marks)
    onEnd()
  }
  useEffect(() => {
    if (!kind) return
    const listen = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || (e.target as Element).closest('[role=dialog], [role=menu]')) return
      e.preventDefault()
      e.stopPropagation()
      onEnd()
    }
    window.addEventListener('keydown', listen, { capture: true })
    return () => window.removeEventListener('keydown', listen, { capture: true })
  })
  return {
    /** a page as it would be */
    marked: (page: Page): Page => (kind && ids.has(page.id) ? { ...page, ...draft } : page),
    bar: kind && (
      <motion.form
        key={kind} data-mark-bar aria-label={t(kind)} initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={transitions.base}
        className="bg-card shrink-0 overflow-hidden border-y"
        onSubmit={(e) => {
          e.preventDefault()
          apply()
        }}
      >
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2 text-xs">
          {kind === 'watermark' ? <WatermarkFields value={watermark} onChange={setWatermark} /> : <NumberingFields value={numbering} onChange={setNumbering} />}
          <div className="ml-auto flex gap-2">
            {there && <Button type="button" variant="ghost" size="icon-sm" aria-label={t('markRemove')} title={t('markRemove')} onClick={() => apply({ [kind]: undefined })}><Trash2 /></Button>}
            <Button type="button" variant="outline" size="sm" onClick={onEnd}>{t('cancel')}</Button>
            <Button size="sm" disabled={kind === 'watermark' && !watermark.text.trim()}>{t('cropApply')}</Button>
          </div>
          <p className="text-muted-foreground w-full break-keep">{t(kind === 'watermark' ? 'watermarkHint' : 'numberingHint')}</p>
        </div>
      </motion.form>
    ),
  }
}

const Field = ({ label, children }: { label: string; children: ReactNode }) => <div className="flex items-center gap-2"><span className="text-muted-foreground whitespace-nowrap">{label}</span>{children}</div>

const COLORS = ['#c0322b', '#2459a8', '#777777', '#333333']
function Colors({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  return (
    <div role="radiogroup" aria-label={t('markColor')} className="flex items-center gap-1.5">
      {COLORS.map((color) => (
        <button
          key={color} type="button" role="radio" aria-checked={color === value} aria-label={color} onClick={() => onChange(color)} style={{ background: color }}
          className={cn('ring-offset-card ease-out-soft size-4 rounded-full ring-offset-2 transition-[box-shadow,scale] duration-200 outline-none hover:scale-115 focus-visible:ring-2', color === value && 'ring-primary ring-2')}
        />
      ))}
    </div>
  )
}

function Toggle({ label, on, icon: Icon, onChange }: { label: string; on: boolean; icon: ComponentType<{ className?: string }>; onChange: (on: boolean) => void }) {
  return <Button type="button" variant="ghost" size="icon-sm" aria-pressed={on} aria-label={label} title={label} className={cn(on && 'bg-selected text-primary hover:bg-selected hover:text-primary')} onClick={() => onChange(!on)}><Icon /></Button>
}

function WatermarkFields({ value, onChange }: { value: Watermark; onChange: (value: Watermark) => void }) {
  const [missing, setMissing] = useState('')
  useEffect(() => {
    let gone = false
    missingIn(value.text, true).then((m) => { if (!gone) setMissing(m) }, console.error)
    return () => { gone = true }
  }, [value.text])
  const number = (key: 'size' | 'opacity' | 'angle', label: string, min: number, max: number, step: number, times: number) => (
    <Field label={label}><Slider label={label} min={min} max={max} step={step} value={Math.round(value[key] * times)} onChange={(v) => onChange({ ...value, [key]: v / times })} className="w-20" /></Field>
  )
  return (
    <>
      <Input autoFocus aria-label={t('watermark')} value={value.text} maxLength={120} onFocus={(e) => e.target.select()} onChange={(e) => onChange({ ...value, text: e.target.value })} className="h-8 min-w-40 flex-1" />
      <Colors value={value.color} onChange={(color) => onChange({ ...value, color })} />
      {number('size', t('markSize'), 10, 100, 5, 100)}
      {number('opacity', t('markOpacity'), 5, 100, 5, 100)}
      {number('angle', t('markAngle'), -90, 90, 15, 1)}
      <div className="flex">
        <Toggle label={t('markTiled')} on={value.tiled} icon={Grid3x3} onChange={(tiled) => onChange({ ...value, tiled })} />
        <Toggle label={t('markUnder')} on={value.under} icon={Layers2} onChange={(under) => onChange({ ...value, under })} />
      </div>
      {missing && <p role="alert" className="text-destructive w-full">{t('markMissing', { letters: missing })}</p>}
    </>
  )
}

const PLACES = ['top left', 'top center', 'top right', 'bottom left', 'bottom center', 'bottom right'] as const

function NumberingFields({ value, onChange }: { value: Numbering; onChange: (value: Numbering) => void }) {
  return (
    <>
      {/* a small page, with a spot at each place there is */}
      <div role="radiogroup" aria-label={t('numberPlace')} className="bg-background grid h-11 w-16 shrink-0 grid-cols-3 content-between rounded-sm border p-1">
        {PLACES.map((at) => (
          <button
            key={at} type="button" role="radio" aria-checked={value.at === at} aria-label={t(at)} title={t(at)} onClick={() => onChange({ ...value, at })}
            className="group/spot grid h-4 place-items-center rounded-xs outline-none focus-visible:ring-2"
          >
            <span className={cn('h-1 w-2.5 rounded-full transition-colors duration-200', value.at === at ? 'bg-primary' : 'bg-muted-foreground/35 group-hover/spot:bg-primary/60')} />
          </button>
        ))}
      </div>
      <ChoiceMenu label={t('format')} value={value.format} options={FORMATS.map((f) => ({ value: f, label: labelOf(f, { n: 1, of: 12 }) }))} onChange={(format) => onChange({ ...value, format })}>
        <Button type="button" variant="outline" size="sm" aria-label={t('format')}>{labelOf(value.format, { n: 1, of: 12 })} <ChevronDown /></Button>
      </ChoiceMenu>
      <Field label={t('numberStart')}>
        <Input
          aria-label={t('numberStart')} type="number" min={0} max={99999} value={value.start} className="h-8 w-18"
          onChange={(e) => { const n = e.target.valueAsNumber; if (Number.isInteger(n) && n >= 0 && n < 100_000) onChange({ ...value, start: n }) }}
        />
      </Field>
      <Field label={t('markSize')}><Slider label={t('markSize')} min={6} max={24} value={value.size} onChange={(size) => onChange({ ...value, size })} className="w-20" /></Field>
      <Colors value={value.color} onChange={(color) => onChange({ ...value, color })} />
    </>
  )
}

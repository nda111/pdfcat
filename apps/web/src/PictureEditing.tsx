// A picture placed in Markup, changed (picture-edit.ts): as it's drawn on the page, the Adjust panel for its colours, and the dialog
// that crops it and cuts it to a shape
import { Button } from '@corecat/ui/components/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@corecat/ui/components/dialog'
import { NumberInput } from '@corecat/ui/components/number-input'
import { Segmented } from '@corecat/ui/components/segmented'
import { Slider } from '@corecat/ui/components/slider'
import { cn } from 'cn'
import { Crop, RotateCcw, SlidersHorizontal } from 'lucide-react'
import { Popover } from 'radix-ui'
import { useEffect, useId, useRef, useState, type ComponentType, type PointerEvent as ReactPointer } from 'react'
import { t } from './i18n'
import { urlOf } from './marks'
import type { Box, Markup, Point } from './markup'
import { CLIPS, clipPathOf, curveOf, filterParts, LIMITS, STRAIGHT, WHOLE, type Clip, type PictureEdit } from './picture-edit'

type PictureMarkup = Extract<Markup, { kind: 'picture' }>

/** The picture as it's changed, in its box upright (`x`, `y`, `wide`, `high`), turned by `transform` */
export function Edited({ m, x, y, wide, high, transform }: { m: PictureMarkup; x: number; y: number; wide: number; high: number; transform?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, ''), e = m.edit!, crop = e.crop ?? WHOLE, { hue, table } = filterParts(e), outline = clipPathOf(e.clip, wide, high)
  const W = wide / crop.width, H = high / crop.height
  return (
    <g transform={transform} data-edited>
      <svg x={x} y={y} width={wide} height={high} viewBox={`0 0 ${wide} ${high}`} preserveAspectRatio="none" overflow="hidden">
        <defs>
          {(hue || table) && (
            <filter id={`f${id}`} x={0} y={0} width={1} height={1} colorInterpolationFilters="sRGB">
              {hue && <feColorMatrix type="hueRotate" values={hue} />}
              {table && <feComponentTransfer><feFuncR type="table" tableValues={table} /><feFuncG type="table" tableValues={table} /><feFuncB type="table" tableValues={table} /></feComponentTransfer>}
            </filter>
          )}
          {outline && <clipPath id={`c${id}`}><path d={outline} /></clipPath>}
        </defs>
        <g clipPath={outline ? `url(#c${id})` : undefined}>
          <image href={urlOf(m.picture)} x={-crop.left * W} y={-crop.top * H} width={W} height={H} preserveAspectRatio="none" filter={hue || table ? `url(#f${id})` : undefined} />
        </g>
      </svg>
    </g>
  )
}

/** A shape it can be cut to, as its sign */
const clipIcon = (clip: Clip): ComponentType<{ className?: string }> =>
  function ClipIcon({ className }: { className?: string }) {
    return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" aria-hidden className={className}><path transform="translate(3 4)" d={clipPathOf(clip, 18, 16) ?? 'M0 0H18V16H0Z'} /></svg>
  }
const CLIP_ICONS = Object.fromEntries(CLIPS.map((c) => [c, clipIcon(c)])) as Record<Clip, ComponentType<{ className?: string }>>
export const clipLabel = (clip: Clip) => t(clip === 'rect' ? 'clipNone' : (`shape_${clip}` as 'shape_rect'))

type Change = (edit: PictureEdit, slowly: boolean) => void

/** Its colours: brightness, contrast, hue and gamma, each by a slider and typed in, back as it was by itself; and a tone curve */
export function AdjustMenu({ edit = {}, onChange }: { edit?: PictureEdit; onChange: Change }) {
  const row = (key: keyof typeof LIMITS, label: string, step: number, plain: number) => {
    const [min, max] = LIMITS[key], value = edit[key] ?? plain
    return (
      <div key={key} className="grid grid-cols-[5.5rem_1fr_4.5rem_auto] items-center gap-2" data-adjust={key}>
        <span className="text-xs">{label}</span>
        <Slider label={label} min={min} max={max} step={step} value={value} onChange={(v) => onChange({ ...edit, [key]: v }, true)} className="w-full" />
        <NumberInput label={label} min={min} max={max} step={step} value={value} onChange={(v) => onChange({ ...edit, [key]: v }, false)} className="w-full" />
        <Button type="button" variant="ghost" size="icon-xs" aria-label={t('adjustReset', { what: label })} title={t('adjustReset', { what: label })} disabled={value === plain} onClick={() => onChange({ ...edit, [key]: undefined }, false)}><RotateCcw /></Button>
      </div>
    )
  }
  return (
    <Popover.Root>
      <Popover.Trigger asChild><Button type="button" variant="ghost" size="icon-sm" aria-label={t('adjust')} title={t('adjust')}><SlidersHorizontal /></Button></Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          role="dialog" aria-label={t('adjust')} data-adjust-panel sideOffset={6} collisionPadding={8} onOpenAutoFocus={(e) => e.preventDefault()}
          className="bg-popover data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 z-50 flex w-[22rem] max-w-[calc(100vw-1rem)] origin-(--radix-popover-content-transform-origin) flex-col gap-2 rounded-lg border p-3 shadow-md"
        >
          {row('brightness', t('adjustBrightness'), 1, 0)}
          {row('contrast', t('adjustContrast'), 1, 0)}
          {row('hue', t('adjustHue'), 1, 0)}
          {row('gamma', t('adjustGamma'), 0.05, 1)}
          <div className="flex items-start gap-3 border-t pt-2">
            <ToneCurve points={edit.curve ?? STRAIGHT} onChange={(curve, slowly) => onChange({ ...edit, curve }, slowly)} />
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <p className="text-muted-foreground text-xs">{t('adjustCurveText')}</p>
              <Button type="button" variant="ghost" size="sm" disabled={!edit.curve} onClick={() => onChange({ ...edit, curve: undefined }, false)}><RotateCcw />{t('adjustCurveReset')}</Button>
              <Button type="button" variant="outline" size="sm" onClick={() => onChange({ crop: edit.crop, clip: edit.clip }, false)}>{t('adjustResetAll')}</Button>
            </div>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

/**
 * How light each lightness comes out, by points on a graph: dragged; a click where there's none puts one there (and it's dragged on);
 * double-clicked, or Delete, one goes (not the ends, which only go up and down). The arrow keys move the one that has the focus.
 */
const SIDE = 132, PAD = 6
function ToneCurve({ points, onChange }: { points: Point[]; onChange: (points: Point[], slowly: boolean) => void }) {
  const box = useRef<SVGSVGElement>(null), [held, setHeld] = useState<number | null>(null), [focus, setFocus] = useState<number | null>(null)
  const sorted = [...points].sort((a, b) => a[0] - b[0]), inner = SIDE - 2 * PAD
  const toPx = ([x, y]: Point) => [PAD + x * inner, PAD + (1 - y) * inner] as const
  const fromEvent = (e: { clientX: number; clientY: number }): Point => {
    const r = box.current!.getBoundingClientRect()
    return [Math.max(0, Math.min(1, (e.clientX - r.left - PAD) / inner)), Math.max(0, Math.min(1, 1 - (e.clientY - r.top - PAD) / inner))]
  }
  const placed = (all: Point[], i: number, [x, y]: Point): Point[] => {
    const last = all.length - 1, lo = i === 0 ? 0 : all[i - 1]![0] + 0.02, hi = i === last ? 1 : all[i + 1]![0] - 0.02
    return all.map((p, k) => (k === i ? [i === 0 ? 0 : i === last ? 1 : Math.max(lo, Math.min(hi, x)), y] : p))
  }
  const line = curveOf(sorted), steps = Array.from({ length: 65 }, (_, i) => toPx([i / 64, line(i / 64)]))
  const down = (e: ReactPointer<SVGSVGElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    const at = fromEvent(e)
    let i = sorted.findIndex((p) => Math.hypot((p[0] - at[0]) * inner, (p[1] - at[1]) * inner) < 9)
    let now = sorted
    if (i < 0) {
      // (a new one, between the two either side of it)
      if (at[0] <= 0.02 || at[0] >= 0.98) return
      now = [...sorted, at].sort((a, b) => a[0] - b[0])
      i = now.indexOf(at)
      onChange(now, true)
    }
    e.currentTarget.setPointerCapture(e.pointerId)
    setHeld(i)
    setFocus(i)
    const move = (m: PointerEvent) => { now = placed(now, i, fromEvent(m)); onChange(now, true) }
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); setHeld(null) }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  const remove = (i: number) => { if (i > 0 && i < sorted.length - 1) { onChange(sorted.filter((_, k) => k !== i), false); setFocus(null) } }
  return (
    <svg
      ref={box} width={SIDE} height={SIDE} role="group" aria-label={t('adjustCurve')} data-tone-curve className="bg-muted/40 shrink-0 touch-none rounded-md border" onPointerDown={down}
      onDoubleClick={(e) => { const at = fromEvent(e); remove(sorted.findIndex((p) => Math.hypot((p[0] - at[0]) * inner, (p[1] - at[1]) * inner) < 9)) }}
    >
      {[0.25, 0.5, 0.75].map((g) => <g key={g} stroke="currentColor" strokeOpacity={0.12}><line x1={PAD + g * inner} x2={PAD + g * inner} y1={PAD} y2={SIDE - PAD} /><line y1={PAD + g * inner} y2={PAD + g * inner} x1={PAD} x2={SIDE - PAD} /></g>)}
      <line x1={PAD} y1={SIDE - PAD} x2={SIDE - PAD} y2={PAD} stroke="currentColor" strokeOpacity={0.25} strokeDasharray="3 3" />
      <path d={`M${steps.map((p) => p.join(' ')).join('L')}`} fill="none" stroke="var(--primary)" strokeWidth={1.75} />
      {sorted.map((p, i) => {
        const [cx, cy] = toPx(p)
        return (
          <circle
            key={i} cx={cx} cy={cy} r={held === i ? 5.5 : 4.5} tabIndex={0} role="slider" aria-label={t('adjustCurvePoint', { n: String(i + 1) })} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p[1] * 100)} data-curve-point={i}
            className={cn('fill-background stroke-primary cursor-grab outline-none', focus === i && 'stroke-[3]')} strokeWidth={2} onFocus={() => setFocus(i)} onBlur={() => setFocus(null)}
            onKeyDown={(e) => {
              const by = e.shiftKey ? 0.1 : 0.01, d = { ArrowUp: [0, by], ArrowDown: [0, -by], ArrowLeft: [-by, 0], ArrowRight: [by, 0] }[e.key]
              if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); return remove(i) }
              if (!d) return
              e.preventDefault()
              e.stopPropagation()
              onChange(placed(sorted, i, [p[0] + d[0]!, Math.max(0, Math.min(1, p[1] + d[1]!))]), true)
            }}
          />
        )
      })}
    </svg>
  )
}

/** The Crop button, and its dialog: the picture upright and whole, the part kept in a frame with handles, and the shape it's cut to */
export function CropButton({ m, onApply }: { m: PictureMarkup; onApply: (crop: Box, clip: Clip) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button type="button" variant="ghost" size="icon-sm" aria-label={t('picCrop')} title={t('picCrop')} onClick={() => setOpen(true)}><Crop /></Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent aria-describedby={undefined} className="sm:max-w-xl" data-crop-dialog>
          <DialogHeader><DialogTitle>{t('picCrop')}</DialogTitle></DialogHeader>
          {open && <Cropping m={m} onCancel={() => setOpen(false)} onApply={(crop, clip) => { setOpen(false); onApply(crop, clip) }} />}
        </DialogContent>
      </Dialog>
    </>
  )
}

type Grab = 'move' | `${'' | 'n' | 's'}${'' | 'w' | 'e'}`
const HANDLES: Grab[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
const LEAST = 0.03

function Cropping({ m, onCancel, onApply }: { m: PictureMarkup; onCancel: () => void; onApply: (crop: Box, clip: Clip) => void }) {
  const [crop, setCrop] = useState<Box>(m.edit?.crop ?? WHOLE), [clip, setClip] = useState<Clip>(m.edit?.clip ?? 'rect')
  const room = useRef<HTMLDivElement>(null), [width, setWidth] = useState(480)
  useEffect(() => {
    const watch = new ResizeObserver(([e]) => setWidth(e!.contentRect.width))
    watch.observe(room.current!)
    return () => watch.disconnect()
  }, [])
  // (as big as fits: as wide as the dialog, and no higher than most of the window)
  const ratio = m.picture.width / m.picture.height, high = Math.min(width / ratio, Math.max(160, window.innerHeight * 0.55)), wide = high * ratio
  const px = { x: crop.left * wide, y: crop.top * high, w: crop.width * wide, h: crop.height * high }
  const grab = (e: ReactPointer, how: Grab) => {
    e.preventDefault()
    e.stopPropagation()
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    const from = crop, x0 = e.clientX, y0 = e.clientY, keep = (from.width * m.picture.width) / (from.height * m.picture.height)
    const move = (p: PointerEvent) => {
      const dx = (p.clientX - x0) / wide, dy = (p.clientY - y0) / high
      if (how === 'move') return setCrop({ ...from, left: Math.max(0, Math.min(1 - from.width, from.left + dx)), top: Math.max(0, Math.min(1 - from.height, from.top + dy)) })
      let l = from.left, t = from.top, r = from.left + from.width, b = from.top + from.height
      if (how.includes('w')) l = Math.max(0, Math.min(r - LEAST, l + dx))
      if (how.includes('e')) r = Math.min(1, Math.max(l + LEAST, r + dx))
      if (how.includes('n')) t = Math.max(0, Math.min(b - LEAST, t + dy))
      if (how.includes('s')) b = Math.min(1, Math.max(t + LEAST, b + dy))
      // (with Shift held, as wide for its height as it was: from the corner or side opposite the one held)
      if (p.shiftKey) {
        const across = how.includes('w') || how.includes('e'), down = how.includes('n') || how.includes('s')
        let w = r - l, h = b - t
        if (across && (!down || (w * m.picture.width) / (h * m.picture.height) > keep)) h = (w * m.picture.width) / keep / m.picture.height
        else w = (h * m.picture.height * keep) / m.picture.width
        if (how.includes('n')) t = b - h; else b = t + h
        if (how.includes('w')) l = r - w; else r = l + w
        if (l < 0 || t < 0 || r > 1 || b > 1) return
      }
      setCrop({ left: l, top: t, width: r - l, height: b - t })
    }
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  const at = (h: Grab): [number, number] => [h.includes('w') ? px.x : h.includes('e') ? px.x + px.w : px.x + px.w / 2, h.includes('n') ? px.y : h.includes('s') ? px.y + px.h : px.y + px.h / 2]
  const outline = clipPathOf(clip, px.w, px.h)
  return (
    <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); onApply(crop, clip) }}>
      <div ref={room} className="flex w-full justify-center">
        <div className="relative touch-none select-none" style={{ width: wide, height: high }} data-crop-area>
          <img src={urlOf(m.picture)} alt="" draggable={false} className="absolute inset-0 size-full" />
          <svg className="absolute inset-0 size-full overflow-visible" viewBox={`0 0 ${wide} ${high}`}>
            <path d={`M0 0H${wide}V${high}H0Z M${px.x} ${px.y}h${px.w}v${px.h}h${-px.w}Z`} fillRule="evenodd" fill="black" fillOpacity={0.5} />
            {outline && <path transform={`translate(${px.x} ${px.y})`} d={`M0 0H${px.w}V${px.h}H0Z ${outline}`} fillRule="evenodd" fill="black" fillOpacity={0.3} />}
            <rect x={px.x} y={px.y} width={px.w} height={px.h} fill="transparent" stroke="white" strokeWidth={1.5} className="cursor-move" data-crop-frame onPointerDown={(e) => grab(e, 'move')} />
            {outline && <path transform={`translate(${px.x} ${px.y})`} d={outline} fill="none" stroke="white" strokeDasharray="4 3" pointerEvents="none" />}
            {HANDLES.map((h) => { const [x, y] = at(h); return <rect key={h} data-crop-handle={h} x={x - 6} y={y - 6} width={12} height={12} rx={2} fill="white" stroke="black" strokeOpacity={0.5} className="touch-none" style={{ cursor: `${h}-resize` }} onPointerDown={(e) => grab(e, h)} /> })}
          </svg>
        </div>
      </div>
      <p className="text-muted-foreground text-xs">{t('picCropText')}</p>
      <Segmented label={t('picCropShape')} value={clip} onChange={setClip} className="self-start" options={CLIPS.map((c) => ({ value: c, label: clipLabel(c), icon: CLIP_ICONS[c] }))} />
      <DialogFooter>
        <Button type="button" variant="ghost" className="sm:mr-auto" onClick={() => { setCrop(WHOLE); setClip('rect') }}>{t('picCropWhole')}</Button>
        <Button type="button" variant="outline" onClick={onCancel}>{t('cancel')}</Button>
        <Button type="submit">{t('picCropApply')}</Button>
      </DialogFooter>
    </form>
  )
}

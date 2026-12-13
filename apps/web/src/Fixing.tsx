import { Button } from '@corecat/ui/components/button'
import { Checkbox } from '@corecat/ui/components/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@corecat/ui/components/dialog'
import { NumberInput } from '@corecat/ui/components/number-input'
import { Radio } from '@corecat/ui/components/radio'
import { Slider } from '@corecat/ui/components/slider'
import { Spinner } from '@corecat/ui/components/spinner'
import { easeOutSoft } from '@corecat/ui/motion'
import { cn } from 'cn'
import { ChevronLeft, ChevronRight, RotateCcw, RotateCw } from 'lucide-react'
import { animate } from 'motion/react'
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import type { Fixed, OpenDocument, Page } from './documents'
import { drawnOf, isScan, lookOf, partsOf, plansFor, sheetOf, toned, unfixed, type Plan, type Tone } from './fixing'
import { t, type TextKey } from './i18n'
import { isAbort } from './jobs'
import { getSource } from './pdf/source'

type Turned = { turn: number; angle: number }
/** What's asked for: what's found out to be right for each page (`set`: but for those, by hand), or the same for all */
export type Fixing = { pages: Page[] } & ({ tone?: Tone; straight: boolean; set: ReadonlyMap<string, Turned> } | { plan: Plan })
type Props = { how: 'scan' | 'tilt'; doc: OpenDocument; picked: ReadonlySet<string>; /** the page that's looked at */ at?: string; onDo: (what: Fixing) => void; onClose: () => void }

export function FixDialog({ asked, onClose, onDo }: { asked: Omit<Props, 'onDo' | 'onClose'> | null; onDo: Props['onDo']; onClose: () => void }) {
  const [last, setLast] = useState(asked), [which, setWhich] = useState(0)
  if (asked && (asked.how !== last?.how || asked.doc !== last.doc || asked.picked !== last.picked)) { setLast(asked); setWhich(which + 1) }
  const it = asked ?? last
  return (
    <Dialog open={!!asked} onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent showCloseButton={false} className="sm:max-w-3xl">
        {it && <DialogHeader><DialogTitle className="leading-snug">{t(it.how === 'scan' ? 'scanFix' : 'tilt')}</DialogTitle><DialogDescription className="sr-only">{t(it.how === 'scan' ? 'scanFixText' : 'tiltText')}</DialogDescription></DialogHeader>}
        {it && <Form key={which} {...it} onDo={onDo} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

const SIZES: { value: Fixed['fits']; label: TextKey }[] = [{ value: undefined, label: 'tiltKeeps' }, { value: 'grows', label: 'tiltGrows' }, { value: 'cuts', label: 'tiltCuts' }]
const within = (total: number) => { const v = ((total % 360) + 360) % 360; return v > 180 ? v - 360 : v }

function Form({ how, doc, picked, at, onDo, onClose }: Props) {
  const [pages] = useState(() => { const some = doc.pages.filter((p) => picked.has(p.id)); return some.length ? some : doc.pages }), chosen = pages.some((p) => picked.has(p.id))
  const [now, setNow] = useState(() => Math.max(0, pages.findIndex((p) => p.id === at))), page = pages[now]!, was = page.fixed
  const [scans, setScans] = useState<Page[] | null>(how === 'scan' && !chosen ? null : []), [to, setTo] = useState<'all' | 'this'>(how === 'tilt' && !chosen ? 'this' : 'all')
  const [light, setLight] = useState(true), [tone, setTone] = useState<Tone>(() => was?.tone ?? { bright: 0, contrast: 0 }), [straight, setStraight] = useState(true)
  const [turned, setTurned] = useState<Turned>({ turn: 0, angle: was?.angle ?? 0 }), [fits, setFits] = useState<Fixed['fits']>(was?.fits), [finding, setFinding] = useState(false)
  const [found, setFound] = useState<ReadonlyMap<string, Turned>>(new Map()), [set, setSet] = useState<ReadonlyMap<string, Turned>>(new Map())
  // (a slider that's dragged is followed at once; what's changed otherwise goes there smoothly)
  const [glides, setGlides] = useState(true)
  // Those that are pictures of pages: the others are as they're meant to be
  useEffect(() => {
    if (scans) return
    let gone = false
    void (async () => { const some: Page[] = []; for (const p of pages) { if (gone) return; if (await isScan(p).catch(() => false)) some.push(p) } if (!gone) setScans(some) })()
    return () => { gone = true }
  }, [])
  const find = async (signal: AbortSignal) => { const p = (await plansFor([page], { straight: true }, () => {}, signal)).get(page.id)!, it = { turn: p.turn, angle: p.angle }; setGlides(true); setFound((all) => new Map([...all, [page.id, it]])); return it }
  // (what the one that's seen needs; the others are looked at once it's done)
  useEffect(() => {
    if (how !== 'scan' || !straight || found.has(page.id) || set.has(page.id)) return
    const stop = new AbortController()
    find(stop.signal).catch((e) => { if (!isAbort(e) && !stop.signal.aborted) { console.error(e); setFound((all) => new Map([...all, [page.id, { turn: 0, angle: was?.angle ?? 0 }]])) } })
    return () => stop.abort()
  }, [how, straight, page.id])
  const stopped = useRef(new AbortController())
  useEffect(() => { stopped.current = new AbortController(); return () => stopped.current.abort() }, [])
  const auto = async () => {
    setFinding(true)
    try { setTurned(await find(stopped.current.signal)) } catch (e) { if (!isAbort(e) && !stopped.current.signal.aborted) console.error(e) } finally { setFinding(false) }
  }
  const told = set.get(page.id) ?? found.get(page.id), busy = how === 'scan' ? straight && !told : finding, as: Turned = how === 'tilt' ? turned : straight ? told ?? { turn: 0, angle: was?.angle ?? 0 } : { turn: 0, angle: was?.angle ?? 0 }
  const turnTo = (next: Turned, smoothly: boolean) => { setGlides(smoothly); if (how === 'tilt') setTurned(next); else setSet((all) => new Map([...all, [page.id, next]])) }
  const plan: Plan = { ...as, fits: how === 'tilt' ? fits : was?.fits, tone: how === 'scan' && light ? tone : was?.tone }
  const all = to === 'this' ? [page] : how === 'scan' && scans?.length ? scans : pages, fixed = all.some((p) => p.fixed), nothing = how === 'scan' ? !light && !straight : !turned.turn && !turned.angle && !all.some((p) => p.fixed?.angle)
  const done = (what: Fixing) => { onClose(); onDo(what) }
  const slide = (label: string, key: keyof Tone) => <label className="flex items-center gap-3 text-sm"><span className="w-12 shrink-0">{label}</span><Slider label={label} min={-50} max={50} value={tone[key]} disabled={!light} onChange={(v) => { setGlides(false); setTone({ ...tone, [key]: v }) }} className="min-w-0 flex-1" /><span className="text-muted-foreground w-8 text-right tabular-nums">{tone[key] > 0 ? '+' : ''}{tone[key]}</span></label>
  const off = busy || (how === 'scan' && !straight), total = Math.round(within(as.turn + as.angle) * 100) / 100
  const angles = (
    <>
      <Button type="button" variant="outline" size="icon-sm" aria-label={t('rotateLeft')} title={t('rotateLeft')} disabled={off} onClick={() => turnTo({ ...as, turn: as.turn - 90 }, true)}><RotateCcw /></Button>
      <Slider label={t('tiltAngle')} min={-45} max={45} step={0.1} value={as.angle} disabled={off} onChange={(angle) => turnTo({ ...as, angle }, false)} className="min-w-24 flex-1" />
      <Button type="button" variant="outline" size="icon-sm" aria-label={t('rotateRight')} title={t('rotateRight')} disabled={off} onClick={() => turnTo({ ...as, turn: as.turn + 90 }, true)}><RotateCw /></Button>
      <span className="flex items-center gap-1"><NumberInput label={t('tiltDegrees')} min={-180} max={180} step={0.1} value={total} disabled={off} onChange={(v) => { if (Number.isFinite(v)) turnTo(partsOf(v), true) }} className="w-24" />°</span>
    </>
  )
  useEffect(() => { for (const p of [pages[now - 1], pages[now + 1]]) if (p) void drawingOf(p).catch(() => {}) }, [now])
  const go = (by: number) => { setGlides(false); setNow(now + by); if (how === 'tilt') { const next = pages[now + by]!; if (to === 'this') setTurned({ turn: 0, angle: next.fixed?.angle ?? 0 }) } }
  return (
    <form data-fixing={how} className="flex min-w-0 flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (!nothing && !finding) done(how === 'tilt' ? { pages: all, plan } : { pages: all, tone: light ? tone : undefined, straight, set: straight ? set : new Map() }) }}>
      <div className="bg-muted/60 grid grid-cols-2 gap-4 rounded-lg p-4">
        <Seen page={page} label={t('fixBefore')} plan={{ turn: 0, angle: was?.angle ?? 0, fits: was?.fits, tone: was?.tone }} glides={false} />
        <Seen page={page} label={t('fixAfter')} plan={plan} grid={how === 'tilt'} busy={busy} glides={glides} />
      </div>
      {pages.length > 1 && (
        <div className="flex items-center justify-center gap-2 text-sm">
          <Button type="button" variant="ghost" size="icon-sm" aria-label={t('fixPrevious')} title={t('fixPrevious')} disabled={!now || finding} onClick={() => go(-1)}><ChevronLeft /></Button>
          <span className="min-w-16 text-center tabular-nums">{doc.pages.indexOf(page) + 1} / {doc.pages.length}</span>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={t('fixNext')} title={t('fixNext')} disabled={now === pages.length - 1 || finding} onClick={() => go(1)}><ChevronRight /></Button>
        </div>
      )}
      {how === 'scan' ? (
        <div className="grid gap-x-8 gap-y-4 text-sm sm:grid-cols-2">
          <div className="flex flex-col gap-3">
            <label className="flex cursor-pointer items-center gap-2"><Checkbox checked={light} onCheckedChange={(on) => { setGlides(true); setLight(on === true) }} /> {t('fixLight')}</label>
            <div className={cn('flex flex-col gap-2 pl-6 transition-opacity duration-200', !light && 'opacity-45')}>{slide(t('fixBright'), 'bright')}{slide(t('fixContrast'), 'contrast')}</div>
          </div>
          <div className="flex flex-col gap-3">
            <label className="flex cursor-pointer items-center gap-2"><Checkbox checked={straight} onCheckedChange={(on) => { setGlides(true); setStraight(on === true) }} /> {t('fixStraight')}</label>
            <div className={cn('flex flex-wrap items-center gap-2 pl-6 transition-opacity duration-200', !straight && 'opacity-45')}>{angles}</div>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3 text-sm">
          <div className="flex flex-wrap items-center gap-3">{angles}<Button type="button" variant="outline" size="sm" disabled={finding} onClick={() => void auto()} className="grid">{/* (as wide busy as not: nothing beside it moves) */}<span className={cn('col-start-1 row-start-1 transition-opacity', finding && 'opacity-0')}>{t('tiltAuto')}</span><span className={cn('col-start-1 row-start-1 grid place-items-center transition-opacity', !finding && 'opacity-0')}><Spinner className="size-4" /></span></Button></div>
          <fieldset className="flex flex-wrap items-center gap-4"><legend className="float-left w-full shrink-0 sm:w-24">{t('tiltSize')}</legend>{SIZES.map(({ value, label }) => <Radio key={label} name="fits" checked={fits === value} disabled={finding} onChange={() => { setGlides(true); setFits(value) }}>{t(label)}</Radio>)}</fieldset>
        </div>
      )}
      {pages.length > 1 && (
        <fieldset className="flex flex-wrap items-center gap-4 text-sm"><legend className="float-left w-full shrink-0 sm:w-24">{t('fixWhich')}</legend>
          <Radio name="which" checked={to === 'this'} onChange={() => setTo('this')}>{t('fixThis')}</Radio>
          <Radio name="which" checked={to === 'all'} onChange={() => setTo('all')}>{t(chosen ? 'fixPicked' : how === 'scan' && scans?.length ? 'fixScans' : 'fixAll', { n: String(how === 'scan' && scans?.length ? scans.length : pages.length) })}</Radio>
        </fieldset>
      )}
      <DialogFooter>
        {fixed && <Button type="button" variant="ghost" className="sm:mr-auto" onClick={() => done({ pages: all, plan: { turn: 0, angle: 0 } })}>{t('fixUndo')}</Button>}
        <Button type="button" variant="outline" onClick={onClose}>{t('cancel')}</Button><Button disabled={nothing || finding || (how === 'scan' && to === 'all' && !scans)}>{t('cropApply')}</Button>
      </DialogFooter>
    </form>
  )
}

/** A page's drawing as it is, and the same with its light evened out; and how it lies: `way` (the sheet), `angle` (what's on it), how big the sheet is, and how much of its light is */
type Drawing = { of: string; plain: HTMLCanvasElement; look?: Awaited<ReturnType<typeof lookOf>> }
// (the last ones looked at, and those beside them, made before they're turned to: they're there at once)
const drawings = new Map<string, Promise<HTMLCanvasElement>>()
function drawingOf(page: Page) {
  const key = `${unfixed(page).sourceId} ${page.index}`, there = drawings.get(key)
  if (there) { drawings.delete(key); drawings.set(key, there); return there }
  const made = drawnOf(getSource(unfixed(page).sourceId)!, page.index, LONG, new AbortController().signal)
  made.catch(() => drawings.delete(key))
  drawings.set(key, made)
  for (const old of [...drawings.keys()].slice(0, -8)) drawings.delete(old)
  return made
}
type Lies = { way: number; angle: number; wide: number; high: number; by: number; lit: number }
const WIDE = 330, ROOM = 10, LENS = 160, TIMES = 3, LONG = 1800
const highest = () => Math.round(Math.min(400, innerHeight * 0.4))

function paint(pen: CanvasRenderingContext2D, plain: CanvasImageSource & { width: number; height: number }, lit: HTMLCanvasElement | null, { way, angle, wide, high, by, lit: part }: Lies, alpha: number, shadow: boolean) {
  const rad = Math.PI / 180
  pen.save()
  pen.globalAlpha = alpha
  pen.rotate(way * rad)
  pen.scale(by, by)
  pen.save()
  if (shadow) { pen.shadowColor = 'rgb(0 0 0 / .22)'; pen.shadowBlur = 12; pen.shadowOffsetY = 2 }
  pen.fillStyle = '#fff'
  pen.fillRect(-wide / 2, -high / 2, wide, high)
  pen.restore()
  pen.beginPath()
  pen.rect(-wide / 2, -high / 2, wide, high)
  pen.clip()
  pen.rotate(angle * rad)
  pen.imageSmoothingQuality = 'high'
  if (part < 1 || !lit) pen.drawImage(plain, -plain.width / 2, -plain.height / 2)
  if (lit && part > 0) { pen.globalAlpha = alpha * part; pen.drawImage(lit, -plain.width / 2, -plain.height / 2) }
  pen.restore()
}

/** A page as it would be then: drawn the same way as in the file that's made. The pointer on it is a lens. */
function Seen({ page, plan, label, grid, busy, glides }: { page: Page; plan: Plan; label: string; grid?: boolean; busy?: boolean; glides: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null), lens = useRef<HTMLCanvasElement>(null), [base, setBase] = useState<Drawing | null>(null), key = `${unfixed(page).sourceId} ${page.index}`, [high] = useState(highest)
  const now = useRef<{ base: Drawing; lit: HTMLCanvasElement | null; lies: Lies } | null>(null), before = useRef<typeof now.current>(null), mix = useRef(1), moves = useRef<ReturnType<typeof animate>[]>([]), [spot, setSpot] = useState<{ x: number; y: number; px: number; py: number } | null>(null), at = useRef(spot)
  useEffect(() => {
    const stop = new AbortController()
    // (its drawing first; what it needs for its light a moment later, faded in then)
    void (async () => { const plain = await drawingOf(page); if (stop.signal.aborted) return; setBase({ of: key, plain }); const look = await lookOf(page, new AbortController().signal); if (!stop.signal.aborted) setBase({ of: key, plain, look }) })().catch((e) => { if (!stop.signal.aborted) console.error(e) })
    return () => stop.abort()
  }, [key])
  const there = base?.of === key ? base : null
  // (the lens only, as the pointer moves: at once, the drawing it has is there)
  const follow = () => { const it = now.current, c = canvas.current; if (!it || !c) return; lensOnly.current = true; draw(); lensOnly.current = false }
  const lensOnly = useRef(false)
  const draw = (lensToo = true) => {
    const c = canvas.current, it = now.current, ratio = Math.min(2, devicePixelRatio)
    if (!c || !it) return
    const all = (pen: CanvasRenderingContext2D, shadow: boolean) => {
      const old = before.current
      // (the next whole, behind, and the one before fading away over it: half of each would let what's behind them show through)
      paint(pen, it.base.plain, it.lit, it.lies, 1, shadow)
      if (old && mix.current < 1) paint(pen, old.base.plain, old.lit, old.lies, 1 - mix.current, shadow)
      if (!grid) return
      // (lines to tell by whether it's level: on the sheet, and level themselves)
      const { wide, high, by, way } = it.lies, r = (way * Math.PI) / 180, w = (Math.abs(Math.cos(r)) * wide + Math.abs(Math.sin(r)) * high) * by, h = (Math.abs(Math.sin(r)) * wide + Math.abs(Math.cos(r)) * high) * by
      pen.beginPath()
      for (let x = -w / 2; x <= w / 2; x += 24) { pen.moveTo(x, -h / 2); pen.lineTo(x, h / 2) }
      for (let y = -h / 2; y <= h / 2; y += 24) { pen.moveTo(-w / 2, y); pen.lineTo(w / 2, y) }
      pen.strokeStyle = 'rgb(59 130 246 / .28)'
      pen.lineWidth = 1
      pen.stroke()
    }
    if (lensOnly.current) return drawLens(all, ratio)
    const W = Math.round(WIDE * ratio), H = Math.round(high * ratio), pen = c.getContext('2d')!
    if (c.width !== W || c.height !== H) { c.width = W; c.height = H }
    pen.setTransform(1, 0, 0, 1, 0, 0)
    pen.clearRect(0, 0, W, H)
    pen.setTransform(ratio, 0, 0, ratio, W / 2, H / 2)
    all(pen, true)
    const { lies } = it, aside = Math.round(lies.way / 90) % 2 !== 0, [sw, sh] = aside ? [lies.high * lies.by, lies.wide * lies.by] : [lies.wide * lies.by, lies.high * lies.by]
    c.dataset.sheet = [(WIDE - sw) / 2 / WIDE, (high - sh) / 2 / high, sw / WIDE, sh / high].join(' ')
    if (lensToo) drawLens(all, ratio)
  }
  const drawLens = (all: (pen: CanvasRenderingContext2D, shadow: boolean) => void, ratio: number) => {
    const l = lens.current
    if (!l || !at.current) return
    const own = l.getContext('2d')!, size = Math.round(LENS * ratio)
    if (l.width !== size) l.width = l.height = size
    own.setTransform(1, 0, 0, 1, 0, 0)
    own.clearRect(0, 0, size, size)
    own.setTransform(ratio * TIMES, 0, 0, ratio * TIMES, size / 2 - at.current.x * TIMES * ratio, size / 2 - at.current.y * TIMES * ratio)
    all(own, false)
    l.style.transform = `translate(${at.current.px - LENS / 2}px, ${at.current.py - LENS / 2}px)`
  }
  // Its light, as it is then (kept as it was while that fades away)
  const bright = plan.tone?.bright, contrast = plan.tone?.contrast
  useLayoutEffect(() => {
    if (!there) return
    const sheet = sheetOf(there.plain, plan.angle, plan.fits), way = page.rotation + plan.turn, aside = Math.round(way / 90) % 2 !== 0, [w, h] = aside ? [sheet.height, sheet.width] : [sheet.width, sheet.height]
    const lies: Lies = { way, angle: plan.angle, wide: sheet.width, high: sheet.height, by: Math.min((WIDE - 2 * ROOM) / w, (high - 2 * ROOM) / h), lit: plan.tone ? 1 : 0 }, had = now.current
    const lit = plan.tone && there.look ? toned(there.plain, there.look, plan.tone) : had?.base === there ? had.lit : null
    for (const m of moves.current) m.stop()
    moves.current = []
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches, another = had && had.base !== there
    if (another) { before.current = { ...had, lies: { ...had.lies } }; mix.current = 0; moves.current.push(animate(0, 1, { duration: still ? 0 : 0.25, onUpdate: (v) => { mix.current = v; draw() }, onComplete: () => { before.current = null } })) } else mix.current = Math.max(mix.current, before.current ? mix.current : 1)
    if (!had || another || still || !glides) now.current = { base: there, lit, lies }
    else {
      const start = { ...had.lies }, from = { ...start }
      now.current = { base: there, lit, lies: start }
      moves.current.push(animate(0, 1, { duration: 0.42, ease: easeOutSoft, onUpdate: (v) => { for (const k of Object.keys(lies) as (keyof Lies)[]) now.current!.lies[k] = from[k] + (lies[k] - from[k]) * v; draw() } }))
    }
    draw()
  }, [there, page.rotation, plan.turn, plan.angle, plan.fits, bright, contrast, high])
  useEffect(() => () => moves.current.forEach((m) => m.stop()), [])
  useLayoutEffect(() => { at.current = spot; follow() }, [!!spot])
  const over = (e: PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect(), k = WIDE / r.width, x = (e.clientX - r.left) * k - WIDE / 2, y = (e.clientY - r.top) * k - high / 2, [sx, sy, sw, sh] = (canvas.current!.dataset.sheet ?? '0 0 0 0').split(' ').map(Number) as [number, number, number, number], px = x / WIDE + 0.5, py = y / high + 0.5
    const on = !busy && !!there && px > sx && px < sx + sw && py > sy && py < sy + sh
    at.current = on ? { x, y, px: e.clientX, py: e.clientY } : null
    if (on !== !!spot) setSpot(at.current)
    else if (on) follow()
  }
  const waits = !base || !!busy, [late, setLate] = useState(false)
  useEffect(() => { if (there) return setLate(false); const timer = setTimeout(() => setLate(true), 400); return () => clearTimeout(timer) }, [!!there])
  return (
    <figure className="flex min-w-0 flex-col items-center gap-1">
      <div className="relative w-full" style={{ maxWidth: WIDE }}>
        <canvas
          ref={canvas} role="img" aria-label={label} aria-busy={waits} onPointerMove={over} onPointerLeave={() => setSpot(null)} style={{ aspectRatio: `${WIDE} / ${high}` }}
          className={cn('ease-out-soft block h-auto w-full transition-[filter,opacity] duration-300', waits && 'opacity-45 blur-[5px]', spot && 'cursor-none')}
        />
        <span className={cn('pointer-events-none absolute inset-0 grid place-items-center transition-opacity duration-300', !waits && !late && 'opacity-0')}>{(waits || late) && <Spinner className="size-8" />}</span>
      </div>
      <figcaption className="text-muted-foreground text-xs">{label}</figcaption>
      {spot && !waits && createPortal(<canvas ref={lens} data-loupe aria-hidden className="border-card pointer-events-none fixed top-0 left-0 z-[60] rounded-full border-3 bg-[#ddd] shadow-xl ring-1 ring-black/20" style={{ width: LENS, height: LENS, transform: `translate(${spot.px - LENS / 2}px, ${spot.py - LENS / 2}px)` }} />, document.body)}
    </figure>
  )
}

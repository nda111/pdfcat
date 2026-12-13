import { Button } from '@corecat/ui/components/button'
import { DialogFooter } from '@corecat/ui/components/dialog'
import { Spinner } from '@corecat/ui/components/spinner'
import { press } from '@corecat/ui/lib/press'
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { t } from '../i18n'
import { WHOLE, type Edges, type Point, type Tone } from './flatten'
import { scanned, sheetIn } from './scan'

/** A picture at an address for as long as it's shown */
function useUrl(blob: Blob | null) {
  const [url, setUrl] = useState<string>()
  useEffect(() => {
    if (!blob) return setUrl(undefined)
    const now = URL.createObjectURL(blob)
    setUrl(now)
    return () => URL.revokeObjectURL(now)
  }, [blob])
  return url
}

const SIDES = ['top', 'right', 'bottom', 'left'] as const
/** Which points are corners: each is the end of two edges */
const CORNERS: Record<string, [keyof Edges, number]> = { 'top 0': ['left', 0], 'top 4': ['right', 0], 'bottom 0': ['left', 4], 'bottom 4': ['right', 4] }
/** With one of its points somewhere else; what's between two corners goes along with them */
function moved(edges: Edges, side: keyof Edges, i: number, to: Point): Edges {
  const next = { ...edges, [side]: edges[side].map((p, k) => (k === i ? to : p)) }, twin = CORNERS[`${side} ${i}`]
  if (!twin) return next
  const [d, e] = [to[0] - edges[side][i]![0], to[1] - edges[side][i]![1]], along = (points: Point[], at: number) => points.map((p, k): Point => { const much = at === 0 ? 1 - k / 4 : k / 4; return [p[0] + d * much, p[1] + e * much] })
  return { ...edges, [side]: along(edges[side], i), [twin[0]]: along(edges[twin[0]], twin[1]) }
}

/** Where the sheet in a photo is, to be set right by hand, and what it's made into */
export function ScanEditor({ file, edges: given, tone, onDone, onBack }: { file: File; edges?: Edges; tone: Tone; onDone: (edges: Edges) => void; onBack: () => void }) {
  const [edges, setEdges] = useState<Edges | null>(given ?? null), [made, setMade] = useState<Blob | null>(null), [busy, setBusy] = useState(true), box = useRef<HTMLDivElement>(null), stop = useRef<() => void>(undefined), photo = useUrl(file), result = useUrl(made)
  useEffect(() => () => stop.current?.(), [])
  useEffect(() => {
    if (edges) return
    const off = new AbortController()
    sheetIn(file, off.signal).then(setEdges, (e) => { if (!off.signal.aborted) { console.error(e); setEdges(WHOLE) } })
    return () => off.abort()
  }, [edges, file])
  // (once it's left alone for a moment)
  useEffect(() => {
    if (!edges) return
    const off = new AbortController()
    setBusy(true)
    const timer = setTimeout(() => void scanned(file, edges, tone, 1000, off.signal).then((blob) => { setMade(blob); setBusy(false) }, (e) => { if (!off.signal.aborted) { console.error(e); setBusy(false) } }), 120)
    return () => { clearTimeout(timer); off.abort() }
  }, [edges, file, tone])
  const clamp = (v: number) => Math.max(0, Math.min(1, v))
  const hold = (e: PointerEvent, side: keyof Edges, i: number) => {
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).focus()
    const area = box.current!.getBoundingClientRect(), from = edges!, p = from[side][i]!, start = { x: e.clientX, y: e.clientY }
    stop.current?.()
    stop.current = press(e, { slack: 1, move: ({ x, y }) => setEdges(moved(from, side, i, [clamp(p[0] + (x - start.x) / area.width), clamp(p[1] + (y - start.y) / area.height)])) })
  }
  const nudge = (e: KeyboardEvent, side: keyof Edges, i: number) => {
    const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
    if (!by) return
    e.preventDefault()
    e.stopPropagation()
    const step = e.shiftKey ? 0.02 : 0.003, p = edges![side][i]!
    setEdges(moved(edges!, side, i, [clamp(p[0] + by[0]! * step), clamp(p[1] + by[1]! * step)]))
  }
  const around = edges && [...edges.top, ...edges.right.slice(1), ...edges.bottom.slice(0, 4).reverse(), ...edges.left.slice(1, 4).reverse()]
  return (
    <div data-scan className="flex min-w-0 flex-col gap-4">
      <p className="text-muted-foreground text-sm break-keep">{t('scanAdjustText')}</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="bg-muted grid h-[min(56vh,520px)] place-items-center overflow-hidden rounded-md p-3">
          <div ref={box} className="relative max-h-full touch-none select-none">
            {photo && <img src={photo} alt={file.name} draggable={false} className="block max-h-[calc(min(56vh,520px)-24px)] max-w-full" />}
            {edges && around && (
              <>
                <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden className="pointer-events-none absolute inset-0 size-full"><path d={`M0 0H1V1H0Z M${around.map((p) => p.join(' ')).join('L')}Z`} fillRule="evenodd" fill="#000" fillOpacity={0.35} /><path d={`M${around.map((p) => p.join(' ')).join('L')}Z`} fill="none" stroke="var(--primary)" strokeWidth={2} vectorEffect="non-scaling-stroke" /></svg>
                {SIDES.flatMap((side) => edges[side].map((p, i) => {
                  const corner = i === 0 || i === 4
                  if (corner && (side === 'left' || side === 'right')) return null
                  return (
                    <button
                      key={`${side} ${i}`} type="button" data-point={`${side} ${i}`} aria-label={t(corner ? 'scanCorner' : 'scanEdge')} onPointerDown={(e) => hold(e, side, i)} onKeyDown={(e) => nudge(e, side, i)}
                      className="group/point absolute grid size-7 -translate-1/2 cursor-move touch-none place-items-center rounded-full outline-none" style={{ left: `${p[0] * 100}%`, top: `${p[1] * 100}%` }}
                    >
                      <span className={corner ? 'bg-primary group-focus-visible/point:ring-primary/40 size-4 rounded-full border-2 border-white shadow transition-transform duration-150 group-hover/point:scale-125 group-focus-visible/point:ring-4' : 'border-primary group-focus-visible/point:ring-primary/40 size-2.5 rounded-full border-2 bg-white shadow transition-transform duration-150 group-hover/point:scale-140 group-focus-visible/point:ring-4'} />
                    </button>
                  )
                }))}
              </>
            )}
          </div>
        </div>
        <div className="bg-muted relative grid h-[min(56vh,520px)] place-items-center overflow-hidden rounded-md p-3">
          {result && <img data-scanned src={result} alt={t('scanResult')} draggable={false} className={`max-h-[calc(min(56vh,520px)-24px)] max-w-full bg-white shadow-md transition-opacity duration-200 ${busy ? 'opacity-60' : ''}`} />}
          {busy && <span className="absolute inset-0 grid place-items-center"><Spinner /></span>}
        </div>
      </div>
      <DialogFooter>
        <Button type="button" variant="ghost" className="sm:mr-auto" onClick={() => setEdges(null)}>{t('scanAgain')}</Button>
        <Button type="button" variant="ghost" onClick={() => setEdges(WHOLE)}>{t('scanWhole')}</Button>
        <Button type="button" variant="outline" onClick={onBack}>{t('cancel')}</Button>
        <Button type="button" disabled={!edges} onClick={() => onDone(edges!)}>{t('scanDone')}</Button>
      </DialogFooter>
    </div>
  )
}

/** One in the list, as it will be */
export function ScanThumb({ file, edges, tone }: { file: File; edges?: Edges; tone: Tone }) {
  const [made, setMade] = useState<Blob | null>(null), url = useUrl(made)
  useEffect(() => {
    const off = new AbortController()
    void scanned(file, edges ?? null, tone, 240, off.signal).then(setMade, (e) => { if (!off.signal.aborted) console.error(e) })
    return () => off.abort()
  }, [file, edges, tone])
  return <span className="my-1 grid size-10 shrink-0 place-items-center">{url ? <img src={url} alt="" draggable={false} className="animate-in fade-in max-h-10 max-w-10 rounded-sm bg-white ring-1 ring-black/10 duration-200" /> : <Spinner className="size-5" />}</span>
}

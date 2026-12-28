import { fade } from '@corecat/ui/motion'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import type { Page } from './documents'
import { t } from './i18n'
import { FIELD_INK, ROUND } from './form'
import { cssFamily, loadFor, textWidth, urlOf } from './marks'
import { boundsOf, canMove, frameOf, headed, headOf, isOpen, layoutOf, LEADING, lineEnds, middleOf, NOTE, NOTE_PATH, smooth, type Markup, type Point, type Shaped, type Size, type TextBox } from './markup'
import { stepsOf, turnedBy } from './shapes'
import { isEdited } from './picture-edit'
import { Edited } from './PictureEditing'
import type { Source } from './pdf/source'

/** What's pressed of one: a side or corner of its frame (-1, 0 or 1 across and down), an end of a line, or of a shape a point, one of its handles, or the line itself; what it's turned by */
export type Grip = { side: readonly [number, number] } | { end: 'from' | 'to' } | { c: number; i: number; which: 'at' | 'in' | 'out' } | 'line' | 'turn' | 'round' | 'knob'
export type MarkupEvents = {
  /** those picked: they have a frame; a single one also handles to change it by */
  picked: ReadonlySet<string>
  /** one whose points are being changed, and the point chosen */
  path: { id: string; point: { c: number; i: number } | null; /** every point's handles shown, of the first so many points (a path being drawn) */ all?: number } | null
  /** only shown: nothing in it is pressed */
  still?: boolean
  onDown: (e: PointerEvent, markup: Markup, grip?: Grip) => void
}
type Props = {
  page: Page; source: Source; markups?: Markup[]
  /** pt for a pixel */
  unit: number
  /** whether an annotation of the file is in the page's drawing */
  drawn?: (annot: string) => boolean
  /** its file's marks that are as they are in there */
  own?: ReadonlySet<Markup>
  /** they can be picked and changed */
  events?: MarkupEvents
  /** a note was clicked */
  onNote?: (markup: Markup, at: DOMRect) => void
  /** it's being marked up: the form's fields are shown as such (they're drawn by FieldLayer) */
  marking?: boolean
  /** text being written on it */
  writing?: ReactNode
  /** what's dragged is in line with that (in parts of the page) */
  guides?: { x?: number; y?: number }
}

/** What's marked up on a page. It's on the whole page, and turns and grows with that. */
export function MarkupLayer({ page, source, markups = page.markups ?? [], unit, drawn, own, events, onNote, marking, writing, guides }: Props) {
  const size = source.sizes[page.index]!, [, setLoaded] = useState('')
  const needed = [...new Set(markups.flatMap((m) => (m.kind === 'text' ? cssFamily(m.text) : [])))].join()
  useEffect(() => {
    let gone = false
    void Promise.all(markups.flatMap((m) => (m.kind === 'text' ? loadFor(m.text, false) : []))).then(() => { if (!gone) setLoaded(needed) }, console.error)
    return () => { gone = true }
  }, [needed])
  const seen = markups.filter((m) => m.kind !== 'other' && (m.kind !== 'field' || marking) && !(m.kind !== 'field' && own?.has(m) && drawn?.(m.annot!) && !('bare' in m && m.bare)))
  const layer = (under: boolean) => (
    <svg data-markups viewBox={`0 0 ${size.width} ${size.height}`} className={under ? 'pointer-events-none absolute inset-0 size-full mix-blend-multiply' : 'pointer-events-none absolute inset-0 size-full overflow-visible'}>
      <AnimatePresence initial={false}>
        {seen.filter((m) => (m.kind === 'highlight') === under).map((m) => (
          // (what comes in place of the file's own is there at once)
          <motion.g key={m.id} data-markup={m.kind === 'shape' ? m.shape : m.kind} data-mark={m.id} variants={fade} initial={own?.has(m) ? 'shown' : 'hidden'} animate="shown" exit="gone"><Drawn markup={m} page={page} size={size} /></motion.g>
        ))}
      </AnimatePresence>
    </svg>
  )
  return (
    <>
      {seen.some((m) => m.kind === 'highlight') && layer(true)}
      {layer(false)}
      {onNote && !events && (
        <svg viewBox={`0 0 ${size.width} ${size.height}`} className="pointer-events-none absolute inset-0 size-full">
          {markups.map((m) => m.kind === 'note' && (
            <rect
              key={m.id} role="button" aria-label={m.text} data-note data-link x={m.at[0] * size.width} y={m.at[1] * size.height} width={NOTE} height={NOTE} fill="transparent" className="pointer-events-auto cursor-pointer"
              onClick={(e) => onNote(m, e.currentTarget.getBoundingClientRect())}
            >
              <title>{m.text}</title>
            </rect>
          ))}
        </svg>
      )}
      {events && (
        // (a finger on a mark drags it, or what's at its edge: it doesn't scroll the page)
        <svg viewBox={`0 0 ${size.width} ${size.height}`} className={`pointer-events-none absolute inset-0 size-full touch-none overflow-visible ${events.still ? '[&_*]:pointer-events-none!' : ''}`}>
          {/* (those picked last, over the others) */}
          {[...markups].sort((a, b) => Number(events.picked.has(a.id)) - Number(events.picked.has(b.id))).map((m) => <Held key={m.id} markup={m} size={size} unit={unit} rotation={page.rotation} {...events} />)}
        </svg>
      )}
      {guides && (
        <svg data-guides aria-hidden viewBox={`0 0 ${size.width} ${size.height}`} className="pointer-events-none absolute inset-0 size-full">
          {guides.x !== undefined && <path d={`M${guides.x * size.width} 0V${size.height}`} stroke="#1f8fff" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
          {guides.y !== undefined && <path d={`M0 ${guides.y * size.height}H${size.width}`} stroke="#1f8fff" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
        </svg>
      )}
      {/* (its letters are as big as the page is wide) */}
      {writing && <div className="pointer-events-none absolute inset-0 [container-type:size]">{writing}</div>}
    </>
  )
}

const pathOf = (points: Point[], size: Size) => {
  const { start, curves } = smooth(points, size)
  return `M${start.join(' ')}${curves.map((c) => `C${c.flat().join(' ')}`).join('')}`
}
const outline = (m: Shaped, size: Size) => stepsOf(turnedBy(m.contours, m.turned, size), (p) => `${p[0] * size.width} ${p[1] * size.height}`)
/** (`data-ink`, `data-fill`: what takes on a colour that's being chosen, see tryColor) */
const inked = (color: string) => ({ 'data-ink': '', style: { color }, className: 'transition-colors duration-200' })
const filled = (color: string) => ({ 'data-fill': '', style: { color }, fill: 'currentColor', className: 'transition-colors duration-200' })

/** Text, or a picture, that's turned */
const spun = (m: Markup, size: Size) => ((m.kind === 'text' || m.kind === 'picture') && m.turned ? `rotate(${m.turned} ${middleOf(m.box)[0] * size.width} ${middleOf(m.box)[1] * size.height})` : undefined)

function Drawn({ markup: m, page, size }: { markup: Markup; page: Page; size: Size }) {
  const line = { fill: 'none', stroke: 'currentColor', strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }, at = (p: Point): Point => [p[0] * size.width, p[1] * size.height]
  const inside = () => {
    switch (m.kind) {
      case 'highlight': return m.lines.map((b, i) => <rect key={i} x={b.left * size.width} y={b.top * size.height} width={b.width * size.width} height={b.height * size.height} fill="currentColor" />)
      case 'underline': case 'strike': return lineEnds(m, size).map(({ from, to, width }, i) => <path key={i} d={`M${from.join(' ')}L${to.join(' ')}`} {...line} strokeLinecap="butt" strokeWidth={width} />)
      case 'shape': {
        const { contours, heads } = headed(m, size)
        return <><path d={stepsOf(contours, (p) => `${p[0] * size.width} ${p[1] * size.height}`)} {...line} strokeLinejoin={m.shape === 'rect' ? 'miter' : 'round'} strokeWidth={m.width} />{heads.map(({ tip, barbs }, i) => <path key={i} d={`M${tip.join(' ')}L${barbs[0].join(' ')}L${barbs[1].join(' ')}Z`} fill="currentColor" />)}</>
      }
      case 'line': return <path d={`M${at(m.from).join(' ')}L${at(m.to).join(' ')}`} {...line} strokeWidth={m.width} />
      case 'arrow': {
        const ends: [Point, Point][] = [[at(m.from), at(m.to)], ...(m.both ? [[at(m.to), at(m.from)] as [Point, Point]] : [])], heads = ends.map(([from, to]) => ({ to, ...headOf(from, to, m.width) }))
        return (
          <>
            <path d={`M${(heads[1]?.end ?? at(m.from)).join(' ')}L${heads[0]!.end.join(' ')}`} {...line} strokeWidth={m.width} />
            {heads.map(({ to, barbs }, i) => <path key={i} d={`M${to.join(' ')}L${barbs[0].join(' ')}L${barbs[1].join(' ')}Z`} fill="currentColor" />)}
          </>
        )
      }
      case 'ink': return <path d={m.strokes.map((s) => pathOf(s, size)).join('')} {...line} strokeWidth={m.width} />
      case 'note': {
        const [x, y] = at(m.at)
        return <g transform={`translate(${x + NOTE / 2} ${y + NOTE / 2}) rotate(${-page.rotation}) translate(${-NOTE / 2} ${-NOTE / 2})`}><path d={NOTE_PATH} fill="currentColor" stroke="#00000066" strokeWidth={0.8} /><path d="M5 6h10M5 9.5h7" stroke="#fff" strokeWidth={1.4} strokeLinecap="round" /></g>
      }
      case 'text': {
        return <TextLines markup={m} size={size} />
      }
      case 'picture': {
        const [cx, cy] = at(middleOf(m.box)), w = m.box.width * size.width, h = m.box.height * size.height, [wide, high] = m.way % 2 ? [h, w] : [w, h]
        if (!isEdited(m.edit)) return <image href={urlOf(m.picture)} x={cx - wide / 2} y={cy - high / 2} width={wide} height={high} preserveAspectRatio="none" transform={m.way ? `rotate(${-90 * m.way} ${cx} ${cy})` : undefined} />
        return <Edited m={m} x={cx - wide / 2} y={cy - high / 2} wide={wide} high={high} transform={m.way ? `rotate(${-90 * m.way} ${cx} ${cy})` : undefined} />
      }
      case 'field': {
        const b = { x: m.box.left * size.width, y: m.box.top * size.height, width: m.box.width * size.width, height: m.box.height * size.height }, [cx, cy] = at(middleOf(m.box)), [wide, high] = m.way % 2 ? [b.height, b.width] : [b.width, b.height], big = Math.max(5, Math.min(9, high * 0.5))
        return (
          <g color={FIELD_INK}>
            <rect {...b} rx={m.type === 'radio' ? Math.min(b.width, b.height) / 2 : Math.min(ROUND, b.width / 4, b.height / 4)} fill="currentColor" fillOpacity={0.06} stroke="currentColor" strokeOpacity={0.6} strokeWidth={0.75} strokeDasharray="3 2" />
            {/* (what it's called, where nothing's in it) */}
            {!(page.fields?.[m.name] ?? m.value) && m.type !== 'list' && m.type !== 'check' && m.type !== 'radio' && <svg x={cx - wide / 2} y={cy - high / 2} width={wide} height={high} transform={m.way ? `rotate(${-90 * m.way} ${cx} ${cy})` : undefined}><text {...(m.type === 'sign' ? { x: wide / 2, textAnchor: 'middle' } : { x: 4 })} y={m.multiline ? big * 1.4 : high / 2 + big * 0.36} fontSize={big} fill="currentColor" fillOpacity={0.85}>{m.name}</text></svg>}
          </g>
        )
      }
      default: return null
    }
  }
  const box = m.kind === 'text' && m.fill ? boundsOf(m, size, textWidth) : null
  return (
    <g opacity={m.opacity} transform={spun(m, size)}>
      {m.kind === 'shape' && m.fill && !isOpen(m) && <path d={outline(m, size)} fillRule="evenodd" {...filled(m.fill)} />}
      {box && <rect x={box.x} y={box.y} width={box.w} height={box.h} {...filled((m as { fill: string }).fill)} />}
      <g {...inked(m.color)}>{inside()}</g>
    </g>
  )
}

/** The lines of a text box; put somewhere else in it, they go there (not when the box itself changes) */
function TextLines({ markup: m, size }: { markup: TextBox; size: Size }) {
  const { origin, width, height, lines, across, x, top } = layoutOf(m, size, textWidth), last = useRef(m.align), [glides, setGlides] = useState(false)
  if (last.current !== m.align) {
    last.current = m.align
    setGlides(true)
  }
  useEffect(() => {
    if (!glides) return
    const timer = setTimeout(() => setGlides(false), 300)
    return () => clearTimeout(timer)
  }, [glides, m.align])
  const share = { left: 0, center: 0.5, right: 1 }[across]
  return (
    <g transform={`translate(${origin.join(' ')}) rotate(${-90 * m.turn})`} data-still={glides ? undefined : ''}>
      {m.width ? <rect width={width} height={height} fill="none" stroke="currentColor" strokeWidth={m.width} /> : null}
      {lines.map((l, i) => (
        <text key={i} className="morphs" fontSize={m.size} fill="currentColor" fontFamily={`"${cssFamily(m.text)}", Arial, sans-serif`} style={{ transform: `translate(${x - share * textWidth(l, m.size)}px, ${top + (i + 0.5) * m.size * LEADING + m.size * 0.35}px)`, fontKerning: 'none', fontVariantLigatures: 'none', whiteSpace: 'pre' }}>{l}</text>
      ))}
    </g>
  )
}

const SIDES = [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [1, 0], [0, 1], [-1, 0]] as const
const CURSORS = ['cursor-nwse-resize', 'cursor-nesw-resize', 'cursor-ns-resize', 'cursor-ew-resize'] as const
const cursorOf = ([h, v]: readonly [number, number], rotation: number) => {
  const turned = rotation % 180 !== 0, at = h && v ? (h === v ? 0 : 1) : v ? 2 : 3
  return CURSORS[turned ? [1, 0, 3, 2][at]! : at]!
}

/** What's pressed to pick one, wider than it's drawn; picked, with a frame and handles (as big whatever the zoom is) */
function Held({ markup: m, size, unit, rotation, picked, path, onDown }: { markup: Markup; size: Size; unit: number; rotation: number } & MarkupEvents) {
  const on = picked.has(m.id), single = on && picked.size === 1, at = (p: Point): Point => [p[0] * size.width, p[1] * size.height], b = boundsOf(m, size, textWidth), px = (n: number) => n * unit
  const press = { className: canMove(m) ? 'pointer-events-auto cursor-move' : 'pointer-events-auto cursor-pointer', onPointerDown: (e: PointerEvent) => onDown(e, m), 'data-held': m.id }
  const wide = { ...press, fill: 'none', stroke: 'transparent', strokeWidth: px(12) + ('width' in m ? (m.width ?? 0) : 0), style: { pointerEvents: 'stroke' as const } }
  const grip = { fill: 'var(--primary)', stroke: '#fff', strokeWidth: px(1.5) }
  // (under each handle, what a finger hits: as big as the handle on a screen that's touched, which shows the handle itself smaller; see app.css)
  const hit = (cx: number, cy: number, down: (e: PointerEvent) => void) => <circle data-hit cx={cx} cy={cy} r={px(5.5)} fill="transparent" className="pointer-events-auto" onPointerDown={down} />
  if (m.kind === 'shape' && path?.id === m.id) {
    const { point } = path
    return (
      <g data-path-edit>
        <path d={outline(m, size)} fill="none" stroke="var(--primary)" strokeWidth={px(1.25)} />
        <path data-path-line d={outline(m, size)} fill="none" stroke="transparent" strokeWidth={px(12)} style={{ pointerEvents: 'stroke' }} className="cursor-copy" onPointerDown={(e) => onDown(e, m, 'line')} />
        {m.contours.flatMap((contour, c) => contour.nodes.slice(0, path.all).map((n, i) => {
          const chosen = point?.c === c && point.i === i, shown = chosen || path.all !== undefined, [x, y] = at(n.at), r = px(chosen ? 4.5 : 3.5)
          return (
            <g key={`${c} ${i}`}>
              {/* (held a little beyond what's seen of it, so it's not a point added beside it instead; its handles over it) */}
              <circle data-hit cx={x} cy={y} r={px(9)} fill="transparent" className="pointer-events-auto cursor-pointer" onPointerDown={(e) => onDown(e, m, { c, i, which: 'at' })} />
              <rect data-path-point={`${c} ${i}`} x={x - r} y={y - r} width={2 * r} height={2 * r} rx={n.smooth ? r : 0} fill={chosen ? 'var(--primary)' : '#fff'} stroke={chosen ? '#fff' : 'var(--primary)'} strokeWidth={px(1.5)} className="pointer-events-auto cursor-pointer" onPointerDown={(e) => onDown(e, m, { c, i, which: 'at' })} />
              {shown && (['in', 'out'] as const).map((which) => {
                const h = n[which] && at(n[which])
                return h && (
                  <g key={which}>
                    <path d={`M${x} ${y}L${h.join(' ')}`} stroke="var(--primary)" strokeWidth={px(1)} />
                    <circle data-hit cx={h[0]} cy={h[1]} r={px(9)} fill="transparent" className="pointer-events-auto cursor-pointer" onPointerDown={(e) => onDown(e, m, { c, i, which })} />
                    <circle data-path-handle={which} cx={h[0]} cy={h[1]} r={px(4)} fill="#fff" stroke="var(--primary)" strokeWidth={px(1.5)} className="pointer-events-auto cursor-pointer" onPointerDown={(e) => onDown(e, m, { c, i, which })} />
                  </g>
                )
              })}
            </g>
          )
        }))}
      </g>
    )
  }
  const frame = single ? frameOf(m) : null, around = single && m.kind === 'text' ? b : frame && { x: frame.left * size.width, y: frame.top * size.height, w: frame.width * size.width, h: frame.height * size.height }
  // (a side that's too short for a handle of its own has none)
  const sides = around ? SIDES.filter(([h, v]) => (h || around.w > px(36)) && (v || around.h > px(36))) : []
  // (a shape that's turned has its frame turned with it)
  const turned = m.kind === 'text' || m.kind === 'picture' ? spun(m, size) : m.kind === 'shape' && single && around && m.turned ? `rotate(${m.turned} ${around.x + around.w / 2} ${around.y + around.h / 2})` : undefined
  return (
    <g>
      {on && <rect data-picked transform={turned} x={(around?.x ?? b.x - px(3))} y={(around?.y ?? b.y - px(3))} width={around?.w ?? b.w + px(6)} height={around?.h ?? b.h + px(6)} fill="none" stroke="var(--primary)" strokeWidth={px(1)} strokeDasharray={around ? undefined : `${px(3)} ${px(2)}`} />}
      {m.kind === 'line' || m.kind === 'arrow' ? <path d={`M${at(m.from).join(' ')}L${at(m.to).join(' ')}`} {...wide} />
        : m.kind === 'ink' ? <path d={m.strokes.map((s) => pathOf(s, size)).join('')} {...wide} />
        : m.kind === 'shape' ? <><path d={outline(m, size)} {...wide} />{(on || m.fill) && !isOpen(m) && <path d={outline(m, size)} {...press} fill="transparent" />}</>
        : 'lines' in m ? m.lines.map((l, i) => <rect key={i} x={l.left * size.width} y={l.top * size.height} width={l.width * size.width} height={l.height * size.height} {...press} fill="transparent" />)
        : <rect x={b.x} y={b.y} width={b.w} height={b.h} transform={turned} {...press} fill="transparent" />}
      {single && (m.kind === 'line' || m.kind === 'arrow') && (['from', 'to'] as const).map((end) => <g key={end}>{hit(at(m[end])[0], at(m[end])[1], (e) => onDown(e, m, { end }))}<circle data-handle={end} cx={at(m[end])[0]} cy={at(m[end])[1]} r={px(5)} {...grip} className="pointer-events-auto cursor-pointer" onPointerDown={(e) => onDown(e, m, { end })} /></g>)}
      {(m.kind === 'shape' || m.kind === 'text' || m.kind === 'picture') && around && (
        <g transform={turned}>
          <path d={`M${around.x + around.w / 2} ${around.y}v${-px(22)}`} stroke="var(--primary)" strokeWidth={px(1)} />
          {hit(around.x + around.w / 2, around.y - px(22), (e) => onDown(e, m, 'turn'))}
          <circle data-handle="turn" cx={around.x + around.w / 2} cy={around.y - px(22)} r={px(5)} fill="#fff" stroke="var(--primary)" strokeWidth={px(1.75)} className="pointer-events-auto cursor-grab active:cursor-grabbing" onPointerDown={(e) => onDown(e, m, 'turn')} />
        </g>
      )}
      {/* (how round its corners are) */}
      {single && m.kind === 'shape' && m.shape === 'round' && around && Math.min(around.w, around.h) > px(40) && (
        <g transform={turned}><circle data-handle="round" cx={around.x + Math.max(px(12), (m.round ?? 0.2) * Math.min(around.w, around.h))} cy={around.y + Math.max(px(12), (m.round ?? 0.2) * Math.min(around.w, around.h))} r={px(4.5)} fill="#fff" stroke="var(--primary)" strokeWidth={px(1.75)} className="pointer-events-auto cursor-nwse-resize" onPointerDown={(e) => onDown(e, m, 'round')}><title>{t('roundness')}</title></circle></g>
      )}
      {around && <g transform={turned}>{sides.map((side) => <g key={side.join()}>{hit(around.x + ((side[0] + 1) / 2) * around.w, around.y + ((side[1] + 1) / 2) * around.h, (e) => onDown(e, m, { side }))}<circle data-handle={side.join(' ')} cx={around.x + ((side[0] + 1) / 2) * around.w} cy={around.y + ((side[1] + 1) / 2) * around.h} r={px(side[0] && side[1] ? 5 : 4)} {...grip} className={`pointer-events-auto ${cursorOf(side, rotation)}`} onPointerDown={(e) => onDown(e, m, { side })} /></g>)}</g>}
      {/* (over the sides' handles: a triangle's top, across; a star's inner points, how far out; a bubble's tail, its end) */}
      {single && m.kind === 'shape' && (m.shape === 'triangle' || m.shape === 'star' || m.shape === 'bubble') && around && Math.min(around.w, around.h) > px(30) && (() => {
        const [x, y] = at(m.contours[0]!.nodes[m.shape === 'triangle' ? 0 : m.shape === 'star' ? 1 : 6]!.at)
        return <g transform={turned}>{hit(x, y, (e) => onDown(e, m, 'knob'))}<path data-handle="knob" d={`M${x} ${y - px(5.5)}l${px(5.5)} ${px(5.5)}l${-px(5.5)} ${px(5.5)}l${-px(5.5)} ${-px(5.5)}z`} fill="#ffd83b" stroke="var(--primary)" strokeWidth={px(1.5)} className="pointer-events-auto cursor-move" onPointerDown={(e) => onDown(e, m, 'knob')}><title>{t(`knob_${m.shape}`)}</title></path></g>
      })()}
    </g>
  )
}

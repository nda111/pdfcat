// A pipeline as blocks, one on another: each a step, some with others in them. They're dragged from beside it, or clicked, and put in order by hand.
import { Button } from '@corecat/ui/components/button'
import { ChangingText } from '@corecat/ui/components/changing-text'
import { Checkbox } from '@corecat/ui/components/checkbox'
import { Grows } from '@corecat/ui/components/grows'
import { Input } from '@corecat/ui/components/input'
import { NumberInput } from '@corecat/ui/components/number-input'
import { Resizes } from '@corecat/ui/components/resizes'
import { ScrollArea } from '@corecat/ui/components/scroll-area'
import { Select } from '@corecat/ui/components/select'
import { press } from '@corecat/ui/lib/press'
import { transitions } from '@corecat/ui/motion'
import { cn } from 'cn'
import { Archive, ArrowRight, ChevronDown, CircleAlert, Combine, FileOutput, Files, Hash, Layers2, MessageSquareText, Minimize2, Repeat, RotateCw, ScanLine, Scissors, Shrink, Split, SquareFunction, Stamp, TriangleAlert, X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState, type ComponentType, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { t, type TextKey } from './i18n'
import { OcrIcon } from './icons'
import { NumberingFields, WatermarkFields } from './Marking'
import { labelOf } from './marks'
import { changedStep, inside, isError, movedStep, newStep, PORTS, withoutStep, withStep, type Checked, type Pipeline, type Place, type Problem, type Step, type StepKind, type Which } from './pipeline'

type Icon = ComponentType<{ className?: string }>
const ICONS: Record<StepKind, Icon> = { merge: Combine, split: Scissors, pick: FileOutput, rotate: RotateCw, trim: Shrink, watermark: Stamp, numbering: Hash, ocr: OcrIcon, scan: ScanLine, compress: Minimize2, flatten: Layers2, archive: Archive, each: Repeat, if: Split, call: SquareFunction, note: MessageSquareText }
type Colour = { back: string; ink: string }
const colour = (light: string, dark: string, ink: string, lit: string): Colour => ({ back: `light-dark(${light}, ${dark})`, ink: `light-dark(${ink}, ${lit})` })
const GROUPS: { title: TextKey; colour: Colour; kinds: StepKind[] }[] = [
  { title: 'organize', colour: colour('#f8eae7', '#3a2d2c', '#85524b', '#dfc0bb'), kinds: ['merge', 'split', 'pick', 'rotate'] }, { title: 'edit', colour: colour('#f8f0e1', '#393226', '#7b6238', '#dccdb0'), kinds: ['trim', 'watermark', 'numbering'] },
  { title: 'convert', colour: colour('#e6f1ed', '#27352f', '#46705f', '#b7d3c8'), kinds: ['scan', 'ocr', 'flatten', 'compress', 'archive'] }, { title: 'blockControl', colour: colour('#e8edf6', '#2b303c', '#51638c', '#bfcae2'), kinds: ['each', 'if', 'note'] }, { title: 'blockFunctions', colour: colour('#f0eaf6', '#342d3c', '#6f5689', '#d2c3e2'), kinds: ['call'] },
]
/** Around all of it: the pipeline itself */
const ENDS = { background: 'light-dark(#e9e7e4, #353337)', color: 'light-dark(#57534e, #d3cfca)' }, EDGE = 'shadow-xs ring-1 ring-current/12 ring-inset'
const colourOf = (kind: StepKind) => { const { back, ink } = GROUPS.find((g) => g.kinds.includes(kind))!.colour; return { background: back, color: ink } }
const n = String, OUT = 0.2

type Props = { pipeline: Pipeline; all: Pipeline[]; /** what's known of each step, with the documents there are */ at: ReadonlyMap<string, Checked>; /** `what`: which of them is being changed (typed in, say: that's one step) */ onChange: (steps: Step[], what?: string) => void }
type Dragged = { step: Step; isNew: boolean; x: number; y: number; dx: number; dy: number; wide: number; to: Place | null; /** let go of here, it's gone */ away: boolean }

/** What there is beside it, and the pipeline itself */
export function Blocks({ pipeline, all, at, onChange }: Props) {
  const { steps } = pipeline, [turned, setTurned] = useState({ now: pipeline.id, before: '' }), [open, setOpen] = useState<string | null>(null), [drag, setDrag] = useState<Dragged | null>(null), canvas = useRef<HTMLDivElement>(null), stop = useRef<() => void>(undefined)
  if (turned.now !== pipeline.id) { setTurned({ now: pipeline.id, before: turned.now }); setOpen(null); setDrag(null) }
  useEffect(() => () => stop.current?.(), [pipeline.id])
  const latest = useRef(steps)
  useEffect(() => { latest.current = steps })

  /** Where one would go, let go of there */
  function placeAt(x: number, y: number, moving: string): Place | null {
    const stack = document.elementsFromPoint(x, y).filter((e) => !e.closest(`[data-block="${moving}"]`)).map((e) => e.closest<HTMLElement>('[data-stack]')).find((e) => e && canvas.current?.contains(e) && !e.closest(`[data-block="${moving}"]`))
    const root = canvas.current?.querySelector<HTMLElement>('[data-stack=""]'), r = canvas.current?.getBoundingClientRect(), to = stack ?? (r && x > r.left && x < r.right && y > r.top && y < r.bottom ? root : null)
    if (!to) return null
    const blocks = [...to.children].filter((e): e is HTMLElement => e instanceof HTMLElement && !!e.dataset.block)
    return { in: to.dataset.stack!, at: blocks.filter((e) => { const b = e.querySelector('[data-grab]')!.getBoundingClientRect(); return y > b.top + b.height / 2 }).length /* (by the block itself: the room made for it before it isn't part of that) */ }
  }
  function grab(e: PointerEvent<HTMLElement>, step: Step, isNew: boolean, click: () => void) {
    if (e.button !== 0 || (e.target as Element).closest('[data-own]')) return
    e.preventDefault()
    const box = e.currentTarget.getBoundingClientRect(), held = { dx: e.clientX - box.left, dy: e.clientY - box.top, wide: box.width }
    let to: Place | null = null, away = false
    stop.current?.()
    stop.current = press(e, {
      slack: 5, scroller: canvas.current?.querySelector<HTMLElement>('[data-scroller]'), click,
      move: ({ x, y }) => {
        to = placeAt(x, y, isNew ? '' : step.id)
        away = !isNew && !to
        setDrag({ step, isNew, x, y, ...held, to, away })
      },
      drop: () => {
        if (isNew && to) { const made = newStep(step.kind, step.kind === 'call' ? step.pipeline : ''); onChange(withStep(latest.current, made, to)); setOpen(made.id) }
        else if (!isNew && to) onChange(movedStep(latest.current, step.id, to))
        else if (away) onChange(withoutStep(latest.current, step.id))
      },
      end: () => setDrag(null),
    })
  }
  const add = (kind: StepKind, id = '') => { const made = newStep(kind, id); onChange([...steps, made]); setOpen(made.id) }
  const keys = (e: KeyboardEvent, step: Step, list: Step[], where: string) => {
    const i = list.indexOf(step), way = e.altKey ? ({ ArrowUp: -1, ArrowDown: 2 } as Record<string, number>)[e.key] : undefined
    if (e.key === 'Delete') { e.preventDefault(); onChange(withoutStep(steps, step.id)) }
    if (way && i + way >= 0 && i + way <= list.length) { e.preventDefault(); onChange(movedStep(steps, step.id, { in: where, at: i + way })) }
  }
  const stack = (list: Step[], where: string): ReactNode => (
    <div data-stack={where} className={cn('flex min-h-9 flex-col', where && 'py-1')}>
      <AnimatePresence initial={false}>
      {list.map((s, i) => (
        <motion.div
          key={s.id} layout="position" initial={{ height: 0, opacity: 0, scale: 0.96 }} animate={{ height: 'auto', opacity: 1, scale: 1 }} exit={{ height: 0, opacity: 0, scale: 0.96 }} transition={{ ...transitions.base, layout: transitions.move }}
          data-block={s.id} data-step={s.kind} data-problem={at.get(s.id)?.problem ? (isError(at.get(s.id)!) ? 'error' : 'warning') : undefined} className="origin-top">
          <AnimatePresence initial={false}>{drag?.to?.in === where && drag.to.at === i && <Gap key="gap" />}</AnimatePresence>
          <div className={cn('transition-opacity duration-200', drag && !drag.isNew && drag.step.id === s.id && 'opacity-35')}>
          <Block
            step={s} all={all} checked={at.get(s.id)} open={open === s.id} onGrab={(e) => grab(e, s, false, () => setOpen(open === s.id ? null : s.id))} onToggle={() => setOpen(open === s.id ? null : s.id)} onKeys={(e) => keys(e, s, list, where)}
            onChange={(to) => onChange(changedStep(steps, s.id, () => to), s.id)} onRemove={() => onChange(withoutStep(steps, s.id))}
          >
            {inside(s) && stack(inside(s)!, s.id)}
          </Block>
          </div>
        </motion.div>
      ))}
      </AnimatePresence>
      <AnimatePresence initial={false}>{drag?.to?.in === where && drag.to.at >= list.length && <Gap key="gap" />}</AnimatePresence>
      {!list.length && where && !(drag?.to?.in === where) && <p className="text-muted-foreground px-3 py-1.5 text-xs">{t('blockHere')}</p>}
    </div>
  )
  const others = all.filter((p) => p.id !== pipeline.id)
  // (the one before comes in just where the one turned to goes out: first the one, then the other)
  const place = (id: string) => all.findIndex((p) => p.id === id), sameSpot = turned.before !== '' && place(turned.before) >= 0 && Math.abs(place(turned.before) - place(pipeline.id)) === 1
  return (
    <>
      <aside aria-label={t('pipelineAdd')} data-palette-blocks className={cn('flex w-48 shrink-0 flex-col border-r transition-colors duration-200', drag?.away && 'bg-destructive/8')}>
        <ScrollArea slim className="flex-1">
          <div className="flex flex-col gap-4 p-3">
            {GROUPS.map(({ title, colour, kinds }) => (
              <section key={title} className="flex flex-col gap-1.5">
                <h3 className="text-muted-foreground text-xs font-medium">{t(title)}</h3>
                {title === 'blockFunctions' ? (
                  // (the one turned to goes out to the side, the one before comes in from there, and the others make room)
                  <div className="relative flex flex-col">
                    <AnimatePresence initial={false} mode="popLayout">
                      {others.map((p) => (
                        <motion.div key={p.id} data-other={p.name} layout="position" initial={{ opacity: 0, x: 90 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 90, transition: { duration: OUT, ease: 'easeIn' } }} transition={{ ...transitions.base, ...(sameSpot && p.id === turned.before && { delay: OUT }), layout: transitions.move }} className="w-full pb-1.5">
                          <Chip colour={colour} icon={ICONS.call} label={p.name || '–'} data-add={`call ${p.name}`} onGrab={(e) => grab(e, newStep('call', p.id), true, () => add('call', p.id))} onAdd={() => add('call', p.id)} />
                        </motion.div>
                      ))}
                    </AnimatePresence>
                    {!others.length && <p className="text-muted-foreground text-xs break-keep">{t('blockNoOthers')}</p>}
                  </div>
                ) : kinds.map((kind) => <Chip key={kind} colour={colour} icon={ICONS[kind]} label={t(`step_${kind}`)} title={kind === 'note' ? t('noteText') : t(`pipeTakes_${PORTS[kind].gives}`)} data-add={kind} onGrab={(e) => grab(e, newStep(kind), true, () => add(kind))} onAdd={() => add(kind)} />)}
              </section>
            ))}
          </div>
        </ScrollArea>
      </aside>
      <div ref={canvas} data-canvas className="bg-muted/40 relative flex min-w-0 flex-1 flex-col [background-image:radial-gradient(color-mix(in_srgb,var(--foreground)_10%,transparent)_1px,transparent_1px)] [background-size:18px_18px]">
        <ScrollArea className="flex-1">
          <motion.div key={pipeline.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={transitions.base} className="mx-auto flex w-full max-w-2xl flex-col px-6 py-6">
            {/* what it's given, and what it gives back: the pipeline is a function */}
            <div className="relative z-10 flex items-center gap-2 rounded-t-2xl rounded-b-md px-4 py-2.5 text-sm font-medium shadow-xs" style={ENDS}>
              <SquareFunction className="size-4 shrink-0" /> <span className="truncate">{pipeline.name || '–'}</span> <span className="flex shrink-0 items-center gap-1 rounded-full bg-white/45 dark:bg-white/12 px-2.5 py-0.5 text-xs"><Files className="size-3.5" /> {t('pipelineDocuments')}</span><Tab />
            </div>
            {stack(steps, '')}
            <div className="flex items-center gap-2 rounded-t-md rounded-b-2xl px-4 py-2.5 text-sm font-medium shadow-xs" style={ENDS}><ArrowRight className="size-4 shrink-0" /> {t('blockGives')}</div>
            {!steps.length && <p className="text-muted-foreground pt-4 text-center text-sm break-keep">{t('blockStart')}</p>}
          </motion.div>
        </ScrollArea>
      </div>
      {drag && createPortal(
        <div data-drag-block className="pointer-events-none fixed z-[70] flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium opacity-95 shadow-xl" style={{ left: drag.x - drag.dx, top: drag.y - Math.min(drag.dy, 18), width: Math.min(drag.wide, 380), ...(drag.away ? { background: '#999', color: '#fff' } : colourOf(drag.step.kind)) }}>
          <Sign kind={drag.step.kind} /> <span className="truncate">{nameOf(drag.step, all)}</span>
        </div>, document.body,
      )}
    </>
  )
}

const Sign = ({ kind }: { kind: StepKind }) => { const Icon = ICONS[kind]; return <Icon className="size-4 shrink-0" /> }
const nameOf = (s: Step, all: Pipeline[]) => (s.kind === 'call' ? (all.find((p) => p.id === s.pipeline)?.name ?? t('step_call')) : t(`step_${s.kind}`))
/** Where the next one goes on */
const Tab = () => <span aria-hidden className="absolute -bottom-[5px] left-7 h-[6px] w-6 rounded-b-[4px] bg-inherit" style={{ background: 'inherit' }} />
const Gap = () => <motion.div data-gap initial={{ height: 0, opacity: 0 }} animate={{ height: 44, opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={transitions.fast} className="overflow-hidden"><div className="bg-primary/15 border-primary/50 my-1 h-9 rounded-md border border-dashed" /></motion.div>

function Chip({ colour, icon: Icon, label, title, onGrab, onAdd, ...data }: { colour: Colour; icon: Icon; label: string; title?: string; 'data-add': string; onGrab: (e: PointerEvent<HTMLElement>) => void; onAdd: () => void }) {
  return (
    <button type="button" {...data} title={title} onPointerDown={onGrab} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onAdd() } }} style={{ background: colour.back, color: colour.ink }} className="focus-visible:ring-ring! ease-out-soft relative flex cursor-grab touch-none items-center gap-2 rounded-md px-2.5 py-1.5 w-full text-left text-xs font-medium shadow-xs ring-1 ring-current/12 ring-inset transition-[filter,translate] duration-200 outline-none hover:translate-x-0.5 hover:brightness-97 dark:hover:brightness-115 focus-visible:ring-2">
      <Icon className="size-3.5 shrink-0" /> <span className="truncate">{label}</span>
    </button>
  )
}

type BlockProps = { step: Step; all: Pipeline[]; checked?: Checked; open: boolean; onGrab: (e: PointerEvent<HTMLElement>) => void; onToggle: () => void; onKeys: (e: KeyboardEvent) => void; onChange: (step: Step) => void; onRemove: () => void; /** those in it */ children?: ReactNode }
function Block({ step, all, checked, open, onGrab, onToggle, onKeys, onChange, onRemove, children }: BlockProps) {
  // (what was wrong is still said while that goes)
  const [last, setLast] = useState(checked?.problem), now = checked?.problem
  if (now && now !== last && JSON.stringify(now) !== JSON.stringify(last)) setLast(now)
  if (step.kind === 'note') return (
    <div className="text-muted-foreground border-muted-foreground/35 bg-card/60 relative my-1 rounded-md border border-dashed">
      <div data-grab onPointerDown={onGrab} className="flex cursor-grab touch-none items-start gap-2 py-1 pr-1.5 pl-3 text-sm">
        <button type="button" aria-label={t('step_note')} title={t('blockKeys')} onKeyDown={onKeys} className="focus-visible:ring-ring mt-1.5 cursor-[inherit] rounded-sm outline-none focus-visible:ring-2"><Sign kind="note" /></button>
        <textarea data-own aria-label={t('step_note')} placeholder={t('noteText')} value={step.text} maxLength={2000} rows={1} autoFocus={open && !step.text} onChange={(e) => onChange({ ...step, text: e.target.value })} className="placeholder:text-muted-foreground/60 focus:text-foreground min-w-0 flex-1 cursor-text resize-none bg-transparent py-1 text-xs leading-5 outline-none [field-sizing:content]" />
        <button type="button" data-own aria-label={t('removeItem', { name: t('step_note') })} title={t('removeItem', { name: t('step_note') })} onClick={onRemove} className="hover:bg-accent focus-visible:ring-ring mt-0.5 grid size-6 shrink-0 cursor-pointer place-items-center rounded-sm opacity-70 transition-[opacity,background-color] duration-150 outline-none hover:opacity-100 focus-visible:ring-2"><X className="size-3.5" /></button>
      </div>
    </div>
  )
  const name = nameOf(step, all), problem = checked?.problem, error = checked && isError(checked), sets = step.kind !== 'archive' && step.kind !== 'flatten' && step.kind !== 'each' && step.kind !== 'call', Warn = error ? CircleAlert : TriangleAlert
  return (
    <div className={cn('relative mt-px rounded-md', EDGE)} style={colourOf(step.kind)}>
      <div data-grab onPointerDown={onGrab} className="flex cursor-grab touch-none items-center gap-2 py-1.5 pr-1.5 pl-3 text-sm">
        <button type="button" aria-expanded={sets ? open : undefined} title={t('blockKeys')} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onToggle() } else onKeys(e) }} className="flex min-w-0 flex-1 cursor-[inherit] items-center gap-2 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-current">
          <Sign kind={step.kind} /> <span className={cn('font-medium', step.kind === 'call' ? 'truncate' : 'shrink-0')}>{name}</span> <span data-said className="min-w-0 truncate text-xs opacity-80">{saidOf(step)}</span>
          {sets && <ChevronDown className={cn('ease-out-soft ml-auto size-4 shrink-0 transition-transform duration-200', open && 'rotate-180')} />}
        </button>
        <AnimatePresence initial={false}>{checked && <Ports key="ports" {...checked} error={!!error} />}</AnimatePresence>
        <button type="button" data-own aria-label={t('removeItem', { name })} title={t('removeItem', { name })} onClick={onRemove} className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-sm opacity-70 transition-[opacity,background-color] duration-150 outline-none hover:bg-white/50 hover:opacity-100 focus-visible:ring-2 focus-visible:ring-current dark:hover:bg-white/15"><X className="size-3.5" /></button>
      </div>
      <div className="px-1.5 empty:hidden">
        <Grows when={!!problem}><p role={error ? 'alert' : undefined} className={cn('bg-card mb-1.5 flex items-start gap-1.5 rounded-sm px-2 py-1.5 text-xs break-keep', error ? 'text-destructive' : 'text-[light-dark(#a35405,#f5b458)]')}><Warn className="mt-px size-3.5 shrink-0" /> <span key={last && saidProblem(last)} className="animate-in fade-in duration-300">{last && saidProblem(last)}</span></p></Grows>
        <Grows when={open && sets}><div className="bg-card text-card-foreground mb-1.5 rounded-sm p-3 text-xs"><Resizes className="flex flex-wrap items-center gap-x-5 gap-y-3"><Settings step={step} onChange={onChange} /></Resizes></div></Grows>
      </div>
      {children && <><div className="bg-background ml-3 rounded-l-md pr-0 pl-1">{children}</div><div className="h-3.5" /></>}
      <Tab />
    </div>
  )
}

/** How many documents come in and go out: when that changes, it's seen to */
function Ports({ takes, gives, error }: Checked & { error: boolean }) {
  const pill = useRef<HTMLSpanElement>(null), before = useRef(`${takes} ${gives}`)
  useEffect(() => {
    if (before.current === `${takes} ${gives}`) return
    before.current = `${takes} ${gives}`
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) pill.current?.animate([{ boxShadow: '0 0 0 0 currentColor', scale: 1 }, { boxShadow: '0 0 0 2px color-mix(in srgb, currentColor 45%, transparent)', scale: 1.1, offset: 0.3 }, { boxShadow: '0 0 0 6px transparent', scale: 1 }], { duration: 520, easing: 'ease-out' })
  }, [takes, gives])
  return (
    <motion.span ref={pill} data-ports title={t('pipePorts', { from: n(takes), to: n(gives) })} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={transitions.fast} className={cn('flex shrink-0 items-center gap-1 rounded-full bg-white/60 px-2 py-0.5 text-xs tabular-nums transition-colors duration-200 dark:bg-white/10', error && 'bg-destructive dark:bg-destructive font-medium text-white')}>
      <ChangingText keeps="digits" text={n(takes)} /> <ArrowRight className="size-3" /> <ChangingText keeps="digits" text={error ? '?' : n(gives)} />
    </motion.span>
  )
}

const saidProblem = (p: Problem): string => (p.within ? t(p.text, { ...p.with, why: saidProblem(p.within) }) : t(p.text, p.with))
const saidWhich = ({ of, some }: Which) => (of === 'some' ? t('pipeSaidPages', { pages: some.trim() || '–' }) : t(`which_${of}`))
/** All that's set, in a line */
function saidOf(s: Step): string {
  switch (s.kind) {
    case 'merge': return [s.name.trim() || t('merged'), s.order === 'name' && t('order_name')].filter(Boolean).join(' · ')
    case 'split': return s.by === 'every' ? t('pipeSaidEvery', { n: n(s.every || '–') }) : s.by === 'parts' ? t('pipeSaidParts', { n: n(s.parts || '–') }) : s.ranges
    case 'pick': return saidWhich(s.which)
    case 'rotate': return `${s.by}° · ${saidWhich(s.which)}`
    case 'trim': return `${s.around} mm · ${saidWhich(s.which)}`
    case 'watermark': return `${s.mark.text.trim() || '–'} · ${saidWhich(s.which)}`
    case 'numbering': return `${labelOf(s.mark.format, { n: s.mark.start, of: s.mark.start + 11 })} · ${t(s.mark.at)} · ${saidWhich(s.which)}`
    case 'ocr': return t(s.again ? 'pipeOcrAgain' : 'pipeOcrBare')
    case 'scan': return [s.tone && t('fixLight'), s.straight && t('fixStraight')].filter(Boolean).join(' · ') || '–'
    case 'compress': return s.level === 'own' ? `${s.dpi} dpi · ${s.quality}%` : t(LEVEL_NAMES[s.level])
    case 'archive': return 'PDF/A-2b'
    case 'flatten': return t('flattenSaid')
    case 'if': return s.when === 'name' ? t('ifSaidName', { text: s.text.trim() || '–' }) : t(s.when === 'more' ? 'ifSaidMore' : 'ifSaidFewer', { n: n(s.than || '–') })
    case 'each': return t('eachSaid')
    default: return ''
  }
}
const LEVEL_NAMES = { fine: 'smallFine', usual: 'smallUsual', most: 'smallMost', own: 'pipeOwn' } as const satisfies Record<string, TextKey>

const Field = ({ label, children }: { label: string; children: ReactNode }) => <div className="flex items-center gap-2"><span className="text-muted-foreground whitespace-nowrap">{label}</span>{children}</div>
function Menu<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return <Field label={label}><Select label={label} value={value} options={options} onChange={onChange} /></Field>
}
const Text = ({ label, value, placeholder, onChange, wide }: { label: string; value: string; placeholder?: string; wide?: boolean; onChange: (v: string) => void }) => <Field label={label}><Input aria-label={label} value={value} placeholder={placeholder} maxLength={200} spellCheck={false} className={cn('h-7 text-xs', wide ? 'w-56' : 'w-32')} onChange={(e) => onChange(e.target.value)} /></Field>
const Num = ({ label, value, min, max, unit, onChange }: { label: string; value: number; min: number; max: number; unit?: string; onChange: (v: number) => void }) => <Field label={label}><NumberInput label={label} min={min} max={max} value={value} className="h-7 w-20" onChange={onChange} />{unit}</Field>

/** Fields there are only with some choice: they come and go with that (`of`) */
const Some = ({ of, children }: { of: string; children?: ReactNode }) => (
  <AnimatePresence initial={false} mode="popLayout">
    {children && <motion.div key={of} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 10, transition: transitions.fast }} transition={transitions.base} className="flex flex-wrap items-center gap-x-5 gap-y-3">{children}</motion.div>}
  </AnimatePresence>
)
function Pages({ value, onChange }: { value: Which; onChange: (v: Which) => void }) {
  return (
    <>
      <Menu label={t('choosePages')} value={value.of} options={(['all', 'odd', 'even', 'some'] as const).map((v) => ({ value: v, label: t(`which_${v}`) }))} onChange={(of) => onChange({ ...value, of })} />
      <Some of="some">{value.of === 'some' && <Text label={t('pipeRanges')} placeholder="1-3, 5, 8-" value={value.some} onChange={(some) => onChange({ ...value, some })} />}</Some>
    </>
  )
}

function Settings({ step: s, onChange }: { step: Step; onChange: (step: Step) => void }) {
  const which = 'which' in s && <Pages value={s.which} onChange={(to) => onChange({ ...s, which: to })} />
  switch (s.kind) {
    case 'merge': return <><Text wide label={t('pipelineMergeName')} placeholder={t('merged')} value={s.name} onChange={(name) => onChange({ ...s, name })} /><Menu label={t('pipeOrder')} value={s.order} options={(['listed', 'name'] as const).map((v) => ({ value: v, label: t(`order_${v}`) }))} onChange={(order) => onChange({ ...s, order })} /></>
    case 'split': return (
      <>
        <Menu label={t('pipeSplitBy')} value={s.by} options={(['every', 'parts', 'ranges'] as const).map((v) => ({ value: v, label: t(`split_${v}`) }))} onChange={(by) => onChange({ ...s, by })} />
        <Some of={s.by}>{s.by === 'every' ? <Num label={t('pipelineEvery')} min={1} max={9999} value={s.every} onChange={(every) => onChange({ ...s, every })} /> : s.by === 'parts' ? <Num label={t('pipeParts')} min={1} max={9999} value={s.parts} onChange={(parts) => onChange({ ...s, parts })} /> : <Text wide label={t('pipeRanges')} placeholder="1-3, 4-6, 7-" value={s.ranges} onChange={(ranges) => onChange({ ...s, ranges })} />}</Some>
      </>
    )
    case 'rotate': return <><Menu label={t('markAngle')} value={n(s.by)} options={['90', '180', '270'].map((v) => ({ value: v, label: `${v}°` }))} onChange={(by) => onChange({ ...s, by: Number(by) as 90 })} />{which}</>
    case 'trim': return <><Num label={t('pipeAround')} unit="mm" min={0} max={50} value={s.around} onChange={(around) => onChange({ ...s, around })} />{which}</>
    case 'watermark': return <><WatermarkFields plain value={s.mark} onChange={(mark) => onChange({ ...s, mark })} />{which}</>
    case 'numbering': return <><NumberingFields value={s.mark} onChange={(mark) => onChange({ ...s, mark })} />{which}</>
    case 'ocr': return <label className="flex cursor-pointer items-center gap-2"><Checkbox checked={s.again} onCheckedChange={(on) => onChange({ ...s, again: on === true })} /> {t('pipeOcrAgain')}</label>
    case 'scan': return <>{([['tone', 'fixLight'], ['straight', 'fixStraight']] as const).map(([key, label]) => <label key={key} className="flex cursor-pointer items-center gap-2"><Checkbox checked={s[key]} onCheckedChange={(on) => onChange({ ...s, [key]: on === true })} /> {t(label)}</label>)}</>
    case 'compress': return (
      <>
        <Menu label={t('pipeLevel')} value={s.level} options={(['fine', 'usual', 'most', 'own'] as const).map((v) => ({ value: v, label: t(LEVEL_NAMES[v]) }))} onChange={(level) => onChange({ ...s, level })} />
        <Some of="own">{s.level === 'own' && <><Num label={t('resolution')} unit="dpi" min={36} max={600} value={s.dpi} onChange={(dpi) => onChange({ ...s, dpi })} /><Num label={t('pipeQuality')} unit="%" min={10} max={100} value={s.quality} onChange={(quality) => onChange({ ...s, quality })} /></>}</Some>
      </>
    )
    case 'if': return (
      <>
        <Menu label={t('ifWhen')} value={s.when} options={(['more', 'fewer', 'name'] as const).map((v) => ({ value: v, label: t(`if_${v}`) }))} onChange={(when) => onChange({ ...s, when })} />
        <Some of={s.when === 'name' ? 'name' : 'pages'}>{s.when === 'name' ? <Text label={t('ifText')} value={s.text} onChange={(text) => onChange({ ...s, text })} /> : <Num label={t('ifPages')} min={1} max={9999} value={s.than} onChange={(than) => onChange({ ...s, than })} />}</Some>
      </>
    )
    default: return which
  }
}

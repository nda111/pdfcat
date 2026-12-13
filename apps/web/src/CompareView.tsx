import { Button } from '@corecat/ui/components/button'
import { ChoiceMenu } from '@corecat/ui/components/choice-menu'
import { Dialog, DialogContent, DialogTitle } from '@corecat/ui/components/dialog'
import { ScrollArea, type ScrollAreaHandle } from '@corecat/ui/components/scroll-area'
import { isTyping, keyOf } from '@corecat/ui/lib/keys'
import { changeSmoothly } from '@corecat/ui/lib/smoothly'
import { fade } from '@corecat/ui/motion'
import { cn } from 'cn'
import { ArrowLeftRight, ChevronDown, ChevronUp, CircleCheck, FileDown, X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { currentLang, t } from './i18n'
import { turnedOn } from './markup'
import type { OpenDocument } from './documents'
import { FittedPage, fit } from './PageView'
import { compare, mirrored, type Change, type Compared } from './pdf/compare'
import type { Part } from './pdf/find'
import { diffPdf } from './pdf/diff'
import { askForFile, download, fileName, putInto } from './pdf/save'
import { getSource } from './pdf/source'

/** (all it takes of one: whatever shows documents can use this) */
export type Comparable = Pick<OpenDocument, 'id' | 'name' | 'pages' | 'baseId'>
const GAP = 16, CAPTION = 24, LIST = 280

/** Two documents side by side, page by page, with what's different between them */
export function CompareDialog({ docs, first, onClose, onOpen }: Props & { docs: Comparable[]; /** the two to begin with; null: it's closed */ first: readonly [string, string] | null }) {
  // (as it was while it goes; opened again, it starts anew)
  const [last, setLast] = useState({ first, n: 0 })
  if (first && first !== last.first) setLast({ first, n: last.n + 1 })
  return (
    <Dialog open={!!first} onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent showCloseButton={false} aria-describedby={undefined} className="flex h-[94vh] flex-col gap-0 overflow-hidden p-0 data-[state=closed]:duration-250 data-[state=open]:duration-300 sm:max-w-[96vw]">
        <DialogTitle className="sr-only">{t('compare')}</DialogTitle>
        {last.first && <Both key={last.n} docs={docs} first={last.first} onClose={onClose} onOpen={onOpen} />}
      </DialogContent>
    </Dialog>
  )
}
type Props = { onClose: () => void; /** the PDF that was made, to be looked at here */ onOpen: (file: File) => void }

function Both({ docs, first, onClose, onOpen }: Props & { docs: Comparable[]; first: readonly [string, string] }) {
  const [ids, setIds] = useState(first), before = docs.find((d) => d.id === ids[0]), after = docs.find((d) => d.id === ids[1])
  const [result, setResult] = useState<Compared | null>(null), [done, setDone] = useState(0), [failed, setFailed] = useState(false), [now, setNow] = useState<string | null>(null)
  const [area, setArea] = useState<ScrollAreaHandle | null>(null), [width, setWidth] = useState(0), [sight, setSight] = useState({ top: 0, height: 0 })
  const known = useRef<unknown[]>([]) // (whose result it is)
  useEffect(() => {
    if (before && after && known.current[0] === before.pages && known.current[1] === after.pages) return
    known.current = []
    setResult(null)
    setNow(null)
    setDone(0)
    setFailed(false)
    if (!before || !after) return
    const stop = new AbortController()
    compare(before.pages, after.pages, (d) => { if (!stop.signal.aborted) setDone(d) }, stop.signal).then((r) => {
      if (stop.signal.aborted) return
      known.current = [before.pages, after.pages]
      setResult(r)
    }, (e) => {
      if (stop.signal.aborted) return
      console.error(e)
      setFailed(true)
    })
    return () => stop.abort()
  }, [before?.pages, after?.pages])

  useLayoutEffect(() => {
    const element = area?.element
    if (!element) return
    const look = () => { setWidth(element.clientWidth); setSight({ top: element.scrollTop, height: element.clientHeight }) }, resized = new ResizeObserver(look)
    look()
    resized.observe(element)
    element.addEventListener('scroll', look, { passive: true })
    return () => {
      resized.disconnect()
      element.removeEventListener('scroll', look)
    }
  }, [area])

  // Each pair has a row, as high as the higher of the two
  const rows = useMemo(() => {
    const wide = Math.max(80, (width - 3 * GAP) / 2)
    let y = GAP
    return (result?.rows ?? []).map((row) => {
      const pages = ([[before, row.before], [after, row.after]] as const).map(([doc, n]) => { const page = n === null ? undefined : doc?.pages[n], source = page && getSource(page.sourceId); return page && source ? { page, source, n: n!, fitted: fit(page, source, wide, Infinity, 2) } : null })
      const height = Math.max(...pages.map((p) => p?.fitted.box.height ?? 0)) + CAPTION, at = { pages, y, height }
      y += height + GAP
      return at
    })
  }, [result, width, before, after])
  const total = rows.length ? rows.at(-1)!.y + rows.at(-1)!.height + GAP : 0
  const marks = useMemo(() => {
    const on = [new Map<number, { key: string; look: boolean; parts: Part[] }[]>(), new Map<number, { key: string; look: boolean; parts: Part[] }[]>()]
    for (const c of result?.changes ?? []) for (const [i, side] of [c.before, c.after].entries()) for (const { page, parts } of side?.at ?? []) on[i]!.set(page, [...(on[i]!.get(page) ?? []), { key: c.key, look: !!c.look, parts }])
    return on
  }, [result])

  const show = (c: Change) => {
    setNow(c.key)
    // (in the later one, or where it was)
    const side = c.after ? 1 : 0, at = (c.after ?? c.before)!.at[0], row = at && rows.find((r) => r.pages[side]?.n === at.page), p = row?.pages[side], part = at?.parts[0]
    if (!row || !p || !part) return
    const crop = turnedOn(p.page.crop ?? { left: 0, top: 0, width: 1, height: 1 }, p.page.rotation), b = turnedOn(part, p.page.rotation)
    area!.element.scrollTo({ top: row.y + ((b.top - crop.top) / crop.height) * p.fitted.box.height - sight.height * 0.35, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }
  const changes = result?.changes ?? [], at = changes.findIndex((c) => c.key === now), go = (by: 1 | -1) => { if (changes.length) show(changes[at < 0 ? (by > 0 ? 0 : changes.length - 1) : (at + by + changes.length) % changes.length]!) }
  /** The other way round: what's on each side fades into the other */
  const swap = () => changeSmoothly(() => {
    if (result && before && after) {
      known.current = [after.pages, before.pages]
      setResult(mirrored(result))
    }
    setIds([ids[1], ids[0]])
  }, false)

  const [saving, setSaving] = useState(false)
  async function save() {
    if (!before || !after) return
    setSaving(true)
    try {
      const of = (d: Comparable) => fileName(d.name).replace(/\.pdf$/, ''), name = `${of(before)} - ${of(after)} (${t('diffName')}).pdf`, handle = await askForFile(after, name, [{ description: 'PDF', accept: { 'application/pdf': ['.pdf'] } }])
      if (handle === null) return
      // (compared once more: the other way round, what's gone is somewhere else)
      const blob = await diffPdf(before, after, await compare(before.pages, after.pages, () => {}, new AbortController().signal), currentLang()), saved = handle?.name ?? name
      if (handle) await putInto(handle, blob)
      else download(blob, name)
      toast.success(t('saved', { name: saved }), { duration: 10_000, action: { label: t('look'), onClick: () => onOpen(new File([blob], saved, { type: 'application/pdf' })) } })
    } catch (e) {
      console.error(e)
      toast.error(t('diffFailed'))
    } finally {
      setSaving(false)
    }
  }
  const list = useRef<HTMLUListElement>(null)
  useEffect(() => { if (now !== null) list.current?.querySelector(`[data-change="${now}"]`)?.scrollIntoView({ block: 'nearest' }) }, [now])

  const choose = (side: 0 | 1) => (
    <ChoiceMenu label={t(side ? 'compareAfter' : 'compareBefore')} value={ids[side]} onChange={(id) => setIds(ids[side ? 0 : 1] === id ? [ids[1], ids[0]] : side ? [ids[0], id] : [id, ids[1]])} options={docs.map((d) => ({ value: d.id, label: d.name }))}>
      <Button data-side={side} variant="outline" size="sm" className="w-[min(24vw,260px)] shrink-0" aria-label={`${t(side ? 'compareAfter' : 'compareBefore')}: ${docs.find((d) => d.id === ids[side])?.name ?? ''}`}>
        <span aria-hidden className={cn('size-2.5 shrink-0 rounded-full', side ? ADDED : REMOVED)} /> <span className="min-w-0 flex-1 truncate text-left">{docs.find((d) => d.id === ids[side])?.name}</span> <ChevronDown />
      </Button>
    </ChoiceMenu>
  )
  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      onKeyDown={(e) => {
        const key = keyOf(e.nativeEvent)
        if (isTyping(e.target as Element) || e.ctrlKey || e.metaKey || e.altKey || (key !== 'n' && key !== 'p' && key !== 'f3')) return
        e.preventDefault()
        go(key === 'p' || e.shiftKey ? -1 : 1)
      }}
    >
      <header className="flex shrink-0 items-center gap-2 border-b px-4 py-2.5">
        {choose(0)}
        <Button variant="ghost" size="icon-sm" aria-label={t('compareSwap')} title={t('compareSwap')} onClick={swap}><ArrowLeftRight /></Button>
        {choose(1)}
        <span aria-live="polite" data-compared={result ? changes.length : ''} className="text-muted-foreground ml-auto text-sm whitespace-nowrap tabular-nums">{result && changes.length > 0 && (at < 0 ? t('compareCount', { n: String(changes.length) }) : `${at + 1} / ${changes.length}`)}</span>
        <Button variant="ghost" size="icon-sm" aria-label={t('comparePrevious')} title={`${t('comparePrevious')} (P)`} disabled={!changes.length} onClick={() => go(-1)}><ChevronUp /></Button>
        <Button variant="ghost" size="icon-sm" aria-label={t('compareNext')} title={`${t('compareNext')} (N)`} disabled={!changes.length} onClick={() => go(1)}><ChevronDown /></Button>
        <Button variant="outline" size="sm" className="mx-1" disabled={!changes.length || saving} onClick={() => void save()}><FileDown /> {t('diffSave')}</Button>
        <Button variant="ghost" size="icon-sm" aria-label={t('refClose')} title={`${t('refClose')} (Esc)`} onClick={onClose}><X /></Button>
      </header>
      <AnimatePresence mode="wait" initial={false}>
        {!result ? (
          <motion.div key="reading" variants={fade} initial="hidden" animate="shown" exit="gone" className="grid min-h-0 flex-1 place-items-center">
            {failed ? <p role="alert" className="text-destructive text-sm">{t('compareFailed')}</p> : (
              <div className="flex w-64 flex-col gap-3 text-center text-sm">
                <p className="text-muted-foreground">{t('comparing')}</p>
                <span role="progressbar" aria-label={t('compare')} aria-valuenow={Math.round(done * 100)} className="bg-muted h-1.5 overflow-hidden rounded-full"><span className="bg-primary ease-out-soft block h-full rounded-full transition-[width] duration-200" style={{ width: `${done * 100}%` }} /></span>
              </div>
            )}
          </motion.div>
        ) : (
          <motion.div key="both" variants={fade} initial="hidden" animate="shown" className="flex min-h-0 flex-1">
            <ScrollArea ref={setArea} label={t('compare')} className="bg-muted min-w-0 flex-1">
              <div className="relative" style={{ height: total }}>
                {rows.map((row, i) => row.y < sight.top + sight.height * 2 && row.y + row.height > sight.top - sight.height && (
                  <div key={i} data-row-pages={row.pages.map((p) => (p ? p.n + 1 : '-')).join(' ')} className="absolute inset-x-0 grid grid-cols-2" style={{ top: row.y, height: row.height, gap: GAP, paddingInline: GAP }}>
                    {row.pages.map((p, side) => (
                      <div key={(side ? after : before)!.id} data-side={side} className="relative flex min-w-0 flex-col items-center">
                        {p ? (
                          <>
                            <FittedPage page={p.page} source={p.source} fitted={p.fitted} spinner>
                              <div className="pointer-events-none absolute inset-0 mix-blend-multiply">
                                {marks[side]!.get(p.n)?.flatMap(({ key, look, parts }) => parts.map((b, k) => (
                                  <button
                                    key={`${key} ${k}`} type="button" tabIndex={-1} data-changed={key} aria-label={t('compareChange')} onClick={() => setNow(key)}
                                    className={cn('pointer-events-auto absolute cursor-pointer rounded-[2px] transition-[background-color,box-shadow] duration-200', look ? (side ? 'bg-[#2f9e56]/8 shadow-[0_0_0_1.5px_#2f9e56]' : 'bg-[#d1382b]/8 shadow-[0_0_0_1.5px_#d1382b]') : side ? 'bg-[#b7ebc6]' : 'bg-[#ffc9c2]', now === key && look && (side ? 'bg-[#2f9e56]/25 shadow-[0_0_0_3px_#2f9e56]' : 'bg-[#d1382b]/25 shadow-[0_0_0_3px_#d1382b]'), now === key && !look && (side ? 'bg-[#7fdc9b] shadow-[0_0_0_2px_#2f9e56]' : 'bg-[#ff9f94] shadow-[0_0_0_2px_#d1382b]'))}
                                    style={{ left: `${b.left * 100}%`, top: `${b.top * 100}%`, width: `${b.width * 100}%`, height: `${b.height * 100}%` }}
                                  />
                                )))}
                              </div>
                            </FittedPage>
                            <span className="text-muted-foreground pt-1.5 text-xs leading-4 tabular-nums">{p.n + 1}</span>
                          </>
                        ) : <div className="text-muted-foreground grid w-full flex-1 place-items-center rounded-md border border-dashed text-xs">{t('compareNoPage')}</div>}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </ScrollArea>
            <aside aria-label={t('compareChanges')} className="hidden shrink-0 flex-col border-l md:flex" style={{ width: LIST }}>
              {changes.length ? (
                <ScrollArea className="flex-1">
                  <ul ref={list} className="flex flex-col gap-1 p-2">
                    {changes.map((c) => (
                      <li key={c.key}>
                        <button type="button" data-change={c.key} aria-current={now === c.key} onClick={() => show(c)} className={cn('focus-visible:ring-ring/50 hover:bg-accent flex w-full flex-col gap-1 rounded-md px-2.5 py-2 text-left text-xs leading-relaxed transition-colors duration-200 outline-none focus-visible:ring-3', now === c.key && 'bg-selected hover:bg-selected')}>
                          {([c.before, c.after] as const).map((s, side) => s && <span key={side} className="flex gap-2"><span aria-hidden className={cn('mt-1.5 size-2 shrink-0 rounded-full', side ? ADDED : REMOVED)} />{s.picture ? <img src={s.picture} alt={t('compareLook')} className={cn('max-h-16 max-w-full rounded-[2px] bg-white ring-1 ring-black/10', !side && 'opacity-70')} /> : <span className={cn('line-clamp-3 min-w-0 [overflow-wrap:anywhere]', !side && 'text-muted-foreground', !side && !c.look && 'line-through decoration-1')}>{s.text.slice(0, 400)}{s.set && <span className="text-muted-foreground"> ({s.set})</span>}</span>}</span>)}
                        </button>
                      </li>
                    ))}
                  </ul>
                </ScrollArea>
              ) : <p className="flex flex-1 items-start gap-2 p-4 text-sm font-medium"><CircleCheck className="size-5 shrink-0 text-[light-dark(#1e7b45,#6fce95)]" /> {t('compareSame')}</p>}
              <p className="text-muted-foreground shrink-0 border-t p-3 text-xs leading-relaxed break-keep">{t('compareLimits')}{result.bare > 0 && ` ${t('hiddenBare', { n: String(result.bare) })}`}</p>
            </aside>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
const REMOVED = 'bg-[light-dark(#e5574a,#ff8a7f)]', ADDED = 'bg-[light-dark(#2f9e56,#6fce95)]'

// Where works going to bibcat are put, asked here as Add to bibcat is pressed: the library alone, any of bibcat's collections (its
// sidebar's tree; several may be ticked), or a new one, made in place. As bibcat's own dialog for this (its AddTo.tsx), with the last
// choice ticked, so Enter is enough. bibcat.tsx has what's sent; nothing is until Add is pressed here.
import { Button } from '@corecat/ui/components/button'
import { Checkbox } from '@corecat/ui/components/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@corecat/ui/components/dialog'
import { Grows } from '@corecat/ui/components/grows'
import { ScrollArea } from '@corecat/ui/components/scroll-area'
import { ChangingWord } from '@corecat/ui/components/select'
import { Spinner } from '@corecat/ui/components/spinner'
import { transitions } from '@corecat/ui/motion'
import { cn } from 'cn'
import { ExternalLink, Folder, FolderPlus, Library, Paperclip, Plus, RotateCw, Users } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import { closePlace, openBibcat, sendTo, usePlace, type Asking, type Place } from './bibcat'
import { Fading } from './Fading'
import { t } from './i18n'

const KEPT = 'pdfcat:bibcat-to'
const lastChoice = (): string[] => { try { const all: unknown = JSON.parse(localStorage.getItem(KEPT) ?? '[]'); return Array.isArray(all) ? all.filter((x): x is string => typeof x === 'string') : [] } catch { return [] } }
const keepChoice = (ids: string[]) => { try { localStorage.setItem(KEPT, JSON.stringify(ids)) } catch { /* not allowed: not kept */ } }
// (a row opening or closing: the dialog goes with it, not after it: corecat's dialog.tsx)
const rowsGrow = (on: boolean) => { document.querySelector('[data-add-to] [data-to-rows]')?.toggleAttribute('data-growing', on) }

export function BibcatPlace() {
  const asking = usePlace(), [last, setLast] = useState(asking), escape = useRef<() => boolean>(() => false)
  if (asking && asking !== last) setLast(asking)
  const shown = asking ?? last // (as it was, while it goes)
  return (
    <Dialog open={!!asking} onOpenChange={(now) => { if (!now) closePlace() }}>
      <DialogContent
        data-add-to className="max-h-[calc(100dvh-2rem)] sm:max-w-md" onEscapeKeyDown={(e) => { if (escape.current()) e.preventDefault() }}
        onOpenAutoFocus={(e) => { e.preventDefault(); const box = e.currentTarget as HTMLElement; (box.querySelector<HTMLElement>('[data-to-row][aria-checked=true]') ?? box.querySelector<HTMLElement>('[data-to-row]'))?.focus() }}
      >
        {shown && <Choice key={shown.id} asking={shown} escape={escape} />}
      </DialogContent>
    </Dialog>
  )
}

function Choice({ asking, escape }: { asking: Asking; escape: RefObject<() => boolean> }) {
  const { n, step } = asking
  const [made, setMade] = useState<Place[]>([]), [naming, setNaming] = useState<string | null>(null), [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set(lastChoice()))
  const list = useRef<HTMLDivElement>(null), field = useRef<HTMLInputElement>(null)
  // (sent once, where it goes is settled: the same key with another place would change nothing in bibcat)
  const still = step !== 'choose'
  const everyone = [...asking.places, ...made.filter((c) => c.id !== naming)], there = new Set(everyone.map((c) => c.id))
  const under = (parent: string | null, depth: number): { c: Place; depth: number }[] => everyone.filter((c) => (c.parent && there.has(c.parent) ? c.parent : null) === parent).flatMap((c) => [{ c, depth }, ...under(c.id, depth + 1)])
  // (one being named is first, where it's seen; named, it goes to its place)
  const fresh = made.find((c) => c.id === naming), rows = [...(fresh ? [{ c: fresh, depth: 0 }] : []), ...under(null, 0)]
  const toggle = (id: string) => setTicked((s) => { const out = new Set(s); if (!out.delete(id)) out.add(id); return out })
  const chosen = rows.filter(({ c }) => ticked.has(c.id) && c.id !== naming).map(({ c }) => c)

  const create = () => { if (naming) return; const c: Place = { id: crypto.randomUUID(), name: '', parent: null }; setMade([...made, c]); setNaming(c.id) }
  const drop = () => { const id = naming; setNaming(null); setMade((m) => m.filter((c) => c.id !== id)) }
  const named = (text: string, focus: boolean) => {
    if (!naming) return
    const name = text.trim(), id = naming
    if (!name) return drop()
    setMade((m) => m.map((c) => (c.id === id ? { ...c, name } : c))); setTicked((s) => new Set(s).add(id)); setNaming(null)
    if (focus) requestAnimationFrame(() => list.current?.querySelector<HTMLElement>(`[data-to-row="${id}"]`)?.focus())
  }
  useEffect(() => { escape.current = () => { if (naming) { drop(); requestAnimationFrame(() => list.current?.querySelector<HTMLElement>('[data-to-new]')?.focus()) } return !!naming }; return () => { escape.current = () => false } })
  useEffect(() => { if (naming) { field.current?.focus(); field.current?.scrollIntoView({ block: 'nearest' }) } }, [naming])
  function add() {
    if (naming || step !== 'choose') return
    const ids = chosen.map((c) => c.id)
    keepChoice(ids)
    void sendTo(asking.id, { into: ids, made: made.filter((c) => ids.includes(c.id)) })
  }
  // (the arrows go along the rows, Space ticks, Enter adds)
  const keys = (e: KeyboardEvent<HTMLElement>) => {
    const at = (e.target as HTMLElement).closest<HTMLElement>('[data-to-row],[data-to-new]')
    if (!at || naming) return
    if (e.key === 'Enter' && at.matches('[data-to-row]')) { e.preventDefault(); if (!e.repeat) add(); return }
    const way = { ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity }[e.key]
    if (!way) return
    e.preventDefault()
    const each = [...list.current!.querySelectorAll<HTMLElement>('[data-to-row],[data-to-new]')]
    each[Math.max(0, Math.min(each.length - 1, each.indexOf(at) + way))]!.focus()
  }
  const row = 'hover:bg-accent/60 flex h-10 w-full min-w-0 items-center gap-2.5 rounded-md pr-2.5 text-left text-sm transition-colors duration-150 outline-none focus-visible:bg-accent disabled:pointer-events-none'
  const tick = (on: boolean) => <Checkbox checked={on} tabIndex={-1} aria-hidden className="pointer-events-none shrink-0" />
  const short = (name: string) => (name.length > 22 ? `${name.slice(0, 20)}…` : name)
  return (
    <>
      <DialogHeader><DialogTitle>{t('toTitle')}</DialogTitle><DialogDescription className="line-clamp-2">{asking.title || t('toMany', { n: String(n) })}</DialogDescription>
        {asking.pdf && <p data-to-pdf={asking.pdf.state} className="text-muted-foreground flex items-start gap-1.5 text-left text-xs leading-relaxed break-keep"><Paperclip className="mt-0.5 size-3.5 shrink-0" /><span className="min-w-0 break-words">{t(({ with: 'pdfWith', last: 'pdfLast', locked: 'pdfLocked', unsaved: 'pdfUnsaved' } as const)[asking.pdf.state], { name: asking.pdf.name })}</span></p>}
      </DialogHeader>
      <ScrollArea className={cn('-mx-2 max-h-[min(50dvh,24rem)] transition-opacity duration-200', still && 'opacity-55')}>
        <div ref={list} data-to-rows role="group" aria-label={t('toTitle')} className="flex flex-col" onKeyDown={keys}>
          <button type="button" role="checkbox" aria-checked={!chosen.length} data-to-row="" disabled={still} onClick={() => setTicked(new Set())} className={cn(row, 'pl-2.5')}>{tick(!chosen.length)}<Library className="text-primary size-4 shrink-0" /><span className="truncate">{t('toLibrary')}</span></button>
          <AnimatePresence initial={false}>
            {rows.map(({ c, depth }) => {
              const others = (c.shared ?? 0) - 1, pad = { paddingLeft: 10 + Math.min(depth, 6) * 14 }
              return (
                <motion.div key={c.id} layout="position" layoutScroll initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0, transition: transitions.fast }} transition={{ ...transitions.base, layout: transitions.base }} onAnimationStart={() => rowsGrow(true)} onAnimationComplete={() => rowsGrow(false)} className={cn('relative shrink-0 overflow-hidden', c.id === fresh?.id && 'z-10')}>
                  {c.id === naming ? (
                    <div className={cn(row, 'hover:bg-transparent')} style={pad}>
                      {tick(true)}<Folder className="text-primary size-4 shrink-0" />
                      <input
                        ref={field} data-to-name aria-label={t('toName')} placeholder={t('toNew')} autoComplete="off" spellCheck={false} onBlur={(e) => named(e.currentTarget.value, false)}
                        onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); e.stopPropagation(); named(e.currentTarget.value, true) } }}
                        className="border-input bg-card h-7 min-w-0 flex-1 rounded-md border px-2 text-sm outline-none"
                      />
                    </div>
                  ) : (
                    <button type="button" role="checkbox" aria-checked={ticked.has(c.id)} data-to-row={c.id} disabled={still} onClick={() => toggle(c.id)} className={row} style={pad}>
                      {tick(ticked.has(c.id))}<Folder className="text-primary size-4 shrink-0" /><Fading className="flex-1">{c.name}</Fading>
                      {others > 0 && <span data-to-shared title={t('toShared', { n: String(others) })} aria-label={t('toShared', { n: String(others) })} className="text-muted-foreground flex shrink-0 items-center gap-1 text-xs tabular-nums"><Users className="size-3.5" />{others + 1}</span>}
                    </button>
                  )}
                </motion.div>
              )
            })}
          </AnimatePresence>
          <button type="button" data-to-new disabled={!!naming || still} onClick={create} className={cn(row, 'text-muted-foreground hover:text-foreground pl-2.5 disabled:opacity-50')}><span className="size-4 shrink-0" /><FolderPlus className="size-4 shrink-0" />{t('toNew')}</button>
        </div>
      </ScrollArea>
      <div className="-mt-4"><Grows when={step === 'gone' || step === 'failed'} gap={0}><p role="status" data-to-said={step} className="pt-3 text-xs leading-relaxed break-keep">{t(step === 'gone' ? 'toGone' : asking.silent ? 'toSilent' : 'toFailed')}</p></Grows></div>
      <DialogFooter>
        <Button variant="outline" onClick={closePlace}>{t('cancel')}</Button>
        {step === 'gone' ? <Button data-to-page onClick={() => openBibcat(asking.id)}><ExternalLink /> {t('toOpen')}</Button>
          : step === 'failed' ? <><Button variant="outline" data-to-look onClick={() => openBibcat(null)}><ExternalLink /> {t('toOpen')}</Button><Button data-to-again onClick={() => void sendTo(asking.id)}><RotateCw /> {t('toAgain')}</Button></>
          : (
            <Button data-to-ok disabled={step === 'sending' || !!naming} onClick={add} className="min-w-0 max-sm:w-full">
              {step === 'sending' ? <Spinner /> : <Plus />}
              {/* (its words fade from one to the next, and its width glides: Cancel beside it goes along) */}
              <ChangingWord text={!chosen.length ? t('toAddLibrary', { n: String(n) }) : chosen.length === 1 ? t('toAddOne', { n: String(n), name: short(chosen[0]!.name) }) : t('toAddMany', { n: String(n), m: String(chosen.length) })} />
            </Button>
          )}
      </DialogFooter>
    </>
  )
}

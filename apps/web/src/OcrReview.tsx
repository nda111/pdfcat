import { Button } from '@corecat/ui/components/button'
import { Spinner } from '@corecat/ui/components/spinner'
import { cn } from 'cn'
import { Check, ChevronDown, ChevronUp, Pencil } from 'lucide-react'
import { pop, transitions } from '@corecat/ui/motion'
import { AnimatePresence, motion } from 'motion/react'
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { toast } from 'sonner'
import { useHeld } from './compact'
import type { Page } from './documents'
import { t } from './i18n'
import type { ReadWord } from './pdf/ocr-words'
import { getPage, getSource, openSource, type Source } from './pdf/source'
import { ocrFiles } from './ocr/files'
import { statsFrom, suggestions } from './ocr/suggest'
import { fixedWords, wordsIn } from './pdf/write'

type Box = { left: number; top: number; width: number; height: number }
type Shown = { text: string; doubt: boolean; box: Box; alts?: ReadWord['alts'] }
type Over = NonNullable<Page['over']>

/** Where each word read on a page is on it, in parts of it as it's shown in its file (0 to 1) */
async function shownWords(over: Over): Promise<Shown[]> {
  const source = getSource(over.sourceId)!, viewport = (await getPage(source, over.index)).getViewport({ scale: 1 }), words: ReadWord[] = await wordsIn(source.blob, over.index)
  return words.map(({ text, doubt, at, along, up, alts }) => {
    const corners = [at, [at[0] + along[0], at[1] + along[1]], [at[0] + along[0] + up[0], at[1] + along[1] + up[1]], [at[0] + up[0], at[1] + up[1]]].map(([x, y]) => viewport.convertToViewportPoint(x!, y!) as [number, number])
    const xs = corners.map((c) => c[0] / viewport.width), ys = corners.map((c) => c[1] / viewport.height), left = Math.min(...xs), top = Math.min(...ys)
    return { text, doubt, alts, box: { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top } }
  })
}

type Props = { on: boolean; pages: Page[]; /** a page has what's read on it written anew (in a file made for that) */ onFix: (pageId: string, over: Over, made: Source) => void; onReveal: (pageId: string) => void; onEnd: () => void }

/**
 * What was read in scans, looked over: each word is where it was read, those the engine isn't sure of marked; pressed, it can be written as it should be. What's
 * written is what's searched, copied and exported then, and it's undone as anything else.
 */
export function useOcrReview({ on, pages, onFix, onReveal, onEnd }: Props) {
  const [words, setWords] = useState<ReadonlyMap<string, Shown[]>>(new Map()), [editing, setEditing] = useState<{ pageId: string; k: number } | null>(null), [busy, setBusy] = useState(false)
  const read = pages.filter((p) => p.over), keys = read.map((p) => `${p.id} ${p.over!.sourceId} ${p.over!.index}`).join()
  // (all of them: how many are in doubt is told for all the pages)
  useEffect(() => {
    if (!on) return setWords(new Map())
    let gone = false
    void (async () => { for (const p of read) { const list = await shownWords(p.over!).catch((e) => { console.error(e); return [] }); if (gone) return; setWords((all) => new Map([...all, [p.id, list]])) } })()
    return () => { gone = true }
  }, [on, keys])
  const doubts = read.flatMap((p) => (words.get(p.id) ?? []).flatMap((w, k) => (w.doubt ? [{ pageId: p.id, k }] : [])))
  const go = (way: 1 | -1) => {
    const at = editing ? doubts.findIndex((d) => d.pageId === editing.pageId && d.k === editing.k) : -1, next = doubts[at < 0 ? (way > 0 ? 0 : doubts.length - 1) : (at + way + doubts.length) % doubts.length]
    if (!next) return
    setEditing(next)
    const seen = () => document.querySelector(`[data-word="${next.pageId} ${next.k}"]`)
    if (seen()) seen()!.scrollIntoView({ block: 'center', inline: 'nearest' })
    else { onReveal(next.pageId); setTimeout(() => seen()?.scrollIntoView({ block: 'center', inline: 'nearest' }), 400) }
  }
  async function write(pageId: string, k: number, text: string) {
    const page = read.find((p) => p.id === pageId), word = words.get(pageId)?.[k]
    setEditing(null)
    if (!page || !word || (text === word.text && !word.doubt)) return
    setBusy(true)
    try {
      const over = page.over!, made = await openSource(await fixedWords(getSource(over.sourceId)!.blob, over.index, { [k]: text }))
      onFix(pageId, { sourceId: made.id, index: over.index }, made)
    } catch (e) {
      console.error(e)
      toast.error(t('ocrFixFailed'))
    } finally {
      setBusy(false)
    }
  }
  const latest = useRef({ go, onEnd, editing })
  useEffect(() => { latest.current = { go, onEnd, editing } })
  // F3 or Tab: the next in doubt; Esc: done
  useEffect(() => {
    if (!on) return
    const key = (e: KeyboardEvent) => {
      if ((e.target as Element).closest?.('input, textarea, [role=dialog], [role=menu]')) return
      if (e.key === 'Escape' && !latest.current.editing) { e.preventDefault(); latest.current.onEnd() } else if (e.key === 'F3' || e.key === 'Tab') { e.preventDefault(); latest.current.go(e.shiftKey ? -1 : 1) }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [on])

  // What one in doubt may have been, in a menu under it: as long as the pointer is on it or on the menu, or it's being written
  const [stats, setStats] = useState<Awaited<ReturnType<typeof statsFrom>> | null>(null), [over, setOver] = useState<{ pageId: string; k: number } | null>(null), leaving = useRef(0)
  useEffect(() => {
    if (!on) return
    const stop = new AbortController()
    void ocrFiles(stop.signal).then((files) => statsFrom(files.words)).then((s) => { if (!stop.signal.aborted) setStats(s) }).catch(() => {})
    return () => stop.abort()
  }, [on])
  const hover = (to: { pageId: string; k: number } | null) => { clearTimeout(leaving.current); if (to) setOver(to); else leaving.current = window.setTimeout(() => setOver(null), 160) }
  const target = editing ?? over, aimed = target && words.get(target.pageId)?.[target.k], menuOpen = !!aimed?.doubt
  useHeld(!!over && menuOpen && !editing, () => setOver(null))
  const maybe = menuOpen && stats ? suggestions(stats, aimed) : []
  const layer = (page: Page): ReactNode => {
    const list = on && page.over ? words.get(page.id) : undefined
    if (!list) return null
    return (
      <div data-ocr-review className="absolute inset-0 z-[6] [container-type:size]">
        {list.map((w, k) => {
          const mine = editing?.pageId === page.id && editing.k === k, place = { left: `${w.box.left * 100}%`, top: `${w.box.top * 100}%`, width: `${w.box.width * 100}%`, height: `${w.box.height * 100}%` }
          return (
            <Fragment key={k}>
            <button
              type="button" data-word={`${page.id} ${k}`} data-doubt={w.doubt || undefined} data-text={w.text} title={w.doubt ? undefined : w.text} aria-label={w.doubt ? t('ocrDoubtWord', { text: w.text }) : w.text} onClick={() => setEditing({ pageId: page.id, k })} onPointerEnter={() => hover({ pageId: page.id, k })} onPointerLeave={() => hover(null)}
              // (once it's looked at, its mark goes away slowly)
              className={cn('absolute cursor-text rounded-[2px] outline-offset-1 transition-[background-color,box-shadow,outline-color] duration-500', w.doubt ? 'bg-amber-400/25 shadow-[inset_0_-2px_0_rgb(217_119_6)] hover:bg-amber-400/40' : 'shadow-[inset_0_-2px_0_transparent] hover:bg-primary/12 hover:outline hover:outline-primary/40')} style={place}
            />
            <AnimatePresence>{mine && (
            <WordInput key="input" text={w.text} style={{ left: place.left, top: `${(w.box.top + w.box.height / 2) * 100}%`, minWidth: `max(${place.width}, 8em)`, fontSize: `max(14px, ${w.box.height * 78}cqh)` }} onDone={(text) => void write(page.id, k, text)} onCancel={() => setEditing(null)} onNext={(way, text) => { void write(page.id, k, text); go(way) }} />
            )}</AnimatePresence>
            </Fragment>
          )
        })}
      </div>
    )
  }
  const bar = on && (
    <div key="ocr-review" data-ocr-review-bar role="group" aria-label={t('ocrReview')} className="bg-card flex h-11 shrink-0 items-center gap-2 overflow-hidden border-y px-3 text-sm">
      <span title={t('ocrDoubts', { n: String(doubts.length) })} className="text-muted-foreground min-w-0 flex-1 truncate">{busy ? <Spinner className="inline size-4" /> : null} {doubts.length ? t('ocrDoubtsShort', { n: String(doubts.length) }) : t('ocrNoDoubts')}</span>
      <Button variant="ghost" size="icon-sm" aria-label={t('ocrDoubtBefore')} title={`${t('ocrDoubtBefore')} (Shift+Tab)`} disabled={!doubts.length} onClick={() => go(-1)}><ChevronUp /></Button>
      <Button variant="ghost" size="icon-sm" aria-label={t('ocrDoubtNext')} title={`${t('ocrDoubtNext')} (Tab)`} disabled={!doubts.length} onClick={() => go(1)}><ChevronDown /></Button>
      <Button size="sm" onClick={onEnd}><Check /> {t('done')}</Button>
    </div>
  )
  const menu = target && menuOpen && (
    <WordMenu key={`${target.pageId} ${target.k}`} anchor={`[data-word="${target.pageId} ${target.k}"]`} read={aimed.text} maybe={stats ? maybe : null} onEnter={() => hover(target)} onLeave={() => hover(null)}
      onPick={(m) => { setOver(null); void write(target.pageId, target.k, m) }} onEdit={editing ? undefined : () => { setOver(null); setEditing(target) }}
    />
  )
  return { layer, bar, menu: createPortal(<AnimatePresence>{menu}</AnimatePresence>, document.body) }
}

/** A word written anew where it is: Enter keeps it (as it is, too: it's looked at then), Esc doesn't, Tab goes on to the next in doubt */
function WordInput({ text, style, onDone, onCancel, onNext }: { text: string; style: React.CSSProperties; onDone: (text: string) => void; onCancel: () => void; onNext: (way: 1 | -1, text: string) => void }) {
  const [now, setNow] = useState(text), box = useRef<HTMLInputElement>(null), done = useRef(false)
  useEffect(() => { box.current?.focus(); box.current?.select() }, [])
  const end = (then: () => void) => { if (done.current) return; done.current = true; then() }
  useHeld(true, () => end(() => onDone(now)))
  return (
    <motion.div initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96, transition: transitions.fast }} transition={transitions.base} className="absolute z-10 -translate-y-1/2" style={{ left: style.left, top: style.top, transformOrigin: 'left center' }}>
      <input
        ref={box} data-word-input aria-label={t('ocrFixWord')} value={now} spellCheck={false} onChange={(e) => setNow(e.target.value)} onBlur={() => end(() => onDone(now))}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); end(() => onDone(now)) } else if (e.key === 'Escape') { e.preventDefault(); end(onCancel) } else if (e.key === 'Tab') { e.preventDefault(); end(() => onNext(e.shiftKey ? -1 : 1, now)) } }}
        className="bg-card border-primary block rounded-[4px] border px-1.5 py-0.5 leading-tight shadow-md outline-none" style={{ fontSize: style.fontSize, minWidth: style.minWidth, width: `${Math.max(8, [...now].length + 4)}ch` }}
      />
    </motion.div>
  )
}

/** Under a word in doubt: what it may have been, the likeliest first (see ocr/suggest.ts); and writing it by hand */
function WordMenu({ anchor, read, maybe, onEnter, onLeave, onPick, onEdit }: { anchor: string; /** as it was read: picked, it's kept as it is */ read: string; maybe: string[] | null; onEnter: () => void; onLeave: () => void; onPick: (text: string) => void; onEdit?: () => void }) {
  const [at, setAt] = useState<{ left: number; top: number } | null>(null)
  // (it stays under the word as the page is scrolled)
  useLayoutEffect(() => {
    const place = () => { const r = document.querySelector(anchor)?.getBoundingClientRect(); setAt(r ? { left: r.left, top: r.bottom + 6 } : null) }
    place()
    window.addEventListener('scroll', place, true)
    return () => window.removeEventListener('scroll', place, true)
  }, [anchor])
  if (!at) return null
  const item = 'hover:bg-accent hover:text-accent-foreground flex w-full cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm outline-hidden select-none focus-visible:bg-accent'
  return (
    <motion.div
      role="menu" data-word-menu aria-label={t('ocrMaybe')} variants={pop} initial="hidden" animate="shown" exit="gone" onPointerEnter={onEnter} onPointerLeave={onLeave} onPointerDown={(e) => e.preventDefault()}
      className="bg-popover text-popover-foreground fixed z-[70] min-w-40 origin-top-left rounded-md border p-1 shadow-lg" style={{ left: at.left, top: at.top }}
    >
      <button type="button" role="menuitem" data-pick={read} className={item} onClick={() => onPick(read)}><span className="min-w-0 flex-1 truncate">{read}</span><span className="text-muted-foreground shrink-0 text-xs">{t('ocrAsRead')}</span></button>
      <div className="bg-border -mx-1 my-1 h-px" />
      <p className="text-muted-foreground px-2 pt-0.5 pb-1 text-xs">{t('ocrMaybe')}</p>
      {maybe === null ? <span className="grid place-items-center py-2"><Spinner className="size-4" /></span> : maybe.length ? maybe.map((m) => (
        <button key={m} type="button" role="menuitem" data-pick={m} className={item} onClick={() => onPick(m)}>{m}</button>
      )) : <p className="text-muted-foreground px-2 py-1.5 text-sm">{t('ocrMaybeNone')}</p>}
      {onEdit && <><div className="bg-border -mx-1 my-1 h-px" /><button type="button" role="menuitem" className={item} onClick={onEdit}><Pencil className="text-muted-foreground size-4" /> {t('ocrFixByHand')}</button></>}
    </motion.div>
  )
}

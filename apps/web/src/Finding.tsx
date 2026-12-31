import { Button } from '@corecat/ui/components/button'
import { Input } from '@corecat/ui/components/input'
import { keyOf } from '@corecat/ui/lib/keys'
import { transitions } from '@corecat/ui/motion'
import { cn } from 'cn'
import { CaseSensitive, ChevronDown, ChevronUp, WholeWord, X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useHeld } from './compact'
import type { Page } from './documents'
import { t } from './i18n'
import { useKept } from './kept'
import { turnedOn } from './markup'
import { find, type Match } from './pdf/find'

type Props = { pages: Page[]; /** it's asked for: the page view has to be there */ onOpen: () => void; /** shows a place on a page (how far down that, 0 to 1) */ onShow: (pageId: string, down: number) => void }

/** Finding text in the documents shown, in all their pages, whether they're in sight or not */
export function useFinding({ pages, onOpen, onShow }: Props) {
  const [open, setOpen] = useState(false), [sought, setSought] = useState(''), [exact, setExact] = useKept<'yes' | 'no'>('find-exact', 'no'), [words, setWords] = useKept<'yes' | 'no'>('find-words', 'no')
  const [matches, setMatches] = useState<Match[]>([]), [now, setNow] = useState<string | null>(null), [looking, setLooking] = useState(false), [bare, setBare] = useState(0)
  const field = useRef<HTMLInputElement>(null), seen = useRef('')
  // (looked through again when what's on them changes, not when they're only selected)
  const what = pages.map((p) => `${p.id} ${p.over?.sourceId ?? ''} ${JSON.stringify(p.crop ?? '')}`).join()
  useEffect(() => {
    if (!open || !sought.trim()) {
      setMatches([])
      setNow(null)
      setLooking(false)
      return
    }
    const stop = new AbortController(), all: Match[] = []
    let frame = 0
    const tell = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => { if (!stop.signal.aborted) setMatches([...all]) })
    }
    // (once it's been typed)
    const timer = setTimeout(async () => {
      setLooking(true)
      try {
        const none = await find(pages, sought, { exact: exact === 'yes', words: words === 'yes' }, (some) => { all.push(...some); tell() }, stop.signal)
        if (stop.signal.aborted) return
        setBare(none)
        setMatches([...all])
        setLooking(false)
      } catch (e) {
        console.error(e)
        if (!stop.signal.aborted) setLooking(false)
      }
    }, 160)
    return () => {
      stop.abort()
      clearTimeout(timer)
      cancelAnimationFrame(frame)
    }
  }, [open, sought, exact, words, what])

  const show = (m: Match) => {
    const page = pages.find((p) => p.id === m.pageId)
    setNow(m.key)
    if (!page) return
    const c = turnedOn(page.crop ?? { left: 0, top: 0, width: 1, height: 1 }, page.rotation), b = turnedOn(m.parts[0]!, page.rotation)
    onShow(m.pageId, Math.max(0, Math.min(1, (b.top + b.height / 2 - c.top) / c.height)))
  }
  const at = matches.findIndex((m) => m.key === now)
  const go = (by: 1 | -1) => { if (matches.length) show(matches[at < 0 ? (by > 0 ? 0 : matches.length - 1) : (at + by + matches.length) % matches.length]!) }
  // The first one there is, from the page in sight on, is shown as soon as it's found
  const about = `${sought} ${exact} ${words}`
  useEffect(() => {
    if (!matches.length || seen.current === about) return
    const top = document.querySelector('[data-preview]')?.closest('[data-scroller]')?.getBoundingClientRect().top ?? 0
    const inSight = [...document.querySelectorAll<HTMLElement>('[data-preview]')].find((e) => e.getBoundingClientRect().bottom > top + 60)?.dataset.preview, from = pages.findIndex((p) => p.id === inSight)
    const next = matches.find((m) => pages.findIndex((p) => p.id === m.pageId) >= from)
    if (!next && looking) return
    seen.current = about
    show(next ?? matches[0]!)
  }, [matches, looking, about])

  const keys = (e: KeyboardEvent) => {
    const key = keyOf(e), target = e.target as Element
    if (target.closest?.('[role=dialog], [role=menu]')) return
    const done = (act: () => void) => {
      e.preventDefault()
      e.stopPropagation()
      act()
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && key === 'f') return done(() => {
      const selected = getSelection()?.toString().replace(/\s+/g, ' ').trim() ?? ''
      if (selected && selected.length < 100) setSought(selected)
      onOpen()
      setOpen(true)
      setTimeout(() => field.current?.select())
    })
    if (!open) return
    if (key === 'f3' || ((e.ctrlKey || e.metaKey) && key === 'g')) done(() => go(e.shiftKey ? -1 : 1))
    else if (key === 'escape' && field.current?.closest('[data-find]')?.contains(target)) done(close)
  }
  const latest = useRef(keys)
  useEffect(() => { latest.current = keys })
  useEffect(() => {
    const listen = (e: KeyboardEvent) => latest.current(e)
    window.addEventListener('keydown', listen, { capture: true })
    return () => window.removeEventListener('keydown', listen, { capture: true })
  }, [])
  const close = () => {
    setOpen(false)
    seen.current = ''
  }
  useHeld(open, close)
  const byPage = useMemo(() => {
    const map = new Map<string, Match[]>()
    for (const m of matches) map.set(m.pageId, [...(map.get(m.pageId) ?? []), m])
    return map
  }, [matches])
  const toggle = (on: boolean, label: string, Icon: typeof CaseSensitive, set: () => void) => <Button type="button" variant="ghost" size="icon-xs" aria-pressed={on} aria-label={label} title={label} className={cn('text-muted-foreground', on && 'bg-selected text-primary hover:bg-selected hover:text-primary')} onClick={set}><Icon className="size-4" /></Button>
  return {
    /** what's found on a page, and which is the one gone to */
    on: (pageId: string) => ({ matches: byPage.get(pageId) ?? [], now }),
    open: () => setOpen(true),
    /** (askcat's find, view-control.ts) the words looked for, the bar open; gone on to another found one; how many, and which */
    seek: (words: string) => { setOpen(true); setSought(words) },
    step: (by: 1 | -1) => go(by),
    found: () => ({ count: matches.length, at: Math.max(0, at) + 1, looking }),
    bar: (
      <AnimatePresence>
        {open && (
          <motion.form
            key="find" data-find role="search" aria-label={t('find')} initial={{ opacity: 0, y: -14 }} animate={{ opacity: 1, y: 0, transition: transitions.base }} exit={{ opacity: 0, y: -14, transition: transitions.fast }}
            className="bg-popover absolute top-3 right-3 z-30 flex max-w-[calc(100%-1.5rem)] items-center gap-1 rounded-lg border p-1.5 shadow-lg"
            onSubmit={(e) => {
              e.preventDefault()
              go(1)
            }}
          >
            <Input
              ref={field} autoFocus aria-label={t('find')} placeholder={t('find')} value={sought} spellCheck={false} className="h-7 min-w-24 flex-1 text-sm sm:w-52" onChange={(e) => setSought(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || !e.shiftKey || e.nativeEvent.isComposing) return
                e.preventDefault()
                go(-1)
              }}
            />
            <span aria-live="polite" data-found className={cn('min-w-16 px-1 text-center text-xs whitespace-nowrap tabular-nums transition-opacity duration-200', !sought.trim() && 'opacity-0', matches.length || looking ? 'text-muted-foreground' : 'text-destructive')} title={!matches.length && !looking && bare ? t('findBare', { n: String(bare) }) : undefined}>
              {matches.length ? `${Math.max(0, at) + 1} / ${matches.length}${looking ? '+' : ''}` : looking ? t('finding') : t('findNone')}
            </span>
            {toggle(exact === 'yes', t('findExact'), CaseSensitive, () => setExact(exact === 'yes' ? 'no' : 'yes'))}
            {toggle(words === 'yes', t('findWords'), WholeWord, () => setWords(words === 'yes' ? 'no' : 'yes'))}
            <Button type="button" variant="ghost" size="icon-xs" aria-label={t('findBefore')} title={`${t('findBefore')} (Shift+Enter)`} disabled={!matches.length} onClick={() => go(-1)}><ChevronUp className="size-4" /></Button>
            <Button type="button" variant="ghost" size="icon-xs" aria-label={t('findNext')} title={`${t('findNext')} (Enter)`} disabled={!matches.length} onClick={() => go(1)}><ChevronDown className="size-4" /></Button>
            <Button type="button" variant="ghost" size="icon-xs" aria-label={t('findClose')} title={`${t('findClose')} (Esc)`} onClick={close}><X className="size-4" /></Button>
          </motion.form>
        )}
      </AnimatePresence>
    ),
  }
}

/** What's found on a page, marked on it; the one gone to stands out */
export function FoundLayer({ matches, now }: { matches: Match[]; now: string | null }) {
  const part = (n: number) => `${n * 100}%`
  // (the one of a kind gone to changes colour; all of them fade when it's closed)
  return (
    <AnimatePresence>
      {matches.length > 0 && (
        <motion.div key="found" aria-hidden exit={{ opacity: 0, transition: { duration: 0.28 } }} className="pointer-events-none absolute inset-0 mix-blend-multiply">
          {matches.flatMap((m) => m.parts.map((p, i) => (
            <span key={`${m.key} ${i}`} data-match={m.key === now ? 'now' : ''} className={cn('animate-in fade-in absolute rounded-[2px] transition-colors duration-200', m.key === now ? 'bg-[#ff9a3c]' : 'bg-[#ffe45c]')} style={{ left: part(p.left), top: part(p.top), width: part(p.width), height: part(p.height) }} />
          )))}
        </motion.div>
      )}
    </AnimatePresence>
  )
}

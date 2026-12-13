import { CrossFade } from '@corecat/ui/components/cross-fade'
import { Button } from '@corecat/ui/components/button'
import { GlideList, type Placed } from '@corecat/ui/components/glide-list'
import { ScrollArea, type ScrollAreaHandle } from '@corecat/ui/components/scroll-area'
import { Segmented } from '@corecat/ui/components/segmented'
import { SidePanel } from '@corecat/ui/components/side-panel'
import { Spinner } from '@corecat/ui/components/spinner'
import { draggedPanel } from '@corecat/ui/lib/folding'
import { fade, transitions } from '@corecat/ui/motion'
import { cn } from 'cn'
import { Fading } from './Fading'
import { ChevronRight, GalleryVertical, TableOfContents } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { OpenDocument, Page } from './documents'
import { t } from './i18n'
import { useKept } from './kept'
import { numbersOf } from './marks'
import { turnedOn } from './markup'
import { fit, FittedPage, type Fitted } from './PageView'
import { outlineOf, type Section } from './pdf/outline'
import { getSource } from './pdf/source'
import { usePageInSight, usePlaceInSight } from './reading'

type Go = (pageId: string, down: number) => void
/** Where one is in the document: its page, and that one's place among them */
type Row = { key: string; title: string; depth: number; page: Page | null; number: number; down: number; parent: string | null; holds: boolean }

/** Beside what's read: the document's sections, or its pages, small */
export function OutlinePanel({ doc, onGo, full }: { doc: OpenDocument; onGo: Go; /** all the room there is (in a drawer) */ full?: number }) {
  const [tab, setTab] = useKept<'sections' | 'pages'>('outline', 'sections'), [found, setFound] = useState<{ doc: string; rows: Row[] } | null>(null)
  // (pages changing places, or going, change it; what's marked on them doesn't)
  const what = `${doc.id} ${doc.pages.map((p) => p.id).join()}`
  useEffect(() => {
    let gone = false
    const ids = [...new Set(doc.pages.map((p) => p.sourceId))], places = new Map(doc.pages.map((p, i) => [`${p.sourceId} ${p.index}`, i]))
    Promise.all(ids.map((id) => outlineOf(getSource(id)!))).then((all) => {
      if (gone) return
      const rows: Row[] = [], add = (sections: Section[], sourceId: string, depth: number, parent: string | null) => {
        for (const s of sections) {
          const at = s.at ? places.get(`${sourceId} ${s.at.index}`) : undefined, page = at === undefined ? null : doc.pages[at]!, key = String(rows.length)
          if (!page && !s.inside.length) continue
          rows.push({ key, title: s.title, depth, page, number: (at ?? -1) + 1, down: s.at?.down ?? 0, parent, holds: s.inside.length > 0 })
          add(s.inside, sourceId, depth + 1, key)
        }
      }
      all.forEach((o, i) => add(o, ids[i]!, 0, null))
      setFound({ doc: what, rows })
    }, (e) => {
      console.error(e)
      if (!gone) setFound({ doc: what, rows: [] })
    })
    return () => { gone = true }
  }, [what])
  const now = found?.doc === what ? found : null, none = now && !now.rows.length, shown = none ? 'pages' : tab
  return (
    <SidePanel
      id="outline" side="left" full={full} title={t('outline')} heading={t(shown === 'pages' ? 'outlinePages' : 'outline')} fluid width={{ initial: 260, min: 160, max: 520 }} className="bg-card" text={{ resize: t('resize') }}
      head={(
        <span className="grid *:[grid-area:1/1]">
          <AnimatePresence initial={false}><motion.span key={shown} variants={fade} initial="hidden" animate="shown" exit="gone" className="truncate">{t(shown === 'pages' ? 'outlinePages' : 'outline')}</motion.span></AnimatePresence>
        </span>
      )}
      actions={() => (
        <Segmented
          label={t('outline')} value={shown} onChange={setTab}
          options={[{ value: 'sections', label: t('outline'), icon: TableOfContents }, { value: 'pages', label: t('outlinePages'), icon: GalleryVertical }]}
        />
      )}
    >
      {(width) => (
        <CrossFade of={doc.id} ready={(box) => !box.querySelector('[data-spinner]')} className="relative min-h-0 flex-1">
        <AnimatePresence initial={false}>
          <motion.div key={shown === 'pages' ? 'pages' : now ? 'sections' : 'reading'} variants={fade} initial="hidden" animate="shown" exit="gone" className="absolute inset-0 flex flex-col">
            {shown === 'pages' ? <Small doc={doc} width={width} onGo={onGo} /> : now ? <Sections key={now.doc} doc={doc} rows={now.rows} onGo={onGo} /> : <span className="text-muted-foreground flex items-center gap-2.5 px-4 py-3 text-xs"><Spinner className="size-4" /> {t('outlineReading')}</span>}
          </motion.div>
        </AnimatePresence>
        </CrossFade>
      )}
    </SidePanel>
  )
}

/** How far down a page as it's shown a place on it is */
const downOn = (page: Page, down: number) => {
  const crop = turnedOn(page.crop ?? { left: 0, top: 0, width: 1, height: 1 }, page.rotation)
  return page.rotation % 360 ? 0 : Math.max(0, Math.min(1, (down - crop.top) / crop.height))
}

function Sections({ doc, rows, onGo }: { doc: OpenDocument; rows: Row[]; onGo: Go }) {
  // (a long one is shown with its chapters only, to begin with)
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set(rows.length > 60 ? rows.filter((r) => r.holds).map((r) => r.key) : []))
  const byKey = useMemo(() => new Map(rows.map((r) => [r.key, r])), [rows]), numbers = useMemo(() => new Map(doc.pages.map((p, i) => [p.id, i])), [doc.pages])
  const hidden = (r: Row): boolean => { for (let at = r.parent; at !== null; at = byKey.get(at)!.parent) if (folded.has(at)) return true; return false }
  // The one being read: the last that starts above what's at the top, or a little below
  const [topId, down] = usePlaceInSight().split(' '), top = numbers.get(topId ?? '') ?? -1
  let on = rows.findLast((r) => r.page && (r.number - 1 < top || (r.number - 1 === top && downOn(doc.pages[top]!, r.down) <= Number(down) + 0.12)))
  while (on && hidden(on)) on = byKey.get(on.parent!)
  const list = useRef<HTMLUListElement>(null), fold = (key: string) => setFolded((was) => { const now = new Set(was); if (!now.delete(key)) now.add(key); return now })
  useEffect(() => { if (on) list.current?.querySelector(`[data-section-row="${on.key}"]`)?.scrollIntoView({ block: 'nearest' }) }, [on?.key])
  return (
    <ScrollArea className="flex-1">
      <ul ref={list} data-own-keys="arrows" aria-label={t('outline')} className="flex flex-col px-2 pt-1 pb-3">
        <AnimatePresence initial={false}>
          {rows.filter((r) => !hidden(r)).map((r) => (
            <motion.li key={r.key} initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="shrink-0 overflow-hidden">
              <div data-section-row={r.key} className={cn('ease-out-soft my-px flex items-stretch rounded-md transition-colors duration-300 hover:duration-100', on === r ? 'bg-selected text-primary' : 'hover:bg-accent')} style={{ paddingLeft: Math.min(r.depth, 5) * 12 }}>
                {r.holds ? (
                  <Button variant="ghost" size="icon-xs" className="my-0.5 size-6 shrink-0 hover:bg-transparent" aria-expanded={!folded.has(r.key)} aria-label={`${r.title}: ${t(folded.has(r.key) ? 'expand' : 'collapse')}`} onClick={() => fold(r.key)}>
                    <ChevronRight className={cn('ease-out-soft transition-transform duration-200', !folded.has(r.key) && 'rotate-90')} />
                  </Button>
                ) : <span className="w-6 shrink-0" />}
                <button
                  type="button" data-outline aria-current={on === r} onClick={() => (r.page ? onGo(r.page.id, downOn(doc.pages[r.number - 1] ?? r.page, r.down)) : fold(r.key))}
                  onKeyDown={(e) => {
                    const way = { ArrowUp: -1, ArrowDown: 1 }[e.key]
                    if (way) {
                      e.preventDefault()
                      const all = [...list.current!.querySelectorAll<HTMLElement>('[data-outline]')]
                      all[all.indexOf(e.currentTarget) + way]?.focus()
                    } else if (r.holds && (e.key === 'ArrowLeft') !== folded.has(r.key) && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
                      e.preventDefault()
                      fold(r.key)
                    }
                  }}
                  className="focus-visible:ring-ring flex min-w-0 flex-1 items-baseline gap-2 rounded-md py-1.5 pr-2 text-left text-[13px] leading-snug outline-none focus-visible:ring-2"
                >
                  <Fading title={r.title} className={cn('flex-1', !r.depth && 'font-medium')}>{r.title}</Fading>
                  {r.page && <span className="text-muted-foreground shrink-0 text-[11px] tabular-nums">{r.number}</span>}
                </button>
              </div>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
    </ScrollArea>
  )
}

type Item = Placed & { page: Page; number: number; fitted: Fitted }
const GAP = 14, SIDE = 14, CAPTION = 20

function Small({ doc, width, onGo }: { doc: OpenDocument; width: number; onGo: Go }) {
  const across = width > 300 ? 2 : 1, wide = (width - 2 * SIDE - (across - 1) * GAP) / across, area = useRef<ScrollAreaHandle>(null), now = usePageInSight(), counted = numbersOf(doc.pages)
  const items: Item[] = []
  let y = 6
  for (let i = 0; i < doc.pages.length; i += across) {
    const row = doc.pages.slice(i, i + across).flatMap((page, k) => { const source = getSource(page.sourceId); return source ? [{ page, number: i + k + 1, fitted: fit(page, source, Math.min(wide, 190), 260) }] : [] }), high = Math.max(0, ...row.map((r) => r.fitted.box.height))
    row.forEach((r, k) => items.push({ ...r, key: r.page.id, x: SIDE + k * (wide + GAP), y, width: wide, height: high + CAPTION }))
    y += high + CAPTION + GAP
  }
  // (dragged to another width, they're at once as big; set back to what it was, they go there with the panel)
  const held = draggedPanel() === 'outline', jump = useRef('')
  if (held) jump.current = String(width)
  const latest = useRef(items)
  useEffect(() => { latest.current = items })
  useEffect(() => {
    const item = latest.current.find((i) => i.key === now), element = area.current?.element
    if (!item || !element || (item.y >= element.scrollTop && item.y + item.height <= element.scrollTop + element.clientHeight)) return
    element.scrollTo({ top: item.y - (element.clientHeight - item.height) / 2, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
  }, [now])
  return (
    <ScrollArea ref={area} label={t('outlinePages')} className="flex-1">
      <GlideList items={items} width="100%" height={y} glide={transitions.panel} jump={jump.current}>
        {({ page, number, fitted }) => (
          <button type="button" data-small={number} aria-current={now === page.id} aria-label={t('pageNumber', { n: String(number) })} onClick={() => onGo(page.id, 0)} className="group/small flex w-full flex-col items-center gap-1 outline-none">
            <span className={cn('ease-out-soft grid rounded-[3px] ring-offset-2 ring-offset-[var(--card)] transition-shadow duration-200 group-focus-visible/small:ring-2', now === page.id ? 'ring-primary ring-2' : 'group-hover/small:ring-primary/40 group-hover/small:ring-2')}><FittedPage page={page} source={getSource(page.sourceId)!} fitted={fitted} counted={counted.get(page.id)} glides={!held} /></span>
            <span className={cn('text-xs leading-4 tabular-nums transition-colors duration-200', now === page.id ? 'text-primary font-medium' : 'text-muted-foreground')}>{number}</span>
          </button>
        )}
      </GlideList>
    </ScrollArea>
  )
}

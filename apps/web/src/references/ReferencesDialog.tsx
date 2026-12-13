import { Button } from '@corecat/ui/components/button'
import { Checkbox } from '@corecat/ui/components/checkbox'
import { ChoiceMenu } from '@corecat/ui/components/choice-menu'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@corecat/ui/components/dialog'
import { Input } from '@corecat/ui/components/input'
import { ScrollArea, type ScrollAreaHandle } from '@corecat/ui/components/scroll-area'
import { Spinner } from '@corecat/ui/components/spinner'
import { Widest } from '@corecat/ui/components/widest'
import { press } from '@corecat/ui/lib/press'
import { fade, transitions } from '@corecat/ui/motion'
import { cn } from 'cn'
import { ArrowLeft, BookText, ChevronDown, ExternalLink, FileText, MessageSquarePlus, Pencil, RotateCw, Share, TextSearch } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { LinkDialog } from '../dialogs'
import type { OpenDocument } from '../documents'
import { currentLang, LANGS, t, type Lang } from '../i18n'
import { isAbort, jobStore } from '../jobs'
import { recall, VERDICTS, type Verdict } from './check'
import { authorsOf, outIn } from './compare'
import type { Cited } from './list'
import { SOURCES } from './lookup'
import { bibFile, remarksOn, worksOf, writeReport } from './report'
import { BibcatButton } from '../bibcat'
import { saveBib } from './bibtex'
import { NO_EXTENSIONS } from '../compact'
import { ReportMenu } from './ReportMenu'
import { correct, mostlyElse, readList, setAll, setItem, setOn, setStep, start, useReview, verdictOf, type Item, type Review } from './store'
import { LOOKS, VerdictBadge } from './verdicts'

type Props = {
  /** whose references they are; null: it's closed */
  doc: OpenDocument | null
  onClose: () => void
  onShow: (pageId: string, down: number) => void
  /** a report written as a PDF, to be looked at here */
  onOpen: (file: File) => void
}
const NAMES = Object.values(SOURCES).map((s) => s.name).join(', ')

/** A document's references: those read in it, then what came of looking them up */
export function ReferencesDialog({ doc, ...props }: Props) {
  const [last, setLast] = useState(doc), [anyway, setAnyway] = useState(false), [link, setLink] = useState<string | null>(null), which = doc ?? last
  if (doc && doc.id !== last?.id) { setLast(doc); setAnyway(false) }
  const review = useReview(which?.id ?? null)
  useEffect(() => {
    if (doc) readList(doc).catch((e) => { console.error(e); props.onClose() })
  }, [doc?.id])
  if (!which) return null
  const web = review?.step === 'list' && !review.none && mostlyElse(review.items) && !anyway, small = !review || !!review.none || web
  return (
    <Dialog open={!!doc} onOpenChange={(open) => { if (!open) props.onClose() }}>
      <DialogContent showCloseButton={false} {...(small ? {} : { 'aria-describedby': undefined })} className={cn('gap-0 overflow-hidden p-0', small ? 'sm:max-w-lg' : 'flex h-[min(860px,90vh)] flex-col sm:max-w-[min(1000px,94vw)]')}>
        {!review ? <div className="flex items-center gap-3 p-6"><Spinner className="size-5" /><DialogTitle className="text-base font-medium">{t('refReading')}</DialogTitle></div>
          : small ? (
            <div className="flex flex-col gap-5 p-6">
              <DialogHeader>
                <DialogTitle>{t(web ? 'refMostlyWebTitle' : 'refNoneTitle')}</DialogTitle>
                <DialogDescription className="leading-relaxed break-keep">{web ? t('refMostlyWeb', { name: review.name, n: String(review.items.filter((i) => i.ref.kind === 'web' || i.ref.kind === 'software').length), all: String(review.items.length) }) : t(review.none === 'noText' ? 'refNoText' : 'refNoList', { name: review.name })}</DialogDescription>
              </DialogHeader>
              <DialogFooter>{web && <Button variant="outline" onClick={() => setAnyway(true)}>{t('refGoOn')}</Button>}<Button autoFocus onClick={props.onClose}>{t('refClose')}</Button></DialogFooter>
            </div>
          ) : (
            <AnimatePresence mode="wait" initial={false}>
              <motion.div key={review.step} variants={fade} initial="hidden" animate="shown" exit="gone" className="flex min-h-0 flex-1 flex-col">
                {review.step === 'list' ? <List review={review} doc={which} onClose={props.onClose} onLink={setLink} /> : <Results review={review} doc={which} {...props} onLink={setLink} />}
              </motion.div>
            </AnimatePresence>
          )}
        <LinkDialog url={link} onClose={() => setLink(null)} />
      </DialogContent>
    </Dialog>
  )
}

function Head({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="flex shrink-0 flex-col gap-3 border-b px-6 pt-5 pb-4"><DialogTitle className="truncate pr-2 leading-snug" title={title}>{title}</DialogTitle>{children}</div>
}
const Tag = ({ children, className }: { children: ReactNode; className?: string }) => <span data-kind className={cn('text-muted-foreground shrink-0 rounded-full border px-2 py-px text-[11px] whitespace-nowrap', className)}>{children}</span>

// ---- before: what was read
function List({ review, doc, onClose, onLink }: { review: Review; doc: OpenDocument; onClose: () => void; onLink: (url: string) => void }) {
  const [editing, setEditing] = useState<string | null>(null), on = review.items.filter((i) => i.on).length, todo = review.items.filter((i) => i.on && (!i.result || i.result.why === 'failed')).length, checked = review.items.some((i) => i.result)
  const go = () => void start(review.docId).catch((e) => { if (!isAbort(e)) console.error(e) })
  // Pressed, one is taken in or left out; dragged on, so are those up to the pointer; with Shift, those from the last one pressed
  const area = useRef<ScrollAreaHandle>(null), list = useRef<HTMLUListElement>(null), from = useRef<number | null>(null), stop = useRef<() => void>(undefined)
  useEffect(() => () => stop.current?.(), [])
  function down(e: PointerEvent, at: number) {
    if (e.button !== 0 || (e.target as Element).closest('input, [data-edit], [data-own]')) return
    // (a finger may be scrolling: it's a tap that ticks it, and held, then dragged, it ticks those it goes over)
    const finger = e.pointerType === 'touch'
    if (!finger) e.preventDefault()
    const { items, docId } = review, before = new Map(items.map((i) => [i.ref.id, i.on])), start = e.shiftKey && from.current !== null && from.current < items.length ? from.current : at, to = e.shiftKey && start !== at ? items[start]!.on : !items[at]!.on
    const upTo = (end: number) => setOn(docId, new Map(items.map((i, n) => [i.ref.id, n >= Math.min(start, end) && n <= Math.max(start, end) ? to : before.get(i.ref.id)!])))
    from.current = at
    if (!finger) upTo(at)
    let last = at
    stop.current?.()
    stop.current = press(e, {
      slack: 4, scroller: area.current!.element, ...(finger && { click: () => upTo(at), start: () => upTo(at) }),
      move: ({ y }) => {
        const rows = [...list.current!.children], found = rows.findIndex((r) => r.getBoundingClientRect().bottom > y), now = found < 0 ? rows.length - 1 : found
        if (now !== last) upTo(last = now)
      },
    })
  }
  return (
    <>
      <Head title={t('refListTitle', { name: review.name })}>
        <div className="text-muted-foreground flex items-center gap-3 text-sm">
          <label className="text-foreground flex shrink-0 cursor-pointer items-center gap-2"><Checkbox checked={on === review.items.length ? true : on ? 'indeterminate' : false} onCheckedChange={(to) => setAll(review.docId, to === true)} /> {t('refAllOn')}</label>
          <span className="tabular-nums">{on} / {review.items.length}</span>
          <Button variant="ghost" size="icon-sm" className="ml-auto" aria-label={t('refReread')} title={t('refReread')} onClick={() => void readList(doc, true).catch(console.error)}><RotateCw /></Button>
        </div>
      </Head>
      <ScrollArea ref={area} className="min-h-0 flex-1" label={t('reference')}>
        <ul ref={list} className="flex flex-col px-3 py-2 select-none">
          {review.items.map((i, at) => {
            const { ref } = i, open = editing === ref.id
            return (
              <li key={ref.id} data-ref={ref.id} onPointerDown={(e) => down(e, at)} className={cn('cursor-pointer rounded-md px-3 py-2.5 transition-colors duration-200', open ? 'bg-muted' : 'hover:bg-muted/70')}>
                <div className="flex items-start gap-3">
                  <Checkbox aria-label={ref.title || ref.text} checked={i.on} onClick={(e) => { if (e.detail) e.preventDefault() }} onCheckedChange={(to) => setItem(review.docId, ref.id, { on: to === true })} className="mt-0.5" />
                  <span className="text-muted-foreground w-7 shrink-0 text-right text-sm tabular-nums max-sm:w-5">{ref.label || at + 1}</span>
                  <div className={cn('min-w-0 flex-1 transition-opacity duration-200', !i.on && 'opacity-45')}>
                    <p className={cn('text-sm leading-snug font-medium break-words', !ref.title && 'text-destructive')}>{ref.title || t('refUntitled')}</p>
                    <p className={cn('text-muted-foreground mt-0.5 text-xs break-words', !open && 'max-sm:hidden')}>{[ref.authors, [ref.venue, ref.year].filter(Boolean).join(' ')].filter(Boolean).join(' · ')}{(() => {
                      // (as it's written there; where it isn't, as it was found)
                      const found = i.result?.found ?? recall(ref.text)?.found, doi = ref.doi || (!ref.arxiv && found?.doi), name = doi || (ref.arxiv && `arXiv:${ref.arxiv}`)
                      return name && <>{ref.authors || ref.venue || ref.year ? ' · ' : ''}<button type="button" data-own className="text-primary fades-underline focus-visible:ring-ring/50 rounded-xs text-left break-all outline-none focus-visible:ring-3" onClick={() => onLink(doi ? `https://doi.org/${doi}` : `https://arxiv.org/abs/${ref.arxiv}`)}>{name}</button></>
                    })()}</p>
                  </div>
                  {/* (checked before, here or where it's cited) */}
                  {(() => { const verdict = verdictOf(i) ?? recall(ref.text)?.verdict; return verdict && <VerdictBadge verdict={verdict} /> })()}
                  <Tag className="max-sm:hidden">{t(`refKind_${ref.kind}`)}</Tag>
                  <Button data-own variant="ghost" size="icon-xs" aria-expanded={open} aria-label={`${t('refEdit')}: ${ref.title || ref.text.slice(0, 40)}`} title={t('refEdit')} className={cn('text-muted-foreground', open && 'bg-accent text-foreground')} onClick={() => setEditing(open ? null : ref.id)}><Pencil className="max-sm:hidden" /><ChevronDown className={cn('transition-transform sm:hidden', open && 'rotate-180')} /></Button>
                </div>
                <AnimatePresence initial={false}>
                  {open && (
                    <motion.div key="edit" data-edit initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={transitions.base} className="cursor-default overflow-hidden">
                      <div className="grid grid-cols-[auto_1fr_auto_1fr] items-center gap-x-3 gap-y-2 p-1 pt-3 pl-17 text-xs max-sm:grid-cols-[auto_1fr] max-sm:pl-1 max-sm:*:last:col-span-1">
                        <p className="text-muted-foreground col-span-4 leading-relaxed break-words select-text">{ref.text}</p>
                        {(['title', 'authors', 'year', 'doi', 'arxiv'] as (keyof Cited & ('title' | 'authors' | 'year' | 'doi' | 'arxiv'))[]).map((field) => (
                          <label key={field} className={cn('contents', field === 'title' || field === 'authors' ? '*:last:col-span-3' : '')}>
                            <span className="text-muted-foreground whitespace-nowrap">{t(`refField_${field}`)}</span>
                            <Input value={ref[field]} className="bg-background h-8 text-xs" spellCheck={false} onChange={(e) => correct(review.docId, ref.id, { [field]: e.target.value })} />
                          </label>
                        ))}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </li>
            )
          })}
        </ul>
      </ScrollArea>
      <div className="bg-muted/50 flex shrink-0 flex-wrap items-center gap-x-6 gap-y-3 border-t px-6 py-4">
        <p className="text-muted-foreground min-w-60 flex-1 text-xs leading-relaxed break-keep">{t('refSends', { names: NAMES })}</p>
        <div className="flex gap-2 max-sm:grid max-sm:w-full max-sm:grid-cols-[auto_1fr]">
          {/* (those taken in, as they're written: as found where they were looked up, for those checked) */}
          <Button variant="outline" disabled={!on} title={t('bibRefsText')} onClick={() => void bibFile(review, review.items.filter((i) => i.on)).text().then((text) => saveBib(text, `${review.name} references`, doc)).then((saved) => { if (saved && !NO_EXTENSIONS) toast.success(t('bibSaved')) }, (e) => { console.error(e); toast.error(t('refReportFailed')) })}><BookText /> BibTeX</Button>
          <BibcatButton works={() => worksOf(review.items.filter((i) => i.on))} className="max-sm:flex" />
          {checked && !todo ? <Button className="max-sm:col-span-2" onClick={() => setStep(review.docId, 'results')}>{t('refSummary')}</Button> : <><Button variant="outline" onClick={onClose}>{t('cancel')}</Button><Button disabled={!todo} onClick={go}>{t('refStart', { n: String(todo) })}</Button></>}
        </div>
      </div>
    </>
  )
}

// ---- after: what came of it
function Results({ review, doc, onClose, onShow, onLink, onOpen }: { review: Review; doc: OpenDocument; onLink: (url: string) => void } & Omit<Props, 'doc'>) {
  const [filter, setFilter] = useState<Verdict | 'all'>('all'), items = review.items.filter((i) => i.on), done = items.filter((i) => i.result), failed = items.filter((i) => i.result?.why === 'failed').length
  const counts = useMemo(() => Object.fromEntries(VERDICTS.map((v) => [v, items.filter((i) => verdictOf(i) === v).length])) as Record<Verdict, number>, [review])
  // (those to be looked at first, when all are known)
  const shown = items.filter((i) => filter === 'all' || verdictOf(i) === filter)
  const go = () => void start(review.docId).catch((e) => { if (!isAbort(e)) console.error(e) })
  const stop = () => jobStore.get().find((j) => j.kind === 'references' && j.name === review.name)?.cancel()
  const chip = (value: Verdict | 'all', n: number) => {
    const look = value === 'all' ? null : LOOKS[value], on = filter === value
    return (
      <button
        key={value} type="button" role="radio" aria-checked={on} disabled={value !== 'all' && !n} onClick={() => setFilter(on ? 'all' : value)}
        className={cn('ease-out-soft focus-visible:ring-ring/50 flex min-w-20 flex-1 flex-col items-start gap-0.5 rounded-lg border px-3 py-2 text-left max-sm:min-w-0 max-sm:basis-[30%] max-sm:px-2 max-sm:py-1.5 transition-[border-color,background-color,opacity] duration-200 outline-none focus-visible:ring-3 disabled:opacity-45', on ? cn('border-current', look?.ink, look?.soft ?? 'bg-muted') : 'hover:bg-muted')}
      >
        <span className={cn('flex items-center gap-1.5 text-lg leading-tight font-semibold tabular-nums', look?.ink)}>{look && <look.icon className="size-4" />}{n}</span>
        <span className="text-muted-foreground max-w-full truncate text-xs whitespace-nowrap">{value === 'all' ? t('refEvery') : t(`ref_${value}`)}</span>
      </button>
    )
  }
  return (
    <>
      <Head title={t('refResultTitle', { name: review.name })}>
        <div role="radiogroup" aria-label={t('refFilter')} className="flex flex-wrap gap-2">{chip('all', items.length)}{VERDICTS.map((v) => chip(v, counts[v]))}</div>
        <AnimatePresence initial={false}>
          {review.running && (
            <motion.div key="going" initial={{ height: 0, opacity: 0 }} animate={{ height: 28, opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={transitions.base} className="flex items-center gap-3 overflow-hidden text-xs">
              <div role="progressbar" aria-valuenow={done.length} aria-valuemin={0} aria-valuemax={items.length} aria-label={t('refChecking')} className="bg-secondary h-1.5 flex-1 overflow-hidden rounded-full"><motion.div className="bg-primary h-full rounded-full" initial={false} animate={{ width: `${(100 * done.length) / items.length}%` }} transition={transitions.base} /></div>
              <span className="text-muted-foreground tabular-nums">{done.length} / {items.length}</span> <Button size="xs" variant="ghost" onClick={stop}>{t('refStop')}</Button>
            </motion.div>
          )}
        </AnimatePresence>
      </Head>
      <ScrollArea className="min-h-0 flex-1" label={t('reference')}>
        <ul className="flex flex-col gap-2 px-6 py-4">
          {shown.map((i) => <Result key={i.ref.id} docId={review.docId} item={i} number={i.ref.label || String(review.items.indexOf(i) + 1)} onLink={onLink} onShow={() => { onClose(); onShow(doc.pages.some((p) => p.id === i.pageId) ? i.pageId : '', i.down) }} />)}
        </ul>
      </ScrollArea>
      <div className="bg-muted/50 flex shrink-0 flex-wrap items-center gap-2 border-t px-6 py-3.5">
        <Button variant="ghost" size="sm" disabled={review.running} onClick={() => setStep(review.docId, 'list')}><ArrowLeft /> {t('refBack')}</Button>
        {failed > 0 && !review.running && <Button variant="outline" size="sm" onClick={go}><RotateCw /> {t('refAgain', { n: String(failed) })}</Button>}
        <div className="ml-auto flex flex-wrap gap-2 max-sm:grid max-sm:w-full max-sm:grid-cols-[auto_1fr]">
          {/* (those of the kind chosen above, or all) */}
          <Button variant="outline" disabled={!shown.some((i) => i.result)} title={t('bibShownText')} onClick={() => void bibFile(review, shown.filter((i) => i.result)).text().then((text) => saveBib(text, `${review.name} ${filter === 'all' ? 'references' : t(`ref_${filter}`)}`, doc)).then((saved) => { if (saved && !NO_EXTENSIONS) toast.success(t('bibSaved')) }, (e) => { console.error(e); toast.error(t('refReportFailed')) })}><BookText /> BibTeX</Button>
          <BibcatButton works={() => worksOf(shown.filter((i) => i.result))} className="max-sm:flex" />
          <Button variant="outline" onClick={onClose}>{t('refClose')}</Button><ReportMenu bib title={t('refReport')} name={review.name} from={doc} write={(as, lang) => writeReport(review, as, lang)} disabled={!done.length || !!review.running} onOpen={onOpen} /></div>
      </div>
    </>
  )
}

function Result({ docId, item, number, onShow, onLink }: { docId: string; item: Item; number: string; onShow: () => void; onLink: (url: string) => void }) {
  // (on a phone, what it says and what was found are under it, opened when asked for)
  const { ref, result: r, own } = item, verdict = verdictOf(item), [noting, setNoting] = useState(false), [open, setOpen] = useState(false), field = 'grid grid-cols-[4rem_1fr_1fr] gap-x-4 text-xs'
  const differs = (name: 'title' | 'authors' | 'year') => r?.differences.some((d) => d.field === name)
  const row = (name: 'title' | 'authors' | 'year', cited: string, found: string) => {
    const off = differs(name)
    return (
      <div key={name} data-field={name} data-differs={off || undefined} className={cn(field, 'py-1')}>
        <span className="text-muted-foreground">{t(`refField_${name}`)}</span>
        <span className={cn('break-words', off && 'decoration-[light-dark(#b42318,#ff8a7d)] bg-[light-dark(#b42318,#ff8a7d)]/10 -mx-1 rounded-sm px-1 line-through')}>{cited || '–'}</span>
        <span className={cn('break-words', off && 'bg-[light-dark(#1e7b45,#6fce95)]/14 -mx-1 rounded-sm px-1 font-medium')}>{found || '–'}</span>
      </div>
    )
  }
  return (
    <li data-ref={ref.id} data-verdict-of={verdict} className="rounded-lg border px-4 py-3 max-sm:px-3">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <span className="text-muted-foreground w-7 shrink-0 pt-0.5 text-right text-sm tabular-nums max-sm:w-5">{number}</span>
        <div className="min-w-0 flex-1 max-sm:basis-[calc(100%-2rem)]">
          <p className={cn('text-sm leading-relaxed break-words select-text', !open && 'max-sm:line-clamp-2')} onClick={() => setOpen(!open)}>{ref.text.replace(/^\s*(\[[^\]]*\]|\(?\d{1,3}[.)])\s*/, '')}</p>
        </div>
        <Tag className="max-sm:ml-8">{t(`refKind_${r?.kind ?? ref.kind}`)}</Tag>
        {verdict && r ? (
          <ChoiceMenu<Verdict | 'auto'> label={t('refVerdict')} value={own ?? 'auto'} options={[{ value: 'auto', label: t('refAsApp', { verdict: t(`ref_${r.verdict}`) }) }, ...VERDICTS.map((v) => ({ value: v, label: t(`ref_${v}`) }))]} onChange={(to) => setItem(docId, ref.id, { own: to === 'auto' ? undefined : to })}>
            <button type="button" aria-label={t('refSetVerdict', { verdict: t(`ref_${verdict}`) })} className="focus-visible:ring-ring/50 group flex shrink-0 items-center gap-0.5 rounded-full outline-none focus-visible:ring-3"><VerdictBadge verdict={verdict} /><ChevronDown className="text-muted-foreground size-3.5 opacity-50 transition-opacity duration-200 group-hover:opacity-100" /></button>
          </ChoiceMenu>
        ) : <span className="text-muted-foreground flex items-center gap-1.5 text-xs"><Spinner className="size-3.5" /> {t('refWaiting')}</span>}
        {r && <Button variant="ghost" size="icon-xs" aria-expanded={open} aria-label={t('refDetails')} className="text-muted-foreground ml-auto sm:hidden" onClick={() => setOpen(!open)}><ChevronDown className={cn('transition-transform', open && 'rotate-180')} /></Button>}
      </div>
      {r && (
        <motion.div variants={fade} initial="hidden" animate="shown" className={cn('mt-2 flex flex-col gap-2 pl-10 max-sm:pl-0', !open && 'max-sm:hidden')}>
          {remarksOn(r, t).map((m) => <p key={m} data-remark className={cn('text-xs font-medium break-words', LOOKS[r.wrongId || r.verdict === 'retracted' ? (r.verdict === 'retracted' ? 'retracted' : 'differs') : 'unsure'].ink)}>{m}</p>)}
          {r.verdict === 'missing' && <p className="text-muted-foreground text-xs break-keep">{t('refNotFoundText')}</p>}
          {r.found && (r.verdict === 'confirmed' ? <p className="text-muted-foreground text-xs break-words">{[r.found.title, outIn(r.found)].filter(Boolean).join(' · ')}</p> : (
            <div className="bg-muted/60 rounded-md px-3 py-2 select-text">
              <div className={cn(field, 'text-muted-foreground border-b pb-1.5 font-medium')}><span /><span>{t('refCitedAs')}</span><span>{t('refFoundAs')}</span></div>
              {row('title', ref.title, r.found.title)}{row('authors', ref.authors, authorsOf(r.found))}{row('year', ref.year, String(r.found.year ?? ''))}
              <div className={cn(field, 'py-1')}><span className="text-muted-foreground">{t('refVenue')}</span><span className="break-words">{ref.venue || '–'}</span><span className="break-words">{r.found.venue || '–'}</span></div>
            </div>
          ))}
          <div className="text-muted-foreground -ml-2 flex flex-wrap items-center gap-x-1 gap-y-1 text-xs">
            <Button size="xs" variant="ghost" onClick={onShow}><TextSearch /> {t('refShow')}</Button>
            {r.found?.url && <Button size="xs" variant="ghost" title={r.found.url} onClick={() => onLink(r.found!.url)}><ExternalLink /> {r.found.doi ? 'DOI' : SOURCES[r.found.source].name}</Button>}
            {!noting && !item.note && <Button size="xs" variant="ghost" onClick={() => setNoting(true)}><MessageSquarePlus /> {t('refAddNote')}</Button>}
            <span className="ml-auto">{own && <span data-by-hand className="text-foreground mr-2 font-medium">{t('refByHand')}</span>}{r.asked.map((a) => `${SOURCES[a.source].name} ${t(`refAnswer_${a.answer}`)}`).join(' · ')}</span>
          </div>
          {(noting || item.note) && <Input autoFocus={noting} aria-label={t('refNote')} placeholder={t('refNote')} value={item.note ?? ''} onChange={(e) => setItem(docId, ref.id, { note: e.target.value })} onBlur={() => setNoting(false)} className="h-8 text-xs" />}
        </motion.div>
      )}
    </li>
  )
}

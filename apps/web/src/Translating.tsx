// Translation by askcat (task 109, 3): text selected, or a whole page, put into English or Korean: into the person's own language
// (pdfcat's), or, already in it, into the other; the person can pick the other too. From the pages' right-click menu, and from the Ask
// askcat tool's bar. A selection's is shown in a popover by it, the original above the translation, both short enough to read side
// by side; a page's in a panel at the right of the window, the page itself to its left as the original (a layer over the page would
// hide what it translates, and a translation seldom fits the original's lines). Nothing is written into the PDF: it can be copied, or
// kept as a note beside the PDF in My files (notes.ts). It's askcat's: its cornflower and mark, not pdfcat's red.
// What it needs of the model: text only, for a page or selection with text; for a scanned page with none, a model that sees pictures
// (said so when the one chosen can't). Not for a locked PDF: what's in it isn't sent anywhere unlocked.
import type { AskPart, AskRun, AskState, AskStatus } from '@corecat/client'
import { ASK_WORDS, AskcatMark } from '@corecat/ui/ask'
import type { MenuItem } from '@corecat/ui/components/action-menu'
import { Button } from '@corecat/ui/components/button'
import { Spinner } from '@corecat/ui/components/spinner'
import { Check, Copy, Languages, NotebookPen, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { toast } from 'sonner'
import { ask, useAskShown } from './askcat'
import { partPicture, partText } from './Asking'
import type { OpenDocument, Page } from './documents'
import { nodeAt, type Node } from './drive'
import { currentLang, t, useLang, type Lang } from './i18n'
import { keepNote, notesName } from './notes'
import { langOf, MOST, promptFor, targetFor } from './translate'
import { selectedIn } from './text-selection'

type Anchor = { left: number; top: number; right: number; bottom: number }
const WHOLE = { left: 0, top: 0, width: 1, height: 1 }
/** Translating's mark, in askcat's ink: it's askcat's */
const TranslateIcon = ({ className }: { className?: string }) => <Languages className={`text-[light-dark(#4a72d8,#8fb0f3)] ${className ?? ''}`} />

type Job = {
  key: number; kind: 'selection' | 'page'; doc: OpenDocument; page: Page; n: number; about: string
  /** the original's words ('' on a page with none: its picture is sent) */
  text: string
  to: Lang
  /** where a selection is now (it moves as the pages do) */
  anchor?: () => Anchor | null
}

/** The page shown the most of, in the window */
function pageInSight(): string | undefined {
  let best: string | undefined, most = 0
  for (const el of document.querySelectorAll<HTMLElement>('[data-preview]')) {
    const r = el.getBoundingClientRect(), seen = Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) * Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0))
    if (seen > most) { most = seen; best = el.dataset.preview }
  }
  return best
}

export function useTranslating({ docs }: { docs: OpenDocument[] }) {
  const shown = useAskShown(), [job, setJob] = useState<Job | null>(null), count = useRef(0), [making, setMaking] = useState(false)
  const docOf = (page: Page) => docs.find((d) => d.pages.some((p) => p.id === page.id))
  const pageOf = (id?: string) => docs.flatMap((d) => d.pages).find((p) => p.id === id)
  const locked = (doc?: OpenDocument) => !!nodeAt(doc?.shelf)?.locked

  /** Text selected on a page: by it */
  function selection(pageId: string | undefined, text: string) {
    const page = pageOf(pageId), doc = page && docOf(page)
    if (!page || !doc || !text.trim()) return
    if (locked(doc)) return void toast.info(t('askLocked'))
    const range = getSelection()?.rangeCount ? getSelection()!.getRangeAt(0).cloneRange() : null
    const n = doc.pages.indexOf(page) + 1, words = text.replace(/[ \t]+/g, ' ').trim().slice(0, MOST)
    setJob({
      key: ++count.current, kind: 'selection', doc, page, n, about: t('askSelection', { n: String(n) }), text: words, to: targetFor(words, currentLang()),
      anchor: range ? () => { const r = range.getBoundingClientRect(); return r.width || r.height ? r : null } : undefined,
    })
  }

  /** A whole page, as it's shown: in the panel */
  async function page(pageId: string | undefined) {
    const page = pageOf(pageId), doc = page && docOf(page)
    if (!page || !doc) return
    if (locked(doc)) return void toast.info(t('askLocked'))
    setMaking(true)
    try {
      const n = doc.pages.indexOf(page) + 1, words = (await partText(page, WHOLE).catch(() => '')).slice(0, MOST)
      setJob({ key: ++count.current, kind: 'page', doc, page, n, about: t('trPage', { n: String(n) }), text: words, to: targetFor(words, currentLang()) })
    } finally {
      setMaking(false)
    }
  }

  return {
    /** The menu's row, for what's under the pointer: text selected, else the page */
    item: (under: { pageId?: string; text: string }): MenuItem | null => {
      const at = pageOf(under.pageId)
      if (!shown || !at || locked(docOf(at))) return null
      return under.text
        ? { label: t('trSelection'), icon: TranslateIcon, focuses: true, run: () => selection(under.pageId, under.text) }
        : { label: t('trPageItem'), icon: TranslateIcon, focuses: true, run: () => void page(under.pageId) }
    },
    /** For the Ask askcat tool's bar: text selected, else the page shown the most of */
    button: shown && (
      <Button key="translate" variant="outline" size="sm" data-translate-button disabled={making} title={t('trHint')}
        onClick={() => { const s = selectedIn().filter((x) => x.text.trim()); if (s.length) selection(s[0]!.pageId, s.map((x) => x.text).join('\n')); else void page(pageInSight()) }}>
        {making ? <Spinner className="size-4" /> : <TranslateIcon />} {t('trButton')}
      </Button>
    ),
    view: shown && job && (
      <Translation key={job.key} job={job} node={locked(job.doc) ? undefined : nodeAt(job.doc.shelf)} onTo={(to) => setJob({ ...job, to })} onClose={() => setJob(null)} />
    ),
  }
}

function Translation({ job, node, onTo, onClose }: { job: Job; node?: Node; onTo: (to: Lang) => void; onClose: () => void }) {
  const lang = (useLang(), currentLang()), words = ASK_WORDS[lang]
  const [state, setState] = useState<AskState | null>(null), [cannot, setCannot] = useState(''), [kept, setKept] = useState<'no' | 'keeping' | 'yes'>('no')

  // (asked again for each language it's to go into)
  useEffect(() => {
    let gone = false, run: AskRun | null = null
    setState(null); setCannot(''); setKept('no')
    void (async () => {
      try {
        const s: AskStatus = await ask.status().catch(() => ({ ready: false, why: 'offline' }))
        if (gone) return
        const picture = !job.text.trim()
        // (a page with no text is sent as its picture: only to a model that sees; text needs no sight)
        if (!s.ready && !(s.why === 'no-sight' && !picture)) return setCannot(s.why === 'no-sight' ? t('trNoSight') : s.why === 'account' ? words.notForAccount : s.why === 'no-model' ? words.noModel : words.offline)
        const context: AskPart[] = picture
          ? [await ask.picture(await partPicture(job.page, WHOLE, new AbortController().signal), job.about)]
          : [{ kind: 'text', text: job.text, label: job.about }]
        if (gone) return
        run = ask.start({ prompt: promptFor(job.to, picture ? 'picture' : 'text'), context, lang, keep: false })
        for await (const now of run) { if (gone) break; setState(now) }
      } catch (e) {
        console.error(e)
        if (!gone) setCannot(t('trFailed'))
      }
    })()
    return () => { gone = true; if (run && !run.state?.done) void run.stop().catch(() => {}) }
  }, [job.key, job.to])

  // (the Markdown drawn by corecat's, loaded only once a translation's to be shown)
  const [Md, setMd] = useState<typeof import('@corecat/ui/markdown').Markdown | null>(null)
  useEffect(() => { if (!Md) void import('@corecat/ui/markdown').then((m) => setMd(() => m.Markdown), (e) => console.error(e)) }, [Md])

  // (a selection's: by it, below if there's room, else above, as the pages move; a page's: on the window's other side from the page,
  // the right if it's on the left, so the original stays in sight)
  const box = useRef<HTMLDivElement>(null), placed = useRef<Anchor | null>(null)
  const [place, setPlace] = useState<CSSProperties>(() => {
    if (job.anchor) return { position: 'fixed', visibility: 'hidden' }
    const r = document.querySelector(`[data-preview="${CSS.escape(job.page.id)}"]`)?.getBoundingClientRect(), right = !r || r.left + r.width / 2 < window.innerWidth / 2
    return { position: 'fixed', ...(right ? { right: 8 } : { left: 8 }), top: 56, bottom: 8, width: 'min(460px, calc(100vw - 16px))', zIndex: 50 }
  })
  useLayoutEffect(() => {
    if (!job.anchor) return
    const at = () => {
      const a = job.anchor!() ?? placed.current
      if (!a) return
      placed.current = a
      const width = Math.min(440, window.innerWidth - 16), height = box.current?.getBoundingClientRect().height ?? 160
      const left = Math.max(8, Math.min(a.left, window.innerWidth - width - 8)), below = a.bottom + 8, above = a.top - 8 - height
      const top = below + height <= window.innerHeight - 8 || above < 8 ? Math.max(8, Math.min(below, window.innerHeight - height - 8)) : above
      setPlace((was) => (was.left === left && was.top === top && was.width === width ? was : { position: 'fixed', left, top, width, zIndex: 50 }))
    }
    let frame = 0
    const follow = () => { at(); frame = requestAnimationFrame(follow) }
    follow()
    return () => cancelAnimationFrame(frame)
  }, [job])

  // (Esc: from within it, or with the focus nowhere, as after a button in it that's done)
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.isComposing && (box.current?.contains(document.activeElement) || document.activeElement === document.body)) { e.preventDefault(); onClose() } }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])
  useEffect(() => box.current?.focus({ preventScroll: true }), [])

  const done = !!state?.done && !state.error && !!state.text.trim(), writing = !cannot && !state?.error && !state?.done
  const copy = () => void navigator.clipboard.writeText(state!.text.trim()).then(() => toast.success(t('copied')), () => toast.error(t('copyFailed')))
  const keep = async () => {
    if (!node || !state) return
    setKept('keeping')
    try {
      const original = job.kind === 'selection' ? `${job.text.split('\n').map((l) => `> ${l}`).join('\n')}\n\n` : ''
      await keepNote(node, job.doc.name, { question: t('trNote', { to: t(job.to === 'ko' ? 'trKo' : 'trEn') }), answer: original + state.text.trim(), about: job.about })
      setKept('yes')
      toast.success(t('askKept', { name: notesName(job.doc.name) }))
    } catch (e) {
      console.error(e)
      setKept('no')
      toast.error(t('askKeepFailed'))
    }
  }

  return (
    <div ref={box} tabIndex={-1} style={place} role="dialog" aria-label={t('trTitle')} data-translation={job.kind} data-translation-to={job.to} data-translated={done ? '' : undefined}
      className="corecat-ask text-foreground bg-card flex flex-col rounded-xl border text-sm shadow-lg outline-none">
      <div className="flex items-center gap-2 border-b px-2 py-1.5">
        <AskcatMark className="size-5 shrink-0 text-[var(--ask-ink)]" />
        <span className="min-w-0 flex-1 truncate font-medium" title={job.about}>{t('trTitle')} <span className="text-muted-foreground font-normal">· {job.about}</span></span>
        <div role="group" aria-label={t('trInto')} className="bg-muted flex shrink-0 rounded-md p-0.5 text-xs">
          {(['en', 'ko'] as const).map((to) => (
            <button key={to} type="button" data-translate-to={to} aria-pressed={job.to === to} onClick={() => job.to !== to && onTo(to)}
              className={`rounded px-2 py-0.5 ${job.to === to ? 'bg-[var(--ask-selected)] text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
              {to === 'en' ? 'English' : '한국어'}
            </button>
          ))}
        </div>
        <button type="button" aria-label={t('askClose')} title={t('askClose')} onClick={onClose} className="text-muted-foreground hover:text-foreground hover:bg-accent grid size-6 shrink-0 place-items-center rounded-md [&_svg]:size-3.5"><X /></button>
      </div>
      <div className={`flex min-h-0 flex-col gap-2 overflow-y-auto px-3 py-2 ${job.anchor ? 'max-h-[min(60vh,480px)]' : 'flex-1'}`}>
        {job.kind === 'selection' && <div data-translation-original lang={langOf(job.text) ?? undefined} className="text-muted-foreground line-clamp-6 border-l-2 border-[var(--ask-ink)]/40 pl-2 text-xs whitespace-pre-wrap">{job.text}</div>}
        {cannot ? <p role="status" data-translation-cannot className="text-muted-foreground">{cannot}</p>
          : state?.error ? <p role="status" className="text-destructive">{words.failed.replace('{why}', state.error)}</p>
          : state?.text ? <div data-translation-text lang={job.to}>{Md ? <Md text={state.text} writing={!state.done} lang={lang} /> : <div className="whitespace-pre-wrap">{state.text}</div>}</div>
          : <p className="text-muted-foreground flex items-center gap-2"><Spinner className="size-4" /> {t('trWriting')}</p>}
      </div>
      <div className="text-muted-foreground flex items-center gap-1 border-t px-2 py-1 text-xs">
        {writing && state?.text && <Spinner className="size-3.5" />}
        {done && (
          <button type="button" data-translation-copy onClick={copy} className="hover:text-foreground hover:bg-accent inline-flex items-center gap-1 rounded-md px-1.5 py-1 [&_svg]:size-3.5"><Copy /> {words.copy}</button>
        )}
        {done && node && (
          <button type="button" data-translation-keep disabled={kept !== 'no'} onClick={() => void keep()} title={t('askKeepHint', { name: notesName(job.doc.name) })}
            className="hover:text-foreground hover:bg-accent inline-flex items-center gap-1 rounded-md px-1.5 py-1 disabled:opacity-60 [&_svg]:size-3.5">
            {kept === 'yes' ? <Check /> : kept === 'keeping' ? <Spinner className="size-3.5" /> : <NotebookPen />}{kept === 'yes' ? t('askKeptShort') : t('askKeep')}
          </button>
        )}
        <span className="ml-auto truncate">{t('trNotInPdf')}</span>
      </div>
    </div>
  )
}

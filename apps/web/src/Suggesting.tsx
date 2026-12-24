// Suggested highlights (task 109, 7), in the Ask askcat tool: askcat reads the PDF's text and proposes what to highlight (its claims, its
// results, its limits), each with why. They're shown on the pages in askcat's cornflower, all chosen at first; a press on one leaves it
// out, or takes it again; the same list, with the page each is on, in corecat's view card over the pages (a row unticked is left out,
// task 110). Kept, the chosen ones are highlights of pdfcat's own on their pages, in one step (Undo takes them all back),
// saved with the document as any highlight is; nothing's changed before that, and askcat changes nothing itself.
//
// (Why pdfcat's own highlights, not askcat's annotate tool: that saves a new version of the file for each highlight, each with its own
// card; these are one step, can be undone, changed or taken away as any other, and work for a PDF that isn't in My files too.)
// Only the text is sent (a model that doesn't see pictures does this too); a long PDF, as much as askcat's context takes, and the file
// itself named as well, if it's in My files, for askcat to read the rest. Not for a locked PDF.
import type { AskState } from '@corecat/client'
import { AskcatMark, AskView, type View, type ViewAnswer } from '@corecat/ui/ask'
import { Button } from '@corecat/ui/components/button'
import { Spinner } from '@corecat/ui/components/spinner'
import { Check, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { fileContext } from './AskChanges'
import { ask } from './askcat'
import type { OpenDocument, Page } from './documents'
import { nodeAt } from './drive'
import { currentLang, t, useLang } from './i18n'
import { turnedOn } from './markup'
import { highlightOf, pagesText, placed as placedOn, proposalsIn, type Kind, type Placed } from './suggestions'
import { store } from './store'

const TEXT_MOST = 80_000 // (characters of the pages' text sent: askcat's context takes 100,000 in all)
const WHOLE = { left: 0, top: 0, width: 1, height: 1 }
const LIST = 'highlights' // (the view's list)

type Phase =
  | { at: 'idle' }
  | { at: 'asking'; doc: OpenDocument; stop: () => void }
  | { at: 'choosing'; doc: OpenDocument; placed: Placed[]; lost: number; chosen: ReadonlySet<string> }

const PROMPT = (lang: 'en' | 'ko', name: string, pages: number, of: number, more: boolean) =>
  `Suggest passages of "${name}" worth highlighting: its main claims, its key results and the limits it states. ` +
  `Its text is given page by page ("[Page n]")${pages < of ? `, pages 1 to ${pages} of ${of}${more ? ' (read the rest with pdfcat_read_page if you need it)' : ''}` : ''}. ` +
  'Pick 4 to 12, the most important, spread over the document. Each is a short exact quote, copied character for character from the page text ' +
  '(one sentence, or a part of one; at most 40 words; no ellipsis). Answer with only a fenced JSON block, nothing else:\n' +
  '```json\n[{"page": 3, "kind": "claim", "text": "the exact words from the page", "why": "a few words on why"}]\n```\n' +
  `"kind" is "claim", "result" or "limit". "page" is the page number it is on. Write "why" in ${lang === 'ko' ? 'Korean' : 'English'}. Change nothing.`

export function useSuggesting({ on, docs }: { on: boolean; docs: OpenDocument[] }) {
  const [phase, setPhase] = useState<Phase>({ at: 'idle' }), lang = (useLang(), currentLang()), now = useRef(phase), at = () => now.current.at
  now.current = phase
  const first = docs.find((d) => d.pages.length) ?? docs[0], locked = !!nodeAt(first?.shelf)?.locked
  // (the tool put down, or the document gone: what was asked stops, what's shown goes)
  const gone = phase.at !== 'idle' && !docs.some((d) => d.id === phase.doc.id)
  useEffect(() => {
    if (on && !gone) return
    const was = now.current
    if (was.at === 'asking') was.stop()
    if (was.at !== 'idle') setPhase({ at: 'idle' })
  }, [on, gone])

  async function suggest() {
    const doc = first
    if (!doc?.pages.length || at() !== 'idle') return
    if (locked) return void toast.info(t('askLocked'))
    let stopped = false
    const status = await ask.status().catch(() => null)
    if (status && !status.ready) return void toast.info(t(status.why === 'no-model' ? 'suggestNoModel' : 'suggestAway'))
    const { text, pages } = await pagesText(doc.pages, TEXT_MOST)
    if (!text.replace(/\[Page \d+\]/g, '').trim()) return void toast.info(t('suggestNoText'))
    const file = fileContext(doc)
    const run = ask.start({
      prompt: PROMPT(lang, doc.name, pages, doc.pages.length, !!file), lang, keep: false,
      context: [{ kind: 'text', text, label: pages < doc.pages.length ? t('suggestPagesSome', { n: String(pages), of: String(doc.pages.length) }) : t('suggestPages') }, ...(file ? [file] : [])],
    })
    setPhase({ at: 'asking', doc, stop: () => { stopped = true; void run.stop().catch(() => {}); setPhase({ at: 'idle' }) } })
    let last: AskState | null = null
    try {
      for await (const s of run) {
        if (stopped) return
        last = s
        // (it's to change nothing: a change it wants anyway is said no to)
        if (s.card) await run.approve(s.card.id, 'no').catch(() => {})
      }
    } catch (e) {
      if (stopped) return
      console.error(e)
      toast.error(t('suggestFailed'))
      return void setPhase({ at: 'idle' })
    }
    if (stopped || at() !== 'asking') return
    if (last?.error) { toast.error(t('suggestFailed')); return void setPhase({ at: 'idle' }) }
    const proposals = proposalsIn(last?.text ?? '')
    if (!proposals.length) { toast.info(t('suggestNothing')); return void setPhase({ at: 'idle' }) }
    const docNow = store.get().docs.find((d) => d.id === doc.id) ?? doc
    const found = await placedOn(docNow.pages, proposals)
    if (at() !== 'asking') return
    if (!found.placed.length) { toast.info(t('suggestNotFound', { n: String(proposals.length) })); return void setPhase({ at: 'idle' }) }
    setPhase({ at: 'choosing', doc: docNow, placed: found.placed, lost: found.lost.length, chosen: new Set(found.placed.map((p) => p.id)) })
  }

  function keep() {
    const p = now.current
    if (p.at !== 'choosing') return
    const doc = store.get().docs.find((d) => d.id === p.doc.id), pages = new Map<string, Page>()
    for (const s of p.placed) {
      if (!p.chosen.has(s.id)) continue
      const page = pages.get(s.pageId) ?? doc?.pages.find((x) => x.id === s.pageId)
      if (page) pages.set(s.pageId, { ...page, markups: [...(page.markups ?? []), highlightOf(s)] })
    }
    setPhase({ at: 'idle' })
    if (!pages.size) return
    store.dispatch({ type: 'replace', pages })
    toast.success(t('suggestKept', { n: String([...p.chosen].filter((id) => p.placed.some((s) => s.id === id && pages.has(s.pageId))).length) }))
  }
  const choose = (chosen: ReadonlySet<string>) => setPhase((p) => (p.at === 'choosing' ? { ...p, chosen } : p))
  const toggle = (id: string) => setPhase((p) => {
    if (p.at !== 'choosing') return p
    const chosen = new Set(p.chosen)
    if (!chosen.delete(id)) chosen.add(id)
    return { ...p, chosen }
  })

  const kindName = (k: Kind | null) => (k ? t(({ claim: 'suggestClaim', result: 'suggestResult', limit: 'suggestLimit' } as const)[k]) : '')
  // (the list, as corecat's view: a row for each, with why and its page; all ticked to start with)
  const view = useMemo<View | null>(() => {
    if (phase.at !== 'choosing') return null
    const pageOf = new Map(phase.doc.pages.map((p, i) => [p.id, i + 1]))
    return { v: 1, blocks: [{ type: 'checks', id: LIST, label: t('suggestList'), rows: phase.placed.map((p) => ({
      id: p.id, text: p.found.length > 240 ? `${p.found.slice(0, 239)}…` : p.found, detail: [kindName(p.kind), p.why].filter(Boolean).join(': ') || undefined,
      aside: pageOf.has(p.pageId) ? t('askPageN', { n: String(pageOf.get(p.pageId)) }) : undefined,
    })) }] }
  }, [phase.at === 'choosing' && phase.placed, lang])
  const value: ViewAnswer = { [LIST]: phase.at === 'choosing' ? phase.placed.filter((p) => phase.chosen.has(p.id)).map((p) => p.id) : [] }
  return {
    /** in the tool's bar: askcat asked for highlights (not for a locked PDF, nor one with no pages) */
    button: on && first?.pages.length && !locked && phase.at === 'idle' ? (
      <Button key="suggest" variant="outline" size="sm" data-suggest onClick={() => void suggest()} title={t('suggestHint')} className="corecat-ask">
        <AskcatMark className="size-4 text-[var(--ask-ink)]" /> {t('suggest')}
      </Button>
    ) : null,
    /** the tool's bar, while askcat's reading or its suggestions are being chosen */
    bar: on && phase.at !== 'idle' && (
      <div key="suggesting" data-suggest-bar={phase.at} role="group" aria-label={t('suggest')} className="corecat-ask bg-card flex h-11 shrink-0 items-center gap-2 overflow-hidden border-y px-3 text-sm">
        {phase.at === 'asking' ? (
          <>
            <Spinner className="size-4 text-[var(--ask-ink)]" />
            <span className="text-muted-foreground min-w-0 flex-1 truncate">{t('suggestReading', { name: phase.doc.name })}</span>
            <Button variant="outline" size="sm" onClick={phase.stop}><X /> {t('suggestStop')}</Button>
          </>
        ) : (
          <>
            <AskcatMark className="size-4 shrink-0 text-[var(--ask-ink)]" />
            <span className="text-muted-foreground min-w-0 flex-1 truncate" data-suggest-count title={[t('suggestChoose', { n: String(phase.chosen.size), of: String(phase.placed.length) }), ...(phase.lost ? [t('suggestLost', { n: String(phase.lost) })] : [])].join(' · ')}>
              {t('suggestChoose', { n: String(phase.chosen.size), of: String(phase.placed.length) })}{phase.lost ? ` · ${t('suggestLost', { n: String(phase.lost) })}` : ''}
            </span>
            <Button variant="ghost" size="icon-sm" data-suggest-drop aria-label={t('suggestDrop')} title={t('suggestDrop')} onClick={() => setPhase({ at: 'idle' })}><X /></Button>
            <Button size="sm" data-suggest-keep disabled={!phase.chosen.size} onClick={keep}><Check /> {t('suggestKeep', { n: String(phase.chosen.size) })}</Button>
          </>
        )}
      </div>
    ),
    /** over the pages (at their foot, on the right), while they're chosen: the list of them, each with its page; unticked, it's left out */
    card: on && phase.at === 'choosing' && view && (
      <div key="suggested" data-suggest-card className="corecat-ask bg-card text-foreground absolute right-3 bottom-3 z-10 flex max-h-[min(50%,420px)] w-[min(380px,calc(100%-24px))] flex-col overflow-y-auto rounded-xl border p-3 text-sm shadow-lg">
        <AskView view={view} value={value} lang={lang} onChange={(a) => choose(new Set(Array.isArray(a[LIST]) ? a[LIST] : []))} />
      </div>
    ),
    /** over a page, while they're chosen: each there, a press takes it or leaves it */
    surface: (page: Page) => {
      if (!on || phase.at !== 'choosing') return null
      const c = turnedOn(page.crop ?? WHOLE, page.rotation), mine = phase.placed.filter((p) => p.pageId === page.id)
      const at = (b: Placed['lines'][number]) => { const s = turnedOn(b, page.rotation); return { left: `${((s.left - c.left) / c.width) * 100}%`, top: `${((s.top - c.top) / c.height) * 100}%`, width: `${(s.width / c.width) * 100}%`, height: `${(s.height / c.height) * 100}%` } }
      return (
        <div key={`suggested ${page.id}`} data-suggest-layer={page.id} className="corecat-ask absolute inset-0">
          {mine.map((p) => {
            const chosen = phase.chosen.has(p.id), said = [kindName(p.kind), p.why].filter(Boolean).join(': ')
            return (
              <div key={p.id} role="checkbox" aria-checked={chosen} tabIndex={0} data-suggested={p.id} data-chosen={chosen ? '' : undefined} aria-label={`${p.found}${said ? ` (${said})` : ''}`} title={said || undefined}
                onClick={() => toggle(p.id)} onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(p.id) } }}
                className="group absolute inset-0 pointer-events-none focus-visible:outline-none">
                {p.lines.map((b, i) => (
                  <span key={i} style={at(b)}
                    className={`pointer-events-auto absolute cursor-pointer rounded-[2px] transition-colors duration-200 group-focus-visible:ring-2 group-focus-visible:ring-[var(--ask-ink)] ${chosen ? 'bg-[var(--ask-surface)]/35 mix-blend-multiply' : 'outline-1 outline-dashed outline-[var(--ask-surface)]/70 hover:bg-[var(--ask-surface)]/10'}`} />
                ))}
              </div>
            )
          })}
        </div>
      )
    },
  }
}

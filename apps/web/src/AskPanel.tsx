// The askcat panel (pdfcat task 109), beside the pages in the viewer: one askcat chat for each PDF, kept with it (ask-chats.ts) and gone
// on with when it's opened again, "Continue in askcat" opening it there. Asked in corecat's AskBox, inline, through the shared `ask`
// (askcat.ts's heard()): a change askcat wants to make is asked about in its cards, as everywhere. Quick asks about the whole document
// (a summary, the method, the limits, the contributions, a summary by section following its outline) tell askcat which file it is and
// let it read it by pages through pdfcat's tools (ask-whole.ts), never pasted whole: for a PDF in the person's files only. The person's
// own highlights and notes, gathered, summarized; any answer kept as a note beside the PDF (notes.ts). Pages named in answers ("p. 7")
// go to that page (page-refs.ts). It's askcat's (its cornflower and mark); not there at all where askcat isn't. Not for a locked PDF.
import { AskError, type AskOptions, type AskPart, type AskRun, type AskState } from '@corecat/client'
import { AskBox } from '@corecat/ui/ask'
import { Button } from '@corecat/ui/components/button'
import { SidePanel } from '@corecat/ui/components/side-panel'
import { Spinner } from '@corecat/ui/components/spinner'
import { Check, ExternalLink, FileText, Lock, NotebookPen, SquarePen, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { ask, heard, useAskShown } from './askcat'
import { keepChat, keptChat, type Said } from './ask-chats'
import { fileContext, gatherMarks, howToRead, MARKS_PROMPT, QUICK, quickPrompt, type Quick } from './ask-whole'
import type { OpenDocument } from './documents'
import { nodeAt, type Node } from './drive'
import { accountKey } from './hub'
import { currentLang, t, useLang, type TextKey } from './i18n'
import { AskIcon } from './icons'
import { keepNote, notesName } from './notes'
import { pagesIn, usePageLinks } from './page-refs'
import { sightNow } from './reading'

const LABEL: Record<Quick, TextKey> = { summary: 'askQuickSummary', method: 'askQuickMethod', limits: 'askQuickLimits', contributions: 'askQuickContributions', sections: 'askQuickSections', marks: 'askQuickMarks' }

export function AskPanel({ doc, open, onClose, onPage }: { doc: OpenDocument; open: boolean; onClose: () => void; /** a page of it, from 1 */ onPage: (n: number) => void }) {
  const shown = useAskShown(), node = nodeAt(doc.shelf), file = node?.id ?? doc.id
  return (
    <SidePanel
      id="ask" side="right" title="askcat" fluid open={open && shown} width={{ initial: 380, min: 300, max: 640 }} className="corecat-ask bg-card" text={{ resize: t('resize') }}
      head={<span className="text-foreground flex items-center gap-1.5 text-sm font-semibold"><AskIcon className="size-4" /> askcat</span>}
      actions={() => <Button variant="ghost" size="icon-xs" aria-label={t('askPanelClose')} title={t('askPanelClose')} onClick={onClose}><X /></Button>}
    >
      {() => (node?.locked ? (
        <p data-ask-panel="locked" className="text-muted-foreground m-3 flex gap-2 text-sm"><Lock className="mt-0.5 size-4 shrink-0" />{t('askPanelLocked')}</p>
      ) : <Chat key={`${accountKey()} ${file}`} doc={doc} node={node} file={file} onPage={onPage} />)}
    </SidePanel>
  )
}

type Pending = { shown: string; prompt: string; context: AskPart[]; which: Quick }

function Chat({ doc, node, file, onPage }: { doc: OpenDocument; node?: Node; file: string; onPage: (n: number) => void }) {
  const lang = (useLang(), currentLang()), first = useMemo(() => keptChat(file), [file])
  const [said, setSaid] = useState<Said[]>(first?.said ?? []), [chat, setChat] = useState(first?.chat ?? ''), [box, setBox] = useState(0)
  const [last, setLast] = useState<{ asked: string; state: AskState } | null>(null), [running, setRunning] = useState(false), [making, setMaking] = useState<Quick | null>(null)
  const [kept, setKept] = useState<Record<string, 'keeping' | 'yes'>>({})
  const chatNow = useRef(chat), pending = useRef<Pending | null>(null), labels = useRef(new Map<string, string>()), saidNow = useRef(said)
  const root = useRef<HTMLDivElement>(null), latest = useRef({ doc, node })
  useEffect(() => { latest.current = { doc, node } })
  usePageLinks(root, doc.pages.length, onPage)
  const keepHere = (chat: string, all: Said[]) => { saidNow.current = all; chatNow.current = chat; setSaid(all); setChat(chat); if (chat) keepChat(file, { chat, said: all, at: Date.now() }) }

  const asking = useMemo(() => {
    const h = heard((prompt, s) => {
      const asked = labels.current.get(prompt) ?? prompt
      setLast({ asked, state: s })
      if (s.chat && s.chat !== chatNow.current) keepHere(s.chat, saidNow.current)
      if (s.done || s.error) setRunning(false)
      if (s.done && !s.error && s.text.trim()) keepHere(s.chat || chatNow.current, [...saidNow.current.filter((x) => x.run !== s.run), { run: s.run, asked, answer: s.text, at: Date.now() }])
    })
    /** What starts a chat: the file and how to read it (only if it's in the box's context still, or for a quick ask) */
    const opening = (given: AskPart[], quick: boolean): AskPart[] => {
      const { doc, node } = latest.current, n = node && !node.locked ? node : null, has = given.some((p) => p.kind === 'file')
      if (!n || (!has && !quick)) return given // (the person took the file out of it)
      return [...(has ? given : [fileContext(n, doc.name), ...given]), howToRead(doc, n, inSight(doc))]
    }
    const start = (o: AskOptions): AskRun => {
      const q = pending.current && pending.current.shown === o.prompt ? pending.current : null
      pending.current = null
      const chat = o.chat || chatNow.current || undefined, prompt = q?.prompt ?? o.prompt
      labels.current.set(prompt, o.prompt)
      const fresh = () => [...opening(o.context ?? [], !!q), ...(q?.context ?? [])]
      // (in a chat already: it has the file; a quick ask is told again how to read it)
      const { doc, node } = latest.current
      const going = q && node && !node.locked ? [howToRead(doc, node, inSight(doc)), ...q.context] : (q?.context ?? [])
      setRunning(true)
      const r = h.start({ ...o, prompt, context: chat ? going : fresh(), ...(chat && { chat }) })
      // (a chat askcat no longer has, or not this account's: a new one)
      const inner = !chat ? Promise.resolve(r) : r.run.then(() => r, (e) => {
        if (!(e instanceof AskError) || e.status < 400 || e.status >= 500 || e.status === 413 || e.status === 429) throw e
        keepHere('', [])
        keepChat(file, null)
        return h.start({ ...o, prompt, context: fresh() })
      })
      let now: AskRun | null = null
      inner.then((x) => { now = x }, () => setRunning(false))
      return {
        get state() { return now?.state ?? null },
        run: inner.then((x) => x.run), chat: inner.then((x) => x.chat),
        approve: async (card, say, words) => (await inner).approve(card, say, words),
        stop: async () => { setRunning(false); await (await inner).stop() },
        async *[Symbol.asyncIterator]() {
          try { yield* await inner } finally { setRunning(false) }
        },
      }
    }
    return { ...h, start }
  }, [])

  /** A quick ask: put in the box's field as its label, and asked (the box draws it, its cards and all, as any other) */
  async function quick(which: Quick) {
    if (running || making) return
    setMaking(which)
    try {
      let prompt: string, context: AskPart[] = []
      if (which === 'marks') {
        const got = await gatherMarks(doc)
        if (!got.count) return void toast.info(t('askMarksNone'))
        prompt = MARKS_PROMPT
        context = [{ kind: 'text', text: got.text, label: t('askMarksLabel', { n: String(got.count) }) }]
      } else prompt = await quickPrompt(which, doc)
      const shown = t(LABEL[which]), field = root.current?.querySelector<HTMLTextAreaElement>('[data-ask-field]')
      if (!field) return
      pending.current = { shown, prompt, context, which }
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, shown)
      field.dispatchEvent(new Event('input', { bubbles: true }))
      requestAnimationFrame(() => root.current?.querySelector<HTMLButtonElement>('[data-ask-send]')?.click())
    } catch (e) {
      console.error(e)
      toast.error(t('askFailed'))
    } finally {
      setMaking(null)
    }
  }

  async function keep(s: Said) {
    if (!node || kept[s.run]) return
    setKept((k) => ({ ...k, [s.run]: 'keeping' }))
    try {
      const about = s.asked === t('askQuickMarks') ? t('askMarksAbout') : t('askPanelAbout')
      await keepNote(node, doc.name, { question: s.asked, answer: s.answer, about })
      setKept((k) => ({ ...k, [s.run]: 'yes' }))
      toast.success(t('askKept', { name: notesName(doc.name) }))
    } catch (e) {
      console.error(e)
      setKept((k) => { const { [s.run]: _, ...rest } = k; return rest })
      toast.error(t('askKeepFailed'))
    }
  }
  const startOver = () => { keepChat(file, null); keepHere('', []); setLast(null); setKept({}); setBox((n) => n + 1) }

  // (the Markdown of answers kept from before, loaded only once there are some)
  const [Md, setMd] = useState<typeof import('@corecat/ui/markdown').Markdown | null>(null)
  const before = said.filter((s) => s.run !== last?.state.run)
  useEffect(() => { if (before.length && !Md) void import('@corecat/ui/markdown').then((m) => setMd(() => m.Markdown), (e) => console.error(e)) }, [before.length, Md])
  const done = last?.state.done && !last.state.error && last.state.text.trim() ? said.find((s) => s.run === last.state.run) : undefined
  const usable = !!node && !node.locked, hint = t('askKeepHint', { name: notesName(doc.name) })
  // (the file, as the chat starts; in one kept from before, it has it already)
  const context = useMemo<AskPart[]>(() => (usable && !chat ? [fileContext(node!, doc.name)] : []), [usable, node?.id, doc.name, !chat, box])

  return (
    <div ref={root} data-ask-panel={file} data-ask-chat={chat || undefined} className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-3 pb-2 text-sm">
        {(chat || said.length > 0) && (
          <div className="text-muted-foreground flex flex-wrap items-center gap-1 text-xs">
            {chat && <button type="button" data-panel-continue onClick={() => void ask.openInAskcat(chat).then((u) => window.open(u, '_blank', 'noopener'))} className={LINK}><ExternalLink />{t('askPanelContinue')}</button>}
            <button type="button" data-panel-new disabled={running} onClick={startOver} className={`${LINK} ml-auto`}><SquarePen />{t('askPanelNew')}</button>
          </div>
        )}
        {!said.length && !last && <p className="text-muted-foreground mt-2 text-balance" data-panel-empty>{t(usable ? 'askPanelEmpty' : 'askPanelEmptyLocal')}</p>}
        {before.map((s) => (
          <article key={s.run} data-panel-said={s.run} className="border-b pb-3">
            <p className="text-muted-foreground mb-1.5 text-xs">{s.asked}</p>
            {Md ? <Md text={s.answer} lang={lang} /> : <div className="whitespace-pre-wrap">{s.answer}</div>}
            <Foot s={s} pages={doc.pages.length} onPage={onPage} keep={usable ? () => void keep(s) : undefined} kept={kept[s.run]} hint={hint} />
          </article>
        ))}
      </div>
      <div className="flex shrink-0 flex-col gap-2 border-t p-2">
        <div role="group" aria-label={t('askQuick')} className="flex flex-wrap gap-1" data-panel-quick>
          {(usable ? [...QUICK, 'marks' as const] : ['marks' as const]).map((q) => (
            <button key={q} type="button" data-ask-quick={q} disabled={running || !!making} onClick={() => void quick(q)}
              className="hover:bg-[var(--ask-selected)] inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs disabled:opacity-50 [&_svg]:size-3.5">
              {making === q && <Spinner className="size-3.5" />}{t(LABEL[q])}
            </button>
          ))}
        </div>
        <p className="text-muted-foreground text-[11px] leading-snug" data-panel-note>{t(usable ? 'askWholeNeeds' : 'askPanelSaveFirst')}</p>
        <AskBox key={box} app="pdfcat" ask={asking} context={context} lang={lang} placement="inline" className="max-w-none! shadow-none!" />
        {done && <Foot s={done} pages={doc.pages.length} onPage={onPage} keep={usable ? () => void keep(done) : undefined} kept={kept[done.run]} hint={hint} />}
      </div>
    </div>
  )
}

const LINK = 'hover:text-foreground hover:bg-accent inline-flex items-center gap-1 rounded-md px-1.5 py-1 disabled:opacity-50 [&_svg]:size-3.5'

/** Under an answer: the pages it names, as buttons; keeping it as a note */
function Foot({ s, pages, onPage, keep, kept, hint }: { s: Said; pages: number; onPage: (n: number) => void; keep?: () => void; kept?: 'keeping' | 'yes'; hint: string }) {
  const named = pagesIn(s.answer, pages).slice(0, 12)
  if (!named.length && !keep) return null
  let icon: ReactNode = <NotebookPen />
  if (kept === 'yes') icon = <Check />
  else if (kept) icon = <Spinner className="size-3.5" />
  return (
    <div className="text-muted-foreground mt-1.5 flex flex-wrap items-center gap-1 text-xs" data-panel-foot={s.run}>
      {named.length > 0 && <span className="inline-flex items-center gap-1 px-0.5"><FileText className="size-3.5" />{t('askPagesNamed')}</span>}
      {named.map((n) => <button key={n} type="button" data-panel-page={n} onClick={() => onPage(n)} className="rounded-md px-1.5 py-0.5 font-medium text-[var(--ask-ink)] tabular-nums hover:bg-[var(--ask-selected)]">{t('askPageN', { n: String(n) })}</button>)}
      {keep && <button type="button" data-panel-keep={s.run} disabled={!!kept} onClick={keep} title={hint} className={`${LINK} ml-auto`}>{icon}{kept === 'yes' ? t('askKeptShort') : t('askKeep')}</button>}
    </div>
  )
}

/** Which page of it is in sight now, from 1 */
function inSight(doc: OpenDocument) {
  const id = sightNow()?.pageId, i = id ? doc.pages.findIndex((p) => p.id === id) : -1
  return i >= 0 ? i + 1 : null
}

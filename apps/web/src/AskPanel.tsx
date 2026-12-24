// The askcat panel (pdfcat task 109, drawn by corecat's AskBox since task 110), beside the pages in the viewer: one askcat chat for each
// PDF, kept with it (ask-chats.ts) and gone on with when it's opened again; New chat and "Continue in askcat" are the box's own. Asked
// through the shared `ask` (askcat.ts's heard()): a change askcat wants to make is asked about in its cards, as everywhere. Quick asks
// about the whole document (a summary, the method, the limits, the contributions, a summary by section following its outline) are the
// box's chips: `prepare` makes each one's question, tells askcat which file it is and lets it read it by pages through pdfcat's tools
// (ask-whole.ts), never pasted whole: for a PDF in the person's files only. The person's own highlights and notes, gathered, summarized;
// the last answer kept as a note beside the PDF (notes.ts), from the panel's head. Pages named in answers ("p. 7") are buttons that go
// to that page (page-refs.ts). It's askcat's (its cornflower and mark); not there at all where askcat isn't. Not for a locked PDF.
import { AskError, type AskOptions, type AskPart, type AskRun } from '@corecat/client'
import { AskBox, type AskPrepare, type AskQuick } from '@corecat/ui/ask'
import type { MarkdownRefs } from '@corecat/ui/markdown'
import { Button } from '@corecat/ui/components/button'
import { SidePanel } from '@corecat/ui/components/side-panel'
import { Spinner } from '@corecat/ui/components/spinner'
import { Check, Lock, NotebookPen, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { heard, useAskShown } from './askcat'
import { keepChat, keptChat, type Said } from './ask-chats'
import { fileContext, gatherMarks, howToRead, MARKS_PROMPT, QUICK, quickPrompt, type Quick } from './ask-whole'
import type { OpenDocument } from './documents'
import { nodeAt, type Node } from './drive'
import { accountKey } from './hub'
import { currentLang, t, useLang, type TextKey } from './i18n'
import { AskIcon } from './icons'
import { keepNote, notesName } from './notes'
import { pagesNamed } from './page-refs'
import { sightNow } from './reading'

const LABEL: Record<Quick, TextKey> = { summary: 'askQuickSummary', method: 'askQuickMethod', limits: 'askQuickLimits', contributions: 'askQuickContributions', sections: 'askQuickSections', marks: 'askQuickMarks' }

export function AskPanel({ doc, open, onClose, onPage }: { doc: OpenDocument; open: boolean; onClose: () => void; /** a page of it, from 1 */ onPage: (n: number) => void }) {
  const shown = useAskShown(), node = nodeAt(doc.shelf), file = node?.id ?? doc.id, usable = !!node && !node.locked
  // (the last answer, to be kept as a note: its run, and whether it's being kept or was)
  const [last, setLast] = useState<Said | null>(null), [kept, setKept] = useState<Record<string, 'keeping' | 'yes'>>({})
  useEffect(() => setLast(null), [file])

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
  const keeping = last && kept[last.run]
  let icon: ReactNode = <NotebookPen />
  if (keeping === 'yes') icon = <Check />
  else if (keeping) icon = <Spinner className="size-3.5" />

  return (
    <SidePanel
      id="ask" side="right" title="askcat" fluid open={open && shown} width={{ initial: 380, min: 300, max: 640 }} className="corecat-ask bg-card" text={{ resize: t('resize') }}
      head={<span className="text-foreground flex items-center gap-1.5 text-sm font-semibold"><AskIcon className="size-4" /> askcat</span>}
      actions={() => (
        <>
          {usable && last && (
            <Button variant="ghost" size="icon-xs" data-panel-keep={last.run} disabled={!!keeping} onClick={() => void keep(last)}
              aria-label={keeping === 'yes' ? t('askKeptShort') : t('askKeep')} title={keeping === 'yes' ? t('askKeptShort') : t('askKeepHint', { name: notesName(doc.name) })}>{icon}</Button>
          )}
          <Button variant="ghost" size="icon-xs" aria-label={t('askPanelClose')} title={t('askPanelClose')} onClick={onClose}><X /></Button>
        </>
      )}
    >
      {() => (node?.locked ? (
        <p data-ask-panel="locked" className="text-muted-foreground m-3 flex gap-2 text-sm"><Lock className="mt-0.5 size-4 shrink-0" />{t('askPanelLocked')}</p>
      ) : <Chat key={`${accountKey()} ${file}`} doc={doc} node={node} file={file} onPage={onPage} onLast={setLast} />)}
    </SidePanel>
  )
}

function Chat({ doc, node, file, onPage, onLast }: { doc: OpenDocument; node?: Node; file: string; onPage: (n: number) => void; onLast: (s: Said | null) => void }) {
  const lang = (useLang(), currentLang()), first = useMemo(() => keptChat(file), [file])
  const chatNow = useRef(first?.chat ?? ''), saidNow = useRef<Said[]>(first?.said ?? []), labels = useRef(new Map<string, string>())
  const latest = useRef({ doc, node, onPage, onLast })
  useEffect(() => { latest.current = { doc, node, onPage, onLast } })
  const usable = !!node && !node.locked, [chat, setChat] = useState(chatNow.current)
  const keepHere = (chat: string, all: Said[]) => { saidNow.current = all; chatNow.current = chat; setChat(chat); if (chat) keepChat(file, { chat, said: all, at: Date.now() }) }

  /** The file and how to read it, for a chat's start (only for a PDF in the person's files) */
  const opening = (given: AskPart[]): AskPart[] => {
    const { doc, node } = latest.current
    if (!node || node.locked) return given
    const has = given.some((p) => p.kind === 'file')
    return [...(has ? given : [fileContext(node, doc.name), ...given]), howToRead(doc, node, inSight(doc))]
  }

  const asking = useMemo(() => {
    const h = heard((prompt, s) => {
      const asked = labels.current.get(prompt) ?? prompt
      if (s.chat && s.chat !== chatNow.current) keepHere(s.chat, saidNow.current)
      if (s.done && !s.error && s.text.trim()) {
        const one: Said = { run: s.run, asked, answer: s.text, at: Date.now() }
        keepHere(s.chat || chatNow.current, [...saidNow.current.filter((x) => x.run !== s.run), one])
        latest.current.onLast(one)
      }
    })
    const start = (o: AskOptions): AskRun => {
      const r = h.start(o)
      if (!o.chat) return r
      // (a chat askcat no longer has, or not this account's: a new one, with the file)
      const inner = r.run.then(() => r, (e) => {
        if (!(e instanceof AskError) || e.status < 400 || e.status >= 500 || e.status === 413 || e.status === 429) throw e
        keepHere('', [])
        keepChat(file, null)
        const { chat: _, ...rest } = o
        return h.start({ ...rest, context: opening(o.context ?? []) })
      })
      let now: AskRun | null = null
      inner.then((x) => { now = x }, () => {})
      return {
        get state() { return now?.state ?? null },
        run: inner.then((x) => x.run), chat: inner.then((x) => x.chat),
        approve: async (...a) => (await inner).approve(...a),
        stop: async () => { await (await inner).stop() },
        async *[Symbol.asyncIterator]() { yield* await inner },
      }
    }
    return { ...h, start }
  }, [])

  // (the quick asks: each a chip whose context is its own, known again by `prepare`, which makes its question)
  const quicks = useMemo(() => {
    const of = new Map<AskPart[], Quick>(), list: AskQuick[] = []
    for (const q of usable ? [...QUICK, 'marks' as const] : ['marks' as const]) {
      const context: AskPart[] = []
      of.set(context, q)
      list.push({ label: t(LABEL[q]), prompt: t(LABEL[q]), context })
    }
    return { of, list }
  }, [usable, lang])

  const prepare = useCallback(async ({ first, ...o }: AskPrepare): Promise<AskOptions> => {
    const { doc, node } = latest.current, q = o.context ? quicks.of.get(o.context) : undefined
    let prompt = o.prompt, context = o.context ?? []
    if (q === 'marks') {
      const got = await gatherMarks(doc)
      if (!got.count) throw new AskError(400, t('askMarksNone'))
      prompt = MARKS_PROMPT
      context = [{ kind: 'text', text: got.text, label: t('askMarksLabel', { n: String(got.count) }) }]
    } else if (q) {
      prompt = await quickPrompt(q, doc)
      context = []
    }
    labels.current.set(prompt, o.prompt)
    const n = node && !node.locked ? node : null
    // (a chat's first: the file, if it's among the box's parts still (the person may take it out), or for a quick ask; in a chat
    //  already it has the file, and a quick ask is told again how to read it)
    if (n && first && (q || context.some((p) => p.kind === 'file'))) context = opening(context)
    else if (n && !first && q) context = [howToRead(doc, n, inSight(doc)), ...context]
    return { ...o, prompt, context }
  }, [quicks])

  const onChat = useCallback((chat: string) => {
    if (chat) return keepHere(chat, saidNow.current)
    keepChat(file, null)
    keepHere('', [])
    latest.current.onLast(null)
  }, [file])

  const pages = doc.pages.length
  const refs = useMemo<MarkdownRefs>(() => ({
    find: (text) => pagesNamed(text, pages).map((n) => ({ start: n.start, end: n.end, key: String(n.page) })),
    pick: (key) => latest.current.onPage(Number(key)),
  }), [pages])
  // (the file, as a chat starts; in one going on, it has it already)
  const context = useMemo<AskPart[]>(() => (usable && !chat ? [fileContext(node!, doc.name)] : []), [usable, node?.id, doc.name, !chat])
  const said = useMemo(() => first?.said.map((s) => ({ asked: s.asked, answer: s.answer })), [first])

  return (
    <div data-ask-panel={file} data-ask-chat={chat || undefined} className="flex min-h-0 flex-1 flex-col gap-2 p-2">
      {!usable && <p className="text-muted-foreground px-1 text-[11px] leading-snug" data-panel-note>{t('askPanelSaveFirst')}</p>}
      <div className="min-h-0 flex-1">
        <AskBox app="pdfcat" ask={asking} context={context} lang={lang} placement="panel" chat={first?.chat || undefined} said={said} onChat={onChat}
          quick={quicks.list} prepare={prepare} refs={refs} className="shadow-none!" />
      </div>
    </div>
  )
}

/** Which page of it is in sight now, from 1 */
function inSight(doc: OpenDocument) {
  const id = sightNow()?.pageId, i = id ? doc.pages.findIndex((p) => p.id === id) : -1
  return i >= 0 ? i + 1 : null
}

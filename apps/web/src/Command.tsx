// askcat in pdfcat (corecat 1.13's CommandWindow; csw-studio's 04): askcat's cat at the bottom right, holding a PDF sheet in pdfcat's
// red, and ⌘K / Ctrl+K. In the viewer it's the reader's window, pinned at the right beside the pages while the person reads (it took
// the place of the askcat panel, task 109): one askcat chat for each PDF, kept with it (ask-chats.ts) and gone on with when it's opened
// again; the quick asks about the whole document (a summary, the method, the limits, the contributions, by section, the person's own
// highlights and notes) as its suggestions, each question made as it's sent (`prepare`, ask-whole.ts), with the file and the page in
// sight; pages named in answers ("p. 7") are buttons going there; the last answer kept as a note beside the PDF (notes.ts) from its head.
// In the editor it floats, about what's there: the pages picked, the PDF, the PDFs open. A card's pages are marked where they are
// (`preview`, from the card's marks, "<file>/p<n>": plugin.py). Not for a locked PDF (nothing of it is sent); for one not in dbcat,
// only what doesn't need its file.
import { AskError, type AskOptions, type AskPart } from '@corecat/client'
import { CommandWindow, forgetRecentCommands, openCommand, type AskPrepare, type CommandSuggestion, type PreviewCard, type ScopeItem } from '@corecat/ui/ask'
import type { MarkdownRefs } from '@corecat/ui/markdown'
import { Button } from '@corecat/ui/components/button'
import { Spinner } from '@corecat/ui/components/spinner'
import { Check, Lock, NotebookPen } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { onSignedOut } from './account'
import { ask, heard, useAskShown } from './askcat'
import { keepChat, keptChat, type Said } from './ask-chats'
import { fileContext, gatherMarks, howToRead, MARKS_PROMPT, QUICK, quickPrompt, type Quick } from './ask-whole'
import { isDirty, type OpenDocument } from './documents'
import { nodeAt, type Node } from './drive'
import { accountKey } from './hub'
import { currentLang, t, useLang, type TextKey } from './i18n'
import { keepNote, notesName } from './notes'
import { pagesNamed } from './page-refs'
import { sightNow } from './reading'
import { selectedIn } from './text-selection'
import { getSource } from './pdf/source'

// (signed out: the commands asked before go from this browser with the account's data)
onSignedOut(forgetRecentCommands)

const LABEL: Record<Quick, TextKey> = { summary: 'askQuickSummary', method: 'askQuickMethod', limits: 'askQuickLimits', contributions: 'askQuickContributions', sections: 'askQuickSections', marks: 'askQuickMarks' }

/** What the cat holds in pdfcat: a PDF sheet, clearly a document (lines of text, a folded corner, a "PDF" label, faint facets), red */
export const PDF_SHEET = (
  <g transform="rotate(-6 60 108)">
    <path d="M38 84 H74 L84 94 V132 H38 Z" fill="#fff" stroke="#d31510" strokeWidth="2.4" strokeLinejoin="round" />
    <path d="M38 84 L60 104 L38 132 Z M84 94 L62 112 L84 132 Z" fill="#d31510" opacity=".06" />
    <path d="M74 84 V94 H84" fill="#fbe3e2" stroke="#d31510" strokeWidth="2.4" strokeLinejoin="round" />
    <path d="M44 93 H66 M44 99 H72 M44 105 H70" stroke="#d31510" strokeWidth="2" strokeLinecap="round" opacity=".45" />
    <rect x="44" y="111" width="26" height="13" rx="2.5" fill="#d31510" />
    <text x="57" y="121" textAnchor="middle" fontSize="10" fontWeight="700" fill="#fff" fontFamily="Archivo, sans-serif">PDF</text>
  </g>
)
const ITEM = { at: 'paws' as const, svg: PDF_SHEET, paws: [40, 80] as [number, number] }

type Props = {
  /** the PDFs shown (the editor), or the one read (the viewer) */
  docs: OpenDocument[]
  active?: OpenDocument
  /** the viewer's PDF: the window pinned beside it */
  reading?: OpenDocument
  onPage: (n: number) => void
  /** the reader's PDF saved to dbcat, as the Save menu's Save to dbcat */
  onSave?: () => void
  /** whether the reader's window is open, as it opens and closes (kept for the next visit), and was */
  onOpen?: (open: boolean) => void
  startOpen?: boolean
}

export function Command(p: Props) {
  const shown = useAskShown()
  if (!shown) return null
  const file = p.reading ? nodeAt(p.reading.shelf)?.id ?? p.reading.id : ''
  // (another account, the reader's other PDF, or the editor: a window of its own, starting afresh)
  return p.reading ? <Reader key={`${accountKey()} ${file}`} {...p} reading={p.reading} file={file} /> : <Editor key={accountKey() ?? ''} {...p} />
}

// ---------- the card's pages, marked where they are ----------
const MARKED = 'pdfcat-ask-marked'
/** Its pages are the file's, each where it is in the file (turned or marked on here, maybe; none moved, taken out or added) */
const asInFile = (d: OpenDocument) => { const from = d.pages[0]?.sourceId; return !!from && d.pages.length === getSource(from)?.sizes.length && d.pages.every((p, i) => p.sourceId === from && p.index === i) }
function previewIn(docs: () => OpenDocument[]) {
  return (card: PreviewCard) => {
    const ids: string[] = []
    for (const m of card.marks) {
      const at = /^(.+)\/p(\d+)$/.exec(m)
      if (!at) continue
      // (the card's pages are the file's in dbcat: a PDF whose pages were moved, taken out or added here isn't marked, as they're elsewhere)
      for (const d of docs()) if (asInFile(d) && (nodeAt(d.shelf)?.id ?? d.shelf) === at[1]) { const pg = d.pages[Number(at[2]) - 1]; if (pg) ids.push(pg.id) }
    }
    if (!ids.length) return
    const style = document.createElement('style')
    style.dataset.askMarked = ''
    const of = ids.map((id) => CSS.escape(id)).flatMap((id) => [`[data-page="${id}"]`, `[data-preview="${id}"]`])
    style.textContent = `${of.join(',')}{outline:3px solid light-dark(#4a72d8,#8fb0f3);outline-offset:2px;border-radius:4px}`
    document.head.append(style)
    document.documentElement.classList.add(MARKED)
    return () => { style.remove(); document.documentElement.classList.remove(MARKED) }
  }
}

/** The words selected in the pages now, as a scope chip (first, chosen): sent as they are, with their page */
function selection(docs: OpenDocument[]): ScopeItem[] {
  const got = selectedIn().filter((x) => x.text.trim())
  if (!got.length) return []
  const doc = docs.find((d) => d.pages.some((p) => p.id === got[0]!.pageId)), n = doc ? doc.pages.findIndex((p) => p.id === got[0]!.pageId) + 1 : 0
  const text = got.map((x) => x.text).join('\n').slice(0, 20_000)
  return [{ id: 'selection', of: 'picked', label: t('askScopeSelection'), context: [{ kind: 'text', label: doc ? `Selected on p. ${n} of "${doc.name}"` : 'Selected text', text }] }]
}

/** Which page of it is in sight now, from 1 */
function inSight(doc: OpenDocument) {
  const id = sightNow()?.pageId, i = id ? doc.pages.findIndex((p) => p.id === id) : -1
  return i >= 0 ? i + 1 : null
}

function Reader({ reading: doc, file, onPage, onSave, onOpen, startOpen }: Props & { reading: OpenDocument; file: string }) {
  const lang = (useLang(), currentLang()), node = nodeAt(doc.shelf), usable = !!node && !node.locked
  const first = useMemo(() => keptChat(file), [file])
  const latest = useRef({ doc, node, onPage })
  useEffect(() => { latest.current = { doc, node, onPage } })
  const chatNow = useRef(first?.chat ?? ''), saidNow = useRef<Said[]>(first?.said ?? []), labels = useRef(new Map<string, string>())
  const [chat, setChat] = useState(chatNow.current)
  const keepHere = (chat: string, all: Said[]) => { saidNow.current = all; chatNow.current = chat; setChat(chat); if (chat) keepChat(file, { chat, said: all, at: Date.now() }) }
  // (the last answer, to be kept as a note: and whether it's being kept or was)
  const [last, setLast] = useState<Said | null>(null), [kept, setKept] = useState<Record<string, 'keeping' | 'yes'>>({})

  const asking = useMemo(() => heard((prompt, s) => {
    if (s.chat && s.chat !== chatNow.current) keepHere(s.chat, saidNow.current)
    if (s.done && !s.error && s.text.trim()) {
      const one: Said = { run: s.run, asked: labels.current.get(prompt) ?? prompt, answer: s.text, at: Date.now() }
      keepHere(s.chat || chatNow.current, [...saidNow.current.filter((x) => x.run !== s.run), one])
      setLast(one)
    }
  }), [])

  /** The file and how to read it, for a chat's start */
  const opening = (given: AskPart[]): AskPart[] => {
    const { doc, node } = latest.current
    if (!node || node.locked) return given
    const has = given.some((p) => p.kind === 'file')
    return [...(has ? given : [fileContext(node, doc.name), ...given]), howToRead(doc, node, inSight(doc))]
  }

  // (the quick asks: their words shown as asked; each one's question made as it's picked, and known again by `prepare`)
  const made = useRef(new Set<string>())
  const quicks = useMemo((): CommandSuggestion[] => (usable ? [...QUICK, 'marks' as const] : ['marks' as const]).map((q) => {
    const label = t(LABEL[q])
    if (q === 'marks') { labels.current.set(MARKS_PROMPT, label); return { label, shown: label, prompt: MARKS_PROMPT } }
    return { label, shown: label, prompt: async () => {
      const prompt = await quickPrompt(q, latest.current.doc)
      made.current.add(prompt); labels.current.set(prompt, label)
      return { prompt }
    } }
  }), [usable, lang])

  const prepare = useCallback(async ({ first, ...o }: AskPrepare): Promise<AskOptions> => {
    const { doc, node } = latest.current
    const q = o.prompt === MARKS_PROMPT ? 'marks' : made.current.has(o.prompt) ? 'quick' : null
    let prompt = o.prompt, context = o.context ?? []
    if (q === 'marks') {
      const got = await gatherMarks(doc)
      if (!got.count) throw new AskError(400, t('askMarksNone'))
      context = [{ kind: 'text', text: got.text, label: t('askMarksLabel', { n: String(got.count) }) }]
    } else if (q) context = []
    const n = node && !node.locked ? node : null
    // (a chat's first: the file and how to read it; in one going on it has the file, and a quick ask is told again how to read it)
    if (n && first) context = opening(context)
    else if (n && q) context = [howToRead(doc, n, inSight(doc)), ...context]
    // (a question typed: the page in sight goes with it, every time, for "this table" or "here" to be that page's)
    const page = inSight(doc)
    if (n && !q && page) {
      const there = context.find((p): p is Extract<AskPart, { kind: 'file' }> => p.kind === 'file' && p.node === n.id)
      context = there
        ? context.map((p) => (p === there ? { ...there, pages: [...new Set([...(there.pages ?? []), page])].sort((a, b) => a - b) } : p))
        : [...context, { kind: 'file', node: n.id, pages: [page], label: doc.name } satisfies AskPart]
      context = [...context, { kind: 'text', label: 'The page in sight', text: `The person is looking at p. ${page} of "${doc.name}" now; that page is attached. "This page", "here", "this table" or "this figure" mean what's on it.` }]
    }
    return { ...o, prompt, context }
  }, [])

  const onChat = useCallback((chat: string, lost?: boolean) => {
    if (chat) { if (lost) saidNow.current = []; return keepHere(chat, saidNow.current) }
    keepChat(file, null)
    keepHere('', [])
    setLast(null)
  }, [file])

  // (what was said in it, as kept here: shown if askcat no longer has its turns)
  const said = useMemo(() => first?.said.map((x) => ({ asked: x.asked, answer: x.answer })), [first])
  const pages = doc.pages.length
  const refs = useMemo<MarkdownRefs>(() => ({
    find: (text) => pagesNamed(text, pages).map((n) => ({ start: n.start, end: n.end, key: String(n.page) })),
    pick: (key) => latest.current.onPage(Number(key)),
  }), [pages])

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
  const actions = (shownLast: { text: string } | null) => {
    if (!usable || !last || !shownLast) return null
    const keeping = kept[last.run]
    let icon: ReactNode = <NotebookPen />
    if (keeping === 'yes') icon = <Check />
    else if (keeping) icon = <Spinner className="size-3.5" />
    return (
      <Button variant="ghost" size="icon-xs" data-panel-keep={last.run} disabled={!!keeping} onClick={() => void keep(last)}
        aria-label={keeping === 'yes' ? t('askKeptShort') : t('askKeep')} title={keeping === 'yes' ? t('askKeptShort') : t('askKeepHint', { name: notesName(doc.name) })}>{icon}</Button>
    )
  }

  const unavailable = node?.locked ? (
    <p data-ask-panel="locked" className="text-muted-foreground flex gap-2 py-1 text-sm"><Lock className="mt-0.5 size-4 shrink-0" />{t('askPanelLocked')}</p>
  ) : !node ? (
    <div className="flex items-center gap-2" data-panel-note>
      <p className="text-muted-foreground min-w-0 flex-1 text-[11px] leading-snug">{t('askPanelSaveFirst')}</p>
      {onSave && <Button type="button" size="sm" variant="outline" className="shrink-0" onClick={onSave}>{t('driveSave')}</Button>}
    </div>
  ) : undefined

  // (open again as it was: corecat keeps an opening asked for before the window is there)
  useEffect(() => { if (startOpen) openCommand() }, [])
  const scope = useCallback((): ScopeItem[] => {
    const { doc, node } = latest.current
    if (!node || node.locked) return []
    // (the file goes as a chat starts (prepare), and the page in sight with each question: the chip says what it's about)
    return [...selection([doc]), { id: 'doc', of: 'place', label: doc.name, context: [] }]
  }, [])
  const docsNow = useCallback(() => [latest.current.doc], [])
  const preview = useMemo(() => previewIn(docsNow), [docsNow])

  return (
    <div data-ask-panel={file} data-ask-chat={chat || undefined}>
      <CommandWindow app="pdfcat" lang={lang} item={ITEM} account={accountKey() ?? undefined} pinned ask={asking}
        chat={first?.chat || undefined} said={said} keep onChat={onChat} prepare={prepare} refs={refs} actions={actions} unavailable={unavailable}
        scope={scope} suggestions={() => quicks} preview={preview} onOpen={onOpen} />
    </div>
  )
}

function Editor({ docs, active }: Props) {
  const lang = (useLang(), currentLang())
  const latest = useRef({ docs, active })
  useEffect(() => { latest.current = { docs, active } })
  // (what it may be about: the pages picked, the PDF in front, every PDF open; only what's in dbcat as it's there, unchanged here)
  const scope = useCallback((): ScopeItem[] => {
    const { docs, active } = latest.current
    const inDrive = (d: OpenDocument) => { const n = nodeAt(d.shelf); return n && !n.locked ? n : null }
    const out: ScopeItem[] = selection(docs)
    const picked = docs.flatMap((d) => { const n = inDrive(d); return n && !isDirty(d) && d.selected.size ? [{ d, n, pages: d.pages.flatMap((pg, i) => (d.selected.has(pg.id) ? [i + 1] : [])) }] : [] })
    if (picked.length) {
      const count = picked.reduce((s, x) => s + x.pages.length, 0)
      out.push({ id: 'picked', of: 'picked', label: t('askScopePicked', { n: String(count) }),
        items: picked.flatMap((x) => x.pages.map((pg) => ({ id: `${x.n.id}/p${pg}`, label: `${x.d.name}, p. ${pg}` }))) })
    }
    const a = active && inDrive(active)
    if (a) out.push({ id: 'doc', of: 'place', label: active.name, items: [{ id: a.id, label: active.name }], ref: `"${active.name}", open in pdfcat (for tools, its file is ${a.id}; to the person, call it by its name, never by this id)${isDirty(active) ? '. Changed here and not saved yet: pdfcat\'s change tools change it here too, as the person would, and it is saved when they save it' : ''}` })
    const all = docs.flatMap((d) => { const n = inDrive(d); return n ? [{ id: n.id, label: d.name }] : [] })
    if (all.length > 1) out.push({ id: 'open', of: 'app', label: t('askScopeOpen', { n: String(all.length) }), items: all })
    return out
  }, [])
  const docsNow = useCallback(() => latest.current.docs, [])
  const preview = useMemo(() => previewIn(docsNow), [docsNow])
  // (the shared, watched `ask`: a change allowed here is followed by the PDFs open, AskChanges.tsx)
  return <CommandWindow app="pdfcat" lang={lang} item={ITEM} account={accountKey() ?? undefined} ask={ask} scope={scope} preview={preview} />
}

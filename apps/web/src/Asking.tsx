// Asking askcat about a part of a page (the "Ask askcat" tool, corecat 1.11's AskBox): a box drawn on a page, and askcat's box opens
// by it, with that part as a picture (drawn here, as the page is shown: turned, cut) and the text in it; or, text selected first, with
// that. The box is askcat's (its cornflower and mark, not pdfcat's red); a change it wants to make is always asked about in it first.
// An answer can be kept as a note beside the PDF in the person's files (notes.ts), and the notes found beside it are shown here.
// Not for a locked PDF: what's in it isn't sent anywhere unlocked.
import type { AskPart, AskState } from '@corecat/client'
import { AskBox } from '@corecat/ui/ask'
import { Button } from '@corecat/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@corecat/ui/components/dialog'
import { Spinner } from '@corecat/ui/components/spinner'
import { fade } from '@corecat/ui/motion'
import { Check, NotebookPen, NotebookText, X } from 'lucide-react'
import { motion } from 'motion/react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { fileContext } from './AskChanges'
import { handleOf } from './ask-open'
import { ask, heard } from './askcat'
import { AskScans } from './AskScans'
import { shownSize } from './crop'
import type { OpenDocument, Page } from './documents'
import { nodeAt, type Node } from './drive'
import { currentLang, t, useLang } from './i18n'
import { turnedOn } from './markup'
import { keepNote, notesName, notesOf, readNotes } from './notes'
import { drawPage, getSource, pageText } from './pdf/source'
import { selectedIn } from './text-selection'

type Part = { left: number; top: number; width: number; height: number }
type Anchor = { left: number; top: number; right: number; bottom: number }
const WHOLE: Part = { left: 0, top: 0, width: 1, height: 1 }
const LEAST = 0.02 // (a box's smallest side, of the page)
const SIDE = 1600 // (px: the longer side of a part drawn, at most)
const PIXELS = 24e6 // (px: of the whole page drawn for it, at most)

/** A part of a page as it's shown (turned, cut), drawn as a PNG */
export async function partPicture(page: Page, part: Part, signal: AbortSignal): Promise<Blob> {
  const source = getSource(page.sourceId)
  if (!source) throw new Error('no source')
  const shown = shownSize(page, source), at = onWhole(page, part)
  const scale = Math.min(4, SIDE / Math.max(at.width * shown.width, at.height * shown.height), Math.sqrt(PIXELS / (shown.width * shown.height)))
  const canvas = await drawPage(source, page.index, source.sizes[page.index]!.width * scale, signal, page.rotation)
  if (!canvas) throw new DOMException('called off', 'AbortError')
  const x = Math.round(at.left * canvas.width), y = Math.round(at.top * canvas.height)
  const w = Math.max(1, Math.round(at.width * canvas.width)), h = Math.max(1, Math.round(at.height * canvas.height))
  const out = new OffscreenCanvas(w, h), pen = out.getContext('2d')!
  pen.fillStyle = '#fff'
  pen.fillRect(0, 0, w, h)
  pen.drawImage(canvas, x, y, w, h, 0, 0, w, h)
  return out.convertToBlob({ type: 'image/png' })
}

/** Where a part of a page as it's shown (turned, cut) is on the whole page turned, in parts of it */
function onWhole(page: Page, part: Part): Part {
  const c = turnedOn(page.crop ?? WHOLE, page.rotation)
  return { left: c.left + part.left * c.width, top: c.top + part.top * c.height, width: part.width * c.width, height: part.height * c.height }
}

/** The page's words within a part of it as it's shown, line by line */
export async function partText(page: Page, part: Part): Promise<string> {
  const source = getSource(page.sourceId)
  if (!source) return ''
  const shown = shownSize(page, source), at = onWhole(page, part)
  const [x0, y0, x1, y1] = [at.left * shown.width, at.top * shown.height, (at.left + at.width) * shown.width, (at.top + at.height) * shown.height]
  const pieces = (await pageText(source, page.index, page.rotation, false)).filter((p) => {
    if (!p.text.trim()) return false
    const r = (p.angle * Math.PI) / 180, x = p.x + Math.cos(r) * p.width / 2 + Math.sin(r) * p.size / 3, y = p.y + Math.sin(r) * p.width / 2 - Math.cos(r) * p.size / 3
    return x >= x0 && x <= x1 && y >= y0 && y <= y1
  }).sort((a, b) => a.y - b.y || a.x - b.x)
  const lines: { y: number; size: number; words: string[] }[] = []
  for (const p of pieces) {
    const line = lines.find((l) => Math.abs(l.y - p.y) < Math.max(l.size, p.size) / 2)
    if (line) line.words.push(p.text)
    else lines.push({ y: p.y, size: p.size, words: [p.text] })
  }
  return lines.map((l) => l.words.join(' ').replace(/\s+/g, ' ').trim()).join('\n').trim()
}

/** The PDF itself, named in what's asked (one of My files, not locked): askcat knows which it is, and its tools change that one, the
 *  page asked about given (AskChanges.tsx follows what it changes) */
const withFile = (doc: OpenDocument | undefined, page: number): AskPart[] => {
  const f = fileContext(doc, [page])
  if (f) return [f]
  // (open here only, not in dbcat: by its handle, every change tool works on it here)
  return doc && !nodeAt(doc.shelf) ? [{ kind: 'text', label: 'The PDF', text: `It is "${doc.name}", open in pdfcat, not in dbcat: for pdfcat's tools its file is ${handleOf(doc)} (page ${page} is the one asked about). Every change tool works on it here; never ask the person to save it first.` }] : []
}

type Asked = { /** where what's asked about is now (it moves as the pages do) */ anchor: () => Anchor | null; context: AskPart[]; about: string; doc?: OpenDocument; key: number }
type Notes = { node: Node; text: string; name: string }

export function useAsking({ on, docs, onEnd, more }: { on: boolean; docs: OpenDocument[]; onEnd: () => void; /** other things askcat does, in the bar */ more?: ReactNode }) {
  const [asked, setAsked] = useState<Asked | null>(null), [making, setMaking] = useState(false), [notes, setNotes] = useState<Notes | null>(null)
  const [showNotes, setShowNotes] = useState(false), lang = (useLang(), currentLang()), count = useRef(0), stop = useRef<AbortController | null>(null)
  const docOf = (page: Page) => docs.find((d) => d.pages.some((p) => p.id === page.id))
  const nodeOf = (doc?: OpenDocument) => nodeAt(doc?.shelf)
  const locked = (doc?: OpenDocument) => !!nodeOf(doc)?.locked
  const first = docs.find((d) => d.pages.length) ?? docs[0], firstNode = nodeOf(first)

  // (the notes found beside the PDF, looked for as the tool's taken up, and again once one's kept)
  const [looked, setLooked] = useState(0)
  useEffect(() => {
    if (!on || !firstNode || firstNode.locked || !first) return void setNotes(null)
    let gone = false
    notesOf(firstNode, first.name).then((n) => (n ? readNotes(n) : null)).then((got) => { if (!gone) setNotes(got && { ...got, name: first.name }) }, (e) => { console.error(e); if (!gone) setNotes(null) })
    return () => { gone = true }
  }, [on, firstNode?.id, firstNode?.object, first?.name, looked])

  // (text selected as the tool's taken up: asked about at once)
  useEffect(() => {
    if (!on) { stop.current?.abort(); setAsked(null); return }
    const chosen = selectedIn().filter((s) => s.text.trim())
    const range = getSelection()?.rangeCount ? getSelection()!.getRangeAt(0).cloneRange() : null
    if (!chosen.length || !range) return
    const page = docs.flatMap((d) => d.pages).find((p) => p.id === chosen[0]!.pageId), doc = page && docOf(page)
    if (!page || locked(doc)) return
    const n = doc!.pages.indexOf(page) + 1, about = t('askSelection', { n: String(n) })
    setAsked({ anchor: () => { const r = range.getBoundingClientRect(); return r.width || r.height ? r : null }, about, doc, key: ++count.current, context: [{ kind: 'text', text: chosen.map((s) => s.text).join('\n'), label: about }, ...withFile(doc, n)] })
    getSelection()?.removeAllRanges()
  }, [on])

  /** A box drawn on a page: askcat's box by it, with its picture and words */
  async function boxed(page: Page, part: Part, anchor: () => Anchor | null) {
    const doc = docOf(page)
    if (locked(doc)) return void toast.info(t('askLocked'))
    stop.current?.abort()
    const signal = (stop.current = new AbortController()).signal, n = (doc?.pages.indexOf(page) ?? page.index) + 1
    const about = t('askRegion', { n: String(n) })
    setAsked(null)
    setMaking(true)
    try {
      const [picture, words] = await Promise.all([partPicture(page, part, signal).then((b) => ask.picture(b, about)), partText(page, part).catch(() => '')])
      if (signal.aborted) return
      setAsked({ anchor, about, doc, key: ++count.current, context: [picture, ...(words ? [{ kind: 'text' as const, text: words, label: t('askRegionText', { n: String(n) }) }] : []), ...withFile(doc, n)] })
    } catch (e) {
      if (signal.aborted) return
      console.error(e)
      toast.error(t('askFailed'))
    } finally {
      if (!signal.aborted) setMaking(false)
    }
  }

  return {
    bar: on && (
      <div key="ask" data-ask-bar role="group" aria-label={t('ask')} className="bg-card flex h-11 shrink-0 items-center gap-2 overflow-hidden border-y px-3 text-sm">
        {making && <Spinner className="size-4" />}
        <span title={t('askHint')} className="text-muted-foreground min-w-0 flex-1 truncate">{t('askHint')}</span>
        {more}
        {notes && <Button variant="outline" size="sm" data-ask-notes onClick={() => setShowNotes(true)}><NotebookText /> {t('askNotes')}</Button>}
        <Button size="sm" onClick={onEnd}><Check /> {t('done')}</Button>
      </div>
    ),
    /** over a page: a box drawn on it */
    surface: (page: Page) => (on ? <BoxLayer key={`ask ${page.id}`} page={page} onBox={(part, anchor) => void boxed(page, part, anchor)} /> : null),
    box: (
      <>
        {on && asked && (
          <AskPopover
            key={asked.key} asked={asked} lang={lang} node={locked(asked.doc) ? undefined : nodeOf(asked.doc)} name={asked.doc?.name ?? ''}
            onClose={() => setAsked(null)} onKept={() => setLooked((n) => n + 1)}
          />
        )}
        <NotesDialog notes={showNotes ? notes : null} lang={lang} onClose={() => setShowNotes(false)} />
      </>
    ),
  }
}

function BoxLayer({ page, onBox }: { page: Page; onBox: (part: Part, anchor: () => Anchor | null) => void }) {
  const [part, setPart] = useState<Part | null>(null)
  const down = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    const el = e.currentTarget, r = el.getBoundingClientRect(), x0 = (e.clientX - r.left) / r.width, y0 = (e.clientY - r.top) / r.height
    el.setPointerCapture(e.pointerId)
    const clamp = (v: number) => Math.max(0, Math.min(1, v))
    let now: Part = { left: x0, top: y0, width: 0, height: 0 }
    const move = (m: PointerEvent) => {
      const x = clamp((m.clientX - r.left) / r.width), y = clamp((m.clientY - r.top) / r.height)
      now = { left: Math.min(x0, x), top: Math.min(y0, y), width: Math.abs(x - x0), height: Math.abs(y - y0) }
      setPart(now)
    }
    const stop = new AbortController()
    el.addEventListener('pointermove', move, { signal: stop.signal })
    el.addEventListener('pointercancel', () => { stop.abort(); setPart(null) }, { signal: stop.signal })
    el.addEventListener('pointerup', () => {
      stop.abort()
      setPart(null)
      if (now.width < LEAST || now.height < LEAST) return
      const part = now
      onBox(part, () => {
        if (!el.isConnected) return null
        const r = el.getBoundingClientRect()
        return { left: r.left + part.left * r.width, top: r.top + part.top * r.height, right: r.left + (part.left + part.width) * r.width, bottom: r.top + (part.top + part.height) * r.height }
      })
    }, { signal: stop.signal })
  }
  return (
    <motion.div data-ask-layer={page.id} variants={fade} initial="hidden" animate="shown" exit="gone" onPointerDown={down} className="absolute inset-0 cursor-crosshair touch-none">
      {part && <div data-ask-drawn className="absolute rounded-[2px] border-2 border-[#6495ed] bg-[#6495ed]/12" style={{ left: `${part.left * 100}%`, top: `${part.top * 100}%`, width: `${part.width * 100}%`, height: `${part.height * 100}%` }} />}
    </motion.div>
  )
}

/** askcat's box by what was asked about (placed as AskBox's own popover is), and under it, once answered, keeping the answer as a note */
function AskPopover({ asked, lang, node, name, onClose, onKept }: { asked: Asked; lang: 'en' | 'ko'; node?: Node; name: string; onClose: () => void; onKept: () => void }) {
  const [last, setLast] = useState<{ prompt: string; state: AskState } | null>(null), [kept, setKept] = useState<'no' | 'keeping' | 'yes'>('no')
  // (another answer, or one still being written: not kept yet)
  const asking = useMemo(() => heard((prompt, state) => setLast((was) => { if (!state.done || was?.state.run !== state.run) setKept('no'); return { prompt, state } })), [])
  const box = useRef<HTMLDivElement>(null), placed = useRef<Anchor | null>(null), [place, setPlace] = useState<CSSProperties>({ position: 'fixed', visibility: 'hidden' })
  useLayoutEffect(() => {
    const at = () => {
      const a = asked.anchor() ?? placed.current
      if (!a) return
      placed.current = a
      const width = Math.min(420, window.innerWidth - 16), height = box.current?.getBoundingClientRect().height ?? 140
      const left = Math.max(8, Math.min(a.left, window.innerWidth - width - 8))
      const below = a.bottom + 8, above = a.top - 8 - height
      const top = below + height <= window.innerHeight - 8 || above < 8 ? Math.max(8, Math.min(below, window.innerHeight - height - 8)) : above
      setPlace((was) => (was.left === left && was.top === top && was.width === width ? was : { position: 'fixed', left, top, width, zIndex: 50 }))
    }
    at()
    // (with what it's by, as the pages move: scrolled, or moved down for the tool's bar as it comes in)
    let frame = 0
    const follow = () => { at(); frame = requestAnimationFrame(follow) }
    frame = requestAnimationFrame(follow)
    const o = new ResizeObserver(at)
    if (box.current) o.observe(box.current)
    return () => { cancelAnimationFrame(frame); o.disconnect() }
  }, [asked])
  const keep = async () => {
    if (!node || !last) return
    setKept('keeping')
    try {
      await keepNote(node, name, { question: last.prompt, answer: last.state.text, about: asked.about })
      setKept('yes')
      toast.success(t('askKept', { name: notesName(name) }))
      onKept()
    } catch (e) {
      console.error(e)
      setKept('no')
      toast.error(t('askKeepFailed'))
    }
  }
  const answered = last?.state.done && !last.state.error && last.state.text.trim()
  return (
    <div ref={box} style={place} data-ask-popover data-ask-node={node?.id ?? ""} data-ask-answered={answered ? "" : undefined} className="corecat-ask bg-card flex flex-col rounded-xl border shadow-lg" role="dialog" aria-label="askcat">
      <AskBox app="pdfcat" ask={asking} context={asked.context} lang={lang} placement="inline" onClose={onClose} className="border-0! shadow-none!" />
      {/* (a part drawn: its table, or its text, read from its picture) */}
      <AskScans context={asked.context} node={node} name={name} about={asked.about} lang={lang} onKept={onKept} />
      <div className="text-muted-foreground flex items-center gap-1 border-t px-2 py-1 text-xs">
        {node && answered && (
          <button type="button" data-ask-keep disabled={kept !== 'no'} onClick={() => void keep()} title={t('askKeepHint', { name: notesName(name) })}
            className="hover:text-foreground hover:bg-accent inline-flex items-center gap-1 rounded-md px-1.5 py-1 disabled:opacity-60 [&_svg]:size-3.5">
            {kept === 'yes' ? <Check /> : kept === 'keeping' ? <Spinner className="size-3.5" /> : <NotebookPen />}{kept === 'yes' ? t('askKeptShort') : t('askKeep')}
          </button>
        )}
        <button type="button" aria-label={t('askClose')} title={t('askClose')} onClick={onClose} className="hover:text-foreground hover:bg-accent ml-auto grid size-6 place-items-center rounded-md [&_svg]:size-3.5"><X /></button>
      </div>
    </div>
  )
}

function NotesDialog({ notes, lang, onClose }: { notes: Notes | null; lang: 'en' | 'ko'; onClose: () => void }) {
  const [last, setLast] = useState(notes), which = notes ?? last
  if (notes && notes !== last) setLast(notes)
  // (the Markdown drawn by corecat's, loaded only once notes are to be shown: a page that shows none carries none of it)
  const [Md, setMd] = useState<typeof import('@corecat/ui/markdown').Markdown | null>(null)
  useEffect(() => { if (notes && !Md) void import('@corecat/ui/markdown').then((m) => setMd(() => m.Markdown), (e) => console.error(e)) }, [notes, Md])
  return (
    <Dialog open={!!notes} onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent data-notes-dialog className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('askNotes')}</DialogTitle>
          <DialogDescription className="truncate">{which ? t('askNotesFrom', { name: which.node.name }) : ''}</DialogDescription>
        </DialogHeader>
        <div className="max-h-[60vh] overflow-y-auto text-sm" data-notes-text>{which && (Md ? <Md text={which.text} lang={lang} /> : <div className="whitespace-pre-wrap">{which.text}</div>)}</div>
      </DialogContent>
    </Dialog>
  )
}

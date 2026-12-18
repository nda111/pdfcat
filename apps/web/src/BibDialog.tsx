import { Button } from '@corecat/ui/components/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@corecat/ui/components/dialog'
import { ScrollArea } from '@corecat/ui/components/scroll-area'
import { Spinner } from '@corecat/ui/components/spinner'
import { stillNow, transitions } from '@corecat/ui/motion'
import { cn } from 'cn'
import { Copy, Download, Search } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { NO_EXTENSIONS } from './compact'
import type { OpenDocument } from './documents'
import { t } from './i18n'
import { askPlaces, BibcatButton } from './bibcat'
import { entryOf, saveBib, type Work } from './references/bibtex'
import { SOURCES } from './references/lookup'
import { foundFor, seenIn, type Seen } from './references/paper'

const NAMES = Object.entries(SOURCES).filter(([id]) => id !== 'openreview').map(([, s]) => s.name).join(', ') // (OpenReview: the reference check's only)

/**
 * The paper as BibTeX, to cite it: made at once of what's written in it, and better once it's looked for where such things are kept (asked
 * for: only then does anything leave the browser). It can be changed here before it's copied or saved.
 */
export function BibDialog({ doc, onClose }: { doc: OpenDocument | null; onClose: () => void }) {
  return (
    <Dialog open={!!doc} onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogContent showCloseButton={false} className="sm:max-w-[44rem]">
        {doc && <Bib key={doc.id} doc={doc} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

function Bib({ doc, onClose }: { doc: OpenDocument; onClose: () => void }) {
  const [seen, setSeen] = useState<Seen | null>(null), [work, setWork] = useState<Work | null>(null), [text, setText] = useState(''), [version, setVersion] = useState(0), [state, setState] = useState<'idle' | 'finding' | 'found' | 'none' | 'failed'>('idle')
  const stop = useRef<AbortController>(null)
  useEffect(() => {
    let gone = false
    void askPlaces() // (bibcat's collections, there by the time it's added to)
    void seenIn(doc).then((s) => { if (!gone) { setSeen(s); setWork(s); setText(entryOf(s)) } }, (e) => { console.error(e); if (!gone) setText('') })
    return () => { gone = true; stop.current?.abort() }
  }, [doc])
  // (what of it leaves the browser, as it's to be looked for)
  const sent = seen ? (seen.doi ? 'DOI' : seen.arxiv ? t('bibArxiv') : t('bibTitleName')) : ''
  async function find() {
    if (!seen) return
    stop.current?.abort()
    const now = (stop.current = new AbortController())
    setState('finding')
    try {
      const found = await foundFor(seen, now.signal)
      if (now.signal.aborted) return
      if (found) {
        setWork(found)
        setText(entryOf(found))
        setVersion((v) => v + 1) // (what was there fades away over what's there now)
      }
      setState(found ? 'found' : 'none')
    } catch (e) {
      if (now.signal.aborted) return
      console.error(e)
      setState('failed')
    }
  }
  const copy = () => void navigator.clipboard.writeText(text).then(() => toast.success(t('copied')), () => toast.error(t('copyFailed')))
  const save = () => void saveBib(text, doc.name, doc).then((saved) => { if (saved && !NO_EXTENSIONS) toast.success(t('bibSaved')) }, (e) => { console.error(e); toast.error(t('refReportFailed')) })
  const nothing = seen && !seen.doi && !seen.arxiv && !seen.title
  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('bibtex')}</DialogTitle>
        <DialogDescription className="leading-relaxed break-keep">
          {state === 'found' ? t('bibFound') : state === 'none' ? t('bibNone') : state === 'failed' ? t('bibFailed') : nothing ? t('bibNothing') : t(seen?.guessed ? 'bibGuessed' : 'bibDraft')}
        </DialogDescription>
      </DialogHeader>
      {seen ? (
        // (as high as what's in it, up to a most: then it scrolls, as lists do here)
        <ScrollArea className="bg-muted/50 max-h-72 rounded-md border">
          <Grows value={text} onChange={setText} version={version} />
        </ScrollArea>
      ) : <div className="grid h-24 place-items-center"><Spinner className="size-6" /></div>}
      {state !== 'found' && seen && !nothing && <p className="text-muted-foreground text-xs leading-relaxed break-keep">{t('bibSends', { what: sent, names: NAMES })}</p>}
      {/* (in one line where there's room for it with the first button at its widest: those after it slide along as it grows, none put on
          another line halfway; else one over the other) */}
      <DialogFooter className="gap-2 sm:flex-col-reverse md:flex-row md:justify-start">
        <FindButton finding={state === 'finding'} disabled={!seen || !!nothing || state === 'found'} onFind={() => void find()} />
        <div className="flex flex-1 flex-wrap gap-2">
          <BibcatButton works={() => (work ? [work] : [])} of={doc} />
          <Button variant="outline" disabled={!text.trim()} onClick={copy}><Copy /> {t('bibCopy')}</Button>
          <Button variant="outline" disabled={!text.trim()} onClick={save}><Download /> {t('bibSave')}</Button>
          <Button className="md:ml-auto" onClick={onClose}>{t('refClose')}</Button>
        </div>
      </DialogFooter>
    </>
  )
}

// (a look-up that's over within a moment never says it's slow; one that has said so says it long enough to be read)
const SLOW = 900, SAID = 900

/** Looks it up. Taking longer than a moment, it says that it's still at it, and to wait: the words cross-fade as the button grows to
 *  them, what's beside it sliding along; over, it goes back to what it was the same way (the user's 84, 11) */
function FindButton({ finding, disabled, onFind }: { finding: boolean; disabled: boolean; onFind: () => void }) {
  const [slow, setSlow] = useState(false), since = useRef(0)
  useEffect(() => {
    if (finding === slow) return
    const t = setTimeout(() => { since.current = performance.now(); setSlow(finding) }, finding ? SLOW : Math.max(0, SAID - (performance.now() - since.current)))
    return () => clearTimeout(t)
  }, [finding, slow])
  const busy = finding || slow, words = t(slow ? 'bibWait' : 'bibFind')
  // (as wide as its words: measured, as the words themselves are laid over each other while they change)
  const box = useRef<HTMLSpanElement>(null), [width, setWidth] = useState<number | null>(null)
  useLayoutEffect(() => {
    const now = box.current?.querySelector<HTMLElement>('[data-words]:last-child')
    if (now) setWidth(now.offsetWidth + 1)
  }, [words])
  return (
    <Button
      variant="outline" data-bib-find={slow ? 'slow' : busy ? 'finding' : 'idle'} aria-busy={busy} aria-disabled={busy || undefined} disabled={disabled && !busy}
      className={cn(busy && 'cursor-default')} onClick={() => { if (!busy) onFind() }}
    >
      {busy ? <Spinner className="size-4" /> : <Search />}
      <motion.span ref={box} aria-live="polite" initial={false} animate={width === null ? {} : { width }} transition={stillNow() ? { duration: 0 } : transitions.base} className="relative block h-5 overflow-hidden text-left leading-5">
        <AnimatePresence initial={false}>
          <motion.span
            key={words} data-words initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={stillNow() ? { duration: 0 } : transitions.base}
            className={cn('left-0 top-0 whitespace-nowrap', width === null ? 'inline-block' : 'absolute')}
          >{words}</motion.span>
        </AnimatePresence>
      </motion.span>
    </Button>
  )
}

/** The entry, to be changed if need be: as high as its lines */
function Grows({ value, onChange, version }: { value: string; onChange: (to: string) => void; /** another, put in its place: the one before fades away over it */ version: number }) {
  const box = useRef<HTMLTextAreaElement>(null), [was, setWas] = useState<{ text: string; n: number } | null>(null), last = useRef({ value, version })
  if (last.current.version !== version) {
    setWas({ text: last.current.value, n: version })
    last.current = { value, version }
  } else last.current.value = value
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    el.style.height = '0px'
    el.style.height = `${el.scrollHeight}px`
  }, [value])
  return (
    <div className="relative">
    <AnimatePresence>
      {was && (
        <motion.pre
          key={was.n} aria-hidden initial={{ opacity: 1 }} animate={{ opacity: 0 }} transition={{ duration: 0.25 }} onAnimationComplete={() => setWas(null)}
          className="pointer-events-none absolute inset-0 overflow-hidden p-3 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap"
        >{was.text}</motion.pre>
      )}
    </AnimatePresence>
    <motion.textarea
      key={version} initial={version ? { opacity: 0 } : false} animate={{ opacity: 1 }} transition={{ duration: 0.25 }}
      ref={box} data-bib aria-label={t('bibtex')} value={value} onChange={(e) => onChange(e.target.value)} spellCheck={false} rows={1}
      className="block w-full resize-none overflow-hidden bg-transparent p-3 font-mono text-xs leading-relaxed outline-none"
    />
    </div>
  )
}

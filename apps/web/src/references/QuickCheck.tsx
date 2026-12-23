import { Button } from '@corecat/ui/components/button'
import { Spinner } from '@corecat/ui/components/spinner'
import { fade } from '@corecat/ui/motion'
import { cn } from 'cn'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { t } from '../i18n'
import { useKept } from '../kept'
import { check, recall, remember, type Checked } from './check'
import { authorsOf, outIn, type Found } from './compare'
import { readReference } from './list'
import { byDoi, SOURCES, sourceNames } from './lookup'
import { remarksOn } from './report'
import { LOOKS } from './verdicts'
import { Copy } from 'lucide-react'
import { toast } from 'sonner'
import { BibcatButton } from '../bibcat'
import { InBibcat } from './InBibcat'
import { entryOf, namesIn, workOf, type Work as Cite } from './bibtex'

/** A reference clicked in the text: whether there's such a work, at once. Asked about the first time, as that's sent elsewhere; the answer is kept. */
export function QuickCheck({ text }: { text: string }) {
  const [may, setMay] = useKept<'ask' | 'yes' | 'no'>('check-references', 'ask'), [once, setOnce] = useState(false), go = may === 'yes' || once
  const [result, setResult] = useState<Checked | undefined>(() => recall(text))
  useEffect(() => {
    if (!go || recall(text)) return
    const stop = new AbortController()
    check(readReference(text), stop.signal).then((r) => {
      remember(text, r)
      setResult(r)
    }, (e) => { if (!stop.signal.aborted) console.error(e) })
    return () => stop.abort()
  }, [go, text])
  const look = result && LOOKS[result.verdict], names = sourceNames()
  return (
    <div data-quick-check aria-live="polite" className="text-xs">
      <AnimatePresence mode="wait" initial={false}>
        {result && look ? (
          <motion.div key="result" variants={fade} initial="hidden" animate="shown" data-verdict={result.verdict} className="flex items-start gap-1.5">
            <motion.span initial={result.verdict === 'confirmed' ? { scale: 0, rotate: -35 } : false} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 18 }} className={cn('mt-px shrink-0', look.ink)}><look.icon className="size-4" /></motion.span>
            <span className={cn('leading-5', result.verdict === 'confirmed' || result.verdict === 'retracted' ? cn('font-medium', look.ink) : 'text-muted-foreground')}>
              {result.verdict === 'confirmed' ? t('refConfirmedBy', { name: SOURCES[result.found!.source].name })
                : [t(`ref_${result.verdict}`), [...result.differences.filter((d) => d.field !== 'doi').map((d) => `${t(`refField_${d.field}`)}: ${d.found}`), ...remarksOn(result, t), ...(result.verdict === 'missing' ? [t('refNotFoundText')] : [])].join(' ')].filter(Boolean).join(' · ')}
            </span>
          </motion.div>
        ) : go ? (
          <motion.div key="going" variants={fade} initial="hidden" animate="shown" exit="gone" className="text-muted-foreground flex items-center gap-1.5 leading-5"><Spinner className="size-3.5" /> {t('refChecking')}</motion.div>
        ) : may === 'ask' ? <Asks key="ask" text={t('refQuickAsk', { names })} onAnswer={setMay} />
          : <motion.div key="one" variants={fade} initial="hidden" animate="shown" exit="gone"><Button size="xs" variant="ghost" title={t('refSends', { names })} className="text-muted-foreground -ml-2" onClick={() => setOnce(true)}><LOOKS.confirmed.icon /> {t('refQuickOne')}</Button></motion.div>}
      </AnimatePresence>
      <Cites work={() => {
        // (as it was found, if it's it; else as it's written)
        const found = result?.found && result.verdict !== 'missing' ? result.found : null, ref = readReference(text)
        return found ? workOf(found, ref.arxiv) : { kind: ref.kind, title: ref.title, authors: namesIn(ref.authors), year: ref.year, venue: ref.venue, doi: ref.doi, arxiv: ref.arxiv }
      }} />
    </div>
  )
}

/** It cited: as BibTeX, copied; or to bibcat */
function Cites({ work }: { work: () => Cite }) {
  const copy = () => { const w = work(); void navigator.clipboard.writeText(entryOf(w)).then(() => toast.success(t('copied')), () => toast.error(t('copyFailed'))) }
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t pt-2">
      <Button size="sm" variant="outline" onClick={copy}><Copy /> {t('bibCopyEntry')}</Button>
      {/* (in the person's bibcat library, asked of it through their server: else the button as it was) */}
      <InBibcat work={work()} otherwise={<BibcatButton size="sm" works={() => [work()]} />} />
    </div>
  )
}

/** Before anything is sent for the first time */
const Asks = ({ text, onAnswer }: { text: string; onAnswer: (may: 'yes' | 'no') => void }) => (
  <motion.div variants={fade} initial="hidden" animate="shown" exit="gone" className="bg-muted flex flex-col gap-2 rounded-md p-2.5 text-xs">
    <p className="leading-relaxed break-keep">{text}</p>
    <div className="flex gap-1.5"><Button size="xs" onClick={() => onAnswer('yes')}>{t('refQuickYes')}</Button><Button size="xs" variant="ghost" onClick={() => onAnswer('no')}>{t('refQuickNo')}</Button></div>
  </motion.div>
)

const works = new Map<string, Found | null>()
/** What a DOI leads to, where there's nothing else written about it; asked about in the same way */
export function Work({ doi }: { doi: string }) {
  const [may, setMay] = useKept<'ask' | 'yes' | 'no'>('check-references', 'ask'), [once, setOnce] = useState(false), go = may === 'yes' || once, [work, setWork] = useState<Found | null | 'failed' | undefined>(() => works.get(doi))
  useEffect(() => {
    if (!go || works.has(doi)) return
    const stop = new AbortController()
    void (async () => {
      const found = (await byDoi.crossref(doi, stop.signal)) ?? (await byDoi.datacite(doi, stop.signal)) ?? null
      works.set(doi, found)
      setWork(found)
    })().catch((e) => { if (!stop.signal.aborted) { console.error(e); setWork('failed') } })
    return () => stop.abort()
  }, [go, doi])
  const Medal = LOOKS.confirmed.icon
  return (
    <div data-work aria-live="polite">
      {work && work !== 'failed' ? (
        <motion.div variants={fade} initial="hidden" animate="shown" className="flex flex-col gap-1 select-text">
          <p className="leading-snug font-semibold text-balance break-words">{work.title}</p>
          <p className="text-primary text-xs font-medium break-words">{[authorsOf(work).split(', ').slice(0, 6).join(', '), outIn(work)].filter(Boolean).join(' · ')}</p>
          <p className={cn('mt-1 flex items-center gap-1.5 text-xs font-medium', LOOKS.confirmed.ink)}><Medal className="size-4" /> {t('refConfirmedBy', { name: SOURCES[work.source].name })}</p>
          <Cites work={() => workOf(work)} />
        </motion.div>
      ) : work === null || work === 'failed' ? <p className="text-muted-foreground text-xs">{t(work === null ? 'ref_missing' : 'ref_unsure')}</p>
        : go ? <p className="text-muted-foreground flex items-center gap-1.5 text-xs"><Spinner className="size-3.5" /> {t('refChecking')}</p>
        : may === 'ask' ? <Asks text={t('refDoiAsk')} onAnswer={setMay} />
        : <Button size="xs" variant="ghost" className="text-muted-foreground -ml-2" onClick={() => setOnce(true)}><Medal /> {t('refQuickOne')}</Button>}
    </div>
  )
}

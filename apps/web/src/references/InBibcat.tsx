// A reference clicked in the text, looked up in the person's bibcat library (csw-studio task 109, 5): through their own server, by bibcat's
// tools there (the plugin's cite.py), as askcat calls them. Only what that one entry says goes (its title, authors, year, DOI or arXiv
// number), and only to the person's own server: a locked PDF's too, as it's theirs, on their screen. Not connected, or no bibcat with its
// tools on the server: nothing of this, and the usual button (bibcat.tsx) is there as before.
// In the library: said so, and bibcat opened. Not: added by its DOI or arXiv number, once the person has said yes to bibcat's own card for
// it (what bibcat says it will do); without either, the usual button, which hands bibcat what's written.
import { Button } from '@corecat/ui/components/button'
import { Spinner } from '@corecat/ui/components/spinner'
import { fade } from '@corecat/ui/motion'
import { BookmarkCheck } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { openInBibcat } from '../bibcat'
import { hub, state, useConn } from '../hub'
import { currentLang, t } from '../i18n'
import { BibcatIcon } from '../icons'
import type { Work } from './bibtex'

type Ref = { id: string; title: string; authors?: string[]; year?: number | null }
type Found = { there: Ref[]; add: boolean }
type Step = 'looking' | 'none' | Found

// (for as long as the page is open, for each account: a paper cites the same ones again and again. 'none': bibcat isn't there to ask)
const known = new Map<string, Step>()
const accountOf = () => { const { hub: h } = state(); return h.server && h.user ? `${h.server} ${h.user.id}` : '' }
const keyOf = (w: Work) => JSON.stringify([w.doi.toLowerCase(), w.arxiv, w.title.toLowerCase(), w.year])
const idOf = (w: Work) => w.doi || w.arxiv

async function lookUp(w: Work): Promise<Step> {
  const r = await hub.api('POST', '/api/pdfcat/cite/find', { title: w.title, authors: w.authors.join(', '), year: w.year, doi: w.doi, arxiv: w.arxiv })
  // (an older pdfcat on the server, without the route; or not signed in there any more)
  if (r.status === 404 || r.status === 401 || r.status === 403) return 'none'
  if (r.status !== 200) throw new Error(`cite/find: ${r.status}`)
  const b = r.body as Found & { bibcat?: boolean }
  if (!b?.bibcat) return 'none'
  return { there: Array.isArray(b?.there) ? b.there : [], add: !!b?.add }
}

/** Whether the work is in the person's bibcat library; `otherwise`: what's shown where that can't be told here (the usual button) */
export function InBibcat({ work, otherwise }: { work: Work; otherwise: ReactNode }) {
  useConn()
  const account = accountOf(), sought = !!(work.title || work.doi || work.arxiv), key = `${account} ${keyOf(work)}`
  const [step, setStep] = useState<Step | undefined>(() => known.get(key))
  const [card, setCard] = useState<{ text: string; busy?: boolean } | 'asking' | null>(null)
  useEffect(() => {
    setStep(known.get(key)); setCard(null)
    if (!account || !sought || known.has(key) || known.get(`${account} none`)) return
    let gone = false
    known.set(key, 'looking'); setStep('looking')
    lookUp(work).then((s) => {
      known.set(key, s)
      if (s === 'none') known.set(`${account} none`, 'none')
      if (!gone) setStep(s)
    }, (e) => { console.warn('bibcat was not asked:', e); known.delete(key); if (!gone) setStep(undefined) })
    return () => { gone = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  if (!account || !sought || !step || step === 'none' || known.get(`${account} none`)) return <>{otherwise}</>
  if (step === 'looking') return <span data-in-bibcat="looking" className="text-muted-foreground flex items-center gap-1.5 text-xs"><Spinner className="size-3.5" /> {t('citeLooking')}</span>

  const ask = async () => {
    setCard('asking')
    try {
      const r = await hub.api('POST', '/api/pdfcat/cite/card', { ids: [idOf(work)], lang: currentLang() })
      const text = (r.body as { card?: string } | null)?.card
      if (r.status !== 200 || !text) throw new Error(`cite/card: ${r.status}`)
      setCard({ text })
    } catch (e) { console.error(e); setCard(null); toast.error(t('citeFailed')) }
  }
  const add = async (text: string) => {
    setCard({ text, busy: true })
    try {
      const r = await hub.api('POST', '/api/pdfcat/cite/add', { ids: [idOf(work)], lang: currentLang() })
      const said = r.body as { added?: Ref[]; already_there?: Ref[] } | null
      if (r.status !== 200) throw new Error(`cite/add: ${r.status}`)
      const now = [...(said?.added ?? []), ...(said?.already_there ?? [])]
      if (said?.added?.length) toast.success(t('bibcatAdded', { n: String(said.added.length) }))
      else if (said?.already_there?.length) toast.info(t('bibcatThere'))
      else toast.error(t('citeNotAdded'))
      const s: Found = { there: now, add: !now.length }
      known.set(key, s); setStep(s); setCard(null)
    } catch (e) { console.error(e); setCard({ text }); toast.error(t('citeFailed')) }
  }

  const { there, add: addable } = step
  return (
    <AnimatePresence mode="wait" initial={false}>
      {there.length ? (
        <motion.div key="there" data-in-bibcat="there" variants={fade} initial="hidden" animate="shown" exit="gone" className="flex flex-wrap items-center gap-1.5">
          <span className="flex items-center gap-1.5 text-xs font-medium text-[light-dark(#17703a,#5cc283)]" title={there[0]!.title}><BookmarkCheck className="size-4" /> {t('citeThere')}</span>
          <Button size="sm" variant="outline" onClick={() => openInBibcat(there[0]!.id)}><BibcatIcon /> {t('citeOpen')}</Button>
        </motion.div>
      ) : card && card !== 'asking' ? (
        <motion.div key="card" data-cite-card variants={fade} initial="hidden" animate="shown" exit="gone" className="bg-muted flex w-full flex-col gap-2 rounded-md p-2.5 text-xs">
          <p className="leading-relaxed break-words whitespace-pre-line">{card.text}</p>
          <div className="flex gap-1.5">
            <Button size="xs" disabled={card.busy} onClick={() => void add(card.text)}>{card.busy && <Spinner className="size-3" />} {t('citeYes')}</Button>
            <Button size="xs" variant="ghost" disabled={card.busy} onClick={() => setCard(null)}>{t('citeNo')}</Button>
          </div>
        </motion.div>
      ) : (
        <motion.div key="not" data-in-bibcat="not" variants={fade} initial="hidden" animate="shown" exit="gone" className="flex flex-wrap items-center gap-1.5">
          <span className="text-muted-foreground text-xs">{t('citeNotThere')}</span>
          {addable && idOf(work)
            ? <Button size="sm" variant="outline" disabled={card === 'asking'} title={t('citeAddText')} onClick={() => void ask()}>{card === 'asking' ? <Spinner className="size-3.5" /> : <BibcatIcon />} {t('bibcatAdd')}</Button>
            : otherwise}
        </motion.div>
      )}
    </AnimatePresence>
  )
}
